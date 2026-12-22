// In-memory mechanical test only. Do not persist or treat as a human review.
"use strict";
const z=require("node:zlib"),a=require("node:assert/strict"),path=require("node:path");
const base=n=>require(path.resolve(process.argv[2],n));
const R=base("reviews.js"),s=base("catalog.json").B,demo=base("demo.json"),atlas=base("labels.json").B;
const trace=require("../../Trace/trace.js"),brush=require("../../Trace/stroke.js").create(1024,1024);
async function main(){
  const [x,y]=[7168,7168],p=z.inflateSync(Buffer.from(demo.p,"base64"));
  const {held}=await R.reference(s,atlas,x,y);
  const draft=Uint8Array.from(p,v=>+(v>=128)),review=new Uint8Array(1024**2);
  const book=R.session(),actions=[];
  function drag(t,from,to){
    const before=draft.slice(),points=[from];
    trace.sample(...from,...to,56,true,(x,y)=>points.push([x,y]));
    for(const [i,j] of points)brush.stamp(p,draft,i,j,t,"guided",56,before);
    let n=0;
    for(let k=0;k<draft.length;k++)if(draft[k]!==before[k]){review[k]=0;n++;}
    a.ok(n>1000);
    actions.push({tool:"trace",target:t,size:56,points});
  }
  drag(1,[788,340],[530,555]);
  await book.keep(s,x,y,p,draft,review,actions);
  a.equal(book.saved(s).length,0);
  await a.rejects(book.write(s,atlas,"overlay"),/No reviews/);
  const box=[488,306,846,620];
  a.equal(R.mark(review,held,...box,true),0);
  actions.push({mode:"review",xyxy:box,skipped:0});
  drag(0,[773,350],[700,411]);
  await book.keep(s,x,y,p,draft,review,actions);
  const restored=await book.load(s,x,y,p);
  a.deepEqual(restored.actions,actions);a.deepEqual(restored.review,review);a.deepEqual(restored.draft,draft);
  const output=await book.write(s,atlas,"overlay");
  process.stdout.write(output.bytes);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
