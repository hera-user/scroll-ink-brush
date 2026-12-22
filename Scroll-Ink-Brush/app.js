"use strict";
const $=id=>document.getElementById(id);
const W=1024, N=W*W, brush=InkBrush.create(W,W);
const number=n=>n.toLocaleString("en-US");
const raw=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const say=s=>{$("status").textContent=s;};
const canvas=()=>Object.assign(document.createElement("canvas"),{width:W,height:W});
const src=canvas(), dst=canvas();
let s, x0, y0, P, labels, draft, review, planes, view, traffic, serial=0;
let mode="guided",tool="guided",target=1,scale=1,left=0,topY=0,drag=null,busy=false;
let undo=[],redo=[],actions=[],pending=null,dirty=false;
let session=InkReview.session();
let held=null,activeMarks=0;
let practice=null;
const code=item=>Object.keys(catalog).find(k=>catalog[k]===item);
const release=item=>atlas[code(item)];
function marks(item){
  const result=session.saved(item).filter(v=>item!==s||v.x!==x0||v.y!==y0);
  if(item===s&&activeMarks)result.push({x:x0,y:y0,entry:{count:activeMarks}});
  return result;
}
async function remember(){
  if(practice||!dirty||!P)return;
  await session.keep(s,x0,y0,P,draft,review,actions);
  dirty=false;
}
function summarize(){
  if(!s)return;
  if(practice){
    $("summary").textContent="Practice edits are temporary.";
    $("save").disabled=true;
    $("exportHint").textContent="Exit practice to return to your reviews.";
    return;
  }
  const saved=marks(s),num=saved.reduce((n,t)=>n+t.entry.count,0);
  $("summary").textContent=number(num)+" pixels in "+saved.length+" "+(saved.length===1?"tile":"tiles")+" of this segment";
  $("save").disabled=busy||!num;
  $("exportHint").textContent=$("strategy").value==="extend"?
    "Keep the release. Add only new labels outside supervision and validation.":
    "Only your reviewed regions. Unknown everywhere else.";
}
const sizes={guided:128,trace:56,disk:88};
// Hold the actual annotation state aside. A practice stroke never touches it.
$("practice").onclick=()=>{
  if(busy||drag||!P||$("practice").hidden)return;
  hovering=null;pending=null;
  if(!practice){
    practice={draft,review,actions,undo,redo,dirty,mode,tool,target,view,scale,left,topY,
      sizes:{...sizes},depth:$("depth").value,preview:$("showPreview").checked};
    draft=Uint8Array.from(P,v=>Number(v>=128));review=new Uint8Array(N);
    actions=[];undo=[];redo=[];dirty=false;
    mode=tool="trace";target=1;view="labels";scale=1;left=topY=0;
    sizes.trace=56;$("showPreview").checked=true;
  }else{
    ({draft,review,actions,undo,redo,dirty,mode,tool,target,view,scale,left,topY}=practice);
    Object.assign(sizes,practice.sizes);
    $("depth").value=practice.depth;$("showPreview").checked=practice.preview;
    practice=null;
  }
  for(const id of ["review","forget","open","strategy","compact","resume"])$(id).disabled=!!practice;
  $("practice").textContent=practice?"Exit practice":"Try Trace";
  $("practice").setAttribute("aria-pressed",String(!!practice));
  $("walk").hidden=!practice;$("mode").textContent=practice?"Practice":"Local example";
  $("conversion").hidden=!!practice||!$("convert").textContent;
  renderSource();renderDraft();
  say(practice?"Follow the dashed line on the draft. Green shows added ink. Compare with the labels, prediction and CT.":
    "Practice edits discarded. Your original draft, history and reviews are back.");
};
const shape=()=>tool==="trace"?"guided":tool;
const tentative=new Uint8Array(N),overlay=canvas();
let hovering=null,frame=0;

function propose(x,y){
  hovering={x,y};
  if(frame)return;
  frame=requestAnimationFrame(()=>{
    frame=0;
    if(!hovering||drag||busy||mode!==tool||!$("showPreview").checked)return;
    const {x,y}=hovering;
    const size=sizes[tool];
    tentative.set(draft);
    const n=brush.stamp(P,tentative,x,y,target,shape(),size);
    draw();
    const ref=$("left").getContext("2d");
    ref.beginPath();ref.arc((x+.5-left)*scale,(y+.5-topY)*scale,11,0,Math.PI*2);
    ref.strokeStyle="#141a18";ref.lineWidth=6;ref.stroke();
    ref.strokeStyle="#ffdc69";ref.lineWidth=3;ref.stroke();
    if(!n)return;
    // Draw only the changed pixels. The committed draft and review stay untouched.
    const reach=Math.ceil(size*(shape()==="guided"?1.75:1));
    const top=Math.max(0,y-reach),lo=Math.max(0,x-reach);
    const h=Math.min(W,y+reach+1)-top,w=Math.min(W,x+reach+1)-lo;
    const c=overlay.getContext("2d"),img=c.createImageData(w,h),b=img.data;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=(top+j)*W+lo+i;
      if(tentative[k]!==draft[k]){
        const q=(j*w+i)*4;
        b[q]=245;b[q+1]=190;b[q+2]=31;b[q+3]=155;
      }
    }
    c.putImageData(img,0,0);
    const dst=$("right").getContext("2d");
    dst.drawImage(overlay,0,0,w,h,(lo-left)*scale,(top-topY)*scale,w*scale,h*scale);
  });
}

// Return supervised labels at the hovered point, using 0 unknown, 1 paper, 2 ink.
// Either ZIP still needs a writable review somewhere on this segment.
function maskAt(bit,marked,reference,protectedHere,extend){
  if(extend&&reference)return reference;
  return marked&&!protectedHere ? bit+1 : 0;
}
function probeText(byte,bit,marked,reference,protectedHere){
  const names=["Unknown","No ink","Ink"];
  const only=maskAt(bit,marked,reference,protectedHere,false);
  const full=maskAt(bit,marked,reference,protectedHere,true);
  const edit=bit===Number(byte>=128)?"":bit?" · added":" · removed";
  return [names[1+bit]+edit,protectedHere?"Validation":marked?"Marked":"Unmarked",
    names[only],names[full]+(reference?" · kept":full?" · new":"")];
}
function showPoint(x,y){
  const k=y*W+x;
  const active=x!==undefined&&!practice;
  $("point").textContent=active?"X "+(x0+x)+"  Y "+(y0+y)+"  ·  "+P[k]+"/255":"Hover over either image";
  const fields=active?probeText(P[k],draft[k],review[k],labels[k],held[k]):["—","—","—","—"];
  ["atDraft","atReview","atOverlay","atExtend"].forEach((id,j)=>$(id).textContent=fields[j]);
}

const visits=reviewTargets(ReviewLocations,reviewVisits,uncheckedEdits,gapEdits);
let unmarkedCount=0,gapCount=0;
function showVisitControls(){
  const state=visits.controls();
  $("findEdits").disabled=!!practice||!unmarkedCount;
  $("findMarks").disabled=!!practice||!activeMarks;
  $("findGaps").disabled=!!practice||!gapCount;
  $("unchecked").hidden=!!practice;
  $("unchecked").textContent=unmarkedCount?
    number(unmarkedCount)+" unmarked · "+number(gapCount)+" in gaps. Viewing leaves marks unchanged.":
    "No unmarked changes.";
  $("visitBar").hidden=!state.kind||!!practice;
  $("backView").disabled=state.back;
  $("nextView").disabled=state.forward;
  $("nextView").textContent=state.kind?state.caption:"Next view";
  const title={marks:"Marks",edits:"Edits",gaps:"Gaps"};
  $("lastView").textContent=state.kind?title[state.kind]+" · "+state.last:"";
}
function visitTile(kind,step){
  if(!P||busy||drag||pending||practice)return;
  if(kind==="marks"&&!activeMarks||kind==="edits"&&!unmarkedCount||kind==="gaps"&&!gapCount)return;
  const stop=kind?visits.start(kind,P,draft,review,labels,held):visits.move(step);
  if(!stop)return;
  const {v,index,views,total}=stop;
  hovering=null;
  const oldView=view;
  if(kind==="gaps")view="gaps";
  else if(kind&&view==="gaps")view="source";
  scale=8;left=v.x;topY=v.y;clamp();
  sync();showVisitControls();
  if(view!==oldView)renderSource();else draw();
  showPoint(v.px,v.py);
  const names={marks:"marked pixel",edits:"unmarked change",gaps:"candidate"};
  const item=names[visits.controls().kind];
  say("View "+(index+1)+" of "+views+" at 8×. "+number(v.count)+" "+item+(v.count===1?"":"s")+" here. "+
    (index===0?"This view covers ":"Views 1–"+(index+1)+" cover ")+number(v.covered)+" of "+number(total)+". "+
    "Sample at X "+(x0+v.px)+", Y "+(y0+v.py)+".");
}
$("findEdits").onclick=()=>visitTile("edits");
$("findMarks").onclick=()=>visitTile("marks");
$("findGaps").onclick=()=>visitTile("gaps");
$("nextView").onclick=()=>visitTile("",1);
$("backView").onclick=()=>visitTile("",-1);

function sync(){
  for(const name of ["source","labels","ct","gaps","guided","trace","disk","review","forget","ink","paper"]){
    const state=name===view||name===mode||(mode===tool&&name===(target?"ink":"paper"));
    $(name).classList.toggle("on",state);$(name).setAttribute("aria-pressed",String(state));
  }
  $("labels").disabled=!labels;
  $("gaps").disabled=!!practice||!labels||!held;
  $("gapLegend").hidden=view!=="gaps";
  $("ctControls").hidden=view!=="ct";
  $("radius").value=sizes[tool];$("rad").textContent=sizes[tool]+" px";
  $("rlabel").textContent=shape()==="guided"?"Base radius cap":"Radius";
  $("undo").disabled=!undo.length;$("redo").disabled=!redo.length;
  $("fit").textContent=Number(scale.toFixed(1))+"×";
  $("traffic").textContent=traffic?number(traffic)+" bytes read from open data":
    ($("practice").hidden?"Current tile reused":"Embedded example")+" · no network request";
  $("action").textContent=mode!==tool?"Drag a rectangle on the draft.":tool==="trace"?
    "Drag along a gap or stray mark. Yellow previews the first dab. Undo restores the whole stroke.":tool==="guided"?
    "Hover on the right, then click to correct. Alt + scroll adjusts the size.":"Click or drag on the right. Alt + scroll adjusts the size.";
  showPoint();
}
function raster(buffer,side,fill){
  const c=buffer.getContext("2d"),im=c.createImageData(side,side),data=im.data;
  for(let i=0;i<side*side;i++){
    fill(data,4*i,i);data[4*i+3]=255;
  }
  if(side===W)c.putImageData(im,0,0);
  else{
    const tmp=canvas();tmp.width=tmp.height=side;tmp.getContext("2d").putImageData(im,0,0);
    c.drawImage(tmp,0,0,W,W);
  }
}
function renderSource(){
  const plane=planes[$("depth").value];
  $("plane").textContent=$("depth").value;
  $("getCT").hidden=!!plane;
  if(view==="gaps"){
    const c=src.getContext("2d"),im=c.createImageData(W,W);
    paintGaps(im.data,P,draft,gapEdits(P,draft,review,labels,held));
    c.putImageData(im,0,0);
  }else if(view==="ct"&&!plane){
    const c=src.getContext("2d");c.fillStyle="#1c2626";c.fillRect(0,0,W,W);
    c.fillStyle="#f7ebd6";c.font="30px Segoe UI";c.textAlign="center";
    c.fillText("Select Load plane below to read 64 KiB",512,512);
    say("The CT plane is read from the matching public surface volume only on request.");
  }else{
    raster(src,view==="ct"?256:W,(b,k,i)=>{
      const v=view==="ct"?(plane[i]-20)*1.55:view==="labels"?(labels[i]===0?98:labels[i]===2?246:20):P[i];
      b[k]=b[k+1]=b[k+2]=v;
    });
  }
  draw();
}
function renderDraft(finish=true){
  let changed=0,marked=0,tot=0,err=0,unmarked=0,inGaps=0;
  raster(dst,W,(b,k,i)=>{
    const edited=draft[i]!==Number(P[i]>=128);
    const positive=draft[i];
    let r=positive?245:19,g=positive?242:29,bl=positive?224:28;
    if(edited){
      r=positive?74:237;g=positive?212:145;bl=positive?176:94;changed++;
      if(!review[i]){
        unmarked++;
        if(labels&&held&&!labels[i]&&!held[i])inGaps++;
      }
    }
    if(review[i]){
      marked++;
      const row=Math.floor(i/W),col=i%W;
      if(col<2||col>=W-2||row<2||row>=W-2||!review[i-2]||!review[i+2]||!review[i-W*2]||!review[i+W*2]){
        // Light and dark blue keep ink and background distinct at the outline.
        if(positive){r=145;g=215;bl=255;}else{r=22;g=78;bl=140;}
      }else{r=r*.88+9;g=g*.88+19;bl=bl*.88+30;}
    }
    if(held[i]&&((i%W+Math.floor(i/W))%18)<4){
      r=r*.50+92;g=g*.50+55;bl=bl*.50+119;
    }
    if(labels&&labels[i]){tot++;if(positive!==labels[i]-1)err++;}
    b[k]=r;b[k+1]=g;b[k+2]=bl;
  });
  if(finish){
    $("changes").textContent=number(changed)+" px changed";
    $("marked").textContent=number(marked);
    $("score").textContent=labels?number(err)+" disagreements in "+number(tot)+" labeled pixels.":"";
    if(practice){
      practice.baseline??=err;
      const delta=practice.baseline-err;
      $("feedback").textContent=delta===0?number(err)+" disagreements at baseline":
        number(Math.abs(delta))+(delta>0?" fewer":" more")+" disagreements with labels";
    }
    activeMarks=marked;unmarkedCount=unmarked;gapCount=inGaps;summarize();
    visits.reset();showVisitControls();showPoint();
    sync();
    if(view==="gaps")return renderSource();
  }
  draw();
}
function draw(){
  if(!P)return;
  for(const [id,buffer] of [["left",src],["right",dst]]){
    const c=$(id).getContext("2d");
    c.imageSmoothingEnabled=scale<2;
    c.drawImage(buffer,left,topY,W/scale,W/scale,0,0,W,W);
  }
  if(practice&&!actions.length&&!drag)drawGuide();
  const length=$("left").getBoundingClientRect().width*scale*500/(s.microns*W);
  for(const i of document.querySelectorAll(".scale i")){
    i.style.width=length+"px";i.parentElement.hidden=length>$("left").clientWidth*.55;
  }
  if(drag?.rect){
    const c=$("right").getContext("2d");c.strokeStyle="#51baff";c.lineWidth=4;
    c.strokeRect((drag.x-left)*scale,(drag.y-topY)*scale,(drag.lastX-drag.x)*scale,(drag.lastY-drag.y)*scale);
  }
}
function drawGuide(){
  const el=$("right"),c=el.getContext("2d");
  const unit=W/Math.max(200,el.clientWidth);
  const points=[[788,340],[530,555]].map(([x,y])=>[(x-left)*scale,(y-topY)*scale]);
  c.save();
  c.lineCap="round";c.beginPath();c.moveTo(...points[0]);c.lineTo(...points[1]);
  c.strokeStyle="#10251f";c.lineWidth=4*unit;c.stroke();
  c.setLineDash([5*unit,6*unit]);c.strokeStyle="#ffdd7e";c.lineWidth=2*unit;c.stroke();
  c.setLineDash([]);c.font="bold "+14*unit+"px Segoe UI, sans-serif";
  c.textBaseline="middle";c.textAlign="center";
  points.forEach(([x,y],i)=>{
    c.beginPath();c.arc(x,y,13*unit,0,2*Math.PI);
    c.strokeStyle="#10251f";c.lineWidth=2*unit;c.stroke();
    c.fillStyle="#ffdd7e";c.fill();
    c.fillStyle="#10251f";c.fillText(String(i+1),x,y+unit);
  });
  c.restore();
}
function snapshot(){
  return {draft:draft.slice(),review:review.slice(),actions:actions.slice()};
}
function restore(store,to){
  if(!store.length||busy||drag)return;
  to.push(snapshot());
  ({draft,review,actions}=store.pop());
  dirty=true;renderDraft();say("Draft and review mask restored.");
}
function commit(entry){
  undo.push(pending);if(undo.length>18)undo.shift();
  pending=null;redo=[];actions.push(entry);dirty=true;renderDraft();
}
function choose(next,label=target){
  if(drag||!P||practice&&!Object.hasOwn(sizes,next))return;
  if(Object.hasOwn(sizes,next))tool=next;
  mode=next;target=label;sync();
  if(practice){say("Compare the tools using Undo. Exit practice discards this exercise.");return;}
  say(mode!==tool?(mode==="review"?"Drag a box over checked foreground and background on the right.":"Drag a box to return its pixels to unknown."):
    tool==="trace"?(target?"Trace a missing stroke":"Trace the excess ink")+" on the right. Release, inspect both panels and review only the areas you checked.":
    (target?"Add missing ink":"Remove excess ink")+" on the right. Only reviewed pixels can enter the exported pair.");
}
function clamp(){
  left=Math.min(W-W/scale,Math.max(0,left));topY=Math.min(W-W/scale,Math.max(0,topY));
}
function zoom(next,u=.5,v=.5){
  if(!P||drag)return;
  next=Math.max(1,Math.min(8,next));
  const d=W*(1/scale-1/next);left+=u*d;topY+=v*d;scale=next;clamp();sync();draw();
}
function pos(e){
  const r=e.currentTarget.getBoundingClientRect(),u=(e.clientX-r.left)/r.width,v=(e.clientY-r.top)/r.height;
  const px=q=>Math.max(0,Math.min(W-1,Math.floor(q)));
  return {u,v,x:px(left+u*W/scale),y:px(topY+v*W/scale)};
}
function stroke(x,y){
  const n=brush.stamp(P,draft,x,y,target,shape(),sizes[tool],tool==="trace"?pending.draft:draft);
  drag.points.push([x,y]);drag.lastX=x;drag.lastY=y;
  if(n)drag.changed+=n;
}
for(const id of ["left","right"]){
  const el=$(id);
  el.onwheel=e=>{
    e.preventDefault();
    if(!P||drag||busy)return;
    const {x,y,u,v}=pos(e);
    if(e.altKey && mode===tool){
      sizes[tool]=Math.max(4,Math.min(224,sizes[tool]+(e.deltaY>0?-4:4)));sync();
      if(id==="right")propose(x,y);
    }else{hovering=null;zoom(scale*(e.deltaY>0?.8:1.25),u,v);}
  };
  el.onpointerleave=()=>{hovering=null;showPoint();if(P&&!drag)draw();};
  el.onpointerdown=e=>{
    if(!P||drag||busy||e.button!==0)return;
    hovering=null;
    const {x,y,u,v}=pos(e);
    const pan=id==="left"||e.shiftKey;
    showPoint();
    el.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x,y,u,v,pan,left,topY,lastX:x,lastY:y,rect:!pan&&mode!==tool,points:[],changed:0};
    if(!pan){
      pending=snapshot();
      if(mode===tool){stroke(x,y);renderDraft(false);}
    }
  };
  el.onpointermove=e=>{
    if(!P)return;
    const {x,y,u,v}=pos(e);
    if(!drag)showPoint(x,y);
    if(!drag&&id==="right"&&!e.shiftKey&&e.pointerType!=="touch")propose(x,y);
    if(!drag||drag.id!==e.pointerId)return;
    if(drag.pan){
      left=drag.left+(drag.u-u)*W/scale;topY=drag.topY+(drag.v-v)*W/scale;clamp();draw();
    }else if(drag.rect){drag.lastX=x;drag.lastY=y;draw();}
    else if(tool==="trace"){
      const prev=drag.changed;
      InkTrace.sample(drag.lastX,drag.lastY,x,y,sizes.trace,false,stroke);
      if(drag.changed!==prev)renderDraft(false);
    }else if(tool==="disk"){
      const a=drag.lastX,b=drag.lastY,n=Math.ceil(Math.hypot(a-x,b-y)/Math.max(1,sizes.disk*.5));
      for(let j=1;j<=n;j++)stroke(Math.round(a+(x-a)*j/n),Math.round(b+(y-b)*j/n));
      renderDraft(false);
    }
  };
  el.onpointercancel=el.onlostpointercapture=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(pending){draft=pending.draft;review=pending.review;}
    drag=null;pending=null;if(P)renderDraft();
  };
  el.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.pan&&!drag.rect&&tool==="trace"){
      const {x,y}=pos(e);
      InkTrace.sample(drag.lastX,drag.lastY,x,y,sizes.trace,true,stroke);
    }
    const d=drag;drag=null;
    const tip=pos(e);
    if(tip.u>=0&&tip.u<1&&tip.v>=0&&tip.v<1&&e.pointerType==="mouse"){
      queueMicrotask(()=>{if(!drag)showPoint(tip.x,tip.y);});
    }
    if(d.pan)return;
    if(d.rect){
      const {x,y}=pos(e);
      const a=Math.min(x,d.x),b=Math.max(x,d.x)+1,t=Math.min(y,d.y),z=Math.max(y,d.y)+1;
      if(b-a<2||z-t<2){pending=null;draw();say("Drag across a rectangle to mark it.");return;}
      const skipped=InkReview.mark(review,held,a,t,b,z,mode==="review");
      if(skipped===(b-a)*(z-t)){
        pending=null;draw();say("That rectangle is reserved for validation. No review was added.");return;
      }
      commit({mode,xyxy:[a,t,b,z],skipped});
      say(skipped?"Marked outside validation. Skipped "+number(skipped)+" protected pixels.":
        mode==="review"?"Review marked. Unmark any uncertain pixels before export.":"The marked rectangle is now unknown.");
    }else if(d.changed){
      for(let i=0;i<N;i++)if(pending.draft[i]!==draft[i])review[i]=0;
      commit({tool,target,size:sizes[tool],points:d.points});
      say(number(d.changed)+(practice?" pixels changed in practice. Use Undo or switch to CT to examine the stroke.":
        " pixels changed. Inspect the result, then mark only what you have verified."));
    }else{
      pending=null;renderDraft();say("This point already has the selected label. Try the opposite brush or a different position.");
    }
  };
}
async function start(source,x,y,prob,cost,local=false,layers={},replacement=null,signal=null){
  const reference=await InkReview.reference(source,release(source),x,y);
  if(!replacement)await remember();
  const saved=await (replacement??session).load(source,x,y,prob);
  signal?.throwIfAborted();
  if(replacement)session=replacement;
  s=source;x0=x;y0=y;P=prob;traffic=cost;planes=layers;serial++;
  ({labels,held}=reference);
  ({draft,review,actions}=saved);
  undo=[];redo=[];pending=null;drag=null;dirty=false;
  scale=1;left=topY=0;view=local?"labels":"source";mode=tool="guided";target=1;hovering=null;
  sizes.guided=128;sizes.trace=56;sizes.disk=88;$("depth").value=54;
  $("identity").textContent=s.name;$("mode").textContent=local?"Local example":"Open data";
  $("practice").hidden=!local;
  $("convert").textContent="";$("conversion").hidden=true;
  $("bounds").textContent="X "+x0+"  Y "+y0+"  ·  1024 × 1024";
  $("origin").textContent=s.map+" · "+s.width+" × "+s.height+" px. Surface "+s.surface+" · "+s.microns+" µm. "+(labels?"Reference from "+s.labels+".":"");
  $("origin").style.overflowWrap="anywhere";
  const count=held.reduce((n,v)=>n+Number(v!==0),0);
  $("blocked").hidden=!count;
  $("reserved").textContent=s.arrays.includes("validation")?
    (count===N?"Entire tile reserved for validation.":number(count)+" validation pixels protected on this tile."):
    "No validation mask published here. Check your split.";
  renderSource();renderDraft();
  say(saved.restored?"Draft and reviews restored for this tile. Undo starts here.":
    count===N?"This tile is reserved for validation. You can experiment, but it cannot contribute reviews.":
    local?"Try + Ink on the right at X 7956, Y 7508, near the missing sloping stroke. Compare with the published labels on the left. Grey is unreviewed.":"Check the prediction against CT and Labels. Use the right panel to adjust your draft.");
}
async function example(){
  const p=await InkFiles.inflate(raw(demo.p),N);
  const slabs={};
  for(const [z,buf] of Object.entries(demo.ct))slabs[z]=await InkFiles.inflate(raw(buf),65536);
  await start(catalog.B,7168,7168,p,0,true,slabs);
}
for(const id of ["source","ct","labels","gaps"])$(id).onclick=()=>{
  if(!P||busy||drag||pending||id==="gaps"&&(practice||!labels||!held))return;
  view=id;sync();
  say(id==="gaps"?"Only highlighted changes could extend the labels after review. Export settings stay unchanged.":id==="ct"?"Surface volume · level 2 · 256 × 256 samples displayed on the prediction grid.":id==="labels"?"White is labeled ink, dark is labeled background and grey is outside supervision.":"The unedited source prediction is brighter where the model favors ink.");
  renderSource();
};
for(const id of ["guided","trace","disk","review","forget"])$(id).onclick=()=>choose(id);
$("ink").onclick=()=>choose(tool,1);$("paper").onclick=()=>choose(tool,0);
$("radius").oninput=e=>{if(!drag){sizes[tool]=Number(e.target.value);if(mode!==tool)choose(tool);}sync();};
$("depth").oninput=()=>renderSource();
$("getCT").onclick=async()=>{
  if(busy)return;
  const id=serial,z=Number($("depth").value);
  $("getCT").disabled=true;
  try{
    const a=await InkFiles.layer(s,x0,y0,z);
    if(id===serial){planes[z]=a;traffic+=65536;sync();renderSource();if(z===Number($("depth").value))say("Surface layer "+z+" loaded at 4× lateral downsampling.");}
  }catch(e){if(id===serial)say("CT unavailable. "+e.message);}
  finally{$("getCT").disabled=false;}
};
$("minus").onclick=()=>zoom(scale/1.5);$("plus").onclick=()=>zoom(scale*1.5);$("fit").onclick=()=>zoom(1);
$("undo").onclick=()=>restore(undo,redo);$("redo").onclick=()=>restore(redo,undo);
$("reset").onclick=()=>{
  if(busy||drag||!P)return;
  pending=snapshot();draft=Uint8Array.from(P,a=>Number(a>=128));review.fill(0);
  commit({mode:"reset"});say("Draft reset to the prediction. Undo restores your previous work.");
};
$("strategy").onchange=summarize;
$("save").onclick=async()=>{
  if(practice||busy||drag||!marks(s).length)return;
  const mode=$("strategy").value,compact=$("compact").checked;
  $("compact").disabled=true;
  busy=true;$("save").disabled=true;$("strategy").disabled=true;say("Preparing the reviewed tiles of this segment…");
  try{
    await remember();
    const {bytes,stats}=await session.write(s,release(s),mode,compact);
    const hash=await InkFiles.digest(bytes);
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([bytes],{type:"application/zip"}));
    a.download=s.segment+"-"+mode+"-"+hash.slice(0,10)+".zip";a.click();
    $("convert").textContent='python Brush-to-Zarr/ink_pyramid.py "'+a.download+'" new-labels';
    $("conversion").hidden=false;
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    say("ZIP prepared for "+s.name+" · "+number(bytes.length)+" bytes · "+number(stats.written)+" pixels written. "+
      (mode==="extend"?number(stats.skippedKnown)+" existing labels preserved, including "+number(stats.skippedDisagreements)+" disagreements. ":"")+
      "Verify the download before closing this tab.");
  }catch(e){say("Export failed. "+e.message);}
  finally{busy=false;$("compact").disabled=false;$("strategy").disabled=false;summarize();}
};
for(const [id,item] of Object.entries(catalog))$("which").add(new Option(item.name,id));
let miniMap=null,miniKey=null,request=0;
function paintMap(){
  if(!miniMap||miniKey!==$("which").value)return;
  const a=$("mini"),ctx=a.getContext("2d"),c=catalog[miniKey];
  ctx.drawImage(miniMap,0,0,a.width,a.height);
  const x=$("tx").valueAsNumber,y=$("ty").valueAsNumber;
  if(!Number.isInteger(x)||!Number.isInteger(y)||!$("tx").checkValidity()||!$("ty").checkValidity())return;
  const w=a.width*W/c.width,h=a.height*W/c.height;
  ctx.lineWidth=4;ctx.strokeStyle="#56efba";
  for(const item of marks(c))ctx.strokeRect(w*item.x/W,h*item.y/W,w,h);
  ctx.lineWidth=10;ctx.strokeStyle="#121a17";ctx.strokeRect(w*x,h*y,w,h);
  ctx.lineWidth=5;ctx.strokeStyle="#ffe05b";ctx.strokeRect(w*x,h*y,w,h);
}
async function overview(){
  const serial=++request,key=$("which").value,c=catalog[key];
  $("locate").disabled=true;$("miniHint").textContent="Reading the published overview…";
  try{
    const bytes=await InkFiles.overview(c,key==="B"?raw(demo.overview):null);
    const bitmap=await createImageBitmap(new Blob([bytes],{type:"image/jpeg"}),{
      resizeWidth:Math.round(c.width*1024/Math.max(c.width,c.height)),
      resizeHeight:Math.round(c.height*1024/Math.max(c.width,c.height)),resizeQuality:"high"});
    if(serial!==request){bitmap.close();return;}
    miniMap?.close();miniMap=bitmap;miniKey=key;
    const a=$("mini");a.width=bitmap.width;a.height=bitmap.height;
    a.hidden=false;$("locate").hidden=true;
    $("miniHint").textContent=(key==="B"?"Offline example":number(bytes.length)+" bytes read")+" · Click the overview to select a tile.";
    paintMap();
  }catch(e){if(serial===request)$("miniHint").textContent="Overview unavailable. Use column and row. "+e.message;}
  finally{if(serial===request)$("locate").disabled=false;}
}
$("locate").onclick=overview;
$("tx").oninput=$("ty").oninput=paintMap;
$("mini").onclick=e=>{
  if(busy)return;
  const r=$("mini").getBoundingClientRect(),c=catalog[miniKey];
  $("tx").value=Math.min(+$("tx").max,Math.floor((e.clientX-r.left)/r.width*c.width/W));
  $("ty").value=Math.min(+$("ty").max,Math.floor((e.clientY-r.top)/r.height*c.height/W));
  paintMap();
};
function bounds(){
  const c=catalog[$("which").value];
  const list=$("revisit");list.replaceChildren(new Option("Jump to a reviewed tile…",""));
  for(const item of marks(c))list.add(new Option("Column "+item.x/W+" · Row "+item.y/W+" · "+number(item.entry.count)+" px",item.x+","+item.y));
  list.hidden=list.options.length===1;
  request++;$("locate").disabled=false;
  $("mini").hidden=true;$("locate").hidden=false;$("miniHint").textContent="";
  $("locate").textContent="Load overview · "+number(c.overviewBytes)+" bytes";
  $("tx").max=Math.floor(c.width/W)-1;$("ty").max=Math.floor(c.height/W)-1;
  $("tx").value=c.defaultX/W;$("ty").value=c.defaultY/W;
  $("available").textContent="Valid columns 0–"+$("tx").max+" and rows 0–"+$("ty").max+". The map is "+c.width+" × "+c.height+" pixels.";
  if(miniKey===$("which").value){
    $("mini").hidden=false;$("locate").hidden=true;paintMap();
    $("miniHint").textContent="Click the overview to select a tile.";
  }else if(c===catalog.B)overview();
}
$("which").onchange=bounds;
$("revisit").onchange=()=>{
  if(!$("revisit").value)return;
  const [x,y]=$("revisit").value.split(",").map(Number);
  $("tx").value=x/W;$("ty").value=y/W;paintMap();$("revisit").value="";
};
$("open").onclick=()=>{
  if(practice||busy||drag||!P)return;
  for(const opt of $("which").options){
    const c=catalog[opt.value],n=marks(c).length;
    opt.textContent=c.name+(n?" · "+n+" reviewed":"");
  }
  $("which").value=code(s);bounds();
  $("tx").value=x0/W;$("ty").value=y0/W;paintMap();
  $("loaderror").textContent="";$("chooser").showModal();
};
$("cancel").onclick=()=>$("chooser").close();
$("help").onclick=()=>$("info").showModal();$("closeHelp").onclick=()=>$("info").close();
for(const id of ["fetch","example"])$(id).onclick=async()=>{
  if(practice||busy)return;
  busy=true;
  for(const a of $("chooser").querySelectorAll("button,input,select"))a.disabled=true;
  $("loaderror").textContent="Loading…";
  try{
    if(id==="example")await example();
    else{
      const c=catalog[$("which").value],x=$("tx").valueAsNumber*W,y=$("ty").valueAsNumber*W;
      if(!Number.isFinite(x+y)||!$("tx").checkValidity()||!$("ty").checkValidity())throw Error("Enter valid integer indices.");
      const {p,traffic:t}=await InkFiles.tile(c,x,y);await start(c,x,y,p,t);
    }
    $("chooser").close();
  }catch(e){$("loaderror").textContent=e.message+" Try the local example.";}
  finally{busy=false;summarize();for(const a of $("chooser").querySelectorAll("button,input,select"))a.disabled=false;}
};
$("chooser").oncancel=e=>{if(busy)e.preventDefault();};
window.onresize=draw;
window.addEventListener("keydown",e=>{
  if(!P||busy||drag||document.querySelector("dialog[open]"))return;
  if(e.key==="Escape")choose(tool);
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();$(e.shiftKey?"redo":"undo").click();}
});
example().catch(e=>say("Could not decode the example. Use a current Chrome build. "+e.message));
