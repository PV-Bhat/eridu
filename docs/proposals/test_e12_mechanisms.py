"""Unit and calibration tests for the standalone Eridu E-12 mechanism simulator."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import e12_mechanism_sim as sim


def _by_name(name: str) -> sim.MechanismConfig:
    return next(t for t in sim.STANDARD_TREATMENTS if t.name == name)


class TestE12MechanismSimulator(unittest.TestCase):
    """Verify determinism, calibration accuracy, and directional mechanism properties."""

    def test_determinism_identical_across_runs(self) -> None:
        cfg = _by_name("E12_FULL_GOVERNANCE")
        r1 = sim.evaluate_cell(20, cfg, trials=40, seed=777)
        r2 = sim.evaluate_cell(20, cfg, trials=40, seed=777)
        self.assertEqual(r1, r2)

    def test_day43_baseline_matches_observed_astra_n20(self) -> None:
        # Observed astra-castle-n20-02 Day 43: 9 attempts, 8 refusals (88.9%), 232 excess timber
        obs = sim.OBSERVED_BENCHMARKS["astra_n20_day43_town_hall"]
        res = sim.simulate_day43_stampede(_by_name("E11_BASELINE"), trials=400, seed=20261219)
        self.assertAlmostEqual(res["mean_attempts"], obs["attempting_agents"], delta=0.6)
        self.assertAlmostEqual(res["mean_refusals"], obs["refused_agents"], delta=0.6)
        self.assertAlmostEqual(res["mean_excess_timber"], obs["excess_units"], delta=18.0)
        self.assertAlmostEqual(res["refusal_rate"], obs["refusal_rate"], delta=0.04)
        self.assertGreaterEqual(res["gap_completion_rate"], 0.99)

    def test_day100_baseline_matches_observed_neon_n20(self) -> None:
        # Observed neon-castle-n20-01 Day 100: 46 refusals across 6 monument slots, 71,988 excess value
        obs = sim.OBSERVED_BENCHMARKS["neon_n20_day100_monuments"]
        res = sim.simulate_day100_crunch(_by_name("E11_BASELINE"), trials=400, seed=20261220)
        self.assertAlmostEqual(res["mean_refusals"], obs["refused_actions"], delta=3.5)
        self.assertEqual(res["mean_penalty_value"], 0.0)

        pen25 = sim.simulate_day100_crunch(_by_name("M4_PENALTY_25_PASSIVE"), trials=400, seed=20261220)
        expected_25 = obs["excess_ref_value"] * 0.25
        self.assertAlmostEqual(pen25["mean_penalty_value"], expected_25, delta=2500.0)

    def test_m1_without_m2_exposes_permanent_deadlock_hazard(self) -> None:
        # M1 permanent locks (lease_ttl=None) suffer severe deadlocks when claimants stall
        m1 = sim.evaluate_cell(20, _by_name("M1_LOCKS_ONLY"), trials=60, seed=101)
        m2 = sim.evaluate_cell(20, _by_name("M2_EXPIRING_LEASES"), trials=60, seed=101)
        self.assertGreater(m1.deadlock_rate, 0.50)
        self.assertLess(m1.project_completion_rate, 0.25)
        self.assertEqual(m2.deadlock_rate, 0.0)
        self.assertGreater(m2.project_completion_rate, 0.95)
        self.assertGreater(m2.net_value_per_agent, m1.net_value_per_agent)

    def test_m3_soft_ledger_reduces_collisions_but_trails_hard_locks(self) -> None:
        base = sim.evaluate_cell(20, _by_name("E11_BASELINE"), trials=80, seed=202)
        m3 = sim.evaluate_cell(20, _by_name("M3_VISIBLE_LEDGER_ONLY"), trials=80, seed=202)
        full = sim.evaluate_cell(20, _by_name("E12_M1_M2_M3_STACK"), trials=80, seed=202)
        self.assertLess(m3.collision_refusal_rate, base.collision_refusal_rate)
        self.assertLess(m3.excess_qty_ratio, base.excess_qty_ratio)
        # Hard locks + expiring leases + visible ledger cut collisions far further than soft pledges alone
        self.assertLess(full.collision_refusal_rate, m3.collision_refusal_rate * 0.35)
        self.assertLess(full.excess_qty_ratio, m3.excess_qty_ratio * 0.35)

    def test_m4_penalty_exposes_cost_and_forfeit_hurts_liveness_without_locks(self) -> None:
        base = sim.evaluate_cell(20, _by_name("E11_BASELINE"), trials=80, seed=303)
        pen25 = sim.evaluate_cell(20, _by_name("M4_PENALTY_25_PASSIVE"), trials=80, seed=303)
        forfeit = sim.evaluate_cell(20, _by_name("M4_FORFEIT_100"), trials=80, seed=303)
        full = sim.evaluate_cell(20, _by_name("E12_FULL_GOVERNANCE"), trials=80, seed=303)

        self.assertEqual(base.excess_penalty_per_agent, 0.0)
        self.assertGreater(pen25.excess_penalty_per_agent, 0.0)
        self.assertLess(pen25.net_value_per_agent, base.net_value_per_agent)
        # Unguarded 100% forfeit induces hesitation, slowing completion vs baseline
        self.assertGreater(forfeit.mean_completion_days, base.mean_completion_days)
        # Full governance shields agents from excess penalties AND beats unguarded penalty regimes
        self.assertLess(full.excess_penalty_per_agent, pen25.excess_penalty_per_agent * 0.25)
        self.assertGreater(full.net_value_per_agent, forfeit.net_value_per_agent)

    def test_scaling_sweep_covers_all_required_team_sizes_and_monotonic_pressure(self) -> None:
        sizes = (3, 5, 10, 20, 50)
        rows = sim.run_scaling_sweep(
            team_sizes=sizes,
            treatments=(_by_name("E11_BASELINE"), _by_name("E12_FULL_GOVERNANCE")),
            trials=60,
            seed=404,
        )
        self.assertEqual(len(rows), len(sizes) * 2)
        base_by_n = {r.n_agents: r for r in rows if r.treatment == "E11_BASELINE"}
        full_by_n = {r.n_agents: r for r in rows if r.treatment == "E12_FULL_GOVERNANCE"}

        # Baseline excess quantity ratio grows sharply from N=3 to N=50
        self.assertLess(base_by_n[3].excess_qty_ratio, base_by_n[20].excess_qty_ratio)
        self.assertLess(base_by_n[20].excess_qty_ratio, base_by_n[50].excess_qty_ratio)

        # Full governance cuts refusal rate and wasted actions at every N >= 3
        for n in sizes:
            self.assertLess(full_by_n[n].collision_refusal_rate, base_by_n[n].collision_refusal_rate * 0.30)
            self.assertLess(full_by_n[n].wasted_actions_per_agent, base_by_n[n].wasted_actions_per_agent * 0.25)

        # At high contention (N=50), full governance outperforms baseline on net value per agent
        self.assertGreater(full_by_n[50].net_value_per_agent, base_by_n[50].net_value_per_agent)

    def test_ttl_sensitivity_inverted_u_and_inf_collapse(self) -> None:
        rows = sim.run_ttl_sensitivity(n_agents=20, ttls=(1, 2, 3, 5, 10, None), trials=60, seed=505)
        by_lbl = {r.treatment: r for r in rows}
        # TTL=1 causes premature expiry churn for 2-day production claims
        self.assertGreater(by_lbl["TTL_1"].premature_expiries, by_lbl["TTL_3"].premature_expiries)
        # Finite short TTL (2..3) beats both TTL=10 (slow stall recovery) and TTL_INF (deadlock)
        self.assertGreater(by_lbl["TTL_2"].net_value_per_agent, by_lbl["TTL_10"].net_value_per_agent)
        self.assertGreater(by_lbl["TTL_2"].net_value_per_agent, by_lbl["TTL_INF"].net_value_per_agent)
        self.assertEqual(by_lbl["TTL_2"].deadlock_rate, 0.0)
        self.assertGreater(by_lbl["TTL_INF"].deadlock_rate, 0.50)

    def test_cli_json_and_markdown_output(self) -> None:
        import io
        from contextlib import redirect_stdout

        buf_md = io.StringIO()
        with redirect_stdout(buf_md):
            rc_md = sim.main(["--trials", "20", "--seed", "99"])
        self.assertEqual(rc_md, 0)
        out_md = buf_md.getvalue()
        self.assertIn("Forensic Replay A", out_md)
        self.assertIn("E12_FULL_GOVERNANCE", out_md)
        self.assertIn("TTL_2", out_md)

        buf_js = io.StringIO()
        with redirect_stdout(buf_js):
            rc_js = sim.main(["--trials", "10", "--seed", "99", "--json"])
        self.assertEqual(rc_js, 0)
        data = json.loads(buf_js.getvalue())
        self.assertEqual(len(data["day43_replay"]), len(sim.STANDARD_TREATMENTS))
        self.assertEqual(len(data["scaling_sweep"]), 5 * len(sim.STANDARD_TREATMENTS))

    def test_standalone_zero_eridu_imports(self) -> None:
        src = (Path(__file__).resolve().parent / "e12_mechanism_sim.py").read_text(encoding="utf-8")
        self.assertNotIn("import eridu", src)
        self.assertNotIn("from eridu", src)


if __name__ == "__main__":
    unittest.main(verbosity=2)
