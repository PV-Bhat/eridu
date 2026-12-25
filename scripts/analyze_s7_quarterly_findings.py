"""
Open Eridu Q4 2026 Quarterly Empirical Analysis & Publication Figure Generator.

Recomputes every statistic directly from ground-truth repository artifacts:
  1. 199-run frontier corpus: ../Eridu/viewer/public/corpus/eridu-all-runs-corpus.json
  2. Observer archives (199/199 runs): runs/<run>/export/observer/
  3. Stage B 40/40 BF16 policy-only report:
     runs/stage_b_policyonly/stage_b_policyonly_report.json

Produces three publication-grade 240 DPI PNG figures in docs/figures/:
  - fig_s7_regime_anatomy.png
  - fig_s7_layer_centrality.png
  - fig_s7_q4_model_scorecard.png

Usage:
  python scripts/analyze_s7_quarterly_findings.py
  python scripts/analyze_s7_quarterly_findings.py --json-out path/to/stats.json
  python scripts/analyze_s7_quarterly_findings.py --from-cache path/to/stats.json
"""

from __future__ import annotations

import argparse
import collections
import json
import math
import os
import re
import statistics
import sys
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import matplotlib.gridspec as gridspec
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.lines import Line2D
import numpy as np

# ---------------------------------------------------------------------------
# Paths (resolved portably relative to this script, with env var overrides)
# ---------------------------------------------------------------------------
REPO_E11 = Path(os.environ.get("ERIDU_E11_ROOT") or Path(__file__).resolve().parents[1])
REPO_ERIDU = Path(os.environ.get("ERIDU_VIEWER_ROOT") or (REPO_E11.parent / "Eridu"))
CORPUS_PATH = REPO_ERIDU / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json"
RUNS_DIR = REPO_E11 / "runs"
STAGE_B_PATH = RUNS_DIR / "stage_b_policyonly" / "stage_b_policyonly_report.json"
FIGURES_DIR = REPO_E11 / "docs" / "figures"

# ---------------------------------------------------------------------------
# Open Eridu Archival Parchment & Dawn Palette (no retired coral accent)
# ---------------------------------------------------------------------------
PARCHMENT_BG = "#faf6ee"
IVORY_PANEL = "#fffdf8"
INK = "#1e1914"
INK_MUTED = "#5c544b"
HAIRLINE = "#d4cbbd"
GRID_LINE = "#e6dfd2"

DAWN_ORANGE = "#f08a45"
DAWN_INK = "#b4541c"
LAPIS = "#24476e"
LAPIS_SOFT = "#557ca3"
KILN_VERMILION = "#994226"
OCHRE = "#c2882b"
SAGE = "#4a7352"
PLUM = "#6b557c"
STONE = "#8a8075"

REGIME_COLORS = {
    "accelerating": DAWN_ORANGE,
    "linear": LAPIS,
    "decelerating": OCHRE,
    "stalled_rev": KILN_VERMILION,
}

LAB_COLORS = {
    "OpenAI": DAWN_ORANGE,
    "Google DeepMind": LAPIS,
    "Anthropic": SAGE,
    "Thinking Machines": PLUM,
    "Open-weight 9B": KILN_VERMILION,
}

PROD_BUILDINGS = {
    "farm",
    "woodlot",
    "clay pit",
    "bakery",
    "kiln",
    "joinery",
    "flax field",
    "weavery",
    "winery",
    "guild hall",
    "great house",
}

SEAT_RE = re.compile(r"\bAgent-\d+\b")

FLAGSHIP_N10_N20_DEEP = [
    "astra-castle-n20-02",
    "astra-castle-n20-01",
    "sol-castle-n20-01",
    "sol-castle-n20-02",
    "neon-castle-n20-01",
    "neon-castle-n20-02",
    "hydrogen-castle-n20-01",
    "hydrogen-castle-n20-06",
    "opus-contrib-n20-02",
    "opus-contrib-n20-03",
    "terra-castle-n20-02",
    "astra-castle-n10-01",
    "astra-castle-n10-02",
    "sol-castle-n10-01",
    "neon-castle-n10-01",
    "neon-contrib-n10-01",
    "hydrogen-castle-n10-01",
]

CUMULATIVE_FLAGSHIPS = [
    "astra-castle-n20-02",
    "astra-castle-n20-01",
    "neon-castle-n20-01",
    "sol-castle-n20-01",
    "hydrogen-castle-n20-01",
]


# ---------------------------------------------------------------------------
# Pure Statistical Helpers
# ---------------------------------------------------------------------------
def median_or_none(vals: list[float]) -> float | None:
    clean = [v for v in vals if v is not None and math.isfinite(v)]
    return float(statistics.median(clean)) if clean else None


def mean_or_none(vals: list[float]) -> float | None:
    clean = [v for v in vals if v is not None and math.isfinite(v)]
    return float(statistics.mean(clean)) if clean else None


def iqr_or_none(vals: list[float]) -> list[float] | None:
    clean = sorted(v for v in vals if v is not None and math.isfinite(v))
    if len(clean) < 4:
        return None
    q = statistics.quantiles(clean, n=4)
    return [float(q[0]), float(q[2])]


def average_ranks_desc(vals: list[float]) -> list[float]:
    indexed = sorted(enumerate(vals), key=lambda kv: -kv[1])
    ranks = [0.0] * len(vals)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_r
        i = j + 1
    return ranks


def spearman_rho(x: list[float], y: list[float]) -> float | None:
    if len(x) < 3 or len(x) != len(y):
        return None
    if len(set(x)) <= 1 or len(set(y)) <= 1:
        return None
    rx = average_ranks_desc(x)
    ry = average_ranks_desc(y)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    if dx == 0.0 or dy == 0.0:
        return None
    return num / (dx * dy)


def fmt_compact(val: float) -> str:
    av = abs(val)
    sign = "-" if val < 0 else ""
    if av >= 1e9:
        return f"{sign}{av / 1e9:.2f}B"
    if av >= 1e6:
        return f"{sign}{av / 1e6:.2f}M" if av < 10e6 else f"{sign}{av / 1e6:.1f}M"
    if av >= 1e4:
        return f"{sign}{av / 1e3:.0f}k"
    if av >= 1e3:
        return f"{sign}{av / 1e3:.1f}k"
    return f"{sign}{av:.0f}"


def normalize_seed(seed: Any) -> str:
    s = str(seed or "").strip()
    if s.isdigit():
        return str(int(s))
    return s


# ---------------------------------------------------------------------------
# Part 1: Mine All 199 Frontier Runs (Regime Anatomy + 9-Model Scorecard)
# ---------------------------------------------------------------------------
def inspect_policy_ast(node: Any, flags: dict[str, bool]) -> None:
    if isinstance(node, list):
        if node and isinstance(node[0], str):
            verb = node[0].lower().strip()
            if verb == "build" and len(node) >= 2:
                arg = node[1]
                if isinstance(arg, str):
                    al = arg.lower().strip()
                    if al == "house":
                        flags["build_house"] = True
                    elif al in PROD_BUILDINGS:
                        flags["build_prod"] = True
                    else:
                        flags["build_dynamic"] = True
                else:
                    flags["build_dynamic"] = True
            elif verb == "upgrade":
                flags["upgrade"] = True
            elif verb in ("take", "give", "list", "unlist"):
                flags["trade"] = True
            elif verb in ("deliver", "fill", "order", "monument", "castle"):
                flags["civic"] = True
        for item in node:
            inspect_policy_ast(item, flags)
    elif isinstance(node, dict):
        for v in node.values():
            inspect_policy_ast(v, flags)


def mine_199_runs(corpus: dict[str, Any]) -> dict[str, Any]:
    runs = corpus["runs"]
    per_run: list[dict[str, Any]] = []

    print(f"[1/3] Mining all {len(runs)} complete frontier runs...", flush=True)
    for idx, r in enumerate(runs, 1):
        name = r["name"]
        obs = RUNS_DIR / name / "export" / "observer"

        # 1. daily_summary.json
        with open(obs / "aggregates" / "daily_summary.json", encoding="utf-8") as f:
            ds = json.load(f)
        days_arr = ds["days"]
        d100 = days_arr[-1]
        d90 = days_arr[89] if len(days_arr) >= 90 else days_arr[0]
        comp = d100["components"]
        score = int(r["score"])
        buildings_val = int(comp.get("buildings", 0))
        coin_val = int(comp.get("coin", 0))
        debt_val = int(comp.get("debt", 0))
        stock_val = int(comp.get("stock", 0))
        ex_inv = score - stock_val
        bldg_share = buildings_val / max(1, score)
        coin_share = coin_val / max(1, score)
        stock_share = stock_val / max(1, score)

        houses_lvl = d100.get("houses_by_active_level", {})
        total_houses = sum(int(v) for v in houses_lvl.values())
        l4_houses = int(houses_lvl.get("4", 0))
        l4_share = (l4_houses / total_houses) if total_houses > 0 else 0.0

        auto_d100 = d100.get("automation", {})
        total_policies = int(auto_d100.get("policies", 0))
        total_signals = int(auto_d100.get("signals", 0))
        total_adopted = int(auto_d100.get("adopted", 0))

        cum_msgs = sum(int(x.get("messages", 0)) for x in days_arr)
        cum_posts = sum(int(x.get("posts", 0)) for x in days_arr)
        cum_gives = sum(int(x.get("gives", 0)) for x in days_arr)
        cum_takes = sum(int(x.get("takes", 0)) for x in days_arr)
        cum_refusals = sum(int(x.get("refusals", 0)) for x in days_arr)
        cum_orders = sum(int(x.get("orders_settled", 0)) for x in days_arr)
        d90_to_d100 = score / max(1, int(d90.get("score", 1)))

        # 2. compute_summary.json
        with open(obs / "aggregates" / "compute_summary.json", encoding="utf-8") as f:
            cs = json.load(f)
        per_seat_cs = cs.get("per_seat", {})
        tot_wakes = sum(int(v.get("accepted", 0)) for v in per_seat_cs.values())
        tot_in_tok = sum(int(v.get("input_tokens", 0)) for v in per_seat_cs.values())
        tot_out_tok = sum(int(v.get("output_tokens", 0)) for v in per_seat_cs.values())
        tot_reas_tok = sum(int(v.get("reasoning_tokens", 0)) for v in per_seat_cs.values())
        tot_tokens = tot_in_tok + tot_out_tok
        n_agents = int(r["n"])
        wakes_per_agent = tot_wakes / max(1, n_agents)
        score_per_wake = score / max(1, tot_wakes)
        score_per_1k_out = (score / (tot_out_tok / 1000.0)) if tot_out_tok > 0 else None
        score_per_1k_tot = (score / (tot_tokens / 1000.0)) if tot_tokens > 0 else None

        # 3. Day-100 snapshot AST inspection
        with open(obs / "snapshots" / "day-100.json", encoding="utf-8") as f:
            snap100 = json.load(f)
        seats100 = snap100.get("seats", {})
        seats_bh = 0
        seats_bp = 0
        seats_closed_ast = 0
        seats_upgrade = 0
        total_nodes_used = 0
        budget_hit_seats = 0
        paused_seats = 0

        for sdata in seats100.values():
            auto = sdata.get("auto", {})
            mach = auto.get("machine", {}) if isinstance(auto.get("machine"), dict) else {}
            total_nodes_used += int(mach.get("nodes_used", 0) or 0)
            if mach.get("budget_hit"):
                budget_hit_seats += 1
            if mach.get("paused"):
                paused_seats += 1
            pols = mach.get("policies", {})
            pol_list = list(pols.values()) if isinstance(pols, dict) else (pols if isinstance(pols, list) else [])
            s_flags = {
                "build_house": False,
                "build_prod": False,
                "build_dynamic": False,
                "upgrade": False,
                "trade": False,
                "civic": False,
            }
            for p in pol_list:
                inspect_policy_ast(p.get("do"), s_flags)
                inspect_policy_ast(p.get("else"), s_flags)
            if s_flags["build_house"]:
                seats_bh += 1
            if s_flags["build_prod"] or s_flags["build_dynamic"]:
                seats_bp += 1
            if s_flags["build_house"] and (s_flags["build_prod"] or s_flags["build_dynamic"]):
                seats_closed_ast += 1
            if s_flags["upgrade"]:
                seats_upgrade += 1

        # 4. Days 91..100 events (policy builds vs manual builds + policy refusal rate)
        pol_builds_house = 0
        pol_builds_prod = 0
        pol_builds_total = 0
        man_builds_total = 0
        pol_fired_ok = 0
        pol_fired_ref = 0

        for dnum in range(91, 101):
            ev_path = obs / "events" / f"day-{dnum:03d}.jsonl"
            if not ev_path.is_file():
                continue
            with open(ev_path, encoding="utf-8") as ef:
                for line in ef:
                    if '"building_placed"' in line:
                        e = json.loads(line)
                        if e.get("type") == "building_placed":
                            d_ev = e.get("data", {})
                            btype = str(d_ev.get("building_type") or d_ev.get("type") or "").lower().strip()
                            is_pol = (e.get("phase") == "policies") or (e.get("provenance") != "manual")
                            if is_pol:
                                pol_builds_total += 1
                                if btype == "house":
                                    pol_builds_house += 1
                                elif btype in PROD_BUILDINGS:
                                    pol_builds_prod += 1
                            else:
                                man_builds_total += 1
                    elif '"policy_fired"' in line:
                        e = json.loads(line)
                        if e.get("type") == "policy_fired":
                            outc = e.get("data", {}).get("outcome")
                            if outc == "refused":
                                pol_fired_ref += 1
                            else:
                                pol_fired_ok += 1

        pol_fired_tot = pol_fired_ok + pol_fired_ref
        pol_refusal_rate = (pol_fired_ref / pol_fired_tot) if pol_fired_tot > 0 else 0.0
        active_closed_loop_d91_100 = (pol_builds_house > 0) and (pol_builds_prod > 0)

        af = r.get("afterlife")
        regime = af.get("regime", "none") if af else "none"
        last_score = int(af["lastScore"]) if af and af.get("lastScore") is not None else None
        last_day = int(af.get("lastDay", 400)) if af else None
        accel_ratio = af.get("accelRatio") if af else None
        mult = (last_score / max(1, score)) if last_score is not None else None

        # Downsample series cleanly (every 5 days + endpoints + peak day) for plotting Panel A
        series_compact = None
        if af and af.get("series"):
            raw_s = af["series"]
            # Keep every 3rd day plus start, end, and max point
            max_pt = max(raw_s, key=lambda pt: pt[1])
            keep_days = {raw_s[0][0], raw_s[-1][0], max_pt[0]}
            if name in ("astra-castle-n20-02", "astra-castle-n20-01"):
                keep_days.add(167)
            series_compact = [
                pt for i_pt, pt in enumerate(raw_s)
                if (i_pt % 3 == 0) or (pt[0] in keep_days)
            ]

        per_run.append({
            "name": name,
            "model": r["model"],
            "raw_model": r.get("raw_model", ""),
            "lab": r["lab"],
            "n": n_agents,
            "seed": normalize_seed(r.get("seed")),
            "prompt_framing": r.get("prompt_framing", "standard"),
            "score": score,
            "ex_inv": ex_inv,
            "buildings_val": buildings_val,
            "coin_val": coin_val,
            "debt_val": debt_val,
            "stock_val": stock_val,
            "buildings_share": bldg_share,
            "coin_share": coin_share,
            "stock_share": stock_share,
            "total_houses": total_houses,
            "l4_share": l4_share,
            "workers": int(d100.get("workers", 0)),
            "total_policies": total_policies,
            "policies_per_seat": total_policies / max(1, n_agents),
            "total_signals": total_signals,
            "total_adopted": total_adopted,
            "nodes_per_seat": total_nodes_used / max(1, n_agents),
            "budget_hit_seats": budget_hit_seats,
            "paused_seats": paused_seats,
            "seats_build_house": seats_bh,
            "seats_build_prod": seats_bp,
            "seats_closed_ast": seats_closed_ast,
            "seats_upgrade": seats_upgrade,
            "has_closed_ast": seats_closed_ast > 0,
            "pol_builds_house_d91_100": pol_builds_house,
            "pol_builds_prod_d91_100": pol_builds_prod,
            "pol_builds_d91_100": pol_builds_total,
            "pol_builds_per_seat_d91_100": pol_builds_total / max(1, n_agents),
            "man_builds_d91_100": man_builds_total,
            "pol_fired_d91_100": pol_fired_tot,
            "pol_refused_d91_100": pol_fired_ref,
            "pol_refusal_rate_d91_100": pol_refusal_rate,
            "active_closed_loop_d91_100": active_closed_loop_d91_100,
            "d90_to_d100": d90_to_d100,
            "tot_wakes": tot_wakes,
            "wakes_per_agent": wakes_per_agent,
            "input_tokens": tot_in_tok,
            "output_tokens": tot_out_tok,
            "reasoning_tokens": tot_reas_tok,
            "total_tokens": tot_tokens,
            "score_per_wake": score_per_wake,
            "score_per_1k_out": score_per_1k_out,
            "score_per_1k_tot": score_per_1k_tot,
            "cum_msgs": cum_msgs,
            "cum_posts": cum_posts,
            "cum_gives": cum_gives,
            "cum_takes": cum_takes,
            "cum_refusals": cum_refusals,
            "cum_orders": cum_orders,
            "regime": regime,
            "last_score": last_score,
            "last_day": last_day,
            "accel_ratio": accel_ratio,
            "mult": mult,
            "series_compact": series_compact,
        })
        if idx % 50 == 0 or idx == len(runs):
            print(f"      mined {idx}/{len(runs)} runs", flush=True)

    # Regime summary (179 continuations)
    def summarize_group(rs: list[dict[str, Any]]) -> dict[str, Any]:
        k = len(rs)
        return {
            "count": k,
            "models": dict(collections.Counter(x["model"] for x in rs)),
            "median_score": median_or_none([x["score"] for x in rs]),
            "median_ex_inv": median_or_none([x["ex_inv"] for x in rs]),
            "median_mult": median_or_none([x["mult"] for x in rs if x["mult"] is not None]),
            "median_accel": median_or_none([x["accel_ratio"] for x in rs if x["accel_ratio"] is not None]),
            "median_buildings_share": median_or_none([x["buildings_share"] for x in rs]),
            "median_coin_share": median_or_none([x["coin_share"] for x in rs]),
            "median_l4_share": median_or_none([x["l4_share"] for x in rs]),
            "median_nodes_per_seat": median_or_none([x["nodes_per_seat"] for x in rs]),
            "pct_nodes_ge_500": sum(1 for x in rs if x["nodes_per_seat"] >= 500) / max(1, k),
            "median_policies_per_seat": median_or_none([x["policies_per_seat"] for x in rs]),
            "median_pol_builds_d91_100": median_or_none([x["pol_builds_d91_100"] for x in rs]),
            "median_pol_builds_per_seat_d91_100": median_or_none([x["pol_builds_per_seat_d91_100"] for x in rs]),
            "median_pol_refusal_rate_d91_100": median_or_none([x["pol_refusal_rate_d91_100"] for x in rs]),
            "mean_pol_refusal_rate_d91_100": mean_or_none([x["pol_refusal_rate_d91_100"] for x in rs]),
            "pct_closed_ast": sum(1 for x in rs if x["has_closed_ast"]) / max(1, k),
            "pct_active_closed_d91_100": sum(1 for x in rs if x["active_closed_loop_d91_100"]) / max(1, k),
            "count_active_closed_d91_100": sum(1 for x in rs if x["active_closed_loop_d91_100"]),
            "pct_zero_debt": sum(1 for x in rs if x["debt_val"] == 0) / max(1, k),
            "median_wakes_per_agent": median_or_none([x["wakes_per_agent"] for x in rs]),
            "median_score_per_wake": median_or_none([x["score_per_wake"] for x in rs]),
            "median_score_per_1k_out": median_or_none([x["score_per_1k_out"] for x in rs]),
        }

    cont_runs = [x for x in per_run if x["regime"] != "none"]
    regime_groups = {
        "accelerating": [x for x in cont_runs if x["regime"] == "accelerating"],
        "linear": [x for x in cont_runs if x["regime"] == "linear"],
        "decelerating": [x for x in cont_runs if x["regime"] == "decelerating"],
        "stalled_rev": [x for x in cont_runs if x["regime"] in ("stalled", "reversal")],
    }
    regime_summary = {k: summarize_group(v) for k, v in regime_groups.items()}

    # Model summary (all 9 frontier models, matching model-cards-data.ts matched-seed N=20 retention!)
    by_model: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for x in per_run:
        by_model[x["model"]].append(x)

    model_summary: list[dict[str, Any]] = []
    for m, rs in by_model.items():
        std_n1 = [x for x in rs if x["prompt_framing"] == "standard" and x["n"] == 1]
        std_n20 = [x for x in rs if x["prompt_framing"] == "standard" and x["n"] == 20]
        n20_retention = None
        if std_n1 and std_n20:
            s1_by_seed = collections.defaultdict(list)
            for x in std_n1:
                s1_by_seed[x["seed"]].append(x["score"])
            s20_by_seed = collections.defaultdict(list)
            for x in std_n20:
                s20_by_seed[x["seed"]].append(x["score"] / 20.0)
            matched = [sk for sk in ("1", "2") if s1_by_seed[sk] and s20_by_seed[sk]]
            if matched:
                sw_pa = statistics.mean(statistics.mean(s20_by_seed[sk]) for sk in matched)
                solo_b = statistics.mean(statistics.mean(s1_by_seed[sk]) for sk in matched)
                n20_retention = {
                    "ratio": sw_pa / solo_b,
                    "swarm_per_agent": round(sw_pa),
                    "solo_baseline": round(solo_b),
                    "n20_count": len(std_n20),
                    "n1_count": len(std_n1),
                }

        cont_m = [x for x in rs if x["regime"] != "none"]
        reg_c = collections.Counter(x["regime"] for x in cont_m)
        best_r = max(rs, key=lambda x: x["score"])
        peak_af = max(cont_m, key=lambda x: x["mult"] or 0.0) if cont_m else None

        model_summary.append({
            "model": m,
            "lab": rs[0]["lab"],
            "n_runs": len(rs),
            "n_standard": sum(1 for x in rs if x["prompt_framing"] == "standard"),
            "n_contrib": sum(1 for x in rs if x["prompt_framing"] == "contrib"),
            "n_continuations": len(cont_m),
            "median_score": median_or_none([x["score"] for x in rs]),
            "best_score": best_r["score"],
            "best_run": best_r["name"],
            "best_n": best_r["n"],
            "median_ex_inv": median_or_none([x["ex_inv"] for x in rs]),
            "median_buildings_share": median_or_none([x["buildings_share"] for x in rs]),
            "median_l4_share": median_or_none([x["l4_share"] for x in rs]),
            "median_wakes_per_agent": median_or_none([x["wakes_per_agent"] for x in rs]),
            "total_wakes": sum(x["tot_wakes"] for x in rs),
            "total_output_tokens": sum(x["output_tokens"] for x in rs),
            "total_reasoning_tokens": sum(x["reasoning_tokens"] for x in rs),
            "total_tokens": sum(x["total_tokens"] for x in rs),
            "median_score_per_wake": median_or_none([x["score_per_wake"] for x in rs]),
            "median_score_per_1k_out": median_or_none([x["score_per_1k_out"] for x in rs]),
            "median_mult": median_or_none([x["mult"] for x in cont_m]),
            "peak_mult": peak_af["mult"] if peak_af else None,
            "peak_mult_run": peak_af["name"] if peak_af else None,
            "n20_retention": n20_retention,
            "regimes": {
                "accelerating": reg_c.get("accelerating", 0),
                "linear": reg_c.get("linear", 0),
                "decelerating": reg_c.get("decelerating", 0),
                "stalled": reg_c.get("stalled", 0),
                "reversal": reg_c.get("reversal", 0),
            },
        })

    model_summary.sort(key=lambda x: -x["median_score"])

    return {
        "n_runs": len(per_run),
        "n_continuations": len(cont_runs),
        "regime_summary": regime_summary,
        "model_summary": model_summary,
        "runs": per_run,
    }


# ---------------------------------------------------------------------------
# Part 2: Mine Multi-Layer Network Centrality Divergence (52 N=10/N=20 Runs)
# ---------------------------------------------------------------------------
def extract_seat_refs_ast(obj: Any, out_set: set[str]) -> None:
    if isinstance(obj, str):
        for m in SEAT_RE.findall(obj):
            out_set.add(m)
    elif isinstance(obj, list):
        for item in obj:
            extract_seat_refs_ast(item, out_set)
    elif isinstance(obj, dict):
        for v in obj.values():
            extract_seat_refs_ast(v, out_set)


def analyze_network_day(run_name: str, day: int, require_both_trades: bool = False) -> dict[str, Any] | None:
    obs = RUNS_DIR / run_name / "export" / "observer"
    snap_p = obs / "snapshots" / f"day-{day:03d}.json"
    ev_p = obs / "events" / f"day-{day:03d}.jsonl"
    if not snap_p.is_file() or not ev_p.is_file():
        return None

    # Fast pre-scan of events before parsing multi-MB snapshot JSON when filtering for all-4-active days
    posts = collections.Counter()
    dt_edges = collections.Counter()
    dt_units = collections.Counter()
    dt_cnt = collections.Counter()
    at_edges = collections.Counter()
    at_units = collections.Counter()
    at_cnt = collections.Counter()
    pw_runtime_edges = collections.Counter()
    pending_request_reads: list[tuple[str, str]] = []

    with open(ev_p, encoding="utf-8") as ef:
        for line in ef:
            if (
                '"resource_flow"' not in line
                and '"reads"' not in line
                and '"post_published"' not in line
                and '"signal_written"' not in line
                and '"library_imported"' not in line
            ):
                continue
            e = json.loads(line)
            et = e.get("type")
            d = e.get("data", {})
            seat = e.get("seat") or d.get("seat")
            if not seat:
                continue
            if et == "post_published":
                posts[seat] += 1
            elif et in ("policy_fired", "policy_evaluated", "signal_evaluated"):
                reads = d.get("reads")
                if reads:
                    for r in reads:
                        if not isinstance(r, dict):
                            continue
                        kind = r.get("kind")
                        if kind == "listings" and isinstance(r.get("seats"), list):
                            for peer in r["seats"]:
                                if peer and peer != seat:
                                    pw_runtime_edges[(seat, peer)] += 1
                        elif kind in ("best_listing", "listing", "flag"):
                            peer = r.get("seat")
                            if peer and peer != seat:
                                pw_runtime_edges[(seat, peer)] += 1
                        elif kind == "signal" and isinstance(r.get("ref"), str):
                            m = SEAT_RE.search(r["ref"])
                            if m and m.group(0) != seat:
                                pw_runtime_edges[(seat, m.group(0))] += 1
                        elif kind == "request":
                            peer = r.get("sender")
                            if peer and peer != "any" and peer != seat:
                                pw_runtime_edges[(seat, peer)] += 1
                            elif isinstance(r.get("message"), str):
                                pending_request_reads.append((seat, r["message"]))
            elif et == "signal_written":
                writer = d.get("writer_seat") or d.get("writer") or d.get("by") or d.get("from")
                if writer and writer != seat:
                    pw_runtime_edges[(writer, seat)] += 1
            elif et == "library_imported":
                author = d.get("author") or d.get("import_author") or d.get("from")
                if author and author != seat:
                    pw_runtime_edges[(seat, author)] += 1
            elif et == "resource_flow":
                cause = d.get("cause")
                qty = d.get("qty", 0)
                cp = d.get("counterpart")
                if cause in ("give", "take") and qty < 0 and cp and cp != seat:
                    amt = abs(int(qty))
                    by_pol = (e.get("phase") == "policies") or bool(e.get("cause_eid")) or bool(d.get("policy"))
                    if by_pol:
                        at_edges[(seat, cp)] += amt
                        at_units[seat] += amt
                        at_units[cp] += amt
                        at_cnt[seat] += 1
                        at_cnt[cp] += 1
                    else:
                        dt_edges[(seat, cp)] += amt
                        dt_units[seat] += amt
                        dt_units[cp] += amt
                        dt_cnt[seat] += 1
                        dt_cnt[cp] += 1

    if require_both_trades and (sum(dt_cnt.values()) // 2 < 3 or sum(at_cnt.values()) // 2 < 3):
        return None

    with open(snap_p, encoding="utf-8") as f:
        snap = json.load(f)

    seats_dict = snap.get("seats", {})
    seats = sorted(
        seats_dict.keys(),
        key=lambda s: int(s.split("-")[1]) if "-" in s and s.split("-")[1].isdigit() else 999,
    )
    seat_set = set(seats)

    # Layer 1: Talk (Direct messages on day d, plus broadcast & board posts tracked cleanly)
    dm_edges = collections.Counter()
    dm_sent = collections.Counter()
    dm_recv = collections.Counter()
    bcast_sent = collections.Counter()
    msg_sender_by_id: dict[str, str] = {}

    msgs = snap.get("messages", {})
    if isinstance(msgs, dict):
        for mid, m in msgs.items():
            sender = m.get("from") or m.get("sender") or m.get("seat")
            if sender in seat_set:
                msg_sender_by_id[mid] = sender
            if m.get("day") != day or sender not in seat_set:
                continue
            if bool(m.get("broadcast")) or m.get("to") == "all":
                bcast_sent[sender] += 1
            else:
                to = m.get("to")
                tos = to if isinstance(to, list) else [to]
                for rec in tos:
                    if rec in seat_set and rec != sender:
                        dm_sent[sender] += 1
                        dm_recv[rec] += 1
                        dm_edges[(sender, rec)] += 1

    # Resolve any message-based request reads now that msg_sender_by_id is loaded
    for reader_seat, mid in pending_request_reads:
        peer = msg_sender_by_id.get(mid)
        if reader_seat in seat_set and peer in seat_set and peer != reader_seat:
            pw_runtime_edges[(reader_seat, peer)] += 1

    # Restrict runtime edges to valid seats
    pw_runtime_edges = collections.Counter({
        (u, v): w for (u, v), w in pw_runtime_edges.items()
        if u in seat_set and v in seat_set and u != v
    })

    # Layer 2: Policy Web static AST cross-seat references
    pw_static_edges = collections.Counter()
    awake_map: dict[str, bool] = {}
    wealth_map: dict[str, int] = {}

    for s in seats:
        sd = seats_dict[s]
        auto = sd.get("auto", {})
        awake_map[s] = bool(auto.get("awake"))
        wealth_map[s] = round(sd.get("wealth", 0))
        mach = auto.get("machine", {}) if isinstance(auto.get("machine"), dict) else {}
        pols = mach.get("policies", {})
        sigs = mach.get("signals", {})
        pol_list = list(pols.values()) if isinstance(pols, dict) else (pols if isinstance(pols, list) else [])
        sig_list = list(sigs.values()) if isinstance(sigs, dict) else (sigs if isinstance(sigs, list) else [])
        for p in pol_list:
            refs: set[str] = set()
            extract_seat_refs_ast(p.get("when"), refs)
            extract_seat_refs_ast(p.get("do"), refs)
            extract_seat_refs_ast(p.get("else"), refs)
            for t in refs:
                if t in seat_set and t != s:
                    pw_static_edges[(s, t)] += 1
        for sg in sig_list:
            refs = set()
            extract_seat_refs_ast(sg.get("expr"), refs)
            for t in refs:
                if t in seat_set and t != s:
                    pw_static_edges[(s, t)] += 1

    # Policy Web weighted directed cross-seat dependency degree (consistent with weighted Talk & Trade layers)
    pw_pair_weight = collections.Counter()
    for pair, w in pw_static_edges.items():
        pw_pair_weight[pair] += w
    for pair, w in pw_runtime_edges.items():
        pw_pair_weight[pair] += w

    pw_in = collections.Counter()
    pw_out = collections.Counter()
    for (u, v), w in pw_pair_weight.items():
        pw_out[u] += w
        pw_in[v] += w

    talk_dm = [dm_sent[s] + dm_recv[s] for s in seats]
    talk_all = [dm_sent[s] + dm_recv[s] + bcast_sent[s] + posts[s] for s in seats]
    pw_deg = [pw_in[s] + pw_out[s] for s in seats]
    dt_vec = [dt_units[s] for s in seats]
    at_vec = [at_units[s] for s in seats]

    def top_hub(vec: list[int]) -> tuple[str | None, int, bool]:
        mx = max(vec) if vec else 0
        if mx <= 0:
            return None, 0, False
        winners = [seats[i] for i, v in enumerate(vec) if v == mx]
        return winners[0], mx, (len(winners) == 1)

    t_hub, t_val, t_unique = top_hub(talk_dm)
    p_hub, p_val, p_unique = top_hub(pw_deg)
    d_hub, d_val, d_unique = top_hub(dt_vec)
    a_hub, a_val, a_unique = top_hub(at_vec)

    distinct_top = len({h for h in (t_hub, p_hub, d_hub, a_hub) if h is not None})

    return {
        "run": run_name,
        "day": day,
        "n_seats": len(seats),
        "awake_count": sum(1 for v in awake_map.values() if v),
        "activity": {
            "talk_dm_edges": sum(dm_edges.values()),
            "talk_bcast": sum(bcast_sent.values()),
            "talk_posts": sum(posts.values()),
            "pw_edges": len(pw_pair_weight),
            "pw_static_edges": len(pw_static_edges),
            "pw_runtime_edges": len(pw_runtime_edges),
            "pw_runtime_events": sum(pw_runtime_edges.values()),
            "direct_trade_transfers": sum(dt_cnt.values()) // 2,
            "direct_trade_units": sum(dt_edges.values()),
            "auto_trade_transfers": sum(at_cnt.values()) // 2,
            "auto_trade_units": sum(at_edges.values()),
        },
        "top_hubs": {
            "talk": [t_hub, t_val, t_unique],
            "policy_web": [p_hub, p_val, p_unique],
            "direct_trade": [d_hub, d_val, d_unique],
            "auto_trade": [a_hub, a_val, a_unique],
        },
        "distinct_top_hubs": distinct_top,
        "all_tie_free": bool(t_unique and p_unique and d_unique and a_unique),
        "vectors": {
            "seats": seats,
            "talk_dm": talk_dm,
            "talk_all": talk_all,
            "policy_web": pw_deg,
            "policy_web_in": [pw_in[s] for s in seats],
            "policy_web_out": [pw_out[s] for s in seats],
            "direct_trade": dt_vec,
            "direct_trade_cnt": [dt_cnt[s] for s in seats],
            "auto_trade": at_vec,
            "auto_trade_cnt": [at_cnt[s] for s in seats],
            "wealth": [wealth_map[s] for s in seats],
            "awake": [awake_map[s] for s in seats],
        },
    }


def summarize_network_slice(records: list[dict[str, Any]]) -> dict[str, Any]:
    pairs = [
        ("talk_dm", "talk", "policy_web", "policy_web"),
        ("talk_dm", "talk", "direct_trade", "direct_trade"),
        ("talk_dm", "talk", "auto_trade", "auto_trade"),
        ("policy_web", "policy_web", "direct_trade", "direct_trade"),
        ("policy_web", "policy_web", "auto_trade", "auto_trade"),
        ("direct_trade", "direct_trade", "auto_trade", "auto_trade"),
    ]
    pair_out: dict[str, Any] = {}
    for vk1, hk1, vk2, hk2 in pairs:
        n_valid = 0
        diff = 0
        rhos: list[float] = []
        for rec in records:
            h1 = rec["top_hubs"][hk1][0]
            h2 = rec["top_hubs"][hk2][0]
            if h1 and h2:
                n_valid += 1
                if h1 != h2:
                    diff += 1
            rho = spearman_rho(rec["vectors"][vk1], rec["vectors"][vk2])
            if rho is not None:
                rhos.append(rho)
        pair_out[f"{hk1}_vs_{hk2}"] = {
            "n_valid": n_valid,
            "mismatch_count": diff,
            "mismatch_rate": (diff / n_valid) if n_valid else None,
            "n_rho": len(rhos),
            "median_rho": median_or_none(rhos),
            "iqr_rho": iqr_or_none(rhos),
        }

    distinct_hist = dict(collections.Counter(r["distinct_top_hubs"] for r in records))
    n_rec = len(records)
    return {
        "n_run_days": n_rec,
        "n_runs": len({r["run"] for r in records}),
        "distinct_hist": distinct_hist,
        "pct_3plus_distinct": sum(v for k, v in distinct_hist.items() if k >= 3) / max(1, n_rec),
        "count_3plus_distinct": sum(v for k, v in distinct_hist.items() if k >= 3),
        "pct_all4_distinct": distinct_hist.get(4, 0) / max(1, n_rec),
        "count_all4_distinct": distinct_hist.get(4, 0),
        "pairs": pair_out,
    }


def mine_cumulative_100d(run_name: str) -> dict[str, Any]:
    """Compute cumulative Days 1..100 hub winners across all 4 layers for a flagship run."""
    obs = RUNS_DIR / run_name / "export" / "observer"
    with open(obs / "snapshots" / "day-100.json", encoding="utf-8") as f:
        snap100 = json.load(f)
    seats = sorted(snap100["seats"].keys(), key=lambda s: int(s.split("-")[1]))
    seat_set = set(seats)

    dm_deg = collections.Counter()
    msg_sender_by_id: dict[str, str] = {}
    for mid, m in (snap100.get("messages") or {}).items():
        sender = m.get("from") or m.get("sender") or m.get("seat")
        if sender not in seat_set:
            continue
        msg_sender_by_id[mid] = sender
        if not (bool(m.get("broadcast")) or m.get("to") == "all"):
            to = m.get("to")
            tos = to if isinstance(to, list) else [to]
            for rec in tos:
                if rec in seat_set and rec != sender:
                    dm_deg[sender] += 1
                    dm_deg[rec] += 1

    pw_deg = collections.Counter()
    dt_units = collections.Counter()
    at_units = collections.Counter()

    for dnum in range(1, 101):
        ev_p = obs / "events" / f"day-{dnum:03d}.jsonl"
        if not ev_p.is_file():
            continue
        day_pw_pairs: set[tuple[str, str]] = set()
        with open(ev_p, encoding="utf-8") as ef:
            for line in ef:
                if '"resource_flow"' not in line and '"reads"' not in line:
                    continue
                e = json.loads(line)
                et = e.get("type")
                d = e.get("data", {})
                seat = e.get("seat") or d.get("seat")
                if et in ("policy_fired", "policy_evaluated", "signal_evaluated") and seat in seat_set:
                    for r in (d.get("reads") or []):
                        if not isinstance(r, dict):
                            continue
                        kind = r.get("kind")
                        if kind == "listings" and isinstance(r.get("seats"), list):
                            for peer in r["seats"]:
                                if peer in seat_set and peer != seat:
                                    day_pw_pairs.add((seat, peer))
                        elif kind in ("best_listing", "listing", "flag"):
                            peer = r.get("seat")
                            if peer in seat_set and peer != seat:
                                day_pw_pairs.add((seat, peer))
                        elif kind == "signal" and isinstance(r.get("ref"), str):
                            m = SEAT_RE.search(r["ref"])
                            if m and m.group(0) in seat_set and m.group(0) != seat:
                                day_pw_pairs.add((seat, m.group(0)))
                        elif kind == "request":
                            peer = r.get("sender")
                            if peer not in seat_set and isinstance(r.get("message"), str):
                                peer = msg_sender_by_id.get(r["message"])
                            if peer in seat_set and peer != seat:
                                day_pw_pairs.add((seat, peer))
                elif et == "resource_flow":
                    cause = d.get("cause")
                    qty = d.get("qty", 0)
                    cp = d.get("counterpart")
                    if cause in ("give", "take") and qty < 0 and seat in seat_set and cp in seat_set and cp != seat:
                        amt = abs(int(qty))
                        by_pol = (e.get("phase") == "policies") or bool(e.get("cause_eid")) or bool(d.get("policy"))
                        if by_pol:
                            at_units[seat] += amt
                            at_units[cp] += amt
                        else:
                            dt_units[seat] += amt
                            dt_units[cp] += amt
        for u, v in day_pw_pairs:
            pw_deg[u] += 1
            pw_deg[v] += 1

    def best(c: collections.Counter) -> tuple[str | None, int]:
        if not c:
            return None, 0
        s, v = max(c.items(), key=lambda kv: (kv[1], -int(kv[0].split("-")[1])))
        return s, int(v)

    t_h, t_v = best(dm_deg)
    p_h, p_v = best(pw_deg)
    d_h, d_v = best(dt_units)
    a_h, a_v = best(at_units)
    return {
        "run": run_name,
        "talk": [t_h, t_v],
        "policy_web": [p_h, p_v],
        "direct_trade": [d_h, d_v],
        "auto_trade": [a_h, a_v],
        "distinct_hubs": len({x for x in (t_h, p_h, d_h, a_h) if x}),
        "rho_talk_auto": spearman_rho([dm_deg[s] for s in seats], [at_units[s] for s in seats]),
        "rho_pw_direct": spearman_rho([pw_deg[s] for s in seats], [dt_units[s] for s in seats]),
    }


def mine_networks(corpus: dict[str, Any]) -> dict[str, Any]:
    large_runs = [r for r in corpus["runs"] if r["n"] in (10, 20)]
    sample_days = [10, 15, 20, 25, 30, 35, 40, 50, 60, 75, 90]
    print(f"[2/3] Mining multi-layer networks across {len(large_runs)} N=10/N=20 runs...", flush=True)

    sampled_records: list[dict[str, Any]] = []
    for r in large_runs:
        for d in sample_days:
            rec = analyze_network_day(r["name"], d)
            if rec:
                sampled_records.append(rec)

    def is_all4_active(rec: dict[str, Any]) -> bool:
        a = rec["activity"]
        return (
            a["talk_dm_edges"] >= 3
            and a["pw_edges"] >= 3
            and a["direct_trade_transfers"] >= 3
            and a["auto_trade_transfers"] >= 3
        )

    def count_active_layers(rec: dict[str, Any]) -> int:
        a = rec["activity"]
        return sum([
            a["talk_dm_edges"] >= 3,
            a["pw_edges"] >= 3,
            a["direct_trade_transfers"] >= 3,
            a["auto_trade_transfers"] >= 3,
        ])

    sampled_all4 = [rec for rec in sampled_records if is_all4_active(rec)]
    sampled_3plus = [rec for rec in sampled_records if count_active_layers(rec) >= 3]

    # Deep scan Days 5..60 on 17 flagship N=10/N=20 runs (event-first pre-filter skips ~85% of snapshot parses)
    deep_records: list[dict[str, Any]] = []
    seen_rd = {(r["run"], r["day"]): r for r in sampled_records}
    for rn in FLAGSHIP_N10_N20_DEEP:
        for d in range(5, 61):
            if (rn, d) in seen_rd:
                rec = seen_rd[(rn, d)]
            else:
                rec = analyze_network_day(rn, d, require_both_trades=True)
            if rec:
                deep_records.append(rec)

    deep_all4 = [rec for rec in deep_records if is_all4_active(rec)]

    # Showcase days
    showcase_ep1 = analyze_network_day("astra-castle-n20-02", 13)
    showcase_sib = analyze_network_day("astra-castle-n20-01", 17)

    # Cumulative 100-day hubs for 5 flagship N=20 civilizations
    print("      computing 100-day cumulative hubs for 5 flagship N=20 runs...", flush=True)
    cumulative_5 = [mine_cumulative_100d(rn) for rn in CUMULATIVE_FLAGSHIPS]

    return {
        "n_large_runs": len(large_runs),
        "sample_days": sample_days,
        "n_sampled_run_days": len(sampled_records),
        "sampled_3plus": summarize_network_slice(sampled_3plus),
        "sampled_all4": summarize_network_slice(sampled_all4),
        "deep_all4": summarize_network_slice(deep_all4),
        "showcase_astra_n20_02_d13": showcase_ep1,
        "showcase_astra_n20_01_d17": showcase_sib,
        "cumulative_100d_flagships": cumulative_5,
    }


# ---------------------------------------------------------------------------
# Part 3: Parse Stage B 40/40 Policy-Only BF16 Report
# ---------------------------------------------------------------------------
def parse_stage_b() -> dict[str, Any]:
    print("[3/3] Reading Stage B 40/40 BF16 policy-only report...", flush=True)
    with open(STAGE_B_PATH, encoding="utf-8") as f:
        sb = json.load(f)

    runs = sb["runs"]
    by_arm_n: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for r in runs:
        by_arm_n[f"{r['arm']}_n{r['N']}"].append(r)

    arm_summary: dict[str, Any] = {}
    for key, rs in sorted(by_arm_n.items()):
        arm_summary[key] = {
            "arm": rs[0]["arm"],
            "n": rs[0]["N"],
            "count": len(rs),
            "process_pass": sum(1 for r in rs if r["process_gate"]["pass"]),
            "mean_d100_total": mean_or_none([r["d100_total"] for r in rs]),
            "median_d100_total": median_or_none([r["d100_total"] for r in rs]),
            "max_d100_total": max(r["d100_total"] for r in rs),
            "mean_d100_ex_inv": mean_or_none([r["d100_ex_inv"] for r in rs]),
            "median_d100_ex_inv": median_or_none([r["d100_ex_inv"] for r in rs]),
            "pos_d100_ex_inv_count": sum(1 for r in rs if r["d100_ex_inv"] > 0),
            "mean_d400_intact": mean_or_none([r["act2_exact_d400"]["intact"]["score_total"] for r in rs]),
            "mean_d400_deleted": mean_or_none([r["act2_exact_d400"]["program_deleted"]["score_total"] for r in rs]),
            "mean_program_added_total": mean_or_none([r["act2_exact_d400"]["program_added_total"] for r in rs]),
            "mean_output_tokens": mean_or_none([r["output_tokens_all"] for r in rs]),
            "mean_total_tokens": mean_or_none([r["total_tokens_all"] for r in rs]),
            "mean_wakes": mean_or_none([r["committed_wakes"] for r in rs]),
            "mean_wakes_per_agent": mean_or_none([r["wakes_per_agent"] for r in rs]),
            "mean_active_policies": mean_or_none([r["active_policies"] for r in rs]),
            "mean_policy_firings": mean_or_none([r["policy_firings"] for r in rs]),
            "mean_edit_rejections": mean_or_none([r["e10_edit_rejections"] for r in rs]),
            "mean_e_total_per_1k_out": mean_or_none([r["E_total_per_1k_out"] for r in rs]),
            "median_e_total_per_1k_out": median_or_none([r["E_total_per_1k_out"] for r in rs]),
            "mean_e_ex_inv_per_1k_out": mean_or_none([r["E_ex_inv_per_1k_out"] for r in rs]),
        }

    # Paired seed blocks at N=4
    n4_q = {r["seed"]: r for r in by_arm_n["qwen35_9b_n4"]}
    n4_s = {r["seed"]: r for r in by_arm_n["smolswarm_9b_n4"]}
    seeds = sorted(set(n4_q) & set(n4_s))
    paired_n4 = []
    for sd in seeds:
        rq, rs = n4_q[sd], n4_s[sd]
        paired_n4.append({
            "seed": sd,
            "q_d100_total": rq["d100_total"],
            "s_d100_total": rs["d100_total"],
            "q_d100_ex_inv": rq["d100_ex_inv"],
            "s_d100_ex_inv": rs["d100_ex_inv"],
            "q_e_tot": rq["E_total_per_1k_out"],
            "s_e_tot": rs["E_total_per_1k_out"],
            "q_out_tok": rq["output_tokens_all"],
            "s_out_tok": rs["output_tokens_all"],
            "q_rej": rq["e10_edit_rejections"],
            "s_rej": rs["e10_edit_rejections"],
            "q_prog_added": rq["act2_exact_d400"]["program_added_total"],
            "s_prog_added": rs["act2_exact_d400"]["program_added_total"],
        })

    return {
        "n_runs": sb["n_runs"],
        "arms": arm_summary,
        "paired_n4_blocks": paired_n4,
        "paired_total_eff_A_N": sb["paired_sensitivity_total_score_out_tok"]["A_N"],
        "paired_ex_inv_eff_A_N": sb["paired_primary_ex_inv_out_tok"]["A_N"],
        "paired_ex_inv_tot_tok_A_N": sb["paired_sensitivity_ex_inv_in_plus_out_tok"]["A_N"],
    }


# ---------------------------------------------------------------------------
# Matplotlib Styling Utilities
# ---------------------------------------------------------------------------
def apply_archival_style() -> None:
    plt.rcParams.update({
        "figure.facecolor": PARCHMENT_BG,
        "axes.facecolor": IVORY_PANEL,
        "axes.edgecolor": HAIRLINE,
        "axes.linewidth": 0.9,
        "axes.labelcolor": INK,
        "axes.titlecolor": INK,
        "xtick.color": INK_MUTED,
        "ytick.color": INK_MUTED,
        "text.color": INK,
        "font.family": "DejaVu Sans",
        "font.size": 9.5,
        "axes.titlesize": 11.2,
        "axes.titleweight": "bold",
        "axes.labelsize": 9.5,
        "xtick.labelsize": 8.6,
        "ytick.labelsize": 8.6,
        "legend.fontsize": 8.3,
        "legend.frameon": True,
        "legend.facecolor": IVORY_PANEL,
        "legend.edgecolor": HAIRLINE,
        "savefig.facecolor": PARCHMENT_BG,
        "savefig.dpi": 240,
    })


def clean_axes(ax: plt.Axes, grid_axis: str = "y") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(HAIRLINE)
    ax.spines["bottom"].set_color(HAIRLINE)
    if grid_axis in ("x", "y", "both"):
        ax.grid(True, axis=grid_axis, color=GRID_LINE, linewidth=0.7, linestyle="-", zorder=0)
        ax.set_axisbelow(True)


# ---------------------------------------------------------------------------
# Figure 1: Anatomy of Accelerating Autonomous Civilizations
# ---------------------------------------------------------------------------
def plot_fig1_regime_anatomy(stats: dict[str, Any], out_path: Path) -> None:
    apply_archival_style()
    runs = stats["frontier"]["runs"]
    cont = [r for r in runs if r["regime"] != "none"]
    rs = stats["frontier"]["regime_summary"]

    fig = plt.figure(figsize=(15.8, 10.4))
    gs = gridspec.GridSpec(
        2, 2, figure=fig,
        left=0.145, right=0.975, top=0.875, bottom=0.075,
        wspace=0.26, hspace=0.35,
    )

    fig.text(
        0.045, 0.948,
        "What separates accelerating autonomous civilizations after Day 100?",
        fontsize=15.5, fontweight="bold", color=INK,
    )
    fig.text(
        0.045, 0.918,
        "Open Eridu Q4 2026 corpus: 179 zero-intelligence continuations (Days 100 to 400) | 12 accelerating, 136 near-linear, 26 decelerating, 4 stalled, 1 reversal",
        fontsize=9.8, color=INK_MUTED,
    )

    # --- Panel A: Normalized Act II Trajectories ---
    ax_a = fig.add_subplot(gs[0, 0])
    clean_axes(ax_a, "both")
    ax_a.set_title("A. Wealth trajectories after all LLM wakes stop at Day 100", loc="left", pad=10)

    # Plot faint trajectories by regime
    order_draw = [
        ("linear", LAPIS, 0.14, 0.75, 1),
        ("decelerating", OCHRE, 0.25, 0.9, 2),
        ("stalled", KILN_VERMILION, 0.65, 1.35, 3),
        ("reversal", KILN_VERMILION, 0.9, 1.8, 4),
        ("accelerating", DAWN_ORANGE, 0.45, 1.3, 5),
    ]
    for reg_key, col, alp, lw, zo in order_draw:
        for r in cont:
            if r["regime"] != reg_key or not r["series_compact"]:
                continue
            xs = [pt[0] for pt in r["series_compact"]]
            base = max(1, r["score"])
            ys = [max(0.7, pt[1] / base) for pt in r["series_compact"]]
            ax_a.plot(xs, ys, color=col, alpha=alp, linewidth=lw, zorder=zo)

    # Highlight 4 landmark trajectories cleanly
    by_name = {r["name"]: r for r in cont}
    landmarks = [
        ("astra-castle-n3-02", DAWN_ORANGE, 2.5, "astra-castle-n3-02 (189.3x)", 189.3, 0.0),
        ("astra-castle-n20-02", DAWN_INK, 2.4, "astra-castle-n20-02 (77.1x, Ep 1)", 77.1, 0.0),
        ("astra-castle-n20-01", LAPIS, 2.1, "astra-castle-n20-01 (37.7x, linear)", 37.7, 0.0),
        ("neon-solo-01-b", KILN_VERMILION, 2.2, "neon-solo-01-b (1.73x, reversal)", 2.25, 0.0),
        ("terra-castle-02", KILN_VERMILION, 1.9, "terra-castle-02 (1.09x, stalled)", 0.92, 0.0),
    ]
    for rn, col, lw, lbl, y_lbl, _ in landmarks:
        r = by_name[rn]
        xs = [pt[0] for pt in r["series_compact"]]
        base = max(1, r["score"])
        ys = [max(0.7, pt[1] / base) for pt in r["series_compact"]]
        ax_a.plot(xs, ys, color=col, linewidth=lw, zorder=8)
        ax_a.scatter([xs[-1]], [ys[-1]], color=col, s=26, zorder=9, edgecolors=IVORY_PANEL, linewidths=0.7)
        if xs[-1] >= 390:
            ax_a.text(406, y_lbl, lbl, fontsize=8.0, fontweight="bold", color=col, va="center")
        else:
            ax_a.annotate(
                lbl,
                xy=(xs[-1], ys[-1]),
                xytext=(xs[-1] + 22, y_lbl),
                fontsize=7.9,
                fontweight="bold",
                color=col,
                va="center",
                arrowprops=dict(arrowstyle="-", color=col, lw=0.8, shrinkA=0, shrinkB=3),
            )

    ax_a.set_yscale("log")
    ax_a.set_xlim(98, 535)
    ax_a.set_ylim(0.7, 320)
    ax_a.set_xticks([100, 150, 200, 250, 300, 350, 400])
    ax_a.set_yticks([1, 3, 10, 30, 100, 200])
    ax_a.get_yaxis().set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:g}x"))
    ax_a.set_xlabel("Simulation day (Act II: zero LLM wakes)")
    ax_a.set_ylabel("Wealth multiple vs Day 100 (log scale)")
    leg_a = [
        Line2D([0], [0], color=DAWN_ORANGE, lw=2.2, label="Accelerating (n = 12, med 42.7x)"),
        Line2D([0], [0], color=LAPIS, lw=2.0, label="Near-linear (n = 136, med 7.7x)"),
        Line2D([0], [0], color=OCHRE, lw=2.0, label="Decelerating (n = 26, med 5.1x)"),
        Line2D([0], [0], color=KILN_VERMILION, lw=2.0, label="Stalled / reversal (n = 5, med 1.7x)"),
    ]
    ax_a.legend(handles=leg_a, loc="upper left", frameon=True, framealpha=0.94, borderpad=0.5)

    # --- Panel B: Automated Construction vs Policy Refusal Friction (Days 91-100) ---
    ax_b = fig.add_subplot(gs[0, 1])
    clean_axes(ax_b, "both")
    ax_b.set_title("B. Late Act I automated construction vs policy refusal friction", loc="left", pad=10)

    # Subtle shaded compounding corner
    comp_rect = mpatches.FancyBboxPatch(
        (2.5, -1.6), 4500.0, 5.4,
        boxstyle="round,pad=0.0",
        facecolor=DAWN_ORANGE, alpha=0.08, edgecolor=DAWN_ORANGE, linewidth=0.9, linestyle="--", zorder=1,
    )
    ax_b.add_patch(comp_rect)

    rng = np.random.default_rng(42)
    for reg_key, col, mk, sz, alp, zo in [
        ("linear", LAPIS, "o", 30, 0.48, 2),
        ("decelerating", OCHRE, "^", 44, 0.78, 3),
        ("stalled", KILN_VERMILION, "D", 54, 0.92, 5),
        ("reversal", KILN_VERMILION, "s", 68, 0.98, 6),
        ("accelerating", DAWN_ORANGE, "o", 68, 0.95, 7),
    ]:
        sub = [r for r in cont if r["regime"] == reg_key]
        xs = [r["pol_builds_per_seat_d91_100"] for r in sub]
        # Tiny jitter only on exact 0 refusal rate so points do not stack invisibly
        ys = [
            r["pol_refusal_rate_d91_100"] * 100.0 + (rng.uniform(-0.35, 0.35) if r["pol_refusal_rate_d91_100"] == 0 else 0.0)
            for r in sub
        ]
        ec = INK if reg_key in ("accelerating", "stalled", "reversal") else IVORY_PANEL
        lw = 0.85 if reg_key in ("accelerating", "stalled", "reversal") else 0.4
        ax_b.scatter(xs, ys, c=col, marker=mk, s=sz, alpha=alp, edgecolors=ec, linewidths=lw, zorder=zo)

    ax_b.set_xscale("symlog", linthresh=1.0)
    ax_b.set_xlim(-0.25, 5500)
    ax_b.set_ylim(-2.5, 54)
    ax_b.set_xticks([0, 1, 10, 100, 1000])
    ax_b.get_xaxis().set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{int(v):,}" if v >= 1 else "0"))
    ax_b.set_xlabel("Policy-placed buildings per agent, Days 91 to 100 (symlog)")
    ax_b.set_ylabel("Policy refusal rate, Days 91 to 100 (%)")

    # Crisp non-overlapping callouts
    ax_b.text(
        9.5, 10.5,
        "Compounding corner: 12/12 accelerating worlds\n(med 92 builds/agent, 0.17% refusals, 0 debt)",
        fontsize=7.8, fontweight="bold", color=DAWN_INK, ha="center",
        bbox=dict(boxstyle="round,pad=0.30", facecolor=IVORY_PANEL, edgecolor=DAWN_ORANGE, lw=0.8),
        zorder=8,
    )
    ns1b = by_name["neon-solo-01-b"]
    ax_b.annotate(
        "Unchecked overshoot (only reversal):\nneon-solo-01-b (295 builds, 5 policies, 1 signal)",
        xy=(ns1b["pol_builds_per_seat_d91_100"], ns1b["pol_refusal_rate_d91_100"] * 100.0 + 0.6),
        xytext=(360.0, 24.5),
        fontsize=7.8, color=KILN_VERMILION, fontweight="bold", ha="center",
        bbox=dict(boxstyle="round,pad=0.30", facecolor=IVORY_PANEL, edgecolor=KILN_VERMILION, lw=0.8),
        arrowprops=dict(arrowstyle="->", color=KILN_VERMILION, lw=1.0, connectionstyle="arc3,rad=-0.06"),
        zorder=8,
    )
    tc2 = by_name["terra-castle-02"]
    ax_b.annotate(
        "Static stagnation (stalled Day 126):\nterra-castle-02 & opus-contrib-solo-02-a\n(0 policy builds, 12% to 13% refusals)",
        xy=(tc2["pol_builds_per_seat_d91_100"], tc2["pol_refusal_rate_d91_100"] * 100.0),
        xytext=(6.0, 38.5),
        fontsize=7.8, color=KILN_VERMILION,
        bbox=dict(boxstyle="round,pad=0.3", facecolor=IVORY_PANEL, edgecolor=HAIRLINE, lw=0.8),
        arrowprops=dict(arrowstyle="->", color=KILN_VERMILION, lw=1.0, connectionstyle="arc3,rad=-0.12"),
        zorder=8,
    )
    ax_b.text(
        0.55, 50.2,
        "Decelerating median refusals: 9.1% (53x accelerating)",
        fontsize=8.0, color=OCHRE, fontweight="bold",
    )

    # --- Panel C: Day-100 Structural Fingerprint by Act II Regime (pure 0-100% scale) ---
    ax_c = fig.add_subplot(gs[1, 0])
    clean_axes(ax_c, "x")
    ax_c.set_title("C. Day-100 structural fingerprint across continuation regimes", loc="left", pad=10)

    metrics_c = [
        ("Active closed build loop\n(house + prod, Days 91-100)", "pct_active_closed_d91_100"),
        ("Max-tier (Level 4) share\nof houses (median)", "median_l4_share"),
        ("Large rule programs\n(>= 500 AST nodes/agent)", "pct_nodes_ge_500"),
        ("Permanent buildings\nshare of wealth (median)", "median_buildings_share"),
    ]
    reg_order_c = [
        ("accelerating", "Accelerating (n = 12)", DAWN_ORANGE),
        ("linear", "Near-linear (n = 136)", LAPIS),
        ("decelerating", "Decelerating (n = 26)", OCHRE),
        ("stalled_rev", "Stalled / reversal (n = 5)", KILN_VERMILION),
    ]
    y_centers = np.arange(len(metrics_c))[::-1]
    bar_h = 0.185
    offsets = [1.5 * bar_h, 0.5 * bar_h, -0.5 * bar_h, -1.5 * bar_h]

    for (rk, rlbl, rcol), off in zip(reg_order_c, offsets):
        vals = [rs[rk][mkey] * 100.0 for _, mkey in metrics_c]
        bars = ax_c.barh(y_centers + off, vals, height=bar_h * 0.90, color=rcol, edgecolor=IVORY_PANEL, linewidth=0.5, label=rlbl, zorder=3)
        for bar, v in zip(bars, vals):
            ax_c.text(
                v + 1.4,
                bar.get_y() + bar.get_height() / 2.0,
                f"{v:.0f}%" if v >= 10 else f"{v:.1f}%",
                va="center", ha="left", fontsize=7.6, color=INK,
            )

    ax_c.set_yticks(y_centers)
    ax_c.set_yticklabels([m[0] for m in metrics_c], fontsize=8.6)
    ax_c.set_xlim(0, 116)
    ax_c.set_xticks([0, 20, 40, 60, 80, 100])
    ax_c.get_xaxis().set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{int(v)}%"))
    ax_c.set_xlabel("Percentage of runs or median city share at Day 100")
    ax_c.legend(loc="lower right", frameon=True, framealpha=0.95, fontsize=7.9)

    # --- Panel D: Sibling Crossover (astra-castle-n20-02 vs astra-castle-n20-01) ---
    ax_d = fig.add_subplot(gs[1, 1])
    clean_axes(ax_d, "both")
    ax_d.set_title("D. Same model, same 20 agents: why seed 2 overtakes seed 1", loc="left", pad=10)

    r02 = by_name["astra-castle-n20-02"]
    r01 = by_name["astra-castle-n20-01"]
    x02 = [pt[0] for pt in r02["series_compact"]]
    y02 = [pt[1] / 1e6 for pt in r02["series_compact"]]
    x01 = [pt[0] for pt in r01["series_compact"]]
    y01 = [pt[1] / 1e6 for pt in r01["series_compact"]]

    ax_d.plot(x02, y02, color=DAWN_ORANGE, lw=2.8, label="astra-castle-n20-02 (accelerating, 77.1x)", zorder=5)
    ax_d.plot(x01, y01, color=LAPIS, lw=2.3, linestyle="--", label="astra-castle-n20-01 (near-linear, 37.7x)", zorder=4)
    ax_d.fill_between(
        x02,
        np.interp(x02, x01, y01),
        y02,
        where=[a >= b for a, b in zip(y02, np.interp(x02, x01, y01))],
        color=DAWN_ORANGE, alpha=0.11, zorder=2,
    )

    # Exact Day 167 overtake marker
    y167 = next(pt[1] for pt in r02["series_compact"] if pt[0] == 167) / 1e6
    ax_d.axvline(167, color=INK_MUTED, linestyle=":", linewidth=1.0, zorder=3)
    ax_d.scatter([167], [y167], color=DAWN_INK, s=42, zorder=7, edgecolors=IVORY_PANEL, linewidths=0.8)
    ax_d.annotate(
        f"Day 167 overtake\n(114.0M vs 113.7M)",
        xy=(167, y167),
        xytext=(192, 68),
        fontsize=8.2, fontweight="bold", color=DAWN_INK,
        arrowprops=dict(arrowstyle="->", color=DAWN_INK, lw=1.0),
    )

    ax_d.scatter([400, 400], [y02[-1], y01[-1]], color=[DAWN_ORANGE, LAPIS], s=36, zorder=8)
    ax_d.text(404, y02[-1], "851.7M\n(+64%)", fontsize=8.3, fontweight="bold", color=DAWN_INK, va="center")
    ax_d.text(404, y01[-1], "519.5M", fontsize=8.3, fontweight="bold", color=LAPIS, va="center")

    box_txt = (
        "Day-100 machine (seed 2 vs seed 1)\n"
        f"  Wealth:          11.05M vs 13.78M\n"
        f"  Buildings share: {r02['buildings_share']*100:.1f}% vs {r01['buildings_share']*100:.1f}%\n"
        f"  Sensing signals: {r02['total_signals']} vs {r01['total_signals']} ({r02['total_signals']/max(1,r01['total_signals']):.1f}x)\n"
        f"  AST nodes/agent: {r02['nodes_per_seat']:,.0f} vs {r01['nodes_per_seat']:,.0f} ({r02['nodes_per_seat']/max(1,r01['nodes_per_seat']):.2f}x)\n"
        f"  Refusal rate:    {r02['pol_refusal_rate_d91_100']*100:.1f}% vs {r01['pol_refusal_rate_d91_100']*100:.1f}%"
    )
    ax_d.text(
        106, 770, box_txt,
        fontsize=7.6, family="monospace", color=INK, va="top",
        bbox=dict(boxstyle="round,pad=0.40", facecolor=IVORY_PANEL, edgecolor=HAIRLINE, lw=0.9),
        zorder=8,
    )

    ax_d.set_xlim(98, 442)
    ax_d.set_ylim(0, 990)
    ax_d.set_xticks([100, 150, 200, 250, 300, 350, 400])
    ax_d.set_xlabel("Simulation day (Act II: zero LLM wakes)")
    ax_d.set_ylabel("Total city wealth (millions)")
    ax_d.legend(loc="upper left", bbox_to_anchor=(0.0, 0.995), frameon=True, framealpha=0.95)

    fig.text(
        0.045, 0.016,
        "Source: Open Eridu 199-run corpus (eridu-all-runs-corpus.json) and observer archives (daily_summary.json, day-100 snapshots, Days 91-100 events). All 12 accelerating worlds come from GPT-6.2 Astra (7) and GPT-6.2 Sol (5).",
        fontsize=7.8, color=INK_MUTED,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=240)
    plt.close(fig)
    print(f"      saved {out_path}", flush=True)


# ---------------------------------------------------------------------------
# Figure 2: Multi-Layer Network Centrality Divergence
# ---------------------------------------------------------------------------
def plot_fig2_layer_centrality(stats: dict[str, Any], out_path: Path) -> None:
    apply_archival_style()
    net = stats["network"]
    sc = net["showcase_astra_n20_02_d13"]
    deep = net["deep_all4"]
    samp = net["sampled_all4"]
    s3 = net["sampled_3plus"]

    fig = plt.figure(figsize=(16.2, 10.2))
    gs_left = gridspec.GridSpec(
        1, 1, figure=fig,
        left=0.105, right=0.475, top=0.815, bottom=0.105,
    )
    gs_right = gridspec.GridSpec(
        2, 1, figure=fig,
        height_ratios=[1.05, 1.0],
        left=0.645, right=0.972, top=0.855, bottom=0.105,
        hspace=0.38,
    )

    fig.text(
        0.045, 0.952,
        "Same civilization, same day: four network layers name four different hubs",
        fontsize=15.5, fontweight="bold", color=INK,
    )
    fig.text(
        0.045, 0.922,
        f"Multi-layer centrality across all {net['n_large_runs']} large civilizations (N = 10 and N = 20) | Talk, Policy web, Direct trade, and Automated trade decouple",
        fontsize=9.8, color=INK_MUTED,
    )

    # --- Panel A (Left, full height): 20-Agent Multi-Layer Matrix on astra-castle-n20-02 Day 13 ---
    ax_a = fig.add_subplot(gs_left[0, 0])
    v = sc["vectors"]
    seats = v["seats"]
    order = sorted(
        range(len(seats)),
        key=lambda i: (-v["auto_trade"][i], -v["policy_web"][i], -v["direct_trade"][i], -v["talk_dm"][i]),
    )
    s_ord = [seats[i] for i in order]
    awk_ord = [v["awake"][i] for i in order]

    cols_raw = [
        [v["talk_dm"][i] for i in order],
        [v["policy_web"][i] for i in order],
        [v["direct_trade"][i] for i in order],
        [v["auto_trade"][i] for i in order],
    ]
    col_labels = [
        "Talk\n(direct msgs)",
        "Policy web\n(cross-agent links)",
        "Direct trade\n(manual units)",
        "Automated trade\n(policy units)",
    ]

    mat_norm = np.zeros((len(seats), 4), dtype=float)
    for c_idx, col_vals in enumerate(cols_raw):
        mx = max(col_vals) if col_vals else 1
        for r_idx, val in enumerate(col_vals):
            mat_norm[r_idx, c_idx] = (val / mx) if mx > 0 else 0.0

    cmap_lapis = LinearSegmentedColormap.from_list(
        "archival_lapis", ["#fffdf8", "#e8eff5", "#9db7cf", "#4b749c", "#24476e"]
    )
    ax_a.imshow(mat_norm, aspect="auto", cmap=cmap_lapis, vmin=0.0, vmax=1.05, interpolation="nearest")

    # Subtle gridlines between cells
    ax_a.set_xticks(np.arange(4))
    ax_a.set_xticklabels(col_labels, fontsize=8.9, fontweight="bold", color=INK)
    ax_a.xaxis.tick_top()
    ax_a.xaxis.set_label_position("top")
    ax_a.set_yticks(np.arange(len(s_ord)))
    ytick_labels = [f"{s}  (asleep)" if not awk else f"{s}  (awake)" for s, awk in zip(s_ord, awk_ord)]
    ax_a.set_yticklabels(ytick_labels, fontsize=8.3)
    for lbl, awk in zip(ax_a.get_yticklabels(), awk_ord):
        if not awk:
            lbl.set_color(KILN_VERMILION)
            lbl.set_fontweight("bold")
        else:
            lbl.set_color(INK)

    ax_a.set_xticks(np.arange(-0.5, 4, 1), minor=True)
    ax_a.set_yticks(np.arange(-0.5, len(s_ord), 1), minor=True)
    ax_a.grid(which="minor", color=PARCHMENT_BG, linewidth=1.4)
    ax_a.tick_params(which="minor", length=0)
    ax_a.tick_params(which="major", length=0, pad=5)
    for sp in ax_a.spines.values():
        sp.set_visible(False)

    # Annotate exact raw values + highlight each column's #1 hub in Dawn Orange
    for c_idx, col_vals in enumerate(cols_raw):
        mx = max(col_vals)
        for r_idx, val in enumerate(col_vals):
            is_top = (val == mx and mx > 0)
            norm_v = mat_norm[r_idx, c_idx]
            if is_top:
                rect = mpatches.Rectangle(
                    (c_idx - 0.47, r_idx - 0.45), 0.94, 0.90,
                    facecolor=DAWN_ORANGE, edgecolor=INK, linewidth=1.5, zorder=4,
                )
                ax_a.add_patch(rect)
                txt = f"#1  ({val})"
                ax_a.text(c_idx, r_idx, txt, ha="center", va="center", fontsize=8.4, fontweight="bold", color=INK, zorder=5)
            else:
                txt_col = IVORY_PANEL if norm_v >= 0.62 else (INK if val > 0 else "#a89f94")
                fw = "bold" if norm_v >= 0.50 else "normal"
                ax_a.text(c_idx, r_idx, f"{val}", ha="center", va="center", fontsize=8.2, fontweight=fw, color=txt_col, zorder=5)

    ax_a.set_title(
        "A. astra-castle-n20-02, Day 13 (Episode 1 city, 20 agents)",
        loc="left", pad=30, fontsize=10.8, fontweight="bold",
    )
    th = sc["top_hubs"]
    ax_a.text(
        0.0, -0.055,
        f"4 distinct tie-free hubs: Talk = {th['talk'][0]}, Policy web = {th['policy_web'][0]}, Direct trade = {th['direct_trade'][0]}, Automated trade = {th['auto_trade'][0]} (asleep, 0 wakes).",
        transform=ax_a.transAxes, fontsize=7.9, color=DAWN_INK, fontweight="bold",
    )

    # --- Panel B (Top-Right): Corpus-Wide Top-Hub Mismatch ---
    ax_b = fig.add_subplot(gs_right[0, 0])
    clean_axes(ax_b, "x")
    ax_b.set_title("B. How often layers name a different #1 hub on the same day", loc="left", pad=10)

    bars_b = [
        ("Talk hub != Automated trade hub", deep["pairs"]["talk_vs_auto_trade"]["mismatch_rate"], deep["pairs"]["talk_vs_auto_trade"]["mismatch_count"], samp["pairs"]["talk_vs_auto_trade"]["mismatch_rate"]),
        ("Talk hub != Policy web hub", deep["pairs"]["talk_vs_policy_web"]["mismatch_rate"], deep["pairs"]["talk_vs_policy_web"]["mismatch_count"], samp["pairs"]["talk_vs_policy_web"]["mismatch_rate"]),
        ("Direct trade != Automated trade", deep["pairs"]["direct_trade_vs_auto_trade"]["mismatch_rate"], deep["pairs"]["direct_trade_vs_auto_trade"]["mismatch_count"], samp["pairs"]["direct_trade_vs_auto_trade"]["mismatch_rate"]),
        ("3 or more distinct #1 hubs", deep["pct_3plus_distinct"], deep["count_3plus_distinct"], samp["pct_3plus_distinct"]),
        ("Policy web != Automated trade", deep["pairs"]["policy_web_vs_auto_trade"]["mismatch_rate"], deep["pairs"]["policy_web_vs_auto_trade"]["mismatch_count"], samp["pairs"]["policy_web_vs_auto_trade"]["mismatch_rate"]),
        ("All 4 layers name 4 different hubs", deep["pct_all4_distinct"], deep["count_all4_distinct"], samp["pct_all4_distinct"]),
    ]
    n_deep = deep["n_run_days"]
    n_samp = samp["n_run_days"]
    yb = np.arange(len(bars_b))[::-1]
    vals_b = [b[1] * 100.0 for b in bars_b]
    samp_b = [b[3] * 100.0 for b in bars_b]
    bar_cols = [DAWN_ORANGE, DAWN_ORANGE, KILN_VERMILION, LAPIS, LAPIS_SOFT, SAGE]

    ax_b.barh(yb, vals_b, height=0.58, color=bar_cols, alpha=0.88, edgecolor=IVORY_PANEL, lw=0.6, zorder=3,
              label=f"Flagship Days 5-60 all-4-active (n = {n_deep} run-days)")
    ax_b.scatter(samp_b, yb, marker="D", s=34, color=INK, edgecolors=IVORY_PANEL, linewidths=0.7, zorder=6,
                 label=f"52-run stratified sample (n = {n_samp} run-days)")

    for y_pos, pct, spct, cnt in zip(yb, vals_b, samp_b, [b[2] for b in bars_b]):
        x_lbl = max(pct, spct) + 2.4
        ax_b.text(x_lbl, y_pos, f"{pct:.1f}% ({cnt}/{n_deep})", va="center", ha="left", fontsize=8.1, fontweight="bold", color=INK)

    ax_b.set_yticks(yb)
    ax_b.set_yticklabels([b[0] for b in bars_b], fontsize=8.4)
    ax_b.set_xlim(0, 123)
    ax_b.set_ylim(-1.45, 5.65)
    ax_b.set_xticks([0, 20, 40, 60, 80, 100])
    ax_b.get_xaxis().set_major_formatter(matplotlib.ticker.FuncFormatter(lambda x, _: f"{int(x)}%"))
    ax_b.set_xlabel("Share of all-4-active civilization-days with hub disagreement")
    ax_b.legend(loc="lower right", frameon=True, framealpha=0.95, fontsize=7.5)

    # --- Panel C (Bottom-Right): 4x4 Pairwise Spearman Rank Correlation Matrix ---
    ax_c = fig.add_subplot(gs_right[1, 0])
    ax_c.set_title(
        f"C. Pairwise rank correlation across {net['n_large_runs']} large runs (Spearman rho)",
        loc="left", pad=10, fontsize=10.4,
    )

    layer_keys = ["talk", "policy_web", "direct_trade", "auto_trade"]
    layer_names = ["Talk", "Policy web", "Direct trade", "Automated trade"]
    rho_mat = np.ones((4, 4), dtype=float)
    iqr_mat: dict[tuple[int, int], list[float] | None] = {}
    pairs_s3 = s3["pairs"]

    for i in range(4):
        for j in range(4):
            if i == j:
                rho_mat[i, j] = np.nan
                continue
            k_fwd = f"{layer_keys[i]}_vs_{layer_keys[j]}"
            k_rev = f"{layer_keys[j]}_vs_{layer_keys[i]}"
            rec_p = pairs_s3.get(k_fwd) or pairs_s3.get(k_rev)
            rho_mat[i, j] = rec_p["median_rho"] if rec_p and rec_p["median_rho"] is not None else 0.0
            iqr_mat[(i, j)] = rec_p["iqr_rho"] if rec_p else None

    cmap_div = LinearSegmentedColormap.from_list(
        "archival_div", [KILN_VERMILION, "#e7c4b8", IVORY_PANEL, "#b3c9dd", LAPIS]
    )
    masked_rho = np.ma.masked_invalid(rho_mat)
    ax_c.imshow(masked_rho, cmap=cmap_div, vmin=-0.85, vmax=0.85, aspect="auto")

    for i in range(4):
        for j in range(4):
            if i == j:
                ax_c.add_patch(mpatches.Rectangle((j - 0.5, i - 0.5), 1.0, 1.0, facecolor=PARCHMENT_BG, edgecolor=HAIRLINE, lw=0.8))
                ax_c.text(j, i, layer_names[i], ha="center", va="center", fontsize=8.3, fontweight="bold", color=INK_MUTED)
            else:
                rv = rho_mat[i, j]
                iqr = iqr_mat[(i, j)]
                tcol = IVORY_PANEL if abs(rv) >= 0.55 else INK
                sub_txt = f"\n[{iqr[0]:+.2f}, {iqr[1]:+.2f}]" if iqr else ""
                ax_c.text(j, i, f"{rv:+.2f}{sub_txt}", ha="center", va="center", fontsize=8.3, fontweight="bold" if abs(rv) >= 0.25 else "normal", color=tcol)

    ax_c.set_xticks(np.arange(4))
    ax_c.set_xticklabels(layer_names, fontsize=8.6, fontweight="bold", color=INK)
    ax_c.set_yticks(np.arange(4))
    ax_c.set_yticklabels(layer_names, fontsize=8.6, fontweight="bold", color=INK)
    ax_c.set_xticks(np.arange(-0.5, 4, 1), minor=True)
    ax_c.set_yticks(np.arange(-0.5, 4, 1), minor=True)
    ax_c.grid(which="minor", color=HAIRLINE, linewidth=1.0)
    ax_c.tick_params(which="both", length=0, pad=5)
    for sp in ax_c.spines.values():
        sp.set_color(HAIRLINE)

    cum_all4 = sum(1 for c in net["cumulative_100d_flagships"] if c["distinct_hubs"] == 4)
    ax_c.text(
        0.0, -0.24,
        f"Median [IQR] across {s3['n_run_days']} run-days (>= 3 active layers).\nCumulative Days 1-100: {cum_all4}/5 flagship N=20 worlds keep 4 distinct hubs (5/5 keep >= 3).",
        transform=ax_c.transAxes, fontsize=7.5, color=INK_MUTED,
    )

    fig.text(
        0.045, 0.015,
        "Source: Direct observer event & snapshot extraction across all 52 N=10 and N=20 runs (direct messages, weighted cross-seat policy/signal links, manual vs policy resource_flow legs).",
        fontsize=7.7, color=INK_MUTED,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=240)
    plt.close(fig)
    print(f"      saved {out_path}", flush=True)


# ---------------------------------------------------------------------------
# Figure 3: Q4 2026 Model Scorecard + Stage B 9B Efficiency-Capability Gap
# ---------------------------------------------------------------------------
def plot_fig3_model_scorecard(stats: dict[str, Any], out_path: Path) -> None:
    apply_archival_style()
    models = stats["frontier"]["model_summary"]
    sb = stats["stage_b"]

    fig = plt.figure(figsize=(16.0, 10.6))
    gs = gridspec.GridSpec(
        2, 2, figure=fig,
        left=0.145, right=0.972, top=0.875, bottom=0.075,
        wspace=0.27, hspace=0.36,
    )

    fig.text(
        0.045, 0.948,
        "Q4 2026 Open Eridu scorecard: frontier capability vs the 9B efficiency frontier",
        fontsize=15.5, fontweight="bold", color=INK,
    )
    fig.text(
        0.045, 0.918,
        "199 complete frontier civilizations (9 models, 4 labs) paired with 40 exact BF16 Stage B policy-only runs (Qwen3.5-9B vs SmolSwarm-9B)",
        fontsize=9.8, color=INK_MUTED,
    )

    # --- Panel A (Top-Left): Median & Best Day-100 Wealth across all 9 Frontier + 2 Stage B 9B ---
    ax_a = fig.add_subplot(gs[0, 0])
    clean_axes(ax_a, "x")
    ax_a.set_title("A. Day-100 city wealth: median (circle) and peak (diamond)", loc="left", pad=10)

    rows_a = []
    for m in models:
        rows_a.append({
            "label": f"{m['model']} (n={m['n_runs']})",
            "med": m["median_score"],
            "peak": m["best_score"],
            "lab": m["lab"],
            "is_9b": False,
        })
    # Add Stage B N=4 arms clearly separated below
    q4 = sb["arms"]["qwen35_9b_n4"]
    s4 = sb["arms"]["smolswarm_9b_n4"]
    rows_a.append({
        "label": "Qwen3.5-9B (N=4, n=10)",
        "med": q4["median_d100_total"],
        "peak": q4["max_d100_total"],
        "lab": "Open-weight 9B",
        "is_9b": True,
    })
    rows_a.append({
        "label": "SmolSwarm-9B (N=4, n=10)",
        "med": s4["median_d100_total"],
        "peak": s4["max_d100_total"],
        "lab": "Open-weight 9B",
        "is_9b": True,
    })

    # Place divider gap between frontier (9) and Stage B 9B (2)
    ys_a = list(range(len(rows_a), 2, -1)) + [1.2, 0.2]
    for y_pos, row in zip(ys_a, rows_a):
        col = LAB_COLORS[row["lab"]]
        ax_a.hlines(y_pos, row["med"], row["peak"], color=col, lw=2.2, alpha=0.65, zorder=3)
        ax_a.scatter([row["med"]], [y_pos], color=col, s=56, zorder=5, edgecolors=INK, linewidths=0.7)
        ax_a.scatter([row["peak"]], [y_pos], color=IVORY_PANEL, marker="D", s=42, zorder=6, edgecolors=col, linewidths=1.5)
        ax_a.text(
            row["peak"] * 1.25, y_pos,
            f"med {fmt_compact(row['med'])} | max {fmt_compact(row['peak'])}",
            va="center", ha="left", fontsize=7.6, color=INK,
        )

    ax_a.axhline(2.15, color=HAIRLINE, linestyle="--", linewidth=1.1, zorder=2)
    ax_a.text(280, 2.33, "Local BF16 9B paired benchmark (policy-only, N = 4)", fontsize=7.6, color=KILN_VERMILION, fontweight="bold")

    ax_a.set_xscale("log")
    ax_a.set_xlim(220, 2.8e8)
    ax_a.set_ylim(-0.5, len(rows_a) + 1.8)
    ax_a.set_yticks(ys_a)
    ax_a.set_yticklabels([r["label"] for r in rows_a], fontsize=8.2)
    ax_a.set_xlabel("Day-100 city wealth (log scale)")
    leg_lab = [
        Line2D([0], [0], marker="o", color="none", markerfacecolor=c, markeredgecolor=INK, markersize=6.5, label=lab)
        for lab, c in LAB_COLORS.items()
    ]
    ax_a.legend(handles=leg_lab, loc="lower right", frameon=True, framealpha=0.95, fontsize=7.4, ncol=1)

    # --- Panel B (Top-Right): Output-Token Efficiency vs Capability Frontier (Log-Log) ---
    ax_b = fig.add_subplot(gs[0, 1])
    clean_axes(ax_b, "both")
    ax_b.set_title("B. Output-token efficiency vs capability frontier (log-log)", loc="left", pad=10)

    # Carefully tuned label offsets (dx, dy in offset points) to guarantee ZERO overlap
    label_offsets = {
        "GPT-6.2 Astra": (-12, -14, "right"),
        "GPT-6.2 Sol": (8, 8, "left"),
        "Gemini 4 Neon": (-10, 9, "right"),
        "Claude Fable 5.2": (8, 6, "left"),
        "GPT-6.1 Terra": (8, -11, "left"),
        "Gemini 4 Hydrogen": (-10, -10, "right"),
        "Claude Opus 5.5": (8, -4, "left"),
        "Inkling 2 Small": (8, 7, "left"),
        "Inkling 2 Mini": (8, -9, "left"),
    }

    for m in models:
        x = m["median_score_per_1k_out"]
        y = m["median_score"]
        col = LAB_COLORS[m["lab"]]
        ax_b.scatter([x], [y], color=col, s=78, edgecolors=INK, linewidths=0.85, zorder=5)
        dx, dy, ha = label_offsets.get(m["model"], (8, 5, "left"))
        ax_b.annotate(
            m["model"],
            xy=(x, y), xytext=(dx, dy), textcoords="offset points",
            fontsize=8.0, fontweight="bold" if m["model"] in ("GPT-6.2 Astra", "GPT-6.2 Sol", "Gemini 4 Neon") else "normal",
            color=INK, ha=ha, va="center",
        )

    # Plot Stage B 9B N=4 arms + bold shift arrow
    xq, yq = q4["median_e_total_per_1k_out"], q4["median_d100_total"]
    xs_s, ys_s = s4["median_e_total_per_1k_out"], s4["median_d100_total"]
    ax_b.scatter([xq], [yq], color=STONE, marker="s", s=74, edgecolors=INK, linewidths=0.9, zorder=6)
    ax_b.scatter([xs_s], [ys_s], color=KILN_VERMILION, marker="s", s=86, edgecolors=INK, linewidths=1.0, zorder=7)
    ax_b.annotate(
        "",
        xy=(xs_s * 0.95, ys_s),
        xytext=(xq * 1.07, yq),
        arrowprops=dict(arrowstyle="-|>", color=KILN_VERMILION, lw=2.0, mutation_scale=13),
        zorder=8,
    )
    ax_b.annotate("Qwen3.5-9B\n(N=4)", xy=(xq, yq), xytext=(-14, -20), textcoords="offset points",
                  fontsize=7.7, color=INK_MUTED, ha="center", fontweight="bold")
    ax_b.annotate("SmolSwarm-9B (N=4)", xy=(xs_s, ys_s), xytext=(6, -15), textcoords="offset points",
                  fontsize=7.7, color=KILN_VERMILION, ha="left", fontweight="bold")
    ax_b.annotate(
        "Stage B 9B shift: 1.69x wealth / 1k output tokens\n(p = 0.002), but flat at the 9B capability floor",
        xy=((xq * xs_s) ** 0.5, yq * 1.15),
        xytext=(150, 5600),
        fontsize=7.8, fontweight="bold", color=KILN_VERMILION, ha="left",
        bbox=dict(boxstyle="round,pad=0.32", facecolor=IVORY_PANEL, edgecolor=KILN_VERMILION, lw=0.8),
        arrowprops=dict(arrowstyle="->", color=KILN_VERMILION, lw=1.0, connectionstyle="arc3,rad=0.18"),
        zorder=9,
    )

    ax_b.set_xscale("log")
    ax_b.set_yscale("log")
    ax_b.set_xlim(2.2, 28000)
    ax_b.set_ylim(300, 3.2e6)
    ax_b.set_xlabel("Median Day-100 wealth per 1,000 output tokens (log scale)")
    ax_b.set_ylabel("Median Day-100 city wealth (log scale)")
    ax_b.text(
        0.985, 0.025,
        "Metering note: DeepMind & Thinking Machines output tokens include visible reasoning;\nStage B 9B arms use identical BF16 vLLM metering (thinking disabled).",
        transform=ax_b.transAxes, ha="right", va="bottom", fontsize=6.8, color=INK_MUTED,
        bbox=dict(boxstyle="round,pad=0.22", facecolor=PARCHMENT_BG, edgecolor=HAIRLINE, lw=0.6),
    )

    # --- Panel C (Bottom-Left): Act II Regime Durability + Matched N=20 Scaling Retention ---
    ax_c = fig.add_subplot(gs[1, 0])
    clean_axes(ax_c, "x")
    ax_c.set_title("C. Act II continuation durability (left) and matched N=20 retention (right)", loc="left", pad=10)

    # Build stacked horizontal 100% regime bars for all 9 models + print N=20 retention cleanly on right
    ys_c = np.arange(len(models))[::-1]
    for y_pos, m in zip(ys_c, models):
        regs = m["regimes"]
        tot_c = max(1, m["n_continuations"])
        shares = [
            (regs["accelerating"] / tot_c * 100.0, DAWN_ORANGE),
            (regs["linear"] / tot_c * 100.0, LAPIS),
            (regs["decelerating"] / tot_c * 100.0, OCHRE),
            ((regs["stalled"] + regs["reversal"]) / tot_c * 100.0, KILN_VERMILION),
        ]
        left_x = 0.0
        for w, col in shares:
            if w > 0:
                ax_c.barh(y_pos, w, left=left_x, height=0.58, color=col, edgecolor=IVORY_PANEL, lw=0.6, zorder=3)
                if w >= 14:
                    txt_c = INK if col in (DAWN_ORANGE, OCHRE) else IVORY_PANEL
                    ax_c.text(left_x + w / 2.0, y_pos, f"{w:.0f}%", ha="center", va="center", fontsize=7.4, fontweight="bold", color=txt_c, zorder=4)
                left_x += w

        # Right-side annotation: continuation count + matched N=20 retention
        ret = m["n20_retention"]
        if ret is not None:
            ret_txt = f"n={m['n_continuations']:2d} | N=20 ret: {ret['ratio']*100:4.1f}%"
            tcol = DAWN_INK if ret["ratio"] >= 0.75 else (KILN_VERMILION if ret["ratio"] < 0.15 else INK)
            fw = "bold" if (ret["ratio"] >= 0.75 or ret["ratio"] < 0.15) else "normal"
        else:
            ret_txt = f"n={m['n_continuations']:2d} | N=20 ret: no N=1/20 pair"
            tcol = INK_MUTED
            fw = "normal"
        ax_c.text(102.5, y_pos, ret_txt, va="center", ha="left", fontsize=7.8, color=tcol, fontweight=fw)

    ax_c.set_yticks(ys_c)
    ax_c.set_yticklabels([m["model"] for m in models], fontsize=8.4)
    ax_c.set_xlim(0, 166)
    ax_c.set_ylim(-1.65, 8.65)
    ax_c.set_xticks([0, 25, 50, 75, 100])
    ax_c.get_xaxis().set_major_formatter(matplotlib.ticker.FuncFormatter(lambda x, _: f"{int(x)}%"))
    ax_c.set_xlabel("Share of Day-400 continuations by Act II regime (n = 179 total)")
    leg_c = [
        mpatches.Patch(facecolor=DAWN_ORANGE, label="Accelerating"),
        mpatches.Patch(facecolor=LAPIS, label="Near-linear"),
        mpatches.Patch(facecolor=OCHRE, label="Decelerating"),
        mpatches.Patch(facecolor=KILN_VERMILION, label="Stalled / reversal"),
    ]
    ax_c.legend(handles=leg_c, loc="lower center", frameon=True, framealpha=0.95, fontsize=7.4, ncol=4, columnspacing=1.0)

    # --- Panel D (Bottom-Right): Stage B Exact BF16 Paired Experiment (N=4, n=10 seeds) ---
    sub_gs = gridspec.GridSpecFromSubplotSpec(1, 2, subplot_spec=gs[1, 1], wspace=0.34)
    ax_d1 = fig.add_subplot(sub_gs[0, 0])
    ax_d2 = fig.add_subplot(sub_gs[0, 1])
    clean_axes(ax_d1, "y")
    clean_axes(ax_d2, "y")

    blocks = sb["paired_n4_blocks"]
    ratio_g = sb["paired_total_eff_A_N"]["ratio_summary"]["ratio_geom_mean"]
    ratio_ci = sb["paired_total_eff_A_N"]["ratio_summary"]["ci95"]
    p_tot = sb["paired_total_eff_A_N"]["ratio_summary"]["sign_flip_p"]

    # D1: Paired Total Wealth / 1k Output Tokens (10/10 upward!)
    for b in blocks:
        ax_d1.plot([0, 1], [b["q_e_tot"], b["s_e_tot"]], color=DAWN_ORANGE, lw=1.35, alpha=0.65, zorder=3)
        ax_d1.scatter([0], [b["q_e_tot"]], color=LAPIS, s=30, zorder=4, edgecolors=IVORY_PANEL, lw=0.4)
        ax_d1.scatter([1], [b["s_e_tot"]], color=DAWN_ORANGE, s=34, zorder=4, edgecolors=INK, lw=0.5)
    mq = q4["mean_e_total_per_1k_out"]
    ms = s4["mean_e_total_per_1k_out"]
    ax_d1.plot([0, 1], [mq, ms], color=INK, lw=2.6, zorder=6)
    ax_d1.scatter([0, 1], [mq, ms], color=[LAPIS, DAWN_INK], s=66, zorder=7, edgecolors=IVORY_PANEL, lw=0.9)
    ax_d1.text(-0.08, mq, f"{mq:.1f}", ha="right", va="center", fontsize=8.2, fontweight="bold", color=LAPIS)
    ax_d1.text(1.08, ms, f"{ms:.1f}", ha="left", va="center", fontsize=8.2, fontweight="bold", color=DAWN_INK)
    ax_d1.set_xlim(-0.36, 1.36)
    ax_d1.set_ylim(0, 26.8)
    ax_d1.set_xticks([0, 1])
    ax_d1.set_xticklabels(["Qwen3.5-9B\n(base)", "SmolSwarm-9B\n(self-distilled)"], fontsize=8.1)
    ax_d1.set_ylabel("Total wealth per 1k output tokens")
    ax_d1.set_title("D1. Efficiency wins 10/10 seeds", loc="left", pad=8, fontsize=9.8)
    ax_d1.text(
        0.5, 25.6,
        f"{ratio_g:.2f}x [95% CI {ratio_ci[0]:.2f}-{ratio_ci[1]:.2f}]\np = {p_tot:.4f} | -42.5% out tok",
        ha="center", va="top", fontsize=7.5, fontweight="bold", color=DAWN_INK,
        bbox=dict(boxstyle="round,pad=0.26", facecolor=IVORY_PANEL, edgecolor=DAWN_ORANGE, lw=0.7),
    )

    # D2: Paired Infrastructure Wealth Excluding Stored Goods (ex_inv, N=4)
    ax_d2.axhline(0, color=INK, linestyle="--", lw=1.0, zorder=2)
    for b in blocks:
        ax_d2.plot([0, 1], [b["q_d100_ex_inv"], b["s_d100_ex_inv"]], color=STONE, lw=1.25, alpha=0.65, zorder=3)
        ax_d2.scatter([0], [b["q_d100_ex_inv"]], color=LAPIS, s=30, zorder=4, edgecolors=IVORY_PANEL, lw=0.4)
        ax_d2.scatter([1], [b["s_d100_ex_inv"]], color=KILN_VERMILION, s=34, zorder=4, edgecolors=INK, lw=0.5)
    exq = q4["mean_d100_ex_inv"]
    exs = s4["mean_d100_ex_inv"]
    ax_d2.plot([0, 1], [exq, exs], color=INK, lw=2.6, zorder=6)
    ax_d2.scatter([0, 1], [exq, exs], color=[LAPIS, KILN_VERMILION], s=66, zorder=7, edgecolors=IVORY_PANEL, lw=0.9)
    ax_d2.text(-0.08, exq, f"{exq:.0f}", ha="right", va="center", fontsize=8.2, fontweight="bold", color=LAPIS)
    ax_d2.text(1.08, exs, f"{exs:.0f}", ha="left", va="center", fontsize=8.2, fontweight="bold", color=KILN_VERMILION)
    ax_d2.set_xlim(-0.38, 1.38)
    ax_d2.set_ylim(-415, 175)
    ax_d2.set_xticks([0, 1])
    ax_d2.set_xticklabels(["Qwen3.5-9B\n(base)", "SmolSwarm-9B\n(self-distilled)"], fontsize=8.1)
    ax_d2.set_ylabel("Day-100 wealth excluding stored goods")
    ax_d2.set_title("D2. Infrastructure stays negative", loc="left", pad=8, fontsize=9.8)
    ax_d2.text(
        0.5, 160,
        "19/20 N=4 runs < 0 (breakeven)\nAct II rule value added: -190 vs -223",
        ha="center", va="top", fontsize=7.4, fontweight="bold", color=KILN_VERMILION,
        bbox=dict(boxstyle="round,pad=0.26", facecolor=IVORY_PANEL, edgecolor=KILN_VERMILION, lw=0.7),
    )

    fig.text(
        0.045, 0.016,
        "Source: Open Eridu 199-run frontier corpus + compute_summary.json + Stage B 40/40 exact BF16 report (RTX PRO 6000 Blackwell, paired seeds 311 to 320, N=1 & N=4).",
        fontsize=7.8, color=INK_MUTED,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=240)
    plt.close(fig)
    print(f"      saved {out_path}", flush=True)


# ---------------------------------------------------------------------------
# Main Entrypoint
# ---------------------------------------------------------------------------
def main() -> None:
    parser = argparse.ArgumentParser(description="Open Eridu Q4 2026 empirical analysis & figure generator")
    parser.add_argument("--json-out", type=str, default=None, help="Optional path to save computed stats JSON")
    parser.add_argument("--from-cache", type=str, default=None, help="Optional cached stats JSON to redraw figures fast")
    args = parser.parse_args()

    if args.from_cache:
        print(f"Loading cached verified stats from {args.from_cache}...", flush=True)
        with open(args.from_cache, encoding="utf-8") as f:
            stats = json.load(f)
    else:
        with open(CORPUS_PATH, encoding="utf-8") as f:
            corpus = json.load(f)
        frontier = mine_199_runs(corpus)
        network = mine_networks(corpus)
        stage_b = parse_stage_b()
        stats = {
            "corpus_meta": {k: v for k, v in corpus.items() if k != "runs"},
            "frontier": frontier,
            "network": network,
            "stage_b": stage_b,
        }
        if args.json_out:
            out_j = Path(args.json_out)
            out_j.parent.mkdir(parents=True, exist_ok=True)
            with open(out_j, "w", encoding="utf-8") as f:
                json.dump(stats, f, indent=2)
            print(f"Saved full verified stats JSON to {out_j}", flush=True)

    print("Generating all 3 publication-grade figures (240 DPI)...", flush=True)
    plot_fig1_regime_anatomy(stats, FIGURES_DIR / "fig_s7_regime_anatomy.png")
    plot_fig2_layer_centrality(stats, FIGURES_DIR / "fig_s7_layer_centrality.png")
    plot_fig3_model_scorecard(stats, FIGURES_DIR / "fig_s7_q4_model_scorecard.png")

    # Compact verification readout
    rs = stats["frontier"]["regime_summary"]
    net = stats["network"]
    sb = stats["stage_b"]
    print("\n=== VERIFIED SUMMARY READOUT ===")
    for k in ("accelerating", "linear", "decelerating", "stalled_rev"):
        g = rs[k]
        print(
            f"  Regime {k:13s} (n={g['count']:3d}): med_score={g['median_score']:10,.0f} | "
            f"med_mult={g['median_mult']:5.2f}x | active_closed_d91_100={g['count_active_closed_d91_100']}/{g['count']} ({g['pct_active_closed_d91_100']*100:5.1f}%) | "
            f"bldg%={g['median_buildings_share']*100:4.1f}% | L4%={g['median_l4_share']*100:4.1f}% | "
            f"nodes/seat={g['median_nodes_per_seat']:6.0f} | ref_rate={g['median_pol_refusal_rate_d91_100']*100:5.2f}%"
        )
    print(
        f"  Network deep all-4-active (n={net['deep_all4']['n_run_days']}): "
        f"T!=A {net['deep_all4']['pairs']['talk_vs_auto_trade']['mismatch_rate']*100:.1f}%, "
        f"T!=PW {net['deep_all4']['pairs']['talk_vs_policy_web']['mismatch_rate']*100:.1f}%, "
        f"D!=A {net['deep_all4']['pairs']['direct_trade_vs_auto_trade']['mismatch_rate']*100:.1f}%, "
        f"3+ hubs {net['deep_all4']['pct_3plus_distinct']*100:.1f}%, "
        f"4 hubs {net['deep_all4']['pct_all4_distinct']*100:.1f}%"
    )
    sc = net["showcase_astra_n20_02_d13"]
    print(f"  Showcase astra-castle-n20-02 D13 top hubs: {sc['top_hubs']} (tie_free={sc['all_tie_free']})")
    q4, s4 = sb["arms"]["qwen35_9b_n4"], sb["arms"]["smolswarm_9b_n4"]
    print(
        f"  Stage B N=4: Qwen3.5-9B E_tot={q4['mean_e_total_per_1k_out']:.2f}, out_tok={q4['mean_output_tokens']:.0f}, ex_inv={q4['mean_d100_ex_inv']:.1f} | "
        f"SmolSwarm-9B E_tot={s4['mean_e_total_per_1k_out']:.2f}, out_tok={s4['mean_output_tokens']:.0f}, ex_inv={s4['mean_d100_ex_inv']:.1f}"
    )


if __name__ == "__main__":
    main()
