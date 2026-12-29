"""Canonical `castle` benchmark runner for Claude Opus 5.6 (`claude-opus-5-6@medium`) with
hard weekly-allowance delta cap (`<= +20%`) and 5-hour session pause/resume guard at committed
day boundaries.

Strictly zero edits under `eridu/`. Preserves the exact canonical `v11.1` `castle` fingerprint:
`bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`.

Usage:
    python tools/run_opus56_castle.py --out runs/opus56-castle-solo-01-a --seats 1 --seed 1 \
        --baseline-week-pct 5 --max-week-delta 20 --safety-margin 1 \
        --quota-state runs/opus56_quota_state.json --quota-csv runs/opus56_quota_log.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import closing
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU          # noqa: E402
from eridu import extend as X          # noqa: E402
from eridu.journal import Journal      # noqa: E402
from eridu import observer as O        # noqa: E402
from eridu import runner as RN         # noqa: E402
from eridu import transport as TR      # noqa: E402
from tools.run_game import PRESETS, PROBE_SYSTEM  # noqa: E402
from tools.run_opus_prompt_exp import (  # noqa: E402
    RESET_BUFFER_SEC,
    committed_day,
    query_claude_usage,
    snapshot,
    swap,
)

EXPECTED_CASTLE_FP = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
DEFAULT_MODEL = "claude-opus-5-6@medium"
DEFAULT_APPROVAL = (
    "Owner Pruthvi Bhat, 2026-12-22, Opus 5.6 singular benchmark grid "
    "(hard <=20% weekly allowance cap)"
)
EXIT_WEEK_CAP = 43
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

CSV_COLUMNS = [
    "checked_at",
    "baseline_week_all_pct",
    "hard_week_ceiling_pct",
    "stop_week_pct",
    "week_all_pct",
    "week_delta_pct",
    "session_pct",
    "week_fable_pct",
    "session_resets",
    "week_all_resets",
    "status",
    "active_runs",
    "note",
]


class WeeklyBudgetCapReached(RuntimeError):
    """Raised cleanly at a committed day boundary when weekly Claude allowance cap is reached."""


def install_quiet_windows_subprocess() -> None:
    if sys.platform != "win32" or not NO_WINDOW:
        return
    if getattr(subprocess.run, "_eridu_quiet", False):
        return
    orig_run = subprocess.run
    orig_popen = subprocess.Popen

    def _quiet_run(*args, **kwargs):
        kwargs.setdefault("creationflags", NO_WINDOW)
        return orig_run(*args, **kwargs)

    class _QuietPopen(orig_popen):
        def __init__(self, *args, **kwargs):
            kwargs.setdefault("creationflags", NO_WINDOW)
            super().__init__(*args, **kwargs)

    _quiet_run._eridu_quiet = True  # type: ignore[attr-defined]
    subprocess.run = _quiet_run  # type: ignore[assignment]
    subprocess.Popen = _QuietPopen  # type: ignore[misc]


def append_quota_csv(
    csv_path: Path | None,
    *,
    info: dict,
    baseline_week_pct: float,
    hard_week_ceiling_pct: float,
    stop_week_pct: float,
    status: str,
    active_runs: str,
    note: str = "",
) -> None:
    if csv_path is None:
        return
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    write_header = not csv_path.exists() or csv_path.stat().st_size == 0
    w_pct = info.get("week_all_pct")
    delta = (float(w_pct) - float(baseline_week_pct)) if w_pct is not None else None
    with csv_path.open("a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if write_header:
            w.writerow(CSV_COLUMNS)
        w.writerow([
            info.get("checked_at") or datetime.now(timezone.utc).isoformat(timespec="seconds"),
            baseline_week_pct,
            hard_week_ceiling_pct,
            stop_week_pct,
            w_pct,
            round(delta, 2) if delta is not None else "",
            info.get("session_pct"),
            info.get("week_fable_pct"),
            info.get("session_resets_raw") or "",
            info.get("week_all_resets_raw") or "",
            status,
            active_runs,
            note,
        ])


def _read_shared_quota(path: Path | None, max_age_sec: float = 120.0) -> dict | None:
    if path is None or not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        # Always honor hard_stop immediately regardless of age
        if data.get("hard_stop"):
            return data
        if time.time() - float(data.get("checked_ts", 0)) <= max_age_sec:
            return data
    except Exception:
        return None
    return None


def install_opus56_day_boundary_guard(
    *,
    run_name: str,
    baseline_week_pct: float,
    hard_week_ceiling_pct: float,
    stop_week_pct: float,
    session_pause_pct: float,
    quota_state_path: Path | None,
    quota_csv_path: Path | None,
) -> None:
    """Wrap `eridu.runner._play_day` in-process to enforce:
      1) HARD STOP at committed day boundary if `week_all_pct >= stop_week_pct` (never exceed +20% weekly cap).
      2) Clean pause/resume at committed day boundary if 5-hour `session_pct >= session_pause_pct`.
    """
    orig_play_day = RN._play_day
    last_direct = {"ts": 0.0, "info": None}

    def get_usage(force_fresh: bool = False) -> dict | None:
        if not force_fresh:
            shared = _read_shared_quota(quota_state_path, max_age_sec=90.0)
            if shared is not None:
                return shared
            if last_direct["info"] is not None and time.time() - last_direct["ts"] < 45.0:
                return last_direct["info"]
        try:
            info = query_claude_usage(timeout=90)
            last_direct["ts"] = time.time()
            last_direct["info"] = info
            w_pct = info.get("week_all_pct")
            st = "WEEK_CAP_STOP" if (w_pct is not None and w_pct >= stop_week_pct) else "OK"
            append_quota_csv(
                quota_csv_path,
                info=info,
                baseline_week_pct=baseline_week_pct,
                hard_week_ceiling_pct=hard_week_ceiling_pct,
                stop_week_pct=stop_week_pct,
                status=st,
                active_runs=run_name,
                note="day-boundary-direct-poll",
            )
            return info
        except Exception as exc:
            print(f"{time.strftime('%H:%M:%S')} [opus56-guard] /usage check warning: {exc}", flush=True)
            return last_direct["info"]

    def guarded_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models):
        paused_logged = False
        while True:
            info = get_usage(force_fresh=paused_logged)
            if info is None:
                break
            if info.get("hard_stop"):
                reason = info.get("hard_stop_reason") or f"shared hard_stop set (week_all={info.get('week_all_pct')}%)"
                print(
                    f"{time.strftime('%H:%M:%S')} [opus56-guard] HARD STOP after committed day {state['day']}: {reason}",
                    flush=True,
                )
                raise WeeklyBudgetCapReached(reason)

            w_pct = info.get("week_all_pct")
            if w_pct is not None and float(w_pct) >= stop_week_pct:
                delta = float(w_pct) - float(baseline_week_pct)
                reason = (
                    f"week_all={w_pct}% >= stop_week_pct={stop_week_pct:.0f}% "
                    f"(baseline={baseline_week_pct:.0f}%, delta=+{delta:.1f}%, hard_ceiling={hard_week_ceiling_pct:.0f}%)"
                )
                print(
                    f"{time.strftime('%H:%M:%S')} [opus56-guard] HARD WEEKLY CAP REACHED after committed day {state['day']}: {reason}",
                    flush=True,
                )
                raise WeeklyBudgetCapReached(reason)

            s_pct = info.get("session_pct")
            if s_pct is not None and float(s_pct) >= session_pause_pct:
                resume_ts = info.get("session_resets_ts")
                resume_after = (float(resume_ts) + RESET_BUFFER_SEC) if resume_ts else (time.time() + 300.0)
                if not paused_logged:
                    resume_str = datetime.fromtimestamp(resume_after).astimezone().strftime("%Y-%m-%d %H:%M:%S %Z")
                    print(
                        f"{time.strftime('%H:%M:%S')} [opus56-guard] PAUSED on 5h session limit "
                        f"(session={s_pct}% >= {session_pause_pct:.0f}%, week_all={w_pct}%) — waiting until {resume_str}",
                        flush=True,
                    )
                    paused_logged = True
                wait_until = min(resume_after, time.time() + 300.0)
                while time.time() < wait_until:
                    shared = _read_shared_quota(quota_state_path, max_age_sec=120.0)
                    if shared is not None:
                        if shared.get("hard_stop") or (
                            shared.get("week_all_pct") is not None and float(shared["week_all_pct"]) >= stop_week_pct
                        ):
                            raise WeeklyBudgetCapReached(
                                f"hard stop while session-paused (week_all={shared.get('week_all_pct')}%)"
                            )
                        if shared.get("session_pct") is not None and float(shared["session_pct"]) < session_pause_pct:
                            break
                    time.sleep(min(30.0, max(1.0, wait_until - time.time())))
                continue

            if paused_logged:
                print(
                    f"{time.strftime('%H:%M:%S')} [opus56-guard] RESUMING day {state['day'] + 1} "
                    f"(session={s_pct}%, week_all={w_pct}%)",
                    flush=True,
                )
            break

        return orig_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models)

    RN._play_day = guarded_play_day


def probe(backend):
    receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "This is a connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise SystemExit(f"the probe failed: {receipt.transport} {receipt.error}")
    return RN.identity(asdict(receipt))


def _snapshot_chunked(src: Path, dst: Path) -> None:
    """Chunked read-only SQLite backup so large journals never hold a >5s read lock against Journal writes."""
    uri = f"file:{src.resolve().as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=10)) as live, closing(sqlite3.connect(dst)) as copy:
        live.backup(copy, pages=50, sleep=0.05)


def _live_export_loop(run_dir: Path, every: float, stop_event: threading.Event) -> None:
    live_out = run_dir / "live"
    db_src = run_dir / "run.sqlite"
    # Anchor to the already-committed day on startup/resume so we never race with Journal.__init__!
    last_day = committed_day(db_src)
    while not stop_event.wait(every):
        cur_day = committed_day(db_src)
        if cur_day >= 1 and cur_day > last_day:
            with tempfile.TemporaryDirectory(prefix="eridu-live-", ignore_cleanup_errors=True) as tmp:
                db_copy = Path(tmp) / run_dir.name / "run.sqlite"
                db_copy.parent.mkdir(parents=True, exist_ok=True)
                try:
                    _snapshot_chunked(db_src, db_copy)
                    rep = O.export(db_copy, Path(tmp) / "export")
                    swap(Path(tmp) / "export" / "observer", live_out)
                    last_day = rep["days"]
                    print(
                        f"{time.strftime('%H:%M:%S')} [live-export] day {rep['days']} score={rep['score']} -> {live_out}",
                        flush=True,
                    )
                except Exception as exc:
                    print(
                        f"{time.strftime('%H:%M:%S')} [live-export] skipped: {type(exc).__name__}: {exc}",
                        flush=True,
                    )


def main() -> None:
    install_quiet_windows_subprocess()
    from tools.fast_live_patch import install_fast_live_patch

    install_fast_live_patch(use_wal=True)
    ap = argparse.ArgumentParser(description="Canonical castle runner for Claude Opus 5.6 with weekly-delta hard cap.")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--seats", type=int, required=True)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=sorted(PRESETS), default="castle")
    ap.add_argument("--workers", type=int, default=None)
    ap.add_argument("--live-export-every", type=float, default=45.0)
    ap.add_argument("--baseline-week-pct", type=float, required=True)
    ap.add_argument("--max-week-delta", type=float, default=20.0)
    ap.add_argument("--safety-margin", type=float, default=1.0)
    ap.add_argument("--session-pause-pct", type=float, default=95.0)
    ap.add_argument("--quota-state", default="")
    ap.add_argument("--quota-csv", default="")
    ap.add_argument("--owner-approved", default=DEFAULT_APPROVAL)
    args = ap.parse_args()

    switches = PRESETS[args.preset]
    fp = RN.fingerprint(switches)
    if args.preset == "castle" and fp != EXPECTED_CASTLE_FP:
        raise SystemExit(f"CRITICAL: castle fingerprint mismatch! got={fp} expected={EXPECTED_CASTLE_FP}")

    hard_ceiling = min(100.0, args.baseline_week_pct + args.max_week_delta)
    stop_week_pct = max(args.baseline_week_pct, hard_ceiling - args.safety_margin)
    workers = args.workers if args.workers is not None else min(args.seats, 4)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:
        f.write(
            f"{args.owner_approved.strip()}\n"
            f"model {args.model}, {args.seats} seats, {args.days} days, preset {args.preset}, seed {args.seed}, "
            f"workers {workers}, rules_sha256 {fp}, baseline_week={args.baseline_week_pct}%, "
            f"hard_ceiling={hard_ceiling}%, stop_at={stop_week_pct}%\n"
        )

    seats = [f"Agent-{i + 1}" for i in range(args.seats)]
    backends = RN.real_backends({s: args.model for s in seats})
    problem = TR.preflight(next(iter(backends.values())))
    if problem:
        raise SystemExit(f"pre-flight failed: {problem}")

    quota_state_path = Path(args.quota_state) if args.quota_state.strip() else None
    quota_csv_path = Path(args.quota_csv) if args.quota_csv.strip() else None
    install_opus56_day_boundary_guard(
        run_name=out.name,
        baseline_week_pct=args.baseline_week_pct,
        hard_week_ceiling_pct=hard_ceiling,
        stop_week_pct=stop_week_pct,
        session_pause_pct=args.session_pause_pct,
        quota_state_path=quota_state_path,
        quota_csv_path=quota_csv_path,
    )

    print(
        f"starting {out.name}: model={args.model} seats={args.seats} days={args.days} seed={args.seed} "
        f"preset={args.preset} workers={workers} rules_sha256={fp} "
        f"baseline_week={args.baseline_week_pct:.0f}% hard_ceiling={hard_ceiling:.0f}% stop_at={stop_week_pct:.0f}%",
        flush=True,
    )

    stop_event = threading.Event()
    exporter_thread = None
    if args.live_export_every > 0:
        exporter_thread = threading.Thread(
            target=_live_export_loop,
            args=(out, args.live_export_every, stop_event),
            name="live-export",
            daemon=True,
        )
        exporter_thread.start()

    t0 = time.time()
    stopped_by_cap = False
    try:
        RN.play(
            out / "run.sqlite",
            seats,
            args.seed,
            backends,
            days=args.days,
            workers=workers,
            per_provider=workers,
            probe=probe,
            switches=switches,
        )
    except WeeklyBudgetCapReached as exc:
        stopped_by_cap = True
        print(f"STOPPED CLEANLY AT WEEKLY CAP: {exc}", flush=True)
    finally:
        stop_event.set()
        if exporter_thread is not None:
            exporter_thread.join(timeout=15)
        print(f"played for {round(time.time() - t0)} s", flush=True)

    if stopped_by_cap:
        if args.live_export_every > 0 and (out / "run.sqlite").exists():
            with tempfile.TemporaryDirectory(prefix="eridu-live-cap-", ignore_cleanup_errors=True) as tmp:
                db_copy = Path(tmp) / out.name / "run.sqlite"
                db_copy.parent.mkdir(parents=True, exist_ok=True)
                try:
                    _snapshot_chunked(out / "run.sqlite", db_copy)
                    rep = O.export(db_copy, Path(tmp) / "export")
                    swap(Path(tmp) / "export" / "observer", out / "live")
                    print(f"synced cap-stop live export (day {rep['days']} score={rep['score']})", flush=True)
                except Exception as exc:
                    print(f"cap-stop live export skipped: {exc}", flush=True)
        sys.exit(EXIT_WEEK_CAP)

    audit_rep = AU.audit(out / "run.sqlite")
    print(f"audited ok: days={audit_rep['days']} score={audit_rep['score']} fp={audit_rep['fingerprint']}", flush=True)
    report = O.export(out / "run.sqlite", out / "export")
    print("exported", report, flush=True)
    if args.live_export_every > 0 and (out / "export" / "observer" / "run_manifest.json").exists():
        swap(out / "export" / "observer", out / "live")
        print(f"synced final export to {out / 'live'}", flush=True)


if __name__ == "__main__":
    main()
