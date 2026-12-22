/* Cover a binary mask with 128 px views. No review or export side effects. */
const ReviewLocations=(()=>{
  'use strict';
  const W=1024,S=128,N=W*W,L=W-S;
  const center=(lo,hi)=>Math.max(0,Math.min(L,Math.floor((lo+hi+1-S)/2)));

  // Cover the marked columns in a horizontal band from left to right.
  // Recentering keeps both extremes inside the view, including at tile edges.
  function collect(mask){
    const low=new Int16Array(W),high=new Int16Array(W),cells=new Uint8Array(64);
    const bands=[],fixed=[];
    let stop=0,total=0;
    low.fill(W);high.fill(-1);
    for(let y=0;y<W;y++){
      for(let x=0,i=y*W;x<W;x++,i++)if(mask[i]){
        if(!stop)stop=Math.min(y+S,W);
        if(low[x]===W)low[x]=y;
        high[x]=y;
        cells[(y>>7)*8+(x>>7)]=1;total++;
      }
      if(stop!==y+1)continue;
      for(let x=0;x<W;){
        if(high[x]<0){x++;continue;}
        const end=Math.min(x+S,W);
        let top=W,bottom=-1,right=x;
        for(let i=x;i<end;i++)if(high[i]>=0){
          top=Math.min(top,low[i]);bottom=Math.max(bottom,high[i]);right=i;
        }
        bands.push({x:center(x,right),y:center(top,bottom)});
        x=end;
      }
      stop=0;low.fill(W);high.fill(-1);
    }
    for(let j=0;j<64;j++)if(cells[j])fixed.push({x:(j%8)*S,y:(j>>3)*S});
    return {total,bands,fixed};
  }

  function count(mask,x,y){
    let n=0;
    for(let j=y;j<y+S;j++)for(let i=j*W+x,end=i+S;i<end;i++)if(mask[i])n++;
    return n;
  }

  // Keep the pixels unique to this view. Among up to nine legal positions
  // minimize overlapping marks, then displacement. Drop a redundant view.
  function adjust(mask,views,hits){
    const out=[];
    for(const {x,y} of views){
      let left=W,right=-1,top=W,bottom=-1,n=0;
      for(let j=y;j<y+S;j++)for(let i=x;i<x+S;i++){
        const k=j*W+i;
        if(!mask[k])continue;
        if(--hits[k]!==0)continue;
        left=Math.min(left,i);right=Math.max(right,i);
        top=Math.min(top,j);bottom=Math.max(bottom,j);n++;
      }
      if(!n)continue;
      let bx=x,by=y,best=count(mask,x,y),distance=0;
      if(best>n){
        const cols=new Set([x,Math.max(0,right+1-S),Math.min(L,left)]);
        const rows=new Set([y,Math.max(0,bottom+1-S),Math.min(L,top)]);
        for(const v of rows)for(const u of cols){
          const a=count(mask,u,v),d=(u-x)**2+(v-y)**2;
          if(a<best||a===best&&(d<distance||d===distance&&(v<by||v===by&&u<bx))){
            bx=u;by=v;best=a;distance=d;
          }
        }
      }
      out.push({x:bx,y:by});
      for(let j=by;j<by+S;j++)for(let i=j*W+bx,end=i+S;i<end;i++)if(mask[i])hits[i]++;
    }
    return out;
  }

  function describe(mask,positions,total,hits,kind){
    hits.fill(0);
    let covered=0,repeated=0;
    const windows=[];
    for(const {x,y} of positions){
      let size=0,gain=0,px,py,distance=Infinity;
      for(let j=y;j<y+S;j++)for(let i=x;i<x+S;i++){
        const k=j*W+i;
        if(!mask[k])continue;
        size++;
        if(hits[k])continue;
        const d=(2*(i-x)+1-S)**2+(2*(j-y)+1-S)**2;
        if(d<distance){px=i;py=j;distance=d;}
        gain++;
      }
      if(!gain)continue;
      for(let j=y;j<y+S;j++)for(let i=j*W+x,end=i+S;i<end;i++)if(mask[i])hits[i]++;
      covered+=gain;repeated+=size-gain;
      windows.push({x,y,px,py,count:size,gain,covered});
    }
    if(covered!==total)throw Error("Incomplete review coverage");
    return {kind,total,repeated,windows};
  }
  // Planning is synchronous. Reuse one scratch tile between requests.
  // Clear it before returning, and never return a view into that storage.
  let scratch;
  function plan(mask){
    if(!(mask instanceof Uint8Array)||mask.length!==N)throw Error("Expected one review tile");
    const {bands,fixed,total}=collect(mask);
    if(total===0)return {kind:'empty',total:0,repeated:0,windows:[]};
    const hits=scratch??=new Uint8Array(N);
    let best=describe(mask,bands,total,hits,'rows');
    if(best.repeated){
      const positions=adjust(mask,best.windows,hits);
      best=describe(mask,positions,total,hits,'shift');
    }
    if(best.windows.length>fixed.length||best.windows.length===fixed.length&&best.repeated){
      best=describe(mask,fixed,total,hits,'grid');
    }
    hits.fill(0);
    return best;
  }
  return {plan};
})();

// A new review, undo, restore or change of tile invalidates the visit order.
// Only compute a route on an explicit request. Panning keeps the last stop.
function reviewVisits(planner){
  let route=null,index=-1;
  function reset(){route=null;index=-1;}
  function controls(enabled){
    const last=route&&index===route.windows.length-1;
    return {back:!enabled||index<=0,forward:!enabled,
      caption:index<0?"Find marks":last?(index===0?"Show again":"First view"):"Next view",
      last:index<0?"":"Last stop "+(index+1)+" of "+route.windows.length+" on this tile"};
  }
  function jump(mask,step){
    if(step!==1&&step!==-1)throw Error("Choose next or previous");
    if(index<=0&&step<0)return null;
    route??=planner.plan(mask);
    if(!route.windows.length)return null;
    index=(index+step)%route.windows.length;
    const v=route.windows[index];
    return {v,index,views:route.windows.length,total:route.total};
  }
  return {controls,jump,reset};
}

// Use the current tile only. Neither a visit nor its target is a review mark.
function uncheckedEdits(score,draft,review) {
  const n=1024*1024;
  if(score.length!==n||draft.length!==n||review.length!==n) throw Error('Expected one tile');
  const mask=new Uint8Array(n);
  for(let k=0;k<n;k++)mask[k]=!review[k] && draft[k]!==Number(score[k]>=128) ? 1 : 0;
  return mask;
}

// reviewVisits caches a route on the first request. Drop it on every new target.
// Exact candidate mask for an *unmarked* change in a gap in the published labels.
// Zero label = no existing supervision. Keep validation separate. No review is made.
function gapEdits(scores, draft, review, labels, held) {
  const n = 1024 * 1024;
  for (const a of [scores, draft, review, labels, held]) {
    if (!(a instanceof Uint8Array) || a.length !== n) throw Error("Missing tile or reference");
  }
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; ++i) {
    mask[i] = !review[i] && !held[i] && !labels[i] &&
      draft[i] !== Number(scores[i] >= 128) ? 1 : 0;
  }
  return mask;
}

// The dim background retains the original prediction. Only candidates get color.
function paintGaps(pixels, scores, draft, candidates) {
  for (let i = 0, j = 0; i < scores.length; ++i, j += 4) {
    if (candidates[i]) {
      pixels[j] = draft[i] ? 74 : 255;
      pixels[j + 1] = draft[i] ? 224 : 161;
      pixels[j + 2] = draft[i] ? 181 : 90;
    } else {
      const gray = 24 + (scores[i] >> 2);
      pixels[j] = pixels[j + 1] = pixels[j + 2] = gray;
    }
    pixels[j + 3] = 255;
  }
}

// Switching lists forgets the prior geometry. Editing resets the current list.
function reviewTargets(planner, visitList, makeMask, gaps) {
  const visits = visitList(planner);
  let kind = "";
  function reset() { visits.reset(); kind = ""; }
  function controls() { return {...visits.controls(!!kind), kind}; }
  function start(which, score, draft, marks, labels, held) {
    reset();
    let mask;
    switch (which) {
      case "marks": mask = marks; break;
      case "edits": mask = makeMask(score, draft, marks); break;
      case "gaps": mask = gaps(score, draft, marks, labels, held); break;
      default: throw Error("Unknown target");
    }
    const stop = visits.jump(mask, 1);
    if (stop) kind = which;
    else reset();
    return stop;
  }
  function move(step) { return kind ? visits.jump(null, step) : null; }
  return {reset, controls, start, move};
}

if (typeof module !== "undefined") {
  module.exports = {ReviewLocations, reviewVisits, uncheckedEdits, gapEdits, paintGaps, reviewTargets};
}
