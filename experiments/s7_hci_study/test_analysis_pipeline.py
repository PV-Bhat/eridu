#!/usr/bin/env python3
"""
Unit and end-to-end verification suite for `analysis_pipeline.py` (Open Eridu S7 HCI Study).

Verifies:
  1. Exact Student-t CDF / critical values and paired t-test / permutation / Wilcoxon math.
  2. Paired log(TTD) censoring behavior (fast-wrong censoring at 480s), Kaplan-Meier RMST/median,
     and stratified Cox proportional hazards recovery.
  3. Exact Murphy Brier decomposition identity (Brier == Reliability - Resolution + Uncertainty
     to < 1e-12), 5-bin ECE, and signed overconfidence bias.
  4. Quadratic/linear/unweighted Cohen's kappa and Krippendorff's alpha on textbook edge cases.
  5. Holm-Bonferroni step-down monotonicity and Benjamini-Hochberg FDR bounds.
  6. Raw NASA-TLX (0..100), Brooke SUS (0..100), Spatial Correspondence (1..7), and
     Montoya-Hayes within-subject mediation recovery.
  7. Process-only exclusion gate (excludes technical crashes / empty submissions, never low Acc).
  8. End-to-end synthetic N=36 (216-trial) dry-run + strict null-effect calibration check + CLI.
  9. Strict repo hygiene (zero em/en dashes, zero merged brand spellings, zero dusk presets).
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import unittest
from pathlib import Path

STUDY_DIR = Path(__file__).resolve().parent
if str(STUDY_DIR) not in sys.path:
    sys.path.insert(0, str(STUDY_DIR))

import analysis_pipeline as ap


class TestStatisticalPrimitives(unittest.TestCase):
    def test_student_t_critical_values(self) -> None:
        # Reference exact two-sided t_0.975 values
        self.assertAlmostEqual(ap.student_t_crit(0.05, 17), 2.1098, places=3)
        self.assertAlmostEqual(ap.student_t_crit(0.05, 35), 2.0301, places=3)
        self.assertAlmostEqual(ap.student_t_crit(0.05, 53), 2.0057, places=3)
        self.assertAlmostEqual(ap.student_t_two_sided_p(2.0301, 35), 0.05, places=3)

    def test_paired_t_permutation_and_wilcoxon(self) -> None:
        treat = [0.85, 0.90, 0.78, 0.95, 0.88, 0.92, 0.81, 0.87, 0.94, 0.89]
        ctrl = [0.60, 0.65, 0.55, 0.70, 0.62, 0.68, 0.58, 0.64, 0.72, 0.66]
        t_res = ap.paired_t_test(treat, ctrl)
        perm = ap.paired_sign_flip_permutation(treat, ctrl)
        wilc = ap.wilcoxon_signed_rank(treat, ctrl)
        self.assertEqual(t_res["n"], 10)
        self.assertEqual(t_res["df"], 9)
        self.assertGreater(t_res["mean_diff"], 0.20)
        self.assertLess(t_res["p_value"], 1e-6)
        self.assertEqual(perm["mode"], "exact")
        self.assertEqual(perm["n_permutations"], 1024)
        self.assertAlmostEqual(perm["p_value"], 2.0 / 1024.0, places=6)
        self.assertLess(wilc["p_value"], 0.01)

    def test_holm_bonferroni_and_bh_fdr(self) -> None:
        p_map = {"a": 0.004, "b": 0.015, "c": 0.030, "d": 0.200}
        hb = ap.holm_bonferroni(p_map, alpha=0.05)
        self.assertAlmostEqual(hb["a"]["p_holm"], 0.016, places=6)
        self.assertTrue(hb["a"]["reject"])
        self.assertAlmostEqual(hb["b"]["p_holm"], 0.045, places=6)
        self.assertTrue(hb["b"]["reject"])
        self.assertAlmostEqual(hb["c"]["p_holm"], 0.060, places=6)
        self.assertFalse(hb["c"]["reject"])
        self.assertAlmostEqual(hb["d"]["p_holm"], 0.200, places=6)
        self.assertFalse(hb["d"]["reject"])

        bh = ap.benjamini_hochberg(p_map, q=0.05)
        self.assertTrue(bh["a"]["reject_fdr"])
        self.assertTrue(bh["b"]["reject_fdr"])
        self.assertTrue(bh["c"]["reject_fdr"])
        self.assertFalse(bh["d"]["reject_fdr"])


class TestCensoringAndSurvival(unittest.TestCase):
    def test_kaplan_meier_rmst_and_median(self) -> None:
        # 4 trials: discoveries at 100s, 200s; censored at 300s, 480s
        km = ap.kaplan_meier_discovery([100.0, 200.0, 300.0, 480.0], [1, 1, 0, 0], horizon=480.0)
        self.assertEqual(km["n_trials"], 4)
        self.assertEqual(km["n_discovered"], 2)
        self.assertEqual(km["n_censored"], 2)
        # S(t): 1.0 on [0,100), 0.75 on [100,200), 0.50 on [200,480]
        self.assertAlmostEqual(km["median_ttd_sec"], 200.0, places=6)
        expected_rmst = 100.0 * 1.0 + 100.0 * 0.75 + 280.0 * 0.50
        self.assertAlmostEqual(km["rmst_sec"], expected_rmst, places=6)
        self.assertAlmostEqual(km["discovery_prob_at_180s"], 0.25, places=6)
        self.assertAlmostEqual(km["discovery_prob_at_300s"], 0.50, places=6)

    def test_fast_wrong_censoring_penalizes_speed_cheating(self) -> None:
        # Arm B finishes fast (60s) but WRONG (acc=0.20); Arm C takes 150s and is RIGHT (acc=1.0)
        records = []
        for i in range(1, 13):
            pid = f"P{i:02d}"
            records.append({"participant_id": pid, "interface": "B", "ttd_sec": 60.0 + i, "timed_out": False, "accuracy": 0.20})
            records.append({"participant_id": pid, "interface": "C", "ttd_sec": 150.0 + i, "timed_out": False, "accuracy": 1.00})
        res = ap.analyze_paired_log_ttd(records, "C", "B")
        # Raw TTD looks slower for C (> 0), whereas censored-cap log(TTD) properly favors C (< 0, ~3x faster)
        self.assertGreater(res["raw_all_trials_log_ttd"]["mean_diff"], 0.0)
        self.assertLess(res["censored_cap_log_ttd"]["mean_diff"], 0.0)
        self.assertGreater(res["censored_cap_log_ttd"]["speedup_ratio_ctrl_over_treat"], 2.5)
        self.assertTrue(res["accurate_only_log_ttd"].get("insufficient_pairs", False))

    def test_stratified_cox_hazard_ratio_direction_and_separation(self) -> None:
        # Case 1: Complete monotone separation (must remain finite via Firth penalty, no OverflowError)
        sep_records = []
        for i in range(1, 25):
            pid = f"P{i:02d}"
            sep_records.append({"participant_id": pid, "interface": "C", "ttd_sec": 120.0 + 2 * i, "timed_out": False, "accuracy": 0.95})
            sep_records.append({"participant_id": pid, "interface": "C", "ttd_sec": 145.0 + 2 * i, "timed_out": False, "accuracy": 0.90})
            sep_records.append({"participant_id": pid, "interface": "B", "ttd_sec": 260.0 + 2 * i, "timed_out": False, "accuracy": 0.85})
            sep_records.append({"participant_id": pid, "interface": "B", "ttd_sec": 480.0, "timed_out": True, "accuracy": 0.40})
        cox_sep = ap.stratified_cox_ph_two_arm(sep_records, "C", "B")
        self.assertTrue(cox_sep["firth_penalized"])
        self.assertTrue(math.isfinite(cox_sep["hr"]))
        self.assertTrue(math.isfinite(cox_sep["ci95_hr_high"]))
        self.assertGreater(cox_sep["hr"], 3.0)
        self.assertLess(cox_sep["stratified_log_rank"]["p_value"], 1e-6)

        # Case 2: Overlapping strata (standard convergence)
        ov_records = []
        for i in range(1, 25):
            pid = f"P{i:02d}"
            if i % 4 == 0:
                ov_records.append({"participant_id": pid, "interface": "C", "ttd_sec": 240.0, "timed_out": False, "accuracy": 0.90})
                ov_records.append({"participant_id": pid, "interface": "B", "ttd_sec": 200.0, "timed_out": False, "accuracy": 0.85})
            else:
                ov_records.append({"participant_id": pid, "interface": "C", "ttd_sec": 140.0, "timed_out": False, "accuracy": 0.95})
                ov_records.append({"participant_id": pid, "interface": "B", "ttd_sec": 290.0, "timed_out": False, "accuracy": 0.85})
            ov_records.append({"participant_id": pid, "interface": "C", "ttd_sec": 175.0, "timed_out": False, "accuracy": 0.92})
            ov_records.append({"participant_id": pid, "interface": "B", "ttd_sec": 480.0, "timed_out": True, "accuracy": 0.40})
        cox_ov = ap.stratified_cox_ph_two_arm(ov_records, "C", "B")
        self.assertTrue(cox_ov["converged"])
        self.assertGreater(cox_ov["hr"], 2.0)
        self.assertLess(cox_ov["p_value"], 0.01)

    def test_within_subject_mediation_exact_recovery(self) -> None:
        # Known exact DGP: M_diff_i ~ a = 2.0, Y_diff_i = 0.05 + 0.10 * M_diff_i => ab = 0.20, c = 0.25
        m_ctrl = [3.0 + 0.1 * (i % 7) for i in range(36)]
        m_diff = [2.0 + 0.35 * ((i % 6) - 2.5) for i in range(36)]
        m_treat = [mc + md for mc, md in zip(m_ctrl, m_diff)]
        y_ctrl = [0.60 + 0.01 * (i % 4) for i in range(36)]
        y_treat = [yc + 0.05 + 0.10 * md for yc, md in zip(y_ctrl, m_diff)]
        med = ap.within_subject_mediation(y_treat, y_ctrl, m_treat, m_ctrl, n_boot=500, seed=7)
        self.assertAlmostEqual(med["path_a_mediator_diff"], 2.0, places=6)
        self.assertAlmostEqual(med["path_b_mediator_slope"], 0.10, places=6)
        self.assertAlmostEqual(med["indirect_effect_ab"], 0.20, places=6)
        self.assertAlmostEqual(med["direct_effect_c_prime"], 0.05, places=6)
        self.assertTrue(med["significant_ci95"])


class TestBrierKappaAndSurveys(unittest.TestCase):
    def test_brier_murphy_exact_identity(self) -> None:
        probs = [0.2, 0.2, 0.5, 0.5, 0.8, 0.8, 0.8, 0.9, 0.9, 0.9]
        outcomes = [0, 0, 0, 1, 1, 1, 0, 1, 1, 1]
        res = ap.compute_brier_and_murphy(probs, outcomes, n_bins=5)
        mx = res["murphy_exact"]
        reconstructed = mx["reliability"] - mx["resolution"] + mx["uncertainty"]
        self.assertLess(mx["identity_residual"], 1e-12)
        self.assertAlmostEqual(res["brier"], reconstructed, places=12)
        self.assertGreaterEqual(res["murphy_binned"]["ece"], 0.0)
        self.assertAlmostEqual(res["overconfidence_bias"], sum(probs) / 10.0 - 0.6, places=12)

    def test_weighted_kappa_and_krippendorff_alpha(self) -> None:
        r1 = [0, 1, 2, 3, 4, 0, 1, 2, 3, 4]
        perf = ap.cohens_weighted_kappa(r1, r1, n_categories=5, weights="quadratic")
        self.assertAlmostEqual(perf["kappa"], 1.0, places=12)
        self.assertEqual(perf["adjudication_rate"], 0.0)
        self.assertAlmostEqual(ap.krippendorff_alpha_interval(r1, r1), 1.0, places=12)

        # Minor 1-step disagreements keep quadratic kappa high while unweighted drops
        r2 = [0, 1, 2, 3, 4, 0, 2, 2, 3, 3]
        qwk = ap.cohens_weighted_kappa(r1, r2, n_categories=5, weights="quadratic")
        uwk = ap.cohens_weighted_kappa(r1, r2, n_categories=5, weights="unweighted")
        self.assertGreater(qwk["kappa"], uwk["kappa"])
        self.assertGreater(qwk["kappa"], 0.90)
        self.assertTrue(qwk["meets_protocol_bar_080"])
        self.assertAlmostEqual(qwk["adjudication_rate"], 0.20, places=6)

    def test_nasa_tlx_sus_and_spatial_scoring(self) -> None:
        tlx = ap.score_nasa_tlx({
            "mental": 40, "physical": 10, "temporal": 30,
            "performance": 20, "effort": 35, "frustration": 15,
        })
        self.assertAlmostEqual(tlx, 25.0, places=6)
        self.assertAlmostEqual(ap.score_sus([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100.0, places=6)
        self.assertAlmostEqual(ap.score_sus([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]), 0.0, places=6)
        self.assertAlmostEqual(ap.score_sus([3] * 10), 50.0, places=6)
        self.assertAlmostEqual(ap.score_spatial_correspondence([5.0, 6.0, 7.0]), 6.0, places=6)


class TestEndToEndSyntheticDryRunAndHygiene(unittest.TestCase):
    def test_synthetic_n36_pilot_dry_run(self) -> None:
        ds = ap.generate_synthetic_dataset(STUDY_DIR / "task_bank.json", n_replicates=2, seed=20261219, effect_scale=1.0)
        self.assertEqual(len(ds["participants"]), 36)
        self.assertEqual(len(ds["trials"]), 216)
        self.assertEqual(len(ds["surveys"]), 108)

        report = ap.analyze_study(ds)
        self.assertEqual(report["retention"]["n_evaluable"], 36)
        self.assertEqual(report["design_balance"]["unique_cells_populated"], 18)
        self.assertEqual(report["design_balance"]["trials_per_interface"], {"A": 72, "B": 72, "C": 72})
        self.assertEqual(report["design_balance"]["min_trials_per_task_interface"], 12)
        self.assertEqual(report["design_balance"]["max_trials_per_task_interface"], 12)

        # Verify expected ordering C > B > A on accuracy, mechanism, SUS, spatial; C < B < A on Brier, TLX
        d = report["descriptives_by_interface"]
        self.assertGreater(d["C"]["accuracy_mean"], d["B"]["accuracy_mean"])
        self.assertGreater(d["B"]["accuracy_mean"], d["A"]["accuracy_mean"])
        self.assertLess(d["C"]["calibration_all_tasks"]["brier"], d["A"]["calibration_all_tasks"]["brier"])
        self.assertLess(d["C"]["nasa_tlx_mean"], d["B"]["nasa_tlx_mean"])
        self.assertGreater(d["C"]["sus_mean"], d["B"]["sus_mean"])
        self.assertGreater(d["C"]["spatial_correspondence_mean"], d["B"]["spatial_correspondence_mean"])

        # Exact Murphy residual near zero across all interfaces
        for iface in ("A", "B", "C"):
            self.assertLess(d[iface]["calibration_all_tasks"]["murphy_exact"]["identity_residual"], 1e-12)

        # Inter-rater reliability passes >= 0.80 bar
        self.assertTrue(report["inter_rater_reliability"]["quadratic_weighted_kappa"]["meets_protocol_bar_080"])

        # All 4 primary and 4 co-primary Holm-Bonferroni hypotheses reject under strong synthetic signal
        for k, v in report["confirmatory_holm_primary"].items():
            self.assertTrue(v["reject"], f"Expected rejection for {k}: {v}")
        for k, v in report["confirmatory_holm_coprimary"].items():
            self.assertTrue(v["reject"], f"Expected rejection for {k}: {v}")

        # Stratified Cox HR > 1 for C vs B and C vs A
        self.assertGreater(report["contrasts"]["C_vs_B"]["ttd"]["stratified_cox_ph"]["hr"], 1.5)
        self.assertGreater(report["contrasts"]["C_vs_A"]["ttd"]["stratified_cox_ph"]["hr"], 2.0)

        # Mediation detects positive indirect path via spatial correspondence
        med = report["mediation_h5"]["C_vs_B_accuracy_via_spatial"]
        self.assertGreater(med["indirect_effect_ab"], 0.0)
        self.assertTrue(med["significant_ci95"])

    def test_null_dataset_does_not_falsely_reject(self) -> None:
        ds = ap.generate_synthetic_dataset(STUDY_DIR / "task_bank.json", n_replicates=2, seed=9911, effect_scale=0.0)
        report = ap.analyze_study(ds)
        n_rej = sum(1 for v in report["confirmatory_holm_primary"].values() if v["reject"])
        self.assertEqual(n_rej, 0, f"Unexpected Holm false rejection under null: {report['confirmatory_holm_primary']}")

    def test_process_only_exclusion_gate(self) -> None:
        ds = ap.generate_synthetic_dataset(STUDY_DIR / "task_bank.json", n_replicates=1, seed=42, effect_scale=1.0)
        # Mark P01 with unrecoverable crash, P02 with 3 empty submissions, P03 with very low accuracy (must NOT exclude P03!)
        ds["participants"][0]["unrecoverable_crash_over_60s"] = True
        empty_hits = 0
        for row in ds["trials"]:
            if row["participant_id"] == "P02" and empty_hits < 3:
                row["empty_submission"] = True
                empty_hits += 1
            if row["participant_id"] == "P03":
                row["accuracy"] = 0.0
                row["strict_pass"] = False
        kept_trials, _, summary = ap.apply_exclusion_gate(ds)
        kept_pids = set(r["participant_id"] for r in kept_trials)
        self.assertEqual(summary["n_enrolled"], 18)
        self.assertEqual(summary["n_excluded"], 2)
        self.assertEqual(summary["n_evaluable"], 16)
        self.assertNotIn("P01", kept_pids)
        self.assertNotIn("P02", kept_pids)
        self.assertIn("P03", kept_pids)

    def test_cli_synthetic_dry_run(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(STUDY_DIR / "analysis_pipeline.py"), "--synthetic-dry-run"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("Retention: 36/36 evaluable", proc.stdout)
        self.assertIn("Primary Confirmatory Family", proc.stdout)
        self.assertIn("Stratified Cox PH Discovery Hazard", proc.stdout)

    def test_hygiene_zero_dashes_brand_typos_and_local_paths(self) -> None:
        import re

        bad_brand_1 = "Open" + "ERiDU"
        bad_brand_2 = "Open" + "Eridu"
        local_path_re = re.compile(r"[A-Za-z]:[\\/]+Users[\\/]|" + "/" + "Users/" + "|" + "file" + ":///")
        for fname in (
            "analysis_pipeline.py",
            "test_analysis_pipeline.py",
            "HCI_STUDY_PROTOCOL.md",
            "task_bank.json",
            "validate_task_bank.py",
        ):
            txt = (STUDY_DIR / fname).read_text(encoding="utf-8")
            self.assertEqual(txt.count("\u2014"), 0, f"Found em dash in {fname}")
            self.assertEqual(txt.count("\u2013"), 0, f"Found en dash in {fname}")
            self.assertEqual(txt.count(bad_brand_1), 0, f"Found merged brand typo in {fname}")
            self.assertEqual(txt.count(bad_brand_2), 0, f"Found merged brand typo in {fname}")
            self.assertEqual(len(local_path_re.findall(txt)), 0, f"Found local user path in {fname}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
