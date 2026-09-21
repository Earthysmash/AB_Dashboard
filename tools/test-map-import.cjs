const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
 try{
 const page=await browser.newPage();
 await page.addInitScript(()=>{window.WebSocket=class{constructor(){this.readyState=3;}close(){}send(){}};});
 await page.goto(pathToFileURL(resolve(__dirname,'../navigation.html')).href);
 const initial=await page.locator('html').getAttribute('data-theme');
 await page.locator('#navTheme').click();assert.notEqual(await page.locator('html').getAttribute('data-theme'),initial);
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=4;c.height=3;return c.toDataURL().split(',')[1];});
 const file=page.locator('input[type=file][accept=".png,.json"]');
 await file.setInputFiles({name:'map.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({data:{map_id:'123',map_name:'Test',map_data:png}}))});
 await page.waitForFunction(()=>document.getElementById('mapInfo').textContent.includes('map ID 123'));
 assert.match(await page.locator('#mapInfo').textContent(),/4×3/);
 await file.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
 await page.getByRole('status').filter({hasText:'Import failed'}).waitFor();
 assert.match(await page.locator('#mapInfo').textContent(),/map ID 123/);
 await page.getByRole('button',{name:'↺ Live map',exact:true}).click();
 await page.waitForFunction(()=>!document.getElementById('mapInfo').textContent.includes('Imported'));
 console.log('PASS: theme toggle, AimDK JSON import, dimensions, invalid import preserves preview, return to live');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
