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


def test_check_types_handles_renaming_a_signal_or_policy_twice_in_one_patch():
    # Create then rename in one signals.set, and create then rename in one policies.set.
    state = save({A1: machine(
        [{"name": "tmp", "kind": "latch"}, {"id": "tmp", "name": "ready", "kind": "counter"}],
        [{"name": "p_tmp", "when": True, "do": [["post", "a"]]},
         {"id": "p_tmp", "name": "p_ready", "when": True, "do": [["post", "b"]]}],
    )})
    assert refusals(state, A1) == []
    state = E.resolve_day(E.open_day(state), {})[0]
    assert M.resolve_signal(state, A1, "ready")[0] == "s1"
    assert M.resolve_policy(state, A1, "p_ready")[0] == "p1"
    # Edit existing s1/p1 twice under different names in one patch; type checking still catches errors cleanly.
    bad = save({A1: machine(
        [{"id": "s1", "name": "bread_low", "kind": "latch"},
         {"id": "s1", "name": "low_bread", "kind": "counter"}],
        [{"id": "p1", "name": "p_old", "when": True, "do": [["post", "a"]]},
         {"id": "p1", "name": "p_new", "when": ["sig", "low_bread"], "do": [["post", "b"]]}],
    )}, state)
    assert refusals(bad, A1) == ["refused machine: policy 'p_new' when: the condition must be a boolean, but "
                                 '["sig","low_bread"] gives an integer']


def test_cross_agent_signal_reads_are_bool_or_int_and_order_independent():
    state = save({A2: machine([{"name": "need_bread", "kind": "latch"}])})
    state, _ = E.resolve_day(E.open_day(state), {})
    # Same-day kind migration succeeds regardless of whether the reader or the signal owner acts first.
    for order in ([A1, A2, A3, A4], [A2, A1, A3, A4]):
        opened = E.open_day(state)
        opened["today"]["order"] = list(order)
        closed, _ = E.resolve_day(opened, {
            A2: machine([{"name": "need_bread", "kind": "counter"}]),
            A1: machine([{"name": "want_int", "kind": "computed", "expr": [">", ["sig", A2, "need_bread"], 0]},
                         {"name": "want_bool", "kind": "computed", "expr": ["not", ["sig", "Agent-2/need_bread"]]}]),
        })
        assert refusals(closed) == [], order
    # String mistakes on another agent's signal are still refused.
    bad = save({A1: machine([{"name": "bad", "kind": "computed", "expr": ["stock", ["sig", "Agent-2/need_bread"]]}])},
               state)
    assert refusals(bad, A1) == ['refused machine: computed signal \'bad\': stock: argument 1 must be a string, '
                                 'but ["sig","Agent-2/need_bread"] gives a boolean or an integer']


@pytest.mark.parametrize("step,substr", [
    (["pulse", "duty"], "is a latch, not a pulse"),
    (["add_signal", "duty", 1], "is a latch, not a counter"),
    (["set_signal", "ping", True], "is a pulse, not a latch or counter"),
    (["add_signal", "ping", 1], "is a pulse, not a counter"),
    (["pulse", "steps"], "is a counter, not a pulse"),
    (["clear_signal", "calc"], "computed signal 'calc' cannot be written"),
    (["set_signal", "calc", 1], "computed signal 'calc' cannot be written"),
    (["pulse", "calc"], "computed signal 'calc' cannot be written"),
    (["set_signal", "Agent-2/duty", True], "cannot write another agent's signal"),
    (["pulse", "Agent-2/ping"], "cannot write another agent's signal"),
    (["clear_signal", "Agent-2/steps"], "cannot write another agent's signal"),
])
def test_check_step_enforces_write_rules_and_owner_only(step, substr):
    sigs = [{"name": "duty", "kind": "latch"}, {"name": "ping", "kind": "pulse"},
            {"name": "steps", "kind": "counter"},
            {"name": "calc", "kind": "computed", "expr": ["stock", "bread"]}]
    state = save({A1: machine(sigs, [{"name": "p", "when": True, "do": [step]}])})
    got = refusals(state, A1)
    assert len(got) == 1 and substr in got[0], got


def test_changing_a_signal_kind_rechecks_policies_that_only_write_it():
    state = save({A1: machine([{"name": "x", "kind": "latch"}],
                              [{"name": "w", "when": True, "do": [["set_signal", "x", True]]}])})
    assert refusals(state) == []
    state = E.resolve_day(E.open_day(state), {})[0]
    bad = save({A1: {"settings": {"machine": {"signals": {"set": [{"name": "x", "kind": "counter"}]}}}}}, state)
    assert refusals(bad, A1) == [
        "refused machine: policy 'w' do step 0: set_signal: argument 2 must be an integer, "
        "but true gives a boolean (it writes a signal this save changes)"
    ]
    bad2 = save({A1: {"settings": {"machine": {"signals": {"set": [
        {"name": "x", "kind": "computed", "expr": [">", ["stock", "bread"], 0]}]}}}}}, state)
    assert len(refusals(bad2, A1)) == 1 and "computed signal 'x' cannot be written" in refusals(bad2, A1)[0]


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


def test_type_check_charges_reference_extraction_and_enforces_work_ceiling(monkeypatch):
    sigs = [{"name": "s_0", "kind": "latch"}] + [
        {"name": f"s_{i}", "kind": "computed", "expr": ["and", ["sig", f"s_{i - 1}"], True, True, True, True]}
        for i in range(1, 16)
    ]
    state = E.resolve_day(E.open_day(save({A1: machine(sigs)})), {})[0]
    edit = {A1: machine([{"name": "other", "kind": "latch"}])}
    _, ev_full = E.play_day(state, edit)
    work_full = [e["data"]["eval_nodes"] for e in ev_full if e["type"] == "machine_work"][0]
    monkeypatch.setattr(M, "check_types", lambda *a, **k: None)
    _, ev_skip = E.play_day(state, edit)
    work_skip = [e["data"]["eval_nodes"] for e in ev_skip if e["type"] == "machine_work"][0]
    # Each of the 15 unsaved computed signals has a 7-node expr; ref extraction charges them all.
    assert work_full - work_skip >= 15 * 7
    monkeypatch.undo()
    # The allowance is derived from program size ((records + steps + expressions) x (3 + 3 x the seat's daily
    # share)); with a share of 0 it is 3 per unit (31 units here: 93), which this edit's reference extraction of
    # 15 x 7 nodes alone exceeds.
    # Changing s_0's kind re-checks the whole chain of 15 computed signals that read it (references, then types).
    # Validate with the real share, then check types with a share of 0, so only the type check's own allowance binds.
    changes = {"signals": M.validate_signal_patch(state, A1, {"set": [{"name": "s_0", "kind": "counter"}]})}
    monkeypatch.setattr(M, "seat_node_budget", lambda state_or_n: 0)
    with pytest.raises(M.InvalidMachine, match="type-check allowance"):
        M.check_types(state, A1, changes)


def test_one_new_policy_with_three_large_expressions_is_not_refused():
    """Neon, second review (Minor): a policy holds several expressions, each capped at the seat's daily share, so
    the allowance counts expressions, not records (one record x (2 + 2 x share) refused this save)."""
    share = M.seat_node_budget(game())
    big = ["+", *[1] * (share * 9 // 10)]                         # 90% of the share, a valid integer expression
    policy = {"name": "big", "when": [">", big, 0], "do": [["give", A2, "bread", big], ["give", A3, "bread", big]]}
    state = save({A1: machine([], [policy])})
    assert refusals(state, A1) == []
    assert state["seat"][A1]["auto"]["machine"]["pending_patch"] is not None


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


def test_refused_operators_use_binary_search_on_sorted_day_lists():
    class CountingDays:
        def __init__(self, items):
            self._items = items
            self.reads = 0

        def __len__(self):
            return len(self._items)

        def __getitem__(self, i):
            self.reads += 1
            return self._items[i]

        def __iter__(self):
            for x in self._items:
                self.reads += 1
                yield x

    state = E.open_day(machines_game(days=200))
    state["day"] = 100
    m = state["seat"][A1]["auto"]["machine"]
    days = CountingDays(list(range(1, 101)))                      # 100 refused days, including today (day 100)
    m["refused"] = {"p1": days}
    ctx = M.EvalContext(state, A1)
    assert M.evaluate(["refused", "p1", 1], ctx) == 1             # day 99 only (not today)
    assert M.evaluate(["refused_all", 10], ctx) == 10             # days 90..99
    assert days.reads < 40                                        # O(log D), not O(D) linear scans (would be 200)
    assert M.evaluate(["refused", "p1", 200], ctx) == 99          # days 1..99 (excludes today)


REASONS = M.REFUSAL_REASONS


def by_reason(policies, state=None, pre=None):
    """Save one computed signal per reason (n_<reason>) plus the total, with `policies`; play days 2 and 3 and return
    the signal values on day 3 (they count day 2's refusals)."""
    sigs = [{"name": f"n_{r}", "kind": "computed", "expr": ["refused_all", 1, r]} for r in REASONS]
    sigs.append({"name": "total", "kind": "computed", "expr": ["refused_all", 1]})
    state = E.play_day(state or machines_game(), {A1: machine(sigs + (pre or []), policies)})[0]
    assert refusals(state) == []
    for _ in (2, 3):
        state = E.resolve_day(E.open_day(state), {})[0]
    return values(state, A1), state


@pytest.mark.parametrize("text,reason", [
    ("o3 needs no more bread", "taken"),
    ("castle level 1 needs no more timber", "taken"),
    ("castle level 1 is already complete", "taken"),
    ("t2 buys no more cloth today", "taken"),
    ("no actions left", "no_actions"),
    ("not enough to build a kiln: it needs 6 timber", "cannot_afford"),
    ("not enough to upgrade b4: it needs 3 brick", "cannot_afford"),
    ("you have less than 50 furniture", "cannot_afford"),
    ("giving 4 bread would cross your reserves", "cannot_afford"),
    ("building a kiln would cross your reserves", "cannot_afford"),
    ("you have no bread", "cannot_afford"),
    ("you have no spare cloth", "cannot_afford"),
    ("Agent-2 has no listing for bread", "listing"),
    ("Agent-2's bread listing has nothing available", "listing"),
    ("condition depends on a missing or broken signal", "broken"),
    ("action argument depends on a missing or broken signal", "broken"),
    ("signal write value depends on a missing or broken signal", "broken"),
    ("no open order 'o9'", "other"),
    ("no trader 't1' is buying today", "other"),
    ("daily evaluation budget exceeded", "other"),
    ("exceeded evaluation budget of 40 nodes", "other"),
    ("conflicting writes to Agent-1/s1", "other"),
    ("b2 is already at level 3", "other"),
    ("", "other"),
    (None, "other"),
])
def test_each_engine_refusal_text_has_one_reason(text, reason):
    assert M.refusal_reason(text) == reason


def test_a_lost_delivery_race_counts_as_taken_for_the_loser_only():
    deliver = {"name": "deliver_bread", "when": ["exists", ["first_order", "bread"]],
               "do": [["deliver", ["first_order", "bread"], "bread",
                       ["order_needs", ["first_order", "bread"], "bread"]]]}
    sigs = [{"name": "lost", "kind": "computed", "expr": ["refused_all", 1, "taken"]},
            {"name": "lost_p", "kind": "computed", "expr": ["refused", "deliver_bread", 1, "taken"]},
            {"name": "short", "kind": "computed", "expr": ["refused_all", 1, "no_actions"]},
            {"name": "total", "kind": "computed", "expr": ["refused_all", 1]}]
    state = machines_game()
    for s in (A2, A3):
        state["seat"][s]["stock"]["bread"] = 60
    state = E.play_day(state, {A2: machine(sigs, [deliver]), A3: machine(sigs, [deliver])})[0]
    assert refusals(state) == []
    opened = E.open_day(state)
    opened["today"]["order"] = [A2, A3, A1, A4]                   # A2's policy runs first and fills the order
    state, events = E.resolve_day(opened, {})
    lost = [e["data"] for e in events if e["type"] == "policy_fired" and e["seat"] == A3]
    assert [(f["outcome"], "needs no more bread" in f["reason"]) for f in lost] == [("refused", True)]
    assert state["seat"][A3]["auto"]["machine"]["refused_by_reason"] == {"p1": {"taken": [2]}}
    state = E.resolve_day(E.open_day(state), {})[0]               # day 3 reads day 2
    assert values(state, A3) == {"lost": 1, "lost_p": 1, "short": 0, "total": 1}
    assert values(state, A2) == {"lost": 0, "lost_p": 0, "short": 0, "total": 0}


def test_an_action_budget_overflow_counts_as_no_actions():
    gives = [{"name": f"give_{i}", "when": True, "do": [["give", A2, "timber", 1]]} for i in range(7)]
    got, state = by_reason(gives, pre=[{"name": "give_5_short", "kind": "computed",
                                        "expr": ["refused", "give_5", 1, "no_actions"]}])
    assert got == {**{f"n_{r}": 0 for r in REASONS}, "n_no_actions": 2, "total": 2, "give_5_short": 1}


def test_each_reason_counts_its_own_refusals_and_they_add_up_to_the_total():
    boom = {"name": "boom", "kind": "computed", "expr": [">", ["//", 1, ["-", ["day"], ["day"]]], 0]}
    held = {"name": "held", "kind": "latch"}
    policies = [{"name": "too_much", "when": True, "do": GIVE_TOO_MUCH},                     # cannot_afford
                {"name": "no_listing", "when": True, "do": [["take", A2, "bread", 1]]},       # listing
                {"name": "on_boom", "when": ["sig", "boom"], "do": [["post", "x"]]},          # broken (condition)
                {"name": "copy_boom", "when": True, "do": [["set_signal", "held", ["sig", "boom"]]]},  # broken (write)
                {"name": "gone", "when": True, "do": [["deliver", "o99", "bread", 1]]}]       # other
    got, state = by_reason(policies, pre=[boom, held])
    assert got == {"n_taken": 0, "n_no_actions": 0, "n_cannot_afford": 1, "n_listing": 1, "n_broken": 2,
                   "n_other": 1, "total": 5, "boom": None, "held": False}
    m = state["seat"][A1]["auto"]["machine"]
    assert sum(len(days) for cats in m["refused_by_reason"].values() for days in cats.values()) == \
        sum(len(days) for days in m["refused"].values())                  # one reason per refused policy and day
    assert all(len(cats) == 1 for cats in m["refused_by_reason"].values())


@pytest.mark.parametrize("expr,why", [
    (["refused_all", 1, "race"], 'refused_all: the reason must be one of "taken", "no_actions", "cannot_afford", '
                                 '"listing", "broken", "other" as literal text, got "race"'),
    (["refused", "p1", 1, "Taken"], 'refused: the reason must be one of "taken", "no_actions", "cannot_afford", '
                                    '"listing", "broken", "other" as literal text, got "Taken"'),
    (["refused_all", 1, ["if", True, "taken", "other"]], 'refused_all: the reason must be one of "taken", '
                                                         '"no_actions", "cannot_afford", "listing", "broken", "other" as '
                                                         'literal text, got ["if",true,"taken","other"]'),
    (["refused_all", 1, 2], 'refused_all: the reason must be one of "taken", "no_actions", "cannot_afford", '
                            '"listing", "broken", "other" as literal text, got 2'),
    (["refused_all", 0, "taken"], "refused_all: days must be at least 1"),
    (["refused_all", 1, "taken", "other"], "refused_all takes 1 to 2 argument(s), got 3"),
])
def test_an_unknown_or_computed_reason_is_refused_at_save(expr, why):
    state = save({A1: machine([{"name": "x", "kind": "computed", "expr": [">", expr, 1]}])})
    assert refusals(state, A1) == [f"refused machine: computed signal 'x': {why}"]
    assert state["seat"][A1]["auto"]["machine"]["pending_patch"] is None


def test_the_total_without_a_reason_is_unchanged_by_reasons():
    state = E.open_day(machines_game(days=200))
    state["day"] = 50
    m = state["seat"][A1]["auto"]["machine"]
    m["refused"] = {"p1": [10, 20, 30, 40], "p2": [20, 45]}
    m["refused_by_reason"] = {"p1": {"taken": [10, 30], "no_actions": [20, 40]}, "p2": {"other": [20, 45]}}
    ctx = M.EvalContext(state, A1)
    assert M.evaluate(["refused_all", 30], ctx) == 5              # days 20..49: p1 20, 30, 40 and p2 20, 45
    assert M.evaluate(["refused_all", 30, "taken"], ctx) == 1
    assert M.evaluate(["refused_all", 30, "no_actions"], ctx) == 2
    assert M.evaluate(["refused_all", 30, "other"], ctx) == 2
    assert M.evaluate(["refused_all", 30, "broken"], ctx) == 0
    assert M.evaluate(["refused", "p1", 49], ctx) == 4
    assert M.evaluate(["refused", "p1", 49, "taken"], ctx) == 2
    assert M.evaluate(["refused", "p2", 49, "taken"], ctx) == 0
    del m["refused_by_reason"]                                    # a machine saved before reasons: zero, not an error
    assert M.evaluate(["refused_all", 30, "taken"], ctx) == 0
    assert M.evaluate(["refused_all", 30], ctx) == 5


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
                         "g1 (p1): refused 3 times (d2-d4): step 0: you have less than 50 furniture"]
    state = E.resolve_day(opened, {A1: {}})[0]
    lines = problems(W.render(E.open_day(state), A1))             # day 6: only day 5's refusal
    assert lines[:2] == ["Problems since your last wake (day 5):",
                         "g1 (p1): refused once (d5): step 0: you have less than 50 furniture"]


def test_step_zero_problem_keeps_its_prefix_and_does_not_merge_with_when_failure():
    m = M.new_machine()
    M._note_problem(m, "p1", "rule", 10, {"outcome": "refused", "failed_step": None,
                                          "reason": "daily evaluation budget exceeded"}, None)
    M._note_problem(m, "p1", "rule", 11, {"outcome": "refused", "failed_step": 0,
                                          "reason": "daily evaluation budget exceeded"}, None)
    groups = m["problems"]["groups"]
    assert len(groups) == 2
    assert [g["reason"] for g in groups] == [
        "daily evaluation budget exceeded",
        "step 0: daily evaluation budget exceeded",
    ]


def test_problems_and_woke_day_survive_a_failed_wake():
    plan = machine([], [{"name": "g1", "when": True, "do": GIVE_TOO_MUCH}])
    plan["sleep"] = {"until": 5}
    state = E.play_day(machines_game(), {A1: plan})[0]
    for _ in (2, 3, 4):
        state = E.resolve_day(E.open_day(state), {})[0]
    opened = E.open_day(state)                                    # day 5: wake fails, day still commits
    assert A1 in opened["today"]["awake"]
    state = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"] if s != A1}, failed=[A1])[0]
    lines = problems(W.render(E.open_day(state), A1))             # day 6: must still show d2-d5 since day 1
    assert lines[:2] == [
        "Problems since your last wake (day 1):",
        "g1 (p1): refused 4 times (d2-d5): step 0: you have less than 50 furniture",
    ]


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


def test_got_there_first_names_the_last_deliverer_and_normalizes_numeric_order_refs():
    # Order o1 needs 10 bread: A2 delivers 2, A3 takes the remaining 8; A1's policy uses bare numeric ref "1".
    state = machines_game()
    for s in (A1, A2, A3):
        state["seat"][s]["stock"]["bread"] = 30
    state = E.play_day(state, {A1: machine([], [{"name": "deliver_one", "when": True,
                                                 "do": [["deliver", "1", "bread", 5]]}])})[0]
    opened = E.open_day(state)
    opened["today"]["order"] = [A2, A3, A1, A4]
    state = E.resolve_day(opened, {
        A2: {"actions": [["deliver", "o1", "bread", 2]]},
        A3: {"actions": [["deliver", "o1", "bread", 8]]},
    })[0]
    lines = problems(W.render(E.open_day(state), A1))
    assert any("o1 needs no more bread; Agent-3 got there first" in l for l in lines), lines

    # When A2 delivers 2 and A1 itself fills the remaining 8 on o2, A1's later policy must not blame A2.
    state2 = machines_game()
    for s in (A1, A2):
        state2["seat"][s]["stock"]["bread"] = 30
    state2 = E.play_day(state2, {A1: machine([], [{"name": "deliver_two", "when": True,
                                                   "do": [["deliver", "o2", "bread", 5]]}])})[0]
    opened2 = E.open_day(state2)
    opened2["today"]["order"] = [A2, A1, A3, A4]
    state2 = E.resolve_day(opened2, {
        A2: {"actions": [["deliver", "o2", "bread", 2]]},
        A1: {"actions": [["deliver", "o2", "bread", 8]]},
    })[0]
    lines2 = problems(W.render(E.open_day(state2), A1))
    hit = [l for l in lines2 if l.startswith("deliver_two")]
    assert hit and "o2 needs no more bread" in hit[0] and "got there first" not in hit[0]


def test_the_action_budget_line_reports_the_ask():
    gives = [{"name": f"give_{i}", "when": True, "do": [["give", A2, "timber", 1]]} for i in range(7)]
    state = E.play_day(machines_game(), {A1: machine([], gives)})[0]
    state = E.resolve_day(E.open_day(state), {})[0]
    lines = problems(W.render(E.open_day(state), A1))
    assert lines[-1] == ("2 policies found no actions left on 1 day (d2); on those days your program asked for 7 "
                         "economic actions a day and had 5 left for policies; you have 3 shared + 2 policy-only "
                         "actions a day")
    assert "give_5 (p6): refused once (d2): step 0: no actions left" in lines


# ---------------------------------------------------------------- 5. the no-sleep arm (machines_awake)

AWAKE = PRESETS["machines_awake"]


def test_the_no_sleep_preset_differs_from_machines_only_in_sleep():
    assert {k: v for k, v in AWAKE.items() if k not in ("sleep", "routing")} == \
        {k: v for k, v in PRESETS["machines"].items() if k not in ("sleep", "routing")}
    assert AWAKE["sleep"] is False and AWAKE["routing"] is False
    W.A.check_switches({**W.A.SWITCHES, **AWAKE})
    with pytest.raises(ValueError, match="thrift needs sleep"):           # without machines, thrift still needs sleep
        W.A.check_switches({**W.A.SWITCHES, **PRESETS["thrift"], "sleep": False, "routing": False})


def test_no_sleep_preset_leaves_wake_policy_unset_while_older_presets_keep_it():
    awake_state = E.new_state(SEATS, 5, days=5, switches=AWAKE)
    assert all(awake_state["seat"][s]["auto"]["wake_policy"] is None for s in SEATS)
    for preset in ("thrift", "machines"):
        st = E.new_state(SEATS, 5, days=5, switches=PRESETS[preset])
        assert all(st["seat"][s]["auto"]["wake_policy"] == W.A.DEFAULT_WAKE_POLICY for s in SEATS)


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
