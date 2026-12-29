"""Continue a finished game with no agents: only their programs act (the owner's question, 2026-11-26).

    python tools/machine_only.py runs/astra-castle-01 [runs/...] --to 400 [--engine auto|rust|fast_sim|python] [--workers 3] [--checkpoint-secs 30]

Reads the game's last state from its journal (read only, the game is never changed), adds trader waves for the new
days exactly as an extension does (eridu/extend.py, extension 1), and plays each day via
`tools.engines.act2_api.continue_days` (defaulting to `auto`, which selects the native Rust `rust-parity-v13`
binary on `machines` runs and falls back safely to `fastsim-py-v11.1` and canonical `python-v11.1`), or with
per-day checkpoint/resume when `--checkpoint-secs S > 0` is requested.

--workers N continues N runs at once in separate processes (each city state lives in its own process and is freed
when that run is done). --checkpoint-secs S saves the state and the scores so far to <run>/machine_only.ckpt.json at
the first day boundary after every S seconds; a continuation that is killed resumes from there on the next call with
the same --to, and the file is deleted when the run finishes. machine_only.json is written atomically only when a run
is complete, so its existence still means "done".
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
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from eridu import engine as E  # noqa: E402
from eridu import extend as X  # noqa: E402
from tools.engines.act2_api import continue_days  # noqa: E402
from tools.fast_sim import FastEngine  # noqa: E402

_ORIG_OPEN_DAY = E.open_day
_ORIG_RESOLVE_DAY = E.resolve_day

MILESTONES = sorted([10 ** k for k in range(3, 13)] + [3 * 10 ** k for k in range(3, 12)])
CHECKPOINT = "machine_only.ckpt.json"


def last_state(run):
    with closing(sqlite3.connect(f"file:{(Path(run) / 'run.sqlite').resolve().as_posix()}?mode=ro", uri=True)) as db:
        day, state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    state = json.loads(state)
    if day != state["days"] or "today" in state:
        raise ValueError(f"{run}: the game is not finished (day {day} of {state['days']})")
    return state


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


def continue_alone_with_meta(run, to_days, engine="auto", checkpoint_secs=0):
    """Return full Act II continuation dict (`engine_id`, `series`, `stopped_at_ceiling`)."""
    if checkpoint_secs > 0:
        resumed = _load_checkpoint(run, to_days)
        if resumed:
            state, series, flat = resumed
        else:
            state = last_state(run)
            if to_days <= state["days"]:
                raise ValueError(f"{run}: the game already has {state['days']} days")
            X.apply(state, {"to_days": to_days, "at_day": state["day"], "traders": X.extra_traders(state, 1, to_days)})
            series, flat = {state["day"]: E.score(state)}, 0
        saved_at = time.perf_counter()
        use_fast_ckpt = (
            engine != "python"
            and E.open_day is _ORIG_OPEN_DAY
            and E.resolve_day is _ORIG_RESOLVE_DAY
        )
        if use_fast_ckpt:
            eng = FastEngine(state, collect_events=False)
            while eng.state["day"] < to_days and flat < 10:
                opened = eng.open_day()
                eng.resolve_day({seat: {} for seat in opened["today"]["awake"]})
                day = eng.state["day"]
                prev, series[day] = series[day - 1], eng.score()
                flat = flat + 1 if prev > 0 and series[day] < prev * 1.001 else 0
                due = time.perf_counter() - saved_at >= checkpoint_secs
                if due and day < to_days and flat < 10:
                    _atomic_write(
                        Path(run) / CHECKPOINT,
                        json.dumps(
                            {"to": to_days, "source": _source_key(run), "flat": flat, "series": series, "state": eng.state},
                            allow_nan=False,
                        ),
                    )
                    saved_at = time.perf_counter()
            ckpt_engine_id = "fastsim-py-v11.1-checkpoint"
        else:
            while state["day"] < to_days and flat < 10:
                opened = E.open_day(state)
                state, _ = E.resolve_day(opened, {seat: {} for seat in opened["today"]["awake"]})
                prev, series[state["day"]] = series[state["day"] - 1], E.score(state)
                flat = flat + 1 if prev > 0 and series[state["day"]] < prev * 1.001 else 0
                due = time.perf_counter() - saved_at >= checkpoint_secs
                if due and state["day"] < to_days and flat < 10:
                    _atomic_write(
                        Path(run) / CHECKPOINT,
                        json.dumps(
                            {"to": to_days, "source": _source_key(run), "flat": flat, "series": series, "state": state},
                            allow_nan=False,
                        ),
                    )
                    saved_at = time.perf_counter()
            ckpt_engine_id = "python-checkpoint"
        for leftover in [Path(run) / CHECKPOINT, *Path(run).glob(f"{CHECKPOINT}.*.tmp")]:
            leftover.unlink(missing_ok=True)
        return {"engine_id": ckpt_engine_id, "series": series, "stopped_at_ceiling": flat >= 10}

    state = last_state(run)
    if to_days <= state["days"]:
        raise ValueError(f"{run}: the game already has {state['days']} days")
    return continue_days(state, to_days, engine=engine)


def continue_alone(run, to_days, checkpoint_secs=0, engine="auto"):
    """{day: score} from the game's last day to `to_days` (or to the ceiling), with no agent changes."""
    return continue_alone_with_meta(run, to_days, engine=engine, checkpoint_secs=checkpoint_secs)["series"]


def first_days(series):
    """{milestone: first day the score reached it}."""
    hit = {}
    for day in sorted(series):
        for m in MILESTONES:
            if m not in hit and series[day] >= m:
                hit[m] = day
    return hit


def continue_and_save(run, to_days, checkpoint_secs=0, engine="auto"):
    """Continue one run, write <run>/machine_only.json (only once complete) and return the lines to print."""
    run = Path(run)
    res = continue_alone_with_meta(run, to_days, engine=engine, checkpoint_secs=checkpoint_secs)
    series = res["series"]
    payload = {
        "to": to_days,
        "engine_id": res["engine_id"],
        "stopped_at_ceiling": bool(res.get("stopped_at_ceiling", False)),
        "series": {str(k): v for k, v in sorted(series.items())},
    }
    _atomic_write(run / "machine_only.json", json.dumps(payload))
    start = min(series)
    lines = [f"{run.name}: day {start} {series[start]:,} -> day {max(series)} {series[max(series)]:,}"]
    lines += [f"  {m:>16,} on day {day}" for m, day in first_days(series).items() if day > start]
    return lines


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--to", type=int, default=400, help="continue to this day (default 400)")
    ap.add_argument(
        "--engine",
        choices=("auto", "rust", "fast_sim", "python"),
        default="auto",
        help="Act II engine arm (default: auto -> rust-parity-v13 with fast_sim fallback)",
    )
    ap.add_argument(
        "--workers",
        type=int,
        default=1,
        help="continue this many runs at once, one process each (default 1: one after another)",
    )
    ap.add_argument(
        "--checkpoint-secs",
        type=float,
        default=0,
        metavar="S",
        help="save progress to <run>/machine_only.ckpt.json every S seconds, resume from it (default off)",
    )
    args = ap.parse_args(argv)
    workers = max(1, min(args.workers, len(args.runs)))
    if workers == 1:
        for run in args.runs:
            print("\n".join(continue_and_save(run, args.to, args.checkpoint_secs, args.engine)), flush=True)
            gc.collect()
        return
    with ProcessPoolExecutor(max_workers=workers, max_tasks_per_child=1) as pool:
        futures = [
            pool.submit(continue_and_save, run, args.to, args.checkpoint_secs, args.engine) for run in args.runs
        ]
        for fut in futures:
            print("\n".join(fut.result()), flush=True)


if __name__ == "__main__":
    main()
