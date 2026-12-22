// Reference implementation. Reset a scratch mask to the original for EACH
// stamp, then merge inside the conservative bounding square. Also check reverse order.
"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const {createHash}=require("node:crypto"),{inflateSync}=require("node:zlib");
const sha=b=>createHash("sha256").update(b).digest("hex");
const {inputs}=require("./drag.cjs");
const [src,one,two,log]=process.argv.slice(2);
const records=inputs(src,one,two),W=1024,N=W**2;
const ref=require(path.resolve(src,"brush.js")).create(W,W);
const future=require("./stroke.js").create(W,W);
const rows=fs.readFileSync(log,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(JSON.parse);
const start=performance.now();
let checked=0,gestures=0,stamps=0;
const before=new Uint8Array(N),test=new Uint8Array(N),reverse=new Uint8Array(N);
for(const {name,dir,planes,h} of records){
  const bytes=inflateSync(fs.readFileSync(path.join(dir,name)),{maxOutputLength:planes*N});
  assert.equal(sha(bytes),h);
  const p=bytes.subarray(0,N);
  const items=rows.filter(r=>r.name===name&&["guided","adaptive"].includes(r.method));
  assert.equal(items.length,4);
  for(const {method,actions,hash} of items){
    const result=new Uint8Array(N);
    for(let i=0;i<N;i++)result[i]=+(p[i]>=128);
    for(const {pt,line,n} of actions){
      const t=pt[2];
      before.set(result);reverse.set(result);
      let count=0;
      for(const [x,y] of line){
        test.set(before);
        ref.stamp(p,test,x,y,t,method,128);
        const reach=method==="guided"?224:128;
        const x0=Math.max(0,x-reach),x1=Math.min(1024,x+reach+1);
        for(let j=Math.max(0,y-reach);j<=Math.min(1023,y+reach);j++){
          for(let k=j*W+x0;k<j*W+x1;k++)if(test[k]!==before[k]&&result[k]!==test[k]){
            count++;
            result[k]=test[k];
          }
        }
        stamps++;
      }
      assert.equal(count,n,name);
      for(const [x,y] of [...line].reverse())future.stamp(p,reverse,x,y,t,method,128,before);
      assert.equal(Buffer.compare(reverse,result),0,name+" reversed "+method);
      gestures++;
    }
    assert.equal(sha(result),hash,name+" "+method);
    checked++;
  }
}
console.log(JSON.stringify({checked,gestures,stamps,originalUnion:true,reverseOrder:true,
  seconds:(performance.now()-start)/1000,peakKiB:process.resourceUsage().maxRSS}));
