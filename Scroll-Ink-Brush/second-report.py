import sys,hashlib,json,statistics as st,math
from pathlib import Path
base=Path(__file__).resolve().parent
catalog=json.loads((base/'second-cohort.json').read_bytes())
rows=[json.loads(line) for line in Path(sys.argv[1]).read_text(encoding='utf-8-sig').splitlines()]
expected=sum(len(x.get('packets',{})) for x in catalog.values())
assert len(rows)==expected*8==len({(r['name'],r['tool'],r['jitter']) for r in rows})
def aggregate(group,tool,jitter):
    data=[r for r in rows if r['key'] in group and r['tool']==tool and r['jitter']==jitter]
    if not data:return None
    summed=lambda i,k:sum(r['stats'][i][k] for r in data)
    worse=sum(r['stats'][-1]['error']>r['stats'][0]['error'] for r in data)
    times=sorted(c[-1] for r in data for c in r['clicks'])
    errs=[summed(i,'error') for i in range(4)]
    removed=1-errs[-1]/errs[0] if errs[0] else 0
    added=summed(-1,'added')
    print(f'{group:6} {tool:9} {len(data):2}',*errs,f'{removed:7.2%}',added,worse,
          f'{st.median(times):.3f} {times[math.ceil(.95*len(times))-1]:.3f}' if times else 'NA')
    return removed,added
data={}
# Correct the sample-type error in the frozen plan using the official index.
# Keep the entire original cohort and show the subgroup separately.
scrolls=''.join(k for k in catalog if catalog[k]['type']=='scroll')
fresh=''.join(k for k in 'LMN' if k in scrolls)
print("Sample groups. All", ''.join(catalog), "scrolls",scrolls,"fragments LM, new scrolls",fresh)
for jitter in [True,False]:
    print('Displaced' if jitter else 'Centered')
    print("Sites  Method     N Err0 Err1 Err4 Err8 Saved New Worse ms_p50 ms_p95")
    for keys in ['LMNPRS','LMN','PRS',scrolls,'LM',*catalog]:
        for tool in (['disk','adaptive','guided','v2'] if len(keys)>1 else ['guided','v2']):
            data[jitter,keys,tool]=aggregate(keys,tool,jitter)
def delta(jitter,keys,idx=0):
    return data[jitter,keys,"v2"][idx]-data[jitter,keys,"guided"][idx]
checks={'at-least-two-new-scrolls':sum(bool(catalog[k].get("packets")) for k in fresh)>=2,
        'displaced':delta(True,'LMNPRS')>=.02,'centered':delta(False,'LMNPRS')>=-.01,
        'gain-new-samples':delta(True,'LMN')>0,
        'gain-new-scrolls':delta(True,fresh)>0,'new-errors':delta(True,'LMNPRS',1)<=0}
print(checks)
print("Candidate" if all(checks.values()) else "Keep V1")

for row in rows:
    for click in row["clicks"]:
        click.pop()
digest=hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(",",":")).encode()).hexdigest()
assert digest=="7b82ef884fd3ce3e8b1c0ac90b4f3d4768d9455a67266696b5f92360a3342e7a"
