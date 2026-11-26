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
"""

import argparse
import json
import sqlite3
import sys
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


def continue_alone(run, to_days):
    """{day: score} from the game's last day to `to_days` (or to the ceiling), with no agent changes."""
    state = last_state(run)
    if to_days <= state["days"]:
        raise ValueError(f"{run}: the game already has {state['days']} days")
    X.apply(state, {"to_days": to_days, "at_day": state["day"], "traders": X.extra_traders(state, 1, to_days)})
    series, flat = {state["day"]: E.score(state)}, 0
    while state["day"] < to_days:
        opened = E.open_day(state)
        state, _ = E.resolve_day(opened, {seat: {} for seat in opened["today"]["awake"]})
        prev, series[state["day"]] = series[state["day"] - 1], E.score(state)
        flat = flat + 1 if prev > 0 and series[state["day"]] < prev * 1.001 else 0
        if flat >= 10:
            break
    return series


def first_days(series):
    """{milestone: first day the score reached it}."""
    hit = {}
    for day in sorted(series):
        for m in MILESTONES:
            if m not in hit and series[day] >= m:
                hit[m] = day
    return hit


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--to", type=int, default=400, help="continue to this day (default 400)")
    args = ap.parse_args()
    for run in args.runs:
        series = continue_alone(run, args.to)
        (run / "machine_only.json").write_text(json.dumps({"to": args.to, "series": series}))
        start = min(series)
        print(f"{run.name}: day {start} {series[start]:,} -> day {max(series)} {series[max(series)]:,}")
        for m, day in first_days(series).items():
            if day > start:
                print(f"  {m:>16,} on day {day}")


if __name__ == "__main__":
    main()
