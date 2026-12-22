"""Round-trip a scripted Trace exercise through the editor's ZIP writer and converter.

Run after node start.cjs. All mechanical labels live in a temporary directory.
The expected digest covers chunk paths and decoded bytes, independent of
compression level or zlib version. See Brush-to-Zarr/README.md for full tests.
"""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import zlib

ROOT = Path(__file__).resolve().parent
ZARR = ROOT / "Brush-to-Zarr"


def verify(tree):
    report = json.loads((tree / "conversion.json").read_bytes())
    assert report["source"]["mode"] == "overlay"
    assert report["source"]["stats"]["reviewed"] == 92719
    assert report["source"]["stats"]["writtenPositive"] == 26269
    expected = {
        "inklabels": [26269, 6556, 1635, 411, 100, 26],
        "supervision_mask": [92719, 23176, 5793, 1451, 343, 91],
    }
    assert set(expected) == set(report["arrays"])
    for key, counts in expected.items():
        assert report["arrays"][key]["nonzero"] == counts
    digest = sha256()
    count = 0
    parts = sorted((p.relative_to(tree).as_posix(), p) for p in tree.rglob("*")
                   if p.is_file() and p.name.isdigit())
    for name, path in parts:
        chunk = zlib.decompress(path.read_bytes())
        assert len(chunk) == 65 * 128 * 128
        digest.update(name.encode("utf8") + b"\0" + sha256(chunk).digest())
        count += 1
    assert count == 45
    assert digest.hexdigest() == "a8ae7ccd663a68852a748d4aea3b993748c614a2f422748fa0dd13b272272646"


def main():
    if not __debug__:
        raise SystemExit("Use Python without -O so the checks run.")
    src = ROOT / "Scroll-Ink-Brush"
    if not all((src / f).is_file() for f in ["labels.json", "demo.json"]):
        raise SystemExit("First build the example with node start.cjs.")
    with TemporaryDirectory() as scratch:
        archive = Path(scratch) / "example.zip"
        with archive.open("xb") as stream:
            subprocess.run(["node", ZARR / "fixtures/trace-fixture.cjs", src],
                           stdout=stream, check=True)
        tree = Path(scratch) / "labels"
        subprocess.run([sys.executable, "-I", "-S", ZARR / "ink_pyramid.py", archive, tree],
                       stdout=subprocess.DEVNULL, check=True)
        verify(tree)
    print("Verified the PHerc. 139 test ZIP and 45 decoded chunks across six levels.")
    print("Temporary test labels discarded.")


if __name__ == "__main__":
    main()
