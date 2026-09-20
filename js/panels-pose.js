"use strict";
const RP={yaw:0.35,pitch:0.12,zoom:1,drag:null,zmin:0.5,zmax:2.5,home:{yaw:0.35,pitch:0.12,zoom:1}};
const X2Pose={views:new Map(),geometries:new Map(),loading:null,loaded:0,error:'',received:0,positions:{},times:{},unknown:[],messageError:'',base:null,baseOrigin:null,baseAt:0};
const X2Moving=X2Model.joints.filter(j=>j.type!=='fixed');
const X2Names=new Set(X2Moving.map(j=>j.name));
function resetRobotPose(){
  X2Pose.received=0;X2Pose.positions={};X2Pose.times={};X2Pose.messageError='';X2Pose.base=null;X2Pose.baseOrigin=null;X2Pose.baseAt=0;
  for(const view of X2Pose.views.values())view.angles={};
}
// AIMDK published body-group order, verified against the vendor joint-control reference.
const X2JointGroups={
  jointArms:['left','right'].flatMap(side=>['shoulder_pitch','shoulder_roll','shoulder_yaw','elbow','wrist_yaw','wrist_pitch','wrist_roll'].map(n=>side+'_'+n+'_joint')),
  jointLegs:['left','right'].flatMap(side=>['hip_pitch','hip_roll','hip_yaw','knee','ankle_pitch','ankle_roll'].map(n=>side+'_'+n+'_joint')),
  jointWaist:['waist_yaw_joint','waist_pitch_joint','waist_roll_joint'],jointHead:['head_yaw_joint','head_pitch_joint']
};
function decodeRobotJoints(m,role='joints'){
  let names=m.name,positions=m.position;
  if(Array.isArray(m.joints)){
    if(m.state?.value===4)throw Error('Robot joint group reports disconnected');
    const order=X2JointGroups[role];
    names=m.joints.map((j,i)=>{
      const n=typeof j.name==='string'?j.name:'';
      if(X2Names.has(n))return n;
      if(X2Names.has(n+'_joint'))return n+'_joint';
      // Ordered fallback only for a documented group, exact expected length and unnamed/unqualified names.
      if(order&&(m.joints.length===order.length||(role==='jointHead'&&m.joints.length===1))&&(!n||order[i].endsWith('_'+n+'_joint')))return order[i];
      return n;
    });positions=m.joints.map(j=>j.position);
  }
  if(!Array.isArray(names)||!Array.isArray(positions)||names.length!==positions.length)throw Error('Expected named joint positions in radians');
  const known=[],unknown=[];
  for(let i=0;i<names.length;i++){
    const name=X2Names.has(names[i])?names[i]:names[i]+'_joint';
    if(!X2Names.has(name)){unknown.push(names[i]);continue;}
    if(!Number.isFinite(positions[i]))throw Error('Invalid joint position; frame rejected');
    known.push([name,positions[i]]);
  }
  if(!known.length)throw Error('No joint names match the v1.3.0 URDF');
  return {known,unknown};
}
for(const role of ['joints',...Object.keys(X2JointGroups)])Bus.on(T[role],m=>{
  if(m.__mock||RobotProfiles.id!=='x2')return;
  try{
    const {known,unknown}=decodeRobotJoints(m,role);
    for(const [name,value] of known){X2Pose.positions[name]=value;X2Pose.times[name]=now();}
    X2Pose.received=now();X2Pose.unknown=unknown;X2Pose.messageError='';
  }catch(e){X2Pose.messageError=e.message;}
});
Bus.on(T.basePose,m=>{
  if(App.sim||RobotProfiles.id!=='x2')return;
  if(!['base_link','pelvis'].includes(m.child_frame_id))return;
  const p=m.pose?.pose?.position,q=m.pose?.pose?.orientation;
  if(!p||!q||![p.x,p.y,p.z,q.x,q.y,q.z,q.w].every(Number.isFinite)||Math.hypot(q.x,q.y,q.z,q.w)<0.001)return;
  X2Pose.base={p,q};X2Pose.baseOrigin??={...p};X2Pose.baseAt=now();
});
function loadX2Meshes(){
  if(X2Pose.loading)return X2Pose.loading;
  X2Pose.loading=(async()=>{
    // Sequential loading limits peak memory while parsing the full CAD meshes.
    for(const asset of X2Model.meshes){
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src='assets/x2-ultra-v1.3.0/'+asset.name+'.js';
        script.onload=()=>{script.remove();resolve();};script.onerror=()=>{script.remove();reject(Error('Could not load '+asset.name));};document.head.append(script);
      });
      const packed=window.X2MeshData[asset.name];
      const p=b64bytes(packed.position),i=b64bytes(packed.index);
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(p.buffer),3));
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(i.buffer),1));geometry.computeVertexNormals();geometry.computeBoundingSphere();
      X2Pose.geometries.set(asset.name,geometry);delete window.X2MeshData[asset.name];X2Pose.loaded++;
    }
  })().catch(e=>{X2Pose.error=e.message;log('X2 model: '+e.message,'e');});
  return X2Pose.loading;
}
function urdfOrigin(group,item){group.position.fromArray(item.xyz);group.quaternion.setFromEuler(new THREE.Euler(...item.rpy,'ZYX'));}
function createX2View(cv){
  const renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setClearColor(0x090d18);renderer.outputColorSpace=THREE.SRGBColorSpace;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(37,1,0.02,100);camera.up.set(0,0,1);
  scene.add(new THREE.HemisphereLight(0xeaf1ff,0x52576e,2.5));
  const key=new THREE.DirectionalLight(0xffffff,3);key.position.set(3,-2,5);scene.add(key);
  const rim=new THREE.DirectionalLight(0xa9b9ff,2);rim.position.set(-2,3,3);scene.add(rim);
  const root=new THREE.Group(),links=new Map(),joints=new Map();scene.add(root);
  for(const link of X2Model.links){
    const group=new THREE.Group();group.name=link.name;links.set(link.name,group);
    for(const visual of link.visuals){
      const material=new THREE.MeshStandardMaterial({color:new THREE.Color(...visual.color.slice(0,3)),roughness:0.62,metalness:0.14});
      const mesh=new THREE.Mesh(X2Pose.geometries.get(visual.mesh),material);urdfOrigin(mesh,visual);mesh.scale.fromArray(visual.scale);group.add(mesh);
    }
  }
  const children=new Set();
  for(const j of X2Model.joints){
    const origin=new THREE.Group(),motion=new THREE.Group();urdfOrigin(origin,j);origin.add(motion);motion.add(links.get(j.child));links.get(j.parent).add(origin);children.add(j.child);
    if(j.type!=='fixed')joints.set(j.name,{node:motion,axis:new THREE.Vector3(...j.axis).normalize(),type:j.type});
  }
  for(const [name,link] of links)if(!children.has(name))root.add(link);
  root.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(root);const lift=-box.min.z;root.position.z=lift;
  const height=box.max.z-box.min.z;
  const grid=new THREE.GridHelper(6,30,0x414970,0x202941);grid.rotation.x=Math.PI/2;grid.position.z=-0.005;scene.add(grid);
  const view={renderer,scene,camera,root,joints,links,lift,height,angles:{},last:now(),drawAt:0};X2Pose.views.set(cv,view);return view;
}
function demoJointPositions(){
  const out={},g=Mock.gesture,t=Mock.t;
  // Illustrative joint-space previews only; these are not vendor motion trajectories.
  if(!g)return out;
  const phase=clamp((t-Mock.gestureT)/3.2,0,1),s=Math.sin(phase*Math.PI),wave=Math.sin(phase*Math.PI*6);
  if(g===4001)out.head_pitch_joint=0.35*s*wave;
  else if(g===4002)out.head_yaw_joint=0.6*s*wave;
  else if(g===3001)out.waist_pitch_joint=0.35*s;
  else{
    out.right_shoulder_pitch_joint=-1.2*s;out.right_elbow_joint=-0.7*s+0.25*s*wave;
    if([1008,3015,3008,3004,3013,3014].includes(g)){out.left_shoulder_pitch_joint=-1.2*s;out.left_elbow_joint=-0.7*s-0.25*s*wave;}
    if([3013,3014].includes(g)){out.waist_yaw_joint=0.18*s*wave;out.left_knee_joint=0.25*s*(1+wave);out.right_knee_joint=0.25*s*(1-wave);}
  }
  return out;
}
function poseStatus(text,ok=false){
  const tag=document.getElementById('urdfTag');if(tag){tag.textContent=text;tag.className='tag '+(ok?'ok':'');}
  const state=P('poseState');if(state)state.textContent=text;
}
function drawPose(){
  const cv=P('pose');if(!cv)return;
  if(RobotProfiles.id!=='x2'){
    cv.style.visibility='hidden';poseStatus('A2 model not supplied');return;
  }
  cv.style.visibility='visible';
  if(X2Pose.error){poseStatus('Model error: '+X2Pose.error);return;}
  if(X2Pose.loaded!==X2Model.meshes.length){loadX2Meshes();poseStatus('Loading X2 Ultra · '+X2Pose.loaded+'/'+X2Model.meshes.length+' meshes');return;}
  let view=X2Pose.views.get(cv);
  if(!view){try{view=createX2View(cv);}catch(e){X2Pose.error='WebGL unavailable: '+e.message;poseStatus(X2Pose.error);return;}}
  const time=now(),dt=Math.min(time-view.last,0.1);if(time-view.drawAt<1/30)return;view.last=time;view.drawAt=time;
  const target=App.sim?demoJointPositions():X2Pose.positions;
  for(const [name,joint] of view.joints){
    const value=target[name]??0,old=view.angles[name]??value;
    const valueNow=App.sim||time-(X2Pose.times[name]||0)<1.5?old+(value-old)*(1-Math.exp(-dt/0.045)):value;
    view.angles[name]=valueNow;
    if(joint.type==='prismatic')joint.node.position.copy(joint.axis).multiplyScalar(valueNow);
    else joint.node.quaternion.setFromAxisAngle(joint.axis,valueNow);
  }
  view.root.position.set(0,0,view.lift);view.root.quaternion.identity();
  if(!App.sim&&X2Pose.base){
    const {p,q}=X2Pose.base,o=X2Pose.baseOrigin;
    view.root.position.set(p.x-o.x,p.y-o.y,view.lift+p.z-o.z);view.root.quaternion.set(q.x,q.y,q.z,q.w).normalize();
  }
  const focus=view.root.position.clone();focus.z+=view.height*0.5-view.lift;
  const distance=view.height*2.25/RP.zoom,azimuth=RP.yaw,elevation=clamp(0.12+RP.pitch,-0.8,1.25);
  view.camera.position.set(focus.x+distance*Math.cos(azimuth)*Math.cos(elevation),focus.y+distance*Math.sin(azimuth)*Math.cos(elevation),focus.z+distance*Math.sin(elevation));view.camera.lookAt(focus);
  const width=Math.max(1,cv.clientWidth),height=Math.max(1,Math.round(width*0.85));
  if(cv._viewWidth!==width){view.renderer.setSize(width,height,false);cv._viewWidth=width;view.camera.aspect=width/height;view.camera.updateProjectionMatrix();}
  view.renderer.render(view.scene,view.camera);
  const fresh=Object.values(X2Pose.times).filter(t=>time-t<1.5).length;
  if(App.sim)poseStatus('X2 Ultra v1.3.0 · simulated preview');
  else if(X2Pose.messageError)poseStatus(X2Pose.messageError);
  else if(!X2Pose.received)poseStatus('X2 Ultra v1.3.0 · waiting for joint states');
  else if(!fresh)poseStatus('Joint data stale · last pose held');
  else poseStatus('X2 Ultra · '+fresh+'/'+X2Moving.length+' joints live',fresh===X2Moving.length);
}
