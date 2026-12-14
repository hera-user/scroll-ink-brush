// Exercise the same brush, source reader and export used in the HTML.
"use strict";
const assert=require("node:assert/strict");
const brush=require("./brush.js").create(1024,1024), files=require("./tiles.js");
const source=require("./catalog.json").B, demo=require("./demo.json");
const W=1024,N=W*W;
const unpack=(v,n=N)=>files.inflate(Buffer.from(v,"base64"),n);

async function test() {
  const p=await unpack(demo.p), ref=await unpack(demo.ref);
  const x=source.defaultX,y=source.defaultY;
  assert.equal(await files.digest(p),demo.sha);
  const thumb=await files.overview(source,Buffer.from(demo.overview,"base64"));
  if(process.argv.includes("--online")) {
    const {index,square}=require("./prepare.cjs");
    const tile=await files.tile(source,x,y);
    assert.deepEqual(p,tile.p);
    assert.deepEqual(Buffer.from(await files.overview(source)),thumb);
    const labels=await index("B","inklabels"), mask=await index("B","supervision");
    const ink=square(labels,y,x), support=square(mask,y,x);
    assert.deepEqual(ref,Uint8Array.from(ink,(a,i)=>support[i]*(1+a)));
    for(const [z,bytes] of Object.entries(demo.ct)) {
      assert.deepEqual(await files.layer(source,x,y,Number(z)),await unpack(bytes,65536));
    }
    console.error("Source checks passed for prediction, reference, supervision and five CT layers.");
  }
  const mask=Uint8Array.from(p,t=>Number(t>=128)), review=new Uint8Array(N);
  const errors=()=>mask.reduce((s,t,i)=>s+Number(ref[i]>0 && t!==ref[i]-1),0);
  assert.equal(errors(),281887);
  const disk=mask.slice();
  assert.equal(brush.stamp(p,disk,788,340,1,"disk",88),24313);
  assert.equal(brush.stamp(p,mask,788,340,1),52232);
  assert.equal(errors(),229655);
  assert.equal(brush.stamp(p,mask,788,340,1),0);
  assert.throws(()=>brush.stamp(p,mask,-1,0,0));
  await assert.rejects(files.exportPatch(source,x,y,p,mask,review,[]),/reviewed/);
  // Mechanical test fixture only. This is not a human review.
  for(let row=222;row<431;row++)review.fill(1,row*W+648,row*W+885);
  const history=[{tool:"guided",target:1,size:128,points:[[788,340]]},
                 {mode:"review",xyxy:[648,222,885,431]}];
  const data=await files.exportPatch(source,x,y,p,mask,review,history);
  console.error("Correction and review checks passed. Test ZIP size",data.byteLength);
  if(process.argv.includes("--test-zip"))process.stdout.write(data);
}
test().catch(e=>{console.error(e);process.exitCode=1;});
