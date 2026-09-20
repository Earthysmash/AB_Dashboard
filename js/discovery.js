"use strict";
const ROLES={
  joints:["Robot joints (named / all)",["sensor_msgs/msg/JointState","aimdk_msgs/msg/JointStateArray"],33],
  jointArms:["X2 arms",["aimdk_msgs/msg/JointStateArray"],33],
  jointLegs:["X2 legs",["aimdk_msgs/msg/JointStateArray"],33],
  jointWaist:["X2 waist",["aimdk_msgs/msg/JointStateArray"],33],
  jointHead:["X2 head",["aimdk_msgs/msg/JointStateArray"],33],
  basePose:["Robot base pose (optional)",["nav_msgs/msg/Odometry"],50],
  camRGB:["Front RGB",["sensor_msgs/msg/CompressedImage"],33],
  camCenter:["Centre RGB",["sensor_msgs/msg/CompressedImage"],33],
  camRear:["Rear RGB",["sensor_msgs/msg/CompressedImage"],33],
  camSL:["Stereo left",["sensor_msgs/msg/CompressedImage"],33],
  camSR:["Stereo right",["sensor_msgs/msg/CompressedImage"],33],
  depth:["Depth (raw)",["sensor_msgs/msg/Image"],100],
  lidar:["LiDAR",["sensor_msgs/msg/PointCloud2","sensor_msgs/msg/LaserScan"],100],
  map:["SLAM map",["nav_msgs/msg/OccupancyGrid"],500],
  odom:["Odometry",["nav_msgs/msg/Odometry"],100],
  imu:["IMU",["sensor_msgs/msg/Imu","aimdk_msgs/msg/ImuState"],100],
  pmu:["Battery",[],1000]
};
const topicKey=d=>d.source+":"+d.name;
const normalType=t=>t.includes("/msg/")?t:t.replace("/","/msg/");
function eligible(role,d){ return ROLES[role][1].includes(normalType(d.type)) || (RobotProfiles.id==="x2"&&d.name===T[role]&&["imu","pmu","joints"].includes(role)); }
function bindingFor(role){
  const saved=RobotProfiles.current().bindings||{};
  if(Object.prototype.hasOwnProperty.call(saved,role)) return App.discovered.find(d=>topicKey(d)===saved[role]&&eligible(role,d));
  if(role.startsWith("joint")&&role!=="joints"&&bindingFor("joints"))return;
  const choices=App.discovered.filter(d=>eligible(role,d) && (role!=="joints"||![T.jointArms,T.jointLegs,T.jointWaist,T.jointHead].includes(d.name)));
  const exact=choices.filter(d=>d.name===T[role]);
  if(exact.length===1) return exact[0];
  // Never choose arbitrarily between cameras, sources or depth/color image topics.
  if(["lidar","map","odom","imu","joints"].includes(role)&&choices.length===1) return choices[0];
}
let discoveryRun=0;
async function discover(){
  if(App.sim){renderDisc();return;}
  const run=++discoveryRun;
  const results=await Promise.all(Object.entries(Bridges).map(async([source,b])=>{
    const ws=b.ws;
    if(!b.connected) return [];
    try{const r=await b.topics(); if(b.ws!==ws) return [];
      return (r.topics||[]).map((name,i)=>({source,name,type:(r.types||[])[i]||"?"}));
    }catch(e){log(source+": topic discovery failed: "+(e.message||JSON.stringify(e)),"e"); return [];}
  }));
  if(run!==discoveryRun||App.sim) return;
  App.discovered=results.flat().sort((a,b)=>topicKey(a).localeCompare(topicKey(b)));
  autoSubscribe(); renderDisc(); reflectTopicCount();
}
function autoSubscribe(){
  const nav=document.body.dataset.page==="navigation";
  const wanted=Object.keys(ROLES).filter(r=>nav?["lidar","map","odom"].includes(r):!["lidar","map","odom"].includes(r));
  for(const [source,b] of Object.entries(Bridges)){
    const desired=wanted.map(role=>({role,d:bindingFor(role)})).filter(x=>x.d?.source===source);
    const signature=JSON.stringify([App.cfg.throttle,desired.map(x=>[x.role,x.d.name,x.d.type])]);
    if(signature===b.signature&&b.subs.size) continue;
    b.unsubscribeAll(); b.signature=signature;
    for(const {role,d} of desired) b.subscribe(d.name,d.type,((role.startsWith("joint")||role==="basePose")?ROLES[role][2]:Math.max(ROLES[role][2],App.cfg.throttle)),T[role]);
  }
}
function reflectTopicCount(){ const el=$("#sTopics"); if(el) el.textContent=App.discovered.length+" discovered"; }
function renderBindings(){
  const box=$("#topicBindings"); if(!box) return;
  const nav=document.body.dataset.page==="navigation";
  box.innerHTML="";
  for(const [role,[label]] of Object.entries(ROLES)){
    if(nav?!["lidar","map","odom"].includes(role):["lidar","map","odom"].includes(role)) continue;
    const row=document.createElement("label");row.className="binding-row";row.append(label);
    const select=document.createElement("select");select.setAttribute("aria-label",label+" topic");
    const saved=RobotProfiles.current().bindings||{},active=bindingFor(role);
    select.add(new Option("Automatic (only an unambiguous match)","auto"));
    select.add(new Option("Disabled / no topic",""));
    const matches=App.discovered.filter(d=>eligible(role,d));
    for(const d of matches) select.add(new Option(d.source.toUpperCase()+" · "+d.name,topicKey(d)));
    const value=Object.prototype.hasOwnProperty.call(saved,role)?saved[role]:"auto";
    if(value&&value!=="auto"&&!matches.some(d=>topicKey(d)===value)) select.add(new Option("Unavailable · "+value,value));
    select.value=value;
    select.onchange=()=>{
      const bindings=RobotProfiles.current().bindings||(RobotProfiles.current().bindings={});
      if(select.value==="auto") delete bindings[role]; else bindings[role]=select.value;
      RobotProfiles.save(); clearSensorState(role);autoSubscribe();renderDisc();
    };
    const status=document.createElement("small");status.textContent=active?active.source.toUpperCase()+" · "+active.name:"No binding — select a compatible topic";
    row.append(select,status);box.append(row);
  }
}
function renderDisc(){
  const filter=$("#discFilter"); if(!filter) return;
  const f=filter.value.toLowerCase();
  $("#discCount").textContent=App.discovered.length;
  $("#discBody").innerHTML=App.discovered.filter(d=>(topicKey(d)+" "+d.type).toLowerCase().includes(f)).map(d=>{
    const hz=Bus.hz(topicKey(d)),used=Bridges[d.source].subs.has(d.name);
    return '<tr><td class="m">'+esc(d.source.toUpperCase()+" · "+d.name)+'</td><td class="m">'+esc(d.type)+'</td><td>'+ (used?(hz>0?hz.toFixed(1):"Waiting / stale"):"Not subscribed")+'</td><td>'+(used?"Subscribed":"—")+'</td></tr>';
  }).join("")||'<tr><td colspan="4">No discovered topics. Connect a bridge, then refresh.</td></tr>';
  renderBindings();
}
