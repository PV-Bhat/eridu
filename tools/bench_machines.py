"""Measure the real E10 expression evaluator on this machine to derive NODE_BUDGET_PER_SEAT.

Usage:
    python tools/bench_machines.py

Measures three realistic/worst-case workloads on a 20-agent settlement:
1. Pure arithmetic/logic expression tree (deep & wide).
2. State-read & selector-heavy expression (orders, traders, listings, messages, seat loops).
3. Full 20-agent evaluation pass (simulating 20 seats each hitting the per-seat budget).

Target: worst-case 20-agent evaluation for one day stays under 200 ms (~2.5% of an 8 s model call, ~0.6% of a 35 s
call), while realistic 20-agent machines stay well under 25 ms/day.
"""

import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eridu import automation as A     # noqa: E402
from eridu import engine as E         # noqa: E402
from eridu import machine as M        # noqa: E402


def make_state(n=20):
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    sw = {**A.SWITCHES, "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True,
          "compute": True, "transfers": True, "routing": True, "traders": "waves", "thrift": True,
          "value_first": True}
    s = E.new_state(seats, 1, days=50, switches=sw)
    for i, seat in enumerate(seats):
        s["seat"][seat]["listings"]["bread"] = {"remaining": 10 + i, "keep": 2}
        s["seat"][seat]["auto"]["flags"]["need-cloth"] = {"raised": i % 3 == 0, "version": 1}
    return E.open_day(s)


def build_arith_expr(depth=100):
    expr = ["stock", "bread"]
    for i in range(depth):
        expr = ["+", expr, ["min", i, ["stock", "timber"]]]
    return ["and", [">=", expr, 0], ["==", ["%", expr, 7], ["%", expr, 7]]]


def build_selector_expr():
    return [
        "and",
        ["exists", ["first_order", "bread"]],
        ["or",
         ["trader_open", "cloth"],
         [">=", ["listing_avail", "bread"], 1]],
        ["exists", ["first_seat", ["flag", ["this_seat"], "need-cloth"]]],
        [">=", ["min", ["-", ["stock", "bread"], ["house_need", "bread"]],
                ["order_needs", ["first_order", "bread"], "bread"]], 0],
    ]


def bench_expr(label, expr, state, rounds=500):
    M.validate_expr(expr)
    times, nodes_per = [], 0
    for _ in range(rounds):
        ctx = M.EvalContext(state, "Agent-1", budget=10_000_000)
        t0 = time.perf_counter()
        M.evaluate(expr, ctx)
        t1 = time.perf_counter()
        times.append(t1 - t0)
        nodes_per = ctx.nodes_used
    med = statistics.median(times)
    rate = nodes_per / med
    print(f"{label:28s}  nodes={nodes_per:5d}  median={med * 1e6:7.1f} us  rate={rate:,.0f} nodes/s")
    return rate


def bench_20_agents(state, expr, budget_per_seat, trials=15):
    times = []
    for _ in range(trials):
        t0 = time.perf_counter()
        for seat in state["seats"]:
            ctx = M.EvalContext(state, seat, budget=budget_per_seat)
            while True:
                try:
                    M.evaluate(expr, ctx)
                except M.BudgetExceeded:
                    break
        times.append(time.perf_counter() - t0)
    med_ms = statistics.median(times) * 1000
    print(f"20-agent saturation (budget={budget_per_seat:,}/seat): median={med_ms:.2f} ms/day "
          f"(50-day replay ~ {med_ms * 50 / 1000:.2f} s)")
    return med_ms


def main():
    state = make_state(20)
    r_arith = bench_expr("arithmetic/logic tree", build_arith_expr(80), state, rounds=300)
    r_sel = bench_expr("state+selector+seat_loop", build_selector_expr(), state, rounds=300)
    worst_rate = min(r_arith, r_sel)
    # Target <= 200 ms per day across 20 agents at 100% saturation (= 10 ms/agent) -> round down to clean thousand
    raw = int(worst_rate * 0.200 / 20)
    suggested = max(1_000, (raw // 1_000) * 1_000)
    print(f"\nWorst-case rate: {worst_rate:,.0f} nodes/s -> target <=200 ms/day @ N=20 => {suggested:,} nodes/seat/day")
    bench_20_agents(state, build_selector_expr(), suggested)
    bench_20_agents(state, build_arith_expr(80), suggested)


if __name__ == "__main__":
    main()
