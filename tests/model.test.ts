import { describe, expect, it } from 'vitest';
import fixture from '../data/fixtures/stage.json';
import fourLaneStage from '../data/fixtures/stage-four-lane.json';
import { prepareStage, qualifyingLanes, StageError, type Stage } from '../src/model';

const stage = (): Stage => structuredClone(fixture) as Stage;

describe('stage contract', () => {
  it('allows both mainline lanes and exactly one exit lane', () => {
    const graph = prepareStage(stage());
    expect(qualifyingLanes(graph, 'approach', 'main')).toEqual(['middle', 'right']);
    expect(qualifyingLanes(graph, 'approach', 'ramp')).toEqual(['left']);
    expect(graph.next.get('middle')?.toLaneId).toBe('main-left');
  });

  it('reports invalid references, duplicate IDs, lane order and zero length', () => {
    const bad = stage();
    bad.edges[0].lengthM = 0;
    bad.lanes[1].indexLeft = 5;
    bad.connections[0].toLaneId = 'missing';
    bad.sources.push(bad.sources[0]);
    expect(() => prepareStage(bad)).toThrow(StageError);
    const validShape = stage();
    validShape.lanes[1].indexLeft = 5;
    validShape.connections[0].toLaneId = 'missing';
    validShape.sources.push(validShape.sources[0]);
    expect(() => prepareStage(validShape)).toThrow(/重複/);
  });

  it('rejects unsupported geometry and forward connections across unjoined nodes', () => {
    const badGeometry = stage();
    badGeometry.edges[0].points[1] = [0, 0];
    expect(() => prepareStage(badGeometry)).toThrow(/座標/);
    const crossing = stage();
    crossing.edges[1].fromNodeId = 'overpass';
    expect(() => prepareStage(crossing)).toThrow(/接続点/);
  });

  it('blocks unverified and stale real stages before simulation', () => {
    const real = stage();
    real.mode = 'real';
    real.reviewedAt = '2020-01-01';
    expect(() => prepareStage(real, new Date('2026-12-11T00:00:00Z'))).toThrow(/再確認/);
    real.reviewedAt = '2026-12-10';
    expect(() => prepareStage(real, new Date('2026-12-11T00:00:00Z'))).toThrow(/未検証/);
  });

  it('does not interpret a connection that requires a lane change as continuous', () => {
    const data = stage();
    data.connections.push({
      ...data.connections[0],
      fromLaneId: 'middle',
      kind: 'requiresLaneChange',
    });
    expect(qualifyingLanes(prepareStage(data), 'approach', 'ramp')).toEqual(['left']);
  });

  it('requires the separate feeder and the approach to share a continuous downstream lane', () => {
    const data = structuredClone(fourLaneStage) as Stage;
    expect(prepareStage(data).merges.get('left-branch')).toMatchObject({
      sharedLaneId: 'left-branch-2', feederLaneId: 'feeder-1', targetLaneId: 'merged-2',
    });
    data.connections = data.connections.filter(connection => connection.fromLaneId !== 'feeder-1');
    expect(() => prepareStage(data)).toThrow(/合流/);
  });
});
