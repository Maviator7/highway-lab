import { describe, expect, it } from 'vitest';
import fixture from '../data/fixtures/stage.json';
import fourLaneStage from '../data/fixtures/stage-four-lane.json';
import type { Stage } from '../src/model';
import { newDrive, step, type Drive, type TickInput } from '../src/sim';
import { evaluate } from '../src/scoring';

const settings = { goalEdgeId: 'ramp', traffic: 'low' as const, seed: 412, nav: true };
const original = () => structuredClone(fixture) as Stage;
const empty = (data = original()) => ({ ...newDrive(data, settings), traffic: [] });
const next = (drive: Drive, count: number, input: TickInput = {}) => {
  let current = drive;
  for (let i = 0; i < count; i++) current = step(current, input);
  return current;
};
const vehicle = (laneId: string, s: number, speed: number) => ({
  id: 'test-car', laneId, s, speed, cruise: speed, color: 0,
});

describe('fictional drive', () => {
  it('arrives at the exit by completing a safe adjacent lane change', () => {
    let drive = step(empty(), { lane: -1 });
    expect(drive.change?.to).toBe('left');
    drive = next(drive, 1000);
    expect(drive.status).toBe('arrived');
    expect(drive.logs.map(event => event.kind)).toContain('change');
    expect(evaluate(drive).safety).toBe(75);
  });

  it('continues on the actual mainline after a missed exit and preserves safety', () => {
    const drive = next(empty(), 1000);
    expect(drive.laneId).toBe('main-left');
    expect(drive.status).toBe('missed');
    expect(drive.logs.filter(event => event.kind === 'wrong-branch')).toHaveLength(1);
    expect(evaluate(drive)).toMatchObject({ safety: 75, safetyPass: true, routeReached: false });
  });

  it('checks predicted closing distance behind and ahead in the target lane', () => {
    for (const car of [vehicle('left', 90, 40), vehicle('left', 123, 12)]) {
      const drive = step({ ...empty(), s: 100, traffic: [car] }, { lane: -1 });
      expect(drive.change).toBeNull();
      expect(drive.logs.at(-1)?.kind).toBe('denied');
    }
  });

  it('refuses prohibited and unknown changes without jumping lanes', () => {
    for (const value of [false, null]) {
      const data = original();
      data.lanes[1].changeLeft.value = value;
      const drive = step(empty(data), { lane: -1 });
      expect(drive.laneId).toBe('middle');
      expect(drive.logs.at(-1)?.kind).toBe('denied');
    }
  });

  it('prevents overlapping requests and changes too close to the split', () => {
    let drive = step(empty(), { lane: -1 });
    drive = next(drive, 10, { lane: 1 });
    expect(drive.change?.to).toBe('left');
    expect(drive.logs.filter(event => event.kind === 'denied')).toHaveLength(0);
    const late = step({ ...empty(), s: 673 }, { lane: -1 });
    expect(late.change).toBeNull();
    expect(late.logs.at(-1)?.kind).toBe('denied');
  });

  it('follows the right-side lane connection from an independent merge feeder', () => {
    const data = original();
    const ramp = data.edges.find(edge => edge.id === 'ramp')!;
    const lane = data.lanes.find(item => item.id === 'ramp-left')!;
    data.edges.push({
      ...ramp, id: 'feeder', fromNodeId: 'feeder-start', toNodeId: 'split', lengthM: 100,
      lanes: ['feeder-right'], points: [[9, 580], [3.6, 680]],
    });
    data.lanes.push({ ...lane, id: 'feeder-right', edgeId: 'feeder' });
    data.connections.push({ ...data.connections[2], fromLaneId: 'feeder-right' });
    const drive = step({ ...empty(data), laneId: 'feeder-right', s: 99.5 });
    expect(drive.laneId).toBe('main-right');
    expect(drive.s).toBeCloseTo(0.5);
  });

  it('terminates safely when a lane ends without a continuous connection', () => {
    const data = original();
    data.connections.pop();
    const drive = step({ ...empty(data), laneId: 'right', s: 679.8 });
    expect(drive.laneId).toBe('right');
    expect(drive.status).toBe('ended');
  });

  it('replays identical seeded traffic and tick input, with three traffic densities', () => {
    const run = () => {
      let drive = newDrive(original(), settings);
      for (let tick = 0; tick < 1000; tick++) drive = step(drive, tick === 8 ? { lane: -1 } : {});
      return { traffic: drive.traffic, logs: drive.logs, score: evaluate(drive) };
    };
    expect(run()).toEqual(run());
    const counts = (['low', 'medium', 'high'] as const).map(traffic =>
      newDrive(original(), { ...settings, traffic }).traffic.length);
    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
  });

  it('detects a collision and treats it as independently disqualifying', () => {
    const drive = step({ ...empty(), s: 100, traffic: [vehicle('middle', 104, 0)] });
    expect(drive.status).toBe('collision');
    expect(drive.logs.at(-1)?.message).toContain('中央車線の前方車');
    expect(evaluate(drive).safetyPass).toBe(false);
  });

  it('records sustained speed only once per episode and allows a recovered episode', () => {
    let drive = next({ ...empty(), speed: 24 }, 120);
    expect(drive.logs.filter(event => event.kind === 'speed')).toHaveLength(1);
    drive = next({ ...drive, speed: 20 }, 42);
    drive = next({ ...drive, speed: 24 }, 24);
    expect(drive.logs.filter(event => event.kind === 'speed')).toHaveLength(2);
  });

  it('counts a sustained close-following episode once and exempts an evasive brake', () => {
    const drive = next({ ...empty(), s: 100, traffic: [vehicle('middle', 126, 20)] }, 42);
    expect(drive.logs.filter(event => event.kind === 'headway')).toHaveLength(1);
    const braked = step({ ...empty(), s: 100, traffic: [vehicle('middle', 118, 20)] }, { throttle: -1 });
    expect(braked.logs.some(event => event.kind === 'rough')).toBe(false);
  });
});

describe('four-lane split', () => {
  it.each([
    ['approach-1', 'left-merged', 'left-branch-1'],
    ['approach-2', 'left-merged', 'left-branch-2'],
    ['approach-3', 'right-branch', 'right-branch-1'],
    ['approach-4', 'right-branch', 'right-branch-2'],
  ])('preserves the position of %s through its branch', (laneId, goalEdgeId, branchLane) => {
    const start = newDrive(fourLaneStage, { ...settings, goalEdgeId });
    const crossing = step({ ...start, laneId, s: 559.5, traffic: [] });
    expect(crossing.laneId).toBe(branchLane);
    expect(crossing.s).toBeCloseTo(0.5);
    expect(crossing.logs.at(-1)).toMatchObject({ kind: 'branch', laneId, distanceM: 560 });
  });

  it('reviews the actual branch without teleporting to the selected destination', () => {
    const start = newDrive(fourLaneStage, { ...settings, goalEdgeId: 'left-merged' });
    const drive = next({ ...start, traffic: [] }, 950);
    expect(drive.laneId).toBe('right-branch-1');
    expect(drive.status).toBe('missed');
    expect(drive.logs.find(event => event.kind === 'wrong-branch')?.message).toContain('方面D');
    expect(evaluate(drive)).toMatchObject({ safetyPass: true, routeReached: false });
  });
});

describe('right-side merge after the left branch', () => {
  const approach = () => ({ ...newDrive(fourLaneStage, { ...settings, goalEdgeId: 'left-merged' }),
    laneId: 'left-branch-2', traffic: [] });
  const feeder = (laneId: string, s: number, speed: number) => ({ ...vehicle(laneId, s, speed), id: 'merge-feeder-1' });

  it('starts the feeder car once on the separate road when the player approaches', () => {
    const drive = next({ ...approach(), s: 59.5 }, 15);
    const spawned = drive.traffic.filter(car => car.id === 'merge-feeder-1');
    expect(spawned).toHaveLength(1);
    expect(spawned[0].laneId).toBe('feeder-1');
    expect(spawned[0].s).toBeGreaterThan(0);
  });

  it('holds the feeder outside the shared lane during a simultaneous arrival', () => {
    const start = approach();
    const feederEnd = start.graph.edges.get('merge-feeder')!.lengthM;
    const crossing = step({ ...start, s: 286.5, traffic: [feeder('feeder-1', feederEnd - 0.5, 22)] });
    expect(crossing.laneId).toBe('merged-2');
    expect(crossing.traffic[0].laneId).toBe('feeder-1');
    expect(crossing.status).toBe('running');
    const separated = step(crossing);
    expect(separated.logs.at(-1)).toMatchObject({ kind: 'merge' });
    expect(separated.status).toBe('running');
    expect(next(crossing, 100).traffic[0].laneId).toBe('merged-2');
  });

  it('logs short clearance behind a merged car at the merge point', () => {
    const drive = step({ ...approach(), s: 286.5, traffic: [feeder('merged-2', 28, 21)] });
    expect(drive.logs.at(-1)).toMatchObject({ kind: 'merge-gap', severity: 'caution', edgeId: 'left-branch', distanceM: 287 });
    expect(drive.logs.at(-1)?.metrics?.gapM).toBeGreaterThan(20);
  });

  it('records braking once and a separated-lane decision at the merge', () => {
    const slowing = next({ ...approach(), laneId: 'left-branch-1', s: 168 }, 15, { throttle: -1 });
    expect(slowing.logs.filter(event => event.kind === 'merge-brake')).toHaveLength(1);
    const crossed = step({ ...slowing, s: 286.5, traffic: [feeder('merged-2', 28, 21)] });
    expect(crossed.laneId).toBe('merged-1');
    expect(crossed.logs.at(-1)).toMatchObject({ kind: 'merge', message: expect.stringContaining('車線を分けて') });
  });
});

describe('driver entering from the feeder', () => {
  const feederSettings = { ...settings, goalEdgeId: 'left-merged', startMode: 'feeder' as const };
  const entry = () => ({ ...newDrive(fourLaneStage, feederSettings), traffic: [] });

  it('starts on the feeder at a lower speed with traffic on the mainline', () => {
    const drive = newDrive(fourLaneStage, feederSettings);
    expect(drive.laneId).toBe('feeder-1');
    expect(drive.speed).toBe(10);
    expect(drive.traffic.some(car => car.laneId === 'left-branch-2')).toBe(true);
    expect(() => newDrive(fourLaneStage, { ...feederSettings, goalEdgeId: 'right-branch' })).toThrow(/連絡路/);
  });

  it('stays on the feeder if the driver reaches the end without an entry decision', () => {
    const drive = step({ ...entry(), s: 204.8, speed: 16 });
    expect(drive.laneId).toBe('feeder-1');
    expect(drive.speed).toBe(0);
    expect(drive.logs.at(-1)?.kind).toBe('entry-wait');
  });

  it('defers entry when a car is approaching from behind and allows a later safe attempt', () => {
    const start = { ...entry(), s: 204.8, speed: 16, traffic: [vehicle('left-branch-2', 278, 20)] };
    const held = step(start, { lane: -1 });
    expect(held.laneId).toBe('feeder-1');
    expect(held.logs.find(event => event.kind === 'entry-denied')?.metrics?.rearGapM).toBeDefined();
    const approved = step({ ...held, traffic: [vehicle('merged-2', 65, 20)] }, { lane: -1, throttle: 1 });
    expect(approved.laneId).toBe('merged-2');
    expect(approved.logs.at(-1)).toMatchObject({ kind: 'entry-merged', metrics: { frontGapM: expect.any(Number) } });
  });

  it('logs the start of acceleration and when the driver asks too early', () => {
    const drive = next(step(entry(), { throttle: 1, lane: -1 }), 20, { throttle: 1 });
    expect(drive.logs.filter(event => event.kind === 'entry-accelerate')).toHaveLength(1);
    expect(drive.logs.find(event => event.kind === 'entry-denied')?.message).toContain('早すぎます');
    expect(drive.speed).toBeGreaterThan(10);
  });

  it('rechecks an approved decision at the crossing and waits if the gap closes', () => {
    const approved = step({ ...entry(), s: 161, speed: 20 }, { lane: -1 });
    expect(approved.logs.at(-1)?.kind).toBe('entry-choice');
    const blocked = step({ ...approved, s: 204.5, traffic: [vehicle('merged-2', 3, 20)] });
    expect(blocked.laneId).toBe('feeder-1');
    expect(blocked.status).toBe('running');
    expect(blocked.entry?.approvedTick).toBeNull();
    expect(blocked.logs.at(-1)).toMatchObject({ kind: 'entry-denied', message: expect.stringContaining('再確認') });
  });

  it('offers a rolling entry with measured front and rear gaps under default low traffic', () => {
    const initial = newDrive(fourLaneStage, { ...feederSettings, seed: fourLaneStage.trafficSeed });
    const approaching = next(next(initial, 120, { throttle: 1 }), 52);
    const choice = step(approaching, { lane: -1 });
    expect(choice.logs.at(-1)?.kind).toBe('entry-choice');
    const merged = next(choice, 100);
    expect(merged.laneId).toBe('merged-2');
    expect(merged.logs.find(event => event.kind === 'entry-merged')?.metrics).toMatchObject({
      frontGapM: expect.any(Number), rearGapM: expect.any(Number), accelerationS: 6,
    });
    expect(merged.logs.some(event => event.kind === 'entry-wait')).toBe(false);
  });
});
