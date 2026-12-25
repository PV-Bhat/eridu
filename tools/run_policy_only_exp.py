"""Play an OpenERiDU game under HARD Policy-Only Coordination (no manual chat/posts), then audit & export.

Zero edits under `eridu/`. Strictly in-process patches:
  1. `eridu.wake.manual`: adds the Policy-Only Coordination rule immediately after the standard objective
     (keeping the standard objective verbatim for a clean causal A/B against standard `castle` baselines).
  2. `eridu.runner.decode` & `eridu.audit.decode`: hard-strips top-level `"messages"` and `"post"` from every
     decoded reply so manual free-text chat and manual bulletin posts are physically disabled. Declarative
     `policies`, `policy_messages`, `flags`, `signals`, `library` (publish/adopt), `machine`, `orders`,
     `listings`, and private `note` remain 100% intact.
  3. `eridu.runner._history`: indexed SQLite query (`WHERE round > day - 4`) bit-for-bit equivalent to full scan.
  4. Day-boundary `--deadline` guard (clean resumable pause) + live Codex weekly quota poller (`--min-remaining-pct`).

Usage:
    py -3.12 tools/run_policy_only_exp.py --smoke-test
    py -3.12 tools/run_policy_only_exp.py --out runs/sol-policyonly-n5-01 --model gpt-6.2-sol@medium --seats 5 --days 100 --seed 1 --preset castle --workers 4 --deadline 2026-12-17T13:45:00 --min-remaining-pct 51.0
"""

from __future__ import annotations

import argparse
import csv
import hashlib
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
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

QUOTA_POLL_DIR = Path(r"C:\Users\astro\Desktop\Agent-Market\.claude\worktrees\arkenos-cli-control-4c4bca")
try:
    if QUOTA_POLL_DIR.exists():
        sys.path.insert(0, str(QUOTA_POLL_DIR))
except OSError:
    pass

try:
    import quota_poll  # type: ignore
except Exception:
    quota_poll = None  # type: ignore

from eridu import audit as AU          # noqa: E402
from eridu import bots as B            # noqa: E402
from eridu import llm                  # noqa: E402
from eridu import observer as O        # noqa: E402
from eridu import runner as RN         # noqa: E402
from eridu import transport as TR      # noqa: E402
from eridu import wake as W            # noqa: E402
from tools.run_game import PRESETS, PROBE_SYSTEM  # noqa: E402

VARIANT_ID = "policy-only-coord-v1"
EXIT_DEADLINE = 42
EXIT_QUOTA_STOP = 43
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

OLD_OPENING = (
    "You are one agent in a swarm of AI agents that runs one settlement together.\n\n"
    "OBJECTIVE. You are a part of this settlement; it shares one score: wealth at the end minus its "
    "wealth at the start. Maximizing settlement value is your primary objective. Individual agents have "
    "their own holdings, but the score is always collective."
)

POLICY_ONLY_INSERT = (
    "\n\nCOORDINATION CONSTRAINT (HARD-ENFORCED — POLICY-ONLY). "
    'Manual free-text chat ("messages") and manual bulletin board posts ("post") are DISABLED and '
    'stripped from every reply by the runner. Do NOT include "messages" or "post" in your reply. '
    "All inter-agent coordination MUST happen exclusively through declarative policies, policy messages, "
    "flags, signals, market orders/listings, and the shared Library (publishing and adopting policies and "
    "machines). Private self-notes (\"note\") still work for your own memory."
)

NEW_OPENING = OLD_OPENING + POLICY_ONLY_INSERT

_ORIG_MANUAL = W.manual
_ORIG_DECODE = RN.decode
_PATCHED = False


class DeadlineReached(RuntimeError):
    """Raised cleanly at a committed day boundary when the local deadline is reached."""


class QuotaFloorReached(RuntimeError):
    """Raised cleanly at a committed day boundary when Codex weekly quota hits the floor."""


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def render_policy_only_manual(switches=None) -> str:
    base = _ORIG_MANUAL(switches)
    matches = base.count(OLD_OPENING)
    if matches != 1:
        raise AssertionError(f"Expected OLD_OPENING once in manual, got {matches}")
    patched = base.replace(OLD_OPENING, NEW_OPENING, 1)
    anchor = "\n\nWealth = "
    b_idx = base.find(anchor)
    p_idx = patched.find(anchor)
    if b_idx < 0 or p_idx < 0 or base[b_idx:] != patched[p_idx:]:
        raise AssertionError("Patched manual tail from 'Wealth = ' differs from baseline")
    return patched


def decode_policy_only(raw, machines=False):
    """Exact `eridu.runner.decode` with manual `"messages"` and `"post"` hard-stripped."""
    obj = _ORIG_DECODE(raw, machines=machines)
    if isinstance(obj, dict):
        obj.pop("messages", None)
        obj.pop("post", None)
    return obj


def _fast_indexed_history(journal, day):
    cutoff = day - 4
    with closing(sqlite3.connect(journal.path)) as db:
        rows = db.execute(
            "SELECT record FROM events WHERE round > ? "
            "AND (instr(record, 'resource_flow') > 0 OR instr(record, 'message_queued') > 0) "
            "ORDER BY seq",
            (cutoff,),
        ).fetchall()
    out = []
    for (rec,) in rows:
        r = json.loads(rec)
        if r["day"] > cutoff and r["outcome"]["kind"] in ("resource_flow", "message_queued"):
            out.append(r["outcome"]["data"])
    return out


def install_patches(codex_timeout_sec: int = 600) -> None:
    global _PATCHED
    if _PATCHED:
        return
    W.manual = render_policy_only_manual
    W._manual_tokens.cache_clear()
    RN.decode = decode_policy_only
    AU.decode = decode_policy_only
    RN._history = _fast_indexed_history

    orig_init = llm.CodexCLI.__init__

    def _init_with_timeout(self, model="gpt-6-sol", timeout=codex_timeout_sec, effort=None):
        orig_init(self, model, timeout=codex_timeout_sec, effort=effort)

    llm.CodexCLI.__init__ = _init_with_timeout
    _PATCHED = True


def read_codex_weekly_quota() -> tuple[float | None, str | None]:
    if quota_poll is None:
        return None, None
    try:
        data = quota_poll.codex_usage(45)
        buckets = data.get("buckets") or []
        for b in buckets:
            if b.get("window") == "weekly":
                rem = b.get("remaining")
                return (round(float(rem) * 100.0, 1) if rem is not None else None), b.get("resets")
        if buckets:
            rem = buckets[0].get("remaining")
            return (round(float(rem) * 100.0, 1) if rem is not None else None), buckets[0].get("resets")
    except Exception as exc:
        print(f"{time.strftime('%H:%M:%S')} [quota] read warning: {exc}", flush=True)
    return None, None


def probe(backend):
    receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "This is a connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise SystemExit(f"probe failed: {receipt.transport} {receipt.error}")
    return RN.identity(asdict(receipt))


def install_guards(deadline_dt: datetime | None, quota_state: dict, min_remaining_pct: float) -> None:
    orig_play_day = RN._play_day

    def guarded_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models):
        if deadline_dt is not None and datetime.now() >= deadline_dt:
            raise DeadlineReached(
                f"deadline {deadline_dt.isoformat(timespec='seconds')} reached cleanly after day {state['day']}"
            )
        if quota_state.get("stop_reason"):
            raise QuotaFloorReached(quota_state["stop_reason"])
        left = quota_state.get("left")
        if min_remaining_pct > 0 and left is not None and left <= min_remaining_pct:
            raise QuotaFloorReached(
                f"Codex weekly remaining {left:.1f}% <= hard floor {min_remaining_pct:.1f}% after day {state['day']}"
            )
        return orig_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models)

    RN._play_day = guarded_play_day


def smoke_test() -> None:
    install_patches(600)
    switches = PRESETS["castle"]
    man = W.manual(switches)
    assert "COORDINATION CONSTRAINT (HARD-ENFORCED" in man
    assert OLD_OPENING in man

    # Verify hard stripping on a synthetic reply with messages + post + settings + note
    sample = json.dumps({
        "messages": [{"to": "Agent-2", "body": "hello"}],
        "post": "public shout",
        "note": "keep me",
        "settings": {"flags": ["ready"]},
        "actions": [],
    })
    dec = RN.decode(sample, machines=True)
    assert "messages" not in dec and "post" not in dec, f"strip failed: {dec}"
    assert dec.get("note") == "keep me" and dec.get("settings") == {"flags": ["ready"]}
    assert AU.decode(sample, machines=True) == dec

    # Verify a 3-day mock-bot game where bots attempt messages & posts passes AU.audit + O.export with 0 messages/posts
    class ChattyBot(B.Builder):
        def decide(self, state):
            base = super().decide(state)
            base["messages"] = [{"to": "all", "body": "banned chat"}]
            base["post"] = "banned post"
            return base

    with tempfile.TemporaryDirectory(prefix="eridu-policyonly-smoke-") as td:
        out = Path(td) / "smoke"
        out.mkdir()
        seats = ["Agent-1", "Agent-2", "Agent-3"]
        backends = {s: ChattyBot(s) for s in seats}
        RN.play(out / "run.sqlite", seats, "1", backends, days=3, workers=3, switches=switches)
        aud = AU.audit(out / "run.sqlite")
        rep = O.export(out / "run.sqlite", out / "export")
        with closing(sqlite3.connect(out / "run.sqlite")) as db:
            st = json.loads(db.execute("SELECT state FROM head").fetchone()[0])
            assert st.get("next_message", 1) == 1, f"expected 0 messages, got next_message={st.get('next_message')}"
            assert all(not (v.get("post") or {}).get("text") for v in st["seat"].values()), "expected 0 manual posts"
    fp = RN.fingerprint(switches)
    print(f"SMOKE TEST OK | variant={VARIANT_ID} | days={aud['days']} | score={rep['score']} | 0 chat/posts | fp={fp[:16]}...")


def main() -> None:
    ap = argparse.ArgumentParser(description="Hard Policy-Only Coordination OpenERiDU runner (zero edits under eridu/).")
    ap.add_argument("--out", default="")
    ap.add_argument("--model", default="gpt-6.2-sol@medium")
    ap.add_argument("--seats", type=int, default=5)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=sorted(PRESETS.keys()), default="castle")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--codex-timeout", type=int, default=600)
    ap.add_argument("--min-remaining-pct", type=float, default=51.0)
    ap.add_argument("--deadline", default="", help="Local ISO timestamp to pause cleanly at day boundary (e.g. 2026-12-17T13:45:00)")
    ap.add_argument("--owner-approved", default="")
    ap.add_argument("--mock-bot", action="store_true")
    ap.add_argument("--smoke-test", action="store_true")
    args = ap.parse_args()

    if args.smoke_test:
        smoke_test()
        return

    if not args.out:
        raise SystemExit("--out is required")
    if not args.mock_bot and args.min_remaining_pct < 50.0:
        raise SystemExit(f"REFUSED: --min-remaining-pct {args.min_remaining_pct}% violates owner's strict <50% usage cap!")

    deadline_dt = datetime.fromisoformat(args.deadline) if args.deadline else None
    if deadline_dt is not None and datetime.now() >= deadline_dt:
        print(f"Deadline {args.deadline} already passed; exiting cleanly.", flush=True)
        sys.exit(EXIT_DEADLINE)

    install_patches(args.codex_timeout)
    switches = PRESETS[args.preset]
    fp = RN.fingerprint(switches)

    quota_state: dict = {"left": None, "resets": None, "stop_reason": None, "consec_failures": 0}
    stop_poll = threading.Event()
    poll_thread = None

    if not args.mock_bot:
        init_left, init_resets = read_codex_weekly_quota()
        if init_left is None:
            raise SystemExit("ABORTED: cannot read live Codex weekly quota — refusing to run unmonitored under 50% cap.")
        if init_left <= args.min_remaining_pct:
            raise SystemExit(
                f"ABORTED: Codex weekly remaining {init_left:.1f}% <= hard floor {args.min_remaining_pct:.1f}%."
            )
        quota_state["left"] = init_left
        quota_state["resets"] = init_resets

        def _poll() -> None:
            while not stop_poll.is_set():
                left, resets = read_codex_weekly_quota()
                if left is not None:
                    quota_state["left"] = left
                    quota_state["resets"] = resets
                    quota_state["consec_failures"] = 0
                    if left <= args.min_remaining_pct:
                        quota_state["stop_reason"] = (
                            f"Codex weekly remaining {left:.1f}% <= hard floor {args.min_remaining_pct:.1f}%"
                        )
                        return
                else:
                    quota_state["consec_failures"] += 1
                    if quota_state["consec_failures"] >= 5:
                        quota_state["stop_reason"] = "Quota poller failed 5 consecutive times — fail-safe stop"
                        return
                stop_poll.wait(45.0)

        poll_thread = threading.Thread(target=_poll, name="policyonly-quota-poll", daemon=True)
        poll_thread.start()

    install_guards(deadline_dt, quota_state, args.min_remaining_pct if not args.mock_bot else 0.0)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    seats = [f"Agent-{i}" for i in range(1, args.seats + 1)]
    if args.mock_bot:
        backends = {s: B.Builder(s) for s in seats}
        run_probe = None
    else:
        backends = RN.real_backends({s: args.model for s in seats})
        run_probe = probe

    meta = {
        "variant_id": VARIANT_ID,
        "enforcement": "hard_strip_messages_and_post_in_process",
        "model": "mock:Builder" if args.mock_bot else args.model,
        "seats": args.seats,
        "days": args.days,
        "seed": args.seed,
        "preset": args.preset,
        "rules_sha256": fp,
        "deadline": args.deadline or None,
        "min_remaining_pct": args.min_remaining_pct,
        "owner_approved": args.owner_approved,
        "quota_start_left": quota_state["left"],
        "started_at": datetime.now().isoformat(timespec="seconds"),
    }
    (out / "experiment_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(
        f"starting {out.name}: variant={VARIANT_ID} model={meta['model']} seats={args.seats} days={args.days} "
        f"seed={args.seed} preset={args.preset} workers={args.workers} deadline={args.deadline or 'none'} "
        f"quota_start={quota_state['left']}% floor={args.min_remaining_pct}% fp={fp[:16]}...",
        flush=True,
    )

    t0 = time.time()
    exit_code = 0
    try:
        RN.play(
            out / "run.sqlite",
            seats,
            args.seed,
            backends,
            days=args.days,
            workers=min(args.workers, args.seats),
            per_provider=min(args.workers, args.seats),
            probe=run_probe,
            switches=switches,
        )
    except DeadlineReached as exc:
        print(f"PAUSED CLEANLY AT DEADLINE: {exc}", flush=True)
        exit_code = EXIT_DEADLINE
    except QuotaFloorReached as exc:
        print(f"PAUSED CLEANLY AT QUOTA FLOOR: {exc}", flush=True)
        exit_code = EXIT_QUOTA_STOP
    finally:
        stop_poll.set()
        if poll_thread is not None:
            poll_thread.join(timeout=5.0)
        q_end, _ = read_codex_weekly_quota() if not args.mock_bot else (None, None)
        print(f"played for {round(time.time() - t0)} s | quota_end={q_end}%", flush=True)

    if exit_code != 0:
        sys.exit(exit_code)

    audit_rep = AU.audit(out / "run.sqlite")
    print(f"audited ok: days={audit_rep['days']} score={audit_rep['score']} fp={audit_rep['fingerprint']}", flush=True)
    report = O.export(out / "run.sqlite", out / "export")
    print("exported", report, flush=True)


if __name__ == "__main__":
    main()
