// Post-submission local experiment. Pass the archived editor sources and
// the two packet directories made by prepare.cjs and second-prepare.cjs.
"use strict";
const fs=require("node:fs"),z=require("node:zlib"),path=require("node:path");
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex");
const W=1024,N=W**2,radii=[32,56,72,88,112,128];
const methods=["guidedClick","diskClick",...radii.map(r=>"disk"+r),"oracle","adaptive","sequential","guided"];
const options=Array.from({length:12},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)]);
function stroke(pt,a,y,m){
  const [x0,y0,t,d]=pt,rad=Math.min(48,Math.floor(4*d));
  function bad(i){return m[i]===1&&y[i]===t&&a[i]!==t;}
  let best=[];
  for(const [dx,dy] of options){
    const line=[[x0,y0]];
    for(const s of [-1,1])for(let j=1;j<=8;j++){
      const x=x0+Math.round(16*s*j*dx),v=y0+Math.round(16*s*j*dy),i=v*W+x;
      if(x<rad||x>=W-rad||v<rad||v>=W-rad||!bad(i)||!bad(i-rad)||!bad(i+rad)||
         !bad(i-W*rad)||!bad(i+W*rad))break;
      if(s<0)line.unshift([x,v]);else line.push([x,v]);
    }
    if(line.length>best.length)best=line;
  }
  return best;
}
function inputs(source,one,two){
  const get=name=>fs.readFileSync(path.resolve(source,name));
  const catalog=JSON.parse(get("catalog.json"));
  const cohort=JSON.parse(get("second-cohort.json"));
  const first=JSON.parse(get("manifest.json")).packets;
  assert.equal(sha(get("brush.js")),"9b904780ce4c40ef560bdd7b57c1eff573f8b6e5c6dc09087bc43aed0a48d7f9");
  assert.equal(sha(get("replay.cjs")),"3a90512cf430343fa7f4597e478de281ecef3ad63c49c7bcba216dc033291d64");
  const records=[];
  for(const [name,h] of Object.entries(first).sort()){
    const key=name.split("-")[0],sc=catalog[key].map.split("/")[0];
    records.push({name,key,sc,h,planes:4,dir:one});
  }
  for(const [key,g] of Object.entries(cohort))
    for(const [name,h] of Object.entries(g.packets))
      records.push({name,key,sc:g.sc,h,planes:3,dir:two});
  assert.equal(new Set(records.map(r=>r.name)).size,130);
  return records;
}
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
function main(src,one,two,only=""){
  if(!src||!one||!two)throw Error("Usage: node drag.cjs source-folder packets-1 packets-2 [segment-keys]");
  const entries=inputs(src,one,two);
  const engine=require(path.resolve(src,"brush.js")).create(W,W);
  const test=require("./stroke.js").create(W,W);
  const {nextClick}=require(path.resolve(src,"replay.cjs"));
  const old=new Uint8Array(N),trial=new Uint8Array(N),start=performance.now();
  let total=0,tiles=0,rows=0;
  for(const {name,key,sc,h,planes,dir} of entries){
    if(only&&!only.includes(key))continue;
    const blob=fs.readFileSync(path.join(dir,name));
    const data=z.inflateSync(blob,{maxOutputLength:N*planes});
    assert.equal(data.length,N*planes);
    assert.equal(sha(data),h);
    total+=blob.length;
    const [p,y,m]=[0,1,2].map(i=>data.subarray(N*i,(i+1)*N));
    const base=new Uint8Array(N);
    for(let i=0;i<N;i++)base[i]=+(p[i]>=128);
    const first=score(base,y,m,base);
    for(const shift of [false,true])for(const method of methods){
      const a=base.slice(),stats=[first],actions=[];
      for(let step=0;step<8;step++){
        const pt=nextClick(a,y,m,step,shift);
        if(pt){
          const [x,v,t]=pt;
          const line=method.endsWith("Click")?[[x,v]]:stroke(pt,a,y,m);
          let chosen=0,n=0;
          const t0=performance.now();
          if(method==="guided"||method==="adaptive"){
            old.set(a);
            for(const [cx,cy] of line)n+=test.stamp(p,a,cx,cy,t,method,128,old);
          }else if(method==="oracle"){
            // Count gains only where a round stroke could change pixels.
            let gain=0;
            const xs=line.map(q=>q[0]),ys=line.map(q=>q[1]);
            for(const r of radii){
              trial.set(a);
              for(const [cx,cy] of line)engine.stamp(p,trial,cx,cy,t,"disk",r);
              const i0=Math.max(0,Math.min(...xs)-r),i1=Math.min(W,Math.max(...xs)+r+1);
              const j0=Math.max(0,Math.min(...ys)-r),j1=Math.min(W,Math.max(...ys)+r+1);
              let value=0;
              for(let j=j0;j<j1;j++)for(let i=W*j+i0;i<W*j+i1;i++)
                if(m[i]&&trial[i]!==a[i])value+=y[i]===t?1:-1;
              if(value>gain){gain=value;chosen=r;}
            }
            if(chosen)for(const [cx,cy] of line)n+=engine.stamp(p,a,cx,cy,t,"disk",chosen);
          }else if(method.startsWith("disk")){
            chosen=method==="diskClick"?88:+method.slice(4);
            for(const [cx,cy] of line)n+=engine.stamp(p,a,cx,cy,t,"disk",chosen);
          }else{
            assert(["guidedClick","sequential"].includes(method));
            for(const [cx,cy] of line)n+=engine.stamp(p,a,cx,cy,t,"guided",128);
          }
          const ms=performance.now()-t0;
          actions.push({pt,line,chosen,n,ms});
        }
        if(step===0||step===3||step===7)stats.push(score(a,y,m,base));
      }
      console.log(JSON.stringify({key,name,sc,shift,method,stats,actions,hash:sha(a)}));
      rows++;
    }
    if(++tiles%10===0)console.error(tiles,"tiles processed in",Math.round((performance.now()-start)/1000),"s");
  }
  assert.equal(rows,tiles*methods.length*2);
  console.error(JSON.stringify({tiles,rows,localBytes:total,networkBytes:0,seconds:(performance.now()-start)/1000,
    peakKiB:process.resourceUsage().maxRSS,versions:{node:process.version}}));
}
if(require.main===module)main(...process.argv.slice(2));
module.exports={inputs,stroke,methods,radii};
