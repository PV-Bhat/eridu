"""Unit and real-archive consistency tests for the S7 Macroeconomic Study.

Verifies:
  1. Mathematical invariants and exact [0, 1] bounds for Gini and normalized Gini.
  2. Mathematical invariants and exact [0, 1] bounds for HHI, normalized HHI,
     and Krugman specialization index across the 10 tradable goods.
  3. Pure-Python statistical helpers (Spearman rho, Student-t p-value, MWU).
  4. Exact real-archive consistency of `macro_stats.json` against read-only
     `Eridu-e11/docs/eridu-v11-corpus.json`, live `runs/*/run.sqlite` re-audits,
     and exact zero-diff ledger conservation across all multi-agent runs.
  5. Publication hygiene (zero em/en dashes, zero prohibited spellings).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
import random
import sqlite3
import sys

import pytest

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import macro_economy_audit as M  # noqa: E402
from eridu import engine as E  # noqa: E402

CORPUS_PATH = REPO_ROOT / "docs" / "eridu-v11-corpus.json"
RUNS_DIR = REPO_ROOT / "runs"
STATS_PATH = SCRIPT_DIR / "macro_stats.json"
REPORT_PATH = SCRIPT_DIR / "MACRO_ECONOMY_REPORT.md"


# ---------------------------------------------------------------------------
# 1. Gini Mathematical Invariants & Bounds [0, 1]
# ---------------------------------------------------------------------------

def _brute_force_gini(xs: list[float]) -> float:
    clamped = [max(0.0, float(v)) for v in xs]
    n = len(clamped)
    tot = sum(clamped)
    if n <= 1 or tot <= 0.0:
        return 0.0
    pair_sum = sum(abs(a - b) for a in clamped for b in clamped)
    return pair_sum / (2.0 * n * tot)


def test_gini_bounds_and_exact_identities() -> None:
    # Uniform distributions give exact 0.0
    for n in (2, 3, 5, 10, 20):
        assert M.gini_coefficient([100.0] * n) == 0.0
        assert M.normalized_gini([100.0] * n) == 0.0
        assert M.gini_coefficient([0.0] * n) == 0.0
        assert M.normalized_gini([0.0] * n) == 0.0

    # Single-agent monopoly gives (N - 1)/N raw and 1.0 normalized
    for n in (2, 3, 5, 10, 20):
        vec = [0.0] * (n - 1) + [500.0]
        assert M.gini_coefficient(vec) == pytest.approx((n - 1.0) / n, abs=1e-12)
        assert M.normalized_gini(vec) == pytest.approx(1.0, abs=1e-12)

    # Empty / single element
    assert M.gini_coefficient([]) == 0.0
    assert M.gini_coefficient([42.0]) == 0.0
    assert M.normalized_gini([42.0]) == 0.0

    # Negative values stay strictly in [0, 1]
    for neg_vec in ([-100, -50, -10], [-100, 0, 50], [-200, 10, 20, 500]):
        g = M.gini_coefficient(neg_vec)
        gn = M.normalized_gini(neg_vec)
        assert 0.0 <= g <= 1.0
        assert 0.0 <= gn <= 1.0
        assert g == pytest.approx(_brute_force_gini(neg_vec), abs=1e-12)

    # Scale invariance and Pigou-Dalton transfer monotonicity
    base = [10.0, 20.0, 30.0, 40.0, 100.0]
    assert M.gini_coefficient(base) == pytest.approx(M.gini_coefficient([7.5 * x for x in base]), abs=1e-12)
    more_unequal = [5.0, 20.0, 30.0, 40.0, 105.0]
    assert M.gini_coefficient(more_unequal) > M.gini_coefficient(base)

    # Randomized brute-force equivalence across 200 distributions
    rng = random.Random(20261219)
    for _ in range(200):
        k = rng.choice([2, 3, 5, 10, 20])
        xs = [rng.uniform(-20.0, 500.0) for _ in range(k)]
        g = M.gini_coefficient(xs)
        gn = M.normalized_gini(xs)
        assert 0.0 <= g <= 1.0
        assert 0.0 <= gn <= 1.0
        assert g == pytest.approx(_brute_force_gini(xs), abs=1e-12)


# ---------------------------------------------------------------------------
# 2. HHI & Specialization Bounds [0, 1]
# ---------------------------------------------------------------------------

def test_hhi_and_specialization_bounds() -> None:
    # Zero vector -> 0.0
    assert M.herfindahl_index([0.0] * 10) == 0.0
    assert M.normalized_hhi([0.0] * 10) == 0.0

    # Uniform across K goods -> raw 1/K, normalized 0.0
    for k in (2, 3, 5, 10, 20):
        vec = [17.0] * k
        assert M.herfindahl_index(vec) == pytest.approx(1.0 / k, abs=1e-12)
        assert M.normalized_hhi(vec) == pytest.approx(0.0, abs=1e-12)

    # Pure monopoly -> raw 1.0, normalized 1.0
    for k in (2, 3, 5, 10, 20):
        vec = [0.0] * (k - 1) + [999.0]
        assert M.herfindahl_index(vec) == pytest.approx(1.0, abs=1e-12)
        assert M.normalized_hhi(vec) == pytest.approx(1.0, abs=1e-12)

    # Identical generalist agents -> Krugman = 0, sector_hhi_norm = 0
    gen_mat = [[10.0] * 10 for _ in range(5)]
    suite_gen = M.compute_specialization_suite(gen_mat, M.TEN_GOODS)
    assert suite_gen["agent_hhi_mean"] == pytest.approx(0.1, abs=1e-6)
    assert suite_gen["sector_hhi_weighted"] == pytest.approx(0.2, abs=1e-6)
    assert suite_gen["sector_hhi_norm"] == pytest.approx(0.0, abs=1e-6)
    assert suite_gen["city_good_hhi"] == pytest.approx(0.1, abs=1e-6)
    assert suite_gen["krugman_spec"] == pytest.approx(0.0, abs=1e-6)

    # Disjoint specialists (5 agents, each monopolizing 2 distinct goods)
    spec_mat = [[0.0] * 10 for _ in range(5)]
    for i in range(5):
        spec_mat[i][2 * i] = 100.0
        spec_mat[i][2 * i + 1] = 100.0
    suite_spec = M.compute_specialization_suite(spec_mat, M.TEN_GOODS)
    assert suite_spec["agent_hhi_mean"] == pytest.approx(0.5, abs=1e-6)
    assert suite_spec["sector_hhi_weighted"] == pytest.approx(1.0, abs=1e-6)
    assert suite_spec["sector_hhi_norm"] == pytest.approx(1.0, abs=1e-6)
    assert suite_spec["city_good_hhi"] == pytest.approx(0.1, abs=1e-6)
    assert suite_spec["krugman_spec"] == pytest.approx(0.8, abs=1e-6)

    # Randomized matrices stay strictly inside [0, 1]
    rng = random.Random(20261220)
    for _ in range(100):
        n = rng.choice([2, 3, 5, 10, 20])
        mat = [[max(0.0, rng.gauss(50.0, 80.0)) for _ in range(10)] for _ in range(n)]
        suite = M.compute_specialization_suite(mat, M.TEN_GOODS)
        for key in (
            "agent_hhi_mean",
            "agent_hhi_weighted",
            "agent_hhi_physical_mean",
            "sector_hhi_weighted",
            "sector_hhi_mean",
            "sector_hhi_norm",
            "sector_hhi_norm_mean",
            "sector_hhi_physical_norm",
            "city_good_hhi",
            "city_good_hhi_norm",
            "krugman_spec",
            "krugman_spec_physical",
        ):
            assert 0.0 <= suite[key] <= 1.0, f"{key}={suite[key]} out of [0, 1]"
        for g in M.TEN_GOODS:
            val = suite["per_good_hhi"][g]
            val_n = suite["per_good_hhi_norm"][g]
            if val is not None:
                assert 0.0 <= val <= 1.0
                assert 0.0 <= val_n <= 1.0


# ---------------------------------------------------------------------------
# 3. Statistical Helpers
# ---------------------------------------------------------------------------

def test_spearman_and_mann_whitney() -> None:
    inc = M.spearman_correlation([1, 2, 3, 4, 5, 6], [10, 20, 30, 40, 50, 60], permutations=200)
    assert inc["rho"] == pytest.approx(1.0, abs=1e-4)
    assert inc["p_value"] == pytest.approx(0.0, abs=1e-6)

    dec = M.spearman_correlation([1, 2, 3, 4, 5, 6], [60, 50, 40, 30, 20, 10], permutations=200)
    assert dec["rho"] == pytest.approx(-1.0, abs=1e-4)
    assert dec["p_value"] == pytest.approx(0.0, abs=1e-6)

    mwu = M.mann_whitney_u([100, 200, 300, 400, 500], [1, 2, 3, 4, 5])
    assert mwu["cliffs_delta"] == pytest.approx(1.0, abs=1e-4)
    assert mwu["p_value"] < 0.02


# ---------------------------------------------------------------------------
# 4. Real-Archive Consistency & Exact Conservation Tests
# ---------------------------------------------------------------------------

def test_macro_stats_archive_consistency() -> None:
    assert STATS_PATH.is_file(), f"Missing {STATS_PATH}; run macro_economy_audit.py first."
    stats = json.loads(STATS_PATH.read_text(encoding="utf-8"))
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))

    assert stats["goods"] == list(M.TEN_GOODS)
    integ = stats["archive_integrity"]

    # Exact zero-error conservation across every single audited multi-agent run
    assert integ["max_wealth_reconstruction_error"] == 0
    assert integ["max_trade_balance_error"] == 0
    assert integ["v11_corpus_d100_score_mismatches"] == []
    assert integ["v11_corpus_afterlife_mismatches"] == []

    # Exact alignment with docs/eridu-v11-corpus.json
    corpus_multi = [r for r in corpus["runs"] if int(r["n"]) >= 2]
    assert integ["v11_corpus_multi_agent_runs"] == len(corpus_multi)
    assert integ["v11_corpus_multi_agent_matched"] == len(corpus_multi)

    runs = stats["runs"]
    assert len(runs) == integ["multi_agent_complete_runs"]
    assert len(runs) >= len(corpus_multi)
    ns_present = {r["n"] for r in runs}
    assert ns_present == {2, 3, 5, 10, 20}

    # Check every single run's Gini, HHI, and trade share bounds
    for r in runs:
        assert r["committed_days"] >= 100
        assert r["n"] in (2, 3, 5, 10, 20)
        assert r["max_wealth_recon_err"] == 0
        assert r["trade_balance_err"] == 0

        ineq = r["inequality"]
        for k in (
            "wealth_gini_d100",
            "wealth_gini_norm_d100",
            "wealth_gini_mean",
            "wealth_gini_norm_mean",
            "wealth_gini_peak",
            "wealth_gini_norm_peak",
            "wealth_gini_d25",
            "wealth_gini_d50",
            "wealth_gini_d75",
            "top1_wealth_share_d100",
            "buildings_gini_d100",
            "buildings_gini_norm_d100",
            "prod_gini_cum",
            "prod_gini_norm_cum",
            "prod_gini_daily_mean",
            "prod_gini_daily_norm_mean",
            "prod_gini_d25",
            "prod_gini_d50",
            "prod_gini_d75",
            "prod_gini_d100",
            "prod_gini_physical_cum",
            "prod_gini_physical_norm_cum",
            "net_va_gini_cum",
            "net_va_gini_norm_cum",
        ):
            assert 0.0 <= ineq[k] <= 1.0, f"{r['name']} {k}={ineq[k]} out of [0, 1]"
        for v in ineq["wealth_gini_deciles"] + ineq["prod_gini_deciles"]:
            assert 0.0 <= v <= 1.0

        spec = r["specialization"]
        for k in (
            "agent_hhi_mean",
            "agent_hhi_weighted",
            "agent_hhi_physical_mean",
            "sector_hhi_weighted",
            "sector_hhi_mean",
            "sector_hhi_norm",
            "sector_hhi_norm_mean",
            "sector_hhi_physical_norm",
            "city_good_hhi",
            "city_good_hhi_norm",
            "krugman_spec",
            "krugman_spec_physical",
            "late_agent_hhi_mean",
            "late_sector_hhi_weighted",
            "late_sector_hhi_norm",
            "late_city_good_hhi",
            "late_krugman_spec",
        ):
            assert 0.0 <= spec[k] <= 1.0, f"{r['name']} {k}={spec[k]} out of [0, 1]"
        assert abs(sum(spec["good_value_shares"].values()) - 1.0) < 1e-4

        tr = r["trade"]
        assert tr["trade_velocity_gdp"] >= 0.0
        assert tr["trade_velocity_wealth_daily_mean"] >= 0.0
        assert tr["trade_value_total"] == tr["market_value"] + tr["direct_value"]
        assert tr["trade_tx_count"] == tr["market_tx_count"] + tr["direct_tx_count"]
        assert tr["trade_value_total"] == tr["policy_trade_value"] + tr["manual_trade_value"]
        assert sum(tr["trade_value_by_good"].values()) == tr["trade_value_total"]
        if tr["has_trade"]:
            assert 0.0 <= tr["market_share_value"] <= 1.0
            assert 0.0 <= tr["direct_share_value"] <= 1.0
            assert tr["market_share_value"] + tr["direct_share_value"] == pytest.approx(1.0, abs=1e-5)
            assert tr["policy_trade_share_value"] + tr["manual_trade_share_value"] == pytest.approx(1.0, abs=1e-5)


def test_live_sqlite_reaudit_exact_match() -> None:
    """Re-audit 3 real SQLite runs across N=2, 5, 20 and assert exact match to macro_stats.json & eridu.engine."""
    stats = json.loads(STATS_PATH.read_text(encoding="utf-8"))
    by_name = {r["name"]: r for r in stats["runs"]}
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    corpus_by_name = {r["name"]: r for r in corpus["runs"]}

    spot_runs = ["neon-castle-n2-01", "astra-castle-01", "inkling-castle-n20-02"]
    for name in spot_runs:
        rdir = RUNS_DIR / name
        assert (rdir / "run.sqlite").is_file()
        fresh = M.audit_single_run(rdir, corpus_by_name.get(name))
        assert fresh is not None
        assert fresh == by_name[name], f"Re-audit mismatch on {name}"

        # Independently verify score and per-seat wealth using eridu.engine directly
        uri = (rdir / "run.sqlite").resolve().as_uri() + "?mode=ro"
        conn = sqlite3.connect(uri, uri=True)
        state = json.loads(conn.execute("SELECT state FROM head WHERE id = 1").fetchone()[0])
        conn.close()
        assert E.score(state) == fresh["score_d100"]
        assert E.wealth(state) == fresh["city_wealth_d100"]
        engine_seat_wealths = [E.seat_wealth(state, s) for s in state["seats"]]
        assert M.gini_coefficient(engine_seat_wealths) == pytest.approx(
            fresh["inequality"]["wealth_gini_d100"], abs=1e-6
        )


# ---------------------------------------------------------------------------
# 5. Publication Hygiene & Zero Em/En Dash Verification
# ---------------------------------------------------------------------------

def test_deliverables_hygiene() -> None:
    assert REPORT_PATH.is_file(), f"Missing {REPORT_PATH}"
    files_to_check = [
        SCRIPT_DIR / "macro_economy_audit.py",
        STATS_PATH,
        REPORT_PATH,
        SCRIPT_DIR / "test_macro_economy.py",
    ]
    for path in files_to_check:
        text = path.read_text(encoding="utf-8")
        assert "\u2014" not in text, f"Found em dash in {path.name}"
        assert "\u2013" not in text, f"Found en dash in {path.name}"
        if path.suffix in (".md", ".json"):
            assert "OpenERiDU" not in text, f"Found retired spelling in {path.name}"
            assert "OpenEridu" not in text, f"Found retired spelling in {path.name}"
            assert "file:///" not in text, f"Found local file URI in {path.name}"
            assert "C:/Users/" not in text and "C:\\Users\\" not in text, f"Found local user path in {path.name}"
