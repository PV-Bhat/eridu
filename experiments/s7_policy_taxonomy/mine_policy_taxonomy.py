"""Mine E-10 policy AST taxonomy across all 199 complete Open Eridu frontier runs.

Reads (resolved relative to repository root, with optional ERIDU_CORPUS_PATH / ERIDU_RUNS_DIR env overrides):
  - ../Eridu/viewer/public/corpus/eridu-all-runs-corpus.json
  - runs/<run>/export/observer/snapshots/day-100.json

Writes (exclusively under this script's directory):
  - policy_taxonomy_stats.json
  - fig_s7_policy_grammar_heatmap.png (200 DPI)
"""

from __future__ import annotations

import json
import math
import os
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.colors as mcolors
from matplotlib.patches import Rectangle
import numpy as np
from scipy import stats

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
CORPUS_PATH = Path(
    os.environ.get(
        "ERIDU_CORPUS_PATH",
        str(REPO_ROOT.parent / "Eridu" / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json"),
    )
)
RUNS_DIR = Path(os.environ.get("ERIDU_RUNS_DIR", str(REPO_ROOT / "runs")))
OUT_JSON = SCRIPT_DIR / "policy_taxonomy_stats.json"
OUT_FIG = SCRIPT_DIR / "fig_s7_policy_grammar_heatmap.png"

# Canonical E-10 grammar tables (mirroring eridu/machine.py, read-only)
ECON_VERBS = ("build", "upgrade", "demolish", "give", "take", "deliver", "sell", "fill")
COORD_VERBS = (
    "list", "priority", "flag", "raise_flag", "clear_flag",
    "send", "tell", "broadcast", "group_message", "post", "compute",
    "set_signal", "add_signal", "pulse", "clear_signal", "wake", "sleep",
)
ALL_ACTION_VERBS = ECON_VERBS + COORD_VERBS
PROGRAM_VERBS = ("if", "for", "while", "let", "try", "break", "return")
SIGNAL_OPS = frozenset({"sig", "prev", "rose", "sig_exists"})

EXTRACTORS = frozenset({"farm", "flax field", "woodlot", "clay pit"})
PROCESSORS = frozenset({"bakery", "weavery", "kiln", "joinery", "winery"})
PROD_BUILDINGS = EXTRACTORS | PROCESSORS
ALL_BUILDINGS = PROD_BUILDINGS | {"house", "guild hall"}
MONUMENT_AND_CASTLE = frozenset({
    "castle", "market", "tavern", "town hall", "church", "temple", "watchtower", "great house",
})
CONSUMABLE_GOODS = frozenset({"bread", "cloth", "furniture", "wine"})
BUILD_MAT_GOODS = frozenset({"timber", "bricks"})
ESSENTIAL_GOODS = CONSUMABLE_GOODS | BUILD_MAT_GOODS
ALL_GOODS = frozenset({
    "grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "wine", "coin",
})

MODEL_ORDER = [
    "GPT-6.2 Astra",
    "GPT-6.2 Sol",
    "Gemini 4 Neon",
    "Claude Fable 5.2",
    "GPT-6.1 Terra",
    "Gemini 4 Hydrogen",
    "Claude Opus 5.5",
    "Inkling 2 Small",
    "Inkling 2 Mini",
]

REGIME_GROUPS_4 = ("accelerating", "linear", "decelerating", "stalled_reversal")
REGIME_GROUPS_ALL = ("accelerating", "linear", "decelerating", "stalled_reversal", "no_afterlife")


# ---------------------------------------------------------------------------
# AST utility functions (strictly iterative; zero recursion limits)
# ---------------------------------------------------------------------------

def expr_nodes_depth_ops(expr: Any) -> tuple[int, int, Counter[str]]:
    """Return (node_count, max_depth, op_counts) for an E-10 expression AST."""
    if not isinstance(expr, list) or not expr:
        return 1, 1, Counter()
    nodes = 0
    max_depth = 0
    ops: Counter[str] = Counter()
    stack: list[tuple[Any, int]] = [(expr, 1)]
    while stack:
        cur, depth = stack.pop()
        nodes += 1
        if depth > max_depth:
            max_depth = depth
        if isinstance(cur, list) and cur and isinstance(cur[0], str):
            ops[cur[0]] += 1
            for arg in cur[1:]:
                stack.append((arg, depth + 1))
    return nodes, max_depth, ops


def policy_ast_nodes_and_depth(pol: dict[str, Any]) -> tuple[int, int]:
    """Return (total_ast_nodes, max_nesting_depth) across when + do + else."""
    w_nodes, w_depth, _ = expr_nodes_depth_ops(pol.get("when"))
    total_nodes = w_nodes
    max_depth = w_depth

    def walk_block(steps: list[Any], base_depth: int) -> None:
        nonlocal total_nodes, max_depth
        stack: list[tuple[Any, int]] = [(st, base_depth) for st in (steps or [])]
        while stack:
            cur, d = stack.pop()
            if d > max_depth:
                max_depth = d
            if not isinstance(cur, list) or not cur or not isinstance(cur[0], str):
                total_nodes += 1
                continue
            total_nodes += 1
            v = cur[0].strip().lower()
            args = cur[1:]
            if v == "if":
                if args:
                    en, ed, _ = expr_nodes_depth_ops(args[0])
                    total_nodes += en
                    max_depth = max(max_depth, d + ed)
                if len(args) >= 2 and isinstance(args[1], list):
                    for s in args[1]:
                        stack.append((s, d + 1))
                if len(args) >= 3 and isinstance(args[2], list):
                    for s in args[2]:
                        stack.append((s, d + 1))
            elif v == "for":
                if len(args) >= 2 and isinstance(args[1], list):
                    for sa in args[1][1:]:
                        en, ed, _ = expr_nodes_depth_ops(sa)
                        total_nodes += en
                        max_depth = max(max_depth, d + ed)
                if len(args) >= 3 and isinstance(args[2], list):
                    for s in args[2]:
                        stack.append((s, d + 1))
            elif v == "while":
                if args:
                    en, ed, _ = expr_nodes_depth_ops(args[0])
                    total_nodes += en
                    max_depth = max(max_depth, d + ed)
                if len(args) >= 2 and isinstance(args[1], list):
                    for s in args[1]:
                        stack.append((s, d + 1))
            elif v == "let":
                if len(args) >= 2:
                    en, ed, _ = expr_nodes_depth_ops(args[1])
                    total_nodes += en
                    max_depth = max(max_depth, d + ed)
            elif v == "try":
                if args and isinstance(args[0], list):
                    for s in args[0]:
                        stack.append((s, d + 1))
            elif v in ("break", "return", "priority", "raise_flag", "clear_flag"):
                if v == "priority" and args and isinstance(args[0], list):
                    total_nodes += len(args[0])
                    max_depth = max(max_depth, d + 1)
            else:
                for a in args:
                    en, ed, _ = expr_nodes_depth_ops(a)
                    total_nodes += en
                    max_depth = max(max_depth, d + ed)

    walk_block(pol.get("do") or [], 1)
    walk_block(pol.get("else") or [], 1)
    return total_nodes, max_depth


def collect_lets(steps: list[Any], var_env: dict[str, list[Any]]) -> None:
    stack = list(steps or [])
    while stack:
        cur = stack.pop()
        if not isinstance(cur, list) or not cur or not isinstance(cur[0], str):
            continue
        v, args = cur[0].strip().lower(), cur[1:]
        if v == "let" and len(args) >= 2 and isinstance(args[0], str):
            var_env[args[0]].append(args[1])
        elif v == "if":
            if len(args) >= 2 and isinstance(args[1], list):
                stack.extend(args[1])
            if len(args) >= 3 and isinstance(args[2], list):
                stack.extend(args[2])
        elif v == "for" and len(args) >= 3 and isinstance(args[2], list):
            stack.extend(args[2])
        elif v == "while" and len(args) >= 2 and isinstance(args[1], list):
            stack.extend(args[1])
        elif v == "try" and args and isinstance(args[0], list):
            stack.extend(args[0])


def resolve_strings(expr: Any, var_env: dict[str, list[Any]]) -> set[str]:
    out: set[str] = set()
    stack = [expr]
    seen_vars: set[str] = set()
    while stack:
        cur = stack.pop()
        if isinstance(cur, str):
            out.add(cur)
        elif isinstance(cur, list) and cur:
            op = cur[0]
            if op == "var" and len(cur) >= 2 and isinstance(cur[1], str):
                vn = cur[1]
                if vn not in seen_vars and vn in var_env:
                    seen_vars.add(vn)
                    stack.extend(var_env[vn])
            elif op == "if" and len(cur) >= 4:
                stack.append(cur[2])
                stack.append(cur[3])
            elif op == "default" and len(cur) >= 3:
                stack.append(cur[1])
                stack.append(cur[2])
            else:
                for a in cur[1:]:
                    if isinstance(a, list):
                        stack.append(a)
    return out


def extract_signal_refs(expr: Any, seat_name: str) -> tuple[int, int]:
    """Return (total_signal_refs, cross_seat_signal_refs) in an expression."""
    total = 0
    cross = 0
    stack = [expr]
    seat_cf = seat_name.casefold()
    while stack:
        cur = stack.pop()
        if not isinstance(cur, list) or not cur or not isinstance(cur[0], str):
            continue
        op, args = cur[0], cur[1:]
        if op in SIGNAL_OPS and args:
            total += 1
            if len(args) == 2:
                owner = args[0]
                if owner == ["this_seat"]:
                    cross += 1
                elif isinstance(owner, str) and owner.strip().lstrip("@").casefold() != seat_cf:
                    cross += 1
            elif len(args) == 1 and isinstance(args[0], str) and "/" in args[0]:
                raw_o = args[0].split("/", 1)[0].strip().lstrip("@").casefold()
                if raw_o and raw_o != seat_cf:
                    cross += 1
        for a in args:
            if isinstance(a, list):
                stack.append(a)
    return total, cross


def inspect_time_guards(expr: Any) -> dict[str, bool]:
    """Extract day and days_left guard signatures from an expression."""
    out = {
        "has_days_left": False,
        "has_day": False,
        "days_left_gt_0": False,
        "days_left_ge_2": False,
        "days_left_ge_5": False,
        "days_left_ge_10": False,
        "days_left_eq_0": False,
        "day_le_act1": False,
        "day_eq_end": False,
    }
    flip = {"<": ">", "<=": ">=", ">": "<", ">=": "<=", "==": "==", "!=": "!="}
    stack = [expr]
    while stack:
        cur = stack.pop()
        if not isinstance(cur, list) or not cur:
            continue
        op = cur[0]
        if op == "days_left":
            out["has_days_left"] = True
        elif op == "day":
            out["has_day"] = True
        if op in flip and len(cur) == 3:
            a, b = cur[1], cur[2]
            for left, right, cop in ((a, b, op), (b, a, flip[op])):
                if left == ["days_left"] and isinstance(right, int) and not isinstance(right, bool):
                    if (cop == ">" and right >= 0) or (cop == ">=" and right >= 1):
                        out["days_left_gt_0"] = True
                    if (cop == ">" and right >= 1) or (cop == ">=" and right >= 2):
                        out["days_left_ge_2"] = True
                    if (cop == ">" and right >= 4) or (cop == ">=" and right >= 5):
                        out["days_left_ge_5"] = True
                    if (cop == ">" and right >= 9) or (cop == ">=" and right >= 10):
                        out["days_left_ge_10"] = True
                    if cop == "==" and right == 0:
                        out["days_left_eq_0"] = True
                elif left == ["day"] and isinstance(right, int) and not isinstance(right, bool):
                    if (cop == "<=" and right <= 100) or (cop == "<" and right <= 101):
                        out["day_le_act1"] = True
                    if cop == "==" and right == 100:
                        out["day_eq_end"] = True
                elif left == ["day"] and right == ["days"] and cop == "==":
                    out["day_eq_end"] = True
        for x in cur[1:]:
            if isinstance(x, list):
                stack.append(x)
    return out


def expr_const_cap_and_dynamic(expr: Any) -> tuple[list[int], bool]:
    """Detect fixed constant upper caps on building counts vs dynamic scaling targets."""
    const_caps: list[int] = []
    dyn = False
    stack = [expr]
    while stack:
        cur = stack.pop()
        if not isinstance(cur, list) or not cur:
            continue
        op = cur[0]
        if op in ("<", "<=", "==", ">", ">=") and len(cur) == 3:
            a, b = cur[1], cur[2]
            sa = json.dumps(a, separators=(",", ":"))
            sb = json.dumps(b, separators=(",", ":"))
            a_cnt = '"count"' in sa or '"count_ge"' in sa
            b_cnt = '"count"' in sb or '"count_ge"' in sb
            dyn_tokens = ('"workers"', '"house_need"', '"var"', '"sig"', '"free_workers"')
            if op in ("<", "<=", "=="):
                if a_cnt and isinstance(b, int) and not isinstance(b, bool):
                    const_caps.append(b)
                elif a_cnt and isinstance(b, list) and any(t in sb for t in dyn_tokens):
                    dyn = True
            if op in (">", ">=", "=="):
                if b_cnt and isinstance(a, int) and not isinstance(a, bool):
                    const_caps.append(a)
                elif b_cnt and isinstance(a, list) and any(t in sa for t in dyn_tokens):
                    dyn = True
        for x in cur[1:]:
            if isinstance(x, list):
                stack.append(x)
    return const_caps, dyn


def analyze_policy(pol: dict[str, Any], seat_name: str) -> dict[str, Any]:
    """Full AST dissection of one E-10 policy."""
    var_env: dict[str, list[Any]] = defaultdict(list)
    collect_lets(pol.get("do") or [], var_env)
    collect_lets(pol.get("else") or [], var_env)

    when_expr = pol.get("when")
    when_nodes, when_depth, when_ops = expr_nodes_depth_ops(when_expr)
    full_nodes, full_depth = policy_ast_nodes_and_depth(pol)
    pstr = json.dumps(pol, separators=(",", ":"))

    verbs: Counter[str] = Counter()
    prog_verbs: Counter[str] = Counter()
    all_exprs: list[Any] = [when_expr]

    build_targets: set[str] = set()
    build_uncapped_alive: set[str] = set()
    build_param = False
    upgrade_param = False
    upgrade_alive = False
    deliver_targets: set[str] = set()
    deliver_orders = False
    deliver_monuments = False
    sell_goods: set[str] = set()
    sell_reserved_goods: set[str] = set()
    sell_unbuf_buildmat: set[str] = set()
    sell_unbuf_consumable: set[str] = set()
    kp0_capacity_optimism = False
    list_goods: set[str] = set()
    list_keep0_essential: set[str] = set()
    adaptive_priority = False
    static_priority = False

    def walk(steps: list[Any], conds: list[Any], in_branch: bool) -> None:
        nonlocal build_param, upgrade_param, upgrade_alive
        nonlocal deliver_orders, deliver_monuments, kp0_capacity_optimism
        nonlocal adaptive_priority, static_priority

        for st in (steps or []):
            if not isinstance(st, list) or not st or not isinstance(st[0], str):
                continue
            v = st[0].strip().lower()
            args = st[1:]
            if v in PROGRAM_VERBS:
                prog_verbs[v] += 1
                if v == "if":
                    c = args[0] if args else True
                    if args:
                        all_exprs.append(c)
                    if len(args) >= 2 and isinstance(args[1], list):
                        walk(args[1], conds + [c], True)
                    if len(args) >= 3 and isinstance(args[2], list):
                        walk(args[2], conds + [["not", c]], True)
                elif v == "for":
                    if len(args) >= 2 and isinstance(args[1], list):
                        all_exprs.extend(args[1][1:])
                    if len(args) >= 3 and isinstance(args[2], list):
                        walk(args[2], conds, True)
                elif v == "while":
                    c = args[0] if args else True
                    if args:
                        all_exprs.append(c)
                    if len(args) >= 2 and isinstance(args[1], list):
                        walk(args[1], conds + [c], True)
                elif v == "let":
                    if len(args) >= 2:
                        all_exprs.append(args[1])
                        vs = json.dumps(args[1], separators=(",", ":"))
                        if '["max",0,["-",["house_need"' in vs and ('"count"' in vs or '"count_ge"' in vs):
                            kp0_capacity_optimism = True
                elif v == "try":
                    if args and isinstance(args[0], list):
                        walk(args[0], conds, in_branch)
            else:
                verbs[v] += 1
                all_exprs.extend(args)

                if v == "build" and args:
                    if isinstance(args[0], list):
                        build_param = True
                    tgts = resolve_strings(args[0], var_env) & ALL_BUILDINGS
                    build_targets.update(tgts)
                    killed = any(inspect_time_guards(c)["day_le_act1"] for c in conds)
                    if not killed:
                        caps: list[int] = []
                        dyn = False
                        for c in conds:
                            cc, dy = expr_const_cap_and_dynamic(c)
                            caps.extend(cc)
                            if dy:
                                dyn = True
                        if (
                            '"workers"' in pstr
                            or '"house_need"' in pstr
                            or '"free_workers"' in pstr
                            or isinstance(args[0], list)
                        ):
                            dyn = True
                        if dyn or not caps:
                            build_uncapped_alive.update(tgts)

                elif v == "upgrade" and args:
                    if isinstance(args[0], list):
                        upgrade_param = True
                    killed = any(inspect_time_guards(c)["day_le_act1"] for c in conds)
                    if not killed:
                        upgrade_alive = True

                elif v == "deliver" and args:
                    tgts = resolve_strings(args[0], var_env)
                    deliver_targets.update(tgts)
                    if tgts & MONUMENT_AND_CASTLE:
                        deliver_monuments = True
                    if not (tgts and tgts <= MONUMENT_AND_CASTLE):
                        deliver_orders = True

                elif v == "sell" and len(args) >= 3:
                    gs = resolve_strings(args[1], var_env) & ALL_GOODS
                    sell_goods.update(gs)
                    qs = json.dumps(args[2], separators=(",", ":"))
                    cstr = json.dumps(conds, separators=(",", ":"))
                    end_only = (
                        '["==",["days_left"],0]' in cstr
                        or '["==",["day"],100]' in cstr
                        or '["==",["day"],["days"]]' in cstr
                    )
                    has_reserve_expr = (
                        '"house_need"' in qs
                        or '"reserve"' in qs
                        or '"keep"' in qs
                        or '"-"' in qs
                        or '"house_need"' in cstr
                        or '"reserve"' in cstr
                    )
                    if has_reserve_expr:
                        sell_reserved_goods.update(gs)
                    is_full_stock = False
                    for g in gs:
                        if qs == f'["stock","{g}"]' or qs.startswith(f'["min",["stock","{g}"],'):
                            is_full_stock = True
                    if is_full_stock and not end_only and not ('"house_need"' in cstr or '"reserve"' in cstr):
                        if gs & BUILD_MAT_GOODS:
                            sell_unbuf_buildmat.update(gs & BUILD_MAT_GOODS)
                        if gs & CONSUMABLE_GOODS:
                            sell_unbuf_consumable.update(gs & CONSUMABLE_GOODS)

                elif v == "list" and len(args) >= 2:
                    gs = resolve_strings(args[0], var_env) & ALL_GOODS
                    list_goods.update(gs)
                    cstr = json.dumps(conds, separators=(",", ":"))
                    end_only = (
                        '["==",["days_left"],0]' in cstr
                        or '["==",["day"],100]' in cstr
                        or '["==",["day"],["days"]]' in cstr
                    )
                    if not end_only and (len(args) == 2 or args[2] == 0):
                        list_keep0_essential.update(gs & ESSENTIAL_GOODS)

                elif v == "priority":
                    if in_branch or when_expr is not True:
                        adaptive_priority = True
                    else:
                        static_priority = True

    walk(pol.get("do") or [], [when_expr], False)
    walk(pol.get("else") or [], [["not", when_expr]], True)

    when_tg = inspect_time_guards(when_expr)
    all_tg = dict(when_tg)
    total_sig_refs = 0
    cross_sig_refs = 0
    for e in all_exprs:
        tg = inspect_time_guards(e)
        for k, val in tg.items():
            if val:
                all_tg[k] = True
        ts, cs = extract_signal_refs(e, seat_name)
        total_sig_refs += ts
        cross_sig_refs += cs

    return {
        "when_nodes": when_nodes,
        "when_depth": when_depth,
        "full_nodes": full_nodes,
        "full_depth": full_depth,
        "verbs": verbs,
        "prog_verbs": prog_verbs,
        "build_targets": build_targets,
        "build_uncapped_alive": build_uncapped_alive,
        "build_param": build_param,
        "upgrade_param": upgrade_param,
        "upgrade_alive": upgrade_alive,
        "deliver_orders": deliver_orders,
        "deliver_monuments": deliver_monuments,
        "sell_goods": sell_goods,
        "sell_reserved_goods": sell_reserved_goods,
        "sell_unbuf_buildmat": sell_unbuf_buildmat,
        "sell_unbuf_consumable": sell_unbuf_consumable,
        "kp0_capacity_optimism": kp0_capacity_optimism,
        "list_goods": list_goods,
        "list_keep0_essential": list_keep0_essential,
        "adaptive_priority": adaptive_priority,
        "static_priority": static_priority,
        "when_tg": when_tg,
        "all_tg": all_tg,
        "total_sig_refs": total_sig_refs,
        "cross_sig_refs": cross_sig_refs,
    }


# ---------------------------------------------------------------------------
# Statistical helpers
# ---------------------------------------------------------------------------

def summary_stats(vals: list[float]) -> dict[str, float | int | None]:
    if not vals:
        return {"n": 0, "mean": None, "median": None, "p25": None, "p75": None, "p90": None, "min": None, "max": None}
    arr = np.asarray(vals, dtype=float)
    return {
        "n": int(len(arr)),
        "mean": round(float(np.mean(arr)), 4),
        "median": round(float(np.median(arr)), 4),
        "p25": round(float(np.percentile(arr, 25)), 4),
        "p75": round(float(np.percentile(arr, 75)), 4),
        "p90": round(float(np.percentile(arr, 90)), 4),
        "min": round(float(np.min(arr)), 4),
        "max": round(float(np.max(arr)), 4),
    }


def fisher_contrast(a1: int, n1: int, a2: int, n2: int) -> dict[str, Any]:
    b1 = n1 - a1
    b2 = n2 - a2
    or_exact, p_val = stats.fisher_exact([[a1, b1], [a2, b2]], alternative="two-sided")
    # Haldane-Anscombe corrected odds ratio + Wald 95% CI on log OR
    aa, bb, cc, dd = a1 + 0.5, b1 + 0.5, a2 + 0.5, b2 + 0.5
    or_ha = (aa * dd) / (bb * cc)
    se = math.sqrt(1.0 / aa + 1.0 / bb + 1.0 / cc + 1.0 / dd)
    ci_lo = math.exp(math.log(or_ha) - 1.96 * se)
    ci_hi = math.exp(math.log(or_ha) + 1.96 * se)
    return {
        "g1_k": int(a1),
        "g1_n": int(n1),
        "g1_pct": round(100.0 * a1 / n1, 2) if n1 else 0.0,
        "g2_k": int(a2),
        "g2_n": int(n2),
        "g2_pct": round(100.0 * a2 / n2, 2) if n2 else 0.0,
        "odds_ratio_exact": None if math.isinf(or_exact) or math.isnan(or_exact) else round(float(or_exact), 4),
        "odds_ratio_is_inf": bool(math.isinf(or_exact)),
        "odds_ratio_ha": round(float(or_ha), 4),
        "or_ha_ci95": [round(float(ci_lo), 4), round(float(ci_hi), 4)],
        "p_value": float(p_val),
    }


def mann_whitney_contrast(v1: list[float], v2: list[float]) -> dict[str, Any]:
    if not v1 or not v2:
        return {"u_stat": None, "p_value": None, "rank_biserial_r": None}
    res = stats.mannwhitneyu(v1, v2, alternative="two-sided")
    n1, n2 = len(v1), len(v2)
    r_rb = 1.0 - (2.0 * float(res.statistic)) / (n1 * n2)
    # Note: scipy U corresponds to v1 > v2, so (2*U)/(n1*n2) - 1 > 0 when v1 > v2
    r_pos = (2.0 * float(res.statistic)) / (n1 * n2) - 1.0
    return {
        "n1": n1,
        "n2": n2,
        "median1": round(float(np.median(v1)), 4),
        "median2": round(float(np.median(v2)), 4),
        "u_stat": round(float(res.statistic), 4),
        "p_value": float(res.pvalue),
        "rank_biserial_r": round(float(r_pos), 4),
    }


def bh_fdr(p_values: list[float]) -> list[float]:
    """Benjamini-Hochberg FDR q-values."""
    m = len(p_values)
    if m == 0:
        return []
    indexed = sorted(enumerate(p_values), key=lambda x: x[1])
    q_vals = [0.0] * m
    prev = 1.0
    for rank_idx in range(m - 1, -1, -1):
        orig_idx, p = indexed[rank_idx]
        rank = rank_idx + 1
        q = min(prev, p * m / rank)
        q_vals[orig_idx] = min(1.0, q)
        prev = q_vals[orig_idx]
    return q_vals


# ---------------------------------------------------------------------------
# Main mining pipeline
# ---------------------------------------------------------------------------

def mine_all() -> dict[str, Any]:
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    runs = corpus["runs"]
    assert len(runs) == 199, f"Expected 199 runs, found {len(runs)}"

    # Accumulators by model
    model_action_verbs: dict[str, Counter[str]] = defaultdict(Counter)
    model_prog_verbs: dict[str, Counter[str]] = defaultdict(Counter)
    model_verb_pol_hits: dict[str, Counter[str]] = defaultdict(Counter)
    model_prog_pol_hits: dict[str, Counter[str]] = defaultdict(Counter)
    model_build_targets: dict[str, Counter[str]] = defaultdict(Counter)
    model_deliver_cats: dict[str, Counter[str]] = defaultdict(Counter)
    model_meta: dict[str, Counter[str]] = defaultdict(Counter)
    model_pol_metrics: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    model_seat_metrics: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    model_sig_kinds: dict[str, Counter[str]] = defaultdict(Counter)

    global_pol_count = 0
    global_active_pols = 0
    global_paused_pols = 0
    global_signals = 0
    global_seats = 0

    per_run_records: list[dict[str, Any]] = []
    # Store verbatim exemplars for key motifs and traps
    exemplars: dict[str, list[dict[str, Any]]] = defaultdict(list)

    def maybe_record_exemplar(key: str, item: dict[str, Any], max_keep: int = 8) -> None:
        bucket = exemplars[key]
        if len(bucket) < max_keep:
            bucket.append(item)

    for run in runs:
        run_name = run["name"]
        model = run["model"]
        n_agents = int(run["n"])
        af = run.get("afterlife")
        if isinstance(af, dict):
            regime_raw = af["regime"]
            regime_4 = "stalled_reversal" if regime_raw in ("stalled", "reversal") else regime_raw
            d100_score = int(af["d100Score"])
            last_score = int(af["lastScore"])
            act2_mult = last_score / max(1, d100_score)
            accel_ratio = float(af["accelRatio"]) if af.get("accelRatio") is not None else None
        else:
            regime_raw = "no_afterlife"
            regime_4 = "no_afterlife"
            d100_score = int(run["score"])
            last_score = None
            act2_mult = None
            accel_ratio = None

        snap_path = RUNS_DIR / run_name / "export" / "observer" / "snapshots" / "day-100.json"
        snap = json.loads(snap_path.read_text(encoding="utf-8"))
        seats = snap["seats"]
        model_meta[model]["runs"] += 1
        model_meta[model]["seats"] += len(seats)
        global_seats += len(seats)

        # Run-level accumulators
        run_active_pols = 0
        run_paused_pols = 0
        run_signals = 0
        run_action_verbs: Counter[str] = Counter()
        run_prog_verbs: Counter[str] = Counter()
        run_when_nodes: list[float] = []
        run_when_depths: list[float] = []
        run_full_nodes: list[float] = []
        run_full_depths: list[float] = []
        run_seat_nodes: list[float] = []
        run_sig_ref_pols = 0
        run_cross_sig_ref_pols = 0
        run_days_left_pols = 0
        run_day_le_act1_pols = 0
        run_ctrl_steps = 0

        # Motif flags
        run_build_targets: set[str] = set()
        run_build_uncapped_alive: set[str] = set()
        run_has_upgrade = False
        run_upgrade_alive = False
        run_param_build = False
        run_param_upgrade = False
        run_guild_build = False
        run_has_list = False
        run_has_take = False
        run_has_give_fill = False
        run_has_reserved_sell = False
        run_has_order_deliver = False
        run_has_monument_deliver = False
        run_has_for_or_while = False
        run_adaptive_prio = False

        run_bu_killed_d100 = 0
        run_bu_days_left_ge10 = 0
        run_bu_total = 0
        run_unbuf_buildmat = False
        run_unbuf_consumable = False
        run_kp0_cap_opt = False
        run_list_keep0_ess = False

        for sname, seat in sorted(seats.items()):
            machine = (seat.get("auto") or {}).get("machine") or {}
            sigs = machine.get("signals") or {}
            pols = machine.get("policies") or {}
            paused = set(machine.get("paused") or [])

            n_sigs = len(sigs)
            run_signals += n_sigs
            global_signals += n_sigs
            model_meta[model]["signals"] += n_sigs
            for sig in sigs.values():
                model_sig_kinds[model][sig.get("kind", "unknown")] += 1

            seat_active_nodes = 0
            seat_active_pols = 0

            for pid in machine.get("policy_order", list(pols.keys())):
                pol = pols[pid]
                global_pol_count += 1
                if pid in paused:
                    global_paused_pols += 1
                    run_paused_pols += 1
                    model_meta[model]["paused_policies"] += 1
                    continue

                global_active_pols += 1
                run_active_pols += 1
                seat_active_pols += 1
                model_meta[model]["active_policies"] += 1

                info = analyze_policy(pol, sname)
                v = info["verbs"]
                pv = info["prog_verbs"]

                run_action_verbs.update(v)
                run_prog_verbs.update(pv)
                model_action_verbs[model].update(v)
                model_prog_verbs[model].update(pv)
                for vk in v:
                    model_verb_pol_hits[model][vk] += 1
                for pk in pv:
                    model_prog_pol_hits[model][pk] += 1

                if "build" in v:
                    for bt in info["build_targets"]:
                        model_build_targets[model][bt] += 1
                    if info["build_param"]:
                        model_build_targets[model]["_parameterized_var"] += 1
                if "deliver" in v:
                    if info["deliver_orders"]:
                        model_deliver_cats[model]["orders"] += 1
                    if info["deliver_monuments"]:
                        model_deliver_cats[model]["monuments_castle"] += 1

                run_when_nodes.append(info["when_nodes"])
                run_when_depths.append(info["when_depth"])
                run_full_nodes.append(info["full_nodes"])
                run_full_depths.append(info["full_depth"])
                seat_active_nodes += info["full_nodes"]

                ctrl_here = sum(pv.values())
                run_ctrl_steps += ctrl_here
                if info["total_sig_refs"] > 0:
                    run_sig_ref_pols += 1
                if info["cross_sig_refs"] > 0:
                    run_cross_sig_ref_pols += 1
                if info["all_tg"]["has_days_left"]:
                    run_days_left_pols += 1
                if info["all_tg"]["day_le_act1"]:
                    run_day_le_act1_pols += 1

                # Per-policy metrics by model
                mm = model_pol_metrics[model]
                mm["when_nodes"].append(info["when_nodes"])
                mm["when_depth"].append(info["when_depth"])
                mm["full_nodes"].append(info["full_nodes"])
                mm["full_depth"].append(info["full_depth"])
                mm["ctrl_steps"].append(ctrl_here)
                mm["action_steps"].append(sum(v.values()))
                mm["has_sig_ref"].append(1.0 if info["total_sig_refs"] > 0 else 0.0)
                mm["has_cross_sig_ref"].append(1.0 if info["cross_sig_refs"] > 0 else 0.0)
                mm["has_days_left"].append(1.0 if info["all_tg"]["has_days_left"] else 0.0)
                mm["has_days_left_eq_0"].append(1.0 if info["all_tg"]["days_left_eq_0"] else 0.0)
                mm["has_day_le_act1"].append(1.0 if info["all_tg"]["day_le_act1"] else 0.0)

                # Motif accumulation
                run_build_targets.update(info["build_targets"])
                run_build_uncapped_alive.update(info["build_uncapped_alive"])
                if "upgrade" in v:
                    run_has_upgrade = True
                    if info["upgrade_alive"]:
                        run_upgrade_alive = True
                if info["build_param"]:
                    run_param_build = True
                if info["upgrade_param"]:
                    run_param_upgrade = True
                if "guild hall" in info["build_targets"]:
                    run_guild_build = True
                if "list" in v:
                    run_has_list = True
                if "take" in v:
                    run_has_take = True
                if "give" in v or "fill" in v:
                    run_has_give_fill = True
                if info["sell_reserved_goods"]:
                    run_has_reserved_sell = True
                if info["deliver_orders"]:
                    run_has_order_deliver = True
                if info["deliver_monuments"]:
                    run_has_monument_deliver = True
                if "for" in pv or "while" in pv:
                    run_has_for_or_while = True
                if info["adaptive_priority"]:
                    run_adaptive_prio = True

                is_bu = ("build" in v or "upgrade" in v)
                if is_bu:
                    run_bu_total += 1
                    if info["when_tg"]["day_le_act1"]:
                        run_bu_killed_d100 += 1
                    if info["when_tg"]["days_left_ge_10"] or info["all_tg"]["days_left_ge_10"]:
                        run_bu_days_left_ge10 += 1

                if info["sell_unbuf_buildmat"]:
                    run_unbuf_buildmat = True
                if info["sell_unbuf_consumable"]:
                    run_unbuf_consumable = True
                if info["kp0_capacity_optimism"]:
                    run_kp0_cap_opt = True
                if info["list_keep0_essential"]:
                    run_list_keep0_ess = True

                # Capture verbatim exemplars from landmark runs
                ex_base = {
                    "run_id": run_name,
                    "model": model,
                    "n": n_agents,
                    "regime": regime_raw,
                    "act2_mult": round(act2_mult, 2) if act2_mult is not None else None,
                    "seat": sname,
                    "policy_id": pid,
                    "policy_name": pol.get("name"),
                    "full_nodes": info["full_nodes"],
                    "full_depth": info["full_depth"],
                    "when": pol.get("when"),
                    "do": pol.get("do"),
                }
                if run_name in ("sol-solo-01-b", "astra-castle-n3-02", "astra-castle-n20-02") and info["build_param"] and info["upgrade_param"]:
                    maybe_record_exemplar("param_io_planner", ex_base, 6)
                if run_name in ("astra-castle-n3-02", "astra-castle-n20-02", "sol-castle-n20-01") and ("list" in v or "take" in v) and ("for" in pv or "list" in v):
                    maybe_record_exemplar("peer_trade_list_take", ex_base, 6)
                if run_name == "neon-castle-n3-01" and is_bu and info["when_tg"]["day_le_act1"]:
                    maybe_record_exemplar("day_le_act1_sole_expiry_trap", ex_base, 4)
                if run_name == "terra-castle-02" and is_bu and info["when_tg"]["days_left_ge_10"]:
                    maybe_record_exemplar("early_days_left_cutoff_trap", ex_base, 4)
                if run_name == "neon-solo-01-b" and pid in ("p5", "p7", "p9"):
                    maybe_record_exemplar("neon_reversal_autopsy", ex_base, 4)
                if run_name == "opus-contrib-solo-02-a" and pid in ("p1", "p11", "p13"):
                    maybe_record_exemplar("zero_signal_static_loop", ex_base, 4)

            run_seat_nodes.append(seat_active_nodes)
            model_seat_metrics[model]["active_policies"].append(seat_active_pols)
            model_seat_metrics[model]["signals"].append(n_sigs)
            model_seat_metrics[model]["ast_nodes"].append(seat_active_nodes)

        # Compute run-level boolean motifs
        has_house = "house" in run_build_targets
        has_ext = bool(run_build_targets & EXTRACTORS)
        has_proc = bool(run_build_targets & PROCESSORS)
        has_prod = has_ext or has_proc

        unb_house = "house" in run_build_uncapped_alive
        unb_ext = bool(run_build_uncapped_alive & EXTRACTORS)
        unb_proc = bool(run_build_uncapped_alive & PROCESSORS)

        closed_loop_any_prod = has_house and has_prod and run_has_upgrade
        closed_loop_full_chain = has_house and has_ext and has_proc and run_has_upgrade
        unbounded_closed_loop_full = unb_house and unb_ext and unb_proc and run_upgrade_alive
        param_io_planner = run_param_build and run_param_upgrade
        guild_hall_scaling = run_guild_build
        peer_trade_list_take = run_has_list and run_has_take
        multi_channel_trade_pipeline = (
            run_has_reserved_sell and run_has_order_deliver and run_has_monument_deliver and run_has_for_or_while
        )
        adaptive_staffing_priority = run_adaptive_prio

        # Anti-patterns
        day_le_act1_sole_expiry_trap = (run_bu_killed_d100 > 0) and not unbounded_closed_loop_full
        early_days_left_cutoff_trap = (run_bu_days_left_ge10 > 0) and not param_io_planner
        kp0_unbuffered_buildmat_sell = run_unbuf_buildmat
        kp0_sell_all_trap_no_ext = (run_kp0_cap_opt or run_unbuf_buildmat or run_list_keep0_ess) and not has_ext
        unbalanced_expansion_no_extractors = (has_house or has_proc) and not has_ext
        capped_or_no_build_expansion = not bool(run_build_uncapped_alive)
        zero_signal_static_loop = (run_signals == 0) and (not run_has_for_or_while)
        zero_control_flow = not run_has_for_or_while

        total_act_calls = sum(run_action_verbs.values())
        motifs_dict = {
            "closed_loop_any_prod": closed_loop_any_prod,
            "closed_loop_full_chain": closed_loop_full_chain,
            "unbounded_closed_loop_full": unbounded_closed_loop_full,
            "param_io_planner": param_io_planner,
            "guild_hall_scaling": guild_hall_scaling,
            "peer_trade_list_take": peer_trade_list_take,
            "multi_channel_trade_pipeline": multi_channel_trade_pipeline,
            "adaptive_staffing_priority": adaptive_staffing_priority,
            "day_le_act1_sole_expiry_trap": day_le_act1_sole_expiry_trap,
            "early_days_left_cutoff_trap": early_days_left_cutoff_trap,
            "kp0_unbuffered_buildmat_sell": kp0_unbuffered_buildmat_sell,
            "kp0_sell_all_trap_no_ext": kp0_sell_all_trap_no_ext,
            "unbalanced_expansion_no_extractors": unbalanced_expansion_no_extractors,
            "capped_or_no_build_expansion": capped_or_no_build_expansion,
            "zero_signal_static_loop": zero_signal_static_loop,
            "zero_control_flow": zero_control_flow,
        }

        per_run_records.append({
            "name": run_name,
            "model": model,
            "lab": run["lab"],
            "n": n_agents,
            "seed": run["seed"],
            "prompt_framing": run["prompt_framing"],
            "d100_score": d100_score,
            "last_score": last_score,
            "act2_mult": round(act2_mult, 4) if act2_mult is not None else None,
            "accel_ratio": accel_ratio,
            "regime": regime_raw,
            "regime_4": regime_4,
            "active_policies": run_active_pols,
            "paused_policies": run_paused_pols,
            "signals": run_signals,
            "active_policies_per_seat": round(run_active_pols / max(1, len(seats)), 4),
            "signals_per_seat": round(run_signals / max(1, len(seats)), 4),
            "mean_when_ast_nodes": round(float(np.mean(run_when_nodes)), 4) if run_when_nodes else 0.0,
            "mean_when_ast_depth": round(float(np.mean(run_when_depths)), 4) if run_when_depths else 0.0,
            "mean_full_ast_nodes": round(float(np.mean(run_full_nodes)), 4) if run_full_nodes else 0.0,
            "mean_full_ast_depth": round(float(np.mean(run_full_depths)), 4) if run_full_depths else 0.0,
            "mean_seat_ast_nodes": round(float(np.mean(run_seat_nodes)), 4) if run_seat_nodes else 0.0,
            "signal_ref_policy_share": round(run_sig_ref_pols / max(1, run_active_pols), 4),
            "cross_sig_ref_policy_share": round(run_cross_sig_ref_pols / max(1, run_active_pols), 4),
            "days_left_policy_share": round(run_days_left_pols / max(1, run_active_pols), 4),
            "day_le_act1_policy_share": round(run_day_le_act1_pols / max(1, run_active_pols), 4),
            "control_flow_per_policy": round(run_ctrl_steps / max(1, run_active_pols), 4),
            "build_verb_share": round(run_action_verbs["build"] / max(1, total_act_calls), 4),
            "upgrade_verb_share": round(run_action_verbs["upgrade"] / max(1, total_act_calls), 4),
            "sell_verb_share": round(run_action_verbs["sell"] / max(1, total_act_calls), 4),
            "deliver_verb_share": round(run_action_verbs["deliver"] / max(1, total_act_calls), 4),
            "motifs": motifs_dict,
        })

    # -----------------------------------------------------------------------
    # Build action-verb and condition-complexity tables by model
    # -----------------------------------------------------------------------
    action_verbs_by_model: dict[str, Any] = {}
    condition_complexity_by_model: dict[str, Any] = {}

    all_av: Counter[str] = Counter()
    all_pv: Counter[str] = Counter()
    all_v_hits: Counter[str] = Counter()
    all_p_hits: Counter[str] = Counter()
    all_pol_m: dict[str, list[float]] = defaultdict(list)
    all_seat_m: dict[str, list[float]] = defaultdict(list)

    for m in MODEL_ORDER:
        all_av.update(model_action_verbs[m])
        all_pv.update(model_prog_verbs[m])
        all_v_hits.update(model_verb_pol_hits[m])
        all_p_hits.update(model_prog_pol_hits[m])
        for k, vals in model_pol_metrics[m].items():
            all_pol_m[k].extend(vals)
        for k, vals in model_seat_metrics[m].items():
            all_seat_m[k].extend(vals)

        meta = model_meta[m]
        act_p = meta["active_policies"]
        tot_av = sum(model_action_verbs[m].values())
        tot_pv = sum(model_prog_verbs[m].values())

        action_verbs_by_model[m] = {
            "runs": int(meta["runs"]),
            "seats": int(meta["seats"]),
            "active_policies": int(act_p),
            "paused_policies": int(meta["paused_policies"]),
            "signals": int(meta["signals"]),
            "total_action_verb_calls": int(tot_av),
            "total_program_verb_calls": int(tot_pv),
            "action_verb_counts": {v: int(model_action_verbs[m][v]) for v in ALL_ACTION_VERBS},
            "action_verb_share_pct": {
                v: round(100.0 * model_action_verbs[m][v] / max(1, tot_av), 2) for v in ALL_ACTION_VERBS
            },
            "action_verb_policy_prevalence_pct": {
                v: round(100.0 * model_verb_pol_hits[m][v] / max(1, act_p), 2) for v in ALL_ACTION_VERBS
            },
            "program_verb_counts": {pv: int(model_prog_verbs[m][pv]) for pv in PROGRAM_VERBS},
            "program_verb_policy_prevalence_pct": {
                pv: round(100.0 * model_prog_pol_hits[m][pv] / max(1, act_p), 2) for pv in PROGRAM_VERBS
            },
            "build_target_policy_counts": dict(sorted(model_build_targets[m].items(), key=lambda kv: -kv[1])),
            "deliver_category_policy_counts": dict(model_deliver_cats[m]),
            "signal_kind_counts": dict(model_sig_kinds[m]),
        }

        pm = model_pol_metrics[m]
        sm = model_seat_metrics[m]
        condition_complexity_by_model[m] = {
            "when_ast_nodes": summary_stats(pm["when_nodes"]),
            "when_ast_depth": summary_stats(pm["when_depth"]),
            "full_policy_ast_nodes": summary_stats(pm["full_nodes"]),
            "full_policy_ast_depth": summary_stats(pm["full_depth"]),
            "ctrl_steps_per_policy": summary_stats(pm["ctrl_steps"]),
            "action_steps_per_policy": summary_stats(pm["action_steps"]),
            "seat_active_policies": summary_stats(sm["active_policies"]),
            "seat_signals": summary_stats(sm["signals"]),
            "seat_ast_nodes": summary_stats(sm["ast_nodes"]),
            "signal_ref_policy_pct": round(100.0 * float(np.mean(pm["has_sig_ref"])), 2),
            "cross_seat_signal_ref_policy_pct": round(100.0 * float(np.mean(pm["has_cross_sig_ref"])), 2),
            "days_left_guard_policy_pct": round(100.0 * float(np.mean(pm["has_days_left"])), 2),
            "days_left_eq_0_policy_pct": round(100.0 * float(np.mean(pm["has_days_left_eq_0"])), 2),
            "day_le_act1_guard_policy_pct": round(100.0 * float(np.mean(pm["has_day_le_act1"])), 2),
        }

    # Global ALL summary
    tot_av_all = sum(all_av.values())
    tot_pv_all = sum(all_pv.values())
    action_verbs_by_model["ALL"] = {
        "runs": len(runs),
        "seats": global_seats,
        "active_policies": global_active_pols,
        "paused_policies": global_paused_pols,
        "signals": global_signals,
        "total_action_verb_calls": int(tot_av_all),
        "total_program_verb_calls": int(tot_pv_all),
        "action_verb_counts": {v: int(all_av[v]) for v in ALL_ACTION_VERBS},
        "action_verb_share_pct": {
            v: round(100.0 * all_av[v] / max(1, tot_av_all), 2) for v in ALL_ACTION_VERBS
        },
        "action_verb_policy_prevalence_pct": {
            v: round(100.0 * all_v_hits[v] / max(1, global_active_pols), 2) for v in ALL_ACTION_VERBS
        },
        "program_verb_counts": {pv: int(all_pv[pv]) for pv in PROGRAM_VERBS},
        "program_verb_policy_prevalence_pct": {
            pv: round(100.0 * all_p_hits[pv] / max(1, global_active_pols), 2) for pv in PROGRAM_VERBS
        },
    }
    condition_complexity_by_model["ALL"] = {
        "when_ast_nodes": summary_stats(all_pol_m["when_nodes"]),
        "when_ast_depth": summary_stats(all_pol_m["when_depth"]),
        "full_policy_ast_nodes": summary_stats(all_pol_m["full_nodes"]),
        "full_policy_ast_depth": summary_stats(all_pol_m["full_depth"]),
        "ctrl_steps_per_policy": summary_stats(all_pol_m["ctrl_steps"]),
        "action_steps_per_policy": summary_stats(all_pol_m["action_steps"]),
        "seat_active_policies": summary_stats(all_seat_m["active_policies"]),
        "seat_signals": summary_stats(all_seat_m["signals"]),
        "seat_ast_nodes": summary_stats(all_seat_m["ast_nodes"]),
        "signal_ref_policy_pct": round(100.0 * float(np.mean(all_pol_m["has_sig_ref"])), 2),
        "cross_seat_signal_ref_policy_pct": round(100.0 * float(np.mean(all_pol_m["has_cross_sig_ref"])), 2),
        "days_left_guard_policy_pct": round(100.0 * float(np.mean(all_pol_m["has_days_left"])), 2),
        "days_left_eq_0_policy_pct": round(100.0 * float(np.mean(all_pol_m["has_days_left_eq_0"])), 2),
        "day_le_act1_guard_policy_pct": round(100.0 * float(np.mean(all_pol_m["has_day_le_act1"])), 2),
    }

    # -----------------------------------------------------------------------
    # Statistical Fisher enrichment across Act II Regimes (n = 179 continuations)
    # -----------------------------------------------------------------------
    motif_names = list(per_run_records[0]["motifs"].keys())
    cont_runs = [r for r in per_run_records if r["regime_4"] in REGIME_GROUPS_4]
    assert len(cont_runs) == 179, f"Expected 179 continuations, got {len(cont_runs)}"

    by_reg = {g: [r for r in per_run_records if r["regime_4"] == g] for g in REGIME_GROUPS_ALL}
    assert len(by_reg["accelerating"]) == 12
    assert len(by_reg["linear"]) == 136
    assert len(by_reg["decelerating"]) == 26
    assert len(by_reg["stalled_reversal"]) == 5
    assert len(by_reg["no_afterlife"]) == 20

    motif_enrichment: dict[str, Any] = {}
    acc_vs_rest_pvals: list[float] = []
    sr_vs_rest_pvals: list[float] = []

    for mname in motif_names:
        counts_by_group = {}
        for g in REGIME_GROUPS_ALL:
            sub = by_reg[g]
            k = sum(1 for x in sub if x["motifs"][mname])
            counts_by_group[g] = {"k": k, "n": len(sub), "pct": round(100.0 * k / max(1, len(sub)), 2)}

        acc_k = counts_by_group["accelerating"]["k"]
        lin_k = counts_by_group["linear"]["k"]
        dec_k = counts_by_group["decelerating"]["k"]
        sr_k = counts_by_group["stalled_reversal"]["k"]
        rest_k = lin_k + dec_k + sr_k

        c_acc_rest = fisher_contrast(acc_k, 12, rest_k, 167)
        c_acc_lin = fisher_contrast(acc_k, 12, lin_k, 136)
        c_acc_dec = fisher_contrast(acc_k, 12, dec_k, 26)
        c_acc_sr = fisher_contrast(acc_k, 12, sr_k, 5)
        c_sr_rest = fisher_contrast(sr_k, 5, acc_k + lin_k + dec_k, 174)
        c_decsr_acclin = fisher_contrast(dec_k + sr_k, 31, acc_k + lin_k, 148)

        # Chi-square / omnibus check across 4 regimes (4x2 table)
        tab4 = np.array([[acc_k, 12 - acc_k], [lin_k, 136 - lin_k], [dec_k, 26 - dec_k], [sr_k, 5 - sr_k]])
        if np.all(tab4.sum(axis=0) > 0):
            chi2_stat, chi2_p, _, _ = stats.chi2_contingency(tab4)
        else:
            chi2_stat, chi2_p = 0.0, 1.0

        acc_vs_rest_pvals.append(c_acc_rest["p_value"])
        sr_vs_rest_pvals.append(c_sr_rest["p_value"])

        # Model-level breakdown across all 199 runs
        by_model_m = {}
        for mod in MODEL_ORDER:
            msub = [x for x in per_run_records if x["model"] == mod]
            mk = sum(1 for x in msub if x["motifs"][mname])
            by_model_m[mod] = {"k": mk, "n": len(msub), "pct": round(100.0 * mk / max(1, len(msub)), 2)}

        motif_enrichment[mname] = {
            "by_regime": counts_by_group,
            "by_model_all_199": by_model_m,
            "omnibus_4x2_chi2": {"chi2": round(float(chi2_stat), 4), "p_value": float(chi2_p)},
            "fisher_acc_vs_other_cont": c_acc_rest,
            "fisher_acc_vs_linear": c_acc_lin,
            "fisher_acc_vs_decelerating": c_acc_dec,
            "fisher_acc_vs_stalled_reversal": c_acc_sr,
            "fisher_sr_vs_other_cont": c_sr_rest,
            "fisher_dec_sr_vs_acc_lin": c_decsr_acclin,
        }

    # Add BH-FDR q-values
    q_acc = bh_fdr(acc_vs_rest_pvals)
    q_sr = bh_fdr(sr_vs_rest_pvals)
    for idx, mname in enumerate(motif_names):
        motif_enrichment[mname]["fisher_acc_vs_other_cont"]["fdr_q"] = float(q_acc[idx])
        motif_enrichment[mname]["fisher_sr_vs_other_cont"]["fdr_q"] = float(q_sr[idx])

    # Multi-agent (N >= 2) sensitivity for peer_trade_list_take
    ma_by_reg = {g: [r for r in by_reg[g] if r["n"] >= 2] for g in REGIME_GROUPS_ALL}
    ma_peer_counts = {}
    for g in REGIME_GROUPS_ALL:
        sub = ma_by_reg[g]
        k = sum(1 for x in sub if x["motifs"]["peer_trade_list_take"])
        ma_peer_counts[g] = {"k": k, "n": len(sub), "pct": round(100.0 * k / max(1, len(sub)), 2)}
    ma_rest_n = ma_peer_counts["linear"]["n"] + ma_peer_counts["decelerating"]["n"] + ma_peer_counts["stalled_reversal"]["n"]
    ma_rest_k = ma_peer_counts["linear"]["k"] + ma_peer_counts["decelerating"]["k"] + ma_peer_counts["stalled_reversal"]["k"]
    motif_enrichment["peer_trade_list_take_multi_agent_n_ge_2"] = {
        "note": "Sensitivity restricted to multi-agent runs (N >= 2) where peer list+take is physically possible.",
        "by_regime": ma_peer_counts,
        "fisher_acc_vs_other_cont": fisher_contrast(
            ma_peer_counts["accelerating"]["k"], ma_peer_counts["accelerating"]["n"], ma_rest_k, ma_rest_n
        ),
        "fisher_acc_vs_linear": fisher_contrast(
            ma_peer_counts["accelerating"]["k"], ma_peer_counts["accelerating"]["n"],
            ma_peer_counts["linear"]["k"], ma_peer_counts["linear"]["n"]
        ),
        "fisher_acc_vs_decelerating": fisher_contrast(
            ma_peer_counts["accelerating"]["k"], ma_peer_counts["accelerating"]["n"],
            ma_peer_counts["decelerating"]["k"], ma_peer_counts["decelerating"]["n"]
        ),
        "fisher_acc_vs_stalled_reversal": fisher_contrast(
            ma_peer_counts["accelerating"]["k"], ma_peer_counts["accelerating"]["n"],
            ma_peer_counts["stalled_reversal"]["k"], ma_peer_counts["stalled_reversal"]["n"]
        ),
    }

    # -----------------------------------------------------------------------
    # Continuous AST complexity Mann-Whitney & Kruskal-Wallis tests across regimes
    # -----------------------------------------------------------------------
    cont_metrics = [
        "mean_full_ast_nodes",
        "mean_seat_ast_nodes",
        "mean_full_ast_depth",
        "mean_when_ast_nodes",
        "mean_when_ast_depth",
        "active_policies_per_seat",
        "signals_per_seat",
        "signal_ref_policy_share",
        "cross_sig_ref_policy_share",
        "control_flow_per_policy",
        "days_left_policy_share",
        "day_le_act1_policy_share",
        "build_verb_share",
        "upgrade_verb_share",
        "sell_verb_share",
        "deliver_verb_share",
    ]
    continuous_enrichment: dict[str, Any] = {}
    mw_acc_pvals: list[float] = []
    act2_mults = [float(r["act2_mult"]) for r in cont_runs]
    accel_valid_runs = [r for r in cont_runs if r["accel_ratio"] is not None]
    accel_ratios = [float(r["accel_ratio"]) for r in accel_valid_runs]

    for cm in cont_metrics:
        gvals = {g: [float(r[cm]) for r in by_reg[g]] for g in REGIME_GROUPS_ALL}
        rest_vals = gvals["linear"] + gvals["decelerating"] + gvals["stalled_reversal"]
        non_sr_vals = gvals["accelerating"] + gvals["linear"] + gvals["decelerating"]
        kw_h, kw_p = stats.kruskal(
            gvals["accelerating"], gvals["linear"], gvals["decelerating"], gvals["stalled_reversal"]
        )
        mw_acc_rest = mann_whitney_contrast(gvals["accelerating"], rest_vals)
        mw_acc_lin = mann_whitney_contrast(gvals["accelerating"], gvals["linear"])
        mw_acc_dec = mann_whitney_contrast(gvals["accelerating"], gvals["decelerating"])
        mw_acc_sr = mann_whitney_contrast(gvals["accelerating"], gvals["stalled_reversal"])
        mw_sr_rest = mann_whitney_contrast(gvals["stalled_reversal"], non_sr_vals)

        all_cont_vals = [float(r[cm]) for r in cont_runs]
        sp_mult_r, sp_mult_p = stats.spearmanr(all_cont_vals, act2_mults)
        accel_cm_vals = [float(r[cm]) for r in accel_valid_runs]
        sp_acc_r, sp_acc_p = stats.spearmanr(accel_cm_vals, accel_ratios)

        mw_acc_pvals.append(mw_acc_rest["p_value"])
        continuous_enrichment[cm] = {
            "by_regime": {g: summary_stats(gvals[g]) for g in REGIME_GROUPS_ALL},
            "kruskal_wallis_4regimes": {"H": round(float(kw_h), 4), "p_value": float(kw_p)},
            "mw_acc_vs_other_cont": mw_acc_rest,
            "mw_acc_vs_linear": mw_acc_lin,
            "mw_acc_vs_decelerating": mw_acc_dec,
            "mw_acc_vs_stalled_reversal": mw_acc_sr,
            "mw_sr_vs_other_cont": mw_sr_rest,
            "spearman_vs_act2_mult": {"n": len(all_cont_vals), "rho": round(float(sp_mult_r), 4), "p_value": float(sp_mult_p)},
            "spearman_vs_accel_ratio": {"n": len(accel_cm_vals), "rho": round(float(sp_acc_r), 4), "p_value": float(sp_acc_p)},
        }

    q_mw = bh_fdr(mw_acc_pvals)
    for idx, cm in enumerate(cont_metrics):
        continuous_enrichment[cm]["mw_acc_vs_other_cont"]["fdr_q"] = float(q_mw[idx])

    result = {
        "metadata": {
            "schema_version": "eridu-s7-policy-taxonomy-1.0",
            "corpus_path": "../Eridu/viewer/public/corpus/eridu-all-runs-corpus.json",
            "runs_dir": "runs",
            "corpus_schema_version": corpus["schemaVersion"],
            "corpus_full_series_sha256": corpus["fullSeriesSha256"],
            "total_complete_runs": len(runs),
            "total_continuations": len(cont_runs),
            "no_continuation_runs": len(by_reg["no_afterlife"]),
            "regime_counts_4group": {g: len(by_reg[g]) for g in REGIME_GROUPS_ALL},
            "regime_counts_raw": dict(Counter(r["regime"] for r in per_run_records)),
            "total_seats": global_seats,
            "total_policies_installed": global_pol_count,
            "total_policies_active": global_active_pols,
            "total_policies_paused": global_paused_pols,
            "total_signals_installed": global_signals,
            "model_order": MODEL_ORDER,
        },
        "action_verbs_by_model": action_verbs_by_model,
        "condition_complexity_by_model": condition_complexity_by_model,
        "motif_enrichment": motif_enrichment,
        "continuous_complexity_enrichment": continuous_enrichment,
        "exemplars": dict(exemplars),
        "per_run_records": per_run_records,
    }
    return result


# ---------------------------------------------------------------------------
# Publication-grade 200-DPI Matplotlib Heatmap Figure (Dawn / Archival Parchment)
# ---------------------------------------------------------------------------

def fmt_p(p: float) -> str:
    if p < 1e-4:
        return f"p={p:.1e}***"
    if p < 1e-3:
        return f"p={p:.4f}***"
    if p < 0.01:
        return f"p={p:.3f}**"
    if p < 0.05:
        return f"p={p:.3f}*"
    return f"p={p:.2f} ns"


def render_figure(data: dict[str, Any]) -> None:
    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "axes.edgecolor": "#cfc6b6",
        "axes.linewidth": 0.9,
        "xtick.color": "#1c2430",
        "ytick.color": "#1c2430",
        "text.color": "#1c2430",
    })

    PARCHMENT = "#faf6ee"
    CARD_BG = "#fffdf8"
    INK = "#1c2430"
    MUTED = "#525d6d"
    LAPIS = "#24476e"
    DAWN_ORANGE = "#f08a45"
    TERRACOTTA = "#b84327"
    RULE = "#d4cbb9"

    # Custom perceptual colormaps harmonized with Dawn Parchment
    cmap_lapis = mcolors.LinearSegmentedColormap.from_list(
        "parchment_lapis", ["#fffdf8", "#e3ecf4", "#9ab9d4", "#4d7aa3", "#24476e", "#152b45"]
    )
    cmap_pos = mcolors.LinearSegmentedColormap.from_list(
        "parchment_pos", ["#fffdf8", "#e1eef5", "#89b7cf", "#3a789e", "#1d4b6e"]
    )
    cmap_trap = mcolors.LinearSegmentedColormap.from_list(
        "parchment_trap", ["#fffdf8", "#fcebd9", "#f6be8d", "#e87d3e", "#b53c20"]
    )

    fig = plt.figure(figsize=(19.5, 9.8), dpi=200, facecolor=PARCHMENT)
    gs = fig.add_gridspec(
        nrows=1,
        ncols=2,
        width_ratios=[1.22, 1.0],
        left=0.145,
        right=0.915,
        top=0.80,
        bottom=0.16,
        wspace=0.39,
    )
    ax1 = fig.add_subplot(gs[0, 0])
    ax2 = fig.add_subplot(gs[0, 1])

    # =========================================================================
    # PANEL A: Action & Control-Flow Verb Grammar by Model Family (All 9 Models)
    # =========================================================================
    econ_cols = ["build", "upgrade", "deliver", "sell", "list", "take", "give", "priority"]
    ctrl_cols = ["if", "let", "for", "try"]
    cols_a = econ_cols + ctrl_cols
    col_labels_a = [
        "build", "upgrade", "deliver", "sell", "list", "take", "give", "priority",
        "if", "let", "for", "try",
    ]

    mat_a = np.zeros((len(MODEL_ORDER), len(cols_a)), dtype=float)
    row_labels_a = []
    avm = data["action_verbs_by_model"]
    ccm = data["condition_complexity_by_model"]
    for i, m in enumerate(MODEL_ORDER):
        info = avm[m]
        med_nodes = ccm[m]["full_policy_ast_nodes"]["median"]
        row_labels_a.append(f"{m}\n({info['runs']} runs | {info['active_policies']:,} pol | med {med_nodes:.0f} nodes)")
        for j, col in enumerate(cols_a):
            if j < len(econ_cols):
                mat_a[i, j] = info["action_verb_policy_prevalence_pct"][col]
            else:
                mat_a[i, j] = info["program_verb_policy_prevalence_pct"][col]

    ax1.set_facecolor(CARD_BG)
    im1 = ax1.imshow(mat_a, cmap=cmap_lapis, aspect="auto", vmin=0.0, vmax=80.0)

    # Cell annotations
    for i in range(mat_a.shape[0]):
        for j in range(mat_a.shape[1]):
            val = mat_a[i, j]
            txt_color = "#ffffff" if val >= 42.0 else INK
            lbl = f"{val:.1f}" if val < 10.0 and val > 0 else f"{val:.0f}"
            ax1.text(j, i, lbl, ha="center", va="center", fontsize=8.8, fontweight="bold" if val >= 25.0 else "normal", color=txt_color)

    # Subtle gridlines + vertical split between Economic/Market verbs and Control-Flow verbs
    ax1.set_xticks(np.arange(len(cols_a)))
    ax1.set_xticklabels(col_labels_a, fontsize=9.2, fontweight="bold", rotation=32, ha="right")
    ax1.set_yticks(np.arange(len(MODEL_ORDER)))
    ax1.set_yticklabels(row_labels_a, fontsize=8.5, linespacing=1.18)

    ax1.set_xticks(np.arange(-0.5, len(cols_a), 1), minor=True)
    ax1.set_yticks(np.arange(-0.5, len(MODEL_ORDER), 1), minor=True)
    ax1.grid(which="minor", color="#e9e1d2", linestyle="-", linewidth=0.7)
    ax1.tick_params(which="minor", bottom=False, left=False)
    ax1.axvline(len(econ_cols) - 0.5, color=DAWN_ORANGE, linewidth=2.2, zorder=5)

    # Top group labels above Panel A (well below title, zero overlap)
    ax1.text(
        (len(econ_cols) - 1) / 2.0, -0.68, "ECONOMIC & COORDINATION VERBS",
        ha="center", va="bottom", fontsize=8.4, fontweight="bold", color=LAPIS,
    )
    ax1.text(
        len(econ_cols) + (len(ctrl_cols) - 1) / 2.0, -0.68, "CONTROL FLOW",
        ha="center", va="bottom", fontsize=8.4, fontweight="bold", color=TERRACOTTA,
    )
    ax1.set_title(
        "A. E-10 Verb Prevalence by Model Family (% of Active Policies)",
        fontsize=12.0, fontweight="bold", loc="left", pad=34, color=INK,
    )

    # Compact horizontal colorbar under Panel A
    cbar_ax1 = fig.add_axes([0.145, 0.068, 0.36, 0.016])
    cb1 = fig.colorbar(im1, cax=cbar_ax1, orientation="horizontal")
    cb1.set_label("% of active E-10 policies containing verb (capped at 80% scale)", fontsize=8.4, color=MUTED)
    cb1.ax.tick_params(labelsize=8.0, colors=MUTED)
    cb1.outline.set_edgecolor(RULE)

    # =========================================================================
    # PANEL B: Structural Motif Enrichment Across Act II Regimes (n = 179)
    # =========================================================================
    pos_motifs = [
        ("param_io_planner", "Parameterized I/O Planner\n(for + build/upgrade var)"),
        ("unbounded_closed_loop_full", "Unbounded Full-Chain Loop\n(house + ext + proc + upg)"),
        ("peer_trade_list_take_multi_agent_n_ge_2", "Peer Market Pipeline (N>=2)\n(automated list + take)"),
        ("guild_hall_scaling", "Guild Hall Action Scaling\n(build guild hall policy)"),
        ("adaptive_staffing_priority", "Adaptive Staffing Priority\n(conditional priority switch)"),
    ]
    trap_motifs = [
        ("capped_or_no_build_expansion", "Capped / No Dynamic Builds\n(fixed count caps or 0 builds)"),
        ("zero_control_flow", "Zero Control-Flow Loops\n(no for / while iteration)"),
        ("kp0_sell_all_trap_no_ext", "kp=0 Sell-All Trap (No Ext.)\n(unbuffered sell + no extractors)"),
        ("day_le_act1_sole_expiry_trap", "Act-I day<=100 Expiry Trap\n(no unbounded loop backup)"),
        ("zero_signal_static_loop", "Zero-Signal Static Policies\n(0 signals + 0 loops)"),
    ]
    all_rows_b = pos_motifs + trap_motifs
    reg_cols = ["accelerating", "linear", "decelerating", "stalled_reversal"]
    reg_labels = [
        "Accelerating\n(n=12)",
        "Linear\n(n=136)",
        "Decelerating\n(n=26)",
        "Stalled/Rev.\n(n=5)",
    ]

    ax2.set_facecolor(CARD_BG)
    n_rows_b = len(all_rows_b)
    n_cols_b = len(reg_cols)
    ax2.set_xlim(-0.5, n_cols_b - 0.5)
    ax2.set_ylim(n_rows_b - 0.5, -0.5)

    me = data["motif_enrichment"]
    for i, (mkey, _) in enumerate(all_rows_b):
        is_trap = i >= len(pos_motifs)
        cmap_use = cmap_trap if is_trap else cmap_pos
        reg_map = me[mkey]["by_regime"]
        for j, rg in enumerate(reg_cols):
            cell = reg_map[rg]
            pct = cell["pct"]
            k, n = cell["k"], cell["n"]
            norm_val = min(1.0, pct / 100.0)
            color = cmap_use(norm_val)
            rect = Rectangle((j - 0.5, i - 0.5), 1.0, 1.0, facecolor=color, edgecolor="#e9e1d2", linewidth=0.8)
            ax2.add_patch(rect)
            txt_col = "#ffffff" if pct >= 52.0 else INK
            ax2.text(
                j, i, f"{pct:.0f}%\n({k}/{n})",
                ha="center", va="center", fontsize=8.4,
                fontweight="bold" if (j == 0 and not is_trap and pct >= 70) or (j == 3 and is_trap and pct >= 40) else "normal",
                color=txt_col, linespacing=1.12,
            )

        # Right-side exact Fisher p-value annotation (Acc vs Rest for top 7, S/R vs Rest noted where stronger)
        p_acc = me[mkey]["fisher_acc_vs_other_cont"]["p_value"]
        p_sr = me[mkey].get("fisher_sr_vs_other_cont", {}).get("p_value", 1.0)
        if not is_trap or mkey in ("capped_or_no_build_expansion", "zero_control_flow"):
            plbl = fmt_p(p_acc)
            p_color = LAPIS if p_acc < 0.05 else MUTED
            tag = "Acc"
        else:
            # Show S/R vs Rest Fisher p for specific stalled/reversal traps
            plbl = fmt_p(p_sr)
            p_color = TERRACOTTA if p_sr < 0.05 else MUTED
            tag = "S/R"
        ax2.text(
            n_cols_b - 0.42, i, f" {plbl} [{tag}]",
            ha="left", va="center", fontsize=8.1,
            fontweight="bold" if (p_color != MUTED) else "normal",
            color=p_color, clip_on=False,
        )

    # Horizontal divider separating Emergent Institutions vs Failure Anti-Patterns
    ax2.axhline(len(pos_motifs) - 0.5, color=DAWN_ORANGE, linewidth=2.2, zorder=6)

    ax2.set_xticks(np.arange(n_cols_b))
    ax2.set_xticklabels(reg_labels, fontsize=9.0, fontweight="bold")
    ax2.set_yticks(np.arange(n_rows_b))
    ax2.set_yticklabels([lbl for _, lbl in all_rows_b], fontsize=8.4, linespacing=1.15)
    ax2.tick_params(length=0)

    # Section labels along top/middle right margin
    ax2.text(
        n_cols_b - 0.36, -0.68, "Exact Fisher\n(two-sided)",
        ha="left", va="bottom", fontsize=8.0, fontweight="bold", color=MUTED, clip_on=False,
    )
    ax2.set_title(
        "B. Institutional Motifs vs. Failure Traps by Act II Regime",
        fontsize=12.0, fontweight="bold", loc="left", pad=34, color=INK,
    )

    # Compact legends under Panel B for blue vs orange heat scales
    sm_pos = plt.cm.ScalarMappable(cmap=cmap_pos, norm=mcolors.Normalize(0, 100))
    sm_trap = plt.cm.ScalarMappable(cmap=cmap_trap, norm=mcolors.Normalize(0, 100))
    cax_pos = fig.add_axes([0.59, 0.072, 0.145, 0.015])
    cb_p = fig.colorbar(sm_pos, cax=cax_pos, orientation="horizontal")
    cb_p.set_label("Compounding motif %", fontsize=8.1, color=LAPIS)
    cb_p.ax.tick_params(labelsize=7.6, colors=MUTED)
    cb_p.outline.set_edgecolor(RULE)

    cax_trap = fig.add_axes([0.76, 0.072, 0.145, 0.015])
    cb_t = fig.colorbar(sm_trap, cax=cax_trap, orientation="horizontal")
    cb_t.set_label("Failure anti-pattern %", fontsize=8.1, color=TERRACOTTA)
    cb_t.ax.tick_params(labelsize=7.6, colors=MUTED)
    cb_t.outline.set_edgecolor(RULE)

    # Figure super-title & grounded subtitle / footer (ZERO em/en dashes!)
    meta = data["metadata"]
    fig.suptitle(
        "E-10 Machine Institution Grammar Across 199 Frontier Civilizations (20,286 Agent-Authored Policies)",
        fontsize=15.0, fontweight="bold", x=0.04, y=0.955, ha="left", color=INK,
    )
    fig.text(
        0.04, 0.912,
        f"Parsed all {meta['total_policies_active']:,} active (+{meta['total_policies_paused']:,} paused) Day-100 E-10 ASTs and {meta['total_signals_installed']:,} signals across {meta['total_seats']:,} seats in {meta['total_complete_runs']} complete runs (9 models, 4 labs). "
        "Panel B compares n=179 Act II zero-LLM continuations (Days 100 to 400).",
        fontsize=9.6, color=MUTED, ha="left",
    )
    fig.text(
        0.04, 0.014,
        f"Source: eridu-all-runs-corpus.json (SHA-256 {meta['corpus_full_series_sha256'][:12]}...) + Day-100 snapshots | "
        "Panel B Fisher tags: [Acc] = Accelerating (n=12) vs. other continuations (n=167); [S/R] = Stalled/Reversal (n=5) vs. other continuations (n=174); * p<0.05, ** p<0.01, *** p<0.001.",
        fontsize=8.2, color=MUTED, ha="left",
    )

    fig.savefig(OUT_FIG, dpi=200, facecolor=PARCHMENT)
    plt.close(fig)


def main() -> None:
    data = mine_all()
    OUT_JSON.write_text(json.dumps(data, indent=2), encoding="utf-8")
    render_figure(data)

    meta = data["metadata"]
    print(f"Wrote {OUT_JSON} ({OUT_JSON.stat().st_size:,} bytes)")
    print(f"Wrote {OUT_FIG} ({OUT_FIG.stat().st_size:,} bytes)")
    print(
        f"Summary: {meta['total_complete_runs']} runs, {meta['total_seats']} seats, "
        f"{meta['total_policies_installed']} installed policies "
        f"({meta['total_policies_active']} active, {meta['total_policies_paused']} paused), "
        f"{meta['total_signals_installed']} signals."
    )
    print("\n=== TOP MOTIF ENRICHMENTS (n=179 continuations) ===")
    for k, v in data["motif_enrichment"].items():
        br = v["by_regime"]
        fa = v["fisher_acc_vs_other_cont"]
        fsr = v.get("fisher_sr_vs_other_cont")
        sr_str = f" | S/R p={fsr['p_value']:.2e}" if fsr else ""
        print(
            f"  {k:<40} Acc={br['accelerating']['k']:2d}/{br['accelerating']['n']:<2d} "
            f"Lin={br['linear']['k']:3d}/{br['linear']['n']:<3d} "
            f"Dec={br['decelerating']['k']:2d}/{br['decelerating']['n']:<2d} "
            f"S/R={br['stalled_reversal']['k']:1d}/{br['stalled_reversal']['n']:<1d} "
            f"| Acc p={fa['p_value']:.2e}{sr_str}"
        )
    print("\n=== CONTINUOUS COMPLEXITY ENRICHMENTS (Mann-Whitney Acc vs Rest & Kruskal-Wallis) ===")
    for k, v in data["continuous_complexity_enrichment"].items():
        br = v["by_regime"]
        mw = v["mw_acc_vs_other_cont"]
        kw = v["kruskal_wallis_4regimes"]
        sp = v["spearman_vs_act2_mult"]
        print(
            f"  {k:<28} AccMed={br['accelerating']['median']:7.2f} LinMed={br['linear']['median']:7.2f} "
            f"DecMed={br['decelerating']['median']:7.2f} SRMed={br['stalled_reversal']['median']:7.2f} "
            f"| MW p={mw['p_value']:.2e} (r={mw['rank_biserial_r']:+.2f}) | KW p={kw['p_value']:.2e} | rho={sp['rho']:+.2f}"
        )


if __name__ == "__main__":
    main()
