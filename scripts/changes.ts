import stage from '../data/fixtures/stage-four-lane.json';
import three from '../data/fixtures/stage.json';
import { newDrive, step } from '../src/sim';
for (const fixture of [three, stage]) {
  let failures = 0,
    afterBrake = 0;
  for (let i = 0; i < 64; i++) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    let success = false;
    for (const brake of [0, 5, 10, 15, 20, 25, 30]) {
      let d = newDrive(fixture, { traffic: 'high', seed, nav: true, goalEdgeId: fixture.goalEdgeIds[0] });
      for (let t = 0; t < 900 && d.status === 'running' && d.laneId === fixture.startLaneId; t++) {
        if (t % 10 === 0 && step(d, { lane: -1 }).change) {
          success = true;
          break;
        }
        d = step(d, { throttle: t >= 80 && t < 80 + brake ? -1 : 0 });
      }
      if (success) {
        if (brake) afterBrake++;
        break;
      }
    }
    if (!success) failures++;
  }
  console.log(fixture.title, { failures, afterBrake });
}
