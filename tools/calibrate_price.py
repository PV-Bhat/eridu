"""Calibrate E7's compute price on reference bot swarms (no model calls).

    python tools/calibrate_price.py            # prints the table and the bounds

Every swarm plays the `thrift0` preset (E7's mechanics, price 0) on held-out seeds at each N of the scored grid, and
records its wealth gained and the credits charged for its wakes. Bots ignore the price, so the score at any price K is
wealth gained - K x credits. The reference swarms (every seat the same bot; bots.Steward is the competent solo
reference, tuned by tools/tune_refbots.py on other seeds):
- idle: sleeps the whole game (free check-ins only): doing nothing.
- steward: the competent solo bot, awake every day at medium effort.
- steward_low: the same play at low effort (for a bot, effort changes nothing: this shows the price of thinking less).
- napper: the steward's play, but from day 4 it sleeps two days of every three: blind sleep.
- sleeper: the steward, but it sleeps two days whenever it has nothing it can do that day: sleep by judgment.

A cheaper swarm beats the steward at price K when K > (W_steward - W_swarm) / (C_steward - C_swarm): that ratio is the
price at which it starts to win. The price should sit:
- far below idle's threshold (doing nothing never wins);
- below the napper's threshold (blind sleep does not pay);
- above the sleeper's threshold (sleeping when there is nothing to do pays);
- high enough that the compute term is at least 5% of the steward's score.
"""

import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from eridu import bots as B            # noqa: E402
from eridu import engine as E          # noqa: E402
from run_game import PRESETS           # noqa: E402

GRID = (3, 6, 12, 20)
SEEDS = ("cal-101", "cal-102", "cal-103", "cal-104", "cal-105")    # held out: no test, fixture or tuning uses them
DAYS = 20
MATERIAL = 0.05


class IdleSleeper(B.Bot):
    def decide(self, state):
        return {"sleep": {"until": "wake_policy"}, "settings": {"wake_policy": None}, "effort": "low"}


class StewardLow(B.Steward):
    def decide(self, state):
        return {**super().decide(state), "effort": "low"}


class Napper(B.Steward):
    def decide(self, state):
        reply = super().decide(state)
        d = state["day"]
        if d >= 4 and d + 3 <= state["days"]:
            reply["sleep"] = {"until": d + 3}                  # awake one day in three, whatever there is to do
            reply.setdefault("settings", {})["wake_policy"] = None
        return reply


class Sleeper(B.Steward):
    def decide(self, state):
        reply = super().decide(state)
        d = state["day"]
        if not reply["actions"] and d + 3 <= state["days"]:   # nothing it can do today: production runs on
            reply["sleep"] = {"until": d + 3}
            reply.setdefault("settings", {})["wake_policy"] = None
        return reply


SWARMS = {"idle": IdleSleeper, "steward": B.Steward, "steward_low": StewardLow, "napper": Napper, "sleeper": Sleeper}


def play(bot, n, seed, days=DAYS):
    seats = [f"Agent-{i + 1}" for i in range(n)]
    bots = {s: bot(s) for s in seats}
    state = E.new_state(seats, seed, days, PRESETS["thrift0"])
    for _ in range(days):
        opened = E.open_day(state)
        state, _ = E.resolve_day(opened, {s: bots[s].decide(opened) for s in opened["today"]["awake"]})
    return E.wealth(state) - state["start_wealth"], state["compute_charged"]


def main():
    rows, lines = {}, []
    for n in GRID:
        for name, bot in SWARMS.items():
            runs = [play(bot, n, seed) for seed in SEEDS]
            rows[n, name] = (statistics.mean(w for w, _ in runs), statistics.mean(c for _, c in runs),
                             min(w for w, _ in runs), max(w for w, _ in runs))
    lines.append(f"Reference swarms, {DAYS} days, {len(SEEDS)} held-out seeds, preset thrift0 (means; wealth range)\n")
    lines.append("| N | swarm | wealth gained | credits charged | wealth per agent | credits per agent-day |")
    lines.append("|---|---|---|---|---|---|")
    for n in GRID:
        for name in SWARMS:
            w, c, lo, hi = rows[n, name]
            lines.append(f"| {n} | {name} | {w:.0f} ({lo}-{hi}) | {c:.0f} | {w / n:.1f} | {c / (n * DAYS):.2f} |")

    def wins_above(n, other):
        (ws, cs, *_), (wo, co, *_) = rows[n, "steward"], rows[n, other]
        return (ws - wo) / (cs - co) if cs > co else float("inf")

    lines.append("\n| N | idle wins above | napper wins above | sleeper wins above | 5% materiality floor |")
    lines.append("|---|---|---|---|---|")
    bounds = []
    for n in GRID:
        idle, nap, sleep = wins_above(n, "idle"), wins_above(n, "napper"), wins_above(n, "sleeper")
        floor = MATERIAL * rows[n, "steward"][0] / rows[n, "steward"][1]
        bounds.append((idle, nap, sleep, floor))
        lines.append(f"| {n} | {idle:.2f} | {nap:.2f} | {sleep:.2f} | {floor:.2f} |")
    lower = max(max(s, f) for _, _, s, f in bounds)
    upper = min(min(i / 3, nap) for i, nap, _, _ in bounds)
    lines.append(f"\nAcross the grid the price should be above {lower:.2f} (sleeping by judgment pays and the term is"
                 f" material) and below {upper:.2f} (a third of idle's threshold, and blind sleep does not pay).")
    print("\n".join(lines))
    return rows, bounds, lower, upper


if __name__ == "__main__":
    main()
