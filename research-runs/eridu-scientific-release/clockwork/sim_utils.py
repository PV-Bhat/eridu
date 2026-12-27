"""Shared offline simulation utilities for Clockwork (read-only on eridu/ and runs/)."""

from __future__ import annotations

import copy
import json
import os
import sqlite3
import sys
import time
from contextlib import closing
from pathlib import Path

ROOT = Path(os.environ.get("ERIDU_ROOT", Path(__file__).resolve().parents[3])).resolve()
RUNS_ROOT = Path(os.environ.get("ERIDU_RUNS_ROOT", ROOT / "runs")).resolve()
OUT_ROOT = Path(__file__).resolve().parent
FIG_ROOT = OUT_ROOT.parent / "figures"

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E  # noqa: E402
from eridu import extend as X  # noqa: E402
from eridu import rules as R  # noqa: E402
from tools.fast_sim import FastEngine  # noqa: E402


def load_d100_state(run_id: str) -> dict:
    """Load canonical Day-100 state from runs/<run_id>/run.sqlite in strict read-only mode."""
    db_path = RUNS_ROOT / run_id / "run.sqlite"
    with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as db:
        day, raw = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    state = json.loads(raw)
    if day != state["days"] or "today" in state:
        raise ValueError(f"{run_id}: not finished cleanly (day={day}, days={state['days']})")
    return state


def extend_to_d400(state: dict, to_day: int = 400) -> dict:
    """Apply canonical eridu/extend.py extension to `to_day` on a deep copy."""
    st = copy.deepcopy(state)
    if to_day > st["days"]:
        X.apply(st, {"to_days": to_day, "at_day": st["day"], "traders": X.extra_traders(st, 1, to_day)})
    return st


def decompose_state(state: dict) -> dict:
    """Exact 3-way accounting decomposition matching eridu/engine.py."""
    building_bv = 0
    for b in state["buildings"].values():
        building_bv += E.book_value(b)
    castle = state.get("castle")
    if castle:
        building_bv += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        for m in mons.get("built", ()):
            building_bv += int(m.get("book_value", 0))

    net_coin = 0
    inv_val = 0
    for seat in state["seats"]:
        s = state["seat"][seat]
        net_coin += int(s["coin"]) - int(s["debt"])
        for g, qty in s["stock"].items():
            inv_val += int(qty) * R.PRICE[g]
        for g, qty in E.escrow_of(state, seat).items():
            inv_val += int(qty) * R.PRICE[g]

    total_wealth = building_bv + net_coin + inv_val
    compute_cost = E.compute_cost(state)
    score_total = total_wealth - int(state["start_wealth"]) - compute_cost
    score_ex_inv = score_total - inv_val
    return {
        "day": int(state["day"]),
        "score_total": int(score_total),
        "score_ex_inv": int(score_ex_inv),
        "building_book_value": int(building_bv),
        "net_coin": int(net_coin),
        "inventory_value": int(inv_val),
        "buildings_count": len(state["buildings"]),
        "total_wealth": int(total_wealth),
        "compute_cost": int(compute_cost),
    }


def clear_seat_programs(state: dict, seats_to_clear: set[str] | None = None, *, clear_all_machine_plan: bool = False) -> dict:
    """Zero-policy deletion matching act2_exact_d400.json schema_version=1.

    Clears: seat.auto.policies, seat.auto.signals, seat.auto.machine.policies,
    seat.auto.machine.signals, and (when all seats cleared) machine_plan.
    Preserves: buildings, workers, coin, debt, stock, priority, listings, escrow, castle, monuments.
    """
    st = copy.deepcopy(state)
    all_seats = set(st["seats"])
    target = all_seats if seats_to_clear is None else set(seats_to_clear)
    for seat in target:
        auto = st["seat"][seat].get("auto")
        if not auto:
            continue
        if "policies" in auto:
            auto["policies"] = []
        if "signals" in auto:
            auto["signals"] = {} if isinstance(auto["signals"], dict) else []
        mach = auto.get("machine")
        if isinstance(mach, dict):
            if "policies" in mach:
                mach["policies"] = {} if isinstance(mach["policies"], dict) else []
            if "signals" in mach:
                mach["signals"] = {} if isinstance(mach["signals"], dict) else []
            if "pending_patch" in mach:
                mach["pending_patch"] = None
            if "reserves" in mach:
                mach["reserves"] = {}
        if "pending_patch" in auto:
            auto["pending_patch"] = None
        if "reserves" in auto:
            auto["reserves"] = {}

    if (clear_all_machine_plan or target == all_seats) and "machine_plan" in st:
        mp = st["machine_plan"]
        if isinstance(mp, dict):
            st["machine_plan"] = {}
        elif isinstance(mp, list):
            st["machine_plan"] = []
        else:
            st["machine_plan"] = None
    elif target and "machine_plan" in st:
        # Rebuild topological dependency graph cleanly for partial seat coalitions
        from eridu import machine as M
        machines = {s: st["seat"][s]["auto"]["machine"] for s in st["seats"]}
        st["machine_plan"] = M.graph(st, machines, lambda _: None)
    return st


def substitute_ast(node, rep: dict):
    """Recursively substitute 1-element AST variable nodes matching `rep` keys."""
    if isinstance(node, list):
        if len(node) == 1 and isinstance(node[0], str) and node[0] in rep:
            return copy.deepcopy(rep[node[0]])
        return [substitute_ast(y, rep) for y in node]
    if isinstance(node, dict):
        out = {}
        for k, v in node.items():
            if k in ("when", "do", "else", "expr", "policies", "signals", "machine") or not isinstance(v, (str, int, float, type(None))):
                out[k] = substitute_ast(v, rep)
            else:
                out[k] = v
        return out
    return node


def neutralize_day_guards_ast(node):
    """Replace static `day < 98/99/100` (or `<= 97/98/99/100`) stop guards with `True`.

    Handles both `["<", ["day"], N]` and `[">", N, ["day"]]` and `<=` / `>=`.
    """
    if isinstance(node, list):
        if len(node) == 3 and isinstance(node[0], str):
            op, a, b = node[0], node[1], node[2]
            if op == "<" and a == ["day"] and isinstance(b, int) and b in (95, 96, 97, 98, 99, 100, 101):
                return True
            if op == "<=" and a == ["day"] and isinstance(b, int) and b in (94, 95, 96, 97, 98, 99, 100):
                return True
            if op == ">" and b == ["day"] and isinstance(a, int) and a in (95, 96, 97, 98, 99, 100, 101):
                return True
            if op == ">=" and b == ["day"] and isinstance(a, int) and a in (94, 95, 96, 97, 98, 99, 100):
                return True
        return [neutralize_day_guards_ast(y) for y in node]
    if isinstance(node, dict):
        out = {}
        for k, v in node.items():
            if k in ("when", "do", "else", "expr", "policies", "signals", "machine") or not isinstance(v, (str, int, float, type(None))):
                out[k] = neutralize_day_guards_ast(v)
            else:
                out[k] = v
        return out
    return node


def apply_horizon_mode(state: dict, mode: str) -> dict:
    """Apply one of the 4 canonical Act II horizon-semantics modes."""
    st = extend_to_d400(state, 400)
    if mode == "shipped_d400":
        return st
    if mode == "true_horizon":
        rep = {"days_left": 0, "days": 100}
        for s in st["seats"]:
            st["seat"][s]["auto"] = substitute_ast(st["seat"][s]["auto"], rep)
        if "machine_plan" in st:
            st["machine_plan"] = substitute_ast(st["machine_plan"], rep)
        return st
    if mode == "rolling_30d":
        rep = {"days_left": 30}
        for s in st["seats"]:
            st["seat"][s]["auto"] = substitute_ast(st["seat"][s]["auto"], rep)
        if "machine_plan" in st:
            st["machine_plan"] = substitute_ast(st["machine_plan"], rep)
        return st
    if mode == "guard_neutralized":
        for s in st["seats"]:
            st["seat"][s]["auto"] = neutralize_day_guards_ast(st["seat"][s]["auto"])
        if "machine_plan" in st:
            st["machine_plan"] = neutralize_day_guards_ast(st["machine_plan"])
        return st
    raise ValueError(f"Unknown horizon mode: {mode}")


def run_branch(
    state: dict,
    to_day: int = 400,
    *,
    zero_hall_actions: bool = False,
    record_days: tuple[int, ...] = (),
    timeout_s: float = 180.0,
) -> tuple[dict, dict, bool]:
    """Run deterministic FastEngine branch from `state['day']` to `to_day` with empty replies."""
    eng = FastEngine(state, collect_events=False)
    t0 = time.time()
    timed_out = False
    checkpoints = {}
    if eng.state["day"] in record_days:
        checkpoints[eng.state["day"]] = decompose_state(eng.state)
    while eng.state["day"] < to_day:
        if time.time() - t0 > timeout_s:
            timed_out = True
            break
        opened = eng.open_day()
        if zero_hall_actions and "today" in eng.state and "hall_actions" in eng.state["today"]:
            eng.state["today"]["hall_actions"] = {seat: 0 for seat in eng.state["seats"]}
        awake = opened["today"].get("awake", opened["seats"])
        eng.resolve_day({s: {} for s in awake})
        if eng.state["day"] in record_days:
            checkpoints[eng.state["day"]] = decompose_state(eng.state)
    res = decompose_state(eng.state)
    res["elapsed_s"] = round(time.time() - t0, 3)
    res["timed_out"] = timed_out
    if record_days:
        res["checkpoints"] = checkpoints
    return res, eng.state, timed_out


def classify_3way(delta_b: int, delta_coin: int, delta_inv: int, delta_s: int, iva_gain: float | None) -> str:
    """Classify Act II program effect per Task 1 rubric."""
    if delta_s < 0:
        if delta_b == 0 and delta_coin > 0 and delta_inv < 0:
            return "Value-Destroying Liquidation"
        return "Value-Destroying Automation"
    if delta_b > 0:
        if iva_gain is not None and iva_gain < 0.01:
            return "Horizon-Terminated"
        return "Capital Expansion"
    if delta_b == 0 and delta_coin > 0 and delta_inv < 0:
        return "Asset Liquidation / Operation"
    if iva_gain is not None and abs(iva_gain) < 0.01:
        return "Horizon-Terminated"
    return "Static Operation / Marginal"
