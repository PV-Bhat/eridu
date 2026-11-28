"""Barebones machine-only continuation: the engine's own day functions, no runner, journal, prompts or export.
Reads a finished game's last state (read only), adds the extension's trader waves as eridu/extend.py does, and
plays days with every agent answering no change. Prints the first day each milestone is reached and stops at
the ceiling (growth under 0.1% a day for 10 days) or at max_days.
    python milestones.py <repo> <run_dir> <max_days> [check_day check_score]
"""
import json, math, sqlite3, sys, time
from contextlib import closing
from pathlib import Path
REPO, RUN, TO = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3])
sys.path.insert(0, str(REPO))
from eridu import engine as E, extend as X  # noqa: E402
with closing(sqlite3.connect(f"file:{(RUN / 'run.sqlite').resolve().as_posix()}?mode=ro", uri=True)) as c:
    state = json.loads(c.execute("select state from head").fetchone()[0])
start_day = state["day"]
X.apply(state, {"to_days": TO, "at_day": start_day, "traders": X.extra_traders(state, 1, TO)})
MILESTONES = [10 ** k for k in range(3, 13)] + [3 * 10 ** k for k in range(3, 12)]
MILESTONES.sort()
hit, flat, prev, t0 = {}, 0, E.score(state), time.time()
print(f"{RUN.name}: day {start_day} score {prev:,}")
series = {start_day: prev}
hit.update({m: "before" for m in MILESTONES if prev >= m})
while state["day"] < TO:
    opened = E.open_day(state)
    state, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
    sc = E.score(state); series[state["day"]] = sc
    for m in MILESTONES:
        if m not in hit and sc >= m:
            hit[m] = state["day"]; print(f"  {m:>16,} on day {state['day']}  ({time.time()-t0:.0f}s)", flush=True)
    if len(sys.argv) > 5 and state["day"] == int(sys.argv[4]):
        print("  CHECK", "PASS" if sc == int(sys.argv[5]) else f"FAIL {sc}")
    flat = flat + 1 if prev > 0 and sc < prev * 1.001 else 0
    prev = sc
    if state["day"] % 25 == 0:
        print(f"  day {state['day']}: {sc:,}  buildings {len(state['buildings']):,}  ({time.time()-t0:.0f}s)", flush=True)
    if flat >= 10:
        print(f"  ceiling: growth under 0.1%/day for 10 days, day {state['day']}, score {sc:,}"); break
json.dump(series, open(Path(sys.argv[0]).parent / f"series-{RUN.name}.json", "w"))
