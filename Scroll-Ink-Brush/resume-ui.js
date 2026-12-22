// The modal blocks painting. Stage both the live draft and the import in
// another session. Cancel, network failures and conflicts abandon that copy.
(()=>{
  "use strict";
  const box=$("resumeBox"),file=$("resumeFile"),tile=$("resumeTile");
  const one=$("resumeOne"),apply=$("resumeApply"),status=$("resumeStatus");
  const fast=$("resumeFast");
  let active=null,info=null,branch=null,plan=null;
  const embedded=(c,x,y)=>c===catalog.B&&x===7168&&y===7168;
  function local(c,x,y){
    if(c===s&&x===x0&&y===y0)return async()=>P;
    if(embedded(c,x,y))return ()=>InkFiles.inflate(raw(demo.p),N);
    return null;
  }
  function message(text,failed=false){
    status.classList.toggle("warn",failed);
    status.textContent=text;
  }
  function finish(){
    active?.abort();active=null;branch=null;info=null;plan=null;
    file.value="";tile.replaceChildren();
    box.close();busy=false;summarize();
  }
  function lock(locked){
    for(const el of [file,tile,one])el.disabled=locked;
    fast.disabled=locked||one.checked;
  }
  function describe(){
    message("");plan=null;apply.disabled=true;
    apply.textContent="Restore reviews";
    $("resumeCost").textContent="";
    const tiles=info.records.length;
    $("resumeCounts").textContent=number(info.total)+" reviewed pixels in "+tiles+(tiles===1?" tile":" tiles");
    try{
      fast.disabled=one.checked;
      $("resumeIndex").hidden=one.checked||tiles===1;
      plan=InkResume.plan(info,branch,Number(tile.value),one.checked,local,fast.checked);
      const count=plan.steps.length;
      $("resumeCounts").textContent=number(plan.positive)+" ink · "+number(plan.total-plan.positive)+
        " background · "+(tiles===1?"1 tile":count+" of "+tiles+" tiles");
      apply.textContent=count===1?"Restore this tile":"Restore "+count+" tiles";
      const read=plan.remote?"Reads "+plan.remote+" prediction "+(plan.remote===1?"tile":"tiles")+
        " from the public data bucket, up to "+(Math.ceil(plan.upperBytes*100/1048576)/100).toFixed(2)+" MiB. ":
        plan.deferred?"Reads the 16 KiB map header. ":"Available locally. No download. ";
      $("resumeCost").textContent=read+(one.checked?"Other tiles stay in the source file. ":"")+
        (plan.deferred?"Keeps "+plan.deferred+" unopened "+(plan.deferred===1?"tile":"tiles")+" using verified prediction hashes. ":"")+
        (plan.kept?plan.kept+" identical "+(plan.kept===1?"review stays":"reviews stay")+" in place. ":"")+
        "No file is uploaded.";
      apply.disabled=false;
    }catch(err){message(err.message,true);}
  }
  $("resume").onclick=()=>{
    if(busy||practice||drag||!P)return;
    hovering=null;draw();busy=true;lock(false);one.checked=false;
    apply.disabled=true;apply.textContent="Restore reviews";
    $("resumePreview").hidden=true;
    message("");box.showModal();
  };
  $("resumeCancel").onclick=finish;
  box.oncancel=e=>{e.preventDefault();finish();};
  tile.onchange=one.onchange=fast.onchange=describe;
  file.onchange=async()=>{
    active?.abort();
    const task=active=new AbortController(),signal=task.signal;
    apply.disabled=true;$("resumePreview").hidden=true;
    info=null;branch=null;plan=null;message("");
    const data=file.files[0];
    if(!data)return;
    message("Checking locations, reviews and the validation mask locally…");
    try{
      const next=session.fork();
      if(dirty)await next.keep(s,x0,y0,P,draft,review,actions);
      const checked=await InkResume.inspect(data,catalog,atlas,signal);
      signal.throwIfAborted();
      branch=next;info=checked;
      $("resumeSource").textContent=info.source.name+" · "+info.kind;
      tile.replaceChildren();
      for(const [i,r] of info.records.entries())
        tile.add(new Option(InkResume.location(r)+" · "+number(r.count)+" reviewed",String(i)));
      fast.checked=true;one.checked=false;$("resumeScope").hidden=info.records.length===1;
      $("resumePreview").hidden=false;describe();
    }catch(err){
      if(!signal.aborted)message(err.message+" Nothing changed.",true);
    }
  };
  apply.onclick=async()=>{
    if(!plan||!branch||!active||apply.disabled)return;
    const signal=active.signal,selection=plan;
    const c=selection.input.source;
    lock(true);apply.disabled=true;
    message("Verifying predictions and saved reviews…");
    try{
      const result=await InkResume.restore(selection,branch,{signal,
        progress:(i,n)=>message("Checking tile "+i+" of "+n+"…")});
      const {x,y,p}=result.open,example=embedded(c,x,y),layers={};
      if(example)for(const [z,b] of Object.entries(demo.ct))
        layers[z]=await InkFiles.inflate(raw(b),65536);
      signal.throwIfAborted();
      await start(c,x,y,p,result.traffic,example,layers,result.book,signal);
      finish();
      say("Restored "+number(selection.total)+" checked pixels across "+selection.steps.length+
        (selection.steps.length===1?" tile. ":" tiles. ")+
        (selection.steps.length>1?"Use Choose tile to revisit another review. ":"")+
        "Check both ink and background before exporting.");
    }catch(err){
      if(signal.aborted)return;
      lock(false);apply.disabled=false;
      message(err.message+" Nothing changed. Retry or cancel.",true);
    }
  };
})();
