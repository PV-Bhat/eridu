"""Continue a finished game with no agents: only their programs act (the owner's question, 2026-11-26).

    python tools/machine_only.py runs/astra-castle-01 [runs/...] --to 400

Reads the game's last state from its journal (read only, the game is never changed), adds trader waves for the new
days exactly as an extension does (eridu/extend.py, extension 1), and plays each day with the engine's own day
functions. Every awake agent answers with no change, as the Idle bot does, so policies, production, consumption and
the close run as in a real game. No runner, journal, prompts or export: a 300-day continuation of a 5,000-building
city takes under 2 minutes. Checked against the full runner with Idle bots: the same score on day 110 (1,847,748 for
astra-castle-01).

Prints the first day the score reaches each milestone (1k, 3k, 10k, 30k, ...) and writes the day-by-day score to
<run>/machine_only.json. Stops early at a ceiling (growth under 0.1% a day for 10 days). A game can be continued
only with the engine code that played it.

    python tools/machine_only.py runs/a runs/b runs/c --to 400 --workers 3 --checkpoint-secs 30

--workers N continues N runs at once in separate processes (each city state lives in its own process and is freed
when that run is done). --checkpoint-secs S saves the state and the scores so far to <run>/machine_only.ckpt.json at
the first day boundary after every S seconds (time, not days: a 20-agent city takes ~20 s a day, a small one under
1 s); a continuation that is killed (a timeout, a closed terminal) resumes from there on the next call with the same
--to, and the file is deleted when the run finishes. machine_only.json is written only when a run is complete, so
its existence still means "done".
"""

import argparse
import gc
import json
import os
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from eridu import engine as E, extend as X  # noqa: E402

MILESTONES = sorted([10 ** k for k in range(3, 13)] + [3 * 10 ** k for k in range(3, 12)])


def last_state(run):
    with closing(sqlite3.connect(f"file:{(Path(run) / 'run.sqlite').resolve().as_posix()}?mode=ro", uri=True)) as db:
        day, state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    state = json.loads(state)
    if day != state["days"] or "today" in state:
        raise ValueError(f"{run}: the game is not finished (day {day} of {state['days']})")
    return state


CHECKPOINT = "machine_only.ckpt.json"


def _atomic_write(path, text):
    """Write a file in one step (temp file beside it, then rename): a kill mid-write leaves the old file or none."""
    path = Path(path)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _source_key(run):
    """What a checkpoint was made from: a changed or replayed journal makes an old checkpoint invalid."""
    st = (Path(run) / "run.sqlite").stat()
    return [st.st_size, st.st_mtime_ns]


def _load_checkpoint(run, to_days):
    """(state, series, flat) saved by an interrupted continuation of this run to the same day, or None."""
    try:
        saved = json.loads((Path(run) / CHECKPOINT).read_text(encoding="utf-8"))
        if saved.get("to") != to_days or saved.get("source") != _source_key(run):
            return None
        return saved["state"], {int(d): s for d, s in saved["series"].items()}, int(saved["flat"])
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


def continue_alone(run, to_days, checkpoint_secs=0):
    """{day: score} from the game's last day to `to_days` (or to the ceiling), with no agent changes.

    With checkpoint_secs=S > 0 the state is saved to <run>/machine_only.ckpt.json at the first day boundary after
    every S seconds, and a saved continuation of this run to the same `to_days` is resumed instead of starting over;
    the file is removed at the end.
    """
    resumed = _load_checkpoint(run, to_days) if checkpoint_secs > 0 else None
    if resumed:
        state, series, flat = resumed
    else:
        state = last_state(run)
        if to_days <= state["days"]:
            raise ValueError(f"{run}: the game already has {state['days']} days")
        X.apply(state, {"to_days": to_days, "at_day": state["day"], "traders": X.extra_traders(state, 1, to_days)})
        series, flat = {state["day"]: E.score(state)}, 0
    saved_at = time.monotonic()
    while state["day"] < to_days and flat < 10:
        opened = E.open_day(state)
        state, _ = E.resolve_day(opened, {seat: {} for seat in opened["today"]["awake"]})
        prev, series[state["day"]] = series[state["day"] - 1], E.score(state)
        flat = flat + 1 if prev > 0 and series[state["day"]] < prev * 1.001 else 0
        due = checkpoint_secs > 0 and time.monotonic() - saved_at >= checkpoint_secs
        if due and state["day"] < to_days and flat < 10:
            _atomic_write(Path(run) / CHECKPOINT, json.dumps(
                {"to": to_days, "source": _source_key(run), "flat": flat, "series": series, "state": state},
                allow_nan=False))
            saved_at = time.monotonic()
    if checkpoint_secs > 0:
        for leftover in [Path(run) / CHECKPOINT, *Path(run).glob(f"{CHECKPOINT}.*.tmp")]:   # .tmp: killed mid-write
            leftover.unlink(missing_ok=True)
    return series


def first_days(series):
    """{milestone: first day the score reached it}."""
    hit = {}
    for day in sorted(series):
        for m in MILESTONES:
            if m not in hit and series[day] >= m:
                hit[m] = day
    return hit


def continue_and_save(run, to_days, checkpoint_secs=0):
    """Continue one run, write <run>/machine_only.json (only once complete) and return the lines to print."""
    run = Path(run)
    series = continue_alone(run, to_days, checkpoint_secs)
    _atomic_write(run / "machine_only.json", json.dumps({"to": to_days, "series": series}))
    start = min(series)
    lines = [f"{run.name}: day {start} {series[start]:,} -> day {max(series)} {series[max(series)]:,}"]
    lines += [f"  {m:>16,} on day {day}" for m, day in first_days(series).items() if day > start]
    return lines


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--to", type=int, default=400, help="continue to this day (default 400)")
    ap.add_argument("--workers", type=int, default=1,
                    help="continue this many runs at once, one process each (default 1: one after another)")
    ap.add_argument("--checkpoint-secs", type=float, default=0, metavar="S",
                    help="save progress to <run>/machine_only.ckpt.json every S seconds, resume from it (default off)")
    args = ap.parse_args()
    workers = max(1, min(args.workers, len(args.runs)))
    if workers == 1:
        for run in args.runs:
            print("\n".join(continue_and_save(run, args.to, args.checkpoint_secs)), flush=True)
            gc.collect()                  # a big city's state is hundreds of MB of objects: free it before the next
        return
    with ProcessPoolExecutor(max_workers=workers, max_tasks_per_child=1) as pool:
        futures = [pool.submit(continue_and_save, run, args.to, args.checkpoint_secs) for run in args.runs]
        for fut in futures:               # print in the order given, as one after another does
            print("\n".join(fut.result()), flush=True)


if __name__ == "__main__":
    main()
