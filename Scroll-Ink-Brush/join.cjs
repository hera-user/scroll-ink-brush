// Merge the reviews.json sidecars from this editor. No TIFF is read or overwritten.
"use strict";
const fs=require("node:fs"),R=require("./reviews.js"),F=require("./tiles.js");
const catalog=require("./catalog.json"),atlas=require("./labels.json"),verify=require("./check-release.cjs");
async function run(args){
  const [mode,out,...paths]=args;
  if(!["overlay","extend"].includes(mode)||!/\.zip$/i.test(out)||!paths.length)
    throw Error("Usage: node join.cjs overlay|extend new.zip review1.json [review2.json ...]");
  if(fs.existsSync(out))throw Error("Choose a fresh output name.");
  let total=0;
  const sets=[],sources=[];
  for(const path of paths){
    total+=fs.statSync(path).size;
    if(total>64*1024*1024)throw Error("Combine smaller sets first (64 MiB total input limit).");
    const data=fs.readFileSync(path);
    sources.push(await F.digest(data));
    sets.push(JSON.parse(data));
  }
  const key=Object.keys(catalog).find(k=>catalog[k].segment===sets[0].segment);
  if(!key)throw Error("Unknown segment");
  const s=catalog[key],a=atlas[key];
  verify(s,a);
  const set=await R.join(s,sets);
  const {bytes,stats}=await R.output(s,a,set,mode,{input_reviews_sha256:sources});
  fs.writeFileSync(out,bytes,{flag:"wx"});
  console.log(JSON.stringify({sha256:await F.digest(bytes),bytes:bytes.length,...stats}));
}
run(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
