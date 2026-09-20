"use strict";
function quatToRPY(q){return {yaw:Math.atan2(2*(q.w*q.z+q.x*q.y),1-2*(q.y*q.y+q.z*q.z))};}
function reflectConn(){
  const el=$("#sConn");el.textContent="SOC1: "+(ros.connected?"online":"offline")+" · SOC0: "+(rosSoc0.connected?"online":App.cfg.soc0?"offline":"off");
  el.className="spill "+(ros.connected||rosSoc0.connected?"ok":"bad");
}
Prefs.load();RobotProfiles.load();RobotProfiles.init();
$("#cfgUrl").value=App.cfg.url;$("#cfgThrottle").value=App.cfg.throttle;$("#cfgMaxPts").value=App.cfg.maxPts;$("#cfgRetry").checked=App.cfg.autoRetry;
for(const b of Object.values(Bridges)) b.onstate=()=>{reflectConn();discover();};
$("#setBtn").onclick=()=>$("#setModal").classList.add("on");
$("#topicsBtn").onclick=()=>{renderDisc();$("#discModal").classList.add("on");};
$("#discFilter").oninput=renderDisc;$("#discRefresh").onclick=discover;
$("#cfgConnect").onclick=()=>{connectBridges();$("#setModal").classList.remove("on");};
$("#cfgDisconnect").onclick=()=>{App.cfg.autoRetry=false;Prefs.save();$("#cfgRetry").checked=false;ros.close();rosSoc0.close();clearSensorState();App.discovered=[];reflectTopicCount();reflectConn();};
$("#cfgRetry").onchange=e=>{App.cfg.autoRetry=e.target.checked;Prefs.save();};
$$("[data-close]").forEach(b=>b.onclick=()=>b.closest(".modal").classList.remove("on"));
$$(".modal").forEach(m=>m.onclick=e=>{if(e.target===m)m.classList.remove("on");});
document.addEventListener("keydown",e=>{if(e.key==="Escape")$$(".modal").forEach(m=>m.classList.remove("on"));});
$("#pcH").onclick=()=>{PC.mode="h";$("#pcH").classList.add("on");$("#pcR").classList.remove("on");};
$("#pcR").onclick=()=>{PC.mode="r";$("#pcR").classList.add("on");$("#pcH").classList.remove("on");};
$("#pcSpin").onchange=e=>PC.spin=e.target.checked;bindOrbit($("#pc3d"),PC);
setInterval(()=>{
  if(App.cfg.autoRetry) for(const [b,url] of [[ros,App.cfg.url],[rosSoc0,App.cfg.soc0]]) if(url&&!b.connected&&b.ws?.readyState!==0){b.quiet=true;b.connect(url);}
},10000);
setInterval(()=>{
  if($("#discModal").classList.contains("on")&&!$("#topicBindings").contains(document.activeElement))renderDisc();
},1500);
let lastDraw=0;
function frame(t){
  if(t-lastDraw>66){
    lastDraw=t;drawLidar2D();drawPC();drawMap();
    $("#navHealth").textContent="LiDAR: "+(App.cloudAt&&now()-App.cloudAt<2?App.cloud.length+" points · "+Bus.hz(T.lidar).toFixed(1)+" delivered Hz":App.cloudError||"waiting / stale")+" · Map: "+(App.mapGrid?"last received "+(now()-App.mapAt).toFixed(1)+" s ago":"no OccupancyGrid received");
    $("#navPose").textContent=App.poseAt?"Odometry ("+App.poseFrame+"): "+App.pose.x.toFixed(2)+", "+App.pose.y.toFixed(2)+" m · age "+(now()-App.poseAt).toFixed(1)+" s":"Odometry: waiting";
  }
  requestAnimationFrame(frame);
}
if(App.cfg.url)ros.connect(App.cfg.url);if(App.cfg.soc0)rosSoc0.connect(App.cfg.soc0);reflectConn();requestAnimationFrame(frame);
