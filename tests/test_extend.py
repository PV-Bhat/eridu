"""Continuing a finished game past its last day (eridu/extend.py)."""

import json
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from eridu import bots as B
from eridu import extend as X
from eridu import observer as O
from eridu import runner as RN
from eridu.audit import AuditError, audit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from run_game import PRESETS         # noqa: E402

SEATS = ["Agent-1", "Agent-2", "Agent-3"]


def play(path, days):
    return RN.play(path, SEATS, "ext-1", {s: B.Steward(s) for s in SEATS}, days=days, switches=PRESETS["thrift"])


class TestExtend(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "run.sqlite"

    def tearDown(self):
        self.tmp.cleanup()

    def test_a_finished_game_continues_with_new_trader_waves_and_audits(self):
        play(self.path, 4)
        before = audit(self.path)["score"]
        ext = X.extend(self.path, 15)
        self.assertEqual((ext["at_day"], ext["from_days"], ext["to_days"]), (4, 4, 15))
        self.assertTrue(ext["traders"])                          # 11 more days hold trader waves
        self.assertTrue(all(v["announce"] >= 5 for v in ext["traders"].values()))
        state = play(self.path, 15)
        self.assertEqual((state["day"], state["days"]), (15, 15))
        report = audit(self.path)
        self.assertEqual(report["days"], 15)
        self.assertNotEqual(report["score"], before)
        exported = O.export(self.path, Path(self.tmp.name) / "export")
        self.assertEqual(exported["days"], 15)
        X.extend(self.path, 18)                                  # a second extension chains
        play(self.path, 18)
        self.assertEqual(audit(self.path)["days"], 18)

    def test_a_game_in_progress_is_lengthened_with_no_last_day_at_the_old_length(self):
        class Killed(B.Steward):                                  # the runner's process dies during day 4
            def decide(self, state):
                if state["day"] > 3:
                    raise KeyboardInterrupt
                return super().decide(state)
        with self.assertRaises(KeyboardInterrupt):
            RN.play(self.path, SEATS, "ext-2", {s: Killed(s) for s in SEATS}, days=6, switches=PRESETS["thrift"])
        ext = X.extend(self.path, 12)
        self.assertEqual((ext["at_day"], ext["from_days"], ext["to_days"]), (3, 6, 12))
        state = RN.play(self.path, SEATS, "ext-2", {s: B.Steward(s) for s in SEATS}, days=12, switches=PRESETS["thrift"])
        self.assertEqual((state["day"], state["days"]), (12, 12))
        self.assertEqual(audit(self.path)["days"], 12)
        with closing(sqlite3.connect(self.path)) as db:
            events = [json.loads(r)["outcome"]["data"] for (r,) in db.execute("SELECT record FROM events")]
        # day 6 was an ordinary day: houses ate on it, as on any day but the last
        self.assertTrue(any(e["type"] == "resource_flow" and e["day"] == 6 and e["data"].get("cause") == "consumption"
                            for e in events))

    def test_it_refuses_a_shorter_game_a_game_in_progress_and_a_stopped_run(self):
        play(self.path, 3)
        with self.assertRaisesRegex(ValueError, "longer"):
            X.extend(self.path, 3)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("INSERT INTO stopped VALUES (1, 3, 'test')")
        with self.assertRaisesRegex(ValueError, "stopped"):
            X.extend(self.path, 6)

    def test_the_game_length_is_still_pinned_without_an_extension(self):
        play(self.path, 3)
        with self.assertRaisesRegex(ValueError, "different config"):
            play(self.path, 6)

    def test_the_audit_checks_the_recorded_waves(self):
        play(self.path, 4)
        X.extend(self.path, 15)
        play(self.path, 15)
        with closing(sqlite3.connect(self.path)) as db, db:
            (traders,) = db.execute("SELECT traders FROM extensions").fetchone()
            waves = json.loads(traders)
            first = sorted(waves)[0]
            waves[first]["price"] = {g: p + 1 for g, p in waves[first]["price"].items()}
            db.execute("UPDATE extensions SET traders = ?", (json.dumps(waves),))
        with self.assertRaisesRegex(AuditError, "trader waves"):
            audit(self.path)


if __name__ == "__main__":
    unittest.main()
