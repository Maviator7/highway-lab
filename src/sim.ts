import {
  driverFor,
  occupiedLanes,
  planMoves,
  SIGNAL_TICKS,
  SHIFT_TICKS,
  type Driver,
  type Maneuver,
} from './traffic';
import { laneLabel, prepareStage, StageError, type Graph, type MergeConnection } from './model';

export const DT = 0.05;
export const CHANGE_DURATION = 2.5;
export const BODY_LENGTH = 4.6;
const MAX_ACCEL = 2;
const BRAKE = -5;
const SPACING = { time: 2, ttc: 4, meters: 5 };
const MERGE_TRAFFIC = { launchAtM: 60, speed: 21, yieldZoneM: 70, entryClearanceM: 12, reviewZoneM: 180 };
export const MERGE_VEHICLE_COLOR = 4;
export const ENTRY_WINDOW_M = 55;
const FEEDER_START_SPEED = 10;

export type TrafficLevel = 'low' | 'medium' | 'high';
export type Settings = {
  goalEdgeId: string;
  traffic: TrafficLevel;
  seed: number;
  nav: boolean;
  startMode?: 'feeder';
  cockpit?: boolean;
  quality?: import('./surface').Quality;
};
export type Direction = -1 | 1;
export type TickInput = { lane?: Direction; throttle?: number; steer?:number; look?:number; signal?:Direction|0 };
type Pose = { laneId: string; s: number; speed: number };
export type Vehicle = Pose & {
  id: string;
  cruise: number;
  color: number;
  driver?: Driver;
  move?: Maneuver;
  retryAt?: number;
  routed?: boolean;
  braking?: boolean;
};
export type EventKind =
  | 'signal'
  | 'traffic-change'
  | 'change'
  | 'denied'
  | 'warning'
  | 'headway'
  | 'speed'
  | 'rough'
  | 'branch'
  | 'wrong-branch'
  | 'merge'
  | 'merge-gap'
  | 'merge-brake'
  | 'finish'
  | 'end'
  | 'collision'
  | 'entry-accelerate'
  | 'entry-choice'
  | 'entry-denied'
  | 'entry-wait'
  | 'entry-merged';
export type DriveEvent = {
  tick: number;
  timeS: number;
  edgeId: string;
  laneId: string;
  distanceM: number;
  kind: EventKind;
  severity: 'info' | 'caution' | 'critical';
  message: string;
  ruleId: EventKind;
  metrics?: Record<string, number>;
};
type Episode = { duration: number; recovery: number; counted: boolean };
type Change = { from: string; to: string; elapsed: number; warned: boolean };
type FeederEntry = { merge: MergeConnection; approvedTick: number | null; accelerationTicks: number };
export type Drive = Pose & {
  graph: Graph;
  settings: Settings;
  tick: number;
  totalM: number;
  speedPeak: number;
  steer?:number;
  look?:number;
  signal?:Direction|0;
  traffic: Vehicle[];
  change: Change | null;
  entry?: FeederEntry;
  episodes: { speed: Episode; headway: Episode; rough: Episode };
  status: 'running' | 'arrived' | 'missed' | 'ended' | 'collision';
  logs: DriveEvent[];
  history?: {point:[number,number];speed:number}[];
};
type Gap = { car: Vehicle; separation: number; gap: number };
type Neighbors = { front?: Gap; rear?: Gap };

const newEpisode = (): Episode => ({ duration: 0, recovery: 0, counted: false });
export const currentRoad = (drive: Drive) => drive.graph.edges.get(drive.graph.lanes.get(drive.laneId)!.edgeId)!;
export const currentEntry = (drive: Drive) =>
  drive.entry?.merge.feederLaneId === drive.laneId ? drive.entry : undefined;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const feederCarId = (merge: MergeConnection) => `merge-${merge.feederLaneId}`;

function randomSource(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function initialTraffic(graph: Graph, settings: Settings, merge?: MergeConnection): Vehicle[] {
  const random = randomSource(settings.seed);
  if (merge) {
    const length = graph.edges.get(merge.edgeId)!.lengthM;
    const spacing = {
      low: [0.23, 0.48, 0.99],
      medium: [0.11, 0.31, 0.615, 0.99],
      high: [0.08, 0.23, 0.38, 0.64, 0.96],
    }[settings.traffic];
    return spacing.map((fraction, index) => {
      const speed = settings.traffic === 'high' ? 19 + random() * (index === 4 ? 0.5 : 3) : 20 + random() * 0.7;
      return {
        id: `mainline-${index}`,
        laneId: merge.sharedLaneId,
        s: length * (1 - fraction),
        speed,
        cruise: speed,
        color: index % 4,
      };
    });
  }
  const count = { low: 6, medium: 12, high: 20 }[settings.traffic];
  const start = graph.edges.get(graph.stage.startEdgeId)!;
  const vehicles: Vehicle[] = [];
  const segments = [start, ...graph.stage.edges.filter((edge) => edge.id !== start.id)];
  const feeders = new Set([...graph.merges.values()].map((merge) => merge.feederLaneId));
  const targets = segments.flatMap((road) =>
    road.lanes.filter((laneId) => !feeders.has(laneId)).map((laneId) => ({ laneId, road })),
  );
  const startSlots = Math.ceil(count * 0.65);
  for (let index = 0; index < count; index++) {
    const onApproach = index < startSlots;
    const options = onApproach ? targets.slice(0, start.lanes.length) : targets.slice(start.lanes.length);
    const candidate = options[index % options.length];
    if (!candidate) continue;
    const band = Math.floor((onApproach ? index : index - startSlots) / options.length);
    const s = onApproach ? 112 + band * 103 + random() * 32 : 30 + band * 60 + random() * 20;
    if (s >= candidate.road.lengthM - 14) continue;
    const cruising = settings.traffic === 'low' ? 20.6 + random() * 1.25 : 17.5 + random() * 4.5;
    vehicles.push({
      id: `traffic-${index}`,
      laneId: candidate.laneId,
      s,
      speed: cruising,
      cruise: cruising,
      color: Math.floor(random() * 4),
    });
  }
  // Negative stations occupy the approach behind the start line.
  const ego = start.lanes.indexOf(graph.stage.startLaneId);
  const busy = settings.traffic === 'high';
  for (const [i, laneId] of start.lanes.entries()) {
    const distance = Math.abs(i - ego);
    if (distance > 1) continue;
    if (busy && !distance) {
      const lead = vehicles.find((car) => car.laneId === laneId);
      if (lead) {
        lead.s = 96 + random() * 8;
        lead.speed = lead.cruise = 17.7 + random() * 1.65;
      }
    }
    const rear = (s: number, speed: number, color: number) => {
      vehicles.push({ id: `rear-${i}-${color}`, laneId, s, speed, cruise: speed, color });
    };
    if (!distance) rear(-61, 19, 0);
    else if (busy) {
      rear(-12 - random() * 19, 25.9 + random(), i < ego ? 1 : 2);
      rear(-142 - random() * 8, 24 + random(), 3);
    } else if (settings.traffic === 'medium') {
      rear(-94 - random() * 10, 22.5 + random(), 2);
    } else rear(-76, 19, 2);
  }
  if (settings.traffic !== 'low') {
    // Stagger the first wave so adjacent drivers have room to cross.
    const outer = start.lanes.at(-1);
    for (const car of vehicles) {
      if (car.laneId === outer && car.s > 0 && car.s < 150) {
        car.s = 51 + random() * 7;
        car.speed = car.cruise = 20.15 + random() * 0.5;
      }
    }
  }
  return vehicles;
}

export function newDrive(stage: unknown, settings: Settings): Drive {
  const graph = prepareStage(stage);
  if (!graph.stage.goalEdgeIds.includes(settings.goalEdgeId))
    throw new StageError('登録された目的方面を選択してください。');
  if (
    !Object.hasOwn({ low: true, medium: true, high: true }, settings.traffic) ||
    !Number.isInteger(settings.seed) ||
    settings.seed < 0 ||
    settings.seed > 0xffff_ffff
  ) {
    throw new StageError('交通量または交通seedが不正です。');
  }
  const merge = settings.startMode === 'feeder' ? graph.merges.values().next().value : undefined;
  if (
    settings.startMode !== undefined &&
    (!merge || !graph.reachable.get(settings.goalEdgeId)?.has(merge.feederLaneId))
  ) {
    throw new StageError('この連絡路から到達できる目的方面を選択してください。');
  }
  const startLimit = graph.edges.get(graph.stage.startEdgeId)!.speedKmh.value;
  const speed = merge ? FEEDER_START_SPEED : Math.min(20, (startLimit ?? 72) / 3.6);
  const traffic = initialTraffic(graph, settings, merge);
  if (settings.traffic !== 'low') {
    if (merge) {
      const main = graph.edges.get(merge.edgeId)!;
      const outer = main.lanes.find((lane) => lane !== merge.sharedLaneId);
      if (outer) {
        const count = settings.traffic === 'high' ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const speed = 20 + (i % 2) * 2.5;
          traffic.push({
            id: `parallel-${i}`,
            laneId: outer,
            s: main.lengthM * (0.22 + i * 0.29),
            speed,
            cruise: speed,
            color: (i + 1) % 4,
          });
        }
      }
    }
    for (const car of traffic) car.driver = driverFor(settings.seed, car.id);
  }
  return {
    graph,
    settings: { ...settings },
    laneId: merge?.feederLaneId ?? graph.stage.startLaneId,
    s: 0,
    speed,
    speedPeak: speed,
    totalM: 0,
    tick: 0,
    traffic,
    change: null,
    entry: merge && { merge, approvedTick: null, accelerationTicks: 0 },
    episodes: { speed: newEpisode(), headway: newEpisode(), rough: newEpisode() },
    status: 'running',
    logs: [],
  };
}

function relativePosition(graph: Graph, self: Pose, laneId: string, car: Vehicle): number | undefined {
  if (laneId === car.laneId) return car.s - self.s;
  if (graph.next.get(laneId)?.toLaneId === car.laneId) {
    return graph.edges.get(graph.lanes.get(laneId)!.edgeId)!.lengthM - self.s + car.s;
  }
  if (graph.next.get(car.laneId)?.toLaneId === laneId) {
    // An approaching feeder stays separate from the shared lane until it crosses the merge.
    if ([...graph.merges.values()].some((merge) => merge.feederLaneId === car.laneId)) return;
    return car.s - graph.edges.get(graph.lanes.get(car.laneId)!.edgeId)!.lengthM - self.s;
  }
}

function neighbors(graph: Graph, self: Pose, laneId: string, cars: Vehicle[], skipId?: string): Neighbors {
  const found: Neighbors = {};
  for (const car of cars) {
    if (car.id === skipId) continue;
    const distance =
      car.move && car.move.ticks >= SIGNAL_TICKS && car.move.to === laneId
        ? car.s - self.s
        : relativePosition(graph, self, laneId, car);
    if (distance === undefined) continue;
    const side = distance >= 0 ? 'front' : 'rear';
    const separation = Math.abs(distance);
    if (found[side] === undefined || separation < found[side].separation) {
      found[side] = { car, separation, gap: separation - BODY_LENGTH };
    }
  }
  return found;
}

function record(
  drive: Drive,
  kind: EventKind,
  message: string,
  metrics?: Record<string, number>,
  laneId = drive.laneId,
) {
  let severity: DriveEvent['severity'] = 'info';
  if (kind === 'collision') severity = 'critical';
  else if (
    [
      'denied',
      'warning',
      'headway',
      'speed',
      'rough',
      'wrong-branch',
      'merge-gap',
      'entry-denied',
      'end',
    ].includes(kind)
  )
    severity = 'caution';
  drive.logs = [
    ...drive.logs,
    {
      tick: drive.tick,
      timeS: drive.tick * DT,
      edgeId: currentRoad(drive).id,
      laneId,
      distanceM: drive.s,
      kind,
      severity,
      message,
      metrics,
      ruleId: kind,
    },
  ];
}

function unsafeGap(gap: Gap | undefined, selfSpeed: number, rear: boolean, horizon: number) {
  if (!gap) return false;
  const followingSpeed = rear ? gap.car.speed : selfSpeed;
  const leadingSpeed = rear ? selfSpeed : gap.car.speed;
  const closing = followingSpeed - leadingSpeed;
  const minimumGap = Math.max(SPACING.meters, followingSpeed * SPACING.time);
  const projected = gap.gap - Math.max(0, closing) * horizon;
  return projected < minimumGap || (closing > 0 && gap.gap / closing < SPACING.ttc);
}

function gapIssue(drive: Drive, laneId: string, horizon: number, cars = drive.traffic) {
  const { front, rear } = neighbors(drive.graph, drive, laneId, cars);
  if (unsafeGap(rear, drive.speed, true, horizon)) {
    return { message: '後方車が接近中です。車間が空くまでお待ちください', gap: rear!.gap };
  }
  if (unsafeGap(front, drive.speed, false, horizon)) {
    return { message: '前方車との間隔が足りません', gap: front!.gap };
  }
  return null;
}

function entryGaps(drive: Drive, merge: MergeConnection, projectionS: number, positionM = 0) {
  const found: Neighbors = {};
  const length = drive.graph.edges.get(merge.edgeId)!.lengthM;
  for (const car of drive.traffic) {
    if (car.laneId !== merge.sharedLaneId && car.laneId !== merge.targetLaneId) continue;
    const station = car.laneId === merge.sharedLaneId ? car.s - length : car.s;
    const relative = station + car.speed * projectionS - positionM;
    const side = relative >= 0 ? 'front' : 'rear';
    const separation = Math.abs(relative);
    if (separation <= 160 && separation < (found[side]?.separation ?? Infinity)) {
      found[side] = { car, separation, gap: separation - BODY_LENGTH };
    }
  }
  return found;
}

function gapMetrics(gaps: Neighbors): Record<string, number> {
  return {
    ...(gaps.front && { frontGapM: gaps.front.gap }),
    ...(gaps.rear && { rearGapM: gaps.rear.gap }),
  };
}

function entryConflict(gaps: Neighbors, speed: number) {
  const front = unsafeGap(gaps.front, speed, false, 0);
  const rear = unsafeGap(gaps.rear, speed, true, 0);
  if (front && rear) return '前後の車との間隔が短いため、合流を見送りました';
  if (front) return '前方車との間隔が短いため、合流を見送りました';
  if (rear) return '後方車が近いため、合流を見送りました';
  return '';
}

function requestEntry(drive: Drive, entry: FeederEntry, remaining: number) {
  if (entry.approvedTick !== null) return;
  if (remaining > ENTRY_WINDOW_M) {
    record(drive, 'entry-denied', '合流の判断が早すぎます。合流点が近づいてから試してください', {
      remainingM: remaining,
    });
    return;
  }
  const gaps = entryGaps(drive, entry.merge, remaining / Math.max(4, drive.speed));
  const metrics = { ...gapMetrics(gaps), remainingM: remaining, speedKmh: drive.speed * 3.6, projected: 1 };
  const conflict = entryConflict(gaps, drive.speed);
  if (conflict) record(drive, 'entry-denied', conflict, metrics);
  else {
    entry.approvedTick = drive.tick;
    record(drive, 'entry-choice', '合流を選びました。合流点でも前後の間隔を確認します', metrics);
  }
}

function recordEntryWait(drive: Drive) {
  if (!drive.logs.some((event) => event.kind === 'entry-wait'))
    record(drive, 'entry-wait', '連絡路の終端で待機しました');
}

function finishEntry(drive: Drive, entry: FeederEntry, overflow: number) {
  if (entry.approvedTick === null) {
    recordEntryWait(drive);
    return false;
  }
  if (drive.speed === 0) return false;
  const gaps = entryGaps(drive, entry.merge, 0, overflow);
  const conflict = entryConflict(gaps, drive.speed);
  if (conflict) {
    record(drive, 'entry-denied', `合流点で再確認。${conflict}`, {
      ...gapMetrics(gaps),
      speedKmh: drive.speed * 3.6,
    });
    entry.approvedTick = null;
    return false;
  }
  const nearby =
    (gaps.front?.separation ?? Infinity) <= (gaps.rear?.separation ?? Infinity) ? gaps.front : gaps.rear;
  drive.signal=0;
  record(drive, 'entry-merged', '前後の間隔を確認し、本線の右車線に合流しました', {
    ...gapMetrics(gaps),
    speedKmh: drive.speed * 3.6,
    ...(nearby && { mainlineSpeedKmh: nearby.car.speed * 3.6 }),
    speedChangeKmh: (drive.speed - FEEDER_START_SPEED) * 3.6,
    accelerationS: entry.accelerationTicks * DT,
    decisionS: (drive.tick - entry.approvedTick) * DT,
  });
  return true;
}

function requestChange(drive: Drive, direction: Direction) {
  const lane = drive.graph.lanes.get(drive.laneId)!;
  const road = currentRoad(drive);
  const target = road.lanes[lane.indexLeft + direction];
  const allowed = (direction === -1 ? lane.changeLeft : lane.changeRight).value;
  if (!target || allowed !== true) {
    record(drive, 'denied', allowed === null ? '車線変更の可否が不明です' : 'その方向には車線変更できません');
    return;
  }
  const maxTravel = drive.speed * CHANGE_DURATION + (MAX_ACCEL * CHANGE_DURATION ** 2) / 2;
  if (road.lengthM - drive.s < maxTravel + BODY_LENGTH) {
    record(drive, 'denied', '分岐または区間終端が近いため、現在の車線を維持してください');
    return;
  }
  const issue = gapIssue(drive, target, CHANGE_DURATION) ?? gapIssue(drive, drive.laneId, CHANGE_DURATION);
  if (issue) {
    record(drive, 'denied', issue.message, { gapM: issue.gap });
    return;
  }
  drive.change = { from: drive.laneId, to: target, elapsed: 0, warned: false };
}

function mustYieldAtMerge(drive: Drive, merge: MergeConnection, remaining: number, speed: number) {
  if (remaining > MERGE_TRAFFIC.yieldZoneM) return false;
  const arrivalS = remaining / Math.max(6, speed);
  const approachLength = drive.graph.edges.get(merge.edgeId)!.lengthM;
  const conflicts = (vehicle: Pose, laneId = vehicle.laneId) => {
    if (laneId !== merge.sharedLaneId && laneId !== merge.targetLaneId) return false;
    const distance = laneId === merge.sharedLaneId ? vehicle.s - approachLength : vehicle.s;
    return Math.abs(distance + vehicle.speed * arrivalS) < MERGE_TRAFFIC.entryClearanceM;
  };
  const egoLanes = drive.change ? [drive.change.from, drive.change.to] : [drive.laneId];
  return (
    egoLanes.some((laneId) => conflicts(drive, laneId)) ||
    drive.traffic.some((car) => occupiedLanes(car).some((id) => conflicts(car, id)))
  );
}

function updateTraffic(drive: Drive): Vehicle[] {
  const merges = [...drive.graph.merges.values()];
  const egoLanes = drive.change ? [drive.change.from, drive.change.to] : [drive.laneId];
  const egoAsCar = { ...drive, id: 'player', cruise: drive.speed, color: 0 };
  const planned = planMoves(drive);
  const moving: Vehicle[] = planned.flatMap<Vehicle>((car) => {
    let nearest: Gap | undefined;
    for (const own of occupiedLanes(car)) {
      const front = neighbors(drive.graph, car, own, planned, car.id).front;
      if (front && front.separation < (nearest?.separation ?? Infinity)) nearest = front;
      for (const laneId of egoLanes) {
        const relative = relativePosition(drive.graph, car, own, { ...egoAsCar, laneId });
        if (relative !== undefined && relative > 0 && relative < (nearest?.separation ?? Infinity)) {
          nearest = { car: egoAsCar, separation: relative, gap: relative - BODY_LENGTH };
        }
      }
    }
    const road = drive.graph.edges.get(drive.graph.lanes.get(car.laneId)!.edgeId)!;
    const merge = merges.find((item) => item.feederLaneId === car.laneId);
    const remaining = road.lengthM - car.s;
    const yielding = merge && mustYieldAtMerge(drive, merge, remaining, car.speed);
    const driver = car.driver;
    const pace = driver ? car.cruise + 0.65 * Math.sin(drive.tick * DT * 0.39 + driver.phase) : car.cruise;
    const followSpeed = nearest
      ? Math.min(pace, Math.max(0, nearest.car.speed + (nearest.gap - (driver?.gap ?? 27)) * 0.45))
      : pace;
    const target = yielding ? Math.min(followSpeed, Math.sqrt(6 * Math.max(0, remaining - 1))) : followSpeed;
    const speed = Math.max(0, car.speed + clamp(target - car.speed, BRAKE * DT, (driver?.response ?? 1) * DT));
    const s = car.s + ((car.speed + speed) * DT) / 2;
    const updated = { ...car, speed, s, braking: car.speed - speed > 0.7 * DT };
    if (car.move && car.move.ticks >= SIGNAL_TICKS + SHIFT_TICKS) {
      if (car.move.reason === 'yield' && currentEntry(drive)) {
        record(drive, 'traffic-change', '本線の車が合流に備えて左車線に移りました');
      } else if (road.id === currentRoad(drive).id && Math.abs(s - drive.s) < 110) {
        const reason = { route: '分岐に備え', pass: '追い越しのため', yield: '合流車に道を譲るため' }[
          car.move.reason
        ];
        record(
          drive,
          'traffic-change',
          `${s >= drive.s ? '前方' : '後方'}の車が${reason}、${car.move.side === 1 ? '右' : '左'}へ車線を移りました`,
        );
      }
      return [{ ...updated, laneId: car.move.to, move: undefined, retryAt: drive.tick + 160, routed: true }];
    }
    if (s < road.lengthM) return [updated];
    if (yielding) return [{ ...car, speed: 0, s: Math.max(car.s, road.lengthM - 0.5) }];
    const next = drive.graph.next.get(car.laneId);
    return next ? [{ ...updated, move: undefined, laneId: next.toLaneId, s: s - road.lengthM }] : [];
  });

  // Alternate short platoons and open gaps on the feeder challenge.
  const busyEntry = drive.entry && drive.settings.traffic === 'high';
  const cadence = busyEntry ? 68 : { low: 0, medium: 170, high: 105 }[drive.settings.traffic];
  if (
    cadence &&
    !(busyEntry && drive.tick % (3 * cadence) === 0) &&
    drive.tick % cadence === 0 &&
    moving.length < (drive.settings.traffic === 'high' ? 20 : 12)
  ) {
    const random = randomSource((drive.settings.seed ^ Math.imul(drive.tick, 0x9e3779b1)) >>> 0);
    const lanes = drive.entry
      ? [drive.entry.merge.sharedLaneId]
      : drive.graph.edges.get(drive.graph.stage.startEdgeId)!.lanes;
    const laneId = lanes[Math.floor(random() * lanes.length)];
    const space = [drive, ...moving].every((car) => car.laneId !== laneId || Math.abs(car.s) >= 55);
    if (space && drive.change?.to !== laneId) {
      const speed = 20.5 + random() * 3.5;
      moving.push({
        id: `spawn-${drive.tick}`,
        driver: driverFor(drive.settings.seed, `spawn-${drive.tick}`),
        laneId,
        s: 0,
        speed,
        cruise: speed,
        color: Math.floor(random() * 4),
      });
    }
  }
  return moving;
}

function recordMerge(drive: Drive, merge: MergeConnection) {
  if (drive.laneId !== merge.sharedLaneId) {
    record(drive, 'merge', `${laneLabel(drive.graph, drive.laneId)}で合流車と車線を分けて通過しました`);
    return;
  }
  const car = drive.traffic.find((item) => item.id === feederCarId(merge));
  if (car?.laneId === merge.feederLaneId) {
    record(drive, 'merge', '合流車が連絡路にいる間に、合流地点を先に通過しました');
    return;
  }
  if (car?.laneId !== merge.targetLaneId || car.s > MERGE_TRAFFIC.reviewZoneM) {
    record(drive, 'merge', '近くに合流車がいない状態で通過しました');
    return;
  }
  const gap = car.s - BODY_LENGTH;
  const close = unsafeGap({ car, gap, separation: car.s }, drive.speed, false, 0);
  record(
    drive,
    close ? 'merge-gap' : 'merge',
    close ? '合流車の後ろに入りました。通過時の車間が短めです' : '合流車に続き、車間を確保して通過しました',
    { gapM: gap },
  );
}

function track(
  drive: Drive,
  key: keyof Drive['episodes'],
  bad: boolean,
  minTicks: number,
  message: string,
  metrics?: Record<string, number>,
) {
  const last = drive.episodes[key];
  const next = bad
    ? { ...last, duration: last.duration + 1, recovery: 0 }
    : { ...last, duration: 0, recovery: last.recovery + 1 };
  if (next.recovery >= 40) next.counted = false;
  if (next.duration >= minTicks && !next.counted) {
    next.counted = true;
    record(drive, key, message, metrics);
  }
  drive.episodes[key] = next;
}

function advanceRoad(drive: Drive) {
  const road = currentRoad(drive);
  if (drive.s < road.lengthM) return;
  const overflow = drive.s - road.lengthM;
  drive.s = road.lengthM;
  const entry = currentEntry(drive);
  if (entry && !finishEntry(drive, entry, overflow)) {
    drive.speed = 0;
    drive.totalM -= overflow;
    return;
  }
  if (drive.graph.stage.goalEdgeIds.includes(road.id)) {
    drive.status = road.id === drive.settings.goalEdgeId ? 'arrived' : 'missed';
    record(
      drive,
      'finish',
      drive.status === 'arrived' ? '目的方面の練習区間を走り切りました' : '進んだ方面で練習区間を走り切りました',
    );
    return;
  }
  const next = drive.graph.next.get(drive.laneId);
  if (!next) {
    drive.status = 'ended';
    record(drive, 'end', 'この車線の先に走行できる接続がないため、練習区間を終了しました');
    return;
  }
  if (drive.graph.stage.junctions.some((junction) => junction.edgeId === road.id)) {
    const target = drive.graph.edges.get(drive.graph.lanes.get(next.toLaneId)!.edgeId)!;
    const correct = drive.graph.reachable.get(drive.settings.goalEdgeId)?.has(next.toLaneId);
    record(drive, correct ? 'branch' : 'wrong-branch', `${target.destination.value ?? '次の区間'}へ進みました`);
  }
  const merge = drive.graph.merges.get(road.id);
  if (merge) recordMerge(drive, merge);
  drive.s = overflow;
  drive.laneId = next.toLaneId;
}

export function step(previous: Drive, input: TickInput = {}): Drive {
  if (previous.status !== 'running') return previous;
  const drive: Drive = {
    ...previous,
    tick: previous.tick + 1,
    episodes: { ...previous.episodes },
    change: previous.change && { ...previous.change },
    entry: previous.entry && { ...previous.entry },
  };
  const road = currentRoad(drive);
  const merge = drive.graph.merges.get(road.id);
  // Small corrections stay inside the lane. Only an accepted change crosses the line.
  const smooth=(value=0,target=0)=>value+.28*(clamp(target,-1,1)-value);
  drive.look=smooth(previous.look,input.look);
  drive.steer=smooth(previous.steer,drive.change||drive.speed<.1?0:input.steer);
  if(input.signal){
    drive.signal=drive.signal===input.signal?0:input.signal;
    record(drive,'signal',drive.signal?(drive.signal<0?'左':'右')+'ウインカーを出しました':'ウインカーを消しました');
  }
  const throttle=clamp(input.throttle ?? 0,-1,1);
  if (
    merge &&
    throttle < 0 &&
    drive.speed > 0 &&
    road.lengthM - drive.s <= MERGE_TRAFFIC.reviewZoneM &&
    !drive.logs.some((event) => event.kind === 'merge-brake' && event.edgeId === road.id)
  ) {
    record(drive, 'merge-brake', '合流手前で減速を始めました');
  }
  const entry = currentEntry(drive);
  if (entry && input.lane === -1) requestEntry(drive, entry, road.lengthM - drive.s);
  else if (input.lane && !drive.change) requestChange(drive, input.lane);

  const occupied = drive.change ? [drive.change.from, drive.change.to] : [drive.laneId];
  const localTraffic = (cars: Vehicle[]) => (entry ? cars.filter((car) => car.laneId === drive.laneId) : cars);
  const ahead = occupied
    .map((laneId) => neighbors(drive.graph, drive, laneId, localTraffic(previous.traffic)).front)
    .filter((item): item is Gap => item !== undefined)
    .sort((first, second) => first.gap - second.gap)[0];
  const avoidance = unsafeGap(ahead, drive.speed, false, 0);
  let acceleration = throttle < 0 ? -throttle * BRAKE : throttle * MAX_ACCEL;
  const automaticStop =
    entry &&
    entry.approvedTick === null &&
    drive.speed > 0 &&
    drive.speed ** 2 >= 8 * Math.max(0, road.lengthM - drive.s - drive.speed * DT);
  if (automaticStop) acceleration = Math.min(acceleration, -4);
  const change = drive.change;
  if (change) {
    const horizon = CHANGE_DURATION - change.elapsed;
    const risk = gapIssue(drive, change.to, horizon) ?? gapIssue(drive, change.from, horizon);
    if (risk) {
      acceleration = Math.min(-2, acceleration);
      if (!change.warned) {
        record(drive, 'warning', '車線変更中に車間が縮まりました。練習車両が減速します', { gapM: risk.gap });
        change.warned = true;
      }
    }
  }

  drive.traffic = updateTraffic(drive);
  drive.speed = clamp(previous.speed + acceleration * DT, 0, 38);
  if (entry && throttle > 0 && drive.speed > previous.speed) {
    if (entry.accelerationTicks === 0)
      record(drive, 'entry-accelerate', '連絡路で加速を始めました', { speedKmh: previous.speed * 3.6 });
    entry.accelerationTicks++;
  }
  drive.speedPeak = Math.max(previous.speedPeak, drive.speed);
  const travel = ((previous.speed + drive.speed) * DT) / 2;
  drive.s += travel;
  drive.totalM += travel;
  if (
    entry &&
    entry.approvedTick === null &&
    drive.speed < 1e-6 &&
    drive.s < road.lengthM &&
    road.lengthM - drive.s <= 1
  ) {
    drive.speed = 0;
    recordEntryWait(drive);
  }
  const launchAt = Math.min(MERGE_TRAFFIC.launchAtM, road.lengthM / 3);
  if (merge && previous.s < launchAt && drive.s >= launchAt) {
    drive.traffic.push({
      id: feederCarId(merge),
      laneId: merge.feederLaneId,
      s: 0,
      speed: MERGE_TRAFFIC.speed,
      cruise: MERGE_TRAFFIC.speed,
      color: MERGE_VEHICLE_COLOR,
    });
  }
  for (const laneId of occupied) {
    const { front, rear } = neighbors(drive.graph, drive, laneId, localTraffic(drive.traffic));
    const frontContact = front !== undefined && front.separation <= BODY_LENGTH;
    const rearContact = rear !== undefined && rear.separation <= BODY_LENGTH;
    if (!frontContact && !rearContact) continue;
    drive.status = 'collision';
    const direction = frontContact && rearContact ? '前後の車両' : frontContact ? '前方車' : '後方車';
    record(
      drive,
      'collision',
      `${laneLabel(drive.graph, laneId)}の${direction}と接触し、練習を終了しました`,
      undefined,
      laneId,
    );
    return drive;
  }

  if (change) {
    change.elapsed += DT;
    if (change.elapsed >= CHANGE_DURATION - 1e-9) {
      drive.laneId = change.to;
      drive.change = null;
      drive.signal=0;
      record(drive, 'change', `${laneLabel(drive.graph, drive.laneId)}へ移動しました`);
    }
  }
  const limit = currentRoad(drive).speedKmh.value;
  track(drive, 'speed', limit !== null && drive.speed * 3.6 > limit + 2, 20, '制限速度を超えた状態が続きました', {
    speedKmh: drive.speed * 3.6,
  });
  track(
    drive,
    'headway',
    ahead !== undefined && ahead.gap < Math.max(SPACING.meters, previous.speed * SPACING.time),
    20,
    '前方車との車間が短い状態が続きました',
    ahead ? { gapM: ahead.gap } : undefined,
  );
  track(
    drive,
    'rough',
    acceleration <= -4 && !automaticStop && !avoidance && !change?.warned && previous.speed > 0,
    1,
    '急な減速がありました',
    { acceleration },
  );
  advanceRoad(drive);
  return drive;
}
