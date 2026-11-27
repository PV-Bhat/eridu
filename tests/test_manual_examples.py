"""Every example in the machines manual saves without a refusal and does what the manual says it does."""

from eridu import engine as E, machine as M, wake as W
from tests.test_sol_review3_fixes import SEATS, game, machine

X = W.MANUAL_EXAMPLES
A1, A2, A3, A4 = SEATS


def refused(state):
    return [r["text"] for s in SEATS for r in state["log"][s] if "refused" in r["text"]]


def fired(events, name):
    return [e["data"] for e in events if e["type"] == "policy_fired" and e["data"]["name"] == name]


def test_every_example_is_in_the_manual():
    text = W.manual({**W.A.SWITCHES, "machines": True, "value_first": True, "thrift": True, "compute": True,
                     "policies": 3, "sleep": True, "tags": True, "flags": True})
    for key in ("need_cloth", "supply_a1", "bread_duty", "no_duty", "votes", "half", "fund_a2",
                "room_for_houses", "housing_starts", "house_starts",
                "failing", "wake_failing", "lost_races", "wake_races"):
        assert W.json.dumps(X[key]) in text, key


def test_one_policy_and_whole_program_save():
    state, _ = E.play_day(game(), {A1: machine([], [X["one_policy"]]),
                                   A3: {"settings": {"machine": X["whole_program"]}}})
    assert refused(state) == []


def test_supply_chain_runs_the_same_day():
    state = game()
    state["seat"][A1]["stock"]["cloth"] = 2
    state["seat"][A3]["stock"]["cloth"] = 20
    state, _ = E.play_day(state, {A1: machine([X["need_cloth"]]), A3: machine([], [X["supply_a1"]])})
    assert refused(state) == []
    state, events = E.resolve_day(E.open_day(state), {})
    assert [f["outcome"] for f in fired(events, "supply_a1")] == ["applied"]
    assert state["seat"][A1]["stock"]["cloth"] == 8


def test_a_claim_stops_the_other_agents_delivery_the_same_day():
    state = game()
    for s in (A1, A2):
        state["seat"][s]["stock"]["bread"] = 10
    deliver = ["deliver", ["first_order", "bread"], "bread", 3]
    state, _ = E.play_day(state, {
        A2: machine([X["bread_duty"]], [{"name": "my_bread", "when": ["sig", "bread_duty"], "do": [deliver]}]),
        A1: machine([], [{"name": "a1_bread", "when": ["and", ["exists", ["first_order", "bread"]], X["no_duty"]],
                          "do": [deliver]}]),
    })
    assert refused(state) == []
    state, events = E.resolve_day(E.open_day(state), {A2: {"settings": {"machine": {"write": [
        {"signal": "bread_duty", "op": "set", "value": True}]}}}})
    assert fired(events, "my_bread") and not fired(events, "a1_bread")


def test_a_vote_counts_the_latches():
    plan = {s: machine([{"name": "yes", "kind": "latch", "initial": s in (A2, A3, A4)}]) for s in SEATS}
    plan[A1] = machine([{"name": "yes", "kind": "latch"},
                        {"name": "votes", "kind": "computed", "initial": 0, "expr": X["votes"]}],
                       [{"name": "majority", "when": [">", ["sig", "votes"], X["half"]], "do": [["post", "yes"]]}])
    state, _ = E.play_day(game(), plan)
    assert refused(state) == []
    state, events = E.resolve_day(E.open_day(state), {})
    assert M.resolve_signal(state, A1, "votes")[1]["value"] == 3
    assert [f["outcome"] for f in fired(events, "majority")] == ["applied"]


def test_a_compute_request_is_answered():
    state, _ = E.play_day(game(), {A2: machine([{"name": "need_compute", "kind": "latch", "initial": True}]),
                                   A1: machine([], [X["fund_a2"]])})
    assert refused(state) == []
    state, events = E.resolve_day(E.open_day(state), {})
    assert [(f["do"], f["outcome"]) for f in fired(events, "fund_a2")] == [("compute", "applied")]


def test_group_messages_are_refused_at_save_when_groups_are_off():
    """Neon, review of fd0dc7a: the manual hides group_message when groups are off, and the save refuses it."""
    assert "group_message" not in W.manual(game()["switches"])
    state, _ = E.play_day(game(), {A1: machine([], [{"name": "g", "when": True,
                                                     "do": [["group_message", [A2, A3], "hi"]]}])})
    assert any("group messages are switched off" in r["text"] for r in state["log"][A1])


def test_wake_me_when_my_program_keeps_failing():
    """Example 7 (the owner, 2026-11-24): four refused firings yesterday turn the signal on; the wake policy wakes
    the sleeping agent at the next open."""
    gives = [{"name": f"give_{i}", "when": True, "do": [["give", A2, "furniture", 50]]} for i in range(4)]
    plan = machine([X["failing"]], gives)
    plan["settings"]["wake_policy"] = X["wake_failing"]
    plan["sleep"] = {"until": "wake_policy"}
    state, _ = E.play_day(game(), {A1: plan})
    assert refused(state) == []
    causes = []
    for _ in range(3):
        opened = E.open_day(state)
        causes.append([e["data"]["cause"] for e in opened["today"]["events"]
                       if e["type"] == "wake_gate" and e["seat"] == A1])
        state, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"] if s != A1})
    # day 2: the gives are refused; day 3: refused_all 1 is 4 > 3, so the signal rises; day 4: the wake
    assert causes == [["asleep"], ["asleep"], [f"wake_policy:signal:{A1}/s1"]]


def test_wake_me_when_my_program_keeps_losing_races():
    """Example 7's race version (the owner, 2026-11-24): Agent-2's delivery policy fills the order first, so Agent-1's
    three delivery policies find it taken; three lost races yesterday turn lost_races on and the wake policy wakes
    Agent-1. Refusals of other reasons do not count."""
    deliver = ["deliver", ["first_order", "bread"], "bread", ["order_needs", ["first_order", "bread"], "bread"]]
    when = ["exists", ["first_order", "bread"]]
    state = game()
    for s in (A1, A2):
        state["seat"][s]["stock"]["bread"] = 60
    plan = machine([X["lost_races"]], [{"name": f"deliver_{i}", "when": when, "do": [deliver]} for i in range(3)]
                   + [{"name": f"give_{i}", "when": True, "do": [["give", A2, "furniture", 50]]} for i in range(4)])
    plan["settings"]["wake_policy"] = X["wake_races"]
    plan["sleep"] = {"until": "wake_policy"}
    state, _ = E.play_day(state, {A1: plan, A2: machine([], [{"name": "a2_bread", "when": when, "do": [deliver]}])})
    assert refused(state) == []
    causes = []
    for day in (2, 3, 4):
        opened = E.open_day(state)
        opened["today"]["order"] = [A2, A1, A3, A4]
        causes.append([e["data"]["cause"] for e in opened["today"]["events"]
                       if e["type"] == "wake_gate" and e["seat"] == A1])
        state, events = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"] if s != A1})
        if day == 2:
            lost = [f for i in range(3) for f in fired(events, f"deliver_{i}")]
            assert [(f["outcome"], "needs no more bread" in f["reason"]) for f in lost] == [("refused", True)] * 3
    # day 2: A2 fills the order and A1's three deliveries are refused; day 3: 3 > 2, the signal rises; day 4: the wake
    assert causes == [["asleep"], ["asleep"], [f"wake_policy:signal:{A1}/s1"]]


def test_the_no_sleep_manual_shows_examples_without_sleep_or_wake_and_they_save():
    """The no-sleep arm (the owner, 2026-11-24): example 1 without its wake, no example 7; each example saves."""
    from tools.run_game import PRESETS
    sw = PRESETS["machines_awake"]
    text = W.manual(sw)
    for key in ("one_policy_awake", "need_cloth", "supply_a1", "bread_duty", "no_duty", "votes", "half", "fund_a2",
                "room_for_houses", "housing_starts", "house_starts"):
        assert W.json.dumps(X[key]) in text or W.json.dumps(X[key], separators=(",", ":")) in text, key
    for key in ("one_policy", "failing", "wake_failing"):
        assert W.json.dumps(X[key]) not in text and W.json.dumps(X[key], separators=(",", ":")) not in text, key
    state = E.new_state(SEATS, 5, days=5, switches=sw)
    state, _ = E.play_day(state, {A1: machine([X["need_cloth"], X["bread_duty"]], [X["one_policy_awake"], X["fund_a2"]]),
                                  A2: machine([{"name": "yes", "kind": "latch"},
                                               {"name": "votes", "kind": "computed", "expr": X["votes"]}]),
                                  A3: {"settings": {"machine": X["whole_program"]}},
                                  A4: machine([X["room_for_houses"], X["housing_starts"]],
                                              [X["supply_a1"], X["house_starts"]])})
    assert refused(state) == []


def test_house_starts_housing_ladder_example_runs():
    """E11 example 7: one for-loop policy replaces the housing ladder."""
    state = game()
    state["seat"][A1]["stock"]["timber"] = 50
    state["seat"][A1]["coin"] = 50
    state, _ = E.play_day(state, {A1: machine([X["room_for_houses"], X["housing_starts"]], [X["house_starts"]])})
    assert refused(state) == []
    state, events = E.play_day(state, {})
    f = fired(events, "house_starts")[0]
    assert f["outcome"] == "applied"
    assert f["steps_ok"] == 4
    assert f["loops"] == [{"path": "do[0]", "kind": "for", "passes": 4, "ended": "condition", "ended_step": "do[0]"}]
    houses = [b for b in state["buildings"].values() if b["owner"] == A1 and b["type"] == "house"]
    assert len(houses) == 6
