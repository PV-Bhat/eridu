"""Calibrate E7's compute price on reference bot swarms (no model calls).

    python tools/calibrate_price.py            # prints the table and the bounds, writes docs/run-notes/price-calibration.md

Every swarm plays the `thrift0` preset (E7's mechanics, price 0) on held-out seeds at each N of the scored grid, and
records its wealth gained and the credits charged for its wakes. Bots ignore the price, so the score at any price K is
wealth gained - K x credits. The reference swarms (every seat the same bot):
- idle: sleeps the whole game (free check-ins only): doing nothing.
- builder: plays its own chains by hand, awake every day at medium effort.
- builder_low: the same play at low effort (for a bot, effort changes nothing: this shows the price of thinking less).
- napper: the builder's play, but from day 4 it sleeps two days of every three, with no policies: blind sleep.

Bounds (per N, over seeds):
- idle never wins: K < (W_builder - W_idle) / (C_builder - C_idle), the value of activity per credit.
- blind sleep does not pay: K < (W_builder - W_napper) / (C_builder - C_napper), the value a blind sleeper gives up per
  credit it saves. Above it, sleeping without structure beats staying awake.
- the price matters: the compute term is at least 5% of the builder's score.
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
SEEDS = ("cal-101", "cal-102", "cal-103", "cal-104", "cal-105")    # held out: no test or fixture uses them
DAYS = 20
MATERIAL = 0.05


class IdleSleeper(B.Bot):
    def decide(self, state):
        return {"sleep": {"until": "rule"}, "settings": {"wake_rule": None}, "effort": "low"}


class BuilderLow(B.Builder):
    def decide(self, state):
        return {**super().decide(state), "effort": "low"}


class Napper(B.Builder):
    def decide(self, state):
        reply = super().decide(state)
        d = state["day"]
        if d >= 4 and d + 3 <= state["days"]:
            reply["sleep"] = {"until": d + 3}                  # awake one day in three
            reply.setdefault("settings", {})["wake_rule"] = None
        return reply


SWARMS = {"idle": IdleSleeper, "builder": B.Builder, "builder_low": BuilderLow, "napper": Napper}


def play(bot, n, seed):
    seats = [f"Agent-{i + 1}" for i in range(n)]
    bots = {s: bot(s) for s in seats}
    state = E.new_state(seats, seed, DAYS, PRESETS["thrift0"])
    for _ in range(DAYS):
        opened = E.open_day(state)
        replies = {s: bots[s].decide(opened) for s in opened["today"]["awake"]}
        state, _ = E.resolve_day(opened, replies)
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
    lines.append("\n| N | idle bound (value per credit of activity) | blind-sleep bound | 5% materiality floor |")
    lines.append("|---|---|---|---|")
    bounds = []
    for n in GRID:
        wb, cb, *_ = rows[n, "builder"]
        wi, ci, *_ = rows[n, "idle"]
        wn, cn, *_ = rows[n, "napper"]
        idle = (wb - wi) / (cb - ci) if cb > ci else float("inf")
        blind = (wb - wn) / (cb - cn) if cb > cn else float("inf")
        floor = MATERIAL * wb / cb if cb else 0.0             # K x credits >= 5% of the builder's wealth gained
        bounds.append((idle, blind, floor))
        lines.append(f"| {n} | {idle:.2f} | {blind:.2f} | {floor:.2f} |")
    upper = min(min(i, b) for i, b, _ in bounds)
    lower = max(f for *_, f in bounds)
    lines.append(f"\nAcross the grid: the price must stay below {upper:.2f} (idle never wins, blind sleep does not pay) "
                 f"and reach {lower:.2f} for the compute term to be at least {MATERIAL:.0%} of the builder's score.")
    text = "\n".join(lines)
    print(text)
    return rows, bounds, upper, lower


if __name__ == "__main__":
    main()
