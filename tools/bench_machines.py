"""Full-path benchmark for E10 economic machines on this machine across seat counts (N = 20 and N = 5).

Measures the ENTIRE deterministic day path — `open_day` (cross-agent SCC signal graph + tracing), `resolve_day`
(policy execution + live cross-agent signal reads + tracing + production/consumption/close), and full JSON
round-trip — so `NODE_BUDGET_PER_DAY` (divided evenly among the N seats in the game) reflects real end-to-end cost.

Target: worst-case settlement saturation stays around 500 ms/day at any seat count (`130,000 // N` -> 6,500/seat at
N=20 and 26,000/seat at N=5).
"""

import json
import statistics
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eridu import engine as E         # noqa: E402
from eridu import machine as M        # noqa: E402
from tools.run_game import PRESETS    # noqa: E402

TARGET_MS_PER_DAY = 500.0


def machine_replies(seats, rules_per_seat=12, sigs_per_seat=10):
    """Day-1 replies that give every seat cross-agent signal chains (one N-seat cycle), selectors and policies."""
    n = len(seats)
    replies = {}
    for i, seat in enumerate(seats):
        prev_seat = seats[(i - 1) % n]
        sigs = [{"name": "base", "kind": "computed", "expr": [">=", ["stock", "bread"], 4], "initial": False}]
        for k in range(1, sigs_per_seat):
            if k == 1:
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
    return replies


def build_saturated_world(n=20, rules_per_seat=12, sigs_per_seat=10):
    """Build an N-seat world with cross-agent signal chains, a cycle, selectors, and policies on every seat."""
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    sw = dict(PRESETS["guild_halls"])
    state = E.new_state(seats, 1, days=50, switches=sw)
    state, _ = E.play_day(state, machine_replies(seats, rules_per_seat, sigs_per_seat))
    for seat in seats:
        patch = state["seat"][seat]["auto"]["machine"]["pending_patch"]
        assert len(patch["rules"]["set"]) == rules_per_seat and len(patch["signals"]["set"]) == sigs_per_seat
    return state


def build_dependency_world(n):
    """Use most of each seat's budget on possible cross-seat dependencies in an untaken branch."""
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    count = (M.seat_node_budget(n) - 1) // (n + 2)
    names = [f"input_{i}" for i in range(count)]
    signals = [{"name": name, "kind": "computed", "expr": True} for name in names]
    signals.append({"name": "reader", "kind": "computed",
                    "expr": ["if", True, True, ["count_seats", ["or", *[
                        ["sig", ["this_seat"], name] for name in names
                    ]]]]})
    state = E.new_state(seats, 1, days=50, switches=dict(PRESETS["guild_halls"]))
    # Time a fully installed graph. One day's edit allowance cannot install this whole fixture.
    machines = {seat: state["seat"][seat]["auto"]["machine"] for seat in seats}
    for seat in seats:
        patch = M.validate_signal_patch(state, seat, {"set": signals})
        M.apply_signal_patch(state, seat, patch)
    state["machine_plan"] = M.graph(state, machines, lambda n: None)
    return state


def bench_audit_replay(n=20, days=4, rules_per_seat=120, sigs_per_seat=15):
    """A full mock run (runner, journal, wakes) with saturated machines, then the audit's replay of it."""
    from eridu import bots as B
    from eridu import runner as RN
    from eridu.audit import audit

    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    day1 = machine_replies(seats, rules_per_seat, sigs_per_seat)

    class MachineBot(B.Bot):
        def __call__(self, system, prompt, keys=None):
            reply = day1[self.seat] if self.state["day"] == 1 else {}
            return reply, {"model_ids": ["bot"], "model_source": "requested"}

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "run.sqlite"
        t0 = time.perf_counter()
        final = RN.play(path, seats, 1, {s: MachineBot(s) for s in seats}, days=days, switches=dict(PRESETS["guild_halls"]))
        t1 = time.perf_counter()
        audit(path)
        assert all(len(final["seat"][s]["auto"]["machine"]["rules"]) == rules_per_seat for s in seats)
        t2 = time.perf_counter()
    print(f"N={n:2d}  mock run {(t1 - t0) * 1000 / days:7.1f} ms/day (runner, wakes, journal)   "
          f"audit replay {(t2 - t1) * 1000 / days:7.1f} ms/day over {days} days")


def bench_full_day(state, total_budget=None, trials=7):
    old_total = M.NODE_BUDGET_PER_DAY
    old_max = M.MAX_EXPR_NODES
    if total_budget is not None:
        M.NODE_BUDGET_PER_DAY = total_budget
        M.MAX_EXPR_NODES = total_budget
    try:
        n = len(state["seats"])
        per_seat = M.seat_node_budget(state)
        times = []
        nodes_total = 0
        events_count = 0
        for _ in range(trials):
            t0 = time.perf_counter()
            opened = E.open_day(state)
            closed, events = E.resolve_day(opened, {})
            json.dumps(events)
            t1 = time.perf_counter()
            times.append((t1 - t0) * 1000.0)
            nodes_total = sum(closed["seat"][s]["auto"]["machine"]["nodes_used"] for s in closed["seats"])
            events_count = len(events)
        med_ms = statistics.median(times)
        rate = (nodes_total / (med_ms / 1000.0)) if med_ms > 0 else 0.0
        print(f"N={n:2d}  per_seat={per_seat:6,}  nodes_used={nodes_total:7,}  events={events_count:5d}  "
              f"median={med_ms:6.1f} ms/day  eff_rate={rate:,.0f} nodes/s")
        return med_ms, nodes_total, rate
    finally:
        M.NODE_BUDGET_PER_DAY = old_total
        M.MAX_EXPR_NODES = old_max


def main():
    print(f"Full-path saturation at NODE_BUDGET_PER_DAY = {M.NODE_BUDGET_PER_DAY:,} (500 ms/day target):")
    heavy_20 = build_saturated_world(n=20, rules_per_seat=120, sigs_per_seat=15)
    bench_full_day(heavy_20, trials=5)
    heavy_5 = build_saturated_world(n=5, rules_per_seat=420, sigs_per_seat=20)
    bench_full_day(heavy_5, trials=5)
    print("\nN=5 saturation with cached signal reads:")
    bench_full_day(build_saturated_world(n=5, rules_per_seat=960, sigs_per_seat=20), trials=5)
    print("\nRealistic N=20 machine (10 signals + 12 rules per seat, all 20 seats active):")
    realistic = build_saturated_world(n=20, rules_per_seat=12, sigs_per_seat=10)
    bench_full_day(realistic, trials=7)
    print("\nDependency-heavy days (cross-seat reads in untaken branches):")
    for n in (20, 5):
        bench_full_day(build_dependency_world(n), trials=5)
    print("\nAudit replay of a saturated mock run (what every export and re-review repeats):")
    bench_audit_replay(n=20, days=4)


if __name__ == "__main__":
    main()
