"""Build the standalone editor. The optional viewer uses all 58 first-cohort tiles."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
src = here / "Scroll-Ink-Brush"
node = shutil.which("node")


def run(*args, stdout=None):
    subprocess.run(args, check=True, cwd=src, stdout=stdout)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", action="store_true",
                        help="Also reproduce the 58-patch interactive comparison.")
    parser.add_argument("--offline", action="store_true",
                        help="Use the previously fetched data. Fail if inputs are missing.")
    flags = parser.parse_args()
    if not node:
        raise SystemExit("Install Node.js 24 and make node available on PATH.")
    run(node, here / "start.cjs", *(["--offline"] if flags.offline else []))
    if not flags.evidence:
        return
    cache = here / "packets"
    expected = json.loads((src/"manifest.json").read_bytes())["packets"]
    if not all((cache/name).is_file() for name in expected):
        if flags.offline:
            raise SystemExit("Missing benchmark packets.")
        run(node, "prepare.cjs", cache)
    # replay.cjs checks the decoded packet SHA-256 values before processing.
    log = here/"replay.jsonl"
    with log.open("wb") as f:
        run(node, "replay.cjs", cache, stdout=f)
    run(sys.executable, "report.py", log)
    viewer = here/"Brush-Evidence.html"
    run(node, "evidence.cjs", cache, log, viewer)
    print("Viewer ready. Open Brush-Evidence.html in Chrome.")
    print("SHA-256", hashlib.sha256(viewer.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
