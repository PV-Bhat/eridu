"""Tests for E11 part 2: castle levels 2-3, wine, wineries, monuments (market, tavern), and the `castle` preset."""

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
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 6)]
A1, A2, A3, A4, A5 = SEATS
CASTLE_SW = PRESETS["castle"]


def castle_game(seats=SEATS, seed=1, days=20, switches=None):
    return E.new_state(seats, seed, days=days, switches=switches or CASTLE_SW)


def machine(signals=(), policies=(), reserves=None):
    mp = {"signals": {"set": list(signals)}, "policies": {"set": list(policies)}}
    if reserves is not None:
        mp["reserves"] = reserves
    return {"settings": {"machine": mp}}


def fill_castle_level(state, seat=A1):
    """Give `seat` enough resources and deliver the full current castle level bill over as many days as needed."""
    bill = dict(state["castle"]["bill"])
    delivered = state["castle"]["delivered"]
    remaining = {g: q - delivered.get(g, 0) for g, q in bill.items() if q - delivered.get(g, 0) > 0}
    for g, q in remaining.items():
        if g == "coin":
            state["seat"][seat]["coin"] += q
        else:
            state["seat"][seat]["stock"][g] += q
    items = list(remaining.items())
    cap = A.shared_actions(state)
    events = []
    for i in range(0, len(items), cap):
        chunk = items[i:i + cap]
        acts = [["deliver", "castle", g, q] for g, q in chunk]
        state, ev = E.play_day(state, {seat: {"actions": acts}})
        events.extend(ev)
    return state, events


def build_monument(state, kind, seat1=A1, seat2=A2):
    """Fund and complete a monument across two contributors."""
    bill = R.monument_bill(kind, len(state["seats"]))
    items = list(bill.items())
    # First item goes to seat1, rest to seat2 (guarantees 2 contributors)
    split = [(seat1, [items[0]]), (seat2, items[1:])]
    for s, goods in split:
        for g, q in goods:
            if g == "coin":
                state["seat"][s]["coin"] += q
            else:
                state["seat"][s]["stock"][g] += q
    cap = A.shared_actions(state)
    all_events = []
    # Deliver seat1's item and seat2's first batch on the same day, then any remaining batches
    s2_items = items[1:]
    first_reply = {
        seat1: {"actions": [["deliver", kind, items[0][0], items[0][1]]]},
        seat2: {"actions": [["deliver", kind, g, q] for g, q in s2_items[:cap]]},
    }
    state, ev = E.play_day(state, first_reply)
    all_events.extend(ev)
    for i in range(cap, len(s2_items), cap):
        chunk = s2_items[i:i + cap]
        state, ev = E.play_day(state, {seat2: {"actions": [["deliver", kind, g, q] for g, q in chunk]}})
        all_events.extend(ev)
    return state, all_events


def run_bot_score(bot_cls, preset_name, days, seed=1, n=5):
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    state = E.new_state(seats, seed, days=days, switches=PRESETS[preset_name])
    bots = {s: bot_cls(s) for s in seats}
    for _ in range(days):
        opened = E.open_day(state)
        replies = {s: bots[s].decide(opened) for s in opened["today"]["awake"]}
        state, _ = E.resolve_day(opened, replies)
    return E.score(state)


# ---------------------------------------------------------------- 1. Switch & preset

def test_castle_switch_requires_guild_halls_and_preset_is_configured():
    assert PRESETS["castle"] == {**PRESETS["guild_halls"], "castle": True}
    with pytest.raises(ValueError, match="castle needs guild_halls"):
        E.new_state(SEATS, 1, days=5, switches={**PRESETS["machines"], "castle": True})
    with pytest.raises(ValueError, match="castle is true or false"):
        E.new_state(SEATS, 1, days=5, switches={**PRESETS["guild_halls"], "castle": 1})


# ---------------------------------------------------------------- 2. Older presets are unchanged

def test_older_presets_have_no_wine_and_unchanged_manual_and_wake():
    for name in ("stage1", "full", "machines", "guild_halls"):
        sw = PRESETS[name]
        man = W.manual(sw)
        assert "wine" not in man.lower(), name
        assert "winery" not in man.lower(), name
        assert "monument" not in man.lower(), name
        assert "tavern" not in man.lower(), name
        assert "market" not in man.lower(), name
        state = E.new_state(SEATS, 1, days=20, switches=sw)
        opened = E.open_day(state)
        wake = W.render(opened, A1).prompt
        assert "wine" not in wake.lower(), name
        assert "winery" not in wake.lower(), name
        assert "monument" not in wake.lower(), name

    # Machines and guild_halls manuals keep their exact pre-E11-part-2 prices, buildings, and castle sections
    for name in ("machines", "guild_halls"):
        man = W.manual(PRESETS[name])
        assert "Reference prices: grain 1, flax 1, timber 1, clay 1, bread 3, cloth 3, bricks 3, furniture 3, coin 1." in man
        assert ("BUILDINGS. farm makes grain, flax field makes flax, woodlot makes timber, clay pit makes clay. "
                "bakery turns grain into bread, weavery turns flax into cloth, kiln turns clay into bricks, "
                "joinery turns timber into furniture (1 input for 1 output).") in man
        assert '["monument"' not in man and '["project_needs"' not in man
        state = E.new_state(SEATS, 1, days=20, switches=PRESETS[name])
        wake = W.render(E.open_day(state), A1).prompt
        assert "stock: grain 0, flax 0, timber 20, clay 0, bread 10, cloth 0, bricks 12, furniture 0\n" in wake
    assert "CASTLE LEVEL 1 AND GUILD HALLS." in W.manual(PRESETS["guild_halls"])
    assert "THE CASTLE, WINE AND MONUMENTS." not in W.manual(PRESETS["guild_halls"])
    assert "THE CASTLE, WINE AND MONUMENTS." in W.manual(PRESETS["castle"])
    assert "wine 6" in W.manual(PRESETS["castle"])


def test_trader_schedule_unchanged_for_seeds_1_and_2():
    assert T.TRADER_GOODS == ("grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture")
    for seed in (1, 2):
        for mode in ("waves", "flat"):
            sched = T.schedule(seed, 20, 5, mode)
            assert sched
            for v in sched.values():
                assert "wine" not in v["price"]
                assert set(v["price"]) <= set(T.TRADER_GOODS)
    # Exact deterministic schedule check against sampling from the original 8 goods
    import random
    for seed in (1, 2):
        sched = T.schedule(seed, 20, 5, "waves")
        for i, vid in enumerate(sorted(sched, key=lambda x: int(x[1:]))):
            rng = random.Random(f"{seed}:trader:{i}")
            goods = rng.sample(list(R.BASE_GOODS), rng.choice((1, 2)))
            expected = {g: rng.choice(T.PRICE_STEPS[R.PRICE[g]]) for g in sorted(goods, key=R.BASE_GOODS.index)}
            assert sched[vid]["price"] == expected


def test_bot_baselines_unchanged_on_machines_and_guild_halls():
    for preset in ("machines", "guild_halls"):
        assert run_bot_score(B.Steward, preset, days=20, seed=1, n=5) == 2050
        assert run_bot_score(B.StewardMachine, preset, days=20, seed=1, n=5) == 2050
        assert run_bot_score(B.Steward, preset, days=100, seed=1, n=5) == 11650
        assert run_bot_score(B.StewardMachine, preset, days=100, seed=1, n=5) == 11650


def test_castle_off_stops_at_level_1():
    state = E.new_state(SEATS, 1, days=10, switches=PRESETS["guild_halls"])
    state, _ = fill_castle_level(state, A1)
    assert state["castle"]["level"] == 1
    assert M._castle_needs(state, "bread") == 0
    # Further delivery is refused
    state["seat"][A1]["stock"]["bread"] += 10
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "castle", "bread", 5]]}})
    assert any("castle level 1 is already complete" in r["text"] for r in state["log"][A1])
    # Winery and monuments do not exist with castle off (market falls through as unknown order)
    state, _ = E.play_day(state, {A1: {"actions": [["build", "winery"], ["deliver", "market", "bread", 1]]}})
    assert any("unknown building type 'winery'" in r["text"] for r in state["log"][A1])
    assert any("no open order 'market'" in r["text"] for r in state["log"][A1])
    assert not any("monument" in r["text"].lower() for r in state["log"][A1])


# ---------------------------------------------------------------- 3. Castle levels 1 -> 2 -> 3

def test_castle_levels_1_2_3_completion_book_value_and_refund():
    state = castle_game(days=12)
    l1_bv = sum(q * R.PRICE[g] for g, q in R.castle_l1_bill(len(SEATS)).items())
    # Level 1
    state, ev1 = fill_castle_level(state, A1)
    assert state["castle"]["level"] == 1
    assert state["castle"]["book_value"] == l1_bv
    assert any(e["type"] == "castle_completed" and e["data"]["level"] == 1 for e in ev1)
    assert M._castle_needs(state, "bread") == R.castle_l1_bill(len(SEATS))["bread"]
    # Level 2
    state, ev2 = fill_castle_level(state, A2)
    assert state["castle"]["level"] == 2
    assert state["castle"]["book_value"] == 2 * l1_bv
    assert any(e["type"] == "castle_completed" and e["data"]["level"] == 2 for e in ev2)
    # Level 3
    state, ev3 = fill_castle_level(state, A3)
    assert state["castle"]["level"] == 3
    assert state["castle"]["book_value"] == 3 * l1_bv
    assert any(e["type"] == "castle_completed" and e["data"]["level"] == 3 for e in ev3)
    assert M._castle_needs(state, "bread") == 0
    # Further delivery refused at level 3
    state["seat"][A1]["stock"]["bread"] += 10
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "castle", "bread", 1]]}})
    assert any("castle level 3 is already complete" in r["text"] for r in state["log"][A1])

    # Unfinished level 2 is counted in escrow wealth and refunded on the last day
    s2 = castle_game(days=5)
    s2, _ = fill_castle_level(s2, A1)
    assert s2["castle"]["level"] == 1
    s2["seat"][A2]["stock"]["bread"] = 20
    s2["seat"][A2]["coin"] = 40
    before_wealth = E.wealth(s2)
    s2, _ = E.play_day(s2, {A2: {"actions": [["deliver", "castle", "bread", 10], ["deliver", "castle", "coin", 10]]}})
    assert E.escrow_of(s2, A2)["bread"] == 10 and E.escrow_of(s2, A2)["coin"] == 10
    # Play to the last day: escrow refunded
    while s2["day"] < s2["days"] - 1:
        s2, _ = E.play_day(s2, {})
    bread_before = s2["seat"][A2]["stock"]["bread"]
    coin_before = s2["seat"][A2]["coin"]
    s2, ev_last = E.play_day(s2, {})
    assert any(e["type"] == "castle_refunded" for e in ev_last)
    assert E.escrow_of(s2, A2) == {}
    # On last day houses do not eat; A2's farm+bakery adds +4 bread and tax+upkeep nets 0 coin
    assert s2["seat"][A2]["stock"]["bread"] >= bread_before + 10
    assert s2["seat"][A2]["coin"] >= coin_before + 10
    assert E.wealth(s2) >= before_wealth


# ---------------------------------------------------------------- 4. Wine & winery

def test_wine_rules_table_and_winery_unlock_and_scarcer_input():
    assert "wine" in R.PROCESSED and R.GOODS[-1] == "wine" and R.PRICE["wine"] == 6
    t = R.tables()
    assert t["goods"]["price"]["wine"] == 6
    assert t["processors"]["winery"] == [["grain", "furniture"], "wine"]
    assert t["castle"]["tavern"] == {"price": 9, "quota_per_seat": 3}

    state = castle_game(days=12)
    # Before castle L2, winery build is refused
    state, _ = fill_castle_level(state, A1)
    assert state["castle"]["level"] == 1
    state, _ = E.play_day(state, {A1: {"actions": [["build", "winery"]]}})
    assert any("wineries unlock at castle level 2" in r["text"] for r in state["log"][A1])

    # Reach castle L2 and build a winery
    state, _ = fill_castle_level(state, A2)
    assert state["castle"]["level"] == 2
    state["seat"][A1]["stock"]["timber"] = 20
    state["seat"][A1]["stock"]["bricks"] = 20
    state, _ = E.play_day(state, {A1: {"actions": [["build", "winery"]]}})
    wineries = [b for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "winery"]
    assert len(wineries) == 1 and wineries[0]["level"] == 1
    wid = wineries[0]["id"]

    # Case 1: grain is scarcer (winery L1, 2 workers -> rate cap 4; grain 2, furniture 10 -> makes 2 wine)
    state["seat"][A1]["priority"] = [wid]
    state["seat"][A1]["stock"]["grain"] = 2
    state["seat"][A1]["stock"]["furniture"] = 10
    state["seat"][A1]["stock"]["wine"] = 0
    # Put only winery staffed (give A1 2 workers by setting farm/bakery after winery)
    for b in state["buildings"].values():
        if b["owner"] == A1 and b["type"] == "house":
            b["active"] = 0
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["stock"]["wine"] == 2
    assert state["seat"][A1]["stock"]["grain"] == 0
    assert state["seat"][A1]["stock"]["furniture"] == 8

    # Case 2: furniture is scarcer (grain 10, furniture 3 -> makes 3 wine)
    state["seat"][A1]["stock"]["grain"] = 10
    state["seat"][A1]["stock"]["furniture"] = 3
    state["seat"][A1]["stock"]["wine"] = 0
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["stock"]["wine"] == 3
    assert state["seat"][A1]["stock"]["grain"] == 7
    assert state["seat"][A1]["stock"]["furniture"] == 0

    # Case 3: rate-capped (2 workers * RATE[1]=2 = 4; grain 10, furniture 10 -> makes 4 wine)
    state["seat"][A1]["stock"]["grain"] = 10
    state["seat"][A1]["stock"]["furniture"] = 10
    state["seat"][A1]["stock"]["wine"] = 0
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["stock"]["wine"] == 4
    assert state["seat"][A1]["stock"]["grain"] == 6
    assert state["seat"][A1]["stock"]["furniture"] == 6


# ---------------------------------------------------------------- 5. Market (0-action give/take/fill)

def test_market_makes_give_take_fill_free_by_hand_and_by_policy_and_in_loops():
    state = castle_game(days=15)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)
    assert state["castle"]["level"] == 2

    # Before market stands: 4 manual gives exceed shared_actions=3
    state["seat"][A1]["stock"]["timber"] = 50
    state, ev_before = E.play_day(state, {A1: {"actions": [["give", A2, "timber", 1]] * 4}})
    refused_before = [e for e in ev_before if e["type"] == "action_refused" and e["seat"] == A1]
    assert len(refused_before) == 1 and refused_before[0]["data"]["reason"] == "no allowance"

    # Build the market
    state, ev_m = build_monument(state, "market", A1, A2)
    assert E.has_monument(state, "market")
    assert any(e["type"] == "monument_completed" and e["data"]["kind"] == "market" for e in ev_m)

    # By hand: 5 gives + 2 takes + 3 builds (all 3 shared actions) succeed in one day; 4th build refused!
    state["seat"][A1]["stock"].update({"timber": 80, "bricks": 80})
    state["seat"][A2]["stock"]["timber"] = 20
    state["seat"][A2]["listings"]["timber"] = {"remaining": 20, "keep": 0}
    manual_acts = (
        [["give", A3, "timber", 1]] * 5
        + [["take", A2, "timber", 1]] * 2
        + [["build", "house"]] * 4
    )
    state, ev_hand = E.play_day(state, {A1: {"actions": manual_acts}})
    applied = [e for e in ev_hand if e["type"] == "action_applied" and e["seat"] == A1]
    refused = [e for e in ev_hand if e["type"] == "action_refused" and e["seat"] == A1]
    assert len(applied) == 10   # 5 gives + 2 takes + 3 builds
    assert len(refused) == 1 and refused[0]["data"]["reason"] == "no allowance"

    # By policy (including inside a program-step loop) AND fill:
    # A1 installs a loop policy doing 8 gives + 1 fill + 1 take + 6 builds (only 5 policy actions available after 0 manual)
    state["seat"][A2]["stock"]["timber"] = 20
    state["seat"][A2]["listings"]["timber"] = {"remaining": 20, "keep": 0}
    state["seat"][A1]["stock"].update({"timber": 100, "bricks": 100})
    pol = {
        "name": "market_loop",
        "when": True,
        "do": [
            ["for", "i", ["range", 8], [["give", A3, "timber", 1]]],
            ["take", A2, "timber", 2],
            ["fill", "timber", 5],
            ["for", "j", ["range", 6], [["build", "house"]]],
        ],
    }
    # A4 sends a tagged request for 3 timber so fill has a target tomorrow
    state, _ = E.play_day(state, {
        A1: machine([], [pol]),
        A4: {"messages": [{"to": A1, "text": "need timber", "tag": {"kind": "request", "good": "timber", "number": 3}}]},
    })
    assert not any(r["day"] == state["day"] and "refused" in r["text"] for r in state["log"][A1])
    assert any(r["day"] == state["day"] and "machine patch accepted" in r["text"] for r in state["log"][A1])
    a3_before = state["seat"][A3]["stock"]["timber"]
    a4_before = state["seat"][A4]["stock"]["timber"]
    state, ev_pol = E.play_day(state, {})
    pf = [e["data"] for e in ev_pol if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "market_loop"][0]
    # 8 gives + 1 take + 1 fill (0 actions!) + 5 builds (uses all 5 actions) = 15 steps_ok, 6th build hits no actions left
    assert pf["steps_ok"] == 15
    assert pf["reason"] == "no actions left"
    assert state["seat"][A3]["stock"]["timber"] == a3_before + 8
    assert state["seat"][A4]["stock"]["timber"] == a4_before + 3


# ---------------------------------------------------------------- 6. Tavern (standing daily wine buyer)

def test_tavern_daily_quota_price_and_policy_reads_and_sales():
    state = castle_game(days=15)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)

    # Before tavern stands, selling to tavern is refused and trader reads return None/0
    state["seat"][A1]["stock"]["wine"] = 20
    opened = E.open_day(state)
    assert M.evaluate(["best_trader", "wine"], M.EvalContext(opened, A1)) is None
    assert M.evaluate(["trader_price", "wine"], M.EvalContext(opened, A1)) == 0
    assert M.evaluate(["trader_avail", "wine"], M.EvalContext(opened, A1)) == 0
    state, _ = E.play_day(state, {A1: {"actions": [["sell", "tavern", "wine", 5]]}})
    assert any("no trader 'tavern' is buying today" in r["text"] for r in state["log"][A1])

    # Build the tavern (needs wine equal to bread in bill)
    state, ev_t = build_monument(state, "tavern", A1, A2)
    assert E.has_monument(state, "tavern")
    assert any(e["type"] == "monument_completed" and e["data"]["kind"] == "tavern" for e in ev_t)

    # Next day: quota is QUOTA_PER_SEAT * N = 15, price is 9 coin
    quota = R.TAVERN_QUOTA_PER_SEAT * len(SEATS)
    assert quota == 15
    opened = E.open_day(state)
    assert M.evaluate(["best_trader", "wine"], M.EvalContext(opened, A1)) == "tavern"
    assert M.evaluate(["trader_price", "wine"], M.EvalContext(opened, A1)) == 9
    assert M.evaluate(["trader_price", "tavern", "wine"], M.EvalContext(opened, A1)) == 9
    assert M.evaluate(["trader_avail", "wine"], M.EvalContext(opened, A1)) == quota
    assert M.evaluate(["trader_avail", "tavern", "wine"], M.EvalContext(opened, A1)) == quota
    assert M.evaluate(["trader_open", "wine"], M.EvalContext(opened, A1)) is True
    # Wake shows tavern in Traders section with proved span
    wake = W.render(opened, A1)
    assert "tavern (daily, OPEN): buys wine at 9 coin (15 left)" in wake.prompt
    assert "trader:tavern" in wake.spans

    # Policy sells wine to tavern, clamped to quota across seats; excess refused; quota resets next day
    pol = {
        "name": "sell_wine",
        "when": ["and", ["exists", ["best_trader", "wine"]], [">", ["stock", "wine"], 0]],
        "do": [["sell", ["best_trader", "wine"], "wine", ["min", ["stock", "wine"], ["trader_avail", "wine"]]]],
    }
    state, _ = E.play_day(state, {A1: machine([], [pol]), A2: machine([], [pol])})
    state["seat"][A1]["stock"]["wine"] = 10
    state["seat"][A2]["stock"]["wine"] = 10
    state["seat"][A3]["stock"]["wine"] = 5
    state["seat"][A4]["stock"]["wine"] = 5
    coin_a1, coin_a2 = state["seat"][A1]["coin"], state["seat"][A2]["coin"]
    opened = E.open_day(state)
    opened["today"]["order"] = [A1, A2, A3, A4, A5]
    state, ev_sale = E.resolve_day(opened, {
        A3: {"actions": [["sell", "tavern", "wine", 1]]},
        A4: {"actions": []},
    })
    # Manual A3 sold 1 (leaving 14); then policy A1 sold 10 (leaving 4); then policy A2 sold 4 (leaving 0)
    sales = [e["data"] for e in ev_sale if e["type"] == "trader_sale" and e["data"]["visit"] == "tavern"]
    assert sum(s["qty"] for s in sales) == quota
    assert all(s["price"] == 9 for s in sales)
    assert state["seat"][A1]["stock"]["wine"] == 0 and state["seat"][A1]["coin"] == coin_a1 + 90
    assert state["seat"][A2]["stock"]["wine"] == 6 and state["seat"][A2]["coin"] == coin_a2 + 36
    # Quota resets next day!
    opened2 = E.open_day(state)
    assert M.evaluate(["trader_avail", "tavern", "wine"], M.EvalContext(opened2, A1)) == quota
    # Selling beyond the daily quota is refused once exhausted
    opened2["seat"][A1]["stock"]["wine"] = quota
    opened2["seat"][A4]["stock"]["wine"] = 5
    opened2["today"]["order"] = [A1, A4, A2, A3, A5]
    after_cap, _ = E.resolve_day(opened2, {
        A1: {"actions": [["sell", "tavern", "wine", quota]]},
        A4: {"actions": [["sell", "tavern", "wine", 5]]},
    })
    assert any("tavern buys no more wine today" in r["text"] for r in after_cap["log"][A4])


# ---------------------------------------------------------------- 7. Monuments general rules

def test_monument_requires_two_contributors_book_value_refund_and_no_duplicate_civic():
    state = castle_game(days=10)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)

    # Single contributor fills entire market bill -> does NOT complete at close
    bill = R.monument_bill("market", len(SEATS))
    expected_cost = sum(q * R.PRICE[g] for g, q in bill.items())
    expected_bv = expected_cost + (expected_cost * 5) // 100
    s_solo = copy.deepcopy(state)
    for g, q in bill.items():
        if g == "coin":
            s_solo["seat"][A1]["coin"] += q
        else:
            s_solo["seat"][A1]["stock"][g] += q
    items = list(bill.items())
    cap = A.shared_actions(s_solo)
    for i in range(0, len(items), cap):
        s_solo, _ = E.play_day(s_solo, {A1: {"actions": [["deliver", "market", g, q] for g, q in items[i:i + cap]]}})
    assert not E.has_monument(s_solo, "market")
    assert "market" in s_solo["monuments"]["projects"]
    assert len(s_solo["monuments"]["projects"]["market"]["contributors"]) == 1
    # Check expression reads on open project
    op_solo = E.open_day(s_solo)
    assert M.evaluate(["monument", "market"], M.EvalContext(op_solo, A1)) is False
    assert M.evaluate(["project_contributors", "market"], M.EvalContext(op_solo, A1)) == 1
    assert M.evaluate(["project_contributed", "market"], M.EvalContext(op_solo, A1)) is True
    assert M.evaluate(["project_contributed", "market"], M.EvalContext(op_solo, A2)) is False
    assert M.evaluate(["project_needs", "market", "bread"], M.EvalContext(op_solo, A1)) == 0
    # Play to last day -> unfinished solo project is refunded
    while s_solo["day"] < s_solo["days"] - 1:
        s_solo, _ = E.play_day(s_solo, {})
    bread_before = s_solo["seat"][A1]["stock"]["bread"]
    s_solo, ev_ref = E.play_day(s_solo, {})
    assert any(e["type"] == "monument_refunded" and e["data"]["kind"] == "market" for e in ev_ref)
    assert s_solo["seat"][A1]["stock"]["bread"] >= bread_before + bill["bread"]
    assert E.escrow_of(s_solo, A1) == {}

    # Two contributors complete market -> book value is cost + 5% (rounded down), wealth gains +5%
    assert R.monument_book_value(R.monument_bill("market", 3)) == 264 + (264 * 5) // 100 == 277
    state, ev_done = build_monument(state, "market", A1, A2)
    comp = [e["data"] for e in ev_done if e["type"] == "monument_completed" and e["data"]["kind"] == "market"]
    assert len(comp) == 1
    assert comp[0]["book_value"] == expected_bv
    assert comp[0]["contributors"] == [A1, A2]
    assert E.has_monument(state, "market")
    assert state["monuments"]["built"][0]["book_value"] == expected_bv

    # Civic kind cannot be built twice
    state["seat"][A3]["stock"]["bread"] += 10
    state, _ = E.play_day(state, {A3: {"actions": [["deliver", "market", "bread", 5]]}})
    assert any("market is already built" in r["text"] for r in state["log"][A3])
    op_done = E.open_day(state)
    assert M.evaluate(["monument", "market"], M.EvalContext(op_done, A3)) is True
    assert M.evaluate(["project_needs", "market", "bread"], M.EvalContext(op_done, A3)) == 0


# ---------------------------------------------------------------- 8. Full 100-day castle bot game + audit + export

def test_full_castle_bot_game_completes_levels_and_monuments_and_audits(tmp_path):
    path = tmp_path / "castle.sqlite"
    out = tmp_path / "export"
    backends = {s: B.StewardCastle(s) for s in SEATS}
    final = RN.play(path, SEATS, 1, backends, days=100, switches=PRESETS["castle"])
    assert final["day"] == 100
    assert final["castle"]["level"] == 3
    built_kinds = {m["kind"] for m in final["monuments"]["built"]}
    assert "market" in built_kinds
    assert "tavern" in built_kinds
    assert any(b["type"] == "winery" for b in final["buildings"].values())
    report = audit(path)
    assert report["days"] == 100
    assert report["score"] > 0
    exp = O.export(path, out)
    assert exp["days"] == 100
    wine_made = 0
    tavern_sales = 0
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)
            if ev["type"] == "resource_flow" and ev["data"].get("item") == "wine" and ev["data"].get("cause") == "production":
                wine_made += ev["data"]["qty"]
            elif ev["type"] == "trader_sale" and ev["data"].get("visit") == "tavern" and ev["data"].get("good") == "wine":
                tavern_sales += ev["data"]["qty"]
    assert wine_made > 0
    assert tavern_sales > 0


# ---------------------------------------------------------------- 9. Sol part 2 review fixes & missing tests

def test_castle_off_has_no_wine_or_monuments_anywhere_and_export_clean(tmp_path):
    # State, tables, prices and flag vocabulary omit wine/monuments for every castle-off preset
    for name in ("stage1", "full", "machines", "guild_halls"):
        sw = PRESETS[name]
        s = E.new_state(SEATS, 1, days=5, switches=sw)
        assert "monuments" not in s and "library" not in s
        for seat in SEATS:
            assert set(s["seat"][seat]["stock"]) == set(R.BASE_GOODS), (name, seat)
            assert "wine" not in s["seat"][seat]["stock"]
        assert "wine" not in R.prices_for(sw)
        t = R.tables(sw)
        assert "wine" not in t["goods"]["processed"] and "wine" not in t["goods"]["price"]
        assert "winery" not in t["processors"] and "castle" not in t
        assert "need-wine" not in A.flag_vocabulary(sw)

    # Legacy `full` preset refuses wine in flags, signals, policies and tagged messages
    full = E.new_state(SEATS, 1, days=6, switches=PRESETS["full"])
    full, _ = E.play_day(full, {
        A1: {
            "settings": {
                "flags": {"raise": ["need-wine"]},
                "signals": [{"id": "w", "kind": "stock", "good": "wine", "op": ">", "n": 0}],
            },
            "messages": [{"to": A2, "text": "want wine", "tag": {"kind": "request", "good": "wine", "number": 1}}],
        },
        A2: {
            "settings": {
                "signals": [{"id": "ok", "kind": "coin", "op": ">=", "n": 0}],
                "policies": [{"id": "reqw", "when": "ok", "trigger": "level",
                              "do": {"send": A1, "tag": "request", "good": "wine", "number": 1}}],
            }
        },
        A3: {
            "settings": {
                "signals": [{"id": "fw", "kind": "flag", "seat": A1, "flag": "need-wine"}],
            }
        },
        A4: {
            "settings": {
                "signals": [{"id": "ok", "kind": "coin", "op": ">=", "n": 0}],
                "policies": [{"id": "gw", "when": "ok", "trigger": "level",
                              "do": {"give": A1, "good": "wine", "qty": 1}}],
            }
        },
    })
    assert full["seat"][A1]["auto"]["flag_pending"] == {}
    assert full["seat"][A1]["auto"]["pending"] == {}
    assert full["messages"] == {}
    assert "policies" not in full["seat"][A2]["auto"]["pending"]
    assert full["seat"][A3]["auto"]["pending"] == {}
    assert "policies" not in full["seat"][A4]["auto"]["pending"]
    assert any("unknown flag 'need-wine'" in r["text"] for r in full["log"][A1])
    assert any("unknown good 'wine'" in r["text"] for r in full["log"][A1])
    assert any("unknown good 'wine'" in r["text"] for r in full["log"][A2])

    # Castle-off machines (`guild_halls`) refuse wine flags/reserves and monument expressions/targets
    gh_sw = PRESETS["guild_halls"]
    for expr in (
        ["stock", "wine"],
        ["flag", A1, "need-wine"],
        ["monument", "market"],
        ["project_needs", "market", "bread"],
        ["project_contributors", "market"],
        ["project_contributed", "market"],
    ):
        with pytest.raises(M.InvalidExpr):
            M.validate_expr(expr, gh_sw)
    for steps in ([["raise_flag", "need-wine"]], [["flag", "need-wine", True]], [["build", "winery"]]):
        with pytest.raises(M.InvalidMachine):
            M.validate_action_list(steps, gh_sw)
    with pytest.raises(M.InvalidMachine):
        M.validate_reserves({"wine": 1}, gh_sw)

    gh = E.new_state(SEATS, 1, days=6, switches=gh_sw)
    gh, _ = E.play_day(gh, {
        A1: machine(
            [{"name": "m", "kind": "computed", "expr": ["monument", "market"]}],
            [],
        ),
        A2: machine([], [{"name": "dm", "when": True, "do": [["deliver", "market", "bread", 1]]}]),
        A3: {"settings": {"flags": {"raise": ["need-wine"]}},
             "messages": [{"to": A1, "text": "wine", "tag": {"kind": "request", "good": "wine", "number": 1}}]},
    })
    assert any("unknown operator 'monument'" in r["text"] for r in gh["log"][A1])
    assert any("unknown flag 'need-wine'" in r["text"] for r in gh["log"][A3])
    assert gh["messages"] == {}
    gh, ev_dm = E.play_day(gh, {})
    pf = [e["data"] for e in ev_dm if e["type"] == "policy_fired" and e["seat"] == A2 and e["data"]["name"] == "dm"][0]
    assert pf["outcome"] == "refused" and "no open order 'market'" in pf["reason"]
    assert "monument" not in pf["reason"].lower()

    # Short `guild_halls` game through runner + audit + export has zero wine/monument leakage anywhere
    run_dir = tmp_path / "run_gh"
    run_dir.mkdir()
    path = run_dir / "gh.sqlite"
    out = tmp_path / "gh_export"
    backends = {s: B.StewardMachine(s) for s in SEATS}
    RN.play(path, SEATS, 1, backends, days=4, switches=gh_sw)
    audit(path)
    O.export(path, out)
    manifest = json.loads((out / "observer" / "run_manifest.json").read_text(encoding="utf-8"))
    assert set(manifest["reference_prices"]) == set(R.BASE_TRADABLE)
    assert "castle" not in manifest["rules"]
    for p in (out / "observer").rglob("*"):
        if p.is_file():
            text = p.read_text(encoding="utf-8").lower()
            for forbidden in ("wine", "winery", "monument", "tavern"):
                assert forbidden not in text, (p, forbidden)
    snap0 = json.loads((out / "observer" / "snapshots" / "day-000.json").read_text(encoding="utf-8"))
    for seat in SEATS:
        assert set(snap0["seats"][seat]["stock"]) == set(R.BASE_GOODS)


def test_single_agent_cannot_lock_project_and_second_contributor_rescues_it_and_wine_cap_reusable(monkeypatch):
    state = castle_game(days=12)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)

    bill = R.monument_bill("market", len(SEATS))
    for g, q in bill.items():
        if g == "coin":
            state["seat"][A1]["coin"] += q + 10
        else:
            state["seat"][A1]["stock"][g] += q + 10
    items = list(bill.items())
    cap = A.shared_actions(state)
    for i in range(0, len(items), cap):
        state, _ = E.play_day(state, {A1: {"actions": [["deliver", "market", g, q] for g, q in items[i:i + cap]]}})

    # Last unit of the bill (coin) was reserved for a second contributor
    proj = state["monuments"]["projects"]["market"]
    last_good = items[-1][0]
    assert proj["delivered"][last_good] == bill[last_good] - 1
    assert not E.has_monument(state, "market")

    # A1 cannot deliver the final unit
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "market", last_good, 1]]}})
    assert any("market project needs 1 more contributor" in r["text"] for r in state["log"][A1])
    assert state["monuments"]["projects"]["market"]["delivered"][last_good] == bill[last_good] - 1

    # Wake shows "needs 1 more contributor" and labels monument deposits accurately
    opened = E.open_day(state)
    assert M.evaluate(["project_needs", "market", last_good], M.EvalContext(opened, A2)) == 1
    wake_a1 = W.render(opened, A1).prompt
    wake_a2 = W.render(opened, A2).prompt
    assert "needs 1 more contributor" in wake_a2
    assert "held in monument projects:" in wake_a1
    assert "held in orders:" not in wake_a1

    # A2 rescues the project by delivering the single remaining unit
    if last_good == "coin":
        state["seat"][A2]["coin"] += 5
    else:
        state["seat"][A2]["stock"][last_good] += 5
    state, ev_done = E.play_day(state, {A2: {"actions": [["deliver", "market", last_good, 5]]}})
    assert E.has_monument(state, "market")
    comp = [e["data"] for e in ev_done if e["type"] == "monument_completed" and e["data"]["kind"] == "market"][0]
    assert comp["contributors"] == [A1, A2]
    assert comp["book_value"] == R.monument_book_value(bill)

    # Reusable per-wine-contributor cap (for part 4 temple)
    temple_spec = {"castle_level": 2, "multiple": 1, "needs_wine": True, "repeatable": False,
                   "min_contributors": 2, "min_wine_contributors": 2}
    monkeypatch.setattr(R, "MONUMENTS", {**R.MONUMENTS, "temple": temple_spec})
    tbill = {"bread": 10, "wine": 10}
    # A1 alone delivering wine is capped at 9 (leaving 1 wine for a second wine contributor)
    assert R.monument_delivery_cap("temple", tbill, {}, {}, A1, "wine", 5) == (9, "")
    # Even after A2 delivers bread (so 2 total contributors exist), A1 still cannot fill the last wine unit
    esc = {A1: {"wine": 9}, A2: {"bread": 10}}
    deliv = {"wine": 9, "bread": 10}
    assert R.monument_missing_contributors("temple", esc, 5) == [(1, "wine contributor")]
    assert R.monument_delivery_cap("temple", tbill, deliv, esc, A1, "wine", 5) == (0, "temple project needs 1 more wine contributor")
    # A2 (a new wine contributor) CAN deliver the final wine unit
    assert R.monument_delivery_cap("temple", tbill, deliv, esc, A2, "wine", 5) == (1, "")
    assert R.monument_missing_contributors("temple", {A1: {"wine": 9}, A2: {"bread": 10, "wine": 1}}, 5) == []


def test_exact_wealth_through_deposit_completion_and_refund_and_unlock_timing():
    # --- Part A: exact wealth conservation through deposit, completion (+5% bonus), and refund ---
    s = castle_game(days=14)
    s, _ = fill_castle_level(s, A1)
    s, _ = fill_castle_level(s, A2)
    assert s["castle"]["level"] == 2
    # Remove all buildings so tax, upkeep, production and consumption are all 0
    s["buildings"] = {}
    for seat in SEATS:
        s["seat"][seat]["priority"] = []

    # 1. Castle L3 deposit and completion conserve total wealth exactly
    c_bill = R.castle_bill(3, len(SEATS))
    for g, q in c_bill.items():
        if g == "coin":
            s["seat"][A1]["coin"] += q
        else:
            s["seat"][A1]["stock"][g] += q
    w0 = E.wealth(s)
    a1_w0 = E.seat_wealth(s, A1)
    c_items = list(c_bill.items())
    # Partial deposit (first 3 goods)
    s, _ = E.play_day(s, {A1: {"actions": [["deliver", "castle", g, q] for g, q in c_items[:3]]}})
    assert E.wealth(s) == w0
    assert E.seat_wealth(s, A1) == a1_w0
    # Complete castle L3 (remaining 3 goods)
    s, _ = E.play_day(s, {A1: {"actions": [["deliver", "castle", g, q] for g, q in c_items[3:]]}})
    assert s["castle"]["level"] == 3
    assert E.wealth(s) == w0
    assert E.escrow_of(s, A1) == {}

    # 2. Monument deposit (two contributors, different goods and coin) conserves wealth; completion adds exact +5%
    m_bill = R.monument_bill("market", len(SEATS))
    m_cost = sum(q * R.PRICE[g] for g, q in m_bill.items())
    m_bonus = (m_cost * R.MONUMENT_BONUS_PCT) // 100
    a1_part = [("timber", m_bill["timber"]), ("bread", m_bill["bread"]), ("coin", m_bill["coin"])]
    a2_part = [("cloth", m_bill["cloth"]), ("bricks", m_bill["bricks"]), ("furniture", m_bill["furniture"])]
    for g, q in a1_part:
        if g == "coin":
            s["seat"][A1]["coin"] += q
        else:
            s["seat"][A1]["stock"][g] += q
    for g, q in a2_part:
        s["seat"][A2]["stock"][g] += q
    w1 = E.wealth(s)
    # Deposit A1's goods+coin and 2 of A2's goods -> still open, wealth unchanged
    s, _ = E.play_day(s, {
        A1: {"actions": [["deliver", "market", g, q] for g, q in a1_part]},
        A2: {"actions": [["deliver", "market", g, q] for g, q in a2_part[:2]]},
    })
    assert not E.has_monument(s, "market")
    assert E.wealth(s) == w1
    # Final delivery completes market -> wealth rises by exact +5% bonus
    s, _ = E.play_day(s, {A2: {"actions": [["deliver", "market", a2_part[2][0], a2_part[2][1]]]}})
    assert E.has_monument(s, "market")
    assert E.wealth(s) == w1 + m_bonus
    assert E.escrow_of(s, A1) == {} and E.escrow_of(s, A2) == {}

    # 3. Unfinished monument refund on last day conserves exact wealth
    s["days"] = s["day"] + 2
    s["seat"][A1]["stock"]["bread"] += 10
    s["seat"][A1]["coin"] += 10
    s["seat"][A2]["stock"]["wine"] += 5
    w2 = E.wealth(s)
    s, _ = E.play_day(s, {
        A1: {"actions": [["deliver", "tavern", "bread", 10], ["deliver", "tavern", "coin", 10]]},
        A2: {"actions": [["deliver", "tavern", "wine", 5]]},
    })
    assert E.wealth(s) == w2
    s, ev_ref = E.play_day(s, {})
    assert any(e["type"] == "monument_refunded" and e["data"]["kind"] == "tavern" for e in ev_ref)
    assert E.wealth(s) == w2
    assert E.escrow_of(s, A1) == {} and E.escrow_of(s, A2) == {}

    # --- Part B: an unlock cannot be used before the close of the day it finishes ---
    u = castle_game(days=20)
    l1_bill = R.castle_bill(1, len(SEATS))
    for g, q in l1_bill.items():
        if g == "coin":
            u["seat"][A1]["coin"] += q + 20
        else:
            u["seat"][A1]["stock"][g] += q + 20
    l1_items = list(l1_bill.items())
    u, _ = E.play_day(u, {A1: {"actions": [["deliver", "castle", g, q] for g, q in l1_items[:3]]}})
    u, _ = E.play_day(u, {A1: {"actions": [["deliver", "castle", g, q] for g, q in l1_items[3:5]]}})
    # Finishing day of L1: deliver final item + try building guild hall on same day -> refused
    u, _ = E.play_day(u, {A1: {"actions": [["deliver", "castle", l1_items[5][0], l1_items[5][1]], ["build", "guild hall"]]}})
    assert u["castle"]["level"] == 1
    assert any(r["day"] == u["day"] and "guild halls unlock at castle level 1" in r["text"] for r in u["log"][A1])
    u, _ = E.play_day(u, {A1: {"actions": [["build", "guild hall"]]}})
    assert any(b["type"] == "guild hall" and b["owner"] == A1 for b in u["buildings"].values())

    # Finishing day of L2: winery and market are refused same day, succeed next day
    l2_bill = R.castle_bill(2, len(SEATS))
    for g, q in l2_bill.items():
        if g == "coin":
            u["seat"][A2]["coin"] += q + 20
        else:
            u["seat"][A2]["stock"][g] += q + 20
    l2_items = list(l2_bill.items())
    u, _ = E.play_day(u, {A2: {"actions": [["deliver", "castle", g, q] for g, q in l2_items[:3]]}})
    u, _ = E.play_day(u, {A2: {"actions": [["deliver", "castle", g, q] for g, q in l2_items[3:5]]}})
    u, _ = E.play_day(u, {A2: {"actions": [
        ["deliver", "castle", l2_items[5][0], l2_items[5][1]],
        ["build", "winery"],
        ["deliver", "market", "bread", 1],
    ]}})
    assert u["castle"]["level"] == 2
    assert any(r["day"] == u["day"] and "wineries unlock at castle level 2" in r["text"] for r in u["log"][A2])
    assert any(r["day"] == u["day"] and "market unlocks at castle level 2" in r["text"] for r in u["log"][A2])
    u, _ = E.play_day(u, {A2: {"actions": [["build", "winery"], ["deliver", "market", "bread", 1]]}})
    assert any(b["type"] == "winery" and b["owner"] == A2 for b in u["buildings"].values())
    assert "market" in u["monuments"]["projects"]

    # Finishing day of market: 4th manual give still hits no allowance same day, succeeds next day
    mb = R.monument_bill("market", len(SEATS))
    for g, q in mb.items():
        if g == "coin":
            u["seat"][A2]["coin"] += q + 10
        else:
            u["seat"][A2]["stock"][g] += q + 10
    m_items = list(mb.items())
    for i in range(0, len(m_items), 3):
        u, _ = E.play_day(u, {A2: {"actions": [["deliver", "market", g, q] for g, q in m_items[i:i + 3]]}})
    last_mg = m_items[-1][0]
    if last_mg == "coin":
        u["seat"][A1]["coin"] += 5
    else:
        u["seat"][A1]["stock"][last_mg] += 5
    u["seat"][A3]["stock"]["timber"] += 20
    opened = E.open_day(u)
    opened["today"]["order"] = [A1, A3, A2, A4, A5]  # A1 finishes market BEFORE A3 acts on same day
    u, ev_mfin = E.resolve_day(opened, {
        A1: {"actions": [["deliver", "market", last_mg, 1]]},
        A3: {"actions": [["give", A4, "timber", 1]] * 4},
    })
    assert E.has_monument(u, "market")
    assert any(e["type"] == "action_refused" and e["seat"] == A3 and e["data"]["reason"] == "no allowance" for e in ev_mfin)
    u, ev_mnext = E.play_day(u, {A3: {"actions": [["give", A4, "timber", 1]] * 4}})
    assert not any(e["type"] == "action_refused" and e["seat"] == A3 for e in ev_mnext)

    # Finishing day of tavern: selling wine to tavern is refused same day, succeeds next day
    tb = R.monument_bill("tavern", len(SEATS))
    for g, q in tb.items():
        if g == "coin":
            u["seat"][A2]["coin"] += q + 10
        else:
            u["seat"][A2]["stock"][g] += q + 10
    t_items = list(tb.items())
    for i in range(0, len(t_items), 3):
        u, _ = E.play_day(u, {A2: {"actions": [["deliver", "tavern", g, q] for g, q in t_items[i:i + 3]]}})
    last_tg = t_items[-1][0]
    if last_tg == "coin":
        u["seat"][A1]["coin"] += 5
    else:
        u["seat"][A1]["stock"][last_tg] += 5
    u["seat"][A3]["stock"]["wine"] = 5
    opened = E.open_day(u)
    opened["today"]["order"] = [A1, A3, A2, A4, A5]
    u, _ = E.resolve_day(opened, {
        A1: {"actions": [["deliver", "tavern", last_tg, 1]]},
        A3: {"actions": [["sell", "tavern", "wine", 2]]},
    })
    assert E.has_monument(u, "tavern")
    assert any(r["day"] == u["day"] and "no trader 'tavern' is buying today" in r["text"] for r in u["log"][A3])
    u, ev_tnext = E.play_day(u, {A3: {"actions": [["sell", "tavern", "wine", 2]]}})
    assert any(e["type"] == "trader_sale" and e["seat"] == A3 and e["data"]["visit"] == "tavern"
               and e["data"]["qty"] == 2 for e in ev_tnext)


def test_market_trades_after_slots_spent_refusals_keeps_reserves_and_paid_sell_deliver():
    state = castle_game(days=20)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)

    # Before market: policy `fill` costs an action slot (refused when all 3 manual + 2 policy slots are spent)
    pre = copy.deepcopy(state)
    pre["seat"][A1]["stock"].update({"timber": 60, "bricks": 60})
    pre, _ = E.play_day(pre, {
        A1: machine([], [
            {"name": "pb1", "when": True, "do": [["build", "house"]]},
            {"name": "pb2", "when": True, "do": [["build", "house"]]},
            {"name": "pfill", "when": True, "do": [["fill", "timber", 5]]},
        ]),
        A4: {"messages": [{"to": A1, "text": "t", "tag": {"kind": "request", "good": "timber", "number": 2}}]},
    })
    pre, ev_pre = E.play_day(pre, {A1: {"actions": [["build", "house"]] * 3}})
    pf_pre = {e["data"]["name"]: e["data"] for e in ev_pre if e["type"] == "policy_fired" and e["seat"] == A1}
    assert pf_pre["pb1"]["outcome"] == "applied" and pf_pre["pb2"]["outcome"] == "applied"
    assert pf_pre["pfill"]["outcome"] == "refused" and pf_pre["pfill"]["reason"] == "no actions left"

    # Build market AND tavern (so sell always has an open buyer)
    state, _ = build_monument(state, "market", A1, A2)
    state, _ = build_monument(state, "tavern", A1, A2)

    # Refused manual give/take while market stands are FREE (charged=False, 3 builds still succeed)
    state["seat"][A2]["listings"].clear()
    state["seat"][A1]["stock"].update({"timber": 60, "bricks": 60, "furniture": 0})
    state, ev_ref_free = E.play_day(state, {A1: {"actions": [
        ["take", A2, "timber", 1],
        ["give", A2, "furniture", 10],
        ["build", "house"], ["build", "house"], ["build", "house"],
    ]}})
    refs = [e["data"] for e in ev_ref_free if e["type"] == "action_refused" and e["seat"] == A1]
    apps = [e["data"] for e in ev_ref_free if e["type"] == "action_applied" and e["seat"] == A1]
    assert len(refs) == 2 and all(r["charged"] is False for r in refs)
    assert len(apps) == 3

    # Fixed-list policy give, take, fill run AFTER all 5 paid slots are spent; deliver & sell still cost a slot
    state["seat"][A1]["stock"].update({"timber": 80, "bricks": 80, "bread": 40, "wine": 10})
    state["seat"][A2]["stock"]["timber"] = 20
    state["seat"][A2]["listings"]["timber"] = {"remaining": 20, "keep": 0}
    fixed_pols = [
        {"name": "pb1", "when": True, "do": [["build", "house"]]},
        {"name": "pb2", "when": True, "do": [["build", "house"]]},
        {"name": "pgive", "when": True, "do": [["give", A3, "timber", 1]]},
        {"name": "ptake", "when": True, "do": [["take", A2, "timber", 1]]},
        {"name": "pfill", "when": True, "do": [["fill", "timber", 5]]},
        {"name": "pdeliver", "when": ["exists", ["first_order", "bread"]],
         "do": [["deliver", ["first_order", "bread"], "bread", 1]]},
        {"name": "psell", "when": ["exists", ["best_trader", "wine"]],
         "do": [["sell", ["best_trader", "wine"], "wine", 1]]},
    ]
    state, _ = E.play_day(state, {
        A1: machine([], fixed_pols),
        A4: {"messages": [{"to": A1, "text": "need t", "tag": {"kind": "request", "good": "timber", "number": 2}}]},
    })
    state, ev_fixed = E.play_day(state, {A1: {"actions": [["build", "house"]] * 3}})
    pf = {e["data"]["name"]: e["data"] for e in ev_fixed if e["type"] == "policy_fired" and e["seat"] == A1}
    assert pf["pb1"]["outcome"] == "applied" and pf["pb2"]["outcome"] == "applied"
    assert pf["pgive"]["outcome"] == "applied"
    assert pf["ptake"]["outcome"] == "applied"
    assert pf["pfill"]["outcome"] == "applied"
    assert pf["pdeliver"]["outcome"] == "refused" and pf["pdeliver"]["reason"] == "no actions left"
    assert pf["psell"]["outcome"] == "refused" and pf["psell"]["reason"] == "no actions left"

    # Loop policy trades AFTER all 5 paid slots are spent; deliver after loop still fails on no actions left
    state["seat"][A1]["stock"].update({"timber": 80, "bricks": 80, "bread": 40})
    state["seat"][A2]["stock"]["timber"] = 20
    state["seat"][A2]["listings"]["timber"] = {"remaining": 20, "keep": 0}
    state, _ = E.play_day(state, {A1: {"settings": {"machine": {
        "policies": {
            "remove": ["pgive", "ptake", "pfill", "pdeliver", "psell"],
            "set": [{
                "name": "ploop",
                "when": True,
                "do": [
                    ["for", "i", ["range", 3], [["give", A3, "timber", 1]]],
                    ["for", "j", ["range", 2], [["take", A2, "timber", 1]]],
                    ["deliver", ["first_order", "bread"], "bread", 1],
                ],
            }],
        }
    }}}})
    state, ev_loop = E.play_day(state, {A1: {"actions": [["build", "house"]] * 3}})
    pf_l = [e["data"] for e in ev_loop if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "ploop"][0]
    assert pf_l["steps_ok"] == 5 and pf_l["reason"] == "no actions left"

    # Listing `keep` respected by free take; policy `reserves` respected by free give and fill
    state["seat"][A2]["stock"]["timber"] = 10
    state["seat"][A2]["listings"]["timber"] = {"remaining": 10, "keep": 8}
    state, ev_keep = E.play_day(state, {
        A1: {
            "actions": [["take", A2, "timber", 5], ["take", A2, "timber", 1]],
            "settings": {"machine": {
                "reserves": {"timber": 10},
                "policies": {
                    "remove": ["pb1", "pb2", "ploop"],
                    "set": [
                        {"name": "rgive", "when": True, "do": [["give", A3, "timber", 3]]},
                        {"name": "rfill", "when": True, "do": [["fill", "timber", 5]]},
                    ],
                },
            }},
        },
        A4: {"messages": [{"to": A1, "text": "t", "tag": {"kind": "request", "good": "timber", "number": 3}}]},
    })
    assert state["seat"][A2]["stock"]["timber"] == 8
    take_ref = [e["data"] for e in ev_keep if e["type"] == "action_refused" and e["seat"] == A1]
    assert len(take_ref) == 1 and "nothing available" in take_ref[0]["reason"] and take_ref[0]["charged"] is False

    state["seat"][A1]["stock"]["timber"] = 11
    state, ev_res = E.play_day(state, {})
    pf_r = {e["data"]["name"]: e["data"] for e in ev_res if e["type"] == "policy_fired" and e["seat"] == A1}
    assert pf_r["rgive"]["outcome"] == "refused" and "reserves" in pf_r["rgive"]["reason"]
    assert pf_r["rfill"]["outcome"] == "refused" and "reserves" in pf_r["rfill"]["reason"]
    assert state["seat"][A1]["stock"]["timber"] == 11


def test_winery_upgrade_costs_upkeep_with_and_without_staffing_and_wine_value():
    for lvl in (1, 2, 3):
        assert R.cost("winery", lvl) == R.cost("bakery", lvl)

    state = castle_game(days=16)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)

    # Isolate A1 with 0 starting buildings (workers = SUBSISTENCE = 2, tax = 0)
    state["buildings"] = {bid: b for bid, b in state["buildings"].items() if b["owner"] != A1}
    state["seat"][A1]["priority"] = []
    state["seat"][A1]["stock"].update({"timber": 3, "bricks": 2, "grain": 0, "furniture": 0, "wine": 0})
    state["seat"][A1]["coin"] = 20
    state["seat"][A1]["debt"] = 0

    # Build L1 winery: pays exact processor L1 cost, book_value = 9
    state, _ = E.play_day(state, {A1: {"actions": [["build", "winery"]]}})
    assert state["seat"][A1]["stock"]["timber"] == 0 and state["seat"][A1]["stock"]["bricks"] == 0
    winery = next(b for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "winery")
    wid = winery["id"]
    assert winery["level"] == 1 and E.book_value(winery) == 9

    # Staffed L1 winery missing one input (grain=10, furniture=0): makes 0 wine, still owes 1 coin upkeep
    state["seat"][A1]["stock"].update({"grain": 10, "furniture": 0, "wine": 0})
    state["seat"][A1]["coin"] = 20
    state, ev_miss = E.play_day(state, {})
    assert state["seat"][A1]["stock"]["wine"] == 0 and state["seat"][A1]["stock"]["grain"] == 10
    assert state["seat"][A1]["coin"] == 19
    assert any(e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "upkeep"
               and e["data"]["building"] == wid and e["data"]["qty"] == -1 for e in ev_miss)

    # Unstaffed winery (farm takes both subsistence workers): owes 0 upkeep
    state["seat"][A1]["stock"].update({"timber": 3, "bricks": 1})
    state, _ = E.play_day(state, {A1: {"actions": [["build", "farm"]]}})
    fid = next(b["id"] for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "farm")
    state["seat"][A1]["priority"] = [fid, wid]
    state["seat"][A1]["coin"] = 20
    state["seat"][A1]["stock"].update({"grain": 10, "furniture": 10, "wine": 0})
    state, ev_unstaff = E.play_day(state, {})
    assert state["buildings"][wid]["staffed"] == 0
    assert state["seat"][A1]["stock"]["wine"] == 0
    assert state["seat"][A1]["coin"] == 19  # 1 coin for farm only
    assert not any(e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "upkeep"
                   and e["data"]["building"] == wid for e in ev_unstaff)

    # Upgrade L1 -> L2: exact cost (5 timber, 6 bricks, 5 coin), book_value = 37, staffed upkeep = 2
    state["seat"][A1]["priority"] = [wid, fid]
    state["seat"][A1]["stock"].update({"timber": 5, "bricks": 6, "grain": 0, "furniture": 0})
    state["seat"][A1]["coin"] = 25
    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", wid]]}})
    assert state["buildings"][wid]["level"] == 2
    assert state["seat"][A1]["stock"]["timber"] == 0 and state["seat"][A1]["stock"]["bricks"] == 0
    assert state["seat"][A1]["coin"] == 19  # 25 - 5 upgrade - 1 L1 upkeep
    assert E.book_value(state["buildings"][wid]) == 37
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["coin"] == 17  # -2 L2 upkeep

    # Upgrade L2 -> L3: exact cost (8 timber, 10 bricks, 10 coin), book_value = 85, staffed upkeep = 3
    state["seat"][A1]["stock"].update({"timber": 8, "bricks": 10})
    state["seat"][A1]["coin"] = 30
    state, _ = E.play_day(state, {A1: {"actions": [["upgrade", wid]]}})
    assert state["buildings"][wid]["level"] == 3
    assert state["seat"][A1]["stock"]["timber"] == 0 and state["seat"][A1]["stock"]["bricks"] == 0
    assert state["seat"][A1]["coin"] == 18  # 30 - 10 upgrade - 2 L2 upkeep
    assert E.book_value(state["buildings"][wid]) == 85
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["coin"] == 15  # -3 L3 upkeep

    # Wine stock value independently equals qty * 6
    sw0, tw0 = E.seat_wealth(state, A1), E.wealth(state)
    state["seat"][A1]["stock"]["wine"] += 7
    assert E.seat_wealth(state, A1) == sw0 + 42
    assert E.wealth(state) == tw0 + 42


def test_tavern_future_reads_after_sellout_and_on_final_day():
    state = castle_game(days=9)
    state, _ = fill_castle_level(state, A1)      # days 1-2
    state, _ = fill_castle_level(state, A2)      # days 3-4
    state, _ = build_monument(state, "tavern", A1, A2)  # days 5-6
    assert state["day"] == 6 and E.has_monument(state, "tavern")

    # Day 7: A2 installs computed signals reading tavern status (start day 8)
    sigs = [
        {"name": "t_open", "kind": "computed", "expr": ["trader_open", "wine"]},
        {"name": "t_avail", "kind": "computed", "expr": ["trader_avail", "wine"]},
        {"name": "t_ann", "kind": "computed", "expr": ["trader_announced", "wine"]},
        {"name": "t_in", "kind": "computed", "expr": ["trader_opens_in", "wine"]},
    ]
    state, _ = E.play_day(state, {A2: machine(sigs, [])})
    assert state["day"] == 7

    quota = R.TAVERN_QUOTA_PER_SEAT * len(SEATS)
    # Day 8 (non-final day): before sellout open=True, opens_in=0; after sellout open=False, avail=0, announced=True, opens_in=1
    state["seat"][A1]["stock"]["wine"] = quota
    op8 = E.open_day(state)
    assert M.evaluate(["trader_announced", "wine"], M.EvalContext(op8, A2)) is True
    assert M.evaluate(["trader_opens_in", "wine"], M.EvalContext(op8, A2)) == 0
    state, _ = E.resolve_day(op8, {A1: {"actions": [["sell", "tavern", "wine", quota]]}})
    assert state["day"] == 8
    assert M.resolve_signal(state, A2, "t_open")[1]["value"] is False
    assert M.resolve_signal(state, A2, "t_avail")[1]["value"] == 0
    assert M.resolve_signal(state, A2, "t_ann")[1]["value"] is True
    assert M.resolve_signal(state, A2, "t_in")[1]["value"] == 1

    # Day 9 (final day): before sellout open=True, opens_in=0; after sellout announced=False, opens_in=-1
    state["seat"][A1]["stock"]["wine"] = quota
    op9 = E.open_day(state)
    assert M.evaluate(["trader_open", "wine"], M.EvalContext(op9, A2)) is True
    assert M.evaluate(["trader_avail", "wine"], M.EvalContext(op9, A2)) == quota
    assert M.evaluate(["trader_announced", "wine"], M.EvalContext(op9, A2)) is True
    assert M.evaluate(["trader_opens_in", "wine"], M.EvalContext(op9, A2)) == 0
    state, _ = E.resolve_day(op9, {A1: {"actions": [["sell", "tavern", "wine", quota]]}})
    assert state["day"] == 9
    assert M.resolve_signal(state, A2, "t_open")[1]["value"] is False
    assert M.resolve_signal(state, A2, "t_avail")[1]["value"] == 0
    assert M.resolve_signal(state, A2, "t_ann")[1]["value"] is False
    assert M.resolve_signal(state, A2, "t_in")[1]["value"] == -1


def test_castle_manual_and_wake_wording_consistent():
    man = W.manual(CASTLE_SW)
    assert "castle works and monument projects" in man
    assert "the book value of buildings, the castle and monuments" in man
    assert "except give and take while the market stands, which are free even when refused" in man
    assert "give, take and fill cost 0 even when refused" in man
    assert 'or goods or coin into the castle ("castle") or a monument project ("market", "tavern")' in man
    assert '"deliver" works only on orders' not in man
    assert '"deliver" works on orders, the castle and monument projects' in man

    # Castle-off manual stays on original wording
    gh_man = W.manual(PRESETS["guild_halls"])
    assert '"deliver" works only on orders' in gh_man
    assert "monument projects" not in gh_man

    # Wake labels escrow accurately: castle works, monument projects, and orders separately
    state = castle_game(days=12)
    state["seat"][A1]["stock"]["bread"] = 20
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "castle", "bread", 5]]}})
    w_castle = W.render(E.open_day(state), A1).prompt
    assert "held in castle works: 5 bread" in w_castle
    assert "held in orders:" not in w_castle

    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)
    # Advance past day-6 order expiry so fresh open orders stay open on the next morning
    state, _ = E.play_day(state, {})
    oid = next(k for k, o in sorted(state["orders"].items()) if o["status"] == "open")
    state["seat"][A1]["stock"]["bread"] = 20
    state, _ = E.play_day(state, {A1: {"actions": [["deliver", "market", "bread", 4], ["deliver", oid, "bread", 3]]}})
    w_both = W.render(E.open_day(state), A1).prompt
    assert "held in orders: 3 bread" in w_both
    assert "held in monument projects: 4 bread" in w_both
    assert "held in castle works:" not in w_both


class _MarketTraderCastle(B.StewardCastle):
    """StewardCastle extended with free ring give/take trades once the market monument stands."""

    def compile_machine(self, switches=None, seats=None):
        out = super().compile_machine(switches=switches, seats=seats)
        if seats and len(seats) >= 2:
            idx = seats.index(self.seat)
            nxt = seats[(idx + 1) % len(seats)]
            prv = seats[(idx - 1) % len(seats)]
            out["policies"]["set"].extend([
                {
                    "name": "market_list_bread",
                    "when": ["and", ["monument", "market"], [">", ["stock", "bread"], 12]],
                    "do": [["list", "bread", 5, 10]],
                },
                {
                    "name": "market_give_bread",
                    "when": ["and", ["monument", "market"], [">", ["stock", "bread"], 10]],
                    "do": [["give", nxt, "bread", 1]],
                },
                {
                    "name": "market_take_bread",
                    "when": ["and", ["monument", "market"], [">", ["listing", prv, "bread"], 0]],
                    "do": [["take", prv, "bread", 1]],
                },
            ])
        return out


def test_short_castle_bot_game_trades_through_market_and_audits(tmp_path):
    path = tmp_path / "market_bot.sqlite"
    out = tmp_path / "market_export"
    backends = {s: _MarketTraderCastle(s) for s in SEATS}
    final = RN.play(path, SEATS, 1, backends, days=65, switches=CASTLE_SW)
    assert final["day"] == 65
    assert E.has_monument(final, "market")
    report = audit(path)
    assert report["days"] == 65 and report["score"] > 0
    exp = O.export(path, out)
    assert exp["days"] == 65

    market_day = next(m["completed_day"] for m in final["monuments"]["built"] if m["kind"] == "market")
    gives_after = 0
    takes_after = 0
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)
            if ev["day"] > market_day and ev["type"] == "resource_flow" and ev["data"]["qty"] > 0:
                if ev["data"]["cause"] == "give":
                    gives_after += 1
                elif ev["data"]["cause"] == "take":
                    takes_after += 1
    assert gives_after > 0
    assert takes_after > 0
