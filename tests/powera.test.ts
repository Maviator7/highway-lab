import {it,expect} from 'vitest';
import {decodePowerA} from '../src/powera';
import {padReader} from '../src/gamepad';
import {newDrive,step} from '../src/sim';
import {displayDrive} from '../src/geometry';
import stage from '../data/fixtures/stage.json';

it('ignores non-input and short reports, decodes signed GIP axes and separate 10-bit triggers',()=>{
 const v=new DataView(new ArrayBuffer(18));
 expect(decodePowerA(v)).toBeUndefined();
 v.setUint8(0,32);v.setUint8(3,14);
 expect(decodePowerA(new DataView(v.buffer,0,16))).toBeUndefined();
 v.setUint16(6,512,true);v.setUint16(8,1023,true);
 v.setInt16(10,-32768,true);v.setInt16(12,16384,true);
 const sample=decodePowerA(v)!;
 expect(sample.axes.slice(0,2)).toEqual([-1,-.5]);
 expect(sample.buttons[6].value).toBeCloseTo(.5);
 expect(sample.buttons[7].value).toBe(1);
});
it('filters measured stick drift and separates blinkers from steering',()=>{
 const v=new DataView(new ArrayBuffer(18));
 v.setUint8(0,32);v.setUint8(3,14);
 [1751,4346,-481,-1127].forEach((n,i)=>v.setInt16(10+i*2,n,true));
 const read=padReader();
 expect(read(decodePowerA(v)!,true)).toMatchObject({move:0,steer:0,look:-0});
 v.setUint8(5,16);
 expect(read(decodePowerA(v)!,true)).toMatchObject({move:0,signal:-1});
 expect(read(decodePowerA(v)!,true).signal).toBe(0);
});
it('keeps small corrections in the lane and cancels the signal after crossing',()=>{
 let d=newDrive(stage,{goalEdgeId:'ramp',nav:true,traffic:'low',seed:412});
 d.traffic=[];
 const x=displayDrive(d,undefined,1)!.point[0];
 d=step(d,{steer:.4,signal:-1});
 expect(displayDrive(d,undefined,1)!.point[0]).toBeGreaterThan(x);
 expect(d.change).toBeNull();
 expect(d.signal).toBe(-1);
 d=step(d,{lane:-1});
 for(let i=0;i<55;i++)d=step(d);
 expect(d.laneId).toBe('left');expect(d.signal).toBe(0);
 expect(d.logs.some(e=>e.kind==='signal')).toBe(true);
});
