"""Programmatic scientific report generator (`docs/v11.2/v11.2-analysis-report.md`).

Every empirical number, count, ratio, interval, cohort descriptor, calibration benchmark record,
and checksum is interpolated directly from the canonical `eridu-v11.2-results.json` dictionary —
guaranteeing zero hand-copied empirical discrepancies.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Mapping

from . import ALL_MODELS, DOCS_V112_DIR, MODEL_LABELS, PRIMARY_MODELS


def _fmt_int(v: int | float | None) -> str:
    if v is None:
        return "—"
    return f"{int(round(float(v))):,}"


def _fmt_f(v: float | None, dp: int = 3, suffix: str = "") -> str:
    if v is None:
        return "—"
    return f"{float(v):.{dp}f}{suffix}"


def _fmt_pct(v: float | None, dp: int = 1) -> str:
    if v is None:
        return "—"
    return f"{float(v) * 100.0:.{dp}f}%"


def _fmt_compact(v: float | None) -> str:
    if v is None:
        return "—"
    av = abs(float(v))
    if av >= 1e9:
        return f"{v / 1e9:.2f}B"
    if av >= 1e6:
        return f"{v / 1e6:.2f}M"
    if av >= 1e3:
        return f"{v / 1e3:.1f}k"
    return f"{v:.0f}"


def _md_code_literal(val: Any) -> str:
    """Render any string safely as a CommonMark §6.1 literal inline-code span so delimiters/backticks can never escape into prose (Sol R21 P0-1)."""
    s = str(val).replace("\r\n", " ").replace("\r", " ").replace("\n", " ")
    max_run = 0
    cur_run = 0
    for ch in s:
        if ch == "`":
            cur_run += 1
            if cur_run > max_run:
                max_run = cur_run
        else:
            cur_run = 0
    fence = "`" * (max_run + 1)
    if not s:
        return f"{fence} {fence}"
    if s.startswith("`") or s.endswith("`") or (s.startswith(" ") and s.endswith(" ") and s.strip()):
        return f"{fence} {s} {fence}"
    return f"{fence}{s}{fence}"


def render_report(results: Mapping[str, Any]) -> str:
    """Render full publication-grade Markdown scientific report from canonical JSON results."""
    prov = results["provenance"]
    ctrl = results["controls"]
    pa = results["pillar_a"]
    pb = results["pillar_b"]
    c1 = results["pillar_c"]["c1_resources"]
    c2 = results["pillar_c"]["c2_channels"]
    c3 = results["pillar_c"]["c3_heterogeneity"]
    c4 = results["pillar_c"]["c4_act2"]
    manifest_pre = results["protected_manifest_before"]

    census = prov["census"]
    hc = pa["headline_counts"]
    pa_cfg = pa["protocol_config"]
    n_bank = int(pa_cfg["solo_bank_size_per_seed"])
    n_bank_cond_coef = 1.0 - 1.0 / float(n_bank)
    n_bank_uncond_floor = 1.0 / float(n_bank)
    n_bank_bias_coef = 1.0 / (2.0 * float(n_bank))
    acct_inv = pa["accounting_invariants_corpus"]
    att = c1["corpus_attempt_audit"]
    c4_cov = c4["coverage_summary"]
    c4_cfg = c4["protocol_config"]

    n_sources_files = len(manifest_pre.get("eridu_sources_raw_sha256") or {})
    n_aux_files = len(manifest_pre.get("aux_engine_raw_sha256") or {})

    lines: list[str] = []
    a = lines.append

    pub_mode = str(results.get("publication_mode") or "unknown")
    allow_inc = bool(results.get("allow_incomplete_publish", False))
    a("# ERiDU v11.2 — Pillar A / B / C Scientific Analysis Report")
    a("")
    a(f"**Package Version:** {_md_code_literal('v' + str(results['version']))} | **Publication Mode:** {_md_code_literal(pub_mode)} | **Engine Fingerprint (`v11.1`):** {_md_code_literal(manifest_pre['rules_sha256'])} | "
      f"**Corpus:** `{census['complete_100d_runs']}` complete 100-day runs (`{census['excluded_runs_count']}` exclusions logged) | "
      f"**Epistemic Status:** Exploratory / Descriptive Re-Analysis (Zero Mechanics Changes)")
    if allow_inc:
        a("")
        a("> **WARNING (DIAGNOSTIC INCOMPLETE PUBLISH):** Generated with `allow_incomplete_publish=True` — canonical publication completeness gates were overridden.")
    a("")
    corpus_lf_disp = str(manifest_pre.get("corpus_json_lf_sha256") or manifest_pre.get("corpus_json_sha256") or "")[:12]
    corpus_raw_disp = str(manifest_pre.get("corpus_json_sha256") or "")[:12]
    imm_heading = (
        "Immutability Verification"
        if pub_mode == "canonical_complete"
        else "Candidate Self-Attested Immutability (Unverified Outside Reference Host; Diagnostic Build)"
    )
    a(f"> **{imm_heading}:** Pre- and post-run raw-byte SHA-256 digests match identically across all `{n_sources_files}` `eridu/_SOURCES` files "
      f"(`rules_sha256 == {manifest_pre['rules_sha256'][:12]}...`), `{n_aux_files}` auxiliary Act II files (`{sorted((manifest_pre.get('aux_engine_raw_sha256') or {}).keys())}`), "
      f"and `docs/eridu-v11-corpus.json` (`LF: {corpus_lf_disp}...`, checkout raw: `{corpus_raw_disp}...`), "
      f"and the `(relative_path, size_bytes, mtime_ns)` metadata manifest matches identically across all `{manifest_pre['runs_file_count']:,}` files under `runs/` "
      f"(`runs_manifest_sha256 == {manifest_pre['runs_manifest_sha256'][:12]}...`, `{prov['quiescence_preflight']['sidecars_found']}` WAL/SHM/journal sidecars "
      f"and `{prov['quiescence_preflight']['non_rollback_headers_found']}` non-rollback headers across `{prov['quiescence_preflight']['sqlite_files_checked']}` SQLite files).")
    a("")

    # Dynamically compute nuanced directional qualifications from JSON (ZERO hardcoded empirical claims!)
    cells_2w = pa["two_world_matched_cells"]

    def _ci_includes_one(rm_d: Mapping[str, Any]) -> bool:
        lo_c, hi_c = rm_d.get("ci_low"), rm_d.get("ci_high")
        if lo_c is None or hi_c is None:
            return False
        lo_le_1 = (lo_c < 1.0) or (lo_c == 1.0 and rm_d.get("ci_low_parity_direction") != "above_parity")
        hi_ge_1 = (hi_c > 1.0) or (hi_c == 1.0 and rm_d.get("ci_high_parity_direction") != "below_parity")
        return lo_le_1 and hi_ge_1

    ci_crosses_one = [
        f"{MODEL_LABELS[c['model']]} N={c['n']}"
        for c in cells_2w
        if _ci_includes_one(c["raw_matched_primary"])
    ]
    per_seed_above_one = [
        f"{MODEL_LABELS[c['model']]} N={c['n']} s{s} ({r:.3f}×)"
        for c in cells_2w
        for s, r in sorted((c["raw_matched_primary"]["per_seed_ratios"] or {}).items())
        if r is not None and (
            r > 1.0
            or (
                r == 1.0
                and (c["raw_matched_primary"].get("per_seed_parity_direction") or {}).get(s) == "above_parity"
            )
        )
    ]
    total_per_seed_2w = sum(len(c["raw_matched_primary"]["per_seed_ratios"] or {}) for c in cells_2w)
    exact_subset_cells_n = sum(
        1 for c in cells_2w if (c["geometric_portfolio"].get("comparator_mode") or "unavailable") == "exact_subset_enumeration"
    )
    modeled_bank_cells_n = sum(
        1 for c in cells_2w if (c["geometric_portfolio"].get("comparator_mode") or "unavailable") == "modeled_empirical_bank"
    )
    mixed_bank_cells_n = sum(
        1 for c in cells_2w
        if (c["geometric_portfolio"].get("comparator_mode") or "unavailable") == "mixed_subset_and_modeled_empirical_bank"
    )
    unavailable_geo_cells_n = sum(
        1 for c in cells_2w
        if (c["geometric_portfolio"].get("comparator_mode") or "unavailable")
        not in ("exact_subset_enumeration", "modeled_empirical_bank", "mixed_subset_and_modeled_empirical_bank")
    )
    geoport_above_one_entries = []
    for c in cells_2w:
        gp = c["geometric_portfolio"]
        gp_mode = gp.get("comparator_mode") or "unavailable"
        gp_sig = gp.get("sigma_geo_port")
        gp_exceeds_one = gp_sig is not None and (
            gp_sig > 1.0 or (gp_sig == 1.0 and gp.get("geo_parity_direction") == "above_parity")
        )
        if gp_exceeds_one:
            star = "*" if gp_mode in ("modeled_empirical_bank", "mixed_subset_and_modeled_empirical_bank") else ""
            if gp_mode == "exact_subset_enumeration":
                mode_lbl = "exact subset enumeration"
            elif gp_mode == "modeled_empirical_bank":
                mode_lbl = "realized-bank exact multinomial"
            elif gp_mode == "mixed_subset_and_modeled_empirical_bank":
                sb_map = gp.get("solo_bank_size_by_seed") or {}
                sb_s = ", ".join(f"s{sk}={sv}" for sk, sv in sorted(sb_map.items()))
                mode_lbl = f"mixed exact-subset & modeled empirical bank ({sb_s})" if sb_s else "mixed exact-subset & modeled empirical bank"
            else:
                mode_lbl = "unavailable"
            adj = gp.get("bias_adjusted_sigma_geo_port_plugin")
            adj_s = f"; across-bank delta-method plug-in adj. `{adj:.3f}×`" if adj is not None else ""
            geoport_above_one_entries.append(
                f"{MODEL_LABELS[c['model']]} N={c['n']} (`{gp_sig:.3f}×{star}` {mode_lbl}{adj_s})"
            )
    raw_5x_exc = [
        f"{MODEL_LABELS[p['model']]} seed {p['seed']} ({p['raw_ratio']:.4f}×)"
        for p in pa["paired_5x_solo_vs_shared_n5"]
        if p["raw_ratio"] is not None and (
            (p["shared_n5_score"] >= p["sum_5x_solo_score"])
            if (p.get("shared_n5_score") is not None and p.get("sum_5x_solo_score") is not None)
            else (
                p["raw_ratio"] > 1.0
                or (p["raw_ratio"] == 1.0 and p.get("raw_parity_direction") != "below_parity")
            )
        )
    ]
    raw_5x_exc_str = ", ".join(raw_5x_exc) if raw_5x_exc else "none"

    # --- Executive Summary ---
    a("## 1. Executive Summary & Epistemic Scope")
    a("")
    a(f"Because all `{census['complete_100d_runs']}` archived `castle` runs were collected prior to `v11.2` and headline medians appeared in `docs/run-notes/solo-and-n2-scaling.md`, "
      "every statistic below is a **descriptive / exploratory re-analysis** rather than a confirmatory pre-registered hypothesis test.")
    a("")
    gp_summary_extras = ""
    if mixed_bank_cells_n > 0:
        gp_summary_extras += f" + `{mixed_bank_cells_n}` mixed subset/modeled cells"
    if unavailable_geo_cells_n > 0:
        gp_summary_extras += f" + `{unavailable_geo_cells_n}` unavailable cells"
    a(f"- **Primary Endpoint (Two-World Matched Raw Arithmetic Ratio, Seeds `{{1, 2}}`, Equal `0.5/0.5` Weights):** "
      f"**`{hc['two_world_cells_below_parity_raw']} / {hc['two_world_cells_total']}`** two-world matched cells and "
      f"**`{hc['singleton_cells_below_parity_raw']} / {hc['singleton_cells_total']}`** separate `Astra N=20` seed-1 singleton row fall below solo parity (`1.00×`). "
      f"Precision and sensitivity nuance: **`{len(ci_crosses_one)} / {len(cells_2w)}`** solo-conditional 95% intervals include `1.00×` ({', '.join(ci_crosses_one) if ci_crosses_one else 'none'}; intervals exclude swarm-side variance at `n = 2`), "
      f"**`{len(per_seed_above_one)} / {total_per_seed_2w}`** individual per-seed ratios exceed `1.00×` ({', '.join(per_seed_above_one) if per_seed_above_one else 'none'}), "
      f"and under `Geo-Port` (`{exact_subset_cells_n}` exact subset-enumeration cells at `k <= {n_bank}` + `{modeled_bank_cells_n}` modeled empirical-bank exact multinomial cells at `k ∈ {{10, 20}}`{gp_summary_extras}), "
      f"`{len(geoport_above_one_entries)} / {len(cells_2w)}` exceeds `1.00×` ({', '.join(geoport_above_one_entries) if geoport_above_one_entries else 'none'}).")
    a(f"- **Exact Realized `5 × Solo` vs. `Shared(N = 5)` (`{hc['paired_5x_solo_total']}` World-Matched Pairs):** "
      f"**`{hc['paired_5x_solo_below_parity_raw']} / {hc['paired_5x_solo_total']}`** raw pairs fall below parity (raw exception(s) `>= 1.00×`: {raw_5x_exc_str}); "
      f"**`{hc['paired_5x_solo_below_parity_bot_pooled']} / {hc['paired_5x_solo_total']}`** fall below `1.00×` under pooled two-seed `StewardCastle` bot referencing.")
    a(f"- **Exact Three-Level National-Accounts Reconciliation (`{acct_inv['runs_verified']} / {acct_inv['runs_verified']}` Runs):** "
      f"City residual = `{acct_inv['max_city_residual']}`, per-seat residual = `{acct_inv['max_seat_residual']}`, "
      f"signed per-project escrow residual = `{acct_inv['max_project_escrow_residual']}`, inter-agent transfer sum = `{acct_inv['max_inter_agent_transfer_net']}`, "
      f"trader-sale net reconciliation diff = `{acct_inv['max_trader_reconciliation_diff']}`, "
      f"and castle valuation delta = `{acct_inv['max_castle_valuation_delta']}`. "
      f"Great Houses were built in **`{hc['great_house_runs_total']} / {census['complete_100d_runs']}`** runs and Watchtowers in **`{hc['watchtower_runs_total']} / {census['complete_100d_runs']}`** runs.")
    a(f"- **Recorded Resource & Attempt Audit (`{att['attempt_rows_total']:,}` Attempt Rows):** "
      f"`{att['recorded_dispatch_attempts']:,}` recorded dispatch attempts (`{att['proved_ok_calls']:,}` proved `ok+wake_intact`, "
      f"`{att['unproved_or_error_calls']:,}` unproved/error), `{att['locally_blocked_unlaunched']:,}` locally blocked, and "
      f"**`{att['interrupted_placeholders']:,}`** pre-dispatch interrupted placeholders (actual launch unknown); "
      f"`{att['missing_usage_attempts_total']}` rows lack usage receipts (`{att['missing_usage_by_backend']}`).")
    a(f"- **Act II Post-Inference Persistence (`Days 100 → {c4_cfg['target_day']}`, `0` LLM Calls):** "
      f"`{c4_cov['archived_machine_only_files']}` archived files + `{c4_cov['backfilled_offline_runs']}` reproducible offline backfills "
      f"(compute-budget cap `MAX_BUILDING_DAYS = {c4_cfg['max_building_days']:,}`), yielding **`u_regime = {c4_cov['total_u_regime']}`** "
      f"and **`u_d400 = {c4_cov['total_u_d400']}`** (with `{c4_cov['nostop_fixed_horizon_continuations']}` separate no-stop fixed-horizon `S_400` continuations for early-stopped runs).")
    a("")

    # --- Section 2: Provenance ---
    cds = prov["campaign_date_summary"]
    bcf = cds["bridge_cohort_facts"]
    sma = prov["system_manual_sha256_audit"]
    irs = prov["runner_internal_retries_source"]
    a("## 2. Corpus Provenance, Cohort Equivalence & Primary Threat to Validity")
    a("")
    a(f"- **Census:** `{census['total_top_level_sqlite']}` top-level SQLite directories → **`{census['complete_100d_runs']}`** complete 100-day canonical `castle` runs "
      f"(`{census['primary_solo_anchored_runs']}` primary solo-anchored across `{census['primary_models_count']}` models; "
      f"`{census['swarm_only_runs']}` swarm-only across `{census['swarm_only_models_count']}` models) + "
      f"**`{census['excluded_runs_count']}`** excluded runs.")
    a(f"- **Three `rules_sha256` Cohorts:** `{census['rules_cohorts']}`.")
    a(f"- **System Manual & Tokenizer Audit (`§2.3.4`):** `tokenizer_id = {sma['tokenizer_id']}`, `W.manual(CANONICAL_SWITCHES)` SHA-256 = `{sma['current_manual_sha256'][:12]}...`; "
      f"cohorts matching current manual byte-for-byte in archived receipt `system_sha256` = `{sma['cohorts_matching_current_manual']}` "
      f"(all cohorts identical = `{sma['all_cohorts_identical_to_current_manual']}`; archived per-cohort `system_sha256` prefixes = "
      f"`{ {k: [h[:12] for h in vs] for k, vs in sma['archived_system_sha256_by_cohort'].items()} }`).")
    a(f"- **Equivalence Scope:** {prov['equivalence_statement']}")
    replay_status = prov.get("full_path_replays_status", "UNKNOWN")
    if replay_status != "VERIFIED" or not prov.get("full_path_replays"):
        a(f"- **Empirical Full-Path Replay Verification:** **`{replay_status}`** (replays were not executed in this run).")
    else:
        a(f"- **Empirical Full-Path Replay Verification (`eridu.runner` decode + `M.check_lookup` + `W.render`/`W.render_lookup` `wake_sha256` + display proof + engine; `{len(prov['full_path_replays'])}` fixtures; schema note: JSON `final_state_bit_equal` is retained strictly as a deprecated backward-compatible alias of `final_state_canonical_json_equal`):**")
        for rep in prov["full_path_replays"]:
            a(f"  - `{rep['run_name']}` (cohort `{rep['rules_cohort']}`, `N = {rep['n']}`): `{rep['days_matched']} / 100` daily scores exact, "
              f"final score `{_fmt_int(rep['final_score'])}`, final state canonical-JSON equal = `{rep['final_state_canonical_json_equal']}`, "
              f"base `wake_sha256` matched = `{rep['wake_prompt_hashes_matched']}/{rep['wake_prompt_hashes_checked']}`, "
              f"lookup steps replayed = `{rep['lookup_steps_replayed']}` (lookup `wake_sha256` matched = `{rep['lookup_prompt_hashes_matched']}/{rep['lookup_prompt_hashes_checked']}`).")
    a(f"- **Codex Pin Status & Runner Retries:** Across `{att['attempt_rows_by_backend'].get('codex', 0):,}` Codex attempt rows, "
      f"**`{att['codex_unverified_pin_rows']:,}`** carry stored `unverified` (`model_source='requested'`) and **`{att['codex_blank_pin_rows']}`** carry blank status (failed/interrupted); "
      f"pin mismatches across all `{census['complete_100d_runs']}` runs = `{cds['corpus_pin_mismatches_total']}`. "
      f"Runner `internal_retries = False` verified via `{irs['verification_method']}` on `{irs['functions_verified_via_ast']}` (`{irs['runner_sets_internal_retries_false']}`); "
      f"archived `backend_retries` distribution = `{att['backend_retries_distribution']}`.")
    a("")
    a("### Primary Threat to Validity — Calendar-Time & Unobservable Provider Drift")
    a("")
    opus_ratios = {
        c["n"]: c["raw_matched_primary"]["ratio"]
        for c in cells_2w
        if c["model"] == "claude-opus-5-5@medium"
    }
    nle2_dr = cds["n_le_2_date_range_utc"]
    nge3_dr = cds["n_ge_3_older_cohorts_date_range_utc"]
    op_br = cds["opus_bridge_date_range_utc"]
    fb_br = cds["fable_bridge_date_range_utc"]
    codex_unv_labels = ", ".join(MODEL_LABELS.get(m, m) for m in bcf["codex_models_unverified"])
    single_be_cohorts = {
        be: sorted({
            c
            for st in (cds.get("per_model_pin_cohort_status") or {}).values()
            if st.get("backend") == be
            for c in (st.get("cohorts_observed") or ())
        })
        for be in (cds.get("single_cohort_verified_pin_backends") or ())
    }
    a(f"All `{cds['n_le_2_count']}` `N ∈ {{1, 2}}` runs carry UTC completion dates `{nle2_dr[0]}..{nle2_dr[1]}` (`{cds['n_le_2_cohorts']}`), "
      f"whereas `{cds['n_ge_3_older_cohorts_count']}` `N ≥ 3` runs from older cohorts carry `{nge3_dr[0]}..{nge3_dr[1]}` (`{cds['n_ge_3_older_cohorts']}`). "
      f"*(Timestamp provenance: {cds['completion_date_note']})* "
      f"Resolved model IDs identical across multiple cohorts for `claude` and `agy` = `{cds['claude_agy_resolved_pins_identical_across_cohorts']}` "
      f"(multi-cohort verified backends = `{cds['multi_cohort_verified_pin_backends']}`, single-cohort verified backends = `{cds['single_cohort_verified_pin_backends']}` "
      f"[observed cohorts = `{single_be_cohorts}`, `corpus_pin_mismatches_total = {cds['corpus_pin_mismatches_total']}`]; "
      f"JSON field `server_resolved_pins_identical_across_cohorts` is scoped strictly to multi-cohort verified backends), "
      f"whereas Codex models carrying unverified requested-only pins ({codex_unv_labels}; `{att['codex_unverified_pin_rows']:,}` unverified rows) omit server-resolved IDs, "
      "making server-side drift between campaign waves unobservable on Codex. "
      f"The `{cds['bb110f_bridge_count']}` same-digest (`{manifest_pre['rules_sha256'][:12]}`), nearby-date `N ≥ 3` Claude runs (`Opus` `{op_br[0]}..{op_br[1]}` & `Fable` `{fb_br[0]}..{fb_br[1]}`) provide a "
      f"descriptive same-campaign check for Claude (where `Opus` moves from `{_fmt_f(opus_ratios.get(2), 3)}×` at `N=2` to `{_fmt_f(opus_ratios.get(3), 3)}×` at `N=3` "
      f"before dropping to `{_fmt_f(opus_ratios.get(10), 3)}×`/`{_fmt_f(opus_ratios.get(20), 3)}×` at `N=10`/`N=20`; "
      f"`Opus N=5` cohorts = `{bcf['opus_n5_cohorts']}`, `Fable N=5` seed→cohort map = `{bcf['fable_n5_seed_cohorts']}` "
      f"[confounds seed with cohort = `{bcf['fable_n5_confounds_seed_with_cohort']}`], and verified Claude pins cannot inform unobservable Codex drift).")
    a("")

    # --- Section 3: Pillar A ---
    a("## 3. Pillar A — World-Matched Equal-Agent Scaling, Sensitivities & National Accounts")
    a("")
    a("![Pillar A Scaling & Four-View Sensitivity](figures/fig1_synergy_and_process_loss.png)")
    a("")
    a(f"### 3.1 Primary Two-World Matched Scaling (`{hc['two_world_cells_total']}` Cells, Seeds `{{1, 2}}`, Equal `0.5/0.5` Weights)")
    a("")
    a("| Model | `N` | Raw Ratio (Primary) | Shortfall `1−σ` | Solo-Cond. 95% CI | Seed 1 / Seed 2 | Bot-Ref (2s) | Ex-Order Direct | Ex-Order W-Scaled | Ex-Great-House | Geo-Port `σ` (Naive `σ`) |")
    a("|---|---:|---:|---:|---|---|---:|---:|---:|---:|---|")
    status_footnotes: list[str] = []
    for c in pa["two_world_matched_cells"]:
        rm = c["raw_matched_primary"]
        ps = rm["per_seed_ratios"]
        lo_v, hi_v = rm.get("ci_low"), rm.get("ci_high")
        if lo_v is not None or hi_v is not None:
            ci_s = f"[{_fmt_f(lo_v, 3)}, {_fmt_f(hi_v, 3)}]"
        else:
            ci_s = "—"
        s12 = f"{_fmt_f(ps.get('1'), 3)} / {_fmt_f(ps.get('2'), 3)}"
        gp = c["geometric_portfolio"]
        gp_mode = gp.get("comparator_mode") or "unavailable"
        gp_tag = "*" if gp_mode in ("modeled_empirical_bank", "mixed_subset_and_modeled_empirical_bank") else ""
        a(f"| {MODEL_LABELS[c['model']]} | `{c['n']}` | **`{_fmt_f(rm['ratio'], 4)}`** | `{_fmt_f(rm['shortfall'], 4)}` | `{ci_s}` | `{s12}` | "
          f"`{_fmt_f(c['bot_referenced_steward_castle']['ratio_pooled_two_seed'], 4)}` | "
          f"`{_fmt_f(c['ex_order_scenarios']['uncompounded']['ratio'], 4)}` | "
          f"`{_fmt_f(c['ex_order_scenarios']['wealth_scaled']['ratio'], 4)}` | "
          f"`{_fmt_f(c['ex_great_house_scenario']['ratio'], 4)}` | "
          f"`{_fmt_f(gp.get('sigma_geo_port'), 3)}{gp_tag}` (`{_fmt_f(gp.get('sigma_geo_naive'), 3)}`) |")
        cell_flags = []
        if rm.get("status") not in (None, "ok"):
            cell_flags.append(f"raw={rm.get('status')}")
        if rm.get("ci_low_status") not in (None, "ok"):
            cell_flags.append(f"ci_low={rm.get('ci_low_status')}")
        if rm.get("ci_high_status") not in (None, "ok"):
            cell_flags.append(f"ci_high={rm.get('ci_high_status')}")
        if rm.get("per_seed_status"):
            bad_ps = {k_s: v_s for k_s, v_s in rm["per_seed_status"].items() if v_s != "ok"}
            if bad_ps:
                cell_flags.append(f"per_seed={bad_ps}")
        gp_st = gp.get("sigma_geo_port_status") or gp.get("status")
        if gp_st not in (None, "ok"):
            cell_flags.append(f"geo_port={gp_st}")
        gp_naive_st = gp.get("sigma_geo_naive_status")
        if gp_naive_st not in (None, "ok"):
            cell_flags.append(f"geo_naive={gp_naive_st}")
        gp_bias_st = gp.get("bias_adjusted_sigma_geo_port_status")
        if gp_bias_st not in (None, "ok"):
            cell_flags.append(f"geo_bias_adj={gp_bias_st}")
        gp_pbias_st = gp.get("across_bank_delta_method_log_bias_plugin_status")
        if gp_pbias_st not in (None, "ok"):
            cell_flags.append(f"geo_plugin_bias={gp_pbias_st}")
        if cell_flags:
            status_footnotes.append(f"{MODEL_LABELS[c['model']]} N={c['n']} ({', '.join(cell_flags)})")
    a("")
    if status_footnotes:
        a(f"*Out-of-range / incomplete status diagnostics:* {'; '.join(status_footnotes)}.")
        a("")
    modeled_plugin_notes = [
        f"{MODEL_LABELS[c['model']]} N={c['n']}: exact `{c['geometric_portfolio']['sigma_geo_port']:.3f}×*` → plug-in adj. `{c['geometric_portfolio']['bias_adjusted_sigma_geo_port_plugin']:.3f}×`"
        for c in cells_2w
        if (c["geometric_portfolio"].get("comparator_mode") or "unavailable")
        in ("modeled_empirical_bank", "mixed_subset_and_modeled_empirical_bank")
        and c["geometric_portfolio"].get("sigma_geo_port") is not None
        and c["geometric_portfolio"].get("bias_adjusted_sigma_geo_port_plugin") is not None
        and c["geometric_portfolio"]["sigma_geo_port"] >= 0.85
    ]
    extra_seed_naive_geo_notes: list[str] = []
    for c in cells_2w:
        asens = c.get("all_seed_arithmetic_sensitivity") or {}
        g_all = asens.get("naive_geo_ratio_vs_matched_solo")
        g_m = c["geometric_portfolio"].get("sigma_geo_naive")
        g_p = c["geometric_portfolio"].get("sigma_geo_port")
        if asens.get("has_unmatched_extra_seeds") and g_all is not None and g_m is not None and g_p is not None:
            if (g_all >= 1.0) != (g_m >= 1.0):
                seeds_all_s = ",".join(asens.get("swarm_seeds_all") or ())
                seeds_m_s = ",".join(c.get("matched_seeds") or ())
                extra_seed_naive_geo_notes.append(
                    f"{MODEL_LABELS[c['model']]} N={c['n']}: matched seeds `{{{seeds_m_s}}}` naive geometric = `{g_m:.4f}×` "
                    f"(vs. `Geo-Port {g_p:.4f}×`) whereas pooling all swarm seeds `{{{seeds_all_s}}}` "
                    f"against the 10-solo pool gives naive geometric = `{g_all:.4f}×`"
                )
    sample_flip_note = (
        f" Sample-definition note for naive geometric ratios (`Naive σ` column uses matched seeds `{{1, 2}}` strictly; "
        f"cases where pooling unmatched extra swarm seeds flips the naive geometric ratio across `1.00×`: {'; '.join(extra_seed_naive_geo_notes)})."
        if extra_seed_naive_geo_notes
        else ""
    )
    mixed_method_note = ""
    if mixed_bank_cells_n > 0:
        mixed_descs = []
        for c in cells_2w:
            gp_c = c["geometric_portfolio"]
            if (gp_c.get("comparator_mode") or "unavailable") == "mixed_subset_and_modeled_empirical_bank":
                sb_map = gp_c.get("solo_bank_size_by_seed") or {}
                k_c = c["n"]
                seed_parts = [
                    f"s{sk}: n_bank={sv} ({'exact subset' if k_c <= sv else 'exact multinomial'})"
                    for sk, sv in sorted(sb_map.items())
                ]
                mixed_descs.append(f"{MODEL_LABELS[c['model']]} N={k_c} [{'; '.join(seed_parts)}]")
        mixed_method_note = f" Additionally, `{mixed_bank_cells_n}` `*`-marked cells use mixed per-seed evaluation ({', '.join(mixed_descs)})."
    if unavailable_geo_cells_n > 0:
        mixed_method_note += f" `{unavailable_geo_cells_n}` cells have `Geo-Port` marked unavailable (`—`) due to incomplete or invalid banks."
    a(f"*Note: For `k ∈ {{2, 3, 5}}` (`{exact_subset_cells_n}` cells), `Geo-Port` uses exact subset enumeration over all `C({n_bank}, k)` distinct solos (`E[D_port] = 0` on the log scale under iid null). "
      f"`*` marks `k ∈ {{10, 20}}` (`{modeled_bank_cells_n}` cells) modeled empirical-bank ratios evaluated via exact multinomial expectation over all `{n_bank}^k` with-replacement draws (zero RNG jitter; method `{pa_cfg['geo_port_k_gt_5_method']}`).{mixed_method_note} "
      f"For `k ∈ {{10, 20}}`, conditional on the realized `{n_bank}`-solo bank the portfolio variance is `s²_pop / k`, its across-bank iid expectation is `{n_bank_cond_coef:.1f} σ² / k`, and unconditional variance is `σ²({n_bank_cond_coef:.1f}/k + {n_bank_uncond_floor:.1f})`; "
      f"under the across-bank iid delta-method approximation, `E[D_port] ≈ {n_bank_bias_coef:.2g}(1 − 1/k)CV² > 0` (distinct from the exact realized-bank value; plug-in `exp(−{n_bank_bias_coef:.2g}(1 − 1/k)CV̂²)` examples for modeled cells with `σ >= 0.85`: "
      f"{'; '.join(modeled_plugin_notes) if modeled_plugin_notes else 'none'}).{sample_flip_note} "
      f"Solo-conditional 95% intervals resample only the solo denominator (`B = {pa_cfg['n_boot']:,}`, base `RNG_SEED = {pa_cfg['rng_seed_base']}`, per-view/cell rule `{pa_cfg['bootstrap_seed_rule']}`; exact `rng_seed_used` recorded per view/cell in JSON) and do NOT capture swarm-side variance at `n = 2`. "
      f"Across all `{census['complete_100d_runs']}` runs, wealth-scaled `Ex-Order` produced `{hc['undefined_ex_order_wealth_scaled_runs']}` domain-undefined (`None`) and `{hc['nonpositive_ex_order_wealth_scaled_runs']}` non-positive (`<= 0`) stripped scores (guarded to `—`).*")
    a("")

    a("### 3.2 Separate Seed-1-Only Singleton Row (`Astra N = 20`)")
    a("")
    singleton_status_footnotes: list[str] = []
    for s_c in pa["singleton_matched_rows"]:
        rm = s_c["raw_matched_primary"]
        gp = s_c["geometric_portfolio"]
        s0 = s_c["matched_seeds"][0] if s_c.get("matched_seeds") else "1"
        bot_s0 = (s_c["bot_referenced_steward_castle"].get("per_world_ratios") or {}).get(s0)
        gp_bias_st_s = gp.get("bias_adjusted_sigma_geo_port_status")
        if gp.get("bias_adjusted_sigma_geo_port_plugin") is not None:
            adj_s = f"; across-bank delta-method plug-in adj. `{gp['bias_adjusted_sigma_geo_port_plugin']:.3f}×`"
        elif gp_bias_st_s not in (None, "ok"):
            adj_s = f"; across-bank delta-method plug-in adj. `—` ({gp_bias_st_s})"
        else:
            adj_s = ""
        gp_naive_st_s = gp.get("sigma_geo_naive_status")
        naive_st_suffix_s = f" ({gp_naive_st_s})" if gp_naive_st_s not in (None, "ok") else ""
        gp_mode_s = gp.get("comparator_mode") or "unavailable"
        gp_star_s = "*" if gp_mode_s in ("modeled_empirical_bank", "mixed_subset_and_modeled_empirical_bank") else ""
        gp_st_s = gp.get("sigma_geo_port_status") or gp.get("status")
        gp_mode_note_s = (
            f"exact multinomial over realized `{n_bank}`-solo empirical bank; Naive `{_fmt_f(gp.get('sigma_geo_naive'), 3)}`{naive_st_suffix_s}{adj_s}; "
            f"conditional variance `s²_pop / k`, across-bank expected conditional variance `{n_bank_cond_coef:.1f} σ² / k`, unconditional variance `σ²({n_bank_cond_coef:.1f}/k + {n_bank_uncond_floor:.1f})`"
            if gp_mode_s != "unavailable"
            else f"unavailable: {gp_st_s}; Naive `{_fmt_f(gp.get('sigma_geo_naive'), 3)}`{naive_st_suffix_s}"
        )
        a(f"- **`{MODEL_LABELS[s_c['model']]} N = {s_c['n']}` (`n = {s_c['n_swarm_matched']}`, `seed = {','.join(s_c['matched_seeds'])}` only, matched to `{s_c['n_solo_matched']}` seed-{s0} solos):** "
          f"Raw Ratio = **`{_fmt_f(rm['ratio'], 4)}`** (shortfall `{_fmt_f(rm['shortfall'], 4)}`, `{rm.get('ci_type') or 'unavailable'}` 95% CI "
          f"`[{_fmt_f(rm['ci_low'], 3)}, {_fmt_f(rm['ci_high'], 3)}]`, `rng_seed_used = {rm['rng_seed_used']}`), "
          f"Bot-Ref (`s{s0}` matched) = `{_fmt_f(bot_s0, 4)}` *(2s pool: `{_fmt_f(s_c['bot_referenced_steward_castle']['ratio_pooled_two_seed'], 4)}`)*, "
          f"Ex-Order Direct = `{_fmt_f(s_c['ex_order_scenarios']['uncompounded']['ratio'], 4)}`, "
          f"Ex-Order W-Scaled = `{_fmt_f(s_c['ex_order_scenarios']['wealth_scaled']['ratio'], 4)}`, "
          f"Ex-Great-House = `{_fmt_f(s_c['ex_great_house_scenario']['ratio'], 4)}`, "
          f"Geo-Port = `{_fmt_f(gp.get('sigma_geo_port'), 3)}{gp_star_s}` *({gp_mode_note_s})*.")
        s_flags = []
        if rm.get("status") not in (None, "ok"):
            s_flags.append(f"raw={rm.get('status')}")
        if rm.get("ci_low_status") not in (None, "ok"):
            s_flags.append(f"ci_low={rm.get('ci_low_status')}")
        if rm.get("ci_high_status") not in (None, "ok"):
            s_flags.append(f"ci_high={rm.get('ci_high_status')}")
        if gp_st_s not in (None, "ok"):
            s_flags.append(f"geo_port={gp_st_s}")
        if gp_naive_st_s not in (None, "ok"):
            s_flags.append(f"geo_naive={gp_naive_st_s}")
        if gp_bias_st_s not in (None, "ok"):
            s_flags.append(f"geo_bias_adj={gp_bias_st_s}")
        gp_pbias_st_s = gp.get("across_bank_delta_method_log_bias_plugin_status")
        if gp_pbias_st_s not in (None, "ok"):
            s_flags.append(f"geo_plugin_bias={gp_pbias_st_s}")
        if s_flags:
            singleton_status_footnotes.append(f"{MODEL_LABELS[s_c['model']]} N={s_c['n']} ({', '.join(s_flags)})")
    a("")
    if singleton_status_footnotes:
        a(f"*Singleton status diagnostics:* {'; '.join(singleton_status_footnotes)}.")
        a("")

    a(f"### 3.3 Tier 1 — Exact Realized `5 × Solo` vs. `Shared(N = 5)` (`{hc['paired_5x_solo_total']}` World-Matched Pairs)")
    a("")
    a("| Model | Seed | Shared `N=5` Score | Sum `5 × Solo` | Raw Ratio | Bot-Ref (2s) | Bot-Ref (World) | Ex-Order Direct | Ex-Order W-Scaled | Ex-Great-House |")
    a("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for p in pa["paired_5x_solo_vs_shared_n5"]:
        a(f"| {MODEL_LABELS[p['model']]} | `{p['seed']}` | `{_fmt_int(p['shared_n5_score'])}` | `{_fmt_int(p['sum_5x_solo_score'])}` | "
          f"**`{_fmt_f(p['raw_ratio'], 4)}`** | `{_fmt_f(p['bot_pooled_two_seed_ratio'], 4)}` | `{_fmt_f(p['bot_per_world_ratio'], 4)}` | "
          f"`{_fmt_f(p['ex_order_uncompounded_ratio'], 4)}` | `{_fmt_f(p['ex_order_wealth_scaled_ratio'], 4)}` | `{_fmt_f(p['ex_great_house_ratio'], 4)}` |")
    a("")

    a("### 3.4 `StewardCastle` State-Dependent Bot Reference & Extra-Seed Swarm Dispersion")
    a("")
    a("| `N` | Bot Mean `/ag` (`s1,s2`) | `ρ_bot` (2-Seed Pool) | `ρ_bot` (`s1` / `s2`) | `ρ_bot` (5-Seed Pool) | Bot Commission Share | Great Houses Built |")
    a("|---:|---:|---:|---|---:|---:|---:|")
    for k_s, bc in ctrl["by_size"].items():
        a(f"| `{k_s}` | `{_fmt_f(bc['matched_seeds_mean_per_agent'], 1)}` | `{_fmt_f(bc['rho_pooled_two_seed'], 4)}` | "
          f"`{_fmt_f(bc['rho_per_world']['1'], 4)}` / `{_fmt_f(bc['rho_per_world']['2'], 4)}` | "
          f"`{_fmt_f(bc['rho_pooled_five_seed'], 4)}` | `{_fmt_pct(bc['matched_commission_share_mean'])}` | `{bc['great_house_count_sum']}` |")
    a("")

    a(f"### 3.5 Exact Zero-Residual National-Accounts Flow Shares by Model (`{acct_inv['runs_verified']} / {acct_inv['runs_verified']}` Runs)")
    a("")
    a("![Pillar A4 National-Accounts Decomposition](figures/fig2_wealth_decomposition.png)")
    a("")
    a("| Model | Runs | Prod VA | House Tax (GH Tax) | House Cons. | Upkeep | Trader Arb. | Comm. Surplus | Civic & Cap. Val. | GH Runs |")
    a("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for m in ALL_MODELS:
        am = pa["accounting_by_model"][m]
        a(f"| {MODEL_LABELS[m]} | `{am['runs']}` | `{_fmt_pct(am['mean_share_net_production_va'])}` | "
          f"`{_fmt_pct(am['mean_share_house_tax'])}` (`{_fmt_pct(am['mean_share_great_house_tax'])}`) | "
          f"`{_fmt_pct(am['mean_share_house_consumption'])}` | `{_fmt_pct(am['mean_share_building_upkeep'])}` | "
          f"`{_fmt_pct(am['mean_share_trader_arbitrage'])}` | `{_fmt_pct(am['mean_share_commission_surplus'])}` | "
          f"`{_fmt_pct(am['mean_share_civic_and_capital_val'])}` | `{am['great_house_runs']}/{am['runs']}` |")
    a("")

    # --- Section 4: Pillar B ---
    a("## 4. Pillar B — Zero-Interdependence (`α = 0`) Anchor & Three-Axis Mechanism Diagnostics")
    a("")
    a("![Pillar B Coasean Hurdles & Mechanisms](figures/fig3_coasean_hurdle_and_mechanisms.png)")
    a("")
    a(f"> **Epistemic Boundary:** {pb['epistemic_note']}")
    a("")
    a("### 4.1 Pre-Intervention Implied Coasean Multiplier `M*_Coase = 1 / σ_raw` (Primary Two-World Cells + Singleton)")
    a("")
    a("| Model | `N = 2` | `N = 3` | `N = 5` | `N = 10` | `N = 20` |")
    a("|---|---:|---:|---:|---:|---:|")
    h_map = {(h["model"], h["n"]): h for h in pb["coasean_hurdles_two_world"] + pb["coasean_hurdles_singleton"]}
    for m in PRIMARY_MODELS:
        row_cells = []
        for k in (2, 3, 5, 10, 20):
            h = h_map.get((m, k))
            if not h or h["raw_primary"]["m_star"] is None:
                row_cells.append("—")
            else:
                tag = " *(s1)*" if h.get("is_singleton_seed1_only") else ""
                row_cells.append(f"`{h['raw_primary']['m_star']:.2f}×`{tag}")
        a(f"| {MODEL_LABELS[m]} | " + " | ".join(row_cells) + " |")
    a("")

    a("### 4.2 Axis 1 — Proved Roster Visibility & Direct-Message Delivery Saturation by `N`")
    a("")
    a("| `N` | Runs | Pre-Trim Band `[min(1, 4/(N-1)), min(1, 12/(N-1))]` | Proved Delivered Visibility | Mean Omitted Agents | Seats w/ Foreign AST Refs | Direct Expiry Rate |")
    a("|---:|---:|---|---:|---:|---:|---:|")
    for k_s, ob in pb["observability_by_n"].items():
        a(f"| `{k_s}` | `{ob['runs']}` | `[{_fmt_pct(ob['pre_trim_roster_floor'])}, {_fmt_pct(ob['pre_trim_roster_upper'])}]` | "
          f"`{_fmt_pct(ob['delivered_peer_visibility_mean'])}` | `{_fmt_f(ob['omitted_agents_mean'], 2)}` | "
          f"`{_fmt_pct(ob['seats_with_foreign_ast_refs_frac_mean'])}` | `{_fmt_pct(ob['direct_expiry_rate_mean'])}` |")
    a("")
    a(f"Corpus direct (non-broadcast) message delivery state totals (exact engine strings): `{pb['corpus_direct_delivery_state_totals']}`.")
    a("")
    # Spec §4.2 (Opus R9 P1-2): surface `active_producer_frac = A / N` directly alongside specialization JSD!
    a("### 4.3 Axis 2 — Emergent Production Specialization (`JSD / H*(A, K)`) & Active-Producer Participation (`A / N`)")
    a("")
    a("| Model | Multi-Agent Runs (`N ≥ 2`) | Mean `JSD / H*(A, K)` | Mean `JSD_wt_norm` | Mean `active_producer_frac (A/N)` | Min `A / N` (`N ≥ 2`) | Mean Trade / VA |")
    a("|---|---:|---:|---:|---:|---:|---:|")
    for m in ALL_MODELS:
        m_multi = [x for x in pb["per_run_mechanisms"] if x["model"] == m and x["n"] >= 2]
        if not m_multi:
            continue
        jsd_v = [x["prod_jsd_norm"] for x in m_multi if x.get("prod_jsd_norm") is not None]
        jwt_v = [x["prod_jsd_weighted_norm"] for x in m_multi if x.get("prod_jsd_weighted_norm") is not None]
        apf_v = [x["active_producer_frac"] for x in m_multi if x.get("active_producer_frac") is not None]
        tva_v = [x["trade_to_value_added_ratio"] for x in m_multi if x.get("trade_to_value_added_ratio") is not None]
        a(
            f"| {MODEL_LABELS[m]} | `{len(m_multi)}` | "
            f"`{_fmt_f(sum(jsd_v)/len(jsd_v) if jsd_v else None, 3)}` | "
            f"`{_fmt_f(sum(jwt_v)/len(jwt_v) if jwt_v else None, 3)}` | "
            f"`{_fmt_pct(sum(apf_v)/len(apf_v) if apf_v else None)}` | "
            f"`{_fmt_pct(min(apf_v) if apf_v else None)}` | "
            f"`{_fmt_f(sum(tva_v)/len(tva_v) if tva_v else None, 3)}` |"
        )
    a("")
    solo_apf_vals = [x["active_producer_frac"] for x in pb["per_run_mechanisms"] if x["n"] == 1 and x.get("active_producer_frac") is not None]
    solo_apf_full = sum(1 for v in solo_apf_vals if v == 1.0)
    a(f"*Note: `{solo_apf_full} / {len(solo_apf_vals)}` `N = 1` solo runs have `active_producer_frac = 100.0%` (`1.0`); `JSD / H*(A, K)` is undefined for `A < 2` and reported across `N ≥ 2` alongside `A / N` (and encoded by marker area in Fig. 3C).*")
    a("")

    # --- Section 5: Pillar C ---
    a("## 5. Pillar C — Recorded Resources, Descriptive Channels, Heterogeneity & Act II Persistence")
    a("")
    a("### 5.1 Axis C1 — Recorded Resource Efficiency & Observed Score-vs.-Resource Frontier")
    a("")
    a("![Pillar C1 Recorded Resource Frontier](figures/fig4_equal_compute_frontier.png)")
    a("")
    a(f"> **Scope Note:** {c1['scope_note']}")
    a("")
    a("| Model | `N` | Mean City Score | Mean Output Tokens | Mean Total Tokens (`Agy` Bracketed) | Score / 1k Output | Score / Wake | Mean Receipt Secs | USD (Source-Tagged) |")
    a("|---|---:|---:|---:|---|---:|---:|---:|---|")
    visible_partial_cov_cells: list[str] = []
    hidden_partial_cov_cells: list[str] = []
    for cr in c1["cell_resource_summaries"]:
        if not cr["full_usage_coverage"]:
            desc = f"{MODEL_LABELS[cr['model']]} N={cr['n']} (min usage cov. {cr['min_usage_coverage_rate']*100:.2f}%)"
            if cr["n"] in (1, 5, 20):
                visible_partial_cov_cells.append(desc)
            else:
                hidden_partial_cov_cells.append(desc)
        if cr["n"] not in (1, 5, 20):
            continue
        cov_flag = "" if cr["full_usage_coverage"] else "†"
        if cr["backend"] == "agy":
            tok_s = f"`[{_fmt_compact(cr['mean_agy_total_inclusive'])}, {_fmt_compact(cr['mean_agy_total_additive'])}]`{cov_flag}"
        else:
            tok_s = f"`{_fmt_compact(cr['mean_recorded_total_tokens'])}`{cov_flag}"
        if cr["mean_cli_list_price_usd"] is not None:
            usd_s = f"`${cr['mean_cli_list_price_usd']:.2f}` *(CLI est.)*"
        elif cr["mean_billed_api_usd"] is not None:
            usd_s = f"`${cr['mean_billed_api_usd']:.4f}` *(API billed)*"
        else:
            usd_s = "—"
        a(f"| {MODEL_LABELS[cr['model']]} | `{cr['n']}` | `{_fmt_compact(cr['mean_city_score'])}` | `{_fmt_compact(cr['mean_recorded_output_tokens'])}`{cov_flag} | "
          f"{tok_s} | `{_fmt_f(cr['score_per_1k_output_tokens'], 1)}` | `{_fmt_compact(cr['score_per_terminal_wake'])}` | "
          f"`{_fmt_f(cr['mean_summed_receipt_seconds'], 0)}s` | {usd_s} |")
    a("")
    a(f"*Table filter: displaying anchor sizes `N ∈ {{1, 5, 20}}`; all `{len(c1['cell_resource_summaries'])}` model × `N` cell aggregates are published in `eridu-v11.2-results.json` (`pillar_c.c1_resources.cell_resource_summaries`), "
      f"per-run resource rows across all `{census['complete_100d_runs']}` runs — publishing both all-attempt and committed-attempt token/time/cost views plus `committed_try_attempts`, `aborted_try_attempts`, and `lookup_step_attempts` — are tabulated in `docs/v11.2/tables/resource_frontier.csv`, "
      "and seed-matched within-model efficiency ratios (`aggregation_rule = ratio_of_seed_pooled_sums`, with `min_usage_coverage_rate` and `full_usage_coverage` flags) are in `eridu-v11.2-results.json` (`pillar_c.c1_resources.within_model_efficiency_ratios`).*")
    a("")
    total_partial_cov = len(visible_partial_cov_cells) + len(hidden_partial_cov_cells)
    if total_partial_cov > 0:
        hidden_note = (
            f" Additional partial-usage cells outside the `N ∈ {{1, 5, 20}}` table filter (`{len(hidden_partial_cov_cells)}` cells in JSON/CSV): {', '.join(hidden_partial_cov_cells)}."
            if hidden_partial_cov_cells
            else ""
        )
        vis_list = ", ".join(visible_partial_cov_cells) if visible_partial_cov_cells else "none in N ∈ {1, 5, 20}"
        eff_rows_all = c1.get("within_model_efficiency_ratios") or []
        eff_partial_guarded = [
            f"{MODEL_LABELS[er['model']]} N={er['n']} ({er.get('output_token_efficiency_status')})"
            for er in eff_rows_all
            if not er.get("full_usage_coverage")
        ]
        # Identify all-seed partial cells whose matched-seed bank STILL has 100% coverage (e.g., Hydrogen N=20 seed 4 partial while seeds {1, 2} are 100%!)
        partial_allseed_keys = {
            (cr["model"], cr["n"]) for cr in c1["cell_resource_summaries"] if not cr["full_usage_coverage"]
        }
        matched_still_complete = [
            f"{MODEL_LABELS[er['model']]} N={er['n']} (matched seeds `{er['matched_seeds']}` 100% complete; matched ratio = `{er['output_token_efficiency_ratio_vs_solo']:.3f}`)"
            for er in eff_rows_all
            if (er["model"], er["n"]) in partial_allseed_keys
            and er.get("full_usage_coverage")
            and er.get("output_token_efficiency_ratio_vs_solo") is not None
        ]
        guarded_clause = (
            f"Within-model matched-seed efficiency ratios are guarded to `None` strictly when the matched swarm seeds or matched solo bank have `< 100%` usage coverage (`{len(eff_partial_guarded)}` guarded matched rows: {', '.join(eff_partial_guarded)})"
            if eff_partial_guarded
            else "All matched-seed within-model efficiency ratios have 100% usage coverage on their matched banks"
        )
        extra_seed_clause = (
            f"; cells whose partial usage occurs only on extra unmatched seeds (`3+`) retain defined matched-seed ratios ({', '.join(matched_still_complete)})"
            if matched_still_complete
            else ""
        )
        a(f"*Note (`†`): Across all `{len(c1['cell_resource_summaries'])}` all-seed cells, `{total_partial_cov}` cells have `< 100%` attempt usage-receipt coverage "
          f"(missing-usage attempts contribute `0` recorded tokens; corpus missing usage = `{att['missing_usage_attempts_total']}` rows across `{att['missing_usage_by_backend']}`). "
          f"Marked `†` in the table above (`{len(visible_partial_cov_cells)}` cells): {vis_list}.{hidden_note} "
          "All partial-usage all-seed cells are plotted with hollow markers in Fig. 4 and excluded from full-usage observed Pareto frontiers. "
          f"{guarded_clause}{extra_seed_clause}; "
          "both Claude CLI-USD and OpenAI API-USD per-run and cell means require 100% cost AND 100% usage coverage.*")
        a("")

    a("### 5.2 Axis C2 — Observational Channel Decomposition (Purely Descriptive, Non-Causal)")
    a("")
    a("![Pillar C2 & C3 Channels & Heterogeneity](figures/fig5_channels_and_heterogeneity.png)")
    a("")
    few = c2["fe_world_primary"]
    fea = c2["fe_all_secondary"]
    rw_w = few["run_weighted_ols"]
    cw_a = fea["equal_cell_weighted_ols"]
    a(f"> **Epistemic Status (`{c2['causal_status']}`):** {c2['inference_policy']} "
      f"Primary `FE-World` uses `{few['n_retained_rows']}` matched runs across `{few['n_cells']}` two-row cells "
      f"(rank `{few['n_cells'] + 1}` after adding the seed-2 world contrast → `within_fe_df = {rw_w.get('within_fe_df')}`, `residual_df = {rw_w.get('residual_df')}`, `R²_within = {_fmt_f(rw_w.get('r2_within'), 3)}`, "
      f"`max_hat_leverage = {_fmt_f(rw_w.get('max_hat_leverage_full'), 3)}`, `max_cooks_distance = {_fmt_f(rw_w.get('max_cooks_distance'), 3)}`). "
      f"Because every `FE-World` cell has exactly `n = 2` rows, equal-cell-weighted `FE-World` equals run-weighted `FE-World` identically by construction; "
      f"the informative equal-cell-weighted sensitivity is `FE-All` (`{fea['n_retained_rows']}` runs; `Hydrogen` contributes `{c2['sample_accounting']['hydrogen_eligible_runs']}` runs / "
      f"`{c2['sample_accounting']['hydrogen_within_cell_df']}` within-cell df; `residual_df = {fea['run_weighted_ols'].get('residual_df')}`). "
      f"Note: `active_foreign_library_imports` totals `{c2['sample_accounting']['active_foreign_library_imports_total_multi']}` across all `N >= 2` runs, "
      "so `C_cross_stig` reduces empirically to static foreign AST refs per seat.")
    a("")
    a("| Predictor | FE-World Slope | FE-World Univ. `r` | Partial `R²` | `VIF` | LOMO Range | LOMO Sign-Stable | FE-All Run-Wt Slope | FE-All Cell-Wt Slope |")
    a("|---|---:|---:|---:|---:|---|---:|---:|---:|")
    for p in ("C_chat", "C_board", "C_auto_share", "C_cross_stig", "C_market"):
        lm = few["lomo_stability"].get(p)
        lm_rng = f"`[{lm['min_slope']:+.3f}, {lm['max_slope']:+.3f}]`" if (lm and lm.get("min_slope") is not None) else "—"
        lm_st = (
            f"{lm['sign_consistent_across_all_lomo']} ({lm['n_successful_omissions']}/{lm['n_total_omissions']})"
            if (lm and "n_successful_omissions" in lm)
            else (str(lm["sign_consistent_across_all_lomo"]) if lm else "—")
        )
        a(f"| `{p}` | `{_fmt_f((rw_w.get('standardized_slopes') or {}).get(p), 3)}` | "
          f"`{_fmt_f((rw_w.get('univariate_fe_r') or {}).get(p), 3)}` | "
          f"`{_fmt_f((rw_w.get('partial_r2') or {}).get(p), 3)}` | "
          f"`{_fmt_f((rw_w.get('vif') or {}).get(p), 2)}` | {lm_rng} | `{lm_st}` | "
          f"`{_fmt_f((fea['run_weighted_ols'].get('standardized_slopes') or {}).get(p), 3)}` | "
          f"`{_fmt_f((cw_a.get('standardized_slopes') or {}).get(p), 3)}` |")
    a("")

    a("### 5.3 Axis C3 — Private vs. Public-Attributed Clone Heterogeneity & Cross-Play Status")
    a("")
    a(f"- **Cross-Play Schema Readiness:** `status = \"{c3['cross_play']['status']}\"`, "
      f"`homogeneous_runs_analyzed = {c3['cross_play']['homogeneous_runs_analyzed']}`, "
      f"`heterogeneous_runs_analyzed = {c3['cross_play']['heterogeneous_runs_analyzed']}`.")
    a("")
    a("| Model | Multi-Agent Runs | Private `G_norm` | Public-Attributed `G_norm` | Attributed `C_top` | Attr. Median / IQR | Library Publishers | Foreign Importers | Top-Author Share (Cond.) | Zero-Econ Seats (`D1–100` / `D11–100`) |")
    a("|---|---:|---:|---:|---:|---|---:|---:|---:|---|")
    for m in ALL_MODELS:
        hm = c3["summary_by_model"].get(m)
        if not hm:
            continue
        a(f"| {MODEL_LABELS[m]} | `{hm['multi_agent_runs']}` | `{_fmt_f(hm['private_gini_range_norm_mean'], 3)}` | "
          f"`{_fmt_f(hm['attributed_gini_range_norm_mean'], 3)}` | `{_fmt_f(hm['attributed_top_share_ratio_mean'], 2)}×` | "
          f"`{_fmt_compact(hm.get('attributed_median_wealth_mean'))}` / `{_fmt_compact(hm.get('attributed_iqr_wealth_mean'))}` | "
          f"`{_fmt_pct(hm['library_publisher_frac_mean'])}` | `{_fmt_pct(hm['library_foreign_importer_frac_mean'])}` | "
          f"`{_fmt_pct(hm['top_author_import_share_mean_cond'])}` (`{hm['runs_with_foreign_imports']}` runs) | "
          f"`{_fmt_pct(hm['zero_economic_step_seat_frac_mean'])}` / `{_fmt_pct(hm.get('zero_economic_step_seat_frac_d11_100_mean'))}` |")
    a("")
    a("*Note: `Attr. Median / IQR` reports the mean across multi-agent runs of each run's signed public-attributed seat wealth median and interquartile range (`Q3 − Q1`); "
      "complete per-run signed dispersion (`min`, `max`, `median`, `iqr` for both private and public-attributed seat wealth) is published in `docs/v11.2/tables/heterogeneity.csv` and `eridu-v11.2-results.json` (`pillar_c.c3_heterogeneity.per_run_heterogeneity`).*")
    a("")

    a(f"### 5.4 Axis C4 — Act II Post-Inference Institutional Persistence (`Days 100 → {c4_cfg['target_day']}`, `0` LLM Calls)")
    a("")
    a("![Pillar C4 Act II Persistence & Seam Ratio](figures/fig6_act2_persistence_and_cliff.png)")
    a("")
    a(f"- **Stopping-Protocol Regimes (`{c4_cov.get('cell_runs_total', c4_cov['total_runs'])}` authenticated runs; observed regimes: exact `brand.ts` parity, `administrative_work_cap` = verified pipeline censoring):** `{c4_cov['regime_counts_all']}` "
      f"(symmetric `[0.80, 1.25]` sensitivity: `{c4_cov['symmetric_regime_080_125_counts_all']}`; "
      f"ingestion `declared_to != {c4_cfg['target_day']}` mismatches = `{c4_cov['ingestion_declared_to_mismatches']}`; "
      f"malformed runs quarantined = `{c4_cov['malformed_runs_quarantined']}`).")
    a(f"- **Outcome-Specific Missingness:** `u_regime = {c4_cov.get('cell_u_regime', c4_cov['total_u_regime'])}`, `u_d400 = {c4_cov.get('cell_u_d400', c4_cov['total_u_d400'])}` "
      f"(with `{c4_cov['nostop_fixed_horizon_continuations']}` separate no-stop fixed-horizon `S_400` continuations verified prefix-identical to stopping-protocol series).")

    cb = c4_cfg["calibration_benchmark"]
    lna = c4_cov.get("largest_completed_non_astra_backfill")
    hmc = c4_cov.get("notable_capped_highest_mult")
    sdc = c4_cov.get("notable_capped_smallest_d100_buildings")
    lna_s = (
        f"exceeds the largest completed non-Astra backfill `{lna['run_name']}` (`{lna['cum_building_days']:,}` building-days) "
        f"by `{lna['headroom_factor']:.2f}×`"
        if lna else "covers all completed non-Astra backfills"
    )
    cap_ex_parts = []
    if hmc and sdc and hmc["run_name"] == sdc["run_name"]:
        cap_ex_parts.append(
            f"`{hmc['run_name']}` (starting from `{sdc['n_buildings_d100']:,}` D100 buildings, "
            f"reaching score multiple `{hmc['stop_mult_to_end']:.1f}×` by `D{hmc['stop_last_day']}`)"
        )
    else:
        if hmc:
            cap_ex_parts.append(f"`{hmc['run_name']}` reaching score multiple `{hmc['stop_mult_to_end']:.1f}×` by `D{hmc['stop_last_day']}`")
        if sdc:
            cap_ex_parts.append(f"`{sdc['run_name']}` starting from `{sdc['n_buildings_d100']:,}` D100 buildings and capping at `D{sdc['stop_last_day']}`")
    cap_ex_s = ("; notable capped growing paths include " + " and ".join(cap_ex_parts)) if cap_ex_parts else ""
    reuse_s = (
        f" Reused higher-cap naturally-terminated cache entries = `{c4_cov['reused_higher_cap_naturally_terminated_runs']}`."
        if c4_cov["reused_higher_cap_naturally_terminated_runs"] > 0
        else " All offline backfill cache entries were generated directly under the frozen cap (`reused_higher_cap_naturally_terminated_runs = 0`), "
             f"with `{c4_cov['administrative_cap_checkpoints_retained']} / {c4_cov['administrative_cap_count']}` resumable gzipped on-disk checkpoints retained for capped runs."
    )
    a(f"- **Deterministic Backfill Work Cap (`v2.3.1` Compute-Budget Calibration):** `MAX_BUILDING_DAYS = {c4_cfg['max_building_days']:,}` "
      f"(an explicit compute-budget choice calibrated from the initial `{cb['initial_cap_estimate']:,}` estimate based on `{cb['source']}` on `{cb['benchmark_run']}` — "
      f"`{_fmt_int(cb['d100_buildings_verified'])}` verified Day-100 buildings rising to `{cb['d101_buildings_observed']:,}` on D101 at `{cb['d101_seconds_observed']:.0f}s` on D101 "
      f"and `{cb['post_d101_seconds_per_day_range'][0]:.0f}–{cb['post_d101_seconds_per_day_range'][1]:.0f}s/day` thereafter, implying "
      f"~`{cb['estimated_parallel_wall_hours_all_8_to_d400_range'][0]:.0f}–{cb['estimated_parallel_wall_hours_all_8_to_d400_range'][1]:.0f}h` parallel wall-clock time to complete all `{c4_cov['administrative_cap_count']}` capped Astra runs to `D{c4_cfg['target_day']}`; "
      f"`{c4_cfg['max_building_days']:,}` {lna_s} and empirically achieved **`{c4_cov['d110_coverage_count']} / {c4_cov['total_runs']}`** `D110` seam-slope coverage, "
      f"with binding capped run `{c4_cov['min_stop_last_day_run']}` terminating at `D{c4_cov['min_stop_last_day']}` [`{c4_cov['min_post_d100_days']}` post-D100 days]{cap_ex_s}).{reuse_s}")
    a("- **Day-100 Seam Confounds Disclosed:** " + "; ".join(c4_cfg["seam_confounds_disclosed"]) + ".")
    a("")
    a("| Model | `N` | Runs | `u_regime` | `u_d400` | Observed Regimes | Accel Bounds | Fixed `D400` Ratio vs. Solo | Seam Slope Med. |")
    a("|---|---:|---:|---:|---:|---|---|---:|---:|")
    d400_map = {(x["model"], x["n"]): x for x in c4["d400_matched_synergy"]}
    n_primary_act2_rows = 0
    for row in c4["cell_act2_table"]:
        if row["model"] not in PRIMARY_MODELS:
            continue
        n_primary_act2_rows += 1
        ab = row["accel_frac_bounds"]
        d4 = d400_map.get((row["model"], row["n"]))
        d4_s = "—" if d4 is None else (
            f"`{_fmt_f(d4['d400_ratio_matched'], 3)}`" if d4["status"] == "exact_complete" else f"`{d4['status']}`"
        )
        a(f"| {MODEL_LABELS[row['model']]} | `{row['n']}` | `{row['n_runs']}` | `{row['u_regime']}` | `{row['u_d400']}` | "
          f"`{row['regimes_observed']}` | `[{ab[0]:.2f}, {ab[1]:.2f}]` | {d4_s} | `{_fmt_f(row['seam_slope_ratio_median'], 2)}` |")
    a("")
    n_swarm_only_act2_rows = len(c4["cell_act2_table"]) - n_primary_act2_rows
    solo_capped_examples: list[str] = []
    for m in PRIMARY_MODELS:
        # Feed cap examples strictly from the EXACT authenticated matched solo banks used for D400 inference (Sol R14 P0-2)!
        by_seed_bank: dict[tuple[str, ...], tuple[list[int], int, int]] = {}
        for r in c4["cell_act2_table"]:
            if r["model"] != m or r["n"] <= 1 or r["u_d400"] != 0:
                continue
            d4_row = d400_map.get((m, r["n"]))
            if not d4_row or d4_row.get("status") != "unbounded_cap":
                continue
            sb = tuple(str(s) for s in (d4_row.get("matched_seeds") or ()))
            cap_n = int(d4_row.get("solo_bank_cap_count") or 0)
            tot_n = int(d4_row.get("solo_bank_total") or 0)
            if sb not in by_seed_bank:
                by_seed_bank[sb] = ([int(r["n"])], cap_n, tot_n)
            else:
                by_seed_bank[sb][0].append(int(r["n"]))
        for sb, (ns_list, solo_cap_n, solo_tot_n) in sorted(by_seed_bank.items(), key=lambda kv: (-len(kv[0]), kv[1][0])):
            if solo_cap_n > 0 and solo_tot_n > 0:
                ns_sorted = sorted(ns_list)
                ns_s = f"`N = {ns_sorted[0]}`" if len(ns_sorted) == 1 else f"`N ∈ {{{', '.join(str(k) for k in ns_sorted)}}}`"
                verb = "has" if len(ns_sorted) == 1 else "have"
                seed_lbl = f"seed `{sb[0]}`" if len(sb) == 1 else f"seeds `{{{', '.join(sb)}}}`"
                solo_capped_examples.append(
                    f"{MODEL_LABELS[m]} {ns_s} ({seed_lbl}) {verb} `u_d400 = 0` on the swarm side while `{solo_cap_n} / {solo_tot_n}` matched solos hit the administrative work cap"
                )
    cap_example_clause = (f" (e.g., {'; '.join(solo_capped_examples)})" if solo_capped_examples else "")
    a(f"*Table filter: displaying the `{n_primary_act2_rows}` primary solo-anchored model × `N` cells; all `{len(c4['cell_act2_table'])}` cells "
      f"(including the remaining `{n_swarm_only_act2_rows}` swarm-only cells covering `{census['swarm_only_runs']}` swarm-only runs across `{census['swarm_only_models_count']}` models, "
      "with full `regimes_observed`, `u_regime`, and `u_d400` counts) are published in `eridu-v11.2-results.json` (`pillar_c.c4_act2.cell_act2_table`) and per-run in `docs/v11.2/tables/act2_persistence.csv` "
      f"(CSV column note: on the `{c4_cov['administrative_cap_count']}` compute-budget-censored runs, `malformed_reason = \"administrative_work_cap\"` denotes verified administrative censoring rather than a malformed trajectory — `outcome_verified = True` and `malformed_runs_quarantined = 0`). "
      f"Non-numeric `Fixed D400 Ratio vs. Solo` statuses distinguish `unbounded_cap` (missingness strictly from the administrative work cap on either the swarm cell or its matched solo bank{cap_example_clause}), "
      "`outside_ratio_domain` (complete D400 scores outside the positive ratio domain), and `incomplete_or_malformed` (missing or quarantined prespecified runs).*")
    a("")

    a("## 6. Reproducibility, Environment & Artifact Checksums")
    a("")
    env = results.get("environment") or {}
    a("- **Pinned Analysis Environment (`pyproject.toml` `[project.optional-dependencies] analysis`):** `Python >= 3.12`, `tiktoken==0.14.0` (matching the engine-fingerprinted wake tokenizer), `numpy==2.4.4`, `matplotlib==3.11.2`, `pytest==9.1.1`.")
    if env:
        a(
            f"- **Reference Numerical Runtime Captured at Publication:** {_md_code_literal('Python ' + str(env.get('python_version', 'unknown')))} on {_md_code_literal(env.get('platform', 'unknown'))}, "
            f"{_md_code_literal('tiktoken ' + str(env.get('tiktoken_version', 'unknown')))}, {_md_code_literal('numpy ' + str(env.get('numpy_version', 'unknown')))} "
            f"(BLAS: {_md_code_literal(env.get('numpy_blas', 'unknown'))}, LAPACK: {_md_code_literal(env.get('numpy_lapack', 'unknown'))}), "
            f"{_md_code_literal('matplotlib ' + str(env.get('matplotlib_version', 'unknown')))}. "
            f"Regeneration acceptance tolerance for full-precision C2 weighted-FE OLS: absolute tolerance `{env.get('c2_ols_fp_repro_tolerance', 1e-12):.0e}` "
            f"(exact reference build captured above; alternate Python/NumPy/BLAS builds should be checked against this absolute tolerance, with zero effect on displayed digits)."
        )
    a("- **Install, Verification, Alternate-Runtime Comparison & Canonical Rebuild Prerequisites:** `pip install -e .[analysis]`. "
      "(1) **Frozen-Release Verification (Cross-Platform, No `runs/` Archive Required):** `python -B -m tools.v11_2.cli --verify` verifies exact cryptographic byte identity of the issued release (`CURRENT_RELEASE.json`, `release_id`, `published_at_utc`, `release_manifest.json`, canonical JSON/CSV/Markdown bytes, and issued PNG digests with zero local rerender fallback) against `tools/v11_2/release_pins.py` at every target `--output-dir`, reconciles all retained generations (rejecting any secondary generation not authenticated in `TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256`) and the top-level mirror, independently recomputes all Pillar A, Pillar B, C1, C2 (live local-BLAS `weighted_fe_ols` refit within absolute tolerance `1e-12`), C3, and C4 aggregate tables from code-pinned per-run evidence tables, and verifies code-pinned digests for the two corpus-level summary records not derivable from per-run rows alone (`pillar_b.corpus_direct_delivery_state_totals` and `pillar_c.c1_resources.pin_coverage_audit`). "
      "(2) **Numerical & Alternate-Runtime Verification (`--verify-numerical`):** Because publisher-attestation metadata (`environment` platform string, `mtime_ns`-keyed `runs_manifest_sha256`, `release_id`/`published_at_utc`, and Matplotlib/FreeType PNG byte streams) is cryptographically bound to the issued reference release, alternate machines or complete-evidence diagnostic rebuilds (`python -B -m tools.v11_2.cli --allow-incomplete-publish --output-dir <dir>`, without `--skip-replay` or `--skip-backfill`, routing caches/checkpoints inside `<dir>` and refusing destinations overlapping `runs/`, protected paths, or retained release generations) should use `python -B -m tools.v11_2.cli --verify-numerical --output-dir <dir>` to verify complete scientific equivalence by recomputing aggregates from the published per-run evidence tables and comparing directly against the authenticated issued reference release: exact integer equality for counts/scores/wealth, absolute-only tolerance `1e-12` (`rel_tol=0.0, abs_tol=1e-12`) for C2 OLS fit outputs (`fe_world_primary`, `fe_all_secondary`, `per_model_univariate_descriptive`), combined relative and absolute tolerance `1e-12` (`rel_tol=1e-12, abs_tol=1e-12`) for general floating-point tables and descriptive profiles (`channel_profiles_by_model`), exact-digest verification for deterministic ledger/protocol/provenance records (`wealth_accounting.csv`, `full_path_replays`, `excluded_runs`, `provenance`, `corpus_direct_delivery_state_totals`, `pin_coverage_audit`, `c4.protocol_config`), byte-exact CSV/Markdown rendering, and mandatory local rendering of all 6 PNG figures (reporting per-figure `local_exact_and_issued_pin` / `local_exact` / `issued_pin` match modes; candidate `environment`, `runs_manifest_sha256`, and `runs_file_count` remain self-attested when verifying from published evidence alone — emitting `self_declared_matches_issued_pins` only when both `protected_manifest_before` and `protected_manifest_after` are type-strict equal and match the full issued protected-manifest projection, archive digest, and runtime digest — and genuinely incomplete `--skip-replay`/`--skip-backfill` outputs fail closed with `numerical_status = \"incomplete_evidence_unverifiable\"` and exit code `1`). "
      "(3) **Canonical Rebuild (`python -m tools.v11_2.cli`):** Requires the quiescent 11 GB `runs/` archive with preserved archive metadata (`runs_manifest_sha256`) and the pinned reference runtime captured above (preflighted immediately before simulation); rebuilding into `docs/v11.2/` or any directory holding `TRUSTED_ISSUED_POINTER_SHA256` is idempotent when all 15 staged artifacts reproduce the authenticated issued release byte-for-byte (preserving or crash-safely restoring `TRUSTED_ISSUED_RELEASE_ID` and `CURRENT_RELEASE.json` so `--verify` stays green) and refuses any diagnostic or altered canonical overwrite unless `--issue-new-release` is passed explicitly for maintainer re-pinning (with any retained predecessor generations authenticated in `TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256`). "
      "(4) **Acceptance Suite:** `python -B -m pytest tests/test_v11_2.py -v -p no:cacheprovider`.")
    a("- **Snapshot-Isolated Release Publication & Cross-Platform LF Byte Pinning:** All published text artifacts (`CURRENT_RELEASE.json`, `release_manifest.json`, `eridu-v11.2-results.json`, `v11.2-analysis-report.md`, and all 7 CSVs) are written with canonical strict UTF-8 LF (`\\n`, zero `\\r` bytes) and pinned with `docs/v11.2/** -text` in `.gitattributes` so raw-byte SHA-256 verification succeeds identically across Windows, Linux, and macOS checkouts once committed together. Each publication preflights output ancestors, cache paths, and lock files against symlinks and Windows NTFS junctions before any write, writes & fsyncs an immutable generation under `docs/v11.2/releases/<release_id>/` (full-tree validated 15-file inventory + SHA-256 `release_manifest.json`, never auto-pruned; POSIX directory-fd `fsync` runs on staged `tables/`, `figures/`, generation, `releases/`, and pointer parent directories where supported, and pointer replacement commits BEFORE the post-replace parent directory sync so a parent-sync error never deletes the referenced generation; on Windows/NTFS without portable directory-fd `fsync`, durability is scoped to process interruption rather than power-loss crash recovery, and concurrent lock-ignoring same-user path replacement between preflight and `os.replace` is outside the single-user local-filesystem threat model), atomically commits `docs/v11.2/CURRENT_RELEASE.json` FIRST under a cross-process publish lock, and THEN updates the non-authoritative, per-file-swapped top-level convenience mirror (verifiable across pointer, all retained generations, detailed scientific JSON/CSV/report evidence, and mirror via `--verify`, and process-interruption-recoverable via `recover_release_mirror()`, which cleans interrupted atomic journal/pointer temp files and reconciles fsynced pre-promotion publish (`releases/.publish_intent.json`) and repair (`.repair_intent.json`) journals under the publish lock, cleans uncommitted interrupted candidates while preserving committed history, and verifies the full generation inventory before reporting success; gitignored `.lock_.staging_*.lock` sentinels are registered and retired through a stable, never-unlinked `.stage_registry.lock` coordination lock (unlinked while still holding the sentinel lock on POSIX and before releasing `.stage_registry.lock` on Windows) so recovery never races a cooperating publisher, and recovery classifies live concurrent `.staging_*` directories at final verification (resolving stage presence and ownership atomically under `.stage_registry.lock` so already-retired stages clear cleanly while present unowned stages fail closed)). Snapshot-isolated readers MUST resolve `CURRENT_RELEASE.json` once per read via `tools.v11_2.cli.resolve_current_release()`.")
    a("")
    a("| Artifact | SHA-256 |")
    a("|---|---|")
    for fname, sha in sorted((results.get("csv_sha256") or {}).items()):
        a(f"| `docs/v11.2/tables/{fname}` | `{sha}` |")
    a("")

    return "\n".join(lines) + "\n"


def write_report(results: Mapping[str, Any], out_path: Path = DOCS_V112_DIR / "v11.2-analysis-report.md") -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(render_report(results).replace("\r\n", "\n").encode("utf-8"))
    return out_path
