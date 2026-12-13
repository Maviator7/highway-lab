import {chromium,webkit,devices} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
const dir=resolve(process.env.BENCH_OUT||'captures')
await mkdir(dir,{recursive:true})
for(const mode of (process.argv.length>2?process.argv.slice(2):['webkit','webgl','mobile'])){
 const ios=mode==='webkit'
 const b=ios?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']})
 const errors=[]
 try{
  const p=await b.newPage({...mode==='webgl'?{viewport:{width:1440,height:900}}:devices['iPhone 13'],offline:!ios})
  p.setDefaultTimeout(12000)
  p.on('pageerror',e=>errors.push(e.message.slice(0,250)))
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,250))})
  if(mode==='webgl')await p.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}))
  if(ios){
    await p.route('http://127.0.0.1:4199/',r=>r.fulfill({path:resolve('dist/HIGHWAY-LAB.html'),contentType:'text/html; charset=utf-8'}))
    await p.goto('http://127.0.0.1:4199/')
  }else await p.goto(pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href)
  for(const name of mode==='webgl'?['高','多い']:['中','多い','運転席'])await p.getByRole('radio',{name,exact:true}).check()
  await p.getByRole('button',{name:'練習を開始'}).click()
  await p.waitForTimeout(3500)
  await p.screenshot({path:dir+'/'+mode+'.jpg',quality:94,fullPage:true})
  const data=await p.evaluate(()=>{
    const c=document.querySelector('canvas.perspective')
    return {width:innerWidth,contentWidth:document.documentElement.scrollWidth,mirrorCount:document.querySelectorAll('.glass').length,buffer:c?[c.width,c.height]:null,gpu:!!navigator.gpu,...c?.dataset}
  })
  console.log(mode,data,errors.slice(0,3));await writeFile(dir+'/'+mode+'.json',JSON.stringify({data,errors},null,2))
 }catch(e){console.log(mode,e.message.slice(0,240),errors.slice(0,3))}finally{await b.close()}
}
