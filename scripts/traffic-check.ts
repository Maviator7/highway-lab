import stage from '../data/fixtures/stage-four-lane.json';
import three from '../data/fixtures/stage.json';
import { newDrive, step, BODY_LENGTH } from '../src/sim';
import { occupiedLanes, SHIFT_TICKS, SIGNAL_TICKS } from '../src/traffic';
for (const traffic of ['medium', 'high'] as const)
  for (const fixture of [three, stage]) {
    const totals = { pass: 0, route: 0, yield: 0, conflicts: 0, near: 0, active: 0 };
    for (let i = 0; i < 64; i++) {
      const seed = Math.imul(i, 2654435761) >>> 0;
      let d = newDrive(fixture, { traffic, seed, goalEdgeId: fixture.goalEdgeIds[0], nav: true });
      let near = 0;
      while (d.status === 'running' && d.tick < 1400) {
        const used = new Map<string, number[]>();
        for (const c of d.traffic) {
          if (c.move?.ticks === SHIFT_TICKS + SIGNAL_TICKS - 1) totals[c.move.reason]++;
          for (const lane of occupiedLanes(c)) {
            const points = used.get(lane) ?? [];
            if (points.some((s) => Math.abs(s - c.s) < BODY_LENGTH)) totals.conflicts++;
            points.push(c.s);
            used.set(lane, points);
          }
        }
        d = step(d);
      }
      near = d.logs.filter((e) => e.kind === 'traffic-change').length;
      totals.near += near;
      if (near) totals.active++;
    }
    console.log(JSON.stringify({ traffic, stage: fixture.title, ...totals }));
  }
