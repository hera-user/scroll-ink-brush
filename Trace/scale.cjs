"use strict";
const fs=require("node:fs"),z=require("node:zlib"),path=require("node:path");
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex");
const {inputs,stroke}=require("./drag.cjs");
const W=1024,N=W*W;
const [src,one,two,pick]=process.argv.slice(2);
const {nextClick}=require(path.resolve(src,"replay.cjs"));
const frozen=require("./stroke.js").create(W,W);
const original=require(path.resolve(src,"brush.js")).create(W,W);
const radii=[32,40,48,56,64,72,80,88,96,112,128];
const test=pick?JSON.parse(fs.readFileSync(pick)):null;
const cases=test?Object.entries(JSON.parse(fs.readFileSync(one))).flatMap(([key,s])=>
  Object.entries(s.packets??{}).map(([name,h])=>({sc:s.sc,key,h,name,dir:two,planes:3}))):
  inputs(src,one,two).filter(r=>!"LM".includes(r.key));
const methods=test?[
  ["guidedClick",128],["diskClick",88],["guided",128],
  ["guided",test.guided],["guided",test.conservative],["adaptive",test.adaptive],
  ["disk",test.disk],["oracle",0]].filter(([k,n],i,all)=>n!=null&&all.findIndex(([m,r])=>m===k&&r===n)===i):
  ["disk","adaptive","guided"].flatMap(k=>radii.map(r=>[k,r]));
function score(a,y,m,base){
  let errors=0,added=0,unknown=0,den=0;
  for(let i=0;i<N;i++){
    const changed=a[i]^base[i];
    if(!m[i]){unknown+=changed;continue;}
    den+=a[i]+y[i];
    const diff=a[i]^y[i];
    errors+=diff;added+=changed&diff;
  }
  return {errors,added,unknown,den};
}
function choose(p,line,t,a,y,m){
  let chosen=0,gain=0;
  const xs=line.map(pt=>pt[0]),ys=line.map(pt=>pt[1]);
  for(const r of radii){
    trial.set(a);
    for(const [x,v] of line)original.stamp(p,trial,x,v,t,"disk",r);
    const x0=Math.max(0,Math.min(...xs)-r),x1=Math.min(W,Math.max(...xs)+r+1);
    const y0=Math.max(0,Math.min(...ys)-r),y1=Math.min(W,Math.max(...ys)+r+1);
    let value=0;
    for(let j=y0;j<y1;j++)for(let i=W*j+x0;i<W*j+x1;i++){
      if(m[i]&&trial[i]!==a[i])value+=y[i]===t?1:-1;
    }
    if(value>gain){gain=value;chosen=r;}
  }
  return chosen;
}
const start=performance.now(),snapshot=new Uint8Array(N),trial=new Uint8Array(N);
let rows=0,tiles=0,local=0;
for(const {key,sc,name,dir,h,planes} of cases){
  const blob=fs.readFileSync(path.join(dir,name));
  const bytes=z.inflateSync(blob,{maxOutputLength:N*planes});
  assert.equal(sha(bytes),h);
  local+=blob.length;
  const [p,y,m]=[0,1,2].map(i=>bytes.subarray(i*N,i*N+N));
  const base=new Uint8Array(N);
  for(let i=0;i<N;i++)base[i]=+(p[i]>=128);
  const baseline=score(base,y,m,base);
  for(const shift of [false,true])for(const [method,radius] of methods){
    const a=base.slice(),actions=[],stats=[baseline];
    for(let step=0;step<8;step++){
      const pt=nextClick(a,y,m,step,shift);
      if(pt){
        const [x,v,t]=pt;
        const line=method.endsWith("Click")?[[x,v]]:stroke(pt,a,y,m);
        const t0=performance.now();
        let n=0,r=radius;
        if(method==="guided"||method==="adaptive"){
          snapshot.set(a);
          for(const [cx,cy] of line)n+=frozen.stamp(p,a,cx,cy,t,method,r,snapshot);
        }else{
          if(method==="oracle")r=choose(p,line,t,a,y,m);
          if(r)for(const [cx,cy] of line)n+=original.stamp(p,a,cx,cy,t,method==="guidedClick"?"guided":"disk",r);
        }
        if(test)actions.push({pt,line,n,r,ms:performance.now()-t0});
      }
      if(test&&(step===0||step===3))stats.push(score(a,y,m,base));
    }
    stats.push(score(a,y,m,base));
    console.log(JSON.stringify({key,name,sc,method,radius,shift,actions,stats,hash:sha(a)}));
    rows++;
  }
  if(++tiles%10===0)console.error(tiles,"tiles",Math.round((performance.now()-start)/1000),"seconds");
}
assert.equal(rows,2*cases.length*methods.length);
console.error(JSON.stringify({tiles,rows,local,methods,seconds:(performance.now()-start)/1000,
   peakKiB:process.resourceUsage().maxRSS}));
