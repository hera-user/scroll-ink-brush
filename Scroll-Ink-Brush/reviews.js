/* Sparse segment review. All coordinates are on the native prediction grid.
   Browser and Node use the same record, conflict and export code. */
const InkReview=(F=>{
  "use strict";
  const W=1024,N=W*W,enc=new TextEncoder(),hex=/^[0-9a-f]{64}$/;
  const check=(ok,message="Invalid review data")=>{if(!ok)throw Error(message);};
  const decode64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  function encode64(a){
    let s="";
    for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));
    return btoa(s);
  }
  const json=a=>enc.encode(JSON.stringify(a));
  const grid=s=>Math.ceil(s.width/W)*Math.ceil(s.height/W);
  function tileId(s,x,y){
    check(Number.isInteger(x)&&Number.isInteger(y)&&x%W===0&&y%W===0&&
      x>=0&&y>=0&&x+W<=s.width&&y+W<=s.height,"Bad tile coordinates");
    return y/W*Math.ceil(s.width/W)+x/W;
  }
  function match(s,a){
    check(a?.source===s.labels && a.shape[0]===s.height && a.shape[1]===s.width &&
      s.arrays.every(k=>a.planes[k]&&a.counts[k]===s.labelCounts[k]) &&
      Object.keys(a.planes).length===s.arrays.length,"Label release mismatch");
  }
  const plane=(a,k,id)=>a.planes[k]?.[id]?
    F.inflate(decode64(a.planes[k][id]),N):new Uint8Array(N);
  async function reference(s,a,x,y){
    match(s,a);
    const id=tileId(s,x,y);
    const [ink,support,held]=await Promise.all(["inklabels","supervision","validation"].map(k=>plane(a,k,id)));
    const labels=new Uint8Array(N);
    for(let i=0;i<N;i++)if(support[i])labels[i]=ink[i]?2:1;
    return {labels,held};
  }
  function mark(review,held,x1,y1,x2,y2,value){
    let skipped=0;
    for(let j=y1;j<y2;j++)for(let i=j*W+x1;i<j*W+x2;i++){
      if(value && held[i]){skipped++;continue;}
      review[i]=value?1:0;
    }
    return skipped;
  }
  // Bind the payload to one segment, reference release, tile and source hash.
  function identity(s){
    return {version:2,segment:s.segment,source:F.base+s.map,etag:s.etag,surface:F.base+s.surface,
      release:F.base+s.labels,label_sha256:s.labelSHA256,shape_yx:[s.height,s.width],tile_side:W};
  }
  async function seal(s,x,y,sourceHash,pixels){
    const sha=await F.digest(pixels);
    return F.digest(json([identity(s),x,y,sourceHash,sha]));
  }
  async function pack(s,x,y,hash,pixels){
    tileId(s,x,y);
    check(hex.test(hash)&&pixels.length===N);
    let count=0,positive=0;
    for(let i=0;i<N;i++)if(pixels[i]){
      check(pixels[i]===1||pixels[i]===2);
      count++;positive+=pixels[i]-1;
    }
    check(count,"Mark a reviewed region before exporting");
    return {origin_yx:[y,x],source_tile_sha256:hash,count,positive,
      sha256:await seal(s,x,y,hash,pixels),data:encode64(await F.deflate(pixels))};
  }
  async function record(s,x,y,prob,draft,review){
    check(prob.length===N&&draft.length===N&&review.length===N);
    const a=new Uint8Array(N);
    for(let i=0;i<N;i++)if(review[i])a[i]=1+draft[i];
    return pack(s,x,y,await F.digest(prob),a);
  }
  async function unpack(s,r){
    check(Array.isArray(r?.origin_yx)&&r.origin_yx.length===2);
    const [y,x]=r.origin_yx;
    tileId(s,x,y);
    check(typeof r.source_tile_sha256==="string"&&hex.test(r.source_tile_sha256)&&
      typeof r.data==="string"&&r.data.length<=1500000);
    const p=await F.inflate(decode64(r.data),N);
    check(await seal(s,x,y,r.source_tile_sha256,p)===r.sha256,"Review digest mismatch");
    let n=0,positive=0;
    for(let i=0;i<N;i++){
      check(p[i]<=2);
      if(p[i]){n++;positive+=p[i]-1;}
    }
    check(n>0&&r.count===n&&r.positive===positive,"Incorrect review count");
    return p;
  }
  function collection(s,records){
    return {...identity(s),records:[...records].sort((a,b)=>
      a.origin_yx[0]-b.origin_yx[0]||a.origin_yx[1]-b.origin_yx[1])};
  }
  function validate(s,set){
    for(const [k,v] of Object.entries(identity(s)))
      check(JSON.stringify(set[k])===JSON.stringify(v),"Different source or label release");
    check(Array.isArray(set.records)&&set.records.length>0&&set.records.length<=grid(s),
      "No reviews or invalid tile count");
  }
  function location(x,y,i){return " at X "+(x+i%W)+", Y "+(y+Math.floor(i/W));}
  async function join(s,sets){
    const records=new Map();
    for(const set of sets){
      validate(s,set);
      const seen=new Set();
      for(const r of set.records){
        const b=await unpack(s,r),[y,x]=r.origin_yx,id=tileId(s,x,y);
        check(!seen.has(id),"Duplicate tile inside input");
        seen.add(id);
        const old=records.get(id);
        if(!old){records.set(id,r);continue;}
        check(old.source_tile_sha256===r.source_tile_sha256,"Different prediction on same tile");
        if(old.sha256===r.sha256)continue;
        const a=await unpack(s,old);
        for(let i=0;i<N;i++)if(b[i]){
          if(a[i]&&a[i]!==b[i])throw Error("Conflicting reviews"+location(x,y,i));
          a[i]=b[i];
        }
        records.set(id,await pack(s,x,y,r.source_tile_sha256,a));
      }
    }
    return collection(s,records.values());
  }
  // Extend preserves all published supervision and validation, including any
  // original positive values outside support. Only explicit new marks can change them.
  async function output(s,a,set,mode="overlay",extra={}){
    match(s,a);validate(s,set);
    const extend=mode==="extend",id=s.segment;
    check(extend||mode==="overlay");
    check(/^[A-Za-z0-9_.-]+$/.test(id)&&!id.includes(".."));
    const planes={},seen=new Set(),empty=await F.deflate(new Uint8Array(N));
    for(const k of extend?s.arrays:["inklabels","supervision"]){
      planes[k]=new Map();
      if(extend)for(const [i,b] of Object.entries(a.planes[k]))planes[k].set(+i,decode64(b));
    }
    let reviewed=0,positive=0,written=0,writtenPositive=0,known=0,disagree=0;
    for(const r of set.records){
      const p=await unpack(s,r),[y,x]=r.origin_yx,i=tileId(s,x,y);
      check(!seen.has(i),"Duplicate tile inside input");
      seen.add(i);
      const held=await plane(a,"validation",i);
      const ink=extend?await plane(a,"inklabels",i):new Uint8Array(N);
      const support=extend?await plane(a,"supervision",i):new Uint8Array(N);
      let changed=0;
      for(let j=0;j<N;j++)if(p[j]){
        if(held[j])throw Error("Validation pixel"+location(x,y,j));
        const value=p[j]-1;
        reviewed++;positive+=value;
        if(support[j]){
          known++;
          if(Number(ink[j]>0)!==value)disagree++;
          continue;
        }
        changed++;written++;writtenPositive+=value;
        ink[j]=value*255;support[j]=255;
      }
      if(!changed)continue;
      planes.inklabels.set(i,await F.deflate(ink));
      planes.supervision.set(i,await F.deflate(support));
    }
    check(written>0,"All marked pixels already have labels. Choose Reviews only.");
    const files=[];
    for(const [kind,tiles] of Object.entries(planes)){
      const suffix=kind==="inklabels"?kind:kind+"_mask";
      files.push([id+"/"+id+"_"+suffix+".tif",F.tiled(s.width,s.height,tiles,empty)]);
    }
    files.push([id+"/reviews.json",json(set)]);
    const stats={tiles:seen.size,reviewed,positive,written,writtenPositive,skippedKnown:known,
      skippedDisagreements:disagree,supervised:written+(extend?a.counts.supervision:0)};
    const meta={...identity(s),mode,stats,threshold:128,validation:s.arrays.includes("validation")?
      (extend?"Released mask included unchanged":"Released validation excluded from reviews"):
      "No validation mask in the pinned release. Check your own split.",
      note:extend?"Published supervision kept. Only reviewed pixels outside it and validation added.":
        "Reviews only. Unknown outside the marked pixels. Do not overwrite existing labels.",
      files:await Promise.all(files.map(async ([name,b])=>({name,sha256:await F.digest(b)}))),
      credit:"Vesuvius Challenge – CT Scans of Herculaneum Papyri. https://vesuviuschallenge.org/data · CC BY-NC 4.0. Adapted predictions and annotations.",
      details:extra};
    files.push([id+"/annotation.json",enc.encode(JSON.stringify(meta,null,2))]);
    return {bytes:F.zip(files),stats};
  }
  // Closed tiles retain the compact draft, including unreviewed edits. Only
  // ternary review records are allowed into the export, never that draft.
  function session(){
    const books=new Map();
    function book(s){
      if(!books.has(s))books.set(s,new Map());
      return books.get(s);
    }
    async function keep(s,x,y,prob,draft,review,actions){
      const id=tileId(s,x,y),key=book(s),both=new Uint8Array(N);
      let changed=false,marked=0;
      for(let i=0;i<N;i++){
        if(draft[i]!==Number(prob[i]>=128))changed=true;
        marked+=review[i];both[i]=draft[i]+2*review[i];
      }
      if(!marked&&!changed){key.delete(id);return;}
      const checkpoint=await F.deflate(both);
      const entry=marked?await record(s,x,y,prob,draft,review):null;
      key.set(id,{x,y,entry,checkpoint,hash:entry?.source_tile_sha256??await F.digest(prob),actions:actions.slice()});
    }
    async function load(s,x,y,prob){
      const old=book(s).get(tileId(s,x,y));
      const draft=new Uint8Array(N),review=new Uint8Array(N);
      if(old){
        check(old.hash===await F.digest(prob),"Different prediction for a saved tile");
        const p=await F.inflate(old.checkpoint,N);
        for(let i=0;i<N;i++){draft[i]=p[i]&1;review[i]=p[i]>>1;}
      }else for(let i=0;i<N;i++)draft[i]=Number(prob[i]>=128);
      return {draft,review,actions:old?old.actions.slice():[],restored:!!old};
    }
    function saved(s){
      return [...book(s).values()].filter(item=>item.entry);
    }
    async function write(s,a,mode){
      const all=saved(s);
      const set=collection(s,all.map(t=>t.entry));
      const history=all.map(t=>({origin_yx:[t.y,t.x],actions:t.actions}));
      return output(s,a,set,mode,{history});
    }
    return {keep,load,saved,write};
  }
  return {tileId,reference,mark,record,unpack,collection,join,output,session};
})(typeof module!=="undefined"?require("./tiles.js"):InkFiles);
if(typeof module!=="undefined")module.exports=InkReview;
