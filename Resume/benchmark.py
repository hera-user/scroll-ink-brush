"""Compare the unchanged tile reader with the batch reader in fresh processes."""
from pathlib import Path
import argparse
import json
from statistics import median
import subprocess

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("original", type=Path, help="Original Scroll-Ink-Brush folder")
p.add_argument("fixtures", type=Path, help="Directory containing the editor ZIPs")
p.add_argument("cache", type=Path, help="Cache for individual compressed ranges")
p.add_argument("log", type=Path, help="Fresh JSONL file")
p.add_argument("--fetch",action="store_true",help="Also measure a live pass with both readers")
args = p.parse_args()
exe = ["node",Path(__file__).with_name("trial.cjs"),args.original,args.fixtures,args.cache]
rows = []
with args.log.open("x",encoding="utf8",newline="\n") as f:
    for rep in range(-1 if args.fetch else 0,5):
        for key in ("G","J"):
            methods=["separate","grouped"]
            if rep>=0 and (rep+(key=="J"))%2:
                methods.reverse()
            for mode in methods:
                output=subprocess.check_output([*exe,key,mode,*(["--live"] if rep<0 else [])])
                item=dict(json.loads(output),rep=rep)
                print(json.dumps(item),file=f,flush=True)
                rows.append(item)

for key in ("G","J"):
    allrows=[r for r in rows if r["key"]==key]
    assert len({r["digest"] for r in allrows})==1
    for method in ("separate","grouped"):
        group=[r for r in allrows if r["mode"]==method and not r["live"]]
        assert len(group)==5
        assert len({(r["requests"],r["bytes"]) for r in group})==1
        med=lambda field:round(median(r[field] for r in group),2)
        print(key,method,group[0]["requests"],"requests,",group[0]["bytes"],"bytes,",
              med("previewMs"),"ms preview,",med("restoreMs"),"ms restore,",
              med("totalMs"),"ms total,",med("peakKiB"),"KiB median peak RSS")
