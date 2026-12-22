"""Descriptive checks on uneven supervision and on early vs late stopping."""
import json
from pathlib import Path
from statistics import median
import sys

rows = [json.loads(s) for s in Path(sys.argv[1]).read_text(encoding='utf-8-sig').splitlines()]
pairs = {(r['name'],r['shift'],r['method'],r['radius']):r for r in rows}
assert len(pairs)==len(rows)==1072
for shift in (False, True):
    print('DISPLACED' if shift else 'CENTERED')
    tests=[r for r in rows if r['shift']==shift and (r['method'],r['radius'])==('guided',56)]
    for comp in [('adaptive',88),('disk',48),('guidedClick',128),('guided',80),('oracle',0)]:
        controls=[pairs[r['name'],shift,*comp] for r in tests]
        print('Against', *comp)
        for t in [1,2,3]:
            counts=[(c['stats'][t]['errors']-r['stats'][t]['errors'],r['stats'][0]['errors']) for r,c in zip(tests,controls)]
            w=sum(n>0 for n,d in counts)
            l=sum(n<0 for n,d in counts)
            rel=[100*n/d for n,d in counts if d]
            print('after',[0,1,4,8][t], 'wins/ties/losses',w,len(tests)-w-l,l,
                  'pooled net errors avoided',sum(n for n,d in counts),
                  'median gain (pp) among',len(rel),'nonzero tiles',format(median(rel),'.3f'))
        if comp!=('adaptive',88): continue
        for group in ('sc','key'):
            for value in sorted({r[group] for r in tests}):
                sample=[(n,d) for r,(n,d) in zip(tests,counts) if r[group]==value]
                v=sum(n for n,d in sample)
                print(' ',value,len(sample),'patches, net saved',v,'or',format(100*v/sum(d for n,d in sample),'.3f'),'pp')
        high=max(x[0] for x in counts)
        low=min(x[0] for x in counts)
        print('Best and worst differences',high,low)
        print('Total saved excluding single best patch',sum(n for n,d in counts)-high)
        for policy in [tests,controls]:
            known=sum(r['stats'][0]['errors']-r['stats'][3]['errors'] for r in policy)
            added=sum(r['stats'][3]['added'] for r in policy)
            print(policy[0]['method'],'corrected',known+added,'new',added,'share correct among supervised changes',format((known+added)/(known+2*added),'.5f'))
