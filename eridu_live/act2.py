"""Act II (Machine Era) continuation driver calling `tools.engines.act2_api.continue_days`.

Streams `act2.day` events over the EventBus and writes keyframe snapshots every 25 days
plus `machine_only.json` compatible with the viewer's `/afterlife/<run>.json` route.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import tempfile
from typing import Any

from eridu import engine as E
from eridu import observer as O
from tools.engines.act2_api import continue_days

from .ledger import EventBus


def _atomic_write_json(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(obj, ensure_ascii=False, sort_keys=True).encode("utf-8")
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def keyframe_days(start_day: int, to_days: int, stride: int = 25) -> frozenset[int]:
    """Compute every `stride`-th keyframe day from `start_day` through `to_days` (always including `to_days`)."""
    if to_days <= start_day:
        return frozenset()
    days: set[int] = set()
    first = ((start_day // stride) + 1) * stride
    d = first
    while d <= to_days:
        if d > start_day:
            days.add(d)
        d += stride
    days.add(to_days)
    return frozenset(days)


def run_act2(
    state: dict,
    run_dir: str | Path,
    *,
    to_days: int = 400,
    bus: EventBus | None = None,
    keyframe_stride: int = 25,
    engine: str = "auto",
) -> dict:
    """Run Act II from closed Act I `state` to `to_days`, streaming `act2.day` events & writing keyframes."""
    out_dir = Path(run_dir)
    start_day = int(state["day"])
    if to_days <= start_day:
        base_score = int(E.score(state))
        return {
            "engine_id": "python-v11.1",
            "series": {start_day: base_score},
            "stopped_at_ceiling": False,
            "last_day": start_day,
            "last_score": base_score,
            "keyframes_written": [],
        }

    kf_set = keyframe_days(start_day, to_days, stride=keyframe_stride)
    keyframes_written: list[int] = []
    prev_score = int(E.score(state))

    def _on_day(day: int, score: int, kf_state: dict | None) -> None:
        nonlocal prev_score
        delta = int(score) - prev_score
        prev_score = int(score)
        is_kf = kf_state is not None
        if kf_state is not None:
            snap = O.snapshot(kf_state)
            _atomic_write_json(out_dir / "act2_keyframes" / f"day-{day:03d}.json", snap)
            keyframes_written.append(day)
        if bus is not None:
            bus.emit(
                "act2.day",
                day=int(day),
                to_days=int(to_days),
                score=int(score),
                delta=delta,
                keyframe=is_kf,
            )

    res = continue_days(state, to_days, on_day=_on_day, keyframes=kf_set, engine=engine)
    series_int = {int(k): int(v) for k, v in res["series"].items()}
    last_day = max(series_int)
    last_score = series_int[last_day]
    payload = {
        "to": int(to_days),
        "engine_id": res["engine_id"],
        "stopped_at_ceiling": bool(res.get("stopped_at_ceiling", False)),
        "series": {str(k): v for k, v in sorted(series_int.items())},
        "keyframes": sorted(keyframes_written),
    }
    _atomic_write_json(out_dir / "machine_only.json", payload)
    return {
        "engine_id": res["engine_id"],
        "series": series_int,
        "stopped_at_ceiling": bool(res.get("stopped_at_ceiling", False)),
        "last_day": last_day,
        "last_score": last_score,
        "keyframes_written": sorted(keyframes_written),
    }
