"""End-to-end offline smoke test for Project ERiDU v11 (0 API keys required).

Verifies the complete simulation, audit, observer export, and autonomous machine
continuation pipeline inside an isolated temporary directory without touching `runs/`:
  1. Verifies the canonical ERiDU v11.1 `castle` engine fingerprint (`bb110f46...`).
  2. Plays a multi-agent (N=3, 12-day) `castle` preset game with deterministic reference bots.
  3. Audits the SQLite journal via `eridu.audit.audit` for exact rule & wealth parity.
  4. Exports the public observer bundle (`run_manifest.json`, `aggregates/daily_summary.json`, snapshots, events).
  5. Evaluates post-agent autonomous continuation via `tools/machine_only.py` (0 LLM calls).

Usage:
    python tools/smoke_test.py
"""

from __future__ import annotations

import json
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from eridu import bots as B  # noqa: E402
from eridu import observer as O  # noqa: E402
from eridu import runner as RN  # noqa: E402
from eridu.audit import audit  # noqa: E402
import machine_only as MO  # noqa: E402
from run_game import PRESETS  # noqa: E402

EXPECTED_CASTLE_FP = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"


def run_smoke(seats_count: int = 3, days: int = 12, continue_to: int = 30, seed: str = "oss-smoke-1") -> dict:
    t0 = time.perf_counter()

    # 1. Verify exact ERiDU v11.1 castle fingerprint parity
    castle_switches = PRESETS["castle"]
    fp = RN.fingerprint(castle_switches)
    if fp != EXPECTED_CASTLE_FP:
        raise AssertionError(
            f"Engine castle fingerprint drifted!\n  expected: {EXPECTED_CASTLE_FP}\n  actual:   {fp}\n"
            "Do not edit fingerprinted modules in eridu/_SOURCES without bumping the benchmark version."
        )

    seats = [f"Agent-{i + 1}" for i in range(seats_count)]
    with tempfile.TemporaryDirectory(prefix="eridu-smoke-") as tmp_str:
        run_dir = Path(tmp_str) / "smoke-castle-n3"
        run_dir.mkdir(parents=True, exist_ok=True)
        journal_path = run_dir / "run.sqlite"

        # 2. Play deterministic multi-agent castle preset game
        RN.play(
            journal_path,
            seats,
            seed,
            {s: B.Steward(s) for s in seats},
            days=days,
            switches=castle_switches,
        )

        # 3. Audit journal deterministically
        report = audit(journal_path)
        assert report["days"] == days, f"Expected {days} committed days, got {report['days']}"
        assert report["fingerprint"] == fp, "Audit fingerprint mismatch"
        assert report["score"] > 0, f"Expected positive score, got {report['score']}"

        # 4. Export public observer bundle & verify allowlisted files
        export_dir = run_dir / "export"
        O.export(journal_path, export_dir)
        obs_dir = export_dir / "observer"
        manifest_path = obs_dir / "run_manifest.json"
        summary_path = obs_dir / "aggregates" / "daily_summary.json"
        delivery_path = obs_dir / "aggregates" / "delivery_audit.json"
        assert manifest_path.is_file(), "Missing observer/run_manifest.json"
        assert summary_path.is_file(), "Missing observer/aggregates/daily_summary.json"
        assert delivery_path.is_file(), "Missing observer/aggregates/delivery_audit.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        delivery = json.loads(delivery_path.read_text(encoding="utf-8"))
        assert manifest["committed_days"] == days, "Manifest committed_days mismatch"
        assert manifest["score"] == report["score"], "Manifest score != audit score"
        assert manifest["rules_sha256"] == fp, "Manifest rules_sha256 mismatch"
        assert len(summary["days"]) == days, f"Expected {days} daily_summary rows, got {len(summary['days'])}"
        for channel in ("messages", "broadcasts", "posts", "notes"):
            assert delivery[channel]["leaks"] == 0, f"Unexpected privacy leak in {channel}"

        # 5. Evaluate post-agent autonomous continuation (0 LLM calls)
        series = MO.continue_alone(run_dir, continue_to)
        last_day = max(series)
        assert days in series, f"Missing baseline day {days} in machine_only series"
        assert series[days] == report["score"], (
            f"Baseline day {days} mismatch: machine_only={series[days]} vs audit={report['score']}"
        )
        assert last_day > days, f"Continuation did not advance beyond day {days}"
        mo_path = run_dir / "machine_only.json"
        mo_path.write_text(
            json.dumps({"to": continue_to, "series": {str(k): v for k, v in sorted(series.items())}}, indent=2),
            encoding="utf-8",
        )
        assert mo_path.is_file(), "Failed to write machine_only.json"

        elapsed = round(time.perf_counter() - t0, 2)
        return {
            "ok": True,
            "elapsed_sec": elapsed,
            "fingerprint": fp,
            "seats": seats_count,
            "act1_days": days,
            "act1_score": report["score"],
            "act2_last_day": last_day,
            "act2_last_score": series[last_day],
        }


def main() -> int:
    result = run_smoke()
    print(json.dumps(result, indent=2))
    print(
        f"[OK] Project ERiDU v11 smoke test passed in {result['elapsed_sec']}s "
        f"(castle fp={result['fingerprint'][:8]}, D{result['act1_days']} score={result['act1_score']:,} "
        f"-> autonomous D{result['act2_last_day']} score={result['act2_last_score']:,})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
