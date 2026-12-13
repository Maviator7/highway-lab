/// <reference types="@webgpu/types" />
import * as T from 'three';

// Single-bounce directional visibility from the paint probe. Each car uses
// two ellipsoids (body and glazing). WebGL samples only completed frames.
const compute = `
struct Car { pos: vec4f, paint: vec4f }
@group(0) @binding(0) var<storage,read> cars: array<Car,16>;
@group(0) @binding(1) var<storage,read_write> pixels: array<u32>;
fn hit(d:vec3f,center:vec3f,radius:vec3f)->f32{
 let v=d/radius; let q=center/radius;
 let a=dot(v,v); let b=dot(v,q); let disc=b*b-a*(dot(q,q)-1.);
 if(disc<=0. || b<0.){return 100.;}
 return (b-sqrt(disc))/a;
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 let uv=(vec2f(id.xy)+.5)/vec2f(256.,128.);
 let yaw=(uv.x-.5)*6.2831853; let lat=(uv.y-.5)*3.1415926;
 let dir=vec3f(sin(yaw)*cos(lat),sin(lat),cos(yaw)*cos(lat));
 var color=vec4f(0.);var nearest=55.;
 for(var i=0u;i<16u;i++){
   let car=cars[i];if(car.paint.w==0.){break;}
   let c=cos(car.pos.w);let s=sin(car.pos.w);
   let rot=mat3x3f(vec3f(c,0.,s),vec3f(0.,1.,0.),vec3f(-s,0.,c));
   let p=rot*car.pos.xyz;let ray=rot*dir;
   let body=hit(ray,p,vec3f(1.,.57,2.36));
   let glass=hit(ray,p+vec3f(0.,.56,.08),vec3f(.84,.37,1.36));
   let t=min(body,glass);
   if(t<nearest && t>0.){
     nearest=t;
     color=vec4f(select(car.paint.rgb,vec3f(.12,.19,.28),glass<body),1.-smoothstep(25.,55.,t));
   }
 }
 pixels[id.y*256u+id.x]=pack4x8unorm(color);
}`;

export function rayReflections(canvas:HTMLCanvasElement, ego:T.Mesh<T.BufferGeometry,T.Material[]>) {
 const bytes=new Uint8Array(256*128*4);
 const map=new T.DataTexture(bytes,256,128);
 map.magFilter=map.minFilter=T.LinearFilter;map.wrapS=T.RepeatWrapping;map.needsUpdate=true;
 // Isolate glass from the material shared by the rest of the fleet.
 ego.material[1]=ego.material[1].clone();
 for(const m of ego.material.slice(0,2)){
   const strength=m===ego.material[0]?'.29':'.68';
   m.customProgramCacheKey=()=> 'traffic-rays'+strength;
   m.onBeforeCompile=s=>{
     s.uniforms.trafficMap={value:map};
     s.fragmentShader='uniform sampler2D trafficMap;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
       vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
       vec4 car=texture2D(trafficMap,vec2(atan(ray.x,ray.z)*.15915494,asin(clamp(ray.y,-1.,1.))*.31830989)+.5);
       outgoingLight=mix(outgoingLight,car.rgb,car.a*${strength});
       #include <opaque_fragment>`);
   };
 }
 let stopped=false, busy=false, device:GPUDevice|undefined, frames=0;
 let submit: (()=>Promise<void>)|undefined;
 const cars=new Float32Array(16*8);
 function disable(){
   submit=undefined;device?.destroy();device=undefined;
   if(stopped)return;
   bytes.fill(0);map.needsUpdate=true;canvas.dataset.reflections='webgl2';
 }
 async function init(){
   const adapter=await navigator.gpu?.requestAdapter();
   if(!adapter || stopped)return;
   const d=await adapter.requestDevice();
   if(stopped){d.destroy();return}
   device=d;
   d.lost.then(()=>{if(device===d)disable()});
   d.onuncapturederror=disable;
   const pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module:d.createShaderModule({code:compute}),entryPoint:'main'}});
   if(stopped||device!==d)return;
   const input=d.createBuffer({size:cars.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
   const out=d.createBuffer({size:bytes.length,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
   const read=d.createBuffer({size:bytes.length,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
   const group=d.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[input,out].map((buffer,binding)=>({binding,resource:{buffer}}))});
   submit=async()=>{
     d.queue.writeBuffer(input,0,cars);
     const cmd=d.createCommandEncoder(),pass=cmd.beginComputePass();
     pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(32,16);pass.end();
     cmd.copyBufferToBuffer(out,0,read,0,bytes.length);d.queue.submit([cmd.finish()]);
     await read.mapAsync(GPUMapMode.READ);
     if(stopped||device!==d)return;
     bytes.set(new Uint8Array(read.getMappedRange()));read.unmap();map.needsUpdate=true;
     canvas.dataset.reflections='webgpu';canvas.dataset.rayFrames=String(++frames);
   };
 }
 canvas.dataset.reflections='webgl2';
 void init().catch(disable);
 let last=-1;
 return {
   update(vehicles:T.Mesh[],tick:number){
     if(!submit||busy||tick===last)return;
     last=tick;cars.fill(0);let n=0;
     for(const car of vehicles){
       if(!car?.visible||car.position.distanceToSquared(ego.position)>3025||!Array.isArray(car.material))continue;
       const col=(car.material[0] as T.MeshStandardMaterial).color;
       cars.set([car.position.x-ego.position.x,-.42,car.position.z-ego.position.z,car.rotation.y,col.r,col.g,col.b,1],n);
       n+=8;if(n===cars.length)break;
     }
     busy=true;void submit().catch(disable).finally(()=>{busy=false});
   },
   dispose(){stopped=true;disable();map.dispose()}
 };
}
