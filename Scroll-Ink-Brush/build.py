"""Keep the original offline build command available from the source folder."""
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parent.parent
subprocess.run(["node", root / "start.cjs", "--offline"], cwd=root, check=True)
