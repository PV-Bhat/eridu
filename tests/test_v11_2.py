"""Comprehensive unit, mathematical invariant, immutability, and parity tests for ERiDU v11.2."""

from __future__ import annotations

import hashlib
import json
import math
import os
import shutil
import sqlite3
import subprocess
import threading
import time
from contextlib import closing
from fractions import Fraction
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")
pytest.importorskip("matplotlib")
pytest.importorskip("tiktoken")

from eridu import bots as B
from eridu import engine as E
from eridu import machine as M
from eridu import rules as R
from eridu import runner as RN

from tools.v11_2 import (
    ACT2_CACHE_PROTOCOL_VERSION,
    CANONICAL_RULES_SHA256,
    CANONICAL_SWITCHES,
    CHECKPOINTS_DIR,
    DOCS_V112_DIR,
    FIGURES_DIR,
    KNOWN_DELIVERY_STATES,
    MODEL_LABELS,
    REPO_ROOT,
    RUNS_DIR,
    TABLES_DIR,
)
from tools.v11_2.accounting import compute_accounting
from tools.v11_2.act2 import (
    _act2_sim_worker,
    _cache_entry_valid,
    _check_act2_pin,
    _checkpoint_path,
    _extend_py_sha256,
    _validate_series_structure,
    _verify_retained_checkpoint,
    classify_afterlife_viewer_parity,
    compute_act2_checkpoint_record_sha256,
    compute_act2_record_sha256,
    compute_act2_trajectory_sha256,
    compute_archived_act2_payload_sha256,
    compute_c4_act2,
    compute_canonical_state_sha256,
    load_checkpoint_if_valid,
    load_end_state_readonly,
    save_checkpoint_atomic,
    simulate_act2_in_memory,
)
from tools.v11_2.act2_manifest import (
    TRUSTED_ACT2_ARCHIVED_SERIES_SHA256,
    TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256,
    TRUSTED_ACT2_NATURAL_TRAJECTORY,
    TRUSTED_ACT2_RUN_BINDINGS,
    TRUSTED_ACT2_TRAJECTORY_BY_CAP,
)
from tools.v11_2.controls import (
    _bots_py_sha256,
    compute_control_record_sha256,
    run_control_sweep,
    run_steward_castle_once,
)
from tools.v11_2.controls_manifest import (
    TRUSTED_BOTS_PY_SHA256,
    TRUSTED_STEWARD_CASTLE_BY_KEY,
)
from tools.v11_2.figures import fig2_wealth_decomposition, fig6_act2_persistence_and_seam
from tools.v11_2.pillar_a import compute_pillar_a
from tools.v11_2.pillar_c import _prepare_c2_sample, compute_c1_resources
from tools.v11_2.report import render_report
from tools.v11_2 import cli as cli_mod
from tools.v11_2 import provenance as prov_mod
from tools.v11_2.provenance import (
    _extract_foreign_reads,
    _is_warm_telemetry_hit_authentic,
    capture_protected_manifest,
    check_archive_quiescence,
    check_runner_internal_retries_source,
    compute_telemetry_record_sha256,
    load_corpus_telemetry,
    normalize_attempt_usage,
)
from tools.v11_2.telemetry_manifest import FROZEN_CORPUS_RUN_NAMES, FROZEN_EXCLUDED_RUNS, TRUSTED_TELEMETRY_BY_RUN
from tools.v11_2.stats_util import (
    censored_takeoff_summary,
    coasean_hurdle_multiplier,
    guarded_surplus_capture,
    hamilton_apportion,
    js_round_3dp,
    js_round_int,
    matched_arithmetic_ratio,
    portfolio_geometric_ratio,
    safe_ratio,
    specialization_metrics,
    tight_jsd_ceiling,
    wealth_cagr,
    wealth_inequality_metrics,
    weighted_fe_ols,
)


# ---------------------------------------------------------------------------
# 1. Fail-Closed Preflight, Engine Immutability & Source Verification
# ---------------------------------------------------------------------------

def test_engine_immutability_and_runner_internal_retries():
    assert RN.fingerprint(CANONICAL_SWITCHES) == CANONICAL_RULES_SHA256
    irs = check_runner_internal_retries_source(REPO_ROOT)
    assert irs["runner_sets_internal_retries_false"] is True
    assert irs["verification_method"] == "python_ast"
    assert {"real_backends", "play"} <= set(irs["functions_verified_via_ast"])
    diff = subprocess.check_output(
        ["git", "-C", str(REPO_ROOT), "diff", "--name-only", "--", "eridu/"],
        text=True,
    ).strip()
    assert diff == "", f"eridu/ must remain completely clean! Modified: {diff}"


def test_quiescence_preflight_rejects_sidecars_and_wal_header(tmp_path: Path):
    # Clean rollback-journal SQLite passes
    sub = tmp_path / "clean-run"
    sub.mkdir()
    db = sub / "run.sqlite"
    with closing(sqlite3.connect(db)) as con, con:
        con.execute("CREATE TABLE t (x INT)")
    res = check_archive_quiescence(tmp_path)
    assert res["sqlite_files_checked"] == 1
    assert res["sidecars_found"] == 0

    # Any -wal, -shm, or -journal sidecar fails closed!
    for suffix in ("-wal", "-shm", "-journal"):
        sc = sub / f"run.sqlite{suffix}"
        sc.write_bytes(b"sidecar")
        with pytest.raises(RuntimeError, match="sidecars"):
            check_archive_quiescence(tmp_path)
        sc.unlink()

    # Non-rollback header bytes (offsets 18-19 == 2 for WAL) fail closed!
    raw = bytearray(db.read_bytes())
    raw[18] = 2
    raw[19] = 2
    db.write_bytes(bytes(raw))
    with pytest.raises(RuntimeError, match="header"):
        check_archive_quiescence(tmp_path)


# ---------------------------------------------------------------------------
# 2. Exact Three-Level Zero-Residual Accounting Invariants
# ---------------------------------------------------------------------------

def test_accounting_zero_residual_on_steward_castle_and_unknown_cause_fails_closed():
    res = run_steward_castle_once(n_seats=3, seed="1", days=40)
    inv = res["accounting"]["invariants"]
    assert inv["city_residual"] == 0
    assert inv["max_seat_residual"] == 0
    assert inv["max_project_escrow_residual"] == 0
    assert inv["inter_agent_transfers_net"] == 0
    assert inv["castle_valuation_delta"] == 0
    assert inv["trader_reconciliation_diff"] == 0

    # Unknown resource_flow cause must fail loudly
    seats = ["Agent-1", "Agent-2"]
    cfg = {"seats": seats, "seed": "1", "days": 5, "switches": dict(CANONICAL_SWITCHES)}
    st = E.new_state(seats, seed="1", days=5, switches=dict(CANONICAL_SWITCHES))
    bad_events = [{
        "day": 1, "phase": "actions", "type": "resource_flow", "seat": "Agent-1",
        "data": {"item": "coin", "qty": 10, "cause": "mystery_exploit"},
    }]
    with pytest.raises(ValueError, match="Unknown resource_flow cause"):
        compute_accounting(cfg, st, bad_events)


def test_accounting_signed_escrow_conservation_for_open_refunded_and_completed():
    """Verify F_in + F_out - F_settled + E_end == 0 on open (mid-run), refunded, and completed projects."""
    seats = ["Agent-1", "Agent-2"]
    sw = dict(CANONICAL_SWITCHES)
    state = E.new_state(seats, seed="1", days=20, switches=sw)
    all_events = []
    # Run 8 days where Agent-1 delivers to castle (leaving open escrow mid-run!) and demolishes a building
    for d in range(1, 9):
        opened = E.open_day(state)
        replies = {s: {} for s in opened["today"]["awake"]}
        if d == 1:
            replies["Agent-1"] = {"actions": [["deliver", "castle", "timber", 4], ["demolish", "b1"]]}
        state, evs = E.resolve_day(opened, replies)
        all_events.extend(evs)
        all_events.append({"day": state["day"], "phase": "close", "type": "day_committed",
                           "seat": None, "data": {"score": E.score(state), "wealth": E.wealth(state)}})
    cfg = {"seats": seats, "seed": "1", "days": 20, "switches": sw}
    acct = compute_accounting(cfg, state, all_events)
    assert acct["invariants"]["end_escrow_total"] > 0  # mid-run open castle escrow!
    assert acct["invariants"]["city_residual"] == 0
    assert acct["invariants"]["max_seat_residual"] == 0
    assert acct["invariants"]["max_project_escrow_residual"] == 0
    assert acct["sub_components"]["demolition_refunds"] > 0
    assert acct["sub_components"]["building_valuation_delta"] < 0  # demolition depreciation captured!


# ---------------------------------------------------------------------------
# 3. Provider Receipt Normalization & Telemetry Guard Unit Tests
# ---------------------------------------------------------------------------

def test_provider_receipt_normalizers_and_anomalies():
    # Claude: 3-way input sum preserved separately
    cl = normalize_attempt_usage("claude", {
        "input_tokens": 10, "cache_creation_input_tokens": 1000,
        "cache_read_input_tokens": 2000, "output_tokens": 500,
    })
    assert cl["total_input_tokens"] == 3010
    assert cl["uncached_input_tokens"] == 1010
    assert cl["cached_input_tokens"] == 2000
    assert cl["total_tokens"] == 3510
    assert cl["reasoning_tokens"] is None

    # Codex: total_only fallback & cached > input anomaly flag (never hidden by max(0, ...))
    cx_tot = normalize_attempt_usage("codex", {"total_tokens": 1234})
    assert cx_tot["detail_status"] == "total_only"
    assert cx_tot["total_tokens"] == 1234
    cx_anom = normalize_attempt_usage("codex", {"input_tokens": 100, "cache_read_input_tokens": 150, "output_tokens": 50})
    assert cx_anom["cache_split_anomaly"] is True
    assert cx_anom["uncached_input_tokens"] is None

    # Agy: verbatim fields + [inclusive, additive] bracket; NO single pooled total_tokens!
    ag = normalize_attempt_usage("agy", {
        "input_tokens": 1000, "cache_read_input_tokens": 200, "output_tokens": 500, "thinking_tokens": 400,
    })
    assert ag["total_tokens"] is None
    assert ag["agy_total_inclusive"] == 1500
    assert ag["agy_total_additive"] == 1900
    assert ag["thinking_tokens"] == 400

    # OpenAI HTTP: optional cached/reasoning preserved as None when absent (not coerced to 0!)
    oa = normalize_attempt_usage("openai", {"input_tokens": 800, "output_tokens": 200})
    assert oa["cached_input_tokens"] is None
    assert oa["reasoning_tokens"] is None
    assert oa["total_tokens"] == 1000


def test_foreign_read_decoding_and_exact_delivery_states():
    valid = frozenset({"Agent-1", "Agent-2", "Agent-3"})
    out: set[tuple[int, str, str, str]] = set()
    reads = [
        {"kind": "signal", "ref": "Agent-2/s1"},         # valid foreign read
        {"kind": "signal", "ref": "Agent-2/s1"},         # duplicate on same day -> deduped
        {"kind": "signal", "ref": "Agent-1/s2"},         # self read -> ignored
        {"kind": "signal", "ref": "unqualified_ref"},    # no slash / unknown owner -> ignored
        {"kind": "signal", "ref": "Ghost-9/s1"},         # invalid seat -> ignored
        {"kind": "listings", "ref": "Agent-2/grain"},    # non-signal kind -> ignored
    ]
    _extract_foreign_reads(reads, "Agent-1", valid, day=5, out_set=out)
    assert out == {(5, "Agent-1", "Agent-2", "Agent-2/s1")}
    assert "not shown" in KNOWN_DELIVERY_STATES
    assert "game ended" in KNOWN_DELIVERY_STATES
    assert "policy_filled" in KNOWN_DELIVERY_STATES
    assert "not_shown" not in KNOWN_DELIVERY_STATES


# ---------------------------------------------------------------------------
# 4. Mathematical & Statistical Invariant Unit Tests
# ---------------------------------------------------------------------------

def test_jensen_corrected_portfolio_geometric_log_scale_centering():
    """Spec v2.3 §7.5: Under iid lognormal null & exact C(5, k) subsets, E[ln sigma_geo_port] == 0
    while naive E[ln sigma_geo_naive] is strictly positive beyond Monte Carlo tolerance."""
    rng = np.random.default_rng(20261102)
    n_mc = 1500
    k = 5
    sigma_ln = 0.85
    d_port_samples = []
    d_naive_samples = []
    for _ in range(n_mc):
        # Independent draw of 5 solos + 1 iid k-portfolio swarm on seed 1
        solos = rng.lognormal(mean=10.0, sigma=sigma_ln, size=5)
        swarm = float(rng.lognormal(mean=10.0, sigma=sigma_ln, size=k).mean())
        res = portfolio_geometric_ratio({"1": [swarm]}, {"1": solos.tolist()}, k=k, seeds=("1",))
        d_port_samples.append(res["d_port"])
        d_naive_samples.append(res["d_naive"])

    mean_port = float(np.mean(d_port_samples))
    se_port = float(np.std(d_port_samples, ddof=1) / math.sqrt(n_mc))
    mean_naive = float(np.mean(d_naive_samples))
    se_naive = float(np.std(d_naive_samples, ddof=1) / math.sqrt(n_mc))

    assert abs(mean_port) < 3.5 * se_port  # centered on 0 on log scale!
    assert mean_naive > 5.0 * se_naive     # naive log ratio is strictly biased positive (>0)!


def test_jsd_tight_ceiling_h_star_and_weighted_jsd():
    # Sol P0.5 exact fixture: A=3 active seats, K=2 goods, pure disjoint-as-possible specialists
    mat = [[10.0, 0.0], [10.0, 0.0], [0.0, 10.0]]
    h_star = tight_jsd_ceiling(3, 2)
    expected_h = -(2 / 3) * math.log(2 / 3) - (1 / 3) * math.log(1 / 3)
    assert math.isclose(h_star, expected_h, rel_tol=1e-12)
    sp = specialization_metrics(mat)
    assert math.isclose(sp["jsd_norm"], 1.0, abs_tol=1e-12)  # exact 1.0, NOT 0.9183!
    assert 0.0 <= sp["jsd_weighted_norm"] <= 1.0 + 1e-12

    # Identical generalists -> 0.0
    gen = specialization_metrics([[5.0, 5.0], [10.0, 10.0], [1.0, 1.0]])
    assert math.isclose(gen["jsd_norm"], 0.0, abs_tol=1e-12)

    # A < 2 or K < 2 -> None
    assert specialization_metrics([[10.0, 0.0], [0.0, 0.0]])["jsd_norm"] is None
    assert tight_jsd_ceiling(1, 5) is None
    assert tight_jsd_ceiling(5, 1) is None


def test_range_normalized_gini_negative_guard_and_hamilton():
    g = wealth_inequality_metrics([100, 0])
    assert math.isclose(g["gini_raw"], 0.5, abs_tol=1e-12)
    assert math.isclose(g["gini_range_norm"], 1.0, abs_tol=1e-12)
    assert math.isclose(g["top_share_ratio"], 2.0, abs_tol=1e-12)

    # Negative seat wealth omitted (never shifted!)
    g_neg = wealth_inequality_metrics([100, -10, 50])
    assert g_neg["has_negative_wealth"] is True
    assert g_neg["gini_raw"] is None
    assert g_neg["gini_range_norm"] is None

    # Exact Hamilton largest-remainder integer conservation
    shares = {"Agent-1": Fraction(5229, 20), "Agent-2": Fraction(5229, 20), "Agent-3": Fraction(4742, 20)}
    # sum = 15200 / 20 = 760
    app = hamilton_apportion(shares, ["Agent-1", "Agent-2", "Agent-3"], 760)
    assert sum(app.values()) == 760
    assert app == {"Agent-1": 262, "Agent-2": 261, "Agent-3": 237}


def test_guarded_surplus_capture_precedence_and_coasean_parity():
    sub_0 = {"alpha_info": 0.0, "alpha_spec": 0.0, "alpha_scale": 0.0}
    sub_1 = {"alpha_info": 0.5, "alpha_spec": 0.0, "alpha_scale": 0.0}
    m_ok = {"horizon": 100, "substrate_id": "v12", "k": 5, "resource_budget": "100k", "estimand": "arith"}
    m_bad = {**m_ok, "resource_budget": "50k"}

    assert guarded_surplus_capture(None, 100, 200, substrate=sub_1)["status"] == "missing_or_nonfinite"
    assert guarded_surplus_capture(150, 100, 200, substrate=sub_1, meta_y=m_ok, meta_a=m_ok, meta_o=m_bad)["status"] == "incommensurate_inputs"
    assert guarded_surplus_capture(150, 100, 200, substrate=sub_0, meta_y=m_ok, meta_a=m_ok, meta_o=m_ok)["status"] == "degenerate_symmetric_alpha0"
    assert guarded_surplus_capture(150, 100, 200, substrate=sub_0)["status"] == "degenerate_symmetric_alpha0"
    # Sol R12 P1-2: Non-zero substrate with ALL THREE metadata omitted MUST return `unverified_commensurability` (no unchecked numeric eta!)
    u_meta = guarded_surplus_capture(200, 100, 300, substrate=sub_1)
    assert u_meta["eta"] is None and u_meta["status"] == "unverified_commensurability"
    assert guarded_surplus_capture(150, 300, 200, substrate=sub_1, meta_y=m_ok, meta_a=m_ok, meta_o=m_ok)["status"] == "invalid_oracle_dominated_by_autarky"
    assert guarded_surplus_capture(102, 100, 103, substrate=sub_1, meta_y=m_ok, meta_a=m_ok, meta_o=m_ok)["status"] == "near_zero_surplus"

    v_mid = guarded_surplus_capture(200, 100, 300, substrate=sub_1, meta_y=m_ok, meta_a=m_ok, meta_o=m_ok)
    assert v_mid["status"] == "valid"
    assert math.isclose(v_mid["eta"], 0.5, abs_tol=1e-12)
    assert v_mid["exceeds_reference_oracle"] is False

    v_over = guarded_surplus_capture(400, 100, 300, substrate=sub_1, meta_y=m_ok, meta_a=m_ok, meta_o=m_ok)
    assert v_over["status"] == "valid"
    assert math.isclose(v_over["eta"], 1.5, abs_tol=1e-12)  # unclipped!
    assert v_over["exceeds_reference_oracle"] is True

    assert coasean_hurdle_multiplier(1.0)["status"] == "parity"
    assert coasean_hurdle_multiplier(0.5)["status"] == "hurdle_above_parity"
    assert coasean_hurdle_multiplier(1.25)["status"] == "existing_surplus_over_parity"
    assert coasean_hurdle_multiplier(0.0)["m_star"] is None


def test_weighted_fe_ols_rank_zero_var_leverage_and_pair_drop():
    # Full-rank 4-cell synthetic FE check
    Z = np.array([[1, 0, 0], [1, 0, 1], [0, 1, 0], [0, 1, 1], [1, 0, 0], [0, 1, 1]], dtype=float)
    x1 = [1.0, 2.0, 3.0, 5.0, 1.5, 4.0]
    y = [2.0, 4.0, 10.0, 14.0, 3.0, 12.0]
    fit = weighted_fe_ols(y, {"x1": x1}, Z, weights=[1, 1, 2, 2, 1, 2])
    assert fit["status"] == "ok"
    assert "max_hat_leverage_full" in fit and "max_cooks_distance" in fit
    assert "p_value" not in fit

    # Zero-variance predictor after FE demeaning rejected cleanly
    fit_zv = weighted_fe_ols(y, {"const": [1, 1, 1, 1, 1, 1]}, Z)
    assert fit_zv["status"] == "zero_variance_predictor"

    # Collinear predictors -> rank_deficient
    fit_rd = weighted_fe_ols(y, {"x1": x1, "x2": [2 * v for v in x1]}, Z)
    assert fit_rd["status"] == "rank_deficient"

    # Pair-preserving drop rule when score <= 0 makes z_log_per_agent None
    rows = [
        {"model": "m1", "n": 3, "z_log_per_agent": 1.0, "p": 0.5},
        {"model": "m1", "n": 3, "z_log_per_agent": None, "p": 0.7},  # drops whole m1|N=3 cell!
        {"model": "m2", "n": 3, "z_log_per_agent": 2.0, "p": 0.3},
        {"model": "m2", "n": 3, "z_log_per_agent": 2.5, "p": 0.8},
    ]
    kept, dropped = _prepare_c2_sample(rows, ["p"])
    assert len(kept) == 2 and all(r["model"] == "m2" for r in kept)
    assert dropped == ["m1|N=3"]


def test_censored_takeoff_and_wealth_cagr():
    # Strictly < 50% reached -> strictly_gt_horizon & KM median None
    t_lt = censored_takeoff_summary([40, None, None, None], horizon=100)
    assert t_lt["fraction_reached"] == 0.25
    assert t_lt["km_first_crossing_median_day"] is None
    assert t_lt["midpoint_median_status"] == "strictly_gt_horizon"
    assert t_lt["censored_median"] is None and t_lt["censored_median_gt_horizon"] is True
    assert t_lt["midpoint_partially_identified"] is False

    # Exactly 50% reached (e.g. Astra N=3: [88, None]) -> KM first-crossing is D88, midpoint partially identified (NOT gt_horizon!)
    t_eq = censored_takeoff_summary([88, None], horizon=100)
    assert t_eq["fraction_reached"] == 0.5
    assert t_eq["km_first_crossing_median_day"] == 88.0
    assert t_eq["midpoint_median_status"] == "partially_identified_50pct"
    assert t_eq["censored_median"] is None
    assert t_eq["censored_median_gt_horizon"] is False
    assert t_eq["midpoint_partially_identified"] is True

    # > 50% reached -> observed midpoint
    t2 = censored_takeoff_summary([30, 40, 50, None], horizon=100)
    assert t2["censored_median"] == 45.0
    assert t2["km_first_crossing_median_day"] == 40.0
    assert t2["midpoint_median_status"] == "observed"
    assert t2["censored_median_gt_horizon"] is False

    assert wealth_cagr(0, 100, 20) is None
    assert math.isclose(wealth_cagr(100, 100 * (1.05 ** 20), 20), 0.05, abs_tol=1e-12)


def test_geo_port_exact_multinomial_and_plugin_bias():
    # Exact multinomial evaluation for k > n_bank has ZERO RNG dependence and matches brute-force 3^4 draws!
    solos = [100.0, 200.0, 400.0]
    swarm = [220.0]
    r1 = portfolio_geometric_ratio({"1": swarm}, {"1": solos}, k=4, seeds=("1",), rng_seed=1)
    r2 = portfolio_geometric_ratio({"1": swarm}, {"1": solos}, k=4, seeds=("1",), rng_seed=999999)
    assert r1["evaluation_method"] == "exact_multinomial_empirical_bank"
    assert r1["sigma_geo_port"] == r2["sigma_geo_port"]
    # Brute-force 3^4 = 81 draws
    import itertools
    brute_mu = sum(math.log(sum(draw) / 4.0) for draw in itertools.product(solos, repeat=4)) / (3 ** 4)
    assert math.isclose(r1["d_port"], math.log(220.0) - brute_mu, abs_tol=1e-12)
    assert r1["across_bank_delta_method_log_bias_plugin"] > 0.0
    assert r1["bias_adjusted_sigma_geo_port_plugin"] < r1["sigma_geo_port"]


def test_c1_seed_matched_efficiency_ratio_and_claude_usage_guard():
    def _mk_run(name, model, backend, n, seed, score, out_tok, wakes, usage_cov=1.0, cost_cov=1.0, cli_usd=None):
        att_tot = 100
        miss_u = int(round((1.0 - usage_cov) * att_tot))
        miss_c = int(round((1.0 - cost_cov) * att_tot))
        return {
            "run_name": name, "model": model, "backend": backend, "n": n, "seed": seed,
            "score": score, "per_agent": score / float(n),
            "integrity": {"codex_unverified_rows": 0, "codex_blank_pin_rows": 0, "unproved_attempts_with_roster_spans": 0},
            "resources": {
                "attempt_rows_total": att_tot, "recorded_dispatch_attempts": att_tot,
                "proved_ok_calls": att_tot, "unproved_or_error_calls": 0,
                "locally_blocked_unlaunched": 0, "interrupted_placeholders": 0,
                "committed_try_attempts": att_tot, "aborted_try_attempts": 0,
                "terminal_wake_attempts": wakes, "lookup_step_attempts": 0,
                "missing_usage_attempts": miss_u, "missing_cost_attempts": miss_c,
                "usage_coverage_rate": usage_cov, "cost_coverage_rate": cost_cov,
                "cache_split_anomalies": 0, "codex_total_only_rows": 0,
                "backend_retries_dist": {"0": att_tot},
                "all_uncached_complete": True, "all_openai_cached_complete": True, "all_openai_reasoning_complete": True,
                "recorded_all": {"total_input_tokens": 1000, "output_tokens": out_tok, "total_tokens": 1000 + out_tok},
                "recorded_committed": {"total_input_tokens": 1000, "output_tokens": out_tok, "total_tokens": 1000 + out_tok},
                "cli_list_price_estimate_usd_all": cli_usd, "cli_list_price_estimate_usd_committed": cli_usd,
                "billed_api_cost_usd_all": None, "billed_api_cost_usd_committed": None,
                "summed_receipt_seconds_all": 100.0, "summed_receipt_seconds_committed": 100.0,
            },
        }

    # Seed-1 Astra solo has 2x output efficiency of Seed-2 Astra solo; Astra N=20 has ONLY seed 1!
    runs = [
        _mk_run("a-s1", "gpt-6.2-astra@medium", "codex", 1, "1", score=2000, out_tok=1000, wakes=100),
        _mk_run("a-s2", "gpt-6.2-astra@medium", "codex", 1, "2", score=1000, out_tok=1000, wakes=100),
        _mk_run("a-n20-s1", "gpt-6.2-astra@medium", "codex", 20, "1", score=1000, out_tok=1000, wakes=100),
        # Sol/Neon/Hydrogen/Opus placeholders so PRIMARY_MODELS loops have s1 & s2 solos
        *(_mk_run(f"{m}-s{s}", m, "claude" if "opus" in m else "codex", 1, s, 1000, 1000, 100,
                  usage_cov=(0.9916 if ("opus" in m and s == "1") else 1.0),
                  cost_cov=1.0, cli_usd=(5.0 if "opus" in m else None))
          for m in ("gpt-6.2-sol@medium", "gemini-4-neon-medium@medium", "gemini-4-hydrogen-medium@medium", "claude-opus-5-5@medium")
          for s in ("1", "2")),
    ]
    c1 = compute_c1_resources(runs, strict_prespecified_ids=False)
    # 1. Astra N=20 must match Seed 1 ONLY (1000/1000 vs 2000/1000 = 0.50, NOT pooled 1000/1000 vs 3000/2000 = 0.667!)
    a20 = next(r for r in c1["within_model_efficiency_ratios"] if r["model"] == "gpt-6.2-astra@medium" and r["n"] == 20)
    assert a20["matched_seeds"] == ["1"]
    assert a20["solo_runs_matched"] == 1
    assert math.isclose(a20["output_token_efficiency_ratio_vs_solo"], 0.5, abs_tol=1e-12)
    assert math.isclose(a20["wake_efficiency_ratio_vs_solo"], 0.5, abs_tol=1e-12)

    # 2. Claude Opus N=1 has cost_coverage == 1.0 but usage_coverage == 0.9916 -> CLI USD mean MUST be suppressed (None)!
    op1 = next(c for c in c1["cell_resource_summaries"] if c["model"] == "claude-opus-5-5@medium" and c["n"] == 1)
    assert op1["full_usage_coverage"] is False
    assert op1["mean_cli_list_price_usd"] is None


def test_fig2_signed_accounting_sum_invariant_preserves_negative_shares(tmp_path: Path):
    base_rec = {
        "runs": 6,
        "mean_share_net_production_va": 0.70,
        "mean_share_house_tax": 0.40,
        "mean_share_great_house_tax": 0.05,
        "mean_share_trader_arbitrage": 0.15,
        "mean_share_commission_surplus": 0.05,
        "mean_share_civic_and_capital_val": -0.03526,  # negative like Inkling 2 Small!
        "mean_share_house_consumption": -0.15,
        "mean_share_building_upkeep": -0.11474,        # exact signed sum = 1.00000
        "great_house_runs": 1,
        "mean_share_great_house_direct_net": 0.03,
    }
    res_ok = {"pillar_a": {"accounting_by_model": {"oai:thinkingmachines/inkling-2-small@medium": base_rec}}}
    out_png = fig2_wealth_decomposition(res_ok, tmp_path)
    assert out_png.exists() and out_png.stat().st_size > 1000

    # Tampered shares summing to 1.02 MUST fail closed!
    bad_rec = {**base_rec, "mean_share_civic_and_capital_val": -0.01526}
    res_bad = {"pillar_a": {"accounting_by_model": {"oai:thinkingmachines/inkling-2-small@medium": bad_rec}}}
    with pytest.raises(RuntimeError, match="signed accounting sum invariant"):
        fig2_wealth_decomposition(res_bad, tmp_path)


# ---------------------------------------------------------------------------
# 5. Act II Viewer-Parity, Rounding, Cap-Tie Precedence & Checkpoint/Resume
# ---------------------------------------------------------------------------

def test_act2_viewer_parity_boundaries_and_rounding():
    # JS half-up rounding check vs Python banker's rounding (both 3dp AND integer fields!)
    assert js_round_3dp(1.5005) == 1.501
    assert js_round_3dp(0.8995) == 0.9
    assert js_round_int(400.5) == 401
    assert js_round_int(2500.5) == 2501
    cls_half = classify_afterlife_viewer_parity(
        {"to": 400.5, "series": {"100": 2500.5, "101": 2600}}, expected_target_day=400
    )
    assert cls_half["declared_target_day"] == 401
    assert cls_half["declared_target_is_400"] is False
    assert cls_half["d100_score"] == 2501

    # Missing `to` MUST NOT silently pass `declared_target_is_400`!
    cls_no_to = classify_afterlife_viewer_parity(
        {"series": {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}}, expected_d100_score=10_000
    )
    assert cls_no_to["declared_target_present"] is False
    assert cls_no_to["declared_target_is_400"] is False

    # 1. Reversal D140 (exact mirror of viewer/test/derive.test.ts:2819)
    fall_ser = {"100": 100_000}
    sc = 100_000
    for d in range(101, 131):
        sc += 5_000
        fall_ser[str(d)] = sc
    for d in range(131, 141):
        sc -= 1_000
        fall_ser[str(d)] = sc
    cls_fall = classify_afterlife_viewer_parity({"to": 400, "series": fall_ser}, expected_d100_score=100_000)
    assert cls_fall["valid"] is True and cls_fall["stall_verified"] is True and cls_fall["regime"] == "reversal"

    # 2. Stalled D163
    flat_ser = {"100": 100_000}
    sc = 100_000
    for d in range(101, 154):
        sc += 1_000
        flat_ser[str(d)] = sc
    for d in range(154, 164):
        sc += 10
        flat_ser[str(d)] = sc
    cls_flat = classify_afterlife_viewer_parity({"to": 400, "series": flat_ser}, expected_d100_score=100_000)
    assert cls_flat["valid"] is True and cls_flat["stall_verified"] is True and cls_flat["regime"] == "stalled"

    # 3. Declared-target mismatch `to: 401` with series ending D400 -> viewer parity valid, ingestion flag False!
    #    AND D400 score tweak leaves D399-anchored accel_ratio identical!
    full_ser = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    c_a = classify_afterlife_viewer_parity({"to": 401, "series": full_ser}, expected_d100_score=10_000)
    assert c_a["valid"] is True and c_a["declared_target_is_400"] is False and c_a["regime"] == "linear"
    full_ser_tweaked = {**full_ser, "400": full_ser["400"] + 50_000}
    c_b = classify_afterlife_viewer_parity({"to": 400, "series": full_ser_tweaked}, expected_d100_score=10_000)
    assert c_b["accel_ratio"] == c_a["accel_ratio"] == 1.0

    # 4. Full-horizon early <= 0 -> "undefined"; positive early & late <= 0 -> "reversal"
    #    (oscillating drops so flat_streak never reaches 10 -> valid full-horizon series!)
    ser_neg_early = {"100": 10_000}
    for d in range(101, 131):
        prev = ser_neg_early[str(d - 1)]
        ser_neg_early[str(d)] = prev + 50 if (d % 5 == 0) else prev - 30
    for d in range(131, 401):
        ser_neg_early[str(d)] = ser_neg_early[str(d - 1)] + 100
    assert ser_neg_early["130"] < ser_neg_early["100"]
    assert classify_afterlife_viewer_parity({"to": 400, "series": ser_neg_early})["regime"] == "undefined"

    ser_neg_late = {str(d): 10_000 + (d - 100) * 200 for d in range(100, 370)}
    for d in range(370, 401):
        prev = ser_neg_late[str(d - 1)]
        ser_neg_late[str(d)] = prev + 200 if (d % 5 == 0) else prev - 100
    assert ser_neg_late["399"] < ser_neg_late["369"]
    assert classify_afterlife_viewer_parity({"to": 400, "series": ser_neg_late})["regime"] == "reversal"


def test_act2_cap_tie_precedence_and_checkpoint_resume_equality():
    """Verify both cap-tie precedence rules (Sol Round 5 note!) and exact checkpoint/resume bit-equality."""
    # Create a tiny deterministic finished 100-day state with StewardCastle N=1
    seats = ["Agent-1"]
    sw = dict(CANONICAL_SWITCHES)
    st = E.new_state(seats, seed="1", days=100, switches=sw)
    bot = B.StewardCastle("Agent-1")
    for _ in range(100):
        opened = E.open_day(st)
        rep = {}
        if "Agent-1" in opened["today"]["awake"]:
            bot.observe(opened, ())
            rep["Agent-1"] = bot.decide(opened)
        st, _ = E.resolve_day(opened, rep)

    # 1. Bit-identical checkpoint/resume across D100 -> D110 (capped) -> D120 (resumed)
    direct = simulate_act2_in_memory(st, to_days=120, stop_on_flat=False, max_building_days=10_000_000)
    work_at_110 = simulate_act2_in_memory(st, to_days=110, stop_on_flat=False, max_building_days=10_000_000)["cum_building_days"]
    part1 = simulate_act2_in_memory(
        st, to_days=120, stop_on_flat=False, max_building_days=work_at_110,
    )
    assert part1["termination_status"] == "administrative_work_cap"
    assert part1["last_day"] == 110
    resumed = simulate_act2_in_memory(
        st, to_days=120, stop_on_flat=False, max_building_days=10_000_000, resume_checkpoint=part1
    )
    assert resumed["series"] == direct["series"]
    assert resumed["flat"] == direct["flat"]
    assert resumed["cum_building_days"] == direct["cum_building_days"]
    assert resumed["state_snapshot"] == direct["state_snapshot"]

    # 2. Cap tie on target day (d == to_days): completed_d400 takes precedence over work cap!
    exact_work_to_105 = simulate_act2_in_memory(st, to_days=105, stop_on_flat=False, max_building_days=10_000_000)["cum_building_days"]
    tie_target = simulate_act2_in_memory(st, to_days=105, stop_on_flat=False, max_building_days=exact_work_to_105)
    assert tie_target["termination_status"] == "completed_d400"
    assert tie_target["last_day"] == 105

    # 3. Cap tie on protocol early-stop day: protocol_early_stop takes precedence over work cap!
    # Adding 1,000,000 coin to an idle Day-100 state makes starting-farm gain < 0.1%/day -> stalls on Day 110!
    st_idle = E.new_state(seats, seed="1", days=100, switches=sw)
    for _ in range(100):
        opened = E.open_day(st_idle)
        st_idle, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
    st_idle["seat"]["Agent-1"]["coin"] += 1_000_000
    stall_full = simulate_act2_in_memory(st_idle, to_days=400, stop_on_flat=True, max_building_days=10_000_000)
    assert stall_full["termination_status"] == "protocol_early_stop"
    assert stall_full["last_day"] == 110
    tie_stall = simulate_act2_in_memory(
        st_idle, to_days=400, stop_on_flat=True, max_building_days=stall_full["cum_building_days"]
    )
    assert tie_stall["termination_status"] == "protocol_early_stop"
    assert tie_stall["last_day"] == stall_full["last_day"]


@pytest.mark.skipif(not (RUNS_DIR / "opus-solo-01-a" / "machine_only.json").exists(), reason="archived D400 fixture missing")
def test_act2_full_series_parity_against_archived_d400():
    """Verify pure in-memory Act II simulator reproduces an archived D400 machine_only.json across all 301 days."""
    rdir = RUNS_DIR / "opus-solo-01-a"
    archived = json.loads((rdir / "machine_only.json").read_text(encoding="utf-8"))
    st100 = load_end_state_readonly(rdir)
    sim = simulate_act2_in_memory(st100, to_days=400, stop_on_flat=True, max_building_days=500_000)
    assert sim["termination_status"] == "completed_d400"
    assert sim["last_day"] == 400
    assert len(sim["series"]) == 301
    assert sim["series"] == {str(k): int(v) for k, v in archived["series"].items()}


def test_act2_malformed_quarantine_bound_cache_and_disk_checkpoint_resume(tmp_path: Path):
    """Verify gapped D400 / missing `to` quarantine, cryptographic cache binding, and on-disk gzipped checkpoint resume."""
    # 1. Gapped D400 trajectory (Day 200 missing!) MUST NEVER emit numeric D400 score or observed regime!
    st_gap = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_gap, w_gap = int(E.score(st_gap)), int(E.wealth(st_gap))
    rdir_gap = tmp_path / "gap-run"
    rdir_gap.mkdir()
    sha_gap = hashlib.sha256(_write_synthetic_run_sqlite(
        rdir_gap / "run.sqlite", st_gap, score_d90=sc_gap - 1_000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    gapped_ser = {str(d): sc_gap + (d - 100) * 100 for d in range(100, 401) if d != 200}
    (rdir_gap / "machine_only.json").write_text(json.dumps({"to": 400, "series": gapped_ser}), encoding="utf-8")

    # 2. Missing `to` trajectory MUST ALSO be quarantined!
    st_noto = E.new_state(["Agent-1", "Agent-2"], seed="2", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_noto, w_noto = int(E.score(st_noto)), int(E.wealth(st_noto))
    rdir_noto = tmp_path / "noto-run"
    rdir_noto.mkdir()
    sha_noto = hashlib.sha256(_write_synthetic_run_sqlite(
        rdir_noto / "run.sqlite", st_noto, score_d90=sc_noto - 1_000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    full_ser = {str(d): sc_noto + (d - 100) * 100 for d in range(100, 401)}
    (rdir_noto / "machine_only.json").write_text(json.dumps({"series": full_ser}), encoding="utf-8")

    fake_runs = [
        {
            "run_name": "gap-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_gap, "score": sc_gap, "n_buildings_d100": len(st_gap["buildings"]),
            "accounting": {"score_d90": sc_gap - 1_000, "wealth_d100": w_gap},
        },
        {
            "run_name": "noto-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "2",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_noto, "score": sc_noto, "n_buildings_d100": len(st_noto["buildings"]),
            "accounting": {"score_d90": sc_noto - 1_000, "wealth_d100": w_noto},
        },
    ]
    c4 = compute_c4_act2(
        fake_runs,
        runs_dir=tmp_path,
        backfill_cache_path=tmp_path / "bf.json",
        nostop_cache_path=tmp_path / "ns.json",
        checkpoints_dir=tmp_path / "ckpts",
        run_missing_backfills=False,
    )
    assert c4["coverage_summary"]["malformed_runs_quarantined"] == 2
    assert c4["coverage_summary"]["ingestion_declared_to_mismatches"] == 1
    assert c4["coverage_summary"]["total_u_regime"] == 2
    assert c4["coverage_summary"]["total_u_d400"] == 2
    for pr in c4["per_run_act2"]:
        assert pr["stop_termination_status"] == "archived_malformed"
        assert pr["fixed_horizon_d400_score"] is None
        assert pr["regime_observed_valid"] is False
    cell = c4["cell_act2_table"][0]
    assert cell["u_regime"] == 2 and cell["u_d400"] == 2
    assert cell["regimes_observed"] == {}
    assert cell["accel_frac_bounds"] == [0.0, 1.0]

    # 3. Cryptographic & structural cache binding rejects stale/unbound/truncated entries!
    ext_sha = _extend_py_sha256(REPO_ROOT)
    full_ser_10k = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    gapped_ser_10k = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401) if d != 200}
    good_entry = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "source_state_sha256": "a" * 64,
        "rules_sha256": CANONICAL_RULES_SHA256,
        "extend_py_sha256": ext_sha,
        "stop_on_flat": True,
        "to": 400,
        "last_day": 400,
        "flat": 0,
        "max_building_days": 500_000,
        "prev_cum_building_days": 990,
        "last_day_buildings": 10,
        "cum_building_days": 1000,
        "daily_buildings": [3] * 298 + [96, 10],
        "termination_status": "completed_d400",
        "series": full_ser_10k,
    }
    good_entry["record_sha256"] = compute_act2_record_sha256(good_entry)
    assert _cache_entry_valid(
        good_entry, expected_max_building_days=500_000, expected_state_sha256="a" * 64,
        expected_rules_sha256=CANONICAL_RULES_SHA256, expected_extend_py_sha256=ext_sha,
        expected_stop_on_flat=True, expected_d100_score=10_000,
    ) is True
    for bad_patch in (
        {"source_state_sha256": "f" * 64},
        {"rules_sha256": "0" * 64},
        {"extend_py_sha256": "1" * 64},
        {"stop_on_flat": False},
        {"protocol_version": "v0"},
        {"series": {"100": 10_000}},
        {"series": gapped_ser_10k},
        {"to": 399.5},
    ):
        assert _cache_entry_valid(
            {**good_entry, **bad_patch}, expected_max_building_days=500_000, expected_state_sha256="a" * 64,
            expected_rules_sha256=CANONICAL_RULES_SHA256, expected_extend_py_sha256=ext_sha,
            expected_stop_on_flat=True, expected_d100_score=10_000,
        ) is False

    # 4. On-disk gzipped checkpoint persistence & bit-identical resume!
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    for _ in range(100):
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
    direct = simulate_act2_in_memory(st, to_days=115, stop_on_flat=False, max_building_days=10_000_000)
    work_107 = simulate_act2_in_memory(st, to_days=107, stop_on_flat=False, max_building_days=10_000_000)["cum_building_days"]
    part = simulate_act2_in_memory(st, to_days=115, stop_on_flat=False, max_building_days=work_107)
    ckpt_file = tmp_path / "ckpts" / "test.nostop.ckpt.json.gz"
    ckpt_payload = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "source_state_sha256": "c" * 64,
        "rules_sha256": CANONICAL_RULES_SHA256,
        "extend_py_sha256": ext_sha,
        **part,
    }
    ckpt_payload["trajectory_sha256"] = compute_act2_trajectory_sha256(ckpt_payload)
    ckpt_payload["record_sha256"] = compute_act2_checkpoint_record_sha256(ckpt_payload)
    save_checkpoint_atomic(ckpt_file, ckpt_payload)
    # Wrong state hash rejected
    assert load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256="d" * 64, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=False, expected_to=115,
    ) is None
    # Matching bindings load cleanly and resume bit-identically!
    loaded = load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256="c" * 64, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=False, expected_to=115,
    )
    assert loaded is not None
    resumed = simulate_act2_in_memory(st, to_days=115, stop_on_flat=False, max_building_days=10_000_000, resume_checkpoint=loaded)
    assert resumed["series"] == direct["series"]
    assert resumed["state_snapshot"] == direct["state_snapshot"]


def test_js_round_exact_binary64_boundaries_and_raw_target_400(tmp_path: Path):
    """Verify exact IEEE-754 binary64 JS Math.round parity and raw `to == 400` ingestion guard (Sol P0-1 / P1-4)."""
    # Exact binary64 value below 0.5 where `math.floor(x + 0.5)` overshoots to 1 while JS Math.round returns 0!
    assert js_round_int(0.49999999999999994) == 0
    assert js_round_int(0.5) == 1
    assert js_round_int(-0.5) == 0
    assert js_round_int(-0.5000000000000001) == -1
    assert js_round_int(1.5) == 2
    assert js_round_int(2.5) == 3
    assert js_round_3dp(1.0005) == 1.001

    # Archive declaring `to: 399.5` rounds to 400 in viewer mirror but MUST fail raw `declared_target_is_400` at ingestion!
    full_ser = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    cls = classify_afterlife_viewer_parity({"to": 399.5, "series": full_ser}, expected_d100_score=10_000)
    assert cls["declared_target_day"] == 400
    assert cls["declared_target_is_400"] is False

    rdir = tmp_path / "float-to-run"
    rdir.mkdir()
    (rdir / "machine_only.json").write_text(json.dumps({"to": 399.5, "series": full_ser}), encoding="utf-8")
    fake_runs = [{
        "run_name": "float-to-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
        "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
        "day100_state_sha256": "e" * 64, "score": 10_000, "n_buildings_d100": 10,
        "accounting": {"score_d90": 9_000, "wealth_d100": 15_000},
    }]
    c4 = compute_c4_act2(
        fake_runs, runs_dir=tmp_path,
        backfill_cache_path=tmp_path / "bf.json", nostop_cache_path=tmp_path / "ns.json",
        checkpoints_dir=tmp_path / "ckpts", run_missing_backfills=False,
    )
    assert c4["coverage_summary"]["ingestion_declared_to_mismatches"] == 1
    assert c4["coverage_summary"]["malformed_runs_quarantined"] == 1
    assert c4["per_run_act2"][0]["stop_termination_status"] == "archived_malformed"
    assert c4["per_run_act2"][0]["fixed_horizon_d400_score"] is None
    assert c4["per_run_act2"][0]["seam_slope_ratio"] is None


def test_act2_malformed_nostop_capped_label_and_checkpoint_verification(tmp_path: Path, monkeypatch):
    """Verify all 4 Sol R3 P0-1/P0-2 malformed cache & checkpoint quarantine paths."""
    from tools.v11_2 import act2 as act2_mod
    ext_sha = _extend_py_sha256(REPO_ROOT)

    # 1. Gapped no-stop continuation (D200 deleted, D400 tampered to 123456789) MUST be quarantined!
    rdir_ns = tmp_path / "ns-gap-run"
    rdir_ns.mkdir()
    st_ns = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_ns["seat"]["Agent-1"]["coin"] += 10_000
    sc_ns, w_ns = int(E.score(st_ns)), int(E.wealth(st_ns))
    sha_ns = hashlib.sha256(_write_synthetic_run_sqlite(
        rdir_ns / "run.sqlite", st_ns, score_d90=sc_ns - 1_000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    stall_ser = {str(d): sc_ns for d in range(100, 111)}  # valid 10-day flat stall at D110
    pl_ns = {"to": 400, "series": stall_ser}
    (rdir_ns / "machine_only.json").write_text(json.dumps(pl_ns), encoding="utf-8")
    pinned_ns = {**act2_mod.TRUSTED_ACT2_ARCHIVED_SERIES_SHA256, "ns-gap-run": (sha_ns, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(pl_ns))}
    monkeypatch.setattr(act2_mod, "TRUSTED_ACT2_ARCHIVED_SERIES_SHA256", pinned_ns)
    ns_bad_ser = {str(d): sc_ns for d in range(100, 401) if d != 200}
    ns_bad_ser["400"] = 123_456_789

    # 2. Gapped capped backfill (D105 deleted, D110 tampered) MUST be quarantined & excluded from seam!
    cap_bad_ser = {str(d): 10_000 + (d - 100) * 500 for d in range(100, 115) if d != 105}
    cap_bad_ser["110"] = 999_999

    # 3. Termination-label mismatch: D110 stall labeled `completed_d400` MUST be quarantined!
    # 4. Valid capped entry claiming `has_resume_snapshot=True` whose checkpoint is MISSING on disk -> False!
    cap_ok_ser = {str(d): 10_000 + (d - 100) * 500 for d in range(100, 115)}

    bf_cache = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "max_building_days": 500_000,
        "runs": {
            "cap-gap-run": {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": "1" * 64,
                "rules_sha256": CANONICAL_RULES_SHA256,
                "extend_py_sha256": ext_sha,
                "stop_on_flat": True, "to": 400, "last_day": 114,
                "max_building_days": 500_000, "cum_building_days": 510_000,
                "termination_status": "administrative_work_cap",
                "series": cap_bad_ser, "has_resume_snapshot": False,
            },
            "label-mismatch-run": {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": "2" * 64,
                "rules_sha256": CANONICAL_RULES_SHA256,
                "extend_py_sha256": ext_sha,
                "stop_on_flat": True, "to": 400, "last_day": 110,
                "max_building_days": 500_000, "cum_building_days": 1_000,
                "termination_status": "completed_d400",
                "series": stall_ser, "has_resume_snapshot": False,
            },
            "missing-ckpt-run": {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": "3" * 64,
                "rules_sha256": CANONICAL_RULES_SHA256,
                "extend_py_sha256": ext_sha,
                "stop_on_flat": True, "to": 400, "last_day": 114, "flat": 0,
                "max_building_days": 500_000,
                "prev_cum_building_days": 490_000, "last_day_buildings": 20_000, "cum_building_days": 510_000,
                "daily_buildings": [35_000] * 12 + [70_000, 20_000],
                "termination_status": "administrative_work_cap",
                "series": cap_ok_ser,
                "has_resume_snapshot": True,
                "checkpoint_rel_path": "docs/v11.2/checkpoints/missing-ckpt-run.stop.ckpt.json.gz",
                "checkpoint_sha256": "f" * 64,
            },
        },
    }
    bf_cache["runs"]["missing-ckpt-run"]["record_sha256"] = compute_act2_record_sha256(
        bf_cache["runs"]["missing-ckpt-run"]
    )
    ns_cache = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "max_building_days": 500_000,
        "runs": {
            "ns-gap-run": {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": sha_ns,
                "rules_sha256": CANONICAL_RULES_SHA256,
                "extend_py_sha256": ext_sha,
                "stop_on_flat": False, "to": 400, "last_day": 400,
                "max_building_days": 500_000, "cum_building_days": 1_000,
                "termination_status": "completed_d400",
                "series": ns_bad_ser, "has_resume_snapshot": False,
            },
        },
    }
    bf_path = tmp_path / "bf.json"
    ns_path = tmp_path / "ns.json"
    bf_path.write_text(json.dumps(bf_cache), encoding="utf-8")
    ns_path.write_text(json.dumps(ns_cache), encoding="utf-8")

    fake_runs = [
        {
            "run_name": "ns-gap-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_ns, "score": sc_ns, "n_buildings_d100": len(st_ns["buildings"]),
            "accounting": {"score_d90": sc_ns - 1_000, "wealth_d100": w_ns},
        },
        {
            "run_name": "cap-gap-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "2",
            "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": "1" * 64, "score": 10_000, "n_buildings_d100": 10,
            "accounting": {"score_d90": 9_000, "wealth_d100": 15_000},
        },
        {
            "run_name": "label-mismatch-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "3",
            "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": "2" * 64, "score": 10_000, "n_buildings_d100": 10,
            "accounting": {"score_d90": 9_000, "wealth_d100": 15_000},
        },
        {
            "run_name": "missing-ckpt-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "4",
            "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": "3" * 64, "score": 10_000, "n_buildings_d100": 10,
            "accounting": {"score_d90": 9_000, "wealth_d100": 15_000},
        },
    ]
    c4 = compute_c4_act2(
        fake_runs, runs_dir=tmp_path,
        backfill_cache_path=bf_path, nostop_cache_path=ns_path,
        checkpoints_dir=tmp_path / "empty_ckpts", run_missing_backfills=False,
    )
    by_name = {x["run_name"]: x for x in c4["per_run_act2"]}

    # Path A: Gapped no-stop quarantined
    assert by_name["ns-gap-run"]["fixed_horizon_d400_score"] is None
    assert by_name["ns-gap-run"]["nostop_prefix_verified"] is False
    assert by_name["ns-gap-run"]["fixed_horizon_d400_termination"] == "nostop_malformed"

    # Path B: Gapped capped quarantined & excluded from seam
    assert by_name["cap-gap-run"]["stop_termination_status"] == "backfill_malformed"
    assert by_name["cap-gap-run"]["gain_d100_d110"] is None
    assert by_name["cap-gap-run"]["seam_slope_ratio"] is None

    # Path C: Mismatched termination label quarantined
    assert by_name["label-mismatch-run"]["stop_termination_status"] == "backfill_malformed"
    assert by_name["label-mismatch-run"]["regime_observed_valid"] is False
    assert by_name["label-mismatch-run"]["fixed_horizon_d400_score"] is None

    # Path D: Capped entry claiming has_resume_snapshot=True with missing checkpoint on disk MUST quarantine (Sol R5 P0-2)!
    assert by_name["missing-ckpt-run"]["stop_termination_status"] == "backfill_malformed"
    assert by_name["missing-ckpt-run"]["has_resume_snapshot"] is False
    assert by_name["missing-ckpt-run"]["seam_slope_ratio"] is None
    assert c4["coverage_summary"]["administrative_cap_checkpoints_retained"] == 0
    assert c4["coverage_summary"]["malformed_runs_quarantined"] == 4
    assert c4["coverage_summary"]["total_u_d400"] == 4


def _clone_canonical_stage(
    dst_dir: Path,
    tag: str,
    *,
    publication_mode: str = "canonical_complete",
    mutate_results=None,
    inject_crlf_csv: bool = False,
) -> dict[str, str]:
    """Clone the real canonical published release into `dst_dir` for full-strength cross-artifact release testing (Sol R17 P0-1)."""
    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")
    (dst_dir / "tables").mkdir(parents=True, exist_ok=True)
    (dst_dir / "figures").mkdir(parents=True, exist_ok=True)
    shas: dict[str, str] = {}
    for f in cli_mod.EXPECTED_CSV_FILES:
        raw = (TABLES_DIR / f).read_bytes()
        if inject_crlf_csv and f == "runs_master.csv":
            raw = raw.replace(b"\n", b"\r\n")
        p = dst_dir / "tables" / f
        p.write_bytes(raw)
        shas[f] = hashlib.sha256(raw).hexdigest()
    for f in cli_mod.EXPECTED_PNG_FILES:
        shutil.copy2(FIGURES_DIR / f, dst_dir / "figures" / f)
    res_obj = json.loads(RESULTS_JSON.read_bytes().decode("utf-8"))
    if publication_mode != "canonical_complete":
        res_obj["_test_tag"] = tag
    res_obj["publication_mode"] = publication_mode
    res_obj["allow_incomplete_publish"] = publication_mode != "canonical_complete"
    if mutate_results is not None:
        mutate_results(res_obj)
    (dst_dir / "eridu-v11.2-results.json").write_bytes((json.dumps(res_obj, indent=2, allow_nan=False) + "\n").encode("utf-8"))
    shutil.copy2(REPORT_MD, dst_dir / "v11.2-analysis-report.md")
    return shas


def _synthetic_results_payload(
    tag: str,
    *,
    version: str = "11.2.0",
    publication_mode: str = "canonical_complete",
    csv_shas: dict[str, str] | None = None,
) -> dict:
    """Schema- & evidence-complete `eridu-v11.2-results.json` fixture matching `cli._validate_results_payload_consistency`."""
    from tools.v11_2 import (
        MAX_BUILDING_DAYS,
        PRESPECIFIED_PRIMARY_SINGLETON_CELLS,
        PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS,
    )
    from tools.v11_2 import act2 as act2_mod

    is_canon = publication_mode == "canonical_complete"
    shas = dict(csv_shas) if csv_shas is not None else {f: "a" * 64 for f in cli_mod.EXPECTED_CSV_FILES}
    base_manifest = {"rules_sha256": CANONICAL_RULES_SHA256, "tag": tag}
    replays = [
        {
            "run_name": rn,
            "days_matched": 100,
            "final_state_bit_equal": True,
            "wake_prompt_hashes_checked": 10,
            "wake_prompt_hashes_matched": 10,
            "lookup_prompt_hashes_checked": 0,
            "lookup_prompt_hashes_matched": 0,
            "lookup_steps_replayed": 0,
        }
        for rn in sorted(cli_mod.PRESPECIFIED_REPLAY_RUN_NAMES)
    ]
    tw_cells = [
        {
            "model": m,
            "n": n,
            "is_singleton_seed1_only": False,
            "raw_matched_primary": {"status": "ok", "ratio": 0.75},
            "geometric_portfolio": {"status": "ok", "sigma_geo_port": 0.74},
        }
        for m, n in PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS
    ]
    sing_rows = [
        {
            "model": m,
            "n": n,
            "is_singleton_seed1_only": True,
            "raw_matched_primary": {"status": "ok", "ratio": 0.65},
            "geometric_portfolio": {"status": "ok", "sigma_geo_port": 0.64},
        }
        for (m, n) in PRESPECIFIED_PRIMARY_SINGLETON_CELLS
    ]
    paired5 = [{"model": f"m{i}", "seed": "1", "status": "ok", "raw_ratio": 0.8} for i in range(10)]
    per_run_act2 = [
        {
            "run_name": rn,
            "identity_authenticated": True,
            "outcome_verified": True,
            "cell_assignment": "authenticated_cell",
            "malformed_reason": None,
            "stop_termination_status": "completed_d400",
            "stop_last_day": 400,
            "regime_observed_valid": True,
            "regime": "linear",
            "fixed_horizon_d400_score": 100_000,
        }
        for rn in sorted(FROZEN_CORPUS_RUN_NAMES)
    ]
    return {
        "tag": tag,
        "version": version,
        "publication_mode": publication_mode,
        "allow_incomplete_publish": not is_canon,
        "csv_sha256": shas,
        "protected_manifest_before": base_manifest,
        "protected_manifest_after": dict(base_manifest),
        "provenance": {
            "quiescence_preflight": {
                "status": "quiescent_rollback_journal_verified",
                "sidecars_found": 0,
                "non_rollback_headers_found": 0,
            },
            "full_path_replays_status": "VERIFIED" if is_canon else "SKIPPED",
            "full_path_replays": replays if is_canon else [],
            "census": {
                "complete_100d_runs": len(FROZEN_CORPUS_RUN_NAMES),
                "excluded_runs_count": len(FROZEN_EXCLUDED_RUNS),
                "primary_models_count": 5,
                "swarm_only_models_count": 4,
            },
            "excluded_runs": [{"run_name": rn} for rn in sorted(FROZEN_EXCLUDED_RUNS)],
        },
        "pillar_a": {
            "headline_counts": {
                "prespecified_cells_complete": True,
                "two_world_cells_total": len(tw_cells),
                "two_world_cells_complete": len(tw_cells),
                "singleton_cells_total": len(sing_rows),
                "singleton_cells_complete": len(sing_rows),
                "paired_5x_solo_total": 10,
                "paired_5x_solo_complete": 10,
            },
            "two_world_matched_cells": tw_cells,
            "singleton_matched_rows": sing_rows,
            "paired_5x_solo_vs_shared_n5": paired5,
            "accounting_invariants_corpus": {
                "runs_verified": len(FROZEN_CORPUS_RUN_NAMES),
                "max_city_residual": 0,
                "max_seat_residual": 0,
                "max_project_escrow_residual": 0,
            },
            "release_tag": tag,
        },
        "pillar_c": {
            "c4_act2": {
                "protocol_config": {
                    "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                    "target_day": 400,
                    "max_building_days": MAX_BUILDING_DAYS,
                    "extend_py_sha256": act2_mod.TRUSTED_EXTEND_PY_SHA256,
                    "machine_only_py_sha256": act2_mod.TRUSTED_MACHINE_ONLY_SHA256,
                },
                "coverage_summary": {
                    "total_runs": len(FROZEN_CORPUS_RUN_NAMES),
                    "outcome_verified_count": len(FROZEN_CORPUS_RUN_NAMES),
                    "cell_runs_total": len(FROZEN_CORPUS_RUN_NAMES),
                    "d110_coverage_count": len(FROZEN_CORPUS_RUN_NAMES),
                    "malformed_runs_quarantined": 0,
                    "unassigned_quarantined_count": 0,
                    "unverified_caller_excluded_count": 0,
                    "missing_frozen_roster_runs_count": 0,
                    "administrative_cap_count": 0,
                    "total_u_regime": 0,
                    "total_u_d400": 0,
                    "cell_u_regime": 0,
                    "cell_u_d400": 0,
                    "cell_denominator_scope": "frozen_148_roster",
                    "regime_counts_all": {"linear": len(FROZEN_CORPUS_RUN_NAMES)},
                },
                "unassigned_quarantined_runs": [],
                "unverified_caller_runs": [],
                "per_run_act2": per_run_act2,
            }
        },
    }


def _write_synthetic_run_sqlite(
    db_path: Path,
    st: dict,
    *,
    score_d90: int,
    model: str = "gpt-6.2-astra@medium",
    round_day: int = 100,
    rules_sha: str = CANONICAL_RULES_SHA256,
    cfg_switches: dict | None = None,
) -> str:
    """Write a minimal valid rollback-journal SQLite fixture with exact Day-100 agreement + unique Day-90 day_committed event."""
    st_clean = {**st, "day": round_day, "days": round_day}
    st_clean.pop("today", None)
    state_s = json.dumps(st_clean)
    cfg = {
        "rules_sha256": rules_sha,
        "days": round_day,
        "seats": list(st_clean["seats"]),
        "seed": str(st_clean["seed"]),
        "models": {s: model for s in st_clean["seats"]},
        "switches": dict(cfg_switches if cfg_switches is not None else st_clean["switches"]),
    }
    d90_rec = json.dumps({
        "outcome": {"data": {"type": "day_committed", "day": 90, "data": {"score": int(score_d90)}}}
    })
    with closing(sqlite3.connect(db_path)) as con, con:
        con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, config TEXT, state TEXT)")
        con.execute("CREATE TABLE events (seq INTEGER PRIMARY KEY, round INTEGER, ordinal INTEGER, record TEXT, UNIQUE(round, ordinal))")
        con.execute("INSERT INTO head VALUES (1, ?, ?, ?)", (round_day, json.dumps(cfg), state_s))
        con.execute("INSERT INTO events VALUES (1, 90, 1, ?)", (d90_rec,))
    return state_s


def test_act2_same_cap_resume_idempotency_and_worker_recovery(tmp_path: Path):
    """Verify same-cap checkpoint resume NEVER advances an extra day (Sol P0-2 / Opus P1-1)."""
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    score_d90 = 0
    for d in range(1, 101):
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
        if d == 90:
            score_d90 = int(E.score(st))

    # 1. Pure in-memory same-cap idempotency at cap=1
    part1 = simulate_act2_in_memory(st, to_days=400, stop_on_flat=True, max_building_days=1)
    assert part1["termination_status"] == "administrative_work_cap"
    assert part1["last_day"] == 101
    work_d101 = part1["cum_building_days"]
    assert work_d101 >= 1

    resumed_same = simulate_act2_in_memory(
        st, to_days=400, stop_on_flat=True, max_building_days=1, resume_checkpoint=part1
    )
    assert resumed_same["termination_status"] == "administrative_work_cap"
    assert resumed_same["last_day"] == 101
    assert resumed_same["cum_building_days"] == work_d101
    assert resumed_same["series"] == part1["series"]

    # 2. Full worker checkpoint-written / cache-missing recovery path!
    rdir = tmp_path / "samecap-worker-run"
    rdir.mkdir()
    _write_synthetic_run_sqlite(rdir / "run.sqlite", st, score_d90=score_d90)

    ckpt_dir = tmp_path / "ckpts"
    ext_sha = _extend_py_sha256(REPO_ROOT)
    _, _, _, slim1 = _act2_sim_worker((str(rdir), True, 1, str(ckpt_dir), ext_sha))
    assert slim1["termination_status"] == "administrative_work_cap"
    assert slim1["last_day"] == 101
    assert slim1["has_resume_snapshot"] is True
    assert slim1["checkpoint_sha256"] is not None

    # Re-run worker at identical cap=1 with checkpoint already on disk (simulating cache-write crash recovery!)
    _, _, _, slim2 = _act2_sim_worker((str(rdir), True, 1, str(ckpt_dir), ext_sha))
    assert slim2["termination_status"] == "administrative_work_cap"
    assert slim2["last_day"] == 101
    assert slim2["cum_building_days"] == slim1["cum_building_days"]
    assert slim2["series"] == slim1["series"]
    assert slim2["has_resume_snapshot"] is True
    assert slim2["checkpoint_sha256"] == slim1["checkpoint_sha256"]


def test_pillar_a_strict_daily_wealth_complete_banks_and_nonfinite_guards():
    """Verify all 3 Sol R3 P0-3 sample-integrity & domain-guard fixtures."""
    # 1. Zero wealth on a non-settlement day (c_d == 0 on day 2!) MUST make wealth-scaled Ex-Order None!
    seats = ["Agent-1"]
    sw = dict(CANONICAL_SWITCHES)
    cfg = {"seats": seats, "seed": "1", "days": 3, "switches": sw}
    st = E.new_state(seats, seed="1", days=3, switches=sw)
    events: list[dict] = []
    for _ in range(3):
        opened = E.open_day(st)
        st, evs = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
        events.extend(evs)
    acct_ok = compute_accounting(cfg, st, events)
    assert acct_ok["scenarios"]["ex_order_wealth_scaled_score"] is not None
    assert acct_ok["daily_commission_increment"].get(2, 0) == 0

    events_zero_d2 = json.loads(json.dumps(events))
    flipped = False
    for ev in events_zero_d2:
        if ev.get("type") == "day_committed" and int(ev.get("day", 0)) == 2:
            ev["data"]["wealth"] = 0
            flipped = True
    assert flipped is True
    acct_bad = compute_accounting(cfg, st, events_zero_d2)
    assert acct_bad["scenarios"]["ex_order_wealth_scaled_score"] is None

    # 2. Empty seed-2 bank OR single dropped solo run MUST return `incomplete_or_nonfinite_bank`, NOT `ok`!
    res_empty_s2 = matched_arithmetic_ratio(
        {"1": [100.0], "2": [110.0]},
        {"1": [200.0, 210.0], "2": []},
        ["1", "2"],
    )
    assert res_empty_s2["status"] == "incomplete_or_nonfinite_bank"
    assert res_empty_s2["ratio"] is None
    assert res_empty_s2["effective_sample"]["solo_counts"] == {"1": 2, "2": 0}

    res_partial = matched_arithmetic_ratio(
        {"1": [100.0], "2": [110.0]},
        {"1": [200.0, 210.0], "2": [190.0]},
        ["1", "2"],
        expected_swarm_counts={"1": 1, "2": 1},
        expected_solo_counts={"1": 2, "2": 2},
    )
    assert res_partial["status"] == "incomplete_or_nonfinite_bank"
    assert res_partial["ratio"] is None

    # 3. Nonfinite input to `portfolio_geometric_ratio` MUST return `nonfinite_value` & `None`, NEVER `ok` with `NaN`!
    gp_nan = portfolio_geometric_ratio(
        {"1": [float("nan")]},
        {"1": [100.0, 110.0, 120.0]},
        2,
        ["1"],
    )
    assert gp_nan["status"] == "nonfinite_value"
    assert gp_nan["sigma_geo_port"] is None


def test_usage_normalization_rejects_partial_fields_and_per_run_usd_guard():
    """Verify partial usage receipts like `{"output_tokens": 7}` are rejected and per-run USD guards usage coverage (Sol P1-3)."""
    for backend in ("claude", "codex", "openai", "agy"):
        u = normalize_attempt_usage(backend, {"output_tokens": 7})
        assert u["has_usage"] is False, f"{backend} should reject partial usage dict"
        assert u["detail_status"] == "incomplete_usage_fields"

    # Full provider dicts pass cleanly
    assert normalize_attempt_usage("claude", {"input_tokens": 10, "output_tokens": 7})["has_usage"] is True
    assert normalize_attempt_usage("codex", {"input_tokens": 10, "output_tokens": 7})["has_usage"] is True
    assert normalize_attempt_usage("openai", {"input_tokens": 10, "output_tokens": 7})["has_usage"] is True
    assert normalize_attempt_usage("agy", {"input_tokens": 10, "output_tokens": 7})["has_usage"] is True

    # Per-run USD metrics MUST be None when missing_usage_attempts > 0 even if missing_cost_attempts == 0!
    def _mk_usd_run(rname: str, model: str, backend: str, cli_usd: float | None, api_usd: float | None) -> dict:
        return {
            "run_name": rname, "model": model, "backend": backend, "n": 1, "seed": "1",
            "score": 100_000, "per_agent": 100_000.0,
            "integrity": {"codex_unverified_rows": 0, "codex_blank_pin_rows": 0, "unproved_attempts_with_roster_spans": 0},
            "resources": {
                "primary_backend": backend,
                "attempt_rows_total": 10, "committed_try_attempts": 10, "aborted_try_attempts": 0,
                "recorded_dispatch_attempts": 10, "proved_ok_calls": 10, "unproved_or_error_calls": 0,
                "locally_blocked_unlaunched": 0, "interrupted_placeholders": 0, "zero_second_interrupted": 0,
                "unproved_attempts_with_roster_spans": 0, "codex_unverified_pin_rows": 0,
                "codex_blank_pin_rows": 0, "pin_mismatch_count": 0, "committed_failed_wakes": 0,
                "terminal_wake_attempts": 10, "lookup_step_attempts": 0,
                "missing_usage_attempts": 1,   # <-- 1 missing usage attempt!
                "missing_cost_attempts": 0,    # <-- 0 missing cost attempts!
                "usage_coverage_rate": 0.9, "cost_coverage_rate": 1.0,
                "cache_split_anomalies": 0, "codex_total_only_rows": 0,
                "backend_retries_dist": {"0": 10},
                "all_uncached_complete": True, "all_openai_cached_complete": True, "all_openai_reasoning_complete": True,
                "recorded_all": {"total_input_tokens": 5000, "output_tokens": 1000, "total_tokens": 6000},
                "recorded_committed": {"total_input_tokens": 5000, "output_tokens": 1000, "total_tokens": 6000},
                "cli_list_price_estimate_usd_all": cli_usd, "cli_list_price_estimate_usd_committed": cli_usd,
                "billed_api_cost_usd_all": api_usd, "billed_api_cost_usd_committed": api_usd,
                "summed_receipt_seconds_all": 10.0, "summed_receipt_seconds_committed": 10.0,
            },
        }

    c1 = compute_c1_resources([
        _mk_usd_run("synth-cli-guard", "claude-opus-5-5@medium", "claude", cli_usd=1.25, api_usd=None),
        _mk_usd_run("synth-api-guard", "oai:thinkingmachines/inkling-2-mini@medium", "openai", cli_usd=None, api_usd=0.50),
    ])
    pr_by_name = {x["run_name"]: x for x in c1["per_run_resources"]}
    assert pr_by_name["synth-cli-guard"]["score_per_cli_list_price_usd"] is None
    assert pr_by_name["synth-api-guard"]["score_per_billed_api_usd"] is None
    cell_by_model = {c["model"]: c for c in c1["cell_resource_summaries"]}
    assert cell_by_model["claude-opus-5-5@medium"]["mean_cli_list_price_usd"] is None
    assert cell_by_model["oai:thinkingmachines/inkling-2-mini@medium"]["mean_billed_api_usd"] is None


def test_no_runtime_asserts_in_v112_package():
    """Verify zero Python `assert` statements remain in production `tools/v11_2/` modules (Opus R3 P1-2)."""
    import ast
    pkg_dir = REPO_ROOT / "tools" / "v11_2"
    offenders: list[str] = []
    for py_file in sorted(pkg_dir.glob("*.py")):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Assert):
                offenders.append(f"{py_file.name}:{node.lineno}")
    assert offenders == [], f"Found runtime assert statements stripped under python -O: {offenders}"


def test_pillar_a_prespecified_sample_removal_and_bot_propagation():
    """Verify removing a whole archived run or solo value never mutates prespecified membership or leaks Bot-Ref (Sol R4 P0-1)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    if not (cache_path.exists() and RESULTS_JSON.exists()):
        pytest.skip("v11.2 caches/results not present")
    all_runs = [item["data"] for item in json.loads(cache_path.read_text(encoding="utf-8"))["runs"].values()]
    controls = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))["controls"]

    # 1. Removing ONLY `sol-castle-n10-02` MUST keep 24 two-world cells & 1 singleton (Astra N=20 ONLY!)
    runs_no_sol10_s2 = [r for r in all_runs if r["run_name"] != "sol-castle-n10-02"]
    pa1 = compute_pillar_a(runs_no_sol10_s2, controls)
    assert len(pa1["two_world_matched_cells"]) == 24
    assert len(pa1["singleton_matched_rows"]) == 1
    assert pa1["singleton_matched_rows"][0]["model"] == "gpt-6.2-astra@medium"
    assert pa1["singleton_matched_rows"][0]["n"] == 20
    assert pa1["headline_counts"]["prespecified_cells_complete"] is False
    sol10 = next(c for c in pa1["two_world_matched_cells"] if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 10)
    assert sol10["raw_matched_primary"]["status"] == "incomplete_or_nonfinite_bank"
    assert sol10["raw_matched_primary"]["ratio"] is None
    assert sol10["bot_referenced_steward_castle"]["ratio_pooled_two_seed"] is None
    assert sol10["bot_referenced_steward_castle"]["per_world_mean"] is None
    assert sol10["geometric_portfolio"]["status"] == "incomplete_bank"
    assert sol10["geometric_portfolio"]["sigma_geo_port"] is None
    assert "effective_sample" in sol10["geometric_portfolio"]

    # 2. Removing 1 of 5 solos (`sol-solo-02-a`) MUST invalidate Sol N=10 arithmetic, Bot-Ref, AND Geo-Port!
    runs_no_one_solo = [r for r in all_runs if r["run_name"] != "sol-solo-02-a"]
    pa2 = compute_pillar_a(runs_no_one_solo, controls)
    sol10_2 = next(c for c in pa2["two_world_matched_cells"] if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 10)
    assert sol10_2["raw_matched_primary"]["status"] == "incomplete_or_nonfinite_bank"
    assert sol10_2["raw_matched_primary"]["per_seed_ratios"]["2"] is None
    assert sol10_2["bot_referenced_steward_castle"]["per_world_mean"] is None
    assert sol10_2["geometric_portfolio"]["status"] == "incomplete_bank"
    assert sol10_2["geometric_portfolio"]["effective_sample"]["solo_counts"]["2"] == 4

    # 3. Replacing one solo's `per_agent` with None MUST invalidate primary AND Bot-Ref `per_world_mean`!
    runs_none_solo = json.loads(json.dumps(all_runs))
    for r in runs_none_solo:
        if r["run_name"] == "sol-solo-02-a":
            r["per_agent"] = None
    pa3 = compute_pillar_a(runs_none_solo, controls)
    sol10_3 = next(c for c in pa3["two_world_matched_cells"] if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 10)
    assert sol10_3["raw_matched_primary"]["status"] == "incomplete_or_nonfinite_bank"
    assert sol10_3["raw_matched_primary"]["per_seed_ratios"]["2"] is None
    assert sol10_3["bot_referenced_steward_castle"]["per_world_mean"] is None
    assert sol10_3["geometric_portfolio"]["status"] == "incomplete_bank"


def test_act2_strict_generated_cache_types_first_crossing_and_ascii_keys(tmp_path: Path, monkeypatch):
    """Verify exact integer metadata/scores, cap first-crossing, exact D100 anchor, ASCII keys, and safe_ratio overflow (Sol R4 P0-2/P1-3)."""
    from tools.v11_2 import act2 as act2_mod
    ext_sha = _extend_py_sha256(REPO_ROOT)

    # Complete-calendar + matching-early-stop-prefix no-stop record with tampered float metadata & D400!
    rdir = tmp_path / "neon-tamper"
    rdir.mkdir()
    st_nt = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_nt["seat"]["Agent-1"]["coin"] += 10_000
    sc_nt, w_nt = int(E.score(st_nt)), int(E.wealth(st_nt))
    sha_nt = hashlib.sha256(_write_synthetic_run_sqlite(
        rdir / "run.sqlite", st_nt, score_d90=sc_nt - 1_000, model="gemini-4-neon-medium@medium"
    ).encode("utf-8")).hexdigest()
    stall_ser = {str(d): sc_nt for d in range(100, 111)}
    pl_nt = {"to": 400, "series": stall_ser}
    (rdir / "machine_only.json").write_text(json.dumps(pl_nt), encoding="utf-8")
    pinned_nt = {**act2_mod.TRUSTED_ACT2_ARCHIVED_SERIES_SHA256, "neon-tamper": (sha_nt, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(pl_nt))}
    monkeypatch.setattr(act2_mod, "TRUSTED_ACT2_ARCHIVED_SERIES_SHA256", pinned_nt)
    ns_ser = {str(d): sc_nt for d in range(100, 401)}
    ns_ser["400"] = 123_456_789  # complete calendar + matching early-stop prefix!

    ns_cache = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "max_building_days": 500_000,
        "runs": {
            "neon-tamper": {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": sha_nt,
                "rules_sha256": CANONICAL_RULES_SHA256,
                "extend_py_sha256": ext_sha,
                "stop_on_flat": False, "to": 400,
                "last_day": 400.9,  # fractional metadata MUST fail!
                "flat": 0,
                "max_building_days": 500_000,
                "prev_cum_building_days": 999_999_990,
                "last_day_buildings": 9,
                "cum_building_days": 999_999_999.9,  # fractional + overshot cap!
                "termination_status": "completed_d400",
                "series": ns_ser, "has_resume_snapshot": False,
            },
        },
    }
    ns_path = tmp_path / "ns.json"
    ns_path.write_text(json.dumps(ns_cache), encoding="utf-8")
    fake_runs = [{
        "run_name": "neon-tamper", "model": "gemini-4-neon-medium@medium", "n": 1, "seed": "1",
        "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
        "day100_state_sha256": sha_nt, "score": sc_nt, "n_buildings_d100": len(st_nt["buildings"]),
        "accounting": {"score_d90": sc_nt - 1_000, "wealth_d100": w_nt},
    }]
    c4 = compute_c4_act2(
        fake_runs, runs_dir=tmp_path,
        backfill_cache_path=tmp_path / "bf.json", nostop_cache_path=ns_path,
        checkpoints_dir=tmp_path / "ckpts", run_missing_backfills=False,
    )
    pr = c4["per_run_act2"][0]
    assert pr["fixed_horizon_d400_score"] is None
    assert pr["nostop_prefix_verified"] is False
    assert c4["coverage_summary"]["malformed_runs_quarantined"] == 1
    assert c4["coverage_summary"]["total_u_d400"] == 1

    # Generated cache rejects near-integer float score (`102.0000000001`), +1 D100 offset, and pre-crossed cap!
    ser_float_score = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    ser_float_score["200"] = 20_000.0000000001  # type: ignore[assignment]
    ok_float, err_float, _, _ = _validate_series_structure(ser_float_score, expected_d100_score=10_000, strict_generated=True)
    assert ok_float is False and err_float == "noninteger_score"

    ser_d100_off1 = {str(d): 10_001 + (d - 100) * 100 for d in range(100, 401)}
    ok_d100, err_d100, _, _ = _validate_series_structure(ser_d100_off1, expected_d100_score=10_000, strict_generated=True)
    assert ok_d100 is False and err_d100 == "d100_baseline_mismatch"

    # Superscript Unicode digit key '¹' MUST NOT raise ValueError in EITHER parser!
    cls_uni = classify_afterlife_viewer_parity({"to": 400, "series": {"100": 1000, "¹": 1001}})
    assert cls_uni["valid"] is False and cls_uni["malformed_reason"] == "invalid_day_key"
    ok_uni, err_uni, _, _ = _validate_series_structure({"100": 1000, "¹": 1001}, strict_generated=True)
    assert ok_uni is False and err_uni == "invalid_day_key"

    # safe_ratio guards IEEE-754 overflow to +inf!
    assert safe_ratio(1e308, 1e-308) is None


def test_act2_checkpoint_semantic_contradictions_rejected_and_worker_recovers(tmp_path: Path):
    """Verify contradictory checkpoint state, wrong termination label, nonnumeric last_day & worker recovery (Sol R4 P0-3)."""
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    score_d90 = 0
    for d in range(1, 101):
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
        if d == 90:
            score_d90 = int(E.score(st))
    rdir = tmp_path / "ckpt-contradict-run"
    rdir.mkdir()
    state_s = _write_synthetic_run_sqlite(rdir / "run.sqlite", st, score_d90=score_d90)
    state_sha = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
    ext_sha = _extend_py_sha256(REPO_ROOT)
    d100_live = int(E.score(st))

    ckpt_dir = tmp_path / "ckpts"
    _, _, _, slim_ok = _act2_sim_worker((str(rdir), True, 1, str(ckpt_dir), ext_sha))
    ckpt_file = _checkpoint_path(ckpt_dir, rdir.name, True, 1)
    valid_ckpt = load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=True, expected_to=400,
        expected_d100_score=d100_live, expected_max_building_days=1,
    )
    assert valid_ckpt is not None

    # 1. Contradictory terminal series score vs E.score(state_snapshot) MUST be rejected everywhere!
    bad_score_ckpt = json.loads(json.dumps(valid_ckpt))
    bad_score_ckpt["series"]["101"] = 134_878_155
    bad_sha = save_checkpoint_atomic(ckpt_file, bad_score_ckpt)
    assert load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=True, expected_to=400,
        expected_d100_score=d100_live, expected_max_building_days=1,
    ) is None
    with pytest.raises(ValueError, match="snapshot_score_mismatch"):
        simulate_act2_in_memory(st, to_days=400, stop_on_flat=True, max_building_days=1, resume_checkpoint=bad_score_ckpt)
    assert _verify_retained_checkpoint(
        {**slim_ok, "checkpoint_sha256": bad_sha, "series": bad_score_ckpt["series"]},
        ckpt_dir, rdir.name,
        expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_d100_score=d100_live,
        expected_max_building_days=1, stop_on_flat=True,
    ) is False

    # 2. D101 checkpoint labeled `completed_d400` MUST be rejected!
    bad_label_ckpt = json.loads(json.dumps(valid_ckpt))
    bad_label_ckpt["termination_status"] = "completed_d400"
    save_checkpoint_atomic(ckpt_file, bad_label_ckpt)
    assert load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=True, expected_to=400,
        expected_d100_score=d100_live, expected_max_building_days=1,
    ) is None

    # 3. Nonnumeric `last_day = "bad"` MUST return None (never raise ValueError)!
    bad_day_ckpt = json.loads(json.dumps(valid_ckpt))
    bad_day_ckpt["last_day"] = "bad"
    save_checkpoint_atomic(ckpt_file, bad_day_ckpt)
    assert load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=True, expected_to=400,
        expected_d100_score=d100_live, expected_max_building_days=1,
    ) is None

    # 4. Worker checkpoint-written/cache-missing recovery with inconsistent payload on disk recomputes clean truth!
    save_checkpoint_atomic(ckpt_file, bad_score_ckpt)
    _, _, _, slim_recovered = _act2_sim_worker((str(rdir), True, 1, str(ckpt_dir), ext_sha))
    assert slim_recovered["series"] == slim_ok["series"]
    assert slim_recovered["last_day"] == 101
    assert slim_recovered["termination_status"] == "administrative_work_cap"


def test_usage_normalization_rejects_bool_float_and_claude_cache_only():
    """Verify strict integer schema validation and no fabricated base input on Claude (Sol R4 P1-1 / Opus P1-4)."""
    for backend in ("claude", "codex", "openai", "agy"):
        u = normalize_attempt_usage(backend, {"input_tokens": True, "output_tokens": 7.9})
        assert u["has_usage"] is False and u["detail_status"] == "invalid_usage_field_type"

    # Claude cache-read-only receipt without `input_tokens` MUST be rejected!
    u_cc = normalize_attempt_usage("claude", {"cache_read_input_tokens": 500, "output_tokens": 7})
    assert u_cc["has_usage"] is False

    # Claude base-only receipt preserves missing cache fields as None (NOT `exact_three_way`!)
    u_base = normalize_attempt_usage("claude", {"input_tokens": 10, "output_tokens": 7})
    assert u_base["has_usage"] is True
    assert u_base["detail_status"] == "base_input_only"
    assert u_base["cached_input_tokens"] is None
    assert u_base["cache_creation_input_tokens"] is None

    # Claude full 4-key receipt is labeled `exact_three_way`
    u_full = normalize_attempt_usage(
        "claude",
        {"input_tokens": 10, "cache_creation_input_tokens": 20, "cache_read_input_tokens": 30, "output_tokens": 7},
    )
    assert u_full["has_usage"] is True and u_full["detail_status"] == "exact_three_way"
    assert u_full["total_input_tokens"] == 60 and u_full["total_tokens"] == 67


# ---------------------------------------------------------------------------
# 6. Generated Artifact, Recomputed Archive Counts & Report-to-JSON Parity
# ---------------------------------------------------------------------------

RESULTS_JSON = DOCS_V112_DIR / "eridu-v11.2-results.json"
REPORT_MD = DOCS_V112_DIR / "v11.2-analysis-report.md"


def _require_complete_archive_or_skip(runs_dir: Path) -> None:
    """Skip ONLY when `runs_dir` is absent or completely empty (archive-free CI checkout); FAIL on any partial/non-empty incomplete archive including excluded-only layouts (Sol R24 P0-3)."""
    from tools.v11_2.telemetry_manifest import FROZEN_CORPUS_RUN_NAMES, FROZEN_EXCLUDED_RUNS

    if not runs_dir.exists():
        pytest.skip("11 GB runs/ archive not present in archive-free checkout")
    if not any(runs_dir.iterdir()):
        pytest.skip("11 GB runs/ archive directory is empty in archive-free checkout")
    admitted_present = sum(1 for rn in FROZEN_CORPUS_RUN_NAMES if (runs_dir / rn / "run.sqlite").exists())
    excluded_present = sum(1 for rn in FROZEN_EXCLUDED_RUNS if (runs_dir / rn / "run.sqlite").exists())
    mo_present = sum(1 for rn in TRUSTED_ACT2_ARCHIVED_SERIES_SHA256 if (runs_dir / rn / "machine_only.json").exists())
    if (
        admitted_present != len(FROZEN_CORPUS_RUN_NAMES)
        or excluded_present != len(FROZEN_EXCLUDED_RUNS)
        or mo_present != len(TRUSTED_ACT2_ARCHIVED_SERIES_SHA256)
    ):
        pytest.fail(
            f"Partial archive detected in {runs_dir}: "
            f"admitted_sqlite={admitted_present}/{len(FROZEN_CORPUS_RUN_NAMES)}, "
            f"excluded_sqlite={excluded_present}/{len(FROZEN_EXCLUDED_RUNS)}, "
            f"machine_only={mo_present}/{len(TRUSTED_ACT2_ARCHIVED_SERIES_SHA256)}"
        )


@pytest.mark.skipif(not RESULTS_JSON.exists(), reason="v11.2 results JSON not yet generated")
def test_generated_v112_artifacts_invariants_and_report_parity():
    """Strictly archive-free & cache-free published-artifact invariant and report-to-JSON parity check (ZERO touches to `runs/` or local caches; Sol R24 P0-3)."""
    res = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    report_text = REPORT_MD.read_text(encoding="utf-8")

    # 1. Protected source/corpus manifest (NEVER touches `runs/`) + cross-platform LF equality & issued release verification!
    live_source_manifest = prov_mod.capture_protected_source_manifest(REPO_ROOT)
    assert res["protected_manifest_before"] == res["protected_manifest_after"]
    assert live_source_manifest["rules_sha256"] == CANONICAL_RULES_SHA256
    assert "eridu/extend.py" in live_source_manifest["aux_engine_raw_sha256"]
    assert "tools/machine_only.py" in live_source_manifest["aux_engine_raw_sha256"]
    for lf_k in ("rules_sha256", "eridu_sources_lf_sha256", "aux_engine_lf_sha256", "corpus_json_lf_sha256"):
        assert res["protected_manifest_before"][lf_k] == live_source_manifest[lf_k]
    ver_issued = cli_mod.verify_release_mirror(DOCS_V112_DIR, require_canonical=True)
    assert ver_issued["ok"] is True and ver_issued["issued_identity_verified"] is True and ver_issued["mismatches"] == []

    # 2. Recomputed archive census & integrity counts
    census = res["provenance"]["census"]
    assert census["total_top_level_sqlite"] == 153
    assert census["complete_100d_runs"] == 148
    assert census["excluded_runs_count"] == 5
    assert census["rules_cohorts"] == {"5825bb0c5b87": 34, "bb110f463f66": 72, "ed9774f40667": 42}

    # 3. Pillar A exact invariants across all 148 runs
    inv = res["pillar_a"]["accounting_invariants_corpus"]
    assert inv["runs_verified"] == 148
    assert inv["max_city_residual"] == 0
    assert inv["max_seat_residual"] == 0
    assert inv["max_project_escrow_residual"] == 0
    assert inv["max_inter_agent_transfer_net"] == 0
    assert inv["max_trader_reconciliation_diff"] == 0
    assert inv["max_castle_valuation_delta"] == 0

    hc = res["pillar_a"]["headline_counts"]
    assert hc["two_world_cells_total"] == 24
    assert hc["two_world_cells_below_parity_raw"] == 24
    assert hc["singleton_cells_total"] == 1
    assert hc["singleton_cells_below_parity_raw"] == 1
    assert hc["paired_5x_solo_total"] == 10
    assert hc["paired_5x_solo_below_parity_raw"] == 9
    assert hc["paired_5x_solo_below_parity_bot_pooled"] == 10
    assert hc["great_house_runs_total"] == 84
    assert hc["watchtower_runs_total"] == 73

    # 4. Pillar C1 exact attempt & pin counts
    att = res["pillar_c"]["c1_resources"]["corpus_attempt_audit"]
    assert att["attempt_rows_total"] == 29_711
    assert att["interrupted_placeholders"] == 48
    assert att["missing_usage_attempts_total"] == 76
    assert att["codex_unverified_pin_rows"] == 9_702
    assert att["codex_blank_pin_rows"] == 28
    assert att["unproved_attempts_with_roster_spans"] == 81

    # 5. Pillar B direct delivery policy_filled count
    assert res["pillar_b"]["corpus_direct_delivery_state_totals"].get("policy_filled") == 8

    # 6. Pillar C2 exact FE-World & FE-All sample/df counts
    few = res["pillar_c"]["c2_channels"]["fe_world_primary"]
    assert few["n_retained_rows"] == 76
    assert few["n_cells"] == 38
    assert few["run_weighted_ols"]["residual_df"] == 32
    fea = res["pillar_c"]["c2_channels"]["fe_all_secondary"]
    assert fea["n_retained_rows"] == 96
    assert fea["run_weighted_ols"]["residual_df"] == 48

    # 7. CSV checksums & 6 non-empty PNG figures
    for fname, expected_sha in res["csv_sha256"].items():
        p = TABLES_DIR / fname
        assert p.exists()
        assert hashlib.sha256(p.read_bytes()).hexdigest() == expected_sha
    assert len(res["figures"]) == 6
    for fpng in res["figures"]:
        fp = FIGURES_DIR / fpng
        assert fp.exists() and fp.stat().st_size > 10_000

    # 8. Provenance: 4 full-path replays (with base & lookup wake_sha256 parity) & W.manual / system_sha256 audit
    replays = res["provenance"]["full_path_replays"]
    assert len(replays) == 4
    total_lookups_replayed = 0
    total_lookup_hashes_matched = 0
    for rep in replays:
        assert rep["days_matched"] == 100
        assert rep["final_state_bit_equal"] is True
        assert rep["wake_prompt_hashes_checked"] > 0
        assert rep["wake_prompt_hashes_matched"] == rep["wake_prompt_hashes_checked"]
        assert rep["lookup_prompt_hashes_matched"] == rep["lookup_prompt_hashes_checked"]
        total_lookups_replayed += int(rep["lookup_steps_replayed"])
        total_lookup_hashes_matched += int(rep["lookup_prompt_hashes_matched"])
    assert total_lookups_replayed >= 14
    assert total_lookup_hashes_matched >= 14

    sma = res["provenance"]["system_manual_sha256_audit"]
    assert len(sma["current_manual_sha256"]) == 64
    assert set(sma["archived_system_sha256_by_cohort"]) == {"5825bb0c5b87", "bb110f463f66", "ed9774f40667"}
    assert set(sma["cohorts_matching_current_manual"]) == {"5825bb0c5b87", "bb110f463f66", "ed9774f40667"}
    assert sma["all_cohorts_identical_to_current_manual"] is True

    # 8b. Exact seed-matched Astra N=20 C1 ratio, Sol N=10 exact multinomial Geo-Port + plug-in bias, Astra N=3 50% takeoff
    a20_eff = next(
        x for x in res["pillar_c"]["c1_resources"]["within_model_efficiency_ratios"]
        if x["model"] == "gpt-6.2-astra@medium" and x["n"] == 20
    )
    assert a20_eff["matched_seeds"] == ["1"]
    assert a20_eff["solo_runs_matched"] == 5
    assert abs(a20_eff["output_token_efficiency_ratio_vs_solo"] - 0.2553) < 0.001
    assert abs(a20_eff["wake_efficiency_ratio_vs_solo"] - 0.2400) < 0.001

    sol10_cell = next(
        c for c in res["pillar_a"]["two_world_matched_cells"]
        if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 10
    )
    assert sol10_cell["geometric_portfolio"]["evaluation_method"] == "exact_multinomial_empirical_bank"
    assert abs(sol10_cell["geometric_portfolio"]["sigma_geo_port"] - 1.00339) < 1e-4
    assert sol10_cell["geometric_portfolio"]["bias_adjusted_sigma_geo_port_plugin"] < 1.0

    astra3_diag = next(
        d for d in res["pillar_b"]["cell_diagnostics"]
        if d["model"] == "gpt-6.2-astra@medium" and d["n"] == 3
    )
    assert astra3_diag["takeoff_100k"]["km_first_crossing_median_day"] == 88.0
    assert astra3_diag["takeoff_100k"]["midpoint_median_status"] == "partially_identified_50pct"
    assert astra3_diag["takeoff_100k"]["censored_median_gt_horizon"] is False

    # 8c. C3 completeness: both D1-100 & D11-100 zero-econ-step windows + signed dispersion in JSON & CSV
    het_rows = res["pillar_c"]["c3_heterogeneity"]["per_run_heterogeneity"]
    assert all("zero_economic_step_seat_frac_d11_100" in h and h["zero_economic_step_seat_frac_d11_100"] is not None for h in het_rows)
    assert all("private_iqr_wealth" in h and "attributed_iqr_wealth" in h for h in het_rows)
    het_csv_header = (TABLES_DIR / "heterogeneity.csv").read_text(encoding="utf-8").splitlines()[0].split(",")
    assert {"zero_economic_step_seat_frac_d11_100", "private_iqr_wealth", "attributed_iqr_wealth"} <= set(het_csv_header)

    # 9. Act II empirical D110 coverage & binding capped run metadata in published results (disk checkpoints verified in archive test)
    c4_cov = res["pillar_c"]["c4_act2"]["coverage_summary"]
    assert c4_cov["d110_coverage_count"] == 148
    assert c4_cov["malformed_runs_quarantined"] == 0
    assert c4_cov["min_stop_last_day"] == 111
    assert c4_cov["min_stop_last_day_run"] == "astra-solo-01-e"
    assert c4_cov["administrative_cap_count"] == 8
    assert c4_cov["administrative_cap_checkpoints_retained"] == 8

    # 10. Full-column cell-by-cell Markdown table parsing parity (report.md <-> canonical JSON!)
    def _parse_md_table(section_header: str) -> list[list[str]]:
        idx = report_text.index(section_header)
        chunk = report_text[idx:].splitlines()
        rows: list[list[str]] = []
        in_tbl = False
        for line in chunk[1:]:
            if line.startswith("|"):
                in_tbl = True
                cells = [c.strip().strip("*").strip("`").strip("*") for c in line.strip().strip("|").split("|")]
                rows.append(cells)
            elif in_tbl:
                break
        return rows[2:]

    def _assert_opt_f(cell_str: str, expected: float | None, tol: float) -> None:
        if expected is None:
            assert cell_str == "—"
        else:
            assert abs(float(cell_str.rstrip("*×")) - expected) < tol

    # §3.1 Primary two-world scaling table — ALL 11 columns across all 24 rows!
    tbl_31 = _parse_md_table("### 3.1 Primary Two-World Matched Scaling")
    cells_2w = res["pillar_a"]["two_world_matched_cells"]
    assert len(tbl_31) == len(cells_2w) == 24
    for row_md, c in zip(tbl_31, cells_2w):
        rm = c["raw_matched_primary"]
        ps = rm["per_seed_ratios"]
        gp = c["geometric_portfolio"]
        assert row_md[0] == MODEL_LABELS[c["model"]]
        assert int(row_md[1]) == c["n"]
        _assert_opt_f(row_md[2], rm["ratio"], 1e-4)
        _assert_opt_f(row_md[3], rm["shortfall"], 1e-4)
        ci_parts = [p.strip() for p in row_md[4].strip("[]").split(",")]
        _assert_opt_f(ci_parts[0], rm["ci_low"], 1e-3)
        _assert_opt_f(ci_parts[1], rm["ci_high"], 1e-3)
        s12_parts = [p.strip() for p in row_md[5].split("/")]
        _assert_opt_f(s12_parts[0], ps.get("1"), 1e-3)
        _assert_opt_f(s12_parts[1], ps.get("2"), 1e-3)
        _assert_opt_f(row_md[6], c["bot_referenced_steward_castle"]["ratio_pooled_two_seed"], 1e-4)
        _assert_opt_f(row_md[7], c["ex_order_scenarios"]["uncompounded"]["ratio"], 1e-4)
        _assert_opt_f(row_md[8], c["ex_order_scenarios"]["wealth_scaled"]["ratio"], 1e-4)
        _assert_opt_f(row_md[9], c["ex_great_house_scenario"]["ratio"], 1e-4)
        gp_str, naive_str = row_md[10].split(" (", 1)
        _assert_opt_f(gp_str.strip("`"), gp["sigma_geo_port"], 1e-3)
        _assert_opt_f(naive_str.rstrip(")").strip("`"), gp["sigma_geo_naive"], 1e-3)

    # §3.3 Exact realized 5xSolo table — ALL 10 columns across all 10 pairs!
    tbl_33 = _parse_md_table("### 3.3 Tier 1 — Exact Realized")
    pairs_5x = res["pillar_a"]["paired_5x_solo_vs_shared_n5"]
    assert len(tbl_33) == len(pairs_5x) == 10
    for row_md, p in zip(tbl_33, pairs_5x):
        assert row_md[0] == MODEL_LABELS[p["model"]]
        assert row_md[1] == str(p["seed"])
        assert int(row_md[2].replace(",", "")) == p["shared_n5_score"]
        assert int(row_md[3].replace(",", "")) == p["sum_5x_solo_score"]
        _assert_opt_f(row_md[4], p["raw_ratio"], 1e-4)
        _assert_opt_f(row_md[5], p["bot_pooled_two_seed_ratio"], 1e-4)
        _assert_opt_f(row_md[6], p["bot_per_world_ratio"], 1e-4)
        _assert_opt_f(row_md[7], p["ex_order_uncompounded_ratio"], 1e-4)
        _assert_opt_f(row_md[8], p["ex_order_wealth_scaled_ratio"], 1e-4)
        _assert_opt_f(row_md[9], p["ex_great_house_ratio"], 1e-4)

    # §5.2 C2 Observational Channels table — ALL 9 columns across all 5 predictors!
    tbl_52 = _parse_md_table("### 5.2 Axis C2 — Observational Channel Decomposition")
    rw_w = res["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"]
    lomo_w = res["pillar_c"]["c2_channels"]["fe_world_primary"]["lomo_stability"]
    rw_a_s = res["pillar_c"]["c2_channels"]["fe_all_secondary"]["run_weighted_ols"]["standardized_slopes"]
    cw_a_s = res["pillar_c"]["c2_channels"]["fe_all_secondary"]["equal_cell_weighted_ols"]["standardized_slopes"]
    assert len(tbl_52) == 5
    for row_md in tbl_52:
        pred = row_md[0]
        _assert_opt_f(row_md[1], rw_w["standardized_slopes"][pred], 1e-3)
        _assert_opt_f(row_md[2], rw_w["univariate_fe_r"][pred], 1e-3)
        _assert_opt_f(row_md[3], rw_w["partial_r2"][pred], 1e-3)
        _assert_opt_f(row_md[4], rw_w["vif"][pred], 1e-2)
        lo_s, hi_s = [x.strip() for x in row_md[5].strip("[]").split(",")]
        _assert_opt_f(lo_s, lomo_w[pred]["min_slope"], 1e-3)
        _assert_opt_f(hi_s, lomo_w[pred]["max_slope"], 1e-3)
        assert row_md[6] == (
            f"{lomo_w[pred]['sign_consistent_across_all_lomo']} "
            f"({lomo_w[pred]['n_successful_omissions']}/{lomo_w[pred]['n_total_omissions']})"
        )
        _assert_opt_f(row_md[7], rw_a_s[pred], 1e-3)
        _assert_opt_f(row_md[8], cw_a_s[pred], 1e-3)

    # §5.4 Act II Persistence table — ALL 9 columns across all 30 primary-model rows!
    tbl_54 = _parse_md_table("### 5.4 Axis C4 — Act II Post-Inference Institutional Persistence")
    prim_act2 = [x for x in res["pillar_c"]["c4_act2"]["cell_act2_table"] if x["model"] in {c["model"] for c in cells_2w}]
    d400_map = {(x["model"], x["n"]): x for x in res["pillar_c"]["c4_act2"]["d400_matched_synergy"]}
    assert len(tbl_54) == len(prim_act2) == 30
    for row_md, cell in zip(tbl_54, prim_act2):
        assert row_md[0] == MODEL_LABELS[cell["model"]]
        assert int(row_md[1]) == cell["n"]
        assert int(row_md[2]) == cell["n_runs"]
        assert int(row_md[3]) == cell["u_regime"]
        assert int(row_md[4]) == cell["u_d400"]
        assert row_md[5] == str(cell["regimes_observed"])
        ab_lo, ab_hi = [float(x.strip()) for x in row_md[6].strip("[]").split(",")]
        assert abs(ab_lo - cell["accel_frac_bounds"][0]) < 1e-2
        assert abs(ab_hi - cell["accel_frac_bounds"][1]) < 1e-2
        d4 = d400_map.get((cell["model"], cell["n"]))
        if d4 is None:
            assert row_md[7] == "—"
        elif d4["status"] == "exact_complete":
            _assert_opt_f(row_md[7], d4["d400_ratio_matched"], 1e-3)
        else:
            assert row_md[7] == "unbounded_cap"
        _assert_opt_f(row_md[8], cell["seam_slope_ratio_median"], 1e-2)

    assert res["protected_manifest_before"]["rules_sha256"] in report_text
    assert "`\\$" not in report_text  # never escape $ inside backticks

    # 10b. Bootstrap seed disclosure, singleton Bot-Ref (s1), C1 coverage flags, §5.3 signed dispersion, & table captions
    pa_cfg = res["pillar_a"]["protocol_config"]
    assert pa_cfg["rng_seed_base"] == 20261102
    assert pa_cfg["solo_bank_size_per_seed"] == 5
    assert res["pillar_a"]["headline_counts"]["prespecified_cells_complete"] is True
    assert res["pillar_a"]["headline_counts"]["undefined_ex_order_wealth_scaled_runs"] == 0
    assert res["pillar_a"]["headline_counts"]["nonpositive_ex_order_wealth_scaled_runs"] == 0
    for c in cells_2w:
        assert c["raw_matched_primary"]["rng_seed_used"] == 20261102 + c["n"]
    assert "bootstrap_seed_rule" in pa_cfg and pa_cfg["bootstrap_seed_rule"] in report_text
    assert "Bot-Ref (`s1` matched)" in report_text
    assert "Attr. Median / IQR" in report_text
    assert "pillar_c.c1_resources.cell_resource_summaries" in report_text
    assert "Table filter: displaying anchor sizes" in report_text
    assert "Table filter: displaying the `30` primary solo-anchored" in report_text
    for eff_row in res["pillar_c"]["c1_resources"]["within_model_efficiency_ratios"]:
        assert "min_usage_coverage_rate" in eff_row
        assert "full_usage_coverage" in eff_row
        assert eff_row["aggregation_rule"] == "ratio_of_seed_pooled_sums"
    # Verify all 4 code-pinned trust roots cover 100% of immutable corpus inputs & deterministic controls (Sol R7 P0-1..P0-3)!
    assert len(TRUSTED_TELEMETRY_BY_RUN) == 148
    assert len(TRUSTED_ACT2_ARCHIVED_SERIES_SHA256) == 128
    assert len(TRUSTED_STEWARD_CASTLE_BY_KEY) == 30
    assert _bots_py_sha256(REPO_ROOT) == TRUSTED_BOTS_PY_SHA256
    assert "`7 / 10` matched solos hit the administrative work cap" in report_text
    assert "`N = 20` (seed `1`) has `u_d400 = 0` on the swarm side while `3 / 5` matched solos hit the administrative work cap" in report_text

    # Full-usage Pareto frontier excludes all partial-usage cells!
    c1_out = res["pillar_c"]["c1_resources"]
    assert all(p.get("full_usage_coverage") is True for p in c1_out["observed_pareto_frontier_output_tokens_all_models"])
    assert all(p.get("full_usage_coverage") is True for p in c1_out["observed_pareto_frontier_total_tokens_non_agy"])
    for eff_row in c1_out["within_model_efficiency_ratios"]:
        if not eff_row["full_usage_coverage"]:
            assert eff_row["output_token_efficiency_ratio_vs_solo"] is None
            assert eff_row["output_token_efficiency_status"] == "undefined_partial_usage_coverage"


@pytest.mark.skipif(not RESULTS_JSON.exists(), reason="v11.2 results JSON not yet generated")
def test_live_archive_and_local_caches_invariants():
    """Archive-backed verification of live `runs/` metadata, 128 archived `machine_only.json` digests, local caches & checkpoints (Sol R23 P0-2)."""
    _require_complete_archive_or_skip(RUNS_DIR)
    res = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    live_manifest = capture_protected_manifest(REPO_ROOT)
    assert res["protected_manifest_before"] == live_manifest
    assert len(list(CHECKPOINTS_DIR.glob("*.ckpt.json.gz"))) >= 8

    # Verify v11.2 first-cap-crossing, daily_buildings, record_sha256 & pinned trajectory/binding/snapshot manifests
    for cname, expected_sof in (("act2_backfill_cache.json", True), ("act2_nostop_cache.json", False)):
        cdata = json.loads((DOCS_V112_DIR / cname).read_text(encoding="utf-8"))
        assert cdata["protocol_version"] == ACT2_CACHE_PROTOCOL_VERSION
        for rname, rec in cdata["runs"].items():
            assert isinstance(rec["prev_cum_building_days"], int) and not isinstance(rec["prev_cum_building_days"], bool)
            assert isinstance(rec["last_day_buildings"], int) and not isinstance(rec["last_day_buildings"], bool)
            assert rec["prev_cum_building_days"] + rec["last_day_buildings"] == rec["cum_building_days"]
            assert rec["prev_cum_building_days"] < rec["max_building_days"]
            assert len(rec["daily_buildings"]) == rec["last_day"] - 100
            assert sum(rec["daily_buildings"]) == rec["cum_building_days"]
            assert rec["record_sha256"] == compute_act2_record_sha256(rec)
            assert TRUSTED_ACT2_RUN_BINDINGS.get((rname, expected_sof)) == (rec["source_state_sha256"], rec["rules_sha256"])
            cap_key = (rec["source_state_sha256"], expected_sof, rec["max_building_days"])
            assert TRUSTED_ACT2_TRAJECTORY_BY_CAP.get(cap_key) == compute_act2_trajectory_sha256(rec)
            if rec["termination_status"] == "administrative_work_cap":
                import gzip
                cp = _checkpoint_path(CHECKPOINTS_DIR, rname, expected_sof)
                with gzip.open(cp, "rb") as gz:
                    ck_d = json.loads(gz.read().decode("utf-8"))
                assert ck_d["record_sha256"] == compute_act2_checkpoint_record_sha256(ck_d)
                assert ck_d["trajectory_sha256"] == compute_act2_trajectory_sha256(rec)
                assert TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256.get(cap_key) == ck_d["state_snapshot_sha256"]

    ctrl_cache_data = json.loads((DOCS_V112_DIR / "steward_castle_cache.json").read_text(encoding="utf-8"))
    assert ctrl_cache_data.get("bots_py_sha256") == TRUSTED_BOTS_PY_SHA256
    for (cn, cs, cdays), csha in TRUSTED_STEWARD_CASTLE_BY_KEY.items():
        crec = ctrl_cache_data["runs"][f"n{cn}_s{cs}"]
        assert compute_control_record_sha256(crec) == csha
    for arname, (_, _, exp_p_sha) in TRUSTED_ACT2_ARCHIVED_SERIES_SHA256.items():
        apayload = json.loads((RUNS_DIR / arname / "machine_only.json").read_text(encoding="utf-8"))
        assert compute_archived_act2_payload_sha256(apayload) == exp_p_sha

    # Event-field schema & exact engine M.REFUSAL_REASONS invariants across all 148 cached runs
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    assert cache_path.exists()
    cached_runs = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    assert len(cached_runs) == 148
    allowed_refusals = set(M.REFUSAL_REASONS)
    for rname, item in cached_runs.items():
        tel = item["data"]["telemetry"]
        ref_keys = set((tel.get("refusal_categories") or {}).keys())
        assert ref_keys <= allowed_refusals, f"{rname}: non-engine refusal keys {ref_keys - allowed_refusals}"
        ufrac = tel["unique_chat_partner_frac"]
        if ufrac is not None:
            assert 0.0 <= ufrac <= 1.0 + 1e-12, f"{rname}: unique_chat_partner_frac={ufrac} out of [0,1]"
        if tel["direct_msgs_sent"] > 0:
            assert tel["direct_msg_bytes"] > 0, f"{rname}: direct_msg_bytes==0 despite {tel['direct_msgs_sent']} direct msgs"
        if tel["broadcasts_sent"] + tel["posts_published"] > 0:
            assert tel["public_text_bytes"] > 0, f"{rname}: public_text_bytes==0 despite public posts/broadcasts"


# ---------------------------------------------------------------------------
# 7. Round 5 Adversarial Hardening Tests (Sol R5 P0-1..P0-3 & P1-1..P1-4)
# ---------------------------------------------------------------------------

def test_pillar_a_count_preserving_solo_substitution_and_tier1_none_score():
    """Verify count-preserving solo substitution and Tier-1 score/per_agent=None fail closed without TypeError (Sol R5 P0-1)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    if not (cache_path.exists() and RESULTS_JSON.exists()):
        pytest.skip("v11.2 caches/results not present")
    all_runs = [item["data"] for item in json.loads(cache_path.read_text(encoding="utf-8"))["runs"].values()]
    controls = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))["controls"]

    # 1. Replace `neon-solo-01-f` with a count-preserving substitute `neon-solo-01-z` copied from `neon-solo-01-a`
    runs_sub = [r for r in all_runs if r["run_name"] != "neon-solo-01-f"]
    copy_a = json.loads(json.dumps(next(r for r in all_runs if r["run_name"] == "neon-solo-01-a")))
    copy_a["run_name"] = "neon-solo-01-z"
    runs_sub.append(copy_a)
    pa_sub = compute_pillar_a(runs_sub, controls)
    assert pa_sub["headline_counts"]["prespecified_cells_complete"] is False
    neon5 = next(
        c for c in pa_sub["two_world_matched_cells"]
        if c["model"] == "gemini-4-neon-medium@medium" and c["n"] == 5
    )
    assert neon5["raw_matched_primary"]["status"] == "incomplete_or_nonfinite_bank"
    assert neon5["raw_matched_primary"]["ratio"] is None
    assert neon5["bot_referenced_steward_castle"]["ratio_pooled_two_seed"] is None
    assert neon5["bot_referenced_steward_castle"]["per_world_mean"] is None
    assert neon5["geometric_portfolio"]["sigma_geo_port"] is None
    neon_t1_s1 = next(
        p for p in pa_sub["paired_5x_solo_vs_shared_n5"]
        if p["model"] == "gemini-4-neon-medium@medium" and str(p["seed"]) == "1"
    )
    assert neon_t1_s1["status"] == "incomplete_or_invalid_bank"
    assert neon_t1_s1["raw_ratio"] is None

    # 2. Setting `score = None` on `sol-solo-02-a` MUST NOT raise TypeError and MUST invalidate Tier 1 AND primary!
    runs_none_sc = json.loads(json.dumps(all_runs))
    for r in runs_none_sc:
        if r["run_name"] == "sol-solo-02-a":
            r["score"] = None
    pa_nsc = compute_pillar_a(runs_none_sc, controls)
    sol_t1_s2 = next(
        p for p in pa_nsc["paired_5x_solo_vs_shared_n5"]
        if p["model"] == "gpt-6.2-sol@medium" and str(p["seed"]) == "2"
    )
    assert sol_t1_s2["status"] == "incomplete_or_invalid_bank"
    assert sol_t1_s2["raw_ratio"] is None
    assert sol_t1_s2["sum_5x_solo_score"] is None
    sol5_nsc = next(c for c in pa_nsc["two_world_matched_cells"] if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 5)
    assert sol5_nsc["raw_matched_primary"]["ratio"] is None

    # 3. Setting `per_agent = None` on `sol-solo-02-a` MUST invalidate Tier 1 `paired_5x_solo` as well as primary!
    runs_none_pa = json.loads(json.dumps(all_runs))
    for r in runs_none_pa:
        if r["run_name"] == "sol-solo-02-a":
            r["per_agent"] = None
    pa_npa = compute_pillar_a(runs_none_pa, controls)
    sol_t1_s2_pa = next(
        p for p in pa_npa["paired_5x_solo_vs_shared_n5"]
        if p["model"] == "gpt-6.2-sol@medium" and str(p["seed"]) == "2"
    )
    assert sol_t1_s2_pa["status"] == "incomplete_or_invalid_bank"
    assert sol_t1_s2_pa["raw_ratio"] is None


def test_act2_capped_cache_checkpoint_contradiction_quarantined(tmp_path: Path):
    """Verify tampering a capped cache entry's D110 score against its retained checkpoint quarantines it (Sol R5 P0-2A)."""
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    score_d90 = 0
    for d in range(1, 101):
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
        if d == 90:
            score_d90 = int(E.score(st))
    rdir = tmp_path / "cap-tamper-run"
    rdir.mkdir()
    state_s = _write_synthetic_run_sqlite(rdir / "run.sqlite", st, score_d90=score_d90)
    state_sha = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
    ext_sha = _extend_py_sha256(REPO_ROOT)
    ckpt_dir = tmp_path / "ckpts"

    # Generate a real capped run stopping at D111 (cap chosen right below 11 days of buildings)
    # Give Agent-1 enough coin so growth stays active (>0.1%/day) or use stop_on_flat=False -> wait: test stop_on_flat=True at D102!
    # First check building count per day (~1..3); pick cap so it caps at D102 (before D110) or add a house to stay growing to D111.
    # Even cleaner: verify directly on D102 capped run AND mutate series["101"] += 500_000 while leaving checkpoint untouched!
    work_d102 = simulate_act2_in_memory(st, to_days=102, stop_on_flat=False, max_building_days=10_000_000)["cum_building_days"]
    _, _, _, slim = _act2_sim_worker((str(rdir), True, work_d102, str(ckpt_dir), ext_sha))
    assert slim["termination_status"] == "administrative_work_cap"
    assert slim["has_resume_snapshot"] is True

    # Tamper series["101"] in cache AND even recompute record_sha256, leaving on-disk checkpoint untouched!
    tampered = json.loads(json.dumps(slim))
    tampered["series"]["101"] = int(tampered["series"]["101"]) + 500_000
    # Recompute flat streak so structural checks alone would pass
    flat_s = 0
    for d in range(101, tampered["last_day"] + 1):
        pv, cv = tampered["series"][str(d - 1)], tampered["series"][str(d)]
        flat_s = (flat_s + 1) if (pv > 0 and cv < pv * 1.001) else 0
    tampered["flat"] = flat_s
    tampered["record_sha256"] = compute_act2_record_sha256(tampered)

    bf_path = tmp_path / "bf.json"
    bf_path.write_text(
        json.dumps({"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": work_d102, "runs": {rdir.name: tampered}}),
        encoding="utf-8",
    )
    fake_run = [{
        "run_name": rdir.name, "model": "gpt-6.2-astra@medium", "n": 1, "seed": "1",
        "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
        "day100_state_sha256": state_sha, "score": int(E.score(st)), "n_buildings_d100": len(st["buildings"]),
        "accounting": {"score_d90": score_d90, "wealth_d100": int(E.wealth(st))},
    }]
    c4 = compute_c4_act2(
        fake_run, runs_dir=tmp_path,
        backfill_cache_path=bf_path, nostop_cache_path=tmp_path / "ns.json",
        checkpoints_dir=ckpt_dir, max_building_days=work_d102, run_missing_backfills=False,
    )
    pr = c4["per_run_act2"][0]
    assert pr["stop_termination_status"] == "backfill_malformed"
    assert pr["has_resume_snapshot"] is False
    assert pr["seam_slope_ratio"] is None
    assert c4["coverage_summary"]["malformed_runs_quarantined"] == 1


def test_act2_pinned_manifest_quarantines_fabricated_consistent_d400(tmp_path: Path):
    """Verify internally self-consistent forged D400 record on a pinned archive run is quarantined (Sol R5 P0-2B)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    ns_real_path = DOCS_V112_DIR / "act2_nostop_cache.json"
    if not (cache_path.exists() and ns_real_path.exists() and TRUSTED_ACT2_TRAJECTORY_BY_CAP):
        pytest.skip("v11.2 caches or pinned manifest not present")
    r_rec = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]["neon-solo-01-b"]["data"]
    ns_real = json.loads(ns_real_path.read_text(encoding="utf-8"))
    forged = json.loads(json.dumps(ns_real["runs"]["neon-solo-01-b"]))

    # Forge an internally self-consistent record with arbitrary D400 score, fake counters, fake daily_buildings & forged max cap!
    forged["series"]["400"] = 123_456_789
    forged["flat"] = 0
    forged["prev_cum_building_days"] = 0
    forged["last_day_buildings"] = 999_999_999
    forged["cum_building_days"] = 999_999_999
    forged["daily_buildings"] = [0] * 299 + [999_999_999]
    forged["max_building_days"] = 2_000_000_000
    forged["record_sha256"] = compute_act2_record_sha256(forged)

    ns_tampered_path = tmp_path / "ns_tampered.json"
    ns_tampered_path.write_text(
        json.dumps({"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": 500_000, "runs": {"neon-solo-01-b": forged}}),
        encoding="utf-8",
    )
    c4 = compute_c4_act2(
        [r_rec], runs_dir=RUNS_DIR,
        backfill_cache_path=DOCS_V112_DIR / "act2_backfill_cache.json",
        nostop_cache_path=ns_tampered_path,
        checkpoints_dir=CHECKPOINTS_DIR,
        run_missing_backfills=False,
    )
    pr = c4["per_run_act2"][0]
    assert pr["fixed_horizon_d400_score"] is None
    assert pr["nostop_prefix_verified"] is False
    assert pr["fixed_horizon_d400_termination"] == "nostop_malformed"
    assert c4["coverage_summary"]["malformed_runs_quarantined"] == 1
    assert c4["coverage_summary"]["total_u_d400"] == 1


def test_act2_checkpoint_rejects_open_day_wrong_horizon_and_wrong_source_identity(tmp_path: Path):
    """Verify open-day `today`, wrong horizon `days`, and wrong `(seats, seed, switches)` checkpoints are rejected & recovered (Sol R5 P0-3)."""
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    score_d90 = 0
    for d in range(1, 101):
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
        if d == 90:
            score_d90 = int(E.score(st))
    rdir = tmp_path / "ckpt-open-horizon-id"
    rdir.mkdir()
    state_s = _write_synthetic_run_sqlite(rdir / "run.sqlite", st, score_d90=score_d90)
    state_sha = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
    ext_sha = _extend_py_sha256(REPO_ROOT)
    d100_live = int(E.score(st))
    src_ident = (list(st["seats"]), str(st["seed"]), dict(st["switches"]))

    ckpt_dir = tmp_path / "ckpts"
    _, _, _, slim_ok = _act2_sim_worker((str(rdir), True, 1, str(ckpt_dir), ext_sha))
    ckpt_file = _checkpoint_path(ckpt_dir, rdir.name, True, 1)
    valid_ckpt = load_checkpoint_if_valid(
        ckpt_file, expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
        expected_extend_py_sha256=ext_sha, expected_stop_on_flat=True, expected_to=400,
        expected_d100_score=d100_live, expected_max_building_days=1, expected_source_identity=src_ident,
    )
    assert valid_ckpt is not None

    # Attack 1: Open-day snapshot containing `"today"`
    ckpt_open = json.loads(json.dumps(valid_ckpt))
    ckpt_open["state_snapshot"]["today"] = {}
    # Attack 2: Wrong horizon `days: 399` instead of `400`
    ckpt_horizon = json.loads(json.dumps(valid_ckpt))
    ckpt_horizon["state_snapshot"]["days"] = 399
    # Attack 3: Cross-run wrong seed `seed: "999"`
    ckpt_seed = json.loads(json.dumps(valid_ckpt))
    ckpt_seed["state_snapshot"]["seed"] = "999"
    # Attack 4: Cross-run wrong seats
    ckpt_seats = json.loads(json.dumps(valid_ckpt))
    ckpt_seats["state_snapshot"]["seats"] = ["Other-1"]
    ckpt_seats["state_snapshot"]["seat"] = {"Other-1": ckpt_seats["state_snapshot"]["seat"]["Agent-1"]}

    for bad_ckpt, expected_err in (
        (ckpt_open, "snapshot_day_not_closed"),
        (ckpt_horizon, "snapshot_horizon_mismatch"),
        (ckpt_seed, "snapshot_source_identity_mismatch"),
        (ckpt_seats, "snapshot_source_identity_mismatch"),
    ):
        bad_sha = save_checkpoint_atomic(ckpt_file, bad_ckpt)
        assert load_checkpoint_if_valid(
            ckpt_file, expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
            expected_extend_py_sha256=ext_sha, expected_stop_on_flat=True, expected_to=400,
            expected_d100_score=d100_live, expected_max_building_days=1, expected_source_identity=src_ident,
        ) is None
        with pytest.raises(ValueError, match=expected_err):
            simulate_act2_in_memory(st, to_days=400, stop_on_flat=True, max_building_days=1, resume_checkpoint=bad_ckpt)
        assert _verify_retained_checkpoint(
            {**slim_ok, "checkpoint_sha256": bad_sha},
            ckpt_dir, rdir.name,
            expected_state_sha256=state_sha, expected_rules_sha256=CANONICAL_RULES_SHA256,
            expected_extend_py_sha256=ext_sha, expected_d100_score=d100_live,
            expected_max_building_days=1, stop_on_flat=True, expected_source_identity=src_ident,
        ) is False
        # Worker must cleanly reject the corrupted checkpoint and recover exact Day-100 truth!
        _, _, _, slim_rec = _act2_sim_worker((str(rdir), True, 1, str(ckpt_dir), ext_sha))
        assert slim_rec["series"] == slim_ok["series"]
        assert slim_rec["daily_buildings"] == slim_ok["daily_buildings"]


def test_round5_p1_stats_c1_pareto_and_c4_d400_statuses(tmp_path: Path, monkeypatch):
    """Verify Round 5 P1 fixes: big-int overflow, negative bank member, partial-usage Pareto/ratio guards, and 4-way D400 status."""
    # 1. Big-int OverflowError guarded cleanly in safe_ratio / is_finite_number
    assert safe_ratio(10 ** 400, 3) is None
    assert safe_ratio(3, 10 ** 400) is None

    # 2. Negative bank member MUST return `nonpositive_value` even when pooled mean is positive!
    r_neg = matched_arithmetic_ratio({"1": [10.0]}, {"1": [-100.0, 200.0]}, ["1"])
    assert r_neg["status"] == "nonpositive_value"
    assert r_neg["ratio"] is None

    # 3. Partial-usage cell excluded from C1 Pareto frontiers & within-model output-token efficiency ratio guarded to None;
    #    Claude `base_input_only` row downgrades `token_convention_status` to `partial_claude_cache_breakdown`!
    def _mk_c1_run(name, model, backend, n, seed, score, out_tok, usage_cov=1.0, base_only=0):
        return {
            "run_name": name, "model": model, "backend": backend, "n": n, "seed": seed,
            "score": score, "per_agent": score / float(n),
            "integrity": {"codex_unverified_rows": 0, "codex_blank_pin_rows": 0, "unproved_attempts_with_roster_spans": 0},
            "resources": {
                "attempt_rows_total": 100, "recorded_dispatch_attempts": 100, "proved_ok_calls": 100,
                "unproved_or_error_calls": 0, "locally_blocked_unlaunched": 0, "interrupted_placeholders": 0,
                "committed_try_attempts": 100, "aborted_try_attempts": 0, "terminal_wake_attempts": 100,
                "lookup_step_attempts": 0, "missing_usage_attempts": int(round((1.0 - usage_cov) * 100)),
                "missing_cost_attempts": 0, "usage_coverage_rate": usage_cov, "cost_coverage_rate": 1.0,
                "cache_split_anomalies": 0, "codex_total_only_rows": 0, "claude_base_input_only_rows": base_only,
                "backend_retries_dist": {"0": 100},
                "all_uncached_complete": True, "all_openai_cached_complete": True, "all_openai_reasoning_complete": True,
                "recorded_all": {"total_input_tokens": 1000, "output_tokens": out_tok, "total_tokens": 1000 + out_tok},
                "recorded_committed": {"total_input_tokens": 1000, "output_tokens": out_tok, "total_tokens": 1000 + out_tok},
                "cli_list_price_estimate_usd_all": None, "cli_list_price_estimate_usd_committed": None,
                "billed_api_cost_usd_all": None, "billed_api_cost_usd_committed": None,
                "summed_receipt_seconds_all": 100.0, "summed_receipt_seconds_committed": 100.0,
            },
        }

    c1 = compute_c1_resources([
        _mk_c1_run("op-s1", "claude-opus-5-5@medium", "claude", 1, "1", 10_000, 1000, usage_cov=0.95, base_only=0),
        _mk_c1_run("op-n5-s1", "claude-opus-5-5@medium", "claude", 5, "1", 50_000, 2000, usage_cov=1.0, base_only=2),
    ], strict_prespecified_ids=False)
    op_solo_pr = next(x for x in c1["per_run_resources"] if x["run_name"] == "op-s1")
    op_n5_pr = next(x for x in c1["per_run_resources"] if x["run_name"] == "op-n5-s1")
    assert op_solo_pr["token_convention_status"] == "partial_usage_coverage"
    assert op_n5_pr["token_convention_status"] == "partial_claude_cache_breakdown"
    # Partial-usage solo cell MUST NOT enter full-usage Pareto frontiers!
    assert all(p["label"] != "claude-opus-5-5@medium N=1" for p in c1["observed_pareto_frontier_output_tokens_all_models"])
    assert all(p["label"] != "claude-opus-5-5@medium N=1" for p in c1["observed_pareto_frontier_total_tokens_non_agy"])
    eff_op5 = next(x for x in c1["within_model_efficiency_ratios"] if x["model"] == "claude-opus-5-5@medium" and x["n"] == 5)
    assert eff_op5["full_usage_coverage"] is False
    assert eff_op5["output_token_efficiency_ratio_vs_solo"] is None
    assert eff_op5["output_token_efficiency_status"] == "undefined_partial_usage_coverage"

    # 4. C4 d400_matched_synergy separates `outside_ratio_domain` vs `incomplete_or_malformed` vs `unbounded_cap`!
    from tools.v11_2 import act2 as act2_mod
    ext_sha = _extend_py_sha256(REPO_ROOT)
    runs_d4 = []
    cap_rec = None
    pinned_arch = dict(act2_mod.TRUSTED_ACT2_ARCHIVED_SERIES_SHA256)
    pinned_gen = dict(act2_mod.TRUSTED_ACT2_RUN_BINDINGS)
    pinned_cap = dict(act2_mod.TRUSTED_ACT2_TRAJECTORY_BY_CAP)
    for rname, n_seats, kind in (
        ("d4-solo", 1, "pos"),
        ("d4-sw-neg", 2, "neg"),
        ("d4-sw-bad", 3, "bad"),
        ("d4-sw-cap", 5, "cap"),
    ):
        st_d4 = E.new_state([f"Agent-{i}" for i in range(1, n_seats + 1)], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
        sc_d4, w_d4 = int(E.score(st_d4)), int(E.wealth(st_d4))
        rd = tmp_path / rname
        rd.mkdir()
        sha_d4 = hashlib.sha256(_write_synthetic_run_sqlite(
            rd / "run.sqlite", st_d4, score_d90=sc_d4 - 1_000, model="gpt-6.2-sol@medium"
        ).encode("utf-8")).hexdigest()
        pos_ser = {str(d): sc_d4 + (d - 100) * 100 for d in range(100, 401)}
        if kind == "pos":
            payload_pos = {"to": 400, "series": pos_ser}
            (rd / "machine_only.json").write_text(json.dumps(payload_pos), encoding="utf-8")
            pinned_arch[rname] = (sha_d4, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(payload_pos))
        elif kind == "neg":
            neg_ser = {str(d): sc_d4 + (d - 100) * 100 for d in range(100, 400)}
            neg_ser["400"] = -500  # D399-anchored classifier valid, D400 score negative!
            payload_neg = {"to": 400, "series": neg_ser}
            (rd / "machine_only.json").write_text(json.dumps(payload_neg), encoding="utf-8")
            pinned_arch[rname] = (sha_d4, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(payload_neg))
        elif kind == "bad":
            (rd / "machine_only.json").write_text(json.dumps({"series": pos_ser}), encoding="utf-8")  # missing `to`!
        elif kind == "cap":
            # Deterministic live simulation from authenticated live D100 SQLite with cap=1 -> verified `administrative_work_cap`!
            pass
        runs_d4.append({
            "run_name": rname, "model": "gpt-6.2-sol@medium", "n": n_seats, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_d4, "score": sc_d4, "n_buildings_d100": len(st_d4["buildings"]),
            "accounting": {"score_d90": sc_d4 - 1_000, "wealth_d100": w_d4},
        })
    monkeypatch.setattr(act2_mod, "TRUSTED_ACT2_ARCHIVED_SERIES_SHA256", pinned_arch)
    bf_p = tmp_path / "bf_d4.json"
    c4_d4 = compute_c4_act2(
        runs_d4, runs_dir=tmp_path,
        backfill_cache_path=bf_p, nostop_cache_path=tmp_path / "ns_d4.json",
        checkpoints_dir=tmp_path / "ck_d4", run_missing_backfills=True, max_building_days=1,
        strict_prespecified_ids=False,
    )
    by_n_d4 = {x["n"]: x for x in c4_d4["d400_matched_synergy"] if x["model"] == "gpt-6.2-sol@medium"}
    assert by_n_d4[2]["status"] == "outside_ratio_domain" and by_n_d4[2]["d400_ratio_matched"] is None
    assert by_n_d4[3]["status"] == "incomplete_or_malformed" and by_n_d4[3]["d400_ratio_matched"] is None
    assert by_n_d4[5]["status"] == "unbounded_cap" and by_n_d4[5]["d400_ratio_matched"] is None


# ---------------------------------------------------------------------------
# 8. Round 6/7 Trust-Root, Checkpoint-Pin Recovery & Edge-Case Tests
# ---------------------------------------------------------------------------

def test_warm_telemetry_tampering_rejected_and_reextracted_live(tmp_path: Path):
    """Verify tampered warm telemetry & swapped Act II source digests fail closed (Sol R6 P0-1 / Opus P1-1)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    ns_real_path = DOCS_V112_DIR / "act2_nostop_cache.json"
    if not (cache_path.exists() and ns_real_path.exists() and TRUSTED_TELEMETRY_BY_RUN and TRUSTED_ACT2_RUN_BINDINGS):
        pytest.skip("v11.2 caches or manifests not present")

    raw_cache = json.loads(cache_path.read_text(encoding="utf-8"))
    item_f = json.loads(json.dumps(raw_cache["runs"]["neon-solo-01-f"]))
    rec_f = item_f["data"]

    # 1. Genuine record authenticates cleanly against live head values & manifest
    assert _is_warm_telemetry_hit_authentic(
        item_f,
        run_name="neon-solo-01-f",
        sqlite_size=item_f["sqlite_size"],
        sqlite_mtime_ns=item_f["sqlite_mtime_ns"],
        live_model=rec_f["model"],
        live_state_sha=rec_f["day100_state_sha256"],
        live_rules_sha=rec_f["rules_sha256"],
        live_score=rec_f["score"],
        live_wealth=rec_f["wealth"],
        live_n=rec_f["n"],
        live_seed=str(rec_f["seed"]),
        live_buildings=rec_f["n_buildings_d100"],
    ) is True

    # 2. Tampering score & per_agent (even recomputing telemetry_sha256!) MUST be rejected!
    tampered_score = json.loads(json.dumps(item_f))
    tampered_score["data"]["score"] = 88_887
    tampered_score["data"]["per_agent"] = 88_887.0
    tampered_score["telemetry_sha256"] = compute_telemetry_record_sha256(tampered_score["data"])
    assert _is_warm_telemetry_hit_authentic(
        tampered_score,
        run_name="neon-solo-01-f",
        sqlite_size=item_f["sqlite_size"],
        sqlite_mtime_ns=item_f["sqlite_mtime_ns"],
        live_model=rec_f["model"],
        live_state_sha=rec_f["day100_state_sha256"],
        live_rules_sha=rec_f["rules_sha256"],
        live_score=rec_f["score"],
        live_wealth=rec_f["wealth"],
        live_n=rec_f["n"],
        live_seed=str(rec_f["seed"]),
        live_buildings=rec_f["n_buildings_d100"],
    ) is False

    # 3. Tampering a derived field (leaving live SQLite head score intact, recomputing telemetry_sha256!) MUST STILL fail manifest!
    tampered_derived = json.loads(json.dumps(item_f))
    tampered_derived["data"]["resources"]["missing_usage_attempts"] = 999
    tampered_derived["telemetry_sha256"] = compute_telemetry_record_sha256(tampered_derived["data"])
    assert _is_warm_telemetry_hit_authentic(
        tampered_derived,
        run_name="neon-solo-01-f",
        sqlite_size=item_f["sqlite_size"],
        sqlite_mtime_ns=item_f["sqlite_mtime_ns"],
        live_model=rec_f["model"],
        live_state_sha=rec_f["day100_state_sha256"],
        live_rules_sha=rec_f["rules_sha256"],
        live_score=rec_f["score"],
        live_wealth=rec_f["wealth"],
        live_n=rec_f["n"],
        live_seed=str(rec_f["seed"]),
        live_buildings=rec_f["n_buildings_d100"],
    ) is False

    # 4. Live end-to-end load_corpus_telemetry on a 1-run temp archive re-extracts true score when cache is tampered!
    src_db = RUNS_DIR / "neon-solo-01-f" / "run.sqlite"
    if src_db.exists():
        mini_runs = tmp_path / "mini_runs"
        (mini_runs / "neon-solo-01-f").mkdir(parents=True)
        dst_db = mini_runs / "neon-solo-01-f" / "run.sqlite"
        shutil.copy2(src_db, dst_db)
        st_dst = dst_db.stat()
        tampered_score["sqlite_size"] = st_dst.st_size
        tampered_score["sqlite_mtime_ns"] = st_dst.st_mtime_ns
        mini_cache = tmp_path / "mini_cache.json"
        mini_cache.write_text(
            json.dumps({"extractor_version": raw_cache["extractor_version"], "runs": {"neon-solo-01-f": tampered_score}}),
            encoding="utf-8",
        )
        loaded = load_corpus_telemetry(mini_runs, cache_path=mini_cache)
        assert loaded["census"]["cache_hits"] == 0
        assert loaded["census"]["cache_misses"] == 1
        assert loaded["runs"][0]["score"] == rec_f["score"]

    # 5. Swapping BOTH run record day100_state_sha256 AND act2_nostop_cache source_state_sha256 to an unpinned hash
    #    MUST STILL quarantine `neon-solo-01-b` even WITHOUT run.sqlite!
    rec_b = json.loads(json.dumps(raw_cache["runs"]["neon-solo-01-b"]["data"]))
    rec_b["day100_state_sha256"] = "f" * 64
    ns_real = json.loads(ns_real_path.read_text(encoding="utf-8"))
    forged_b = json.loads(json.dumps(ns_real["runs"]["neon-solo-01-b"]))
    forged_b["source_state_sha256"] = "f" * 64
    forged_b["series"]["400"] = 123_456_789
    forged_b["flat"] = 0
    forged_b["record_sha256"] = compute_act2_record_sha256(forged_b)
    ns_tmp = tmp_path / "ns_swapped.json"
    ns_tmp.write_text(
        json.dumps({"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": 500_000, "runs": {"neon-solo-01-b": forged_b}}),
        encoding="utf-8",
    )
    src_mo_b = RUNS_DIR / "neon-solo-01-b" / "machine_only.json"
    if src_mo_b.exists():
        for test_runs_dir in (RUNS_DIR, tmp_path / "no_sqlite_runs"):
            if test_runs_dir != RUNS_DIR:
                (test_runs_dir / "neon-solo-01-b").mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_mo_b, test_runs_dir / "neon-solo-01-b" / "machine_only.json")
            c4_swap = compute_c4_act2(
                [rec_b], runs_dir=test_runs_dir,
                backfill_cache_path=DOCS_V112_DIR / "act2_backfill_cache.json",
                nostop_cache_path=ns_tmp,
                checkpoints_dir=CHECKPOINTS_DIR,
                run_missing_backfills=False,
            )
            pr_b = c4_swap["per_run_act2"][0]
            assert pr_b["fixed_horizon_d400_score"] is None
            assert c4_swap["coverage_summary"]["malformed_runs_quarantined"] == 1
            if test_runs_dir == RUNS_DIR:
                assert pr_b["nostop_prefix_verified"] is False
                assert pr_b["fixed_horizon_d400_termination"] == "nostop_malformed"
                assert pr_b["binding_evidence"] == "live_sqlite_head"
            else:
                # Default require_live_sqlite_for_frozen=True rejects missing SQLite immediately!
                assert pr_b["stop_termination_status"] == "archived_malformed"
                assert pr_b["malformed_reason"] == "missing_live_sqlite_for_frozen_run"
                assert pr_b["binding_evidence"] == "missing_live_sqlite"
                # Even with require_live_sqlite_for_frozen=False, swapped day100_state_sha256 STILL fails pin check!
                c4_nosql = compute_c4_act2(
                    [rec_b], runs_dir=test_runs_dir,
                    backfill_cache_path=DOCS_V112_DIR / "act2_backfill_cache.json",
                    nostop_cache_path=ns_tmp,
                    checkpoints_dir=CHECKPOINTS_DIR,
                    run_missing_backfills=False,
                    require_live_sqlite_for_frozen=False,
                )
                pr_ns = c4_nosql["per_run_act2"][0]
                assert pr_ns["stop_termination_status"] == "archived_malformed"
                assert pr_ns["malformed_reason"] == "archived_source_binding_mismatch"
                assert pr_ns["binding_evidence"] == "caller_supplied_no_sqlite"


def test_act2_recovery_enabled_rejects_tampered_checkpoint_and_recovers_exact_truth(tmp_path: Path, monkeypatch):
    """Verify recovery-enabled C4 rejects an altered pinned checkpoint & recomputes exact truth (Sol R6 P0-2)."""
    import gzip

    # 1. Static check on real `astra-solo-01-e` checkpoint: altering ONLY series["110"] += 500_000 (keeping terminal snapshot!)
    real_ckpt = _checkpoint_path(CHECKPOINTS_DIR, "astra-solo-01-e", True)
    if real_ckpt.exists() and TRUSTED_ACT2_TRAJECTORY_BY_CAP:
        with gzip.open(real_ckpt, "rb") as gz:
            ck_e = json.loads(gz.read().decode("utf-8"))
        ck_e["series"]["110"] = int(ck_e["series"]["110"]) + 500_000
        ck_e["trajectory_sha256"] = compute_act2_trajectory_sha256(ck_e)
        ck_e["record_sha256"] = compute_act2_checkpoint_record_sha256(ck_e)
        tampered_ckpt = tmp_path / "astra-solo-01-e.stop.ckpt.json.gz"
        save_checkpoint_atomic(tampered_ckpt, ck_e)
        assert load_checkpoint_if_valid(
            tampered_ckpt,
            expected_state_sha256=ck_e["source_state_sha256"],
            expected_rules_sha256=ck_e["rules_sha256"],
            expected_extend_py_sha256=ck_e["extend_py_sha256"],
            expected_stop_on_flat=True,
            expected_to=400,
            expected_d100_score=int(ck_e["series"]["100"]),
            expected_max_building_days=500_000,
            run_name="astra-solo-01-e",
        ) is None

    # 2. Full end-to-end recovery-enabled (`run_missing_backfills=True`) regression test through D111 (mirrors Sol R6 P0-2)!
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    bot = B.StewardCastle("Agent-1")
    score_d90 = 0
    for d in range(1, 101):
        opened = E.open_day(st)
        rep = {}
        if "Agent-1" in opened["today"]["awake"]:
            bot.observe(opened, ())
            rep["Agent-1"] = bot.decide(opened)
        st, _ = E.resolve_day(opened, rep)
        if d == 90:
            score_d90 = int(E.score(st))
    rdir = tmp_path / "recov-pin-run"
    rdir.mkdir()
    state_s = _write_synthetic_run_sqlite(rdir / "run.sqlite", st, score_d90=score_d90)
    state_sha = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
    ext_sha = _extend_py_sha256(REPO_ROOT)
    work_d111 = simulate_act2_in_memory(st, to_days=111, stop_on_flat=False, max_building_days=10_000_000)["cum_building_days"]
    ckpt_dir = tmp_path / "ckpts"
    _, _, _, true_slim = _act2_sim_worker((str(rdir), True, work_d111, str(ckpt_dir), ext_sha))
    assert true_slim["termination_status"] == "administrative_work_cap" and true_slim["last_day"] == 111
    true_traj_sha = compute_act2_trajectory_sha256(true_slim)
    true_d110 = int(true_slim["series"]["110"])

    monkeypatch.setitem(TRUSTED_ACT2_TRAJECTORY_BY_CAP, (state_sha, True, work_d111), true_traj_sha)

    cp = _checkpoint_path(ckpt_dir, rdir.name, True, work_d111)
    with gzip.open(cp, "rb") as gz:
        ck = json.loads(gz.read().decode("utf-8"))
    ck["series"]["110"] = true_d110 + 500_000
    flat_s = 0
    for d in range(101, ck["last_day"] + 1):
        pv, cv = ck["series"][str(d - 1)], ck["series"][str(d)]
        flat_s = (flat_s + 1) if (pv > 0 and cv < pv * 1.001) else 0
    ck["flat"] = flat_s
    ck["trajectory_sha256"] = compute_act2_trajectory_sha256(ck)
    ck["record_sha256"] = compute_act2_checkpoint_record_sha256(ck)
    save_checkpoint_atomic(cp, ck)

    bf_path = tmp_path / "bf.json"
    bf_path.write_text(
        json.dumps({"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": work_d111, "runs": {rdir.name: true_slim}}),
        encoding="utf-8",
    )
    fake_run = [{
        "run_name": rdir.name, "model": "gpt-6.2-astra@medium", "n": 1, "seed": "1",
        "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
        "day100_state_sha256": state_sha, "score": int(E.score(st)), "n_buildings_d100": len(st["buildings"]),
        "accounting": {"score_d90": score_d90, "wealth_d100": int(E.wealth(st))},
    }]
    c4_rec = compute_c4_act2(
        fake_run, runs_dir=tmp_path,
        backfill_cache_path=bf_path, nostop_cache_path=tmp_path / "ns.json",
        checkpoints_dir=ckpt_dir, max_building_days=work_d111,
        run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_rec["coverage_summary"]["malformed_runs_quarantined"] == 0
    rebuilt_bf = json.loads(bf_path.read_text(encoding="utf-8"))["runs"][rdir.name]
    assert rebuilt_bf["series"]["110"] == true_d110
    assert c4_rec["per_run_act2"][0]["has_resume_snapshot"] is True
    assert c4_rec["per_run_act2"][0]["gain_d100_d110"] == true_d110 - int(E.score(st))


def test_act2_direct_resume_canonical_state_binding_and_record_checkpoint_link(tmp_path: Path):
    """Verify direct resume checks full source_state_canonical_sha256 & record_sha256 binds checkpoint link (Opus R6 P1-2/P1-7)."""
    st = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    for _ in range(100):
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
    part = simulate_act2_in_memory(st, to_days=110, stop_on_flat=False, max_building_days=1)

    st_diff = json.loads(json.dumps(st))
    st_diff["seat"]["Agent-1"]["flags"] = {"different_flag": True}
    assert E.score(st_diff) == E.score(st)
    with pytest.raises(ValueError, match="source_state_canonical_sha256_mismatch"):
        simulate_act2_in_memory(st_diff, to_days=110, stop_on_flat=False, max_building_days=100, resume_checkpoint=part)

    ext_sha = _extend_py_sha256(REPO_ROOT)
    rec = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "source_state_sha256": "a" * 64,
        "rules_sha256": CANONICAL_RULES_SHA256,
        "extend_py_sha256": ext_sha,
        "stop_on_flat": True, "to": 400, "last_day": 101, "flat": 0,
        "max_building_days": 1, "prev_cum_building_days": 0, "last_day_buildings": 1, "cum_building_days": 1,
        "daily_buildings": [1], "termination_status": "administrative_work_cap",
        "series": {"100": 10_000, "101": 10_500},
        "has_resume_snapshot": True, "checkpoint_sha256": "1" * 64,
    }
    rec["record_sha256"] = compute_act2_record_sha256(rec)
    assert _cache_entry_valid(
        rec, expected_max_building_days=1, expected_state_sha256="a" * 64,
        expected_rules_sha256=CANONICAL_RULES_SHA256, expected_extend_py_sha256=ext_sha,
        expected_stop_on_flat=True, expected_d100_score=10_000,
    ) is True
    assert _cache_entry_valid(
        {**rec, "checkpoint_sha256": "2" * 64}, expected_max_building_days=1, expected_state_sha256="a" * 64,
        expected_rules_sha256=CANONICAL_RULES_SHA256, expected_extend_py_sha256=ext_sha,
        expected_stop_on_flat=True, expected_d100_score=10_000,
    ) is False


def test_pillar_a_rejects_fractional_score_and_c1_c4_strict_frozen_membership(tmp_path: Path):
    """Verify fractional score rejected before Tier 1, unknown C1 coverage guarded, and strict frozen C1/C4 membership (Sol R6 P1-1/P1-2)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    if not (cache_path.exists() and RESULTS_JSON.exists()):
        pytest.skip("v11.2 caches/results not present")
    all_runs = [item["data"] for item in json.loads(cache_path.read_text(encoding="utf-8"))["runs"].values()]
    controls = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))["controls"]

    runs_frac = json.loads(json.dumps(all_runs))
    for r in runs_frac:
        if r["run_name"] == "neon-solo-01-a":
            r["score"] = float(r["score"]) + 0.75
            r["per_agent"] = float(r["score"])
    pa_frac = compute_pillar_a(runs_frac, controls)
    neon_t1 = next(
        p for p in pa_frac["paired_5x_solo_vs_shared_n5"]
        if p["model"] == "gemini-4-neon-medium@medium" and str(p["seed"]) == "1"
    )
    assert neon_t1["status"] == "incomplete_or_invalid_bank"
    assert neon_t1["raw_ratio"] is None

    runs_none_cov = json.loads(json.dumps(all_runs))
    for r in runs_none_cov:
        if r["run_name"] == "sol-solo-01-a":
            r["resources"]["usage_coverage_rate"] = None
    c1_nc = compute_c1_resources(runs_none_cov)
    sol2_eff = next(x for x in c1_nc["within_model_efficiency_ratios"] if x["model"] == "gpt-6.2-sol@medium" and x["n"] == 2)
    assert sol2_eff["full_usage_coverage"] is False
    assert sol2_eff["output_token_efficiency_ratio_vs_solo"] is None
    assert sol2_eff["output_token_efficiency_status"] == "undefined_unknown_usage_coverage"

    neon_n20_02 = next(x for x in c1_nc["per_run_resources"] if x["run_name"] == "neon-castle-n20-02")
    assert neon_n20_02["token_convention_status"] == "bracketed_unverified_thinking_partial_usage"
    assert neon_n20_02["full_usage_coverage"] is False

    runs_bad_seed = json.loads(json.dumps(all_runs))
    for r in runs_bad_seed:
        if r["run_name"] == "sol-castle-n2-01":
            r["seed"] = "2"
    c1_bs = compute_c1_resources(runs_bad_seed)
    sol2_bs = next(x for x in c1_bs["within_model_efficiency_ratios"] if x["model"] == "gpt-6.2-sol@medium" and x["n"] == 2)
    assert sol2_bs["bank_status"] == "incomplete_bank"
    assert sol2_bs["output_token_efficiency_ratio_vs_solo"] is None


def test_act2_ecmascript_trim_whitespace_boundary_and_fig6_partial_omission(tmp_path: Path):
    """Verify exact ECMAScript trim() parity on U+FEFF & U+001C and accurate Fig 6 partial-omission labels (Sol R6 P1-3/P1-4)."""
    base = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    ser_bom = {"\ufeff100": base["100"], **{k: v for k, v in base.items() if k != "100"}}
    cls_bom = classify_afterlife_viewer_parity({"to": 400, "series": ser_bom}, expected_d100_score=10_000)
    assert cls_bom["valid"] is True and cls_bom["regime"] == "linear"

    ser_fs = {"\x1c100": base["100"], **{k: v for k, v in base.items() if k != "100"}}
    cls_fs = classify_afterlife_viewer_parity({"to": 400, "series": ser_fs}, expected_d100_score=10_000)
    assert cls_fs["valid"] is False and cls_fs["malformed_reason"] == "invalid_day_key"

    if RESULTS_JSON.exists():
        res_mod = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
        for row in res_mod["pillar_c"]["c4_act2"]["d400_matched_synergy"]:
            if row["model"] == "gpt-6.2-sol@medium" and row["n"] == 20:
                row["status"] = "incomplete_or_malformed"
                row["d400_ratio_matched"] = None
        out_png = fig6_act2_persistence_and_seam(res_mod, tmp_path)
        assert out_png.exists() and out_png.stat().st_size > 10_000


# ---------------------------------------------------------------------------
# 9. Round 7/8 Complete Trust-Root Pinning & Edge-Case Regression Tests
# ---------------------------------------------------------------------------

def test_cold_telemetry_pin_enforcement_and_frozen_census(tmp_path: Path, monkeypatch):
    """Verify cold telemetry extraction pins BOTH single-worker & parallel paths and enforces frozen census (Sol R7 P0-1 / Opus R7 P1-1/2)."""
    src_a = RUNS_DIR / "neon-solo-01-f" / "run.sqlite"
    src_b = RUNS_DIR / "neon-solo-01-a" / "run.sqlite"
    if not (src_a.exists() and src_b.exists() and TRUSTED_TELEMETRY_BY_RUN):
        pytest.skip("Required archive runs or telemetry manifest not present")

    # 1. Single-worker cold extraction (1 run) with a tampered pin MUST raise RuntimeError BEFORE writing cache!
    mini1 = tmp_path / "cold1"
    (mini1 / "neon-solo-01-f").mkdir(parents=True)
    shutil.copy2(src_a, mini1 / "neon-solo-01-f" / "run.sqlite")
    cache1 = tmp_path / "cold1_cache.json"
    pin_key_f = next(k for k in TRUSTED_TELEMETRY_BY_RUN if k[0] == "neon-solo-01-f")
    monkeypatch.setitem(TRUSTED_TELEMETRY_BY_RUN, pin_key_f, "0" * 64)
    with pytest.raises(RuntimeError, match="Cold telemetry digest mismatch"):
        load_corpus_telemetry(mini1, cache_path=cache1, rebuild_cache=True)
    assert not cache1.exists()

    # 2. Parallel cold extraction (2 runs via ProcessPoolExecutor) with a tampered pin MUST ALSO raise BEFORE writing cache!
    mini2 = tmp_path / "cold2"
    (mini2 / "neon-solo-01-f").mkdir(parents=True)
    (mini2 / "neon-solo-01-a").mkdir(parents=True)
    shutil.copy2(src_a, mini2 / "neon-solo-01-f" / "run.sqlite")
    shutil.copy2(src_b, mini2 / "neon-solo-01-a" / "run.sqlite")
    cache2 = tmp_path / "cold2_cache.json"
    with pytest.raises(RuntimeError, match="Cold telemetry digest mismatch"):
        load_corpus_telemetry(mini2, cache_path=cache2, rebuild_cache=True)
    assert not cache2.exists()

    # 3. Restore pin & verify frozen census guard (`require_frozen_census=True`) rejects incomplete subset!
    monkeypatch.undo()
    with pytest.raises(RuntimeError, match="Frozen 153->148\\+5 corpus census mismatch"):
        load_corpus_telemetry(mini1, cache_path=tmp_path / "census_cache.json", require_frozen_census=True)


def test_archived_act2_pin_and_frozen_source_kind_enforcement(tmp_path: Path, monkeypatch):
    """Verify tampered archived machine_only.json, dropped archive on generated run, & missing snapshot pin fail closed (Sol R7 P0-2/P1-3)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    sol_mo = RUNS_DIR / "sol-castle-01" / "machine_only.json"
    sol_db = RUNS_DIR / "sol-castle-01" / "run.sqlite"
    opus_db = RUNS_DIR / "opus-castle-n3-01" / "run.sqlite"
    if not (cache_path.exists() and sol_mo.exists() and sol_db.exists() and opus_db.exists()):
        pytest.skip("Required archive runs or caches not present")

    cached_runs = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    sol_rec = cached_runs["sol-castle-01"]["data"]
    opus_rec = cached_runs["opus-castle-n3-01"]["data"]

    # 1. Exact Sol R7 P0-2 probe: edit sol-castle-01/machine_only.json series["400"] (+1,000,000), run with backfills ENABLED!
    tampered_runs = tmp_path / "runs_tampered"
    (tampered_runs / "sol-castle-01").mkdir(parents=True)
    shutil.copy2(sol_db, tampered_runs / "sol-castle-01" / "run.sqlite")
    mo_data = json.loads(sol_mo.read_text(encoding="utf-8"))
    mo_data["series"]["400"] = int(mo_data["series"]["400"]) + 1_000_000
    (tampered_runs / "sol-castle-01" / "machine_only.json").write_text(json.dumps(mo_data), encoding="utf-8")

    c4_tamper = compute_c4_act2(
        [sol_rec], runs_dir=tampered_runs,
        backfill_cache_path=tmp_path / "bf1.json", nostop_cache_path=tmp_path / "ns1.json",
        checkpoints_dir=tmp_path / "ck1", run_missing_backfills=True, strict_prespecified_ids=False,
    )
    pr_sol = c4_tamper["per_run_act2"][0]
    assert pr_sol["stop_termination_status"] == "archived_malformed"
    assert pr_sol["malformed_reason"] == "archived_payload_pin_mismatch"
    assert pr_sol["fixed_horizon_d400_score"] is None
    assert pr_sol["seam_slope_ratio"] is None
    assert c4_tamper["coverage_summary"]["malformed_runs_quarantined"] == 1

    # 2. Dropping an unexpected `machine_only.json` onto frozen generated run `opus-castle-n3-01` MUST quarantine (never bypass pin)!
    #    Use isolated tmp_path copies of caches/checkpoints so tests never hand canonical artifact paths with backfills enabled (Opus R8 P1-5)!
    (tampered_runs / "opus-castle-n3-01").mkdir(parents=True)
    shutil.copy2(opus_db, tampered_runs / "opus-castle-n3-01" / "run.sqlite")
    fake_ser = {str(d): int(opus_rec["score"]) + (d - 100) * 500 for d in range(100, 401)}
    (tampered_runs / "opus-castle-n3-01" / "machine_only.json").write_text(
        json.dumps({"to": 400, "series": fake_ser}), encoding="utf-8"
    )
    bf_copy = tmp_path / "bf_copy.json"
    ns_copy = tmp_path / "ns_copy.json"
    shutil.copy2(DOCS_V112_DIR / "act2_backfill_cache.json", bf_copy)
    shutil.copy2(DOCS_V112_DIR / "act2_nostop_cache.json", ns_copy)
    c4_drop = compute_c4_act2(
        [opus_rec], runs_dir=tampered_runs,
        backfill_cache_path=bf_copy,
        nostop_cache_path=ns_copy,
        checkpoints_dir=tmp_path / "ck_copy", run_missing_backfills=True, strict_prespecified_ids=False,
    )
    pr_opus = c4_drop["per_run_act2"][0]
    assert pr_opus["stop_termination_status"] == "archived_malformed"
    assert pr_opus["malformed_reason"] == "unexpected_archive_file_for_generated_run"
    assert pr_opus["fixed_horizon_d400_score"] is None
    assert c4_drop["coverage_summary"]["malformed_runs_quarantined"] == 1

    # 3. Missing snapshot pin in TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256 for a frozen capped run fails `_check_act2_pin` (Sol R7 P1-3)!
    astra_st, astra_r = TRUSTED_ACT2_RUN_BINDINGS[("astra-solo-01-e", True)]
    astra_traj = TRUSTED_ACT2_TRAJECTORY_BY_CAP[(astra_st, True, 500_000)]
    monkeypatch.delitem(TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256, (astra_st, True, 500_000))
    pin_ok, pin_err = _check_act2_pin(
        run_name="astra-solo-01-e",
        state_sha=astra_st,
        rules_sha=astra_r,
        stop_on_flat=True,
        expected_max_building_days=500_000,
        term="administrative_work_cap",
        traj_sha=astra_traj,
        snapshot_sha="a" * 64,
    )
    assert pin_ok is False and pin_err == "missing_frozen_checkpoint_snapshot_pin"


def test_steward_castle_cache_tampering_rejected_and_recomputed(tmp_path: Path):
    """Verify tampering cached `StewardCastle` scores under intact metadata is rejected & recomputed cleanly (Sol R7 P0-3)."""
    ctrl_cache_src = DOCS_V112_DIR / "steward_castle_cache.json"
    if not ctrl_cache_src.exists():
        pytest.skip("steward_castle_cache.json not present")
    raw_ctrl = json.loads(ctrl_cache_src.read_text(encoding="utf-8"))
    true_n2_s1 = int(raw_ctrl["runs"]["n2_s1"]["score"])

    # Double cached N=2 seed=1 score & per_agent while keeping rules_sha256, bots_py_sha256, and days intact!
    tampered = json.loads(json.dumps(raw_ctrl))
    tampered["runs"]["n2_s1"]["score"] = true_n2_s1 * 2
    tampered["runs"]["n2_s1"]["per_agent"] = (true_n2_s1 * 2) / 2.0
    # Also tamper an unrelated sibling key `n5_s2` to verify cache sanitization drops it on rewrite!
    tampered["runs"]["n5_s2"]["score"] = int(tampered["runs"]["n5_s2"]["score"]) * 2
    tampered["runs"]["n5_s2"]["per_agent"] = float(tampered["runs"]["n5_s2"]["score"]) / 5.0

    tmp_cache = tmp_path / "steward_tampered.json"
    tmp_cache.write_text(json.dumps(tampered), encoding="utf-8")

    out = run_control_sweep(sizes=(1, 2), matched_seeds=("1",), extended_seeds=("1",), days=100, cache_path=tmp_cache)
    recomputed_n2 = next(r for r in out["runs"] if r["n"] == 2 and str(r["seed"]) == "1")
    assert recomputed_n2["score"] == true_n2_s1
    assert compute_control_record_sha256(recomputed_n2) == TRUSTED_STEWARD_CASTLE_BY_KEY[(2, "1", 100)]

    # Verify rewritten cache restored `n2_s1` AND sanitized out the tampered sibling `n5_s2`!
    rewritten = json.loads(tmp_cache.read_text(encoding="utf-8"))
    assert rewritten["bots_py_sha256"] == TRUSTED_BOTS_PY_SHA256
    assert rewritten["runs"]["n2_s1"]["score"] == true_n2_s1
    assert "n5_s2" not in rewritten["runs"]


def test_act2_viewer_parity_target_override_100_huge_key_and_astra_singleton_caption():
    """Verify `expected_target_day=100` parity, 4500-digit key safety, fractional score guard, & §5.4 Astra 3/5 caption (Sol R7 P1-1/2)."""
    # 1. `expected_target_day=100` (invalid <=100 override) MUST be ignored everywhere (matching brand.ts:225-230,288-289)!
    short_growing = {str(d): 10_000 + (d - 100) * 500 for d in range(100, 121)}
    cls_t100 = classify_afterlife_viewer_parity({"to": 400, "series": short_growing}, expected_target_day=100)
    assert cls_t100["malformed_reason"] is None  # NOT "truncated_before_protocol_target"!
    assert cls_t100["valid"] is True and cls_t100["regime"] == "incomplete"

    # 2. 4,500-digit day key MUST return clean invalid_day_key (NEVER raise ValueError: Exceeds the limit 4300 digits)!
    huge_key = "1" * 4500
    cls_huge = classify_afterlife_viewer_parity({"to": 400, "series": {"100": 1000, huge_key: 1001}})
    assert cls_huge["valid"] is False and cls_huge["malformed_reason"] == "invalid_day_key"
    ok_huge, err_huge, _, _ = _validate_series_structure({"100": 1000, huge_key: 1001}, strict_generated=True)
    assert ok_huge is False and err_huge == "invalid_day_key"

    # 3. Pillar A `extra_seed_dispersion` & `all_models_scaling` reject fractional scores (Opus R7 P1-6)!
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    if cache_path.exists() and RESULTS_JSON.exists():
        all_runs = [item["data"] for item in json.loads(cache_path.read_text(encoding="utf-8"))["runs"].values()]
        controls = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))["controls"]
        runs_frac_h = json.loads(json.dumps(all_runs))
        for r in runs_frac_h:
            if r["run_name"] == "hydrogen-castle-n5-03":
                r["score"] = float(r["score"]) + 0.5
        pa_fh = compute_pillar_a(runs_frac_h, controls)
        h5_disp = next(
            d for d in pa_fh["extra_seed_swarm_dispersion"]
            if d["model"] == "gemini-4-hydrogen-medium@medium" and d["n"] == 5
        )
        assert h5_disp["per_seed_per_agent"]["3"] is None
        assert h5_disp["mean_per_agent"] is None
        h5_all = next(
            d for d in pa_fh["all_models_scaling_summary"]
            if d["model"] == "gemini-4-hydrogen-medium@medium" and d["n"] == 5
        )
        assert h5_all["mean_total_score"] is None
        assert h5_all["mean_per_agent"] is None

        # 4. Report §5.4 caption distinguishes Astra N in {3,5,10} (7/10 solos) from Astra N=20 (3/5 solos) (Sol R7 P1-1)!
        res_live = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
        rendered = render_report(res_live)
        assert "GPT-6.2 Astra `N ∈ {3, 5, 10}` (seeds `{1, 2}`) have `u_d400 = 0` on the swarm side while `7 / 10` matched solos hit the administrative work cap" in rendered
        assert "GPT-6.2 Astra `N = 20` (seed `1`) has `u_d400 = 0` on the swarm side while `3 / 5` matched solos hit the administrative work cap" in rendered


# ---------------------------------------------------------------------------
# 10. Round 8/9 Cross-Python Determinism, Exclusion-Ledger Pinning & P1 Parity
# ---------------------------------------------------------------------------

def test_round8_cold_multi_agent_hashseed_invariance_and_excluded_census_substitution(tmp_path: Path, monkeypatch):
    """Verify multi-agent cold telemetry is hash-seed/Python-3.11-invariant & excluded-ledger substitution fails closed (Sol R8 P0-1/2)."""
    import os
    import sys

    opus_n10_db = RUNS_DIR / "opus-castle-n10-02" / "run.sqlite"
    solo_db = RUNS_DIR / "neon-solo-01-f" / "run.sqlite"
    smoke_db = RUNS_DIR / "inkling-castle-smoke-01" / "run.sqlite"
    if not (opus_n10_db.exists() and solo_db.exists() and smoke_db.exists()):
        pytest.skip("Required archive fixtures not present")

    # 1. Exact Sol R8 P0-1 fixture (`opus-castle-n10-02`): cold extraction across distinct PYTHONHASHSEEDs
    #    MUST produce identical full-record SHA-256 matching TRUSTED_TELEMETRY_BY_RUN!
    pin_key_opus = next(k for k in TRUSTED_TELEMETRY_BY_RUN if k[0] == "opus-castle-n10-02")
    expected_sha = TRUSTED_TELEMETRY_BY_RUN[pin_key_opus]
    opus_run_dir_str = str(RUNS_DIR / "opus-castle-n10-02")
    for hs in ("1", "999"):
        env = {
            **os.environ,
            "PYTHONHASHSEED": hs,
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONPATH": (
                f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}"
                if os.environ.get("PYTHONPATH")
                else str(REPO_ROOT)
            ),
        }
        got = subprocess.check_output(
            [
                sys.executable, "-c",
                "import sys; from pathlib import Path; "
                "from tools.v11_2.provenance import extract_run_telemetry, compute_telemetry_record_sha256; "
                "r = extract_run_telemetry(Path(sys.argv[1])); "
                "print(compute_telemetry_record_sha256(r))",
                opus_run_dir_str,
            ],
            env=env, text=True,
        ).strip()
        assert got == expected_sha, f"opus-castle-n10-02 diverged under PYTHONHASHSEED={hs}"

    # 2. Exact Sol R8 P0-2 probe: count-preserving substitution in the frozen excluded ledger MUST fail BEFORE cache write!
    monkeypatch.setattr(prov_mod, "FROZEN_CORPUS_RUN_NAMES", frozenset({"neon-solo-01-f"}))
    monkeypatch.setattr(
        prov_mod, "FROZEN_EXCLUDED_RUNS",
        {"inkling-castle-smoke-01": FROZEN_EXCLUDED_RUNS["inkling-castle-smoke-01"]},
    )
    sub_runs = tmp_path / "sub_runs"
    (sub_runs / "neon-solo-01-f").mkdir(parents=True)
    (sub_runs / "inkling-castle-smoke-substitute").mkdir(parents=True)
    shutil.copy2(solo_db, sub_runs / "neon-solo-01-f" / "run.sqlite")
    shutil.copy2(smoke_db, sub_runs / "inkling-castle-smoke-substitute" / "run.sqlite")
    sub_cache = tmp_path / "sub_cache.json"
    with pytest.raises(RuntimeError, match="unexpected_excluded=\\['inkling-castle-smoke-substitute'\\]"):
        load_corpus_telemetry(sub_runs, cache_path=sub_cache, require_frozen_census=True)
    assert not sub_cache.exists()

    # Genuine excluded identity passes frozen census cleanly!
    (sub_runs / "inkling-castle-smoke-substitute").rename(sub_runs / "inkling-castle-smoke-01")
    ok_res = load_corpus_telemetry(sub_runs, cache_path=sub_cache, require_frozen_census=True)
    assert len(ok_res["runs"]) == 1
    assert ok_res["excluded_runs"][0]["run_name"] == "inkling-castle-smoke-01"


def test_round8_standalone_c4_live_sqlite_guard_control_malformed_and_js_16digit_key(tmp_path: Path):
    """Verify standalone C4 live-SQLite requirement, malformed control-cache recovery, and JS 16-digit key parity (Sol R8 P1-2/4/5)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    sol_mo = RUNS_DIR / "sol-castle-01" / "machine_only.json"
    ctrl_cache_src = DOCS_V112_DIR / "steward_castle_cache.json"
    if not (cache_path.exists() and sol_mo.exists() and ctrl_cache_src.exists()):
        pytest.skip("Required v11.2 caches or sol-castle-01 archive not present")

    # 1. Sol R8 P1-2: standalone C4 without run.sqlite quarantines frozen run by default & labels explicit no-SQLite fallback!
    sol_rec = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]["sol-castle-01"]["data"]
    nosql_dir = tmp_path / "nosql_runs"
    (nosql_dir / "sol-castle-01").mkdir(parents=True)
    shutil.copy2(sol_mo, nosql_dir / "sol-castle-01" / "machine_only.json")

    c4_default = compute_c4_act2(
        [sol_rec], runs_dir=nosql_dir,
        backfill_cache_path=tmp_path / "bf.json", nostop_cache_path=tmp_path / "ns.json",
        checkpoints_dir=tmp_path / "ck", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_def = c4_default["per_run_act2"][0]
    assert pr_def["stop_termination_status"] == "archived_malformed"
    assert pr_def["malformed_reason"] == "missing_live_sqlite_for_frozen_run"
    assert pr_def["binding_evidence"] == "missing_live_sqlite"
    assert pr_def["fixed_horizon_d400_score"] is None
    assert pr_def["seam_slope_ratio"] is None

    c4_optout = compute_c4_act2(
        [sol_rec], runs_dir=nosql_dir,
        backfill_cache_path=tmp_path / "bf.json", nostop_cache_path=tmp_path / "ns.json",
        checkpoints_dir=tmp_path / "ck", run_missing_backfills=False, strict_prespecified_ids=False,
        require_live_sqlite_for_frozen=False,
    )
    pr_opt = c4_optout["per_run_act2"][0]
    assert pr_opt["stop_termination_status"] == "completed_d400"
    assert pr_opt["binding_evidence"] == "caller_supplied_no_sqlite"

    # 2. Sol R8 P1-4: non-mapping `accounting: ["bad"]` in steward_castle_cache MUST NOT raise AttributeError!
    raw_ctrl = json.loads(ctrl_cache_src.read_text(encoding="utf-8"))
    true_n2_s1 = int(raw_ctrl["runs"]["n2_s1"]["score"])
    bad_ctrl = json.loads(json.dumps(raw_ctrl))
    bad_ctrl["runs"]["n2_s1"]["accounting"] = ["not", "a", "mapping"]
    bad_ctrl_path = tmp_path / "bad_ctrl.json"
    bad_ctrl_path.write_text(json.dumps(bad_ctrl), encoding="utf-8")
    out_ctrl = run_control_sweep(sizes=(1, 2), matched_seeds=("1",), extended_seeds=("1",), days=100, cache_path=bad_ctrl_path)
    rec_n2 = next(r for r in out_ctrl["runs"] if r["n"] == 2 and str(r["seed"]) == "1")
    assert rec_n2["score"] == true_n2_s1

    # 3. Sol R8 P1-5 / Opus R8 P1-3: finite 16-digit key matches TypeScript `brand.ts` (`non_contiguous_days`), 4500-digit -> `invalid_day_key`!
    cls_16 = classify_afterlife_viewer_parity({"to": 400, "series": {"100": 1000, "1000000000000000": 1001}})
    assert cls_16["valid"] is False and cls_16["malformed_reason"] == "non_contiguous_days"
    cls_huge = classify_afterlife_viewer_parity({"to": 400, "series": {"100": 1000, "1" * 4500: 1001}})
    assert cls_huge["valid"] is False and cls_huge["malformed_reason"] == "invalid_day_key"


def test_round8_p1_c1_coverage_note_pin_cohorts_active_producer_and_pub_mode():
    """Verify C1 coverage note, multi-vs-single-cohort pins, Pillar B active_producer_frac, & publication_mode (Sol R8 P1-1/3/6, Opus P1-2/4)."""
    if not (RESULTS_JSON.exists() and REPORT_MD.exists()):
        pytest.skip("v11.2 results/report not present")
    res = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    rep = REPORT_MD.read_text(encoding="utf-8")

    # 1. Sol R8 P1-1: Hydrogen N=20 extra-seed partial usage explicitly distinguished from guarded matched-seed ratios!
    assert "partial usage occurs only on extra unmatched seeds" in rep
    assert "Gemini 4 Hydrogen N=20" in rep and "0.873" in rep

    # 2. Sol R8 P1-3 / Opus R8 P1-4: multi-cohort (`agy`, `claude`) separated from single-cohort (`openai`)!
    cds = res["provenance"]["campaign_date_summary"]
    assert cds["multi_cohort_verified_pin_backends"] == ["agy", "claude"]
    assert cds["single_cohort_verified_pin_backends"] == ["openai"]
    assert cds["unverified_requested_only_pin_backends"] == ["codex"]
    pca = res["pillar_c"]["c1_resources"]["pin_coverage_audit"]
    assert pca["multi_cohort_verified_backends"] == ["agy", "claude"]
    assert pca["single_cohort_verified_backends"] == ["openai"]
    assert "single common rules cohort" in res["pillar_c"]["c1_resources"]["scope_note"]

    # Synthetic requested-only / empty pin MUST NOT be marked verified in compute_c1_resources!
    c1_req_only = compute_c1_resources([{
        "run_name": "fake-req", "model": "claude-opus-5-5@medium", "backend": "claude", "n": 1, "seed": "1",
        "rules_cohort": "bb110f463f66", "score": 10_000, "per_agent": 10_000.0,
        "pins": [{"model": "claude-opus-5-5@medium", "ids": ["claude-opus-5-5"], "source": "requested"}],
        "integrity": {"codex_unverified_rows": 0, "codex_blank_pin_rows": 0, "unproved_attempts_with_roster_spans": 0},
        "resources": {
            "attempt_rows_total": 10, "recorded_dispatch_attempts": 10, "proved_ok_calls": 10,
            "unproved_or_error_calls": 0, "locally_blocked_unlaunched": 0, "interrupted_placeholders": 0,
            "committed_try_attempts": 10, "aborted_try_attempts": 0, "terminal_wake_attempts": 10,
            "lookup_step_attempts": 0, "missing_usage_attempts": 0, "missing_cost_attempts": 0,
            "usage_coverage_rate": 1.0, "cost_coverage_rate": 1.0, "cache_split_anomalies": 0,
            "codex_total_only_rows": 0, "claude_base_input_only_rows": 0, "backend_retries_dist": {"0": 10},
            "all_uncached_complete": True, "all_openai_cached_complete": True, "all_openai_reasoning_complete": True,
            "recorded_all": {"total_input_tokens": 1000, "output_tokens": 100, "total_tokens": 1100},
            "recorded_committed": {"total_input_tokens": 1000, "output_tokens": 100, "total_tokens": 1100},
            "cli_list_price_estimate_usd_all": 0.1, "cli_list_price_estimate_usd_committed": 0.1,
            "billed_api_cost_usd_all": None, "billed_api_cost_usd_committed": None,
            "summed_receipt_seconds_all": 10.0, "summed_receipt_seconds_committed": 10.0,
        },
    }], strict_prespecified_ids=False)
    assert c1_req_only["pin_coverage_audit"]["multi_cohort_verified_backends"] == []
    assert c1_req_only["pin_coverage_audit"]["single_cohort_verified_backends"] == []

    # 3. Sol R8 P1-6: Pillar B publishes active_producer_frac on per-run & cell outputs!
    pb = res["pillar_b"]
    multi_pr = [r for r in pb["per_run_mechanisms"] if r["n"] >= 2]
    assert multi_pr and all(r.get("active_producer_frac") is not None and 0.0 <= r["active_producer_frac"] <= 1.0 for r in multi_pr)
    multi_cells = [c for c in pb["cell_diagnostics"] if c["n"] >= 2]
    assert multi_cells and all(c.get("active_producer_frac_mean") is not None for c in multi_cells)

    # 4. Opus R8 P1-2: Canonical publication_mode recorded, diagnostic warning rendered, missing replay status -> UNKNOWN!
    assert res["publication_mode"] == "canonical_complete"
    assert res["allow_incomplete_publish"] is False
    assert "**Publication Mode:** `canonical_complete`" in rep
    res_diag = json.loads(json.dumps(res))
    res_diag["publication_mode"] = "diagnostic_incomplete"
    res_diag["allow_incomplete_publish"] = True
    res_diag["provenance"].pop("full_path_replays_status", None)
    rep_diag = render_report(res_diag)
    assert "WARNING (DIAGNOSTIC INCOMPLETE PUBLISH)" in rep_diag
    assert "**`UNKNOWN`**" in rep_diag


# ---------------------------------------------------------------------------
# 11. Round 9/10 Standalone C4 Anchor Reconciliation, Transactional Release & P1 Parity
# ---------------------------------------------------------------------------

def test_round9_standalone_c4_reconciles_live_act1_anchors_and_rejects_contradictions(tmp_path: Path):
    """Verify standalone C4 rejects contradictory caller score/n/score_d90/wealth_d100 against live SQLite (Sol R9 P0-1 / P1-3 / Opus P1-4)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    if not (cache_path.exists() and (RUNS_DIR / "sol-castle-01" / "run.sqlite").exists()):
        pytest.skip("v11.2 telemetry cache or sol-castle-01 archive not present")

    sol_rec = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]["sol-castle-01"]["data"]

    # 1. Exact Sol R9 P0-1 mutations against live immutable sol-castle-01/run.sqlite:
    mutations = [
        ("score_zero", lambda r: r.__setitem__("score", 0)),
        ("n_wrong", lambda r: r.__setitem__("n", 1)),
        ("d90_wrong", lambda r: r["accounting"].__setitem__("score_d90", int(r["accounting"]["score_d90"]) - 50_000)),
        ("w100_wrong", lambda r: r["accounting"].__setitem__("wealth_d100", int(r["accounting"]["wealth_d100"]) + 50_000)),
    ]
    for label, mut in mutations:
        bad = json.loads(json.dumps(sol_rec))
        mut(bad)
        c4_bad = compute_c4_act2(
            [bad], runs_dir=RUNS_DIR,
            backfill_cache_path=tmp_path / f"bf_{label}.json",
            nostop_cache_path=tmp_path / f"ns_{label}.json",
            checkpoints_dir=tmp_path / f"ck_{label}",
            run_missing_backfills=False, strict_prespecified_ids=False,
        )
        pr = c4_bad["per_run_act2"][0]
        assert pr["stop_termination_status"] == "caller_anchor_mismatch", label
        assert pr["malformed_reason"] == "caller_act1_anchor_mismatch", label
        assert pr["binding_evidence"] == "live_sqlite_anchor_conflict", label
        assert pr["viewer_parity_valid"] is False, label
        assert pr["d100_score"] is None, label
        assert pr["fixed_horizon_d400_score"] is None, label
        assert pr["fixed_horizon_d400_per_agent"] is None, label
        assert pr["seam_slope_ratio"] is None, label
        assert pr["seam_delta_norm_w100"] is None, label
        assert c4_bad["coverage_summary"]["malformed_runs_quarantined"] == 1, label

    # 2. Unpinned synthetic runs: NaN D90 & inf wealth MUST fail closed (no ValueError, no fabricated 0.0),
    #    and valid unpinned runs MUST be labeled `binding_evidence == "unpinned_unverified"` (Opus R9 P1-4)!
    ser = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    for rname in ("unp-nan", "unp-inf", "unp-ok"):
        (tmp_path / rname).mkdir()
        (tmp_path / rname / "machine_only.json").write_text(json.dumps({"to": 400, "series": ser}), encoding="utf-8")
    synth_runs = [
        {"run_name": "unp-nan", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1", "rules_cohort": "bb110f463f66",
         "rules_sha256": CANONICAL_RULES_SHA256, "day100_state_sha256": "1" * 64, "score": 10_000, "n_buildings_d100": 10,
         "accounting": {"score_d90": float("nan"), "wealth_d100": 15_000}},
        {"run_name": "unp-inf", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "2", "rules_cohort": "bb110f463f66",
         "rules_sha256": CANONICAL_RULES_SHA256, "day100_state_sha256": "2" * 64, "score": 10_000, "n_buildings_d100": 10,
         "accounting": {"score_d90": 9_000, "wealth_d100": float("inf")}},
        {"run_name": "unp-ok", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "3", "rules_cohort": "bb110f463f66",
         "rules_sha256": CANONICAL_RULES_SHA256, "day100_state_sha256": "3" * 64, "score": 10_000, "n_buildings_d100": 10,
         "accounting": {"score_d90": 9_000, "wealth_d100": 15_000}},
    ]
    c4_s = compute_c4_act2(
        synth_runs, runs_dir=tmp_path,
        backfill_cache_path=tmp_path / "bf_s.json", nostop_cache_path=tmp_path / "ns_s.json",
        checkpoints_dir=tmp_path / "ck_s", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    by_n = {x["run_name"]: x for x in c4_s["per_run_act2"]}
    assert by_n["unp-nan"]["stop_termination_status"] == "caller_anchor_mismatch"
    assert by_n["unp-nan"]["seam_slope_ratio"] is None
    assert by_n["unp-inf"]["stop_termination_status"] == "caller_anchor_mismatch"
    assert by_n["unp-inf"]["seam_delta_norm_w100"] is None
    assert by_n["unp-ok"]["stop_termination_status"] == "completed_d400"
    assert by_n["unp-ok"]["binding_evidence"] == "unpinned_unverified"


def test_round9_transactional_release_staging_preserves_prior_artifacts_on_failure(tmp_path: Path, monkeypatch):
    """Verify full 15-file inventory validation, single-pointer snapshot isolation under concurrency, rollback, double-fault backup preservation & recovery (Sol R9/R10 P0-2, Opus R10 P1-4)."""
    out_dir = tmp_path / "published"

    base_manifest = {"rules_sha256": CANONICAL_RULES_SHA256, "runs_manifest_sha256": "a" * 64}

    def _make_tagged_png(tag_s: str, fname_s: str) -> bytes:
        import struct, zlib
        def _chunk(ctype: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", zlib.crc32(ctype + data) & 0xFFFFFFFF)
        ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
        idat = zlib.compress(b"\x00\x00\x00\x00")
        txt = f"Comment\x00{tag_s}_PNG_{fname_s}".encode("utf-8")
        return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"tEXt", txt) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")

    def _install_fast_mocks(*, tag: str = "V1", fail_stage: str | None = None):
        calls = {"manifest": 0}
        def _fake_manifest(_root):
            calls["manifest"] += 1
            if fail_stage == "manifest_drift" and calls["manifest"] >= 2:
                return {**base_manifest, "runs_manifest_sha256": "b" * 64}
            return dict(base_manifest)

        def _fake_export(_res, tables_dir):
            tables_dir.mkdir(parents=True, exist_ok=True)
            shas: dict[str, str] = {}
            csv_list = cli_mod.EXPECTED_CSV_FILES[:-1] if fail_stage == "missing_csv" else cli_mod.EXPECTED_CSV_FILES
            for fname in csv_list:
                f = tables_dir / fname
                f.write_bytes(f"{tag}_CSV_{fname}\n".encode("utf-8"))
                shas[fname] = hashlib.sha256(f.read_bytes()).hexdigest()
            return shas

        def _fake_figs(_res, figs_dir):
            if fail_stage == "figure_error":
                raise RuntimeError("injected figure error")
            figs_dir.mkdir(parents=True, exist_ok=True)
            png_list = cli_mod.EXPECTED_PNG_FILES[:-1] if fail_stage == "missing_png" else cli_mod.EXPECTED_PNG_FILES
            for fname in png_list:
                (figs_dir / fname).write_bytes(_make_tagged_png(tag, fname))
            return list(png_list)

        def _fake_report(res_obj, out_path=out_dir / "v11.2-analysis-report.md"):
            if fail_stage == "report_error":
                raise RuntimeError("injected report render error")
            out_path.write_bytes(f"# {tag} REPORT {res_obj['version']}\n".encode("utf-8"))
            return out_path

        monkeypatch.setattr(cli_mod, "capture_protected_manifest", _fake_manifest)
        monkeypatch.setattr(
            cli_mod, "load_corpus_telemetry",
            lambda *a, **kw: {"runs": [], "census": {"cache_hits": 0, "cache_misses": 0}},
        )
        monkeypatch.setattr(cli_mod, "run_control_sweep", lambda: {"runs": []})
        monkeypatch.setattr(
            cli_mod, "compute_pillar_a",
            lambda _r, _c: {
                "headline_counts": {"prespecified_cells_complete": True},
                "release_tag": tag,
                "nan_probe": float("nan") if fail_stage == "nan_json" else 1.0,
            },
        )
        monkeypatch.setattr(cli_mod, "compute_pillar_b", lambda _r, _pa: {})
        monkeypatch.setattr(cli_mod, "compute_c1_resources", lambda _r: {})
        monkeypatch.setattr(cli_mod, "compute_c2_channels", lambda _r: {})
        monkeypatch.setattr(cli_mod, "compute_c3_heterogeneity", lambda _r: {})
        monkeypatch.setattr(cli_mod, "compute_c4_act2", lambda *a, **kw: {"coverage_summary": {"malformed_runs_quarantined": 0}})
        monkeypatch.setattr(cli_mod, "export_csv_tables", _fake_export)
        monkeypatch.setattr(cli_mod, "generate_all_figures", _fake_figs)
        monkeypatch.setattr(cli_mod, "write_report", _fake_report)

    # Publish clean V1 baseline first (establishes immutable rel_v1 + CURRENT_RELEASE.json + top-level mirror)
    _install_fast_mocks(tag="V1", fail_stage=None)
    cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=out_dir)
    rel_v1, man_v1 = cli_mod.resolve_current_release(out_dir, verify_checksums=True)
    assert man_v1["artifact_count"] == 15

    def _assert_v1_intact(*, expect_preserved_backup: bool = False):
        rel_cur, _ = cli_mod.resolve_current_release(out_dir, verify_checksums=True)
        assert rel_cur == rel_v1
        assert (rel_cur / "tables" / "runs_master.csv").read_bytes() == b"V1_CSV_runs_master.csv\n"
        assert (rel_cur / "figures" / "fig1_synergy_and_process_loss.png").read_bytes() == _make_tagged_png("V1", "fig1_synergy_and_process_loss.png")
        assert json.loads((rel_cur / "eridu-v11.2-results.json").read_text(encoding="utf-8"))["pillar_a"]["release_tag"] == "V1"
        assert "# V1 REPORT" in (rel_cur / "v11.2-analysis-report.md").read_text(encoding="utf-8")
        assert not list(out_dir.glob(".staging_*"))
        assert not list(out_dir.glob(".mirror_tmp_*"))
        if not expect_preserved_backup:
            assert (out_dir / "tables" / "runs_master.csv").read_bytes() == b"V1_CSV_runs_master.csv\n"
            assert (out_dir / "figures" / "fig1_synergy_and_process_loss.png").read_bytes() == _make_tagged_png("V1", "fig1_synergy_and_process_loss.png")
            assert not list(out_dir.glob(".backup_*"))

    # 1. Pre-commit staging & inventory validation failures leave V1 completely untouched!
    for fail_mode, exc_cls in (
        ("figure_error", RuntimeError),
        ("manifest_drift", RuntimeError),
        ("nan_json", ValueError),
        ("report_error", RuntimeError),
        ("missing_csv", RuntimeError),
        ("missing_png", RuntimeError),
    ):
        _install_fast_mocks(tag="V2_FAIL", fail_stage=fail_mode)
        with pytest.raises(exc_cls):
            cli_mod.run_pipeline(
                skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=out_dir
            )
        _assert_v1_intact()

    # 1b. Sol R11 P0-2: Full-tree `validate_release_directory` rejects stray root files & nested extra files/dirs!
    bad_stage = tmp_path / "bad_stage_extra"
    shutil.copytree(rel_v1, bad_stage)
    (bad_stage / cli_mod.RELEASE_MANIFEST_NAME).unlink()
    (bad_stage / "extra.txt").write_text("STRAY", encoding="utf-8")
    with pytest.raises(RuntimeError, match="Unexpected entries inside release tree"):
        cli_mod.validate_release_directory(bad_stage, verify_manifest=False)
    (bad_stage / "extra.txt").unlink()
    (bad_stage / "tables" / "nested").mkdir()
    (bad_stage / "tables" / "nested" / "extra.csv").write_text("x\n", encoding="utf-8")
    with pytest.raises(RuntimeError, match="Unexpected entries inside release tree"):
        cli_mod.validate_release_directory(bad_stage, verify_manifest=False)

    # 2. Sol R10 P0-2: Interrupted publication (failure on CURRENT_RELEASE.json swap after mirror swap) rolls back cleanly!
    _install_fast_mocks(tag="V2_PTR_FAIL", fail_stage=None)
    orig_replace = os.replace
    def _fail_on_pointer(src, dst):
        if Path(dst).name == cli_mod.RELEASE_POINTER_NAME:
            raise OSError("injected pointer commit interruption")
        return orig_replace(src, dst)
    monkeypatch.setattr(cli_mod.os, "replace", _fail_on_pointer)
    with pytest.raises(OSError, match="injected pointer commit interruption"):
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=out_dir)
    monkeypatch.setattr(cli_mod.os, "replace", orig_replace)
    _assert_v1_intact()

    # 3. Sol R10 P0-2 / R13 P1-3 pointer-first commit + mirror double-fault probe:
    #    Pointer commits FIRST to valid immutable V2_DBL_FAIL (prior V1 remains intact on disk); then mirror swap
    #    fails mid-promotion AND rollback restore faults -> `.backup_*` MUST be preserved on disk, `--verify` MUST
    #    report failure, and `recover_release_mirror(out_dir)` MUST reconcile mirror bytes AND clean up leftover
    #    `.backup_*` so `verify_release_mirror(out_dir)["ok"] is True`!
    _install_fast_mocks(tag="V2_DBL_FAIL", fail_stage=None)
    state = {"csv_swapped": False, "png_failed": False}
    def _double_fault_replace(src, dst):
        src_p, dst_p = Path(src), Path(dst)
        if ".mirror_tmp_" in str(src_p) and dst_p.name == "runs_master.csv":
            state["csv_swapped"] = True
            return orig_replace(src, dst)
        if ".mirror_tmp_" in str(src_p) and dst_p.name == "fig1_synergy_and_process_loss.png" and state["csv_swapped"]:
            state["png_failed"] = True
            raise OSError("injected mid-promotion PNG fault")
        if ".backup_" in str(src_p) and dst_p.name == "runs_master.csv" and state["png_failed"]:
            raise OSError("injected rollback restore fault")
        return orig_replace(src, dst)
    monkeypatch.setattr(cli_mod.os, "replace", _double_fault_replace)
    with pytest.raises(RuntimeError, match="recovery backup preserved"):
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=out_dir)
    monkeypatch.setattr(cli_mod.os, "replace", orig_replace)
    rel_dbl, _ = cli_mod.resolve_current_release(out_dir, verify_checksums=True)
    assert rel_dbl != rel_v1 and rel_v1.exists()
    assert (rel_v1 / "tables" / "runs_master.csv").read_bytes() == b"V1_CSV_runs_master.csv\n"
    preserved_backups = list(out_dir.glob(".backup_*"))
    assert len(preserved_backups) == 1
    assert (preserved_backups[0] / "tables" / "runs_master.csv").read_bytes() == b"V1_CSV_runs_master.csv\n"
    assert cli_mod.verify_release_mirror(out_dir)["ok"] is False
    # Clean recovery from authoritative pointer reconciles mirror AND cleans up leftover crash `.backup_*`!
    recovered_rel = cli_mod.recover_release_mirror(out_dir)
    assert recovered_rel == rel_dbl
    assert (out_dir / "tables" / "runs_master.csv").read_bytes() == b"V2_DBL_FAIL_CSV_runs_master.csv\n"
    assert not list(out_dir.glob(".backup_*"))
    assert cli_mod.verify_release_mirror(out_dir)["ok"] is True

    # 4. Sol R10 P0-2 + Opus R10 P1-4: Concurrent reader sees ZERO mixed versions during slow V1 -> V2 publication,
    #    prior generation stays intact on disk (`keep_previous_releases=1`), and stale files are pruned!
    stale_csv = out_dir / "tables" / "stale_legacy_table.csv"
    stale_csv.write_bytes(b"STALE\n")
    _install_fast_mocks(tag="V2", fail_stage=None)

    def _slow_mirror_replace(src, dst):
        if ".mirror_tmp_" in str(src):
            time.sleep(0.015)
        return orig_replace(src, dst)
    monkeypatch.setattr(cli_mod.os, "replace", _slow_mirror_replace)

    stop_evt = threading.Event()
    reader_errors: list[str] = []
    seen_tags: set[str] = set()
    read_count = {"n": 0}

    def _concurrent_reader():
        while not stop_evt.is_set():
            try:
                rdir, _ = cli_mod.resolve_current_release(out_dir, verify_checksums=False)
                csv_b = (rdir / "tables" / "runs_master.csv").read_bytes()
                png_b = (rdir / "figures" / "fig1_synergy_and_process_loss.png").read_bytes()
                j_tag = json.loads((rdir / "eridu-v11.2-results.json").read_text(encoding="utf-8"))["pillar_a"]["release_tag"]
                md_t = (rdir / "v11.2-analysis-report.md").read_text(encoding="utf-8")
                expected_csv = f"{j_tag}_CSV_runs_master.csv\n".encode("utf-8")
                expected_png = _make_tagged_png(j_tag, "fig1_synergy_and_process_loss.png")
                if csv_b != expected_csv or png_b != expected_png or f"# {j_tag} REPORT" not in md_t:
                    reader_errors.append(f"MIXED_VERSION: tag={j_tag}, csv={csv_b!r}, png={png_b!r}")
                seen_tags.add(j_tag)
                read_count["n"] += 1
            except Exception as exc:
                reader_errors.append(f"{type(exc).__name__}: {exc}")

    t_reader = threading.Thread(target=_concurrent_reader, daemon=True)
    t_reader.start()
    try:
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=out_dir)
    finally:
        time.sleep(0.03)
        stop_evt.set()
        t_reader.join(timeout=5.0)
        monkeypatch.setattr(cli_mod.os, "replace", orig_replace)

    assert not reader_errors, f"Concurrent reader errors: {reader_errors[:5]}"
    assert read_count["n"] >= 5 and "V2" in seen_tags
    rel_v2, man_v2 = cli_mod.resolve_current_release(out_dir, verify_checksums=True)
    assert rel_v2 != rel_v1 and rel_v1.exists() and man_v2["artifact_count"] == 15
    assert not stale_csv.exists()
    assert (out_dir / "tables" / "runs_master.csv").read_bytes() == b"V2_CSV_runs_master.csv\n"
    assert (out_dir / "figures" / "fig1_synergy_and_process_loss.png").read_bytes() == _make_tagged_png("V2", "fig1_synergy_and_process_loss.png")
    assert not list(out_dir.glob(".staging_*"))
    assert not list(out_dir.glob(".backup_*"))
    assert not list(out_dir.glob(".mirror_tmp_*"))

    # 5. Sol R11 P0-2: Paused reader across V1 -> V2 -> V3 NEVER loses rel_v1 (committed generations never auto-pruned!),
    #    AND `verify_release_mirror` detects top-level mirror tamper & `recover_release_mirror` restores parity (Opus R11 P1-4)!
    _install_fast_mocks(tag="V3", fail_stage=None)
    cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=out_dir)
    rel_v3, man_v3 = cli_mod.resolve_current_release(out_dir, verify_checksums=True)
    assert rel_v3 != rel_v2 and rel_v3 != rel_v1
    assert rel_v1.exists() and rel_v2.exists() and rel_v3.exists()
    # Paused reader holding `rel_v1` from before V2 & V3 can still read V1 cleanly with full checksum verification!
    cli_mod.validate_release_directory(rel_v1, verify_manifest=True)
    assert (rel_v1 / "tables" / "runs_master.csv").read_bytes() == b"V1_CSV_runs_master.csv\n"
    assert man_v3["artifact_count"] == 15
    assert cli_mod.verify_release_mirror(out_dir)["ok"] is True
    (out_dir / "tables" / "runs_master.csv").write_bytes(b"TAMPERED\n")
    ver_bad = cli_mod.verify_release_mirror(out_dir)
    assert ver_bad["ok"] is False and "sha_mismatch:tables/runs_master.csv" in ver_bad["mismatches"]
    cli_mod.recover_release_mirror(out_dir)
    assert cli_mod.verify_release_mirror(out_dir)["ok"] is True
    # Opus R13 P1-5: `--verify` scans ALL retained generations and detects unmanifested orphan dirs under `releases/`!
    orphan_rel = out_dir / "releases" / "rel_orphan_corrupt"
    orphan_rel.mkdir(parents=True)
    ver_orp = cli_mod.verify_release_mirror(out_dir)
    assert ver_orp["ok"] is False and any("invalid_or_orphan_release:rel_orphan_corrupt" in m for m in ver_orp["mismatches"])
    shutil.rmtree(orphan_rel)
    assert cli_mod.verify_release_mirror(out_dir)["ok"] is True

    # 6. Sol R11 P0-2: Overlapping concurrent writers serialize cleanly via `_publish_lock` with ZERO torn pointer or deleted target!
    w_stage_a = tmp_path / "ov_stage_a"
    w_stage_b = tmp_path / "ov_stage_b"
    shutil.copytree(rel_v2, w_stage_a)
    shutil.copytree(rel_v3, w_stage_b)
    (w_stage_a / cli_mod.RELEASE_MANIFEST_NAME).unlink()
    (w_stage_b / cli_mod.RELEASE_MANIFEST_NAME).unlink()
    csv_shas_a = {f: hashlib.sha256((w_stage_a / "tables" / f).read_bytes()).hexdigest() for f in cli_mod.EXPECTED_CSV_FILES}
    csv_shas_b = {f: hashlib.sha256((w_stage_b / "tables" / f).read_bytes()).hexdigest() for f in cli_mod.EXPECTED_CSV_FILES}
    a_entered = threading.Event()
    writer_errs: list[str] = []
    writer_ptrs: list[dict] = []

    def _pause_once_replace(src, dst):
        if ".mirror_tmp_" in str(src) and not a_entered.is_set():
            a_entered.set()
            time.sleep(0.05)
        return orig_replace(src, dst)
    monkeypatch.setattr(cli_mod.os, "replace", _pause_once_replace)

    def _run_writer(st_dir, shas):
        try:
            writer_ptrs.append(
                cli_mod._publish_immutable_release(
                    st_dir, out_dir, version="11.2.0", publication_mode="diagnostic_incomplete", expected_csv_shas=shas
                )
            )
        except Exception as exc:
            writer_errs.append(f"{type(exc).__name__}: {exc}")

    t_wa = threading.Thread(target=_run_writer, args=(w_stage_a, csv_shas_a))
    t_wb = threading.Thread(target=_run_writer, args=(w_stage_b, csv_shas_b))
    t_wa.start()
    a_entered.wait(timeout=2.0)
    t_wb.start()
    t_wa.join(timeout=10.0)
    t_wb.join(timeout=10.0)
    monkeypatch.setattr(cli_mod.os, "replace", orig_replace)

    assert not writer_errs, f"Concurrent writer errors: {writer_errs}"
    assert len(writer_ptrs) == 2
    rel_final, _ = cli_mod.resolve_current_release(out_dir, verify_checksums=True)
    assert rel_final.exists() and cli_mod.verify_release_mirror(out_dir)["ok"] is True
    for ptr in writer_ptrs:
        assert (out_dir / ptr["release_relpath"]).exists()


def test_round9_p1_viewer_duplicate_key_overflow_solo_apf_numeric_guards_and_py312_floor():
    """Verify JS key order, Python fail-closed overflow & Node-parity underflow, solo active_producer_frac, numeric guards, mixed-cohort pins & py>=3.12 (Sol/Opus R9/R10 P1)."""
    # 1. Sol R9 P1-1 / Opus R9 P1-5: ECMAScript OrdinaryOwnPropertyKeys order on duplicate normalized D100 keys
    cls_dup = classify_afterlife_viewer_parity(
        {"to": 400, "series": {" 100": 500, "100": 1000, "101": 1100}},
        expected_d100_score=1000, expected_target_day=400,
    )
    assert cls_dup["valid"] is False and cls_dup["malformed_reason"] == "d100_baseline_mismatch"

    # Python fail-closed outside the shared validated domain (extreme finite overflow -> undefined/None, never ValueError; Opus R10 P1-5)
    extreme_ser = {str(d): (-1e308 if d < 399 else 1e308) for d in range(100, 401)}
    extreme_ser["130"] = -0.5e308
    cls_ext = classify_afterlife_viewer_parity({"to": 400, "series": extreme_ser}, expected_target_day=400)
    assert cls_ext["valid"] is True and cls_ext["regime"] == "undefined" and cls_ext["accel_ratio"] is None and cls_ext["mult_to_end"] is None

    extreme_ratio_ser = {str(d): 0.0 for d in range(100, 401)}
    extreme_ratio_ser["130"] = 1e-300
    extreme_ratio_ser["399"] = 1e308
    extreme_ratio_ser["400"] = 1e308
    cls_rat = classify_afterlife_viewer_parity({"to": 400, "series": extreme_ratio_ser}, expected_target_day=400)
    assert cls_rat["valid"] is True and cls_rat["regime"] == "undefined" and cls_rat["accel_ratio"] is None and cls_rat["mult_to_end"] is None

    # Sol R10 P1-1: Finite positive ratio underflow (early ~ 3.33e305, late ~ 3.33e-302 -> Node parity decelerating & accel_ratio=0.0, finite log_accel!)
    underflow_ser = {str(d): 0.0 for d in range(100, 401)}
    underflow_ser["130"] = 1e307
    underflow_ser["399"] = 1e-300
    underflow_ser["400"] = 1e-300
    cls_uf = classify_afterlife_viewer_parity({"to": 400, "series": underflow_ser}, expected_target_day=400)
    assert cls_uf["valid"] is True
    assert cls_uf["regime"] == "decelerating"
    assert cls_uf["accel_ratio"] == 0.0
    assert cls_uf["log_accel"] is not None and math.isfinite(cls_uf["log_accel"])
    assert math.isclose(cls_uf["log_accel"], math.log(1e-300 / 30.0) - math.log(1e307 / 30.0), rel_tol=1e-12)

    # 2. Sol R9 P1-3 & R10 P1-2: finite extreme overflow, exact parity rule, and NaN substrate/min_rel_surplus guards!
    hm_ov = coasean_hurdle_multiplier(1e-320)
    assert hm_ov["m_star"] is None and hm_ov["status"] == "undefined_overflow"
    assert coasean_hurdle_multiplier(1.0)["status"] == "parity"
    assert coasean_hurdle_multiplier(1.0 + 5e-13)["status"] == "existing_surplus_over_parity"
    assert coasean_hurdle_multiplier(1.0 - 5e-13)["status"] == "hurdle_above_parity"
    _m_ov = {"horizon": 100, "substrate_id": "v12", "k": 5, "resource_budget": "100k", "estimand": "arith"}
    sc_no_spurious_ov = guarded_surplus_capture(
        1e308, -1e308, 1e308,
        substrate={"alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0},
        meta_y=_m_ov, meta_a=_m_ov, meta_o=_m_ov,
    )
    assert sc_no_spurious_ov["eta"] == 1.0 and sc_no_spurious_ov["status"] == "valid"
    sc_ov = guarded_surplus_capture(
        1e308, 0.0, 0.06,
        substrate={"alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0},
        meta_y=_m_ov, meta_a=_m_ov, meta_o=_m_ov,
    )
    assert sc_ov["eta"] is None and sc_ov["status"] == "undefined_overflow"
    sc_nan_sub = guarded_surplus_capture(200, 100, 300, substrate={"alpha_info": float("nan"), "alpha_spec": 0.0, "alpha_scale": 0.0})
    assert sc_nan_sub["eta"] is None and sc_nan_sub["status"] == "missing_or_nonfinite"
    sc_nan_min = guarded_surplus_capture(200, 100, 300, substrate={"alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0}, min_rel_surplus=float("nan"))
    assert sc_nan_min["eta"] is None and sc_nan_min["status"] == "missing_or_nonfinite"
    sc_neg_min = guarded_surplus_capture(200, 100, 300, substrate={"alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0}, min_rel_surplus=-0.1)
    assert sc_neg_min["eta"] is None and sc_neg_min["status"] == "missing_or_nonfinite"

    # 3. Sol R9 P1-5 & R10 P1-5: pyproject.toml declares Python >=3.12 AND pinned [analysis] environment!
    pyproj = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert 'requires-python = ">=3.12"' in pyproj
    assert '"tiktoken==0.14.0"' in pyproj
    assert '"numpy==2.4.4"' in pyproj
    assert '"matplotlib==3.11.2"' in pyproj

    # 4. Opus R9 P1-3 & Sol R10 P1-4: mixed backend enters `mixed_cohort_verified_backends` (NOT multi OR single!) with accurate wording!
    def _mk_pin_run(name: str, model: str, cohort: str) -> dict:
        return {
            "run_name": name, "model": model, "backend": "claude", "n": 1, "seed": "1",
            "rules_cohort": cohort, "score": 10_000, "per_agent": 10_000.0,
            "pins": [{"model": model, "ids": [model.split("@")[0]], "source": "stream"}],
            "integrity": {"codex_unverified_rows": 0, "codex_blank_pin_rows": 0, "unproved_attempts_with_roster_spans": 0},
            "resources": {
                "attempt_rows_total": 10, "recorded_dispatch_attempts": 10, "proved_ok_calls": 10,
                "unproved_or_error_calls": 0, "locally_blocked_unlaunched": 0, "interrupted_placeholders": 0,
                "committed_try_attempts": 10, "aborted_try_attempts": 0, "terminal_wake_attempts": 10,
                "lookup_step_attempts": 0, "missing_usage_attempts": 0, "missing_cost_attempts": 0,
                "usage_coverage_rate": 1.0, "cost_coverage_rate": 1.0, "cache_split_anomalies": 0,
                "codex_total_only_rows": 0, "claude_base_input_only_rows": 0, "backend_retries_dist": {"0": 10},
                "all_uncached_complete": True, "all_openai_cached_complete": True, "all_openai_reasoning_complete": True,
                "recorded_all": {"total_input_tokens": 1000, "output_tokens": 100, "total_tokens": 1100},
                "recorded_committed": {"total_input_tokens": 1000, "output_tokens": 100, "total_tokens": 1100},
                "cli_list_price_estimate_usd_all": 0.1, "cli_list_price_estimate_usd_committed": 0.1,
                "billed_api_cost_usd_all": None, "billed_api_cost_usd_committed": None,
                "summed_receipt_seconds_all": 10.0, "summed_receipt_seconds_committed": 10.0,
            },
        }
    c1_mix = compute_c1_resources([
        _mk_pin_run("m1-a", "claude-opus-5-5@medium", "5825bb0c5b87"),
        _mk_pin_run("m1-b", "claude-opus-5-5@medium", "bb110f463f66"),
        _mk_pin_run("m2-a", "claude-future-single@medium", "bb110f463f66"),
    ], strict_prespecified_ids=False)
    assert c1_mix["pin_coverage_audit"]["multi_cohort_verified_backends"] == []
    assert c1_mix["pin_coverage_audit"]["mixed_cohort_verified_backends"] == ["claude"]
    assert c1_mix["pin_coverage_audit"]["single_cohort_verified_backends"] == []
    assert "mixed model-level cohort coverage" in c1_mix["scope_note"]
    assert c1_mix["pin_coverage_audit"]["per_model_pin_cohort_status"]["claude-opus-5-5@medium"]["status"] == "multi_cohort_verified"
    assert c1_mix["pin_coverage_audit"]["per_model_pin_cohort_status"]["claude-future-single@medium"]["status"] == "single_cohort_only"

    # 5. Sol R9 P1-2 / Opus R9 P1-2 / Sol R10 P1-3 & P1-5 / Release Pointer parity on published artifacts!
    if RESULTS_JSON.exists() and REPORT_MD.exists():
        res = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
        rep = REPORT_MD.read_text(encoding="utf-8")
        solo_pr = [r for r in res["pillar_b"]["per_run_mechanisms"] if r["n"] == 1]
        assert len(solo_pr) == 50
        assert all(r["active_producer_frac"] == 1.0 and r["cap_active_producer_frac"] == 1.0 for r in solo_pr)
        assert "### 4.3 Axis 2 — Emergent Production Specialization" in rep
        assert "`50 / 50` `N = 1` solo runs have `active_producer_frac = 100.0%`" in rep
        # Sol R10 P1-3: sample-labeled Sol N=5 naive geometric contrast rendered dynamically!
        assert "matched seeds `{1,2}` naive geometric = `0.9091×`" in rep
        assert "pooling all swarm seeds `{1,2,3,4}` against the 10-solo pool gives naive geometric = `1.0111×`" in rep
        # Sol R10 P1-5: pinned analysis environment & regeneration command documented!
        assert "tiktoken==0.14.0" in rep and "python -m tools.v11_2.cli" in rep
        # Sol R10 P0-2: published CURRENT_RELEASE.json resolves cleanly & matches top-level mirror byte-for-byte!
        rel_dir, manifest = cli_mod.resolve_current_release(DOCS_V112_DIR, verify_checksums=True)
        assert manifest["artifact_count"] == 15
        for rel_p in cli_mod.EXPECTED_RELEASE_RELPATHS:
            assert (rel_dir / rel_p).read_bytes() == (DOCS_V112_DIR / rel_p).read_bytes()


def test_round10_standalone_c4_preflight_d90_raw_schema_cell_assignment_and_missing_cohort(tmp_path: Path):
    """Verify standalone C4 rejects head-only/missing-D90 DBs, SQLite sidecars, fractional archived D100, missing cohort, and never contaminates wrong cells (Sol R10 P0-1 / Opus R10 P1-1 & P1-2)."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    sol_db = RUNS_DIR / "sol-castle-01" / "run.sqlite"
    sol_mo = RUNS_DIR / "sol-castle-01" / "machine_only.json"
    if not (cache_path.exists() and sol_db.exists() and sol_mo.exists()):
        pytest.skip("Required v11.2 telemetry cache or sol-castle-01 archive not present")

    all_cache = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    sol_rec = all_cache["sol-castle-01"]["data"]
    sol_n2_rec = all_cache["sol-castle-n2-01"]["data"]

    # 1. Sol R10 P0-1 probe 1 + Opus R11 P1-1: Head-only SQLite (missing `events` table) + tampered caller D90 & N=2
    #    for frozen corpus run `sol-castle-01` MUST quarantine AND retain cryptographically pinned `(model, N=5)` cell
    #    bounds (`pinned_identity_quarantined`, NEVER caller's tampered N=2, NEVER silently dropped from N=5 bounds)!
    with closing(sqlite3.connect(f"{sol_db.resolve().as_uri()}?mode=ro&immutable=1", uri=True)) as src_con:
        head_row = src_con.execute("SELECT id, round, config, state FROM head WHERE id = 1").fetchone()
    head_only_root = tmp_path / "head_only"
    (head_only_root / "sol-castle-01").mkdir(parents=True)
    shutil.copy2(sol_mo, head_only_root / "sol-castle-01" / "machine_only.json")
    with closing(sqlite3.connect(head_only_root / "sol-castle-01" / "run.sqlite")) as dst_con, dst_con:
        dst_con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, config TEXT, state TEXT)")
        dst_con.execute("INSERT INTO head (id, round, config, state) VALUES (?, ?, ?, ?)", head_row)
    bad_d90 = json.loads(json.dumps(sol_rec))
    bad_d90["accounting"]["score_d90"] = int(bad_d90["accounting"]["score_d90"]) - 50_000
    bad_d90["n"] = 2
    c4_ho = compute_c4_act2(
        [bad_d90], runs_dir=head_only_root,
        backfill_cache_path=tmp_path / "bf_ho.json", nostop_cache_path=tmp_path / "ns_ho.json",
        checkpoints_dir=tmp_path / "ck_ho", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_ho = c4_ho["per_run_act2"][0]
    assert pr_ho["stop_termination_status"] == "caller_anchor_mismatch"
    assert pr_ho["malformed_reason"] == "missing_events_table"
    assert pr_ho["binding_evidence"] == "missing_events_table"
    assert pr_ho["seam_slope_ratio"] is None
    assert pr_ho["fixed_horizon_d400_score"] is None
    assert pr_ho["identity_authenticated"] is True
    assert pr_ho["identity_source"] == "pinned_corpus_identity"
    assert pr_ho["cell_assignment"] == "pinned_identity_quarantined"
    assert pr_ho["n"] == 5 and pr_ho["caller_claimed_identity"]["n"] == 2
    assert c4_ho["unassigned_quarantined_runs"] == []
    assert len(c4_ho["cell_act2_table"]) == 1
    assert c4_ho["cell_act2_table"][0]["n"] == 5 and c4_ho["cell_act2_table"][0]["u_regime"] == 1 and c4_ho["cell_act2_table"][0]["u_d400"] == 1

    # 2. Sol R10 P0-1 probe 2 + Opus R11 P1-1: SQLite archive with a `-journal` sidecar MUST fail preflight!
    #    - Frozen corpus run `sol-castle-01` stays pinned in N=5 (`pinned_identity_quarantined`, u_regime=1, u_d400=1).
    #    - Unpinned run `unp-sidecar` with `-journal` sidecar is quarantined as `unassigned_quarantined` (NOT in any cell)!
    sidecar_root = tmp_path / "sidecar_runs"
    for rname in ("sol-castle-01", "unp-sidecar"):
        (sidecar_root / rname).mkdir(parents=True)
        shutil.copy2(head_only_root / "sol-castle-01" / "run.sqlite", sidecar_root / rname / "run.sqlite")
        (sidecar_root / rname / "run.sqlite-journal").write_bytes(b"JOURNAL_SIDECAR")
        shutil.copy2(sol_mo, sidecar_root / rname / "machine_only.json")
    unp_sc_rec = json.loads(json.dumps(sol_rec))
    unp_sc_rec["run_name"] = "unp-sidecar"
    c4_sc = compute_c4_act2(
        [sol_rec, unp_sc_rec], runs_dir=sidecar_root,
        backfill_cache_path=tmp_path / "bf_sc.json", nostop_cache_path=tmp_path / "ns_sc.json",
        checkpoints_dir=tmp_path / "ck_sc", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    by_sc = {r["run_name"]: r for r in c4_sc["per_run_act2"]}
    assert by_sc["sol-castle-01"]["malformed_reason"] == "sqlite_preflight_failed"
    assert by_sc["sol-castle-01"]["binding_evidence"] == "sqlite_preflight_failed"
    assert by_sc["sol-castle-01"]["identity_source"] == "pinned_corpus_identity"
    assert by_sc["sol-castle-01"]["cell_assignment"] == "pinned_identity_quarantined"
    assert by_sc["unp-sidecar"]["malformed_reason"] == "sqlite_preflight_failed"
    assert by_sc["unp-sidecar"]["identity_authenticated"] is False
    assert by_sc["unp-sidecar"]["cell_assignment"] == "unassigned_quarantined"
    assert c4_sc["unassigned_quarantined_runs"] == ["unp-sidecar"]
    assert len(c4_sc["cell_act2_table"]) == 1 and c4_sc["cell_act2_table"][0]["n_runs"] == 1

    # 3. Sol R10 P0-1 probe 3 & Opus R10 P1-1: Changing real N=5 sol-castle-01 caller row to N=2 MUST NOT contaminate the N=2 cell!
    tampered_n2 = json.loads(json.dumps(sol_rec))
    tampered_n2["n"] = 2
    c4_cell = compute_c4_act2(
        [sol_n2_rec, tampered_n2], runs_dir=RUNS_DIR,
        backfill_cache_path=tmp_path / "bf_cell.json", nostop_cache_path=tmp_path / "ns_cell.json",
        checkpoints_dir=tmp_path / "ck_cell", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    cells_by_n = {c["n"]: c for c in c4_cell["cell_act2_table"]}
    assert cells_by_n[2]["n_runs"] == 1 and cells_by_n[2]["u_regime"] == 0 and cells_by_n[2]["u_d400"] == 0
    assert cells_by_n[5]["n_runs"] == 1 and cells_by_n[5]["u_regime"] == 1 and cells_by_n[5]["u_d400"] == 1
    pr_tamp = next(r for r in c4_cell["per_run_act2"] if r["run_name"] == "sol-castle-01")
    assert pr_tamp["n"] == 5 and pr_tamp["caller_claimed_identity"]["n"] == 2

    # 4. Sol R10 P0-1 probe 4 & Opus R10 P1-2: Unpinned archived fractional D100 (1000.4 vs 1000) AND missing/None rules_cohort MUST quarantine cleanly!
    frac_root = tmp_path / "frac_runs"
    for rname in ("unp-frac", "unp-nocohort"):
        (frac_root / rname).mkdir(parents=True)
    ser_frac = {str(d): (1000.4 if d == 100 else 1000 + (d - 100) * 10) for d in range(100, 401)}
    (frac_root / "unp-frac" / "machine_only.json").write_text(json.dumps({"to": 400, "series": ser_frac}), encoding="utf-8")
    ser_ok = {str(d): 1000 + (d - 100) * 10 for d in range(100, 401)}
    (frac_root / "unp-nocohort" / "machine_only.json").write_text(json.dumps({"to": 400, "series": ser_ok}), encoding="utf-8")
    c4_fr = compute_c4_act2(
        [
            {"run_name": "unp-frac", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1", "rules_cohort": "bb110f463f66",
             "rules_sha256": CANONICAL_RULES_SHA256, "day100_state_sha256": "1" * 64, "score": 1000, "n_buildings_d100": 5,
             "accounting": {"score_d90": 900, "wealth_d100": 1500}},
            {"run_name": "unp-nocohort", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "2",
             "rules_sha256": CANONICAL_RULES_SHA256, "day100_state_sha256": "2" * 64, "score": 1000, "n_buildings_d100": 5,
             "accounting": {"score_d90": 900, "wealth_d100": 1500}},
        ],
        runs_dir=frac_root,
        backfill_cache_path=tmp_path / "bf_fr.json", nostop_cache_path=tmp_path / "ns_fr.json",
        checkpoints_dir=tmp_path / "ck_fr", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    by_fr = {r["run_name"]: r for r in c4_fr["per_run_act2"]}
    assert by_fr["unp-frac"]["stop_termination_status"] == "archived_malformed"
    assert by_fr["unp-frac"]["malformed_reason"] == "noninteger_archived_score"
    assert by_fr["unp-frac"]["viewer_parity_valid"] is False
    assert by_fr["unp-frac"]["fixed_horizon_d400_score"] is None
    assert by_fr["unp-nocohort"]["stop_termination_status"] == "caller_anchor_mismatch"
    assert by_fr["unp-nocohort"]["malformed_reason"] == "invalid_caller_act1_anchor_type"
    assert by_fr["unp-nocohort"]["identity_authenticated"] is False
    assert "unp-nocohort" in c4_fr["unassigned_quarantined_runs"]


def test_round11_p0_p1_caller_only_d90_dup_json_int64_surplus_disjoint_cohort_and_env(tmp_path: Path, monkeypatch):
    """Verify every Round 11 Sol & Opus P0/P1 fix: caller-only exclusion, ambiguous D90, duplicate JSON keys, exact >2^53 ints, strict substrate/meta, disjoint cohorts, runtime env & Fig 3C missing APF."""
    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    sol_db = RUNS_DIR / "sol-castle-01" / "run.sqlite"
    sol_mo = RUNS_DIR / "sol-castle-01" / "machine_only.json"
    if not (cache_path.exists() and sol_db.exists() and sol_mo.exists()):
        pytest.skip("Required v11.2 telemetry cache or sol-castle-01 archive not present")

    all_cache = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    sol_rec = all_cache["sol-castle-01"]["data"]

    # 1. Sol R11 P0-1: Unpinned caller-only row (no run.sqlite, arbitrary hashes) MUST NOT enter cell_act2_table
    #    or d400_matched_synergy and MUST report identity_authenticated=False / unverified_caller_excluded!
    co_root = tmp_path / "caller_only_root"
    (co_root / "caller-only-n2").mkdir(parents=True)
    ser_ok = {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}
    (co_root / "caller-only-n2" / "machine_only.json").write_text(
        json.dumps({"to": 400, "series": ser_ok}), encoding="utf-8"
    )
    c4_co = compute_c4_act2(
        [{
            "run_name": "caller-only-n2", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": "bb110f463f66", "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": "f" * 64, "score": 10_000, "n_buildings_d100": 10,
            "accounting": {"score_d90": 9_000, "wealth_d100": 15_000},
        }],
        runs_dir=co_root,
        backfill_cache_path=tmp_path / "bf_co.json", nostop_cache_path=tmp_path / "ns_co.json",
        checkpoints_dir=tmp_path / "ck_co", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_co = c4_co["per_run_act2"][0]
    assert pr_co["identity_authenticated"] is False
    assert pr_co["identity_source"] == "caller_unverified"
    assert pr_co["cell_assignment"] == "unverified_caller_excluded"
    assert c4_co["cell_act2_table"] == []
    assert c4_co["d400_matched_synergy"] == []
    assert c4_co["unverified_caller_runs"] == ["caller-only-n2"]
    cov_co = c4_co["coverage_summary"]
    assert cov_co["unverified_caller_excluded_count"] == 1 and cov_co["cell_runs_total"] == 0
    assert cov_co["cell_runs_total"] + cov_co["unassigned_quarantined_count"] + cov_co["unverified_caller_excluded_count"] == cov_co["total_runs"]

    # 2. Sol R11 P0-1: Ambiguous D90 commit with non-int duplicate score AND float day `90.0` MUST BOTH fail closed!
    with closing(sqlite3.connect(f"{sol_db.resolve().as_uri()}?mode=ro&immutable=1", uri=True)) as src_con:
        head_row = src_con.execute("SELECT id, round, config, state FROM head WHERE id = 1").fetchone()
    d90_root = tmp_path / "d90_ambiguity"
    for rname, ev_rows in (
        (
            "ambig-str-d90",
            [
                (1, 90, json.dumps({"outcome": {"data": {"type": "day_committed", "day": 90, "data": {"score": int(sol_rec["accounting"]["score_d90"])}}}})),
                (2, 90, json.dumps({"outcome": {"data": {"type": "day_committed", "day": 90, "data": {"score": "malformed_str"}}}})),
            ],
        ),
        (
            "float-day-d90",
            [
                (1, 90, json.dumps({"outcome": {"data": {"type": "day_committed", "day": 90.0, "data": {"score": int(sol_rec["accounting"]["score_d90"])}}}})),
            ],
        ),
    ):
        (d90_root / rname).mkdir(parents=True)
        shutil.copy2(sol_mo, d90_root / rname / "machine_only.json")
        with closing(sqlite3.connect(d90_root / rname / "run.sqlite")) as con, con:
            con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, config TEXT, state TEXT)")
            con.execute("CREATE TABLE events (ordinal INTEGER PRIMARY KEY, round INTEGER, record TEXT)")
            con.execute("INSERT INTO head (id, round, config, state) VALUES (?, ?, ?, ?)", head_row)
            con.executemany("INSERT INTO events (ordinal, round, record) VALUES (?, ?, ?)", ev_rows)
    r_ambig = {**json.loads(json.dumps(sol_rec)), "run_name": "ambig-str-d90"}
    r_fday = {**json.loads(json.dumps(sol_rec)), "run_name": "float-day-d90"}
    c4_d90 = compute_c4_act2(
        [r_ambig, r_fday], runs_dir=d90_root,
        backfill_cache_path=tmp_path / "bf_d90.json", nostop_cache_path=tmp_path / "ns_d90.json",
        checkpoints_dir=tmp_path / "ck_d90", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    by_d90 = {x["run_name"]: x for x in c4_d90["per_run_act2"]}
    assert by_d90["ambig-str-d90"]["malformed_reason"] == "missing_or_ambiguous_d90_commit"
    assert by_d90["ambig-str-d90"]["seam_slope_ratio"] is None and by_d90["ambig-str-d90"]["fixed_horizon_d400_score"] is None
    assert by_d90["float-day-d90"]["malformed_reason"] == "missing_or_ambiguous_d90_commit"
    assert by_d90["float-day-d90"]["seam_slope_ratio"] is None and by_d90["float-day-d90"]["fixed_horizon_d400_score"] is None

    # 3. Sol R11 P0-1: Duplicate JSON keys in archived `machine_only.json` MUST be rejected BEFORE pin check & classifier!
    dup_root = tmp_path / "dup_json_root"
    (dup_root / "sol-castle-01").mkdir(parents=True)
    shutil.copy2(sol_db, dup_root / "sol-castle-01" / "run.sqlite")
    raw_sol_mo = json.loads(sol_mo.read_text(encoding="utf-8"))
    # Inject a duplicate `"100": 1000.4` BEFORE the authentic `"100"` entry!
    ser_items = [f'"100": 1000.4'] + [f'"{k}": {v}' for k, v in raw_sol_mo["series"].items()]
    dup_json_text = '{"to": 400, "series": {' + ", ".join(ser_items) + "}}"
    (dup_root / "sol-castle-01" / "machine_only.json").write_text(dup_json_text, encoding="utf-8")
    c4_dup = compute_c4_act2(
        [sol_rec], runs_dir=dup_root,
        backfill_cache_path=tmp_path / "bf_dup.json", nostop_cache_path=tmp_path / "ns_dup.json",
        checkpoints_dir=tmp_path / "ck_dup", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_dup = c4_dup["per_run_act2"][0]
    assert pr_dup["stop_termination_status"] == "archived_malformed"
    assert pr_dup["malformed_reason"] == "duplicate_archived_json_key"
    assert pr_dup["viewer_parity_valid"] is False
    assert pr_dup["fixed_horizon_d400_score"] is None

    # 4. Sol R11 P1-1: Exact >2^53 raw integer endpoints preserved verbatim AND huge-int D90 seam_log_ratio has ZERO OverflowError!
    from tools.v11_2 import act2 as act2_mod
    big_root = tmp_path / "big_int_root"
    pinned_big = dict(act2_mod.TRUSTED_ACT2_ARCHIVED_SERIES_SHA256)
    big_d400 = (1 << 53) + 1  # 9007199254740993 (not exactly representable in IEEE-754 binary64!)
    st_b1 = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_b1, w_b1 = int(E.score(st_b1)), int(E.wealth(st_b1))
    (big_root / "exact-int54").mkdir(parents=True)
    sha_b1 = hashlib.sha256(_write_synthetic_run_sqlite(
        big_root / "exact-int54" / "run.sqlite", st_b1, score_d90=sc_b1 - 1_000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    ser_int54 = {str(d): (big_d400 if d == 400 else sc_b1 + (d - 100) * 100) for d in range(100, 401)}
    pl_b1 = {"to": 400, "series": ser_int54}
    (big_root / "exact-int54" / "machine_only.json").write_text(json.dumps(pl_b1), encoding="utf-8")
    pinned_big["exact-int54"] = (sha_b1, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(pl_b1))

    st_b2 = E.new_state(["Agent-1", "Agent-2"], seed="2", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_b2, w_b2 = int(E.score(st_b2)), int(E.wealth(st_b2))
    (big_root / "huge-d90").mkdir(parents=True)
    sha_b2 = hashlib.sha256(_write_synthetic_run_sqlite(
        big_root / "huge-d90" / "run.sqlite", st_b2, score_d90=-(10**400), model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    ser_b2 = {str(d): sc_b2 + (d - 100) * 100 for d in range(100, 401)}
    pl_b2 = {"to": 400, "series": ser_b2}
    (big_root / "huge-d90" / "machine_only.json").write_text(json.dumps(pl_b2), encoding="utf-8")
    pinned_big["huge-d90"] = (sha_b2, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(pl_b2))

    monkeypatch.setattr(act2_mod, "TRUSTED_ACT2_ARCHIVED_SERIES_SHA256", pinned_big)
    c4_big = compute_c4_act2(
        [
            {
                "run_name": "exact-int54", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
                "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
                "day100_state_sha256": sha_b1, "score": sc_b1, "n_buildings_d100": len(st_b1["buildings"]),
                "accounting": {"score_d90": sc_b1 - 1_000, "wealth_d100": w_b1},
            },
            {
                "run_name": "huge-d90", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "2",
                "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
                "day100_state_sha256": sha_b2, "score": sc_b2, "n_buildings_d100": len(st_b2["buildings"]),
                "accounting": {"score_d90": -(10**400), "wealth_d100": w_b2},
            },
        ],
        runs_dir=big_root,
        backfill_cache_path=tmp_path / "bf_big.json", nostop_cache_path=tmp_path / "ns_big.json",
        checkpoints_dir=tmp_path / "ck_big", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    by_big = {x["run_name"]: x for x in c4_big["per_run_act2"]}
    assert by_big["exact-int54"]["outcome_verified"] is True
    assert by_big["exact-int54"]["fixed_horizon_d400_score"] == big_d400
    assert by_big["exact-int54"]["stop_last_score"] == big_d400
    assert by_big["huge-d90"]["outcome_verified"] is True
    assert by_big["huge-d90"]["seam_slope_ratio"] is None
    assert by_big["huge-d90"]["seam_log_ratio"] is not None and math.isfinite(by_big["huge-d90"]["seam_log_ratio"])
    assert math.isclose(by_big["huge-d90"]["seam_log_ratio"], math.log(1000) - math.log(10**400 + sc_b2), rel_tol=1e-12)

    # 5. Sol R11 P1-2 & Opus R11 P1-5: Missing substrate coordinates & non-mapping meta fail closed cleanly (NO 0.0 default, NO AttributeError)!
    sc_miss = guarded_surplus_capture(200, 100, 300, substrate={"alpha_info": 1.0})
    assert sc_miss["eta"] is None and sc_miss["status"] == "missing_or_nonfinite"
    sc_bad_meta = guarded_surplus_capture(
        200, 100, 300,
        substrate={"alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0},
        meta_y="not-a-mapping", meta_a={}, meta_o={},  # type: ignore[arg-type]
    )
    assert sc_bad_meta["eta"] is None and sc_bad_meta["status"] == "incommensurate_inputs"

    # 6. Sol R11 P1-3: Two individually single-cohort models in DIFFERENT cohorts enter `single_cohort_per_model_disjoint_backends`!
    def _mk_agy_run(name: str, model: str, cohort: str) -> dict:
        return {
            "run_name": name, "model": model, "backend": "agy", "n": 1, "seed": "1",
            "rules_cohort": cohort, "score": 10_000, "per_agent": 10_000.0,
            "pins": [{"model": model, "ids": [model.split("@")[0]], "source": "stream"}],
            "integrity": {"codex_unverified_rows": 0, "codex_blank_pin_rows": 0, "unproved_attempts_with_roster_spans": 0},
            "resources": {
                "attempt_rows_total": 10, "recorded_dispatch_attempts": 10, "proved_ok_calls": 10,
                "unproved_or_error_calls": 0, "locally_blocked_unlaunched": 0, "interrupted_placeholders": 0,
                "committed_try_attempts": 10, "aborted_try_attempts": 0, "terminal_wake_attempts": 10,
                "lookup_step_attempts": 0, "missing_usage_attempts": 0, "missing_cost_attempts": 0,
                "usage_coverage_rate": 1.0, "cost_coverage_rate": 1.0, "cache_split_anomalies": 0,
                "codex_total_only_rows": 0, "claude_base_input_only_rows": 0, "backend_retries_dist": {"0": 10},
                "all_uncached_complete": True, "all_openai_cached_complete": True, "all_openai_reasoning_complete": True,
                "recorded_all": {"total_input_tokens": 1000, "output_tokens": 100, "total_tokens": 1100},
                "recorded_committed": {"total_input_tokens": 1000, "output_tokens": 100, "total_tokens": 1100},
                "cli_list_price_estimate_usd_all": 0.1, "cli_list_price_estimate_usd_committed": 0.1,
                "billed_api_cost_usd_all": None, "billed_api_cost_usd_committed": None,
                "summed_receipt_seconds_all": 10.0, "summed_receipt_seconds_committed": 10.0,
            },
        }
    c1_disj = compute_c1_resources([
        _mk_agy_run("g-neon-1", "gemini-4-neon@medium", "5825bb0c5b87"),
        _mk_agy_run("g-hyd-1", "gemini-4-hydrogen@medium", "ed9774be3e97"),
    ], strict_prespecified_ids=False)
    pca = c1_disj["pin_coverage_audit"]
    assert pca["single_cohort_per_model_disjoint_backends"] == ["agy"]
    assert pca["single_cohort_verified_backends"] == []
    assert pca["multi_cohort_verified_backends"] == []
    assert pca["mixed_cohort_verified_backends"] == []
    assert "each observed model spans only one rules cohort" in c1_disj["scope_note"]

    # 7. Sol R11 P1-4 + Opus R11 P1-4 & P1-5: Runtime environment metadata in published JSON/report,
    #    mirror verification (`--verify`), and Fig. 3C missing `active_producer_frac` exclusion!
    if RESULTS_JSON.exists() and REPORT_MD.exists():
        res = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
        rep = REPORT_MD.read_text(encoding="utf-8")
        env = res["environment"]
        assert env["c2_ols_fp_repro_tolerance"] == 1e-12
        assert isinstance(env["python_version"], str) and isinstance(env["numpy_blas"], str)
        assert "1e-12" in rep and "--verify" in rep and "recover_release_mirror()" in rep
        assert cli_mod.verify_release_mirror(DOCS_V112_DIR)["ok"] is True
        # Fig 3C safely excludes missing `active_producer_frac` without plotting zero-area dots!
        res_copy = json.loads(json.dumps(res))
        first_multi = next(r for r in res_copy["pillar_b"]["per_run_mechanisms"] if r["n"] >= 2)
        first_multi["active_producer_frac"] = None
        from tools.v11_2.figures import fig3_coasean_hurdle_and_mechanisms
        fig3_out = fig3_coasean_hurdle_and_mechanisms(res_copy, tmp_path)
        assert fig3_out.exists() and fig3_out.stat().st_size > 10_000


def test_round12_p0_p1_sqlite_dup_keys_d101_unverified_archive_windows_junction_and_mp_lock(tmp_path: Path, monkeypatch):
    """Verify EVERY Round 12 Sol & Opus P0/P1 fix: SQLite duplicate keys, non-D100 head, unverified archive exclusion, missing binding hashes, dup pinned bounds, raw >2^53 D100 & log1p seam, Windows NTFS junction protection, and 2-process concurrency."""
    import sys
    from tools.v11_2 import act2 as act2_mod

    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    sol_db = RUNS_DIR / "sol-castle-01" / "run.sqlite"
    sol_mo = RUNS_DIR / "sol-castle-01" / "machine_only.json"
    if not (cache_path.exists() and sol_db.exists() and sol_mo.exists()):
        pytest.skip("Required v11.2 telemetry cache or sol-castle-01 archive not present")

    all_cache = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    sol_rec = all_cache["sol-castle-01"]["data"]
    sol_n2_rec = all_cache["sol-castle-n2-01"]["data"]

    # 1. Sol R12 P0-1 / Opus R12 P1-6: Duplicate JSON keys inside SQLite round-90 event (`"type": "day_committed", "type": "other"`) MUST fail closed!
    with closing(sqlite3.connect(f"{sol_db.resolve().as_uri()}?mode=ro&immutable=1", uri=True)) as src_con:
        head_row = src_con.execute("SELECT id, round, config, state FROM head WHERE id = 1").fetchone()
    dup_ev_root = tmp_path / "dup_ev_root"
    (dup_ev_root / "sol-castle-01").mkdir(parents=True)
    shutil.copy2(sol_mo, dup_ev_root / "sol-castle-01" / "machine_only.json")
    ev_valid = json.dumps({"outcome": {"data": {"type": "day_committed", "day": 90, "data": {"score": int(sol_rec["accounting"]["score_d90"])}}}})
    ev_dup_key = '{"outcome": {"data": {"type": "day_committed", "type": "other", "day": 90, "data": {"score": 1}}}}'
    with closing(sqlite3.connect(dup_ev_root / "sol-castle-01" / "run.sqlite")) as con, con:
        con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, config TEXT, state TEXT)")
        con.execute("CREATE TABLE events (ordinal INTEGER PRIMARY KEY, round INTEGER, record TEXT)")
        con.execute("INSERT INTO head (id, round, config, state) VALUES (?, ?, ?, ?)", head_row)
        con.execute("INSERT INTO events (ordinal, round, record) VALUES (1, 90, ?)", (ev_valid,))
        con.execute("INSERT INTO events (ordinal, round, record) VALUES (2, 90, ?)", (ev_dup_key,))
    c4_de = compute_c4_act2(
        [sol_rec], runs_dir=dup_ev_root,
        backfill_cache_path=tmp_path / "bf_de.json", nostop_cache_path=tmp_path / "ns_de.json",
        checkpoints_dir=tmp_path / "ck_de", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_de = c4_de["per_run_act2"][0]
    assert pr_de["malformed_reason"] == "missing_or_ambiguous_d90_commit"
    assert pr_de["outcome_verified"] is False
    assert pr_de["fixed_horizon_d400_score"] is None
    assert c4_de["cell_act2_table"][0]["u_regime"] == 1 and c4_de["cell_act2_table"][0]["u_d400"] == 1

    # 2. Sol R12 P0-1: Non-D100 head (ending at D101!) MUST fail closed as `non_d100_head`!
    d101_root = tmp_path / "d101_root"
    (d101_root / "d101-run").mkdir(parents=True)
    st_101 = E.new_state(["Agent-1", "Agent-2"], seed="1", days=101, switches=dict(CANONICAL_SWITCHES))
    sc_101, w_101 = int(E.score(st_101)), int(E.wealth(st_101))
    sha_101 = hashlib.sha256(_write_synthetic_run_sqlite(
        d101_root / "d101-run" / "run.sqlite", st_101, score_d90=sc_101 - 1000, model="gpt-6.2-sol@medium", round_day=101
    ).encode("utf-8")).hexdigest()
    (d101_root / "d101-run" / "machine_only.json").write_text(
        json.dumps({"to": 400, "series": {str(d): sc_101 + (d - 100) * 100 for d in range(100, 401)}}), encoding="utf-8"
    )
    c4_101 = compute_c4_act2(
        [{
            "run_name": "d101-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_101, "score": sc_101, "n_buildings_d100": len(st_101["buildings"]),
            "accounting": {"score_d90": sc_101 - 1000, "wealth_d100": w_101},
        }],
        runs_dir=d101_root,
        backfill_cache_path=tmp_path / "bf_101.json", nostop_cache_path=tmp_path / "ns_101.json",
        checkpoints_dir=tmp_path / "ck_101", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_101 = c4_101["per_run_act2"][0]
    assert pr_101["malformed_reason"] == "non_d100_head"
    assert pr_101["identity_authenticated"] is False and pr_101["outcome_verified"] is False
    assert pr_101["fixed_horizon_d400_score"] is None and c4_101["cell_act2_table"] == []

    # 3. Sol R12 P0-1 / Opus R12 P1-2: Valid D100 SQLite paired with altered UNPINNED machine_only.json
    #    MUST NOT admit unverified score (4,153,287) into cell aggregates (counts as u_regime=1, u_d400=1)!
    unv_root = tmp_path / "unv_arch_root"
    (unv_root / "unp-altered").mkdir(parents=True)
    st_u = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_u, w_u = int(E.score(st_u)), int(E.wealth(st_u))
    sha_u = hashlib.sha256(_write_synthetic_run_sqlite(
        unv_root / "unp-altered" / "run.sqlite", st_u, score_d90=sc_u - 1000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    ser_alt = {str(d): (4_153_287 if d == 400 else sc_u + (d - 100) * 100) for d in range(100, 401)}
    (unv_root / "unp-altered" / "machine_only.json").write_text(json.dumps({"to": 400, "series": ser_alt}), encoding="utf-8")
    c4_unv = compute_c4_act2(
        [{
            "run_name": "unp-altered", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_u, "score": sc_u, "n_buildings_d100": len(st_u["buildings"]),
            "accounting": {"score_d90": sc_u - 1000, "wealth_d100": w_u},
        }],
        runs_dir=unv_root,
        backfill_cache_path=tmp_path / "bf_unv.json", nostop_cache_path=tmp_path / "ns_unv.json",
        checkpoints_dir=tmp_path / "ck_unv", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_unv = c4_unv["per_run_act2"][0]
    assert pr_unv["identity_authenticated"] is True and pr_unv["binding_evidence"] == "unpinned_unverified"
    assert pr_unv["outcome_verified"] is False and pr_unv["regime_observed_valid"] is False
    assert pr_unv["fixed_horizon_d400_score"] is None
    assert pr_unv["fixed_horizon_d400_termination"] == "unverified_unpinned_archive"
    assert pr_unv["raw_stop_d400_score"] == 4_153_287  # visible strictly as diagnostic, NEVER scientific!
    cell_u = c4_unv["cell_act2_table"][0]
    assert cell_u["n_runs"] == 1 and cell_u["u_regime"] == 1 and cell_u["u_d400"] == 1
    assert cell_u["d400_per_agent_mean_observed"] is None and cell_u["d400_per_agent_complete_case_only"] is None
    assert cell_u["d400_bounds_status"] == "incomplete_or_malformed"

    # 4. Sol R12 P0-1 / Opus R12 P1-2: Caller-only row WITHOUT optional binding hashes MUST NOT raise FileNotFoundError!
    nobind_root = tmp_path / "nobind_root"
    (nobind_root / "caller-no-hashes").mkdir(parents=True)
    (nobind_root / "caller-no-hashes" / "machine_only.json").write_text(
        json.dumps({"to": 400, "series": {str(d): 10_000 + (d - 100) * 100 for d in range(100, 401)}}), encoding="utf-8"
    )
    c4_nb = compute_c4_act2(
        [{
            "run_name": "caller-no-hashes", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "score": 10_000, "n_buildings_d100": 5,
            "accounting": {"score_d90": 9_000, "wealth_d100": 15_000},
        }],
        runs_dir=nobind_root,
        backfill_cache_path=tmp_path / "bf_nb.json", nostop_cache_path=tmp_path / "ns_nb.json",
        checkpoints_dir=tmp_path / "ck_nb", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_nb = c4_nb["per_run_act2"][0]
    assert pr_nb["identity_authenticated"] is False and pr_nb["outcome_verified"] is False
    assert pr_nb["cell_assignment"] == "unverified_caller_excluded"
    assert c4_nb["unverified_caller_runs"] == ["caller-no-hashes"] and c4_nb["cell_act2_table"] == []

    # 5. Opus R12 P1-1: Duplicated frozen pinned run name preserves conservative pinned cell bounds (never shrinks N=5 to 0!)
    c4_dup_pin = compute_c4_act2(
        [sol_n2_rec, sol_rec, sol_rec], runs_dir=RUNS_DIR,
        backfill_cache_path=tmp_path / "bf_dp.json", nostop_cache_path=tmp_path / "ns_dp.json",
        checkpoints_dir=tmp_path / "ck_dp", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    cells_dp = {c["n"]: c for c in c4_dup_pin["cell_act2_table"]}
    assert cells_dp[5]["n_runs"] == 1 and cells_dp[5]["u_regime"] == 1 and cells_dp[5]["u_d400"] == 1
    assert c4_dup_pin["unassigned_quarantined_runs"] == ["sol-castle-01"]
    cov_dp = c4_dup_pin["coverage_summary"]
    assert cov_dp["cell_runs_total"] + cov_dp["unassigned_quarantined_count"] + cov_dp["unverified_caller_excluded_count"] == cov_dp["total_runs"]

    # 6. Sol R12 P1-1: Exact raw D100 > 2^53 (9007199254740993) NOT falsely quarantined + near-equal log1p seam precision!
    int54_d100 = (1 << 53) + 1  # 9007199254740993
    near_root = tmp_path / "near_seam_root"
    (near_root / "d100-int54").mkdir(parents=True)
    st_n = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_n["seat"]["Agent-1"]["coin"] = int54_d100 - int(E.score(st_n)) + int(st_n["seat"]["Agent-1"]["coin"])
    assert int(E.score(st_n)) == int54_d100
    w_n = int(E.wealth(st_n))
    g90 = 10**15
    g100 = 10**15 + 1
    sha_n = hashlib.sha256(_write_synthetic_run_sqlite(
        near_root / "d100-int54" / "run.sqlite", st_n, score_d90=int54_d100 - g90, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    ser_n = {str(d): int54_d100 + (d - 100) * (10**14) for d in range(100, 401)}
    ser_n["110"] = int54_d100 + g100  # exact gain_100_110 = 10^15 + 1 vs gain_90_100 = 10^15!
    pl_n = {"to": 400, "series": ser_n}
    (near_root / "d100-int54" / "machine_only.json").write_text(json.dumps(pl_n), encoding="utf-8")
    pinned_n = {**act2_mod.TRUSTED_ACT2_ARCHIVED_SERIES_SHA256, "d100-int54": (sha_n, CANONICAL_RULES_SHA256, compute_archived_act2_payload_sha256(pl_n))}
    monkeypatch.setattr(act2_mod, "TRUSTED_ACT2_ARCHIVED_SERIES_SHA256", pinned_n)
    c4_n = compute_c4_act2(
        [{
            "run_name": "d100-int54", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_n, "score": int54_d100, "n_buildings_d100": len(st_n["buildings"]),
            "accounting": {"score_d90": int54_d100 - g90, "wealth_d100": w_n},
        }],
        runs_dir=near_root,
        backfill_cache_path=tmp_path / "bf_n.json", nostop_cache_path=tmp_path / "ns_n.json",
        checkpoints_dir=tmp_path / "ck_n", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_n = c4_n["per_run_act2"][0]
    assert pr_n["stop_termination_status"] == "completed_d400"
    assert pr_n["malformed_reason"] is None and pr_n["outcome_verified"] is True
    assert pr_n["fixed_horizon_d400_score"] == ser_n["400"]
    assert pr_n["seam_log_ratio"] is not None and math.isclose(pr_n["seam_log_ratio"], 1e-15, rel_tol=1e-9)

    # 7. Sol R12 P0-2: Windows NTFS junction (or POSIX symlink) on top-level `tables/` pointing into `rel_v1/tables`
    #    MUST BE REJECTED before ANY swap, leaving `rel_v1` 100% byte-identical!
    j_out = tmp_path / "junction_pub"
    def _build_stage(tag: str) -> tuple[Path, dict[str, str]]:
        st_d = tmp_path / f"stage_{tag}"
        c_shas = _clone_canonical_stage(st_d, tag)
        return st_d, c_shas

    st1, sh1 = _build_stage("JV1")
    cli_mod._publish_immutable_release(st1, j_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh1)
    rel_jv1, _ = cli_mod.resolve_current_release(j_out, verify_checksums=True)
    v1_csv_before = {f: (rel_jv1 / "tables" / f).read_bytes() for f in cli_mod.EXPECTED_CSV_FILES}

    # Replace top-level `tables` with a real Windows NTFS junction (`mklink /J`) pointing directly at `rel_jv1/tables`!
    shutil.rmtree(j_out / "tables")
    if os.name == "nt":
        mk_res = subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(j_out / "tables"), str(rel_jv1 / "tables")],
            capture_output=True, text=True, check=True,
        )
        assert mk_res.returncode == 0
    else:
        os.symlink(rel_jv1 / "tables", j_out / "tables", target_is_directory=True)

    ver_j = cli_mod.verify_release_mirror(j_out)
    assert ver_j["ok"] is False and "reparse_point:tables" in ver_j["mismatches"]
    st2, sh2 = _build_stage("JV2")
    with pytest.raises(RuntimeError, match="reparse point"):
        cli_mod._publish_immutable_release(st2, j_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh2)
    with pytest.raises(RuntimeError, match="reparse point"):
        cli_mod.recover_release_mirror(j_out)
    # V1 pointer AND EVERY SINGLE V1 CSV BYTE MUST BE 100% UNCHANGED!
    rel_after, _ = cli_mod.resolve_current_release(j_out, verify_checksums=True)
    assert rel_after == rel_jv1
    for f, orig_b in v1_csv_before.items():
        assert (rel_jv1 / "tables" / f).read_bytes() == orig_b
    # Clean up junction safely without removing target contents
    if os.name == "nt":
        os.rmdir(j_out / "tables")
    else:
        (j_out / "tables").unlink()

    # 8. Sol R12 P1-4 / Opus R12 P1-5: Real 2-subprocess concurrent publisher AND shared cache write test!
    mp_out = tmp_path / "mp_pub"
    mp_cache = tmp_path / "mp_telemetry_cache.json"
    st_p1, sh_p1 = _build_stage("MP1")
    st_p2, sh_p2 = _build_stage("MP2")
    worker_code = (
        "import json, sys; from pathlib import Path; "
        "from tools.v11_2 import cli as cli_mod, provenance as prov_mod; "
        "tag, st_s, out_s, shas_j, cache_s = sys.argv[1:6]; "
        "ptr = cli_mod._publish_immutable_release(Path(st_s), Path(out_s), version='11.2.0', "
        "publication_mode='canonical_complete', expected_csv_shas=json.loads(shas_j)); "
        "prov_mod._save_telemetry_cache_atomic(Path(cache_s), {f'run_{tag}': {'tag': tag}}); "
        "print(json.dumps(ptr))"
    )
    env_mp = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}" if os.environ.get("PYTHONPATH") else str(REPO_ROOT)),
    }
    p1 = subprocess.Popen(
        [sys.executable, "-c", worker_code, "P1", str(st_p1), str(mp_out), json.dumps(sh_p1), str(mp_cache)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_mp,
    )
    p2 = subprocess.Popen(
        [sys.executable, "-c", worker_code, "P2", str(st_p2), str(mp_out), json.dumps(sh_p2), str(mp_cache)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_mp,
    )
    out1, err1 = p1.communicate(timeout=60)
    out2, err2 = p2.communicate(timeout=60)
    assert p1.returncode == 0, f"P1 failed: {err1}"
    assert p2.returncode == 0, f"P2 failed: {err2}"
    ptr1 = json.loads(out1.strip())
    ptr2 = json.loads(out2.strip())
    assert (mp_out / ptr1["release_relpath"]).exists()
    assert (mp_out / ptr2["release_relpath"]).exists()
    cli_mod.validate_release_directory(mp_out / ptr1["release_relpath"], verify_manifest=True)
    cli_mod.validate_release_directory(mp_out / ptr2["release_relpath"], verify_manifest=True)
    assert cli_mod.verify_release_mirror(mp_out)["ok"] is True
    merged_cache = json.loads(mp_cache.read_text(encoding="utf-8"))
    assert set(merged_cache["runs"].keys()) == {"run_P1", "run_P2"}
    assert not list(tmp_path.glob("*.tmp"))


def test_round13_p0_p1_config_keys_unpinned_ckpt_report_fig6_pipeline_junction_and_contention(tmp_path: Path, monkeypatch):
    """Verify EVERY Round 13 Sol & Opus P0/P1 fix: unconditional head.config keys, unpinned ckpt & non-pinned cap rejection, cold==warm unpinned parity, report/Fig6 unverified exclusion, pre-write pipeline junction preflight, canonical gate, shared stall predicate, surplus guard values, barrier-contended MP locks & standalone roster mode."""
    import sys
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2.report import render_report

    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    sol_db = RUNS_DIR / "sol-castle-01" / "run.sqlite"
    sol_mo = RUNS_DIR / "sol-castle-01" / "machine_only.json"
    astra_db = RUNS_DIR / "astra-castle-n2-01" / "run.sqlite"
    if not (cache_path.exists() and sol_db.exists() and sol_mo.exists() and astra_db.exists() and RESULTS_JSON.exists()):
        pytest.skip("Required v11.2 artifacts not present")

    all_cache = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    sol_rec = all_cache["sol-castle-01"]["data"]
    astra_rec = all_cache["astra-castle-n2-01"]["data"]

    # 1. Sol R13 P0-1 / Opus R13 P1-3: Missing config.days, missing config.seats, string config.seats, and missing config.seed
    #    on a genuine frozen head MUST ALL fail closed!
    with closing(sqlite3.connect(f"{sol_db.resolve().as_uri()}?mode=ro&immutable=1", uri=True)) as src_con:
        head_id, head_round, cfg_s_orig, state_s_orig = src_con.execute(
            "SELECT id, round, config, state FROM head WHERE id = 1"
        ).fetchone()
    cfg_orig = json.loads(cfg_s_orig)
    ev_d90 = json.dumps({"outcome": {"data": {"type": "day_committed", "day": 90, "data": {"score": int(sol_rec["accounting"]["score_d90"])}}}})
    for case_name, mut_fn in (
        ("missing_days", lambda c: c.pop("days", None)),
        ("missing_seats", lambda c: c.pop("seats", None)),
        ("string_seats", lambda c: c.__setitem__("seats", "Agent-1")),
        ("missing_seed", lambda c: c.pop("seed", None)),
    ):
        cfg_bad = json.loads(json.dumps(cfg_orig))
        mut_fn(cfg_bad)
        r_root = tmp_path / f"cfg_{case_name}"
        (r_root / "sol-castle-01").mkdir(parents=True)
        shutil.copy2(sol_mo, r_root / "sol-castle-01" / "machine_only.json")
        with closing(sqlite3.connect(r_root / "sol-castle-01" / "run.sqlite")) as con, con:
            con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, config TEXT, state TEXT)")
            con.execute("CREATE TABLE events (ordinal INTEGER PRIMARY KEY, round INTEGER, record TEXT)")
            con.execute("INSERT INTO head (id, round, config, state) VALUES (?, ?, ?, ?)", (head_id, head_round, json.dumps(cfg_bad), state_s_orig))
            con.execute("INSERT INTO events (ordinal, round, record) VALUES (1, 90, ?)", (ev_d90,))
        with pytest.raises(ValueError):
            act2_mod.load_live_act1_anchors(r_root / "sol-castle-01", verify_frozen_pin=True)
        c4_bad_cfg = compute_c4_act2(
            [sol_rec], runs_dir=r_root,
            backfill_cache_path=tmp_path / f"bf_{case_name}.json",
            nostop_cache_path=tmp_path / f"ns_{case_name}.json",
            checkpoints_dir=tmp_path / f"ck_{case_name}",
            run_missing_backfills=False, strict_prespecified_ids=False,
        )
        assert c4_bad_cfg["per_run_act2"][0]["outcome_verified"] is False
        assert c4_bad_cfg["coverage_summary"]["malformed_runs_quarantined"] == 1

    # 2a. Sol R13 P0-1: Forged self-consistent UNPINNED on-disk checkpoint MUST BE IGNORED by `_act2_sim_worker`!
    unp_root = tmp_path / "unp_ckpt_root"
    (unp_root / "unp-sim-run").mkdir(parents=True)
    st_unp = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_unp["seat"]["Agent-1"]["coin"] = 50_000
    for _ in range(100):
        op = E.open_day(st_unp)
        st_unp, _ = E.resolve_day(op, {s: {} for s in op["today"]["awake"]})
    sc_unp = int(E.score(st_unp))
    w_unp = int(E.wealth(st_unp))
    state_s_unp = _write_synthetic_run_sqlite(
        unp_root / "unp-sim-run" / "run.sqlite", st_unp, score_d90=sc_unp - 1000, model="gpt-6.2-sol@medium"
    )
    sha_unp = hashlib.sha256(state_s_unp.encode("utf-8")).hexdigest()
    ext_sha = _extend_py_sha256(REPO_ROOT)
    # Build a true D101 step first, then forge its series & snapshot coin (+999,999) into a self-consistent checkpoint!
    true_sim = simulate_act2_in_memory(st_unp, to_days=400, stop_on_flat=True, max_building_days=1)
    forged_snap = json.loads(json.dumps(true_sim["state_snapshot"]))
    forged_snap["seat"]["Agent-1"]["coin"] += 999_999
    forged_d101 = int(E.score(forged_snap))
    assert forged_d101 != int(true_sim["series"]["101"])
    forged_ckpt = {
        "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
        "source_state_sha256": sha_unp,
        "rules_sha256": CANONICAL_RULES_SHA256,
        "extend_py_sha256": ext_sha,
        "to": 400, "stop_on_flat": True,
        "series": {"100": sc_unp, "101": forged_d101},
        "flat": 1 if act2_mod._is_stall_day(sc_unp, forged_d101) else 0,
        "cum_building_days": int(true_sim["cum_building_days"]),
        "prev_cum_building_days": 0,
        "last_day_buildings": int(true_sim["last_day_buildings"]),
        "daily_buildings": list(true_sim["daily_buildings"]),
        "max_building_days": 1,
        "termination_status": "administrative_work_cap",
        "last_day": 101,
        "source_state_canonical_sha256": compute_canonical_state_sha256(st_unp),
        "state_snapshot_sha256": compute_canonical_state_sha256(forged_snap),
        "state_snapshot": forged_snap,
    }
    forged_ckpt["trajectory_sha256"] = compute_act2_trajectory_sha256(forged_ckpt)
    forged_ckpt["record_sha256"] = compute_act2_checkpoint_record_sha256(forged_ckpt)
    ck_unp_dir = tmp_path / "ck_unp"
    save_checkpoint_atomic(_checkpoint_path(ck_unp_dir, "unp-sim-run", True, 1), forged_ckpt)
    _, _, _, real_slim = act2_mod._act2_sim_worker((str(unp_root / "unp-sim-run"), True, 1, str(ck_unp_dir), ext_sha))
    assert int(real_slim["series"]["101"]) == int(true_sim["series"]["101"])
    assert int(real_slim["series"]["101"]) != forged_d101

    # 2b. Opus R13 P1-2: Unpinned run with `run_missing_backfills=True` produces IDENTICAL `outcome_verified=True` on BOTH cold and warm runs!
    unp_row = [{
        "run_name": "unp-sim-run", "model": "gpt-6.2-sol@medium", "n": 1, "seed": "1",
        "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
        "day100_state_sha256": sha_unp, "score": sc_unp, "n_buildings_d100": len(st_unp["buildings"]),
        "accounting": {"score_d90": sc_unp - 1000, "wealth_d100": w_unp},
    }]
    bf_cw = tmp_path / "bf_cw.json"
    ns_cw = tmp_path / "ns_cw.json"
    ck_cw = tmp_path / "ck_cw"
    c4_cold = compute_c4_act2(
        unp_row, runs_dir=unp_root, backfill_cache_path=bf_cw, nostop_cache_path=ns_cw,
        checkpoints_dir=ck_cw, max_building_days=50, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    c4_warm = compute_c4_act2(
        unp_row, runs_dir=unp_root, backfill_cache_path=bf_cw, nostop_cache_path=ns_cw,
        checkpoints_dir=ck_cw, max_building_days=50, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_cold["per_run_act2"][0]["outcome_verified"] is True
    assert c4_warm["per_run_act2"][0]["outcome_verified"] is True
    assert c4_cold["per_run_act2"][0]["binding_evidence"] == "deterministic_live_simulation"
    assert c4_warm["per_run_act2"][0]["binding_evidence"] == "deterministic_live_simulation"
    assert c4_cold["per_run_act2"][0]["stop_last_score"] == c4_warm["per_run_act2"][0]["stop_last_score"]

    # 2c. Sol R13 P0-1: Frozen generated run cached at NON-PINNED caller-selected cap (`max_building_days=2_000`) with
    #     `run_missing_backfills=False` MUST get `outcome_verified=False` (NO proxy from `policy == "frozen_generated"`)!
    astra_st, astra_sha, astra_rsha = act2_mod.load_end_state_with_bindings(RUNS_DIR / "astra-castle-n2-01")
    alt_cap = 2_000
    assert (astra_sha, True, alt_cap) not in TRUSTED_ACT2_TRAJECTORY_BY_CAP
    ck_alt = tmp_path / "ck_alt"
    _, _, _, astra_alt_slim = act2_mod._act2_sim_worker((str(RUNS_DIR / "astra-castle-n2-01"), True, alt_cap, str(ck_alt), ext_sha))
    bf_alt = tmp_path / "bf_alt.json"
    bf_alt.write_text(
        json.dumps({"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": alt_cap, "runs": {"astra-castle-n2-01": astra_alt_slim}}),
        encoding="utf-8",
    )
    c4_alt = compute_c4_act2(
        [astra_rec], runs_dir=RUNS_DIR, backfill_cache_path=bf_alt, nostop_cache_path=tmp_path / "ns_alt.json",
        checkpoints_dir=ck_alt, max_building_days=alt_cap, run_missing_backfills=False, strict_prespecified_ids=False,
    )
    pr_alt = c4_alt["per_run_act2"][0]
    assert pr_alt["source_kind"] == "offline_backfill_cache"
    assert pr_alt["outcome_verified"] is False and pr_alt["regime_observed_valid"] is False
    assert c4_alt["cell_act2_table"][0]["u_regime"] == 1 and c4_alt["cell_act2_table"][0]["u_d400"] == 1

    # 3. Sol R13 P0-2: Unpinned archive trajectory MUST NOT be counted as `"linear"` in `regime_counts_all`,
    #    rendered report, OR Figure 6!
    unv_pres_root = tmp_path / "unv_pres"
    (unv_pres_root / "unp-linear").mkdir(parents=True)
    st_pl = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_pl["seat"]["Agent-1"]["coin"] = 10_000
    sc_pl, w_pl = int(E.score(st_pl)), int(E.wealth(st_pl))
    sha_pl = hashlib.sha256(_write_synthetic_run_sqlite(
        unv_pres_root / "unp-linear" / "run.sqlite", st_pl, score_d90=sc_pl - 1000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    ser_lin = {str(d): sc_pl + (d - 100) * 500 for d in range(100, 401)}
    (unv_pres_root / "unp-linear" / "machine_only.json").write_text(json.dumps({"to": 400, "series": ser_lin}), encoding="utf-8")
    c4_pl = compute_c4_act2(
        [{
            "run_name": "unp-linear", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_pl, "score": sc_pl, "n_buildings_d100": len(st_pl["buildings"]),
            "accounting": {"score_d90": sc_pl - 1000, "wealth_d100": w_pl},
        }],
        runs_dir=unv_pres_root, backfill_cache_path=tmp_path / "bf_pl.json", nostop_cache_path=tmp_path / "ns_pl.json",
        checkpoints_dir=tmp_path / "ck_pl", run_missing_backfills=False, strict_prespecified_ids=False,
    )
    assert c4_pl["per_run_act2"][0]["regime"] == "linear"  # raw viewer preserved on per-run record
    assert c4_pl["per_run_act2"][0]["outcome_verified"] is False and c4_pl["per_run_act2"][0]["regime_observed_valid"] is False
    assert c4_pl["coverage_summary"]["regime_counts_all"] == {"unverified_or_missing": 1}
    assert c4_pl["coverage_summary"]["symmetric_regime_080_125_counts_all"] == {"unverified_or_missing": 1}
    assert c4_pl["coverage_summary"]["raw_viewer_regime_counts_all"] == {"linear": 1}
    res_mock = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    res_mock["pillar_c"]["c4_act2"] = c4_pl
    md_unv = render_report(res_mock)
    reg_line = next(line for line in md_unv.splitlines() if "Stopping-Protocol Regimes" in line)
    assert "unverified_or_missing" in reg_line and "'linear': 1" not in reg_line
    fig6_dir = tmp_path / "fig6_unv"
    fig6_dir.mkdir(parents=True, exist_ok=True)
    fig6_unv = fig6_act2_persistence_and_seam(res_mock, fig6_dir)
    assert fig6_unv.exists() and fig6_unv.stat().st_size > 10_000

    # 4. Sol R13 P1-1: Single shared stall predicate agrees at `prev=9007199254740993, cur=9016206453995733`!
    assert act2_mod._is_stall_day(9007199254740993, 9016206453995733) is True
    assert act2_mod._recompute_flat_and_first_stall({100: 9007199254740993, 101: 9016206453995733}, 101) == (1, None)

    # 5. Sol R13 P1-2 / Opus R13 P1-6: `guarded_surplus_capture` rejects empty `resource_budget=""`, `horizon=0`, and mismatched `substrate_id`!
    sub_ok = {"substrate_id": "sub_a", "alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0}
    m_empty = {"substrate_id": "sub_a", "horizon": 100, "k": 5, "resource_budget": "", "estimand": "score"}
    r_empty = guarded_surplus_capture(150.0, 100.0, 200.0, substrate=sub_ok, meta_y=m_empty, meta_a=m_empty, meta_o=m_empty)
    assert r_empty["status"] == "incommensurate_inputs" and r_empty["eta"] is None
    m_h0 = {**m_empty, "resource_budget": "100d", "horizon": 0}
    assert guarded_surplus_capture(150.0, 100.0, 200.0, substrate=sub_ok, meta_y=m_h0, meta_a=m_h0, meta_o=m_h0)["status"] == "incommensurate_inputs"
    m_sub_mis = {"substrate_id": "sub_other", "horizon": 100, "k": 5, "resource_budget": "100d", "estimand": "score"}
    assert guarded_surplus_capture(150.0, 100.0, 200.0, substrate=sub_ok, meta_y=m_sub_mis, meta_a=m_sub_mis, meta_o=m_sub_mis)["status"] == "incommensurate_inputs"

    # 6. Sol R13 P0-3 + Opus R13 P1-1: `run_pipeline` rejects NTFS junction on output_dir BEFORE ANY write/load,
    #    AND canonical gate rejects unverified outcomes even when `malformed_runs_quarantined == 0`!
    j_target = tmp_path / "j_real_target"
    j_target.mkdir()
    j_parent = tmp_path / "j_parent_link"
    if os.name == "nt":
        subprocess.run(["cmd", "/c", "mklink", "/J", str(j_parent), str(j_target)], check=True, capture_output=True)
    else:
        os.symlink(j_target, j_parent, target_is_directory=True)
    j_nested_out = j_parent / "sub_out"
    called_telemetry = {"n": 0}
    monkeypatch.setattr(cli_mod, "load_corpus_telemetry", lambda *a, **kw: called_telemetry.__setitem__("n", called_telemetry["n"] + 1))
    try:
        with pytest.raises(RuntimeError, match="reparse point"):
            cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=j_nested_out)
        assert called_telemetry["n"] == 0 and not j_nested_out.exists()
    finally:
        if os.name == "nt":
            os.rmdir(j_parent)
        else:
            j_parent.unlink()
    monkeypatch.undo()

    # Canonical publication gate check (Opus R13 P1-1): unverified outcome blocks canonical publish even when malformed==0!
    gate_out = tmp_path / "gate_out"
    res_snap_r13 = json.loads(RESULTS_JSON.read_bytes().decode("utf-8"))
    monkeypatch.setattr(cli_mod, "capture_protected_manifest", lambda _r: dict(res_snap_r13["protected_manifest_before"]))
    monkeypatch.setattr(cli_mod, "capture_runtime_environment", lambda: dict(res_snap_r13["environment"]))
    monkeypatch.setattr(cli_mod, "load_corpus_telemetry", lambda *a, **kw: {"runs": [], "census": {"cache_hits": 0, "cache_misses": 0}})
    monkeypatch.setattr(cli_mod, "replay_run_through_runner_path", lambda *a, **kw: {"days_matched": 100, "final_state_bit_equal": True, "wake_prompt_hashes_matched": 0, "wake_prompt_hashes_checked": 0, "lookup_prompt_hashes_matched": 0, "lookup_prompt_hashes_checked": 0, "lookup_steps_replayed": 0})
    monkeypatch.setattr(cli_mod, "run_control_sweep", lambda: {"runs": []})
    monkeypatch.setattr(cli_mod, "compute_pillar_a", lambda _r, _c: {"headline_counts": {"prespecified_cells_complete": True}})
    monkeypatch.setattr(cli_mod, "compute_pillar_b", lambda _r, _pa: {})
    monkeypatch.setattr(cli_mod, "compute_c1_resources", lambda _r: {})
    monkeypatch.setattr(cli_mod, "compute_c2_channels", lambda _r: {})
    monkeypatch.setattr(cli_mod, "compute_c3_heterogeneity", lambda _r: {})
    monkeypatch.setattr(
        cli_mod, "compute_c4_act2",
        lambda *a, **kw: {
            "coverage_summary": {
                "total_runs": 148, "malformed_runs_quarantined": 0,
                "outcome_verified_count": 147, "unassigned_quarantined_count": 0,
                "unverified_caller_excluded_count": 0, "cell_denominator_scope": "frozen_148_roster",
            }
        },
    )
    with pytest.raises(RuntimeError, match="outcome_verified_count=147/148"):
        cli_mod.run_pipeline(output_dir=gate_out)
    monkeypatch.undo()

    # 7. Sol R13 P1-5: Standalone frozen roster enforcement AND subset denominator labeling!
    with pytest.raises(RuntimeError, match="Frozen 148-run Act II roster mismatch"):
        compute_c4_act2(
            [sol_rec], runs_dir=RUNS_DIR, backfill_cache_path=tmp_path / "bf_fr.json",
            nostop_cache_path=tmp_path / "ns_fr.json", checkpoints_dir=tmp_path / "ck_fr",
            run_missing_backfills=False, require_frozen_roster=True,
        )
    c4_sub = compute_c4_act2(
        [sol_rec], runs_dir=RUNS_DIR, backfill_cache_path=tmp_path / "bf_sub.json",
        nostop_cache_path=tmp_path / "ns_sub.json", checkpoints_dir=tmp_path / "ck_sub",
        run_missing_backfills=False, require_frozen_roster=False, strict_prespecified_ids=False,
    )
    assert c4_sub["coverage_summary"]["cell_denominator_scope"] == "caller_supplied_subset"
    assert c4_sub["coverage_summary"]["missing_frozen_roster_runs_count"] == 147
    assert c4_sub["cell_act2_table"][0]["denominator_scope"] == "caller_supplied_subset"

    # 8. Sol R13 P1-4 / Opus R13 P1-6: Barrier-contended 2-subprocess lock test on BOTH `_publish_immutable_release`
    #    AND same-run `_act2_sim_worker` checkpoint lifecycle!
    bar_dir = tmp_path / "barrier_mp"
    bar_dir.mkdir()
    pub_out = bar_dir / "pub_out"
    ckpt_shared = bar_dir / "ckpt_shared"

    def _mk_stage(tag: str) -> tuple[Path, dict[str, str]]:
        sd = bar_dir / f"st_{tag}"
        shas = _clone_canonical_stage(sd, tag)
        return sd, shas

    sb1, shb1 = _mk_stage("BAR1")
    sb2, shb2 = _mk_stage("BAR2")
    ready1, ready2, go_file = bar_dir / "ready1", bar_dir / "ready2", bar_dir / "go"
    bar_code = "\n".join([
        "import json, sys, time",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod, act2 as act2_mod",
        "tag, st_s, out_s, shas_j, run_s, ck_s, ext_s, rdy_s, go_s = sys.argv[1:10]",
        "Path(rdy_s).write_text('1', encoding='utf-8')",
        "while not Path(go_s).exists():",
        "    time.sleep(0.005)",
        "ptr = cli_mod._publish_immutable_release(Path(st_s), Path(out_s), version='11.2.0', publication_mode='canonical_complete', expected_csv_shas=json.loads(shas_j))",
        "_, _, _, slim = act2_mod._act2_sim_worker((run_s, True, 1, ck_s, ext_s))",
        "print(json.dumps({'ptr': ptr, 'ckpt_sha': slim['checkpoint_sha256'], 'd101': slim['series']['101']}))",
    ])
    env_b = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}" if os.environ.get("PYTHONPATH") else str(REPO_ROOT)),
    }
    pa = subprocess.Popen(
        [sys.executable, "-c", bar_code, "BAR1", str(sb1), str(pub_out), json.dumps(shb1),
         str(unp_root / "unp-sim-run"), str(ckpt_shared), ext_sha, str(ready1), str(go_file)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_b,
    )
    pb = subprocess.Popen(
        [sys.executable, "-c", bar_code, "BAR2", str(sb2), str(pub_out), json.dumps(shb2),
         str(unp_root / "unp-sim-run"), str(ckpt_shared), ext_sha, str(ready2), str(go_file)],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_b,
    )
    t_wait = time.monotonic() + 20.0
    while not (ready1.exists() and ready2.exists()) and time.monotonic() < t_wait:
        if pa.poll() is not None or pb.poll() is not None:
            break
        time.sleep(0.01)
    if not (ready1.exists() and ready2.exists()):
        go_file.write_text("ABORT", encoding="utf-8")
        oa, ea = pa.communicate(timeout=10)
        ob, eb = pb.communicate(timeout=10)
        raise AssertionError(f"Barrier children failed to reach ready state: pa=({pa.returncode}, {ea!r}), pb=({pb.returncode}, {eb!r})")
    go_file.write_text("GO", encoding="utf-8")
    oa, ea = pa.communicate(timeout=60)
    ob, eb = pb.communicate(timeout=60)
    assert pa.returncode == 0, f"BAR1 failed: {ea}"
    assert pb.returncode == 0, f"BAR2 failed: {eb}"
    ra, rb = json.loads(oa.strip()), json.loads(ob.strip())
    assert ra["d101"] == rb["d101"] == int(true_sim["series"]["101"])
    assert ra["ckpt_sha"] == rb["ckpt_sha"] and len(ra["ckpt_sha"]) == 64
    assert cli_mod.verify_release_mirror(pub_out)["ok"] is True
    assert len(cli_mod.verify_release_mirror(pub_out)["generations_verified"]) == 2
    assert not list(ckpt_shared.glob("*.tmp"))


def test_round14_p0_p1_rules_switches_report_fig6_stage_junction_recovery_pointer_and_contention(tmp_path: Path, monkeypatch):
    """Verify EVERY Round 14 Sol P0-1..5, Sol P1-1..4, and Opus P1-1..9 fix end-to-end."""
    import sys
    from tools.v11_2 import act2 as act2_mod

    cache_path = DOCS_V112_DIR / "run_telemetry_cache.json"
    if not (cache_path.exists() and RESULTS_JSON.exists()):
        pytest.skip("Required v11.2 artifacts not present")
    all_cache = json.loads(cache_path.read_text(encoding="utf-8"))["runs"]
    all_148_runs = [v["data"] for v in all_cache.values()]
    ext_sha = _extend_py_sha256(REPO_ROOT)

    # 1. Sol R14 P0-1 + Opus R14 P1-2: Contradictory state/config switches, non-hex rules_sha256 ("z"*64),
    #    historical cohort N<3 replay rejection, and `eridu/extend.py` SHA-256 verification!
    r1_root = tmp_path / "r14_rules"
    # 1a. Config declares traders="waves" & canonical rules, while state uses traders="off" -> MUST fail closed!
    (r1_root / "bad-sw-run").mkdir(parents=True)
    sw_off = {**CANONICAL_SWITCHES, "traders": "off"}
    st_off = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=sw_off)
    st_off["seat"]["Agent-1"]["coin"] = 20_000
    sc_off, w_off = int(E.score(st_off)), int(E.wealth(st_off))
    sha_off = hashlib.sha256(_write_synthetic_run_sqlite(
        r1_root / "bad-sw-run" / "run.sqlite", st_off, score_d90=sc_off - 1000,
        model="gpt-6.2-sol@medium", rules_sha=CANONICAL_RULES_SHA256, cfg_switches=dict(CANONICAL_SWITCHES),
    ).encode("utf-8")).hexdigest()
    c4_sw = compute_c4_act2(
        [{
            "run_name": "bad-sw-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_off, "score": sc_off, "n_buildings_d100": len(st_off["buildings"]),
            "accounting": {"score_d90": sc_off - 1000, "wealth_d100": w_off},
        }],
        runs_dir=r1_root, backfill_cache_path=tmp_path / "bf_sw.json", nostop_cache_path=tmp_path / "ns_sw.json",
        checkpoints_dir=tmp_path / "ck_sw", max_building_days=50, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_sw["per_run_act2"][0]["identity_authenticated"] is False
    assert c4_sw["per_run_act2"][0]["outcome_verified"] is False
    assert c4_sw["cell_act2_table"] == []

    # 1b. Non-hex rules_sha256 ("z"*64) MUST fail closed (`identity_authenticated=False`, excluded from cells)!
    (r1_root / "bad-hex-run").mkdir(parents=True)
    st_hx = E.new_state(["Agent-1", "Agent-2"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_hx, w_hx = int(E.score(st_hx)), int(E.wealth(st_hx))
    sha_hx = hashlib.sha256(_write_synthetic_run_sqlite(
        r1_root / "bad-hex-run" / "run.sqlite", st_hx, score_d90=sc_hx - 1000,
        model="gpt-6.2-sol@medium", rules_sha="z" * 64,
    ).encode("utf-8")).hexdigest()
    c4_hx = compute_c4_act2(
        [{
            "run_name": "bad-hex-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": "z" * 12, "rules_sha256": "z" * 64,
            "day100_state_sha256": sha_hx, "score": sc_hx, "n_buildings_d100": len(st_hx["buildings"]),
            "accounting": {"score_d90": sc_hx - 1000, "wealth_d100": w_hx},
        }],
        runs_dir=r1_root, backfill_cache_path=tmp_path / "bf_hx.json", nostop_cache_path=tmp_path / "ns_hx.json",
        checkpoints_dir=tmp_path / "ck_hx", max_building_days=50, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_hx["per_run_act2"][0]["identity_authenticated"] is False
    assert c4_hx["per_run_act2"][0]["outcome_verified"] is False
    assert c4_hx["cell_act2_table"] == []

    # 1c. Historical cohort (`5825bb0c5b87...`) at N=2 (< 3) MUST NOT be certified via fresh live replay!
    hist_sha = next(iter(act2_mod.HISTORICAL_EQUIVALENT_N3_RULES_SHA256))
    (r1_root / "hist-n2-run").mkdir(parents=True)
    sha_h2 = hashlib.sha256(_write_synthetic_run_sqlite(
        r1_root / "hist-n2-run" / "run.sqlite", st_hx, score_d90=sc_hx - 1000,
        model="gpt-6.2-sol@medium", rules_sha=hist_sha,
    ).encode("utf-8")).hexdigest()
    c4_h2 = compute_c4_act2(
        [{
            "run_name": "hist-n2-run", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            "rules_cohort": hist_sha[:12], "rules_sha256": hist_sha,
            "day100_state_sha256": sha_h2, "score": sc_hx, "n_buildings_d100": len(st_hx["buildings"]),
            "accounting": {"score_d90": sc_hx - 1000, "wealth_d100": w_hx},
        }],
        runs_dir=r1_root, backfill_cache_path=tmp_path / "bf_h2.json", nostop_cache_path=tmp_path / "ns_h2.json",
        checkpoints_dir=tmp_path / "ck_h2", max_building_days=50, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_h2["per_run_act2"][0]["outcome_verified"] is False
    assert c4_h2["per_run_act2"][0]["stop_termination_status"] == "unverified_engine_or_cohort_rules"
    assert act2_mod._live_engine_matches_verified_rules(hist_sha, n_seats=2, state_switches=CANONICAL_SWITCHES) is False
    assert act2_mod._live_engine_matches_verified_rules(hist_sha, n_seats=3, state_switches=CANONICAL_SWITCHES) is True

    # 1d. Opus R14 P1-2: Drifted `eridu/extend.py` digest fails `_live_engine_matches_verified_rules`!
    monkeypatch.setattr(act2_mod, "TRUSTED_EXTEND_PY_SHA256", "0" * 64)
    assert act2_mod._live_engine_matches_verified_rules(CANONICAL_RULES_SHA256, n_seats=1, state_switches=CANONICAL_SWITCHES) is False
    monkeypatch.undo()

    # 2. Sol R14 P0-2 + Opus R14 P1-3/P1-4: Report cap denominator ignores unauthenticated rows, Figure 6 fails closed
    #    on omitted verification flags & renders viewer-valid `undefined` regime, and CSV includes verification cols!
    res_base = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    res_extra_unauth = json.loads(json.dumps(res_base))
    res_extra_unauth["pillar_c"]["c4_act2"]["per_run_act2"].append({
        "run_name": "forged-unauth-astra-solo", "model": "gpt-6.2-astra@medium", "n": 1, "seed": "1",
        "identity_authenticated": False, "outcome_verified": False, "regime_observed_valid": False,
        "fixed_horizon_d400_termination": "completed_d400",
    })
    md_extra = render_report(res_extra_unauth)
    assert "`7 / 10` matched solos" in md_extra and "`7 / 11`" not in md_extra

    # Figure 6 fail-closed on omitted flags + `undefined` regime support!
    res_fig6_probe = json.loads(json.dumps(res_base))
    res_fig6_probe["pillar_c"]["c4_act2"]["cell_act2_table"] = [{
        "model": "gpt-6.2-sol@medium", "n": 2, "n_runs": 2, "u_regime": 1, "u_d400": 1,
        "regimes_observed": {"undefined": 1}, "accel_frac_bounds": [0.0, 0.5],
        "linear_frac_bounds": [0.0, 0.5], "d400_bounds_status": "incomplete_or_malformed",
    }]
    res_fig6_probe["pillar_c"]["c4_act2"]["per_run_act2"] = [
        {
            "run_name": "omitted-flags-cap", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "1",
            # Deliberately OMIT `identity_authenticated` and `outcome_verified`!
            "stop_termination_status": "administrative_work_cap", "seam_slope_ratio": 2.75,
        },
        {
            "run_name": "valid-undef", "model": "gpt-6.2-sol@medium", "n": 2, "seed": "2",
            "identity_authenticated": True, "outcome_verified": True, "regime_observed_valid": True,
            "regime": "undefined", "stop_termination_status": "completed_d400", "seam_slope_ratio": None,
        },
    ]
    res_fig6_probe["pillar_c"]["c4_act2"]["coverage_summary"]["cell_runs_total"] = 2
    res_fig6_probe["pillar_c"]["c4_act2"]["coverage_summary"]["cell_u_d400"] = 1
    f6_dir = tmp_path / "f6_probe"
    f6_dir.mkdir()
    # Spy on ax.barh & ax.scatter via matplotlib axes inside fig6
    import matplotlib.pyplot as plt_mod
    captured_figs = []
    orig_close = plt_mod.close
    def _capture_close(fig=None):
        if fig is not None:
            captured_figs.append(fig)
        return orig_close(fig)
    monkeypatch.setattr(plt_mod, "close", _capture_close)
    out_f6 = fig6_act2_persistence_and_seam(res_fig6_probe, f6_dir)
    monkeypatch.undo()
    assert out_f6.exists() and len(captured_figs) == 1
    ax0, ax1 = captured_figs[0].axes[0], captured_figs[0].axes[1]
    labels_a = [c.get_label() for c in ax0.containers]
    assert "Undefined (early<=0)" in labels_a
    assert "Work-Capped (u_regime)" not in labels_a  # omitted flags MUST fail closed!
    assert len(ax1.collections) == 0  # omitted flags MUST NOT plot seam marker at 2.75!

    # Opus R14 P1-3: `act2_persistence.csv` includes all verification columns!
    csv_hdr = (TABLES_DIR / "act2_persistence.csv").read_text(encoding="utf-8").splitlines()[0].split(",")
    assert {
        "identity_authenticated", "cell_assignment", "outcome_verified",
        "regime_observed_valid", "binding_evidence", "malformed_reason",
    } <= set(csv_hdr)

    # 3. Sol R14 P0-3: Staging directory reached through a Windows NTFS junction ancestor MUST be rejected BEFORE writing `release_manifest.json`!
    def _mk_stage_dir(sd: Path, tag: str, *, publication_mode: str = "canonical_complete") -> dict[str, str]:
        return _clone_canonical_stage(sd, tag, publication_mode=publication_mode)

    real_stage_parent = tmp_path / "real_st_parent"
    real_stage = real_stage_parent / "stage"
    sh_j = _mk_stage_dir(real_stage, "JSTAGE")
    j_st_link = tmp_path / "j_stage_ancestor"
    if os.name == "nt":
        subprocess.run(["cmd", "/c", "mklink", "/J", str(j_st_link), str(real_stage_parent)], check=True, capture_output=True)
    else:
        os.symlink(real_stage_parent, j_st_link, target_is_directory=True)
    clean_out = tmp_path / "clean_out_r14"
    try:
        with pytest.raises(RuntimeError, match="reparse point"):
            cli_mod._publish_immutable_release(
                j_st_link / "stage", clean_out, version="11.2.0",
                publication_mode="canonical_complete", expected_csv_shas=sh_j,
            )
        assert not (real_stage / cli_mod.RELEASE_MANIFEST_NAME).exists()
        assert not (clean_out / cli_mod.RELEASE_POINTER_NAME).exists()
    finally:
        if os.name == "nt":
            os.rmdir(j_st_link)
        else:
            j_st_link.unlink()

    # 4. Sol R14 P0-4: `recover_release_mirror()` running while another publisher owns `.staging_*` (paused at first `_fsync_file`)
    #    MUST NOT delete the active publisher's stage (while STILL cleaning dead unowned `.staging_dead` & `.backup_dead`)!
    rec_out = tmp_path / "rec_active_stage"
    st_v1 = tmp_path / "st_rec_v1"
    sh_v1 = _mk_stage_dir(st_v1, "RV1")
    cli_mod._publish_immutable_release(st_v1, rec_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_v1)

    active_stage = rec_out / ".staging_active_live"
    sh_v2 = _mk_stage_dir(active_stage, "RV2")
    dead_stage = rec_out / ".staging_dead_crashed"
    dead_stage.mkdir()
    (dead_stage / "orphan.txt").write_text("dead", encoding="utf-8")
    dead_backup = rec_out / ".backup_dead_crashed"
    dead_backup.mkdir()

    fsync_entered = threading.Event()
    fsync_release = threading.Event()
    orig_fsync = cli_mod._fsync_file
    def _pause_first_fsync(p: Path) -> None:
        if active_stage.name in str(p) and not fsync_entered.is_set():
            fsync_entered.set()
            fsync_release.wait(timeout=15.0)
        return orig_fsync(p)
    monkeypatch.setattr(cli_mod, "_fsync_file", _pause_first_fsync)
    pub_err: list[Exception] = []
    pub_res: list[dict] = []
    def _run_paused_pub():
        try:
            pub_res.append(
                cli_mod._publish_immutable_release(
                    active_stage, rec_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_v2
                )
            )
        except Exception as exc:
            pub_err.append(exc)
    t_pub = threading.Thread(target=_run_paused_pub)
    t_pub.start()
    assert fsync_entered.wait(timeout=10.0)
    # Run recovery WHILE publisher holds `.staging_active_live`!
    cli_mod.recover_release_mirror(rec_out)
    assert active_stage.exists()  # Live stage preserved!
    assert not dead_stage.exists() and not dead_backup.exists()  # Dead remnants cleaned!
    fsync_release.set()
    t_pub.join(timeout=15.0)
    monkeypatch.undo()
    assert not pub_err, f"Paused publisher failed after concurrent recovery: {pub_err}"
    assert len(pub_res) == 1
    assert cli_mod.verify_release_mirror(rec_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 5. Sol R14 P0-5 + Opus R14 P1-1: Tampered pointer metadata (`release_id`, `publication_mode`, `artifact_count`)
    #    with intact `release_relpath` & `manifest_sha256` MUST fail; diagnostic mode fails `require_canonical=True`
    #    and refuses overwriting canonical `DOCS_V112_DIR`!
    ptr_file = rec_out / cli_mod.RELEASE_POINTER_NAME
    orig_ptr_bytes = ptr_file.read_bytes()
    orig_ptr = json.loads(orig_ptr_bytes.decode("utf-8"))
    for bad_patch in (
        {"release_id": "rel_forged_id"},
        {"publication_mode": "diagnostic_incomplete"},
        {"artifact_count": 99},
    ):
        ptr_file.write_bytes((json.dumps({**orig_ptr, **bad_patch}, indent=2) + "\n").encode("utf-8"))
        with pytest.raises(RuntimeError):
            cli_mod.verify_release_mirror(rec_out)
    ptr_file.write_bytes(orig_ptr_bytes)
    assert cli_mod.verify_release_mirror(rec_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    diag_out = tmp_path / "diag_pub_out"
    st_dg = tmp_path / "st_diag"
    sh_dg = _mk_stage_dir(st_dg, "DIAG", publication_mode="diagnostic_incomplete")
    cli_mod._publish_immutable_release(st_dg, diag_out, version="11.2.0", publication_mode="diagnostic_incomplete", expected_csv_shas=sh_dg)
    v_diag = cli_mod.verify_release_mirror(diag_out, require_canonical=True)
    assert v_diag["ok"] is False and "non_canonical_publication_mode:diagnostic_incomplete" in v_diag["mismatches"]
    with pytest.raises(RuntimeError, match="Refusing diagnostic"):
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=DOCS_V112_DIR)

    # 6. Sol R14 P1-1: Cap-2 worker does NOT overwrite Cap-1 checkpoint, AND cap-1 standalone C4 succeeds cleanly without raising on D110!
    cap_root = tmp_path / "cap_iso"
    (cap_root / "cap-iso-run").mkdir(parents=True)
    st_ci = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_ci["seat"]["Agent-1"]["coin"] = 30_000
    for _ in range(100):
        op = E.open_day(st_ci)
        st_ci, _ = E.resolve_day(op, {s: {} for s in op["today"]["awake"]})
    sc_ci, w_ci = int(E.score(st_ci)), int(E.wealth(st_ci))
    sha_ci = hashlib.sha256(_write_synthetic_run_sqlite(
        cap_root / "cap-iso-run" / "run.sqlite", st_ci, score_d90=sc_ci - 1000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    ck_iso = tmp_path / "ck_iso"
    _, _, _, s_cap1 = act2_mod._act2_sim_worker((str(cap_root / "cap-iso-run"), True, 1, str(ck_iso), ext_sha))
    cp1 = _checkpoint_path(ck_iso, "cap-iso-run", True, 1)
    cp1_bytes_before = cp1.read_bytes()
    _, _, _, s_cap2 = act2_mod._act2_sim_worker((str(cap_root / "cap-iso-run"), True, 10, str(ck_iso), ext_sha))
    assert cp1.read_bytes() == cp1_bytes_before  # cap-10 worker left cap-1 checkpoint 100% intact!
    assert _checkpoint_path(ck_iso, "cap-iso-run", True, 10).exists()
    c4_cap1 = compute_c4_act2(
        [{
            "run_name": "cap-iso-run", "model": "gpt-6.2-sol@medium", "n": 1, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_ci, "score": sc_ci, "n_buildings_d100": len(st_ci["buildings"]),
            "accounting": {"score_d90": sc_ci - 1000, "wealth_d100": w_ci},
        }],
        runs_dir=cap_root, backfill_cache_path=tmp_path / "bf_ci.json", nostop_cache_path=tmp_path / "ns_ci.json",
        checkpoints_dir=ck_iso, max_building_days=1, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_cap1["per_run_act2"][0]["stop_last_day"] == 101 and c4_cap1["per_run_act2"][0]["outcome_verified"] is True

    # 7. Sol R14 P1-2 + Opus R14 P1-8: Standalone frozen roster rejects 149 rows (148 + 1 extra) BEFORE work; non-frozen labels `non_canonical_roster`!
    extra_row = {**all_148_runs[0], "run_name": "extra-149th-run"}
    with pytest.raises(RuntimeError, match="extra=1"):
        compute_c4_act2(
            all_148_runs + [extra_row], runs_dir=RUNS_DIR,
            backfill_cache_path=tmp_path / "bf_149.json", nostop_cache_path=tmp_path / "ns_149.json",
            checkpoints_dir=tmp_path / "ck_149", run_missing_backfills=False, require_frozen_roster=True,
        )
    c4_extra = compute_c4_act2(
        [extra_row], runs_dir=tmp_path,
        backfill_cache_path=tmp_path / "bf_ex.json", nostop_cache_path=tmp_path / "ns_ex.json",
        checkpoints_dir=tmp_path / "ck_ex", run_missing_backfills=False, require_frozen_roster=False, strict_prespecified_ids=False,
    )
    assert c4_extra["coverage_summary"]["cell_denominator_scope"] == "non_canonical_roster"

    # 8. Sol R14 P1-3: Explicit `substrate_id=None` fails closed AND exact large-integer `2^53` surplus computes exact `eta=2.0`!
    meta_ok = {"substrate_id": "sub_a", "horizon": 100, "k": 5, "resource_budget": "100d", "estimand": "score"}
    r_null_sub = guarded_surplus_capture(
        150.0, 100.0, 200.0,
        substrate={"substrate_id": None, "alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0},
        meta_y=meta_ok, meta_a=meta_ok, meta_o=meta_ok,
    )
    assert r_null_sub["status"] == "incommensurate_inputs" and r_null_sub["eta"] is None
    big_a = 1 << 53
    r_big_int = guarded_surplus_capture(
        big_a + 2, big_a, big_a + 1,
        substrate={"substrate_id": "sub_a", "alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0},
        meta_y=meta_ok, meta_a=meta_ok, meta_o=meta_ok, min_rel_surplus=0.0,
    )
    assert r_big_int["status"] == "valid" and r_big_int["eta"] == 2.0 and r_big_int["exceeds_reference_oracle"] is True

    # 9. Sol R14 P1-4: True provable OS lock contention at BOTH `_publish_lock` AND `_act2_sim_worker` checkpoint lock!
    ct_dir = tmp_path / "provable_contention"
    ct_dir.mkdir()
    pub_ct_out = ct_dir / "pub_ct"
    ck_ct_dir = ct_dir / "ck_ct"
    st_ca = ct_dir / "st_ca"
    st_cb = ct_dir / "st_cb"
    sh_ca = _mk_stage_dir(st_ca, "CTA")
    sh_cb = _mk_stage_dir(st_cb, "CTB")

    # 9a. Publish-lock contention (Sol R15 P1-2): contender proves a REAL OS lock collision on `.publish.lock` BEFORE signaling holder!
    pub_held, pub_attempt = ct_dir / "pub_held", ct_dir / "pub_attempt"
    pub_holder_code = "\n".join([
        "import json, sys, time",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st_s, out_s, shas_j, held_s, att_s = sys.argv[1:6]",
        "orig_val = cli_mod.validate_release_directory",
        "def _hold_in_lock(d, **kw):",
        "    res = orig_val(d, **kw)",
        "    if kw.get('verify_manifest'):",
        "        Path(held_s).write_text('1', encoding='utf-8')",
        "        t0 = time.monotonic()",
        "        while not Path(att_s).exists() and time.monotonic() - t0 < 15.0: time.sleep(0.01)",
        "        time.sleep(0.15)",
        "    return res",
        "cli_mod.validate_release_directory = _hold_in_lock",
        "ptr = cli_mod._publish_immutable_release(Path(st_s), Path(out_s), version='11.2.0', publication_mode='canonical_complete', expected_csv_shas=json.loads(shas_j))",
        "print(json.dumps(ptr))",
    ])
    pub_contender_code = "\n".join([
        "import json, os, sys, time",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st_s, out_s, shas_j, held_s, att_s = sys.argv[1:6]",
        "t0 = time.monotonic()",
        "while not Path(held_s).exists() and time.monotonic() - t0 < 15.0: time.sleep(0.01)",
        "lock_p = Path(out_s) / '.publish.lock'",
        "collision_observed = False",
        "with lock_p.open('r+b') as fh:",
        "    fh.seek(0)",
        "    try:",
        "        if os.name == 'nt':",
        "            import msvcrt; msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1); fh.seek(0); msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)",
        "        else:",
        "            import fcntl; fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB); fcntl.flock(fh.fileno(), fcntl.LOCK_UN)",
        "    except OSError:",
        "        collision_observed = True",
        "Path(att_s).write_text('1', encoding='utf-8')",
        "ptr = cli_mod._publish_immutable_release(Path(st_s), Path(out_s), version='11.2.0', publication_mode='canonical_complete', expected_csv_shas=json.loads(shas_j))",
        "print(json.dumps({'collision_observed': collision_observed, 'ptr': ptr}))",
    ])
    env_ct = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}" if os.environ.get("PYTHONPATH") else str(REPO_ROOT)),
    }
    ph = subprocess.Popen([sys.executable, "-c", pub_holder_code, str(st_ca), str(pub_ct_out), json.dumps(sh_ca), str(pub_held), str(pub_attempt)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_ct)
    pc = subprocess.Popen([sys.executable, "-c", pub_contender_code, str(st_cb), str(pub_ct_out), json.dumps(sh_cb), str(pub_held), str(pub_attempt)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_ct)
    oh, eh = ph.communicate(timeout=60)
    oc, ec = pc.communicate(timeout=60)
    assert ph.returncode == 0, f"pub holder failed: {eh}"
    assert pc.returncode == 0, f"pub contender failed: {ec}"
    res_pc = json.loads(oc.strip())
    assert res_pc["collision_observed"] is True  # Proves observed OS lock collision on `.publish.lock`!
    assert cli_mod.verify_release_mirror(pub_ct_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 9b. Checkpoint-lifecycle lock contention (Sol R15 P1-2): contender proves a REAL OS lock collision on the cap-1 checkpoint lock!
    ck_held, ck_attempt = ct_dir / "ck_held", ct_dir / "ck_attempt"
    ck_holder_code = "\n".join([
        "import json, sys, time",
        "from pathlib import Path",
        "from tools.v11_2 import act2 as act2_mod",
        "run_s, ck_s, ext_s, held_s, att_s = sys.argv[1:6]",
        "orig_save = act2_mod.save_checkpoint_atomic",
        "def _hold_ckpt(p, payload):",
        "    sha = orig_save(p, payload)",
        "    Path(held_s).write_text('1', encoding='utf-8')",
        "    t0 = time.monotonic()",
        "    while not Path(att_s).exists() and time.monotonic() - t0 < 15.0: time.sleep(0.01)",
        "    time.sleep(0.15)",
        "    return sha",
        "act2_mod.save_checkpoint_atomic = _hold_ckpt",
        "_, _, _, slim = act2_mod._act2_sim_worker((run_s, True, 1, ck_s, ext_s))",
        "print(json.dumps({'ckpt_sha': slim['checkpoint_sha256']}))",
    ])
    ck_contender_code = "\n".join([
        "import json, os, sys, time",
        "from pathlib import Path",
        "from tools.v11_2 import act2 as act2_mod",
        "run_s, ck_s, ext_s, held_s, att_s = sys.argv[1:6]",
        "t0 = time.monotonic()",
        "while not Path(held_s).exists() and time.monotonic() - t0 < 15.0: time.sleep(0.01)",
        "lock_p = Path(ck_s) / f'.{Path(run_s).name}.stop.cap1.ckpt.lock'",
        "collision_observed = False",
        "with lock_p.open('r+b') as fh:",
        "    fh.seek(0)",
        "    try:",
        "        if os.name == 'nt':",
        "            import msvcrt; msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1); fh.seek(0); msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)",
        "        else:",
        "            import fcntl; fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB); fcntl.flock(fh.fileno(), fcntl.LOCK_UN)",
        "    except OSError:",
        "        collision_observed = True",
        "Path(att_s).write_text('1', encoding='utf-8')",
        "_, _, _, slim = act2_mod._act2_sim_worker((run_s, True, 1, ck_s, ext_s))",
        "print(json.dumps({'collision_observed': collision_observed, 'ckpt_sha': slim['checkpoint_sha256']}))",
    ])
    ch = subprocess.Popen([sys.executable, "-c", ck_holder_code, str(cap_root / "cap-iso-run"), str(ck_ct_dir), ext_sha, str(ck_held), str(ck_attempt)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_ct)
    cc = subprocess.Popen([sys.executable, "-c", ck_contender_code, str(cap_root / "cap-iso-run"), str(ck_ct_dir), ext_sha, str(ck_held), str(ck_attempt)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env_ct)
    och, ech = ch.communicate(timeout=60)
    occ, ecc = cc.communicate(timeout=60)
    assert ch.returncode == 0, f"ckpt holder failed: {ech}"
    assert cc.returncode == 0, f"ckpt contender failed: {ecc}"
    res_ch, res_cc = json.loads(och.strip()), json.loads(occ.strip())
    assert res_cc["collision_observed"] is True  # Proves observed OS lock collision on checkpoint lifecycle lock!
    assert res_ch["ckpt_sha"] == res_cc["ckpt_sha"] and len(res_cc["ckpt_sha"]) == 64


def test_round15_p0_p1_lf_digests_extensions_table_recovery_handoff_results_mode_and_multicap(tmp_path: Path, monkeypatch):
    """Verify EVERY Round 15 Opus P0-1, Sol P0-1..3, Sol P1-1..5, and Opus P1-1..7 fix end-to-end."""
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2 import controls as ctrl_mod

    # 1. Opus R15 P0-1 & P1-1: CRLF vs LF checkout invariance for `extend.py`, `bots.py`, and `machine_only.py`!
    lf_root = tmp_path / "repo_lf"
    crlf_root = tmp_path / "repo_crlf"
    for rel in ("eridu/extend.py", "eridu/bots.py", "tools/machine_only.py"):
        raw = (REPO_ROOT / rel).read_bytes()
        lf_bytes = raw.replace(b"\r\n", b"\n")
        crlf_bytes = lf_bytes.replace(b"\n", b"\r\n")
        for r, data in ((lf_root, lf_bytes), (crlf_root, crlf_bytes)):
            dst = r / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(data)
    assert act2_mod._extend_py_sha256(lf_root) == act2_mod._extend_py_sha256(crlf_root) == act2_mod.TRUSTED_EXTEND_PY_SHA256
    assert ctrl_mod._bots_py_sha256(lf_root) == ctrl_mod._bots_py_sha256(crlf_root) == TRUSTED_BOTS_PY_SHA256
    assert act2_mod._machine_only_py_sha256(lf_root) == act2_mod._machine_only_py_sha256(crlf_root) == act2_mod.TRUSTED_MACHINE_ONLY_SHA256
    # Verify TRUSTED_MACHINE_ONLY_SHA256 is actively enforced in `_live_engine_matches_verified_rules`!
    monkeypatch.setattr(act2_mod, "TRUSTED_MACHINE_ONLY_SHA256", "0" * 64)
    assert act2_mod._live_engine_matches_verified_rules(CANONICAL_RULES_SHA256, n_seats=1, state_switches=CANONICAL_SWITCHES) is False
    monkeypatch.undo()

    # 2. Sol R15 P0-1: Previously extended SQLite journal (non-empty `extensions` table!) MUST fail closed in BOTH
    #    `load_live_act1_anchors` / `compute_c4_act2` AND `load_corpus_telemetry`!
    ext_root = tmp_path / "ext_runs"
    (ext_root / "extended-d100").mkdir(parents=True)
    st_ext = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_ext["seat"]["Agent-1"]["coin"] = 25_000
    sc_ext, w_ext = int(E.score(st_ext)), int(E.wealth(st_ext))
    db_ext = ext_root / "extended-d100" / "run.sqlite"
    sha_ext = hashlib.sha256(_write_synthetic_run_sqlite(
        db_ext, st_ext, score_d90=sc_ext - 1000, model="gpt-6.2-sol@medium"
    ).encode("utf-8")).hexdigest()
    with closing(sqlite3.connect(db_ext)) as con, con:
        con.execute("CREATE TABLE extensions (id INTEGER PRIMARY KEY, from_day INTEGER, to_day INTEGER)")
        con.execute("INSERT INTO extensions VALUES (1, 50, 100)")
    with pytest.raises(ValueError, match="nonempty_extensions_history"):
        act2_mod.load_live_act1_anchors(ext_root / "extended-d100", verify_frozen_pin=False)
    c4_ext = compute_c4_act2(
        [{
            "run_name": "extended-d100", "model": "gpt-6.2-sol@medium", "n": 1, "seed": "1",
            "rules_cohort": CANONICAL_RULES_SHA256[:12], "rules_sha256": CANONICAL_RULES_SHA256,
            "day100_state_sha256": sha_ext, "score": sc_ext, "n_buildings_d100": len(st_ext["buildings"]),
            "accounting": {"score_d90": sc_ext - 1000, "wealth_d100": w_ext},
        }],
        runs_dir=ext_root, backfill_cache_path=tmp_path / "bf_ext.json", nostop_cache_path=tmp_path / "ns_ext.json",
        checkpoints_dir=tmp_path / "ck_ext", max_building_days=50, run_missing_backfills=True, strict_prespecified_ids=False,
    )
    assert c4_ext["per_run_act2"][0]["identity_authenticated"] is False
    assert c4_ext["per_run_act2"][0]["outcome_verified"] is False
    assert c4_ext["per_run_act2"][0]["malformed_reason"] == "nonempty_extensions_history"
    prov_ext = load_corpus_telemetry(ext_root, cache_path=tmp_path / "tel_ext.json", require_frozen_census=False)
    assert prov_ext["runs"] == []
    assert any(
        e["run_name"] == "extended-d100" and "non_empty_extensions" in (e.get("reasons") or [])
        for e in prov_ext["excluded_runs"]
    )

    # 3. Opus R15 P1-6: Type-strict switch parity (`True != 1`) rejects `"castle": 1` in `cfg["switches"]`!
    assert act2_mod._switches_equal_strict({"castle": True}, {"castle": 1}) is False
    sw_int_root = tmp_path / "sw_int_runs"
    (sw_int_root / "sw-int-run").mkdir(parents=True)
    bad_cfg_sw = {**CANONICAL_SWITCHES, "castle": 1}
    _write_synthetic_run_sqlite(
        sw_int_root / "sw-int-run" / "run.sqlite", st_ext, score_d90=sc_ext - 1000,
        model="gpt-6.2-sol@medium", cfg_switches=bad_cfg_sw,
    )
    with pytest.raises(ValueError, match="missing_or_mismatched_config_switches"):
        act2_mod.load_live_act1_anchors(sw_int_root / "sw-int-run", verify_frozen_pin=False)

    # 4. Sol R15 P0-2: Recovery-first handoff order — when recovery claims a dead stage via `_try_claim_dead_stage_lock`
    #    and pauses BEFORE `rmtree`, a publisher attempting `_publish_immutable_release` on that stage MUST block on the
    #    held lock and NEVER reach `_fsync_file` before recovery deletes the stage!
    ho_out = tmp_path / "handoff_out"
    def _mk_res_stage(sd: Path, tag: str, *, mode: str = "canonical_complete", results_override: dict | None = None) -> dict[str, str]:
        if results_override is None:
            return _clone_canonical_stage(sd, tag, publication_mode=mode)
        shas = _clone_canonical_stage(sd, tag, publication_mode=mode)
        (sd / "eridu-v11.2-results.json").write_bytes((json.dumps(results_override) + "\n").encode("utf-8"))
        return shas

    st_ho1 = tmp_path / "st_ho1"
    sh_ho1 = _mk_res_stage(st_ho1, "HO1")
    cli_mod._publish_immutable_release(st_ho1, ho_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_ho1)

    raced_stage = ho_out / ".staging_handoff_target"
    sh_ho2 = _mk_res_stage(raced_stage, "HO2")
    rec_claimed_evt = threading.Event()
    rec_release_evt = threading.Event()
    fsync_reached = {"n": 0}
    orig_rmtree = cli_mod.shutil.rmtree
    orig_fsync_ho = cli_mod._fsync_file

    def _pause_before_rmtree(path, *a, **kw):
        if Path(path).name == raced_stage.name and not rec_claimed_evt.is_set():
            rec_claimed_evt.set()
            rec_release_evt.wait(timeout=15.0)
        return orig_rmtree(path, *a, **kw)

    def _spy_fsync(p: Path):
        if raced_stage.name in str(p):
            fsync_reached["n"] += 1
        return orig_fsync_ho(p)

    monkeypatch.setattr(cli_mod.shutil, "rmtree", _pause_before_rmtree)
    monkeypatch.setattr(cli_mod, "_fsync_file", _spy_fsync)
    rec_thread = threading.Thread(target=cli_mod.recover_release_mirror, args=(ho_out,))
    rec_thread.start()
    assert rec_claimed_evt.wait(timeout=10.0)
    pub_ho_err: list[Exception] = []
    def _try_pub_raced():
        try:
            cli_mod._publish_immutable_release(
                raced_stage, ho_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_ho2
            )
        except Exception as exc:
            pub_ho_err.append(exc)
    pub_thread = threading.Thread(target=_try_pub_raced)
    pub_thread.start()
    time.sleep(0.12)
    assert fsync_reached["n"] == 0  # Publisher MUST be blocked by recovery's held stage lock, NOT flushing!
    rec_release_evt.set()
    rec_thread.join(timeout=15.0)
    pub_thread.join(timeout=15.0)
    monkeypatch.undo()
    assert fsync_reached["n"] == 0
    assert len(pub_ho_err) == 1 and "Release directory missing" in str(pub_ho_err[0])
    assert not raced_stage.exists()
    assert cli_mod.verify_release_mirror(ho_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 5. Sol R15 P0-3: Contradictory `results.json` (`publication_mode="diagnostic_incomplete"` inside a `canonical_complete`
    #    manifest/pointer) MUST be rejected during BOTH `_publish_immutable_release` AND `verify_release_mirror`!
    bad_res_stage = tmp_path / "st_mode_mismatch"
    sh_mm = _mk_res_stage(bad_res_stage, "MM", mode="diagnostic_incomplete")
    with pytest.raises(RuntimeError, match="Results JSON publication_mode mismatch"):
        cli_mod._publish_immutable_release(
            bad_res_stage, tmp_path / "mm_out", version="11.2.0",
            publication_mode="canonical_complete", expected_csv_shas=sh_mm,
        )
    # Also test post-hoc tampering of `results.json` + re-hashed manifest/pointer keeping manifest mode="canonical_complete"!
    tamper_out = tmp_path / "tamper_res_mode"
    st_tm = tmp_path / "st_tm"
    sh_tm = _mk_res_stage(st_tm, "TM")
    cli_mod._publish_immutable_release(st_tm, tamper_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_tm)
    rel_tm, man_tm = cli_mod.resolve_current_release(tamper_out, verify_checksums=True)
    diag_bytes = (json.dumps(_synthetic_results_payload("TM", publication_mode="diagnostic_incomplete", csv_shas=sh_tm)) + "\n").encode("utf-8")
    (rel_tm / "eridu-v11.2-results.json").write_bytes(diag_bytes)
    (tamper_out / "eridu-v11.2-results.json").write_bytes(diag_bytes)
    man_tm["artifacts"]["eridu-v11.2-results.json"] = {
        "size_bytes": len(diag_bytes), "sha256": hashlib.sha256(diag_bytes).hexdigest()
    }
    mraw_tm = (json.dumps(man_tm, indent=2, sort_keys=True) + "\n").encode("utf-8")
    (rel_tm / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw_tm)
    ptr_tm = json.loads((tamper_out / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))
    ptr_tm["manifest_sha256"] = hashlib.sha256(mraw_tm).hexdigest()
    (tamper_out / cli_mod.RELEASE_POINTER_NAME).write_bytes((json.dumps(ptr_tm, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    with pytest.raises(RuntimeError, match="Results JSON publication_mode mismatch"):
        cli_mod.verify_release_mirror(tamper_out, require_canonical=True)

    # 6. Sol R15 P1-1: Multi-cap Act II JSON cache preserves BOTH canonical 500_000 and alternate-cap 10_000 records!
    mc_path = tmp_path / "multicap_bf.json"
    act2_mod._save_json_cache(mc_path, {"runs": {"r_canon": {"max_building_days": 500_000, "tag": "C"}}}, max_building_days=500_000, updated_keys={"r_canon"})
    act2_mod._save_json_cache(mc_path, {"runs": {"r_alt": {"max_building_days": 10_000, "tag": "A"}}}, max_building_days=10_000, updated_keys={"r_alt"})
    mc_raw = json.loads(mc_path.read_text(encoding="utf-8"))
    assert "r_canon" in mc_raw["runs"]
    assert "r_canon" in mc_raw["runs_by_cap"]["500000"]
    assert "r_alt" in mc_raw["runs_by_cap"]["10000"]
    assert "r_canon" in act2_mod._load_json_cache(mc_path, max_building_days=500_000)["runs"]
    assert "r_alt" in act2_mod._load_json_cache(mc_path, max_building_days=10_000)["runs"]

    # 7. Sol R15 P1-4 + Opus R15 P1-7: Mixed int/float surplus (`Y=2^53+1, A=float(2^53), O=2^53+2 -> eta=0.5`)!
    meta_m = {"substrate_id": "sub_a", "horizon": 100, "k": 5, "resource_budget": "100d", "estimand": "score"}
    r_mix = guarded_surplus_capture(
        (1 << 53) + 1, float(1 << 53), (1 << 53) + 2,
        substrate={"substrate_id": "sub_a", "alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0},
        meta_y=meta_m, meta_a=meta_m, meta_o=meta_m, min_rel_surplus=0.0,
    )
    assert r_mix["status"] == "valid" and r_mix["eta"] == 0.5 and r_mix["exceeds_reference_oracle"] is False

    # 8. Opus R15 P1-3: Case-insensitive canonical directory guard on Windows (`docs/V11.2`)!
    if os.name == "nt":
        with pytest.raises(RuntimeError, match="Refusing diagnostic"):
            cli_mod.run_pipeline(skip_replay=True, allow_incomplete_publish=True, output_dir=REPO_ROOT / "docs" / "V11.2")


def test_round16_p0_p1_lf_release_deep_evidence_5pct_boundary_case_insensitive_ext_and_recovery_errors(
    tmp_path: Path, monkeypatch, capsys
):
    """Verify EVERY Round 16 Sol P0-1..2, Opus P0-1, Sol P1-1..4, and Opus P1-1..7 fix end-to-end."""
    from tools.v11_2 import act2 as act2_mod

    # 1. Sol/Opus R16 P0-1: Canonical LF bytes across ALL published release text artifacts + `.gitattributes` pinning!
    gitattr = (REPO_ROOT / ".gitattributes").read_text(encoding="utf-8")
    assert "docs/v11.2/** -text" in gitattr
    if (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        rel_live, _ = cli_mod.resolve_current_release(DOCS_V112_DIR, verify_checksums=True)
        for p_txt in (
            DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME,
            rel_live / cli_mod.RELEASE_MANIFEST_NAME,
            rel_live / "eridu-v11.2-results.json",
            rel_live / "v11.2-analysis-report.md",
            *[rel_live / "tables" / f for f in cli_mod.EXPECTED_CSV_FILES],
        ):
            assert b"\r" not in p_txt.read_bytes(), f"Published text artifact contains CR/CRLF: {p_txt}"
        # Simulate a clean Git LF checkout copy: replacing CRLF->LF leaves EVERY byte & SHA-256 identical and `--verify` passes!
        lf_clone_dir = tmp_path / "lf_clone_v112"
        shutil.copytree(DOCS_V112_DIR / "releases", lf_clone_dir / "releases")
        shutil.copytree(DOCS_V112_DIR / "tables", lf_clone_dir / "tables")
        shutil.copytree(DOCS_V112_DIR / "figures", lf_clone_dir / "figures")
        for top_f in (cli_mod.RELEASE_POINTER_NAME, "eridu-v11.2-results.json", "v11.2-analysis-report.md"):
            shutil.copy2(DOCS_V112_DIR / top_f, lf_clone_dir / top_f)
        for p_any in lf_clone_dir.rglob("*"):
            if p_any.is_file() and p_any.suffix in (".json", ".md", ".csv"):
                orig_b = p_any.read_bytes()
                lf_b = orig_b.replace(b"\r\n", b"\n")
                assert lf_b == orig_b
                p_any.write_bytes(lf_b)
        v_lf = cli_mod.verify_release_mirror(lf_clone_dir, require_canonical=True)
        assert v_lf["ok"] is True and v_lf["mismatches"] == []

    # Helper to build a valid canonical LF staging directory
    def _mk_lf_stage(sd: Path, tag: str, *, mutate_payload=None, inject_crlf_csv: bool = False) -> dict[str, str]:
        return _clone_canonical_stage(sd, tag, mutate_results=mutate_payload, inject_crlf_csv=inject_crlf_csv)

    # CRLF text artifact inside staging MUST be rejected!
    st_crlf = tmp_path / "st_crlf"
    sh_crlf = _mk_lf_stage(st_crlf, "CRLF", inject_crlf_csv=True)
    with pytest.raises(RuntimeError, match="canonical LF required"):
        cli_mod._publish_immutable_release(
            st_crlf, tmp_path / "out_crlf", version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_crlf
        )

    # 2. Sol R16 P0-2: Reject NaN/Infinity in strict JSON loaders, bool-as-int counts, empty evidence lists, wrong cap, and mismatched `csv_sha256`
    #    in BOTH `_publish_immutable_release` AND `verify_release_mirror`!
    for bad_const in ('{"x": NaN}', '{"x": Infinity}', '{"x": -Infinity}'):
        with pytest.raises(ValueError, match="nonfinite_json_constant"):
            cli_mod._loads_strict_json(bad_const)
        with pytest.raises(ValueError, match="nonfinite_json_constant"):
            act2_mod._loads_strict_no_duplicate_keys(bad_const)

    # Baseline valid canonical release for post-hoc tamper verification
    base_out = tmp_path / "p02_verify_out"
    st_ok = tmp_path / "st_p02_ok"
    sh_ok = _mk_lf_stage(st_ok, "OK16")
    cli_mod._publish_immutable_release(st_ok, base_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_ok)
    assert cli_mod.verify_release_mirror(base_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    evidence_mutations = [
        ("empty_replays", lambda p: p["provenance"].__setitem__("full_path_replays", [])),
        ("empty_cells", lambda p: p["pillar_a"].__setitem__("two_world_matched_cells", [])),
        ("empty_act2_runs", lambda p: p["pillar_c"]["c4_act2"].__setitem__("per_run_act2", [])),
        ("wrong_c4_cap", lambda p: p["pillar_c"]["c4_act2"]["protocol_config"].__setitem__("max_building_days", 1)),
        ("bool_false_as_zero", lambda p: p["pillar_c"]["c4_act2"]["coverage_summary"].__setitem__("malformed_runs_quarantined", False)),
        ("bad_csv_sha", lambda p: p["csv_sha256"].__setitem__("runs_master.csv", "0" * 64)),
    ]
    for label, mut_fn in evidence_mutations:
        # Must fail at publication time!
        st_m = tmp_path / f"st_{label}"
        sh_m = _mk_lf_stage(st_m, label, mutate_payload=mut_fn)
        with pytest.raises(RuntimeError):
            cli_mod._publish_immutable_release(
                st_m, tmp_path / f"out_{label}", version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_m
            )
        # AND must fail at `--verify` time even with recomputed manifest + pointer hashes!
        ver_copy = tmp_path / f"ver_{label}"
        shutil.copytree(base_out, ver_copy)
        rel_vc, man_vc = cli_mod.resolve_current_release(ver_copy, verify_checksums=False)
        res_vc = json.loads((rel_vc / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
        mut_fn(res_vc)
        bad_res_b = (json.dumps(res_vc) + "\n").encode("utf-8")
        (rel_vc / "eridu-v11.2-results.json").write_bytes(bad_res_b)
        (ver_copy / "eridu-v11.2-results.json").write_bytes(bad_res_b)
        man_vc["artifacts"]["eridu-v11.2-results.json"] = {
            "size_bytes": len(bad_res_b), "sha256": hashlib.sha256(bad_res_b).hexdigest()
        }
        mraw_vc = (json.dumps(man_vc, indent=2, sort_keys=True) + "\n").encode("utf-8")
        (rel_vc / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw_vc)
        ptr_vc = json.loads((ver_copy / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))
        ptr_vc["manifest_sha256"] = hashlib.sha256(mraw_vc).hexdigest()
        (ver_copy / cli_mod.RELEASE_POINTER_NAME).write_bytes((json.dumps(ptr_vc, indent=2, sort_keys=True) + "\n").encode("utf-8"))
        with pytest.raises(RuntimeError):
            cli_mod.verify_release_mirror(ver_copy, require_canonical=True)

    # 3. Sol R16 P1-1: Exact 5% default surplus boundary (`Y=102, A=100, O=105 -> valid, eta=0.4`; `< 5%` -> `near_zero_surplus`)!
    meta_5 = {"substrate_id": "sub_5", "horizon": 100, "k": 5, "resource_budget": "100d", "estimand": "score"}
    sub_5 = {"substrate_id": "sub_5", "alpha_info": 1.0, "alpha_spec": 0.0, "alpha_scale": 0.0}
    r_exact_5 = guarded_surplus_capture(102, 100, 105, substrate=sub_5, meta_y=meta_5, meta_a=meta_5, meta_o=meta_5)
    assert r_exact_5["status"] == "valid" and r_exact_5["eta"] == 0.4 and r_exact_5["exceeds_reference_oracle"] is False
    r_below_5 = guarded_surplus_capture(
        102, 100, Fraction(10499, 100), substrate=sub_5, meta_y=meta_5, meta_a=meta_5, meta_o=meta_5
    )
    assert r_below_5["status"] == "near_zero_surplus" and r_below_5["eta"] is None

    # 4. Sol R16 P1-2 + Opus R16 P1-2: Case-insensitive SQLite `Extensions` table rejected in BOTH Act II & provenance,
    #    AND provenance rejects `"castle": 1` (type-strict switches) and duplicate head JSON keys!
    st_ci = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    st_ci["seat"]["Agent-1"]["coin"] = 20_000
    sc_ci = int(E.score(st_ci))
    case_ext_root = tmp_path / "case_ext_runs"
    (case_ext_root / "cap-ext-run").mkdir(parents=True)
    db_ce = case_ext_root / "cap-ext-run" / "run.sqlite"
    _write_synthetic_run_sqlite(db_ce, st_ci, score_d90=sc_ci - 1000, model="gpt-6.2-sol@medium")
    with closing(sqlite3.connect(db_ce)) as con, con:
        con.execute("CREATE TABLE Extensions (id INTEGER PRIMARY KEY, from_day INTEGER, to_day INTEGER)")
        con.execute("INSERT INTO Extensions VALUES (1, 50, 100)")
    with pytest.raises(ValueError, match="nonempty_extensions_history"):
        act2_mod.load_live_act1_anchors(case_ext_root / "cap-ext-run", verify_frozen_pin=False)
    prov_ce = load_corpus_telemetry(case_ext_root, cache_path=tmp_path / "tel_ce.json", require_frozen_census=False)
    assert prov_ce["runs"] == []
    assert any(
        e["run_name"] == "cap-ext-run" and "non_empty_extensions" in (e.get("reasons") or [])
        for e in prov_ce["excluded_runs"]
    )
    # Type-strict switches (`"castle": 1`) & duplicate JSON keys in provenance admission!
    strict_prov_root = tmp_path / "strict_prov_runs"
    (strict_prov_root / "int-switch-run").mkdir(parents=True)
    _write_synthetic_run_sqlite(
        strict_prov_root / "int-switch-run" / "run.sqlite", st_ci, score_d90=sc_ci - 1000,
        model="gpt-6.2-sol@medium", cfg_switches={**CANONICAL_SWITCHES, "castle": 1},
    )
    (strict_prov_root / "dup-head-run").mkdir(parents=True)
    db_dup = strict_prov_root / "dup-head-run" / "run.sqlite"
    _write_synthetic_run_sqlite(db_dup, st_ci, score_d90=sc_ci - 1000, model="gpt-6.2-sol@medium")
    with closing(sqlite3.connect(db_dup)) as con, con:
        con.execute("UPDATE head SET config = ? WHERE id = 1", ('{"days": 100, "days": 50}',))
    prov_sp = load_corpus_telemetry(strict_prov_root, cache_path=tmp_path / "tel_sp.json", require_frozen_census=False)
    assert prov_sp["runs"] == []
    ex_by_name = {e["run_name"]: e for e in prov_sp["excluded_runs"]}
    assert "non_canonical_switches" in ex_by_name["int-switch-run"]["reasons"]
    assert "invalid_head_json" in ex_by_name["dup-head-run"]["reasons"]

    # 5. Sol R16 P1-3 + Opus R16 P1-1: Recovery cleanup OSError propagates cleanly (NO `generator didn't stop after throw()`!),
    #    and lock-open PermissionError propagates instead of being masked as active ownership!
    err_out = tmp_path / "rec_err_out"
    shutil.copytree(base_out, err_out)
    dead_rm = err_out / ".staging_cleanup_err"
    dead_rm.mkdir()
    orig_rmtree_r16 = cli_mod.shutil.rmtree
    def _fail_rmtree(path, *a, **kw):
        if Path(path).name == dead_rm.name:
            raise PermissionError("simulated cleanup denial")
        return orig_rmtree_r16(path, *a, **kw)
    monkeypatch.setattr(cli_mod.shutil, "rmtree", _fail_rmtree)
    with pytest.raises(PermissionError, match="simulated cleanup denial"):
        cli_mod.recover_release_mirror(err_out)
    monkeypatch.undo()
    assert not cli_mod._ACTIVE_STAGE_OWNERS  # lock state cleanly released on exception!

    orig_path_open = Path.open
    def _deny_lock_open(self, *a, **kw):
        if self.name == f".lock_{dead_rm.name}.lock":
            raise PermissionError("simulated lock access denial")
        return orig_path_open(self, *a, **kw)
    monkeypatch.setattr(Path, "open", _deny_lock_open)
    with pytest.raises(PermissionError, match="simulated lock access denial"):
        cli_mod.recover_release_mirror(err_out)
    monkeypatch.undo()
    assert not cli_mod._ACTIVE_STAGE_OWNERS
    # Now unmocked recovery succeeds cleanly and removes the dead stage!
    cli_mod.recover_release_mirror(err_out)
    assert not dead_rm.exists()

    # 6. Opus R16 P1-3 & P1-7: Protected manifest emits LF digests & checkout-local labels; controls warns on unparsable cache!
    pm = capture_protected_manifest(REPO_ROOT)
    assert pm["manifest_scope"] == "checkout_local_mutation_guard_with_cross_platform_lf_digests"
    assert pm["runs_manifest_scope"] == "checkout_local_path_size_mtime_ns"
    assert pm["aux_engine_lf_sha256"]["eridu/extend.py"] == act2_mod.TRUSTED_EXTEND_PY_SHA256
    assert pm["aux_engine_lf_sha256"]["tools/machine_only.py"] == act2_mod.TRUSTED_MACHINE_ONLY_SHA256
    bad_ctrl_cache = tmp_path / "corrupt_controls.json"
    bad_ctrl_cache.write_text("{not valid json", encoding="utf-8")
    capsys.readouterr()
    run_control_sweep(sizes=(1,), matched_seeds=("1",), extended_seeds=("1",), days=100, cache_path=bad_ctrl_cache)
    assert "Ignoring unparsable control cache" in capsys.readouterr().err


def test_round17_p0_p1_cross_artifact_evidence_utf8_float_overflow_sync_commit_and_stats(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 17 Sol P0-1..3, Sol P1-1..4, and Opus P1-1..8 fix end-to-end."""
    import errno
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2 import controls as ctrl_mod

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    def _rehash_release_copy(root_dir: Path) -> None:
        """Recompute release manifest + pointer hashes & mirror copies to simulate a self-consistent tampered release."""
        rel_d, man_d = cli_mod.resolve_current_release(root_dir, verify_checksums=False)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mirror_p = root_dir / rel
            mirror_p.parent.mkdir(parents=True, exist_ok=True)
            mirror_p.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((root_dir / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (root_dir / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )

    # Baseline clean canonical release copy
    base_out = tmp_path / "r17_base_out"
    st_base = tmp_path / "st_r17_base"
    sh_base = _clone_canonical_stage(st_base, "R17_BASE")
    cli_mod._publish_immutable_release(
        st_base, base_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_base
    )
    assert cli_mod.verify_release_mirror(base_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 1. Sol R17 P0-1: EVERY count-preserving substitution & cross-artifact contradiction MUST fail in BOTH publish & `--verify`!
    def _mut_dup_paired5(p: dict) -> None:
        p["pillar_a"]["paired_5x_solo_vs_shared_n5"] = [p["pillar_a"]["paired_5x_solo_vs_shared_n5"][0]] * 10

    def _mut_ratio_99(p: dict) -> None:
        p["pillar_a"]["two_world_matched_cells"][0]["raw_matched_primary"]["ratio"] = 99.0

    def _mut_bad_completed_d400(p: dict) -> None:
        row = next(r for r in p["pillar_c"]["c4_act2"]["per_run_act2"] if r["stop_termination_status"] == "completed_d400")
        row["stop_last_day"] = 111
        row["fixed_horizon_d400_score"] = "not-a-score"

    def _mut_drop_pillar_b(p: dict) -> None:
        p.pop("pillar_b", None)

    def _mut_shrink_replay_hashes(p: dict) -> None:
        for rep in p["provenance"]["full_path_replays"]:
            rep["wake_prompt_hashes_checked"] = 1
            rep["wake_prompt_hashes_matched"] = 1
            rep["lookup_prompt_hashes_checked"] = 0
            rep["lookup_prompt_hashes_matched"] = 0
            rep["lookup_steps_replayed"] = 0

    def _mut_bool_archived_count(p: dict) -> None:
        p["pillar_c"]["c4_act2"]["coverage_summary"]["archived_machine_only_files"] = True

    def _mut_bool_regime_count(p: dict) -> None:
        p["pillar_c"]["c4_act2"]["coverage_summary"]["regime_counts_all"]["reversal"] = True

    def _mut_cell_table_drift(p: dict) -> None:
        p["pillar_c"]["c4_act2"]["cell_act2_table"][0]["u_regime"] += 1

    for label, mut_fn, err_match in (
        ("dup_paired5", _mut_dup_paired5, "Duplicate or invalid paired_5x_solo_vs_shared_n5"),
        ("ratio_99_vs_csv", _mut_ratio_99, "Pillar A recomputed value mismatch in `two_world_matched_cells`"),
        ("bad_completed_d400", _mut_bad_completed_d400, "Unverified or malformed per_run_act2|Contradictory completed_d400"),
        ("drop_pillar_b", _mut_drop_pillar_b, "top-level key mismatch|missing pillar_b"),
        ("shrink_replays", _mut_shrink_replay_hashes, "replay verification failed"),
        ("bool_archived_count", _mut_bool_archived_count, "coverage_summary\\['archived_machine_only_files'\\] mismatch"),
        ("bool_regime_reversal", _mut_bool_regime_count, "C4 summary disagrees with per_run_act2"),
        ("cell_table_drift", _mut_cell_table_drift, "cell_act2_table disagrees with recomputed per_run_act2"),
    ):
        st_m = tmp_path / f"st17_{label}"
        sh_m = _clone_canonical_stage(st_m, label, mutate_results=mut_fn)
        with pytest.raises(RuntimeError, match=err_match):
            cli_mod._publish_immutable_release(
                st_m, tmp_path / f"out17_{label}", version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_m
            )
        ver_m = tmp_path / f"ver17_{label}"
        shutil.copytree(base_out, ver_m)
        rel_vm, _ = cli_mod.resolve_current_release(ver_m, verify_checksums=False)
        res_vm = json.loads((rel_vm / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        mut_fn(res_vm)
        (rel_vm / "eridu-v11.2-results.json").write_bytes((json.dumps(res_vm, indent=2) + "\n").encode("utf-8"))
        _rehash_release_copy(ver_m)
        with pytest.raises(RuntimeError, match=err_match):
            cli_mod.verify_release_mirror(ver_m, require_canonical=True)

    # Report body contradiction (valid UTF-8 LF, rehashed manifest & pointer) MUST fail!
    ver_rep = tmp_path / "ver17_report_drift"
    shutil.copytree(base_out, ver_rep)
    rel_vr, _ = cli_mod.resolve_current_release(ver_rep, verify_checksums=False)
    (rel_vr / "v11.2-analysis-report.md").write_bytes(b"# Tampered report body\n")
    _rehash_release_copy(ver_rep)
    with pytest.raises(RuntimeError, match="v11.2-analysis-report.md disagrees"):
        cli_mod.verify_release_mirror(ver_rep, require_canonical=True)

    # 2. Sol R17 P0-2: Invalid UTF-8 (`b"\xff\n"`) in text artifacts AND exponent-overflow (`1e9999`) in ALL 4 strict JSON loaders!
    for loader_fn in (
        cli_mod._loads_strict_json,
        act2_mod._loads_strict_no_duplicate_keys,
        ctrl_mod._loads_strict_json_controls,
        prov_mod._loads_strict_json,
    ):
        with pytest.raises(ValueError, match="nonfinite_json_float"):
            loader_fn('{"x": 1e9999}')
        with pytest.raises(ValueError, match="nonfinite_json_float"):
            loader_fn('{"x": -1e9999}')

    # Raw `1e9999` injected into `eridu-v11.2-results.json` MUST fail both publish & `--verify`!
    st_ovf = tmp_path / "st17_1e9999"
    sh_ovf = _clone_canonical_stage(st_ovf, "OVF17")
    ovf_txt = (st_ovf / "eridu-v11.2-results.json").read_bytes().decode("utf-8").replace(
        '"max_city_residual": 0', '"max_city_residual": 1e9999', 1
    )
    assert "1e9999" in ovf_txt
    (st_ovf / "eridu-v11.2-results.json").write_bytes(ovf_txt.encode("utf-8"))
    with pytest.raises(ValueError, match="nonfinite_json_float"):
        cli_mod._publish_immutable_release(
            st_ovf, tmp_path / "out17_1e9999", version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_ovf
        )

    # Invalid UTF-8 (`b"\xff\n"`) in report MUST fail BOTH publish AND `--verify` (even after rehashing)!
    st_utf8 = tmp_path / "st17_bad_utf8"
    sh_utf8 = _clone_canonical_stage(st_utf8, "UTF8_17")
    (st_utf8 / "v11.2-analysis-report.md").write_bytes(b"\xff\n")
    with pytest.raises(RuntimeError, match="not valid UTF-8"):
        cli_mod._publish_immutable_release(
            st_utf8, tmp_path / "out17_bad_utf8", version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_utf8
        )
    ver_utf8 = tmp_path / "ver17_bad_utf8"
    shutil.copytree(base_out, ver_utf8)
    rel_vu, _ = cli_mod.resolve_current_release(ver_utf8, verify_checksums=False)
    (rel_vu / "v11.2-analysis-report.md").write_bytes(b"\xff\n")
    _rehash_release_copy(ver_utf8)
    with pytest.raises(RuntimeError, match="not valid UTF-8"):
        cli_mod.verify_release_mirror(ver_utf8, require_canonical=True)

    # 3. Sol R17 P0-3: Pre-commit staging dir syncs + post-replace pointer parent-dir EIO preserves committed generation!
    eio_out = tmp_path / "r17_eio_post_ptr"
    st_eio1 = tmp_path / "st17_eio1"
    sh_eio1 = _clone_canonical_stage(st_eio1, "EIO_V1")
    cli_mod._publish_immutable_release(
        st_eio1, eio_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_eio1
    )
    rel_v1_eio, _ = cli_mod.resolve_current_release(eio_out, verify_checksums=True)

    # 3a. Fault BEFORE pointer commit (`_fsync_dir(releases_root)`) -> rolls back new release dir, keeps V1 pointer intact!
    st_eio_pre = tmp_path / "st17_eio_pre"
    sh_eio_pre = _clone_canonical_stage(st_eio_pre, "EIO_PRE")
    synced_pre: list[str] = []
    def _fail_releases_sync(d: Path) -> None:
        synced_pre.append(d.name)
        if d.resolve() == (eio_out / "releases").resolve():
            raise OSError(errno.EIO, "injected releases_root sync error")
    monkeypatch.setattr(cli_mod, "_fsync_dir", _fail_releases_sync)
    with pytest.raises(OSError, match="injected releases_root sync error"):
        cli_mod._publish_immutable_release(
            st_eio_pre, eio_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_eio_pre
        )
    monkeypatch.undo()
    assert {"tables", "figures", st_eio_pre.name, "releases"} <= set(synced_pre)
    rel_after_pre, _ = cli_mod.resolve_current_release(eio_out, verify_checksums=True)
    assert rel_after_pre == rel_v1_eio
    assert len(list((eio_out / "releases").iterdir())) == 1  # Failed pre-commit release dir rolled back!

    # 3b. Fault AFTER pointer replacement (`_fsync_dir(eio_out)`) -> MUST preserve referenced generation AND surface EIO!
    st_eio_post = tmp_path / "st17_eio_post"
    sh_eio_post = _clone_canonical_stage(st_eio_post, "EIO_POST")
    synced_post: list[str] = []
    def _fail_ptr_parent_sync(d: Path) -> None:
        synced_post.append(d.name)
        if d.resolve() == eio_out.resolve():
            raise OSError(errno.EIO, "injected pointer parent sync error")
    monkeypatch.setattr(cli_mod, "_fsync_dir", _fail_ptr_parent_sync)
    with pytest.raises(OSError, match="injected pointer parent sync error"):
        cli_mod._publish_immutable_release(
            st_eio_post, eio_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_eio_post
        )
    monkeypatch.undo()
    assert {"tables", "figures", st_eio_post.name, "releases", eio_out.name} <= set(synced_post)
    rel_after_post, _ = cli_mod.resolve_current_release(eio_out, verify_checksums=True)
    assert rel_after_post != rel_v1_eio and rel_after_post.exists()  # Committed generation PRESERVED!
    cli_mod.recover_release_mirror(eio_out)
    assert cli_mod.verify_release_mirror(eio_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 4. Sol R17 P1-2 & P1-3 + Opus R17 P1-1 & P1-2: Strict stats guards, provenance strict head ints/switches, & packaging/CI!
    sp_inf = specialization_metrics([[float("inf"), 0.0], [1.0, 1.0]])
    assert sp_inf["status"] == "invalid_nonfinite_or_negative_input" and sp_inf["mean_pairwise_cosine_distance"] is None
    sp_neg = specialization_metrics([[-1.0, 2.0], [1.0, 1.0]])
    assert sp_neg["status"] == "invalid_nonfinite_or_negative_input" and sp_neg["jsd_raw"] is None
    cagr_extreme = wealth_cagr(1e-300, 1e300, 100)
    assert cagr_extreme is not None and math.isfinite(cagr_extreme) and math.isclose(cagr_extreme, 999_999.0, rel_tol=1e-12)

    # Provenance head admission rejects float day `100.0`, string `days="100"`, and missing `state.switches`!
    st_p17 = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_p17 = int(E.score(st_p17))
    prov_strict_root = tmp_path / "prov_strict_r17"
    for rname, patch_kind in (("float-day", "float_day"), ("str-days", "str_days"), ("no-st-sw", "no_st_sw")):
        (prov_strict_root / rname).mkdir(parents=True)
        db_p = prov_strict_root / rname / "run.sqlite"
        _write_synthetic_run_sqlite(db_p, st_p17, score_d90=sc_p17 - 1000, model="gpt-6.2-sol@medium")
        with closing(sqlite3.connect(db_p)) as con, con:
            r_row = con.execute("SELECT config, state FROM head WHERE id = 1").fetchone()
            cfg_d, st_d = json.loads(r_row[0]), json.loads(r_row[1])
            if patch_kind == "float_day":
                st_d["day"] = 100.0
            elif patch_kind == "str_days":
                cfg_d["days"] = "100"
            elif patch_kind == "no_st_sw":
                st_d.pop("switches", None)
            con.execute("UPDATE head SET config = ?, state = ? WHERE id = 1", (json.dumps(cfg_d), json.dumps(st_d)))
    prov_r17 = load_corpus_telemetry(prov_strict_root, cache_path=tmp_path / "tel_r17.json", require_frozen_census=False)
    assert prov_r17["runs"] == [] and len(prov_r17["excluded_runs"]) == 3

    pyproj_txt = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert 'version = "11.2.0"' in pyproj_txt and "namespaces = true" in pyproj_txt
    ci_txt = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "test -f docs/v11.2/CURRENT_RELEASE.json" in ci_txt and "git check-attr text" in ci_txt


def test_round18_p0_p1_value_recomputation_self_consistent_forgeries_png_sync_stats_and_c1_committed(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 18 Sol P0-1..2, Sol P1-1..5, and Opus P1-1..9 fix end-to-end, including fully self-consistent re-rendered forgeries."""
    import csv
    import errno
    import io
    from tools.v11_2 import report as report_mod

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    base_r18 = tmp_path / "r18_base"
    st_r18_base = tmp_path / "st_r18_base"
    sh_r18_base = _clone_canonical_stage(st_r18_base, "R18_BASE")
    cli_mod._publish_immutable_release(
        st_r18_base, base_r18, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_r18_base
    )

    def _build_self_consistent_forged_release(
        root_dir: Path,
        *,
        mutate_json=None,
        mutate_csv_files=None,
        mutate_raw_files=None,
        rerender_derived: bool = True,
    ) -> None:
        """Clone canonical release, apply mutations, RE-RENDER all derived CSVs + Markdown report, and REFRESH every
        SHA-256 (`csv_sha256`, `release_manifest.json`, `CURRENT_RELEASE.json`, and top-level mirror) so ONLY value-level
        recomputation and integrity gates can catch the forgery (Sol R18 P0-1 / P0-2)!"""
        shutil.copytree(base_r18, root_dir)
        rel_d, man_d = cli_mod.resolve_current_release(root_dir, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        if mutate_json is not None:
            mutate_json(res_d)
        if mutate_csv_files is not None:
            mutate_csv_files(rel_d / "tables")
        if rerender_derived:
            for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
                (rel_d / "tables" / fname).write_bytes(raw_csv)
            for fname in cli_mod.EXPECTED_CSV_FILES:
                res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
            (rel_d / "eridu-v11.2-results.json").write_bytes(
                (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
            )
            rep_bytes = report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8")
            (rel_d / "v11.2-analysis-report.md").write_bytes(rep_bytes)
        else:
            (rel_d / "eridu-v11.2-results.json").write_bytes(
                (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
            )
        if mutate_raw_files is not None:
            mutate_raw_files(rel_d)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = root_dir / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((root_dir / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (root_dir / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )

    # 1. Sol R18 P0-1 + Opus R18 P1-1..P1-4: Self-consistent re-rendered Pillar A, Controls, Replays, Ledger & Schema forgeries!
    def _m_ratio99(d: dict) -> None:
        d["pillar_a"]["two_world_matched_cells"][0]["raw_matched_primary"]["ratio"] = 99.0

    def _m_ctrl_score(d: dict) -> None:
        d["controls"]["runs"][0]["score"] += 1

    def _m_ctrl_days_float(d: dict) -> None:
        d["controls"]["runs"][0]["days"] = 100.0

    def _m_ctrl_bysize(d: dict) -> None:
        d["controls"]["by_size"]["5"]["rho_pooled_two_seed"] = 9.9

    def _m_replay_contradict(d: dict) -> None:
        d["provenance"]["full_path_replays"][0]["final_state_canonical_json_equal"] = False
        d["provenance"]["full_path_replays"][0]["final_state_bit_equal"] = True

    def _m_replay_score(d: dict) -> None:
        d["provenance"]["full_path_replays"][0]["final_score"] += 1

    def _m_hurdle_forged(d: dict) -> None:
        d["pillar_b"]["coasean_hurdles_two_world"][0]["raw_primary"]["m_star"] = 99.0

    def _m_paired_int_seed(d: dict) -> None:
        d["pillar_a"]["paired_5x_solo_vs_shared_n5"][0]["seed"] = 1

    def _m_unknown_top_key(d: dict) -> None:
        d["_test_tag"] = "FORGED_EXTRA_TOP_KEY"

    for name, mut_fn, err_re in (
        ("ratio99_rerendered", _m_ratio99, "Pillar A recomputed value mismatch in `two_world_matched_cells`"),
        ("ctrl_score_tamper", _m_ctrl_score, "Invalid, unpinned, or duplicate controls row"),
        ("ctrl_days_float", _m_ctrl_days_float, "Invalid, unpinned, or duplicate controls row"),
        ("ctrl_bysize_tamper", _m_ctrl_bysize, "controls\\.by_size disagrees with pinned control runs"),
        ("replay_flag_contradict", _m_replay_contradict, "replay verification failed"),
        ("replay_score_mismatch", _m_replay_score, "replay verification failed"),
        ("hurdle_forged", _m_hurdle_forged, "coasean_hurdles_two_world disagrees with Pillar A"),
        ("paired_int_seed", _m_paired_int_seed, "Malformed paired_5x_solo_vs_shared_n5 row"),
        ("unknown_top_key", _m_unknown_top_key, "top-level key mismatch"),
    ):
        rd = tmp_path / f"r18_{name}"
        _build_self_consistent_forged_release(rd, mutate_json=mut_fn)
        with pytest.raises(RuntimeError, match=err_re):
            cli_mod.verify_release_mirror(rd, require_canonical=True)

    # 10,000-unit ledger shift from production to house_tax (preserving 7-bucket sum & total score, breaking tax subcomponents!)
    def _m_ledger_shift(tables_dir: Path) -> None:
        wp = tables_dir / "wealth_accounting.csv"
        rows = list(csv.DictReader(io.StringIO(wp.read_bytes().decode("utf-8"))))
        rows[0]["net_production_value_added"] = str(int(rows[0]["net_production_value_added"]) - 10_000)
        rows[0]["house_tax_revenue"] = str(int(rows[0]["house_tax_revenue"]) + 10_000)
        wp.write_bytes(cli_mod._format_csv_bytes(cli_mod.WEALTH_ACCOUNTING_FIELDS, rows))

    rd_shift = tmp_path / "r18_ledger_shift"
    _build_self_consistent_forged_release(rd_shift, mutate_csv_files=_m_ledger_shift)
    with pytest.raises(RuntimeError, match="house_tax subcomponent mismatch"):
        cli_mod.verify_release_mirror(rd_shift, require_canonical=True)

    # 2. Sol R18 P0-2: Self-consistent re-rendered Act II bounds, Astra D400, termination, declared_target & coverage forgeries!
    def _m_astra_bounds_forged(d: dict) -> None:
        astra_cell = next(c for c in d["pillar_c"]["c4_act2"]["cell_act2_table"] if c["model"] == "gpt-6.2-astra@medium" and c["n"] == 1)
        astra_cell["accel_frac_bounds"] = [0.99, 0.01]

    def _m_astra_d400_finite99(d: dict) -> None:
        astra_d4 = next(x for x in d["pillar_c"]["c4_act2"]["d400_matched_synergy"] if x["model"] == "gpt-6.2-astra@medium")
        astra_d4["status"] = "exact_complete"
        astra_d4["d400_ratio_matched"] = 99.0
        astra_d4["d400_shortfall_matched"] = -98.0

    def _m_completed_cap_term(d: dict) -> None:
        row = next(r for r in d["pillar_c"]["c4_act2"]["per_run_act2"] if r["stop_termination_status"] == "completed_d400")
        row["fixed_horizon_d400_termination"] = "administrative_work_cap"

    def _m_declared_target_false(d: dict) -> None:
        d["pillar_c"]["c4_act2"]["per_run_act2"][0]["declared_target_is_400"] = False

    def _m_min_last_day_bool(d: dict) -> None:
        d["pillar_c"]["c4_act2"]["coverage_summary"]["min_all_runs_last_day"] = True

    for name, mut_fn, err_re in (
        ("astra_bounds", _m_astra_bounds_forged, "cell_act2_table disagrees with recomputed per_run_act2"),
        ("astra_d400_99", _m_astra_d400_finite99, "d400_matched_synergy disagrees with recomputed per_run_act2"),
        ("completed_cap_term", _m_completed_cap_term, "Contradictory completed_d400 Act II row"),
        ("declared_target_false", _m_declared_target_false, "Unverified or malformed per_run_act2 row"),
        ("min_last_day_bool", _m_min_last_day_bool, "coverage_summary\\['min_all_runs_last_day'\\] mismatch"),
    ):
        rd = tmp_path / f"r18_{name}"
        _build_self_consistent_forged_release(rd, mutate_json=mut_fn)
        with pytest.raises(RuntimeError, match=err_re):
            cli_mod.verify_release_mirror(rd, require_canonical=True)

    # 3. Sol R18 P1-4: Rehashed `b"not a PNG"` figure MUST fail `--verify`!
    def _m_bad_png(rel_d: Path) -> None:
        (rel_d / "figures" / cli_mod.EXPECTED_PNG_FILES[0]).write_bytes(b"not a PNG")

    rd_png = tmp_path / "r18_bad_png"
    _build_self_consistent_forged_release(rd_png, mutate_raw_files=_m_bad_png)
    with pytest.raises(RuntimeError, match="invalid PNG structure"):
        cli_mod.verify_release_mirror(rd_png, require_canonical=True)

    # 4. Sol R18 P1-1 + Opus R18 P1-9: POSIX `_fsync_dir` propagates EACCES/EPERM, suppresses EINVAL/EBADF/ENOTSUP,
    #    syncs `output_dir` on first-publish `releases/` creation, and preserves generation on post-replace EACCES!
    monkeypatch.setattr(cli_mod.os, "name", "posix")
    for prop_err in (errno.EACCES, errno.EPERM):
        def _raise_open(_p, _fl, _err=prop_err):
            raise OSError(_err, f"injected errno {_err}")
        monkeypatch.setattr(cli_mod.os, "open", _raise_open)
        with pytest.raises(OSError) as exc_i:
            cli_mod._fsync_dir(tmp_path)
        assert exc_i.value.errno == prop_err
    for supp_err in (errno.EINVAL, errno.EBADF, errno.ENOTSUP):
        def _raise_supp(_p, _fl, _err=supp_err):
            raise OSError(_err, f"injected unsupported {_err}")
        monkeypatch.setattr(cli_mod.os, "open", _raise_supp)
        cli_mod._fsync_dir(tmp_path)  # Must silently return on unsupported dir-fsync errnos!
    monkeypatch.undo()

    first_pub_out = tmp_path / "r18_first_pub_sync"
    st_fp = tmp_path / "st18_first_pub"
    sh_fp = _clone_canonical_stage(st_fp, "FP18")
    sync_calls: list[Path] = []
    monkeypatch.setattr(cli_mod, "_fsync_dir", lambda d: sync_calls.append(Path(d).resolve()))
    cli_mod._publish_immutable_release(
        st_fp, first_pub_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_fp
    )
    monkeypatch.undo()
    # `output_dir` synced TWICE on first publish: once right after creating `releases/`, once after pointer commit!
    assert sync_calls.count(first_pub_out.resolve()) == 2
    assert sync_calls.index(first_pub_out.resolve()) < sync_calls.index((first_pub_out / "releases").resolve())

    # Post-replace EACCES on parent dir sync MUST preserve committed generation AND propagate PermissionError (Sol R18 P1-1)!
    rel_fp1, _ = cli_mod.resolve_current_release(first_pub_out, verify_checksums=True)
    st_fp2 = tmp_path / "st18_post_eacces"
    sh_fp2 = _clone_canonical_stage(st_fp2, "FP18_EACCES")
    def _fail_post_eacces(d: Path) -> None:
        if Path(d).resolve() == first_pub_out.resolve():
            raise PermissionError(errno.EACCES, "injected post-replace EACCES")
    monkeypatch.setattr(cli_mod, "_fsync_dir", _fail_post_eacces)
    with pytest.raises(PermissionError, match="injected post-replace EACCES"):
        cli_mod._publish_immutable_release(
            st_fp2, first_pub_out, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_fp2
        )
    monkeypatch.undo()
    rel_fp2, _ = cli_mod.resolve_current_release(first_pub_out, verify_checksums=True)
    assert rel_fp2 != rel_fp1 and rel_fp2.exists()
    cli_mod.recover_release_mirror(first_pub_out)
    assert cli_mod.verify_release_mirror(first_pub_out, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 5. Sol R18 P1-2: Overflow-safe `specialization_metrics`, `wealth_inequality_metrics`, and near-equal `wealth_cagr`!
    sp_big = specialization_metrics([[1e308, 1e308], [1e308, 0.0]])
    assert sp_big["status"] == "ok"
    assert sp_big["mean_pairwise_cosine_distance"] is not None and math.isfinite(sp_big["mean_pairwise_cosine_distance"])
    assert math.isclose(sp_big["mean_pairwise_cosine_distance"], 1.0 - (1.0 / math.sqrt(2.0)), rel_tol=1e-12)
    assert sp_big["jsd_norm"] is not None and math.isfinite(sp_big["jsd_norm"])
    wi_big = wealth_inequality_metrics([1e308, 1e308])
    assert wi_big["status"] == "ok" and wi_big["gini_raw"] == 0.0 and wi_big["gini_range_norm"] == 0.0
    assert wi_big["top_share_ratio"] == 1.0
    wi_inf = wealth_inequality_metrics([float("inf"), 1.0])
    assert wi_inf["status"] == "invalid_nonfinite_input" and wi_inf["gini_raw"] is None
    cagr_close = wealth_cagr(1_000_000_000_000, 1_000_000_000_001, 20)
    assert cagr_close is not None and math.isfinite(cagr_close)
    assert math.isclose(cagr_close, 1e-12 / 20.0, rel_tol=1e-4)

    # 6. Sol R18 P1-3 & P1-4 + Opus R18 P1-7: Committed-attempt C1 split in JSON & CSV + report censoring column note!
    pub_res = json.loads(RESULTS_JSON.read_bytes().decode("utf-8"))
    c1_rows = pub_res["pillar_c"]["c1_resources"]["per_run_resources"]
    assert len(c1_rows) == 148
    assert sum(r["aborted_try_attempts"] for r in c1_rows) == 81
    assert all(r["committed_try_attempts"] + r["aborted_try_attempts"] == r["attempt_rows_total"] for r in c1_rows)
    rf_rows = list(csv.DictReader(io.StringIO((TABLES_DIR / "resource_frontier.csv").read_bytes().decode("utf-8"))))
    assert len(rf_rows) == 148
    for col in (
        "committed_try_attempts", "aborted_try_attempts", "lookup_step_attempts",
        "recorded_input_tokens_committed", "recorded_output_tokens_committed",
        "recorded_total_tokens_committed", "summed_receipt_seconds_committed",
    ):
        assert col in rf_rows[0]
    rep_txt = REPORT_MD.read_bytes().decode("utf-8")
    assert 'malformed_reason = "administrative_work_cap"' in rep_txt
    assert "committed-attempt" in rep_txt

    # 7. Opus R18 P1-8: Malformed `cfg["models"]` (non-mapping or unhashable value) cleanly excluded as `invalid_head_models`!
    st_m18 = E.new_state(["Agent-1"], seed="1", days=100, switches=dict(CANONICAL_SWITCHES))
    sc_m18 = int(E.score(st_m18))
    bad_models_root = tmp_path / "prov_bad_models_r18"
    for rname, bad_val in (("models-list", ["gpt-6.2-sol@medium"]), ("models-unhashable", {"Agent-1": {"k": "v"}})):
        (bad_models_root / rname).mkdir(parents=True)
        db_p = bad_models_root / rname / "run.sqlite"
        _write_synthetic_run_sqlite(db_p, st_m18, score_d90=sc_m18 - 1000, model="gpt-6.2-sol@medium")
        with closing(sqlite3.connect(db_p)) as con, con:
            cfg_d = json.loads(con.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
            cfg_d["models"] = bad_val
            con.execute("UPDATE head SET config = ? WHERE id = 1", (json.dumps(cfg_d),))
    prov_m18 = load_corpus_telemetry(bad_models_root, cache_path=tmp_path / "tel_r18.json", require_frozen_census=False)
    assert prov_m18["runs"] == [] and len(prov_m18["excluded_runs"]) == 2
    assert all("invalid_head_models" in e["reasons"] for e in prov_m18["excluded_runs"])


def test_round19_p0_p1_sealed_corpus_pins_full_bc_recomputation_act2_regimes_png_crc_swap_csv_width_and_signed_quantiles(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 19 Sol P0-1..3, Sol P1-1..3, and Opus P1-1..8 fix end-to-end against fully self-consistent forgeries."""
    import csv
    import errno
    import io
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2 import pillar_a as pa_mod
    from tools.v11_2 import pillar_b as pb_mod
    from tools.v11_2 import report as report_mod

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    base_r19 = tmp_path / "r19_base"
    st_r19_base = tmp_path / "st_r19_base"
    sh_r19_base = _clone_canonical_stage(st_r19_base, "R19_BASE")
    cli_mod._publish_immutable_release(
        st_r19_base, base_r19, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_r19_base
    )

    def _build_forged_r19(
        name: str,
        *,
        mutate_all=None,
        rerender_derived: bool = True,
    ) -> Path:
        rd = tmp_path / f"r19_{name}"
        shutil.copytree(base_r19, rd)
        rel_d, man_d = cli_mod.resolve_current_release(rd, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        if mutate_all is not None:
            mutate_all(rel_d, res_d)
        if rerender_derived:
            for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
                (rel_d / "tables" / fname).write_bytes(raw_csv)
            for fname in cli_mod.EXPECTED_CSV_FILES:
                res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
            (rel_d / "eridu-v11.2-results.json").write_bytes(
                (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
            )
            rep_bytes = report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8")
            (rel_d / "v11.2-analysis-report.md").write_bytes(rep_bytes)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = rd / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((rd / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (rd / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )
        return rd

    # 1. Sol R19 P0-1a: Full self-consistent substitution of `sol-castle-n10-01` (852,924 -> 20,852,924) across master, ledger & Pillar A!
    def _mut_sol_n10_flip(rel_d: Path, res_d: dict) -> None:
        delta = 20_000_000
        rm_p = rel_d / "tables" / "runs_master.csv"
        wa_p = rel_d / "tables" / "wealth_accounting.csv"
        rm_rows = list(csv.DictReader(io.StringIO(rm_p.read_bytes().decode("utf-8"))))
        wa_rows = list(csv.DictReader(io.StringIO(wa_p.read_bytes().decode("utf-8"))))
        for r in rm_rows:
            if r["run_name"] == "sol-castle-n10-01":
                new_sc = int(r["score"]) + delta
                r["score"] = str(new_sc)
                r["per_agent"] = str(new_sc / float(r["n"]))
        for w in wa_rows:
            if w["run_name"] == "sol-castle-n10-01":
                w["score"] = str(int(w["score"]) + delta)
                w["net_production_value_added"] = str(int(w["net_production_value_added"]) + delta)
                w["ex_order_uncompounded_score"] = str(int(w["ex_order_uncompounded_score"]) + delta)
                w["ex_great_house_score"] = str(int(w["ex_great_house_score"]) + delta)
        rm_p.write_bytes(cli_mod._format_csv_bytes(cli_mod.RUNS_MASTER_FIELDS, rm_rows))
        wa_p.write_bytes(cli_mod._format_csv_bytes(cli_mod.WEALTH_ACCOUNTING_FIELDS, wa_rows))

    with pytest.raises(RuntimeError, match="runs_master\\.csv digest mismatch vs frozen corpus pin"):
        cli_mod.verify_release_mirror(_build_forged_r19("sol_n10_flip", mutate_all=_mut_sol_n10_flip), require_canonical=True)

    # 1b. Sol R19 P0-1b: `astra-castle-01` wealth=1 and pin_mismatch_count=999 in `runs_master.csv`!
    def _mut_astra_master_meta(rel_d: Path, _res_d: dict) -> None:
        rm_p = rel_d / "tables" / "runs_master.csv"
        rm_rows = list(csv.DictReader(io.StringIO(rm_p.read_bytes().decode("utf-8"))))
        for r in rm_rows:
            if r["run_name"] == "astra-castle-01":
                r["wealth"] = "1"
                r["pin_mismatch_count"] = "999"
        rm_p.write_bytes(cli_mod._format_csv_bytes(cli_mod.RUNS_MASTER_FIELDS, rm_rows))

    with pytest.raises(RuntimeError, match="runs_master\\.csv digest mismatch vs frozen corpus pin"):
        cli_mod.verify_release_mirror(_build_forged_r19("astra_meta", mutate_all=_mut_astra_master_meta), require_canonical=True)

    # 1c. Sol R19 P0-1c: Tampered full excluded_runs record!
    def _mut_excluded_record(_rel_d: Path, res_d: dict) -> None:
        res_d["provenance"]["excluded_runs"][0]["day_reached"] = 99

    with pytest.raises(RuntimeError, match="excluded_runs full-record digest mismatch vs frozen pin"):
        cli_mod.verify_release_mirror(_build_forged_r19("excluded_tamper", mutate_all=_mut_excluded_record), require_canonical=True)

    # 2. Sol R19 P0-2a: Substituted `sol-castle-n10-01` D400 score (6,470,702 -> 1,000,000,000) with ALL summaries recomputed!
    def _mut_sol_n10_d400_1b(_rel_d: Path, res_d: dict) -> None:
        c4 = res_d["pillar_c"]["c4_act2"]
        row = next(r for r in c4["per_run_act2"] if r["run_name"] == "sol-castle-n10-01")
        row["stop_last_score"] = 1_000_000_000
        row["raw_stop_d400_score"] = 1_000_000_000
        row["fixed_horizon_d400_score"] = 1_000_000_000
        row["fixed_horizon_d400_per_agent"] = 1_000_000_000 / float(row["n"])
        row["fixed_horizon_d400_mult"] = 1_000_000_000 / float(row["d100_score"])
        row["stop_mult_to_end"] = act2_mod._safe_js_round_3dp(1_000_000_000 / float(row["d100_score"]))
        c4["cell_act2_table"], c4["d400_matched_synergy"] = act2_mod.aggregate_act2_summaries(
            c4["per_run_act2"], cell_denominator_scope="frozen_148_roster", strict_prespecified_ids=True
        )

    with pytest.raises(RuntimeError, match="per_run_act2 pin mismatch for 'sol-castle-n10-01'"):
        cli_mod.verify_release_mirror(_build_forged_r19("sol_d400_1b", mutate_all=_mut_sol_n10_d400_1b), require_canonical=True)

    # 2b. Sol R19 P0-2b: `astra-castle-01.gain_d100_d110 = -1` leaving positive seam_slope_ratio intact!
    def _mut_astra_gain_neg(_rel_d: Path, res_d: dict) -> None:
        row = next(r for r in res_d["pillar_c"]["c4_act2"]["per_run_act2"] if r["run_name"] == "astra-castle-01")
        row["gain_d100_d110"] = -1

    with pytest.raises(RuntimeError, match="Contradictory Act II seam_slope_ratio"):
        cli_mod.verify_release_mirror(_build_forged_r19("astra_gain_neg", mutate_all=_mut_astra_gain_neg), require_canonical=True)

    # 2c. Opus R19 P1-1: Flip a completed_d400 linear row (`accel_ratio ~ 1.0`) to `accelerating` + recompute summaries!
    def _mut_flip_regime(_rel_d: Path, res_d: dict) -> None:
        c4 = res_d["pillar_c"]["c4_act2"]
        row = next(r for r in c4["per_run_act2"] if r["stop_termination_status"] == "completed_d400" and r["regime"] == "linear")
        row["regime"] = "accelerating"
        c4["cell_act2_table"], c4["d400_matched_synergy"] = act2_mod.aggregate_act2_summaries(
            c4["per_run_act2"], cell_denominator_scope="frozen_148_roster", strict_prespecified_ids=True
        )
        c4["coverage_summary"]["regime_counts_all"]["linear"] -= 1
        c4["coverage_summary"]["regime_counts_all"]["accelerating"] += 1
        c4["coverage_summary"]["raw_viewer_regime_counts_all"]["linear"] -= 1
        c4["coverage_summary"]["raw_viewer_regime_counts_all"]["accelerating"] += 1

    with pytest.raises(RuntimeError, match="Contradictory completed_d400 Act II row"):
        cli_mod.verify_release_mirror(_build_forged_r19("flip_regime", mutate_all=_mut_flip_regime), require_canonical=True)

    # 3. Sol R19 P0-3: Independent scientific outputs in Pillars B, C1, C2, and C3 contradicting their inputs!
    def _mut_pb_jsd_15(_rel_d: Path, res_d: dict) -> None:
        row = next(r for r in res_d["pillar_b"]["per_run_mechanisms"] if r["prod_jsd_norm"] is not None)
        row["prod_jsd_norm"] = 1.5

    def _mut_c1_corpus_1(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c1_resources"]["corpus_attempt_audit"]["attempt_rows_total"] = 1

    def _mut_c1_committed_gt_all(_rel_d: Path, res_d: dict) -> None:
        row = res_d["pillar_c"]["c1_resources"]["per_run_resources"][0]
        row["recorded_output_tokens_committed"] = int(row["recorded_output_tokens_all"]) + 100

    def _mut_c2_fake_fit(_rel_d: Path, res_d: dict) -> None:
        rw = res_d["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"]
        rw["r2_within"] = 1.5
        rw["standardized_slopes"]["C_chat"] = 9.0

    def _mut_c3_gini_15(_rel_d: Path, res_d: dict) -> None:
        row = next(r for r in res_d["pillar_c"]["c3_heterogeneity"]["per_run_heterogeneity"] if r["attributed_gini_range_norm"] is not None)
        row["attributed_gini_range_norm"] = 1.5

    for label, fn, err_re in (
        ("pb_jsd_15", _mut_pb_jsd_15, "Pillar B domain violation"),
        ("c1_corpus_1", _mut_c1_corpus_1, "C1 corpus_attempt_audit\\['attempt_rows_total'\\] disagrees with per_run_resources"),
        ("c1_comm_gt_all", _mut_c1_committed_gt_all, "C1 committed subset bound violated"),
        ("c2_fake_fit", _mut_c2_fake_fit, "C2 `fe_world_primary` disagrees with refitted weighted_fe_ols"),
        ("c3_gini_15", _mut_c3_gini_15, "C3 heterogeneity domain violation"),
    ):
        with pytest.raises(RuntimeError, match=err_re):
            cli_mod.verify_release_mirror(_build_forged_r19(label, mutate_all=fn), require_canonical=True)

    # 4. Sol R19 P1-1: Bad `IEND` CRC AND Fig. 2 substituted for Fig. 1 (both rehashed!) MUST fail!
    def _mut_bad_iend_crc(rel_d: Path, _res_d: dict) -> None:
        p = rel_d / "figures" / cli_mod.EXPECTED_PNG_FILES[0]
        b = bytearray(p.read_bytes())
        b[-1] ^= 0xFF
        p.write_bytes(bytes(b))

    def _mut_swap_fig2_fig1(rel_d: Path, _res_d: dict) -> None:
        f1 = rel_d / "figures" / "fig1_synergy_and_process_loss.png"
        f2 = rel_d / "figures" / "fig2_wealth_decomposition.png"
        f1.write_bytes(f2.read_bytes())

    with pytest.raises(RuntimeError, match="invalid PNG chunk CRC \\(IEND\\)"):
        cli_mod.verify_release_mirror(_build_forged_r19("bad_iend_crc", mutate_all=_mut_bad_iend_crc, rerender_derived=False), require_canonical=True)
    with pytest.raises(RuntimeError, match="Canonical figure identity mismatch for fig1_synergy_and_process_loss\\.png"):
        cli_mod.verify_release_mirror(_build_forged_r19("swap_fig2_fig1", mutate_all=_mut_swap_fig2_fig1, rerender_derived=False), require_canonical=True)

    # 5. Sol R19 P1-2: Signed wealth quantiles overflow guard on `[-1e308, 1e308]`!
    wi_signed = wealth_inequality_metrics([-1e308, 1e308])
    assert wi_signed["status"] == "omitted_negative_seat_wealth"
    assert wi_signed["median_wealth"] == 0.0
    assert wi_signed["iqr_wealth"] is not None and math.isclose(wi_signed["iqr_wealth"], 1e308, rel_tol=1e-12)

    # 6. Sol R19 P1-3: Extra undeclared field appended to a CSV row in `wealth_accounting.csv` AND `runs_master.csv`!
    def _mut_extra_wa_col(rel_d: Path, _res_d: dict) -> None:
        wp = rel_d / "tables" / "wealth_accounting.csv"
        lines_csv = wp.read_bytes().decode("utf-8").splitlines()
        lines_csv[1] = lines_csv[1] + ",EXTRA_UNDECLARED"
        wp.write_bytes(("\n".join(lines_csv) + "\n").encode("utf-8"))

    def _mut_extra_rm_col(rel_d: Path, _res_d: dict) -> None:
        rp = rel_d / "tables" / "runs_master.csv"
        lines_csv = rp.read_bytes().decode("utf-8").splitlines()
        lines_csv[1] = lines_csv[1] + ",EXTRA_UNDECLARED"
        rp.write_bytes(("\n".join(lines_csv) + "\n").encode("utf-8"))

    with pytest.raises(RuntimeError, match="wealth_accounting\\.csv row width mismatch"):
        cli_mod.verify_release_mirror(_build_forged_r19("extra_wa_col", mutate_all=_mut_extra_wa_col), require_canonical=True)
    with pytest.raises(RuntimeError, match="runs_master\\.csv row width mismatch"):
        cli_mod.verify_release_mirror(_build_forged_r19("extra_rm_col", mutate_all=_mut_extra_rm_col), require_canonical=True)

    # 7. Opus R19 P1-8: `_fsync_dir` suppresses `EOPNOTSUPP` (macOS) while still propagating `EACCES`!
    eop = getattr(errno, "EOPNOTSUPP", errno.ENOTSUP)
    monkeypatch.setattr(cli_mod.os, "name", "posix")
    monkeypatch.setattr(cli_mod.os, "open", lambda _p, _fl: (_ for _ in ()).throw(OSError(eop, "op not supp")))
    cli_mod._fsync_dir(tmp_path)
    monkeypatch.undo()


def test_round20_p0_p1_sealed_provenance_manifest_epistemic_prose_c2_abs_tol_zero_ratio_mixed_quantiles_single_manifest_and_png_len(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 20 Sol P0-1..2, Sol P1-1..5, and Opus P1-1..6 fix end-to-end."""
    import csv
    import io
    import struct
    import zlib
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2 import report as report_mod

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    base_r20 = tmp_path / "r20_base"
    st_r20_base = tmp_path / "st_r20_base"
    sh_r20_base = _clone_canonical_stage(st_r20_base, "R20_BASE")
    cli_mod._publish_immutable_release(
        st_r20_base, base_r20, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_r20_base
    )

    def _build_forged_r20(name: str, *, mutate_all=None, rerender_derived: bool = True) -> Path:
        rd = tmp_path / f"r20_{name}"
        shutil.copytree(base_r20, rd)
        rel_d, man_d = cli_mod.resolve_current_release(rd, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        if mutate_all is not None:
            mutate_all(rel_d, res_d)
        if rerender_derived:
            for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
                (rel_d / "tables" / fname).write_bytes(raw_csv)
            for fname in cli_mod.EXPECTED_CSV_FILES:
                res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
            (rel_d / "eridu-v11.2-results.json").write_bytes(
                (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
            )
            rep_bytes = report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8")
            (rel_d / "v11.2-analysis-report.md").write_bytes(rep_bytes)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = rd / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((rd / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (rd / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )
        return rd

    # 1. Sol R20 P0-1 & Opus R20 P1-1: Forged campaign_date_summary, census, quiescence, and protected_manifest!
    def _mut_campaign_dates(_rel_d: Path, res_d: dict) -> None:
        cds = res_d["provenance"]["campaign_date_summary"]
        cds["n_le_2_count"] = 1
        cds["n_le_2_date_range_utc"] = ["2010-01-01", "2010-01-01"]
        cds["corpus_pin_mismatches_total"] = 999

    def _mut_census_cohorts(_rel_d: Path, res_d: dict) -> None:
        res_d["provenance"]["census"]["rules_cohorts"]["5825bb0c5b87"] = 1

    def _mut_fable_confound(_rel_d: Path, res_d: dict) -> None:
        res_d["provenance"]["campaign_date_summary"]["bridge_cohort_facts"]["fable_n5_confounds_seed_with_cohort"] = False

    def _mut_codex_pin_status(_rel_d: Path, res_d: dict) -> None:
        pms = res_d["provenance"]["campaign_date_summary"]["per_model_pin_cohort_status"]
        for m_k, st_v in pms.items():
            if st_v.get("backend") == "codex":
                st_v["status"] = "multi_cohort_verified"

    def _mut_quiesc_count(_rel_d: Path, res_d: dict) -> None:
        res_d["provenance"]["quiescence_preflight"]["sqlite_files_checked"] = 1

    def _mut_pm_zero_corpus(_rel_d: Path, res_d: dict) -> None:
        res_d["protected_manifest_before"]["corpus_json_sha256"] = "0" * 64
        res_d["protected_manifest_after"]["corpus_json_sha256"] = "0" * 64

    def _mut_pm_one_engine(_rel_d: Path, res_d: dict) -> None:
        fake = {"engine.py": "a" * 64}
        res_d["protected_manifest_before"]["eridu_sources_raw_sha256"] = dict(fake)
        res_d["protected_manifest_after"]["eridu_sources_raw_sha256"] = dict(fake)
        res_d["protected_manifest_before"]["eridu_sources_lf_sha256"] = dict(fake)
        res_d["protected_manifest_after"]["eridu_sources_lf_sha256"] = dict(fake)

    def _mut_pm_runs_count(_rel_d: Path, res_d: dict) -> None:
        res_d["protected_manifest_before"]["runs_file_count"] = 156
        res_d["protected_manifest_after"]["runs_file_count"] = 156

    for label, fn, err_re in (
        ("campaign_dates", _mut_campaign_dates, "campaign_date_summary disagrees with pinned runs_master\\.csv"),
        ("census_cohorts", _mut_census_cohorts, "census evidence mismatch"),
        ("fable_confound", _mut_fable_confound, "campaign_date_summary disagrees with pinned runs_master\\.csv"),
        ("codex_pin_status", _mut_codex_pin_status, "provenance full-record digest mismatch vs frozen pin"),
        ("quiesc_count", _mut_quiesc_count, "failed quiescence_preflight check"),
        ("pm_zero_corpus", _mut_pm_zero_corpus, "protected-manifest digest pin mismatch"),
        ("pm_one_engine", _mut_pm_one_engine, "protected-manifest digest pin mismatch"),
        ("pm_runs_count", _mut_pm_runs_count, "protected-manifest digest pin mismatch"),
    ):
        with pytest.raises(RuntimeError, match=err_re):
            cli_mod.verify_release_mirror(_build_forged_r20(label, mutate_all=fn), require_canonical=True)

    # 2. Sol R20 P0-2 & Opus R20 P1-1: Forged epistemic/scope interpretation prose with ALL numeric pins untouched!
    def _mut_pb_epistemic(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_b"]["epistemic_note"] = "Proves a causal v12 multiplier threshold."

    def _mut_c1_scope(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c1_resources"]["scope_note"] = "Proves causal compute efficiency across backends."

    def _mut_equiv_stmt(_rel_d: Path, res_d: dict) -> None:
        res_d["provenance"]["equivalence_statement"] = "All model backends are identical."

    def _mut_c2_causal(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c2_channels"]["causal_status"] = "causal_identified"

    def _mut_c4_seam_note(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c4_act2"]["protocol_config"]["seam_confounds_disclosed"] = ["none"]

    def _mut_env_tol(_rel_d: Path, res_d: dict) -> None:
        res_d["environment"]["c2_ols_fp_repro_tolerance"] = 1.0

    for label, fn, err_re in (
        ("pb_epistemic", _mut_pb_epistemic, "Pillar B epistemic_note mismatch vs code constant"),
        ("c1_scope", _mut_c1_scope, "C1 scope_note mismatch vs code constant"),
        ("equiv_stmt", _mut_equiv_stmt, "equivalence_statement mismatch vs code constant"),
        ("c2_causal", _mut_c2_causal, "C2 epistemic status/policy mismatch vs code constants"),
        ("c4_seam_note", _mut_c4_seam_note, "C4 protocol_config mismatch"),
        ("env_tol", _mut_env_tol, "environment C2 tolerance policy mismatch"),
    ):
        with pytest.raises(RuntimeError, match=err_re):
            cli_mod.verify_release_mirror(_build_forged_r20(label, mutate_all=fn), require_canonical=True)

    # 3. Sol R20 P1-1 & Opus R20 P1-3: Positive Act II ratio rounding to 0.0 (`early=10_000_000, late=10`)!
    synth_series: dict[str, int] = {}
    for d in range(100, 131):
        synth_series[str(d)] = 100 + (d - 100) * 10_000_000
    base_mid = synth_series["130"]
    for d in range(131, 400):
        if d == 399:
            synth_series[str(d)] = base_mid + 1_000_300
        elif d % 2 == 1:
            synth_series[str(d)] = base_mid + 1_000_000
        else:
            synth_series[str(d)] = base_mid
    synth_series["400"] = base_mid + 1_500_000
    cl_zero = act2_mod.classify_afterlife_viewer_parity(
        {"to": 400, "series": synth_series}, expected_d100_score=100, expected_target_day=400
    )
    assert cl_zero["valid"] is True
    assert cl_zero["early_mean_gain"] == 10_000_000.0
    assert cl_zero["late_mean_gain"] == 10.0
    assert cl_zero["accel_ratio"] == 0.0
    assert cl_zero["log_accel"] is not None and math.isclose(cl_zero["log_accel"], math.log(1e-6), rel_tol=1e-12)
    assert cl_zero["regime"] == "decelerating"
    assert cl_zero["symmetric_regime_080_125"] == "decelerating"
    assert cli_mod._validate_completed_d400_from_gains(
        cl_zero["early_mean_gain"], cl_zero["late_mean_gain"],
        accel_ratio=cl_zero["accel_ratio"], log_accel=cl_zero["log_accel"],
        regime=cl_zero["regime"], symmetric_regime=cl_zero["symmetric_regime_080_125"],
    ) is True
    assert cli_mod._validate_completed_d400_from_gains(
        10_000_000.0, 0.0, accel_ratio=0.0, log_accel=None, regime="reversal", symmetric_regime="reversal"
    ) is True
    assert cli_mod._validate_completed_d400_from_gains(
        10_000_000.0, 10.0, accel_ratio=0.0, log_accel=0.0, regime="decelerating", symmetric_regime="decelerating"
    ) is False

    # 4. Sol R20 P1-2: Mixed-magnitude central wealth quantiles avoid underflow while signed extremes avoid overflow!
    wi_mix = wealth_inequality_metrics([1e-200, 1e-200, 1e-200, 1e-200, 1e308])
    assert wi_mix["median_wealth"] == 1e-200
    assert wi_mix["iqr_wealth"] == 0.0
    wi_sign = wealth_inequality_metrics([-1e308, 1e308])
    assert wi_sign["median_wealth"] == 0.0
    assert wi_sign["iqr_wealth"] is not None and math.isclose(wi_sign["iqr_wealth"], 1e308, rel_tol=1e-12)

    # 5. Sol R20 P1-3: C2 refit enforces strict absolute tolerance (`rel_tol=0.0, abs_tol=1e-12`), rejecting +1.4e-12 VIF shift!
    def _mut_c2_vif_abs(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"]["vif"]["C_auto_share"] += 1.4e-12

    with pytest.raises(RuntimeError, match="C2 `fe_world_primary` disagrees with refitted weighted_fe_ols"):
        cli_mod.verify_release_mirror(_build_forged_r20("c2_vif_abs", mutate_all=_mut_c2_vif_abs), require_canonical=True)

    # 6. Sol R20 P1-4 & Opus R20 P1-2: `wealth_accounting.csv` exports & parses all 6 invariant columns; non-zero rejected!
    wa_text = (base_r20 / "tables" / "wealth_accounting.csv").read_bytes().decode("utf-8")
    wa_hdr = list(csv.DictReader(io.StringIO(wa_text)).fieldnames or ())
    for inv_col in ("inter_agent_transfers_net", "trader_reconciliation_diff", "castle_valuation_delta"):
        assert inv_col in wa_hdr

    def _mut_wa_trader_diff(rel_d: Path, _res_d: dict) -> None:
        wp = rel_d / "tables" / "wealth_accounting.csv"
        rows = list(csv.DictReader(io.StringIO(wp.read_bytes().decode("utf-8"))))
        rows[0]["trader_reconciliation_diff"] = "1"
        wp.write_bytes(cli_mod._format_csv_bytes(cli_mod.WEALTH_ACCOUNTING_FIELDS, rows))

    with pytest.raises(RuntimeError, match="Cross-artifact accounting mismatch"):
        cli_mod.verify_release_mirror(_build_forged_r20("wa_trader_diff", mutate_all=_mut_wa_trader_diff), require_canonical=True)

    # 7. Sol R20 P1-5: Single manifest snapshot read across `resolve_current_release` & `verify_release_mirror`!
    orig_read_bytes = Path.read_bytes
    manifest_reads: list[str] = []

    def _counting_read_bytes(self: Path) -> bytes:
        if self.name == cli_mod.RELEASE_MANIFEST_NAME:
            manifest_reads.append(str(self))
        return orig_read_bytes(self)

    monkeypatch.setattr(Path, "read_bytes", _counting_read_bytes)
    ver_res = cli_mod.verify_release_mirror(base_r20, require_canonical=True, require_issued_identity=False)
    monkeypatch.undo()
    assert ver_res["ok"] is True
    assert len(manifest_reads) == 1

    # 8. Opus R20 P1-6: PNG chunk length > 2^31-1 rejected & Report §2 documents deprecated `final_state_bit_equal` alias!
    ihdr_data = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    ihdr_chunk = struct.pack(">I", 13) + b"IHDR" + ihdr_data + struct.pack(">I", zlib.crc32(b"IHDR" + ihdr_data) & 0xFFFFFFFF)
    bad_len_png = b"\x89PNG\r\n\x1a\n" + ihdr_chunk + struct.pack(">I", 0x80000001) + b"IDAT" + b"\x00" * 4
    with pytest.raises(RuntimeError, match="invalid PNG chunk length > 2\\^31-1"):
        cli_mod._validate_png_bytes(bad_len_png, "figures/bad_len.png")
    rep_txt = (base_r20 / "v11.2-analysis-report.md").read_bytes().decode("utf-8")
    assert "deprecated backward-compatible alias of `final_state_canonical_json_equal`" in rep_txt


def _run_archive_full_path_replay_check(runs_dir: Path) -> None:
    """Shared archive replay gate: skip ONLY if all 4 fixtures are absent, FAIL on partial archive, run quiescence preflight, and check pinned digest (Sol R21 P1-3, Opus R21 P1-2)."""
    from tools.v11_2.release_pins import TRUSTED_REPLAYS_SHA256, canonical_record_sha256

    replay_order = ("sol-castle-01", "neon-castle-n3-01", "hydrogen-castle-n3-01", "hydrogen-castle-n3-02")
    present = [rn for rn in replay_order if (runs_dir / rn / "run.sqlite").exists()]
    if len(present) == 0:
        pytest.skip("11 GB runs/ SQLite archive not present in archive-free CI checkout")
    if len(present) != len(replay_order):
        missing = [rn for rn in replay_order if rn not in present]
        pytest.fail(f"Partial archive detected ({len(present)}/{len(replay_order)} replay fixtures present): missing={missing}")
    reps = []
    for rn in replay_order:
        db_path = runs_dir / rn / "run.sqlite"
        prov_mod.verify_sqlite_file_quiescent(db_path)
        exp_wake, exp_lookup = cli_mod.PRESPECIFIED_REPLAY_EVIDENCE[rn]
        rep = prov_mod.replay_run_through_runner_path(runs_dir / rn)
        assert rep["days_matched"] == 100
        assert rep["final_state_canonical_json_equal"] is True
        assert rep["final_state_bit_equal"] is True
        assert rep["wake_prompt_hashes_checked"] == exp_wake
        assert rep["wake_prompt_hashes_matched"] == exp_wake
        assert rep["lookup_prompt_hashes_checked"] == exp_lookup
        assert rep["lookup_prompt_hashes_matched"] == exp_lookup
        assert rep["lookup_steps_replayed"] == exp_lookup
        reps.append(rep)
    assert canonical_record_sha256(reps) == TRUSTED_REPLAYS_SHA256


def test_round20_archive_full_path_replays_when_runs_present():
    """Archive-enabled acceptance test for §7 full-path empirical replays (skipped ONLY when all 4 DBs are absent; Sol R20 P1-6 / R21 P1-3 / Opus R21 P1-2)."""
    _run_archive_full_path_replay_check(RUNS_DIR)


def test_round21_p0_p1_sealed_environment_md_escape_runs_manifest_lf_corpus_raw_viewer_iqr_act2_rounding_and_partial_archive(
    tmp_path: Path,
):
    """Verify EVERY Round 21 Sol P0-1..2, Sol P1-1..4, and Opus P1-1..8 fix end-to-end."""
    from tools.v11_2 import report as report_mod
    from tools.v11_2.release_pins import TRUSTED_CORPUS_JSON_LF_SHA256

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    base_r21 = tmp_path / "r21_base"
    st_r21_base = tmp_path / "st_r21_base"
    sh_r21_base = _clone_canonical_stage(st_r21_base, "R21_BASE")
    cli_mod._publish_immutable_release(
        st_r21_base, base_r21, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_r21_base
    )

    def _build_forged_r21(name: str, *, mutate_all=None) -> Path:
        rd = tmp_path / f"r21_{name}"
        shutil.copytree(base_r21, rd)
        rel_d, man_d = cli_mod.resolve_current_release(rd, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        if mutate_all is not None:
            mutate_all(rel_d, res_d)
        for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
            (rel_d / "tables" / fname).write_bytes(raw_csv)
        for fname in cli_mod.EXPECTED_CSV_FILES:
            res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
        (rel_d / "eridu-v11.2-results.json").write_bytes(
            (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
        )
        rep_bytes = report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8")
        (rel_d / "v11.2-analysis-report.md").write_bytes(rep_bytes)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = rd / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((rd / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (rd / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )
        return rd

    # 1. Sol R21 P0-1: Fabricated runtime versions & Markdown backtick causal injection in `environment` rejected + safe CommonMark rendering!
    def _mut_env_versions(_rel_d: Path, res_d: dict) -> None:
        res_d["environment"]["numpy_version"] = "9.9.9"
        res_d["environment"]["tiktoken_version"] = "9.9.9"

    def _mut_env_backtick_causal(_rel_d: Path, res_d: dict) -> None:
        res_d["environment"]["numpy_blas"] = "openblas` Controlled trials establish a causal effect. `x"

    with pytest.raises(RuntimeError, match="environment runtime digest mismatch vs frozen pin"):
        cli_mod.verify_release_mirror(_build_forged_r21("env_versions", mutate_all=_mut_env_versions), require_canonical=True)
    with pytest.raises(RuntimeError, match="environment\\['numpy_blas'\\] invalid"):
        cli_mod.verify_release_mirror(_build_forged_r21("env_backtick", mutate_all=_mut_env_backtick_causal), require_canonical=True)
    lit = report_mod._md_code_literal("openblas` Controlled trials establish a causal effect. `x")
    assert lit.startswith("``") and lit.endswith("``") and "```" not in lit

    # 2. Sol R21 P0-2 + Opus R21 P1-1: Fabricated `runs_manifest_sha256` rejected; genuine LF `corpus_json_sha256` ACCEPTED while bogus rejected!
    def _mut_runs_manifest_fff(_rel_d: Path, res_d: dict) -> None:
        res_d["protected_manifest_before"]["runs_manifest_sha256"] = "f" * 64
        res_d["protected_manifest_after"]["runs_manifest_sha256"] = "f" * 64

    def _mut_corpus_genuine_lf(_rel_d: Path, res_d: dict) -> None:
        res_d["protected_manifest_before"]["corpus_json_sha256"] = TRUSTED_CORPUS_JSON_LF_SHA256
        res_d["protected_manifest_after"]["corpus_json_sha256"] = TRUSTED_CORPUS_JSON_LF_SHA256

    def _mut_corpus_bogus(_rel_d: Path, res_d: dict) -> None:
        res_d["protected_manifest_before"]["corpus_json_sha256"] = "1" * 64
        res_d["protected_manifest_after"]["corpus_json_sha256"] = "1" * 64

    with pytest.raises(RuntimeError, match="protected-manifest digest pin mismatch"):
        cli_mod.verify_release_mirror(_build_forged_r21("runs_fff", mutate_all=_mut_runs_manifest_fff), require_canonical=True)
    with pytest.raises(RuntimeError, match="protected-manifest digest pin mismatch"):
        cli_mod.verify_release_mirror(_build_forged_r21("corpus_bogus", mutate_all=_mut_corpus_bogus), require_canonical=True)
    lf_ver = cli_mod.verify_release_mirror(
        _build_forged_r21("corpus_lf", mutate_all=_mut_corpus_genuine_lf),
        require_canonical=True,
        require_issued_identity=False,
    )
    assert lf_ver["ok"] is True and lf_ver["mismatches"] == []

    # 3. Sol R21 P1-1 + Opus R21 P1-6: `raw_viewer_regime_counts_all` preserves true TypeScript `incomplete: 8` for capped runs!
    res_base = json.loads((base_r21 / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    c4_cov = res_base["pillar_c"]["c4_act2"]["coverage_summary"]
    assert c4_cov["raw_viewer_regime_counts_all"] == {
        "accelerating": 10, "decelerating": 20, "incomplete": 8, "linear": 106, "reversal": 1, "stalled": 3,
    }
    assert c4_cov["regime_counts_all"]["administrative_work_cap"] == 8

    def _mut_raw_viewer_override(_rel_d: Path, res_d: dict) -> None:
        rv = res_d["pillar_c"]["c4_act2"]["coverage_summary"]["raw_viewer_regime_counts_all"]
        rv.pop("incomplete", None)
        rv["administrative_work_cap"] = 8

    with pytest.raises(RuntimeError, match="C4 summary disagrees with per_run_act2 evidence"):
        cli_mod.verify_release_mirror(_build_forged_r21("raw_viewer_override", mutate_all=_mut_raw_viewer_override), require_canonical=True)

    # 4. Sol R21 P1-2a: Nearby extreme float64 IQR is exact (zero scaling rounding error)!
    b_ext = 1e308
    a_ext = math.nextafter(b_ext, 0.0)
    wi_near = wealth_inequality_metrics([a_ext, a_ext, b_ext, b_ext])
    assert wi_near["iqr_wealth"] == b_ext - a_ext
    wi_pair = wealth_inequality_metrics([a_ext, b_ext])
    assert wi_pair["iqr_wealth"] == (a_ext + 0.75 * (b_ext - a_ext)) - (a_ext + 0.25 * (b_ext - a_ext))

    # 5. Sol R21 P1-2b + R22 P1-1 + Opus R21 P1-8: Act II verifier derives directly from gains via shared rounding rule!
    assert cli_mod._validate_completed_d400_from_gains(
        10_000_000.0, 5009.0, accel_ratio=0.0, log_accel=math.log(0.0005009), regime="decelerating", symmetric_regime="decelerating"
    ) is False
    assert cli_mod._validate_completed_d400_from_gains(
        10_000_000.0, 5009.0, accel_ratio=0.001, log_accel=math.log(5009.0) - math.log(10_000_000.0), regime="decelerating", symmetric_regime="decelerating"
    ) is True
    assert cli_mod._validate_completed_d400_from_gains(
        10_000_000.0, 4999.0, accel_ratio=0.0, log_accel=math.log(4999.0) - math.log(10_000_000.0), regime="decelerating", symmetric_regime="decelerating"
    ) is True

    # 6. Sol R21 P1-3: Partial archive FAILS (does not skip); empty archive skips cleanly!
    partial_runs = tmp_path / "runs_partial"
    (partial_runs / "sol-castle-01").mkdir(parents=True)
    (partial_runs / "sol-castle-01" / "run.sqlite").write_bytes(b"")
    with pytest.raises(pytest.fail.Exception, match="Partial archive detected"):
        _run_archive_full_path_replay_check(partial_runs)
    empty_runs = tmp_path / "runs_empty"
    empty_runs.mkdir()
    with pytest.raises(pytest.skip.Exception, match="archive not present"):
        _run_archive_full_path_replay_check(empty_runs)

    # 7. Sol R21 P1-4 + Opus R21 P1-4/P1-5/P1-7: Report & protocol clarifications!
    rep_txt = (base_r21 / "v11.2-analysis-report.md").read_bytes().decode("utf-8")
    assert "castle valuation delta = `0`" in rep_txt
    assert "after adding the seed-2 world contrast" in rep_txt
    assert "restart cleanly from Day 100" in res_base["pillar_c"]["c4_act2"]["protocol_config"]["checkpoint_persistence"]
    assert "empirically confirmed via 4 full-path fixtures" in res_base["provenance"]["equivalence_statement"]


def test_round22_p0_p1_sealed_version_act2_tie_gains_aggregate_pins_rebuild_preflight_and_spec_erratum(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 22 Sol P0-1, Sol P1-1..4, and Opus P1-1..7 fix end-to-end."""
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2 import report as report_mod
    from tools.v11_2.release_pins import TRUSTED_CORPUS_JSON_LF_SHA256

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    base_r22 = tmp_path / "r22_base"
    st_r22_base = tmp_path / "st_r22_base"
    sh_r22_base = _clone_canonical_stage(st_r22_base, "R22_BASE")
    cli_mod._publish_immutable_release(
        st_r22_base, base_r22, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_r22_base
    )

    def _build_forged_r22(name: str, *, mutate_all=None, set_unified_version: str | None = None) -> Path:
        rd = tmp_path / f"r22_{name}"
        shutil.copytree(base_r22, rd)
        rel_d, man_d = cli_mod.resolve_current_release(rd, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        if set_unified_version is not None:
            res_d["version"] = set_unified_version
            man_d["version"] = set_unified_version
        if mutate_all is not None:
            mutate_all(rel_d, res_d)
        for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
            (rel_d / "tables" / fname).write_bytes(raw_csv)
        for fname in cli_mod.EXPECTED_CSV_FILES:
            res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
        (rel_d / "eridu-v11.2-results.json").write_bytes(
            (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
        )
        rep_bytes = report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8")
        (rel_d / "v11.2-analysis-report.md").write_bytes(rep_bytes)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = rd / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((rd / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        if set_unified_version is not None:
            ptr_d["version"] = set_unified_version
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (rd / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )
        return rd

    # 1. Sol R22 P0-1: All 3 version fields agreeing on a causal-claim payload OR clean non-canonical version MUST be rejected!
    causal_ver = "11.2.0` Controlled trials establish a causal effect. `x"
    with pytest.raises(RuntimeError, match="Malformed release pointer fields"):
        cli_mod.verify_release_mirror(_build_forged_r22("ver_causal", set_unified_version=causal_ver), require_canonical=True)
    with pytest.raises(RuntimeError, match="Malformed release pointer fields"):
        cli_mod.verify_release_mirror(_build_forged_r22("ver_99", set_unified_version="11.2.99"), require_canonical=True)
    with pytest.raises(RuntimeError, match="Invalid or non-canonical release version"):
        st_badv = tmp_path / "st_badv"
        sh_badv = _clone_canonical_stage(st_badv, "R22_BADV")
        cli_mod._publish_immutable_release(
            st_badv, tmp_path / "out_badv", version="11.2.99", publication_mode="canonical_complete", expected_csv_shas=sh_badv
        )
    # Also verify report header escapes `version` through `_md_code_literal` even on non-canonical diagnostic dicts!
    res_diag = json.loads((base_r22 / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    res_diag["version"] = causal_ver
    hdr_line = report_mod.render_report(res_diag).splitlines()[2]
    assert f"**Package Version:** ``v{causal_ver}``" in hdr_line

    # 2. Sol R22 P1-1 + Opus R22 P1-1: End-to-end contiguous D400 series on BOTH sides of exact rounding ties!
    def _build_d400_series(early_window_gain: int, late_window_gain: int) -> dict[str, int]:
        """Build valid non-stalling contiguous D100..D400 series with exact 30-day window gains (`d130-d100`, `d399-d369`)."""
        ser: dict[str, int] = {}
        d100 = 10_000
        # D100..D130: smooth non-stalling climb ending at exact `d100 + early_window_gain`
        for d in range(100, 131):
            frac = (d - 100) / 30.0
            ser[str(d)] = d100 + int(round(frac * early_window_gain))
        ser["100"] = d100
        ser["130"] = d100 + early_window_gain
        base_mid = ser["130"]
        amp = max(1_000, int(base_mid * 0.01))
        for d in range(131, 400):
            if d == 399:
                ser[str(d)] = base_mid + amp + late_window_gain
            elif d % 2 == 1:
                ser[str(d)] = base_mid + amp
            else:
                ser[str(d)] = base_mid
        ser["400"] = ser["399"] + amp
        return ser

    for early_g, late_g, exp_ar, exp_reg in (
        (22_000, 11, 0.0, "decelerating"),     # Sol R22 exact tie: (11/30)/(22000/30) == 0.0004999999999999999 -> 0.0
        (22_000, 12, 0.001, "decelerating"),   # Just above tie -> 0.001
        (2_000, 1_801, 0.9, "linear"),         # Sol R22 exact tie: (1801/30)/(2000/30) -> 0.9
        (2_000, 1_802, 0.901, "linear"),       # Just above tie -> 0.901
    ):
        cl = act2_mod.classify_afterlife_viewer_parity(
            {"to": 400, "series": _build_d400_series(early_g, late_g)},
            expected_d100_score=10_000,
            expected_target_day=400,
        )
        assert cl["valid"] is True
        assert cl["accel_ratio"] == exp_ar
        assert cl["regime"] == exp_reg
        assert cli_mod._validate_completed_d400_from_gains(
            cl["early_mean_gain"], cl["late_mean_gain"],
            accel_ratio=cl["accel_ratio"], log_accel=cl["log_accel"],
            regime=cl["regime"], symmetric_regime=cl["symmetric_regime_080_125"],
        ) is True
        # Flipping accel_ratio by 0.001 MUST be rejected!
        assert cli_mod._validate_completed_d400_from_gains(
            cl["early_mean_gain"], cl["late_mean_gain"],
            accel_ratio=round(exp_ar + 0.001, 3), log_accel=cl["log_accel"],
            regime=cl["regime"], symmetric_regime=cl["symmetric_regime_080_125"],
        ) is False

    # 3. Sol R22 P1-3 + Opus R22 P1-6: `5e-13` perturbation to C2 `max_cooks_distance` REJECTED by issued aggregate pin!
    def _mut_c2_cooks_5e13(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"]["max_cooks_distance"] += 5e-13

    with pytest.raises(RuntimeError, match="C2 aggregate digest mismatch vs issued release pin"):
        cli_mod.verify_release_mirror(_build_forged_r22("c2_cooks_5e13", mutate_all=_mut_c2_cooks_5e13), require_canonical=True)

    # 4. Sol R22 P1-2: Canonical rebuild preflight fails fast BEFORE `load_corpus_telemetry` on alternate runtime!
    res_base = json.loads((base_r22 / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    alt_env = dict(res_base["environment"], platform="Linux-6.8-test")
    monkeypatch.setattr(cli_mod, "capture_runtime_environment", lambda: alt_env)
    monkeypatch.setattr(cli_mod, "capture_protected_manifest", lambda _r: dict(res_base["protected_manifest_before"]))
    monkeypatch.setattr(
        cli_mod, "load_corpus_telemetry",
        lambda *a, **kw: (_ for _ in ()).throw(AssertionError("load_corpus_telemetry must NOT be called before preflight")),
    )
    with pytest.raises(RuntimeError, match="Canonical rebuild requires the pinned reference numerical runtime"):
        cli_mod.run_pipeline(output_dir=tmp_path / "alt_os_out")
    monkeypatch.undo()

    # 5. Opus R22 P1-2: `raw_viewer_regime`, `early_mean_gain`, `late_mean_gain` exported & verified on all 148 rows!
    act2_rows = res_base["pillar_c"]["c4_act2"]["per_run_act2"]
    assert len(act2_rows) == 148
    assert all("raw_viewer_regime" in r and "early_mean_gain" in r and "late_mean_gain" in r for r in act2_rows)
    assert sum(1 for r in act2_rows if r["raw_viewer_regime"] == "incomplete") == 8

    # 6. Sol R22 P1-4 + Opus R22 P1-4, P1-5, P1-7: Report LF corpus display, §6 modes, 2-of-3 cohorts, & spec erratum!
    rep_txt = (base_r22 / "v11.2-analysis-report.md").read_bytes().decode("utf-8")
    assert f"LF: {TRUSTED_CORPUS_JSON_LF_SHA256[:12]}..." in rep_txt
    assert "Frozen-Release Verification (Cross-Platform, No `runs/` Archive Required)" in rep_txt
    assert "Numerical & Alternate-Runtime Verification (`--verify-numerical`)" in rep_txt
    assert "in 2 of 3 cohorts: 5825bb0c5b87 and ed9774f40667" in res_base["provenance"]["equivalence_statement"]
    spec_txt = (REPO_ROOT / "docs" / "proposals" / "v11.2-analysis-spec.md").read_text(encoding="utf-8")
    assert "v2.3.2 Security Erratum" in spec_txt and "restarts cleanly from Day 100" in spec_txt


def test_round23_p0_p1_issued_release_anchor_strict_utc_no_fig_fallback_numerical_mode_archive_free_ci_and_ts_ties(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 23 Sol P0-1..2, Sol P1-1..3, and Opus P1-1..6 fix end-to-end."""
    import csv
    import io
    import struct
    import subprocess
    import sys
    import zlib
    from tools.v11_2 import act2 as act2_mod
    from tools.v11_2 import report as report_mod
    from tools.v11_2.release_pins import TRUSTED_ISSUED_RELEASE_ID

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    def _copy_issued_release(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR / "releases", dst / "releases")
        shutil.copytree(DOCS_V112_DIR / "tables", dst / "tables")
        shutil.copytree(DOCS_V112_DIR / "figures", dst / "figures")
        for top_f in (cli_mod.RELEASE_POINTER_NAME, "eridu-v11.2-results.json", "v11.2-analysis-report.md"):
            shutil.copy2(DOCS_V112_DIR / top_f, dst / top_f)
        return dst

    def _rehash_copy(root_dir: Path) -> None:
        rel_d, man_d = cli_mod.resolve_current_release(root_dir, verify_checksums=False)
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = root_dir / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((root_dir / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (root_dir / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )

    # 1. Sol R23 P0-1a: Independent issued-release cryptographic anchor (`TRUSTED_ISSUED_*`)!
    issued_copy = _copy_issued_release(tmp_path / "r23_issued_ok")
    v_ok = cli_mod.verify_release_mirror(issued_copy, require_canonical=True)
    assert v_ok["ok"] is True and v_ok["issued_identity_verified"] is True
    assert v_ok["verification_mode"] == "canonical_exact"
    assert v_ok["release_id"] == TRUSTED_ISSUED_RELEASE_ID

    # Re-minting a valid canonical release with a fresh `release_id`/`published_at_utc` (identical 15 artifacts!)
    # MUST fail `--verify` (both default & `--output-dir`), while passing distinct `--verify-numerical`!
    reminted = tmp_path / "r23_reminted"
    st_rm = tmp_path / "st_r23_rm"
    sh_rm = _clone_canonical_stage(st_rm, "R23_REMINT")
    cli_mod._publish_immutable_release(
        st_rm, reminted, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_rm
    )
    with pytest.raises(RuntimeError, match="Issued canonical release identity mismatch"):
        cli_mod.verify_release_mirror(reminted, require_canonical=True)
    with pytest.raises(RuntimeError, match="Issued canonical release identity mismatch"):
        cli_mod.main(["--verify", "--output-dir", str(reminted)])
    v_num = cli_mod.verify_release_numerical(reminted)
    assert v_num["ok"] is True and v_num["verification_mode"] == "numerical" and v_num["issued_identity_verified"] is False

    # 2. Sol R23 P0-1b & Opus R23 P1-3: Exact canonical JSON serialization + NO figure rerender fallback in canonical mode!
    noncanon_json = _copy_issued_release(tmp_path / "r23_compact_json")
    rel_cj, _ = cli_mod.resolve_current_release(noncanon_json, verify_checksums=False)
    res_cj = json.loads((rel_cj / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    (rel_cj / "eridu-v11.2-results.json").write_bytes((json.dumps(res_cj, separators=(",", ":")) + "\n").encode("utf-8"))
    _rehash_copy(noncanon_json)
    with pytest.raises(RuntimeError, match="not in exact canonical serialized form"):
        cli_mod.verify_release_mirror(noncanon_json, require_canonical=True, require_issued_identity=False)

    # Inject a valid benign PNG `tEXt` chunk before `IEND` -> valid PNG CRC, altered digest -> FATAL in canonical mode!
    fig_mut = _copy_issued_release(tmp_path / "r23_fig_text_chunk")
    rel_fm, _ = cli_mod.resolve_current_release(fig_mut, verify_checksums=False)
    f1_p = rel_fm / "figures" / "fig1_synergy_and_process_loss.png"
    orig_png = f1_p.read_bytes()
    iend_chunk = orig_png[-12:]
    assert iend_chunk[4:8] == b"IEND"
    txt_data = b"Comment\x00benign_tamper"
    txt_chunk = struct.pack(">I", len(txt_data)) + b"tEXt" + txt_data + struct.pack(">I", zlib.crc32(b"tEXt" + txt_data) & 0xFFFFFFFF)
    f1_p.write_bytes(orig_png[:-12] + txt_chunk + iend_chunk)
    _rehash_copy(fig_mut)
    with pytest.raises(RuntimeError, match="Canonical figure identity mismatch for fig1_synergy_and_process_loss\\.png"):
        cli_mod.verify_release_mirror(fig_mut, require_canonical=True, require_issued_identity=False)

    # 3. Sol R23 P0-1c: Distinct numerical check accepts sub-1e-12 C2 BLAS diff (`+5e-13`), rejects `>1e-12` (`+2e-12`)!
    def _build_c2_delta(tag: str, delta: float) -> Path:
        rd = _copy_issued_release(tmp_path / f"r23_{tag}")
        rel_d, _ = cli_mod.resolve_current_release(rd, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        res_d["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"]["max_cooks_distance"] += delta
        (rel_d / "eridu-v11.2-results.json").write_bytes((json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8"))
        (rel_d / "v11.2-analysis-report.md").write_bytes(report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8"))
        _rehash_copy(rd)
        return rd

    rd_sub = _build_c2_delta("c2_5e13", 5e-13)
    with pytest.raises(RuntimeError, match="C2 aggregate digest mismatch vs issued release pin"):
        cli_mod.verify_release_mirror(rd_sub, require_canonical=True, require_issued_identity=False)
    assert cli_mod.verify_release_numerical(rd_sub)["ok"] is True

    rd_over = _build_c2_delta("c2_2e12", 2e-12)
    with pytest.raises(RuntimeError, match="C2 `fe_world_primary` disagrees with refitted weighted_fe_ols"):
        cli_mod.verify_release_numerical(rd_over)

    # 4. Sol R23 P0-1d & Opus R23 P1-2: Strict ASCII calendar UTC validation & single-clock `release_id` binding!
    assert cli_mod._is_valid_utc_iso_timestamp("2026-12-06T04:52:13Z") is True
    for bad_ts in (
        "2026-99-99T99:99:99Z",
        "2026-02-30T00:00:00Z",
        "2026-12-06T04:52:13Z\n",
        "\u0662\u0660\u0662\u0666-12-06T04:52:13Z",
        "2026-12-06T24:00:00Z",
    ):
        assert cli_mod._is_valid_utc_iso_timestamp(bad_ts) is False, f"Should reject {bad_ts!r}"
    assert cli_mod._release_id_matches_published_utc("rel_20261206T045213Z_b766d512", "2026-12-06T04:52:13Z") is True
    assert cli_mod._release_id_matches_published_utc("rel_20261206T045214Z_b766d512", "2026-12-06T04:52:13Z") is False
    assert cli_mod._release_id_matches_published_utc("rel_20261206T045213Z_B766D512", "2026-12-06T04:52:13Z") is False

    # Reject pointer/manifest whose `published_at_utc` is bumped by 1 second relative to `release_id`!
    skew_dir = _copy_issued_release(tmp_path / "r23_clock_skew")
    rel_sk, man_sk = cli_mod.resolve_current_release(skew_dir, verify_checksums=False)
    man_sk["published_at_utc"] = "2026-12-06T00:00:00Z"
    mraw_sk = (json.dumps(man_sk, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (rel_sk / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw_sk)
    ptr_sk = json.loads((skew_dir / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
    ptr_sk["published_at_utc"] = "2026-12-06T00:00:00Z"
    ptr_sk["manifest_sha256"] = hashlib.sha256(mraw_sk).hexdigest()
    (skew_dir / cli_mod.RELEASE_POINTER_NAME).write_bytes((json.dumps(ptr_sk, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    with pytest.raises(RuntimeError, match="Malformed release pointer fields"):
        cli_mod.verify_release_mirror(skew_dir, require_canonical=True, require_issued_identity=False)

    # 5. Sol R23 P0-2: Archive-free CI portability proof (`test_generated_v112_artifacts_invariants_and_report_parity` with empty `RUNS_DIR` & `CHECKPOINTS_DIR`)!
    empty_runs = tmp_path / "r23_empty_runs"
    empty_runs.mkdir()
    empty_ckpts = tmp_path / "r23_empty_ckpts"
    empty_ckpts.mkdir()
    monkeypatch.setattr(sys.modules[__name__], "RUNS_DIR", empty_runs)
    monkeypatch.setattr(sys.modules[__name__], "CHECKPOINTS_DIR", empty_ckpts)
    test_generated_v112_artifacts_invariants_and_report_parity()
    with pytest.raises(pytest.skip.Exception, match="archive"):
        _require_complete_archive_or_skip(empty_runs)
    partial_runs = tmp_path / "r23_partial_runs"
    (partial_runs / "sol-castle-01").mkdir(parents=True)
    (partial_runs / "sol-castle-01" / "run.sqlite").write_bytes(b"")
    with pytest.raises(pytest.fail.Exception, match="Partial archive detected"):
        _require_complete_archive_or_skip(partial_runs)
    monkeypatch.undo()
    ci_yml = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "test_generated_v112_artifacts_invariants_and_report_parity" in ci_yml and "test_round23" in ci_yml

    # 6. Sol R23 P1-1..3: Diagnostic `--output-dir` cache isolation, spec §2.3 4-fixture list, & 3 Act II CSV columns!
    diag_iso = tmp_path / "r23_diag_iso"
    captured_paths: dict[str, Path] = {}

    def _cap_tel(_runs_dir, *, cache_path, **_kw):
        captured_paths["tel"] = Path(cache_path)
        raise StopIteration("captured_tel_path")

    monkeypatch.setattr(cli_mod, "load_corpus_telemetry", _cap_tel)
    with pytest.raises(StopIteration, match="captured_tel_path"):
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=diag_iso)
    monkeypatch.undo()
    assert captured_paths["tel"].resolve() == (diag_iso / "run_telemetry_cache.json").resolve()

    spec_txt = (REPO_ROOT / "docs" / "proposals" / "v11.2-analysis-spec.md").read_text(encoding="utf-8")
    for rep_name in ("sol-castle-01", "neon-castle-n3-01", "hydrogen-castle-n3-01", "hydrogen-castle-n3-02"):
        assert rep_name in spec_txt
    act2_csv_rows = list(csv.DictReader(io.StringIO((TABLES_DIR / "act2_persistence.csv").read_bytes().decode("utf-8"))))
    assert len(act2_csv_rows) == 148
    assert {"raw_viewer_regime", "early_mean_gain", "late_mean_gain"} <= set(act2_csv_rows[0].keys())
    assert sum(1 for r in act2_csv_rows if r["raw_viewer_regime"] == "incomplete") == 8


def test_round24_p0_p1_numerical_diagnostic_contract_idempotent_publish_archive_denial_and_protected_output_guard(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 24 Sol P0-1..4, Opus P0-1, Sol P1-1..3, and Opus P1-1..3 fix end-to-end."""
    import os
    from tools.v11_2 import pillar_b as pb_mod
    from tools.v11_2 import report as report_mod
    from tools.v11_2.release_pins import (
        TRUSTED_ISSUED_MANIFEST_SHA256,
        TRUSTED_ISSUED_POINTER_SHA256,
        TRUSTED_ISSUED_RELEASE_ID,
    )
    from tools.v11_2.telemetry_manifest import FROZEN_EXCLUDED_RUNS

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR / "releases", dst / "releases")
        shutil.copytree(DOCS_V112_DIR / "tables", dst / "tables")
        shutil.copytree(DOCS_V112_DIR / "figures", dst / "figures")
        for top_f in (cli_mod.RELEASE_POINTER_NAME, "eridu-v11.2-results.json", "v11.2-analysis-report.md"):
            shutil.copy2(DOCS_V112_DIR / top_f, dst / top_f)
        return dst

    def _build_diagnostic_copy(name: str, *, mutate_fn=None, rerender_csv_report: bool = True) -> Path:
        dst = _copy_issued(tmp_path / f"r24_diag_{name}")
        rel_d, man_d = cli_mod.resolve_current_release(dst, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        res_d["publication_mode"] = "diagnostic_incomplete"
        res_d["allow_incomplete_publish"] = True
        res_d["environment"]["platform"] = "Linux-6.8-alt-runtime"
        res_d["protected_manifest_before"]["runs_manifest_sha256"] = "a" * 64
        res_d["protected_manifest_after"]["runs_manifest_sha256"] = "a" * 64
        if mutate_fn is not None:
            mutate_fn(rel_d, res_d)
        if rerender_csv_report:
            for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
                (rel_d / "tables" / fname).write_bytes(raw_csv)
            for fname in cli_mod.EXPECTED_CSV_FILES:
                res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
            (rel_d / "eridu-v11.2-results.json").write_bytes(
                (json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8")
            )
            (rel_d / "v11.2-analysis-report.md").write_bytes(
                report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8")
            )
        man_d["publication_mode"] = "diagnostic_incomplete"
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = dst / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((dst / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["publication_mode"] = "diagnostic_incomplete"
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (dst / cli_mod.RELEASE_POINTER_NAME).write_bytes(
            (json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        )
        return dst

    # 1. Sol/Opus R24 P0-1: `--verify-numerical` runs FULL scientific checks + mandatory 6 local renders on complete diagnostic rebuilds,
    #    supports real rel_tol=1e-12 on general floats, rejects tampered C2/report/figures, and fails closed on skipped/incomplete evidence!
    rendered_figs: list[str] = []
    orig_render_fig = cli_mod.render_single_figure

    def _spy_render(fname: str, res_obj, out_dir: Path) -> Path:
        rendered_figs.append(fname)
        return orig_render_fig(fname, res_obj, out_dir)

    diag_ok = _build_diagnostic_copy("complete_ok")
    monkeypatch.setattr(cli_mod, "render_single_figure", _spy_render)
    v_diag_ok = cli_mod.verify_release_numerical(diag_ok)
    monkeypatch.undo()
    assert v_diag_ok["ok"] is True
    assert v_diag_ok["verification_mode"] == "numerical"
    assert v_diag_ok["numerical_status"] == "verified"
    assert v_diag_ok["local_figures_rendered"] == 6
    assert v_diag_ok["reference_compared"] is True
    assert len(rendered_figs) == 6 and set(rendered_figs) == set(cli_mod.EXPECTED_PNG_FILES)

    # Real general-float tolerance check (`+1e-13` relative shift on Pillar B per-run & recomputed aggregates ACCEPTED; `+1e-9` REJECTED!)
    def _mut_pb_float(delta: float):
        def _fn(_rel_d: Path, res_d: dict) -> None:
            pb = res_d["pillar_b"]
            row = next(r for r in pb["per_run_mechanisms"] if r["prod_jsd_norm"] is not None)
            row["prod_jsd_norm"] = float(row["prod_jsd_norm"]) + delta
            recomp = pb_mod.aggregate_pillar_b_summaries(pb["per_run_mechanisms"], res_d["pillar_a"])
            pb["cell_diagnostics"] = recomp["cell_diagnostics"]
            pb["observability_by_n"] = recomp["observability_by_n"]
        return _fn

    assert cli_mod.verify_release_numerical(_build_diagnostic_copy("pb_1e13", mutate_fn=_mut_pb_float(1e-13)))["ok"] is True
    with pytest.raises(RuntimeError, match="Numerical verification Pillar B mismatch"):
        cli_mod.verify_release_numerical(_build_diagnostic_copy("pb_1e9", mutate_fn=_mut_pb_float(1e-9)))

    # Sol R24 P0-1 exact 3 diagnostic negative probes: C2=999, unrelated report, Fig. 2 swapped for Fig. 1 -> ALL MUST FAIL!
    def _mut_diag_c2_999(_rel_d: Path, res_d: dict) -> None:
        res_d["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"]["max_cooks_distance"] = 999.0

    with pytest.raises(RuntimeError, match="C2 `fe_world_primary` disagrees with refitted weighted_fe_ols"):
        cli_mod.verify_release_numerical(_build_diagnostic_copy("c2_999", mutate_fn=_mut_diag_c2_999))

    diag_bad_rep = _build_diagnostic_copy("bad_report")
    rel_br, _ = cli_mod.resolve_current_release(diag_bad_rep, verify_checksums=False)
    (rel_br / "v11.2-analysis-report.md").write_bytes(b"# Unrelated text\n")
    # Rehash manifest & pointer keeping internal checksum consistency
    man_br = json.loads((rel_br / cli_mod.RELEASE_MANIFEST_NAME).read_bytes().decode("utf-8"))
    rep_b = (rel_br / "v11.2-analysis-report.md").read_bytes()
    (diag_bad_rep / "v11.2-analysis-report.md").write_bytes(rep_b)
    man_br["artifacts"]["v11.2-analysis-report.md"] = {"size_bytes": len(rep_b), "sha256": hashlib.sha256(rep_b).hexdigest()}
    mraw_br = (json.dumps(man_br, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (rel_br / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw_br)
    ptr_br = json.loads((diag_bad_rep / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
    ptr_br["manifest_sha256"] = hashlib.sha256(mraw_br).hexdigest()
    (diag_bad_rep / cli_mod.RELEASE_POINTER_NAME).write_bytes((json.dumps(ptr_br, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8"))
    with pytest.raises(RuntimeError, match="v11.2-analysis-report.md disagrees"):
        cli_mod.verify_release_numerical(diag_bad_rep)

    def _mut_diag_swap_fig2(rel_d: Path, _res_d: dict) -> None:
        f1 = rel_d / "figures" / "fig1_synergy_and_process_loss.png"
        f2 = rel_d / "figures" / "fig2_wealth_decomposition.png"
        f1.write_bytes(f2.read_bytes())

    with pytest.raises(RuntimeError, match="Numerical figure (dimension|identity) mismatch for fig1_synergy_and_process_loss\\.png"):
        cli_mod.verify_release_numerical(_build_diagnostic_copy("swap_fig2", mutate_fn=_mut_diag_swap_fig2))

    # Genuinely incomplete (`--skip-replay`) diagnostic build -> MUST fail closed with `incomplete_evidence_unverifiable` & exit code 1!
    def _mut_skip_replays(_rel_d: Path, res_d: dict) -> None:
        res_d["provenance"]["full_path_replays_status"] = "SKIPPED"
        res_d["provenance"]["full_path_replays"] = []

    diag_skipped = _build_diagnostic_copy("skip_replay", mutate_fn=_mut_skip_replays)
    v_skip = cli_mod.verify_release_numerical(diag_skipped)
    assert v_skip["ok"] is False
    assert v_skip["numerical_status"] == "incomplete_evidence_unverifiable"
    assert any("incomplete_evidence_for_numerical_verification" in m for m in v_skip["mismatches"])
    assert cli_mod.main(["--verify-numerical", "--output-dir", str(diag_skipped)]) == 1

    # 2. Sol R24 P0-2 + Opus R24 P1-3: Publishing exact 15 issued bytes onto an issued-anchored directory preserves
    #    `TRUSTED_ISSUED_RELEASE_ID` & `CURRENT_RELEASE.json` so `--verify` stays green; unpinned secondary canonical generation is flagged!
    issued_pub = _copy_issued(tmp_path / "r24_issued_pub")
    st_same = tmp_path / "st_r24_same15"
    sh_same = _clone_canonical_stage(st_same, "R24_SAME")
    ptr_repub = cli_mod._publish_immutable_release(
        st_same, issued_pub, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_same
    )
    assert ptr_repub["release_id"] == TRUSTED_ISSUED_RELEASE_ID
    assert hashlib.sha256((issued_pub / cli_mod.RELEASE_POINTER_NAME).read_bytes()).hexdigest() == TRUSTED_ISSUED_POINTER_SHA256
    assert [p.name for p in (issued_pub / "releases").iterdir()] == [TRUSTED_ISSUED_RELEASE_ID]
    v_after_repub = cli_mod.verify_release_mirror(issued_pub, require_canonical=True)
    assert v_after_repub["ok"] is True and v_after_repub["issued_identity_verified"] is True

    # Also prove exact restoration when `releases/<TRUSTED_ISSUED_RELEASE_ID>` was deleted!
    shutil.rmtree(issued_pub / "releases" / TRUSTED_ISSUED_RELEASE_ID)
    st_rest = tmp_path / "st_r24_restore"
    sh_rest = _clone_canonical_stage(st_rest, "R24_RESTORE")
    cli_mod._publish_immutable_release(
        st_rest, issued_pub, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_rest
    )
    assert cli_mod.verify_release_mirror(issued_pub, require_canonical=True)["ok"] is True

    # Opus R24 P1-3 & R25 P1-2: Adding an unpinned secondary generation MUST fail `--verify`!
    sec_tmp = tmp_path / "r24_sec_tmp"
    st_sec = tmp_path / "st_r24_sec"
    sh_sec = _clone_canonical_stage(st_sec, "R24_SEC")
    ptr_sec = cli_mod._publish_immutable_release(
        st_sec, sec_tmp, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_sec
    )
    shutil.copytree(sec_tmp / "releases" / ptr_sec["release_id"], issued_pub / "releases" / ptr_sec["release_id"])
    v_sec = cli_mod.verify_release_mirror(issued_pub, require_canonical=True)
    assert v_sec["ok"] is False and f"unpinned_secondary_generation:releases/{ptr_sec['release_id']}" in v_sec["mismatches"]

    # 3. Sol R24 P0-3 + Opus R24 P1-2 / R25 P1-5: Python-level filesystem denial hook (`Path.*` + `os.stat` + `os.scandir`
    #    raise PermissionError on real `runs/` & local caches!) AND `_require_complete_archive_or_skip` rejects excluded-only archives!
    real_runs_norm = os.path.normcase(os.path.abspath(str(REPO_ROOT / "runs")))
    real_ckpts_norm = os.path.normcase(os.path.abspath(str(CHECKPOINTS_DIR)))
    blocked_caches = {
        os.path.normcase(os.path.abspath(str(DOCS_V112_DIR / cn)))
        for cn in ("run_telemetry_cache.json", "steward_castle_cache.json", "act2_backfill_cache.json", "act2_nostop_cache.json")
    }

    def _assert_not_archive(p: Any) -> None:
        if isinstance(p, (str, os.PathLike)):
            pn = os.path.normcase(os.path.abspath(os.fspath(p)))
            if (
                pn == real_runs_norm
                or pn.startswith(real_runs_norm + os.sep)
                or pn == real_ckpts_norm
                or pn.startswith(real_ckpts_norm + os.sep)
                or pn in blocked_caches
            ):
                raise PermissionError(f"Simulated archive/cache denial for {p}")

    orig_stat, orig_exists, orig_iterdir, orig_rglob = Path.stat, Path.exists, Path.iterdir, Path.rglob
    orig_os_stat, orig_os_scandir = os.stat, os.scandir

    def _guard_stat(self, *a, **kw):
        _assert_not_archive(self)
        return orig_stat(self, *a, **kw)

    def _guard_exists(self, *a, **kw):
        _assert_not_archive(self)
        return orig_exists(self, *a, **kw)

    def _guard_iterdir(self, *a, **kw):
        _assert_not_archive(self)
        return orig_iterdir(self, *a, **kw)

    def _guard_rglob(self, *a, **kw):
        _assert_not_archive(self)
        return orig_rglob(self, *a, **kw)

    def _guard_os_stat(path, *a, **kw):
        _assert_not_archive(path)
        return orig_os_stat(path, *a, **kw)

    def _guard_os_scandir(path=".", *a, **kw):
        _assert_not_archive(path)
        return orig_os_scandir(path, *a, **kw)

    monkeypatch.setattr(Path, "stat", _guard_stat)
    monkeypatch.setattr(Path, "exists", _guard_exists)
    monkeypatch.setattr(Path, "iterdir", _guard_iterdir)
    monkeypatch.setattr(Path, "rglob", _guard_rglob)
    monkeypatch.setattr(os, "stat", _guard_os_stat)
    monkeypatch.setattr(os, "scandir", _guard_os_scandir)
    test_generated_v112_artifacts_invariants_and_report_parity()
    assert cli_mod.verify_release_mirror(DOCS_V112_DIR, require_canonical=True)["ok"] is True
    monkeypatch.undo()

    # Excluded-only archive directory MUST FAIL (not skip!)
    excl_only = tmp_path / "r24_excl_only_runs"
    first_excl = next(iter(sorted(FROZEN_EXCLUDED_RUNS.keys())))
    (excl_only / first_excl).mkdir(parents=True)
    (excl_only / first_excl / "run.sqlite").write_bytes(b"")
    with pytest.raises(pytest.fail.Exception, match="Partial archive detected"):
        _require_complete_archive_or_skip(excl_only)
    with pytest.raises(pytest.skip.Exception, match="archive not present"):
        _require_complete_archive_or_skip(tmp_path / "r24_nonexistent_runs")

    # 4. Sol R24 P0-4 & Sol R25 P0-4: Output destination overlapping `runs/` or protected paths MUST be rejected BEFORE any write, lock, or cache!
    mini_runs = tmp_path / "r24_mini_runs"
    mini_runs.mkdir()
    monkeypatch.setattr(cli_mod, "RUNS_DIR", mini_runs)
    bad_outs = [
        mini_runs / "diag_inside",
        REPO_ROOT / "runs" / "diag_inside",
        REPO_ROOT / "eridu" / "diag_inside",
        REPO_ROOT / "viewer" / "src" / "prototype" / "brand.ts",
    ]
    if os.name == "nt":
        bad_outs.append(REPO_ROOT / "RUNS" / "diag_alias")
    for bad_out in bad_outs:
        with pytest.raises(RuntimeError, match="overlapping protected input path"):
            cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=bad_out)
    with pytest.raises(RuntimeError, match="(overlapping protected input path|Refusing diagnostic)"):
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=REPO_ROOT / "docs")
    monkeypatch.undo()
    assert list(mini_runs.iterdir()) == []  # ZERO files, dirs, locks, or caches created!

    # 5. Sol R24 P1-1 & P1-3: Report §6 accurately names pinned corpus summaries & Spec §7 lists all 4 replay fixtures!
    rep_txt = REPORT_MD.read_bytes().decode("utf-8")
    assert "pillar_b.corpus_direct_delivery_state_totals" in rep_txt
    assert "pillar_c.c1_resources.pin_coverage_audit" in rep_txt
    spec_txt = (REPO_ROOT / "docs" / "proposals" / "v11.2-analysis-spec.md").read_text(encoding="utf-8")
    sec7 = spec_txt[spec_txt.index("## 7. Verification & Acceptance Invariants"):]
    for tok in ("sol-castle-01", "neon-castle-n3-01", "hydrogen-castle-n3-01", "hydrogen-castle-n3-02", "400 / 400", "597 / 597", "14 / 14"):
        assert tok in sec7, f"Missing {tok!r} in spec §7"


def test_round24_typescript_brand_rounding_ties_parity():
    """Mandatory cross-language parity check executing `viewer/src/prototype/brand.ts` directly on all 4 Act II rounding ties (Sol R24 P1-2, Opus R24 P1-1)."""
    import os
    import subprocess
    from tools.v11_2 import act2 as act2_mod

    ci_yml = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    v112_job = ci_yml[ci_yml.index("v11-2-analysis-verify:"):]
    assert "actions/setup-node@v4" in v112_job and "test_round24" in v112_job

    brand_ts = REPO_ROOT / "viewer" / "src" / "prototype" / "brand.ts"
    assert brand_ts.is_file(), f"Missing {brand_ts}"
    node_bin = shutil.which("node")
    if not node_bin:
        if os.environ.get("CI"):
            pytest.fail("Node.js not available in CI for mandatory TypeScript brand.ts parity test")
        pytest.skip("Node.js not installed locally")
    ver_proc = subprocess.run([node_bin, "--version"], capture_output=True, text=True, timeout=10)
    v_parts = ver_proc.stdout.strip().lstrip("v").split(".")
    supported = len(v_parts) >= 2 and (int(v_parts[0]) >= 23 or (int(v_parts[0]) == 22 and int(v_parts[1]) >= 6))
    if not supported:
        if os.environ.get("CI"):
            pytest.fail(f"Node.js >= 22.6 required in CI for TypeScript parity test, got {ver_proc.stdout.strip()!r}")
        pytest.skip(f"Node.js >= 22.6 required for native TypeScript import, got {ver_proc.stdout.strip()!r}")

    def _mk_tie_series(early_g: int, late_g: int) -> dict[str, int]:
        ser = {str(d): 10_000 + int(round(((d - 100) / 30.0) * early_g)) for d in range(100, 131)}
        ser["100"], ser["130"] = 10_000, 10_000 + early_g
        base_mid = ser["130"]
        amp = max(1_000, int(base_mid * 0.01))
        for d in range(131, 400):
            ser[str(d)] = (base_mid + amp + late_g) if d == 399 else (base_mid + amp if d % 2 == 1 else base_mid)
        ser["400"] = ser["399"] + amp
        return ser

    tie_cases = [(22_000, 11), (22_000, 12), (2_000, 1_801), (2_000, 1_802)]
    payloads = [{"early_g": eg, "late_g": lg, "to": 400, "series": _mk_tie_series(eg, lg)} for eg, lg in tie_cases]
    js_code = (
        f"import {{ classifyAfterlifeSeries }} from {json.dumps(brand_ts.resolve().as_uri())};"
        f"const cases = {json.dumps(payloads)};"
        "const out = cases.map(c => {"
        "  const r = classifyAfterlifeSeries('tie', {to: c.to, series: c.series}, {expectedD100Score: 10000, expectedTargetDay: 400});"
        "  return {early_g: c.early_g, late_g: c.late_g, accelRatio: r.accelRatio, regime: r.regime, valid: r.valid};"
        "});"
        "console.log(JSON.stringify(out));"
    )
    node_cmd = [node_bin]
    if (int(v_parts[0]), int(v_parts[1])) < (23, 6):
        node_cmd.append("--experimental-strip-types")
    node_cmd.extend(["--input-type=module", "-e", js_code])
    ts_proc = subprocess.run(node_cmd, capture_output=True, text=True, timeout=15)
    assert ts_proc.returncode == 0, f"Node TS tie check failed: {ts_proc.stderr}"
    ts_results = json.loads(ts_proc.stdout.strip())
    assert len(ts_results) == 4, f"Expected 4 TS rounding-tie results, got {len(ts_results)}"
    for pl, ts_r in zip(payloads, ts_results):
        py_r = act2_mod.classify_afterlife_viewer_parity(
            {"to": 400, "series": pl["series"]}, expected_d100_score=10_000, expected_target_day=400
        )
        assert ts_r["valid"] is True and py_r["valid"] is True
        assert py_r["accel_ratio"] == ts_r["accelRatio"], f"TS/Py tie mismatch on {pl['early_g']},{pl['late_g']}"
        assert py_r["regime"] == ts_r["regime"], f"TS/Py regime mismatch on {pl['early_g']},{pl['late_g']}"


def test_round25_p0_p1_numerical_provenance_issued_diag_guard_crash_safe_repair_c2_profiles_pareto_and_retained_gen(
    tmp_path: Path, monkeypatch
):
    """Verify EVERY Round 25 Sol P0-1..4, Sol P1-1..4, and Opus P1-1..7 fix end-to-end."""
    import os
    from tools.v11_2 import pillar_c as pc_mod
    from tools.v11_2 import report as report_mod
    from tools.v11_2.release_pins import TRUSTED_ISSUED_POINTER_SHA256, TRUSTED_ISSUED_RELEASE_ID

    if not RESULTS_JSON.exists():
        pytest.skip("Published v11.2 release artifacts not present")

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR / "releases", dst / "releases")
        shutil.copytree(DOCS_V112_DIR / "tables", dst / "tables")
        shutil.copytree(DOCS_V112_DIR / "figures", dst / "figures")
        for top_f in (cli_mod.RELEASE_POINTER_NAME, "eridu-v11.2-results.json", "v11.2-analysis-report.md"):
            shutil.copy2(DOCS_V112_DIR / top_f, dst / top_f)
        return dst

    def _build_diag_r25(name: str, *, mutate_fn=None) -> Path:
        dst = _copy_issued(tmp_path / f"r25_diag_{name}")
        rel_d, man_d = cli_mod.resolve_current_release(dst, verify_checksums=False)
        res_d = json.loads((rel_d / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
        res_d["publication_mode"] = "diagnostic_incomplete"
        res_d["allow_incomplete_publish"] = True
        res_d["environment"]["platform"] = "Linux-6.8-alt-r25"
        res_d["protected_manifest_before"]["runs_manifest_sha256"] = "b" * 64
        res_d["protected_manifest_after"]["runs_manifest_sha256"] = "b" * 64
        if mutate_fn is not None:
            mutate_fn(rel_d, res_d)
        for fname, raw_csv in cli_mod._render_results_derived_csvs(res_d).items():
            (rel_d / "tables" / fname).write_bytes(raw_csv)
        for fname in cli_mod.EXPECTED_CSV_FILES:
            res_d["csv_sha256"][fname] = hashlib.sha256((rel_d / "tables" / fname).read_bytes()).hexdigest()
        (rel_d / "eridu-v11.2-results.json").write_bytes((json.dumps(res_d, indent=2, allow_nan=False) + "\n").encode("utf-8"))
        (rel_d / "v11.2-analysis-report.md").write_bytes(report_mod.render_report(res_d).replace("\r\n", "\n").encode("utf-8"))
        man_d["publication_mode"] = "diagnostic_incomplete"
        for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
            raw_b = (rel_d / rel).read_bytes()
            man_d["artifacts"][rel] = {"size_bytes": len(raw_b), "sha256": hashlib.sha256(raw_b).hexdigest()}
            mp = dst / rel
            mp.parent.mkdir(parents=True, exist_ok=True)
            mp.write_bytes(raw_b)
        mraw = (json.dumps(man_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
        (rel_d / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(mraw)
        ptr_d = json.loads((dst / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
        ptr_d["publication_mode"] = "diagnostic_incomplete"
        ptr_d["manifest_sha256"] = hashlib.sha256(mraw).hexdigest()
        (dst / cli_mod.RELEASE_POINTER_NAME).write_bytes((json.dumps(ptr_d, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8"))
        return dst

    # 1. Sol R25 P0-1: Reject invalid archive provenance in `--verify-numerical` & label diagnostic reports honestly!
    for label, patch in (
        ("bad_digest", {"runs_manifest_sha256": "not-a-digest"}),
        ("bad_scope", {"manifest_scope": "arbitrary_scope"}),
        ("bad_runs_scope", {"runs_manifest_scope": "arbitrary_runs_scope"}),
        ("low_file_count", {"runs_file_count": 156}),
    ):
        def _mut_pm(_rel_d: Path, res_d: dict, _p=patch) -> None:
            for k, v in _p.items():
                res_d["protected_manifest_before"][k] = v
                res_d["protected_manifest_after"][k] = v

        with pytest.raises(RuntimeError, match="protected-manifest digest pin mismatch"):
            cli_mod.verify_release_numerical(_build_diag_r25(label, mutate_fn=_mut_pm))

    diag_clean = _build_diag_r25("clean_attest")
    diag_rep_txt = (diag_clean / "v11.2-analysis-report.md").read_bytes().decode("utf-8")
    assert "Candidate Self-Attested Immutability (Unverified Outside Reference Host; Diagnostic Build)" in diag_rep_txt
    v_clean = cli_mod.verify_release_numerical(diag_clean)
    assert v_clean["ok"] is True
    assert v_clean["candidate_attestation_status"] == "unverified_from_published_evidence_only"
    assert set(v_clean["figure_match_modes"].keys()) == set(cli_mod.EXPECTED_PNG_FILES)

    # 2. Sol R25 P0-2 + Opus R25 P1-1..3: Refuse diagnostic publish into issued-anchored directory, require issued identity at EVERY `--verify --output-dir`,
    #    reject tampered secondary diagnostic generations, and never report `numerical_status="verified"` when `ok=False`!
    issued_guard = _copy_issued(tmp_path / "r25_issued_guard")
    st_dg = tmp_path / "st_r25_dg"
    sh_dg = _clone_canonical_stage(st_dg, "R25_DG", publication_mode="diagnostic_incomplete")
    with pytest.raises(RuntimeError, match="Refusing non-canonical"):
        cli_mod._publish_immutable_release(
            st_dg, issued_guard, version="11.2.0", publication_mode="diagnostic_incomplete", expected_csv_shas=sh_dg
        )
    assert hashlib.sha256((issued_guard / cli_mod.RELEASE_POINTER_NAME).read_bytes()).hexdigest() == TRUSTED_ISSUED_POINTER_SHA256

    # `--verify --output-dir <diagnostic_dir>` MUST fail (exit code 1)!
    assert cli_mod.main(["--verify", "--output-dir", str(diag_clean)]) == 1

    # Stale top-level mirror file -> `ok=False` AND `numerical_status="failed"` (Opus R25 P1-3)!
    diag_stale = _build_diag_r25("stale_mirror")
    (diag_stale / "tables" / "stale_extra.csv").write_bytes(b"a,b\n1,2\n")
    v_stale = cli_mod.verify_release_numerical(diag_stale)
    assert v_stale["ok"] is False and v_stale["numerical_status"] == "failed"

    # Tampered secondary diagnostic generation (`C2=999`) under `releases/` MUST fail `--verify-numerical` (Opus R25 P1-2)!
    diag_bad_sec = _build_diag_r25(
        "bad_sec_src",
        mutate_fn=lambda _r, d: d["pillar_c"]["c2_channels"]["fe_world_primary"]["run_weighted_ols"].__setitem__("max_cooks_distance", 999.0),
    )
    bad_sec_rel, _ = cli_mod.resolve_current_release(diag_bad_sec, verify_checksums=False)
    diag_with_sec = _build_diag_r25("with_bad_sec")
    sec_dst = diag_with_sec / "releases" / "rel_20261206T000001Z_badsec01"
    shutil.copytree(bad_sec_rel, sec_dst)
    # Align secondary manifest release_id with directory name so it reaches deep numerical validation!
    sec_m = json.loads((sec_dst / cli_mod.RELEASE_MANIFEST_NAME).read_bytes().decode("utf-8"))
    sec_m["release_id"] = sec_dst.name
    (sec_dst / cli_mod.RELEASE_MANIFEST_NAME).write_bytes((json.dumps(sec_m, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8"))
    v_bsec = cli_mod.verify_release_numerical(diag_with_sec)
    assert v_bsec["ok"] is False and any("invalid_or_orphan_release" in m for m in v_bsec["mismatches"])

    # 3. Sol R25 P0-3 + Opus R25 P1-7: Block destination inside `releases/<id>/`, block `stage_dir` inside `RUNS_DIR`,
    #    and preserve existing issued generation on injected rename failure during repair!
    nested_inside_gen = issued_guard / "releases" / TRUSTED_ISSUED_RELEASE_ID / "nested_diag"
    with pytest.raises(RuntimeError, match="immutable release"):
        cli_mod.run_pipeline(skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=nested_inside_gen)
    assert not nested_inside_gen.exists()

    mini_runs = tmp_path / "r25_mini_runs"
    stage_in_runs = mini_runs / "stage_inside_runs"
    sh_sr = _clone_canonical_stage(stage_in_runs, "R25_IN_RUNS")
    monkeypatch.setattr(cli_mod, "RUNS_DIR", mini_runs)
    with pytest.raises(RuntimeError, match="overlapping protected input path"):
        cli_mod._publish_immutable_release(
            stage_in_runs, tmp_path / "out_from_runs_stage", version="11.2.0",
            publication_mode="canonical_complete", expected_csv_shas=sh_sr,
        )
    monkeypatch.undo()
    assert stage_in_runs.exists()  # Untouched — NOT moved out of `mini_runs`!

    # Crash-safe rename-aside repair test: corrupt manifest inside existing issued generation, inject `OSError` on promotion `os.replace`,
    # and assert original directory is restored intact (pointer NEVER left dangling)!
    rep_dir = _copy_issued(tmp_path / "r25_crash_repair")
    gen_dir = rep_dir / "releases" / TRUSTED_ISSUED_RELEASE_ID
    (gen_dir / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(b"{}\n")
    st_rep = tmp_path / "st_r25_rep"
    sh_rep = _clone_canonical_stage(st_rep, "R25_REP")
    orig_replace = cli_mod.os.replace

    def _fail_promote_replace(src, dst):
        if Path(src).resolve() == st_rep.resolve() and Path(dst).resolve() == gen_dir.resolve():
            raise OSError("injected repair promotion failure")
        return orig_replace(src, dst)

    monkeypatch.setattr(cli_mod.os, "replace", _fail_promote_replace)
    with pytest.raises(OSError, match="injected repair promotion failure"):
        cli_mod._publish_immutable_release(
            st_rep, rep_dir, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_rep
        )
    monkeypatch.undo()
    assert gen_dir.exists() and (gen_dir / cli_mod.RELEASE_MANIFEST_NAME).exists()  # Existing dir preserved on failed repair!
    # Now unmocked repair from a fresh stage succeeds cleanly and restores `--verify` green!
    st_rep2 = tmp_path / "st_r25_rep2"
    sh_rep2 = _clone_canonical_stage(st_rep2, "R25_REP2")
    cli_mod._publish_immutable_release(
        st_rep2, rep_dir, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_rep2
    )
    assert cli_mod.verify_release_mirror(rep_dir, require_canonical=True)["ok"] is True

    # 4. Sol R25 P1-1, P1-3, P1-4: 1-ULP shift in Astra `gross_take_volume_per_seat_mean`, exact `2**53` vs `2**53+1` Pareto frontier,
    #    and authenticated predecessor retention through `--issue-new-release` -> post-repin verification!
    def _mut_astra_1ulp(_rel_d: Path, res_d: dict) -> None:
        prof = res_d["pillar_c"]["c2_channels"]["channel_profiles_by_model"]["gpt-6.2-astra@medium"]
        prof["gross_take_volume_per_seat_mean"] = math.nextafter(float(prof["gross_take_volume_per_seat_mean"]), float("inf"))

    assert cli_mod.verify_release_numerical(_build_diag_r25("astra_1ulp", mutate_fn=_mut_astra_1ulp))["ok"] is True

    pf = pc_mod._pareto_frontier_2d(
        [{"x": 100, "y": 1 << 53}, {"x": 200, "y": (1 << 53) + 1}],
        "x",
        "y",
    )
    assert len(pf) == 2 and pf[0]["y"] == (1 << 53) and pf[1]["y"] == (1 << 53) + 1

    # End-to-end reissue + predecessor retention + post-repin verification!
    reissue_dir = _copy_issued(tmp_path / "r25_reissue_retain")
    old_id = TRUSTED_ISSUED_RELEASE_ID
    old_man_sha = hashlib.sha256((reissue_dir / "releases" / old_id / cli_mod.RELEASE_MANIFEST_NAME).read_bytes()).hexdigest()
    st_new = tmp_path / "st_r25_new_issue"
    sh_new = _clone_canonical_stage(st_new, "R25_NEW_ISSUE")
    new_ptr = cli_mod._publish_immutable_release(
        st_new, reissue_dir, version="11.2.0", publication_mode="canonical_complete",
        expected_csv_shas=sh_new, issue_new_release=True,
    )
    new_id = new_ptr["release_id"]
    assert new_id != old_id
    new_ptr_sha = hashlib.sha256((reissue_dir / cli_mod.RELEASE_POINTER_NAME).read_bytes()).hexdigest()
    new_man_sha = new_ptr["manifest_sha256"]
    monkeypatch.setattr(cli_mod, "TRUSTED_ISSUED_RELEASE_ID", new_id)
    monkeypatch.setattr(cli_mod, "TRUSTED_ISSUED_PUBLISHED_AT_UTC", new_ptr["published_at_utc"])
    monkeypatch.setattr(cli_mod, "TRUSTED_ISSUED_POINTER_SHA256", new_ptr_sha)
    monkeypatch.setattr(cli_mod, "TRUSTED_ISSUED_MANIFEST_SHA256", new_man_sha)
    # Without predecessor pinned -> rejected as unpinned_secondary_generation; WITH predecessor pinned -> passes with 2 generations!
    v_unpinned_pred = cli_mod.verify_release_mirror(reissue_dir, require_canonical=True)
    assert v_unpinned_pred["ok"] is False and f"unpinned_secondary_generation:releases/{old_id}" in v_unpinned_pred["mismatches"]
    monkeypatch.setattr(cli_mod, "TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256", {old_id: old_man_sha})
    v_pinned_pred = cli_mod.verify_release_mirror(reissue_dir, require_canonical=True)
    assert v_pinned_pred["ok"] is True and set(v_pinned_pred["generations_verified"]) == {old_id, new_id}
    monkeypatch.undo()


def test_round26_p0_p1_win_extended_paths_interrupt_repair_attestation_c1_exact_fe_zero_var_and_material_predecessor(
    tmp_path: Path, monkeypatch
):
    """Verify Round 26 P0/P1 remediations (Sol R26 P0-1..3, P1-1..4; Opus R26 P1-1..6):
    1. Windows `\\\\?\\`, `\\\\.\\`, `\\\\?\\UNC\\` & nonexistent-ancestor normalization blocks extended output & stage paths.
    2. Damaged artifact under intact manifest triggers repair; real process interruption (`os._exit`) between renames
       reconciles via `.repair_intent.json` & `.repair_old_*` fallback; `issue_new_release=True` refused on diagnostic;
       retained pointers recognized by `_has_issued_pointer`.
    3. Numerical attestation requires full protected-manifest projection (catching mutated `runs_file_count=284`),
       uses honest `self_declared_matches_issued_pins` label, and surfaces `candidate_runs_file_count`.
    4. Exact rational C1 Pareto aggregation (`2**53` vs `2**53+1`), scale-aware zero within-FE response variance guard,
       materially different retained predecessor verified against its own pinned manifest, and spec §3.2 Sol N=5 sample note.
    """
    import hashlib
    import os
    import subprocess
    import sys
    import numpy as np
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2 import pillar_c as pc_mod
    from tools.v11_2 import report as rep_mod
    from tools.v11_2.stats_util import weighted_fe_ols
    from tools.v11_2.release_pins import (
        TRUSTED_ISSUED_MANIFEST_SHA256,
        TRUSTED_ISSUED_POINTER_SHA256,
        TRUSTED_ISSUED_RELEASE_ID,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR, dst)
        return dst

    # 1. Sol R26 P0-1: Windows extended path prefixes (`\\?\`, `\\.\`, `\\?\UNC\`, `//?/`) & nearest-existing-ancestor resolution.
    assert cli_mod._strip_win_extended_prefix(r"\\?\C:\foo\bar") == r"C:\foo\bar"
    assert cli_mod._strip_win_extended_prefix(r"\\.\C:\foo\bar") == r"C:\foo\bar"
    assert cli_mod._strip_win_extended_prefix(r"\\?\UNC\server\share\dir\sub") == r"\\server\share\dir\sub"
    assert cli_mod._strip_win_extended_prefix(r"//?/C:/foo/bar") == r"C:\foo\bar"
    assert cli_mod._paths_overlap_normcase(RUNS_DIR / "nonexistent_a" / "nonexistent_b", RUNS_DIR) is True
    assert cli_mod._paths_overlap_normcase(DOCS_V112_DIR / "nonexistent_a" / "nonexistent_b", DOCS_V112_DIR) is True

    if os.name == "nt":
        ext_runs_out = Path(f"\\\\?\\{RUNS_DIR}") / "diag_ext_r26"
        ext_docs_out = Path(f"\\\\?\\{DOCS_V112_DIR}") / "diag_ext_r26"
        ext_rel_out = Path(f"\\\\?\\{DOCS_V112_DIR}") / "releases" / "nested_ext_r26"
        assert cli_mod._paths_overlap_normcase(ext_runs_out, RUNS_DIR) is True
        assert cli_mod._paths_overlap_normcase(ext_docs_out, DOCS_V112_DIR) is True
        assert cli_mod._same_resolved_path_normcase(Path(f"\\\\?\\{DOCS_V112_DIR}"), DOCS_V112_DIR) is True
        assert cli_mod._is_same_or_descendant_normcase(ext_rel_out, DOCS_V112_DIR / "releases") is True
        for bad_out in (ext_runs_out, ext_docs_out, ext_rel_out):
            with pytest.raises(RuntimeError, match="(overlapping protected input path|Refusing diagnostic|immutable release)"):
                cli_mod.run_pipeline(
                    skip_replay=True, skip_backfill=True, allow_incomplete_publish=True, output_dir=bad_out
                )
            assert not bad_out.exists()

        mini_runs = tmp_path / "r26_mini_runs"
        stage_in_runs = mini_runs / "stage_ext_r26"
        sh_sr = _clone_canonical_stage(stage_in_runs, "R26_EXT_STAGE")
        ext_stage = Path(f"\\\\?\\{stage_in_runs}")
        monkeypatch.setattr(cli_mod, "RUNS_DIR", mini_runs)
        with pytest.raises(RuntimeError, match="overlapping protected input path"):
            cli_mod._publish_immutable_release(
                ext_stage,
                tmp_path / "out_from_ext_stage",
                version="11.2.0",
                publication_mode="canonical_complete",
                expected_csv_shas=sh_sr,
            )
        monkeypatch.undo()
        assert stage_in_runs.exists()

        issued_ext_chk = _copy_issued(tmp_path / "r26_issued_ext_chk")
        ext_inside_gen = Path(f"\\\\?\\{issued_ext_chk}") / "releases" / TRUSTED_ISSUED_RELEASE_ID / "nested_ext"
        with pytest.raises(RuntimeError, match="immutable release"):
            cli_mod._assert_not_inside_immutable_release_tree(ext_inside_gen)

    # 2. Sol R26 P0-2 + Opus R26 P1-1, P1-4, P1-5:
    # 2a. Damaged `runs_master.csv` under an INTACT pinned `release_manifest.json` MUST be repaired cleanly!
    rep_dmg = _copy_issued(tmp_path / "r26_repair_damaged_csv")
    dmg_gen = rep_dmg / "releases" / TRUSTED_ISSUED_RELEASE_ID
    (dmg_gen / "tables" / "runs_master.csv").write_bytes(b"corrupted,csv\n1,2\n")
    assert hashlib.sha256((dmg_gen / cli_mod.RELEASE_MANIFEST_NAME).read_bytes()).hexdigest() == TRUSTED_ISSUED_MANIFEST_SHA256
    st_fix = tmp_path / "st_r26_fix_csv"
    sh_fix = _clone_canonical_stage(st_fix, "R26_FIX_CSV")
    cli_mod._publish_immutable_release(
        st_fix, rep_dmg, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_fix
    )
    assert cli_mod.verify_release_mirror(rep_dmg, require_canonical=True)["ok"] is True

    # 2b. Real process interruption (`os._exit(99)`) right after rename 1 (`release_dir -> quarantine_dir`)
    #     BEFORE rename 2 (`stage_dir -> release_dir`): `recover_release_mirror()` MUST roll forward cleanly!
    rep_kill = _copy_issued(tmp_path / "r26_interrupt_repair")
    kill_gen = rep_kill / "releases" / TRUSTED_ISSUED_RELEASE_ID
    (kill_gen / "tables" / "runs_master.csv").write_bytes(b"damaged_before_kill\n")
    st_kill = tmp_path / "st_r26_kill"
    sh_kill = _clone_canonical_stage(st_kill, "R26_KILL")
    child_code = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    res = orig(src, dst)",
        "    if Path(dst).name.startswith('.repair_old_'):",
        "        os._exit(99)",
        "    return res",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0',",
        "    publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j),",
        ")",
    ])
    child_env = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (
            f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}"
            if os.environ.get("PYTHONPATH")
            else str(REPO_ROOT)
        ),
    }
    proc = subprocess.run(
        [sys.executable, "-c", child_code, str(st_kill), str(rep_kill), json.dumps(sh_kill)],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 99, f"Expected os._exit(99), got {proc.returncode}: {proc.stderr}"
    assert (rep_kill / cli_mod.RELEASE_POINTER_NAME).exists()
    assert not kill_gen.exists()
    assert (rep_kill / cli_mod.REPAIR_INTENT_NAME).exists()
    assert list((rep_kill / "releases").glob(".repair_old_*"))
    # Recovery reconciles the interrupted promotion cleanly and leaves `--verify` green!
    recovered_rel = cli_mod.recover_release_mirror(rep_kill)
    assert cli_mod._same_resolved_path_normcase(recovered_rel, kill_gen)
    assert not (rep_kill / cli_mod.REPAIR_INTENT_NAME).exists()
    assert not list((rep_kill / "releases").glob(".repair_old_*"))
    v_rec = cli_mod.verify_release_mirror(rep_kill, require_canonical=True)
    assert v_rec["ok"] is True and v_rec["issued_identity_verified"] is True

    # 2c. Fallback recovery when `.repair_intent.json` is absent and only `releases/.repair_old_*` exists (Opus R26 P1-1)!
    rep_fb = _copy_issued(tmp_path / "r26_fallback_quarantine")
    fb_gen = rep_fb / "releases" / TRUSTED_ISSUED_RELEASE_ID
    fb_quar = rep_fb / "releases" / ".repair_old_99999_deadbeef"
    os.replace(fb_gen, fb_quar)
    assert not fb_gen.exists() and not (rep_fb / cli_mod.REPAIR_INTENT_NAME).exists()
    cli_mod.recover_release_mirror(rep_fb)
    assert fb_gen.exists() and not fb_quar.exists()
    assert cli_mod.verify_release_mirror(rep_fb, require_canonical=True)["ok"] is True

    # 2d. Refuse `issue_new_release=True` on non-canonical publication mode (Opus R26 P1-4)!
    st_nr = tmp_path / "st_r26_diag_reissue"
    sh_nr = _clone_canonical_stage(st_nr, "R26_DIAG_REISSUE", publication_mode="diagnostic_incomplete")
    with pytest.raises(RuntimeError, match="issue_new_release=True is only permitted for canonical_complete"):
        cli_mod._publish_immutable_release(
            st_nr,
            tmp_path / "out_r26_diag_reissue",
            version="11.2.0",
            publication_mode="diagnostic_incomplete",
            expected_csv_shas=sh_nr,
            issue_new_release=True,
        )

    # 2e. `_has_issued_pointer` recognizes pointers naming pinned retained predecessors (Opus R26 P1-5)!
    ret_ptr_dir = tmp_path / "r26_retained_ptr"
    ret_ptr_dir.mkdir(parents=True)
    hist_id = "rel_20261205T000000Z_a1b2c3d4"
    hist_msha = "a" * 64
    (ret_ptr_dir / cli_mod.RELEASE_POINTER_NAME).write_bytes(
        (json.dumps({"release_id": hist_id, "manifest_sha256": hist_msha}) + "\n").encode("utf-8")
    )
    assert cli_mod._has_issued_pointer(ret_ptr_dir) is False
    monkeypatch.setattr(cli_mod, "TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256", {hist_id: hist_msha})
    assert cli_mod._has_issued_pointer(ret_ptr_dir) is True
    monkeypatch.undo()

    # 3. Sol R26 P0-3 + Opus R26 P1-2, P1-6: Contradictory `runs_file_count=284` MUST NOT receive the issued-pins badge!
    v_issued_num = cli_mod.verify_release_numerical(DOCS_V112_DIR)
    assert v_issued_num["ok"] is True
    assert v_issued_num["candidate_attestation_status"] == "self_declared_matches_issued_pins"
    assert v_issued_num["candidate_runs_file_count"] == 89_874

    cand_bad_cnt = _copy_issued(tmp_path / "r26_bad_file_count_cand")
    cand_rel = cand_bad_cnt / "releases" / TRUSTED_ISSUED_RELEASE_ID
    res_obj = json.loads((cand_rel / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    res_obj["protected_manifest_before"]["runs_file_count"] = 284
    res_obj["protected_manifest_after"]["runs_file_count"] = 284
    new_res_b = (json.dumps(res_obj, indent=2, allow_nan=False) + "\n").encode("utf-8")
    new_rep_b = rep_mod.render_report(res_obj).replace("\r\n", "\n").encode("utf-8")
    (cand_rel / "eridu-v11.2-results.json").write_bytes(new_res_b)
    (cand_rel / "v11.2-analysis-report.md").write_bytes(new_rep_b)
    (cand_bad_cnt / "eridu-v11.2-results.json").write_bytes(new_res_b)
    (cand_bad_cnt / "v11.2-analysis-report.md").write_bytes(new_rep_b)
    cand_m = json.loads((cand_rel / cli_mod.RELEASE_MANIFEST_NAME).read_bytes().decode("utf-8"))
    cand_m["artifacts"]["eridu-v11.2-results.json"] = {
        "size_bytes": len(new_res_b), "sha256": hashlib.sha256(new_res_b).hexdigest(),
    }
    cand_m["artifacts"]["v11.2-analysis-report.md"] = {
        "size_bytes": len(new_rep_b), "sha256": hashlib.sha256(new_rep_b).hexdigest(),
    }
    cand_m_b = (json.dumps(cand_m, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (cand_rel / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(cand_m_b)
    cand_p = json.loads((cand_bad_cnt / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
    cand_p["manifest_sha256"] = hashlib.sha256(cand_m_b).hexdigest()
    (cand_bad_cnt / cli_mod.RELEASE_POINTER_NAME).write_bytes(
        (json.dumps(cand_p, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    )
    v_bad_cnt = cli_mod.verify_release_numerical(cand_bad_cnt)
    assert v_bad_cnt["ok"] is True
    assert v_bad_cnt["numerical_status"] == "verified"
    assert v_bad_cnt["candidate_attestation_status"] == "unverified_from_published_evidence_only"
    assert v_bad_cnt["candidate_runs_file_count"] == 284

    # 4. Sol R26 P1-1: Exact rational C1 means preserved through `aggregate_c1_summaries` Pareto dominance!
    synth_c1 = [
        {
            "run_name": "synth-a-1", "model": "gpt-6.2-sol@medium", "backend": "codex", "n": 1, "seed": "1",
            "score": (1 << 53), "recorded_total_tokens_all": 2000, "recorded_output_tokens_all": 1000,
            "terminal_wake_attempts": 100, "summed_receipt_seconds_all": 50.0,
            "usage_coverage_rate": 1.0, "cost_coverage_rate": 1.0,
            "cli_list_price_estimate_usd_all": 1.0, "billed_api_cost_usd_all": None,
            "agy_total_tokens_inclusive_all": None, "agy_total_tokens_additive_all": None,
        },
        {
            "run_name": "synth-b-1", "model": "gpt-6.2-sol@medium", "backend": "codex", "n": 3, "seed": "1",
            "score": (1 << 53) + 1, "recorded_total_tokens_all": 4000, "recorded_output_tokens_all": 2000,
            "terminal_wake_attempts": 200, "summed_receipt_seconds_all": 100.0,
            "usage_coverage_rate": 1.0, "cost_coverage_rate": 1.0,
            "cli_list_price_estimate_usd_all": 2.0, "billed_api_cost_usd_all": None,
            "agy_total_tokens_inclusive_all": None, "agy_total_tokens_additive_all": None,
        },
    ]
    c1_agg = pc_mod.aggregate_c1_summaries(synth_c1, strict_prespecified_ids=False)
    ft_tot = c1_agg["observed_pareto_frontier_total_tokens_non_agy"]
    ft_out = c1_agg["observed_pareto_frontier_output_tokens_all_models"]
    assert len(ft_tot) == 2 and len(ft_out) == 2
    assert all(not any(k.startswith("_exact_") for k in item) for item in (ft_tot + ft_out))

    # 5. Sol R26 P1-2: Scale-aware zero within-FE response variance guard in `weighted_fe_ols`!
    fe_const_y = weighted_fe_ols(
        y=[100.0] * 7,
        X_cols={"x": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]},
        fe_design=np.ones((7, 1), dtype=np.float64),
    )
    assert fe_const_y["status"] == "zero_within_fe_response_variance"
    assert fe_const_y["r2_within"] is None
    assert fe_const_y["max_cooks_distance"] is None
    assert fe_const_y["univariate_fe_r"]["x"] is None

    # 6. Sol R26 P1-3: Materially different historical predecessor verified against its OWN pinned manifest!
    pred_host = _copy_issued(tmp_path / "r26_material_predecessor")
    pred_id = "rel_20261205T000000Z_a1b2c3d4"
    pred_dir = pred_host / "releases" / pred_id
    shutil.copytree(pred_host / "releases" / TRUSTED_ISSUED_RELEASE_ID, pred_dir)
    # Materially alter historical predecessor's results JSON, report text, and one valid PNG!
    hist_res = json.loads((pred_dir / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    hist_res["pillar_a"]["historical_predecessor_marker"] = "predecessor_v11_2_snapshot"
    hist_res_b = (json.dumps(hist_res, indent=2, allow_nan=False) + "\n").encode("utf-8")
    hist_rep_b = b"# Historical Predecessor Report Snapshot\n\nMaterially distinct archived text.\n"
    (pred_dir / "eridu-v11.2-results.json").write_bytes(hist_res_b)
    (pred_dir / "v11.2-analysis-report.md").write_bytes(hist_rep_b)
    # Swap fig1 with fig2 bytes (still a valid PNG, materially different digest from current fig1 pin!)
    fig2_b = (pred_dir / "figures" / cli_mod.EXPECTED_PNG_FILES[1]).read_bytes()
    (pred_dir / "figures" / cli_mod.EXPECTED_PNG_FILES[0]).write_bytes(fig2_b)
    hist_artifacts = {}
    for rel in cli_mod.EXPECTED_RELEASE_RELPATHS:
        rb = (pred_dir / rel).read_bytes()
        hist_artifacts[rel] = {"size_bytes": len(rb), "sha256": hashlib.sha256(rb).hexdigest()}
    hist_manifest = {
        "manifest_version": "v11.2-release-1",
        "release_id": pred_id,
        "version": "11.2.0",
        "publication_mode": "canonical_complete",
        "published_at_utc": "2026-12-05T00:00:00Z",
        "artifact_count": len(cli_mod.EXPECTED_RELEASE_RELPATHS),
        "artifacts": hist_artifacts,
    }
    hist_m_b = (json.dumps(hist_manifest, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (pred_dir / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(hist_m_b)
    hist_m_sha = hashlib.sha256(hist_m_b).hexdigest()

    # Unpinned -> rejected; pinned -> passes BOTH canonical exact AND numerical verification!
    v_unp = cli_mod.verify_release_mirror(pred_host, require_canonical=True)
    assert v_unp["ok"] is False and f"unpinned_secondary_generation:releases/{pred_id}" in v_unp["mismatches"]
    monkeypatch.setattr(cli_mod, "TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256", {pred_id: hist_m_sha})
    v_pin_exact = cli_mod.verify_release_mirror(pred_host, require_canonical=True)
    assert v_pin_exact["ok"] is True and set(v_pin_exact["generations_verified"]) == {TRUSTED_ISSUED_RELEASE_ID, pred_id}, v_pin_exact
    v_pin_num = cli_mod.verify_release_numerical(pred_host)
    assert v_pin_num["ok"] is True and set(v_pin_num["generations_verified"]) == {TRUSTED_ISSUED_RELEASE_ID, pred_id}, v_pin_num
    # Altering 1 byte inside the pinned predecessor's `runs_master.csv` MUST fail immediately!
    rm_p = pred_dir / "tables" / "runs_master.csv"
    rm_orig = rm_p.read_bytes()
    rm_p.write_bytes(rm_orig[:-1] + b" ")
    v_tamp_pred = cli_mod.verify_release_mirror(pred_host, require_canonical=True)
    assert v_tamp_pred["ok"] is False and any(f"invalid_or_orphan_release:{pred_id}" in m for m in v_tamp_pred["mismatches"])
    monkeypatch.undo()

    # 7. Sol R26 P1-4: Frozen specification §3.2 distinguishes pooled Sol N=5 (1.0111×) vs matched {1, 2} (0.9091×)!
    spec_txt = (REPO_ROOT / "docs" / "proposals" / "v11.2-analysis-spec.md").read_text(encoding="utf-8")
    assert "1.0111×" in spec_txt and "0.9091×" in spec_txt


def test_round27_p0_p1_interrupted_publish_journal_strict_manifest_types_fe_weight_invariance_and_auth_quarantine(
    tmp_path: Path,
):
    """Verify Round 27 P0/P1 remediations (Sol R27 P0-1, P1-1..4; Opus R27 P1-1..5):
    1. Interrupted reissue (`issue_new_release=True`) AND interrupted first publication killed via `os._exit(99)`
       at the move-to-pointer boundary are cleanly reconciled via `releases/.publish_intent.json` with zero orphans,
       and `recover_release_mirror()` verifies the FULL generation inventory before reporting success.
    2. Additional repair interruption points (before rename 1 and after rename 2) recover cleanly; unauthenticated
       `.repair_intent.json` is refused without deleting data; mismatched legacy `.repair_old_*` is preserved untouched.
    3. Strict type-identical `protected_manifest_before` / `protected_manifest_after` rejects `89874` vs `89874.0`.
    4. Weight-unit-invariant `weighted_fe_ols` (`weights * 1e-28`), scale-aware constant `1e9` predictor rejection,
       exact affine fit Cook's distance suppression (`None`), and Report §6 combined tolerance documentation.
    """
    import hashlib
    import os
    import subprocess
    import sys
    import numpy as np
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2 import report as rep_mod
    from tools.v11_2.stats_util import weighted_fe_ols
    from tools.v11_2.release_pins import TRUSTED_ISSUED_RELEASE_ID

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    child_env = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (
            f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}"
            if os.environ.get("PYTHONPATH")
            else str(REPO_ROOT)
        ),
    }

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR, dst)
        return dst

    # 1a. Sol R27 P0-1: Reissue (`issue_new_release=True`) killed right after `os.replace(stage, releases/<new>)`
    #     and BEFORE `CURRENT_RELEASE.json` commit!
    reissue_kill = _copy_issued(tmp_path / "r27_reissue_kill")
    st_rk = tmp_path / "st_r27_rk"
    sh_rk = _clone_canonical_stage(st_rk, "R27_RK")
    kill_after_promote_code = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j, issue_new = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4] == '1'",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    res = orig(src, dst)",
        "    if Path(dst).parent.name == 'releases' and Path(dst).name.startswith('rel_'):",
        "        os._exit(99)",
        "    return res",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0',",
        "    publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j),",
        "    issue_new_release=issue_new,",
        ")",
    ])
    p_rk = subprocess.run(
        [sys.executable, "-c", kill_after_promote_code, str(st_rk), str(reissue_kill), json.dumps(sh_rk), "1"],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_rk.returncode == 99, f"Expected 99, got {p_rk.returncode}: {p_rk.stderr}"
    assert (reissue_kill / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    assert len([d for d in (reissue_kill / "releases").iterdir() if d.is_dir()]) == 2
    assert cli_mod.verify_release_mirror(reissue_kill, require_canonical=True)["ok"] is False
    # Recovery reconciles the publish journal, deletes the exact uncommitted candidate, preserves original issued release,
    # verifies the full generation inventory, and leaves `--verify` green!
    rec_rk = cli_mod.recover_release_mirror(reissue_kill)
    assert rec_rk.name == TRUSTED_ISSUED_RELEASE_ID
    assert not (reissue_kill / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    assert [d.name for d in (reissue_kill / "releases").iterdir() if d.is_dir()] == [TRUSTED_ISSUED_RELEASE_ID]
    v_rk = cli_mod.verify_release_mirror(reissue_kill, require_canonical=True)
    assert v_rk["ok"] is True and v_rk["issued_identity_verified"] is True

    # 1b. Sol R27 P0-1: First publication (no prior pointer) killed right after `os.replace(stage, releases/<new>)`
    #     and BEFORE `CURRENT_RELEASE.json` commit!
    first_kill = tmp_path / "r27_first_pub_kill"
    st_fk1 = tmp_path / "st_r27_fk1"
    sh_fk1 = _clone_canonical_stage(st_fk1, "R27_FK1")
    p_fk = subprocess.run(
        [sys.executable, "-c", kill_after_promote_code, str(st_fk1), str(first_kill), json.dumps(sh_fk1), "0"],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_fk.returncode == 99, f"Expected 99, got {p_fk.returncode}: {p_fk.stderr}"
    assert not (first_kill / cli_mod.RELEASE_POINTER_NAME).exists()
    assert (first_kill / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    assert len([d for d in (first_kill / "releases").iterdir() if d.is_dir()]) == 1
    # Recovery removes the uncommitted candidate & intent cleanly, then honestly reports missing pointer (no committed release)!
    with pytest.raises(RuntimeError, match="Release pointer missing"):
        cli_mod.recover_release_mirror(first_kill)
    assert list((first_kill / "releases").iterdir()) == []

    # Direct republish after a crashed first publication ALSO cleans the uncommitted orphan under `_publish_lock`!
    first_kill2 = tmp_path / "r27_first_pub_kill2"
    st_fk2a = tmp_path / "st_r27_fk2a"
    sh_fk2a = _clone_canonical_stage(st_fk2a, "R27_FK2A")
    p_fk2 = subprocess.run(
        [sys.executable, "-c", kill_after_promote_code, str(st_fk2a), str(first_kill2), json.dumps(sh_fk2a), "0"],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_fk2.returncode == 99
    st_fk2b = tmp_path / "st_r27_fk2b"
    sh_fk2b = _clone_canonical_stage(st_fk2b, "R27_FK2B")
    ptr_fk2 = cli_mod._publish_immutable_release(
        st_fk2b, first_kill2, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_fk2b
    )
    assert [d.name for d in (first_kill2 / "releases").iterdir() if d.is_dir()] == [ptr_fk2["release_id"]]
    assert cli_mod.verify_release_mirror(first_kill2, require_canonical=True, require_issued_identity=False)["ok"] is True

    # 1c. Sol R27 P0-1: `recover_release_mirror()` postcondition MUST reject unjournaled unpinned secondary orphan!
    orphan_host = _copy_issued(tmp_path / "r27_unjournaled_orphan")
    shutil.copytree(
        orphan_host / "releases" / TRUSTED_ISSUED_RELEASE_ID,
        orphan_host / "releases" / "rel_20261205T010203Z_deadbeef",
    )
    with pytest.raises(RuntimeError, match="unpinned_secondary_generation"):
        cli_mod.recover_release_mirror(orphan_host)

    # 2a. Opus R27 P1-4: Real subprocess kills BEFORE rename 1 (intent written) and AFTER rename 2 (before cleanup)!
    for label, kill_mode in (("before_r1", "before_r1"), ("after_r2", "after_r2")):
        rep_k = _copy_issued(tmp_path / f"r27_repair_{label}")
        (rep_k / "releases" / TRUSTED_ISSUED_RELEASE_ID / "tables" / "runs_master.csv").write_bytes(b"damaged\n")
        st_k = tmp_path / f"st_r27_{label}"
        sh_k = _clone_canonical_stage(st_k, f"R27_{label}")
        repair_kill_code = "\n".join([
            "import json, os, sys",
            "from pathlib import Path",
            "from tools.v11_2 import cli as cli_mod",
            "st, out, shas_j, mode = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4]",
            "orig = cli_mod.os.replace",
            "def _hook(src, dst):",
            "    if mode == 'before_r1' and Path(dst).name.startswith('.repair_old_'):",
            "        os._exit(99)",
            "    res = orig(src, dst)",
            "    if mode == 'after_r2' and Path(dst).parent.name == 'releases' and Path(dst).name.startswith('rel_'):",
            "        os._exit(99)",
            "    return res",
            "cli_mod.os.replace = _hook",
            "cli_mod._publish_immutable_release(",
            "    st, out, version='11.2.0',",
            "    publication_mode='canonical_complete',",
            "    expected_csv_shas=json.loads(shas_j),",
            ")",
        ])
        pr = subprocess.run(
            [sys.executable, "-c", repair_kill_code, str(st_k), str(rep_k), json.dumps(sh_k), kill_mode],
            env=child_env, capture_output=True, text=True, timeout=60,
        )
        assert pr.returncode == 99, f"{label}: expected 99, got {pr.returncode}: {pr.stderr}"
        assert (rep_k / cli_mod.REPAIR_INTENT_NAME).exists()
        cli_mod.recover_release_mirror(rep_k)
        assert not (rep_k / cli_mod.REPAIR_INTENT_NAME).exists()
        assert cli_mod.verify_release_mirror(rep_k, require_canonical=True)["ok"] is True

    # 2b. Opus R27 P1-1: Unauthenticated `.repair_intent.json` contradicting pointer/issued pins MUST fail without deleting data!
    forged_intent_host = _copy_issued(tmp_path / "r27_forged_intent")
    (forged_intent_host / cli_mod.REPAIR_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-repair-1",
            "release_id": TRUSTED_ISSUED_RELEASE_ID,
            "expected_manifest_sha256": "0" * 64,
            "stage_path": str(tmp_path / "nonexistent_stage"),
            "quarantine_name": ".repair_old_1_aaaaaaaa",
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="Unauthenticated repair intent"):
        cli_mod.recover_release_mirror(forged_intent_host)
    assert (forged_intent_host / "releases" / TRUSTED_ISSUED_RELEASE_ID).exists()

    # 2c. Sol R27 P1-3 + Opus R27 P1-3: Mismatched legacy `.repair_old_*` MUST NOT be restored (preserved untouched)!
    bad_quar_host = _copy_issued(tmp_path / "r27_mismatched_quar")
    bq_gen = bad_quar_host / "releases" / TRUSTED_ISSUED_RELEASE_ID
    bq_quar = bad_quar_host / "releases" / ".repair_old_88888_12345678"
    os.replace(bq_gen, bq_quar)
    (bq_quar / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(b"{}\n")
    with pytest.raises(RuntimeError, match="Pointed release manifest missing"):
        cli_mod.recover_release_mirror(bad_quar_host)
    assert bq_quar.exists() and not bq_gen.exists()

    # 3. Sol R27 P1-1: Type mismatch confined to `protected_manifest_after.runs_file_count = 89874.0` MUST be rejected!
    cand_float_after = _copy_issued(tmp_path / "r27_float_after_pm")
    cfa_rel = cand_float_after / "releases" / TRUSTED_ISSUED_RELEASE_ID
    res_fa = json.loads((cfa_rel / "eridu-v11.2-results.json").read_bytes().decode("utf-8"))
    res_fa["protected_manifest_after"]["runs_file_count"] = 89874.0
    fa_res_b = (json.dumps(res_fa, indent=2, allow_nan=False) + "\n").encode("utf-8")
    fa_rep_b = rep_mod.render_report(res_fa).replace("\r\n", "\n").encode("utf-8")
    (cfa_rel / "eridu-v11.2-results.json").write_bytes(fa_res_b)
    (cfa_rel / "v11.2-analysis-report.md").write_bytes(fa_rep_b)
    (cand_float_after / "eridu-v11.2-results.json").write_bytes(fa_res_b)
    (cand_float_after / "v11.2-analysis-report.md").write_bytes(fa_rep_b)
    fa_m = json.loads((cfa_rel / cli_mod.RELEASE_MANIFEST_NAME).read_bytes().decode("utf-8"))
    fa_m["artifacts"]["eridu-v11.2-results.json"] = {
        "size_bytes": len(fa_res_b), "sha256": hashlib.sha256(fa_res_b).hexdigest(),
    }
    fa_m["artifacts"]["v11.2-analysis-report.md"] = {
        "size_bytes": len(fa_rep_b), "sha256": hashlib.sha256(fa_rep_b).hexdigest(),
    }
    fa_m_b = (json.dumps(fa_m, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (cfa_rel / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(fa_m_b)
    fa_p = json.loads((cand_float_after / cli_mod.RELEASE_POINTER_NAME).read_bytes().decode("utf-8"))
    fa_p["manifest_sha256"] = hashlib.sha256(fa_m_b).hexdigest()
    (cand_float_after / cli_mod.RELEASE_POINTER_NAME).write_bytes(
        (json.dumps(fa_p, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="protected-manifest immutability check"):
        cli_mod.verify_release_numerical(cand_float_after)

    # 4. Sol R27 P1-2 + Opus R27 P1-5: Weight-unit invariance, scale-aware constant `1e9` predictor rejection,
    #    and exact affine fit Cook's distance suppression (`None`)!
    Z_fe = np.ones((7, 1), dtype=np.float64)
    x_sig = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]
    y_noisy = [2.1, 3.9, 6.2, 7.8, 10.1, 11.9, 14.2]
    fit_w1 = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[1.0] * 7)
    fit_wsmall = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[1e-28] * 7)
    assert fit_w1["status"] == "ok" and fit_wsmall["status"] == "ok"
    assert math.isclose(fit_w1["standardized_slopes"]["x"], fit_wsmall["standardized_slopes"]["x"], abs_tol=1e-12)
    assert math.isclose(fit_w1["r2_within"], fit_wsmall["r2_within"], abs_tol=1e-12)
    assert math.isclose(fit_w1["max_cooks_distance"], fit_wsmall["max_cooks_distance"], abs_tol=1e-12)

    fit_huge_const = weighted_fe_ols(y_noisy, {"x_const": [1e9] * 7}, Z_fe)
    assert fit_huge_const["status"] == "zero_variance_predictor"

    y_exact_affine = [3.0 + 2.0 * xv for xv in x_sig]
    fit_exact = weighted_fe_ols(y_exact_affine, {"x": x_sig}, Z_fe)
    assert fit_exact["status"] == "ok"
    assert math.isclose(fit_exact["r2_within"], 1.0, abs_tol=1e-12)
    assert fit_exact["max_cooks_distance"] is None

    # 5. Sol R27 P1-4: Report §6 states combined `rel_tol=1e-12, abs_tol=1e-12` and publish journal recovery!
    rep_txt = (DOCS_V112_DIR / "v11.2-analysis-report.md").read_text(encoding="utf-8")
    assert "rel_tol=1e-12, abs_tol=1e-12" in rep_txt
    assert "releases/.publish_intent.json" in rep_txt


def test_round28_p0_p1_atomic_journal_tmp_kill_strict_publish_reconcile_extreme_fe_weights_and_weighted_jsd(
    tmp_path: Path,
):
    """Verify Round 28 P0/P1 remediations (Sol R28 P0-1, P1-1..4; Opus R28 P1-1..6):
    1. Real subprocess `os._exit(99)` right before `_fsync_write_text_atomic()` replaces `.publish_intent.json`
       (both reissue AND first publication), `.repair_intent.json`, or `CURRENT_RELEASE.json` leaves an atomic
       `.tmp` file that `--verify` flags and `recover_release_mirror()` / retry publish cleans cleanly.
    2. `_reconcile_interrupted_publish` refuses deletion when `previous_release_id`/`previous_manifest_sha256`
       contradicts `CURRENT_RELEASE.json` OR when candidate `release_manifest.json` is missing; `.repair_intent.json`
       enforces closed schema keys and rejects non-regular directory path.
    3. `weighted_fe_ols` handles `[1e308]*7`, unequal extreme weights (`1e-28` vs `1` vs `1e307`), tiny-scale
       real predictors (`1e-13`), and non-finite inputs (`invalid_nonfinite_input`) without overflow warnings.
    4. Weighted JSD handles extreme specialist weight ratios (`[[1.0, 0.0], [0.0, 1e-18]]` -> `jsd_weighted_norm == 1.0`),
       and Spec §2.4 + Report §2 scope cross-cohort pin verification to `claude`/`agy` vs `openai` (`single_cohort_only`).
    """
    import os
    import subprocess
    import sys
    import warnings
    import numpy as np
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.stats_util import specialization_metrics, weighted_fe_ols
    from tools.v11_2.release_pins import TRUSTED_ISSUED_MANIFEST_SHA256, TRUSTED_ISSUED_RELEASE_ID

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    child_env = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (
            f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}"
            if os.environ.get("PYTHONPATH")
            else str(REPO_ROOT)
        ),
    }

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR, dst)
        return dst

    # 1a. Sol R28 P0-1 + Opus R28 P1-1: Process exit immediately BEFORE `_fsync_write_text_atomic` replaces
    #     `releases/.publish_intent.json` on BOTH reissue AND first publication!
    kill_before_journal_rename = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j, issue_new, target_name = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4] == '1', sys.argv[5]",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    if Path(dst).name == target_name and Path(src).name.endswith('.tmp'):",
        "        os._exit(99)",
        "    return orig(src, dst)",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0',",
        "    publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j),",
        "    issue_new_release=issue_new,",
        ")",
    ])

    # Reissue pre-journal-rename kill: `releases/..publish_intent.json.<pid>.<hex>.tmp` survives -> flagged by `--verify`,
    # cleaned cleanly by `recover_release_mirror()`, after which exact `--verify` returns `ok=True, issued_identity_verified=True`!
    reissue_tmp = _copy_issued(tmp_path / "r28_reissue_journal_tmp")
    st_rt = tmp_path / "st_r28_rt"
    sh_rt = _clone_canonical_stage(st_rt, "R28_RT")
    p_rt = subprocess.run(
        [sys.executable, "-c", kill_before_journal_rename, str(st_rt), str(reissue_tmp), json.dumps(sh_rt), "1", cli_mod.PUBLISH_INTENT_NAME],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_rt.returncode == 99, f"Expected 99, got {p_rt.returncode}: {p_rt.stderr}"
    tmp_files_rt = [p for p in (reissue_tmp / "releases").iterdir() if cli_mod._PUBLISH_INTENT_TMP_RE.match(p.name)]
    assert len(tmp_files_rt) == 1
    assert cli_mod.verify_release_mirror(reissue_tmp, require_canonical=True)["ok"] is False
    rec_rt = cli_mod.recover_release_mirror(reissue_tmp)
    assert rec_rt.name == TRUSTED_ISSUED_RELEASE_ID
    assert [p for p in (reissue_tmp / "releases").iterdir() if cli_mod._PUBLISH_INTENT_TMP_RE.match(p.name)] == []
    v_rt = cli_mod.verify_release_mirror(reissue_tmp, require_canonical=True)
    assert v_rt["ok"] is True and v_rt["issued_identity_verified"] is True

    # First-publication pre-journal-rename kill: `releases/..publish_intent.json.*.tmp` cleaned on BOTH recovery AND retry publish!
    first_tmp = tmp_path / "r28_first_journal_tmp"
    st_ft1 = tmp_path / "st_r28_ft1"
    sh_ft1 = _clone_canonical_stage(st_ft1, "R28_FT1")
    p_ft1 = subprocess.run(
        [sys.executable, "-c", kill_before_journal_rename, str(st_ft1), str(first_tmp), json.dumps(sh_ft1), "0", cli_mod.PUBLISH_INTENT_NAME],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_ft1.returncode == 99
    assert len([p for p in (first_tmp / "releases").iterdir() if cli_mod._PUBLISH_INTENT_TMP_RE.match(p.name)]) == 1
    with pytest.raises(RuntimeError, match="Release pointer missing"):
        cli_mod.recover_release_mirror(first_tmp)
    assert list((first_tmp / "releases").iterdir()) == []

    # Direct retry publish after pre-journal-rename kill ALSO clears temp file and yields exact-verifiable inventory!
    first_tmp2 = tmp_path / "r28_first_journal_tmp2"
    st_ft2a = tmp_path / "st_r28_ft2a"
    sh_ft2a = _clone_canonical_stage(st_ft2a, "R28_FT2A")
    p_ft2 = subprocess.run(
        [sys.executable, "-c", kill_before_journal_rename, str(st_ft2a), str(first_tmp2), json.dumps(sh_ft2a), "0", cli_mod.PUBLISH_INTENT_NAME],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_ft2.returncode == 99
    st_ft2b = tmp_path / "st_r28_ft2b"
    sh_ft2b = _clone_canonical_stage(st_ft2b, "R28_FT2B")
    cli_mod._publish_immutable_release(
        st_ft2b, first_tmp2, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_ft2b
    )
    assert cli_mod.verify_release_mirror(first_tmp2, require_canonical=True, require_issued_identity=False)["ok"] is True

    # Repair pre-journal-rename kill (`..repair_intent.json.*.tmp`) AND pointer temp cleanup (`.CURRENT_RELEASE.json.*.tmp`)!
    rep_tmp = _copy_issued(tmp_path / "r28_repair_journal_tmp")
    (rep_tmp / "releases" / TRUSTED_ISSUED_RELEASE_ID / "tables" / "runs_master.csv").write_bytes(b"damaged\n")
    st_rp = tmp_path / "st_r28_rp"
    sh_rp = _clone_canonical_stage(st_rp, "R28_RP")
    p_rp = subprocess.run(
        [sys.executable, "-c", kill_before_journal_rename, str(st_rp), str(rep_tmp), json.dumps(sh_rp), "0", cli_mod.REPAIR_INTENT_NAME],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_rp.returncode == 99
    assert len([p for p in rep_tmp.iterdir() if cli_mod._REPAIR_INTENT_TMP_RE.match(p.name)]) == 1
    # Retry repair cleans the atomic `.tmp`, repairs the damaged CSV, and passes exact `--verify`!
    st_rp2 = tmp_path / "st_r28_rp2"
    sh_rp2 = _clone_canonical_stage(st_rp2, "R28_RP2")
    cli_mod._publish_immutable_release(
        st_rp2, rep_tmp, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_rp2
    )
    assert [p for p in rep_tmp.iterdir() if cli_mod._REPAIR_INTENT_TMP_RE.match(p.name)] == []
    assert cli_mod.verify_release_mirror(rep_tmp, require_canonical=True)["ok"] is True

    ptr_tmp_host = _copy_issued(tmp_path / "r28_pointer_tmp")
    (ptr_tmp_host / ".CURRENT_RELEASE.json.99999.deadbeef.tmp").write_bytes(b"{}\n")
    assert cli_mod.verify_release_mirror(ptr_tmp_host, require_canonical=True)["ok"] is False
    cli_mod.recover_release_mirror(ptr_tmp_host)
    assert cli_mod.verify_release_mirror(ptr_tmp_host, require_canonical=True)["ok"] is True

    # 2. Sol R28 P1-1 + Opus R28 P1-2, P1-3, P1-4: Strict publish-intent previous-pointer & manifest checks,
    #    plus closed repair-intent schema & non-regular file rejection!
    pub_prev_mismatch = _copy_issued(tmp_path / "r28_pub_prev_mismatch")
    cand_pm = pub_prev_mismatch / "releases" / "rel_20261205T010203Z_aabbccdd"
    cand_pm.mkdir(parents=True)
    (cand_pm / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(b"{}\n")
    (pub_prev_mismatch / "releases" / cli_mod.PUBLISH_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-publish-1",
            "candidate_release_id": cand_pm.name,
            "candidate_manifest_sha256": "0" * 64,
            "previous_release_id": "rel_20261204T000000Z_11223344",
            "previous_manifest_sha256": "1" * 64,
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="previous pointer state.*contradicts"):
        cli_mod.recover_release_mirror(pub_prev_mismatch)
    assert cand_pm.exists() and (pub_prev_mismatch / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()

    pub_no_manifest = _copy_issued(tmp_path / "r28_pub_no_manifest")
    cand_nm = pub_no_manifest / "releases" / "rel_20261205T010204Z_bbccddee"
    cand_nm.mkdir(parents=True)
    (pub_no_manifest / "releases" / cli_mod.PUBLISH_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-publish-1",
            "candidate_release_id": cand_nm.name,
            "candidate_manifest_sha256": "0" * 64,
            "previous_release_id": TRUSTED_ISSUED_RELEASE_ID,
            "previous_manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="missing release_manifest.json"):
        cli_mod.recover_release_mirror(pub_no_manifest)
    assert cand_nm.exists() and (pub_no_manifest / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()

    # Repair intent closed key set & directory rejection (Opus R28 P1-4)!
    rep_dir_intent = _copy_issued(tmp_path / "r28_rep_dir_intent")
    (rep_dir_intent / cli_mod.REPAIR_INTENT_NAME).mkdir()
    with pytest.raises(RuntimeError, match="not a regular file"):
        cli_mod.recover_release_mirror(rep_dir_intent)

    rep_extra_key = _copy_issued(tmp_path / "r28_rep_extra_key")
    (rep_extra_key / cli_mod.REPAIR_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-repair-1",
            "release_id": TRUSTED_ISSUED_RELEASE_ID,
            "expected_manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
            "stage_path": str(tmp_path / "none"),
            "quarantine_name": ".repair_old_1_aaaaaaaa",
            "extra_unexpected": True,
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="Malformed repair intent schema"):
        cli_mod.recover_release_mirror(rep_extra_key)

    # 3. Sol R28 P1-2 + Opus R28 P1-5, P1-6: Extreme finite FE weights (`1e308` & unequal `1e-28` vs `1` vs `1e307`),
    #    tiny-scale real predictor (`1e-13`), and explicit non-finite rejection!
    Z_fe = np.ones((7, 1), dtype=np.float64)
    x_sig = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]
    y_noisy = [2.1, 3.9, 6.2, 7.8, 10.1, 11.9, 14.2]
    with warnings.catch_warnings(record=True) as caught_w:
        warnings.simplefilter("always")
        fit_huge_w = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[1e308] * 7)
    assert fit_huge_w["status"] == "ok"
    assert not any("overflow" in str(w.message).lower() for w in caught_w)

    w_base = [1.0, 3.0, 2.0, 5.0, 1.0, 4.0, 2.0]
    f_b = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=w_base)
    f_lo = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[v * 1e-28 for v in w_base])
    f_hi = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[v * 1e307 for v in w_base])
    assert f_b["status"] == f_lo["status"] == f_hi["status"] == "ok"
    for key in ("r2_within", "max_cooks_distance"):
        assert math.isclose(f_b[key], f_lo[key], abs_tol=1e-12)
        assert math.isclose(f_b[key], f_hi[key], abs_tol=1e-12)
    assert math.isclose(f_b["standardized_slopes"]["x"], f_lo["standardized_slopes"]["x"], abs_tol=1e-12)
    assert math.isclose(f_b["standardized_slopes"]["x"], f_hi["standardized_slopes"]["x"], abs_tol=1e-12)

    fit_tiny_x = weighted_fe_ols(y_noisy, {"x": [v * 1e-13 for v in x_sig]}, Z_fe)
    assert fit_tiny_x["status"] == "ok"
    assert math.isclose(fit_tiny_x["r2_within"], weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe)["r2_within"], abs_tol=1e-12)

    fit_nan = weighted_fe_ols([float("nan")] + y_noisy[1:], {"x": x_sig}, Z_fe)
    assert fit_nan["status"] == "invalid_nonfinite_input"

    # 4. Sol R28 P1-3: Extreme weight-ratio weighted JSD (`[[1.0, 0.0], [0.0, 1e-18]]`) yields exact positive ceiling & `1.0`!
    sp_ext = specialization_metrics([[1.0, 0.0], [0.0, 1e-18]])
    assert sp_ext["status"] == "ok"
    assert sp_ext["jsd_weighted_ceiling"] is not None and sp_ext["jsd_weighted_ceiling"] > 0.0
    assert sp_ext["jsd_weighted_norm"] is not None and math.isclose(sp_ext["jsd_weighted_norm"], 1.0, abs_tol=1e-12)

    # 5. Sol R28 P1-4: Spec §2.4 and Report §2 distinguish multi-cohort (`claude`, `agy`) from `openai` (`single_cohort_only`)!
    spec_txt = (REPO_ROOT / "docs" / "proposals" / "v11.2-analysis-spec.md").read_text(encoding="utf-8")
    assert "single_cohort_only" in spec_txt and "multi_cohort_verified" in spec_txt
    rep_txt2 = (DOCS_V112_DIR / "v11.2-analysis-report.md").read_text(encoding="utf-8")
    assert "single-cohort verified backends = `['openai']`" in rep_txt2
    assert "scoped strictly to multi-cohort verified backends" in rep_txt2


def test_round29_p0_p1_partial_delete_retry_case_alias_guard_overlapping_jsd_extreme_fe_scaling_and_real_ptr_kill(
    tmp_path: Path, monkeypatch
):
    """Verify Round 29 P0/P1 remediations (Sol R29 P0-1..2, P1-1..3; Opus R29 P1-1..5):
    1. Partial candidate deletion fault RIGHT AFTER unlinking `release_manifest.json` (in BOTH recovery AND
       publication rollback) leaves a journal-bound `releases/.aborted_cand_<id>` that subsequent `recover_release_mirror()`
       cleanly finishes removing, restoring `--verify` green!
    2. Canonical release ID validation + OS filesystem-identity guard (`_path_matches_protected_generation`) block
       case-variant alias deletion of active or pinned retained generations (tested with `os.replace`/`shutil.rmtree` mocked).
    3. Direct Bregman KL weighted JSD computes accurate overlapping (`[[1, 90], [0, 1e-18]] -> 0.0002353162`) and
       disjoint (`[[1, 0], [0, 1e-18]]`, `[[1, 0], [0, 3e-17]] -> 1.0`) profiles without cancellation.
    4. `weighted_fe_ols` scales extreme finite `X` & `y` (`1e-200`, `1e200`) cleanly without overflow warnings, handles
       mixed-magnitude weights within a single fit, and returns `invalid_weight_dynamic_range` on underflowing weight span.
    5. Strict `\\Z`/`fullmatch` rejects trailing-newline filenames, real pre-rename `os._exit(99)` on `CURRENT_RELEASE.json`
       recovers cleanly, malformed existing pointer blocks non-issued publish, and Report §2 derives single-cohort info dynamically.
    """
    import os
    import subprocess
    import sys
    import warnings
    import numpy as np
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.stats_util import specialization_metrics, weighted_fe_ols
    from tools.v11_2.release_pins import TRUSTED_ISSUED_MANIFEST_SHA256, TRUSTED_ISSUED_RELEASE_ID

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    child_env = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (
            f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}"
            if os.environ.get("PYTHONPATH")
            else str(REPO_ROOT)
        ),
    }

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR, dst)
        return dst

    # 1a. Sol R29 P0-1: Interrupt reissue after promotion & before pointer commit, THEN inject a failure during
    #     recovery cleanup IMMEDIATELY AFTER `release_manifest.json` is unlinked! Subsequent retries MUST succeed!
    part_del = _copy_issued(tmp_path / "r29_partial_delete_recovery")
    st_pd = tmp_path / "st_r29_pd"
    sh_pd = _clone_canonical_stage(st_pd, "R29_PD")
    kill_after_promote = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    res = orig(src, dst)",
        "    if Path(dst).parent.name == 'releases' and Path(dst).name.startswith('rel_'):",
        "        os._exit(99)",
        "    return res",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0', publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j), issue_new_release=True,",
        ")",
    ])
    p_pd = subprocess.run(
        [sys.executable, "-c", kill_after_promote, str(st_pd), str(part_del), json.dumps(sh_pd)],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_pd.returncode == 99, f"Expected 99, got {p_pd.returncode}: {p_pd.stderr}"
    orig_rmtree = cli_mod.shutil.rmtree

    def _fault_after_manifest_unlink(path, *args, **kwargs):
        p = Path(path)
        if p.name.startswith(cli_mod.PUBLISH_ABORT_PREFIX):
            mp = p / cli_mod.RELEASE_MANIFEST_NAME
            if mp.exists():
                mp.unlink()
            raise OSError("injected partial-delete fault right after release_manifest.json unlink")
        return orig_rmtree(path, *args, **kwargs)

    monkeypatch.setattr(cli_mod.shutil, "rmtree", _fault_after_manifest_unlink)
    with pytest.raises(OSError, match="injected partial-delete fault"):
        cli_mod.recover_release_mirror(part_del)
    monkeypatch.undo()
    # Trash dir exists WITHOUT release_manifest.json, and `.publish_intent.json` is preserved!
    trash_dirs = [d for d in (part_del / "releases").iterdir() if d.name.startswith(cli_mod.PUBLISH_ABORT_PREFIX)]
    assert len(trash_dirs) == 1 and not (trash_dirs[0] / cli_mod.RELEASE_MANIFEST_NAME).exists()
    assert (part_del / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    assert cli_mod.verify_release_mirror(part_del, require_canonical=True)["ok"] is False
    # Subsequent unmocked recovery cleanly finishes deleting the manifest-less trash dir and restores `--verify` green!
    rec_pd = cli_mod.recover_release_mirror(part_del)
    assert rec_pd.name == TRUSTED_ISSUED_RELEASE_ID
    assert not list((part_del / "releases").glob(f"{cli_mod.PUBLISH_ABORT_PREFIX}*"))
    assert not (part_del / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    assert cli_mod.verify_release_mirror(part_del, require_canonical=True)["ok"] is True

    # 1b. Sol R29 P0-1: Same partial-delete fault inside `_publish_immutable_release` rollback!
    rb_del = _copy_issued(tmp_path / "r29_partial_delete_rollback")
    st_rb = tmp_path / "st_r29_rb"
    sh_rb = _clone_canonical_stage(st_rb, "R29_RB")
    orig_atomic = cli_mod._fsync_write_text_atomic

    def _fail_ptr_write(target, text, *, sync_parent_dir=True):
        if Path(target).name == cli_mod.RELEASE_POINTER_NAME:
            raise OSError("injected pointer commit error before rollback")
        return orig_atomic(target, text, sync_parent_dir=sync_parent_dir)

    monkeypatch.setattr(cli_mod, "_fsync_write_text_atomic", _fail_ptr_write)
    monkeypatch.setattr(cli_mod.shutil, "rmtree", _fault_after_manifest_unlink)
    with pytest.raises(OSError, match="injected partial-delete fault"):
        cli_mod._publish_immutable_release(
            st_rb, rb_del, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_rb, issue_new_release=True,
        )
    monkeypatch.undo()
    assert len([d for d in (rb_del / "releases").iterdir() if d.name.startswith(cli_mod.PUBLISH_ABORT_PREFIX)]) == 1
    assert (rb_del / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    cli_mod.recover_release_mirror(rb_del)
    assert cli_mod.verify_release_mirror(rb_del, require_canonical=True)["ok"] is True

    # 2. Sol R29 P0-2: Canonical ID validation + OS filesystem-identity guard reject case aliases with ZERO deletions!
    alias_host = _copy_issued(tmp_path / "r29_case_alias_guard")
    upper_id = TRUSTED_ISSUED_RELEASE_ID.upper()
    (alias_host / "releases" / cli_mod.PUBLISH_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-publish-1",
            "candidate_release_id": upper_id,
            "candidate_manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
            "previous_release_id": TRUSTED_ISSUED_RELEASE_ID,
            "previous_manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
        }) + "\n").encode("utf-8")
    )
    delete_calls: list[str] = []
    monkeypatch.setattr(cli_mod.shutil, "rmtree", lambda p, *a, **k: delete_calls.append(f"rmtree:{p}"))
    monkeypatch.setattr(cli_mod.os, "replace", lambda s, d: delete_calls.append(f"replace:{s}->{d}"))
    with pytest.raises(RuntimeError, match="Malformed publish intent fields"):
        cli_mod.recover_release_mirror(alias_host)
    assert delete_calls == []
    # Even if canonical ID format check is bypassed, OS filesystem-identity guard STILL blocks deletion!
    monkeypatch.setattr(cli_mod, "_is_valid_release_id", lambda _: True)
    with pytest.raises(RuntimeError, match="resolves to active or protected retained generation"):
        cli_mod.recover_release_mirror(alias_host)
    assert delete_calls == []
    # Retained generation case alias is ALSO blocked by `_path_matches_protected_generation`!
    ret_id = "rel_20261205T000000Z_a1b2c3d4"
    monkeypatch.setattr(cli_mod, "TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256", {ret_id: "a" * 64})
    (alias_host / "releases" / cli_mod.PUBLISH_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-publish-1",
            "candidate_release_id": ret_id.upper(),
            "candidate_manifest_sha256": "a" * 64,
            "previous_release_id": TRUSTED_ISSUED_RELEASE_ID,
            "previous_manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="resolves to active or protected retained generation"):
        cli_mod.recover_release_mirror(alias_host)
    assert delete_calls == []
    monkeypatch.undo()
    assert (alias_host / "releases" / TRUSTED_ISSUED_RELEASE_ID).exists()

    # 3. Sol R29 P1-1 + Opus R29 P1-2: Direct Bregman KL weighted JSD for overlapping & disjoint extreme ratios!
    sp_ov = specialization_metrics([[1.0, 90.0], [0.0, 1e-18]])
    assert sp_ov["status"] == "ok"
    assert sp_ov["jsd_weighted_norm"] is not None
    assert math.isclose(sp_ov["jsd_weighted_norm"], 0.0002353162, rel_tol=1e-5)

    sp_disj = specialization_metrics([[1.0, 0.0], [0.0, 1e-18]])
    assert sp_disj["status"] == "ok" and math.isclose(sp_disj["jsd_weighted_norm"], 1.0, abs_tol=1e-12)

    sp_cliff = specialization_metrics([[1.0, 0.0], [0.0, 3e-17]])
    assert sp_cliff["status"] == "ok" and math.isclose(sp_cliff["jsd_weighted_norm"], 1.0, abs_tol=1e-12)
    exp_h_cliff = -math.log1p(-3e-17 / (1.0 + 3e-17)) / (1.0 + 3e-17) - (3e-17 / (1.0 + 3e-17)) * math.log(3e-17 / (1.0 + 3e-17))
    assert math.isclose(sp_cliff["jsd_weighted_ceiling"], exp_h_cliff, rel_tol=1e-12)

    # 4. Sol R29 P1-2 + Opus R29 P1-3: Extreme finite X & y rescaling (`1e-200`, `1e200`), mixed weights inside
    #    one fit, AND explicit `invalid_weight_dynamic_range` on underflowing weight spans!
    Z_fe = np.ones((7, 1), dtype=np.float64)
    x_sig = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]
    y_noisy = [2.1, 3.9, 6.2, 7.8, 10.1, 11.9, 14.2]
    f_ref = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe)
    with warnings.catch_warnings(record=True) as cw_ext:
        warnings.simplefilter("always")
        f_xlo = weighted_fe_ols(y_noisy, {"x": [v * 1e-200 for v in x_sig]}, Z_fe)
        f_xhi = weighted_fe_ols(y_noisy, {"x": [v * 1e200 for v in x_sig]}, Z_fe)
        f_ylo = weighted_fe_ols([v * 1e-200 for v in y_noisy], {"x": x_sig}, Z_fe)
        f_yhi = weighted_fe_ols([v * 1e200 for v in y_noisy], {"x": x_sig}, Z_fe)
    assert not any("overflow" in str(w.message).lower() for w in cw_ext)
    for fx in (f_xlo, f_xhi):
        assert fx["status"] == "ok"
        assert math.isclose(fx["r2_within"], f_ref["r2_within"], abs_tol=1e-12)
        assert math.isclose(fx["standardized_slopes"]["x"], f_ref["standardized_slopes"]["x"], abs_tol=1e-12)
        assert math.isclose(fx["max_cooks_distance"], f_ref["max_cooks_distance"], abs_tol=1e-12)
    assert f_ylo["status"] == "ok" and math.isclose(f_ylo["r2_within"], f_ref["r2_within"], abs_tol=1e-12)
    assert math.isclose(f_ylo["standardized_slopes"]["x"], f_ref["standardized_slopes"]["x"] * 1e-200, rel_tol=1e-12)
    assert f_yhi["status"] == "ok" and math.isclose(f_yhi["r2_within"], f_ref["r2_within"], abs_tol=1e-12)
    assert math.isclose(f_yhi["standardized_slopes"]["x"], f_ref["standardized_slopes"]["x"] * 1e200, rel_tol=1e-12)

    w_mixed = [1e-10, 1.0, 1e10, 1e-5, 1e5, 1.0, 1e-10]
    fm_1 = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=w_mixed)
    fm_lo = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[v * 1e-100 for v in w_mixed])
    fm_hi = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[v * 1e100 for v in w_mixed])
    assert fm_1["status"] == fm_lo["status"] == fm_hi["status"] == "ok"
    assert math.isclose(fm_1["r2_within"], fm_lo["r2_within"], abs_tol=1e-12)
    assert math.isclose(fm_1["r2_within"], fm_hi["r2_within"], abs_tol=1e-12)

    f_bad_span = weighted_fe_ols(y_noisy, {"x": x_sig}, Z_fe, weights=[1e-28, 1.0, 1e307, 1.0, 1.0, 1.0, 1.0])
    assert f_bad_span["status"] == "invalid_weight_dynamic_range"

    # 5. Sol R29 P1-3 + Opus R29 P1-1 & P1-4: Strict `\Z`/`fullmatch` rejects trailing-newline names, real pre-rename
    #    subprocess exit on `CURRENT_RELEASE.json` recovers cleanly, malformed pointer blocks publish, and dynamic Report §2!
    assert cli_mod._PUBLISH_INTENT_TMP_RE.fullmatch("..publish_intent.json.123.deadbeef.tmp\n") is None
    assert cli_mod._REPAIR_INTENT_TMP_RE.fullmatch("..repair_intent.json.123.deadbeef.tmp\n") is None
    assert cli_mod._POINTER_TMP_RE.fullmatch(".CURRENT_RELEASE.json.123.deadbeef.tmp\n") is None
    assert cli_mod._CANONICAL_RELEASE_ID_RE.fullmatch(f"{TRUSTED_ISSUED_RELEASE_ID}\n") is None

    ptr_kill_host = _copy_issued(tmp_path / "r29_real_pointer_tmp_kill")
    st_pk = tmp_path / "st_r29_pk"
    sh_pk = _clone_canonical_stage(st_pk, "R29_PK")
    kill_before_ptr_rename = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    if Path(dst).name == cli_mod.RELEASE_POINTER_NAME and Path(src).name.endswith('.tmp'):",
        "        os._exit(99)",
        "    return orig(src, dst)",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0', publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j), issue_new_release=True,",
        ")",
    ])
    p_pk = subprocess.run(
        [sys.executable, "-c", kill_before_ptr_rename, str(st_pk), str(ptr_kill_host), json.dumps(sh_pk)],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_pk.returncode == 99, f"Expected 99, got {p_pk.returncode}: {p_pk.stderr}"
    assert len([p for p in ptr_kill_host.iterdir() if cli_mod._POINTER_TMP_RE.fullmatch(p.name)]) == 1
    assert cli_mod.verify_release_mirror(ptr_kill_host, require_canonical=True)["ok"] is False
    rec_pk = cli_mod.recover_release_mirror(ptr_kill_host)
    assert rec_pk.name == TRUSTED_ISSUED_RELEASE_ID
    assert [p for p in ptr_kill_host.iterdir() if cli_mod._POINTER_TMP_RE.fullmatch(p.name)] == []
    assert cli_mod.verify_release_mirror(ptr_kill_host, require_canonical=True)["ok"] is True

    malformed_ptr_host = tmp_path / "r29_malformed_ptr_publish"
    malformed_ptr_host.mkdir()
    (malformed_ptr_host / cli_mod.RELEASE_POINTER_NAME).write_bytes(b"{\"broken\": true}\n")
    st_mp = tmp_path / "st_r29_mp"
    sh_mp = _clone_canonical_stage(st_mp, "R29_MP")
    with pytest.raises(RuntimeError, match="Malformed release pointer"):
        cli_mod._publish_immutable_release(
            st_mp, malformed_ptr_host, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_mp
        )

    rep_txt3 = (DOCS_V112_DIR / "v11.2-analysis-report.md").read_text(encoding="utf-8")
    assert "observed cohorts = `{'openai': ['ed9774f40667']}`" in rep_txt3


def test_round30_p0_p1_canonical_bootstrap_recovery_reuse_malformed_ptr_extreme_jsd_fe_col_equilibration_and_repair_names(
    tmp_path: Path, monkeypatch
):
    """Verify Round 30 P0/P1 remediations (Sol R30 P0-1..3, P1-1..2; Opus R30 P1-1..4):
    1. Canonical bootstrap crash recovery: killing fresh canonical `_publish_immutable_release` (with absent
       `CURRENT_RELEASE.json` and `DOCS_V112_DIR` patched to disposable dir) either AFTER promoting
       `releases/<TRUSTED_ISSUED_RELEASE_ID>` and BEFORE `CURRENT_RELEASE.json` rename (reconstructs exact
       `TRUSTED_ISSUED_POINTER_SHA256`, clears journal/tmp, syncs mirror -> `--verify` green!) OR BEFORE
       promotion (clears empty `.publish_intent.json` cleanly so retry publish succeeds!).
    2. Issued-reuse malformed pointer rejection: when `output_dir` is canonical (`reuse_issued_identity=True`)
       and `releases/<TRUSTED_ISSUED_RELEASE_ID>` is intact, a malformed `CURRENT_RELEASE.json` (`{"broken": true}`)
       or mismatched `release_id`/`published_at_utc` MUST raise `RuntimeError` WITHOUT silently replacing the pointer.
    3. Extreme weighted JSD stability verified against 70-digit `Decimal`: `[[1, 1e-40], [0, 1e-12]]`,
       `[[1, 1], [1e-30, 1e-50]]`, `[[1, 0], [0, 1e-310]]`, `[[1e300, 0], [0, 1e-10]]` all succeed accurately
       with zero `ValueError` and zero overflow drop, while true float64 weight underflow `[[1e300, 0], [0, 1e-30]]`
       fails closed with `status == "unrepresentable_weight_dynamic_range"`.
    4. `weighted_fe_ols` equilibrates each FE column independently (`1e200`-scaled FE column preserves `rank_fe=2`
       and exact `r2_within`/`standardized_slopes`), supports 0-column FE design (`rank_fe=0`), and returns
       `status == "invalid_overflow"` with ZERO NumPy `RuntimeWarning`s.
    5. Strict format regexes for repair/abort scratch names reject non-matching `.repair_old_custom` in repair
       intent and preserve unexpected prefix-only directories untouched in `recover_release_mirror`, while cleanly
       removing format-matched orphan `releases/.aborted_cand_rel_*` directories.
    """
    from decimal import Decimal, localcontext
    import os
    import subprocess
    import sys
    import warnings
    import numpy as np
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.stats_util import specialization_metrics, weighted_fe_ols
    from tools.v11_2.release_pins import (
        TRUSTED_ISSUED_MANIFEST_SHA256,
        TRUSTED_ISSUED_POINTER_SHA256,
        TRUSTED_ISSUED_RELEASE_ID,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    child_env = {
        **os.environ,
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": (
            f"{REPO_ROOT}{os.pathsep}{os.environ['PYTHONPATH']}"
            if os.environ.get("PYTHONPATH")
            else str(REPO_ROOT)
        ),
    }

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR, dst)
        return dst

    # 1a. Sol R30 P0-1 + Opus R30 P1-3: Canonical bootstrap killed RIGHT BEFORE `CURRENT_RELEASE.json` rename!
    boot_dir = tmp_path / "r30_canonical_boot_after_promote"
    st_b1 = tmp_path / "st_r30_b1"
    sh_b1 = _clone_canonical_stage(st_b1, "R30_B1")
    kill_boot_before_ptr = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]",
        "cli_mod.DOCS_V112_DIR = out",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    if Path(dst).name == cli_mod.RELEASE_POINTER_NAME and Path(src).name.endswith('.tmp'):",
        "        os._exit(99)",
        "    return orig(src, dst)",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0', publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j), issue_new_release=False,",
        ")",
    ])
    p_b1 = subprocess.run(
        [sys.executable, "-c", kill_boot_before_ptr, str(st_b1), str(boot_dir), json.dumps(sh_b1)],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_b1.returncode == 99, f"Expected 99, got {p_b1.returncode}: {p_b1.stderr}"
    assert not (boot_dir / cli_mod.RELEASE_POINTER_NAME).exists()
    assert (boot_dir / "releases" / TRUSTED_ISSUED_RELEASE_ID).is_dir()
    assert (boot_dir / "releases" / cli_mod.PUBLISH_INTENT_NAME).is_file()
    assert len([p for p in boot_dir.iterdir() if cli_mod._POINTER_TMP_RE.fullmatch(p.name)]) == 1

    # Recover with `DOCS_V112_DIR` patched to `boot_dir` (exact canonical bootstrap environment)!
    monkeypatch.setattr(cli_mod, "DOCS_V112_DIR", boot_dir)
    rec_b1 = cli_mod.recover_release_mirror(boot_dir)
    monkeypatch.undo()
    assert rec_b1.name == TRUSTED_ISSUED_RELEASE_ID
    ptr_raw_b1 = (boot_dir / cli_mod.RELEASE_POINTER_NAME).read_bytes()
    assert hashlib.sha256(ptr_raw_b1).hexdigest() == TRUSTED_ISSUED_POINTER_SHA256
    assert not (boot_dir / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    assert [p for p in boot_dir.iterdir() if cli_mod._POINTER_TMP_RE.fullmatch(p.name)] == []
    v_b1 = cli_mod.verify_release_mirror(boot_dir, require_canonical=True)
    assert v_b1["ok"] is True and v_b1["issued_identity_verified"] is True

    # 1b. Canonical bootstrap killed AFTER `.publish_intent.json` write and BEFORE promoting `stage_dir -> release_dir`!
    boot_dir2 = tmp_path / "r30_canonical_boot_before_promote"
    st_b2 = tmp_path / "st_r30_b2"
    sh_b2 = _clone_canonical_stage(st_b2, "R30_B2")
    kill_boot_before_promote = "\n".join([
        "import json, os, sys",
        "from pathlib import Path",
        "from tools.v11_2 import cli as cli_mod",
        "st, out, shas_j = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]",
        "cli_mod.DOCS_V112_DIR = out",
        "orig = cli_mod.os.replace",
        "def _hook(src, dst):",
        "    if Path(dst).parent.name == 'releases' and Path(dst).name.startswith('rel_'):",
        "        os._exit(99)",
        "    return orig(src, dst)",
        "cli_mod.os.replace = _hook",
        "cli_mod._publish_immutable_release(",
        "    st, out, version='11.2.0', publication_mode='canonical_complete',",
        "    expected_csv_shas=json.loads(shas_j), issue_new_release=False,",
        ")",
    ])
    p_b2 = subprocess.run(
        [sys.executable, "-c", kill_boot_before_promote, str(st_b2), str(boot_dir2), json.dumps(sh_b2)],
        env=child_env, capture_output=True, text=True, timeout=60,
    )
    assert p_b2.returncode == 99, f"Expected 99, got {p_b2.returncode}: {p_b2.stderr}"
    assert (boot_dir2 / "releases" / cli_mod.PUBLISH_INTENT_NAME).is_file()
    assert not (boot_dir2 / "releases" / TRUSTED_ISSUED_RELEASE_ID).exists()
    monkeypatch.setattr(cli_mod, "DOCS_V112_DIR", boot_dir2)
    with pytest.raises(RuntimeError, match="Release pointer missing"):
        cli_mod.recover_release_mirror(boot_dir2)
    assert not (boot_dir2 / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()
    # Fresh retry canonical bootstrap now succeeds cleanly!
    st_b2_retry = tmp_path / "st_r30_b2_retry"
    sh_b2_retry = _clone_canonical_stage(st_b2_retry, "R30_B2R")
    cli_mod._publish_immutable_release(
        st_b2_retry, boot_dir2, version="11.2.0", publication_mode="canonical_complete",
        expected_csv_shas=sh_b2_retry, issue_new_release=False,
    )
    monkeypatch.undo()
    v_b2 = cli_mod.verify_release_mirror(boot_dir2, require_canonical=True)
    assert v_b2["ok"] is True and v_b2["issued_identity_verified"] is True

    # 2. Sol R30 P0-2: Issued-reuse branch MUST fail closed on malformed `CURRENT_RELEASE.json` without replacing it!
    mal_reuse = _copy_issued(tmp_path / "r30_reuse_malformed_ptr")
    broken_bytes = b'{"broken": true}\n'
    (mal_reuse / cli_mod.RELEASE_POINTER_NAME).write_bytes(broken_bytes)
    st_mr = tmp_path / "st_r30_mr"
    sh_mr = _clone_canonical_stage(st_mr, "R30_MR")
    monkeypatch.setattr(cli_mod, "DOCS_V112_DIR", mal_reuse)
    with pytest.raises(RuntimeError, match="Malformed release pointer schema"):
        cli_mod._publish_immutable_release(
            st_mr, mal_reuse, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_mr, issue_new_release=False,
        )
    monkeypatch.undo()
    assert (mal_reuse / cli_mod.RELEASE_POINTER_NAME).read_bytes() == broken_bytes

    # Mismatched `release_id` vs `published_at_utc` inside `CURRENT_RELEASE.json` rejected by `_parse_validated_pointer_if_present`!
    bad_ts_dir = _copy_issued(tmp_path / "r30_ptr_ts_mismatch")
    ptr_bad_ts = json.loads((bad_ts_dir / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))
    ptr_bad_ts["published_at_utc"] = "2026-12-06T00:00:00Z"
    (bad_ts_dir / cli_mod.RELEASE_POINTER_NAME).write_bytes(
        (json.dumps(ptr_bad_ts, indent=2, sort_keys=True) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="Malformed release pointer fields"):
        cli_mod._parse_validated_pointer_if_present(bad_ts_dir)

    # 3. Sol R30 P0-3 + Opus R30 P1-2: Extreme weighted JSD cases verified against 70-digit `Decimal`!
    def _decimal_weighted_jsd_norm(mat_str: list[list[str]]) -> float:
        with localcontext() as ctx:
            ctx.prec = 70
            rows = [[Decimal(x) for x in row] for row in mat_str]
            tots = [sum(r) for r in rows]
            gtot = sum(tots)
            ws = [t / gtot for t in tots]
            ps = [[v / t for v in r] for r, t in zip(rows, tots)]
            k = len(rows[0])
            ms = [sum(ws[i] * ps[i][j] for i in range(len(rows))) for j in range(k)]
            jsd = Decimal(0)
            for i in range(len(rows)):
                kl = Decimal(0)
                for j in range(k):
                    if ps[i][j] > 0:
                        kl += ps[i][j] * (ps[i][j].ln() - ms[j].ln())
                jsd += ws[i] * kl
            h_w = -sum(w * w.ln() for w in ws if w > 0)
            ceil_v = min(h_w, Decimal(k).ln())
            return float(jsd / ceil_v)

    for mat_f, mat_s, tol in (
        ([[1.0, 1e-40], [0.0, 1e-12]], [["1", "1e-40"], ["0", "1e-12"]], 1e-12),
        ([[1.0, 1.0], [1e-30, 1e-50]], [["1", "1"], ["1e-30", "1e-50"]], 1e-12),
        ([[1.0, 0.0], [0.0, 1e-310]], [["1", "0"], ["0", "1e-310"]], 1e-12),
        ([[1e300, 0.0], [0.0, 1e-10]], [["1e300", "0"], ["0", "1e-10"]], 1e-12),
    ):
        sp = specialization_metrics(mat_f)
        ref = _decimal_weighted_jsd_norm(mat_s)
        assert sp["status"] == "ok", f"Unexpected status for {mat_s}: {sp}"
        assert sp["jsd_weighted_norm"] is not None
        assert math.isclose(sp["jsd_weighted_norm"], ref, rel_tol=tol, abs_tol=0.0), (
            f"Weighted JSD mismatch for {mat_s}: got {sp['jsd_weighted_norm']} vs Decimal {ref}"
        )

    sp_under = specialization_metrics([[1e300, 0.0], [0.0, 1e-30]])
    assert sp_under["status"] == "unrepresentable_weight_dynamic_range"
    assert sp_under["jsd_weighted_norm"] is None
    assert sp_under["jsd_weighted_raw"] is None
    assert sp_under["jsd_weighted_ceiling"] is None

    # 4. Sol R30 P1-1: Per-column FE equilibration, 0-column FE design, and warning-free `invalid_overflow`!
    Z_two = np.array(
        [[1.0, 0.0], [1.0, 0.0], [1.0, 0.0], [0.0, 1.0], [0.0, 1.0], [0.0, 1.0], [0.0, 1.0]],
        dtype=np.float64,
    )
    Z_two_scaled = Z_two.copy()
    Z_two_scaled[:, 0] *= 1e200
    x_fe = [1.0, 2.0, 4.0, 1.0, 3.0, 5.0, 6.0]
    y_fe = [3.1, 5.0, 9.2, 10.2, 14.1, 18.0, 20.1]
    fit_z_base = weighted_fe_ols(y_fe, {"x": x_fe}, Z_two)
    fit_z_col = weighted_fe_ols(y_fe, {"x": x_fe}, Z_two_scaled)
    assert fit_z_base["status"] == fit_z_col["status"] == "ok"
    assert fit_z_base["rank_fe"] == fit_z_col["rank_fe"] == 2
    assert math.isclose(fit_z_base["r2_within"], fit_z_col["r2_within"], abs_tol=1e-12)
    assert math.isclose(fit_z_base["standardized_slopes"]["x"], fit_z_col["standardized_slopes"]["x"], abs_tol=1e-12)

    fit_z0 = weighted_fe_ols(y_fe, {"x": x_fe}, np.zeros((7, 0), dtype=np.float64))
    assert fit_z0["status"] == "ok" and fit_z0["rank_fe"] == 0 and fit_z0["within_fe_df"] == 7

    # Collinear near-singular slopes multiplied by `y_scale = 1e308` -> `invalid_overflow` with ZERO warnings!
    x1_ov = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]
    x2_ov = [v + (1e-6 if i % 2 == 0 else -1e-6) for i, v in enumerate(x1_ov)]
    y_ov = [1e308 if i % 2 == 0 else -1e308 for i in range(7)]
    with warnings.catch_warnings(record=True) as cw_ov:
        warnings.simplefilter("always")
        fit_ov = weighted_fe_ols(y_ov, {"x1": x1_ov, "x2": x2_ov}, np.ones((7, 1), dtype=np.float64))
    assert fit_ov["status"] == "invalid_overflow"
    assert cw_ov == [], f"Unexpected warnings on invalid_overflow: {[str(w.message) for w in cw_ov]}"

    # 5. Sol R30 P1-2 + Opus R30 P1-4: Strict repair/abort scratch name format & orphan `.aborted_cand_rel_*` cleanup!
    bad_q_intent = _copy_issued(tmp_path / "r30_bad_repair_quar_name")
    (bad_q_intent / cli_mod.REPAIR_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-repair-1",
            "release_id": TRUSTED_ISSUED_RELEASE_ID,
            "expected_manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
            "stage_path": str(tmp_path / "none"),
            "quarantine_name": ".repair_old_custom",
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="Malformed repair intent fields"):
        cli_mod.recover_release_mirror(bad_q_intent)

    # Unexpected prefix-only `releases/.repair_old_custom/` MUST NOT be deleted by `recover_release_mirror()`!
    custom_q_host = _copy_issued(tmp_path / "r30_preserve_custom_prefix")
    custom_q_dir = custom_q_host / "releases" / ".repair_old_custom"
    custom_q_dir.mkdir()
    (custom_q_dir / "keep.txt").write_text("preserve me\n", encoding="utf-8")
    with pytest.raises(RuntimeError, match="Mirror recovery left residual mismatches"):
        cli_mod.recover_release_mirror(custom_q_host)
    assert (custom_q_dir / "keep.txt").read_text(encoding="utf-8") == "preserve me\n"

    # Format-matched orphan `releases/.aborted_cand_rel_*` (without `.publish_intent.json`) IS flagged by verify
    # AND cleanly removed by `recover_release_mirror()`, restoring `--verify` green!
    orphan_ab_host = _copy_issued(tmp_path / "r30_orphan_aborted_cand")
    orphan_ab_dir = orphan_ab_host / "releases" / ".aborted_cand_rel_20261205T000000Z_deadbeef"
    orphan_ab_dir.mkdir()
    (orphan_ab_dir / "partial.txt").write_text("leftover\n", encoding="utf-8")
    v_ab_pre = cli_mod.verify_release_mirror(orphan_ab_host, require_canonical=True)
    assert v_ab_pre["ok"] is False
    assert any("leftover_temp:releases/.aborted_cand_rel_20261205T000000Z_deadbeef" in m for m in v_ab_pre["mismatches"])
    cli_mod.recover_release_mirror(orphan_ab_host)
    assert not orphan_ab_dir.exists()
    v_ab_post = cli_mod.verify_release_mirror(orphan_ab_host, require_canonical=True)
    assert v_ab_post["ok"] is True and v_ab_post["issued_identity_verified"] is True


def test_round31_p0_p1_pointer_auth_subnormal_jsd_lomo_completeness_fe_shape_underflow_and_fig3_legend(
    tmp_path: Path, monkeypatch
):
    """Verify Round 31 P0/P1 remediations (Sol R31 P0-1..2, P1-1..4; Opus R31 P1-1..5):
    1. Contradictory pointer rejection: modifying `CURRENT_RELEASE.json.manifest_sha256` to 64 zeros is rejected
       by BOTH issued-reuse (`issue_new_release=False`) AND new-generation (`issue_new_release=True`) publications,
       preserving the contradictory `CURRENT_RELEASE.json` byte-for-byte; moving backwards from a newer committed
       generation via issued-reuse is also blocked (Sol R31 P0-1, Opus R31 P1-1).
    2. Exact-binary64 Decimal weighted JSD preserves subnormal relative masses (`[[2.5, 0], [1e-323, 0], [0, 1.5e-323]]`
       -> `0.5998694539531436`, swapped -> `0.4001305460468564`), representable combined rare weights
       (`[[2, 0, 0], [0, 5e-324, 5e-324]]` -> `1.0`), and middle-band Bregman ratios (`1e-4 < |delta| <= 1e-2`)
       to full float64 precision (`rel_tol=1e-12`) (Sol R31 P0-2, Opus R31 P1-2).
    3. C2 LOMO summary requires ALL model omissions to succeed before setting `sign_consistent_across_all_lomo=True`
       and reports `n_successful_omissions` / `n_total_omissions` (Sol R31 P1-1).
    4. `weighted_fe_ols` validates 1D/2D shapes BEFORE broadcasting (`weights=[1.0]` on 5-row fit returns
       `invalid_input_shape`, mismatched `X`/`Z` shapes return `invalid_input_shape`) and returns `invalid_underflow`
       when scaling nonzero slopes by subnormal `y_scale` underflows below `sys.float_info.min` (Sol R31 P1-2, Opus R31 P1-3).
    5. Figure 3 legend and Report §4.2 table header both show capped `[min(1, 4/(N-1)), min(1, 12/(N-1))]`, and
       `recover_release_mirror` surfaces an explicit unpromoted-journal-cleared message on empty bootstrap (Sol R31 P1-4, Opus R31 P1-5).
    """
    from decimal import Decimal, localcontext
    import sys
    import numpy as np
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.pillar_c import aggregate_c2_summaries
    from tools.v11_2.stats_util import specialization_metrics, weighted_fe_ols
    from tools.v11_2.release_pins import TRUSTED_ISSUED_RELEASE_ID

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    def _copy_issued(dst: Path) -> Path:
        shutil.copytree(DOCS_V112_DIR, dst)
        return dst

    # 1a. Sol R31 P0-1: Tampered `CURRENT_RELEASE.json.manifest_sha256 = "0"*64` rejected by BOTH reuse AND new-gen publish,
    #     preserving the contradictory pointer byte-for-byte!
    bad_m_copy = _copy_issued(tmp_path / "r31_bad_ptr_manifest_reuse")
    ptr_obj = json.loads((bad_m_copy / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))
    ptr_obj["manifest_sha256"] = "0" * 64
    tampered_ptr_bytes = (json.dumps(ptr_obj, indent=2, sort_keys=True) + "\n").encode("utf-8")
    (bad_m_copy / cli_mod.RELEASE_POINTER_NAME).write_bytes(tampered_ptr_bytes)

    with pytest.raises(RuntimeError, match="Pointed release manifest SHA-256 mismatch"):
        cli_mod.resolve_current_release(bad_m_copy, verify_checksums=False)

    st_r1 = tmp_path / "st_r31_reuse"
    sh_r1 = _clone_canonical_stage(st_r1, "R31_REUSE")
    monkeypatch.setattr(cli_mod, "DOCS_V112_DIR", bad_m_copy)
    with pytest.raises(RuntimeError, match="contradicts issued release identity"):
        cli_mod._publish_immutable_release(
            st_r1, bad_m_copy, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_r1, issue_new_release=False,
        )
    monkeypatch.undo()
    assert (bad_m_copy / cli_mod.RELEASE_POINTER_NAME).read_bytes() == tampered_ptr_bytes

    # Same contradictory pointer on new-generation path (`issue_new_release=True`) ALSO fails closed & preserves bytes!
    st_r2 = tmp_path / "st_r31_newgen"
    sh_r2 = _clone_canonical_stage(st_r2, "R31_NEWGEN")
    with pytest.raises(RuntimeError, match="Pointed release manifest SHA-256 mismatch"):
        cli_mod._publish_immutable_release(
            st_r2, bad_m_copy, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_r2, issue_new_release=True,
        )
    assert (bad_m_copy / cli_mod.RELEASE_POINTER_NAME).read_bytes() == tampered_ptr_bytes

    # 1b. Opus R31 P1-1: Issued-reuse CANNOT silently move pointer backwards from a newer committed generation!
    fwd_copy = _copy_issued(tmp_path / "r31_no_backwards_move")
    st_fwd = tmp_path / "st_r31_fwd"
    sh_fwd = _clone_canonical_stage(st_fwd, "R31_FWD")
    new_ptr = cli_mod._publish_immutable_release(
        st_fwd, fwd_copy, version="11.2.0", publication_mode="canonical_complete",
        expected_csv_shas=sh_fwd, issue_new_release=True,
    )
    assert new_ptr["release_id"] != TRUSTED_ISSUED_RELEASE_ID
    new_ptr_bytes = (fwd_copy / cli_mod.RELEASE_POINTER_NAME).read_bytes()
    st_back = tmp_path / "st_r31_back"
    sh_back = _clone_canonical_stage(st_back, "R31_BACK")
    monkeypatch.setattr(cli_mod, "DOCS_V112_DIR", fwd_copy)
    with pytest.raises(RuntimeError, match="contradicts issued release identity"):
        cli_mod._publish_immutable_release(
            st_back, fwd_copy, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_back, issue_new_release=False,
        )
    monkeypatch.undo()
    assert (fwd_copy / cli_mod.RELEASE_POINTER_NAME).read_bytes() == new_ptr_bytes

    # 2. Sol R31 P0-2 + Opus R31 P1-2: Subnormal relative mass, combined rare mass, and Bregman middle band!
    def _exact_bin64_decimal_jsd_norm(mat: list[list[float]]) -> float:
        with localcontext() as ctx:
            ctx.prec = 400
            rows = [[Decimal.from_float(float(v)) for v in row] for row in mat]
            tots = [sum(r, Decimal(0)) for r in rows]
            gtot = sum(tots, Decimal(0))
            ws = [t / gtot for t in tots]
            ps = [[v / t for v in r] for r, t in zip(rows, tots)]
            k = len(rows[0])
            ms = [sum((rows[i][j] for i in range(len(rows))), Decimal(0)) / gtot for j in range(k)]
            jsd = Decimal(0)
            for i in range(len(rows)):
                kl = Decimal(0)
                for j in range(k):
                    if ps[i][j] > 0:
                        kl += ps[i][j] * (ps[i][j].ln() - ms[j].ln())
                jsd += ws[i] * kl
            h_w = sum((-w * w.ln() for w in ws if w > 0), Decimal(0))
            ceil_v = min(h_w, Decimal(k).ln())
            return float(jsd / ceil_v)

    sp_sub1 = specialization_metrics([[2.5, 0.0], [1e-323, 0.0], [0.0, 1.5e-323]])
    assert sp_sub1["status"] == "ok"
    assert math.isclose(sp_sub1["jsd_weighted_norm"], 0.5998694539531436, rel_tol=1e-12, abs_tol=1e-12)
    assert math.isclose(sp_sub1["jsd_weighted_norm"], _exact_bin64_decimal_jsd_norm([[2.5, 0.0], [1e-323, 0.0], [0.0, 1.5e-323]]), rel_tol=1e-12)

    sp_sub2 = specialization_metrics([[2.5, 0.0], [1.5e-323, 0.0], [0.0, 1e-323]])
    assert sp_sub2["status"] == "ok"
    assert math.isclose(sp_sub2["jsd_weighted_norm"], 0.4001305460468564, rel_tol=1e-12, abs_tol=1e-12)
    assert math.isclose(sp_sub2["jsd_weighted_norm"], _exact_bin64_decimal_jsd_norm([[2.5, 0.0], [1.5e-323, 0.0], [0.0, 1e-323]]), rel_tol=1e-12)

    sp_comb = specialization_metrics([[2.0, 0.0, 0.0], [0.0, 5e-324, 5e-324]])
    assert sp_comb["status"] == "ok"
    assert sp_comb["jsd_weighted_ceiling"] is not None and sp_comb["jsd_weighted_ceiling"] > 0.0
    assert math.isclose(sp_comb["jsd_weighted_norm"], 1.0, rel_tol=1e-12, abs_tol=1e-12)

    # Bregman middle band (1e-4 < |delta| <= 1e-2) with strict pure-relative tolerance (`abs_tol=0.0`, norm > 0):
    # tests BOTH an O(1e-2) near-boundary matrix (`[[1, 1], [2.1e-8, 0]]`) AND an explicit ±3e-4 relative split!
    mat_mid = [[0.5, 0.5], [0.5 * (1.0 + 3e-4) * 1e-9, 0.5 * (1.0 - 3e-4) * 1e-9]]
    sp_mid = specialization_metrics(mat_mid)
    ref_mid = _exact_bin64_decimal_jsd_norm(mat_mid)
    assert sp_mid["status"] == "ok" and ref_mid > 0.0 and sp_mid["jsd_weighted_norm"] > 0.0
    assert math.isclose(sp_mid["jsd_weighted_norm"], ref_mid, rel_tol=1e-12, abs_tol=0.0)

    # 3. Sol R31 P1-1: LOMO sign stability requires ALL omissions to succeed!
    #    Model A has non-zero C_market while Models B and C have C_market == 0.0 -> omitting Model A fails with
    #    `zero_variance_predictor`, so `sign_consistent_across_all_lomo` MUST be False and `n_successful_omissions == 2` / `3`!
    synth_c2 = []
    specs = [
        ("mA", 2, "1", 10.0, 1.0, 2.0, 3.0, 4.0, 1.0),
        ("mA", 2, "2", 11.2, 2.0, 1.0, 4.0, 2.0, 2.5),
        ("mA", 3, "1", 10.5, 1.5, 3.0, 2.0, 1.0, 0.5),
        ("mA", 3, "2", 11.8, 3.0, 2.0, 1.0, 3.0, 3.0),
        ("mA", 5, "1", 10.2, 2.2, 1.7, 3.1, 2.9, 1.2),
        ("mA", 5, "2", 11.6, 1.1, 3.4, 2.2, 1.8, 2.8),
        ("mA", 10, "1", 9.9, 3.3, 2.1, 1.4, 3.7, 0.9),
        ("mA", 10, "2", 11.1, 1.9, 2.8, 3.6, 1.2, 2.1),
        ("mB", 2, "1", 9.8, 1.0, 4.0, 2.0, 5.0, 0.0),
        ("mB", 2, "2", 10.9, 2.5, 1.5, 3.5, 2.5, 0.0),
        ("mB", 3, "1", 10.1, 2.0, 2.5, 1.5, 4.0, 0.0),
        ("mB", 3, "2", 11.3, 3.5, 1.0, 2.5, 1.5, 0.0),
        ("mB", 5, "1", 9.7, 1.6, 3.2, 4.1, 1.9, 0.0),
        ("mB", 5, "2", 10.8, 2.9, 2.1, 1.3, 3.8, 0.0),
        ("mB", 10, "1", 10.4, 3.1, 1.8, 2.7, 2.2, 0.0),
        ("mB", 10, "2", 11.7, 1.4, 3.9, 3.3, 4.4, 0.0),
        ("mC", 2, "1", 9.5, 1.2, 3.1, 1.1, 2.2, 0.0),
        ("mC", 2, "2", 10.7, 2.8, 1.4, 3.9, 4.1, 0.0),
        ("mC", 3, "1", 10.2, 1.7, 2.2, 4.3, 1.8, 0.0),
        ("mC", 3, "2", 11.5, 3.1, 3.7, 2.1, 3.3, 0.0),
        ("mC", 5, "1", 9.6, 2.4, 1.3, 3.2, 4.5, 0.0),
        ("mC", 5, "2", 10.9, 1.5, 4.2, 1.9, 2.1, 0.0),
        ("mC", 10, "1", 10.3, 3.7, 2.6, 2.8, 1.4, 0.0),
        ("mC", 10, "2", 11.4, 2.1, 1.9, 4.0, 3.6, 0.0),
    ]
    for m, n, s, z, c1, c2, c3, c4, c5 in specs:
        synth_c2.append({
            "run_name": f"{m}-n{n}-s{s}", "model": m, "n": n, "seed": s,
            "per_agent": math.exp(z), "z_log_per_agent": z,
            "C_chat": c1, "C_board": c2, "C_auto_share": c3, "C_cross_stig": c4, "C_market": c5,
            "direct_msgs_per_seat": 0.0, "posts_plus_broadcasts_per_seat": 0.0,
            "active_foreign_imports_per_seat": 0.0, "static_foreign_ast_refs_per_seat": 0.0,
            "gross_give_volume_per_seat": 0.0, "gross_take_volume_per_seat": 0.0,
            "productive_sleep_frac": 0.0,
        })
    c2_agg = aggregate_c2_summaries(synth_c2)
    lomo_w = c2_agg["fe_world_primary"]["lomo_detail"]
    assert lomo_w["mA"]["status"] == "zero_variance_predictor"
    assert lomo_w["mB"]["status"] == "ok" and lomo_w["mC"]["status"] == "ok"
    lomo_cm = c2_agg["fe_world_primary"]["lomo_stability"]["C_market"]
    assert lomo_cm["n_total_omissions"] == 3
    assert lomo_cm["n_successful_omissions"] == 2
    assert lomo_cm["sign_consistent_across_all_lomo"] is False

    # 4. Sol R31 P1-2 + Opus R31 P1-3: FE input shape validation before broadcasting AND slope underflow guard!
    Z5 = np.ones((5, 1), dtype=np.float64)
    y5 = [1.0, 2.5, 3.2, 4.8, 6.1]
    x5 = [1.0, 2.0, 3.0, 4.0, 5.0]
    assert weighted_fe_ols(y5, {"x": x5}, Z5, weights=[1.0])["status"] == "invalid_input_shape"
    assert weighted_fe_ols(y5, {"x": [1.0, 2.0]}, Z5)["status"] == "invalid_input_shape"
    assert weighted_fe_ols(y5, {"x": x5}, np.ones((4, 1), dtype=np.float64))["status"] == "invalid_input_shape"
    assert weighted_fe_ols(y5, {"x": x5}, Z5, weights=[[1.0, 1.0, 1.0, 1.0, 1.0]])["status"] == "invalid_input_shape"

    # Subnormal slope underflow guard (`y_scale = 1e-310` -> `sb < sys.float_info.min` -> `invalid_underflow`)!
    y_sub = [v * 1e-310 for v in y5]
    assert abs(max(y_sub)) < sys.float_info.min * 1e3
    fit_under = weighted_fe_ols(y_sub, {"x": x5}, Z5)
    assert fit_under["status"] == "invalid_underflow"

    # 5. Sol R31 P1-4 + Opus R31 P1-5: Capped Figure 3 legend & Report §4.2 header + explicit unpromoted journal recovery error!
    rep_txt = (DOCS_V112_DIR / "v11.2-analysis-report.md").read_text(encoding="utf-8")
    assert "Pre-Trim Band `[min(1, 4/(N-1)), min(1, 12/(N-1))]`" in rep_txt
    fig_src = (REPO_ROOT / "tools" / "v11_2" / "figures.py").read_text(encoding="utf-8")
    assert "Pre-trim Roster Band [min(1, 4/(N-1)), min(1, 12/(N-1))]" in fig_src

    empty_boot = tmp_path / "r31_empty_boot_msg"
    (empty_boot / "releases").mkdir(parents=True)
    (empty_boot / "releases" / cli_mod.PUBLISH_INTENT_NAME).write_bytes(
        (json.dumps({
            "intent_version": "v11.2-publish-1",
            "candidate_release_id": TRUSTED_ISSUED_RELEASE_ID,
            "candidate_manifest_sha256": json.loads((DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))["manifest_sha256"],
            "previous_release_id": None,
            "previous_manifest_sha256": None,
        }) + "\n").encode("utf-8")
    )
    with pytest.raises(RuntimeError, match="uncommitted publish journal cleaned up"):
        cli_mod.recover_release_mirror(empty_boot)
    assert not (empty_boot / "releases" / cli_mod.PUBLISH_INTENT_NAME).exists()


def test_round32_p0_p1_invalid_predecessor_manifest_scale_safe_geo_port_jsd_cancellation_and_stage_lock_cleanup(
    tmp_path: Path, monkeypatch
):
    """Verify Round 32 P0/P1 remediations (Sol R32 P0-1..2, P1-1..3; Opus R32 P1-1..6):
    1. Hash-consistent invalid predecessor manifest (`manifest_version = "v11.2-broken"` with matching
       `CURRENT_RELEASE.json.manifest_sha256`) MUST be rejected BEFORE promotion by `_publish_immutable_release(..., issue_new_release=True)`:
       via full manifest-schema validation on unpinned directories and via the issued-pin SHA guard on issued-anchored
       copies, preserving the old `CURRENT_RELEASE.json` bytes in both cases!
    2. Scale-safe `portfolio_geometric_ratio` & `matched_arithmetic_ratio`: equal banks at `1e308`, `1e-300`, and `5e-324`
       return `status="ok"` and exact `1.0` across BOTH `k in {2, 3, 5}` (subset) AND `k in {10, 20}` (multinomial) with
       ZERO warnings, ZERO `ZeroDivisionError`, and explicit `numeric_overflow` when exact ratio overflows float64 (`1e308 / 1e-300`).
    3. Weighted JSD cancellation guard (`wt_ceiling <= 1e-4` or `jsd_wt_raw < 1e-4 * h_mix_w`) matches 400-digit Decimal
       with `abs_tol=0.0, rel_tol=1e-12` on `[[1, 1], [2.1e-8, 0]]` (`0.035781080440619624`) and nearly identical rows
       `[[1.0, 1.0], [1.0, 1.0 + 1e-7]]`.
    4. Stage ownership lock sentinels (`.lock_.staging_*.lock`) are cleaned up after publish and after dead-stage recovery,
       and the archive-free CI selector explicitly excludes `archive_full_path_replays` and passes `-W error`.
    """
    from decimal import Decimal, localcontext
    import warnings
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.stats_util import matched_arithmetic_ratio, portfolio_geometric_ratio, specialization_metrics

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    # 1. Sol R32 P0-1: Hash-consistent invalid predecessor manifest (`manifest_version = "v11.2-broken"`)
    #    MUST be rejected BEFORE promotion on BOTH issued-anchored AND non-issued targets, preserving old pointer bytes!
    inv_pred = tmp_path / "r32_invalid_predecessor_manifest"
    shutil.copytree(DOCS_V112_DIR, inv_pred)
    rel_p, man_p = cli_mod.resolve_current_release(inv_pred, verify_checksums=False)
    man_p["manifest_version"] = "v11.2-broken"
    bad_m_bytes = (json.dumps(man_p, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (rel_p / cli_mod.RELEASE_MANIFEST_NAME).write_bytes(bad_m_bytes)
    ptr_p = json.loads((inv_pred / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))
    ptr_p["manifest_sha256"] = hashlib.sha256(bad_m_bytes).hexdigest()
    bad_ptr_bytes = (json.dumps(ptr_p, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    (inv_pred / cli_mod.RELEASE_POINTER_NAME).write_bytes(bad_ptr_bytes)

    st_ip1 = tmp_path / "st_r32_ip1"
    sh_ip1 = _clone_canonical_stage(st_ip1, "R32_IP1")
    with pytest.raises(RuntimeError, match="Release manifest version mismatch"):
        cli_mod._publish_immutable_release(
            st_ip1, inv_pred, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_ip1, issue_new_release=True,
        )
    assert (inv_pred / cli_mod.RELEASE_POINTER_NAME).read_bytes() == bad_ptr_bytes
    assert len([d for d in (inv_pred / "releases").iterdir() if d.is_dir()]) == 1

    # Also test when target IS issued-anchored (`DOCS_V112_DIR` patched to `inv_pred`)!
    st_ip2 = tmp_path / "st_r32_ip2"
    sh_ip2 = _clone_canonical_stage(st_ip2, "R32_IP2")
    monkeypatch.setattr(cli_mod, "DOCS_V112_DIR", inv_pred)
    with pytest.raises(RuntimeError, match="contradicts issued release pins"):
        cli_mod._publish_immutable_release(
            st_ip2, inv_pred, version="11.2.0", publication_mode="canonical_complete",
            expected_csv_shas=sh_ip2, issue_new_release=True,
        )
    monkeypatch.undo()
    assert (inv_pred / cli_mod.RELEASE_POINTER_NAME).read_bytes() == bad_ptr_bytes

    # 2. Sol R32 P0-2: Scale-safe Geo-Port (both subset k in {2,3,5} and multinomial k in {10,20}) & Arithmetic ratio!
    with warnings.catch_warnings(record=True) as cw_geo:
        warnings.simplefilter("always")
        for scale in (1e308, 1e-300, 5e-324):
            sw_b = {"1": [scale]}
            so_b = {"1": [scale] * 5}
            for k in (2, 3, 5, 10, 20):
                gp = portfolio_geometric_ratio(sw_b, so_b, k=k, seeds=("1",))
                assert gp["status"] == "ok", f"Geo-Port failed at scale={scale}, k={k}: {gp}"
                assert gp["sigma_geo_port"] == 1.0
                assert gp["sigma_geo_naive"] == 1.0
                if k > 5:
                    assert gp["realized_bank_sample_cv2"]["1"] == 0.0
                    assert gp["realized_bank_conditional_var"]["1"] == 0.0
                    assert gp["bias_adjusted_sigma_geo_port_plugin"] == 1.0
            ar = matched_arithmetic_ratio(sw_b, so_b, seeds=("1",), n_boot=200)
            assert ar["status"] == "ok" and math.isclose(ar["ratio"], 1.0, rel_tol=1e-12, abs_tol=0.0)
            assert ar["ci_low"] is not None and math.isclose(ar["ci_low"], 1.0, rel_tol=1e-12, abs_tol=0.0)

        # Scale-invariance with unequal bank across `1.0`, `1e308`, and `1e-300`!
        base_so = [0.2, 0.4, 0.6, 0.8, 1.0]
        base_sw = [0.5]
        for k in (2, 5, 10):
            ref_gp = portfolio_geometric_ratio({"1": base_sw}, {"1": base_so}, k=k, seeds=("1",))
            for sc in (1e308, 1e-300):
                sc_gp = portfolio_geometric_ratio(
                    {"1": [v * sc for v in base_sw]}, {"1": [v * sc for v in base_so]}, k=k, seeds=("1",)
                )
                assert sc_gp["status"] == "ok"
                assert math.isclose(sc_gp["sigma_geo_port"], ref_gp["sigma_geo_port"], rel_tol=1e-12, abs_tol=0.0)
                if k > 5:
                    assert math.isclose(
                        sc_gp["realized_bank_sample_cv2"]["1"], ref_gp["realized_bank_sample_cv2"]["1"], rel_tol=1e-12
                    )

        # Mixed-extreme bank `[1e308, 1e-300]` at `k=10` succeeds cleanly without domain/overflow errors!
        mix_gp = portfolio_geometric_ratio({"1": [1e308]}, {"1": [1e308, 1e-300]}, k=10, seeds=("1",))
        assert mix_gp["status"] == "ok" and mix_gp["sigma_geo_port"] is not None and mix_gp["sigma_geo_port"] > 1.0

        # True float64 ratio overflow (`1e308 / 1e-300 = 1e608`) fails closed with `status == "numeric_overflow"`!
        ov_gp = portfolio_geometric_ratio({"1": [1e308]}, {"1": [1e-300] * 5}, k=5, seeds=("1",))
        assert ov_gp["status"] == "numeric_overflow" and ov_gp["sigma_geo_port"] is None
    assert cw_geo == [], f"Unexpected warnings in scale-safe Geo-Port/Arithmetic tests: {[str(w.message) for w in cw_geo]}"

    # 3. Sol R32 P1-1 + Opus R32 P1-6: Weighted JSD cancellation guard (`abs_tol=0.0, rel_tol=1e-12`)!
    def _ref_400d_jsd_norm(mat: list[list[float]]) -> float:
        with localcontext() as ctx:
            ctx.prec = 400
            rows = [[Decimal.from_float(float(v)) for v in row] for row in mat]
            tots = [sum(r, Decimal(0)) for r in rows]
            gtot = sum(tots, Decimal(0))
            ws = [t / gtot for t in tots]
            ps = [[v / t for v in r] for r, t in zip(rows, tots)]
            k = len(rows[0])
            ms = [sum((rows[i][j] for i in range(len(rows))), Decimal(0)) / gtot for j in range(k)]
            jsd = sum(
                (ws[i] * sum((ps[i][j] * (ps[i][j].ln() - ms[j].ln()) for j in range(k) if ps[i][j] > 0), Decimal(0)) for i in range(len(rows))),
                Decimal(0),
            )
            h_w = sum((-w * w.ln() for w in ws if w > 0), Decimal(0))
            return float(jsd / min(h_w, Decimal(k).ln()))

    sp_near = specialization_metrics([[1.0, 1.0], [2.1e-8, 0.0]])
    assert sp_near["status"] == "ok"
    assert math.isclose(sp_near["jsd_weighted_norm"], 0.035781080440619624, rel_tol=1e-12, abs_tol=0.0)
    assert math.isclose(sp_near["jsd_weighted_norm"], _ref_400d_jsd_norm([[1.0, 1.0], [2.1e-8, 0.0]]), rel_tol=1e-12, abs_tol=0.0)

    mat_close_rows = [[1.0, 1.0], [1.0, 1.0 + 1e-7]]
    sp_close = specialization_metrics(mat_close_rows)
    ref_close = _ref_400d_jsd_norm(mat_close_rows)
    assert sp_close["status"] == "ok" and ref_close > 0.0
    assert math.isclose(sp_close["jsd_weighted_norm"], ref_close, rel_tol=1e-12, abs_tol=0.0)

    # 4. Opus R32 P1-2 + Sol R32 P1-2 + Opus R32 P1-5: Stage-lock cleanup & CI workflow selector/strict-warnings check!
    lock_host = tmp_path / "r32_stage_lock_clean"
    st_lk = lock_host / ".staging_99999_aabbccdd"
    sh_lk = _clone_canonical_stage(st_lk, "R32_LK")
    cli_mod._publish_immutable_release(
        st_lk, lock_host, version="11.2.0", publication_mode="canonical_complete", expected_csv_shas=sh_lk
    )
    assert list(lock_host.glob(".lock_.staging_*.lock")) == []
    # Dead stage + its lock file are BOTH cleaned by `recover_release_mirror`!
    dead_st = lock_host / ".staging_88888_deadbeef"
    dead_st.mkdir()
    (lock_host / ".lock_.staging_88888_deadbeef.lock").write_bytes(b"0")
    cli_mod.recover_release_mirror(lock_host)
    assert not dead_st.exists() and list(lock_host.glob(".lock_.staging_*.lock")) == []

    ci_yml = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "and not archive_full_path_replays" in ci_yml
    assert "-W error" in ci_yml
    assert "test_round32" in ci_yml


def test_round33_p0_p1_py314_sqlite_close_pillar_a_independent_bounds_subnormal_column_jsd_and_orphan_stage_lock(
    tmp_path: Path,
):
    """Verify Round 33 P0/P1 remediations (Sol R33 P0-1..3, P1-1..2; Opus R33 P1-1..6):
    1. Pillar A Geo-Port preserves representable `sigma_geo_port == 5.0` when `sigma_geo_naive` overflows
       (`sw=[1e308]`, `so=[1e308, 1e-300*4]`, `k=5` -> `status="ok"`, `sigma_geo_port == 5.0`,
       `sigma_geo_naive is None`, `sigma_geo_naive_status == "numeric_overflow"`), and classifies true
       positive-estimand underflow (`1e-300 / 1e308` -> `status == "numeric_underflow"`, `sigma_geo_port is None`)
       and arithmetic overflow/underflow cleanly (`numeric_overflow` / `numeric_underflow`, never `nonpositive_value`).
    2. Pillar A `matched_arithmetic_ratio` per-draw bootstrap scaling recovers both finite CI endpoints
       (`[1.6667e-308, 1e100]`) on mixed-scale solo bank `[1e308, 1e-100, 1e-100, 1e-100, 1e-100]` with `sw=[1.0]`
       and `n_boot=10_000`.
    3. Pillar B `specialization_metrics` detects subnormal column mass under normal row maxima
       (`u = math.ulp(0.0)`, 3x9 matrix with `[1.0] + [u]*8` and two `[1.0] + [0.0]*8` rows) and returns exact
       `1.5e-323` for BOTH raw and normalized weighted (and uniform) JSD, plus accurate uniform JSD on nearly
       identical rows `[[1.0, 1.0], [1.0, 1.0 + 1e-7]]`.
    4. Orphan `.lock_.staging_*.lock` files whose stage directory is already absent (crash after promotion and
       before lock cleanup) are safely retired by `recover_release_mirror` under exclusive lock ownership while
       live owned locks remain untouched, and Report §6 documents lock retirement accurately.
    """
    from decimal import Decimal, localcontext
    import warnings
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.stats_util import matched_arithmetic_ratio, portfolio_geometric_ratio, specialization_metrics

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    # 1. Sol R33 P0-2 + Opus R33 P1-1/P1-2: Independent Geo-Port estimates + explicit overflow/underflow statuses!
    with warnings.catch_warnings(record=True) as cw_r33:
        warnings.simplefilter("always")
        gp_mix = portfolio_geometric_ratio(
            {"1": [1e308]}, {"1": [1e308, 1e-300, 1e-300, 1e-300, 1e-300]}, k=5, seeds=("1",)
        )
        assert gp_mix["status"] == "ok"
        assert gp_mix["sigma_geo_port"] is not None
        assert math.isclose(gp_mix["sigma_geo_port"], 5.0, rel_tol=1e-12, abs_tol=0.0)
        assert gp_mix["sigma_geo_naive"] is None
        assert gp_mix["sigma_geo_naive_status"] == "numeric_overflow"

        gp_under = portfolio_geometric_ratio({"1": [1e-300]}, {"1": [1e308] * 5}, k=5, seeds=("1",))
        assert gp_under["status"] == "numeric_underflow"
        assert gp_under["sigma_geo_port"] is None
        assert gp_under["shortfall_geo_port"] is None
        assert gp_under["sigma_geo_port_status"] == "numeric_underflow"
        assert gp_under["sigma_geo_naive"] is None
        assert gp_under["sigma_geo_naive_status"] == "numeric_underflow"

        ar_over = matched_arithmetic_ratio({"1": [1e308]}, {"1": [1e-300] * 5}, seeds=("1",), n_boot=100)
        assert ar_over["status"] == "numeric_overflow" and ar_over["ratio"] is None

        ar_under = matched_arithmetic_ratio({"1": [1e-300]}, {"1": [1e308] * 5}, seeds=("1",), n_boot=100)
        assert ar_under["status"] == "numeric_underflow" and ar_under["ratio"] is None

        # 2. Sol R33 P0-2: Per-draw bootstrap scaling recovers finite CI endpoints on mixed-scale solo bank,
        #    and independent order-statistic evaluation preserves finite CI bounds even when rare tail draws overflow!
        ar_mix = matched_arithmetic_ratio(
            {"1": [1.0]}, {"1": [1e308, 1e-100, 1e-100, 1e-100, 1e-100]}, seeds=("1",), n_boot=10_000
        )
        assert ar_mix["status"] == "ok"
        assert ar_mix["ratio"] is not None and math.isclose(ar_mix["ratio"], 5e-308, rel_tol=1e-12, abs_tol=0.0)
        assert ar_mix["ci_low"] is not None and ar_mix["ci_high"] is not None
        assert math.isclose(ar_mix["ci_low"], 1.0 / (0.6 * 1e308), rel_tol=1e-6, abs_tol=0.0)
        assert math.isclose(ar_mix["ci_high"], 1e100, rel_tol=1e-12, abs_tol=0.0)

        ar_tail_over = matched_arithmetic_ratio(
            {"1": [1e308]}, {"1": [2.0, 2.0, 2.0, 2.0, 0.5]}, seeds=("1",), n_boot=10_000
        )
        assert ar_tail_over["status"] == "ok"
        assert ar_tail_over["ci_low"] is not None and ar_tail_over["ci_high"] is not None
        assert math.isclose(ar_tail_over["ci_low"], 5e307, rel_tol=1e-12, abs_tol=0.0)
        assert ar_tail_over["ci_high"] < 1.2e308

        ar_half_over = matched_arithmetic_ratio(
            {"1": [1e10]}, {"1": [1e308, 1e-300, 1e-300, 1e-300, 1e-300]}, seeds=("1",), n_boot=10_000
        )
        assert ar_half_over["status"] == "ok"
        assert ar_half_over["ci_low"] is not None and math.isclose(ar_half_over["ci_low"], 1e10 / (0.6 * 1e308), rel_tol=1e-6, abs_tol=0.0)
        assert ar_half_over["ci_high"] is None
    assert cw_r33 == [], f"Unexpected warnings in Round 33 Pillar A tests: {[str(w.message) for w in cw_r33]}"

    # 3. Sol R33 P0-3 + Opus R33 P1-4: Subnormal column mass under normal row maxima + uniform JSD cancellation!
    u = math.ulp(0.0)
    mat_sub_col = [
        [1.0] + [u] * 8,
        [1.0] + [0.0] * 8,
        [1.0] + [0.0] * 8,
    ]
    sp_sc = specialization_metrics(mat_sub_col)
    expected_sub = 3.0 * u  # 1.4821969375237396e-323 (exact binary64 rounding of 1.5e-323)
    assert sp_sc["status"] == "ok"
    assert sp_sc["jsd_weighted_raw"] == expected_sub
    assert sp_sc["jsd_weighted_norm"] == expected_sub
    assert sp_sc["jsd_raw"] == expected_sub
    assert sp_sc["jsd_norm"] == expected_sub

    # Uniform JSD relative accuracy on nearly identical rows `[[1.0, 1.0], [1.0, 1.0 + 1e-7]]`!
    mat_close = [[1.0, 1.0], [1.0, 1.0 + 1e-7]]
    sp_cl = specialization_metrics(mat_close)
    with localcontext() as ctx:
        ctx.prec = 100
        p0 = [Decimal("0.5"), Decimal("0.5")]
        d1 = Decimal.from_float(1.0 + 1e-7)
        t1 = Decimal(1) + d1
        p1 = [Decimal(1) / t1, d1 / t1]
        m_u = [(p0[j] + p1[j]) / Decimal(2) for j in range(2)]
        jsd_u_ref = (
            sum(p0[j] * (p0[j].ln() - m_u[j].ln()) for j in range(2))
            + sum(p1[j] * (p1[j].ln() - m_u[j].ln()) for j in range(2))
        ) / Decimal(2)
        unif_norm_ref = float(jsd_u_ref / Decimal(2).ln())
    assert sp_cl["status"] == "ok" and unif_norm_ref > 0.0
    assert math.isclose(sp_cl["jsd_norm"], unif_norm_ref, rel_tol=1e-12, abs_tol=0.0)

    # 4. Sol R33 P1-1 + Opus R33 P1-5: Orphan `.lock_.staging_*.lock` retired safely when stage dir is absent,
    #    preserved when held by an active publisher, and accurately documented in Report §6!
    orphan_host = tmp_path / "r33_orphan_stage_lock"
    shutil.copytree(DOCS_V112_DIR, orphan_host)
    orphan_lock = orphan_host / ".lock_.staging_24680_11223344.lock"
    orphan_lock.write_bytes(b"0")
    live_orphan_lock = orphan_host / ".lock_.staging_99999_aabbccdd.lock"
    live_orphan_lock.write_bytes(b"0")
    assert orphan_lock.exists() and not (orphan_host / ".staging_24680_11223344").exists()
    assert live_orphan_lock.exists() and not (orphan_host / ".staging_99999_aabbccdd").exists()

    held_evt = threading.Event()
    release_evt = threading.Event()
    lock_err: list[Exception] = []

    def _hold_live_lock() -> None:
        try:
            with cli_mod.acquire_file_lock(live_orphan_lock, timeout_sec=10.0):
                held_evt.set()
                release_evt.wait(timeout=10.0)
        except Exception as exc:
            lock_err.append(exc)
            held_evt.set()

    t_hold = threading.Thread(target=_hold_live_lock)
    t_hold.start()
    try:
        assert held_evt.wait(timeout=10.0) and not lock_err
        cli_mod.recover_release_mirror(orphan_host)
        assert not orphan_lock.exists()
        assert live_orphan_lock.exists()
    finally:
        release_evt.set()
        t_hold.join(timeout=10.0)
    assert not lock_err
    cli_mod.recover_release_mirror(orphan_host)
    assert not live_orphan_lock.exists()
    assert cli_mod.verify_release_mirror(orphan_host, require_canonical=True)["ok"] is True

    rep_txt = (DOCS_V112_DIR / "v11.2-analysis-report.md").read_text(encoding="utf-8")
    assert "sentinels are registered and retired through a stable, never-unlinked `.stage_registry.lock` coordination lock" in rep_txt


def test_round34_p0_p1_exact_rational_pillar_a_stage_registry_lock_proportional_jsd_near_parity_geoport_and_missing_bars(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Gate 2 Round 34 regressions covering Sol R34 P0-1..2, Sol R34 P1-1..3, and Opus R34 P1-1..5:
    1. Pillar A `matched_arithmetic_ratio` exact-rational extreme-scale path:
       - Subnormal pooling `sw=[u], so=[3*u, 4*u]` returns exact `2/7` (`0.2857142857142857`) instead of `0.25`.
       - Out-of-range bounding order statistic with representable linear interpolation (`rng_seed=68`, `n_boot=10_000`,
         `sw=[2.8e307]` in both worlds, `so_1=[.1,.1,.1,2,2]`, `so_2=[.1,.1,.1,.5,.5]`) returns exact
         `ci_high == 1.5666666666666666e308`.
       - Unrepresentable point estimate (`sw=[1e308]`, `so=[.1,.1,.1,.1,2.0]`) still returns representable `ci_low`
         and explicit `ci_high_status == "numeric_overflow"`.
       - Per-seed underflow under `status == "ok"` emits `per_seed_ratios[s] is None`, `per_seed_status`, and
         omits incomplete `seed_min`/`seed_max`.
    2. Stage-sentinel coordination via `.stage_registry.lock` + live-stage classification during final recovery check:
       - Cooperating `_stage_owner_lock` contender is serialized against orphan retirement under `.stage_registry.lock`,
         never racing unlink, and POSIX branch unlinks sentinel BEFORE unlocking handle.
       - A cooperating publisher registering a new `.staging_*` AFTER recovery's initial scan and BEFORE final
         `verify_release_mirror` does NOT trigger a false `leftover_temp` failure, while an unowned `.staging_*`
         appearing right before final verification still fails closed.
    3. Pillar B `specialization_metrics` returns exact `0.0` for all 4 JSD metrics on exact proportional rows
       `[[84.0, 1.0795210693868056e-78], [420.0, 5.0 * 1.0795210693868056e-78]]`.
    4. Pillar A `portfolio_geometric_ratio` preserves exact adjacent-float contrast (`nextafter(1e300, inf)` vs `1e300`
       -> `1.0000000000000002`) and handles heterogeneous solo-bank sizes consistently (`mixed_subset_and_modeled_empirical_bank`).
    5. Diagnostic figures (`fig1_synergy_and_shortfall` Panel B and `fig5_channels_and_heterogeneity` Panel B)
       omit `None` bars and label them `"N/A"` instead of coercing missing values to `0.0`.
    """
    import warnings
    import matplotlib.pyplot as plt_mod
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.figures import fig1_synergy_and_shortfall, fig5_channels_and_heterogeneity
    from tools.v11_2.stats_util import matched_arithmetic_ratio, portfolio_geometric_ratio, specialization_metrics

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    # 1. Sol R34 P0-1 + Opus R34 P1-1/P1-2/P1-4: Exact-rational Pillar A extreme-scale pooling & bootstrap!
    u = math.ulp(0.0)
    with warnings.catch_warnings(record=True) as cw_r34:
        warnings.simplefilter("always")
        ar_sub = matched_arithmetic_ratio({"1": [u]}, {"1": [3.0 * u, 4.0 * u]}, seeds=("1",), n_boot=200)
        assert ar_sub["status"] == "ok"
        assert ar_sub["ratio"] == 2.0 / 7.0
        assert ar_sub["per_seed_ratios"]["1"] == 2.0 / 7.0

        ar_interp = matched_arithmetic_ratio(
            {"1": [2.8e307], "2": [2.8e307]},
            {"1": [0.1, 0.1, 0.1, 2.0, 2.0], "2": [0.1, 0.1, 0.1, 0.5, 0.5]},
            seeds=("1", "2"),
            n_boot=10_000,
            rng_seed=68,
        )
        assert ar_interp["status"] == "ok"
        assert ar_interp["ci_high"] == 1.5666666666666666e308
        assert ar_interp["ci_low"] is not None and math.isfinite(ar_interp["ci_low"]) and ar_interp["ci_low"] > 0.0

        ar_unrep_pt = matched_arithmetic_ratio(
            {"1": [1e308]},
            {"1": [0.1, 0.1, 0.1, 0.1, 2.0]},
            seeds=("1",),
            n_boot=10_000,
            rng_seed=20261102,
        )
        assert ar_unrep_pt["status"] == "numeric_overflow"
        assert ar_unrep_pt["ratio"] is None
        assert ar_unrep_pt["ci_low"] is not None and math.isfinite(ar_unrep_pt["ci_low"]) and ar_unrep_pt["ci_low"] > 0.0
        assert ar_unrep_pt["ci_high"] is None and ar_unrep_pt.get("ci_high_status") == "numeric_overflow"

        ar_seed_under = matched_arithmetic_ratio(
            {"1": [1.0], "2": [1e-300]},
            {"1": [1.0], "2": [1e308]},
            seeds=("1", "2"),
            n_boot=100,
        )
        assert ar_seed_under["status"] == "ok"
        assert ar_seed_under["per_seed_ratios"]["1"] == 1.0
        assert ar_seed_under["per_seed_ratios"]["2"] is None
        assert ar_seed_under.get("per_seed_status", {}).get("2") == "numeric_underflow"
        assert ar_seed_under["seed_min"] is None and ar_seed_under["seed_max"] is None

        # 4. Sol R34 P1-2 + Opus R34 P1-3: Adjacent-float Geo-Port contrast & heterogeneous solo bank sizes!
        x0 = 1e300
        x1 = math.nextafter(x0, math.inf)
        gp_adj = portfolio_geometric_ratio({"1": [x1]}, {"1": [x0]}, k=1, seeds=("1",))
        assert gp_adj["status"] == "ok"
        assert gp_adj["sigma_geo_port"] == math.nextafter(1.0, math.inf)
        assert gp_adj["sigma_geo_naive"] == math.nextafter(1.0, math.inf)

        gp_mixed = portfolio_geometric_ratio(
            {"1": [100.0], "2": [100.0]},
            {"1": [90.0, 95.0, 100.0, 105.0, 110.0], "2": [80.0, 100.0, 120.0]},
            k=4,
            seeds=("1", "2"),
        )
        assert gp_mixed["status"] == "ok"
        assert gp_mixed["comparator_mode"] == "mixed_subset_and_modeled_empirical_bank"
        assert gp_mixed["evaluation_method"] == "mixed_subset_and_multinomial_empirical_bank"
        assert gp_mixed["across_bank_delta_method_log_bias_plugin"] is not None
    assert cw_r34 == [], f"Unexpected warnings in Round 34 Pillar A tests: {[str(w.message) for w in cw_r34]}"

    # 3. Sol R34 P1-1: Exact zero JSD for exact proportional rows!
    y_tiny = 1.0795210693868056e-78
    sp_prop = specialization_metrics([[84.0, y_tiny], [420.0, 5.0 * y_tiny]])
    assert sp_prop["status"] == "ok"
    assert sp_prop["jsd_raw"] == 0.0
    assert sp_prop["jsd_norm"] == 0.0
    assert sp_prop["jsd_weighted_raw"] == 0.0
    assert sp_prop["jsd_weighted_norm"] == 0.0

    # 2a. Sol R34 P0-2 (Interleaving A): Cooperating `_stage_owner_lock` contender is serialized against orphan
    #     retirement via `.stage_registry.lock`, and POSIX branch unlinks sentinel BEFORE unlocking handle!
    host_race = tmp_path / "r34_stage_registry_race"
    shutil.copytree(DOCS_V112_DIR, host_race)
    race_stage_name = ".staging_77777_deadbeef"
    race_stage_dir = host_race / race_stage_name
    race_orphan_lock = cli_mod._stage_lock_path(host_race, race_stage_name)
    race_orphan_lock.write_bytes(b"0")

    events_order: list[str] = []
    retire_entered = threading.Event()
    allow_retire_finish = threading.Event()
    orig_retire = cli_mod._retire_sentinel_handle_under_registry_lock

    def _traced_retire(lock_p, stage_dir, fh, locked, *, retire_if_stage_absent):
        if lock_p.name == race_orphan_lock.name and retire_if_stage_absent:
            events_order.append("retire_enter")
            retire_entered.set()
            allow_retire_finish.wait(timeout=10.0)
            orig_retire(lock_p, stage_dir, fh, locked, retire_if_stage_absent=retire_if_stage_absent)
            events_order.append("retire_done")
            return
        return orig_retire(lock_p, stage_dir, fh, locked, retire_if_stage_absent=retire_if_stage_absent)

    monkeypatch.setattr(cli_mod, "_retire_sentinel_handle_under_registry_lock", _traced_retire)
    rec_err: list[Exception] = []
    pub_err: list[Exception] = []

    def _run_rec() -> None:
        try:
            cli_mod.recover_release_mirror(host_race)
        except Exception as exc:
            rec_err.append(exc)

    def _run_contender() -> None:
        try:
            assert retire_entered.wait(timeout=10.0)
            # Release retirement shortly after contender begins waiting on `.stage_registry.lock`:
            threading.Timer(0.08, allow_retire_finish.set).start()
            with cli_mod._stage_owner_lock(race_stage_dir, host_race, timeout_sec=10.0):
                events_order.append("contender_acquired")
                assert race_orphan_lock.exists()
        except Exception as exc:
            pub_err.append(exc)
            allow_retire_finish.set()

    t_rec = threading.Thread(target=_run_rec)
    t_pub = threading.Thread(target=_run_contender)
    t_rec.start()
    t_pub.start()
    t_rec.join(timeout=15.0)
    t_pub.join(timeout=15.0)
    monkeypatch.undo()
    assert not rec_err, f"Recovery failed under sentinel retirement contention: {rec_err}"
    assert not pub_err, f"Contender failed under sentinel retirement contention: {pub_err}"
    assert events_order == [
        "retire_enter",
        "retire_done",
        "contender_acquired",
        "retire_enter",
        "retire_done",
    ]
    assert not race_orphan_lock.exists()  # Contender retired its own sentinel cleanly on exit!

    # Directly verify POSIX branch ordering: `unlink` executes BEFORE `_os_unlock_handle`!
    posix_order: list[str] = []
    fake_lock = tmp_path / ".lock_.staging_posix_probe.lock"
    fake_lock.write_bytes(b"0")
    fake_stage = tmp_path / ".staging_posix_probe"
    orig_unlink = Path.unlink

    class _DummyFH:
        def close(self) -> None:
            posix_order.append("close")

    def _fake_unlink(self_p: Path, missing_ok: bool = False) -> None:
        if self_p == fake_lock:
            posix_order.append("unlink")
        return orig_unlink(self_p, missing_ok=missing_ok)

    monkeypatch.setattr(cli_mod.os, "name", "posix")
    monkeypatch.setattr(cli_mod, "_os_unlock_handle", lambda _fh: posix_order.append("unlock"))
    monkeypatch.setattr(Path, "unlink", _fake_unlink)
    cli_mod._retire_sentinel_handle_under_registry_lock(
        fake_lock, fake_stage, _DummyFH(), True, retire_if_stage_absent=True
    )
    monkeypatch.undo()
    assert posix_order == ["unlink", "unlock", "close"]
    assert not fake_lock.exists()

    # 2b. Sol R34 P0-2 (Interleaving B): New cooperating publisher creates & owns `.staging_late_live` AFTER
    #     recovery's scan and BEFORE final `verify_release_mirror` -> succeeds; unowned `.staging_late_dead` -> fails!
    host_late = tmp_path / "r34_late_stage_live"
    shutil.copytree(DOCS_V112_DIR, host_late)
    late_stage = host_late / ".staging_late_live_999"
    late_ready = threading.Event()
    late_release = threading.Event()
    late_err: list[Exception] = []

    def _late_publisher() -> None:
        try:
            with cli_mod._stage_owner_lock(late_stage, host_late, timeout_sec=10.0):
                late_stage.mkdir(exist_ok=False)
                late_ready.set()
                late_release.wait(timeout=10.0)
                shutil.rmtree(late_stage, ignore_errors=True)
        except Exception as exc:
            late_err.append(exc)
            late_ready.set()

    orig_verify = cli_mod.verify_release_mirror
    t_late_holder: list[threading.Thread] = []

    def _inject_late_stage(*args, **kwargs):
        if args and Path(args[0]) == host_late and not t_late_holder:
            t_l = threading.Thread(target=_late_publisher)
            t_late_holder.append(t_l)
            t_l.start()
            assert late_ready.wait(timeout=10.0) and not late_err
        return orig_verify(*args, **kwargs)

    monkeypatch.setattr(cli_mod, "verify_release_mirror", _inject_late_stage)
    try:
        cli_mod.recover_release_mirror(host_late)
    finally:
        late_release.set()
        for t_l in t_late_holder:
            t_l.join(timeout=10.0)
        monkeypatch.undo()
    assert not late_err
    assert not late_stage.exists()
    assert cli_mod.verify_release_mirror(host_late, require_canonical=True)["ok"] is True

    # Conversely, an UNOWNED `.staging_late_dead` created right before final verification MUST still fail closed!
    host_late_dead = tmp_path / "r34_late_stage_dead"
    shutil.copytree(DOCS_V112_DIR, host_late_dead)
    injected_dead = {"done": False}

    def _inject_dead_stage(*args, **kwargs):
        if args and Path(args[0]) == host_late_dead and not injected_dead["done"]:
            injected_dead["done"] = True
            (host_late_dead / ".staging_late_dead_999").mkdir()
        return orig_verify(*args, **kwargs)

    monkeypatch.setattr(cli_mod, "verify_release_mirror", _inject_dead_stage)
    try:
        with pytest.raises(RuntimeError, match="leftover_temp:.staging_late_dead_999"):
            cli_mod.recover_release_mirror(host_late_dead)
    finally:
        monkeypatch.undo()

    # 5. Sol R34 P1-3: Figure 1B & Figure 5B omit `None` bars and annotate `"N/A"` instead of plotting `0.0`!
    res_fig_probe = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    for cell in res_fig_probe["pillar_a"]["two_world_matched_cells"]:
        if cell["n"] == 5:
            cell["ex_great_house_scenario"]["ratio"] = None
            break
    first_het_model = next(iter(res_fig_probe["pillar_c"]["c3_heterogeneity"]["summary_by_model"]))
    res_fig_probe["pillar_c"]["c3_heterogeneity"]["summary_by_model"][first_het_model]["private_gini_range_norm_mean"] = None

    fig_dir_r34 = tmp_path / "r34_missing_bars_figs"
    fig_dir_r34.mkdir()
    captured_r34_figs: list[Any] = []
    orig_plt_close = plt_mod.close

    def _capture_r34_close(fig=None):
        if fig is not None:
            captured_r34_figs.append(fig)
        return orig_plt_close(fig)

    monkeypatch.setattr(plt_mod, "close", _capture_r34_close)
    try:
        fig1_synergy_and_shortfall(res_fig_probe, fig_dir_r34)
        fig5_channels_and_heterogeneity(res_fig_probe, fig_dir_r34)
    finally:
        monkeypatch.undo()
    assert len(captured_r34_figs) == 2
    ax1_b = captured_r34_figs[0].axes[1]
    assert any(t.get_text() == "N/A" for t in ax1_b.texts)
    # Ex-Great-House container should have 4 bars (1 omitted), not 5 with a fake 0.0!
    ex_gh_containers = [c for c in ax1_b.containers if c.get_label() == "Ex-Great-House"]
    assert len(ex_gh_containers) == 1 and len(ex_gh_containers[0]) == 4

    ax5_b = captured_r34_figs[1].axes[1]
    assert any(t.get_text() == "N/A" for t in ax5_b.texts)
    priv_containers = [c for c in ax5_b.containers if c.get_label() == "Private Holdings Gini (seat_wealth)"]
    n_models_fig5 = len(res_fig_probe["pillar_c"]["c3_heterogeneity"]["summary_by_model"])
    assert len(priv_containers) == 1 and len(priv_containers[0]) == n_models_fig5 - 1

    # Verify Report §6 accurately documents `.stage_registry.lock` serialization & live verification classification!
    rep_txt_r34 = (DOCS_V112_DIR / "v11.2-analysis-report.md").read_text(encoding="utf-8")
    assert ".stage_registry.lock" in rep_txt_r34
    assert "classifies live concurrent `.staging_*` directories at final verification" in rep_txt_r34


def _mp_r35_stage_owner_worker(
    host_str: str,
    stage_name: str,
    ready_file_str: str,
    release_file_str: str,
    err_file_str: str,
) -> None:
    """Separate-process worker exercising real cross-process `.stage_registry.lock` & sentinel ownership (Opus R35 P1-5)."""
    from tools.v11_2 import cli as cli_mod

    host = Path(host_str)
    stage_dir = host / stage_name
    ready_f = Path(ready_file_str)
    release_f = Path(release_file_str)
    err_f = Path(err_file_str)
    try:
        with cli_mod._stage_owner_lock(stage_dir, host, timeout_sec=15.0):
            stage_dir.mkdir(exist_ok=False)
            ready_f.write_text("ready", encoding="utf-8")
            deadline = time.monotonic() + 15.0
            while not release_f.exists() and time.monotonic() < deadline:
                time.sleep(0.02)
            shutil.rmtree(stage_dir, ignore_errors=True)
    except Exception as exc:
        err_f.write_text(f"{type(exc).__name__}: {exc}", encoding="utf-8")
        ready_f.write_text("err", encoding="utf-8")


def test_round35_p0_p1_geoport_boundaries_variance_stage_retirement_interleaving_fig1c_incomplete_and_mp_registry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Gate 2 Round 35 regressions covering Sol R35 P0-1..3, Sol R35 P1-1..3, and Opus R35 P1-1..8:
    1. Geo-Port binary64 representability boundaries & dispersed-bank near-parity contrasts:
       - `k=2`, `sw=[sys.float_info.max]`, `so=[nextafter(1.0, 0.0)]*5` -> exact `2^1024` overflows (`None`, `numeric_overflow`).
       - `k=2`, `sw=[math.ulp(0.0)]`, `so=[nextafter(2.0, 0.0)]*5` -> exact ratio > `2^-1075` rounds up to `math.ulp(0.0)` (`5e-324`, `ok`).
       - `k=5`, `so=[100000, 140000, 120000, 120000, 120000]`, `sw=[nextafter(120000.0, inf)]` -> exact `1.0000000000000002`.
       - Dispersed non-deterministic `k=2` near-parity contrast preserves adjacent-float resolution via Decimal evaluation.
       - Near-degenerate variance/CV^2 `[1e100, nextafter(1e100, 0.0)]` at `k=4` returns exact `2.3587265155134633e167`.
    2. Recovery final verification resolves stage presence AND ownership atomically under `.stage_registry.lock`:
       - Real final `verify_release_mirror` observes an owned `.staging_*`, owner then removes the directory and
         retires its sentinel via real `_stage_owner_lock` BEFORE recovery classifies the mismatch -> recovery SUCCEEDS!
       - Cross-process (`multiprocessing` spawn) owner holding `.staging_*` + `.stage_registry.lock` serialization works
         end-to-end across processes, while present unowned `.staging_*` still fails closed.
    3. Figure 1C incomplete diagnostic path (omitting `astra-castle-01`, yielding `raw_ratio=None` &
       `bot_pooled_two_seed_ratio=None`) renders cleanly with `"N/A"` and retains all 10 rows; Figure 1A plots the
       Astra N=20 seed-1 conditional 95% interval on the hollow singleton marker; Figure 3A handles `m_star=None`.
    4. Guard-exit seed diagnostics, explicit CI endpoint statuses (`no_bootstrap_draws`, `incomplete_or_nonfinite_bank`),
       `render_report` independent CI endpoint rendering & mixed Geo-Port mode marker, and `acquire_file_lock` in-process timeout.
    """
    import multiprocessing as mp
    import sys
    import warnings
    import matplotlib.pyplot as plt_mod
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2.figures import (
        fig1_synergy_and_shortfall,
        fig3_coasean_hurdle_and_mechanisms,
        generate_all_figures,
    )
    from tools.v11_2.pillar_a import compute_pillar_a
    from tools.v11_2.provenance import acquire_file_lock
    from tools.v11_2.report import render_report
    from tools.v11_2.stats_util import matched_arithmetic_ratio, portfolio_geometric_ratio

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    u = math.ulp(0.0)
    with warnings.catch_warnings(record=True) as cw_r35:
        warnings.simplefilter("always")
        # 1a. Exact 2^1024 binary64 overflow boundary MUST fail closed as numeric_overflow!
        gp_ov = portfolio_geometric_ratio(
            {"1": [sys.float_info.max]},
            {"1": [math.nextafter(1.0, 0.0)] * 5},
            k=2,
            seeds=("1",),
        )
        assert gp_ov["status"] == "numeric_overflow"
        assert gp_ov["sigma_geo_port"] is None
        assert gp_ov.get("sigma_geo_port_status") == "numeric_overflow"
        assert gp_ov["sigma_geo_naive"] is None
        assert gp_ov.get("sigma_geo_naive_status") == "numeric_overflow"

        # 1b. Exact > 2^-1075 subnormal boundary MUST round up to math.ulp(0.0) (5e-324) with status == "ok"!
        gp_sub_ok = portfolio_geometric_ratio(
            {"1": [u]},
            {"1": [math.nextafter(2.0, 0.0)] * 5},
            k=2,
            seeds=("1",),
        )
        assert gp_sub_ok["status"] == "ok"
        assert gp_sub_ok["sigma_geo_port"] == u
        assert gp_sub_ok["sigma_geo_naive"] == u

        # 1c. Dispersed 5-solo bank at ordinary scale (`k=5`): exact 1.0000000000000002 (NOT 1.0)!
        gp_disp = portfolio_geometric_ratio(
            {"1": [math.nextafter(120000.0, math.inf)]},
            {"1": [100000.0, 140000.0, 120000.0, 120000.0, 120000.0]},
            k=5,
            seeds=("1",),
        )
        assert gp_disp["status"] == "ok"
        assert gp_disp["sigma_geo_port"] == math.nextafter(1.0, math.inf)

        # 1d. Non-deterministic dispersed `k=2` bank near parity: exact Decimal subset evaluation!
        so_disp = [100000.0, 140000.0, 120000.0, 120000.0, 120000.0]
        gp_k2_base = portfolio_geometric_ratio({"1": [120000.0]}, {"1": so_disp}, k=2, seeds=("1",))
        sw_near_k2 = 120000.0 / gp_k2_base["sigma_geo_port"]
        gp_k2_hi = portfolio_geometric_ratio(
            {"1": [math.nextafter(sw_near_k2, math.inf)]}, {"1": so_disp}, k=2, seeds=("1",)
        )
        gp_k2_lo = portfolio_geometric_ratio({"1": [sw_near_k2]}, {"1": so_disp}, k=2, seeds=("1",))
        assert gp_k2_hi["status"] == "ok" and gp_k2_lo["status"] == "ok"
        assert gp_k2_hi["sigma_geo_port"] > gp_k2_lo["sigma_geo_port"]

        # 1e. Sol R35 P1-2: Centered exact moments on `[1e100, nextafter(1e100, 0.0)]`, `k=4`!
        gp_var = portfolio_geometric_ratio(
            {"1": [1e100]},
            {"1": [1e100, math.nextafter(1e100, 0.0)]},
            k=4,
            seeds=("1",),
        )
        assert gp_var["status"] == "ok"
        assert math.isclose(
            gp_var["realized_bank_conditional_var"]["1"],
            2.3587265155134633e167,
            rel_tol=1e-15,
            abs_tol=0.0,
        )

        # 4a. Sol R35 P1-1 + Opus R35 P1-4: Incomplete-bank guard preserves exact 2/7 on valid seed 1 & emits CI statuses!
        ar_inc = matched_arithmetic_ratio(
            {"1": [u], "2": []},
            {"1": [3.0 * u, 4.0 * u], "2": [1.0]},
            seeds=("1", "2"),
            n_boot=100,
        )
        assert ar_inc["status"] == "incomplete_or_nonfinite_bank"
        assert ar_inc["per_seed_ratios"]["1"] == 2.0 / 7.0
        assert ar_inc["per_seed_status"]["1"] == "ok"
        assert ar_inc["per_seed_status"]["2"] == "incomplete_or_nonfinite_bank"
        assert ar_inc["matched_seeds"] == ["1"]
        assert ar_inc["ci_low_status"] == "incomplete_or_nonfinite_bank"
        assert ar_inc["ci_high_status"] == "incomplete_or_nonfinite_bank"

        # Underflowing valid seed in incomplete branch MUST NOT appear as 0.0 in matched_seeds!
        ar_inc_u = matched_arithmetic_ratio(
            {"1": [1e-300], "2": []},
            {"1": [1e308], "2": [1.0]},
            seeds=("1", "2"),
            n_boot=100,
        )
        assert ar_inc_u["per_seed_ratios"]["1"] is None
        assert ar_inc_u["per_seed_status"]["1"] == "numeric_underflow"
        assert ar_inc_u["matched_seeds"] == []

        # Disabled bootstrap (`n_boot=0`) emits explicit `no_bootstrap_draws` endpoint statuses!
        ar_noboot = matched_arithmetic_ratio({"1": [100.0]}, {"1": [200.0]}, seeds=("1",), n_boot=0)
        assert ar_noboot["status"] == "ok" and ar_noboot["ratio"] == 0.5
        assert ar_noboot["ci_low"] is None and ar_noboot["ci_high"] is None
        assert ar_noboot.get("ci_low_status") == "no_bootstrap_draws"
        assert ar_noboot.get("ci_high_status") == "no_bootstrap_draws"
    assert cw_r35 == [], f"Unexpected warnings in Round 35 Pillar A tests: {[str(w.message) for w in cw_r35]}"

    # 2a. Sol R35 P0-2: Real final `verify_release_mirror` observes an owned `.staging_*`, owner removes directory
    #     and retires sentinel via real `_stage_owner_lock` BEFORE recovery classifies mismatch -> recovery SUCCEEDS!
    host_ret = tmp_path / "r35_retired_after_verify"
    shutil.copytree(DOCS_V112_DIR, host_ret)
    ret_stage = host_ret / ".staging_r35_retiring_live"
    ret_ready = threading.Event()
    ret_release = threading.Event()
    ret_done = threading.Event()
    ret_err: list[Exception] = []

    def _retiring_owner() -> None:
        try:
            with cli_mod._stage_owner_lock(ret_stage, host_ret, timeout_sec=10.0):
                ret_stage.mkdir(exist_ok=False)
                ret_ready.set()
                ret_release.wait(timeout=10.0)
                shutil.rmtree(ret_stage, ignore_errors=True)
        except Exception as exc:
            ret_err.append(exc)
            ret_ready.set()
        finally:
            ret_done.set()

    orig_verify_r35 = cli_mod.verify_release_mirror
    owner_t_list: list[threading.Thread] = []

    def _verify_then_retire(*args, **kwargs):
        if args and Path(args[0]) == host_ret and not owner_t_list:
            t_o = threading.Thread(target=_retiring_owner)
            owner_t_list.append(t_o)
            t_o.start()
            assert ret_ready.wait(timeout=10.0) and not ret_err
            res_v = orig_verify_r35(*args, **kwargs)
            assert f"leftover_temp:{ret_stage.name}" in res_v["mismatches"]
            # Owner retires stage directory AND sentinel cleanly BEFORE recovery classifies `res_v["mismatches"]`!
            ret_release.set()
            assert ret_done.wait(timeout=10.0) and not ret_err
            assert not ret_stage.exists()
            assert not cli_mod._stage_lock_path(host_ret, ret_stage.name).exists()
            return res_v
        return orig_verify_r35(*args, **kwargs)

    monkeypatch.setattr(cli_mod, "verify_release_mirror", _verify_then_retire)
    try:
        cli_mod.recover_release_mirror(host_ret)
    finally:
        ret_release.set()
        for t_o in owner_t_list:
            t_o.join(timeout=10.0)
        monkeypatch.undo()
    assert not ret_err
    assert cli_mod.verify_release_mirror(host_ret, require_canonical=True)["ok"] is True

    # 2b. Opus R35 P1-5: Real cross-process (`spawn`) `.stage_registry.lock` & sentinel ownership test!
    host_mp = tmp_path / "r35_mp_stage_owner"
    shutil.copytree(DOCS_V112_DIR, host_mp)
    mp_stage_name = ".staging_r35_mp_child"
    mp_ready = tmp_path / "mp_r35_ready.txt"
    mp_release = tmp_path / "mp_r35_release.txt"
    mp_err = tmp_path / "mp_r35_err.txt"
    ctx_mp = mp.get_context("spawn")
    proc = ctx_mp.Process(
        target=_mp_r35_stage_owner_worker,
        args=(str(host_mp), mp_stage_name, str(mp_ready), str(mp_release), str(mp_err)),
    )
    proc.start()
    try:
        deadline_mp = time.monotonic() + 20.0
        while not mp_ready.exists() and time.monotonic() < deadline_mp:
            time.sleep(0.05)
        assert mp_ready.exists() and mp_ready.read_text(encoding="utf-8") == "ready", (
            f"Child worker failed: {mp_err.read_text(encoding='utf-8') if mp_err.exists() else 'timeout'}"
        )
        # Recovery in parent process MUST preserve child process's owned `.staging_*` and succeed!
        cli_mod.recover_release_mirror(host_mp)
        assert (host_mp / mp_stage_name).exists()
        assert cli_mod._classify_residual_stage_under_registry_lock(host_mp, mp_stage_name) == "actively_owned"
    finally:
        mp_release.write_text("go", encoding="utf-8")
        proc.join(timeout=20.0)
    assert proc.exitcode == 0 and not mp_err.exists()
    assert not (host_mp / mp_stage_name).exists()
    assert not cli_mod._stage_lock_path(host_mp, mp_stage_name).exists()
    assert cli_mod.verify_release_mirror(host_mp, require_canonical=True)["ok"] is True

    # 4b. Opus R35 P1-8: `acquire_file_lock` respects `timeout_sec` for in-process thread contention!
    tlock_path = tmp_path / "r35_inproc_timeout.lock"
    t_held = threading.Event()
    t_rel = threading.Event()

    def _hold_inproc() -> None:
        with acquire_file_lock(tlock_path, timeout_sec=5.0):
            t_held.set()
            t_rel.wait(timeout=5.0)

    t_ip = threading.Thread(target=_hold_inproc)
    t_ip.start()
    try:
        assert t_held.wait(timeout=5.0)
        with pytest.raises(TimeoutError, match="in-process lock"):
            with acquire_file_lock(tlock_path, timeout_sec=0.05):
                pass
    finally:
        t_rel.set()
        t_ip.join(timeout=5.0)

    # 3. Sol R35 P0-3 + Sol R35 P1-3: Incomplete diagnostic publication path (omitting `astra-castle-01`) renders
    #    Figure 1C cleanly with "N/A", plots Astra N=20 seed-1 CI interval on Figure 1A, and renders Figure 3A cleanly!
    res_inc = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    tel_cache = DOCS_V112_DIR / "run_telemetry_cache.json"
    ctrl_cache = DOCS_V112_DIR / "steward_castle_cache.json"
    if tel_cache.exists():
        # Full real Pillar A recomputation with `astra-castle-01` omitted when local telemetry cache exists!
        tel_raw = json.loads(tel_cache.read_text(encoding="utf-8"))
        runs_minus_astra = [
            entry["data"]
            for rn, entry in sorted(tel_raw["runs"].items())
            if rn != "astra-castle-01"
        ]
        res_inc["pillar_a"] = compute_pillar_a(runs_minus_astra, res_inc["controls"])
    else:
        # Archive-free CI equivalent: replicate exact missing `astra-castle-01` schema!
        for pair in res_inc["pillar_a"]["paired_5x_solo_vs_shared_n5"]:
            if pair["model"] == "gpt-6.2-astra@medium" and str(pair["seed"]) == "1":
                pair["raw_ratio"] = None
                pair["bot_pooled_two_seed_ratio"] = None
        for cell in res_inc["pillar_a"]["two_world_matched_cells"]:
            if cell["model"] == "gpt-6.2-astra@medium" and cell["n"] == 5:
                cell["raw_matched_primary"]["ratio"] = None
                cell["raw_matched_primary"]["ci_low"] = None
                cell["raw_matched_primary"]["ci_high"] = None
    for h_row in res_inc["pillar_b"]["coasean_hurdles_two_world"]:
        if h_row["model"] == "gpt-6.2-astra@medium" and h_row["n"] == 5:
            h_row["raw_primary"]["m_star"] = None

    # Confirm Astra seed-1 pair indeed has None ratios before rendering:
    astra_s1_pair = next(
        p for p in res_inc["pillar_a"]["paired_5x_solo_vs_shared_n5"]
        if p["model"] == "gpt-6.2-astra@medium" and str(p["seed"]) == "1"
    )
    assert astra_s1_pair["raw_ratio"] is None and astra_s1_pair["bot_pooled_two_seed_ratio"] is None

    fig_dir_r35 = tmp_path / "r35_incomplete_diag_figs"
    fig_dir_r35.mkdir()
    captured_r35_figs: list[Any] = []
    orig_plt_close_r35 = plt_mod.close

    def _capture_r35_close(fig=None):
        if fig is not None:
            captured_r35_figs.append(fig)
        return orig_plt_close_r35(fig)

    monkeypatch.setattr(plt_mod, "close", _capture_r35_close)
    try:
        out_all_inc = generate_all_figures(res_inc, fig_dir_r35)
    finally:
        monkeypatch.undo()
    assert len(out_all_inc) == 6
    ax1_a_inc = captured_r35_figs[0].axes[0]
    ax1_c_inc = captured_r35_figs[0].axes[2]
    # Panel C retains all 10 y-tick rows, plots 9 bars (omitting Astra s1), and renders "N/A":
    assert len(ax1_c_inc.get_yticks()) == 10
    assert any(t.get_text() == "N/A" for t in ax1_c_inc.texts)
    assert len(ax1_c_inc.containers[0]) == 9
    # Panel A plots the dashed vertical CI interval on Astra's N=20 singleton marker (x=20)!
    assert any(
        len(ln.get_xdata()) == 2
        and float(ln.get_xdata()[0]) == 20.0
        and float(ln.get_xdata()[1]) == 20.0
        and ln.get_linestyle() == "--"
        for ln in ax1_a_inc.lines
    )

    # 4c. Opus R35 P1-1 & P1-2: `render_report` preserves finite `ci_high` when `ci_low is None`, emits status
    #     diagnostics footnote, and marks `mixed_subset_and_modeled_empirical_bank` with `*`!
    res_rep_probe = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    c0 = res_rep_probe["pillar_a"]["two_world_matched_cells"][0]
    c0["raw_matched_primary"]["ci_low"] = None
    c0["raw_matched_primary"]["ci_low_status"] = "numeric_underflow"
    c0["raw_matched_primary"]["ci_high"] = 0.876
    c0["geometric_portfolio"]["comparator_mode"] = "mixed_subset_and_modeled_empirical_bank"
    md_probe = render_report(res_rep_probe)
    assert "[—, 0.876]" in md_probe
    assert "ci_low=numeric_underflow" in md_probe
    assert f"`{c0['geometric_portfolio']['sigma_geo_port']:.3f}*`" in md_probe


def _mp_r36_registry_lock_holder(
    host_str: str,
    ready_file_str: str,
    release_file_str: str,
    err_file_str: str,
) -> None:
    """Separate-process worker that holds `_stage_registry_lock` while signaling readiness (Sol R36 P1-3)."""
    from tools.v11_2 import cli as cli_mod

    host = Path(host_str)
    ready_f = Path(ready_file_str)
    release_f = Path(release_file_str)
    err_f = Path(err_file_str)
    try:
        with cli_mod._stage_registry_lock(host, timeout_sec=15.0):
            ready_f.write_text("ready", encoding="utf-8")
            deadline = time.monotonic() + 15.0
            while not release_f.exists() and time.monotonic() < deadline:
                time.sleep(0.02)
    except Exception as exc:
        err_f.write_text(f"{type(exc).__name__}: {exc}", encoding="utf-8")
        ready_f.write_text("err", encoding="utf-8")


def test_round36_p0_p1_geoport_exact_tie_cutoffs_incomplete_diagnostic_staging_seed_int_parity_mixed_report_and_mp_registry_contention(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Gate 2 Round 36 regressions covering Sol R36 P0-1..2, Sol R36 P1-1..3, and Opus R36 P1-1..8:
    1. Exact binary64 tie cutoffs for subset, naive, and small/large multinomial Geo-Port (immediately below,
       at, and immediately above both overflow `2^1024 - 2^970` and underflow `2^-1075` cutoffs), plus
       `numeric_boundary_indeterminate` fail-closed classification at `prec=120`, `k < 1` validation, and
       `realized_bank_conditional_var_status` emission when dimensional conditional variance overflows.
    2. Real `astra-castle-01` omission flowing end-to-end through `compute_pillar_a` -> `export_csv_tables` ->
       `generate_all_figures` (Figure 1 dynamic `23` subtitle + `NaN` gap break in Figure 1A) -> `write_report` ->
       `_publish_immutable_release(..., publication_mode="diagnostic_incomplete")` -> `verify_release_mirror`,
       plus distinct mixed-mode `N=2` report narration & dynamic method label.
    3. Exact `>= 2^53` integer parity across complete & guard-exit `matched_arithmetic_ratio` paths plus
       `no_matched_seeds` CI endpoint statuses on empty seed requests.
    4. Real cross-process (`spawn`) contention on `_stage_registry_lock` (timeout while held, acquisition after
       release) plus immediate propagation of non-contention `OSError(errno.EIO)` in `acquire_file_lock`.
    """
    import errno
    import multiprocessing as mp
    import sys
    import warnings
    from decimal import Decimal, localcontext
    import matplotlib.pyplot as plt_mod
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2 import stats_util as su_mod
    from tools.v11_2.figures import generate_all_figures
    from tools.v11_2.pillar_a import compute_pillar_a
    from tools.v11_2.provenance import acquire_file_lock
    from tools.v11_2.report import render_report, write_report
    from tools.v11_2.stats_util import matched_arithmetic_ratio, portfolio_geometric_ratio

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    u = math.ulp(0.0)
    sw_half_ov = [float((2**53 - 1) * (2**970)), float(2**1023)]  # Exact mean = (2^1024 - 2^970) / 2!

    with warnings.catch_warnings(record=True) as cw_r36:
        warnings.simplefilter("always")

        # 1a. Exact subset underflow tie (`k=2`, 10 subset means: 6x 0.5 & 4x 16 -> exact comparator 2 -> exact 2^-1075)!
        gp_sub_un_at = portfolio_geometric_ratio({"1": [u]}, {"1": [0.5, 0.5, 0.5, 0.5, 31.5]}, k=2, seeds=("1",))
        assert gp_sub_un_at["status"] == "numeric_underflow"
        assert gp_sub_un_at["sigma_geo_port"] is None
        assert gp_sub_un_at.get("sigma_geo_port_status") == "numeric_underflow"
        assert gp_sub_un_at["sigma_geo_naive"] is not None and gp_sub_un_at["sigma_geo_naive"] > 0.0
        assert "sigma_geo_naive_status" not in gp_sub_un_at

        gp_sub_un_above = portfolio_geometric_ratio(
            {"1": [u]}, {"1": [0.5, 0.5, 0.5, math.nextafter(0.5, 0.0), 31.5]}, k=2, seeds=("1",)
        )
        assert gp_sub_un_above["status"] == "ok" and gp_sub_un_above["sigma_geo_port"] == u

        gp_sub_un_below = portfolio_geometric_ratio(
            {"1": [u]}, {"1": [0.5, 0.5, 0.5, math.nextafter(0.5, math.inf), 31.5]}, k=2, seeds=("1",)
        )
        assert gp_sub_un_below["status"] == "numeric_underflow" and gp_sub_un_below["sigma_geo_port"] is None

        # 1b. Exact naive underflow tie (`so=[1,1,1,1,32]` -> exact naive comparator 2 -> exact 2^-1075)!
        gp_nv_un_at = portfolio_geometric_ratio({"1": [u]}, {"1": [1.0, 1.0, 1.0, 1.0, 32.0]}, k=2, seeds=("1",))
        assert gp_nv_un_at["sigma_geo_naive"] is None
        assert gp_nv_un_at.get("sigma_geo_naive_status") == "numeric_underflow"

        gp_nv_un_above = portfolio_geometric_ratio(
            {"1": [u]}, {"1": [1.0, 1.0, 1.0, 1.0, math.nextafter(32.0, 0.0)]}, k=2, seeds=("1",)
        )
        assert gp_nv_un_above["sigma_geo_naive"] == u and "sigma_geo_naive_status" not in gp_nv_un_above

        gp_nv_un_below = portfolio_geometric_ratio(
            {"1": [u]}, {"1": [1.0, 1.0, 1.0, 1.0, math.nextafter(32.0, math.inf)]}, k=2, seeds=("1",)
        )
        assert gp_nv_un_below["sigma_geo_naive"] is None
        assert gp_nv_un_below.get("sigma_geo_naive_status") == "numeric_underflow"

        # 1c. Exact subset overflow tie (`so=[0.125]*4 + [7.875]`, exact comparator 0.5, `sw_mean = OV_HALF/2` -> exact OV_HALF)!
        gp_sub_ov_at = portfolio_geometric_ratio(
            {"1": sw_half_ov}, {"1": [0.125, 0.125, 0.125, 0.125, 7.875]}, k=2, seeds=("1",)
        )
        assert gp_sub_ov_at["status"] == "numeric_overflow" and gp_sub_ov_at["sigma_geo_port"] is None

        gp_sub_ov_below = portfolio_geometric_ratio(
            {"1": sw_half_ov}, {"1": [0.125, 0.125, 0.125, math.nextafter(0.125, math.inf), 7.875]}, k=2, seeds=("1",)
        )
        assert gp_sub_ov_below["status"] == "ok" and gp_sub_ov_below["sigma_geo_port"] == sys.float_info.max

        gp_sub_ov_above = portfolio_geometric_ratio(
            {"1": sw_half_ov}, {"1": [0.125, 0.125, 0.125, math.nextafter(0.125, 0.0), 7.875]}, k=2, seeds=("1",)
        )
        assert gp_sub_ov_above["status"] == "numeric_overflow" and gp_sub_ov_above["sigma_geo_port"] is None

        # 1d. Exact naive overflow tie (`so=[0.25]*4 + [8.0]`, exact naive comparator 0.5 -> exact OV_HALF)!
        gp_nv_ov_at = portfolio_geometric_ratio(
            {"1": sw_half_ov}, {"1": [0.25, 0.25, 0.25, 0.25, 8.0]}, k=2, seeds=("1",)
        )
        assert gp_nv_ov_at["sigma_geo_naive"] is None
        assert gp_nv_ov_at.get("sigma_geo_naive_status") == "numeric_overflow"

        gp_nv_ov_below = portfolio_geometric_ratio(
            {"1": sw_half_ov}, {"1": [0.25, 0.25, 0.25, 0.25, math.nextafter(8.0, math.inf)]}, k=2, seeds=("1",)
        )
        assert gp_nv_ov_below["sigma_geo_naive"] == sys.float_info.max and "sigma_geo_naive_status" not in gp_nv_ov_below

        gp_nv_ov_above = portfolio_geometric_ratio(
            {"1": sw_half_ov}, {"1": [0.25, 0.25, 0.25, 0.25, math.nextafter(8.0, 0.0)]}, k=2, seeds=("1",)
        )
        assert gp_nv_ov_above["sigma_geo_naive"] is None
        assert gp_nv_ov_above.get("sigma_geo_naive_status") == "numeric_overflow"

        # 1e. Large subset exact tie (`m=104, k=2`, `C(104,2)=5356`, exact comparator 2 -> exact 2^-1075)!
        gp_big_sub = portfolio_geometric_ratio(
            {"1": [u]}, {"1": [1.0] * 103 + [float(2**53 - 1)]}, k=2, seeds=("1",)
        )
        assert gp_big_sub["status"] == "numeric_underflow" and gp_big_sub["sigma_geo_port"] is None

        # 1f. Small multinomial (`k=3, m=2`, `m^k=8 <= 5000`) & large multinomial (`k=10, m=5`, `m^k=9,765,625 > 5000`)
        #     immediately below and above binary64 underflow/overflow cutoffs + `prec=120` indeterminate fail-closed!
        g_m3 = 864.0 ** (1.0 / 8.0)  # Exact comparator for so=[1, 4], k=3 (`1 * 2^3 * 3^3 * 4 = 864`)
        sw_m3_lo = math.nextafter(g_m3 * (2.0 ** -1075), 0.0)
        # Ensure `sw_m3_lo` is strictly below `2^-1075 * 864^(1/8)` and `sw_m3_hi` strictly above:
        with localcontext() as ctx_m:
            ctx_m.prec = 100
            g_m3_d = Decimal(864) ** (Decimal(1) / Decimal(8))
            cut_un_m3 = g_m3_d / Decimal(2**1075)
            sw_m3_lo = float(cut_un_m3)
            if Decimal.from_float(sw_m3_lo) >= cut_un_m3:
                sw_m3_lo = math.nextafter(sw_m3_lo, 0.0)
            sw_m3_hi = math.nextafter(sw_m3_lo, math.inf)
            assert Decimal.from_float(sw_m3_lo) < cut_un_m3 < Decimal.from_float(sw_m3_hi)
        gp_m3_below = portfolio_geometric_ratio({"1": [sw_m3_lo]}, {"1": [1.0, 4.0]}, k=3, seeds=("1",))
        gp_m3_above = portfolio_geometric_ratio({"1": [sw_m3_hi]}, {"1": [1.0, 4.0]}, k=3, seeds=("1",))
        assert gp_m3_below["status"] == "numeric_underflow" and gp_m3_below["sigma_geo_port"] is None
        assert gp_m3_above["status"] == "ok" and gp_m3_above["sigma_geo_port"] == u

        so_m10 = [1.0, 2.0, 3.0, 4.0, 5.0]
        ln_g10_d = -su_mod._eval_multinomial_seed_log_dec(
            Fraction(1), [Fraction(int(v)) for v in so_m10], 10, prec=120
        )
        with localcontext() as ctx_m10:
            ctx_m10.prec = 120
            g10_d = ln_g10_d.exp()
            cut_un_10 = g10_d / Decimal(2**1075)
            sw_10_un_lo = float(cut_un_10)
            if Decimal.from_float(sw_10_un_lo) >= cut_un_10:
                sw_10_un_lo = math.nextafter(sw_10_un_lo, 0.0)
            sw_10_un_hi = math.nextafter(sw_10_un_lo, math.inf)
            assert Decimal.from_float(sw_10_un_lo) < cut_un_10 < Decimal.from_float(sw_10_un_hi)

            so_m10_tiny = [1e-10, 2e-10, 3e-10, 4e-10, 5e-10]
            ln_g10_tiny = -su_mod._eval_multinomial_seed_log_dec(
                Fraction(1), [Fraction(v) for v in so_m10_tiny], 10, prec=120
            )
            cut_ov_10 = Decimal(2**1024 - 2**970) * ln_g10_tiny.exp()
            sw_10_ov_lo = float(cut_ov_10)
            if Decimal.from_float(sw_10_ov_lo) >= cut_ov_10:
                sw_10_ov_lo = math.nextafter(sw_10_ov_lo, 0.0)
            sw_10_ov_hi = math.nextafter(sw_10_ov_lo, math.inf)
            assert Decimal.from_float(sw_10_ov_lo) < cut_ov_10 < Decimal.from_float(sw_10_ov_hi)
            exp_10_ov_lo = float(Decimal.from_float(sw_10_ov_lo) / ln_g10_tiny.exp())

        gp_10_un_lo = portfolio_geometric_ratio({"1": [sw_10_un_lo]}, {"1": so_m10}, k=10, seeds=("1",))
        gp_10_un_hi = portfolio_geometric_ratio({"1": [sw_10_un_hi]}, {"1": so_m10}, k=10, seeds=("1",))
        assert gp_10_un_lo["status"] == "numeric_underflow" and gp_10_un_lo["sigma_geo_port"] is None
        assert gp_10_un_hi["status"] == "ok" and gp_10_un_hi["sigma_geo_port"] == u

        gp_10_ov_lo = portfolio_geometric_ratio({"1": [sw_10_ov_lo]}, {"1": so_m10_tiny}, k=10, seeds=("1",))
        gp_10_ov_hi = portfolio_geometric_ratio({"1": [sw_10_ov_hi]}, {"1": so_m10_tiny}, k=10, seeds=("1",))
        assert gp_10_ov_lo["status"] == "ok" and gp_10_ov_lo["sigma_geo_port"] == exp_10_ov_lo
        assert gp_10_ov_lo["sigma_geo_port"] >= math.nextafter(sys.float_info.max, 0.0)
        assert gp_10_ov_hi["status"] == "numeric_overflow" and gp_10_ov_hi["sigma_geo_port"] is None

        # Certified `prec=120` boundary classifier fails closed as `numeric_boundary_indeterminate` inside ±eps_bound!
        with localcontext() as ctx_b:
            ctx_b.prec = 120
            ov_ln_120 = Decimal(2**1024 - 2**970).ln()
            un_ln_120 = -Decimal(1075) * Decimal(2).ln()
            eps_half = Decimal("5e-91")
            eps_two = Decimal("2e-90")
            assert su_mod._classify_geo_log_at_prec120(ov_ln_120) == (None, "numeric_boundary_indeterminate")
            assert su_mod._classify_geo_log_at_prec120(ov_ln_120 + eps_half) == (None, "numeric_boundary_indeterminate")
            assert su_mod._classify_geo_log_at_prec120(ov_ln_120 - eps_half) == (None, "numeric_boundary_indeterminate")
            assert su_mod._classify_geo_log_at_prec120(ov_ln_120 + eps_two) == (None, "numeric_overflow")
            assert su_mod._classify_geo_log_at_prec120(ov_ln_120 - eps_two) == (sys.float_info.max, "ok")
            assert su_mod._classify_geo_log_at_prec120(un_ln_120) == (None, "numeric_boundary_indeterminate")
            assert su_mod._classify_geo_log_at_prec120(un_ln_120 + eps_half) == (None, "numeric_boundary_indeterminate")
            assert su_mod._classify_geo_log_at_prec120(un_ln_120 - eps_half) == (None, "numeric_boundary_indeterminate")
            assert su_mod._classify_geo_log_at_prec120(un_ln_120 - eps_two) == (None, "numeric_underflow")
            assert su_mod._classify_geo_log_at_prec120(un_ln_120 + eps_two) == (u, "ok")

        # 1g. Opus R36 P1-4 (`k < 1` validation) & Opus R36 P1-7 (`realized_bank_conditional_var_status`):
        for bad_k in (0, -2, True):
            gp_bad_k = portfolio_geometric_ratio({"1": [100.0]}, {"1": [100.0]}, k=bad_k, seeds=("1",))  # type: ignore[arg-type]
            assert gp_bad_k["status"] == "invalid_k"
            assert gp_bad_k["comparator_mode"] == "unavailable"
            assert gp_bad_k["evaluation_method"] == "unavailable"
        gp_var_ov = portfolio_geometric_ratio({"1": [1e200]}, {"1": [1e200, 2e200]}, k=4, seeds=("1",))
        assert gp_var_ov["realized_bank_conditional_var"]["1"] is None
        assert gp_var_ov.get("realized_bank_conditional_var_status") == {"1": "numeric_overflow"}

        # 3. Sol R36 P1-1: Exact `>= 2^53` integer parity across complete & guard-exit paths + empty CI statuses!
        big_b = 1 << 53
        ar_big_full = matched_arithmetic_ratio(
            {"1": [big_b + 1, big_b + 1, big_b + 2], "2": [100]},
            {"1": [big_b], "2": [100]},
            seeds=("1", "2"),
            n_boot=10,
        )
        ar_big_miss = matched_arithmetic_ratio(
            {"1": [big_b + 1, big_b + 1, big_b + 2], "2": []},
            {"1": [big_b], "2": [100]},
            seeds=("1", "2"),
            n_boot=10,
        )
        assert ar_big_full["per_seed_ratios"]["1"] == math.nextafter(1.0, math.inf)
        assert ar_big_miss["per_seed_ratios"]["1"] == ar_big_full["per_seed_ratios"]["1"]
        ar_empty = matched_arithmetic_ratio({}, {}, seeds=())
        assert ar_empty["status"] == "no_matched_seeds"
        assert ar_empty["ci_low_status"] == "no_matched_seeds"
        assert ar_empty["ci_high_status"] == "no_matched_seeds"
    assert cw_r36 == [], f"Unexpected warnings in Round 36 stats tests: {[str(w.message) for w in cw_r36]}"

    # 2a. Sol R36 P0-2 + Opus R36 P1-6, P1-8: Real `astra-castle-01` omission through FULL diagnostic staging!
    res_diag = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    res_diag["publication_mode"] = "diagnostic_incomplete"
    res_diag["allow_incomplete_publish"] = True
    tel_cache = DOCS_V112_DIR / "run_telemetry_cache.json"
    if tel_cache.exists():
        tel_raw = json.loads(tel_cache.read_text(encoding="utf-8"))
        runs_minus_astra = [
            entry["data"]
            for rn, entry in sorted(tel_raw["runs"].items())
            if rn != "astra-castle-01"
        ]
        res_diag["pillar_a"] = compute_pillar_a(runs_minus_astra, res_diag["controls"])
        res_diag["_runs_raw"] = runs_minus_astra
    else:
        for cell in res_diag["pillar_a"]["two_world_matched_cells"]:
            if cell["model"] == "gpt-6.2-astra@medium" and cell["n"] == 5:
                cell["raw_matched_primary"]["ratio"] = None
                cell["raw_matched_primary"]["shortfall"] = None
                cell["raw_matched_primary"]["ci_low"] = None
                cell["raw_matched_primary"]["ci_high"] = None
                cell["raw_matched_primary"]["status"] = "incomplete_or_nonfinite_bank"
                cell["geometric_portfolio"] = {
                    "status": "incomplete_bank",
                    "comparator_mode": "unavailable",
                    "evaluation_method": "unavailable",
                    "d_port": None,
                    "sigma_geo_port": None,
                    "sigma_geo_naive": None,
                    "requested_seeds": ["1", "2"],
                    "matched_seeds": [],
                    "effective_sample": {"swarm_counts": {"1": 0, "2": 1}, "solo_counts": {"1": 5, "2": 5}},
                }
        for pair in res_diag["pillar_a"]["paired_5x_solo_vs_shared_n5"]:
            if pair["model"] == "gpt-6.2-astra@medium" and str(pair["seed"]) == "1":
                pair["raw_ratio"] = None
                pair["bot_pooled_two_seed_ratio"] = None
        res_diag["pillar_a"]["headline_counts"]["two_world_cells_below_parity_raw"] = 23

    astra_n5_cell = next(
        c for c in res_diag["pillar_a"]["two_world_matched_cells"]
        if c["model"] == "gpt-6.2-astra@medium" and c["n"] == 5
    )
    assert astra_n5_cell["geometric_portfolio"]["status"] == "incomplete_bank"
    assert astra_n5_cell["geometric_portfolio"]["comparator_mode"] == "unavailable"

    diag_out = tmp_path / "r36_diag_out"
    diag_stage = diag_out / ".staging_r36_diag"
    diag_out.mkdir(parents=True, exist_ok=True)
    diag_stage.mkdir(parents=False, exist_ok=False)

    # Stage CSVs (real `export_csv_tables` when telemetry cache is present; derived CSVs + copied master CSVs otherwise):
    if "_runs_raw" in res_diag:
        csv_shas_diag = cli_mod.export_csv_tables(res_diag, diag_stage / "tables")
    else:
        (diag_stage / "tables").mkdir(parents=True, exist_ok=True)
        csv_shas_diag = {}
        for fn in ("runs_master.csv", "wealth_accounting.csv"):
            raw_b = (DOCS_V112_DIR / "tables" / fn).read_bytes()
            (diag_stage / "tables" / fn).write_bytes(raw_b)
            csv_shas_diag[fn] = hashlib.sha256(raw_b).hexdigest()
        for fn, raw_b in cli_mod._render_results_derived_csvs(res_diag).items():
            (diag_stage / "tables" / fn).write_bytes(raw_b)
            csv_shas_diag[fn] = hashlib.sha256(raw_b).hexdigest()
    res_diag["csv_sha256"] = csv_shas_diag

    # Stage all 6 figures and inspect Figure 1 subtitle (`23`) + Figure 1A `NaN` break at missing `N=5`:
    captured_r36_figs: list[Any] = []
    orig_plt_close_r36 = plt_mod.close

    def _capture_r36_close(fig=None):
        if fig is not None:
            captured_r36_figs.append(fig)
        return orig_plt_close_r36(fig)

    monkeypatch.setattr(plt_mod, "close", _capture_r36_close)
    try:
        fig_files_diag = generate_all_figures(res_diag, diag_stage / "figures")
    finally:
        monkeypatch.undo()
    assert len(fig_files_diag) == 6
    res_diag["figures"] = fig_files_diag
    fig1_diag = captured_r36_figs[0]
    fig1_texts = " ".join(t.get_text() for t in fig1_diag.texts)
    assert "23 two-world matched cells" in fig1_texts
    ax1_a_diag = fig1_diag.axes[0]
    astra_line_diag = next(ln for ln in ax1_a_diag.lines if ln.get_label() == "GPT-6.2 Astra")
    astra_ys = list(astra_line_diag.get_ydata())
    assert any(math.isnan(float(y)) for y in astra_ys), "Missing N=5 gap must insert NaN break in Figure 1A!"

    # Write JSON + Markdown report + publish diagnostic_incomplete release & verify!
    res_diag_json = {k: v for k, v in res_diag.items() if k != "_runs_raw"}
    (diag_stage / "eridu-v11.2-results.json").write_bytes(
        (json.dumps(res_diag_json, indent=2, allow_nan=False) + "\n").encode("utf-8")
    )
    diag_rep_path = write_report(res_diag_json, diag_stage / "v11.2-analysis-report.md")
    diag_md = diag_rep_path.read_text(encoding="utf-8")
    assert "`1` unavailable cells" in diag_md
    assert "geo_port=incomplete_bank" in diag_md
    assert "`1` cells have `Geo-Port` marked unavailable" in diag_md

    ptr_diag = cli_mod._publish_immutable_release(
        diag_stage,
        diag_out,
        version=str(res_diag_json["version"]),
        publication_mode="diagnostic_incomplete",
        expected_csv_shas=csv_shas_diag,
        sync_top_level_mirror=True,
    )
    assert ptr_diag["publication_mode"] == "diagnostic_incomplete"
    v_diag_r36 = cli_mod.verify_release_mirror(diag_out, require_canonical=False, require_issued_identity=False)
    assert v_diag_r36["ok"] is True and v_diag_r36["mismatches"] == []

    # 2b. Sol R36 P1-2 + Opus R36 P1-2: Mixed `N=2` Geo-Port row reported separately from `k in {10, 20}` multinomial!
    res_mixed = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    sol_n2 = next(
        c for c in res_mixed["pillar_a"]["two_world_matched_cells"]
        if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 2
    )
    sol_n2["geometric_portfolio"]["comparator_mode"] = "mixed_subset_and_modeled_empirical_bank"
    sol_n2["geometric_portfolio"]["solo_bank_size_by_seed"] = {"1": 5, "2": 1}
    sol_n2["geometric_portfolio"]["sigma_geo_port"] = 1.05
    md_mixed = render_report(res_mixed)
    assert "`14` exact subset-enumeration cells" in md_mixed
    assert "`9` modeled empirical-bank exact multinomial cells" in md_mixed
    assert "`1` mixed subset/modeled cells" in md_mixed
    assert "mixed exact-subset & modeled empirical bank (s1=5, s2=1)" in md_mixed
    assert "GPT-6.2 Sol N=2 [s1: n_bank=5 (exact subset); s2: n_bank=1 (exact multinomial)]" in md_mixed

    # 4a. Sol R36 P1-3: Real cross-process (`spawn`) direct contention on `_stage_registry_lock`!
    host_reg = tmp_path / "r36_mp_registry_contention"
    host_reg.mkdir()
    reg_ready = tmp_path / "r36_reg_ready.txt"
    reg_release = tmp_path / "r36_reg_release.txt"
    reg_err = tmp_path / "r36_reg_err.txt"
    ctx_mp36 = mp.get_context("spawn")
    proc_reg = ctx_mp36.Process(
        target=_mp_r36_registry_lock_holder,
        args=(str(host_reg), str(reg_ready), str(reg_release), str(reg_err)),
    )
    proc_reg.start()
    try:
        dl_reg = time.monotonic() + 20.0
        while not reg_ready.exists() and time.monotonic() < dl_reg:
            time.sleep(0.05)
        assert reg_ready.exists() and reg_ready.read_text(encoding="utf-8") == "ready", (
            f"Registry lock holder failed: {reg_err.read_text(encoding='utf-8') if reg_err.exists() else 'timeout'}"
        )
        # Parent MUST time out trying to acquire `_stage_registry_lock` while child holds it!
        with pytest.raises(TimeoutError):
            with cli_mod._stage_registry_lock(host_reg, timeout_sec=0.15):
                pass
    finally:
        reg_release.write_text("go", encoding="utf-8")
        proc_reg.join(timeout=20.0)
    assert proc_reg.exitcode == 0 and not reg_err.exists()
    # Immediately after child releases, parent MUST acquire `_stage_registry_lock` cleanly!
    with cli_mod._stage_registry_lock(host_reg, timeout_sec=5.0):
        pass

    # 4b. Opus R36 P1-5: Non-contention `OSError(errno.EIO)` in `acquire_file_lock` propagates immediately!
    io_lock_path = tmp_path / "r36_io_err.lock"
    if os.name == "nt":
        import msvcrt

        def _raise_eio(*_args, **_kwargs):
            raise OSError(errno.EIO, "simulated disk I/O fault")

        monkeypatch.setattr(msvcrt, "locking", _raise_eio)
    else:
        import fcntl

        def _raise_eio(*_args, **_kwargs):
            raise OSError(errno.EIO, "simulated disk I/O fault")

        monkeypatch.setattr(fcntl, "flock", _raise_eio)
    t_io0 = time.monotonic()
    try:
        with pytest.raises(OSError) as exc_io:
            with acquire_file_lock(io_lock_path, timeout_sec=5.0):
                pass
        assert exc_io.value.errno == errno.EIO
    finally:
        monkeypatch.undo()
    assert (time.monotonic() - t_io0) < 1.0, "Non-contention OSError must not spin until timeout!"


def test_round37_p0_p1_geoport_zero_bias_ties_parity_reversal_tiny_log_dup_seeds_singleton_gap_and_close_fault(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Gate 2 Round 37 regressions covering Sol R37 P0-1..2, Sol R37 P1-1..5, and Opus R37 P1-1..6:
    1. Sol R37 P0-1 & Opus R37 P1-1, P1-4: Zero-bias Geo-Port passthrough carries `(sigma_geo_port, status)`
       identically on exact underflow & overflow ties (2-seed & 1-seed); nonzero `plugin_log_bias` near either
       cutoff uses `prec=120` bounded classification (`numeric_boundary_indeterminate` inside ±1e-90); Report §3.1
       footnote surfaces `geo_naive` and `geo_bias_adj` non-ok statuses.
    2. Sol R37 P0-2: Near-parity exact pooled & per-seed `Fraction` arithmetic prevents parity-direction reversal
       (`b=2**52`, swarm `[b,b,b+2]` vs solo `[b,b,b+1]` & `[b,b,b+4]` -> exact `ratio=1.0`, positive exact
       `shortfall = 1/(6b+5)`, `parity_direction="below_parity"`, `ratio_is_below_parity=True`, consistent across
       complete, guard-exit, and Pillar A below-parity counts).
    3. Sol R37 P1-1 & Opus R37 P1-6: Omitting Astra `N=10` suppresses the dotted singleton connector to `N=20`
       in BOTH Figure 1A and Figure 3A (no bridging across missing `N=10`).
    4. Sol R37 P1-2: A `fh.close()` error inside `acquire_file_lock` still releases the process-local thread lock
       so subsequent acquisitions succeed without timing out.
    5. Sol R37 P1-3: Adaptive Mercator `ln(1 + delta)` preserves tiny nonzero log contrasts (`-1e-100`, `-1e-50`).
    6. Sol R37 P1-4: Duplicate normalized seed IDs (`["1", "1", "2"]`, `[1, "1", "2"]`) fail closed as
       `status == "duplicate_seeds"` in BOTH `matched_arithmetic_ratio` and `portfolio_geometric_ratio`.
    7. Sol R37 P1-5 & Opus R37 P1-2: Oversized combined-exponent subset tie (`M = 53,560 > 50,000`) fails closed
       as `numeric_boundary_indeterminate`.
    """
    import errno
    import sys
    import warnings
    from decimal import Decimal, localcontext
    from fractions import Fraction
    import matplotlib.pyplot as plt_mod
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2 import stats_util as su_mod
    from tools.v11_2.figures import fig1_synergy_and_shortfall, fig3_coasean_hurdle_and_mechanisms
    from tools.v11_2.provenance import acquire_file_lock
    from tools.v11_2.report import render_report
    from tools.v11_2.stats_util import (
        matched_arithmetic_ratio,
        portfolio_geometric_ratio,
        ratio_is_below_parity,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    u = math.ulp(0.0)
    sw_half_ov = [float((2**53 - 1) * (2**970)), float(2**1023)]

    with warnings.catch_warnings(record=True) as cw_r37:
        warnings.simplefilter("always")

        # 1a. Sol R37 P0-1: 2-seed exact zero-bias underflow tie (`k=10`, `2^-1074` vs `2^226` & `2^-224` -> exact `2^-1075`)!
        gp_zb_2s = portfolio_geometric_ratio(
            {"1": [u], "2": [u]},
            {"1": [float(2**226)] * 5, "2": [2.0 ** -224] * 5},
            k=10,
            seeds=("1", "2"),
        )
        assert gp_zb_2s["status"] == "numeric_underflow"
        assert gp_zb_2s["sigma_geo_port"] is None
        assert gp_zb_2s["across_bank_delta_method_log_bias_plugin"] == 0.0
        assert gp_zb_2s["bias_adjusted_sigma_geo_port_plugin"] is None
        assert gp_zb_2s.get("bias_adjusted_sigma_geo_port_status") == "numeric_underflow"

        # 1b. Opus R37 P1-1: 1-seed exact zero-bias underflow & overflow ties!
        gp_zb_un1 = portfolio_geometric_ratio({"1": [u]}, {"1": [2.0] * 5}, k=10, seeds=("1",))
        assert gp_zb_un1["status"] == "numeric_underflow" and gp_zb_un1["sigma_geo_port"] is None
        assert gp_zb_un1["bias_adjusted_sigma_geo_port_plugin"] is None
        assert gp_zb_un1.get("bias_adjusted_sigma_geo_port_status") == "numeric_underflow"

        gp_zb_ov1 = portfolio_geometric_ratio({"1": sw_half_ov}, {"1": [0.5] * 5}, k=10, seeds=("1",))
        assert gp_zb_ov1["status"] == "numeric_overflow" and gp_zb_ov1["sigma_geo_port"] is None
        assert gp_zb_ov1["bias_adjusted_sigma_geo_port_plugin"] is None
        assert gp_zb_ov1.get("bias_adjusted_sigma_geo_port_status") == "numeric_overflow"

        # 1c. Nonzero `plugin_log_bias` straddling BOTH underflow & overflow cutoffs + tiny nonzero tie -> indeterminate!
        so_b10 = [1.0, 2.0, 3.0, 4.0, 5.0]
        gp_b10_probe = portfolio_geometric_ratio({"1": [10.0]}, {"1": so_b10}, k=10, seeds=("1",))
        b_val_10 = gp_b10_probe["across_bank_delta_method_log_bias_plugin"]
        assert b_val_10 is not None and b_val_10 > 0.0
        ln_g10_b = -su_mod._eval_multinomial_seed_log_dec(
            Fraction(1), [Fraction(int(v)) for v in so_b10], 10, prec=120
        )
        with localcontext() as bctx:
            bctx.prec = 120
            cut_adj_un = (ln_g10_b + Decimal.from_float(float(b_val_10))).exp() / Decimal(2**1075)
            sw_adj_un_lo = float(cut_adj_un)
            if Decimal.from_float(sw_adj_un_lo) >= cut_adj_un:
                sw_adj_un_lo = math.nextafter(sw_adj_un_lo, 0.0)
            sw_adj_un_hi = math.nextafter(sw_adj_un_lo, math.inf)
            assert Decimal.from_float(sw_adj_un_lo) < cut_adj_un < Decimal.from_float(sw_adj_un_hi)

            so_b10_tiny = [1e-10, 2e-10, 3e-10, 4e-10, 5e-10]
            gp_b10_t_probe = portfolio_geometric_ratio({"1": [1e-9]}, {"1": so_b10_tiny}, k=10, seeds=("1",))
            b_val_10_t = gp_b10_t_probe["across_bank_delta_method_log_bias_plugin"]
            ln_g10_tb = -su_mod._eval_multinomial_seed_log_dec(
                Fraction(1), [Fraction(v) for v in so_b10_tiny], 10, prec=120
            )
            cut_adj_ov = (ln_g10_tb + Decimal.from_float(float(b_val_10_t))).exp() * Decimal(2**1024 - 2**970)
            sw_adj_ov_lo = float(cut_adj_ov)
            if Decimal.from_float(sw_adj_ov_lo) >= cut_adj_ov:
                sw_adj_ov_lo = math.nextafter(sw_adj_ov_lo, 0.0)
            sw_adj_ov_hi = math.nextafter(sw_adj_ov_lo, math.inf)
            assert Decimal.from_float(sw_adj_ov_lo) < cut_adj_ov < Decimal.from_float(sw_adj_ov_hi)

        gp_adj_un_lo = portfolio_geometric_ratio({"1": [sw_adj_un_lo]}, {"1": so_b10}, k=10, seeds=("1",))
        gp_adj_un_hi = portfolio_geometric_ratio({"1": [sw_adj_un_hi]}, {"1": so_b10}, k=10, seeds=("1",))
        assert gp_adj_un_lo["bias_adjusted_sigma_geo_port_plugin"] is None
        assert gp_adj_un_lo.get("bias_adjusted_sigma_geo_port_status") == "numeric_underflow"
        assert gp_adj_un_hi["bias_adjusted_sigma_geo_port_plugin"] == u
        assert "bias_adjusted_sigma_geo_port_status" not in gp_adj_un_hi

        gp_adj_ov_lo = portfolio_geometric_ratio({"1": [sw_adj_ov_lo]}, {"1": so_b10_tiny}, k=10, seeds=("1",))
        gp_adj_ov_hi = portfolio_geometric_ratio({"1": [sw_adj_ov_hi]}, {"1": so_b10_tiny}, k=10, seeds=("1",))
        assert gp_adj_ov_lo["bias_adjusted_sigma_geo_port_plugin"] is not None
        assert math.isfinite(gp_adj_ov_lo["bias_adjusted_sigma_geo_port_plugin"])
        assert "bias_adjusted_sigma_geo_port_status" not in gp_adj_ov_lo
        assert gp_adj_ov_hi["bias_adjusted_sigma_geo_port_plugin"] is None
        assert gp_adj_ov_hi.get("bias_adjusted_sigma_geo_port_status") == "numeric_overflow"

        # Tiny nonzero bias (`1e-100 < 1e-90`) at exact ties fails closed as `numeric_boundary_indeterminate`!
        _, _, _, _, _, _, _, badj_un_ind, bst_un_ind = su_mod._geo_port_high_precision_eval(
            {"1": [u]}, {"1": [2.0] * 5}, ["1"], 10, 1e-100, exact_zero_bias=False
        )
        assert badj_un_ind is None and bst_un_ind == "numeric_boundary_indeterminate"
        _, _, _, _, _, _, _, badj_ov_ind, bst_ov_ind = su_mod._geo_port_high_precision_eval(
            {"1": sw_half_ov}, {"1": [0.5] * 5}, ["1"], 10, 1e-100, exact_zero_bias=False
        )
        assert badj_ov_ind is None and bst_ov_ind == "numeric_boundary_indeterminate"

        # 2. Sol R37 P0-2: Near-parity arithmetic estimator MUST NOT reverse exact shortfall into a surplus!
        b52 = 1 << 52
        ar_p02 = matched_arithmetic_ratio(
            {"1": [b52, b52, b52 + 2], "2": [b52, b52, b52 + 2]},
            {"1": [b52, b52, b52 + 1], "2": [b52, b52, b52 + 4]},
            seeds=("1", "2"),
            n_boot=20,
        )
        assert ar_p02["status"] == "ok"
        assert ar_p02["ratio"] == 1.0
        assert ar_p02["shortfall"] == float(Fraction(1, 6 * b52 + 5)) and ar_p02["shortfall"] > 0.0
        assert ar_p02.get("parity_direction") == "below_parity"
        assert ratio_is_below_parity(ar_p02) is True
        assert ar_p02["per_seed_ratios"]["1"] == 1.0
        assert ar_p02["per_seed_ratios"]["2"] == math.nextafter(1.0, 0.0)
        assert ar_p02.get("per_seed_parity_direction") == {"1": "above_parity"}

        # Guard-exit parity for seed 1 (`[b, b, b+2]` vs `[b, b, b+1]`): matches complete call identically!
        ar_p02_inc = matched_arithmetic_ratio(
            {"1": [b52, b52, b52 + 2], "2": []},
            {"1": [b52, b52, b52 + 1], "2": [b52]},
            seeds=("1", "2"),
            n_boot=10,
        )
        assert ar_p02_inc["per_seed_ratios"]["1"] == 1.0
        assert ar_p02_inc.get("per_seed_parity_direction") == {"1": "above_parity"}

        # Flipped near-parity surplus (`(6b+5)/(6b+4) > 1`) rounds to `1.0` with negative shortfall & `above_parity`:
        ar_p02_sur = matched_arithmetic_ratio(
            {"1": [b52, b52, b52 + 1], "2": [b52, b52, b52 + 4]},
            {"1": [b52, b52, b52 + 2], "2": [b52, b52, b52 + 2]},
            seeds=("1", "2"),
            n_boot=20,
        )
        assert ar_p02_sur["ratio"] == 1.0 and ar_p02_sur["shortfall"] < 0.0
        assert ar_p02_sur.get("parity_direction") == "above_parity"
        assert ratio_is_below_parity(ar_p02_sur) is False

        # Exact parity (`num == den`) emits `shortfall == 0.0`, no `parity_direction`, `ratio_is_below_parity == False`:
        ar_p02_eq = matched_arithmetic_ratio(
            {"1": [b52, b52, b52 + 2]}, {"1": [b52, b52, b52 + 2]}, seeds=("1",), n_boot=10
        )
        assert ar_p02_eq["ratio"] == 1.0 and ar_p02_eq["shortfall"] == 0.0
        assert "parity_direction" not in ar_p02_eq
        assert ratio_is_below_parity(ar_p02_eq) is False

        # 5. Sol R37 P1-3: Preserve arbitrarily small nonzero log contrasts (`-1e-100`, `-1e-50`)!
        gp_tiny_100 = portfolio_geometric_ratio(
            {"1": [1.0, 1e-100]}, {"1": [1.0, 2e-100]}, k=2, seeds=("1",)
        )
        assert gp_tiny_100["status"] == "ok" and gp_tiny_100["d_port"] != 0.0
        assert math.isclose(gp_tiny_100["d_port"], -1e-100, rel_tol=1e-12, abs_tol=0.0)
        gp_tiny_50 = portfolio_geometric_ratio(
            {"1": [1.0, 1e-50]}, {"1": [1.0, 2e-50]}, k=2, seeds=("1",)
        )
        assert gp_tiny_50["status"] == "ok" and gp_tiny_50["d_port"] != 0.0
        assert math.isclose(gp_tiny_50["d_port"], -1e-50, rel_tol=1e-12, abs_tol=0.0)

        # 6. Sol R37 P1-4: Reject duplicate normalized seed IDs in BOTH arithmetic & geometric estimators!
        for dup_seeds in (("1", "1", "2"), (1, "1", "2")):
            ar_dup = matched_arithmetic_ratio(
                {"1": [200.0], "2": [100.0]}, {"1": [100.0], "2": [100.0]}, seeds=dup_seeds, n_boot=10  # type: ignore[arg-type]
            )
            assert ar_dup["status"] == "duplicate_seeds" and ar_dup["ratio"] is None
            assert ar_dup["ci_low_status"] == "duplicate_seeds" and ar_dup["ci_high_status"] == "duplicate_seeds"
            gp_dup = portfolio_geometric_ratio(
                {"1": [200.0], "2": [100.0]}, {"1": [100.0], "2": [100.0]}, k=1, seeds=dup_seeds  # type: ignore[arg-type]
            )
            assert gp_dup["status"] == "duplicate_seeds" and gp_dup["sigma_geo_port"] is None
            assert gp_dup["comparator_mode"] == "unavailable" and gp_dup["evaluation_method"] == "unavailable"

        # 7. Sol R37 P1-5 & Opus R37 P1-2: Oversized combined-exponent subset tie (`M = 2*lcm(10, 5356) = 53,560 > 50,000`)!
        gp_big_m = portfolio_geometric_ratio(
            {"1": [u], "2": [u]},
            {"1": [0.5, 0.5, 0.5, 0.5, 31.5], "2": [1.0] * 103 + [float(2**53 - 1)]},
            k=2,
            seeds=("1", "2"),
        )
        assert gp_big_m["status"] == "numeric_boundary_indeterminate"
        assert gp_big_m["sigma_geo_port"] is None
        assert gp_big_m.get("sigma_geo_port_status") == "numeric_boundary_indeterminate"
    assert cw_r37 == [], f"Unexpected warnings in Round 37 stats tests: {[str(w.message) for w in cw_r37]}"

    # 1d. Opus R37 P1-4: Report §3.1 footnote surfaces `geo_naive` and `geo_bias_adj` non-ok statuses!
    res_rep37 = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    c0_37 = res_rep37["pillar_a"]["two_world_matched_cells"][0]
    c0_37["geometric_portfolio"]["sigma_geo_naive"] = None
    c0_37["geometric_portfolio"]["sigma_geo_naive_status"] = "numeric_overflow"
    c0_37["geometric_portfolio"]["bias_adjusted_sigma_geo_port_plugin"] = None
    c0_37["geometric_portfolio"]["bias_adjusted_sigma_geo_port_status"] = "numeric_underflow"
    md_37 = render_report(res_rep37)
    assert "geo_naive=numeric_overflow" in md_37
    assert "geo_bias_adj=numeric_underflow" in md_37

    # 3. Sol R37 P1-1 & Opus R37 P1-6: Omitting Astra `N=10` breaks singleton dotted connector in BOTH Fig 1A & Fig 3A!
    res_gap10 = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    for cell in res_gap10["pillar_a"]["two_world_matched_cells"]:
        if cell["model"] == "gpt-6.2-astra@medium" and cell["n"] == 10:
            cell["raw_matched_primary"]["ratio"] = None
            cell["raw_matched_primary"]["ci_low"] = None
            cell["raw_matched_primary"]["ci_high"] = None
    for h_row in res_gap10["pillar_b"]["coasean_hurdles_two_world"]:
        if h_row["model"] == "gpt-6.2-astra@medium" and h_row["n"] == 10:
            h_row["raw_primary"]["m_star"] = None

    fig_gap10_dir = tmp_path / "r37_gap10_figs"
    fig_gap10_dir.mkdir()
    captured_r37_figs: list[Any] = []
    orig_plt_close_r37 = plt_mod.close

    def _capture_r37_close(fig=None):
        if fig is not None:
            captured_r37_figs.append(fig)
        return orig_plt_close_r37(fig)

    monkeypatch.setattr(plt_mod, "close", _capture_r37_close)
    try:
        fig1_synergy_and_shortfall(res_gap10, fig_gap10_dir)
        fig3_coasean_hurdle_and_mechanisms(res_gap10, fig_gap10_dir)
    finally:
        monkeypatch.undo()

    ax1_a_gap10 = captured_r37_figs[0].axes[0]
    ax3_a_gap10 = captured_r37_figs[1].axes[0]
    # Neither Figure 1A nor Figure 3A may draw a dotted connector bridging across missing `N=10` to `N=20`!
    assert not any(
        ln.get_linestyle() == ":" and len(ln.get_xdata()) == 2 and float(ln.get_xdata()[1]) == 20.0
        for ln in ax1_a_gap10.lines
    ), "Figure 1A must not draw singleton dotted connector across missing N=10!"
    assert not any(
        ln.get_linestyle() == ":" and len(ln.get_xdata()) == 2 and float(ln.get_xdata()[1]) == 20.0
        for ln in ax3_a_gap10.lines
    ), "Figure 3A must not draw singleton dotted connector across missing N=10!"

    # 4. Sol R37 P1-2: `acquire_file_lock` releases process-local `tlock` even if `fh.close()` raises OSError!
    close_err_lock = tmp_path / "r37_close_err.lock"
    orig_path_open_37 = Path.open

    class _CloseFailHandle:
        def __init__(self, inner: Any):
            self._inner = inner

        def __getattr__(self, name: str) -> Any:
            return getattr(self._inner, name)

        def close(self) -> None:
            self._inner.close()
            raise OSError(errno.EIO, "simulated close failure")

    def _open_with_close_fail(self: Path, *args: Any, **kwargs: Any) -> Any:
        fh = orig_path_open_37(self, *args, **kwargs)
        if self == close_err_lock:
            return _CloseFailHandle(fh)
        return fh

    monkeypatch.setattr(Path, "open", _open_with_close_fail)
    try:
        with pytest.raises(OSError, match="simulated close failure"):
            with acquire_file_lock(close_err_lock, timeout_sec=1.0):
                pass
    finally:
        monkeypatch.undo()
    # Immediately after the close fault, re-acquiring the same lock MUST succeed (tlock was released)!
    with acquire_file_lock(close_err_lock, timeout_sec=0.5):
        pass


def test_round38_p0_p1_pillar_a_exact_fraction_coasean_parity_exact_bias_cutoff_cross_seed_log_cancel_and_strict_report_parity(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Gate 2 Round 38 regressions covering Sol R38 P0-1..3, Sol R38 P1-1..3, and Opus R38 P1-1..3:
    1. Sol R38 P0-1: Pillar A derives exact `Fraction(score, n)` from authenticated integers (`N=3`, scores
       `98,303` & `98,305` vs five solos at `32,768` -> exact `ratio=1.0`, `shortfall=0.0`, no `parity_direction`,
       Pillar B `status="parity"`), while an exact shortfall rounding to `1.0` yields `parity_direction="below_parity"`,
       positive exact shortfall, Pillar A below-parity credit, and Pillar B `status="hurdle_above_parity"`.
    2. Sol R38 P0-2 & Opus R38 P1-3: High-precision Geo-Port computes exact rational `plugin_log_bias_f` directly
       from exact bank moments (`[0.25]*4+[0.5]` exact `1/80` overflow cutoff at `180`-digit swarm score; `[2**600]*4+[2**600+1]`
       recovers representable `bias_adjusted_sigma_geo_port_plugin == 1.0` even when diagnostic `CV^2` underflows).
    3. Sol R38 P0-3 & Opus R38 P1-1: Cross-seed Geo-Port log cancellation (`k=2`, `x=1e-100`, deterministic
       `sw=[2,2],[1,x]` vs `so=[1,1],[2,4x]` -> exact `-5e-101`, AND non-deterministic 5-solo subset cross-seed
       cancellation -> exact `+5e-101`) is eliminated via exact rational product logs, with `-expm1(d_port)` shortfall
       and `geo_parity_direction`.
    4. Sol R38 P1-1 & Opus R38 P1-2: Report excludes exact `1.0` from "exceed `1.00×`", preserves exact bootstrap
       endpoint parity directions when `[1.0, 1.0]` lies strictly above parity (`ci_low_parity_direction == "above_parity"`),
       and excludes such intervals from "include `1.00×`".
    5. Sol R38 P1-2: Report §3.2 Astra singleton surfaces `geo_naive` and `geo_bias_adj` non-ok statuses.
    6. Sol R38 P1-3: Deterministic branches enforce `_EXACT_SUBSET_POWER_CAP` uniformly (routing `M > cap` to `prec=120`).
    """
    import warnings
    from decimal import Decimal, localcontext
    from fractions import Fraction
    from tools.v11_2 import cli as cli_mod
    from tools.v11_2 import stats_util as su_mod
    from tools.v11_2.pillar_a import compute_pillar_a
    from tools.v11_2.pillar_b import aggregate_pillar_b_summaries
    from tools.v11_2.report import render_report
    from tools.v11_2.stats_util import (
        coasean_hurdle_multiplier,
        matched_arithmetic_ratio,
        portfolio_geometric_ratio,
        ratio_is_below_parity,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    u = math.ulp(0.0)
    res_base = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    tel_cache = DOCS_V112_DIR / "run_telemetry_cache.json"

    with warnings.catch_warnings(record=True) as cw_r38:
        warnings.simplefilter("always")

        # 1. Sol R38 P0-1: Exact `Fraction(score, n)` through BOTH `compute_pillar_a` AND `aggregate_pillar_b_summaries`!
        assert coasean_hurdle_multiplier(1.0)["status"] == "parity"
        assert coasean_hurdle_multiplier(1.0, parity_direction="below_parity")["status"] == "hurdle_above_parity"
        assert coasean_hurdle_multiplier(1.0, parity_direction="above_parity")["status"] == "existing_surplus_over_parity"

        def _make_min_run(run_name: str, model: str, n: int, seed: str, score: int) -> dict[str, Any]:
            return {
                "run_name": run_name,
                "model": model,
                "n": n,
                "seed": seed,
                "score": score,
                "per_agent": float(score) / float(n),
                "wealth": score,
                "accounting": {
                    "buckets": {
                        "net_production_value_added": score,
                        "house_tax_revenue": 0,
                        "regular_house_tax": 0,
                        "great_house_private_tax": 0,
                        "house_consumption_cost": 0,
                        "great_house_consumption": 0,
                        "building_upkeep_cost": 0,
                        "net_trader_arbitrage": 0,
                        "net_commission_surplus": 0,
                        "net_capital_and_civic_valuation": 0,
                    },
                    "monuments_detail": {"great_house_count": 0, "watchtower_count": 0},
                    "sub_components": {"great_house_private_tax": 0},
                    "invariants": {
                        "city_residual": 0,
                        "max_seat_residual": 0,
                        "max_project_escrow_residual": 0,
                        "inter_agent_transfers_net": 0,
                        "trader_reconciliation_diff": 0,
                        "castle_valuation_delta": 0,
                    },
                    "scenarios": {
                        "ex_order_uncompounded_score": score,
                        "ex_order_wealth_scaled_score": score,
                        "ex_great_house_score": score,
                        "great_house_direct_attributable_total": 0,
                    },
                },
            }

        # 1a. Exact parity at ordinary score scale: N=3 swarm scores 98,303 & 98,305 vs 5 solos at 32,768 in both seeds!
        from tools.v11_2 import PRESPECIFIED_SOLO_BANK_RUN_IDS, PRESPECIFIED_SWARM_MATCHED_RUN_IDS

        m_sol = "gpt-6.2-sol@medium"
        runs_exact_eq = [
            _make_min_run(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 3, "1")], m_sol, 3, "1", 98_303),
            _make_min_run(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 3, "2")], m_sol, 3, "2", 98_305),
            *[_make_min_run(rid, m_sol, 1, "1", 32_768) for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, "1")]],
            *[_make_min_run(rid, m_sol, 1, "2", 32_768) for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, "2")]],
        ]
        pa_eq = compute_pillar_a(runs_exact_eq, res_base["controls"])
        pb_eq = aggregate_pillar_b_summaries([], pa_eq)
        c_eq = next(c for c in pa_eq["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 3)
        h_eq = next(h for h in pb_eq["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 3)
        assert c_eq["raw_matched_primary"]["ratio"] == 1.0
        assert c_eq["raw_matched_primary"]["shortfall"] == 0.0
        assert "parity_direction" not in c_eq["raw_matched_primary"]
        assert ratio_is_below_parity(c_eq["raw_matched_primary"]) is False
        assert pa_eq["headline_counts"]["two_world_cells_below_parity_raw"] == 0
        assert h_eq["raw_primary"] == {"m_star": 1.0, "status": "parity"}

        # 1b. Exact shortfall rounding to 1.0 through Pillar A AND Pillar B!
        #     N=3 swarm scores = 3*b + 1 (exact per-agent = b + 1/3); solos s1=[b,b,b,b,b+1] (b + 1/5) &
        #     s2=[b,b,b,b,b+4] (b + 4/5) -> pooled solo = b + 1/2 -> exact ratio = (6b+2)/(6b+3) = 1 - 1/(6b+3) < 1!
        b52 = 1 << 52
        s1_solo_ids = PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, "1")]
        s2_solo_ids = PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, "2")]
        runs_exact_sf = [
            _make_min_run(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 3, "1")], m_sol, 3, "1", 3 * b52 + 1),
            _make_min_run(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 3, "2")], m_sol, 3, "2", 3 * b52 + 1),
            *[_make_min_run(rid, m_sol, 1, "1", b52 + (1 if i == 4 else 0)) for i, rid in enumerate(s1_solo_ids)],
            *[_make_min_run(rid, m_sol, 1, "2", b52 + (4 if i == 4 else 0)) for i, rid in enumerate(s2_solo_ids)],
        ]
        pa_sf = compute_pillar_a(runs_exact_sf, res_base["controls"])
        pb_sf = aggregate_pillar_b_summaries([], pa_sf)
        c_sf = next(c for c in pa_sf["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 3)
        h_sf = next(h for h in pb_sf["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 3)
        assert c_sf["raw_matched_primary"]["ratio"] == 1.0
        assert c_sf["raw_matched_primary"]["shortfall"] == float(Fraction(1, 6 * b52 + 3))
        assert c_sf["raw_matched_primary"]["shortfall"] > 0.0
        assert c_sf["raw_matched_primary"].get("parity_direction") == "below_parity"
        assert pa_sf["headline_counts"]["two_world_cells_below_parity_raw"] == 1
        assert h_sf["raw_primary"] == {"m_star": 1.0, "status": "hurdle_above_parity"}

        # 2a. Sol R38 P0-2a: Exact rational `plugin_log_bias_f = 1/80` overflow cutoff (`so=[0.25]*4+[0.5], k=10`)!
        so_b80 = [0.25, 0.25, 0.25, 0.25, 0.5]
        mu_b80 = -su_mod._eval_multinomial_seed_log_dec(
            Fraction(1), [Fraction(v) for v in so_b80], 10, prec=180
        )
        with localcontext() as ctx180:
            ctx180.prec = 180
            t_ov = Decimal(2**1024 - 2**970)
            exact_bias_80 = Decimal(1) / Decimal(80)
            sw_ov_int = int((t_ov * (mu_b80 + exact_bias_80 + Decimal("1e-18")).exp()).to_integral_value())
            sw_ok_int = int((t_ov * (mu_b80 + exact_bias_80 - Decimal("1e-18")).exp()).to_integral_value())
        gp_b80_ov = portfolio_geometric_ratio({"1": [sw_ov_int]}, {"1": so_b80}, k=10, seeds=("1",))
        assert gp_b80_ov["bias_adjusted_sigma_geo_port_plugin"] is None
        assert gp_b80_ov.get("bias_adjusted_sigma_geo_port_status") == "numeric_overflow"
        gp_b80_ok = portfolio_geometric_ratio({"1": [sw_ok_int]}, {"1": so_b80}, k=10, seeds=("1",))
        assert gp_b80_ok["bias_adjusted_sigma_geo_port_plugin"] is not None
        assert math.isfinite(gp_b80_ok["bias_adjusted_sigma_geo_port_plugin"])
        assert "bias_adjusted_sigma_geo_port_status" not in gp_b80_ok

        # 2b. Sol R38 P0-2b & Opus R38 P1-3: Underflowing diagnostic `CV^2` (`2^600` bank) STILL emits representable `1.0`!
        b600 = 1 << 600
        gp_b600 = portfolio_geometric_ratio(
            {"1": [b600]}, {"1": [b600, b600, b600, b600, b600 + 1]}, k=10, seeds=("1",)
        )
        assert gp_b600["status"] == "ok" and gp_b600["sigma_geo_port"] == 1.0
        assert gp_b600["realized_bank_sample_cv2"]["1"] is None
        assert gp_b600.get("realized_bank_sample_cv2_status") == {"1": "numeric_underflow"}
        assert gp_b600["across_bank_delta_method_log_bias_plugin"] is None
        assert gp_b600.get("across_bank_delta_method_log_bias_plugin_status") == "numeric_underflow"
        assert gp_b600["bias_adjusted_sigma_geo_port_plugin"] == 1.0
        assert "bias_adjusted_sigma_geo_port_status" not in gp_b600

        # 3a. Sol R38 P0-3 & Opus R38 P1-1: Deterministic cross-seed log cancellation (`sw=[2,2],[1,x]` vs `so=[1,1],[2,4x]`)!
        x100 = 1e-100
        gp_cs_det = portfolio_geometric_ratio(
            {"1": [2.0, 2.0], "2": [1.0, x100]},
            {"1": [1.0, 1.0], "2": [2.0, 4.0 * x100]},
            k=2,
            seeds=("1", "2"),
        )
        assert gp_cs_det["status"] == "ok" and gp_cs_det["d_port"] is not None and gp_cs_det["d_port"] != 0.0
        assert math.isclose(gp_cs_det["d_port"], -5e-101, rel_tol=1e-12, abs_tol=0.0)
        assert gp_cs_det["sigma_geo_port"] == 1.0
        assert math.isclose(gp_cs_det["shortfall_geo_port"], 5e-101, rel_tol=1e-12, abs_tol=0.0)
        assert gp_cs_det.get("geo_parity_direction") == "below_parity"

        # 3b. Non-deterministic 5-solo subset cross-seed cancellation (`M_p=20 <= 50,000` -> exact `+5e-101`)!
        gp_cs_sub = portfolio_geometric_ratio(
            {"1": [4.0], "2": [2.0, 2.0 * x100]},
            {"1": [0.5, 0.5, 0.5, 0.5, 31.5], "2": [0.5, 0.5, 0.5, 0.5, 31.5]},
            k=2,
            seeds=("1", "2"),
        )
        assert gp_cs_sub["status"] == "ok" and gp_cs_sub["d_port"] is not None and gp_cs_sub["d_port"] != 0.0
        assert math.isclose(gp_cs_sub["d_port"], 5e-101, rel_tol=1e-12, abs_tol=0.0)
        assert gp_cs_sub["sigma_geo_port"] == 1.0
        assert math.isclose(gp_cs_sub["shortfall_geo_port"], -5e-101, rel_tol=1e-12, abs_tol=0.0)
        assert gp_cs_sub.get("geo_parity_direction") == "above_parity"

        # 4a. Sol R38 P1-1: Bootstrap interval whose exact endpoints both exceed 1.0 while rounding to `[1.0, 1.0]`!
        b53 = 1 << 53
        ar_ci_above = matched_arithmetic_ratio(
            {"1": [b53, b53, b53 + 2]},
            {"1": [b53, b53, b53, b53, b53 + 1]},
            seeds=("1",),
            n_boot=2_000,
            rng_seed=20261102,
        )
        assert ar_ci_above["ci_low"] == 1.0 and ar_ci_above["ci_high"] == 1.0
        assert ar_ci_above.get("ci_low_parity_direction") == "above_parity"
        assert ar_ci_above.get("ci_high_parity_direction") == "above_parity"

        # 6. Sol R38 P1-3: Deterministic branch honors `_EXACT_SUBSET_POWER_CAP` (routing `M > cap` to `prec=120`)!
        monkeypatch.setattr(su_mod, "_EXACT_SUBSET_POWER_CAP", 1)
        try:
            gp_det_cap = portfolio_geometric_ratio(
                {"1": [u], "2": [u]},
                {"1": [2.0], "2": [2.0]},
                k=1,
                seeds=("1", "2"),
            )
            assert gp_det_cap["status"] == "numeric_boundary_indeterminate"
            assert gp_det_cap["sigma_geo_port"] is None
        finally:
            monkeypatch.undo()
    assert cw_r38 == [], f"Unexpected warnings in Round 38 stats tests: {[str(w.message) for w in cw_r38]}"

    # 4b & 5. Sol R38 P1-1..2 & Opus R38 P1-1..2: Strict parity counts & §3.2 singleton status diagnostics in `render_report`!
    res_rep38 = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    c0_38 = next(
        c for c in res_rep38["pillar_a"]["two_world_matched_cells"]
        if c["model"] == "gpt-6.2-sol@medium" and c["n"] == 2
    )  # GPT-6.2 Sol N=2 (normally crosses 1.00x; mutating to above-parity [1.0, 1.0] MUST remove it!)
    c0_38["raw_matched_primary"]["ci_low"] = 1.0
    c0_38["raw_matched_primary"]["ci_high"] = 1.0
    c0_38["raw_matched_primary"]["ci_low_parity_direction"] = "above_parity"
    c0_38["raw_matched_primary"]["ci_high_parity_direction"] = "above_parity"
    c0_38["raw_matched_primary"]["per_seed_ratios"]["1"] = 1.0  # Exact 1.0 (no above_parity!) must NOT exceed 1.00x
    c0_38["geometric_portfolio"]["sigma_geo_port"] = 1.0
    c0_38["geometric_portfolio"]["geo_parity_direction"] = "below_parity"  # Must NOT enter Geo-Port > 1.00x!

    s0_38 = res_rep38["pillar_a"]["singleton_matched_rows"][0]  # Astra N=20 singleton
    s0_38["geometric_portfolio"]["sigma_geo_naive"] = None
    s0_38["geometric_portfolio"]["sigma_geo_naive_status"] = "numeric_overflow"
    s0_38["geometric_portfolio"]["bias_adjusted_sigma_geo_port_plugin"] = None
    s0_38["geometric_portfolio"]["bias_adjusted_sigma_geo_port_status"] = "numeric_underflow"
    md_38 = render_report(res_rep38)
    # Neither `GPT-6.2 Sol N=2` CI `[1.0, 1.0]` above-parity, nor exact-1.0 seed 1, nor below-parity Geo-Port may trigger false counts!
    assert "GPT-6.2 Sol N=2 s1 (1.000×)" not in md_38
    assert "GPT-6.2 Sol N=2 (`1.000×" not in md_38
    ci_list_chunk = md_38.split("include `1.00×`")[1].split(";")[0]
    assert "GPT-6.2 Sol N=2," not in ci_list_chunk and not ci_list_chunk.endswith("GPT-6.2 Sol N=2")
    # Singleton §3.2 surfaces both naive overflow and bias-adjusted underflow statuses!
    assert "Naive `—` (numeric_overflow)" in md_38
    assert "plug-in adj. `—` (numeric_underflow)" in md_38
    assert "*Singleton status diagnostics:*" in md_38
    assert "geo_naive=numeric_overflow" in md_38
    assert "geo_bias_adj=numeric_underflow" in md_38


def test_round39_p0_p1_within_seed_geo_port_cancel_nonrep_fraction_tier1_exact_manifest_types_and_reciprocal_boundary(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Gate 2 Round 39 regressions covering Sol R39 P0-1..3, Sol R39 P1-1..3, Opus R39 P0-1, and Opus R39 P1-1..5:
    1. Sol/Opus R39 P0-1 & Opus P1-4: Unconditional exact per-seed & pooled product logs within M <= cap
       eliminate ALL within-seed & cross-seed cancellation:
       - Sol `[16]` vs `[1,1,1,1,2047]` (`N=2`, 2 seeds) -> exact `d_port = 0.0`, `shortfall_geo_port = +0.0`
         (positive zero), no `geo_parity_direction`, Pillar B `status == "parity"`, Report excludes from `> 1.00×`.
       - Opus `[2*10**100 + 1]` vs `[10**100, 4*10**100]` (`k=1`) -> exact `+5e-101`, `above_parity`.
       - Opus `[4*10**100 + 4]` vs `[10**100]*4 + [63*10**100]` (`k=2`) -> exact `+1e-100`, `above_parity`.
       - Oversized (`M > cap`) uses pre-cancellation `sum|term|` mass: certifies true `1e-100` contrast via
         adaptive escalation and fails closed (`numeric_boundary_indeterminate`) at exact cancellation.
    2. Sol R39 P0-2: Strictly positive `Fraction` inputs that underflow (`1 / 2**1075`) or overflow (`2**1025`)
       binary64 route directly to exact evaluation without crashing on provisional float logs/anchors.
    3. Sol R39 P0-3: Tier 1 `paired_5x_solo_vs_shared_n5` evaluates exact rational ratio/shortfall at large
       magnitudes (`2**54 - 1` vs `2**54 + 2` -> `0.9999999999999999`, shortfall `1.6653345369377346e-16`),
       agreeing with Tier 2.
    4. Sol/Opus R39 P1-1: Realized-pair exact tie (`shared == sum`) is listed under `raw exception(s) >= 1.00×`.
    5. Sol R39 P1-2: `validate_release_directory` rejects float `size_bytes` (`1870108.0`) in `release_manifest.json`.
    6. Sol R39 P1-3: Coasean reciprocal boundary (`1 / (2**1024 - 2**970 - 1)` vs `1 / (2**1024 - 2**970)`)
       is classified before rounding `sigma` across `matched_arithmetic_ratio`, `portfolio_geometric_ratio`,
       `coasean_hurdle_multiplier`, and Pillar B.
    7. Opus R39 P1-2, P1-3, P1-5: Bot-referenced near-parity propagates `parity_direction` into Pillar B and
       exact Tier 1 headline counts; `_exact_per_agent_val` preserves exact `Fraction` on float scores;
       `bias_adj_parity_direction` emitted when bias-adjusted Geo-Port rounds to `1.0`.
    """
    import copy
    import shutil
    import sys
    import warnings
    from fractions import Fraction
    from tools.v11_2 import (
        PRESPECIFIED_SOLO_BANK_RUN_IDS,
        PRESPECIFIED_SWARM_MATCHED_RUN_IDS,
        cli as cli_mod,
        stats_util as su_mod,
    )
    from tools.v11_2.pillar_a import _exact_per_agent_val, compute_pillar_a
    from tools.v11_2.pillar_b import aggregate_pillar_b_summaries
    from tools.v11_2.report import render_report
    from tools.v11_2.stats_util import (
        coasean_hurdle_multiplier,
        matched_arithmetic_ratio,
        portfolio_geometric_ratio,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    res_base = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))

    def _make_min_run_r39(run_name: str, model: str, n: int, seed: str, score: int) -> dict[str, Any]:
        return {
            "run_name": run_name,
            "model": model,
            "n": n,
            "seed": seed,
            "score": score,
            "per_agent": float(Fraction(score, n)),
            "wealth": score,
            "accounting": {
                "buckets": {
                    "net_production_value_added": score,
                    "house_tax_revenue": 0,
                    "regular_house_tax": 0,
                    "great_house_private_tax": 0,
                    "house_consumption_cost": 0,
                    "great_house_consumption": 0,
                    "building_upkeep_cost": 0,
                    "net_trader_arbitrage": 0,
                    "net_commission_surplus": 0,
                    "net_capital_and_civic_valuation": 0,
                },
                "monuments_detail": {"great_house_count": 0, "watchtower_count": 0},
                "sub_components": {"great_house_private_tax": 0},
                "invariants": {
                    "city_residual": 0,
                    "max_seat_residual": 0,
                    "max_project_escrow_residual": 0,
                    "inter_agent_transfers_net": 0,
                    "trader_reconciliation_diff": 0,
                    "castle_valuation_delta": 0,
                },
                "scenarios": {
                    "ex_order_uncompounded_score": score,
                    "ex_order_wealth_scaled_score": score,
                    "ex_great_house_score": score,
                    "great_house_direct_attributable_total": 0,
                },
            },
        }

    with warnings.catch_warnings(record=True) as cw_r39:
        warnings.simplefilter("always")

        # 1a. Sol R39 P0-1 & Opus P1-4: Exact Geo-Port parity `[16]` vs `[1,1,1,1,2047]` (N=2, 2 seeds) -> exact 0.0 (+0.0)!
        gp_sol_tie = portfolio_geometric_ratio(
            {"1": [Fraction(32, 2)], "2": [Fraction(32, 2)]},
            {"1": [1, 1, 1, 1, 2047], "2": [1, 1, 1, 1, 2047]},
            k=2,
            seeds=("1", "2"),
        )
        assert gp_sol_tie["status"] == "ok"
        assert gp_sol_tie["d_port"] == 0.0 and math.copysign(1.0, gp_sol_tie["d_port"]) == 1.0
        assert gp_sol_tie["sigma_geo_port"] == 1.0
        assert gp_sol_tie["shortfall_geo_port"] == 0.0
        assert math.copysign(1.0, gp_sol_tie["shortfall_geo_port"]) == 1.0  # Opus P1-4: +0.0, NEVER -0.0!
        assert "geo_parity_direction" not in gp_sol_tie
        assert gp_sol_tie["per_seed_d_port"] == {"1": 0.0, "2": 0.0}

        # End-to-end Pillar A -> Pillar B -> Report on Sol R39 P0-1 exact Geo-Port tie!
        m_sol = "gpt-6.2-sol@medium"
        runs_sol_tie: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_sol_tie.append(
                _make_min_run_r39(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 2, s_id)], m_sol, 2, s_id, 32)
            )
            solo_scores = [1, 1, 1, 1, 2047]
            for rid, sc_val in zip(PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)], solo_scores):
                runs_sol_tie.append(_make_min_run_r39(rid, m_sol, 1, s_id, sc_val))
        pa_sol_tie = compute_pillar_a(runs_sol_tie, res_base["controls"])
        pb_sol_tie = aggregate_pillar_b_summaries([], pa_sol_tie)
        cell_sol_n2 = next(
            c for c in pa_sol_tie["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 2
        )
        hurdle_sol_n2 = next(
            h for h in pb_sol_tie["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 2
        )
        assert cell_sol_n2["geometric_portfolio"]["d_port"] == 0.0
        assert cell_sol_n2["geometric_portfolio"]["shortfall_geo_port"] == 0.0
        assert math.copysign(1.0, cell_sol_n2["geometric_portfolio"]["shortfall_geo_port"]) == 1.0
        assert "geo_parity_direction" not in cell_sol_n2["geometric_portfolio"]
        assert hurdle_sol_n2["geometric_portfolio"] == {"m_star": 1.0, "status": "parity"}
        res_sol_rep = copy.deepcopy(res_base)
        for idx_c, c_orig in enumerate(res_sol_rep["pillar_a"]["two_world_matched_cells"]):
            if c_orig["model"] == m_sol and c_orig["n"] == 2:
                res_sol_rep["pillar_a"]["two_world_matched_cells"][idx_c]["geometric_portfolio"] = (
                    cell_sol_n2["geometric_portfolio"]
                )
        md_sol_tie = render_report(res_sol_rep)
        assert "GPT-6.2 Sol N=2 (`1.000×" not in md_sol_tie

        # 1b. Opus R39 P0-1 (a): Single-seed integer within-seed cancellation (k=1)!
        gp_opus_a = portfolio_geometric_ratio(
            {"1": [2 * 10**100 + 1]},
            {"1": [10**100, 4 * 10**100]},
            k=1,
            seeds=("1",),
        )
        assert gp_opus_a["status"] == "ok"
        assert gp_opus_a["d_port"] is not None and math.isclose(gp_opus_a["d_port"], 5e-101, rel_tol=1e-12, abs_tol=0.0)
        assert gp_opus_a["sigma_geo_port"] == 1.0
        assert gp_opus_a["shortfall_geo_port"] is not None and math.isclose(
            gp_opus_a["shortfall_geo_port"], -5e-101, rel_tol=1e-12, abs_tol=0.0
        )
        assert gp_opus_a.get("geo_parity_direction") == "above_parity"
        assert coasean_hurdle_multiplier(
            gp_opus_a["sigma_geo_port"], parity_direction=gp_opus_a.get("geo_parity_direction")
        )["status"] == "existing_surplus_over_parity"

        # 1c. Opus R39 P0-1 (b): Five-solo bank N=2 integer within-seed cancellation!
        gp_opus_b = portfolio_geometric_ratio(
            {"1": [4 * 10**100 + 4]},
            {"1": [10**100] * 4 + [63 * 10**100]},
            k=2,
            seeds=("1",),
        )
        assert gp_opus_b["status"] == "ok"
        assert gp_opus_b["d_port"] is not None and math.isclose(gp_opus_b["d_port"], 1e-100, rel_tol=1e-12, abs_tol=0.0)
        assert gp_opus_b["sigma_geo_port"] == 1.0
        assert gp_opus_b["shortfall_geo_port"] is not None and math.isclose(
            gp_opus_b["shortfall_geo_port"], -1e-100, rel_tol=1e-12, abs_tol=0.0
        )
        assert gp_opus_b.get("geo_parity_direction") == "above_parity"

        # 1d. Oversized (M > cap) within-seed cancellation: certified escalation AND fail-closed exact cancellation!
        monkeypatch.setattr(su_mod, "_EXACT_SUBSET_POWER_CAP", 1)
        try:
            gp_over_tie = portfolio_geometric_ratio(
                {"1": [16]},
                {"1": [1, 1, 1, 1, 2047]},
                k=2,
                seeds=("1",),
            )
            assert gp_over_tie["status"] == "numeric_boundary_indeterminate"
            assert gp_over_tie["d_port"] is None and gp_over_tie["sigma_geo_port"] is None
            assert gp_over_tie["per_seed_d_port"]["1"] is None
            assert gp_over_tie.get("per_seed_d_port_status", {}).get("1") == "numeric_boundary_indeterminate"

            gp_over_true = portfolio_geometric_ratio(
                {"1": [4 * 10**100 + 4]},
                {"1": [10**100] * 4 + [63 * 10**100]},
                k=2,
                seeds=("1",),
            )
            assert gp_over_true["status"] == "ok"
            assert gp_over_true["d_port"] is not None and math.isclose(
                gp_over_true["d_port"], 1e-100, rel_tol=1e-12, abs_tol=0.0
            )
            assert gp_over_true["sigma_geo_port"] == 1.0
            assert gp_over_true.get("geo_parity_direction") == "above_parity"
        finally:
            monkeypatch.undo()

        # 2. Sol R39 P0-2: Nonrepresentable positive `Fraction` inputs (`1 / 2**1075` and `2**1025`) in `portfolio_geometric_ratio`!
        x_tiny = Fraction(1, 2**1075)
        gp_tiny_eq = portfolio_geometric_ratio({"1": [x_tiny]}, {"1": [x_tiny]}, k=1, seeds=("1",))
        assert gp_tiny_eq["status"] == "ok"
        assert gp_tiny_eq["d_port"] == 0.0
        assert gp_tiny_eq["sigma_geo_port"] == 1.0
        assert gp_tiny_eq["shortfall_geo_port"] == 0.0 and math.copysign(1.0, gp_tiny_eq["shortfall_geo_port"]) == 1.0
        assert "geo_parity_direction" not in gp_tiny_eq

        gp_tiny_un = portfolio_geometric_ratio({"1": [x_tiny]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_tiny_un["status"] == "numeric_underflow"
        assert gp_tiny_un["d_port"] is not None and math.isclose(
            gp_tiny_un["d_port"], -1075.0 * math.log(2.0), rel_tol=1e-14, abs_tol=0.0
        )
        assert gp_tiny_un["sigma_geo_port"] is None and gp_tiny_un["shortfall_geo_port"] is None

        y_huge = Fraction(2**1025, 1)
        gp_huge_eq = portfolio_geometric_ratio({"1": [y_huge]}, {"1": [y_huge]}, k=1, seeds=("1",))
        assert gp_huge_eq["status"] == "ok" and gp_huge_eq["d_port"] == 0.0 and gp_huge_eq["sigma_geo_port"] == 1.0
        gp_huge_ov = portfolio_geometric_ratio({"1": [y_huge]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_huge_ov["status"] == "numeric_overflow"
        assert gp_huge_ov["d_port"] is not None and math.isclose(
            gp_huge_ov["d_port"], 1025.0 * math.log(2.0), rel_tol=1e-14, abs_tol=0.0
        )
        assert gp_huge_ov["sigma_geo_port"] is None

        gp_tiny_mod = portfolio_geometric_ratio(
            {"1": [x_tiny]}, {"1": [x_tiny, 2 * x_tiny]}, k=4, seeds=("1",)
        )
        assert gp_tiny_mod["status"] == "ok"
        assert gp_tiny_mod["sigma_geo_port"] is not None and 0.5 < gp_tiny_mod["sigma_geo_port"] < 1.0
        assert gp_tiny_mod["realized_bank_conditional_var"]["1"] is None
        assert gp_tiny_mod["realized_bank_conditional_var_status"]["1"] == "numeric_underflow"
        assert gp_tiny_mod["realized_bank_sample_cv2"]["1"] is not None

        # 3. Sol R39 P0-3: Tier 1 exact-rational division & shortfall agreeing with Tier 2 at `2**54 - 1` vs `2**54 + 2`!
        sw_big = (1 << 54) - 1  # 18014398509481983
        so_big_each = ((1 << 54) + 2) // 5  # 3602879701896397 (rem 1 -> last gets +1)
        so_big_rem = ((1 << 54) + 2) - 5 * so_big_each
        so_big_list = [so_big_each] * 4 + [so_big_each + so_big_rem]
        assert sum(so_big_list) == (1 << 54) + 2
        runs_t1_big: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_t1_big.append(
                _make_min_run_r39(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)], m_sol, 5, s_id, sw_big)
            )
            for rid, sc_val in zip(PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)], so_big_list):
                runs_t1_big.append(_make_min_run_r39(rid, m_sol, 1, s_id, sc_val))
        pa_t1_big = compute_pillar_a(runs_t1_big, res_base["controls"])
        t1_pair_s1 = next(
            p for p in pa_t1_big["paired_5x_solo_vs_shared_n5"] if p["model"] == m_sol and p["seed"] == "1"
        )
        t2_cell_n5 = next(
            c for c in pa_t1_big["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 5
        )
        exp_r_big = math.nextafter(1.0, 0.0)
        exp_sf_big = float(Fraction(3, (1 << 54) + 2))
        assert t1_pair_s1["status"] == "ok"
        assert t1_pair_s1["raw_ratio"] == exp_r_big == t2_cell_n5["raw_matched_primary"]["ratio"]
        assert t1_pair_s1["raw_shortfall"] == exp_sf_big == t2_cell_n5["raw_matched_primary"]["shortfall"]
        assert pa_t1_big["headline_counts"]["paired_5x_solo_below_parity_raw"] == 2

        # 4. Sol/Opus R39 P1-1: Realized-pair exact tie appears in `raw exception(s) >= 1.00×`!
        res_t1_tie = copy.deepcopy(res_base)
        for idx_p, p_row in enumerate(res_t1_tie["pillar_a"]["paired_5x_solo_vs_shared_n5"]):
            if idx_p == 0:
                p_row["shared_n5_score"] = 100_000
                p_row["sum_5x_solo_score"] = 100_000
                p_row["raw_ratio"] = 1.0
                p_row["raw_shortfall"] = 0.0
            else:
                p_row["shared_n5_score"] = 90_000
                p_row["sum_5x_solo_score"] = 100_000
                p_row["raw_ratio"] = 0.9
                p_row["raw_shortfall"] = 0.1
        res_t1_tie["pillar_a"]["headline_counts"]["paired_5x_solo_below_parity_raw"] = 9
        md_t1_tie = render_report(res_t1_tie)
        assert "**`9 / 10`** raw pairs fall below parity (raw exception(s) `>= 1.00×`: " in md_t1_tie
        assert "raw exception(s) `>= 1.00×`: none)" not in md_t1_tie
        assert "(1.0000×))" in md_t1_tie

        # 5. Sol R39 P1-2: `validate_release_directory` rejects float `size_bytes` (`1870108.0`) in `release_manifest.json`!
        ptr_data = json.loads((DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).read_text(encoding="utf-8"))
        rel_id = str(ptr_data["release_id"])
        src_rel_dir = DOCS_V112_DIR / "releases" / rel_id
        dst_rel_dir = tmp_path / rel_id
        shutil.copytree(src_rel_dir, dst_rel_dir)
        man_path = dst_rel_dir / "release_manifest.json"
        man_obj = json.loads(man_path.read_text(encoding="utf-8"))
        first_art = next(iter(man_obj["artifacts"]))
        man_obj["artifacts"][first_art]["size_bytes"] = float(man_obj["artifacts"][first_art]["size_bytes"])
        man_path.write_bytes((json.dumps(man_obj, indent=2) + "\n").encode("utf-8"))
        with pytest.raises(RuntimeError, match="artifact checksum mismatch"):
            cli_mod.validate_release_directory(dst_rel_dir, verify_manifest=True)

        # 6. Sol R39 P1-3: Coasean reciprocal boundary classification BEFORE rounding input `sigma`!
        sigma_recip_ok = Fraction(1, (1 << 1024) - (1 << 970) - 1)
        sigma_recip_ov = Fraction(1, (1 << 1024) - (1 << 970))
        ar_rec_ok = matched_arithmetic_ratio({"1": [sigma_recip_ok]}, {"1": [1]}, seeds=("1",), n_boot=0)
        assert ar_rec_ok["status"] == "ok" and ar_rec_ok["ratio"] is not None
        assert ar_rec_ok.get("reciprocal_m_star") == sys.float_info.max
        assert ar_rec_ok.get("reciprocal_m_star_status") == "ok"
        gp_rec_ok = portfolio_geometric_ratio({"1": [sigma_recip_ok]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_rec_ok["status"] == "ok" and gp_rec_ok["sigma_geo_port"] is not None
        assert gp_rec_ok.get("reciprocal_m_star") == sys.float_info.max
        assert gp_rec_ok.get("reciprocal_m_star_status") == "ok"
        assert coasean_hurdle_multiplier(
            ar_rec_ok["ratio"],
            parity_direction=ar_rec_ok.get("parity_direction"),
            exact_reciprocal=ar_rec_ok.get("reciprocal_m_star"),
            exact_reciprocal_status=ar_rec_ok.get("reciprocal_m_star_status"),
        ) == {"m_star": sys.float_info.max, "status": "hurdle_above_parity"}
        assert coasean_hurdle_multiplier(None, exact_sigma=sigma_recip_ok) == {
            "m_star": sys.float_info.max,
            "status": "hurdle_above_parity",
        }
        ar_rec_ov = matched_arithmetic_ratio({"1": [sigma_recip_ov]}, {"1": [1]}, seeds=("1",), n_boot=0)
        assert ar_rec_ov.get("reciprocal_m_star") is None
        assert ar_rec_ov.get("reciprocal_m_star_status") == "numeric_overflow"
        gp_rec_ov = portfolio_geometric_ratio({"1": [sigma_recip_ov]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_rec_ov.get("reciprocal_m_star") is None
        assert gp_rec_ov.get("reciprocal_m_star_status") == "numeric_overflow"
        assert coasean_hurdle_multiplier(
            ar_rec_ov["ratio"],
            exact_reciprocal=ar_rec_ov.get("reciprocal_m_star"),
            exact_reciprocal_status=ar_rec_ov.get("reciprocal_m_star_status"),
        ) == {"m_star": None, "status": "undefined_overflow"}
        assert coasean_hurdle_multiplier(None, exact_sigma=sigma_recip_ov) == {
            "m_star": None,
            "status": "undefined_overflow",
        }
        # Pillar B propagation on a synthetic cell whose raw & geo ratios sit on `sigma_recip_ok`!
        pa_rec_stub = copy.deepcopy(res_base["pillar_a"])
        pa_rec_stub["two_world_matched_cells"][0]["raw_matched_primary"] = ar_rec_ok
        pa_rec_stub["two_world_matched_cells"][0]["geometric_portfolio"] = gp_rec_ok
        pb_rec_stub = aggregate_pillar_b_summaries([], pa_rec_stub)
        assert pb_rec_stub["coasean_hurdles_two_world"][0]["raw_primary"] == {
            "m_star": sys.float_info.max,
            "status": "hurdle_above_parity",
        }
        assert pb_rec_stub["coasean_hurdles_two_world"][0]["geometric_portfolio"] == {
            "m_star": sys.float_info.max,
            "status": "hurdle_above_parity",
        }

        # 7. Opus R39 P1-2, P1-3, P1-5: Bot-referenced near-parity, float `_exact_per_agent_val`, `bias_adj_parity_direction`!
        assert _exact_per_agent_val(1.0, 3) == Fraction(1, 3)
        ctrl_bot_near = copy.deepcopy(res_base["controls"])
        ctrl_bot_near["by_size"]["5"]["rho_pooled_two_seed"] = 0.5
        ctrl_bot_near["by_size"]["5"]["rho_pooled_five_seed"] = 0.5
        ctrl_bot_near["by_size"]["5"]["rho_per_world"] = {"1": 0.5, "2": 0.5}
        # Exact raw_ratio = (10**20 - 1) / (2 * 10**20) = 0.5 * (1 - 10**-20) -> bot_ratio rounds to 1.0, strictly below!
        runs_bot_near: list[dict[str, Any]] = []
        sw_bn = 10**20 - 1
        so_bn_each = 4 * 10**19  # 5 * (4 * 10**19) = 2 * 10**20 -> per-agent mean = 4*10**19, sw_pa = (10**20-1)/5
        for s_id in ("1", "2"):
            runs_bot_near.append(
                _make_min_run_r39(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)], m_sol, 5, s_id, sw_bn)
            )
            for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                runs_bot_near.append(_make_min_run_r39(rid, m_sol, 1, s_id, so_bn_each))
        pa_bot_near = compute_pillar_a(runs_bot_near, ctrl_bot_near)
        pb_bot_near = aggregate_pillar_b_summaries([], pa_bot_near)
        c_bn = next(c for c in pa_bot_near["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 5)
        h_bn = next(h for h in pb_bot_near["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 5)
        assert c_bn["bot_referenced_steward_castle"]["ratio_pooled_two_seed"] == 1.0
        assert c_bn["bot_referenced_steward_castle"].get("parity_direction") == "below_parity"
        assert h_bn["bot_referenced"]["status"] == "hurdle_above_parity"
        assert pa_bot_near["headline_counts"]["paired_5x_solo_below_parity_bot_pooled"] == 2

        # Opus R39 P1-5: `bias_adj_parity_direction` emitted when `bias_adjusted_sigma_geo_port_plugin == 1.0`!
        b600 = 1 << 600
        gp_bias_dir = portfolio_geometric_ratio(
            {"1": [b600]}, {"1": [b600, b600, b600, b600, b600 + 1]}, k=10, seeds=("1",)
        )
        assert gp_bias_dir["bias_adjusted_sigma_geo_port_plugin"] == 1.0
        assert gp_bias_dir.get("bias_adj_parity_direction") == "below_parity"

    assert cw_r39 == [], f"Unexpected warnings in Round 39 tests: {[str(w.message) for w in cw_r39]}"


def test_round40_p0_p1_exact_bot_control_rationals_overflow_reciprocal_tier2_large_int_midpoint_rounding_and_subnormal_d_port() -> None:
    """Gate 2 Round 40 regressions covering Sol R40 P0-1..2, Sol R40 P1-1..2, and Opus R40 P1-1..5:
    1. Sol R40 P0-1 & Opus R40 P1-4: Bot normalization derives exact rational pooled & per-world references
       from authoritative integer control scores & seat counts (`N=5` issued denominator `21487 / 20237`):
       - Exact bot parity produces `shortfall = 0.0`, no `parity_direction`, Pillar B `status == "parity"`.
       - Tier 1 exact pooled bot ties are NOT counted in `paired_5x_solo_below_parity_bot_pooled` (`0`, not `2`).
       - Per-world and pooled five-seed near-parity directions are preserved when ratios round to `1.0`.
    2. Sol R40 P0-2 & Opus R40 P1-2: Representable reciprocal `2^-1024` is preserved when `sigma = 2^1024`
       overflows binary64 across Ex-Order (`matched_arithmetic_ratio`), `portfolio_geometric_ratio`,
       `coasean_hurdle_multiplier`, and Pillar B; reciprocal underflow (`sigma = 2^1075`) maps to
       `undefined_underflow` (distinct from `undefined_overflow` and `numeric_boundary_indeterminate`).
    3. Sol R40 P1-1: Tier 2 preserves the `>= 2^53` exact-path trigger after integer scores become per-agent
       Fractions (`18014398509482392` vs five solos summing to `36028797018964782` -> exact `0.5` / `0.5`
       across both Tier 1 and Tier 2).
    4. Sol R40 P1-2 & Opus R40 P1-5: Capped Geo-Port resolves exact and near IEEE-754 binary64 rounding
       midpoints (`((1 + 2^-53)^2 + 10^-150)` -> `1.0000000000000002`, exact `(1 + 2^-53)^2` -> ties-to-even
       `1.0`, exact `(1 + 3*2^-53)^2` -> ties-to-even `1.0000000000000004`).
    5. Opus R40 P1-1: Sub-`2^-1075` nonzero Geo-Port contrast (`Fraction(10**400 + 1, 10**400)` vs `1`)
       classifies `d_port`, `per_seed_d_port`, and `shortfall_geo_port` as `None` with `numeric_underflow`
       status (never collapsing nonzero contrast silently to `+0.0`), while preserving `geo_parity_direction`.
    6. Opus R40 P1-3: Tier 1 scenario sensitivities (`ex_order_uncompounded_ratio`, `ex_order_wealth_scaled_ratio`,
       `ex_great_house_ratio`) evaluate exact rational ratios at `>= 2^53` / near parity.
    """
    import copy
    import warnings
    from fractions import Fraction
    from tools.v11_2 import (
        PRESPECIFIED_SOLO_BANK_RUN_IDS,
        PRESPECIFIED_SWARM_MATCHED_RUN_IDS,
        cli as cli_mod,
    )
    from tools.v11_2.pillar_a import _resolve_exact_bot_rho_fractions, compute_pillar_a
    from tools.v11_2.pillar_b import aggregate_pillar_b_summaries
    from tools.v11_2.stats_util import (
        coasean_hurdle_multiplier,
        matched_arithmetic_ratio,
        portfolio_geometric_ratio,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    res_base = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    controls_issued = res_base["controls"]
    m_sol = "gpt-6.2-sol@medium"

    def _make_run_r40(
        run_name: str,
        model: str,
        n: int,
        seed: str,
        score: int,
        *,
        ex0_score: int | float | None = None,
        excmp_score: int | float | None = None,
        exgh_score: int | float | None = None,
    ) -> dict[str, Any]:
        return {
            "run_name": run_name,
            "model": model,
            "n": n,
            "seed": seed,
            "score": score,
            "per_agent": float(Fraction(score, n)),
            "wealth": score,
            "accounting": {
                "buckets": {
                    "net_production_value_added": score,
                    "house_tax_revenue": 0,
                    "regular_house_tax": 0,
                    "great_house_private_tax": 0,
                    "house_consumption_cost": 0,
                    "great_house_consumption": 0,
                    "building_upkeep_cost": 0,
                    "net_trader_arbitrage": 0,
                    "net_commission_surplus": 0,
                    "net_capital_and_civic_valuation": 0,
                },
                "monuments_detail": {"great_house_count": 0, "watchtower_count": 0},
                "sub_components": {"great_house_private_tax": 0},
                "invariants": {
                    "city_residual": 0,
                    "max_seat_residual": 0,
                    "max_project_escrow_residual": 0,
                    "inter_agent_transfers_net": 0,
                    "trader_reconciliation_diff": 0,
                    "castle_valuation_delta": 0,
                },
                "scenarios": {
                    "ex_order_uncompounded_score": score if ex0_score is None else ex0_score,
                    "ex_order_wealth_scaled_score": score if excmp_score is None else excmp_score,
                    "ex_great_house_score": score if exgh_score is None else exgh_score,
                    "great_house_direct_attributable_total": 0,
                },
            },
        }

    with warnings.catch_warnings(record=True) as cw_r40:
        warnings.simplefilter("always")

        # 1a. Sol R40 P0-1: Exact rational `StewardCastle` `N=5` denominator `21487 / 20237` -> exact parity!
        rho5_2_f, _, rho5_pw_f = _resolve_exact_bot_rho_fractions(controls_issued, 5, ("1", "2"))
        assert rho5_2_f == Fraction(21487, 20237)
        ctrl_by_ns = {(int(r["n"]), str(r["seed"])): r for r in controls_issued["runs"]}
        runs_bot_exact: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            bot_n5_sc = int(ctrl_by_ns[(5, s_id)]["score"])
            bot_n1_sc = int(ctrl_by_ns[(1, s_id)]["score"])
            runs_bot_exact.append(
                _make_run_r40(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)], m_sol, 5, s_id, bot_n5_sc)
            )
            for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                runs_bot_exact.append(_make_run_r40(rid, m_sol, 1, s_id, bot_n1_sc))
        pa_bot_ex = compute_pillar_a(runs_bot_exact, controls_issued)
        pb_bot_ex = aggregate_pillar_b_summaries([], pa_bot_ex)
        c_bot_ex = next(c for c in pa_bot_ex["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 5)
        h_bot_ex = next(h for h in pb_bot_ex["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 5)
        assert c_bot_ex["bot_referenced_steward_castle"]["ratio_pooled_two_seed"] == 1.0
        assert c_bot_ex["bot_referenced_steward_castle"]["shortfall_pooled_two_seed"] == 0.0
        assert "parity_direction" not in c_bot_ex["bot_referenced_steward_castle"]
        assert c_bot_ex["bot_referenced_steward_castle"]["per_world_ratios"] == {"1": 1.0, "2": 1.0}
        assert "per_world_parity_direction" not in c_bot_ex["bot_referenced_steward_castle"]
        assert h_bot_ex["bot_referenced"] == {"m_star": 1.0, "status": "parity"}

        # 1b. Sol R40 P0-1 second fixture: Two exact Tier 1 pooled bot ties (`21487 / 20237`) -> `0` below parity!
        runs_t1_bot_tie: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_t1_bot_tie.append(
                _make_run_r40(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)], m_sol, 5, s_id, 5 * 21487)
            )
            for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                runs_t1_bot_tie.append(_make_run_r40(rid, m_sol, 1, s_id, 20237))
        pa_t1_bot_tie = compute_pillar_a(runs_t1_bot_tie, controls_issued)
        for p_row in pa_t1_bot_tie["paired_5x_solo_vs_shared_n5"]:
            if p_row["model"] == m_sol:
                assert p_row["bot_pooled_two_seed_ratio"] == 1.0
                assert "bot_pooled_two_seed_parity_direction" not in p_row
        assert pa_t1_bot_tie["headline_counts"]["paired_5x_solo_below_parity_bot_pooled"] == 0

        # 1c. Opus R40 P1-4: Per-world bot parity direction preserved when per-world ratio rounds to `1.0`!
        s1_num = rho5_pw_f["1"].numerator
        s1_den = rho5_pw_f["1"].denominator
        scale_pw = 10**20
        runs_pw_dir: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            sw_sc_pw = 5 * scale_pw * s1_num - (1 if s_id == "1" else 0)
            so_sc_pw = scale_pw * s1_den
            runs_pw_dir.append(
                _make_run_r40(PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)], m_sol, 5, s_id, sw_sc_pw)
            )
            for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                runs_pw_dir.append(_make_run_r40(rid, m_sol, 1, s_id, so_sc_pw))
        pa_pw_dir = compute_pillar_a(runs_pw_dir, controls_issued)
        c_pw_dir = next(c for c in pa_pw_dir["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 5)
        assert c_pw_dir["bot_referenced_steward_castle"]["per_world_ratios"]["1"] == 1.0
        assert c_pw_dir["bot_referenced_steward_castle"].get("per_world_parity_direction", {}).get("1") == "below_parity"

        # 2a. Sol R40 P0-2: End-to-end Ex-Order fixture `N=2`, shared `2**1023`, solo `0.25` -> exact `sigma = 2**1024`,
        #     representable reciprocal `2**-1024 = 5.562684646268003e-309` preserved through Pillar B!
        runs_ex0_ov: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_ex0_ov.append(
                _make_run_r40(
                    PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 2, s_id)],
                    m_sol, 2, s_id, 200_000,
                    ex0_score=(1 << 1023),
                )
            )
            for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                runs_ex0_ov.append(_make_run_r40(rid, m_sol, 1, s_id, 100_000, ex0_score=0.25))
        pa_ex0_ov = compute_pillar_a(runs_ex0_ov, controls_issued)
        pb_ex0_ov = aggregate_pillar_b_summaries([], pa_ex0_ov)
        c_ex0_ov = next(c for c in pa_ex0_ov["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 2)
        h_ex0_ov = next(h for h in pb_ex0_ov["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 2)
        exp_recip_1024 = float(Fraction(1, 1 << 1024))
        assert c_ex0_ov["ex_order_scenarios"]["uncompounded"]["status"] == "numeric_overflow"
        assert c_ex0_ov["ex_order_scenarios"]["uncompounded"]["ratio"] is None
        assert c_ex0_ov["ex_order_scenarios"]["uncompounded"].get("reciprocal_m_star") == exp_recip_1024
        assert c_ex0_ov["ex_order_scenarios"]["uncompounded"].get("reciprocal_m_star_status") == "ok"
        assert h_ex0_ov["ex_order_uncompounded"] == {
            "m_star": exp_recip_1024,
            "status": "existing_surplus_over_parity",
        }

        # 2b. Sol R40 P0-2 through Geo-Port + Pillar B!
        gp_ov_rep = portfolio_geometric_ratio(
            {"1": [Fraction(1 << 1023, 2)], "2": [Fraction(1 << 1023, 2)]},
            {"1": [0.25] * 5, "2": [0.25] * 5},
            k=2,
            seeds=("1", "2"),
        )
        assert gp_ov_rep["status"] == "numeric_overflow"
        assert gp_ov_rep["sigma_geo_port"] is None
        assert gp_ov_rep.get("reciprocal_m_star") == exp_recip_1024
        assert gp_ov_rep.get("reciprocal_m_star_status") == "ok"
        pa_gp_ov_stub = copy.deepcopy(res_base["pillar_a"])
        pa_gp_ov_stub["two_world_matched_cells"][0]["geometric_portfolio"] = gp_ov_rep
        pb_gp_ov_stub = aggregate_pillar_b_summaries([], pa_gp_ov_stub)
        assert pb_gp_ov_stub["coasean_hurdles_two_world"][0]["geometric_portfolio"] == {
            "m_star": exp_recip_1024,
            "status": "existing_surplus_over_parity",
        }

        # 2c. Sol R40 P0-2 & Opus R40 P1-2: Reciprocal underflow vs overflow vs indeterminate cleanly distinguished!
        assert coasean_hurdle_multiplier(None, exact_sigma=Fraction(1 << 1024, 1)) == {
            "m_star": exp_recip_1024,
            "status": "existing_surplus_over_parity",
        }
        assert coasean_hurdle_multiplier(None, exact_sigma=Fraction(1 << 1075, 1)) == {
            "m_star": None,
            "status": "undefined_underflow",
        }
        ar_un_recip = matched_arithmetic_ratio({"1": [Fraction(1 << 1075, 1)]}, {"1": [1]}, seeds=("1",), n_boot=0)
        assert ar_un_recip["status"] == "numeric_overflow"
        assert ar_un_recip.get("reciprocal_m_star") is None
        assert ar_un_recip.get("reciprocal_m_star_status") == "numeric_underflow"
        assert coasean_hurdle_multiplier(
            ar_un_recip["ratio"],
            exact_reciprocal=ar_un_recip.get("reciprocal_m_star"),
            exact_reciprocal_status=ar_un_recip.get("reciprocal_m_star_status"),
            sigma_status=ar_un_recip.get("status"),
        ) == {"m_star": None, "status": "undefined_underflow"}
        ar_ov_recip = matched_arithmetic_ratio({"1": [Fraction(1, 1 << 1075)]}, {"1": [1]}, seeds=("1",), n_boot=0)
        assert ar_ov_recip["status"] == "numeric_underflow"
        assert ar_ov_recip.get("reciprocal_m_star") is None
        assert ar_ov_recip.get("reciprocal_m_star_status") == "numeric_overflow"
        assert coasean_hurdle_multiplier(
            ar_ov_recip["ratio"],
            exact_reciprocal=ar_ov_recip.get("reciprocal_m_star"),
            exact_reciprocal_status=ar_ov_recip.get("reciprocal_m_star_status"),
            sigma_status=ar_ov_recip.get("status"),
        ) == {"m_star": None, "status": "undefined_overflow"}
        assert coasean_hurdle_multiplier(None, sigma_status="numeric_underflow") == {
            "m_star": None,
            "status": "undefined_overflow",
        }
        assert coasean_hurdle_multiplier(None, sigma_status="numeric_overflow") == {
            "m_star": None,
            "status": "numeric_boundary_indeterminate",
        }
        assert coasean_hurdle_multiplier(None, sigma_status="numeric_boundary_indeterminate") == {
            "m_star": None,
            "status": "numeric_boundary_indeterminate",
        }

        # 3. Sol R40 P1-1 & Opus R40 P1-3: Tier 2 large-score exact-path trigger agrees with Tier 1 (`0.5` / `0.5`)
        #    AND Tier 1 scenario sensitivities agree with Tier 2 at `>= 2^53`!
        sw_p1 = 18014398509482392
        so_p1_list = [7205759403792956, 7205759403792956, 7205759403792956, 7205759403792957, 7205759403792957]
        assert sum(so_p1_list) == 36028797018964782
        sw_scen_big = (1 << 54) - 1
        so_scen_each = ((1 << 54) + 2) // 5
        so_scen_list = [so_scen_each] * 4 + [((1 << 54) + 2) - 4 * so_scen_each]
        runs_p1_agree: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_p1_agree.append(
                _make_run_r40(
                    PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)],
                    m_sol, 5, s_id, sw_p1,
                    ex0_score=sw_scen_big, excmp_score=sw_scen_big, exgh_score=sw_scen_big,
                )
            )
            for rid, sc_val, sc_scen in zip(PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)], so_p1_list, so_scen_list):
                runs_p1_agree.append(
                    _make_run_r40(
                        rid, m_sol, 1, s_id, sc_val,
                        ex0_score=sc_scen, excmp_score=sc_scen, exgh_score=sc_scen,
                    )
                )
        pa_p1_agree = compute_pillar_a(runs_p1_agree, controls_issued)
        t1_p1 = next(p for p in pa_p1_agree["paired_5x_solo_vs_shared_n5"] if p["model"] == m_sol and p["seed"] == "1")
        t2_p1 = next(c for c in pa_p1_agree["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 5)
        assert t1_p1["raw_ratio"] == 0.5 == t2_p1["raw_matched_primary"]["ratio"]
        assert t1_p1["raw_shortfall"] == 0.5 == t2_p1["raw_matched_primary"]["shortfall"]
        exp_scen_r = math.nextafter(1.0, 0.0)
        assert t1_p1["ex_order_uncompounded_ratio"] == exp_scen_r
        assert t1_p1["ex_order_wealth_scaled_ratio"] == exp_scen_r
        assert t1_p1["ex_great_house_ratio"] == exp_scen_r
        # Also verify direct `matched_arithmetic_ratio` without `force_exact` detects `Fraction.numerator >= 2^53`!
        ar_frac_big = matched_arithmetic_ratio(
            {"1": [Fraction(sw_p1, 5)], "2": [Fraction(sw_p1, 5)]},
            {"1": [Fraction(x, 1) for x in so_p1_list], "2": [Fraction(x, 1) for x in so_p1_list]},
            seeds=("1", "2"),
            n_boot=0,
        )
        assert ar_frac_big["ratio"] == 0.5 and ar_frac_big["shortfall"] == 0.5

        # 4. Sol R40 P1-2 & Opus R40 P1-5: Internal binary64 rounding midpoints on capped Geo-Port path!
        mid_sol = (Fraction(1) + Fraction(1, 1 << 53)) ** 2 + Fraction(1, 10**150)
        gp_mid_sol = portfolio_geometric_ratio({"1": [mid_sol], "2": [1]}, {"1": [1], "2": [1]}, k=1, seeds=("1", "2"))
        assert gp_mid_sol["status"] == "ok"
        assert gp_mid_sol["sigma_geo_port"] == math.nextafter(1.0, math.inf)  # 1.0000000000000002!

        mid_even_lo = (Fraction(1) + Fraction(1, 1 << 53)) ** 2
        gp_mid_even_lo = portfolio_geometric_ratio(
            {"1": [mid_even_lo], "2": [1]}, {"1": [1], "2": [1]}, k=1, seeds=("1", "2")
        )
        assert gp_mid_even_lo["sigma_geo_port"] == 1.0
        assert gp_mid_even_lo.get("geo_parity_direction") == "above_parity"

        mid_even_hi = (Fraction(1) + Fraction(3, 1 << 53)) ** 2
        gp_mid_even_hi = portfolio_geometric_ratio(
            {"1": [mid_even_hi], "2": [1]}, {"1": [1], "2": [1]}, k=1, seeds=("1", "2")
        )
        assert gp_mid_even_hi["sigma_geo_port"] == 1.0 + (2.0**-51)  # 1.0000000000000004 (ties-to-even!)

        # 5. Opus R40 P1-1: Sub-`2^-1075` nonzero Geo-Port contrast classifies underflow cleanly (never `+0.0`)!
        gp_sub_un = portfolio_geometric_ratio(
            {"1": [Fraction(10**400 + 1, 10**400)]}, {"1": [1]}, k=1, seeds=("1",)
        )
        assert gp_sub_un["status"] == "ok"
        assert gp_sub_un["sigma_geo_port"] == 1.0
        assert gp_sub_un.get("geo_parity_direction") == "above_parity"
        assert gp_sub_un["d_port"] is None and gp_sub_un.get("d_port_status") == "numeric_underflow"
        assert gp_sub_un["per_seed_d_port"]["1"] is None
        assert gp_sub_un.get("per_seed_d_port_status", {}).get("1") == "numeric_underflow"
        assert gp_sub_un["shortfall_geo_port"] is None
        assert gp_sub_un.get("shortfall_geo_port_status") == "numeric_underflow"

    assert cw_r40 == [], f"Unexpected warnings in Round 40 tests: {[str(w.message) for w in cw_r40]}"


def test_round41_p0_p1_membership_precedence_huge_int_equivalence_geo_underflow_cutoff_subnormal_recip_and_signed_tier1() -> None:
    """Gate 2 Round 41 regressions covering Sol R41 P0-1..2, Sol R41 P1-1..3, and Opus R41 P1-1..5:
    1. Sol R41 P0-1 & Opus R41 P1-2: Rejected run banks (extra ID or duplicate ID, both ordinary scale and
       overflowing `2^1024` Ex-Order) strictly take precedence over numeric estimation across ALL Pillar A
       views (clearing `per_seed_ratios`, `per_seed_d_port`, `reciprocal_m_star*`) and NEVER yield a numeric
       Pillar B `m_star` (even if malformed input carries a stale `reciprocal_m_star_status == "ok"`).
    2. Sol R41 P0-2: Exact Python ints beyond binary64 (`[2**1024]`) agree identically with `Fraction(2**1024)`
       in `matched_arithmetic_ratio` and `portfolio_geometric_ratio` (`ratio == 1.0`, `status == "ok"`), AND
       Pillar A accepts `score = 2**1024`, `n = 2`, representable `per_agent = 2**1023` without `OverflowError`.
    3. Sol R41 P1-1: Signed Geo-Port underflow cutoff (`q = 1 + 2^-1075` vs `1` -> `d_port = None` with
       `d_port_status == "numeric_underflow"` and `shortfall_geo_port = None` with `shortfall_geo_port_status ==
       "numeric_underflow"`, while `q = 1 - 2^-1075` yields `d_port == -5e-324` and underflowing shortfall).
    4. Sol R41 P1-2 & Opus R41 P1-1, P1-3: Large finite `sigma = 2^1023 / (1 + 769/2^62)` classifies exact
       0-ULP subnormal reciprocal in BOTH `matched_arithmetic_ratio` and `portfolio_geometric_ratio` (and
       Pillar B), AND overflow status alone without exact reciprocal yields `numeric_boundary_indeterminate`.
    5. Sol R41 P1-3: Tier 1 scenario helper retains exact rational sum on signed cancellation (`3.0` vs
       `[1e308, 1e308, -1e308, -1e308, 2.0]` -> exact `1.5`, `status == "ok"`).
    6. Opus R41 P1-4 & P1-5: Tier 2 scenario views propagate `force_exact` for `>= 2^53` integer sums
       (matching Tier 1), and bot-referenced block emits `shortfall_pooled_two_seed_status` on shortfall
       underflow/overflow and `rho_exact_source == "reported_float"` on non-control fallback.
    """
    import copy
    import warnings
    from fractions import Fraction
    from tools.v11_2 import (
        PRESPECIFIED_SOLO_BANK_RUN_IDS,
        PRESPECIFIED_SWARM_MATCHED_RUN_IDS,
        cli as cli_mod,
    )
    from tools.v11_2.pillar_a import _tier1_scenario_ratio, compute_pillar_a
    from tools.v11_2.pillar_b import aggregate_pillar_b_summaries
    from tools.v11_2.stats_util import (
        coasean_hurdle_multiplier,
        matched_arithmetic_ratio,
        portfolio_geometric_ratio,
    )

    if not (DOCS_V112_DIR / cli_mod.RELEASE_POINTER_NAME).exists():
        pytest.skip("Issued release not yet present")

    res_base = json.loads((DOCS_V112_DIR / "eridu-v11.2-results.json").read_text(encoding="utf-8"))
    controls_issued = res_base["controls"]
    m_sol = "gpt-6.2-sol@medium"

    def _make_run_r41(
        run_name: str,
        model: str,
        n: int,
        seed: str,
        score: int,
        *,
        per_agent: int | float | Fraction | None = None,
        ex0_score: int | float | Fraction | None = None,
        excmp_score: int | float | Fraction | None = None,
        exgh_score: int | float | Fraction | None = None,
    ) -> dict[str, Any]:
        pa_val = float(Fraction(score, n)) if per_agent is None else per_agent
        return {
            "run_name": run_name,
            "model": model,
            "n": n,
            "seed": seed,
            "score": score,
            "per_agent": pa_val,
            "wealth": score,
            "accounting": {
                "buckets": {
                    "net_production_value_added": score,
                    "house_tax_revenue": 0,
                    "house_consumption_cost": 0,
                    "building_upkeep_cost": 0,
                    "net_trader_arbitrage": 0,
                    "net_commission_surplus": 0,
                    "net_capital_and_civic_valuation": 0,
                    "inter_agent_transfers_net": 0,
                },
                "monuments_detail": {"great_house_count": 0, "watchtower_count": 0},
                "sub_components": {"great_house_private_tax": 0},
                "invariants": {
                    "city_residual": 0,
                    "max_seat_residual": 0,
                    "max_project_escrow_residual": 0,
                    "inter_agent_transfers_net": 0,
                    "trader_reconciliation_diff": 0,
                    "castle_valuation_delta": 0,
                },
                "scenarios": {
                    "ex_order_uncompounded_score": score if ex0_score is None else ex0_score,
                    "ex_order_wealth_scaled_score": score if excmp_score is None else excmp_score,
                    "ex_great_house_score": score if exgh_score is None else exgh_score,
                    "great_house_direct_attributable_total": 0,
                },
            },
        }

    with warnings.catch_warnings(record=True) as cw_r41:
        warnings.simplefilter("always")

        # 1. Sol R41 P0-1 & Opus R41 P1-2: Extra ID & duplicate ID rejected across BOTH ordinary & overflowing 2^1024!
        for mode_label in ("extra_id_ordinary", "extra_id_overflow", "duplicate_id_overflow"):
            is_ov = "overflow" in mode_label
            sw_ex0_v = (1 << 1025) if is_ov else 1600
            so_ex0_v = 1 if is_ov else 1000
            runs_rej: list[dict[str, Any]] = []
            for s_id in ("1", "2"):
                sw_id = PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 2, s_id)]
                runs_rej.append(_make_run_r41(sw_id, m_sol, 2, s_id, 2000, ex0_score=sw_ex0_v))
                if s_id == "1":
                    if "extra" in mode_label:
                        runs_rej.append(_make_run_r41("unexpected-extra-n2-s1", m_sol, 2, s_id, 2000, ex0_score=sw_ex0_v))
                    else:
                        runs_rej.append(_make_run_r41(sw_id, m_sol, 2, s_id, 2000, ex0_score=sw_ex0_v))
                for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                    runs_rej.append(_make_run_r41(rid, m_sol, 1, s_id, 1000, ex0_score=so_ex0_v))
            pa_rej = compute_pillar_a(runs_rej, controls_issued)
            cell_rej = next(c for c in pa_rej["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 2)
            for blk_key in ("raw_matched_primary", "ex_great_house_scenario"):
                blk = cell_rej[blk_key]
                assert blk["status"] == "prespecified_run_id_mismatch", mode_label
                assert blk["ratio"] is None and blk["per_seed_ratios"] == {"1": None, "2": None}
                assert "reciprocal_m_star" not in blk and "reciprocal_m_star_status" not in blk
            for scen_k in ("uncompounded", "wealth_scaled"):
                sblk = cell_rej["ex_order_scenarios"][scen_k]
                assert sblk["status"] == "prespecified_run_id_mismatch", (mode_label, scen_k)
                assert sblk["ratio"] is None and sblk["per_seed_ratios"] == {"1": None, "2": None}
                assert "reciprocal_m_star" not in sblk and "reciprocal_m_star_status" not in sblk
            gblk = cell_rej["geometric_portfolio"]
            assert gblk["status"] == "prespecified_run_id_mismatch", mode_label
            assert gblk["sigma_geo_port"] is None and gblk["per_seed_d_port"] == {"1": None, "2": None}
            assert "reciprocal_m_star" not in gblk and "reciprocal_m_star_status" not in gblk
            bblk = cell_rej["bot_referenced_steward_castle"]
            assert bblk["status"] == "prespecified_run_id_mismatch", mode_label
            assert bblk["ratio_pooled_two_seed"] is None
            assert "reciprocal_m_star" not in bblk and "reciprocal_m_star_status" not in bblk

            pb_rej = aggregate_pillar_b_summaries([], pa_rej)
            h_rej = next(h for h in pb_rej["coasean_hurdles_two_world"] if h["model"] == m_sol and h["n"] == 2)
            for h_key in ("raw_primary", "bot_referenced", "ex_order_uncompounded", "ex_great_house", "geometric_portfolio"):
                assert h_rej[h_key] == {"m_star": None, "status": "undefined_nonpositive_or_missing"}, (mode_label, h_key)

        # Defense-in-depth in coasean_hurdle_multiplier even if caller injects stale reciprocal alongside mismatch status!
        assert coasean_hurdle_multiplier(
            None,
            exact_reciprocal=2.0**-1024,
            exact_reciprocal_status="ok",
            sigma_status="prespecified_run_id_mismatch",
        ) == {"m_star": None, "status": "undefined_nonpositive_or_missing"}

        # 2. Sol R41 P0-2: Exact Python int `[2**1024]` vs `Fraction(2**1024)` equivalence AND Pillar A `score=2**1024, n=2`!
        huge_int = 1 << 1024
        ar_int = matched_arithmetic_ratio({"1": [huge_int]}, {"1": [huge_int]}, seeds=("1",), n_boot=0)
        ar_frac = matched_arithmetic_ratio({"1": [Fraction(huge_int)]}, {"1": [Fraction(huge_int)]}, seeds=("1",), n_boot=0)
        assert ar_int["status"] == "ok" and ar_int["ratio"] == 1.0 and ar_int["shortfall"] == 0.0
        assert ar_int["ratio"] == ar_frac["ratio"] and ar_int["status"] == ar_frac["status"]

        gp_int = portfolio_geometric_ratio({"1": [huge_int]}, {"1": [huge_int]}, k=1, seeds=("1",))
        gp_frac = portfolio_geometric_ratio({"1": [Fraction(huge_int)]}, {"1": [Fraction(huge_int)]}, k=1, seeds=("1",))
        assert gp_int["status"] == "ok" and gp_int["sigma_geo_port"] == 1.0 and gp_int["d_port"] == 0.0
        assert gp_int["sigma_geo_port"] == gp_frac["sigma_geo_port"] and gp_int["status"] == gp_frac["status"]

        # Pillar A record with score = 2^1024, n = 2, representable per_agent = 2^1023 must NOT raise OverflowError!
        runs_huge_pa: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_huge_pa.append(
                _make_run_r41(
                    PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 2, s_id)],
                    m_sol, 2, s_id, 1 << 1024, per_agent=float(1 << 1023),
                )
            )
            for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)]:
                runs_huge_pa.append(
                    _make_run_r41(rid, m_sol, 1, s_id, 1 << 1023, per_agent=float(1 << 1023))
                )
        pa_huge = compute_pillar_a(runs_huge_pa, controls_issued)
        c_huge = next(c for c in pa_huge["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 2)
        assert c_huge["raw_matched_primary"]["status"] == "ok"
        assert c_huge["raw_matched_primary"]["ratio"] == 1.0
        assert c_huge["geometric_portfolio"]["status"] == "ok"
        assert c_huge["geometric_portfolio"]["sigma_geo_port"] == 1.0
        sc_huge = next(r for r in pa_huge["all_models_scaling_summary"] if r["model"] == m_sol and r["n"] == 2)
        assert sc_huge["median_total_score"] is None and sc_huge.get("median_total_score_status") == "numeric_overflow"
        assert sc_huge["mean_total_score"] is None and sc_huge.get("mean_total_score_status") == "numeric_overflow"
        assert sc_huge["median_per_agent"] == float(1 << 1023)
        assert sc_huge["mean_per_agent"] == float(1 << 1023)

        # 3. Sol R41 P1-1: Certified signed Geo-Port underflow at `q = 1 + 2^-1075` and `1 - 2^-1075`!
        q_pos_cut = Fraction((1 << 1075) + 1, 1 << 1075)
        gp_pos_cut = portfolio_geometric_ratio({"1": [q_pos_cut]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_pos_cut["status"] == "ok" and gp_pos_cut["sigma_geo_port"] == 1.0
        assert gp_pos_cut.get("geo_parity_direction") == "above_parity"
        assert gp_pos_cut["d_port"] is None and gp_pos_cut.get("d_port_status") == "numeric_underflow"
        assert gp_pos_cut["per_seed_d_port"]["1"] is None
        assert gp_pos_cut.get("per_seed_d_port_status", {}).get("1") == "numeric_underflow"
        assert gp_pos_cut["shortfall_geo_port"] is None
        assert gp_pos_cut.get("shortfall_geo_port_status") == "numeric_underflow"

        q_neg_cut = Fraction((1 << 1075) - 1, 1 << 1075)
        gp_neg_cut = portfolio_geometric_ratio({"1": [q_neg_cut]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_neg_cut["status"] == "ok" and gp_neg_cut["sigma_geo_port"] == 1.0
        assert gp_neg_cut.get("geo_parity_direction") == "below_parity"
        # |-ln(1 - 2^-1075)| = 2^-1075 + 2^-2151 + ... > 2^-1075 strictly -> -5e-324!
        assert gp_neg_cut["d_port"] == -math.ulp(0.0)
        # Exact shortfall 1 - (1 - 2^-1075) = +2^-1075 is an exact tie -> rounds to 0 -> numeric_underflow!
        assert gp_neg_cut["shortfall_geo_port"] is None
        assert gp_neg_cut.get("shortfall_geo_port_status") == "numeric_underflow"

        # 4. Sol R41 P1-2 & Opus R41 P1-1, P1-3: Subnormal reciprocal for large finite `sigma = 2^1023 / (1 + 769/2^62)`!
        sigma_sub_f = Fraction(1 << 1023, 1) / (Fraction(1) + Fraction(769, 1 << 62))
        exp_sub_m = float(Fraction(1) / sigma_sub_f)
        ar_sub = matched_arithmetic_ratio({"1": [sigma_sub_f]}, {"1": [1]}, seeds=("1",), n_boot=0)
        assert ar_sub["status"] == "ok"
        assert ar_sub.get("reciprocal_m_star_status") == "ok"
        assert ar_sub.get("reciprocal_m_star") == exp_sub_m
        assert coasean_hurdle_multiplier(
            ar_sub["ratio"],
            exact_reciprocal=ar_sub.get("reciprocal_m_star"),
            exact_reciprocal_status=ar_sub.get("reciprocal_m_star_status"),
            sigma_status=ar_sub.get("status"),
        ) == {"m_star": exp_sub_m, "status": "existing_surplus_over_parity"}

        gp_sub = portfolio_geometric_ratio({"1": [sigma_sub_f]}, {"1": [1]}, k=1, seeds=("1",))
        assert gp_sub["status"] == "ok"
        assert gp_sub.get("reciprocal_m_star_status") == "ok"
        assert gp_sub.get("reciprocal_m_star") == exp_sub_m
        assert coasean_hurdle_multiplier(
            gp_sub["sigma_geo_port"],
            exact_reciprocal=gp_sub.get("reciprocal_m_star"),
            exact_reciprocal_status=gp_sub.get("reciprocal_m_star_status"),
            sigma_status=gp_sub.get("status"),
        ) == {"m_star": exp_sub_m, "status": "existing_surplus_over_parity"}

        # 5. Sol R41 P1-3: Tier 1 signed cancellation (`3.0` vs `[1e308, 1e308, -1e308, -1e308, 2.0]` -> `1.5`)!
        t1_rv, t1_st, t1_pd = _tier1_scenario_ratio(3.0, [1e308, 1e308, -1e308, -1e308, 2.0])
        assert t1_rv == 1.5 and t1_st == "ok" and t1_pd is None

        # 6. Opus R41 P1-4 & P1-5: Tier 2 scenario `force_exact` agrees with Tier 1 when swarm < 2^53 & solo sum >= 2^53,
        #    AND bot block surfaces `rho_exact_source == "reported_float"` on non-control fallback!
        sw_sc_t2 = 18014398509482392
        so_sc_t2 = [7205759403792956, 7205759403792956, 7205759403792956, 7205759403792957, 7205759403792957]
        runs_scen_fe: list[dict[str, Any]] = []
        for s_id in ("1", "2"):
            runs_scen_fe.append(
                _make_run_r41(
                    PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(m_sol, 5, s_id)],
                    m_sol, 5, s_id, 5000,
                    ex0_score=sw_sc_t2, excmp_score=sw_sc_t2, exgh_score=sw_sc_t2,
                )
            )
            for rid, sv in zip(PRESPECIFIED_SOLO_BANK_RUN_IDS[(m_sol, s_id)], so_sc_t2):
                runs_scen_fe.append(
                    _make_run_r41(rid, m_sol, 1, s_id, 2000, ex0_score=sv, excmp_score=sv, exgh_score=sv)
                )
        ctrl_no_runs = copy.deepcopy(controls_issued)
        ctrl_no_runs["runs"] = []
        pa_scen_fe = compute_pillar_a(runs_scen_fe, ctrl_no_runs)
        t1_fe = next(p for p in pa_scen_fe["paired_5x_solo_vs_shared_n5"] if p["model"] == m_sol and p["seed"] == "1")
        t2_fe = next(c for c in pa_scen_fe["two_world_matched_cells"] if c["model"] == m_sol and c["n"] == 5)
        assert t1_fe["ex_order_uncompounded_ratio"] == 0.5 == t2_fe["ex_order_scenarios"]["uncompounded"]["ratio"]
        assert t1_fe["ex_order_wealth_scaled_ratio"] == 0.5 == t2_fe["ex_order_scenarios"]["wealth_scaled"]["ratio"]
        assert t1_fe["ex_great_house_ratio"] == 0.5 == t2_fe["ex_great_house_scenario"]["ratio"]
        assert t2_fe["bot_referenced_steward_castle"].get("rho_exact_source") == "reported_float"

    assert cw_r41 == [], f"Unexpected warnings in Round 41 tests: {[str(w.message) for w in cw_r41]}"




















