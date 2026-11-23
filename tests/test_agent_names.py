"""Seats named Agent-1, Agent-2, ... (the owner's choice, 2026-11-23): natural order, lookup and adoption by name."""

import unittest

from eridu import engine as E
from eridu import wake as W
from tests.test_automation import FULL

AGENTS = [f"Agent-{i}" for i in range(1, 13)]


class TestAgentNames(unittest.TestCase):
    def test_natural_order_puts_agent_2_before_agent_10_and_keeps_padded_ids_as_they_were(self):
        self.assertEqual(E.natural_order(["Agent-10", "Agent-2", "Agent-1"]), ["Agent-1", "Agent-2", "Agent-10"])
        self.assertEqual(E.natural_order(["S10", "S02", "S00"]), sorted(["S10", "S02", "S00"]))
        state = E.new_state(list(reversed(AGENTS)), 5, 6, FULL)
        self.assertEqual(state["seats"], AGENTS)

    def test_a_reply_may_name_an_agent_in_any_case(self):
        state = E.new_state(AGENTS, 5, 6, FULL)
        self.assertEqual(E.resolve_seat(state, "agent-10"), "Agent-10")
        self.assertEqual(E.resolve_seat(state, "@Agent-3"), "Agent-3")
        with self.assertRaises(E.Refused):
            E.resolve_seat(state, "Agent-13")

    def test_the_catalog_shows_and_adopts_items_by_an_agent_name(self):
        s = E.new_state(AGENTS[:3], 5, 6, FULL)
        s, _ = E.play_day(s, {"Agent-1": {"settings": {"signals": [{"id": "low", "kind": "coin", "op": ">=", "n": 0}]}}})
        s, _ = E.play_day(s, {})
        self.assertIn("Agent-1/s1@1: coin >= 0", W.render(E.open_day(s), "Agent-2").prompt)
        s, _ = E.play_day(s, {"Agent-2": {"settings": {"signals": [{"adopt": "Agent-1/s1@1", "id": "mine"}]}}})
        s, _ = E.play_day(s, {})
        got = s["seat"]["Agent-2"]["auto"]["signals"][0]
        self.assertEqual((got["id"], got["kind"], got["adopted"]), ("mine", "coin", "Agent-1/s1@1"))


if __name__ == "__main__":
    unittest.main()
