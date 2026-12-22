"""Validate identities, baseline, first motion, counts, eligibility and timing."""
from pathlib import Path
from collections import Counter
from statistics import median
import hashlib, json, math, sys

def read(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8-sig").splitlines()]

rows=read(sys.argv[1])
assert len(rows)==3120
methods=['guidedClick','diskClick','disk32','disk56','disk72','disk88','disk112','disk128','oracle','adaptive','sequential','guided']
assert set(r["method"] for r in rows)==set(methods)
idx={(r['name'],r['method'],r['shift']):r for r in rows}
assert len(idx)==len(rows)
keys=sorted(set(r["name"] for r in rows))
assert Counter(n[0] for n in keys)=={'G':8,'H':24,'J':9,'K':17,'L':12,'M':12,'N':12,'P':12,'R':12,'S':12}
for name in keys:
    for shift in [False,True]:
        first=idx[name,'guided',shift]
        for m in methods:
            r=idx[name,m,shift]
            assert r['stats'][0]==first['stats'][0]
            assert len(r['actions'])<=8
            if first['actions']:
                assert r['actions'][0]['pt']==first['actions'][0]['pt']
                if not m.endswith("Click"):
                    assert r['actions'][0]['line']==first['actions'][0]['line']
            else:
                assert not r['actions']
            for a in r['actions']:
                assert 1<=len(a['line'])<=17 and a['pt'][:2] in a['line']
                assert all(0<=i<1024 and 0<=j<1024 for i,j in a['line'])
                assert a['ms']>=0 and a['n']>=0
if len(sys.argv)>3:
    matched=0
    for f in sys.argv[2:4]:
        for r in read(f):
            baseline=r.get('method',r.get('tool'))
            if baseline not in ('guided','disk88','disk'):
                continue
            item=idx[r['name'],'guidedClick' if baseline=='guided' else 'diskClick',r['jitter']]
            check=[r['stats'][i] for i in [0,1,4,8]] if 'method' in r else r['stats']
            assert [q.get('err',q.get('error')) for q in check]==[s['errors'] for s in item['stats']]
            assert [q['den'] for q in check]==[s['den'] for s in item['stats']]
            assert [q[:3] for q in r['clicks']]==[a['pt'][:3] for a in item['actions']]
            matched+=1
    assert matched==520
    print('Historical baseline and selected clicks match on',matched,'trajectories.')
def summarize(ids,method,shift):
    sample=[r for r in rows if r['key'] in ids and r['method']==method and r['shift']==shift]
    err=[sum(r['stats'][i]['errors'] for r in sample) for i in range(4)]
    new=sum(r['stats'][-1]['added'] for r in sample)
    unk=sum(r['stats'][-1]['unknown'] for r in sample)
    den=sum(r['stats'][-1]['den'] for r in sample)
    bad=sum(r['stats'][-1]['errors']>r['stats'][0]['errors'] for r in sample)
    actions=[a for r in sample for a in r['actions']]
    times=sorted(a['ms'] for a in actions)
    points=sum(len(a['line']) for a in actions)
    travel=sum(math.dist(p,q) for a in actions for p,q in zip(a['line'],a['line'][1:]))
    return dict(n=len(sample),err=err,removed=100*(1-err[-1]/err[0]) if err[0] else 0,
       dice=1-err[-1]/den if den else 1,added=new,unknown=unk,worse=bad,gestures=len(actions),
       points=points,avgLength=travel/max(1,len(actions)),median=median(times) if times else 0,
       p95=times[math.ceil(.95*len(times))-1] if times else 0)
rolled='GHJKNPRS'
specimens=['G','HR','JP','KS','N']
assert len({r['sc'] for r in rows if r['key'] in rolled})==5
for ids in specimens:
    assert len({r['sc'] for r in rows if r['key'] in ids})==1
ok=True
for shift in [False,True]:
    print('DISPLACED' if shift else 'CENTERED')
    for group in [rolled,'GHJK','NPRS','LM',*specimens,'L','M']:
        agg={m:summarize(group,m,shift) for m in methods}
        print('Group',group,'patches',agg['guided']['n'])
        print('Tool Initial After1 After4 After8 Removed% Dice Added Unknown Worse Gestures Points MeanLength MedianMs P95Ms')
        for m,stats in agg.items():
            print(m,*stats['err'],format(stats['removed'],'.3f'),format(stats['dice'],'.5f'),
                *(stats[k] for k in ['added','unknown','worse','gestures','points']),
                *(format(stats[k],'.3f') for k in ['avgLength','median','p95']))
        if group==rolled:
            disk=max(methods[2:8],key=lambda m:agg[m]['removed'])
            g=agg['guided']
            wins=sum(summarize(s,'guided',shift)['removed']>summarize(s,'disk88',shift)['removed'] for s in specimens)
            delta=g['removed']-agg[disk]['removed']
            adapt=g['removed']-agg['adaptive']['removed']
            introduced=g['added']-agg['adaptive']['added']
            passed=delta>=2 and adapt>=1 and introduced<=0 and wins>=4
            print('Advance condition',shift,disk,'fixedDelta',round(delta,3),'adaptiveDelta',round(adapt,3),
                'extraWrong',introduced,'wins88',wins,'pass',passed)
            ok &= passed
for r in rows:
    for a in r['actions']: del a['ms']
print('Canonical no-time digest',hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(',',':')).encode()).hexdigest())
print('Advance to new data' if ok else 'Keep click default. Drag did not meet all criteria.')
