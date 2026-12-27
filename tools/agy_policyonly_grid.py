"""Single-poller 4-stream orchestrator for the Policy-Only / E-10 Machine Comms grid
(`gemini-4-helium@medium` + `gemini-4-hydrogen@medium`, N = 1, 5, 10, 20, seed 1, castle, 100 days).

Solves `agy usage` CLI lock contention by running ONE single poller thread that updates
`runs/agy_policyonly_shared.json` atomically every 60s. Every stream reads that shared file
at every committed day boundary and halts cleanly when AGY weekly or 5h remaining <= 1.0%
or when `--deadline` is reached (zero paid spend, zero edits under `eridu/`).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.run_contrib_with_agy_guard import evaluate_agy_quota_pause, query_agy_usage  # noqa: E402

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
STATE_PATH = ROOT / "runs" / "agy_policyonly_shared.json"

STREAMS = {
    "s1_helium_1_5": [
        ("helium-policyonly-solo-01", "gemini-helium@medium", 1, 1),
        ("helium-policyonly-n5-01", "gemini-helium@medium", 5, 5),
    ],
    "s2_helium_10": [
        ("helium-policyonly-n10-01", "gemini-helium@medium", 10, 6),
    ],
    "s3_helium_20": [
        ("helium-policyonly-n20-01", "gemini-helium@medium", 20, 6),
    ],
    "s4_hydrogen_1_5": [
        ("hydrogen-policyonly-solo-01", "gemini-4-hydrogen@medium", 1, 1),
        ("hydrogen-policyonly-n5-01", "gemini-4-hydrogen@medium", 5, 5),
    ],
    "s5_hydrogen_10": [
        ("hydrogen-policyonly-n10-01", "gemini-4-hydrogen@medium", 10, 6),
    ],
    "s6_hydrogen_20": [
        ("hydrogen-policyonly-n20-01", "gemini-4-hydrogen@medium", 20, 6),
    ],
}


def atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(path)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--min-quota-pct", type=float, default=1.0)
    ap.add_argument("--deadline", default="2026-12-26T22:48:00")
    args = ap.parse_args()

    deadline_dt = datetime.fromisoformat(args.deadline)
    halt_event = threading.Event()

    # Initial single-process poll (reuse fresh shared state if <180s old to launch immediately)
    q0 = None
    if STATE_PATH.exists():
        try:
            cached = json.loads(STATE_PATH.read_text(encoding="utf-8"))
            if time.time() - float(cached.get("checked_ts", 0)) < 180.0 and cached.get("gemini_weekly_pct_left") is not None:
                q0 = cached
        except Exception:
            pass
    if q0 is None:
        for i in range(3):
            try:
                q0 = query_agy_usage(timeout=90)
                break
            except Exception as exc:
                print(f"[poller] init poll {i+1} failed: {exc}", flush=True)
                time.sleep(5)
    if q0 is None:
        raise SystemExit("ABORTED: cannot read initial AGY usage.")
    atomic_write_json(STATE_PATH, q0)
    print(
        f"[poller] INIT weekly_left={q0.get('gemini_weekly_pct_left')}% "
        f"5h_left={q0.get('gemini_5h_pct_left')}% floor={args.min_quota_pct}% deadline={args.deadline}",
        flush=True,
    )
    should_pause, reason, _ = evaluate_agy_quota_pause(q0, args.min_quota_pct)
    if should_pause:
        print(f"[poller] ALREADY AT FLOOR: {reason}; exiting.", flush=True)
        return

    stop_poller = threading.Event()

    def _poll_loop() -> None:
        while not stop_poller.wait(60.0):
            if datetime.now() >= deadline_dt:
                print(f"[poller] DEADLINE {args.deadline} reached; halting.", flush=True)
                halt_event.set()
                return
            try:
                info = query_agy_usage(timeout=75)
                atomic_write_json(STATE_PATH, info)
                w = info.get("gemini_weekly_pct_left")
                h5 = info.get("gemini_5h_pct_left")
                print(f"{time.strftime('%H:%M:%S')} [poller] weekly_left={w}% 5h_left={h5}%", flush=True)
                sp, rsn, _ = evaluate_agy_quota_pause(info, args.min_quota_pct)
                if sp:
                    print(f"{time.strftime('%H:%M:%S')} [poller] HALT FLOOR HIT: {rsn}", flush=True)
                    halt_event.set()
                    return
            except Exception as exc:
                print(f"{time.strftime('%H:%M:%S')} [poller] warning: {exc}", flush=True)

    poller_t = threading.Thread(target=_poll_loop, daemon=True)
    poller_t.start()

    def _run_stream(name: str, jobs: list[tuple[str, str, int, int]]) -> None:
        for run_id, model, seats, workers in jobs:
            if halt_event.is_set() or datetime.now() >= deadline_dt:
                print(f"[{name}] stopping before {run_id} (halt/deadline)", flush=True)
                return
            log_path = ROOT / "runs" / f"{run_id}.log"
            cmd = [
                sys.executable, "-u",
                str(ROOT / "tools" / "run_policy_only_with_agy_guard.py"),
                "--out", f"runs/{run_id}",
                "--model", model,
                "--seats", str(seats),
                "--days", "100",
                "--seed", "1",
                "--preset", "castle",
                "--workers", str(workers),
                "--min-quota-pct", str(args.min_quota_pct),
                "--deadline", args.deadline,
                "--agy-quota-state", str(STATE_PATH),
                "--owner-approved", "Owner 2026-12-26: Policy-Only E-10 machine-comms grid (1% AGY floor)",
            ]
            print(f"{time.strftime('%H:%M:%S')} [{name}] LAUNCH {run_id} ({model} N={seats})", flush=True)
            with log_path.open("a", encoding="utf-8") as lf:
                proc = subprocess.run(cmd, cwd=str(ROOT), stdout=lf, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
            print(f"{time.strftime('%H:%M:%S')} [{name}] DONE {run_id} rc={proc.returncode}", flush=True)
            if proc.returncode != 0:
                return

    threads = []
    for idx, (sname, jobs) in enumerate(STREAMS.items()):
        t = threading.Thread(target=_run_stream, args=(sname, jobs), name=sname)
        t.start()
        threads.append(t)
        time.sleep(3.0)  # Gentle stagger on probe startup

    for t in threads:
        t.join()
    stop_poller.set()
    print(f"{time.strftime('%H:%M:%S')} [grid] ALL STREAMS FINISHED.", flush=True)


if __name__ == "__main__":
    main()
