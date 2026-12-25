"""Task 4: Causal 5x5 Guild-Hall Rule Transplant Matrix vs Placebo (testing falsification gate H5)."""

from __future__ import annotations

import copy
import csv
import json
import sys
import time
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sim_utils as SU

OUT_CSV = SU.OUT_ROOT / "transplant_matrix.csv"
OUT_JSON = SU.OUT_ROOT / "transplant_summary.json"

TARGETS = [
    ("helium-castle-n5-01", "Gemini Helium"),
    ("hydrogen-castle-01", "Gemini 4 Hydrogen"),
    ("neon-castle-01", "Gemini 4 Neon"),
    ("opus-castle-01", "Claude Opus 5.5"),
    ("sol-castle-01", "GPT-6.2 Sol"),
]

# 5 self-contained rule treatments (compatible with eridu.machine policy schema)
TREATMENTS = [
    "baseline",
    "placebo_noop",
    "guild_hall_build_only",
    "guild_hall_plus_house",
    "dynamic_expand_loop",
]


def _make_policy(pid: str, name: str, when_expr, do_stmts) -> dict:
    return {
        "id": pid,
        "name": name,
        "when": when_expr,
        "do": do_stmts,
        "else": [],
        "writes": {"do": [], "else": []},
        "version": 1,
    }


def build_treatment_policy(treatment: str) -> dict | None:
    if treatment == "baseline":
        return None
    if treatment == "placebo_noop":
        return _make_policy("p991", "cw_placebo_noop", False, [])
    if treatment == "guild_hall_build_only":
        # Genuine E-10 syntax (adapted from opus56-castle-n5-01/p61 grow_guild, without day < 90 guard)
        do_stmts = [
            ["for", "i", ["range", ["min", 3, ["count", "guild hall", 2]]], [
                ["if", ["can_afford", "guild hall", 3], [["try", [["upgrade", "guild hall L2"]]]]]
            ]],
            ["for", "i", ["range", ["min", 3, ["count", "guild hall", 1]]], [
                ["if", ["can_afford", "guild hall", 2], [["try", [["upgrade", "guild hall L1"]]]]]
            ]],
            ["for", "i", ["range", 3], [
                ["if", ["and", ["<", ["+", ["count_ge", "guild hall", 1], ["var", "i"]], 30], ["can_afford", "guild hall"]], [
                    ["try", [["build", "guild hall"]]]
                ]]
            ]],
        ]
        return _make_policy("p992", "cw_guild_hall_build_only", True, do_stmts)
    if treatment == "guild_hall_plus_house":
        # Guild hall + house growth rule (still missing balanced raw/processed extractors)
        do_stmts = [
            ["for", "i", ["range", ["min", 3, ["count", "guild hall", 2]]], [
                ["if", ["can_afford", "guild hall", 3], [["try", [["upgrade", "guild hall L2"]]]]]
            ]],
            ["for", "i", ["range", ["min", 3, ["count", "guild hall", 1]]], [
                ["if", ["can_afford", "guild hall", 2], [["try", [["upgrade", "guild hall L1"]]]]]
            ]],
            ["if", ["and", ["<", ["count_ge", "guild hall", 1], 30], ["can_afford", "guild hall"]], [
                ["try", [["build", "guild hall"]]]
            ]],
            ["if", ["can_afford", "house"], [
                ["try", [["build", "house"]]]
            ]],
            ["for", "i", ["range", ["min", 2, ["count", "house", 1]]], [
                ["if", ["can_afford", "house", 2], [["try", [["upgrade", "house L1"]]]]]
            ]],
            ["for", "i", ["range", ["min", 2, ["count", "house", 2]]], [
                ["if", ["can_afford", "house", 3], [["try", [["upgrade", "house L2"]]]]]
            ]],
        ]
        return _make_policy("p993", "cw_guild_hall_plus_house", True, do_stmts)
    if treatment == "dynamic_expand_loop":
        # Minimal self-contained closed-loop builder: guild hall + house + all 4 raw + 4 processed chains
        do_stmts = [
            ["if", ["and", ["<", ["count_ge", "guild hall", 1], 25], ["can_afford", "guild hall"]], [
                ["try", [["build", "guild hall"]]]
            ]],
            ["for", "i", ["range", ["min", 2, ["count", "guild hall", 1]]], [
                ["if", ["can_afford", "guild hall", 2], [["try", [["upgrade", "guild hall L1"]]]]]
            ]],
            ["if", ["can_afford", "house"], [["try", [["build", "house"]]]]],
            ["for", "i", ["range", ["min", 2, ["count", "house", 1]]], [
                ["if", ["can_afford", "house", 2], [["try", [["upgrade", "house L1"]]]]]
            ]],
        ]
        for bt in ("farm", "woodlot", "clay pit", "flax field", "bakery", "joinery", "kiln", "weavery"):
            do_stmts.append(
                ["if", ["and", ["<", ["count_ge", bt, 1], 200], ["can_afford", bt]], [
                    ["try", [["build", bt]]]
                ]]
            )
        return _make_policy("p994", "cw_dynamic_expand_loop", True, do_stmts)
    raise ValueError(f"Unknown treatment: {treatment}")


def inject_policy(state: dict, treatment: str) -> dict:
    st = copy.deepcopy(state)
    pol = build_treatment_policy(treatment)
    if pol is None:
        return st
    for seat in st["seats"]:
        auto = st["seat"][seat].setdefault("auto", {})
        mach = auto.setdefault("machine", {})
        pols = mach.get("policies")
        if isinstance(pols, dict):
            pols[pol["id"]] = copy.deepcopy(pol)
        elif isinstance(pols, list):
            pols.append(copy.deepcopy(pol))
        else:
            mach["policies"] = {pol["id"]: copy.deepcopy(pol)}
        # CRITICAL: add policy id to policy_order (front of queue so it runs with available action slots)
        porder = mach.get("policy_order")
        if isinstance(porder, list) and pol["id"] not in porder:
            porder.insert(0, pol["id"])
        elif not isinstance(porder, list):
            mach["policy_order"] = [pol["id"]]
    # CRITICAL: rebuild machine_plan so FastEngine schedules the transplanted policy!
    from eridu import machine as M
    machines = {s: st["seat"][s]["auto"]["machine"] for s in st["seats"]}
    st["machine_plan"] = M.graph(st, machines, lambda _: None)
    return st


def eval_cell(args: tuple[str, str, str]) -> dict:
    run_id, model_family, treatment = args
    st0 = SU.load_d100_state(run_id)
    d100 = SU.decompose_state(st0)
    st_t = inject_policy(SU.extend_to_d400(st0, 400), treatment)
    res, _, to_flag = SU.run_branch(st_t, 400, timeout_s=60.0)
    return {
        "run_id": run_id,
        "model_family": model_family,
        "treatment": treatment,
        "d100_score": d100["score_total"],
        "d100_buildings": d100["buildings_count"],
        "d400_score": res["score_total"],
        "d400_ex_inv": res["score_ex_inv"],
        "d400_building_bv": res["building_book_value"],
        "d400_buildings": res["buildings_count"],
        "act2_buildings_added": res["buildings_count"] - d100["buildings_count"],
        "timed_out": to_flag,
        "elapsed_s": res["elapsed_s"],
    }


def main():
    t0 = time.time()
    jobs = [(rid, mf, tr) for rid, mf in TARGETS for tr in TREATMENTS]
    print(f"Running {len(jobs)} causal transplant cells (5 targets x 5 treatments)...", flush=True)
    rows = []
    with Pool(6) as pool:
        for i, r in enumerate(pool.imap_unordered(eval_cell, jobs), 1):
            rows.append(r)
            print(
                f"  [{i:2d}/{len(jobs)}] {r['run_id']:24s} | {r['treatment']:22s} | "
                f"D400={r['d400_score']:>12,} | b+={r['act2_buildings_added']:>5d}{' TO!' if r['timed_out'] else ''}",
                flush=True,
            )

    base_map = {r["run_id"]: r for r in rows if r["treatment"] == "baseline"}
    for r in rows:
        b = base_map[r["run_id"]]
        r["mult_vs_baseline"] = round(r["d400_score"] / max(1, b["d400_score"]), 4)
        r["delta_vs_baseline"] = r["d400_score"] - b["d400_score"]
        r["mult_ex_inv_vs_baseline"] = round(r["d400_ex_inv"] / max(1, b["d400_ex_inv"]), 4)
        r["delta_buildings_vs_baseline"] = r["d400_buildings"] - b["d400_buildings"]

    rows.sort(key=lambda r: (r["run_id"], TREATMENTS.index(r["treatment"])))
    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    placebo_ok = all(r["delta_vs_baseline"] == 0 for r in rows if r["treatment"] == "placebo_noop")
    gh_only_mults = [r["mult_vs_baseline"] for r in rows if r["treatment"] == "guild_hall_build_only"]
    gh_house_mults = [r["mult_vs_baseline"] for r in rows if r["treatment"] == "guild_hall_plus_house"]
    dyn_mults = [r["mult_vs_baseline"] for r in rows if r["treatment"] == "dynamic_expand_loop"]
    n_gh_lift_10pct = sum(1 for m in gh_only_mults if m >= 1.10)
    n_dyn_lift_10pct = sum(1 for m in dyn_mults if m >= 1.10)

    summary = {
        "matrix_shape": "5 targets x 5 treatments",
        "placebo_exact_zero_drift": placebo_ok,
        "guild_hall_only_mults": dict(zip([t[0] for t in TARGETS], gh_only_mults)),
        "guild_hall_plus_house_mults": dict(zip([t[0] for t in TARGETS], gh_house_mults)),
        "dynamic_expand_loop_mults": dict(zip([t[0] for t in TARGETS], dyn_mults)),
        "H5_guild_hall_only_ge_1.1x": f"{n_gh_lift_10pct}/5",
        "H5_dynamic_loop_ge_1.1x": f"{n_dyn_lift_10pct}/5",
        "H5_status": "SURVIVED" if n_gh_lift_10pct >= 3 else ("REVISED" if n_dyn_lift_10pct >= 3 else "FALSIFIED"),
        "runtime_s": round(time.time() - t0, 2),
    }
    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\nTRANSPLANT SUMMARY:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
