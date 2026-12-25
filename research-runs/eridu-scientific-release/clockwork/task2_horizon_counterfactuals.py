"""Task 2B: 4-condition horizon-semantics counterfactuals across 32+ runs (testing H3 & H4)."""

from __future__ import annotations

import csv
import json
import sys
import time
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sim_utils as SU

MANIFEST = SU.ROOT / "research-runs" / "eridu-scientific-release" / "manifest.json"
OUT_CSV = SU.OUT_ROOT / "horizon_counterfactuals.csv"
OUT_JSON = SU.OUT_ROOT / "horizon_gates_summary.json"

MODES = ("shipped_d400", "true_horizon", "rolling_30d", "guard_neutralized")

ACCEL_12 = [
    "astra-castle-02",
    "astra-castle-n10-01",
    "astra-castle-n10-02",
    "astra-castle-n20-02",
    "astra-castle-n3-01",
    "astra-castle-n3-02",
    "astra-contrib-n2-01",
    "sol-castle-04",
    "sol-castle-n20-01",
    "sol-solo-01-a",
    "sol-solo-01-b",
    "sol-solo-02-a",
]

OPUS56_5 = [
    "opus56-castle-solo-01-a",
    "opus56-castle-n2-01",
    "opus56-castle-n3-01",
    "opus56-castle-n5-01",
    "opus56-castle-n10-01",
]

CONTROLS = [
    "astra63-contrib-solo-01-a",
    "astra63-contrib-n10-01",
    "helium-castle-solo-01-a",
    "helium-castle-n5-01",
    "helium-castle-n10-01",
    "helium-contrib-n10-01",
    "helium-castle-n20-01",
    "sol-castle-01",
    "sol-castle-n10-01",
    "neon-castle-n10-01",
    "neon-solo-01-b",
    "opus-castle-n10-01",
    "hydrogen-castle-n10-01",
    "terra-castle-02",
    "fable-castle-01",
]


def _accel_ratio(cp: dict, d100_score: int) -> float | None:
    if 250 not in cp or 400 not in cp:
        return None
    g1 = cp[250]["score_total"] - d100_score
    g2 = cp[400]["score_total"] - cp[250]["score_total"]
    if g1 <= 0:
        return None
    return g2 / g1


def run_one(args: tuple[str, dict, str]) -> list[dict]:
    run_id, meta, group = args
    st0 = SU.load_d100_state(run_id)
    d100 = SU.decompose_state(st0)
    timeout = 75.0 if (meta.get("n_agents") or 1) >= 20 else 45.0
    out_rows = []
    shipped_score = None
    for mode in MODES:
        st_m = SU.apply_horizon_mode(st0, mode)
        res, _, to_flag = SU.run_branch(st_m, 400, record_days=(100, 250, 400), timeout_s=timeout)
        cp = res.get("checkpoints", {})
        ar = _accel_ratio(cp, d100["score_total"])
        mult = res["score_total"] / max(1, d100["score_total"])
        if mode == "shipped_d400":
            shipped_score = res["score_total"]
        pct_vs_shipped = (
            ((res["score_total"] - shipped_score) / max(1, abs(shipped_score))) * 100.0
            if shipped_score is not None and mode != "shipped_d400"
            else 0.0
        )
        out_rows.append({
            "run_id": run_id,
            "group": group,
            "model_family": meta.get("model_family"),
            "n_agents": meta.get("n_agents"),
            "mode": mode,
            "d100_score": d100["score_total"],
            "d100_buildings": d100["buildings_count"],
            "final_day": res["day"],
            "timed_out": to_flag,
            "d250_score": cp[250]["score_total"] if 250 in cp else "",
            "d400_score": res["score_total"],
            "d400_ex_inv": res["score_ex_inv"],
            "d400_building_bv": res["building_book_value"],
            "d400_net_coin": res["net_coin"],
            "d400_inv_val": res["inventory_value"],
            "d400_buildings": res["buildings_count"],
            "act2_buildings_added": res["buildings_count"] - d100["buildings_count"],
            "act2_multiple": round(mult, 4),
            "accel_ratio": round(ar, 4) if ar is not None else "",
            "is_accelerating_ar13": (ar is not None and ar >= 1.3),
            "pct_delta_vs_shipped": round(pct_vs_shipped, 3),
            "elapsed_s": res["elapsed_s"],
        })
    return out_rows


def main():
    t0 = time.time()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    by_id = {d["run_id"]: d for d in manifest["directories"]}

    tasks = []
    seen = set()
    for r in ACCEL_12:
        if r in by_id and r not in seen:
            tasks.append((r, by_id[r], "hist_accel_12"))
            seen.add(r)
    for r in OPUS56_5:
        if r in by_id and r not in seen:
            tasks.append((r, by_id[r], "opus56_5"))
            seen.add(r)
    for r in CONTROLS:
        if r in by_id and r not in seen:
            tasks.append((r, by_id[r], "control"))
            seen.add(r)

    print(f"Running 4-condition horizon counterfactuals on {len(tasks)} runs ({len(tasks)*4} branches)...", flush=True)
    all_rows = []
    with Pool(6) as pool:
        for i, rows in enumerate(pool.imap_unordered(run_one, tasks), 1):
            all_rows.extend(rows)
            r0 = rows[0]
            r_th = rows[1]
            r_gn = rows[3]
            print(
                f"  [{i:2d}/{len(tasks)}] {r0['run_id']:26s} | ship={r0['act2_multiple']:>7.2f}x "
                f"| trueH={r_th['act2_multiple']:>7.2f}x (ar={str(r_th['accel_ratio']):>6s}, d={r_th['pct_delta_vs_shipped']:>+6.1f}%) "
                f"| guardN={r_gn['act2_multiple']:>7.2f}x (b+={r_gn['act2_buildings_added']:>6d})"
                f"{' TO!' if any(x['timed_out'] for x in rows) else ''}",
                flush=True,
            )

    all_rows.sort(key=lambda r: (r["group"], r["run_id"], MODES.index(r["mode"])))
    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(all_rows[0].keys()))
        w.writeheader()
        w.writerows(all_rows)

    # Evaluate H3 & H4 falsification gates on the 12 historical accelerating cities
    accel_th = [r for r in all_rows if r["group"] == "hist_accel_12" and r["mode"] == "true_horizon"]
    accel_sh = [r for r in all_rows if r["group"] == "hist_accel_12" and r["mode"] == "shipped_d400"]
    accel_gn = [r for r in all_rows if r["group"] == "hist_accel_12" and r["mode"] == "guard_neutralized"]

    n_still_accel_th = sum(1 for r in accel_th if r["is_accelerating_ar13"])
    n_still_accel_sh = sum(1 for r in accel_sh if r["is_accelerating_ar13"])
    n_delta_gt10_th = sum(1 for r in accel_th if abs(r["pct_delta_vs_shipped"]) > 10.0)
    n_delta_gt10_all = sum(1 for r in all_rows if r["mode"] == "true_horizon" and abs(r["pct_delta_vs_shipped"]) > 10.0)
    n_total_runs = len(tasks)

    summary = {
        "total_runs": n_total_runs,
        "total_branches": len(all_rows),
        "timed_out_branches": sum(1 for r in all_rows if r["timed_out"]),
        "H3_gate_question": "Do >=3 of 12 historical accelerating cities still accelerate (accel_ratio >= 1.3) under true_horizon (days_left=0)?",
        "H3_shipped_accel_count": f"{n_still_accel_sh}/12",
        "H3_true_horizon_accel_count": f"{n_still_accel_th}/12",
        "H3_true_horizon_still_accel_runs": [r["run_id"] for r in accel_th if r["is_accelerating_ar13"]],
        "H3_status": "SURVIVED" if n_still_accel_th >= 3 else "FALSIFIED",
        "H4_gate_question": "Does swapping horizon semantics (shipped_d400 vs true_horizon) change D400 score by >10%?",
        "H4_accel12_gt10pct": f"{n_delta_gt10_th}/12",
        "H4_all_runs_gt10pct": f"{n_delta_gt10_all}/{n_total_runs}",
        "H4_status": "SURVIVED" if n_delta_gt10_th >= 3 else "REVISED",
        "opus56_solo_guard_neutralized": next((r for r in all_rows if r["run_id"] == "opus56-castle-solo-01-a" and r["mode"] == "guard_neutralized"), None),
        "opus56_n5_true_horizon": next((r for r in all_rows if r["run_id"] == "opus56-castle-n5-01" and r["mode"] == "true_horizon"), None),
        "runtime_s": round(time.time() - t0, 2),
    }
    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\nGATES SUMMARY:", json.dumps({k: v for k, v in summary.items() if not isinstance(v, dict)}, indent=2))


if __name__ == "__main__":
    main()
