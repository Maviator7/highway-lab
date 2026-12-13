// Run from the project root with npx vite-node scripts/balance.ts.
import three from '../data/fixtures/stage.json';
import four from '../data/fixtures/stage-four-lane.json';
import { newDrive, step, DT, type Drive, type TrafficLevel } from '../src/sim';
import { evaluate } from '../src/scoring';

const seeds = Array.from({ length: 64 }, (_, i) => Math.imul(i, 2654435761) >>> 0);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
function approach(stage: typeof three | typeof four, traffic: TrafficLevel, seed: number) {
  const initial = newDrive(stage, { traffic, seed, goalEdgeId: stage.goalEdgeIds[0], nav: true });
  let d = initial;
  const slots: number[] = [];
  while (d.status === 'running' && d.laneId === initial.laneId) {
    if (d.tick % 10 === 0 && step(d, { lane: -1 }).change) slots.push(d.tick * DT);
    d = step(d);
  }
  let straight = newDrive(stage, { traffic, seed, goalEdgeId: stage.goalEdgeIds[1], nav: true });
  while (straight.status === 'running' && straight.tick < 1600) straight = step(straight);
  let early = step(initial, { lane: -1 });
  while (early.status === 'running' && early.tick < 1600) early = step(early);
  return {
    first: slots[0],
    available: slots.length * 0.5,
    headway: straight.logs.some((e) => e.kind === 'headway'),
    collision: straight.status === 'collision',
    straightScore: evaluate(straight).total,
    early: early.status === 'arrived',
  };
}
function feeder(traffic: TrafficLevel, seed: number) {
  const initial = newDrive(four, {
    traffic,
    seed,
    goalEdgeId: four.goalEdgeIds[0],
    nav: true,
    startMode: 'feeder',
  });
  function tryOnce(accel: number) {
    let d: Drive = initial,
      attempt = false;
    while (d.tick < 600 && d.speed > 0.1 && d.laneId === initial.laneId) {
      const request = !attempt && d.s >= 150;
      attempt ||= request;
      d = step(d, { lane: request ? -1 : undefined, throttle: d.tick < accel / DT ? 1 : 0 });
    }
    return d.logs.some((e) => e.kind === 'entry-merged');
  }
  const slots = Array.from({ length: 31 }, (_, i) => i * 0.25).filter(tryOnce);
  let d = initial;
  while (d.tick < 700 && d.speed > 0) d = step(d);
  const stop = d.tick;
  while (d.tick - stop < 400 && d.laneId === initial.laneId) {
    d = step(d, {
      lane: !d.entry?.approvedTick && (d.tick - stop) % 10 === 0 ? -1 : undefined,
      throttle: d.entry?.approvedTick ? 1 : 0,
    });
  }
  return { count: slots.length, slots, wait: (d.tick - stop) * DT, stuck: d.laneId === initial.laneId };
}
for (const level of ['low', 'medium', 'high'] as const) {
  for (const stage of [three, four]) {
    const a = seeds.map((s) => approach(stage, level, s));
    console.log(
      JSON.stringify({
        level,
        stage: stage.title,
        seconds: mean(a.map((i) => i.available)),
        first: mean(a.filter((i) => i.available).map((i) => i.first)),
        none: a.filter((i) => !i.available).length,
        early: a.filter((i) => i.early).length,
        headway: a.filter((i) => i.headway).length,
        collision: a.filter((i) => i.collision).length,
        straightScore: mean(a.map((i) => i.straightScore)),
      }),
    );
  }
  const f = seeds.map((s) => feeder(level, s));
  console.log(
    JSON.stringify({
      level,
      stage: 'feeder',
      success: mean(f.map((i) => i.count)) / 31,
      none: f.filter((i) => !i.count).length,
      wait: mean(f.map((i) => i.wait)),
      max: Math.max(...f.map((i) => i.wait)),
      stuck: f.filter((i) => i.stuck).length,
      byAccel: Array.from({ length: 31 }, (_, i) => f.filter((a) => a.slots.includes(i * 0.25)).length),
    }),
  );
}
