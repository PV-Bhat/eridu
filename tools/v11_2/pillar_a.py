"""Pillar A — Structural Benchmarks, Four-Way Scaling Views, Observed Shortfall, Guarded eta(k) & National Accounts.

Implements Spec v2.3 §3:
- Primary endpoint: 24 two-world matched cells (seeds {1,2}, equal 0.5/0.5 weights) Raw Arithmetic Mean Ratio
- Strictly separated Astra N=20 seed-1-only singleton row (`solo_conditional_seed1_only`)
- Four clearly labelled scaling views: Raw, Bot-Referenced (`StewardCastle` pooled & per-world),
  First-Order Partial-Equilibrium `Ex-Order` Scenarios (uncompounded & wealth-scaled — NOT bounds!),
  and First-Order `Ex-Great-House` Scenario (with signed `tax + consumption` + BV premium)
- Jensen-corrected portfolio-matched geometric ratio (exact subsets for k <= 5; modeled empirical bank for k in {10,20})
- Tier 1 exact realized `5 x Solo` vs `Shared(N=5)` (10 matched pairs)
- Extra-Seed Swarm Dispersion Table (`Sol/Neon N=5 s1..4`, `Hydrogen N=3..20 s1..6`)
- Swarm-Only Cohort Summary (zero solo ratios fabricated)
- Guarded Surplus Capture eta(k) verifying clean rejection on alpha = (0, 0, 0)
- Exact city-wide National Accounts aggregation across all 148 runs (zero residual asserted)
"""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from fractions import Fraction
from typing import Any, Mapping, Sequence

import numpy as np

from . import (
    ALL_MODELS,
    MULTI_SIZES,
    N_BOOT,
    PRESPECIFIED_PRIMARY_SINGLETON_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS,
    PRESPECIFIED_SOLO_BANK_RUN_IDS,
    PRESPECIFIED_SOLO_BANK_SIZE,
    PRESPECIFIED_SWARM_MATCHED_COUNT_PER_SEED,
    PRESPECIFIED_SWARM_MATCHED_RUN_IDS,
    PRIMARY_MODELS,
    RNG_SEED,
    SUBSTRATE_V11_1,
    SWARM_ONLY_MODELS,
    SWARM_SIZES,
)
from .stats_util import (
    _fraction_to_pos_float_classified,
    _fraction_to_signed_float_classified,
    _is_finite_real_or_fraction,
    _is_large_exact_int,
    _to_exact_fraction,
    guarded_surplus_capture,
    is_finite_number,
    matched_arithmetic_ratio,
    portfolio_geometric_ratio,
    ratio_is_below_parity,
    safe_ratio,
)


def _is_valid_primary_score_record(r: Mapping[str, Any]) -> bool:
    """Validate exact integer `score` & `n` and mutually consistent positive `per_agent` before aggregation,
    dividing exact `Fraction(score, n)` first so huge exact integers (`>= 2^1024`) with representable or
    exact `per_agent` never crash on `float(score)` (Sol R41 P0-2)."""
    sc = r.get("score")
    pa = r.get("per_agent")
    n = r.get("n")
    if not (isinstance(sc, int) and not isinstance(sc, bool)):
        return False
    if not (isinstance(n, int) and not isinstance(n, bool)):
        return False
    if n <= 0 or sc <= 0:
        return False
    if not _is_finite_real_or_fraction(pa):
        return False
    expected_pa_f = Fraction(sc, n)
    if isinstance(pa, (int, Fraction)) and not isinstance(pa, bool):
        pa_f = Fraction(pa) if isinstance(pa, int) else pa
        if pa_f <= 0:
            return False
        tol_f = max(Fraction(1, 10**9) * max(pa_f, expected_pa_f), Fraction(1, 10**9))
        return abs(pa_f - expected_pa_f) <= tol_f
    pa_fl = float(pa)
    if pa_fl <= 0.0:
        return False
    exp_fl, exp_st = _fraction_to_pos_float_classified(expected_pa_f)
    if exp_st != "ok" or exp_fl is None:
        return False
    return math.isclose(pa_fl, exp_fl, rel_tol=1e-9, abs_tol=1e-9)


def _select_prespecified_runs(
    candidates: Sequence[Mapping[str, Any]],
    expected_ids: Sequence[str],
    expected_seed: str,
) -> tuple[list[Mapping[str, Any]], bool]:
    """Select strictly the frozen prespecified run IDs for one seed (rejecting substitutes & duplicates!)."""
    exp_set = set(expected_ids)
    by_name: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for r in candidates:
        if str(r.get("seed")) == expected_seed:
            by_name[str(r.get("run_name", ""))].append(r)
    # Exact 1:1 membership: every prespecified run ID must appear exactly once, with NO substitute IDs!
    if set(by_name.keys()) != exp_set or any(len(v) != 1 for v in by_name.values()):
        present_exact = [by_name[rid][0] for rid in expected_ids if len(by_name.get(rid, ())) == 1]
        return present_exact, False
    return [by_name[rid][0] for rid in expected_ids], True


def _group_by_seed(runs: Sequence[Mapping[str, Any]], val_fn) -> dict[str, list[int | float | Fraction]]:
    out: dict[str, list[int | float | Fraction]] = defaultdict(list)
    for r in runs:
        v = val_fn(r)
        if v is not None:
            out[str(r["seed"])].append(
                v if isinstance(v, (int, Fraction)) and not isinstance(v, bool) else float(v)
            )
    return dict(out)


def _exact_per_agent_val(score_val: Any, n_seats: Any) -> int | float | Fraction | None:
    """Return exact `Fraction(score, n)` for exact ints, Fractions, and finite floats (Sol R38 P0-1, Opus R39 P1-3)."""
    if isinstance(n_seats, int) and not isinstance(n_seats, bool) and n_seats > 0:
        if isinstance(score_val, int) and not isinstance(score_val, bool):
            return Fraction(score_val, n_seats)
        if isinstance(score_val, Fraction):
            return score_val / n_seats
        if is_finite_number(score_val):
            return Fraction(float(score_val)) / Fraction(n_seats)
    if is_finite_number(score_val) and is_finite_number(n_seats) and float(n_seats) > 0.0:
        return Fraction(float(score_val)) / Fraction(float(n_seats))
    return None


def _resolve_exact_bot_rho_fractions_with_source(
    bot_info: Mapping[str, Any],
    k: int,
    req_seeds: Sequence[str],
) -> tuple[Fraction | None, Fraction | None, dict[str, Fraction | None], str]:
    """Derive exact rational pooled two-seed, pooled five-seed, and per-world `StewardCastle` reference ratios
    from authoritative integer control scores and seat counts in `bot_info['runs']` whenever consistent with
    `bot_info['by_size'][str(k)]`, preventing float control rounding from turning exact bot parity into a
    spurious shortfall (Sol R40 P0-1, Opus R41 P1-5)."""
    bot_cell = bot_info["by_size"][str(k)]
    rho_pool_2_raw = bot_cell.get("rho_pooled_two_seed")
    rho_pool_5_raw = bot_cell.get("rho_pooled_five_seed")
    rho_pw_raw = bot_cell.get("rho_per_world") or {}

    ctrl_by_ns: dict[tuple[int, str], Mapping[str, Any]] = {}
    for rec in bot_info.get("runs") or ():
        if not isinstance(rec, Mapping):
            continue
        rn, rs, rsc, rpa = rec.get("n"), rec.get("seed"), rec.get("score"), rec.get("per_agent")
        if (
            isinstance(rn, int) and not isinstance(rn, bool) and rn > 0
            and rs is not None
            and isinstance(rsc, int) and not isinstance(rsc, bool) and rsc > 0
            and is_finite_number(rpa) and float(rpa) > 0.0
        ):
            ctrl_by_ns[(rn, str(rs))] = rec

    used_fallback = False

    def _exact_pooled_rho(seed_list: Sequence[str], reported_val: Any) -> Fraction | None:
        nonlocal used_fallback
        if not is_finite_number(reported_val) or float(reported_val) <= 0.0:
            return None
        rep_f = float(reported_val)
        seeds_s = [str(s) for s in seed_list]
        if seeds_s and all((k, s) in ctrl_by_ns and (1, s) in ctrl_by_ns for s in seeds_s):
            m_k_fl = float(statistics.mean(float(ctrl_by_ns[(k, s)]["per_agent"]) for s in seeds_s))
            m_1_fl = float(statistics.mean(float(ctrl_by_ns[(1, s)]["per_agent"]) for s in seeds_s))
            if m_1_fl > 0.0 and rep_f == (m_k_fl / m_1_fl):
                num_ex = sum(
                    (Fraction(int(ctrl_by_ns[(k, s)]["score"]), int(ctrl_by_ns[(k, s)]["n"])) for s in seeds_s),
                    Fraction(0),
                ) / len(seeds_s)
                den_ex = sum(
                    (Fraction(int(ctrl_by_ns[(1, s)]["score"]), int(ctrl_by_ns[(1, s)]["n"])) for s in seeds_s),
                    Fraction(0),
                ) / len(seeds_s)
                if num_ex > 0 and den_ex > 0:
                    return num_ex / den_ex
        used_fallback = True
        return Fraction(rep_f)

    m_seeds = list(bot_info.get("matched_seeds") or ["1", "2"])
    e_seeds = list(bot_info.get("extended_seeds") or ["1", "2", "3", "4", "5"])
    rho2_f = _exact_pooled_rho(m_seeds, rho_pool_2_raw)
    rho5_f = _exact_pooled_rho(e_seeds, rho_pool_5_raw)

    rho_pw_f: dict[str, Fraction | None] = {}
    for s in req_seeds:
        s_str = str(s)
        rep_pw = rho_pw_raw.get(s_str)
        if not is_finite_number(rep_pw) or float(rep_pw) <= 0.0:
            rho_pw_f[s_str] = None
            continue
        rep_pw_f = float(rep_pw)
        if (k, s_str) in ctrl_by_ns and (1, s_str) in ctrl_by_ns:
            rk = ctrl_by_ns[(k, s_str)]
            r1 = ctrl_by_ns[(1, s_str)]
            if rep_pw_f == (float(rk["per_agent"]) / float(r1["per_agent"])):
                rho_pw_f[s_str] = (
                    Fraction(int(rk["score"]), int(rk["n"]))
                    / Fraction(int(r1["score"]), int(r1["n"]))
                )
                continue
        used_fallback = True
        rho_pw_f[s_str] = Fraction(rep_pw_f)
    return rho2_f, rho5_f, rho_pw_f, ("reported_float" if used_fallback else "control_runs")


def _resolve_exact_bot_rho_fractions(
    bot_info: Mapping[str, Any],
    k: int,
    req_seeds: Sequence[str],
) -> tuple[Fraction | None, Fraction | None, dict[str, Fraction | None]]:
    rho2_f, rho5_f, rho_pw_f, _ = _resolve_exact_bot_rho_fractions_with_source(bot_info, k, req_seeds)
    return rho2_f, rho5_f, rho_pw_f


def _exact_bot_normalized_ratio(
    num_f: Fraction,
    den_f: Fraction,
    rho: Any,
    raw_r_float: float | None,
    *,
    rho_exact_f: Fraction | None = None,
    force_exact: bool = False,
) -> tuple[float | None, str, float | None, str, str | None, float | None, str | None]:
    """Divide exact `(num_f / den_f)` by authoritative rational `rho_exact_f` (falling back to `Fraction(rho)`)
    on near-parity, large-int, or extreme scales without double-rounding, preserving 0.0 ULP identity on
    normal-range non-parity issued cells (Opus R39 P1-2, Sol R39 P1-3, Sol R40 P0-1..2, Sol/Opus R41)."""
    if not is_finite_number(rho) or float(rho) <= 0.0 or num_f <= 0 or den_f <= 0:
        return None, "nonpositive_value", None, "ok", None, None, None
    rho_val = float(rho)
    need_exact = (
        force_exact
        or raw_r_float is None
        or rho_val > 1e100
        or rho_val < 1e-100
        or raw_r_float > 1e100
        or raw_r_float < 1e-100
    )
    if not need_exact and raw_r_float is not None:
        scale = max(raw_r_float, rho_val)
        if scale > 0.0 and abs(raw_r_float - rho_val) <= 1e-6 * scale:
            need_exact = True
    if not need_exact and raw_r_float is not None:
        bot_r = safe_ratio(raw_r_float, rho_val, require_positive_num=True)
        if bot_r is not None and 1e-300 <= bot_r <= 1e300:
            return bot_r, "ok", (1.0 - bot_r), "ok", None, None, None
    rho_f = rho_exact_f if (rho_exact_f is not None and rho_exact_f > 0) else Fraction(rho_val)
    bot_r_f = (num_f / den_f) / rho_f
    bot_r, bot_st = _fraction_to_pos_float_classified(bot_r_f)
    bot_sf: float | None = None
    bot_sf_st = "ok"
    bot_pdir: str | None = None
    bot_recip: float | None = None
    bot_recip_st: str | None = None
    if bot_r is not None:
        bot_sf, bot_sf_st = _fraction_to_signed_float_classified(Fraction(1) - bot_r_f)
        if bot_r == 1.0 and bot_r_f != 1:
            bot_pdir = "below_parity" if bot_r_f < 1 else "above_parity"
    if (bot_r is None and bot_st in ("numeric_overflow", "numeric_underflow")) or (
        bot_r is not None and (bot_r < 1e-300 or bot_r > 1e300)
    ):
        bot_recip, bot_recip_st = _fraction_to_pos_float_classified(Fraction(1) / bot_r_f)
    return bot_r, bot_st, bot_sf, bot_sf_st, bot_pdir, bot_recip, bot_recip_st


def _tier1_scenario_ratio(
    sw_val: Any,
    solo_vals: Sequence[Any],
) -> tuple[float | None, str, str | None]:
    """Compute Tier 1 scenario ratio (`ex_order_*`, `ex_great_house`) with exact rational evaluation on large
    magnitudes, extreme scales, signed cancellation, or near-parity contrasts while preserving 0.0 ULP on
    issued pairs (Opus R40 P1-3, Sol R41 P1-3)."""
    if not _is_finite_real_or_fraction(sw_val) or not all(_is_finite_real_or_fraction(v) for v in solo_vals):
        return None, "nonfinite_or_missing", None
    sw_f = _to_exact_fraction(sw_val)
    solo_fs = [_to_exact_fraction(v) for v in solo_vals]
    sum_so_f = sum(solo_fs, Fraction(0))
    if sw_f <= 0 or sum_so_f <= 0:
        return None, "nonpositive_value", None
    need_exact = (
        _is_large_exact_int(sw_val)
        or any(_is_large_exact_int(v) for v in solo_vals)
        or _is_large_exact_int(sum_so_f)
        or sw_f > 10**100
        or sum_so_f > 10**100
        or sw_f < Fraction(1, 10**100)
        or sum_so_f < Fraction(1, 10**100)
        or any(
            vf < 0 or abs(vf) > 10**100 or (0 < abs(vf) < Fraction(1, 10**100))
            for vf in solo_fs
        )
        or abs(sw_f - sum_so_f) * 1_000_000 <= max(sw_f, sum_so_f)
    )
    if not need_exact:
        rv = safe_ratio(sw_val, sum(float(v) for v in solo_vals), require_positive_num=True)
        return rv, ("ok" if rv is not None else "nonpositive_value"), None
    r_f = sw_f / sum_so_f
    rv, rst = _fraction_to_pos_float_classified(r_f)
    pdir = ("below_parity" if sw_f < sum_so_f else "above_parity") if (rv == 1.0 and sw_f != sum_so_f) else None
    return rv, rst, pdir


def _has_large_scenario_scores(
    sw_runs: Sequence[Mapping[str, Any]],
    so_runs: Sequence[Mapping[str, Any]],
    scen_key: str,
    req_seeds: Sequence[str],
) -> bool:
    """Return True if any exact integer scenario score or per-seed solo integer sum meets or exceeds 2^53 (Opus R41 P1-4)."""
    for r in (*sw_runs, *so_runs):
        val = (r.get("accounting") or {}).get("scenarios", {}).get(scen_key)
        if _is_large_exact_int(val):
            return True
    for s in req_seeds:
        seed_vals = [
            (r.get("accounting") or {}).get("scenarios", {}).get(scen_key)
            for r in so_runs
            if str(r.get("seed")) == s
        ]
        int_vals = [v for v in seed_vals if isinstance(v, int) and not isinstance(v, bool)]
        if int_vals and abs(sum(int_vals)) >= (1 << 53):
            return True
    return False


def _compute_cell_views(
    model: str,
    k: int,
    swarm_runs: Sequence[Mapping[str, Any]],
    solo_runs: Sequence[Mapping[str, Any]],
    seeds: Sequence[str],
    bot_info: Mapping[str, Any],
    *,
    is_singleton: bool = False,
) -> dict[str, Any]:
    """Compute all 4 scaling views + Jensen-corrected portfolio geometric ratio for one (model, k) cell.

    Uses FROZEN prespecified per-seed run-ID manifests (independent of corpus ingestion!) and validates
    BOTH `score` and `per_agent` before aggregation so missing runs, count-preserving substitutions,
    or corrupted score fields ALWAYS propagate incomplete-bank status cleanly across every view.
    """
    req_seeds = [str(s) for s in seeds]
    exp_sw_counts = {s: PRESPECIFIED_SWARM_MATCHED_COUNT_PER_SEED for s in req_seeds}
    exp_so_counts = {s: PRESPECIFIED_SOLO_BANK_SIZE for s in req_seeds}

    matched_swarm_valid: list[Mapping[str, Any]] = []
    matched_solo_valid: list[Mapping[str, Any]] = []
    prespecified_ids_exact = True
    for s in req_seeds:
        exp_sw_id = PRESPECIFIED_SWARM_MATCHED_RUN_IDS.get((model, k, s))
        exp_so_ids = PRESPECIFIED_SOLO_BANK_RUN_IDS.get((model, s), ())
        sw_sel, sw_exact = _select_prespecified_runs(swarm_runs, (exp_sw_id,) if exp_sw_id else (), s)
        so_sel, so_exact = _select_prespecified_runs(solo_runs, exp_so_ids, s)
        if not (sw_exact and so_exact):
            prespecified_ids_exact = False
        matched_swarm_valid.extend(r for r in sw_sel if _is_valid_primary_score_record(r))
        matched_solo_valid.extend(r for r in so_sel if _is_valid_primary_score_record(r))

    # 1. Raw per-agent score (Primary! Apply frozen prespecified run-ID membership gate FIRST before computing
    #    ANY matched estimates, per-seed ratios, or reciprocals so rejected banks NEVER publish numeric values
    #    or Pillar B hurdles regardless of numeric scale/overflow; Sol R41 P0-1, Opus R41 P1-2!)
    sw_raw = _group_by_seed(matched_swarm_valid, lambda r: _exact_per_agent_val(r["score"], r["n"]))
    so_raw = _group_by_seed(matched_solo_valid, lambda r: _exact_per_agent_val(r["score"], r["n"]))

    def _rejected_arith_view(rng_seed_val: int) -> dict[str, Any]:
        return {
            "ratio": None,
            "shortfall": None,
            "numerator_mean": None,
            "denominator_mean": None,
            "per_seed_ratios": {s: None for s in req_seeds},
            "per_seed_status": {s: "prespecified_run_id_mismatch" for s in req_seeds},
            "seed_min": None,
            "seed_max": None,
            "ci_low": None,
            "ci_high": None,
            "ci_low_status": "prespecified_run_id_mismatch",
            "ci_high_status": "prespecified_run_id_mismatch",
            "ci_type": None,
            "requested_seeds": list(req_seeds),
            "matched_seeds": [],
            "effective_sample": {
                "swarm_counts": {s: len(sw_raw.get(s, [])) for s in req_seeds},
                "solo_counts": {s: len(so_raw.get(s, [])) for s in req_seeds},
                "expected_swarm_counts": dict(exp_sw_counts),
                "expected_solo_counts": dict(exp_so_counts),
            },
            "rng_seed_used": rng_seed_val,
            "n_boot": N_BOOT,
            "status": "prespecified_run_id_mismatch",
        }

    def _rejected_geo_view() -> dict[str, Any]:
        return {
            "status": "prespecified_run_id_mismatch",
            "comparator_mode": "unavailable",
            "evaluation_method": "unavailable",
            "d_port": None,
            "sigma_geo_port": None,
            "shortfall_geo_port": None,
            "d_naive": None,
            "sigma_geo_naive": None,
            "per_seed_d_port": {s: None for s in req_seeds},
            "bias_adjusted_sigma_geo_port_plugin": None,
            "requested_seeds": list(req_seeds),
            "matched_seeds": [],
            "effective_sample": {
                "swarm_counts": {s: len(sw_raw.get(s, [])) for s in req_seeds},
                "solo_counts": {s: len(so_raw.get(s, [])) for s in req_seeds},
                "expected_swarm_counts": dict(exp_sw_counts),
                "expected_solo_counts": dict(exp_so_counts),
            },
        }

    bot_cell = bot_info["by_size"][str(k)]
    rho_pool_2 = float(bot_cell["rho_pooled_two_seed"])
    rho_pool_5 = float(bot_cell["rho_pooled_five_seed"])
    rho_pw = bot_cell["rho_per_world"]
    rho_pool_2_f, rho_pool_5_f, rho_pw_f, rho_exact_source = _resolve_exact_bot_rho_fractions_with_source(
        bot_info, k, req_seeds
    )

    all_sw_valid = [r for r in swarm_runs if _is_valid_primary_score_record(r)]
    sw_excmp_vals = [r["accounting"]["scenarios"]["ex_order_wealth_scaled_score"] for r in matched_swarm_valid]
    so_excmp_vals = [r["accounting"]["scenarios"]["ex_order_wealth_scaled_score"] for r in matched_solo_valid]
    nonpos_sw_cmp = sum(1 for v in sw_excmp_vals if not _is_finite_real_or_fraction(v) or _to_exact_fraction(v) <= 0)
    nonpos_so_cmp = sum(1 for v in so_excmp_vals if not _is_finite_real_or_fraction(v) or _to_exact_fraction(v) <= 0)

    bot_pdir: str | None = None
    bot_pdir_5: str | None = None
    bot_pw_pdir: dict[str, str] = {}
    bot_recip_m: float | None = None
    bot_recip_st: str | None = None
    bot_sf_st = "ok"

    if not prespecified_ids_exact:
        raw_matched = _rejected_arith_view(RNG_SEED + k)
        raw_ok = False
        all_sw_mean = None
        all_seed_ratio = None
        all_seed_naive_geo = None
        bot_pooled_ratio = None
        bot_pooled_shortfall = None
        bot_pooled_5_ratio = None
        bot_per_world = {s: None for s in req_seeds}
        bot_per_world_mean = None
        bot_status = "prespecified_run_id_mismatch"
        ex_order_uncomp = _rejected_arith_view(RNG_SEED + 100 + k)
        ex_order_cmp = _rejected_arith_view(RNG_SEED + 200 + k)
        scen_vals: list[float] = []
        ex_gh = _rejected_arith_view(RNG_SEED + 300 + k)
        geo_port = _rejected_geo_view()
    else:
        raw_had_large = (
            any(_is_large_exact_int(r["score"]) for r in matched_swarm_valid)
            or any(_is_large_exact_int(r["score"]) for r in matched_solo_valid)
            or any(
                sum(int(r["score"]) for r in matched_solo_valid if str(r["seed"]) == s) >= (1 << 53)
                for s in req_seeds
            )
        )
        raw_matched = matched_arithmetic_ratio(
            sw_raw, so_raw, req_seeds, n_boot=N_BOOT, rng_seed=RNG_SEED + k,
            expected_swarm_counts=exp_sw_counts, expected_solo_counts=exp_so_counts,
            force_exact=raw_had_large,
        )
        raw_ok = raw_matched.get("status") == "ok"

        # All-seed arithmetic & naive geometric sensitivity (strictly gated on complete prespecified solo bank & finite swarm runs!)
        all_sw_pas = [_fraction_to_pos_float_classified(_exact_per_agent_val(r["score"], r["n"]))[0] for r in all_sw_valid]  # type: ignore[arg-type]
        all_sw_pas_ok = raw_ok and bool(all_sw_valid) and len(all_sw_valid) == len(swarm_runs) and all(v is not None for v in all_sw_pas)
        all_sw_mean = (
            float(statistics.mean(float(v) for v in all_sw_pas if v is not None))
            if all_sw_pas_ok
            else None
        )
        matched_so_mean = raw_matched.get("denominator_mean") if raw_ok else None
        all_seed_ratio = safe_ratio(all_sw_mean, matched_so_mean, require_positive_num=True) if raw_ok else None
        all_seed_naive_geo: float | None = None
        matched_so_pas = [_fraction_to_pos_float_classified(_exact_per_agent_val(r["score"], r["n"]))[0] for r in matched_solo_valid]  # type: ignore[arg-type]
        if (
            all_sw_pas_ok
            and matched_solo_valid
            and all(v is not None and v > 0.0 for v in matched_so_pas)
        ):
            sw_log_m = float(statistics.mean(math.log(float(v)) for v in all_sw_pas if v is not None))
            so_log_m = float(statistics.mean(math.log(float(v)) for v in matched_so_pas if v is not None))
            diff_log = sw_log_m - so_log_m
            if math.isfinite(diff_log):
                all_seed_naive_geo = float(math.exp(diff_log))

        # 2. Bot-referenced normalization (`StewardCastle`: pooled two-seed AND per-world, using authoritative
        #    exact rational control references derived from integer scores & seat counts; Sol R40 P0-1..2, Opus R40 P1-4!)
        raw_banks_positive_complete = (
            raw_matched.get("status") in ("ok", "numeric_overflow", "numeric_underflow")
            and all(sw_raw.get(s) and so_raw.get(s) for s in req_seeds)
        )
        if raw_banks_positive_complete:
            sw_means_f_raw = {
                s: sum((_to_exact_fraction(v) for v in sw_raw[s]), Fraction(0)) / len(sw_raw[s])
                for s in req_seeds
            }
            so_means_f_raw = {
                s: sum((_to_exact_fraction(v) for v in so_raw[s]), Fraction(0)) / len(so_raw[s])
                for s in req_seeds
            }
            num_f_raw = sum(sw_means_f_raw.values(), Fraction(0)) / len(req_seeds)
            den_f_raw = sum(so_means_f_raw.values(), Fraction(0)) / len(req_seeds)
            (
                bot_pooled_ratio,
                bot_status,
                bot_pooled_shortfall,
                bot_sf_st,
                bot_pdir,
                bot_recip_m,
                bot_recip_st,
            ) = _exact_bot_normalized_ratio(
                num_f_raw,
                den_f_raw,
                rho_pool_2,
                raw_matched.get("ratio"),
                rho_exact_f=rho_pool_2_f,
                force_exact=raw_had_large,
            )
            bot_pooled_5_ratio, _, _, _, bot_pdir_5, _, _ = _exact_bot_normalized_ratio(
                num_f_raw,
                den_f_raw,
                rho_pool_5,
                raw_matched.get("ratio"),
                rho_exact_f=rho_pool_5_f,
                force_exact=raw_had_large,
            )
            bot_per_world = {}
            for s in req_seeds:
                bpw_v, _, _, _, bpw_pdir, _, _ = _exact_bot_normalized_ratio(
                    sw_means_f_raw[s],
                    so_means_f_raw[s],
                    rho_pw.get(s),
                    (raw_matched.get("per_seed_ratios") or {}).get(s),
                    rho_exact_f=rho_pw_f.get(s),
                    force_exact=raw_had_large,
                )
                bot_per_world[s] = bpw_v
                if bpw_pdir is not None:
                    bot_pw_pdir[s] = bpw_pdir
            valid_pw = [v for v in bot_per_world.values() if v is not None]
            bot_per_world_mean = float(statistics.mean(valid_pw)) if len(valid_pw) == len(req_seeds) and valid_pw else None
        else:
            bot_pooled_ratio = None
            bot_pooled_shortfall = None
            bot_pooled_5_ratio = None
            bot_per_world = {s: None for s in req_seeds}
            bot_per_world_mean = None
            bot_status = str(raw_matched.get("status") or "incomplete_or_nonfinite_bank")

        # 3. First-Order Partial-Equilibrium Ex-Order Scenarios (NOT bounds! Strictly on prespecified valid runs!)
        sw_ex0 = _group_by_seed(
            matched_swarm_valid,
            lambda r: _exact_per_agent_val(r["accounting"]["scenarios"].get("ex_order_uncompounded_score"), r["n"]),
        )
        so_ex0 = _group_by_seed(
            matched_solo_valid,
            lambda r: _exact_per_agent_val(r["accounting"]["scenarios"].get("ex_order_uncompounded_score"), r["n"]),
        )
        ex0_had_large = _has_large_scenario_scores(
            matched_swarm_valid, matched_solo_valid, "ex_order_uncompounded_score", req_seeds
        )
        ex_order_uncomp = matched_arithmetic_ratio(
            sw_ex0, so_ex0, req_seeds, n_boot=N_BOOT, rng_seed=RNG_SEED + 100 + k,
            expected_swarm_counts=exp_sw_counts, expected_solo_counts=exp_so_counts,
            force_exact=ex0_had_large,
        )

        sw_excmp = _group_by_seed(
            matched_swarm_valid,
            lambda r: _exact_per_agent_val(r["accounting"]["scenarios"].get("ex_order_wealth_scaled_score"), r["n"]),
        )
        so_excmp = _group_by_seed(
            matched_solo_valid,
            lambda r: _exact_per_agent_val(r["accounting"]["scenarios"].get("ex_order_wealth_scaled_score"), r["n"]),
        )
        excmp_had_large = _has_large_scenario_scores(
            matched_swarm_valid, matched_solo_valid, "ex_order_wealth_scaled_score", req_seeds
        )
        ex_order_cmp = matched_arithmetic_ratio(
            sw_excmp, so_excmp, req_seeds, n_boot=N_BOOT, rng_seed=RNG_SEED + 200 + k,
            expected_swarm_counts=exp_sw_counts, expected_solo_counts=exp_so_counts,
            force_exact=excmp_had_large,
        )
        scen_vals = [v for v in (ex_order_uncomp.get("ratio"), ex_order_cmp.get("ratio")) if v is not None]

        # 4. First-Order Ex-Great-House Scenario
        sw_exgh = _group_by_seed(
            matched_swarm_valid,
            lambda r: _exact_per_agent_val(r["accounting"]["scenarios"].get("ex_great_house_score"), r["n"]),
        )
        so_exgh = _group_by_seed(
            matched_solo_valid,
            lambda r: _exact_per_agent_val(r["accounting"]["scenarios"].get("ex_great_house_score"), r["n"]),
        )
        exgh_had_large = _has_large_scenario_scores(
            matched_swarm_valid, matched_solo_valid, "ex_great_house_score", req_seeds
        )
        ex_gh = matched_arithmetic_ratio(
            sw_exgh, so_exgh, req_seeds, n_boot=N_BOOT, rng_seed=RNG_SEED + 300 + k,
            expected_swarm_counts=exp_sw_counts, expected_solo_counts=exp_so_counts,
            force_exact=exgh_had_large,
        )

        # 5. Jensen-corrected portfolio-matched geometric ratio (exact subsets k<=5, exact multinomial k in {10,20})
        geo_port = portfolio_geometric_ratio(
            sw_raw, so_raw, k, req_seeds, n_boot=N_BOOT, rng_seed=RNG_SEED,
            expected_swarm_counts=exp_sw_counts, expected_solo_counts=exp_so_counts,
        )

    # 6. Guarded Surplus Capture eta(k) — demonstrates clean alpha=0 rejection!
    bot_pa = float(bot_cell["matched_seeds_mean_per_agent"])
    eta_eval = guarded_surplus_capture(
        y=raw_matched.get("numerator_mean"),
        a=raw_matched.get("denominator_mean"),
        o=bot_pa,
        substrate=SUBSTRATE_V11_1,
        meta_y={"horizon": 100, "substrate_id": "v11.1-castle", "k": k, "resource_budget": "unmatched", "estimand": "arith_matched"},
        meta_a={"horizon": 100, "substrate_id": "v11.1-castle", "k": k, "resource_budget": "unmatched", "estimand": "arith_matched"},
        meta_o={"horizon": 100, "substrate_id": "v11.1-castle", "k": k, "resource_budget": "bot_0tok", "estimand": "arith_matched"},
    )
    # Also evaluate purely on symmetric alpha=0 with matching synthetic metadata to show degenerate_symmetric_alpha0
    eta_alpha0_check = guarded_surplus_capture(
        y=raw_matched.get("numerator_mean"),
        a=raw_matched.get("denominator_mean"),
        o=bot_pa,
        substrate=SUBSTRATE_V11_1,
    )

    bot_ref_block: dict[str, Any] = {
        "status": bot_status,
        "rho_pooled_two_seed": rho_pool_2,
        "rho_pooled_five_seed": rho_pool_5,
        "ratio_pooled_two_seed": bot_pooled_ratio,
        "shortfall_pooled_two_seed": bot_pooled_shortfall,
        "ratio_pooled_five_seed": bot_pooled_5_ratio,
        "per_world_ratios": bot_per_world,
        "per_world_mean": bot_per_world_mean,
    }
    if bot_pdir is not None:
        bot_ref_block["parity_direction"] = bot_pdir
    if bot_sf_st != "ok":
        bot_ref_block["shortfall_pooled_two_seed_status"] = bot_sf_st
    if rho_exact_source != "control_runs":
        bot_ref_block["rho_exact_source"] = rho_exact_source
    if bot_pdir_5 is not None:
        bot_ref_block["ratio_pooled_five_seed_parity_direction"] = bot_pdir_5
    if bot_pw_pdir:
        bot_ref_block["per_world_parity_direction"] = bot_pw_pdir
    if bot_recip_st is not None:
        bot_ref_block["reciprocal_m_star"] = bot_recip_m
        bot_ref_block["reciprocal_m_star_status"] = bot_recip_st

    return {
        "model": model,
        "n": k,
        "is_singleton_seed1_only": is_singleton,
        "n_swarm_matched": sum(len(sw_raw.get(s, [])) for s in seeds),
        "n_swarm_all": len(swarm_runs),
        "n_solo_matched": sum(len(so_raw.get(s, [])) for s in seeds),
        "matched_seeds": list(seeds),
        "raw_matched_primary": raw_matched,
        "all_seed_arithmetic_sensitivity": {
            "status": "ok" if raw_ok else str(raw_matched.get("status")),
            "swarm_seeds_all": sorted({str(r["seed"]) for r in all_sw_valid}),
            "swarm_mean_all_seeds": all_sw_mean,
            "ratio_vs_matched_solo": all_seed_ratio,
            "naive_geo_ratio_vs_matched_solo": all_seed_naive_geo,
            "shortfall_all_seeds": (1.0 - all_seed_ratio) if all_seed_ratio is not None else None,
            "has_unmatched_extra_seeds": len(swarm_runs) > sum(len(sw_raw.get(s, [])) for s in req_seeds),
        },
        "bot_referenced_steward_castle": bot_ref_block,
        "ex_order_scenarios": {
            "uncompounded": ex_order_uncomp,
            "wealth_scaled": ex_order_cmp,
            "scenario_span_min_max": [min(scen_vals), max(scen_vals)] if len(scen_vals) == 2 else None,
            "nonpositive_wealth_scaled_swarm_count": nonpos_sw_cmp,
            "nonpositive_wealth_scaled_solo_count": nonpos_so_cmp,
        },
        "ex_great_house_scenario": ex_gh,
        "geometric_portfolio": geo_port,
        "guarded_eta_v11_1": {
            "with_commensurability_check": eta_eval,
            "alpha0_degeneracy_check": eta_alpha0_check,
        },
    }


def compute_pillar_a(
    runs: Sequence[Mapping[str, Any]],
    controls: Mapping[str, Any],
) -> dict[str, Any]:
    """Compute all Pillar A tables, paired 5xSolo tests, dispersion tables, and national-accounts summaries."""
    by_mn: dict[tuple[str, int], list[Mapping[str, Any]]] = defaultdict(list)
    for r in runs:
        by_mn[(str(r["model"]), int(r["n"]))].append(r)

    # 1. FROZEN Prespecified 24 Two-World Matched Cells + ONLY Prespecified Astra N=20 Seed-1 Singleton Row
    # Never dynamically re-route a missing-seed primary cell into singleton_rows!
    two_world_cells: list[dict[str, Any]] = []
    singleton_rows: list[dict[str, Any]] = []

    for model, k in PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS:
        solos = by_mn.get((model, 1), [])
        swarms = by_mn.get((model, k), [])
        two_world_cells.append(
            _compute_cell_views(
                model, k, swarms, solos, PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS, controls, is_singleton=False
            )
        )

    for (model, k), singleton_seeds in PRESPECIFIED_PRIMARY_SINGLETON_CELLS.items():
        solos = by_mn.get((model, 1), [])
        swarms = by_mn.get((model, k), [])
        singleton_rows.append(
            _compute_cell_views(model, k, swarms, solos, singleton_seeds, controls, is_singleton=True)
        )

    # Headline verification counts (computed programmatically using exact pre-rounding parity; Sol R37 P0-2!)
    two_world_below_parity_raw = sum(
        1 for c in two_world_cells
        if ratio_is_below_parity(c["raw_matched_primary"])
    )
    singleton_below_parity_raw = sum(
        1 for c in singleton_rows
        if ratio_is_below_parity(c["raw_matched_primary"])
    )

    # 2. Tier 1 — Exact Realized `5 x Solo` vs `Shared(N=5)` (10 world-matched pairs: 5 models x seeds {1, 2})
    # Enforces exact prespecified run-ID membership AND unified score/per_agent validation!
    rho5_pool2 = float(controls["by_size"]["5"]["rho_pooled_two_seed"])
    rho5_pw = controls["by_size"]["5"]["rho_per_world"]
    rho5_pool2_f, _, rho5_pw_f = _resolve_exact_bot_rho_fractions(
        controls, 5, PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS
    )
    paired_5x_solo: list[dict[str, Any]] = []
    for model in PRIMARY_MODELS:
        for seed in PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS:
            exp_so_ids = PRESPECIFIED_SOLO_BANK_RUN_IDS[(model, seed)]
            exp_sw_id = PRESPECIFIED_SWARM_MATCHED_RUN_IDS[(model, 5, seed)]
            solos_s, so_exact = _select_prespecified_runs(by_mn.get((model, 1), []), exp_so_ids, seed)
            swarms_s, sw_exact = _select_prespecified_runs(by_mn.get((model, 5), []), (exp_sw_id,), seed)
            all_scores_valid = (
                so_exact
                and sw_exact
                and len(solos_s) == PRESPECIFIED_SOLO_BANK_SIZE
                and len(swarms_s) == PRESPECIFIED_SWARM_MATCHED_COUNT_PER_SEED
                and all(_is_valid_primary_score_record(r) for r in solos_s)
                and _is_valid_primary_score_record(swarms_s[0])
            )
            if not all_scores_valid:
                paired_5x_solo.append({
                    "model": model,
                    "seed": seed,
                    "status": "incomplete_or_invalid_bank",
                    "swarm_run": swarms_s[0]["run_name"] if swarms_s else None,
                    "solo_runs": [r["run_name"] for r in solos_s],
                    "expected_solo_run_ids": list(exp_so_ids),
                    "expected_swarm_run_id": exp_sw_id,
                    "shared_n5_score": None,
                    "sum_5x_solo_score": None,
                    "raw_ratio": None,
                    "raw_shortfall": None,
                    "bot_pooled_two_seed_ratio": None,
                    "bot_per_world_ratio": None,
                    "ex_order_uncompounded_ratio": None,
                    "ex_order_wealth_scaled_ratio": None,
                    "ex_great_house_ratio": None,
                })
                continue
            sw = swarms_s[0]
            sw_score_int = int(sw["score"])
            sum_solo = sum(int(r["score"]) for r in solos_s)
            need_exact_t1 = (
                sw_score_int <= 0
                or sum_solo <= 0
                or max(sw_score_int, sum_solo) >= (1 << 53)
                or abs(sw_score_int - sum_solo) * 1_000_000 <= max(sw_score_int, sum_solo)
            )
            raw_pdir: str | None = None
            raw_sf_st = "ok"
            if sw_score_int <= 0 or sum_solo <= 0:
                raw_r, raw_st, raw_sf = None, "nonpositive_value", None
            elif not need_exact_t1:
                raw_r = safe_ratio(sw_score_int, sum_solo, require_positive_num=True)
                raw_st = "ok" if raw_r is not None else "nonpositive_value"
                raw_sf = (1.0 - raw_r) if raw_r is not None else None
            else:
                # Exact-rational ratio and shortfall at large magnitudes (>= 2^53) and near parity (Sol R39 P0-3)!
                raw_r_f = Fraction(sw_score_int, sum_solo)
                raw_r, raw_st = _fraction_to_pos_float_classified(raw_r_f)
                if raw_r is not None:
                    raw_sf, raw_sf_st = _fraction_to_signed_float_classified(Fraction(1) - raw_r_f)
                    if raw_r == 1.0 and sw_score_int != sum_solo:
                        raw_pdir = "below_parity" if sw_score_int < sum_solo else "above_parity"
                else:
                    raw_sf = None

            bot_pool_r, _, _, _, bot_pool_pdir, _, _ = _exact_bot_normalized_ratio(
                Fraction(sw_score_int),
                Fraction(sum_solo),
                rho5_pool2,
                raw_r,
                rho_exact_f=rho5_pool2_f,
                force_exact=need_exact_t1,
            )
            bot_pw_r, _, _, _, bot_pw_pdir, _, _ = _exact_bot_normalized_ratio(
                Fraction(sw_score_int),
                Fraction(sum_solo),
                rho5_pw[seed],
                raw_r,
                rho_exact_f=rho5_pw_f.get(seed),
                force_exact=need_exact_t1,
            )

            solo_ex0_vals = [r["accounting"]["scenarios"].get("ex_order_uncompounded_score") for r in solos_s]
            sw_ex0 = sw["accounting"]["scenarios"].get("ex_order_uncompounded_score")
            ex0_r, ex0_st, ex0_pdir = _tier1_scenario_ratio(sw_ex0, solo_ex0_vals)

            solo_cmp_list = [r["accounting"]["scenarios"].get("ex_order_wealth_scaled_score") for r in solos_s]
            sw_cmp = sw["accounting"]["scenarios"].get("ex_order_wealth_scaled_score")
            excmp_r, excmp_st, excmp_pdir = _tier1_scenario_ratio(sw_cmp, solo_cmp_list)

            solo_exgh_vals = [r["accounting"]["scenarios"].get("ex_great_house_score") for r in solos_s]
            sw_exgh = sw["accounting"]["scenarios"].get("ex_great_house_score")
            exgh_r, exgh_st, exgh_pdir = _tier1_scenario_ratio(sw_exgh, solo_exgh_vals)

            pair_rec: dict[str, Any] = {
                "model": model,
                "seed": seed,
                "status": raw_st,
                "swarm_run": sw["run_name"],
                "solo_runs": [r["run_name"] for r in solos_s],
                "shared_n5_score": sw_score_int,
                "sum_5x_solo_score": int(sum_solo),
                "raw_ratio": raw_r,
                "raw_shortfall": raw_sf,
                "bot_pooled_two_seed_ratio": bot_pool_r,
                "bot_per_world_ratio": bot_pw_r,
                "ex_order_uncompounded_ratio": ex0_r,
                "ex_order_wealth_scaled_ratio": excmp_r,
                "ex_great_house_ratio": exgh_r,
            }
            if raw_pdir is not None:
                pair_rec["raw_parity_direction"] = raw_pdir
            if raw_sf_st != "ok":
                pair_rec["raw_shortfall_status"] = raw_sf_st
            if bot_pool_pdir is not None:
                pair_rec["bot_pooled_two_seed_parity_direction"] = bot_pool_pdir
            if bot_pw_pdir is not None:
                pair_rec["bot_per_world_parity_direction"] = bot_pw_pdir
            if ex0_pdir is not None:
                pair_rec["ex_order_uncompounded_parity_direction"] = ex0_pdir
            if ex0_st in ("numeric_overflow", "numeric_underflow"):
                pair_rec["ex_order_uncompounded_status"] = ex0_st
            if excmp_pdir is not None:
                pair_rec["ex_order_wealth_scaled_parity_direction"] = excmp_pdir
            if excmp_st in ("numeric_overflow", "numeric_underflow"):
                pair_rec["ex_order_wealth_scaled_status"] = excmp_st
            if exgh_pdir is not None:
                pair_rec["ex_great_house_parity_direction"] = exgh_pdir
            if exgh_st in ("numeric_overflow", "numeric_underflow"):
                pair_rec["ex_great_house_status"] = exgh_st
            paired_5x_solo.append(pair_rec)

    # 3. Extra-Seed Swarm Dispersion Table (Sol/Neon N=5 s1..4; Hydrogen N=3..20 s1..6)
    extra_seed_dispersion: list[dict[str, Any]] = []
    for (model, k), rs in sorted(by_mn.items()):
        extra = [r for r in rs if str(r["seed"]) not in ("1", "2")]
        if not extra:
            continue
        pas_valid: list[float] = []
        for r in rs:
            if _is_valid_primary_score_record(r):
                pa_fl, pa_st = _fraction_to_pos_float_classified(_exact_per_agent_val(r["score"], r["n"]))  # type: ignore[arg-type]
                if pa_st == "ok" and pa_fl is not None:
                    pas_valid.append(pa_fl)
        all_pa_ok = (len(pas_valid) == len(rs) and bool(pas_valid))
        q25, q50, q75 = ([float(x) for x in np.percentile(pas_valid, [25, 50, 75])] if all_pa_ok else [None, None, None])
        extra_seed_dispersion.append({
            "model": model,
            "n": k,
            "n_total_seeds": len(rs),
            "seeds_present": sorted(str(r["seed"]) for r in rs),
            "per_seed_per_agent": {
                str(r["seed"]): (
                    _fraction_to_pos_float_classified(_exact_per_agent_val(r["score"], r["n"]))[0]  # type: ignore[arg-type]
                    if _is_valid_primary_score_record(r)
                    else None
                )
                for r in sorted(rs, key=lambda x: str(x["seed"]))
            },
            "mean_per_agent": float(statistics.mean(pas_valid)) if all_pa_ok else None,
            "median_per_agent": q50,
            "iqr_per_agent": (q75 - q25) if (q75 is not None and q25 is not None) else None,
            "min_per_agent": min(pas_valid) if all_pa_ok else None,
            "max_per_agent": max(pas_valid) if all_pa_ok else None,
            "note": "World-level dispersion across distinct seeds; seeds 3+ have no solo baseline match.",
        })

    # 4. Complete Per-(Model, N) Descriptive Scaling Table (all 9 models, including Swarm-Only Cohort!)
    def _exact_median_frac(vals: Sequence[Fraction]) -> Fraction:
        svals = sorted(vals)
        m = len(svals)
        if m % 2 == 1:
            return svals[m // 2]
        return (svals[m // 2 - 1] + svals[m // 2]) / 2

    all_models_scaling: list[dict[str, Any]] = []
    for model in ALL_MODELS:
        for k in SWARM_SIZES:
            rs = by_mn.get((model, k), [])
            if not rs:
                continue
            valid_rs = [r for r in rs if _is_valid_primary_score_record(r)]
            all_valid = (len(valid_rs) == len(rs) and bool(valid_rs))
            tots_int = [int(r["score"]) for r in valid_rs]
            has_large_tot = any(abs(v) >= (1 << 53) for v in tots_int)
            med_tot: float | None = None
            med_tot_st = "ok"
            mean_tot: float | None = None
            mean_tot_st = "ok"
            med_pa: float | None = None
            med_pa_st = "ok"
            mean_pa: float | None = None
            mean_pa_st = "ok"
            min_pa: float | None = None
            min_pa_st = "ok"
            max_pa: float | None = None
            max_pa_st = "ok"
            if all_valid:
                if not has_large_tot:
                    pas_fl = [float(r["per_agent"]) for r in valid_rs]
                    med_tot = float(statistics.median(tots_int))
                    mean_tot = float(statistics.mean(tots_int))
                    med_pa = float(statistics.median(pas_fl))
                    mean_pa = float(statistics.mean(pas_fl))
                    min_pa = min(pas_fl)
                    max_pa = max(pas_fl)
                else:
                    tots_f = [Fraction(v) for v in tots_int]
                    pas_f = [_to_exact_fraction(_exact_per_agent_val(r["score"], r["n"])) for r in valid_rs]  # type: ignore[arg-type]
                    med_tot, med_tot_st = _fraction_to_pos_float_classified(_exact_median_frac(tots_f))
                    mean_tot, mean_tot_st = _fraction_to_pos_float_classified(sum(tots_f, Fraction(0)) / len(tots_f))
                    med_pa, med_pa_st = _fraction_to_pos_float_classified(_exact_median_frac(pas_f))
                    mean_pa, mean_pa_st = _fraction_to_pos_float_classified(sum(pas_f, Fraction(0)) / len(pas_f))
                    min_pa, min_pa_st = _fraction_to_pos_float_classified(min(pas_f))
                    max_pa, max_pa_st = _fraction_to_pos_float_classified(max(pas_f))
            row_sc: dict[str, Any] = {
                "model": model,
                "cohort_group": "primary_solo_anchored" if model in PRIMARY_MODELS else "swarm_only",
                "n": k,
                "count": len(rs),
                "is_singleton": len(rs) == 1,
                "ci_type": "singleton_no_solo_baseline" if (len(rs) == 1 and model in SWARM_ONLY_MODELS) else None,
                "seeds": sorted(str(r["seed"]) for r in rs),
                "median_total_score": med_tot,
                "mean_total_score": mean_tot,
                "median_per_agent": med_pa,
                "mean_per_agent": mean_pa,
                "min_per_agent": min_pa,
                "max_per_agent": max_pa,
            }
            if med_tot_st != "ok":
                row_sc["median_total_score_status"] = med_tot_st
            if mean_tot_st != "ok":
                row_sc["mean_total_score_status"] = mean_tot_st
            if med_pa_st != "ok":
                row_sc["median_per_agent_status"] = med_pa_st
            if mean_pa_st != "ok":
                row_sc["mean_per_agent_status"] = mean_pa_st
            if min_pa_st != "ok":
                row_sc["min_per_agent_status"] = min_pa_st
            if max_pa_st != "ok":
                row_sc["max_per_agent_status"] = max_pa_st
            all_models_scaling.append(row_sc)

    # 5. National Accounts Corpus Verification & Summary by Model
    max_city_res = max(abs(r["accounting"]["invariants"]["city_residual"]) for r in runs)
    max_seat_res = max(abs(r["accounting"]["invariants"]["max_seat_residual"]) for r in runs)
    max_proj_res = max(abs(r["accounting"]["invariants"]["max_project_escrow_residual"]) for r in runs)
    max_transfer_net = max(abs(r["accounting"]["invariants"]["inter_agent_transfers_net"]) for r in runs)
    max_trader_diff = max(abs(r["accounting"]["invariants"]["trader_reconciliation_diff"]) for r in runs)
    max_castle_delta = max(abs(r["accounting"]["invariants"]["castle_valuation_delta"]) for r in runs)

    if not (max_city_res == 0 and max_seat_res == 0 and max_proj_res == 0):
        raise RuntimeError(
            f"Corpus accounting invariant failed: city={max_city_res}, seat={max_seat_res}, proj={max_proj_res}"
        )
    if not (max_transfer_net == 0 and max_trader_diff == 0 and max_castle_delta == 0):
        raise RuntimeError(
            f"Corpus transfer/trader/castle invariant failed: transfer={max_transfer_net}, "
            f"trader={max_trader_diff}, castle={max_castle_delta}"
        )

    gh_runs_count = sum(1 for r in runs if r["accounting"]["monuments_detail"]["great_house_count"] > 0)
    wt_runs_count = sum(1 for r in runs if r["accounting"]["monuments_detail"]["watchtower_count"] > 0)

    # Model-level flow share averages (each bucket / score, guarded for score > 0)
    acct_by_model: dict[str, Any] = {}
    for model in ALL_MODELS:
        mrs = [r for r in runs if r["model"] == model]
        if not mrs:
            continue
        pos = [
            r for r in mrs
            if _is_finite_real_or_fraction(r.get("score")) and _to_exact_fraction(r["score"]) > 0
        ]
        def _mean_share(fn):
            if not pos:
                return None
            shares: list[float] = []
            for r in pos:
                sc = r["score"]
                val = fn(r)
                if (isinstance(sc, int) and not isinstance(sc, bool) and abs(sc) >= (1 << 53)) or isinstance(sc, Fraction):
                    sh, sh_st = _fraction_to_signed_float_classified(_to_exact_fraction(val) / _to_exact_fraction(sc))
                    if sh_st != "ok" or sh is None:
                        return None
                    shares.append(sh)
                else:
                    shares.append(val / float(sc))
            return float(statistics.mean(shares))
        acct_by_model[model] = {
            "runs": len(mrs),
            "great_house_runs": sum(1 for r in mrs if r["accounting"]["monuments_detail"]["great_house_count"] > 0),
            "watchtower_runs": sum(1 for r in mrs if r["accounting"]["monuments_detail"]["watchtower_count"] > 0),
            "mean_share_net_production_va": _mean_share(lambda r: r["accounting"]["buckets"]["net_production_value_added"]),
            "mean_share_house_tax": _mean_share(lambda r: r["accounting"]["buckets"]["house_tax_revenue"]),
            "mean_share_great_house_tax": _mean_share(lambda r: r["accounting"]["sub_components"]["great_house_private_tax"]),
            "mean_share_house_consumption": _mean_share(lambda r: r["accounting"]["buckets"]["house_consumption_cost"]),
            "mean_share_building_upkeep": _mean_share(lambda r: r["accounting"]["buckets"]["building_upkeep_cost"]),
            "mean_share_trader_arbitrage": _mean_share(lambda r: r["accounting"]["buckets"]["net_trader_arbitrage"]),
            "mean_share_commission_surplus": _mean_share(lambda r: r["accounting"]["buckets"]["net_commission_surplus"]),
            "mean_share_civic_and_capital_val": _mean_share(lambda r: r["accounting"]["buckets"]["net_capital_and_civic_valuation"]),
            "mean_share_great_house_direct_net": _mean_share(lambda r: r["accounting"]["scenarios"]["great_house_direct_attributable_total"]),
        }

    # Separate domain-undefined (None) vs. nonpositive (<= 0) stripped score counts across all runs (Opus R4 P1-6)
    nonpos_ex_ord_uncomp = sum(1 for r in runs if r["accounting"]["scenarios"]["ex_order_uncompounded_score"] <= 0)
    undef_ex_ord_wscaled = sum(
        1 for r in runs if r["accounting"]["scenarios"]["ex_order_wealth_scaled_score"] is None
    )
    nonpos_ex_ord_wscaled = sum(
        1 for r in runs
        if (r["accounting"]["scenarios"]["ex_order_wealth_scaled_score"] is not None
            and r["accounting"]["scenarios"]["ex_order_wealth_scaled_score"] <= 0)
    )
    nonpos_ex_gh = sum(1 for r in runs if r["accounting"]["scenarios"]["ex_great_house_score"] <= 0)

    all_primary_complete = all(
        c["raw_matched_primary"]["status"] == "ok" and c["geometric_portfolio"]["status"] == "ok"
        for c in (two_world_cells + singleton_rows)
    ) and all(p["status"] == "ok" for p in paired_5x_solo)

    return {
        "protocol_config": {
            "n_boot": N_BOOT,
            "rng_seed_base": RNG_SEED,
            "bootstrap_seed_rule": (
                "raw: RNG_SEED + k; ex_order_uncompounded: RNG_SEED + 100 + k; "
                "ex_order_wealth_scaled: RNG_SEED + 200 + k; ex_great_house: RNG_SEED + 300 + k"
            ),
            "solo_bank_size_per_seed": PRESPECIFIED_SOLO_BANK_SIZE,
            "swarm_matched_count_per_seed": PRESPECIFIED_SWARM_MATCHED_COUNT_PER_SEED,
            "prespecified_two_world_cells_count": len(PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS),
            "prespecified_singleton_cells": [
                {"model": m, "n": k, "seeds": list(s)}
                for (m, k), s in PRESPECIFIED_PRIMARY_SINGLETON_CELLS.items()
            ],
            "geo_port_k_le_5_method": "exact_subset_enumeration",
            "geo_port_k_gt_5_method": "exact_multinomial_empirical_bank",
        },
        "primary_endpoint_definition": (
            f"Two-world matched (seeds {{1, 2}}, equal 0.5/0.5 weights) Raw Arithmetic Mean Ratio "
            f"across {len(two_world_cells)} prespecified primary cells; Astra N=20 reported in a separate seed-1-only singleton row."
        ),
        "headline_counts": {
            "prespecified_cells_complete": all_primary_complete,
            "two_world_cells_total": len(two_world_cells),
            "two_world_cells_complete": sum(1 for c in two_world_cells if c["raw_matched_primary"]["status"] == "ok"),
            "two_world_cells_below_parity_raw": two_world_below_parity_raw,
            "singleton_cells_total": len(singleton_rows),
            "singleton_cells_complete": sum(1 for c in singleton_rows if c["raw_matched_primary"]["status"] == "ok"),
            "singleton_cells_below_parity_raw": singleton_below_parity_raw,
            "paired_5x_solo_total": len(paired_5x_solo),
            "paired_5x_solo_complete": sum(1 for p in paired_5x_solo if p["status"] == "ok"),
            "paired_5x_solo_below_parity_raw": sum(
                1 for p in paired_5x_solo
                if p["status"] == "ok" and p["raw_ratio"] is not None and (
                    (p["shared_n5_score"] < p["sum_5x_solo_score"])
                    if (p.get("shared_n5_score") is not None and p.get("sum_5x_solo_score") is not None)
                    else (p["raw_ratio"] < 1.0)
                )
            ),
            "paired_5x_solo_below_parity_bot_pooled": sum(
                1 for p in paired_5x_solo
                if p["bot_pooled_two_seed_ratio"] is not None and (
                    (
                        Fraction(int(p["shared_n5_score"]), int(p["sum_5x_solo_score"]))
                        < (rho5_pool2_f if rho5_pool2_f is not None else Fraction(rho5_pool2))
                    )
                    if (
                        p.get("shared_n5_score") is not None
                        and p.get("sum_5x_solo_score") is not None
                        and (rho5_pool2_f is not None or (is_finite_number(rho5_pool2) and rho5_pool2 > 0.0))
                    )
                    else (
                        p["bot_pooled_two_seed_ratio"] < 1.0
                        or (
                            p["bot_pooled_two_seed_ratio"] == 1.0
                            and p.get("bot_pooled_two_seed_parity_direction") == "below_parity"
                        )
                    )
                )
            ),
            "great_house_runs_total": gh_runs_count,
            "watchtower_runs_total": wt_runs_count,
            "nonpositive_ex_order_uncompounded_runs": nonpos_ex_ord_uncomp,
            "undefined_ex_order_wealth_scaled_runs": undef_ex_ord_wscaled,
            "nonpositive_ex_order_wealth_scaled_runs": nonpos_ex_ord_wscaled,
            "nonpositive_ex_great_house_runs": nonpos_ex_gh,
        },
        "two_world_matched_cells": two_world_cells,
        "singleton_matched_rows": singleton_rows,
        "paired_5x_solo_vs_shared_n5": paired_5x_solo,
        "extra_seed_swarm_dispersion": extra_seed_dispersion,
        "all_models_scaling_summary": all_models_scaling,
        "accounting_invariants_corpus": {
            "runs_verified": len(runs),
            "max_city_residual": max_city_res,
            "max_seat_residual": max_seat_res,
            "max_project_escrow_residual": max_proj_res,
            "max_inter_agent_transfer_net": max_transfer_net,
            "max_trader_reconciliation_diff": max_trader_diff,
            "max_castle_valuation_delta": max_castle_delta,
        },
        "accounting_by_model": acct_by_model,
    }
