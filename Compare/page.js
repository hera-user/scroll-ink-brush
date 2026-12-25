"use strict";
(()=>{
  const $=id=>document.getElementById(id);
  const C=FirstClick, N=C.N, brush=InkBrush.create(C.W,C.W);
  const pretty=n=>n.toLocaleString("en-US"), keys=["before","round","adaptive","guided"];
  const labels={before:"Before",round:"Round",adaptive:"Adaptive",guided:"Guided"};
  const captions={before:"Prediction",round:"88 px",adaptive:"Variable disk",guided:"Connected"};
  const state={index:0,aim:"centered",layer:"errors",zoom:"512",reference:false};
  let input, sample, point, rect, count, generation=0;
  const panels={};
  function node(tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!==undefined)el.textContent=text;
    return el;
  }
  function fail(err){
    $("loading").hidden=true;
    $("stage").hidden=true;
    $("failure").textContent="Could not verify this example. Reopen a fresh copy in a current version of Chrome. "+err.message;
  }
  function setPressed(id,key){
    for(const button of $(id).querySelectorAll("button"))
      button.setAttribute("aria-pressed",String(button.dataset.key===key));
  }
  function buildPanel(id){
    const card=node("article"), head=node("div","row"), title=node("h2","",labels[id]), cap=node("span","meta",captions[id]);
    head.append(title,cap);
    const box=node("div","panel"), canvas=node("canvas"), dot=node("span","pin");
    canvas.tabIndex=0;
    dot.setAttribute("aria-hidden","true");
    box.append(canvas,dot);
    const stat=node("div","stat"), big=node("strong"), small=node("span");
    stat.append(big,small);
    card.append(head,box,stat);
    $("panels").append(card);
    panels[id]={canvas,dot,big,small,title,cap};
    canvas.addEventListener("click",e=>{
      const b=canvas.getBoundingClientRect(),[x,y,side]=rect;
      const local=(u,d)=>Math.max(0,Math.min(side-1,Math.floor(u*side/d)));
      custom(x+local(e.clientX-b.left,b.width),y+local(e.clientY-b.top,b.height));
    });
    canvas.addEventListener("keydown",e=>{
      const shift=e.shiftKey?8:1;
      const a={ArrowLeft:[-shift,0],ArrowRight:[shift,0],ArrowUp:[0,-shift],ArrowDown:[0,shift]}[e.key];
      if(!a)return;
      e.preventDefault();
      custom(Math.min(1023,Math.max(0,point[0]+a[0])),Math.min(1023,Math.max(0,point[1]+a[1])));
    });
  }
  function custom(x,y){
    if(!input)return;
    point=[x,y,1-input.base[y*C.W+x]];
    state.aim="";
    update();
  }
  function legend(){
    const entries=state.layer==="errors"?
      [["coral","Extra ink"],["mint","Missed ink"],["gray","Unscored"]]:
      [["white","Ink"],["dark","Paper"]];
    if(state.reference&&state.layer==="draft")entries.push(["gray","Unlabeled in reference"]);
    entries.push(["ring","Click"]);
    const area=$("key");area.replaceChildren();
    for(const [color,word] of entries){
      const s=node("span","key");
      s.append(node("i",color),document.createTextNode(word));
      area.append(s);
    }
  }
  function paint(){
    const [x,y,side]=rect;
    for(const id of keys){
      const {canvas,dot,title,cap}=panels[id];
      const reference=id==="before"&&state.reference;
      const mask=id==="before"?input.base:count[id].mask;
      const rgba=ClickPlot.raster(input,mask,rect,reference?"labels":state.layer);
      canvas.width=canvas.height=side;
      canvas.getContext("2d").putImageData(new ImageData(rgba,side,side),0,0);
      title.textContent=reference?"Labels":labels[id];
      cap.textContent=reference?"Published":captions[id];
      canvas.setAttribute("aria-label",title.textContent+" for "+sample.label+". Arrow keys move the click.");
      dot.style.left=100*(point[0]+.5-x)/side+"%";
      dot.style.top=100*(point[1]+.5-y)/side+"%";
    }
    $("reference").setAttribute("aria-pressed",String(state.reference));
    $("reference").textContent=state.reference?"Show starting draft":"Show published labels";
    panels.before.small.textContent=state.reference?"initial differences":"differences at start";
    for(const group of ["aim","zoom","layer"])setPressed(group,state[group]);
    legend();
  }
  function update(){
    count={};
    rect=C.viewport(point,Number(state.zoom));
    const [x,y,t]=point, preset=state.aim&&sample.pair.find(r=>r.aim===state.aim);
    $("counts").replaceChildren();
    panels.before.big.textContent=pretty(input.before);
    for(const id of keys.slice(1)){
      const {mask,stats}=C.take(brush,input,point,id);
      count[id]={mask,stats};
      if(preset&&Object.keys(stats).some(k=>stats[k]!==preset[id][k]))
        throw Error("Unexpected counts in "+id);
      const {big,small}=panels[id],n=stats.net;
      big.textContent=pretty(Math.abs(n))+(n<0?" more":n>0?" fewer":" net");
      big.className=n>0?"good":n<0?"bad":"";
      small.textContent=pretty(stats.left)+" remaining";
      const line=node("tr");
      line.append(node("th","",labels[id]));
      for(const k of ["fixed","introduced","unknown","net","left"])
        line.append(node("td","",pretty(stats[k])));
      $("counts").append(line);
    }
    const unknown=!input.ref[y*C.W+x];
    const sign=t?"Add ink":"Erase ink";
    $("where").textContent=sample.label+"  ·  X "+pretty(x+sample.left)+", Y "+pretty(y+sample.top);
    const prefix=state.aim?(state.aim==="centered"?"Centered":"Off-center"):"Your click";
    const changed=Math.max(...Object.values(count).map(a=>a.stats.unknown));
    const net=count.guided.stats.net-count.round.stats.net;
    const desc=net===0?"Guided and Round have the same total.":
      (net>0?"Guided":"Round")+" leaves "+pretty(Math.abs(net))+" fewer disagreements than "+(net>0?"Round":"Guided")+".";
    $("summary").textContent=prefix+" · "+sign+". "+desc;
    const label=unknown?"The click falls outside the published labels. ":
      input.ref[y*C.W+x]!==t+1?"The click changes a pixel that already agreed with its label. ":"";
    const test=sample.why==="Stress test"&&state.aim==="displaced"?"This is Round’s largest off-center win over Guided on the original 58 tiles. ":"";
    const leak=changed?keys.slice(1).map(k=>labels[k]+" "+pretty(count[k].stats.unknown)).join(", ")+".":"";
    $("note").textContent=test+label+(changed?"Unscored changes for each brush — "+leak+" ":"")+
      "Counts cover the whole tile. Unlabeled pixels do not affect the score.";
    paint();
  }
  function preset(aim){
    if(!input)return;
    state.aim=aim;
    point=sample.pair.find(r=>r.aim===aim).point.slice();
    update();
  }
  async function inflate(row){
    const z=Uint8Array.from(atob(row.data),c=>c.charCodeAt(0));
    const stream=new Blob([z]).stream().pipeThrough(new DecompressionStream("deflate"));
    const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
    if(bytes.length!==N*2)throw Error("Incomplete tile");
    const sum=await crypto.subtle.digest("SHA-256",bytes);
    const h=Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,"0")).join("");
    if(h!==row.raw)throw Error("Example bytes changed");
    return C.tile(bytes.subarray(0,N),bytes.subarray(N));
  }
  async function load(i){
    const turn=++generation;
    try{
      const row=examples[i];
      setPressed("samples",String(i));
      input=null;
      $("stage").hidden=true;
      $("loading").hidden=false;
      $("failure").textContent="";
      $("counts").replaceChildren();
      const tile=await inflate(row);
      if(turn!==generation)return;
      if(tile.before!==row.before||tile.scored!==row.scored)throw Error("Starting disagreement changed");
      sample=row;input=tile;state.index=i;
      state.reference=false;
      state.zoom="512";
      state.layer="errors";
      $("source").textContent=row.label+" · "+row.name+" · "+row.why+". Model prediction from April 17, 2026. Labels and supervision from September 18, 2026. Native coordinates with a zero-based origin.";
      preset(row.aim);
      $("loading").hidden=true;$("stage").hidden=false;
    }catch(err){if(turn===generation)fail(err);}
  }
  for(const id of keys)buildPanel(id);
  examples.forEach((row,i)=>{
    const b=node("button","",row.why==="Stress test"?"Stress test":row.label.split(" · ")[0]);
    b.dataset.key=String(i);
    b.addEventListener("click",()=>load(i));
    $("samples").append(b);
  });
  for(const group of ["aim","zoom","layer"]){
    for(const b of $(group).querySelectorAll("button")){
      b.onclick=()=>{
        if(!input)return;
        const key=b.dataset.key;
        if(group==="aim"){preset(key);return;}
        state[group]=key;
        if(group==="zoom")rect=C.viewport(point,Number(key));
        paint();
      };
    }
  }
  $("reference").onclick=()=>{state.reference=!state.reference;paint();};
  $("reset").onclick=()=>load(state.index);
  load(0);
})();
