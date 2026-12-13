import {cabin} from './cabin';
import {rayReflections} from './reflections';
import {fastbacks} from './fastback';
import {lighting,assetsReady,releaseMaps} from './surface';
import { blinking } from './traffic';
import { createMirrors } from './mirrors';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { displayDrive, trafficPose, pose, type RoadView } from './geometry';
import { landscape } from './scenery';
import { CHANGE_DURATION, MERGE_VEHICLE_COLOR, type Drive } from './sim';

function coupe(paint: string) {
  const pieces: T.BufferGeometry[] = [];
  function piece(g: T.BufferGeometry, color: string, x: number, y: number, z: number) {
    const part = g.index ? g.toNonIndexed() : g;
    part.translate(x, y, z);
    const rgb = new T.Color(color);
    const colors = new Float32Array(part.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    part.setAttribute('color', new T.BufferAttribute(colors, 3));
    pieces.push(part);
  }
  const box = (color: string, x: number, y: number, z: number, w: number, h: number, d: number, r = 0.025) =>
    piece(new RoundedBoxGeometry(w, h, d, 1, r), color, x, y, z);
  const trim = '#131c2a';
  box(trim, 0, 0.26, 0, 1.85, 0.29, 4.44, 0.12);
  box(paint, 0, 0.59, 0, 1.93, 0.72, 4.55, 0.21);
  box(paint, 0, 0.85, 0.12, 1.88, 0.37, 4.15, 0.15);
  const glass = new RoundedBoxGeometry(1.79, 0.67, 3.17, 1, 0.12);
  const p = glass.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 0.335) / 0.67;
    p.setX(i, p.getX(i) * (1 - 0.21 * t));
    p.setZ(i, p.getZ(i) * (1 - 0.53 * t) + 0.18 * t);
  }
  glass.computeVertexNormals();
  piece(glass, '#283b54', 0, 1.16, 0.03);
  box(paint, 0, 1.48, 0.19, 1.41, 0.095, 1.48, 0.06);
  box(trim, 0, 1.53, 0.19, 1.18, 0.012, 1.18);
  box(trim, 0, 0.79, 2.225, 1.8, 0.225, 0.095);
  box(paint, 0, 1.02, 2.09, 1.84, 0.085, 0.28);
  box(trim, 0, 0.291, 2.22, 1.62, 0.2, 0.17);
  box('#fafbf4', 0, 0.518, 2.292, 0.49, 0.19, 0.024);
  box('#304054', 0, 0.5, 2.307, 0.29, 0.038, 0.01);
  box('#b3bfcc', 0, 0.8, 2.28, 0.15, 0.057, 0.02);
  for (const side of [-1, 1]) {
    box('#e6faff', side * 0.65, 0.76, -2.27, 0.47, 0.107, 0.042);
    box('#ffbb54', side * 0.865, 0.73, -2.25, 0.067, 0.075, 0.05);
    box('#141c29', side * 0.34, 0.475, -2.27, 0.66, 0.23, 0.05);
    box('#edeee3', 0, 0.47, -2.304, 0.43, 0.126, 0.02);
    box('#fa1233', side * 0.61, 0.82, 2.283, 0.5, 0.08, 0.032);
    box('#ff6841', side * 0.77, 0.755, 2.282, 0.18, 0.045, 0.032);
    box('#cfdae7', side * 0.61, 0.29, 2.31, 0.23, 0.105, 0.05);
    box(trim, side * 0.61, 0.29, 2.34, 0.18, 0.071, 0.02);
    box(paint, side * 0.98, 1.04, -0.81, 0.27, 0.145, 0.26, 0.06);
    box(trim, side * 0.785, 1.2, 0.25, 0.08, 0.49, 0.1);
    for (const z of [-1.43, 1.43]) {
      for (const [r, x, col] of [
        [0.355, 0.87, trim],
        [0.232, 0.997, '#9baabd'],
        [0.172, 1.01, trim],
      ] as const)
        piece(
          new T.CylinderGeometry(r, r, r > 0.3 ? 0.26 : 0.03, 16).rotateZ(Math.PI / 2),
          col,
          side * x,
          0.355,
          z,
        );
    }
  }

  return new T.Mesh(
    mergeGeometries(pieces),
    new T.MeshPhongMaterial({ vertexColors: true, shininess: 18, specular: 0x232323 }),
  );
}

export function createScene(canvas: HTMLCanvasElement, view: RoadView) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!context) return;
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(52, 1, 0.24, 420);
  const quality=view.drive?.settings.quality??view.quality??'medium';
  const light=lighting(scene,renderer,quality);
  const { graph, drive } = view;
  const feeder = drive?.entry?.merge.feederLaneId ?? view.settingsStartLaneId;
  const goal = drive?.settings.nav ? drive.settings.goalEdgeId : view.settingsGoal;
  const hills=landscape(scene, graph, quality, goal, feeder);
  const start = graph.edges.get(graph.stage.startEdgeId)!;
  const lane = feeder ?? graph.stage.startLaneId;
  const sampleTraffic = (feeder ? [...graph.merges.values()].map((m) => m.sharedLaneId) : start.lanes)
    .filter((id) => id !== lane)
    .map((laneId, i) => ({ laneId, s: feeder ? 142 : [12, 32, 18, 46][i], color: i }));
  const cars: T.Mesh[] = [];
  const amber = new T.MeshBasicMaterial({ color: '#ffbc19' });
  const red = new T.MeshBasicMaterial({ color: '#ff2220' });
  const lamp = new T.BoxGeometry(0.32, 0.165, 0.12);
  // Both faces remain visible to the forward camera and the reflected rear cameras.
  const arrow = new T.Shape();
  arrow.moveTo(-0.5, 0.12);
  for (const [x, y] of [
    [0.02, 0.12],
    [0.02, 0.35],
    [0.55, 0],
    [0.02, -0.35],
    [0.02, -0.12],
    [-0.5, -0.12],
  ])
    arrow.lineTo(x, y);
  arrow.closePath();
  const arrowShape = new T.ShapeGeometry(arrow);
  const backing = new T.PlaneGeometry(1.3, 0.9);
  const plaque = new T.MeshBasicMaterial({ color: '#172337', side: T.DoubleSide, fog: false });
  const yellow = new T.MeshBasicMaterial({ color: '#ffbd38', side: T.DoubleSide, fog: false });
  function addLights(car: T.Mesh) {
    const signal = new T.Group();
    for (const z of [-2.27, 2.28]) {
      const bulb = new T.Mesh(lamp, amber);
      bulb.position.set(0.82, 0.795, z);
      signal.add(bulb);
    }
    const brake = new T.Mesh(lamp, red);
    brake.position.set(0, 1.065, 1.66);
    brake.scale.set(2.1, 0.65, 1);
    const hint = new T.Mesh(backing, plaque);
    for (const offset of [-0.02, 0.02]) {
      const mark = new T.Mesh(arrowShape, yellow);
      mark.position.z = offset;
      hint.add(mark);
    }
    car.add(signal, brake, hint);
  }
  const colors=['#ecf2ff','#af2719','#475772','#c0ccd6','#40ccff','#ffab12'];
  const ao=new T.Mesh(new T.PlaneGeometry(3.1,5.7),new T.ShaderMaterial({
   transparent:true,depthWrite:false,
   vertexShader:'varying vec2 v;void main(){ v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:'varying vec2 v;void main(){vec2 p=abs(v-.5)*2.;float d=length(max(p-vec2(.50,.72),0.)*vec2(2.2,3.9));gl_FragColor=vec4(.012,.018,.027,.82*(1.-smoothstep(.0,1.,d)));}'
  }));
  ao.rotation.x=-Math.PI/2;ao.position.y=.054;
  const models=fastbacks(colors,quality);
  const distant=colors.map(coupe);
  const ego = models.at(-1)!;
  const indicator=new T.Mesh(lamp,amber);
  indicator.position.set(.78,.8,2.31);indicator.visible=false;
  ego.add(indicator);
  ego.add(ao);ego.castShadow=true;scene.add(ego);
  const rays=quality==='high' && drive && navigator.gpu ? rayReflections(canvas,ego) : null;
  // Rebuild the static environment only after moving several metres.
  const probe=quality==='high' && renderer.extensions.has('EXT_color_buffer_float') ? new T.WebGLCubeRenderTarget(128,{type:T.HalfFloatType}) : null;
  const cube=probe?new T.CubeCamera(.25,330,probe):null;
  let lastProbe=-1e6, captures=0;
  let lastYaw: number | undefined;
  const mirrors = createMirrors();
  let interior:ReturnType<typeof cabin>|undefined;
  function paint(state?: Drive, previous?: Drive, blend = 1, cockpit = false) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!height || !width) return;
    const ratio = Math.min(devicePixelRatio,1.6,Math.sqrt(({low:921600,medium:1440000,high:2073600}[quality])/(width*height)));
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    }
    const self = displayDrive(state, previous, blend) ?? pose(graph, lane, feeder ? 36 : 0);
    const [x, z] = self.point;
    light.track(x,z,state?.tick??0);
    hills.position.set(x*.9,12,-z);
    if(probe && cube && Math.abs(z-lastProbe)>(cockpit?28:8) && assetsReady()){
      ego.visible=false;cars.forEach(c=>c.visible=false);
      cube.position.set(x,1.45,-z);cube.update(renderer,scene);
      if(!captures)for(const model of models)for(const mat of model.material.slice(0,2)){
        mat.envMap=probe.texture;mat.envMapIntensity=1.1;mat.needsUpdate=true;
      }
      lastProbe=z;
      canvas.dataset.probes=String(++captures);
      renderer.shadowMap.needsUpdate=true;
    }
    ego.position.set(x, 0, -z);
    const yaw = -Math.atan2(self.vector[0], self.vector[1]);
    lastYaw = lastYaw === undefined ? yaw : lastYaw + (yaw - lastYaw) * 0.12;
    ego.rotation.y = lastYaw;
    if (state?.change)
      ego.rotation.y +=
        Math.sign(graph.lanes.get(state.change.from)!.indexLeft - graph.lanes.get(state.change.to)!.indexLeft) *
        0.084 *
        Math.sin((Math.PI * state.change.elapsed) / CHANGE_DURATION);
    const traffic = state?.traffic ?? sampleTraffic;
    cars.forEach((car) => (car.visible = false));
    traffic.forEach((v, i) => {
      const before = previous?.traffic.find((a) => 'id' in v && a.id === v.id);
      const s = before?.laneId === v.laneId ? before.s + (v.s - before.s) * blend : v.s;
      const { point, vector } = trafficPose(graph, v, s);
      if (point[1] < z - (cockpit ? 170 : rays ? 55 : 6) || point[1] > z + 250) return;
      const lod = Math.abs(point[1]-z)<({high:68,medium:40,low:20}[quality])?models:distant;
      const model = lod[v.color === MERGE_VEHICLE_COLOR ? 4 : v.color % 4];
      if (!cars[i]) {
        cars[i] = model.clone();
        cars[i].castShadow=true;addLights(cars[i]);cars[i].add(ao.clone());
        scene.add(cars[i]);
      }
      const car = cars[i];
      car.geometry = model.geometry;
      car.material = model.material;
      car.visible = true;
      const vehicle = state?.traffic[i];
      const side = vehicle ? blinking(vehicle, state) : 0;
      car.children[0].visible = !!side;
      car.children[0].scale.x = side || 1;
      car.children[1].visible = !!vehicle?.braking;
      const hint = car.children[2];
      const distance = Math.abs(point[1] - z);
      hint.visible = !!state?.settings.nav && !!side && distance < 110;
      if (hint.visible) {
        const size = Math.max(0.55, Math.min(3, distance * 0.035));
        hint.position.set(0, 1.8 + size * 0.48, 0);
        hint.scale.set(size * side, size, 1);
      }
      car.position.set(point[0], 0, -point[1]);
      car.rotation.y = -Math.atan2(vector[0], vector[1]);
    });
    if(!cockpit && state)rays?.update(cars,state.tick);
    const aspect = width / height;
    camera.aspect = aspect;
    const glance=(previous?.look??0)*(1-blend)+(state?.look??0)*blend;
    const steer=(previous?.steer??0)*(1-blend)+(state?.steer??0)*blend;
    indicator.visible=!!state?.signal&&state.tick%14<7;
    indicator.position.x=.78*(state?.signal||1);
    ego.visible = !cockpit;
    if (cockpit && state) {
      camera.fov = aspect < 1 ? 76 : 59;
      camera.updateProjectionMatrix();
      camera.position
        .set(0.33, 1.36, -0.23)
        .applyAxisAngle(T.Object3D.DEFAULT_UP, ego.rotation.y)
        .add(ego.position);
      camera.rotation.set(-0.074, ego.rotation.y-glance*1.30, 0, 'YXZ');
      renderer.render(scene, camera);
      mirrors.draw(renderer, scene, ego, aspect, state.tick);
      interior??=cabin();
      const turn=state.change?Math.sign(graph.lanes.get(state.change.to)!.indexLeft-graph.lanes.get(state.change.from)!.indexLeft)*Math.sin(state.change.elapsed/CHANGE_DURATION*2*Math.PI)*.24:0;
      interior.render(renderer,aspect,turn+steer*.37);
      return;
    }
    camera.fov = aspect < 1 ? 62 : 50;
    camera.updateProjectionMatrix();
    const back = state ? 7.18 : 7.8;
    const side = state ? 0 : 1.45;
    const orbit=lastYaw-glance*1.05;
    camera.position.set(x + Math.sin(orbit) * back + side, state ? 2.72 : 2.85, -z + Math.cos(orbit) * back);
    camera.rotation.set(state ? -0.139 : -0.125, orbit + (state ? 0 : 0.115), 0, 'YXZ');
    renderer.render(scene, camera);
  }
  return {
    paint,
    dispose() {
      rays?.dispose();mirrors.dispose();interior?.dispose();
      arrowShape.dispose();
      backing.dispose();
      plaque.dispose();
      yellow.dispose();
      lamp.dispose();
      amber.dispose();
      red.dispose();
      for (const car of [...models,...distant]) {
        car.geometry.dispose();
        if(Array.isArray(car.material))car.material.forEach(m=>m.dispose());else car.material.dispose();
      }
      light.sun.shadow.dispose();probe?.dispose();
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry.dispose();
          if(Array.isArray(obj.material))obj.material.forEach(m=>m.dispose());
          else {if(obj.material.map instanceof T.CanvasTexture)obj.material.map.dispose();obj.material.dispose();}
          if (obj instanceof T.InstancedMesh) obj.dispose();
        }
      });
      renderer.resetState();
      releaseMaps();
      renderer.dispose();
    },
  };
}
