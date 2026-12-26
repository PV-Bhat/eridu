"""Clean high-throughput simulation runner for rapid playbook & swarm optimization.

API:
    final_state, daily_scores, stats = run_sim(
        seats, days, seed, switches, decide_fn,
        fast=True, record_days=False,
    )
"""

from __future__ import annotations

import time
from typing import Callable

from eridu import engine as E
from eridu import rules as R

from .engine_fast import FastEngine


def _normalize_seats(seats) -> list[str]:
    if isinstance(seats, int):
        return [f"Agent-{i + 1}" for i in range(seats)]
    return list(seats)


def run_sim(
    seats,
    days: int,
    seed,
    switches: dict | None,
    decide_fn: Callable[[dict, str, list], dict | None],
    *,
    fast: bool = True,
    record_days: bool = False,
    collect_events: bool = False,
    on_day: Callable[[int, dict, int], None] | None = None,
) -> tuple[dict, list[int], dict]:
    """Run a deterministic ERiDU simulation with zero SQLite / wake-render overhead.

    Parameters
    ----------
    seats:
        List of seat names (e.g. `["Agent-1", "Agent-2"]`) or an `int` N (expands to `Agent-1..Agent-N`).
    days:
        Number of days to simulate.
    seed:
        Deterministic RNG seed (`int` or `str`).
    switches:
        ERiDU switches dict (e.g. `PRESETS["castle"]`) or `None`.
    decide_fn:
        `decide_fn(state, seat, history) -> reply_dict | None`, invoked once per awake seat per day
        with the opening snapshot, the seat name, and the history list.
    fast:
        When `True` (default), executes via the bit-exact indexed `FastEngine`.
        When `False`, executes via canonical `eridu.engine` (`open_day` + `resolve_day`).
    record_days:
        When `True`, populates `stats["day_records"]` with per-day snapshots of key metrics
        (and passes that list as `history` to `decide_fn`).
    collect_events:
        When `True`, materializes full canonical event dicts for every day (stored in
        `stats["events"]` if `record_days=True`).
    on_day:
        Optional callback `on_day(day, state, score)` called after each day resolves.

    Returns
    -------
    (final_state, daily_scores, stats)
    """
    seat_list = _normalize_seats(seats)
    t0 = time.perf_counter()
    daily_scores: list[int] = []
    daily_wealth: list[int] = []
    history: list[dict] = []
    all_events: list[list[dict]] | None = [] if (record_days and collect_events) else None
    wakes = 0

    if fast:
        eng = FastEngine.new(seat_list, seed, days=days, switches=switches, collect_events=collect_events)
        for _ in range(days):
            opened = eng.open_day()
            awake = opened["today"].get("awake", opened["seats"])
            replies = {}
            for seat in awake:
                wakes += 1
                replies[seat] = decide_fn(opened, seat, history)
            state, events = eng.resolve_day(replies)
            w = eng.wealth()
            sc = w - state["start_wealth"] - E.compute_cost(state)
            daily_wealth.append(w)
            daily_scores.append(sc)
            if record_days:
                mons = state.get("monuments")
                history.append({
                    "day": state["day"],
                    "wealth": w,
                    "score": sc,
                    "buildings": len(state["buildings"]),
                    "castle_level": (state.get("castle") or {}).get("level", 0),
                    "monuments": [m["kind"] for m in mons["built"]] if mons else [],
                })
                if all_events is not None:
                    all_events.append(events)
            if on_day is not None:
                on_day(state["day"], state, sc)
        final_state = eng.state
    else:
        state = E.new_state(seat_list, seed, days=days, switches=switches)
        for _ in range(days):
            opened = E.open_day(state)
            awake = opened["today"].get("awake", opened["seats"])
            replies = {}
            for seat in awake:
                wakes += 1
                replies[seat] = decide_fn(opened, seat, history)
            state, events = E.resolve_day(opened, replies)
            w = E.wealth(state)
            sc = w - state["start_wealth"] - E.compute_cost(state)
            daily_wealth.append(w)
            daily_scores.append(sc)
            if record_days:
                mons = state.get("monuments")
                history.append({
                    "day": state["day"],
                    "wealth": w,
                    "score": sc,
                    "buildings": len(state["buildings"]),
                    "castle_level": (state.get("castle") or {}).get("level", 0),
                    "monuments": [m["kind"] for m in mons["built"]] if mons else [],
                })
                if all_events is not None:
                    all_events.append(events)
            if on_day is not None:
                on_day(state["day"], state, sc)
        final_state = state

    elapsed = time.perf_counter() - t0
    mons = final_state.get("monuments")
    stats = {
        "elapsed_s": elapsed,
        "days_run": days,
        "seats": len(final_state["seats"]),
        "fast": fast,
        "wakes": wakes,
        "final_wealth": daily_wealth[-1] if daily_wealth else E.wealth(final_state),
        "final_score": daily_scores[-1] if daily_scores else E.score(final_state),
        "daily_wealth": daily_wealth,
        "buildings": len(final_state["buildings"]),
        "castle_level": (final_state.get("castle") or {}).get("level", 0),
        "monuments_built": [m["kind"] for m in mons["built"]] if mons else [],
    }
    if record_days:
        stats["day_records"] = history
        if all_events is not None:
            stats["events"] = all_events
    return final_state, daily_scores, stats
