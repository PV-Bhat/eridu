"""Census Step 3: Denominator-split & estimator sensitivity (C3 audit) + mechanical constraint controls audit.

Outputs:
  - denominator_sensitivity.csv
  - split_solo_bank_c3.json
  - mechanical_controls.csv
  - within_model_growth_reg.json

Strictly read-only on eridu/ and runs/.
"""
from __future__ import annotations

import csv
import json
import math
import pickle
import random
import sqlite3
import statistics as st
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
RELEASE_DIR = REPO_ROOT / "research-runs" / "eridu-scientific-release"
OUT_DIR = RELEASE_DIR / "census"
RUNS_DIR = REPO_ROOT / "runs"


def geom_mean(xs: list[float]) -> float:
    pos = [x for x in xs if x > 0]
    if not pos:
        return float("nan")
    return math.exp(sum(math.log(x) for x in pos) / len(pos))


def world_matched_est(
    team_by_seed: dict[str, list[float]],
    solo_by_seed: dict[str, list[float]],
    n: int,
    fn,
) -> float:
    ws = sorted(s for s in team_by_seed if s in solo_by_seed and team_by_seed[s] and solo_by_seed[s])
    if not ws:
        return float("nan")
    num = sum(st.mean(team_by_seed[s]) for s in ws)
    den = n * sum(fn(solo_by_seed[s]) for s in ws)
    return num / den if den > 0 else float("nan")


def main() -> None:
    cache = pickle.loads((OUT_DIR / "extracted_panel.pkl").read_bytes())
    runs = cache["runs"]
    bot_series = cache["bot_series"]

    # Build groups
    groups = defaultdict(list)
    for r in runs:
        groups[(r["model_family"], r["framing"], r["n_agents"])].append(r)

    # 1. Denominator sensitivity table at Day 100
    ds_rows = []
    for (mf, fr) in sorted({(k[0], k[1]) for k in groups}):
        if (mf, fr, 1) not in groups:
            continue
        solos = groups[(mf, fr, 1)]
        s_seeds = sorted({r["seed"] for r in solos})
        for n in (2, 3, 5, 10, 20):
            if (mf, fr, n) not in groups:
                continue
            teams = groups[(mf, fr, n)]
            t_seeds = sorted({r["seed"] for r in teams})
            ws = sorted(set(s_seeds) & set(t_seeds))
            if not ws:
                continue
            t_map = {s: [float(r["daily_scores"][100]) for r in teams if r["seed"] == s and 100 in r["daily_scores"]] for s in ws}
            s_map = {s: [float(r["daily_scores"][100]) for r in solos if r["seed"] == s and 100 in r["daily_scores"]] for s in ws}

            r_arith = world_matched_est(t_map, s_map, n, st.mean)
            r_med = world_matched_est(t_map, s_map, n, st.median)
            r_geo = world_matched_est(t_map, s_map, n, geom_mean)

            # Leave-one-solo-out min/max (only when each seed retains >=1 solo)
            loso_vals = []
            for drop_s in ws:
                if len(s_map[drop_s]) < 2:
                    continue
                for idx in range(len(s_map[drop_s])):
                    s_loo = dict(s_map)
                    s_loo[drop_s] = s_map[drop_s][:idx] + s_map[drop_s][idx + 1:]
                    val = world_matched_est(t_map, s_loo, n, st.mean)
                    if math.isfinite(val):
                        loso_vals.append(val)

            mean_solo = sum(st.mean(s_map[s]) for s in ws) / len(ws)
            mean_team = sum(st.mean(t_map[s]) for s in ws) / len(ws)
            ds_rows.append({
                "model_family": mf,
                "framing": fr,
                "seed_cohort": "s1_only" if ws == ["1"] else "matched_" + "_".join(ws),
                "n_agents": n,
                "n_solo_runs": sum(len(s_map[s]) for s in ws),
                "n_team_runs": sum(len(t_map[s]) for s in ws),
                "mean_solo_d100": round(mean_solo, 1),
                "mean_team_d100": round(mean_team, 1),
                "s_arith": round(r_arith, 4),
                "s_median": round(r_med, 4),
                "s_geom": round(r_geo, 4),
                "loso_min": round(min(loso_vals), 4) if loso_vals else "",
                "loso_max": round(max(loso_vals), 4) if loso_vals else "",
            })

    ds_csv = OUT_DIR / "denominator_sensitivity.csv"
    with open(ds_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(ds_rows[0].keys()))
        w.writeheader()
        w.writerows(ds_rows)
    print(f"Wrote {len(ds_rows)} rows to {ds_csv}")

    # Specific audits: Helium std vs contrib, Hydrogen contrib vs standard solos
    print("\n=== SPECIFIC DENOMINATOR AUDITS (Day 100) ===")
    for row in ds_rows:
        if row["model_family"] == "Gemini Helium" and row["n_agents"] in (5, 10, 20):
            print(f"Helium {row['framing']:8s} N={row['n_agents']:2d} | solo={row['mean_solo_d100']:>9.1f} team={row['mean_team_d100']:>10.1f} | arith={row['s_arith']:.3f} med={row['s_median']:.3f} geo={row['s_geom']:.3f} LOSO=[{row['loso_min']},{row['loso_max']}]")

    # Hydrogen contrib vs standard solos cross-check
    h_con_solos = {s: [float(r["daily_scores"][100]) for r in groups[("Gemini 4 Hydrogen", "contrib", 1)] if r["seed"] == s] for s in ("1", "2")}
    h_std_solos = {s: [float(r["daily_scores"][100]) for r in groups[("Gemini 4 Hydrogen", "standard", 1)] if r["seed"] == s] for s in ("1", "2")}
    print("\nHydrogen contrib vs own solos vs standard(castle) solos:")
    for n in (5, 10, 20):
        h_con_team = {s: [float(r["daily_scores"][100]) for r in groups[("Gemini 4 Hydrogen", "contrib", n)] if r["seed"] == s] for s in ("1", "2")}
        s_own = world_matched_est(h_con_team, h_con_solos, n, st.mean)
        s_cas = world_matched_est(h_con_team, h_std_solos, n, st.mean)
        print(f"  N={n:2d}: own_contrib_solo={s_own:.3f} -> castle_solo={s_cas:.3f}")

    # 2. Disjoint split-solo-bank cross-model correlation test (C3)
    # Include all (model, framing) with >=2 solo replicates per matched seed (N=10 Day 100)
    eligible = []
    for (mf, fr) in sorted({(k[0], k[1]) for k in groups}):
        if (mf, fr, 1) not in groups or (mf, fr, 10) not in groups:
            continue
        solos = groups[(mf, fr, 1)]
        teams = groups[(mf, fr, 10)]
        ws = sorted({r["seed"] for r in solos} & {r["seed"] for r in teams})
        if not ws:
            continue
        s_map = {s: [float(r["daily_scores"][100]) for r in solos if r["seed"] == s] for s in ws}
        t_map = {s: [float(r["daily_scores"][100]) for r in teams if r["seed"] == s] for s in ws}
        if all(len(s_map[s]) >= 2 for s in ws):
            eligible.append((f"{mf} ({fr})", ws, s_map, t_map))

    # Deterministic repeated random splits (2000 splits, AB and BA averaged)
    rng = random.Random(20261225)
    n_splits = 2000
    rs_raw = []
    rs_split_ab = []
    rs_split_ba = []
    rs_split_avg = []

    def pearson(xs: list[float], ys: list[float]) -> float:
        x = np.array(xs)
        y = np.array(ys)
        xm = x - x.mean()
        ym = y - y.mean()
        d = float(np.sqrt((xm ** 2).sum() * (ym ** 2).sum()))
        return float((xm * ym).sum() / d) if d > 0 else float("nan")

    # Full-sample raw correlation (log solo vs log S(10))
    raw_x = [math.log(sum(st.mean(s_map[s]) for s in ws) / len(ws)) for _, ws, s_map, _ in eligible]
    raw_y = [math.log(world_matched_est(t_map, s_map, 10, st.mean)) for _, ws, s_map, t_map in eligible]
    r_raw_full = pearson(raw_x, raw_y)

    for _ in range(n_splits):
        xA, yB, xB, yA = [], [], [], []
        for _, ws, s_map, t_map in eligible:
            bankA = {}
            bankB = {}
            for s in ws:
                vals = list(s_map[s])
                rng.shuffle(vals)
                mid = len(vals) // 2
                bankA[s] = vals[:mid]
                bankB[s] = vals[mid:]
            xA.append(math.log(sum(st.mean(bankA[s]) for s in ws) / len(ws)))
            yB.append(math.log(world_matched_est(t_map, bankB, 10, st.mean)))
            xB.append(math.log(sum(st.mean(bankB[s]) for s in ws) / len(ws)))
            yA.append(math.log(world_matched_est(t_map, bankA, 10, st.mean)))
        rab = pearson(xA, yB)
        rba = pearson(xB, yA)
        rs_split_ab.append(rab)
        rs_split_ba.append(rba)
        rs_split_avg.append(0.5 * (rab + rba))

    c3_res = {
        "n_model_framings": len(eligible),
        "models_included": [e[0] for e in eligible],
        "n_splits": n_splits,
        "pearson_r_raw_log_solo_vs_log_s10": round(r_raw_full, 4),
        "pearson_r_split_bank_mean": round(st.mean(rs_split_avg), 4),
        "pearson_r_split_bank_ci95": [
            round(sorted(rs_split_avg)[int(0.025 * n_splits)], 4),
            round(sorted(rs_split_avg)[int(0.975 * n_splits)], 4),
        ],
        "interpretation": "Compares unsplit correlation (which shares solo bank in x and y denominator) vs disjoint split-solo-bank correlation (eliminates mechanical denominator coupling)."
    }
    (OUT_DIR / "split_solo_bank_c3.json").write_text(json.dumps(c3_res, indent=2), encoding="utf-8")
    print(f"\n=== C3 DISJOINT SPLIT-SOLO-BANK TEST (n={len(eligible)} model-framings, N=10 D100) ===")
    print(f"Models: {c3_res['models_included']}")
    print(f"Raw r(log solo, log S10) = {c3_res['pearson_r_raw_log_solo_vs_log_s10']}")
    print(f"Split-bank r             = {c3_res['pearson_r_split_bank_mean']} {c3_res['pearson_r_split_bank_ci95']}")

    # 3. Mechanical controls audit (AST budget hits & max AST node utilization across complete runs)
    # Audit all 31 new Helium (26) + Opus 5.6 (5) runs + sample of v11.2 runs via head.state (very fast!)
    import ast
    def count_policy_ast_nodes(state_dict: dict[str, Any]) -> tuple[int, int]:
        """Return (n_policies, max_ast_nodes_single_policy) from state['seat'] policies."""
        n_pol = 0
        max_nodes = 0
        seat_map = state_dict.get("seat") or {}
        for _seat, sd in seat_map.items():
            pols = (sd or {}).get("policies") or []
            for p in pols:
                n_pol += 1
                code = p.get("expr") or p.get("code") or p.get("when") or ""
                if isinstance(code, str) and code.strip():
                    try:
                        cnt = sum(1 for _ in ast.walk(ast.parse(code, mode="eval")))
                    except Exception:
                        try:
                            cnt = sum(1 for _ in ast.walk(ast.parse(code)))
                        except Exception:
                            cnt = 0
                    if cnt > max_nodes:
                        max_nodes = cnt
        return n_pol, max_nodes

    mech_rows = []
    # Check eridu/rules.py policy node budget constant
    import sys
    sys.dont_write_bytecode = True
    if str(REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(REPO_ROOT))
    from eridu import rules as R
    ast_limit = getattr(R, "POLICY_AST_NODES", getattr(R, "MAX_POLICY_NODES", 250))

    # Inspect all Helium (26) + Opus 5.6 (5) + Astra 6.3 (2) + check budget_hit in events via temp feat
    TEMP_FEAT = Path(r"C:\Users\astro\AppData\Local\Temp\er\feat")
    target_runs = [r for r in runs if r["model_family"] in ("Gemini Helium", "Claude Opus 5.6", "GPT-6.3 Astra") or not r["in_v11_2"]]
    # Also scan budget_hit from TEMP_FEAT across ALL runs that have it
    all_bud_hits = {}
    for r in runs:
        fp = TEMP_FEAT / f"{r['run_id']}.json"
        if fp.exists():
            j = json.loads(fp.read_text(encoding="utf-8"))
            bh = 0
            for drow in j.get("days", []):
                for k, v in (drow.get("ref") or {}).items():
                    if "budget" in k.lower():
                        bh += int(v)
            all_bud_hits[r["run_id"]] = bh

    print(f"\nScanning head.state AST node counts for {len(target_runs)} new/priority runs...")
    for r in target_runs:
        db = RUNS_DIR / r["run_id"] / "run.sqlite"
        n_pol = max_nodes = 0
        if db.exists():
            con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
            row = con.execute("SELECT state FROM head WHERE id=1").fetchone()
            con.close()
            if row and row[0]:
                st_dict = json.loads(row[0])
                n_pol, max_nodes = count_policy_ast_nodes(st_dict)
        bh = all_bud_hits.get(r["run_id"], "")
        mech_rows.append({
            "run_id": r["run_id"],
            "model_family": r["model_family"],
            "framing": r["framing"],
            "n_agents": r["n_agents"],
            "seed": r["seed"],
            "n_policies_end": n_pol,
            "max_ast_nodes_end": max_nodes,
            "ast_limit_ref": ast_limit,
            "budget_hit_events": bh,
            "in_v11_2": r["in_v11_2"],
        })

    # Add summary rows for StewardCastle ceil(N/3) scaling
    print("\n=== STEWARDCASTLE BOT PARITY (Day 100, seeds 1 & 2) ===")
    for n in (2, 3, 5, 10, 20):
        s_bot = (bot_series[(n, "1")][100] + bot_series[(n, "2")][100]) / (n * (bot_series[(1, "1")][100] + bot_series[(1, "2")][100]))
        print(f"  StewardCastle N={n:2d}: S(N, 100) = {s_bot:.4f} (ceil(N/3) = {math.ceil(n/3)})")

    # Within-model regression: Day 60->100 growth on log1p(GH@60/agent), log(V60/agent), log(N)
    gr_runs = list(csv.DictReader(open(OUT_DIR / "growth_retention_runs.csv", encoding="utf-8")))
    reg_rows = []
    scores_by_id = {r["run_id"]: r["daily_scores"] for r in runs}
    for gr in gr_runs:
        sc = scores_by_id.get(gr["run_id"], {})
        n = int(gr["n_agents"])
        v60 = sc.get(60, 0.0)
        v100 = sc.get(100, 0.0)
        if v60 > 0 and v100 > 0:
            g60_100 = math.log(v100 / v60) / 40.0
            gh60_ag = float(gr["gh_by_d60_per_agent"])
            reg_rows.append((f"{gr['model_family']}|{gr['framing']}", n, math.log1p(gh60_ag), math.log(v60 / n), g60_100))

    ms = sorted({x[0] for x in reg_rows})
    X = np.array([[float(x[0] == m) for m in ms] + [x[2], x[3], math.log(x[1])] for x in reg_rows])
    y = np.array([x[4] for x in reg_rows])
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    e = y - X @ b
    V = np.linalg.pinv(X.T @ X) * float((e ** 2).sum()) / float(len(y) - X.shape[1])
    reg_out = {"n_runs": len(reg_rows), "n_model_framings": len(ms), "predictors": {}}
    print(f"\n=== WITHIN-MODEL REGRESSION: g(60->100) ~ model_FE + predictors (n={len(reg_rows)}) ===")
    for i, name in enumerate(("log1p_gh60_per_agent", "log_v60_per_agent", "log_n")):
        k = len(ms) + i
        se = float(math.sqrt(V[k, k]))
        tstat = float(b[k] / se) if se > 0 else float("nan")
        reg_out["predictors"][name] = {"beta": round(float(b[k]), 6), "se": round(se, 6), "t": round(tstat, 2)}
        print(f"  {name:24s}: beta = {b[k]:+.5f}, SE = {se:.5f}, t = {tstat:+.2f}")

    (OUT_DIR / "within_model_growth_reg.json").write_text(json.dumps(reg_out, indent=2), encoding="utf-8")

    # Summary of budget hits across cached runs
    total_bh_runs = sum(1 for v in all_bud_hits.values() if v > 0)
    total_bh_events = sum(all_bud_hits.values())
    print(f"\n=== AST BUDGET HITS (cached event scan across n={len(all_bud_hits)} runs) ===")
    print(f"Runs with >0 budget_hit events: {total_bh_runs}/{len(all_bud_hits)} (total events={total_bh_events})")
    if mech_rows:
        m_csv = OUT_DIR / "mechanical_controls.csv"
        with open(m_csv, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(mech_rows[0].keys()))
            w.writeheader()
            w.writerows(mech_rows)
        print(f"Wrote {len(mech_rows)} rows to {m_csv}")
        max_n_new = max((x["max_ast_nodes_end"] for x in mech_rows if x["model_family"] in ("Gemini Helium", "Claude Opus 5.6")), default=0)
        print(f"Max end-of-run AST nodes across Helium+Opus5.6: {max_n_new}")


if __name__ == "__main__":
    main()
