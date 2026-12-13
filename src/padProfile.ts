import {useSyncExternalStore} from 'react';

export type Raw=Pick<Gamepad,'axes'|'buttons'>;
export const layouts={
  Xbox:'A B X Y LB RB LT RT View ☰ LS RS ↑ ↓ ◀ ▶',
  PlayStation:'× ○ □ △ L1 R1 L2 R2 Share Options L3 R3 ↑ ↓ ◀ ▶',
  Nintendo:'B A Y X L R ZL ZR − + LS RS ↑ ↓ ◀ ▶',
  汎用:'1 2 3 4 5 6 7 8 9 10 11 12 ↑ ↓ ◀ ▶',
};
export function detect(id:string){
  if(/dualsense|054c.*(0ce6|0df2)/i.test(id))return 'DualSense';
  if(/dualshock|054c.*(05c4|09cc)/i.test(id))return 'DualShock 4';
  if(/054c|playstation|sony/i.test(id))return 'PlayStation';
  if(/057e|switch|nintendo|joy-con|pro controller/i.test(id))return 'Nintendo';
  if(/xbox|045e|xinput|20d6.*2005/i.test(id))return 'Xbox';
  return '汎用';
}
export function defaults(){
  return {layout:'自動' as keyof typeof layouts|'自動',map:Array.from({length:16},(_,i)=>i),
    center:[0,0,0,0],zone:.2,rest:[0,0],peak:[1,1]};
}
export type Profile=ReturnType<typeof defaults>;
export function names(model:string,p:Profile){
  const family=p.layout!=='自動'?p.layout:model.startsWith('Dual')?'PlayStation':model.startsWith('PowerA')?'Xbox':model;
  const labels=(layouts[family as keyof typeof layouts]??layouts.汎用).split(' ');
  if(model==='DualSense'&&family==='PlayStation')labels[8]='Create';
  return labels;
}
export function assign(p:Profile,action:number,physical:number){
  const map=p.map.slice(),other=map.indexOf(physical);
  if(other>=0)map[other]=map[action];
  map[action]=physical;
  return {...p,map};
}
function valid(p:Profile){
  const range=(a:number[],n:number,min:number,max:number)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isFinite(x)&&x>=min&&x<=max);
  return (p.layout==='自動'||Object.hasOwn(layouts,p.layout))&&range(p.map,16,0,15)&&p.map.every(Number.isInteger)&&new Set(p.map).size===16
    &&range(p.center,4,-.35,.35)&&range(p.rest,2,0,.3)&&range(p.peak,2,.5,1)&&range([p.zone],1,.05,.45);
}
export function normalized(raw:Raw,p:Profile){
  const axes=p.center.map((c,i)=>{
    const d=(raw.axes[i]??0)-c;
    return Math.max(-1,Math.min(1,d/(1-Math.sign(d)*c)));
  });
  const buttons=p.map.map(i=>{
    const b=raw.buttons[i];
    if(!b||i<6||i>7)return b;
    const j=i-6,value=Math.max(0,Math.min(1,(b.value-p.rest[j])/(p.peak[j]-p.rest[j])));
    return {value,pressed:value>.5,touched:b.touched};
  });
  return {axes,buttons};
}

const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}};
let device={id:'',model:'汎用',profile:defaults()};
export let sample:Raw|undefined;
const key=(id:string)=>'highway.pad.v1.'+id;
export function track(id:string,raw?:Raw){
  sample=raw;
  if(device.id!==id){
    let profile=defaults();
    try{
      const saved=JSON.parse(localStorage.getItem(key(id))||'null');
      if(saved&&valid(saved))profile=saved;
    }catch{ /* Storage can be unavailable in private sessions. */ }
    device={id,model:id==='usb:20d6:2005'?'PowerA Xbox':detect(id),profile};
    listeners.forEach(fn=>fn());
  }
  return device.profile;
}
export function saveProfile(id:string,profile:Profile){
  if(device.id!==id||!valid(profile))throw Error('設定値を確認してください');
  localStorage.setItem(key(id),JSON.stringify(profile));
  device={...device,profile};
  listeners.forEach(fn=>fn());
}
export function usePadProfile(){
  const d=useSyncExternalStore(subscribe,()=>device);
  const labels=names(d.model,d.profile);
  return {...d,keycap:(i:number)=>labels[d.profile.map[i]]};
}
