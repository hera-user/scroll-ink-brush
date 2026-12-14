// Build the second cohort from the pinned source keys and repeat the
// selection directly from supervision. No reference to V1 or V2 performance.
"use strict";
const fs=require("node:fs"),path=require("node:path"),z=require("node:zlib");
const assert=require("node:assert/strict");
const {index,sites,square,sha,retry}=require("./prepare.cjs");
const {range,tileEntry}=require("./tiles.js");
const cohort=require("./second-cohort.json");
const out=process.argv[2], N=1024**2;
if(!out)throw Error("Pass an output directory for the second cohort");
async function run(){
  fs.mkdirSync(out,{recursive:true});
  let count=0,bytes=0;
  for(const [key,r] of Object.entries(cohort)){
    const s={labels:r.label.slice(0,-1),width:r.shape[1],height:r.shape[0],total:r.total};
    const hashes=Object.fromEntries(Object.entries(r.arrays).map(([name,h])=>[key+"/"+name,h]));
    const [ink,support]=await Promise.all(["inklabels","supervision"].map(kind=>index(key,kind,s,hashes)));
    const eligible=sites(s,support);
    assert.equal(eligible.length,r.eligible);
    const rank=pos=>sha([r.sc,r.seg,...pos].join("/"));
    const selected=eligible.sort((a,b)=>rank(a)<rank(b)?-1:rank(a)>rank(b)?1:0).slice(0,12);
    assert.equal(selected.length,Object.keys(r.packets).length);
    const head=await retry(()=>range(r.src,0,65536,r.etag));
    assert.equal(sha(head),r.header);
    bytes+=head.length+ink.bytes+support.bytes;
    for(const [y,x] of selected){
      const name=key+"-"+y+"-"+x+".bin";
      const part=tileEntry(head,s,x,y);
      assert(bytes+part.bytes<=100000000);
      const data=await retry(()=>range(r.src,part.offset,part.bytes,r.etag));
      bytes+=data.length;
      const p=z.inflateSync(data,{maxOutputLength:N});
      const packet=Buffer.concat([p,square(ink,y,x),square(support,y,x)]);
      assert.equal(sha(packet),r.packets[name],name);
      const dest=path.join(out,name);
      if(fs.existsSync(dest)){
        assert.equal(sha(z.inflateSync(fs.readFileSync(dest),{maxOutputLength:N*3})),r.packets[name]);
      }else fs.writeFileSync(dest,z.deflateSync(packet,{level:2}),{flag:"wx"});
      count++;
    }
    console.log(key,r.sc,selected.length,"of",eligible.length,"tiles");
  }
  console.log("Verified",count,"packets,",bytes,"input bytes");
}
run().catch(e=>{console.error(e);process.exitCode=1;});
