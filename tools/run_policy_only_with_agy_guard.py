"""Run HARD Policy-Only / E-10 Machine Comms coordination (`tools/run_policy_only_exp.py`)
for `agy` Gemini models (`gemini-4-helium@medium`, `gemini-4-hydrogen@medium`, etc.)
with committed-day-boundary `agy usage` quota guard.

Zero edits under `eridu/`. Strictly in-process hooks combining:
  - `tools/run_policy_only_exp.py` (strips manual `messages` and `post`, adds Policy-Only manual clause)
  - `tools/run_contrib_with_agy_guard.py` (`install_agy_timeout` + `install_agy_day_boundary_guard`)
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU  # noqa: E402
from eridu import observer as O  # noqa: E402
from eridu import runner as RN  # noqa: E402
from tools import run_policy_only_exp as po  # noqa: E402
from tools.run_contrib_with_agy_guard import (  # noqa: E402
    _read_shared_state,
    evaluate_agy_quota_pause,
    install_agy_day_boundary_guard,
    install_agy_timeout,
    query_agy_usage,
)
from tools.run_game import PRESETS, probe  # noqa: E402
from tools.run_opus_prompt_exp import DeadlineReached, EXIT_DEADLINE  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description="AGY-guarded Hard Policy-Only OpenERiDU runner (zero edits under eridu/).")
    ap.add_argument("--out", default="")
    ap.add_argument("--model", default="gemini-4-helium@medium")
    ap.add_argument("--seats", type=int, default=5)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=sorted(PRESETS.keys()), default="castle")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--agy-timeout", type=int, default=480)
    ap.add_argument("--min-quota-pct", type=float, default=1.0)
    ap.add_argument("--agy-quota-state", default="")
    ap.add_argument("--deadline", default="")
    ap.add_argument("--owner-approved", default="")
    ap.add_argument("--smoke-test", action="store_true")
    args = ap.parse_args()

    if args.smoke_test:
        po.smoke_test()
        return

    if not args.out:
        raise SystemExit("--out is required")

    deadline_dt = datetime.fromisoformat(args.deadline) if args.deadline else None
    if deadline_dt is not None and datetime.now() >= deadline_dt:
        print(f"Deadline {args.deadline} already passed; exiting cleanly.", flush=True)
        sys.exit(EXIT_DEADLINE)

    # Pre-flight fail-closed AGY quota check: read fresh shared poller state first to avoid CLI lock contention
    state_path = Path(args.agy_quota_state) if args.agy_quota_state else None
    q_init = _read_shared_state(state_path, max_age_sec=240.0)
    if q_init is None:
        last_err = None
        for attempt in range(4):
            try:
                q_init = query_agy_usage(timeout=90)
                break
            except Exception as exc:
                last_err = exc
                time.sleep(6.0 + attempt * 5.0)
        if q_init is None:
            raise SystemExit(f"ABORTED: fail-closed AGY quota pre-flight failed after retries: {last_err}")
    should_pause, reason, _ = evaluate_agy_quota_pause(q_init, args.min_quota_pct)
    w_left = q_init.get("gemini_weekly_pct_left")
    h5_left = q_init.get("gemini_5h_pct_left")
    if should_pause:
        print(f"PAUSED BEFORE START: {reason}", flush=True)
        sys.exit(EXIT_DEADLINE)

    po.install_patches(600)
    install_agy_timeout(args.agy_timeout)

    # Strict halt-on-floor day-boundary guard reading the single shared poller file (zero CLI lock contention!)
    orig_play_day = RN._play_day

    def _halt_guarded_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models):
        if deadline_dt is not None and datetime.now() >= deadline_dt:
            raise DeadlineReached(f"deadline {args.deadline} reached after day {state['day']}")
        info = _read_shared_state(state_path, max_age_sec=900.0)
        if info is None:
            try:
                info = query_agy_usage(timeout=90)
            except Exception as exc:
                print(f"{time.strftime('%H:%M:%S')} [agy-guard] usage poll warning (continuing): {exc}", flush=True)
                info = None
        if info is not None:
            sp, rsn, _ = evaluate_agy_quota_pause(info, args.min_quota_pct)
            if sp:
                raise DeadlineReached(f"AGY floor hit after day {state['day']}: {rsn}")
        return orig_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models)

    RN._play_day = _halt_guarded_play_day

    switches = PRESETS[args.preset]
    fp = RN.fingerprint(switches)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    seats = [f"Agent-{i}" for i in range(1, args.seats + 1)]
    backends = RN.real_backends({s: args.model for s in seats})

    meta = {
        "variant_id": po.VARIANT_ID,
        "enforcement": "hard_strip_messages_and_post_in_process",
        "provider_guard": "agy_day_boundary",
        "model": args.model,
        "seats": args.seats,
        "days": args.days,
        "seed": args.seed,
        "preset": args.preset,
        "rules_sha256": fp,
        "deadline": args.deadline or None,
        "min_quota_pct": args.min_quota_pct,
        "owner_approved": args.owner_approved,
        "quota_start_weekly_left": w_left,
        "quota_start_5h_left": h5_left,
        "started_at": datetime.now().isoformat(timespec="seconds"),
    }
    (out / "experiment_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(
        f"starting {out.name}: variant={po.VARIANT_ID} model={args.model} seats={args.seats} days={args.days} "
        f"seed={args.seed} preset={args.preset} workers={args.workers} deadline={args.deadline or 'none'} "
        f"agy_weekly_left={w_left}% agy_5h_left={h5_left}% floor={args.min_quota_pct}% fp={fp[:16]}...",
        flush=True,
    )

    t0 = time.time()
    try:
        RN.play(
            out / "run.sqlite",
            seats,
            args.seed,
            backends,
            days=args.days,
            workers=min(args.workers, args.seats),
            per_provider=min(args.workers, args.seats),
            probe=probe,
            switches=switches,
        )
    except DeadlineReached as exc:
        print(f"PAUSED CLEANLY AT QUOTA/DEADLINE: {exc}", flush=True)
        sys.exit(EXIT_DEADLINE)
    finally:
        print(f"played for {round(time.time() - t0)} s", flush=True)

    audit_rep = AU.audit(out / "run.sqlite")
    print(f"audited ok: days={audit_rep['days']} score={audit_rep['score']} fp={audit_rep['fingerprint']}", flush=True)
    report = O.export(out / "run.sqlite", out / "export")
    print(f"exported {report}", flush=True)


if __name__ == "__main__":
    main()
