"""Optional independent implementation. Requires NumPy and SciPy, plus the replay."""
from pathlib import Path
import math, sys, json, zlib, hashlib
from collections import Counter, defaultdict
import numpy as np
from scipy.ndimage import distance_transform_edt, label

W = 1024


def point(draft, ink, support, step, displaced):
    a, b, m = [c[4::8, 4::8] for c in (draft, ink, support)]
    best = 0
    for target in [1, 0]:
        error = m & (a != target) & (b == target)
        dist = distance_transform_edt(np.pad(error, 1))[1:-1, 1:-1]
        d = dist.max()
        if d > best:
            y, x = map(int, np.unravel_index(dist.argmax(), dist.shape))
            best, t = float(d), target
    if not best:
        return None
    if displaced:
        angle = 2*math.pi*((step*.618033988749895+.371) % 1)
        i = y + math.floor(.5*best*math.sin(angle)+.5)
        j = x + math.floor(.5*best*math.cos(angle)+.5)
        if 0 <= i < 128 and 0 <= j < 128 and m[i,j] and b[i,j] == t and a[i,j] != t:
            y, x = i, j
    return 8*x+4, 8*y+4, t, best


def paint(p, draft, pos, tool):
    x, y, target, distance = pos
    bound = 224
    top, left = max(0,y-bound), max(0,x-bound)
    patch = np.s_[top:y+bound+1, left:x+bound+1]
    a = draft[patch]
    dy, dx = np.ogrid[top:top+a.shape[0], left:left+a.shape[1]]
    d2 = (dy-y)**2 + (dx-x)**2
    if tool.startswith("disk"):
        stamp = d2 <= int(tool[4:])**2
    elif tool=="inscribed":
        stamp = d2 <= max(1,8*distance-1)**2
    elif tool=="wand":
        stamp = (d2 <= 112**2) & (abs(p[patch].astype(float)-p[y,x]) <= 85)
    else:
        near = float(d2[a == target].min(initial=bound**2))**.5
        r = min(128, 1.4*near+8)
        if tool=="adaptive":
            stamp = d2 <= r*r
        else:
            assert tool=="guided"
            dr = .6*(2*target-1)*(p[patch].astype(float)-p[y,x])/128
            radius = np.minimum(224,r*np.clip(1+dr,.28,1.85))
            stamp = (a != target) & (d2 <= radius*radius)
    if tool in ("guided", "wand"):
        ids, _ = label(stamp)
        component = ids[y-top,x-left]
        assert component > 0
        stamp = ids == component
    count = np.count_nonzero(stamp & (a != target))
    a[stamp] = target
    return count


def check(directory, log, full=False):
    rows = [json.loads(line) for line in Path(log).read_text(encoding="utf-8-sig").splitlines()]
    assert len(rows)==928
    clicks = 0
    by_method = defaultdict(Counter)
    for row in rows:
        name, tool, displaced = row["name"], row["method"], row["jitter"]
        if tool != "guided" and not full:
            continue
        data = zlib.decompress((Path(directory)/name).read_bytes())
        p, ink, support, val = np.frombuffer(data, np.uint8).reshape(4,W,W)
        ink, support, val = ink.astype(bool), support.astype(bool), val.astype(bool)
        draft = p >= 128
        initial = draft.copy()
        for i in range(8):
            pos = point(draft, ink, support, i, displaced)
            if not pos:
                assert len(row["clicks"]) == i
                break
            recorded = row["clicks"][i]
            assert list(pos)==recorded[:4], (name, tool, i, pos, recorded)
            count = paint(p,draft,pos,tool)
            assert count==recorded[4], (name,tool,i,count,recorded)
            clicks += 1
            s = row["stats"][i+1]
            assert s["err"] == np.count_nonzero(support & (draft != ink))
            assert s["verr"] == np.count_nonzero(val & support & (draft != ink))
            assert s["den"] == np.count_nonzero(draft & support) + np.count_nonzero(ink & support)
        edits = draft != initial
        by_method[displaced,tool].update({
            "corrected": int(np.count_nonzero(support & edits & (draft == ink))),
            "introduced": int(np.count_nonzero(support & edits & (draft != ink))),
            "outside": int(np.count_nonzero(edits & ~support))})
    print("Matched", clicks, "clicks.")
    for key, value in by_method.items():
        print(*key, dict(value))
    for row in rows:
        for click in row["clicks"]:
            click.pop()
    digest = hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(",",":")).encode()).hexdigest()
    assert digest == "cd96e926a4f8aa42c0d33be0f573e8d6e1605a57164a159ca9a903c65ba77d71"
    print("All replay records match after removing elapsed times.")


if __name__ == "__main__":
    check(sys.argv[1], sys.argv[2], "--full" in sys.argv[3:])
