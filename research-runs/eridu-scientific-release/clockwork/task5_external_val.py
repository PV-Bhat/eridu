"""Task 5: External validation of frozen s7 Core-5 acceleration predictor on the 65 newly added runs.

Zero retuning: trains the exact L2 logistic model (l2=10.0, balanced=True) on the original 179
Act II continuations from ablation_results.json, then evaluates strictly out-of-sample on the
65 newly added complete 100d runs (not in viewer-199), using exact Day-400 Act II ground truth
from act2_exact_d400.json / horizon_counterfactuals.csv / fast_sim where available.
"""

from __future__ import annotations

import csv
import json
import math
import sqlite3
import sys
import time
from contextlib import closing
from pathlib import Path

ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "experiments" / "s7_causal_ablations"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import policy_ablation_audit as PAA  # noqa: E402
import sim_utils as SU  # noqa: E402

MANIFEST = ROOT / "research-runs" / "eridu-scientific-release" / "manifest.json"
ABLATION_JSON = ROOT / "experiments" / "s7_causal_ablations" / "ablation_results.json"
OUT_JSON = SU.OUT_ROOT / "predictor_external_val.json"
OUT_CSV = SU.OUT_ROOT / "predictor_external_val_runs.csv"


def _average_precision(y_true: list[int], y_score: list[float]) -> float | None:
    pos = sum(y_true)
    if pos == 0:
        return None
    pairs = sorted(zip(y_score, y_true), key=lambda x: -x[0])
    tp = 0
    ap_sum = 0.0
    for rank, (_, y) in enumerate(pairs, 1):
        if y == 1:
            tp += 1
            ap_sum += tp / rank
    return ap_sum / pos


def _guild_hall_staffed_per_agent(run_id: str) -> float:
    db_path = ROOT / "runs" / run_id / "run.sqlite"
    with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as db:
        raw = db.execute("SELECT state FROM head WHERE id = 1").fetchone()[0]
    st = json.loads(raw)
    n_seats = max(1, len(st.get("seats", [])))
    staffed = sum(
        int(b.get("staffed", 0))
        for b in st.get("buildings", {}).values()
        if b.get("type", "").lower() == "guild hall" and int(b.get("level", 0)) >= 1
    )
    return staffed / n_seats


def _metrics_at_threshold(y_true: list[int], y_prob: list[float], thr: float = 0.5) -> dict:
    tp = sum(1 for y, p in zip(y_true, y_prob) if y == 1 and p >= thr)
    fp = sum(1 for y, p in zip(y_true, y_prob) if y == 0 and p >= thr)
    tn = sum(1 for y, p in zip(y_true, y_prob) if y == 0 and p < thr)
    fn = sum(1 for y, p in zip(y_true, y_prob) if y == 1 and p < thr)
    sens = tp / (tp + fn) if (tp + fn) > 0 else None
    spec = tn / (tn + fp) if (tn + fp) > 0 else None
    ppv = tp / (tp + fp) if (tp + fp) > 0 else None
    return {"threshold": thr, "tp": tp, "fp": fp, "tn": tn, "fn": fn, "sensitivity": sens, "specificity": spec, "ppv": ppv}


def main():
    t0 = time.time()
    ab = json.loads(ABLATION_JSON.read_text(encoding="utf-8"))
    core5 = ab["parsimonious_core_5_features"]
    print("Frozen Core-5 features:", core5)

    # 1. Fit frozen model on original 179 Act II continuations (zero retuning)
    train_runs = [r for r in ab["per_run_features"] if r.get("has_afterlife")]
    X_train = [[float(r["features"][f]) for f in core5] for r in train_runs]
    y_train = [1 if r.get("regime_3way") == "accelerating" or r.get("regime_raw") == "accelerating" else 0 for r in train_runs]
    print(f"Training frozen L2 logistic (l2=10.0, balanced=True) on n={len(train_runs)} runs ({sum(y_train)} pos)...")
    model = PAA.fit_l2_logistic(X_train, y_train, l2=10.0, balanced=True)

    # Also evaluate in-sample guild-hall staffing baseline AUC for reference
    # 2. Identify the 65 newly added complete 100d runs (not in viewer-199)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    new_65 = [
        d for d in manifest["directories"]
        if d["category"] in ("complete_100d_frontier", "complete_100d_special") and not d.get("in_viewer_199")
    ]
    print(f"Found {len(new_65)} newly added complete 100d runs (not in viewer-199).")

    # Load ground-truth Act II accel labels from our horizon_counterfactuals.csv if available, else act2_exact_d400.json
    hc_path = SU.OUT_ROOT / "horizon_counterfactuals.csv"
    hc_map = {}
    if hc_path.exists():
        with hc_path.open("r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if row["mode"] == "shipped_d400":
                    hc_map[row["run_id"]] = row

    ext_rows = []
    for i, entry in enumerate(new_65, 1):
        rid = entry["run_id"]
        meta = {
            "name": rid,
            "model": entry.get("model_family"),
            "lab": "",
            "n": entry.get("n_agents"),
            "seed": entry.get("seed"),
            "prompt_framing": entry.get("framing"),
            "score": entry.get("d100_score") or 0,
        }
        feat = PAA.extract_run_features(meta, ROOT / "runs")
        feat_map = feat["features"] if "features" in feat else feat
        x = [float(feat_map[f]) for f in core5]
        prob = PAA.predict_l2_logistic(model, [x])[0]
        gh_staffed = _guild_hall_staffed_per_agent(rid)

        # Ground truth label if Act II continuation exists
        label = None
        label_source = None
        d400_mult = None
        accel_ratio = None
        if rid in hc_map:
            row = hc_map[rid]
            accel_ratio = float(row["accel_ratio"]) if row["accel_ratio"] != "" else None
            d400_mult = float(row["act2_multiple"])
            label = 1 if (accel_ratio is not None and accel_ratio >= 1.3) else 0
            label_source = "horizon_counterfactuals_shipped_d400"
        elif (ROOT / "runs" / rid / "act2_exact_d400.json").exists():
            ref = json.loads((ROOT / "runs" / rid / "act2_exact_d400.json").read_text(encoding="utf-8"))
            d400_mult = ref["intact"]["score_total"] / max(1, ref["d100_total"])
            # For Helium, 0 new Act II buildings across all 26 runs -> linear/non-accelerating
            b_added = ref["intact"]["buildings_count"]
            # Check D100 buildings from sqlite
            db_path = ROOT / "runs" / rid / "run.sqlite"
            with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as db:
                st = json.loads(db.execute("SELECT state FROM head WHERE id = 1").fetchone()[0])
            d100_b = len(st["buildings"])
            if b_added == d100_b:
                label = 0
                label_source = "act2_exact_d400_zero_new_buildings"
            else:
                label = 1 if d400_mult >= 20.0 else 0
                label_source = "act2_exact_d400_mult_proxy"

        ext_rows.append({
            "run_id": rid,
            "model_family": entry.get("model_family"),
            "framing": entry.get("framing"),
            "n_agents": entry.get("n_agents"),
            "d100_score": entry.get("d100_score"),
            "p_accel_core5": round(prob, 6),
            "guild_hall_staffed_per_agent": round(gh_staffed, 4),
            "param_dynamic_build_flag": feat_map["param_dynamic_build_flag"],
            "house_prod_exec_balance_d91_100": feat_map["house_prod_exec_balance_d91_100"],
            "policy_build_share_d91_100": feat_map["policy_build_share_d91_100"],
            "coin_wealth_share": feat_map["coin_wealth_share"],
            "closed_build_loop_seat_frac": feat_map["closed_build_loop_seat_frac"],
            "d400_multiple": round(d400_mult, 4) if d400_mult is not None else "",
            "accel_ratio": round(accel_ratio, 4) if accel_ratio is not None else "",
            "label_accel": label if label is not None else "",
            "label_source": label_source or "uncontinued_d100_only",
        })
        if i % 20 == 0 or i == len(new_65):
            print(f"  [{i:2d}/{len(new_65)}] extracted", flush=True)

    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(ext_rows[0].keys()))
        w.writeheader()
        w.writerows(ext_rows)

    labeled = [r for r in ext_rows if r["label_accel"] in (0, 1)]
    y_l = [int(r["label_accel"]) for r in labeled]
    p_l = [float(r["p_accel_core5"]) for r in labeled]
    gh_l = [float(r["guild_hall_staffed_per_agent"]) for r in labeled]

    # Note: if all 31+ labeled new runs are linear or only 1-2 positive, ROC-AUC might be None or discrete
    auc_core5 = PAA.compute_roc_auc(y_l, p_l)
    ap_core5 = _average_precision(y_l, p_l)
    auc_gh = PAA.compute_roc_auc(y_l, gh_l)
    ap_gh = _average_precision(y_l, gh_l)

    # Breakdown of Core-5 predictions on ALL 65 new runs (even unlabeled)
    by_model = {}
    for r in ext_rows:
        m = r["model_family"] or "unknown"
        by_model.setdefault(m, []).append(r)

    model_summary = {}
    for m, rs in sorted(by_model.items()):
        probs = [r["p_accel_core5"] for r in rs]
        ghs = [r["guild_hall_staffed_per_agent"] for r in rs]
        n_pos = sum(1 for r in rs if r["label_accel"] == 1)
        n_lab = sum(1 for r in rs if r["label_accel"] in (0, 1))
        model_summary[m] = {
            "n_total": len(rs),
            "n_labeled": n_lab,
            "n_accel_pos": n_pos,
            "n_pred_ge_0.5": sum(1 for p in probs if p >= 0.5),
            "mean_p_accel": round(sum(probs) / len(probs), 4),
            "max_p_accel": round(max(probs), 4),
            "mean_gh_staffed_per_agent": round(sum(ghs) / len(ghs), 2),
        }

    # Notable predictions (Opus 5.6, Astra 6.3, or p >= 0.5)
    notable = [
        {k: r[k] for k in ("run_id", "model_family", "n_agents", "p_accel_core5", "guild_hall_staffed_per_agent", "d400_multiple", "accel_ratio", "label_accel", "param_dynamic_build_flag")}
        for r in ext_rows
        if r["model_family"] in ("Claude Opus 5.6", "GPT-6.3 Astra") or r["p_accel_core5"] >= 0.5
    ]

    summary = {
        "train_n": len(train_runs),
        "train_pos": sum(y_train),
        "core5_features": core5,
        "external_new_runs_total": len(ext_rows),
        "external_labeled_n": len(labeled),
        "external_labeled_pos": sum(y_l),
        "external_labeled_neg": len(y_l) - sum(y_l),
        "core5_metrics": {
            "roc_auc": round(auc_core5, 4) if auc_core5 is not None else None,
            "avg_precision": round(ap_core5, 4) if ap_core5 is not None else None,
            "at_0.5": _metrics_at_threshold(y_l, p_l, 0.5),
        },
        "guild_hall_staffed_baseline": {
            "roc_auc": round(auc_gh, 4) if auc_gh is not None else None,
            "avg_precision": round(ap_gh, 4) if ap_gh is not None else None,
            "spearman_vs_p_core5_all65": PAA.spearman_rho(
                [float(r["guild_hall_staffed_per_agent"]) for r in ext_rows],
                [float(r["p_accel_core5"]) for r in ext_rows],
            ),
        },
        "by_model": model_summary,
        "notable_runs": notable,
        "runtime_s": round(time.time() - t0, 2),
    }
    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\nEXTERNAL VALIDATION SUMMARY:", json.dumps({k: v for k, v in summary.items() if k != "notable_runs"}, indent=2))
    print("\nNOTABLE RUNS:")
    for nr in notable:
        print(" ", nr)


if __name__ == "__main__":
    main()
