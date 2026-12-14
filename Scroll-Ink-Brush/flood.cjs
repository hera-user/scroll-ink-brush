// Exploratory algorithm-level control, independently implemented. No VC3D code.
// A 4-connected fill from a seed in a square, passing values >= a threshold
// for ink and <= one for removal. Allow traversal through already-correct ink.
// Derive the threshold from the clicked intensity, or let an oracle choose it.
"use strict";
const fs=require("node:fs"), path=require("node:path"), zlib=require("node:zlib");
const assert=require("node:assert/strict");
const {nextClick}=require("./replay.cjs"), {sha}=require("./prepare.cjs");
const {packets}=require("./manifest.json");
const W=1024,N=W**2, reach=112, queue=new Int32Array((2*reach+1)**2);
const seen=new Uint32Array(N), trial=new Uint8Array(N);
let turn=0;
function fill(p,mask,x,y,t,slack) {
  const a=Math.max(0,x-reach), b=Math.min(W-1,x+reach);
  const low=Math.max(0,y-reach)*W, high=Math.min(W,y+reach+1)*W;
  const k=y*W+x, sign=2*t-1, lower=sign*p[k]-slack;
  let first=0,last=0;
  ++turn;
  function visit(i){
    if(seen[i]===turn)return;
    seen[i]=turn;
    if(sign*p[i]>=lower)queue[last++]=i;
  }
  visit(k);
  while(first<last){
    const i=queue[first++], col=i%W;
    mask[i]=t;
    if(col>a)visit(i-1);
    if(col<b)visit(i+1);
    if(i-W>=low)visit(i-W);
    if(i+W<high)visit(i+W);
  }
  return last;
}
function errors(draft,ink,support){
  let e=0;
  for(let i=0;i<N;i++)e+=support[i]&(draft[i]^ink[i]);
  return e;
}
const directory=process.argv[2];
if(!directory)throw Error("Pass the directory prepared by prepare.cjs");
const levels=[0,8,16,32,64,96,255], results={};
for(const [name,hash] of Object.entries(packets)){
  const data=zlib.inflateSync(fs.readFileSync(path.join(directory,name)),{maxOutputLength:N*4});
  assert.equal(sha(data),hash);
  const [p,y,m]=[0,1,2].map(i=>data.subarray(i*N,i*N+N));
  const start=Uint8Array.from(p,v=>Number(v>=128)), initial=errors(start,y,m);
  for(const displaced of [false,true])for(const option of [...levels,"oracle"]){
    const id=(displaced?"displaced-":"center-")+option;
    const count=results[id]??={initial:0,remaining:0,tiles:0,worse:0};
    const mask=start.slice();
    for(let step=0;step<8;step++){
      const click=nextClick(mask,y,m,step,displaced);
      if(!click)break;
      const [x,yy,t]=click;
      let slack=option;
      if(option==="oracle"){
        let best=-Infinity;
        for(const level of levels){
          trial.set(mask);
          const n=fill(p,trial,x,yy,t,level);
          let gain=0;
          for(let j=0;j<n;j++){
            const k=queue[j];
            if(m[k] && trial[k]!==mask[k])gain+=y[k]===t?1:-1;
          }
          if(gain>best){best=gain;slack=level;}
        }
      }
      fill(p,mask,x,yy,t,slack);
    }
    const err=errors(mask,y,m);
    count.initial+=initial;count.remaining+=err;count.tiles++;count.worse+=Number(err>initial);
  }
}
for(const [id,r] of Object.entries(results)){
  console.log(id,r.tiles,r.initial,r.remaining,(100*(1-r.remaining/r.initial)).toFixed(2)+"%",r.worse);
}
