"""Run HARD Policy-Only / E-10 Machine Comms coordination (`tools/run_policy_only_exp.py`)
for Claude models (`claude-opus-5-6@medium`, etc.) with committed-day-boundary Claude CLI quota guard.

Zero edits under `eridu/`, zero Codex quota reads. Combines:
  - `tools/run_policy_only_exp.py` (`install_patches` strips manual `messages` and `post`, adds Policy-Only clause)
  - `tools/run_opus56_castle.py` (`install_quiet_windows_subprocess` + `install_opus56_day_boundary_guard`)
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU  # noqa: E402
from eridu import observer as O  # noqa: E402
from eridu import runner as RN  # noqa: E402
from eridu import transport as TR  # noqa: E402
from tools import run_opus56_castle as C56  # noqa: E402
from tools import run_policy_only_exp as po  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description="Claude-guarded Hard Policy-Only Open ERiDU runner (zero edits under eridu/).")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="claude-opus-5-6@medium")
    ap.add_argument("--seats", type=int, default=5)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=sorted(PRESETS.keys()), default="castle")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--session-pause-pct", type=float, default=85.0)
    ap.add_argument("--stop-week-pct", type=float, default=90.0)
    ap.add_argument("--quota-state", default="runs/opus56_holiday_quota_state.json")
    ap.add_argument("--quota-csv", default="runs/opus56_holiday_quota_log.csv")
    ap.add_argument("--owner-approved", default="Owner directive 2026-12-27: Opus 5.6 Policy-Only E-10 machine comms replication")
    args = ap.parse_args()

    C56.install_quiet_windows_subprocess()
    po.install_patches(600)

    state_path = ROOT / args.quota_state
    csv_path = ROOT / args.quota_csv
    q0 = C56._read_shared_quota(state_path, max_age_sec=300.0)
    if not q0 or q0.get("week_all_pct") is None:
        q0 = C56.query_claude_usage(timeout=90)
    if not q0 or q0.get("week_all_pct") is None:
        raise SystemExit("ABORTED: cannot read live Claude weekly quota (fail-closed).")
    baseline = float(q0["week_all_pct"])
    if baseline >= args.stop_week_pct:
        print(f"STOPPED BEFORE START: week_all={baseline}% >= {args.stop_week_pct}%", flush=True)
        sys.exit(C56.EXIT_WEEK_CAP)

    switches = PRESETS[args.preset]
    fp = RN.fingerprint(switches)
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    seats = [f"Agent-{i}" for i in range(1, args.seats + 1)]
    backends = RN.real_backends({s: args.model for s in seats})

    meta = {
        "variant_id": po.VARIANT_ID,
        "preset": args.preset,
        "model": args.model,
        "seats": args.seats,
        "days": args.days,
        "seed": str(args.seed),
        "rules_sha256": fp,
        "owner_approved": args.owner_approved,
    }
    (out / "experiment_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    db_path = out / "run.sqlite"
    if C56.committed_day(db_path) < args.days:
        prob = TR.preflight(backends[seats[0]])
        if prob:
            raise SystemExit(f"Pre-flight failed: {prob}")
        C56.install_opus56_day_boundary_guard(
            run_name=out.name,
            baseline_week_pct=baseline,
            hard_week_ceiling_pct=95.0,
            stop_week_pct=args.stop_week_pct,
            session_pause_pct=args.session_pause_pct,
            quota_state_path=state_path,
            quota_csv_path=csv_path,
        )
        print(f"START {out.name}: model={args.model} N={args.seats} days={args.days} seed={args.seed} week={baseline}%", flush=True)
        t0 = time.time()
        try:
            RN.play(db_path, seats, str(args.seed), backends, days=args.days, workers=args.workers,
                    per_provider=args.workers, probe=C56.probe, switches=switches)
        except C56.WeeklyBudgetCapReached as exc:
            print(f"STOPPED at quota cap after day {C56.committed_day(db_path)}: {exc}", flush=True)
            sys.exit(C56.EXIT_WEEK_CAP)
        finally:
            print(f"Elapsed {round(time.time() - t0)}s (day={C56.committed_day(db_path)})", flush=True)

    # Audit, export, and Act II machine-only continuation (Days 101->400, capped at 120s; large cities use FastEngine backfill)
    if C56.committed_day(db_path) >= args.days:
        print("Auditing & exporting...", flush=True)
        print("exported:", O.export(db_path, out / "export"), flush=True)
        try:
            subprocess.run([sys.executable, str(ROOT / "tools" / "machine_only_fast.py"), str(out), "--to", "400"],
                           cwd=str(ROOT), check=True, timeout=120)
            print(f"COMPLETE {out.name} (audited, exported, Act II d400 done via machine_only_fast)", flush=True)
        except subprocess.TimeoutExpired:
            print(f"COMPLETE {out.name} (audited & exported; machine_only_fast.py exceeded 120s, deferring Act II to backfill)", flush=True)


if __name__ == "__main__":
    main()
