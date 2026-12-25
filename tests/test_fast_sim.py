"""Differential bit-exact parity tests for `tools/fast_sim/` against canonical `eridu.engine`."""

from __future__ import annotations

import json
from collections import Counter

import pytest

from eridu import bots as B
from eridu import engine as E
from tools.fast_sim import FastEngine, run_sim
from tools.fast_sim.bench import make_compound_decide, make_guild_hall_compound_machine
from tools.run_game import PRESETS


def _assert_states_identical(st_fast: dict, st_canon: dict, sc_fast: list, sc_canon: list,
                             stats_fast: dict, stats_canon: dict, label: str) -> None:
    assert sc_fast == sc_canon, f"{label}: daily_scores diverged"
    assert stats_fast["daily_wealth"] == stats_canon["daily_wealth"], f"{label}: daily_wealth diverged"
    assert E.wealth(st_fast) == E.wealth(st_canon), f"{label}: final wealth(state) diverged"
    assert len(st_fast["buildings"]) == len(st_canon["buildings"]), f"{label}: building count diverged"
    assert Counter(b["type"] for b in st_fast["buildings"].values()) == Counter(
        b["type"] for b in st_canon["buildings"].values()
    ), f"{label}: building type breakdown diverged"
    for seat in st_canon["seats"]:
        sf, sc = st_fast["seat"][seat], st_canon["seat"][seat]
        assert sf["coin"] == sc["coin"], f"{label}/{seat}: coin diverged"
        assert sf["debt"] == sc["debt"], f"{label}/{seat}: debt diverged"
        assert sf["stock"] == sc["stock"], f"{label}/{seat}: stock diverged"
        assert sf["priority"] == sc["priority"], f"{label}/{seat}: priority diverged"
    assert st_fast.get("castle") == st_canon.get("castle"), f"{label}: castle state diverged"
    assert st_fast.get("monuments") == st_canon.get("monuments"), f"{label}: monuments state diverged"
    assert st_fast.get("library") == st_canon.get("library"), f"{label}: library state diverged"
    assert json.dumps(st_fast, sort_keys=True) == json.dumps(st_canon, sort_keys=True), (
        f"{label}: canonical JSON state diverged"
    )


@pytest.mark.parametrize("n_seats", [1, 5, 10])
def test_steward_castle_100d_bit_exact(n_seats):
    """Exact day-by-day & final JSON state parity on StewardCastle (N=1, 5, 10; 100d; seed 101)."""
    seats = [f"Agent-{i + 1}" for i in range(n_seats)]
    sw = dict(PRESETS["castle"])

    bots_f = {s: B.StewardCastle(s) for s in seats}
    st_f, sc_f, stats_f = run_sim(seats, 100, 101, sw, lambda st, s, h: bots_f[s].decide(st), fast=True)

    bots_c = {s: B.StewardCastle(s) for s in seats}
    st_c, sc_c, stats_c = run_sim(seats, 100, 101, sw, lambda st, s, h: bots_c[s].decide(st), fast=False)

    _assert_states_identical(st_f, st_c, sc_f, sc_c, stats_f, stats_c, f"StewardCastle N={n_seats}")


@pytest.mark.parametrize("n_seats,min_buildings", [(1, 1000), (10, 10000)])
def test_guild_hall_compound_100d_bit_exact(n_seats, min_buildings):
    """Exact day-by-day & final JSON state parity on a dense Guild Hall + E-10 `for`-loop compounding bot."""
    seats = [f"Agent-{i + 1}" for i in range(n_seats)]
    sw = dict(PRESETS["castle"])
    mach = make_guild_hall_compound_machine()

    st_f, sc_f, stats_f = run_sim(seats, 100, 101, sw, make_compound_decide(mach), fast=True)
    st_c, sc_c, stats_c = run_sim(seats, 100, 101, sw, make_compound_decide(mach), fast=False)

    assert len(st_f["buildings"]) >= min_buildings, (
        f"expected dense city >= {min_buildings} buildings, got {len(st_f['buildings'])}"
    )
    assert st_f["castle"]["level"] >= 1
    _assert_states_identical(st_f, st_c, sc_f, sc_c, stats_f, stats_c, f"CompoundBot N={n_seats}")


def test_collect_events_and_record_days_bit_exact():
    """Verify full event-by-event JSON equality when `collect_events=True, record_days=True`."""
    seats = [f"Agent-{i + 1}" for i in range(5)]
    sw = dict(PRESETS["castle"])

    bots_f = {s: B.StewardCastle(s) for s in seats}
    st_f, sc_f, stats_f = run_sim(
        seats, 30, 101, sw, lambda st, s, h: bots_f[s].decide(st),
        fast=True, record_days=True, collect_events=True,
    )
    bots_c = {s: B.StewardCastle(s) for s in seats}
    st_c, sc_c, stats_c = run_sim(
        seats, 30, 101, sw, lambda st, s, h: bots_c[s].decide(st),
        fast=False, record_days=True, collect_events=True,
    )

    _assert_states_identical(st_f, st_c, sc_f, sc_c, stats_f, stats_c, "Events StewardCastle N=5 30d")
    assert stats_f["day_records"] == stats_c["day_records"]
    assert json.dumps(stats_f["events"], sort_keys=True) == json.dumps(stats_c["events"], sort_keys=True)


def test_non_machine_presets_messages_flags_and_trade_bit_exact():
    """Verify bit-exact parity on non-machine presets (`full` with Auto/Chatty bots exercising messages, flags, listings)."""
    seats = ["Agent-1", "Agent-2", "Agent-3", "Agent-4"]
    sw = dict(PRESETS["groups"])
    peers = {"supplier": "Agent-1", "sleeper": "Agent-2", "helper": "Agent-3", "planner": "Agent-4"}
    roles = {"Agent-1": "supplier", "Agent-2": "sleeper", "Agent-3": "helper", "Agent-4": "planner"}

    bots_f = {s: B.Auto(s, roles[s], peers) for s in seats}
    st_f, sc_f, stats_f = run_sim(seats, 30, 7, sw, lambda st, s, h: bots_f[s].decide(st), fast=True)

    bots_c = {s: B.Auto(s, roles[s], peers) for s in seats}
    st_c, sc_c, stats_c = run_sim(seats, 30, 7, sw, lambda st, s, h: bots_c[s].decide(st), fast=False)

    _assert_states_identical(st_f, st_c, sc_f, sc_c, stats_f, stats_c, "Auto groups N=4 30d")


def test_cross_seat_signals_while_loops_and_selectors_bit_exact():
    """Verify bit-exact parity on cross-seat signals, `first_seat`, `count_seats`, `while`, `for orders/agents/listings`."""
    seats = ["Agent-1", "Agent-2", "Agent-3", "Agent-4"]
    sw = dict(PRESETS["castle"])

    def make_decide():
        def decide(st, seat, h):
            if st["day"] != 1:
                return {"sleep": {"until": "wake_policy"}}
            idx = seats.index(seat)
            prev_seat = seats[(idx - 1) % len(seats)]
            sigs = [
                {"name": "has_bread", "kind": "computed", "expr": [">=", ["stock", "bread"], 6], "initial": False},
                {"name": "chain", "kind": "computed",
                 "expr": ["or", ["sig", f"{prev_seat}/chain"], ["sig", "has_bread"]], "initial": True},
                {"name": "counter", "kind": "counter", "initial": 0},
            ]
            pols = [
                {
                    "name": "tick_counter",
                    "when": ["sig", "chain"],
                    "do": [["add", "counter", 1], ["list", "bread", 2, 8]],
                },
                {
                    "name": "prog_mix",
                    "when": [">=", ["count_seats", ["sig", ["this_seat"], "has_bread"]], 1],
                    "do": [
                        ["let", "x", 0],
                        ["while", ["<", ["var", "x"], 2], [
                            ["let", "x", ["+", ["var", "x"], 1]],
                        ]],
                        ["for", "other", ["listings", "bread"], [
                            ["try", [["take", ["var", "other"], "bread", 1]]],
                            ["break"],
                        ]],
                        ["for", "oid", ["orders", "bread"], [
                            ["if", [">", ["stock", "bread"], 12], [
                                ["try", [["deliver", ["var", "oid"], "bread", 1]]],
                            ]],
                            ["break"],
                        ]],
                        ["if", ["and", ["<", ["count_ge", "house", 1], 4], ["can_afford", "house", 1]], [
                            ["build", "house"],
                        ]],
                    ],
                },
            ]
            return {
                "actions": [["build", "woodlot"]],
                "sleep": {"until": "wake_policy"},
                "settings": {"wake_policy": None, "machine": {"signals": {"set": sigs}, "policies": {"set": pols}}},
            }
        return decide

    st_f, sc_f, stats_f = run_sim(seats, 25, 42, sw, make_decide(), fast=True, record_days=True, collect_events=True)
    st_c, sc_c, stats_c = run_sim(seats, 25, 42, sw, make_decide(), fast=False, record_days=True, collect_events=True)

    _assert_states_identical(st_f, st_c, sc_f, sc_c, stats_f, stats_c, "Cross-seat signals + loops")
    assert json.dumps(stats_f["events"], sort_keys=True) == json.dumps(stats_c["events"], sort_keys=True)


def test_external_mark_shown_heavy_dm_inbox_parity():
    """Regression test for `inbox_waiting` drift when callers invoke `eridu.engine.mark_shown` directly.

    Sends direct messages exceeding `R.PENDING_INBOX` across consecutive days while marking them
    shown via `eridu.engine.mark_shown(opened, ...)` (mirroring journal replay harnesses).
    Without `sync_inbox_waiting`, `FastEngine` spuriously refuses later DMs as 'inbox full'.
    """
    seats = ["Agent-1", "Agent-2", "Agent-3"]
    sw = dict(PRESETS["castle"])
    init = E.new_state(seats, 101, days=15, switches=sw)
    st_c = json.loads(json.dumps(init))
    eng_f = FastEngine(json.loads(json.dumps(init)), collect_events=True)

    for day in range(1, 16):
        op_c = E.open_day(st_c)
        op_f = eng_f.open_day()

        # Mark all due queued messages as shown via canonical `E.mark_shown` on BOTH engines
        for s in seats:
            due_ids = [
                mid for mid, m in op_c["messages"].items()
                if m["delivery"].get(s) == "queued"
                and (m["due"] == day if m["broadcast"] else m["due"] <= day)
            ]
            if due_ids:
                shown = {"messages": due_ids, "posts": []}
                E.mark_shown(op_c, s, day, shown)
                E.mark_shown(op_f, s, day, shown)

        # Agent-1 and Agent-3 flood Agent-2 with direct messages every day (> PENDING_INBOX cumulatively)
        replies = {
            "Agent-1": {"send": [{"to": "Agent-2", "text": f"d{day} msg a"}, {"to": "Agent-2", "text": f"d{day} msg b"}]},
            "Agent-2": {"actions": [["build", "house"]] if day == 1 else []},
            "Agent-3": {"send": [{"to": "Agent-2", "text": f"d{day} msg c"}, {"to": "Agent-2", "text": f"d{day} msg d"}]},
        }
        st_c, ev_c = E.resolve_day(op_c, replies)
        st_f, ev_f = eng_f.resolve_day(replies)
        assert json.dumps(st_f, sort_keys=True) == json.dumps(st_c, sort_keys=True), f"Day {day} state diverged"
        assert json.dumps(ev_f, sort_keys=True) == json.dumps(ev_c, sort_keys=True), f"Day {day} events diverged"
