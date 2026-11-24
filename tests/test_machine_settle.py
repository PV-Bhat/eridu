"""Ninth-round causality, writer conflicts, queue contention and wake display."""

import pytest

from eridu import engine as E, machine as M, wake
from tests.test_sol_review3_fixes import SEATS, game, machine
from tools.run_game import PRESETS


def policy(name, when, *steps, otherwise=()):
    return {"name": name, "when": when, "do": list(steps), "else": list(otherwise)}


def test_agent_ids_keep_the_machine_edit_and_report_engine_ids():
    a, b = SEATS[:2]
    signals = [
        {"id": "low_bread", "kind": "latch"},
        {"id": "s99", "name": "ping", "kind": "pulse"},
    ]
    policies = [
        {"id": "staff_order", "do": [["post", "staff policy ran"]]},
        {"id": "p99", "name": "share_bread", "do": [["give", b, "bread", 1]]},
        {"id": "p3", "do": [["post", "third policy"]]},
    ]
    state, _ = E.play_day(game(), {a: machine(signals, policies)})
    opened = E.open_day(state)
    prompt = wake.render(opened, a).prompt
    for kind, name, key in (("signal", "low_bread", "s1"), ("signal", "ping", "s2"),
                            ("policy", "staff_order", "p1"), ("policy", "share_bread", "p2"), ("policy", "p3", "p3")):
        assert f"{kind} {name} uses engine ID {key}" in prompt
        resolve = M.resolve_signal if kind == "signal" else M.resolve_policy
        assert resolve(opened, a, name)[0] == key
    assert "refused machine" not in prompt
    state, events = E.resolve_day(opened, {a: machine(
        [{"id": "s1", "name": "renamed_signal", "kind": "latch"}],
        [{"id": "p1", "name": "renamed_policy", "do": [["post", "updated policy"]]}],
    )})
    assert any(e["type"] == "policy_fired" and e["data"]["name"] == "share_bread"
               and e["data"]["outcome"] == "applied" for e in events)
    opened = E.open_day(state)
    for key, name, resolve in (("s1", "renamed_signal", M.resolve_signal), ("p1", "renamed_policy", M.resolve_policy)):
        resolved, record = resolve(opened, a, name)
        assert resolved == key and record["version"] == 2


def test_wake_and_catalog_show_yesterdays_settled_signals():
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {a: machine([
        {"name": "alert", "kind": "latch"}, {"name": "ping", "kind": "pulse"},
    ])})
    state, _ = E.play_day(state, {})
    state, _ = E.play_day(state, {a: {"settings": {"machine": {"write": [
        {"signal": "alert", "op": "set", "value": True}, {"signal": "ping", "op": "pulse"},
    ]}}}})
    opened = E.open_day(state)
    own = wake.render(opened, a).prompt
    catalog = wake.render(opened, b).prompt
    assert "signal s1 (alert) [latch v1] = true; prev=false; ROSE" in own
    assert "signal s2 (ping) [pulse v1] = true; prev=false; ROSE" in own
    assert f"{a}/s1 (alert) [latch v1] = true ROSE; prev=false" in catalog
    assert f"{a}/s2 (ping) [pulse v1] = true ROSE; prev=false" in catalog
    pulse = M.resolve_signal(opened, a, "ping")[1]
    assert pulse["value"] is False and pulse["prev_value"] is True and pulse["rose"] is False
    state, _ = E.resolve_day(opened, {})
    catalog = wake.render(E.open_day(state), b).prompt
    assert f"{a}/s2 (ping) [pulse v1] = false; prev=true" in catalog


@pytest.mark.parametrize("level_args,bricks,expected", [
    ([], 1, False), ([], 2, True), ([2], 5, False), ([2], 6, True),
])
def test_guild_hall_affordability_settles(level_args, bricks, expected):
    seat = SEATS[0]
    state = E.new_state(SEATS, 5, days=5, switches=PRESETS["guild_halls"])
    expr = ["can_afford", "guild hall", *level_args]
    state, _ = E.play_day(state, {seat: machine(
        [{"name": "hall_affordable", "kind": "computed", "expr": expr}],
        [policy("check_hall", expr, ["post", "affordable"], otherwise=[["post", "unaffordable"]])],
    )})
    state["seat"][seat]["stock"]["bricks"] = bricks
    state, events = E.play_day(state, {})

    assert state["day"] == 2 and "today" not in state
    signal = M.resolve_signal(state, seat, "hall_affordable")[1]
    assert signal["value"] is expected and not signal["broken"]
    fired, = [e["data"] for e in events if e["type"] == "policy_fired" and e["seat"] == seat]
    assert fired["name"] == "check_hall"
    assert fired["branch"] == ("do" if expected else "else")
    assert fired["outcome"] == "applied"


@pytest.mark.parametrize("ref", ["low_bread", "s1"])
@pytest.mark.parametrize("pending", [True, False])
def test_wake_policy_wakes_on_own_machine_signal_rise(ref, pending):
    seat = SEATS[0]
    state = game()
    patch = machine([{"name": "low_bread", "kind": "computed", "expr": ["<", ["stock", "bread"], 5]}])
    if not pending:
        state, _ = E.play_day(state, {seat: patch})
    reply = patch if pending else {"settings": {}}
    reply["settings"]["wake_policy"] = {"signals": [ref], "from": []}
    reply["sleep"] = {"until": "wake_policy"}
    state, _ = E.play_day(state, {seat: reply})

    if pending:
        state, _ = E.play_day(state, {})
    state["seat"][seat]["stock"]["bread"] = 4
    opened = E.open_day(state)
    assert seat not in opened["today"]["awake"]
    state, events = E.resolve_day(opened, {})
    rise = next(e for e in events if e["type"] == "signal_evaluated" and e["seat"] == seat)
    assert rise["data"]["rose"]

    opened = E.open_day(state)
    assert seat in opened["today"]["awake"]
    wake_event = next(e for e in opened["today"]["events"] if e["type"] == "wake_gate" and e["seat"] == seat)
    assert wake_event["data"] == {"woke": True, "cause": f"wake_policy:signal:{seat}/s1"}
    assert wake_event["cause_eid"] == rise["eid"]


@pytest.mark.parametrize("edit,ref,accepted", [
    ("remove", "old", False), ("remove", "s1", False), ("rename", "old", False),
    ("rename", "new", True), ("rename", "s1", True),
])
def test_wake_policy_uses_projected_signals(edit, ref, accepted):
    seat = SEATS[0]
    state, _ = E.play_day(game(), {seat: machine([{"name": "old", "kind": "latch"}])})
    patch = {"remove": ["old"]} if edit == "remove" else {
        "set": [{"id": "s1", "name": "new", "kind": "latch"}],
    }
    settings = {"machine": {"signals": patch}, "wake_policy": {"signals": [ref]}}
    state, events = E.play_day(state, {seat: {"settings": settings}})
    refused = [e for e in events if e["type"] == "settings_changed" and e["data"]["which"] == "wake_policy"]
    assert bool(refused) is not accepted
    opened = E.open_day(state)
    assert M.resolve_signal(opened, seat, "old")[0] is None
    assert M.resolve_signal(opened, seat, "new")[0] == ("s1" if edit == "rename" else None)
    if accepted:
        assert opened["seat"][seat]["auto"]["wake_policy"]["signals"] == [ref]
    else:
        assert refused[0]["data"]["accepted"] is False


def test_positive_loop_uses_least_fixed_point_and_final_else():
    a, b = SEATS[:2]
    pulse = [{"kind": "pulse", "name": "on"}]
    state, _ = E.play_day(game(), {
        a: machine(pulse, [policy("echo", ["sig", b, "on"], ["pulse", "on"], otherwise=[["post", "off"]])]),
        b: machine(pulse, [policy("echo", ["sig", a, "on"], ["pulse", "on"])]),
    })
    state, first = E.play_day(state, {})
    assert all(M.resolve_signal(state, s, "on")[1]["value"] is False for s in (a, b))
    assert [e["data"]["branch"] for e in first if e["type"] == "policy_fired"] == ["else"]
    state, second = E.play_day(state, {b: {"settings": {"machine": {"write": [{"signal": "on", "op": "pulse"}]}}}})
    assert all(M.resolve_signal(state, s, "on")[1]["value"] is True for s in (a, b))
    assert sorted((e["seat"], e["data"]["branch"]) for e in second if e["type"] == "policy_fired") == [(a, "do"), (b, "do")]
    writes = {s: [e["data"] for e in second if e["type"] == "signal_written" and e["seat"] == s] for s in (a, b)}
    assert all(len(ws) == 1 and ws[0]["op"] == "pulse" and ws[0]["new_value"] is True for ws in writes.values())
    assert writes[b][0]["writer_kind"] == "manual" and len(writes[b][0]["writers"]) == 1


def test_positive_loop_keeps_true_compute_at_its_budget_limit(monkeypatch):
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {
        a: machine([{"name": "a", "kind": "computed", "expr": ["or", ["sig", f"{b}/b"], True]}]),
        b: machine([{"name": "b", "kind": "computed", "expr": ["sig", f"{a}/a"]}]),
    })
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", 5 * len(SEATS))
    state, events = E.play_day(state, {})

    for seat, name in ((a, "a"), (b, "b")):
        sig = M.resolve_signal(state, seat, name)[1]
        assert sig["value"] is True and not sig["broken"]
        assert not state["seat"][seat]["auto"]["machine"]["budget_hit"]
    evaluated = [(e["seat"], e["data"]["eval_nodes"]) for e in events if e["type"] == "signal_evaluated"]
    assert evaluated == [(a, 5), (b, 3)]


@pytest.mark.parametrize("initial,verb,first,second,reason", [
    (0, "set_signal", 5, 9, "conflicting writes"),
    (M.INT_BOUND, "add_signal", 1, 1, "counter exceeds safe integer bound"),
])
@pytest.mark.parametrize("bread", [0, 5])
def test_refused_signal_write_stops_queued_gift(initial, verb, first, second, reason, bread):
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {a: machine([{"name": "x", "kind": "counter", "initial": initial}], [
        policy("first", True, [verb, "x", first]),
        policy("second", True, [verb, "x", second], ["give", b, "bread", 5]),
    ])})
    state["seat"][a]["stock"]["bread"] = bread
    state, events = E.play_day(state, {})

    assert M.resolve_signal(state, a, "x")[1]["value"] == initial
    assert not any(e["type"] == "resource_flow" and e["phase"] == "policies"
                   and e["data"]["cause"] == "give" for e in events)
    fired = {e["data"]["name"]: e["data"] for e in events if e["type"] == "policy_fired"}
    assert set(fired) == {"first", "second"}
    for data in fired.values():
        assert (data["outcome"], data["failed_step"], data["steps_ok"]) == ("refused", 0, 0)
        assert data["reason"].startswith(reason)


@pytest.mark.parametrize("initial,verb,first,second,reason", [
    (0, "set_signal", 5, 9, "conflicting writes"),
    (M.INT_BOUND, "add_signal", 1, 1, "counter exceeds safe integer bound"),
])
@pytest.mark.parametrize("pulse", ["aaa_done", "zzz_done"])
def test_conflicting_or_overflowing_write_keeps_other_valid_writes_and_stops_later_queue(
    initial, verb, first, second, reason, pulse,
):
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {
        a: machine([
            {"name": "counter", "kind": "counter", "initial": initial}, {"name": pulse, "kind": "pulse"},
        ], [
            policy("first", True, [verb, "counter", first]),
            policy("second", False, ["post", "unused"],
                 otherwise=[[verb, "counter", second], ["pulse", pulse], ["post", "should not post"]]),
        ]),
        b: machine([{"name": "seen", "kind": "computed", "expr": ["sig", a, pulse]}],
                   [policy("follow", ["sig", "seen"], ["post", "saw pulse"])]),
    })
    state, events = E.play_day(state, {})

    assert M.resolve_signal(state, a, "counter")[1]["value"] == initial
    assert M.resolve_signal(state, a, pulse)[1]["value"] is True
    assert M.resolve_signal(state, b, "seen")[1]["value"] is True
    assert state["seat"][a]["post"]["text"] == ""
    assert state["seat"][b]["post"]["text"] == "saw pulse"
    fired = {e["data"]["name"]: e["data"] for e in events if e["type"] == "policy_fired"}
    assert set(fired) == {"first", "second", "follow"}
    assert (fired["first"]["outcome"], fired["first"]["failed_step"], fired["first"]["steps_ok"]) == ("refused", 0, 0)
    assert (fired["second"]["outcome"], fired["second"]["failed_step"], fired["second"]["steps_ok"]) == ("partial", 0, 1)
    assert fired["second"]["reason"].startswith(reason)
    assert fired["second"]["eval_nodes"] == 5


def test_opposite_write_orders_and_helper_pulse_loop_save_and_settle():
    a, b = SEATS[:2]
    # (a) Single policy whose do/else flip two latches in opposite orders (review example 1).
    state, _ = E.play_day(game(), {a: machine(
        [{"name": "surplus", "kind": "latch"}, {"name": "deficit", "kind": "latch"}],
        [policy("balance", [">=", ["stock", "bread"], 10],
              ["set_signal", "surplus", True], ["set_signal", "deficit", False],
              otherwise=[["set_signal", "deficit", True], ["set_signal", "surplus", False]])],
    )})
    assert not any("same-day loop" in r["text"] for r in state["log"][a])
    state["seat"][a]["stock"]["bread"] = 12
    state, _ = E.play_day(state, {})
    assert (M.resolve_signal(state, a, "surplus")[1]["value"],
            M.resolve_signal(state, a, "deficit")[1]["value"]) == (True, False)
    state["seat"][a]["stock"]["bread"] = 4
    state, _ = E.play_day(state, {})
    assert (M.resolve_signal(state, a, "surplus")[1]["value"],
            M.resolve_signal(state, a, "deficit")[1]["value"]) == (False, True)

    # (b) Two policies writing A, B and B, A; (c) single policy writing A, B, A.
    state, _ = E.play_day(game(), {
        a: machine(
            [{"name": "x", "kind": "counter"}, {"name": "y", "kind": "counter"}],
            [policy("first", True, ["set_signal", "x", 1], ["set_signal", "y", 2]),
             policy("second", True, ["set_signal", "y", 3], ["set_signal", "x", 4])],
        ),
        b: machine(
            [{"name": "c", "kind": "counter"}, {"name": "p", "kind": "pulse"}],
            [policy("aba", True, ["add_signal", "c", 1], ["pulse", "p"], ["add_signal", "c", 2])],
        ),
    })
    assert not any("same-day loop" in r["text"] or "refused machine" in r["text"]
                   for s in (a, b) for r in state["log"][s])
    state, events = E.play_day(state, {})
    assert (M.resolve_signal(state, a, "x")[1]["value"], M.resolve_signal(state, a, "y")[1]["value"]) == (0, 0)
    assert (M.resolve_signal(state, b, "c")[1]["value"], M.resolve_signal(state, b, "p")[1]["value"]) == (3, True)
    fired_a = {e["data"]["name"]: e["data"] for e in events if e["type"] == "policy_fired" and e["seat"] == a}
    assert set(fired_a) == {"first", "second"}
    assert all((d["outcome"], d["failed_step"], d["steps_ok"]) == ("refused", 0, 0) for d in fired_a.values())

    # (d) Positive pulse loop with a helper pulse listed before the loop pulse.
    state, _ = E.play_day(game(), {
        a: machine([{"name": "loop", "kind": "pulse"}, {"name": "helper", "kind": "pulse"}],
                   [policy("echo", ["sig", b, "loop"], ["pulse", "helper"], ["pulse", "loop"])]),
        b: machine([{"name": "loop", "kind": "pulse"}],
                   [policy("echo", ["sig", a, "loop"], ["pulse", "loop"])]),
    })
    assert not any("same-day loop" in r["text"] for s in (a, b) for r in state["log"][s])
    state, _ = E.play_day(state, {})
    assert (M.resolve_signal(state, a, "loop")[1]["value"], M.resolve_signal(state, a, "helper")[1]["value"]) == (False, False)
    state, _ = E.play_day(state, {b: {"settings": {"machine": {"write": [{"signal": "loop", "op": "pulse"}]}}}})
    assert (M.resolve_signal(state, a, "loop")[1]["value"], M.resolve_signal(state, a, "helper")[1]["value"]) == (True, True)


@pytest.mark.parametrize("bad_step,expected_reason", [
    (["set_signal", "missing", True], "unknown signal"),
    # A literal 123 is refused at save (static types); a value that is an integer only on day 2 fails at run time.
    (["set_signal", "flag", ["if", ["==", ["day"], 2], 123, True]], "invalid latch write"),
    (["add_signal", "cnt", ["//", 1, 0]], "division by zero"),
])
def test_local_write_error_stops_later_writes_and_queued_steps(bad_step, expected_reason):
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine(
        [{"name": "before", "kind": "pulse"}, {"name": "after", "kind": "pulse"},
         {"name": "flag", "kind": "latch"}, {"name": "cnt", "kind": "counter"},
         {"name": "comp", "kind": "computed", "expr": True}],
        [policy("mixed", True, ["pulse", "before"], bad_step, ["pulse", "after"], ["post", "should not post"])],
    )})
    state, events = E.play_day(state, {})
    assert M.resolve_signal(state, a, "before")[1]["value"] is True
    assert M.resolve_signal(state, a, "after")[1]["value"] is False
    assert state["seat"][a]["post"]["text"] == ""
    fired, = [e["data"] for e in events if e["type"] == "policy_fired" and e["seat"] == a]
    assert (fired["outcome"], fired["failed_step"], fired["steps_ok"]) == ("partial", 1, 1)
    assert expected_reason in fired["reason"]


def test_writing_a_computed_signal_is_refused_at_save():
    """The type check refuses a write to a computed signal at save (it used to fail at run time)."""
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine(
        [{"name": "comp", "kind": "computed", "expr": True}],
        [policy("write_comp", True, ["set_signal", "comp", True])],
    )})
    assert any("refused machine" in r["text"] and "comp" in r["text"] for r in state["log"][a])
    assert M.resolve_policy(state, a, "write_comp")[0] is None


def test_engine_id_shaped_names_rejected_and_unused_engine_ids_not_copied():
    a, b = SEATS[:2]
    # Review example 2: Agent-1 sends {"id": "s2"} -> gets s1 with name "s1", not "s2".
    state = E.new_state(SEATS, 5, days=8, switches=PRESETS["machines"])
    state, _ = E.play_day(state, {a: machine([{"id": "s2", "kind": "latch", "initial": True}])})
    opened = E.open_day(state)
    assert M.resolve_signal(opened, a, "s1")[1]["name"] == "s1"
    assert M.resolve_signal(opened, a, "s2")[0] is None

    state, _ = E.resolve_day(opened, {b: machine([{"name": "watch", "kind": "computed", "expr": ["sig", a, "s1"]}])})
    state, _ = E.play_day(state, {a: machine([{"name": "need_bread", "kind": "latch"}])})
    # Editing s1 afterwards succeeds with no collision, and b's watch keeps reading s1 after s2 activates.
    state, _ = E.play_day(state, {a: machine([{"id": "s1", "kind": "latch", "initial": False}])})
    assert M.resolve_signal(state, a, "s2")[1]["name"] == "need_bread"
    assert M.resolve_signal(state, b, "watch")[1]["value"] is True
    assert not any("refused machine" in r["text"] for r in state["log"][a])

    opened = E.open_day(state)
    assert M.resolve_signal(opened, a, "s1")[1]["version"] == 2

    # Sending [{"id": "p2"}, {"id": "p1"}] in one patch creates p1 and p2 cleanly without collision.
    state, _ = E.resolve_day(opened, {a: machine(policies=[
        {"id": "p2", "do": [["post", "first"]]},
        {"id": "p1", "do": [["post", "second"]]},
    ])})
    assert not any("refused machine" in r["text"] for r in state["log"][a])
    opened = E.open_day(state)
    assert set(opened["seat"][a]["auto"]["machine"]["policies"]) == {"p1", "p2"}
    assert opened["seat"][a]["auto"]["machine"]["policies"]["p1"]["name"] == "p1"
    assert opened["seat"][a]["auto"]["machine"]["policies"]["p2"]["name"] == "p2"

    # Explicit engine-ID-shaped names are refused for both signals and policies (create and rename).
    # ({"name": "s1"} and {"name": "p1"} are not here: s1 and p1 are named "s1" and "p1", so those are edits.)
    for bad in ({"name": "s9", "kind": "latch"}, {"id": "s1", "name": "s2", "kind": "latch"}):
        with pytest.raises(M.InvalidMachine, match="reserved for engine IDs"):
            M.validate_signal_patch(opened, a, {"set": [bad]})
    for bad in ({"name": "p9", "do": [["post", "x"]]}, {"id": "p1", "name": "p2", "do": [["post", "x"]]}):
        with pytest.raises(M.InvalidMachine, match="reserved for engine IDs"):
            M.validate_policies_patch(opened, a, {"set": [bad]})

    # Creating a new item whose assigned ID already appears as another item's name is refused.
    opened["seat"][a]["auto"]["machine"]["signals"]["s1"]["name"] = "s3"
    with pytest.raises(M.InvalidMachine, match="collides with existing signal s1"):
        M.validate_signal_patch(opened, a, {"set": [{"name": "fresh_sig", "kind": "latch"}]})
    opened["seat"][a]["auto"]["machine"]["policies"]["p1"]["name"] = "p3"
    with pytest.raises(M.InvalidMachine, match="collides with existing policy p1"):
        M.validate_policies_patch(opened, a, {"set": [{"name": "fresh_policy", "do": [["post", "x"]]}]})


def test_updating_and_renaming_by_agent_supplied_name_in_id():
    a = SEATS[0]
    # Review example 3: create deliver_bread via id, then update and rename via id -> updates p1 in place.
    state = E.new_state(SEATS, 5, days=7, switches=PRESETS["machines"])
    state, _ = E.play_day(state, {a: machine(
        [{"id": "low_bread", "kind": "latch", "initial": True}, {"name": "other_sig", "kind": "latch"}],
        [{"id": "deliver_bread", "do": [["deliver", ["first_order", "bread"], "bread", 2]]},
         {"name": "other_policy", "do": [["post", "other"]]}],
    )})
    state, _ = E.play_day(state, {})
    assert M.resolve_policy(state, a, "deliver_bread")[0] == "p1"
    assert M.resolve_signal(state, a, "low_bread")[0] == "s1"

    # Update and rename both policy and signal using their agent-supplied names in "id".
    state, _ = E.play_day(state, {a: machine(
        [{"id": "low_bread", "name": "low_bread_v2", "kind": "latch", "initial": False}],
        [{"id": "deliver_bread", "name": "deliver_bread_v2",
          "do": [["deliver", ["first_order", "bread"], "bread", 4]]}],
    )})
    state["seat"][a]["stock"]["bread"] = 10
    state, events = E.play_day(state, {})
    m = state["seat"][a]["auto"]["machine"]
    assert list(m["policies"]) == ["p1", "p2"]
    assert m["policy_order"] == ["p1", "p2"]
    assert (m["policies"]["p1"]["name"], m["policies"]["p1"]["version"]) == ("deliver_bread_v2", 2)
    assert list(m["signals"]) == ["s1", "s2"]
    assert (m["signals"]["s1"]["name"], m["signals"]["s1"]["version"], m["signals"]["s1"]["value"]) == (
        "low_bread_v2", 2, True,
    )
    deliveries = [e["data"]["qty"] for e in events if e["type"] == "commission_progressed" and e["seat"] == a]
    assert deliveries == [4]

    # Updating in place without a new "name" keeps the existing name and does not create a second item.
    state, _ = E.play_day(state, {a: machine(
        policies=[{"id": "deliver_bread_v2", "do": [["deliver", ["first_order", "bread"], "bread", 3]]}],
    )})
    opened = E.open_day(state)
    m = opened["seat"][a]["auto"]["machine"]
    assert list(m["policies"]) == ["p1", "p2"]
    assert (m["policies"]["p1"]["name"], m["policies"]["p1"]["version"]) == ("deliver_bread_v2", 3)

    # Renaming onto another live item's name still hits the normal collision check.
    with pytest.raises(M.InvalidMachine, match="collides with existing policy p2"):
        M.validate_policies_patch(opened, a, {"set": [
            {"id": "deliver_bread_v2", "name": "other_policy", "do": [["post", "x"]]},
        ]})
    with pytest.raises(M.InvalidMachine, match="collides with existing signal s2"):
        M.validate_signal_patch(opened, a, {"set": [
            {"id": "low_bread_v2", "name": "other_sig", "kind": "latch"},
        ]})


def test_successful_signal_write_allows_the_next_write():
    seat = SEATS[0]
    state, _ = E.play_day(game(), {seat: machine([
        {"name": "count", "kind": "counter"}, {"name": "aaa_done", "kind": "pulse"},
    ], [policy("both", True, ["add_signal", "count", 2], ["pulse", "aaa_done"])])})
    state, events = E.play_day(state, {})
    assert M.resolve_signal(state, seat, "count")[1]["value"] == 2
    assert M.resolve_signal(state, seat, "aaa_done")[1]["value"] is True
    fired, = [e["data"] for e in events if e["type"] == "policy_fired"]
    assert (fired["outcome"], fired["steps_ok"]) == ("applied", 2)


@pytest.mark.parametrize("op,value,expected,conflict", [("add", 1, 6, False), ("add", 2, 7, False), ("set", 5, 3, True)])
def test_all_writers_decided_before_counter_read(op, value, expected, conflict):
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {
        a: machine([{"name": "x", "kind": "counter", "initial": 3}], [
            policy("first", True, ["add_signal", "x", 1]), policy("second", True, ["add_signal", "x", 1]),
        ]),
        b: machine([{"name": "seen", "kind": "computed", "expr": ["sig", a, "x"]}]),
    })
    state, events = E.play_day(state, {a: {"settings": {"machine": {"write": [{"signal": "x", "op": op, "value": value}]}}}})
    assert [M.resolve_signal(state, s, k)[1]["value"] for s, k in ((a, "x"), (b, "seen"))] == [expected, expected]
    writes = [e["data"] for e in events if e["type"] == "signal_written"]
    conflicts = [e["data"] for e in events if e["type"] == "signal_conflict"]
    fired = [e for e in events if e["type"] == "policy_fired"]
    writers = [e["eid"] for e in fired]
    assert len(writes) == int(not conflict) and len(conflicts) == int(conflict)
    if conflict:
        assert conflicts[0]["operations"] == [["set", value], ["add", 1], ["add", 1]]
        assert conflicts[0]["writers"] == ["manual", *writers]
        assert all(e["data"]["outcome"] == "refused" and e["data"]["steps_ok"] == 0 for e in fired)
    else:
        assert (writes[0]["op"], writes[0]["old_value"], writes[0]["new_value"]) == ("add", 3, expected)
        assert writes[0]["writer_kind"] == "manual" and writes[0]["writers"] == writers
        assert all(e["data"]["outcome"] == "applied" and e["data"]["steps_ok"] == 1 for e in fired)


@pytest.mark.parametrize("delta", [-1, 1])
def test_counter_adds_check_bound_on_the_total(delta):
    seat = SEATS[0]
    state, _ = E.play_day(game(), {seat: machine([{"name": "x", "kind": "counter", "initial": M.INT_BOUND}], [
        policy("first", True, ["add_signal", "x", 1]), policy("second", True, ["add_signal", "x", delta]),
    ])})
    state, events = E.play_day(state, {})
    assert M.resolve_signal(state, seat, "x")[1]["value"] == M.INT_BOUND
    assert not any(e["type"] == "signal_conflict" for e in events)
    assert sum(e["type"] == "signal_written" for e in events) == int(delta == -1)
    fired = [e["data"] for e in events if e["type"] == "policy_fired"]
    if delta == 1:
        assert all(e["outcome"] == "refused" and "safe integer bound" in e["reason"] for e in fired)
    else:
        assert all(e["outcome"] == "applied" for e in fired)


def test_snapshot_admits_both_policies_queue_refuses_second_and_keeps_pulse():
    a, b = SEATS[:2]
    when = [">=", ["stock", "cloth"], 6]
    state, _ = E.play_day(game(), {a: machine([{"name": "done", "kind": "pulse"}], [
        policy("first", when, ["give", b, "cloth", 6]),
        policy("second", when, ["give", b, "cloth", 6], ["post", "sent"], ["pulse", "done"]),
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
def test_closing_policy_refused(expr):
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine([{"name": "on", "kind": "latch"}], [
        policy("contradiction", expr, ["set_signal", "on", True])])})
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


def test_budget_exhausts_between_computed_signal_and_policy(monkeypatch):
    a = SEATS[0]
    state, _ = E.play_day(game(), {a: machine([
        {"name": "a", "kind": "computed", "expr": True},
        {"name": "b", "kind": "computed", "expr": ["and", ["sig", "a"], True]},
    ], [policy("use_b", ["sig", "b"], ["wake"])])})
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


def test_full_daily_budget_saves_in_one_edit_and_leaves_daily_meter_free():
    seat = SEATS[0]
    state = game()
    share = M.seat_node_budget(state)
    patch = machine([{"name": "total", "kind": "computed", "expr": ["+", *([1] * (share - 2))]}])
    state, events = E.play_day(state, {seat: patch})
    installed = state["seat"][seat]["auto"]["machine"]
    assert installed["pending_patch"] and installed["nodes_used"] == 0 and not installed["budget_hit"]
    assert next(e["data"]["eval_nodes"] for e in events if e["type"] == "machine_work") > share

    state, events = E.play_day(state, {seat: patch})
    installed = state["seat"][seat]["auto"]["machine"]
    assert installed["pending_patch"] and installed["nodes_used"] == share and not installed["budget_hit"]
    evaluated = next(e["data"] for e in events if e["type"] == "signal_evaluated")
    assert evaluated["number"] == share - 2 and evaluated["eval_nodes"] == share


def test_save_keeps_daily_dependency_limit(monkeypatch):
    seat = SEATS[0]
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", 4 * len(SEATS))
    signals = [{"name": name, "kind": "computed", "expr": True} for name in ("a", "b", "c", "d", "e")]
    state, events = E.play_day(game(), {seat: machine(signals)})
    assert state["seat"][seat]["auto"]["machine"]["pending_patch"] is None
    assert any(e["type"] == "settings_changed" and not e["data"]["accepted"]
               and "signal dependencies exceed" in e["data"]["reason"] for e in events)


def test_guards_amounts_and_computed_signals_share_post_manual_stock():
    a, b = SEATS[:2]
    state, _ = E.play_day(game(), {a: machine([
        {"name": "stock", "kind": "computed", "expr": ["stock", "cloth"]},
    ], [policy("first", [">=", ["stock", "cloth"], 6], ["give", b, "cloth", 5]),
        policy("next", ["==", ["sig", "stock"], 6], ["give", b, "cloth", ["stock", "cloth"]])])})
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
        seed: machine(sig, [policy("send", True, ["pulse", "on"])]),
        relay: machine(sig, [policy("relay", ["sig", seed, "on"], ["pulse", "on"])]),
        reader: machine([], [policy("receive", ["sig", relay, "on"], ["post", "here"], otherwise=[["post", "late"]])]),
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
                                               [policy("back", guard, *do, otherwise=otherwise)])})
    reason = next(row["text"] for row in state["log"][a] if "same-day loop" in row["text"])
    assert f"{a}/back" in reason and f"{a}/{name}" in reason


def test_cross_seat_policy_edit_closing_loop_preserves_prior_machine():
    a, b = SEATS[:2]
    signal = [{"name": "on", "kind": "latch"}]
    state, _ = E.play_day(game(), {
        a: machine(signal, [policy("follow", ["sig", b, "on"], ["set_signal", "on", True])]),
        b: machine(signal, [policy("original", True, ["post", "still here"])]),
    })
    state, _ = E.play_day(state, {b: machine(policies=[
        policy("original", ["not", ["sig", a, "on"]], ["set_signal", "on", True])])})
    assert any("same-day loop" in r["text"] and f"{a}/follow" in r["text"] and f"{b}/original" in r["text"]
               for r in state["log"][b])
    state, events = E.play_day(state, {})
    assert any(e["type"] == "policy_fired" and e["seat"] == b and e["data"]["do"] == "post" for e in events)
