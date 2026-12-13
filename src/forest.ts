import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {Quality} from './surface';

// Side slopes stay in world space. Leave a wide valley for the junction.
export function valley(scene:T.Scene,quality:Quality){
 if(quality==='low')return;
 const rock=new T.MeshStandardMaterial({roughness:1,vertexColors:true,side:T.DoubleSide});
 for(const side of [-1,1]){
   const mesh=new T.PlaneGeometry(170,1700,26,180);
   const a=mesh.attributes.position,colors=[];
   for(let i=0;i<a.count;i++){
     const u=a.getX(i)+85,s=520+a.getY(i),t=s*.031+side;
     const setback=side<0?Math.min(34,Math.max(0,(s-530)*.19)):0;
     const x=side*(38+u+setback+Math.sin(t*.61)*7);
     const peak=38+14*Math.sin(t*.47)+10*Math.cos(t+u*.04)+4*Math.sin(t*3.7-u*.09)+2*Math.cos(u*1.3+t*4.4);
     const h=-2+peak*T.MathUtils.smoothstep(u,0,98)+Math.sin(u*.9+s)*1.2;
     a.setXYZ(i,x,h,-s);
     const color=new T.Color('#345638').lerp(new T.Color('#698357'),.48+.31*Math.cos(t*2+u)+.16*Math.sin(i*73));
     colors.push(color.r,color.g,color.b);
   }
   mesh.setAttribute('color',new T.Float32BufferAttribute(colors,3));mesh.computeVertexNormals();
   const hill=new T.Mesh(mesh,rock);hill.receiveShadow=true;scene.add(hill);
 }
}

// Shared branch skeleton and irregular foliage volumes behind the fine leaf cards.
export function treeShapes(){
 const wood:T.BufferGeometry[]=[],leaves:T.BufferGeometry[]=[];
 for(let i=0;i<7;i++){
   const a=i*2.4,r=.195*(1-i*.066),y=.46+i*.055;
   const start=new T.Vector3(0,i?y-.24:0,0),end=new T.Vector3(i?r*Math.sin(a):0,i?y:.8,i?r*Math.cos(a):0);
   const d=end.clone().sub(start);
   const branch=new T.CylinderGeometry(.003,i?.008:.017,d.length(),4).toNonIndexed();
   branch.applyQuaternion(new T.Quaternion().setFromUnitVectors(T.Object3D.DEFAULT_UP,d.normalize()));
   branch.translate(...start.lerp(end,.5).toArray());wood.push(branch);
   const g=new T.PlaneGeometry(.395,.364,3,3),p=g.attributes.position,uv=g.attributes.uv;
   for(let j=0;j<p.count;j++){
     p.setZ(j,Math.cos(p.getX(j)*10)*.06+Math.cos(p.getY(j)*10)*.04);
     uv.setXY(j,uv.getX(j)*.60,.245+uv.getY(j)*.755);
   }
   g.rotateY(a);g.translate(...end.toArray());leaves.push(g);
 }
 return {wood:mergeGeometries(wood),foliage:mergeGeometries(leaves)};
}
