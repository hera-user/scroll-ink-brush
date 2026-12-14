// Parent is check_ranges.py. Compare network payloads with the same tile
// decoder. Return the whole file once for independent in-memory decoding.
"use strict";
const assert=require("node:assert/strict");
const files=require("./tiles.js");
const [key,mode]=process.argv.slice(2);
assert(["G","K"].includes(key) && ["full","range"].includes(mode));
const s=require("./catalog.json")[key],x=s.defaultX,y=s.defaultY;
async function read(){
  const t=performance.now();
  let p,traffic,all;
  if(mode==="range"){
    ({p,traffic}=await files.tile(s,x,y));
  }else{
    assert(s.total<=26000000);
    const r=await fetch(files.base+s.map,{redirect:"error",signal:AbortSignal.timeout(60000)});
    assert.equal(r.status,200);
    assert.equal(r.headers.get("etag"),s.etag);
    assert.equal(Number(r.headers.get("content-length")),s.total);
    all=new Uint8Array(await r.arrayBuffer());
    traffic=all.length;
    assert.equal(traffic,s.total);
    const h=all.subarray(0,16384);
    assert.equal(await files.digest(h),s.headerSHA256);
    const {offset,bytes}=files.tileEntry(h,s,x,y);
    p=await files.inflate(all.subarray(offset,offset+bytes),1024**2);
  }
  const seconds=(performance.now()-t)/1000,peakRSS_KiB=process.resourceUsage().maxRSS;
  console.error(JSON.stringify({key,mode,x,y,traffic,seconds,peakRSS_KiB,sha256:await files.digest(p)}));
  if(all)process.stdout.write(all);
}
read().catch(e=>{console.error(e);process.exitCode=1;});
