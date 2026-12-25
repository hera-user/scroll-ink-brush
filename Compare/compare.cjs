// Node 24. Give the two packet folders from the original click experiments.
"use strict";
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path");
const z=require("node:zlib"), crypto=require("node:crypto");
const C=require("./first.js"), {W,N}=C;
const src=path.join(__dirname,"../Scroll-Ink-Brush");
const file=n=>fs.readFileSync(path.join(src,n));
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const expected={
  "brush.js":"9b904780ce4c40ef560bdd7b57c1eff573f8b6e5c6dc09087bc43aed0a48d7f9",
  "replay.cjs":"3a90512cf430343fa7f4597e478de281ecef3ad63c49c7bcba216dc033291d64",
  "manifest.json":"51931cc1733a71676625b282ed73181e32e6679046206c4b7dc747128cf685a9",
  "second-cohort.json":"8b0f0991f93322daeb0ad961fd40c6ead136f82f6ce7991a8e7c8211d17b229e",
  "catalog.json":"f9be8aacb66d625f64571b958922f53b6e812081bee76e739d637219f6b05e10"
};
for(const [n,digest] of Object.entries(expected))assert.equal(sha(file(n)),digest,n);
const engine=require("../Scroll-Ink-Brush/brush.js").create(W,W);
const {nextClick}=require("../Scroll-Ink-Brush/replay.cjs");
const sets={
  first:JSON.parse(file("manifest.json")).packets,
  second:Object.assign({},...Object.values(JSON.parse(file("second-cohort.json"))).map(s=>s.packets))
};
const catalog=JSON.parse(file("catalog.json"));
function openTile(dir,set,name) {
  const data=fs.readFileSync(path.join(dir,name));
  const size=N*(set==="first"?4:3);
  const raw=z.inflateSync(data,{maxOutputLength:size});
  assert.equal(raw.length,size);
  assert.equal(sha(raw),sets[set][name],"Different input "+name);
  const [p,y,m]=[0,1,2].map(i=>raw.subarray(i*N,i*N+N));
  const ref=new Uint8Array(N);
  for(let i=0;i<N;i++)ref[i]=m[i]?1+y[i]:0;
  return {input:C.tile(p,ref),y,m,bytes:data.length};
}
const byName=(a,b)=>a.name<b.name?-1:a.name>b.name?1:0;
function select(rows){
  const eligible=rows.filter(r=>r.set==="first"&&r.point);
  const sample=eligible.filter(r=>r.aim==="centered");
  function median(group) {
    group.sort((a,b)=>a.before-b.before||byName(a,b));
    return group[Math.floor((group.length-1)/2)];
  }
  const result=[..."GHJK"].map(k=>({...median(sample.filter(r=>r.name[0]===k)),why:"Median"}));
  for(const t of [0,1])if(!result.some(r=>r.point[2]===t)){
    const matches=sample.filter(r=>r.point[2]===t);
    if(matches.length)result.push({...median(matches),why:t?"Add ink":"Erase ink"});
  }
  const margin=r=>r.round.net-r.guided.net;
  const stress=eligible.filter(r=>r.aim==="displaced").sort((a,b)=>margin(b)-margin(a)||byName(a,b))[0];
  result.push({...stress,why:"Stress test"});
  return result;
}
function summary(rows) {
  const sums=[];
  for(const set of Object.keys(sets))for(const aim of ["centered","displaced"]){
    const pool=rows.filter(r=>r.set===set&&r.aim===aim);
    const sum=f=>pool.reduce((n,r)=>n+f(r),0);
    const start=sum(r=>r.before);
    for(const method of Object.keys(C.tools)){
      const delta=r=>Math.sign(r.guided.net-r[method].net);
      const entry={set,aim,method,n:pool.length,clicks:sum(r=>Number(!!r.point)),start};
      for(const key of ["fixed","introduced","unknown","changed","net","left"])entry[key]=sum(r=>r[method][key]);
      entry.pct=+(100*entry.net/start).toFixed(4);
      if(method!=="guided")entry.guidedWinsTiesLosses=[1,0,-1].map(d=>pool.filter(r=>delta(r)===d).length);
      sums.push(entry);
    }
  }
  return sums;
}
function compare(first,second) {
  const rows=[], dirs={first,second};
  let bytes=0;
  for(const [set,pins] of Object.entries(sets)){
    assert.equal(Object.keys(pins).length,set==="first"?58:72);
    for(const name of Object.keys(pins).sort()){
      const {input,y,m,bytes:n}=openTile(dirs[set],set,name);
      bytes+=n;
      for(const aim of ["centered","displaced"]){
        const point=nextClick(input.base,y,m,0,aim==="displaced")?.slice(0,3)??null;
        if(point){
          const [x,y,t]=point,k=y*W+x;
          assert(input.base[k]!==t&&input.ref[k]===t+1);
        }
        const row={set,name,aim,point,before:input.before,scored:input.scored};
        for(const method of Object.keys(C.tools)){
          const {mask,stats}=C.take(engine,input,point,method);
          row[method]={...stats,digest:sha(mask)};
        }
        rows.push(row);
      }
    }
  }
  return {bytes,rows,totals:summary(rows),selected:select(rows)};
}
function csv(rows) {
  const header="set,packet,aim,x,y,target,before,scored,tool,fixed,introduced,unknown,changed,net,left,draft_sha256";
  const lines=[header];
  for(const r of rows)for(const method of Object.keys(C.tools)){
    const x=r[method];
    lines.push([r.set,r.name,r.aim,...(r.point||["","",""]),r.before,r.scored,method,x.fixed,
      x.introduced,x.unknown,x.changed,x.net,x.left,x.digest].join(","));
  }
  return lines.join("\n")+"\n";
}
if(require.main===module){
  const [a,b,out]=process.argv.slice(2);
  if(!out)throw Error("Usage: node Compare/compare.cjs first second new-dir");
  const start=performance.now(), r=compare(a,b);
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out,"clicks.csv"),csv(r.rows));
  fs.writeFileSync(path.join(out,"results.json"),JSON.stringify({totals:r.totals,selected:r.selected},null,2)+"\n");
  console.table(r.totals);
  console.log(JSON.stringify({seconds:(performance.now()-start)/1000,peakKiB:process.resourceUsage().maxRSS,bytes:r.bytes}));
}
module.exports={compare,csv,openTile,catalog,sha,engine};
