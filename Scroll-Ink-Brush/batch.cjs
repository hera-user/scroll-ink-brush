// Mechanical stress test. No human judgments. Never use these files for training.
"use strict";
const fs=require("node:fs"),path=require("node:path"),z=require("node:zlib");
const assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const {packets}=require("./manifest.json"),catalog=require("./catalog.json"),F=require("./tiles.js");
const {sha}=require("./prepare.cjs"),W=1024,N=W*W;
const methods=["separate","overlay","extend"];
async function worker(dir,key,mode,out){
  const s=catalog[key],brush=require("./brush.js").create(W,W);
  const R=mode==="separate"?null:require("./reviews.js");
  const a=R?require("./labels.json")[key]:null;
  const inputs=[];
  let protectedCount=0;
  for(const name of Object.keys(packets).filter(k=>k.startsWith(key+"-")).sort()){
    const b=z.inflateSync(fs.readFileSync(path.join(dir,name)),{maxOutputLength:N*4});
    assert.equal(sha(b),packets[name]);
    const [,y,x]=name.slice(0,-4).split("-").map(Number);
    const p=new Uint8Array(b.subarray(0,N)),held=b.subarray(3*N,4*N);
    const mask=new Uint8Array(N),review=new Uint8Array(N);
    for(let i=0;i<N;i++){
      mask[i]=Number(p[i]>=128);
      if(held[i])protectedCount++;else review[i]=1;
    }
    const target=1-mask[512*W+512];
    brush.stamp(p,mask,512,512,target);
    if(review.some(Boolean)){
      const history=[{tool:"guided",target,size:128,points:[[512,512]]},
        {mode:"review",xyxy:[0,0,W,W],test_fixture:true}];
      inputs.push({x,y,p,mask,review,history});
    }
  }
  let elapsed=0,nbytes=0,stats,archives=0;
  const save=(name,b)=>{
    archives++;nbytes+=b.length;
    if(out)fs.writeFileSync(path.join(out,name+".zip"),b,{flag:"wx"});
  };
  // Exclude reading, unpacking, fixture generation, and writes from elapsed time.
  if(mode==="separate"){
    for(const {x,y,p,mask,review,history} of inputs){
      const t=performance.now();
      const zip=await F.exportPatch(s,x,y,p,mask,review,history);
      elapsed+=performance.now()-t;
      save(key+"-"+y+"-"+x,zip);
    }
  }else{
    const book=R.session(),t=performance.now();
    for(const {x,y,p,mask,review,history} of inputs)
      await book.keep(s,x,y,p,mask,review,history);
    const result=await book.write(s,a,mode);
    elapsed=performance.now()-t;
    stats=result.stats;
    save(key+"-"+mode,result.bytes);
  }
  console.log(JSON.stringify({key,mode,tiles:inputs.length,protectedCount,archives,nbytes,
    milliseconds:+elapsed.toFixed(2),peakKiB:process.resourceUsage().maxRSS,stats}));
}
function run(dir,repeats,out){
  assert(Number.isInteger(repeats)&&repeats>0&&repeats<=15);
  if(out)fs.mkdirSync(out);
  for(const key of ["G","J"]){
    for(let r=0;r<repeats;r++)for(let i=0;i<3;i++){
      const mode=methods[(i+r)%3];
      const args=[__filename,"--worker",dir,key,mode];
      if(out&&!r)args.push(out);
      process.stdout.write(execFileSync(process.execPath,args));
    }
  }
}
if(process.argv[2]==="--worker")worker(...process.argv.slice(3)).catch(e=>{console.error(e);process.exitCode=1;});
else if(process.argv[2])run(process.argv[2],Number(process.argv[3]||"3"),process.argv[4]);
else throw Error("node batch.cjs packet-directory [repeats] [fresh-test-directory]");
