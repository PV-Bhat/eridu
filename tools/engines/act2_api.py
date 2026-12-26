"""Shared Act II (Day 100 -> Day 400) continuation interface for Project ERiDU v13.

Owned by Lead 2 (Rust & Engines).
- `engine="auto"` (default) dispatches to `rust-parity-v13` (`rust/target/release/eridu_act2`)
  when the native binary is present and `switches.machines` is enabled, falling back cleanly
  to `fastsim-py-v11.1` (`tools.fast_sim.FastEngine`) -> `python-v11.1` (`eridu.engine`).
- Explicit engines selectable for A/B benchmarking and parity audits:
  `"rust"` / `"rust-parity-v13"`, `"fast_sim"` / `"fastsim-py-v11.1"`, `"python"` / `"python-v11.1"`.
"""

from __future__ import annotations

import copy
import json
import logging
import os
import pathlib
import subprocess
import tempfile
from typing import Callable

from eridu import engine as E
from eridu import extend as X
from tools.fast_sim import FastEngine

try:
    import orjson as _orjson
except ImportError:  # pragma: no cover
    _orjson = None

_log = logging.getLogger(__name__)
_REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
_RUST_BIN = _REPO_ROOT / "rust" / "target" / "release" / ("eridu_act2.exe" if os.name == "nt" else "eridu_act2")


def rust_binary_path() -> pathlib.Path:
    """Return the expected path to the compiled native `eridu_act2` executable."""
    return _RUST_BIN


def rust_available() -> bool:
    """Return True if the compiled native `eridu_act2` executable is present."""
    return _RUST_BIN.is_file()


def _dumps_bytes(obj: dict) -> bytes:
    if _orjson is not None:
        return _orjson.dumps(obj)
    return json.dumps(obj, separators=(",", ":")).encode("utf-8")


def _loads_bytes(raw: bytes) -> dict:
    if _orjson is not None:
        return _orjson.loads(raw)
    return json.loads(raw.decode("utf-8"))


def _exec_rust_act2(
    work: dict,
    to_days: int,
    keyframes: frozenset[int],
) -> dict:
    if not _RUST_BIN.is_file():
        raise FileNotFoundError(f"native Rust binary not found at {_RUST_BIN}")

    day0 = int(work["day"])
    day_orders = {str(d): E.seat_order(work, d) for d in range(day0 + 1, to_days + 1)}
    kf_sorted = sorted(d for d in keyframes if day0 < d <= to_days)
    payload = {
        "state": work,
        "to_days": to_days,
        "day_orders": day_orders,
        "keyframes": kf_sorted,
        "emit_final": False,
        "check_ceiling": True,
    }
    with tempfile.TemporaryDirectory(prefix="eridu_act2_") as td:
        inp = pathlib.Path(td) / "in.json"
        out = pathlib.Path(td) / "out.json"
        inp.write_bytes(_dumps_bytes(payload))
        proc = subprocess.run(
            [str(_RUST_BIN), str(inp), "--out", str(out)],
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"eridu_act2 failed (exit {proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}"
            )
        return _loads_bytes(out.read_bytes())


def _run_rust_act2(
    work: dict,
    to_days: int,
    on_day: Callable[[int, int, dict | None], None] | None,
    keyframes: frozenset[int],
) -> dict:
    day0 = int(work["day"])
    res = _exec_rust_act2(work, to_days, keyframes)
    series: dict[int, int] = {int(k): int(v) for k, v in res["series"].items()}
    kf_states: dict[str, dict] = res.get("keyframes") or {}
    if on_day is not None:
        for day in sorted(d for d in series if d > day0):
            kf_state = kf_states.get(str(day)) if day in keyframes else None
            on_day(day, series[day], kf_state)

    return {
        "engine_id": res.get("engine_id", "rust-parity-v13"),
        "series": series,
        "stopped_at_ceiling": bool(res.get("stopped_at_ceiling", False)),
    }


def continue_days(
    state: dict,
    to_days: int,
    on_day: Callable[[int, int, dict | None], None] | None = None,
    keyframes: frozenset[int] = frozenset(),
    *,
    engine: str = "auto",
) -> dict:
    """Continue a finished Act I state with policies only (no agent wakes) to `to_days` or ceiling.

    Never mutates the caller's `state`. Invokes `on_day(day, score, keyframe_state)` after each
    simulated day, passing a snapshot dict only when `day in keyframes` else `None`.

    Returns:
        {"engine_id": str, "series": {day: score}, "stopped_at_ceiling": bool}
    """
    if to_days <= state["day"]:
        raise ValueError(f"state is already at day {state['day']} >= to_days={to_days}")

    valid_engines = (
        "auto",
        "rust",
        "rust-parity-v13",
        "fast_sim",
        "fastsim-py-v11.1",
        "python",
        "python-v11.1",
    )
    if engine not in valid_engines:
        raise ValueError(f"unknown engine {engine!r}")

    machines_on = bool((state.get("switches") or {}).get("machines"))
    if engine in ("rust", "rust-parity-v13"):
        use_rust = True
    elif engine == "auto":
        use_rust = machines_on and _RUST_BIN.is_file()
    else:
        use_rust = False

    work = copy.deepcopy(state)
    if work["days"] < to_days:
        X.apply(
            work,
            {
                "to_days": to_days,
                "at_day": work["day"],
                "traders": X.extra_traders(work, 1, to_days),
            },
        )

    if use_rust:
        if engine == "auto":
            try:
                raw_res = _exec_rust_act2(work, to_days, keyframes)
            except Exception as exc:
                _log.warning("Rust Act II engine failed (%s); falling back to fastsim-py-v11.1", exc)
                raw_res = None
            if raw_res is not None:
                day0 = int(work["day"])
                series = {int(k): int(v) for k, v in raw_res["series"].items()}
                kf_states = raw_res.get("keyframes") or {}
                if on_day is not None:
                    for day in sorted(d for d in series if d > day0):
                        kf_state = kf_states.get(str(day)) if day in keyframes else None
                        on_day(day, series[day], kf_state)
                return {
                    "engine_id": raw_res.get("engine_id", "rust-parity-v13"),
                    "series": series,
                    "stopped_at_ceiling": bool(raw_res.get("stopped_at_ceiling", False)),
                }
        else:
            return _run_rust_act2(work, to_days, on_day, keyframes)

    use_fast = engine in ("auto", "fast_sim", "fastsim-py-v11.1")
    stopped_at_ceiling = False
    flat = 0

    if use_fast:
        eng = FastEngine(work, collect_events=False)
        series: dict[int, int] = {eng.state["day"]: eng.score()}
        while eng.state["day"] < to_days:
            opened = eng.open_day()
            eng.resolve_day({seat: {} for seat in opened["today"]["awake"]})
            day = eng.state["day"]
            score = eng.score()
            prev = series[day - 1]
            series[day] = score
            if on_day is not None:
                kf_state = copy.deepcopy(eng.state) if day in keyframes else None
                on_day(day, score, kf_state)
            flat = flat + 1 if prev > 0 and score < prev * 1.001 else 0
            if flat >= 10:
                stopped_at_ceiling = True
                break
        return {
            "engine_id": "fastsim-py-v11.1",
            "series": series,
            "stopped_at_ceiling": stopped_at_ceiling,
        }

    series = {work["day"]: E.score(work)}
    while work["day"] < to_days:
        opened = E.open_day(work)
        work, _ = E.resolve_day(opened, {seat: {} for seat in opened["today"]["awake"]})
        day = work["day"]
        score = E.score(work)
        prev = series[day - 1]
        series[day] = score
        if on_day is not None:
            kf_state = copy.deepcopy(work) if day in keyframes else None
            on_day(day, score, kf_state)
        flat = flat + 1 if prev > 0 and score < prev * 1.001 else 0
        if flat >= 10:
            stopped_at_ceiling = True
            break

    return {
        "engine_id": "python-v11.1",
        "series": series,
        "stopped_at_ceiling": stopped_at_ceiling,
    }
