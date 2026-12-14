"""Report for node replay.cjs output, Python 3.10+. No third-party libraries."""
import json
import math
import statistics as st
import sys
from collections import Counter
from pathlib import Path


def report(rows):
    expected = {"G": 8, "H": 24, "J": 9, "K": 17}
    assert len(rows)==928 and len(set((r["name"],r["method"],r["jitter"]) for r in rows))==928
    for jitter in [False, True]:
        print("\nDisplaced clicks" if jitter else "\nCentered clicks")
        print("Group   Tool          Err0     Err8   Saved   Dice0   Dice8  Worse  Half  MedMs  P95Ms  Validation")
        for method in ["disk56","disk72","disk88","disk112","wand","inscribed","adaptive","guided"]:
            group = [r for r in rows if r["method"]==method and r["jitter"]==jitter]
            assert dict(Counter(r["name"][0] for r in group))==expected
            for key in (["ALL",*expected] if method in ("guided","disk88","adaptive") else ["ALL"]):
                fields = [r for r in group if key=="ALL" or r["name"][0]==key]
                def tot(t,k):
                    return sum(r["stats"][t][k] for r in fields)
                def e(t):
                    return tot(t,"err")
                def dice(t):
                    return 1-e(t)/tot(t,"den")
                times = sorted(c[-1] for r in fields for c in r["clicks"])
                worse = sum(r["stats"][8]["err"]>r["stats"][0]["err"] for r in fields)
                half = sum(r["stats"][8]["err"]<=r["stats"][0]["err"]/2 for r in fields)
                val = 1-tot(8,"verr")/tot(0,"verr") if tot(0,"verr") else float("nan")
                print(f"{key:6} {method:10} {e(0):8} {e(8):8} {1-e(8)/e(0):7.2%} {dice(0):7.4f} "
                      f"{dice(8):7.4f} {worse:5} {half:5} {st.median(times):6.2f} "
                      f"{times[math.ceil(.95*len(times))-1]:6.2f}  {val:8.2%}")
                if key=="ALL" and method in ("guided","disk88"):
                    print("  Fraction of original errors removed at each click:",
                          "  ".join(f"{1-e(i)/e(0):.3f}" for i in range(1,9)))


if __name__=="__main__":
    report([json.loads(line) for line in Path(sys.argv[1]).read_text(encoding="utf-8-sig").splitlines()])
