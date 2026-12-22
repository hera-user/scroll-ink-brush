// Exercise the exact preview, prediction match, staged import and export
// functions used in Chrome. These are mechanical fixtures, never annotations.
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {inflateSync}=require("node:zlib");
const src="../Scroll-Ink-Brush/",S=require(src+"resume.js"),R=require(src+"reviews.js"),F=require(src+"tiles.js");
const catalog=require(src+"catalog.json"),atlas=require(src+"labels.json"),manifest=require(src+"manifest.json");
const [fixtures,packets,ranges,output]=process.argv.slice(2);
const N=1024**2;
const json=v=>new Blob([JSON.stringify(v)]);
const inspect=file=>S.inspect(file,catalog,atlas);
const at=(p,f)=>fs.readFileSync(path.resolve(p,f));
function probability(key,r){
  if(key==="B")return inflateSync(Buffer.from(require(src+"demo.json").p,"base64"));
  const name=[key,...r.origin_yx].join("-")+".bin";
  const raw=inflateSync(at(packets,name));
  assert.equal(require("node:crypto").createHash("sha256").update(raw).digest("hex"),manifest.packets[name]);
  return raw.subarray(0,N);
}
function recorded(key){
  return async(map,offset,n,etag)=>{
    const s=catalog[key];
    assert.equal(map,s.map);assert.equal(etag,s.etag);
    const dir=path.resolve(ranges,key),end=offset+n,parts=[];
    assert(n<=1200000);
    while(offset<end){
      const name=fs.readdirSync(dir).find(f=>f.startsWith(offset+"-")&&f.endsWith(".bin"));
      assert(name);
      const b=at(dir,name);assert(b.length);
      parts.push(b);offset+=b.length;
    }
    assert.equal(offset,end);return Buffer.concat(parts);
  };
}

async function verify(key){
  const s=catalog[key],a=atlas[key],fixture=key+(key==="B"?"-trace.zip":"-overlay.zip");
  const archive=at(fixtures,fixture),info=await inspect(new Blob([archive]));
  const set=R.collection(s,info.records);
  assert.deepEqual((await inspect(json(set))).records,info.records);
  assert.equal(info.key,key);
  if(key!=="B"){
    const extended=await inspect(new Blob([at(fixtures,key+"-extend.zip")]));
    assert.deepEqual(extended.records,info.records);
  }
  const first=info.records[0],last=info.records.at(-1);
  const [y,x]=first.origin_yx;
  const same=()=>async()=>probability(key,first);
  const local=key==="B"?same:()=>null;
  const read=recorded(key);
  const book=R.session(),plan=S.plan(info,book,0,false,local);
  const result=await S.restore(plan,book,{read});
  assert.equal(book.saved(s).length,0);
  assert.equal(result.book.saved(s).length,info.records.length);
  assert.deepEqual(Uint8Array.from(result.open.p),Uint8Array.from(probability(key,first)));
  let known=0,unknown=0,reserved=0,differences=0;
  for(const r of info.records){
    const [jy,ix]=r.origin_yx,p=probability(key,r);
    const saved=await result.book.load(s,ix,jy,p);
    const raw=inflateSync(Buffer.from(r.data,"base64"));
    const {held}=await R.reference(s,a,ix,jy);
    assert(saved.restored);
    for(let i=0;i<N;i++){
      const baseline=Number(p[i]>=128);
      if(held[i]){assert.equal(saved.review[i],0);reserved++;}
      if(raw[i]){
        known++;
        assert.equal(saved.review[i],1);
        assert.equal(saved.draft[i],raw[i]-1);
        if(saved.draft[i]!==baseline)differences++;
      }else{
        unknown++;
        assert.equal(saved.review[i],0);
        assert.equal(saved.draft[i],baseline);
      }
    }
  }
  assert.equal(known,info.total);
  for(const mode of key==="B"?["overlay"]:["overlay","extend"]){
    const {bytes}=await result.book.write(s,a,mode);
    const again=await inspect(new Blob([bytes]));
    assert.deepEqual(again.records,info.records);
    fs.writeFileSync(path.resolve(output,key+"-"+mode+".zip"),bytes,{flag:"wx"});
  }

  // Restore a chosen tile, then extend that session and perform an idempotent
  // import. No re-fetch for existing checkpoints other than a new active tile.
  const chosen=await S.restore(S.plan(info,book,0,true,local),book,{read});
  assert.equal(chosen.book.saved(s).length,1);
  assert.equal(chosen.requests,key==="B"?0:2);
  const all=await S.restore(S.plan(info,chosen.book,0,false,
    (_,i,j)=>i===x&&j===y?same():null),chosen.book,{read});
  assert.equal(all.book.saved(s).length,info.records.length);
  assert.equal(chosen.book.saved(s).length,1);
  const exact=await S.restore(S.plan(info,all.book,0,false,
    (_,i,j)=>i===x&&j===y?same():null),all.book,{read});
  assert.equal(exact.requests,0);

  // Preserve an unreviewed edit on an otherwise identical checkpoint.
  const p=probability(key,first),active=await exact.book.load(s,x,y,p);
  const unmarked=active.review.indexOf(0);
  if(unmarked>=0){
    active.draft[unmarked]^=1;
    await exact.book.keep(s,x,y,p,active.draft,active.review,active.actions);
    const kept=await S.restore(S.plan(info,exact.book,0,true,same),exact.book,{read});
    const back=await kept.book.load(s,x,y,p);
    assert.deepEqual(back.draft,active.draft);assert.deepEqual(back.review,active.review);
  }
  // A later paint clears supervision. It must not reappear after a round trip.
  const paint=active.review.indexOf(1);
  active.draft[paint]^=1;active.review[paint]=0;
  await exact.book.keep(s,x,y,p,active.draft,active.review,active.actions);
  const after=await exact.book.write(s,a,"overlay");
  const changed=await inspect(new Blob([after.bytes]));
  const back=await S.restore(S.plan(changed,book,0,true,same),book,{read});
  const edited=await back.book.load(s,x,y,p);
  assert.equal(edited.review[paint],0);
  assert.equal(edited.draft[paint],Number(p[paint]>=128));
  assert.equal(changed.total,info.total-1);

  // The last tile already has local work. Both a draft and a different
  // review must block the full import before any source read occurs.
  const pending=R.session(),tail=probability(key,last),[ly,lx]=last.origin_yx;
  const current=await pending.load(s,lx,ly,tail);
  const k=(await R.unpack(s,last)).findIndex(v=>v!==0);
  current.draft[k]^=1;
  await pending.keep(s,lx,ly,tail,current.draft,current.review,[]);
  assert.throws(()=>S.plan(info,pending,0,false,local),/Different local work/);
  assert.equal(pending.saved(s).length,0);
  current.review[k]=1;
  await pending.keep(s,lx,ly,tail,current.draft,current.review,[]);
  assert.throws(()=>S.plan(info,pending,0,false,local),/Different local work/);
  assert.deepEqual((await pending.load(s,lx,ly,tail)).draft,current.draft);
  assert.equal(pending.saved(s).length,1);
  const empty=Uint8Array.from(tail,v=>Number(v>=128));
  for(const mode of ["reset","forget"]){
    await pending.keep(s,lx,ly,tail,empty,new Uint8Array(N),[{mode}]);
    assert.equal(pending.saved(s).length,0);
    assert.throws(()=>S.plan(info,pending,0,false,local),/Different local work/);
  }

  const aborted=new AbortController();
  await assert.rejects(S.restore(plan,book,{read,signal:aborted.signal,progress:i=>{
    if(i===Math.min(2,plan.steps.length))aborted.abort();
  }}),{name:"AbortError"});
  assert.equal(book.saved(s).length,0);
  if(key!=="B"){
    let calls=0;
    await assert.rejects(S.restore(plan,book,{read:async(...args)=>{
      if(++calls===3)throw Error("Interrupted read");
      return read(...args);
    }}),/Interrupted read/);
    assert.equal(book.saved(s).length,0);
    assert(reserved>0);
    let tested=false;
    for(const r of info.records){
      const [iy,ix]=r.origin_yx,{held}=await R.reference(s,a,ix,iy);
      const j=held.findIndex(Boolean);
      if(j<0)continue;
      const bad=new Uint8Array(N);bad[j]=1;
      const invalid=await R.record(s,ix,iy,probability(key,r),bad,bad);
      await assert.rejects(inspect(json(R.collection(s,[invalid]))),/validation/);
      tested=true;break;
    }
    assert(tested);
  }
  const wrong=Uint8Array.from(tail);wrong[0]^=1;
  const mismatch=S.plan(info,book,0,false,(_,i,j)=>async()=>{
    const r=info.records.find(t=>t.origin_yx[0]===j&&t.origin_yx[1]===i);
    return r===last?wrong:probability(key,r);
  });
  await assert.rejects(S.restore(mismatch,book,{read}),/prediction does not match/);
  assert.equal(book.saved(s).length,0);
  await assert.rejects(inspect(json({...set,release:set.release+"-changed"})),/Different source/);
  await assert.rejects(inspect(json({...set,records:[first,first]})),/Duplicate tile/);
  await assert.rejects(inspect(json({...set,records:[{...first,count:first.count+1}]})),/review count/);
  await assert.rejects(inspect(json({...set,records:[{...first,sha256:"0".repeat(64)}]})),/digest/);
  const damaged=Buffer.from(archive),offset=damaged.indexOf(Buffer.from(first.sha256));
  assert(offset>=0);damaged[offset]^=1;
  await assert.rejects(inspect(new Blob([damaged])),/checksum/);
  await assert.rejects(inspect(new Blob([archive.subarray(0,-4)])));
  console.log(JSON.stringify({key,tiles:info.records.length,known,positive:info.positive,
    negative:known-info.positive,unknown,reserved,differences,requests:result.requests,bytes:result.traffic}));
}
(async()=>{for(const key of ["B","G","J"])await verify(key);})()
  .catch(err=>{console.error(err);process.exitCode=1;});
