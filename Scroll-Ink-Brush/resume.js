/* Resume reviewed pixels only. A version 2 sidecar records ternary labels,
   not the annotator's unreviewed draft. No URL is taken from the input file. */
const InkResume=((F,R,proof)=>{
  "use strict";
  const W=1024,N=W*W,HEADER=16384,MAX_JSON=64*1024*1024;
  const decode=b=>new TextDecoder("utf-8",{fatal:true}).decode(b);
  const check=(ok,message="Use the original editor ZIP or its reviews.json file.")=>{
    if(!ok)throw Error(message);
  };
  const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
  const u16=(b,i)=>view(b).getUint16(i,true),u32=(b,i)=>view(b).getUint32(i,true);
  const location=r=>"column "+r.origin_yx[1]/W+", row "+r.origin_yx[0]/W;
  function parse(b){
    try{return JSON.parse(decode(b));}
    catch{throw Error("Cannot read the JSON. Choose the original ZIP or reviews.json.");}
  }

  // Read only headers and the two stored JSON members, never the TIFF
  // bodies. This reader accepts the editor's fixed layout, not general ZIPs.
  async function readFile(file,signal){
    let fileBytes=0;
    async function read(at,length){
      signal?.throwIfAborted();
      check(at>=0&&length>0&&at+length<=file.size);
      const b=new Uint8Array(await file.slice(at,at+length).arrayBuffer());
      check(b.length===length);
      fileBytes+=length;
      return b;
    }
    check(file.size>22);
    const footer=await read(file.size-22,22);
    if(u32(footer,0)!==0x06054b50){
      check(file.size<=MAX_JSON,"Choose a reviews.json file up to 64 MiB or an original editor ZIP.");
      const raw=await read(0,file.size);
      return {set:parse(raw),fileBytes,kind:"JSON",digest:await F.digest(raw)};
    }
    const count=u16(footer,10),length=u32(footer,12),start=u32(footer,16);
    check([4,5].includes(count)&&u16(footer,8)===count&&u32(footer,4)===0&&
          u16(footer,20)===0&&length<=8192&&start+length===file.size-22);
    const dir=await read(start,length),entries=new Map();
    let at=0,next=0,small=false;
    for(let i=0;i<count;i++){
      check(at+46<=length&&u32(dir,at)===0x02014b50);
      const method=u16(dir,at+10),size=u32(dir,at+20),plain=u32(dir,at+24);
      const n=u16(dir,at+28),offset=u32(dir,at+42);
      check(offset===next&&size>0&&u16(dir,at+8)===2048&&u32(dir,at+30)===0&&
            u16(dir,at+34)===0&&n>0&&at+46+n<=length);
      const name=decode(dir.subarray(at+46,at+46+n));
      check(!entries.has(name));
      next=offset+30+n+size;
      entries.set(name,{offset,n,size,plain,method,crc:u32(dir,at+16)});
      at+=46+n;
    }
    check(next===start&&at===length);
    const names=[...entries.keys()],segment=names[0].split("/")[0];
    check(/^[A-Za-z0-9_-]+$/.test(segment));
    const root=segment+"/",roles=["inklabels","supervision_mask"];
    if(count===5)roles.push("validation_mask");
    const expected=roles.map(k=>root+segment+"_"+k+".tif");
    expected.push(root+"reviews.json",root+"annotation.json");
    // Only the TIFFs may use raw Deflate. Verify their local headers without
    // touching image data. The stored review and annotation remain mandatory.
    for(const [i,name] of names.entries()){
      check(name===expected[i]);
      const {offset,n,size,plain,method,crc}=entries.get(name);
      if(method===8){
        check(i<roles.length&&size<plain);
        small=true;
      }else check(method===0&&size===plain);
      const head=await read(offset,30+n);
      check(u32(head,0)===0x04034b50&&u16(head,6)===2048&&u16(head,8)===method&&
            u32(head,14)===crc&&u32(head,18)===size&&u32(head,22)===plain&&
            u16(head,26)===n&&u16(head,28)===0&&decode(head.subarray(30))===name);
    }
    async function member(name){
      const {offset,n,size,crc}=entries.get(root+name);
      check(size<=MAX_JSON,"Oversized "+name);
      const b=await read(offset+30+n,size);
      check(F.crc32(b)===crc,name+" failed its ZIP checksum.");
      return b;
    }
    const data=await member("reviews.json"),digest=await F.digest(data);
    const set=parse(data),meta=parse(await member("annotation.json"));
    check(meta.version===2&&meta.segment===segment&&set.segment===segment&&
      (meta.mode==="extend"||(meta.mode==="overlay"&&count===4))&&
      Array.isArray(meta.files)&&meta.files.length===count-1&&
      meta.files.every((f,i)=>f.name===expected[i]&&/^[0-9a-f]{64}$/.test(f.sha256))&&
      meta.files.at(-1).sha256===digest,"The review file does not match the export.");
    for(const k of ["source","etag","surface","release","label_sha256","shape_yx","tile_side"])
      check(JSON.stringify(meta[k])===JSON.stringify(set[k]),"The export and review metadata differ.");
    return {set,fileBytes,kind:small?"Smaller ZIP":"ZIP",digest,mode:meta.mode,roles:roles.length};
  }

  async function inspect(file,catalog,atlas,signal){
    const {set,fileBytes,kind,digest,mode,roles}=await readFile(file,signal);
    const key=Object.keys(catalog).find(k=>catalog[k].segment===set?.segment);
    check(key&&set.version===2,"Choose a v2 ZIP or reviews.json from a supported segment.");
    const source=catalog[key];
    if(mode==="extend")check(roles===source.arrays.length,"Label planes differ from the pinned release.");
    // Join verifies the full pinned identity, duplicate locations, record
    // hashes, counts and values. All locations are checked before any fetch.
    // Check the existing review buffer before join releases it. Decode the
    // same reference planes as the viewer, without assembling a display image.
    let total=0,positive=0;
    const {records}=await R.join(source,[set],async(r,mask)=>{
      signal?.throwIfAborted();
      const [y,x]=r.origin_yx;
      if(source.arrays.includes("validation")){
        const [,,held]=await R.referencePlanes(source,atlas[key],x,y);
        for(let i=0;i<N;i++)if(held[i]&&mask[i])
          throw Error("Review overlaps validation at "+location(r)+".");
      }
      total+=r.count;positive+=r.positive;
    });
    return {key,source,records,fileBytes,kind,digest,total,positive};
  }

  // A matching record can be revisited. Never replace a different local
  // checkpoint, even if it contains only unmarked edits.
  function plan(input,book,index,one,local,onDemand=false){
    const selected=input.records[index];
    check(selected,"Choose a tile to open.");
    const records=one?[selected]:input.records;
    let remote=0,kept=0,total=0,positive=0,deferred=0;
    // Never trust a source hash supplied by the review alone. Only use an
    // independent pin from this build, for this exact map and annotation set.
    const s=input.source,release=proof[input.key];
    const identity=[s.segment,s.map,s.etag,s.headerSHA256,s.labels,s.labelSHA256,s.width,s.height];
    const pins=onDemand&&!one&&JSON.stringify(release?.source)===JSON.stringify(identity)?
      release.tiles:null;
    const steps=records.map(r=>{
      const [y,x]=r.origin_yx;
      const existing=book.occupied(input.source,x,y);
      check(!existing||(existing.reviewHash===r.sha256&&existing.sourceHash===r.source_tile_sha256),
        "Different local work at "+location(r)+". Use a fresh tab or select a different tile.");
      const cached=local(input.source,x,y);
      const skip=!!existing&&r!==selected;
      const pin=(!cached&&!skip&&r!==selected)?pins?.[R.tileId(s,x,y)]:undefined;
      if(pin!==undefined){
        check(pin===r.source_tile_sha256,"The prediction does not match "+location(r)+".");
        deferred++;
      }else if(!cached&&!skip)remote++;
      if(existing)kept++;
      total+=r.count;positive+=r.positive;
      return {r,x,y,existing,cached,skip,pin};
    });
    return {input,steps,selected,remote,kept,total,positive,deferred,
      upperBytes:(remote||deferred)?HEADER+1200000*remote:0};
  }

  // Requests contain only selected, physically adjacent compressed tiles.
  // A scattered selection never pulls gap bytes. Only one batch is held.
  function group(plan,header){
    const work=plan.steps.filter(t=>!t.skip&&!t.cached).map(step=>({
      step,...F.tileEntry(header,plan.input.source,step.x,step.y)
    })).sort((a,b)=>a.offset-b.offset);
    const all=[];
    for(const item of work){
      // Keep full restore order for deterministic action histories. Never
      // extend a byte range across a tile whose body was not requested.
      if(item.step.pin){all.push({defer:item.step});continue;}
      let last=all.at(-1);
      if(!last||last.defer||last.offset+last.size!==item.offset||last.size+item.bytes>1200000){
        last={offset:item.offset,size:0,tiles:[]};all.push(last);
      }
      last.tiles.push(item);last.size+=item.bytes;
    }
    return all;
  }
  async function restore(plan,original,{signal,progress=()=>{},read=F.range}={}){
    const book=original.fork(),{source,digest}=plan.input;
    let done=0,traffic=0,requests=0,open=null;
    async function range(offset,n){
      signal?.throwIfAborted();
      const b=await read(source.map,offset,n,source.etag,signal);
      check(b.length===n,"Incomplete source read.");
      requests++;traffic+=n;
      return b;
    }
    const history=r=>[{mode:"resume",reviews_sha256:digest,record_sha256:r.sha256}];
    async function keep(step,p){
      signal?.throwIfAborted();
      const {r,x,y,existing}=step;
      progress(++done,plan.steps.length,traffic);
      check(p.length===N&&await F.digest(p)===r.source_tile_sha256,
        "The prediction does not match "+location(r)+".");
      if(!existing){
        const tri=await R.unpack(source,r),draft=new Uint8Array(N),review=new Uint8Array(N);
        for(let k=0;k<N;k++){
          review[k]=Number(tri[k]!==0);
          draft[k]=tri[k]?tri[k]-1:Number(p[k]>=128);
        }
        await book.keep(source,x,y,p,draft,review,history(r));
        check(book.occupied(source,x,y)?.reviewHash===r.sha256,"Review changed during reconstruction.");
      }
      if(r===plan.selected)open={x,y,p};
    }
    for(const step of plan.steps){
      if(step.skip){done++;continue;}
      if(step.cached)await keep(step,await step.cached());
    }
    if(plan.remote||plan.deferred){
      const header=await range(0,HEADER);
      check(await F.digest(header)===source.headerSHA256,"Prediction header has changed.");
      for(const batch of group(plan,header)){
        if(batch.defer){
          signal?.throwIfAborted();
          const {r,pin}=batch.defer;
          await book.defer(source,r,pin,history(r));
          progress(++done,plan.steps.length,traffic);
          continue;
        }
        const body=await range(batch.offset,batch.size);
        for(const item of batch.tiles){
          const at=item.offset-batch.offset;
          await keep(item.step,await F.inflate(body.subarray(at,at+item.bytes),N));
        }
      }
    }
    signal?.throwIfAborted();
    check(open&&done===plan.steps.length);
    return {book,open,traffic,requests};
  }
  return {inspect,plan,restore,location};
})(typeof module!=="undefined"?require("./tiles.js"):InkFiles,
   typeof module!=="undefined"?require("./reviews.js"):InkReview,
   typeof module!=="undefined"?require("./predictions.json"):InkPredictionIndex);
if(typeof module!=="undefined")module.exports=InkResume;
