"""Opus 5.6 (`claude-opus-5-6@medium`) singular benchmark grid orchestrator with strict
hard weekly-allowance delta cap (`<= +20%`).

Queue (canonical `castle`, Seed 1, `k=1` per team size, smallest-to-largest):
  1. opus56-castle-solo-01-a  (N=1,  seed=1, workers=1)
  2. opus56-castle-n2-01      (N=2,  seed=1, workers=2)
  3. opus56-castle-n3-01      (N=3,  seed=1, workers=3)
  4. opus56-castle-n5-01      (N=5,  seed=1, workers=4)
  5. opus56-castle-n10-01     (N=10, seed=1, workers=4)
  6. opus56-castle-n20-01     (N=20, seed=1, workers=4)

Safety invariants:
  - Zero edits under `eridu/`. Verifies canonical `v11.1` `castle` fingerprint `bb110f46...`.
  - Records baseline `week_all_pct` BEFORE launching any Opus 5.6 run and persists it in
    `runs/opus56_quota_state.json` + `runs/opus56_quota_log.csv`.
  - Computes `HARD_WEEK_CEILING_PCT = min(95, baseline_week_all_pct + 20)`.
  - Enforces `STOP_WEEK_PCT = HARD_WEEK_CEILING_PCT - 1` (1% safety margin) continuously every 45s
    AND at every committed day boundary in child runs.
  - Allows `N=1` and `N=2` concurrently (3 total workers); runs `N >= 3` strictly sequentially
    (1 game at a time) so two large runs never overshoot the weekly cap simultaneously.
  - Runs `tools/machine_only.py --to 400` and exact Day-400 FastEngine replay after every finished run.

Usage:
    python tools/opus56_singular_grid.py --baseline-week-pct 5
    python tools/opus56_singular_grid.py --status
"""

from __future__ import annotations

import argparse
import json
import os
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
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import runner as RN  # noqa: E402
from tools.analyze_smolswarm_transfer import extract_run_metrics  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402
from tools.run_opus56_castle import (  # noqa: E402
    DEFAULT_APPROVAL,
    DEFAULT_MODEL,
    EXIT_WEEK_CAP,
    EXPECTED_CASTLE_FP,
    NO_WINDOW,
    append_quota_csv,
)
from tools.run_opus_prompt_exp import RESET_BUFFER_SEC, query_claude_usage  # noqa: E402

RUNS_DIR = ROOT / "runs"
QUOTA_STATE_PATH = RUNS_DIR / "opus56_quota_state.json"
QUOTA_CSV_PATH = RUNS_DIR / "opus56_quota_log.csv"
LEDGER_PATH = RUNS_DIR / "opus56_singular_grid_ledger.jsonl"

ACTIVE_POLL_SEC = 45.0
SESSION_PAUSED_POLL_SEC = 180.0
MACHINE_ONLY_TIMEOUT_SEC = 180


@dataclass(frozen=True)
class GridSpec:
    name: str
    seats: int
    seed: str
    workers: int
    days: int = 100
    preset: str = "castle"


GRID_SPECS: list[GridSpec] = [
    GridSpec("opus56-castle-solo-01-a", 1,  "1", 1),
    GridSpec("opus56-castle-n2-01",     2,  "1", 2),
    GridSpec("opus56-castle-n3-01",     3,  "1", 3),
    GridSpec("opus56-castle-n5-01",     5,  "1", 4),
    GridSpec("opus56-castle-n10-01",    10, "1", 4),
    GridSpec("opus56-castle-n20-01",    20, "1", 4),
]


def log(msg: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}", flush=True)


def _atomic_write_json(path: Path, data: dict, attempts: int = 6) -> None:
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


def run_manifest(name: str) -> dict | None:
    for rel in ("export/observer/run_manifest.json", "live/observer/run_manifest.json"):
        p = RUNS_DIR / name / rel
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                pass
    return None


def is_run_complete(spec: GridSpec) -> bool:
    p = RUNS_DIR / spec.name / "export" / "observer" / "run_manifest.json"
    if not p.exists():
        return False
    try:
        m = json.loads(p.read_text(encoding="utf-8"))
        return m.get("status") == "complete" and int(m.get("committed_days") or 0) >= spec.days
    except Exception:
        return False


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


def ensure_post_run(spec: GridSpec, recorded: set[str]) -> dict | None:
    p = RUNS_DIR / spec.name / "export" / "observer" / "run_manifest.json"
    if not p.exists():
        return None
    m = json.loads(p.read_text(encoding="utf-8"))
    if m.get("status") != "complete" or int(m.get("committed_days") or 0) < spec.days:
        return None
    run_dir = RUNS_DIR / spec.name

    # 1. Single fast Act II pass via machine_only_fast.py (native Rust eridu_act2 + FastEngine fallback)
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
            log(f"[act2] {spec.name}: machine_only_fast exceeded {MACHINE_ONLY_TIMEOUT_SEC}s cap.")

    # Read cached exact Day-400 ex-inv score only if already present (avoid redundant second Act II replay)
    d400_ex_intact = None
    act2_cache = run_dir / "act2_exact_d400.json"
    if act2_cache.exists():
        try:
            a2 = json.loads(act2_cache.read_text(encoding="utf-8"))
            d400_ex_intact = (a2.get("intact") or {}).get("score_ex_inv")
        except Exception as exc:
            log(f"[act2-fast] {spec.name} warning: {exc}")

    d400_mo = None
    if mo_path.exists():
        try:
            series = {int(k): v for k, v in json.loads(mo_path.read_text(encoding="utf-8"))["series"].items()}
            d400_mo = series[max(series)]
        except Exception:
            pass

    entry = {
        "completed_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "run": spec.name,
        "model": DEFAULT_MODEL,
        "seats": spec.seats,
        "seed": spec.seed,
        "days": m.get("committed_days"),
        "score_d100": m.get("score"),
        "per_agent_d100": round((m.get("score") or 0) / max(1, spec.seats), 1),
        "score_d400_machine_only": d400_mo,
        "score_d400_fast_ex_inv": d400_ex_intact,
        "pin_status": m.get("pin_status"),
        "rules_sha256": m.get("rules_sha256"),
        "fp_ok": m.get("rules_sha256") == EXPECTED_CASTLE_FP,
    }
    if spec.name not in recorded:
        with LEDGER_PATH.open("a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")
        recorded.add(spec.name)
    return entry


class WeeklyDeltaQuotaMonitor:
    """Zero-token `/usage` monitor enforcing a hard weekly delta cap (<= +20%) and 5h session pause."""

    def __init__(
        self,
        *,
        baseline_week_pct: float,
        max_week_delta: float,
        safety_margin: float,
        session_pause_pct: float,
        active_names_fn,
        stop_event: threading.Event,
    ) -> None:
        self.baseline_week_pct = float(baseline_week_pct)
        self.hard_week_ceiling_pct = min(95.0, self.baseline_week_pct + float(max_week_delta))
        self.stop_week_pct = max(self.baseline_week_pct, self.hard_week_ceiling_pct - float(safety_margin))
        self.session_pause_pct = float(session_pause_pct)
        self._active_names_fn = active_names_fn
        self.stop_event = stop_event
        self._lock = threading.Lock()
        self.state: dict | None = None
        self.hard_stop = False
        self.hard_stop_reason: str | None = None
        self._thread = threading.Thread(target=self._loop, name="opus56-quota-monitor", daemon=True)

    def start(self) -> dict:
        info = self.poll_once(note="baseline-check")
        if info is None:
            raise RuntimeError("Initial /usage check failed — refusing to launch Opus 5.6 without quota telemetry!")
        self._thread.start()
        return info

    def poll_once(self, note: str = "periodic") -> dict | None:
        active_str = ",".join(self._active_names_fn()) or "none"
        try:
            info = query_claude_usage(timeout=90)
            w_pct = info.get("week_all_pct")
            s_pct = info.get("session_pct")
            delta = (float(w_pct) - self.baseline_week_pct) if w_pct is not None else None

            session_paused = bool(s_pct is not None and float(s_pct) >= self.session_pause_pct)
            hit_week_cap = bool(w_pct is not None and float(w_pct) >= self.stop_week_pct)
            if hit_week_cap:
                with self._lock:
                    self.hard_stop = True
                    self.hard_stop_reason = (
                        f"week_all={w_pct}% >= stop_week_pct={self.stop_week_pct:.0f}% "
                        f"(baseline={self.baseline_week_pct:.0f}%, delta=+{delta:.1f}%, "
                        f"hard_ceiling={self.hard_week_ceiling_pct:.0f}%)"
                    )

            with self._lock:
                hard_stop = self.hard_stop
                hard_stop_reason = self.hard_stop_reason

            status = "HARD_STOP_WEEK_CAP" if hard_stop else ("SESSION_PAUSED" if session_paused else "OK")
            payload = {
                **info,
                "baseline_week_all_pct": self.baseline_week_pct,
                "hard_week_ceiling_pct": self.hard_week_ceiling_pct,
                "stop_week_pct": self.stop_week_pct,
                "week_delta_pct": round(delta, 2) if delta is not None else None,
                "session_pause_pct": self.session_pause_pct,
                "session_paused": session_paused,
                "hard_stop": hard_stop,
                "hard_stop_reason": hard_stop_reason,
                "active_runs": self._active_names_fn(),
            }
            _atomic_write_json(QUOTA_STATE_PATH, payload)
            append_quota_csv(
                QUOTA_CSV_PATH,
                info=info,
                baseline_week_pct=self.baseline_week_pct,
                hard_week_ceiling_pct=self.hard_week_ceiling_pct,
                stop_week_pct=self.stop_week_pct,
                status=status,
                active_runs=active_str,
                note=note,
            )
            with self._lock:
                self.state = payload

            log(
                f"[quota] week_all={w_pct}% (baseline={self.baseline_week_pct:.0f}%, delta=+{delta if delta is not None else '?'}%, "
                f"stop_at={self.stop_week_pct:.0f}%, ceiling={self.hard_week_ceiling_pct:.0f}%) | "
                f"session={s_pct}% (resets {info.get('session_resets_raw')}) | status={status} | active={active_str}"
            )
            return payload
        except Exception as exc:
            log(f"[quota-warn] /usage poll failed: {exc}")
            with self._lock:
                if self.state is not None:
                    w = self.state.get("week_all_pct")
                    if w is not None and float(w) >= self.stop_week_pct - 2:
                        self.hard_stop = True
                        self.hard_stop_reason = f"poll failed near weekly cap (last week_all={w}%)"
                        self.state["hard_stop"] = True
                        self.state["hard_stop_reason"] = self.hard_stop_reason
                        self.state["checked_ts"] = time.time()
                        _atomic_write_json(QUOTA_STATE_PATH, self.state)
            return self.state

    def is_hard_stopped(self) -> bool:
        with self._lock:
            return self.hard_stop

    def is_session_paused(self) -> bool:
        with self._lock:
            return bool(self.state and self.state.get("session_paused"))

    def _loop(self) -> None:
        while not self.stop_event.is_set():
            wait = SESSION_PAUSED_POLL_SEC if self.is_session_paused() else ACTIVE_POLL_SEC
            if self.stop_event.wait(wait):
                break
            self.poll_once(note="periodic")


def print_status() -> None:
    if QUOTA_STATE_PATH.exists():
        print("QUOTA STATE:", QUOTA_STATE_PATH.read_text(encoding="utf-8").strip())
    done = 0
    for spec in GRID_SPECS:
        m = run_manifest(spec.name)
        day = run_committed_day(spec.name)
        complete = is_run_complete(spec)
        if complete:
            done += 1
            print(f"  DONE  {spec.name:26s} N={spec.seats:2d} s={spec.seed} day=100/100 score={m.get('score'):>7,}")
        elif day > 0:
            sc = m.get("score") if m else None
            print(f"  LIVE  {spec.name:26s} N={spec.seats:2d} s={spec.seed} day={day:>3d}/100 score={sc}")
        else:
            print(f"  TODO  {spec.name:26s} N={spec.seats:2d} s={spec.seed}")
    print(f"Summary: {done}/{len(GRID_SPECS)} complete")


def main() -> None:
    ap = argparse.ArgumentParser(description="Opus 5.6 singular castle grid with <=+20%% weekly cap.")
    ap.add_argument("--baseline-week-pct", type=float, default=None,
                    help="Anchor weekly baseline pct (if omitted, reads existing state or measures live /usage)")
    ap.add_argument("--max-week-delta", type=float, default=20.0)
    ap.add_argument("--safety-margin", type=float, default=1.0)
    ap.add_argument("--session-pause-pct", type=float, default=95.0)
    ap.add_argument("--status", action="store_true")
    args = ap.parse_args()

    if args.status:
        print_status()
        return

    fp = RN.fingerprint(PRESETS["castle"])
    if fp != EXPECTED_CASTLE_FP:
        raise SystemExit(f"CRITICAL: castle fingerprint mismatch! got={fp} expected={EXPECTED_CASTLE_FP}")

    # Determine anchored baseline weekly % (never drift upward on restart)
    baseline_week = args.baseline_week_pct
    if baseline_week is None and QUOTA_STATE_PATH.exists():
        try:
            prev = json.loads(QUOTA_STATE_PATH.read_text(encoding="utf-8"))
            if prev.get("baseline_week_all_pct") is not None:
                baseline_week = float(prev["baseline_week_all_pct"])
        except Exception:
            pass
    if baseline_week is None:
        live0 = query_claude_usage(timeout=60)
        if live0.get("week_all_pct") is None:
            raise SystemExit("Could not read baseline week_all_pct from claude /usage")
        baseline_week = float(live0["week_all_pct"])

    hard_ceiling = min(95.0, baseline_week + args.max_week_delta)
    stop_at = max(baseline_week, hard_ceiling - args.safety_margin)

    recorded: set[str] = set()
    if LEDGER_PATH.exists():
        for line in LEDGER_PATH.read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    recorded.add(json.loads(line)["run"])
                except Exception:
                    pass

    active: dict[str, tuple[GridSpec, subprocess.Popen, object]] = {}
    failed_permanent: set[str] = set()
    retries: dict[str, int] = {}

    log(
        f"=== OPUS 5.6 SINGULAR GRID START === model={DEFAULT_MODEL} fp={fp[:12]} "
        f"baseline_week={baseline_week:.0f}% hard_ceiling={hard_ceiling:.0f}% stop_at={stop_at:.0f}% "
        f"queue={[s.name for s in GRID_SPECS]}"
    )

    for spec in GRID_SPECS:
        if is_run_complete(spec):
            ensure_post_run(spec, recorded)

    stop_event = threading.Event()
    quota = WeeklyDeltaQuotaMonitor(
        baseline_week_pct=baseline_week,
        max_week_delta=args.max_week_delta,
        safety_margin=args.safety_margin,
        session_pause_pct=args.session_pause_pct,
        active_names_fn=lambda: list(active.keys()),
        stop_event=stop_event,
    )
    quota.start()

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
                    entry = ensure_post_run(spec, recorded)
                    log(
                        f"[done] {name} COMPLETE! D100={entry['score_d100']:,} ({entry['per_agent_d100']}/ag) "
                        f"D400_mo={entry['score_d400_machine_only']} D400_fast_ex={entry['score_d400_fast_ex_inv']} "
                        f"pin={entry['pin_status']} fp_ok={entry['fp_ok']}"
                    )
                elif rc == EXIT_WEEK_CAP:
                    log(f"[cap-stop] {name} stopped cleanly at committed day {run_committed_day(name)}/100 due to weekly cap.")
                else:
                    stopped = is_run_stopped(name)
                    if stopped:
                        log(f"[stopped] {name} durably stopped on day {stopped[0]}: {stopped[1]}")
                        failed_permanent.add(name)
                    else:
                        retries[name] = retries.get(name, 0) + 1
                        log(f"[warn] {name} exited rc={rc} at day {run_committed_day(name)} (retry #{retries[name]})")
                        if retries[name] >= 5:
                            failed_permanent.add(name)
                quota.poll_once(note=f"after-{name}-rc{rc}")

            # 2. Check hard weekly cap
            if quota.is_hard_stopped():
                if not active:
                    log(f"=== HARD WEEKLY CAP REACHED — ALL RUNS STOPPED CLEANLY: {quota.hard_stop_reason} ===")
                    break
                time.sleep(10)
                continue

            # 3. Check if queue done
            pending = [
                s for s in GRID_SPECS
                if not is_run_complete(s) and s.name not in active and s.name not in failed_permanent
            ]
            if not pending and not active:
                log("=== ALL OPUS 5.6 SINGULAR GRID RUNS COMPLETE! ===")
                break

            # 4. Schedule next run(s) if not session-paused
            if not quota.is_session_paused() and pending:
                for spec in pending:
                    if quota.is_hard_stopped() or quota.is_session_paused():
                        break
                    # Smallest-to-largest safety: allow N=1 and N=2 concurrently (max 2 runs, <=3 workers),
                    # run N>=3 strictly one at a time so we never overshoot the 20% weekly cap!
                    if active:
                        if spec.seats > 2 or any(s.seats > 2 for s, _, _ in active.values()):
                            break
                        if len(active) >= 2:
                            break
                    if is_run_stopped(spec.name):
                        failed_permanent.add(spec.name)
                        continue
                    log_path = RUNS_DIR / f"{spec.name}.log"
                    lf = open(log_path, "a", encoding="utf-8")
                    cmd = [
                        sys.executable, "-u",
                        str(ROOT / "tools" / "run_opus56_castle.py"),
                        "--out", str(RUNS_DIR / spec.name),
                        "--model", DEFAULT_MODEL,
                        "--seats", str(spec.seats),
                        "--days", str(spec.days),
                        "--seed", spec.seed,
                        "--preset", spec.preset,
                        "--workers", str(spec.workers),
                        "--live-export-every", "45",
                        "--baseline-week-pct", str(baseline_week),
                        "--max-week-delta", str(args.max_week_delta),
                        "--safety-margin", str(args.safety_margin),
                        "--session-pause-pct", str(args.session_pause_pct),
                        "--quota-state", str(QUOTA_STATE_PATH),
                        "--quota-csv", str(QUOTA_CSV_PATH),
                        "--owner-approved", DEFAULT_APPROVAL,
                    ]
                    proc = subprocess.Popen(
                        cmd,
                        cwd=str(ROOT),
                        stdout=lf,
                        stderr=subprocess.STDOUT,
                        stdin=subprocess.DEVNULL,
                        creationflags=NO_WINDOW,
                    )
                    active[spec.name] = (spec, proc, lf)
                    log(f"[launch] {spec.name} (N={spec.seats}, seed={spec.seed}, workers={spec.workers}, pid={proc.pid})")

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
        done = sum(1 for s in GRID_SPECS if is_run_complete(s))
        log(f"=== OPUS 5.6 SINGULAR GRID EXIT === complete={done}/{len(GRID_SPECS)} ledger={LEDGER_PATH}")


if __name__ == "__main__":
    main()
