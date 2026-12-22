/* This codec supports one known layout of the Vesuvius Challenge public maps.
   All coordinates in the export are on the original native prediction grid. */
const InkFiles = (() => {
  const side=1024, count=side*side, enc=new TextEncoder();
  const base="https://vesuvius-challenge-open-data.s3.us-east-1.amazonaws.com/";
  function check(value,msg="Unexpected data format"){if(!value)throw Error(msg);}
  function concat(parts){
    const dst=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));
    let offset=0;
    for(const part of parts){dst.set(part,offset);offset+=part.length;}
    return dst;
  }
  async function stream(bytes, codec, limit){
    const reader=new Blob([bytes]).stream().pipeThrough(codec).getReader();
    const parts=[];
    let at=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      at+=value.length;
      if(at>limit){await reader.cancel();throw Error("Size limit exceeded");}
      parts.push(value);
    }
    return concat(parts);
  }
  async function inflate(bytes,n){
    const data=await stream(bytes,new DecompressionStream("deflate"),n);
    check(data.length===n,"Decoded size mismatch");
    return data;
  }
  function deflate(bytes){return stream(bytes,new CompressionStream("deflate"),bytes.length+65536);}
  async function digest(bytes){
    const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    return Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("");
  }
  const maxRange=1200000;
  async function range(key,start,n,etag,signal){
    check(/^PHerc[\w]+\/segments\/[A-Za-z0-9._/-]+$/.test(key)&&!key.includes(".."));
    check(Number.isSafeInteger(start) && start>=0 && n>0 && n<=maxRange);
    const timeout=AbortSignal.timeout(25000);
    const r=await fetch(base+key,{headers:{Range:"bytes="+start+"-"+(start+n-1)},
      credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",
      signal:signal?AbortSignal.any([timeout,signal]):timeout});
    if(r.status!==206 || Number(r.headers.get("Content-Length"))!==n ||
       (etag && r.headers.get("ETag")!==etag)){
      if(r.body)await r.body.cancel();
      throw Error("Unexpected range or changed source. Recheck the published file.");
    }
    const bytes=new Uint8Array(await r.arrayBuffer());
    check(bytes.length===n,"Incomplete range");
    return bytes;
  }
  function tileEntry(buf,source,x,y){
    const v=new DataView(buf.buffer,buf.byteOffset,buf.length);
    const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
    check(u32(0)===0x002a4949);
    const pos=u32(4),nt=u16(pos),tags={};
    check(nt<64);
    for(let i=0;i<nt;i++){
      const a=pos+2+12*i,k=u16(a),t=u16(a+2),n=u32(a+4);
      if(t!==3 && t!==4)continue;
      if(n===1)tags[k]=(t===3?u16:u32)(a+8);
      if(k===324 || k===325){
        const off=u32(a+8);
        check(t===4 && n>1 && off+4*n<=buf.length);
        tags[k]=Array.from({length:n},(_,j)=>u32(off+4*j));
      }
    }
    check(tags[256]===source.width && tags[257]===source.height && tags[258]===8 &&
      [8,32946].includes(tags[259]) && tags[262]===1 && tags[277]===1 &&
      (tags[317]??1)===1 && tags[322]===side && tags[323]===side);
    check(x%side===0 && y%side===0 && x>=0 && y>=0 &&
      x+side<=source.width && y+side<=source.height,"Select a complete tile");
    const i=y/side*Math.ceil(source.width/side)+x/side;
    const offset=tags[324][i],bytes=tags[325][i];
    check(offset>0 && bytes>0 && bytes<=1200000 && offset+bytes<=source.total);
    return {offset,bytes};
  }
  async function tile(source,x,y){
    const header=await range(source.map,0,16384,source.etag);
    check(await digest(header)===source.headerSHA256,"Source header changed");
    const {offset,bytes}=tileEntry(header,source,x,y);
    const data=await range(source.map,offset,bytes,source.etag);
    return {p:await inflate(data,count),traffic:16384+bytes};
  }
  async function overview(source,local){
    const n=source.overviewBytes;
    check(Number.isSafeInteger(n) && n>0 && n<=2000000);
    // The w029 overview exceeds one allowed range. Keep the same per-read limit.
    let b=local;
    if(b==null){
      b=await range(source.overview,0,Math.min(n,maxRange));
      if(n>maxRange)b=concat([b,await range(source.overview,maxRange,n-maxRange)]);
    }
    check(b.length===n && await digest(b)===source.overviewSHA256,"Overview changed");
    return b;
  }
  async function layer(source,x,y,z){
    check(Number.isInteger(z) && z>=0 && z<109 && x%1024===0 && y%1024===0);
    const dst=new Uint8Array(256*256);
    await Promise.all([0,1,2,3].map(async k=>{
      const i=k>>1, j=k%2;
      const key=source.surface+"/2/0/"+(y/512+i)+"/"+(x/512+j);
      const data=await range(key,z*16384,16384);
      for(let row=0;row<128;row++)
        dst.set(data.subarray(row*128,(row+1)*128),(i*128+row)*256+j*128);
    }));
    return dst;
  }
  // Conventional tiled little-endian TIFF. Each tile has its own byte range.
  // Deflate the blank tile just once; never allocate the full image.
  function tiled(width,height,entries,empty){
    const cols=Math.ceil(width/side),n=cols*Math.ceil(height/side);
    check(n>1 && n<=4096);
    const tags=[[256,4,1,width],[257,4,1,height],[258,3,1,8],[259,3,1,8],[262,3,1,1],
       [277,3,1,1],[284,3,1,1],[322,4,1,side],[323,4,1,side],[324,4,n,0],[325,4,n,0]];
    const ifdEnd=8+2+12*tags.length+4;
    const head=new Uint8Array(ifdEnd+8*n),v=new DataView(head.buffer);
    const w16=(o,x)=>v.setUint16(o,x,true),w32=(o,x)=>v.setUint32(o,x,true);
    w32(0,0x002a4949);w32(4,8);w16(8,tags.length);
    tags[9][3]=ifdEnd;tags[10][3]=ifdEnd+4*n;
    tags.forEach(([k,t,l,z],i)=>{
      const a=10+i*12;w16(a,k);w16(a+2,t);w32(a+4,l);w32(a+8,z);
    });
    const parts=[head];
    let cur=head.length;
    for(let i=0;i<n;i++){
      const payload=entries.get(i)??empty;
      w32(ifdEnd+i*4,cur);w32(ifdEnd+(i+n)*4,payload.length);
      parts.push(payload);cur+=payload.length;
    }
    return concat(parts);
  }
  const table=Uint32Array.from({length:256},(_,x)=>{
    for(let j=0;j<8;j++)x=(x>>>1)^((x&1)?0xedb88320:0);
    return x;
  });
  function crc32(data){
    let crc=0xffffffff;
    for(const b of data)crc=(crc>>>8)^table[(crc^b)&255];
    return (~crc)>>>0;
  }
  // ZIP method 8 wraps only the TIFFs. A sparse label TIFF can contain the
  // same deflated blank tile hundreds of times. Leave review JSON stored.
  async function compactZip(files){
    const packed=new Map();
    for(const [name,data] of files){
      if(!name.endsWith(".tif"))continue;
      let codec;
      try{codec=new CompressionStream("deflate-raw");}
      catch{throw Error("Compact ZIP is unavailable. Clear Smaller ZIP and export again.");}
      const body=await stream(data,codec,data.length+65536);
      if(body.length<data.length)packed.set(name,body);
    }
    return zip(files,packed);
  }
  function zip(files,packed=null){
    const local=[],central=[];
    let offset=0;
    for(const [name,data] of files){
      const body=packed?.get(name)??data;
      const crc=crc32(data);
      const fn=enc.encode(name);
      for(const c of [false,true]){
        const h=new Uint8Array(c?46:30),v=new DataView(h.buffer);
        const z=c?2:0,w=(a,n)=>v.setUint16(a+z,n,true),l=(a,n)=>v.setUint32(a+z,n,true);
        v.setUint32(0,c?0x02014b50:0x04034b50,true);
        if(c)v.setUint16(4,20,true);
        w(4,20);w(6,2048);w(8,body===data?0:8);w(12,33);l(14,crc);l(18,body.length);l(22,data.length);w(26,fn.length);
        if(c){l(40,offset);central.push(h,fn);}else local.push(h,fn,body);
      }
      offset+=30+fn.length+body.length;
    }
    const dir=concat(central),footer=new Uint8Array(22),u=new DataView(footer.buffer);
    u.setUint32(0,0x06054b50,true);u.setUint16(8,files.length,true);u.setUint16(10,files.length,true);
    u.setUint32(12,dir.length,true);u.setUint32(16,offset,true);
    return concat([...local,dir,footer]);
  }
  async function exportPatch(source,x,y,prob,mask,review,history){
    check(x>=0 && y>=0 && x+side<=source.width && y+side<=source.height &&
      x%side===0 && y%side===0 && prob.length===count && mask.length===count && review.length===count);
    const ink=new Uint8Array(count),support=new Uint8Array(count);
    let known=0,positive=0;
    for(let i=0;i<count;i++)if(review[i]){
      support[i]=255;known++;
      if(mask[i]){ink[i]=255;positive++;}
    }
    check(known>0,"Mark a reviewed region before exporting");
    const i=y/side*Math.ceil(source.width/side)+x/side;
    const empty=await deflate(new Uint8Array(count));
    const files=[];
    const id=source.segment;
    check(/^[A-Za-z0-9_.-]+$/.test(id)&&!id.includes(".."));
    for(const [suffix,a] of [["inklabels",ink],["supervision_mask",support]]){
      const bytes=tiled(source.width,source.height,new Map([[i,await deflate(a)]]),empty);
      files.push([id+"/"+id+"_"+suffix+".tif",bytes]);
    }
    const meta={version:1,source:base+source.map,surface:base+source.surface,etag:source.etag,
      shape_yx:[source.height,source.width],origin_yx:[y,x],shape_patch_yx:[side,side],
      source_tile_sha256:await digest(prob),threshold:128,supervised:known,positive,
      history,files:await Promise.all(files.map(async ([name,a])=>({name,sha256:await digest(a)}))),
      note:"Only explicitly reviewed pixels are supervised. All other pixels are unknown. This pair is a separate annotation overlay. Do not overwrite existing labels.",
      credit:"Vesuvius Challenge – CT Scans of Herculaneum Papyri. https://vesuviuschallenge.org/data · CC BY-NC 4.0. Edited model predictions."};
    files.push([id+"/annotation.json",enc.encode(JSON.stringify(meta,null,2))]);
    return zip(files);
  }
  return {range,tileEntry,tile,layer,overview,exportPatch,inflate,deflate,digest,base,tiled,zip,compactZip,crc32};
})();
if(typeof module!=="undefined")module.exports=InkFiles;
