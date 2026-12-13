import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
const [tag,quality='高',seat='追従',seconds='6']=process.argv.slice(2)
const dir=resolve(process.env.BENCH_OUT || 'captures')
await mkdir(dir,{recursive:true})
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']})
try{
const p=await b.newPage({viewport:{width:1920,height:1080},offline:true})
p.setDefaultTimeout(15000)
p.on('pageerror',e=>console.log(e.message.slice(0,320)))
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,350))})
await p.goto(pathToFileURL(resolve(tag==='before-native'?'captures/native.html':tag.startsWith('before')?'captures/HIGHWAY-LAB-Traffic.html':'dist/HIGHWAY-LAB.html')).href)
const radio=name=>p.getByRole('radio',{name,exact:true}).check()
if(!tag.startsWith('before'))await radio(quality)
if(tag==='four')await radio('4車線の分岐')
await radio('多い')
if(seat==='運転席')await radio(seat)
await p.getByRole('button',{name:'練習を開始'}).click()
await p.addStyleTag({content:'.drive-map{position:fixed!important;inset:0!important;width:1920px!important;height:1122px!important;transform:translateY(-42px);z-index:50}.drive-map>.road-canvas{height:1080px!important}.road-signs,.seat-switch,.camera,.map-warning,.radar{visibility:hidden}'})
await p.locator('.perspective').waitFor()
console.log(await p.evaluate(async()=>{const gl=document.querySelector('.perspective').getContext('webgl2');return [gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),!!(await navigator.gpu?.requestAdapter())]}))
await p.waitForTimeout(2100)
await p.screenshot({path:dir+'/'+tag+'.jpg',quality:96})
const start=performance.now()
const res=await p.evaluate(async secs=>{
const c=document.querySelector('.perspective'),gl=c.getContext('webgl2')
const t=[],draw=gl.drawElements.bind(gl),inst=gl.drawElementsInstanced.bind(gl);let active=false;
gl.drawElements=(...a)=>{active=true;draw(...a)};gl.drawElementsInstanced=(...a)=>{active=true;inst(...a)}
await new Promise(done=>{function run(now){if(active)t.push(now);active=false;if(t.at(-1)-t[0]>=secs*1000||performance.now()-start>secs*1000+5000)done();else requestAnimationFrame(run)}const start=performance.now(); requestAnimationFrame(run)})
const ms=t.slice(1).map((v,i)=>v-t[i]).sort((a,b)=>a-b)
return {features:{...c.dataset},width:c.width,height:c.height,renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),frames:ms.length,fps:1000*ms.length/(t.at(-1)-t[0]),p95ms:ms[Math.floor(ms.length*.95)],ms}
},+seconds)
res.elapsedMs=performance.now()-start
console.log({...res,ms:undefined});await writeFile(dir+'/'+tag+'.json',JSON.stringify(res))
}finally{await b.close()}
