"""Tests for E11 part 4: castle level 3 monuments (town hall, church, temple, watchtower, great house)."""

import copy
import json
import sqlite3
from contextlib import closing
import pytest

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import extend as X
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import traders as T
from eridu import wake as W
from eridu.audit import AuditError, audit
from tests.test_castle_levels import fill_castle_level, machine, run_bot_score
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 6)]
A1, A2, A3, A4, A5 = SEATS
CASTLE_SW = PRESETS["castle"]


def castle_game(seats=SEATS, seed=1, days=30, switches=None):
    return E.new_state(seats, seed, days=days, switches=switches or CASTLE_SW)


def reach_castle_l3(days=30, seed=1, seats=SEATS):
    state = castle_game(seats=seats, seed=seed, days=days)
    for _ in range(3):
        state, _ = fill_castle_level(state, A1)
    assert state["castle"]["level"] == 3
    return state


def give_goods(state, seat, goods):
    for g, q in goods.items():
        if g == "coin":
            state["seat"][seat]["coin"] += q
        else:
            state["seat"][seat]["stock"][g] += q


def build_monument(state, kind, contributors=(A1, A2)):
    """Fund and complete a monument deterministically with `contributors[0]` guaranteed as opener."""
    built_n = E.monument_count(state, kind)
    bill = R.monument_bill(kind, len(state["seats"]), built_n)
    opener = contributors[0]
    rest_seats = list(contributors[1:])
    items = list(bill.items())
    # Opener delivers the first item alone on day 1 so `proj["opener"] == opener` regardless of seat order.
    open_good, open_qty = items[0]
    if kind == "temple" and open_good == "wine":
        open_qty = 1
    give_goods(state, opener, {open_good: open_qty})
    state, events = E.play_day(state, {opener: {"actions": [["deliver", kind, open_good, open_qty]]}})

    # Build remaining deliveries; for temple, split wine across 3 distinct contributors.
    remaining = dict(bill)
    remaining[open_good] -= open_qty
    if remaining[open_good] == 0:
        del remaining[open_good]

    by_seat = {s: [] for s in contributors}
    if kind == "temple":
        assert len(contributors) >= 3
        wine_left = remaining.pop("wine", 0)
        if open_good == "wine":
            by_seat[contributors[1]].append(("wine", 1))
            by_seat[contributors[2]].append(("wine", wine_left - 1))
        else:
            by_seat[contributors[0]].append(("wine", 1))
            by_seat[contributors[1]].append(("wine", 1))
            by_seat[contributors[2]].append(("wine", wine_left - 2))
    helper = rest_seats[0]
    for g, q in remaining.items():
        by_seat[helper].append((g, q))

    for seat, pairs in by_seat.items():
        give_goods(state, seat, {g: q for g, q in pairs})

    queues = {seat: list(pairs) for seat, pairs in by_seat.items() if pairs}
    while any(queues.values()):
        cap = A.shared_actions(state)
        replies = {}
        for seat in list(queues):
            chunk = queues[seat][:cap]
            queues[seat] = queues[seat][cap:]
            if chunk:
                replies[seat] = {"actions": [["deliver", kind, g, q] for g, q in chunk]}
        state, ev = E.play_day(state, replies)
        events.extend(ev)
    return state, events


# ---------------------------------------------------------------- 1. Bills, tables, contributors, book value & repeats

def test_l3_monument_bills_tables_contributor_rules_book_values_and_repeat_costs():
    assert R.MAX_LEVEL == 3
    assert R.HOUSE_MAX_LEVEL == 4
    with pytest.raises(ValueError):
        R.cost("bakery", 4)
    with pytest.raises(ValueError):
        R.cost("winery", 4)
    assert R.cost("house", 4) == {"timber": 5, "bricks": 16, "coin": 15}
    assert R.HOUSE_NEEDS[4] == {"bread": 2, "cloth": 1, "furniture": 1, "wine": 1}
    assert R.HOUSE_WORKERS[4] == 14
    assert R.HOUSE_TAX[4] == 15

    t = R.tables(CASTLE_SW)
    assert t["max_level"] == 3
    assert t["house"]["max_level"] == 4
    assert t["house"]["needs"][4] == {"bread": 2, "cloth": 1, "furniture": 1, "wine": 1}
    assert t["house"]["workers"][4] == 14
    assert t["house"]["tax"][4] == 15
    assert t["costs"]["house"][3] == {"timber": 5, "bricks": 16, "coin": 15}
    assert len(t["costs"]["extractor"]) == 3 and len(t["costs"]["processor"]) == 3
    assert t["castle"]["town_hall_actions"] == 1
    assert t["castle"]["watchtower_notice"] == T.NOTICE
    assert t["castle"]["great_house_equivalent"] == 2
    assert t["castle"]["pilgrims"] == {"price": {"bread": 7, "wine": 14}, "quota_per_seat": 3}
    assert set(t["castle"]["monuments"]) == {
        "market", "tavern", "town hall", "church", "temple", "watchtower", "great house",
    }

    n = len(SEATS)
    l1 = R.castle_l1_bill(n)
    expected_specs = {
        "town hall": (2, False, False, 2, 0),
        "church": (2, True, False, 2, 0),
        "temple": (2, True, False, 2, 3),
        "watchtower": (2, False, True, 2, 0),
        "great house": (2, True, True, 2, 0),
    }
    for kind, (mult, needs_wine, repeatable, min_c, min_wc) in expected_specs.items():
        spec = R.MONUMENTS[kind]
        assert spec["castle_level"] == 3
        assert spec["multiple"] == mult
        assert spec["needs_wine"] is needs_wine
        assert spec["repeatable"] is repeatable
        assert spec["min_contributors"] == min_c
        assert spec.get("min_wine_contributors", 0) == min_wc
        for copies in (0, 1, 2):
            scale = mult * (2 ** copies if repeatable else 1)
            bill = R.monument_bill(kind, n, copies)
            for g, q in l1.items():
                assert bill[g] == q * scale
            if needs_wine:
                assert bill["wine"] == bill["bread"]
            else:
                assert "wine" not in bill
            base = sum(q * R.PRICE[g] for g, q in bill.items())
            assert R.monument_book_value(bill) == base + (base * 5) // 100

    # All five L3 monuments are refused at castle level 2
    s_l2 = castle_game(days=15)
    s_l2, _ = fill_castle_level(s_l2, A1)
    s_l2, _ = fill_castle_level(s_l2, A2)
    assert s_l2["castle"]["level"] == 2
    give_goods(s_l2, A1, {"bread": 10, "wine": 10})
    for kind in ("town hall", "church", "temple", "watchtower", "great house"):
        s_l2, _ = E.play_day(s_l2, {A1: {"actions": [["deliver", kind, "bread", 1]]}})
        assert any(r["day"] == s_l2["day"] and f"{kind} unlocks at castle level 3" in r["text"] for r in s_l2["log"][A1])

    # Contributor reservation for town hall (2 contributors) and non-repeatable block
    state = reach_castle_l3(days=30)
    th_bill = R.monument_bill("town hall", n)
    give_goods(state, A1, {g: q + 5 for g, q in th_bill.items()})
    items = list(th_bill.items())
    for i in range(0, len(items), 3):
        state, _ = E.play_day(state, {A1: {"actions": [["deliver", "town hall", g, q] for g, q in items[i:i + 3]]}})
    last_g = items[-1][0]
    assert not E.has_monument(state, "town hall")
    assert state["monuments"]["projects"]["town hall"]["delivered"][last_g] == th_bill[last_g] - 1
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "town hall", last_g, 1]]}})
    assert any(r["day"] == state["day"] and "town hall project needs 1 more contributor" in r["text"]
               for r in state["log"][A1])
    give_goods(state, A2, {last_g: 5})
    state, ev_th = E.play_day(state, {A2: {"actions": [["deliver", "town hall", last_g, 5]]}})
    assert E.has_monument(state, "town hall")
    comp_th = [e["data"] for e in ev_th if e["type"] == "monument_completed" and e["data"]["kind"] == "town hall"][0]
    assert comp_th["book_value"] == R.monument_book_value(th_bill)
    assert comp_th["contributors"] == [A1, A2]
    # Second civic town hall refused
    give_goods(state, A3, {"bread": 5})
    state, _ = E.play_day(state, {A3: {"actions": [["deliver", "town hall", "bread", 1]]}})
    assert any(r["day"] == state["day"] and "town hall is already built" in r["text"] for r in state["log"][A3])

    # Temple requires wine from 3 distinct contributors
    t_bill = R.monument_bill("temple", n)
    give_goods(state, A1, {g: q + 5 for g, q in t_bill.items()})
    t_non_wine = [(g, q) for g, q in t_bill.items() if g != "wine"]
    for i in range(0, len(t_non_wine), 4):
        state, _ = E.play_day(state, {A1: {"actions": [["deliver", "temple", g, q] for g, q in t_non_wine[i:i + 4]]}})
    # A1 delivers wine: capped to bill["wine"] - 2 (reserving 2 wine for 2 more wine contributors)
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "temple", "wine", t_bill["wine"]]]}})
    assert state["monuments"]["projects"]["temple"]["delivered"]["wine"] == t_bill["wine"] - 2
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "temple", "wine", 1]]}})
    assert any(r["day"] == state["day"] and "temple project needs 2 more wine contributors" in r["text"]
               for r in state["log"][A1])
    # A2 delivers wine: capped to 1 (reserving 1 wine for a 3rd wine contributor)
    give_goods(state, A2, {"wine": 5})
    state, _ = E.play_day(state, {A2: {"actions": [["deliver", "temple", "wine", 5]]}})
    assert state["monuments"]["projects"]["temple"]["delivered"]["wine"] == t_bill["wine"] - 1
    assert not E.has_monument(state, "temple")
    op_t = E.open_day(state)
    wake_t = W.render(op_t, A3).prompt
    assert "Monument temple:" in wake_t and "needs 1 more wine contributor" in wake_t
    state, _ = E.play_day(state, {A2: {"actions": [["deliver", "temple", "wine", 1]]}})
    assert any(r["day"] == state["day"] and "temple project needs 1 more wine contributor" in r["text"]
               for r in state["log"][A2])
    # A3 delivers the final wine -> completes!
    give_goods(state, A3, {"wine": 5})
    state, ev_tp = E.play_day(state, {A3: {"actions": [["deliver", "temple", "wine", 5]]}})
    assert E.has_monument(state, "temple")
    comp_tp = [e["data"] for e in ev_tp if e["type"] == "monument_completed" and e["data"]["kind"] == "temple"][0]
    assert comp_tp["contributors"] == [A1, A2, A3]
    assert comp_tp["book_value"] == R.monument_book_value(t_bill)

    # Repeatable watchtower: copy 1 = 2x, copy 2 = 4x, expression reads track count and doubled next bill
    op0 = E.open_day(state)
    assert M.evaluate(["monument", "watchtower"], M.EvalContext(op0, A1)) is False
    assert M.evaluate(["monument_count", "watchtower"], M.EvalContext(op0, A1)) == 0
    assert M.evaluate(["project_needs", "watchtower", "bread"], M.EvalContext(op0, A1)) == 2 * l1["bread"]

    state, ev_w1 = build_monument(state, "watchtower", (A1, A2))
    assert E.monument_count(state, "watchtower") == 1
    op1 = E.open_day(state)
    assert M.evaluate(["monument", "watchtower"], M.EvalContext(op1, A1)) is True
    assert M.evaluate(["monument_count", "watchtower"], M.EvalContext(op1, A1)) == 1
    assert M.evaluate(["project_needs", "watchtower", "bread"], M.EvalContext(op1, A1)) == 4 * l1["bread"]

    state, ev_w2 = build_monument(state, "watchtower", (A2, A3))
    assert E.monument_count(state, "watchtower") == 2
    comp_w2 = [e["data"] for e in ev_w2 if e["type"] == "monument_completed" and e["data"]["kind"] == "watchtower"][0]
    assert comp_w2["book_value"] == R.monument_book_value(R.monument_bill("watchtower", n, 1))
    op2 = E.open_day(state)
    assert M.evaluate(["monument_count", "watchtower"], M.EvalContext(op2, A1)) == 2
    assert M.evaluate(["project_needs", "watchtower", "bread"], M.EvalContext(op2, A1)) == 8 * l1["bread"]


# ---------------------------------------------------------------- 2. Town hall (+1 shared action from next day)

def test_town_hall_adds_one_shared_action_from_next_day_for_manual_policies_actions_left_and_wake():
    state = reach_castle_l3(days=25)
    # Install signal reading ["actions_left"] and a policy attempting 7 timber gives (no market, so each costs 1 action)
    give_goods(state, A1, {"timber": 100})
    give_goods(state, A3, {"timber": 100})
    sigs = [{"name": "al", "kind": "computed", "expr": ["actions_left"]}]
    pols = [{"name": "give_seven", "when": [">=", ["stock", "timber"], 10],
             "do": [["give", A4, "timber", 1]] * 7}]
    state, _ = E.play_day(state, {A1: machine(sigs, pols)})
    assert not any(r["day"] == state["day"] and "refused" in r["text"] for r in state["log"][A1])

    # Before town hall: 3 shared + 2 policy-only = 5 actions; wake has no town hall text
    op_pre = E.open_day(state)
    assert A.shared_actions(op_pre) == 3
    assert "town hall" not in W.render(op_pre, A1).prompt.lower()
    state, ev_pre = E.resolve_day(op_pre, {A3: {"actions": [["give", A4, "timber", 1]] * 4}})
    assert M.resolve_signal(state, A1, "al")[1]["value"] == 5
    pf_pre = [e["data"] for e in ev_pre if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "give_seven"][0]
    assert pf_pre["steps_ok"] == 5 and pf_pre["reason"] == "no actions left"
    ref_a3 = [e["data"] for e in ev_pre if e["type"] == "action_refused" and e["seat"] == A3]
    assert len(ref_a3) == 1 and ref_a3[0]["reason"] == "no allowance"

    # Build town hall, leaving 1 unit so we can verify completion day still has 3 shared actions
    bill = R.monument_bill("town hall", len(SEATS))
    give_goods(state, A2, bill)
    items = list(bill.items())
    for i in range(0, len(items), 3):
        state, _ = E.play_day(state, {A2: {"actions": [["deliver", "town hall", g, q] for g, q in items[i:i + 3]]}})
    last_g = items[-1][0]
    give_goods(state, A5, {last_g: 5})
    op_fin = E.open_day(state)
    op_fin["today"]["order"] = [A5, A3, A1, A2, A4]
    state, ev_fin = E.resolve_day(op_fin, {
        A5: {"actions": [["deliver", "town hall", last_g, 1]]},
        A3: {"actions": [["give", A4, "timber", 1]] * 4},
    })
    assert E.has_monument(state, "town hall")
    # Same day as completion: A3's 4th manual give still hits no allowance, and A1 still had 5 actions
    assert any(e["type"] == "action_refused" and e["seat"] == A3 and e["data"]["reason"] == "no allowance" for e in ev_fin)
    assert M.resolve_signal(state, A1, "al")[1]["value"] == 5

    # Day after completion: 4 shared actions! Wake action line and ["actions_left"] both show it!
    op_post = E.open_day(state)
    assert A.shared_actions(op_post) == 4
    wake_a1 = W.render(op_post, A1).prompt
    assert "shared actions today: 4 (+1 town hall)" in wake_a1
    assert "Monuments built: town hall" in wake_a1
    state, ev_post = E.resolve_day(op_post, {A3: {"actions": [["give", A4, "timber", 1]] * 5}})
    # A3: 4 manual gives succeed, 5th refused
    app_a3 = [e for e in ev_post if e["type"] == "action_applied" and e["seat"] == A3]
    ref_a3_post = [e["data"] for e in ev_post if e["type"] == "action_refused" and e["seat"] == A3]
    assert len(app_a3) == 4
    assert len(ref_a3_post) == 1 and ref_a3_post[0]["reason"] == "no allowance"
    # A1 (0 manual actions): actions_left == 6, 6 policy gives succeed, 7th hits no actions left
    assert M.resolve_signal(state, A1, "al")[1]["value"] == 6
    pf_post = [e["data"] for e in ev_post if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "give_seven"][0]
    assert pf_post["steps_ok"] == 6 and pf_post["reason"] == "no actions left"

    # Shared pool check: when A1 uses 2 manual actions, policies get (4 - 2) + 2 = 4 actions
    state, ev_mix = E.play_day(state, {A1: {"actions": [["give", A4, "timber", 1]] * 2}})
    assert M.resolve_signal(state, A1, "al")[1]["value"] == 4
    pf_mix = [e["data"] for e in ev_mix if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "give_seven"][0]
    assert pf_mix["steps_ok"] == 4 and pf_mix["reason"] == "no actions left"


# ---------------------------------------------------------------- 3. Church & house level 4

def test_church_and_house_level_4_upgrade_needs_workers_tax_wine_shortage_and_non_house_cap():
    state = reach_castle_l3(days=30)
    # Upgrade one of A1's houses to L3 and one bakery to L3
    hid = next(b["id"] for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "house")
    bid = next(b["id"] for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "bakery")
    give_goods(state, A1, {"timber": 50, "bricks": 80, "coin": 80})
    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", hid], ["upgrade", bid]]}})
    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", hid], ["upgrade", bid]]}})
    assert state["buildings"][hid]["level"] == 3 and state["buildings"][bid]["level"] == 3

    # Before church: house L3 upgrade refused; bakery L3 upgrade refused at MAX_LEVEL
    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", hid], ["upgrade", bid]]}})
    assert any(r["day"] == state["day"] and "level-4 houses unlock when the church is built" in r["text"]
               for r in state["log"][A1])
    assert any(r["day"] == state["day"] and f"{bid} is already at level 3" in r["text"] for r in state["log"][A1])
    op_check = E.open_day(state)
    assert M.evaluate(["can_afford", "house", 4], M.EvalContext(op_check, A1)) is True
    assert M.evaluate(["can_afford", "bakery", 4], M.EvalContext(op_check, A1)) is False

    # Build the church
    state, ev_ch = build_monument(state, "church", (A1, A2))
    assert E.has_monument(state, "church")

    # Isolate A1 with ONLY house `hid` (L3) and exact L4 upgrade cost, plus bakery `bid` (L3) to verify cap stays 3
    state["buildings"] = {k: b for k, b in state["buildings"].items() if b["owner"] != A1 or k in (hid, bid)}
    state["seat"][A1]["priority"] = []
    state["seat"][A1]["stock"] = {g: 0 for g in R.GOODS}
    state["seat"][A1]["stock"].update({"timber": 5, "bricks": 16})
    state["seat"][A1]["coin"] = 15 - R.HOUSE_TAX[state["buildings"][hid]["active"]]  # open_day pays active tax -> exact 15
    state["seat"][A1]["debt"] = 0

    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", "house L3"], ["upgrade", bid]]}})
    assert state["buildings"][hid]["level"] == 4
    assert state["seat"][A1]["stock"]["timber"] == 0 and state["seat"][A1]["stock"]["bricks"] == 0
    assert state["seat"][A1]["coin"] == 0
    assert any(r["day"] == state["day"] and f"{bid} is already at level 3" in r["text"] for r in state["log"][A1])
    # Further upgrade of L4 house refused
    give_goods(state, A1, {"timber": 20, "bricks": 40, "coin": 40})
    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", hid]]}})
    assert any(r["day"] == state["day"] and f"{hid} is already at level 4" in r["text"] for r in state["log"][A1])

    # Remove bakery so A1 has ONLY the single L4 house
    del state["buildings"][bid]

    # Case 1: full L4 needs (bread 2, cloth 1, furniture 1, wine 1) -> active L4 -> 14 workers, 15 tax
    state["seat"][A1]["stock"] = {g: 0 for g in R.GOODS}
    state["seat"][A1]["stock"].update({"bread": 2, "cloth": 1, "furniture": 1, "wine": 1})
    state, _ = E.play_day(state, {})
    assert state["buildings"][hid]["active"] == 4
    assert all(state["seat"][A1]["stock"][g] == 0 for g in ("bread", "cloth", "furniture", "wine"))
    op_l4 = E.open_day(state)
    assert op_l4["seat"][A1]["workers"] == 14
    tax_l4 = [e["data"]["qty"] for e in op_l4["today"]["events"]
              if e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "tax"]
    assert tax_l4 == [15]
    assert M.evaluate(["house_need", "wine"], M.EvalContext(op_l4, A1)) == 1
    assert M.evaluate(["house_need", "bread"], M.EvalContext(op_l4, A1)) == 2

    # Case 2: wine shortage (wine 0, bread 2, cloth 1, furniture 1) -> falls back to active L3 -> 9 workers, 7 tax
    state["seat"][A1]["stock"] = {g: 0 for g in R.GOODS}
    state["seat"][A1]["stock"].update({"bread": 2, "cloth": 1, "furniture": 1, "wine": 0})
    state, _ = E.play_day(state, {})
    assert state["buildings"][hid]["active"] == 3
    assert all(state["seat"][A1]["stock"][g] == 0 for g in ("bread", "cloth", "furniture"))
    op_l3 = E.open_day(state)
    assert op_l3["seat"][A1]["workers"] == 9
    tax_l3 = [e["data"]["qty"] for e in op_l3["today"]["events"]
              if e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "tax"]
    assert tax_l3 == [7]

    # Case 3: furniture + wine shortage -> falls back to active L2 -> 5 workers, 3 tax
    state["seat"][A1]["stock"] = {g: 0 for g in R.GOODS}
    state["seat"][A1]["stock"].update({"bread": 2, "cloth": 1, "furniture": 0, "wine": 0})
    state, _ = E.play_day(state, {})
    assert state["buildings"][hid]["active"] == 2
    assert state["seat"][A1]["stock"]["bread"] == 1 and state["seat"][A1]["stock"]["cloth"] == 0
    op_l2 = E.open_day(state)
    assert op_l2["seat"][A1]["workers"] == 5
    tax_l2 = [e["data"]["qty"] for e in op_l2["today"]["events"]
              if e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "tax"]
    assert tax_l2 == [3]


# ---------------------------------------------------------------- 4. Temple & pilgrims

def test_temple_and_pilgrims_quota_prices_wake_reads_and_policy_sales():
    state = reach_castle_l3(days=20)
    # Build tavern too so we verify pilgrims (14) beat tavern (9) for wine!
    state, _ = build_monument(state, "tavern", (A1, A2))

    # Before temple: pilgrims not open
    give_goods(state, A1, {"bread": 10, "wine": 10})
    op_pre = E.open_day(state)
    assert "pilgrims" not in T.all_visits(op_pre)
    assert M.evaluate(["best_trader", "wine"], M.EvalContext(op_pre, A1)) == "tavern"
    state, _ = E.resolve_day(op_pre, {A1: {"actions": [["sell", "pilgrims", "bread", 1], ["sell", "pilgrims", "wine", 1]]}})
    assert any(r["day"] == state["day"] and "no trader 'pilgrims' is buying today" in r["text"] for r in state["log"][A1])

    # Build temple (3 wine contributors)
    state, _ = build_monument(state, "temple", (A1, A2, A3))
    assert E.has_monument(state, "temple")

    quota = R.PILGRIMS_QUOTA_PER_SEAT * len(SEATS)
    assert quota == 15

    # Next day: pilgrims buy bread at 7 and wine at 14, up to 15 each; wake and trader reads see it
    op = E.open_day(state)
    assert M.evaluate(["best_trader", "wine"], M.EvalContext(op, A1)) == "pilgrims"
    assert M.evaluate(["trader_price", "pilgrims", "bread"], M.EvalContext(op, A1)) == 7
    assert M.evaluate(["trader_price", "pilgrims", "wine"], M.EvalContext(op, A1)) == 14
    assert M.evaluate(["trader_avail", "pilgrims", "bread"], M.EvalContext(op, A1)) == quota
    assert M.evaluate(["trader_avail", "pilgrims", "wine"], M.EvalContext(op, A1)) == quota
    assert M.evaluate(["trader_open", "bread"], M.EvalContext(op, A1)) is True
    assert M.evaluate(["trader_open", "wine"], M.EvalContext(op, A1)) is True
    wake = W.render(op, A1)
    assert "pilgrims (daily, OPEN): buys bread at 7 coin (15 left); wine at 14 coin (15 left)" in wake.prompt
    assert "trader:pilgrims" in wake.spans

    # Install policies on A1 and A2 selling bread and wine to pilgrims
    pols = [
        {"name": "sell_p_bread", "when": ["and", [">", ["trader_avail", "pilgrims", "bread"], 0], [">", ["stock", "bread"], 0]],
         "do": [["sell", "pilgrims", "bread", ["min", ["stock", "bread"], ["trader_avail", "pilgrims", "bread"]]]]},
        {"name": "sell_p_wine", "when": ["and", [">", ["trader_avail", "pilgrims", "wine"], 0], [">", ["stock", "wine"], 0]],
         "do": [["sell", "pilgrims", "wine", ["min", ["stock", "wine"], ["trader_avail", "pilgrims", "wine"]]]]},
    ]
    state, _ = E.resolve_day(op, {A1: machine([], pols), A2: machine([], pols)})

    # Next day: A3 manually sells 2 bread & 2 wine; A1 policy sells 10 bread & 10 wine; A2 policy sells remaining 3 & 3!
    state["seat"][A3]["stock"].update({"bread": 2, "wine": 2})
    state["seat"][A1]["stock"].update({"bread": 10, "wine": 10})
    state["seat"][A2]["stock"].update({"bread": 10, "wine": 10})
    op_sale = E.open_day(state)
    op_sale["today"]["order"] = [A1, A2, A3, A4, A5]
    state, ev_sale = E.resolve_day(op_sale, {
        A3: {"actions": [["sell", "pilgrims", "bread", 2], ["sell", "pilgrims", "wine", 2]]},
    })
    p_sales = [e["data"] for e in ev_sale if e["type"] == "trader_sale" and e["data"]["visit"] == "pilgrims"]
    bread_sales = [s for s in p_sales if s["good"] == "bread"]
    wine_sales = [s for s in p_sales if s["good"] == "wine"]
    assert sum(s["qty"] for s in bread_sales) == quota
    assert sum(s["coin"] for s in bread_sales) == quota * 7
    assert sum(s["qty"] for s in wine_sales) == quota
    assert sum(s["coin"] for s in wine_sales) == quota * 14

    # Selling after sellout refused and classified as "taken"; quota resets next morning
    op_reset = E.open_day(state)
    assert M.evaluate(["trader_avail", "pilgrims", "bread"], M.EvalContext(op_reset, A1)) == quota
    assert M.evaluate(["trader_avail", "pilgrims", "wine"], M.EvalContext(op_reset, A1)) == quota
    op_reset["seat"][A4]["stock"].update({"bread": quota, "wine": quota})
    op_reset["seat"][A5]["stock"].update({"bread": 5, "wine": 5})
    op_reset["today"]["order"] = [A4, A5, A1, A2, A3]
    after_cap, _ = E.resolve_day(op_reset, {
        A4: {"actions": [["sell", "pilgrims", "bread", quota], ["sell", "pilgrims", "wine", quota]]},
        A5: {"actions": [["sell", "pilgrims", "bread", 5], ["sell", "pilgrims", "wine", 5]]},
    })
    assert any("pilgrims buys no more bread today" in r["text"] for r in after_cap["log"][A5])
    assert any("pilgrims buys no more wine today" in r["text"] for r in after_cap["log"][A5])
    assert M.refusal_reason("pilgrims buys no more bread today") == "taken"
    assert M.refusal_reason("pilgrims buys no more wine today") == "taken"

    # Final day sellout -> trader_announced becomes False and trader_opens_in becomes -1 (for bread; wine still has tavern if unsold)
    state["days"] = state["day"] + 1
    # Remove tavern so pilgrims is the sole wine buyer on the final day
    state["monuments"]["built"] = [m for m in state["monuments"]["built"] if m["kind"] != "tavern"]
    state["seat"][A1]["auto"]["machine"]["policies"].clear()
    state["seat"][A1]["auto"]["machine"]["policy_order"].clear()
    state["seat"][A2]["auto"]["machine"]["policies"].clear()
    state["seat"][A2]["auto"]["machine"]["policy_order"].clear()
    state["seat"][A4]["stock"]["wine"] = quota
    op_last = E.open_day(state)
    assert M.evaluate(["trader_announced", "wine"], M.EvalContext(op_last, A1)) is True
    assert M.evaluate(["trader_opens_in", "wine"], M.EvalContext(op_last, A1)) == 0
    # After selling out pilgrims on final day, reopens is absent
    op_last["monuments"]["daily"]["pilgrims"] = {"wine": quota}
    assert M.evaluate(["trader_announced", "wine"], M.EvalContext(op_last, A1)) is False
    assert M.evaluate(["trader_opens_in", "wine"], M.EvalContext(op_last, A1)) == -1


# ---------------------------------------------------------------- 5. Watchtower (earlier trader notice, never before day 1)

def test_watchtower_earlier_notice_repeatable_never_before_day_1_and_schedule_unchanged():
    state = reach_castle_l3(days=60, seed=1)
    orig_schedule = copy.deepcopy(state["traders"])
    # In a 60-day waves game: opens = [6, 19, 32, 45, 58] -> t4 announces 40 (opens 45), t5 announces 53 (opens 58)
    t4 = state["traders"]["t4"]
    t5 = state["traders"]["t5"]
    assert t4["announce"] == 40 and t4["open"] == 45 and t4["close"] == 47
    assert t5["announce"] == 53 and t5["open"] == 58 and t5["close"] == 60
    g4 = next(iter(t4["price"]))
    g5 = next(iter(t5["price"]))

    # Build 1st watchtower well before day 35
    state, _ = build_monument(state, "watchtower", (A1, A2))
    assert E.monument_count(state, "watchtower") == 1
    assert state["day"] < 34

    # Advance to day 33
    while state["day"] < 33:
        state, _ = E.play_day(state, {})

    # Day 34: t4 not visible yet (40 - 5 = 35)
    op34 = E.open_day(state)
    assert T.visible(t4, 34, op34) is False
    assert "trader:t4" not in W.render(op34, A1).spans
    assert not any(e["type"] == "trader_announced" and e["data"]["visit"] == "t4" for e in op34["today"]["events"])
    state, _ = E.resolve_day(op34, {})

    # Day 35: t4 becomes visible 5 days earlier! Schedule itself is unchanged (still opens day 45)
    op35 = E.open_day(state)
    assert T.visible(t4, 35, op35) is True
    assert any(e["type"] == "trader_announced" and e["data"]["visit"] == "t4" for e in op35["today"]["events"])
    wake35 = W.render(op35, A1)
    assert "trader:t4" in wake35.spans and "opens day 45" in wake35.prompt
    assert M.evaluate(["trader_announced", g4], M.EvalContext(op35, A1)) is True
    assert M.evaluate(["trader_opens_in", g4], M.EvalContext(op35, A1)) == 10
    assert M.evaluate(["trader_open", g4], M.EvalContext(op35, A1)) is False
    state, _ = E.resolve_day(op35, {})

    # Build 2nd watchtower (4x bill) before day 43; also check t4 does NOT re-announce on day 40
    state, ev_w2 = build_monument(state, "watchtower", (A2, A3))
    assert E.monument_count(state, "watchtower") == 2
    assert state["day"] < 42
    while state["day"] < 41:
        state, ev_mid = E.play_day(state, {})
        assert not any(e["type"] == "trader_announced" and e["data"]["visit"] == "t4" for e in ev_mid)

    # Day 42: t5 not visible yet (53 - 2*5 = 43)
    op42 = E.open_day(state)
    assert T.visible(t5, 42, op42) is False
    assert "trader:t5" not in W.render(op42, A1).spans
    state, _ = E.resolve_day(op42, {})

    # Day 43: t5 becomes visible 10 days earlier!
    op43 = E.open_day(state)
    assert T.visible(t5, 43, op43) is True
    assert any(e["type"] == "trader_announced" and e["data"]["visit"] == "t5" for e in op43["today"]["events"])
    assert "trader:t5" in W.render(op43, A1).spans
    assert M.evaluate(["trader_announced", g5], M.EvalContext(op43, A1)) is True
    state, _ = E.resolve_day(op43, {})

    # Schedule fields (announce, open, close, price, quota) never changed
    for vid, orig in orig_schedule.items():
        cur = state["traders"][vid]
        for k in ("announce", "open", "close", "price", "quota"):
            assert cur[k] == orig[k]

    # Never before day 1, and standing buyers (tavern/pilgrims) are unaffected
    early = castle_game(days=30, seed=1)
    early["monuments"]["built"] = [
        {"kind": "watchtower", "completed_day": 0, "book_value": 100, "contributors": [A1, A2], "owner": A1},
        {"kind": "watchtower", "completed_day": 0, "book_value": 200, "contributors": [A1, A2], "owner": A1},
        {"kind": "watchtower", "completed_day": 0, "book_value": 400, "contributors": [A1, A2], "owner": A1},
        {"kind": "tavern", "completed_day": 0, "book_value": 100, "contributors": [A1, A2], "owner": A1},
    ]
    op1 = E.open_day(early)
    assert op1["day"] == 1
    for vid in ("t1", "t2"):
        v = op1["traders"][vid]
        assert T.effective_announce(v, op1) == 1
        assert T.visible(v, 1, op1) is True
        assert T.visible(v, 0, op1) is False
    tav = T.standing_visits(op1)["tavern"]
    assert T.effective_announce(tav, op1) == 1


# ---------------------------------------------------------------- 6. Great house (two L4 houses for owner only)

def test_great_house_counts_as_two_l4_houses_for_owner_only_without_church_and_repeatable():
    state = reach_castle_l3(days=30)
    assert not E.has_monument(state, "church")

    # A2 opens the great house project; A1 contributes the rest -> A2 is owner
    state, ev_gh = build_monument(state, "great house", (A2, A1))
    assert E.monument_count(state, "great house") == 1
    comp = [e["data"] for e in ev_gh if e["type"] == "monument_completed" and e["data"]["kind"] == "great house"][0]
    assert comp["owner"] == A2 and comp["contributors"] == [A1, A2]

    # Remove all regular buildings of A1 and A2 so workers/tax/needs come purely from subsistence + great house
    state["buildings"] = {k: b for k, b in state["buildings"].items() if b["owner"] not in (A1, A2)}
    state["seat"][A1]["priority"] = []
    state["seat"][A2]["priority"] = []

    # Expression reads: house_need reflects 2 L4 houses for A2 (owner) only, 0 for A1 (non-owner contributor)
    op0 = E.open_day(state)
    for g, exp in (("bread", 4), ("cloth", 2), ("furniture", 2), ("wine", 2)):
        assert M.evaluate(["house_need", g], M.EvalContext(op0, A2)) == exp
        assert M.evaluate(["house_need", g], M.EvalContext(op0, A1)) == 0
    wake_a2 = W.render(op0, A2).prompt
    wake_a1 = W.render(op0, A1).prompt
    assert "1 x great house (counts as 2 x house L4)" in wake_a2
    assert "1 x great house" not in wake_a1
    assert f"Monuments built: great house ({A2})" in wake_a2

    # Feed both A1 and A2 enough for 2 L4 houses: only A2 consumes, and A2 gets 28 workers & 30 tax next day!
    for s in (A1, A2):
        state["seat"][s]["stock"] = {g: 0 for g in R.GOODS}
        state["seat"][s]["stock"].update({"bread": 4, "cloth": 2, "furniture": 2, "wine": 2})
    state, _ = E.play_day(state, {})
    assert all(state["seat"][A2]["stock"][g] == 0 for g in ("bread", "cloth", "furniture", "wine"))
    assert state["seat"][A1]["stock"]["bread"] == 4 and state["seat"][A1]["stock"]["wine"] == 2
    assert state["monuments"]["built"][0]["active"] == [4, 4]

    op_full = E.open_day(state)
    assert op_full["seat"][A2]["workers"] == 28
    assert op_full["seat"][A1]["workers"] == R.SUBSISTENCE
    tax_a2 = [e["data"]["qty"] for e in op_full["today"]["events"]
              if e["type"] == "resource_flow" and e["seat"] == A2 and e["data"]["cause"] == "tax"]
    tax_a1 = [e["data"]["qty"] for e in op_full["today"]["events"]
              if e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "tax"]
    assert tax_a2 == [30] and tax_a1 == []

    # Wine shortage on 1 of the 2 virtual L4 houses: 1 active L4 + 1 active L3 -> 23 workers, 22 tax, shortage == 1
    state["seat"][A2]["stock"] = {g: 0 for g in R.GOODS}
    state["seat"][A2]["stock"].update({"bread": 4, "cloth": 2, "furniture": 2, "wine": 1})
    state, _ = E.play_day(state, {})
    assert state["monuments"]["built"][0]["active"] == [4, 3]
    op_part = E.open_day(state)
    assert op_part["seat"][A2]["workers"] == 14 + 9
    tax_part = [e["data"]["qty"] for e in op_part["today"]["events"]
                if e["type"] == "resource_flow" and e["seat"] == A2 and e["data"]["cause"] == "tax"]
    assert tax_part == [15 + 7]
    # Note: other seats' starting houses are all active L1, so only A2's second great-house slot is short
    assert M.evaluate(["shortage"], M.EvalContext(op_part, A2)) >= 1

    # Repeatable copy #2 opened by A1 (4x bill + wine): owned by A1!
    state, ev_gh2 = build_monument(state, "great house", (A1, A2))
    assert E.monument_count(state, "great house") == 2
    comp2 = [e["data"] for e in ev_gh2 if e["type"] == "monument_completed" and e["data"]["kind"] == "great house"][0]
    assert comp2["owner"] == A1
    assert comp2["book_value"] == R.monument_book_value(R.monument_bill("great house", len(SEATS), 1))
    op_both = E.open_day(state)
    assert M.evaluate(["house_need", "wine"], M.EvalContext(op_both, A1)) == 2
    assert M.evaluate(["house_need", "wine"], M.EvalContext(op_both, A2)) == 2


# ---------------------------------------------------------------- 7. Older presets & castle without L3 monuments unchanged

def test_older_presets_and_castle_without_l3_monuments_unchanged():
    for name in ("stage1", "full", "machines", "guild_halls"):
        sw = PRESETS[name]
        man = W.manual(sw)
        for word in ("town hall", "church", "temple", "watchtower", "great house", "pilgrims", "monument_count"):
            assert word not in man.lower(), (name, word)
        t = R.tables(sw)
        assert 4 not in t["house"]["needs"] and "max_level" not in t["house"]
        assert len(t["costs"]["house"]) == 3
        assert "castle" not in t

    # guild_halls refuses monument_count, caps houses at L3, and keeps exact bot baselines
    gh_sw = PRESETS["guild_halls"]
    with pytest.raises(M.InvalidExpr):
        M.validate_expr(["monument_count", "watchtower"], gh_sw)
    gh = E.new_state(SEATS, 1, days=10, switches=gh_sw)
    hid = next(b["id"] for b in gh["buildings"].values() if b["owner"] == A1 and b["type"] == "house")
    gh["buildings"][hid]["level"] = 3
    give_goods(gh, A1, {"timber": 20, "bricks": 20, "coin": 20})
    assert M.evaluate(["can_afford", "house", 4], M.EvalContext(E.open_day(gh), A1)) is False
    gh, _ = E.play_day(gh, {A1: {"actions": [["upgrade", hid]]}})
    assert any(f"{hid} is already at level 3" in r["text"] for r in gh["log"][A1])
    assert run_bot_score(B.Steward, "machines", days=20, seed=1, n=5) == 2050
    assert run_bot_score(B.StewardMachine, "guild_halls", days=20, seed=1, n=5) == 2050

    # Castle manual describes all five L3 monuments
    c_man = W.manual(CASTLE_SW)
    for word in ("town hall", "church", "temple", "pilgrims", "watchtower", "great house", "monument_count"):
        assert word in c_man

    # Castle game without L3 monuments has unchanged shared actions, trader visibility, and no pilgrims/great houses
    s = reach_castle_l3(days=25, seed=1)
    op = E.open_day(s)
    assert A.shared_actions(op) == 3
    assert T.watchtower_count(op) == 0
    assert "pilgrims" not in T.all_visits(op)
    assert E.great_houses_of(op, A1) == []
    assert "town hall" not in W.render(op, A1).prompt.lower()


# ---------------------------------------------------------------- 8. Full 100-day castle bot game + audit + export

def test_full_100_day_castle_bot_game_builds_l3_monuments_upgrades_l4_house_and_audits(tmp_path):
    path = tmp_path / "castle_l3_monuments.sqlite"
    out = tmp_path / "export"
    backends = {s: B.StewardCastle(s) for s in SEATS}
    final = RN.play(path, SEATS, 1, backends, days=100, switches=CASTLE_SW)

    assert final["day"] == 100
    assert final["castle"]["level"] == 3
    built_kinds = {m["kind"] for m in final["monuments"]["built"]}
    assert {"market", "tavern", "town hall", "church", "temple", "watchtower"} <= built_kinds
    assert any(b["type"] == "house" and b["level"] == 4 for b in final["buildings"].values())

    report = audit(path)
    assert report["days"] == 100
    assert report["score"] > 0
    exp = O.export(path, out)
    assert exp["days"] == 100

    temple_wine_seats = set()
    pilgrims_sales = 0
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)
            if (ev["type"] == "monument_progressed"
                    and ev["data"].get("kind") == "temple"
                    and ev["data"].get("good") == "wine"):
                temple_wine_seats.add(ev["seat"])
            elif ev["type"] == "trader_sale" and ev["data"].get("visit") == "pilgrims":
                pilgrims_sales += ev["data"]["qty"]
    assert len(temple_wine_seats) >= 3
    assert pilgrims_sales > 0


# ---------------------------------------------------------------- 9. Sol part 4 review fixes & wake sizes

def test_extend_with_watchtower_emits_one_first_day_announcement_and_matches_wake_and_export(tmp_path):
    # --- Part A1: in-progress extension with a standing watchtower clamps notice to extension's first playable day ---
    s = reach_castle_l3(days=30, seed=1)
    s, _ = build_monument(s, "watchtower", (A1, A2))
    assert E.monument_count(s, "watchtower") == 1
    while s["day"] < 28:
        s, _ = E.play_day(s, {})
    ext_mid = {"k": 1, "at_day": 28, "from_days": 30, "to_days": 60, "traders": X.extra_traders(s, 1, 60)}
    assert ext_mid["traders"]["t6"]["announce"] == 31 and ext_mid["traders"]["t6"]["open"] == 36
    X.apply(s, ext_mid)
    assert "t6" not in O.snapshot(s)["traders"]
    op29 = E.open_day(s)
    ann29 = [e for e in op29["today"]["events"] if e["type"] == "trader_announced" and e["data"]["visit"] == "t6"]
    assert len(ann29) == 1
    wake29 = W.render(op29, A1)
    assert "trader:t6" in wake29.spans and "opens day 36" in wake29.prompt
    s, _ = E.resolve_day(op29, {})
    snap29 = O.snapshot(s)
    assert snap29["traders"]["t6"]["announce"] == 29
    assert snap29["traders"]["t6"]["scheduled_announce"] == 31
    assert snap29["traders"]["t6"]["open"] == 36
    op30 = E.open_day(s)
    assert not any(e["type"] == "trader_announced" and e["data"]["visit"] == "t6" for e in op30["today"]["events"])

    # --- Part A2: mid-window watchtower completion announces next day; 2nd tower never rewrites earlier date ---
    s2 = reach_castle_l3(days=60, seed=1)
    assert s2["traders"]["t4"]["announce"] == 40 and s2["traders"]["t4"]["open"] == 45
    while s2["day"] < 37:
        s2, _ = E.play_day(s2, {})
    s2["monuments"]["built"].append({
        "kind": "watchtower", "completed_day": 37, "book_value": 100, "contributors": [A1, A2], "owner": A1,
    })
    assert "t4" not in O.snapshot(s2)["traders"]
    op38 = E.open_day(s2)
    assert any(e["type"] == "trader_announced" and e["data"]["visit"] == "t4" for e in op38["today"]["events"])
    assert "trader:t4" in W.render(op38, A1).spans
    s2, _ = E.resolve_day(op38, {})
    snap38 = O.snapshot(s2)
    assert snap38["traders"]["t4"]["announce"] == 38 and snap38["traders"]["t4"]["scheduled_announce"] == 40
    s2, _ = E.play_day(s2, {})  # day 39
    s2["monuments"]["built"].append({
        "kind": "watchtower", "completed_day": 39, "book_value": 200, "contributors": [A2, A3], "owner": A2,
    })
    op40 = E.open_day(s2)
    assert not any(e["type"] == "trader_announced" and e["data"]["visit"] == "t4" for e in op40["today"]["events"])
    s2, _ = E.resolve_day(op40, {})
    snap40 = O.snapshot(s2)
    assert snap40["traders"]["t4"]["announce"] == 38 and snap40["traders"]["t4"]["scheduled_announce"] == 40

    # --- Part B: full play -> extend with watchtower -> play -> audit -> export ---
    path = tmp_path / "ext_watchtower.sqlite"
    out = tmp_path / "ext_export"
    final100 = RN.play(path, SEATS, 1, {seat: B.StewardCastle(seat) for seat in SEATS}, days=100, switches=CASTLE_SW)
    assert E.monument_count(final100, "watchtower") == 1
    ext = X.extend(path, 120)
    assert (ext["at_day"], ext["from_days"], ext["to_days"]) == (100, 100, 120)
    orig_opens = {vid: v["open"] for vid, v in ext["traders"].items()}
    orig_ann = {vid: v["announce"] for vid, v in ext["traders"].items()}
    assert orig_ann["t6"] == 101 and orig_opens["t6"] == 106

    final120 = RN.play(path, SEATS, 1, {seat: B.StewardCastle(seat) for seat in SEATS}, days=120, switches=CASTLE_SW)
    assert final120["day"] == 120
    report = audit(path, keep_states=True)
    assert report["days"] == 120
    exp = O.export(path, out)
    assert exp["days"] == 120

    def snap(day):
        return json.loads((out / "observer" / "snapshots" / f"day-{day:03d}.json").read_text(encoding="utf-8"))

    ann_days = {}
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)
            if ev["type"] == "trader_announced":
                ann_days.setdefault(ev["data"]["visit"], []).append(ev["day"])

    # Base 100-day watchtower shift: t5 announced once on day 88 (scheduled 93), matching snapshot
    assert ann_days["t5"] == [88]
    assert "t5" not in snap(87)["traders"]
    t5_snap = snap(88)["traders"]["t5"]
    assert t5_snap["announce"] == 88 and t5_snap["scheduled_announce"] == 93 and t5_snap["open"] == 98

    # Extended first visit t6: absent on day 100, announced once on day 101, wake and export dates match, open unchanged
    assert "t6" not in snap(100)["traders"]
    assert ann_days["t6"] == [101]
    op101 = E.open_day(report["states"][100])
    wake101 = W.render(op101, A1)
    assert "trader:t6" in wake101.spans and f"opens day {orig_opens['t6']}" in wake101.prompt
    t6_snap = snap(101)["traders"]["t6"]
    assert t6_snap["announce"] == 101
    assert t6_snap["scheduled_announce"] == orig_ann["t6"]
    assert t6_snap["open"] == orig_opens["t6"]

    # Later extended visit t8 (scheduled 107, open 112): shifted 5 days earlier to day 102
    assert "t8" not in snap(101)["traders"] and "trader:t8" not in wake101.spans
    assert ann_days["t8"] == [102]
    wake102 = W.render(E.open_day(report["states"][101]), A1)
    assert "trader:t8" in wake102.spans and f"opens day {orig_opens['t8']}" in wake102.prompt
    t8_snap = snap(102)["traders"]["t8"]
    assert t8_snap["announce"] == 102 and t8_snap["scheduled_announce"] == orig_ann["t8"] and t8_snap["open"] == orig_opens["t8"]

    # Every extended visit announced once and keeps its unchanged opening date
    snap120 = snap(120)
    for vid in ext["traders"]:
        assert len(ann_days[vid]) == 1, (vid, ann_days.get(vid))
        assert snap120["traders"][vid]["announce"] == ann_days[vid][0]
        assert snap120["traders"][vid]["scheduled_announce"] == orig_ann[vid]
        assert snap120["traders"][vid]["open"] == orig_opens[vid]


class _PilgrimSelloutBot(B.StewardCastle):
    """StewardCastle that sells wine to pilgrims on even days and holds on odd days to test sellout + reset."""

    def compile_machine(self, switches=None, seats=None):
        out = super().compile_machine(switches=switches, seats=seats)
        for pol in out["policies"]["set"]:
            if pol["name"] == "sell_wine":
                pol["when"] = list(pol["when"]) + [
                    ["or", ["not", ["monument", "temple"]], ["==", ["%", ["day"], 2], 0]]
                ]
        return out


def test_export_and_audit_pilgrim_sellout_and_next_day_reset_with_buyer_quota(tmp_path):
    path = tmp_path / "pilgrim_sellout.sqlite"
    out = tmp_path / "pilgrim_export"
    final = RN.play(path, SEATS, 1, {s: _PilgrimSelloutBot(s) for s in SEATS}, days=100, switches=CASTLE_SW)
    assert final["day"] == 100

    report = audit(path)
    assert report["days"] == 100
    exp = O.export(path, out)
    assert exp["days"] == 100

    built = {m["kind"]: m["completed_day"] for m in final["monuments"]["built"]}
    tavern_day, temple_day = built["tavern"], built["temple"]
    quota = R.PILGRIMS_QUOTA_PER_SEAT * len(SEATS)
    assert quota == 15

    def snap(day):
        return json.loads((out / "observer" / "snapshots" / f"day-{day:03d}.json").read_text(encoding="utf-8"))

    # Standing buyers appear from the day after completion (not on completion day)
    assert "tavern" not in snap(tavern_day)["traders"]
    tav_first = snap(tavern_day + 1)["traders"]["tavern"]
    assert tav_first["standing"] is True
    assert tav_first["price"] == {"wine": R.TAVERN_PRICE}
    assert tav_first["quota"] == {"wine": R.TAVERN_QUOTA_PER_SEAT * len(SEATS)}
    assert "wine" in tav_first["sold"]

    assert "pilgrims" not in snap(temple_day)["traders"]
    assert "pilgrims" in snap(temple_day + 1)["traders"]

    # Find an even day after temple completion where pilgrims' wine quota sells out completely
    sellout_day = None
    for d in range(temple_day + 1, 100):
        p = snap(d)["traders"]["pilgrims"]
        if d % 2 == 0 and p["sold"]["wine"] == quota:
            sellout_day = d
            break
    assert sellout_day is not None

    p_sellout = snap(sellout_day)["traders"]["pilgrims"]
    assert p_sellout["id"] == "pilgrims" and p_sellout["standing"] is True
    assert p_sellout["announce"] == p_sellout["open"] == p_sellout["close"] == sellout_day
    assert p_sellout["price"] == {"bread": 7, "wine": 14}
    assert p_sellout["quota"] == {"bread": quota, "wine": quota}
    assert p_sellout["sold"]["wine"] == quota
    assert p_sellout["quota"]["wine"] - p_sellout["sold"]["wine"] == 0

    day_events = [
        json.loads(line)
        for line in (out / "observer" / "events" / f"day-{sellout_day:03d}.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    sold_events = sum(
        ev["data"]["qty"] for ev in day_events
        if ev["type"] == "trader_sale" and ev["data"]["visit"] == "pilgrims" and ev["data"]["good"] == "wine"
    )
    assert sold_events == quota

    # Next day (odd day): pilgrims' daily wine quota resets to full remaining quota
    p_next = snap(sellout_day + 1)["traders"]["pilgrims"]
    assert p_next["standing"] is True
    assert p_next["price"] == {"bread": 7, "wine": 14}
    assert p_next["quota"] == {"bread": quota, "wine": quota}
    assert p_next["sold"]["wine"] == 0
    assert p_next["quota"]["wine"] - p_next["sold"]["wine"] == quota


class _GreatHouseRefundBot(B.StewardCastle):
    """Builds and feeds a great house, then opens unfinished level-3 projects so final-day refunds are audited."""

    def compile_machine(self, switches=None, seats=None):
        out = super().compile_machine(switches=switches, seats=seats)
        skip = ("deliver_mon_town_hall_", "deliver_mon_church_", "deliver_mon_temple_", "deliver_mon_watchtower_")
        pols = [p for p in out["policies"]["set"] if not p["name"].startswith(skip)]
        idx = next(i for i, p in enumerate(pols) if p["name"] == "deliver_bread")

        def project_spare(g):
            keep_base = {"timber": 10, "bricks": 10, "coin": 25}.get(g, 0)
            if g == "coin":
                return ["-", ["coin"], keep_base]
            return ["-", ["stock", g], ["+", keep_base, ["*", self.RESERVE_DAYS, ["house_need", g]]]]

        gh_pols = []
        for g in ("timber", "bread", "cloth", "bricks", "furniture", "wine", "coin"):
            sp = project_spare(g)
            pneed = ["project_needs", "great house", g]
            cap = ["if", ["<", ["project_contributors", "great house"], 2], ["max", 1, ["//", pneed, 2]], pneed]
            gh_pols.append({
                "name": f"deliver_mon_great_house_{g}",
                "when": ["and", [">=", ["castle_level"], 3], ["monument", "tavern"],
                         ["not", ["monument", "great house"]], [">", pneed, 0], [">", sp, 0]],
                "do": [["deliver", "great house", g, ["min", sp, cap]]],
            })
        if seats and self.seat == seats[0]:
            gh_pols.append({
                "name": "open_unfinished_watchtower",
                "when": ["and", ["monument", "great house"], ["==", ["project_contributors", "watchtower"], 0],
                         [">=", ["stock", "bread"], 6], [">=", ["coin"], 10]],
                "do": [["deliver", "watchtower", "bread", 2], ["deliver", "watchtower", "coin", 2]],
            })
            gh_pols.append({
                "name": "open_unfinished_church",
                "when": ["and", ["monument", "great house"], ["==", ["project_contributors", "church"], 0],
                         [">=", ["stock", "bread"], 6]],
                "do": [["deliver", "church", "bread", 2]],
            })
        pols[idx:idx] = gh_pols
        out["policies"]["set"] = pols
        return out


def test_full_game_builds_and_feeds_great_house_and_refunds_unfinished_l3_projects(tmp_path):
    path = tmp_path / "great_house_refund.sqlite"
    out = tmp_path / "great_house_export"
    final = RN.play(path, SEATS, 1, {s: _GreatHouseRefundBot(s) for s in SEATS}, days=100, switches=CASTLE_SW)
    assert final["day"] == 100
    assert E.has_monument(final, "great house")
    assert not E.has_monument(final, "church")
    assert not E.has_monument(final, "watchtower")

    report = audit(path)
    assert report["days"] == 100 and report["score"] > 0
    exp = O.export(path, out)
    assert exp["days"] == 100

    gh_wine_eaten = 0
    refunded_kinds = set()
    refund_flows = []
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)
            if (ev["type"] == "resource_flow" and ev["data"].get("cause") == "consumption"
                    and ev["data"].get("building") == "great house" and ev["data"].get("item") == "wine"):
                gh_wine_eaten -= ev["data"]["qty"]
            elif ev["type"] == "monument_refunded" and ev["day"] == 100:
                refunded_kinds.add(ev["data"]["kind"])
            elif ev["type"] == "resource_flow" and ev["day"] == 100 and ev["data"].get("cause") == "escrow_out":
                refund_flows.append((ev["seat"], ev["data"].get("order"), ev["data"]["item"], ev["data"]["qty"]))

    assert gh_wine_eaten > 0
    summary = json.loads((out / "observer" / "aggregates" / "daily_summary.json").read_text(encoding="utf-8"))
    # No church was built, so level-4 active house slots come strictly from the fed great house
    assert any(d["houses_by_active_level"].get("4", 0) >= 2 for d in summary["days"])

    snap99 = json.loads((out / "observer" / "snapshots" / "day-099.json").read_text(encoding="utf-8"))
    snap100 = json.loads((out / "observer" / "snapshots" / "day-100.json").read_text(encoding="utf-8"))
    assert {"watchtower", "church"} <= set(snap99["monuments"]["projects"])
    assert snap100["monuments"]["projects"] == {}
    assert {"watchtower", "church"} <= refunded_kinds
    assert (A1, "watchtower", "bread", 2) in refund_flows
    assert (A1, "watchtower", "coin", 2) in refund_flows
    assert (A1, "church", "bread", 2) in refund_flows


def test_town_hall_guild_hall_and_market_combined_in_one_loop():
    state = reach_castle_l3(days=25)
    state, _ = build_monument(state, "market", (A1, A2))
    state, _ = build_monument(state, "town hall", (A1, A2))
    assert E.has_monument(state, "market") and E.has_monument(state, "town hall")

    # Build a guild hall for A1 and staff it with 2 workers so it grants +2 policy actions
    give_goods(state, A1, {"timber": 200, "bricks": 200, "coin": 50})
    state, _ = E.play_day(state, {A1: {"actions": [["build", "guild hall"]]}})
    gh_id = next(b["id"] for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == R.GUILD_HALL)
    state["seat"][A1]["priority"] = [gh_id] + [b for b in state["seat"][A1]["priority"] if b != gh_id]

    loop_pol = {
        "name": "combined_loop",
        "when": True,
        "do": [
            ["while", [">", ["actions_left"], 0], [
                ["give", A5, "timber", ["actions_left"]],
                ["build", "house"],
            ]],
            ["if", ["==", ["actions_left"], 0], [
                ["for", "i", ["range", 3], [["give", A3, "timber", 1]]],
                ["take", A2, "timber", 2],
                ["fill", "timber", 5],
            ]],
            ["for", "j", ["range", 3], [["build", "house"]]],
        ],
    }
    # Day N: staff guild hall (2 workers), install loop policy, send A4's request and A2's timber listing
    state["seat"][A2]["stock"]["timber"] = 20
    state, _ = E.play_day(state, {
        A1: machine([], [loop_pol]),
        A2: {"settings": {"list": [["timber", 20, 0]]}},
        A4: {"messages": [{"to": A1, "text": "need timber", "tag": {"kind": "request", "good": "timber", "number": 2}}]},
    })
    assert state["buildings"][gh_id]["staffed"] == 2
    assert any(r["day"] == state["day"] and "machine patch accepted" in r["text"] for r in state["log"][A1])

    # Day N+1: 4 shared (3 + 1 town hall) + 2 policy-only + 2 guild hall = 8 total.
    # A1 uses 1 paid manual build + 2 free manual market transfers -> 7 policy actions left!
    a2_before = state["seat"][A2]["stock"]["timber"]
    a3_before = state["seat"][A3]["stock"]["timber"]
    a4_before = state["seat"][A4]["stock"]["timber"]
    a5_before = state["seat"][A5]["stock"]["timber"]
    houses_before = sum(1 for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "house")

    op = E.open_day(state)
    assert A.shared_actions(op) == 4
    assert M.hall_actions_of(op, A1) == 2
    state, ev = E.resolve_day(op, {
        A1: {"actions": [
            ["build", "house"],
            ["give", A3, "timber", 1],
            ["take", A2, "timber", 1],
        ]},
    })

    pf = [e["data"] for e in ev if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "combined_loop"][0]
    assert pf["outcome"] == "partial"
    assert pf["reason"] == "no actions left"
    assert pf["allowance_left"] == 0
    assert pf["steps_ok"] == 19
    assert pf["steps_total"] == 20
    assert len(pf["loops"]) == 3
    assert pf["loops"][0]["kind"] == "while" and pf["loops"][0]["passes"] == 7 and pf["loops"][0]["ended"] == "condition"
    assert pf["loops"][1]["kind"] == "for" and pf["loops"][1]["passes"] == 3 and pf["loops"][1]["ended"] == "condition"
    assert pf["loops"][2]["kind"] == "for" and pf["loops"][2]["passes"] == 1 and pf["loops"][2]["ended"] == "actions"

    # Live actions_left decremented 7..1 -> sum = 28 timber given to A5
    assert state["seat"][A5]["stock"]["timber"] == a5_before + 28
    # Free transfers ran after paid slots reached 0
    assert state["seat"][A3]["stock"]["timber"] == a3_before + 4   # 1 manual + 3 post-zero policy gives
    assert state["seat"][A2]["stock"]["timber"] == a2_before - 3   # 1 manual + 2 post-zero policy take
    assert state["seat"][A4]["stock"]["timber"] == a4_before + 2   # post-zero policy fill
    houses_after = sum(1 for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "house")
    assert houses_after == houses_before + 8                       # 1 manual + 7 policy builds

    # Exactly one refusal recorded on the next paid action
    next_wake = W.render(E.open_day(state), A1).prompt
    assert "combined_loop (p1): refused once" in next_wake
    assert "no actions left" in next_wake
    assert "had 7 left for policies" in next_wake


def test_manual_market_fill_and_base_actions_and_notice_wording():
    # Manual `fill` is refused as unknown and still charges a slot even when the market stands
    state = reach_castle_l3(days=15)
    state, _ = build_monument(state, "market", (A1, A2))
    state, ev = E.play_day(state, {A1: {"actions": [["fill", "bread", 1]]}})
    ref = [e["data"] for e in ev if e["type"] == "action_refused" and e["seat"] == A1]
    assert len(ref) == 1 and "unknown action 'fill'" in ref[0]["reason"] and ref[0]["charged"] is True

    man = W.manual(CASTLE_SW)
    assert "give and take are free\n  (0 economic actions, even when refused) by hand or by policy, and fill is a free policy action" in man
    assert "give, take and fill\n  cost 0 economic actions (even when refused), by hand and by policy" not in man
    assert "base actions" in man
    assert "base shared actions" in man
    assert "base notice of 5 days" in man
    assert "a newly completed tower can advance notice only\n  from the next day" in man
    assert "a newly completed tower advancing notice only from the next day" in man


class _BigProgramBot(B.Bot):
    """Installs a sizable machine on day 1 so 'Your machine' materially exceeds the world-only wake size."""

    def decide(self, state):
        if state["day"] == 1 and self.seat == A1:
            sigs = [{"name": f"sig_{i}", "kind": "computed", "expr": [">", ["stock", "bread"], i]} for i in range(20)]
            pols = [{"name": f"pol_{i}", "when": ["sig", f"sig_{i % 20}"], "do": [["post", f"status {i}"]]}
                    for i in range(30)]
            return machine(sigs, pols)
        return {}


def test_wake_opened_records_world_bytes_and_world_tokens_for_caps(tmp_path):
    # --- Part A: machines on (castle preset) ---
    path = tmp_path / "wake_sizes_castle.sqlite"
    out = tmp_path / "wake_sizes_export"
    RN.play(path, SEATS, 1, {s: _BigProgramBot(s) for s in SEATS}, days=3, switches=CASTLE_SW)
    report = audit(path, keep_states=True)
    assert report["days"] == 3
    exp = O.export(path, out)
    assert exp["days"] == 3

    day2_events = [
        json.loads(line)
        for line in (out / "observer" / "events" / "day-002.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    w_ev = next(e["data"] for e in day2_events if e["type"] == "wake_opened" and e["seat"] == A1)
    for k in ("prompt_bytes", "byte_cap", "tokens", "tokens_exact", "token_cap", "omitted", "try_no",
              "world_bytes", "world_tokens"):
        assert k in w_ev

    hist = [e for e in report["events"][0] if e["type"] in ("resource_flow", "message_queued")]
    wake2 = W.render(E.open_day(report["states"][1]), A1, hist)
    assert w_ev["prompt_bytes"] == len(wake2.prompt.encode("utf-8"))
    assert w_ev["tokens"] == W.count_tokens(wake2.prompt)[0]
    assert w_ev["world_bytes"] == wake2.world_bytes
    assert w_ev["world_tokens"] == wake2.world_tokens
    assert 0 < w_ev["world_bytes"] < w_ev["prompt_bytes"]
    assert 0 < w_ev["world_tokens"] < w_ev["tokens"]
    assert w_ev["world_bytes"] <= w_ev["byte_cap"]
    assert w_ev["world_tokens"] <= w_ev["token_cap"]

    # Tampering with world_bytes in the journal is caught by audit
    with closing(sqlite3.connect(path)) as db, db:
        seq, rec = db.execute("SELECT seq, record FROM events WHERE record LIKE '%\"wake_opened\"%' LIMIT 1").fetchone()
        obj = json.loads(rec)
        obj["outcome"]["data"]["data"]["world_bytes"] += 1
        db.execute("UPDATE events SET record = ? WHERE seq = ?", (json.dumps(obj), seq))
    with pytest.raises(AuditError):
        audit(path)

    # --- Part B: non-machines preset (stage1) ---
    path_s1 = tmp_path / "wake_sizes_s1.sqlite"
    out_s1 = tmp_path / "wake_sizes_s1_export"
    RN.play(path_s1, SEATS[:3], 1, {s: B.Idle(s) for s in SEATS[:3]}, days=2, switches=PRESETS["stage1"])
    audit(path_s1)
    O.export(path_s1, out_s1)
    day1_s1 = [
        json.loads(line)
        for line in (out_s1 / "observer" / "events" / "day-001.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    w_s1 = [e["data"] for e in day1_s1 if e["type"] == "wake_opened"]
    assert len(w_s1) == 3
    for d in w_s1:
        assert d["world_bytes"] == d["prompt_bytes"] <= d["byte_cap"]
        assert d["world_tokens"] == d["tokens"] <= d["token_cap"]
