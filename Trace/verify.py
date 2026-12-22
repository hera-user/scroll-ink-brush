"""Reproduce the held-segment comparison using a pinned Scroll Ink Brush source tree."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import sys

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path, help="Path to the original Scroll-Ink-Brush folder")
parser.add_argument('out', type=Path, help="New directory for a replay and its checks")
parser.add_argument('--cached', type=Path, help="Read 67 previously rebuilt packet files without network requests")
parser.add_argument('--independent', action='store_true', help="Also check with NumPy and SciPy")
args = parser.parse_args()
src, out = args.source.resolve(), args.out.resolve()
packets = args.cached.resolve() if args.cached else out/'packets'
if not __debug__ or sys.version_info < (3, 11):
    raise SystemExit('Use Python 3.12 without -O, with assertions enabled.')
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
for file in ('lock.sha256', 'scale-lock.txt'):
    for line in (here/file).read_text(encoding='utf-8-sig').splitlines():
        expected, name = line.split()
        assert sha(here/name) == expected.lower(), name
for file, expected in [
    (src/'brush.js', '9b904780ce4c40ef560bdd7b57c1eff573f8b6e5c6dc09087bc43aed0a48d7f9'),
    (src/'replay.cjs','3a90512cf430343fa7f4597e478de281ecef3ad63c49c7bcba216dc033291d64'),
    (here/'choice.json', '149cb3b24ceaac7ef7345de1a23b5de3062753ddcba08a1b171bc359a90e6302'),
    (here/'new/manifest.json', '9c5508077132992523d6c3a68eac0500af5549082fb02b8ec148055432f3ae4d')]:
    assert sha(file) == expected, 'Check version and line endings of '+file.name
out.mkdir(parents=True,exist_ok=False)
def run(*cmd, dest=None):
    if dest:
        with dest.open('xb') as output:
            subprocess.run(cmd,cwd=here,check=True,stdout=output)
    else:
        subprocess.run(cmd,cwd=here,check=True)
manifest = here/'new/manifest.json'
log = out/'held.jsonl'
if not args.cached:
    run('node','packets.cjs',src,manifest,packets)
run('node','scale.cjs',src,manifest,packets,here/'choice.json',dest=log)
run(sys.executable,'heldout.py',manifest,log,dest=out/'held-report.txt')
report = (out/'held-report.txt').read_text(encoding='utf-8')
digest='bc6012aca59df8dcc45278c8ad3d4859ac91cbbb8788d9ef3278096b53dead18'
assert 'No-time digest '+digest in report
assert 'Gates {80: True, 56: True} Choice 56' in report
print(report.splitlines()[-2], report.splitlines()[-1], sep='\n', flush=True)
run(sys.executable, 'paired.py', log, dest=out/'paired.txt')
assert (out/'paired.txt').read_text(encoding='utf-8')==(here/'paired.txt').read_text(encoding='utf-8')
run('node','test-trace.cjs',manifest,packets,log)
run('node','motion.cjs',manifest,packets,log,dest=out/'motion.txt')
assert (out/'motion.txt').read_text(encoding='utf-8')==(here/'motion.txt').read_text(encoding='utf-8')
print("Matched the motion sensitivity check.", flush=True)
if args.independent:
    run(sys.executable,'independent.py',src,manifest,packets,log)
print("Verified the held-segment comparison.")
