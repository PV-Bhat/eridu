"""E10 M4: tests for machine policies (every agent action, action lists, else, computed amounts, selectors,
reserves, same-day pause, wake/sleep actions, signal writes, stop-at-first-refusal, live reads, policy patches,
and the owner's multi-agent handoff example)."""

import unittest

from eridu import automation as A
from eridu import contract
from eridu import engine as E
from eridu import machine as M
from eridu import rules as R
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
SW = dict(PRESETS["machines"])


def game(switches=SW, days=20, seed=5):
    return E.new_state(SEATS, seed, days=days, switches=switches)


def play_day(state, replies=None):
    opened = E.open_day(state)
    return E.resolve_day(opened, replies or {})


def fired(events, seat=None):
    return [e for e in events if e["type"] == "policy_fired" and (seat is None or e["seat"] == seat)]


class TestRepeatingSleep(unittest.TestCase):
    def start_sleep_policy(self, *steps, until=None):
        reply = {"settings": {"machine": {"policies": {"set": [
            {"name": "auto_sleep", "when": True, "do": list(steps) or [["sleep", "wake_policy"]]},
        ]}}}}
        if until is not None:
            reply["sleep"] = {"until": until}
        state, _ = play_day(game(), {"Agent-1": reply})
        return state

    def test_daily_sleep_policy_preserves_default_message_wake(self):
        state, _ = play_day(self.start_sleep_policy())  # Policy starts sleep on day 3.
        state, events = play_day(state, {
            "Agent-2": {"messages": [{"to": "Agent-1", "text": "wake up"}]},
        })
        auto = state["seat"]["Agent-1"]["auto"]
        self.assertEqual(auto["sleep"], {"until": "wake_policy", "since": 3})
        self.assertEqual(fired(events, "Agent-1")[0]["data"]["outcome"], "applied")

        state, events = play_day(state)
        gate = next(e["data"] for e in events if e["type"] == "wake_gate" and e["seat"] == "Agent-1")
        self.assertEqual(gate, {"woke": True, "cause": "wake_policy:message:Agent-2"})
        self.assertIsNone(state["seat"]["Agent-1"]["auto"]["sleep"])
        self.assertFalse(any(e["type"] == "sleep_changed" for e in events))

    def test_daily_sleep_policy_preserves_free_checkin(self):
        state, _ = play_day(self.start_sleep_policy())
        since = state["day"] + 1
        for day in range(since, since + A.CHECKIN_DAYS):
            state, events = play_day(state)
            auto = state["seat"]["Agent-1"]["auto"]
            self.assertEqual(auto["sleep"], {"until": "wake_policy", "since": since})
            self.assertFalse(auto["awake"])
            self.assertEqual(fired(events, "Agent-1")[0]["data"]["outcome"], "applied")
            self.assertEqual(sum(e["type"] == "sleep_changed" for e in events), int(day == since))

        state, events = play_day(state)
        gate = next(e["data"] for e in events if e["type"] == "wake_gate" and e["seat"] == "Agent-1")
        self.assertEqual(gate, {"woke": True, "cause": "checkin"})
        ledger = state["seat"]["Agent-1"]["auto"]["ledger"][-1]
        self.assertEqual((ledger["effort"], ledger["spent"]), ("low", 0))

    def test_scheduled_wake_survives_daily_sleep_policy(self):
        state = self.start_sleep_policy(until=5)
        for _ in range(3):
            state, events = play_day(state)
            self.assertEqual(state["seat"]["Agent-1"]["auto"]["sleep"], {"until": 5, "since": 2})
            self.assertEqual(fired(events, "Agent-1")[0]["data"]["outcome"], "applied")

        state, events = play_day(state)
        self.assertEqual(state["day"], 5)
        gate = next(e["data"] for e in events if e["type"] == "wake_gate" and e["seat"] == "Agent-1")
        self.assertEqual(gate, {"woke": True, "cause": "scheduled"})

    def test_sleep_policy_can_add_a_wake_day_without_restarting_sleep(self):
        state = self.start_sleep_policy(["sleep", 5], ["sleep"], until="wake_policy")
        state, _ = play_day(state)
        state, events = play_day(state)
        self.assertEqual(state["seat"]["Agent-1"]["auto"]["sleep"], {"until": 5, "since": 2})
        changed, = [e["data"] for e in events if e["type"] == "sleep_changed"]
        self.assertEqual(changed, {"asleep": True, "until": "5"})

    def test_repeated_sleep_keeps_a_policy_wake_queued_for_the_sleeper(self):
        state = self.start_sleep_policy(["wake"], ["sleep", "wake_policy"], until="wake_policy")
        state, _ = play_day(state)
        _, events = play_day(state)
        gate = next(e["data"] for e in events if e["type"] == "wake_gate" and e["seat"] == "Agent-1")
        self.assertEqual(gate, {"woke": True, "cause": "policy:Agent-1/p1"})

    def test_later_sleep_policy_keeps_a_policy_wake_queued_while_awake(self):
        seat = "Agent-1"
        policies = [
            {"name": "wake_next", "do": [["wake", "high"]]},
            {"name": "sleep_next", "do": [["sleep", "wake_policy"]]},
        ]
        state, _ = play_day(game(), {seat: {"settings": {"machine": {"policies": {"set": policies}}}}})
        state, events = play_day(state)
        self.assertTrue(state["seat"][seat]["auto"]["awake"])
        scheduled, = [e for e in events if e["type"] == "wake_scheduled"]
        opened = E.open_day(state)
        self.assertIn(seat, opened["today"]["awake"])
        self.assertEqual(opened["seat"][seat]["auto"]["wake_effort"], "high")
        self.assertEqual(scheduled["data"]["policy"], f"{seat}/p1")


class TestMachineActionsAndControl(unittest.TestCase):
    def test_build_upgrade_demolish_list_priority_by_type_and_else(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [
                {"name": "grow", "when": ["==", ["count", "woodlot"], 0],
                 "do": [["build", "woodlot"], ["list", "bread", 5, 4], ["priority", ["bakery", "farm"]]],
                 "else": [["upgrade", "farm L1"]]},
            ]}}}}
        })
        # Day 2: woodlot count is 0 -> runs `do` (build woodlot, list bread, reorder priority bakery before farm)
        s, ev = play_day(s)
        f = fired(ev, "Agent-1")
        self.assertEqual(len(f), 1)
        self.assertEqual((f[0]["data"]["branch"], f[0]["data"]["outcome"], f[0]["data"]["steps_ok"]),
                         ("do", "applied", 3))
        self.assertEqual(s["seat"]["Agent-1"]["listings"]["bread"], {"remaining": 5, "keep": 4})
        prio_types = [s["buildings"][bid]["type"] for bid in s["seat"]["Agent-1"]["priority"]]
        self.assertEqual(prio_types[0], "bakery")
        self.assertIn("woodlot", prio_types)
        # Verify child events carry policy phase and cause_eid == parent policy_fired eid!
        peid = f[0]["eid"]
        placed = [e for e in ev if e["type"] == "building_placed" and e["seat"] == "Agent-1"]
        self.assertEqual(placed[0]["phase"], "policies")
        self.assertEqual(placed[0]["cause_eid"], peid)

        # Day 3: woodlot exists -> runs `else` (upgrade farm L1)
        s, ev = play_day(s)
        f = fired(ev, "Agent-1")
        self.assertEqual((f[0]["data"]["branch"], f[0]["data"]["outcome"]), ("else", "applied"))
        farms = [b for b in s["buildings"].values() if b["owner"] == "Agent-1" and b["type"] == "farm"]
        self.assertEqual(farms[0]["level"], 2)

        # Demolish by policy
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {
                "remove": ["grow"],
                "set": [{"name": "tear", "when": True, "do": [["demolish", "woodlot L1"]]}],
            }}}}
        })
        s, ev = play_day(s)
        self.assertEqual(fired(ev, "Agent-1")[0]["data"]["outcome"], "applied")
        self.assertEqual(sum(1 for b in s["buildings"].values()
                             if b["owner"] == "Agent-1" and b["type"] == "woodlot"), 0)

    def test_computed_amounts_selectors_reserves_and_stop_at_first_refusal(self):
        s = game()
        # Deliver min(stock - reserve, order_needs) to first_order("bread"), then attempt an unaffordable give,
        # then a pulse that settles before the economic steps.
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "reserves": {"bread": 4},
                "signals": {"set": [{"name": "after_refusal", "kind": "pulse"}]},
                "policies": {"set": [{
                    "name": "deliver_then_fail",
                    "when": ["exists", ["first_order", "bread"]],
                    "do": [
                        ["deliver", ["first_order", "bread"], "bread",
                         ["min", ["-", ["stock", "bread"], ["reserve", "bread"]],
                          ["order_needs", ["first_order", "bread"], "bread"]]],
                        ["give", "Agent-2", "bread", 1],       # must refuse because stock == reserve (4)!
                        ["pulse", "after_refusal"],
                    ],
                }]},
            }}}
        })
        # Give Agent-1 known bread stock before day 2 resolves
        s["seat"]["Agent-1"]["stock"]["bread"] = 9
        s, ev = play_day(s)
        f = fired(ev, "Agent-1")[0]["data"]
        self.assertEqual((f["outcome"], f["steps_ok"], f["failed_step"]), ("partial", 2, 1))
        self.assertIn("reserves", f["reason"])
        # Delivered 5 bread (9 - 4 reserve) to o1, leaving 4 (then house eats 2 bread at consumption -> 2, plus bakery made 4 -> 6)
        prog = [e for e in ev if e["type"] == "commission_progressed" and e["seat"] == "Agent-1"]
        self.assertEqual((prog[0]["phase"], prog[0]["data"]["qty"]), ("policies", 5))
        # The pulse settled before the gift was refused.
        self.assertTrue(s["seat"]["Agent-1"]["auto"]["machine"]["signals"]["s1"]["value"])

    def test_take_and_sell_to_best_trader_with_live_reads(self):
        s = game(days=20)
        # Advance until first trader visit opens
        v = next(iter(s["traders"].values()))
        good = next(iter(v["price"]))
        s["seat"]["Agent-1"]["stock"][good] = 20
        s["seat"]["Agent-2"]["listings"]["timber"] = {"remaining": 10, "keep": 2}
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [
                {"name": "buy_timber", "when": ["exists", ["best_listing", "timber"]],
                 "do": [["take", ["best_listing", "timber"], "timber", 3]]},
                {"name": "sell_trader", "when": ["exists", ["best_trader", good]],
                 "do": [["sell", ["best_trader", good], good, ["min", ["stock", good], ["trader_avail", good]]]]},
            ]}}}}
        })
        while s["day"] < v["open"]:
            s, ev = play_day(s)
        sales = [e for e in ev if e["type"] == "trader_sale" and e["seat"] == "Agent-1"]
        self.assertTrue(sales)
        self.assertEqual(sales[0]["phase"], "policies")

    def test_same_day_pause_stops_policy_immediately_for_today_only(self):
        s = game()
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [{"name": "ticks", "kind": "counter", "initial": 0}]},
                "policies": {"set": [{"name": "inc", "when": True, "do": [["add_signal", "ticks", 1]]}]},
            }}}
        })
        # Day 2: pause `inc` today -> does not fire on day 2
        s, ev2 = play_day(s, {"Agent-1": {"settings": {"machine": {"pause": ["inc"]}}}})
        self.assertEqual(fired(ev2, "Agent-1"), [])
        self.assertEqual(s["seat"]["Agent-1"]["auto"]["machine"]["signals"]["s1"]["live_value"], 0)
        # Day 3: pause auto-clears -> fires on day 3!
        s, ev3 = play_day(s)
        self.assertEqual(len(fired(ev3, "Agent-1")), 1)
        self.assertEqual(s["seat"]["Agent-1"]["auto"]["machine"]["signals"]["s1"]["live_value"], 1)

    def test_owner_example_and_policy_wake_and_sleep(self):
        """Owner's exact example: 'if a trader is here and Agent-4 has asked for cloth, give Agent-4 6 cloth and wake me'."""
        s = game(days=20)
        v = next(iter(s["traders"].values()))
        s["seat"]["Agent-1"]["stock"]["cloth"] = 12
        # Set up policy on Agent-1, sleep Agent-1 until wake_policy with wake_policy=None (so ONLY the policy wake can wake it!)
        s, _ = play_day(s, {
            "Agent-1": {
                "sleep": {"until": "wake_policy"},
                "settings": {
                    "wake_policy": None,
                    "machine": {"policies": {"set": [{
                        "name": "owner_example",
                        "when": ["and", ["trader_open"], ["has_request", "Agent-4", "cloth"]],
                        "do": [["give", "Agent-4", "cloth", 6], ["wake", "medium"]],
                    }]}},
                },
            }
        })
        # Sleep until day before trader opens; Agent-4 sends tagged request for 6 cloth
        while s["day"] < v["open"] - 1:
            s, _ = play_day(s)
        self.assertFalse(s["seat"]["Agent-1"]["auto"]["awake"])
        s, _ = play_day(s, {
            "Agent-4": {"messages": [{"to": "Agent-1", "text": "need 6 cloth",
                                      "tag": {"kind": "request", "good": "cloth", "number": 6}}]}
        })
        # On v["open"]: Agent-1 is still asleep, trader opens, its sleeping policy sees Agent-4's arrived request,
        # gives 6 cloth, marks the request filled, and schedules wake at medium effort for tomorrow!
        s, ev = play_day(s)
        self.assertFalse(s["seat"]["Agent-1"]["auto"]["awake"])
        f = fired(ev, "Agent-1")
        self.assertEqual(len(f), 1)
        self.assertEqual((f[0]["data"]["outcome"], f[0]["data"]["steps_ok"]), ("applied", 2))
        self.assertEqual(s["seat"]["Agent-4"]["stock"]["cloth"], 6)
        self.assertTrue(any(e["type"] == "wake_scheduled" and e["seat"] == "Agent-1" for e in ev))
        # Next morning: Agent-1 wakes via policy wake with causal link!
        s, ev_wake = play_day(s)
        self.assertTrue(s["seat"]["Agent-1"]["auto"]["awake"])
        wg = next(e for e in ev_wake if e["type"] == "wake_gate" and e["seat"] == "Agent-1")
        self.assertTrue(wg["data"]["woke"])
        self.assertEqual(wg["data"]["cause"], "policy:Agent-1/p1")
        self.assertTrue(wg.get("cause_eid"))
        # Verify every event validates against the contract
        for seq, e in enumerate(ev + ev_wake, 1):
            env = {**e, "provenance": "engine", "seq": seq, "try": 1, "phase_order": E.PHASES.index(e["phase"])}
            self.assertEqual(contract.validate(env), [], msg=env)

    def test_cross_agent_signal_chain_wakes_builder(self):
        """Owner's third-round example: A1's signal -> A2 sends cloth & pulses wake_A3 -> A3 wakes."""
        s = game(days=15)
        s["seat"]["Agent-2"]["stock"]["cloth"] = 10
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"signals": {"set": [
                {"name": "can_build", "kind": "computed", "expr": ["can_afford", "kiln"]},
            ]}}}},
            "Agent-2": {"settings": {"machine": {
                "signals": {"set": [{"name": "wake_a3", "kind": "pulse"}]},
                "policies": {"set": [{
                    "name": "supply_and_ping",
                    "when": ["and", ["sig", "Agent-1/can_build"], [">=", ["stock", "cloth"], 4]],
                    "do": [["give", "Agent-3", "cloth", 4], ["pulse", "wake_a3"]],
                }]},
            }}},
            "Agent-3": {
                "sleep": {"until": "wake_policy"},
                "settings": {
                    "wake_policy": None,
                    "machine": {"policies": {"set": [{
                        "name": "wake_on_a2",
                        "when": ["sig", "Agent-2/wake_a3"],
                        "do": [["wake", "high"]],
                    }]}},
                },
            },
        })
        # Day 2: A1/can_build is True -> A2 gives 4 cloth to A3 and pulses Agent-2/wake_a3
        s, ev2 = play_day(s)
        self.assertEqual(s["seat"]["Agent-3"]["stock"]["cloth"], 4)
        self.assertFalse(s["seat"]["Agent-3"]["auto"]["awake"])
        self.assertTrue(any(e["type"] == "wake_scheduled" and e["seat"] == "Agent-3" for e in ev2))
        s, _ = play_day(s)
        self.assertTrue(s["seat"]["Agent-3"]["auto"]["awake"])

    def test_seat_selector_action_and_unlimited_outflow(self):
        s = game()
        s["seat"]["Agent-1"]["stock"]["bread"] = 100
        s["seat"]["Agent-3"]["auto"]["flags"]["need-bread"] = {"raised": True, "version": 1}
        s, _ = play_day(s, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [{
                "name": "feed_needy",
                "when": ["exists", ["first_seat", ["and", ["!=", ["this_seat"], ["me"]],
                                                   ["flag", ["this_seat"], "need-bread"]]]],
                "do": [["give", ["first_seat", ["and", ["!=", ["this_seat"], ["me"]],
                                                ["flag", ["this_seat"], "need-bread"]]],
                        "bread", 30]],                          # 90 value > old 40 cap!
            }]}}}}
        })
        s, ev = play_day(s)
        self.assertEqual(fired(ev, "Agent-1")[0]["data"]["outcome"], "applied")
        self.assertGreaterEqual(s["seat"]["Agent-3"]["stock"]["bread"], 30)


if __name__ == "__main__":
    unittest.main()
