"""Paired whole vs middle Zarr output. Run directly. No native vc_reader timing."""
from pathlib import Path
import argparse
import hashlib
import json
import platform
import statistics
import subprocess
import sys
import tempfile
import time
import zlib
from ink_pyramid import convert


def peak():
    if sys.platform=='win32':
        import ctypes as ct
        from ctypes import wintypes as wt
        class Counters(ct.Structure):
            _fields_=[('cb',wt.DWORD),('faults',wt.DWORD),('peak',ct.c_size_t),('other',ct.c_size_t*7)]
        record=Counters()
        record.cb=ct.sizeof(record)
        kernel=ct.WinDLL('kernel32',use_last_error=True)
        process=kernel.GetCurrentProcess
        process.restype=wt.HANDLE
        query=ct.WinDLL('psapi',use_last_error=True).GetProcessMemoryInfo
        query.argtypes=[wt.HANDLE,ct.POINTER(Counters),wt.DWORD]
        if not query(process(),ct.byref(record),record.cb):
            raise ct.WinError(ct.get_last_error())
        return record.peak//1024
    import resource
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//(1024 if sys.platform=='darwin' else 1)


def one(src,out,mode):
    start=time.perf_counter()
    info=convert(src,out,plain=mode=='whole')
    elapsed=time.perf_counter()-start
    memory=peak()
    paths=[f for f in out.rglob('*') if f.is_file()]
    encoded=sum(f.stat().st_size for f in paths)
    chunks=sum(sum(a['chunks']) for a in info.values())
    print(json.dumps(dict(case=src.stem,encoding=mode,seconds=elapsed,peakKiB=memory,
                          input=src.stat().st_size,output=encoded,chunks=chunks,objects=len(paths))))


def run(pairs,out,repeats):
    out.mkdir()
    print(json.dumps(dict(python=platform.python_version(),zlib=zlib.ZLIB_RUNTIME_VERSION,
          platform=platform.system(),code_sha256=hashlib.sha256(Path(__file__).with_name('ink_pyramid.py').read_bytes()).hexdigest())))
    for i in range(repeats):
        for j,src in enumerate(sorted(pairs.glob('*.zip'))):
            for mode in (['whole','middle'] if (i+j)%2==0 else ['middle','whole']):
                with tempfile.TemporaryDirectory(dir=out) as temp:
                    path=out/(src.stem+'-'+mode) if not i else Path(temp)/'tree'
                    cmd=[sys.executable,__file__,'--one',str(src),str(path),mode]
                    record=json.loads(subprocess.check_output(cmd))
                    print(json.dumps(dict(record,run=i+1)),flush=True)


def report(log):
    lines=[json.loads(r) for r in log.read_text(encoding='utf-8-sig').splitlines()]
    print(lines[0])
    rows=lines[1:]
    print("Case encoder ZIP bytes output bytes chunks median KiB elapsed min mean median max s")
    for case in sorted({r['case'] for r in rows}):
        compare={}
        for name in ['whole','middle']:
            group=[r for r in rows if r['case']==case and r['encoding']==name]
            times=[r['seconds'] for r in group]
            assert len({r['output'] for r in group})==1 and len(times)>=3
            r=group[0]
            compare[name]=(statistics.median(times),r['output'])
            print(case,name,r['input'],r['output'],r['chunks'],statistics.median(r['peakKiB'] for r in group),
                  *(round(f(times),4) for f in (min,statistics.mean,statistics.median,max)))
        a,b=compare['whole'],compare['middle']
        print("Median ratio",round(a[0]/b[0],2),"size delta %",round(100*(b[1]/a[1]-1),3))


if __name__=='__main__':
    if sys.argv[1]=='--one':
        one(Path(sys.argv[2]),Path(sys.argv[3]),sys.argv[4])
    elif sys.argv[1]=='--report':
        report(Path(sys.argv[2]))
    else:
        run(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve(),3)
