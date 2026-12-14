"use strict";
const assert=require("node:assert/strict");
const {inflateSync}=require("node:zlib");
const {createHash}=require("node:crypto");
const catalog=require("./catalog.json");
function verify(s,a){
  const W=1024,cols=Math.ceil(s.width/W),h=createHash("sha256");
  assert.equal(a.source,s.labels);
  assert.deepEqual(a.shape,[s.height,s.width]);
  assert.deepEqual(Object.keys(a.planes),s.arrays);
  for(const k of s.arrays){
    let count=0;
    for(const [i,b] of Object.entries(a.planes[k])){
      assert(Number.isInteger(+i)&&+i>=0&&+i<cols*Math.ceil(s.height/W));
      const p=inflateSync(Buffer.from(b,"base64"),{maxOutputLength:W*W});
      assert.equal(p.length,W*W);
      h.update(k+"/"+i+"/"+createHash("sha256").update(p).digest("hex")+"\n");
      for(let j=0;j<p.length;j++)if(p[j])count++;
    }
    assert.equal(count,a.counts[k]);
    assert.equal(count,s.labelCounts[k]);
  }
  assert.equal(h.digest("hex"),s.labelSHA256,"Release tile digest mismatch");
}
if(require.main===module){
  const atlas=require("./labels.json");
  for(const [key,s] of Object.entries(catalog))verify(s,atlas[key]);
  console.log("Verified original label, supervision and optional validation planes of all eight segments.");
}
module.exports=verify;
