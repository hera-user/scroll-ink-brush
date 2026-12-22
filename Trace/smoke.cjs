// Check the suggested practice stroke using a single pointer move and release.
// This edits an in-memory array only. No reviews are created.
"use strict";
const {inflateSync}=require("node:zlib");
const assert=require("node:assert/strict");
const demo=require("../Scroll-Ink-Brush/demo.json");
const classic=require("../Scroll-Ink-Brush/brush.js").create(1024,1024);
const brush=require("./stroke.js").create(1024,1024);
const trace=require("./trace.js");
const unpack=b64=>new Uint8Array(inflateSync(Buffer.from(b64,"base64")));
const p=unpack(demo.p), ref=unpack(demo.ref);
const baseline=Uint8Array.from(p,v=>Number(v>=128));
const errors=a=>a.reduce((n,x,i)=>n+Number(!!ref[i] && x!==ref[i]-1),0);
assert.equal(errors(baseline),281887);
for (const [shape,size] of [["guided",128],["disk",88]]) {
  const a=baseline.slice(), b=baseline.slice();
  classic.stamp(p,a,788,340,1,shape,size);
  brush.stamp(p,b,788,340,1,shape,size,b);
  assert.deepEqual(a,b);
}
const test=baseline.slice();
const dab=(x,y)=>brush.stamp(p,test,x,y,1,"guided",56,baseline);
dab(788,340);
trace.sample(788,340,530,555,56,true,dab);
assert.equal(errors(test),238354);
assert.equal(errors(baseline),281887);
console.log("PHerc. 139 w041 example, scripted Trace from (788,340) to (530,555). Disagreements",errors(baseline),"to",errors(test));
