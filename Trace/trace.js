// Sample in native pixels. The callback receives each integer dab once per
// movement. Pointer-up includes the endpoint even after a short motion.
const InkTrace = (() => {
  function sample(a,b,x,y,size,end,emit){
    const step=Math.min(16,Math.max(1,size/3));
    const tolerance=Math.min(1.5,step*.1);
    let d=Math.hypot(x-a,y-b);
    if(!Number.isFinite(d)||!Number.isFinite(step)||d>2048)throw Error("Invalid trace");
    // Keep rounded 16 px samples intact. Interpolate across a missed move.
    while(d>step+tolerance){
      a=Math.round(a+step*(x-a)/d);
      b=Math.round(b+step*(y-b)/d);
      emit(a,b);
      d=Math.hypot(x-a,y-b);
    }
    if(d>0&&(end||d>=step-tolerance))emit(x,y);
  }
  return {sample};
})();
if(typeof module!=="undefined")module.exports=InkTrace;
