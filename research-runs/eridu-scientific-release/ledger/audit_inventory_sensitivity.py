import csv
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy import stats

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
OUT_DIR = REPO / "research-runs" / "eridu-scientific-release" / "ledger"
MASTER_CSV = OUT_DIR / "master_corpus_264.csv"
MANIFEST = REPO / "research-runs" / "eridu-scientific-release" / "manifest.json"

ALPHAS = [0.0, 0.25, 0.50, 0.75, 1.00]

with MASTER_CSV.open("r", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))

# Compute inventory value = d100_score - d100_ex_inv (verified from components)
sens_rows = []
for r in rows:
    sc = r["d100_score"]
    ex = r["d100_ex_inv"]
    if sc in ("", "None") or ex in ("", "None"):
        continue
    sc = float(sc)
    ex = float(ex)
    inv = sc - ex
    entry = {
        "run_id": r["run_id"],
        "horizon": "D100",
        "model_family": r["model_family"],
        "framing": r["framing"],
        "n_agents": int(r["n_agents"]),
        "seed": r["seed"],
        "score_alpha_100": sc,
        "ex_inv_alpha_0": ex,
        "inventory_value": inv,
        "inv_share_pct": round(100.0 * inv / sc, 2) if sc > 0 else None,
    }
    for a in ALPHAS:
        entry[f"V_alpha_{int(a*100):03d}"] = round(ex + a * inv, 2)
    sens_rows.append(entry)

# Recoverable D400 runs (act2_exact_d400.json)
manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
d400_count = 0
for d in manifest["directories"]:
    if d["category"] not in ("complete_100d_frontier", "complete_100d_special"):
        continue
    p = Path(d["path"]) / "act2_exact_d400.json"
    if not p.exists():
        continue
    a2 = json.loads(p.read_text(encoding="utf-8"))
    intact = a2.get("intact") or {}
    sc = intact.get("score_total")
    ex = intact.get("score_ex_inv")
    if sc is None or ex is None:
        continue
    sc = float(sc)
    ex = float(ex)
    inv = sc - ex
    d400_count += 1
    entry = {
        "run_id": d["run_id"],
        "horizon": "D400_intact",
        "model_family": d["model_family"],
        "framing": d["framing"],
        "n_agents": int(d["n_agents"]),
        "seed": d["seed"],
        "score_alpha_100": sc,
        "ex_inv_alpha_0": ex,
        "inventory_value": inv,
        "inv_share_pct": round(100.0 * inv / sc, 2) if sc > 0 else None,
    }
    for a in ALPHAS:
        entry[f"V_alpha_{int(a*100):03d}"] = round(ex + a * inv, 2)
    sens_rows.append(entry)

# Save full row-level sensitivity CSV
out_csv = OUT_DIR / "inventory_sensitivity.csv"
with out_csv.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(sens_rows[0].keys()))
    w.writeheader()
    w.writerows(sens_rows)

# Cross-model median ranking stability (Spearman rho vs alpha=100%)
def ranking_summary(horizon, framing_filter=None):
    by_model = defaultdict(list)
    for r in sens_rows:
        if r["horizon"] != horizon:
            continue
        if framing_filter and r["framing"] != framing_filter:
            continue
        by_model[r["model_family"]].append(r)
    models = sorted(by_model.keys())
    if len(models) < 3:
        return {"n_models": len(models), "models": models, "note": "too few models for Spearman"}
    medians = {}
    for a in ALPHAS:
        col = f"V_alpha_{int(a*100):03d}"
        medians[col] = {m: float(np.median([x[col] for x in by_model[m]])) for m in models}
    base = np.array([medians["V_alpha_100"][m] for m in models])
    base_rank = sorted(models, key=lambda m: medians["V_alpha_100"][m], reverse=True)
    rhos = {}
    ranks = {}
    for a in ALPHAS:
        col = f"V_alpha_{int(a*100):03d}"
        vals = np.array([medians[col][m] for m in models])
        rho, pval = stats.spearmanr(base, vals)
        rhos[f"alpha_{int(a*100):03d}"] = {"rho_vs_100": round(float(rho), 6), "p": round(float(pval), 6)}
        ranks[f"alpha_{int(a*100):03d}"] = sorted(models, key=lambda m: medians[col][m], reverse=True)
    # Run-level Spearman across all runs in slice
    run_vals_base = np.array([r["V_alpha_100"] for r in sens_rows if r["horizon"] == horizon and (not framing_filter or r["framing"] == framing_filter)])
    run_rhos = {}
    for a in ALPHAS:
        col = f"V_alpha_{int(a*100):03d}"
        rv = np.array([r[col] for r in sens_rows if r["horizon"] == horizon and (not framing_filter or r["framing"] == framing_filter)])
        rho, _ = stats.spearmanr(run_vals_base, rv)
        run_rhos[f"alpha_{int(a*100):03d}"] = round(float(rho), 6)
    return {
        "n_models": len(models),
        "n_runs": int(len(run_vals_base)),
        "model_counts": {m: len(by_model[m]) for m in models},
        "medians_alpha_100": {m: round(medians["V_alpha_100"][m], 1) for m in base_rank},
        "medians_alpha_000": {m: round(medians["V_alpha_000"][m], 1) for m in base_rank},
        "model_median_inv_share_pct": {m: round(float(np.median([x["inv_share_pct"] for x in by_model[m] if x["inv_share_pct"] is not None])), 2) for m in base_rank},
        "model_rank_spearman_vs_100": rhos,
        "run_level_spearman_vs_100": run_rhos,
        "rank_order_alpha_100": base_rank,
        "rank_order_alpha_000": ranks["alpha_000"],
        "rank_swaps_0_vs_100": [
            (i + 1, base_rank[i], ranks["alpha_000"][i])
            for i in range(len(models))
            if base_rank[i] != ranks["alpha_000"][i]
        ],
    }

summary = {
    "D100_all_264": ranking_summary("D100"),
    "D100_standard_only": ranking_summary("D100", framing_filter="standard"),
    "D400_intact_recoverable": ranking_summary("D400_intact"),
}
(OUT_DIR / "inventory_sensitivity_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

print(f"Saved {len(sens_rows)} rows to {out_csv} (D400 intact count = {d400_count})")
for k, v in summary.items():
    if "n_runs" not in v:
        print(f"\n=== {k}: {v} ===")
        continue
    print(f"\n=== {k} (n_runs={v['n_runs']}, n_models={v['n_models']}) ===")
    print("  Model-median Spearman rho vs alpha=100%:", {a: d["rho_vs_100"] for a, d in v["model_rank_spearman_vs_100"].items()})
    print("  Run-level Spearman rho vs alpha=100%:   ", v["run_level_spearman_vs_100"])
    print("  Rank swaps (alpha=0% vs 100%):          ", v["rank_swaps_0_vs_100"])
    print("  Median inv share % by model:            ", v["model_median_inv_share_pct"])
