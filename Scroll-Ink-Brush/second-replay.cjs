"use strict";
const fs=require("node:fs"),z=require("node:zlib"),path=require("node:path"),assert=require("node:assert/strict");
const {sha}=require("./prepare.cjs");
const {nextClick}=require("./replay.cjs");
const v1=require("./brush.js").create(1024,1024);
const {v2}=require("./shift.cjs");
const cohort=require("./second-cohort.json");
const N=1024**2;
const dir=process.argv[2];
if(!dir)throw Error("Pass the packet folder from second-prepare.cjs");
const clock=performance.now();
for(const [key,s] of Object.entries(cohort)){
  if(s.failure){console.error(key,s.failure);continue;}
  for(const [name,digest] of Object.entries(s.packets)){
    const data=z.inflateSync(fs.readFileSync(path.join(dir,name)),{maxOutputLength:N*3});
    assert.equal(sha(data),digest);
    const [p,ink,support]=[0,1,2].map(i=>data.subarray(i*N,(i+1)*N));
    const baseline=Uint8Array.from(p,a=>+(a>=128));
    function score(mask){
      let error=0,den=0,added=0,unknown=0;
      for(let i=0;i<N;i++){
        if(!support[i]){unknown+=+(baseline[i]!==mask[i]);continue;}
        den+=mask[i]+ink[i];
        if(ink[i]!==mask[i]){
          error++;
          if(baseline[i]===ink[i])added++;
        }
      }
      return {error,added,den,unknown};
    }
    const initial=score(baseline);
    for(const jitter of [false,true])for(const tool of ["guided","v2","adaptive","disk"]){
      const mask=baseline.slice(),stats=[initial],clicks=[];
      for(let t=0;t<8;t++){
        const pt=nextClick(mask,ink,support,t,jitter);
        if(pt){
          const [x,y,sign]=pt;
          const start=performance.now();
          if(tool==="v2")v2(p,mask,x,y,sign);
          else v1.stamp(p,mask,x,y,sign,tool,tool==='disk'?88:128);
          clicks.push([x,y,sign,performance.now()-start]);
        }
        if([1,4,8].includes(t+1))stats.push(score(mask));
      }
      console.log(JSON.stringify({key,name,tool,jitter,clicks,stats}));
    }
  }
}
console.error(JSON.stringify({seconds:(performance.now()-clock)/1000,peakRSS_KiB:process.resourceUsage().maxRSS}));
