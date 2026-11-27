"""Tests for E11 part 3: the shared library (publish, import, updates, removal, save checks, wake, manual, audit, bots)."""

import copy
import json
import pytest

from eridu import automation as A
from eridu import bots as B
from eridu import contract
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tests.test_castle_levels import build_monument, fill_castle_level
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 6)]
A1, A2, A3, A4, A5 = SEATS
CASTLE_SW = PRESETS["castle"]


def castle_game(seats=SEATS, seed=1, days=20, switches=None):
    return E.new_state(seats, seed, days=days, switches=switches or CASTLE_SW)


def reach_castle_l2(days=25, seed=1, switches=None):
    state = castle_game(days=days, seed=seed, switches=switches)
    state, _ = fill_castle_level(state, A1)
    state, _ = fill_castle_level(state, A2)
    assert state["castle"]["level"] == 2
    return state


def machine(signals=None, policies=None, publish=None, reserves=None, write=None):
    mp = {}
    if signals is not None:
        mp["signals"] = signals if isinstance(signals, dict) else {"set": list(signals)}
    if policies is not None:
        mp["policies"] = policies if isinstance(policies, dict) else {"set": list(policies)}
    if publish is not None:
        mp["publish"] = publish
    if reserves is not None:
        mp["reserves"] = reserves
    if write is not None:
        mp["write"] = write
    return {"settings": {"machine": mp}}


def day_logs(state, seat):
    return [r["text"] for r in state["log"][seat] if r["day"] == state["day"]]


def day_refusals(state, seat):
    return [t for t in day_logs(state, seat) if "refused" in t]


# ---------------------------------------------------------------- 1. Publish gating & next-day activation

def test_publish_refused_before_castle_l2_and_works_after_from_next_day():
    state = castle_game(days=20)
    sig = {"name": "rich", "kind": "computed", "expr": [">", ["stock", "bread"], 5]}
    pol = {"name": "sell_wine", "when": [">", ["stock", "wine"], 0], "do": [["post", "wine"]]}

    # Castle L0: save works, publish refused
    state, _ = E.play_day(state, {A2: machine([sig], [pol], publish={"set": ["sell_wine"]})})
    assert any("refused machine_publish: the library unlocks at castle level 2" in t for t in day_logs(state, A2))
    assert state["library"] == {}

    # Castle L1: publish still refused
    state, _ = fill_castle_level(state, A1)
    assert state["castle"]["level"] == 1
    state, _ = E.play_day(state, {A2: machine(publish={"set": ["sell_wine"]})})
    assert any("refused machine_publish: the library unlocks at castle level 2" in t for t in day_logs(state, A2))
    assert state["library"] == {}

    # Castle off (guild_halls preset): publish & import both refused
    gh = E.new_state(SEATS, 1, days=10, switches=PRESETS["guild_halls"])
    gh, _ = fill_castle_level(gh, A1)
    gh, _ = E.play_day(gh, {A2: machine([sig], [pol])})
    gh, _ = E.play_day(gh, {
        A2: machine(publish={"set": ["sell_wine"]}),
        A1: machine(policies=[{"import": f"{A2}/p1"}]),
    })
    assert any("unknown keys ['publish']" in t for t in day_logs(gh, A2))
    assert any("the library is switched off" in t for t in day_logs(gh, A1))

    # Castle L2: publish accepted, takes effect tomorrow (not today)
    state, _ = fill_castle_level(state, A2)
    assert state["castle"]["level"] == 2
    state, ev_same_day = E.play_day(state, {A2: machine(publish={"set": ["sell_wine", "s1"]})})
    assert day_refusals(state, A2) == []
    assert any("machine publish accepted; starts tomorrow" in t for t in day_logs(state, A2))
    assert state["library"] == {}
    assert not any(e["type"] == "library_published" for e in ev_same_day)

    # Next day: entries are live in state["library"] and events are recorded
    state, ev_next = E.play_day(state, {})
    pub_events = [e for e in ev_next if e["type"] == "library_published"]
    assert {(e["seat"], e["data"]["entry"], e["data"]["kind"], e["data"]["name"]) for e in pub_events} == {
        (A2, f"{A2}/p1", "policy", "sell_wine"),
        (A2, f"{A2}/s1", "signal", "rich"),
    }
    assert set(state["library"]) == {f"{A2}/p1", f"{A2}/s1"}

    # Importing an entry and trying to re-publish it is refused
    state, _ = E.play_day(state, {A1: machine(policies=[{"import": f"{A2}/p1"}])})
    assert day_refusals(state, A1) == []
    state, _ = E.play_day(state, {A1: machine(publish={"set": ["p1"]})})
    assert any("cannot publish imported policy" in t for t in day_logs(state, A1))

    # Unpublishing takes effect tomorrow
    state, _ = E.play_day(state, {A2: machine(publish={"remove": ["rich"]})})
    assert day_refusals(state, A2) == []
    assert f"{A2}/s1" in state["library"]
    state, ev_unpub = E.play_day(state, {})
    assert f"{A2}/s1" not in state["library"]
    assert any(e["type"] == "library_unpublished" and e["data"]["entry"] == f"{A2}/s1"
               and e["data"]["reason"] == "removed" for e in ev_unpub)


# ---------------------------------------------------------------- 2. Imported policy execution in importer's context

def test_imported_policy_runs_with_importer_me_stock_actions_reserves_and_budget(monkeypatch):
    state = reach_castle_l2(days=25)
    pol = {
        "name": "share_timber",
        "when": [">", ["stock", "timber"], 0],
        "do": [["give", A3, "timber", 2], ["post", ["me"]]],
    }
    state, _ = E.play_day(state, {A2: machine(policies=[pol], publish={"set": ["share_timber"]})})
    assert day_refusals(state, A2) == []
    # Activate publish
    state, _ = E.play_day(state, {})
    assert f"{A2}/p1" in state["library"]

    # A1 imports Agent-2/p1 with reserve timber=5
    state, _ = E.play_day(state, {A1: machine(policies=[{"import": f"{A2}/p1"}], reserves={"timber": 5})})
    assert day_refusals(state, A1) == []
    # Activate import, then set stocks right before the firing day
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["auto"]["machine"]["policies"]["p1"]["import"] == f"{A2}/p1"

    # Case 1: importer's reserves block the imported policy even when author has plenty
    state["seat"][A1]["stock"]["timber"] = 6   # only 1 above reserve 5 -> give 2 refused
    state["seat"][A2]["stock"]["timber"] = 20
    a3_before = state["seat"][A3]["stock"]["timber"]
    state, ev1 = E.play_day(state, {})
    f_a1 = [e["data"] for e in ev1 if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "share_timber"][0]
    assert f_a1["outcome"] == "refused" and "reserves" in f_a1["reason"]
    assert state["seat"][A1]["stock"]["timber"] == 6
    assert state["seat"][A3]["stock"]["timber"] == a3_before + 2  # only A2's ran

    # Case 2: importer's stock, ["me"], actions, and budget apply when importer fires and author does not
    state["seat"][A1]["stock"]["timber"] = 10
    state["seat"][A2]["stock"]["timber"] = 0
    a3_before = state["seat"][A3]["stock"]["timber"]
    state, ev2 = E.play_day(state, {})
    f_a1 = [e["data"] for e in ev2 if e["type"] == "policy_fired" and e["seat"] == A1 and e["data"]["name"] == "share_timber"][0]
    assert f_a1["outcome"] == "applied"
    assert f_a1["allowance_left"] == 4  # 3 shared + 2 policy-only = 5; 1 spent by imported give
    assert state["seat"][A1]["stock"]["timber"] == 8
    assert state["seat"][A3]["stock"]["timber"] == a3_before + 2
    assert state["seat"][A1]["post"]["text"] == A1  # ["me"] is the importer!
    assert state["seat"][A1]["auto"]["machine"]["nodes_used"] > 0

    # Case 3: evaluation budget is the importer's own budget
    loop_pol = {"name": "spin", "when": True, "do": [["while", True, []]]}
    state, _ = E.play_day(state, {A2: machine(policies=[loop_pol], publish={"set": ["spin"]})})
    state, _ = E.play_day(state, {})
    state, _ = E.play_day(state, {A4: machine(policies=[{"import": f"{A2}/p2"}])})
    state, _ = E.play_day(state, {})
    share = 30
    monkeypatch.setattr(M, "NODE_BUDGET_PER_DAY", share * len(SEATS))
    # Pause A2's own spin so only A4 runs the imported loop
    state, _ = E.play_day(state, {A2: {"settings": {"machine": {"pause": ["spin"]}}}})
    assert state["seat"][A4]["auto"]["machine"]["budget_hit"] is True
    assert state["seat"][A4]["auto"]["machine"]["nodes_used"] == share
    assert state["seat"][A2]["auto"]["machine"]["budget_hit"] is False


# ---------------------------------------------------------------- 3. Signal read rules (bare vs ["me"]) & signal writes

def test_imported_signal_reads_resolve_to_author_unless_me_relative_and_writes_target_importer():
    state = reach_castle_l2(days=25)
    a2_sigs = [
        {"name": "gate", "kind": "latch", "initial": True},
        {"name": "local_flag", "kind": "latch", "initial": False},
        {"name": "done", "kind": "latch", "initial": False},
        {"name": "read_bare", "kind": "computed", "expr": ["sig", "gate"]},
        {"name": "read_me", "kind": "computed", "expr": ["sig", ["me"], "local_flag"]},
    ]
    a2_pol = {
        "name": "gated_mark",
        "when": ["and", ["sig", "gate"], ["sig", ["me"], "local_flag"]],
        "do": [["set_signal", "done", True], ["post", "marked"]],
    }
    state, _ = E.play_day(state, {A2: machine(a2_sigs, [a2_pol], publish={"set": ["read_bare", "read_me", "gated_mark"]})})
    assert day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})

    # A1 has opposite values on gate/local_flag and has its own `done` latch.
    # A3 does NOT have a `done` latch -> importing gated_mark must be refused naming Agent-2/p1!
    a1_sigs = [
        {"name": "gate", "kind": "latch", "initial": False},
        {"name": "local_flag", "kind": "latch", "initial": True},
        {"name": "done", "kind": "latch", "initial": False},
        {"import": f"{A2}/s4", "name": "imp_bare"},
        {"import": f"{A2}/s5", "name": "imp_me"},
    ]
    state, _ = E.play_day(state, {
        A1: machine(a1_sigs, [{"import": f"{A2}/p1"}]),
        A3: machine(policies=[{"import": f"{A2}/p1"}]),
    })
    assert day_refusals(state, A1) == []
    a3_ref = day_refusals(state, A3)
    assert len(a3_ref) == 1 and f"{A2}/p1" in a3_ref[0] and "done" in a3_ref[0]

    # Run day: A1's imported signals & policy execute
    state, _ = E.play_day(state, {})
    assert M.resolve_signal(state, A1, "imp_bare")[1]["value"] is True   # read A2/gate (True), not A1/gate (False)
    assert M.resolve_signal(state, A1, "imp_me")[1]["value"] is True     # read A1/local_flag (True), not A2/local_flag (False)
    assert M.resolve_signal(state, A1, "done")[1]["value"] is True       # wrote A1's own `done`!
    assert M.resolve_signal(state, A2, "done")[1]["value"] is False      # A2's own policy did not fire
    assert state["seat"][A1]["post"]["text"] == "marked"
    assert state["seat"][A2]["post"]["text"] == ""

    # Removing A1's `done` signal while importing a policy that writes `done` is refused naming the entry
    state, _ = E.play_day(state, {A1: machine(signals={"remove": ["done"]})})
    a1_ref = day_refusals(state, A1)
    assert len(a1_ref) == 1 and f"{A2}/p1" in a1_ref[0] and "done" in a1_ref[0]


# ---------------------------------------------------------------- 4. Author updates, failed updates, removal & deletion

def test_author_updates_reach_importers_and_bad_update_removal_or_deletion_breaks_imports():
    state = reach_castle_l2(days=30)
    a2_sigs = [
        {"name": "need_me", "kind": "latch", "initial": False},
        {"name": "val", "kind": "computed", "expr": 10},
    ]
    a2_pol = {"name": "announcer", "when": True, "do": [["post", "v1"]]}
    state, _ = E.play_day(state, {A2: machine(a2_sigs, [a2_pol], publish={"set": ["announcer", "val"]})})
    assert day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})

    # A1 has `need_me` and a downstream computed signal reading imported `val`; A3 has neither
    state, _ = E.play_day(state, {
        A1: machine(
            [{"name": "need_me", "kind": "latch"}, {"import": f"{A2}/s2", "name": "imp_val"},
             {"name": "doubled", "kind": "computed", "expr": ["*", ["sig", "imp_val"], 2]}],
            [{"import": f"{A2}/p1"}],
        ),
        A3: machine([{"import": f"{A2}/s2", "name": "imp_val"}], [{"import": f"{A2}/p1"}]),
    })
    assert day_refusals(state, A1) == [] and day_refusals(state, A3) == []
    state, _ = E.play_day(state, {})
    assert state["seat"][A1]["post"]["text"] == "v1"
    assert state["seat"][A3]["post"]["text"] == "v1"
    assert M.resolve_signal(state, A1, "doubled")[1]["value"] == 20

    # Author updates both announcer -> v2 and val -> 42: reaches both importers next day
    state, _ = E.play_day(state, {
        A2: machine(
            [{"id": "s2", "name": "val", "kind": "computed", "expr": 42}],
            [{"id": "p1", "name": "announcer", "when": True, "do": [["post", "v2"]]}],
        )
    })
    assert day_refusals(state, A2) == []
    state, ev_upd = E.play_day(state, {})
    upd = {e["data"]["entry"]: e["data"] for e in ev_upd if e["type"] == "library_updated"}
    assert set(upd) == {f"{A2}/p1", f"{A2}/s2"}
    assert upd[f"{A2}/p1"]["importers"] == [A1, A3]
    assert upd[f"{A2}/s2"]["importers"] == [A1, A3]
    assert state["seat"][A1]["post"]["text"] == "v2"
    assert state["seat"][A3]["post"]["text"] == "v2"
    assert M.resolve_signal(state, A1, "doubled")[1]["value"] == 84

    # Author updates announcer to write `need_me`: A1 succeeds, A3 breaks with a Problems line naming Agent-2/p1!
    state, _ = E.play_day(state, {
        A2: machine(policies=[{"id": "p1", "name": "announcer", "when": True,
                               "do": [["set_signal", "need_me", True], ["post", "v3"]]}])
    })
    assert day_refusals(state, A2) == []
    opened = E.open_day(state)
    wake_a3 = W.render(opened, A3).prompt
    assert f"import {A2}/p1" in wake_a3 and "BROKEN" in wake_a3 and "need_me" in wake_a3
    state, ev_brk = E.resolve_day(opened, {})
    assert any(e["type"] == "library_broken" and e["seat"] == A3 and e["data"]["entry"] == f"{A2}/p1"
               and "need_me" in e["data"]["reason"] for e in ev_brk)
    assert any(e["type"] == "library_updated" and e["data"]["entry"] == f"{A2}/p1"
               and e["data"]["importers"] == [A1] for e in ev_brk)
    assert state["seat"][A1]["post"]["text"] == "v3"
    assert M.resolve_signal(state, A1, "need_me")[1]["value"] is True
    assert state["seat"][A3]["post"]["text"] == "v2"  # broken import did not run

    # Author unpublishes p1 and deletes s2: A1's imports both become BROKEN with Problems lines,
    # and A1's downstream signal `doubled` breaks like reading a deleted signal!
    state, _ = E.play_day(state, {
        A2: machine(signals={"remove": ["s2"]}, publish={"remove": ["p1"]})
    })
    assert day_refusals(state, A2) == []
    opened2 = E.open_day(state)
    wake_a1 = W.render(opened2, A1).prompt
    assert f"import {A2}/p1" in wake_a1 and "BROKEN" in wake_a1
    assert f"import {A2}/s2" in wake_a1 and "BROKEN" in wake_a1
    state, ev_rem = E.resolve_day(opened2, {})
    unpub = {(e["data"]["entry"], e["data"]["reason"]) for e in ev_rem if e["type"] == "library_unpublished"}
    assert (f"{A2}/p1", "removed") in unpub
    assert (f"{A2}/s2", "deleted") in unpub
    brk_a1 = {e["data"]["entry"] for e in ev_rem if e["type"] == "library_broken" and e["seat"] == A1}
    assert brk_a1 == {f"{A2}/p1", f"{A2}/s2"}
    assert M.resolve_signal(state, A1, "imp_val")[1]["broken"] is True
    assert M.resolve_signal(state, A1, "doubled")[1]["broken"] is True


# ---------------------------------------------------------------- 5. Save checks: types, step rules, nesting, signal loops

def test_save_check_on_import_catches_types_steps_nesting_and_signal_loops():
    state = reach_castle_l2(days=25)
    # Author has boolean latch `x` and publishes policy using `not` on `["me"]`'s `x`, plus computed signal `s_loop`
    a2_sigs = [
        {"name": "x", "kind": "latch", "initial": False},
        {"name": "s_loop", "kind": "computed", "expr": ["not", ["sig", ["me"], "x"]]},
        {"name": "s_chain", "kind": "computed", "expr": ["+", ["sig", f"{A3}/c"], 1]},
        {"name": "s_later", "kind": "computed", "expr": False},
    ]
    a2_pol = {
        "name": "neg_x",
        "when": ["not", ["sig", ["me"], "x"]],
        "do": [["if", True, [["post", "ok"]]]],
    }
    state, _ = E.play_day(state, {
        A2: machine(a2_sigs, [a2_pol], publish={"set": ["neg_x", "s_loop", "s_chain", "s_later"]}),
        A1: machine([{"name": "x", "kind": "counter", "initial": 0}]),
    })
    assert day_refusals(state, A2) == [] and day_refusals(state, A1) == []
    state, _ = E.play_day(state, {})

    # 1. Type error on import: A1's `x` is a counter (int), neg_x applies `not` to ["sig", ["me"], "x"] -> refused naming Agent-2/p1
    state, _ = E.play_day(state, {A1: machine(policies=[{"import": f"{A2}/p1"}])})
    ref = day_refusals(state, A1)
    assert len(ref) == 1 and f"{A2}/p1" in ref[0] and "boolean" in ref[0]

    # 2. Nesting limit on import: validate_policies_patch checks max_depth and names the entry
    with pytest.raises(M.InvalidMachine, match=f"{A2}/p1"):
        M.validate_policies_patch(state, A3, {"set": [{"import": f"{A2}/p1"}]}, max_depth=1)

    # 3. Step rules from part 1 run on imported policies (corrupted/legacy step inside control block refused naming entry)
    tampered = copy.deepcopy(state)
    tampered["seat"][A2]["auto"]["machine"]["policies"]["p1"]["do"] = [["if", True, [["set_signal", "x", True]]]]
    with pytest.raises(M.InvalidMachine, match=f"{A2}/p1"):
        M.validate_policies_patch(tampered, A3, {"set": [{"import": f"{A2}/p1"}]}, max_depth=R.MAX_PROGRAM_DEPTH)

    # 4. Signal loop on initial import (A4's `x` reads its own imported `s_loop` which reads `["me"]/x`)
    state, _ = E.play_day(state, {
        A4: machine([
            {"name": "x", "kind": "computed", "expr": ["sig", "imp_loop"]},
            {"import": f"{A2}/s2", "name": "imp_loop"},
        ])
    })
    ref4 = day_refusals(state, A4)
    assert len(ref4) == 1 and "same-day loop" in ref4[0] and f"{A2}/s2" in ref4[0]

    # 5. Cross-agent signal loop through an import: A4 imports A2/s_chain (reads A3/c); A3 tries to read A4's import!
    state, _ = E.play_day(state, {A4: machine([{"import": f"{A2}/s3", "name": "a4_chain"}])})
    assert day_refusals(state, A4) == []
    state, _ = E.play_day(state, {})
    state, _ = E.play_day(state, {
        A3: machine([{"name": "c", "kind": "computed", "expr": ["+", ["sig", f"{A4}/a4_chain"], 1]}])
    })
    ref3 = day_refusals(state, A3)
    assert len(ref3) == 1 and "same-day loop" in ref3[0] and f"{A2}/s3" in ref3[0]

    # 6. Signal loop created by an author update breaks the importer cleanly with Problems line naming the entry
    state, _ = E.play_day(state, {
        A5: machine([
            {"import": f"{A2}/s4", "name": "imp_later"},
            {"name": "x", "kind": "computed", "expr": ["sig", "imp_later"]},
        ])
    })
    assert day_refusals(state, A5) == []
    state, _ = E.play_day(state, {})
    # A2 updates s4 to read ["not", ["sig", ["me"], "x"]] (valid for A2 since A2/x is a latch, but loops on A5!)
    state, _ = E.play_day(state, {
        A2: machine([{"id": "s4", "name": "s_later", "kind": "computed", "expr": ["not", ["sig", ["me"], "x"]]}])
    })
    assert day_refusals(state, A2) == []
    opened = E.open_day(state)
    wake_a5 = W.render(opened, A5).prompt
    assert f"import {A2}/s4" in wake_a5 and "same-day loop" in wake_a5 and "BROKEN" in wake_a5
    state, ev_loop_brk = E.resolve_day(opened, {})
    assert any(e["type"] == "library_broken" and e["seat"] == A5 and e["data"]["entry"] == f"{A2}/s4"
               and "same-day loop" in e["data"]["reason"] for e in ev_loop_brk)


# ---------------------------------------------------------------- 6. Wake, lookup, manual & MANUAL_EXAMPLES

def test_wake_library_line_your_machine_lookup_and_manual_example():
    X = W.MANUAL_EXAMPLES
    # Manual check: library rules, signal-read rule, and MANUAL_EXAMPLES appear in castle manual only
    castle_man = W.manual(CASTLE_SW)
    assert "Shared library" in castle_man
    assert '["sig", ["me"], "name"]' in castle_man
    for key in ("lib_policy", "lib_publish", "lib_import"):
        assert json.dumps(X[key]) in castle_man, key

    # Before castle L2: no LIBRARY line in wake
    s0 = castle_game(days=20)
    assert "LIBRARY:" not in W.render(E.open_day(s0), A1).prompt

    # Reach castle L2 and build tavern so the manual example sells wine
    state = reach_castle_l2(days=20)
    state, _ = build_monument(state, "tavern", A1, A2)
    assert "LIBRARY: none" in W.render(E.open_day(state), A1).prompt

    # Run the exact MANUAL_EXAMPLES: A2 saves lib_policy (p1) and publishes it with lib_publish
    state, _ = E.play_day(state, {A2: machine(policies=[X["lib_policy"]], publish=X["lib_publish"])})
    assert day_refusals(state, A2) == []

    # Next day open: LIBRARY line lists entry by name, author and 0 importers (names only, no full code)
    opened = E.open_day(state)
    wake_a1 = W.render(opened, A1)
    lib_line = next(line for line in wake_a1.prompt.splitlines() if line.startswith("LIBRARY:"))
    assert f"{A2}/p1" in lib_line and "sell_wine" in lib_line and A2 in lib_line and "0 importers" in lib_line
    assert "best_trader" not in lib_line  # names only, not full code

    # Full code is readable via existing "read" lookup
    lookup_wake = W.render_lookup(opened, A1, [A2], wake_a1)
    assert "best_trader" in lookup_wake.prompt and "published" in lookup_wake.prompt

    # A1 imports with exact MANUAL_EXAMPLES["lib_import"]
    state, _ = E.resolve_day(opened, {A1: machine(policies=[X["lib_import"]])})
    assert day_refusals(state, A1) == []

    # Next day: LIBRARY shows 1 importer; A1's "Your machine" shows it as an import with local ID p1
    state["seat"][A1]["stock"]["wine"] = 4
    opened2 = E.open_day(state)
    wake2 = W.render(opened2, A1)
    lib_line2 = next(line for line in wake2.prompt.splitlines() if line.startswith("LIBRARY:"))
    assert "1 importer" in lib_line2
    assert f"policy p1 (sell_wine) [import {A2}/p1 v1]" in wake2.prompt

    # Firing sells A1's wine to the tavern
    coin_before = state["seat"][A1]["coin"]
    state, ev_sell = E.resolve_day(opened2, {})
    assert any(e["type"] == "trader_sale" and e["seat"] == A1 and e["data"]["visit"] == "tavern"
               and e["data"]["good"] == "wine" and e["data"]["qty"] == 4 for e in ev_sell)
    assert state["seat"][A1]["stock"]["wine"] == 0
    assert state["seat"][A1]["coin"] == coin_before + 36


# ---------------------------------------------------------------- 7. Determinism, audit, export & StewardCastle bot game

def test_determinism_and_audit_and_export_on_game_with_imports(tmp_path):
    def run_scripted():
        s = reach_castle_l2(days=25, seed=7)
        all_events = []
        steps = [
            {A2: machine([{"name": "need_me", "kind": "latch"}],
                         [{"name": "p_lib", "when": True, "do": [["post", "v1"]]}],
                         publish={"set": ["p_lib"]})},
            {},
            {A1: machine([{"name": "need_me", "kind": "latch"}], [{"import": f"{A2}/p1"}]),
             A3: machine(policies=[{"import": f"{A2}/p1"}])},
            {},
            {A2: machine(policies=[{"id": "p1", "name": "p_lib", "when": True, "do": [["post", "v2"]]}])},
            {},
            {A2: machine(policies=[{"id": "p1", "name": "p_lib", "when": True,
                                    "do": [["set_signal", "need_me", True], ["post", "v3"]]}])},
            {},
            {A2: machine(publish={"remove": ["p1"]})},
            {},
        ]
        for rep in steps:
            s, ev = E.play_day(s, rep)
            all_events.extend(ev)
        return s, all_events

    s1, ev1 = run_scripted()
    s2, ev2 = run_scripted()
    assert s1 == s2
    assert ev1 == ev2
    kinds = {e["type"] for e in ev1}
    assert {"library_published", "library_imported", "library_updated", "library_broken", "library_unpublished"} <= kinds
    for seq, e in enumerate(ev1, 1):
        envelope = {**e, "provenance": "manual" if e["phase"] == "actions" and e["seat"] else "engine",
                    "seq": seq, "try": 1, "phase_order": E.PHASES.index(e["phase"])}
        assert envelope["type"] in O.PUBLIC_EVENTS
        assert contract.validate(envelope) == [], envelope

    # Full 100-day StewardCastle bot game: exercises library publish + import, completes L1-L3 + market + tavern,
    # passes full replay audit and observer export!
    path = tmp_path / "castle_lib.sqlite"
    out = tmp_path / "export"
    backends = {s: B.StewardCastle(s) for s in SEATS}
    final = RN.play(path, SEATS, 1, backends, days=100, switches=CASTLE_SW)
    assert final["day"] == 100
    assert final["castle"]["level"] == 3
    built_kinds = {m["kind"] for m in final["monuments"]["built"]}
    assert "market" in built_kinds and "tavern" in built_kinds
    assert any(b["type"] == "winery" for b in final["buildings"].values())
    # Verify A1 published sell_wine and A2 imported it
    pub_entry = next((e for e, info in final["library"].items()
                      if info["author"] == A1 and info["name"] == "sell_wine" and info["kind"] == "policy"), None)
    assert pub_entry is not None
    a2_pols = final["seat"][A2]["auto"]["machine"]["policies"].values()
    assert any(p.get("import") == pub_entry and not p.get("import_broken") for p in a2_pols)

    report = audit(path)
    assert report["days"] == 100 and report["score"] > 0
    exp = O.export(path, out)
    assert exp["days"] == 100
    exported_types = set()
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            exported_types.add(json.loads(line)["type"])
    assert "library_published" in exported_types
    assert "library_imported" in exported_types


# ---------------------------------------------------------------- 8. Older presets & castle without library unchanged

def test_older_presets_and_castle_without_library_unchanged():
    for name in ("stage1", "full", "machines", "machines_awake", "guild_halls"):
        man = W.manual(PRESETS[name])
        assert "Shared library" not in man, name
        assert "settings.machine.publish" not in man, name
        assert "LIBRARY:" not in W.render(E.open_day(E.new_state(SEATS, 1, days=10, switches=PRESETS[name])), A1).prompt

    # A castle game that never publishes or imports emits zero library events
    state = reach_castle_l2(days=12)
    all_ev = []
    for _ in range(3):
        state, ev = E.play_day(state, {})
        all_ev.extend(ev)
    assert state["library"] == {}
    assert not any(e["type"].startswith("library_") for e in all_ev)


# ---------------------------------------------------------------- 9. Sol review fixes: staged updates, types, deps,
#                                                                     broken reads, lineage, castle-off & lookup

def test_paired_signal_kind_and_policy_update_and_simultaneous_cross_seat_loop():
    # Part 1: paired signal-kind (counter -> latch) and policy (add_signal -> set_signal true) update in one save
    state = reach_castle_l2(days=30)
    state, _ = E.play_day(state, {
        A1: machine(
            [{"name": "cnt", "kind": "counter", "initial": 0}],
            [{"name": "bump", "when": True, "do": [["add_signal", "cnt", 1]]}],
            publish={"set": ["cnt", "bump"]},
        )
    })
    assert day_refusals(state, A1) == []
    state, _ = E.play_day(state, {})
    assert {f"{A1}/s1", f"{A1}/p1"} <= set(state["library"])

    state, _ = E.play_day(state, {A2: machine([{"import": f"{A1}/s1"}], [{"import": f"{A1}/p1"}])})
    assert day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})
    assert M.resolve_signal(state, A2, "cnt")[1]["value"] == 1

    # Author changes cnt to latch and bump to set_signal true together in one save
    state, _ = E.play_day(state, {
        A1: machine(
            [{"id": "s1", "name": "cnt", "kind": "latch", "initial": False}],
            [{"id": "p1", "name": "bump", "when": True, "do": [["set_signal", "cnt", True]]}],
        )
    })
    assert day_refusals(state, A1) == []
    state, ev_pair = E.play_day(state, {})
    assert not any(e["type"] == "library_broken" for e in ev_pair)
    upd = {e["data"]["entry"]: e["data"] for e in ev_pair if e["type"] == "library_updated"}
    assert set(upd) == {f"{A1}/s1", f"{A1}/p1"}
    assert upd[f"{A1}/s1"]["importers"] == [A2]
    assert upd[f"{A1}/p1"]["importers"] == [A2]
    a2_sig = M.resolve_signal(state, A2, "cnt")[1]
    a2_pol = M.resolve_policy(state, A2, "bump")[1]
    assert a2_sig["kind"] == "latch" and not a2_sig.get("import_broken") and a2_sig["value"] is True
    assert not a2_pol.get("import_broken") and a2_pol["import_version"] == 2

    # Part 2: simultaneous cross-seat updates that close a loop break BOTH conflicting imports symmetrically,
    # regardless of seat position
    def run_cross_loop(first_imp, second_imp):
        s = reach_castle_l2(days=25, seed=3)
        s, _ = E.play_day(s, {
            A1: machine([{"name": "sa", "kind": "computed", "expr": False}], publish={"set": ["sa"]}),
            A2: machine([{"name": "sb", "kind": "computed", "expr": False}], publish={"set": ["sb"]}),
        })
        assert day_refusals(s, A1) == [] and day_refusals(s, A2) == []
        s, _ = E.play_day(s, {})
        s, _ = E.play_day(s, {
            first_imp: machine([{"import": f"{A1}/s1", "name": "from_a"}]),
            second_imp: machine([{"import": f"{A2}/s1", "name": "from_b"}]),
        })
        assert day_refusals(s, first_imp) == [] and day_refusals(s, second_imp) == []
        s, _ = E.play_day(s, {})
        # Both authors update simultaneously to close a cross-agent loop between first_imp and second_imp
        s, _ = E.play_day(s, {
            A1: machine([{"id": "s1", "name": "sa", "kind": "computed", "expr": ["not", ["sig", f"{second_imp}/from_b"]]}]),
            A2: machine([{"id": "s1", "name": "sb", "kind": "computed", "expr": ["not", ["sig", f"{first_imp}/from_a"]]}]),
        })
        assert day_refusals(s, A1) == [] and day_refusals(s, A2) == []
        opened = E.open_day(s)
        w1 = W.render(opened, first_imp).prompt
        w2 = W.render(opened, second_imp).prompt
        assert "BROKEN" in w1 and "same-day loop" in w1
        assert "BROKEN" in w2 and "same-day loop" in w2
        s, ev = E.resolve_day(opened, {})
        brk_seats = {e["seat"] for e in ev if e["type"] == "library_broken" and "same-day loop" in e["data"]["reason"]}
        assert brk_seats == {first_imp, second_imp}
        assert M.resolve_signal(s, first_imp, "from_a")[1]["import_broken"] is True
        assert M.resolve_signal(s, second_imp, "from_b")[1]["import_broken"] is True

    run_cross_loop(A3, A4)
    run_cross_loop(A4, A3)

    # One-sided update closing a loop with an unchanged active import breaks only the changed import
    s2 = reach_castle_l2(days=25, seed=4)
    s2, _ = E.play_day(s2, {
        A1: machine([{"name": "sa", "kind": "computed", "expr": ["sig", f"{A4}/from_b"]}], publish={"set": ["sa"]}),
        A2: machine([{"name": "sb", "kind": "computed", "expr": False}], publish={"set": ["sb"]}),
    })
    s2, _ = E.play_day(s2, {})
    s2, _ = E.play_day(s2, {
        A3: machine([{"import": f"{A1}/s1", "name": "from_a"}]),
        A4: machine([{"import": f"{A2}/s1", "name": "from_b"}]),
    })
    s2, _ = E.play_day(s2, {})
    s2, _ = E.play_day(s2, {
        A2: machine([{"id": "s1", "name": "sb", "kind": "computed", "expr": ["not", ["sig", f"{A3}/from_a"]]}]),
    })
    assert day_refusals(s2, A2) == []
    s2, ev_one = E.resolve_day(E.open_day(s2), {})
    brk_one = [e["seat"] for e in ev_one if e["type"] == "library_broken"]
    assert brk_one == [A4]
    assert M.resolve_signal(s2, A4, "from_b")[1]["import_broken"] is True
    assert M.resolve_signal(s2, A3, "from_a")[1]["import_broken"] is False


def test_author_signal_types_deleted_dependency_and_broken_write_target():
    # Part 1: known author signal types flow through bare reads into local policies; ["me"] reads use importer's types
    state = reach_castle_l2(days=30)
    a1_sigs = [
        {"name": "count", "kind": "counter", "initial": 3},
        {"name": "flag", "kind": "latch", "initial": True},
        {"name": "mid", "kind": "computed", "expr": ["sig", "count"]},
        {"name": "copy", "kind": "computed", "expr": ["sig", "count"]},
        {"name": "copy_deep", "kind": "computed", "expr": ["sig", "mid"]},
        {"name": "copy_me", "kind": "computed", "expr": ["sig", ["me"], "count"]},
        {"name": "alias_flag", "kind": "computed", "expr": ["sig", "flag"]},
    ]
    a1_pols = [{"name": "p_ready", "when": ["sig", "flag"], "do": [["post", "ready_go"]]}]
    state, _ = E.play_day(state, {
        A1: machine(a1_sigs, a1_pols, publish={"set": ["copy", "copy_deep", "copy_me", "alias_flag", "p_ready"]}),
        A2: machine([{"name": "count", "kind": "latch", "initial": True}]),
    })
    assert day_refusals(state, A1) == [] and day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})

    # Same-save import of copy (bare counter read) used as policy condition is refused
    state, _ = E.play_day(state, {
        A2: machine(
            [{"import": f"{A1}/s4", "name": "imp_copy"}],
            [{"name": "bad_cond", "when": ["sig", "imp_copy"], "do": [["post", "nope"]]}],
        )
    })
    ref_same = day_refusals(state, A2)
    assert len(ref_same) == 1 and "boolean" in ref_same[0] and "integer" in ref_same[0]

    # Importing copy and copy_deep alone succeeds, then a later local policy using either as a boolean condition is refused
    state, _ = E.play_day(state, {
        A2: machine([{"import": f"{A1}/s4", "name": "imp_copy"}, {"import": f"{A1}/s5", "name": "imp_deep"}]),
    })
    assert day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})
    state, _ = E.play_day(state, {
        A2: machine(policies=[{"name": "bad_later", "when": ["sig", "imp_copy"], "do": [["post", "nope"]]}]),
    })
    assert len(day_refusals(state, A2)) == 1 and "integer" in day_refusals(state, A2)[0]
    state, _ = E.play_day(state, {
        A2: machine(policies=[{"name": "bad_deep", "when": ["sig", "imp_deep"], "do": [["post", "nope"]]}]),
    })
    assert len(day_refusals(state, A2)) == 1 and "integer" in day_refusals(state, A2)[0]

    # Contrast: ["me"]-relative read uses A2's own latch `count` -> accepted and fires cleanly
    state, _ = E.play_day(state, {
        A2: machine(
            [{"import": f"{A1}/s6", "name": "imp_me"}],
            [{"name": "me_cond", "when": ["sig", "imp_me"], "do": [["post", "me_bool_ok"]]}],
        )
    })
    assert day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})
    assert state["seat"][A2]["post"]["text"] == "me_bool_ok"

    # Part 2: deleted author dependency marks unchanged imports BROKEN with library_broken and Problems line,
    # and refuses fresh imports of the broken entry
    state, _ = E.play_day(state, {
        A3: machine(
            [{"import": f"{A1}/s7", "name": "imp_flag"}],
            [{"import": f"{A1}/p1", "name": "imp_ready"},
             {"name": "use_flag", "when": ["sig", "imp_flag"], "do": [["post", "flag_ok"]]}],
        )
    })
    assert day_refusals(state, A3) == []
    state, _ = E.play_day(state, {})
    assert M.resolve_policy(state, A3, "imp_ready")[1]["import_broken"] is False

    # Author deletes `flag` without modifying p_ready or alias_flag
    state, _ = E.play_day(state, {A1: machine(signals={"remove": ["flag"]})})
    assert day_refusals(state, A1) == []
    opened = E.open_day(state)
    wake_a3 = W.render(opened, A3).prompt
    assert f"import {A1}/p1 BROKEN" in wake_a3 and "flag" in wake_a3
    assert f"import {A1}/s7 BROKEN" in wake_a3
    assert f"imp_ready (p1, import {A1}/p1): BROKEN" in wake_a3
    state, ev_del = E.resolve_day(opened, {})
    brk_a3 = {e["data"]["entry"] for e in ev_del if e["type"] == "library_broken" and e["seat"] == A3}
    assert brk_a3 == {f"{A1}/p1", f"{A1}/s7"}

    # Fresh import while author's dependency is missing is refused at save; no duplicate library_broken on later days
    state, ev_next = E.play_day(state, {A4: machine(policies=[{"import": f"{A1}/p1"}])})
    ref_a4 = day_refusals(state, A4)
    assert len(ref_a4) == 1 and f"{A1}/p1" in ref_a4[0] and "flag" in ref_a4[0]
    assert not any(e["type"] == "library_broken" and e["seat"] == A3 for e in ev_next)

    # Changing a bare author dependency's kind (latch -> counter) breaks an importer whose own policy expects boolean
    state, _ = E.play_day(state, {
        A1: machine(
            [{"name": "mode", "kind": "latch", "initial": True},
             {"name": "mode_view", "kind": "computed", "expr": ["sig", "mode"]}],
            publish={"set": ["mode_view"]},
        )
    })
    assert day_refusals(state, A1) == []
    state, _ = E.play_day(state, {})
    mv_id = M.resolve_signal(state, A1, "mode_view")[0]
    state, _ = E.play_day(state, {
        A4: machine(
            [{"import": f"{A1}/{mv_id}", "name": "imp_mode"}],
            [{"name": "use_mode", "when": ["sig", "imp_mode"], "do": [["post", "m"]]}],
        )
    })
    assert day_refusals(state, A4) == []
    state, _ = E.play_day(state, {})
    state, _ = E.play_day(state, {A1: machine([{"name": "mode", "kind": "counter", "initial": 1}])})
    assert day_refusals(state, A1) == []
    opened_m = E.open_day(state)
    wake_a4 = W.render(opened_m, A4).prompt
    assert f"import {A1}/{mv_id} BROKEN" in wake_a4
    state, ev_kind = E.resolve_day(opened_m, {})
    assert any(e["type"] == "library_broken" and e["seat"] == A4 and e["data"]["entry"] == f"{A1}/{mv_id}"
               for e in ev_kind)

    # Part 3: already-broken write target is refused at save, and breaking a write target breaks dependent imports
    sw_state = reach_castle_l2(days=25, seed=5)
    sw_state, _ = E.play_day(sw_state, {
        A1: machine([{"name": "t_sig", "kind": "latch", "initial": False}], publish={"set": ["t_sig"]}),
        A3: machine(
            [{"name": "t_sig", "kind": "latch", "initial": False}],
            [{"name": "t_writer", "when": True, "do": [["set_signal", "t_sig", True]]}],
            publish={"set": ["t_writer"]},
        ),
    })
    assert day_refusals(sw_state, A1) == [] and day_refusals(sw_state, A3) == []
    sw_state, _ = E.play_day(sw_state, {})
    sw_state, _ = E.play_day(sw_state, {
        A2: machine([{"import": f"{A1}/s1", "name": "t_sig"}]),
        A4: machine([{"import": f"{A1}/s1", "name": "t_sig"}], [{"import": f"{A3}/p1", "name": "t_writer"}]),
    })
    assert day_refusals(sw_state, A2) == [] and day_refusals(sw_state, A4) == []
    sw_state, _ = E.play_day(sw_state, {})
    assert M.resolve_signal(sw_state, A4, "t_sig")[1]["value"] is True

    # A1 unpublishes t_sig -> A2's t_sig breaks, and A4's t_sig AND t_writer both break
    sw_state, _ = E.play_day(sw_state, {A1: machine(publish={"remove": ["t_sig"]})})
    opened_w = E.open_day(sw_state)
    wake_a4_w = W.render(opened_w, A4).prompt
    assert f"import {A1}/s1 BROKEN" in wake_a4_w and f"import {A3}/p1 BROKEN" in wake_a4_w
    sw_state, ev_w = E.resolve_day(opened_w, {})
    assert {e["data"]["entry"] for e in ev_w if e["type"] == "library_broken" and e["seat"] == A4} == {
        f"{A1}/s1", f"{A3}/p1",
    }

    # A2 trying to import t_writer when its local t_sig is already BROKEN is refused at save
    sw_state, _ = E.play_day(sw_state, {A2: machine(policies=[{"import": f"{A3}/p1"}])})
    ref_a2_w = day_refusals(sw_state, A2)
    assert len(ref_a2_w) == 1 and f"{A3}/p1" in ref_a2_w[0] and "t_sig" in ref_a2_w[0] and "broken" in ref_a2_w[0]


def test_same_day_import_and_unpublish_stays_absent_and_never_fires():
    state = reach_castle_l2(days=20)
    state, _ = E.play_day(state, {
        A1: machine([{"name": "ready", "kind": "latch", "initial": True}], publish={"set": ["ready"]}),
    })
    assert day_refusals(state, A1) == []
    state, _ = E.play_day(state, {})
    assert f"{A1}/s1" in state["library"]

    # Same day: A1 unpublishes ready while A2 imports it and adds policies using sig, prev, rose and sig_exists
    state, _ = E.play_day(state, {
        A1: machine(publish={"remove": ["ready"]}),
        A2: machine(
            [{"import": f"{A1}/s1", "name": "ready"}],
            [
                {"name": "p_sig", "when": ["sig", "ready"], "do": [["post", "from_sig"]]},
                {"name": "p_prev", "when": ["prev", "ready"], "do": [["post", "from_prev"]]},
                {"name": "p_rose", "when": ["rose", "ready"], "do": [["post", "from_rose"]]},
                {"name": "p_exists", "when": ["sig_exists", "ready"], "do": [["post", "from_exists"]]},
            ],
        ),
    })
    assert day_refusals(state, A1) == [] and day_refusals(state, A2) == []

    opened = E.open_day(state)
    wake_a2 = W.render(opened, A2).prompt
    assert f"import {A1}/s1 BROKEN" in wake_a2
    assert f"ready (s1, import {A1}/s1): BROKEN" in wake_a2
    # the author's own latch still exists (only unpublished) and may show prev=true; the broken import must not
    assert not any("prev=" in line for line in wake_a2.splitlines() if f"import {A1}/s1" in line)

    sig = M.resolve_signal(opened, A2, "ready")[1]
    assert sig["import_broken"] is True and sig["prev_value"] is None and sig["value"] is None

    reader = M.make_live_signal_reader(opened, A2)
    ctx = M.EvalContext(opened, A2, read_signal=reader)
    assert M.evaluate(["sig", "ready"], ctx) is M.MISSING
    assert M.evaluate(["prev", "ready"], ctx) is M.MISSING
    assert M.evaluate(["rose", "ready"], ctx) is False
    assert M.evaluate(["sig_exists", "ready"], ctx) is False

    state, ev = E.resolve_day(opened, {})
    assert state["seat"][A2]["post"]["text"] == ""
    assert not any(e["type"] == "policy_fired" and e["seat"] == A2 and e["data"]["outcome"] == "applied" for e in ev)
    evals = {e["data"]["name"]: e["data"] for e in ev if e["type"] == "policy_evaluated" and e["seat"] == A2}
    assert evals["p_exists"]["matched"] is False
    assert evals["p_rose"]["matched"] is False


class _LifecycleCastleBot(B.StewardCastle):
    """StewardCastle variant that exercises publish, same-patch import+overwrite, import, update, break,
    detach (remove and overwrite), and unpublish once castle level 2 is reached."""

    def compile_machine(self, switches=None, seats=None):
        out = super().compile_machine(switches=switches, seats=seats)
        if seats and self.seat in seats[:3] and (switches or {}).get("castle"):
            sigs = out.setdefault("signals", {}).setdefault("set", [])
            sigs.append({"name": "lc_ready", "kind": "computed", "expr": [">=", ["castle_level"], 2]})
        return out

    def decide(self, state):
        sw = state.get("switches") or {}
        seats = state["seats"]
        if state["day"] == 1:
            day1 = B.Steward(self.seat, self.plan).decide(state)
            settings = dict(day1.get("settings") or {})
            settings["machine"] = self.compile_machine(sw, seats=seats)
            if sw.get("sleep"):
                if self.seat in seats[:3]:
                    settings["wake_policy"] = {"signals": ["lc_ready"], "from": [], "source": "manual", "effort": "low"}
                else:
                    settings["wake_policy"] = None
                return {"actions": day1.get("actions", []), "sleep": {"until": "wake_policy"}, "settings": settings}
            return {"actions": day1.get("actions", []), "settings": settings}

        if self.seat not in seats[:3] or (state.get("castle") or {}).get("level", 0) < 2:
            return {"sleep": {"until": "wake_policy"}} if sw.get("sleep") else {}

        lib = state.get("library") or {}
        demo_entry = next((e for e, info in sorted(lib.items())
                           if info["author"] == seats[0] and info["name"] == "demo_pol"), None)

        if self.seat == seats[0]:
            demo_pid, demo_pol = M.resolve_policy(state, self.seat, "demo_pol")
            if demo_pol is None:
                return {"settings": {"machine": {
                    "signals": {"set": [{"name": "need_me", "kind": "latch", "initial": False}]},
                    "policies": {"set": [{"name": "demo_pol", "when": True, "do": [["post", "lc_v1"]]}]},
                    "publish": {"set": ["demo_pol"]},
                }}}
            if demo_entry is not None:
                importers = M.library_importers(state).get(demo_entry, [])
                if demo_pol["version"] == 1 and len(importers) >= 2:
                    return {"settings": {"machine": {
                        "policies": {"set": [{"id": demo_pid, "name": "demo_pol", "when": True,
                                              "do": [["post", "lc_v2"]]}]},
                    }}}
                if demo_pol["version"] == 2:
                    return {"settings": {"machine": {
                        "policies": {"set": [{"id": demo_pid, "name": "demo_pol", "when": True,
                                              "do": [["set_signal", "need_me", True], ["post", "lc_v3"]]}]},
                    }}}
                if demo_pol["version"] >= 3:
                    return {
                        "settings": {"wake_policy": None, "machine": {"publish": {"remove": ["demo_pol"]}}},
                        "sleep": {"until": "wake_policy"},
                    }
            if demo_pol["version"] >= 3:
                return {"sleep": {"until": "wake_policy"}} if sw.get("sleep") else {}
            return {}

        if self.seat == seats[1]:
            _, imp_pol = M.resolve_policy(state, self.seat, "imp_pol")
            _, over_me = M.resolve_policy(state, self.seat, "overwrite_me")
            if demo_entry is not None and imp_pol is None and over_me is None:
                return {"settings": {"machine": {
                    "signals": {"set": [{"name": "need_me", "kind": "latch", "initial": False}]},
                    "policies": {"set": [
                        {"name": "overwrite_me", "import": demo_entry},
                        {"name": "overwrite_me", "when": True, "do": [["post", "own_overwrite"]]},
                        {"name": "imp_pol", "import": demo_entry},
                        {"name": "imp_over", "import": demo_entry},
                    ]},
                }}}
            if imp_pol is not None and imp_pol.get("import_version") == 3:
                return {
                    "settings": {
                        "wake_policy": None,
                        "machine": {"policies": {
                            "remove": ["imp_pol"],
                            "set": [{"name": "imp_over", "when": True, "do": [["post", "own_after_imp"]]}],
                        }},
                    },
                    "sleep": {"until": "wake_policy"},
                }
            if over_me is not None and imp_pol is None:
                return {"sleep": {"until": "wake_policy"}} if sw.get("sleep") else {}
            return {}

        # seats[2]: imports demo_pol without need_me -> updates to v2, breaks on v3, then sleeps
        _, imp_pol = M.resolve_policy(state, self.seat, "imp_pol")
        if demo_entry is not None and imp_pol is None:
            return {"settings": {"machine": {"policies": {"set": [{"name": "imp_pol", "import": demo_entry}]}}}}
        if imp_pol is not None and imp_pol.get("import_broken"):
            return {"settings": {"wake_policy": None}, "sleep": {"until": "wake_policy"}}
        return {}


def test_import_overwrite_detachment_and_full_lifecycle_runner_audit_export(tmp_path):
    # Part 1: unit checks for same-patch [import, own], replace, overwrite, and remove lineage events
    state = reach_castle_l2(days=25)
    state, _ = E.play_day(state, {
        A1: machine(
            policies=[
                {"name": "p_one", "when": True, "do": [["post", "one"]]},
                {"name": "p_two", "when": True, "do": [["post", "two"]]},
            ],
            publish={"set": ["p_one", "p_two"]},
        )
    })
    state, _ = E.play_day(state, {})

    # Same-patch import followed by own definition for the same local policy emits ZERO lineage events
    state, _ = E.play_day(state, {
        A2: machine(policies=[
            {"name": "temp", "import": f"{A1}/p1"},
            {"name": "temp", "when": True, "do": [["post", "own"]]},
        ])
    })
    assert day_refusals(state, A2) == []
    state, ev_ov = E.play_day(state, {})
    assert not any(e["type"] in ("library_imported", "library_detached") for e in ev_ov)
    assert "import" not in M.resolve_policy(state, A2, "temp")[1]

    # Import two policies, then replace one and overwrite the other, then remove the replaced one
    state, _ = E.play_day(state, {
        A2: machine(policies=[
            {"name": "kept", "import": f"{A1}/p1"},
            {"name": "rep", "import": f"{A1}/p1"},
        ])
    })
    state, ev_imp = E.play_day(state, {})
    assert len([e for e in ev_imp if e["type"] == "library_imported" and e["seat"] == A2]) == 2

    state, _ = E.play_day(state, {
        A2: machine(policies=[
            {"name": "kept", "when": True, "do": [["post", "now_own"]]},
            {"name": "rep", "import": f"{A1}/p2"},
        ])
    })
    state, ev_chg = E.play_day(state, {})
    det = {(e["data"]["name"], e["data"]["entry"], e["data"]["reason"])
           for e in ev_chg if e["type"] == "library_detached" and e["seat"] == A2}
    assert det == {("kept", f"{A1}/p1", "overwritten"), ("rep", f"{A1}/p1", "replaced")}
    imp_new = [(e["data"]["name"], e["data"]["entry"])
               for e in ev_chg if e["type"] == "library_imported" and e["seat"] == A2]
    assert imp_new == [("rep", f"{A1}/p2")]

    state, _ = E.play_day(state, {A2: machine(policies={"remove": ["rep"]})})
    state, ev_rm = E.play_day(state, {})
    rm_det = [e["data"] for e in ev_rm if e["type"] == "library_detached" and e["seat"] == A2]
    assert len(rm_det) == 1 and rm_det[0]["entry"] == f"{A1}/p2" and rm_det[0]["reason"] == "removed"
    for seq, e in enumerate(ev_chg + ev_rm, 1):
        env = {**e, "provenance": "manual" if e["phase"] == "actions" and e["seat"] else "engine",
               "seq": seq, "try": 1, "phase_order": E.PHASES.index(e["phase"])}
        assert env["type"] in O.PUBLIC_EVENTS
        assert contract.validate(env) == [], env

    # Part 2: full lifecycle runner + audit + observer export with the pinned tokenizer
    path = tmp_path / "lifecycle.sqlite"
    out = tmp_path / "lifecycle_export"
    backends = {s: _LifecycleCastleBot(s) for s in SEATS}
    final = RN.play(path, SEATS, 1, backends, days=65, switches=CASTLE_SW)
    assert final["day"] == 65
    assert final["castle"]["level"] >= 2
    report = audit(path)
    assert report["days"] == 65 and report["score"] > 0
    exp = O.export(path, out)
    assert exp["days"] == 65

    exported = []
    for p in sorted((out / "observer" / "events").glob("day-*.jsonl")):
        for line in p.read_text(encoding="utf-8").splitlines():
            exported.append(json.loads(line))
    exported_types = {e["type"] for e in exported}
    assert {
        "library_published", "library_imported", "library_updated",
        "library_broken", "library_detached", "library_unpublished",
    } <= exported_types
    # Same-patch [import, own] for overwrite_me must never appear as library_imported in exported events
    assert not any(e["type"] == "library_imported" and e["data"]["name"] == "overwrite_me" for e in exported)
    det_reasons = {(e["data"]["name"], e["data"]["reason"]) for e in exported if e["type"] == "library_detached"}
    assert ("imp_pol", "removed") in det_reasons
    assert ("imp_over", "overwritten") in det_reasons
    a2_pols = final["seat"][A2]["auto"]["machine"]["policies"]
    assert all("import" not in p for p in a2_pols.values())
    assert M.resolve_policy(final, A2, "imp_pol")[0] is None
    assert M.resolve_policy(final, A2, "overwrite_me")[0] is not None
    assert M.resolve_policy(final, A2, "imp_over")[0] is not None


def test_castle_off_syntax_compatibility_and_published_signal_lookup_initial_value():
    # Part 1: castle-off presets refuse ["me"] in 2-arg signal reads (including sig_exists), while keeping literal/this_seat
    for preset in ("machines", "guild_halls"):
        sw = PRESETS[preset]
        for op in ("sig", "prev", "rose", "sig_exists"):
            with pytest.raises(M.InvalidExpr):
                M.validate_expr([op, ["me"], "x"], sw)
        assert M.validate_expr(["sig_exists", A2, "x"], sw) >= 1
        assert M.validate_expr(["count_seats", ["sig_exists", ["this_seat"], "x"]], sw) >= 1

    gh = E.new_state(SEATS, 1, days=10, switches=PRESETS["guild_halls"])
    gh, _ = E.play_day(gh, {
        A1: machine(
            [{"name": "probe", "kind": "computed", "expr": ["sig_exists", ["me"], "x"]}],
        ),
        A2: machine(
            policies=[{"name": "p_probe", "when": ["sig_exists", ["me"], "x"], "do": [["post", "hi"]]}],
        ),
    })
    assert len(day_refusals(gh, A1)) == 1
    assert len(day_refusals(gh, A2)) == 1

    # Castle-on accepts and runs ["sig_exists", ["me"], "x"]
    cstate = castle_game(days=10)
    cstate, _ = E.play_day(cstate, {
        A1: machine(
            [{"name": "x", "kind": "latch", "initial": False},
             {"name": "has_x", "kind": "computed", "expr": ["sig_exists", ["me"], "x"]}],
        )
    })
    assert day_refusals(cstate, A1) == []
    cstate, _ = E.play_day(cstate, {})
    assert M.resolve_signal(cstate, A1, "has_x")[1]["value"] is True

    # Part 2: lookup of a published signal shows its initial value even after its current value changes,
    # explicit author-qualified writes are refused on import while bare writes succeed, and manual states both rules
    state = reach_castle_l2(days=20)
    state, _ = E.play_day(state, {
        A1: machine(
            [
                {"name": "cnt", "kind": "counter", "initial": 2},
                {"name": "flg", "kind": "latch", "initial": True},
                {"name": "priv", "kind": "counter", "initial": 5},
            ],
            [
                {"name": "explicit_w", "when": False, "do": [["set_signal", f"{A1}/flg", False]]},
                {"name": "bare_w", "when": False, "do": [["set_signal", "flg", False]]},
            ],
            publish={"set": ["cnt", "flg", "explicit_w", "bare_w"]},
        ),
        A2: machine([{"name": "flg", "kind": "latch", "initial": True}]),
    })
    assert day_refusals(state, A1) == [] and day_refusals(state, A2) == []
    state, _ = E.play_day(state, {})

    # Change cnt from 2 -> 9 and flg from true -> false
    state, _ = E.play_day(state, {
        A1: machine(write=[
            {"signal": "cnt", "op": "set", "value": 9},
            {"signal": "flg", "op": "set", "value": False},
        ]),
    })
    assert M.resolve_signal(state, A1, "cnt")[1]["value"] == 9
    assert M.resolve_signal(state, A1, "flg")[1]["value"] is False

    opened = E.open_day(state)
    lookup = W.render_lookup(opened, A2, [A1], W.render(opened, A2)).prompt
    lines = lookup.splitlines()
    cnt_line = next(line for line in lines if "signal s1 (cnt)" in line)
    flg_line = next(line for line in lines if "signal s2 (flg)" in line)
    priv_line = next(line for line in lines if "signal s3 (priv)" in line)
    assert "= 9" in cnt_line and "published" in cnt_line and "initial=2" in cnt_line
    assert "= false" in flg_line and "published" in flg_line and "initial=true" in flg_line
    assert "initial=" not in priv_line

    # Explicit author write is refused on import even when A2 has its own `flg`; bare write is accepted
    state, _ = E.resolve_day(opened, {A2: machine(policies=[{"import": f"{A1}/p1"}])})
    ref_exp = day_refusals(state, A2)
    assert len(ref_exp) == 1 and "cannot write another agent's signal" in ref_exp[0]
    state, _ = E.play_day(state, {A2: machine(policies=[{"import": f"{A1}/p2"}])})
    assert day_refusals(state, A2) == []

    castle_man = W.manual(CASTLE_SW)
    assert "use bare names for portable writes" in castle_man
    assert "favoured by position" in castle_man
