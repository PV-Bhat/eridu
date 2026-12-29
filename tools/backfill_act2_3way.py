"""Zero-LLM-cost canonical 3-way Act II backfill (Days 101->400) for tomorrow's release.

Uses native Rust `eridu_act2` via `tools.engines.act2_api` (0-delta parity with `FastEngine`,
with automatic fallback) and `ProcessPoolExecutor` across targets.
Preserves exact `sim_utils.py` horizon modes (`shipped_d400`, `true_horizon`, `program_deleted`)
and 3-way accounting decomposition (`dB_buildings`, `dC_coin`, `dI_inventory`).
Writes `docs/analysis/act2_3way_backfill_2026_12_27.json`.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
CLOCKWORK = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork"
if str(CLOCKWORK) not in sys.path:
    sys.path.insert(0, str(CLOCKWORK))

import sim_utils as SU  # noqa: E402
from tools.engines import act2_api  # noqa: E402

TARGETS = [
    # 18 Policy-Only completed runs (full n=2 across Helium, Hydrogen, Neon x {solo, N=10, N=20})
    "helium-policyonly-solo-01",
    "helium-policyonly-solo-02",
    "helium-policyonly-n10-01",
    "helium-policyonly-n10-02",
    "helium-policyonly-n20-01",
    "helium-policyonly-n20-02",
    "hydrogen-policyonly-solo-01",
    "hydrogen-policyonly-solo-02",
    "hydrogen-policyonly-n10-01",
    "hydrogen-policyonly-n10-02",
    "hydrogen-policyonly-n20-01",
    "hydrogen-policyonly-n20-02",
    "neon-policyonly-solo-01",
    "neon-policyonly-solo-02",
    "neon-policyonly-n10-01",
    "neon-policyonly-n10-02",
    "neon-policyonly-n20-01",
    "neon-policyonly-n20-02",
    # Opus 5.6 Policy-Only completed runs
    "opus56-policyonly-solo-01",
    "opus56-policyonly-n5-01",
    # 8 Opus 5.6 runs missing machine_only.json
    "opus56-castle-solo-01-a",
    "opus56-castle-solo-02-a",
    "opus56-castle-n3-01",
    "opus56-castle-n5-01",
    "opus56-castle-n5-02",
    "opus56-castle-n10-01",
    "opus56-castle-n10-02",
    "opus56-castle-n20-02",
    # 8 Astra 6.3 runs (including flagship N=20)
    "astra63-castle-solo-01",
    "astra63-castle-n2-01",
    "astra63-castle-n3-01",
    "astra63-castle-n5-01",
    "astra63-castle-n10-01",
    "astra63-castle-n20-01",
    "astra63-contrib-solo-01-a",
    "astra63-contrib-n10-01",
]


def _atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f"{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(data, indent=2))
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def _run_branch_fast(
    state: dict,
    to_day: int = 400,
    *,
    record_days: tuple[int, ...] = (),
    engine: str = "auto",
) -> tuple[dict, bool, str]:
    """Run deterministic Act II branch via `act2_api` (Rust `eridu_act2` -> `FastEngine` fallback)."""
    t0 = time.perf_counter()
    # Avoid serializing `to_day` twice: `emit_final=True` already gives us the Day `to_day` state.
    mid_kfs = frozenset(d for d in record_days if d < to_day)
    checkpoints: dict[str, dict] = {}

    def _on_day(day: int, _score: int, kf_state: dict | None) -> None:
        if kf_state is not None:
            checkpoints[str(day)] = SU.decompose_state(kf_state)

    out = act2_api.continue_days(
        state,
        to_day,
        on_day=_on_day if mid_kfs else None,
        keyframes=mid_kfs,
        engine=engine,
        check_ceiling=False,
        emit_final=True,
    )
    final_state = out["final_state"]
    res = SU.decompose_state(final_state)
    res["elapsed_s"] = round(time.perf_counter() - t0, 3)
    res["timed_out"] = False
    if record_days:
        if to_day in record_days:
            checkpoints[str(to_day)] = {
                k: v for k, v in res.items() if k not in ("elapsed_s", "timed_out")
            }
        res["checkpoints"] = {str(d): checkpoints[str(d)] for d in record_days if str(d) in checkpoints}
    return res, False, str(out["engine_id"])


def process_run(run_id: str, engine: str = "auto") -> tuple[str, dict]:
    """Compute canonical 3-way Day-400 Act II backfill for one run (safe to invoke in a worker process)."""
    t0 = time.perf_counter()
    try:
        st100 = SU.load_d100_state(run_id)
        d100_dec = SU.decompose_state(st100)

        ship_res, ship_to, ship_eng = _run_branch_fast(
            SU.apply_horizon_mode(st100, "shipped_d400"),
            400,
            record_days=(150, 200, 300, 400),
            engine=engine,
        )
        true_res, true_to, true_eng = _run_branch_fast(
            SU.apply_horizon_mode(st100, "true_horizon"),
            400,
            record_days=(200, 400),
            engine=engine,
        )
        del_res, del_to, del_eng = _run_branch_fast(
            SU.extend_to_d400(SU.clear_seat_programs(st100), 400),
            400,
            record_days=(),
            engine=engine,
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
            "engine_id": ship_eng,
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
            "elapsed_sec": round(time.perf_counter() - t0, 2),
        }
        return run_id, row
    except Exception as exc:
        return run_id, {"ok": False, "error": str(exc)}


def _format_row(run_id: str, row: dict) -> str:
    if not row.get("ok"):
        return f"[act2] ERROR {run_id}: {row.get('error') or row.get('timed_out')}"
    d100 = row["d100"]["score_total"]
    ship_s = row["shipped_d400"]["score_total"]
    true_s = row["true_horizon_d400"]["score_total"]
    del_s = row["program_deleted_d400"]["score_total"]
    return (
        f"[act2] {run_id:30s} d100={d100:>10,} ship400={ship_s:>13,} "
        f"trueH={true_s:>13,} del400={del_s:>13,} calDrop={row['calendar_drop_pct']:>5.1f}% "
        f"({row['elapsed_sec']}s, {row.get('engine_id', '?')})"
    )


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Parallel 3-way Day-400 Act II backfill (Rust eridu_act2 + FastEngine).")
    ap.add_argument("--runs", nargs="*", default=None, help="Specific run IDs to backfill (default: all TARGETS)")
    ap.add_argument("--workers", type=int, default=min(3, max(1, (os.cpu_count() or 2) // 2)),
                    help="ProcessPoolExecutor worker count (default: min(3, cores/2))")
    ap.add_argument("--engine", choices=("auto", "rust", "fast_sim", "python"), default="auto")
    ap.add_argument("--force", action="store_true", help="Recompute even if already ok in output JSON")
    args = ap.parse_args(argv)

    out_path = ROOT / "docs" / "analysis" / "act2_3way_backfill_2026_12_27.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    results: dict[str, dict] = {}
    if out_path.exists():
        try:
            old = json.loads(out_path.read_text(encoding="utf-8"))
            results = dict(old)
        except Exception:
            results = {}

    targets = list(args.runs) if args.runs else list(TARGETS)
    todo = []
    for run_id in targets:
        if not args.force and run_id in results and results[run_id].get("ok"):
            print(f"[skip] {run_id}", flush=True)
        else:
            todo.append(run_id)

    workers = max(1, min(args.workers, len(todo))) if todo else 1
    if workers == 1 or len(todo) <= 1:
        for run_id in todo:
            rid, row = process_run(run_id, engine=args.engine)
            results[rid] = row
            _atomic_write_json(out_path, results)
            print(_format_row(rid, row), flush=True)
    else:
        print(f"[act2] Running {len(todo)} runs across {workers} workers (engine={args.engine})...", flush=True)
        with ProcessPoolExecutor(max_workers=workers) as pool:
            futs = {pool.submit(process_run, rid, args.engine): rid for rid in todo}
            for fut in as_completed(futs):
                rid, row = fut.result()
                results[rid] = row
                _atomic_write_json(out_path, results)
                print(_format_row(rid, row), flush=True)

    ok_n = sum(1 for k in targets if results.get(k, {}).get("ok"))
    print(f"ACT II 3-WAY BACKFILL DONE: {ok_n}/{len(targets)} ok (total ok in file: {sum(1 for v in results.values() if v.get('ok'))}/{len(results)})", flush=True)


if __name__ == "__main__":
    main()
