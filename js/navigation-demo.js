/* Original offline implementation inspired by the reference's two-click pose workflow. */
'use strict';
const $=id=>document.getElementById(id),canvas=$('scene'),ctx=canvas.getContext('2d');
const W=80,H=56,R=.25,grid=new Uint8Array(W*H);
for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(x===0||y===0||x===W-1||y===H-1||(x>=30&&x<=33&&y<37)||(x>=48&&x<64&&y>=25&&y<=29))grid[y*W+x]=1;
const blocked=grid.slice();for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(grid[y*W+x])for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&x+dx<W&&y+dy>=0&&y+dy<H)blocked[(y+dy)*W+x+dx]=1;
let robot={x:3,y:3,yaw:0},goals=[],route=[],pending=null,mode='',pan={x:0,y:0},drag=null,playing=false,progress=0,last=0,preview=null;
const pointIndex=p=>Math.floor(p.y/R)*W+Math.floor(p.x/R);
const valid=p=>p.x>=0&&p.y>=0&&p.x<W*R&&p.y<H*R&&!blocked[pointIndex(p)];
function path(a,b){
 if(!valid(a)||!valid(b))return null;
 const start=pointIndex(a),end=pointIndex(b),g=new Float64Array(W*H).fill(Infinity),prev=new Int32Array(W*H).fill(-1),open=new Set([start]);g[start]=0;
 const h=i=>Math.abs(i%W-end%W)+Math.abs(Math.floor(i/W)-Math.floor(end/W));
 while(open.size){let c=-1,best=Infinity;for(const i of open){const f=g[i]+h(i);if(f<best){best=f;c=i;}}if(c===end){const points=[];for(let i=end;i!==-1;i=prev[i])points.push({x:(i%W+.5)*R,y:(Math.floor(i/W)+.5)*R});return [a,...points.reverse(),b];}open.delete(c);
 for(const n of [c-1,c+1,c-W,c+W]){if(n<0||n>=W*H||blocked[n]||Math.abs(n%W-c%W)+Math.abs(Math.floor(n/W)-Math.floor(c/W))!==1)continue;if(g[c]+1<g[n]){g[n]=g[c]+1;prev[n]=c;open.add(n);}}
 }return null;
}
function rebuild(){playing=false;preview=null;route=[];let from=robot,length=0;for(const goal of goals){const segment=path(from,goal);if(!segment){$('status').textContent='No route to '+goal.name+'. Choose another point.';route=[];renderList();return;}route.push(...segment);from=goal;}for(let i=1;i<route.length;i++)length+=Math.hypot(route[i].x-route[i-1].x,route[i].y-route[i-1].y);$('status').textContent=goals.length?`${goals.length} waypoint(s) · preview path ${length.toFixed(1)} m · no robot commands`:'Choose a free area to place a waypoint.';renderList();}
function renderList(){$('points').replaceChildren(...goals.map((p,i)=>{const li=document.createElement('li');li.textContent=`${i+1}. ${p.name} — x ${p.x.toFixed(2)}, y ${p.y.toFixed(2)} m · heading ${(p.yaw*180/Math.PI).toFixed(0)}°`;return li;}));$('play').disabled=!route.length;}
function transform(){return {s:Math.min(canvas.width/22,canvas.height/16)*Number($('zoom').value),a:Number($('rotation').value)*Math.PI/180};}
function screenToMap(e){const rect=canvas.getBoundingClientRect(),{s,a}=transform(),x=(e.clientX-rect.left)*canvas.width/rect.width-canvas.width/2-pan.x,y=-((e.clientY-rect.top)*canvas.height/rect.height-canvas.height/2-pan.y);return{x:(x*Math.cos(a)+y*Math.sin(a))/s+10,y:(-x*Math.sin(a)+y*Math.cos(a))/s+7};}
function project(p){const {s,a}=transform(),x=p.x-10,y=p.y-7;return{x:canvas.width/2+pan.x+s*(x*Math.cos(a)-y*Math.sin(a)),y:canvas.height/2+pan.y-s*(x*Math.sin(a)+y*Math.cos(a))};}
function setMode(next){playing=false;preview=null;pending=null;mode=next;$('mode').textContent=next==='robot'?'Click robot position, then click its heading':'Click waypoint position, then click its heading';}
$('place').onclick=()=>setMode('robot');$('goal').onclick=()=>setMode('goal');
canvas.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,pan:e.shiftKey,moved:false};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(drag){const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>3)drag.moved=true;if(drag.pan){pan.x+=dx;pan.y+=dy;drag.x=e.clientX;drag.y=e.clientY;}}if(pending&&!drag?.pan){const p=screenToMap(e);pending.yaw=Math.atan2(p.y-pending.y,p.x-pending.x);}};
canvas.onpointerup=e=>{const ignore=drag?.pan||drag?.moved;drag=null;if(ignore||!mode)return;const p=screenToMap(e);if(!pending){if(!valid(p)){$('status').textContent='Choose free space away from walls / เลือกพื้นที่ว่างห่างกำแพง';return;}pending={...p,yaw:0,name:$('name').value.trim()||`Point ${goals.length+1}`};$('mode').textContent='Move to aim, click to confirm / คลิกยืนยันทิศ';}else{pending.yaw=Math.atan2(p.y-pending.y,p.x-pending.x);if(mode==='robot')robot={...pending};else{goals.push({...pending});$('name').value=goals.length===1?'Singapore':`Room ${goals.length+1}`;}pending=null;mode='';$('mode').textContent='Pose confirmed · add another point';rebuild();}};
canvas.onpointercancel=()=>drag=null;document.onkeydown=e=>{if(e.key==='Escape'){pending=null;mode='';$('mode').textContent='Placement cancelled';}};
$('rotation').oninput=()=>$('angle').textContent=$('rotation').value+'°';$('fit').onclick=()=>{pan={x:0,y:0};$('rotation').value=0;$('zoom').value=1;$('angle').textContent='0°';};
$('undo').onclick=()=>{goals.pop();pending=null;rebuild();};$('clear').onclick=()=>{goals=[];pending=null;mode='';rebuild();};$('play').onclick=()=>{playing=!playing;progress=0;pending=null;mode='';preview=null;};
$('theme').onclick=()=>{document.documentElement.dataset.theme=document.documentElement.dataset.theme==='light'?'dark':'light';};
$('export').onclick=()=>{const data={demo_only:true,frame:'synthetic_map',resolution:R,robot,waypoints:goals,path:route};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='demo-route.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
function marker(p,color,text){const q=project(p),{a}=transform();ctx.save();ctx.translate(q.x,q.y);ctx.rotate(-p.yaw-a);ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(13,0);ctx.lineTo(-9,-8);ctx.lineTo(-5,0);ctx.lineTo(-9,8);ctx.closePath();ctx.fill();ctx.restore();ctx.fillStyle=color;ctx.font='12px system-ui';ctx.fillText(text,q.x+14,q.y-12);}
function draw(t){const dt=Math.min((t-last)/1000,.05);last=t;const rect=canvas.getBoundingClientRect();canvas.width=Math.round(rect.width);canvas.height=Math.round(rect.height);ctx.fillStyle='#101622';ctx.fillRect(0,0,canvas.width,canvas.height);
 const {s,a}=transform();ctx.save();ctx.translate(canvas.width/2+pan.x,canvas.height/2+pan.y);ctx.scale(s,-s);ctx.rotate(a);ctx.translate(-10,-7);
 ctx.fillStyle='#1b2737';ctx.fillRect(0,0,W*R,H*R);for(let y=0;y<H;y++)for(let x=0;x<W;x++){if(blocked[y*W+x]){ctx.fillStyle=grid[y*W+x]?'#64748b':'#293d52';ctx.fillRect(x*R,y*R,R,R);}}
 ctx.strokeStyle='#334155';ctx.lineWidth=1/s;for(let x=0;x<=20;x++){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,14);ctx.stroke();}for(let y=0;y<=14;y++){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(20,y);ctx.stroke();}ctx.restore();
 if(route.length){ctx.strokeStyle='#a99bff';ctx.lineWidth=3;ctx.beginPath();route.forEach((p,i)=>{const q=project(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();for(let i=0;i<route.length;i+=5){const q=project(route[i]);ctx.fillStyle='#dfd8ff';ctx.beginPath();ctx.arc(q.x,q.y,2.5,0,7);ctx.fill();}}
 if(playing&&route.length){progress+=dt*5;const i=Math.floor(progress);if(i>=route.length-1){preview={...goals.at(-1)};playing=false;}else{const p=route[i],q=route[i+1],f=progress-i;preview={x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f,yaw:Math.atan2(q.y-p.y,q.x-p.x)};}}
 marker(preview||robot,'#5eead4','Robot');goals.forEach((p,i)=>marker(p,'#fbbf24',`${i+1}. ${p.name}`));if(pending)marker(pending,'#f472b6','Confirm heading');requestAnimationFrame(draw);
}
rebuild();requestAnimationFrame(draw);
// Read-only geometry hooks for regression tests; no transport is loaded by this page.
window.DemoGeometry={project,screenToMap,path,valid,getState:()=>({robot,goals,route})};
