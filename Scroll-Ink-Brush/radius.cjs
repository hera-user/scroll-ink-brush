// Exploratory stress test after the frozen replay. Give the simulated user
// exact labels to choose among brush sizes. Do not conflate with a human study.
"use strict";
const fs=require("node:fs"), path=require("node:path"), zlib=require("node:zlib");
const assert=require("node:assert/strict");
const {nextClick}=require("./replay.cjs"), brush=require("./brush.js").create(1024,1024);
const {sha}=require("./prepare.cjs");
const {packets}=require("./manifest.json");
const W=1024, N=W*W;
const trial = new Uint8Array(N);

// Same 7 radius choices in each arm, including each tool's default.
// Select the radius with lowest exact supervised error after this action.
// Ties choose the smaller one. Keep the same click location and polarity.
function best(p,draft,ink,support,x,y,t,tool,radii) {
  let gain=-Infinity, selected;
  for(const r of radii) {
    trial.set(draft);
    brush.stamp(p,trial,x,y,t,tool,r);
    const reach=Math.ceil(tool==="disk"?r:1.75*r);
    let delta=0;
    const xmin=Math.max(0,x-reach),xmax=Math.min(W-1,x+reach);
    for(let j=Math.max(0,y-reach);j<=Math.min(W-1,y+reach);j++) {
      for(let i=j*W+xmin;i<=j*W+xmax;i++) {
        if(support[i] && trial[i]!==draft[i])delta+=trial[i]===ink[i]?1:-1;
      }
    }
    if(delta>gain){gain=delta;selected=r;}
  }
  return [selected,gain];
}
function errors(draft,ink,support) {
  let count=0;
  for(let k=0;k<N;k++)count+=support[k]&(draft[k]^ink[k]);
  return count;
}
const directory=process.argv[2];
if(!directory)throw Error("Pass the directory prepared by prepare.cjs");
const radii=[16,32,56,88,128,176,224], summary={};
for(const [name,hash] of Object.entries(packets)) {
  const data=zlib.inflateSync(fs.readFileSync(path.join(directory,name)),{maxOutputLength:N*4});
  assert.equal(sha(data),hash);
  const [p,y,m]=[0,1,2].map(i=>data.subarray(i*N,i*N+N));
  const start=Uint8Array.from(p,v=>Number(v>=128));
  const first=errors(start,y,m);
  for(const displaced of [false,true])for(const kind of ["disk","guided"]) {
    const arm=(displaced?"displaced-":"center-")+kind;
    const stats=summary[arm]??={initial:0,remaining:0,tiles:0,worse:0,steps:0};
    stats.initial+=first;stats.tiles++;
    const a=start.slice();
    let now=first;
    const clicks=[];
    for(let step=0;step<8;step++){
      const pos=nextClick(a,y,m,step,displaced);
      if(!pos)break;
      const [x,yy,t]=pos;
      const [r,gain]=best(p,a,y,m,x,yy,t,kind,radii);
      brush.stamp(p,a,x,yy,t,kind,r);
      now-=gain;stats.steps++;
      clicks.push([x,yy,t,r,gain]);
    }
    assert.equal(errors(a,y,m),now);
    stats.remaining+=now;
    stats.worse+=Number(now>first);
    console.log(JSON.stringify({name,arm,first,now,clicks}));
  }
}
for(const a of Object.values(summary))a.removed=1-a.remaining/a.initial;
console.error(JSON.stringify(summary,null,2));
