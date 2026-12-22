"""Reconstruct the comparison, report the predeclared gates and preserve failures."""
from pathlib import Path
import hashlib, json, math, statistics, sys
root=Path(__file__).resolve().parent
choice=json.loads((root/'choice.json').read_bytes())
assert hashlib.sha256((root/'choice.json').read_bytes()).hexdigest()==(root/'prospective-lock.txt').read_text(encoding='utf-8-sig').strip().lower()
assert choice==dict(disk=48,adaptive=88,guided=80,conservative=56)
manifest=json.loads(Path(sys.argv[1]).read_bytes())
rows=[json.loads(line) for line in Path(sys.argv[2]).read_text(encoding='utf-8-sig').splitlines()]
methods=[('guidedClick',128),('diskClick',88),('disk',48),('adaptive',88),('guided',128),('guided',80),('guided',56),('oracle',0)]
index={(r['name'],r['shift'],r['method'],r['radius']):r for r in rows}
names={name:s['sc'] for s in manifest.values() for name in s.get('packets',{})}
specimens=sorted(set(names.values()))
assert len(index)==len(rows)==len(names)*2*len(methods)
for name,sc in names.items():
    for shift in (False,True):
        first=index[name,shift,'guided',80]
        for method,radius in methods:
            r=index[name,shift,method,radius]
            assert r['sc']==sc and r['stats'][0]==first['stats'][0]
            if first['actions']:
                assert r['actions'][0]['pt']==first['actions'][0]['pt']
                if not method.endswith('Click'):
                    assert r['actions'][0]['line']==first['actions'][0]['line']
            else:assert not r['actions']
def metrics(subset,shift,item):
    data=[index[n,shift,*item] for n in subset]
    err=[sum(r['stats'][i]['errors'] for r in data) for i in range(4)]
    added=sum(r['stats'][-1]['added'] for r in data)
    unknown=sum(r['stats'][-1]['unknown'] for r in data)
    den=sum(r['stats'][-1]['den'] for r in data)
    worse=sum(r['stats'][-1]['errors']>r['stats'][0]['errors'] for r in data)
    times=sorted(a['ms'] for r in data for a in r['actions'])
    n=len(times)
    points=sum(len(a['line']) for r in data for a in r['actions'])
    travel=sum(math.dist(p,q) for r in data for a in r['actions'] for p,q in zip(a['line'],a['line'][1:]))
    return dict(n=len(data),err=err,removed=100*(1-err[-1]/err[0]) if err[0] else 0,
        dice=1-err[-1]/den if den else 1,added=added,unknown=unknown,worse=worse,gestures=n,
        points=points,avgLength=travel/max(1,n),median=statistics.median(times) if times else 0,
        p95=times[math.ceil(.95*n)-1] if times else 0)
def per(spec):return [n for n in names if names[n]==spec]
print('Segments',{k:(s['sc'],len(s.get('packets',{})),s.get('failure')) for k,s in manifest.items()})
passed={r:len(names)>=24 and len(specimens)>=2 for r in [80,56]}
for shift in (False,True):
    print('DISPLACED' if shift else 'CENTERED')
    for group,subset in [('all',names)]+[(sc,per(sc)) for sc in specimens]+[(k,s.get('packets',{})) for k,s in manifest.items() if s.get('packets')]:
        print(group,len(subset))
        print('Tool Initial After1 After4 After8 Removed% Dice Added Unknown Worse Gestures Points MeanLength MedianMs P95Ms')
        stats={item:metrics(subset,shift,item) for item in methods}
        for (m,r),s in stats.items():
            print(m+str(r),*s['err'],format(s['removed'],'.3f'),format(s['dice'],'.5f'),
                *(s[k] for k in ('added','unknown','worse','gestures','points')),
                *(format(s[k],'.3f') for k in ('avgLength','median','p95')))
        if group!='all':continue
        for r in passed:
            trial=stats['guided',r]
            delta=trial['removed']-max(stats['disk',48]['removed'],stats['adaptive',88]['removed'])
            errors=trial['added']-stats['adaptive',88]['added']
            gain=trial['removed']-stats['guidedClick',128]['removed']
            wins=sum(metrics(per(sc),shift,('guided',r))['removed']>metrics(per(sc),shift,('disk',48))['removed'] for sc in specimens)
            ok=delta>=1 and errors<=0 and gain>0 and wins>len(specimens)/2
            passed[r] &= ok
            print('GATE',r,'vs calibrated',round(delta,3),'added vs adaptive',errors,'vs click',round(gain,3),'specimens',wins,'pass',ok)
for r in rows:
    for a in r['actions']:del a['ms']
print('No-time digest',hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(',',':')).encode()).hexdigest())
print('Gates',passed,'Choice',56 if passed[56] else 80 if passed[80] else 'None')
