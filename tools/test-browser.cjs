const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const pageURL=name=>pathToFileURL(resolve(__dirname,'..',name)).href;
(async()=>{
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'}), context=await browser.newContext({viewport:{width:1440,height:1000}});
await context.addInitScript(()=>{
 localStorage.setItem('agibot.profiles',JSON.stringify({x2:{url:'ws://soc1:9090',soc0:'ws://soc0:9090',bindings:{}},a2:{url:'ws://a2:9090',soc0:'',bindings:{}}}));
 window.sent=[];
 window.WebSocket=class{
  constructor(url){this.url=url;this.readyState=0;setTimeout(()=>{this.readyState=1;this.onopen?.();},20);}
  close(){this.readyState=3;}
  send(text){const m=JSON.parse(text);window.sent.push({url:this.url,...m});
   if(m.op==='call_service')setTimeout(()=>this.onmessage?.({data:JSON.stringify({op:'service_response',id:m.id,result:true,values:m.service==='/rosapi/topics'?(this.url.includes('soc0')?{topics:['/scan'],types:['sensor_msgs/msg/LaserScan']}:{topics:['/scan','/map','/depth'],types:['sensor_msgs/msg/LaserScan','nav_msgs/msg/OccupancyGrid','sensor_msgs/msg/Image']}):{}})}),10);
   if(m.op==='subscribe')setTimeout(()=>{let msg;
    if(m.topic==='/scan')msg={header:{frame_id:'lidar'},angle_min:0,angle_increment:1,range_min:0.1,range_max:20,ranges:[1,2,3]};
    if(m.topic==='/map')msg={header:{frame_id:'map'},info:{width:2,height:2,resolution:0.05,origin:{position:{x:0,y:0,z:0},orientation:{x:0,y:0,z:0,w:1}}},data:[0,100,-1,50]};
    if(m.topic==='/depth')msg={width:2,height:2,step:6,encoding:'16UC1',is_bigendian:0,data:[232,3,208,7,0,0,184,11,160,15,0,0]};
    if(msg)this.onmessage?.({data:JSON.stringify({op:'publish',topic:m.topic,msg})});
   },10);
  }
 };
});
const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.goto(pageURL('x2_command_center.html'));await p.waitForTimeout(300);
assert.equal(await p.locator('#lidar2d').count(),0);assert.equal(await p.locator('#map').count(),0);
await p.locator('#topicsBtn').click();await p.getByLabel('Depth (raw) topic').selectOption('soc1:/depth');await p.waitForTimeout(100);
assert.deepEqual(await p.evaluate(()=>Array.from(App.depthBuf)),[1000,2000,3000,4000]);
assert.equal(await p.locator('#depth').getAttribute('width'),'2');assert.equal(await p.locator('#depth').getAttribute('height'),'2');
await p.locator('#discModal [data-close]').click();
await p.locator('[data-tab="demo"]').click();await p.waitForTimeout(100);await p.locator('[data-tab="live"]').click();await p.waitForTimeout(100);
assert.equal(await p.evaluate(()=>App.cloud.length),0);
await p.goto(pageURL('navigation.html'));await p.waitForTimeout(300);
assert.equal(await p.evaluate(()=>ros.subs.has('/scan')||rosSoc0.subs.has('/scan')),false,'Duplicate sources require explicit binding');
await p.locator('#topicsBtn').click();await p.getByLabel('LiDAR topic').selectOption('soc0:/scan');await p.waitForTimeout(150);
assert.equal(await p.evaluate(()=>App.cloud.length),3);
assert.equal(await p.evaluate(()=>App.mapGrid?.length),4,"Changing LiDAR binding preserves the map");
// A reconnect restores all selected subscriptions.
await p.locator('#discModal [data-close]').click();await p.locator('#setBtn').click();await p.locator('#cfgConnect').click();await p.waitForTimeout(200);
assert.equal(await p.evaluate(()=>App.mapGrid?.length),4);assert.equal(await p.evaluate(()=>App.cloud.length),3);
assert.equal(await p.evaluate(()=>sent.some(x=>x.op==='publish'||x.op==='advertise')),false);
await p.waitForTimeout(2300);assert.match(await p.locator('#navHealth').innerText(),/stale/);assert.equal(await p.evaluate(()=>Bus.hz(T.lidar)),0);
await p.locator('#robotModel').selectOption('a2');await p.waitForTimeout(300);assert.equal(await p.evaluate(()=>RobotProfiles.id),'a2');
assert.equal(await p.evaluate(()=>sent.every(x=>x.url==='ws://a2:9090')),true);
assert.equal(await p.evaluate(()=>sent.some(x=>x.op==='publish'||x.op==='advertise')),false);
await p.goto(pageURL('x2_command_center.html'));await p.waitForTimeout(200);assert.equal(await p.locator('#motionSw').isDisabled(),true);
assert.deepEqual(await p.evaluate(()=>CAMS.map(c=>c.name)),['หัวด้านหน้า · RGB-D','หน้าอกกลาง · Interactive','เอวด้านหน้า · RGB-D','หน้าอกซ้าย · Fisheye','หน้าอกขวา · Fisheye']);
assert.equal(await p.locator('#chatIn').isDisabled(),true);
assert.equal(await p.locator('#a2CommandLink').isVisible(),true);
assert.equal(await p.evaluate(()=>T.camRear),'/dashboard/a2/waist_front/image/compressed');
await p.evaluate(()=>sendChat());
assert.equal(await p.evaluate(()=>sent.some(x=>x.op==='call_service' && x.service?.includes('PlayTts'))),false);
await p.setViewportSize({width:390,height:844});
assert.deepEqual(errors,[]);console.log('PASS: both pages boot, depth routing, demo isolation, duplicate SOC selection, reconnect, real map, stale data, A2 command lock, no navigation publications.');
await browser.close();
})();
