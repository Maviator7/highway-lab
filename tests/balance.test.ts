import { it, expect } from 'vitest';
import three from '../data/fixtures/stage.json';
import four from '../data/fixtures/stage-four-lane.json';
import { newDrive, step } from '../src/sim';

it('has a gap after the overtaking car', () => {
  for (const stage of [three, four])
    for (const seed of [stage.trafficSeed, 0, 42, 999]) {
      let d = newDrive(stage, { seed, traffic: 'high', nav: true, goalEdgeId: stage.goalEdgeIds[0] });
      expect(step(d, { lane: -1 }).change).toBeNull();
      const gaps: number[] = [];
      for (let t = 0; t < 500; t++) {
        if (t % 10 === 0 && step(d, { lane: -1 }).change) gaps.push(t / 20);
        d = step(d);
      }
      expect(gaps[0]).toBeGreaterThan(5);
      expect(gaps.length).toBeGreaterThan(0);
    }
});

it('lets the player take the left branch after a pass in heavy traffic', () => {
  for (const stage of [three, four]) {
    let d = newDrive(stage, {
      seed: stage.trafficSeed,
      traffic: 'high',
      nav: true,
      cockpit: true,
      goalEdgeId: stage.goalEdgeIds[0],
    });
    for (let t = 0; t < 1600 && d.status === 'running'; t++) d = step(d, t === 260 ? { lane: -1 } : {});
    expect(d.logs.some((event) => event.kind === 'change')).toBe(true);
    expect(d.status).toBe('arrived');
  }
});
