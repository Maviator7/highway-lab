import { SIGNAL_TICKS, SHIFT_TICKS } from './traffic';
import { laneOffset, type Edge, type Graph, type Point } from './model';
import { CHANGE_DURATION, DT, MERGE_VEHICLE_COLOR, type Vehicle, type Drive, type DriveEvent } from './sim';
export type RoadView = {
  radar?: boolean;
  quality?: import('./surface').Quality;
  graph: Graph;
  drive?: Drive;
  event?: DriveEvent;
  history?: Drive['history'];
  settingsGoal?: string;
  settingsStartLaneId?: string;
};
type Segment = { from: Point; to: Point; start: number; length: number; dx: number; dy: number };
const roads = new WeakMap<Edge, { spans: Segment[]; length: number }>();
export const players = ['#a5b9bc', '#c5a792', '#99a9bd', '#99b4a5'];

export function section(edge: Edge, s: number, offset: number): { point: Point; vector: Point } {
  let geometry = roads.get(edge);
  if (!geometry) {
    let length = 0;
    const spans = edge.points.slice(1).map((to, index) => {
      const from = edge.points[index];
      const dx = to[0] - from[0];
      const dy = to[1] - from[1];
      const segmentLength = Math.hypot(dx, dy);
      const span = {
        from,
        to,
        start: length,
        length: segmentLength,
        dx: dx / segmentLength,
        dy: dy / segmentLength,
      };
      length += segmentLength;
      return span;
    });
    geometry = { spans, length };
    roads.set(edge, geometry);
  }
  const along = (Math.max(0, Math.min(edge.lengthM, s)) / edge.lengthM) * geometry.length;
  const span = geometry.spans.find((item) => along < item.start + item.length) ?? geometry.spans.at(-1)!;
  const from = along - span.start;
  // Keep the waiting lane beside through traffic until a merge is accepted.
  const link = edge.id === 'merge-feeder';
  const x = span.from[0] + from * span.dx;
  const side = link ? Math.max(x, edge.points.at(-1)![0] + 3.6) : x;
  if (side > x) return { point: [side + offset, span.from[1] + from * span.dy], vector: [0, 1] };
  return {
    point: [x + offset * span.dy, span.from[1] + from * span.dy - offset * span.dx],
    vector: [span.dx, span.dy],
  };
}

export function pose(graph: Graph, laneId: string, s: number, offset = laneOffset(graph, laneId)) {
  return section(graph.edges.get(graph.lanes.get(laneId)!.edgeId)!, s, offset);
}

export function sample(edge: Edge, offset: number, from: number, to: number): Point[] {
  const count = Math.max(1, Math.ceil((to - from) / 8));
  return Array.from(
    { length: count + 1 },
    (_, index) => section(edge, from + ((to - from) * index) / count, offset).point,
  );
}

function eased(progress: number) {
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
}

export function displayDrive(drive: Drive | undefined, previous: Drive | undefined, ratio: number) {
  if (!drive) return;
  const graph = drive.graph;
  const currentOffset = (state: Drive) => {
    if (!state.change) return laneOffset(graph, state.laneId);
    const left = laneOffset(graph, state.change.from);
    const right = laneOffset(graph, state.change.to);
    return left + (right - left) * eased(state.change.elapsed / CHANGE_DURATION);
  };
  const roadId = graph.lanes.get(drive.laneId)!.edgeId;
  const sameRoad = previous && graph.lanes.get(previous.laneId)?.edgeId === roadId;
  const s = sameRoad ? previous.s + (drive.s - previous.s) * ratio : drive.s;
  const offset = sameRoad
    ? currentOffset(previous) + (currentOffset(drive) - currentOffset(previous)) * ratio
    : currentOffset(drive);
  const result = pose(graph, drive.laneId, s, offset+.38*((previous?.steer??0)*(1-ratio)+(drive.steer??0)*ratio));
  if (drive.entry && drive.laneId === drive.entry.merge.targetLaneId) {
    const merged = drive.logs.find((event) => event.kind === 'entry-merged');
    if (merged) result.point[0] += 3.6 * (1 - eased(Math.max(s / 28, ((drive.tick - merged.tick) * DT) / 1.25)));
  }
  return result;
}

export function trafficPose(graph: Graph, car: Pick<Vehicle, 'laneId' | 'color' | 'move'>, s: number) {
  const result = pose(graph, car.laneId, s);
  if (car.move) {
    const t = (car.move.ticks - SIGNAL_TICKS) / SHIFT_TICKS;
    const to = pose(graph, car.move.to, s);
    result.point[0] += (to.point[0] - result.point[0]) * eased(t);
    result.point[1] += (to.point[1] - result.point[1]) * eased(t);
    if (t > 0) result.vector[0] += car.move.side * 0.09 * Math.sin(Math.PI * t);
  }
  if (s < 0) result.point[1] += s;
  if (car.color === MERGE_VEHICLE_COLOR && [...graph.merges.values()].some((m) => car.laneId === m.targetLaneId)) {
    result.point[0] += 3.6 * (1 - eased(s / 28));
  }
  return result;
}
