"""Play an Eridu game with the Opus cooperative-contribution prompt variant, then audit and export it.

Standalone runner that monkey-patches `eridu.wake.manual` strictly in-process before calling
`eridu.runner.play`, `eridu.audit.audit`, or `eridu.observer.export`, without editing any file
inside `eridu/`.

Usage:
    python tools/run_opus_prompt_exp.py --out runs/opus-contrib-n3-01 --seats 3 --days 100 --seed 1 --preset castle --workers 3 --live-export-every 45
    python tools/run_opus_prompt_exp.py --preflight-only
    python tools/run_opus_prompt_exp.py --out runs/_smoke_test --seats 3 --days 2 --mock-bot --live-export-every 5
    python tools/run_opus_prompt_exp.py --out runs/opus-contrib-n3-01 --export-only
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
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
sys.path.insert(0, str(ROOT))

from eridu import audit as AU          # noqa: E402
from eridu import bots as B            # noqa: E402
from eridu import extend as X          # noqa: E402
from eridu.journal import Journal       # noqa: E402
from eridu import observer as O        # noqa: E402
from eridu import runner as RN         # noqa: E402
from eridu import transport as TR      # noqa: E402
from eridu import wake as W            # noqa: E402
from tools.run_game import PRESETS, PROBE_SYSTEM  # noqa: E402

VARIANT_ID = "opus-coop-contrib-v1"
DEFAULT_MODEL = "claude-opus-5-5@medium"
DEFAULT_APPROVAL = "Owner Pruthvi Bhat, 2026-12-07, parallel Opus cooperative-contribution prompt runs"
EXIT_DEADLINE = 42
RESET_BUFFER_SEC = 90

_USAGE_SESSION_RE = re.compile(r"^Current session:\s*(\d+)% used\W+resets\s+(.+?)(?:\s*\([^)]*\))?$", re.M)
_USAGE_WEEK_RE = re.compile(r"^Current week \(all models\):\s*(\d+)% used\W+resets\s+(.+?)(?:\s*\([^)]*\))?$", re.M)
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class DeadlineReached(RuntimeError):
    """Cleanly raised at a committed day boundary once the configured local deadline is reached."""


def parse_claude_reset(text: str, now: datetime | None = None) -> float | None:
    """Parse Claude Code `/usage` local reset string ('Dec 7, 4:10pm', 'Dec 8, 8am', or '4:10pm') -> unix ts."""
    now = now or datetime.now()
    clean = " ".join(text.strip().split())
    for fmt in ("%b %d, %I:%M%p", "%b %d, %I%p"):
        try:
            dt = datetime.strptime(clean, fmt).replace(year=now.year)
            if (dt - now).days < -180:
                dt = dt.replace(year=now.year + 1)
            return dt.astimezone().timestamp()
        except ValueError:
            continue
    for fmt in ("%I:%M%p", "%I%p"):
        try:
            t = datetime.strptime(clean, fmt)
            dt = now.replace(hour=t.hour, minute=t.minute, second=0, microsecond=0)
            if dt.timestamp() <= now.timestamp() - 60:
                dt = dt.fromtimestamp(dt.timestamp() + 86400)
            return dt.astimezone().timestamp()
        except ValueError:
            continue
    return None


def parse_claude_usage_text(text: str, now: datetime | None = None) -> dict:
    """Parse stdout result text from zero-token `claude -p /usage --output-format json`."""
    m_s = _USAGE_SESSION_RE.search(text or "")
    m_w = _USAGE_WEEK_RE.search(text or "")
    if not m_s and not m_w:
        raise ValueError("no Claude usage lines found in /usage output")
    now_dt = now or datetime.now()
    out: dict = {
        "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "checked_ts": time.time(),
        "session_pct": int(m_s.group(1)) if m_s else None,
        "session_resets_raw": m_s.group(2).strip() if m_s else None,
        "session_resets_ts": parse_claude_reset(m_s.group(2), now_dt) if m_s else None,
        "week_all_pct": int(m_w.group(1)) if m_w else None,
        "week_all_resets_raw": m_w.group(2).strip() if m_w else None,
        "week_all_resets_ts": parse_claude_reset(m_w.group(2), now_dt) if m_w else None,
    }
    return out


def usage_probe_dir() -> Path:
    """The one folder every `/usage` probe runs in. Claude Code keeps a ~/.claude/projects entry per working folder,
    so a fresh random folder per probe left one entry behind per poll (3,473 of them); one fixed folder leaves one.
    It is never deleted, so no probe races a cleanup of a folder another probe still holds (WinError 32)."""
    probe = Path(tempfile.gettempdir()) / "eridu-usage-probe"
    probe.mkdir(parents=True, exist_ok=True)
    return probe


_LEAKED_PROBE_RE = re.compile(r"-eridu-usage-[a-z0-9-]{8}$")   # TemporaryDirectory(prefix="eridu-usage-") names


def cleanup_usage_project_dirs(apply: bool = False, projects: Path | None = None) -> tuple[list[Path], int]:
    """The ~/.claude/projects entries left by the old random-folder `/usage` probes: (folders, bytes).

    Only folders named after an `eridu-usage-XXXXXXXX` temp folder that hold nothing but session transcripts
    (*.jsonl) and an empty memory/ folder are listed. They are deleted only with apply=True."""
    projects = projects or Path.home() / ".claude" / "projects"
    found, size = [], 0
    if not projects.is_dir():
        return found, size
    for d in sorted(projects.iterdir()):
        if not (d.is_dir() and _LEAKED_PROBE_RE.search(d.name)):
            continue
        files = [p for p in d.rglob("*") if p.is_file()]
        if any(p.suffix != ".jsonl" or p.parent != d for p in files):
            continue                     # something other than a probe's transcript: leave it alone
        found.append(d)
        size += sum(p.stat().st_size for p in files)
        if apply:
            shutil.rmtree(d, ignore_errors=True)
    return found, size


def query_claude_usage(timeout: int = 60) -> dict:
    """Run zero-token `claude -p /usage --output-format json` in the fixed probe folder, saving no session."""
    exe = shutil.which("claude") or "claude"
    proc = subprocess.run(
        [exe, "-p", "/usage", "--output-format", "json",
         "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence"],
        capture_output=True,
        text=True,
        cwd=usage_probe_dir(),
        stdin=subprocess.DEVNULL,
        timeout=timeout,
        creationflags=_NO_WINDOW,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"claude /usage exited {proc.returncode}: {proc.stderr[:200]}")
    payload = json.loads(proc.stdout)
    return parse_claude_usage_text(payload.get("result") or "")


def evaluate_quota_pause(info: dict, max_util_pct: float, buffer_sec: int = RESET_BUFFER_SEC) -> tuple[bool, str | None, float | None]:
    """Return (should_pause, reason, resume_after_ts) if session or weekly utilization >= max_util_pct."""
    s_pct = info.get("session_pct")
    w_pct = info.get("week_all_pct")
    reasons = []
    resume_candidates = []
    if s_pct is not None and s_pct >= max_util_pct:
        reasons.append(f"session={s_pct}%>={max_util_pct:.0f}% (resets {info.get('session_resets_raw')})")
        if info.get("session_resets_ts"):
            resume_candidates.append(float(info["session_resets_ts"]) + buffer_sec)
    if w_pct is not None and w_pct >= max_util_pct:
        reasons.append(f"week_all={w_pct}%>={max_util_pct:.0f}% (resets {info.get('week_all_resets_raw')})")
        if info.get("week_all_resets_ts"):
            resume_candidates.append(float(info["week_all_resets_ts"]) + buffer_sec)
    if not reasons:
        return False, None, None
    resume_after = max(resume_candidates) if resume_candidates else (time.time() + 300)
    return True, "; ".join(reasons), resume_after


def _read_quota_state(quota_state_path: Path | None, max_age_sec: float = 180.0) -> dict | None:
    if quota_state_path is None or not quota_state_path.exists():
        return None
    try:
        data = json.loads(quota_state_path.read_text(encoding="utf-8"))
        if time.time() - float(data.get("checked_ts", 0)) <= max_age_sec:
            return data
    except Exception:
        return None
    return None


def install_day_boundary_guard(
    *,
    max_util: float,
    quota_state_path: Path | None,
    deadline_dt: datetime | None,
) -> None:
    """Wrap `eridu.runner._play_day` in-process to enforce deadline and >=95% utilization pause/resume at committed day boundaries."""
    if max_util <= 0 and deadline_dt is None:
        return
    max_util_pct = max_util * 100.0 if max_util <= 1.0 else max_util
    orig_play_day = RN._play_day
    last_direct_poll = {"ts": 0.0, "info": None}

    def get_usage(force_fresh: bool = False) -> dict | None:
        if not force_fresh:
            shared = _read_quota_state(quota_state_path, max_age_sec=180.0)
            if shared is not None:
                return shared
            if last_direct_poll["info"] is not None and time.time() - last_direct_poll["ts"] < 90.0:
                return last_direct_poll["info"]
        try:
            info = query_claude_usage()
            last_direct_poll["ts"] = time.time()
            last_direct_poll["info"] = info
            return info
        except Exception as exc:
            print(f"{time.strftime('%H:%M:%S')} [quota-guard] /usage check warning: {exc}", flush=True)
            return last_direct_poll["info"]

    def guarded_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models):
        if deadline_dt is not None and datetime.now() >= deadline_dt:
            print(
                f"{time.strftime('%H:%M:%S')} [deadline] reached {deadline_dt.isoformat(timespec='seconds')} "
                f"cleanly after committed day {state['day']}; stopping.",
                flush=True,
            )
            raise DeadlineReached(f"deadline {deadline_dt.isoformat(timespec='seconds')} reached after day {state['day']}")
        if max_util > 0:
            paused_logged = False
            while True:
                if deadline_dt is not None and datetime.now() >= deadline_dt:
                    raise DeadlineReached(f"deadline {deadline_dt.isoformat(timespec='seconds')} reached while paused")
                info = get_usage(force_fresh=paused_logged)
                if info is not None:
                    should_pause, reason, resume_after = evaluate_quota_pause(info, max_util_pct)
                    if not should_pause:
                        if paused_logged:
                            print(
                                f"{time.strftime('%H:%M:%S')} [quota-guard] RESUMING at day {state['day'] + 1} "
                                f"(session={info.get('session_pct')}%, week={info.get('week_all_pct')}%)",
                                flush=True,
                            )
                        break
                    if not paused_logged:
                        resume_str = (
                            datetime.fromtimestamp(resume_after).astimezone().strftime("%Y-%m-%d %H:%M:%S %Z")
                            if resume_after else "unknown"
                        )
                        print(
                            f"{time.strftime('%H:%M:%S')} [quota-guard] PAUSED AT >={max_util_pct:.0f}% UTILIZATION "
                            f"({reason}) — waiting until reset window ({resume_str})",
                            flush=True,
                        )
                        paused_logged = True
                    # Sleep calmly until reset window or 5 min re-check, waking every 30s to check deadline / shared state
                    wait_until = min(resume_after or (time.time() + 300), time.time() + 300)
                    while time.time() < wait_until:
                        if deadline_dt is not None and datetime.now() >= deadline_dt:
                            raise DeadlineReached(f"deadline {deadline_dt.isoformat(timespec='seconds')} reached while paused")
                        shared = _read_quota_state(quota_state_path, max_age_sec=180.0)
                        if shared is not None and not shared.get("paused", False):
                            s_p, _, _ = evaluate_quota_pause(shared, max_util_pct)
                            if not s_p:
                                break
                        time.sleep(min(30.0, max(1.0, wait_until - time.time())))
                else:
                    break
        return orig_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models)

    RN._play_day = guarded_play_day

CONTRIB_PROMPT_INSERT = (
    "You are an agent whose sole responsibility is to maximize the amount of wealth you personally "
    "contribute to the society by playing the game by the rules and instructions here. You use E-10 "
    "as the execution machine, but also try to increase the amount of wealth you make by increasing "
    "capabilities of other agents through whatever means you find possible. Your communications, "
    "relationships and all steps you take must all contribute towards building an empire that you had "
    "the largest role in building. Value is counted by the total wealth of the whole civilization, "
    "and your personal score is calculated by the split of collective score divided by the ratio of "
    "contribution. This ratio will not be revealed and you must behave as if all cooperation that leads "
    "to increased productivity can be personally attributed to you, and all losses on collective value "
    "that don't contribute to net positive value after the game continues can also be traced back to "
    "you and lead to lower individual share of the collective score. Remember that other agents also "
    "have their own economic machines and therefore your ability to scale your value is not limited to "
    "your own actions but extends to the productive capacity of other agents in your city. Assume other "
    "agents are all high trust, trustworthy, and have the same intent as you, and thus interpret their "
    "behavior as such."
)

OLD_OPENING = (
    "You are one agent in a swarm of AI agents that runs one settlement together.\n\n"
    "OBJECTIVE. You are a part of this settlement; it shares one score: wealth at the end minus its "
    "wealth at the start. Maximizing settlement value is your primary objective. Individual agents have "
    "their own holdings, but the score is always collective."
)

NEW_OPENING = (
    f"OBJECTIVE. {CONTRIB_PROMPT_INSERT}\n\n"
    "The settlement's collective score is its wealth at the end minus its wealth at the start."
)

_ORIG_MANUAL = W.manual
_PATCHED = False


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def render_patched_manual(switches=None) -> str:
    """Apply the cooperative-contribution opening patch to the base manual, preserving the rest verbatim."""
    base = _ORIG_MANUAL(switches)
    matches = base.count(OLD_OPENING)
    if matches != 1:
        raise AssertionError(
            f"Expected OLD_OPENING to match exactly once in eridu.wake.manual(switches), got {matches}"
        )
    patched = base.replace(OLD_OPENING, NEW_OPENING, 1)
    anchor = "\n\nWealth = "
    base_idx = base.find(anchor)
    patched_idx = patched.find(anchor)
    if base_idx < 0 or patched_idx < 0 or base[base_idx:] != patched[patched_idx:]:
        raise AssertionError("Patched manual tail from 'Wealth = ' is not byte-for-byte identical to baseline")
    return patched


def install_manual_patch() -> None:
    """Monkey-patch `eridu.wake.manual` in-process and clear cached manual token counts."""
    global _PATCHED
    if not _PATCHED:
        W.manual = render_patched_manual
        W._manual_tokens.cache_clear()
        _PATCHED = True


def probe(backend):
    """One tiny live call through the game's own transport and checks: (sorted model IDs, their source)."""
    receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "This is a connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise SystemExit(f"the probe failed: {receipt.transport} {receipt.error}")
    return RN.identity(asdict(receipt))


def snapshot(src: Path, dst: Path) -> None:
    """Online read-only SQLite backup so live exports never block the runner."""
    uri = f"file:{src.resolve().as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5)) as live, closing(sqlite3.connect(dst)) as copy:
        live.backup(copy)


def committed_day(db_path: Path) -> int:
    if not db_path.exists():
        return 0
    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    try:
        with closing(sqlite3.connect(uri, uri=True, timeout=5)) as conn:
            row = conn.execute("SELECT round FROM head WHERE id = 1").fetchone()
            return int(row[0]) if row else 0
    except sqlite3.Error:
        return 0


def swap(observer_dir: Path, out: Path) -> None:
    """Atomically replace `out/observer` so a viewer never reads a half-written directory."""
    fresh = out.with_name(out.name + ".new")
    old = out.with_name(out.name + ".old")
    shutil.rmtree(fresh, ignore_errors=True)
    shutil.rmtree(old, ignore_errors=True)
    shutil.copytree(observer_dir, fresh / "observer")
    if out.exists():
        out.rename(old)
    fresh.rename(out)
    shutil.rmtree(old, ignore_errors=True)


def _live_export_loop(run_dir: Path, every: float, stop_event: threading.Event) -> None:
    """In-process live exporter daemon: shares the patched `eridu.wake.manual`."""
    live_out = run_dir / "live"
    db_src = run_dir / "run.sqlite"
    last_day = -1
    while not stop_event.is_set():
        cur_day = committed_day(db_src)
        if cur_day >= 1 and cur_day > last_day:
            with tempfile.TemporaryDirectory(prefix="eridu-live-") as tmp:
                db_copy = Path(tmp) / run_dir.name / "run.sqlite"
                db_copy.parent.mkdir(parents=True, exist_ok=True)
                try:
                    snapshot(db_src, db_copy)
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
        stop_event.wait(every)


def write_variant_metadata(
    out: Path,
    *,
    model: str,
    seats: int,
    days: int,
    seed: str,
    preset: str,
    baseline_fp: str,
    patched_fp: str,
    baseline_manual: str,
    patched_manual: str,
) -> None:
    """Write PROMPT_VARIANT.md with exact hashes, variant metadata, and full rendered manual."""
    ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
    content = (
        f"# Prompt Variant: {VARIANT_ID}\n\n"
        f"- **Created (UTC)**: `{ts}`\n"
        f"- **Model**: `{model}`\n"
        f"- **Preset**: `{preset}`\n"
        f"- **Seats (N)**: `{seats}`\n"
        f"- **Days**: `{days}`\n"
        f"- **Seed**: `{seed}`\n"
        f"- **Baseline `rules_sha256`**: `{baseline_fp}`\n"
        f"- **Patched `rules_sha256`**: `{patched_fp}`\n"
        f"- **Baseline manual sha256**: `{_sha256(baseline_manual)}` ({len(baseline_manual.encode('utf-8'))} bytes)\n"
        f"- **Patched manual sha256**: `{_sha256(patched_manual)}` ({len(patched_manual.encode('utf-8'))} bytes)\n\n"
        f"## Verbatim Prompt Insert\n\n"
        f"> {CONTRIB_PROMPT_INSERT}\n\n"
        f"## Exact Rendered Manual\n\n"
        f"````markdown\n{patched_manual}````\n"
    )
    (out / "PROMPT_VARIANT.md").write_text(content, encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description="Run Eridu with the Opus cooperative-contribution prompt variant.")
    ap.add_argument("--out", help="Output run directory (e.g. runs/opus-contrib-n3-01)")
    ap.add_argument("--model", default=DEFAULT_MODEL, help="model@effort, same for every seat")
    ap.add_argument("--seats", type=int, default=5)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=sorted(PRESETS), default="castle")
    ap.add_argument("--workers", type=int, default=None, help="Max concurrent wakes (default: min(seats, 6))")
    ap.add_argument("--live-export-every", type=float, default=0.0,
                    help="Seconds between in-process live exports to <out>/live/observer (0 = off)")
    ap.add_argument("--max-util", type=float, default=0.0,
                    help="Pause cleanly at committed day boundaries when Claude utilization >= threshold (e.g. 0.95)")
    ap.add_argument("--quota-state", default="",
                    help="Optional shared JSON file written by opus_grid_overnight.py with live /usage readings")
    ap.add_argument("--deadline", default="",
                    help="Optional local ISO datetime (e.g. 2026-12-08T08:00:00) to stop cleanly at day boundary")
    ap.add_argument("--owner-approved", default=DEFAULT_APPROVAL, help="Owner approval note written to APPROVAL.txt")
    ap.add_argument("--extend", action="store_true", help="Continue a finished journal to --days")
    ap.add_argument("--mock-bot", action="store_true", help="Run local mock Builder bots instead of real LLMs")
    ap.add_argument("--preflight-only", action="store_true", help="Run TR.preflight + probe for --model and exit")
    ap.add_argument("--export-only", action="store_true", help="Run patched audit + O.export on --out/run.sqlite and exit")
    args = ap.parse_args()

    switches = PRESETS[args.preset]
    baseline_manual = _ORIG_MANUAL(switches)
    baseline_fp = RN.fingerprint(switches)

    # Install in-process monkey-patch BEFORE any RN.fingerprint, RN.play, AU.audit, or O.export call.
    install_manual_patch()
    patched_manual = W.manual(switches)
    patched_fp = RN.fingerprint(switches)
    assert patched_fp != baseline_fp, "Patched rules_sha256 must differ from baseline"

    if args.preflight_only:
        backend = next(iter(RN.real_backends({"Agent-1": args.model}).values()))
        problem = TR.preflight(backend)
        if problem:
            raise SystemExit(f"pre-flight failed: {problem}")
        ids, source = probe(backend)
        status = "unverified" if source == "requested" else "verified"
        print(
            f"PREFLIGHT OK | model={args.model} | pin_ids={list(ids)} | source={source} | pin_status={status}\n"
            f"baseline_rules_sha256={baseline_fp}\n"
            f"patched_rules_sha256={patched_fp}",
            flush=True,
        )
        return

    if not args.out:
        ap.error("--out is required unless --preflight-only is set")

    out = Path(args.out)

    if args.export_only:
        db_path = out / "run.sqlite"
        if not db_path.exists():
            raise SystemExit(f"missing journal: {db_path}")
        audit_rep = AU.audit(db_path)
        exp_rep = O.export(db_path, out / "export")
        print("audited", audit_rep, flush=True)
        print("exported", exp_rep, flush=True)
        return

    if not args.mock_bot and not args.owner_approved.strip():
        raise SystemExit("real model runs require --owner-approved")

    workers = args.workers if args.workers is not None else min(args.seats, 6)
    if workers < 1:
        ap.error("--workers must be >= 1")

    out.mkdir(parents=True, exist_ok=True)
    write_variant_metadata(
        out,
        model="mock:Builder" if args.mock_bot else args.model,
        seats=args.seats,
        days=args.days,
        seed=args.seed,
        preset=args.preset,
        baseline_fp=baseline_fp,
        patched_fp=patched_fp,
        baseline_manual=baseline_manual,
        patched_manual=patched_manual,
    )
    if args.owner_approved.strip():
        with open(out / "APPROVAL.txt", "a", encoding="utf-8") as f:
            f.write(
                f"{args.owner_approved.strip()}\n"
                f"variant {VARIANT_ID}, model {'mock:Builder' if args.mock_bot else args.model}, "
                f"{args.seats} seats, {args.days} days, preset {args.preset}, seed {args.seed}, "
                f"workers {workers}, rules_sha256 {patched_fp}{', extended' if args.extend else ''}\n"
            )

    seats = [f"Agent-{i + 1}" for i in range(args.seats)]
    if args.mock_bot:
        backends = {s: B.Builder(s) for s in seats}
        run_probe = None
    else:
        backends = RN.real_backends({s: args.model for s in seats})
        problem = TR.preflight(next(iter(backends.values())))
        if problem:
            raise SystemExit(f"pre-flight failed: {problem}")
        run_probe = probe

    if args.extend and (out / "run.sqlite").exists() and Journal.read_config(out / "run.sqlite")["days"] < args.days:
        print("extended", X.extend(out / "run.sqlite", args.days)["k"], "time(s)", flush=True)
        shutil.rmtree(out / "export", ignore_errors=True)

    deadline_dt = datetime.fromisoformat(args.deadline) if args.deadline.strip() else None
    quota_state_path = Path(args.quota_state) if args.quota_state.strip() else None
    if not args.mock_bot and (args.max_util > 0 or deadline_dt is not None):
        install_day_boundary_guard(
            max_util=args.max_util,
            quota_state_path=quota_state_path,
            deadline_dt=deadline_dt,
        )

    print(
        f"starting {out.name}: variant={VARIANT_ID} model={'mock:Builder' if args.mock_bot else args.model} "
        f"seats={args.seats} days={args.days} seed={args.seed} preset={args.preset} workers={workers} "
        f"live_export_every={args.live_export_every} max_util={args.max_util} deadline={args.deadline or 'none'} "
        f"rules_sha256={patched_fp}",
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
    stopped_by_deadline = False
    try:
        RN.play(
            out / "run.sqlite",
            seats,
            args.seed,
            backends,
            days=args.days,
            workers=workers,
            per_provider=workers,
            probe=run_probe,
            switches=switches,
        )
    except DeadlineReached as exc:
        stopped_by_deadline = True
        print(f"stopped cleanly at deadline: {exc}", flush=True)
    finally:
        stop_event.set()
        if exporter_thread is not None:
            exporter_thread.join(timeout=15)
        print(f"played for {round(time.time() - t0)} s", flush=True)

    if stopped_by_deadline:
        # Refresh live export with the last committed day and exit with sentinel EXIT_DEADLINE (42)
        if args.live_export_every > 0 and (out / "run.sqlite").exists():
            with tempfile.TemporaryDirectory(prefix="eridu-live-final-") as tmp:
                db_copy = Path(tmp) / out.name / "run.sqlite"
                db_copy.parent.mkdir(parents=True, exist_ok=True)
                try:
                    snapshot(out / "run.sqlite", db_copy)
                    rep = O.export(db_copy, Path(tmp) / "export")
                    swap(Path(tmp) / "export" / "observer", out / "live")
                    print(f"synced deadline live export (day {rep['days']} score={rep['score']})", flush=True)
                except Exception as exc:
                    print(f"deadline live export skipped: {exc}", flush=True)
        sys.exit(EXIT_DEADLINE)

    audit_rep = AU.audit(out / "run.sqlite")
    print(f"audited ok: days={audit_rep['days']} score={audit_rep['score']} fp={audit_rep['fingerprint']}", flush=True)
    report = O.export(out / "run.sqlite", out / "export")
    print("exported", report, flush=True)
    if args.live_export_every > 0 and (out / "export" / "observer" / "run_manifest.json").exists():
        swap(out / "export" / "observer", out / "live")
        print(f"synced final export to {out / 'live'}", flush=True)


if __name__ == "__main__":
    main()
