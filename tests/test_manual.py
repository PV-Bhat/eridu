"""The manual says what the engine does (the owner's clarity pass, 2026-11-23): selling to traders, effort, sleeping
with policies running, and where every reply field goes. The manual's own example reply must work."""

import json
import unittest

from eridu import automation as A
from eridu import engine as E
from eridu import wake as W

FULL = {**A.SWITCHES, "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True,
        "compute": True, "transfers": True, "routing": True, "traders": "waves"}
THRIFT = {**FULL, "thrift": True, "compute_price": 1}
SEATS = [f"Agent-{i}" for i in range(1, 7)]


def example(sw):
    line = next(x for x in W.manual(sw).splitlines() if x.startswith('{"actions"'))
    return json.loads(line)


def day(state, replies=None):
    return E.resolve_day(E.open_day(state), replies or {})


def refusals(state, seat):
    return [x["text"] for x in state["log"][seat] if x["text"].startswith("refused")]


class TestManualText(unittest.TestCase):
    def test_selling_is_in_the_manual_whenever_traders_visit(self):
        for mode in ("waves", "flat"):
            m = W.manual({**FULL, "traders": mode})
            self.assertIn('["sell", visit, good, qty]', m)
            self.assertIn("TRADERS", m)
            self.assertIn('"deliver" works only on orders, "sell" only on traders', m)
        off = W.manual({**FULL, "traders": "off"})
        self.assertNotIn('"sell"', off)
        self.assertNotIn("TRADERS", off)

    def test_effort_guidance_and_the_default(self):
        m = W.manual(THRIFT)
        self.assertIn("Medium is the default for most tasks", m)
        self.assertIn("which helps on complex tasks", m)
        self.assertIn("starts at medium and stays until you change it", m)
        self.assertIn("uses its own effort, for that wake only", m)

    def test_sleep_says_policies_keep_running(self):
        m = W.manual(THRIFT)
        self.assertIn("your policies fire whenever their signals hold", m)
        self.assertIn('You can send signals, policies, a wake policy and "sleep" in the same reply', m)
        self.assertIn("The sleep starts even if the signals or policies in that reply are refused", m)
        self.assertIn("Any wake ends your sleep", m)

    def test_machine_manual_omits_legacy_flag_dedup_and_wake_cooldown(self):
        legacy = " ".join(W.manual(THRIFT).split())
        machines = " ".join(W.manual({**THRIFT, "machines": True}).split())
        for clause in ("A policy whose signal reads a flag fires at most once each time that flag changes.",
                       "A policy message cannot wake you within 2 days after one did."):
            self.assertIn(clause, legacy)
            self.assertNotIn(clause, machines)
        self.assertIn("After 10 days asleep in a row you get one free low-effort wake", machines)
        self.assertIn("The engine assigns policy IDs. Refer to a policy by its name or ID.", machines)

    def test_every_reply_field_is_placed(self):
        m = W.manual(THRIFT)
        self.assertIn('Top level: "actions", "settings", "messages", "post", "sleep", "effort", "compute".', m)
        self.assertIn('Inside "settings": "priority", "list", "subscribe", "note", "signals", "policies", "flags", '
                      '"wake_policy", "compute_plan".', m)

    def test_rules_only_appear_when_switched_on_and_the_price_clause_states_no_strategy(self):
        m = W.manual(THRIFT)
        self.assertNotIn("group", m)                       # groups are off in this preset
        self.assertIn("THE PRICE OF THOUGHT: every credit charged for a wake lowers the shared score by 1. A failed "
                      "wake and a free check-in cost nothing.", m)
        for advice in ("Value comes first", "Save credits", "routine work", "needs thought"):
            self.assertNotIn(advice, m)
        two = W.manual({**FULL, "policies": 2, "sleep": True})
        self.assertNotIn('"policies"', two.split("REPLY")[1])
        self.assertNotIn("policies fire", two)
        self.assertIn("or group", W.manual({**THRIFT, "groups": True}))
        flat = W.manual({**THRIFT, "traders": "flat"})
        self.assertIn('["sell", "t0", "flax", 10]', flat)
        self.assertNotIn('"t2"', flat)

    def test_the_example_only_uses_what_is_switched_on(self):
        stage1 = example(A.SWITCHES)
        self.assertEqual(set(stage1), {"actions", "settings", "messages", "post"})
        self.assertNotIn("signals", stage1["settings"])
        self.assertFalse(any(a[0] == "sell" for a in stage1["actions"]))


class TestEngineMatchesTheManual(unittest.TestCase):
    def test_the_example_reply_sets_a_policy_sleeps_and_the_policy_runs_while_asleep(self):
        state = E.new_state(SEATS, 4, 20, THRIFT)
        reply = example(THRIFT)
        reply["settings"].pop("priority")                # the example's building ID is not this game's
        reply["actions"] = []                            # nor are its order and trader IDs
        state["seat"]["Agent-1"]["stock"]["cloth"] = 30
        state, _ = day(state, {"Agent-1": reply})
        self.assertEqual(refusals(state, "Agent-1"), [])
        fired = []
        for _ in range(4):
            opened = E.open_day(state)
            self.assertNotIn("Agent-1", opened["today"]["awake"])
            state, events = E.resolve_day(opened, {})
            fired += [e for e in events if e["type"] == "policy_fired" and e["seat"] == "Agent-1"
                      and e["data"]["outcome"] == "applied"]
        self.assertEqual(len(fired), 4)                  # every day it slept
        self.assertEqual(state["seat"]["Agent-1"]["stock"]["cloth"], 30 - 4 * 2)

    def test_effort_starts_at_medium_and_stays_until_changed(self):
        state = E.new_state(SEATS, 4, 20, THRIFT)
        self.assertEqual(state["seat"]["Agent-1"]["auto"]["effort"], "medium")
        state["seat"]["Agent-1"]["auto"]["balance"] = A.BALANCE_CAP     # high costs more than one day's grant
        state, _ = day(state, {"Agent-1": {"effort": "high"}})
        for _ in range(2):
            opened = E.open_day(state)
            self.assertEqual(opened["seat"]["Agent-1"]["auto"]["effort"], "high")
            self.assertEqual(opened["today"]["effort"]["Agent-1"], "high")
            state, _ = E.resolve_day(opened, {})

    def test_deliver_to_a_trader_and_sell_to_an_order_say_which_action_to_use(self):
        state = E.new_state(SEATS, 4, 20, THRIFT)
        vid = sorted(state["traders"])[0]
        oid = sorted(state["orders"])[0] if state["orders"] else None
        acts = [["deliver", vid, "flax", 1]] + ([["sell", oid, "bread", 1]] if oid else [])
        state, _ = day(state, {"Agent-1": {"actions": acts}})
        log = refusals(state, "Agent-1")
        self.assertTrue(any(f"{vid} is a trader, not an order" in x for x in log), log)
        if oid:
            self.assertTrue(any(f"{oid} is an order, not a trader" in x for x in log), log)


if __name__ == "__main__":
    unittest.main()


class TestWakeHints(unittest.TestCase):
    def test_the_trader_hint_leaves_room_for_the_standing_visit_at_twenty_seats(self):
        seats = [f"Agent-{i}" for i in range(1, 21)]
        for seed in range(1, 30):
            state = E.new_state(seats, seed, 20, {**THRIFT, "traders": "flat"})
            t0 = state["traders"]["t0"]
            while state["day"] < t0["open"] - 1:
                state, _ = day(state)
            prompt = W.render(E.open_day(state), "Agent-1", []).prompt
            self.assertIn('sell: ["sell", visit, good, qty]', prompt)
            self.assertIn("t0 (standing", prompt, seed)
            self.assertIn("left)", prompt)

    def test_the_orders_hint_and_the_effort_setting_line(self):
        state, _ = day(E.new_state(SEATS, 4, 20, THRIFT))
        prompt = W.render(E.open_day(state), "Agent-1", []).prompt
        self.assertIn('deliver: ["deliver", order, good, qty]', prompt)
        self.assertIn("effort setting medium (it stays until you change it)", prompt)
