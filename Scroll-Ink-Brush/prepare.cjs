// Rebuild every test packet with bounded anonymous reads from the public bucket.
// Requires Node 24. Deliberately supports only the exact releases in manifest.json.
"use strict";
const fs = require("node:fs"), path = require("node:path");
const {deflateSync, inflateSync, zstdDecompressSync} = require("node:zlib");
const {createHash} = require("node:crypto");
const {setTimeout: delay} = require("node:timers/promises");
const assert = require("node:assert/strict");
const {base,range,tileEntry} = require("./tiles.js");
const catalog = require("./catalog.json"), manifest = require("./manifest.json");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const side=1024, N=side*side, expected={G:8,H:24,J:9,K:17};
const kinds = ["inklabels","supervision","validation"];

async function retry(call) {
  for(let attempt=0; ; attempt++) {
    try { return await call(); }
    catch (error) {
      if(attempt>=2 || error.name==="AssertionError")throw error;
      console.error("Retry",error.message);
      await delay(1000*(1+attempt));
    }
  }
}
async function labelFile(key,kind,leaf,source,hashes) {
  const id=[key,kind,leaf].join("/");
  const url=base+source.labels+"/"+kind+".zarr/0/"+leaf;
  const body=await retry(async()=>{
    const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(25000)});
    const size=Number(r.headers.get("content-length"));
    if(r.status!==200 || !(size>0 && size<=3000000)){
      await r.body?.cancel();
      throw Error("Unexpected label file: "+id);
    }
    const b=Buffer.from(await r.arrayBuffer());
    assert.equal(b.length,size);
    assert.equal(sha(b),hashes[id],id);
    return b;
  });
  return body;
}
function crc32c(bytes) {
  let v=0xffffffff;
  for (const b of bytes) {
    v^=b;
    for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0x82f63b78:0);
  }
  return (~v)>>>0;
}
// Blosc 1, one channel of uint8, bitshuffle, one Zstd stream per block.
// This path has also been checked against numcodecs 0.3.2 (JavaScript).
function decode(buf) {
  assert.equal(buf.readUInt32LE(0),0x01940102);
  const n=buf.readUInt32LE(4), size=buf.readUInt32LE(8);
  assert.equal(n,512*512);
  assert.equal(n%size,0);
  assert.equal(size%8,0);
  assert.equal(buf.readUInt32LE(12),buf.length);
  const out=Buffer.alloc(n);
  for(let k=0;k<n/size;k++) {
    const off=buf.readUInt32LE(16+4*k);
    const nb=buf.readUInt32LE(off);
    const compressed=buf.subarray(off+4,off+4+nb);
    const bits=nb===size?compressed:zstdDecompressSync(compressed,{maxOutputLength:size});
    assert.equal(bits.length,size);
    for(let i=0;i<size;i++) {
      let b=0;
      for(let bit=0;bit<8;bit++)b|=((bits[bit*(size/8)+(i>>3)]>>(i%8))&1)<<bit;
      assert(b===0 || b===255);
      out[k*size+i]=b&1;
    }
  }
  return out;
}
// The only shard spans the whole image. Retain compressed views in the index
// so excluded regions never need a full-resolution decoded canvas.
async function index(key,kind,s=catalog[key],hashes=manifest.arrays) {
  const desc=await labelFile(key,kind,"zarr.json",s,hashes);
  const a=JSON.parse(desc);
  assert.deepEqual(a.shape,[s.height,s.width]);
  assert.equal(a.data_type,"uint8");
  assert.equal(a.fill_value,0);
  const [ny,nx]=a.chunk_grid.configuration.chunk_shape.map(v=>v/512);
  assert(ny*512>=s.height && nx*512>=s.width);
  const c=a.codecs[0].configuration;
  assert.deepEqual(c.chunk_shape,[512,512]);
  assert.equal(c.index_location,"end");
  assert.equal(c.index_codecs[1].name,"crc32c");
  const blob=await labelFile(key,kind,"c/0/0",s,hashes);
  const offsets=blob.subarray(-ny*nx*16-4,-4);
  assert.equal(crc32c(offsets),blob.readUInt32LE(blob.length-4));
  const chunks=new Map();
  for(let i=0;i<ny*nx;i++) {
    const start=offsets.readBigUInt64LE(16*i), len=offsets.readBigUInt64LE(16*i+8);
    if(start===0xffffffffffffffffn && len===start)continue;
    assert(start+len<=BigInt(blob.length-offsets.length-4));
    chunks.set(i,blob.subarray(Number(start),Number(start+len)));
  }
  return {chunks, nx, bytes:blob.length+desc.length};
}
function square({chunks,nx},y,x) {
  const a=Buffer.alloc(N);
  for(let i=0;i<2;i++)for(let j=0;j<2;j++) {
    if(x/512+j>=nx)continue;  // odd-width shard, padded edge
    const bytes=chunks.get((y/512+i)*nx+x/512+j);
    if(!bytes)continue;
    const b=decode(bytes);
    for(let r=0;r<512;r++)b.copy(a,(i*512+r)*side+j*512,r*512,r*512+512);
  }
  return a;
}
function sites(s,supervision) {
  const counts=new Map();
  for(const [i,chunk] of supervision.chunks) {
    const y=Math.floor(i/supervision.nx/2)*side,x=Math.floor(i%supervision.nx/2)*side;
    if(y+side>s.height || x+side>s.width)continue;
    const idx=y*s.width+x;
    let count=counts.get(idx)??0;
    for(const v of decode(chunk))count+=v;
    counts.set(idx,count);
  }
  return [...counts].filter(([,n])=>n>=N/2).sort(([a],[b])=>a-b)
      .map(([idx])=>[Math.floor(idx/s.width),idx%s.width]);
}
async function prepare(out) {
  fs.mkdirSync(out,{recursive:true});
  let mapBytes=0,labelBytes=0,files=0,full=0;
  const t=performance.now();
  for(const key of Object.keys(expected)) {
    const s=catalog[key];
    const labels=await Promise.all(kinds.map(kind=>index(key,kind)));
    labelBytes+=labels.reduce((n,a)=>n+a.bytes,0);
    const coords=sites(s,labels[1]);
    assert.equal(coords.length,expected[key]);
    const head=await retry(()=>range(s.map,0,16384,s.etag));
    assert.equal(sha(head),s.headerSHA256);
    let total=head.length;
    for(const [y,x] of coords) {
      const name=key+"-"+y+"-"+x+".bin";
      const {offset,bytes}=tileEntry(head,s,x,y);
      const compressed=await retry(()=>range(s.map,offset,bytes,s.etag));
      const prediction=inflateSync(compressed,{maxOutputLength:N});
      assert.equal(prediction.length,N);
      const packet=Buffer.concat([prediction,...labels.map(mask=>square(mask,y,x))]);
      assert.equal(sha(packet),manifest.packets[name],name);
      const dest=path.join(out,name);
      if(fs.existsSync(dest)){
        assert.equal(sha(inflateSync(fs.readFileSync(dest),{maxOutputLength:N*4})),manifest.packets[name],name);
      }else fs.writeFileSync(dest,deflateSync(packet,{level:2}),{flag:"wx"});
      files++; total+=bytes;
    }
    mapBytes+=total; full+=s.total;
    console.log(key,coords.length,"tiles,",total,"prediction bytes of",s.total);
  }
  assert.equal(files,Object.keys(manifest.packets).length);
  console.log(JSON.stringify({files,mapBytes,full,labelBytes,seconds:(performance.now()-t)/1000,
    peakRSS_KiB:process.resourceUsage().maxRSS}));
}
if(require.main===module) {
  if(!process.argv[2])throw Error("Pass an output directory for the replay");
  prepare(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
}
module.exports={index,square,sites,sha,retry};
