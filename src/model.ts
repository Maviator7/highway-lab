import Ajv from 'ajv';
import schema from '../schemas/stage.schema.json';

type Status = 'source' | 'verified' | 'inferred' | 'unknown' | 'synthetic';
type Evidence = { status: Status; sourceIds: string[]; checkedAt?: string };
type Fact<T> = { value: T | null; evidence: Evidence };
export type Point = [number, number];
type Source = { id: string; name: string; date: string; license: string; url?: string };
export type Edge = {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  points: Point[];
  lengthM: number;
  lanes: string[];
  speedKmh: Fact<number>;
  direction: Fact<'forward'>;
  laneCount: Evidence;
  geometry: Evidence;
  destination: Fact<string>;
  signDirection?: 'left' | 'straight' | 'right';
};
export type Lane = {
  id: string;
  edgeId: string;
  indexLeft: number;
  widthM: number;
  changeLeft: Fact<boolean>;
  changeRight: Fact<boolean>;
};
type Connection = { fromLaneId: string; toLaneId: string; kind: 'continuous' | 'requiresLaneChange'; evidence: Evidence };
type Junction = { edgeId: string; distanceM: number; label: string; evidence: Evidence };
type Merge = { edgeId: string; feederLaneId: string; evidence: Evidence };
export type MergeConnection = Merge & { sharedLaneId: string; targetLaneId: string };
export type Stage = {
  schemaVersion: '1';
  id: string;
  title: string;
  mode: 'synthetic' | 'real';
  sources: Source[];
  edges: Edge[];
  lanes: Lane[];
  connections: Connection[];
  junctions: Junction[];
  merges?: Merge[];
  startEdgeId: string;
  startLaneId: string;
  goalEdgeIds: string[];
  trafficSeed: number;
  reviewedAt?: string;
  issues: string[];
};
export type Graph = {
  stage: Stage;
  edges: ReadonlyMap<string, Edge>;
  lanes: ReadonlyMap<string, Lane>;
  next: ReadonlyMap<string, Connection>;
  reachable: ReadonlyMap<string, ReadonlySet<string>>;
  merges: ReadonlyMap<string, MergeConnection>;
};
export class StageError extends Error {}

const validate = new Ajv({ allErrors: true, strict: true, strictTypes: false }).compile<Stage>(schema);

function byId<T extends { id: string }>(items: T[], label: string, issues: string[]) {
  const map = new Map(items.map(item => [item.id, item]));
  if (map.size !== items.length) issues.push(`${label}IDが重複しています。`);
  return map;
}

function dateIsFresh(date: string | undefined, now: Date) {
  if (!date) return false;
  const checked = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(checked.getTime()) || checked.toISOString().slice(0, 10) !== date) return false;
  const age = now.getTime() - checked.getTime();
  return age >= 0 && age <= 91 * 86_400_000 - 1;
}

export function prepareStage(raw: unknown, now = new Date()): Graph {
  if (!validate(raw)) {
    const issues = validate.errors?.map(error => `${error.instancePath || '/'} ${error.message}`).join(' / ');
    throw new StageError(`ステージ形式が不正です。 ${issues ?? ''}`);
  }

  const stage = raw;
  const issues: string[] = [];
  const sources = byId(stage.sources, '出典', issues);
  const edges = byId(stage.edges, '道路', issues);
  const lanes = byId(stage.lanes, '車線', issues);
  const next = new Map<string, Connection>();
  const predecessors = new Map<string, string[]>();
  const merges = new Map<string, MergeConnection>();
  const distinctConnections = new Set<string>();
  const evidence: Evidence[] = [];
  const critical: { label: string; evidence: Evidence; known: boolean }[] = [];

  for (const edge of stage.edges) {
    if (edge.points.some(([x, y], index) => index > 0 && x === edge.points[index - 1][0] && y === edge.points[index - 1][1])) {
      issues.push(`${edge.id}に重複する連続座標があります。`);
    }
    edge.lanes.forEach((id, index) => {
      const lane = lanes.get(id);
      if (lane?.edgeId !== edge.id || lane.indexLeft !== index) issues.push(`${edge.id}の車線順序または参照が不正です。`);
    });
    evidence.push(edge.geometry);
    critical.push(
      { label: `${edge.id} 方向`, evidence: edge.direction.evidence, known: edge.direction.value !== null },
      { label: `${edge.id} 車線数`, evidence: edge.laneCount, known: true },
      { label: `${edge.id} 速度`, evidence: edge.speedKmh.evidence, known: edge.speedKmh.value !== null },
      { label: `${edge.id} 行き先`, evidence: edge.destination.evidence, known: edge.destination.value !== null },
    );
  }
  for (const lane of stage.lanes) {
    const parent = edges.get(lane.edgeId);
    if (parent?.lanes[lane.indexLeft] !== lane.id) issues.push(`${lane.id}の道路参照が不正です。`);
    for (const change of [lane.changeLeft, lane.changeRight]) {
      critical.push({ label: `${lane.id} 変更可否`, evidence: change.evidence, known: change.value !== null });
    }
  }
  for (const connection of stage.connections) {
    const from = lanes.get(connection.fromLaneId);
    const to = lanes.get(connection.toLaneId);
    const front = from && edges.get(from.edgeId);
    const back = to && edges.get(to.edgeId);
    if (!front || !back || front.id === back.id || front.toNodeId !== back.fromNodeId) {
      issues.push(`${connection.fromLaneId} → ${connection.toLaneId} の接続点または参照が不正です。`);
      continue;
    }
    const key = JSON.stringify([connection.fromLaneId, connection.toLaneId]);
    if (distinctConnections.has(key)) issues.push(`接続 ${key} が重複しています。`);
    distinctConnections.add(key);
    critical.push({ label: `接続 ${key}`, evidence: connection.evidence, known: true });
    if (connection.kind === 'continuous') {
      if (next.has(connection.fromLaneId)) issues.push(`${connection.fromLaneId}に連続接続が複数あります。`);
      next.set(connection.fromLaneId, connection);
      const incoming = predecessors.get(connection.toLaneId) ?? [];
      incoming.push(connection.fromLaneId);
      predecessors.set(connection.toLaneId, incoming);
    }
  }
  for (const junction of stage.junctions) {
    const road = edges.get(junction.edgeId);
    if (!road || junction.distanceM > road.lengthM) issues.push(`分岐 ${junction.label} の位置が不正です。`);
    critical.push({ label: junction.label, evidence: junction.evidence, known: true });
  }
  for (const merge of stage.merges ?? []) {
    const approach = edges.get(merge.edgeId);
    const feeder = lanes.get(merge.feederLaneId);
    const targetLaneId = next.get(merge.feederLaneId)?.toLaneId;
    const shared = approach?.lanes.filter(id => next.get(id)?.toLaneId === targetLaneId);
    if (!approach || !feeder || !targetLaneId || shared?.length !== 1 || feeder.edgeId === approach.id
      || merges.has(approach.id) || [...merges.values()].some(item => item.feederLaneId === feeder.id)) {
      issues.push(`合流 ${merge.edgeId} の連続接続が不正です。`);
      continue;
    }
    merges.set(approach.id, { ...merge, sharedLaneId: shared[0], targetLaneId });
    critical.push({ label: `${approach.id} 合流`, evidence: merge.evidence, known: true });
  }
  if (lanes.get(stage.startLaneId)?.edgeId !== stage.startEdgeId || stage.goalEdgeIds.includes(stage.startEdgeId)) {
    issues.push('開始地点と目的地点の指定が不正です。');
  }
  const reachable = new Map<string, Set<string>>();
  for (const id of stage.goalEdgeIds) {
    const goal = edges.get(id);
    if (!goal) {
      issues.push(`目的道路 ${id} が存在しません。`);
      continue;
    }
    const queued = [...goal.lanes];
    const seen = new Set(queued);
    for (let i = 0; i < queued.length; i++) {
      for (const previous of predecessors.get(queued[i]) ?? []) {
        if (seen.has(previous)) continue;
        seen.add(previous);
        queued.push(previous);
      }
    }
    if (!edges.get(stage.startEdgeId)?.lanes.some(laneId => seen.has(laneId))) {
      issues.push(`目的道路 ${id} に到達可能な開始車線がありません。`);
    }
    reachable.set(id, seen);
  }

  evidence.push(...critical.map(field => field.evidence));
  for (const item of evidence) {
    if (item.sourceIds.some(id => !sources.has(id)) || (item.status !== 'unknown' && !item.sourceIds.length)) {
      issues.push('出典の参照が不正です。');
      break;
    }
  }
  if (stage.mode === 'synthetic' && evidence.some(item => item.status !== 'synthetic' && item.status !== 'unknown')) {
    issues.push('架空ステージの根拠ラベルが不正です。');
  }

  if (stage.mode === 'real') {
    if (!dateIsFresh(stage.reviewedAt, now)) issues.push('実在ステージの検証日が欠損または期限切れです。再確認が必要です。');
    const unsupported = critical.filter(field => !field.known || field.evidence.status !== 'verified'
      || field.evidence.sourceIds.length < 2 || !dateIsFresh(field.evidence.checkedAt, now));
    if (unsupported.length) issues.push(`実在ステージの重要項目が未検証です（${unsupported[0].label} ほか）。`);
    // At this stage there is no admitted real-stage dataset or review inventory.
    issues.push('このバージョンでは実在ステージの走行を利用できません。');
  }
  if (issues.length) throw new StageError(issues.join(' '));
  return { stage, edges, lanes, next, reachable, merges };
}

export function qualifyingLanes(graph: Graph, edgeId: string, goalEdgeId: string): string[] {
  return graph.edges.get(edgeId)?.lanes.filter(id => graph.reachable.get(goalEdgeId)?.has(id)) ?? [];
}

export function laneOffset(graph: Graph, laneId: string): number {
  const lane = graph.lanes.get(laneId)!;
  const road = graph.edges.get(lane.edgeId)!;
  const widths = road.lanes.map(id => graph.lanes.get(id)!.widthM);
  const left = -widths.reduce((sum, width) => sum + width, 0) / 2;
  return left + widths.slice(0, lane.indexLeft).reduce((sum, width) => sum + width, 0) + lane.widthM / 2;
}

export function laneLabel(graph: Graph, laneId: string) {
  const lane = graph.lanes.get(laneId)!;
  const count = graph.edges.get(lane.edgeId)!.lanes.length;
  if (count === 1) return '単一車線';
  if (lane.indexLeft === 0) return '左車線';
  if (lane.indexLeft === count - 1) return '右車線';
  return count === 3 ? '中央車線' : `左から${lane.indexLeft + 1}車線目`;
}
