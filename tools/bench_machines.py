"""Full-path benchmark for E10 economic machines on this machine at N = 20.

Measures the ENTIRE deterministic day path — `open_day` (cross-agent SCC signal graph + tracing), `resolve_day`
(policy execution + live cross-agent signal reads + tracing + production/consumption/close), and full JSON
round-trip — so `NODE_BUDGET_PER_SEAT` reflects real end-to-end cost rather than expression evaluation alone.

Target: worst-case 20-agent saturation stays under 500 ms/day (~1.5-6% of an 8-35 s model call; typical non-saturated
machines stay under 20 ms/day).
"""

import json
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eridu import engine as E         # noqa: E402
from eridu import machine as M        # noqa: E402
from tools.run_game import PRESETS    # noqa: E402

TARGET_MS_PER_DAY = 500.0


def build_saturated_world(n=20, rules_per_seat=12, sigs_per_seat=10):
    """Build an N=20 world with cross-agent signal chains, a cycle, selectors, and policies on every seat."""
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    sw = dict(PRESETS["guild_halls"])
    state = E.new_state(seats, 1, days=50, switches=sw)
    replies = {}
    for i, seat in enumerate(seats):
        prev_seat = seats[(i - 1) % n]
        sigs = [{"name": "base", "kind": "computed", "expr": [">=", ["stock", "bread"], 4], "initial": False}]
        for k in range(1, sigs_per_seat):
            if k == 1:
                # Cross-agent chain (forms one 20-seat cycle on s2 to exercise SCC handling, stays True via `or`)
                sigs.append({"name": f"c{k}", "kind": "computed",
                             "expr": ["or", ["sig", f"{prev_seat}/c1"], ["sig", "base"]], "initial": True})
            else:
                sigs.append({"name": f"c{k}", "kind": "computed",
                             "expr": ["and", ["sig", f"c{k - 1}"], [">=", ["listing_avail", "bread"], 0]],
                             "initial": True})
        rules = []
        for r in range(rules_per_seat):
            rules.append({
                "name": f"rule_{r}",
                "when": ["and", ["sig", f"c{sigs_per_seat - 1}"],
                         ["exists", ["first_order", "bread"]],
                         [">=", ["count_seats", ["flag", ["this_seat"], "need-bread"]], 0]],
                "do": [["list", "bread", 2, 10]],
                "else": [["list", "timber", 1, 15]],
            })
        replies[seat] = {"settings": {"machine": {"signals": {"set": sigs}, "rules": {"set": rules}}}}
    state, _ = E.play_day(state, replies)
    return state


def bench_full_day(state, budget, trials=7):
    old_budget = M.NODE_BUDGET_PER_SEAT
    M.NODE_BUDGET_PER_SEAT = budget
    M.MAX_EXPR_NODES = budget
    try:
        times = []
        nodes_total = 0
        events_count = 0
        for _ in range(trials):
            t0 = time.perf_counter()
            opened = E.open_day(state)
            closed, events = E.resolve_day(opened, {})
            # Include JSON serialization cost (journal commit + replay)
            json.dumps(events)
            t1 = time.perf_counter()
            times.append((t1 - t0) * 1000.0)
            nodes_total = sum(closed["seat"][s]["auto"]["machine"]["nodes_used"] for s in closed["seats"])
            events_count = len(events)
        med_ms = statistics.median(times)
        rate = (nodes_total / (med_ms / 1000.0)) if med_ms > 0 else 0.0
        print(f"budget={budget:6,}/seat  nodes_used={nodes_total:7,}  events={events_count:5d}  "
              f"median={med_ms:6.1f} ms/day  eff_rate={rate:,.0f} nodes/s")
        return med_ms, nodes_total, rate
    finally:
        M.NODE_BUDGET_PER_SEAT = old_budget
        M.MAX_EXPR_NODES = old_budget


def main():
    # Build a heavy 20-agent world that truly saturates up to 12,000 nodes/seat across signals + policies + traces
    heavy = build_saturated_world(n=20, rules_per_seat=120, sigs_per_seat=15)
    print("Full-path N=20 saturation (open_day + SCC signal graph + resolve_day + policies + trace + JSON):")
    for b in (2_000, 4_000, 8_000, 12_000):
        bench_full_day(heavy, b, trials=5)
    # Realistic 20-agent world (10 signals + 12 rules per seat)
    realistic = build_saturated_world(n=20, rules_per_seat=12, sigs_per_seat=10)
    print("\nRealistic N=20 machine (10 signals + 12 rules per seat, all 20 seats active):")
    bench_full_day(realistic, M.NODE_BUDGET_PER_SEAT, trials=7)


if __name__ == "__main__":
    main()
