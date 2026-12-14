"""Build a standalone file with standard Python and Node.js 24 libraries."""
import base64
import hashlib
import json
import subprocess
import zlib
from pathlib import Path

here = Path(__file__).resolve().parent
text = (here / "view.html.in").read_text(encoding="utf-8")
subprocess.run(["node", "check-release.cjs"], cwd=here, check=True)
for name in ("brush.js", "tiles.js", "reviews.js", "catalog.json", "demo.json", "labels.json", "app.js"):
    snippet = (here / name).read_text(encoding="utf-8")
    tag = "/*" + name.split(".")[0].upper() + "*/"
    if name == "tiles.js":
        tag = "/*FILES*/"
    if name == "demo.json":
        data = json.loads(snippet)
        tile = zlib.decompress(base64.b64decode(data["p"]))
        assert hashlib.sha256(tile).hexdigest() == data["sha"]
        catalog = json.loads((here / "catalog.json").read_text(encoding="utf-8"))
        overview = base64.b64decode(data["overview"])
        assert hashlib.sha256(overview).hexdigest() == catalog["B"]["overviewSHA256"]
    if text.count(tag) != 1 or "</script" in snippet.lower():
        raise ValueError(name)
    text = text.replace(tag, snippet.rstrip())
out = here.parent / "Scroll-Ink-Brush.html"
out.write_bytes(text.encode("utf-8"))
print(out, hashlib.sha256(out.read_bytes()).hexdigest())
