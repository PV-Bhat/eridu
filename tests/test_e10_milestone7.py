"""E10 M7: tests for the rewritten machines manual (including worked examples & owner's example),
the StewardMachine reference bot (day-1 compile + sleep, audit + export), and E10 switch isolation."""

import pytest
import json
import tempfile
import unittest
from pathlib import Path

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import observer as O
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
SW_M = dict(PRESETS["machines"])
SW_GH = dict(PRESETS["guild_halls"])


def manual_example(sw):
    line = next(x for x in W.manual(sw).splitlines() if x.startswith('{"actions"'))
    return json.loads(line)


class TestE10Manual(unittest.TestCase):
    def test_machines_manual_documents_grammar_signals_lookups_castle_and_worked_examples(self):
        m = W.manual(SW_M)
        for phrase in ("HOW TO PLAY", "THE LANGUAGE", "EXPRESSION GRAMMAR", "READING OTHER PROGRAMS",
                       "EXAMPLES", "cloth_trader_handoff", "durable_handoff",
                       '{"read": ["Agent-2"]}', '"machine"', '"read"'):
            self.assertIn(phrase, m)
        self.assertNotIn("CASTLE LEVEL 1 AND GUILD HALLS", m)
        m_gh = W.manual(SW_GH)
        self.assertIn("CASTLE LEVEL 1 AND GUILD HALLS", m_gh)
        self.assertIn('["deliver", "castle", good, qty]', m_gh)
        self.assertIn('["build", "guild hall"]', m_gh)
        # Non-machines manual is unchanged
        self.assertNotIn("ECONOMIC MACHINES", W.manual(PRESETS["thrift"]))

    def test_manual_example_reply_and_worked_machines_execute_with_zero_refusals(self):
        # 1. Manual's top-level example reply works and runs while sleeping
        s = E.new_state(SEATS, 4, 20, SW_M)
        reply = manual_example(SW_M)
        reply["settings"].pop("priority", None)
        reply["actions"] = []
        s["seat"]["Agent-1"]["stock"]["cloth"] = 30
        s, _ = E.play_day(s, {"Agent-1": reply})
        refusals = [x["text"] for x in s["log"]["Agent-1"] if x["text"].startswith("refused")]
        self.assertEqual(refusals, [])
        fired = 0
        for _ in range(3):
            opened = E.open_day(s)
            self.assertNotIn("Agent-1", opened["today"]["awake"])
            s, ev = E.resolve_day(opened, {})
            fired += sum(1 for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"
                         and e["data"]["outcome"] == "applied")
        self.assertEqual(fired, 3)
        self.assertEqual(s["seat"]["Agent-1"]["stock"]["cloth"], 30 - 3 * 2)

        # 2. Both worked JSON examples in the manual parse cleanly and are accepted by the engine!
        lines = W.manual(SW_M).splitlines()
        owner_json = json.loads(next(l for l in lines if '"cloth_trader_handoff"' in l))
        worked_json = json.loads(next(l for l in lines if '"durable_handoff"' in l))
        s2 = E.new_state(SEATS, 4, 20, SW_M)
        s2, _ = E.play_day(s2, {
            "Agent-1": {"settings": {"machine": {"policies": {"set": [owner_json]}}}},
            "Agent-2": {"settings": {"machine": worked_json}},
        })
        for seat in ("Agent-1", "Agent-2"):
            refs = [x["text"] for x in s2["log"][seat] if x["text"].startswith("refused")]
            self.assertEqual(refs, [], msg=(seat, refs))


class TestStewardMachineBot(unittest.TestCase):
    @pytest.mark.slow
    def test_steward_machine_compiles_on_day_1_sleeps_builds_wealth_and_passes_audit_and_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            p_mach, out_mach = root / "mach" / "run.sqlite", root / "mach_export"
            p_base = root / "base" / "run.sqlite"
            p_mach.parent.mkdir()
            p_base.parent.mkdir()

            mach_final = RN.play(p_mach, SEATS, 1, {s: B.StewardMachine(s) for s in SEATS}, days=20, switches=SW_M)
            base_final = RN.play(p_base, SEATS, 1, {s: B.Steward(s) for s in SEATS}, days=20, switches=SW_M)

            rep = audit(p_mach)
            self.assertEqual(rep["days"], 20)
            exp = O.export(p_mach, out_mach)
            self.assertEqual(exp["days"], 20)

            # StewardMachine spends only day-1 medium wake (2 credits/seat = 8 total) across 20 days!
            # The day-12 check-in is free. The bot starts a new sleep on day 13.
            self.assertEqual(mach_final["compute_charged"], 2 * len(SEATS))
            self.assertGreater(E.compute_surplus(mach_final), E.compute_surplus(base_final))
            # Exact economic parity with awake Steward while sleeping 18 of 20 days!
            self.assertEqual(E.score(mach_final), E.score(base_final))
            # Every seat expanded well beyond its starting 4 buildings
            for seat in SEATS:
                self.assertEqual(mach_final["seat"][seat]["auto"]["sleep"],
                                 {"until": "wake_policy", "since": 3 + A.CHECKIN_DAYS})
                owned = sum(1 for b in mach_final["buildings"].values() if b["owner"] == seat)
                self.assertGreater(owned, 4)


if __name__ == "__main__":
    unittest.main()
