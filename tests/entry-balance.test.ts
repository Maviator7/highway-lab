import { it, expect } from 'vitest';
import stage from '../data/fixtures/stage-four-lane.json';
import { newDrive, step, type TrafficLevel } from '../src/sim';

function run(traffic: TrafficLevel, accel: number) {
  let d = newDrive(stage, {
    seed: 742,
    traffic,
    nav: true,
    startMode: 'feeder',
    goalEdgeId: stage.goalEdgeIds[0],
  });
  let accepted = false;
  for (let t = 0; t < 650; t++) {
    d = step(d, { throttle: t < accel * 20 ? 1 : 0, lane: d.s >= 150 && t % 5 === 0 ? -1 : undefined });
    if (d.logs.some((l) => l.kind === 'entry-merged')) {
      accepted = true;
      break;
    }
    if (d.speed < 0.1) break;
  }
  return accepted;
}
it('compares rolling entry opportunities', () => {
  let previous = 32;
  for (const level of ['low', 'medium', 'high'] as const) {
    const windows = Array.from({ length: 31 }, (_, i) => i * 0.25).filter((a) => run(level, a));
    expect(windows.length).toBeLessThan(previous);
    previous = windows.length;
    expect(windows.length).toBeGreaterThan(0);
  }
});

it('leaves regular opportunities for a stopped feeder driver in heavy traffic', () => {
  for (const seed of [0, 42, 742, 999, 4294967295]) {
    let d = newDrive(stage, {
      seed,
      traffic: 'high',
      nav: true,
      startMode: 'feeder',
      goalEdgeId: stage.goalEdgeIds[0],
    });
    for (let t = 0; t < 800 && d.speed > 0; t++) d = step(d);
    expect(d.speed).toBe(0);
    for (let t = 0; t < 400 && d.laneId === 'feeder-1'; t++) {
      const request = !d.entry?.approvedTick && t % 10 === 0;
      d = step(d, { lane: request ? -1 : undefined, throttle: d.entry?.approvedTick ? 1 : 0 });
    }
    expect(d.laneId).toBe('merged-2');
    for (let t = 0; t < 600 && d.status === 'running'; t++) d = step(d, { throttle: d.speed < 20 ? 1 : 0 });
    expect(d.status).toBe('arrived');
  }
});
