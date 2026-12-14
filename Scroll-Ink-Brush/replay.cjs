// Node replay for the 1024 px native correction experiment.
const fs=require('node:fs'), path=require('node:path'), zlib=require('node:zlib');
const {create}=require('./brush.js');
const W=1024,N=W*W,D=128;
const engine=create(W,W);
const hor=new Int32Array(D*D);

// Supervision is used by the simulated annotator and scoring functions only.
function nextClick(mask,y,m,step,jitter){
  let best=0, bx, by, cls;
  for(const target of [1,0]){
    for(let j=0;j<D;j++){
      let last=-1;
      for(let i=0;i<D;i++){
        const k=(8*j+4)*W+8*i+4;
        if(!m[k] || y[k]!==target || mask[k]===target)last=i;
        hor[j*D+i]=(i-last)**2;
      }
      last=D;
      for(let i=D-1;i>=0;i--){
        const b=j*D+i;
        if(hor[b]===0)last=i;
        else hor[b]=Math.min(hor[b],(last-i)**2);
      }
    }
    for(let j=0;j<D;j++) for(let i=0;i<D;i++){
      const b=j*D+i;
      let d=Math.min(hor[b],(j+1)**2,(D-j)**2);
      for(let a=1;a*a<d && d>best;a++){
        d=Math.min(d,hor[b-a*D]+a*a,hor[b+a*D]+a*a);
      }
      if(d>best){best=d;bx=i;by=j;cls=target;}
    }
  }
  if(!best)return null;
  const r=Math.sqrt(best);
  if(jitter){
    const angle=2*Math.PI*((step*.618033988749895+.371)%1);
    const nx=bx+Math.round(.5*r*Math.cos(angle)),ny=by+Math.round(.5*r*Math.sin(angle));
    const k=(8*ny+4)*W+8*nx+4;
    if(nx>=0 && nx<D && ny>=0 && ny<D && m[k] && y[k]===cls && mask[k]!==cls){bx=nx;by=ny;}
  }
  return [8*bx+4,8*by+4,cls,r];
}

function score(mask,y,m,v){
  let err=0,den=0,verr=0,vden=0;
  for(let k=0;k<N;k++) if(m[k]){
    const a=mask[k]^y[k], b=mask[k]+y[k];
    err+=a; den+=b;
    if(v[k]){verr+=a;vden+=b;}
  }
  return {err,den,verr,vden};
}
const variants=[['guided',128],['adaptive',128],['wand',112],['disk',56],['disk',72],['disk',88],['disk',112],['inscribed',0]];
function run(name,data,jitter){
  if(data.length!==N*4)throw Error('Packet size');
  const [p,y,m,v]=[0,1,2,3].map(i=>data.subarray(i*N,i*N+N));
  const raw=Uint8Array.from(p,t=>Number(t>=128));
  const first=score(raw,y,m,v);
  const rows=[];
  for(const [kind,size] of variants){
    const mask=raw.slice();
    const stats=[first], clicks=[];
    for(let t=0;t<8;t++){
      const c=nextClick(mask,y,m,t,jitter);
      if(!c){stats.push(stats.at(-1));continue;}
      const [x,yy,target,r]=c;
      const start=performance.now();
      const count=engine.stamp(p,mask,x,yy,target,kind==='inscribed'?'disk':kind,size||Math.max(1,8*r-1));
      const ms=performance.now()-start;
      clicks.push([x,yy,target,r,count,ms]);
      stats.push(score(mask,y,m,v));
    }
    const method=kind==='disk'?kind+size:kind;
    rows.push({name,method,jitter,stats,clicks});
  }
  return rows;
}
if(require.main===module){
  const dir=process.argv[2];
  if(!dir)throw Error("Pass the directory prepared by prepare.cjs");
  const packets=require('./manifest.json').packets;
  const t0=performance.now();
  let count=0;
  for(const name of fs.readdirSync(dir).sort()){
    if(!/^[GHJK]-\d+-\d+\.bin$/.test(name))continue;
    const data=zlib.inflateSync(fs.readFileSync(path.join(dir,name)),{maxOutputLength:N*4});
    if(require('node:crypto').createHash('sha256').update(data).digest('hex')!==packets[name])
      throw Error('Packet mismatch: '+name);
    for(const jitter of [false,true]) for(const row of run(name,data,jitter)) console.log(JSON.stringify(row));
    count++;
  }
  console.error(JSON.stringify({count,seconds:(performance.now()-t0)/1000,peakRSS_KiB:process.resourceUsage().maxRSS}));
  if(count!==58)throw Error('Incomplete replay');
}
module.exports={nextClick,run};
