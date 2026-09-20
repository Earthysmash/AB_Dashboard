"use strict";
class RosBridge {
  constructor(source="soc1"){
    this.source=source; this.ws=null; this.id=0; this.pending=new Map(); this.subs=new Set();
    this.routes=new Map(); this.connected=false; this.onstate=()=>{}; this.quiet=false;
  }
  connect(url){
    this.close();
    if(!url) return;
    let ws;
    try{ const u=new URL(url); if(!["ws:","wss:"].includes(u.protocol)) throw Error("Use ws:// or wss://"); ws=new WebSocket(url); }
    catch(e){ log(this.source+": "+e.message,"e"); this.onstate(false); return; }
    this.ws=ws;
    ws.onopen=()=>{ if(this.ws!==ws) return; this.connected=true; this.quiet=false; log(this.source+" connected","s"); this.onstate(true); };
    ws.onclose=()=>{ if(this.ws!==ws) return; this.connected=false; this.subs.clear(); this.rejectPending(); this.onstate(false); };
    ws.onerror=()=>{ if(!this.quiet) log(this.source+": rosbridge unavailable — check address, server and network","e"); };
    ws.onmessage=ev=>{
      if(this.ws!==ws) return;
      let m; try{ m=JSON.parse(ev.data); }catch{ return; }
      if(m.op==="publish"){
        const targets=this.routes.get(m.topic);
        // Only current subscriptions may feed panels; late packets cannot overwrite a new binding.
        if(this.subs.has(m.topic)){
          Bus.emit(this.source+":"+m.topic,m.msg,"live");
          for(const t of targets||[]) Bus.emit(t,m.msg,"live");
        }
      }else if(m.op==="service_response"){
        const p=this.pending.get(m.id);
        if(p){ clearTimeout(p.timer); this.pending.delete(m.id); m.result===false?p.rej(m.values):p.res(m.values); }
      }else if(m.op==="status"&&m.level==="error") log(this.source+": "+m.msg,"e");
    };
  }
  rejectPending(){ for(const p of this.pending.values()){ clearTimeout(p.timer); p.rej({message:"Connection closed"}); } this.pending.clear(); }
  close(){
    const ws=this.ws; this.ws=null; this.connected=false;
    if(ws){ ws.onopen=ws.onmessage=ws.onclose=ws.onerror=null; try{ws.close();}catch{} }
    this.subs.clear(); this.routes.clear(); this.rejectPending();
  }
  send(o){ if(!this.connected||this.ws?.readyState!==1) return false; this.ws.send(JSON.stringify(o)); return true; }
  subscribe(topic,type,throttle=100,target=topic){
    const routes=this.routes.get(topic)||new Set(); routes.add(target); this.routes.set(topic,routes);
    if(this.subs.has(topic)||!this.connected) return;
    if(this.send({op:"subscribe",id:"s"+(++this.id),topic,type,throttle_rate:throttle,queue_length:1,compression:"none"})) this.subs.add(topic);
  }
  unsubscribeAll(){ for(const topic of this.subs) this.send({op:"unsubscribe",topic}); this.subs.clear(); this.routes.clear(); }
  advertise(topic,type){ if(typeof RobotProfiles!=="undefined"&&!RobotProfiles.canCommand()) return false; return this.send({op:"advertise",topic,type}); }
  publish(topic,msg){ if(typeof RobotProfiles!=="undefined"&&!RobotProfiles.canCommand()) return false; return this.send({op:"publish",topic,msg}); }
  call(service,type,args={}){
    return new Promise((res,rej)=>{
      if(!this.connected) return rej({message:"Not connected"});
      const id="c"+(++this.id),timer=setTimeout(()=>{this.pending.delete(id);rej({message:"Service timeout: "+service});},8000);
      this.pending.set(id,{res,rej,timer}); this.send({op:"call_service",id,service,type,args});
    });
  }
  topics(){ return this.call("/rosapi/topics","rosapi_msgs/srv/Topics"); }
}
const ros=new RosBridge("soc1");
const rosSoc0=new RosBridge("soc0");
const Bridges={soc1:ros,soc0:rosSoc0};
