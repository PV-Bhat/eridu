"""E10, the owner's decisions of 2026-11-24 (machines only):
1. the settlement's signal list shows full lines while they fit, then every other signal by name, never cut;
2. a save is refused when a step can only get a value of the wrong type (static types);
3. a computed signal that breaks at run time wakes its sleeping owner once, at the next open."""

import tempfile
from pathlib import Path

import pytest

from eridu import bots as B
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tests.test_sol_review3_fixes import SEATS, game, machine
from tools.demo_programs import DemoProgram
from tools.run_game import PRESETS

A1, A2, A3, A4 = SEATS
CATALOG = "## Automation in the settlement\n"
WORDS = ("cloth_duty", "cloth_surplus", "construction_choice", "bread_need", "timber_reserve", "kiln_ready")


def refusals(state, seat=None):
    return [r["text"] for s in ([seat] if seat else state["seats"]) for r in state["log"][s]
            if r["text"].startswith("refused machine")]


# ---------------------------------------------------------------- 1. the signal list

def settlement(n, k, policies=2):
    """An n-agent machines game where every agent saved k signals (mixed kinds) and some policies."""
    seats = [f"Agent-{i}" for i in range(1, n + 1)]
    state = E.new_state(seats, 3, days=5, switches=PRESETS["machines"])
    plan = []
    for i in range(k):
        kind = ("computed", "latch", "counter")[i % 3]
        plan.append({"name": f"{WORDS[i % len(WORDS)]}_{i}", "kind": kind,
                     **({"expr": ["<", ["stock", "bread"], i]} if kind == "computed" else {})})
    pols = [{"name": f"rule_{j}", "when": True, "do": [["post", "hi"]]} for j in range(policies)]
    state, _ = E.play_day(state, {s: machine(plan, pols) for s in seats})
    assert refusals(state) == []
    return E.open_day(state)


def catalog_of(wake):
    return wake.prompt.split(CATALOG, 1)[1].split("\n## ", 1)[0]


def names_of(opened, seat):
    return {(s, sig["name"]) for s in opened["seats"] if s != seat
            for sig in opened["seat"][s]["auto"]["machine"]["signals"].values()}


def shown_names(text):
    """(agent, name) pairs in the section, from full lines and from name lines."""
    out = set()
    for line in text.splitlines():
        head, _, rest = line.partition(" ")
        if "/s" in head and rest.startswith("("):
            out.add((head.split("/")[0], rest[1:].split(")")[0]))
        elif ": " in line and line.startswith("Agent-"):
            owner, names = line.split(": ", 1)
            for name in names.split("; ")[0].split(", "):
                if not name.endswith(("policy", "policies")):
                    out.add((owner, name))
    return out


def test_the_machines_budget_moves_the_manual_bytes_to_the_signal_list():
    assert W.budgets(PRESETS["full"]) is W.BUDGET and W.budgets(PRESETS["thrift"]) is W.BUDGET
    mb = W.budgets(PRESETS["machines"])
    assert mb["manual"] == 0 and mb["catalog"] == W.BUDGET["catalog"] + W.BUDGET["manual"]
    assert sum(mb.values()) == sum(W.BUDGET.values()) == R.WAKE_BYTES


def test_few_agents_see_full_lines_only():
    opened = settlement(5, 12)
    wake = W.render(opened, A1)
    text = catalog_of(wake)
    # day 2: the list starts at the third of the other four agents (the daily rotation)
    assert text.splitlines()[0] == 'Details of any agent\'s signals and policies: reply {"read": ["Agent-4"]}.'
    assert sum(1 for k in wake.spans if k.startswith("msig_cat:")) == 4 * 12
    assert shown_names(text) == names_of(opened, A1)


@pytest.mark.parametrize("seat", ["Agent-1", "Agent-50"])
def test_fifty_agents_get_every_name_within_the_budget(seat):
    """At N=50, 8 signals each (names of 12 to 21 characters): some full lines, then every other name."""
    opened = settlement(50, 8)
    wake = W.render(opened, seat)
    text = catalog_of(wake)
    assert W._b(CATALOG + text) <= W.BUDGET_MACHINES["catalog"]
    assert "left out" not in text and "Automation in the settlement" not in wake.omitted
    assert shown_names(text) == names_of(opened, seat)
    full = sum(1 for k in wake.spans if k.startswith("msig_cat:"))
    assert 0 < full < 49 * 8
    assert "rule_" not in text and "has 2 policies" in text or "; 2 policies" in text


def test_names_are_never_cut_even_past_the_budget():
    opened = settlement(50, 30)
    wake = W.render(opened, A1)
    text = catalog_of(wake)
    assert W._b(CATALOG + text) > W.BUDGET_MACHINES["catalog"]          # 49 x 30 names do not fit 8,700 bytes
    assert "left out" not in text and shown_names(text) == names_of(opened, A1)
    assert not any(k.startswith("msig_cat:") for k in wake.spans)


def test_over_the_token_ceiling_full_lines_become_names_before_anything_is_trimmed(monkeypatch):
    opened = settlement(5, 40)
    world = lambda w: W.count_tokens(w.prompt.split("## Your machine\n")[0] + "## " + w.prompt.split(
        "## Your machine\n", 1)[1].split("\n## ", 1)[1])[0]
    full = W.render(opened, A1)
    monkeypatch.setitem(W.BUDGET_MACHINES, "catalog", 0)
    names_only = W.render(opened, A1)
    monkeypatch.setitem(W.BUDGET_MACHINES, "catalog", W.BUDGET["catalog"] + W.BUDGET["manual"])
    assert world(names_only) < world(full)
    monkeypatch.setattr(R, "WAKE_TOKENS", world(names_only) + W.FRAMING_TOKENS + 20)
    wake = W.render(opened, A1)
    assert world(wake) <= R.WAKE_TOKENS - W.FRAMING_TOKENS
    assert wake.omitted == full.omitted                                  # nothing else was trimmed
    assert shown_names(catalog_of(wake)) == names_of(opened, A1)


# ---------------------------------------------------------------- 2. static types at save

def save(plan, state=None):
    state, _ = E.play_day(state or game(), plan)
    return state


def test_not_of_an_integer_signal_is_refused_with_its_reason():
    state = save({A1: machine([{"name": "x", "kind": "computed", "expr": ["+", ["stock", "bread"], 1]},
                               {"name": "construction_choice", "kind": "computed", "expr": ["not", ["sig", "x"]]}])})
    assert refusals(state, A1) == ['refused machine: computed signal \'construction_choice\': not: argument 1 must be '
                                   'a boolean, but ["sig","x"] gives an integer']
    assert state["seat"][A1]["auto"]["machine"]["pending_patch"] is None    # the whole save is refused


@pytest.mark.parametrize("policy,reason", [
    ({"name": "p", "when": ["sig", "steps"], "do": [["post", "x"]]},
     "policy 'p' when: the condition must be a boolean, but [\"sig\",\"steps\"] gives an integer"),
    ({"name": "p", "when": True, "do": [["give", "Agent-2", "bread", ["first_order", "bread"]]]},
     "policy 'p' do step 0: give: argument 3 must be an integer, but [\"first_order\",\"bread\"] gives a string or null"),
    ({"name": "p", "when": True, "do": [["post", "x"]], "else": [["set_signal", "duty", 3]]},
     "policy 'p' else step 0: set_signal: argument 2 must be a boolean, but 3 gives an integer"),
    ({"name": "p", "when": [">", ["stock", ["best_trader", "cloth"]], 2], "do": [["post", "x"]]},
     None),                                           # a string or null where a string is needed: it may run
    ({"name": "p", "when": ["and", ["sig", "duty"], ["+", ["sig", "steps"], 1]], "do": [["post", "x"]]},
     "policy 'p' when: and: argument 2 must be a boolean, but [\"+\",[\"sig\",\"steps\"],1] gives an integer"),
])
def test_policy_type_errors_are_refused_with_the_step_and_types(policy, reason):
    state = save({A1: machine([{"name": "steps", "kind": "counter"}, {"name": "duty", "kind": "latch"}], [policy])})
    assert refusals(state, A1) == ([f"refused machine: {reason}"] if reason else [])


def test_another_agents_signal_is_typed_by_its_definition():
    state = save({A2: machine([{"name": "n", "kind": "computed", "expr": ["stock", "bread"]}])})
    state = save({A1: machine([{"name": "y", "kind": "computed", "expr": ["not", ["sig", "Agent-2/n"]]}])}, state)
    assert refusals(state, A1) == ['refused machine: computed signal \'y\': not: argument 1 must be a boolean, but '
                                   '["sig","Agent-2/n"] gives an integer']
    state = save({A1: machine([{"name": "y", "kind": "computed", "expr": [">", ["sig", A2, "n"], 3]}])}, state)
    assert refusals(state, A1)[1:] == []


def test_changing_a_signal_rechecks_the_agents_own_readers():
    state = save({A1: machine([{"name": "x", "kind": "latch"}], [{"name": "p", "when": ["sig", "x"],
                                                                   "do": [["post", "x"]]}])})
    assert refusals(state) == []
    state = save({A1: {"settings": {"machine": {"signals": {"set": [{"name": "x", "kind": "counter"}]}}}}}, state)
    assert refusals(state, A1) == ["refused machine: policy 'p' when: the condition must be a boolean, but "
                                   "[\"sig\",\"x\"] gives an integer (it reads a signal this save changes)"]


def test_one_refusal_names_the_first_type_error_and_counts_the_rest():
    state = save({A1: machine([{"name": "n", "kind": "counter"},
                               {"name": "a", "kind": "computed", "expr": ["not", ["sig", "n"]]},
                               {"name": "b", "kind": "computed", "expr": ["and", ["sig", "n"], True]}],
                              [{"name": "p", "when": ["sig", "n"], "do": [["post", "x"]]}])})
    assert refusals(state, A1) == ["refused machine: computed signal 'a': not: argument 1 must be a boolean, but "
                                   '["sig","n"] gives an integer (this save has 2 more type errors)']


def test_a_kind_change_rechecks_readers_through_own_computed_signals():
    state = save({A1: machine([{"name": "x", "kind": "latch"},
                               {"name": "alias", "kind": "computed", "expr": ["sig", "x"]}],
                              [{"name": "p", "when": ["sig", "alias"], "do": [["post", "x"]]}])})
    assert refusals(state) == []
    state = save({A1: {"settings": {"machine": {"signals": {"set": [{"name": "x", "kind": "counter"}]}}}}}, state)
    assert refusals(state, A1) == ["refused machine: policy 'p' when: the condition must be a boolean, but "
                                   "[\"sig\",\"alias\"] gives an integer (it reads a signal this save changes)"]


CONSERVATIVE = [
    ["if", ["sig", "flag"], 1, True],                      # branches differ: boolean or integer
    ["default", ["first_order", "bread"], 0],              # string or integer
    ["not", ["sig", "missing"]],                           # a missing signal reads as missing, never a type error
    ["not", ["sig", "Agent-3/nothing"]],
    ["not", ["prev", "count"]],                            # a computed signal's first prev is false
    ["count_seats", ["sig", ["this_seat"], "yes"]],        # any agent's signal of that name
    ["==", ["first_order", "bread"], 3],                   # == takes any two values
    ["exists", ["best_trader", "cloth"]],
    [">", ["order_needs", ["first_order", "bread"], "bread"], ["default", ["sig", "count"], 0]],
]


@pytest.mark.parametrize("expr", CONSERVATIVE)
def test_uncertain_types_are_never_refused(expr):
    state = save({A1: machine([{"name": "flag", "kind": "latch"},
                               {"name": "count", "kind": "computed", "expr": ["stock", "bread"]},
                               {"name": "probe", "kind": "computed", "expr": expr}],
                              [{"name": "p", "when": ["if", ["exists", ["sig", "probe"]], True, False],
                                "do": [["post", "x"]]}])})
    assert refusals(state) == []


def test_the_manual_examples_the_reference_bot_and_the_demo_programs_still_save():
    X = W.MANUAL_EXAMPLES
    state = save({A1: machine([X["need_cloth"], X["bread_duty"],
                               {"name": "votes", "kind": "computed", "initial": 0, "expr": X["votes"]},
                               {"name": "no_duty", "kind": "computed", "expr": X["no_duty"]},
                               {"name": "half", "kind": "computed", "expr": X["half"]}],
                              [X["one_policy"], X["supply_a1"], X["fund_a2"]]),
                  A3: {"settings": {"machine": X["whole_program"]}}})
    assert refusals(state) == []
    seats = [f"Agent-{i}" for i in range(1, 6)]
    for bot in (DemoProgram, B.StewardMachine):
        opened = E.open_day(E.new_state(seats, 1, days=20, switches=dict(PRESETS["machines"])))
        replies = {s: bot(s).decide(opened) for s in seats}
        state, _ = E.resolve_day(opened, replies)
        assert refusals(state) == [], bot.__name__
        assert all(state["seat"][s]["auto"]["machine"]["pending_patch"] for s in seats)


def test_the_type_check_is_charged_to_the_save(monkeypatch):
    plan = {A1: machine([{"name": "x", "kind": "computed", "expr": ["+", ["stock", "bread"], 1]}])}

    def work(events):
        return [e["data"]["eval_nodes"] for e in events if e["type"] == "machine_work"]

    _, with_check = E.play_day(game(), plan)
    monkeypatch.setattr(M, "check_types", lambda *a, **k: None)
    _, without = E.play_day(game(), plan)
    assert work(with_check)[0] - work(without)[0] == 4         # +, ["stock", "bread"], "bread", 1


# ---------------------------------------------------------------- 3. runtime breaks wake the owner

def gates(opened, seat):
    return [e["data"]["cause"] for e in opened["today"]["events"] if e["type"] == "wake_gate" and e["seat"] == seat]


def run(days, plans, reply=lambda seat, day: {"sleep": {"until": "wake_policy"}}):
    """Play `days` days: day 1 replies are `plans`; later, an awake agent sends `reply`. Returns per-day gate causes,
    efforts and the wakes rendered."""
    state = E.play_day(E.new_state(SEATS, 5, days=days, switches=PRESETS["machines"]), plans)[0]
    assert refusals(state) == []
    out = []
    for day in range(2, days + 1):
        opened = E.open_day(state)
        awake = opened["today"]["awake"]
        wakes = {s: W.render(opened, s) for s in awake}
        out.append({"day": day, "gates": {s: gates(opened, s) for s in SEATS}, "wakes": wakes,
                    "effort": dict(opened["today"]["effort"])})
        state, _ = E.resolve_day(opened, {s: reply(s, day) for s in awake})
    return out


def sleeper(signals, policies=(), wake_policy="keep"):
    plan = machine(signals, policies)
    plan["sleep"] = {"until": "wake_policy"}
    if wake_policy != "keep":
        plan["settings"]["wake_policy"] = wake_policy
    return plan


def test_a_runtime_break_wakes_the_sleeping_owner_once_and_the_wake_says_why():
    boom = {"name": "construction_choice", "kind": "computed", "expr": [">", ["//", 10, ["-", ["day"], 3]], 0]}
    days = run(6, {A1: sleeper([boom], wake_policy={"signals": [], "from": [], "effort": "medium"})})
    causes = {d["day"]: d["gates"][A1] for d in days}
    assert causes == {2: ["asleep"], 3: ["asleep"], 4: [f"program_error:{A1}/s1"], 5: ["asleep"], 6: ["asleep"]}
    day4 = days[2]
    assert day4["effort"][A1] == "medium"                         # the wake policy's effort
    wake = day4["wakes"][A1]
    line = "your signal construction_choice (s1) broke on day 3: //: division by zero"
    a, b = wake.spans[f"mbroke:{A1}:s1"]                          # a proved span, checked by the audit
    assert wake.prompt.encode("utf-8")[a:b].decode("utf-8") == line


def test_a_signal_that_stays_broken_wakes_only_on_its_first_day():
    always = {"name": "always", "kind": "computed", "expr": [">", ["//", 1, ["-", ["day"], ["day"]]], 0]}
    days = run(6, {A1: sleeper([always])})
    assert [d["gates"][A1] for d in days] == [["asleep"], [f"program_error:{A1}/s1"], ["asleep"], ["asleep"],
                                              ["asleep"]]
    assert days[1]["effort"][A1] == "low"                         # no wake policy effort: low


def test_a_signal_fixed_and_broken_again_wakes_again():
    twice = {"name": "twice", "kind": "computed",
             "expr": [">", ["//", 10, ["*", ["-", ["day"], 3], ["-", ["day"], 5]]], 0]}
    days = run(7, {A1: sleeper([twice])})
    woke = [d["day"] for d in days if d["gates"][A1] == [f"program_error:{A1}/s1"]]
    assert woke == [4, 6]


def test_a_policy_that_fails_on_a_broken_signal_does_not_wake_its_owner():
    boom = {"name": "boom", "kind": "computed", "expr": [">", ["//", 10, ["-", ["day"], 3]], 0]}
    reader = {"name": "reader", "when": ["sig", "Agent-1/boom"], "do": [["post", "x"]]}
    days = run(5, {A1: machine([boom]), A2: sleeper([], [reader])}, reply=lambda s, d: {})
    assert all(d["gates"][A2] == ["asleep"] for d in days)
    assert all(not d["gates"][A1] for d in days)                  # an awake owner has no gate; it sees the line
    assert "your signal boom (s1) broke on day 3" in days[2]["wakes"][A1].prompt


class BreakBot(B.Bot):
    def decide(self, state):
        if state["day"] == 1:
            return {"sleep": {"until": "wake_policy"}, "settings": {"machine": {"signals": {"set": [
                {"name": "boom", "kind": "computed", "expr": [">", ["//", 10, ["-", ["day"], 3]], 0]}]}}}}
        return {"sleep": {"until": "wake_policy"}}


def test_the_audit_replays_the_wake_and_the_export_accepts_it():
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "run.sqlite"
        bots = {s: (BreakBot(s) if s == A1 else B.Idle(s)) for s in SEATS}
        RN.play(path, SEATS, 1, bots, days=5, switches=dict(PRESETS["machines"]))
        report = audit(path, keep_states=True)
        causes = [e["data"]["cause"] for day in report["events"] for e in day
                  if e["type"] == "wake_gate" and e["seat"] == A1]
        assert causes == ["asleep", "asleep", f"program_error:{A1}/s1", "asleep"]
        assert O.export(path, Path(tmp) / "export")["days"] == 5


# ---------------------------------------------------------------- 4. problems since the last wake, failures as values

def machines_game(days=8):
    return E.new_state(SEATS, 5, days=days, switches=PRESETS["machines"])


GIVE_TOO_MUCH = [["give", A2, "furniture", 50]]


def values(state, seat):
    return {sig["name"]: sig["value"] for sig in state["seat"][seat]["auto"]["machine"]["signals"].values()}


def test_refused_counts_read_yesterday_and_earlier():
    plan = machine([{"name": "g1_1", "kind": "computed", "expr": ["refused", "g1", 1]},
                    {"name": "p1_3", "kind": "computed", "expr": ["refused", "p1", 3]},
                    {"name": "g2_1", "kind": "computed", "expr": ["refused", "g2", 1]},
                    {"name": "all_2", "kind": "computed", "expr": ["refused_all", 2]}],
                   [{"name": "g1", "when": True, "do": GIVE_TOO_MUCH},
                    {"name": "g2", "when": [">", ["day"], 2], "do": GIVE_TOO_MUCH}])
    state = E.play_day(machines_game(), {A1: plan})[0]
    assert refusals(state) == []
    seen = []
    for _ in range(3):                                            # days 2, 3, 4
        state = E.resolve_day(E.open_day(state), {})[0]
        seen.append(values(state, A1))
    assert seen == [{"g1_1": 0, "p1_3": 0, "g2_1": 0, "all_2": 0},   # today's refusals are not counted
                    {"g1_1": 1, "p1_3": 1, "g2_1": 0, "all_2": 1},
                    {"g1_1": 1, "p1_3": 2, "g2_1": 1, "all_2": 3}]


def test_refused_operators_are_checked():
    state = save({A1: machine([{"name": "x", "kind": "computed", "expr": [">", ["refused_all", 0], 1]}])})
    assert refusals(state, A1) == ["refused machine: computed signal 'x': refused_all: days must be at least 1"]
    state = save({A1: machine([{"name": "x", "kind": "computed", "expr": ["not", ["refused_all", 1]]}])})
    assert "not: argument 1 must be a boolean, but [\"refused_all\",1] gives an integer" in refusals(state, A1)[0]
    state = save({A1: machine([{"name": "x", "kind": "computed", "expr": [">", ["refused", "nope", 1], 0]}])})
    state = E.resolve_day(E.open_day(state), {})[0]
    sig = M.resolve_signal(state, A1, "x")[1]
    assert sig["broken"] and sig["error"] == "refused: no policy 'nope' in your program"


def problems(wake):
    """The problem lines: the top of "Your machine", before its nodes line."""
    return wake.prompt.split("## Your machine\n", 1)[1].split("\nnodes used yesterday", 1)[0].splitlines()


def test_problems_since_the_last_wake_are_grouped_with_counts_and_days():
    plan = machine([], [{"name": "g1", "when": True, "do": GIVE_TOO_MUCH}])
    plan["sleep"] = {"until": 5}
    state = E.play_day(machines_game(), {A1: plan})[0]
    for day in (2, 3, 4):
        opened = E.open_day(state)
        assert A1 not in opened["today"]["awake"]
        state = E.resolve_day(opened, {})[0]
    opened = E.open_day(state)                                    # day 5: awake again
    lines = problems(W.render(opened, A1))
    assert lines[:2] == ["Problems since your last wake (day 1):",
                         "g1 (p1): refused 3 times (d2-d4): you have less than 50 furniture"]
    state = E.resolve_day(opened, {A1: {}})[0]
    lines = problems(W.render(E.open_day(state), A1))             # day 6: only day 5's refusal
    assert lines[:2] == ["Problems since your last wake (day 5):",
                         "g1 (p1): refused once (d5): you have less than 50 furniture"]


def test_a_quiet_program_says_none_and_the_list_is_never_cut():
    state = E.play_day(machines_game(), {A1: machine([], [{"name": "ok", "when": True, "do": [["post", "hi"]]}])})[0]
    wake = W.render(E.open_day(state), A1)
    assert "Problems since your last wake (day 1): none" in wake.prompt
    assert "Your machine" not in wake.omitted


def test_the_agent_that_got_there_first_is_named():
    deliver = {"name": "deliver_bread", "when": ["exists", ["first_order", "bread"]],
               "do": [["deliver", ["first_order", "bread"], "bread",
                       ["order_needs", ["first_order", "bread"], "bread"]]]}
    state = machines_game()
    for s in (A2, A3):
        state["seat"][s]["stock"]["bread"] = 60
    state = E.play_day(state, {A2: machine([], [deliver]), A3: machine([], [deliver])})[0]
    for _ in range(2):
        state = E.resolve_day(E.open_day(state), {})[0]
    opened = E.open_day(state)
    texts = {s: [l for l in problems(W.render(opened, s)) if l.startswith("deliver_bread")] for s in (A2, A3)}
    loser = next(s for s in (A2, A3) if texts[s])
    winner = A3 if loser == A2 else A2
    assert "needs no more bread" in texts[loser][0] and f"{winner} got there first" in texts[loser][0]


def test_the_action_budget_line_reports_the_ask():
    gives = [{"name": f"give_{i}", "when": True, "do": [["give", A2, "timber", 1]]} for i in range(7)]
    state = E.play_day(machines_game(), {A1: machine([], gives)})[0]
    state = E.resolve_day(E.open_day(state), {})[0]
    lines = problems(W.render(E.open_day(state), A1))
    assert lines[-1] == ("2 policies found no actions left on 1 day (d2); on those days your program asked for 7 "
                         "economic actions a day and had 5 left for policies; you have 3 shared + 2 policy-only "
                         "actions a day")
    assert "give_5 (p6): refused once (d2): no actions left" in lines


# ---------------------------------------------------------------- 5. the no-sleep arm (machines_awake)

AWAKE = PRESETS["machines_awake"]


def test_the_no_sleep_preset_differs_from_machines_only_in_sleep():
    assert {k: v for k, v in AWAKE.items() if k not in ("sleep", "routing")} == \
        {k: v for k, v in PRESETS["machines"].items() if k not in ("sleep", "routing")}
    assert AWAKE["sleep"] is False and AWAKE["routing"] is False
    W.A.check_switches({**W.A.SWITCHES, **AWAKE})
    with pytest.raises(ValueError, match="thrift needs sleep"):           # without machines, thrift still needs sleep
        W.A.check_switches({**W.A.SWITCHES, **PRESETS["thrift"], "sleep": False, "routing": False})


def test_the_no_sleep_manual_never_mentions_sleeping():
    import re
    text = W.manual(AWAKE)
    assert not re.search(r"sleep|asleep|awake|wake policy|wake_policy|\[\"wake\"", text, re.I)
    assert "\nSLEEP." not in text and "WAKE POLICY" not in text
    assert "Each day your wake's reasoning effort can be set as low/medium/high." in text
    # the machines manual keeps every sentence the no-sleep arm drops
    full = W.manual(PRESETS["machines"])
    for part in W.NO_SLEEP_EDITS.values():
        for old, _ in part:
            assert old.replace("\n", "\n") in full


def test_sleep_and_wake_are_refused_with_clear_reasons():
    state = E.new_state(SEATS, 5, days=5, switches=AWAKE)
    state, _ = E.play_day(state, {
        A1: {"sleep": {"until": "wake_policy"}},
        A2: {"settings": {"wake_policy": {"signals": [], "from": "any"}}},
        A3: machine([], [{"name": "nap", "when": True, "do": [["sleep"]]}]),
        A4: machine([], [{"name": "up", "when": True, "do": [["post", "x"], ["wake", "low"]]}])})
    logs = {s: [r["text"] for r in state["log"][s] if r["text"].startswith("refused")] for s in SEATS}
    assert logs[A1] == ["refused sleep: sleep is switched off; every agent wakes every day"]
    assert logs[A2] == ["refused wake_policy: sleep is switched off; every agent wakes every day"]
    assert logs[A3] == ["refused machine: step 0: sleep is switched off in this game, so policies cannot use sleep: "
                        "every agent wakes every day"]
    assert logs[A4] == ["refused machine: step 1: sleep is switched off in this game, so policies cannot use wake: "
                        "every agent wakes every day"]
    opened = E.open_day(state)
    assert opened["today"]["awake"] == SEATS


def test_the_no_sleep_preset_plays_through_the_runner_with_audit_and_export():
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "run.sqlite"
        seats = [f"Agent-{i}" for i in range(1, 6)]
        RN.play(path, seats, 1, {s: B.StewardMachine(s) for s in seats}, days=6, switches=dict(AWAKE))
        report = audit(path, keep_states=True)
        import sqlite3
        from contextlib import closing
        with closing(sqlite3.connect(path)) as db:
            woke = db.execute("SELECT day, COUNT(DISTINCT seat) FROM attempts GROUP BY day ORDER BY day").fetchall()
        assert woke == [(d, 5) for d in range(1, 7)]                      # every agent wakes every day
        assert not any(e["type"] == "wake_gate" for day in report["events"] for e in day)
        final = report["states"][-1]
        assert all("refused" not in r["text"] for s in seats for r in final["log"][s])
        assert O.export(path, Path(tmp) / "export")["days"] == 6
