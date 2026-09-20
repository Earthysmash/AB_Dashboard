const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const ctx=vm.createContext({Uint8Array,Float32Array,DataView,Number,Math,Array,Error,b64bytes:s=>Uint8Array.from(Buffer.from(s,'base64'))});
vm.runInContext(readFileSync(require('node:path').join(__dirname,'../js/sensor-decoders.js'),'utf8'),ctx);
const depth=Buffer.alloc(12);depth.writeUInt16BE(1000,0);depth.writeUInt16BE(0,2);depth.writeUInt16BE(2500,6);depth.writeUInt16BE(4000,8);
assert.deepEqual(Array.from(ctx.decodeDepth({width:2,height:2,step:6,encoding:'16UC1',is_bigendian:1,data:depth.toString('base64')}).data),[1000,0,2500,4000]);
const floats=Buffer.alloc(16);floats.writeFloatLE(1.5,0);floats.writeFloatLE(NaN,4);floats.writeFloatLE(Infinity,8);floats.writeFloatLE(-1,12);
assert.deepEqual(Array.from(ctx.decodeDepth({width:4,height:1,step:16,encoding:'32FC1',is_bigendian:0,data:[...floats]}).data),[1500,0,0,0]);
assert.throws(()=>ctx.decodeDepth({width:2,height:2,step:6,encoding:'16UC1',data:[0]}),/truncated/);
assert.throws(()=>ctx.decodeDepth({encoding:'rgb8'}),/Unsupported/);
for(const datatype of [7,8]){
  const size=datatype===7?4:8,point_step=size*3,row_step=point_step+8;
  const b=Buffer.alloc(row_step*2);[1,2,3,4,5,6].forEach((n,i)=>b[datatype===7?'writeFloatBE':'writeDoubleBE'](n,Math.floor(i/3)*row_step+(i%3)*size));
  const m={width:1,height:2,point_step,row_step,is_bigendian:true,fields:['x','y','z'].map((name,i)=>({name,offset:i*size,datatype})),data:[...b]};
  assert.equal(JSON.stringify(ctx.decodeCloud(m)),JSON.stringify([[1,2,3],[4,5,6]]));
  assert.equal(ctx.decodeCloud(m,1).length,1);
  assert.throws(()=>ctx.decodeCloud({...m,data:[0]}),/truncated/);
}
const scan=ctx.decodeScan({angle_min:0,angle_increment:Math.PI/2,range_min:0.1,range_max:10,ranges:[1,2,null,Infinity,0,20]});
assert.equal(scan.length,2);assert.equal(scan[0][0],1);assert.ok(Math.abs(scan[1][1]-2)<1e-6);
console.log('PASS: depth units, invalid values, padding, endianness, truncated data, FLOAT32/FLOAT64 clouds, sampling and LaserScan');
