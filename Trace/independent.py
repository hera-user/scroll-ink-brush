"""SciPy and NumPy crosscheck of the post-entry calibrated gestures."""
from pathlib import Path
import sys, math, json, hashlib, zlib
import numpy as np
from scipy.ndimage import label
source,manifest,packets,log=map(Path,sys.argv[1:5])
sys.path.insert(0,str(source.resolve()))
from crosscheck import point

def path_for(pos, a, y, m):
    x0,y0,t,r=pos
    clearance=min(48,math.floor(4*r))
    wrong=m.astype(bool)&(a!=t)&(y==t)
    # Generate each line from -8..+8, then keep the run containing the center.
    best=[]
    for h in range(12):
        angle=h*math.pi/12
        indices=np.arange(-8,9)
        dx=np.floor(16*indices*math.cos(angle)+.5).astype(int)
        dy=np.floor(16*indices*math.sin(angle)+.5).astype(int)
        xs=x0+dx
        ys=y0+dy
        ok=np.ones(len(indices),bool)
        for di,dj in [(0,0),(-clearance,0),(clearance,0),(0,-clearance),(0,clearance)]:
            i,j=ys+di,xs+dj
            ok &= (i>=0)&(j>=0)&(i<1024)&(j<1024)&wrong[i.clip(0,1023),j.clip(0,1023)]
        left=max([i+1 for i in range(8) if not ok[i]]+[0])
        right=min([i for i in range(9,17) if not ok[i]]+[17])
        if right-left>len(best):
            best=np.stack([xs,ys],axis=1)[left:right].tolist()
    return best

def dab(p,before,a,x,y,target,tool,cap):
    reach=math.ceil(cap*1.75)
    top,left=max(0,y-reach),max(0,x-reach)
    region=np.s_[top:y+reach+1,left:x+reach+1]
    old=before[region]
    h,w=old.shape
    iy,ix=np.ogrid[top:top+h,left:left+w]
    d2=(iy-y)**2+(ix-x)**2
    if tool=='disk':
        area=d2<=cap**2
    else:
        closest=math.sqrt(float(d2[old==target].min(initial=reach*reach)))
        radius=min(cap,1.4*closest+cap/16)
        if tool=='adaptive':
            area=d2<=radius*radius
        elif tool=='guided':
            scales=np.clip(1+.6*(2*target-1)*(p[region].astype(float)-p[y,x])/128,.28,1.85)
            area=(old!=target)&(d2<=np.minimum(1.75*cap,radius*scales)**2)
            ids,_=label(area)
            component=ids[y-top,x-left]
            assert component
            area=ids==component
        else:raise ValueError(tool)
    result=a[region]
    result[area]=target

def verify():
    pinned=json.loads(manifest.read_bytes())
    rows=[json.loads(s) for s in log.read_text(encoding='utf-8-sig').splitlines()]
    cache=None
    motions=stamps=valid=0
    for r in rows:
        if (r['method'],r['radius']) not in [('guided',56),('guided',80),('disk',48),('adaptive',88)]:
            continue
        if cache!=r['name']:
            cache=r['name']
            raw=zlib.decompress((packets/cache).read_bytes())
            assert hashlib.sha256(raw).hexdigest()==pinned[r['key']]['packets'][cache]
            p,y,m=np.frombuffer(raw,np.uint8).reshape(3,1024,1024)
            base=(p>=128).astype(np.uint8)
            support=m.astype(bool)
        a=base.copy()
        for step in range(8):
            pos=point(a,y,m,step,r['shift'])
            if pos is None:
                assert len(r['actions'])==step
                break
            act=r['actions'][step]
            assert tuple(act['pt'])==pos
            line=path_for(pos,a,y,m)
            assert line==act['line'],(cache,step,line,act['line'])
            frozen=a.copy()
            for x,v in line:
                dab(p,frozen,a,x,v,pos[2],r['method'],r['radius'])
                stamps+=1
            assert np.count_nonzero(frozen!=a)==act['n'],(cache,r['method'],step)
            motions+=1
        assert hashlib.sha256(a).hexdigest()==r['hash']
        q=r['stats'][-1]
        changed=a!=base
        assert np.count_nonzero(changed & ~support)==q['unknown']
        assert np.count_nonzero((a!=y)&support)==q['errors']
        assert np.count_nonzero(changed & (a!=y)&support)==q['added']
        valid+=1
        if valid%100==0:print('Checked',valid,flush=True)
    assert valid==sum(len(s.get('packets',{})) for s in pinned.values())*8
    print('SciPy matched',valid,'trajectories,',motions,'actions and',stamps,'samples.')
if __name__=='__main__': verify()
