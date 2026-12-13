import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from xml.etree import ElementTree


ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "data" / "fixtures"


class AuditTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.scratch = Path(directory.name)
        self.output = self.scratch / "report"

    def run_audit(self, source):
        return subprocess.run(
            [
                sys.executable, str(ROOT / "scripts" / "audit.py"), str(source),
                "--out-dir", str(self.output),
            ],
            capture_output=True, text=True, check=False,
        )

    def read_json(self, name):
        return json.loads((self.output / name).read_text(encoding="utf-8"))

    def audit_osm(self, source=None):
        result = self.run_audit(source or FIXTURES / "audit-example.osm")
        self.assertEqual(result.returncode, 0, result.stderr)
        return self.read_json("graph.json"), self.read_json("audit.json")

    def test_reverse_direction_preserves_travel_order_of_lane_values(self):
        graph, _ = self.audit_osm()
        approach = [edge for edge in graph["edges"] if edge["wayId"] == "-100"]
        self.assertEqual([edge["nodeIds"] for edge in approach], [["-1", "-2"], ["-2", "-3"]])
        self.assertEqual(approach[0]["direction"], "backward")
        self.assertEqual(approach[0]["speedKmh"], 80)
        lanes = [lane for lane in graph["lanes"] if lane["edgeId"] == approach[1]["id"]]
        self.assertEqual([lane["indexLeft"] for lane in lanes], [0, 1, 2])
        self.assertEqual(lanes[1]["destination"], ["Lab Main", "Lab East"])
        self.assertEqual(lanes[0]["turn"], ["slight_left"])
        self.assertEqual(lanes[0]["change"], ["not_left"])

    def test_bidirectional_way_uses_direction_specific_counts_and_speeds(self):
        graph, _ = self.audit_osm()
        roads = {edge["direction"]: edge for edge in graph["edges"] if edge["wayId"] == "-600"}
        self.assertEqual(roads["forward"]["nodeIds"], ["-12", "-13"])
        self.assertEqual(roads["backward"]["nodeIds"], ["-13", "-12"])
        self.assertEqual((roads["forward"]["laneCount"], roads["forward"]["speedKmh"]), (1, 70))
        self.assertEqual((roads["backward"]["laneCount"], roads["backward"]["speedKmh"]), (2, 60))

    def test_coincident_nodes_at_different_grades_do_not_connect(self):
        graph, _ = self.audit_osm()
        edges = {edge["wayId"]: edge for edge in graph["edges"]}
        main = edges["-200"]
        bridge = edges["-400"]
        self.assertEqual(main["coordinates"][1], bridge["coordinates"][1])
        self.assertNotEqual(main["nodeIds"][1], bridge["nodeIds"][1])
        self.assertEqual(bridge["structures"], {"bridge": "yes", "layer": "1"})
        connected_edges = {
            edge_id for transition in graph["nodeTransitions"]
            for edge_id in (transition["fromEdgeId"], transition["toEdgeId"])
        }
        self.assertNotIn(bridge["id"], connected_edges)

    def test_parenthesized_connection_requires_lane_change(self):
        graph, _ = self.audit_osm()
        mappings = [item for item in graph["laneConnections"] if item["relationId"] == "-900"]
        lane_idx = {lane["id"]: lane["indexLeft"] for lane in graph["lanes"]}
        self.assertEqual(
            [(lane_idx[item["fromLaneId"]], lane_idx[item["toLaneId"]], item["kind"]) for item in mappings],
            [(1, 0, "continuous"), (1, 1, "requiresLaneChange"), (2, 1, "continuous")],
        )
        self.assertEqual(len(graph["laneConnections"]), 4)

    def test_missing_and_unsupported_values_are_reported(self):
        graph, report = self.audit_osm()
        edges = {edge["wayId"]: edge for edge in graph["edges"]}
        self.assertNotIn("-500", edges)
        self.assertIsNone(edges["-200"]["speedKmh"])
        self.assertEqual(report["counts"]["directedEdges"], len(graph["edges"]))
        self.assertEqual(report["counts"]["lanes"], len(graph["lanes"]))
        self.assertEqual(report["counts"]["laneConnections"], 4)
        self.assertEqual(report["counts"]["requiresLaneChange"], 1)
        coverage = report["coverage"]["speedKmh"]
        self.assertEqual(coverage["unknownRate"], coverage["unknown"] / coverage["applicable"])
        self.assertEqual(coverage["inferred"], 0)
        self.assertEqual(coverage["synthetic"] + coverage["unknown"], report["counts"]["directedEdges"])
        issues = {(item["code"], item["subjectId"]) for item in report["issues"]}
        self.assertTrue({
            ("unknown-direction", "-500"), ("unsupported-tag", "-200"),
            ("unsupported-connectivity", "-902"), ("unsupported-restriction", "-903"),
            ("lane-tag-count-conflict", "-700"),
        }.issubset(issues))
        self.assertEqual(graph["restrictions"][0]["status"], "unknown")
        self.assertEqual(graph["restrictions"][0]["tags"]["restriction"], "only_straight_on")
        self.assertEqual(report["source"]["sha256"], hashlib.sha256((FIXTURES / "audit-example.osm").read_bytes()).hexdigest())
        markdown = (self.output / "audit.md").read_text(encoding="utf-8")
        self.assertIn("架空", markdown)
        self.assertIn("unsupported-connectivity", markdown)

    def test_invalid_relation_bounds_do_not_export_partial_connections(self):
        source = self.scratch / "out-of-range.osm"
        document = ElementTree.parse(FIXTURES / "audit-example.osm")
        relation = document.find("relation[@id='-900']/tag[@k='connectivity']")
        relation.set("v", "2:1,(3)|3:2")
        document.write(source)
        graph, report = self.audit_osm(source)
        self.assertEqual([item["relationId"] for item in graph["laneConnections"]], ["-901"])
        self.assertIn(("connectivity-lane-out-of-range", "-900"), {
            (item["code"], item["subjectId"]) for item in report["issues"]
        })

    def test_conflicting_relations_do_not_export_the_contested_pair(self):
        source = self.scratch / "conflict.osm"
        document = ElementTree.parse(FIXTURES / "audit-example.osm")
        relation = document.find("relation[@id='-900']")
        duplicate = ElementTree.fromstring(ElementTree.tostring(relation))
        duplicate.set("id", "-904")
        duplicate.find("tag[@k='connectivity']").set("v", "2:2")
        document.getroot().append(duplicate)
        document.write(source)
        graph, report = self.audit_osm(source)
        self.assertEqual(len(graph["laneConnections"]), 3)
        self.assertNotIn("requiresLaneChange", {item["kind"] for item in graph["laneConnections"]})
        self.assertIn(("connectivity-relation-conflict", "-904"), {
            (item["code"], item["subjectId"]) for item in report["issues"]
        })

    def test_stage_audit_uses_playable_fixture_provenance(self):
        source = FIXTURES / "stage.json"
        result = self.run_audit(source)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = self.read_json("audit.json")
        self.assertEqual(report["mode"], "synthetic")
        self.assertEqual(report["stageId"], "split-01")
        self.assertEqual(report["counts"]["directedEdges"], 3)
        self.assertEqual(report["counts"]["lanes"], 6)
        self.assertEqual(report["counts"]["laneConnections"], 3)
        self.assertEqual(report["coverage"]["speedKmh"]["synthetic"], 3)
        fixture = json.loads(source.read_text(encoding="utf-8"))
        self.assertEqual(report["sources"], fixture["sources"])
        self.assertEqual(report["assumptions"], fixture["issues"])

    def test_missing_lane_count_does_not_synthesize_lanes(self):
        source = self.scratch / "unknown-lanes.osm"
        document = ElementTree.parse(FIXTURES / "audit-example.osm")
        main = document.find("way[@id='-200']")
        main.remove(main.find("tag[@k='lanes']"))
        document.write(source)
        graph, report = self.audit_osm(source)
        edge = next(edge for edge in graph["edges"] if edge["wayId"] == "-200")
        self.assertIsNone(edge["laneCount"])
        self.assertFalse(any(lane["edgeId"] == edge["id"] for lane in graph["lanes"]))
        self.assertEqual(report["coverage"]["laneCount"]["unknown"], 1)
        self.assertIn(("connectivity-lane-count-unknown", "-900"), {
            (item["code"], item["subjectId"]) for item in report["issues"]
        })

    def test_xml_requires_an_explicit_synthetic_fixture_declaration(self):
        source = self.scratch / "undeclared.osm"
        source.write_text('<osm version="0.6" generator="other"/>', encoding="utf-8")
        result = self.run_audit(source)
        self.assertEqual(result.returncode, 2)
        self.assertIn("HIGHWAY LAB synthetic fixture", result.stderr)
        self.assertFalse(self.output.exists())

    def test_invalid_stage_references_exit_with_actionable_error(self):
        fixture = json.loads((FIXTURES / "stage.json").read_text(encoding="utf-8"))
        fixture["connections"][0]["toLaneId"] = "missing-lane"
        source = self.scratch / "invalid.json"
        source.write_text(json.dumps(fixture), encoding="utf-8")
        result = self.run_audit(source)
        self.assertEqual(result.returncode, 2)
        self.assertIn("missing-lane", result.stderr)
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
