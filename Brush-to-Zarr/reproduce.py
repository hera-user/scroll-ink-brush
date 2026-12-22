"""Exercise the converter on mechanical test ZIPs in a temporary directory."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from ink_pyramid import convert

def run(*args,log=None):
    if log is None:
        subprocess.run(args,check=True)
    else:
        with log.open('xb') as f:
            subprocess.run(args,check=True,stdout=f)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base',type=Path,help='Path to the pinned base source folder containing batch.cjs')
    parser.add_argument('packets',type=Path,help='Existing G and J packets from prepare.cjs')
    parser.add_argument('results',type=Path,help='New folder for logs, kept after data cleanup')
    parser.add_argument('--timings',action='store_true',help='Run all three repetitions including the extra controls')
    parser.add_argument('--villa',type=Path,help='Local Git repository containing the pinned revision')
    parser.add_argument('--windows',type=Path,help='Existing CT window cache for --villa')
    parser.add_argument('--consumer',action='store_true',help='Also use the independently prepared JS reader')
    args=parser.parse_args()
    if not __debug__:raise SystemExit('Tests require assertions, run without -O')
    src=args.base.resolve()
    here=Path(__file__).resolve().parent
    output=args.results.resolve()
    output.mkdir()
    py=sys.executable
    run(py,here/'test_export.py')
    with TemporaryDirectory(dir=output) as temp:
        scratch=Path(temp)
        pairs=scratch/'pairs'
        trees=scratch/'trees'
        pairs.mkdir()
        for key in ('G','J'):
            for mode in ('overlay','extend'):
                run('node',src/'batch.cjs','--worker',args.packets.resolve(),key,mode,pairs)
        run('node',here/'fixtures/trace-fixture.cjs',src,log=pairs/'B-trace.zip')
        if args.timings:
            run(py,here/'benchmark.py',pairs,trees,log=output/'perf.jsonl')
            run(py,here/'benchmark.py','--report',output/'perf.jsonl',log=output/'perf.txt')
            run(py,here/'alternatives.py',pairs,log=output/'alt.jsonl')
            run(py,here/'alternatives.py','--report',output/'alt.jsonl',output/'perf.jsonl',log=output/'alt.txt')
        else:
            trees.mkdir()
            for f in sorted(pairs.glob('*.zip')):
                for mode in ('whole','middle'):
                    convert(f,trees/(f.stem+'-'+mode),plain=mode=='whole')
                    print('Converted',f.stem,mode,flush=True)
        report=output/'fidelity.log'
        run(py,here/'check_arrays.py',src,pairs,trees,log=report)
        assert report.read_text()==(here/'fidelity.log').read_text()
        if args.consumer:
            run('node',here/'consumer/read.mjs',trees,report,log=output/'consumer.log')
            assert 'Zarrita verified 5399 written chunks and 72 sparse reads.' in (output/'consumer.log').read_text()
        if args.villa:
            windows=args.windows or scratch/'windows'
            if not args.windows:
                run(py,here/'fetch_windows.py',src,windows)
            run(py,here/'upstream_probe.py',args.villa,pairs,trees,windows,log=output/'upstream.log')
            assert (output/'upstream.log').read_text()==(here/'upstream-checked.log').read_text()
    print('Reproduced all selected checks. Discarded the mechanical fixtures and retained the reports.')

if __name__=='__main__':main()
