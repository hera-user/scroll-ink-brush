"""Extra controls on the two full extensions, separate from the primary comparison.

Try zlib level 1 and reusing only the leading half-stream via Compress.copy()
at level 6. To favor the simpler solution, keep one if its median is within
20% of the middle encoder and its outputs grow under 15% vs whole at level 6
on both larger cases. Decoding must match every chunk exactly.
"""
from pathlib import Path
import hashlib, json, statistics, subprocess, sys, tempfile, time, zlib
import ink_pyramid as ip
from benchmark import peak

def control(src,root,mode):
    start=time.perf_counter()
    if mode=='copy':
        base=zlib.compressobj(6)
        prefix=base.compress(ip.PAD)
        def prefix_only(plane):
            c=base.copy()
            return prefix+c.compress(plane)+c.compress(ip.PAD)+c.flush()
        ip.whole=prefix_only
    elif mode=='fast':
        ip.whole=lambda plane:zlib.compress(ip.PAD+plane+ip.PAD,1)
    else:
        assert mode=='middle'
    ip.convert(src,root,plain=mode!='middle')
    elapsed=time.perf_counter()-start
    memory=peak()
    size=0
    ch=0
    digest=hashlib.sha256()
    for p in sorted(root.rglob('*')):
        if not p.is_file():continue
        size+=p.stat().st_size
        if p.name.isdecimal():
            decoded=zlib.decompress(p.read_bytes())
            assert len(decoded)==65*128*128 and decoded.startswith(ip.PAD) and decoded.endswith(ip.PAD)
            digest.update(p.relative_to(root).as_posix().encode())
            digest.update(decoded[32*128*128:33*128*128])
            ch+=1
    print(json.dumps(dict(case=src.stem,encoding=mode,seconds=elapsed,peakKiB=memory,
                          output=size,chunks=ch,sha256=digest.hexdigest())))

def run(pairs):
    methods=['fast','copy','middle']
    for i in range(3):
        for j,name in enumerate(['G-extend','J-extend']):
            for k in range(3):
                mode=methods[(i+j+k)%3]
                with tempfile.TemporaryDirectory(dir=pairs.parent) as td:
                    cmd=[sys.executable,__file__,'--one',str(pairs/(name+'.zip')),str(Path(td)/'data'),mode]
                    result=json.loads(subprocess.check_output(cmd))
                    print(json.dumps(dict(result,run=i+1)),flush=True)

def summary(path,primary):
    rec=[json.loads(s) for s in path.read_text(encoding='utf-8-sig').splitlines()]
    baseline=[json.loads(s) for s in primary.read_text(encoding='utf-8-sig').splitlines()[1:]]
    assert len(rec)==18
    for name in ['G-extend','J-extend']:
        size=next(r['output'] for r in baseline if r['case']==name and r['encoding']=='whole')
        sub=[r for r in rec if r['case']==name]
        assert len(set(r['sha256'] for r in sub))==1
        ref=statistics.median(r['seconds'] for r in sub if r['encoding']=='middle')
        print(name,sub[0]['sha256'])
        for m in ['fast','copy','middle']:
            data=[r for r in sub if r['encoding']==m]
            t=[r['seconds'] for r in data]
            n=data[0]['output']
            assert len(data)==3 and len(set(r['output'] for r in data))==1
            print(m,'min/mean/median/max s',*(round(f(t),4) for f in [min,statistics.mean,statistics.median,max]),
                  'bytes',n,'vs whole %',round(100*(n/size-1),2),'peak KiB median',
                  statistics.median(r['peakKiB'] for r in data),'eligible',statistics.median(t)<=ref*1.2 and n<size*1.15)
if __name__=='__main__':
    if sys.argv[1]=='--one':control(Path(sys.argv[2]),Path(sys.argv[3]),sys.argv[4])
    elif sys.argv[1]=='--report':summary(*map(Path,sys.argv[2:]))
    else:run(Path(sys.argv[1]).resolve())
