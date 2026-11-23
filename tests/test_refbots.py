"""Stage 2 reference swarms and E7's price calibration (docs/run-notes/price-calibration.md)."""

import sys
import tempfile
import unittest
from pathlib import Path

from eridu import bots as B
from eridu import runner as RN
from eridu.audit import audit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import calibrate_price as C          # noqa: E402
from run_game import PRESETS         # noqa: E402


class TestSteward(unittest.TestCase):
    def test_the_competent_solo_swarm_more_than_doubles_the_idle_floor_at_every_n(self):
        for n in (3, 6):
            idle, _ = C.play(C.IdleSleeper, n, "cal-101")
            steward, _ = C.play(B.Steward, n, "cal-101")
            self.assertGreater(steward, 2 * idle, msg=n)

    def test_it_is_deterministic_and_reads_its_progress_from_the_state(self):
        self.assertEqual(C.play(B.Steward, 3, "cal-102"), C.play(B.Steward, 3, "cal-102"))
        bot = B.Steward("Agent-1")
        self.assertEqual(bot.plan, B.Steward.PLAN)

    def test_it_plays_a_real_runner_game_that_audits(self):
        seats = ["Agent-1", "Agent-2", "Agent-3"]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            RN.play(path, seats, "cal-103", {s: B.Steward(s) for s in seats}, days=6, switches=PRESETS["thrift"])
            self.assertGreater(audit(path)["score"], 0)


class TestPriceBand(unittest.TestCase):
    def test_the_price_of_1_sits_inside_the_calibrated_band(self):
        """Doing nothing and blind sleep must lose to the steward at price 1; sleeping by judgment must win."""
        rows = {name: C.play(bot, 3, "cal-104") for name, bot in C.SWARMS.items()}
        score = {name: w - 1 * c for name, (w, c) in rows.items()}
        self.assertGreater(score["steward"], score["idle"])
        self.assertGreater(score["steward"], score["napper"])
        self.assertGreater(score["sleeper"], score["steward"])
        w, c = rows["steward"]
        self.assertGreaterEqual(1 * c, C.MATERIAL * w)        # the compute term is material at price 1


if __name__ == "__main__":
    unittest.main()
