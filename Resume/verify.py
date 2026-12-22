"""Compare reconstructed labels with the public editor and unchanged join command.

No package installs. Use Node.js 24 and Python 3.12. See README.md for the
specific original archive and paths. Generated ZIPs are test data only.
"""
from hashlib import sha256
import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

here=Path(__file__).resolve().parent
current=here.parent
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("original",type=Path,help="Original Scroll-Ink-Brush source directory")
parser.add_argument("packets",type=Path,help="58 verified packet files")
parser.add_argument("cache",type=Path,help="Use a fresh folder or the existing compressed ranges")
parser.add_argument("--fetch",action="store_true",help="Read bounded public ranges for the comparison")
parser.add_argument("--benchmark",type=Path,help="New JSONL log, also run the ten timing pairs")
args=parser.parse_args()
if not __debug__:
    raise SystemExit("Run without -O. Assertions must be enabled.")
src=args.original.resolve()
packets=args.packets.resolve()
cache=args.cache.resolve()
if args.fetch and not args.benchmark:
    raise SystemExit("Use --benchmark with --fetch to save the network measurements.")
for name,digest in {
    "join.cjs":"5acd7b55d65d6115eeff0439adab563ddec80f069635ed60bdab72b7b6650e35",
    "reviews.js":"02d344943d284aa35215ef30a0a8c009a820b77ccf9c45619ff51cdd429e7f14",
    "tiles.js":"7df9d011a7d48d111dc657614dda4f19ed87c908253b6ab328fa788223dc48fc",
    "batch.cjs":"a11c5b98d301977ab35934b1fc9901b4fe8afbe6db863c2ec3fbd687563c130a",
}.items():
    assert sha256((src/name).read_bytes()).hexdigest()==digest,name
for f in ("labels.json","demo.json"):
    for folder in (src,current/"Scroll-Ink-Brush"):
        assert (folder/f).is_file(),f"Build the editor first in {folder}"

def run(*cmd,stream=None):
    subprocess.run(cmd,check=True,stdout=stream)

def checked(path):
    with ZipFile(path) as z:
        assert z.testzip() is None
        meta,=[n for n in z.namelist() if n.endswith("/annotation.json")]
        info=json.loads(z.read(meta))
        data={item["name"]:item["sha256"] for item in info["files"]}
        assert set(data)|{meta}==set(z.namelist())
        for name,digest in data.items():
            assert sha256(z.read(name)).hexdigest()==digest
        side,=[n for n in data if n.endswith("/reviews.json")]
        review=z.read(side)
        # The history must change during resume. Compare the remaining
        # attribution, source and output fields and every member hash.
        del info["details"]
        return info,review,sum(n.endswith(".tif") for n in data)

with TemporaryDirectory() as tmp:
    root=Path(tmp)
    pairs=root/"pairs"
    pairs.mkdir()
    resumed=root/"resumed"
    resumed.mkdir()
    for key in ("G","J"):
        for mode in ("overlay","extend"):
            run("node",src/"batch.cjs","--worker",packets,key,mode,pairs,
                stream=subprocess.DEVNULL)
    with (pairs/"B-trace.zip").open("xb") as f:
        run("node",current/"Brush-to-Zarr/fixtures/trace-fixture.cjs",src,stream=f)
    if args.benchmark:
        import sys
        run(sys.executable,here/"benchmark.py",src,pairs,cache,args.benchmark,
            *(["--fetch"] if args.fetch else []))
    run("node",here/"check.cjs",pairs,packets,cache,resumed)
    count=0
    cases=list(sorted(pairs.glob("*.zip")))
    assert len(cases)==5
    for original in cases:
        meta,side,n=checked(original)
        key=original.name[0]
        mode=meta["mode"]
        record=root/(original.stem+".json")
        record.write_bytes(side)
        merged=root/(original.stem+".zip")
        run("node",src/"join.cjs",mode,merged,record,stream=subprocess.DEVNULL)
        actual=resumed/f"{key}-{mode}.zip"
        assert checked(merged)==(meta,side,n),original.name
        assert checked(actual)==(meta,side,n),original.name
        count+=n
        print(key,mode,n,"TIFFs and review record matched original and join.")
    print(count,"TIFFs, five sidecars and all summary statistics matched.")
print("Temporary test labels discarded.")
