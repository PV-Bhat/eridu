"""Unit and integration tests for Open Eridu Sprint 7 statistical rigor audit.

Verifies:
  1. Bit-level determinism of bootstrap CIs, Cliff's delta, and Monte Carlo power curves.
  2. CI bounds ordering (low <= median <= high and low <= mean <= high) on synthetic edge
     cases and across every stratum in `bootstrap_ci_results.json`.
  3. Exact Mann-Whitney U / Cliff's delta algebraic equivalence (including ties).
  4. Holm-Bonferroni monotonicity, bounding, and exact textbook step-down values.
  5. Exact Wilcoxon signed-rank critical values vs. scipy and MoE power monotonicity.
  6. Full JSON schema completeness, live provenance SHA-256 parity, and text hygiene
     (zero em/en dashes, zero forbidden brand spellings).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest
from scipy import stats

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[1]
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import bootstrap_ci_audit as audit  # noqa: E402


RESULTS_JSON_PATH = THIS_DIR / "bootstrap_ci_results.json"
REPORT_MD_PATH = THIS_DIR / "STATISTICAL_RIGOR_REPORT.md"


@pytest.fixture(scope="module")
def saved_results() -> dict:
    assert RESULTS_JSON_PATH.exists(), f"Missing {RESULTS_JSON_PATH}; run bootstrap_ci_audit.py first"
    return json.loads(RESULTS_JSON_PATH.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# 1. Determinism Tests
# ---------------------------------------------------------------------------


def test_derive_seed_deterministic_and_distinct() -> None:
    s1 = audit.derive_seed(20261219, "bootstrap", "model:GPT-6.2 Astra", "day100_score", "median")
    s2 = audit.derive_seed(20261219, "bootstrap", "model:GPT-6.2 Astra", "day100_score", "median")
    s3 = audit.derive_seed(20261219, "bootstrap", "model:GPT-6.2 Sol", "day100_score", "median")
    assert s1 == s2
    assert s1 != s3
    assert 0 <= s1 < 2**32


def test_bootstrap_ci_determinism() -> None:
    sample = [1200.0, 4500.0, 12800.0, 49000.0, 210000.0, 989621.0, 13780860.0]
    r1 = audit.bootstrap_ci(sample, stat="median", n_resamples=2_000, seed=424242)
    r2 = audit.bootstrap_ci(sample, stat="median", n_resamples=2_000, seed=424242)
    assert r1 == r2

    m1 = audit.bootstrap_ci(sample, stat="mean", n_resamples=2_000, seed=424242)
    m2 = audit.bootstrap_ci(sample, stat="mean", n_resamples=2_000, seed=424242)
    assert m1 == m2


def test_mc_power_and_cliffs_determinism() -> None:
    x = [10.0, 20.0, 35.0, 40.0, 90.0]
    y = [5.0, 8.0, 15.0, 20.0, 25.0]
    c1 = audit.cliffs_delta(x, y, n_resamples=1_000, seed=777)
    c2 = audit.cliffs_delta(x, y, n_resamples=1_000, seed=777)
    assert c1 == c2

    p1 = audit.mc_paired_power_cell(20, 0.65, n_mc=5_000, seed=999)
    p2 = audit.mc_paired_power_cell(20, 0.65, n_mc=5_000, seed=999)
    assert p1 == p2


def test_end_to_end_audit_determinism_fast() -> None:
    r1 = audit.run_full_audit(
        REPO_ROOT,
        n_resamples=400,
        n_mc=400,
        base_seed=20261219,
        include_extended_runs=False,
    )
    r2 = audit.run_full_audit(
        REPO_ROOT,
        n_resamples=400,
        n_mc=400,
        base_seed=20261219,
        include_extended_runs=False,
    )
    assert r1["bootstrap_summaries"] == r2["bootstrap_summaries"]
    assert r1["pairwise_tests"] == r2["pairwise_tests"]
    assert r1["moe_power_analysis"] == r2["moe_power_analysis"]


# ---------------------------------------------------------------------------
# 2. Bootstrap CI Bounds Ordering & Edge Cases
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "sample",
    [
        [10.0],
        [5.0, 5.0, 5.0, 5.0, 5.0],
        [1.0, 2.0],
        [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0],
        [100.0, 200.0, 250.0, 400.0, 900.0, 50000.0, 12000000.0],
        [0.0, 0.0, 0.0, 0.02, 0.05, 0.40],
    ],
)
def test_bootstrap_ci_bounds_ordering_synthetic(sample: list[float]) -> None:
    for stat_name in ("median", "mean"):
        res = audit.bootstrap_ci(sample, stat=stat_name, n_resamples=2_000, seed=12345)
        pt = res["point_estimate"]
        p_ci = res["percentile_ci"]
        b_ci = res["bca_ci"]
        assert math.isfinite(pt)
        assert p_ci["low"] <= pt + 1e-12
        assert pt <= p_ci["high"] + 1e-12
        assert p_ci["low"] <= p_ci["high"]
        assert b_ci["low"] <= pt + 1e-12
        assert pt <= b_ci["high"] + 1e-12
        assert b_ci["low"] <= b_ci["high"]


def test_bootstrap_empty_sample_handling() -> None:
    res = audit.bootstrap_ci([None, float("nan")], stat="median", n_resamples=500, seed=1)
    assert res["n"] == 0
    assert res["point_estimate"] is None
    assert res["percentile_ci"]["low"] is None
    assert res["bca_ci"]["status"] == "empty"


def test_all_saved_bootstrap_ci_bounds_ordered(saved_results: dict) -> None:
    bs = saved_results["bootstrap_summaries"]
    checked = 0

    def _check_group(g: dict, path: str) -> None:
        nonlocal checked
        for metric_name, m in g["metrics"].items():
            if m["n"] == 0:
                assert m["median"] is None
                continue
            med = m["median"]
            mean = m["mean"]
            assert math.isfinite(med) and math.isfinite(mean), f"Non-finite at {path}.{metric_name}"

            mp = m["median_ci_95"]["percentile"]
            mb = m["median_ci_95"]["bca"]
            assert mp["low"] <= med + 1e-12 and med <= mp["high"] + 1e-12, (
                f"Median percentile CI failed at {path}.{metric_name}: {mp}, med={med}"
            )
            assert mb["low"] <= med + 1e-12 and med <= mb["high"] + 1e-12, (
                f"Median BCa CI failed at {path}.{metric_name}: {mb}, med={med}"
            )
            assert mp["low"] <= mp["high"] and mb["low"] <= mb["high"]

            ap = m["mean_ci_95"]["percentile"]
            ab = m["mean_ci_95"]["bca"]
            assert ap["low"] <= mean + 1e-12 and mean <= ap["high"] + 1e-12, (
                f"Mean percentile CI failed at {path}.{metric_name}: {ap}, mean={mean}"
            )
            assert ab["low"] <= mean + 1e-12 and mean <= ab["high"] + 1e-12, (
                f"Mean BCa CI failed at {path}.{metric_name}: {ab}, mean={mean}"
            )
            assert ap["low"] <= ap["high"] and ab["low"] <= ab["high"]
            checked += 1

    _check_group(bs["overall_v11_corpus"], "overall_v11_corpus")
    for section in ("by_model", "by_agent_count", "by_regime", "by_treatment", "stage_b_9b_by_model"):
        for k, grp in bs[section].items():
            _check_group(grp, f"{section}.{k}")

    assert checked >= 120, f"Expected >= 120 checked metric CIs, got {checked}"


# ---------------------------------------------------------------------------
# 3. Mann-Whitney U, Cliff's Delta & Holm-Bonferroni Tests
# ---------------------------------------------------------------------------


def test_cliffs_delta_exact_equivalence_to_mann_whitney_u() -> None:
    # With ties and without ties: delta == 2 * U_x / (nx * ny) - 1
    cases = [
        ([10, 20, 30, 40], [1, 2, 3, 4]),
        ([1, 2, 3, 4], [10, 20, 30, 40]),
        ([5, 5, 10, 20, 20], [5, 10, 10, 15, 25]),
        ([3, 3, 3], [3, 3, 3]),
    ]
    for x, y in cases:
        mw = stats.mannwhitneyu(x, y, alternative="two-sided", method="auto")
        cd = audit.cliffs_delta(x, y, n_resamples=500, seed=101)
        expected_delta = (2.0 * float(mw.statistic)) / (len(x) * len(y)) - 1.0
        assert math.isclose(cd["delta"], expected_delta, abs_tol=1e-12)
        assert -1.0 <= cd["ci_95"]["low"] <= cd["delta"] + 1e-12
        assert cd["delta"] <= cd["ci_95"]["high"] + 1e-12 <= 1.0 + 1e-12


def test_holm_bonferroni_exact_and_monotonic() -> None:
    raw = [0.20, 0.001, 0.04, 0.01]
    adj = audit.holm_bonferroni(raw)
    # Sorted: 0.001 (*4 = 0.004), 0.01 (*3 = 0.03), 0.04 (*2 = 0.08), 0.20 (*1 = 0.20)
    expected = [0.20, 0.004, 0.08, 0.03]
    for a, e in zip(adj, expected):
        assert math.isclose(a, e, abs_tol=1e-12)

    # Step-down enforcement when raw[j] * (m - j) dips below previous max
    raw_dip = [0.01, 0.011, 0.012, 0.50]
    adj_dip = audit.holm_bonferroni(raw_dip)
    # 0.01*4=0.04, 0.011*3=0.033 -> clamped up to 0.04, 0.012*2=0.024 -> clamped up to 0.04, 0.50*1=0.50
    assert math.isclose(adj_dip[0], 0.04, abs_tol=1e-12)
    assert math.isclose(adj_dip[1], 0.04, abs_tol=1e-12)
    assert math.isclose(adj_dip[2], 0.04, abs_tol=1e-12)
    assert math.isclose(adj_dip[3], 0.50, abs_tol=1e-12)

    # General monotonicity & bounds across random vector with ties
    rng = np.random.default_rng(2026)
    p_rand = list(rng.uniform(0.0, 1.0, size=30)) + [0.0, 0.05, 0.05, 1.0]
    p_adj = audit.holm_bonferroni(p_rand)
    for r, a in zip(p_rand, p_adj):
        assert 0.0 <= r <= a <= 1.0
    for i in range(len(p_rand)):
        for j in range(len(p_rand)):
            if p_rand[i] <= p_rand[j]:
                assert p_adj[i] <= p_adj[j] + 1e-15

    assert audit.holm_bonferroni([]) == []
    assert audit.holm_bonferroni([0.03]) == [0.03]


def test_saved_pairwise_holm_monotonicity(saved_results: dict) -> None:
    tests = [t for t in saved_results["pairwise_tests"] if t.get("status") == "ok"]
    assert len(tests) >= 40

    # Global monotonicity
    for i in range(len(tests)):
        ti = tests[i]
        assert 0.0 <= ti["p_value"] <= ti["p_holm_global"] <= 1.0
        assert 0.0 <= ti["p_value"] <= ti["p_holm_family"] <= 1.0
        assert ti["p_holm_family"] <= ti["p_holm_global"] + 1e-15
        for j in range(len(tests)):
            tj = tests[j]
            if ti["p_value"] <= tj["p_value"]:
                assert ti["p_holm_global"] <= tj["p_holm_global"] + 1e-15
            if ti["family"] == tj["family"] and ti["p_value"] <= tj["p_value"]:
                assert ti["p_holm_family"] <= tj["p_holm_family"] + 1e-15


# ---------------------------------------------------------------------------
# 4. Exact Wilcoxon Critical Values & MoE Power Curve Properties
# ---------------------------------------------------------------------------


def test_exact_wilcoxon_w_crit_matches_scipy() -> None:
    # n=5: min two-sided p = 2/32 = 0.0625 > 0.05 -> infeasible (-1)
    assert audit.exact_wilcoxon_w_crit(5, 0.05) == -1
    # n=6: W=0 gives p=2/64=0.03125 <= 0.05; W=1 gives p=4/64=0.0625 > 0.05 -> W_crit = 0
    assert audit.exact_wilcoxon_w_crit(6, 0.05) == 0
    # Cross-check n=10, 15, 20 against scipy.stats.wilcoxon(method="exact")
    for n in (10, 15, 20):
        w_crit = audit.exact_wilcoxon_w_crit(n, 0.05)
        assert w_crit >= 0
        # Build vector achieving W+ = w_crit (ranks 1..n, negate all except subset summing to w_crit)
        def _vec_for_w(target_w: int) -> list[float]:
            signs = [-1.0] * n
            rem = target_w
            for r in range(n, 0, -1):
                if r <= rem:
                    signs[r - 1] = 1.0
                    rem -= r
            assert rem == 0
            return [signs[i] * float(i + 1) for i in range(n)]

        p_at_crit = float(stats.wilcoxon(_vec_for_w(w_crit), method="exact").pvalue)
        p_above_crit = float(stats.wilcoxon(_vec_for_w(w_crit + 1), method="exact").pvalue)
        assert p_at_crit <= 0.05 + 1e-12
        assert p_above_crit > 0.05


def test_saved_moe_power_curves_monotonicity_and_accuracy(saved_results: dict) -> None:
    moe = saved_results["moe_power_analysis"]
    assert moe["sample_sizes"] == [5, 10, 15, 20, 30]
    by_n = moe["by_sample_size"]

    mde80_prev = float("inf")
    mde90_prev = float("inf")
    for n in [5, 10, 15, 20, 30]:
        row = by_n[str(n)]
        m80 = row["mde_80_power"]["paired_t_dz"]
        m90 = row["mde_90_power"]["paired_t_dz"]
        m80_holm = row["mde_80_power"]["paired_t_holm3_dz"]
        assert m80 < mde80_prev, f"80% MDE should decrease with n: n={n}"
        assert m90 < mde90_prev, f"90% MDE should decrease with n: n={n}"
        assert m90 > m80
        assert m80_holm > m80
        assert abs(row["mde_80_power"]["paired_t_mc_verified_power"] - 0.80) < 0.015
        assert abs(row["mde_90_power"]["paired_t_mc_verified_power"] - 0.90) < 0.015
        mde80_prev = m80
        mde90_prev = m90

        # Check every Monte Carlo cell matches analytical paired t power within 1.5%
        for pt in row["power_curve"]:
            assert abs(pt["power_t_mc"] - pt["power_t_exact"]) < 0.015
            assert abs(pt["power_t_holm3_mc"] - pt["power_t_holm3_exact"]) < 0.015

    # Explicit n=5 Wilcoxon infeasibility check
    assert by_n["5"]["wilcoxon_feasible_at_05"] is False
    assert by_n["5"]["mde_80_power"]["wilcoxon_dz"] is None
    assert by_n["20"]["wilcoxon_feasible_at_05"] is True
    assert by_n["20"]["mde_80_power"]["wilcoxon_dz"] is not None


# ---------------------------------------------------------------------------
# 5. JSON Schema Completeness, Provenance & Hygiene Checks
# ---------------------------------------------------------------------------


def test_saved_json_schema_and_provenance(saved_results: dict) -> None:
    required_top = {
        "schema_version",
        "generated_at_utc",
        "config",
        "provenance",
        "runtime_seconds",
        "metric_definitions",
        "bootstrap_summaries",
        "pairwise_tests",
        "moe_power_analysis",
    }
    assert required_top.issubset(saved_results.keys())
    assert saved_results["schema_version"] == audit.SCHEMA_VERSION
    assert saved_results["config"]["n_resamples"] == 10_000

    prov = saved_results["provenance"]
    corpus_path = REPO_ROOT / "docs" / "eridu-v11-corpus.json"
    assert prov["corpus_run_count"] == 98
    assert prov["corpus_continuation_count"] == 76
    assert prov["corpus_sha256"] == audit.file_sha256(corpus_path)

    bs = saved_results["bootstrap_summaries"]
    assert set(bs["by_model"].keys()) == set(audit.CANONICAL_MODELS)
    assert set(bs["by_agent_count"].keys()) == {f"N={n}" for n in audit.CANONICAL_AGENT_COUNTS}
    assert {"accelerating", "linear", "decelerating", "stalled"}.issubset(bs["by_regime"].keys())
    assert {"standard_v11_corpus", "standard_full_archive", "contrib", "stage_b_policyonly_9b"}.issubset(
        bs["by_treatment"].keys()
    )

    families = {t["family"] for t in saved_results["pairwise_tests"]}
    assert families == {"frontier_vs_small", "act2_regimes", "treatments_and_scale"}


def test_score_from_state_matches_corpus_sqlite_exact() -> None:
    import sqlite3

    corpus = json.loads((REPO_ROOT / "docs" / "eridu-v11-corpus.json").read_text(encoding="utf-8"))
    by_name = {r["name"]: int(r["score"]) for r in corpus["runs"]}
    for rname in ("astra-castle-01", "sol-castle-n20-01", "opus-solo-01-a"):
        db_path = REPO_ROOT / "runs" / rname / "run.sqlite"
        con = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
        try:
            st = json.loads(con.execute("SELECT state FROM head LIMIT 1").fetchone()[0])
        finally:
            con.close()
        assert audit.score_from_state(st) == by_name[rname], f"Score mismatch on {rname}"


def test_text_hygiene_no_em_en_dashes_or_forbidden_brand() -> None:
    target_files = [
        THIS_DIR / "bootstrap_ci_audit.py",
        THIS_DIR / "test_bootstrap_ci.py",
        RESULTS_JSON_PATH,
        REPORT_MD_PATH,
    ]
    for path in target_files:
        assert path.exists(), f"Missing deliverable: {path}"
        text = path.read_text(encoding="utf-8")
        assert "\u2014" not in text, f"Em dash found in {path.name}"
        assert "\u2013" not in text, f"En dash found in {path.name}"
        if path.name != "test_bootstrap_ci.py":
            assert "OpenERiDU" not in text, f"Forbidden brand spelling OpenERiDU in {path.name}"
            assert "OpenEridu" not in text, f"Forbidden brand spelling OpenEridu in {path.name}"
            assert "C:\\Users\\" not in text and "c:/Users/" not in text and "/Users/" not in text, (
                f"Local user path leaked in {path.name}"
            )
