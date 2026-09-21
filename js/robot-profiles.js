"use strict";
const RobotProfiles={
  id:"x2", data:{},
  load(){
    try{ this.id=localStorage.getItem("agibot.robot")==="a2"?"a2":"x2"; this.data=JSON.parse(localStorage.getItem("agibot.profiles")||"{}"); }catch{this.data={};}
    if(!this.data||typeof this.data!=="object") this.data={};
    if(!this.data[this.id]) this.data[this.id]={url:this.id==="x2"?App.cfg.url:"",soc0:"",bindings:{}};
    const p=this.data[this.id]; App.cfg.url=p.url||""; App.cfg.soc0=p.soc0||"";
    if(this.id==="a2"){
      // Old A2 bindings used X2 slot names. Require explicit rebinding once.
      if(p.cameraSchema!==2){
        p.bindings=p.bindings||{};
        for(const role of ["camRGB","camCenter","camRear","camSL","camSR"]) delete p.bindings[role];
        p.cameraSchema=2;
      }
      const slots=[
        ["camRGB","หัวด้านหน้า · RGB-D","head_front"],
        ["camCenter","หน้าอกกลาง · Interactive","interactive"],
        ["camRear","เอวด้านหน้า · RGB-D","waist_front"],
        ["camSL","หน้าอกซ้าย · Fisheye","chest_left"],
        ["camSR","หน้าอกขวา · Fisheye","chest_right"]
      ];
      slots.forEach(([role,name,key],i)=>{
        T[role]="/dashboard/a2/"+key+"/image/compressed";
        Object.assign(CAMS[i],{name,topic:T[role]});
        ROLES[role][0]=name;
      });
      T.depth="/aima/hal/rgbd_camera/head_front/depth";
      T.lidar="/aima/hal/lidar/neck/pointcloud";
      T.imu="/body_drive/imu/data";
      this.save();
    }
  },
  current(){return this.data[this.id];},
  save(){
    Object.assign(this.current(),{url:App.cfg.url,soc0:App.cfg.soc0||""});
    try{localStorage.setItem("agibot.robot",this.id);localStorage.setItem("agibot.profiles",JSON.stringify(this.data));}catch{}
  },
  canCommand(){return this.id==="x2" && document.body.dataset.page!=="navigation";},
  init(){
    const el=$("#robotModel"); if(!el) return; el.value=this.id;
    el.onchange=()=>{ this.save(); try{localStorage.setItem("agibot.robot",el.value);}catch{}; ros.close();rosSoc0.close();location.reload(); };
    $("#cfgSoc0").value=App.cfg.soc0||"";
    document.querySelectorAll("[data-robot-name]").forEach(e=>e.textContent=this.id==="x2"?"X2 Ultra":"A2 Ultra");
    if(this.id==="a2"){
      const note=$("#a2CommandLink");if(note)note.hidden=false;
      const input=$("#chatIn");if(input){input.disabled=true;input.placeholder="ใช้ช่องคำสั่ง A2 ในหน้า Navigation";}
      const model=$("#urdfTag");if(model)model.textContent="A2 model not configured";}
    if(!this.canCommand()){
      document.querySelectorAll("#motionSw,#estopBtn,#gArm button,#gHead button,#gFace button,#poBtn,#chatSend").forEach(e=>e.disabled=true);
      const hint=$("#motionHint"); if(hint) hint.textContent="A2 topic inspection — command interface not configured";
    }
  }
};
function clearSensorState(role){
  if((!role||role.startsWith("joint")||role==="basePose")&&typeof resetRobotPose==="function")resetRobotPose();
  if(role){
    Bus.rate.delete(T[role]);
    if(role==="lidar"){App.cloud=[];App.cloudAt=0;App.cloudError="";}
    if(role==="depth"){App.depthBuf=null;App.depthAt=0;App.depthError="";}
    if(role==="map"){App.mapGrid=null;App.mapOrigin=null;App.mapFrame=null;}
    if(role==="odom"){App.pose={x:0,y:0,yaw:0};App.poseAt=0;}
    if(role==="imu")App.imu={w:1,x:0,y:0,z:0};
    if(role.startsWith("cam") && typeof camState!=="undefined"){
      const camera=CAMS.find(c=>c.topic===T[role]),v=camState[camera?.id]?.live;
      if(v){v.last=0;v.img.removeAttribute("src");}
    }
    return;
  }
  App.cloud=[]; App.cloudAt=0; App.depthBuf=null; App.depthAt=0;
  App.mapGrid=null; App.mapOrigin=null; App.mapFrame=null; App.mapping=false;
  App.imu={w:1,x:0,y:0,z:0};
  if(typeof camState!=="undefined") for(const c of Object.values(camState)){ const v=c.live;if(v){v.img.removeAttribute("src");v.img.style.display="none";v.cv.style.display="block";v.cv.getContext("2d").clearRect(0,0,v.cv.width,v.cv.height);v.last=0;} }
  App.pose={x:0,y:0,yaw:0}; App.poseAt=0; App.cloudError=App.depthError=""; Bus.rate.clear();
}
function connectBridges(){
  App.cfg.url=$("#cfgUrl").value.trim(); App.cfg.soc0=$("#cfgSoc0").value.trim();
  App.cfg.throttle=Math.max(0,Number($("#cfgThrottle").value)||100);
  App.cfg.maxPts=Math.max(100,Math.min(100000,Number($("#cfgMaxPts").value)||14000));
  App.cfg.autoRetry=true; const retry=$("#cfgRetry"); if(retry) retry.checked=true;
  RobotProfiles.save(); clearSensorState(); App.discovered=[];
  ros.connect(App.cfg.url); rosSoc0.connect(App.cfg.soc0); reflectConn();
}
