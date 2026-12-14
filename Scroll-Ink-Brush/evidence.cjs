// Convert the complete benchmark to an offline visual comparison.
"use strict";
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib");
const assert=require("node:assert/strict");
const brush=require("./brush.js").create(1024,1024),{sha}=require("./prepare.cjs");
const {packets}=require("./manifest.json"),cat=require("./catalog.json");
const [dir,log,out]=process.argv.slice(2);
if(!dir||!log||!out)throw Error("Usage: node evidence.cjs packets replay.jsonl output.html");
const runs=fs.readFileSync(log,"utf8").trim().split(/\r?\n/).map(s=>JSON.parse(s));
assert.equal(runs.length,928);
const n=1024**2,side=256, plane=side**2;
const cases=[];
for(const [name,digest] of Object.entries(packets)){
  const data=zlib.inflateSync(fs.readFileSync(path.join(dir,name)),{maxOutputLength:n*4});
  assert.equal(sha(data),digest);
  const [p,y,m]=[0,1,2].map(i=>data.subarray(n*i,n*(i+1)));
  const [k,top,left]=name.slice(0,-4).split("-");
  const ref=Buffer.alloc(plane), steps=Buffer.alloc(plane*6);
  let known=0;
  for(let i=0;i<n;i++)known+=m[i];
  const sample=i=>(4*Math.floor(i/side)+2)*1024+(i%side)*4+2;
  for(let i=0;i<plane;i++){
    const j=sample(i);
    ref[i]=m[j]|(y[j]<<1)|(Number(p[j]>=128)<<2);
  }
  const results=[];
  for(const jitter of [false,true])for(const method of ["disk88","adaptive","guided"]){
    const row=runs.find(r=>r.name===name&&r.jitter===jitter&&r.method===method);
    const offset=results.length*plane;
    const a=Uint8Array.from(p,v=>Number(v>=128));
    for(let t=0;t<8;t++){
      if(row.clicks[t]){
        const [x,yy,target,,changed]=row.clicks[t];
        const count=method==="disk88"?brush.stamp(p,a,x,yy,target,"disk",88):brush.stamp(p,a,x,yy,target,method,128);
        assert.equal(changed,count);
      }
      let err=0;
      for(let i=0;i<n;i++)err+=(a[i]^y[i])&m[i];
      assert.equal(err,row.stats[t+1].err);
      for(let i=0;i<plane;i++)steps[i+offset]|=a[sample(i)]<<t;
    }
    results.push({err:row.stats.map(s=>s.err),click:row.clicks.map(c=>c.slice(0,3))});
  }
  const pixels=zlib.deflateSync(Buffer.concat([ref,steps]),{level:9}).toString("base64");
  cases.push({name,k,top:+top,left:+left,source:cat[k].name,known,results,pixels});
}
const page=fs.readFileSync(path.join(__dirname,"evidence.html.in"),"utf8");
const body=page.replace("/*CASES*/",()=>JSON.stringify(cases));
fs.writeFileSync(out,body);
console.log(cases.length,"tiles at all nine steps, both click policies.",Buffer.byteLength(body),"bytes.");
