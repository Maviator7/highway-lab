import {treeShapes,valley} from './forest';
import treeUrl from './assets/trees.png?inline';
import hillsUrl from './assets/hills.png?inline';
import {loadMap,roadMaterial,groundMaterial,type Quality} from './surface';
import * as T from 'three';
import { laneOffset, qualifyingLanes, type Graph } from './model';
import { section } from './geometry';

function randomSeries() {
  let seed = 410;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function texture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const sheet = document.createElement('canvas');
  sheet.width = w;
  sheet.height = h;
  draw(sheet.getContext('2d')!);
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

// Batch identical shapes so the forest, rails and lamps need only a few draw calls.
export function landscape(scene: T.Scene, graph: Graph, quality:Quality, goal?: string, feeder?: string) {
  const random = randomSeries();
  function canopy(from:number,to:number){
    const plane=new T.PlaneGeometry(1,1);
    const uv=plane.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setX(i,from+(to-from)*uv.getX(i));
    return plane;
  }
  valley(scene,quality);
  const shapes = {
    ...treeShapes(),
    box:new T.BoxGeometry(),road:new T.BoxGeometry(),ground:new T.BoxGeometry(),
    crown:canopy(.002,.606),pine:canopy(.61,.998),
    pole:new T.CylinderGeometry(.38,.5,1,12),
  };
  const horizon=new T.CylinderGeometry(163,163,106,120,1,true);
  const ridge=loadMap(hillsUrl);
  ridge.repeat.x=4;ridge.wrapS=T.MirroredRepeatWrapping;
  const hills=new T.Mesh(horizon,new T.MeshBasicMaterial({map:ridge,side:T.BackSide,alphaTest:.48,fog:false,toneMapped:false,color:0xc5d2e2}));
  hills.rotation.y=Math.PI/4;
  hills.material.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>', `
   #include <map_fragment>
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.64,.82),.14+.65*(1.-smoothstep(.45,.77,vMapUv.y)));
  `)};
  hills.renderOrder=-10;
  hills.material.depthWrite=false;
  scene.add(hills);
  // Split long stretches so the four cameras can cull scenery outside their frusta.
  const groups = new Map<string, { shape: T.BufferGeometry; items: Array<[T.Matrix4, string]> }>();
  const dummy = new T.Object3D();
  function part(
    x: number,
    y: number,
    s: number,
    w: number,
    h: number,
    d: number,
    color: string,
    angle = 0,
    shape: T.BufferGeometry = shapes.box,
  ) {
    dummy.position.set(x, y, -s);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(0, -angle, 0);
    dummy.updateMatrix();
    const key = shape.id + ':' + (d > 500 ? 'ground' : Math.floor(s / 80));
    if (!groups.has(key)) groups.set(key, { shape, items: [] });
    groups.get(key)!.items.push([dummy.matrix.clone(), color]);
  }
  part(0, -0.32, 530, 1300, 0.3, 1700, '#aac778',0,shapes.ground);
  const trees=new T.MeshBasicMaterial({map:loadMap(treeUrl),side:T.DoubleSide,alphaTest:.45,toneMapped:false});
  for(let i=0;i<(quality==='low'?750:1570);i++){
    const s=random()*1550-205,side=i%2?1:-1;
    const margin=side<0?Math.min(31,Math.max(0,(s-553)*.21)):0;
    const distance=10.6+random()**2*69;
    const x=side*(distance+margin);
    const conifer=i%3===0;
    const h=4+random()*9+(distance-10)*.12;
    const w=h*(conifer?.54:.98);
    const shape=conifer?shapes.pine:shapes.crown;
    const shade=['#a7b9bd','#bdd2d6','#95afba','#d8dcb5','#c0cbd5'][i%5];
    const a=random()*1.6-.8;
    part(x,h*.411-.2,s,w,h,1,shade,a,shape);
    if(distance<38&&quality!=='low')part(x,h*.411-.2,s,w,h,1,shade,a+Math.PI*.5,shape);
    if(!conifer && quality!=='low' && distance<(quality==='high'?23:16)){
      part(x,-.18,s,h,h,h,'#514235',a,shapes.wood);
      part(x,-.18,s,h,h,h,i%2?'#b3c0af':'#91a49b',a,shapes.foliage);
    }
    if(distance<20){
      part(x-side*1.4,.18,s+4,5,3.6,1,'#94aab0',a,shapes.crown);
      part(x-side*1.65,-.05,s+1,5,2.7,1,'#acb264',1.1,shapes.crown);
    }
  }
  const approach = graph.edges.get(graph.stage.startEdgeId)!;
  const merge = [...graph.merges.values()][0];
  const route = new Set<string>();
  for (let id = feeder; id && !route.has(id); id = graph.next.get(id)?.toLaneId) route.add(id);
  for (const edge of graph.stage.edges) {
    const start = edge === approach,
      link = edge.lanes.includes(merge?.feederLaneId);
    const half = edge.lanes.reduce((n, id) => n + graph.lanes.get(id)!.widthM, 0) / 2;
    const end = !graph.stage.edges.some((other) => other.fromNodeId === edge.toNodeId);
    const point = (s: number, offset: number) => {
      const {
        point: [x, z],
        vector: [dx, dz],
      } = section(edge, s, offset);
      if (link && s > edge.lengthM) {
        const d = s - edge.lengthM;
        return [x - 3.6 * Math.min(1, Math.max(0, (d - 24) / 20)), z + d];
      }
      const extra = s < 0 ? s : Math.max(0, s - edge.lengthM);
      return [x + dx * extra, z + dz * extra];
    };
    for (let s = start ? -240 : link ? -12 : 0; s < edge.lengthM + (end ? 340 : link ? 44 : 0); s += 4) {
      const [x, z] = point(s, 0),
        [u, v] = point(s + 4, 0);
      const angle = Math.atan2(u - x, v - z);
      const strip = (offset: number, width: number, y: number, h: number, color: string, length = 4.18) => {
        const [a, b] = point(s + 2, offset);
        part(a, y, b, width, h, length, color, angle);
      };
      part((x+u)/2,-.07,(z+v)/2,half*2+1.8,.14,4.75,'#ffffff',angle,shapes.road);
      for (const side of [-1, 1]) {
        const inner =
          !start &&
          !link &&
          edge.fromNodeId === approach.toNodeId &&
          side === (edge.points[0][0] < 0 ? 1 : -1);
        if (merge && edge.lanes.includes(merge.targetLaneId) && side > 0 && s < 44) continue;
        const join = merge && ((link && side < 0) || (graph.merges.has(edge.id) && side > 0));
        if (!join || s < edge.lengthM - 32) strip(side * half, 0.15, 0.016, 0.018, '#faf8e7');
        if ((inner && s < 44) || (join && s > edge.lengthM - 60)) continue;
        const offset = side * (half + 0.74);
        strip(offset, .12,.55,.32,'#828b92',4.3);
        for(const y of [.413,.672])strip(offset-side*.055,.105,y,.061,'#c2c9cb',4.3);
        strip(offset-side*.051,.037,.55,.029,'#596368',4.3);
        strip(offset,.15,.721,.028,'#e3e5df',4.3);
        strip(offset+side*.09,.17,.32,.76,'#585f67',.15);
        if(s%12===0){
          strip(offset,.085,.884,.4,'#e0e0dc',.085);
          strip(offset,.146,1.05,.143,'#212c37',.08);
          const [px,pz]=point(s+2,offset);
          part(px,1.05,pz-.047,.112,.11,.025,'#ffac17',angle);
        }
        if (s % 48 === 0 && !link && !inner && !join) {
          const [px,pz]=point(s+2,offset);
          part(px,4,pz,.19,8,.19,'#7b878c',0,shapes.pole);
          strip(offset,.24,.5,1,'#68757b',.24);
          strip(offset - side * 0.94, 2, 8, 0.12, '#526374', 0.14);
          strip(offset - side * 1.95, 0.62, 7.92, 0.18, '#2c4051', 0.38);
        }
      }
      for (const [i, id] of edge.lanes.entries()) {
        const offset = laneOffset(graph, id);
        if (i && s % 12 === 0) strip(offset - graph.lanes.get(id)!.widthM / 2, 0.16, 0.018, 0.02, '#fffbea');
        if (
          s % 12 === 0 &&
          goal &&
          (feeder ? route.has(id) : !link && graph.reachable.get(goal)?.has(id)) &&
          (!link || s < edge.lengthM - 30)
        ) {
          strip(offset, 0.18, 0.04, 0.02, '#ffba30', 3);
        }
      }
    }
  }
  const half = approach.lanes.length * 1.8;
  for (const s of [22, 111, approach.lengthM - 200, approach.lengthM - 34]) {
    for(let x=-half-.8;x<half;x+=1.3){
      const beam=new T.Mesh(new T.BoxGeometry(.078,1.87,.09),new T.MeshStandardMaterial({color:'#818b90',metalness:.42}));
      beam.rotation.z=Math.sign(Math.cos((x+half+.8)*Math.PI/1.3))*.766;
      beam.position.set(x+.65,6.77,-s-.09);beam.castShadow=true;scene.add(beam);
    }
    for(const side of [-1,1]){
      part(side*(half+.96),.47,s,.63,.94,.63,'#92908c');
      part(side*(half+.96),1.01,s,.48,.13,.49,'#51565a');
    }
    for (const side of [-1, 1]) part(side * (half + 0.96), 3.8, s, 0.26, 7.6, 0.26, '#8598a6');
    for (const y of [6.1, 7.45]) part(0, y, s, 2 * half + 2.3, 0.2, 0.25, '#93a6b3');
    for (const id of graph.stage.goalEdgeIds) {
      const lanes = qualifyingLanes(graph, approach.id, id);
      const x = lanes.reduce((n, l) => n + laneOffset(graph, l), 0) / lanes.length;
      const w = lanes.length === 1 ? 4 : 5.65;
      const map = texture(768, 384, (c) => {
        c.fillStyle = '#00553e';
        c.fillRect(0, 0, 768, 384);
        c.strokeStyle = 'white';
        c.lineWidth = 6;
        c.strokeRect(13, 13, 742, 358);
        c.fillStyle = 'white';
        c.textAlign = 'center';
        c.font = 'bold 88px sans-serif';
        c.fillText(graph.edges.get(id)!.destination.value!.replace(' / ', '  '), 384, 117, 700);
        c.font='bold 39px sans-serif';
        c.fillText((x<0?'EXIT':'THRU')+'   '+Math.round(approach.lengthM-s)+' m',384,181);
        c.font = 'bold 131px sans-serif';
        c.fillText(lanes.map(() => (x < 0 ? '↖' : '↑')).join('   '), 384, 325);
      });
      const board = new T.Mesh(new T.PlaneGeometry(w, 2.48), new T.MeshBasicMaterial({ map,toneMapped:false }));
      board.position.set(x, 6.72, -s + 0.16);
      board.castShadow=true;scene.add(board);
    }
  }
  const surface=roadMaterial(quality),ground=groundMaterial();

  const material=new T.MeshStandardMaterial({roughness:.63,metalness:.15});
  for (const { shape, items } of groups.values()) {
    const batch = new T.InstancedMesh(shape,shape===shapes.foliage?trees:shape===shapes.road?surface:shape===shapes.ground?ground:shape===shapes.crown||shape===shapes.pine?trees:material,items.length);
    batch.receiveShadow=true;batch.castShadow=shape!==shapes.wood&&shape!==shapes.foliage&&shape!==shapes.road&&shape!==shapes.ground;
    items.forEach(([matrix, color], i) => {
      batch.setMatrixAt(i, matrix);
      batch.setColorAt(i, new T.Color(color));
    });
    scene.add(batch);
  }
  return hills;
}
