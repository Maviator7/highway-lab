import {blinking} from './traffic';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { laneOffset, type Edge, type Point } from './model';
import { BODY_LENGTH, DT, MERGE_VEHICLE_COLOR, type Drive } from './sim';

import { displayDrive, trafficPose, section, pose, sample, players, type RoadView } from './geometry';

function render(ctx: CanvasRenderingContext2D, width: number, height: number, view: RoadView, previous?: Drive, blend = 1) {
  const { graph, drive, event, settingsGoal } = view;
  const feederLanes = new Set([...graph.merges.values()].map(merge => merge.feederLaneId));
  const startLaneId = view.settingsStartLaneId ?? graph.stage.startLaneId;
  const feederStart = drive?.entry?.merge.feederLaneId ?? (feederLanes.has(startLaneId) ? startLaneId : undefined);
  const entryPath = new Set<string>();
  for (let lane = feederStart; lane && !entryPath.has(lane); lane = graph.next.get(lane)?.toLaneId) entryPath.add(lane);
  const ego = displayDrive(drive, previous, blend);
  const overview = !drive;
  const worldTop = Math.max(...graph.stage.edges.flatMap(edge => edge.points.map(point => point[1])));
  const sy = (height - 64) / worldTop;
  const sx = view.radar ? width / 30 : Math.min(overview ? 14 : 12, width / 58);
  const xAnchor = overview ? width * 0.65 : width * 0.56;
  const yAnchor = overview ? height - 22 : height * 0.69;
  const xShift = overview ? 0 : (ego?.point[0] ?? 0) * 0.55;
  const nearScale = Math.min(6.8, height / 72);
  const perspective = height / 6;
  const project = ([x, y]: Point): Point => {
    const distance = y - (ego?.point[1] ?? 0);
    if(view.radar && ego) return [width/2+(x-ego.point[0])*sx,height*.54-distance*height/125];
    const screenDistance = overview ? y * sy
      : Math.sign(distance) * perspective * Math.log1p(Math.abs(distance) * nearScale / perspective);
    return [xAnchor + (x - xShift) * sx, yAnchor - screenDistance];
  };

  function trace(points: Point[], closed = false) {
    ctx.beginPath();
    for (const [index, point] of points.entries()) {
      const [x, y] = project(point);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (closed) ctx.closePath();
  }
  function line(points: Point[], color: string, size: number) {
    trace(points);
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.stroke();
  }
  function car(point: Point, vector: Point, color: string, self: boolean, signal=0, braking=false) {
    const [x, y] = project(point);
    if (y < -24 || y > height + 24) return;
    const bodyWidth = overview ? Math.max(10, 1.55 * sx) : 1.78 * sx;
    const half = BODY_LENGTH / 2;
    const nose = project([point[0] + vector[0] * half, point[1] + vector[1] * half]);
    const tail = project([point[0] - vector[0] * half, point[1] - vector[1] * half]);
    const bodyLength = view.radar ? 9 : overview ? 25 : Math.hypot(nose[0] - tail[0], nose[1] - tail[1]);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(nose[0] - tail[0], tail[1] - nose[1]));
    if (self) {
      ctx.shadowColor = '#f5be5480';
      ctx.shadowBlur = 12;
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(-bodyWidth / 2, -bodyLength / 2, bodyWidth, bodyLength, 4);
    ctx.fill();
    ctx.shadowBlur = 0;
    function lights(){
      if(braking){
        ctx.fillStyle='#ff3932';
        ctx.fillRect(-bodyWidth*.3,bodyLength*.3,bodyWidth*.6,2);
      }
      if(signal){
        ctx.fillStyle='#ffb51e';
        ctx.beginPath();
        ctx.arc(signal*bodyWidth*.52,0,view.radar?2.2:3.5,0,Math.PI*2);ctx.fill();
      }
    }
    if (bodyLength < 9 || bodyWidth < 10) {
      lights();
      ctx.restore();
      return;
    }
    ctx.fillStyle = self ? '#47513d' : '#40545b';
    ctx.beginPath();
    ctx.roundRect(-bodyWidth / 2 + 3, -bodyLength * .30, bodyWidth - 6, bodyLength * .24, 2);
    ctx.roundRect(-bodyWidth / 2 + 3, bodyLength * .19, bodyWidth - 6, bodyLength * .16, 2);
    ctx.fill();
    ctx.fillStyle = self ? '#fff4bd' : '#e1e9de';
    ctx.fillRect(-bodyWidth / 2 + 3, -bodyLength / 2 + 2, 3, 2);
    ctx.fillRect(bodyWidth / 2 - 6, -bodyLength / 2 + 2, 3, 2);
    ctx.fillStyle = '#8d4247';
    ctx.fillRect(-bodyWidth / 2 + 3, bodyLength / 2 - 4, 3, 2);
    ctx.fillRect(bodyWidth / 2 - 6, bodyLength / 2 - 4, 3, 2);
    lights();
    ctx.restore();
  }

  ctx.fillStyle = '#182a29';
  ctx.fillRect(0, 0, width, height);

  // Draw a fixed world grid and vegetation as landmarks that move with the camera.
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#a1c3b510';
  ctx.beginPath();
  for (let column = -16; column <= 16; column++) {
    const [x] = project([column * 6, 0]);
    if (x < 0 || x > width) continue;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let row = -300; row <= worldTop + 400; row += overview ? 90 : 24) {
    const [, y] = project([0, row]);
    if (y < 0 || y > height) continue;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  for (let i = 0; i < 245; i++) {
    const x = (i * 113 % 237) - 117;
    const y = (i * 193 % 1501) - 190;
    const [px, py] = project([x, y]);
    if (px < -18 || py < -18 || px > width + 18 || py > height + 18) continue;
    const radius = 2 + (i % 7) * 1.55;
    ctx.fillStyle = ['#263d35', '#203831', '#234039', '#293d34'][i % 4];
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const roadside = (edge: Edge, offset: number) => {
    const points = sample(edge, offset, 0, edge.lengthM);
    // A short visual lead-in keeps the starting camera on asphalt.
    if (!overview && edge.id === graph.stage.startEdgeId) {
      const { point, vector } = section(edge, 0, offset);
      points.unshift([point[0] - vector[0] * 110, point[1] - vector[1] * 110]);
    }
    if(edge.id==='merge-feeder'){
      const [x,y]=points.at(-1)!;
      points.push([x,y+24],[x-3.6,y+44]);
    }
    return points;
  };
  const roadShape = (edge: Edge, halfWidth: number) => [
    ...roadside(edge, -halfWidth),
    ...roadside(edge, halfWidth).reverse(),
  ];
  for (const edge of graph.stage.edges) {
    const half = edge.lanes.reduce((sum, id) => sum + graph.lanes.get(id)!.widthM, 0) / 2;
    trace(roadShape(edge, half + 0.8), true);
    ctx.fillStyle = '#172225';
    ctx.fill();
  }
  for (const edge of graph.stage.edges) {
    const half = edge.lanes.reduce((sum, id) => sum + graph.lanes.get(id)!.widthM, 0) / 2;
    trace(roadShape(edge, half + 0.28), true);
    ctx.fillStyle = '#3a484e';
    ctx.fill();
    line(roadside(edge, -half), '#c5d2c6', overview ? 1 : 1.5);
    line(roadside(edge, half), '#c5d2c6', overview ? 1 : 1.5);

    for (const laneId of edge.lanes.slice(0, -1)) {
      const lane = graph.lanes.get(laneId)!;
      const border = laneOffset(graph, laneId) + lane.widthM / 2;
      const dash = overview ? 14 : 7;
      for (let s = 0; s < edge.lengthM; s += dash * 1.9) {
        line(sample(edge, border, s, Math.min(s + dash, edge.lengthM)), '#d9e1dcad', overview ? 1 : 1.4);
      }
    }
    const goal = drive?.settings.nav ? drive.settings.goalEdgeId : settingsGoal;
    if (goal) {
      for (const laneId of edge.lanes.filter(id => feederStart ? entryPath.has(id) : !feederLanes.has(id) && graph.reachable.get(goal)?.has(id))) {
        const offset = laneOffset(graph, laneId);
        for (let s = 10; s < edge.lengthM; s += overview ? 37 : 24) {
          line(sample(edge, offset, s, Math.min(s + (overview ? 17 : 10), edge.lengthM)), '#e7b761b0', 2);
        }
      }
    }
  }

  if (drive) {
    const old = new Map(previous?.traffic.map(traffic => [traffic.id, traffic]));
    for (const vehicle of drive.traffic) {
      const before = old.get(vehicle.id);
      const s = before?.laneId === vehicle.laneId ? before.s + (vehicle.s - before.s) * blend : vehicle.s;
      const { point, vector } = trafficPose(graph, vehicle, s);
      const color = vehicle.color === MERGE_VEHICLE_COLOR ? '#83d6ef' : players[vehicle.color % players.length];
      car(point, vector, color, false,blinking(vehicle,drive),vehicle.braking);
    }
  } else if (settingsGoal) {
    const start = graph.edges.get(graph.lanes.get(startLaneId)!.edgeId)!;
    for (const [index, laneId] of start.lanes.entries()) {
      const sampleCar = pose(graph, laneId, feederStart ? Math.min(24, start.lengthM / 3) : [335, 155, 452][index % 3]);
      const self = laneId === startLaneId;
      car(sampleCar.point, sampleCar.vector, self ? '#f8c66a' : players[index % players.length], self);
    }
  }
  if (ego) car(ego.point, ego.vector, '#f8c66a', true);
  if(view.history && event){
    const route=view.history.map(s=>s.point);
    ctx.lineCap='round';ctx.lineJoin='round';
    line(route,'#10222c',7);
    line(route,'#a3edb8',3.5);
    line(route.slice(event.tick),'#6c9185',3.5);
  }
  if (event) {
    const [x, y] = project(view.history?.[event.tick]?.point??pose(graph, event.laneId, event.distanceM).point);
    ctx.fillStyle = '#f6c870';
    ctx.strokeStyle = '#1b262b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f6c87099';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.stroke();
  }

  const fade = ctx.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0, '#0e1e28a0');
  fade.addColorStop(.3, '#0e1e2800');
  fade.addColorStop(.82, '#0e1e2800');
  fade.addColorStop(1, '#0e1e2880');
  if(view.history)return;
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
}

export function RoadCanvas(view: RoadView & { label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ view, previous: undefined as Drive | undefined, since: 0 });
  const running = Boolean(view.drive);

  useLayoutEffect(() => {
    state.current = { view, previous: state.current.view.drive, since: performance.now() };
    if (!view.drive) {
      const target = canvas.current;
      const context = target?.getContext('2d');
      if (target && context) render(context, target.clientWidth, target.clientHeight, view);
    }
  }, [view]);

  useEffect(() => {
    const target = canvas.current;
    const ctx = target?.getContext('2d');
    if (!target || !ctx) return;
    let frame = 0;
    const paint = (now: number) => {
      const current = state.current;
      const ratio = Math.min(1, Math.max(0, (now - current.since) / (DT * 1000)));
      render(ctx, target.clientWidth, target.clientHeight, current.view, current.previous, ratio);
    };
    const loop = (time: number) => {
      paint(time);
      frame = requestAnimationFrame(loop);
    };
    const resize = () => {
      const ratio = Math.min(2, devicePixelRatio || 1);
      target.width = Math.max(1, Math.round(target.clientWidth * ratio));
      target.height = Math.max(1, Math.round(target.clientHeight * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(performance.now());
    };
    const observer = new ResizeObserver(resize);
    observer.observe(target);
    resize();
    if (running) frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [running]);

  return <canvas ref={canvas} role="img" className="road-canvas" aria-label={view.label} />;
}
