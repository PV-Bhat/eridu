"""Zero-LLM-cost canonical 3-way Act II backfill (Days 101->400) for tomorrow's release.

Uses `research-runs/eridu-scientific-release/clockwork/sim_utils.py` (exact FastEngine,
`apply_horizon_mode`, `clear_seat_programs`, `run_branch`, `decompose_state`) across all
27 newly completed runs (12 Gemini Policy-Only + 8 Claude Opus 5.6 + 7 GPT-6.3 Astra).
Writes `docs/analysis/act2_3way_backfill_2026_12_27.json`.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
CLOCKWORK = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork"
if str(CLOCKWORK) not in sys.path:
    sys.path.insert(0, str(CLOCKWORK))

import sim_utils as SU  # noqa: E402

TARGETS = [
    # 12 Policy-Only completed runs
    "helium-policyonly-solo-01",
    "helium-policyonly-n10-01",
    "helium-policyonly-n10-02",
    "helium-policyonly-n20-01",
    "helium-policyonly-n20-02",
    "hydrogen-policyonly-solo-01",
    "hydrogen-policyonly-n10-01",
    "hydrogen-policyonly-n10-02",
    "hydrogen-policyonly-n20-01",
    "hydrogen-policyonly-n20-02",
    "neon-policyonly-n10-01",
    "neon-policyonly-n20-01",
    # 8 Opus 5.6 runs missing machine_only.json
    "opus56-castle-solo-01-a",
    "opus56-castle-solo-02-a",
    "opus56-castle-n3-01",
    "opus56-castle-n5-01",
    "opus56-castle-n5-02",
    "opus56-castle-n10-01",
    "opus56-castle-n10-02",
    "opus56-castle-n20-02",
    # 7 Astra 6.3 runs
    "astra63-castle-solo-01",
    "astra63-castle-n2-01",
    "astra63-castle-n3-01",
    "astra63-castle-n5-01",
    "astra63-castle-n10-01",
    "astra63-contrib-solo-01-a",
    "astra63-contrib-n10-01",
]


def main() -> None:
    out_path = ROOT / "docs" / "analysis" / "act2_3way_backfill_2026_12_27.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    results = {}
    if out_path.exists():
        try:
            old = json.loads(out_path.read_text(encoding="utf-8"))
            results = {k: v for k, v in old.items() if v.get("ok")}
        except Exception:
            results = {}

    for run_id in TARGETS:
        if run_id in results and results[run_id].get("ok"):
            print(f"[skip] {run_id}", flush=True)
            continue
        t0 = time.time()
        try:
            st100 = SU.load_d100_state(run_id)
            d100_dec = SU.decompose_state(st100)
            d100 = d100_dec["score_total"]

            ship_res, _, ship_to = SU.run_branch(
                SU.apply_horizon_mode(st100, "shipped_d400"),
                400,
                record_days=(150, 200, 300, 400),
                timeout_s=240.0,
            )
            true_res, _, true_to = SU.run_branch(
                SU.apply_horizon_mode(st100, "true_horizon"),
                400,
                record_days=(200, 400),
                timeout_s=240.0,
            )
            del_res, _, del_to = SU.run_branch(
                SU.extend_to_d400(SU.clear_seat_programs(st100), 400),
                400,
                timeout_s=240.0,
            )

            ship_s = ship_res["score_total"]
            true_s = true_res["score_total"]
            del_s = del_res["score_total"]

            # 3-way decomposition matching Paper v2 / Clockwork:
            #   dB = building_book_value delta (true_horizon vs deleted)
            #   dC = net_coin delta (true_horizon vs deleted)
            #   dI = inventory_value delta (true_horizon vs deleted)
            row = {
                "ok": not (ship_to or true_to or del_to),
                "timed_out": {"shipped": ship_to, "true_horizon": true_to, "deleted": del_to},
                "n_seats": len(st100.get("seats", [])),
                "d100": d100_dec,
                "shipped_d400": ship_res,
                "true_horizon_d400": true_res,
                "program_deleted_d400": del_res,
                "delta_true_vs_deleted": {
                    "score": true_s - del_s,
                    "dB_buildings": true_res["building_book_value"] - del_res["building_book_value"],
                    "dC_coin": true_res["net_coin"] - del_res["net_coin"],
                    "dI_inventory": true_res["inventory_value"] - del_res["inventory_value"],
                },
                "calendar_extension_delta": ship_s - true_s,
                "calendar_drop_pct": round(100.0 * (ship_s - true_s) / ship_s, 2) if ship_s else 0.0,
                "elapsed_sec": round(time.time() - t0, 2),
            }
            results[run_id] = row
            out_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
            print(
                f"[act2] {run_id:30s} d100={d100:>10,} ship400={ship_s:>12,} "
                f"trueH={true_s:>12,} del400={del_s:>12,} calDrop={row['calendar_drop_pct']:>5.1f}% ({row['elapsed_sec']}s)",
                flush=True,
            )
        except Exception as exc:
            results[run_id] = {"ok": False, "error": str(exc)}
            out_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
            print(f"[act2] ERROR {run_id}: {exc}", flush=True)

    ok_n = sum(1 for v in results.values() if v.get("ok"))
    print(f"ACT II 3-WAY BACKFILL DONE: {ok_n}/{len(TARGETS)} ok", flush=True)


if __name__ == "__main__":
    main()
