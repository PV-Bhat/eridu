"""Rigorous N=1 (solo) and N=2 scaling grid launcher for Project ERiDU v11.1 (`castle` preset).

Owner approval (2026-12-02 17:53 local):
  "I give you permission to start running it now... continue doing the single agent testing and ensure
   all of the curves that we scale go back to one agent and two agent runs as well. GPT-6.2-SOL,
   GPT-6.2-Astra, Gemini Neon, Gemini Hydrogen, and Opus (conserve Claude limits; NO Fable until weekend)."

Strictly more rigorous than prior ad-hoc launchers:
  1. Verifies exact ERiDU v11.1 `castle` engine fingerprint (`bb110f46...`) before launching anything.
  2. Enforces the N=1/N=2 Zero-Silent-Failure Gate: because `FAILED_SEATS_ABORT = 2` allows a single
     failed wake on N=1 (or 1 of 2 on N=2) to slip into a committed day, every completed journal is
     inspected row-by-row in `attempts` for committed transport failures, unaccepted wakes, and pin status.
  3. Runs full `eridu.audit.audit(run.sqlite)` + `tools/machine_only.py --to 400` automatically on every
     completed game (and backfills `machine_only.json` on existing `opus-solo-*` runs at 0 API cost).
  4. Enforces generous provider quota reserves (Codex >= 25% weekly; Gemini >= 25% 5h & >= 30% weekly;
     Claude Opus ONLY N=2 seeds 1-2 = ~0.2% weekly, ZERO Fable) and free RAM >= 1.2 GB.
  5. Records full structured provenance per game in `runs/solo_n2_ledger.jsonl`.

Usage (launch headlessly via `tools/hidden_launch.py`):
    python solo_n2_rigorous_grid.py claude
    python solo_n2_rigorous_grid.py codex
    python solo_n2_rigorous_grid.py gemini
    python solo_n2_rigorous_grid.py status
"""

from __future__ import annotations

import ctypes
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(REPO / "tools"))
sys.path.insert(0, r"C:\Users\astro\Desktop\Agent-Market\.claude\worktrees\arkenos-cli-control-4c4bca")

from eridu import runner as RN  # noqa: E402
from eridu.audit import audit  # noqa: E402
import machine_only as MO  # noqa: E402
from run_game import PRESETS  # noqa: E402

EXPECTED_CASTLE_FP = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
HERE = Path(__file__).resolve().parent
CODEX_WRAP = str(HERE / "run_with_codex_timeout_e11.py")
LEDGER_PATH = REPO / "runs" / "solo_n2_ledger.jsonl"
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
APPROVAL = (
    '2026-12-02 owner: "Run rigorous N=1 and N=2 scaling sweeps for Sol, Astra, Neon, Hydrogen, '
    'and Opus (conserving Claude limits; no Fable until weekend)"'
)

# Lane safety floors
CODEX_MIN_WEEKLY_PCT = 25.0
CODEX_PAUSE_WEEKLY_PCT = 22.0
GEMINI_MIN_WEEKLY_PCT = 30.0
GEMINI_PAUSE_5H_PCT = 25.0
GEMINI_RESUME_5H_PCT = 45.0
MIN_FREE_RAM_GB = 1.2

LEDGER_LOCK = threading.Lock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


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

    stat = MEMORYSTATUSEX()
    stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))
    return stat.ullAvailPhys / (1024 ** 3)


def wait_for_ram() -> None:
    while free_ram_gb() < MIN_FREE_RAM_GB:
        log(f"[ram] Free RAM {free_ram_gb():.2f} GB < {MIN_FREE_RAM_GB} GB; waiting 30s...")
        time.sleep(30)


def check_fingerprint() -> str:
    fp = RN.fingerprint(PRESETS["castle"])
    if fp != EXPECTED_CASTLE_FP:
        raise RuntimeError(f"Castle fingerprint mismatch! expected={EXPECTED_CASTLE_FP} actual={fp}")
    return fp


def journal_day(name: str) -> int:
    db = REPO / "runs" / name / "run.sqlite"
    if not db.exists():
        return 0
    try:
        with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            row = c.execute("SELECT round FROM head WHERE id = 1").fetchone()
            return int(row[0]) if row else 0
    except Exception:
        return -1


def inspect_journal_rigor(name: str) -> dict:
    """Deep rigor inspection of a completed SQLite journal beyond basic audit()."""
    run_dir = REPO / "runs" / name
    db_path = run_dir / "run.sqlite"
    rep = audit(db_path)
    committed_try = rep["committed_try"]

    committed_wakes = 0
    committed_transport_failures = 0
    committed_unaccepted_final = 0
    unverified_pins = 0
    input_tokens = 0
    output_tokens = 0
    cost_usd = 0.0
    total_attempts = 0

    with closing(sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True, timeout=15)) as db:
        config = json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
        seats = config["seats"]
        by_day_seat: dict[tuple[int, str], list[tuple]] = {}
        for day, try_no, seat, k, receipt_raw, accepted, pin_status in db.execute(
            "SELECT day, try, seat, attempt, receipt, accepted, pin_status FROM attempts ORDER BY day, try, seat, attempt"
        ):
            total_attempts += 1
            rec = json.loads(receipt_raw)
            usage = rec.get("usage") or {}
            input_tokens += int(usage.get("input_tokens") or 0)
            output_tokens += int(usage.get("output_tokens") or 0)
            cost_usd += float(rec.get("cost_usd") or 0.0)
            if committed_try.get(day) == try_no:
                by_day_seat.setdefault((day, seat), []).append((k, rec, bool(accepted), pin_status))

        for (day, seat), rows in by_day_seat.items():
            committed_wakes += 1
            if not any(acc for _, _, acc, _ in rows):
                committed_unaccepted_final += 1
            for _, rec, _, pin_status in rows:
                if rec.get("transport") != "ok":
                    committed_transport_failures += 1
                if pin_status and pin_status != "verified":
                    unverified_pins += 1

    # Ensure Act II machine_only continuation to Day 400 exists (bounded so mega-cities don't stall LLM lanes)
    mo_path = run_dir / "machine_only.json"
    mo_last_day = None
    mo_last_score = None
    if rep["days"] == 100:
        if not mo_path.exists():
            log(f"{name}: running Act II machine_only -> D400 (180s cap)...")
            mo_proc = subprocess.Popen(
                [sys.executable, "tools/machine_only.py", str(run_dir), "--to", "400"],
                cwd=REPO,
                creationflags=NW,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            try:
                mo_proc.wait(timeout=180)
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill", "/PID", str(mo_proc.pid), "/T", "/F"], capture_output=True, creationflags=NW)
                log(f"{name}: Act II machine_only exceeded 180s (mega-city deferred; run tools/machine_only.py offline).")
        if mo_path.exists():
            mo_data = json.loads(mo_path.read_text(encoding="utf-8"))
            series_int = {int(k): v for k, v in mo_data["series"].items()}
            mo_last_day = max(series_int)
            mo_last_score = series_int[mo_last_day]

    clean = (
        rep["days"] == 100
        and rep["fingerprint"] == EXPECTED_CASTLE_FP
        and committed_unaccepted_final == 0
        and unverified_pins == 0
    )
    return {
        "timestamp": now_iso(),
        "run": name,
        "seats": len(seats),
        "seed": config["seed"],
        "model": next(iter(config["models"].values())),
        "days": rep["days"],
        "score_d100": rep["score"],
        "per_agent_d100": round(rep["score"] / max(1, len(seats)), 1),
        "compute_surplus": rep.get("compute_surplus"),
        "score_d400": mo_last_score,
        "act2_last_day": mo_last_day,
        "fingerprint": rep["fingerprint"],
        "total_attempts": total_attempts,
        "committed_wakes": committed_wakes,
        "committed_transport_failures": committed_transport_failures,
        "committed_unaccepted_final": committed_unaccepted_final,
        "unverified_pins": unverified_pins,
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "cost_usd": round(cost_usd, 4),
        "clean": clean,
    }


def record_ledger(entry: dict) -> None:
    with LEDGER_LOCK:
        LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(LEDGER_PATH, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")


# ------------------------------------------------------------------ Quota Pollers

class CodexGuard:
    def __init__(self) -> None:
        self.weekly: float | None = None
        self.reset: str | None = None
        self._stop = False
        self._thread = threading.Thread(target=self._poll, daemon=True)
        self._thread.start()
        for _ in range(15):
            if self.weekly is not None:
                break
            time.sleep(2)

    def _poll(self) -> None:
        import quota_poll  # noqa: E402

        while not self._stop:
            try:
                buckets = quota_poll.codex_usage(45)["buckets"]
                w = [b for b in buckets if b["window"] == "weekly"][0]
                self.weekly = round(float(w["remaining"]) * 100.0, 1)
                self.reset = w.get("resets")
                log(f"[codex-quota] weekly={self.weekly}% (resets {self.reset})")
            except Exception as exc:
                log(f"[codex-quota] poll warning: {exc!r}")
            time.sleep(90)

    def can_start(self) -> bool:
        return self.weekly is None or self.weekly >= CODEX_MIN_WEEKLY_PCT

    def must_pause(self) -> bool:
        return self.weekly is not None and self.weekly < CODEX_PAUSE_WEEKLY_PCT

    def summary(self) -> dict:
        return {"codex_weekly_pct": self.weekly, "codex_reset": self.reset}


class GeminiGuard:
    def __init__(self) -> None:
        self.weekly: int | None = None
        self.five_h: int | None = None
        self._stop = False
        self._usage_dir = Path(tempfile.mkdtemp(prefix="eridu-agy-usage-"))
        self._thread = threading.Thread(target=self._poll, daemon=True)
        self._thread.start()
        for _ in range(15):
            if self.weekly is not None:
                break
            time.sleep(2)

    def _poll(self) -> None:
        while not self._stop:
            try:
                proc = subprocess.run(
                    ["powershell", "-NoProfile", "-Command", f"Set-Location '{self._usage_dir}'; agy -p=/usage --output-format json"],
                    capture_output=True,
                    text=True,
                    timeout=60,
                    creationflags=NW,
                )
                data = json.loads(proc.stdout)
                text = data.get("response", "")
                m_w = re.search(r"Gemini Models\tWeekly Limit Remaining\t(\d+)%", text)
                m_5 = re.search(r"Gemini Models\tFive Hour Limit Remaining\t(\d+)%", text)
                if m_w and m_5:
                    self.weekly = int(m_w.group(1))
                    self.five_h = int(m_5.group(1))
                    log(f"[gemini-quota] weekly={self.weekly}%, 5h={self.five_h}%")
            except Exception as exc:
                log(f"[gemini-quota] poll warning: {exc!r}")
            time.sleep(90)

    def weekly_exhausted(self) -> bool:
        return self.weekly is not None and self.weekly < GEMINI_MIN_WEEKLY_PCT

    def must_pause_5h(self) -> bool:
        return self.five_h is not None and self.five_h < GEMINI_PAUSE_5H_PCT

    def wait_until_ready(self) -> bool:
        while True:
            if self.weekly_exhausted():
                log(f"[gemini-quota] weekly {self.weekly}% < {GEMINI_MIN_WEEKLY_PCT}% reserve: stopping lane cleanly.")
                return False
            if self.five_h is None or self.five_h >= GEMINI_RESUME_5H_PCT or not self.must_pause_5h():
                return True
            log(f"[gemini-quota] 5h={self.five_h}% < {GEMINI_RESUME_5H_PCT}% resume target; sleeping 60s...")
            time.sleep(60)

    def summary(self) -> dict:
        return {"gemini_weekly_pct": self.weekly, "gemini_5h_pct": self.five_h}


# ------------------------------------------------------------------ Game Execution

def run_one_game(
    name: str,
    model: str,
    seats: int,
    seed: str,
    guard=None,
    use_codex_timeout: bool = False,
) -> dict:
    out = REPO / "runs" / name
    d = journal_day(name)
    if d == 100 and (out / "export" / "observer" / "run_manifest.json").exists():
        log(f"{name}: already complete at D100 -> verifying rigor & Act II...")
        info = inspect_journal_rigor(name)
        record_ledger({**info, "status": "verified_existing"})
        return info

    wait_for_ram()
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    part = len(list((REPO / "runs").glob(f"{name}.part*.log"))) + 1

    while True:
        if isinstance(guard, CodexGuard) and not guard.can_start():
            log(f"{name}: Codex weekly {guard.weekly}% < {CODEX_MIN_WEEKLY_PCT}% reserve; stopping cleanly.")
            return {"run": name, "status": "quota_stop", "clean": False}
        if isinstance(guard, GeminiGuard):
            if not guard.wait_until_ready():
                return {"run": name, "status": "quota_stop", "clean": False}

        quota_before = guard.summary() if guard else {}
        note = f"{APPROVAL} | {name} ({model}, N={seats}, seed={seed}, castle, D100, part {part})"
        base_args = [
            "--out", str(out),
            "--model", model,
            "--seats", str(seats),
            "--days", "100",
            "--preset", "castle",
            "--seed", str(seed),
            "--owner-approved", note,
        ]
        cmd = (
            [sys.executable, CODEX_WRAP, "600", *base_args]
            if use_codex_timeout
            else [sys.executable, "tools/run_game.py", *base_args]
        )
        log_file = REPO / "runs" / f"{name}.part{part}.log"
        with open(log_file, "w", encoding="utf-8") as lf:
            proc = subprocess.Popen(cmd, cwd=REPO, creationflags=NW, stdout=lf, stderr=subprocess.STDOUT)
            log(f"{name}: started part {part} ({model}, N={seats}, seed={seed}) pid={proc.pid}")
            paused = False
            while proc.poll() is None:
                time.sleep(25)
                if isinstance(guard, CodexGuard) and guard.must_pause():
                    log(f"{name}: Codex weekly {guard.weekly}% < {CODEX_PAUSE_WEEKLY_PCT}%; pausing cleanly.")
                    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NW)
                    return {"run": name, "status": "quota_paused", "clean": False}
                if isinstance(guard, GeminiGuard) and (guard.weekly_exhausted() or guard.must_pause_5h()):
                    log(f"{name}: Gemini quota guard triggered (w={guard.weekly}%, 5h={guard.five_h}%); pausing pid={proc.pid}.")
                    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NW)
                    paused = True
                    break
        if paused:
            part += 1
            if isinstance(guard, GeminiGuard) and guard.weekly_exhausted():
                return {"run": name, "status": "quota_stop", "clean": False}
            continue

        rc = proc.returncode
        wall_sec = round(time.time() - t0, 1)
        quota_after = guard.summary() if guard else {}
        if rc != 0:
            log(f"{name}: exited rc={rc} at day={journal_day(name)} after {wall_sec}s")
            return {"run": name, "status": f"failed_rc_{rc}", "day": journal_day(name), "clean": False}

        info = inspect_journal_rigor(name)
        info.update(
            status="done",
            wall_sec=wall_sec,
            quota_before=quota_before,
            quota_after=quota_after,
        )
        record_ledger(info)
        verdict = "CLEAN" if info["clean"] else "FLAGGED_NEEDS_REVIEW"
        d400_txt = f"D{info['act2_last_day']}={info['score_d400']:,}" if info["score_d400"] is not None else "ActII=deferred"
        log(
            f"{name}: [{verdict}] D100={info['score_d100']:,} ({info['per_agent_d100']:,.0f}/ag) "
            f"-> {d400_txt} | wakes={info['committed_wakes']} "
            f"unacc={info['committed_unaccepted_final']} transp_fail={info['committed_transport_failures']} "
            f"wall={wall_sec}s"
        )
        return info


def run_batch(games: list[tuple[str, str, int, str]], concurrency: int, guard=None, use_codex_timeout: bool = False) -> bool:
    """Run a list of (name, model, seats, seed) with bounded concurrency."""
    idx = 0
    ok_all = True
    while idx < len(games):
        chunk = games[idx : idx + concurrency]
        idx += concurrency
        results: dict[str, dict] = {}
        threads: list[threading.Thread] = []

        def worker(g):
            name, model, seats, seed = g
            try:
                results[name] = run_one_game(name, model, seats, seed, guard=guard, use_codex_timeout=use_codex_timeout)
            except Exception as exc:
                log(f"{name}: UNHANDLED ERROR {exc!r}")
                results[name] = {"run": name, "status": f"error:{exc!r}", "clean": False}

        for g in chunk:
            t = threading.Thread(target=worker, args=(g,))
            t.start()
            threads.append(t)
            time.sleep(6)
        for t in threads:
            t.join()

        for g in chunk:
            res = results.get(g[0], {})
            if res.get("status") in ("quota_stop", "quota_paused"):
                log(f"Lane stopped cleanly due to quota reserve on {g[0]}.")
                return False
            if not res.get("clean"):
                log(f"WARNING: {g[0]} finished non-clean ({res}); continuing carefully or review ledger.")
                ok_all = False
    return ok_all


# ------------------------------------------------------------------ Queues

def make_model_queue(prefix: str, model: str) -> list[tuple[str, str, int, str]]:
    """Canonical rigorous grid for one model: N=2 (seeds 1-2), then N=1 (5 reps seed 1 + 5 reps seed 2)."""
    n2 = [(f"{prefix}-castle-n2-01", model, 2, "1"), (f"{prefix}-castle-n2-02", model, 2, "2")]
    n1_s1 = [(f"{prefix}-solo-01-{c}", model, 1, "1") for c in "abcde"]
    n1_s2 = [(f"{prefix}-solo-02-{c}", model, 1, "2") for c in "abcde"]
    return n2 + n1_s1 + n1_s2


QUEUES = {
    "claude": [
        ("opus-castle-n2-01", "claude-opus-5-5@medium", 2, "1"),
        ("opus-castle-n2-02", "claude-opus-5-5@medium", 2, "2"),
    ],
    "codex": (
        make_model_queue("sol", "gpt-6.2-sol@medium")
        + make_model_queue("astra", "gpt-6.2-astra@medium")
    ),
    "gemini": (
        make_model_queue("hydrogen", "gemini-4-hydrogen@medium")
        + make_model_queue("neon", "gemini-4-neon@medium")
    ),
}


def backfill_opus_solo_machine_only() -> None:
    """Zero-API-cost rigor backfill: verify all 10 existing opus-solo runs & compute Act II to D400."""
    for s in ("01", "02"):
        for c in "abcde":
            name = f"opus-solo-{s}-{c}"
            db = REPO / "runs" / name / "run.sqlite"
            if db.exists():
                info = inspect_journal_rigor(name)
                record_ledger({**info, "status": "backfilled_existing"})
                log(
                    f"[opus-solo-backfill] {name}: clean={info['clean']} D100={info['score_d100']:,} "
                    f"-> D{info['act2_last_day']}={info['score_d400']:,} "
                    f"(unacc={info['committed_unaccepted_final']}, transp_fail={info['committed_transport_failures']})"
                )


def print_status() -> None:
    all_games = (
        [(f"opus-solo-01-{c}", "claude-opus-5-5@medium", 1, "1") for c in "abcde"]
        + [(f"opus-solo-02-{c}", "claude-opus-5-5@medium", 1, "2") for c in "abcde"]
        + QUEUES["claude"]
        + QUEUES["codex"]
        + QUEUES["gemini"]
    )
    done = 0
    in_prog = 0
    pending = 0
    for name, model, seats, seed in all_games:
        d = journal_day(name)
        mo = (REPO / "runs" / name / "machine_only.json").exists()
        man = (REPO / "runs" / name / "export" / "observer" / "run_manifest.json").exists()
        state = "DONE" if (d == 100 and man) else ("RUNNING/PARTIAL" if d > 0 else "PENDING")
        if state == "DONE":
            done += 1
        elif state == "RUNNING/PARTIAL":
            in_prog += 1
        else:
            pending += 1
        print(f"{name:<24} N={seats} s={seed} day={d:>3} exp={str(man):<5} mo={str(mo):<5} [{state}]")
    print(f"\nSUMMARY: {done} DONE | {in_prog} IN_PROGRESS | {pending} PENDING (total {len(all_games)})")


def main() -> int:
    if len(sys.argv) < 2 or sys.argv[1] not in ("claude", "codex", "gemini", "status"):
        print("Usage: python solo_n2_rigorous_grid.py <claude|codex|gemini|status>")
        return 2
    lane = sys.argv[1]
    if lane == "status":
        print_status()
        return 0

    fp = check_fingerprint()
    log(f"=== Starting lane '{lane}' | ERiDU v11.1 castle fp={fp[:12]} | free RAM={free_ram_gb():.2f} GB ===")

    if lane == "claude":
        backfill_opus_solo_machine_only()
        run_batch(QUEUES["claude"], concurrency=2, guard=None, use_codex_timeout=False)
    elif lane == "codex":
        guard = CodexGuard()
        log(f"Codex initial quota: {guard.summary()}")
        run_batch(QUEUES["codex"], concurrency=2, guard=guard, use_codex_timeout=True)
    elif lane == "gemini":
        guard = GeminiGuard()
        log(f"Gemini initial quota: {guard.summary()}")
        run_batch(QUEUES["gemini"], concurrency=2, guard=guard, use_codex_timeout=False)

    log(f"=== Lane '{lane}' finished ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
