"use strict";
/* ============================================================================
   panels-slam.js — live message decoders plus the occupancy grid.

   Live maps come from discovered nav_msgs/OccupancyGrid topics.
   Point splatting is restricted to simulated data. No sensor-frame points
   are accumulated into a live map without synchronized robot-side SLAM.
   ========================================================================= */

/* ------------------------------------------------------------- DECODERS */
function sensorFailure(kind,e){
  App[kind+"Error"]=e.message;
  const key=kind+":"+e.message;
  if(App.lastSensorError!==key){ log(key,"e"); App.lastSensorError=key; }
}
function parseCloud(msg){
  if(msg.__mock) return;
  try{
    App.cloud=msg.ranges ? decodeScan(msg,App.cfg.maxPts) : decodeCloud(msg,App.cfg.maxPts);
    App.cloudAt=now(); App.cloudFrame=msg.header?.frame_id || "unknown"; App.cloudError="";
  }catch(e){ App.cloud=[]; sensorFailure("cloud",e); }
}
Bus.on(T.lidar,parseCloud);
Bus.on(T.depth,m=>{
  try{
    const d=decodeDepth(m); App.depthW=d.width; App.depthH=d.height;
    App.depthBuf=d.data; App.depthAt=now(); App.depthError="";
  }catch(e){ App.depthBuf=null; sensorFailure("depth",e); }
});
Bus.on(T.odom,m=>{
  if(m.__mock) return;
  const p=m.pose?.pose?.position,q=m.pose?.pose?.orientation;
  if(!p || ![p.x,p.y].every(Number.isFinite)) return;
  App.pose={x:p.x,y:p.y,yaw:q ? quatToRPY(q).yaw : 0};
  App.poseAt=now(); App.poseFrame=m.header?.frame_id;
});
Bus.on(T.map,m=>{
  const i=m.info;
  if(!i||!Number.isInteger(i.width)||!Number.isInteger(i.height)||i.width<=0||i.height<=0||!Number.isFinite(i.resolution)||i.resolution<=0) return;
  const data=typeof m.data==="string" ? sensorBytes(m.data) : m.data;
  if(!data||data.length!==i.width*i.height){ log("Invalid OccupancyGrid data","e"); return; }
  App.mapGrid=Int8Array.from(data); App.mapW=i.width; App.mapH=i.height; App.mapRes=i.resolution;
  App.mapOrigin=i.origin; App.mapFrame=m.header?.frame_id || "unknown"; App.mapAt=now();
});

/* --------------------------------------------------------- OCCUPANCY GRID */
function ensureGrid(){
  if(App.mapGrid) return;
  App.mapW=483; App.mapH=556; App.mapRes=0.05;
  App.mapGrid=new Int8Array(App.mapW*App.mapH).fill(-1);
}

function splatCloudIntoMap(){
  if(!App.sim) return; // Real SLAM must be computed by the robot, with synchronized TF.
  ensureGrid();
  const {x:rx,y:ry,yaw}=App.pose, c=Math.cos(yaw), s=Math.sin(yaw);
  const cx=App.mapW/2, cy=App.mapH/2, k=1/App.mapRes;

  for(const p of App.cloud){
    if(p[2]<-0.9 || p[2]>0.8) continue;
    const wx=rx+p[0]*c-p[1]*s, wy=ry+p[0]*s+p[1]*c;
    const gx=(cx+wx*k)|0, gy=(cy-wy*k)|0;
    if(gx<1||gy<1||gx>=App.mapW-1||gy>=App.mapH-1) continue;
    App.mapGrid[gy*App.mapW+gx]=100;
    /* carve free space along the ray, cheaply */
    for(let t=0.3;t<0.95;t+=0.14){
      const fx=(cx+(rx+(wx-rx)*t)*k)|0, fy=(cy-(ry+(wy-ry)*t)*k)|0;
      if(fx>0&&fy>0&&fx<App.mapW&&fy<App.mapH && App.mapGrid[fy*App.mapW+fx]===-1)
        App.mapGrid[fy*App.mapW+fx]=0;
    }
  }
}

function drawMap(){
  if(typeof MapImport!=="undefined" && MapImport.draw()) return;
  const cv=P("map"); if(!cv) return;
  const ctx=cv.getContext("2d"), w=cv.width, h=cv.height;
  const showEl=P("mapShow");
  ctx.fillStyle="#141a26"; ctx.fillRect(0,0,w,h);

  if((showEl && !showEl.checked) || !App.mapGrid){
    ctx.fillStyle="#3b4761"; ctx.font="13px sans-serif"; ctx.textAlign="center";
    ctx.fillText(App.mapGrid ? "ปิดการแสดงแผนที่"
                             : "Waiting for a real OccupancyGrid — select a map topic in Topics", w/2, h/2);
    ctx.textAlign="left";
    setTx("mapInfo","— × — · — ม./ช่อง");
    return;
  }

  const sc=Math.min(w/App.mapW,h/App.mapH);
  const ox=(w-App.mapW*sc)/2, oy=(h-App.mapH*sc)/2;
  let tmp=cv._mapCanvas;
  if(App.sim || cv._mapData!==App.mapGrid || !tmp){
  const img=ctx.createImageData(App.mapW,App.mapH);
  for(let i=0;i<App.mapGrid.length;i++){
    const v=App.mapGrid[i], o=i*4;
    if(v>0){ img.data[o]=45; img.data[o+1]=60+Math.round(192*v/100); img.data[o+2]=140; }
    else if(v===0){ img.data[o]=20; img.data[o+1]=26; img.data[o+2]=38; }
    else { img.data[o]=32; img.data[o+1]=40; img.data[o+2]=56; }
    img.data[o+3]=255;
  }
  tmp=document.createElement("canvas");
  tmp.width=App.mapW; tmp.height=App.mapH;
  tmp.getContext("2d").putImageData(img,0,0);
  cv._mapCanvas=tmp; cv._mapData=App.mapGrid;
  }
  ctx.imageSmoothingEnabled=false;
  if(!App.sim){ ctx.save(); ctx.translate(0,h); ctx.scale(1,-1); }
  ctx.drawImage(tmp,ox,oy,App.mapW*sc,App.mapH*sc);
  if(!App.sim) ctx.restore();

  if(!App.sim){
    setTx("mapInfo",`${App.mapW}×${App.mapH} · ${App.mapRes} m/cell · ${App.mapFrame} · received ${(now()-App.mapAt).toFixed(1)}s ago`);
    return; // No odom marker without a verified map-to-odom transform.
  }
  /* robot marker + heading */
  const rx=ox+(App.mapW/2+App.pose.x/App.mapRes)*sc;
  const ry=oy+(App.mapH/2-App.pose.y/App.mapRes)*sc;
  ctx.fillStyle="#ef4444"; ctx.beginPath(); ctx.arc(rx,ry,5,0,7); ctx.fill();
  ctx.strokeStyle="#ef4444"; ctx.lineWidth=2;
  ctx.beginPath(); ctx.moveTo(rx,ry);
  ctx.lineTo(rx+Math.cos(-App.pose.yaw)*15, ry+Math.sin(-App.pose.yaw)*15);
  ctx.stroke();

  setTx("mapInfo",`${App.mapW}×${App.mapH} · ${App.mapRes} ม./ช่อง`+
    (App.mapping ? " · ● กำลังสร้าง" : ""));
}
