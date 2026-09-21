/* Browser contract test. Mock HTTP only; no robot connections or motion. */
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {resolve,extname}=require('node:path');
(async()=>{
  const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:1000}});
    const errors=[],commands=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem('agibot.robot','a2');
      localStorage.setItem('agibot.profiles',JSON.stringify({a2:{url:'',soc0:'',bindings:{}}}));
    });
    await page.route('http://dashboard.test/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      const json=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(['/status','/rooms','/command'].includes(path)) {
        assert.equal(request.headers().authorization,'Bearer browser-test-token');
        if(path==='/rooms')return json(200,{rooms:[{name:'Singapore',aliases:['สิงคโปร์']}]});
        if(path==='/status')return json(200,{state:'IDLE',reason:'Offline fixture'});
        const body=request.postDataJSON();commands.push(body);
        if(body.text==='คำสั่งไม่รู้จัก')return json(400,{error:'ไม่พบคำสั่งที่ชัดเจน'});
        return json(202,{queued:true,text:'Singapore'});
      }
      const file=resolve(__dirname,'..','.'+path);
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
      try {await route.fulfill({contentType:types[extname(file)]||'application/octet-stream',body:await readFile(file)});}
      catch {await route.fulfill({status:404,body:''});}
    });
    await page.goto('http://dashboard.test/navigation.html');
    assert.equal(await page.locator('#recText').isDisabled(),true);
    await page.locator('#recToken').fill('browser-test-token');
    await page.locator('#recConnect').click();
    await page.waitForFunction(()=>!document.getElementById('recText').disabled);
    await page.locator('#recText').fill('พาไปห้อง สิงคโปร์');
    await page.locator('#recText').press('Enter');
    await page.waitForFunction(()=>document.getElementById('recMessage').textContent.includes('เข้าคิว'));
    assert.deepEqual(commands,[{action:'text',text:'พาไปห้อง สิงคโปร์'}]);
    assert.equal(await page.locator('#recToken').inputValue(),'');
    await page.locator('#recText').fill('คำสั่งไม่รู้จัก');
    await page.locator('#recTextSend').click();
    await page.waitForFunction(()=>document.getElementById('recMessage').textContent.includes('ไม่พบคำสั่ง'));
    assert.equal(await page.locator('#recText').isDisabled(),false);
    assert.equal(await page.locator('#recBadge').innerText(),'Live supervisor');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('#recText').isVisible(),true);
    await page.locator('#recDisconnect').click();
    assert.equal(await page.locator('#recText').isDisabled(),true);
    assert.deepEqual(errors,[]);
    console.log('PASS: typed A2 command, token, queue acknowledgement, validation error retains connection, disconnect lock, mobile view.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
