"""Resume ONLY already-started Policy-Only / E-10 Machine Comms AGY runs (`0 < day < 100`)
to Day 100, audit, and export — strictly WITHOUT starting any new runs.

Uses ONE single shared `agy usage` poller thread (zero CLI lock contention) and limits
concurrency to 3 simultaneous runs x max 3 workers (<= 9 total `agy` subprocesses) so the
local Antigravity CLI daemon never thrashes. Pauses cleanly at committed day boundaries
whenever Gemini 5h or weekly remaining <= 5.0%.
"""

from __future__ import annotations

import argparse
import json
import queue
import sqlite3
import subprocess
import sys
import threading
import time
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.run_contrib_with_agy_guard import evaluate_agy_quota_pause, query_agy_usage  # noqa: E402

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
STATE_PATH = ROOT / "runs" / "agy_policyonly_shared.json"


def atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(path)


def discover_started_runs() -> list[dict]:
    found: list[dict] = []
    for db_path in sorted((ROOT / "runs").glob("*policyonly*/run.sqlite")):
        run_dir = db_path.parent
        name = run_dir.name
        if name.startswith("sol-"):
            continue
        meta_path = run_dir / "experiment_meta.json"
        if not meta_path.exists():
            continue
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        model = str(meta.get("model", ""))
        if not model.startswith("gemini-"):
            continue
        # Fix legacy typo if any meta still says gemini-4-helium
        if model.startswith("gemini-4-helium"):
            model = model.replace("gemini-4-helium", "gemini-helium", 1)
        seats = int(meta.get("seats", 0))
        seed = str(meta.get("seed", "1"))
        days = int(meta.get("days", 100))
        try:
            with closing(sqlite3.connect(str(db_path), timeout=5)) as conn:
                row = conn.execute("SELECT state FROM head").fetchone()
                st = json.loads(row[0]) if row else {}
                cur_day = int(st.get("day", 0))
        except Exception as exc:
            print(f"[scan] skipping {name}: sqlite error {exc}", flush=True)
            continue
        if 0 < cur_day < days:
            found.append({
                "name": name,
                "model": model,
                "seats": seats,
                "seed": seed,
                "days": days,
                "cur_day": cur_day,
            })
        else:
            print(f"[scan] skipping {name}: day={cur_day}/{days} (not an in-progress run)", flush=True)
    # Finish smallest / furthest-along runs first for fast clean completions!
    found.sort(key=lambda r: (r["seats"], -r["cur_day"], r["name"]))
    return found


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--concurrency", type=int, default=3)
    ap.add_argument("--max-workers", type=int, default=3)
    ap.add_argument("--min-quota-pct", type=float, default=5.0)
    args = ap.parse_args()

    runs = discover_started_runs()
    print(f"=== EXISTING IN-PROGRESS POLICY-ONLY RUNS TO FINISH ({len(runs)}) ===", flush=True)
    for r in runs:
        print(
            f"  {r['name']:30s} model={r['model']:24s} N={r['seats']:2d} seed={r['seed']} day={r['cur_day']}/{r['days']}",
            flush=True,
        )
    if args.dry_run or not runs:
        return

    # Fresh single-process initial poll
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
    print(
        f"[poller] INIT weekly_left={q0.get('gemini_weekly_pct_left')}% "
        f"5h_left={q0.get('gemini_5h_pct_left')}% floor={args.min_quota_pct}%",
        flush=True,
    )

    stop_poller = threading.Event()
    halt_event = threading.Event()

    def _poll_loop() -> None:
        while not stop_poller.wait(90.0):
            try:
                info = query_agy_usage(timeout=75)
                atomic_write_json(STATE_PATH, info)
                w = info.get("gemini_weekly_pct_left")
                h5 = info.get("gemini_5h_pct_left")
                print(f"{time.strftime('%H:%M:%S')} [poller] weekly_left={w}% 5h_left={h5}%", flush=True)
                sp, rsn, _ = evaluate_agy_quota_pause(info, args.min_quota_pct)
                if sp:
                    print(f"{time.strftime('%H:%M:%S')} [poller] FLOOR HIT ({rsn}); pausing queue.", flush=True)
                    halt_event.set()
            except Exception as exc:
                print(f"{time.strftime('%H:%M:%S')} [poller] warning: {exc}", flush=True)

    poller_t = threading.Thread(target=_poll_loop, daemon=True)
    poller_t.start()

    work_q: queue.Queue[dict] = queue.Queue()
    for r in runs:
        work_q.put(r)

    def _worker(slot_id: int) -> None:
        while not halt_event.is_set():
            try:
                r = work_q.get_nowait()
            except queue.Empty:
                return
            workers = min(args.max_workers, r["seats"])
            log_path = ROOT / "runs" / f"{r['name']}.log"
            cmd = [
                sys.executable, "-u",
                str(ROOT / "tools" / "run_policy_only_with_agy_guard.py"),
                "--out", f"runs/{r['name']}",
                "--model", r["model"],
                "--seats", str(r["seats"]),
                "--days", str(r["days"]),
                "--seed", r["seed"],
                "--preset", "castle",
                "--workers", str(workers),
                "--min-quota-pct", str(args.min_quota_pct),
                "--agy-quota-state", str(STATE_PATH),
                "--owner-approved", "Owner 2026-12-26: Resume & finish existing Policy-Only runs (no new runs)",
            ]
            print(
                f"{time.strftime('%H:%M:%S')} [slot-{slot_id}] RESUME {r['name']} "
                f"(day {r['cur_day']}->{r['days']}, workers={workers})",
                flush=True,
            )
            with log_path.open("a", encoding="utf-8") as lf:
                proc = subprocess.run(cmd, cwd=str(ROOT), stdout=lf, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
            print(f"{time.strftime('%H:%M:%S')} [slot-{slot_id}] DONE {r['name']} rc={proc.returncode}", flush=True)
            work_q.task_done()

    threads = []
    for i in range(1, args.concurrency + 1):
        t = threading.Thread(target=_worker, args=(i,), name=f"slot-{i}")
        t.start()
        threads.append(t)
        time.sleep(3.0)

    for t in threads:
        t.join()
    stop_poller.set()
    print(f"{time.strftime('%H:%M:%S')} [resume-grid] ALL EXISTING RUNS PROCESSED.", flush=True)


if __name__ == "__main__":
    main()
