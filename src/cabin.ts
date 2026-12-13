import * as T from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Dashboard in a dedicated driver camera pass. Units relative to windshield height.
export function cabin(){
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,0,.1,8);
 camera.position.z=4;
 const key=new T.DirectionalLight(0xfff4df,2.7);
 key.position.set(-2,3,1);
 scene.add(key,new T.HemisphereLight(0xe4f3ff,0x4c535b,1.6));
 const grain=new Uint8Array(128*128);
 for(let i=0;i<grain.length;i++)grain[i]=(Math.sin(i*653.78)*43537.73%1+1)*127;
 const bump=new T.DataTexture(grain,128,128,T.RedFormat);
 bump.wrapS=bump.wrapT=T.RepeatWrapping;bump.repeat.set(9,3);bump.needsUpdate=true;
 const leather=new T.MeshStandardMaterial({color:'#26313b',roughness:.69,bumpMap:bump,bumpScale:.00015});
 const rubber=new T.MeshStandardMaterial({color:'#121921',roughness:.62,bumpMap:bump,bumpScale:.00014});
 const alloy=new T.MeshStandardMaterial({color:'#acbac1',metalness:.36,roughness:.31});
 const black=new T.MeshBasicMaterial({color:'#080f17'});
 const amber=new T.MeshBasicMaterial({color:'#ffbb4a'});
 function add(parent:T.Object3D,g:T.BufferGeometry,m:T.Material,x:number,y:number,z:number){
   const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
 }
 const box=(w:number,h:number,d:number,r=.006)=>new RoundedBoxGeometry(w,h,d,2,r);
 add(scene,box(4,.265,.35,.05),leather,0,.045,0).rotation.x=.2;
 add(scene,box(4,.012,.02),alloy,0,.078,.184);
 add(scene,box(4,.003,.02),amber,0,.067,.184);
 for(const side of [-1,1]){
   add(scene,box(.39,.072,.055,.018),alloy,side*.57,.102,.19);
   add(scene,box(.379,.063,.06,.015),black,side*.57,.102,.193);
   for(let j=0;j<5;j++)add(scene,box(.363,.005,.013),leather,side*.57,.082+j*.01,.224);
   add(scene,box(.049,.013,.016),alloy,side*.57,.102,.23);
 }
 add(scene,box(.795,.32,.22,.105),rubber,0,.049,.226);
 add(scene,box(.735,.27,.095,.07),alloy,0,.046,.309);
 add(scene,box(.726,.263,.093,.07),black,0,.045,.319);
 const wheel=new T.Group();scene.add(wheel);wheel.position.set(0,-.16,.48);
 add(wheel,new T.TorusGeometry(.38,.030,18,112),rubber,0,0,0);
 add(wheel,new T.TorusGeometry(.357,.002,6,112),alloy,0,0,.02);
 add(wheel,new T.TorusGeometry(.38,.031,18,8,.068),amber,0,0,0).rotation.z=Math.PI/2-.034;
 for(const side of [-1,1])add(wheel,box(.29,.065,.034,.016),leather,side*.228,.099,0).rotation.z=side*.29;
 add(wheel,box(.32,.24,.088,.06),rubber,0,-.006,.018);
 const items=new Set<T.Material>();
 return {
   render(renderer:T.WebGLRenderer,aspect:number,turn:number){
     const scale=Math.min(1,aspect/1.27);
     camera.left=-aspect/(2*scale);camera.right=-camera.left;camera.top=1/scale;camera.updateProjectionMatrix();
     wheel.rotation.z=-turn;
     renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,camera);renderer.autoClear=true;
   },
   dispose(){
     scene.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();items.add(o.material)}});
     items.forEach(m=>m.dispose());bump.dispose();
   }
 };
}
