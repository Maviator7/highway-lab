import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
const dir=resolve(process.env.BENCH_OUT||'captures')
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']})
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},offline:true})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message.slice(0,200)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
 await page.goto(pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href)
 for(const name of ['高','多い','運転席'])await page.getByRole('radio',{name,exact:true}).check()
 const results=[]
 for(let i=0;i<Number(process.argv[2]||4);i++){
  await page.getByRole('button',{name:i?'同じ条件で再挑戦':'練習を開始'}).click()
  if(i%2)await page.getByRole('button',{name:'追従視点'}).click()
  await page.locator('canvas.perspective').waitFor()
  const result=await page.evaluate(async()=>{
    const canvas=document.querySelector('.perspective'),gl=canvas.getContext('webgl2')
    const frames=[]
    let active=false
    for(const fn of ['drawElements','drawElementsInstanced']){
     const render=gl[fn].bind(gl)
     gl[fn]=(...args)=>{active=true;render(...args)}
    }
    const start=performance.now()
    await new Promise(resolve=>{
      function loop(now){
       if(active)frames.push(now)
       active=false
       if(!canvas.isConnected||now-start>80000)resolve()
       else requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
    })
    const ms=frames.slice(1).map((t,i)=>t-frames[i]).sort((a,b)=>a-b)
    return {duration:(frames.at(-1)-frames[0])/1000,width:canvas.width,height:canvas.height,fps:1000*ms.length/(frames.at(-1)-frames[0]),p95:ms[Math.floor(ms.length*.95)],max:ms.at(-1),...canvas.dataset}
  })
  result.title=await page.locator('h1').innerText()
  results.push(result);console.log(result)
  await writeFile(dir+'/endurance.json',JSON.stringify({results,errors},null,2))
 }
}finally{await browser.close()}
