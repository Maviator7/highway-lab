import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=metal','--enable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 page.setDefaultTimeout(6000)
 await page.addInitScript(()=>{
   window.pad={id:'DualSense',index:0,connected:true,mapping:'standard',axes:[.1,0,0,0],
     buttons:Array.from({length:17},()=>({pressed:false,value:0,touched:false}))}
   navigator.getGamepads=()=>[window.pad]
 })
 await page.goto(process.env.GAME_URL || pathToFileURL(resolve('dist/HIGHWAY-LAB.html')).href)
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 await click('パッド設定')
 assert.match(await page.locator('.pad-editor').innerText(),/DualSense/)
 await click('① 中央を記録')
 await page.evaluate(()=>{for(const i of [6,7,9])window.pad.buttons[i]={pressed:true,value:.85}})
 await page.waitForTimeout(160)
 await click('② 最大値を記録')
 await page.evaluate(()=>{for(const i of [6,7,9])window.pad.buttons[i]={pressed:false,value:0}})
 await page.locator('select[aria-label="加速"]').selectOption('0')
 await page.locator('select[aria-label="視点切替"]').selectOption('10')
 await click('保存')
 await page.reload()
 await click('パッド設定')
 assert.equal(await page.locator('select[aria-label="加速"]').inputValue(),'0')
 assert.equal(await page.locator('.readings b').first().innerText(),'0%')
 await click('キャンセル')
 await page.click('.start-button')
 await page.waitForSelector('.drive-map canvas')
 assert.match(await page.locator('.controls').innerText(),/×/)
 assert.equal(await page.locator('.seat-switch kbd').innerText(),'L3')
 await page.keyboard.press('y')
 await page.waitForSelector('.cockpit')
 await page.keyboard.press('v')
 await page.waitForSelector('.cockpit',{state:'detached'})
 await page.keyboard.press('v')
 await page.waitForSelector('.cockpit')
 await page.locator('.drive-map .perspective').dblclick()
 await page.waitForSelector('.cockpit',{state:'detached'})
 await page.click('.seat-switch')
 await page.waitForSelector('.cockpit')
 await page.evaluate(()=>{window.pad.buttons[10]={pressed:true,value:1}})
 await page.waitForSelector('.cockpit',{state:'detached'})
 await page.evaluate(()=>{window.pad.buttons[9]={pressed:true,value:1}})
 await page.waitForSelector('.pause-modal')
 await click('パッド設定')
 await page.keyboard.press('Escape')
 await page.waitForSelector('.pad-editor',{state:'detached'})
 assert.ok(await page.locator('.pause-modal').isVisible())
 console.log('profile checks passed')
}finally{await browser.close()}
