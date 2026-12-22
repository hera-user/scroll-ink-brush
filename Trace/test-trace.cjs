// Exercise the same resampling, dab and snapshot logic used for the Trace UI.
"use strict";
const fs=require("node:fs"),path=require("node:path");
const {inflateSync}=require("node:zlib");
const {createHash}=require("node:crypto");
const assert=require("node:assert/strict");
const sha=x=>createHash("sha256").update(x).digest("hex");
const T=require("./trace.js"),N=1024**2,brush=require("./stroke.js").create(1024,1024);
const [manifest,inputs,held]=process.argv.slice(2);
const table=JSON.parse(fs.readFileSync(manifest));
function events(points,r,release=points.at(-1)){
  const result=[points[0]];
  const follow=(pt,end)=>T.sample(...result.at(-1),...pt,r,end,(a,b)=>result.push([a,b]));
  for(const pt of points.slice(1))follow(pt,false);
  follow(release,true);
  return result;
}
for(const r of [4,8,32,56,224]){
  assert.deepEqual(events([[100,100],[100,100]],r),[[100,100]]);
  assert.deepEqual(events([[100,100]],r,[101,100]),[[100,100],[101,100]]);
  for(const [a,b] of [[[0,0],[1023,1023]],[[0,356],[1023,146]],[[1023,101],[9,357]]]){
    const result=events([a],r,b);
    assert.deepEqual(result.at(-1),b);
    const step=Math.min(16,r/3);
    for(let i=1;i<result.length;i++){
      const d=Math.hypot(...result[i].map((x,j)=>x-result[i-1][j]));
      assert(d>0&&d<step+1.51);
    }
  }
}
let count=0,actions=0,points=0;
for(const text of fs.readFileSync(held,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/)){
  const row=JSON.parse(text);
  if(row.method!=="guided"||row.radius!==56)continue;
  const buffer=inflateSync(fs.readFileSync(path.join(inputs,row.name)),{maxOutputLength:N*3});
  assert.equal(sha(buffer),table[row.key].packets[row.name]);
  const p=buffer.subarray(0,N);
  const draft=Uint8Array.from(p,v=>+(v>=128));
  for(const {line,n,r,pt} of row.actions){
    const before=draft.slice(),t=pt[2];
    const sampled=events(line,r);
    assert.deepEqual(sampled,line);
    const apply=(mask,list)=>list.reduce((total,[x,y])=>total+brush.stamp(p,mask,x,y,t,"guided",r,before),0);
    const reversed=before.slice();
    assert.equal(apply(draft,sampled),n);
    assert.equal(apply(reversed,sampled.toReversed()),n);
    assert.deepEqual(reversed,draft);
    actions++;points+=sampled.length;
  }
  assert.equal(sha(draft),row.hash);
  count++;
}
assert.deepEqual([count,actions,points],[134,1047,7229]);
console.log("Trace reproduced",count,"trajectories,",actions,"drags and",points,"dabs. Reverse order matched for identical centers. Endpoint and spacing tests passed.");
