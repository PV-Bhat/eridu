"""Export a run while it plays, for the viewer: every few seconds, snapshot the run's database (SQLite's online backup,
read-only on the live file, so the runner is never blocked) and export the snapshot.

    python tools/live_export.py runs/x          # then open the viewer at ?run=runs/x/live

The export takes a write lock on the database it reads, so it must never run on the live file itself. A tick whose
committed day has not moved since the last export does nothing: the snapshot and export of a multi-GB database cost
seconds and GBs of writes, and would produce the same files. It stops when the run's own final export appears
(runs/x/export/observer/run_manifest.json).
"""

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.live_swap import committed_day, export_live, swap   # noqa: E402


def main():
    run = Path(sys.argv[1])
    every = float(sys.argv[2]) if len(sys.argv) > 2 else 20
    out = run / "live"
    last_day = None
    while not (run / "export" / "observer" / "run_manifest.json").exists():
        if (run / "run.sqlite").exists():
            day = committed_day(run / "run.sqlite")
            if day != last_day:
                try:
                    export_live(run / "run.sqlite", run.name, out)
                    last_day = day
                    print(f"{time.strftime('%H:%M:%S')} exported day {day}", flush=True)
                except Exception as e:          # a snapshot between a day's writes can fail its audit: try again
                    print(f"{time.strftime('%H:%M:%S')} skipped: {type(e).__name__}: {e}", flush=True)
        time.sleep(every)
    swap(run / "export" / "observer", out)            # the viewer on ?run=.../live gets the last day too
    print("the run's final export exists: copied to live, stopped", flush=True)


if __name__ == "__main__":
    main()
