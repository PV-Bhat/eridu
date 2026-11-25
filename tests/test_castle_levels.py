"""Tests for E11 part 2: castle levels 2-3, wine, wineries, monuments (market, tavern), and the `castle` preset."""

import copy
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
    # Winery and monuments are refused with castle off
    state, _ = E.play_day(state, {A1: {"actions": [["build", "winery"], ["deliver", "market", "bread", 1]]}})
    assert any("unknown building type 'winery'" in r["text"] for r in state["log"][A1])
    assert any("monuments are switched off" in r["text"] for r in state["log"][A1])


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
