"""Zero-API-key live-streaming sandbox runner for Project ERiDU v11.

Runs a deterministic bot swarm (`StewardCastle` or `Builder`) using the canonical
`eridu.runner` / `eridu.journal` / `eridu.observer` / `eridu.audit` pipeline
(zero edits to `eridu/`), atomically updating `<out>/live/observer/` as days commit
so the coupled ERiDU web application can stream the city growing in real time, then
writing the audited final `<out>/export/observer/` bundle and Act II `machine_only.json`.

Usage:
    python tools/sandbox_run.py --out runs/sandbox-demo --bot steward --seats 5 --days 40 --seed 1 --preset castle
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import shutil
import signal
import sqlite3
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from eridu import automation as A  # noqa: E402
from eridu import bots as B  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import observer as O  # noqa: E402
from eridu import runner as RN  # noqa: E402
from eridu.audit import audit  # noqa: E402
from eridu.journal import Journal  # noqa: E402
import machine_only as MO  # noqa: E402
from run_game import PRESETS  # noqa: E402

ALLOWED_PRESETS = ("castle", "machines", "full")
ALLOWED_BOTS = ("steward", "builder")


def _snapshot_db(src: Path, dst: Path) -> None:
    with closing(sqlite3.connect(f"file:{src.resolve().as_posix()}?mode=ro", uri=True, timeout=5)) as live:
        with closing(sqlite3.connect(dst)) as copy:
            live.backup(copy)


def _atomic_swap(observer_src: Path, live_out: Path) -> None:
    """Atomically replace `<out>/live/observer` via sibling directory rename (Windows-safe)."""
    fresh = live_out.with_name(f"{live_out.name}.new.{time.time_ns()}")
    old = live_out.with_name(f"{live_out.name}.old.{time.time_ns()}")
    shutil.rmtree(fresh, ignore_errors=True)
    shutil.rmtree(old, ignore_errors=True)
    shutil.copytree(observer_src, fresh / "observer")
    if live_out.exists():
        try:
            live_out.rename(old)
        except OSError:
            shutil.rmtree(old, ignore_errors=True)
            shutil.rmtree(live_out, ignore_errors=True)
    fresh.rename(live_out)
    shutil.rmtree(old, ignore_errors=True)


def _export_live_snapshot(db_path: Path, run_name: str, live_out: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="eridu-sandbox-live-") as tmp_str:
        tmp_root = Path(tmp_str)
        tmp_db = tmp_root / run_name / "run.sqlite"
        tmp_db.parent.mkdir(parents=True, exist_ok=True)
        _snapshot_db(db_path, tmp_db)
        O.export(tmp_db, tmp_root / "export")
        _atomic_swap(tmp_root / "export" / "observer", live_out)


def _make_backends(bot_kind: str, seats: list[str], preset: str) -> dict[str, B.Bot]:
    if bot_kind == "builder":
        return {s: B.Builder(s) for s in seats}
    if preset == "castle":
        return {s: B.StewardCastle(s) for s in seats}
    if preset == "machines":
        return {s: B.StewardMachine(s) for s in seats}
    return {s: B.Steward(s) for s in seats}


def run_sandbox(
    out_dir: Path,
    bot_kind: str = "steward",
    seats_count: int = 5,
    days: int = 40,
    seed: str = "1",
    preset: str = "castle",
    export_every: int = 2,
    afterlife_to: int = 400,
    step_delay_ms: int = 0,
) -> dict:
    if preset not in ALLOWED_PRESETS:
        raise ValueError(f"unsupported preset {preset!r}; allowed: {ALLOWED_PRESETS}")
    if bot_kind not in ALLOWED_BOTS:
        raise ValueError(f"unsupported bot {bot_kind!r}; allowed: {ALLOWED_BOTS}")
    if not (1 <= seats_count <= 20):
        raise ValueError("seats must be between 1 and 20")
    if not (5 <= days <= 100):
        raise ValueError("days must be between 5 and 100")

    out_dir.mkdir(parents=True, exist_ok=True)
    db_path = out_dir / "run.sqlite"
    live_out = out_dir / "live"
    export_out = out_dir / "export"
    run_name = out_dir.name

    stop_requested = False

    def _handle_stop(_signum, _frame):
        nonlocal stop_requested
        stop_requested = True
        print("[sandbox] status=stopping reason=signal", flush=True)

    signal.signal(signal.SIGTERM, _handle_stop)
    signal.signal(signal.SIGINT, _handle_stop)

    from tools.fast_live_patch import (
        close_journal_connections,
        install_fast_live_patch,
        reset_caches,
    )

    install_fast_live_patch(use_wal=True)
    seats = [f"Agent-{i + 1}" for i in range(seats_count)]
    backends = _make_backends(bot_kind, seats, preset)
    sw = {**A.SWITCHES, **PRESETS[preset]}
    A.check_switches(sw)
    config = {
        "seats": E.natural_order(seats),
        "seed": str(seed),
        "days": days,
        "contract": RN.CONTRACT,
        "switches": sw,
        "models": {s: RN.model_key(b) for s, b in sorted(backends.items())},
    }
    journal = Journal(db_path, config, RN.fingerprint(sw))
    cadence = max(1, int(export_every))

    t0 = time.perf_counter()
    print(
        f"[sandbox] status=starting run={run_name} bot={bot_kind} seats={seats_count} days={days} seed={seed} preset={preset}",
        flush=True,
    )

    last_score = 0
    committed = 0
    with RN._lease(db_path):
        head, state = journal.load()
        model_pins = RN.pins(db_path)
        state = state if head else E.new_state(seats, str(seed), days, sw)
        lock_for = RN._limits(6)
        with ThreadPoolExecutor(max_workers=max(1, min(seats_count, 8))) as pool:
            while state["day"] < state["days"] and not stop_requested:
                state = RN._play_day(
                    db_path,
                    journal,
                    state,
                    backends,
                    pool,
                    lock_for,
                    model_pins,
                    RN.RATE_LIMIT_WAIT,
                    config["models"],
                )
                committed = int(state["day"])
                last_score = int(E.score(state))
                print(
                    f"[sandbox] status=running day={committed}/{days} score={last_score}",
                    flush=True,
                )
                if committed == 1 or committed % cadence == 0 or committed == days:
                    try:
                        _export_live_snapshot(db_path, run_name, live_out)
                        print(
                            f"[sandbox] live_exported day={committed}/{days} score={last_score}",
                            flush=True,
                        )
                    except Exception as exc:
                        print(
                            f"[sandbox] live_export_skipped day={committed} err={type(exc).__name__}: {exc}",
                            flush=True,
                        )
                if step_delay_ms > 0 and committed < days and not stop_requested:
                    time.sleep(step_delay_ms / 1000.0)

    reset_caches()
    close_journal_connections(db_path)

    if stop_requested and committed < days:
        if committed > 0:
            try:
                _export_live_snapshot(db_path, run_name, live_out)
            except Exception:
                pass
        print(
            f"[sandbox] status=stopped day={committed}/{days} score={last_score} elapsed={time.perf_counter() - t0:.2f}s",
            flush=True,
        )
        return {"status": "stopped", "committed_days": committed, "days": days, "score": last_score}

    print(f"[sandbox] status=exporting day={committed}/{days} score={last_score}", flush=True)
    report = audit(db_path)
    O.export(db_path, export_out)
    if (export_out / "observer").exists():
        _atomic_swap(export_out / "observer", live_out)

    afterlife_last = None
    if afterlife_to > days and preset in ("castle", "machines"):
        try:
            series = MO.continue_alone(out_dir, afterlife_to)
            (out_dir / "machine_only.json").write_text(
                json.dumps({"to": afterlife_to, "series": series}),
                encoding="utf-8",
            )
            afterlife_last = max(series)
            print(
                f"[sandbox] afterlife day={afterlife_last} score={series[afterlife_last]}",
                flush=True,
            )
        except Exception as exc:
            print(f"[sandbox] afterlife_skipped err={type(exc).__name__}: {exc}", flush=True)

    elapsed = round(time.perf_counter() - t0, 2)
    print(
        f"[sandbox] status=complete day={committed}/{days} score={report['score']} elapsed={elapsed}s",
        flush=True,
    )
    return {
        "status": "complete",
        "committed_days": committed,
        "days": days,
        "score": int(report["score"]),
        "afterlife_last_day": afterlife_last,
        "elapsed": elapsed,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Run a deterministic 0-API-key live ERiDU sandbox.")
    ap.add_argument("--out", required=True, help="Output directory (e.g. runs/sandbox-demo)")
    ap.add_argument("--bot", choices=ALLOWED_BOTS, default="steward")
    ap.add_argument("--seats", type=int, default=5)
    ap.add_argument("--days", type=int, default=40)
    ap.add_argument("--seed", default="1")
    ap.add_argument("--preset", choices=ALLOWED_PRESETS, default="castle")
    ap.add_argument("--export-every", type=int, default=2)
    ap.add_argument("--afterlife-to", type=int, default=400)
    ap.add_argument("--no-afterlife", action="store_true")
    ap.add_argument("--step-delay-ms", type=int, default=0)
    args = ap.parse_args()
    run_sandbox(
        out_dir=Path(args.out),
        bot_kind=args.bot,
        seats_count=args.seats,
        days=args.days,
        seed=str(args.seed),
        preset=args.preset,
        export_every=args.export_every,
        afterlife_to=0 if args.no_afterlife else args.afterlife_to,
        step_delay_ms=max(0, args.step_delay_ms),
    )


if __name__ == "__main__":
    main()
