"""Tune the Steward reference bot's build plan by hill climbing on training seeds (no model calls).

    python tools/tune_refbots.py [iterations]

The objective is the mean wealth gained per agent over the training seeds at N = 6 and 12, 20 days, preset thrift0
(price 0; the Steward ignores the price). The calibration seeds in tools/calibrate_price.py are never used here.
Prints the best plan, to be copied into eridu/bots.py (Steward.PLAN).
"""

import random
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from eridu import bots as B            # noqa: E402
from eridu import engine as E          # noqa: E402
from eridu import rules as R           # noqa: E402
from run_game import PRESETS           # noqa: E402

TRAIN = ("train-1", "train-2", "train-3")
SIZES = (6, 12)
DAYS = 20
KINDS = R.BUILDING_TYPES + ("house",)
STEPS = [("build", k) for k in KINDS] + [("upgrade", k, lvl) for k in KINDS for lvl in (2, 3)]


def play(plan, n, seed):
    seats = [f"Agent-{i + 1}" for i in range(n)]
    bots = {s: B.Steward(s, plan) for s in seats}
    state = E.new_state(seats, seed, DAYS, PRESETS["thrift0"])
    for _ in range(DAYS):
        opened = E.open_day(state)
        state, _ = E.resolve_day(opened, {s: bots[s].decide(opened) for s in opened["today"]["awake"]})
    return (E.wealth(state) - state["start_wealth"]) / n


def score(plan):
    return statistics.mean(play(plan, n, seed) for n in SIZES for seed in TRAIN)


def mutate(plan, rng):
    plan = list(plan)
    move = rng.choice(("insert", "delete", "swap", "replace"))
    if move == "insert" or not plan:
        plan.insert(rng.randrange(len(plan) + 1), rng.choice(STEPS))
    elif move == "delete":
        plan.pop(rng.randrange(len(plan)))
    elif move == "swap" and len(plan) > 1:
        i = rng.randrange(len(plan) - 1)
        plan[i], plan[i + 1] = plan[i + 1], plan[i]
    else:
        plan[rng.randrange(len(plan))] = rng.choice(STEPS)
    return tuple(plan)


def main(iterations=400, seed=7):
    rng = random.Random(seed)
    best, best_score = B.Steward.PLAN, score(B.Steward.PLAN)
    print(f"start {best_score:.1f} per agent")
    for i in range(iterations):
        cand = mutate(best, rng)
        for _ in range(rng.randrange(3)):                     # sometimes a bigger jump
            cand = mutate(cand, rng)
        s = score(cand)
        if s > best_score:
            best, best_score = cand, s
            print(f"{i}: {best_score:.1f} per agent ({len(best)} steps)", flush=True)
    print("\nPLAN = (" + ",\n        ".join(repr(s) for s in best) + ")")
    print(f"score {best_score:.1f} per agent on the training seeds")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 400)
