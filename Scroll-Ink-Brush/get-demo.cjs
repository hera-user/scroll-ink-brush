// Optional. Regenerate the offline data from the public S3 bucket and check each plane.
// The standalone example never needs this command. No code license covers the data.
"use strict";
const fs=require("node:fs"),path=require("node:path"),z=require("node:zlib");
const assert=require("node:assert/strict");
const {index,square,sha}=require("./prepare.cjs"), files=require("./tiles.js");
const {demo}=require("./manifest.json"),s=require("./catalog.json").B;
const {setTimeout:wait}=require("node:timers/promises");
const temporary=new Set(["ECONNRESET","ETIMEDOUT","EAI_AGAIN","UND_ERR_CONNECT_TIMEOUT","UND_ERR_SOCKET"]);

// Retry just the interrupted tile, CT plane or overview. Leave source checks intact.
async function readPart(label,read) {
  for(let attempt=0; ; attempt++) {
    try { return await read(); }
    catch(error) {
      const code=error.cause?.code ?? error.code;
      if(attempt>=2 || !(temporary.has(code) || error.name==="TimeoutError"))throw error;
      console.error("Retrying",label,"after",code ?? error.name);
      await wait(500 * 2**attempt);
    }
  }
}
function pack(bytes,expected) {
  assert.equal(sha(bytes),expected,"The example's source data changed");
  return z.deflateSync(bytes,{level:7}).toString("base64");
}
async function download() {
  const x=s.defaultX,y=s.defaultY;
  const {p}=await readPart("prediction",()=>files.tile(s,x,y));
  const ink=square(await index("B","inklabels"),y,x);
  const mask=square(await index("B","supervision"),y,x);
  const ref=Uint8Array.from(mask,(m,i)=>m*(1+ink[i]));
  const ct={};
  for(const [k,digest] of Object.entries(demo.ct)){
    ct[k]=pack(await readPart("CT "+k,()=>files.layer(s,x,y,Number(k))),digest);
  }
  const overview=Buffer.from(await readPart("overview",()=>files.overview(s))).toString("base64");
  return {p:pack(p,demo.p),ref:pack(ref,demo.ref),ct,sha:demo.p,overview};
}
if(require.main===module) {
  const out=process.argv[2]||path.join(__dirname,"demo.json");
  if(fs.existsSync(out))throw Error("File already exists. Pass a new path or use selftest.cjs --online to verify it.");
  download().then(data=>{
    fs.writeFileSync(out,JSON.stringify(data),{flag:"wx"});
    console.log("Data verified and saved to",out);
  }).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={download};
