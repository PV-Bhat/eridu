"""Tests for E11 part 1: program steps in policies (if, for, while, let, try, break, return, var)."""

import sys

import pytest

from eridu import bots as B
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
A1, A2, A3, A4 = SEATS
SW = {**PRESETS["machines"]}


def game(days=6, seed=7, switches=None):
    return E.new_state(SEATS, seed, days=days, switches=switches or SW)


def machine(signals=(), policies=(), reserves=None):
    mp = {"signals": {"set": list(signals)}, "policies": {"set": list(policies)}}
    if reserves is not None:
        mp["reserves"] = reserves
    return {"settings": {"machine": mp}}


def save_and_run(state, seat, policies, signals=(), day2_replies=None, reserves=None):
    state, _ = E.play_day(state, {seat: machine(signals, policies, reserves=reserves)})
    refusals = [r["text"] for r in state["log"][seat] if "refused" in r["text"]]
    assert refusals == [], f"unexpected save refusal: {refusals}"
    return E.play_day(state, day2_replies or {})


def fired(events, seat, name):
    return [e["data"] for e in events
            if e["type"] == "policy_fired" and e["seat"] == seat and e["data"]["name"] == name]


# ---------------------------------------------------------------- Rule 1: live evaluation

def test_rule1_while_can_afford_stops_when_resources_run_out():
    state = game()
    cost = R.cost("house", 1)
    # Give enough for exactly 2 houses (not 3), and plenty of actions (5 under machines)
    state["seat"][A1]["stock"]["timber"] = cost.get("timber", 0) * 2
    state["seat"][A1]["stock"]["bricks"] = cost.get("bricks", 0) * 2
    state["seat"][A1]["coin"] = cost.get("coin", 0) * 2 + 100
    pol = {"name": "build_houses", "when": True,
           "do": [["while", ["can_afford", "house"], [["build", "house"]]]]}
    state, events = save_and_run(state, A1, [pol])
    f = fired(events, A1, "build_houses")[0]
    assert f["outcome"] == "applied"
    assert f["steps_ok"] == 2
    assert f["loops"] == [{"path": "do[0]", "kind": "while", "passes": 2,
                           "ended": "condition", "ended_step": "do[0]"}]
    houses = [b for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "house"]
    assert len(houses) == 4  # 2 starting + 2 built


def test_rule1_if_reads_live_state_after_earlier_step_in_same_firing():
    state = game()
    pol = {"name": "live_if", "when": True, "do": [
        ["give", A2, "bread", 4],
        ["if", [">", ["stock", "bread"], 2],
         [["post", "plenty"]],
         [["post", "low"]]],
    ]}
    state, _ = E.play_day(state, {A1: machine([], [pol])})
    assert not any("refused" in r["text"] for r in state["log"][A1])
    # Set stock right before day 2 so day 1's starting farm+bakery (+4) minus 2 houses (-2) does not shift it to 7.
    state["seat"][A1]["stock"]["bread"] = 5
    state, events = E.play_day(state, {})
    f = fired(events, A1, "live_if")[0]
    assert f["outcome"] == "applied"
    assert state["seat"][A1]["post"]["text"] == "low"


def test_rule1_for_range_reads_live_count_when_reached_and_reads_once():
    state = game()
    pol = {"name": "live_for", "when": True, "do": [
        ["give", A2, "timber", 4],                               # timber drops from 6 to 2
        ["for", "i", ["range", ["stock", "timber"]], [           # reads live 2 once
            ["give", A2, "timber", 1],                           # mutating stock inside loop does not re-read source
        ]],
    ]}
    state, _ = E.play_day(state, {A1: machine([], [pol])})
    assert not any("refused" in r["text"] for r in state["log"][A1])
    state["seat"][A1]["stock"]["timber"] = 6
    state, events = E.play_day(state, {})
    f = fired(events, A1, "live_for")[0]
    assert f["outcome"] == "applied"
    assert f["steps_ok"] == 3
    assert f["loops"][0]["passes"] == 2
    assert f["loops"][0]["ended"] == "condition"
    assert state["seat"][A1]["stock"]["timber"] == 0


# ---------------------------------------------------------------- Rule 2: budgets, loop end, one refusal for actions

def test_rule2_infinite_while_is_impossible_and_ends_on_budget(monkeypatch):
    share = 40
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", share * len(SEATS))
    state = game()
    pol = {"name": "forever", "when": True, "do": [["while", True, []]]}
    state, events = save_and_run(state, A1, [pol])
    m = state["seat"][A1]["auto"]["machine"]
    f = fired(events, A1, "forever")[0]
    assert m["budget_hit"] is True
    assert m["nodes_used"] == share
    assert sum(e["data"].get("eval_nodes", 0) for e in events
               if e["seat"] == A1 and e["phase"] == "policies") == m["nodes_used"]
    assert f["outcome"] == "refused"
    assert "budget" in f["reason"]
    assert f["loops"][0]["ended"] == "budget"
    assert f["loops"][0]["passes"] > 0


def test_rule2_huge_range_is_lazy_and_stops_on_budget(monkeypatch):
    share = 35
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", share * len(SEATS))
    state = game()
    pol = {"name": "huge", "when": True, "do": [["for", "i", ["range", 1_000_000_000], []]]}
    state, events = save_and_run(state, A1, [pol])
    m = state["seat"][A1]["auto"]["machine"]
    f = fired(events, A1, "huge")[0]
    assert m["budget_hit"] is True
    assert m["nodes_used"] <= share
    assert f["loops"][0]["ended"] == "budget"


def test_rule2_running_out_of_actions_in_loop_ends_loop_with_one_refusal():
    state = game()
    state["seat"][A1]["stock"]["timber"] = 100
    state["seat"][A1]["coin"] = 100
    # 5 policy actions available on day 2 (3 shared + 2 policy-only)
    pol = {"name": "many_houses", "when": True, "do": [
        ["for", "i", ["range", 10], [["try", [["build", "house"]]]]],
        ["post", "after_loop"],
    ]}
    state, events = save_and_run(state, A1, [pol])
    f = fired(events, A1, "many_houses")[0]
    assert f["outcome"] == "partial"
    assert f["steps_ok"] == 6  # 5 builds + 1 post after loop
    assert f["reason"] == "no actions left"
    assert f["loops"][0]["ended"] == "actions"
    assert f["loops"][0]["passes"] == 6  # 5 builds succeeded, 6th pass hit no actions left and ended loop
    assert state["seat"][A1]["post"]["text"] == "after_loop"
    m = state["seat"][A1]["auto"]["machine"]
    # Exactly ONE refusal group for no actions left, and ONE budget problem entry
    no_act_groups = [g for g in m["problems"]["groups"] if "no actions left" in g["reason"]]
    assert len(no_act_groups) == 1
    assert len(m["problems"]["budget"]) == 1
    assert m["problems"]["budget"][0]["policies"] == ["p1"]


def test_rule2_break_and_return():
    state = game()
    state["seat"][A1]["stock"]["bread"] = 20
    pol = {"name": "break_and_return", "when": True, "do": [
        ["let", "n", 0],
        ["while", ["<", ["var", "n"], 10], [
            ["if", ["==", ["var", "n"], 2], [["break"]]],
            ["give", A2, "bread", 1],
            ["let", "n", ["+", ["var", "n"], 1]],
        ]],
        ["post", "after_break"],
        ["return"],
        ["post", "never_reached"],
    ]}
    state, events = save_and_run(state, A1, [pol])
    f = fired(events, A1, "break_and_return")[0]
    assert f["outcome"] == "applied"
    assert f["steps_ok"] == 3  # 2 gives + 1 post
    assert state["seat"][A1]["post"]["text"] == "after_break"
    assert f["loops"] == [{"path": "do[1]", "kind": "while", "passes": 3,
                           "ended": "break", "ended_step": "do[1].while.body[0].if.then[0]"}]


def test_rule2_return_inside_loop_ends_firing_cleanly():
    state = game()
    state["seat"][A1]["stock"]["bread"] = 10
    pol = {"name": "ret_in_loop", "when": True, "do": [
        ["for", "i", ["range", 5], [
            ["give", A2, "bread", 1],
            ["if", ["==", ["var", "i"], 1], [["return"]]],
        ]],
        ["post", "skipped"],
    ]}
    state, events = save_and_run(state, A1, [pol])
    f = fired(events, A1, "ret_in_loop")[0]
    assert f["outcome"] == "applied"
    assert f["steps_ok"] == 2
    assert state["seat"][A1]["post"]["text"] == ""
    assert f["loops"][0]["ended"] == "return"
    assert f["loops"][0]["passes"] == 2


# ---------------------------------------------------------------- Rule 3: signal writes top-level only

@pytest.mark.parametrize("write_step", [
    ["set_signal", "flag_s", True],
    ["add_signal", "cnt_s", 1],
    ["pulse", "pulse_s"],
    ["clear_signal", "flag_s"],
])
@pytest.mark.parametrize("wrap,expected_path", [
    (lambda w: [["if", True, [w]]], "do step 0, if then step 0"),
    (lambda w: [["if", True, [], [w]]], "do step 0, if else step 0"),
    (lambda w: [["for", "i", ["range", 2], [w]]], "do step 0, for body step 0"),
    (lambda w: [["while", False, [w]]], "do step 0, while body step 0"),
    (lambda w: [["try", [w]]], "do step 0, try body step 0"),
])
def test_rule3_signal_writes_inside_control_blocks_refused_at_save(write_step, wrap, expected_path):
    state = game()
    sigs = [
        {"name": "flag_s", "kind": "latch"},
        {"name": "cnt_s", "kind": "counter"},
        {"name": "pulse_s", "kind": "pulse"},
    ]
    pol = {"name": "bad_write", "when": True, "do": wrap(write_step)}
    state, _ = E.play_day(state, {A1: machine(sigs, [pol])})
    logs = [r["text"] for r in state["log"][A1] if "refused machine" in r["text"]]
    assert len(logs) == 1
    assert expected_path in logs[0]
    assert "top level" in logs[0]


def test_rule3_top_level_signal_write_alongside_loop_works_and_var_in_write_refused():
    state = game()
    sigs = [{"name": "ran", "kind": "counter"}]
    pol = {"name": "ok_mix", "when": True, "do": [
        ["add_signal", "ran", 1],
        ["for", "i", ["range", 2], [["post", "looped"]]],
    ]}
    state, events = save_and_run(state, A1, [pol], signals=sigs)
    assert M.resolve_signal(state, A1, "ran")[1]["value"] == 1
    assert state["seat"][A1]["post"]["text"] == "looped"

    # Using ["var", ...] in a top-level signal write is refused at save
    bad = {"name": "var_write", "when": True, "do": [
        ["let", "x", 1],
        ["add_signal", "ran", ["var", "x"]],
    ]}
    state2, _ = E.play_day(state, {A1: machine([], [bad])})
    logs = [r["text"] for r in state2["log"][A1] if "refused machine" in r["text"]]
    assert any("step 1" in msg and "var" in msg for msg in logs)


# ---------------------------------------------------------------- Rule 4: try semantics

def test_rule4_try_isolates_refusal_and_still_counts_for_problems_and_refused():
    state = game()
    state["seat"][A1]["stock"]["furniture"] = 0
    # Outside try: stops firing; inside try: ends try only and runs step after try
    pols = [
        {"name": "no_try", "when": True, "do": [
            ["give", A2, "furniture", 10],
            ["post", "should_not_run"],
        ]},
        {"name": "with_try", "when": True, "do": [
            ["try", [
                ["give", A2, "furniture", 10],
                ["post", "skipped_in_try"],
            ]],
            ["post", "ran_after_try"],
        ]},
    ]
    sigs = [
        {"name": "ref_try", "kind": "computed", "expr": ["refused", "with_try", 1]},
        {"name": "ref_all", "kind": "computed", "expr": ["refused_all", 1]},
        {"name": "ref_afford", "kind": "computed", "expr": ["refused", "with_try", 1, "cannot_afford"]},
    ]
    state, events = save_and_run(state, A1, pols, signals=sigs)
    f_no = fired(events, A1, "no_try")[0]
    f_try = fired(events, A1, "with_try")[0]
    assert f_no["outcome"] == "refused"
    assert f_try["outcome"] == "partial"
    assert f_try["steps_ok"] == 1
    assert state["seat"][A1]["post"]["text"] == "ran_after_try"
    # Problems list has with_try
    m = state["seat"][A1]["auto"]["machine"]
    assert any(g["name"] == "with_try" for g in m["problems"]["groups"])
    # Next day: refused and refused_all count with_try (yesterday's refusal)
    state, _ = E.play_day(state, {})
    assert M.resolve_signal(state, A1, "ref_try")[1]["value"] == 1
    assert M.resolve_signal(state, A1, "ref_all")[1]["value"] == 2
    assert M.resolve_signal(state, A1, "ref_afford")[1]["value"] == 1


# ---------------------------------------------------------------- Rule 5: let, for scope, var, types

def test_rule5_var_scoping_and_types():
    state = game()
    # 1. Reading var before set is refused
    for bad_pol, expected_substr in [
        ({"name": "before_let", "when": True, "do": [["give", A2, "bread", ["var", "x"]], ["let", "x", 1]]}, "step 0"),
        ({"name": "self_let", "when": True, "do": [["let", "x", ["+", ["var", "x"], 1]]]}, "do step 0, let"),
        ({"name": "after_for", "when": True, "do": [["for", "i", ["range", 2], []], ["give", A2, "bread", ["var", "i"]]]}, "step 1"),
        ({"name": "one_branch_if", "when": True, "do": [["if", True, [["let", "x", 1]]], ["give", A2, "bread", ["var", "x"]]]}, "step 1"),
        ({"name": "inside_try", "when": True, "do": [["try", [["let", "x", 1]]], ["give", A2, "bread", ["var", "x"]]]}, "step 1"),
        ({"name": "inside_while", "when": True, "do": [["while", False, [["let", "x", 1]]], ["give", A2, "bread", ["var", "x"]]]}, "step 1"),
        ({"name": "in_when", "when": ["==", ["var", "x"], 1], "do": [["let", "x", 1]]}, "when"),
        ({"name": "bad_name", "when": True, "do": [["let", 123, 1]]}, "do step 0"),
        ({"name": "empty_name", "when": True, "do": [["for", "  ", ["range", 2], []]]}, "do step 0"),
        ({"name": "wrong_var_type", "when": True, "do": [["let", "x", "bread"], ["give", A2, "bread", ["var", "x"]]]}, "do step 1"),
        ({"name": "for_item_type", "when": True, "do": [["for", "b", ["buildings", "house"], [["give", A2, "bread", ["var", "b"]]]]]}, "do step 0, for body step 0"),
        ({"name": "range_not_int", "when": True, "do": [["for", "i", ["range", "five"], []]]}, "do step 0, for source"),
        ({"name": "if_cond_not_bool", "when": True, "do": [["if", 5, [["post", "x"]]]]}, "do step 0, if condition"),
        ({"name": "while_cond_not_bool", "when": True, "do": [["while", "yes", []]]}, "do step 0, while condition"),
        ({"name": "break_outside", "when": True, "do": [["break"]]}, "do step 0"),
    ]:
        s2, _ = E.play_day(state, {A1: machine([], [bad_pol])})
        logs = [r["text"] for r in s2["log"][A1] if "refused machine" in r["text"]]
        assert logs, f"{bad_pol['name']} should have been refused"
        assert expected_substr in logs[0], (bad_pol["name"], logs[0])

    # 2. Reading var in a computed signal is refused
    s2, _ = E.play_day(state, {A1: machine([{"name": "bad_sig", "kind": "computed", "expr": ["var", "x"]}])})
    assert any("refused machine" in r["text"] for r in s2["log"][A1])

    # 3. Valid: set in both branches of if, shadowing in for restores outer let, and loop widening (null -> str)
    # Use timber (0 production and 0 consumption on days 1-2) so final stocks reflect the exact gifts.
    state["seat"][A1]["stock"]["timber"] = 10
    good_pols = [
        {"name": "both_branches", "when": True, "do": [
            ["if", [">", ["stock", "timber"], 5], [["let", "q", 2]], [["let", "q", 1]]],
            ["give", A2, "timber", ["var", "q"]],
        ]},
        {"name": "shadow_restore", "when": True, "do": [
            ["let", "x", 3],
            ["for", "x", ["range", 2], [["let", "x", 99]]],
            ["give", A3, "timber", ["var", "x"]],
        ]},
        {"name": "widen_null_to_str", "when": True, "do": [
            ["let", "who", None],
            ["for", "i", ["range", 2], [
                ["if", ["exists", ["var", "who"]], [["give", ["var", "who"], "timber", 1]]],
                ["let", "who", A4],
            ]],
        ]},
    ]
    state, events = save_and_run(state, A1, good_pols)
    assert state["seat"][A2]["stock"]["timber"] == R.START_STOCK["timber"] + 2
    assert state["seat"][A3]["stock"]["timber"] == R.START_STOCK["timber"] + 3
    assert state["seat"][A4]["stock"]["timber"] == R.START_STOCK["timber"] + 1


# ---------------------------------------------------------------- Rule 6: all 5 for sources

def test_rule6_source_range_zero_and_negative_run_nothing():
    state = game()
    pol = {"name": "empty_ranges", "when": True, "do": [
        ["for", "i", ["range", 0], [["post", "bad0"]]],
        ["for", "j", ["range", -5], [["post", "badneg"]]],
        ["post", "ok"],
    ]}
    state, events = save_and_run(state, A1, [pol])
    f = fired(events, A1, "empty_ranges")[0]
    assert f["outcome"] == "applied"
    assert state["seat"][A1]["post"]["text"] == "ok"
    assert [(lp["path"], lp["passes"], lp["ended"]) for lp in f["loops"]] == [
        ("do[0]", 0, "condition"), ("do[1]", 0, "condition"),
    ]


def test_rule6_source_buildings_id_order_and_level_filter():
    state = game()
    # A1 starts with two L1 houses; upgrade one manually or bump its level so we have L1 and L2 houses
    a1_houses = sorted((b for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "house"),
                       key=lambda b: E._bnum(b["id"]))
    a1_houses[0]["level"] = 2
    state["seat"][A1]["stock"]["timber"] = 50
    state["seat"][A1]["stock"]["bricks"] = 50
    state["seat"][A1]["coin"] = 50
    pol = {"name": "upgrade_l1_houses", "when": True, "do": [
        ["for", "b", ["buildings", "house", 1], [["upgrade", ["var", "b"]]]],
    ]}
    state, events = save_and_run(state, A1, [pol])
    f = fired(events, A1, "upgrade_l1_houses")[0]
    assert f["outcome"] == "applied"
    assert f["steps_ok"] == 1
    assert f["loops"][0]["passes"] == 1
    upgraded = [e["data"]["building"] for e in events
                if e["type"] == "building_state_changed" and e["data"]["state"] == "upgrading"]
    assert upgraded == [a1_houses[1]["id"]]

    # Without level arg: iterates all built houses in ID order
    pol_all = {"name": "all_houses", "when": True, "do": [
        ["for", "b", ["buildings", "house"], [["post", ["var", "b"]]]],
    ]}
    state, events = save_and_run(state, A1, [pol_all])
    # Last post should be the highest ID house (iterated in ascending ID order)
    assert state["seat"][A1]["post"]["text"] == a1_houses[-1]["id"]
    assert fired(events, A1, "all_houses")[0]["loops"][0]["passes"] == 2


def test_rule6_source_orders_oldest_first():
    state = game()
    state["seat"][A1]["stock"]["bread"] = 100
    pol = {"name": "fill_bread_orders", "when": True, "do": [
        ["for", "o", ["orders", "bread"], [
            ["deliver", ["var", "o"], "bread", ["order_needs", ["var", "o"], "bread"]],
        ]],
    ]}
    state, events = save_and_run(state, A1, [pol])
    delivered_orders = [e["data"]["order"] for e in events
                        if e["type"] == "commission_progressed" and e["seat"] == A1]
    assert delivered_orders == ["o1", "o2"]
    assert fired(events, A1, "fill_bread_orders")[0]["loops"][0]["passes"] == 2


def test_rule6_source_agents_with_this_seat_in_seat_order():
    state = game()
    state["seat"][A1]["stock"]["bread"] = 20
    # A2 and A4 raise need-bread; A3 does not
    state, _ = E.play_day(state, {
        A1: machine([], [{"name": "help_needy", "when": True, "do": [
            ["for", "a", ["agents", ["and", ["!=", ["this_seat"], ["me"]], ["flag", ["this_seat"], "need-bread"]]], [
                ["give", ["var", "a"], "bread", 2],
            ]],
        ]}]),
        A2: {"settings": {"flags": {"raise": ["need-bread"]}}},
        A4: {"settings": {"flags": {"raise": ["need-bread"]}}},
    })
    state, events = E.play_day(state, {})
    recipients = [e["data"]["counterpart"] for e in events
                  if e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "give"]
    assert recipients == [A2, A4]
    assert fired(events, A1, "help_needy")[0]["loops"][0]["passes"] == 2


def test_rule6_source_listings_in_seat_order():
    state = game()
    state, _ = E.play_day(state, {
        A1: machine([], [{"name": "buy_cloth", "when": True, "do": [
            ["for", "seller", ["listings", "cloth"], [
                ["take", ["var", "seller"], "cloth", 2],
            ]],
        ]}]),
        A2: {"settings": {"list": [["cloth", 5, 0]]}},
        A3: {"settings": {"list": [["cloth", 5, 100]]}},   # keep exceeds stock -> 0 available
        A4: {"settings": {"list": [["cloth", 5, 0]]}},
    })
    state["seat"][A2]["stock"]["cloth"] = 5
    state["seat"][A3]["stock"]["cloth"] = 5
    state["seat"][A4]["stock"]["cloth"] = 5
    state, events = E.play_day(state, {})
    sellers = [e["data"]["counterpart"] for e in events
               if e["type"] == "resource_flow" and e["seat"] == A1 and e["data"]["cause"] == "take"]
    assert sellers == [A2, A4]
    assert fired(events, A1, "buy_cloth")[0]["loops"][0]["passes"] == 2


# ---------------------------------------------------------------- Rule 7: determinism, audit, export, deep nesting

class LoopingBot(B.Bot):
    """Bot that saves and runs looping programs on day 1, exercising all step forms and sources."""

    def decide(self, state):
        if state["day"] == 1:
            sigs = [
                {"name": "want_houses", "kind": "computed", "expr": ["<", ["count_ge", "house", 1], 4]},
                {"name": "starts", "kind": "computed", "expr": ["max", 0, ["-", 4, ["count_ge", "house", 1]]]},
            ]
            pols = [
                {"name": "build_loop", "when": ["sig", "want_houses"], "do": [
                    ["for", "i", ["range", ["sig", "starts"]], [["try", [["build", "house"]]]]],
                ]},
                {"name": "deliver_loop", "when": [">", ["stock", "bread"], 4], "do": [
                    ["let", "spare", ["-", ["stock", "bread"], 4]],
                    ["for", "o", ["orders", "bread"], [
                        ["if", ["<=", ["var", "spare"], 0], [["break"]]],
                        ["let", "amt", ["min", ["var", "spare"], ["order_needs", ["var", "o"], "bread"]]],
                        ["if", [">", ["var", "amt"], 0], [
                            ["try", [["deliver", ["var", "o"], "bread", ["var", "amt"]]]],
                            ["let", "spare", ["-", ["var", "spare"], ["var", "amt"]]],
                        ]],
                    ]],
                ]},
                {"name": "upgrade_loop", "when": ["can_afford", "house", 2], "do": [
                    ["for", "b", ["buildings", "house", 1], [
                        ["if", ["not", ["can_afford", "house", 2]], [["break"]]],
                        ["try", [["upgrade", ["var", "b"]]]],
                    ]],
                ]},
                {"name": "take_loop", "when": [">", ["listing_avail", "timber"], 0], "do": [
                    ["for", "s", ["listings", "timber"], [["try", [["take", ["var", "s"], "timber", 2]]]]],
                ]},
                {"name": "share_loop", "when": [">", ["stock", "timber"], 12], "do": [
                    ["for", "a", ["agents", ["!=", ["this_seat"], ["me"]]], [
                        ["if", ["<=", ["stock", "timber"], 12], [["return"]]],
                        ["give", ["var", "a"], "timber", 1],
                    ]],
                ]},
            ]
            return {"settings": {"list": [["timber", 4, 8]], "machine": {"signals": {"set": sigs},
                                                                         "policies": {"set": pols}}},
                    "effort": "low"}
        return {"effort": "low"}


def test_rule7_determinism_audit_and_export_with_looping_bots(tmp_path):
    path = tmp_path / "loop_game.sqlite"
    backends = {s: LoopingBot(s) for s in SEATS}
    final = RN.play(path, SEATS, 42, backends, days=6, switches=SW)
    report = audit(path, keep_states=True)
    assert report["states"][-1] == final
    assert report["days"] == 6
    # Verify loops actually ran during the game
    loop_events = [e for evs in report["events"] for e in evs
                   if e["type"] == "policy_fired" and e["data"].get("loops")]
    assert loop_events
    # Export runs full audit + contract validation against schemas/events.schema.json
    O.export(path, tmp_path / "export")
    # Replaying day 2 identically gives identical state and events
    day1_end = report["states"][1]
    s_a, ev_a = E.play_day(day1_end, {s: {"effort": "low"} for s in SEATS})
    s_b, ev_b = E.play_day(day1_end, {s: {"effort": "low"} for s in SEATS})
    assert s_a == s_b and ev_a == ev_b


def test_rule7_deeply_nested_steps_run_iteratively_without_recursion_error():
    depth = sys.getrecursionlimit() + 100
    body = [["post", "deep_ok"]]
    for _ in range(depth):
        body = [["if", True, body]]
    state = E.open_day(game())
    # Bypass the save-time nesting limit to prove validation, type-checking, execution, scrub, and state copy are iterative.
    M.validate_action_list(body, SW, max_nodes=depth * 4)
    patch = M.validate_policies_patch(state, A1, {"set": [{"name": "deep", "when": True, "do": body}]}, max_depth=None)
    M.check_types(state, A1, {"policies": patch})
    M.apply_policies_patch(state, A1, patch)
    copied = E._copy_state_tree(state)
    copied_do = copied["seat"][A1]["auto"]["machine"]["policies"]["p1"]["do"]
    assert copied is not state and copied_do is not body
    cur = copied_do
    for _ in range(depth):
        assert cur[0][0] == "if" and cur[0][1] is True
        cur = cur[0][2]
    assert cur == [["post", "deep_ok"]]
    scrubbed = E.scrub({"settings": {"machine": {"policies": {"set": [{"do": body}]}}}})
    cur = scrubbed["settings"]["machine"]["policies"]["set"][0]["do"]
    for _ in range(depth):
        cur = cur[0][2]
    assert cur == [["post", "deep_ok"]]
    M.begin_day(state)
    d = E.Day(state)
    M.run_policies(d, {}, E._action, E._policy_list, E._policy_priority, E._policy_flag,
                   E._machine_policy_send, E._policy_message, E._post, E.resolve_seat)
    assert state["seat"][A1]["post"]["text"] == "deep_ok"
    assert fired(d.events, A1, "deep")[0]["outcome"] == "applied"


def _nested_if_body(target_depth):
    """Build a valid policy `do` list whose JSON container nesting depth is exactly `target_depth` (>= 2)."""
    if target_depth % 2 == 0:
        body = [["post", "deep_ok"]]                     # depth 2
        wraps = (target_depth - 2) // 2
    else:
        body = [["post", ["default", "deep_ok", "deep_ok"]]]  # depth 3
        wraps = (target_depth - 3) // 2
    for _ in range(wraps):
        body = [["if", True, body]]                      # +2 container levels per wrap
    return body


def test_review_fix1_program_nesting_limit_saves_at_limit_and_refuses_over_and_audits(tmp_path):
    limit = R.MAX_PROGRAM_DEPTH
    at_limit_do = _nested_if_body(limit)
    over_limit_do = _nested_if_body(limit + 1)

    # 1. Exact limit saves through E.play_day and executes on day 2 with no RecursionError
    state = game()
    state, events = save_and_run(state, A1, [{"name": "at_limit", "when": True, "do": at_limit_do}])
    assert state["seat"][A1]["post"]["text"] == "deep_ok"
    assert fired(events, A1, "at_limit")[0]["outcome"] == "applied"

    # 2. One level over limit in do, when, or computed signal is refused at save naming the policy/signal
    s_over_do, _ = E.play_day(game(), {A1: machine([], [{"name": "too_deep", "when": True, "do": over_limit_do}])})
    logs = [r["text"] for r in s_over_do["log"][A1] if "refused machine" in r["text"]]
    assert len(logs) == 1
    assert "policy 'too_deep'" in logs[0] and str(limit) in logs[0]

    expr_over = True
    for _ in range(limit + 1):
        expr_over = ["not", expr_over]
    s_over_when, _ = E.play_day(game(), {A1: machine([], [{"name": "deep_when", "when": expr_over, "do": [["post", "x"]]}])})
    logs_w = [r["text"] for r in s_over_when["log"][A1] if "refused machine" in r["text"]]
    assert len(logs_w) == 1 and "policy 'deep_when'" in logs_w[0]

    s_over_sig, _ = E.play_day(game(), {A1: machine([{"name": "deep_sig", "kind": "computed", "expr": expr_over}])})
    logs_s = [r["text"] for r in s_over_sig["log"][A1] if "refused machine" in r["text"]]
    assert len(logs_s) == 1 and "computed signal 'deep_sig'" in logs_s[0]

    # 3. Full runner + audit + observer export at the exact nesting limit: no RecursionError anywhere
    class DeepBot(B.Bot):
        def decide(self, st):
            if st["day"] == 1:
                return {"settings": {"machine": {"policies": {"set": [
                    {"name": "at_limit", "when": True, "do": at_limit_do},
                ]}}}, "effort": "low"}
            return {"effort": "low"}

    path = tmp_path / "deep_limit.sqlite"
    backends = {s: (DeepBot(s) if s == A1 else B.Idle(s)) for s in SEATS}
    final = RN.play(path, SEATS, 11, backends, days=3, switches=SW)
    assert final["seat"][A1]["post"]["text"] == "deep_ok"
    report = audit(path, keep_states=True)
    assert report["days"] == 3
    exp = O.export(path, tmp_path / "export")
    assert exp["days"] == 3


@pytest.mark.parametrize("write_step", [
    ["set_signal", "flag_s", True],
    ["add_signal", "cnt_s", 1],
    ["pulse", "pulse_s"],
    ["clear_signal", "flag_s"],
])
@pytest.mark.parametrize("branch", ["do", "else"])
def test_review_fix2_signal_write_after_return_refused_at_save(write_step, branch):
    sigs = [
        {"name": "flag_s", "kind": "latch"},
        {"name": "cnt_s", "kind": "counter"},
        {"name": "pulse_s", "kind": "pulse"},
    ]
    if branch == "do":
        pol = {"name": "bad_ret_write", "when": True, "do": [["return"], write_step]}
    else:
        pol = {"name": "bad_ret_write", "when": False, "do": [["post", "ok"]], "else": [["return"], write_step]}
    state, _ = E.play_day(game(), {A1: machine(sigs, [pol])})
    logs = [r["text"] for r in state["log"][A1] if "refused machine" in r["text"]]
    assert len(logs) == 1
    assert "policy 'bad_ret_write'" in logs[0]
    assert f"{branch} step 1" in logs[0]
    assert "return" in logs[0]


def test_review_fix2_signal_write_before_return_allowed_and_manual_documents_settle():
    sigs = [{"name": "flag_s", "kind": "latch"}]
    pol = {"name": "ok_write_then_ret", "when": True, "do": [
        ["set_signal", "flag_s", True],
        ["return"],
        ["post", "skipped"],
    ]}
    state, _ = save_and_run(game(), A1, [pol], signals=sigs)
    assert M.resolve_signal(state, A1, "flag_s")[1]["value"] is True
    assert state["seat"][A1]["post"]["text"] == ""

    # Manual's HOW THE ENGINE RUNS PROGRAMS states signal writes take effect in the settle before steps run
    man = W.manual(SW)
    section = " ".join(man.split("HOW THE ENGINE RUNS PROGRAMS.", 1)[1].split("PROBLEMS.", 1)[0].split())   # the manual wraps lines
    assert "during settling, before its steps run" in section
    assert "return" in section


# ---------------------------------------------------------------- Rule 8: policy + step path in save refusals

def test_rule8_save_refusal_names_policy_id_and_exact_step_path():
    state = game()
    # Save two valid policies first so the third gets engine ID p3
    state, _ = E.play_day(state, {A1: machine([], [
        {"name": "first", "when": True, "do": [["post", "1"]]},
        {"name": "second", "when": True, "do": [["post", "2"]]},
    ])})
    # Third policy has a bad step at do step 0, for body step 1
    bad_val = {"name": "third", "when": True, "do": [
        ["for", "i", ["range", 3], [
            ["post", "ok"],
            ["give", A2, "bread", ["var", "unset"]],
        ]],
    ]}
    s_val, _ = E.play_day(state, {A1: machine([], [bad_val])})
    msg = next(r["text"] for r in s_val["log"][A1] if "refused machine" in r["text"])
    assert "policy 'third'" in msg and "do step 0, for body step 1" in msg

    # Type error in unnamed third policy (engine ID p3) at do step 0, for body step 1
    bad_type = {"when": True, "do": [
        ["for", "b", ["buildings", "house"], [
            ["post", "ok"],
            ["give", A2, "bread", ["var", "b"]],
        ]],
    ]}
    s_type, _ = E.play_day(state, {A1: machine([], [bad_type])})
    msg2 = next(r["text"] for r in s_type["log"][A1] if "refused machine" in r["text"])
    assert "policy 'p3'" in msg2 and "do step 0, for body step 1" in msg2


# ---------------------------------------------------------------- Rule 9: history and wake display

def test_rule9_history_and_wake_show_loop_passes_and_end_reason():
    state = game()
    state["seat"][A1]["stock"]["timber"] = 100
    state["seat"][A1]["coin"] = 100
    pol = {"name": "house_loop", "when": True, "do": [
        ["for", "i", ["range", 10], [["try", [["build", "house"]]]]],
    ]}
    state, _ = save_and_run(state, A1, [pol])
    m = state["seat"][A1]["auto"]["machine"]
    h = m["history"]["p1"][-1]
    assert h["loops"] == [{
        "path": "do[0]",
        "kind": "for",
        "passes": 6,
        "ended": "actions",
        "ended_step": "do[0].for.body[0].try.body[0]",
    }]
    opened = E.open_day(state)
    wake = W.render(opened, A1)
    assert "for do[0]: 6 passes, ended by actions" in wake.prompt
    # Verify span matches rendered line (same check audit.py performs)
    a, b = wake.spans[f"mpolicy:{A1}:p1"]
    rendered_line = wake.prompt.encode("utf-8")[a:b].decode("utf-8")
    assert rendered_line == W.machine_policy_line(opened, A1, "p1")
    assert "6 passes, ended by actions" in rendered_line


# ---------------------------------------------------------------- Rule 10: manual coverage

def test_rule10_manual_documents_program_steps_in_the_language():
    text = W.manual(SW)
    lang_idx = text.index("THE LANGUAGE.")
    examples_idx = text.index("EXAMPLES.")
    lang_body = text[lang_idx:examples_idx]
    for token in ('["if",', '["for",', '["while",', '["let",', '["try",', '["break"]', '["return"]', '["var",',
                  '["range",', '["buildings",', '["orders",', '["agents",', '["listings",'):
        assert token in lang_body, token
    # Ensure no-sleep manual also renders without assertion error
    no_sleep_text = W.manual(PRESETS["machines_awake"])
    assert '["for",' in no_sleep_text
    assert W.json.dumps(W.MANUAL_EXAMPLES["house_starts"]) in no_sleep_text
