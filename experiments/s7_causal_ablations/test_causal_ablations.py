"""
Unit and empirical-alignment test suite for the Day 100 Causal Ablation Study.

Verifies:
  1. Exact corpus alignment (`199` worlds, `179` Act II continuations, `12` accelerating,
     `136` near-linear, `31` degrading = `26` dec + `4` stalled + `1` reversal, `20` no
     afterlife) and strict containment of all `98` runs in `docs/eridu-v11-corpus.json`.
  2. Exact ROC-AUC mathematical invariants and `[0, 1]` bounds across every univariate,
     multivariate, LOMO, 5-fold CV, 3-way, and mechanism-ablation metric.
  3. Exact decision-stump, L2 logistic, and GBDT-stump solver invariants.
  4. Live read-only SQLite feature extraction parity against flagship archived runs.
  5. Bit-exact deterministic reproducibility of the statistical pipeline and Markdown report.
  6. Publication hygiene (zero em/en dashes, zero brand typos, zero hardcoded local paths).
"""

from __future__ import annotations

import json
import math
import re
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import policy_ablation_audit as PAA  # noqa: E402


class TestPureMathPrimitives(unittest.TestCase):
    def test_roc_auc_exact_bounds_and_ties(self) -> None:
        # Perfect separation
        self.assertAlmostEqual(PAA.compute_roc_auc([0, 0, 1, 1], [1.0, 2.0, 3.0, 4.0]), 1.0, places=12)
        # Perfect inversion
        self.assertAlmostEqual(PAA.compute_roc_auc([0, 0, 1, 1], [4.0, 3.0, 2.0, 1.0]), 0.0, places=12)
        # Constant ties -> exact 0.5
        self.assertAlmostEqual(PAA.compute_roc_auc([0, 1, 0, 1], [5.0, 5.0, 5.0, 5.0]), 0.5, places=12)
        # Partial ties: pos=[2, 3], neg=[1, 2] -> pairs: (2>1)=1, (2==2)=0.5, (3>1)=1, (3>2)=1 => 3.5/4 = 0.875
        self.assertAlmostEqual(PAA.compute_roc_auc([0, 0, 1, 1], [1.0, 2.0, 2.0, 3.0]), 0.875, places=12)
        # Degenerate single-class
        self.assertIsNone(PAA.compute_roc_auc([0, 0, 0], [1.0, 2.0, 3.0]))
        self.assertIsNone(PAA.compute_roc_auc([1, 1, 1], [1.0, 2.0, 3.0]))

    def test_decision_stump_exact_separation(self) -> None:
        y = [0, 0, 0, 1, 1, 1]
        x = [0.1, 0.2, 0.3, 0.7, 0.8, 0.9]
        st = PAA.fit_decision_stump(y, x, "metric")
        self.assertEqual(st["direction"], ">=")
        self.assertAlmostEqual(st["threshold"], 0.5, places=6)
        self.assertAlmostEqual(st["youden_j"], 1.0, places=6)
        self.assertAlmostEqual(st["f1"], 1.0, places=6)
        self.assertAlmostEqual(st["mcc"], 1.0, places=6)

        # Inverted direction
        st_inv = PAA.fit_decision_stump(y, [-v for v in x], "neg_metric")
        self.assertEqual(st_inv["direction"], "<=")
        self.assertAlmostEqual(st_inv["youden_j"], 1.0, places=6)

        # Constant feature
        st_const = PAA.fit_decision_stump(y, [1.0] * 6, "const")
        self.assertEqual(st_const["youden_j"], 0.0)

    def test_l2_logistic_and_gbdt_synthetic_separable(self) -> None:
        x_rows = [
            [-2.0, 0.1],
            [-1.5, -0.3],
            [-1.0, 0.2],
            [-0.8, -0.1],
            [1.0, 0.4],
            [1.5, -0.2],
            [2.0, 0.1],
            [2.5, 0.3],
        ]
        y = [0, 0, 0, 0, 1, 1, 1, 1]

        m1 = PAA.fit_l2_logistic(x_rows, y, l2=1.0, balanced=True)
        m2 = PAA.fit_l2_logistic(x_rows, y, l2=1.0, balanced=True)
        p1 = PAA.predict_l2_logistic(m1, x_rows)
        p2 = PAA.predict_l2_logistic(m2, x_rows)
        self.assertEqual(p1, p2)
        self.assertTrue(all(0.0 < p < 1.0 for p in p1))
        self.assertAlmostEqual(PAA.compute_roc_auc(y, p1), 1.0, places=12)

        g1 = PAA.fit_gbdt_stumps(x_rows, y, n_rounds=10, lr=0.25)
        g2 = PAA.fit_gbdt_stumps(x_rows, y, n_rounds=10, lr=0.25)
        gp1 = PAA.predict_gbdt_stumps(g1, x_rows)
        gp2 = PAA.predict_gbdt_stumps(g2, x_rows)
        self.assertEqual(gp1, gp2)
        self.assertTrue(all(0.0 < p < 1.0 for p in gp1))
        self.assertAlmostEqual(PAA.compute_roc_auc(y, gp1), 1.0, places=12)


class TestEmpiricalAuditArtifacts(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.json_path = PAA.DEFAULT_OUT_JSON
        cls.md_path = PAA.DEFAULT_OUT_MD
        if not cls.json_path.is_file():
            raise AssertionError(f"Expected {cls.json_path} to exist; run policy_ablation_audit.py first.")
        cls.results = json.loads(cls.json_path.read_text(encoding="utf-8"))
        cls.md_text = cls.md_path.read_text(encoding="utf-8")

    def test_exact_corpus_alignment_199_worlds_179_continuations(self) -> None:
        ca = self.results["corpus_alignment"]
        self.assertEqual(ca["total_worlds"], 199)
        self.assertEqual(ca["total_continuations"], 179)
        self.assertEqual(ca["total_no_afterlife"], 20)
        self.assertEqual(len(self.results["per_run_features"]), 199)

        reg3 = ca["regime_counts_3way"]
        self.assertEqual(reg3["accelerating"], 12)
        self.assertEqual(reg3["near_linear"], 136)
        self.assertEqual(reg3["degrading"], 31)
        self.assertEqual(reg3["no_afterlife"], 20)
        self.assertEqual(reg3["accelerating"] + reg3["near_linear"] + reg3["degrading"], 179)

        raw = ca["regime_counts_raw"]
        self.assertEqual(raw["accelerating"], 12)
        self.assertEqual(raw["linear"], 136)
        self.assertEqual(raw["decelerating"], 26)
        self.assertEqual(raw["stalled"], 4)
        self.assertEqual(raw["reversal"], 1)
        self.assertEqual(raw["no_afterlife"], 20)

        v11 = ca["v11_subset_verification"]
        self.assertIsNotNone(v11)
        self.assertEqual(v11["v11_total_runs"], 98)
        self.assertEqual(v11["v11_total_continuations"], 76)
        self.assertTrue(v11["v11_all_contained_in_199"])

        # All 199 worlds completed Day 100
        self.assertTrue(all(r["head_round"] == 100 for r in self.results["per_run_features"]))

    def test_all_roc_aucs_strictly_in_unit_interval(self) -> None:
        def check_auc(val: float | None, ctx: str) -> None:
            if val is None:
                return
            self.assertTrue(math.isfinite(val), f"Non-finite AUC at {ctx}: {val}")
            self.assertGreaterEqual(val, 0.0, f"AUC < 0 at {ctx}: {val}")
            self.assertLessEqual(val, 1.0, f"AUC > 1 at {ctx}: {val}")

        def check_ci(ci: list[float | None], ctx: str) -> None:
            self.assertEqual(len(ci), 2, f"Bad CI length at {ctx}")
            if ci[0] is not None and ci[1] is not None:
                check_auc(ci[0], f"{ctx}.lo")
                check_auc(ci[1], f"{ctx}.hi")
                self.assertLessEqual(ci[0], ci[1], f"Inverted CI at {ctx}: {ci}")

        uni = self.results["univariate_analysis"]
        self.assertEqual(len(uni["features_by_acc_auc"]), len(PAA.FEATURE_SPECS))
        for row in uni["features_by_acc_auc"]:
            f = row["feature"]
            check_auc(row["acc_vs_rest"]["roc_auc"], f"uni.acc.{f}")
            check_auc(row["acc_vs_rest"]["roc_auc_directional"], f"uni.acc_dir.{f}")
            check_ci(row["acc_vs_rest"]["ci95"], f"uni.acc_ci.{f}")
            check_auc(row["acc_vs_linear"]["roc_auc"], f"uni.acc_lin.{f}")
            check_auc(row["degrading_vs_nondegrading"]["roc_auc"], f"uni.deg.{f}")
            check_auc(row["within_openai_acc_vs_rest"]["roc_auc"], f"uni.oai.{f}")

        mv_acc = self.results["multivariate_accelerating_vs_rest"]
        check_auc(mv_acc["logistic_in_sample_roc_auc"], "mv_acc.log_in")
        check_auc(mv_acc["gbdt_in_sample_roc_auc"], "mv_acc.gbdt_in")
        for key in ("logistic_lomo", "gbdt_lomo", "score_only_lomo", "institutional_plus_score_lomo"):
            check_auc(mv_acc[key]["pooled_oof_roc_auc"], f"mv_acc.{key}")
            check_ci(mv_acc[key]["pooled_oof_ci95"], f"mv_acc.{key}.ci")
            for fold in mv_acc[key]["per_model_folds"]:
                check_auc(fold["roc_auc"], f"mv_acc.{key}.{fold['model']}")
        check_auc(mv_acc["logistic_5fold_cv"]["oof_roc_auc"], "mv_acc.kf5_log")
        check_auc(mv_acc["gbdt_5fold_cv"]["oof_roc_auc"], "mv_acc.kf5_gbdt")

        oai = mv_acc["within_openai_stratified_control"]
        self.assertEqual(oai["n_continuations"], 36)
        self.assertEqual(oai["n_accelerating"], 12)
        for key in ("logistic_cross_model_lomo", "gbdt_cross_model_lomo", "score_only_cross_model_lomo"):
            check_auc(oai[key]["pooled_oof_roc_auc"], f"oai.{key}")
            for fold in oai[key]["per_model_folds"]:
                check_auc(fold["roc_auc"], f"oai.{key}.{fold['model']}")

        mv_deg = self.results["multivariate_degrading_vs_nondegrading"]
        check_auc(mv_deg["logistic_in_sample_roc_auc"], "mv_deg.log_in")
        check_auc(mv_deg["logistic_lomo"]["pooled_oof_roc_auc"], "mv_deg.log_lomo")
        check_auc(mv_deg["gbdt_lomo"]["pooled_oof_roc_auc"], "mv_deg.gbdt_lomo")
        check_auc(mv_deg["logistic_5fold_cv"]["oof_roc_auc"], "mv_deg.kf5_log")

        tw = self.results["three_way_regime_separation"]["ovr_logistic_lomo"]
        check_auc(tw["macro_ovr_lomo_roc_auc"], "3way.macro")
        for cls, val in tw["per_class_ovr_lomo_roc_auc"].items():
            check_auc(val, f"3way.{cls}")

        for task_k in ("accelerating_vs_rest", "degrading_vs_nondegrading"):
            for grp in self.results["mechanism_group_ablations"][task_k]:
                check_auc(grp["solo_group_lomo_auc"], f"grp.{task_k}.{grp['group']}.solo")
                check_auc(grp["without_group_lomo_auc"], f"grp.{task_k}.{grp['group']}.drop")

        # Sanity check: institutional LOMO ROC-AUC meaningfully outperforms random
        self.assertGreater(mv_acc["core5_lomo"]["pooled_oof_roc_auc"], 0.95)
        self.assertGreater(mv_acc["logistic_lomo"]["pooled_oof_roc_auc"], 0.90)
        self.assertGreater(mv_acc["super_compounding_20x_robustness"]["core5_lomo"]["pooled_oof_roc_auc"], 0.90)
        sol_c5 = next(f for f in mv_acc["core5_lomo"]["per_model_folds"] if f["model"] == "GPT-6.2 Sol")
        self.assertGreater(sol_c5["roc_auc"], 0.90)
        self.assertGreater(mv_deg["logistic_lomo"]["pooled_oof_roc_auc"], 0.65)

    def test_live_sqlite_extraction_parity_on_flagship_runs(self) -> None:
        corpus = json.loads(PAA.ALL_RUNS_CORPUS_PATH.read_text(encoding="utf-8"))
        corpus_by_name = {r["name"]: r for r in corpus["runs"]}
        archived_by_name = {r["name"]: r for r in self.results["per_run_features"]}

        # Re-extract directly from read-only run.sqlite on 5 key diagnostic civilizations
        # (fast subset: solo + N=3 + N=5 so unit test stays snappy while testing real SQLite)
        for run_name in ("astra-castle-n3-02", "sol-solo-01-b", "neon-solo-01-b", "terra-castle-02", "astra-castle-02"):
            live = PAA.extract_run_features(corpus_by_name[run_name], runs_dir=PAA.RUNS_DIR)
            self.assertEqual(live, archived_by_name[run_name], f"Mismatch between live SQLite and JSON for {run_name}")

        # Verify grounded domain facts on flagship civilizations
        n20_02 = archived_by_name["astra-castle-n20-02"]
        self.assertEqual(n20_02["raw_counts"]["total_wakes"], 853)
        self.assertEqual(n20_02["features"]["closed_build_loop_active_d91_100"], 1.0)
        self.assertEqual(n20_02["features"]["debt_per_seat"], 0.0)
        self.assertAlmostEqual(n20_02["act2_multiple"], 77.069, delta=0.05)

        n3_02 = archived_by_name["astra-castle-n3-02"]
        self.assertEqual(n3_02["raw_counts"]["total_wakes"], 107)
        self.assertEqual(n3_02["features"]["max_city_zero_wake_streak"], 4.0)
        self.assertEqual(n3_02["features"]["city_zero_wake_days"], 33.0)
        self.assertAlmostEqual(n3_02["act2_multiple"], 189.333, delta=0.05)

        sol_solo = archived_by_name["sol-solo-01-b"]
        self.assertEqual(sol_solo["raw_counts"]["total_wakes"], 15)
        self.assertEqual(sol_solo["features"]["closed_build_loop_active_d91_100"], 1.0)
        self.assertEqual(sol_solo["features"]["extractor_coverage_in_policies"], 1.0)

        neon_solo = archived_by_name["neon-solo-01-b"]
        self.assertEqual(neon_solo["raw_counts"]["total_wakes"], 15)
        self.assertEqual(neon_solo["regime_raw"], "reversal")
        self.assertEqual(neon_solo["features"]["extractor_coverage_in_policies"], 0.0)

        terra_02 = archived_by_name["terra-castle-02"]
        self.assertEqual(terra_02["regime_raw"], "stalled")
        self.assertGreater(terra_02["features"]["act1_cutoff_guard_frac"], 0.0)

        # All 12 accelerating runs have active closed build loop and zero debt
        acc_runs = [r for r in self.results["per_run_features"] if r["regime_raw"] == "accelerating"]
        self.assertEqual(len(acc_runs), 12)
        self.assertTrue(all(r["features"]["closed_build_loop_active_d91_100"] == 1.0 for r in acc_runs))
        self.assertTrue(all(r["features"]["has_zero_debt"] == 1.0 for r in acc_runs))

    def test_deterministic_reproducibility(self) -> None:
        r1 = PAA.run_full_audit(from_features_path=self.json_path, n_perm_repeats=25)
        r2 = PAA.run_full_audit(from_features_path=self.json_path, n_perm_repeats=25)
        r1_clean = {k: v for k, v in r1.items() if k != "runtime_seconds"}
        r2_clean = {k: v for k, v in r2.items() if k != "runtime_seconds"}
        self.assertEqual(
            json.dumps(r1_clean, sort_keys=True),
            json.dumps(r2_clean, sort_keys=True),
        )
        self.assertEqual(PAA.render_markdown_report(r1), PAA.render_markdown_report(r2))

        # Rendering from stored results matches on-disk CAUSAL_ABLATION_STUDY.md byte-for-byte
        self.assertEqual(PAA.render_markdown_report(self.results), self.md_text)

    def test_hygiene_no_em_en_dashes_or_private_paths(self) -> None:
        files_to_audit = [
            HERE / "policy_ablation_audit.py",
            HERE / "test_causal_ablations.py",
            self.json_path,
            self.md_path,
        ]
        # Build forbidden regexes via concatenation so the test file itself stays hygiene-clean
        local_user_re = re.compile(r"[A-Za-z]:\\" + "Users" + r"\\|" + "fi" + "le:///")
        brand_typo_re = re.compile("Open" + "ERiDU" + "|" + "Open" + "Eridu")
        retired_coral_re = re.compile("#e884" + "6b", re.IGNORECASE)
        for fp in files_to_audit:
            txt = fp.read_text(encoding="utf-8")
            self.assertNotIn("\u2014", txt, f"Found em dash in {fp.name}")
            self.assertNotIn("\u2013", txt, f"Found en dash in {fp.name}")
            self.assertIsNone(local_user_re.search(txt), f"Found local user path in {fp.name}")
            self.assertIsNone(brand_typo_re.search(txt), f"Found brand casing typo in {fp.name}")
            self.assertIsNone(retired_coral_re.search(txt), f"Found retired coral hex in {fp.name}")

        # Report structure sanity
        for heading in (
            "## Executive Summary",
            "## 1. Corpus Alignment and Experimental Protocol",
            "## 2. Univariate ROC-AUC and Exact Decision-Stump Thresholds",
            "## 3. Multivariate Models and Leave-One-Model-Out (LOMO) Generalization",
            "## 4. Exact Three-Way Regime Separation",
            "## 5. Permutation Feature Importance and Leave-One-Mechanism-Group-Out Ablations",
            "## 6. Counterfactual Natural Experiments: Matched-Seed Sibling Contrasts",
            "## 7. Out-of-Sample Forecasts for the 20 Uncontinued Worlds",
            "## 8. Plain-English Synthesis",
        ):
            self.assertIn(heading, self.md_text)


if __name__ == "__main__":
    unittest.main()
