"""The machines preset's actions (the owner, 2026-11-24): 3 a day shared by manual actions and policies, plus 2 that
only policies can use. Older presets keep 4 shared actions."""

import pytest

from eridu import automation as A, engine as E
from tests.test_sol_review3_fixes import SEATS, machine
from tools.run_game import PRESETS

A1, A2 = SEATS[:2]
GIVE = ["give", A2, "bread", 1]


def game():
    return E.new_state(SEATS, 5, days=5, switches=PRESETS["machines"])


def fired(events, name):
    return [e["data"] for e in events if e["type"] == "policy_fired" and e["data"]["name"] == name]


def play_second_day(manual, steps):
    state = game()
    state["seat"][A1]["stock"]["bread"] = 20
    state, _ = E.play_day(state, {A1: machine([], [{"name": "gifts", "when": True, "do": [GIVE] * steps}])})
    return E.resolve_day(E.open_day(state), {A1: {"actions": [GIVE] * manual}})


def test_the_preset_has_3_shared_and_2_policy_only_actions():
    assert PRESETS["machines"]["shared_actions"] == 3 and PRESETS["machines"]["policy_actions"] == 2
    assert PRESETS["guild_halls"]["policy_actions"] == 2
    assert A.shared_actions({"switches": PRESETS["full"]}) == 4 and A.policy_actions({"switches": PRESETS["full"]}) == 0


def test_manual_actions_stop_at_3():
    state, events = play_second_day(manual=4, steps=0)
    assert any("no actions left (the allowance is 3 a day)" in r["text"] for r in state["log"][A1])


def test_policies_get_what_manual_actions_left_plus_2():
    _, events = play_second_day(manual=3, steps=3)
    data = fired(events, "gifts")[0]
    assert (data["steps_ok"], data["reason"]) == (2, "no actions left")


def test_policies_alone_get_5():
    _, events = play_second_day(manual=0, steps=6)
    data = fired(events, "gifts")[0]
    assert (data["steps_ok"], data["reason"]) == (5, "no actions left")


def test_policy_only_actions_need_machines():
    with pytest.raises(ValueError, match="policy_actions needs machines"):
        E.new_state(SEATS, 1, days=5, switches={**PRESETS["full"], "policy_actions": 2})


def test_the_manual_does_not_count_toward_the_wake_ceiling_under_machines():
    """The owner, 2026-11-24: under machines the ceilings apply to the wake alone; older presets count the manual."""
    from eridu import wake as W
    assert W.render(E.open_day(game()), A1).counts_manual is False
    older = E.open_day(E.new_state(SEATS, 5, days=5, switches=PRESETS["thrift"]))
    assert W.render(older, A1).counts_manual is True
