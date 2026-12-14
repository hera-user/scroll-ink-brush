// Experimental V2. Excluded from the editor after the second test.
const W=1024, N=W*W, seen=new Int32Array(N), q=new Int32Array(N);
let stampID=0;
function v2(p,m,x,y,t,floor=64,shift=.5) {
  let near=128*128;
  let dx=0,dy=0,n=0;
  // Find nearest existing target class. Estimate its direction from all
  // pixels within 1.1 times that distance. Do not follow a remote target.
  for(let j=Math.max(0,y-128);j<=Math.min(W-1,y+128);j++){
    const dy2=(j-y)**2;
    if(dy2>=near)continue;
    for(let i=Math.max(0,x-128);i<=Math.min(W-1,x+128);i++){
      if(m[j*W+i]===t)near=Math.min(near,dy2+(i-x)**2);
    }
  }
  if(near===0)return;
  const dist=Math.sqrt(near);
  if(dist<128){
    const reach=Math.ceil(dist*1.1);
    for(let j=Math.max(0,y-reach);j<=Math.min(W-1,y+reach);j++){
      const dy2=(j-y)**2;
      for(let i=Math.max(0,x-reach);i<=Math.min(W-1,x+reach);i++){
        if(m[j*W+i]===t && dy2+(i-x)**2<=1.21*near){dx+=i-x;dy+=j-y;n++;}
      }
    }
  }
  const xx=x+shift*dx/(n||1), yy=y+shift*dy/(n||1),radius=Math.max(floor,Math.min(128,1.4*dist+8));
  const seed=W*y+x, tone=p[seed], sign=t?1:-1;
  let start=0,end=0;
  stampID++;
  function tryAdd(k,i,j){
    if(seen[k]===stampID)return;
    seen[k]=stampID;
    if(m[k]===t || (i-x)**2+(j-y)**2>224**2)return;
    const r=radius*Math.min(1.85,Math.max(.28,1+.6*sign*(p[k]-tone)/128));
    if((i-xx)**2+(j-yy)**2<=r*r)q[end++]=k;
  }
  tryAdd(seed,x,y);
  while(start<end) {
    const k=q[start++],i=k%W,j=k>>10;
    m[k]=t;
    if(i)tryAdd(k-1,i-1,j);
    if(i<W-1)tryAdd(k+1,i+1,j);
    if(j)tryAdd(k-W,i,j-1);
    if(j<W-1)tryAdd(k+W,i,j+1);
  }
}
module.exports={v2};
