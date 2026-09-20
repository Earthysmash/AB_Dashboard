// Generate browser-native mesh assets from the supplied URDF; no mesh simplification.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const xml=require(process.env.XML_JS_MODULE||'xml-js');
const source=path.resolve(process.argv[2]),dest=path.resolve(__dirname,'../assets/x2-ultra-v1.3.0');
fs.mkdirSync(dest,{recursive:true});
const raw=fs.readFileSync(path.join(source,'x2_ultra.urdf'),'utf8'),robot=xml.xml2js(raw,{compact:true}).robot;
const list=x=>x?(Array.isArray(x)?x:[x]):[];
const vec=(s,d='0 0 0')=>(s||d).split(/\s+/).map(Number);
const origin=o=>({xyz:vec(o?._attributes?.xyz),rpy:vec(o?._attributes?.rpy)});
const assets=new Map();
const links=list(robot.link).map(l=>({name:l._attributes.name,visuals:list(l.visual).map(v=>{
 const file=v.geometry?.mesh?._attributes?.filename;if(!file)throw Error('Unsupported visual geometry');
 const key=path.basename(file);if(!assets.has(key))assets.set(key,fs.readFileSync(path.join(source,file)));
 return {...origin(v.origin),mesh:key,scale:vec(v.geometry.mesh._attributes.scale,'1 1 1'),color:vec(v.material?.color?._attributes?.rgba,'0.7 0.73 0.78 1')};
})}));
const joints=list(robot.joint).map(j=>({name:j._attributes.name,type:j._attributes.type,parent:j.parent._attributes.link,child:j.child._attributes.link,...origin(j.origin),axis:vec(j.axis?._attributes?.xyz,'1 0 0'),lower:Number(j.limit?._attributes?.lower??-Infinity),upper:Number(j.limit?._attributes?.upper??Infinity)}));
let total=0;
const manifest=[];
for(const [key,data] of assets){
 const count=data.readUInt32LE(80);if(data.length!==84+count*50)throw Error('Non-binary STL '+key);
 const vertices=[],indices=[],seen=new Map();
 for(let t=0;t<count;t++)for(let v=0;v<3;v++){
  const o=84+t*50+12+v*12,xyz=[data.readFloatLE(o),data.readFloatLE(o+4),data.readFloatLE(o+8)];
  const k=xyz.join(',');let i=seen.get(k);if(i===undefined){i=vertices.length/3;seen.set(k,i);vertices.push(...xyz);}indices.push(i);
 }
 const position=Buffer.from(new Float32Array(vertices).buffer).toString('base64'),index=Buffer.from(new Uint32Array(indices).buffer).toString('base64');
 fs.writeFileSync(path.join(dest,key+'.js'),'window.X2MeshData=window.X2MeshData||{};window.X2MeshData['+JSON.stringify(key)+']='+JSON.stringify({position,index})+';\n');
 total+=count;manifest.push({name:key,triangles:count,vertices:vertices.length/3,sha256:crypto.createHash('sha256').update(data).digest('hex')});
}
const model={version:'1.3.0',name:'X2 Ultra',links,joints,meshes:manifest};
fs.writeFileSync(path.join(dest,'model.js'),'window.X2Model='+JSON.stringify(model)+';\n');
fs.writeFileSync(path.join(dest,'x2_ultra.urdf'),raw);
console.log({links:links.length,joints:joints.length,meshes:assets.size,triangles:total});
