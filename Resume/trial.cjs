// Same resume engine on the same exports. The "separate" provider calls
// tile() from the unchanged original release for each selected location.
// --live performs actual public range reads. No browser or npm required.
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {createHash}=require("node:crypto"),{inflateSync}=require("node:zlib");
const root="../Scroll-Ink-Brush/";
const S=require(root+"resume.js"),R=require(root+"reviews.js"),F=require(root+"tiles.js");
const catalog=require(root+"catalog.json"),atlas=require(root+"labels.json");
const sha=b=>createHash("sha256").update(b).digest("hex");
const [base,fixtures,cache,key,mode,flag]=process.argv.slice(2);
assert(["G","J"].includes(key)&&["separate","grouped"].includes(mode));
assert(!flag||flag==="--live");
const src=path.resolve(base,"tiles.js");
assert.equal(sha(fs.readFileSync(src)),"7df9d011a7d48d111dc657614dda4f19ed87c908253b6ab328fa788223dc48fc");
const original=require(src),s=catalog[key],dest=path.resolve(cache,key);
const remote=globalThis.fetch;
let requests=0,bytes=0,miss=0;
const packet=(a,b)=>path.join(dest,a+"-"+b+".bin");
function cached(start,n){
  const blocks=[];
  let at=start;
  while(at<start+n){
    const name=fs.readdirSync(dest).find(f=>f.startsWith(at+"-")&&f.endsWith(".bin"));
    assert(name,"Run the separate mode once with --live first.");
    const b=fs.readFileSync(path.join(dest,name));assert(b.length>0);blocks.push(b);at+=b.length;
  }
  assert.equal(at,start+n,"Read outside the recorded intervals");
  return Buffer.concat(blocks);
}
// Node-only transport counter. The original range validator and TIFF parser
// run unmodified. A local replay has no network component in its timings.
globalThis.fetch=async(url,options)=>{
  assert.equal(url,F.base+s.map);
  const [_,first,last]=options.headers.Range.match(/^bytes=(\d+)-(\d+)$/);
  const a=+first,n=+last-a+1;
  assert(n>0&&n<=1200000&&a>=0&&a+n<=s.total);
  requests++;bytes+=n;assert(bytes<=12000000&&requests<=18);
  let data;
  if(flag){
    const resp=await remote(url,options);
    assert.equal(resp.status,206);
    assert.equal(+resp.headers.get("Content-Length"),n);
    assert.equal(resp.headers.get("ETag"),s.etag);
    data=Buffer.from(await resp.arrayBuffer());assert.equal(data.length,n);
    if(mode==="separate"&&!fs.existsSync(packet(a,n))){
      fs.mkdirSync(dest,{recursive:true});fs.writeFileSync(packet(a,n),data,{flag:"wx"});miss++;
    }
    assert(data.equals(cached(a,n)));
  }else data=cached(a,n);
  return new Response(data,{status:206,headers:{"Content-Length":String(n),ETag:s.etag}});
};
async function main(){
  const archive=fs.readFileSync(path.resolve(fixtures,key+"-overlay.zip"));
  const file=new Blob([archive]),before=performance.now();
  const info=await S.inspect(file,catalog,atlas);
  assert.equal(info.key,key);assert.equal(info.records.length,key==="G"?8:9);
  const old=R.session(),open=mode==="separate"?
    (c,x,y)=>async()=>(await original.tile(c,x,y)).p:()=>null;
  const plan=S.plan(info,old,0,false,open);
  const start=performance.now();
  const restored=await S.restore(plan,old);
  const end=performance.now(),memory=process.resourceUsage().maxRSS;
  if(mode==="grouped"){assert.equal(bytes,restored.traffic);assert.equal(requests,restored.requests);}
  const actual=R.collection(s,restored.book.saved(s).map(t=>t.entry));
  assert.equal(actual.records.length,info.records.length);
  // Compare the locations, decoded review hashes, class counts and source
  // hashes. Different Deflate encoders can represent the same review.
  const recordList=list=>list.map(({data,...rest})=>rest);
  assert.deepEqual(recordList(actual.records),recordList(info.records));
  assert.equal(old.saved(s).length,0);
  console.log(JSON.stringify({key,mode,live:!!flag,tiles:info.records.length,
    previewBytes:info.fileBytes,zipBytes:archive.length,requests,bytes,newCacheFiles:miss,
    previewMs:start-before,restoreMs:end-start,totalMs:end-before,peakKiB:memory,
    digest:sha(JSON.stringify(recordList(actual.records)))}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
