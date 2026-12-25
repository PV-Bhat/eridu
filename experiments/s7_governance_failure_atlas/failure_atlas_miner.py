#!/usr/bin/env python3
"""Exhaustive Civilization Failure Mode & Coordination Pathology Miner for Open Eridu.

Pure-Python standard-library diagnostic miner scanning ALL 199 complete frontier runs
(cross-checked against docs/eridu-v11-corpus.json and eridu-all-runs-corpus.json) via
read-only SQLite connections (`?mode=ro`) to `runs/*/run.sqlite`, plus all 40 exact-BF16
Stage B 9B `policyonly` runs (`runs/stage_b_policyonly/stage_b_policyonly_report.json`).

Catalogs and quantifies six institutional failure pathologies with exact
`(run_id, day, event_id)` provenance:
  - Category 1: Shared-project simultaneous over-delivery collisions
  - Category 2: Monument and policy refusal storms
  - Category 3: Raw-extractor starvation and `keep=0` market/trader drainage
  - Category 4: Hardcoded day-horizon guards
  - Category 5: Debt traps and negative ex-inventory wealth spirals (incl. Stage B 9B)
  - Category 6: Always-false dead signals and unpulled Library rules (reuse wall)

Strictly read-only over all simulation archives. Zero modifications to `eridu/` or
`docs/eridu-v11-corpus.json`. Deterministic output across repeated executions.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
from statistics import mean, median
import sys
from typing import Any


SCHEMA_VERSION = "eridu-failure-atlas-1.0"

# Canonical frozen E-11 reference prices and production topology (from eridu/rules.py).
GOOD_PRICE: dict[str, int] = {
    "grain": 1,
    "flax": 1,
    "timber": 1,
    "clay": 1,
    "bread": 3,
    "cloth": 3,
    "bricks": 3,
    "furniture": 3,
    "wine": 6,
    "coin": 1,
}

RAW_GOODS: tuple[str, ...] = ("grain", "flax", "timber", "clay")
EXTRACTOR_TO_GOOD: dict[str, str] = {
    "farm": "grain",
    "flax field": "flax",
    "woodlot": "timber",
    "clay pit": "clay",
}
GOOD_TO_EXTRACTOR: dict[str, str] = {v: k for k, v in EXTRACTOR_TO_GOOD.items()}
PROCESSOR_INPUTS: dict[str, tuple[str, ...]] = {
    "bakery": ("grain",),
    "weavery": ("flax",),
    "kiln": ("clay",),
    "joinery": ("timber",),
    "winery": ("grain", "furniture"),
}
SLOTS_BY_LEVEL: dict[int, int] = {0: 0, 1: 2, 2: 4, 3: 6}
RATE_BY_LEVEL: dict[int, int] = {0: 0, 1: 2, 2: 3, 3: 4}
MONUMENT_TARGETS: frozenset[str] = frozenset(
    {"market", "tavern", "town hall", "church", "temple", "watchtower", "great house"}
)

# Shared-project exhaustion / contention refusal patterns in E-11 engine.py.
SHARED_PROJECT_REFUSAL_MARKERS: tuple[str, ...] = (
    "needs no more",
    "project needs",
    "no open order",
    "already complete",
    "already built",
    "already at level",
    "castle is complete",
    "castle needs no more",
    "is not open",
)

LIBRARY_ENTRY_RE = re.compile(
    r"(Agent-\d+/[sp]\d+)\s+\(([^,]+),\s+(signal|policy)\s+by\s+(Agent-\d+),\s+(\d+)\s+importer"
)

# Single-pass SQLite event filter using fast prefix matching on JSON `{"type": "..."}`.
FAST_EVENTS_SQL = """
SELECT round, ordinal, record
FROM events
WHERE substr(record, 1, 38) LIKE '{"type": "action_refused"%'
   OR substr(record, 1, 38) LIKE '{"type": "action_applied"%'
   OR substr(record, 1, 38) LIKE '{"type": "policy_fired"%'
   OR substr(record, 1, 38) LIKE '{"type": "monument_%'
   OR substr(record, 1, 38) LIKE '{"type": "castle_%'
   OR substr(record, 1, 38) LIKE '{"type": "commission_%'
   OR substr(record, 1, 38) LIKE '{"type": "signal_evaluated"%'
   OR substr(record, 1, 38) LIKE '{"type": "library_%'
   OR substr(record, 1, 38) LIKE '{"type": "listing_changed"%'
   OR substr(record, 1, 38) LIKE '{"type": "building_placed"%'
   OR substr(record, 1, 38) LIKE '{"type": "trader_sale"%'
   OR substr(record, 1, 38) LIKE '{"type": "day_committed"%'
ORDER BY round, ordinal
"""


def default_repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def default_corpus_all_path(repo_root: Path) -> Path:
    env = os.environ.get("ERIDU_ALL_CORPUS")
    if env:
        return Path(env)
    return repo_root.parent / "Eridu" / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json"


def open_sqlite_ro(db_path: Path) -> sqlite3.Connection:
    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    return sqlite3.connect(uri, uri=True)


def eid_sort_key(eid: str) -> tuple[int, int]:
    """Numeric sort key for canonical observer event IDs (`d{day}:e{ordinal}`)."""
    m = re.match(r"^d(\d+):e(\d+)$", str(eid))
    if m:
        return (int(m.group(1)), int(m.group(2)))
    return (10**9, 10**9)


def parse_deliver_action(action_str: str) -> tuple[str, str, int] | None:
    """Parse `deliver <target> <good> <qty>` handling multi-word targets (`town hall`, `great house`)."""
    if not isinstance(action_str, str):
        return None
    parts = action_str.strip().split()
    if len(parts) < 4 or parts[0].lower() != "deliver":
        return None
    qty_s = parts[-1]
    if not qty_s.isdigit():
        return None
    good = parts[-2].lower()
    if good not in GOOD_PRICE:
        return None
    target = " ".join(parts[1:-2]).strip().lower()
    if not target:
        return None
    return target, good, int(qty_s)


def classify_deliver_target(target: str) -> str:
    t = target.strip().lower()
    if t == "castle":
        return "castle"
    if t in MONUMENT_TARGETS:
        return "monument"
    if re.match(r"^o\d+$", t):
        return "order"
    return "other"


def is_shared_project_refusal(action_str: str, reason_str: str) -> bool:
    if not isinstance(action_str, str) or not action_str.strip().lower().startswith("deliver "):
        return False
    low = (reason_str or "").lower()
    return any(m in low for m in SHARED_PROJECT_REFUSAL_MARKERS)


def classify_refusal_bucket(action_str: str, reason_str: str) -> str:
    act = (action_str or "").strip().lower()
    low = (reason_str or "").lower()
    if act.startswith("deliver ") and any(m in low for m in SHARED_PROJECT_REFUSAL_MARKERS):
        parsed = parse_deliver_action(action_str)
        if parsed and classify_deliver_target(parsed[0]) == "monument":
            return "monument_collision"
        if parsed and classify_deliver_target(parsed[0]) == "castle":
            return "castle_collision"
        if parsed and classify_deliver_target(parsed[0]) == "order":
            return "order_collision"
        return "shared_project_collision"
    if "listing" in low or act.startswith("take "):
        return "listing_or_trade"
    if "buys no more" in low or "trader" in low or act.startswith("sell "):
        return "trader_or_pilgrim"
    if "not enough" in low or "debt" in low or "coin" in low or "reserve" in low:
        return "affordability_or_debt"
    if "no allowance" in low or "no actions" in low:
        return "no_actions"
    return "other"


def _contains_expr_head(node: Any, head: str) -> bool:
    if isinstance(node, list):
        if node and node[0] == head:
            return True
        return any(_contains_expr_head(x, head) for x in node)
    if isinstance(node, dict):
        return any(_contains_expr_head(v, head) for v in node.values())
    return False


def _extract_build_and_upgrade_targets(node: Any, builds: set[str], upgrades: set[str], list_keep0: list[dict[str, Any]]) -> None:
    if isinstance(node, list) and node:
        op = node[0]
        if op == "build" and len(node) >= 2 and isinstance(node[1], str):
            builds.add(node[1].strip().lower())
        elif op == "upgrade" and len(node) >= 2:
            if isinstance(node[1], str):
                upgrades.add(node[1].strip().lower())
            else:
                upgrades.add("dynamic")
        elif op == "buildings" and len(node) >= 2 and isinstance(node[1], str):
            upgrades.add(node[1].strip().lower())
        elif op == "list" and len(node) >= 4:
            good = node[1] if isinstance(node[1], str) else "dynamic"
            keep_expr = node[3]
            if keep_expr == 0:
                list_keep0.append({"good": good, "mode": "literal_zero"})
            elif isinstance(keep_expr, list) and keep_expr and keep_expr[0] == "if":
                # Check if either branch evaluates to literal 0
                if (len(keep_expr) >= 3 and keep_expr[2] == 0) or (len(keep_expr) >= 4 and keep_expr[3] == 0):
                    list_keep0.append({"good": good, "mode": "conditional_zero"})
        for child in node:
            _extract_build_and_upgrade_targets(child, builds, upgrades, list_keep0)
    elif isinstance(node, dict):
        for v in node.values():
            _extract_build_and_upgrade_targets(v, builds, upgrades, list_keep0)


def _detect_zero_keep_drain_patterns(pol: dict[str, Any]) -> dict[str, Any]:
    """Detect zero-keep market/trader/order drainage AST idioms inside a Day-100 policy."""
    js = json.dumps(pol, separators=(",", ":"))
    has_sell = '["sell",' in js
    has_deliver = '["deliver",' in js
    has_days_left_zero_flush = (
        '["if",["==",["days_left"],0],0,' in js
        or '["if",["<=",["days_left"],1],0,' in js
        or '["if",["==",["day"],100],0,' in js
    )
    # Raw-blind net-need keep=0 pattern (e.g., neon-solo-01-b p4/p9: max(0, house_need - 24*count_ge(proc, 3)))
    has_raw_blind_zero_keep = (
        '["max",0,["-",["house_need",' in js and '["count_ge",' in js
    )
    return {
        "has_sell": has_sell,
        "has_deliver": has_deliver,
        "has_days_left_zero_flush": has_days_left_zero_flush and (has_sell or has_deliver),
        "has_raw_blind_zero_keep": has_raw_blind_zero_keep and (has_sell or has_deliver),
    }


def _collect_horizon_guards(
    node: Any,
    in_build_branch: bool = False,
    in_upgrade_branch: bool = False,
    in_priority_branch: bool = False,
) -> list[dict[str, Any]]:
    """Recursively collect all `day` and `days_left` comparisons inside an E-10 AST."""
    found: list[dict[str, Any]] = []
    if isinstance(node, list) and node:
        op = node[0]
        # Track if this `if` node guards build/upgrade/priority statements in its branches.
        if op == "if" and len(node) >= 3:
            cond = node[1]
            then_branch = node[2]
            else_branch = node[3] if len(node) >= 4 else []
            b_flag = in_build_branch or _contains_expr_head(then_branch, "build")
            u_flag = in_upgrade_branch or _contains_expr_head(then_branch, "upgrade")
            p_flag = in_priority_branch or _contains_expr_head(then_branch, "priority") or _contains_expr_head(else_branch, "priority")
            found.extend(_collect_horizon_guards(cond, b_flag, u_flag, p_flag))
            found.extend(_collect_horizon_guards(then_branch, in_build_branch, in_upgrade_branch, in_priority_branch))
            if else_branch:
                found.extend(_collect_horizon_guards(else_branch, in_build_branch, in_upgrade_branch, in_priority_branch))
            return found

        if op in ("<=", "<", ">=", ">", "==", "!=") and len(node) == 3:
            lhs, rhs = node[1], node[2]
            # Normalize `["day"] op K` or `K op ["day"]`
            if lhs == ["day"] and isinstance(rhs, int) and not isinstance(rhs, bool):
                found.append(
                    {
                        "kind": "day",
                        "op": op,
                        "threshold": rhs,
                        "act2_lethal_lockout": op in ("<=", "<") and rhs <= 100,
                        "act2_stuck_trigger": op in (">=", ">") and rhs <= 100,
                        "day100_equality": op == "==" and rhs == 100,
                        "guards_build": in_build_branch,
                        "guards_upgrade": in_upgrade_branch,
                        "guards_priority": in_priority_branch,
                    }
                )
                return found
            if rhs == ["day"] and isinstance(lhs, int) and not isinstance(lhs, bool):
                flip = {"<=": ">=", "<": ">", ">=": "<=", ">": "<", "==": "==", "!=": "!="}[op]
                found.append(
                    {
                        "kind": "day",
                        "op": flip,
                        "threshold": lhs,
                        "act2_lethal_lockout": flip in ("<=", "<") and lhs <= 100,
                        "act2_stuck_trigger": flip in (">=", ">") and lhs <= 100,
                        "day100_equality": flip == "==" and lhs == 100,
                        "guards_build": in_build_branch,
                        "guards_upgrade": in_upgrade_branch,
                        "guards_priority": in_priority_branch,
                    }
                )
                return found
            if lhs == ["days_left"] and isinstance(rhs, int) and not isinstance(rhs, bool):
                found.append(
                    {
                        "kind": "days_left",
                        "op": op,
                        "threshold": rhs,
                        "act2_lethal_lockout": False,
                        "act2_stuck_trigger": False,
                        "day100_equality": op in ("==", "<=") and rhs == 0,
                        "guards_build": in_build_branch,
                        "guards_upgrade": in_upgrade_branch,
                        "guards_priority": in_priority_branch,
                    }
                )
                return found
            if rhs == ["days_left"] and isinstance(lhs, int) and not isinstance(lhs, bool):
                flip = {"<=": ">=", "<": ">", ">=": "<=", ">": "<", "==": "==", "!=": "!="}[op]
                found.append(
                    {
                        "kind": "days_left",
                        "op": flip,
                        "threshold": lhs,
                        "act2_lethal_lockout": False,
                        "act2_stuck_trigger": False,
                        "day100_equality": flip in ("==", "<=") and lhs == 0,
                        "guards_build": in_build_branch,
                        "guards_upgrade": in_upgrade_branch,
                        "guards_priority": in_priority_branch,
                    }
                )
                return found

        for child in node:
            found.extend(_collect_horizon_guards(child, in_build_branch, in_upgrade_branch, in_priority_branch))
    elif isinstance(node, dict):
        for v in node.values():
            found.extend(_collect_horizon_guards(v, in_build_branch, in_upgrade_branch, in_priority_branch))
    return found


def compute_state_wealth(state: dict[str, Any]) -> dict[str, Any]:
    """Compute exact score, wealth, inventory value, ex-inventory wealth, and debt from head state."""
    seats = state["seats"]
    seat_map = state["seat"]
    buildings = state["buildings"]
    total_coin = 0
    total_debt = 0
    total_stock_val = 0
    total_escrow_val = 0
    total_bld_val = 0
    seats_in_debt: list[dict[str, Any]] = []
    raw_stock_totals: Counter[str] = Counter()
    all_stock_totals: Counter[str] = Counter()
    active_listings_keep0: list[dict[str, Any]] = []

    escrow_by_seat: dict[str, Counter[str]] = {s: Counter() for s in seats}
    for o in (state.get("orders") or {}).values():
        if o.get("status") == "open":
            for s, bag in (o.get("escrow") or {}).items():
                for g, q in bag.items():
                    escrow_by_seat[s][g] += int(q)
    castle = state.get("castle") or {}
    for s, bag in (castle.get("escrow") or {}).items():
        for g, q in bag.items():
            escrow_by_seat[s][g] += int(q)
    mons = state.get("monuments") or {}
    for proj in (mons.get("projects") or {}).values():
        for s, bag in (proj.get("escrow") or {}).items():
            for g, q in bag.items():
                escrow_by_seat[s][g] += int(q)

    bld_val_by_seat: Counter[str] = Counter()
    bld_count_by_type: Counter[str] = Counter()
    bld_cap_by_type: Counter[str] = Counter()
    for b in buildings.values():
        owner = b["owner"]
        btype = b["type"]
        lvl = int(b.get("level", 0))
        bv = sum(int(q) * GOOD_PRICE[g] for g, q in (b.get("paid") or {}).items())
        bld_val_by_seat[owner] += bv
        total_bld_val += bv
        bld_count_by_type[btype] += 1
        if btype != "house":
            bld_cap_by_type[btype] += SLOTS_BY_LEVEL.get(lvl, 0) * RATE_BY_LEVEL.get(lvl, 0)

    for s in seats:
        so = seat_map[s]
        coin = int(so.get("coin", 0))
        debt = int(so.get("debt", 0))
        total_coin += coin
        total_debt += debt
        if debt > 0:
            seats_in_debt.append({"seat": s, "debt": debt, "coin": coin})
        for g, q in (so.get("stock") or {}).items():
            qi = int(q)
            all_stock_totals[g] += qi
            if g in RAW_GOODS:
                raw_stock_totals[g] += qi
            total_stock_val += qi * GOOD_PRICE[g]
        for g, q in escrow_by_seat[s].items():
            total_escrow_val += int(q) * GOOD_PRICE[g]
        for g, lst in (so.get("listings") or {}).items():
            if int(lst.get("remaining", 0)) > 0 and int(lst.get("keep", 0)) == 0:
                active_listings_keep0.append(
                    {"seat": s, "good": g, "remaining": int(lst["remaining"]), "keep": 0}
                )

    castle_bv = int(castle.get("book_value", 0))
    mon_bv = sum(int(m.get("book_value", 0)) for m in (mons.get("built") or ()))
    total_wealth = total_coin - total_debt + total_stock_val + total_escrow_val + total_bld_val + castle_bv + mon_bv
    start_wealth = int(state.get("start_wealth", 0))
    sw = state.get("switches") or {}
    compute_cost = int(sw.get("compute_price") or 0) * int(state.get("compute_charged", 0)) if sw.get("thrift") else 0
    score = total_wealth - start_wealth - compute_cost
    ex_inv = score - total_stock_val

    return {
        "score": score,
        "wealth": total_wealth,
        "start_wealth": start_wealth,
        "inventory_value": total_stock_val,
        "ex_inv_wealth": ex_inv,
        "total_coin": total_coin,
        "total_debt": total_debt,
        "seats_in_debt": seats_in_debt,
        "buildings_total": len(buildings),
        "buildings_by_type": dict(sorted(bld_count_by_type.items())),
        "capacity_by_type": dict(sorted(bld_cap_by_type.items())),
        "raw_stock": {g: int(raw_stock_totals[g]) for g in RAW_GOODS},
        "all_stock": dict(sorted(all_stock_totals.items())),
        "active_listings_keep0": active_listings_keep0,
    }


def scan_library_attempts_only(db_path: Path, seat_count: int) -> dict[str, Any]:
    """Fast attempts-only scan for foreign Library exposures (`LIBRARY: ...` lines in accepted wakes)."""
    if seat_count < 2 or not db_path.is_file():
        return {
            "exposed_wakes": 0,
            "exposed_seats": [],
            "foreign_entries_exposed": [],
            "import_reply_attempts": 0,
            "first_exposed_day": None,
            "last_exposed_day": None,
        }
    con = open_sqlite_ro(db_path)
    try:
        rows = con.execute(
            "SELECT day, seat, prompt, reply FROM attempts "
            "WHERE accepted = 1 AND prompt LIKE '%LIBRARY: %' AND prompt NOT LIKE '%LIBRARY: none%' "
            "ORDER BY day, seat"
        ).fetchall()
    finally:
        con.close()

    exposed_wakes = 0
    exposed_seats: set[str] = set()
    foreign_entries: set[str] = set()
    import_reply_attempts = 0
    first_day: int | None = None
    last_day: int | None = None

    for day, seat, prompt, reply in rows:
        if not prompt:
            continue
        lib_line = ""
        for line in prompt.splitlines():
            if line.startswith("LIBRARY: "):
                lib_line = line
                break
        if not lib_line or lib_line == "LIBRARY: none":
            continue
        has_foreign = False
        for m in LIBRARY_ENTRY_RE.finditer(lib_line):
            entry_ref, _ename, _ekind, author, _imp_cnt = m.groups()
            if author != seat:
                has_foreign = True
                foreign_entries.add(entry_ref)
        if has_foreign:
            exposed_wakes += 1
            exposed_seats.add(seat)
            if first_day is None or day < first_day:
                first_day = int(day)
            if last_day is None or day > last_day:
                last_day = int(day)
            if reply and '"import"' in reply:
                # Confirm genuine JSON machine import directive (handles optional ```json fences)
                try:
                    raw_r = reply.strip()
                    brace_idx = raw_r.find("{")
                    parsed = json.JSONDecoder().raw_decode(raw_r, brace_idx)[0] if brace_idx >= 0 else None
                    mach_edit = ((parsed.get("settings") or {}).get("machine") or {}) if isinstance(parsed, dict) else {}
                    for bucket in ("policies", "signals"):
                        bval = mach_edit.get(bucket) or {}
                        if isinstance(bval, dict) and any(
                            isinstance(item, dict) and "import" in item
                            for item in (bval.get("set") or [])
                        ):
                            import_reply_attempts += 1
                            break
                except Exception:
                    pass

    return {
        "exposed_wakes": exposed_wakes,
        "exposed_seats": sorted(exposed_seats),
        "foreign_entries_exposed": sorted(foreign_entries),
        "import_reply_attempts": import_reply_attempts,
        "first_exposed_day": first_day,
        "last_exposed_day": last_day,
    }


def _find_upkeep_debt_provenance(db_path: Path, day: int, target_seat: str | None) -> dict[str, Any] | None:
    """Targeted 1-day lookup to capture exact upkeep `resource_flow` and `day_committed` event IDs."""
    if day < 1 or not db_path.is_file():
        return None
    con = open_sqlite_ro(db_path)
    try:
        rows = con.execute(
            "SELECT ordinal, record FROM events WHERE round = ? "
            "AND (substr(record, 1, 38) LIKE '{\"type\": \"resource_flow\"%' "
            "     OR substr(record, 1, 38) LIKE '{\"type\": \"day_committed\"%') "
            "ORDER BY ordinal",
            (day,),
        ).fetchall()
    finally:
        con.close()

    last_upkeep_eid: str | None = None
    last_upkeep_seat: str | None = None
    last_upkeep_qty: int = 0
    day_commit_eid: str | None = None
    for ord_, rec_s in rows:
        rec = json.loads(rec_s)
        t = rec.get("type")
        out = (rec.get("outcome") or {}).get("data") or {}
        eid = out.get("eid") or f"d{day}:e{ord_ + 1}"
        data = out.get("data") or {}
        if t == "resource_flow" and data.get("cause") == "upkeep":
            seat = rec.get("seat")
            if target_seat is None or seat == target_seat:
                last_upkeep_eid = eid
                last_upkeep_seat = seat
                last_upkeep_qty = int(data.get("qty", 0))
        elif t == "day_committed":
            day_commit_eid = eid
    if last_upkeep_eid or day_commit_eid:
        return {
            "day": day,
            "seat": last_upkeep_seat or target_seat,
            "upkeep_eid": last_upkeep_eid,
            "upkeep_qty": last_upkeep_qty,
            "day_committed_eid": day_commit_eid,
        }
    return None


def mine_single_run(task: dict[str, Any]) -> dict[str, Any]:
    """Single-pass read-only SQLite + metadata miner for one 100-day civilization run."""
    run_id = task["name"]
    db_path = Path(task["db_path"])
    runs_root = Path(task["runs_root"])
    model = task["model"]
    lab = task["lab"]
    n_agents = int(task["n"])
    seed = str(task["seed"])
    framing = task.get("prompt_framing", "standard")
    afterlife = task.get("afterlife")

    con = open_sqlite_ro(db_path)
    try:
        head_row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if head_row is None:
            raise RuntimeError(f"Missing head row in {db_path}")
        head_round, config_s, state_s = head_row
        config = json.loads(config_s)
        state = json.loads(state_s)

        # ---- Day-100 state & AST diagnostics ----
        wealth_info = compute_state_wealth(state)

        d100_policies_count = 0
        d100_signals_count = 0
        d100_build_targets_all: set[str] = set()
        d100_build_targets_by_seat: dict[str, list[str]] = {}
        unbalanced_build_seats: list[dict[str, Any]] = []
        keep0_list_policies: list[dict[str, Any]] = []
        keep0_drain_policies: list[dict[str, Any]] = []

        horizon_abs_lockouts: list[dict[str, Any]] = []
        horizon_abs_endgame: list[dict[str, Any]] = []
        horizon_rel_days_left: list[dict[str, Any]] = []
        hard_disabled_policies: list[dict[str, Any]] = []

        for seat in sorted(state["seats"]):
            mach = (state["seat"][seat].get("auto") or {}).get("machine") or {}
            pols = mach.get("policies") or {}
            sigs = mach.get("signals") or {}
            d100_policies_count += len(pols)
            d100_signals_count += len(sigs)

            seat_builds: set[str] = set()
            seat_upgrades: set[str] = set()
            for pid, p in sorted(pols.items()):
                pname = str(p.get("name", pid))
                p_builds: set[str] = set()
                p_upgrades: set[str] = set()
                p_list_k0: list[dict[str, Any]] = []
                _extract_build_and_upgrade_targets(p.get("do"), p_builds, p_upgrades, p_list_k0)
                _extract_build_and_upgrade_targets(p.get("else"), p_builds, p_upgrades, p_list_k0)
                seat_builds |= p_builds
                seat_upgrades |= p_upgrades
                d100_build_targets_all |= p_builds

                for lk0 in p_list_k0:
                    keep0_list_policies.append(
                        {"seat": seat, "policy_id": pid, "policy_name": pname, **lk0}
                    )

                drain = _detect_zero_keep_drain_patterns(p)
                if drain["has_days_left_zero_flush"] or drain["has_raw_blind_zero_keep"]:
                    keep0_drain_policies.append(
                        {
                            "seat": seat,
                            "policy_id": pid,
                            "policy_name": pname,
                            "days_left_zero_flush": drain["has_days_left_zero_flush"],
                            "raw_blind_zero_keep": drain["has_raw_blind_zero_keep"],
                        }
                    )

                if p.get("when") is False:
                    hard_disabled_policies.append({"seat": seat, "policy_id": pid, "policy_name": pname})

                pol_has_build = bool(p_builds)
                pol_has_upgrade = bool(p_upgrades)
                pol_has_prio = _contains_expr_head(p.get("do"), "priority") or _contains_expr_head(
                    p.get("else"), "priority"
                )
                w_guards = _collect_horizon_guards(
                    p.get("when"),
                    in_build_branch=pol_has_build,
                    in_upgrade_branch=pol_has_upgrade,
                    in_priority_branch=pol_has_prio,
                )
                d_guards = _collect_horizon_guards(p.get("do")) + _collect_horizon_guards(p.get("else"))
                for scope, g_list in (("when", w_guards), ("body", d_guards)):
                    for g in g_list:
                        entry = {
                            "seat": seat,
                            "item_type": "policy",
                            "item_id": pid,
                            "item_name": pname,
                            "scope": scope,
                            **g,
                        }
                        if g["kind"] == "day" and g["act2_lethal_lockout"]:
                            horizon_abs_lockouts.append(entry)
                        elif g["kind"] == "day" and (g["act2_stuck_trigger"] or g["day100_equality"]):
                            horizon_abs_endgame.append(entry)
                        elif g["kind"] == "days_left":
                            horizon_rel_days_left.append(entry)

            for sid, s in sorted(sigs.items()):
                sname = str(s.get("name", sid))
                for g in _collect_horizon_guards(s.get("expr")):
                    entry = {
                        "seat": seat,
                        "item_type": "signal",
                        "item_id": sid,
                        "item_name": sname,
                        "scope": "expr",
                        **g,
                    }
                    if g["kind"] == "day" and g["act2_lethal_lockout"]:
                        horizon_abs_lockouts.append(entry)
                    elif g["kind"] == "day" and (g["act2_stuck_trigger"] or g["day100_equality"]):
                        horizon_abs_endgame.append(entry)
                    elif g["kind"] == "days_left":
                        horizon_rel_days_left.append(entry)

            if seat_builds:
                d100_build_targets_by_seat[seat] = sorted(seat_builds)
                missing_extractors: list[str] = []
                if "house" in seat_builds:
                    for req_ext in ("farm", "flax field", "woodlot"):
                        if req_ext not in seat_builds:
                            missing_extractors.append(req_ext)
                for proc, inputs in PROCESSOR_INPUTS.items():
                    if proc in seat_builds:
                        for inp in inputs:
                            ext = GOOD_TO_EXTRACTOR.get(inp)
                            if ext and ext not in seat_builds and ext not in missing_extractors:
                                missing_extractors.append(ext)
                if missing_extractors:
                    unbalanced_build_seats.append(
                        {
                            "seat": seat,
                            "build_targets": sorted(seat_builds),
                            "missing_upstream_extractors": sorted(set(missing_extractors)),
                        }
                    )

        # Check Day-100 capacity imbalance & raw stock starvation
        cap = wealth_info["capacity_by_type"]
        raw_st = wealth_info["raw_stock"]
        chain_deficits: list[dict[str, Any]] = []
        for proc, ext, raw_g in (
            ("bakery", "farm", "grain"),
            ("weavery", "flax field", "flax"),
            ("kiln", "clay pit", "clay"),
            ("joinery", "woodlot", "timber"),
        ):
            p_cap = cap.get(proc, 0) + (cap.get("winery", 0) if raw_g == "grain" else 0)
            e_cap = cap.get(ext, 0)
            if p_cap > e_cap and (p_cap - e_cap >= 12 or raw_st[raw_g] <= 40):
                chain_deficits.append(
                    {
                        "raw_good": raw_g,
                        "extractor": ext,
                        "processor": proc,
                        "extractor_max_output": e_cap,
                        "processor_max_demand": p_cap,
                        "deficit_per_day": p_cap - e_cap,
                        "d100_raw_stock": raw_st[raw_g],
                    }
                )

        # ---- Single-pass SQLite events scan ----
        # Category 1 accumulators
        slot_successes: dict[tuple[int, str, str], list[dict[str, Any]]] = defaultdict(list)
        slot_refusals: dict[tuple[int, str, str], list[dict[str, Any]]] = defaultdict(list)
        completions_by_day_target: dict[tuple[int, str], str] = {}
        partial_fill_clamps = 0
        partial_clamp_excess_units = 0
        sample_partial_clamp_eids: list[dict[str, Any]] = []
        commissions_expired = 0
        commissions_settled = 0

        # Category 2 accumulators
        total_action_refused = 0
        charged_action_refused = 0
        refusal_buckets: Counter[str] = Counter()
        day_manual_refusals: dict[int, dict[str, Any]] = {}
        total_policy_fired = 0
        policy_outcomes: Counter[str] = Counter()
        day_policy_refusals: dict[int, dict[str, Any]] = {}

        # Category 3 accumulators
        keep0_listing_events: list[dict[str, Any]] = []
        d100_trader_sales: list[dict[str, Any]] = []

        # Category 4 accumulators
        builds_by_day: Counter[int] = Counter()
        policy_builds_by_day: Counter[int] = Counter()
        last_build_event: dict[str, Any] | None = None
        last_policy_build_by_seat: dict[str, dict[str, Any]] = {}
        d94_policy_builds: list[dict[str, Any]] = []

        # Category 5 accumulators
        afford_or_debt_refusals = 0
        first_afford_refusal: dict[str, Any] | None = None

        # Category 6 accumulators
        sig_stats: dict[tuple[str, str], dict[str, Any]] = {}
        library_events: list[dict[str, Any]] = []
        library_event_counts: Counter[str] = Counter()
        published_entries_ever: set[str] = set()
        imported_entries_ever: set[str] = set()

        for rnd, ord_, rec_s in con.execute(FAST_EVENTS_SQL):
            rec = json.loads(rec_s)
            etype = rec.get("type")
            seat = rec.get("seat")
            out = (rec.get("outcome") or {}).get("data") or {}
            eid = out.get("eid") or f"d{rnd}:e{ord_ + 1}"
            phase = out.get("phase") or ""
            data = out.get("data") or {}

            if etype == "action_refused":
                total_action_refused += 1
                charged = bool(data.get("charged"))
                if charged:
                    charged_action_refused += 1
                act_s = str(data.get("action") or "")
                reason_s = str(data.get("reason") or "")
                bkt = classify_refusal_bucket(act_s, reason_s)
                refusal_buckets[bkt] += 1

                if bkt == "affordability_or_debt":
                    afford_or_debt_refusals += 1
                    if first_afford_refusal is None:
                        first_afford_refusal = {
                            "day": rnd,
                            "eid": eid,
                            "seat": seat,
                            "action": act_s,
                            "reason": reason_s,
                        }

                dm = day_manual_refusals.get(rnd)
                if dm is None:
                    dm = {
                        "day": rnd,
                        "count": 0,
                        "charged": 0,
                        "monument_refusals": 0,
                        "monument_excess_units": 0,
                        "monument_excess_ref_value": 0,
                        "seats": set(),
                        "monument_seats": set(),
                        "first_eid": eid,
                        "last_eid": eid,
                        "first_monument_eid": None,
                        "last_monument_eid": None,
                        "reasons": Counter(),
                        "monument_slots": Counter(),
                    }
                    day_manual_refusals[rnd] = dm
                dm["count"] += 1
                if charged:
                    dm["charged"] += 1
                if seat:
                    dm["seats"].add(seat)
                dm["last_eid"] = eid
                dm["reasons"][reason_s] += 1

                if is_shared_project_refusal(act_s, reason_s):
                    parsed = parse_deliver_action(act_s)
                    if parsed:
                        tgt, good, qty = parsed
                        slot_refusals[(rnd, tgt, good)].append(
                            {
                                "eid": eid,
                                "seat": seat,
                                "qty": qty,
                                "charged": charged,
                                "source": "manual",
                                "reason": reason_s,
                                "action": act_s,
                            }
                        )
                        if classify_deliver_target(tgt) == "monument":
                            dm["monument_refusals"] += 1
                            dm["monument_excess_units"] += qty
                            dm["monument_excess_ref_value"] += qty * GOOD_PRICE[good]
                            if seat:
                                dm["monument_seats"].add(seat)
                            if dm["first_monument_eid"] is None:
                                dm["first_monument_eid"] = eid
                            dm["last_monument_eid"] = eid
                            dm["monument_slots"][f"{tgt}:{good}"] += 1

            elif etype == "action_applied":
                act_s = str(data.get("action") or "")
                res_s = str(data.get("result") or "")
                if act_s.startswith("deliver ") and "(asked " in res_s:
                    parsed = parse_deliver_action(act_s)
                    m_fill = re.search(r"deliver\s+(\d+)\s+", res_s)
                    if parsed and m_fill:
                        filled = int(m_fill.group(1))
                        asked = parsed[2]
                        if asked > filled:
                            partial_fill_clamps += 1
                            partial_clamp_excess_units += asked - filled
                            if len(sample_partial_clamp_eids) < 5:
                                sample_partial_clamp_eids.append(
                                    {
                                        "day": rnd,
                                        "eid": eid,
                                        "seat": seat,
                                        "target": parsed[0],
                                        "good": parsed[1],
                                        "asked": asked,
                                        "filled": filled,
                                    }
                                )

            elif etype == "policy_fired":
                total_policy_fired += 1
                outcome = str(data.get("outcome") or "unknown")
                policy_outcomes[outcome] += 1
                if outcome == "refused":
                    act_s = str(data.get("action") or "")
                    reason_s = str(data.get("reason") or "")
                    pol_id = str(data.get("policy") or "")
                    dp = day_policy_refusals.get(rnd)
                    if dp is None:
                        dp = {
                            "day": rnd,
                            "count": 0,
                            "seats": set(),
                            "policies": Counter(),
                            "reasons": Counter(),
                            "first_eid": eid,
                            "last_eid": eid,
                            "sample_eids": [],
                        }
                        day_policy_refusals[rnd] = dp
                    dp["count"] += 1
                    if seat:
                        dp["seats"].add(seat)
                    if pol_id:
                        pol_ref = pol_id if "/" in pol_id else (f"{seat}/{pol_id}" if seat else pol_id)
                        dp["policies"][pol_ref] += 1
                    dp["reasons"][reason_s] += 1
                    dp["last_eid"] = eid
                    if len(dp["sample_eids"]) < 6:
                        dp["sample_eids"].append(eid)

                    if is_shared_project_refusal(act_s, reason_s):
                        parsed = parse_deliver_action(act_s)
                        if parsed:
                            tgt, good, qty = parsed
                            slot_refusals[(rnd, tgt, good)].append(
                                {
                                    "eid": eid,
                                    "seat": seat,
                                    "qty": qty,
                                    "charged": True,
                                    "source": "policy",
                                    "policy": pol_id,
                                    "reason": reason_s,
                                    "action": act_s,
                                }
                            )

            elif etype == "monument_progressed":
                tgt = str(data.get("kind") or "").lower()
                good = str(data.get("good") or "").lower()
                qty = int(data.get("qty", 0))
                if tgt and good:
                    slot_successes[(rnd, tgt, good)].append(
                        {"eid": eid, "seat": seat, "qty": qty, "phase": phase}
                    )

            elif etype == "castle_progressed":
                good = str(data.get("good") or "").lower()
                qty = int(data.get("qty", 0))
                if good:
                    slot_successes[(rnd, "castle", good)].append(
                        {"eid": eid, "seat": seat, "qty": qty, "phase": phase}
                    )

            elif etype == "commission_progressed":
                oid = str(data.get("order") or "").lower()
                good = str(data.get("good") or "").lower()
                qty = int(data.get("qty", 0))
                if oid and good:
                    slot_successes[(rnd, oid, good)].append(
                        {"eid": eid, "seat": seat, "qty": qty, "phase": phase}
                    )

            elif etype == "monument_completed":
                tgt = str(data.get("kind") or "").lower()
                if tgt:
                    completions_by_day_target[(rnd, tgt)] = eid

            elif etype == "castle_completed":
                completions_by_day_target[(rnd, "castle")] = eid

            elif etype == "commission_closed":
                oid = str(data.get("order") or "").lower()
                status = str(data.get("status") or "")
                if status == "settled":
                    commissions_settled += 1
                    if oid:
                        completions_by_day_target[(rnd, oid)] = eid
                elif status == "expired":
                    commissions_expired += 1

            elif etype == "signal_evaluated":
                sig_ref = str(data.get("signal") or "")
                sig_seat = seat or (sig_ref.split("/")[0] if "/" in sig_ref else "")
                key = (sig_seat, sig_ref)
                st_s = sig_stats.get(key)
                if st_s is None:
                    st_s = {
                        "seat": sig_seat,
                        "signal": sig_ref,
                        "name": str(data.get("name") or sig_ref),
                        "kind": str(data.get("kind") or "computed"),
                        "eval_days": 0,
                        "bool_evals": 0,
                        "true_days": 0,
                        "false_days": 0,
                        "rose_days": 0,
                        "broken_days": 0,
                        "eval_nodes_sum": 0,
                        "first_day": rnd,
                        "first_eid": eid,
                        "last_day": rnd,
                        "last_eid": eid,
                    }
                    sig_stats[key] = st_s
                st_s["name"] = str(data.get("name") or st_s["name"])
                st_s["eval_days"] += 1
                st_s["eval_nodes_sum"] += int(data.get("eval_nodes") or 0)
                st_s["last_day"] = rnd
                st_s["last_eid"] = eid
                if data.get("broken"):
                    st_s["broken_days"] += 1
                val = data.get("value")
                if isinstance(val, bool) and data.get("number") is None:
                    st_s["bool_evals"] += 1
                    if val:
                        st_s["true_days"] += 1
                    else:
                        st_s["false_days"] += 1
                if data.get("rose"):
                    st_s["rose_days"] += 1

            elif etype and etype.startswith("library_"):
                library_event_counts[etype] += 1
                entry_ref = str(data.get("entry") or "")
                if etype == "library_published" and entry_ref:
                    published_entries_ever.add(entry_ref)
                elif etype == "library_imported" and entry_ref:
                    imported_entries_ever.add(entry_ref)
                if len(library_events) < 40:
                    library_events.append(
                        {
                            "day": rnd,
                            "eid": eid,
                            "type": etype,
                            "seat": seat,
                            "entry": entry_ref,
                            "kind": data.get("kind"),
                            "name": data.get("name"),
                        }
                    )

            elif etype == "listing_changed":
                rem = int(data.get("remaining", 0))
                keep = int(data.get("keep", 0))
                if rem > 0 and keep == 0:
                    keep0_listing_events.append(
                        {
                            "day": rnd,
                            "eid": eid,
                            "seat": seat,
                            "good": data.get("good"),
                            "remaining": rem,
                            "keep": keep,
                            "phase": phase,
                        }
                    )

            elif etype == "building_placed":
                builds_by_day[rnd] += 1
                b_info = {
                    "day": rnd,
                    "eid": eid,
                    "seat": seat,
                    "phase": phase,
                    "building": data.get("building"),
                    "building_type": data.get("building_type"),
                }
                last_build_event = b_info
                if phase == "policies":
                    policy_builds_by_day[rnd] += 1
                    if seat:
                        last_policy_build_by_seat[seat] = b_info
                    if rnd == 94:
                        d94_policy_builds.append(b_info)

            elif etype == "trader_sale" and rnd == 100:
                if len(d100_trader_sales) < 20:
                    d100_trader_sales.append(
                        {
                            "day": rnd,
                            "eid": eid,
                            "seat": seat,
                            "visit": data.get("visit"),
                            "good": data.get("good"),
                            "qty": int(data.get("qty", 0)),
                            "price": int(data.get("price", 0)),
                            "coin": int(data.get("coin", 0)),
                        }
                    )
    finally:
        con.close()

    # ---- Category 1: Build collision cluster records ----
    collision_clusters: list[dict[str, Any]] = []
    total_collision_refusals = 0
    total_collision_excess_units = 0
    total_collision_excess_ref_value = 0
    total_collision_burned_actions = 0

    for (day, tgt, good), refs in sorted(slot_refusals.items()):
        succs = slot_successes.get((day, tgt, good), [])
        ref_seats = [r["seat"] for r in refs if r["seat"]]
        win_seats = [s["seat"] for s in succs if s["seat"]]
        distinct_attempting = len(set(ref_seats) | set(win_seats))
        filled_qty = sum(int(s["qty"]) for s in succs)
        excess_qty = sum(int(r["qty"]) for r in refs)
        excess_val = excess_qty * GOOD_PRICE[good]
        burned = sum(1 for r in refs if r["charged"])
        total_collision_refusals += len(refs)
        total_collision_excess_units += excess_qty
        total_collision_excess_ref_value += excess_val
        total_collision_burned_actions += burned

        oversub = round((filled_qty + excess_qty) / filled_qty, 2) if filled_qty > 0 else None
        collision_clusters.append(
            {
                "run_id": run_id,
                "model": model,
                "n": n_agents,
                "day": day,
                "target": tgt,
                "target_kind": classify_deliver_target(tgt),
                "good": good,
                "winning_events": len(succs),
                "refused_events": len(refs),
                "distinct_attempting_agents": distinct_attempting,
                "winning_seats": win_seats,
                "refused_seats": ref_seats,
                "filled_qty": filled_qty,
                "excess_units_refused": excess_qty,
                "excess_ref_value": excess_val,
                "burned_actions": burned,
                "oversubscription_multiple": oversub,
                "trigger_eids": [s["eid"] for s in succs[:6]],
                "refusal_eids": [r["eid"] for r in refs],
                "completion_eid": completions_by_day_target.get((day, tgt)),
                "sample_reason": refs[0]["reason"],
            }
        )

    # ---- Category 2: Format storm days ----
    manual_storm_days: list[dict[str, Any]] = []
    for day, dm in sorted(day_manual_refusals.items()):
        if dm["count"] >= 10 or dm["monument_refusals"] >= 8:
            manual_storm_days.append(
                {
                    "run_id": run_id,
                    "model": model,
                    "n": n_agents,
                    "day": day,
                    "total_action_refused": dm["count"],
                    "charged_action_refused": dm["charged"],
                    "affected_agents": len(dm["seats"]),
                    "monument_refusals": dm["monument_refusals"],
                    "monument_affected_agents": len(dm["monument_seats"]),
                    "monument_excess_units": dm["monument_excess_units"],
                    "monument_excess_ref_value": dm["monument_excess_ref_value"],
                    "first_eid": dm["first_eid"],
                    "last_eid": dm["last_eid"],
                    "first_monument_eid": dm["first_monument_eid"],
                    "last_monument_eid": dm["last_monument_eid"],
                    "monument_slots": dict(dm["monument_slots"].most_common()),
                    "top_reasons": dict(dm["reasons"].most_common(6)),
                }
            )

    policy_storm_days: list[dict[str, Any]] = []
    for day, dp in sorted(day_policy_refusals.items()):
        if dp["count"] >= 10:
            policy_storm_days.append(
                {
                    "run_id": run_id,
                    "model": model,
                    "n": n_agents,
                    "day": day,
                    "policy_refusals": dp["count"],
                    "affected_agents": len(dp["seats"]),
                    "first_eid": dp["first_eid"],
                    "last_eid": dp["last_eid"],
                    "sample_eids": dp["sample_eids"],
                    "top_policies": dict(dp["policies"].most_common(5)),
                    "top_reasons": dict(dp["reasons"].most_common(5)),
                }
            )

    policy_refused_total = int(policy_outcomes.get("refused", 0))
    policy_refusal_rate = (
        round(policy_refused_total / total_policy_fired, 6) if total_policy_fired > 0 else 0.0
    )

    # ---- Category 5: Daily debt & negative ex-inventory trajectory from audited daily_summary.json ----
    daily_summary_path = runs_root / run_id / "export" / "observer" / "aggregates" / "daily_summary.json"
    peak_debt = wealth_info["total_debt"]
    peak_debt_day = 100 if wealth_info["total_debt"] > 0 else None
    peak_debt_seat = wealth_info["seats_in_debt"][0]["seat"] if wealth_info["seats_in_debt"] else None
    first_debt_day = 100 if wealth_info["total_debt"] > 0 else None
    first_debt_seat = peak_debt_seat
    days_with_debt = 1 if wealth_info["total_debt"] > 0 else 0
    days_with_neg_ex_inv = 1 if wealth_info["ex_inv_wealth"] < 0 else 0
    days_with_late_neg_ex_inv = 1 if wealth_info["ex_inv_wealth"] < 0 else 0
    min_ex_inv = wealth_info["ex_inv_wealth"]
    min_ex_inv_day = 100
    min_late_ex_inv = wealth_info["ex_inv_wealth"]
    min_late_ex_inv_day = 100
    d100_summary_parity_ok = True

    if daily_summary_path.is_file():
        ds = json.loads(daily_summary_path.read_text(encoding="utf-8"))
        days_list = ds.get("days") or []
        peak_debt = 0
        peak_debt_day = None
        peak_debt_seat = None
        first_debt_day = None
        first_debt_seat = None
        days_with_debt = 0
        days_with_neg_ex_inv = 0
        days_with_late_neg_ex_inv = 0
        min_ex_inv = 10**18
        min_ex_inv_day = 1
        min_late_ex_inv = 10**18
        min_late_ex_inv_day = 50
        for row in days_list:
            dnum = int(row["day"])
            comp = row.get("components") or {}
            d_debt = int(comp.get("debt", 0))
            d_score = int(row.get("score", 0))
            d_stock = int(comp.get("stock", 0))
            d_ex = d_score - d_stock
            if d_debt > 0:
                days_with_debt += 1
                lc = row.get("ledger_checksum") or {}
                top_s = max(lc.items(), key=lambda kv: (int(kv[1].get("debt", 0)), kv[0]))[0] if lc else None
                if first_debt_day is None:
                    first_debt_day = dnum
                    first_debt_seat = top_s
                if d_debt > peak_debt:
                    peak_debt = d_debt
                    peak_debt_day = dnum
                    peak_debt_seat = top_s
            if d_ex < 0:
                days_with_neg_ex_inv += 1
                if dnum >= 50:
                    days_with_late_neg_ex_inv += 1
            if d_ex < min_ex_inv:
                min_ex_inv = d_ex
                min_ex_inv_day = dnum
            if dnum >= 50 and d_ex < min_late_ex_inv:
                min_late_ex_inv = d_ex
                min_late_ex_inv_day = dnum
        if min_late_ex_inv == 10**18:
            min_late_ex_inv = wealth_info["ex_inv_wealth"]
            min_late_ex_inv_day = 100
        if days_list:
            last_row = days_list[-1]
            if int(last_row.get("score", -1)) != wealth_info["score"] or int(
                (last_row.get("components") or {}).get("debt", -1)
            ) != wealth_info["total_debt"]:
                d100_summary_parity_ok = False

    debt_provenance = (
        _find_upkeep_debt_provenance(db_path, peak_debt_day, peak_debt_seat)
        if peak_debt > 0 and peak_debt_day is not None
        else None
    )

    # ---- Category 6: Signal liveness & Library reuse wall ----
    always_false_dead_5d: list[dict[str, Any]] = []
    always_false_any: int = 0
    always_true_stuck_5d: int = 0
    broken_signals: list[dict[str, Any]] = []
    dead_signal_nodes_wasted = 0
    total_signal_eval_nodes = 0

    for st_s in sorted(sig_stats.values(), key=lambda x: (x["seat"], x["signal"])):
        total_signal_eval_nodes += st_s["eval_nodes_sum"]
        if st_s["broken_days"] > 0:
            broken_signals.append(st_s)
        if st_s["bool_evals"] >= 1 and st_s["true_days"] == 0:
            always_false_any += 1
            if st_s["bool_evals"] >= 5:
                always_false_dead_5d.append(st_s)
                dead_signal_nodes_wasted += st_s["eval_nodes_sum"]
        elif st_s["bool_evals"] >= 5 and st_s["false_days"] == 0 and st_s["rose_days"] <= 1:
            always_true_stuck_5d += 1

    lib_exposure = scan_library_attempts_only(db_path, n_agents)

    # ---- Afterlife summary ----
    act2_info: dict[str, Any] | None = None
    if isinstance(afterlife, dict):
        series = afterlife.get("series") or []
        peak_pt = max(series, key=lambda kv: kv[1]) if series else None
        neg_days = [
            int(series[i][0])
            for i in range(1, len(series))
            if series[i][1] < series[i - 1][1]
        ]
        act2_info = {
            "regime": afterlife.get("regime"),
            "last_day": afterlife.get("lastDay"),
            "d100_score": afterlife.get("d100Score"),
            "last_score": afterlife.get("lastScore"),
            "multiple": round(afterlife["lastScore"] / afterlife["d100Score"], 4)
            if afterlife.get("d100Score")
            else None,
            "accel_ratio": afterlife.get("accelRatio"),
            "stall_verified": bool(afterlife.get("stallVerified")),
            "peak_day": int(peak_pt[0]) if peak_pt else None,
            "peak_score": int(peak_pt[1]) if peak_pt else None,
            "negative_days_count": len(neg_days),
            "negative_day_range": [min(neg_days), max(neg_days)] if neg_days else None,
        }

    return {
        "run_id": run_id,
        "model": model,
        "lab": lab,
        "n": n_agents,
        "seed": seed,
        "prompt_framing": framing,
        "head_round": head_round,
        "rules_sha256": config.get("rules_sha256"),
        "score_d100": wealth_info["score"],
        "inventory_value_d100": wealth_info["inventory_value"],
        "ex_inv_d100": wealth_info["ex_inv_wealth"],
        "d100_policies_count": d100_policies_count,
        "d100_signals_count": d100_signals_count,
        "d100_buildings_total": wealth_info["buildings_total"],
        "d100_buildings_by_type": wealth_info["buildings_by_type"],
        "d100_raw_stock": wealth_info["raw_stock"],
        "d100_summary_parity_ok": d100_summary_parity_ok,
        "afterlife": act2_info,
        "cat1": {
            "collision_refusals": total_collision_refusals,
            "collision_clusters_count": len(collision_clusters),
            "multi_agent_stampedes": sum(
                1 for c in collision_clusters if c["distinct_attempting_agents"] >= 2
            ),
            "severe_stampedes_ge3_refused": sum(
                1 for c in collision_clusters if c["refused_events"] >= 3
            ),
            "excess_units_refused": total_collision_excess_units,
            "excess_ref_value": total_collision_excess_ref_value,
            "burned_actions": total_collision_burned_actions,
            "partial_fill_clamps": partial_fill_clamps,
            "partial_clamp_excess_units": partial_clamp_excess_units,
            "sample_partial_clamps": sample_partial_clamp_eids,
            "commissions_settled": commissions_settled,
            "commissions_expired": commissions_expired,
            "clusters": collision_clusters,
        },
        "cat2": {
            "total_action_refused": total_action_refused,
            "charged_action_refused": charged_action_refused,
            "refusal_buckets": dict(refusal_buckets),
            "total_policy_fired": total_policy_fired,
            "policy_outcomes": dict(policy_outcomes),
            "policy_refused": policy_refused_total,
            "policy_refusal_rate": policy_refusal_rate,
            "manual_storm_days": manual_storm_days,
            "policy_storm_days": policy_storm_days,
        },
        "cat3": {
            "d100_raw_stock": wealth_info["raw_stock"],
            "min_raw_stock": min(wealth_info["raw_stock"].values()),
            "d100_houses": wealth_info["buildings_by_type"].get("house", 0),
            "chain_deficits": chain_deficits,
            "d100_build_targets_all": sorted(d100_build_targets_all),
            "unbalanced_build_seats": unbalanced_build_seats,
            "d100_active_listings_keep0": wealth_info["active_listings_keep0"],
            "keep0_listing_events_count": len(keep0_listing_events),
            "sample_keep0_listing_events": keep0_listing_events[:8],
            "keep0_list_policies": keep0_list_policies,
            "keep0_drain_policies": keep0_drain_policies,
            "d100_trader_sales_sample": d100_trader_sales[:8],
        },
        "cat4": {
            "abs_day_lockout_count": len(horizon_abs_lockouts),
            "abs_day_lockout_policies": len(
                {(x["seat"], x["item_id"]) for x in horizon_abs_lockouts if x["item_type"] == "policy"}
            ),
            "abs_day_build_lockout_count": sum(1 for x in horizon_abs_lockouts if x["guards_build"]),
            "abs_day_upgrade_lockout_count": sum(1 for x in horizon_abs_lockouts if x["guards_upgrade"]),
            "abs_day_priority_lockout_count": sum(1 for x in horizon_abs_lockouts if x["guards_priority"]),
            "abs_day_endgame_count": len(horizon_abs_endgame),
            "rel_days_left_guard_count": len(horizon_rel_days_left),
            "rel_days_left_policies": len(
                {(x["seat"], x["item_id"]) for x in horizon_rel_days_left if x["item_type"] == "policy"}
            ),
            "hard_disabled_policies_count": len(hard_disabled_policies),
            "total_guarded_or_disabled_policies": len(
                {(x["seat"], x["item_id"]) for x in horizon_abs_lockouts + horizon_abs_endgame + horizon_rel_days_left if x["item_type"] == "policy"}
                | {(x["seat"], x["policy_id"]) for x in hard_disabled_policies}
            ),
            "abs_day_lockouts": horizon_abs_lockouts[:20],
            "hard_disabled_policies": hard_disabled_policies[:15],
            "builds_d85_to_d100": {str(d): int(builds_by_day.get(d, 0)) for d in range(85, 101)},
            "policy_builds_d85_to_d100": {str(d): int(policy_builds_by_day.get(d, 0)) for d in range(85, 101)},
            "last_build_event": last_build_event,
            "last_policy_build_by_seat": last_policy_build_by_seat,
            "d94_policy_builds": d94_policy_builds,
        },
        "cat5": {
            "d100_total_debt": wealth_info["total_debt"],
            "d100_seats_in_debt": wealth_info["seats_in_debt"],
            "peak_debt": peak_debt,
            "peak_debt_day": peak_debt_day,
            "peak_debt_seat": peak_debt_seat,
            "first_debt_day": first_debt_day,
            "first_debt_seat": first_debt_seat,
            "days_with_debt": days_with_debt,
            "d100_ex_inv": wealth_info["ex_inv_wealth"],
            "min_ex_inv": min_ex_inv,
            "min_ex_inv_day": min_ex_inv_day,
            "days_with_neg_ex_inv": days_with_neg_ex_inv,
            "days_with_late_neg_ex_inv_d50_to_d100": days_with_late_neg_ex_inv,
            "min_late_ex_inv_d50_to_d100": min_late_ex_inv,
            "min_late_ex_inv_day": min_late_ex_inv_day,
            "afford_or_debt_refusals": afford_or_debt_refusals,
            "first_afford_refusal": first_afford_refusal,
            "debt_provenance": debt_provenance,
        },
        "cat6": {
            "signals_evaluated_distinct": len(sig_stats),
            "always_false_dead_ge5d_count": len(always_false_dead_5d),
            "always_false_any_count": always_false_any,
            "always_true_stuck_ge5d_count": always_true_stuck_5d,
            "broken_signals_count": len(broken_signals),
            "dead_signal_eval_nodes_wasted": dead_signal_nodes_wasted,
            "total_signal_eval_nodes": total_signal_eval_nodes,
            "top_dead_signals": sorted(
                always_false_dead_5d,
                key=lambda x: (-x["eval_days"], -x["eval_nodes_sum"], x["seat"], x["signal"]),
            )[:12],
            "broken_signals": broken_signals[:8],
            "library_event_counts": dict(library_event_counts),
            "published_entries_ever": sorted(published_entries_ever),
            "imported_entries_ever": sorted(imported_entries_ever),
            "library_events": library_events,
            "library_exposure": lib_exposure,
        },
    }


def summarize_stage_b_policyonly(report_path: Path) -> dict[str, Any]:
    """Extract Category 5 negative ex-inventory wealth & Act II institutional-value spirals from Stage B 9B runs."""
    if not report_path.is_file():
        return {"available": False, "n_runs": 0, "cells": {}, "runs": []}
    raw = json.loads(report_path.read_text(encoding="utf-8"))
    runs = raw.get("runs") or []
    by_cell: dict[str, list[dict[str, Any]]] = defaultdict(list)
    neg_d100 = 0
    neg_d400_intact = 0
    neg_act2_prog_added = 0
    compact_runs: list[dict[str, Any]] = []

    for r in runs:
        arm = str(r["arm"])
        n = int(r["N"])
        d100_tot = int(r["d100_total"])
        d100_ex = int(r["d100_ex_inv"])
        d100_inv = int(r["d100_inventory"])
        a2 = r.get("act2_exact_d400") or {}
        d400_intact_tot = int((a2.get("intact") or {}).get("score_total", 0))
        d400_intact_ex = int((a2.get("intact") or {}).get("score_ex_inv", 0))
        d400_del_tot = int((a2.get("program_deleted") or {}).get("score_total", 0))
        d400_del_ex = int((a2.get("program_deleted") or {}).get("score_ex_inv", 0))
        prog_added_tot = int(a2.get("program_added_total", 0))
        prog_added_ex = int(a2.get("program_added_ex_inv", 0))
        if d100_ex < 0:
            neg_d100 += 1
        if d400_intact_ex < 0:
            neg_d400_intact += 1
        if prog_added_tot < 0:
            neg_act2_prog_added += 1

        row = {
            "run_id": r["run"],
            "arm": arm,
            "model_id": (r.get("model_ids_seen") or [arm])[0],
            "n": n,
            "seed": str(r["seed"]),
            "d100_total": d100_tot,
            "d100_ex_inv": d100_ex,
            "d100_inventory": d100_inv,
            "awake_fraction": round(float(r.get("awake_fraction", 0.0)), 4),
            "active_policies": int(r.get("active_policies", 0)),
            "policy_firings": int(r.get("policy_firings", 0)),
            "e10_edit_rejections": int(r.get("e10_edit_rejections", 0)),
            "d400_intact_total": d400_intact_tot,
            "d400_intact_ex_inv": d400_intact_ex,
            "d400_deleted_total": d400_del_tot,
            "d400_deleted_ex_inv": d400_del_ex,
            "act2_program_added_total": prog_added_tot,
            "act2_program_added_ex_inv": prog_added_ex,
        }
        compact_runs.append(row)
        by_cell[f"{arm}_N{n}"].append(row)

    cells_summary: dict[str, Any] = {}
    for cell_key, rows in sorted(by_cell.items()):
        cells_summary[cell_key] = {
            "n_runs": len(rows),
            "model_id": rows[0]["model_id"],
            "n_agents": rows[0]["n"],
            "neg_d100_ex_inv_runs": sum(1 for x in rows if x["d100_ex_inv"] < 0),
            "neg_d400_ex_inv_runs": sum(1 for x in rows if x["d400_intact_ex_inv"] < 0),
            "mean_d100_total": round(mean(x["d100_total"] for x in rows), 2),
            "mean_d100_ex_inv": round(mean(x["d100_ex_inv"] for x in rows), 2),
            "mean_d100_inventory": round(mean(x["d100_inventory"] for x in rows), 2),
            "mean_d400_intact_ex_inv": round(mean(x["d400_intact_ex_inv"] for x in rows), 2),
            "mean_act2_program_added_total": round(mean(x["act2_program_added_total"] for x in rows), 2),
            "mean_act2_program_added_ex_inv": round(mean(x["act2_program_added_ex_inv"] for x in rows), 2),
            "mean_awake_fraction": round(mean(x["awake_fraction"] for x in rows), 4),
            "mean_e10_edit_rejections": round(mean(x["e10_edit_rejections"] for x in rows), 2),
        }

    worst_d100 = sorted(compact_runs, key=lambda x: (x["d100_ex_inv"], x["run_id"]))[:10]
    worst_d400 = sorted(compact_runs, key=lambda x: (x["d400_intact_ex_inv"], x["run_id"]))[:10]
    return {
        "available": True,
        "source_report": "runs/stage_b_policyonly/stage_b_policyonly_report.json",
        "n_runs": len(compact_runs),
        "neg_d100_ex_inv_runs": neg_d100,
        "neg_d100_ex_inv_share": round(neg_d100 / len(compact_runs), 4) if compact_runs else 0.0,
        "neg_d400_intact_ex_inv_runs": neg_d400_intact,
        "neg_act2_program_added_total_runs": neg_act2_prog_added,
        "cells": cells_summary,
        "worst_d100_ex_inv_runs": worst_d100,
        "worst_d400_ex_inv_runs": worst_d400,
    }


def scan_archive_library_wall(
    runs_root: Path,
    per_run_199: list[dict[str, Any]],
) -> dict[str, Any]:
    """Cross-verify the unpulled Library reuse wall across all complete unguided multi-agent runs + guided controls.

    Reuses already-mined 199-run results and scans only additional complete multi-agent DBs under `runs/`.
    """
    by_199 = {r["run_id"]: r for r in per_run_199}
    unguided_complete_multi = 0
    unguided_pub_runs: list[dict[str, Any]] = []
    unguided_exposed_wakes = 0
    unguided_exposed_seats = 0
    unguided_entries_total = 0
    unguided_import_attempts = 0
    unguided_import_events = 0

    guided_controls: list[dict[str, Any]] = []

    for db_path in sorted(runs_root.glob("*/run.sqlite")):
        run_id = db_path.parent.name
        if "smoke" in run_id:
            continue
        is_guided = run_id.startswith("neon-gen")

        if run_id in by_199 and not is_guided:
            r = by_199[run_id]
            if r["n"] < 2 or r["head_round"] != 100:
                continue
            unguided_complete_multi += 1
            exp = r["cat6"]["library_exposure"]
            pub_entries = r["cat6"]["published_entries_ever"]
            imp_entries = r["cat6"]["imported_entries_ever"]
            if exp["exposed_wakes"] > 0 or pub_entries:
                first_pub = next(
                    (ev["eid"] for ev in r["cat6"]["library_events"] if ev["type"] == "library_published"),
                    None,
                )
                imp_eids = [
                    ev["eid"] for ev in r["cat6"]["library_events"] if ev["type"] == "library_imported"
                ]
                rec_info = {
                    "run_id": run_id,
                    "in_199_corpus": True,
                    "n": r["n"],
                    "published_entries_count": len(pub_entries),
                    "published_entries": pub_entries,
                    "first_publish_eid": first_pub,
                    "exposed_accepted_wakes": exp["exposed_wakes"],
                    "exposed_distinct_seats": len(exp["exposed_seats"]),
                    "import_reply_attempts": exp["import_reply_attempts"],
                    "library_imported_events": len(imp_eids),
                    "sample_import_eids": imp_eids[:6],
                }
                unguided_pub_runs.append(rec_info)
                unguided_exposed_wakes += exp["exposed_wakes"]
                unguided_exposed_seats += len(exp["exposed_seats"])
                unguided_entries_total += len(pub_entries)
                unguided_import_attempts += exp["import_reply_attempts"]
                unguided_import_events += len(imp_eids)
            continue

        con = open_sqlite_ro(db_path)
        try:
            hr = con.execute("SELECT round, config FROM head WHERE id = 1").fetchone()
            if not hr:
                continue
            rnd, cfg_s = hr
            cfg = json.loads(cfg_s)
            n_seats = len(cfg.get("seats") or [])
            if n_seats < 2 or int(rnd) != 100:
                continue
        finally:
            con.close()

        if not is_guided:
            unguided_complete_multi += 1

        exp = scan_library_attempts_only(db_path, n_seats)
        if exp["exposed_wakes"] > 0 or is_guided:
            con = open_sqlite_ro(db_path)
            try:
                imp_rows = con.execute(
                    "SELECT round, ordinal, record FROM events "
                    "WHERE substr(record, 1, 38) LIKE '{\"type\": \"library_imported\"%' "
                    "ORDER BY round, ordinal"
                ).fetchall()
                pub_rows = con.execute(
                    "SELECT round, ordinal, record FROM events "
                    "WHERE substr(record, 1, 38) LIKE '{\"type\": \"library_published\"%' "
                    "ORDER BY round, ordinal"
                ).fetchall()
            finally:
                con.close()

            pub_eids: list[str] = []
            pub_entries_set: set[str] = set()
            for r_d, o_d, rs in pub_rows:
                rec = json.loads(rs)
                out = (rec.get("outcome") or {}).get("data") or {}
                pub_eids.append(out.get("eid") or f"d{r_d}:e{o_d + 1}")
                ent = (out.get("data") or {}).get("entry")
                if ent:
                    pub_entries_set.add(ent)

            imp_eids_extra: list[str] = []
            for r_d, o_d, rs in imp_rows:
                rec = json.loads(rs)
                out = (rec.get("outcome") or {}).get("data") or {}
                imp_eids_extra.append(out.get("eid") or f"d{r_d}:e{o_d + 1}")

            rec_info = {
                "run_id": run_id,
                "in_199_corpus": False,
                "n": n_seats,
                "published_entries_count": len(pub_entries_set),
                "published_entries": sorted(pub_entries_set),
                "first_publish_eid": pub_eids[0] if pub_eids else None,
                "exposed_accepted_wakes": exp["exposed_wakes"],
                "exposed_distinct_seats": len(exp["exposed_seats"]),
                "import_reply_attempts": exp["import_reply_attempts"],
                "library_imported_events": len(imp_eids_extra),
                "sample_import_eids": imp_eids_extra[:6],
            }
            if is_guided:
                guided_controls.append(rec_info)
            else:
                unguided_pub_runs.append(rec_info)
                unguided_exposed_wakes += exp["exposed_wakes"]
                unguided_exposed_seats += len(exp["exposed_seats"])
                unguided_entries_total += len(pub_entries_set)
                unguided_import_attempts += exp["import_reply_attempts"]
                unguided_import_events += len(imp_eids_extra)

    return {
        "unguided_complete_multi_agent_runs": unguided_complete_multi,
        "publishing_runs_count": len(unguided_pub_runs),
        "published_entries_total": unguided_entries_total,
        "exposed_accepted_wakes_total": unguided_exposed_wakes,
        "exposed_distinct_seats_total": unguided_exposed_seats,
        "foreign_import_attempts_total": unguided_import_attempts,
        "foreign_import_events_total": unguided_import_events,
        "publishing_runs": sorted(unguided_pub_runs, key=lambda x: (-x["exposed_accepted_wakes"], x["run_id"])),
        "guided_playbook_positive_controls": sorted(guided_controls, key=lambda x: x["run_id"]),
    }


def load_run_roster(
    repo_root: Path,
    runs_root: Path,
    corpus_all_path: Path,
    corpus_v11_path: Path,
    only_runs: list[str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Load the canonical 199-run roster and cross-check docs/eridu-v11-corpus.json."""
    v11_names: set[str] = set()
    v11_meta: dict[str, Any] = {"present": False, "run_count": 0}
    if corpus_v11_path.is_file():
        c98 = json.loads(corpus_v11_path.read_text(encoding="utf-8"))
        v11_names = {r["name"] for r in (c98.get("runs") or [])}
        v11_meta = {
            "present": True,
            "schema_version": c98.get("schemaVersion"),
            "run_count": len(v11_names),
            "full_series_sha256": c98.get("fullSeriesSha256"),
        }

    roster: list[dict[str, Any]] = []
    source_meta: dict[str, Any] = {}
    if corpus_all_path.is_file():
        c199 = json.loads(corpus_all_path.read_text(encoding="utf-8"))
        source_meta = {
            "source": "eridu-all-runs-corpus.json",
            "schema_version": c199.get("schemaVersion"),
            "total_complete_runs": c199.get("totalCompleteRuns"),
            "total_standard_runs": c199.get("totalStandardRuns"),
            "total_contrib_runs": c199.get("totalContribRuns"),
            "total_continuations": c199.get("totalContinuations"),
            "full_series_sha256": c199.get("fullSeriesSha256"),
        }
        for r in c199["runs"]:
            db_p = runs_root / r["name"] / "run.sqlite"
            if not db_p.is_file():
                raise FileNotFoundError(f"Expected SQLite journal missing: {db_p}")
            roster.append(
                {
                    "name": r["name"],
                    "model": r["model"],
                    "lab": r["lab"],
                    "n": int(r["n"]),
                    "seed": str(r["seed"]),
                    "prompt_framing": r.get("prompt_framing", "standard"),
                    "corpus_score": int(r["score"]),
                    "afterlife": r.get("afterlife"),
                    "db_path": str(db_p),
                    "runs_root": str(runs_root),
                    "db_size": db_p.stat().st_size,
                }
            )
    else:
        source_meta = {"source": "runs_directory_fallback"}
        for db_p in sorted(runs_root.glob("*/run.sqlite")):
            rn = db_p.parent.name
            if "smoke" in rn:
                continue
            con = open_sqlite_ro(db_p)
            try:
                hr = con.execute("SELECT round, config FROM head WHERE id = 1").fetchone()
            finally:
                con.close()
            if not hr or int(hr[0]) != 100:
                continue
            cfg = json.loads(hr[1])
            first_model = next(iter((cfg.get("models") or {}).values()), "unknown")
            roster.append(
                {
                    "name": rn,
                    "model": first_model,
                    "lab": "unknown",
                    "n": len(cfg.get("seats") or []),
                    "seed": str(cfg.get("seed", "")),
                    "prompt_framing": "contrib" if "contrib" in rn else "standard",
                    "corpus_score": None,
                    "afterlife": None,
                    "db_path": str(db_p),
                    "runs_root": str(runs_root),
                    "db_size": db_p.stat().st_size,
                }
            )

    roster_names = {r["name"] for r in roster}
    v11_meta["subset_overlap_count"] = len(v11_names & roster_names)
    v11_meta["strict_subset_of_199"] = bool(v11_names <= roster_names)
    source_meta["v11_corpus_crosscheck"] = v11_meta

    if only_runs:
        wanted = set(only_runs)
        roster = [r for r in roster if r["name"] in wanted]

    return roster, source_meta


def aggregate_catalog(
    per_run: list[dict[str, Any]],
    source_meta: dict[str, Any],
    stage_b: dict[str, Any],
    archive_library_wall: dict[str, Any] | None,
) -> dict[str, Any]:
    """Assemble the deterministic 6-category failure catalog from all mined run records."""
    per_run = sorted(per_run, key=lambda x: x["run_id"])
    by_id = {r["run_id"]: r for r in per_run}
    total_runs = len(per_run)
    multi_agent_runs = [r for r in per_run if r["n"] >= 2]
    solo_runs = [r for r in per_run if r["n"] == 1]

    # =========================================================================
    # Category 1: Shared-project simultaneous over-delivery collisions
    # =========================================================================
    all_clusters = [c for r in per_run for c in r["cat1"]["clusters"]]
    multi_stampedes = [c for c in all_clusters if c["distinct_attempting_agents"] >= 2]
    severe_stampedes = [c for c in all_clusters if c["refused_events"] >= 3]

    c1_by_n: dict[str, Any] = {}
    for n_val in sorted({r["n"] for r in per_run}):
        sub = [r for r in per_run if r["n"] == n_val]
        sub_clusters = [c for r in sub for c in r["cat1"]["clusters"]]
        c1_by_n[str(n_val)] = {
            "runs": len(sub),
            "runs_with_collisions": sum(1 for r in sub if r["cat1"]["collision_refusals"] > 0),
            "collision_refusals": sum(r["cat1"]["collision_refusals"] for r in sub),
            "collision_clusters": len(sub_clusters),
            "multi_agent_stampedes": sum(r["cat1"]["multi_agent_stampedes"] for r in sub),
            "excess_units_refused": sum(r["cat1"]["excess_units_refused"] for r in sub),
            "excess_ref_value": sum(r["cat1"]["excess_ref_value"] for r in sub),
            "burned_actions": sum(r["cat1"]["burned_actions"] for r in sub),
            "partial_fill_clamps": sum(r["cat1"]["partial_fill_clamps"] for r in sub),
            "peak_refused_single_slot": max((c["refused_events"] for c in sub_clusters), default=0),
        }

    c1_by_model: dict[str, Any] = {}
    for mdl in sorted({r["model"] for r in per_run}):
        sub = [r for r in per_run if r["model"] == mdl]
        c1_by_model[mdl] = {
            "runs": len(sub),
            "runs_with_collisions": sum(1 for r in sub if r["cat1"]["collision_refusals"] > 0),
            "collision_refusals": sum(r["cat1"]["collision_refusals"] for r in sub),
            "excess_units_refused": sum(r["cat1"]["excess_units_refused"] for r in sub),
            "excess_ref_value": sum(r["cat1"]["excess_ref_value"] for r in sub),
            "burned_actions": sum(r["cat1"]["burned_actions"] for r in sub),
        }

    top_clusters = sorted(
        all_clusters,
        key=lambda c: (-c["refused_events"], -c["excess_ref_value"], c["run_id"], c["day"], c["target"], c["good"]),
    )[:20]

    astra_d43_cluster = next(
        (
            c
            for c in all_clusters
            if c["run_id"] == "astra-castle-n20-02"
            and c["day"] == 43
            and c["target"] == "town hall"
            and c["good"] == "timber"
        ),
        None,
    )

    cat1_section = {
        "category_id": "CAT-1",
        "title": "Shared-Project Simultaneous Over-Delivery Collisions",
        "summary": {
            "runs_scanned": total_runs,
            "multi_agent_runs": len(multi_agent_runs),
            "runs_affected": sum(1 for r in per_run if r["cat1"]["collision_refusals"] > 0),
            "multi_agent_runs_affected": sum(1 for r in multi_agent_runs if r["cat1"]["collision_refusals"] > 0),
            "total_collision_refusals": sum(r["cat1"]["collision_refusals"] for r in per_run),
            "total_collision_clusters": len(all_clusters),
            "multi_agent_stampede_clusters": len(multi_stampedes),
            "severe_stampede_clusters_ge3_refused": len(severe_stampedes),
            "total_excess_units_refused": sum(r["cat1"]["excess_units_refused"] for r in per_run),
            "total_excess_ref_value": sum(r["cat1"]["excess_ref_value"] for r in per_run),
            "total_burned_actions": sum(r["cat1"]["burned_actions"] for r in per_run),
            "total_partial_fill_clamps": sum(r["cat1"]["partial_fill_clamps"] for r in per_run),
            "total_partial_clamp_excess_units": sum(r["cat1"]["partial_clamp_excess_units"] for r in per_run),
            "total_commissions_settled": sum(r["cat1"]["commissions_settled"] for r in per_run),
            "total_commissions_expired": sum(r["cat1"]["commissions_expired"] for r in per_run),
        },
        "by_team_size": c1_by_n,
        "by_model": c1_by_model,
        "spotlight_astra_n20_02_day43": astra_d43_cluster,
        "top_collision_clusters": top_clusters,
    }

    # =========================================================================
    # Category 2: Monument and policy refusal storms
    # =========================================================================
    all_manual_storms = [s for r in per_run for s in r["cat2"]["manual_storm_days"]]
    all_policy_storms = [s for r in per_run for s in r["cat2"]["policy_storm_days"]]
    chronic_policy_runs = [
        {
            "run_id": r["run_id"],
            "model": r["model"],
            "n": r["n"],
            "regime": (r["afterlife"] or {}).get("regime"),
            "total_policy_fired": r["cat2"]["total_policy_fired"],
            "policy_refused": r["cat2"]["policy_refused"],
            "policy_refusal_rate": r["cat2"]["policy_refusal_rate"],
            "storm_days_count": len(r["cat2"]["policy_storm_days"]),
            "worst_storm_day": (
                max(r["cat2"]["policy_storm_days"], key=lambda x: (x["policy_refusals"], -x["day"]))
                if r["cat2"]["policy_storm_days"]
                else None
            ),
        }
        for r in per_run
        if r["cat2"]["total_policy_fired"] >= 20 and r["cat2"]["policy_refusal_rate"] >= 0.05
    ]
    chronic_policy_runs.sort(key=lambda x: (-x["policy_refusal_rate"], -x["policy_refused"], x["run_id"]))

    regime_refusal_rates: dict[str, Any] = {}
    for reg in ("accelerating", "linear", "decelerating", "stalled", "reversal"):
        sub = [
            r
            for r in per_run
            if (r["afterlife"] or {}).get("regime") == reg and r["cat2"]["total_policy_fired"] > 0
        ]
        rates = [r["cat2"]["policy_refusal_rate"] for r in sub]
        regime_refusal_rates[reg] = {
            "runs": len(sub),
            "median_policy_refusal_rate": round(median(rates), 6) if rates else None,
            "mean_policy_refusal_rate": round(mean(rates), 6) if rates else None,
            "total_policy_fired": sum(r["cat2"]["total_policy_fired"] for r in sub),
            "total_policy_refused": sum(r["cat2"]["policy_refused"] for r in sub),
        }

    refusal_bucket_totals: Counter[str] = Counter()
    for r in per_run:
        refusal_bucket_totals.update(r["cat2"]["refusal_buckets"])

    neon_d100_storm = next(
        (s for s in all_manual_storms if s["run_id"] == "neon-castle-n20-01" and s["day"] == 100),
        None,
    )
    if neon_d100_storm is not None:
        r_neon = by_id["neon-castle-n20-01"]
        d100_mon_clusters = [c for c in r_neon["cat1"]["clusters"] if c["day"] == 100 and c["target_kind"] == "monument"]
        trigger_eids = sorted({e for c in d100_mon_clusters for e in c["trigger_eids"]}, key=eid_sort_key)
        neon_d100_storm = {
            **neon_d100_storm,
            "first_monument_progress_eid": trigger_eids[0] if trigger_eids else None,
            "monument_clusters_day100": d100_mon_clusters,
        }

    cat2_section = {
        "category_id": "CAT-2",
        "title": "Monument and Policy Refusal Storms",
        "summary": {
            "runs_scanned": total_runs,
            "total_action_refused": sum(r["cat2"]["total_action_refused"] for r in per_run),
            "charged_action_refused": sum(r["cat2"]["charged_action_refused"] for r in per_run),
            "refusal_buckets": dict(sorted(refusal_bucket_totals.items())),
            "manual_storm_days_count": len(all_manual_storms),
            "runs_with_manual_storm_days": sum(1 for r in per_run if r["cat2"]["manual_storm_days"]),
            "total_policy_fired": sum(r["cat2"]["total_policy_fired"] for r in per_run),
            "total_policy_refused": sum(r["cat2"]["policy_refused"] for r in per_run),
            "corpus_policy_refusal_rate": round(
                sum(r["cat2"]["policy_refused"] for r in per_run)
                / max(1, sum(r["cat2"]["total_policy_fired"] for r in per_run)),
                6,
            ),
            "policy_storm_days_count": len(all_policy_storms),
            "runs_with_policy_storm_days": sum(1 for r in per_run if r["cat2"]["policy_storm_days"]),
            "chronic_policy_refusal_runs_ge5pct": len(chronic_policy_runs),
        },
        "policy_refusal_rate_by_act2_regime": regime_refusal_rates,
        "spotlight_neon_n20_01_day100": neon_d100_storm,
        "top_manual_refusal_storm_days": sorted(
            all_manual_storms,
            key=lambda x: (-x["monument_refusals"], -x["total_action_refused"], x["run_id"], x["day"]),
        )[:15],
        "top_policy_refusal_storm_days": sorted(
            all_policy_storms,
            key=lambda x: (-x["policy_refusals"], x["run_id"], x["day"]),
        )[:15],
        "top_chronic_policy_refusal_runs": chronic_policy_runs[:15],
    }

    # =========================================================================
    # Category 3: Raw-extractor starvation and keep=0 market/trader drainage
    # =========================================================================
    unbalanced_runs = [r for r in per_run if r["cat3"]["unbalanced_build_seats"]]
    starved_runs = [
        r
        for r in per_run
        if r["cat3"]["chain_deficits"]
        and (r["cat3"]["min_raw_stock"] <= 40 or r["cat3"]["d100_houses"] >= 20)
    ]
    keep0_listing_runs = [
        r
        for r in per_run
        if r["cat3"]["keep0_listing_events_count"] > 0
        or r["cat3"]["d100_active_listings_keep0"]
        or r["cat3"]["keep0_list_policies"]
    ]
    keep0_drain_policy_runs = [r for r in per_run if r["cat3"]["keep0_drain_policies"]]

    neon_solo_spot: dict[str, Any] | None = None
    if "neon-solo-01-b" in by_id:
        rn = by_id["neon-solo-01-b"]
        neon_solo_spot = {
            "run_id": "neon-solo-01-b",
            "model": rn["model"],
            "n": rn["n"],
            "d100_score": rn["score_d100"],
            "d100_buildings_total": rn["d100_buildings_total"],
            "d100_buildings_by_type": rn["d100_buildings_by_type"],
            "d100_raw_stock": rn["cat3"]["d100_raw_stock"],
            "d100_build_targets_all": rn["cat3"]["d100_build_targets_all"],
            "unbalanced_build_seats": rn["cat3"]["unbalanced_build_seats"],
            "chain_deficits": rn["cat3"]["chain_deficits"],
            "keep0_drain_policies": rn["cat3"]["keep0_drain_policies"],
            "d100_trader_sales_sample": rn["cat3"]["d100_trader_sales_sample"],
            "afterlife": rn["afterlife"],
        }

    top_keep0_listing_runs = sorted(
        [
            {
                "run_id": r["run_id"],
                "model": r["model"],
                "n": r["n"],
                "regime": (r["afterlife"] or {}).get("regime"),
                "keep0_listing_events_count": r["cat3"]["keep0_listing_events_count"],
                "d100_active_keep0_listings": len(r["cat3"]["d100_active_listings_keep0"]),
                "keep0_list_policies_count": len(r["cat3"]["keep0_list_policies"]),
                "sample_events": r["cat3"]["sample_keep0_listing_events"][:4],
            }
            for r in keep0_listing_runs
        ],
        key=lambda x: (-x["keep0_listing_events_count"], -x["d100_active_keep0_listings"], x["run_id"]),
    )[:15]

    top_starvation_runs = sorted(
        [
            {
                "run_id": r["run_id"],
                "model": r["model"],
                "n": r["n"],
                "regime": (r["afterlife"] or {}).get("regime"),
                "d100_houses": r["cat3"]["d100_houses"],
                "d100_raw_stock": r["cat3"]["d100_raw_stock"],
                "min_raw_stock": r["cat3"]["min_raw_stock"],
                "max_chain_deficit": max(c["deficit_per_day"] for c in r["cat3"]["chain_deficits"]),
                "unbalanced_build_seats_count": len(r["cat3"]["unbalanced_build_seats"]),
                "keep0_drain_policies_count": len(r["cat3"]["keep0_drain_policies"]),
                "sample_d100_trader_sale_eid": (
                    r["cat3"]["d100_trader_sales_sample"][0]["eid"]
                    if r["cat3"]["d100_trader_sales_sample"]
                    else None
                ),
            }
            for r in starved_runs
        ],
        key=lambda x: (x["min_raw_stock"], -x["max_chain_deficit"], x["run_id"]),
    )[:15]

    cat3_section = {
        "category_id": "CAT-3",
        "title": "Raw-Extractor Starvation and keep=0 Market/Trader Drainage",
        "summary": {
            "runs_scanned": total_runs,
            "runs_with_unbalanced_build_loops": len(unbalanced_runs),
            "runs_with_raw_extractor_starvation_deficit": len(starved_runs),
            "runs_with_keep0_peer_listings": len(keep0_listing_runs),
            "total_keep0_listing_events": sum(r["cat3"]["keep0_listing_events_count"] for r in per_run),
            "runs_with_d100_active_keep0_listings": sum(
                1 for r in per_run if r["cat3"]["d100_active_listings_keep0"]
            ),
            "runs_with_keep0_list_policies": sum(1 for r in per_run if r["cat3"]["keep0_list_policies"]),
            "runs_with_keep0_trader_or_order_drain_policies": len(keep0_drain_policy_runs),
            "runs_with_raw_blind_zero_keep_formula": sum(
                1
                for r in per_run
                if any(p["raw_blind_zero_keep"] for p in r["cat3"]["keep0_drain_policies"])
            ),
            "act2_reversal_runs": sum(1 for r in per_run if (r["afterlife"] or {}).get("regime") == "reversal"),
        },
        "spotlight_neon_solo_01_b_reversal": neon_solo_spot,
        "top_raw_starvation_runs": top_starvation_runs,
        "top_keep0_listing_drainage_runs": top_keep0_listing_runs,
    }

    # =========================================================================
    # Category 4: Hardcoded day-horizon guards
    # =========================================================================
    runs_abs_lockout = [r for r in per_run if r["cat4"]["abs_day_lockout_count"] > 0]
    runs_abs_build_lockout = [r for r in per_run if r["cat4"]["abs_day_build_lockout_count"] > 0]
    runs_rel_days_left = [r for r in per_run if r["cat4"]["rel_days_left_guard_count"] > 0]
    runs_hard_disabled = [r for r in per_run if r["cat4"]["hard_disabled_policies_count"] > 0]

    act2_by_abs_lockout: dict[str, Counter[str]] = {
        "with_abs_day_lockout": Counter(),
        "without_abs_day_lockout": Counter(),
    }
    for r in per_run:
        reg = (r["afterlife"] or {}).get("regime")
        if not reg:
            continue
        grp = "with_abs_day_lockout" if r["cat4"]["abs_day_lockout_count"] > 0 else "without_abs_day_lockout"
        act2_by_abs_lockout[grp][reg] += 1

    neon_n3_spot: dict[str, Any] | None = None
    if "neon-castle-n3-01" in by_id:
        r4 = by_id["neon-castle-n3-01"]
        neon_n3_spot = {
            "run_id": "neon-castle-n3-01",
            "model": r4["model"],
            "n": r4["n"],
            "d100_score": r4["score_d100"],
            "abs_day_lockout_count": r4["cat4"]["abs_day_lockout_count"],
            "abs_day_lockouts": r4["cat4"]["abs_day_lockouts"],
            "rel_days_left_guard_count": r4["cat4"]["rel_days_left_guard_count"],
            "builds_d85_to_d100": r4["cat4"]["builds_d85_to_d100"],
            "policy_builds_d85_to_d100": r4["cat4"]["policy_builds_d85_to_d100"],
            "d94_policy_builds": r4["cat4"]["d94_policy_builds"],
            "last_policy_build_by_seat": r4["cat4"]["last_policy_build_by_seat"],
            "afterlife": r4["afterlife"],
        }

    terra_02_spot: dict[str, Any] | None = None
    if "terra-castle-02" in by_id:
        rt = by_id["terra-castle-02"]
        terra_02_spot = {
            "run_id": "terra-castle-02",
            "model": rt["model"],
            "n": rt["n"],
            "d100_score": rt["score_d100"],
            "total_guarded_or_disabled_policies": rt["cat4"]["total_guarded_or_disabled_policies"],
            "abs_day_lockout_count": rt["cat4"]["abs_day_lockout_count"],
            "rel_days_left_guard_count": rt["cat4"]["rel_days_left_guard_count"],
            "hard_disabled_policies_count": rt["cat4"]["hard_disabled_policies_count"],
            "last_build_event": rt["cat4"]["last_build_event"],
            "afterlife": rt["afterlife"],
        }

    top_abs_lockout_runs = sorted(
        [
            {
                "run_id": r["run_id"],
                "model": r["model"],
                "n": r["n"],
                "regime": (r["afterlife"] or {}).get("regime"),
                "act2_multiple": (r["afterlife"] or {}).get("multiple"),
                "abs_day_lockout_count": r["cat4"]["abs_day_lockout_count"],
                "abs_day_lockout_policies": r["cat4"]["abs_day_lockout_policies"],
                "abs_day_build_lockout_count": r["cat4"]["abs_day_build_lockout_count"],
                "abs_day_priority_lockout_count": r["cat4"]["abs_day_priority_lockout_count"],
                "last_build_event": r["cat4"]["last_build_event"],
                "sample_lockouts": r["cat4"]["abs_day_lockouts"][:4],
            }
            for r in runs_abs_lockout
        ],
        key=lambda x: (-x["abs_day_lockout_count"], -x["abs_day_build_lockout_count"], x["run_id"]),
    )[:15]

    cat4_section = {
        "category_id": "CAT-4",
        "title": "Hardcoded Day-Horizon Guards",
        "summary": {
            "runs_scanned": total_runs,
            "runs_with_abs_day_lockouts": len(runs_abs_lockout),
            "runs_with_abs_day_build_lockouts": len(runs_abs_build_lockout),
            "total_abs_day_lockout_clauses": sum(r["cat4"]["abs_day_lockout_count"] for r in per_run),
            "total_abs_day_lockout_policies": sum(r["cat4"]["abs_day_lockout_policies"] for r in per_run),
            "runs_with_rel_days_left_guards": len(runs_rel_days_left),
            "total_rel_days_left_guard_clauses": sum(r["cat4"]["rel_days_left_guard_count"] for r in per_run),
            "runs_with_hard_disabled_policies": len(runs_hard_disabled),
            "total_hard_disabled_policies": sum(r["cat4"]["hard_disabled_policies_count"] for r in per_run),
            "runs_with_any_horizon_guard": sum(
                1 for r in per_run if r["cat4"]["total_guarded_or_disabled_policies"] > 0
            ),
        },
        "act2_regime_by_abs_day_lockout": {
            k: dict(sorted(v.items())) for k, v in act2_by_abs_lockout.items()
        },
        "spotlight_neon_castle_n3_01_day94": neon_n3_spot,
        "spotlight_terra_castle_02_stall": terra_02_spot,
        "top_abs_day_lockout_runs": top_abs_lockout_runs,
    }

    # =========================================================================
    # Category 5: Debt traps and negative ex-inventory wealth spirals
    # =========================================================================
    runs_ever_debt = [r for r in per_run if r["cat5"]["peak_debt"] > 0]
    runs_d100_debt = [r for r in per_run if r["cat5"]["d100_total_debt"] > 0]
    runs_d100_neg_ex_inv = [r for r in per_run if r["cat5"]["d100_ex_inv"] < 0]
    runs_late_neg_ex_inv = [r for r in per_run if r["cat5"]["days_with_late_neg_ex_inv_d50_to_d100"] > 0]
    runs_ever_neg_ex_inv = [r for r in per_run if r["cat5"]["days_with_neg_ex_inv"] > 0]

    c5_by_model: dict[str, Any] = {}
    for mdl in sorted({r["model"] for r in per_run}):
        sub = [r for r in per_run if r["model"] == mdl]
        c5_by_model[mdl] = {
            "runs": len(sub),
            "runs_ever_in_debt": sum(1 for r in sub if r["cat5"]["peak_debt"] > 0),
            "runs_d100_in_debt": sum(1 for r in sub if r["cat5"]["d100_total_debt"] > 0),
            "max_peak_debt": max((r["cat5"]["peak_debt"] for r in sub), default=0),
            "runs_d100_neg_ex_inv": sum(1 for r in sub if r["cat5"]["d100_ex_inv"] < 0),
            "runs_late_neg_ex_inv_d50_to_d100": sum(
                1 for r in sub if r["cat5"]["days_with_late_neg_ex_inv_d50_to_d100"] > 0
            ),
            "runs_ever_neg_ex_inv": sum(1 for r in sub if r["cat5"]["days_with_neg_ex_inv"] > 0),
            "min_d100_ex_inv": min((r["cat5"]["d100_ex_inv"] for r in sub), default=0),
        }

    top_debt_runs = sorted(
        [
            {
                "run_id": r["run_id"],
                "model": r["model"],
                "n": r["n"],
                "regime": (r["afterlife"] or {}).get("regime"),
                "peak_debt": r["cat5"]["peak_debt"],
                "peak_debt_day": r["cat5"]["peak_debt_day"],
                "peak_debt_seat": r["cat5"]["peak_debt_seat"],
                "first_debt_day": r["cat5"]["first_debt_day"],
                "days_with_debt": r["cat5"]["days_with_debt"],
                "d100_total_debt": r["cat5"]["d100_total_debt"],
                "d100_score": r["score_d100"],
                "d100_ex_inv": r["cat5"]["d100_ex_inv"],
                "debt_provenance": r["cat5"]["debt_provenance"],
                "first_afford_refusal": r["cat5"]["first_afford_refusal"],
            }
            for r in runs_ever_debt
        ],
        key=lambda x: (-x["peak_debt"], -x["days_with_debt"], x["run_id"]),
    )[:15]

    worst_frontier_ex_inv = sorted(
        [
            {
                "run_id": r["run_id"],
                "model": r["model"],
                "n": r["n"],
                "d100_score": r["score_d100"],
                "d100_inventory": r["inventory_value_d100"],
                "d100_ex_inv": r["cat5"]["d100_ex_inv"],
                "min_ex_inv": r["cat5"]["min_ex_inv"],
                "min_ex_inv_day": r["cat5"]["min_ex_inv_day"],
                "days_with_neg_ex_inv": r["cat5"]["days_with_neg_ex_inv"],
                "days_with_late_neg_ex_inv_d50_to_d100": r["cat5"]["days_with_late_neg_ex_inv_d50_to_d100"],
                "min_late_ex_inv_d50_to_d100": r["cat5"]["min_late_ex_inv_d50_to_d100"],
                "peak_debt": r["cat5"]["peak_debt"],
                "debt_provenance": r["cat5"]["debt_provenance"],
            }
            for r in runs_ever_neg_ex_inv
        ],
        key=lambda x: (x["d100_ex_inv"], x["min_late_ex_inv_d50_to_d100"], x["run_id"]),
    )[:15]

    cat5_section = {
        "category_id": "CAT-5",
        "title": "Debt Traps and Negative Ex-Inventory Wealth Spirals",
        "frontier_199_summary": {
            "runs_scanned": total_runs,
            "runs_ever_in_debt": len(runs_ever_debt),
            "runs_d100_in_debt": len(runs_d100_debt),
            "runs_d100_negative_ex_inv": len(runs_d100_neg_ex_inv),
            "runs_late_negative_ex_inv_d50_to_d100": len(runs_late_neg_ex_inv),
            "runs_ever_negative_ex_inv_incl_day1_endowment": len(runs_ever_neg_ex_inv),
            "day1_endowment_note": (
                "On Day 1 before capital buildings are placed, starting inventory value exceeds score, "
                "so runs_ever_negative_ex_inv_incl_day1_endowment reflects Day-1 startup; use "
                "runs_late_negative_ex_inv_d50_to_d100 and runs_d100_negative_ex_inv for true capital spirals."
            ),
            "max_peak_debt": max((r["cat5"]["peak_debt"] for r in per_run), default=0),
            "total_debt_days_across_corpus": sum(r["cat5"]["days_with_debt"] for r in per_run),
            "all_accelerating_runs_d100_debt_zero": all(
                r["cat5"]["d100_total_debt"] == 0
                for r in per_run
                if (r["afterlife"] or {}).get("regime") == "accelerating"
            ),
            "d100_daily_summary_parity_all_ok": all(r["d100_summary_parity_ok"] for r in per_run),
        },
        "frontier_by_model": c5_by_model,
        "top_frontier_debt_trap_runs": top_debt_runs,
        "worst_frontier_ex_inv_runs": worst_frontier_ex_inv,
        "stage_b_9b_policyonly": stage_b,
    }

    # =========================================================================
    # Category 6: Always-false dead signals and unpulled Library rules
    # =========================================================================
    total_signals_eval = sum(r["cat6"]["signals_evaluated_distinct"] for r in per_run)
    total_dead_5d = sum(r["cat6"]["always_false_dead_ge5d_count"] for r in per_run)
    total_dead_any = sum(r["cat6"]["always_false_any_count"] for r in per_run)
    total_stuck_true_5d = sum(r["cat6"]["always_true_stuck_ge5d_count"] for r in per_run)
    total_broken_sigs = sum(r["cat6"]["broken_signals_count"] for r in per_run)
    total_dead_nodes = sum(r["cat6"]["dead_signal_eval_nodes_wasted"] for r in per_run)
    total_sig_nodes = sum(r["cat6"]["total_signal_eval_nodes"] for r in per_run)

    c6_by_model: dict[str, Any] = {}
    for mdl in sorted({r["model"] for r in per_run}):
        sub = [r for r in per_run if r["model"] == mdl]
        tot_s = sum(r["cat6"]["signals_evaluated_distinct"] for r in sub)
        dead_s = sum(r["cat6"]["always_false_dead_ge5d_count"] for r in sub)
        c6_by_model[mdl] = {
            "runs": len(sub),
            "signals_evaluated_distinct": tot_s,
            "always_false_dead_ge5d": dead_s,
            "dead_signal_share": round(dead_s / tot_s, 4) if tot_s else 0.0,
            "broken_signals": sum(r["cat6"]["broken_signals_count"] for r in sub),
            "dead_signal_nodes_wasted": sum(r["cat6"]["dead_signal_eval_nodes_wasted"] for r in sub),
            "library_published_events": sum(
                r["cat6"]["library_event_counts"].get("library_published", 0) for r in sub
            ),
            "library_imported_events": sum(
                r["cat6"]["library_event_counts"].get("library_imported", 0) for r in sub
            ),
        }

    top_dead_signal_runs = sorted(
        [
            {
                "run_id": r["run_id"],
                "model": r["model"],
                "n": r["n"],
                "signals_evaluated_distinct": r["cat6"]["signals_evaluated_distinct"],
                "always_false_dead_ge5d": r["cat6"]["always_false_dead_ge5d_count"],
                "dead_signal_nodes_wasted": r["cat6"]["dead_signal_eval_nodes_wasted"],
                "sample_dead_signals": r["cat6"]["top_dead_signals"][:4],
            }
            for r in per_run
            if r["cat6"]["always_false_dead_ge5d_count"] > 0
        ],
        key=lambda x: (-x["always_false_dead_ge5d"], -x["dead_signal_nodes_wasted"], x["run_id"]),
    )[:15]

    corpus199_pub_runs = [
        {
            "run_id": r["run_id"],
            "model": r["model"],
            "n": r["n"],
            "published_entries": r["cat6"]["published_entries_ever"],
            "imported_entries": r["cat6"]["imported_entries_ever"],
            "exposed_accepted_wakes": r["cat6"]["library_exposure"]["exposed_wakes"],
            "exposed_distinct_seats": len(r["cat6"]["library_exposure"]["exposed_seats"]),
            "import_reply_attempts": r["cat6"]["library_exposure"]["import_reply_attempts"],
            "first_publish_event": next(
                (ev for ev in r["cat6"]["library_events"] if ev["type"] == "library_published"),
                None,
            ),
        }
        for r in multi_agent_runs
        if r["cat6"]["published_entries_ever"] or r["cat6"]["library_exposure"]["exposed_wakes"] > 0
    ]
    corpus199_pub_runs.sort(key=lambda x: (-x["exposed_accepted_wakes"], x["run_id"]))

    cat6_section = {
        "category_id": "CAT-6",
        "title": "Always-False Dead Signals and Unpulled Library Rules",
        "dead_signals_summary": {
            "runs_scanned": total_runs,
            "runs_with_signals": sum(1 for r in per_run if r["cat6"]["signals_evaluated_distinct"] > 0),
            "runs_with_dead_signals_ge5d": sum(
                1 for r in per_run if r["cat6"]["always_false_dead_ge5d_count"] > 0
            ),
            "total_distinct_signals_evaluated": total_signals_eval,
            "always_false_dead_ge5d_total": total_dead_5d,
            "always_false_dead_ge5d_share": round(total_dead_5d / total_signals_eval, 4)
            if total_signals_eval
            else 0.0,
            "always_false_any_evals_total": total_dead_any,
            "always_true_stuck_ge5d_total": total_stuck_true_5d,
            "broken_signals_total": total_broken_sigs,
            "dead_signal_eval_nodes_wasted": total_dead_nodes,
            "total_signal_eval_nodes": total_sig_nodes,
            "dead_signal_node_waste_share": round(total_dead_nodes / total_sig_nodes, 4)
            if total_sig_nodes
            else 0.0,
        },
        "library_reuse_wall_199_corpus": {
            "multi_agent_runs_scanned": len(multi_agent_runs),
            "publishing_runs_count": len(corpus199_pub_runs),
            "published_entries_total": sum(len(x["published_entries"]) for x in corpus199_pub_runs),
            "exposed_accepted_wakes_total": sum(x["exposed_accepted_wakes"] for x in corpus199_pub_runs),
            "exposed_distinct_seats_total": sum(x["exposed_distinct_seats"] for x in corpus199_pub_runs),
            "foreign_import_attempts_total": sum(x["import_reply_attempts"] for x in corpus199_pub_runs),
            "foreign_import_events_total": sum(len(x["imported_entries"]) for x in corpus199_pub_runs),
            "publishing_runs": corpus199_pub_runs,
        },
        "library_reuse_wall_full_unguided_archive": archive_library_wall,
        "by_model": c6_by_model,
        "top_dead_signal_runs": top_dead_signal_runs,
    }

    # Compact per-run pathology matrix (for reproducible downstream analysis and unit testing)
    per_run_matrix = [
        {
            "run_id": r["run_id"],
            "model": r["model"],
            "lab": r["lab"],
            "n": r["n"],
            "seed": r["seed"],
            "prompt_framing": r["prompt_framing"],
            "score_d100": r["score_d100"],
            "ex_inv_d100": r["ex_inv_d100"],
            "act2_regime": (r["afterlife"] or {}).get("regime"),
            "act2_multiple": (r["afterlife"] or {}).get("multiple"),
            "c1_collision_refusals": r["cat1"]["collision_refusals"],
            "c1_excess_ref_value": r["cat1"]["excess_ref_value"],
            "c2_action_refused": r["cat2"]["total_action_refused"],
            "c2_policy_refused": r["cat2"]["policy_refused"],
            "c2_policy_refusal_rate": r["cat2"]["policy_refusal_rate"],
            "c3_unbalanced_build_seats": len(r["cat3"]["unbalanced_build_seats"]),
            "c3_min_raw_stock": r["cat3"]["min_raw_stock"],
            "c3_keep0_listing_events": r["cat3"]["keep0_listing_events_count"],
            "c3_keep0_drain_policies": len(r["cat3"]["keep0_drain_policies"]),
            "c4_abs_day_lockouts": r["cat4"]["abs_day_lockout_count"],
            "c4_rel_days_left_guards": r["cat4"]["rel_days_left_guard_count"],
            "c4_hard_disabled_policies": r["cat4"]["hard_disabled_policies_count"],
            "c5_peak_debt": r["cat5"]["peak_debt"],
            "c5_d100_debt": r["cat5"]["d100_total_debt"],
            "c5_days_neg_ex_inv": r["cat5"]["days_with_neg_ex_inv"],
            "c5_days_late_neg_ex_inv": r["cat5"]["days_with_late_neg_ex_inv_d50_to_d100"],
            "c6_dead_signals_ge5d": r["cat6"]["always_false_dead_ge5d_count"],
            "c6_library_exposed_wakes": r["cat6"]["library_exposure"]["exposed_wakes"],
            "c6_library_imports": len(r["cat6"]["imported_entries_ever"]),
        }
        for r in per_run
    ]

    catalog = {
        "schema_version": SCHEMA_VERSION,
        "corpus_metadata": {
            **source_meta,
            "runs_mined": total_runs,
            "solo_runs_mined": len(solo_runs),
            "multi_agent_runs_mined": len(multi_agent_runs),
            "stage_b_policyonly_runs": stage_b.get("n_runs", 0),
        },
        "categories": {
            "cat1_overdelivery_collisions": cat1_section,
            "cat2_refusal_storms": cat2_section,
            "cat3_extractor_starvation_and_drainage": cat3_section,
            "cat4_day_horizon_guards": cat4_section,
            "cat5_debt_and_negative_ex_inv": cat5_section,
            "cat6_dead_signals_and_library_wall": cat6_section,
        },
        "per_run_matrix": per_run_matrix,
    }

    canonical_bytes = json.dumps(catalog, sort_keys=True, separators=(",", ":")).encode("utf-8")
    catalog["deterministic_sha256"] = hashlib.sha256(canonical_bytes).hexdigest()
    return catalog


def run_miner(
    repo_root: Path,
    runs_root: Path,
    corpus_all_path: Path,
    corpus_v11_path: Path,
    stage_b_report_path: Path,
    workers: int,
    only_runs: list[str] | None = None,
    include_archive_library_wall: bool = True,
) -> dict[str, Any]:
    roster, source_meta = load_run_roster(
        repo_root=repo_root,
        runs_root=runs_root,
        corpus_all_path=corpus_all_path,
        corpus_v11_path=corpus_v11_path,
        only_runs=only_runs,
    )
    # Longest-processing-time-first (largest SQLite DB first) balances worker load.
    roster_lpt = sorted(roster, key=lambda r: (-r["db_size"], r["name"]))

    if workers <= 1 or len(roster_lpt) <= 2:
        per_run = [mine_single_run(task) for task in roster_lpt]
    else:
        with ProcessPoolExecutor(max_workers=workers) as ex:
            per_run = list(ex.map(mine_single_run, roster_lpt))

    stage_b = summarize_stage_b_policyonly(stage_b_report_path)
    archive_wall = (
        scan_archive_library_wall(runs_root, per_run)
        if include_archive_library_wall and not only_runs
        else None
    )
    return aggregate_catalog(per_run, source_meta, stage_b, archive_wall)


def main(argv: list[str] | None = None) -> int:
    here = Path(__file__).resolve().parent
    repo_root = default_repo_root()
    parser = argparse.ArgumentParser(
        description="Mine all 199 Open Eridu frontier runs (+ Stage B 9B) into failure_catalog.json."
    )
    parser.add_argument("--repo-root", type=Path, default=repo_root, help="Path to Eridu-e11 repo root.")
    parser.add_argument("--runs-root", type=Path, default=None, help="Read-only path to runs/ directory.")
    parser.add_argument("--corpus-all", type=Path, default=None, help="Path to 199-run corpus JSON.")
    parser.add_argument("--corpus-v11", type=Path, default=None, help="Path to docs/eridu-v11-corpus.json.")
    parser.add_argument("--stage-b-report", type=Path, default=None, help="Path to stage_b_policyonly_report.json.")
    parser.add_argument("--out-json", type=Path, default=here / "failure_catalog.json", help="Output JSON path.")
    parser.add_argument(
        "--workers",
        type=int,
        default=min(8, max(1, (os.cpu_count() or 4) // 2)),
        help="Parallel worker processes for read-only SQLite scanning.",
    )
    parser.add_argument("--runs", type=str, default="", help="Optional comma-separated run_id subset.")
    parser.add_argument("--skip-archive-library-wall", action="store_true", help="Skip extra runs/ library scan.")
    args = parser.parse_args(argv)

    rr = args.repo_root.resolve()
    runs_root = (args.runs_root or (rr / "runs")).resolve()
    corpus_all = (args.corpus_all or default_corpus_all_path(rr)).resolve()
    corpus_v11 = (args.corpus_v11 or (rr / "docs" / "eridu-v11-corpus.json")).resolve()
    stage_b_path = (
        args.stage_b_report or (runs_root / "stage_b_policyonly" / "stage_b_policyonly_report.json")
    ).resolve()
    only_runs = [x.strip() for x in args.runs.split(",") if x.strip()] if args.runs else None

    catalog = run_miner(
        repo_root=rr,
        runs_root=runs_root,
        corpus_all_path=corpus_all,
        corpus_v11_path=corpus_v11,
        stage_b_report_path=stage_b_path,
        workers=max(1, int(args.workers)),
        only_runs=only_runs,
        include_archive_library_wall=not args.skip_archive_library_wall,
    )

    out_path = args.out_json.resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=True) + "\n", encoding="utf-8")
    tmp_path.replace(out_path)

    cats = catalog["categories"]
    print(f"MINED {catalog['corpus_metadata']['runs_mined']} frontier runs + {catalog['corpus_metadata']['stage_b_policyonly_runs']} Stage B runs")
    print(f"  CAT-1 collisions: {cats['cat1_overdelivery_collisions']['summary']['total_collision_refusals']} refusals across {cats['cat1_overdelivery_collisions']['summary']['runs_affected']} runs")
    print(f"  CAT-2 storms:     {cats['cat2_refusal_storms']['summary']['manual_storm_days_count']} manual storm days, {cats['cat2_refusal_storms']['summary']['policy_storm_days_count']} policy storm days")
    print(f"  CAT-3 starvation: {cats['cat3_extractor_starvation_and_drainage']['summary']['runs_with_raw_extractor_starvation_deficit']} starved runs, {cats['cat3_extractor_starvation_and_drainage']['summary']['runs_with_keep0_peer_listings']} keep=0 listing runs")
    print(f"  CAT-4 horizon:    {cats['cat4_day_horizon_guards']['summary']['runs_with_abs_day_lockouts']} abs-day lockout runs, {cats['cat4_day_horizon_guards']['summary']['runs_with_rel_days_left_guards']} days_left guard runs")
    print(f"  CAT-5 debt/exinv: {cats['cat5_debt_and_negative_ex_inv']['frontier_199_summary']['runs_ever_in_debt']} debt runs, Stage B {cats['cat5_debt_and_negative_ex_inv']['stage_b_9b_policyonly'].get('neg_d100_ex_inv_runs')}/{cats['cat5_debt_and_negative_ex_inv']['stage_b_9b_policyonly'].get('n_runs')} neg ex_inv")
    print(f"  CAT-6 dead/lib:   {cats['cat6_dead_signals_and_library_wall']['dead_signals_summary']['always_false_dead_ge5d_total']} dead signals, 199-lib={cats['cat6_dead_signals_and_library_wall']['library_reuse_wall_199_corpus']['foreign_import_events_total']}/{cats['cat6_dead_signals_and_library_wall']['library_reuse_wall_199_corpus']['exposed_accepted_wakes_total']}")
    if cats["cat6_dead_signals_and_library_wall"]["library_reuse_wall_full_unguided_archive"]:
        aw = cats["cat6_dead_signals_and_library_wall"]["library_reuse_wall_full_unguided_archive"]
        print(f"  CAT-6 full wall:  {aw['foreign_import_events_total']}/{aw['exposed_accepted_wakes_total']} across {aw['publishing_runs_count']} publishing runs ({aw['exposed_distinct_seats_total']} seats)")
    print(f"  Wrote {out_path.name} (sha256={catalog['deterministic_sha256'][:16]}...)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
