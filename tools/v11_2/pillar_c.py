"""Pillar C (Axes C1, C2, C3) — Recorded Resource Frontier, Descriptive Channels & Clone Heterogeneity.

Implements Spec v2.3.2 §§5.1–5.3:
- C1: Exact corpus-wide attempt partition (`recorded_dispatch_attempts` [proved vs error],
  `locally_blocked_unlaunched`, `interrupted_placeholders`), `backend_retries` distribution,
  usage/cost coverage ledgers, `claude` CLI list-price estimate strictly separated from `openai`
  billed API cost, `agy` verbatim fields + `[inclusive, additive]` bracket, `summed_receipt_seconds`,
  full-usage observed resource frontier + modeled `k x Solo` reference portfolios
- C2: Purely descriptive `FE-World` (matched seeds {1, 2}) and `FE-All` (all seeds)
  regressions on `z = ln(score / N)` with 5 pre-specified predictors (`C_chat`, `C_board`, `C_auto_share`,
  `C_cross_stig`, `C_market`), pair-preserving drop rule for `score <= 0` or `None` predictor,
  run-weighted AND equal-cell-weighted (`w = 1/n_cell`), rank/zero-variance guard, VIF, separate
  `max_hat_leverage` & `max_cooks_distance`, per-model slopes, and LOMO stability — ZERO p-values / FDR!
- C3: Private (`seat_wealth`) vs public-capital-attributed (`seat_wealth_attributed_int`) Gini & C_top,
  active & cumulative library concentration, descriptive zero-step / low-activity / low-attributed-gain flags,
  and cross-play readiness schema (`status = "schema_ready_no_runs_yet"`)
"""

from __future__ import annotations

import math
import statistics
from collections import Counter, defaultdict
from fractions import Fraction
from typing import Any, Mapping, Sequence

import numpy as np

from eridu import wake as W

from . import (
    ALL_MODELS,
    MULTI_SIZES,
    PRESPECIFIED_PRIMARY_SINGLETON_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS,
    PRESPECIFIED_SOLO_BANK_RUN_IDS,
    PRESPECIFIED_SWARM_MATCHED_RUN_IDS,
    PRIMARY_MODELS,
    SWARM_SIZES,
)
from .stats_util import is_finite_number, safe_ratio, wealth_inequality_metrics, weighted_fe_ols


C2_CAUSAL_STATUS = "observational_descriptive_non_causal"
C2_INFERENCE_POLICY = (
    "Purely descriptive standardized FE slopes and diagnostics (no permutation p-values "
    "or BH-FDR claims, per Spec v2.3 §5.2, because seed-by-model responses, cohorts, and "
    "launch batches prevent exact exchangeability)."
)


def build_c1_scope_note(pin_coverage_audit: Mapping[str, Any]) -> str:
    """Deterministically build the canonical C1 methodological scope note from `pin_coverage_audit`."""
    multi_cohort_verified = list(pin_coverage_audit.get("multi_cohort_verified_backends") or ())
    mixed_cohort_verified = list(pin_coverage_audit.get("mixed_cohort_verified_backends") or ())
    single_cohort_per_model_disjoint = list(pin_coverage_audit.get("single_cohort_per_model_disjoint_backends") or ())
    single_cohort_verified = list(pin_coverage_audit.get("single_cohort_verified_backends") or ())
    multi_str = ", ".join(multi_cohort_verified) if multi_cohort_verified else "none verified in sample"
    extra_clauses: list[str] = []
    if mixed_cohort_verified:
        extra_clauses.append(
            f"{', '.join(mixed_cohort_verified)} has mixed model-level cohort coverage "
            "(all models carry consistent server-reported pin IDs, with at least one model spanning multiple cohorts "
            "and at least one observed in a single cohort — see per_model_pin_cohort_status)"
        )
    if single_cohort_per_model_disjoint:
        extra_clauses.append(
            f"{', '.join(single_cohort_per_model_disjoint)} carries consistent provider-reported pin IDs where each "
            "observed model spans only one rules cohort (though different models were observed in different cohorts — "
            "within-model cross-cohort drift not testable)"
        )
    if single_cohort_verified:
        extra_clauses.append(
            f"{', '.join(single_cohort_verified)} carries consistent provider-reported pin IDs within a single "
            "common rules cohort (each model observed in one cohort — cross-cohort drift not testable)"
        )
    single_clause = f" (whereas {'; '.join(extra_clauses)})" if extra_clauses else ""
    return (
        "Measures recorded resource efficiency and the observed score-vs.-resource frontier, NOT "
        "an equal-compute matched-budget counterfactual. Cross-lab token comparisons carry unquantified "
        "tokenizer differences; within-model N=1..20 comparisons share verified consistent server-reported pin IDs "
        f"across multiple cohorts on {multi_str}{single_clause} and a pinned local wake-budget tokenizer ({W.tokenizer_id()}), "
        "whereas provider-side tokenizers are not independently reported in receipts and Codex omits "
        "server-resolved model IDs so server-side model or tokenizer drift across campaign dates is unverified. "
        "Agy totals are bracketed [inclusive, additive] rather than pooled as single verified totals."
    )


def _exact_order_num(v: Any) -> Fraction:
    """Convert exact int, Fraction, or finite float to exact Fraction for precision-preserving Pareto comparisons (Sol R25 P1-3)."""
    if isinstance(v, bool) or not isinstance(v, (int, float, Fraction)):
        raise TypeError(f"Non-numeric Pareto coordinate: {v!r}")
    if isinstance(v, float) and not math.isfinite(v):
        raise ValueError(f"Non-finite Pareto coordinate: {v!r}")
    return Fraction(v)


def _exact_mean_fraction(vals: Sequence[Any]) -> Fraction:
    return sum((_exact_order_num(v) for v in vals), Fraction(0)) / Fraction(len(vals))


def _pareto_frontier_2d(points: Sequence[Mapping[str, Any]], x_key: str, y_key: str) -> list[dict[str, Any]]:
    """Return non-dominated points minimizing `x_key` (resource) and maximizing `y_key` (city score) with exact numeric comparisons (Sol R25/R26 P1-3/P1-1)."""
    ex_x_key = f"_exact_{x_key}"
    ex_y_key = f"_exact_{y_key}"
    valid: list[tuple[Fraction, Fraction, Mapping[str, Any]]] = []
    for p in points:
        xv = p.get(ex_x_key, p.get(x_key))
        yv = p.get(ex_y_key, p.get(y_key))
        if xv is None or yv is None or isinstance(xv, bool) or isinstance(yv, bool):
            continue
        if isinstance(xv, float) and not math.isfinite(xv):
            continue
        if isinstance(yv, float) and not math.isfinite(yv):
            continue
        fx, fy = _exact_order_num(xv), _exact_order_num(yv)
        if fx > 0 and fy > 0:
            valid.append((fx, fy, p))
    valid.sort(key=lambda item: (item[0], -item[1]))
    frontier: list[dict[str, Any]] = []
    best_y: Fraction | None = None
    for _, fy, p in valid:
        if best_y is None or fy > best_y:
            best_y = fy
            frontier.append({k: v for k, v in p.items() if not k.startswith("_exact_")})
    return frontier


def aggregate_c1_summaries(
    per_run_res: Sequence[Mapping[str, Any]],
    *,
    strict_prespecified_ids: bool = True,
) -> dict[str, Any]:
    """Pure shared C1 aggregator computing cell summaries, solo portfolios, within-model efficiency ratios & Pareto frontiers."""
    by_mn: dict[tuple[str, int], list[Mapping[str, Any]]] = defaultdict(list)
    for rec in per_run_res:
        by_mn[(rec["model"], rec["n"])].append(rec)

    cell_summaries: list[dict[str, Any]] = []
    frontier_candidates_tot: list[dict[str, Any]] = []
    frontier_candidates_out: list[dict[str, Any]] = []

    for model in ALL_MODELS:
        for k in SWARM_SIZES:
            rs = by_mn.get((model, k), [])
            if not rs:
                continue
            be = rs[0]["backend"]
            mean_sc_exact = _exact_mean_fraction([x["score"] for x in rs])
            mean_out_exact = _exact_mean_fraction([x["recorded_output_tokens_all"] for x in rs])
            mean_sc = float(statistics.mean(x["score"] for x in rs))
            mean_out = float(statistics.mean(x["recorded_output_tokens_all"] for x in rs))
            mean_wakes = float(statistics.mean(x["terminal_wake_attempts"] for x in rs))
            mean_secs = float(statistics.mean(x["summed_receipt_seconds_all"] for x in rs))
            cov_rates = [x.get("usage_coverage_rate") for x in rs]
            all_cov_known = bool(cov_rates) and all(is_finite_number(v) for v in cov_rates)
            min_usage_cov = float(min(float(v) for v in cov_rates)) if all_cov_known else None
            all_full_usage = bool(all_cov_known and min_usage_cov == 1.0)

            if be == "agy":
                mean_tot = None
                mean_tot_exact = None
                mean_agy_inc = float(statistics.mean(x["agy_total_tokens_inclusive_all"] for x in rs))
                mean_agy_add = float(statistics.mean(x["agy_total_tokens_additive_all"] for x in rs))
                sc_per_ktok = None
                sc_per_agy_inc = safe_ratio(mean_sc * 1000.0, mean_agy_inc)
                sc_per_agy_add = safe_ratio(mean_sc * 1000.0, mean_agy_add)
            else:
                mean_tot_exact = _exact_mean_fraction([x["recorded_total_tokens_all"] for x in rs])
                mean_tot = float(statistics.mean(x["recorded_total_tokens_all"] for x in rs))
                mean_agy_inc = None
                mean_agy_add = None
                sc_per_ktok = safe_ratio(mean_sc * 1000.0, mean_tot)
                sc_per_agy_inc = None
                sc_per_agy_add = None

            cli_vals = [x["cli_list_price_estimate_usd_all"] for x in rs if x["cli_list_price_estimate_usd_all"] is not None]
            api_vals = [x["billed_api_cost_usd_all"] for x in rs if x["billed_api_cost_usd_all"] is not None]
            mean_cli_usd = (
                float(statistics.mean(cli_vals))
                if (len(cli_vals) == len(rs) and all_full_usage and all(x["cost_coverage_rate"] == 1.0 for x in rs))
                else None
            )
            mean_api_usd = (
                float(statistics.mean(api_vals))
                if (len(api_vals) == len(rs) and all_full_usage and all(x["cost_coverage_rate"] == 1.0 for x in rs))
                else None
            )

            row = {
                "model": model,
                "backend": be,
                "n": k,
                "count": len(rs),
                "mean_city_score": mean_sc,
                "mean_per_agent_score": mean_sc / float(k),
                "min_usage_coverage_rate": min_usage_cov,
                "full_usage_coverage": all_full_usage,
                "mean_recorded_total_tokens": mean_tot,
                "mean_agy_total_inclusive": mean_agy_inc,
                "mean_agy_total_additive": mean_agy_add,
                "mean_recorded_output_tokens": mean_out,
                "mean_terminal_wakes": mean_wakes,
                "mean_summed_receipt_seconds": mean_secs,
                "mean_cli_list_price_usd": mean_cli_usd,
                "mean_billed_api_usd": mean_api_usd,
                "score_per_1k_total_tokens": sc_per_ktok,
                "score_per_1k_agy_inclusive": sc_per_agy_inc,
                "score_per_1k_agy_additive": sc_per_agy_add,
                "score_per_1k_output_tokens": safe_ratio(mean_sc * 1000.0, mean_out),
                "score_per_terminal_wake": safe_ratio(mean_sc, mean_wakes),
                "score_per_receipt_second": safe_ratio(mean_sc, mean_secs),
                "score_per_cli_list_price_usd": safe_ratio(mean_sc, mean_cli_usd) if mean_cli_usd else None,
                "score_per_billed_api_usd": safe_ratio(mean_sc, mean_api_usd) if mean_api_usd else None,
                "portfolio_type": "observed_city",
            }
            cell_summaries.append(row)
            if all_full_usage and mean_tot is not None:
                frontier_candidates_tot.append({
                    "label": f"{model} N={k}", "model": model, "n": k, "portfolio_type": "observed_city",
                    "full_usage_coverage": True, "tokens": mean_tot, "score": mean_sc,
                    "_exact_tokens": mean_tot_exact, "_exact_score": mean_sc_exact,
                })
            if all_full_usage:
                frontier_candidates_out.append({
                    "label": f"{model} N={k}", "model": model, "n": k, "portfolio_type": "observed_city",
                    "full_usage_coverage": True, "output_tokens": mean_out, "score": mean_sc,
                    "_exact_output_tokens": mean_out_exact, "_exact_score": mean_sc_exact,
                })

    solo_portfolios: list[dict[str, Any]] = []
    for model in PRIMARY_MODELS:
        s1 = [x for x in by_mn[(model, 1)] if str(x["seed"]) == "1"]
        s2 = [x for x in by_mn[(model, 1)] if str(x["seed"]) == "2"]
        if not s1 or not s2:
            continue
        be = s1[0]["backend"]
        sc_1 = 0.5 * (statistics.mean(x["score"] for x in s1) + statistics.mean(x["score"] for x in s2))
        out_1 = 0.5 * (statistics.mean(x["recorded_output_tokens_all"] for x in s1) + statistics.mean(x["recorded_output_tokens_all"] for x in s2))
        wakes_1 = 0.5 * (statistics.mean(x["terminal_wake_attempts"] for x in s1) + statistics.mean(x["terminal_wake_attempts"] for x in s2))
        tot_1 = (
            None if be == "agy" else
            0.5 * (statistics.mean(x["recorded_total_tokens_all"] for x in s1) + statistics.mean(x["recorded_total_tokens_all"] for x in s2))
        )
        agy_inc_1 = (
            0.5 * (statistics.mean(x["agy_total_tokens_inclusive_all"] for x in s1) + statistics.mean(x["agy_total_tokens_inclusive_all"] for x in s2))
            if be == "agy" else None
        )
        agy_add_1 = (
            0.5 * (statistics.mean(x["agy_total_tokens_additive_all"] for x in s1) + statistics.mean(x["agy_total_tokens_additive_all"] for x in s2))
            if be == "agy" else None
        )
        for k in MULTI_SIZES:
            ptype = "realized_subset_mean_k_le_5" if k <= 5 else "modeled_empirical_bank_k_gt_5"
            solo_portfolios.append({
                "model": model,
                "backend": be,
                "k": k,
                "portfolio_type": ptype,
                "allocation_rule": "Equal 0.5/0.5 weight across seeds {1, 2}, k independent solos summed",
                "expected_score": k * sc_1,
                "expected_output_tokens": k * out_1,
                "expected_total_tokens": (k * tot_1) if tot_1 is not None else None,
                "expected_agy_inclusive": (k * agy_inc_1) if agy_inc_1 is not None else None,
                "expected_agy_additive": (k * agy_add_1) if agy_add_1 is not None else None,
                "expected_terminal_wakes": k * wakes_1,
            })

    within_model_eff_ratios: list[dict[str, Any]] = []
    name_counts = Counter(x["run_name"] for x in per_run_res)
    by_name_res = {x["run_name"]: x for x in per_run_res if name_counts[x["run_name"]] == 1}
    target_cells = [
        (m, k, PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS) for (m, k) in PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS
    ] + [
        (m, k, s_tup) for (m, k), s_tup in PRESPECIFIED_PRIMARY_SINGLETON_CELLS.items()
    ]
    for model, k, req_seeds in target_cells:
        if strict_prespecified_ids:
            sw = []
            for s in req_seeds:
                rid = PRESPECIFIED_SWARM_MATCHED_RUN_IDS.get((model, k, s))
                row = by_name_res.get(rid) if rid is not None else None
                if row is not None and row["model"] == model and row["n"] == k and str(row["seed"]) == str(s):
                    sw.append(row)
            so_matched = []
            for s in req_seeds:
                for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS.get((model, s), ()):
                    row = by_name_res.get(rid)
                    if row is not None and row["model"] == model and row["n"] == 1 and str(row["seed"]) == str(s):
                        so_matched.append(row)
            expected_sw_n = len(req_seeds)
            expected_so_n = sum(len(PRESPECIFIED_SOLO_BANK_RUN_IDS.get((model, s), ())) for s in req_seeds)
            matched_seeds = list(req_seeds)
            bank_complete = (len(sw) == expected_sw_n and len(so_matched) == expected_so_n)
        else:
            sw = [x for x in by_mn.get((model, k), []) if str(x["seed"]) in req_seeds]
            if not sw:
                continue
            matched_seeds = sorted({str(x["seed"]) for x in sw})
            so_matched = [x for x in by_mn.get((model, 1), []) if str(x["seed"]) in matched_seeds]
            bank_complete = bool(sw and so_matched) and all(
                any(str(x["seed"]) == s for x in so_matched) for s in matched_seeds
            )

        if not bank_complete:
            within_model_eff_ratios.append({
                "model": model,
                "n": k,
                "matched_seeds": matched_seeds,
                "aggregation_rule": "ratio_of_seed_pooled_sums",
                "bank_status": "incomplete_bank",
                "solo_runs_matched": len(so_matched),
                "swarm_runs_matched": len(sw),
                "min_usage_coverage_rate": None,
                "full_usage_coverage": False,
                "output_token_efficiency_status": "incomplete_bank",
                "solo_score_per_1k_output_tokens": None,
                "swarm_score_per_1k_output_tokens": None,
                "output_token_efficiency_ratio_vs_solo": None,
                "solo_score_per_wake": None,
                "swarm_score_per_wake": None,
                "wake_efficiency_ratio_vs_solo": None,
            })
            continue

        base_out_eff = safe_ratio(
            sum(x["score"] for x in so_matched) * 1000.0,
            sum(x["recorded_output_tokens_all"] for x in so_matched),
        )
        base_wake_eff = safe_ratio(
            sum(x["score"] for x in so_matched),
            sum(x["terminal_wake_attempts"] for x in so_matched),
        )
        k_out_eff = safe_ratio(
            sum(x["score"] for x in sw) * 1000.0,
            sum(x["recorded_output_tokens_all"] for x in sw),
        )
        k_wake_eff = safe_ratio(
            sum(x["score"] for x in sw),
            sum(x["terminal_wake_attempts"] for x in sw),
        )
        sw_covs = [x.get("usage_coverage_rate") for x in sw]
        so_covs = [x.get("usage_coverage_rate") for x in so_matched]
        sw_cov_known = bool(sw_covs) and all(is_finite_number(v) for v in sw_covs)
        so_cov_known = bool(so_covs) and all(is_finite_number(v) for v in so_covs)
        sw_min_ucov = float(min(float(v) for v in sw_covs)) if sw_cov_known else None
        so_min_ucov = float(min(float(v) for v in so_covs)) if so_cov_known else None
        min_ucov_both = (
            min(sw_min_ucov, so_min_ucov)
            if (sw_min_ucov is not None and so_min_ucov is not None)
            else None
        )
        full_ucov = bool(min_ucov_both == 1.0)
        out_ratio_guarded = safe_ratio(k_out_eff, base_out_eff) if full_ucov else None
        within_model_eff_ratios.append({
            "model": model,
            "n": k,
            "matched_seeds": matched_seeds,
            "aggregation_rule": "ratio_of_seed_pooled_sums",
            "bank_status": "complete",
            "solo_runs_matched": len(so_matched),
            "swarm_runs_matched": len(sw),
            "min_usage_coverage_rate": min_ucov_both,
            "full_usage_coverage": full_ucov,
            "output_token_efficiency_status": (
                "exact_full_usage_coverage"
                if full_ucov
                else ("undefined_unknown_usage_coverage" if min_ucov_both is None else "undefined_partial_usage_coverage")
            ),
            "solo_score_per_1k_output_tokens": base_out_eff if (so_min_ucov == 1.0) else None,
            "swarm_score_per_1k_output_tokens": k_out_eff if (sw_min_ucov == 1.0) else None,
            "output_token_efficiency_ratio_vs_solo": out_ratio_guarded,
            "solo_score_per_wake": base_wake_eff,
            "swarm_score_per_wake": k_wake_eff,
            "wake_efficiency_ratio_vs_solo": safe_ratio(k_wake_eff, base_wake_eff),
        })

    return {
        "cell_resource_summaries": cell_summaries,
        "within_model_efficiency_ratios": within_model_eff_ratios,
        "solo_reference_portfolios": solo_portfolios,
        "observed_pareto_frontier_total_tokens_non_agy": _pareto_frontier_2d(frontier_candidates_tot, "tokens", "score"),
        "observed_pareto_frontier_output_tokens_all_models": _pareto_frontier_2d(frontier_candidates_out, "output_tokens", "score"),
    }


def compute_c1_resources(
    runs: Sequence[Mapping[str, Any]],
    *,
    strict_prespecified_ids: bool = True,
) -> dict[str, Any]:
    """Compute C1 corpus receipt audit, per-(model, N) recorded resource efficiency, and observed frontier."""
    # 1. Corpus-wide exact attempt audit
    tot_rows = sum(r["resources"]["attempt_rows_total"] for r in runs)
    tot_disp = sum(r["resources"]["recorded_dispatch_attempts"] for r in runs)
    tot_proved = sum(r["resources"]["proved_ok_calls"] for r in runs)
    tot_err = sum(r["resources"]["unproved_or_error_calls"] for r in runs)
    tot_blocked = sum(r["resources"]["locally_blocked_unlaunched"] for r in runs)
    tot_interrupted = sum(r["resources"]["interrupted_placeholders"] for r in runs)
    if tot_rows != tot_disp + tot_blocked + tot_interrupted:
        raise RuntimeError(
            f"C1 3-way partition mismatch: {tot_rows} != {tot_disp} + {tot_blocked} + {tot_interrupted}"
        )

    missing_usage_by_be: Counter[str] = Counter()
    missing_cost_by_be: Counter[str] = Counter()
    rows_by_be: Counter[str] = Counter()
    backend_retries_corpus: Counter[int] = Counter()
    codex_unverified = 0
    codex_blank = 0
    unproved_with_roster_spans = 0
    cache_anomalies = 0
    codex_total_only = 0

    for r in runs:
        be = r["backend"]
        res = r["resources"]
        integ = r["integrity"]
        rows_by_be[be] += res["attempt_rows_total"]
        missing_usage_by_be[be] += res["missing_usage_attempts"]
        missing_cost_by_be[be] += res["missing_cost_attempts"]
        codex_unverified += integ["codex_unverified_rows"]
        codex_blank += integ["codex_blank_pin_rows"]
        unproved_with_roster_spans += integ["unproved_attempts_with_roster_spans"]
        cache_anomalies += res["cache_split_anomalies"]
        codex_total_only += res["codex_total_only_rows"]
        for k_br, cnt in (res["backend_retries_dist"] or {}).items():
            backend_retries_corpus[int(k_br)] += int(cnt)

    # 2. Per-run resource efficiency records
    per_run_res: list[dict[str, Any]] = []
    for r in runs:
        be = r["backend"]
        res = r["resources"]
        rec_all = res["recorded_all"]
        rec_com = res.get("recorded_committed") or {}
        sc = float(r["score"])
        out_tok = rec_all.get("output_tokens") or 0
        out_tok_com = rec_com.get("output_tokens") or 0
        wakes = res["terminal_wake_attempts"]
        secs = res["summed_receipt_seconds_all"]
        secs_com = res.get("summed_receipt_seconds_committed")

        if be == "agy":
            tot_tok_single = None
            tot_tok_com_single = None
            agy_inc = rec_all.get("agy_total_inclusive") or 0
            agy_add = rec_all.get("agy_total_additive") or 0
            agy_inc_com = rec_com.get("agy_total_inclusive") or 0
            agy_add_com = rec_com.get("agy_total_additive") or 0
            sc_per_ktok_single = None
            sc_per_ktok_agy_inc = safe_ratio(sc * 1000.0, agy_inc)
            sc_per_ktok_agy_add = safe_ratio(sc * 1000.0, agy_add)
            tok_status = (
                "bracketed_unverified_thinking_partial_usage"
                if res["missing_usage_attempts"] != 0
                else "bracketed_unverified_thinking_convention"
            )
        else:
            tot_tok_single = rec_all.get("total_tokens") or 0
            tot_tok_com_single = rec_com.get("total_tokens") or 0
            agy_inc = None
            agy_add = None
            agy_inc_com = None
            agy_add_com = None
            sc_per_ktok_single = safe_ratio(sc * 1000.0, tot_tok_single)
            sc_per_ktok_agy_inc = None
            sc_per_ktok_agy_add = None
            if res["missing_usage_attempts"] != 0:
                tok_status = "partial_usage_coverage"
            elif be == "claude" and int(res.get("claude_base_input_only_rows", 0)) > 0:
                tok_status = "partial_claude_cache_breakdown"
            else:
                tok_status = "verified_single_convention"

        # USD metrics strictly separated by source and guarded on BOTH full cost AND full usage coverage!
        cli_usd = res["cli_list_price_estimate_usd_all"]
        api_usd = res["billed_api_cost_usd_all"]
        cli_usd_com = res.get("cli_list_price_estimate_usd_committed")
        api_usd_com = res.get("billed_api_cost_usd_committed")
        full_cost_and_usage_cov = (res["missing_cost_attempts"] == 0 and res["missing_usage_attempts"] == 0)
        sc_per_cli_usd = safe_ratio(sc, cli_usd) if (cli_usd is not None and full_cost_and_usage_cov) else None
        sc_per_api_usd = safe_ratio(sc, api_usd) if (api_usd is not None and full_cost_and_usage_cov) else None

        per_run_res.append({
            "run_name": r["run_name"],
            "model": r["model"],
            "backend": be,
            "n": r["n"],
            "seed": r["seed"],
            "score": r["score"],
            "per_agent": r["per_agent"],
            "attempt_rows_total": res["attempt_rows_total"],
            "recorded_dispatch_attempts": res["recorded_dispatch_attempts"],
            "proved_ok_calls": res["proved_ok_calls"],
            "locally_blocked_unlaunched": res["locally_blocked_unlaunched"],
            "interrupted_placeholders": res["interrupted_placeholders"],
            "committed_try_attempts": res["committed_try_attempts"],
            "aborted_try_attempts": res["aborted_try_attempts"],
            "terminal_wake_attempts": wakes,
            "lookup_step_attempts": res["lookup_step_attempts"],
            "usage_coverage_rate": res["usage_coverage_rate"],
            "full_usage_coverage": (
                res["missing_usage_attempts"] == 0
                and is_finite_number(res["usage_coverage_rate"])
                and float(res["usage_coverage_rate"]) == 1.0
            ),
            "cost_coverage_rate": res["cost_coverage_rate"],
            "token_convention_status": tok_status,
            "recorded_input_tokens_all": rec_all.get("total_input_tokens"),
            "recorded_cached_input_tokens_all": rec_all.get("cached_input_tokens") if (be != "openai" or res["all_openai_cached_complete"]) else None,
            "recorded_cache_creation_tokens_all": rec_all.get("cache_creation_input_tokens") if be == "claude" else None,
            "recorded_uncached_input_tokens_all": rec_all.get("uncached_input_tokens") if res["all_uncached_complete"] else None,
            "recorded_output_tokens_all": out_tok,
            "recorded_thinking_tokens_all": rec_all.get("thinking_tokens") if be == "agy" else None,
            "recorded_reasoning_tokens_all": rec_all.get("reasoning_tokens") if (be == "openai" and res["all_openai_reasoning_complete"]) else None,
            "recorded_total_tokens_all": tot_tok_single,
            "agy_total_tokens_inclusive_all": agy_inc,
            "agy_total_tokens_additive_all": agy_add,
            "summed_receipt_seconds_all": secs,
            "cli_list_price_estimate_usd_all": cli_usd,
            "billed_api_cost_usd_all": api_usd,
            "recorded_input_tokens_committed": rec_com.get("total_input_tokens"),
            "recorded_output_tokens_committed": out_tok_com,
            "recorded_total_tokens_committed": tot_tok_com_single,
            "agy_total_tokens_inclusive_committed": agy_inc_com,
            "agy_total_tokens_additive_committed": agy_add_com,
            "summed_receipt_seconds_committed": secs_com,
            "cli_list_price_estimate_usd_committed": cli_usd_com,
            "billed_api_cost_usd_committed": api_usd_com,
            "score_per_1k_total_tokens": sc_per_ktok_single,
            "score_per_1k_agy_inclusive": sc_per_ktok_agy_inc,
            "score_per_1k_agy_additive": sc_per_ktok_agy_add,
            "score_per_1k_output_tokens": safe_ratio(sc * 1000.0, out_tok),
            "score_per_terminal_wake": safe_ratio(sc, wakes),
            "score_per_receipt_second": safe_ratio(sc, secs),
            "score_per_cli_list_price_usd": sc_per_cli_usd,
            "score_per_billed_api_usd": sc_per_api_usd,
        })

    # 3..4. Per-(model, N) summary, solo portfolios, within-model efficiency ratios & observed Pareto frontiers via shared aggregator!
    c1_agg = aggregate_c1_summaries(per_run_res, strict_prespecified_ids=strict_prespecified_ids)

    # Dynamically verify non-empty provider-reported pin IDs AND distinguish multi-cohort vs single-cohort coverage
    # (Sol R8 P1-3 / Opus R8 P1-4)!
    server_pins_by_be_model: dict[tuple[str, str], set[tuple[str, ...]]] = defaultdict(set)
    cohorts_by_be_model: dict[tuple[str, str], set[str]] = defaultdict(set)
    models_by_be: dict[str, set[str]] = defaultdict(set)
    missing_or_req_models: set[tuple[str, str]] = set()
    for r in runs:
        be_r = str(r.get("backend", ""))
        m_r = str(r.get("model", ""))
        models_by_be[be_r].add(m_r)
        if r.get("rules_cohort"):
            cohorts_by_be_model[(be_r, m_r)].add(str(r["rules_cohort"]))
        has_server_pin = False
        for p_item in (r.get("pins") or ()):
            ids_t = tuple(str(x) for x in (p_item.get("ids") or ()) if str(x).strip())
            src_s = str(p_item.get("source") or "")
            if src_s and src_s != "requested" and ids_t:
                server_pins_by_be_model[(be_r, m_r)].add(ids_t)
                has_server_pin = True
        if not has_server_pin:
            missing_or_req_models.add((be_r, m_r))

    multi_cohort_verified: list[str] = []
    mixed_cohort_verified: list[str] = []
    single_cohort_verified: list[str] = []
    single_cohort_per_model_disjoint: list[str] = []
    per_model_pin_status: dict[str, dict[str, Any]] = {}
    for be_r in sorted(models_by_be):
        if be_r == "codex":
            continue
        ms_be = sorted(models_by_be[be_r])
        statuses_m: list[str] = []
        be_cohorts_union: set[str] = set()
        for m_r in ms_be:
            consistent = (
                (be_r, m_r) not in missing_or_req_models
                and len(server_pins_by_be_model.get((be_r, m_r), ())) == 1
            )
            m_cohs = cohorts_by_be_model[(be_r, m_r)]
            be_cohorts_union.update(m_cohs)
            n_coh = len(m_cohs)
            st_m = (
                "unverified_or_inconsistent"
                if not consistent
                else ("multi_cohort_verified" if n_coh >= 2 else "single_cohort_only")
            )
            per_model_pin_status[m_r] = {
                "backend": be_r,
                "cohorts_observed": sorted(m_cohs),
                "status": st_m,
            }
            statuses_m.append(st_m)
        if not statuses_m or any(s == "unverified_or_inconsistent" for s in statuses_m):
            continue
        if all(s == "multi_cohort_verified" for s in statuses_m):
            multi_cohort_verified.append(be_r)
        elif all(s == "single_cohort_only" for s in statuses_m):
            if len(be_cohorts_union) <= 1:
                single_cohort_verified.append(be_r)
            else:
                single_cohort_per_model_disjoint.append(be_r)
        else:
            mixed_cohort_verified.append(be_r)

    pin_coverage_audit = {
        "multi_cohort_verified_backends": multi_cohort_verified,
        "mixed_cohort_verified_backends": mixed_cohort_verified,
        "single_cohort_per_model_disjoint_backends": single_cohort_per_model_disjoint,
        "single_cohort_verified_backends": single_cohort_verified,
        "per_model_pin_cohort_status": per_model_pin_status,
    }

    return {
        "scope_note": build_c1_scope_note(pin_coverage_audit),
        "pin_coverage_audit": pin_coverage_audit,
        "corpus_attempt_audit": {
            "attempt_rows_total": tot_rows,
            "recorded_dispatch_attempts": tot_disp,
            "proved_ok_calls": tot_proved,
            "unproved_or_error_calls": tot_err,
            "locally_blocked_unlaunched": tot_blocked,
            "interrupted_placeholders": tot_interrupted,
            "missing_usage_attempts_total": sum(missing_usage_by_be.values()),
            "missing_usage_by_backend": dict(sorted(missing_usage_by_be.items())),
            "missing_cost_by_backend": dict(sorted(missing_cost_by_be.items())),
            "attempt_rows_by_backend": dict(sorted(rows_by_be.items())),
            "codex_unverified_pin_rows": codex_unverified,
            "codex_blank_pin_rows": codex_blank,
            "codex_total_only_rows": codex_total_only,
            "unproved_attempts_with_roster_spans": unproved_with_roster_spans,
            "cache_split_anomalies": cache_anomalies,
            "backend_retries_distribution": {str(k): v for k, v in sorted(backend_retries_corpus.items())},
        },
        "cell_resource_summaries": c1_agg["cell_resource_summaries"],
        "within_model_efficiency_ratios": c1_agg["within_model_efficiency_ratios"],
        "solo_reference_portfolios": c1_agg["solo_reference_portfolios"],
        "observed_pareto_frontier_total_tokens_non_agy": c1_agg["observed_pareto_frontier_total_tokens_non_agy"],
        "observed_pareto_frontier_output_tokens_all_models": c1_agg["observed_pareto_frontier_output_tokens_all_models"],
        "per_run_resources": per_run_res,
    }


def _build_fe_design(
    rows: Sequence[Mapping[str, Any]],
    *,
    include_seed_fe: bool,
) -> tuple[np.ndarray, dict[str, int]]:
    """Build exact fixed-effects indicator matrix Z for `(model, N)` cells + optional seed indicators."""
    cell_keys = sorted({(r["model"], r["n"]) for r in rows})
    cell_to_idx = {ck: i for i, ck in enumerate(cell_keys)}
    n_rows = len(rows)
    n_cells = len(cell_keys)
    Z_cells = np.zeros((n_rows, n_cells), dtype=np.float64)
    for i, r in enumerate(rows):
        Z_cells[i, cell_to_idx[(r["model"], r["n"])]] = 1.0

    if not include_seed_fe:
        return Z_cells, {"n_cells": n_cells, "n_seed_indicators": 0}

    seeds_sorted = sorted({str(r["seed"]) for r in rows})
    # Drop first seed ("1") as reference contrast since cell dummies span the intercept
    extra_seeds = seeds_sorted[1:]
    if not extra_seeds:
        return Z_cells, {"n_cells": n_cells, "n_seed_indicators": 0}
    Z_seeds = np.zeros((n_rows, len(extra_seeds)), dtype=np.float64)
    for i, r in enumerate(rows):
        s = str(r["seed"])
        if s in extra_seeds:
            Z_seeds[i, extra_seeds.index(s)] = 1.0
    return np.hstack([Z_cells, Z_seeds]), {"n_cells": n_cells, "n_seed_indicators": len(extra_seeds)}


def _prepare_c2_sample(
    all_rows: Sequence[Mapping[str, Any]],
    pred_names: Sequence[str],
) -> tuple[list[Mapping[str, Any]], list[str]]:
    """Apply Spec v2.3 §5.2 pair-preserving drop rule for `score <= 0` OR any `None` predictor."""
    valid_rows = [
        r for r in all_rows
        if r["z_log_per_agent"] is not None and all(r[p] is not None for p in pred_names)
    ]
    cell_counts = Counter((r["model"], r["n"]) for r in valid_rows)
    kept = [r for r in valid_rows if cell_counts[(r["model"], r["n"])] >= 2]
    dropped_cells = sorted(
        f"{m}|N={n}"
        for (m, n) in {(r["model"], r["n"]) for r in all_rows}
        if cell_counts[(m, n)] < 2
    )
    return kept, dropped_cells


def aggregate_c2_summaries(multi_rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Pure shared C2 aggregator refitting FE-World, FE-All, LOMO, per-model slopes & profiles from `per_run_channels`."""
    pred_names = ["C_chat", "C_board", "C_auto_share", "C_cross_stig", "C_market"]
    all_seed_cells = Counter((r["model"], r["n"]) for r in multi_rows)
    eligible_all = [r for r in multi_rows if all_seed_cells[(r["model"], r["n"])] >= 2]
    eligible_matched = [r for r in eligible_all if r["seed"] in ("1", "2")]

    def _fit_spec(sample_rows: Sequence[Mapping[str, Any]], label: str) -> dict[str, Any]:
        kept, dropped_cells = _prepare_c2_sample(sample_rows, pred_names)
        Z, fe_meta = _build_fe_design(kept, include_seed_fe=True)
        label = f"{label}, {fe_meta['n_cells']} Cells"
        y = [r["z_log_per_agent"] for r in kept]
        X_cols = {p: [r[p] for r in kept] for p in pred_names}

        cell_cnts = Counter((r["model"], r["n"]) for r in kept)
        eq_weights = [1.0 / float(cell_cnts[(r["model"], r["n"])]) for r in kept]

        run_weighted = weighted_fe_ols(y, X_cols, Z, weights=None)
        cell_weighted = weighted_fe_ols(y, X_cols, Z, weights=eq_weights)

        lomo: dict[str, Any] = {}
        models_in_sample = sorted({r["model"] for r in kept})
        lomo_slopes: dict[str, list[float]] = defaultdict(list)
        for omit_m in models_in_sample:
            sub = [r for r in kept if r["model"] != omit_m]
            Z_sub, _ = _build_fe_design(sub, include_seed_fe=True)
            y_sub = [r["z_log_per_agent"] for r in sub]
            X_sub = {p: [r[p] for r in sub] for p in pred_names}
            fit_sub = weighted_fe_ols(y_sub, X_sub, Z_sub, weights=None)
            lomo[omit_m] = {
                "status": fit_sub["status"],
                "n": fit_sub.get("n"),
                "residual_df": fit_sub.get("residual_df"),
                "standardized_slopes": fit_sub.get("standardized_slopes"),
            }
            if fit_sub["status"] == "ok":
                for p in pred_names:
                    lomo_slopes[p].append(fit_sub["standardized_slopes"][p])

        n_total_omissions = len(models_in_sample)
        lomo_summary = {}
        for p in pred_names:
            vals = lomo_slopes.get(p, [])
            if vals:
                signs = {1 if v > 0 else (-1 if v < 0 else 0) for v in vals}
                lomo_summary[p] = {
                    "min_slope": min(vals),
                    "max_slope": max(vals),
                    "n_successful_omissions": len(vals),
                    "n_total_omissions": n_total_omissions,
                    "sign_consistent_across_all_lomo": (
                        len(vals) == n_total_omissions and n_total_omissions > 0 and len(signs) == 1 and 0 not in signs
                    ),
                }
            else:
                lomo_summary[p] = {
                    "min_slope": None,
                    "max_slope": None,
                    "n_successful_omissions": 0,
                    "n_total_omissions": n_total_omissions,
                    "sign_consistent_across_all_lomo": False,
                }

        return {
            "spec_name": label,
            "n_input_rows": len(sample_rows),
            "n_retained_rows": len(kept),
            "dropped_cells": dropped_cells,
            "n_cells": fe_meta["n_cells"],
            "n_seed_indicators": fe_meta["n_seed_indicators"],
            "run_weighted_ols": run_weighted,
            "equal_cell_weighted_ols": cell_weighted,
            "lomo_stability": lomo_summary,
            "lomo_detail": lomo,
            "causal_status": "observational_descriptive_non_causal",
        }

    fe_world = _fit_spec(eligible_matched, "FE-World (Matched Seeds {1,2})")
    fe_all = _fit_spec(eligible_all, "FE-All (All Seeds)")

    per_model_desc: dict[str, Any] = {}
    for m in ALL_MODELS:
        m_rows = [r for r in eligible_all if r["model"] == m]
        if len(m_rows) < 4:
            continue
        kept_m, _ = _prepare_c2_sample(m_rows, pred_names)
        if len(kept_m) < 4:
            continue
        Zm, _ = _build_fe_design(kept_m, include_seed_fe=False)
        ym = [r["z_log_per_agent"] for r in kept_m]
        uni = {}
        for p in pred_names:
            fit_u = weighted_fe_ols(ym, {p: [r[p] for r in kept_m]}, Zm, weights=None)
            uni[p] = {
                "status": fit_u["status"],
                "univariate_fe_r": (fit_u.get("univariate_fe_r") or {}).get(p),
                "slope": (fit_u.get("standardized_slopes") or {}).get(p),
            }
        per_model_desc[m] = {"n_runs": len(kept_m), "univariate_within_size_fe": uni}

    channel_profiles_by_model: dict[str, Any] = {}
    for m in ALL_MODELS:
        mrs = [r for r in multi_rows if r["model"] == m]
        if not mrs:
            continue
        auto_vals = [r["C_auto_share"] for r in mrs if r["C_auto_share"] is not None]
        channel_profiles_by_model[m] = {
            "multi_agent_runs": len(mrs),
            "direct_msgs_per_seat_mean": float(statistics.mean(r["direct_msgs_per_seat"] for r in mrs)),
            "posts_plus_broadcasts_per_seat_mean": float(statistics.mean(r["posts_plus_broadcasts_per_seat"] for r in mrs)),
            "auto_execution_share_mean": float(statistics.mean(auto_vals)) if auto_vals else None,
            "active_foreign_imports_per_seat_mean": float(statistics.mean(r["active_foreign_imports_per_seat"] for r in mrs)),
            "static_foreign_ast_refs_per_seat_mean": float(statistics.mean(r["static_foreign_ast_refs_per_seat"] for r in mrs)),
            "gross_take_volume_per_seat_mean": float(statistics.mean(r["gross_take_volume_per_seat"] for r in mrs)),
            "gross_give_volume_per_seat_mean": float(statistics.mean(r["gross_give_volume_per_seat"] for r in mrs)),
            "productive_sleep_frac_mean": float(statistics.mean(r["productive_sleep_frac"] for r in mrs)),
        }

    hydro_rows = [r for r in eligible_all if r["model"] == "gemini-4-hydrogen-medium@medium"]
    hydro_cells = len({(r["model"], r["n"]) for r in hydro_rows})
    return {
        "sample_accounting": {
            "total_multi_agent_runs": len(multi_rows),
            "eligible_all_seed_runs": len(eligible_all),
            "eligible_matched_world_runs": len(eligible_matched),
            "hydrogen_eligible_runs": len(hydro_rows),
            "hydrogen_within_cell_df": len(hydro_rows) - hydro_cells,
            "active_foreign_library_imports_total_multi": sum(
                int(round(float(r["active_foreign_imports_per_seat"]) * int(r["n"]))) for r in multi_rows
            ),
        },
        "fe_world_primary": fe_world,
        "fe_all_secondary": fe_all,
        "per_model_univariate_descriptive": per_model_desc,
        "channel_profiles_by_model": channel_profiles_by_model,
    }


def compute_c2_channels(runs: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Compute C2 purely descriptive within-`(model, N)` + world-FE observational channel decomposition."""
    # Build per-run channel rows for all N >= 2 runs
    multi_rows: list[dict[str, Any]] = []
    for r in runs:
        n = int(r["n"])
        if n < 2:
            continue
        tel = r["telemetry"]
        acc = r["accounting"]
        pa = float(r["per_agent"])
        z_val = math.log(pa) if pa > 0.0 else None
        multi_rows.append({
            "run_name": r["run_name"],
            "model": r["model"],
            "n": n,
            "seed": str(r["seed"]),
            "per_agent": pa,
            "z_log_per_agent": z_val,
            "C_chat": math.log1p(tel["direct_msgs_sent"] / float(n)),
            "C_board": math.log1p((tel["posts_published"] + tel["broadcasts_sent"]) / float(n)),
            "C_auto_share": tel["auto_execution_share"],
            "C_cross_stig": math.log1p(
                (tel["active_foreign_library_imports"] + tel["static_foreign_ast_refs"]) / float(n)
            ),
            "C_market": math.log1p(acc["trade_flows"]["gross_take_volume"] / float(n)),
            # Companion descriptives
            "direct_msgs_per_seat": tel["direct_msgs_sent"] / float(n),
            "posts_plus_broadcasts_per_seat": (tel["posts_published"] + tel["broadcasts_sent"]) / float(n),
            "active_foreign_imports_per_seat": tel["active_foreign_library_imports"] / float(n),
            "cumulative_library_imports_per_seat": (tel["library_lifecycle_events"].get("library_imported", 0)) / float(n),
            "static_foreign_ast_refs_per_seat": tel["static_foreign_ast_refs"] / float(n),
            "gross_take_volume_per_seat": acc["trade_flows"]["gross_take_volume"] / float(n),
            "gross_give_volume_per_seat": acc["trade_flows"]["gross_give_volume"] / float(n),
            "productive_sleep_frac": tel["productive_sleep_seat_day_frac"],
        })

    c2_agg = aggregate_c2_summaries(multi_rows)
    return {
        "causal_status": C2_CAUSAL_STATUS,
        "inference_policy": C2_INFERENCE_POLICY,
        **c2_agg,
        "per_run_channels": multi_rows,
    }


def aggregate_c3_summaries(
    per_run_het: Sequence[Mapping[str, Any]],
    *,
    total_homogeneous_runs: int,
) -> dict[str, Any]:
    """Pure shared C3 aggregator computing `summary_by_model` & `cross_play` from `per_run_heterogeneity`."""
    by_model: dict[str, Any] = {}
    for m in ALL_MODELS:
        ms = [x for x in per_run_het if x["model"] == m]
        if not ms:
            continue
        def _avg(key: str):
            vals = [x[key] for x in ms if x[key] is not None]
            return float(statistics.mean(vals)) if vals else None
        by_model[m] = {
            "multi_agent_runs": len(ms),
            "private_gini_range_norm_mean": _avg("private_gini_range_norm"),
            "attributed_gini_range_norm_mean": _avg("attributed_gini_range_norm"),
            "private_negative_wealth_runs": sum(1 for x in ms if x["private_has_negative_wealth"]),
            "attributed_negative_wealth_runs": sum(1 for x in ms if x["attributed_has_negative_wealth"]),
            "private_median_wealth_mean": _avg("private_median_wealth"),
            "attributed_median_wealth_mean": _avg("attributed_median_wealth"),
            "private_iqr_wealth_mean": _avg("private_iqr_wealth"),
            "attributed_iqr_wealth_mean": _avg("attributed_iqr_wealth"),
            "attributed_top_share_ratio_mean": _avg("attributed_top_share_ratio"),
            "library_publisher_frac_mean": _avg("library_publisher_frac"),
            "library_foreign_importer_frac_mean": _avg("library_foreign_importer_frac"),
            "top_author_import_share_mean_cond": _avg("top_author_import_share"),
            "runs_with_foreign_imports": sum(1 for x in ms if x["active_foreign_library_imports"] > 0),
            "zero_economic_step_seat_frac_mean": _avg("zero_economic_step_seat_frac"),
            "zero_economic_step_seat_frac_d11_100_mean": _avg("zero_economic_step_seat_frac_d11_100"),
            "low_activity_seat_frac_mean": _avg("low_activity_seat_frac"),
            "low_attributed_gain_seat_frac_mean": _avg("low_attributed_gain_seat_frac"),
        }
    return {
        "cross_play": {
            "status": "schema_ready_no_runs_yet",
            "homogeneous_runs_analyzed": total_homogeneous_runs,
            "heterogeneous_runs_analyzed": 0,
            "required_fields": ["seat_models", "team_entropy", "payoff_by_model_role", "exploitation_index"],
        },
        "summary_by_model": by_model,
    }


def compute_c3_heterogeneity(runs: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Compute C3 private & public-capital-attributed clone heterogeneity + cross-play readiness schema."""
    per_run_het: list[dict[str, Any]] = []
    for r in runs:
        n = int(r["n"])
        if n < 2:
            continue
        acc = r["accounting"]
        tel = r["telemetry"]
        priv_map = acc["seat_wealth_private"]
        attr_map = acc["seat_wealth_attributed_int"]
        start_map = acc["start_seat_wealth"]
        seats = sorted(priv_map.keys())

        priv_vals = [priv_map[s] for s in seats]
        attr_vals = [attr_map[s] for s in seats]
        priv_ineq = wealth_inequality_metrics(priv_vals)
        attr_ineq = wealth_inequality_metrics(attr_vals)

        # Descriptive low-activity & low-attributed-gain flags (guarded! Both D1..100 & D11..100 windows per Spec §5.3)
        econ_steps = [tel["per_seat_econ_steps"][s] for s in seats]
        zero_step_frac = sum(1 for v in econ_steps if v == 0) / float(n)
        econ_steps_d11_map = tel.get("per_seat_econ_steps_d11_100")
        if econ_steps_d11_map is not None:
            econ_steps_d11 = [econ_steps_d11_map[s] for s in seats]
            zero_step_frac_d11_100 = sum(1 for v in econ_steps_d11 if v == 0) / float(n)
        else:
            zero_step_frac_d11_100 = None
        mean_steps = statistics.mean(econ_steps)
        low_activity_frac = (
            sum(1 for v in econ_steps if v < 0.10 * mean_steps) / float(n)
            if mean_steps > 0.0 else None
        )

        attr_gains = [attr_map[s] - start_map[s] for s in seats]
        med_gain = statistics.median(attr_gains)
        low_attr_gain_frac = (
            sum(1 for g in attr_gains if g < 0.10 * med_gain) / float(n)
            if med_gain > 0.0 else None
        )

        per_run_het.append({
            "run_name": r["run_name"],
            "model": r["model"],
            "n": n,
            "seed": r["seed"],
            "private_gini_raw": priv_ineq["gini_raw"],
            "private_gini_range_norm": priv_ineq["gini_range_norm"],
            "private_top_share_ratio": priv_ineq["top_share_ratio"],
            "private_has_negative_wealth": priv_ineq["has_negative_wealth"],
            "private_min_wealth": priv_ineq.get("min_wealth"),
            "private_max_wealth": priv_ineq.get("max_wealth"),
            "private_median_wealth": priv_ineq.get("median_wealth"),
            "private_iqr_wealth": priv_ineq.get("iqr_wealth"),
            "attributed_gini_raw": attr_ineq["gini_raw"],
            "attributed_gini_range_norm": attr_ineq["gini_range_norm"],
            "attributed_top_share_ratio": attr_ineq["top_share_ratio"],
            "attributed_has_negative_wealth": attr_ineq["has_negative_wealth"],
            "attributed_min_wealth": attr_ineq.get("min_wealth"),
            "attributed_max_wealth": attr_ineq.get("max_wealth"),
            "attributed_median_wealth": attr_ineq.get("median_wealth"),
            "attributed_iqr_wealth": attr_ineq.get("iqr_wealth"),
            "library_publisher_frac": tel["library_publishers_d100"] / float(n),
            "library_foreign_importer_frac": tel["library_foreign_importers_d100"] / float(n),
            "active_foreign_library_imports": tel["active_foreign_library_imports"],
            "cumulative_library_imports": int((tel["library_lifecycle_events"] or {}).get("library_imported", 0)),
            "top_author_import_share": tel["top_author_import_share"],
            "zero_economic_step_seat_frac": zero_step_frac,
            "zero_economic_step_seat_frac_d1_100": zero_step_frac,
            "zero_economic_step_seat_frac_d11_100": zero_step_frac_d11_100,
            "low_activity_seat_frac": low_activity_frac,
            "low_attributed_gain_seat_frac": low_attr_gain_frac,
            "median_attributed_gain": float(med_gain),
        })

    c3_agg = aggregate_c3_summaries(per_run_het, total_homogeneous_runs=len(runs))
    return {
        **c3_agg,
        "per_run_heterogeneity": per_run_het,
    }
