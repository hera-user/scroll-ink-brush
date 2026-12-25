"""Optional independent check using the existing NumPy/SciPy brush implementation."""
from pathlib import Path
import csv, hashlib, json, sys, zlib
import numpy as np

src = Path(__file__).resolve().parent.parent / "Scroll-Ink-Brush"
sys.path.insert(0, str(src))
import crosscheck as reference


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load_json(p):
    return json.loads(p.read_bytes())


def check(first, second, out):
    if not __debug__:
        raise SystemExit("Run without -O so comparisons are enabled")
    one = load_json(src / "manifest.json")["packets"]
    two = {n: d for info in load_json(src / "second-cohort.json").values()
           for n, d in info["packets"].items()}
    records = list(csv.DictReader((out / "clicks.csv").read_text().splitlines()))
    result = load_json(out / "results.json")
    index = {(r["packet"], r["aim"], r["tool"]): r for r in records}
    assert len(records) == len(index) == 780
    compared = 0
    methods = {"round": "disk88", "guided": "guided", "adaptive": "adaptive"}
    for folder, pins, group in [(first, one, "first"), (second, two, "second")]:
        for name, digest in pins.items():
            data = zlib.decompress((folder / name).read_bytes())
            assert sha(data) == digest
            p, ink, support = np.frombuffer(data, np.uint8).reshape(-1, 1024, 1024)[:3]
            scored, target = support.astype(bool), ink.astype(bool)
            pred = p >= 128
            before = (pred != target) & scored
            for aim in ("centered", "displaced"):
                pos = reference.point(pred, target, scored, 0, aim == "displaced")
                for label, tool in methods.items():
                    row = index[name, aim, label]
                    mask = pred.copy()
                    if pos is None:
                        assert not any(row[k] for k in ("x", "y", "target"))
                    else:
                        assert tuple(int(row[k]) for k in ("x","y","target")) == pos[:3]
                        reference.paint(p, mask, pos, tool)
                    assert row["set"] == group and row["draft_sha256"] == sha(mask.tobytes()), name
                    after = (mask != target) & scored
                    for field, arr in {"before": before, "scored": scored, "left": after,
                                       "fixed": before & ~after, "introduced": after & ~before,
                                       "changed": pred != mask, "unknown": (pred != mask) & ~scored}.items():
                        assert np.count_nonzero(arr) == int(row[field]), (name, field)
                    assert int(row["net"]) == int(row["before"]) - int(row["left"])
                    compared += 1
    assert len(result["totals"]) == 12
    for t in result["totals"]:
        g = [r for r in records if (r["set"],r["aim"],r["tool"]) == (t["set"],t["aim"],t["method"])]
        assert len(g) == t["n"] and sum(bool(r["x"]) for r in g) == t["clicks"]
        for key in ("before","left","changed","fixed","introduced","net","unknown"):
            assert sum(int(r[key]) for r in g) == t["start" if key == "before" else key]
        assert round(100*t["net"]/t["start"],4) == t["pct"]
        if t["method"] != "guided":
            v = [int(index[r["packet"],r["aim"],"guided"]["net"])-int(r["net"]) for r in g]
            assert [sum(x>0 for x in v),v.count(0),sum(x<0 for x in v)] == t["guidedWinsTiesLosses"]
    assert len(result["selected"]) == 5
    for e, k in zip(result["selected"][:4], "GHJK"):
        pool = sorted((int(r["before"]),r["packet"]) for r in records if r["packet"][0] == k
                      and r["aim"] == "centered" and r["tool"] == "guided" and r["x"])
        assert pool[(len(pool)-1)//2] == (e["before"],e["name"])
    stress = min((int(index[n,"displaced","guided"]["net"])-int(index[n,"displaced","round"]["net"]),n)
                 for n in one if index[n,"displaced","round"]["x"])
    assert stress[1] == result["selected"][-1]["name"]
    for entry in result["selected"]:
        for tool in methods:
            r = index[entry["name"],entry["aim"],tool]
            assert entry["point"] == [int(r[k]) for k in ("x","y","target")]
            for k,v in entry[tool].items():
                assert (r["draft_sha256"] if k=="digest" else int(r[k])) == v
    print(f"Matched every pixel in {compared} drafts, 12 aggregate rows and 5 selections.")


if __name__ == "__main__":
    check(*map(Path, sys.argv[1:]))
