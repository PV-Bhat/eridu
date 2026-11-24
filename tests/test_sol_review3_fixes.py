"""Regression tests for the third E10 build review."""

import json
import sqlite3
from contextlib import closing

import pytest

from eridu import bots as B
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import AuditError, audit
from tools.run_game import PRESETS


SEATS = [f"Agent-{i}" for i in range(1, 5)]
SWITCHES = {**PRESETS["machines"], "shared_actions": 4, "policy_actions": 0}  # accounting tests written for 4 shared actions; tests/test_action_split.py tests the 3 + 2 split
META = {"model_ids": ["bot"], "model_source": "requested"}


def game():
    return E.new_state(SEATS, 5, days=5, switches=SWITCHES)


def computed(name, expr):
    return {"name": name, "kind": "computed", "initial": 0, "expr": expr}


def machine(signals=(), policies=()):
    return {"settings": {"machine": {"signals": {"set": list(signals)}, "policies": {"set": list(policies)}}}}


def sql(path, statement, *args):
    with closing(sqlite3.connect(path)) as db, db:
        return db.execute(statement, args).fetchall()


def test_1_untaken_branch_closes_possible_number_cycle_at_save():
    policy = {"name": "record", "when": True, "do": [["set_signal", "seen", ["sig", "a"]]]}
    signals = [computed("a", ["sig", "b"]), computed("b", ["if", True, ["sig", "d"], ["sig", "a"]]),
               computed("d", 4), {"name": "seen", "kind": "counter", "initial": -1}]
    state, _ = E.play_day(game(), {SEATS[0]: machine(signals, [policy])})
    refusal = next(row["text"] for row in state["log"][SEATS[0]] if "same-day loop" in row["text"])
    assert "Agent-1/a" in refusal and "Agent-1/b" in refusal
    assert 'every branch and "this_seat" candidate counts' in W.manual(state["switches"])


def test_1_selector_excluding_the_apparent_cycle_requires_literal_seats():
    seat = SEATS[0]
    pick = ["first_seat", ["==", ["this_seat"], "Agent-3"]]
    with pytest.raises(M.InvalidMachine, match="literal seat"):
        M.validate_signal_patch(game(), seat, {"set": [computed("a", ["sig", pick, "source"])]})
    expr = ["if", ["==", pick, "Agent-3"], ["sig", "Agent-3", "source"], ["sig", "Agent-4", "source"]]
    state, _ = E.play_day(game(), {
        seat: machine([computed("a", expr)]),
        "Agent-2": machine([computed("source", ["sig", "Agent-1/a"])]),
        "Agent-3": machine([computed("source", 42)]),
    })
    state, _ = E.play_day(state, {})
    a = M.resolve_signal(state, seat, "a")[1]
    assert a["value"] == 42 and not a["cycle_fallback"]


@pytest.mark.parametrize("op", ["sig", "prev", "rose", "sig_exists"])
@pytest.mark.parametrize("selector", ["first_order", "best_trader"])
def test_2_refuses_selector_returned_signal_names_on_save(op, selector):
    seat = SEATS[0]
    expr = [op, [selector, "bread"]]
    state, _ = E.play_day(game(), {seat: machine([computed("o1", 2)])})
    state, _ = E.play_day(state, {})
    state = E.open_day(state)
    assert M.evaluate(["first_order", "bread"], M.EvalContext(state, seat)) == "o1"
    assert M.resolve_signal(state, seat, "o1")[1]["value"] == 2
    hint = "Put if around the reads"
    with pytest.raises(M.InvalidMachine, match=hint):
        M.validate_signal_patch(state, seat, {"set": [computed("reader", expr)]})
    with pytest.raises(M.InvalidMachine, match=hint):
        M.validate_policies_patch(state, seat, {"set": [{"when": True, "do": [["give", "Agent-2", "bread", expr]]}]})


def test_3_refuses_cross_product_and_meters_literal_dependencies(monkeypatch):
    seat = SEATS[0]
    old_cross_product = ["sig",
                         ["if", True, "Agent-2", ["or", *(f"Owner{i}" for i in range(1000))]],
                         ["if", True, "source", ["or", *(f"Name{i}" for i in range(1000))]]]
    with pytest.raises(M.InvalidMachine, match="literal signal ID or name"):
        M.validate_signal_patch(game(), seat, {"set": [computed("many", old_cross_product)]})

    share = 12
    all_seats = ["count_seats", ["sig", ["this_seat"], "source"]]
    state, _ = E.play_day(game(), {
        s: machine([computed("source", True)] + ([computed("count", all_seats)] if s == seat else []))
        for s in SEATS
    })
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", share * len(SEATS))
    opened, ev = E.play_day(state, {})
    m = opened["seat"][seat]["auto"]["machine"]
    assert M.resolve_signal(opened, seat, "count")[1]["value"] is None
    assert m["budget_hit"]
    assert m["nodes_used"] == share == sum(e["data"].get("eval_nodes", 0) for e in ev if e["seat"] == seat)
    additional = [computed("count2", all_seats), computed("count3", all_seats)]
    with pytest.raises(M.InvalidMachine, match="signal dependencies exceed"):
        M.validate_signal_patch(opened, seat, {"set": additional})


class CrashAfterSave(Exception):
    pass


def interrupt_after_attempt(monkeypatch, match):
    """Stop after the database transaction commits a selected provider result."""
    open_db = RN._db

    class CrashConnection:
        def __init__(self, path):
            self.db = open_db(path)
            self.interrupt = False

        def __getattr__(self, name):
            return getattr(self.db, name)

        def __enter__(self):
            self.db.__enter__()
            return self

        def execute(self, statement, params=()):
            result = self.db.execute(statement, params)
            if statement.startswith("INSERT OR REPLACE INTO attempts") and match(params):
                self.interrupt = True
            return result

        def __exit__(self, *error):
            self.db.__exit__(*error)
            if self.interrupt and error[0] is None:
                raise CrashAfterSave()

    monkeypatch.setattr(RN, "_db", CrashConnection)


class LookupBot(B.Bot):
    def __init__(self, seat, request, mismatch=False):
        super().__init__(seat)
        self.request = request
        self.mismatch = mismatch
        self.calls = 0

    def __call__(self, system, prompt, keys=None):
        if self.state["day"] != 2:
            return {}, META
        self.calls += 1
        if self.calls == 1:
            return {"read": self.request}, META
        return {}, {**META, "model_ids": ["wrong"]} if self.mismatch else META


def play(path, bot, **kwargs):
    backends = {s: bot if s == bot.seat else B.Idle(s) for s in SEATS}
    return RN.play(path, SEATS, 5, backends, days=3, switches=SWITCHES, **kwargs)


def test_4_refused_lookup_outcome_survives_interruption_and_audit_checks_it(tmp_path, monkeypatch):
    path = tmp_path / "run.sqlite"
    bot = LookupBot(SEATS[0], ["Nobody"])
    with monkeypatch.context() as patch:
        interrupt_after_attempt(patch, lambda row: row[0] == 2 and row[2] == bot.seat and row[9] == 1)
        with pytest.raises(CrashAfterSave):
            play(path, bot)
    assert sql(path, "SELECT ok FROM outcomes WHERE day = 2 AND seat = ?", bot.seat) == [(1,)]
    play(path, bot)
    assert sql(path, "SELECT failed FROM aborted WHERE day = 2") == [("[]",)]
    assert RN._streaks(path, 3)[bot.seat] == 0
    audit(path)
    sql(path, "UPDATE outcomes SET ok = 0 WHERE day = 2 AND try = 1 AND seat = ?", bot.seat)
    with pytest.raises(AuditError, match="stored wake outcomes"):
        audit(path)


def test_4_pin_mismatch_with_empty_reply_stops_on_restart(tmp_path, monkeypatch):
    path = tmp_path / "run.sqlite"
    bot = LookupBot(SEATS[0], ["Agent-2"], mismatch=True)
    with monkeypatch.context() as patch:
        interrupt_after_attempt(patch, lambda row: row[-1] == "mismatch")
        with pytest.raises(CrashAfterSave):
            play(path, bot, probe=lambda _: (("bot",), "requested"))
    assert RN.stop_record(path) is None
    assert sql(path, "SELECT ok FROM outcomes WHERE day = 2 AND seat = ?", bot.seat) == [(0,)]
    with pytest.raises(RN.RunStopped, match="model pin mismatch"):
        play(path, bot, probe=lambda _: pytest.fail("recovery must stop before probing"))
    assert bot.calls == 2
    assert sql(path, "SELECT try, failed FROM aborted WHERE day = 2") == [(1, json.dumps([bot.seat]))]
    assert audit(path)["days"] == 1


def test_5_aborted_multicall_export_checks_mismatched_call_spans(tmp_path):
    path = tmp_path / "run.sqlite"
    bot = LookupBot(SEATS[0], ["Agent-2"], mismatch=True)
    with pytest.raises(RN.RunStopped):
        play(path, bot, probe=lambda _: (("bot",), "requested"))
    out = tmp_path / "export"
    O.export(path, out)
    events = [json.loads(line) for line in
              (out / "observer/events/aborted/day-002-try-1.jsonl").read_text(encoding="utf-8").splitlines()]
    calls = [e["data"]["attempt"] for e in events if e["type"] == "attempt_recorded" and e["seat"] == bot.seat]
    proofs = {e["data"]["attempt"] for e in events
              if e["type"] == "channel_delivery_checked" and e["seat"] == bot.seat}
    assert len(calls) == 2 and set(calls) == proofs
    for number in (1, 2):
        ((original,),) = sql(path, "SELECT spans FROM attempts WHERE day=2 AND seat=? AND attempt=?", bot.seat, number)
        spans = json.loads(original)
        spans[next(iter(spans))] = [0, 1]
        sql(path, "UPDATE attempts SET spans=? WHERE day=2 AND seat=? AND attempt=?", json.dumps(spans), bot.seat, number)
        with pytest.raises(AuditError, match="spans or shown items differ"):
            O.export(path, tmp_path / f"bad-{number}")
        sql(path, "UPDATE attempts SET spans=? WHERE day=2 AND seat=? AND attempt=?", original, bot.seat, number)


def test_6_action_arguments_see_one_pre_step_allowance():
    seat = SEATS[0]
    policies = [
        {"name": "difference", "when": True, "do": [
            ["give", "Agent-2", "bread", ["-", ["actions_left"], ["sig", "acts"]]]]},
        {"name": "next", "when": True, "do": [
            ["set_signal", "seen", ["sig", "acts"]]]},
    ]
    state, _ = E.play_day(game(), {seat: machine([computed("acts", ["actions_left"]),
                                                 {"name": "seen", "kind": "counter"}], policies)})
    state, events = E.play_day(state, {})
    firing = next(e["data"] for e in events if e["type"] == "policy_fired" and e["data"]["name"] == "difference")
    assert firing["reads"][-1]["value"] == 4
    assert firing["outcome"] == "refused"
    assert firing["allowance_left"] == 3
    assert not any(e["type"] == "resource_flow" and e["data"]["cause"] == "give" for e in events)
    assert M.resolve_signal(state, seat, "seen")[1]["live_value"] == 4


def test_7_policy_read_trace_links_through_live_computed_signals():
    policy = {"when": ["and", ["sig_exists", "Agent-3/off"], ["not", ["sig", "Agent-3/off"]],
                     ["not", ["sig", "leaf"]]], "do": [["list", "bread", 1]]}
    state, _ = E.play_day(game(), {
        "Agent-1": machine([computed("leaf", ["sig", "Agent-2/mid"])], [policy]),
        "Agent-2": machine([computed("mid", ["sig", "Agent-3/off"])]),
        "Agent-3": machine([{"name": "off", "kind": "latch"}]),
    })
    _, events = E.play_day(state, {})
    by_id = {e["eid"]: e for e in events if "eid" in e}
    firing = next(e for e in events if e["type"] == "policy_fired")
    exists, value, leaf_read = firing["data"]["reads"]
    assert [(exists["mode"], exists["value"]), (value["mode"], value["value"])] == [("exists", True), ("sig", False)]
    leaf = by_id[leaf_read["cause_eid"]]
    mid = by_id[leaf["data"]["reads"][0]["cause_eid"]]
    latch = by_id[mid["data"]["reads"][0]["cause_eid"]]
    assert exists["cause_eid"] == value["cause_eid"] == latch["eid"]
    assert [e["data"]["name"] for e in (leaf, mid, latch)] == ["leaf", "mid", "off"]
    assert [e["phase"] for e in (leaf, mid, latch)] == ["policies", "policies", "policies"]


def test_8_fill_and_give_trace_their_own_verb_and_request():
    policy = {"when": True, "do": [["fill", "bread", 1], ["give", "Agent-3", "timber", 1]]}
    state, _ = E.play_day(game(), {"Agent-1": machine(policies=[policy]),
                                  "Agent-2": {"messages": [{"to": "Agent-1", "text": "need bread",
                                                            "tag": {"kind": "request", "good": "bread", "number": 1}}]}})
    _, events = E.play_day(state, {})
    flows = [e["data"] for e in events if e["type"] == "resource_flow" and e["phase"] == "policies"
             and e["seat"] == "Agent-1"]
    assert [(e["verb"], e.get("request"), e["counterpart"], e["item"]) for e in flows] == [
        ("fill", "m1", "Agent-2", "bread"), ("give", None, "Agent-3", "timber")]


def test_10_malformed_lookup_with_known_seat_gets_shape_refusal(tmp_path):
    path = tmp_path / "run.sqlite"
    bot = LookupBot(SEATS[0], ["Agent-2", 123])
    state = play(path, bot)
    assert bot.calls == 1
    assert audit(path)["days"] == 3
    logs = [e["text"] for e in state["log"][bot.seat]]
    assert 'refused lookup: "read" must list one or more other agents by name (got ["Agent-2", 123])' in logs
    assert not any("not enough compute credits" in entry for entry in logs)
