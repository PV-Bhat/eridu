"""Census Step 2: Scale-invariant growth-rate retention (r_team / r_solo, Days 50-100 & [t_GH1+10, 95])
and Guild-Hall ignition lag decomposition (Delta t_GH1).

Outputs:
  - growth_retention.csv (model-level pooled N in {3,5,10} + per-N + LOSO + clustered bootstrap CIs)
  - growth_retention_runs.csv (run-level rates for plotting raw dots)
  - phase_lag_decomposition.csv (t_GH1, Delta t_GH1, Astra 6.2 vs Opus 5.6 decomposition)

Strictly read-only on eridu/ and runs/.
"""
from __future__ import annotations

import csv
import json
import math
import pickle
import random
import statistics as st
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
RELEASE_DIR = REPO_ROOT / "research-runs" / "eridu-scientific-release"
OUT_DIR = RELEASE_DIR / "census"
RUNS_DIR = REPO_ROOT / "runs"
TEMP_FEAT = Path(r"C:\Users\astro\AppData\Local\Temp\er\feat")


def find_t_gh1(run_id: str) -> tuple[int | None, float]:
    """Return (first_day_guild_hall_built, total_guild_halls_by_d60)."""
    feat_p = TEMP_FEAT / f"{run_id}.json"
    if feat_p.exists():
        j = json.loads(feat_p.read_text(encoding="utf-8"))
        first_d = None
        gh60 = 0
        for row in j.get("days", []):
            d = int(row["d"])
            gh_d = sum(v for k, v in row.get("b", {}).items() if k.endswith("guild hall"))
            if gh_d > 0 and first_d is None:
                first_d = d
            if d <= 60:
                gh60 += gh_d
        return first_d, float(gh60)

    # Fallback: scan observer/events day-*.jsonl
    for branch in ("export", "live"):
        ev_dir = RUNS_DIR / run_id / branch / "observer" / "events"
        if ev_dir.is_dir():
            first_d = None
            gh60 = 0
            for fn in sorted(ev_dir.iterdir()):
                if not fn.name.startswith("day-"):
                    continue
                d = int(fn.name[4:7])
                with open(fn, "rb") as f:
                    for line in f:
                        if b'"building_placed"' not in line or b"guild hall" not in line:
                            continue
                        ev = json.loads(line)
                        if ev.get("type") == "building_placed" and str((ev.get("data") or {}).get("building_type", "")).endswith("guild hall"):
                            if first_d is None:
                                first_d = d
                            if d <= 60:
                                gh60 += 1
            return first_d, float(gh60)
    return None, 0.0


def ols_log_slope(scores: dict[int, float], n_agents: int, d_start: int, d_end: int) -> float | None:
    xs = []
    ys = []
    for d in range(d_start, d_end + 1):
        v = scores.get(d, 0.0)
        if v > 0:
            xs.append(float(d))
            ys.append(math.log(v / float(n_agents)))
    if len(xs) < max(5, int(0.5 * (d_end - d_start + 1))):
        return None
    x_arr = np.array(xs)
    y_arr = np.array(ys)
    xm = x_arr.mean()
    ym = y_arr.mean()
    denom = float(((x_arr - xm) ** 2).sum())
    if denom <= 0:
        return None
    return float(((x_arr - xm) * (y_arr - ym)).sum() / denom)


def endpoint_log_rate(scores: dict[int, float], d_start: int, d_end: int) -> float | None:
    v0 = scores.get(d_start, 0.0)
    v1 = scores.get(d_end, 0.0)
    if v0 > 0 and v1 > 0 and d_end > d_start:
        return math.log(v1 / v0) / float(d_end - d_start)
    return None


def clustered_bootstrap_ratio(
    team_by_seed: dict[str, list[float]],
    solo_by_seed: dict[str, list[float]],
    rng: random.Random,
    n_boot: int = 5000,
) -> tuple[float, float, float]:
    """Bootstrap runs within seed (equal weight per matched seed if >1 seed, else pooled)."""
    t_vals_all = [x for xs in team_by_seed.values() for x in xs]
    s_vals_all = [x for xs in solo_by_seed.values() for x in xs]
    if not t_vals_all or not s_vals_all:
        return float("nan"), float("nan"), float("nan")
    s_mean = st.mean(s_vals_all)
    if s_mean <= 0:
        return float("nan"), float("nan"), float("nan")
    point = st.mean(t_vals_all) / s_mean

    t_seeds = sorted(s for s in team_by_seed if team_by_seed[s])
    s_seeds = sorted(s for s in solo_by_seed if solo_by_seed[s])
    if len(t_vals_all) < 2 and len(s_vals_all) < 2:
        return point, float("nan"), float("nan")

    boots = []
    for _ in range(n_boot):
        tb = []
        for s in t_seeds:
            tb.extend(rng.choices(team_by_seed[s], k=len(team_by_seed[s])))
        sb = []
        for s in s_seeds:
            sb.extend(rng.choices(solo_by_seed[s], k=len(solo_by_seed[s])))
        sm = st.mean(sb)
        if sm > 0:
            boots.append(st.mean(tb) / sm)
    if not boots:
        return point, float("nan"), float("nan")
    boots.sort()
    return point, boots[int(0.025 * len(boots))], boots[min(len(boots) - 1, int(0.975 * len(boots)))]


def main() -> None:
    cache = pickle.loads((OUT_DIR / "extracted_panel.pkl").read_bytes())
    runs = cache["runs"]
    print(f"Loaded {len(runs)} runs from cache. Extracting t_GH1...", flush=True)

    run_rows = []
    for r in runs:
        t_gh1, gh60 = find_t_gh1(r["run_id"])
        sc = r["daily_scores"]
        n = r["n_agents"]
        r_ols_50_100 = ols_log_slope(sc, n, 50, 100)
        r_end_50_100 = endpoint_log_rate(sc, 50, 100)
        # Sensitivity window [t_GH1 + 10, 95]
        r_post_gh = None
        if t_gh1 is not None and t_gh1 + 10 <= 85:
            r_post_gh = ols_log_slope(sc, n, t_gh1 + 10, 95)

        run_rows.append({
            "run_id": r["run_id"],
            "model_family": r["model_family"],
            "framing": r["framing"],
            "n_agents": n,
            "seed": r["seed"],
            "d100_score": r["d100_score"],
            "d100_per_agent": round((r["d100_score"] or 0) / n, 2),
            "r_ols_50_100": round(r_ols_50_100, 6) if r_ols_50_100 is not None else "",
            "r_end_50_100": round(r_end_50_100, 6) if r_end_50_100 is not None else "",
            "r_post_gh_ols": round(r_post_gh, 6) if r_post_gh is not None else "",
            "t_gh1": t_gh1 if t_gh1 is not None else "",
            "gh_by_d60_per_agent": round(gh60 / n, 3),
        })

    runs_csv = OUT_DIR / "growth_retention_runs.csv"
    with open(runs_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(run_rows[0].keys()))
        w.writeheader()
        w.writerows(run_rows)
    print(f"Wrote {len(run_rows)} rows to {runs_csv}")

    # Group by (model_family, framing)
    by_mf = defaultdict(list)
    for rr in run_rows:
        by_mf[(rr["model_family"], rr["framing"])].append(rr)

    rng = random.Random(20261224)
    gr_rows = []
    lag_rows = []

    print("\n=== GROWTH-RATE RETENTION (N in {3,5,10} pooled, Days 50-100) ===")
    print(f"{'Model':18s} {'Fr':8s} {'r_solo':>7s} {'rho_end':>7s} {'[95% CI]':>13s} {'rho_ols':>7s} {'[95% CI]':>13s} {'rho_gh':>6s} {'ns/nt':>6s} {'LOSO':>13s}")
    for (mf, fr) in sorted(by_mf):
        rs = by_mf[(mf, fr)]
        solos = [x for x in rs if x["n_agents"] == 1 and x["r_end_50_100"] != ""]
        teams_p = [x for x in rs if x["n_agents"] in (3, 5, 10) and x["r_end_50_100"] != ""]
        if not solos or not teams_p:
            continue

        s_end = defaultdict(list)
        t_end = defaultdict(list)
        s_ols = defaultdict(list)
        t_ols = defaultdict(list)
        s_gh = defaultdict(list)
        t_gh = defaultdict(list)

        for x in solos:
            s_end[x["seed"]].append(float(x["r_end_50_100"]))
            if x["r_ols_50_100"] != "":
                s_ols[x["seed"]].append(float(x["r_ols_50_100"]))
            if x["r_post_gh_ols"] != "":
                s_gh[x["seed"]].append(float(x["r_post_gh_ols"]))
        for x in teams_p:
            t_end[x["seed"]].append(float(x["r_end_50_100"]))
            if x["r_ols_50_100"] != "":
                t_ols[x["seed"]].append(float(x["r_ols_50_100"]))
            if x["r_post_gh_ols"] != "":
                t_gh[x["seed"]].append(float(x["r_post_gh_ols"]))

        rho_end, lo_end, hi_end = clustered_bootstrap_ratio(t_end, s_end, rng)
        rho_ols, lo_ols, hi_ols = clustered_bootstrap_ratio(t_ols, s_ols, rng)
        rho_gh, lo_gh, hi_gh = clustered_bootstrap_ratio(t_gh, s_gh, rng)

        # Leave-one-seed-out on endpoint rate
        all_seeds = sorted(set(s_end.keys()) | set(t_end.keys()))
        loso_vals = []
        if len(all_seeds) >= 2:
            for drop_s in all_seeds:
                t_drop = [float(x["r_end_50_100"]) for x in teams_p if x["seed"] != drop_s]
                s_drop = [float(x["r_end_50_100"]) for x in solos if x["seed"] != drop_s]
                if t_drop and s_drop and st.mean(s_drop) > 0:
                    loso_vals.append(st.mean(t_drop) / st.mean(s_drop))
        loso_lo = min(loso_vals) if loso_vals else float("nan")
        loso_hi = max(loso_vals) if loso_vals else float("nan")

        mean_solo_d100 = st.mean([float(x["d100_score"]) for x in solos if x["d100_score"] is not None])
        mean_r_solo_end = st.mean([float(x["r_end_50_100"]) for x in solos])
        mean_r_team_end = st.mean([float(x["r_end_50_100"]) for x in teams_p])

        seed_cohort = "s1_only" if sorted({x["seed"] for x in solos}) == ["1"] else "multi_seed"
        gr_rows.append({
            "model_family": mf,
            "framing": fr,
            "seed_cohort": seed_cohort,
            "pool": "N_3_5_10",
            "n_solo_runs": len(solos),
            "n_team_runs": len(teams_p),
            "mean_solo_d100": round(mean_solo_d100, 1),
            "r_solo_end_50_100": round(mean_r_solo_end, 5),
            "r_team_end_50_100": round(mean_r_team_end, 5),
            "rho_end_50_100": round(rho_end, 4),
            "rho_end_ci_lo": round(lo_end, 4) if math.isfinite(lo_end) else "",
            "rho_end_ci_hi": round(hi_end, 4) if math.isfinite(hi_end) else "",
            "rho_ols_50_100": round(rho_ols, 4) if math.isfinite(rho_ols) else "",
            "rho_ols_ci_lo": round(lo_ols, 4) if math.isfinite(lo_ols) else "",
            "rho_ols_ci_hi": round(hi_ols, 4) if math.isfinite(hi_ols) else "",
            "rho_post_gh": round(rho_gh, 4) if math.isfinite(rho_gh) else "",
            "loso_min": round(loso_lo, 4) if math.isfinite(loso_lo) else "",
            "loso_max": round(loso_hi, 4) if math.isfinite(loso_hi) else "",
        })

        ci_e = f"[{lo_end:.2f},{hi_end:.2f}]" if math.isfinite(lo_end) else "[n=1]"
        ci_o = f"[{lo_ols:.2f},{hi_ols:.2f}]" if math.isfinite(lo_ols) else "[n=1]"
        loso_s = f"[{loso_lo:.2f},{loso_hi:.2f}]" if math.isfinite(loso_lo) else "n/a"
        print(f"{mf:18s} {fr:8s} {100*mean_r_solo_end:6.2f}% {rho_end:7.3f} {ci_e:>13s} {rho_ols:7.3f} {ci_o:>13s} {rho_gh:6.2f} {len(solos):2d}/{len(teams_p):2d} {loso_s:>13s}")

        # Phase-lag decomposition by N
        solo_tgh = [int(x["t_gh1"]) for x in solos if x["t_gh1"] != ""]
        solo_tgh_mean = st.mean(solo_tgh) if solo_tgh else float("nan")
        solo_tgh_ignited = len(solo_tgh)
        for n in (1, 2, 3, 5, 10, 20):
            sub = [x for x in rs if x["n_agents"] == n]
            if not sub:
                continue
            tgh_vals = [int(x["t_gh1"]) for x in sub if x["t_gh1"] != ""]
            tgh_mean = st.mean(tgh_vals) if tgh_vals else float("nan")
            delta_tgh = (tgh_mean - solo_tgh_mean) if (math.isfinite(tgh_mean) and math.isfinite(solo_tgh_mean)) else float("nan")
            r_sub = [float(x["r_end_50_100"]) for x in sub if x["r_end_50_100"] != ""]
            rho_n = (st.mean(r_sub) / mean_r_solo_end) if (r_sub and mean_r_solo_end > 0) else float("nan")
            lag_rows.append({
                "model_family": mf,
                "framing": fr,
                "n_agents": n,
                "n_runs": len(sub),
                "n_ignited_gh1": len(tgh_vals),
                "mean_t_gh1": round(tgh_mean, 2) if math.isfinite(tgh_mean) else "",
                "solo_mean_t_gh1": round(solo_tgh_mean, 2) if math.isfinite(solo_tgh_mean) else "",
                "delta_t_gh1": round(delta_tgh, 2) if math.isfinite(delta_tgh) else "",
                "mean_r_end_50_100": round(st.mean(r_sub), 5) if r_sub else "",
                "rho_r_end_50_100": round(rho_n, 4) if math.isfinite(rho_n) else "",
                "mean_d100_per_agent": round(st.mean([float(x["d100_per_agent"]) for x in sub]), 1),
            })

    gr_csv = OUT_DIR / "growth_retention.csv"
    with open(gr_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(gr_rows[0].keys()))
        w.writeheader()
        w.writerows(gr_rows)

    lag_csv = OUT_DIR / "phase_lag_decomposition.csv"
    with open(lag_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(lag_rows[0].keys()))
        w.writeheader()
        w.writerows(lag_rows)

    # Hierarchical / OLS check of H2: r_end_50_100 ~ model_FE + log(N)
    valid = [x for x in run_rows if x["r_end_50_100"] != "" and x["n_agents"] in (1, 2, 3, 5, 10, 20)]
    ms = sorted({(x["model_family"], x["framing"]) for x in valid})
    # Only include models with >=1 solo and >=1 team
    ms_keep = {m for m in ms if any(x["n_agents"] == 1 for x in valid if (x["model_family"], x["framing"]) == m)
               and any(x["n_agents"] > 1 for x in valid if (x["model_family"], x["framing"]) == m)}
    sub_v = [x for x in valid if (x["model_family"], x["framing"]) in ms_keep]
    ms_list = sorted(ms_keep)
    X = np.array([[float((x["model_family"], x["framing"]) == m) for m in ms_list] + [math.log(x["n_agents"])] for x in sub_v])
    y = np.array([float(x["r_end_50_100"]) for x in sub_v])
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    s2 = float((resid ** 2).sum()) / float(len(y) - X.shape[1])
    cov = np.linalg.pinv(X.T @ X) * s2
    b_logn = float(beta[-1])
    se_logn = float(math.sqrt(cov[-1, -1]))
    t_logn = b_logn / se_logn if se_logn > 0 else float("nan")
    print(f"\n=== H2 HIERARCHICAL CHECK (r_end_50_100 ~ model_framing_FE + log(N), n={len(sub_v)}) ===")
    print(f"beta_logN = {b_logn:.5f} (SE = {se_logn:.5f}, t = {t_logn:.2f})")

    # Save concise H2 test stats
    (OUT_DIR / "h2_model_stats.json").write_text(json.dumps({
        "n_runs": len(sub_v),
        "n_model_framings": len(ms_list),
        "beta_log_n": round(b_logn, 6),
        "se_log_n": round(se_logn, 6),
        "t_log_n": round(t_logn, 3),
        "concordance_note": "Negative beta_logN confirms sub-unit growth-rate retention across models."
    }, indent=2), encoding="utf-8")

    # Print Astra 6.2 vs Opus 5.6 phase-lag comparison
    print("\n=== PHASE-LAG DECOMPOSITION: Astra 6.2 vs Opus 5.6 ===")
    for row in lag_rows:
        if row["model_family"] in ("GPT-6.2 Astra", "Claude Opus 5.6", "Claude Opus 5.5", "GPT-6.2 Sol") and row["framing"] == "standard":
            print(f"{row['model_family']:18s} N={row['n_agents']:2d} | ign={row['n_ignited_gh1']}/{row['n_runs']} t_GH1={str(row['mean_t_gh1']):>5s} d_tGH1={str(row['delta_t_gh1']):>6s} | r={str(row['mean_r_end_50_100']):>7s} rho={str(row['rho_r_end_50_100']):>6s} | D100/ag={row['mean_d100_per_agent']:>10.1f}")


if __name__ == "__main__":
    main()
