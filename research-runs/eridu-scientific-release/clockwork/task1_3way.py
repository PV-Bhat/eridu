"""Task 1: Reproduce all 31 new intact/deleted pairs (62 branches) & 3-way accounting decomposition."""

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
OUT_CSV = SU.OUT_ROOT / "act2_3way_decomposition.csv"
OUT_JSON = SU.OUT_ROOT / "act2_3way_summary.json"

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

CONTROLS = [
    "astra63-contrib-solo-01-a",
    "astra63-contrib-n10-01",
    "opus-castle-n10-01",
    "opus-castle-n5-01",
    "opus-solo-01-a",
    "hydrogen-castle-n10-01",
    "neon-castle-n10-01",
    "neon-solo-01-b",
    "fable-castle-01",
    "terra-castle-02",
]


def _safe_div(num: float, den: float) -> float | None:
    if den == 0:
        return None
    return num / den


def process_run(args: tuple[str, dict, str]) -> dict:
    run_id, meta, cohort = args
    st0 = SU.load_d100_state(run_id)
    d100 = SU.decompose_state(st0)

    # Use slightly longer timeout for huge N=20 cities, shorter for normal runs
    timeout = 90.0 if (meta.get("n_agents") or 1) >= 20 else 60.0
    intact, _, to_i = SU.run_branch(SU.extend_to_d400(st0, 400), 400, timeout_s=timeout)
    deleted, _, to_d = SU.run_branch(SU.clear_seat_programs(SU.extend_to_d400(st0, 400)), 400, timeout_s=timeout)

    # Check exact match against act2_exact_d400.json if present
    ref_path = SU.RUNS_ROOT / run_id / "act2_exact_d400.json"
    exact_match_intact = None
    exact_match_deleted = None
    if ref_path.exists():
        ref = json.loads(ref_path.read_text(encoding="utf-8"))
        exact_match_intact = (intact["score_total"] == ref["intact"]["score_total"]) and not to_i
        exact_match_deleted = (deleted["score_total"] == ref["program_deleted"]["score_total"]) and not to_d

    ds = intact["score_total"] - deleted["score_total"]
    ds_ex = intact["score_ex_inv"] - deleted["score_ex_inv"]
    db = intact["building_book_value"] - deleted["building_book_value"]
    dc = intact["net_coin"] - deleted["net_coin"]
    di = intact["inventory_value"] - deleted["inventory_value"]
    db_cnt = intact["buildings_count"] - deleted["buildings_count"]

    g_post = intact["score_total"] - d100["score_total"]
    g_post_ex = intact["score_ex_inv"] - d100["score_ex_inv"]
    g_post_b = intact["building_book_value"] - d100["building_book_value"]

    iva_gain = _safe_div(ds, g_post)
    iva_total = _safe_div(ds, intact["score_total"])
    iva_ex_inv_gain = _safe_div(ds_ex, g_post_ex)
    iva_buildings = _safe_div(db, max(1, g_post_b))

    classification = SU.classify_3way(db, dc, di, ds, iva_gain)
    # Also note strict count-based vs book-value-based liquidation
    if db_cnt == 0 and dc > 0 and di < 0 and ds >= 0:
        count_class = "Zero-New-Build Liquidation/Upgrade"
    elif db_cnt == 0 and dc > 0 and di < 0 and ds < 0:
        count_class = "Value-Destroying Zero-New-Build"
    elif db_cnt > 0:
        count_class = "Horizon-Terminated" if (iva_gain is not None and iva_gain < 0.01) else "New-Build Expansion"
    else:
        count_class = classification

    return {
        "run_id": run_id,
        "cohort": cohort,
        "model_family": meta.get("model_family"),
        "framing": meta.get("framing"),
        "n_agents": meta.get("n_agents"),
        "seed": meta.get("seed"),
        "d100_score": d100["score_total"],
        "d100_ex_inv": d100["score_ex_inv"],
        "d100_building_bv": d100["building_book_value"],
        "d100_buildings_count": d100["buildings_count"],
        "intact_day": intact["day"],
        "deleted_day": deleted["day"],
        "timed_out": bool(to_i or to_d),
        "intact_score": intact["score_total"],
        "intact_ex_inv": intact["score_ex_inv"],
        "intact_building_bv": intact["building_book_value"],
        "intact_net_coin": intact["net_coin"],
        "intact_inv_val": intact["inventory_value"],
        "intact_buildings_count": intact["buildings_count"],
        "deleted_score": deleted["score_total"],
        "deleted_ex_inv": deleted["score_ex_inv"],
        "deleted_building_bv": deleted["building_book_value"],
        "deleted_net_coin": deleted["net_coin"],
        "deleted_inv_val": deleted["inventory_value"],
        "deleted_buildings_count": deleted["buildings_count"],
        "delta_s_prog": ds,
        "delta_s_ex_inv": ds_ex,
        "delta_building_bv": db,
        "delta_net_coin": dc,
        "delta_inv_val": di,
        "delta_buildings_count": db_cnt,
        "accounting_identity_ok": (db + dc + di == ds),
        "post_gain_total": g_post,
        "post_gain_ex_inv": g_post_ex,
        "iva_gain": round(iva_gain, 6) if iva_gain is not None else "",
        "iva_total": round(iva_total, 6) if iva_total is not None else "",
        "iva_ex_inv_gain": round(iva_ex_inv_gain, 6) if iva_ex_inv_gain is not None else "",
        "iva_buildings": round(iva_buildings, 6) if iva_buildings is not None else "",
        "classification_bv": classification,
        "classification_count": count_class,
        "exact_match_intact": exact_match_intact if exact_match_intact is not None else "",
        "exact_match_deleted": exact_match_deleted if exact_match_deleted is not None else "",
        "elapsed_s": round(intact["elapsed_s"] + deleted["elapsed_s"], 2),
    }


def main():
    t0 = time.time()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    by_id = {d["run_id"]: d for d in manifest["directories"]}

    new_31 = sorted([d["run_id"] for d in manifest["directories"] if d.get("has_act2_exact_d400")])
    tasks = []
    seen = set()
    for r in new_31:
        if r in by_id and r not in seen:
            tasks.append((r, by_id[r], "new_31_exact"))
            seen.add(r)
    for r in ACCEL_12:
        if r in by_id and r not in seen:
            tasks.append((r, by_id[r], "hist_accel_12"))
            seen.add(r)
    for r in CONTROLS:
        if r in by_id and r not in seen:
            tasks.append((r, by_id[r], "frontier_control"))
            seen.add(r)

    print(f"Running {len(tasks)} intact/deleted pairs ({len(tasks)*2} branches) across 6 workers...", flush=True)
    rows = []
    with Pool(6) as pool:
        for i, row in enumerate(pool.imap_unordered(process_run, tasks), 1):
            rows.append(row)
            print(
                f"  [{i:2d}/{len(tasks)}] {row['run_id']:28s} | {row['cohort']:16s} | "
                f"dS={row['delta_s_prog']:>12,} | dB={row['delta_building_bv']:>11,} | "
                f"dC={row['delta_net_coin']:>11,} | dI={row['delta_inv_val']:>12,} | "
                f"dCnt={row['delta_buildings_count']:>6d} | match={row['exact_match_intact']}/{row['exact_match_deleted']} | "
                f"{'TO' if row['timed_out'] else 'OK'} {row['elapsed_s']}s",
                flush=True,
            )

    rows.sort(key=lambda r: (r["cohort"], r["model_family"] or "", r["run_id"]))
    fieldnames = list(rows[0].keys())
    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)

    new_rows = [r for r in rows if r["cohort"] == "new_31_exact"]
    n_match_i = sum(1 for r in new_rows if r["exact_match_intact"] is True)
    n_match_d = sum(1 for r in new_rows if r["exact_match_deleted"] is True)
    n_acct = sum(1 for r in rows if r["accounting_identity_ok"] is True)
    n_to = sum(1 for r in rows if r["timed_out"])
    summary = {
        "total_runs": len(rows),
        "new_31_count": len(new_rows),
        "exact_match_intact_31": f"{n_match_i}/{len(new_rows)}",
        "exact_match_deleted_31": f"{n_match_d}/{len(new_rows)}",
        "accounting_identity_ok": f"{n_acct}/{len(rows)}",
        "timed_out_count": n_to,
        "timed_out_runs": [r["run_id"] for r in rows if r["timed_out"]],
        "runtime_s": round(time.time() - t0, 2),
    }
    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\nSUMMARY:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
