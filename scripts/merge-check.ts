import stage from '../data/fixtures/stage-four-lane.json';
import { newDrive, step } from '../src/sim';
for (const traffic of ['medium', 'high'] as const) {
  let yieldCount = 0;
  for (let i = 0; i < 64; i++) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    let d = newDrive(stage, {
      traffic,
      seed,
      nav: true,
      startMode: 'feeder',
      goalEdgeId: stage.goalEdgeIds[0],
    });
    for (let t = 0; t < 240; t++) d = step(d, { throttle: t < 100 ? 1 : 0 });
    if (d.logs.some((e) => e.kind === 'traffic-change')) yieldCount++;
  }
  console.log({ traffic, yieldCount });
}
