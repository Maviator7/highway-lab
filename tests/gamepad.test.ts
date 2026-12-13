import {it,expect} from 'vitest';
import {padReader} from '../src/gamepad';
import {newDrive,step,DT} from '../src/sim';
import stage from '../data/fixtures/stage.json';
function pad(x=0,buttons:Record<number,number>={}){
  return {axes:[x,0],buttons:Array.from({length:17},(_,i)=>({value:buttons[i]??0,pressed:buttons[i]>.5,touched:false}))};
}
it('waits for neutral and requires centering between changes',()=>{
 const read=padReader();
 expect(read(pad(-1,{0:1})).move).toBe(0);
 read(pad());
 expect(read(pad(.38)).move).toBe(0);
 expect(read(pad(-.8)).move).toBe(-1);
 expect(read(pad(-.5)).move).toBe(0);
 expect(read(pad(-1)).move).toBe(0);
 read(pad(.08));
 expect(read(pad(0,{5:1})).move).toBe(1);
 expect(read(pad(0,{15:1})).move).toBe(0);
});
it('brakes override the accelerator and buttons fire once',()=>{
 const read=padReader();read(pad());
 expect(read(pad(0,{6:.03,7:.04})).throttle).toBe(0);
 expect(read(pad(0,{7:.53})).throttle).toBeCloseTo(.5);
 expect(read(pad(0,{7:1,6:.53,9:1}))).toMatchObject({menu:true});
 expect(read(pad(0,{7:1,6:.53,9:1})).menu).toBe(false);
 expect(read(pad(0,{7:1,6:.53})).throttle).toBeCloseTo(-.5);
});
it('uses proportional trigger travel and clamps to pedal limits',()=>{
 const d={...newDrive(stage,{goalEdgeId:'ramp',traffic:'low',seed:412,nav:true}),traffic:[]};
 expect(step(d,{throttle:.5}).speed-d.speed).toBeCloseTo(DT);
 expect(step(d,{throttle:-.5}).speed-d.speed).toBeCloseTo(-2.5*DT);
 expect(step(d,{throttle:2}).speed).toEqual(step(d,{throttle:1}).speed);
});

import {defaults,detect,assign,normalized,names} from '../src/padProfile';
it('identifies standard families without guessing anonymous controllers',()=>{
 expect(detect('Wireless Controller (Vendor: 054c Product: 0ce6)')).toBe('DualSense');
 expect(detect('054c:09cc')).toBe('DualShock 4');
 expect(detect('Xbox Wireless Controller')).toBe('Xbox');
 expect(detect('Wireless Controller')).toBe('汎用');
 expect(names(detect('Nintendo Switch Pro Controller'),defaults()).slice(0,2)).toEqual(['B','A']);
});
it('swaps actions without losing bindings and uses the assigned button for acceleration',()=>{
 const p=assign(defaults(),7,0);
 expect(new Set(p.map).size).toBe(16);
 const read=padReader();read(pad());
 expect(read(normalized(pad(0,{0:1}),p))).toMatchObject({throttle:1,a:false});
 expect(read(normalized(pad(0,{7:1}),p))).toMatchObject({throttle:0,a:true});
});
it('corrects offset, trigger travel and adjustable stick dead zone',()=>{
 const p={...defaults(),center:[.12,0,0,0],rest:[.1,.1],peak:[.8,.8]};
 const read=padReader();
 expect(read(normalized(pad(.12,{7:.1}),p)).steer).toBe(0);
 expect(read(normalized(pad(.4,{7:.8}),p),true,.4)).toMatchObject({throttle:1,steer:0});
 expect(read(normalized(pad(-1,{6:.8}),p),true,.4)).toMatchObject({throttle:-1,steer:-1});
});
