"""Regression tests for every defect in Sol's review (docs/reviews/e10-build-sol.md) plus the combined end-to-end
mock game (repeated lookups + failed continuation + cross-seat signal cycle + staffed guild halls)."""

import pytest
import json
import tempfile
import unittest
from pathlib import Path

from eridu import automation as A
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
SW_M = {**PRESETS["machines"], "shared_actions": 4, "policy_actions": 0}  # accounting tests written for 4 shared actions; tests/test_action_split.py tests the 3 + 2 split
SW_GH = {**PRESETS["guild_halls"], "shared_actions": 4, "policy_actions": 0}


def game(switches=SW_M, days=15, seed=3):
    return E.new_state(SEATS, seed, days=days, switches=switches)


def play_day(state, replies=None):
    return E.play_day(state, replies or {})


class TestSolCriticalAndSignals(unittest.TestCase):
    def test_1_long_400_signal_chain_in_policy_does_not_raise_recursion_error(self):
        """Sol #1 (Critical): 400 computed signals reading each other in a chain must evaluate iteratively."""
        s = game()
        sigs = [{"name": "chain_0", "kind": "computed", "expr": 42}]
        for i in range(1, 400):
            sigs.append({"name": f"chain_{i}", "kind": "computed", "expr": ["sig", f"chain_{i - 1}"]})
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": sigs},
                "policies": {"set": [{
                    "name": "read_chain",
                    "when": ["==", ["sig", "chain_399"], 42],
                    "do": [["list", "bread", 3, 2]],
                }]},
            }}}
        })
        s, ev = play_day(s)
        f = [e for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"]
        self.assertEqual(len(f), 1)
        self.assertEqual(f[0]["data"]["outcome"], "applied")
        self.assertEqual(s["seat"]["Agent-1"]["listings"]["bread"], {"remaining": 3, "keep": 2})

    def test_4_policy_and_computed_signal_agree_after_explicit_prev(self):
        """The delayed edge breaks the numeric loop. The policy reads the same result."""
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [
                    {"name": "a", "kind": "computed", "expr": ["+", ["prev", "Agent-2/b"], 1], "initial": 0},
                    {"name": "observed_a", "kind": "counter", "initial": -1},
                ]},
                "policies": {"set": [{
                    "name": "record_a",
                    "when": True,
                    "do": [["set_signal", "observed_a", ["sig", "a"]]],
                }]},
            }}},
            "Agent-2": {"settings": {"machine": {
                "signals": {"set": [
                    {"name": "b", "kind": "computed", "expr": ["+", ["sig", "Agent-1/a"], 10], "initial": 0},
                ]},
            }}},
        })
        s, ev = play_day(s)
        _, sa = M.resolve_signal(s, "Agent-1", "a")
        _, sb = M.resolve_signal(s, "Agent-2", "b")
        _, obs = M.resolve_signal(s, "Agent-1", "observed_a")
        self.assertEqual((sa["value"], sb["value"]), (1, 11))
        self.assertEqual(obs["live_value"], 1)

    def test_5_dynamic_signal_ref_via_if_or_this_seat_resolves_same_day_without_lag(self):
        """Sol #5: dynamic acyclic reference selected through `if` must read today's value (42), not yesterday's 0!"""
        s = game()
        # Agent-1/reader dynamically picks Agent-4/source via `if` (Agent-1 < Agent-4 so Agent-1 runs first in static order!)
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [
                    {"name": "reader", "kind": "computed",
                     "expr": ["if", True, ["sig", "Agent-4/source"], ["sig", "Agent-2/none"]], "initial": 0},
                ]},
            }}},
            "Agent-4": {"settings": {"machine": {
                "signals": {"set": [
                    {"name": "source", "kind": "computed", "expr": 42, "initial": 0},
                ]},
            }}},
        })
        s, ev = play_day(s)
        _, r = M.resolve_signal(s, "Agent-1", "reader")
        self.assertEqual(r["value"], 42)
        self.assertFalse(r["cycle_fallback"])

    def test_6_evaluation_budget_meters_zero_arg_steps_and_failed_nested_signals(self):
        """Sol #6: zero-arg `wake` steps cannot bypass seat_node_budget(s), and failed nested signal reads keep their node charges."""
        s = game()
        budget = M.seat_node_budget(s)
        # Exceeding step budget via many policies with zero-arg wakes
        n_policies = budget // 1000 + 2
        policies = [{"name": f"spam_{i}", "when": True, "do": [["wake"]] * 1000} for i in range(n_policies)]
        from unittest.mock import patch
        with patch.object(M, "NODE_BUDGET_PER_DAY", 2 * M.NODE_BUDGET_PER_DAY):
            s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"policies": {"set": policies}}}}})
        s, ev = play_day(s)
        wakes = [e for e in ev if e["type"] == "wake_scheduled" and e["seat"] == "Agent-1"]
        self.assertLess(len(wakes), budget)
        self.assertTrue(s["seat"]["Agent-1"]["auto"]["machine"]["budget_hit"])
        self.assertGreaterEqual(s["seat"]["Agent-1"]["auto"]["machine"]["nodes_used"], budget)

        # Verify shared 500 ms/day budget scales inversely with seat count: 6,500 at N=20, 26,000 at N=5 (4x)
        self.assertEqual(M.seat_node_budget(20), 6_500)
        self.assertEqual(M.seat_node_budget(5), 26_000)
        self.assertEqual(M.seat_node_budget(5), 4 * M.seat_node_budget(20))
        # A 5-seat game lets one seat run > 10,000 nodes; a 20-seat game caps it at 6,500
        s5 = E.new_state([f"Agent-{i}" for i in range(1, 6)], 1, days=5, switches=SW_M)
        policies10k = [{"name": f"w{i}", "when": True, "do": [["wake"]] * 1000} for i in range(10)]
        s5, _ = play_day(s5, {"Agent-1": {"settings": {"machine": {"policies": {"set": policies10k}}}}})
        s5, _ = play_day(s5)
        self.assertFalse(s5["seat"]["Agent-1"]["auto"]["machine"]["budget_hit"])
        self.assertGreater(s5["seat"]["Agent-1"]["auto"]["machine"]["nodes_used"], 10_000)

        s20 = E.new_state([f"Agent-{i}" for i in range(1, 21)], 1, days=5, switches=SW_M)
        with patch.object(M, "NODE_BUDGET_PER_DAY", 2 * M.NODE_BUDGET_PER_DAY):
            s20, _ = play_day(s20, {"Agent-1": {"settings": {"machine": {"policies": {"set": policies10k}}}}})
        s20, _ = play_day(s20)
        self.assertTrue(s20["seat"]["Agent-1"]["auto"]["machine"]["budget_hit"])
        self.assertGreaterEqual(s20["seat"]["Agent-1"]["auto"]["machine"]["nodes_used"], 6_500)
        self.assertLess(s20["seat"]["Agent-1"]["auto"]["machine"]["nodes_used"], 7_500)

        # Failed nested signal read keeps its node charges!
        s2 = game()
        expr_fail = ["+", 1, ["+", 2, ["+", 3, ["//", 1, 0]]]]
        s2, _ = play_day(s2, {
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [{"name": "boom", "kind": "computed", "expr": expr_fail}]},
                "policies": {"set": [{"name": "call_boom", "when": ["exists", ["sig", "boom"]], "do": [["wake"]]}]},
            }}}
        })
        s2, ev2 = play_day(s2)
        pe = [e for e in ev2 if e["type"] == "policy_evaluated" and e["seat"] == "Agent-1"]
        self.assertEqual(len(pe), 1)
        boom = next(e["data"] for e in ev2 if e["type"] == "signal_evaluated")
        self.assertGreater(boom["eval_nodes"], 5)
        self.assertTrue(boom["broken"] and boom["error"])
        self.assertEqual(pe[0]["data"]["reads"][0]["cause_eid"], next(
            e["eid"] for e in ev2 if e["type"] == "signal_evaluated"))


class TestSolAccountingAndPolicies(unittest.TestCase):
    def test_3_legacy_policies_cannot_double_dip_with_machine_policies(self):
        """Sol #3: under `machines`, legacy settings.signals/policies are refused so a seat cannot exceed 4 actions."""
        s = game()
        s["seat"]["Agent-1"]["stock"]["bread"] = 50
        s, _ = play_day(s, {
            "Agent-1": {"settings": {
                "signals": [{"id": "on", "kind": "coin", "op": ">=", "n": 0}],
                "policies": [{"id": "old", "when": "on", "do": {"give": "Agent-2", "good": "bread", "qty": 1}}],
                "machine": {"policies": {"set": [
                    {"name": f"m{i}", "when": True, "do": [["give", "Agent-2", "bread", 1]]} for i in range(5)
                ]}},
            }}
        })
        self.assertNotIn("signals", s["seat"]["Agent-1"]["auto"]["pending"])
        self.assertNotIn("policies", s["seat"]["Agent-1"]["auto"]["pending"])
        s, ev = play_day(s)
        self.assertEqual(s["seat"]["Agent-1"]["auto"]["signals"], [])
        self.assertEqual(s["seat"]["Agent-1"]["auto"]["policies"], [])
        gifts = [e for e in ev if e["type"] == "resource_flow" and e["seat"] == "Agent-1"
                 and e["data"]["cause"] == "give" and e["data"]["qty"] < 0]
        self.assertEqual(len(gifts), 4)

    def test_7_fill_closes_exact_selected_request_even_after_zero_qty_request(self):
        """Sol #7: a 0-bread request before a 3-bread request, or a capped fill on a 10-bread request, never double-pays."""
        s = game()
        s["seat"]["Agent-1"]["stock"]["bread"] = 20
        s, _ = play_day(s, {
            "Agent-2": {"messages": [
                {"to": "Agent-1", "text": "zero", "tag": {"kind": "request", "good": "bread", "number": 0}},
                {"to": "Agent-1", "text": "three", "tag": {"kind": "request", "good": "bread", "number": 3}},
            ]},
            "Agent-1": {"settings": {"machine": {"policies": {"set": [
                {"name": "f1", "when": True, "do": [["fill", "bread", 5]]},
                {"name": "f2", "when": True, "do": [["fill", "bread", 5]]},
            ]}}}},
        })
        s, ev = play_day(s)
        f = [e["data"] for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"]
        self.assertEqual([x["outcome"] for x in f], ["applied", "refused"])
        self.assertEqual(s["messages"]["m1"].get("filled", False), False)
        self.assertTrue(s["messages"]["m2"].get("filled"))

    def test_9_resolve_day_validates_lookups_switch_and_balance(self):
        """Sol #9: resolve_day rejects lookups when machines is off or credits beyond 2 free machines are insufficient."""
        s_off = E.open_day(E.new_state(SEATS, 1, days=5, switches=PRESETS["thrift"]))
        with self.assertRaises(ValueError):
            E.resolve_day(s_off, {}, lookups={"Agent-1": {"steps": 1, "targets": [["Agent-2"]]}})
        s_on = E.open_day(game())
        # Day 1 open spent 2 credits (medium) from 2 grant -> balance is 0!
        # First 2 machines in a wake are free (0 credits), so 2 succeeds:
        _, ev_free = E.resolve_day(s_on, {}, lookups={"Agent-1": {"steps": 1, "targets": [["Agent-2", "Agent-3"]]}})
        lk = [e for e in ev_free if e["type"] == "compute_lookup" and e["seat"] == "Agent-1"]
        self.assertEqual(lk[0]["data"]["credits"], 0)
        # 3 machines requires 1 credit (> 0 balance) -> rejected!
        with self.assertRaises(ValueError):
            E.resolve_day(s_on, {}, lookups={"Agent-1": {"steps": 1, "targets": [["Agent-2", "Agent-3", "Agent-4"]]}})

    def test_10_refused_economic_action_on_deleted_signal_still_spends_action_slot(self):
        """Sol #10: an economic step whose argument hits a missing/deleted signal still consumes 1 action slot."""
        s = game()
        s["seat"]["Agent-1"]["stock"]["bread"] = 30
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [
                {"name": "bad_give", "when": True, "do": [["give", "Agent-2", "bread", ["sig", "Agent-2/gone"]]]},
                *[{"name": f"g{i}", "when": True, "do": [["give", "Agent-2", "bread", 1]]} for i in range(4)],
            ]}}}}
        })
        s, ev = play_day(s)
        gifts = [e for e in ev if e["type"] == "resource_flow" and e["seat"] == "Agent-1"
                 and e["data"]["cause"] == "give" and e["data"]["qty"] < 0]
        # 1 slot spent on refused bad_give -> at most 3 gifts succeed (total 4 actions)!
        self.assertEqual(len(gifts), 3)

    def test_11_sig_exists_and_false_branch_reads_are_recorded_in_trace(self):
        """Sol #11: sig_exists and false-with-no-else policies emit their signal reads into the trace."""
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [
                {"name": "check_missing", "when": ["sig_exists", "Agent-2/nope"], "do": [["wake"]]},
            ]}}}}
        })
        s, ev = play_day(s)
        pe = [e for e in ev if e["type"] == "policy_evaluated" and e["seat"] == "Agent-1"]
        self.assertEqual(len(pe), 1)
        self.assertFalse(pe[0]["data"]["matched"])
        self.assertEqual(pe[0]["data"]["reads"][0]["mode"], "exists")
        self.assertFalse(pe[0]["data"]["reads"][0]["value"])

    def test_13_policies_can_broadcast_tell_group_message_and_update_post(self):
        """Sol #13: sleeping machines can send free-text direct/group/broadcast messages and update public posts."""
        sw = {**SW_M, "groups": True}
        s = game(switches=sw)
        s, _ = play_day(s, {
            "Agent-1": {
                "sleep": {"until": "wake_policy"},
                "settings": {"wake_policy": None, "machine": {"policies": {"set": [{
                    "name": "coord",
                    "when": True,
                    "do": [
                        ["tell", "Agent-2", "direct from machine"],
                        ["group_message", ["Agent-2", "Agent-3"], "group from machine"],
                        ["broadcast", "alert to all from machine"],
                        ["post", "machine status board v1"],
                    ],
                }]}}},
            }
        })
        s, ev = play_day(s)
        self.assertFalse(s["seat"]["Agent-1"]["auto"]["awake"])
        self.assertEqual(s["seat"]["Agent-1"]["post"]["text"], "machine status board v1")
        msgs = [m for m in s["messages"].values() if m["from"] == "Agent-1"]
        self.assertEqual(len(msgs), 3)
        self.assertTrue(any(m["broadcast"] and m["text"] == "alert to all from machine" for m in msgs))
        self.assertTrue(any(m.get("group") and m["text"] == "group from machine" for m in msgs))
        self.assertTrue(any(not m["broadcast"] and not m.get("group") and m["text"] == "direct from machine" for m in msgs))

    def test_14_and_15_decode_gates_read_off_and_wake_shows_yesterday_nodes_and_true_3d_window(self):
        """Sol #14 & #15: `read` ignored in prose when machines=False; unaffordable lookup logged; wake shows yesterday nodes and idle days."""
        prose = 'First note {"read": ["Agent-2"]}. My reply: {"actions": []}'
        self.assertEqual(RN.decode(prose, machines=False), {"actions": []})
        self.assertEqual(RN.decode(prose, machines=True), "unparseable")
        # Unaffordable lookup logs explicit refusal
        s = game()
        s, _ = play_day(s, {"Agent-1": {"read": ["Agent-2"]}})
        self.assertTrue(any("refused lookup" in x["text"] for x in s["log"]["Agent-1"]))
        # Wake reports nodes_used_yesterday before the current day's settle, and 3-day window with idle days
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [
                {"name": "day2_only", "when": ["==", ["day"], 2], "do": [["list", "bread", 2, 5]]},
            ]}}}}
        })
        for _ in range(5):                                   # advance to day 6 (day 2 firing is > 3 days ago!)
            s, _ = play_day(s)
        opened = E.open_day(s)
        w = W.render(opened, "Agent-1", [])
        self.assertIn("nodes used yesterday:", w.prompt)
        self.assertIn("today settles after manual actions", w.prompt)
        self.assertIn("d4 idle, d5 idle, d6 idle", w.prompt)
        self.assertNotIn("d2 applied", w.prompt)

    def test_q2_raised_name_limit_and_uncapped_value_first_compute_transfer(self):
        """Q2: names > 40 chars (up to 120) accepted; value_first compute transfer > R.MAX_QTY accepted."""
        s = game()
        long_name = "supply_chain_signal_for_cloth_and_furniture_coordination_v2"
        self.assertGreater(len(long_name), 40)
        s["seat"]["Agent-1"]["auto"]["balance"] = R.MAX_QTY + 50
        s, _ = play_day(s, {
            "Agent-1": {
                "compute": {"give": {"Agent-2": R.MAX_QTY + 10}},
                "settings": {"machine": {"signals": {"set": [{"name": long_name, "kind": "latch"}]}}},
            }
        })
        s, ev = play_day(s)
        self.assertIsNotNone(M.resolve_signal(s, "Agent-1", long_name)[1])
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual(moves[0]["moved"], R.MAX_QTY + 10)


class CombinedEndToEndBot(B.Bot):
    """Combined scenario requested by Sol before merge:
    - Cross-seat signal cycle between Agent-1 and Agent-2 (`a = prev(b) + 1`, `b = a + 10`)
    - Repeated lookups by Agent-1 on day 4 (2 lookup steps -> 2 credits)
    - Failed lookup continuation by Agent-2 on day 5 (step 1 succeeds with lookup, step 2 fails all retries ->
      day commits with 1 failed seat, completed lookup is charged, wake refunded, step-1 delivery proved, streak recorded!)
    - Castle level 1 completed and guild hall staffed on Agent-3 granting +2 policy actions (6 total policy gifts/lists!).
    """

    def __init__(self, seat):
        super().__init__(seat)
        self.calls = {}

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        self.calls[day] = self.calls.get(day, 0) + 1
        c = self.calls[day]

        if self.seat == "Agent-1":
            if day == 1:
                return {
                    "effort": "low",
                    "settings": {"machine": {
                        "signals": {"set": [
                            {"name": "a", "kind": "computed", "expr": ["+", ["prev", "Agent-2/b"], 1], "initial": 0},
                            {"name": "seen_a", "kind": "counter", "initial": -1},
                        ]},
                        "policies": {"set": [
                            {"name": "r_obs", "when": True, "do": [["set_signal", "seen_a", ["sig", "a"]]]},
                            {"name": "r_gift", "when": ["==", ["day"], 4], "do": [["give", "Agent-4", "bread", 1]]},
                        ]},
                    }},
                }, {"model_ids": ["bot"], "model_source": "requested"}
            if day == 4:
                # Repeated lookups: step 1 reads Agent-2, step 2 reads Agent-3, step 3 final reply
                if c == 1:
                    return {"read": ["Agent-2"]}, {"model_ids": ["bot"], "model_source": "requested"}
                if c == 2:
                    return {"read": ["Agent-3"]}, {"model_ids": ["bot"], "model_source": "requested"}
                return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}
            return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}

        if self.seat == "Agent-2":
            if day == 1:
                return {
                    "effort": "low",
                    "settings": {"machine": {
                        "signals": {"set": [
                            {"name": "b", "kind": "computed", "expr": ["+", ["sig", "Agent-1/a"], 10], "initial": 0},
                        ]},
                    }},
                }, {"model_ids": ["bot"], "model_source": "requested"}
            if day == 5:
                # Step 1 completes a lookup of Agent-1; step 2 fails ALL retries!
                if c == 1:
                    return {"read": ["Agent-1"]}, {"model_ids": ["bot"], "model_source": "requested"}
                return None, {"error": "injected continuation failure", "returncode": 1}
            return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}

        if self.seat == "Agent-3":
            # Build guild hall once castle L1 is complete (castle funded by Agent-3/Agent-4 in days 1-2 via initial stock boost?
            # We let Agent-3/Agent-4 deliver bread/timber/bricks/coin & complete castle if affordable, or build hall once level>=1)
            castle = self.state.get("castle") or {}
            if castle.get("level", 0) == 0:
                acts = []
                for g in R.TRADABLE:
                    need = castle["bill"].get(g, 0) - castle["delivered"].get(g, 0)
                    held = self.state["seat"][self.seat]["coin"] if g == "coin" else self.state["seat"][self.seat]["stock"][g]
                    if need > 0 and held > 0 and len(acts) < 4:
                        acts.append(["deliver", "castle", g, min(need, held)])
                return {"actions": acts, "effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}
            halls = [b for b in self.state["buildings"].values() if b["owner"] == self.seat and b["type"] == R.GUILD_HALL]
            if not halls:
                return {"actions": [["build", "guild hall"]], "effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}
            gh = halls[0]
            if gh["level"] >= 1 and not self.state["seat"][self.seat]["auto"]["machine"]["policies"]:
                policies = [{"name": f"gh_gift_{i}", "when": True, "do": [["give", "Agent-4", "bread", 1]]} for i in range(6)]
                return {
                    "effort": "low",
                    "settings": {"priority": [gh["id"]], "machine": {"policies": {"set": policies}}},
                }, {"model_ids": ["bot"], "model_source": "requested"}
            return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}

        # Agent-4 helps finish castle level 1 if needed
        castle = self.state.get("castle") or {}
        if castle.get("level", 0) == 0:
            acts = []
            for g in R.TRADABLE:
                need = castle["bill"].get(g, 0) - castle["delivered"].get(g, 0)
                held = self.state["seat"][self.seat]["coin"] if g == "coin" else self.state["seat"][self.seat]["stock"][g]
                if need > 0 and held > 0 and len(acts) < 4:
                    acts.append(["deliver", "castle", g, min(need, held)])
            return {"actions": acts, "effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}
        return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}


class TestCombinedEndToEndGame(unittest.TestCase):
    @pytest.mark.slow
    def test_repeated_lookups_failed_continuation_signal_cycle_and_guild_halls_agree_across_journal_audit_and_export(self):
        """Sol's pre-merge gate: one mock game combining all four hard features; journal, audit, and export agree."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, out = root / "game" / "run.sqlite", root / "export"
            path.parent.mkdir()

            class RealCombinedBot(B.Bot):
                def __init__(self, seat):
                    super().__init__(seat)
                    self.calls = {}

                def __call__(self, system, prompt, keys=None):
                    day = self.state["day"]
                    self.calls[day] = self.calls.get(day, 0) + 1
                    c = self.calls[day]
                    me = self.state["seat"][self.seat]
                    castle = self.state["castle"]
                    mine = [b for b in self.state["buildings"].values() if b["owner"] == self.seat]

                    # Day 4: Agent-1 does repeated lookups across 2 steps: 3 other machines (2 free + 1 paid) and
                    # its own seat, which is already in its wake and never counted
                    if self.seat == "Agent-1" and day == 4:
                        if c == 1:
                            return {"read": ["Agent-2", "Agent-3"]}, {"model_ids": ["bot"], "model_source": "requested"}
                        if c == 2:
                            return {"read": ["Agent-4", "Agent-1"]}, {"model_ids": ["bot"], "model_source": "requested"}
                    # Day 5: Agent-2's first lookup (3 machines, 1 credit) is delivered and proved; its second lookup
                    # is requested but every call carrying the result fails, so only the first is billed
                    if self.seat == "Agent-2" and day == 5:
                        if c == 1:
                            return {"read": ["Agent-1", "Agent-3", "Agent-4"]}, {"model_ids": ["bot"], "model_source": "requested"}
                        if c == 2:
                            return {"read": ["Agent-3"]}, {"model_ids": ["bot"], "model_source": "requested"}
                        return None, {"error": "injected continuation failure", "returncode": 1}

                    reply = {"effort": "low", "actions": [], "settings": {}}
                    # Day 1: set up cross-seat signal cycle between Agent-1 and Agent-2 + build cloth/furniture chains
                    if day == 1:
                        if self.seat == "Agent-1":
                            reply["settings"]["machine"] = {
                                "signals": {"set": [
                                    {"name": "a", "kind": "computed", "expr": ["+", ["prev", "Agent-2/b"], 1], "initial": 0},
                                    {"name": "seen_a", "kind": "counter", "initial": -1},
                                ]},
                                "policies": {"set": [
                                    {"name": "obs_a", "when": True, "do": [["set_signal", "seen_a", ["sig", "a"]]]},
                                ]},
                            }
                            reply["actions"] = [["build", "flax field"], ["build", "weavery"]]
                        elif self.seat == "Agent-2":
                            reply["settings"]["machine"] = {
                                "signals": {"set": [
                                    {"name": "b", "kind": "computed", "expr": ["+", ["sig", "Agent-1/a"], 10], "initial": 0},
                                ]},
                            }
                            reply["actions"] = [["build", "flax field"], ["build", "weavery"]]
                        elif self.seat == "Agent-3":
                            reply["actions"] = [["build", "woodlot"], ["build", "joinery"]]
                        elif self.seat == "Agent-4":
                            reply["actions"] = [["build", "farm"], ["build", "bakery"], ["build", "house"], ["build", "house"]]
                        return reply, {"model_ids": ["bot"], "model_source": "requested"}

                    # Staff cloth/furniture/bread chains until castle L1 is built
                    if castle["level"] == 0:
                        need_cloth = castle["bill"].get("cloth", 0) - castle["delivered"].get("cloth", 0) > 0
                        need_furn = castle["bill"].get("furniture", 0) - castle["delivered"].get("furniture", 0) > 0
                        want = set()
                        if self.seat in ("Agent-1", "Agent-2") and need_cloth:
                            want = {"flax field", "weavery"}
                        elif self.seat == "Agent-3" and need_furn:
                            want = {"woodlot", "joinery"}
                        else:
                            want = {"farm", "bakery"}
                        prio = [b["id"] for b in sorted(
                            (b for b in mine if b["type"] != "house" and b["level"] >= 1),
                            key=lambda b: (0 if b["type"] in want else 1, b["id"]),
                        )]
                        reply["settings"]["priority"] = prio
                        # Keep enough bread to keep both houses fed while producing cloth/furniture, plus guild hall cost on Agent-3
                        producing_other = (self.seat in ("Agent-1", "Agent-2") and need_cloth) or (
                            self.seat == "Agent-3" and need_furn)
                        for g in ("cloth", "furniture", "timber", "bricks", "coin", "bread"):
                            need = castle["bill"].get(g, 0) - castle["delivered"].get(g, 0)
                            held = me["coin"] if g == "coin" else me["stock"][g]
                            if g == "bread":
                                keep = 10 if producing_other else (6 if self.seat == "Agent-4" else 4)
                            elif self.seat == "Agent-3" and g == "timber":
                                keep = 3
                            elif self.seat == "Agent-3" and g == "bricks":
                                keep = 2
                            elif self.seat == "Agent-3" and g == "coin":
                                keep = 12
                            else:
                                keep = 0
                            spare = max(0, held - keep)
                            if need > 0 and spare > 0 and len(reply["actions"]) < 4:
                                reply["actions"].append(["deliver", "castle", g, min(need, spare)])
                        return reply, {"model_ids": ["bot"], "model_source": "requested"}

                    # Once castle L1 is complete: Agent-3 builds a guild hall, staffs it, and runs 6 policy gifts!
                    if self.seat == "Agent-3":
                        halls = [b for b in mine if b["type"] == R.GUILD_HALL]
                        if not halls:
                            reply["actions"] = [["build", "guild hall"]]
                        else:
                            gh = halls[0]
                            if gh["level"] >= 1:
                                reply["settings"]["priority"] = [gh["id"]]
                                if not me["auto"]["machine"]["policies"]:
                                    reply["settings"]["machine"] = {"policies": {"set": [
                                        {"name": f"gh_g{i}", "when": True, "do": [["give", "Agent-4", "coin", 1]]}
                                        for i in range(6)
                                    ]}}
                    return reply, {"model_ids": ["bot"], "model_source": "requested"}

            backends = {s: RealCombinedBot(s) for s in SEATS}
            days = 15
            final = RN.play(path, SEATS, 1, backends, days=days, switches=SW_GH)

            # 1. Full audit passes with zero errors (verifying every lookup step's delivery proofs, streaks, cycle, castle)
            rep = audit(path)
            self.assertEqual(rep["days"], days)
            # 2. Full observer export passes with zero errors (reconciling snapshots, phases, compute conservation)
            exp = O.export(path, out)
            self.assertEqual(exp["days"], days)

            # 3. Verify all 4 scenarios actually occurred in the exported public events:
            by_day = {}
            for d in range(1, days + 1):
                by_day[d] = [json.loads(line) for line in
                             (out / "observer" / "events" / f"day-{d:03d}.jsonl").read_text(encoding="utf-8").splitlines()]

            # (a) Day 4: Agent-1 inspected 3 other machines (1 credit; its own seat is not counted), AND delivery
            #     proofs exist for ALL 3 proved calls!
            lk4 = [e for e in by_day[4] if e["type"] == "compute_lookup" and e["seat"] == "Agent-1"]
            self.assertEqual((len(lk4), lk4[0]["data"]["steps"], lk4[0]["data"]["credits"], lk4[0]["data"]["targets"]),
                             (1, 2, 1, [["Agent-2", "Agent-3"], ["Agent-4"]]))
            proved_attempts_d4 = {e["data"]["attempt"] for e in by_day[4]
                                  if e["type"] == "channel_delivery_checked" and e["seat"] == "Agent-1"}
            self.assertEqual(len(proved_attempts_d4), 3)     # step 1, step 2, AND final step 3 all proved!

            # (b) Day 5: Agent-2's second lookup result never reached it -> wake failed + refunded; only the proved
            #     first lookup is billed (1 credit), step deliveries are still proved, and the streak counts day 5.
            wr5 = next(e for e in by_day[5] if e["type"] == "wake_resolved" and e["seat"] == "Agent-2")
            self.assertEqual(wr5["data"]["status"], "failed")
            lk5 = [e for e in by_day[5] if e["type"] == "compute_lookup" and e["seat"] == "Agent-2"]
            self.assertEqual((len(lk5), lk5[0]["data"]["steps"], lk5[0]["data"]["credits"], lk5[0]["data"]["targets"]),
                             (1, 1, 1, [["Agent-1", "Agent-3", "Agent-4"]]))
            rf5 = [e for e in by_day[5] if e["type"] == "compute_refund" and e["seat"] == "Agent-2"]
            self.assertEqual(len(rf5), 1)
            proved_d5 = [e for e in by_day[5] if e["type"] == "channel_delivery_checked" and e["seat"] == "Agent-2"]
            self.assertGreater(len(proved_d5), 0)
            self.assertEqual(RN._streaks(path, 5)["Agent-2"], 1)

            # (c) The policy records the same settled number as the computed signal.
            se2_a = next(e["data"]["number"] for e in by_day[2]
                         if e["type"] == "signal_evaluated" and e["data"]["signal"] == "Agent-1/s1")
            sw2_obs = next(e["data"]["new_value"] for e in by_day[2]
                           if e["type"] == "signal_written" and e["data"]["name"] == "seen_a")
            self.assertEqual(se2_a, 1)
            self.assertEqual(sw2_obs, 1)

            # (d) Castle level 1 completed and Agent-3 staffed a guild hall granting > 4 policy actions in a day!
            self.assertEqual(final["castle"]["level"], 1)
            max_pol_day = max(
                sum(1 for e in by_day[d] if e["type"] == "policy_fired" and e["seat"] == "Agent-3"
                    and e["data"]["outcome"] == "applied")
                for d in range(1, days + 1)
            )
            self.assertGreater(max_pol_day, R.ACTIONS_PER_DAY)


if __name__ == "__main__":
    unittest.main()
