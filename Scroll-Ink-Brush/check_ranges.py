"""Optional bounded test. Two full prediction TIFFs, 34.7 MB total. No writes."""
import json, sys, subprocess, zlib
from io import BytesIO
from hashlib import sha256
from pathlib import Path
from PIL import Image

base = Path(__file__).resolve().parent
sources = json.loads((base/"catalog.json").read_bytes())
packets = json.loads((base/"manifest.json").read_bytes())["packets"]


def measure(key, directory):
    s = sources[key]
    trials = []
    for mode in (["range","full"] if key == "G" else ["full","range"]):
        process = subprocess.run(["node", str(base/"read-trial.cjs"), key, mode],
                                 capture_output=True, timeout=90)
        if process.returncode:
            raise RuntimeError(process.stderr.decode())
        result = json.loads(process.stderr)
        print(json.dumps(result), flush=True)
        trials.append(result)
        if mode == "full":
            raw = process.stdout
    assert len(raw) == s["total"] <= 26_000_000
    assert trials[0]["sha256"] == trials[1]["sha256"]
    old = Image.MAX_IMAGE_PIXELS
    try:
        # Only these pinned, bounded, single-channel inputs. Restore the
        # library's size guard even if the independent decode fails.
        Image.MAX_IMAGE_PIXELS = s["width"] * s["height"]
        with Image.open(BytesIO(raw)) as f:
            assert f.size == (s["width"],s["height"]) and f.mode == "L"
            f.load()
            count = 0
            for name, digest in packets.items():
                if not name.startswith(key+"-"):
                    continue
                _, y, x = Path(name).stem.split("-")
                x,y = int(x),int(y)
                tile = f.crop((x,y,x+1024,y+1024)).tobytes()
                if (x,y) == (s["defaultX"],s["defaultY"]):
                    assert sha256(tile).hexdigest() == trials[0]["sha256"]
                packet = zlib.decompress((directory/name).read_bytes())
                assert sha256(packet).hexdigest() == digest
                assert tile == packet[:1024**2]
                count += 1
            assert count == {"G":8,"K":17}[key]
            print(key, "whole SHA-256",sha256(raw).hexdigest(),"matched tiles",count,flush=True)
    finally:
        Image.MAX_IMAGE_PIXELS = old


if __name__ == "__main__":
    for key in "GK":
        measure(key,Path(sys.argv[1]))
