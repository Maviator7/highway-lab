import {useSyncExternalStore} from 'react';

type Port={direction:string;type:string;endpointNumber:number;packetSize:number};
type Alt={alternateSetting:number;interfaceClass:number;interfaceSubclass:number;interfaceProtocol:number;endpoints:Port[]};
type Device={
 vendorId:number;productId:number;opened:boolean;
 configuration?:{interfaces:{interfaceNumber:number;alternates:Alt[];alternate:Alt}[]};
 configurations:{configurationValue:number}[];
 open():Promise<void>; close():Promise<void>; selectConfiguration(n:number):Promise<void>;
 claimInterface(n:number):Promise<void>;selectAlternateInterface(n:number,v:number):Promise<void>;
 transferIn(n:number,len:number):Promise<{status:string;data?:DataView}>;
 transferOut(n:number,data:Uint8Array):Promise<{status:string;bytesWritten:number}>;
};
type USB={requestDevice(o:{filters:{vendorId:number;productId:number}[]}):Promise<Device>;
 addEventListener(name:string,cb:(e:{device:Device})=>void):void};
const usb=typeof navigator==='undefined'?undefined:(navigator as Navigator & {usb?:USB}).usb;
// Only register devices verified to share this GIP layout and initialization.
export const supportedDevices=[{vendorId:0x20d6,productId:0x2005}];
const listeners=new Set<()=>void>();
type Phase='off'|'opening'|'waiting'|'ready'|'error'|'closing';
let snapshot:{phase:Phase;message:string}={phase:'off',message:''};
function show(phase:Phase,message:string){
 snapshot={phase,message};listeners.forEach(fn=>fn());
}
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function usePowerA(){return useSyncExternalStore(subscribe,()=>snapshot)}
export const hasUSB=!!usb;

// GIP button bit positions in standard browser order. Trigger values are separate.
const bits=[4,5,6,7,12,13,-1,-1,3,2,14,15,8,9,10,11];
export function decodePowerA(v:DataView){
 if(v.byteLength<18||v.getUint8(0)!==32||(v.getUint8(1)&15)!==0||v.getUint8(3)<14)return;
 const mask=v.getUint16(4,true);
 const buttons=bits.map((bit,i)=>{
   const value=bit<0?Math.min(1,v.getUint16(i===6?6:8,true)/1023):Number(!!(mask&(1<<bit)));
   return {value,pressed:value>.5,touched:value>0};
 });
 const axes=[10,12,14,16].map((off,i)=>v.getInt16(off,true)/32768*(i%2?-1:1));
 return {buttons,axes};
}
type Data=NonNullable<ReturnType<typeof decodePowerA>>;
type Session={device:Device;input:number;out:number;size:number;seq:number;timer?:number;sample?:Data;busy:boolean;retries:number};
let session:Session|undefined;
export function usbPad(){return session?.sample}
async function close(s:Session,message=''){
 if(session!==s)return;
 session=undefined;clearTimeout(s.timer);show('closing','切断中…');
 try{if(s.device.opened)await s.device.close()}catch{/* unplugged */}
 show(message?'error':'off',message);
}
const lost='PowerAとの通信が切れました。USBを挿し直して再接続してください。';
async function send(s:Session,bytes:number[]){
 if(session!==s)return;
 const r=await s.device.transferOut(s.out,new Uint8Array(bytes));
 if(r.status!=='ok'||r.bytesWritten!==bytes.length)throw Error('USB OUT');
}
async function initialize(s:Session){
 if(s.busy||s!==session)return;
 s.busy=true;
 try{
  for(const [cmd,...body] of [[5,0],[10,0,1,20],[6,1,0]]){
    if(s!==session)return;
    await send(s,[cmd,32,s.seq++&255,body.length,...body]);
    await new Promise(resolve=>setTimeout(resolve,20));
  }
 }finally{s.busy=false}
}
async function receive(s:Session){
 try{
  while(session===s){
   const r=await s.device.transferIn(s.input,s.size);
   if(s!==session)return;
   if(r.status!=='ok')throw Error('USB IN');
   const v=r.data;if(!v||v.byteLength<4)continue;
   const data=decodePowerA(v);
   if(data){
     s.sample=data;
     if(snapshot.phase!=='ready'){clearTimeout(s.timer);show('ready','PowerA 接続中')}
   }else if(v.getUint8(0)===7&&v.getUint8(1)===48){
     await send(s,[1,32,v.getUint8(2),9,0,7,32,2,0,0,0,0,0]);
   }else if(v.getUint8(0)===2&&!s.sample&&!s.busy&&s.retries++<2)await initialize(s);
  }
 }catch{await close(s,lost)}
}
export async function togglePowerA(){
 if(!usb||snapshot.phase==='opening'||snapshot.phase==='closing')return;
 if(session)return close(session);
 show('opening','機器を選択してください');
 let device:Device;
 try{device=await usb.requestDevice({filters:supportedDevices})}
 catch(e){show('error',e instanceof Error&&e.name==='NotFoundError'?'接続をキャンセルしました。':'ChromeでUSBの使用を許可してください。');return}
 if(!supportedDevices.some(d=>d.vendorId===device.vendorId&&d.productId===device.productId)){show('error','対象外の機器です。');return}
 const s:Session={device,input:0,out:0,size:0,seq:1,busy:false,retries:0};
 session=s;
 let message='テスト画面で「切断」し、Steamを終了してから再接続してください。';
 try{
  await device.open();
  if(session!==s){await device.close();return}
  if(!device.configuration)await device.selectConfiguration(device.configurations[0].configurationValue);
  const intf=device.configuration?.interfaces.find(i=>i.interfaceNumber===0);
  const alt=intf?.alternates.find(a=>a.interfaceClass===255&&a.interfaceSubclass===71&&a.interfaceProtocol===208);
  const endpoint=(dir:string)=>alt?.endpoints.find(e=>e.direction===dir&&['interrupt','bulk'].includes(e.type));
  const input=endpoint('in'),out=endpoint('out');
  if(!intf||!alt||!input||!out){await close(s,'PowerAの入力ポートが見つかりません。');return}
  s.input=input.endpointNumber;s.out=out.endpointNumber;s.size=input.packetSize;
  await device.claimInterface(0);
  if(alt.alternateSetting!==intf.alternate.alternateSetting)await device.selectAlternateInterface(0,alt.alternateSetting);
  if(session!==s)return;
  message=lost;show('waiting','入力待ち · Aを押して離してください');
  void receive(s);
  await initialize(s);
  if(session!==s||s.sample)return;
  s.timer=window.setTimeout(async()=>{
    if(session!==s||s.sample)return;
    try{await initialize(s)}catch{await close(s,lost)}
    if(session===s&&!s.sample)s.timer=window.setTimeout(()=>{if(!s.sample)void close(s,'入力未受信です。USBを挿し直し、もう一度接続してください。')},8000);
  },4000);
 }catch{await close(s,message)}
}
if(usb){
 usb.addEventListener('disconnect',e=>{if(session?.device===e.device)void close(session,lost)});
 window.addEventListener('pagehide',()=>{if(session)void close(session)});
}
