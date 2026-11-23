"""Export a run while it plays, for the viewer: every few seconds, snapshot the run's database (SQLite's online backup,
read-only on the live file, so the runner is never blocked) and export the snapshot.

    python tools/live_export.py runs/x          # then open the viewer at ?run=runs/x/live

The export takes a write lock on the database it reads, so it must never run on the live file itself. It stops when
the run's own final export appears (runs/x/export/observer/run_manifest.json).
"""

import shutil
import sqlite3
import sys
import tempfile
import time
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eridu import observer as O        # noqa: E402


def snapshot(src, dst):
    with closing(sqlite3.connect(f"file:{src}?mode=ro", uri=True, timeout=5)) as live, closing(sqlite3.connect(dst)) as copy:
        live.backup(copy)


def swap(observer, out):
    """Put a new export in place in one step: copy it beside the live folder, then rename. A viewer reading at that
    moment sees the old files or the new ones, never a folder half deleted (deleting and copying took seconds)."""
    fresh, old = out.with_name(out.name + ".new"), out.with_name(out.name + ".old")
    shutil.rmtree(fresh, ignore_errors=True)
    shutil.rmtree(old, ignore_errors=True)
    shutil.copytree(observer, fresh / "observer")
    if out.exists():
        out.rename(old)
    fresh.rename(out)
    shutil.rmtree(old, ignore_errors=True)


def main():
    run = Path(sys.argv[1])
    every = float(sys.argv[2]) if len(sys.argv) > 2 else 20
    out = run / "live"
    while not (run / "export" / "observer" / "run_manifest.json").exists():
        if (run / "run.sqlite").exists():
            with tempfile.TemporaryDirectory() as tmp:
                db = Path(tmp) / run.name / "run.sqlite"       # the export names the run after this folder
                db.parent.mkdir()
                try:
                    snapshot(run / "run.sqlite", db)
                    O.export(db, Path(tmp) / "export")
                    swap(Path(tmp) / "export" / "observer", out)
                    print(f"{time.strftime('%H:%M:%S')} exported", flush=True)
                except Exception as e:          # a snapshot between a day's writes can fail its audit: try again
                    print(f"{time.strftime('%H:%M:%S')} skipped: {type(e).__name__}: {e}", flush=True)
        time.sleep(every)
    swap(run / "export" / "observer", out)            # the viewer on ?run=.../live gets the last day too
    print("the run's final export exists: copied to live, stopped", flush=True)


if __name__ == "__main__":
    main()
