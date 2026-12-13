import * as T from 'three';
import file from './assets/fastback.bin?inline';
import {unpack,type Quality} from './surface';

export function fastbacks(colors:string[],quality:Quality){
 const buffer=unpack(file).buffer;
 const geometry=new T.BufferGeometry();
 const positions:number[]=[],normals:number[]=[],indices:number[]=[];
 let p=0;
 while(p<buffer.byteLength){
  const [n,count]=new Uint32Array(buffer,p,2);p+=8;
  const interleaved=new Float32Array(buffer,p,n*6);p+=n*24;
  const base=positions.length/3;
  for(let i=0;i<n*6;i+=6){
   positions.push(interleaved[i],interleaved[i+1],interleaved[i+2]);
   normals.push(interleaved[i+3],interleaved[i+4],interleaved[i+5]);
  }
  geometry.addGroup(indices.length,count,geometry.groups.length);
  for(const index of new Uint32Array(buffer,p,count))indices.push(base+index);
  p+=count*4;
 }
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
 geometry.setIndex(indices);
 const pbr=(color:string,metalness:number,roughness:number,emissive='#000000')=>new T.MeshStandardMaterial({color,metalness,roughness,emissive});
 const parts=[pbr('#43597b',.79,.078),pbr('#11151a',.06,.68),pbr('#abb7c0',.88,.22),pbr('#f02812',.32,.22,'#e60006'),pbr('#d8dddf',.1,.33),pbr('#181b20',.27,.32)];
 return colors.map(color=>{
   const paint=quality==='high'?new T.MeshPhysicalMaterial({color,metalness:.42,roughness:.235,clearcoat:1,clearcoatRoughness:.115}):pbr(color,.42,.28);
   const car=new T.Mesh(geometry,[paint,...parts]);
   car.castShadow=car.receiveShadow=true;
   return car;
 });
}
