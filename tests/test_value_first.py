"""E10 M1 (value_first): value first, compute surplus second, uncapped compute accumulation and transfers."""

import pytest
import json
import tempfile
import unittest
from pathlib import Path

from eridu import automation as A
from eridu import bots as B
from eridu import contract
from eridu import engine as E
from eridu import observer as O
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 7)]
VF = dict(PRESETS["machines"])


def game(switches=VF, days=20):
    return E.new_state(SEATS, 7, days, switches)


def day(state, replies=None, failed=()):
    opened = E.open_day(state)
    return E.resolve_day(opened, replies or {}, failed=failed)


def ledger(events, seat):
    return next(e["data"] for e in events if e["type"] == "compute_changed" and e["seat"] == seat)


class TestValueFirstSwitches(unittest.TestCase):
    def test_preset_and_switch_dependencies(self):
        self.assertTrue(PRESETS["machines"]["value_first"])
        self.assertTrue(PRESETS["machines"]["thrift"])
        self.assertEqual(PRESETS["machines"].get("compute_price", 0), 0)
        self.assertFalse(A.SWITCHES["value_first"])
        for bad in ({**PRESETS["full"], "value_first": True},
                    {**VF, "compute_price": 1},
                    {**VF, "value_first": 1}):
            with self.assertRaises(ValueError, msg=bad):
                E.new_state(SEATS, 1, 5, bad)


class TestValueFirstScore(unittest.TestCase):
    def test_score_is_value_gained_and_compute_surplus_is_second_metric(self):
        s = game()
        s, ev = day(s, {"Agent-1": {"effort": "low"}})
        self.assertEqual(E.score(s), E.wealth(s) - s["start_wealth"])
        expected_surplus = sum(s["seat"][x]["auto"]["balance"] + s["seat"][x]["auto"]["bonus"] for x in SEATS)
        self.assertEqual(E.compute_surplus(s), expected_surplus)
        committed = next(e for e in ev if e["type"] == "day_committed")
        self.assertEqual(committed["data"]["score"], E.score(s))
        self.assertEqual(committed["data"]["compute_surplus"], expected_surplus)
        # validate against the observer event contract
        envelope = {**committed, "provenance": "engine", "seq": 1, "try": 1, "phase_order": E.PHASES.index("close")}
        self.assertEqual(contract.validate(envelope), [])

    def test_compute_surplus_is_none_without_value_first(self):
        s = game(PRESETS["thrift"])
        s, ev = day(s)
        self.assertIsNone(E.compute_surplus(s))
        committed = next(e for e in ev if e["type"] == "day_committed")
        self.assertNotIn("compute_surplus", committed["data"])


class TestValueFirstCompute(unittest.TestCase):
    def test_credits_accumulate_past_balance_cap(self):
        s = game(days=20)
        s, _ = day(s, {"Agent-2": {"sleep": {"until": "wake_policy"}, "settings": {"wake_policy": None}}})
        for _ in range(7):
            s, ev = day(s)
        row = ledger(ev, "Agent-2")
        self.assertGreater(s["seat"]["Agent-2"]["auto"]["balance"], A.BALANCE_CAP)
        self.assertEqual(row["lost"], 0)
        self.assertEqual(row["closing"], s["seat"]["Agent-2"]["auto"]["balance"])

    def test_saved_credits_move_without_inflow_balance_or_fanin_caps(self):
        s = game(days=20)
        # accumulate 10 credits on Agent-1, Agent-2, Agent-3 by sleeping
        s, _ = day(s, {seat: {"sleep": {"until": "wake_policy"}, "settings": {"wake_policy": None}}
                       for seat in ("Agent-1", "Agent-2", "Agent-3")})
        for _ in range(5):
            s, _ = day(s)
        # wake Agent-1..3 on day 7? easier: put them to sleep for 5 days instead
        s = game(days=20)
        for seat in ("Agent-1", "Agent-2", "Agent-3"):
            s["seat"][seat]["auto"]["balance"] = 12
        # Agent-1 sends to all 5 other seats (> MAX_FANIN=4), and Agent-2+Agent-3 pour > INFLOW_CAP into Agent-4
        s, _ = day(s, {
            "Agent-1": {"compute": {"give": {f"Agent-{i}": 2 for i in range(2, 7)}}},
            "Agent-2": {"compute": {"give": {"Agent-4": 10}}},
            "Agent-3": {"compute": {"give": {"Agent-4": 10}}},
        })
        s, ev = day(s)
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer"]
        to4 = sum(m["moved"] for m in moves if m["to"] == "Agent-4")
        self.assertEqual(to4, 22)
        self.assertGreater(to4, A.INFLOW_CAP)
        self.assertGreater(s["seat"]["Agent-4"]["auto"]["balance"], A.BALANCE_CAP)
        self.assertEqual(sum(m["moved"] for m in moves if m["moved"] != m["asked"]), 0)
        from1 = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual(len(from1), 5)

    def test_compute_policy_can_move_more_than_one_grant(self):
        # Under E10 machines: machine compute policy moves 6 credits (> GRANT)
        s = game(days=10)
        s["seat"]["Agent-1"]["auto"]["balance"] = 10
        s, _ = day(s, {"Agent-1": {"settings": {"machine": {
            "policies": {"set": [{"name": "fund", "when": True, "do": [["compute", "Agent-3", 6]]}]},
        }}}})
        s, ev = day(s)
        fired = [e["data"] for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"]
        self.assertEqual(fired[0]["outcome"], "applied")
        s, ev = day(s)
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual((moves[0]["to"], moves[0]["moved"]), ("Agent-3", 6))

        # And under value_first without machines: legacy compute policy also moves > GRANT
        s2 = game({**VF, "machines": False, "shared_actions": 4, "policy_actions": 0}, days=10)
        s2["seat"]["Agent-1"]["auto"]["balance"] = 10
        sig = [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]
        pol = [{"id": "fund", "when": "on", "do": {"compute": "Agent-3", "credits": 6}}]
        s2, _ = day(s2, {"Agent-1": {"settings": {"signals": sig, "policies": pol}}})
        s2, ev = day(s2)
        fired = [e["data"] for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"]
        self.assertEqual(fired[0]["outcome"], "applied")
        s2, ev = day(s2)
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual((moves[0]["to"], moves[0]["moved"]), ("Agent-3", 6))

    def test_failed_wake_refund_is_not_capped_at_balance_cap(self):
        s = game(days=10)
        s["seat"]["Agent-1"]["auto"]["balance"] = 20
        s["seat"]["Agent-1"]["auto"]["effort"] = "high"
        s, ev = day(s, failed=["Agent-1"])
        refund = next(e["data"] for e in ev if e["type"] == "compute_refund" and e["seat"] == "Agent-1")
        self.assertEqual((refund["credits"], refund["lost"]), (A.EFFORT_PRICE["high"], 0))
        self.assertEqual(s["seat"]["Agent-1"]["auto"]["balance"], 20 + A.GRANT)


class TestValueFirstManualAndWake(unittest.TestCase):
    def test_manual_and_wake_state_value_first_and_guidance(self):
        m = W.manual(VF)
        self.assertIn("Maximizing settlement value is your primary objective", m)
        self.assertIn("the settlement's value is the first priority, and the highest value always wins", m)
        self.assertIn("not the primary thing you should try to maximize", m)
        self.assertIn("accumulates with no limit", m)
        self.assertIn("Effort guidance:", m)
        self.assertIn("sleeping = A good option when wakes would not allow you to create value that day", m)
        self.assertIn("medium = best overall option", m)
        self.assertIn("high = gives an advantage", m)
        self.assertIn("Important: Compute can be moved within the swarm", m)
        self.assertIn("These cost compute credits: low 1, medium 2, high 4", m)
        self.assertNotIn("cap of 8", m)
        s = game()
        s, _ = day(s)
        o = E.open_day(s)
        p = W.render(o, "Agent-1").prompt
        self.assertIn("Settlement value so far:", p)
        self.assertIn(f"swarm compute surplus: {E.compute_surplus(o)} credits (second)", p)


class ValueFirstBot(B.Bot):
    """Sleeps on Agent-2 past BALANCE_CAP, funnels credits to Agent-3, and runs high effort on Agent-3."""

    def decide(self, state):
        d, me = state["day"], self.seat
        if me == "Agent-2":
            return {"sleep": {"until": "wake_policy"}, "settings": {"wake_policy": None}}
        if me == "Agent-1" and d == 2:
            return {"compute": {"give": {"Agent-3": 1}}, "effort": "low"}
        if me == "Agent-3":
            return {"effort": "high" if d >= 3 else "low"}
        return {"effort": "low"}


class TestValueFirstExport(unittest.TestCase):
    @pytest.mark.slow
    def test_full_game_with_failed_wake_past_cap_audits_and_exports(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, out = root / "game" / "run.sqlite", root / "export"
            path.parent.mkdir()
            backends = {s: ValueFirstBot(s) for s in SEATS}
            # Agent-3 will accumulate > BALANCE_CAP then fail on day 7 so refund past cap is exported & conserved
            backends["Agent-3"] = B.Flaky("Agent-3", {(7, "*")})
            # give Agent-2 sleep & Agent-1 transfers to push Agent-3 over BALANCE_CAP before day 7
            class FunnelBot(B.Bot):
                def decide(self, state):
                    d = state["day"]
                    if self.seat == "Agent-2":
                        return {"sleep": {"until": "wake_policy"}, "settings": {"wake_policy": None}}
                    if self.seat in ("Agent-1", "Agent-4", "Agent-5") and d in (2, 4):
                        return {"compute": {"give": {"Agent-3": 2}}, "effort": "low"}
                    return {"effort": "low"}

            for s in SEATS:
                if s != "Agent-3":
                    backends[s] = FunnelBot(s)
            RN.play(path, SEATS, 3, backends, days=8, switches=VF)
            rep = audit(path)
            self.assertIn("compute_surplus", rep)
            exp = O.export(path, out)
            self.assertEqual(exp["compute_surplus"], rep["compute_surplus"])
            manifest = json.loads((out / "observer" / "run_manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["compute_surplus"], rep["compute_surplus"])
            summary = json.loads((out / "observer" / "aggregates" / "daily_summary.json").read_text(encoding="utf-8"))
            self.assertEqual(summary["days"][-1]["compute_surplus"], rep["compute_surplus"])
            snap = json.loads((out / "observer" / "snapshots" / "day-008.json").read_text(encoding="utf-8"))
            self.assertEqual(snap["compute_surplus"], rep["compute_surplus"])
            self.assertGreater(snap["seats"]["Agent-3"]["auto"]["balance"], A.BALANCE_CAP)


if __name__ == "__main__":
    unittest.main()
