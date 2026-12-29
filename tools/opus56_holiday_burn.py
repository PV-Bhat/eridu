"""Holiday 2x Opus 5.6 Benchmark Burn Orchestrator (Strict <=95% Weekly Cap, Auto 5h Session Pause).

Executes the prioritized missing Claude Opus 5.6 (`claude-opus-5-6@medium`) runs from
`research-runs/eridu-scientific-release/RELEASE_SYNTHESIS.md` Section 5:
  1. Resume & finish `opus56-castle-n20-01` (currently Day 64 -> 100)
  2. Complete 4 additional Seed-1 solos (`opus56-castle-solo-01-b..e`) -> n=5 Seed-1 solo bank
  3. Complete matched Seed-2 grid (`solo-02-a..e`, `n2-02`, `n3-02`, `n5-02`, `n10-02`, `n20-02`)

Safety guarantees:
  - Zero edits under `eridu/`.
  - Enforces HARD_WEEK_CEILING_PCT = 95, STOP_WEEK_PCT = 93 (2% safety buffer so paid credits are untouched).
  - Pauses automatically at committed day boundaries when 5-hour session_pct >= 90%, resuming after reset.
  - Runs `tools/machine_only.py --to 400` after every completed 100-day run.
"""

from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
import time
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.run_opus56_castle import EXIT_WEEK_CAP, NO_WINDOW, append_quota_csv
from tools.run_opus_prompt_exp import query_claude_usage

RUNS_DIR = ROOT / "runs"
QUOTA_STATE_PATH = RUNS_DIR / "opus56_holiday_quota_state.json"
QUOTA_CSV_PATH = RUNS_DIR / "opus56_holiday_quota_log.csv"
STATUS_PATH = RUNS_DIR / "opus56_holiday_burn_status.json"

BASELINE_WEEK_PCT = 24.0
HARD_WEEK_CEILING_PCT = 95.0
STOP_WEEK_PCT = 93.0
SESSION_PAUSE_PCT = 90.0


@dataclass(frozen=True)
class BurnSpec:
    name: str
    seats: int
    seed: str
    workers: int
    days: int = 100


QUEUE: list[BurnSpec] = [
    # 1. Finish checkpointed Seed-1 N=20 (Day 64 -> 100)
    BurnSpec("opus56-castle-n20-01",     20, "1", 4),
    # 2. Bring Seed-1 solo bank from n=1 to n=5
    BurnSpec("opus56-castle-solo-01-b",   1, "1", 1),
    BurnSpec("opus56-castle-solo-01-c",   1, "1", 1),
    BurnSpec("opus56-castle-solo-01-d",   1, "1", 1),
    BurnSpec("opus56-castle-solo-01-e",   1, "1", 1),
    # 3. Matched Seed-2 solos (n=5)
    BurnSpec("opus56-castle-solo-02-a",   1, "2", 1),
    BurnSpec("opus56-castle-solo-02-b",   1, "2", 1),
    BurnSpec("opus56-castle-solo-02-c",   1, "2", 1),
    BurnSpec("opus56-castle-solo-02-d",   1, "2", 1),
    BurnSpec("opus56-castle-solo-02-e",   1, "2", 1),
    # 4. Matched Seed-2 teams (N=2, 3, 5, 10, 20)
    BurnSpec("opus56-castle-n2-02",       2, "2", 2),
    BurnSpec("opus56-castle-n3-02",       3, "2", 3),
    BurnSpec("opus56-castle-n5-02",       5, "2", 4),
    BurnSpec("opus56-castle-n10-02",     10, "2", 4),
    BurnSpec("opus56-castle-n20-02",     20, "2", 4),
]


def log(msg: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} [holiday-burn] {msg}", flush=True)


def is_complete(spec: BurnSpec) -> bool:
    mpath = RUNS_DIR / spec.name / "export" / "observer" / "run_manifest.json"
    if not mpath.exists():
        return False
    try:
        m = json.loads(mpath.read_text(encoding="utf-8"))
        return m.get("status") == "complete" and int(m.get("committed_days") or 0) >= spec.days
    except Exception:
        return False


def committed_days(name: str) -> int:
    db = RUNS_DIR / name / "run.sqlite"
    if not db.exists():
        return 0
    try:
        with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            row = c.execute("SELECT round FROM head WHERE id = 1").fetchone()
            return int(row[0]) if row else 0
    except Exception:
        return 0


def run_machine_only(spec: BurnSpec) -> None:
    run_dir = RUNS_DIR / spec.name
    db = run_dir / "run.sqlite"
    mc_out = run_dir / "machine_only.json"
    if mc_out.exists() or not db.exists():
        return
    log(f"Running Act II machine_only --to 400 for {spec.name}...")
    cmd = [sys.executable, str(ROOT / "tools" / "machine_only_fast.py"), str(run_dir), "--to", "400"]
    res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, timeout=240, creationflags=NO_WINDOW)
    if res.returncode == 0:
        log(f"Act II machine_only complete for {spec.name}")
    else:
        log(f"Act II machine_only warning for {spec.name} (rc={res.returncode}): {res.stderr[:200]}")


def write_status(active: str | None, info: dict | None, note: str) -> None:
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "active_run": active,
        "hard_week_ceiling_pct": HARD_WEEK_CEILING_PCT,
        "stop_week_pct": STOP_WEEK_PCT,
        "session_pause_pct": SESSION_PAUSE_PCT,
        "quota": info,
        "note": note,
        "runs": {s.name: {"days": committed_days(s.name), "complete": is_complete(s)} for s in QUEUE},
    }
    STATUS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def main() -> int:
    log(f"Starting Opus 5.6 holiday burn (stop_week={STOP_WEEK_PCT}%, ceiling={HARD_WEEK_CEILING_PCT}%, session_pause={SESSION_PAUSE_PCT}%)")
    for spec in QUEUE:
        if is_complete(spec):
            log(f"SKIP complete: {spec.name} ({committed_days(spec.name)}/{spec.days})")
            run_machine_only(spec)
            continue

        info = query_claude_usage(timeout=90)
        w_pct = float(info.get("week_all_pct") or 0.0)
        s_pct = float(info.get("session_pct") or 0.0)
        QUOTA_STATE_PATH.write_text(json.dumps({**info, "hard_stop": w_pct >= STOP_WEEK_PCT}, indent=2), encoding="utf-8")
        append_quota_csv(
            QUOTA_CSV_PATH,
            info=info,
            baseline_week_pct=BASELINE_WEEK_PCT,
            hard_week_ceiling_pct=HARD_WEEK_CEILING_PCT,
            stop_week_pct=STOP_WEEK_PCT,
            status="WEEK_CAP_STOP" if w_pct >= STOP_WEEK_PCT else "OK",
            active_runs=spec.name,
            note="pre-launch",
        )
        if w_pct >= STOP_WEEK_PCT:
            log(f"HARD STOP reached before {spec.name}: week_all={w_pct}% >= {STOP_WEEK_PCT}%")
            write_status(None, info, f"Stopped safely at week_all={w_pct}%")
            return 0

        log(f"LAUNCH {spec.name} (N={spec.seats}, seed={spec.seed}, day={committed_days(spec.name)}/100, week={w_pct}%, session={s_pct}%)")
        write_status(spec.name, info, "running")
        cmd = [
            sys.executable,
            str(ROOT / "tools" / "run_opus56_castle.py"),
            "--out", str(RUNS_DIR / spec.name),
            "--seats", str(spec.seats),
            "--days", str(spec.days),
            "--seed", str(spec.seed),
            "--workers", str(spec.workers),
            "--baseline-week-pct", str(BASELINE_WEEK_PCT),
            "--max-week-delta", str(HARD_WEEK_CEILING_PCT - BASELINE_WEEK_PCT),
            "--safety-margin", str(HARD_WEEK_CEILING_PCT - STOP_WEEK_PCT),
            "--session-pause-pct", str(SESSION_PAUSE_PCT),
            "--quota-state", str(QUOTA_STATE_PATH),
            "--quota-csv", str(QUOTA_CSV_PATH),
            "--owner-approved", "Owner Pruthvi Bhat, 2026-12-24 holiday burn (strict <=95% weekly cap)",
        ]
        proc = subprocess.run(cmd, cwd=str(ROOT), creationflags=NO_WINDOW)
        if proc.returncode == EXIT_WEEK_CAP:
            info2 = query_claude_usage(timeout=90)
            log(f"STOPPED cleanly on weekly cap during {spec.name} (week_all={info2.get('week_all_pct')}%)")
            write_status(None, info2, "Stopped cleanly on weekly cap")
            return 0
        if proc.returncode != 0:
            log(f"Run {spec.name} exited with rc={proc.returncode} (committed_days={committed_days(spec.name)}); continuing carefully")
            time.sleep(5)
            continue
        if is_complete(spec):
            log(f"COMPLETED {spec.name} (100/100)!")
            run_machine_only(spec)
    final_info = query_claude_usage(timeout=90)
    write_status(None, final_info, "Queue complete")
    log(f"All queued Opus 5.6 runs finished! week_all={final_info.get('week_all_pct')}%")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
