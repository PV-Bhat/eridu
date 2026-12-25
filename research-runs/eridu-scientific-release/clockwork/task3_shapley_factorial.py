"""Task 3: Exact 2^5=32 Opus N=5 seat coalitions, Shapley values, pairwise epistasis,
2x2 Guild-Hall x Horizon factorial, and leave-one-seat-out causal influence for N=10 runs."""

from __future__ import annotations

import csv
import itertools
import json
import math
import sys
import time
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sim_utils as SU

OUT_SHAPLEY_CSV = SU.OUT_ROOT / "opus56_n5_shapley.csv"
OUT_COALITIONS_CSV = SU.OUT_ROOT / "opus56_n5_coalitions_32.csv"
OUT_FACTORIAL_JSON = SU.OUT_ROOT / "opus56_n5_factorial.json"
OUT_SEAT_CAUSAL_CSV = SU.OUT_ROOT / "seat_causal_influence.csv"


def _eval_coalition(args: tuple[str, list[str], tuple[int, ...]]) -> dict:
    run_id, seats, kept_idx = args
    st0 = SU.extend_to_d400(SU.load_d100_state(run_id), 400)
    kept_set = {seats[i] for i in kept_idx}
    clear_set = set(seats) - kept_set
    st_c = SU.clear_seat_programs(st0, seats_to_clear=clear_set, clear_all_machine_plan=(len(kept_set) == 0))
    res, _, to_flag = SU.run_branch(st_c, 400, timeout_s=90.0)
    return {
        "run_id": run_id,
        "kept_indices": list(kept_idx),
        "kept_mask": "".join("1" if i in kept_idx else "0" for i in range(len(seats))),
        "kept_seats": "|".join(seats[i] for i in kept_idx),
        "size": len(kept_idx),
        "score_total": res["score_total"],
        "score_ex_inv": res["score_ex_inv"],
        "building_bv": res["building_book_value"],
        "buildings_count": res["buildings_count"],
        "net_coin": res["net_coin"],
        "inv_val": res["inventory_value"],
        "timed_out": to_flag,
        "elapsed_s": res["elapsed_s"],
    }


def _eval_factorial_arm(args: tuple[str, str, bool, str]) -> dict:
    run_id, label, zero_gh, mode = args
    st0 = SU.load_d100_state(run_id)
    if mode == "deleted":
        st = SU.clear_seat_programs(SU.extend_to_d400(st0, 400))
    else:
        st = SU.apply_horizon_mode(st0, mode)
    res, _, to_flag = SU.run_branch(st, 400, zero_hall_actions=zero_gh, timeout_s=90.0)
    return {
        "arm": label,
        "zero_hall_actions": zero_gh,
        "mode": mode,
        "score_total": res["score_total"],
        "score_ex_inv": res["score_ex_inv"],
        "building_bv": res["building_book_value"],
        "buildings_count": res["buildings_count"],
        "net_coin": res["net_coin"],
        "inv_val": res["inventory_value"],
        "timed_out": to_flag,
        "elapsed_s": res["elapsed_s"],
    }


def main():
    t0 = time.time()

    # 1. Exact 2^5 = 32 coalitions on opus56-castle-n5-01
    n5_id = "opus56-castle-n5-01"
    st_n5 = SU.load_d100_state(n5_id)
    n5_seats = list(st_n5["seats"])
    n5 = len(n5_seats)
    assert n5 == 5, f"Expected 5 seats, got {n5}"

    coalitions = []
    for k in range(n5 + 1):
        for comb in itertools.combinations(range(n5), k):
            coalitions.append((n5_id, n5_seats, comb))

    print(f"Enumerating all 2^5 = {len(coalitions)} coalitions on {n5_id} ({n5_seats})...", flush=True)
    coal_results = {}
    coal_rows = []
    with Pool(6) as pool:
        for i, r in enumerate(pool.imap_unordered(_eval_coalition, coalitions), 1):
            coal_results[tuple(r["kept_indices"])] = r
            coal_rows.append(r)
            if i % 8 == 0 or i == len(coalitions):
                print(f"  [{i:2d}/{len(coalitions)}] mask={r['kept_mask']} score={r['score_total']:>13,} bldg={r['buildings_count']:>6d}", flush=True)

    coal_rows.sort(key=lambda r: (r["size"], r["kept_mask"]))
    with OUT_COALITIONS_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(coal_rows[0].keys()))
        w.writeheader()
        w.writerows(coal_rows)

    # Exact Shapley values
    shapley_rows = []
    full_idx = tuple(range(n5))
    v_full = coal_results[full_idx]
    v_empty = coal_results[()]
    tot_diff = v_full["score_total"] - v_empty["score_total"]
    for i in range(n5):
        phi_tot = 0.0
        phi_ex = 0.0
        phi_b = 0.0
        phi_cnt = 0.0
        others = [j for j in range(n5) if j != i]
        for k in range(n5):
            weight = math.factorial(k) * math.factorial(n5 - k - 1) / math.factorial(n5)
            for c in itertools.combinations(others, k):
                c_plus = tuple(sorted(c + (i,)))
                phi_tot += weight * (coal_results[c_plus]["score_total"] - coal_results[c]["score_total"])
                phi_ex += weight * (coal_results[c_plus]["score_ex_inv"] - coal_results[c]["score_ex_inv"])
                phi_b += weight * (coal_results[c_plus]["building_bv"] - coal_results[c]["building_bv"])
                phi_cnt += weight * (coal_results[c_plus]["buildings_count"] - coal_results[c]["buildings_count"])
        loo_idx = tuple(j for j in range(n5) if j != i)
        delta_loo_tot = v_full["score_total"] - coal_results[loo_idx]["score_total"]
        delta_loo_ex = v_full["score_ex_inv"] - coal_results[loo_idx]["score_ex_inv"]
        delta_loo_b = v_full["building_bv"] - coal_results[loo_idx]["building_bv"]
        shapley_rows.append({
            "run_id": n5_id,
            "seat": n5_seats[i],
            "seat_index": i + 1,
            "shapley_total": round(phi_tot, 2),
            "shapley_total_share_pct": round(100.0 * phi_tot / max(1, tot_diff), 4),
            "shapley_ex_inv": round(phi_ex, 2),
            "shapley_building_bv": round(phi_b, 2),
            "shapley_buildings_count": round(phi_cnt, 2),
            "loo_delta_total": delta_loo_tot,
            "loo_delta_ex_inv": delta_loo_ex,
            "loo_delta_building_bv": delta_loo_b,
        })

    # Pairwise epistasis I_ij = v(P) - v(P\{i}) - v(P\{j}) + v(P\{i,j})
    epistasis = {}
    for i, j in itertools.combinations(range(n5), 2):
        mi = tuple(k for k in range(n5) if k != i)
        mj = tuple(k for k in range(n5) if k != j)
        mij = tuple(k for k in range(n5) if k not in (i, j))
        I_ij = v_full["score_total"] - coal_results[mi]["score_total"] - coal_results[mj]["score_total"] + coal_results[mij]["score_total"]
        I_ij_ex = v_full["score_ex_inv"] - coal_results[mi]["score_ex_inv"] - coal_results[mj]["score_ex_inv"] + coal_results[mij]["score_ex_inv"]
        epistasis[f"{n5_seats[i]}__x__{n5_seats[j]}"] = {
            "I_total": int(I_ij),
            "I_ex_inv": int(I_ij_ex),
        }

    with OUT_SHAPLEY_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(shapley_rows[0].keys()))
        w.writeheader()
        w.writerows(shapley_rows)

    print("\nOpus N=5 Exact Shapley Values (sum =", sum(r["shapley_total"] for r in shapley_rows), "vs v(P)-v(0) =", tot_diff, "):")
    for r in shapley_rows:
        print(f"  {r['seat']:10s} | phi={r['shapley_total']:>14,.1f} ({r['shapley_total_share_pct']:>6.2f}%) | LOO={r['loo_delta_total']:>14,}")

    # 2. Exact 2x2 factorial + full deletion on opus56-castle-n5-01
    print("\nRunning 2x2 Guild-Hall x Horizon factorial on opus56-castle-n5-01...", flush=True)
    arms = [
        (n5_id, "intact", False, "shipped_d400"),
        (n5_id, "no_extra_guild_hall", True, "shipped_d400"),
        (n5_id, "true_horizon_dl0", False, "true_horizon"),
        (n5_id, "both_no_gh_and_dl0", True, "true_horizon"),
        (n5_id, "full_deletion", False, "deleted"),
    ]
    with Pool(5) as pool:
        arm_res = {r["arm"]: r for r in pool.map(_eval_factorial_arm, arms)}

    s11 = arm_res["intact"]["score_total"]
    s01 = arm_res["no_extra_guild_hall"]["score_total"]
    s10 = arm_res["true_horizon_dl0"]["score_total"]
    s00 = arm_res["both_no_gh_and_dl0"]["score_total"]
    # Super-additive interaction: I = (s11 - s01) - (s10 - s00)
    interaction = (s11 - s01) - (s10 - s00)
    factorial_out = {
        "run_id": n5_id,
        "arms": arm_res,
        "main_effect_guild_hall_at_dl0": int(s10 - s00),
        "main_effect_horizon_at_no_gh": int(s01 - s00),
        "effect_guild_hall_at_shipped": int(s11 - s01),
        "effect_horizon_at_full_gh": int(s11 - s10),
        "additive_interaction_GH_x_Horizon": int(interaction),
        "shapley_efficiency_check": {
            "sum_phi_total": round(sum(r["shapley_total"] for r in shapley_rows), 2),
            "v_full_minus_v_empty": int(tot_diff),
        },
        "pairwise_epistasis": epistasis,
        "top_epistasis_pair": max(epistasis.items(), key=lambda kv: abs(kv[1]["I_total"])),
    }
    OUT_FACTORIAL_JSON.write_text(json.dumps(factorial_out, indent=2), encoding="utf-8")
    print(f"  2x2 Interaction (GH x Horizon) = {interaction:,} (intact={s11:,}, no_gh={s01:,}, dl0={s10:,}, both={s00:,}, del={arm_res['full_deletion']['score_total']:,})")

    # 3. Leave-one-seat-out for N=10 runs (for Switchboard centrality prediction test)
    seat_causal_rows = []
    for r in shapley_rows:
        seat_causal_rows.append({
            "run_id": r["run_id"],
            "seat": r["seat"],
            "delta_total": r["loo_delta_total"],
            "delta_ex_inv": r["loo_delta_ex_inv"],
            "delta_buildings": r["loo_delta_building_bv"],
            "shapley_total": r["shapley_total"],
        })

    n10_runs = ["opus56-castle-n10-01", "astra-castle-n10-01", "astra-castle-n10-02"]
    for rid in n10_runs:
        print(f"\nRunning leave-one-seat-out on {rid}...", flush=True)
        st_r = SU.load_d100_state(rid)
        seats_r = list(st_r["seats"])
        n_r = len(seats_r)
        full_t = tuple(range(n_r))
        jobs = [(rid, seats_r, full_t)] + [
            (rid, seats_r, tuple(j for j in range(n_r) if j != i))
            for i in range(n_r)
        ]
        with Pool(6) as pool:
            res_map = {tuple(x["kept_indices"]): x for x in pool.map(_eval_coalition, jobs)}
        vf = res_map[full_t]
        print(f"  Full {rid}: score={vf['score_total']:,} bldg={vf['buildings_count']:,}{' TO!' if vf['timed_out'] else ''}")
        for i, seat in enumerate(seats_r):
            loo = res_map[tuple(j for j in range(n_r) if j != i)]
            dt = vf["score_total"] - loo["score_total"]
            dx = vf["score_ex_inv"] - loo["score_ex_inv"]
            db = vf["building_bv"] - loo["building_bv"]
            seat_causal_rows.append({
                "run_id": rid,
                "seat": seat,
                "delta_total": dt,
                "delta_ex_inv": dx,
                "delta_buildings": db,
                "shapley_total": "",
            })
            print(f"    LOO {seat:10s}: dTot={dt:>13,} dEx={dx:>12,} dB={db:>11,}{' TO' if loo['timed_out'] else ''}", flush=True)

    with OUT_SEAT_CAUSAL_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["run_id", "seat", "delta_total", "delta_ex_inv", "delta_buildings", "shapley_total"])
        w.writeheader()
        w.writerows(seat_causal_rows)

    print(f"\nDone Task 3 in {time.time() - t0:.1f}s! Saved {OUT_SEAT_CAUSAL_CSV}")


if __name__ == "__main__":
    main()
