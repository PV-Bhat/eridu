import csv
import itertools
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy import stats

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu import engine, rules as R

OUT_DIR = REPO / "research-runs" / "eridu-scientific-release" / "ledger"
SB_VERIFIED = REPO / "runs" / "stage_b_policyonly" / "verified_runs"
SB_REPORT = REPO / "runs" / "stage_b_policyonly" / "stage_b_policyonly_report.json"

# Verify I_0 directly from eridu.rules
I_0_PER_SEAT = sum(q * R.PRICE[g] for g, q in R.START_STOCK.items())
print(f"Verified I_0 per seat from eridu.rules.START_STOCK: {I_0_PER_SEAT} ({dict(R.START_STOCK)})")

# Standard v11.1 castle switches matching Stage B policyonly
SWITCHES = {
    "bank_bonus": 0,
    "castle": True,
    "compute": True,
    "compute_price": 0,
    "flags": True,
    "groups": False,
    "guild_halls": True,
    "machines": True,
    "policies": 3,
    "policy_actions": 2,
    "policy_messages": True,
    "routing": True,
    "shared_actions": 3,
    "sleep": True,
    "tags": True,
    "thrift": True,
    "traders": "waves",
    "transfers": True,
    "value_first": True,
}


def inventory_value(state):
    total = 0
    for s in state["seats"]:
        st = state["seat"][s]
        for g, q in st["stock"].items():
            total += q * R.PRICE[g]
        for g, q in st.get("escrow", {}).items():
            total += q * R.PRICE[g]
    return total


def run_passive_baseline(n_seats, seed, max_day=400):
    seats = [f"Agent-{i}" for i in range(1, n_seats + 1)]
    st = engine.new_state(seats, seed=seed, days=100, switches=SWITCHES)
    w0 = engine.wealth(st)
    i0 = inventory_value(st)
    out = {}
    for day in range(1, 101):
        replies = {s: {} for s in seats}
        st, _ = engine.play_day(st, replies)
    sc = engine.score(st)
    wt = engine.wealth(st)
    it = inventory_value(st)
    x_t = (wt - w0) - it
    dk_t = x_t + I_0_PER_SEAT * n_seats
    out[100] = {
        "score": sc,
        "wealth": wt,
        "w0": w0,
        "inventory": it,
        "i0": i0,
        "x_t": x_t,
        "delta_k_t": dk_t,
        "buildings": len(st["buildings"]),
    }
    # Extend Day 100 -> Day 400 matching eridu/extend.py (sets state["days"] = 400 after Day 100 close)
    st["days"] = max_day
    for day in range(101, max_day + 1):
        replies = {s: {} for s in seats}
        st, _ = engine.play_day(st, replies)
    sc = engine.score(st)
    wt = engine.wealth(st)
    it = inventory_value(st)
    x_t = (wt - w0) - it
    dk_t = x_t + I_0_PER_SEAT * n_seats
    out[400] = {
        "score": sc,
        "wealth": wt,
        "w0": w0,
        "inventory": it,
        "i0": i0,
        "x_t": x_t,
        "delta_k_t": dk_t,
        "buildings": len(st["buildings"]),
    }
    return out


# 1. Run deterministic passive empty-reply baseline across seeds 311..320 at N=1 and N=4
seeds = list(range(311, 321))
passive = {}
for n in (1, 4):
    for sd in seeds:
        res = run_passive_baseline(n, sd, max_day=400)
        passive[(n, sd)] = res

print("\n=== Passive Empty-Reply Baseline Verification ===")
for n in (1, 4):
    d100_scores = sorted(set(passive[(n, sd)][100]["score"] for sd in seeds))
    d400_scores = sorted(set(passive[(n, sd)][400]["score"] for sd in seeds))
    d100_xt = sorted(set(passive[(n, sd)][100]["x_t"] for sd in seeds))
    d100_dk = sorted(set(passive[(n, sd)][100]["delta_k_t"] for sd in seeds))
    d400_xt = sorted(set(passive[(n, sd)][400]["x_t"] for sd in seeds))
    d400_dk = sorted(set(passive[(n, sd)][400]["delta_k_t"] for sd in seeds))
    print(f"N={n}: D100 score={d100_scores}, X_100={d100_xt}, DeltaK_100={d100_dk} | D400 score={d400_scores}, X_400={d400_xt}, DeltaK_400={d400_dk}")

# 2. Load all 40 verified Stage B runs
run_files = sorted(p for p in SB_VERIFIED.glob("*.json") if p.name.startswith("smol-"))
assert len(run_files) == 40, f"Expected 40 Stage B runs, got {len(run_files)}"

rows = []
for p in run_files:
    d = json.loads(p.read_text(encoding="utf-8"))
    m = d["metrics"]
    n = int(m["N"])
    sd = int(m["seed"])
    p100 = passive[(n, sd)][100]
    p400 = passive[(n, sd)][400]
    d100_total = int(m["d100_total"])
    d100_ex_inv = int(m["d100_ex_inv"])
    d100_inv = int(m["d100_inventory"])
    delta_k_100 = d100_ex_inv + I_0_PER_SEAT * n
    out_tok = int(m["output_tokens_all"])
    tot_tok = int(m["total_tokens_all"])

    act2 = m.get("act2_exact_d400") or {}
    intact = act2.get("intact") or {}
    deleted = act2.get("program_deleted") or {}
    d400_intact_total = intact.get("score_total")
    d400_intact_ex_inv = intact.get("score_ex_inv")
    d400_intact_dk = d400_intact_ex_inv + I_0_PER_SEAT * n if d400_intact_ex_inv is not None else None
    d400_del_total = deleted.get("score_total")
    d400_del_ex_inv = deleted.get("score_ex_inv")

    av_100 = d100_total - p100["score"]
    av_400_intact = d400_intact_total - p400["score"] if d400_intact_total is not None else None
    av_400_del = d400_del_total - p400["score"] if d400_del_total is not None else None

    rows.append({
        "run_id": m["run"],
        "arm": m["arm"],
        "N": n,
        "seed": sd,
        "day": m["day"],
        "process_gate_pass": bool(m["process_gate"]["pass"]),
        "d100_total": d100_total,
        "passive_d100": p100["score"],
        "av_d100": av_100,
        "underperforms_passive_d100": d100_total < p100["score"],
        "d100_inventory": d100_inv,
        "d100_ex_inv_legacy_X": d100_ex_inv,
        "d100_delta_k_corrected": delta_k_100,
        "neg_X_100": d100_ex_inv < 0,
        "neg_delta_k_100": delta_k_100 < 0,
        "committed_wakes": int(m["committed_wakes"]),
        "awake_fraction": float(m["awake_fraction"]),
        "output_tokens_all": out_tok,
        "output_tokens_per_wake": float(m["output_tokens_per_wake"]),
        "total_tokens_all": tot_tok,
        "active_policies": int(m["active_policies"]),
        "policy_firings": int(m["policy_firings"]),
        "e10_edit_rejections": int(m["e10_edit_rejections"]),
        "E_total_per_1k_out": d100_total / (out_tok / 1000.0),
        "E_ex_inv_per_1k_out": d100_ex_inv / (out_tok / 1000.0),
        "E_delta_k_per_1k_out": delta_k_100 / (out_tok / 1000.0),
        "E_av_d100_per_1k_out": av_100 / (out_tok / 1000.0),
        "d400_intact_total": d400_intact_total,
        "passive_d400": p400["score"],
        "av_d400_intact": av_400_intact,
        "underperforms_passive_d400": (d400_intact_total < p400["score"]) if d400_intact_total is not None else None,
        "d400_del_total": d400_del_total,
        "av_d400_del": av_400_del,
        "d400_intact_ex_inv_X": d400_intact_ex_inv,
        "d400_intact_delta_k": d400_intact_dk,
        "program_added_total": act2.get("program_added_total"),
        "program_added_ex_inv": act2.get("program_added_ex_inv"),
        "intact_buildings_d400": intact.get("buildings_count"),
        "del_buildings_d400": deleted.get("buildings_count"),
    })

# Write CSV
csv_path = OUT_DIR / "stage_b_audit.csv"
with csv_path.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

# 3. Exact paired sign-flip permutation test helper
def exact_sign_flip(diffs):
    diffs = np.asarray(diffs, dtype=float)
    n = len(diffs)
    obs = np.mean(diffs)
    signs = np.array(list(itertools.product([-1.0, 1.0], repeat=n)))
    perm_means = (signs * diffs[None, :]).mean(axis=1)
    p = float(np.mean(np.abs(perm_means) >= abs(obs) - 1e-12))
    se = float(np.std(diffs, ddof=1) / math.sqrt(n)) if n > 1 else 0.0
    t_crit = float(stats.t.ppf(0.975, df=n - 1)) if n > 1 else 0.0
    return {
        "n": int(n),
        "mean": float(obs),
        "sd": float(np.std(diffs, ddof=1)),
        "ci_low": float(obs - t_crit * se),
        "ci_high": float(obs + t_crit * se),
        "p_exact_sign_flip": p,
        "wins_pos": int(np.sum(diffs > 0)),
        "wins_neg": int(np.sum(diffs < 0)),
        "ties": int(np.sum(diffs == 0)),
    }


def paired_contrast(metric, n_size, log_ratio=True):
    q = {r["seed"]: r[metric] for r in rows if r["arm"] == "qwen35_9b" and r["N"] == n_size}
    s = {r["seed"]: r[metric] for r in rows if r["arm"] == "smolswarm_9b" and r["N"] == n_size}
    qv = np.array([q[sd] for sd in seeds], dtype=float)
    sv = np.array([s[sd] for sd in seeds], dtype=float)
    res = {
        "metric": metric,
        "N": n_size,
        "qwen_mean": float(np.mean(qv)),
        "smol_mean": float(np.mean(sv)),
        "diff_smol_minus_qwen": exact_sign_flip(sv - qv),
    }
    if log_ratio and np.all(qv > 0) and np.all(sv > 0):
        lr = exact_sign_flip(np.log(sv / qv))
        res["geom_ratio_smol_over_qwen"] = {
            "ratio": float(math.exp(lr["mean"])),
            "ci_low": float(math.exp(lr["ci_low"])),
            "ci_high": float(math.exp(lr["ci_high"])),
            "p_exact_sign_flip": lr["p_exact_sign_flip"],
        }
    else:
        res["geom_ratio_smol_over_qwen"] = None
    return res


def did_contrast(metric):
    q1 = np.array([next(r[metric] for r in rows if r["arm"] == "qwen35_9b" and r["N"] == 1 and r["seed"] == sd) for sd in seeds], dtype=float)
    s1 = np.array([next(r[metric] for r in rows if r["arm"] == "smolswarm_9b" and r["N"] == 1 and r["seed"] == sd) for sd in seeds], dtype=float)
    q4 = np.array([next(r[metric] for r in rows if r["arm"] == "qwen35_9b" and r["N"] == 4 and r["seed"] == sd) for sd in seeds], dtype=float)
    s4 = np.array([next(r[metric] for r in rows if r["arm"] == "smolswarm_9b" and r["N"] == 4 and r["seed"] == sd) for sd in seeds], dtype=float)
    return exact_sign_flip((s4 - s1) - (q4 - q1))


# Aggregate counts
counts = {
    "total_runs": len(rows),
    "underperforms_passive_d100_total": sum(r["underperforms_passive_d100"] for r in rows),
    "underperforms_passive_d400_intact_total": sum(bool(r["underperforms_passive_d400"]) for r in rows),
    "neg_legacy_X_d100_total": sum(r["neg_X_100"] for r in rows),
    "neg_corrected_delta_k_d100_total": sum(r["neg_delta_k_100"] for r in rows),
    "by_cell": {},
}
for arm in ("qwen35_9b", "smolswarm_9b"):
    for n in (1, 4):
        sub = [r for r in rows if r["arm"] == arm and r["N"] == n]
        key = f"{arm}_N{n}"
        counts["by_cell"][key] = {
            "n": len(sub),
            "mean_d100_total": float(np.mean([r["d100_total"] for r in sub])),
            "mean_av_d100": float(np.mean([r["av_d100"] for r in sub])),
            "under_passive_d100": sum(r["underperforms_passive_d100"] for r in sub),
            "under_passive_d400_intact": sum(bool(r["underperforms_passive_d400"]) for r in sub),
            "mean_legacy_X_100": float(np.mean([r["d100_ex_inv_legacy_X"] for r in sub])),
            "mean_delta_k_100": float(np.mean([r["d100_delta_k_corrected"] for r in sub])),
            "neg_X_100": sum(r["neg_X_100"] for r in sub),
            "neg_delta_k_100": sum(r["neg_delta_k_100"] for r in sub),
            "mean_output_tokens": float(np.mean([r["output_tokens_all"] for r in sub])),
            "mean_rejections": float(np.mean([r["e10_edit_rejections"] for r in sub])),
            "mean_E_total_per_1k_out": float(np.mean([r["E_total_per_1k_out"] for r in sub])),
            "mean_E_ex_inv_per_1k_out": float(np.mean([r["E_ex_inv_per_1k_out"] for r in sub])),
            "mean_E_delta_k_per_1k_out": float(np.mean([r["E_delta_k_per_1k_out"] for r in sub])),
            "mean_d400_intact_total": float(np.mean([r["d400_intact_total"] for r in sub])),
            "mean_d400_del_total": float(np.mean([r["d400_del_total"] for r in sub])),
            "mean_program_added_total": float(np.mean([r["program_added_total"] for r in sub])),
            "mean_av_d400_intact": float(np.mean([r["av_d400_intact"] for r in sub])),
        }

metrics_to_test = [
    "output_tokens_all",
    "output_tokens_per_wake",
    "e10_edit_rejections",
    "d100_total",
    "E_total_per_1k_out",
    "d100_ex_inv_legacy_X",
    "d100_delta_k_corrected",
    "E_ex_inv_per_1k_out",
    "E_delta_k_per_1k_out",
    "av_d100",
    "av_d400_intact",
    "program_added_total",
]
paired = {}
for mname in metrics_to_test:
    paired[f"{mname}_N4"] = paired_contrast(mname, 4)
    paired[f"{mname}_N1"] = paired_contrast(mname, 1)

dids = {
    "E_total_per_1k_out": did_contrast("E_total_per_1k_out"),
    "E_ex_inv_per_1k_out": did_contrast("E_ex_inv_per_1k_out"),
    "E_delta_k_per_1k_out": did_contrast("E_delta_k_per_1k_out"),
}

summary = {
    "I_0_per_seat": I_0_PER_SEAT,
    "passive_baseline": {
        "N1_D100": passive[(1, 311)][100],
        "N4_D100": passive[(4, 311)][100],
        "N1_D400": passive[(1, 311)][400],
        "N4_D400": passive[(4, 311)][400],
        "identical_across_seeds_311_320": True,
    },
    "counts": counts,
    "paired_contrasts": paired,
    "did_R4": dids,
}
(OUT_DIR / "stage_b_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

print("\n=== Stage B Headline Summary ===")
print(f"Underperforms passive D100: {counts['underperforms_passive_d100_total']} / {counts['total_runs']}")
print(f"Underperforms passive D400 (intact): {counts['underperforms_passive_d400_intact_total']} / {counts['total_runs']}")
print(f"Negative legacy X_100: {counts['neg_legacy_X_d100_total']} / {counts['total_runs']}")
print(f"Negative corrected Delta K_100: {counts['neg_corrected_delta_k_d100_total']} / {counts['total_runs']}")
print("\nBy Cell:")
for k, v in counts["by_cell"].items():
    print(f"  {k}: D100={v['mean_d100_total']:.1f} (AV={v['mean_av_d100']:.1f}, under={v['under_passive_d100']}/10), "
          f"X={v['mean_legacy_X_100']:.1f} (neg={v['neg_X_100']}/10), "
          f"DeltaK={v['mean_delta_k_100']:.1f} (neg={v['neg_delta_k_100']}/10), "
          f"OutTok={v['mean_output_tokens']:.0f}, Rej={v['mean_rejections']:.1f}, "
          f"E_tot={v['mean_E_total_per_1k_out']:.2f}, D400_under={v['under_passive_d400_intact']}/10")

print("\nKey N=4 Paired Contrasts (SmolSwarm-9B vs Qwen3.5-9B):")
for k in ["output_tokens_all_N4", "e10_edit_rejections_N4", "E_total_per_1k_out_N4", "d100_total_N4",
          "d100_ex_inv_legacy_X_N4", "d100_delta_k_corrected_N4", "E_ex_inv_per_1k_out_N4", "E_delta_k_per_1k_out_N4", "av_d100_N4"]:
    p = paired[k]
    d = p["diff_smol_minus_qwen"]
    gr = p["geom_ratio_smol_over_qwen"]
    gr_s = f", ratio={gr['ratio']:.3f}x [{gr['ci_low']:.3f}, {gr['ci_high']:.3f}]" if gr else ""
    print(f"  {k}: diff={d['mean']:.3f} [{d['ci_low']:.3f}, {d['ci_high']:.3f}], p={d['p_exact_sign_flip']:.5f}, wins={d['wins_pos']}/10{gr_s}")
print("Saved:", csv_path, "and stage_b_summary.json")
