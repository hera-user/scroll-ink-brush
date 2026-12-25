// Same raster in the page and the README. RGB values, in row-major order.
// Off-white and dark are agreement. Teal is missing ink. Coral is extra ink.
"use strict";
const ClickPlot=(()=>{
  const ink=[248,241,216], paper=[29,41,50], missing=[50,209,182], extra=[255,115,99];
  const outside=[58,70,81], dimInk=[139,148,150], hatch=[81,93,101];
  function colors(ref,bit,layer,x,y) {
    if(layer==="labels")return !ref?outside:ref===2?ink:paper;
    if(layer==="draft")return bit?ink:paper;
    if(!ref)return ((x+y)%12<2)?hatch:bit?dimInk:outside;
    if(ref===2)return bit?ink:missing;
    return bit?extra:paper;
  }
  function raster(input,mask,[left,top,side],layer="errors"){
    const {ref}=input;
    if(left<0||top<0||left+side>1024||top+side>1024)throw Error("View outside tile");
    const pixels=new Uint8ClampedArray(side*side*4);
    let i=0;
    for(let y=top;y<top+side;y++)for(let x=left,k=y*1024+x;x<left+side;x++,k++){
      const c=colors(ref[k],mask[k],layer,x,y);
      pixels[i++]=c[0];pixels[i++]=c[1];pixels[i++]=c[2];pixels[i++]=255;
    }
    return pixels;
  }
  return {raster};
})();
if(typeof module!=="undefined")module.exports=ClickPlot;
