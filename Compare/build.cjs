// Rebuild the interactive document and the side-by-side plot from verified arrays.
"use strict";
const fs=require("node:fs"),path=require("node:path"),z=require("node:zlib");
const assert=require("node:assert/strict");
const {compare,csv,openTile,catalog,sha,engine}=require("./compare.cjs");
const C=require("./first.js"), plot=require("./plot.js");
const {crc32}=z;
function u32(x){const b=Buffer.alloc(4);b.writeUInt32BE(x);return b;}
function chunk(id,bytes){
  const payload=Buffer.concat([Buffer.from(id),bytes]);
  return Buffer.concat([u32(bytes.length),payload,u32(crc32(payload))]);
}
function png(rgba,width){
  const stride=4*width;
  assert.equal(rgba.length,stride*width);
  const scanlines=Buffer.alloc(width*(stride+1));
  for(let i=0;i<width;i++)scanlines.set(rgba.subarray(i*stride,i*stride+stride),i*(stride+1)+1);
  const info=Buffer.concat([u32(width),u32(width),Buffer.from([8,6,0,0,0])]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",info),
    chunk("IDAT",z.deflateSync(scanlines,{level:9})),chunk("IEND",Buffer.alloc(0))]);
}
const read=n=>fs.readFileSync(path.join(__dirname,n),"utf8").replace(/\r\n/g,"\n");
const pretty=x=>x.toLocaleString("en-US");
const index=["before","round","adaptive","guided"];
const space=(n,x)=>String(n).padStart(x,"0");
function graphic(samples) {
  const common=[
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1216" height="1260" viewBox="0 0 1216 1260" role="img" aria-labelledby="title desc">',
    '<title id="title">One simulated click on each of four Herculaneum scrolls</title>',
    '<desc id="desc">Each row uses the same crop, starting prediction and click for three methods. Coral shows surplus ink and green marks missed ink relative to existing labels. Captions count disagreements removed minus new disagreements. Round leads on PHerc. 1667. Guided leads on the other three.</desc>',
    '<rect width="1216" height="1260" fill="#f7f5ee"/><g font-family="system-ui,Segoe UI,Arial,sans-serif" fill="#182f36">',
    '<text x="32" y="50" font-size="32" font-weight="700">One click on four scrolls</text>',
    '<text x="32" y="84" font-size="19">Each brush gets the same click. Counts show the net drop in disagreement with published labels.</text>'
  ];
  const swatch=(x,c,l)=>'<rect x="'+x+'" y="110" width="20" height="20" rx="4" fill="'+c+'"/><text x="'+(x+29)+'" y="126" font-size="18">'+l+'</text>';
  common.push(swatch(32,"#ff7363","Extra ink"),swatch(202,"#32d1b6","Missed ink"),swatch(395,"#61717c","Unscored"),
    '<circle cx="588" cy="120" r="8" fill="none" stroke="#a26a10" stroke-width="3"/><text x="607" y="126" font-size="18">Click position</text>');
  ["Before","Round","Adaptive","Guided"].forEach((s,i)=>common.push('<text x="'+(316+i*248)+'" y="173" font-size="22" font-weight="700" text-anchor="middle">'+s+'</text>'));
  for(const [r,s]of samples.entries()){
    const y=190+r*252;
    const [x0,y0,side]=C.viewport(s.point);
    const num=s.label.split(" · ")[0].replace("PHerc. ","");
    const cx=(s.point[0]-x0+.5)*212/side,cy=(s.point[1]-y0+.5)*212/side;
    common.push('<text x="32" y="'+(y+74)+'" font-size="17" font-weight="600" fill="#52616a">PHerc.</text>',
      '<text x="32" y="'+(y+111)+'" font-size="36" font-weight="700">'+num+'</text>',
      '<text x="32" y="'+(y+149)+'" font-size="18">'+(s.point[2]?"Add ink":"Erase ink")+'</text>');
    for(const [j,method]of index.entries()){
      const left=210+j*248;
      const v=method==="before"?s.input.base:C.take(engine,s.input,s.point,method).mask;
      const bytes=png(plot.raster(s.input,v,[x0,y0,side]),side);
      const count=method==="before"?pretty(s.before)+" initial":pretty(s[method].net)+" fewer";
      common.push('<g transform="translate('+left+' '+y+')">',
        '<image width="212" height="212" xlink:href="data:image/png;base64,'+bytes.toString("base64")+'"/>',
        '<circle cx="'+cx+'" cy="'+cy+'" r="6.5" fill="none" stroke="#132329" stroke-width="4"/>',
        '<circle cx="'+cx+'" cy="'+cy+'" r="6.5" fill="none" stroke="#ffe066" stroke-width="2.4"/>',
        '<text x="106" y="236" font-size="18" font-weight="600" text-anchor="middle">'+count+'</text></g>');
    }
  }
  common.push('<text x="32" y="1230" font-size="17" fill="#405661">Median starting disagreement per surface. Views show 512 × 512 pixels. Counts cover the entire 1024 × 1024 tile.</text></g></svg>');
  return common.join("\n")+"\n";
}
function pack(input){
  const bytes=Buffer.concat([input.p,input.ref]);
  return {raw:sha(bytes),data:z.deflateSync(bytes,{level:9}).toString("base64")};
}
function build(first,second,out) {
  const started=performance.now(),r=compare(first,second);
  const table=csv(r.rows), res=JSON.stringify({totals:r.totals,selected:r.selected},null,2)+"\n";
  assert.equal(sha(table),"bba88fe0fc05f4d59349e90e301934e4ba8bb07cf1e676180f44c2242db16543");
  assert.equal(sha(res),"074484a2e1833a50461ba5f6f7cc60dd88f3f0e24cf21620d6a825b816b87800");
  let reread=0;
  const data=r.selected.map(s=>{
    const [key,y,x]=s.name.slice(0,-4).split("-");
    const {input,bytes}=openTile(first,"first",s.name);
    reread+=bytes;
    const pair=r.rows.filter(t=>t.name===s.name);
    assert.equal(pair.length,2);
    return {...s,input,label:catalog[key].name,left:Number(x),top:Number(y),pair};
  });
  const examples=data.map(({input,...s})=>({...s,...pack(input)}));
  const tokens={
    BRUSH:read("../Scroll-Ink-Brush/brush.js"),FIRST:read("first.js"),PLOT:read("plot.js"),
    EXAMPLES:JSON.stringify(examples),PAGE:read("page.js"),LICENSE:read("../LICENSE")
  };
  let doc=read("index.html.in");
  for(const [key,value]of Object.entries(tokens)){
    const mark="/*"+key+"*/";
    assert.equal(doc.split(mark).length,2,key);
    assert(!/<\/script/i.test(value));
    doc=doc.replace(mark,()=>value);
  }
  const assets={"clicks.csv":table,"results.json":res,"Compare.html":doc,"four-scrolls.svg":graphic(data.slice(0,4))};
  fs.mkdirSync(out);
  for(const [name,content]of Object.entries(assets)){
    fs.writeFileSync(path.join(out,name),content,{flag:"wx"});
    console.log(name,Buffer.byteLength(content),sha(content));
  }
  console.log(JSON.stringify({packetBytes:r.bytes+reread,seconds:(performance.now()-started)/1000,peakKiB:process.resourceUsage().maxRSS}));
}
if(require.main===module){
  if(process.argv.length!==5)throw Error("Usage: node Compare/build.cjs first second new-dir");
  build(...process.argv.slice(2));
}
module.exports={png,build};
