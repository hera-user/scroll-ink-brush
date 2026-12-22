"""Select calibration radii, using only the previously evaluated cohorts."""
from pathlib import Path
import json,hashlib
root=Path(__file__).resolve().parent
def rows(name):
    return [json.loads(s) for s in (root/name).read_text(encoding='utf-8-sig').splitlines()]
old={(r['name'],r['shift'],r['method']):r for r in rows('run.jsonl') if r['key'] not in 'LM'}
data=rows('scale.jsonl')
assert len(data)==106*2*33==len(set((r['name'],r['shift'],r['method'],r['radius']) for r in data))
checked=0
for r in data:
    if r['method']=='disk':
        method='disk'+str(r['radius'])
    elif r['radius']==128:method=r['method']
    else:continue
    ref=old.get((r['name'],r['shift'],method))
    if ref:
        assert r['hash']==ref['hash'] and r['stats']==[ref['stats'][0],ref['stats'][-1]]
        checked+=1
assert checked==106*2*8
print('Reproduced',checked,'matching final mask hashes and counts from the first experiment.')
def stats(rows):
    result=[]
    for shift in [False,True]:
        group=[r for r in rows if r['shift']==shift]
        assert len(group)==106
        initial=sum(r['stats'][0]['errors'] for r in group)
        error=sum(r['stats'][-1]['errors'] for r in group)
        added=sum(r['stats'][-1]['added'] for r in group)
        unknown=sum(r['stats'][-1]['unknown'] for r in group)
        result.append((100*(1-error/initial),added,unknown))
    return result
base=stats([r for r in old.values() if r['method']=='guidedClick'])
print('Click',base)
choices={}
for kind in ['disk','adaptive','guided']:
    by_radius={}
    print(kind,'radius centeredPct added unknown displacedPct added unknown')
    for radius in sorted({r['radius'] for r in data}):
        group=stats([r for r in data if r['method']==kind and r['radius']==radius])
        by_radius[radius]=group
        print(radius,*[round(v,3) for half in group for v in half])
    rank=lambda r:(sum(v[0] for v in by_radius[r]),-r)
    choices[kind]=max(by_radius,key=rank)
    if kind=='guided':
        eligible=[r for r,measure in by_radius.items() if all(m[1]<=b[1] for m,b in zip(measure,base))]
        choices['conservative']=max(eligible,key=rank,default=None)
chosen=json.dumps(choices,sort_keys=True,indent=2).encode()
dest=root/'choice.json'
if not dest.exists():
    with dest.open('xb') as out:out.write(chosen)
assert dest.read_bytes()==chosen
print(choices,hashlib.sha256(chosen).hexdigest())
