"""Export a playing run for the viewer without copying the export twice.

Shared by tools/live_export.py, tools/run_opus_prompt_exp.py and tools/sandbox_run.py. Each tick snapshots the live
database into a scratch folder (SQLite's online backup, read only on the live file), exports the snapshot, and puts
the export in place at `<run>/live/observer`.

The export is written into a staging folder beside `<run>/live`, on the same volume, so putting it in place is a
rename rather than a copy of the whole observer tree (hundreds of MB to GBs on large cities). If the rename fails
(another volume, or a file held open), it falls back to copying, which is what the tools did before.
"""

from __future__ import annotations

import gc
import os
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from eridu import observer as O

STAGE_PREFIX = ".live-stage-"


def snapshot(src: Path, dst: Path) -> None:
    """Online read-only SQLite backup so live exports never block the runner."""
    uri = f"file:{Path(src).resolve().as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5)) as live, closing(sqlite3.connect(dst)) as copy:
        live.backup(copy)


def committed_day(db_path: Path) -> int:
    """The last committed day of a run (head.round), read only; 0 when the database is missing or unreadable."""
    db_path = Path(db_path)
    if not db_path.exists():
        return 0
    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    try:
        with closing(sqlite3.connect(uri, uri=True, timeout=5)) as conn:
            row = conn.execute("SELECT round FROM head WHERE id = 1").fetchone()
            return int(row[0]) if row else 0
    except sqlite3.Error:
        return 0


def swap(observer: Path, out: Path, *, move: bool = False) -> None:
    """Put `observer` in place at `out/observer` in one step. A viewer reading at that moment sees the old files or
    the new ones, never a folder half deleted.

    move=True renames `observer` into place (it must be a scratch export; it is consumed). move=False copies it, for
    sources that must stay, such as the run's own final export."""
    observer, out = Path(observer), Path(out)
    fresh, old = out.with_name(out.name + ".new"), out.with_name(out.name + ".old")
    shutil.rmtree(fresh, ignore_errors=True)
    shutil.rmtree(old, ignore_errors=True)
    placed = False
    if move:
        fresh.mkdir(parents=True)
        try:
            os.rename(observer, fresh / "observer")
            placed = True
        except OSError:          # another volume (EXDEV) or a file held open: copy instead
            pass
    if not placed:
        shutil.copytree(observer, fresh / "observer", dirs_exist_ok=True)
    if out.exists():
        try:
            out.rename(old)
        except OSError:          # a reader holds a file open in the old folder: delete what can be deleted
            shutil.rmtree(out, ignore_errors=True)
    fresh.rename(out)
    shutil.rmtree(old, ignore_errors=True)


def export_live(db_src: Path, run_name: str, out: Path, *, prefix: str = "eridu-live-") -> dict:
    """Snapshot `db_src`, export the snapshot and put it in place at `out/observer`. Returns the export's report.

    The snapshot goes to the system temp folder and is deleted as soon as the export is written, before the swap, so
    the multi-GB copy and the new export are never both on disk longer than needed. The export is written beside
    `out` so the swap is a rename."""
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=STAGE_PREFIX, dir=out.parent, ignore_cleanup_errors=True) as stage:
        with tempfile.TemporaryDirectory(prefix=prefix, ignore_cleanup_errors=True) as tmp:
            db = Path(tmp) / run_name / "run.sqlite"       # the export names the run after this folder
            db.parent.mkdir(parents=True)
            snapshot(db_src, db)
            report = O.export(db, Path(stage) / "export")
        swap(Path(stage) / "export" / "observer", out, move=True)
    gc.collect()   # a city state holds reference cycles; return them before the next tick instead of at GC's leisure
    return report
