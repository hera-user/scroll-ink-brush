// Shared by the offline page and the replay. The reference is used only for scoring.
"use strict";
const FirstClick = (() => {
  const W=1024, N=W*W;
  const tools={guided:["guided",128],adaptive:["adaptive",128],round:["disk",88]};
  function tile(p,ref) {
    if (p.length!==N || ref.length!==N) throw Error("Expected a 1024 × 1024 tile");
    const base=new Uint8Array(N);
    let before=0, scored=0;
    for(let i=0;i<N;i++){
      base[i]=Number(p[i]>=128);
      if(ref[i]>2) throw Error("Unknown label class");
      if(ref[i]){scored++; before+=Number(ref[i]-1!==base[i]);}
    }
    return {p,ref,base,before,scored};
  }
  // Each preview starts from the original prediction, even after a previous click.
  function take(engine,input,point,method) {
    const [tool,size]=tools[method];
    const {base,p,ref,before}=input, mask=base.slice();
    const changed=point ? engine.stamp(p,mask,...point,tool,size) : 0;
    let fixed=0, introduced=0, unknown=0;
    for(let i=0;i<N;i++)if(mask[i]!==base[i]){
      if(!ref[i])unknown++;
      else if(mask[i]===ref[i]-1)fixed++;
      else introduced++;
    }
    if(changed!==fixed+introduced+unknown)throw Error("Inconsistent change count");
    const net=fixed-introduced;
    return {mask,stats:{fixed,introduced,unknown,changed,net,left:before-net}};
  }
  function viewport([x,y],side=512) {
    const clamp=v=>Math.max(0,Math.min(W-side,v-Math.floor(side/2)));
    return [clamp(x),clamp(y),side];
  }
  return {W,N,tools,tile,take,viewport};
})();
if(typeof module!=="undefined")module.exports=FirstClick;
