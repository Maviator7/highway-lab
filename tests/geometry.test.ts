import { expect, it } from 'vitest';
import stage from '../data/fixtures/stage-four-lane.json';
import { displayDrive, pose, trafficPose } from '../src/geometry';
import { newDrive, MERGE_VEHICLE_COLOR, step } from '../src/sim';

const create = () =>
  newDrive(stage, {
    startMode: 'feeder',
    goalEdgeId: stage.goalEdgeIds[0],
    nav: true,
    traffic: 'low',
    seed: 742,
  });

it('keeps the waiting car beside through traffic, then eases onto the shared lane', () => {
  let state = create();
  const { graph, entry } = state;
  const target = entry!.merge.targetLaneId;
  const through = pose(graph, target, 0).point;
  for (let t = 0; t < 600 && !state.logs.some((e) => e.kind === 'entry-wait'); t++) state = step(state, {});
  const before = displayDrive(state, undefined, 1)!.point;
  expect(before[0] - through[0]).toBeCloseTo(3.6);
  state = step(state, { lane: -1 });
  for (let t = 0; t < 100 && state.laneId !== target; t++) state = step(state, { throttle: 1 });
  expect(state.laneId).toBe(target);
  expect(displayDrive(state, undefined, 1)!.point[0]).toBeCloseTo(before[0]);
  for (let t = 0; t < 30; t++) state = step(state, { throttle: 1 });
  expect(displayDrive(state, undefined, 1)!.point[0]).toBeCloseTo(through[0]);
});

it('animates the joining vehicle without shifting adjacent through cars', () => {
  const { graph, entry } = create();
  const laneId = entry!.merge.targetLaneId;
  const approach = (color: number, s: number) => trafficPose(graph, { color, laneId }, s).point[0];
  expect(approach(MERGE_VEHICLE_COLOR, 0) - approach(0, 0)).toBeCloseTo(3.6);
  expect(approach(MERGE_VEHICLE_COLOR, 28)).toEqual(approach(0, 28));
});
