import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir=resolve(process.env.BENCH_OUT||'captures')
await mkdir(dir,{recursive:true})
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=metal','--enable-gpu']})
const errors=[]
try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true})
 p.setDefaultTimeout(6000)
 p.on('pageerror',e=>errors.push(e.message.slice(0,240)))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
 await p.addInitScript(()=>{
 const dev={vendorId:8406,productId:8197,configuration:{interfaces:[{interfaceNumber:0,alternate:{alternateSetting:0},alternates:[{interfaceClass:255,interfaceSubclass:71,interfaceProtocol:208,alternateSetting:0,endpoints:['in','out'].map(direction=>({direction,endpointNumber:1,type:'interrupt',packetSize:64}))}]}]},
 async open(){this.opened=true},async close(){this.opened=false},async claimInterface(){if(window.busy)throw Error('busy')},
 async transferOut(ep,a){window.writes.push([...a]);return {status:'ok',bytesWritten:a.length}},
 async transferIn(){return new Promise(r=>window.inject=data=>r({status:'ok',data}))}}
 window.writes=[]
 Object.defineProperty(navigator,'usb',{value:{addEventListener(name,fn){window.unplug=()=>fn({device:dev})},requestDevice:async()=>dev}})
 })
 await p.goto(pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href)
 const send=async(buttons={},x=0,connected=true,look=0)=>{
  await p.evaluate(async({buttons,x,connected,look})=>{
    if(!connected)window.unplug()
    else{
      const v=new DataView(new ArrayBuffer(18))
      v.setUint8(0,32);v.setUint8(3,14)
      const bits=[4,5,6,7,12,13,-1,-1,3,2,14,15,8,9,10,11]
      let mask=0
      bits.forEach((bit,i)=>{if(bit>=0&&buttons[i])mask|=1<<bit})
      v.setUint16(4,mask,true)
      v.setUint16(6,(buttons[6]||0)*1023,true);v.setUint16(8,(buttons[7]||0)*1023,true)
      v.setInt16(10,x?x*32767:1751,true);v.setInt16(12,4346,true)
      v.setInt16(14,look*32767,true)
      window.inject(v)
    }
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  },{buttons,x,connected,look})
 }
 const press=async key=>{await send({[key]:1});await send()}
 const capture=async name=>p.screenshot({path:dir+'/'+name+'.jpg',quality:93,fullPage:true})
 const wait=sel=>p.locator(sel).first().waitFor()
 const speed=async()=>Number(await p.locator('.speed strong').innerText())
 await p.click('.usb-link')
 await p.waitForTimeout(150)
 await send()
 await wait('.pad-info[data-state=connected]')
 await send()
 await press(13);await press(15)
 await wait('input[name=start-mode]')
 await press(13);await press(15)
 assert.equal(await p.locator('input[value=feeder]').isChecked(),true)
 await capture('settings')
 await press(9)
 await wait('.drive-map .perspective')
 await send()
 await send({7:.55})
 await p.waitForTimeout(1200)
 await capture('drive')
 const v=await speed()
 assert(v>36 && v<49)
 await send({6:1,7:1})
 await p.waitForTimeout(400)
 assert(await speed()<v)
 await send();await press(3);await wait('.glass')
 await press(2);await wait('.drive-map canvas:not(.perspective)')
 await press(2);await wait('.glass')
 await send({7:1});await send({},0,false)
 await wait('dialog[open]')
 assert.match(await p.locator('dialog').innerText(),/接続が切れ/)
 await p.click('dialog .usb-link')
 await p.waitForTimeout(150)
 await send({0:1});await send()
 assert.equal(await p.locator('dialog[open]').count(),1)
 await press(0);await wait('.drive-map')
 await press(9);await wait('dialog[open]')
 await press(1);await wait('.settings')
 console.log('settings, analog, Y, X, disconnect, resume, reset passed')
 await press(13);await press(14)
 await press(9);await wait('.drive-map .perspective')
 await send()
 await press(4)
 await wait('.indicator')
 assert.equal(await p.getByTestId('current-lane').innerText(),'中央車線')
 await send({},.35,true,1)
 await p.waitForTimeout(350)
 await capture('look')
 await send()
 await send({},-1);await p.waitForTimeout(3100)
 assert.equal(await p.getByTestId('current-lane').innerText(),'左車線')
 assert.equal(await p.locator('.indicator').count(),0)
 await send()
 await p.locator('.results').waitFor({timeout:65000})
 assert.equal(await p.locator('h1').innerText(),'目的方面に到達')
 await press(12);await press(15);await press(2)
 assert(await p.locator('.score-details').evaluate(d=>d.open))
 await capture('review')
 await press(0);await wait('.drive-map')
 await press(9);await press(1);await wait('.settings')
 assert.deepEqual(errors,[])
 console.log('stick, arrival, review, retry passed')
}finally{console.log(errors.slice(0,3));await b.close()}
