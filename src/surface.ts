import * as T from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import skyData from './assets/sky.hdr?inline';
import aggregate from './assets/road.jpg?inline';
import relief from './assets/normal.jpg?inline';
import roughness from './assets/rough.jpg?inline';
import earth from './assets/ground.jpg?inline';
export type Quality='low'|'medium'|'high';
export function unpack(source:string) {
 const raw=atob(source.slice(source.indexOf(',')+1));
 const bytes=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 return bytes;
}
let sky:T.DataTexture|undefined;
const images=new Map<string,T.Texture>();
export function loadMap(url:string,srgb=true) {
 if(!images.has(url)){
   const tex=new T.TextureLoader().load(url);
   if(srgb)tex.colorSpace=T.SRGBColorSpace;
   tex.wrapS=tex.wrapT=T.RepeatWrapping;
   images.set(url,tex);
 }
 return images.get(url)!;
}
export function lighting(scene:T.Scene,renderer:T.WebGLRenderer,quality:Quality){
 if(!sky){
   const hdr=new HDRLoader().parse(unpack(skyData).buffer);
   sky=new T.DataTexture(hdr.data,hdr.width,hdr.height,T.RGBAFormat,T.HalfFloatType);
   sky.flipY=true;sky.colorSpace=T.LinearSRGBColorSpace;
   sky.mapping=T.EquirectangularReflectionMapping;
   sky.magFilter=sky.minFilter=T.LinearFilter;sky.needsUpdate=true;
 }
 scene.environment=scene.background=sky;
 scene.backgroundIntensity=1.13;scene.backgroundRotation.x=-.155;
 scene.environmentIntensity=.49;
 scene.environmentRotation.y=scene.backgroundRotation.y=3.4;
 scene.fog=new T.FogExp2('#b9cddc',.0053);
 renderer.toneMapping=T.ACESFilmicToneMapping;
 renderer.toneMappingExposure=1;
 renderer.shadowMap.enabled=quality!=='low';
 renderer.shadowMap.type=T.PCFShadowMap;
 renderer.shadowMap.autoUpdate=false;
 const sun=new T.DirectionalLight(0xfff0d8,2.7);
 scene.add(sun,sun.target,new T.HemisphereLight(0xe6f5ff,0x927859,.45));
 sun.castShadow=true;
 const size=quality==='high'?2048:1024;
 sun.shadow.mapSize.set(size,size);
 Object.assign(sun.shadow.camera,{left:-40,right:40,bottom:-40,top:40,near:1,far:185});
 sun.shadow.camera.updateProjectionMatrix();
 sun.shadow.bias=-.00035;sun.shadow.normalBias=.07;
 sun.shadow.radius=1.8;
 let previous=-1;
 return {sun,track(x:number,z:number,tick:number){
   if(tick===previous && tick>0)return;
   previous=tick;
   const step=80/size;
   const center=Math.round((z+20)/step)*step;
   sun.position.set(x-69,53,-center-22);sun.target.position.set(x,0,-center);
   renderer.shadowMap.needsUpdate=true;
 }};
}
export function roadMaterial(q:Quality){
 const map=loadMap(aggregate);
 map.anisotropy=q==='high'?8:q==='medium'?4:2;
 const material=new T.MeshStandardMaterial({map,roughness:.96,metalness:.015});
 if(q!=='low'){
   material.normalMap=loadMap(relief,false);material.normalScale.set(.46,.46);
   material.roughnessMap=loadMap(roughness,false);
 }
 // Surface coordinates stay continuous across adjacent instanced road sections.
 material.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
  #include <uv_vertex>
  vec2 surface=(instanceMatrix*vec4(position,1.)).xz;
  vMapUv=surface/6.4;
  #ifdef USE_NORMALMAP
    vNormalMapUv=vMapUv;
    vRoughnessMapUv=vMapUv;
  #endif
  `);
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    vec2 p=vMapUv*6.4;
    float noise=texture2D(map,vMapUv*.173).g;
    float grain=texture2D(map,vMapUv*4.91).r;
    vec2 repairUV=mod(p+vec2(1.72,6.1),vec2(9.8,37.2));
    vec2 edge=abs(repairUV-vec2(2.5,3.)) - vec2(1.14,2.52);
    float seam=max(edge.x,edge.y)+.08*(noise-.16);
    float repair=1.-smoothstep(-.02,.02,seam);
    float joint=abs(fract((p.x+.024*noise)/3.6)-.5)*3.6;
    float tracks=smoothstep(.19,.54,abs(joint-.98));
    diffuseColor.rgb*=vec3(.58,.64,.74)*(.72+.72*noise+1.45*grain)*mix(.81,1.,tracks);
    diffuseColor.rgb*=mix(.65,1.,smoothstep(.006,.04,joint));
    diffuseColor.rgb*=1.-.23*repair-.34*(1.-smoothstep(.01,.042,abs(seam)));
  `);
 };
 return material;
}
export function groundMaterial(){
 const mat=new T.MeshStandardMaterial({map:loadMap(earth),roughness:1});
 mat.onBeforeCompile=s=>{s.vertexShader=s.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvMapUv=(instanceMatrix*vec4(position,1.)).xz/8.;')};
 return mat;
}

export function assetsReady(){return [...images.values()].every(t=>t.image?.complete)}

export function releaseMaps(){
 sky?.dispose();
 for(const map of images.values()) map.dispose();
}
