"""Comprehensive unittest and pytest suite for ``eridu_corpus_sdk``.

Runs against the real archived Open Eridu corpus JSON manifests and read-only
``runs/*/run.sqlite`` journals, verifying exact canonical counts, chainable
filters, summary tables, wake matrices, direct SQLite inspection, CSV/LaTeX
exports, zero external dependencies, and deliverable hygiene.
"""

from __future__ import annotations

import ast
import csv
import io
import sys
import tempfile
import unittest
from pathlib import Path

SDK_DIR = Path(__file__).resolve().parent
if str(SDK_DIR) not in sys.path:
    sys.path.insert(0, str(SDK_DIR))

from eridu_corpus_sdk import (  # noqa: E402
    EriduCorpus,
    EriduRun,
    classify_act2_series,
    resolve_canonical_v2_corpus_path,
    resolve_default_runs_dir,
    resolve_v11_corpus_path,
)

V2_CORPUS_PATH = resolve_canonical_v2_corpus_path()
V11_CORPUS_PATH = resolve_v11_corpus_path()
RUNS_DIR = resolve_default_runs_dir()


class TestEriduCorpusSDK(unittest.TestCase):
    """End-to-end verification of EriduCorpus and EriduRun against real archives."""

    @classmethod
    def setUpClass(cls) -> None:
        if not V2_CORPUS_PATH.is_file():
            raise AssertionError(f"Canonical 199-world corpus missing: {V2_CORPUS_PATH}")
        if not V11_CORPUS_PATH.is_file():
            raise AssertionError(f"Bundled v1.0 corpus missing: {V11_CORPUS_PATH}")
        cls.corpus = EriduCorpus.load(V2_CORPUS_PATH, runs_dir=RUNS_DIR)
        cls.corpus_v1 = EriduCorpus.load(V11_CORPUS_PATH, runs_dir=RUNS_DIR)

    # ------------------------------------------------------------------
    # 1. Canonical counts and flagship peaks (v2.0 199-world + v1.0 98-world)
    # ------------------------------------------------------------------

    def test_canonical_v2_corpus_counts_and_peaks(self) -> None:
        summary = self.corpus.corpus_summary()

        self.assertEqual(self.corpus.schema_version, "eridu-v11-corpus-2.0")
        self.assertEqual(len(self.corpus), 199)
        self.assertEqual(summary["total_worlds"], 199)
        self.assertEqual(summary["standard_runs"], 149)
        self.assertEqual(summary["contrib_runs"], 50)
        self.assertEqual(summary["act2_continuations"], 179)
        self.assertEqual(summary["act1_only_runs"], 20)
        self.assertEqual(summary["castle_named_runs"], 99)
        self.assertEqual(summary["solo_runs"], 66)
        self.assertEqual(summary["lab_count"], 4)
        self.assertEqual(summary["model_count"], 9)
        self.assertEqual(
            set(summary["labs"]),
            {"Anthropic", "Google DeepMind", "OpenAI", "Thinking Machines"},
        )
        self.assertEqual(
            summary["regime_counts"],
            {
                "accelerating": 12,
                "linear": 136,
                "decelerating": 26,
                "stalled": 4,
                "reversal": 1,
            },
        )
        self.assertEqual(sum(summary["regime_counts"].values()), 179)

        # Peak Act II compounding multiple: astra-castle-n3-02 (189.33x)
        n3_02 = self.corpus["astra-castle-n3-02"]
        self.assertIsNotNone(n3_02.afterlife)
        assert n3_02.afterlife is not None
        self.assertEqual(n3_02.score, 1_183_411)
        self.assertEqual(n3_02.act2_final_score, 224_058_891)
        self.assertAlmostEqual(n3_02.act2_multiple or 0.0, 189.3331, places=3)
        self.assertEqual(round(n3_02.act2_multiple or 0.0, 2), 189.33)
        self.assertEqual(summary["peak_act2_multiple"]["name"], "astra-castle-n3-02")
        self.assertEqual(round(summary["peak_act2_multiple"]["multiple"], 2), 189.33)

        # Peak Act II score: astra-castle-n20-02 (851.68M final; 113.97M Day 167 overtake)
        n20_02 = self.corpus["astra-castle-n20-02"]
        n20_01 = self.corpus["astra-castle-n20-01"]
        self.assertIsNotNone(n20_02.afterlife)
        self.assertIsNotNone(n20_01.afterlife)
        assert n20_02.afterlife is not None and n20_01.afterlife is not None
        self.assertEqual(n20_02.score, 11_050_909)
        self.assertEqual(n20_02.act2_final_score, 851_682_811)
        self.assertAlmostEqual(n20_02.act2_multiple or 0.0, 77.069, places=3)
        self.assertEqual(summary["peak_act2_score"]["name"], "astra-castle-n20-02")
        self.assertEqual(summary["peak_act2_score"]["last_score"], 851_682_811)

        day167_n20_02 = n20_02.afterlife.score_on(167)
        day167_n20_01 = n20_01.afterlife.score_on(167)
        self.assertEqual(day167_n20_02, 113_970_777)
        self.assertEqual(day167_n20_01, 113_687_042)
        self.assertEqual(round((day167_n20_02 or 0) / 1_000_000, 2), 113.97)
        self.assertGreater(day167_n20_02 or 0, day167_n20_01 or 0)

        # Sole Act II reversal in 199 worlds: neon-solo-01-b
        neon_rev = self.corpus["neon-solo-01-b"]
        self.assertEqual(neon_rev.regime, "reversal")
        assert neon_rev.afterlife is not None
        self.assertEqual(neon_rev.afterlife.last_day, 139)
        self.assertEqual(neon_rev.afterlife.last_score, 246_836)
        self.assertEqual(neon_rev.afterlife.peak_score(), (129, 256_769))
        self.assertTrue(neon_rev.afterlife.stall_verified)

    def test_bundled_v11_corpus_snapshot(self) -> None:
        summary = self.corpus_v1.corpus_summary()
        self.assertEqual(self.corpus_v1.schema_version, "eridu-v11-corpus-1.0")
        self.assertEqual(summary["total_worlds"], 98)
        self.assertEqual(summary["act2_continuations"], 76)
        self.assertEqual(summary["act1_only_runs"], 22)
        self.assertEqual(summary["lab_count"], 4)
        self.assertEqual(summary["model_count"], 9)
        self.assertEqual(
            summary["regime_counts"],
            {
                "accelerating": 7,
                "linear": 52,
                "decelerating": 15,
                "stalled": 2,
                "reversal": 0,
            },
        )
        self.assertEqual(summary["peak_act2_multiple"]["name"], "astra-castle-n3-02")
        self.assertEqual(round(summary["peak_act2_multiple"]["multiple"], 2), 189.33)
        self.assertEqual(summary["peak_act2_score"]["name"], "astra-castle-n20-01")
        self.assertEqual(summary["peak_act2_score"]["last_score"], 519_490_949)

    # ------------------------------------------------------------------
    # 2. Chainable query filters & sorting
    # ------------------------------------------------------------------

    def test_chainable_filters_and_sorting(self) -> None:
        # Standard vs contrib treatments
        self.assertEqual(len(self.corpus.by_treatment("standard")), 149)
        self.assertEqual(len(self.corpus.by_treatment("contrib")), 50)
        self.assertEqual(len(self.corpus.by_treatment("castle")), 99)
        self.assertEqual(len(self.corpus.by_treatment("standard_solo")), 50)
        self.assertEqual(len(self.corpus.with_act2(True)), 179)
        self.assertEqual(len(self.corpus.with_act2(False)), 20)
        self.assertEqual(len(self.corpus.by_regime("act1_only")), 20)
        self.assertEqual(len(self.corpus.by_regime("near-linear")), 136)

        # Multi-step chain vs single filter() equivalence
        chained = (
            self.corpus
            .by_model("Astra")
            .by_treatment("standard")
            .by_regime("accelerating")
            .with_min_act2_multiple(50.0)
        )
        single = self.corpus.filter(
            model="GPT-6.2 Astra",
            treatment="standard",
            regime="accelerating",
            min_act2_multiple=50.0,
        )
        self.assertEqual(chained.names(), single.names())
        self.assertGreaterEqual(len(chained), 3)
        self.assertIn("astra-castle-n3-02", chained)
        self.assertIn("astra-castle-n20-02", chained)
        self.assertIn("astra-castle-n10-02", chained)

        # Parent view must remain immutable after filtering
        self.assertEqual(len(self.corpus), 199)

        # n_agents multi-value filter and top()
        large = self.corpus.filter(n_agents=(10, 20))
        self.assertEqual(len(large), 52)
        top2_mult = self.corpus.top(2, by="act2_multiple")
        self.assertEqual(top2_mult[0].name, "astra-castle-n3-02")
        self.assertEqual(top2_mult[1].name, "sol-solo-01-b")
        top2_final = self.corpus.top(2, by="act2_final_score")
        self.assertEqual(top2_final[0].name, "astra-castle-n20-02")
        self.assertEqual(top2_final[1].name, "astra-castle-n20-01")

    # ------------------------------------------------------------------
    # 3. Verified summary builders: leaderboard, scaling, regime breakdown
    # ------------------------------------------------------------------

    def test_model_leaderboard(self) -> None:
        board = self.corpus.model_leaderboard()
        self.assertEqual(len(board), 9)
        self.assertEqual(sum(r.runs for r in board), 199)
        self.assertEqual(sum(r.standard_runs for r in board), 149)
        self.assertEqual(sum(r.contrib_runs for r in board), 50)
        self.assertEqual(sum(r.act2_runs for r in board), 179)
        self.assertEqual(sum(r.accelerating_runs for r in board), 12)

        by_model = {r.model: r for r in board}
        self.assertEqual(board[0].model, "GPT-6.2 Astra")
        astra = by_model["GPT-6.2 Astra"]
        self.assertEqual(astra.lab, "OpenAI")
        self.assertEqual(astra.runs, 22)
        self.assertEqual(astra.standard_runs, 20)
        self.assertEqual(astra.contrib_runs, 2)
        self.assertEqual(astra.act2_runs, 14)
        self.assertEqual(astra.median_score, 1_112_163.0)
        self.assertEqual(astra.best_score, 13_780_860)
        self.assertEqual(astra.peak_act2_run, "astra-castle-n3-02")
        self.assertEqual(astra.accelerating_runs, 7)

        sol = by_model["GPT-6.2 Sol"]
        self.assertEqual(sol.runs, 22)
        self.assertEqual(sol.accelerating_runs, 5)
        self.assertEqual(sol.peak_act2_run, "sol-solo-01-b")

    def test_scaling_table_synergy_and_bot_ref(self) -> None:
        rows = self.corpus.scaling_table(treatment="standard")
        by_cell = {(r.model, r.n_agents): r for r in rows}

        # N=1 solo cells have exact 1.0 raw synergy
        for model in (
            "GPT-6.2 Astra",
            "GPT-6.2 Sol",
            "Gemini 4 Neon",
            "Gemini 4 Hydrogen",
            "Claude Opus 5.5",
        ):
            solo = by_cell[(model, 1)]
            self.assertEqual(solo.raw_synergy, 1.0)
            self.assertEqual(solo.bot_adjusted_synergy, 1.0)

        # Verify N=20 matched-seed retention ratios match published figures
        self.assertAlmostEqual(by_cell[("GPT-6.2 Sol", 20)].raw_synergy or 0.0, 0.8392, places=3)
        self.assertAlmostEqual(by_cell[("Gemini 4 Hydrogen", 20)].raw_synergy or 0.0, 0.7868, places=3)
        self.assertAlmostEqual(by_cell[("Gemini 4 Neon", 20)].raw_synergy or 0.0, 0.3425, places=3)
        self.assertAlmostEqual(by_cell[("GPT-6.2 Astra", 20)].raw_synergy or 0.0, 0.2348, places=3)
        self.assertAlmostEqual(by_cell[("Claude Opus 5.5", 20)].raw_synergy or 0.0, 0.0723, places=3)

        # Bot-adjusted synergy divides by stewardCastleBotRef[20] = 1.0689
        sol_20 = by_cell[("GPT-6.2 Sol", 20)]
        assert sol_20.raw_synergy is not None and sol_20.bot_adjusted_synergy is not None
        self.assertAlmostEqual(sol_20.bot_adjusted_synergy, sol_20.raw_synergy / 1.0689, places=6)
        self.assertAlmostEqual(sol_20.coasean_hurdle or 0.0, 1.0 / sol_20.raw_synergy, places=6)

        # Models without N=1 standard solo baselines honestly report None synergy
        self.assertIsNone(by_cell[("GPT-6.1 Terra", 5)].raw_synergy)

    def test_regime_breakdown(self) -> None:
        rows = self.corpus.regime_breakdown(include_no_act2=True)
        by_reg = {r.regime: r for r in rows}
        self.assertEqual(by_reg["accelerating"].count, 12)
        self.assertEqual(by_reg["linear"].count, 136)
        self.assertEqual(by_reg["decelerating"].count, 26)
        self.assertEqual(by_reg["stalled"].count, 4)
        self.assertEqual(by_reg["reversal"].count, 1)
        self.assertEqual(by_reg["no_act2"].count, 20)
        self.assertEqual(sum(r.count for r in rows), 199)

        accel = by_reg["accelerating"]
        self.assertEqual(accel.peak_run, "astra-castle-n3-02")
        self.assertAlmostEqual(accel.median_act2_multiple or 0.0, 42.72, places=1)
        self.assertAlmostEqual(accel.max_act2_multiple or 0.0, 189.3331, places=3)
        self.assertEqual(accel.models, ("GPT-6.2 Astra", "GPT-6.2 Sol"))

    # ------------------------------------------------------------------
    # 4. Wake curve matrix and direct SQLite reader (real run.sqlite)
    # ------------------------------------------------------------------

    def test_wake_curve_matrix_real_sqlite(self) -> None:
        subset_names = (
            "astra-castle-n3-02",
            "astra-castle-n20-02",
            "neon-solo-01-b",
            "astra-castle-02",  # contains 4 aborted tries; tests deduplication
        )
        subset = self.corpus.filter(predicate=lambda r: r.name in subset_names)
        self.assertEqual(len(subset), 4)

        mat = subset.wake_curve_matrix(days=range(1, 101), strict=True)
        self.assertEqual(mat.shape, (4, 100))
        self.assertEqual(mat.missing_runs, ())
        self.assertEqual(sum(mat.row("astra-castle-n3-02")), 107)
        self.assertEqual(sum(mat.row("astra-castle-n20-02")), 853)
        self.assertEqual(sum(mat.row("neon-solo-01-b")), 15)
        self.assertEqual(sum(mat.row("astra-castle-02")), 294)

        # Day 45 zero-wake surge on astra-castle-n20-02; Days 92..95 zero-wake streak on n3-02
        self.assertEqual(mat.row("astra-castle-n20-02")[44], 0)
        self.assertEqual(mat.row("astra-castle-n3-02")[91:95], (0, 0, 0, 0))

        # Fraction matrix stays strictly in [0.0, 1.0]
        frac_mat = subset.wake_curve_matrix(days=range(1, 101), as_fraction=True, strict=True)
        for row in frac_mat.values:
            for val in row:
                self.assertGreaterEqual(val, 0.0)
                self.assertLessEqual(val, 1.0)
        self.assertEqual(frac_mat.mean_fraction_by_day()[1], 1.0)

        # CSV export of wake curve matrix
        csv_text = mat.to_csv()
        parsed = list(csv.DictReader(io.StringIO(csv_text)))
        self.assertEqual(len(parsed), 4)
        self.assertIn("day_1", parsed[0])
        self.assertIn("day_100", parsed[0])

    def test_eridu_run_direct_sqlite_reader(self) -> None:
        # 1. astra-castle-n3-02 (Episode 2 peak 189.33x)
        n3_sqlite = RUNS_DIR / "astra-castle-n3-02" / "run.sqlite"
        mtime_before = n3_sqlite.stat().st_mtime_ns
        with EriduRun.open(n3_sqlite) as run:
            self.assertEqual(run.run_name, "astra-castle-n3-02")
            self.assertEqual(run.n_agents, 3)
            self.assertEqual(run.committed_days, 100)
            self.assertEqual(run.seed, "2")
            self.assertTrue(run.switches.get("castle"))
            self.assertIsNone(run.stopped)

            wakes = run.wake_counts()
            self.assertEqual(len(wakes), 100)
            self.assertEqual(run.total_wakes(), 107)
            self.assertEqual(len(run.zero_wake_days()), 33)
            self.assertEqual(run.max_zero_wake_streak(), (4, 92, 95))

            scores = run.daily_scores()
            self.assertEqual(len(scores), 100)
            self.assertEqual(scores[100], 1_183_411)
            self.assertEqual(run.final_score, 1_183_411)

            policies = run.policies()
            signals = run.signals()
            self.assertEqual(len(policies), 78)
            self.assertEqual(len(signals), 5)

            msgs = run.messages()
            self.assertEqual(len(msgs), 73)
            self.assertEqual(msgs[0].message_id, "m1")
            self.assertEqual(msgs[0].sender, "Agent-3")
            self.assertEqual(msgs[0].recipients, ("Agent-1", "Agent-2"))
            self.assertTrue(msgs[0].broadcast)
            self.assertEqual(msgs[0].first_shown_day, 2)
            # Seat filter matches both senders and individual recipients
            a1_msgs = run.messages(seat="Agent-1")
            self.assertGreater(len(a1_msgs), 0)
            self.assertTrue(all(m.sender == "Agent-1" or "Agent-1" in m.recipients for m in a1_msgs))
            posts = run.board_posts()
            self.assertEqual(len(posts), 3)

            ref_summary = run.refusal_summary()
            self.assertEqual(ref_summary["action_refusals"], 31)
            self.assertEqual(ref_summary["policy_refusals"], 77)
            self.assertEqual(ref_summary["total_policy_firings"], 5204)

            late_execs = run.policy_executions(day_start=95, day_end=95)
            self.assertEqual(len(late_execs), 71)
            self.assertEqual(sum(1 for ev in late_execs if ev.outcome == "applied"), 70)
            self.assertEqual(sum(1 for ev in late_execs if ev.outcome == "partial"), 1)
            self.assertEqual(run.refusals(kind="policy", day_start=95, day_end=95), [])

            act2 = run.act2_trajectory()
            self.assertIsNotNone(act2)
            assert act2 is not None
            self.assertEqual(act2.regime, "accelerating")
            self.assertEqual(act2.last_day, 400)
            self.assertEqual(act2.last_score, 224_058_891)
            self.assertEqual(round(act2.multiple or 0.0, 2), 189.33)
            self.assertEqual(act2.doubling_days(), (109, 120, 133, 151, 177, 229, 326))

        # Strict read-only invariant
        self.assertEqual(n3_sqlite.stat().st_mtime_ns, mtime_before)

        # 2. neon-solo-01-b (Episode 3 sole reversal; open via directory path)
        with EriduRun.open(RUNS_DIR / "neon-solo-01-b") as run:
            self.assertEqual(run.n_agents, 1)
            self.assertEqual(run.total_wakes(), 15)
            self.assertEqual(len(run.zero_wake_days()), 85)
            self.assertEqual(run.max_zero_wake_streak(), (10, 43, 52))
            self.assertEqual(len(run.policies()), 5)
            self.assertEqual(len(run.signals()), 1)
            self.assertEqual(len(run.messages()), 0)
            ref = run.refusal_summary()
            self.assertEqual(ref["total_refusals"], 0)
            self.assertEqual(ref["total_policy_firings"], 502)

            act2 = run.act2_trajectory()
            assert act2 is not None
            self.assertEqual(act2.regime, "reversal")
            self.assertTrue(act2.stall_verified)
            self.assertEqual(act2.last_day, 139)
            self.assertEqual(act2.last_score, 246_836)
            self.assertEqual(act2.peak_score(), (129, 256_769))

        # 3. Bridge corpus.open_run() on astra-castle-n20-02
        with self.corpus.open_run("astra-castle-n20-02") as run:
            self.assertEqual(run.n_agents, 20)
            self.assertEqual(run.total_wakes(), 853)
            self.assertEqual(run.zero_wake_days(), (45,))
            self.assertEqual(len(run.policies()), 511)
            self.assertEqual(len(run.signals()), 190)
            act2 = run.act2_trajectory()
            assert act2 is not None
            self.assertEqual(act2.score_on(167), 113_970_777)
            self.assertEqual(act2.last_score, 851_682_811)

    def test_act2_classifier_parity_sample(self) -> None:
        # Verify classify_act2_series matches corpus metadata on all 5 regimes
        sample_names = (
            "astra-castle-n3-02",    # accelerating
            "astra-castle-01",       # linear
            "terra-castle-01",       # decelerating
            "neon-castle-n3-01",     # stalled
            "neon-solo-01-b",        # reversal
        )
        for name in sample_names:
            c_run = self.corpus[name]
            assert c_run.afterlife is not None
            recomputed = classify_act2_series(c_run.afterlife.series, target_day=c_run.afterlife.target_day)
            self.assertEqual(recomputed.regime, c_run.afterlife.regime, name)
            self.assertEqual(recomputed.accel_ratio, c_run.afterlife.accel_ratio, name)
            self.assertEqual(recomputed.stall_verified, c_run.afterlife.stall_verified, name)

    # ------------------------------------------------------------------
    # 5. CSV and LaTeX export cleanliness
    # ------------------------------------------------------------------

    def test_csv_and_latex_exports(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "runs.csv"
            csv_runs = self.corpus.to_csv(path=csv_path)
            self.assertEqual(csv_path.read_text(encoding="utf-8"), csv_runs)
            parsed_runs = list(csv.DictReader(io.StringIO(csv_runs)))
            self.assertEqual(len(parsed_runs), 199)
            self.assertNotIn("None", csv_runs)
            self.assertNotIn("nan", csv_runs.lower())

            csv_board = self.corpus.to_csv(self.corpus.model_leaderboard())
            parsed_board = list(csv.DictReader(io.StringIO(csv_board)))
            self.assertEqual(len(parsed_board), 9)

            csv_scaling = self.corpus.to_csv(self.corpus.scaling_table())
            parsed_scaling = list(csv.DictReader(io.StringIO(csv_scaling)))
            self.assertGreater(len(parsed_scaling), 20)

        # LaTeX tables across all 4 built-in views
        tex_lb = self.corpus.to_latex_table(
            view="leaderboard",
            caption="Open Eridu 9-Model Leaderboard (199 Worlds)",
            label="tab:eridu_leaderboard",
        )
        self.assertIn(r"\begin{table}[t]", tex_lb)
        self.assertIn(r"\end{table}", tex_lb)
        self.assertIn(r"\toprule", tex_lb)
        self.assertIn(r"\midrule", tex_lb)
        self.assertIn(r"\bottomrule", tex_lb)
        self.assertIn(r"\label{tab:eridu_leaderboard}", tex_lb)
        self.assertIn("GPT-6.2 Astra", tex_lb)
        self.assertIn("189.33x", tex_lb)

        tex_reg = self.corpus.to_latex_table(view="regimes")
        self.assertIn("accelerating", tex_reg)
        self.assertIn("astra-castle-n3-02", tex_reg)
        self.assertIn(r"\%", tex_reg)

        tex_scale = self.corpus.to_latex_table(view="scaling")
        self.assertIn(r"\begin{tabular}", tex_scale)
        self.assertIn("GPT-6.2 Sol", tex_scale)

        tex_runs = self.corpus.top(3, by="act2_multiple").to_latex_table(view="runs")
        self.assertIn("astra-castle-n3-02", tex_runs)
        # Escaping check: underscores in cell text are escaped properly
        tex_custom = self.corpus.to_latex_table(
            [{"col_name": "run_a_100%", "val": 42}],
            columns=["col_name", "val"],
        )
        self.assertIn(r"run\_a\_100\%", tex_custom)

    def test_default_loader_and_edge_cases(self) -> None:
        auto = EriduCorpus.load()
        self.assertEqual(len(auto), 199)
        self.assertEqual(auto.schema_version, "eridu-v11-corpus-2.0")

        v1_auto = EriduCorpus.load(prefer_v2=False)
        self.assertEqual(len(v1_auto), 98)
        self.assertEqual(v1_auto.schema_version, "eridu-v11-corpus-1.0")

        empty = self.corpus.filter(model="nonexistent-model-xyz")
        self.assertEqual(len(empty), 0)
        self.assertEqual(empty.to_csv(), "")
        self.assertIn(r"\begin{tabular}", empty.to_latex_table(view="runs"))

        with tempfile.TemporaryDirectory() as tmpdir:
            with self.assertRaises(FileNotFoundError):
                EriduCorpus.load(Path(tmpdir) / "missing.json")
            with self.assertRaises(FileNotFoundError):
                EriduRun.open(Path(tmpdir) / "missing.sqlite")
            mat_missing = self.corpus.top(2, by="score").wake_curve_matrix(
                days=(1, 2),
                runs_dir=tmpdir,
                strict=False,
            )
            self.assertEqual(mat_missing.shape, (0, 2))
            self.assertEqual(len(mat_missing.missing_runs), 2)
            with self.assertRaises(FileNotFoundError):
                self.corpus.top(1, by="score").wake_curve_matrix(
                    days=(1, 2),
                    runs_dir=tmpdir,
                    strict=True,
                )

    # ------------------------------------------------------------------
    # 6. Zero-external-dependency & deliverable hygiene audit
    # ------------------------------------------------------------------

    def test_sdk_zero_external_deps_and_hygiene(self) -> None:
        sdk_file = SDK_DIR / "eridu_corpus_sdk.py"
        tree = ast.parse(sdk_file.read_text(encoding="utf-8"))
        stdlib = set(sys.stdlib_module_names)
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    self.assertIn(top, stdlib, f"Non-stdlib import detected: {top}")
            elif isinstance(node, ast.ImportFrom) and node.module:
                top = node.module.split(".")[0]
                self.assertIn(top, stdlib, f"Non-stdlib import detected: {top}")

        forbidden_brand_1 = "Open" + "ERiDU"
        forbidden_brand_2 = "Open" + "Eridu"
        forbidden_win_path = "C:\\" + "Users\\"
        forbidden_mac_path = "/" + "Users/"

        for fname in ("eridu_corpus_sdk.py", "test_eridu_corpus_sdk.py", "README.md"):
            fpath = SDK_DIR / fname
            if not fpath.is_file():
                continue
            text = fpath.read_text(encoding="utf-8")
            self.assertNotIn("\u2014", text, f"Em dash found in {fname}")
            self.assertNotIn("\u2013", text, f"En dash found in {fname}")
            self.assertNotIn(forbidden_brand_1, text, f"Forbidden brand typo in {fname}")
            self.assertNotIn(forbidden_brand_2, text, f"Forbidden brand typo in {fname}")
            self.assertNotIn(forbidden_win_path, text, f"Hardcoded Windows user path in {fname}")
            self.assertNotIn(forbidden_mac_path, text, f"Hardcoded macOS user path in {fname}")


if __name__ == "__main__":
    unittest.main()
