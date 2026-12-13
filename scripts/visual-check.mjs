import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

import {mkdir} from 'node:fs/promises'
const dir=resolve(process.env.BENCH_OUT || 'captures')
await mkdir(dir,{recursive:true})
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']})
try{
const p=await b.newPage({viewport:{width:1920,height:1080},offline:true})
p.setDefaultTimeout(15000)
p.on('pageerror',e=>console.log(e.message.slice(0,320)))
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,350))})
await p.goto(pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href)
const radio=name=>p.getByRole('radio',{name,exact:true}).check()

await p.setViewportSize({width:1440,height:900})
const capture=async name=>{
 await p.waitForTimeout(1500)
 await p.screenshot({path:dir+'/'+name+'.jpg',quality:94,fullPage:true})
}
await radio('4車線の分岐')
await radio('右側の連絡路')
for(const q of ['低','中','高'])await radio(q)
await radio('多い')
await capture('settings')
await p.getByRole('button',{name:'練習を開始'}).click()
await capture('play')
await p.getByRole('button',{name:'運転席'}).click()
await capture('driver')
}finally{await b.close()}
