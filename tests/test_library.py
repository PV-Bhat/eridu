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
