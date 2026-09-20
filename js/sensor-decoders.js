"use strict";
// Pure ROS message decoders. Output depth is millimetres for the existing view.
function sensorBytes(data){
  if(typeof data === "string") return b64bytes(data);
  if(data instanceof Uint8Array) return data;
  if(Array.isArray(data)) return Uint8Array.from(data);
  throw new Error("Expected base64 or a byte array");
}
function decodeDepth(m){
  const size=m.encoding==="16UC1" ? 2 : m.encoding==="32FC1" ? 4 : 0;
  if(!size) throw new Error("Unsupported depth encoding: "+m.encoding+" (use raw 16UC1 or 32FC1)");
  const w=m.width,h=m.height,step=m.step;
  const bytes=sensorBytes(m.data);
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||!Number.isInteger(step)||step<w*size||bytes.length<step*h)
    throw new Error("Invalid or truncated depth image");
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), out=new Float32Array(w*h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const o=y*step+x*size;
    const d=size===2 ? dv.getUint16(o,!m.is_bigendian) : dv.getFloat32(o,!m.is_bigendian)*1000;
    out[y*w+x]=Number.isFinite(d)&&d>0 ? d : 0;
  }
  return {width:w,height:h,data:out};
}
function decodeCloud(m,maxPoints=14000){
  const fields=["x","y","z"].map(n=>(m.fields||[]).find(f=>f.name===n));
  const w=m.width,h=m.height,step=m.point_step,row=m.row_step,bytes=sensorBytes(m.data);
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<0||h<0||!Number.isInteger(step)||step<=0||!Number.isInteger(row)||row<w*step||bytes.length<row*h)
    throw new Error("Invalid or truncated PointCloud2 layout");
  for(const f of fields) if(!f||![7,8].includes(f.datatype)||!Number.isInteger(f.offset)||f.offset<0||f.offset+(f.datatype===7?4:8)>step)
    throw new Error("PointCloud2 requires FLOAT32/FLOAT64 x, y, z fields");
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),out=[];
  const stride=Math.max(1,Math.ceil(w*h/Math.max(1,maxPoints)));
  for(let i=0;i<w*h;i+=stride){
    const o=Math.floor(i/w)*row+(i%w)*step;
    const p=fields.map(f=>f.datatype===7?dv.getFloat32(o+f.offset,!m.is_bigendian):dv.getFloat64(o+f.offset,!m.is_bigendian));
    if(p.every(Number.isFinite)) out.push(p);
  }
  return out;
}
function decodeScan(m,maxPoints=14000){
  if(!Array.isArray(m.ranges)||!Number.isFinite(m.angle_min)||!Number.isFinite(m.angle_increment)) throw new Error("Invalid LaserScan");
  const out=[],stride=Math.max(1,Math.ceil(m.ranges.length/maxPoints));
  for(let i=0;i<m.ranges.length;i+=stride){
    const r=m.ranges[i],a=m.angle_min+i*m.angle_increment;
    if(Number.isFinite(r)&&r>0&&r>=m.range_min&&r<=m.range_max) out.push([r*Math.cos(a),r*Math.sin(a),0]);
  }
  return out;
}
