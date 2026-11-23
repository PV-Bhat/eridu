"""E10 M3: tests for signal networks (computed, latch, pulse, counter, cross-agent chains, SCC cycles,
previous-day reads, rose, owner-only writes, and preservation across edits)."""

import unittest

from eridu import automation as A
from eridu import contract
from eridu import engine as E
from eridu import machine as M
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
SW = {**PRESETS["machines"], "machines": True}


def game(switches=SW, days=15):
    return E.new_state(SEATS, 3, days=days, switches=switches)


def play_day(state, replies=None):
    opened = E.open_day(state)
    return E.resolve_day(opened, replies or {})


def sig_of(state, seat, ref):
    _, sig = M.resolve_signal(state, seat, ref)
    return sig


class TestSignalTypesAndPatching(unittest.TestCase):
    def test_computed_latch_pulse_counter_and_stable_non_reused_ids(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "rich", "kind": "computed", "expr": [">", ["stock", "bread"], 5]},
                {"name": "flag_l", "kind": "latch", "initial": False},
                {"name": "ping_p", "kind": "pulse"},
                {"name": "cnt", "kind": "counter", "initial": 2},
            ]}}}}
        })
        s, ev = play_day(s)
        self.assertEqual(sig_of(s, "Agent-1", "rich")["id"], "s1")
        self.assertEqual(sig_of(s, "Agent-1", "flag_l")["id"], "s2")
        self.assertEqual(sig_of(s, "Agent-1", "ping_p")["id"], "s3")
        self.assertEqual(sig_of(s, "Agent-1", "cnt")["id"], "s4")
        self.assertTrue(sig_of(s, "Agent-1", "rich")["value"])
        self.assertFalse(sig_of(s, "Agent-1", "rich")["rose"])            # fresh on first day -> no spurious rise
        self.assertEqual(sig_of(s, "Agent-1", "cnt")["value"], 2)

        # Remove s2 and add a new signal -> monotonic ID s5, never reuses s2; untouched cnt preserves value
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "write": [{"signal": "cnt", "op": "add", "value": 5}],
                "signals": {"remove": ["flag_l"], "set": [{"name": "flag_l", "kind": "latch", "initial": True}]},
            }}}
        })
        s, _ = play_day(s)
        self.assertEqual(sig_of(s, "Agent-1", "flag_l")["id"], "s5")
        self.assertNotIn("s2", s["seat"]["Agent-1"]["auto"]["machine"]["signals"])
        self.assertEqual(sig_of(s, "Agent-1", "cnt")["value"], 7)

    def test_all_signal_events_conform_to_event_contract(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "l1", "kind": "latch"},
                {"name": "c1", "kind": "computed", "expr": ["sig", "l1"]},
            ]}}}}
        })
        s, ev = play_day(s, {
            "Agent-1": {"settings": {"machine": {"write": [{"signal": "l1", "op": "set", "value": True}]}}}
        })
        s, ev2 = play_day(s)
        for seq, e in enumerate(ev + ev2, 1):
            env = {**e, "provenance": "engine", "seq": seq, "try": 1, "phase_order": E.PHASES.index(e["phase"])}
            self.assertEqual(contract.validate(env), [], msg=env)


class TestCrossAgentChainsAndCycles(unittest.TestCase):
    def test_cross_agent_acyclic_chain_resolves_same_day_in_dependency_order(self):
        s = game()
        # Agent-3 -> reads Agent-2/mid -> reads Agent-1/base (even though Agent-1 < Agent-2 < Agent-3 or reversed!)
        # Put base on Agent-4, mid on Agent-2, leaf on Agent-1 to prove seat order doesn't break topological order!
        s, _ = play_day(s, {
            "Agent-4": {"settings": {"machine": {"signals": {"set": [
                {"name": "base", "kind": "computed", "expr": [">=", ["stock", "bread"], 10]},
            ]}}}},
            "Agent-2": {"settings": {"machine": {"signals": {"set": [
                {"name": "mid", "kind": "computed", "expr": ["sig", "Agent-4/base"]},
            ]}}}},
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "leaf", "kind": "computed", "expr": ["sig", "Agent-2/mid"]},
            ]}}}},
        })
        # Day 2 morning: all three resolve same day -> leaf is True immediately!
        s, ev = play_day(s)
        self.assertTrue(sig_of(s, "Agent-4", "base")["value"])
        self.assertTrue(sig_of(s, "Agent-2", "mid")["value"])
        self.assertTrue(sig_of(s, "Agent-1", "leaf")["value"])
        self.assertFalse(sig_of(s, "Agent-1", "leaf")["cycle_fallback"])
        # Verify evaluation order in events: Agent-4/s1 before Agent-2/s1 before Agent-1/s1
        sig_evs = [e["data"]["signal"] for e in ev if e["type"] == "signal_evaluated"]
        self.assertLess(sig_evs.index("Agent-4/s1"), sig_evs.index("Agent-2/s1"))
        self.assertLess(sig_evs.index("Agent-2/s1"), sig_evs.index("Agent-1/s1"))

    def test_cycle_reads_previous_day_deterministically_for_all_links_in_scc(self):
        s = game()
        # A1/s1 = not A2/s1 (initial False); A2/s1 = A1/s1 (initial False)
        # Day 2 (both read prev=initial=False): A1=not False=True, A2=False
        # Day 3 (both read day-2 values A1=True, A2=False): A1=not False=True, A2=True
        # Day 4 (both read day-3 values A1=True, A2=True): A1=not True=False, A2=True
        # Day 5 (both read day-4 values A1=False, A2=True): A1=not True=False, A2=False
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "a", "kind": "computed", "expr": ["not", ["sig", "Agent-2/b"]], "initial": False},
            ]}}}},
            "Agent-2": {"settings": {"machine": {"signals": {"set": [
                {"name": "b", "kind": "computed", "expr": ["sig", "Agent-1/a"], "initial": False},
            ]}}}},
        })
        trace = []
        for _ in range(4):
            s, _ = play_day(s)
            sa, sb = sig_of(s, "Agent-1", "a"), sig_of(s, "Agent-2", "b")
            self.assertTrue(sa["cycle_fallback"])
            self.assertTrue(sb["cycle_fallback"])
            trace.append((sa["value"], sb["value"]))
        self.assertEqual(trace, [(True, False), (True, True), (False, True), (False, False)])

    def test_explicit_prev_breaks_cycle_without_cycle_fallback(self):
        s = game()
        # Agent-1/a reads prev(Agent-2/b), Agent-2/b reads today's Agent-1/a -> NO cycle in today's graph!
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "a", "kind": "computed", "expr": ["not", ["prev", "Agent-2/b"]], "initial": False},
            ]}}}},
            "Agent-2": {"settings": {"machine": {"signals": {"set": [
                {"name": "b", "kind": "computed", "expr": ["sig", "Agent-1/a"], "initial": False},
            ]}}}},
        })
        s, _ = play_day(s)
        self.assertFalse(sig_of(s, "Agent-1", "a")["cycle_fallback"])
        self.assertFalse(sig_of(s, "Agent-2", "b")["cycle_fallback"])
        # Day 2: a = not False = True; b reads a same-day = True
        self.assertEqual((sig_of(s, "Agent-1", "a")["value"], sig_of(s, "Agent-2", "b")["value"]), (True, True))
        # Day 3: a = not True = False; b reads a same-day = False
        s, _ = play_day(s)
        self.assertEqual((sig_of(s, "Agent-1", "a")["value"], sig_of(s, "Agent-2", "b")["value"]), (False, False))

    def test_deleting_external_signal_never_blocks_owner_and_marks_reader_broken(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "src", "kind": "latch", "initial": True},
            ]}}}},
            "Agent-2": {"settings": {"machine": {"signals": {"set": [
                {"name": "watch", "kind": "computed", "expr": ["not", ["sig", "Agent-1/src"]]},
            ]}}}},
        })
        s, _ = play_day(s)
        self.assertFalse(sig_of(s, "Agent-2", "watch")["broken"])
        self.assertFalse(sig_of(s, "Agent-2", "watch")["value"])
        # Agent-1 deletes src freely; Agent-2's `not(MISSING)` becomes broken instead of silently becoming True!
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"signals": {"remove": ["src"]}}}}})
        s, _ = play_day(s)
        self.assertIsNone(sig_of(s, "Agent-1", "src"))
        self.assertTrue(sig_of(s, "Agent-2", "watch")["broken"])
        self.assertIsNone(sig_of(s, "Agent-2", "watch")["value"])


class TestWritableSignalsAndVisibility(unittest.TestCase):
    def test_pulse_rises_every_day_it_fires_and_auto_clears(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [{"name": "ping", "kind": "pulse"}]}}}}
        })
        s, _ = play_day(s)
        self.assertFalse(sig_of(s, "Agent-1", "ping")["value"])
        # Pulse two days in a row -> rises BOTH mornings!
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"write": [{"signal": "ping", "op": "pulse"}]}}}})
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"write": [{"signal": "ping", "op": "pulse"}]}}}})
        self.assertTrue(sig_of(s, "Agent-1", "ping")["value"])
        self.assertTrue(sig_of(s, "Agent-1", "ping")["rose"])
        s, _ = play_day(s)
        self.assertTrue(sig_of(s, "Agent-1", "ping")["value"])
        self.assertTrue(sig_of(s, "Agent-1", "ping")["rose"])
        # Next day without pulse -> auto-clears
        s, _ = play_day(s)
        self.assertFalse(sig_of(s, "Agent-1", "ping")["value"])
        self.assertFalse(sig_of(s, "Agent-1", "ping")["rose"])

    def test_owner_only_writes_and_same_day_owner_vs_other_visibility(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "L", "kind": "latch", "initial": False},
                {"name": "C", "kind": "counter", "initial": 1},
            ]}}}}
        })
        s, _ = play_day(s)
        opened = E.open_day(s)
        d = E.Day(opened)
        # Non-owner write is refused
        with self.assertRaises(M.InvalidWrite):
            M.write_signal(d, "Agent-2", "Agent-1", "L", "set", True)
        # Owner write succeeds: owner sees live_value immediately, other seat sees committed morning value
        M.write_signal(d, "Agent-1", "Agent-1", "L", "set", True)
        M.write_signal(d, "Agent-1", "Agent-1", "C", "add", 4)
        own_ctx = M.EvalContext(opened, "Agent-1", read_signal=M.make_live_signal_reader(opened, "Agent-1"))
        other_ctx = M.EvalContext(opened, "Agent-2", read_signal=M.make_live_signal_reader(opened, "Agent-2"))
        self.assertTrue(M.evaluate(["sig", "L"], own_ctx))
        self.assertEqual(M.evaluate(["sig", "C"], own_ctx), 5)
        self.assertFalse(M.evaluate(["sig", "Agent-1/L"], other_ctx))
        self.assertEqual(M.evaluate(["sig", "Agent-1/C"], other_ctx), 1)


if __name__ == "__main__":
    unittest.main()
