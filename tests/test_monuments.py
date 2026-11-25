"""Tests for E11 part 4: castle level 3 monuments (town hall, church, temple, watchtower, great house)."""

import copy
import json
import pytest

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import traders as T
from eridu import wake as W
from eridu.audit import audit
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
