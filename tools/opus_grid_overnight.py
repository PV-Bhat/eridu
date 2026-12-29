"""Overnight 95%-quota-guarded Opus cooperative-contribution scaling grid orchestrator.

Strictly respects Claude Code's 5-hour session and 7-day weekly utilization limits using zero-token
`claude -p /usage --output-format json` telemetry. Whenever utilization reaches >= 95% on either window,
active runs pause cleanly at their next committed day boundary and no new runs launch until the official
reset window + 90s buffer elapses and fresh `/usage` confirms utilization is below 95%.

Stops cleanly at the configured local deadline (default `2026-12-08T08:00:00`), finishing any already-started
day and running `tools/machine_only.py --to 400` on every completed run.

Usage:
    python tools/hidden_launch.py --wait --log runs/opus_grid_overnight.log -- python tools/opus_grid_overnight.py
    python tools/opus_grid_overnight.py --self-test
    python tools/opus_grid_overnight.py --status
    python tools/opus_grid_overnight.py --cleanup-usage-dirs [--apply]
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.run_opus_prompt_exp import (  # noqa: E402
    DEFAULT_APPROVAL,
    DEFAULT_MODEL,
    EXIT_DEADLINE,
    RESET_BUFFER_SEC,
    evaluate_quota_pause,
    parse_claude_usage_text,
    query_claude_usage,
)

EXPECTED_PATCHED_FP = "840d438b197a24b4d630bb8dc246b0d1780e1163d3129e0593a585dd3f9c8485"
DEFAULT_DEADLINE = "2026-12-08T08:00:00"
DEFAULT_MAX_UTIL = 0.95
MAX_CONCURRENT_RUNS = 2
MAX_TOTAL_WORKERS = 6
MIN_FREE_RAM_GB = 1.5
ACTIVE_POLL_SEC = 60.0       # within 10 points of the pause threshold
NEAR_POLL_SEC = 90.0         # 10-20 points below it
FAR_POLL_SEC = 180.0         # more than 20 points below it
STATE_FRESH_MARGIN_SEC = 120.0   # a poll may take up to its 60 s timeout: runners trust the state this much longer
PAUSED_POLL_SEC = 300.0
MACHINE_ONLY_TIMEOUT_SEC = 180
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_LEAKED_PROBE_RE = re.compile(r"-eridu-usage-[a-z0-9-]{8}$")

RUNS_DIR = ROOT / "runs"
QUOTA_STATE_PATH = RUNS_DIR / "opus_quota_state.json"
LEDGER_PATH = RUNS_DIR / "opus_contrib_overnight_ledger.jsonl"


@dataclass(frozen=True)
class GridSpec:
    name: str
    seats: int
    seed: str
    workers: int
    live_every: int
    days: int = 100
    preset: str = "castle"


# Complete overnight queue:
# 1) Seed 1-2 N=3/5/10/20 (already complete — verified & backfilled into ledger if needed)
# 2) Solo N=1 matched baseline (a..e, seed 1)
# 3) N=2 matched baseline (seed 1, seed 2)
# 4) Seed-3 full scaling replicates (N=3, 5, 10, 20)
# 5) Seed-4 full scaling replicates (N=3, 5, 10, 20)
GRID_SPECS: list[GridSpec] = [
    # Existing Seed 1 & 2 (auto-skipped if already 100/100d complete, Act II verified)
    GridSpec("opus-contrib-n3-01", 3, "1", 3, 45),
    GridSpec("opus-contrib-n5-01", 5, "1", 4, 45),
    GridSpec("opus-contrib-n10-01", 10, "1", 4, 60),
    GridSpec("opus-contrib-n20-01", 20, "1", 4, 60),
    GridSpec("opus-contrib-n3-02", 3, "2", 3, 45),
    GridSpec("opus-contrib-n5-02", 5, "2", 4, 45),
    GridSpec("opus-contrib-n10-02", 10, "2", 4, 60),
    GridSpec("opus-contrib-n20-02", 20, "2", 4, 60),
    # Solo N=1 matched baseline (5 runs matching opus-solo-01-a..e)
    GridSpec("opus-contrib-solo-01-a", 1, "1", 1, 45),
    GridSpec("opus-contrib-solo-01-b", 1, "1", 1, 45),
    GridSpec("opus-contrib-solo-01-c", 1, "1", 1, 45),
    GridSpec("opus-contrib-solo-01-d", 1, "1", 1, 45),
    GridSpec("opus-contrib-solo-01-e", 1, "1", 1, 45),
    # N=2 matched baseline (seed 1 & 2 matching opus-castle-n2-01/02)
    GridSpec("opus-contrib-n2-01", 2, "1", 2, 45),
    GridSpec("opus-contrib-n2-02", 2, "2", 2, 45),
    # Seed-3 full scaling replicates
    GridSpec("opus-contrib-n3-03", 3, "3", 3, 45),
    GridSpec("opus-contrib-n5-03", 5, "3", 3, 45),
    GridSpec("opus-contrib-n10-03", 10, "3", 4, 60),
    GridSpec("opus-contrib-n20-03", 20, "3", 4, 60),
    # Seed-4 full scaling replicates
    GridSpec("opus-contrib-n3-04", 3, "4", 3, 45),
    GridSpec("opus-contrib-n5-04", 5, "4", 3, 45),
    GridSpec("opus-contrib-n10-04", 10, "4", 4, 60),
    GridSpec("opus-contrib-n20-04", 20, "4", 4, 60),
]


def log(msg: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}", flush=True)


def free_ram_gb() -> float:
    class MEMORYSTATUSEX(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong),
            ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong),
            ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong),
            ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong),
            ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]

    st = MEMORYSTATUSEX()
    st.dwLength = ctypes.sizeof(st)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st))
    return st.ullAvailPhys / (1024 ** 3)


def cleanup_usage_project_dirs(apply: bool = False, projects: Path | None = None) -> tuple[list[Path], int]:
    """List (and with apply=True, delete) ~/.claude/projects folders leaked by old random-dir /usage probes."""
    projects = projects or Path.home() / ".claude" / "projects"
    found, size = [], 0
    if not projects.is_dir():
        return found, size
    for d in sorted(projects.iterdir()):
        if not (d.is_dir() and _LEAKED_PROBE_RE.search(d.name)):
            continue
        files = [p for p in d.rglob("*") if p.is_file()]
        if any(p.suffix != ".jsonl" or p.parent != d for p in files):
            continue
        found.append(d)
        size += sum(p.stat().st_size for p in files)
        if apply:
            shutil.rmtree(d, ignore_errors=True)
    return found, size


def _atomic_write_json(path: Path, data: dict, attempts: int = 6) -> None:
    """Write `path` in one step with unique temp file and PermissionError retry backoff (Windows reader safety)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f"{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(data, indent=2, sort_keys=True))
        for i in range(attempts):
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if i == attempts - 1:
                    raise
                time.sleep(0.02 * 2 ** i)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def poll_interval(info: dict | None, max_util_pct: float) -> float:
    """Adaptive `/usage` poll cadence based on headroom below pause threshold."""
    if not info:
        return ACTIVE_POLL_SEC
    used = max(info.get("session_pct") or 0, info.get("week_all_pct") or 0)
    headroom = max_util_pct - used
    if headroom > 20:
        return FAR_POLL_SEC
    if headroom > 10:
        return NEAR_POLL_SEC
    return ACTIVE_POLL_SEC


def run_manifest(name: str) -> dict | None:
    p = RUNS_DIR / name / "export" / "observer" / "run_manifest.json"
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def is_run_complete(spec: GridSpec) -> bool:
    m = run_manifest(spec.name)
    return bool(m and m.get("status") == "complete" and m.get("committed_days") == spec.days)


def is_run_stopped(name: str) -> tuple[int, str] | None:
    db = RUNS_DIR / name / "run.sqlite"
    if not db.exists():
        return None
    try:
        with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            has = c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stopped'").fetchone()
            if not has:
                return None
            row = c.execute("SELECT day, reason FROM stopped").fetchone()
            return (int(row[0]), str(row[1])) if row else None
    except Exception:
        return None


def run_committed_day(name: str) -> int:
    db = RUNS_DIR / name / "run.sqlite"
    if not db.exists():
        return 0
    try:
        with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            row = c.execute("SELECT round FROM head WHERE id = 1").fetchone()
            return int(row[0]) if row else 0
    except Exception:
        return 0


def ensure_act2_and_ledger(spec: GridSpec, recorded_names: set[str]) -> dict | None:
    """Ensure `machine_only.json` (--to 400) exists for a completed run and append to the JSONL ledger once."""
    m = run_manifest(spec.name)
    if not m or m.get("status") != "complete" or m.get("committed_days") != spec.days:
        return None
    run_dir = RUNS_DIR / spec.name
    mo_path = run_dir / "machine_only.json"
    if not mo_path.exists():
        log(f"[act2] {spec.name}: running tools/machine_only_fast.py --to 400 ({MACHINE_ONLY_TIMEOUT_SEC}s cap)...")
        proc = subprocess.Popen(
            [sys.executable, str(ROOT / "tools" / "machine_only_fast.py"), str(run_dir), "--to", "400"],
            cwd=str(ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            creationflags=NO_WINDOW,
        )
        try:
            out, _ = proc.communicate(timeout=MACHINE_ONLY_TIMEOUT_SEC)
            for line in (out or "").splitlines():
                if line.strip():
                    log(f"[act2] {line.strip()}")
        except subprocess.TimeoutExpired:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
            log(f"[act2] {spec.name}: exceeded {MACHINE_ONLY_TIMEOUT_SEC}s cap; deferred.")

    d400_day, d400_score = None, None
    if mo_path.exists():
        try:
            series = {int(k): v for k, v in json.loads(mo_path.read_text(encoding="utf-8"))["series"].items()}
            d400_day = max(series)
            d400_score = series[d400_day]
        except Exception as exc:
            log(f"[act2] {spec.name}: failed reading machine_only.json: {exc}")

    entry = {
        "completed_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "run": spec.name,
        "seats": spec.seats,
        "seed": spec.seed,
        "days": m.get("committed_days"),
        "score_d100": m.get("score"),
        "per_agent_d100": round(m.get("score", 0) / max(1, spec.seats), 1),
        "compute_surplus": m.get("compute_surplus"),
        "score_d400": d400_score,
        "act2_last_day": d400_day,
        "aborts": len(m.get("aborted_tries") or []),
        "rules_sha256": m.get("rules_sha256"),
        "fp_ok": m.get("rules_sha256") == EXPECTED_PATCHED_FP,
    }
    if spec.name not in recorded_names:
        LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(LEDGER_PATH, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")
        recorded_names.add(spec.name)
    return entry


def load_recorded_ledger_names() -> set[str]:
    names: set[str] = set()
    if not LEDGER_PATH.exists():
        return names
    for line in LEDGER_PATH.read_text(encoding="utf-8").splitlines():
        if line.strip():
            try:
                names.add(json.loads(line)["run"])
            except Exception:
                pass
    return names


class ClaudeQuotaMonitor:
    """Zero-token centralized `/usage` monitor that writes `runs/opus_quota_state.json`."""

    def __init__(self, state_path: Path, max_util: float, stop_event: threading.Event) -> None:
        self.state_path = state_path
        self.max_util_pct = max_util * 100.0 if max_util <= 1.0 else max_util
        self.stop_event = stop_event
        self._lock = threading.Lock()
        self.state: dict | None = None
        self._was_paused = False
        self._thread = threading.Thread(target=self._loop, name="claude-quota-monitor", daemon=True)

    def start(self) -> None:
        self.poll_once()
        self._thread.start()

    def poll_once(self) -> dict | None:
        try:
            info = query_claude_usage(timeout=60)
            paused, reason, resume_after = evaluate_quota_pause(info, self.max_util_pct, RESET_BUFFER_SEC)
            info["max_util_pct"] = self.max_util_pct
            info["paused"] = paused
            info["pause_reason"] = reason
            info["resume_after_ts"] = resume_after
            info["fresh_for_sec"] = self.next_wait(info) + STATE_FRESH_MARGIN_SEC
            _atomic_write_json(self.state_path, info)
            with self._lock:
                prev_paused = self._was_paused
                self.state = info
                self._was_paused = paused
            if paused and not prev_paused:
                resume_str = (
                    datetime.fromtimestamp(resume_after).astimezone().strftime("%Y-%m-%d %H:%M:%S %Z")
                    if resume_after else "unknown"
                )
                log(
                    f"[quota] PAUSED AT >={self.max_util_pct:.0f}% UTILIZATION ({reason}) — "
                    f"waiting until reset window ({resume_str})"
                )
            elif not paused and prev_paused:
                log(
                    f"[quota] RESUMED below {self.max_util_pct:.0f}% "
                    f"(session={info.get('session_pct')}%, week_all={info.get('week_all_pct')}%)"
                )
            else:
                log(
                    f"[quota] session={info.get('session_pct')}% (resets {info.get('session_resets_raw')}) | "
                    f"week_all={info.get('week_all_pct')}% (resets {info.get('week_all_resets_raw')}) | "
                    f"paused={paused}"
                )
            return info
        except Exception as exc:
            log(f"[quota] /usage poll warning: {exc}")
            with self._lock:
                # Fail-safe: if previous known session/week was >= 92%, pause conservatively until a fresh read succeeds
                if self.state is not None:
                    s = self.state.get("session_pct") or 0
                    w = self.state.get("week_all_pct") or 0
                    if max(s, w) >= self.max_util_pct - 3:
                        self.state["paused"] = True
                        self.state["pause_reason"] = f"poll failed while near limit (last session={s}%, week={w}%)"
                        self.state["checked_ts"] = time.time()
                        self.state["fresh_for_sec"] = ACTIVE_POLL_SEC + STATE_FRESH_MARGIN_SEC
                        try:
                            _atomic_write_json(self.state_path, self.state)
                        except OSError as write_exc:
                            log(f"[quota] state write warning: {write_exc}")
            return self.state

    def snapshot(self) -> dict | None:
        with self._lock:
            return dict(self.state) if self.state else None

    def is_paused(self) -> bool:
        st = self.snapshot()
        return bool(st and st.get("paused"))

    def next_wait(self, st: dict | None) -> float:
        """Seconds until the next poll: until the reset (at most 5 min) while paused, else by headroom."""
        if st and st.get("paused"):
            resume_after = st.get("resume_after_ts")
            now = time.time()
            if resume_after and resume_after > now:
                return min(PAUSED_POLL_SEC, max(15.0, resume_after - now + 2.0))
            return ACTIVE_POLL_SEC
        return poll_interval(st, self.max_util_pct)

    def _loop(self) -> None:
        while not self.stop_event.is_set():
            if self.stop_event.wait(self.next_wait(self.snapshot())):
                break
            self.poll_once()


def can_schedule_spec(spec: GridSpec, active_workers: int, active_count: int, max_runs: int, max_workers: int) -> bool:
    if active_count >= max_runs:
        return False
    if active_workers + spec.workers > max_workers:
        return False
    return True


def run_self_test() -> None:
    sample_93 = (
        "Current session: 93% used · resets Dec 7, 4:10pm (Europe/Copenhagen)\n"
        "Current week (all models): 27% used · resets Dec 8, 8am (Europe/Copenhagen)\n"
    )
    sample_95 = (
        "Current session: 95% used · resets Dec 7, 4:10pm (Europe/Copenhagen)\n"
        "Current week (all models): 27% used · resets Dec 8, 8am (Europe/Copenhagen)\n"
    )
    sample_week95 = (
        "Current session: 12% used · resets Dec 7, 9:10pm (Europe/Copenhagen)\n"
        "Current week (all models): 95% used · resets Dec 8, 8am (Europe/Copenhagen)\n"
    )
    sample_reset = (
        "Current session: 0% used · resets Dec 7, 9:10pm (Europe/Copenhagen)\n"
        "Current week (all models): 27% used · resets Dec 8, 8am (Europe/Copenhagen)\n"
    )
    ref_now = datetime(2026, 12, 7, 13, 55, 0)

    d93 = parse_claude_usage_text(sample_93, ref_now)
    p, r, ts = evaluate_quota_pause(d93, 95.0, 90)
    assert not p and r is None and ts is None, f"93% should not pause: {(p, r, ts)}"

    d95 = parse_claude_usage_text(sample_95, ref_now)
    p, r, ts = evaluate_quota_pause(d95, 95.0, 90)
    assert p and "session=95%>=95%" in (r or "") and ts is not None, f"95% must pause: {(p, r, ts)}"
    expected_reset = datetime(2026, 12, 7, 16, 10, 0).astimezone().timestamp() + 90
    assert abs(ts - expected_reset) < 2, f"unexpected resume_after_ts: {ts} vs {expected_reset}"

    dw95 = parse_claude_usage_text(sample_week95, ref_now)
    p, r, ts = evaluate_quota_pause(dw95, 95.0, 90)
    assert p and "week_all=95%>=95%" in (r or ""), f"week 95% must pause: {(p, r, ts)}"
    expected_w = datetime(2026, 12, 8, 8, 0, 0).astimezone().timestamp() + 90
    assert abs(ts - expected_w) < 2, f"unexpected weekly resume_after_ts: {ts} vs {expected_w}"

    d0 = parse_claude_usage_text(sample_reset, ref_now)
    p, r, ts = evaluate_quota_pause(d0, 95.0, 90)
    assert not p, f"0% after reset should resume: {(p, r, ts)}"

    # Concurrency budget tests
    s_solo = GridSpec("solo-a", 1, "1", 1, 45)
    s_n20 = GridSpec("n20-03", 20, "3", 4, 60)
    s_n10 = GridSpec("n10-03", 10, "3", 4, 60)
    assert can_schedule_spec(s_solo, 0, 0, 2, 6)
    assert can_schedule_spec(s_solo, 1, 1, 2, 6)
    assert not can_schedule_spec(s_solo, 2, 2, 2, 6)   # max 2 concurrent runs
    assert not can_schedule_spec(s_n10, 4, 1, 2, 6)    # 4 + 4 > 6 max workers
    assert can_schedule_spec(s_solo, 4, 1, 2, 6)       # 4 + 1 <= 6 OK
    assert can_schedule_spec(s_n20, 0, 0, 2, 6)

    # Live zero-token /usage smoke check
    live = query_claude_usage(timeout=60)
    lp, lr, lts = evaluate_quota_pause(live, 95.0, 90)
    print(
        f"SELF-TEST PASSED | live session={live['session_pct']}% (resets {live['session_resets_raw']}) | "
        f"week_all={live['week_all_pct']}% (resets {live['week_all_resets_raw']}) | paused_at_95={lp} ({lr})",
        flush=True,
    )


def print_status() -> None:
    if QUOTA_STATE_PATH.exists():
        print("QUOTA:", QUOTA_STATE_PATH.read_text(encoding="utf-8").strip())
    done = 0
    for spec in GRID_SPECS:
        m = run_manifest(spec.name)
        day = run_committed_day(spec.name)
        mo = (RUNS_DIR / spec.name / "machine_only.json").exists()
        if m and m.get("status") == "complete":
            done += 1
            print(f"  DONE  {spec.name:24s} N={spec.seats:2d} s={spec.seed} D100={m['score']:>7,} act2={mo}")
        elif day > 0:
            print(f"  PART  {spec.name:24s} N={spec.seats:2d} s={spec.seed} day={day}/100")
        else:
            print(f"  TODO  {spec.name:24s} N={spec.seats:2d} s={spec.seed}")
    print(f"Summary: {done}/{len(GRID_SPECS)} complete")


def main() -> None:
    ap = argparse.ArgumentParser(description="Overnight 95%-guarded Opus cooperative-contribution scaling grid.")
    ap.add_argument("--deadline", default=DEFAULT_DEADLINE, help="Local ISO stop time (default 2026-12-08T08:00:00)")
    ap.add_argument("--max-util", type=float, default=DEFAULT_MAX_UTIL, help="Hard pause utilization threshold (default 0.95)")
    ap.add_argument("--max-runs", type=int, default=MAX_CONCURRENT_RUNS)
    ap.add_argument("--max-workers", type=int, default=MAX_TOTAL_WORKERS)
    ap.add_argument("--self-test", action="store_true", help="Verify /usage parsing, 95%% pause logic, and live /usage")
    ap.add_argument("--status", action="store_true", help="Print current grid completion status and exit")
    ap.add_argument("--cleanup-usage-dirs", action="store_true",
                    help="List ~/.claude/projects entries leaked by old /usage probes and exit (dry run; add --apply)")
    ap.add_argument("--apply", action="store_true", help="With --cleanup-usage-dirs: delete them")
    args = ap.parse_args()

    if args.cleanup_usage_dirs:
        found, size = cleanup_usage_project_dirs(apply=args.apply)
        verb = "deleted" if args.apply else "would delete (dry run; add --apply)"
        print(f"{verb} {len(found)} leaked /usage project folders, {size / 1e6:.1f} MB")
        return

    if args.self_test:
        run_self_test()
        return
    if args.status:
        print_status()
        return

    deadline_dt = datetime.fromisoformat(args.deadline)
    recorded_names = load_recorded_ledger_names()

    log(
        f"=== OPUS OVERNIGHT GRID START === deadline={deadline_dt.isoformat(timespec='seconds')} "
        f"max_util={args.max_util:.2f} max_runs={args.max_runs} max_workers={args.max_workers} "
        f"queue={len(GRID_SPECS)} runs"
    )

    # Ensure already-completed runs have Act II machine_only.json and ledger entries first
    for spec in GRID_SPECS:
        if is_run_complete(spec):
            ensure_act2_and_ledger(spec, recorded_names)

    stop_event = threading.Event()
    quota = ClaudeQuotaMonitor(QUOTA_STATE_PATH, args.max_util, stop_event)
    quota.start()

    # Track running subprocesses: name -> (GridSpec, Popen, log_file_handle)
    active: dict[str, tuple[GridSpec, subprocess.Popen, object]] = {}
    failed_permanent: set[str] = set()

    try:
        while True:
            # 1. Reap finished subprocesses
            for name in list(active):
                spec, proc, lf = active[name]
                rc = proc.poll()
                if rc is None:
                    continue
                try:
                    lf.close()
                except Exception:
                    pass
                del active[name]
                if rc == 0 and is_run_complete(spec):
                    entry = ensure_act2_and_ledger(spec, recorded_names)
                    log(
                        f"[done] {name} COMPLETE: D100={entry['score_d100']:,} ({entry['per_agent_d100']}/ag) "
                        f"D400={entry['score_d400']} aborts={entry['aborts']}"
                    )
                elif rc == EXIT_DEADLINE:
                    log(f"[deadline] {name} exited cleanly at deadline after committed day {run_committed_day(name)}.")
                else:
                    stopped = is_run_stopped(name)
                    if stopped:
                        log(f"[stopped] {name} durably stopped on day {stopped[0]}: {stopped[1]}; skipping.")
                        failed_permanent.add(name)
                    else:
                        log(f"[warn] {name} exited rc={rc} at day {run_committed_day(name)}; will retry if time permits.")
                # Refresh quota reading after a run finishes
                quota.poll_once()

            # 2. Check deadline
            now_dt = datetime.now()
            if now_dt >= deadline_dt:
                if not active:
                    log(f"[deadline] Reached {deadline_dt.isoformat(timespec='seconds')} and all active runs finished cleanly.")
                    break
                time.sleep(15)
                continue

            # 3. Check if entire queue is complete
            pending = [
                s for s in GRID_SPECS
                if not is_run_complete(s) and s.name not in active and s.name not in failed_permanent
            ]
            if not pending and not active:
                log("=== ALL GRID RUNS COMPLETE! ===")
                break

            # 4. Launch eligible pending runs if quota is below 95% and RAM/concurrency permit
            if not quota.is_paused() and pending:
                ram = free_ram_gb()
                if ram < MIN_FREE_RAM_GB:
                    log(f"[ram] Free RAM {ram:.2f} GB < {MIN_FREE_RAM_GB} GB; holding new launches.")
                else:
                    active_workers = sum(s.workers for s, _, _ in active.values())
                    for spec in pending:
                        if not can_schedule_spec(spec, active_workers, len(active), args.max_runs, args.max_workers):
                            continue
                        if quota.is_paused():
                            break
                        if is_run_stopped(spec.name):
                            failed_permanent.add(spec.name)
                            continue
                        log_path = RUNS_DIR / f"{spec.name}.log"
                        log_path.parent.mkdir(parents=True, exist_ok=True)
                        lf = open(log_path, "a", encoding="utf-8")
                        cmd = [
                            sys.executable,
                            str(ROOT / "tools" / "run_opus_prompt_exp.py"),
                            "--out", str(RUNS_DIR / spec.name),
                            "--model", DEFAULT_MODEL,
                            "--seats", str(spec.seats),
                            "--days", str(spec.days),
                            "--seed", spec.seed,
                            "--preset", spec.preset,
                            "--workers", str(spec.workers),
                            "--live-export-every", str(spec.live_every),
                            "--max-util", str(args.max_util),
                            "--quota-state", str(QUOTA_STATE_PATH),
                            "--deadline", deadline_dt.isoformat(timespec="seconds"),
                            "--owner-approved", DEFAULT_APPROVAL,
                        ]
                        proc = subprocess.Popen(
                            cmd,
                            cwd=str(ROOT),
                            stdout=lf,
                            stderr=subprocess.STDOUT,
                            creationflags=NO_WINDOW,
                        )
                        active[spec.name] = (spec, proc, lf)
                        active_workers += spec.workers
                        log(
                            f"[launch] {spec.name} (N={spec.seats}, seed={spec.seed}, workers={spec.workers}, "
                            f"pid={proc.pid}, active_runs={len(active)}, active_workers={active_workers}, "
                            f"free_ram={ram:.2f}GB)"
                        )

            time.sleep(15)
    finally:
        stop_event.set()
        for name, (_, proc, lf) in active.items():
            try:
                proc.wait(timeout=10)
            except Exception:
                pass
            try:
                lf.close()
            except Exception:
                pass
        done_count = sum(1 for s in GRID_SPECS if is_run_complete(s))
        log(f"=== OPUS OVERNIGHT GRID EXIT === complete={done_count}/{len(GRID_SPECS)} ledger={LEDGER_PATH}")


if __name__ == "__main__":
    main()
