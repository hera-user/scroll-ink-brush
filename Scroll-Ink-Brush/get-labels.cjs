// Prepare the original, full-grid release for offline editing. We store
// only nonempty, native 1024 px tiles, ready for TIFF Deflate passthrough.
"use strict";
const fs=require("node:fs"),path=require("node:path"),z=require("node:zlib");
const assert=require("node:assert/strict");
const {index,square,sha}=require("./prepare.cjs");
const catalog=require("./catalog.json");
const out=process.argv[2]||path.join(__dirname,"labels.json");
const W=1024;
async function loadRelease(){
  if(fs.existsSync(out))throw Error("Pass a new output path to keep the existing release intact.");
  const atlas={};
  let total=0;
  for(const [key,s] of Object.entries(catalog)){
    const cols=Math.ceil(s.width/W);
    const release={source:s.labels,shape:[s.height,s.width],planes:{},counts:{}};
    for(const kind of s.arrays){
      const spec=await index(key,kind);
      total+=spec.bytes;
      const ids=new Set();
      for(const id of spec.chunks.keys()){
        const r=Math.floor(id/spec.nx/2), c=Math.floor(id%spec.nx/2);
        if(r*W<s.height && c*W<s.width)ids.add(r*cols+c);
      }
      let count=0;
      const tiles={};
      for(const id of [...ids].sort((a,b)=>a-b)){
        const x=id%cols*W,y=Math.floor(id/cols)*W;
        const b=square(spec,y,x);
        let marked=0;
        for(let j=0;j<W;j++){
          const end=y+j<s.height?Math.min(W,s.width-x):0;
          for(let i=j*W;i<j*W+end;i++){
            marked+=b[i];b[i]*=255;
          }
          if(end<W)b.fill(0,j*W+end,(j+1)*W);
        }
        if(!marked)continue;
        count+=marked;
        tiles[id]=z.deflateSync(b,{level:6}).toString("base64");
      }
      release.planes[kind]=tiles;
      release.counts[kind]=count;
    }
    assert.deepEqual(s.labelCounts,release.counts);
    require("./check-release.cjs")(s,release);
    atlas[key]=release;
    console.log(key,release.counts);
  }
  const json=JSON.stringify(atlas);
  fs.writeFileSync(out,json,{flag:"wx"});
  console.log("Read",total,"bytes. Output",json.length,sha(json));
}
loadRelease().catch(e=>{console.error(e);process.exitCode=1;});
