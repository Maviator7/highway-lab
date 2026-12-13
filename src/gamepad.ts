import {track, normalized} from './padProfile';
import {usbPad} from './powera';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {Direction} from './sim';

type Axis = Direction | 0;
type Controls = {
  changeLane: (dir: Direction) => void;
  pedal: (value: number, steer:number, look:number, signal:Axis) => void;
  pauseFor: (reason: string) => void;
  resume: () => void;
  reset: () => void;
};
export type PadStatus='waiting'|'connected'|'unsupported'|'unavailable'|'lost';

function axis(value: number, last: Axis,zone:number): Axis {
  if (Math.abs(value)<Math.max(.32,zone)) return 0;
  if (last) return last;
  return Math.abs(value)>=.65 ? value<0 ? -1 : 1 : 0;
}
function trigger(raw: number) {
  return Math.min(1,Math.max(0,(raw-.06)/.94));
}

// Snapshot the values: some browsers reuse the same Gamepad object each frame.
export function padReader(){
  let x:Axis=0,y:Axis=0, lastX:Axis=0, lastY:Axis=0, previous=0, armed=false;
  return (pad:Pick<Gamepad,'axes'|'buttons'>,driving=false,zone=.2)=>{
    const value=(i:number)=>pad.buttons[i]?.value||0;
    const on=(i:number)=>pad.buttons[i]?.pressed || value(i)>.5;
    x=axis(pad.axes[0]||0,x,zone);
    y=axis(pad.axes[1]||0,y,zone);
    const left=on(14)||x===-1||(!driving&&on(4)),right=on(15)||x===1||(!driving&&on(5));
    const horizontal=left===right?0:left?-1:1;
    const vertical=on(12)?-1:on(13)?1:y;
    let buttons=0;
    for(const i of [0,1,2,3,4,5,9])if(on(i)) buttons|=1<<i;
    const brake=trigger(value(6)), gas=trigger(value(7));
    if(!armed && !buttons && !left && !right && !vertical && !gas && !brake)armed=true;
    const pressed=(i:number)=>armed && !!((buttons & ~previous) & (1<<i));
    const move:Axis=armed && !lastX ? horizontal:0;
    const row:Axis=armed && !lastY ? vertical:0;
    const smooth=(v:number)=>armed?Math.sign(v)*Math.max(0,Math.abs(v)-zone)/(1-zone):0;
    const signal:Axis=pressed(4)?-1:pressed(5)?1:0;
    const result={move,row,signal,steer:smooth(pad.axes[0]||0),look:smooth(pad.axes[2]||0),throttle:armed?brake?-brake:gas:0,
      a:pressed(0),b:pressed(1),x:pressed(2),y:pressed(3),menu:pressed(9)};
    lastX=horizontal;lastY=vertical;previous=buttons;
    return result;
  };
}

type Input=ReturnType<ReturnType<typeof padReader>>;
function click(selector:string){
  document.querySelector<HTMLElement>(selector)?.click();
}

function settings(input:Input) {
  const form=document.querySelector<HTMLFormElement>('.settings form');
  if(!form)return;
  if(input.menu){click('.start-button');return}
  if(input.x)click('.overview .camera');
  const rows=[...form.querySelectorAll<HTMLElement>('input:checked,.switch,.seed-line input,.start-button:not(:disabled)')];
  const current=rows.findIndex(el=>el===document.activeElement);
  if(input.row){
    const i=current<0?(input.row>0?0:rows.length-1):(current+input.row+rows.length)%rows.length;
    rows[i]?.focus();
    return;
  }
  const focus=rows[current];
  if(input.a && !focus){click('.start-button');return}
  if(!focus && input.move)rows[0]?.focus();
  const el=focus??rows[0];
  if(!el)return;
  if(input.move && el.matches('[type=radio]')){
    const options=[...el.closest('fieldset')!.querySelectorAll<HTMLInputElement>('input:not(:disabled)')];
    const i=options.findIndex(o=>o===el);
    const target=options[(i+input.move+options.length)%options.length];
    target.focus();target.click();
  }else if(input.move && el.matches('.seed-line input')){
    el.dispatchEvent(new KeyboardEvent('keydown',{key:input.move>0?'ArrowRight':'ArrowLeft',bubbles:true,altKey:true}));
  }else if(input.move && el.matches('.switch')){
    if((el.getAttribute('aria-checked')==='true')!==(input.move>0))el.click();
  }else if(input.a){
    if(el.matches('.switch,.start-button'))el.click();
    else rows[(current+1)%rows.length]?.focus();
  }
}

function review(input:Input){
  if(input.b){click('.result-actions .secondary');return}
  if(input.a||input.menu){click('.result-actions .primary');return}
  if(input.x)click('.score-details summary');
  if(input.row)click(input.row>0?'.steps button:last-child':'.steps button:first-child');
  if(input.move){
    const filters=[...document.querySelectorAll<HTMLButtonElement>('.filters button:enabled')];
    const i=filters.findIndex(el=>el.getAttribute('aria-pressed')==='true');
    filters[(i+input.move+filters.length)%filters.length]?.click();
  }
  if(input.row||input.move)document.querySelector('.report-grid')?.scrollIntoView({block:'nearest'});
  if(input.x)document.querySelector('.score-details')?.scrollIntoView({block:'nearest'});
}

export function useGamepad(mode:'settings'|'drive'|'pause'|'review',controls:Controls){
  const [status,setStatus]=useState<PadStatus>('waiting');
  const live=useRef({mode,controls});
  useLayoutEffect(()=>{live.current={mode,controls}},[mode,controls]);
  useEffect(()=>{
    let api=!!navigator.getGamepads;
    let frame=0,index=-1,read=padReader(),previousMode=live.current.mode;
    let state:PadStatus='waiting';
    const show=(next:PadStatus)=>{if(next!==state){state=next;setStatus(next)}};
    const drop=()=>{
      if(index===-1)return;
      index=-1;track('');
      live.current.controls.pedal(0,0,0,0);
      live.current.controls.pauseFor('ゲームパッドの接続が切れました。再接続するか、キーボードで再開できます。');
      show('lost');
    };
    const disconnect=(event:GamepadEvent)=>{if(event.gamepad.index===index)drop()};
    const disarm=()=>{read=padReader();live.current.controls.pedal(0,0,0,0)};
    let editing=false,identity='';
    const poll=()=>{
      frame=requestAnimationFrame(poll);
      // Reserve -2 for the directly connected USB controller.
      const direct=usbPad();
      let pads:(Gamepad|null)[]=[];
      if(!direct&&api){
        try{pads=navigator.getGamepads()}catch{api=false}
      }
      const valid=(p:Gamepad|null):p is Gamepad=>!!p?.connected&&p.mapping==='standard';
      if(index===-2&&!direct)drop();
      if(index>=0&&!direct&&!valid(pads[index]))drop();
      const pad=direct??(index>=0?pads[index]:pads.find(valid));
      if(!pad){
        if(pads.some(p=>p?.connected))show('unsupported');
        else if(!api)show('unavailable');
        else if(state==='unsupported')show('waiting');
        return;
      }
      const next='index' in pad?pad.index:-2;
      const id='id' in pad?'standard:'+pad.id:'usb:20d6:2005';
      const profile=track(id,pad);
      if(index!==next||identity!==id){identity=id;index=next;disarm();show('connected')}
      const {mode,controls:c}=live.current;
      const open=!!document.querySelector('.pad-editor[open]');
      if(open!==editing){editing=open;disarm()}
      if(open)return;
      if(document.hidden||!document.hasFocus())return;
      if(previousMode!==mode){previousMode=mode;disarm()}
      const input=read(normalized(pad,profile),mode==='drive',profile.zone);
      if(mode==='drive'){
        if(input.menu){c.pauseFor('ゲームパッドで一時停止しました。');return}
        c.pedal(input.throttle,input.steer,input.look,input.signal);
        if(input.move)c.changeLane(input.move);
        if(input.y)click('.drive-map .seat-switch');
        if(input.x)click('.drive-map .camera');
      }else if(mode==='pause'){
        if(input.a||input.menu)c.resume();
        else if(input.b)c.reset();
      }else if(mode==='settings')settings(input);
      else review(input);
    };
    window.addEventListener('gamepaddisconnected',disconnect);
    window.addEventListener('blur',disarm);
    document.addEventListener('visibilitychange',disarm);
    frame=requestAnimationFrame(poll);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener('gamepaddisconnected',disconnect);
      window.removeEventListener('blur',disarm);
      document.removeEventListener('visibilitychange',disarm);
    };
  },[]);
  return status;
}
