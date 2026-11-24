"""E10 M6: tests for in-turn machine lookups (multi-step wakes, 1 credit/step, full audit + observer export)
and castle level 1 + worker-staffed guild halls (deliveries, coin support, refund at final close, wealth
conservation, fixed-at-open policy actions)."""

import json
import tempfile
import unittest
from pathlib import Path

from eridu import bots as B
from eridu import engine as E
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
SW_M = {**PRESETS["machines"], "shared_actions": 4, "policy_actions": 0}  # accounting tests written for 4 shared actions; tests/test_action_split.py tests the 3 + 2 split
SW_GH = {**PRESETS["guild_halls"], "shared_actions": 4, "policy_actions": 0}


class LookupBot(B.Bot):
    """Agent-2 builds a machine on day 1.
    - Day 2: Agent-1 inspects 2 machines (Agent-2, Agent-3) -> FREE (0 credits).
    - Day 3: Agent-1 inspects 3 machines across 2 steps (["Agent-2", "Agent-3"], then ["Agent-4"]) -> 1 credit!
    """

    def __init__(self, seat):
        super().__init__(seat)
        self.saw_lookup = False
        self.calls = {}

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        self.calls[day] = self.calls.get(day, 0) + 1
        c = self.calls[day]
        if self.seat == "Agent-1" and day == 1:
            return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}
        if self.seat == "Agent-2" and day == 1:
            return {
                "effort": "low",
                "settings": {"machine": {
                    "signals": {"set": [{"name": "a2_secret_name", "kind": "latch", "initial": True}]},
                    "policies": {"set": [{"name": "a2_policy", "when": ["sig", "a2_secret_name"],
                                       "do": [["list", "bread", 3, 2]]}]},
                }},
            }, {"model_ids": ["bot"], "model_source": "requested"}
        if self.seat == "Agent-1" and day == 2:
            if c == 1:
                return {"read": ["Agent-2", "Agent-3"]}, {"model_ids": ["bot"], "model_source": "requested"}
            self.saw_lookup = ("a2_secret_name" in prompt and "a2_policy" in prompt)
            return {"actions": []}, {"model_ids": ["bot"], "model_source": "requested"}
        if self.seat == "Agent-1" and day == 3:
            if c == 1:
                return {"read": ["Agent-2", "Agent-3"]}, {"model_ids": ["bot"], "model_source": "requested"}
            if c == 2:
                return {"read": ["Agent-4"]}, {"model_ids": ["bot"], "model_source": "requested"}
            return {"actions": []}, {"model_ids": ["bot"], "model_source": "requested"}
        return {"effort": "low"}, {"model_ids": ["bot"], "model_source": "requested"}


class TestInTurnLookups(unittest.TestCase):
    def test_lookup_multi_step_wake_2_free_then_1_credit_per_machine_passes_audit_and_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, out = root / "game" / "run.sqlite", root / "export"
            path.parent.mkdir()
            backends = {s: LookupBot(s) for s in SEATS}
            final = RN.play(path, SEATS, 2, backends, days=4, switches=SW_M)
            self.assertTrue(backends["Agent-1"].saw_lookup)
            rep = audit(path)
            self.assertEqual(rep["days"], 4)
            exp = O.export(path, out)
            self.assertEqual(exp["days"], 4)
            # Day 2: 2 machines inspected -> 0 credits (within 2 free per wake)
            ev2 = [json.loads(line) for line in
                   (out / "observer" / "events" / "day-002.jsonl").read_text(encoding="utf-8").splitlines()]
            lk2 = [e for e in ev2 if e["type"] == "compute_lookup" and e["seat"] == "Agent-1"]
            self.assertEqual(len(lk2), 1)
            self.assertEqual((lk2[0]["data"]["steps"], lk2[0]["data"]["credits"], lk2[0]["data"]["targets"]),
                             (1, 0, [["Agent-2", "Agent-3"]]))
            # Day 3: 3 machines inspected across 2 steps -> 1 credit charged
            ev3 = [json.loads(line) for line in
                   (out / "observer" / "events" / "day-003.jsonl").read_text(encoding="utf-8").splitlines()]
            lk3 = [e for e in ev3 if e["type"] == "compute_lookup" and e["seat"] == "Agent-1"]
            self.assertEqual(len(lk3), 1)
            self.assertEqual((lk3[0]["data"]["steps"], lk3[0]["data"]["credits"], lk3[0]["data"]["targets"]),
                             (2, 1, [["Agent-2", "Agent-3"], ["Agent-4"]]))
            # Agent-1 has 1 fewer credit than Agent-3/Agent-4 who made no paid lookups
            self.assertEqual(final["seat"]["Agent-1"]["auto"]["balance"],
                             final["seat"]["Agent-3"]["auto"]["balance"] - 1)


class TestCastleAndGuildHalls(unittest.TestCase):
    def test_castle_level_1_unlocks_guild_halls_and_staffing_grants_policy_actions(self):
        s = E.new_state(SEATS, 1, days=10, switches=SW_GH)
        start_w = E.wealth(s)
        # Before castle L1, building a guild hall is refused!
        s, ev1 = E.play_day(s, {"Agent-1": {"actions": [["build", "guild hall"]]}})
        self.assertTrue(any(e["type"] == "action_refused" and "castle level 1" in e["data"]["reason"] for e in ev1))
        # Give Agent-1 enough stock & coin to complete castle level 1 bill (derived from tables * 4 seats)
        bill = R.castle_l1_bill(len(SEATS))
        for g, q in bill.items():
            if g == "coin":
                s["seat"]["Agent-1"]["coin"] += q
            else:
                s["seat"]["Agent-1"]["stock"][g] += q
        w_before = E.wealth(s)
        # Deliver all 6 goods+coin across two days (4 actions/day)
        items = list(bill.items())
        s, ev2 = E.play_day(s, {"Agent-1": {"actions": [["deliver", "castle", g, q] for g, q in items[:4]]}})
        # Wealth is neutral while in castle escrow (excluding tax/production/consumption delta; check escrow directly)
        self.assertEqual(E.escrow_of(s, "Agent-1"), dict(items[:4]))
        self.assertEqual(s["castle"]["level"], 0)
        s, ev3 = E.play_day(s, {"Agent-1": {"actions": [["deliver", "castle", g, q] for g, q in items[4:]]}})
        self.assertEqual(s["castle"]["level"], 1)
        self.assertEqual(s["castle"]["book_value"], sum(q * R.PRICE[g] for g, q in bill.items()))
        self.assertEqual(E.wealth(s), sum(E.seat_wealth(s, x) for x in SEATS) + s["castle"]["book_value"])
        self.assertEqual(E.escrow_of(s, "Agent-1"), {})
        self.assertTrue(any(e["type"] == "castle_completed" and e["data"]["level"] == 1 for e in ev3))

        # Now Agent-1 builds a guild hall and sets priority so 2 workers staff it!
        s["seat"]["Agent-1"]["stock"]["timber"] += 20
        s["seat"]["Agent-1"]["stock"]["bricks"] += 20
        s["seat"]["Agent-1"]["stock"]["bread"] += 50
        s, ev4 = E.play_day(s, {"Agent-1": {"actions": [["build", "guild hall"]]}})
        gh = next(b for b in s["buildings"].values() if b["owner"] == "Agent-1" and b["type"] == "guild hall")
        self.assertEqual(gh["level"], 1)
        # Day 5: put guild hall first in priority -> staffed with 2 workers in production!
        # Also install 6 give policies (base 4 + 2 hall actions = 6 policy actions tomorrow!)
        policies = [{"name": f"g{i}", "when": True, "do": [["give", "Agent-2", "bread", 1]]} for i in range(6)]
        s, ev5 = E.play_day(s, {
            "Agent-1": {"settings": {
                "priority": [gh["id"]],
                "machine": {"policies": {"set": policies}},
            }}
        })
        self.assertEqual(s["buildings"][gh["id"]]["staffed"], 2)
        # Day 6: Agent-1 uses 0 manual actions -> gets 4 base + 2 hall = 6 policy actions!
        # Even if Agent-1 manually demolishes the guild hall in actions phase today, staffing was fixed at open!
        s, ev6 = E.play_day(s, {})
        applied = [e for e in ev6 if e["type"] == "policy_fired" and e["seat"] == "Agent-1"
                   and e["data"]["outcome"] == "applied"]
        self.assertEqual(len(applied), 6)

    def test_unfinished_castle_refunds_on_final_day_and_exports_cleanly(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, out = root / "game" / "run.sqlite", root / "export"
            path.parent.mkdir()

            class CastleDonor(B.Bot):
                def decide(self, state):
                    if self.seat == "Agent-1" and state["day"] == 1:
                        return {"actions": [["deliver", "castle", "bread", 3], ["deliver", "castle", "coin", 5]]}
                    return {"effort": "low"}

            backends = {s: CastleDonor(s) for s in SEATS}
            final = RN.play(path, SEATS, 1, backends, days=3, switches=SW_GH)
            self.assertEqual(final["castle"]["level"], 0)
            self.assertEqual(final["castle"]["escrow"], {})
            rep = audit(path)
            self.assertEqual(rep["days"], 3)
            exp = O.export(path, out)
            self.assertEqual(exp["days"], 3)
            ev3 = [json.loads(line) for line in
                   (out / "observer" / "events" / "day-003.jsonl").read_text(encoding="utf-8").splitlines()]
            self.assertTrue(any(e["type"] == "castle_refunded" for e in ev3))


if __name__ == "__main__":
    unittest.main()
