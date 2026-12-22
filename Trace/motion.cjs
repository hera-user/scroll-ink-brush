"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto"),{inflateSync}=require("node:zlib");
const sha=x=>createHash("sha256").update(x).digest("hex");
const [manifest,packets,log]=process.argv.slice(2),W=1024,N=W*W;
const table=JSON.parse(fs.readFileSync(manifest));
const brush=require("./stroke.js").create(W,W),trace=require("./trace.js");
const methods={trace:56,adaptive:88,disk:48};
const rows=fs.readFileSync(log,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(JSON.parse);
const trials=new Map(),initial=new Map();
const names=Object.values(table).flatMap(g=>Object.keys(g.packets));
function sample(tool,mode,line,sign){
  if(mode==="recorded"||line.length===1)return line;
  const [[x,y],[v,w]]=[line[0],line.at(-1)];
  const d=Math.hypot(v-x,w-y),f=sign*Math.min(.25,16/d);
  const clip=t=>Math.max(0,Math.min(W-1,Math.round(t)));
  const points=[[x,y]],emit=(a,b)=>points.push([a,b]);
  function move(i,j){
    const [a,b]=points.at(-1);
    if(tool==="trace")return trace.sample(a,b,i,j,methods.trace,false,emit);
    const n=Math.ceil(Math.hypot(a-i,b-j)/Math.max(1,methods[tool]*.5));
    for(let s=1;s<=n;s++)emit(Math.round(a+(i-a)*s/n),Math.round(b+(j-b)*s/n));
  }
  if(mode==="bowed")move(clip((v+x)*.5-f*(w-y)),clip((w+y)*.5+f*(v-x)));
  move(v,w);
  if(tool==="trace")trace.sample(...points.at(-1),v,w,methods.trace,true,emit);
  assert.deepEqual(points.at(-1),line.at(-1));
  return points;
}
const painted=new Uint8Array(N);
function paint(tool,points,t,start,p,y,m){
  painted.set(start);
  const cap=methods[tool],r=tool==="trace"?cap*1.75:cap;
  let count=0,lo=W,hi=-1,top=W,bot=-1;
  for(const [x,j] of points){
    count+=brush.stamp(p,painted,x,j,t,tool==="trace"?"guided":tool,cap,start);
    lo=Math.min(lo,x-r);hi=Math.max(hi,x+r);
    top=Math.min(top,j-r);bot=Math.max(bot,j+r);
  }
  let good=0,bad=0,unknown=0;
  for(let j=Math.max(0,top);j<=Math.min(W-1,bot);j++){
    for(let k=j*W+Math.max(0,lo);k<=j*W+Math.min(W-1,hi);k++){
      if(start[k]!==painted[k]){
        if(!m[k])unknown++;else if(y[k]===painted[k])good++;else bad++;
      }
    }
  }
  assert.equal(count,good+bad+unknown);
  return {count,good,bad,unknown};
}
const t0=performance.now();
let num=0,first=0;
for(const row of rows){
  const source=row.method==="guided"&&row.radius===56?"trace":
    row.method==="adaptive"&&row.radius===88?"adaptive":null;
  if(!source)continue;
  const packet=inflateSync(fs.readFileSync(path.join(packets,row.name)),{maxOutputLength:N*3});
  assert.equal(sha(packet),table[row.key].packets[row.name]);
  const [p,y,m]=[0,1,2].map(i=>packet.subarray(i*N,i*N+N));
  const a=new Uint8Array(N),advance=new Uint8Array(N);
  for(let i=0;i<N;i++)a[i]=+(p[i]>=128);
  let net=0;
  for(const [step,act] of row.actions.entries()){
    const {line,n,pt}=act,sign=(step+names.indexOf(row.name))%2?1:-1;
    for(const mode of ["recorded","endpoints","bowed"])for(const tool of Object.keys(methods)){
      const centers=sample(tool,mode,line,sign);
      const result=paint(tool,centers,pt[2],a,p,y,m);
      const {count,good,bad,unknown}=result;
      if(tool===source&&mode==="recorded"){
        assert.equal(n,count);advance.set(painted);net+=good-bad;
      }
      const id=[row.name,row.shift,mode,tool].join("/");
      if(!step){
        if(initial.has(id)){assert.deepEqual(initial.get(id),result);first++;}
        else initial.set(id,result);
      }
      for(const scope of line.length>1?["all","drags"]:["all"]){
        const name=[source,mode,scope,tool].join(" ");
        if(!trials.has(name))trials.set(name,{n:0,good:0,bad:0,unknown:0,dabs:0,hurt:0,tied:0});
        const b=trials.get(name);
        b.n++;b.good+=good;b.bad+=bad;b.unknown+=unknown;b.dabs+=centers.length;
        b.hurt+=+(bad>good);b.tied+=+(bad===good);
      }
    }
    num++;a.set(advance);
  }
  assert.equal(sha(a),row.hash);
  assert.equal(row.stats[0].errors-row.stats.at(-1).errors,net);
}
assert.equal(initial.size,first);
assert.equal(num,1047+1048);
console.log("Matched",num,"draft and target pairs from two source policies and both placements.",
   first/9,"first gestures per source were identical.");
console.log("Source Motion Scope Brush Gestures Dabs Corrected Spoiled Unknown Harmful Tied NetPerGesture CorrectShare");
for(const key of [...trials.keys()].sort()){
  const {n,good,bad,unknown,dabs,hurt,tied}=trials.get(key);
  console.log(key,n,dabs,good,bad,unknown,hurt,tied,((good-bad)/n).toFixed(2),(good/(good+bad)).toFixed(5));
}
console.error(JSON.stringify({seconds:(performance.now()-t0)/1000,peakKiB:process.resourceUsage().maxRSS}));
