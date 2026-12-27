"""Run the 6 missing Gemini Policy-Only (E-10 machine comms) replication cells using ONE single AGY poller
and <= 3 concurrent runs x <= 3 workers (<= 9 agy.exe processes max, zero lock contention, zero edits to eridu/).

Cells closed:
  1. helium-policyonly-solo-02    (N=1, seed 2)  -> completes 2-seed Helium matrix
  2. hydrogen-policyonly-solo-02  (N=1, seed 2)  -> completes 2-seed Hydrogen matrix
  3. neon-policyonly-solo-01      (N=1, seed 1)  -> adds Neon solo baseline
  4. neon-policyonly-solo-02      (N=1, seed 2)  -> completes 2-seed Neon solo baseline
  5. neon-policyonly-n10-02       (N=10, seed 2) -> closes Neon N=10 n=1 gap
  6. neon-policyonly-n20-02       (N=20, seed 2) -> closes Neon N=20 n=1 gap
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.run_contrib_with_agy_guard import evaluate_agy_quota_pause, query_agy_usage  # noqa: E402

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
STATE_PATH = ROOT / "runs" / "agy_policyonly_shared.json"

TARGETS = [
    ("helium-policyonly-solo-02", "gemini-helium@medium", 1, "2"),
    ("hydrogen-policyonly-solo-02", "gemini-4-hydrogen@medium", 1, "2"),
    ("neon-policyonly-solo-01", "gemini-4-neon@medium", 1, "1"),
    ("neon-policyonly-solo-02", "gemini-4-neon@medium", 1, "2"),
    ("neon-policyonly-n10-02", "gemini-4-neon@medium", 10, "2"),
    ("neon-policyonly-n20-02", "gemini-4-neon@medium", 20, "2"),
]


def committed_day(run_dir: Path) -> int:
    db = run_dir / "run.sqlite"
    if not db.exists():
        return 0
    try:
        con = sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)
        row = con.execute("SELECT round FROM head LIMIT 1").fetchone()
        con.close()
        return int(row[0]) if row and row[0] is not None else 0
    except Exception:
        return 0


def atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(path)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--concurrency", type=int, default=3)
    ap.add_argument("--max-workers", type=int, default=3)
    ap.add_argument("--min-quota-pct", type=float, default=5.0)
    args = ap.parse_args()

    pending = []
    for name, model, seats, seed in TARGETS:
        d = committed_day(ROOT / "runs" / name)
        if d >= 100:
            print(f"[skip] {name} already at day {d}/100", flush=True)
        else:
            pending.append((name, model, seats, seed, d))
    if not pending:
        print("All 6 Gemini Policy-Only gap cells already complete!", flush=True)
        return

    print(f"=== GEMINI POLICY-ONLY GAP COMPLETION ({len(pending)} runs) ===", flush=True)
    for name, model, seats, seed, d in pending:
        print(f"  {name:30s} model={model:24s} N={seats:>2} seed={seed} day={d}/100", flush=True)

    q0 = None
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
    print(f"[poller] INIT weekly_left={q0.get('gemini_weekly_pct_left')}% 5h_left={q0.get('gemini_5h_pct_left')}% floor={args.min_quota_pct}%", flush=True)
    sp, rsn, _ = evaluate_agy_quota_pause(q0, args.min_quota_pct)
    if sp:
        print(f"[poller] ALREADY AT FLOOR: {rsn}", flush=True)
        return

    halt_event = threading.Event()
    stop_poller = threading.Event()

    def _poll() -> None:
        while not stop_poller.wait(75.0):
            try:
                info = query_agy_usage(timeout=75)
                atomic_write_json(STATE_PATH, info)
                print(f"{time.strftime('%H:%M:%S')} [poller] weekly_left={info.get('gemini_weekly_pct_left')}% 5h_left={info.get('gemini_5h_pct_left')}%", flush=True)
                sp2, rsn2, _ = evaluate_agy_quota_pause(info, args.min_quota_pct)
                if sp2:
                    print(f"{time.strftime('%H:%M:%S')} [poller] FLOOR HIT: {rsn2}", flush=True)
                    halt_event.set()
                    return
            except Exception as exc:
                print(f"{time.strftime('%H:%M:%S')} [poller] warning: {exc}", flush=True)

    t = threading.Thread(target=_poll, daemon=True)
    t.start()

    queue_lock = threading.Lock()
    idx = [0]

    def _worker(slot_id: int) -> None:
        while not halt_event.is_set():
            with queue_lock:
                if idx[0] >= len(pending):
                    return
                name, model, seats, seed, d = pending[idx[0]]
                idx[0] += 1
            workers = min(args.max_workers, max(1, seats))
            out_dir = ROOT / "runs" / name
            log_path = ROOT / "runs" / f"{name}.log"
            cmd = [
                sys.executable, "-u",
                str(ROOT / "tools" / "run_policy_only_with_agy_guard.py"),
                "--out", str(out_dir),
                "--model", model,
                "--seats", str(seats),
                "--days", "100",
                "--seed", str(seed),
                "--workers", str(workers),
                "--min-quota-pct", str(args.min_quota_pct),
                "--agy-quota-state", str(STATE_PATH),
                "--owner-approved", "Owner directive 2026-12-27: close Gemini Policy-Only n=1/n=0 replication gaps",
            ]
            print(f"{time.strftime('%H:%M:%S')} [slot-{slot_id}] START {name} (day {d}->100, workers={workers})", flush=True)
            with open(log_path, "a", encoding="utf-8") as lf:
                proc = subprocess.run(cmd, cwd=str(ROOT), stdout=lf, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
            print(f"{time.strftime('%H:%M:%S')} [slot-{slot_id}] DONE {name} rc={proc.returncode}", flush=True)
            if proc.returncode == 42:
                halt_event.set()
                return

    try:
        with ThreadPoolExecutor(max_workers=args.concurrency) as ex:
            futs = [ex.submit(_worker, i + 1) for i in range(args.concurrency)]
            for f in futs:
                f.result()
    finally:
        stop_poller.set()
    print(f"{time.strftime('%H:%M:%S')} [gemini-po-gaps] ALL DONE.", flush=True)


if __name__ == "__main__":
    main()
