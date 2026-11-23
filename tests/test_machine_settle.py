"""Ninth-round causality, writer conflicts, queue contention and wake display."""

import pytest

from eridu import engine as E, machine as M, wake
from tests.test_sol_review3_fixes import SEATS, game, machine


def rule(name, when, *steps, otherwise=()):
    return {"name": name, "when": when, "do": list(steps), "else": list(otherwise)}


def test_positive_loop_uses_least_fixed_point_and_final_else():
    a, b = SEATS[:2]
    pulse = [{"kind": "pulse", "name": "on"}]
    state, _ = E.play_day(game(), {
        a: machine(pulse, [rule("echo", ["sig", b, "on"], ["pulse", "on"], otherwise=[["post", "off"]])]),
        b: machine(pulse, [rule("echo", ["sig", a, "on"], ["pulse", "on"])]),
    })
    state, first = E.play_day(state, {})
    assert all(M.resolve_signal(state, s, "on")[1]["value"] is False for s in (a, b))
    assert [e["data"]["branch"] for e in first if e["type"] == "policy_fired"] == ["else"]
    state, second = E.play_day(state, {b: {"settings": {"machine": {"write": [{"signal": "on", "op": "pulse"}]}}}})
    assert all(M.resolve_signal(state, s, "on")[1]["value"] is True for s in (a, b))
    assert sorted((e["seat"], e["data"]["branch"]) for e in second if e["type"] == "policy_fired") == [(a, "do"), (b, "do")]
    assert len([e for e in second if e["type"] == "signal_written"]) == 2


@pytest.mark.parametrize("op,value,expected,conflict", [("add", 2, 5, False), ("set", 5, 3, True), ("add", 1, 3, True)])
def test_all_writers_decided_before_counter_read(op, value, expected, conflict):
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {
        a: machine([{"name": "x", "kind": "counter", "initial": 3}], [rule("add", True, ["add_signal", "x", 2])]),
        b: machine([{"name": "seen", "kind": "computed", "expr": ["sig", a, "x"]}]),
    })
    state, events = E.play_day(state, {a: {"settings": {"machine": {"write": [{"signal": "x", "op": op, "value": value}]}}}})
    assert [M.resolve_signal(state, s, k)[1]["value"] for s, k in ((a, "x"), (b, "seen"))] == [expected, expected]
    assert sum(e["type"] == "signal_written" for e in events) == int(not conflict)
    assert sum(e["type"] == "signal_conflict" for e in events) == int(conflict)


def test_snapshot_admits_both_rules_queue_refuses_second_and_keeps_pulse():
    a, b = SEATS[:2]
    when = [">=", ["stock", "cloth"], 6]
    state, _ = E.play_day(game(), {a: machine([{"name": "done", "kind": "pulse"}], [
        rule("first", when, ["give", b, "cloth", 6]),
        rule("second", when, ["give", b, "cloth", 6], ["post", "sent"], ["pulse", "done"]),
    ])})
    state["seat"][a]["stock"]["cloth"] = 6
    state, events = E.play_day(state, {})
    data = {e["data"]["name"]: e["data"] for e in events if e["type"] == "policy_fired"}
    assert data["first"]["outcome"] == "applied"
    assert (data["second"]["outcome"], data["second"]["allowance_left"]) == ("partial", 2)
    assert M.resolve_signal(state, a, "done")[1]["value"] is True
    assert not any(e["type"] == "post_published" for e in events)


def test_this_seat_expansion_and_filtered_cycle():
    a, b, c, absent = SEATS
    expr = ["count_seats", ["and", ["==", ["this_seat"], c], ["sig", ["this_seat"], "source"]]]
    state, _ = E.play_day(game(), {a: machine([{"name": "count", "kind": "computed", "expr": expr}]),
                                    c: machine([{"name": "source", "kind": "latch", "initial": True}])})
    opened = E.open_day(state)
    view = wake.render(opened, a, [])
    assert f"external signal {c}/s1" in view.prompt
    assert f"{absent}/source [BROKEN" not in view.prompt
    assert not any(k.startswith("msig_missing:") for k in view.spans)
    state, _ = E.resolve_day(opened, {b: machine([{"name": "source", "kind": "computed", "expr": [">", ["sig", a, "count"], 0]}])})
    assert M.resolve_signal(state, a, "count")[1]["value"] == 1
    assert any("same-day loop" in r["text"] and f"{b}/source" in r["text"] for r in state["log"][b])


@pytest.mark.parametrize("expr", [["not", ["sig", "on"]], ["rose", "on"]])
def test_closing_rule_refused(expr):
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine([{"name": "on", "kind": "latch"}], [
        rule("contradiction", expr, ["set_signal", "on", True])])})
    assert any("same-day loop" in r["text"] and "contradiction" in r["text"] for r in state["log"][a])


def test_number_loop_through_value_branch_is_refused():
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine([
        {"name": "a", "kind": "computed", "expr": ["if", True, 4, ["sig", "b"]]},
        {"name": "b", "kind": "computed", "expr": ["sig", "a"]}])})
    assert any("same-day loop" in r["text"] for r in state["log"][a])


def test_saved_failure_completes_streak_before_probe(tmp_path, monkeypatch):
    from eridu import bots, runner
    from eridu.audit import audit
    from tests.test_sol_review3_fixes import CrashAfterSave, interrupt_after_attempt, play

    path = tmp_path / "streak.sqlite"
    bot = bots.Flaky(SEATS[0], {(day, "*") for day in (1, 2, 3)})
    with monkeypatch.context() as patch:
        interrupt_after_attempt(patch, lambda row: row[0] == 3 and row[2] == bot.seat and row[3] == 2)
        with pytest.raises(CrashAfterSave):
            play(path, bot)
    with pytest.raises(runner.RunStopped, match="3 days in a row"):
        play(path, bot, probe=lambda _: pytest.fail("probed after terminal failure"))
    assert audit(path)["days"] == 2


def test_budget_exhausts_between_computed_signal_and_rule(monkeypatch):
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine([
        {"name": "a", "kind": "computed", "expr": True},
        {"name": "b", "kind": "computed", "expr": ["and", ["sig", "a"], True]},
    ], [rule("use_b", ["sig", "b"], ["wake"])])})
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", 4 * len(SEATS))
    state, events = E.play_day(state, {})
    m = state["seat"][a]["auto"]["machine"]
    assert m["nodes_used"] == 4 == sum(e["data"].get("eval_nodes", 0) for e in events if e["seat"] == a)
    assert m["budget_hit"]
    assert next(e["data"]["eval_nodes"] for e in events if e["type"] == "signal_evaluated"
                and e["data"]["name"] == "a") == 2  # one graph node and one literal
    assert M.resolve_signal(state, a, "a")[1]["value"] is True
    broken = M.resolve_signal(state, a, "b")[1]
    assert broken["broken"] and "budget" in broken["error"]
    assert not any(e["type"] == "policy_fired" for e in events)
    assert any(e["type"] == "policy_evaluated" and "budget" in e["data"]["reason"] for e in events)


def test_guards_amounts_and_computed_signals_share_post_manual_stock():
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {a: machine([
        {"name": "stock", "kind": "computed", "expr": ["stock", "cloth"]},
    ], [rule("first", [">=", ["stock", "cloth"], 6], ["give", b, "cloth", 5]),
        rule("next", ["==", ["sig", "stock"], 6], ["give", b, "cloth", ["stock", "cloth"]])])})
    state["seat"][a]["stock"]["cloth"] = 8
    state, events = E.play_day(state, {a: {"actions": [["give", b, "cloth", 2]]}})
    assert M.resolve_signal(state, a, "stock")[1]["value"] == 6
    outcomes = {e["data"]["name"]: e["data"]["outcome"] for e in events if e["type"] == "policy_fired"}
    assert outcomes == {"first": "applied", "next": "refused"}
    assert state["seat"][b]["stock"]["cloth"] == 7


def test_three_seats_settle_before_earliest_queue_turn():
    state = game()
    reader, relay, *_, seed = E.seat_order(state, 2)
    sig = [{"name": "on", "kind": "pulse"}]
    state, _ = E.play_day(state, {
        seed: machine(sig, [rule("send", True, ["pulse", "on"])]),
        relay: machine(sig, [rule("relay", ["sig", seed, "on"], ["pulse", "on"])]),
        reader: machine([], [rule("receive", ["sig", relay, "on"], ["post", "here"], otherwise=[["post", "late"]])]),
    })
    state, events = E.play_day(state, {})
    firings = [e for e in events if e["type"] == "policy_fired"]
    assert [e["seat"] for e in firings] == [seed, relay, reader]
    assert all(e["data"]["branch"] == "do" for e in firings)
    assert state["seat"][reader]["post"]["text"] == "here"


@pytest.mark.parametrize("name,kind,guard,do,otherwise", [
    ("switch", "latch", ["sig", "switch"], [["clear_signal", "switch"]], []),
    ("switch", "latch", ["sig", "switch"], [["post", "on"]], [["set_signal", "switch", True]]),
    ("switch", "latch", ["if", ["sig", "switch"], True, False], [["set_signal", "switch", True]], []),
    ("count", "counter", ["==", ["+", ["sig", "count"], 1], 1], [["add_signal", "count", 1]], []),
])
def test_nonpositive_feedback_refused(name, kind, guard, do, otherwise):
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine([{"name": name, "kind": kind}],
                                               [rule("back", guard, *do, otherwise=otherwise)])})
    reason = next(row["text"] for row in state["log"][a] if "same-day loop" in row["text"])
    assert f"{a}/back" in reason and f"{a}/{name}" in reason


def test_cross_seat_rule_edit_closing_loop_preserves_prior_machine():
    a, b = SEATS[:2]
    signal = [{"name": "on", "kind": "latch"}]
    state, _ = E.play_day(game(), {
        a: machine(signal, [rule("follow", ["sig", b, "on"], ["set_signal", "on", True])]),
        b: machine(signal, [rule("original", True, ["post", "still here"])]),
    })
    state, _ = E.play_day(state, {b: machine(rules=[
        rule("original", ["not", ["sig", a, "on"]], ["set_signal", "on", True])])})
    assert any("same-day loop" in r["text"] and f"{a}/follow" in r["text"] and f"{b}/original" in r["text"]
               for r in state["log"][b])
    state, events = E.play_day(state, {})
    assert any(e["type"] == "policy_fired" and e["seat"] == b and e["data"]["do"] == "post" for e in events)
