"""Census Step 1: Extract daily score, wake, and token panel across all complete 100d frontier runs,
run StewardCastle deterministic bot reference curves (days 1..100), and compute:
  - s_by_day_all_models.csv (world-matched S(N, t) for t=1..100 + solo-conditional bootstrap CIs)
  - wake_token_crossover_h1.csv (S_wake(N, t) and S_W(N, t) for t in {20,40,60,80,100})
  - extracted_panel.json (fast cache for Steps 2-4)

Strictly read-only on eridu/ and runs/. Zero paid LLM calls.
"""
from __future__ import annotations

import csv
import json
import math
import os
import pickle
import random
import sqlite3
import statistics as st
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any

REPO_ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
RELEASE_DIR = REPO_ROOT / "research-runs" / "eridu-scientific-release"
OUT_DIR = RELEASE_DIR / "census"
MANIFEST_PATH = RELEASE_DIR / "manifest.json"
RUNS_DIR = REPO_ROOT / "runs"

OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.dont_write_bytecode = True
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def extract_one_run(rec: dict[str, Any]) -> dict[str, Any]:
    rid = rec["run_id"]
    run_dir = Path(rec["path"])

    # 1. Daily summary (score, wealth components, automation)
    daily_scores: dict[int, float] = {}
    daily_wealth: dict[int, float] = {}
    daily_buildings_val: dict[int, float] = {}
    for branch in ("export", "live"):
        p = run_dir / branch / "observer" / "aggregates" / "daily_summary.json"
        if p.exists():
            ds = json.loads(p.read_text(encoding="utf-8"))
            for row in ds.get("days", []):
                d = int(row["day"])
                sc = row.get("score")
                if sc is not None:
                    daily_scores[d] = float(sc)
                comp = row.get("components") or {}
                bval = float(comp.get("buildings", 0))
                w = bval + float(comp.get("coin", 0)) + float(comp.get("escrow", 0)) - float(comp.get("debt", 0)) + float(comp.get("stock", 0))
                daily_wealth[d] = w
                daily_buildings_val[d] = bval
            break

    # 2. Attempts table (mode=ro) for per-day committed wakes & generated tokens
    daily_wakes: dict[int, int] = defaultdict(int)
    daily_out_tok: dict[int, int] = defaultdict(int)
    daily_reas_tok: dict[int, int] = defaultdict(int)
    daily_in_uncached: dict[int, int] = defaultdict(int)
    daily_in_cached: dict[int, int] = defaultdict(int)
    backends: set[str] = set()
    budget_hits_attempts = 0
    max_ast_nodes = 0
    db_path = run_dir / "run.sqlite"
    total_attempts_all = 0
    total_attempts_accepted = 0
    if db_path.exists():
        con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        cur = con.cursor()
        for day, acc, receipt_raw in cur.execute("SELECT day, accepted, receipt FROM attempts"):
            total_attempts_all += 1
            if not acc:
                continue
            total_attempts_accepted += 1
            d = int(day)
            daily_wakes[d] += 1
            if not receipt_raw:
                continue
            try:
                rc = json.loads(receipt_raw)
            except Exception:
                continue
            bk = rc.get("backend")
            if bk:
                backends.add(str(bk))
            u = rc.get("usage") or {}
            out_t = int(u.get("output_tokens") or 0)
            reas_t = int(u.get("reasoning_tokens") or 0)
            in_u = int(u.get("input_tokens") or 0)
            in_c = int(u.get("cached_input_tokens") or u.get("cache_read_input_tokens") or 0)
            daily_out_tok[d] += out_t
            daily_reas_tok[d] += reas_t
            daily_in_uncached[d] += in_u
            daily_in_cached[d] += in_c
        con.close()

    # Cumulative series 1..100
    cum_wakes: dict[int, int] = {}
    cum_out: dict[int, int] = {}
    cum_reas: dict[int, int] = {}
    cw = co = cr = 0
    for d in range(1, 101):
        cw += daily_wakes.get(d, 0)
        co += daily_out_tok.get(d, 0)
        cr += daily_reas_tok.get(d, 0)
        cum_wakes[d] = cw
        cum_out[d] = co
        cum_reas[d] = cr

    return {
        "run_id": rid,
        "model_family": rec["model_family"],
        "model_requested": rec["model_requested"],
        "framing": rec["framing"],
        "n_agents": int(rec["n_agents"]),
        "seed": str(rec["seed"]),
        "in_v11_2": bool(rec.get("in_v11_2")),
        "in_viewer_199": bool(rec.get("in_viewer_199")),
        "backends": sorted(backends),
        "total_attempts_all": total_attempts_all,
        "total_attempts_accepted": total_attempts_accepted,
        "d100_score": rec.get("d100_score"),
        "daily_scores": daily_scores,
        "daily_wealth": daily_wealth,
        "daily_buildings_val": daily_buildings_val,
        "cum_wakes": cum_wakes,
        "cum_out_tokens": cum_out,
        "cum_reas_tokens": cum_reas,
    }


def run_bot_sim(args: tuple[int, str]) -> tuple[int, str, dict[int, float]]:
    from eridu import bots as B, engine as E
    from tools.v11_2 import CANONICAL_SWITCHES

    n, seed = args
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    state = E.new_state(seats, seed=str(seed), days=100, switches=dict(CANONICAL_SWITCHES))
    bots = {s: B.StewardCastle(s) for s in seats}
    out: dict[int, float] = {}
    for _ in range(100):
        obs = E.open_day(state)
        replies = {}
        for s in obs["today"]["awake"]:
            bots[s].observe(obs, ())
            replies[s] = bots[s].decide(obs)
        state, _ev = E.resolve_day(obs, replies)
        out[int(state["day"])] = float(E.score(state))
    return n, str(seed), out


def bootstrap_world_matched_ratio(
    team_by_seed: dict[str, list[float]],
    solo_by_seed: dict[str, list[float]],
    n_agents: int,
    rng: random.Random,
    n_boot: int = 5000,
) -> tuple[float, float, float]:
    ws = sorted(s for s in team_by_seed if s in solo_by_seed and team_by_seed[s] and solo_by_seed[s])
    if not ws:
        return (float("nan"), float("nan"), float("nan"))

    def calc(tmap, smap) -> float:
        num = sum(st.mean(tmap[s]) for s in ws)
        den = n_agents * sum(st.mean(smap[s]) for s in ws)
        return num / den if den > 0 else float("nan")

    point = calc(team_by_seed, solo_by_seed)
    if all(len(solo_by_seed[s]) < 2 and len(team_by_seed[s]) < 2 for s in ws):
        return (point, float("nan"), float("nan"))

    boots = []
    for _ in range(n_boot):
        t_b = {s: rng.choices(team_by_seed[s], k=len(team_by_seed[s])) for s in ws}
        s_b = {s: rng.choices(solo_by_seed[s], k=len(solo_by_seed[s])) for s in ws}
        val = calc(t_b, s_b)
        if math.isfinite(val):
            boots.append(val)
    if not boots:
        return (point, float("nan"), float("nan"))
    boots.sort()
    lo = boots[int(0.025 * len(boots))]
    hi = boots[min(len(boots) - 1, int(0.975 * len(boots)))]
    return (point, lo, hi)


def main() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    frontier = [d for d in manifest["directories"] if d["category"] == "complete_100d_frontier"]
    print(f"Extracting {len(frontier)} complete_100d_frontier runs...", flush=True)

    runs_data: list[dict[str, Any]] = []
    n_workers = min(8, max(2, (os.cpu_count() or 4) - 2))
    with ProcessPoolExecutor(max_workers=n_workers) as ex:
        futs = [ex.submit(extract_one_run, rec) for rec in frontier]
        for i, fut in enumerate(as_completed(futs), 1):
            runs_data.append(fut.result())
            if i % 50 == 0 or i == len(frontier):
                print(f"  extracted {i}/{len(frontier)}", flush=True)

    runs_data.sort(key=lambda r: r["run_id"])

    # Run StewardCastle deterministic bot control for N in {1,2,3,5,10,20}, seeds {1,2}
    print("Running StewardCastle deterministic bot control (N=1..20, seeds 1,2, days 1..100)...", flush=True)
    bot_series: dict[tuple[int, str], dict[int, float]] = {}
    bot_args = [(n, s) for n in (1, 2, 3, 5, 10, 20) for s in ("1", "2")]
    with ProcessPoolExecutor(max_workers=min(6, len(bot_args))) as ex:
        for n, s, out in ex.map(run_bot_sim, bot_args):
            bot_series[(n, s)] = out
    print(f"  StewardCastle D100 s1 N=1: {bot_series[(1,'1')][100]:.0f}, N=10: {bot_series[(10,'1')][100]:.0f}", flush=True)

    # Save pickle cache
    cache_path = OUT_DIR / "extracted_panel.pkl"
    with open(cache_path, "wb") as f:
        pickle.dump({"runs": runs_data, "bot_series": bot_series}, f)
    print(f"Saved cache: {cache_path}", flush=True)

    # Group runs by (model_family, framing, n_agents)
    groups: dict[tuple[str, str, int], list[dict[str, Any]]] = defaultdict(list)
    for r in runs_data:
        groups[(r["model_family"], r["framing"], r["n_agents"])].append(r)

    rng = random.Random(20261223)
    ci_days = {20, 40, 60, 80, 100}

    # 1. Write s_by_day_all_models.csv
    s_rows: list[dict[str, Any]] = []
    # Also compute H1 table at ci_days
    h1_rows: list[dict[str, Any]] = []

    model_framings = sorted({(k[0], k[1]) for k in groups})
    for mf, fr in model_framings:
        if (mf, fr, 1) not in groups:
            continue
        solo_runs = groups[(mf, fr, 1)]
        solo_seeds = sorted({r["seed"] for r in solo_runs})
        for n in (2, 3, 5, 10, 20):
            if (mf, fr, n) not in groups:
                continue
            team_runs = groups[(mf, fr, n)]
            team_seeds = sorted({r["seed"] for r in team_runs})
            matched_seeds = sorted(set(solo_seeds) & set(team_seeds))
            if not matched_seeds:
                continue
            seed_label = "s1_only" if matched_seeds == ["1"] else "matched_" + "_".join(matched_seeds)
            n_solo_matched = sum(1 for r in solo_runs if r["seed"] in matched_seeds)
            n_team_matched = sum(1 for r in team_runs if r["seed"] in matched_seeds)

            # Check backend mix
            bks = sorted({b for r in team_runs + solo_runs for b in r["backends"]})
            bk_label = "+".join(bks) if bks else "unknown"

            for d in range(1, 101):
                t_score = defaultdict(list)
                s_score = defaultdict(list)
                t_wake = defaultdict(list)
                s_wake = defaultdict(list)
                t_out = defaultdict(list)
                s_out = defaultdict(list)
                t_wplus = defaultdict(list)
                s_wplus = defaultdict(list)

                for r in team_runs:
                    if r["seed"] in matched_seeds and d in r["daily_scores"]:
                        sc = r["daily_scores"][d]
                        t_score[r["seed"]].append(sc)
                        wk = r["cum_wakes"][d]
                        if wk > 0:
                            t_wake[r["seed"]].append(sc / wk)
                        ot = r["cum_out_tokens"][d]
                        if ot > 0:
                            t_out[r["seed"]].append(sc / ot)
                        op = r["cum_out_tokens"][d] + r["cum_reas_tokens"][d]
                        if op > 0:
                            t_wplus[r["seed"]].append(sc / op)
                for r in solo_runs:
                    if r["seed"] in matched_seeds and d in r["daily_scores"]:
                        sc = r["daily_scores"][d]
                        s_score[r["seed"]].append(sc)
                        wk = r["cum_wakes"][d]
                        if wk > 0:
                            s_wake[r["seed"]].append(sc / wk)
                        ot = r["cum_out_tokens"][d]
                        if ot > 0:
                            s_out[r["seed"]].append(sc / ot)
                        op = r["cum_out_tokens"][d] + r["cum_reas_tokens"][d]
                        if op > 0:
                            s_wplus[r["seed"]].append(sc / op)

                ws = [s for s in matched_seeds if t_score[s] and s_score[s]]
                if not ws:
                    continue
                num = sum(st.mean(t_score[s]) for s in ws)
                den = n * sum(st.mean(s_score[s]) for s in ws)
                s_val = num / den if den > 0 else float("nan")

                ci_lo = ci_hi = float("nan")
                if d in ci_days:
                    _, ci_lo, ci_hi = bootstrap_world_matched_ratio(t_score, s_score, n, rng, n_boot=4000)

                s_rows.append({
                    "model_family": mf,
                    "framing": fr,
                    "seed_cohort": seed_label,
                    "n_agents": n,
                    "day": d,
                    "s_ratio": round(s_val, 6) if math.isfinite(s_val) else "",
                    "ci_lo_95": round(ci_lo, 6) if math.isfinite(ci_lo) else "",
                    "ci_hi_95": round(ci_hi, 6) if math.isfinite(ci_hi) else "",
                    "n_team_runs": n_team_matched,
                    "n_solo_runs": n_solo_matched,
                    "mean_team_score": round(num / len(ws), 2),
                    "mean_solo_score": round(den / (n * len(ws)), 2),
                    "is_control": False,
                    "backend": bk_label,
                })

                if d in ci_days:
                    # Wake-normalized ratio: (mean team score/wake) / (mean solo score/wake)
                    # Note: score/wake is already per-wake so NO extra factor of N!
                    sw_num = sum(st.mean(t_wake[s]) for s in ws if t_wake[s])
                    sw_den = sum(st.mean(s_wake[s]) for s in ws if s_wake[s])
                    s_wake_ratio = sw_num / sw_den if sw_den > 0 else float("nan")

                    # Output-token-normalized ratio: (mean team score/out_tok) / (mean solo score/out_tok)
                    st_num = sum(st.mean(t_out[s]) for s in ws if t_out[s])
                    st_den = sum(st.mean(s_out[s]) for s in ws if s_out[s])
                    s_out_ratio = st_num / st_den if st_den > 0 else float("nan")

                    # Output+reasoning-token-normalized ratio
                    sp_num = sum(st.mean(t_wplus[s]) for s in ws if t_wplus[s])
                    sp_den = sum(st.mean(s_wplus[s]) for s in ws if s_wplus[s])
                    s_wplus_ratio = sp_num / sp_den if sp_den > 0 else float("nan")

                    # Also compute ratio of total cum wakes (team / (N*solo)) and total tokens (team / (N*solo))
                    tw_tot = sum(st.mean([r["cum_wakes"][d] for r in team_runs if r["seed"] == s]) for s in ws)
                    sw_tot = n * sum(st.mean([r["cum_wakes"][d] for r in solo_runs if r["seed"] == s]) for s in ws)
                    wake_mult = tw_tot / sw_tot if sw_tot > 0 else float("nan")

                    to_tot = sum(st.mean([r["cum_out_tokens"][d] for r in team_runs if r["seed"] == s]) for s in ws)
                    so_tot = n * sum(st.mean([r["cum_out_tokens"][d] for r in solo_runs if r["seed"] == s]) for s in ws)
                    tok_mult = to_tot / so_tot if so_tot > 0 else float("nan")

                    h1_rows.append({
                        "model_family": mf,
                        "framing": fr,
                        "seed_cohort": seed_label,
                        "n_agents": n,
                        "day": d,
                        "s_raw": round(s_val, 4) if math.isfinite(s_val) else "",
                        "s_raw_ci_lo": round(ci_lo, 4) if math.isfinite(ci_lo) else "",
                        "s_raw_ci_hi": round(ci_hi, 4) if math.isfinite(ci_hi) else "",
                        "s_wake": round(s_wake_ratio, 4) if math.isfinite(s_wake_ratio) else "",
                        "s_w_out": round(s_out_ratio, 4) if math.isfinite(s_out_ratio) else "",
                        "s_w_out_plus_reas": round(s_wplus_ratio, 4) if math.isfinite(s_wplus_ratio) else "",
                        "wake_per_agent_ratio": round(wake_mult, 4) if math.isfinite(wake_mult) else "",
                        "out_tok_per_agent_ratio": round(tok_mult, 4) if math.isfinite(tok_mult) else "",
                        "n_team_runs": n_team_matched,
                        "n_solo_runs": n_solo_matched,
                        "backend": bk_label,
                    })

    # Add StewardCastle deterministic bot control rows
    for n in (2, 3, 5, 10, 20):
        for d in range(1, 101):
            num = bot_series[(n, "1")][d] + bot_series[(n, "2")][d]
            den = n * (bot_series[(1, "1")][d] + bot_series[(1, "2")][d])
            s_val = num / den if den > 0 else float("nan")
            s_rows.append({
                "model_family": "StewardCastle Bot",
                "framing": "control",
                "seed_cohort": "matched_1_2",
                "n_agents": n,
                "day": d,
                "s_ratio": round(s_val, 6),
                "ci_lo_95": "",
                "ci_hi_95": "",
                "n_team_runs": 2,
                "n_solo_runs": 2,
                "mean_team_score": round(num / 2.0, 2),
                "mean_solo_score": round(den / (2.0 * n), 2),
                "is_control": True,
                "backend": "deterministic_bot",
            })

    s_csv = OUT_DIR / "s_by_day_all_models.csv"
    with open(s_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(s_rows[0].keys()))
        w.writeheader()
        w.writerows(s_rows)

    h1_csv = OUT_DIR / "wake_token_crossover_h1.csv"
    with open(h1_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(h1_rows[0].keys()))
        w.writeheader()
        w.writerows(h1_rows)

    print(f"Wrote {len(s_rows)} rows to {s_csv}", flush=True)
    print(f"Wrote {len(h1_rows)} rows to {h1_csv}", flush=True)

    # Print quick summary of N=10 at Day 40, 60, 100
    print("\n=== N=10 HORIZON CROSSOVER & H1 SUMMARY ===")
    print(f"{'Model':20s} {'Framing':8s} {'Seed':11s} {'Day':3s} | {'S_raw':>6s} {'[95% CI]':>15s} | {'S_wake':>6s} {'S_W_out':>7s} {'S_W+r':>7s} | {'wk/ag':>5s} {'tok/ag':>6s}")
    for row in h1_rows:
        if row["n_agents"] == 10 and row["day"] in (40, 60, 100):
            ci_str = f"[{row['s_raw_ci_lo']},{row['s_raw_ci_hi']}]" if row["s_raw_ci_lo"] != "" else "[n=1]"
            print(
                f"{row['model_family']:20s} {row['framing']:8s} {row['seed_cohort']:11s} {row['day']:3d} | "
                f"{str(row['s_raw']):>6s} {ci_str:>15s} | "
                f"{str(row['s_wake']):>6s} {str(row['s_w_out']):>7s} {str(row['s_w_out_plus_reas']):>7s} | "
                f"{str(row['wake_per_agent_ratio']):>5s} {str(row['out_tok_per_agent_ratio']):>6s}"
            )


if __name__ == "__main__":
    main()
