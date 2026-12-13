import { expect, it } from 'vitest';
import three from '../data/fixtures/stage.json';
import { newDrive, step, type Vehicle } from '../src/sim';
import { trafficPose } from '../src/geometry';
import { blinking, driverFor, occupiedLanes, planMoves, SIGNAL_TICKS, SHIFT_TICKS } from '../src/traffic';

const driver = { ...driverFor(12, 'test'), patient: false, decidesAt: 400 };
const passing: Vehicle = { id: 'fast', laneId: 'left', speed: 22, cruise: 23, s: 150, color: 0, driver };
const ahead: Vehicle = { id: 'slow', laneId: 'left', speed: 17, cruise: 17, s: 217, color: 1 };
const setup = () => ({
  ...newDrive(three, { seed: 12, goalEdgeId: 'ramp', nav: true, traffic: 'medium' }),
  tick: 6,
  traffic: [passing, ahead],
});
it('distinguishes passing from waiting and checks a closing rear car', () => {
  const d = setup();
  const car = planMoves(d)[0];
  expect(car.move).toMatchObject({ reason: 'pass', to: 'middle', side: 1 });
  expect(blinking(car)).toBe(1);
  expect(occupiedLanes(car)).toEqual(['left']);
  expect(
    planMoves({ ...d, traffic: [{ ...passing, driver: { ...driver, patient: true } }, ahead] })[0].move,
  ).toBeUndefined();
  expect(
    planMoves({
      ...d,
      traffic: [...d.traffic, { ...ahead, id: 'behind', laneId: 'middle', s: 101, speed: 29 }],
    })[0].move,
  ).toBeUndefined();
});
it('cancels a signal if the player enters the gap before lateral motion', () => {
  const d = setup();
  const traffic = planMoves(d);
  expect(planMoves({ ...d, traffic, s: 142 })[0].move).toBeUndefined();
});
it('signals before crossing, occupies both lanes and ends at the target center', () => {
  let d = setup();
  d.traffic = planMoves(d);
  for (let i = 0; i < SIGNAL_TICKS + SHIFT_TICKS; i++) {
    const car = d.traffic[0];
    const x = trafficPose(d.graph, car, car.s).point[0];
    if (i < SIGNAL_TICKS) expect(x).toBeCloseTo(-3.6);
    if (i === SIGNAL_TICKS + SHIFT_TICKS / 2) {
      expect(x).toBeCloseTo(-1.8);
      expect(occupiedLanes(car)).toEqual(['left', 'middle']);
    }
    d = step(d);
  }
  expect(d.traffic[0].laneId).toBe('middle');
  expect(d.traffic[0].move).toBeUndefined();
});
it('replays neighboring drivers consistently with the same seed', () => {
  function replay() {
    let d = newDrive(three, { seed: 412, traffic: 'high', goalEdgeId: 'ramp', nav: true });
    for (let t = 0; t < 400; t++) d = step(d);
    return { traffic: d.traffic, events: d.logs.filter((e) => e.kind === 'traffic-change') };
  }
  const a = replay();
  expect(a.events.length).toBeGreaterThan(0);
  expect(replay()).toEqual(a);
});
