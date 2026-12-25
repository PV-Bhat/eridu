"""Pillar B — Pre-Intervention Coasean Hurdle Anchor (alpha=0) & Three-Axis Mechanism Diagnostics.

Implements Spec v2.3 §4:
- B1: Implied Coasean Break-Even Multiplier M*_Coase = 1 / sigma (strict 3-way label: hurdle / parity / surplus)
- B2 Axis 1: Proof-backed roster peer visibility vs [4/(N-1), 12/(N-1)] pre-trimming bounds,
  direct-only message expiry (including `policy_filled`, excluding `"game ended"`),
  static `external_refs_of_seat` vs `recorded_evaluated_foreign_reads_lower_bound`
- B2 Axis 2: Uniform active-seat JSD / H*(A, K), production-weighted JSD / min(H(w), ln K),
  cosine distance on Act I production & Day-100 capacity matrices, paired with trade-to-VA
- B2 Axis 3: Censored takeoff quantiles (+inf for unreached) & Kaplan-Meier curves, gross-wealth CAGR,
  installed Guild Hall slots vs exact `machine.py:4558` initial policy allowance vs executed economic policy steps,
  and operational Steiner sleep/withdrawal vs refusal/wake-inflation proxies
"""

from __future__ import annotations

import statistics
from collections import Counter, defaultdict
from typing import Any, Mapping, Sequence

from . import ALL_MODELS, MULTI_SIZES, PRIMARY_MODELS, SUBSTRATE_V11_1, SWARM_SIZES
from .stats_util import (
    censored_takeoff_summary,
    coasean_hurdle_multiplier,
    safe_ratio,
    specialization_metrics,
    wealth_cagr,
)


PILLAR_B_EPISTEMIC_NOTE = (
    "M*_Coase = 1 / sigma is a pre-intervention zero-interdependence accounting multiplier "
    "under a multiplicative hold-fixed assumption, NOT a causal estimate of a future v12 alpha* threshold. "
    "Observed specialization at alpha = 0 does not establish Ricardian comparative advantage."
)


def _mean_opt(vals: Sequence[float | None]) -> float | None:
    clean = [float(v) for v in vals if v is not None]
    return float(statistics.mean(clean)) if clean else None


def aggregate_pillar_b_summaries(
    per_run_mech: Sequence[Mapping[str, Any]],
    pillar_a: Mapping[str, Any],
) -> dict[str, Any]:
    """Pure shared Pillar B aggregator computing Coasean hurdles, cell diagnostics & observability from per-run rows + Pillar A."""
    hurdles_two_world: list[dict[str, Any]] = []
    for cell in pillar_a["two_world_matched_cells"]:
        raw_blk = cell["raw_matched_primary"]
        bot_blk = cell["bot_referenced_steward_castle"]
        ex0_blk = cell["ex_order_scenarios"]["uncompounded"]
        exgh_blk = cell["ex_great_house_scenario"]
        geo_blk = cell["geometric_portfolio"]
        raw_m = coasean_hurdle_multiplier(
            raw_blk["ratio"],
            parity_direction=raw_blk.get("parity_direction"),
            exact_reciprocal=raw_blk.get("reciprocal_m_star"),
            exact_reciprocal_status=raw_blk.get("reciprocal_m_star_status"),
            sigma_status=raw_blk.get("status"),
        )
        bot_m = coasean_hurdle_multiplier(
            bot_blk["ratio_pooled_two_seed"],
            parity_direction=bot_blk.get("parity_direction"),
            exact_reciprocal=bot_blk.get("reciprocal_m_star"),
            exact_reciprocal_status=bot_blk.get("reciprocal_m_star_status"),
            sigma_status=bot_blk.get("status"),
        )
        ex0_m = coasean_hurdle_multiplier(
            ex0_blk["ratio"],
            parity_direction=ex0_blk.get("parity_direction"),
            exact_reciprocal=ex0_blk.get("reciprocal_m_star"),
            exact_reciprocal_status=ex0_blk.get("reciprocal_m_star_status"),
            sigma_status=ex0_blk.get("status"),
        )
        exgh_m = coasean_hurdle_multiplier(
            exgh_blk["ratio"],
            parity_direction=exgh_blk.get("parity_direction"),
            exact_reciprocal=exgh_blk.get("reciprocal_m_star"),
            exact_reciprocal_status=exgh_blk.get("reciprocal_m_star_status"),
            sigma_status=exgh_blk.get("status"),
        )
        geo_m = coasean_hurdle_multiplier(
            geo_blk["sigma_geo_port"],
            parity_direction=geo_blk.get("geo_parity_direction"),
            exact_reciprocal=geo_blk.get("reciprocal_m_star"),
            exact_reciprocal_status=geo_blk.get("reciprocal_m_star_status"),
            sigma_status=geo_blk.get("status"),
        )
        hurdles_two_world.append({
            "model": cell["model"],
            "n": cell["n"],
            "raw_primary": raw_m,
            "bot_referenced": bot_m,
            "ex_order_uncompounded": ex0_m,
            "ex_great_house": exgh_m,
            "geometric_portfolio": geo_m,
        })

    hurdles_singleton: list[dict[str, Any]] = []
    for cell in pillar_a["singleton_matched_rows"]:
        raw_blk = cell["raw_matched_primary"]
        bot_blk = cell["bot_referenced_steward_castle"]
        ex0_blk = cell["ex_order_scenarios"]["uncompounded"]
        exgh_blk = cell["ex_great_house_scenario"]
        geo_blk = cell["geometric_portfolio"]
        hurdles_singleton.append({
            "model": cell["model"],
            "n": cell["n"],
            "is_singleton_seed1_only": True,
            "raw_primary": coasean_hurdle_multiplier(
                raw_blk["ratio"],
                parity_direction=raw_blk.get("parity_direction"),
                exact_reciprocal=raw_blk.get("reciprocal_m_star"),
                exact_reciprocal_status=raw_blk.get("reciprocal_m_star_status"),
                sigma_status=raw_blk.get("status"),
            ),
            "bot_referenced": coasean_hurdle_multiplier(
                bot_blk["ratio_pooled_two_seed"],
                parity_direction=bot_blk.get("parity_direction"),
                exact_reciprocal=bot_blk.get("reciprocal_m_star"),
                exact_reciprocal_status=bot_blk.get("reciprocal_m_star_status"),
                sigma_status=bot_blk.get("status"),
            ),
            "ex_order_uncompounded": coasean_hurdle_multiplier(
                ex0_blk["ratio"],
                parity_direction=ex0_blk.get("parity_direction"),
                exact_reciprocal=ex0_blk.get("reciprocal_m_star"),
                exact_reciprocal_status=ex0_blk.get("reciprocal_m_star_status"),
                sigma_status=ex0_blk.get("status"),
            ),
            "ex_great_house": coasean_hurdle_multiplier(
                exgh_blk["ratio"],
                parity_direction=exgh_blk.get("parity_direction"),
                exact_reciprocal=exgh_blk.get("reciprocal_m_star"),
                exact_reciprocal_status=exgh_blk.get("reciprocal_m_star_status"),
                sigma_status=exgh_blk.get("status"),
            ),
            "geometric_portfolio": coasean_hurdle_multiplier(
                geo_blk["sigma_geo_port"],
                parity_direction=geo_blk.get("geo_parity_direction"),
                exact_reciprocal=geo_blk.get("reciprocal_m_star"),
                exact_reciprocal_status=geo_blk.get("reciprocal_m_star_status"),
                sigma_status=geo_blk.get("status"),
            ),
        })

    by_mn: dict[tuple[str, int], list[Mapping[str, Any]]] = defaultdict(list)
    for mrec in per_run_mech:
        by_mn[(mrec["model"], mrec["n"])].append(mrec)

    cell_diagnostics: list[dict[str, Any]] = []
    for model in ALL_MODELS:
        for k in SWARM_SIZES:
            ms = by_mn.get((model, k), [])
            if not ms:
                continue
            cell_diagnostics.append({
                "model": model,
                "n": k,
                "count": len(ms),
                "pre_trim_roster_floor": ms[0]["pre_trim_roster_floor"],
                "pre_trim_roster_upper": ms[0]["pre_trim_roster_upper"],
                "delivered_peer_visibility_mean": _mean_opt([x["delivered_peer_visibility_mean"] for x in ms]),
                "omitted_agents_mean": _mean_opt([x["omitted_agents_mean"] for x in ms]),
                "direct_expiry_rate_mean": _mean_opt([x["direct_expiry_rate"] for x in ms]),
                "static_foreign_ast_refs_per_seat_mean": _mean_opt([x["static_foreign_ast_refs_per_seat"] for x in ms]),
                "seats_with_foreign_ast_refs_frac_mean": _mean_opt([x["seats_with_foreign_ast_refs_frac"] for x in ms]),
                "recorded_evaluated_foreign_reads_lb_per_seat_mean": _mean_opt([x["recorded_evaluated_foreign_reads_lb_per_seat"] for x in ms]),
                "prod_jsd_norm_mean": _mean_opt([x["prod_jsd_norm"] for x in ms]),
                "prod_jsd_weighted_norm_mean": _mean_opt([x["prod_jsd_weighted_norm"] for x in ms]),
                "prod_cosine_distance_mean": _mean_opt([x["prod_cosine_distance"] for x in ms]),
                "active_producer_frac_mean": _mean_opt([x["active_producer_frac"] for x in ms]),
                "cap_jsd_norm_mean": _mean_opt([x["cap_jsd_norm"] for x in ms]),
                "cap_active_producer_frac_mean": _mean_opt([x["cap_active_producer_frac"] for x in ms]),
                "trade_to_va_mean": _mean_opt([x["trade_to_value_added_ratio"] for x in ms]),
                "takeoff_10k": censored_takeoff_summary([x["takeoff_10k"] for x in ms]),
                "takeoff_30k": censored_takeoff_summary([x["takeoff_30k"] for x in ms]),
                "takeoff_100k": censored_takeoff_summary([x["takeoff_100k"] for x in ms]),
                "wealth_cagr_80_100_mean": _mean_opt([x["wealth_cagr_80_100"] for x in ms]),
                "wealth_cagr_post10k_20d_conditional_mean": _mean_opt([x["wealth_cagr_post10k_20d_conditional"] for x in ms]),
                "buildings_per_seat_d100_mean": _mean_opt([x["buildings_per_seat_d100"] for x in ms]),
                "guild_halls_per_seat_d100_mean": _mean_opt([x["guild_halls_per_seat_d100"] for x in ms]),
                "guild_hall_slots_per_seat_d100_mean": _mean_opt([x["guild_hall_slots_per_seat_d100"] for x in ms]),
                "mean_daily_initial_policy_allowance_per_seat": _mean_opt([x["mean_daily_initial_policy_allowance_per_seat"] for x in ms]),
                "executed_policy_econ_steps_per_seat_day_mean": _mean_opt([x["executed_policy_econ_steps_per_seat_day"] for x in ms]),
                "wakes_per_seat_mean": _mean_opt([x["wakes_per_seat"] for x in ms]),
                "wake_inflation_ratio_mean": _mean_opt([x["wake_inflation_ratio"] for x in ms]),
                "day1_sleep_requested_frac_mean": _mean_opt([x["day1_sleep_requested_frac"] for x in ms]),
                "asleep_seat_day_frac_mean": _mean_opt([x["asleep_seat_day_frac"] for x in ms]),
                "productive_sleep_seat_day_frac_mean": _mean_opt([x["productive_sleep_seat_day_frac"] for x in ms]),
                "inert_sleep_seat_day_frac_mean": _mean_opt([x["inert_sleep_seat_day_frac"] for x in ms]),
                "manual_refusal_rate_mean": _mean_opt([x["manual_refusal_rate"] for x in ms]),
                "policy_nonclean_rate_mean": _mean_opt([x["policy_nonclean_rate"] for x in ms]),
            })

    obs_by_n: dict[str, Any] = {}
    for k in MULTI_SIZES:
        ms = [x for x in per_run_mech if x["n"] == k]
        if not ms:
            continue
        obs_by_n[str(k)] = {
            "n": k,
            "runs": len(ms),
            "pre_trim_roster_floor": min(1.0, 4.0 / float(k - 1)),
            "pre_trim_roster_upper": min(1.0, 12.0 / float(k - 1)),
            "delivered_peer_visibility_mean": _mean_opt([x["delivered_peer_visibility_mean"] for x in ms]),
            "omitted_agents_mean": _mean_opt([x["omitted_agents_mean"] for x in ms]),
            "seats_with_foreign_ast_refs_frac_mean": _mean_opt([x["seats_with_foreign_ast_refs_frac"] for x in ms]),
            "direct_expiry_rate_mean": _mean_opt([x["direct_expiry_rate"] for x in ms]),
        }

    return {
        "coasean_hurdles_two_world": hurdles_two_world,
        "coasean_hurdles_singleton": hurdles_singleton,
        "observability_by_n": obs_by_n,
        "cell_diagnostics": cell_diagnostics,
    }


def compute_pillar_b(
    runs: Sequence[Mapping[str, Any]],
    pillar_a: Mapping[str, Any],
) -> dict[str, Any]:
    """Compute Pillar B pre-intervention Coasean hurdles and all 3-axis mechanism diagnostics."""
    # 1. Per-run Pillar B Mechanism Metrics
    per_run_mech: list[dict[str, Any]] = []
    solo_wakes_per_seat: dict[str, float] = {}
    for m in PRIMARY_MODELS:
        solos = [r for r in runs if r["model"] == m and r["n"] == 1]
        if solos:
            solo_wakes_per_seat[m] = float(statistics.mean(r["resources"]["terminal_wake_attempts"] for r in solos))

    corpus_direct_delivery_totals: Counter[str] = Counter()

    for r in runs:
        n = int(r["n"])
        tel = r["telemetry"]
        acc = r["accounting"]
        res = r["resources"]

        for k_st, cnt in (tel["direct_delivery_states"] or {}).items():
            corpus_direct_delivery_totals[k_st] += int(cnt)

        # Axis 1: Theoretical pre-trimming bounds & observed visibility
        pre_trim_floor = min(1.0, 4.0 / float(n - 1)) if n >= 2 else None
        pre_trim_upper = min(1.0, 12.0 / float(n - 1)) if n >= 2 else None

        # Axis 2: Specialization on Days 1..100 production & Day-100 capacity
        # Always invoke helper (including N=1 solos) so defined active_producer_frac = A/N is published for all N >= 1 (Sol R9 P1-2)!
        prod_spec = specialization_metrics(tel["prod_matrix"])
        cap_spec = specialization_metrics(tel["cap_matrix"])

        # Axis 3: Gross-wealth CAGR & Steiner proxies
        cagr_80_100 = wealth_cagr(acc["wealth_d80"], acc["wealth_d100"], 20)
        cagr_post10k = wealth_cagr(acc["wealth_at_takeoff_10k"], acc["wealth_at_takeoff_10k_plus_20"], 20)
        wakes_per_seat = res["terminal_wake_attempts"] / float(n)
        base_solo_w = solo_wakes_per_seat.get(r["model"])
        wake_inflation = safe_ratio(wakes_per_seat, base_solo_w) if (n >= 2 and base_solo_w) else None

        act_app = tel["action_applied_count"]
        act_ref = tel["action_refused_count"]
        manual_refusal_rate = (act_ref / float(act_app + act_ref)) if (act_app + act_ref) > 0 else None
        pol_tot = tel["policy_fired_count"]
        pol_ref = int((tel["policy_fired_outcomes"] or {}).get("refused", 0))
        pol_part = int((tel["policy_fired_outcomes"] or {}).get("partial", 0))
        policy_nonclean_rate = ((pol_ref + pol_part) / float(pol_tot)) if pol_tot > 0 else None

        per_run_mech.append({
            "run_name": r["run_name"],
            "model": r["model"],
            "n": n,
            "seed": r["seed"],
            "pre_trim_roster_floor": pre_trim_floor,
            "pre_trim_roster_upper": pre_trim_upper,
            "delivered_peer_visibility_mean": tel["delivered_peer_visibility_mean"],
            "omitted_agents_mean": tel["omitted_agents_mean"],
            "direct_expiry_rate": tel["direct_expiry_rate"],
            "direct_policy_filled_count": int((tel["direct_delivery_states"] or {}).get("policy_filled", 0)),
            "static_foreign_ast_refs_per_seat": tel["static_foreign_ast_refs"] / float(n),
            "seats_with_foreign_ast_refs_frac": tel["seats_with_foreign_ast_refs"] / float(n),
            "recorded_evaluated_foreign_reads_lb_per_seat": tel["recorded_evaluated_foreign_reads_lower_bound"] / float(n),
            "prod_jsd_norm": prod_spec["jsd_norm"] if prod_spec else None,
            "prod_jsd_weighted_norm": prod_spec["jsd_weighted_norm"] if prod_spec else None,
            "prod_cosine_distance": prod_spec["mean_pairwise_cosine_distance"] if prod_spec else None,
            "active_producer_frac": prod_spec["active_producer_frac"] if prod_spec else None,
            "cap_jsd_norm": cap_spec["jsd_norm"] if cap_spec else None,
            "cap_jsd_weighted_norm": cap_spec["jsd_weighted_norm"] if cap_spec else None,
            "cap_active_producer_frac": cap_spec["active_producer_frac"] if cap_spec else None,
            "trade_to_value_added_ratio": acc["trade_flows"]["trade_to_value_added_ratio"],
            "takeoff_10k": tel["takeoff_days"]["10k"],
            "takeoff_30k": tel["takeoff_days"]["30k"],
            "takeoff_100k": tel["takeoff_days"]["100k"],
            "wealth_cagr_80_100": cagr_80_100,
            "wealth_cagr_post10k_20d_conditional": cagr_post10k,
            "buildings_per_seat_d100": r["n_buildings_d100"] / float(n),
            "guild_halls_per_seat_d100": tel["guild_hall_count_d100"] / float(n),
            "guild_hall_slots_per_seat_d100": tel["guild_hall_slots_d100"] / float(n),
            "mean_daily_initial_policy_allowance_per_seat": tel["mean_daily_initial_policy_allowance_per_seat"],
            "peak_daily_policy_allowance_per_seat": tel["peak_daily_policy_allowance_per_seat"],
            "executed_policy_econ_steps_per_seat_day": tel["executed_policy_econ_steps"] / float(100 * n),
            "executed_manual_econ_steps_per_seat_day": tel["executed_manual_econ_steps"] / float(100 * n),
            "wakes_per_seat": wakes_per_seat,
            "wake_inflation_ratio": wake_inflation,
            "day1_sleep_requested_frac": tel["day1_sleep_requested_frac"],
            "asleep_seat_day_frac": tel["asleep_seat_day_frac"],
            "productive_sleep_seat_day_frac": tel["productive_sleep_seat_day_frac"],
            "inert_sleep_seat_day_frac": tel["inert_sleep_seat_day_frac"],
            "manual_refusal_rate": manual_refusal_rate,
            "policy_nonclean_rate": policy_nonclean_rate,
            "refusal_taken_count": int((tel["refusal_categories"] or {}).get("taken", 0)),
            "refusal_taken_count_manual": int((tel.get("refusal_categories_manual") or {}).get("taken", 0)),
            "refusal_taken_count_policy": int((tel.get("refusal_categories_policy") or {}).get("taken", 0)),
            "refusal_categories_pooling_note": "refusal_taken_count pools manual action_refused and policy_fired refusal reasons; split counts are emitted separately.",
        })

    # 2. Aggregated Coasean hurdles, Cell Diagnostics & Observability by N via shared aggregator!
    agg = aggregate_pillar_b_summaries(per_run_mech, pillar_a)

    return {
        "substrate_anchor": dict(SUBSTRATE_V11_1),
        "epistemic_note": PILLAR_B_EPISTEMIC_NOTE,
        "coasean_hurdles_two_world": agg["coasean_hurdles_two_world"],
        "coasean_hurdles_singleton": agg["coasean_hurdles_singleton"],
        "corpus_direct_delivery_state_totals": dict(sorted(corpus_direct_delivery_totals.items())),
        "observability_by_n": agg["observability_by_n"],
        "cell_diagnostics": agg["cell_diagnostics"],
        "per_run_mechanisms": per_run_mech,
    }
