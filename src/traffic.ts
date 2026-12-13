import type { Drive, Vehicle, Direction } from './sim';

export const SIGNAL_TICKS = 32;
export const SHIFT_TICKS = 50;
export type Maneuver = {
  to: string;
  side: Direction;
  ticks: number;
  reason: 'route' | 'pass' | 'yield';
};
export type Driver = {
  gap: number;
  response: number;
  phase: number;
  route: Direction;
  decidesAt: number;
  patient: boolean;
};

export function driverFor(seed: number, id: string): Driver {
  let hash = seed;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const random = () => (hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0) / 4294967296;
  return {
    gap: 24 + random() * 11,
    response: 0.7 + random() * 0.7,
    phase: random() * Math.PI * 2,
    route: random() < 0.5 ? -1 : 1,
    decidesAt: 35 + random() * 165,
    patient: random() < 0.32,
  };
}

export function blinking(car: Vehicle, drive?: Drive): Direction | 0 {
  if (drive && car.id.startsWith('merge-') && drive.tick % 14 < 8) {
    for (const merge of drive.graph.merges.values()) {
      if (car.laneId === merge.targetLaneId && car.s < 28) return -1;
      if (car.laneId === merge.feederLaneId) {
        const edge = drive.graph.lanes.get(car.laneId)!.edgeId;
        if (drive.graph.edges.get(edge)!.lengthM - car.s < 65) return -1;
      }
    }
  }
  return car.move && car.move.ticks % 14 < 8 ? car.move.side : 0;
}

export function occupiedLanes(car: Vehicle): string[] {
  return car.move && car.move.ticks >= SIGNAL_TICKS ? [car.laneId, car.move.to] : [car.laneId];
}

// Resolve requests in a stable order. A signal reserves space for other NPCs,
// but the player can still claim the gap before lateral motion begins.
export function planMoves(drive: Drive): Vehicle[] {
  if (drive.settings.traffic === 'low') return drive.traffic;
  const { graph } = drive;
  const reserved = drive.traffic.slice();
  const ego = drive.change ? [drive.laneId, drive.change.to] : [drive.laneId];
  for (const [index, car] of drive.traffic.entries()) {
    const { driver, move } = car;
    if (!driver || (car.retryAt ?? 0) > drive.tick) continue;
    const lane = graph.lanes.get(car.laneId)!;
    const road = graph.edges.get(lane.edgeId)!;
    const approach = road.id === graph.stage.startEdgeId;
    const join = graph.merges.get(road.id);
    if (!approach && !join) continue;
    if (move && move.ticks >= SIGNAL_TICKS) {
      reserved[index] = { ...car, move: { ...move, ticks: move.ticks + 1 } };
      continue;
    }
    if (
      !move &&
      (drive.tick % 6 !== index % 6 || car.s < 0 || road.lengthM - car.s < Math.max(135, car.speed * 5 + 20))
    )
      continue;
    const canEnter = (to: string, side: Direction) => {
      if (!(side < 0 ? lane.changeLeft : lane.changeRight).value) return false;
      const horizon = (SHIFT_TICKS + SIGNAL_TICKS - (move?.ticks ?? 0)) / 20;
      const clear = (s: number, speed: number, player: boolean) => {
        const diff = s - car.s;
        const closest = Math.min(Math.abs(diff), Math.sign(diff) * (diff + (speed - car.speed) * horizon));
        return closest > (player ? 6 + Math.max(car.speed, speed) * 2 : 36);
      };
      if (ego.includes(to) && !clear(drive.s, drive.speed, true)) return false;
      return reserved.every(
        (other) =>
          other.id === car.id ||
          (other.laneId !== to && other.move?.to !== to) ||
          clear(other.s, other.speed, false),
      );
    };
    if (move) {
      reserved[index] = canEnter(move.to, move.side)
        ? { ...car, move: { ...move, ticks: move.ticks + 1 } }
        : { ...car, move: undefined, retryAt: drive.tick + 50 };
      continue;
    }
    const options: Array<[Direction, Maneuver['reason']]> = [];
    if (join) {
      // Only through cars well upstream of the merge may make room.
      if (
        car.laneId === join.sharedLaneId &&
        car.s >= 50 &&
        driver.patient &&
        driver.route === -1 &&
        (drive.laneId === join.feederLaneId ||
          drive.traffic.some((other) => other.laneId === join.feederLaneId))
      )
        options.push([-1, 'yield']);
    } else {
      const catching = (s: number, speed: number) => s > car.s && s - car.s < 82 && car.cruise > speed + 1.4;
      const slower =
        (ego.includes(car.laneId) && catching(drive.s, drive.speed)) ||
        reserved.some((other) => other.laneId === car.laneId && catching(other.s, other.speed));
      if (slower && !driver.patient) options.push([1, 'pass']);
      if (car.s >= driver.decidesAt && !car.routed) {
        const side = lane.indexLeft === 0 ? 1 : lane.indexLeft === road.lanes.length - 1 ? -1 : driver.route;
        options.push([side, 'route']);
      }
    }
    for (const [side, reason] of options) {
      const to = road.lanes[lane.indexLeft + side];
      if (!to || !canEnter(to, side)) continue;
      reserved[index] = { ...car, move: { to, side, ticks: 0, reason } };
      break;
    }
  }
  return reserved;
}
