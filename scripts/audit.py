"""Audit local HIGHWAY LAB fixtures. Uses only the Python standard library."""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import re
from xml.etree import ElementTree


XML_GENERATOR = "HIGHWAY LAB synthetic fixture"
HIGHWAYS = {"motorway", "motorway_link"}
STATUSES = ("synthetic", "source", "verified", "inferred", "unknown")
DIRECTIONS = {
    "yes": ("forward",), "1": ("forward",), "true": ("forward",),
    "-1": ("backward",),
    "no": ("forward", "backward"), "0": ("forward", "backward"),
    "false": ("forward", "backward"),
}
DIRECTIONAL_TAGS = {
    "lanes", "maxspeed", "destination", "destination:lanes", "turn:lanes", "change:lanes",
}
WAY_TAGS = {"highway", "oneway", "ref", "name", "bridge", "tunnel", "layer"} | DIRECTIONAL_TAGS
WAY_TAGS |= {f"{key}:{direction}" for key in DIRECTIONAL_TAGS for direction in ("forward", "backward")}
LANE_TAGS = {"destination": "destination:lanes", "turn": "turn:lanes", "change": "change:lanes"}
MAPPING_TOKEN = re.compile(r"(?:[1-9][0-9]*|\([1-9][0-9]*\))")


class Audit:
    def __init__(self):
        self.issues = []
        self.coverage = defaultdict(Counter)

    def issue(self, code, subject_id, detail):
        self.issues.append({"code": code, "subjectId": subject_id, "detail": detail})

    def record(self, field, value, status="synthetic"):
        self.coverage[field][status if value is not None else "unknown"] += 1

    def report(self, counts, **provenance):
        coverage = {}
        for field, statuses in sorted(self.coverage.items()):
            applicable = sum(statuses.values())
            coverage[field] = {
                "applicable": applicable,
                **{status: statuses[status] for status in STATUSES},
                "unknownRate": statuses["unknown"] / applicable,
            }
        return {
            "mode": "synthetic", "auditVersion": "1", "counts": counts, "coverage": coverage,
            "issues": self.issues, **provenance,
        }


def indexed(items, kind):
    if not isinstance(items, list):
        raise ValueError(f"{kind} must be an array")
    result = {}
    for item in items:
        item_id = item.get("id") if isinstance(item, dict) else None
        if not isinstance(item_id, str) or not item_id or item_id in result:
            raise ValueError(f"{kind} has a missing or duplicate ID ({item_id})")
        result[item_id] = item
    return result


def osm_tags(element, audit):
    tags = {}
    for tag in element.findall("tag"):
        key, value = tag.attrib["k"], tag.attrib["v"]
        if key in tags:
            audit.issue("duplicate-tag", element.attrib["id"], key)
            tags[key] = None
        else:
            tags[key] = value
    return tags


def positive_int(value):
    return int(value) if value and re.fullmatch(r"[1-9][0-9]*", value) else None


def directional_tag(tags, key, direction, *, allow_shared=True):
    directional_key = f"{key}:{direction}"
    if directional_key in tags:
        return tags[directional_key]
    return tags.get(key) if allow_shared else None


def lane_count(tags, direction, bidirectional, audit, way_id):
    total = positive_int(tags.get("lanes"))
    forward = positive_int(tags.get("lanes:forward"))
    backward = positive_int(tags.get("lanes:backward"))
    if bidirectional and total and forward and backward and forward + backward != total:
        audit.issue("lane-count-conflict", way_id, "lanes differs from lanes:forward + lanes:backward")
        return None
    directional = directional_tag(tags, "lanes", direction, allow_shared=not bidirectional)
    count = positive_int(directional)
    if not bidirectional and total and count and total != count:
        audit.issue("lane-count-conflict", way_id, f"lanes differs from lanes:{direction}")
        return None
    if count is None:
        code = "unknown-lane-count" if directional is None else "unsupported-lane-count"
        audit.issue(code, way_id, f"{direction}: {directional}")
    return count


def split_values(value):
    return [item.strip() for item in value.split(";") if item.strip()]


def lane_tags(tags, count, direction, bidirectional, audit, way_id):
    values = {}
    for field, key in LANE_TAGS.items():
        value = directional_tag(tags, key, direction, allow_shared=not bidirectional)
        if value is None:
            if bidirectional and key in tags and f"{key}:{direction}" not in tags:
                audit.issue("ambiguous-lane-tag", way_id, f"{key} has no {direction} lane ordering")
            continue
        lanes = value.split("|")
        if len(lanes) != count:
            audit.issue("lane-tag-count-conflict", way_id, f"{key}: {len(lanes)} values for {count} lanes")
            continue
        values[field] = [split_values(lane) for lane in lanes]
    return values


def split_at_shared_nodes(node_ids, shared_nodes):
    start = 0
    for index, node_id in enumerate(node_ids[1:], 1):
        if node_id in shared_nodes or index == len(node_ids) - 1:
            yield node_ids[start:index + 1]
            start = index


def export_way(way_id, node_ids, tags, nodes, shared_nodes, audit):
    direction_tag = tags.get("oneway")
    directions = DIRECTIONS.get(direction_tag, ())
    audit.record("wayDirection", directions or None)
    missing = [node_id for node_id in node_ids if node_id not in nodes]
    shape_is_valid = len(node_ids) >= 2 and not missing and all(
        nodes[left]["coordinates"] != nodes[right]["coordinates"]
        for left, right in zip(node_ids, node_ids[1:])
    )
    audit.record("wayGeometry", shape_is_valid or None)
    if not shape_is_valid:
        detail = f"Missing nodes: {', '.join(missing)}" if missing else "Insufficient or repeated coordinates"
        audit.issue("invalid-geometry", way_id, detail)
    if not directions:
        code = "unknown-direction" if direction_tag is None else "unsupported-direction"
        audit.issue(code, way_id, f"oneway={direction_tag}")
    for key in sorted(tags.keys() - WAY_TAGS):
        audit.issue("unsupported-tag", way_id, f"{key}={tags[key]}")
    if not shape_is_valid:
        return
    bidirectional = len(directions) == 2
    for direction in directions:
        count = lane_count(tags, direction, bidirectional, audit, way_id)
        per_lane = lane_tags(tags, count, direction, bidirectional, audit, way_id) if count else {}
        speed_tag = directional_tag(tags, "maxspeed", direction)
        speed = positive_int(speed_tag)
        if speed_tag is not None and speed is None:
            audit.issue("unsupported-maxspeed", way_id, f"{direction}: {speed_tag}")
        destination = split_values(directional_tag(tags, "destination", direction) or "") or None
        travel_order = node_ids if direction == "forward" else list(reversed(node_ids))
        for index, segment in enumerate(split_at_shared_nodes(travel_order, shared_nodes)):
            edge_id = f"{way_id}:{direction}:{index}"
            edge = {
                "id": edge_id, "wayId": way_id, "direction": direction, "nodeIds": segment,
                "coordinates": [nodes[node_id]["coordinates"] for node_id in segment],
                "highway": tags["highway"], "ref": tags.get("ref"), "name": tags.get("name"),
                "structures": {key: tags[key] for key in ("bridge", "tunnel", "layer") if key in tags},
                "laneCount": count, "speedKmh": speed, "destination": destination,
            }
            for field in ("laneCount", "speedKmh", "destination"):
                audit.record(field, edge[field])
            edge_lanes = []
            for lane_index in range(count or 0):
                lane = {"id": f"{edge_id}:{lane_index}", "edgeId": edge_id, "indexLeft": lane_index}
                for field in LANE_TAGS:
                    lane[field] = per_lane[field][lane_index] if field in per_lane else None
                audit.record("laneChange", lane["change"] or None)
                edge_lanes.append(lane)
            yield edge, edge_lanes


def parse_mapping(raw):
    pairs = []
    origins = set()
    for clause in (raw or "").split("|"):
        origin, separator, targets = clause.partition(":")
        if not separator or positive_int(origin) is None or origin in origins:
            raise ValueError("Expected one mapping per positive source lane")
        origins.add(origin)
        seen = set()
        for target in targets.split(","):
            if not MAPPING_TOKEN.fullmatch(target):
                raise ValueError("Expected numeric destination lane, optionally parenthesized")
            index = int(target.strip("()")) - 1
            if index in seen:
                raise ValueError("Duplicate target lane for the same origin")
            seen.add(index)
            kind = "requiresLaneChange" if target.startswith("(") else "continuous"
            pairs.append((int(origin) - 1, index, kind))
    return pairs


def resolve_connectivity(relation_id, members, raw, starts, ends, audit):
    refs = {}
    expected = {"from": "way", "via": "node", "to": "way"}
    for member in members:
        role = member["role"]
        if role in refs or member["type"] != expected.get(role):
            audit.issue("unsupported-connectivity", relation_id, "Expected one from way, via node and to way")
            return
        refs[role] = member["ref"]
    if refs.keys() != expected.keys():
        audit.issue("unsupported-connectivity", relation_id, "Expected one from way, via node and to way")
        return
    inbound = [edge for edge in ends[refs["via"]] if edge["wayId"] == refs["from"]]
    outbound = [edge for edge in starts[refs["via"]] if edge["wayId"] == refs["to"]]
    if len(inbound) != 1 or len(outbound) != 1 or inbound[0]["id"] == outbound[0]["id"]:
        audit.issue("connectivity-edge-conflict", relation_id, "Members do not identify a unique directed transition")
        return
    source, target = inbound[0], outbound[0]
    if source["laneCount"] is None or target["laneCount"] is None:
        audit.issue("connectivity-lane-count-unknown", relation_id, "Both member lane counts are required")
        return
    try:
        pairs = parse_mapping(raw)
    except ValueError as error:
        audit.issue("unsupported-connectivity", relation_id, f"{raw}: {error}")
        return
    if any(origin >= source["laneCount"] or index >= target["laneCount"] for origin, index, _ in pairs):
        audit.issue("connectivity-lane-out-of-range", relation_id, raw)
        return
    return [
        {
            "fromLaneId": f'{source["id"]}:{origin}', "toLaneId": f'{target["id"]}:{index}',
            "fromEdgeId": source["id"], "toEdgeId": target["id"], "kind": kind,
            "relationId": relation_id, "status": "synthetic",
        }
        for origin, index, kind in pairs
    ]


def osm_inventory(root, audit):
    if root.tag != "osm" or root.get("version") != "0.6":
        raise ValueError("Expected OSM XML version 0.6")
    if root.get("generator") != XML_GENERATOR:
        raise ValueError(f'Expected an explicitly fictional input with generator="{XML_GENERATOR}"')

    nodes = {}
    for node in indexed([el.attrib for el in root.findall("node")], "OSM nodes").values():
        lon, lat = float(node["lon"]), float(node["lat"])
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            audit.issue("invalid-node", node["id"], "Coordinates are outside geographic ranges")
            continue
        nodes[node["id"]] = {"id": node["id"], "coordinates": [lon, lat]}
    junctions = []
    for node in root.findall("node"):
        tags = osm_tags(node, audit)
        node_id = node.attrib["id"]
        if tags.get("highway") == "motorway_junction" and node_id in nodes:
            junctions.append({"nodeId": node_id, "tags": tags, "status": "synthetic"})

    ways = []
    node_uses = Counter()
    indexed([element.attrib for element in root.findall("way")], "OSM ways")
    for way in root.findall("way"):
        tags = osm_tags(way, audit)
        if tags.get("highway") in HIGHWAYS:
            node_ids = [node.attrib["ref"] for node in way.findall("nd")]
            ways.append((way.attrib["id"], node_ids, tags))
            node_uses.update(node_ids)
    shared_nodes = {node_id for node_id, uses in node_uses.items() if uses > 1}

    starts, ends = defaultdict(list), defaultdict(list)
    edges, lanes = [], []
    for way_id, node_ids, tags in ways:
        for edge, edge_lanes in export_way(way_id, node_ids, tags, nodes, shared_nodes, audit):
            edges.append(edge)
            lanes.extend(edge_lanes)
            starts[edge["nodeIds"][0]].append(edge)
            ends[edge["nodeIds"][-1]].append(edge)

    mappings, restrictions = defaultdict(list), []
    indexed([el.attrib for el in root.findall("relation")], "OSM relations")
    for relation in root.findall("relation"):
        relation_id = relation.attrib["id"]
        tags = osm_tags(relation, audit)
        members = [member.attrib for member in relation.findall("member")]
        relation_type = tags.get("type") or ""
        if relation_type == "connectivity":
            resolved = resolve_connectivity(relation_id, members, tags.get("connectivity"), starts, ends, audit)
            for mapping in resolved or []:
                pair = mapping["fromLaneId"], mapping["toLaneId"]
                mappings[pair].append(mapping)
        elif relation_type.startswith("restriction") or any(key.startswith("restriction") for key in tags):
            audit.issue("unsupported-restriction", relation_id, "Preserved for review in graph.json")
            restrictions.append({"id": relation_id, "tags": tags, "members": members, "status": "unknown"})

    lane_connections = []
    for pair, candidates in mappings.items():
        if len({mapping["kind"] for mapping in candidates}) > 1:
            for mapping in candidates:
                audit.issue("connectivity-relation-conflict", mapping["relationId"], f"{pair[0]} → {pair[1]}")
            continue
        lane_connections.append(candidates[0])

    node_transitions = []
    mapped_pairs = {(item["fromEdgeId"], item["toEdgeId"]) for item in lane_connections}
    for node_id, incoming in ends.items():
        for source in incoming:
            for target in starts[node_id]:
                if source["id"] == target["id"] or (
                    source["wayId"] == target["wayId"] and source["direction"] != target["direction"]
                ):
                    continue
                pair = source["id"], target["id"]
                node_transitions.append({"fromEdgeId": pair[0], "toEdgeId": pair[1], "nodeId": node_id})
                audit.record("nodeTransitionMapping", True if pair in mapped_pairs else None)
    for restriction in restrictions:
        audit.record("restriction", None)

    inventory = {
        "mode": "synthetic", "formatVersion": "1", "nodes": list(nodes.values()), "edges": edges,
        "lanes": lanes, "junctionNodes": junctions, "nodeTransitions": node_transitions,
        "laneConnections": lane_connections, "restrictions": restrictions,
    }
    counts = inventory_counts(edges, lanes, lane_connections)
    return inventory, {
        **counts, "roadWays": len(ways), "nodeTransitions": len(node_transitions),
        "restrictions": len(restrictions),
    }


def inventory_counts(edges, lanes, connections):
    return {
        "directedEdges": len(edges), "lanes": len(lanes), "laneConnections": len(connections),
        "continuous": sum(item["kind"] == "continuous" for item in connections),
        "requiresLaneChange": sum(item["kind"] == "requiresLaneChange" for item in connections),
    }


def stage_report(stage, audit, source):
    if not isinstance(stage, dict) or stage.get("mode") != "synthetic" or stage.get("schemaVersion") != "1":
        raise ValueError("Expected a synthetic stage with schemaVersion 1")
    edges = indexed(stage["edges"], "Stage edges")
    lanes = indexed(stage["lanes"], "Stage lanes")
    sources = indexed(stage["sources"], "Stage sources")
    if not edges or not lanes or not sources:
        raise ValueError("Stage requires edges, lanes and source records")
    for item in sources.values():
        if any(not isinstance(item.get(key), str) or not item[key].strip() for key in ("name", "license", "date")):
            raise ValueError(f'Source {item["id"]} is missing provenance')

    def record_evidence(field, value, evidence):
        status = evidence["status"]
        ids = evidence["sourceIds"]
        if status not in {"synthetic", "unknown"} or not isinstance(ids, list):
            raise ValueError(f"Invalid synthetic evidence for {field}")
        if (status == "synthetic" and not ids) or any(not isinstance(key, str) or key not in sources for key in ids):
            raise ValueError(f"Invalid source reference for {field}")
        audit.record(field, value, status)

    def record_fact(field, fact):
        record_evidence(field, fact["value"], fact["evidence"])

    for edge_id, edge in edges.items():
        points = edge["points"]
        if not positive_number(edge["lengthM"]) or len(points) < 2 or any(
            not isinstance(point, list) or len(point) != 2 or not all(map(finite_number, point))
            for point in points
        ) or any(left == right for left, right in zip(points, points[1:])):
            raise ValueError(f"Invalid geometry on stage edge {edge_id}")
        if not edge["lanes"]:
            raise ValueError(f"Missing lanes on stage edge {edge_id}")
        for index, lane_id in enumerate(edge["lanes"]):
            lane = lanes.get(lane_id, {})
            if lane.get("edgeId") != edge_id or lane.get("indexLeft") != index:
                raise ValueError(f"Invalid lane {lane_id} or lane order on edge {edge_id}")
        for field in ("direction", "speedKmh", "destination"):
            record_fact(field, edge[field])
        for field in ("laneCount", "geometry"):
            record_evidence(field, True, edge[field])

    for lane_id, lane in lanes.items():
        edge = edges.get(lane["edgeId"])
        index = lane["indexLeft"]
        if not edge or type(index) is not int or not 0 <= index < len(edge["lanes"]) or edge["lanes"][index] != lane_id:
            raise ValueError(f"Invalid edge reference or index on stage lane {lane_id}")
        if not positive_number(lane["widthM"]):
            raise ValueError(f"Invalid width on stage lane {lane_id}")
        for field in ("changeLeft", "changeRight"):
            record_fact("laneChange", lane[field])

    connections = stage["connections"]
    seen = set()
    continuous_from = {}
    for item in connections:
        from_id, to_id = item["fromLaneId"], item["toLaneId"]
        if from_id not in lanes or to_id not in lanes:
            raise ValueError(f"Stage connection refers to a missing lane: {from_id} → {to_id}")
        front, back = edges[lanes[from_id]["edgeId"]], edges[lanes[to_id]["edgeId"]]
        if front["id"] == back["id"] or front["toNodeId"] != back["fromNodeId"]:
            raise ValueError(f"Stage connection has mismatched nodes: {from_id} → {to_id}")
        kind = item["kind"]
        if kind not in {"continuous", "requiresLaneChange"} or (from_id, to_id) in seen:
            raise ValueError(f"Invalid or repeated stage connection: {from_id} → {to_id}")
        if kind == "continuous":
            if from_id in continuous_from:
                raise ValueError(f"Stage lane {from_id} has multiple continuous connections")
            continuous_from[from_id] = to_id
        seen.add((from_id, to_id))
        record_evidence("laneConnection", True, item["evidence"])

    for item in stage["junctions"]:
        edge = edges.get(item["edgeId"])
        distance = item["distanceM"]
        if not edge or not finite_number(distance) or not 0 <= distance <= edge["lengthM"]:
            raise ValueError(f'Invalid junction position on {item["edgeId"]}')
        record_evidence("junction", True, item["evidence"])

    merge_edges = set()
    merge_feeders = set()
    for item in stage.get("merges", []):
        edge_id, feeder_id = item["edgeId"], item["feederLaneId"]
        approach = edges.get(edge_id)
        feeder = lanes.get(feeder_id)
        target = continuous_from.get(feeder_id)
        sharing = sum(continuous_from.get(lane_id) == target for lane_id in approach["lanes"]) if approach else 0
        if (not approach or not feeder or not target or sharing != 1 or feeder["edgeId"] == edge_id
                or edge_id in merge_edges or feeder_id in merge_feeders):
            raise ValueError(f"Invalid merge connections for {edge_id}")
        merge_edges.add(edge_id)
        merge_feeders.add(feeder_id)
        record_evidence("merge", True, item["evidence"])

    start = lanes.get(stage["startLaneId"], {})
    if start.get("edgeId") != stage["startEdgeId"]:
        raise ValueError("Stage start lane must belong to the start edge")
    for goal_id in stage["goalEdgeIds"]:
        if goal_id not in edges or goal_id == stage["startEdgeId"]:
            raise ValueError(f"Invalid stage goal {goal_id}")

    return audit.report(
        inventory_counts(edges, lanes, connections), source=source, stageId=stage["id"],
        sources=stage["sources"], assumptions=stage["issues"],
    )


def finite_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def positive_number(value):
    return finite_number(value) and value > 0


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def markdown_report(report):
    source = report["source"]
    lines = [
        "# HIGHWAY LAB データ監査", "", "対象は架空データです。", "",
        f'- 入力 `{source["file"]}`', f'- SHA-256 `{source["sha256"]}`', "",
        "## 出典", "",
    ]
    for item in report["sources"]:
        date = f' / {item["date"]}' if "date" in item else ""
        lines.append(f'- {item["name"]} / {item["license"]}{date}')
    lines.extend(["", "## 集計", ""])
    lines.extend(f"- {key} {value}" for key, value in report["counts"].items())
    lines.extend([
        "", "## 根拠の内訳", "",
        "| 項目 | 適用 | 架空 | 出典 | 照合済み | 推定 | 不明 | 不明率 |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ])
    for field, values in report["coverage"].items():
        cells = [field, values["applicable"], *(values[key] for key in STATUSES), f'{values["unknownRate"]:.1%}']
        lines.append("| " + " | ".join(map(str, cells)) + " |")
    lines.extend(["", "## 仮定と確認事項", ""])
    lines.extend(f"- {assumption}" for assumption in report["assumptions"])
    lines.extend(f'- `{item["code"]}` ({item["subjectId"]}) {item["detail"]}' for item in report["issues"])
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description="Audit a local fictional stage JSON or OSM XML fixture.")
    parser.add_argument("input", type=Path, help="Synthetic stage JSON, .osm or .xml file")
    parser.add_argument("--out-dir", required=True, type=Path, help="Directory for reports and the XML graph inventory")
    args = parser.parse_args()
    try:
        contents = args.input.read_bytes()
        source = {"file": args.input.name, "sha256": hashlib.sha256(contents).hexdigest()}
        audit = Audit()
        inventory = None
        suffix = args.input.suffix.lower()
        if suffix in {".osm", ".xml"}:
            inventory, counts = osm_inventory(ElementTree.fromstring(contents), audit)
            report = audit.report(
                counts, source=source, sources=[{
                    "name": "HIGHWAY LAB 架空OSM XML", "license": "プロジェクト作成・外部データなし",
                }], assumptions=[
                    "ノード接続は方向付きの道路形状を表します。車線接続は明示されたrelationのみを収録します。",
                    "走行規制は未対応で、graph.json に確認対象として記録します。",
                ],
            )
        elif suffix == ".json":
            report = stage_report(json.loads(contents), audit, source)
        else:
            raise ValueError("Expected a .json, .osm or .xml input file")
        args.out_dir.mkdir(parents=True, exist_ok=True)
        if inventory is not None:
            write_json(args.out_dir / "graph.json", inventory)
        write_json(args.out_dir / "audit.json", report)
        (args.out_dir / "audit.md").write_text(markdown_report(report), encoding="utf-8")
    except (OSError, ValueError, OverflowError, TypeError, KeyError, ElementTree.ParseError) as error:
        parser.exit(2, f"Fixture audit failed: {error}\n")
    print(f"Audit reports written to {args.out_dir}")


if __name__ == "__main__":
    main()
