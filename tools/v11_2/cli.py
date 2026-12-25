"""CLI entrypoint for ERiDU v11.2 Pillar A / B / C Analysis Suite.

Usage:
    python -m tools.v11_2.cli [--rebuild-cache] [--skip-replay] [--skip-backfill]
"""

from __future__ import annotations

import argparse
import contextlib
import csv
import errno
import hashlib
import inspect
import io
import json
import math
import os
import platform
import re
import shutil
import stat
import statistics
import struct
import sys
import tempfile
import threading
import time
import uuid
import zlib
from collections import Counter, defaultdict
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path
from typing import Any, Mapping, Sequence

from . import (
    ACT2_CACHE_PROTOCOL_VERSION,
    ALL_MODELS,
    CANONICAL_RULES_SHA256,
    CHECKPOINTS_DIR,
    DOCS_V112_DIR,
    FIGURES_DIR,
    MAX_BUILDING_DAYS,
    PRESPECIFIED_PRIMARY_SINGLETON_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS,
    PRIMARY_MODELS,
    REPO_ROOT,
    RUNS_DIR,
    SUBSTRATE_V11_1,
    SWARM_ONLY_MODELS,
    SWARM_SIZES,
    TABLES_DIR,
    VERSION,
)
from .act2 import (
    BACKFILL_CACHE_PATH,
    NOSTOP_CACHE_PATH,
    TRUSTED_EXTEND_PY_SHA256,
    TRUSTED_MACHINE_ONLY_SHA256,
    _safe_js_round_3dp,
    aggregate_act2_summaries,
    compute_c4_act2,
    derive_completed_d400_metrics,
)
from .telemetry_manifest import FROZEN_CORPUS_RUN_NAMES, FROZEN_EXCLUDED_RUNS
from .controls import (
    CONTROLS_CACHE_PATH,
    CONTROLS_DESCRIPTION,
    FROZEN_CONTROL_SEEDS,
    _is_control_record_valid,
    run_control_sweep,
)
from .controls_manifest import TRUSTED_BOTS_PY_SHA256
from .figures import generate_all_figures, render_single_figure
from .pillar_a import compute_pillar_a
from .pillar_b import PILLAR_B_EPISTEMIC_NOTE, aggregate_pillar_b_summaries, compute_pillar_b
from .pillar_c import (
    C2_CAUSAL_STATUS,
    C2_INFERENCE_POLICY,
    aggregate_c1_summaries,
    aggregate_c2_summaries,
    aggregate_c3_summaries,
    build_c1_scope_note,
    compute_c1_resources,
    compute_c2_channels,
    compute_c3_heterogeneity,
)
from .provenance import (
    CACHE_PATH,
    PROVENANCE_EQUIVALENCE_STATEMENT,
    acquire_file_lock,
    atomic_write_text,
    capture_protected_manifest,
    load_corpus_telemetry,
    replay_run_through_runner_path,
)
from .release_pins import (
    TRUSTED_ACT2_PER_RUN_BY_NAME,
    TRUSTED_AUX_ENGINE_CRLF_SHA256,
    TRUSTED_C1_CORPUS_AUDIT_SHA256,
    TRUSTED_C1_PER_RUN_BY_NAME,
    TRUSTED_C1_PIN_COVERAGE_AUDIT_SHA256,
    TRUSTED_C1_SHA256,
    TRUSTED_C2_PER_RUN_BY_NAME,
    TRUSTED_C2_SHA256,
    TRUSTED_C3_PER_RUN_BY_NAME,
    TRUSTED_C3_SHA256,
    TRUSTED_C4_AGGREGATES_SHA256,
    TRUSTED_C4_PROTOCOL_CONFIG_SHA256,
    TRUSTED_CANONICAL_FIGURE_SHA256,
    TRUSTED_CONTROLS_BY_SIZE_SHA256,
    TRUSTED_CORPUS_JSON_CRLF_SHA256,
    TRUSTED_ENVIRONMENT_SHA256,
    TRUSTED_ERIDU_SOURCES_CRLF_SHA256,
    TRUSTED_EXCLUDED_RUNS_SHA256,
    TRUSTED_ISSUED_MANIFEST_SHA256,
    TRUSTED_ISSUED_POINTER_SHA256,
    TRUSTED_ISSUED_PUBLISHED_AT_UTC,
    TRUSTED_ISSUED_RELEASE_ID,
    TRUSTED_ISSUED_REPORT_MD_SHA256,
    TRUSTED_ISSUED_RESULTS_JSON_SHA256,
    TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256,
    TRUSTED_PILLAR_A_SHA256,
    TRUSTED_PILLAR_B_DIRECT_DELIVERY_TOTALS_SHA256,
    TRUSTED_PILLAR_B_PER_RUN_BY_NAME,
    TRUSTED_PILLAR_B_SHA256,
    TRUSTED_PROTECTED_MANIFEST_SHA256,
    TRUSTED_PROVENANCE_CANONICAL_SHA256,
    TRUSTED_REPLAYS_SHA256,
    TRUSTED_RUNS_MANIFEST_SHA256,
    TRUSTED_RUNS_MASTER_SHA256,
    TRUSTED_WEALTH_ACCOUNTING_SHA256,
    canonical_act2_per_run_sha256,
    canonical_c4_aggregates_sha256,
    canonical_protected_manifest_sha256,
    canonical_provenance_sha256,
    canonical_record_sha256,
)
from .report import render_report, write_report
from .stats_util import coasean_hurdle_multiplier, is_finite_number, safe_ratio


RUNS_MASTER_FIELDS: tuple[str, ...] = (
    "run_name", "model", "cohort_group", "backend", "n", "seed", "rules_cohort", "completion_date_utc",
    "score", "per_agent", "wealth", "n_buildings_d100", "committed_failed_wakes", "aborted_tries", "pin_mismatch_count",
)
WEALTH_ACCOUNTING_FIELDS: tuple[str, ...] = (
    "run_name", "model", "n", "seed", "score", "net_production_value_added", "house_tax_revenue",
    "regular_house_tax", "great_house_private_tax", "house_consumption_cost", "great_house_consumption",
    "building_upkeep_cost", "net_trader_arbitrage", "sea_trader_arbitrage", "tavern_arbitrage",
    "pilgrims_arbitrage", "net_commission_surplus", "net_capital_and_civic_valuation",
    "public_monument_civic_premium", "great_house_bv_premium", "gross_building_investment",
    "demolition_refunds", "gross_give_volume", "gross_take_volume", "great_house_count",
    "watchtower_count", "ex_order_uncompounded_score", "ex_order_wealth_scaled_score",
    "ex_great_house_score", "city_residual", "max_seat_residual", "max_project_escrow_residual",
    "inter_agent_transfers_net", "trader_reconciliation_diff", "castle_valuation_delta",
)
WEALTH_BUCKET_CSV_COLS: tuple[str, ...] = (
    "net_production_value_added", "house_tax_revenue", "house_consumption_cost",
    "building_upkeep_cost", "net_trader_arbitrage", "net_commission_surplus",
    "net_capital_and_civic_valuation",
)


def _format_csv_bytes(fieldnames: Sequence[str], rows: Sequence[Mapping[str, Any]]) -> bytes:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore", lineterminator="\n")
    w.writeheader()
    for row in rows:
        w.writerow({k: ("" if row.get(k) is None else row.get(k)) for k in fieldnames})
    return buf.getvalue().encode("utf-8")


def _write_csv(path: Path, fieldnames: Sequence[str], rows: Sequence[Mapping[str, Any]]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = _format_csv_bytes(fieldnames, rows)
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


def _render_results_derived_csvs(results: Mapping[str, Any]) -> dict[str, bytes]:
    """Deterministically render the 5 results-JSON-derived CSV tables to canonical LF UTF-8 bytes."""
    pa = results["pillar_a"]
    c1 = results["pillar_c"]["c1_resources"]
    c2 = results["pillar_c"]["c2_channels"]
    c3 = results["pillar_c"]["c3_heterogeneity"]
    c4 = results["pillar_c"]["c4_act2"]
    return {
        "scaling_synergy.csv": _format_csv_bytes(
            ["model", "n", "is_singleton_seed1_only", "n_swarm_matched", "n_swarm_all",
             "raw_ratio", "raw_shortfall", "solo_cond_ci_low", "solo_cond_ci_high", "ci_type",
             "seed1_ratio", "seed2_ratio", "all_seed_ratio", "bot_pooled_2s_ratio", "bot_per_world_mean",
             "ex_order_uncomp_ratio", "ex_order_wscaled_ratio", "ex_great_house_ratio",
             "geo_port_ratio", "geo_port_mode", "geo_port_eval_method",
             "geo_port_plugin_bias_adj", "geo_naive_ratio"],
            [
                {
                    "model": c["model"], "n": c["n"], "is_singleton_seed1_only": c["is_singleton_seed1_only"],
                    "n_swarm_matched": c["n_swarm_matched"], "n_swarm_all": c["n_swarm_all"],
                    "raw_ratio": c["raw_matched_primary"]["ratio"],
                    "raw_shortfall": c["raw_matched_primary"]["shortfall"],
                    "solo_cond_ci_low": c["raw_matched_primary"]["ci_low"],
                    "solo_cond_ci_high": c["raw_matched_primary"]["ci_high"],
                    "ci_type": c["raw_matched_primary"]["ci_type"],
                    "seed1_ratio": (c["raw_matched_primary"]["per_seed_ratios"] or {}).get("1"),
                    "seed2_ratio": (c["raw_matched_primary"]["per_seed_ratios"] or {}).get("2"),
                    "all_seed_ratio": c["all_seed_arithmetic_sensitivity"]["ratio_vs_matched_solo"],
                    "bot_pooled_2s_ratio": c["bot_referenced_steward_castle"]["ratio_pooled_two_seed"],
                    "bot_per_world_mean": c["bot_referenced_steward_castle"]["per_world_mean"],
                    "ex_order_uncomp_ratio": c["ex_order_scenarios"]["uncompounded"]["ratio"],
                    "ex_order_wscaled_ratio": c["ex_order_scenarios"]["wealth_scaled"]["ratio"],
                    "ex_great_house_ratio": c["ex_great_house_scenario"]["ratio"],
                    "geo_port_ratio": c["geometric_portfolio"]["sigma_geo_port"],
                    "geo_port_mode": c["geometric_portfolio"].get("comparator_mode"),
                    "geo_port_eval_method": c["geometric_portfolio"].get("evaluation_method"),
                    "geo_port_plugin_bias_adj": c["geometric_portfolio"].get("bias_adjusted_sigma_geo_port_plugin"),
                    "geo_naive_ratio": c["geometric_portfolio"]["sigma_geo_naive"],
                }
                for c in (pa["two_world_matched_cells"] + pa["singleton_matched_rows"])
            ],
        ),
        "resource_frontier.csv": _format_csv_bytes(
            ["run_name", "model", "backend", "n", "seed", "score", "attempt_rows_total",
             "recorded_dispatch_attempts", "proved_ok_calls", "locally_blocked_unlaunched",
             "interrupted_placeholders", "committed_try_attempts", "aborted_try_attempts",
             "terminal_wake_attempts", "lookup_step_attempts", "usage_coverage_rate",
             "cost_coverage_rate", "token_convention_status", "recorded_input_tokens_all",
             "recorded_output_tokens_all", "recorded_thinking_tokens_all", "recorded_reasoning_tokens_all",
             "recorded_total_tokens_all", "agy_total_tokens_inclusive_all", "agy_total_tokens_additive_all",
             "summed_receipt_seconds_all", "cli_list_price_estimate_usd_all", "billed_api_cost_usd_all",
             "recorded_input_tokens_committed", "recorded_output_tokens_committed",
             "recorded_total_tokens_committed", "agy_total_tokens_inclusive_committed",
             "agy_total_tokens_additive_committed", "summed_receipt_seconds_committed",
             "cli_list_price_estimate_usd_committed", "billed_api_cost_usd_committed",
             "score_per_1k_output_tokens", "score_per_terminal_wake", "score_per_receipt_second"],
            c1["per_run_resources"],
        ),
        "channel_diagnostics.csv": _format_csv_bytes(
            ["run_name", "model", "n", "seed", "per_agent", "z_log_per_agent",
             "C_chat", "C_board", "C_auto_share", "C_cross_stig", "C_market",
             "direct_msgs_per_seat", "posts_plus_broadcasts_per_seat",
             "active_foreign_imports_per_seat", "cumulative_library_imports_per_seat",
             "static_foreign_ast_refs_per_seat", "gross_take_volume_per_seat",
             "gross_give_volume_per_seat", "productive_sleep_frac"],
            c2["per_run_channels"],
        ),
        "heterogeneity.csv": _format_csv_bytes(
            ["run_name", "model", "n", "seed", "private_gini_raw", "private_gini_range_norm",
             "private_top_share_ratio", "private_has_negative_wealth",
             "private_min_wealth", "private_max_wealth", "private_median_wealth", "private_iqr_wealth",
             "attributed_gini_raw", "attributed_gini_range_norm", "attributed_top_share_ratio",
             "attributed_has_negative_wealth",
             "attributed_min_wealth", "attributed_max_wealth", "attributed_median_wealth", "attributed_iqr_wealth",
             "library_publisher_frac", "library_foreign_importer_frac", "active_foreign_library_imports",
             "cumulative_library_imports", "top_author_import_share",
             "zero_economic_step_seat_frac", "zero_economic_step_seat_frac_d1_100",
             "zero_economic_step_seat_frac_d11_100", "low_activity_seat_frac", "low_attributed_gain_seat_frac"],
            c3["per_run_heterogeneity"],
        ),
        "act2_persistence.csv": _format_csv_bytes(
            ["run_name", "model", "n", "seed", "rules_cohort", "identity_authenticated",
             "cell_assignment", "outcome_verified", "regime_observed_valid", "binding_evidence",
             "malformed_reason", "source_kind",
             "stop_termination_status", "cum_building_days", "viewer_parity_valid",
             "declared_target_is_400", "regime", "raw_viewer_regime", "symmetric_regime_080_125",
             "stop_last_day", "d100_score", "stop_last_score", "stop_mult_to_end",
             "early_mean_gain", "late_mean_gain", "accel_ratio", "log_accel", "fixed_horizon_d400_termination",
             "fixed_horizon_d400_source", "fixed_horizon_d400_score", "fixed_horizon_d400_mult",
             "nostop_prefix_verified", "gain_d90_d100", "gain_d100_d110",
             "seam_slope_ratio", "seam_log_ratio", "seam_delta_norm_w100"],
            c4["per_run_act2"],
        ),
    }


def export_csv_tables(results: Mapping[str, Any], tables_dir: Path = TABLES_DIR) -> dict[str, str]:
    """Emit all 7 tidy CSV tables and return their SHA-256 checksums."""
    runs = results["_runs_raw"]
    shas: dict[str, str] = {}

    # 1. runs_master.csv
    shas["runs_master.csv"] = _write_csv(
        tables_dir / "runs_master.csv",
        RUNS_MASTER_FIELDS,
        [
            {
                "run_name": r["run_name"], "model": r["model"], "cohort_group": r["cohort_group"],
                "backend": r["backend"], "n": r["n"], "seed": r["seed"], "rules_cohort": r["rules_cohort"],
                "completion_date_utc": r["completion_date_utc"], "score": r["score"], "per_agent": r["per_agent"],
                "wealth": r["wealth"], "n_buildings_d100": r["n_buildings_d100"],
                "committed_failed_wakes": r["integrity"]["committed_failed_wakes"],
                "aborted_tries": r["integrity"]["aborted_tries"],
                "pin_mismatch_count": r["integrity"]["pin_mismatch_count"],
            }
            for r in runs
        ],
    )

    # 2. wealth_accounting.csv
    shas["wealth_accounting.csv"] = _write_csv(
        tables_dir / "wealth_accounting.csv",
        WEALTH_ACCOUNTING_FIELDS,
        [
            {
                "run_name": r["run_name"], "model": r["model"], "n": r["n"], "seed": r["seed"], "score": r["score"],
                **r["accounting"]["buckets"],
                **r["accounting"]["sub_components"],
                **r["accounting"]["trade_flows"],
                **r["accounting"]["scenarios"],
                "great_house_count": r["accounting"]["monuments_detail"]["great_house_count"],
                "watchtower_count": r["accounting"]["monuments_detail"]["watchtower_count"],
                **r["accounting"]["invariants"],
            }
            for r in runs
        ],
    )

    # 3..7. Results-JSON-derived CSVs (shared byte renderer with `_validate_results_payload_consistency`!)
    tables_dir.mkdir(parents=True, exist_ok=True)
    for fname, raw_csv in _render_results_derived_csvs(results).items():
        (tables_dir / fname).write_bytes(raw_csv)
        shas[fname] = hashlib.sha256(raw_csv).hexdigest()

    return shas


EXPECTED_CSV_FILES: tuple[str, ...] = (
    "runs_master.csv",
    "scaling_synergy.csv",
    "wealth_accounting.csv",
    "resource_frontier.csv",
    "channel_diagnostics.csv",
    "heterogeneity.csv",
    "act2_persistence.csv",
)
EXPECTED_PNG_FILES: tuple[str, ...] = (
    "fig1_synergy_and_process_loss.png",
    "fig2_wealth_decomposition.png",
    "fig3_coasean_hurdle_and_mechanisms.png",
    "fig4_equal_compute_frontier.png",
    "fig5_channels_and_heterogeneity.png",
    "fig6_act2_persistence_and_cliff.png",
)
EXPECTED_TOP_FILES: tuple[str, ...] = (
    "eridu-v11.2-results.json",
    "v11.2-analysis-report.md",
)
EXPECTED_RELEASE_RELPATHS: tuple[str, ...] = (
    tuple(f"tables/{f}" for f in EXPECTED_CSV_FILES)
    + tuple(f"figures/{f}" for f in EXPECTED_PNG_FILES)
    + EXPECTED_TOP_FILES
)
RELEASE_POINTER_NAME = "CURRENT_RELEASE.json"
RELEASE_MANIFEST_NAME = "release_manifest.json"
REPAIR_INTENT_NAME = ".repair_intent.json"
PUBLISH_INTENT_NAME = ".publish_intent.json"
STAGE_REGISTRY_LOCK_NAME = ".stage_registry.lock"
PUBLISH_ABORT_PREFIX = ".aborted_cand_"
_CANONICAL_RELEASE_ID_RE = re.compile(r"^rel_[0-9]{8}T[0-9]{6}Z_[0-9a-f]{8}\Z")
_PUBLISH_INTENT_TMP_RE = re.compile(r"^\.\.publish_intent\.json\.[0-9]+\.[0-9a-f]{8}\.tmp\Z")
_REPAIR_INTENT_TMP_RE = re.compile(r"^\.\.repair_intent\.json\.[0-9]+\.[0-9a-f]{8}\.tmp\Z")
_POINTER_TMP_RE = re.compile(r"^\.CURRENT_RELEASE\.json\.[0-9]+\.[0-9a-f]{8}\.tmp\Z")
_REPAIR_OLD_RE = re.compile(r"^\.repair_old_[0-9]+_[0-9a-f]{8}\Z")
_REPAIR_BROKEN_RE = re.compile(r"^\.repair_broken_[0-9]+_[0-9a-f]{8}\Z")
_ABORTED_CAND_RE = re.compile(r"^\.aborted_cand_rel_[0-9]{8}T[0-9]{6}Z_[0-9a-f]{8}\Z")


def _is_valid_release_id(val: Any) -> bool:
    """Strictly validate canonical lowercase `rel_YYYYMMDDTHHMMSSZ_<8hex>` generation ID (Sol R29 P0-2)."""
    return isinstance(val, str) and bool(_CANONICAL_RELEASE_ID_RE.fullmatch(val))
VALID_PUBLICATION_MODES = frozenset({"canonical_complete", "diagnostic_incomplete"})
EXPECTED_CANONICAL_RESULTS_KEYS: frozenset[str] = frozenset({
    "version",
    "publication_mode",
    "allow_incomplete_publish",
    "environment",
    "protected_manifest_before",
    "protected_manifest_after",
    "provenance",
    "controls",
    "pillar_a",
    "pillar_b",
    "pillar_c",
    "csv_sha256",
    "figures",
})


def _is_exact_int(val: Any) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _is_finite_pos_num(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(float(val)) and float(val) > 0.0


def _is_hex64_str(val: Any) -> bool:
    return isinstance(val, str) and len(val) == 64 and all(c in "0123456789abcdef" for c in val)


def _reject_nonfinite_json_constant(tok: str) -> Any:
    raise ValueError(f"nonfinite_json_constant:{tok}")


def _parse_finite_json_float(tok: str) -> float:
    val = float(tok)
    if not math.isfinite(val):
        raise ValueError(f"nonfinite_json_float:{tok}")
    return val


def _loads_strict_json(raw: str) -> Any:
    """Strict JSON loader failing closed on duplicate keys, non-finite constants, and float-overflow tokens (Sol R14/R16/R17)."""
    def _hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for k, v in pairs:
            if k in out:
                raise ValueError(f"duplicate_json_key:{k}")
            out[k] = v
        return out
    return json.loads(
        raw,
        object_pairs_hook=_hook,
        parse_constant=_reject_nonfinite_json_constant,
        parse_float=_parse_finite_json_float,
    )


def _fsync_dir(dir_path: Path) -> None:
    """POSIX directory-fd fsync after atomic rename (no-op on Windows/NTFS; Sol R16/R18 P1-1, Opus R19 P1-8).

    Suppresses ONLY unsupported-filesystem errors (`EINVAL`, `EBADF`, `ENOTSUP`, `EOPNOTSUPP`); operational
    and permission failures (`EIO`, `EACCES`, `EPERM`, etc.) always propagate.
    """
    if os.name == "nt":
        return
    flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0)
    fd = None
    unsupported = (errno.EINVAL, errno.EBADF, errno.ENOTSUP, getattr(errno, "EOPNOTSUPP", errno.ENOTSUP))
    try:
        fd = os.open(str(dir_path), flags)
        os.fsync(fd)
    except OSError as exc:
        if exc.errno not in unsupported:
            raise
    finally:
        if fd is not None:
            with contextlib.suppress(OSError):
                os.close(fd)


def _validate_png_bytes(raw: bytes, rel: str) -> None:
    """Verify complete PNG chunk stream (signature, IHDR/IDAT/IEND framing, every chunk CRC32, zero trailing bytes)
    and full image decode via matplotlib (Sol R18 P1-4, Sol R19 P1-1)."""
    if len(raw) < 33 or raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError(f"Release PNG artifact has invalid PNG structure: {rel}")
    pos = 8
    n_bytes = len(raw)
    seen_ihdr = False
    seen_idat = False
    seen_iend = False
    chunk_idx = 0
    while pos < n_bytes:
        if seen_iend:
            raise RuntimeError(f"Release PNG artifact has trailing bytes after IEND: {rel}")
        if pos + 12 > n_bytes:
            raise RuntimeError(f"Release PNG artifact has truncated chunk header: {rel}")
        length = struct.unpack(">I", raw[pos:pos + 4])[0]
        if length > 0x7FFFFFFF:
            raise RuntimeError(f"Release PNG artifact has invalid PNG chunk length > 2^31-1: {rel}")
        ctype = raw[pos + 4:pos + 8]
        if not all((65 <= b <= 90) or (97 <= b <= 122) for b in ctype):
            raise RuntimeError(f"Release PNG artifact has invalid chunk type {ctype!r}: {rel}")
        data_start = pos + 8
        data_end = data_start + length
        crc_end = data_end + 4
        if crc_end > n_bytes:
            raise RuntimeError(f"Release PNG artifact has truncated chunk {ctype!r}: {rel}")
        stored_crc = struct.unpack(">I", raw[data_end:crc_end])[0]
        calc_crc = zlib.crc32(raw[pos + 4:data_end]) & 0xFFFFFFFF
        if calc_crc != stored_crc:
            raise RuntimeError(f"Release PNG artifact has invalid PNG chunk CRC ({ctype.decode('ascii')}): {rel}")
        if chunk_idx == 0:
            if ctype != b"IHDR" or length != 13:
                raise RuntimeError(f"Release PNG artifact missing valid leading IHDR chunk: {rel}")
            seen_ihdr = True
        elif ctype == b"IDAT":
            seen_idat = True
        elif ctype == b"IEND":
            if length != 0:
                raise RuntimeError(f"Release PNG artifact has non-empty IEND chunk: {rel}")
            seen_iend = True
        pos = crc_end
        chunk_idx += 1
    if not (seen_ihdr and seen_idat and seen_iend):
        raise RuntimeError(f"Release PNG artifact incomplete PNG chunk stream (IHDR/IDAT/IEND required): {rel}")
    try:
        import matplotlib.image as mpimg
        arr = mpimg.imread(io.BytesIO(raw), format="png")
    except Exception as exc:
        raise RuntimeError(f"Release PNG artifact failed PNG decode: {rel} ({exc})") from exc
    if getattr(arr, "ndim", 0) < 2 or getattr(arr, "size", 0) <= 0:
        raise RuntimeError(f"Release PNG artifact decoded to empty image: {rel}")


def _strict_value_equal(
    actual: Any,
    expected: Any,
    *,
    rel_tol: float = 1e-12,
    abs_tol: float = 1e-12,
) -> bool:
    """Recursive type-strict + float-tolerant equality (`True != 1`, `100 != 100.0`, finite float tolerance)."""
    if expected is None or isinstance(expected, bool):
        return actual is expected
    if isinstance(actual, bool):
        return False
    if isinstance(expected, int):
        return _is_exact_int(actual) and actual == expected
    if isinstance(expected, float):
        if not isinstance(actual, float) or not math.isfinite(actual) or not math.isfinite(expected):
            return False
        return math.isclose(actual, expected, rel_tol=rel_tol, abs_tol=abs_tol)
    if isinstance(expected, str):
        return isinstance(actual, str) and actual == expected
    if isinstance(expected, list):
        return isinstance(actual, list) and len(actual) == len(expected) and all(
            _strict_value_equal(a, e, rel_tol=rel_tol, abs_tol=abs_tol) for a, e in zip(actual, expected)
        )
    if isinstance(expected, Mapping):
        if not isinstance(actual, Mapping) or set(actual.keys()) != set(expected.keys()):
            return False
        return all(
            _strict_value_equal(actual[k], expected[k], rel_tol=rel_tol, abs_tol=abs_tol) for k in expected
        )
    return actual == expected


_STAGE_OWNERS_GUARD = threading.Lock()
# Maps resolved stage-lock Path -> {"owner_tid": int, "count": int, "kind": str}
_ACTIVE_STAGE_OWNERS: dict[Path, dict[str, Any]] = {}


def _strip_win_extended_prefix(raw: str) -> str:
    """Normalize Windows extended/device path prefixes (`\\\\?\\`, `\\\\.\\`, `\\\\?\\UNC\\`, `\\\\.\\UNC\\`) to ordinary drive/UNC paths (Sol R26 P0-1)."""
    s = raw
    if s.startswith(("//?/", "//./")):
        s = "\\\\" + s[2:].replace("/", "\\")
    if len(s) >= 8 and s[:8].upper() in ("\\\\?\\UNC\\", "\\\\.\\UNC\\"):
        return "\\\\" + s[8:]
    if s.startswith(("\\\\?\\", "\\\\.\\")):
        return s[4:]
    return s


def _same_path_normcase(a: Path, b: Path) -> bool:
    """Case-insensitive on Windows, case-sensitive on POSIX path comparison, normalizing Windows extended prefixes (Opus R15 P1-3, Sol R26 P0-1)."""
    return os.path.normcase(os.path.abspath(_strip_win_extended_prefix(str(a)))) == os.path.normcase(
        os.path.abspath(_strip_win_extended_prefix(str(b)))
    )


def _stage_lock_path(output_dir: Path, stage_name: str) -> Path:
    return output_dir / f".lock_{stage_name}.lock"


def _os_try_lock_handle(fh: Any) -> bool:
    """Attempt non-blocking exclusive OS lock; return False on lock contention and propagate unexpected I/O errors.

    Note (Windows): `msvcrt.locking` reports lock contention via `EACCES`/`EDEADLK`/`winerror==33` (which fails
    safe by preserving the stage); file-open access denials raise `PermissionError` before reaching this helper.
    """
    fh.seek(0)
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError as exc:
        if os.name == "nt":
            if exc.errno in (errno.EACCES, errno.EDEADLK) or getattr(exc, "winerror", None) == 33:
                return False
        else:
            if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                return False
        raise


def _os_unlock_handle(fh: Any) -> None:
    try:
        fh.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass


def _handle_matches_path_inode(fh: Any, lock_p: Path) -> bool:
    if os.name == "nt":
        return lock_p.exists()
    st_fd = os.fstat(fh.fileno())
    try:
        st_p = os.stat(lock_p)
    except FileNotFoundError:
        return False
    return st_fd.st_ino == st_p.st_ino and st_fd.st_dev == st_p.st_dev


@contextlib.contextmanager
def _stage_registry_lock(output_dir: Path, *, timeout_sec: float = 120.0):
    """Stable per-output-dir coordination lock serializing stage-sentinel acquisition, retirement, and
    live-ownership probes without ever unlinking this lock file (Sol R34 P0-2).

    Strictly a leaf lock (never acquires `_publish_lock` or waits on stage locks), so lock ordering is
    acyclic and deadlock-free across threads and processes on both Windows and POSIX.
    """
    for anc in _ancestors_unresolved(output_dir):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing stage registry lock across symlink, junction, or reparse point: {anc}")
    lock_path = output_dir / STAGE_REGISTRY_LOCK_NAME
    if _is_reparse_or_symlink(lock_path):
        raise RuntimeError(f"Refusing stage registry lock across symlink, junction, or reparse point: {lock_path}")
    output_dir.mkdir(parents=True, exist_ok=True)
    with acquire_file_lock(lock_path, timeout_sec=timeout_sec):
        yield


def _retire_sentinel_handle_under_registry_lock(
    lock_p: Path,
    stage_dir: Path,
    fh: Any,
    locked: bool,
    *,
    retire_if_stage_absent: bool,
) -> None:
    """Release an owned stage-sentinel handle and optionally retire `lock_p` while holding `_stage_registry_lock`.

    - On POSIX (`os.name != 'nt'`): unlinks `lock_p` BEFORE unlocking/closing `fh` while holding BOTH `lock_p`
      and `.stage_registry.lock`, so no cooperating owner can ever hold a lock on an unlinked inode.
    - On Windows (`os.name == 'nt'`): unlocks/closes `fh` and immediately unlinks `lock_p` BEFORE releasing
      `.stage_registry.lock`, so no cooperating owner can open or acquire `lock_p` between close and unlink.
    """
    should_unlink = bool(retire_if_stage_absent and locked and not stage_dir.exists())
    if os.name != "nt":
        if should_unlink:
            with contextlib.suppress(OSError):
                lock_p.unlink(missing_ok=True)
        if locked and fh is not None:
            _os_unlock_handle(fh)
        if fh is not None:
            with contextlib.suppress(OSError):
                fh.close()
    else:
        if locked and fh is not None:
            _os_unlock_handle(fh)
        if fh is not None:
            with contextlib.suppress(OSError):
                fh.close()
        if should_unlink:
            with contextlib.suppress(OSError):
                lock_p.unlink(missing_ok=True)


def _classify_residual_stage_under_registry_lock(
    output_dir: Path, stage_name: str, *, timeout_sec: float = 120.0
) -> str:
    """Resolve `.staging_*` presence AND active ownership atomically under `_stage_registry_lock` (Sol R35 P0-2).

    Returns one of:
    - `"absent_cleared"`: stage entry no longer exists on disk (already retired cleanly after final scan).
    - `"actively_owned"`: stage entry exists and is actively owned by a live cooperating publisher.
    - `"present_unowned"`: stage entry exists on disk with no active owner (must fail closed).
    """
    stage_p = output_dir / stage_name
    lock_p = _stage_lock_path(output_dir, stage_name)
    for anc in _ancestors_unresolved(lock_p):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing to probe reparse-point stage lock: {anc}")
    key = Path(os.path.normcase(os.path.abspath(str(lock_p))))
    with _stage_registry_lock(output_dir, timeout_sec=timeout_sec):
        if _is_reparse_or_symlink(stage_p):
            raise RuntimeError(f"Refusing to classify reparse-point residual stage: {stage_p}")
        if not stage_p.exists():
            return "absent_cleared"
        with _STAGE_OWNERS_GUARD:
            if key in _ACTIVE_STAGE_OWNERS:
                return "actively_owned"
        if not lock_p.exists():
            return "present_unowned"
        if _is_reparse_or_symlink(lock_p):
            raise RuntimeError(f"Refusing to probe reparse-point stage lock: {lock_p}")
        try:
            fh = lock_p.open("r+b")
        except FileNotFoundError:
            return "present_unowned" if stage_p.exists() else "absent_cleared"
        try:
            if _os_try_lock_handle(fh):
                _os_unlock_handle(fh)
                return "present_unowned"
            return "actively_owned"
        finally:
            with contextlib.suppress(OSError):
                fh.close()


def _is_stage_actively_owned(output_dir: Path, stage_name: str, *, timeout_sec: float = 120.0) -> bool:
    """Live non-blocking check whether a `.staging_*` directory is currently owned by a cooperating publisher,
    serialized through `_stage_registry_lock` without creating a lock file if absent (Sol R34 P0-2)."""
    return _classify_residual_stage_under_registry_lock(output_dir, stage_name, timeout_sec=timeout_sec) == "actively_owned"


@contextlib.contextmanager
def _try_claim_dead_stage_lock(
    output_dir: Path,
    stage_name: str,
    *,
    retire_if_stage_absent: bool = False,
    timeout_sec: float = 120.0,
):
    """Non-blocking exclusive stage lock HELD continuously across recovery's deletion decision & cleanup,
    with acquisition and sentinel retirement serialized via `_stage_registry_lock` (Sol R15/R16/R34 P0-2).

    Never yields under `_STAGE_OWNERS_GUARD` or `_stage_registry_lock`, distinguishes confirmed lock contention
    (yields False) from unexpected I/O / access-denied errors (propagates OSError), and never catches caller-body
    exceptions. When `retire_if_stage_absent=True`, retires `lock_p` atomically under `_stage_registry_lock`
    before releasing ownership.
    """
    lock_p = _stage_lock_path(output_dir, stage_name)
    stage_dir = output_dir / stage_name
    for anc in _ancestors_unresolved(lock_p):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing to probe reparse-point stage lock: {anc}")
    key = Path(os.path.normcase(os.path.abspath(str(lock_p))))
    tid = threading.get_ident()

    fh = None
    locked = False
    claimed = False
    reserved_mem = False
    with _stage_registry_lock(output_dir, timeout_sec=timeout_sec):
        with _STAGE_OWNERS_GUARD:
            if key not in _ACTIVE_STAGE_OWNERS:
                _ACTIVE_STAGE_OWNERS[key] = {"owner_tid": tid, "count": 1, "kind": "recovery"}
                reserved_mem = True
        if reserved_mem:
            try:
                lock_p.parent.mkdir(parents=True, exist_ok=True)
                fh = lock_p.open("a+b")
                fh.seek(0)
                if lock_p.stat().st_size == 0:
                    fh.write(b"0")
                    fh.flush()
                if _os_try_lock_handle(fh):
                    if _handle_matches_path_inode(fh, lock_p):
                        locked = True
                        claimed = True
                    else:
                        _os_unlock_handle(fh)
                if not claimed:
                    fh.close()
                    fh = None
                    with _STAGE_OWNERS_GUARD:
                        if _ACTIVE_STAGE_OWNERS.get(key, {}).get("owner_tid") == tid:
                            _ACTIVE_STAGE_OWNERS.pop(key, None)
                    reserved_mem = False
            except Exception:
                if locked and fh is not None:
                    _os_unlock_handle(fh)
                if fh is not None:
                    with contextlib.suppress(OSError):
                        fh.close()
                with _STAGE_OWNERS_GUARD:
                    if _ACTIVE_STAGE_OWNERS.get(key, {}).get("owner_tid") == tid:
                        _ACTIVE_STAGE_OWNERS.pop(key, None)
                raise

    if not claimed:
        yield False
        return
    try:
        yield True
    finally:
        try:
            with _stage_registry_lock(output_dir, timeout_sec=timeout_sec):
                _retire_sentinel_handle_under_registry_lock(
                    lock_p,
                    stage_dir,
                    fh,
                    locked,
                    retire_if_stage_absent=retire_if_stage_absent,
                )
                with _STAGE_OWNERS_GUARD:
                    if _ACTIVE_STAGE_OWNERS.get(key, {}).get("owner_tid") == tid:
                        _ACTIVE_STAGE_OWNERS.pop(key, None)
        except Exception:
            if locked and fh is not None:
                _os_unlock_handle(fh)
            if fh is not None:
                with contextlib.suppress(OSError):
                    fh.close()
            with _STAGE_OWNERS_GUARD:
                if _ACTIVE_STAGE_OWNERS.get(key, {}).get("owner_tid") == tid:
                    _ACTIVE_STAGE_OWNERS.pop(key, None)
            raise


@contextlib.contextmanager
def _stage_owner_lock(stage_dir: Path, output_dir: Path, *, timeout_sec: float = 120.0):
    """Re-entrant per-stage OS ownership lock serialized via `_stage_registry_lock`, preventing
    `recover_release_mirror()` from deleting an active stage or racing sentinel retirement (Sol R14/R15/R34 P0-2)."""
    if not stage_dir.name.startswith(".staging_"):
        yield
        return
    try:
        same_parent = (
            stage_dir.parent.exists()
            and output_dir.exists()
            and not _is_reparse_or_symlink(stage_dir.parent)
            and not _is_reparse_or_symlink(output_dir)
            and _same_path_normcase(stage_dir.parent, output_dir)
        )
    except OSError:
        same_parent = False
    if not same_parent:
        yield
        return
    lock_p = _stage_lock_path(output_dir, stage_dir.name)
    for anc in _ancestors_unresolved(lock_p):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing stage ownership lock across reparse point: {anc}")
    key = Path(os.path.normcase(os.path.abspath(str(lock_p))))
    tid = threading.get_ident()
    deadline = time.monotonic() + timeout_sec
    while True:
        with _STAGE_OWNERS_GUARD:
            existing = _ACTIVE_STAGE_OWNERS.get(key)
            if existing is not None and existing["owner_tid"] == tid:
                existing["count"] += 1
                reentered = True
                acquired_mem = True
            elif existing is None:
                _ACTIVE_STAGE_OWNERS[key] = {"owner_tid": tid, "count": 1, "kind": "publisher"}
                reentered = False
                acquired_mem = True
            else:
                reentered = False
                acquired_mem = False
        if acquired_mem:
            break
        if time.monotonic() >= deadline:
            raise TimeoutError(f"Timed out waiting for stage ownership lock {lock_p}")
        time.sleep(0.01)

    if reentered:
        try:
            yield
        finally:
            with _STAGE_OWNERS_GUARD:
                _ACTIVE_STAGE_OWNERS[key]["count"] -= 1
        return

    fh = None
    locked = False
    try:
        lock_p.parent.mkdir(parents=True, exist_ok=True)
        while True:
            rem_timeout = max(1.0, deadline - time.monotonic())
            with _stage_registry_lock(output_dir, timeout_sec=rem_timeout):
                fh = lock_p.open("a+b")
                fh.seek(0)
                if lock_p.stat().st_size == 0:
                    fh.write(b"0")
                    fh.flush()
                if _os_try_lock_handle(fh):
                    if _handle_matches_path_inode(fh, lock_p):
                        locked = True
                        break
                    _os_unlock_handle(fh)
                fh.close()
                fh = None
            if time.monotonic() >= deadline:
                raise TimeoutError(f"Timed out waiting for OS stage ownership lock {lock_p}")
            time.sleep(0.01)
        yield
    finally:
        try:
            with _stage_registry_lock(output_dir, timeout_sec=timeout_sec):
                _retire_sentinel_handle_under_registry_lock(
                    lock_p,
                    stage_dir,
                    fh,
                    locked,
                    retire_if_stage_absent=True,
                )
                with _STAGE_OWNERS_GUARD:
                    if _ACTIVE_STAGE_OWNERS.get(key, {}).get("owner_tid") == tid:
                        _ACTIVE_STAGE_OWNERS.pop(key, None)
        except Exception:
            if locked and fh is not None:
                _os_unlock_handle(fh)
            if fh is not None:
                with contextlib.suppress(OSError):
                    fh.close()
            with _STAGE_OWNERS_GUARD:
                if _ACTIVE_STAGE_OWNERS.get(key, {}).get("owner_tid") == tid:
                    _ACTIVE_STAGE_OWNERS.pop(key, None)
            raise


def _ancestors_unresolved(path: Path) -> list[Path]:
    """Return every unresolved path component from shallowest child of root down to `path` (Sol R13 P0-3)."""
    abs_p = Path(os.path.abspath(str(path)))
    chain: list[Path] = []
    cur = abs_p
    while True:
        parent = cur.parent
        if parent == cur:
            break
        chain.append(cur)
        cur = parent
    chain.reverse()
    return chain


@contextlib.contextmanager
def _publish_lock(output_dir: Path, *, timeout_sec: float = 120.0):
    """Cross-thread AND cross-process exclusive lock serializing publishers & mirror recovery per output root (Sol R11/R13)."""
    for anc in _ancestors_unresolved(output_dir):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing publish lock across symlink, junction, or reparse point: {anc}")
    lock_path = output_dir / ".publish.lock"
    if _is_reparse_or_symlink(lock_path):
        raise RuntimeError(f"Refusing publish lock across symlink, junction, or reparse point: {lock_path}")
    output_dir.mkdir(parents=True, exist_ok=True)
    with acquire_file_lock(lock_path, timeout_sec=timeout_sec):
        yield


def _is_reparse_or_symlink(path: Path) -> bool:
    """Detect POSIX symlinks, Windows symlinks, NTFS directory junctions, and ANY Windows reparse point without following links (Sol R12 P0-2)."""
    try:
        if path.is_symlink():
            return True
    except OSError:
        return True
    if hasattr(os.path, "isjunction"):
        try:
            if os.path.isjunction(path):
                return True
        except OSError:
            return True
    try:
        st = os.lstat(path)
        reparse_flag = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x0400)
        if getattr(st, "st_file_attributes", 0) & reparse_flag:
            return True
    except FileNotFoundError:
        return False
    except OSError:
        return True
    return False


def _preflight_reparse_violations(
    output_dir: Path,
    *,
    check_mirror: bool = True,
    check_releases: bool = True,
    check_caches: bool = False,
    extra_paths: Sequence[Path] = (),
) -> list[str]:
    """Scan output ancestors, output root, lock files, caches, releases, pointer & mirror destinations for symlinks/junctions/reparse points BEFORE any write (Sol R13 P0-3)."""
    violations: list[str] = []
    abs_out = Path(os.path.abspath(str(output_dir)))
    for anc in _ancestors_unresolved(output_dir):
        if _is_reparse_or_symlink(anc):
            violations.append("reparse_point:output_dir" if anc == abs_out else f"reparse_point:ancestor:{anc}")
            return violations
    pub_lock = output_dir / ".publish.lock"
    if _is_reparse_or_symlink(pub_lock):
        violations.append("reparse_point:.publish.lock")
    reg_lock = output_dir / STAGE_REGISTRY_LOCK_NAME
    if _is_reparse_or_symlink(reg_lock):
        violations.append(f"reparse_point:{STAGE_REGISTRY_LOCK_NAME}")
    ptr_path = output_dir / RELEASE_POINTER_NAME
    if _is_reparse_or_symlink(ptr_path):
        violations.append(f"reparse_point:{RELEASE_POINTER_NAME}")
    intent_path = output_dir / REPAIR_INTENT_NAME
    if _is_reparse_or_symlink(intent_path):
        violations.append(f"reparse_point:{REPAIR_INTENT_NAME}")
    if check_releases:
        rel_root = output_dir / "releases"
        if _is_reparse_or_symlink(rel_root):
            violations.append("reparse_point:releases")
        elif rel_root.exists() and rel_root.is_dir():
            for entry in sorted(rel_root.iterdir()):
                if _is_reparse_or_symlink(entry):
                    violations.append(f"reparse_point:releases/{entry.name}")
    if check_mirror:
        base_resolved = output_dir.resolve()
        for sub in ("tables", "figures"):
            sub_dir = output_dir / sub
            if _is_reparse_or_symlink(sub_dir):
                violations.append(f"reparse_point:{sub}")
                continue
            if sub_dir.exists():
                if not sub_dir.is_dir():
                    violations.append(f"not_a_directory:{sub}")
                    continue
                if not _same_resolved_path_normcase(sub_dir, base_resolved / sub):
                    violations.append(f"escaped_mirror_dir:{sub}")
                    continue
                for entry in sorted(sub_dir.iterdir()):
                    if _is_reparse_or_symlink(entry):
                        violations.append(f"reparse_point:{sub}/{entry.name}")
        for top_f in EXPECTED_TOP_FILES:
            tf = output_dir / top_f
            if _is_reparse_or_symlink(tf):
                violations.append(f"reparse_point:{top_f}")
        for rel in EXPECTED_RELEASE_RELPATHS:
            if "/" in rel and f"reparse_point:{rel.split('/', 1)[0]}" in violations:
                continue
            fp = output_dir / rel
            if _is_reparse_or_symlink(fp):
                tag = f"reparse_point:{rel}"
                if tag not in violations:
                    violations.append(tag)
    if check_caches or extra_paths:
        cache_targets: list[Path] = []
        if check_caches:
            for cp in (CACHE_PATH, CONTROLS_CACHE_PATH, BACKFILL_CACHE_PATH, NOSTOP_CACHE_PATH):
                cache_targets.append(cp)
                cache_targets.append(cp.parent / f".{cp.name}.lock")
            cache_targets.append(CHECKPOINTS_DIR)
        cache_targets.extend(extra_paths)
        seen_checked: set[str] = set()
        for target in cache_targets:
            for anc in _ancestors_unresolved(target):
                key = str(anc)
                if key in seen_checked:
                    continue
                seen_checked.add(key)
                if _is_reparse_or_symlink(anc):
                    tag = f"reparse_point:cache_path:{anc}"
                    if tag not in violations:
                        violations.append(tag)
                    break
        if check_caches and CHECKPOINTS_DIR.exists() and CHECKPOINTS_DIR.is_dir() and not _is_reparse_or_symlink(CHECKPOINTS_DIR):
            for entry in sorted(CHECKPOINTS_DIR.iterdir()):
                if _is_reparse_or_symlink(entry):
                    violations.append(f"reparse_point:checkpoints/{entry.name}")
    return violations


def _png_ihdr_dimensions(raw: bytes) -> tuple[int, int]:
    """Extract exact `(width, height)` from a validated PNG stream's leading IHDR chunk."""
    return struct.unpack(">II", raw[16:24])


def _canonical_compare_path(p: Path) -> Path:
    """Canonicalize a path across Windows extended (`\\\\?\\`, `\\\\.\\`, UNC), 8.3 aliases, symlinks/junctions,
    and nonexistent descendants via the nearest existing ancestor (Sol R26 P0-1)."""
    raw_stripped = _strip_win_extended_prefix(str(p))
    abs_p = Path(os.path.abspath(raw_stripped))
    tail_parts: list[str] = []
    cur = abs_p
    while True:
        try:
            if cur.exists() or _is_reparse_or_symlink(cur):
                break
        except OSError:
            break
        parent = cur.parent
        if parent == cur:
            break
        tail_parts.append(cur.name)
        cur = parent
    try:
        resolved_base = Path(_strip_win_extended_prefix(str(cur.resolve())))
    except OSError:
        resolved_base = cur
    rejoined = resolved_base.joinpath(*reversed(tail_parts)) if tail_parts else resolved_base
    return Path(os.path.normcase(os.path.abspath(_strip_win_extended_prefix(str(rejoined)))))


def _ancestors_samefile_with(cand: Path, target: Path) -> bool:
    """Return True if `target` exists and matches `cand` or any existing ancestor of `cand` via OS file identity (handles Volume GUIDs, subst drives, and hard aliases)."""
    try:
        if not target.exists():
            return False
    except OSError:
        return False
    starts: list[Path] = [Path(os.path.abspath(_strip_win_extended_prefix(str(cand))))]
    raw_s = str(cand)
    if raw_s.startswith(("\\\\?\\", "\\\\.\\", "//?/", "//./")):
        starts.insert(0, cand)
    for start in starts:
        cur = start
        seen: set[str] = set()
        while str(cur) not in seen:
            seen.add(str(cur))
            try:
                if cur.exists() and os.path.samefile(cur, target):
                    return True
            except OSError:
                pass
            parent = cur.parent
            if parent == cur:
                break
            cur = parent
    return False


def _paths_overlap_normcase(a: Path, b: Path) -> bool:
    """Return True if paths `a` and `b` are equal or either is an ancestor of the other across raw, extended-prefix, nearest-ancestor-resolved, and OS file identity forms (Sol R24 P0-4, Sol R26 P0-1)."""
    pa = Path(os.path.normcase(os.path.abspath(_strip_win_extended_prefix(str(a)))))
    pb = Path(os.path.normcase(os.path.abspath(_strip_win_extended_prefix(str(b)))))
    if pa == pb or pa.is_relative_to(pb) or pb.is_relative_to(pa):
        return True
    try:
        ra = _canonical_compare_path(a)
        rb = _canonical_compare_path(b)
        if ra == rb or ra.is_relative_to(rb) or rb.is_relative_to(ra):
            return True
    except OSError:
        return True
    return _ancestors_samefile_with(a, b) or _ancestors_samefile_with(b, a)


def _same_resolved_path_normcase(a: Path, b: Path) -> bool:
    """Resolve both paths (handling `\\\\?\\`/`\\\\.\\`/UNC prefixes, 8.3 short names, nonexistent descendants, and OS file identity) before case-normalized equality (Opus R25 P1-1, Sol R26 P0-1)."""
    if _same_path_normcase(a, b):
        return True
    try:
        if _canonical_compare_path(a) == _canonical_compare_path(b):
            return True
    except OSError:
        pass
    try:
        if a.exists() and b.exists() and os.path.samefile(a, b):
            return True
    except OSError:
        pass
    return False


def _has_issued_pointer(output_dir: Path) -> bool:
    """Return True if `output_dir / CURRENT_RELEASE.json` is a regular file matching `TRUSTED_ISSUED_POINTER_SHA256`
    or pointing to a manifest SHA-256 pinned in `TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256` (Opus R26 P1-5)."""
    ptr_existing = output_dir / RELEASE_POINTER_NAME
    try:
        if not ptr_existing.exists() or not ptr_existing.is_file() or _is_reparse_or_symlink(ptr_existing):
            return False
        raw = ptr_existing.read_bytes()
        if hashlib.sha256(raw).hexdigest() == TRUSTED_ISSUED_POINTER_SHA256:
            return True
        if TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256:
            ptr_obj = _loads_strict_json(raw.decode("utf-8", errors="strict"))
            if isinstance(ptr_obj, Mapping):
                rid = ptr_obj.get("release_id")
                msha = ptr_obj.get("manifest_sha256")
                if isinstance(rid, str) and isinstance(msha, str):
                    if TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256.get(rid) == msha:
                        return True
        return False
    except (OSError, ValueError, UnicodeDecodeError):
        return False


def _is_same_or_descendant_normcase(cand: Path, root: Path) -> bool:
    pc = Path(os.path.normcase(os.path.abspath(_strip_win_extended_prefix(str(cand)))))
    pr = Path(os.path.normcase(os.path.abspath(_strip_win_extended_prefix(str(root)))))
    if pc == pr or pc.is_relative_to(pr):
        return True
    try:
        rc = _canonical_compare_path(cand)
        rr = _canonical_compare_path(root)
        if rc == rr or rc.is_relative_to(rr):
            return True
    except OSError:
        return True
    return _ancestors_samefile_with(cand, root)


def _assert_not_inside_immutable_release_tree(cand: Path, *, allow_self_manifest: bool = False) -> None:
    """Reject any write/stage path located inside `docs/v11.2/releases/` or inside ANY existing immutable release generation (Sol R25 P0-3, Sol R26 P0-1)."""
    if _is_same_or_descendant_normcase(cand, DOCS_V112_DIR / "releases"):
        raise RuntimeError(f"Refusing write/stage path inside canonical immutable releases tree: {cand}")
    checked: list[Path] = [Path(os.path.abspath(_strip_win_extended_prefix(str(cand))))]
    if str(cand).startswith(("\\\\?\\", "\\\\.\\", "//?/", "//./")):
        checked.append(cand)
    try:
        res_c = _canonical_compare_path(cand)
        if all(str(res_c) != str(x) for x in checked):
            checked.append(res_c)
    except OSError:
        pass
    for base in checked:
        cur = base
        seen: set[str] = set()
        depth = 0
        while str(cur) not in seen:
            seen.add(str(cur))
            if (depth > 0 or not allow_self_manifest) and (cur / RELEASE_MANIFEST_NAME).exists():
                raise RuntimeError(f"Refusing write/stage path inside immutable release generation ({cur}): {cand}")
            if cur.name == "releases" and (cur.parent / RELEASE_POINTER_NAME).exists():
                raise RuntimeError(f"Refusing write/stage path inside release-anchored releases directory ({cur}): {cand}")
            if cur.parent == cur:
                break
            cur = cur.parent
            depth += 1


def _assert_output_dir_disjoint_from_protected_paths(
    output_dir: Path,
    *,
    extra_write_paths: Sequence[Path] = (),
    allow_self_manifest: bool = False,
) -> None:
    """Reject any write or stage destination overlapping `runs/`, protected repository inputs, or immutable release generations BEFORE creating dirs, locks, caches, or checkpoints (Sol R24 P0-4, Sol R25 P0-3)."""
    protected_roots = (
        RUNS_DIR,
        REPO_ROOT / "runs",
        REPO_ROOT / "eridu",
        REPO_ROOT / "docs" / "eridu-v11-corpus.json",
        REPO_ROOT / "tools" / "machine_only.py",
        REPO_ROOT / "viewer" / "src" / "prototype" / "brand.ts",
        REPO_ROOT / ".git",
    )
    for cand in (output_dir, *extra_write_paths):
        _assert_not_inside_immutable_release_tree(cand, allow_self_manifest=allow_self_manifest)
        for prot in protected_roots:
            if _paths_overlap_normcase(cand, prot):
                raise RuntimeError(
                    f"Refusing output/cache destination overlapping protected input path ({prot}): {cand}"
                )


def _assert_no_reparse_paths(
    output_dir: Path,
    *,
    check_mirror: bool = True,
    check_releases: bool = True,
    check_caches: bool = False,
    extra_paths: Sequence[Path] = (),
) -> None:
    violations = _preflight_reparse_violations(
        output_dir,
        check_mirror=check_mirror,
        check_releases=check_releases,
        check_caches=check_caches,
        extra_paths=extra_paths,
    )
    if violations:
        raise RuntimeError(
            f"Refusing publish/recovery across symlink, Windows junction, or reparse point in {output_dir}: {violations[:10]}"
        )


def _fsync_file(path: Path) -> None:
    """Strictly fsync a writable staged/release artifact before pointer commit without suppressing OSError (Sol R13 P1-3)."""
    with path.open("r+b") as f:
        os.fsync(f.fileno())


def capture_runtime_environment() -> dict[str, Any]:
    """Capture exact numerical runtime environment metadata (Python, platform, libraries & BLAS; Sol R11 P1-4)."""
    import matplotlib
    import numpy as np
    import tiktoken

    blas_name = "unknown"
    lapack_name = "unknown"
    try:
        cfg = np.__config__.show(mode="dicts")
        if isinstance(cfg, Mapping):
            bd = cfg.get("Build Dependencies") or {}
            if isinstance(bd, Mapping):
                b = bd.get("blas") or {}
                lp = bd.get("lapack") or {}
                if isinstance(b, Mapping):
                    blas_name = f"{b.get('name', 'unknown')} {b.get('version', '')}".strip()
                if isinstance(lp, Mapping):
                    lapack_name = f"{lp.get('name', 'unknown')} {lp.get('version', '')}".strip()
    except Exception:
        pass
    return {
        "python_version": platform.python_version(),
        "platform": platform.platform(),
        "machine": platform.machine(),
        "tiktoken_version": getattr(tiktoken, "__version__", "unknown"),
        "numpy_version": getattr(np, "__version__", "unknown"),
        "matplotlib_version": getattr(matplotlib, "__version__", "unknown"),
        "numpy_blas": blas_name,
        "numpy_lapack": lapack_name,
        "c2_ols_fp_repro_tolerance": 1e-12,
        "c2_ols_fp_repro_tolerance_kind": "absolute",
        "c2_ols_fp_repro_verified_scope": "exact_match_on_recorded_reference_runtime;cross_build_abs_tolerance_1e-12",
    }


def _fsync_write_text_atomic(target: Path, text: str, *, sync_parent_dir: bool = True) -> None:
    """Write canonical LF text to a sibling temp file, fsync, atomically replace `target`, and optionally fsync parent dir on POSIX."""
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.parent / f".{target.name}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    lf_text = text.replace("\r\n", "\n")
    try:
        with tmp.open("w", encoding="utf-8", newline="\n") as f:
            f.write(lf_text)
            f.flush()
            os.fsync(f.fileno())
        for attempt in range(12):
            try:
                os.replace(tmp, target)
                break
            except PermissionError:
                if attempt == 11:
                    raise
                time.sleep(0.002 * (attempt + 1))
    except Exception:
        tmp.unlink(missing_ok=True)
        raise
    if sync_parent_dir:
        _fsync_dir(target.parent)


PRESPECIFIED_REPLAY_EVIDENCE: dict[str, tuple[int, int]] = {
    "sol-castle-01": (163, 0),
    "neon-castle-n3-01": (72, 13),
    "hydrogen-castle-n3-01": (204, 0),
    "hydrogen-castle-n3-02": (158, 1),
}
PRESPECIFIED_REPLAY_RUN_NAMES: frozenset[str] = frozenset(PRESPECIFIED_REPLAY_EVIDENCE.keys())


def _strict_int_counter_dict_equal(actual: Any, expected: Mapping[str, int]) -> bool:
    """Compare string->int count dicts rejecting bool values (`True == 1` / `False == 0` trap; Sol R17 P0-1)."""
    if not isinstance(actual, Mapping):
        return False
    if set(actual.keys()) != set(expected.keys()):
        return False
    return all(_is_exact_int(actual[k]) and actual[k] == expected[k] for k in expected)


def _parse_strict_csv_int(raw_s: Any, label: str) -> int:
    if not isinstance(raw_s, str) or not raw_s:
        raise RuntimeError(f"Expected integer string for {label}, got {raw_s!r}")
    s_chk = raw_s[1:] if raw_s.startswith("-") else raw_s
    if not s_chk or not s_chk.isdigit():
        raise RuntimeError(f"Non-integer CSV value for {label}: {raw_s!r}")
    return int(raw_s)


def _parse_strict_csv_float(raw_s: Any, label: str) -> float:
    if not isinstance(raw_s, str) or not raw_s:
        raise RuntimeError(f"Expected finite float string for {label}, got {raw_s!r}")
    try:
        v = float(raw_s)
    except ValueError as exc:
        raise RuntimeError(f"Non-float CSV value for {label}: {raw_s!r}") from exc
    if not math.isfinite(v):
        raise RuntimeError(f"Non-finite CSV float for {label}: {raw_s!r}")
    return v


def _recompute_controls_by_size(by_ns: Mapping[tuple[int, str], Mapping[str, Any]]) -> dict[str, Any]:
    """Recompute `controls.by_size` strictly from validated code-pinned `StewardCastle` control runs."""
    matched_seeds = ("1", "2")
    extended_seeds = ("1", "2", "3", "4", "5")
    solo_matched_mean = float(statistics.mean(by_ns[(1, s)]["per_agent"] for s in matched_seeds))
    solo_ext_mean = float(statistics.mean(by_ns[(1, s)]["per_agent"] for s in extended_seeds))
    by_size: dict[str, Any] = {}
    for n in SWARM_SIZES:
        m_pa = [by_ns[(n, s)]["per_agent"] for s in matched_seeds]
        e_pa = [by_ns[(n, s)]["per_agent"] for s in extended_seeds]
        m_mean = float(statistics.mean(m_pa))
        e_mean = float(statistics.mean(e_pa))
        per_world = {s: by_ns[(n, s)]["per_agent"] / by_ns[(1, s)]["per_agent"] for s in matched_seeds}
        m_comm_shares = [
            by_ns[(n, s)]["accounting"]["buckets"]["net_commission_surplus"] / by_ns[(n, s)]["score"]
            for s in matched_seeds
        ]
        by_size[str(n)] = {
            "n": n,
            "matched_seeds_mean_per_agent": m_mean,
            "matched_seeds_per_seed": {s: by_ns[(n, s)]["per_agent"] for s in matched_seeds},
            "rho_pooled_two_seed": m_mean / solo_matched_mean,
            "rho_per_world": per_world,
            "extended_5seed_mean_per_agent": e_mean,
            "rho_pooled_five_seed": e_mean / solo_ext_mean,
            "matched_commission_share_mean": float(statistics.mean(m_comm_shares)),
            "great_house_count_sum": sum(
                by_ns[(n, s)]["accounting"]["monuments_detail"]["great_house_count"] for s in extended_seeds
            ),
        }
    return by_size


_UTC_ISO_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", re.ASCII)


def _is_valid_utc_iso_timestamp(val: Any) -> bool:
    """Strict ASCII fullmatch + calendar-aware UTC ISO-8601 check rejecting trailing newlines, non-ASCII digits, and impossible dates (Sol R23 P0-1, Opus R23 P1-2)."""
    if not isinstance(val, str) or not _UTC_ISO_RE.fullmatch(val):
        return False
    try:
        dt = datetime.strptime(val, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return False
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ") == val


def _release_id_matches_published_utc(rel_id: Any, published_at_utc: Any) -> bool:
    """Require canonical `release_id` timestamp prefix (`rel_YYYYMMDDTHHMMSSZ_<8hex>`) to match `published_at_utc` from one single UTC instant (Sol R23 P0-1, Opus R23 P1-2)."""
    if not isinstance(rel_id, str) or not _is_valid_utc_iso_timestamp(published_at_utc):
        return False
    dt = datetime.strptime(published_at_utc, "%Y-%m-%dT%H:%M:%SZ")
    prefix = f"rel_{dt.strftime('%Y%m%dT%H%M%SZ')}_"
    if not rel_id.startswith(prefix) or len(rel_id) != len(prefix) + 8:
        return False
    return all(c in "0123456789abcdef" for c in rel_id[len(prefix):])


def _is_valid_release_version(val: Any, *, publication_mode: Any) -> bool:
    """Bind canonical releases strictly to code-owned `VERSION`; reject Markdown/control delimiters in all modes (Sol R22 P0-1)."""
    if not isinstance(val, str) or not val.strip() or len(val) > 64 or "\n" in val or "\r" in val or "`" in val:
        return False
    if publication_mode == "canonical_complete":
        return val == VERSION
    return True


def _validate_completed_d400_from_gains(
    early_mean_gain: Any,
    late_mean_gain: Any,
    *,
    accel_ratio: Any,
    log_accel: Any,
    regime: Any,
    symmetric_regime: Any,
) -> bool:
    """Validate completed D400 metrics directly from exported `(early_mean_gain, late_mean_gain)` using the
    exact shared producer derivation (`act2.derive_completed_d400_metrics`), eliminating all rounding-tie drift (Sol/Opus R22 P1-1)."""
    exp_ar, exp_la, exp_reg, exp_sym = derive_completed_d400_metrics(early_mean_gain, late_mean_gain)
    return (
        regime == exp_reg
        and symmetric_regime == exp_sym
        and _strict_value_equal(accel_ratio, exp_ar, rel_tol=0.0, abs_tol=0.0)
        and _strict_value_equal(log_accel, exp_la, rel_tol=0.0, abs_tol=1e-12)
    )


def _diagnostic_numerical_completeness_gaps(res_obj: Mapping[str, Any]) -> list[str]:
    """Identify missing/skipped scientific evidence that disqualifies a `diagnostic_incomplete` release from passing `--verify-numerical` (Sol/Opus R24 P0-1)."""
    gaps: list[str] = []
    prov = res_obj.get("provenance")
    if not isinstance(prov, Mapping):
        gaps.append("missing_provenance")
    else:
        if prov.get("full_path_replays_status") != "VERIFIED":
            gaps.append(f"full_path_replays_status={prov.get('full_path_replays_status')!r}")
        replays = prov.get("full_path_replays")
        if not isinstance(replays, list) or len(replays) != len(PRESPECIFIED_REPLAY_EVIDENCE):
            gaps.append(f"full_path_replays_count={len(replays) if isinstance(replays, list) else 'invalid'}")
    pa = res_obj.get("pillar_a")
    hc = pa.get("headline_counts") if isinstance(pa, Mapping) else None
    if not isinstance(hc, Mapping) or hc.get("prespecified_cells_complete") is not True:
        gaps.append("pillar_a_prespecified_cells_incomplete")
    pc = res_obj.get("pillar_c")
    c4 = pc.get("c4_act2") if isinstance(pc, Mapping) else None
    c4_cov = c4.get("coverage_summary") if isinstance(c4, Mapping) else None
    if not isinstance(c4_cov, Mapping):
        gaps.append("missing_c4_coverage_summary")
    else:
        if not _is_exact_int(c4_cov.get("malformed_runs_quarantined")) or c4_cov["malformed_runs_quarantined"] != 0:
            gaps.append(f"malformed_runs_quarantined={c4_cov.get('malformed_runs_quarantined')!r}")
        if not _is_exact_int(c4_cov.get("outcome_verified_count")) or c4_cov["outcome_verified_count"] != len(FROZEN_CORPUS_RUN_NAMES):
            gaps.append(f"outcome_verified_count={c4_cov.get('outcome_verified_count')!r}")
        if c4_cov.get("cell_denominator_scope") != "frozen_148_roster":
            gaps.append(f"cell_denominator_scope={c4_cov.get('cell_denominator_scope')!r}")
    return gaps


def _normalize_c4_for_numerical_compare(c4: Mapping[str, Any]) -> dict[str, Any]:
    """Normalize transient Act II cache-hit vs cold-computed source labels before tolerance comparison."""
    out = dict(c4)
    rows = out.get("per_run_act2")
    if isinstance(rows, list):
        norm_rows = []
        for r in rows:
            if isinstance(r, Mapping):
                d = dict(r)
                for k in ("source_kind", "fixed_horizon_d400_source"):
                    if d.get(k) == "offline_backfill_computed":
                        d[k] = "offline_backfill_cache"
                norm_rows.append(d)
            else:
                norm_rows.append(r)
        out["per_run_act2"] = norm_rows
    return out


def _load_authenticated_issued_reference(reference_dir: Path = DOCS_V112_DIR) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Load & cryptographically authenticate the issued reference results JSON and `runs_master.csv` against code pins (Sol/Opus R24 P0-1)."""
    ref_json_path = reference_dir / "eridu-v11.2-results.json"
    ref_rm_path = reference_dir / "tables" / "runs_master.csv"
    if not ref_json_path.is_file() or not ref_rm_path.is_file():
        raise RuntimeError(f"Authenticated issued reference artifacts missing in {reference_dir}")
    ref_json_bytes = ref_json_path.read_bytes()
    if hashlib.sha256(ref_json_bytes).hexdigest() != TRUSTED_ISSUED_RESULTS_JSON_SHA256:
        raise RuntimeError(
            f"Issued reference results JSON in {reference_dir} failed cryptographic authentication against TRUSTED_ISSUED_RESULTS_JSON_SHA256"
        )
    ref_rm_bytes = ref_rm_path.read_bytes()
    if hashlib.sha256(ref_rm_bytes).hexdigest() != TRUSTED_RUNS_MASTER_SHA256:
        raise RuntimeError(
            f"Issued reference runs_master.csv in {reference_dir} failed cryptographic authentication against TRUSTED_RUNS_MASTER_SHA256"
        )
    ref_res = _loads_strict_json(ref_json_bytes.decode("utf-8", errors="strict"))
    ref_rm: dict[str, dict[str, Any]] = {}
    for row in csv.DictReader(io.StringIO(ref_rm_bytes.decode("utf-8", errors="strict"))):
        rn = row["run_name"]
        ref_rm[rn] = {
            "run_name": rn,
            "model": row["model"],
            "cohort_group": row["cohort_group"],
            "backend": row["backend"],
            "n": _parse_strict_csv_int(row["n"], f"ref_runs_master[{rn}].n"),
            "seed": row["seed"],
            "rules_cohort": row["rules_cohort"],
            "completion_date_utc": row["completion_date_utc"],
            "score": _parse_strict_csv_int(row["score"], f"ref_runs_master[{rn}].score"),
            "per_agent": _parse_strict_csv_float(row["per_agent"], f"ref_runs_master[{rn}].per_agent"),
            "wealth": _parse_strict_csv_int(row["wealth"], f"ref_runs_master[{rn}].wealth"),
            "n_buildings_d100": _parse_strict_csv_int(row["n_buildings_d100"], f"ref_runs_master[{rn}].n_buildings_d100"),
            "committed_failed_wakes": _parse_strict_csv_int(row["committed_failed_wakes"], f"ref_runs_master[{rn}].committed_failed_wakes"),
            "aborted_tries": _parse_strict_csv_int(row["aborted_tries"], f"ref_runs_master[{rn}].aborted_tries"),
            "pin_mismatch_count": _parse_strict_csv_int(row["pin_mismatch_count"], f"ref_runs_master[{rn}].pin_mismatch_count"),
        }
    return ref_res, ref_rm


def _validate_results_payload_consistency(
    release_dir: Path,
    *,
    expected_version: str,
    expected_publication_mode: str,
    actual_artifacts: Mapping[str, Mapping[str, Any]] | None = None,
    raw_bytes_by_rel: Mapping[str, bytes] | None = None,
    allow_figure_rerender_fallback: bool = False,
    numerical_mode: bool = False,
    historical_predecessor_mode: bool = False,
    stats_out: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Parse `eridu-v11.2-results.json` strictly (closed canonical schema, no dup keys, no NaN/Inf/float-overflow)
    and recompute/reconcile ALL evidence values: code-pinned controls, replays bound to run scores, Pillar A
    ratios/shortfalls/counts/model aggregates, Pillar B Coasean hurdles, Pillar C1..C3 cross-table values,
    shared C4 Act II cell & D400 derivations, all 7 exported CSVs, and rendered Markdown bytes (Sol/Opus R17-R18)."""

    def _get_rel_bytes(rel: str) -> bytes:
        if raw_bytes_by_rel is not None and rel in raw_bytes_by_rel:
            return raw_bytes_by_rel[rel]
        return (release_dir / rel).read_bytes()

    raw_bytes = _get_rel_bytes("eridu-v11.2-results.json")
    if b"\r" in raw_bytes:
        raise RuntimeError(f"Results JSON contains CR/CRLF bytes (canonical LF required) in {release_dir}")
    try:
        raw_text = raw_bytes.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise RuntimeError(f"Results JSON is not valid UTF-8 in {release_dir}: {exc}") from exc
    res_obj = _loads_strict_json(raw_text)
    if not isinstance(res_obj, dict):
        raise RuntimeError(f"Results JSON must be a JSON object in {release_dir}")
    if res_obj.get("version") != expected_version or not _is_valid_release_version(
        res_obj.get("version"), publication_mode=expected_publication_mode
    ):
        raise RuntimeError(
            f"Results JSON version mismatch or non-canonical version in {release_dir}: {res_obj.get('version')!r} (expected {expected_version!r})"
        )
    if res_obj.get("publication_mode") != expected_publication_mode:
        raise RuntimeError(
            f"Results JSON publication_mode mismatch in {release_dir}: {res_obj.get('publication_mode')!r} != {expected_publication_mode!r}"
        )
    exp_allow_inc = expected_publication_mode != "canonical_complete"
    if res_obj.get("allow_incomplete_publish") is not exp_allow_inc:
        raise RuntimeError(
            f"Results JSON allow_incomplete_publish mismatch in {release_dir}: "
            f"{res_obj.get('allow_incomplete_publish')!r} != {exp_allow_inc!r}"
        )

    # Reconcile `csv_sha256` against actual CSV artifact hashes inside `release_dir/tables/`!
    csv_shas_declared = res_obj.get("csv_sha256")
    if not isinstance(csv_shas_declared, Mapping) or set(csv_shas_declared.keys()) != set(EXPECTED_CSV_FILES):
        raise RuntimeError(f"Results JSON `csv_sha256` missing or mismatched keys in {release_dir}")
    disk_csv_shas: dict[str, str] = {}
    for fname in EXPECTED_CSV_FILES:
        decl_sha = csv_shas_declared.get(fname)
        if not _is_hex64_str(decl_sha):
            raise RuntimeError(f"Results JSON `csv_sha256[{fname!r}]` is not a valid 64-hex digest in {release_dir}")
        if actual_artifacts is not None and f"tables/{fname}" in actual_artifacts:
            disk_sha = actual_artifacts[f"tables/{fname}"]["sha256"]
        else:
            disk_sha = hashlib.sha256(_get_rel_bytes(f"tables/{fname}")).hexdigest()
        if decl_sha != disk_sha:
            raise RuntimeError(
                f"Results JSON `csv_sha256[{fname!r}]` disagrees with on-disk CSV SHA-256 in {release_dir}: "
                f"{decl_sha} != {disk_sha}"
            )
        disk_csv_shas[fname] = disk_sha

    # Authenticated retained historical predecessors (manifest SHA-256 already matched against
    # `TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256`) are verified against their OWN manifest, inventory,
    # UTF-8/LF, PNG decodability, and results<->CSV digests rather than current-generation scientific pins (Sol R26 P1-3).
    if historical_predecessor_mode:
        return res_obj

    if numerical_mode and expected_publication_mode != "canonical_complete":
        gaps = _diagnostic_numerical_completeness_gaps(res_obj)
        if gaps:
            if stats_out is not None:
                stats_out["incomplete_evidence_gaps"] = gaps
                stats_out["numerical_status"] = "incomplete_evidence_unverifiable"
                stats_out["local_figures_rendered"] = 0
                stats_out["reference_compared"] = False
            return res_obj

    if expected_publication_mode == "canonical_complete" or numerical_mode:
        ref_res_auth: dict[str, Any] | None = None
        ref_rm_auth: dict[str, dict[str, Any]] | None = None
        if numerical_mode:
            ref_res_auth, ref_rm_auth = _load_authenticated_issued_reference(DOCS_V112_DIR)
        # 0. Closed top-level schema & exact figure inventory (Opus R18 P1-4)
        res_keys = set(res_obj.keys())
        if res_keys != EXPECTED_CANONICAL_RESULTS_KEYS:
            extra_k = sorted(res_keys - EXPECTED_CANONICAL_RESULTS_KEYS)
            missing_k = sorted(EXPECTED_CANONICAL_RESULTS_KEYS - res_keys)
            raise RuntimeError(
                f"Canonical results JSON top-level key mismatch in {release_dir}: extra={extra_k}, missing={missing_k}"
            )
        if res_obj.get("figures") != list(EXPECTED_PNG_FILES):
            raise RuntimeError(f"Canonical results JSON figures inventory mismatch in {release_dir}")

        # 0b. Closed `environment` metadata & strict declared C2 tolerance policy
        env_obj = res_obj.get("environment")
        expected_env_keys = {
            "python_version", "platform", "machine", "tiktoken_version",
            "numpy_version", "matplotlib_version", "numpy_blas", "numpy_lapack",
            "c2_ols_fp_repro_tolerance", "c2_ols_fp_repro_tolerance_kind", "c2_ols_fp_repro_verified_scope",
        }
        if not isinstance(env_obj, Mapping) or set(env_obj.keys()) != expected_env_keys:
            raise RuntimeError(f"Canonical results JSON environment schema mismatch in {release_dir}")
        for ek in ("python_version", "platform", "machine", "tiktoken_version", "numpy_version", "matplotlib_version", "numpy_blas", "numpy_lapack"):
            ev = env_obj.get(ek)
            if not isinstance(ev, str) or not ev.strip() or len(ev) > 128 or "\n" in ev or "\r" in ev or "`" in ev:
                raise RuntimeError(f"Canonical results JSON environment[{ek!r}] invalid in {release_dir}")
        if (
            not isinstance(env_obj.get("c2_ols_fp_repro_tolerance"), float)
            or env_obj["c2_ols_fp_repro_tolerance"] != 1e-12
            or env_obj.get("c2_ols_fp_repro_tolerance_kind") != "absolute"
            or env_obj.get("c2_ols_fp_repro_verified_scope") != "exact_match_on_recorded_reference_runtime;cross_build_abs_tolerance_1e-12"
        ):
            raise RuntimeError(f"Canonical results JSON environment C2 tolerance policy mismatch in {release_dir}")
        if not numerical_mode and canonical_record_sha256(env_obj) != TRUSTED_ENVIRONMENT_SHA256:
            raise RuntimeError(f"Canonical results JSON environment runtime digest mismatch vs frozen pin in {release_dir}")

        # 1. Protected manifest zero-mutation, strict type-identical before/after check, closed schema, raw LF/CRLF digest check, & cross-platform LF pin (Sol R20/R21 P0-1/P0-2, Sol R27 P1-1)
        mb = res_obj.get("protected_manifest_before")
        ma = res_obj.get("protected_manifest_after")
        expected_pm_keys = {
            "manifest_scope", "rules_sha256", "eridu_sources_raw_sha256", "eridu_sources_lf_sha256",
            "aux_engine_raw_sha256", "aux_engine_lf_sha256", "corpus_json_sha256", "corpus_json_lf_sha256",
            "runs_file_count", "runs_manifest_scope", "runs_manifest_sha256",
        }
        if (
            not isinstance(mb, Mapping)
            or not isinstance(ma, Mapping)
            or not _strict_value_equal(mb, ma, rel_tol=0.0, abs_tol=0.0)
            or set(mb.keys()) != expected_pm_keys
            or set(ma.keys()) != expected_pm_keys
            or mb.get("rules_sha256") != CANONICAL_RULES_SHA256
            or ma.get("rules_sha256") != CANONICAL_RULES_SHA256
        ):
            raise RuntimeError(f"Canonical results JSON failed protected-manifest immutability check in {release_dir}")
        src_lf = mb.get("eridu_sources_lf_sha256")
        src_raw = mb.get("eridu_sources_raw_sha256")
        aux_lf = mb.get("aux_engine_lf_sha256")
        aux_raw = mb.get("aux_engine_raw_sha256")
        if (
            not isinstance(src_lf, Mapping) or not isinstance(src_raw, Mapping)
            or set(src_raw.keys()) != set(src_lf.keys())
            or not isinstance(aux_lf, Mapping) or not isinstance(aux_raw, Mapping)
            or set(aux_raw.keys()) != set(aux_lf.keys())
            or mb.get("manifest_scope") != "checkout_local_mutation_guard_with_cross_platform_lf_digests"
            or ma.get("manifest_scope") != "checkout_local_mutation_guard_with_cross_platform_lf_digests"
            or mb.get("runs_manifest_scope") != "checkout_local_path_size_mtime_ns"
            or ma.get("runs_manifest_scope") != "checkout_local_path_size_mtime_ns"
            or not _is_hex64_str(mb.get("runs_manifest_sha256"))
            or not _is_hex64_str(ma.get("runs_manifest_sha256"))
            or not _is_exact_int(mb.get("runs_file_count")) or mb["runs_file_count"] < 284
            or not _is_exact_int(ma.get("runs_file_count")) or ma["runs_file_count"] < 284
            or canonical_protected_manifest_sha256(mb) != canonical_protected_manifest_sha256(ma)
            or (not numerical_mode and mb.get("runs_manifest_sha256") != TRUSTED_RUNS_MANIFEST_SHA256)
            or (not numerical_mode and ma.get("runs_manifest_sha256") != TRUSTED_RUNS_MANIFEST_SHA256)
            or (not numerical_mode and canonical_protected_manifest_sha256(mb) != TRUSTED_PROTECTED_MANIFEST_SHA256)
            or (not numerical_mode and canonical_protected_manifest_sha256(ma) != TRUSTED_PROTECTED_MANIFEST_SHA256)
            or (
                numerical_mode
                and ref_res_auth is not None
                and (
                    mb.get("eridu_sources_lf_sha256") != ref_res_auth["protected_manifest_before"]["eridu_sources_lf_sha256"]
                    or mb.get("aux_engine_lf_sha256") != ref_res_auth["protected_manifest_before"]["aux_engine_lf_sha256"]
                    or mb.get("corpus_json_lf_sha256") != ref_res_auth["protected_manifest_before"]["corpus_json_lf_sha256"]
                )
            )
            or mb.get("corpus_json_sha256") not in (mb.get("corpus_json_lf_sha256"), TRUSTED_CORPUS_JSON_CRLF_SHA256)
            or not all(src_raw[k] in (src_lf[k], TRUSTED_ERIDU_SOURCES_CRLF_SHA256.get(k)) for k in src_lf)
            or not all(aux_raw[k] in (aux_lf[k], TRUSTED_AUX_ENGINE_CRLF_SHA256.get(k)) for k in aux_lf)
        ):
            raise RuntimeError(f"Canonical results JSON protected-manifest digest pin mismatch in {release_dir}")

        # 1b. Parse & validate `runs_master.csv` & `wealth_accounting.csv` FIRST from single-read buffers
        #     enforcing exact row width (no extra/missing columns; Sol R19 P1-3), subcomponents, AND code-pinned
        #     frozen corpus digests (Sol R18/R19 P0-1, Opus R18/R19)!
        try:
            rm_text = _get_rel_bytes("tables/runs_master.csv").decode("utf-8", errors="strict")
        except UnicodeDecodeError as exc:
            raise RuntimeError(f"runs_master.csv is not valid UTF-8 in {release_dir}: {exc}") from exc
        rm_reader = csv.DictReader(io.StringIO(rm_text), restkey="__extra__", restval=None)
        if tuple(rm_reader.fieldnames or ()) != RUNS_MASTER_FIELDS:
            raise RuntimeError(f"runs_master.csv header mismatch in {release_dir}")
        rm_parsed: dict[str, dict[str, Any]] = {}
        for rm_row in rm_reader:
            if "__extra__" in rm_row or any(rm_row.get(f) is None for f in RUNS_MASTER_FIELDS):
                raise RuntimeError(f"runs_master.csv row width mismatch for {rm_row.get('run_name')!r} in {release_dir}")
            rn = rm_row["run_name"]
            if not isinstance(rn, str) or not rn or rn in rm_parsed:
                raise RuntimeError(f"Duplicate or invalid run_name {rn!r} in runs_master.csv in {release_dir}")
            n_val = _parse_strict_csv_int(rm_row["n"], f"runs_master[{rn}].n")
            sc_val = _parse_strict_csv_int(rm_row["score"], f"runs_master[{rn}].score")
            pa_val = _parse_strict_csv_float(rm_row["per_agent"], f"runs_master[{rn}].per_agent")
            wl_val = _parse_strict_csv_int(rm_row["wealth"], f"runs_master[{rn}].wealth")
            nb_val = _parse_strict_csv_int(rm_row["n_buildings_d100"], f"runs_master[{rn}].n_buildings_d100")
            cfw_val = _parse_strict_csv_int(rm_row["committed_failed_wakes"], f"runs_master[{rn}].committed_failed_wakes")
            abt_val = _parse_strict_csv_int(rm_row["aborted_tries"], f"runs_master[{rn}].aborted_tries")
            pm_val = _parse_strict_csv_int(rm_row["pin_mismatch_count"], f"runs_master[{rn}].pin_mismatch_count")
            model_s = rm_row["model"]
            exp_cg = "primary_solo_anchored" if model_s in PRIMARY_MODELS else "swarm_only"
            if (
                n_val < 1
                or sc_val <= 0
                or nb_val < 0
                or cfw_val < 0
                or abt_val < 0
                or pm_val < 0
                or not math.isclose(pa_val, float(sc_val) / float(n_val), rel_tol=1e-9, abs_tol=1e-9)
                or rm_row["cohort_group"] != exp_cg
                or not rm_row["backend"].strip()
                or not rm_row["seed"].strip()
                or not rm_row["rules_cohort"].strip()
                or not rm_row["completion_date_utc"].strip()
            ):
                raise RuntimeError(f"Invalid runs_master.csv row invariants for {rn!r} in {release_dir}")
            rm_parsed[rn] = {
                "run_name": rn,
                "model": model_s,
                "cohort_group": rm_row["cohort_group"],
                "backend": rm_row["backend"],
                "n": n_val,
                "seed": rm_row["seed"],
                "rules_cohort": rm_row["rules_cohort"],
                "completion_date_utc": rm_row["completion_date_utc"],
                "score": sc_val,
                "per_agent": pa_val,
                "wealth": wl_val,
                "n_buildings_d100": nb_val,
                "committed_failed_wakes": cfw_val,
                "aborted_tries": abt_val,
                "pin_mismatch_count": pm_val,
            }
        if set(rm_parsed.keys()) != FROZEN_CORPUS_RUN_NAMES:
            raise RuntimeError(f"runs_master.csv roster mismatch in {release_dir}")

        try:
            wa_text = _get_rel_bytes("tables/wealth_accounting.csv").decode("utf-8", errors="strict")
        except UnicodeDecodeError as exc:
            raise RuntimeError(f"wealth_accounting.csv is not valid UTF-8 in {release_dir}: {exc}") from exc
        wa_reader = csv.DictReader(io.StringIO(wa_text), restkey="__extra__", restval=None)
        if tuple(wa_reader.fieldnames or ()) != WEALTH_ACCOUNTING_FIELDS:
            raise RuntimeError(f"wealth_accounting.csv header mismatch in {release_dir}")
        wa_parsed: dict[str, dict[str, Any]] = {}
        for wa_row in wa_reader:
            if "__extra__" in wa_row or any(wa_row.get(f) is None for f in WEALTH_ACCOUNTING_FIELDS):
                raise RuntimeError(f"wealth_accounting.csv row width mismatch for {wa_row.get('run_name')!r} in {release_dir}")
            rn = wa_row["run_name"]
            if rn in wa_parsed or rn not in rm_parsed:
                raise RuntimeError(f"Duplicate or unknown run_name {rn!r} in wealth_accounting.csv in {release_dir}")
            rm_rec = rm_parsed[rn]
            wa_n = _parse_strict_csv_int(wa_row["n"], f"wealth_accounting[{rn}].n")
            wa_sc = _parse_strict_csv_int(wa_row["score"], f"wealth_accounting[{rn}].score")
            city_res = _parse_strict_csv_int(wa_row["city_residual"], f"wealth_accounting[{rn}].city_residual")
            seat_res = _parse_strict_csv_int(wa_row["max_seat_residual"], f"wealth_accounting[{rn}].max_seat_residual")
            escrow_res = _parse_strict_csv_int(wa_row["max_project_escrow_residual"], f"wealth_accounting[{rn}].max_project_escrow_residual")
            xfer_net = _parse_strict_csv_int(wa_row["inter_agent_transfers_net"], f"wealth_accounting[{rn}].inter_agent_transfers_net")
            trader_diff = _parse_strict_csv_int(wa_row["trader_reconciliation_diff"], f"wealth_accounting[{rn}].trader_reconciliation_diff")
            castle_delta = _parse_strict_csv_int(wa_row["castle_valuation_delta"], f"wealth_accounting[{rn}].castle_valuation_delta")
            if (
                wa_row["model"] != rm_rec["model"]
                or wa_n != rm_rec["n"]
                or wa_row["seed"] != rm_rec["seed"]
                or wa_sc != rm_rec["score"]
                or city_res != 0
                or seat_res != 0
                or escrow_res != 0
                or xfer_net != 0
                or trader_diff != 0
                or castle_delta != 0
            ):
                raise RuntimeError(f"Cross-artifact accounting mismatch for {rn!r} in wealth_accounting.csv in {release_dir}")
            buckets_i = {col: _parse_strict_csv_int(wa_row[col], f"wealth_accounting[{rn}].{col}") for col in WEALTH_BUCKET_CSV_COLS}
            if sum(buckets_i.values()) != wa_sc:
                raise RuntimeError(f"Wealth accounting bucket sum != score for {rn!r} in {release_dir}")
            reg_tax = _parse_strict_csv_int(wa_row["regular_house_tax"], f"wealth_accounting[{rn}].regular_house_tax")
            gh_tax = _parse_strict_csv_int(wa_row["great_house_private_tax"], f"wealth_accounting[{rn}].great_house_private_tax")
            gh_cons = _parse_strict_csv_int(wa_row["great_house_consumption"], f"wealth_accounting[{rn}].great_house_consumption")
            sea_arb = _parse_strict_csv_int(wa_row["sea_trader_arbitrage"], f"wealth_accounting[{rn}].sea_trader_arbitrage")
            tav_arb = _parse_strict_csv_int(wa_row["tavern_arbitrage"], f"wealth_accounting[{rn}].tavern_arbitrage")
            pil_arb = _parse_strict_csv_int(wa_row["pilgrims_arbitrage"], f"wealth_accounting[{rn}].pilgrims_arbitrage")
            pub_mon_prem = _parse_strict_csv_int(wa_row["public_monument_civic_premium"], f"wealth_accounting[{rn}].public_monument_civic_premium")
            gh_bv_prem = _parse_strict_csv_int(wa_row["great_house_bv_premium"], f"wealth_accounting[{rn}].great_house_bv_premium")
            gross_inv = _parse_strict_csv_int(wa_row["gross_building_investment"], f"wealth_accounting[{rn}].gross_building_investment")
            demo_ref = _parse_strict_csv_int(wa_row["demolition_refunds"], f"wealth_accounting[{rn}].demolition_refunds")
            gross_give = _parse_strict_csv_int(wa_row["gross_give_volume"], f"wealth_accounting[{rn}].gross_give_volume")
            gross_take = _parse_strict_csv_int(wa_row["gross_take_volume"], f"wealth_accounting[{rn}].gross_take_volume")
            gh_cnt = _parse_strict_csv_int(wa_row["great_house_count"], f"wealth_accounting[{rn}].great_house_count")
            wt_cnt = _parse_strict_csv_int(wa_row["watchtower_count"], f"wealth_accounting[{rn}].watchtower_count")
            ex_ord_u = _parse_strict_csv_int(wa_row["ex_order_uncompounded_score"], f"wealth_accounting[{rn}].ex_order_uncompounded_score")
            ex_ord_ws = (
                None
                if wa_row["ex_order_wealth_scaled_score"] == ""
                else _parse_strict_csv_float(wa_row["ex_order_wealth_scaled_score"], f"wealth_accounting[{rn}].ex_order_wealth_scaled_score")
            )
            ex_gh = _parse_strict_csv_int(wa_row["ex_great_house_score"], f"wealth_accounting[{rn}].ex_great_house_score")
            gh_direct = gh_tax + gh_cons + gh_bv_prem
            if reg_tax + gh_tax != buckets_i["house_tax_revenue"]:
                raise RuntimeError(
                    f"Wealth accounting house_tax subcomponent mismatch for {rn!r} in {release_dir}: "
                    f"{reg_tax}+{gh_tax} != {buckets_i['house_tax_revenue']}"
                )
            if sea_arb + tav_arb + pil_arb != buckets_i["net_trader_arbitrage"]:
                raise RuntimeError(
                    f"Wealth accounting trader_arbitrage subcomponent mismatch for {rn!r} in {release_dir}: "
                    f"{sea_arb}+{tav_arb}+{pil_arb} != {buckets_i['net_trader_arbitrage']}"
                )
            if ex_ord_u != wa_sc - buckets_i["net_commission_surplus"]:
                raise RuntimeError(
                    f"Wealth accounting ex_order_uncompounded_score mismatch for {rn!r} in {release_dir}"
                )
            if ex_gh != wa_sc - gh_direct:
                raise RuntimeError(
                    f"Wealth accounting ex_great_house_score mismatch for {rn!r} in {release_dir}"
                )
            if gh_cnt < 0 or wt_cnt < 0 or gross_inv < 0 or demo_ref < 0 or gross_give < 0 or gross_take < 0:
                raise RuntimeError(f"Wealth accounting negative count/volume for {rn!r} in {release_dir}")
            if gh_cnt == 0 and (gh_tax != 0 or gh_cons != 0 or gh_bv_prem != 0):
                raise RuntimeError(f"Wealth accounting non-zero Great House flow with great_house_count=0 for {rn!r} in {release_dir}")
            wa_parsed[rn] = {
                "buckets": buckets_i,
                "great_house_private_tax": gh_tax,
                "great_house_consumption": gh_cons,
                "great_house_bv_premium": gh_bv_prem,
                "public_monument_civic_premium": pub_mon_prem,
                "great_house_direct_attributable_total": gh_direct,
                "great_house_count": gh_cnt,
                "watchtower_count": wt_cnt,
                "gross_give_volume": gross_give,
                "gross_take_volume": gross_take,
                "ex_order_uncompounded_score": ex_ord_u,
                "ex_order_wealth_scaled_score": ex_ord_ws,
                "ex_great_house_score": ex_gh,
                "invariants": {
                    "city_residual": city_res,
                    "max_seat_residual": seat_res,
                    "max_project_escrow_residual": escrow_res,
                    "inter_agent_transfers_net": xfer_net,
                    "trader_reconciliation_diff": trader_diff,
                    "castle_valuation_delta": castle_delta,
                },
            }
        if set(wa_parsed.keys()) != FROZEN_CORPUS_RUN_NAMES:
            raise RuntimeError(f"wealth_accounting.csv roster mismatch in {release_dir}")
        # Cryptographically bind `runs_master.csv` & `wealth_accounting.csv` to frozen corpus pins (Sol R19 P0-1);
        # in numerical mode, verify exact integer equality & rel_tol=1e-12 on `runs_master.csv` floats vs authenticated reference!
        if not numerical_mode:
            if disk_csv_shas["runs_master.csv"] != TRUSTED_RUNS_MASTER_SHA256:
                raise RuntimeError(
                    f"Canonical runs_master.csv digest mismatch vs frozen corpus pin in {release_dir}: "
                    f"{disk_csv_shas['runs_master.csv']} != {TRUSTED_RUNS_MASTER_SHA256}"
                )
        elif ref_rm_auth is not None and not _strict_value_equal(rm_parsed, ref_rm_auth, rel_tol=1e-12, abs_tol=1e-12):
            raise RuntimeError(f"Numerical verification runs_master.csv mismatch vs issued reference in {release_dir}")
        if disk_csv_shas["wealth_accounting.csv"] != TRUSTED_WEALTH_ACCOUNTING_SHA256:
            raise RuntimeError(
                f"Canonical wealth_accounting.csv digest mismatch vs frozen corpus pin in {release_dir}: "
                f"{disk_csv_shas['wealth_accounting.csv']} != {TRUSTED_WEALTH_ACCOUNTING_SHA256}"
            )

        # 2. Provenance quiescence, census, excluded run identities, campaign summaries, equivalence constant,
        #    full-path replay evidence, closed schemas & full canonical provenance pin (Sol R20 P0-1/P0-2, Opus R20 P1-1/P1-4)!
        prov = res_obj.get("provenance")
        expected_prov_keys = {
            "quiescence_preflight", "runner_internal_retries_source", "system_manual_sha256_audit",
            "campaign_date_summary", "census", "excluded_runs", "campaign_grid",
            "resolved_pins_by_model_cohort", "bb110f_n_ge_3_bridge_runs", "cohort_git_diff_files",
            "equivalence_statement", "full_path_replays_status", "full_path_replays",
        }
        if not isinstance(prov, Mapping) or set(prov.keys()) != expected_prov_keys:
            raise RuntimeError(f"Canonical results JSON missing or malformed provenance object in {release_dir}")
        quiesc = prov.get("quiescence_preflight")
        expected_quiesc_keys = {"status", "sqlite_files_checked", "sidecars_found", "non_rollback_headers_found"}
        if (
            not isinstance(quiesc, Mapping)
            or set(quiesc.keys()) != expected_quiesc_keys
            or quiesc.get("status") != "quiescent_rollback_journal_verified"
            or not _is_exact_int(quiesc.get("sqlite_files_checked")) or quiesc["sqlite_files_checked"] != 156
            or not _is_exact_int(quiesc.get("sidecars_found")) or quiesc["sidecars_found"] != 0
            or not _is_exact_int(quiesc.get("non_rollback_headers_found")) or quiesc["non_rollback_headers_found"] != 0
        ):
            raise RuntimeError(f"Canonical results JSON failed quiescence_preflight check in {release_dir}")
        if prov.get("full_path_replays_status") != "VERIFIED":
            raise RuntimeError(f"Canonical results JSON missing VERIFIED full_path_replays_status in {release_dir}")
        replays = prov.get("full_path_replays")
        if not isinstance(replays, list) or len(replays) != len(PRESPECIFIED_REPLAY_EVIDENCE):
            raise RuntimeError(f"Canonical results JSON missing 4 full_path_replays evidence rows in {release_dir}")
        replay_names: set[str] = set()
        for rep in replays:
            if not isinstance(rep, Mapping):
                raise RuntimeError(f"Malformed replay row in {release_dir}")
            rname = rep.get("run_name")
            if not isinstance(rname, str) or rname not in PRESPECIFIED_REPLAY_EVIDENCE or rname in replay_names:
                raise RuntimeError(f"Duplicate or invalid replay run_name {rname!r} in {release_dir}")
            replay_names.add(rname)
            exp_wake, exp_lookup = PRESPECIFIED_REPLAY_EVIDENCE[rname]
            rm_rep = rm_parsed[rname]
            if (
                not _is_exact_int(rep.get("days_matched")) or rep["days_matched"] != 100
                or rep.get("final_state_canonical_json_equal") is not True
                or rep.get("final_state_bit_equal") is not True
                or not _is_exact_int(rep.get("final_score")) or rep["final_score"] != rm_rep["score"]
                or not _is_exact_int(rep.get("n")) or rep["n"] != rm_rep["n"]
                or rep.get("rules_cohort") != rm_rep["rules_cohort"]
                or not _is_exact_int(rep.get("wake_prompt_hashes_checked")) or rep["wake_prompt_hashes_checked"] != exp_wake
                or not _is_exact_int(rep.get("wake_prompt_hashes_matched")) or rep["wake_prompt_hashes_matched"] != exp_wake
                or not _is_exact_int(rep.get("lookup_prompt_hashes_checked")) or rep["lookup_prompt_hashes_checked"] != exp_lookup
                or not _is_exact_int(rep.get("lookup_prompt_hashes_matched")) or rep["lookup_prompt_hashes_matched"] != exp_lookup
                or not _is_exact_int(rep.get("lookup_steps_replayed")) or rep["lookup_steps_replayed"] != exp_lookup
            ):
                raise RuntimeError(f"Canonical results JSON replay verification failed for {rname!r} in {release_dir}")
        if replay_names != PRESPECIFIED_REPLAY_RUN_NAMES:
            raise RuntimeError(f"Canonical results JSON replay run set mismatch in {release_dir}: {sorted(replay_names)}")
        if canonical_record_sha256(replays) != TRUSTED_REPLAYS_SHA256:
            raise RuntimeError(f"Canonical results JSON replay records digest mismatch vs frozen pin in {release_dir}")

        census = prov.get("census")
        excl = prov.get("excluded_runs")
        expected_census_keys = {
            "total_top_level_sqlite", "complete_100d_runs", "excluded_runs_count",
            "primary_solo_anchored_runs", "primary_models_count", "swarm_only_runs",
            "swarm_only_models_count", "rules_cohorts", "cache_hits", "cache_misses",
        }
        exp_primary_runs = sum(1 for r in rm_parsed.values() if r["model"] in PRIMARY_MODELS)
        exp_swarm_only_runs = sum(1 for r in rm_parsed.values() if r["model"] in SWARM_ONLY_MODELS)
        exp_rules_cohorts = dict(sorted(Counter(r["rules_cohort"] for r in rm_parsed.values()).items()))
        if (
            not isinstance(census, Mapping)
            or set(census.keys()) != expected_census_keys
            or not isinstance(excl, list)
            or not _is_exact_int(census.get("total_top_level_sqlite")) or census["total_top_level_sqlite"] != len(rm_parsed) + len(excl)
            or not _is_exact_int(census.get("complete_100d_runs")) or census["complete_100d_runs"] != len(FROZEN_CORPUS_RUN_NAMES)
            or not _is_exact_int(census.get("excluded_runs_count")) or census["excluded_runs_count"] != len(excl)
            or len(excl) != len(FROZEN_EXCLUDED_RUNS)
            or not _is_exact_int(census.get("primary_solo_anchored_runs")) or census["primary_solo_anchored_runs"] != exp_primary_runs
            or not _is_exact_int(census.get("primary_models_count")) or census["primary_models_count"] != len(PRIMARY_MODELS)
            or not _is_exact_int(census.get("swarm_only_runs")) or census["swarm_only_runs"] != exp_swarm_only_runs
            or not _is_exact_int(census.get("swarm_only_models_count")) or census["swarm_only_models_count"] != len(SWARM_ONLY_MODELS)
            or not _strict_int_counter_dict_equal(census.get("rules_cohorts"), exp_rules_cohorts)
            or not _is_exact_int(census.get("cache_hits")) or census["cache_hits"] < 0
            or not _is_exact_int(census.get("cache_misses")) or census["cache_misses"] < 0
            or census["cache_hits"] + census["cache_misses"] != len(FROZEN_CORPUS_RUN_NAMES)
        ):
            raise RuntimeError(f"Canonical results JSON census evidence mismatch in {release_dir}")
        excl_names = [e.get("run_name") for e in excl if isinstance(e, Mapping)]
        if len(excl_names) != len(FROZEN_EXCLUDED_RUNS) or set(excl_names) != set(FROZEN_EXCLUDED_RUNS.keys()):
            raise RuntimeError(f"Canonical results JSON excluded_runs identity mismatch in {release_dir}")
        if canonical_record_sha256(excl) != TRUSTED_EXCLUDED_RUNS_SHA256:
            raise RuntimeError(f"Canonical results JSON excluded_runs full-record digest mismatch vs frozen pin in {release_dir}")

        # Recompute campaign_date_summary directly from pinned `runs_master.csv`, verify equivalence constant & full provenance pin!
        cds = prov.get("campaign_date_summary")
        if not isinstance(cds, Mapping):
            raise RuntimeError(f"Canonical results JSON missing provenance.campaign_date_summary in {release_dir}")
        rm_vals = list(rm_parsed.values())
        n_le_2_rm = [r for r in rm_vals if r["n"] <= 2]
        n_ge_3_old_rm = [r for r in rm_vals if r["n"] >= 3 and r["rules_cohort"] != "bb110f463f66"]
        bridge_rm = [r for r in rm_vals if r["rules_cohort"] == "bb110f463f66" and r["n"] >= 3]
        n_le_2_dates = sorted(r["completion_date_utc"] for r in n_le_2_rm)
        n_ge_3_old_dates = sorted(r["completion_date_utc"] for r in n_ge_3_old_rm)
        opus_br_dates = sorted(r["completion_date_utc"] for r in bridge_rm if r["model"] == "claude-opus-5-5@medium")
        fable_br_dates = sorted(r["completion_date_utc"] for r in bridge_rm if r["model"] == "claude-fable-5-2@medium")
        exp_opus_n5_coh = dict(sorted(Counter(r["rules_cohort"] for r in rm_vals if r["model"] == "claude-opus-5-5@medium" and r["n"] == 5).items()))
        exp_fable_n5_sc = {
            str(r["seed"]): r["rules_cohort"]
            for r in sorted((r for r in rm_vals if r["model"] == "claude-fable-5-2@medium" and r["n"] == 5), key=lambda x: str(x["seed"]))
        }
        exp_fable_conf = len(set(exp_fable_n5_sc.values())) > 1
        bcf = cds.get("bridge_cohort_facts")
        if (
            not _is_exact_int(cds.get("n_le_2_count")) or cds["n_le_2_count"] != len(n_le_2_rm)
            or cds.get("n_le_2_date_range_utc") != [n_le_2_dates[0], n_le_2_dates[-1]]
            or not _strict_int_counter_dict_equal(cds.get("n_le_2_cohorts"), dict(sorted(Counter(r["rules_cohort"] for r in n_le_2_rm).items())))
            or not _is_exact_int(cds.get("n_ge_3_older_cohorts_count")) or cds["n_ge_3_older_cohorts_count"] != len(n_ge_3_old_rm)
            or cds.get("n_ge_3_older_cohorts_date_range_utc") != [n_ge_3_old_dates[0], n_ge_3_old_dates[-1]]
            or not _strict_int_counter_dict_equal(cds.get("n_ge_3_older_cohorts"), dict(sorted(Counter(r["rules_cohort"] for r in n_ge_3_old_rm).items())))
            or not _is_exact_int(cds.get("bb110f_bridge_count")) or cds["bb110f_bridge_count"] != len(bridge_rm)
            or cds.get("opus_bridge_date_range_utc") != [opus_br_dates[0], opus_br_dates[-1]]
            or cds.get("fable_bridge_date_range_utc") != [fable_br_dates[0], fable_br_dates[-1]]
            or not _is_exact_int(cds.get("corpus_pin_mismatches_total")) or cds["corpus_pin_mismatches_total"] != sum(r["pin_mismatch_count"] for r in rm_vals)
            or not isinstance(bcf, Mapping)
            or not _strict_int_counter_dict_equal(bcf.get("opus_n5_cohorts"), exp_opus_n5_coh)
            or bcf.get("fable_n5_seed_cohorts") != exp_fable_n5_sc
            or bcf.get("fable_n5_confounds_seed_with_cohort") is not exp_fable_conf
        ):
            raise RuntimeError(f"Canonical results JSON provenance.campaign_date_summary disagrees with pinned runs_master.csv in {release_dir}")
        if prov.get("equivalence_statement") != PROVENANCE_EQUIVALENCE_STATEMENT:
            raise RuntimeError(f"Canonical results JSON provenance.equivalence_statement mismatch vs code constant in {release_dir}")
        if canonical_provenance_sha256(prov) != TRUSTED_PROVENANCE_CANONICAL_SHA256:
            raise RuntimeError(f"Canonical results JSON provenance full-record digest mismatch vs frozen pin in {release_dir}")

        # 3. Code-pinned deterministic StewardCastle controls (30 exact `(n, seed)` pairs + derived `by_size`; Sol R18 P0-1, Opus R18 P1-4)!
        controls = res_obj.get("controls")
        expected_ctrl_top_keys = {
            "bot_class", "bots_py_sha256", "description", "matched_seeds", "extended_seeds", "by_size", "runs",
        }
        if (
            not isinstance(controls, Mapping)
            or set(controls.keys()) != expected_ctrl_top_keys
            or controls.get("bot_class") != "eridu.bots.StewardCastle"
            or controls.get("bots_py_sha256") != TRUSTED_BOTS_PY_SHA256
            or controls.get("description") != CONTROLS_DESCRIPTION
            or controls.get("matched_seeds") != ["1", "2"]
            or controls.get("extended_seeds") != sorted(FROZEN_CONTROL_SEEDS)
        ):
            raise RuntimeError(f"Canonical results JSON controls header or bots_py_sha256 mismatch in {release_dir}")
        ctrl_runs = controls.get("runs")
        expected_ctrl_keys = {(n, s) for n in SWARM_SIZES for s in FROZEN_CONTROL_SEEDS}
        if not isinstance(ctrl_runs, list) or len(ctrl_runs) != len(expected_ctrl_keys):
            raise RuntimeError(f"Canonical results JSON controls.runs missing 30 deterministic entries in {release_dir}")
        ctrl_by_ns: dict[tuple[int, str], Mapping[str, Any]] = {}
        for cr in ctrl_runs:
            if not isinstance(cr, Mapping) or not _is_exact_int(cr.get("n")) or not isinstance(cr.get("seed"), str):
                raise RuntimeError(f"Malformed controls row in {release_dir}")
            ck = (cr["n"], cr["seed"])
            if (
                ck in ctrl_by_ns
                or not _is_exact_int(cr.get("days")) or cr["days"] != 100
                or not _is_control_record_valid(
                    cr,
                    expected_n=cr["n"],
                    expected_seed=cr["seed"],
                    expected_days=100,
                    bots_sha=TRUSTED_BOTS_PY_SHA256,
                )
            ):
                raise RuntimeError(f"Invalid, unpinned, or duplicate controls row {ck!r} in {release_dir}")
            ctrl_by_ns[ck] = cr
        if set(ctrl_by_ns.keys()) != expected_ctrl_keys:
            raise RuntimeError(f"Canonical results JSON controls key set mismatch in {release_dir}")
        exp_ctrl_by_size = _recompute_controls_by_size(ctrl_by_ns)
        if not _strict_value_equal(controls.get("by_size"), exp_ctrl_by_size):
            raise RuntimeError(f"Canonical results JSON controls.by_size disagrees with pinned control runs in {release_dir}")
        if not numerical_mode and canonical_record_sha256(controls.get("by_size")) != TRUSTED_CONTROLS_BY_SIZE_SHA256:
            raise RuntimeError(f"Canonical results JSON controls.by_size digest mismatch vs issued release pin in {release_dir}")
        if numerical_mode and ref_res_auth is not None and not _strict_value_equal(
            controls, ref_res_auth["controls"], rel_tol=1e-12, abs_tol=1e-12
        ):
            raise RuntimeError(f"Numerical verification controls mismatch vs issued reference in {release_dir}")

        # 4. Pillar A: exact identity checks PLUS full value-level recomputation from `runs_master.csv`,
        #    `wealth_accounting.csv`, and code-pinned `controls` via shared `compute_pillar_a` (Sol R18 P0-1, Opus R18 P1-2/P1-4)!
        pa = res_obj.get("pillar_a")
        if not isinstance(pa, Mapping):
            raise RuntimeError(f"Canonical results JSON missing pillar_a object in {release_dir}")
        hc = pa.get("headline_counts")
        expected_paired5_keys = {(m, s) for m in PRIMARY_MODELS for s in PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS}
        if (
            not isinstance(hc, Mapping)
            or hc.get("prespecified_cells_complete") is not True
            or not _is_exact_int(hc.get("two_world_cells_total")) or hc["two_world_cells_total"] != len(PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS)
            or not _is_exact_int(hc.get("two_world_cells_complete")) or hc["two_world_cells_complete"] != len(PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS)
            or not _is_exact_int(hc.get("singleton_cells_total")) or hc["singleton_cells_total"] != len(PRESPECIFIED_PRIMARY_SINGLETON_CELLS)
            or not _is_exact_int(hc.get("singleton_cells_complete")) or hc["singleton_cells_complete"] != len(PRESPECIFIED_PRIMARY_SINGLETON_CELLS)
            or not _is_exact_int(hc.get("paired_5x_solo_total")) or hc["paired_5x_solo_total"] != len(expected_paired5_keys)
            or not _is_exact_int(hc.get("paired_5x_solo_complete")) or hc["paired_5x_solo_complete"] != len(expected_paired5_keys)
        ):
            raise RuntimeError(f"Canonical results JSON Pillar A headline_counts mismatch in {release_dir}")

        paired5 = pa.get("paired_5x_solo_vs_shared_n5")
        if not isinstance(paired5, list) or len(paired5) != len(expected_paired5_keys):
            raise RuntimeError(f"Canonical results JSON paired_5x_solo_vs_shared_n5 count invalid in {release_dir}")
        seen_p5: set[tuple[str, str]] = set()
        for p_row in paired5:
            if not isinstance(p_row, Mapping) or not isinstance(p_row.get("model"), str) or not isinstance(p_row.get("seed"), str):
                raise RuntimeError(f"Malformed paired_5x_solo_vs_shared_n5 row in {release_dir}")
            pk = (p_row["model"], p_row["seed"])
            if pk in seen_p5 or p_row.get("status") != "ok" or not _is_finite_pos_num(p_row.get("raw_ratio")):
                raise RuntimeError(f"Duplicate or invalid paired_5x_solo_vs_shared_n5 row {pk!r} in {release_dir}")
            seen_p5.add(pk)
        if seen_p5 != expected_paired5_keys:
            raise RuntimeError(f"Canonical results JSON paired_5x_solo_vs_shared_n5 identity set mismatch in {release_dir}")

        acct_inv = pa.get("accounting_invariants_corpus")
        if (
            not isinstance(acct_inv, Mapping)
            or not _is_exact_int(acct_inv.get("runs_verified")) or acct_inv["runs_verified"] != len(FROZEN_CORPUS_RUN_NAMES)
            or not _is_exact_int(acct_inv.get("max_city_residual")) or acct_inv["max_city_residual"] != 0
            or not _is_exact_int(acct_inv.get("max_seat_residual")) or acct_inv["max_seat_residual"] != 0
            or not _is_exact_int(acct_inv.get("max_project_escrow_residual")) or acct_inv["max_project_escrow_residual"] != 0
            or not _is_exact_int(acct_inv.get("max_inter_agent_transfer_net")) or acct_inv["max_inter_agent_transfer_net"] != 0
            or not _is_exact_int(acct_inv.get("max_trader_reconciliation_diff")) or acct_inv["max_trader_reconciliation_diff"] != 0
            or not _is_exact_int(acct_inv.get("max_castle_valuation_delta")) or acct_inv["max_castle_valuation_delta"] != 0
        ):
            raise RuntimeError(f"Canonical results JSON accounting_invariants_corpus mismatch in {release_dir}")

        runs_from_csv: list[dict[str, Any]] = []
        for rn in sorted(rm_parsed):
            rm_r = rm_parsed[rn]
            wa_r = wa_parsed[rn]
            runs_from_csv.append({
                "run_name": rn,
                "model": rm_r["model"],
                "n": rm_r["n"],
                "seed": rm_r["seed"],
                "score": rm_r["score"],
                "per_agent": rm_r["per_agent"],
                "accounting": {
                    "buckets": wa_r["buckets"],
                    "sub_components": {"great_house_private_tax": wa_r["great_house_private_tax"]},
                    "monuments_detail": {
                        "great_house_count": wa_r["great_house_count"],
                        "watchtower_count": wa_r["watchtower_count"],
                    },
                    "scenarios": {
                        "ex_order_uncompounded_score": wa_r["ex_order_uncompounded_score"],
                        "ex_order_wealth_scaled_score": wa_r["ex_order_wealth_scaled_score"],
                        "ex_great_house_score": wa_r["ex_great_house_score"],
                        "great_house_direct_attributable_total": wa_r["great_house_direct_attributable_total"],
                    },
                    "invariants": dict(wa_r["invariants"]),
                },
            })
        expected_pa = compute_pillar_a(runs_from_csv, controls)
        for pa_sec in (
            "two_world_matched_cells",
            "singleton_matched_rows",
            "paired_5x_solo_vs_shared_n5",
            "headline_counts",
            "accounting_by_model",
            "extra_seed_swarm_dispersion",
            "all_models_scaling_summary",
            "accounting_invariants_corpus",
        ):
            if not _strict_value_equal(pa.get(pa_sec), expected_pa[pa_sec]):
                raise RuntimeError(
                    f"Canonical results JSON Pillar A recomputed value mismatch in `{pa_sec}` in {release_dir}"
                )
        if not _strict_value_equal(pa, expected_pa):
            raise RuntimeError(f"Canonical results JSON Pillar A payload mismatch vs recomputed evidence in {release_dir}")
        if not numerical_mode and canonical_record_sha256(pa) != TRUSTED_PILLAR_A_SHA256:
            raise RuntimeError(f"Canonical results JSON Pillar A aggregate digest mismatch vs issued release pin in {release_dir}")
        if numerical_mode and ref_res_auth is not None and not _strict_value_equal(
            pa, ref_res_auth["pillar_a"], rel_tol=1e-12, abs_tol=1e-12
        ):
            raise RuntimeError(f"Numerical verification Pillar A mismatch vs issued reference in {release_dir}")

        # 5. Pillar B: unit-interval domain bounds, full shared recomputation (`coasean_hurdles`, `cell_diagnostics`,
        #    `observability_by_n`), closed schema & code-pinned per-run evidence verification (Sol R19 P0-3, Opus R19 P1-3)!
        pb = res_obj.get("pillar_b")
        expected_pb_keys = {
            "substrate_anchor", "epistemic_note", "coasean_hurdles_two_world", "coasean_hurdles_singleton",
            "corpus_direct_delivery_state_totals", "observability_by_n", "cell_diagnostics", "per_run_mechanisms",
        }
        if not isinstance(pb, Mapping) or set(pb.keys()) != expected_pb_keys:
            raise RuntimeError(f"Canonical results JSON missing or malformed pillar_b object in {release_dir}")
        if not _strict_value_equal(pb.get("substrate_anchor"), dict(SUBSTRATE_V11_1)):
            raise RuntimeError(f"Canonical results JSON Pillar B substrate_anchor mismatch in {release_dir}")
        if pb.get("epistemic_note") != PILLAR_B_EPISTEMIC_NOTE:
            raise RuntimeError(f"Canonical results JSON Pillar B epistemic_note mismatch vs code constant in {release_dir}")
        pb_runs = pb.get("per_run_mechanisms")
        if not isinstance(pb_runs, list) or len(pb_runs) != len(FROZEN_CORPUS_RUN_NAMES):
            raise RuntimeError(f"Canonical results JSON Pillar B completeness check failed in {release_dir}")
        pb_unit_fields = (
            "prod_jsd_norm", "prod_jsd_weighted_norm", "prod_cosine_distance", "active_producer_frac",
            "cap_jsd_norm", "cap_jsd_weighted_norm", "cap_active_producer_frac",
            "delivered_peer_visibility_mean", "direct_expiry_rate", "seats_with_foreign_ast_refs_frac",
            "day1_sleep_requested_frac", "asleep_seat_day_frac", "productive_sleep_seat_day_frac",
            "inert_sleep_seat_day_frac", "manual_refusal_rate", "policy_nonclean_rate",
        )
        pb_by_name: dict[str, Mapping[str, Any]] = {}
        for mr in pb_runs:
            if not isinstance(mr, Mapping) or not isinstance(mr.get("run_name"), str) or mr["run_name"] in pb_by_name:
                raise RuntimeError(f"Malformed or duplicate Pillar B per_run_mechanisms row in {release_dir}")
            rn = mr["run_name"]
            if rn not in rm_parsed:
                raise RuntimeError(f"Unknown Pillar B run_name {rn!r} in {release_dir}")
            rm_r = rm_parsed[rn]
            wa_r = wa_parsed[rn]
            exp_bps = rm_r["n_buildings_d100"] / float(rm_r["n"])
            va_i = wa_r["buckets"]["net_production_value_added"]
            exp_tva = ((wa_r["gross_give_volume"] + wa_r["gross_take_volume"]) / float(va_i)) if va_i > 0 else None
            if (
                mr.get("model") != rm_r["model"]
                or not _is_exact_int(mr.get("n")) or mr["n"] != rm_r["n"]
                or mr.get("seed") != rm_r["seed"]
                or not _strict_value_equal(mr.get("buildings_per_seat_d100"), exp_bps)
                or not _strict_value_equal(mr.get("trade_to_value_added_ratio"), exp_tva)
            ):
                raise RuntimeError(f"Canonical results JSON Pillar B mechanism row disagrees with master/accounting for {rn!r} in {release_dir}")
            for uf in pb_unit_fields:
                uv = mr.get(uf)
                if uv is not None and (not is_finite_number(uv) or float(uv) < -1e-12 or float(uv) > 1.0 + 1e-12):
                    raise RuntimeError(f"Canonical results JSON Pillar B domain violation on {rn!r}.{uf}={uv!r} in {release_dir}")
            pb_by_name[rn] = mr
        if set(pb_by_name.keys()) != FROZEN_CORPUS_RUN_NAMES:
            raise RuntimeError(f"Canonical results JSON Pillar B per_run_mechanisms roster mismatch in {release_dir}")

        exp_pb_agg = aggregate_pillar_b_summaries(pb_runs, expected_pa)
        if not _strict_value_equal(pb.get("coasean_hurdles_two_world"), exp_pb_agg["coasean_hurdles_two_world"]):
            raise RuntimeError(f"Canonical results JSON Pillar B coasean_hurdles_two_world disagrees with Pillar A in {release_dir}")
        if not _strict_value_equal(pb.get("coasean_hurdles_singleton"), exp_pb_agg["coasean_hurdles_singleton"]):
            raise RuntimeError(f"Canonical results JSON Pillar B coasean_hurdles_singleton disagrees with Pillar A in {release_dir}")
        if not _strict_value_equal(pb.get("cell_diagnostics"), exp_pb_agg["cell_diagnostics"]):
            raise RuntimeError(f"Canonical results JSON Pillar B cell_diagnostics disagrees with per_run_mechanisms in {release_dir}")
        if not _strict_value_equal(pb.get("observability_by_n"), exp_pb_agg["observability_by_n"]):
            raise RuntimeError(f"Canonical results JSON Pillar B observability_by_n disagrees with per_run_mechanisms in {release_dir}")
        if canonical_record_sha256(pb.get("corpus_direct_delivery_state_totals")) != TRUSTED_PILLAR_B_DIRECT_DELIVERY_TOTALS_SHA256:
            raise RuntimeError(f"Canonical results JSON Pillar B corpus_direct_delivery_state_totals digest mismatch in {release_dir}")
        if not numerical_mode:
            for rn, mr in pb_by_name.items():
                if canonical_record_sha256(mr) != TRUSTED_PILLAR_B_PER_RUN_BY_NAME.get(rn):
                    raise RuntimeError(f"Canonical results JSON Pillar B per_run_mechanisms pin mismatch for {rn!r} in {release_dir}")
            if canonical_record_sha256(pb) != TRUSTED_PILLAR_B_SHA256:
                raise RuntimeError(f"Canonical results JSON Pillar B aggregate digest mismatch vs issued release pin in {release_dir}")
        elif ref_res_auth is not None and not _strict_value_equal(
            pb, ref_res_auth["pillar_b"], rel_tol=1e-12, abs_tol=1e-12
        ):
            raise RuntimeError(f"Numerical verification Pillar B mismatch vs issued reference in {release_dir}")

        # 6. Pillar C1, C2, C3: full attempt partitions, committed<=all bounds, shared recomputation (`aggregate_c1/c2/c3_summaries`),
        #    C2 weighted-FE OLS refit within declared 1e-12 tolerance, C3 unit-interval domain bounds, & frozen pins (Sol R19 P0-3, Opus R19 P1-3/P1-6)!
        pc = res_obj.get("pillar_c")
        if not isinstance(pc, Mapping) or set(pc.keys()) != {"c1_resources", "c2_channels", "c3_heterogeneity", "c4_act2"}:
            raise RuntimeError(f"Canonical results JSON missing or malformed pillar_c object in {release_dir}")
        c1 = pc.get("c1_resources")
        c2 = pc.get("c2_channels")
        c3 = pc.get("c3_heterogeneity")
        if not (isinstance(c1, Mapping) and isinstance(c2, Mapping) and isinstance(c3, Mapping)):
            raise RuntimeError(f"Canonical results JSON missing Pillar C1/C2/C3 objects in {release_dir}")
        expected_c1_keys = {
            "scope_note", "pin_coverage_audit", "corpus_attempt_audit", "cell_resource_summaries",
            "within_model_efficiency_ratios", "solo_reference_portfolios",
            "observed_pareto_frontier_total_tokens_non_agy", "observed_pareto_frontier_output_tokens_all_models",
            "per_run_resources",
        }
        if set(c1.keys()) != expected_c1_keys:
            raise RuntimeError(f"Canonical results JSON C1 schema key mismatch in {release_dir}")
        c1_pin_audit = c1.get("pin_coverage_audit")
        if not isinstance(c1_pin_audit, Mapping):
            raise RuntimeError(f"Canonical results JSON C1 missing pin_coverage_audit in {release_dir}")
        if c1.get("scope_note") != build_c1_scope_note(c1_pin_audit):
            raise RuntimeError(f"Canonical results JSON C1 scope_note mismatch vs code constant in {release_dir}")
        c1_runs = c1.get("per_run_resources")
        if not isinstance(c1_runs, list) or len(c1_runs) != len(FROZEN_CORPUS_RUN_NAMES):
            raise RuntimeError(f"Canonical results JSON C1 per_run_resources count invalid in {release_dir}")
        c1_subset_pairs = (
            ("recorded_input_tokens_all", "recorded_input_tokens_committed"),
            ("recorded_output_tokens_all", "recorded_output_tokens_committed"),
            ("recorded_total_tokens_all", "recorded_total_tokens_committed"),
            ("agy_total_tokens_inclusive_all", "agy_total_tokens_inclusive_committed"),
            ("agy_total_tokens_additive_all", "agy_total_tokens_additive_committed"),
            ("summed_receipt_seconds_all", "summed_receipt_seconds_committed"),
            ("cli_list_price_estimate_usd_all", "cli_list_price_estimate_usd_committed"),
            ("billed_api_cost_usd_all", "billed_api_cost_usd_committed"),
        )
        c1_by_name: dict[str, Mapping[str, Any]] = {}
        c1_rows_by_be: Counter[str] = Counter()
        for r1 in c1_runs:
            if not isinstance(r1, Mapping) or not isinstance(r1.get("run_name"), str) or r1["run_name"] in c1_by_name:
                raise RuntimeError(f"Malformed or duplicate C1 resource row in {release_dir}")
            rn = r1["run_name"]
            if rn not in rm_parsed:
                raise RuntimeError(f"Unknown C1 run_name {rn!r} in {release_dir}")
            rm_r = rm_parsed[rn]
            if (
                r1.get("model") != rm_r["model"]
                or r1.get("backend") != rm_r["backend"]
                or not _is_exact_int(r1.get("n")) or r1["n"] != rm_r["n"]
                or r1.get("seed") != rm_r["seed"]
                or not _is_exact_int(r1.get("score")) or r1["score"] != rm_r["score"]
                or not _strict_value_equal(r1.get("per_agent"), rm_r["per_agent"], rel_tol=1e-9, abs_tol=1e-9)
                or not _is_exact_int(r1.get("attempt_rows_total")) or r1["attempt_rows_total"] < 0
                or not _is_exact_int(r1.get("recorded_dispatch_attempts")) or r1["recorded_dispatch_attempts"] < 0
                or not _is_exact_int(r1.get("proved_ok_calls")) or r1["proved_ok_calls"] < 0
                or r1["proved_ok_calls"] > r1["recorded_dispatch_attempts"]
                or not _is_exact_int(r1.get("locally_blocked_unlaunched")) or r1["locally_blocked_unlaunched"] < 0
                or not _is_exact_int(r1.get("interrupted_placeholders")) or r1["interrupted_placeholders"] < 0
                or (r1["recorded_dispatch_attempts"] + r1["locally_blocked_unlaunched"] + r1["interrupted_placeholders"] != r1["attempt_rows_total"])
                or not _is_exact_int(r1.get("committed_try_attempts")) or r1["committed_try_attempts"] < 0
                or not _is_exact_int(r1.get("aborted_try_attempts")) or r1["aborted_try_attempts"] < 0
                or not _is_exact_int(r1.get("lookup_step_attempts")) or r1["lookup_step_attempts"] < 0
                or (r1["committed_try_attempts"] + r1["aborted_try_attempts"] != r1["attempt_rows_total"])
            ):
                raise RuntimeError(f"Cross-artifact mismatch in C1 per_run_resources for {rn!r} in {release_dir}")
            for cov_k in ("usage_coverage_rate", "cost_coverage_rate"):
                cv = r1.get(cov_k)
                if cv is not None and (not is_finite_number(cv) or float(cv) < -1e-12 or float(cv) > 1.0 + 1e-12):
                    raise RuntimeError(f"C1 coverage domain violation on {rn!r}.{cov_k}={cv!r} in {release_dir}")
            for all_k, com_k in c1_subset_pairs:
                av, cv = r1.get(all_k), r1.get(com_k)
                if av is None:
                    if cv is not None:
                        raise RuntimeError(f"C1 committed subset violation on {rn!r}.{com_k}: non-None while {all_k} is None in {release_dir}")
                else:
                    if not is_finite_number(av) or not is_finite_number(cv) or float(cv) < -1e-9 or float(cv) > float(av) + 1e-9:
                        raise RuntimeError(
                            f"C1 committed subset bound violated on {rn!r}: {com_k}={cv!r} > {all_k}={av!r} in {release_dir}"
                        )
                    if r1["aborted_try_attempts"] == 0 and not math.isclose(float(cv), float(av), rel_tol=0.0, abs_tol=1e-9):
                        raise RuntimeError(
                            f"C1 zero-aborted committed equality violated on {rn!r}: {com_k}={cv!r} != {all_k}={av!r} in {release_dir}"
                        )
            c1_rows_by_be[str(r1["backend"])] += int(r1["attempt_rows_total"])
            c1_by_name[rn] = r1
        if set(c1_by_name.keys()) != FROZEN_CORPUS_RUN_NAMES:
            raise RuntimeError(f"Canonical results JSON C1 per_run_resources roster mismatch in {release_dir}")

        c1_audit = c1.get("corpus_attempt_audit")
        if not isinstance(c1_audit, Mapping):
            raise RuntimeError(f"Canonical results JSON C1 missing corpus_attempt_audit in {release_dir}")
        exp_c1_totals = {
            "attempt_rows_total": sum(int(r1["attempt_rows_total"]) for r1 in c1_runs),
            "recorded_dispatch_attempts": sum(int(r1["recorded_dispatch_attempts"]) for r1 in c1_runs),
            "proved_ok_calls": sum(int(r1["proved_ok_calls"]) for r1 in c1_runs),
            "locally_blocked_unlaunched": sum(int(r1["locally_blocked_unlaunched"]) for r1 in c1_runs),
            "interrupted_placeholders": sum(int(r1["interrupted_placeholders"]) for r1 in c1_runs),
            "unproved_or_error_calls": sum(int(r1["recorded_dispatch_attempts"]) - int(r1["proved_ok_calls"]) for r1 in c1_runs),
        }
        for af, exp_av in exp_c1_totals.items():
            got_av = c1_audit.get(af)
            if not _is_exact_int(got_av) or got_av != exp_av:
                raise RuntimeError(f"C1 corpus_attempt_audit[{af!r}] disagrees with per_run_resources in {release_dir}: {got_av!r} != {exp_av!r}")
        if not _strict_int_counter_dict_equal(c1_audit.get("attempt_rows_by_backend"), dict(sorted(c1_rows_by_be.items()))):
            raise RuntimeError(f"C1 corpus_attempt_audit['attempt_rows_by_backend'] disagrees with per_run_resources in {release_dir}")

        exp_c1_agg = aggregate_c1_summaries(c1_runs, strict_prespecified_ids=True)
        for c1_sec in (
            "cell_resource_summaries",
            "within_model_efficiency_ratios",
            "solo_reference_portfolios",
            "observed_pareto_frontier_total_tokens_non_agy",
            "observed_pareto_frontier_output_tokens_all_models",
        ):
            if not _strict_value_equal(c1.get(c1_sec), exp_c1_agg[c1_sec]):
                raise RuntimeError(f"Canonical results JSON C1 `{c1_sec}` disagrees with per_run_resources in {release_dir}")
        if canonical_record_sha256(c1_audit) != TRUSTED_C1_CORPUS_AUDIT_SHA256:
            raise RuntimeError(f"Canonical results JSON C1 corpus_attempt_audit digest mismatch vs frozen pin in {release_dir}")
        if canonical_record_sha256(c1.get("pin_coverage_audit")) != TRUSTED_C1_PIN_COVERAGE_AUDIT_SHA256:
            raise RuntimeError(f"Canonical results JSON C1 pin_coverage_audit digest mismatch vs frozen pin in {release_dir}")
        if not numerical_mode:
            for rn, r1 in c1_by_name.items():
                if canonical_record_sha256(r1) != TRUSTED_C1_PER_RUN_BY_NAME.get(rn):
                    raise RuntimeError(f"Canonical results JSON C1 per_run_resources pin mismatch for {rn!r} in {release_dir}")
            if canonical_record_sha256(c1) != TRUSTED_C1_SHA256:
                raise RuntimeError(f"Canonical results JSON C1 aggregate digest mismatch vs issued release pin in {release_dir}")
        elif ref_res_auth is not None and not _strict_value_equal(
            c1, ref_res_auth["pillar_c"]["c1_resources"], rel_tol=1e-12, abs_tol=1e-12
        ):
            raise RuntimeError(f"Numerical verification C1 resources mismatch vs issued reference in {release_dir}")

        multi_run_names = {rn for rn, rm_r in rm_parsed.items() if rm_r["n"] >= 2}
        expected_c2_keys = {
            "causal_status", "inference_policy", "sample_accounting", "fe_world_primary",
            "fe_all_secondary", "per_model_univariate_descriptive", "channel_profiles_by_model", "per_run_channels",
        }
        expected_c3_keys = {"cross_play", "summary_by_model", "per_run_heterogeneity"}
        if set(c2.keys()) != expected_c2_keys:
            raise RuntimeError(f"Canonical results JSON C2 schema key mismatch in {release_dir}")
        if c2.get("causal_status") != C2_CAUSAL_STATUS or c2.get("inference_policy") != C2_INFERENCE_POLICY:
            raise RuntimeError(f"Canonical results JSON C2 epistemic status/policy mismatch vs code constants in {release_dir}")
        if set(c3.keys()) != expected_c3_keys:
            raise RuntimeError(f"Canonical results JSON C3 schema key mismatch in {release_dir}")
        c2_runs = c2.get("per_run_channels")
        c3_runs = c3.get("per_run_heterogeneity")
        if not isinstance(c2_runs, list) or not isinstance(c3_runs, list):
            raise RuntimeError(f"Canonical results JSON C2/C3 per-run lists missing in {release_dir}")
        c2_by_name: dict[str, Mapping[str, Any]] = {}
        for r2 in c2_runs:
            if not isinstance(r2, Mapping) or not isinstance(r2.get("run_name"), str) or r2["run_name"] in c2_by_name:
                raise RuntimeError(f"Malformed or duplicate C2 channel row in {release_dir}")
            rn = r2["run_name"]
            if rn not in multi_run_names:
                raise RuntimeError(f"Unexpected C2 channel run_name {rn!r} in {release_dir}")
            rm_r = rm_parsed[rn]
            wa_r = wa_parsed[rn]
            if (
                r2.get("model") != rm_r["model"]
                or not _is_exact_int(r2.get("n")) or r2["n"] != rm_r["n"]
                or r2.get("seed") != rm_r["seed"]
                or not _strict_value_equal(r2.get("per_agent"), rm_r["per_agent"], rel_tol=1e-9, abs_tol=1e-9)
                or not _strict_value_equal(r2.get("z_log_per_agent"), math.log(rm_r["per_agent"]), rel_tol=1e-12, abs_tol=1e-12)
                or not _strict_value_equal(r2.get("gross_give_volume_per_seat"), wa_r["gross_give_volume"] / float(rm_r["n"]))
                or not _strict_value_equal(r2.get("gross_take_volume_per_seat"), wa_r["gross_take_volume"] / float(rm_r["n"]))
            ):
                raise RuntimeError(f"Cross-artifact mismatch in C2 per_run_channels for {rn!r} in {release_dir}")
            c2_by_name[rn] = r2
        if set(c2_by_name.keys()) != multi_run_names:
            raise RuntimeError(f"Canonical results JSON C2 per_run_channels roster mismatch in {release_dir}")
        few = c2.get("fe_world_primary")
        fea = c2.get("fe_all_secondary")
        if (
            not isinstance(few, Mapping) or not _is_exact_int(few.get("n_retained_rows")) or few["n_retained_rows"] != 76
            or not isinstance(fea, Mapping) or not _is_exact_int(fea.get("n_retained_rows")) or fea["n_retained_rows"] != 96
        ):
            raise RuntimeError(f"Canonical results JSON C2/C3 roster or FE sample mismatch in {release_dir}")
        exp_c2_agg = aggregate_c2_summaries(c2_runs)
        for c2_sec in (
            "sample_accounting",
            "fe_world_primary",
            "fe_all_secondary",
            "per_model_univariate_descriptive",
        ):
            if not _strict_value_equal(c2.get(c2_sec), exp_c2_agg[c2_sec], rel_tol=0.0, abs_tol=1e-12):
                raise RuntimeError(f"Canonical results JSON C2 `{c2_sec}` disagrees with refitted weighted_fe_ols in {release_dir}")
        if not _strict_value_equal(
            c2.get("channel_profiles_by_model"),
            exp_c2_agg["channel_profiles_by_model"],
            rel_tol=1e-12,
            abs_tol=1e-12,
        ):
            raise RuntimeError(f"Canonical results JSON C2 `channel_profiles_by_model` disagrees with recomputed descriptive profiles in {release_dir}")
        if not numerical_mode:
            for rn, r2 in c2_by_name.items():
                if canonical_record_sha256(r2) != TRUSTED_C2_PER_RUN_BY_NAME.get(rn):
                    raise RuntimeError(f"Canonical results JSON C2 per_run_channels pin mismatch for {rn!r} in {release_dir}")
            if canonical_record_sha256(c2) != TRUSTED_C2_SHA256:
                raise RuntimeError(f"Canonical results JSON C2 aggregate digest mismatch vs issued release pin in {release_dir}")
        elif ref_res_auth is not None:
            ref_c2 = ref_res_auth["pillar_c"]["c2_channels"]
            if not _strict_value_equal(c2.get("per_run_channels"), ref_c2.get("per_run_channels"), rel_tol=1e-12, abs_tol=1e-12):
                raise RuntimeError(f"Numerical verification C2 per_run_channels mismatch vs issued reference in {release_dir}")
            for c2_sec in (
                "sample_accounting",
                "fe_world_primary",
                "fe_all_secondary",
                "per_model_univariate_descriptive",
            ):
                if not _strict_value_equal(c2.get(c2_sec), ref_c2.get(c2_sec), rel_tol=0.0, abs_tol=1e-12):
                    raise RuntimeError(f"Numerical verification C2 `{c2_sec}` exceeds abs_tol=1e-12 vs issued reference in {release_dir}")
            if not _strict_value_equal(
                c2.get("channel_profiles_by_model"),
                ref_c2.get("channel_profiles_by_model"),
                rel_tol=1e-12,
                abs_tol=1e-12,
            ):
                raise RuntimeError(f"Numerical verification C2 `channel_profiles_by_model` exceeds rel_tol=1e-12 vs issued reference in {release_dir}")

        c3_unit_fields = (
            "private_gini_raw", "private_gini_range_norm", "attributed_gini_raw", "attributed_gini_range_norm",
            "library_publisher_frac", "library_foreign_importer_frac", "top_author_import_share",
            "zero_economic_step_seat_frac", "zero_economic_step_seat_frac_d1_100",
            "zero_economic_step_seat_frac_d11_100", "low_activity_seat_frac", "low_attributed_gain_seat_frac",
        )
        c3_by_name: dict[str, Mapping[str, Any]] = {}
        for r3 in c3_runs:
            if not isinstance(r3, Mapping) or not isinstance(r3.get("run_name"), str) or r3["run_name"] in c3_by_name:
                raise RuntimeError(f"Malformed or duplicate C3 heterogeneity row in {release_dir}")
            rn = r3["run_name"]
            if rn not in multi_run_names:
                raise RuntimeError(f"Unexpected C3 heterogeneity run_name {rn!r} in {release_dir}")
            rm_r = rm_parsed[rn]
            if (
                r3.get("model") != rm_r["model"]
                or not _is_exact_int(r3.get("n")) or r3["n"] != rm_r["n"]
                or r3.get("seed") != rm_r["seed"]
            ):
                raise RuntimeError(f"Cross-artifact mismatch in C3 per_run_heterogeneity for {rn!r} in {release_dir}")
            for uf in c3_unit_fields:
                uv = r3.get(uf)
                if uv is not None and (not is_finite_number(uv) or float(uv) < -1e-12 or float(uv) > 1.0 + 1e-12):
                    raise RuntimeError(f"Canonical results JSON C3 heterogeneity domain violation on {rn!r}.{uf}={uv!r} in {release_dir}")
            c3_by_name[rn] = r3
        if set(c3_by_name.keys()) != multi_run_names:
            raise RuntimeError(f"Canonical results JSON C2/C3 roster or FE sample mismatch in {release_dir}")
        exp_c3_agg = aggregate_c3_summaries(c3_runs, total_homogeneous_runs=len(FROZEN_CORPUS_RUN_NAMES))
        if not _strict_value_equal(c3.get("cross_play"), exp_c3_agg["cross_play"]):
            raise RuntimeError(f"Canonical results JSON C3 cross_play mismatch in {release_dir}")
        if not _strict_value_equal(c3.get("summary_by_model"), exp_c3_agg["summary_by_model"]):
            raise RuntimeError(f"Canonical results JSON C3 summary_by_model disagrees with per_run_heterogeneity in {release_dir}")
        if not numerical_mode:
            for rn, r3 in c3_by_name.items():
                if canonical_record_sha256(r3) != TRUSTED_C3_PER_RUN_BY_NAME.get(rn):
                    raise RuntimeError(f"Canonical results JSON C3 per_run_heterogeneity pin mismatch for {rn!r} in {release_dir}")
            if canonical_record_sha256(c3) != TRUSTED_C3_SHA256:
                raise RuntimeError(f"Canonical results JSON C3 aggregate digest mismatch vs issued release pin in {release_dir}")
        elif ref_res_auth is not None and not _strict_value_equal(
            c3, ref_res_auth["pillar_c"]["c3_heterogeneity"], rel_tol=1e-12, abs_tol=1e-12
        ):
            raise RuntimeError(f"Numerical verification C3 heterogeneity mismatch vs issued reference in {release_dir}")

        # 7. Pillar C4 Act II: strict closed schemas, pinned protocol_config, endpoint/target/source/termination validation,
        #    complete `coverage_summary` recomputation, & shared `aggregate_act2_summaries` recomputation (Sol/Opus R18-R20)!
        c4 = pc.get("c4_act2")
        expected_c4_keys = {
            "protocol_config", "coverage_summary", "cell_act2_table", "d400_matched_synergy",
            "per_run_act2", "unassigned_quarantined_runs", "unverified_caller_runs",
        }
        if not isinstance(c4, Mapping) or set(c4.keys()) != expected_c4_keys:
            raise RuntimeError(f"Canonical results JSON missing or malformed pillar_c.c4_act2 in {release_dir}")
        c4_cfg = c4.get("protocol_config")
        expected_c4_cfg_keys = {
            "protocol_version", "target_day", "max_building_days", "cap_precedence",
            "checkpoint_persistence", "calibration_benchmark", "seam_confounds_disclosed",
            "extend_py_sha256", "machine_only_py_sha256",
        }
        if (
            not isinstance(c4_cfg, Mapping)
            or set(c4_cfg.keys()) != expected_c4_cfg_keys
            or c4_cfg.get("protocol_version") != ACT2_CACHE_PROTOCOL_VERSION
            or not _is_exact_int(c4_cfg.get("target_day")) or c4_cfg["target_day"] != 400
            or not _is_exact_int(c4_cfg.get("max_building_days")) or c4_cfg["max_building_days"] != MAX_BUILDING_DAYS
            or c4_cfg.get("extend_py_sha256") != TRUSTED_EXTEND_PY_SHA256
            or c4_cfg.get("machine_only_py_sha256") != TRUSTED_MACHINE_ONLY_SHA256
            or canonical_record_sha256(c4_cfg) != TRUSTED_C4_PROTOCOL_CONFIG_SHA256
        ):
            raise RuntimeError(f"Canonical results JSON C4 protocol_config mismatch in {release_dir}: {c4_cfg}")

        per_run = c4.get("per_run_act2")
        if not isinstance(per_run, list) or len(per_run) != len(FROZEN_CORPUS_RUN_NAMES):
            raise RuntimeError(
                f"Canonical results JSON C4 per_run_act2 must contain all {len(FROZEN_CORPUS_RUN_NAMES)} frozen runs in {release_dir}"
            )
        act2_by_name: dict[str, Mapping[str, Any]] = {}
        derived_cap = 0
        derived_cap_ckpt = 0
        derived_archived = 0
        derived_backfilled = 0
        derived_early_stop = 0
        derived_u_regime = 0
        derived_u_d400 = 0
        derived_regimes: Counter[str] = Counter()
        derived_sym_regimes: Counter[str] = Counter()
        derived_raw_viewer_regimes: Counter[str] = Counter()
        for row in per_run:
            if not isinstance(row, Mapping):
                raise RuntimeError(f"Malformed per_run_act2 entry in {release_dir}")
            rn = row.get("run_name")
            if not isinstance(rn, str) or rn in act2_by_name or rn not in rm_parsed:
                raise RuntimeError(f"Duplicate or invalid per_run_act2 run_name {rn!r} in {release_dir}")
            act2_by_name[rn] = row
            rm_r = rm_parsed[rn]
            term = row.get("stop_termination_status")
            ld = row.get("stop_last_day")
            d400_sc = row.get("fixed_horizon_d400_score")
            last_sc = row.get("stop_last_score")
            sk = row.get("source_kind")
            if (
                row.get("identity_authenticated") is not True
                or row.get("outcome_verified") is not True
                or row.get("cell_assignment") != "authenticated_cell"
                or row.get("declared_target_is_400") is not True
                or row.get("model") != rm_r["model"]
                or not _is_exact_int(row.get("n")) or row["n"] != rm_r["n"]
                or row.get("seed") != rm_r["seed"]
                or row.get("rules_cohort") != rm_r["rules_cohort"]
                or not _is_exact_int(row.get("n_buildings_d100")) or row["n_buildings_d100"] != rm_r["n_buildings_d100"]
                or not _is_exact_int(row.get("d100_score")) or row["d100_score"] != rm_r["score"]
                or not _is_exact_int(last_sc)
                or not _is_exact_int(ld) or ld < 110
                or not _is_exact_int(row.get("gain_d90_d100"))
                or not _is_exact_int(row.get("gain_d100_d110"))
                or not isinstance(sk, str)
                or not isinstance(row.get("regime"), str) or not row["regime"].strip()
                or not isinstance(row.get("symmetric_regime_080_125"), str) or not row["symmetric_regime_080_125"].strip()
                or not _strict_value_equal(row.get("stop_mult_to_end"), _safe_js_round_3dp(safe_ratio(last_sc, max(1, row["d100_score"]))))
            ):
                raise RuntimeError(f"Unverified or malformed per_run_act2 row {rn!r} in canonical release {release_dir}")
            # Enforce exact seam-slope & seam-log identities from `gain_d90_d100` & `gain_d100_d110` (Sol R19 P0-2, Opus R19 P1-2)!
            g90 = int(row["gain_d90_d100"])
            g110 = int(row["gain_d100_d110"])
            exp_seam_r = safe_ratio(g110, g90) if g90 > 0 else None
            if not _strict_value_equal(row.get("seam_slope_ratio"), exp_seam_r):
                raise RuntimeError(f"Contradictory Act II seam_slope_ratio on {rn!r} in {release_dir}")
            if g90 > 0 and g110 > 0:
                diff_s = g110 - g90
                exp_seam_lr = (
                    math.log1p(float(Fraction(diff_s, g90)))
                    if abs(diff_s) * 2 <= g90
                    else (math.log(g110) - math.log(g90))
                )
            else:
                exp_seam_lr = None
            if not _strict_value_equal(row.get("seam_log_ratio"), exp_seam_lr):
                raise RuntimeError(f"Contradictory Act II seam_log_ratio on {rn!r} in {release_dir}")
            if sk == "archived_machine_only_json":
                derived_archived += 1
            elif sk in ("offline_backfill_cache", "offline_backfill_computed"):
                derived_backfilled += 1
            else:
                raise RuntimeError(f"Unexpected canonical source_kind {sk!r} on {rn!r} in {release_dir}")

            ar = row.get("accel_ratio")
            la = row.get("log_accel")
            raw_vreg = row.get("raw_viewer_regime")
            if term == "completed_d400":
                gains_match = _validate_completed_d400_from_gains(
                    row.get("early_mean_gain"),
                    row.get("late_mean_gain"),
                    accel_ratio=ar,
                    log_accel=la,
                    regime=row.get("regime"),
                    symmetric_regime=row.get("symmetric_regime_080_125"),
                )
                if (
                    ld != 400
                    or row.get("malformed_reason") is not None
                    or row.get("regime_observed_valid") is not True
                    or row.get("viewer_parity_valid") is not True
                    or not gains_match
                    or raw_vreg != row.get("regime")
                    or row.get("fixed_horizon_d400_termination") != "completed_d400"
                    or row.get("fixed_horizon_d400_source") != sk
                    or row.get("nostop_prefix_verified") is not None
                    or not _is_exact_int(d400_sc) or d400_sc != last_sc
                    or not _strict_value_equal(row.get("fixed_horizon_d400_per_agent"), safe_ratio(d400_sc, row["n"]))
                    or not _strict_value_equal(row.get("fixed_horizon_d400_mult"), safe_ratio(d400_sc, row["d100_score"]))
                ):
                    raise RuntimeError(f"Contradictory completed_d400 Act II row {rn!r} in {release_dir}")
            elif term == "protocol_early_stop":
                if (
                    not (110 <= ld < 400)
                    or row.get("malformed_reason") is not None
                    or row.get("regime_observed_valid") is not True
                    or row.get("viewer_parity_valid") is not True
                    or row.get("regime") not in ("stalled", "reversal")
                    or raw_vreg != row.get("regime")
                    or row.get("symmetric_regime_080_125") != row.get("regime")
                    or ar is not None
                    or la is not None
                    or row.get("fixed_horizon_d400_termination") != "completed_d400"
                    or row.get("fixed_horizon_d400_source") != "nostop_fixed_horizon_continuation"
                    or row.get("nostop_prefix_verified") is not True
                    or not _is_exact_int(d400_sc)
                    or not _strict_value_equal(row.get("fixed_horizon_d400_per_agent"), safe_ratio(d400_sc, row["n"]))
                    or not _strict_value_equal(row.get("fixed_horizon_d400_mult"), safe_ratio(d400_sc, row["d100_score"]))
                ):
                    raise RuntimeError(f"Contradictory protocol_early_stop Act II row {rn!r} in {release_dir}")
                derived_early_stop += 1
            elif term == "administrative_work_cap":
                if (
                    not (110 <= ld < 400)
                    or row.get("malformed_reason") != "administrative_work_cap"
                    or row.get("regime_observed_valid") is not False
                    or row.get("regime") != "administrative_work_cap"
                    or raw_vreg not in ("incomplete", "stalled", "reversal")
                    or row.get("symmetric_regime_080_125") != "administrative_work_cap"
                    or row.get("fixed_horizon_d400_termination") != "administrative_work_cap"
                    or row.get("fixed_horizon_d400_source") != sk
                    or row.get("nostop_prefix_verified") is not None
                    or d400_sc is not None
                    or row.get("fixed_horizon_d400_per_agent") is not None
                    or row.get("fixed_horizon_d400_mult") is not None
                    or row.get("has_resume_snapshot") is not True
                ):
                    raise RuntimeError(f"Contradictory administrative_work_cap Act II row {rn!r} in {release_dir}")
                derived_cap += 1
                derived_cap_ckpt += 1
            else:
                raise RuntimeError(f"Unexpected canonical stop_termination_status {term!r} on {rn!r} in {release_dir}")

            if row.get("regime_observed_valid") is not True:
                derived_u_regime += 1
            if d400_sc is None:
                derived_u_d400 += 1
            derived_regimes[str(row["regime"])] += 1
            derived_sym_regimes[str(row["symmetric_regime_080_125"])] += 1
            derived_raw_viewer_regimes[str(raw_vreg)] += 1

        if set(act2_by_name.keys()) != FROZEN_CORPUS_RUN_NAMES:
            raise RuntimeError(f"Canonical results JSON per_run_act2 roster does not match frozen 148-run corpus in {release_dir}")

        # Recompute `cell_act2_table` (45 cells, including bounds!) AND `d400_matched_synergy` (25 estimands!) via shared `aggregate_act2_summaries`!
        exp_cells, exp_d400 = aggregate_act2_summaries(
            per_run,
            cell_denominator_scope="frozen_148_roster",
            strict_prespecified_ids=True,
        )
        if not _strict_value_equal(c4.get("cell_act2_table"), exp_cells):
            raise RuntimeError(
                f"Canonical results JSON cell_act2_table disagrees with recomputed per_run_act2 aggregation in {release_dir}"
            )
        if not _strict_value_equal(c4.get("d400_matched_synergy"), exp_d400):
            raise RuntimeError(
                f"Canonical results JSON d400_matched_synergy disagrees with recomputed per_run_act2 aggregation in {release_dir}"
            )

        # Recompute ALL `coverage_summary` scalars, extremes & notable records directly from validated `per_run_act2`!
        c4_cov = c4.get("coverage_summary")
        expected_c4_cov_keys = {
            "total_runs", "archived_machine_only_files", "backfilled_offline_runs",
            "nostop_fixed_horizon_continuations", "ingestion_declared_to_mismatches",
            "outcome_verified_count", "cell_denominator_scope", "cell_runs_total",
            "d110_coverage_count", "min_all_runs_last_day", "min_all_runs_last_day_run",
            "min_stop_last_day", "min_stop_last_day_run", "min_post_d100_days",
            "malformed_runs_quarantined", "unassigned_quarantined_count",
            "unverified_caller_excluded_count", "missing_frozen_roster_runs_count",
            "administrative_cap_count", "administrative_cap_checkpoints_retained",
            "reused_higher_cap_naturally_terminated_runs", "largest_completed_non_astra_backfill",
            "notable_capped_highest_mult", "notable_capped_smallest_d100_buildings",
            "total_u_regime", "total_u_d400", "cell_u_regime", "cell_u_d400",
            "regime_counts_all", "symmetric_regime_080_125_counts_all", "raw_viewer_regime_counts_all",
        }
        if not isinstance(c4_cov, Mapping) or set(c4_cov.keys()) != expected_c4_cov_keys:
            raise RuntimeError(f"Canonical results JSON missing or malformed C4 coverage_summary in {release_dir}")
        cap_rows = [x for x in per_run if x["stop_termination_status"] == "administrative_work_cap"]
        binding_cap_row = min(cap_rows, key=lambda x: (int(x["stop_last_day"]), x["run_name"])) if cap_rows else None
        min_all_row = min(per_run, key=lambda x: (int(x["stop_last_day"]), x["run_name"]))
        completed_non_astra = [
            x for x in per_run
            if x["source_kind"].startswith("offline_backfill")
            and x["stop_termination_status"] == "completed_d400"
            and "astra" not in x["model"]
            and _is_exact_int(x.get("cum_building_days"))
        ]
        largest_non_astra = (
            max(completed_non_astra, key=lambda x: int(x["cum_building_days"]))
            if completed_non_astra else None
        )
        cap_with_mult = [x for x in cap_rows if is_finite_number(x.get("stop_mult_to_end"))]
        highest_mult_cap = max(cap_with_mult, key=lambda x: float(x["stop_mult_to_end"])) if cap_with_mult else None
        smallest_d100_cap = min(cap_rows, key=lambda x: int(x["n_buildings_d100"])) if cap_rows else None

        exact_cov_expectations: dict[str, int] = {
            "total_runs": len(FROZEN_CORPUS_RUN_NAMES),
            "archived_machine_only_files": derived_archived,
            "backfilled_offline_runs": derived_backfilled,
            "nostop_fixed_horizon_continuations": derived_early_stop,
            "ingestion_declared_to_mismatches": 0,
            "outcome_verified_count": len(FROZEN_CORPUS_RUN_NAMES),
            "cell_runs_total": sum(c["n_runs"] for c in exp_cells),
            "d110_coverage_count": len(FROZEN_CORPUS_RUN_NAMES),
            "min_all_runs_last_day": int(min_all_row["stop_last_day"]),
            "malformed_runs_quarantined": 0,
            "unassigned_quarantined_count": 0,
            "unverified_caller_excluded_count": 0,
            "missing_frozen_roster_runs_count": 0,
            "administrative_cap_count": derived_cap,
            "administrative_cap_checkpoints_retained": derived_cap_ckpt,
            "total_u_regime": derived_u_regime,
            "total_u_d400": derived_u_d400,
            "cell_u_regime": sum(c["u_regime"] for c in exp_cells),
            "cell_u_d400": sum(c["u_d400"] for c in exp_cells),
        }
        for field, exp_val in exact_cov_expectations.items():
            got = c4_cov.get(field)
            if not _is_exact_int(got) or got != exp_val:
                raise RuntimeError(
                    f"Canonical results JSON C4 coverage_summary[{field!r}] mismatch in {release_dir}: {got!r} != {exp_val!r}"
                )
        if not _is_exact_int(c4_cov.get("reused_higher_cap_naturally_terminated_runs")) or c4_cov["reused_higher_cap_naturally_terminated_runs"] != 0:
            raise RuntimeError(f"Invalid reused_higher_cap_naturally_terminated_runs value in {release_dir}")
        exp_cov_derived: dict[str, Any] = {
            "min_all_runs_last_day_run": min_all_row["run_name"],
            "min_stop_last_day": int(binding_cap_row["stop_last_day"]) if binding_cap_row else None,
            "min_stop_last_day_run": binding_cap_row["run_name"] if binding_cap_row else None,
            "min_post_d100_days": (int(binding_cap_row["stop_last_day"]) - 100) if binding_cap_row else None,
            "largest_completed_non_astra_backfill": (
                {
                    "run_name": largest_non_astra["run_name"],
                    "cum_building_days": int(largest_non_astra["cum_building_days"]),
                    "headroom_factor": float(MAX_BUILDING_DAYS) / float(largest_non_astra["cum_building_days"]),
                }
                if largest_non_astra else None
            ),
            "notable_capped_highest_mult": (
                {
                    "run_name": highest_mult_cap["run_name"],
                    "stop_last_day": int(highest_mult_cap["stop_last_day"]),
                    "stop_mult_to_end": float(highest_mult_cap["stop_mult_to_end"]),
                }
                if highest_mult_cap else None
            ),
            "notable_capped_smallest_d100_buildings": (
                {
                    "run_name": smallest_d100_cap["run_name"],
                    "n_buildings_d100": int(smallest_d100_cap["n_buildings_d100"]),
                    "stop_last_day": int(smallest_d100_cap["stop_last_day"]),
                }
                if smallest_d100_cap else None
            ),
        }
        for field, exp_val in exp_cov_derived.items():
            if not _strict_value_equal(c4_cov.get(field), exp_val):
                raise RuntimeError(
                    f"Canonical results JSON C4 coverage_summary[{field!r}] disagrees with per_run_act2 in {release_dir}"
                )
        if (
            c4_cov.get("cell_denominator_scope") != "frozen_148_roster"
            or not _strict_int_counter_dict_equal(c4_cov.get("regime_counts_all"), dict(sorted(derived_regimes.items())))
            or not _strict_int_counter_dict_equal(c4_cov.get("symmetric_regime_080_125_counts_all"), dict(sorted(derived_sym_regimes.items())))
            or not _strict_int_counter_dict_equal(c4_cov.get("raw_viewer_regime_counts_all"), dict(sorted(derived_raw_viewer_regimes.items())))
            or c4.get("unassigned_quarantined_runs") != []
            or c4.get("unverified_caller_runs") != []
        ):
            raise RuntimeError(f"Canonical results JSON C4 summary disagrees with per_run_act2 evidence in {release_dir}")

        # Cryptographically bind every `per_run_act2` endpoint record & aggregate tables to issued release pins in exact mode;
        # in numerical mode, compare normalized C4 tables against authenticated issued reference within rel_tol=1e-12 (exact ints)!
        if not numerical_mode:
            for rn, row in act2_by_name.items():
                if canonical_act2_per_run_sha256(row) != TRUSTED_ACT2_PER_RUN_BY_NAME.get(rn):
                    raise RuntimeError(f"Canonical results JSON per_run_act2 pin mismatch for {rn!r} in {release_dir}")
            if canonical_c4_aggregates_sha256(c4) != TRUSTED_C4_AGGREGATES_SHA256:
                raise RuntimeError(f"Canonical results JSON C4 aggregate digest mismatch vs issued release pin in {release_dir}")
        elif ref_res_auth is not None and not _strict_value_equal(
            _normalize_c4_for_numerical_compare(c4),
            _normalize_c4_for_numerical_compare(ref_res_auth["pillar_c"]["c4_act2"]),
            rel_tol=1e-12,
            abs_tol=1e-12,
        ):
            raise RuntimeError(f"Numerical verification C4 Act II mismatch vs issued reference in {release_dir}")

        # 8. Cross-artifact byte-exact reconciliation against the 5 results-derived CSVs, Markdown report, AND all 6 PNG figures (Sol R19 P1-1)!
        try:
            expected_derived_csvs = _render_results_derived_csvs(res_obj)
        except Exception as exc:
            raise RuntimeError(f"Failed rendering results-derived CSVs during canonical verification in {release_dir}: {exc}") from exc
        for fname, exp_bytes in expected_derived_csvs.items():
            exp_sha = hashlib.sha256(exp_bytes).hexdigest()
            if exp_sha != disk_csv_shas[fname]:
                raise RuntimeError(
                    f"Cross-artifact mismatch: exported {fname} disagrees with eridu-v11.2-results.json in {release_dir}"
                )

        # Re-render Markdown report directly from `res_obj` and verify byte-exact equality with `v11.2-analysis-report.md`!
        try:
            expected_report_bytes = render_report(res_obj).replace("\r\n", "\n").encode("utf-8")
        except Exception as exc:
            raise RuntimeError(f"Failed rendering report during canonical verification in {release_dir}: {exc}") from exc
        actual_report_sha = (
            actual_artifacts["v11.2-analysis-report.md"]["sha256"]
            if (actual_artifacts is not None and "v11.2-analysis-report.md" in actual_artifacts)
            else hashlib.sha256(_get_rel_bytes("v11.2-analysis-report.md")).hexdigest()
        )
        if hashlib.sha256(expected_report_bytes).hexdigest() != actual_report_sha:
            raise RuntimeError(
                f"Cross-artifact mismatch: v11.2-analysis-report.md disagrees with eridu-v11.2-results.json in {release_dir}"
            )

        # Require exact canonical JSON byte serialization (no alternate whitespace, key-order, or decimal formatting; Opus R23 P1-3)!
        canonical_json_bytes = (json.dumps(res_obj, indent=2, allow_nan=False) + "\n").encode("utf-8")
        if raw_bytes != canonical_json_bytes:
            raise RuntimeError(f"Canonical results JSON is not in exact canonical serialized form in {release_dir}")

        # Bind every canonical PNG figure filename to its issued digest in exact mode (ZERO rerender fallback!).
        # In distinct numerical mode (`--verify-numerical`), ALWAYS render ALL 6 figures locally via `render_single_figure`,
        # verify matching PNG IHDR dimensions, accept EITHER the local render digest OR the issued digest, and report per-figure match mode (Sol R24 P0-1, Sol R25 P1-2)!
        local_figs_rendered = 0
        figure_match_modes: dict[str, str] = {}
        for fname in EXPECTED_PNG_FILES:
            rel_fig = f"figures/{fname}"
            fig_bytes = _get_rel_bytes(rel_fig)
            fig_sha = (
                actual_artifacts[rel_fig]["sha256"]
                if (actual_artifacts is not None and rel_fig in actual_artifacts)
                else hashlib.sha256(fig_bytes).hexdigest()
            )
            if numerical_mode:
                with tempfile.TemporaryDirectory(prefix="eridu_v112_figverify_") as td:
                    ref_path = render_single_figure(fname, res_obj, Path(td))
                    ref_bytes = ref_path.read_bytes()
                    ref_sha = hashlib.sha256(ref_bytes).hexdigest()
                local_figs_rendered += 1
                if _png_ihdr_dimensions(fig_bytes) != _png_ihdr_dimensions(ref_bytes):
                    raise RuntimeError(
                        f"Numerical figure dimension mismatch for {fname} in {release_dir}: "
                        f"{_png_ihdr_dimensions(fig_bytes)} != {_png_ihdr_dimensions(ref_bytes)}"
                    )
                matched_local = fig_sha == ref_sha
                matched_issued = fig_sha == TRUSTED_CANONICAL_FIGURE_SHA256.get(fname)
                if not matched_local and not matched_issued:
                    raise RuntimeError(
                        f"Numerical figure identity mismatch for {fname} in {release_dir}: "
                        f"{fig_sha} != local render {ref_sha} and != issued pin {TRUSTED_CANONICAL_FIGURE_SHA256.get(fname)}"
                    )
                if matched_local and matched_issued:
                    figure_match_modes[fname] = "local_exact_and_issued_pin"
                elif matched_local:
                    figure_match_modes[fname] = "local_exact"
                else:
                    figure_match_modes[fname] = "issued_pin"
            elif fig_sha != TRUSTED_CANONICAL_FIGURE_SHA256.get(fname):
                if not allow_figure_rerender_fallback:
                    raise RuntimeError(
                        f"Canonical figure identity mismatch for {fname} in {release_dir}: "
                        f"{fig_sha} != {TRUSTED_CANONICAL_FIGURE_SHA256.get(fname)}"
                    )
                with tempfile.TemporaryDirectory(prefix="eridu_v112_figverify_") as td:
                    ref_path = render_single_figure(fname, res_obj, Path(td))
                    ref_sha = hashlib.sha256(ref_path.read_bytes()).hexdigest()
                local_figs_rendered += 1
                if fig_sha != ref_sha:
                    raise RuntimeError(
                        f"Canonical figure identity mismatch for {fname} in {release_dir}: {fig_sha} != {ref_sha}"
                    )
                figure_match_modes[fname] = "local_exact"
            else:
                figure_match_modes[fname] = "issued_pin"
        if stats_out is not None:
            stats_out["local_figures_rendered"] = local_figs_rendered
            stats_out["figure_match_modes"] = figure_match_modes
            stats_out["reference_compared"] = bool(numerical_mode and ref_res_auth is not None)
            stats_out["numerical_status"] = "verified" if numerical_mode else "canonical_exact"
            attest_matches_issued = (
                _strict_value_equal(mb, ma, rel_tol=0.0, abs_tol=0.0)
                and canonical_protected_manifest_sha256(mb) == TRUSTED_PROTECTED_MANIFEST_SHA256
                and canonical_protected_manifest_sha256(ma) == TRUSTED_PROTECTED_MANIFEST_SHA256
                and mb.get("runs_manifest_sha256") == TRUSTED_RUNS_MANIFEST_SHA256
                and ma.get("runs_manifest_sha256") == TRUSTED_RUNS_MANIFEST_SHA256
                and canonical_record_sha256(env_obj) == TRUSTED_ENVIRONMENT_SHA256
            )
            stats_out["candidate_attestation_status"] = (
                "self_declared_matches_issued_pins"
                if attest_matches_issued
                else "unverified_from_published_evidence_only"
            )
            stats_out["candidate_runs_file_count"] = int(mb["runs_file_count"])
    return res_obj


def _validate_release_directory_with_buffers(
    release_dir: Path,
    *,
    expected_csv_shas: Mapping[str, str] | None = None,
    verify_manifest: bool = False,
    preloaded_manifest_bytes: bytes | None = None,
    allow_figure_rerender_fallback: bool = False,
    numerical_mode: bool = False,
    historical_predecessor_mode: bool = False,
    expected_release_id_override: str | None = None,
    stats_out: dict[str, Any] | None = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, bytes]]:
    """Validate ENTIRE staged/release directory tree ONCE per file, returning `(artifacts_meta, raw_bytes_by_rel)`."""
    for anc in _ancestors_unresolved(release_dir):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing symlink, junction, or reparse point at release path: {anc}")
    if not release_dir.exists() or not release_dir.is_dir():
        raise RuntimeError(f"Release directory missing: {release_dir}")

    allowed_dirs = {"tables", "figures"}
    allowed_files = set(EXPECTED_RELEASE_RELPATHS) | ({RELEASE_MANIFEST_NAME} if verify_manifest else set())
    found_files: set[str] = set()
    unexpected_entries: list[str] = []

    # Explicit non-following directory walk so Windows NTFS junctions can NEVER be traversed!
    stack: list[Path] = [release_dir]
    while stack:
        cur_dir = stack.pop()
        for entry in sorted(cur_dir.iterdir(), key=lambda p: p.name):
            rel = entry.relative_to(release_dir).as_posix()
            if _is_reparse_or_symlink(entry):
                unexpected_entries.append(f"reparse_point:{rel}")
            elif entry.is_dir():
                if rel not in allowed_dirs:
                    unexpected_entries.append(f"dir:{rel}")
                else:
                    stack.append(entry)
            elif entry.is_file():
                if rel not in allowed_files:
                    unexpected_entries.append(f"file:{rel}")
                else:
                    found_files.add(rel)
            else:
                unexpected_entries.append(f"other:{rel}")

    if unexpected_entries:
        raise RuntimeError(f"Unexpected entries inside release tree: {unexpected_entries[:10]}")

    missing_files = sorted(allowed_files - found_files)
    if missing_files:
        raise RuntimeError(f"Missing required files inside release tree: {missing_files}")

    if expected_csv_shas is not None and set(expected_csv_shas.keys()) != set(EXPECTED_CSV_FILES):
        raise RuntimeError(
            f"Expected CSV checksum map mismatch: got keys {sorted(expected_csv_shas.keys())}"
        )

    artifacts: dict[str, dict[str, Any]] = {}
    raw_bytes_by_rel: dict[str, bytes] = {}
    for rel in EXPECTED_RELEASE_RELPATHS:
        fp = release_dir / rel
        raw = fp.read_bytes()
        if len(raw) <= 0:
            raise RuntimeError(f"Release artifact empty: {rel}")
        if rel.endswith((".csv", ".json", ".md")):
            if b"\r" in raw:
                raise RuntimeError(f"Release text artifact contains CR/CRLF bytes (canonical LF required): {rel}")
            try:
                raw.decode("utf-8", errors="strict")
            except UnicodeDecodeError as exc:
                raise RuntimeError(f"Release text artifact is not valid UTF-8: {rel} ({exc})") from exc
        elif rel.endswith(".png"):
            _validate_png_bytes(raw, rel)
        sha = hashlib.sha256(raw).hexdigest()
        if expected_csv_shas is not None and rel.startswith("tables/"):
            fname = rel.split("/", 1)[1]
            if sha != expected_csv_shas[fname]:
                raise RuntimeError(f"Staged CSV checksum verification failed for {fname}")
        artifacts[rel] = {"size_bytes": len(raw), "sha256": sha}
        raw_bytes_by_rel[rel] = raw

    if verify_manifest:
        if preloaded_manifest_bytes is not None:
            mraw = preloaded_manifest_bytes
        else:
            mpath = release_dir / RELEASE_MANIFEST_NAME
            mraw = mpath.read_bytes()
        if b"\r" in mraw:
            raise RuntimeError(f"Release manifest contains CR/CRLF bytes (canonical LF required) in {release_dir}")
        try:
            mraw_text = mraw.decode("utf-8", errors="strict")
        except UnicodeDecodeError as exc:
            raise RuntimeError(f"Release manifest is not valid UTF-8 in {release_dir}: {exc}") from exc
        manifest = _loads_strict_json(mraw_text)
        if not isinstance(manifest, dict):
            raise RuntimeError(f"Release manifest must be a JSON object in {release_dir}")
        expected_manifest_keys = {
            "manifest_version", "release_id", "version", "publication_mode",
            "published_at_utc", "artifact_count", "artifacts",
        }
        if set(manifest.keys()) != expected_manifest_keys:
            raise RuntimeError(f"Release manifest schema key mismatch in {release_dir}")
        if manifest.get("manifest_version") != "v11.2-release-1":
            raise RuntimeError(f"Release manifest version mismatch in {release_dir}")
        rel_id = manifest.get("release_id")
        exp_dir_id = expected_release_id_override if expected_release_id_override is not None else release_dir.name
        if not isinstance(rel_id, str) or not rel_id.strip() or rel_id != exp_dir_id:
            raise RuntimeError(f"Release manifest release_id ({rel_id!r}) does not match expected {exp_dir_id!r}")
        if manifest.get("publication_mode") not in VALID_PUBLICATION_MODES:
            raise RuntimeError(f"Release manifest publication_mode invalid in {release_dir}: {manifest.get('publication_mode')!r}")
        if not _is_valid_release_version(manifest.get("version"), publication_mode=manifest.get("publication_mode")):
            raise RuntimeError(f"Release manifest version invalid or non-canonical in {release_dir}: {manifest.get('version')!r}")
        if not _is_valid_utc_iso_timestamp(manifest.get("published_at_utc")):
            raise RuntimeError(f"Release manifest published_at_utc invalid in {release_dir}")
        if manifest.get("publication_mode") == "canonical_complete" and not _release_id_matches_published_utc(
            rel_id, manifest.get("published_at_utc")
        ):
            raise RuntimeError(
                f"Release manifest release_id ({rel_id!r}) disagrees with published_at_utc ({manifest.get('published_at_utc')!r}) in {release_dir}"
            )
        ac = manifest.get("artifact_count")
        if not isinstance(ac, int) or isinstance(ac, bool) or ac != len(EXPECTED_RELEASE_RELPATHS):
            raise RuntimeError(f"Release manifest artifact_count mismatch in {release_dir}")
        if not _strict_value_equal(manifest.get("artifacts"), artifacts, rel_tol=0.0, abs_tol=0.0):
            raise RuntimeError(f"Release manifest artifact checksum mismatch in {release_dir}")
        _validate_results_payload_consistency(
            release_dir,
            expected_version=str(manifest["version"]),
            expected_publication_mode=str(manifest["publication_mode"]),
            actual_artifacts=artifacts,
            raw_bytes_by_rel=raw_bytes_by_rel,
            allow_figure_rerender_fallback=allow_figure_rerender_fallback,
            numerical_mode=numerical_mode,
            historical_predecessor_mode=historical_predecessor_mode,
            stats_out=stats_out,
        )

    return artifacts, raw_bytes_by_rel


def validate_release_directory(
    release_dir: Path,
    *,
    expected_csv_shas: Mapping[str, str] | None = None,
    verify_manifest: bool = False,
    preloaded_manifest_bytes: bytes | None = None,
    allow_figure_rerender_fallback: bool = False,
    numerical_mode: bool = False,
    historical_predecessor_mode: bool = False,
    expected_release_id_override: str | None = None,
    stats_out: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    """Validate ENTIRE staged/release directory tree against exact allowed paths, non-emptiness, PNG integrity,
    unresolved ancestor reparse safety, strict manifest schema, checksums & single-read payload reconciliation (Sol/Opus R14-R26)."""
    artifacts, _ = _validate_release_directory_with_buffers(
        release_dir,
        expected_csv_shas=expected_csv_shas,
        verify_manifest=verify_manifest,
        preloaded_manifest_bytes=preloaded_manifest_bytes,
        allow_figure_rerender_fallback=allow_figure_rerender_fallback,
        numerical_mode=numerical_mode,
        historical_predecessor_mode=historical_predecessor_mode,
        expected_release_id_override=expected_release_id_override,
        stats_out=stats_out,
    )
    return artifacts


def resolve_current_release(
    output_dir: Path = DOCS_V112_DIR,
    *,
    verify_checksums: bool = True,
    require_issued_identity: bool = False,
    allow_non_canonical_mismatch: bool = False,
    allow_figure_rerender_fallback: bool = False,
    numerical_mode: bool = False,
    stats_out: dict[str, Any] | None = None,
) -> tuple[Path, dict[str, Any]]:
    """Resolve `CURRENT_RELEASE.json` ONCE per read to an immutable generation directory with strict pointer<->manifest schema & field parity (Sol R14 P0-5)."""
    for anc in _ancestors_unresolved(output_dir):
        if _is_reparse_or_symlink(anc):
            raise RuntimeError(f"Refusing symlink, junction, or reparse point at output path: {anc}")
    ptr_path = output_dir / RELEASE_POINTER_NAME
    if _is_reparse_or_symlink(ptr_path):
        raise RuntimeError(f"Refusing symlink, junction, or reparse point at release pointer: {ptr_path}")
    if not ptr_path.exists() or not ptr_path.is_file():
        raise RuntimeError(f"Release pointer missing: {ptr_path}")
    ptr_bytes: bytes | None = None
    for attempt in range(12):
        try:
            ptr_bytes = ptr_path.read_bytes()
            break
        except PermissionError:
            if attempt == 11:
                raise
            time.sleep(0.002 * (attempt + 1))
    if ptr_bytes is None or b"\r" in ptr_bytes:
        raise RuntimeError(f"Release pointer contains CR/CRLF bytes (canonical LF required): {ptr_path}")
    try:
        ptr_text = ptr_bytes.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise RuntimeError(f"Release pointer is not valid UTF-8: {ptr_path} ({exc})") from exc
    ptr = _loads_strict_json(ptr_text)
    expected_ptr_keys = {
        "pointer_version", "release_id", "release_relpath", "manifest_sha256",
        "artifact_count", "version", "publication_mode", "published_at_utc",
    }
    if not isinstance(ptr, dict) or set(ptr.keys()) != expected_ptr_keys:
        raise RuntimeError(f"Malformed release pointer schema: {ptr_path}")
    if ptr.get("pointer_version") != "v11.2-ptr-1":
        raise RuntimeError(f"Unsupported release pointer version: {ptr.get('pointer_version')!r}")
    ptr_rel_id = ptr.get("release_id")
    rel_sub = ptr.get("release_relpath")
    exp_manifest_sha = ptr.get("manifest_sha256")
    ptr_ac = ptr.get("artifact_count")
    if (
        not _is_valid_release_id(ptr_rel_id)
        or not isinstance(rel_sub, str)
        or rel_sub != f"releases/{ptr_rel_id}"
        or not _is_hex64_str(exp_manifest_sha)
        or not isinstance(ptr_ac, int)
        or isinstance(ptr_ac, bool)
        or ptr_ac != len(EXPECTED_RELEASE_RELPATHS)
        or ptr.get("publication_mode") not in VALID_PUBLICATION_MODES
        or not _is_valid_release_version(ptr.get("version"), publication_mode=ptr.get("publication_mode"))
        or not _is_valid_utc_iso_timestamp(ptr.get("published_at_utc"))
        or (
            ptr.get("publication_mode") == "canonical_complete"
            and not _release_id_matches_published_utc(ptr_rel_id, ptr.get("published_at_utc"))
        )
    ):
        raise RuntimeError(f"Malformed release pointer fields: {ptr_path}")
    releases_raw = output_dir / "releases"
    if _is_reparse_or_symlink(releases_raw):
        raise RuntimeError(f"Refusing symlink, junction, or reparse point at releases root: {releases_raw}")
    rel_raw = output_dir / rel_sub
    # Check EVERY intermediate component along `rel_sub` before resolving!
    cur_check = output_dir
    for part in Path(rel_sub).parts:
        cur_check = cur_check / part
        if _is_reparse_or_symlink(cur_check):
            raise RuntimeError(f"Refusing symlink, junction, or reparse point along release path: {cur_check}")
    releases_root = releases_raw.resolve()
    rel_dir = rel_raw.resolve()
    if not rel_dir.is_relative_to(releases_root) or rel_dir == releases_root or rel_dir.name != ptr_rel_id:
        raise RuntimeError(f"Release pointer escapes or mismatches releases root: {rel_sub!r}")
    mpath = rel_dir / RELEASE_MANIFEST_NAME
    if _is_reparse_or_symlink(mpath) or not mpath.exists() or not mpath.is_file():
        raise RuntimeError(f"Pointed release manifest missing or invalid: {mpath}")
    mraw = mpath.read_bytes()
    if b"\r" in mraw:
        raise RuntimeError(f"Pointed release manifest contains CR/CRLF bytes (canonical LF required): {mpath}")
    if hashlib.sha256(mraw).hexdigest() != exp_manifest_sha:
        raise RuntimeError(f"Pointed release manifest SHA-256 mismatch for {rel_sub}")
    try:
        mraw_text = mraw.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise RuntimeError(f"Pointed release manifest is not valid UTF-8: {mpath} ({exc})") from exc
    manifest = _loads_strict_json(mraw_text)
    if not isinstance(manifest, dict):
        raise RuntimeError(f"Pointed release manifest is not a JSON object: {mpath}")
    # Enforce exact pointer <-> manifest metadata parity across ALL fields (Sol R14 P0-5)!
    for field in ("release_id", "artifact_count", "version", "publication_mode", "published_at_utc"):
        if manifest.get(field) != ptr.get(field):
            raise RuntimeError(
                f"Release pointer metadata mismatch on {field!r}: pointer={ptr.get(field)!r} vs manifest={manifest.get(field)!r}"
            )
    if verify_checksums:
        validate_release_directory(
            rel_dir,
            verify_manifest=True,
            preloaded_manifest_bytes=mraw,
            allow_figure_rerender_fallback=allow_figure_rerender_fallback,
            numerical_mode=numerical_mode,
            stats_out=stats_out,
        )
    if require_issued_identity and not (
        allow_non_canonical_mismatch and ptr.get("publication_mode") != "canonical_complete"
    ):
        # Independent code-pinned trust anchor for exact byte identity of the issued frozen release (Sol R23 P0-1)!
        ptr_sha = hashlib.sha256(ptr_bytes).hexdigest()
        res_art_sha = ((manifest.get("artifacts") or {}).get("eridu-v11.2-results.json") or {}).get("sha256")
        rep_art_sha = ((manifest.get("artifacts") or {}).get("v11.2-analysis-report.md") or {}).get("sha256")
        if (
            ptr.get("publication_mode") != "canonical_complete"
            or ptr_rel_id != TRUSTED_ISSUED_RELEASE_ID
            or ptr.get("published_at_utc") != TRUSTED_ISSUED_PUBLISHED_AT_UTC
            or ptr_sha != TRUSTED_ISSUED_POINTER_SHA256
            or exp_manifest_sha != TRUSTED_ISSUED_MANIFEST_SHA256
            or res_art_sha != TRUSTED_ISSUED_RESULTS_JSON_SHA256
            or rep_art_sha != TRUSTED_ISSUED_REPORT_MD_SHA256
        ):
            raise RuntimeError(
                f"Issued canonical release identity mismatch in {output_dir}: "
                f"release_id={ptr_rel_id!r} (expected {TRUSTED_ISSUED_RELEASE_ID!r}), "
                f"manifest_sha256={exp_manifest_sha} (expected {TRUSTED_ISSUED_MANIFEST_SHA256})"
            )
    return rel_dir, manifest


def _prepare_mirror_and_backup(
    release_dir: Path,
    output_dir: Path,
) -> tuple[Path, Path, list[tuple[Path, Path]], list[Path], list[Path]]:
    """Stage top-level convenience mirror copies and back up every existing/prunable file BEFORE swapping."""
    _assert_no_reparse_paths(output_dir, check_mirror=True, check_releases=True)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "tables").mkdir(parents=True, exist_ok=True)
    (output_dir / "figures").mkdir(parents=True, exist_ok=True)
    _assert_no_reparse_paths(output_dir, check_mirror=True, check_releases=True)

    mirror_tmp = output_dir / f".mirror_tmp_{os.getpid()}_{uuid.uuid4().hex[:8]}"
    backup_dir = output_dir / f".backup_{os.getpid()}_{uuid.uuid4().hex[:8]}"
    mirror_tmp.mkdir(parents=False, exist_ok=False)
    backup_dir.mkdir(parents=False, exist_ok=False)

    pairs: list[tuple[Path, Path]] = []
    backed_up: list[tuple[Path, Path]] = []
    created_new: list[Path] = []
    stale_to_prune: list[Path] = []

    try:
        for rel in EXPECTED_RELEASE_RELPATHS:
            src_imm = release_dir / rel
            staged_copy = mirror_tmp / rel
            staged_copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_imm, staged_copy)
            dst = output_dir / rel
            pairs.append((staged_copy, dst))
            if dst.exists():
                bkp = backup_dir / rel
                bkp.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dst, bkp)
                backed_up.append((bkp, dst))
            else:
                created_new.append(dst)

        # Identify any stale unstaged files in top-level tables/ or figures/ and back them up too (Opus R10 P1-4)!
        expected_sets = {"tables": set(EXPECTED_CSV_FILES), "figures": set(EXPECTED_PNG_FILES)}
        for sub, exp_names in expected_sets.items():
            sub_dir = output_dir / sub
            if sub_dir.is_dir():
                for f in sorted(sub_dir.iterdir()):
                    if f.is_file() and f.name not in exp_names:
                        bkp = backup_dir / sub / f.name
                        bkp.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(f, bkp)
                        backed_up.append((bkp, f))
                        stale_to_prune.append(f)
    except Exception:
        shutil.rmtree(mirror_tmp, ignore_errors=True)
        shutil.rmtree(backup_dir, ignore_errors=True)
        raise

    return mirror_tmp, backup_dir, pairs, created_new, backed_up


def _rollback_mirror_preserving_backup_on_fault(
    backed_up: Sequence[tuple[Path, Path]],
    created_new: Sequence[Path],
    backup_dir: Path,
) -> tuple[bool, list[str]]:
    """Best-effort rollback of top-level mirror; NEVER deletes `backup_dir` if ANY restore step faults (Sol R10 P0-2)."""
    errors: list[str] = []
    for bkp, dst in backed_up:
        try:
            if bkp.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                os.replace(bkp, dst)
        except Exception as exc:
            errors.append(f"restore {dst.name}: {type(exc).__name__}: {exc}")
    for dst in created_new:
        try:
            dst.unlink(missing_ok=True)
        except Exception as exc:
            errors.append(f"unlink {dst.name}: {type(exc).__name__}: {exc}")
    if not errors:
        shutil.rmtree(backup_dir, ignore_errors=True)
        return True, []
    return False, errors


def verify_release_mirror(
    output_dir: Path = DOCS_V112_DIR,
    *,
    verify_all_generations: bool = True,
    require_canonical: bool = False,
    require_issued_identity: bool | None = None,
    allow_figure_rerender_fallback: bool = False,
    numerical_mode: bool = False,
) -> dict[str, Any]:
    """Verify authoritative pointer, EVERY retained immutable generation, top-level mirror, reparse safety & hygiene (Sol R14-R23).

    When `require_canonical=True`, `require_issued_identity` defaults to `True` so frozen-release verification
    authenticates exact cryptographic byte identity against the independent issued-release pins in `release_pins.py`.
    Pass `require_issued_identity=False` (or call `verify_release_numerical`) for freshly rebuilt / numerical comparisons.
    """
    enforce_issued = bool(require_canonical) if require_issued_identity is None else bool(require_issued_identity)
    stats_out: dict[str, Any] = {}
    rel_dir, manifest = resolve_current_release(
        output_dir,
        verify_checksums=True,
        require_issued_identity=enforce_issued,
        allow_non_canonical_mismatch=True,
        allow_figure_rerender_fallback=allow_figure_rerender_fallback,
        numerical_mode=numerical_mode,
        stats_out=stats_out,
    )
    mismatches: list[str] = _preflight_reparse_violations(output_dir, check_mirror=True, check_releases=True)
    if require_canonical and manifest.get("publication_mode") != "canonical_complete":
        mismatches.append(f"non_canonical_publication_mode:{manifest.get('publication_mode')}")
    for gap in stats_out.get("incomplete_evidence_gaps", ()):
        mismatches.append(f"incomplete_evidence_for_numerical_verification:{gap}")
    generations_verified: list[str] = []
    if verify_all_generations:
        rel_root = output_dir / "releases"
        if rel_root.exists() and rel_root.is_dir() and not _is_reparse_or_symlink(rel_root):
            for gen_entry in sorted(rel_root.iterdir(), key=lambda p: p.name):
                if _is_reparse_or_symlink(gen_entry):
                    tag = f"reparse_point:releases/{gen_entry.name}"
                    if tag not in mismatches:
                        mismatches.append(tag)
                    continue
                if not gen_entry.is_dir():
                    if gen_entry.name == PUBLISH_INTENT_NAME or _PUBLISH_INTENT_TMP_RE.fullmatch(gen_entry.name):
                        mismatches.append(f"leftover_temp:releases/{gen_entry.name}")
                    else:
                        mismatches.append(f"unexpected_release_entry:releases/{gen_entry.name}")
                    continue
                if _same_resolved_path_normcase(gen_entry, rel_dir):
                    # Already verified from the exact single authenticated manifest snapshot in `resolve_current_release` (Sol R20 P1-5)!
                    generations_verified.append(gen_entry.name)
                    continue
                if _REPAIR_OLD_RE.fullmatch(gen_entry.name):
                    mismatches.append(f"leftover_repair_quarantine:releases/{gen_entry.name}")
                    continue
                if _ABORTED_CAND_RE.fullmatch(gen_entry.name) or _REPAIR_BROKEN_RE.fullmatch(gen_entry.name):
                    mismatches.append(f"leftover_temp:releases/{gen_entry.name}")
                    continue
                try:
                    exp_ret_sha = TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256.get(gen_entry.name)
                    sec_m_path = gen_entry / RELEASE_MANIFEST_NAME
                    if enforce_issued and manifest.get("publication_mode") == "canonical_complete":
                        # Authenticate retained predecessor against its OWN pinned manifest contract FIRST so
                        # materially different historical generations are verified against their own manifest (Sol R26 P1-3)!
                        if (
                            exp_ret_sha is None
                            or not sec_m_path.is_file()
                            or _is_reparse_or_symlink(sec_m_path)
                        ):
                            mismatches.append(f"unpinned_secondary_generation:releases/{gen_entry.name}")
                            continue
                        sec_m_bytes = sec_m_path.read_bytes()
                        if hashlib.sha256(sec_m_bytes).hexdigest() != exp_ret_sha:
                            mismatches.append(f"unpinned_secondary_generation:releases/{gen_entry.name}")
                            continue
                        validate_release_directory(
                            gen_entry,
                            verify_manifest=True,
                            preloaded_manifest_bytes=sec_m_bytes,
                            historical_predecessor_mode=True,
                        )
                        generations_verified.append(gen_entry.name)
                        continue
                    # Non-issued / numerical mode: authenticate explicitly pinned historical predecessors against
                    # their own manifest contract, and validate unpinned secondary generations under full scientific checks.
                    if (
                        exp_ret_sha is not None
                        and sec_m_path.is_file()
                        and not _is_reparse_or_symlink(sec_m_path)
                    ):
                        sec_m_bytes = sec_m_path.read_bytes()
                        if hashlib.sha256(sec_m_bytes).hexdigest() == exp_ret_sha:
                            validate_release_directory(
                                gen_entry,
                                verify_manifest=True,
                                preloaded_manifest_bytes=sec_m_bytes,
                                historical_predecessor_mode=True,
                            )
                            generations_verified.append(gen_entry.name)
                            continue
                    sec_stats: dict[str, Any] = {}
                    validate_release_directory(
                        gen_entry,
                        verify_manifest=True,
                        numerical_mode=numerical_mode,
                        stats_out=sec_stats,
                    )
                    if numerical_mode and sec_stats.get("incomplete_evidence_gaps"):
                        for g in sec_stats["incomplete_evidence_gaps"]:
                            mismatches.append(f"incomplete_secondary_generation:releases/{gen_entry.name}:{g}")
                        continue
                    generations_verified.append(gen_entry.name)
                except Exception as exc:
                    mismatches.append(f"invalid_or_orphan_release:{gen_entry.name}:{type(exc).__name__}")
    for rel, info in sorted(manifest["artifacts"].items()):
        if "/" in rel and f"reparse_point:{rel.split('/', 1)[0]}" in mismatches:
            continue
        mp = output_dir / rel
        if _is_reparse_or_symlink(mp):
            if f"reparse_point:{rel}" not in mismatches:
                mismatches.append(f"reparse_point:{rel}")
            continue
        if not mp.exists() or not mp.is_file():
            mismatches.append(f"missing:{rel}")
            continue
        if hashlib.sha256(mp.read_bytes()).hexdigest() != info["sha256"]:
            mismatches.append(f"sha_mismatch:{rel}")
    expected_sets = {"tables": set(EXPECTED_CSV_FILES), "figures": set(EXPECTED_PNG_FILES)}
    for sub, exp_names in expected_sets.items():
        if f"reparse_point:{sub}" in mismatches:
            continue
        sub_dir = output_dir / sub
        if sub_dir.is_dir():
            for f in sorted(sub_dir.iterdir()):
                if f.is_file() and f.name not in exp_names:
                    mismatches.append(f"stale:{sub}/{f.name}")
    for pattern in (".staging_*", ".backup_*", ".mirror_tmp_*"):
        for leftover in sorted(output_dir.glob(pattern)):
            mismatches.append(f"leftover_temp:{leftover.name}")
    if (output_dir / REPAIR_INTENT_NAME).exists() or _is_reparse_or_symlink(output_dir / REPAIR_INTENT_NAME):
        mismatches.append(f"leftover_temp:{REPAIR_INTENT_NAME}")
    if output_dir.is_dir() and not _is_reparse_or_symlink(output_dir):
        for entry in sorted(output_dir.iterdir(), key=lambda p: p.name):
            if _REPAIR_INTENT_TMP_RE.fullmatch(entry.name) or _POINTER_TMP_RE.fullmatch(entry.name):
                mismatches.append(f"leftover_temp:{entry.name}")
    pub_intent_chk = output_dir / "releases" / PUBLISH_INTENT_NAME
    if (
        (pub_intent_chk.exists() or _is_reparse_or_symlink(pub_intent_chk))
        and f"leftover_temp:releases/{PUBLISH_INTENT_NAME}" not in mismatches
    ):
        mismatches.append(f"leftover_temp:releases/{PUBLISH_INTENT_NAME}")
    rel_root_tmp = output_dir / "releases"
    if rel_root_tmp.is_dir() and not _is_reparse_or_symlink(rel_root_tmp):
        for entry in sorted(rel_root_tmp.iterdir(), key=lambda p: p.name):
            if _PUBLISH_INTENT_TMP_RE.fullmatch(entry.name):
                tag = f"leftover_temp:releases/{entry.name}"
                if tag not in mismatches:
                    mismatches.append(tag)
    out_dict: dict[str, Any] = {
        "ok": len(mismatches) == 0,
        "release_id": manifest["release_id"],
        "publication_mode": manifest["publication_mode"],
        "verification_mode": "numerical" if numerical_mode else "canonical_exact",
        "issued_identity_verified": bool(enforce_issued and manifest.get("publication_mode") == "canonical_complete"),
        "release_dir": str(rel_dir),
        "generations_verified": generations_verified,
        "mismatches": mismatches,
    }
    if numerical_mode:
        num_st = stats_out.get("numerical_status", "verified" if len(mismatches) == 0 else "failed")
        if len(mismatches) > 0 and num_st != "incomplete_evidence_unverifiable":
            num_st = "failed"
        out_dict["numerical_status"] = num_st
        out_dict["local_figures_rendered"] = int(stats_out.get("local_figures_rendered", 0))
        out_dict["figure_match_modes"] = dict(stats_out.get("figure_match_modes") or {})
        out_dict["reference_compared"] = bool(stats_out.get("reference_compared", False))
        out_dict["candidate_attestation_status"] = stats_out.get(
            "candidate_attestation_status", "unverified_from_published_evidence_only"
        )
        if "candidate_runs_file_count" in stats_out:
            out_dict["candidate_runs_file_count"] = int(stats_out["candidate_runs_file_count"])
    return out_dict


def verify_release_numerical(output_dir: Path = DOCS_V112_DIR) -> dict[str, Any]:
    """Distinct numerical/scientific verification mode (exact ints, C2 OLS abs_tol=1e-12, rel_tol=1e-12, mandatory local figure renders,
    and direct comparison against authenticated issued reference) for canonical AND complete-evidence diagnostic rebuilds (Sol/Opus R24 P0-1)."""
    return verify_release_mirror(
        output_dir,
        verify_all_generations=True,
        require_canonical=False,
        require_issued_identity=False,
        allow_figure_rerender_fallback=True,
        numerical_mode=True,
    )


def _parse_validated_pointer_if_present(output_dir: Path) -> dict[str, Any] | None:
    """Read and validate `CURRENT_RELEASE.json` schema if present (returning None if absent; raising on reparse/malformed)."""
    ptr_path = output_dir / RELEASE_POINTER_NAME
    if _is_reparse_or_symlink(ptr_path):
        raise RuntimeError(f"Refusing reparse-point release pointer: {ptr_path}")
    if not ptr_path.exists():
        return None
    if not ptr_path.is_file():
        raise RuntimeError(f"Release pointer is not a regular file: {ptr_path}")
    ptr_raw = ptr_path.read_bytes()
    if b"\r" in ptr_raw:
        raise RuntimeError(f"Release pointer contains CR/CRLF bytes: {ptr_path}")
    ptr_obj = _loads_strict_json(ptr_raw.decode("utf-8", errors="strict"))
    expected_ptr_keys = {
        "pointer_version", "release_id", "release_relpath", "manifest_sha256",
        "artifact_count", "version", "publication_mode", "published_at_utc",
    }
    if not isinstance(ptr_obj, dict) or set(ptr_obj.keys()) != expected_ptr_keys:
        raise RuntimeError(f"Malformed release pointer schema: {ptr_path}")
    rid = ptr_obj.get("release_id")
    if (
        ptr_obj.get("pointer_version") != "v11.2-ptr-1"
        or not _is_valid_release_id(rid)
        or ptr_obj.get("release_relpath") != f"releases/{rid}"
        or not _is_hex64_str(ptr_obj.get("manifest_sha256"))
        or not _is_exact_int(ptr_obj.get("artifact_count"))
        or ptr_obj.get("artifact_count") != len(EXPECTED_RELEASE_RELPATHS)
        or ptr_obj.get("publication_mode") not in VALID_PUBLICATION_MODES
        or not _is_valid_release_version(ptr_obj.get("version"), publication_mode=ptr_obj.get("publication_mode"))
        or not _is_valid_utc_iso_timestamp(ptr_obj.get("published_at_utc"))
        or (
            ptr_obj.get("publication_mode") == "canonical_complete"
            and not _release_id_matches_published_utc(rid, ptr_obj.get("published_at_utc"))
        )
    ):
        raise RuntimeError(f"Malformed release pointer fields: {ptr_path}")
    return ptr_obj


def _path_matches_protected_generation(
    cand_dir: Path,
    output_dir: Path,
    *,
    active_rel_id: str | None,
) -> bool:
    """Return True if `cand_dir` matches by case-folded name or resolves to the same path/OS filesystem object as
    the active generation or any pinned retained generation (protecting against case/alias collisions cross-platform; Sol R29 P0-2, Opus R30 P1-1)."""
    releases_root = output_dir / "releases"
    protected_ids: list[str] = []
    if active_rel_id:
        protected_ids.append(active_rel_id)
    if _paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir):
        protected_ids.append(TRUSTED_ISSUED_RELEASE_ID)
    protected_ids.extend(TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256.keys())
    for pid in protected_ids:
        if cand_dir.name.lower() == pid.lower() or os.path.normcase(cand_dir.name) == os.path.normcase(pid):
            return True
        pdir = releases_root / pid
        if _same_resolved_path_normcase(cand_dir, pdir):
            return True
        try:
            if cand_dir.exists() and pdir.exists() and os.path.samefile(cand_dir, pdir):
                return True
        except OSError:
            pass
    return False


def _cleanup_atomic_journal_temps(output_dir: Path) -> None:
    """Clean strictly matched non-reparse regular temp files left by interrupted `_fsync_write_text_atomic()`
    writes to `.publish_intent.json`, `.repair_intent.json`, or `CURRENT_RELEASE.json` under `_publish_lock`
    BEFORE journal reconciliation (Sol R28 P0-1, Opus R28 P1-1, Sol R29 P1-3)."""
    if output_dir.is_dir() and not _is_reparse_or_symlink(output_dir):
        removed_top = False
        for entry in sorted(output_dir.iterdir(), key=lambda p: p.name):
            if _REPAIR_INTENT_TMP_RE.fullmatch(entry.name) or _POINTER_TMP_RE.fullmatch(entry.name):
                if _is_reparse_or_symlink(entry):
                    raise RuntimeError(f"Refusing to remove reparse-point atomic journal temp file: {entry}")
                if not entry.is_file():
                    raise RuntimeError(f"Refusing to remove non-regular atomic journal temp entry: {entry}")
                entry.unlink(missing_ok=True)
                removed_top = True
        if removed_top:
            _fsync_dir(output_dir)
    releases_root = output_dir / "releases"
    if _is_reparse_or_symlink(releases_root):
        raise RuntimeError(f"Refusing reparse-point releases root during atomic temp cleanup: {releases_root}")
    if releases_root.is_dir():
        removed_rel = False
        for entry in sorted(releases_root.iterdir(), key=lambda p: p.name):
            if _PUBLISH_INTENT_TMP_RE.fullmatch(entry.name):
                if _is_reparse_or_symlink(entry):
                    raise RuntimeError(f"Refusing to remove reparse-point publish journal temp file: {entry}")
                if not entry.is_file():
                    raise RuntimeError(f"Refusing to remove non-regular publish journal temp entry: {entry}")
                entry.unlink(missing_ok=True)
                removed_rel = True
        if removed_rel:
            _fsync_dir(releases_root)


def _reconcile_interrupted_publish(output_dir: Path) -> bool:
    """Reconcile any interrupted new-generation publication (`releases/.publish_intent.json`) under `_publish_lock`
    BEFORE pointer resolution (Sol R27 P0-1, Sol R29 P0-1 & P0-2, Sol R30 P0-1).

    Returns True iff an unpromoted publish journal was cleared while no authoritative pointer existed
    (so `recover_release_mirror` can surface an explicit message when no committed generation exists; Opus R31 P1-5).
    - Enforces strict canonical generation IDs and OS filesystem-identity guards against active & retained generations.
    - Before deleting an authenticated uncommitted candidate, atomically renames `releases/<cand_id>` to
      `releases/.aborted_cand_<cand_id>` and fsyncs `releases/` so any partial deletion failure (e.g., after
      unlinking `release_manifest.json`) remains deterministically retryable on subsequent recovery attempts!
    """
    releases_root = output_dir / "releases"
    if _is_reparse_or_symlink(releases_root):
        raise RuntimeError(f"Refusing reparse-point releases root during publish reconciliation: {releases_root}")
    intent_path = releases_root / PUBLISH_INTENT_NAME
    if _is_reparse_or_symlink(intent_path):
        raise RuntimeError(f"Refusing reparse-point publish intent file: {intent_path}")
    if not intent_path.exists():
        return False
    if not intent_path.is_file():
        raise RuntimeError(f"Publish intent is not a regular file: {intent_path}")

    raw_intent = intent_path.read_bytes()
    if b"\r" in raw_intent:
        raise RuntimeError(f"Malformed publish intent (CR/CRLF bytes): {intent_path}")
    intent = _loads_strict_json(raw_intent.decode("utf-8", errors="strict"))
    expected_intent_keys = {
        "intent_version", "candidate_release_id", "candidate_manifest_sha256",
        "previous_release_id", "previous_manifest_sha256",
    }
    if (
        not isinstance(intent, dict)
        or set(intent.keys()) != expected_intent_keys
        or intent.get("intent_version") != "v11.2-publish-1"
    ):
        raise RuntimeError(f"Malformed publish intent schema: {intent_path}")
    cand_id = intent.get("candidate_release_id")
    cand_m_sha = intent.get("candidate_manifest_sha256")
    prev_id = intent.get("previous_release_id")
    prev_m_sha = intent.get("previous_manifest_sha256")
    if (
        not _is_valid_release_id(cand_id)
        or not _is_hex64_str(cand_m_sha)
        or (prev_id is not None and not _is_valid_release_id(prev_id))
        or (prev_m_sha is not None and not _is_hex64_str(prev_m_sha))
        or ((prev_id is None) != (prev_m_sha is None))
    ):
        raise RuntimeError(f"Malformed publish intent fields: {intent_path}")

    ptr_obj = _parse_validated_pointer_if_present(output_dir)
    cur_ptr_rel_id = ptr_obj["release_id"] if ptr_obj is not None else None
    cur_ptr_m_sha = ptr_obj["manifest_sha256"] if ptr_obj is not None else None

    if cur_ptr_rel_id == cand_id:
        # Authoritative pointer ALREADY committed to `cand_id`: preserve committed generation & history!
        if cur_ptr_m_sha != cand_m_sha:
            raise RuntimeError(
                f"Publish intent contradicts committed pointer manifest_sha256 for {cand_id} in {output_dir}"
            )
        intent_path.unlink(missing_ok=True)
        _fsync_dir(releases_root)
        return False

    # Authoritative pointer did NOT advance to `cand_id`: require authoritative pointer to match recorded
    # `(previous_release_id, previous_manifest_sha256)` AND protect active/retained generations by OS file identity!
    if cur_ptr_rel_id != prev_id or cur_ptr_m_sha != prev_m_sha:
        raise RuntimeError(
            f"Publish intent previous pointer state ({prev_id!r}/{prev_m_sha}) contradicts authoritative pointer "
            f"({cur_ptr_rel_id!r}/{cur_ptr_m_sha}) in {output_dir}; refusing candidate deletion."
        )

    # Explicit canonical bootstrap recovery branch (Sol R30 P0-1, Opus R30 P1-3):
    # When bootstrapping the exact issued generation with no pointer yet committed:
    # - If the promoted issued generation exists and passes full pinned validation, reconstruct `CURRENT_RELEASE.json`
    #   (verified against `TRUSTED_ISSUED_POINTER_SHA256`) and clear `.publish_intent.json`.
    # - If promotion never occurred, clear the empty `.publish_intent.json` (and any aborted trash) so a fresh publish can proceed.
    if (
        cur_ptr_rel_id is None
        and prev_id is None
        and prev_m_sha is None
        and cand_id == TRUSTED_ISSUED_RELEASE_ID
        and cand_m_sha == TRUSTED_ISSUED_MANIFEST_SHA256
    ):
        boot_dir = releases_root / cand_id
        boot_trash = releases_root / f"{PUBLISH_ABORT_PREFIX}{cand_id}"
        for p_chk in (boot_dir, boot_trash):
            if _is_reparse_or_symlink(p_chk):
                raise RuntimeError(f"Refusing reparse-point path during canonical bootstrap recovery: {p_chk}")
        if boot_dir.exists():
            if not boot_dir.is_dir() or boot_dir.resolve().name != cand_id:
                raise RuntimeError(f"Canonical bootstrap candidate invalid directory: {boot_dir}")
            boot_m_path = boot_dir / RELEASE_MANIFEST_NAME
            if not boot_m_path.is_file() or _is_reparse_or_symlink(boot_m_path):
                raise RuntimeError(f"Canonical bootstrap candidate missing manifest: {boot_dir}")
            boot_m_bytes = boot_m_path.read_bytes()
            if hashlib.sha256(boot_m_bytes).hexdigest() != TRUSTED_ISSUED_MANIFEST_SHA256:
                raise RuntimeError(f"Canonical bootstrap candidate manifest digest mismatch in {boot_dir}")
            validate_release_directory(boot_dir, verify_manifest=True, preloaded_manifest_bytes=boot_m_bytes)
            m_obj = _loads_strict_json(boot_m_bytes.decode("utf-8", errors="strict"))
            ptr_out = {
                "pointer_version": "v11.2-ptr-1",
                "release_id": m_obj["release_id"],
                "release_relpath": f"releases/{m_obj['release_id']}",
                "manifest_sha256": TRUSTED_ISSUED_MANIFEST_SHA256,
                "artifact_count": m_obj["artifact_count"],
                "version": m_obj["version"],
                "publication_mode": m_obj["publication_mode"],
                "published_at_utc": m_obj["published_at_utc"],
            }
            ptr_text_out = json.dumps(ptr_out, indent=2, sort_keys=True, allow_nan=False) + "\n"
            if hashlib.sha256(ptr_text_out.encode("utf-8")).hexdigest() != TRUSTED_ISSUED_POINTER_SHA256:
                raise RuntimeError(
                    f"Reconstructed canonical bootstrap pointer disagrees with TRUSTED_ISSUED_POINTER_SHA256 in {output_dir}"
                )
            _fsync_write_text_atomic(output_dir / RELEASE_POINTER_NAME, ptr_text_out, sync_parent_dir=True)
            if boot_trash.exists():
                if not boot_trash.is_dir():
                    raise RuntimeError(f"Aborted bootstrap trash entry is not a directory: {boot_trash}")
                shutil.rmtree(boot_trash)
                _fsync_dir(releases_root)
            intent_path.unlink(missing_ok=True)
            _fsync_dir(releases_root)
            return False
        if boot_trash.exists():
            if not boot_trash.is_dir():
                raise RuntimeError(f"Aborted bootstrap trash entry is not a directory: {boot_trash}")
            shutil.rmtree(boot_trash)
            _fsync_dir(releases_root)
        intent_path.unlink(missing_ok=True)
        _fsync_dir(releases_root)
        return True

    cand_dir = releases_root / cand_id
    trash_dir = releases_root / f"{PUBLISH_ABORT_PREFIX}{cand_id}"
    for p_chk in (cand_dir, trash_dir):
        if _is_reparse_or_symlink(p_chk):
            raise RuntimeError(f"Refusing reparse-point candidate path during publish reconciliation: {p_chk}")
        if _path_matches_protected_generation(p_chk, output_dir, active_rel_id=cur_ptr_rel_id):
            raise RuntimeError(
                f"Publish intent candidate path {p_chk.name!r} resolves to active or protected retained generation in {output_dir}; refusing deletion."
            )

    # Case 1: Previous authenticated cleanup ALREADY atomically renamed `cand_dir -> trash_dir` and faulted mid-rmtree
    # (possibly after unlinking `release_manifest.json`): retry deletion of `trash_dir` directly (Sol R29 P0-1)!
    if trash_dir.exists() and not cand_dir.exists():
        if not trash_dir.is_dir():
            raise RuntimeError(f"Aborted publish trash entry is not a directory: {trash_dir}")
        shutil.rmtree(trash_dir)
        _fsync_dir(releases_root)
        intent_path.unlink(missing_ok=True)
        _fsync_dir(releases_root)
        return cur_ptr_rel_id is None

    # Case 2: Authenticate `cand_dir` FIRST (exact on-disk casing + present manifest matching `cand_m_sha`),
    # atomically rename `cand_dir -> trash_dir`, then recursively delete `trash_dir` before unlinking journal!
    if cand_dir.exists():
        if not cand_dir.is_dir():
            raise RuntimeError(f"Uncommitted publish candidate is not a directory: {cand_dir}")
        if cand_dir.resolve().name != cand_id:
            raise RuntimeError(
                f"Uncommitted publish candidate on-disk name {cand_dir.resolve().name!r} differs from journal {cand_id!r}; refusing deletion."
            )
        cand_m_path = cand_dir / RELEASE_MANIFEST_NAME
        if _is_reparse_or_symlink(cand_m_path):
            raise RuntimeError(f"Refusing reparse-point manifest inside uncommitted candidate: {cand_m_path}")
        if not cand_m_path.is_file():
            raise RuntimeError(
                f"Uncommitted publish candidate {cand_id} in {output_dir} is missing {RELEASE_MANIFEST_NAME}; "
                "refusing unauthenticated deletion and preserving publish journal for diagnosis."
            )
        actual_cand_sha = hashlib.sha256(cand_m_path.read_bytes()).hexdigest()
        if actual_cand_sha != cand_m_sha:
            raise RuntimeError(
                f"Publish intent candidate_manifest_sha256 mismatch for {cand_id} in {output_dir}; "
                "refusing deletion to protect committed history."
            )
        if trash_dir.exists():
            if not trash_dir.is_dir():
                raise RuntimeError(f"Aborted publish trash entry is not a directory: {trash_dir}")
            shutil.rmtree(trash_dir)
            _fsync_dir(releases_root)
        os.replace(cand_dir, trash_dir)
        _fsync_dir(releases_root)
        shutil.rmtree(trash_dir)
        _fsync_dir(releases_root)
    intent_path.unlink(missing_ok=True)
    _fsync_dir(releases_root)
    return cur_ptr_rel_id is None


def _reconcile_interrupted_repair(output_dir: Path) -> None:
    """Reconcile any interrupted issued-generation repair under `_publish_lock` BEFORE pointer resolution (Sol R26 P0-2, Opus R26/R27 P1-1..3, Sol R27 P1-3).

    Handles ALL interrupted promotion states safely:
    - `.repair_intent.json` is authenticated against `CURRENT_RELEASE.json` (when present) and against
      `(TRUSTED_ISSUED_RELEASE_ID, TRUSTED_ISSUED_MANIFEST_SHA256)` on issued-anchored directories BEFORE
      any rename or deletion.
    - Legacy `.repair_old_*` fallback without `.repair_intent.json` validates the pointer schema AND requires
      exact manifest SHA-256 + full release-directory validation before restoring (preserving mismatched
      quarantines untouched for diagnosis).
    """
    releases_root = output_dir / "releases"
    intent_path = output_dir / REPAIR_INTENT_NAME
    if _is_reparse_or_symlink(intent_path):
        raise RuntimeError(f"Refusing reparse-point repair intent file: {intent_path}")
    if _is_reparse_or_symlink(releases_root):
        raise RuntimeError(f"Refusing reparse-point releases root during repair reconciliation: {releases_root}")

    if intent_path.exists():
        if not intent_path.is_file():
            raise RuntimeError(f"Repair intent is not a regular file: {intent_path}")
        raw_intent = intent_path.read_bytes()
        if b"\r" in raw_intent:
            raise RuntimeError(f"Malformed repair intent (CR/CRLF bytes): {intent_path}")
        intent = _loads_strict_json(raw_intent.decode("utf-8", errors="strict"))
        expected_repair_keys = {
            "intent_version", "release_id", "expected_manifest_sha256", "stage_path", "quarantine_name",
        }
        if (
            not isinstance(intent, dict)
            or set(intent.keys()) != expected_repair_keys
            or intent.get("intent_version") != "v11.2-repair-1"
        ):
            raise RuntimeError(f"Malformed repair intent schema: {intent_path}")
        rel_id = intent.get("release_id")
        exp_sha = intent.get("expected_manifest_sha256")
        stage_str = intent.get("stage_path")
        quar_name = intent.get("quarantine_name")
        if (
            not _is_valid_release_id(rel_id)
            or not _is_hex64_str(exp_sha)
            or not isinstance(stage_str, str)
            or not stage_str.strip()
            or not isinstance(quar_name, str)
            or not _REPAIR_OLD_RE.fullmatch(quar_name)
        ):
            raise RuntimeError(f"Malformed repair intent fields: {intent_path}")

        # Authenticate repair intent BEFORE any rename or deletion (Opus R27 P1-1)!
        ptr_obj = _parse_validated_pointer_if_present(output_dir)
        if ptr_obj is not None:
            if rel_id != ptr_obj["release_id"] or exp_sha != ptr_obj["manifest_sha256"]:
                raise RuntimeError(
                    f"Unauthenticated repair intent in {output_dir} contradicts authoritative pointer "
                    f"({rel_id!r}/{exp_sha} != {ptr_obj['release_id']!r}/{ptr_obj['manifest_sha256']}); refusing destructive reconciliation."
                )
        if _paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir):
            if rel_id != TRUSTED_ISSUED_RELEASE_ID or exp_sha != TRUSTED_ISSUED_MANIFEST_SHA256:
                raise RuntimeError(
                    f"Unauthenticated repair intent in issued-anchored {output_dir} contradicts issued pins "
                    f"({rel_id!r}/{exp_sha} != {TRUSTED_ISSUED_RELEASE_ID!r}/{TRUSTED_ISSUED_MANIFEST_SHA256}); refusing reconciliation."
                )

        release_dir = releases_root / rel_id
        quar_dir = releases_root / quar_name
        stage_p = Path(stage_str)
        for p_chk in (release_dir, quar_dir):
            if _is_reparse_or_symlink(p_chk):
                raise RuntimeError(f"Refusing reparse-point path during repair reconciliation: {p_chk}")

        def _dir_matches_expected(d: Path, *, allow_stage_dirname: bool = False) -> bool:
            if not d.exists() or not d.is_dir() or _is_reparse_or_symlink(d):
                return False
            mp = d / RELEASE_MANIFEST_NAME
            if not mp.is_file() or _is_reparse_or_symlink(mp):
                return False
            try:
                mb = mp.read_bytes()
                if hashlib.sha256(mb).hexdigest() != exp_sha:
                    return False
                validate_release_directory(
                    d,
                    verify_manifest=True,
                    preloaded_manifest_bytes=mb,
                    expected_release_id_override=(rel_id if allow_stage_dirname else None),
                )
                return True
            except Exception:
                return False

        def _ensure_pointer_if_missing(rel_d: Path) -> None:
            ptr_p = output_dir / RELEASE_POINTER_NAME
            if ptr_p.exists() or _is_reparse_or_symlink(ptr_p):
                return
            m_bytes = (rel_d / RELEASE_MANIFEST_NAME).read_bytes()
            m_obj = _loads_strict_json(m_bytes.decode("utf-8", errors="strict"))
            ptr_out = {
                "pointer_version": "v11.2-ptr-1",
                "release_id": m_obj["release_id"],
                "release_relpath": f"releases/{m_obj['release_id']}",
                "manifest_sha256": hashlib.sha256(m_bytes).hexdigest(),
                "artifact_count": m_obj["artifact_count"],
                "version": m_obj["version"],
                "publication_mode": m_obj["publication_mode"],
                "published_at_utc": m_obj["published_at_utc"],
            }
            _fsync_write_text_atomic(
                ptr_p,
                json.dumps(ptr_out, indent=2, sort_keys=True, allow_nan=False) + "\n",
                sync_parent_dir=True,
            )

        if _dir_matches_expected(release_dir):
            # Killed after rename 2 (or already valid): ensure pointer exists, delete quarantine & intent.
            _ensure_pointer_if_missing(release_dir)
            if quar_dir.exists() and not _is_reparse_or_symlink(quar_dir):
                shutil.rmtree(quar_dir, ignore_errors=True)
                _fsync_dir(releases_root)
            intent_path.unlink(missing_ok=True)
            _fsync_dir(output_dir)
            return

        stage_valid = False
        if stage_p.exists() and stage_p.is_dir():
            _assert_output_dir_disjoint_from_protected_paths(stage_p, allow_self_manifest=True)
            stage_valid = _dir_matches_expected(stage_p, allow_stage_dirname=True)

        if not release_dir.exists():
            # Killed between rename 1 (`release_dir -> quar_dir`) and rename 2 (`stage_p -> release_dir`):
            if stage_valid:
                os.replace(stage_p, release_dir)
                _fsync_dir(releases_root)
                validate_release_directory(release_dir, verify_manifest=True)
                _ensure_pointer_if_missing(release_dir)
                if quar_dir.exists() and not _is_reparse_or_symlink(quar_dir):
                    shutil.rmtree(quar_dir, ignore_errors=True)
                    _fsync_dir(releases_root)
                intent_path.unlink(missing_ok=True)
                _fsync_dir(output_dir)
                return
            if quar_dir.exists() and not _is_reparse_or_symlink(quar_dir):
                os.replace(quar_dir, release_dir)
                _fsync_dir(releases_root)
                intent_path.unlink(missing_ok=True)
                _fsync_dir(output_dir)
                return
            raise RuntimeError(
                f"Interrupted repair intent in {output_dir} has neither valid staged replacement nor quarantine for {rel_id}"
            )

        # `release_dir` still exists and is invalid (killed after persisting intent, before rename 1, or mid-rollback):
        if stage_valid:
            if quar_dir.exists() and not _is_reparse_or_symlink(quar_dir):
                shutil.rmtree(quar_dir, ignore_errors=True)
            os.replace(release_dir, quar_dir)
            _fsync_dir(releases_root)
            try:
                os.replace(stage_p, release_dir)
                _fsync_dir(releases_root)
                validate_release_directory(release_dir, verify_manifest=True)
            except Exception:
                if release_dir.exists():
                    shutil.rmtree(release_dir, ignore_errors=True)
                if quar_dir.exists() and not release_dir.exists():
                    os.replace(quar_dir, release_dir)
                    _fsync_dir(releases_root)
                raise
            _ensure_pointer_if_missing(release_dir)
            if quar_dir.exists() and not _is_reparse_or_symlink(quar_dir):
                shutil.rmtree(quar_dir, ignore_errors=True)
                _fsync_dir(releases_root)
            intent_path.unlink(missing_ok=True)
            _fsync_dir(output_dir)
            return

        # No valid stage available while `release_dir` is damaged: if a valid `quar_dir` exists, restore it;
        # if an invalid `quar_dir` still exists, preserve BOTH journal & quarantine for diagnosis (Opus R27 P1-2)!
        if quar_dir.exists() and not _is_reparse_or_symlink(quar_dir):
            if _dir_matches_expected(quar_dir, allow_stage_dirname=True):
                broken_tmp = releases_root / f".repair_broken_{os.getpid()}_{uuid.uuid4().hex[:8]}"
                os.replace(release_dir, broken_tmp)
                _fsync_dir(releases_root)
                try:
                    os.replace(quar_dir, release_dir)
                    _fsync_dir(releases_root)
                    validate_release_directory(release_dir, verify_manifest=True)
                except Exception:
                    if not release_dir.exists() and broken_tmp.exists():
                        os.replace(broken_tmp, release_dir)
                        _fsync_dir(releases_root)
                    raise
                shutil.rmtree(broken_tmp, ignore_errors=True)
                _fsync_dir(releases_root)
                intent_path.unlink(missing_ok=True)
                _fsync_dir(output_dir)
                return
            raise RuntimeError(
                f"Interrupted repair in {output_dir} has damaged target and unvalidatable quarantine {quar_dir.name}; "
                "preserving repair journal and quarantine for diagnosis."
            )

        intent_path.unlink(missing_ok=True)
        _fsync_dir(output_dir)
        return

    # Authenticated fallback when `.repair_intent.json` is absent: if a valid `CURRENT_RELEASE.json` points to
    # a missing `releases/<id>`, restore ONLY a uniquely authenticated `releases/.repair_old_*` whose manifest
    # matches `manifest_sha256` AND passes full directory validation (preserving mismatched quarantines untouched; Sol R27 P1-3, Opus R27 P1-3)!
    if not releases_root.is_dir():
        return
    try:
        ptr_obj = _parse_validated_pointer_if_present(output_dir)
    except Exception:
        return
    if ptr_obj is None:
        return
    ptr_rel_id = ptr_obj["release_id"]
    exp_m_sha = ptr_obj["manifest_sha256"]
    target_dir = releases_root / ptr_rel_id
    if target_dir.exists() or _is_reparse_or_symlink(target_dir):
        return
    quarantines = [
        p for p in sorted(releases_root.iterdir(), key=lambda x: x.name)
        if _REPAIR_OLD_RE.fullmatch(p.name) and p.is_dir() and not _is_reparse_or_symlink(p)
    ]
    if not quarantines:
        return
    matched_q: list[Path] = []
    for q in quarantines:
        qm = q / RELEASE_MANIFEST_NAME
        if not qm.is_file() or _is_reparse_or_symlink(qm):
            continue
        try:
            qm_bytes = qm.read_bytes()
            if hashlib.sha256(qm_bytes).hexdigest() != exp_m_sha:
                continue
            validate_release_directory(
                q,
                verify_manifest=True,
                preloaded_manifest_bytes=qm_bytes,
                expected_release_id_override=ptr_rel_id,
            )
            matched_q.append(q)
        except Exception:
            continue
    if len(matched_q) == 1:
        os.replace(matched_q[0], target_dir)
        _fsync_dir(releases_root)


def recover_release_mirror(output_dir: Path = DOCS_V112_DIR) -> Path:
    """Re-synchronize top-level convenience mirror strictly from `CURRENT_RELEASE.json` under `_publish_lock`,
    reconcile any interrupted publish (`releases/.publish_intent.json`) or repair (`.repair_intent.json`),
    safely clean unowned crashed scratch directories while NEVER deleting an actively owned publisher stage,
    and verify the FULL generation inventory before reporting success (Sol R14 P0-4, Sol R26 P0-2, Sol R27 P0-1)."""
    _assert_output_dir_disjoint_from_protected_paths(output_dir)
    with _publish_lock(output_dir):
        _assert_no_reparse_paths(output_dir, check_mirror=True, check_releases=True)
        _cleanup_atomic_journal_temps(output_dir)
        cleared_unpromoted_journal = _reconcile_interrupted_publish(output_dir)
        _reconcile_interrupted_repair(output_dir)
        try:
            rel_dir, _ = resolve_current_release(output_dir, verify_checksums=True)
        except RuntimeError as exc:
            if cleared_unpromoted_journal and "Release pointer missing" in str(exc):
                raise RuntimeError(
                    f"Release pointer missing (uncommitted publish journal cleaned up; no committed generation to recover): "
                    f"{output_dir / RELEASE_POINTER_NAME}"
                ) from exc
            raise
        _sync_top_level_mirror_from_immutable(rel_dir, output_dir)
        releases_root = output_dir / "releases"
        if releases_root.is_dir() and not _is_reparse_or_symlink(releases_root):
            removed_rel_scratch = False
            for entry_q in sorted(releases_root.iterdir(), key=lambda p: p.name):
                if (
                    _REPAIR_OLD_RE.fullmatch(entry_q.name)
                    or _REPAIR_BROKEN_RE.fullmatch(entry_q.name)
                    or _ABORTED_CAND_RE.fullmatch(entry_q.name)
                ):
                    if _is_reparse_or_symlink(entry_q):
                        raise RuntimeError(f"Refusing to remove reparse-point repair/abort scratch during recovery: {entry_q}")
                    if entry_q.is_dir():
                        shutil.rmtree(entry_q)
                    else:
                        entry_q.unlink(missing_ok=True)
                    removed_rel_scratch = True
            if removed_rel_scratch:
                _fsync_dir(releases_root)
        active_stages: set[str] = set()
        for pattern in (".staging_*", ".backup_*", ".mirror_tmp_*"):
            for leftover in sorted(output_dir.glob(pattern)):
                if _is_reparse_or_symlink(leftover):
                    raise RuntimeError(f"Refusing to remove reparse-point scratch entry during recovery: {leftover}")
                if pattern == ".staging_*":
                    with _try_claim_dead_stage_lock(
                        output_dir, leftover.name, retire_if_stage_absent=True
                    ) as claimed:
                        if not claimed:
                            active_stages.add(leftover.name)
                            continue
                        if leftover.exists():
                            if leftover.is_dir():
                                shutil.rmtree(leftover)
                            else:
                                leftover.unlink(missing_ok=True)
                else:
                    if leftover.is_dir():
                        shutil.rmtree(leftover)
                    else:
                        leftover.unlink(missing_ok=True)
        # Sweep orphan `.lock_.staging_*.lock` sentinels whose stage directory is already gone (e.g. crash between
        # stage promotion and `_stage_owner_lock` finally cleanup), retiring each sentinel atomically under
        # `_stage_registry_lock` (and while holding the sentinel lock on POSIX) so no cooperating publisher can
        # acquire or race it (Sol R33 P1-1, Sol R34 P0-2, Opus R33 P1-5)!
        for lock_entry in sorted(output_dir.glob(".lock_.staging_*.lock")):
            if _is_reparse_or_symlink(lock_entry):
                raise RuntimeError(f"Refusing to remove reparse-point orphan stage lock during recovery: {lock_entry}")
            if not lock_entry.is_file():
                continue
            stage_name_l = lock_entry.name[len(".lock_"):-len(".lock")]
            if stage_name_l in active_stages or (output_dir / stage_name_l).exists():
                continue
            with _try_claim_dead_stage_lock(
                output_dir, stage_name_l, retire_if_stage_absent=True
            ) as claimed_orphan:
                if not claimed_orphan:
                    active_stages.add(stage_name_l)
        is_issued_rec = _paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir)
        post = verify_release_mirror(
            output_dir,
            verify_all_generations=True,
            require_canonical=is_issued_rec,
            require_issued_identity=is_issued_rec,
        )
        # Resolve residual `.staging_*` presence AND ownership atomically under `_stage_registry_lock` so stages
        # already cleanly retired after the final scan (`absent_cleared`) or still owned by a live concurrent
        # publisher (`actively_owned`) are never falsely rejected, while any present unowned stage (`present_unowned`)
        # continues to fail closed (Sol R34 P0-2, Sol R35 P0-2)!
        residual: list[str] = []
        for m in post["mismatches"]:
            if m.startswith("leftover_temp:.staging_"):
                sn = m[len("leftover_temp:"):]
                state_sn = _classify_residual_stage_under_registry_lock(output_dir, sn)
                if state_sn in ("absent_cleared", "actively_owned"):
                    continue
            residual.append(m)
        if residual:
            raise RuntimeError(f"Mirror recovery left residual mismatches: {residual}")
        return rel_dir


def _sync_top_level_mirror_from_immutable(release_dir: Path, output_dir: Path) -> None:
    """Synchronize top-level convenience mirror from an immutable release directory with rollback & backup preservation."""
    _assert_no_reparse_paths(output_dir, check_mirror=True, check_releases=True)
    mirror_tmp, backup_dir, pairs, created_new, backed_up = _prepare_mirror_and_backup(release_dir, output_dir)
    expected_sets = {"tables": set(EXPECTED_CSV_FILES), "figures": set(EXPECTED_PNG_FILES)}
    try:
        for src, dst in pairs:
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.replace(src, dst)
        for sub, exp_names in expected_sets.items():
            sub_dir = output_dir / sub
            if sub_dir.is_dir():
                for f in sorted(sub_dir.iterdir()):
                    if f.is_file() and f.name not in exp_names:
                        f.unlink(missing_ok=True)
    except Exception as orig_exc:
        rb_ok, rb_errs = _rollback_mirror_preserving_backup_on_fault(backed_up, created_new, backup_dir)
        if not rb_ok:
            raise RuntimeError(
                f"Top-level mirror sync failed ({orig_exc}) AND rollback faulted ({rb_errs}); "
                f"recovery backup preserved at {backup_dir}"
            ) from orig_exc
        raise
    else:
        shutil.rmtree(backup_dir, ignore_errors=True)
    finally:
        shutil.rmtree(mirror_tmp, ignore_errors=True)


def _publish_immutable_release(
    stage_dir: Path,
    output_dir: Path,
    *,
    version: str,
    publication_mode: str,
    expected_csv_shas: Mapping[str, str],
    sync_top_level_mirror: bool = True,
    issue_new_release: bool = False,
) -> dict[str, Any]:
    """Publish an immutable release directory and atomically commit `CURRENT_RELEASE.json` BEFORE syncing mirror (Sol R13 P0-3 / P1-3).

    Guarantees:
    - Preflights output ancestors, lock paths, releases root, pointer, and mirror targets against symlinks/junctions
      BEFORE writing `release_manifest.json` or creating any directory, and re-validates inside `_publish_lock`.
      (Single-user local filesystem threat model; concurrent lock-ignoring same-user path replacement between
      preflight and `os.replace` is explicitly outside scope.)
    - Entire staged tree validated against exact 15-file inventory (zero extra root or nested files/dirs); every
      staged artifact and `release_manifest.json` is strictly fsynced before pointer commit (Windows/NTFS lacks
      portable directory-fd `fsync`, documented in Report §6).
    - Cross-thread & cross-process exclusive lock (`_publish_lock`) serializes concurrent writers & recovery.
    - Committed immutable generations under `releases/` are NEVER automatically pruned, so paused readers
      across arbitrarily many subsequent publications always retain their resolved immutable snapshot.
    - Pointer-first commit order: `CURRENT_RELEASE.json` is atomically replaced FIRST via single `os.replace`,
      and the non-authoritative top-level convenience mirror is synchronized AFTER pointer commit; if mirror
      sync or rollback faults, `.backup_*` is preserved and `recover_release_mirror()` reconciles mirror bytes
      and leftover crash scratch directories cleanly against `CURRENT_RELEASE.json`.
    """
    if publication_mode not in VALID_PUBLICATION_MODES:
        raise RuntimeError(f"Invalid publication_mode: {publication_mode!r}")
    if not _is_valid_release_version(version, publication_mode=publication_mode):
        raise RuntimeError(f"Invalid or non-canonical release version {version!r} for publication_mode={publication_mode!r}")
    if issue_new_release and publication_mode != "canonical_complete":
        raise RuntimeError(
            f"issue_new_release=True is only permitted for canonical_complete publications (got {publication_mode!r})"
        )
    _assert_output_dir_disjoint_from_protected_paths(output_dir, extra_write_paths=(stage_dir,))
    # Preflight output ancestors, mirror, releases, locks AND ALL unresolved ancestors of `stage_dir` BEFORE ANY WRITE (Sol R14 P0-3)!
    _assert_no_reparse_paths(
        output_dir,
        check_mirror=sync_top_level_mirror,
        check_releases=True,
        extra_paths=(stage_dir,),
    )
    # Fail fast BEFORE creating any directory or touching staging if target already holds the issued pointer and caller attempts non-canonical overwrite (Sol R25 P0-2, Opus R25 P1-1)!
    is_issued_pre = _paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir)
    if is_issued_pre and not issue_new_release and publication_mode != "canonical_complete":
        raise RuntimeError(
            f"Refusing non-canonical ({publication_mode!r}) overwrite of issued-anchored directory without --issue-new-release: {output_dir}"
        )
    output_dir.mkdir(parents=True, exist_ok=True)
    with _stage_owner_lock(stage_dir, output_dir):
        artifacts, raw_stage_bytes = _validate_release_directory_with_buffers(
            stage_dir, expected_csv_shas=expected_csv_shas, verify_manifest=False
        )
        _validate_results_payload_consistency(
            stage_dir,
            expected_version=version,
            expected_publication_mode=publication_mode,
            actual_artifacts=artifacts,
            raw_bytes_by_rel=raw_stage_bytes,
        )

        # Protect issued-anchored directories (`docs/v11.2/` or any copy holding `TRUSTED_ISSUED_POINTER_SHA256`):
        # - Non-canonical/diagnostic publishes into issued-anchored targets are ALWAYS refused without `issue_new_release=True`.
        # - Canonical publishes whose 15 staged artifacts reproduce `TRUSTED_ISSUED_MANIFEST_SHA256` byte-for-byte
        #   idempotently preserve or crash-safely restore `(TRUSTED_ISSUED_RELEASE_ID, TRUSTED_ISSUED_PUBLISHED_AT_UTC)`.
        # - Canonical publishes with altered bytes refuse overwriting the issued pointer without `issue_new_release=True` (Sol R24/R25 P0-2)!
        is_issued_target = _paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir)
        reuse_issued_identity = False
        if is_issued_target and not issue_new_release:
            if publication_mode != "canonical_complete":
                raise RuntimeError(
                    f"Refusing non-canonical ({publication_mode!r}) overwrite of issued-anchored directory without --issue-new-release: {output_dir}"
                )
            cand_manifest_obj: dict[str, Any] = {
                "manifest_version": "v11.2-release-1",
                "release_id": TRUSTED_ISSUED_RELEASE_ID,
                "version": version,
                "publication_mode": publication_mode,
                "published_at_utc": TRUSTED_ISSUED_PUBLISHED_AT_UTC,
                "artifact_count": len(artifacts),
                "artifacts": artifacts,
            }
            cand_manifest_bytes = (
                json.dumps(cand_manifest_obj, indent=2, sort_keys=True, allow_nan=False) + "\n"
            ).replace("\r\n", "\n").encode("utf-8")
            cand_manifest_sha = hashlib.sha256(cand_manifest_bytes).hexdigest()
            if cand_manifest_sha != TRUSTED_ISSUED_MANIFEST_SHA256:
                raise RuntimeError(
                    f"Staged canonical artifacts differ from issued release pins ({cand_manifest_sha} != {TRUSTED_ISSUED_MANIFEST_SHA256}); "
                    "refusing to overwrite issued release pointer without --issue-new-release "
                    "(rebuild into a separate --output-dir for numerical verification)."
                )
            release_id = TRUSTED_ISSUED_RELEASE_ID
            published_at_utc = TRUSTED_ISSUED_PUBLISHED_AT_UTC
            reuse_issued_identity = True
        else:
            now_utc = datetime.now(timezone.utc)
            published_at_utc = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
            release_id = f"rel_{now_utc.strftime('%Y%m%dT%H%M%SZ')}_{uuid.uuid4().hex[:8]}"

        manifest_obj: dict[str, Any] = {
            "manifest_version": "v11.2-release-1",
            "release_id": release_id,
            "version": version,
            "publication_mode": publication_mode,
            "published_at_utc": published_at_utc,
            "artifact_count": len(artifacts),
            "artifacts": artifacts,
        }
        manifest_text = json.dumps(manifest_obj, indent=2, sort_keys=True, allow_nan=False) + "\n"
        manifest_path_stage = stage_dir / RELEASE_MANIFEST_NAME
        manifest_path_stage.write_bytes(manifest_text.replace("\r\n", "\n").encode("utf-8"))
        manifest_sha = hashlib.sha256(manifest_path_stage.read_bytes()).hexdigest()
        for rel in EXPECTED_RELEASE_RELPATHS:
            _fsync_file(stage_dir / rel)
        _fsync_file(manifest_path_stage)
        # Sync staged subdirectories & stage root before generation promotion on POSIX (Sol R17 P0-3)!
        _fsync_dir(stage_dir / "tables")
        _fsync_dir(stage_dir / "figures")
        _fsync_dir(stage_dir)

        pointer_obj = {
            "pointer_version": "v11.2-ptr-1",
            "release_id": release_id,
            "release_relpath": f"releases/{release_id}",
            "manifest_sha256": manifest_sha,
            "artifact_count": len(artifacts),
            "version": version,
            "publication_mode": publication_mode,
            "published_at_utc": published_at_utc,
        }
        pointer_text = json.dumps(pointer_obj, indent=2, sort_keys=True, allow_nan=False) + "\n"

        with _publish_lock(output_dir):
            # Re-validate mirror, pointer, lock, stage ancestors, releases root, AND issued-pointer identity INSIDE exclusive publish lock (Sol R25 P0-2)!
            _assert_no_reparse_paths(
                output_dir,
                check_mirror=sync_top_level_mirror,
                check_releases=True,
                extra_paths=(stage_dir,),
            )
            _cleanup_atomic_journal_temps(output_dir)
            _reconcile_interrupted_publish(output_dir)
            _reconcile_interrupted_repair(output_dir)
            # Validate ANY existing `CURRENT_RELEASE.json` AND authenticate its binding BEFORE branching so neither
            # issued-reuse nor new-generation publication can silently overwrite a malformed, contradictory, or
            # superseded pointer (Sol R30 P0-2, Sol R31 P0-1, Opus R31 P1-1)!
            existing_ptr_locked = _parse_validated_pointer_if_present(output_dir)
            is_issued_locked = _paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir)
            if is_issued_locked and not issue_new_release:
                if publication_mode != "canonical_complete":
                    raise RuntimeError(
                        f"Refusing non-canonical ({publication_mode!r}) overwrite of issued-anchored directory under publish lock without --issue-new-release: {output_dir}"
                    )
                if not reuse_issued_identity:
                    raise RuntimeError(
                        f"Issued release pointer detected under publish lock in {output_dir}; "
                        "refusing unpinned canonical replacement without --issue-new-release."
                    )
            ptr_path = output_dir / RELEASE_POINTER_NAME
            if existing_ptr_locked is not None:
                if reuse_issued_identity:
                    existing_ptr_sha = hashlib.sha256(ptr_path.read_bytes()).hexdigest()
                    if (
                        existing_ptr_sha != TRUSTED_ISSUED_POINTER_SHA256
                        or existing_ptr_locked["release_id"] != TRUSTED_ISSUED_RELEASE_ID
                        or existing_ptr_locked["manifest_sha256"] != TRUSTED_ISSUED_MANIFEST_SHA256
                    ):
                        raise RuntimeError(
                            f"Existing release pointer in {output_dir} contradicts issued release identity "
                            f"(release_id={existing_ptr_locked['release_id']!r}, "
                            f"manifest_sha256={existing_ptr_locked['manifest_sha256']}); "
                            "refusing silent pointer replacement."
                        )
                else:
                    # Authenticate predecessor pointer AND validate its manifest schema, 15-file inventory, and
                    # applicable issued/retained pin BEFORE promoting a new generation (Sol R31 P0-1, Sol R32 P0-1)!
                    prev_rel_id_chk = existing_ptr_locked["release_id"]
                    prev_exp_ret_sha = TRUSTED_RETAINED_GENERATION_MANIFEST_SHA256.get(prev_rel_id_chk)
                    if prev_exp_ret_sha is not None:
                        prev_dir_chk, _ = resolve_current_release(
                            output_dir,
                            verify_checksums=False,
                            require_issued_identity=False,
                        )
                        prev_m_bytes = (prev_dir_chk / RELEASE_MANIFEST_NAME).read_bytes()
                        if hashlib.sha256(prev_m_bytes).hexdigest() != prev_exp_ret_sha:
                            raise RuntimeError(
                                f"Existing retained predecessor {prev_rel_id_chk!r} manifest SHA-256 disagrees "
                                f"with retained pin in {output_dir}"
                            )
                        validate_release_directory(
                            prev_dir_chk,
                            verify_manifest=True,
                            preloaded_manifest_bytes=prev_m_bytes,
                            historical_predecessor_mode=True,
                        )
                    elif (
                        is_issued_locked
                        and prev_rel_id_chk == TRUSTED_ISSUED_RELEASE_ID
                        and existing_ptr_locked.get("publication_mode") == "canonical_complete"
                    ):
                        existing_ptr_sha = hashlib.sha256(ptr_path.read_bytes()).hexdigest()
                        if (
                            existing_ptr_sha != TRUSTED_ISSUED_POINTER_SHA256
                            or existing_ptr_locked["manifest_sha256"] != TRUSTED_ISSUED_MANIFEST_SHA256
                        ):
                            raise RuntimeError(
                                f"Existing issued predecessor pointer in {output_dir} contradicts issued release pins; "
                                "refusing new-generation promotion over unauthenticated predecessor."
                            )
                        prev_dir_chk, _ = resolve_current_release(
                            output_dir,
                            verify_checksums=False,
                            require_issued_identity=False,
                        )
                        prev_m_bytes = (prev_dir_chk / RELEASE_MANIFEST_NAME).read_bytes()
                        if hashlib.sha256(prev_m_bytes).hexdigest() != TRUSTED_ISSUED_MANIFEST_SHA256:
                            raise RuntimeError(
                                f"Existing issued predecessor manifest SHA-256 disagrees with issued pin in {output_dir}"
                            )
                        validate_release_directory(
                            prev_dir_chk,
                            verify_manifest=True,
                            preloaded_manifest_bytes=prev_m_bytes,
                            historical_predecessor_mode=True,
                        )
                    else:
                        resolve_current_release(
                            output_dir,
                            verify_checksums=True,
                            require_issued_identity=False,
                        )
            releases_root = output_dir / "releases"
            releases_created = not releases_root.exists()
            releases_root.mkdir(parents=True, exist_ok=True)
            if releases_created:
                _fsync_dir(output_dir)
            release_dir = releases_root / release_id

            moved_to_releases = False
            pointer_committed = False
            quarantine_dir: Path | None = None
            intent_path: Path | None = None
            publish_intent_path: Path | None = None
            try:
                if reuse_issued_identity and release_dir.exists():
                    existing_valid_for_reuse = False
                    if release_dir.is_dir() and not _is_reparse_or_symlink(release_dir):
                        existing_m = release_dir / RELEASE_MANIFEST_NAME
                        if existing_m.is_file() and not _is_reparse_or_symlink(existing_m):
                            try:
                                existing_m_bytes = existing_m.read_bytes()
                                if hashlib.sha256(existing_m_bytes).hexdigest() == TRUSTED_ISSUED_MANIFEST_SHA256:
                                    validate_release_directory(
                                        release_dir,
                                        verify_manifest=True,
                                        preloaded_manifest_bytes=existing_m_bytes,
                                    )
                                    existing_valid_for_reuse = True
                            except Exception:
                                existing_valid_for_reuse = False
                    if existing_valid_for_reuse:
                        shutil.rmtree(stage_dir, ignore_errors=True)
                    else:
                        # Durable journaled rename-aside repair (Sol R25 P0-3, Sol R26 P0-2, Opus R26 P1-1):
                        # Persist recovery intent BEFORE any namespace change so process crash/kill at ANY point
                        # is cleanly reconciled by `recover_release_mirror()` or a subsequent publisher.
                        quarantine_dir = releases_root / f".repair_old_{os.getpid()}_{uuid.uuid4().hex[:8]}"
                        intent_path = output_dir / REPAIR_INTENT_NAME
                        intent_payload = (
                            json.dumps(
                                {
                                    "intent_version": "v11.2-repair-1",
                                    "release_id": release_id,
                                    "expected_manifest_sha256": manifest_sha,
                                    "stage_path": _strip_win_extended_prefix(str(stage_dir.resolve())),
                                    "quarantine_name": quarantine_dir.name,
                                },
                                indent=2,
                                sort_keys=True,
                                allow_nan=False,
                            )
                            + "\n"
                        )
                        _fsync_write_text_atomic(intent_path, intent_payload, sync_parent_dir=True)
                        os.replace(release_dir, quarantine_dir)
                        _fsync_dir(releases_root)
                        try:
                            os.replace(stage_dir, release_dir)
                            moved_to_releases = True
                            _fsync_dir(releases_root)
                            validate_release_directory(release_dir, verify_manifest=True)
                        except Exception:
                            if release_dir.exists():
                                shutil.rmtree(release_dir, ignore_errors=True)
                            if quarantine_dir.exists():
                                os.replace(quarantine_dir, release_dir)
                                _fsync_dir(releases_root)
                            moved_to_releases = False
                            intent_path.unlink(missing_ok=True)
                            _fsync_dir(output_dir)
                            raise
                else:
                    # Durable pre-promotion publish journal (`releases/.publish_intent.json`, Sol R27 P0-1, Opus R29 P1-4):
                    # Uses the pre-validated existing pointer (already checked above before branching); records uncommitted candidate BEFORE moving `stage_dir`.
                    prev_rel_id = existing_ptr_locked["release_id"] if existing_ptr_locked is not None else None
                    prev_m_sha = existing_ptr_locked["manifest_sha256"] if existing_ptr_locked is not None else None
                    if prev_rel_id != release_id:
                        publish_intent_path = releases_root / PUBLISH_INTENT_NAME
                        pub_intent_payload = (
                            json.dumps(
                                {
                                    "intent_version": "v11.2-publish-1",
                                    "candidate_release_id": release_id,
                                    "candidate_manifest_sha256": manifest_sha,
                                    "previous_release_id": prev_rel_id,
                                    "previous_manifest_sha256": prev_m_sha,
                                },
                                indent=2,
                                sort_keys=True,
                                allow_nan=False,
                            )
                            + "\n"
                        )
                        _fsync_write_text_atomic(publish_intent_path, pub_intent_payload, sync_parent_dir=True)
                    os.replace(stage_dir, release_dir)
                    moved_to_releases = True
                    _fsync_dir(releases_root)
                    validate_release_directory(release_dir, verify_manifest=True)

                # SINGLE ATOMIC COMMIT POINT FIRST: commit authoritative `CURRENT_RELEASE.json` BEFORE post-replace dir sync & mirror (Sol R13/R17 P0-3)!
                _fsync_write_text_atomic(ptr_path, pointer_text, sync_parent_dir=False)
                pointer_committed = True
                # Pointer is ALREADY live on disk: if post-replace parent-dir fsync raises EIO, preserve `release_dir` and surface the error!
                _fsync_dir(ptr_path.parent)
                if quarantine_dir is not None and quarantine_dir.exists():
                    shutil.rmtree(quarantine_dir, ignore_errors=True)
                    _fsync_dir(releases_root)
                if intent_path is not None and intent_path.exists():
                    intent_path.unlink(missing_ok=True)
                    _fsync_dir(output_dir)
                if publish_intent_path is not None and publish_intent_path.exists():
                    publish_intent_path.unlink(missing_ok=True)
                    _fsync_dir(releases_root)
            except Exception:
                if not pointer_committed:
                    if moved_to_releases and release_dir.exists():
                        if publish_intent_path is not None:
                            # Atomic trash-rename BEFORE recursive deletion so interrupted rollback remains retryable (Sol R29 P0-1)!
                            rb_trash = releases_root / f"{PUBLISH_ABORT_PREFIX}{release_id}"
                            if rb_trash.exists():
                                shutil.rmtree(rb_trash)
                                _fsync_dir(releases_root)
                            os.replace(release_dir, rb_trash)
                            _fsync_dir(releases_root)
                            shutil.rmtree(rb_trash)
                            _fsync_dir(releases_root)
                        else:
                            shutil.rmtree(release_dir)
                            _fsync_dir(releases_root)
                    if quarantine_dir is not None and quarantine_dir.exists() and not release_dir.exists():
                        os.replace(quarantine_dir, release_dir)
                        _fsync_dir(releases_root)
                    if intent_path is not None and intent_path.exists():
                        intent_path.unlink(missing_ok=True)
                        _fsync_dir(output_dir)
                    if publish_intent_path is not None and publish_intent_path.exists():
                        publish_intent_path.unlink(missing_ok=True)
                        _fsync_dir(releases_root)
                raise

            # Synchronize non-authoritative top-level convenience mirror AFTER authoritative pointer commit!
            if sync_top_level_mirror:
                _sync_top_level_mirror_from_immutable(release_dir, output_dir)

            return pointer_obj


def run_pipeline(
    *,
    rebuild_cache: bool = False,
    skip_replay: bool = False,
    skip_backfill: bool = False,
    allow_incomplete_publish: bool = False,
    allow_overwrite_canonical_dir: bool = False,
    issue_new_release: bool = False,
    output_dir: Path = DOCS_V112_DIR,
) -> dict[str, Any]:
    """Execute the complete ERiDU v11.2 analysis pipeline end-to-end with transactional staged release."""
    if (skip_replay or skip_backfill) and not allow_incomplete_publish:
        raise RuntimeError(
            "Refusing to overwrite canonical published artifacts with --skip-replay or --skip-backfill "
            "(pass --allow-incomplete-publish with an explicit diagnostic --output-dir to override)."
        )
    if (
        allow_incomplete_publish
        and not allow_overwrite_canonical_dir
        and (_paths_overlap_normcase(output_dir, DOCS_V112_DIR) or _has_issued_pointer(output_dir))
    ):
        raise RuntimeError(
            "Refusing diagnostic `--allow-incomplete-publish` overwrite of canonical `docs/v11.2/` or issued-anchored directory "
            "(pass an explicit diagnostic `--output-dir` outside `docs/v11.2/` and any issued release copy)."
        )

    # Isolate cache & checkpoint paths inside `output_dir` for diagnostic/alternate-dir rebuilds so shared canonical caches are untouched (Sol R23 P1-1)!
    is_canonical_output = _same_resolved_path_normcase(output_dir, DOCS_V112_DIR)
    tel_cache_path = CACHE_PATH if is_canonical_output else (output_dir / "run_telemetry_cache.json")
    ctrl_cache_path = CONTROLS_CACHE_PATH if is_canonical_output else (output_dir / "steward_castle_cache.json")
    bf_cache_path = BACKFILL_CACHE_PATH if is_canonical_output else (output_dir / "act2_backfill_cache.json")
    ns_cache_path = NOSTOP_CACHE_PATH if is_canonical_output else (output_dir / "act2_nostop_cache.json")
    ckpt_dir_path = CHECKPOINTS_DIR if is_canonical_output else (output_dir / "checkpoints")
    diag_extra_paths: tuple[Path, ...] = (
        ()
        if is_canonical_output
        else (tel_cache_path, ctrl_cache_path, bf_cache_path, ns_cache_path, ckpt_dir_path)
    )

    # Reject any destination overlapping `runs/` or protected repository inputs BEFORE ANY directory, lock, cache, or checkpoint write (Sol R24 P0-4)!
    _assert_output_dir_disjoint_from_protected_paths(output_dir, extra_write_paths=diag_extra_paths)

    # Preflight output ancestors, mirror, releases, locks AND cache paths BEFORE ANY WRITE (Sol R13 P0-3 / R23 P1-1)!
    _assert_no_reparse_paths(
        output_dir,
        check_mirror=True,
        check_releases=True,
        check_caches=is_canonical_output,
        extra_paths=diag_extra_paths,
    )

    print("[v11.2] Capturing pre-run protected-path manifest...", flush=True)
    manifest_before = capture_protected_manifest(REPO_ROOT)
    if manifest_before["rules_sha256"] != CANONICAL_RULES_SHA256:
        raise RuntimeError(
            f"Engine fingerprint drift: {manifest_before['rules_sha256']} != {CANONICAL_RULES_SHA256}"
        )
    runtime_env = capture_runtime_environment()
    if not allow_incomplete_publish:
        # Fail fast BEFORE expensive replays/backfills if canonical rebuild prerequisites are unmet (Sol R22 P1-2)!
        if canonical_record_sha256(runtime_env) != TRUSTED_ENVIRONMENT_SHA256:
            raise RuntimeError(
                "Canonical rebuild requires the pinned reference numerical runtime (see Report §6); "
                "use `python -B -m tools.v11_2.cli --verify` to verify the frozen release cross-platform, "
                "or pass `--allow-incomplete-publish --output-dir <dir>` for an alternate-runtime comparison."
            )
        if (
            canonical_protected_manifest_sha256(manifest_before) != TRUSTED_PROTECTED_MANIFEST_SHA256
            or manifest_before.get("runs_manifest_sha256") != TRUSTED_RUNS_MANIFEST_SHA256
        ):
            raise RuntimeError(
                "Canonical rebuild requires the preserved frozen 153-run archive metadata (`runs_manifest_sha256`) "
                "and immutable protected sources; use `--verify` for cross-platform release verification or "
                "`--allow-incomplete-publish --output-dir <dir>` for an alternate-archive diagnostic run."
            )

    print("[v11.2] Running fail-closed quiescence preflight & extracting 148-run telemetry...", flush=True)
    prov = load_corpus_telemetry(
        RUNS_DIR,
        cache_path=tel_cache_path,
        rebuild_cache=rebuild_cache,
        require_frozen_census=not allow_incomplete_publish,
    )
    runs = prov.pop("runs")
    print(f"[v11.2] Loaded {len(runs)} complete 100-day runs (hits={prov['census']['cache_hits']}, misses={prov['census']['cache_misses']}).", flush=True)

    replays = []
    if not skip_replay:
        print("[v11.2] Running full-path empirical replay on 5825bb (sol-castle-01, neon-castle-n3-01) & ed9774 (hydrogen-castle-n3-01, hydrogen-castle-n3-02)...", flush=True)
        for rn in ("sol-castle-01", "neon-castle-n3-01", "hydrogen-castle-n3-01", "hydrogen-castle-n3-02"):
            rep = replay_run_through_runner_path(RUNS_DIR / rn)
            replays.append(rep)
            print(
                f"  [replay] {rn}: {rep['days_matched']}/100 matched, bit_equal={rep['final_state_bit_equal']}, "
                f"wake_sha={rep['wake_prompt_hashes_matched']}/{rep['wake_prompt_hashes_checked']}, "
                f"lookup_sha={rep['lookup_prompt_hashes_matched']}/{rep['lookup_prompt_hashes_checked']}, "
                f"lookups={rep['lookup_steps_replayed']}",
                flush=True,
            )
        prov["full_path_replays_status"] = "VERIFIED"
    else:
        prov["full_path_replays_status"] = "SKIPPED"
    prov["full_path_replays"] = replays

    print("[v11.2] Running deterministic StewardCastle bot reference sweep (N=1..20, seeds 1..5)...", flush=True)
    if "cache_path" in inspect.signature(run_control_sweep).parameters:
        controls = run_control_sweep(cache_path=ctrl_cache_path)
    else:
        controls = run_control_sweep()

    print("[v11.2] Computing Pillar A (Scaling, Sensitivities, Guarded eta, Zero-Residual Accounting)...", flush=True)
    pillar_a = compute_pillar_a(runs, controls)
    if not pillar_a["headline_counts"]["prespecified_cells_complete"] and not allow_incomplete_publish:
        raise RuntimeError(
            "Prespecified Pillar A cells or Tier-1 5xSolo pairs are incomplete; refusing canonical publication!"
        )

    print("[v11.2] Computing Pillar B (Coasean Hurdles & 3-Axis Mechanism Diagnostics)...", flush=True)
    pillar_b = compute_pillar_b(runs, pillar_a)

    print("[v11.2] Computing Pillar C1 (Resources), C2 (Descriptive Channels), & C3 (Heterogeneity)...", flush=True)
    c1 = compute_c1_resources(runs)
    c2 = compute_c2_channels(runs)
    c3 = compute_c3_heterogeneity(runs)

    print("[v11.2] Computing Pillar C4 (Act II Persistence, Checkpointed Offline Backfills, & Seam Ratio)...", flush=True)
    c4 = compute_c4_act2(
        runs,
        RUNS_DIR,
        backfill_cache_path=bf_cache_path,
        nostop_cache_path=ns_cache_path,
        checkpoints_dir=ckpt_dir_path,
        run_missing_backfills=not skip_backfill,
        require_frozen_roster=not allow_incomplete_publish,
    )
    print(f"  [act2] coverage: {c4['coverage_summary']}", flush=True)
    c4_cov = c4["coverage_summary"]
    if not allow_incomplete_publish:
        gate_failures: list[str] = []
        if c4_cov["malformed_runs_quarantined"] > 0:
            gate_failures.append(f"malformed_runs_quarantined={c4_cov['malformed_runs_quarantined']}")
        if c4_cov["outcome_verified_count"] != c4_cov["total_runs"]:
            gate_failures.append(f"outcome_verified_count={c4_cov['outcome_verified_count']}/{c4_cov['total_runs']}")
        if c4_cov["unassigned_quarantined_count"] > 0:
            gate_failures.append(f"unassigned_quarantined_count={c4_cov['unassigned_quarantined_count']}")
        if c4_cov["unverified_caller_excluded_count"] > 0:
            gate_failures.append(f"unverified_caller_excluded_count={c4_cov['unverified_caller_excluded_count']}")
        if c4_cov["cell_denominator_scope"] != "frozen_148_roster":
            gate_failures.append(f"cell_denominator_scope={c4_cov['cell_denominator_scope']}")
        if gate_failures:
            raise RuntimeError(
                "Refusing canonical publication due to incomplete Act II verification gate: " + ", ".join(gate_failures)
            )

    results: dict[str, Any] = {
        "version": VERSION,
        "publication_mode": "diagnostic_incomplete" if allow_incomplete_publish else "canonical_complete",
        "allow_incomplete_publish": bool(allow_incomplete_publish),
        "environment": runtime_env,
        "protected_manifest_before": manifest_before,
        "provenance": prov,
        "controls": controls,
        "pillar_a": pillar_a,
        "pillar_b": pillar_b,
        "pillar_c": {
            "c1_resources": c1,
            "c2_channels": c2,
            "c3_heterogeneity": c3,
            "c4_act2": c4,
        },
        "_runs_raw": runs,
    }

    # Transactional release staging (Sol R9/R13): re-verify reparse safety, create staging dir exclusively,
    # stage ALL CSVs, PNGs, strict allow_nan=False JSON, and rendered Markdown report, verify checksums &
    # post-run protected-path immutability BEFORE promoting or touching any previously published file!
    _assert_no_reparse_paths(
        output_dir,
        check_mirror=True,
        check_releases=True,
        check_caches=is_canonical_output,
        extra_paths=diag_extra_paths,
    )
    output_dir.mkdir(parents=True, exist_ok=True)
    stage_dir = output_dir / f".staging_{os.getpid()}_{uuid.uuid4().hex[:8]}"
    stage_tables = stage_dir / "tables"
    stage_figures = stage_dir / "figures"
    with _stage_owner_lock(stage_dir, output_dir):
        try:
            stage_dir.mkdir(parents=False, exist_ok=False)
            print("[v11.2] Exporting 7 tidy CSV tables into isolated release staging...", flush=True)
            csv_shas = export_csv_tables(results, stage_tables)
            results["csv_sha256"] = csv_shas

            print("[v11.2] Generating 6 publication figures (200 DPI) into isolated release staging...", flush=True)
            fig_files = generate_all_figures(results, stage_figures)
            results["figures"] = fig_files

            print("[v11.2] Capturing post-run protected-path manifest & verifying zero mutations...", flush=True)
            manifest_after = capture_protected_manifest(REPO_ROOT)
            if manifest_before != manifest_after:
                raise RuntimeError("Protected-path manifest changed during v11.2 pipeline execution!")
            results["protected_manifest_after"] = manifest_after

            # Drop private `_runs_raw` and serialize strictly with allow_nan=False & canonical LF bytes (Sol/Opus R16 P0-1)
            results_json_obj = {k: v for k, v in results.items() if k != "_runs_raw"}
            staged_json_path = stage_dir / "eridu-v11.2-results.json"
            staged_json_text = json.dumps(results_json_obj, indent=2, allow_nan=False) + "\n"
            staged_json_path.write_bytes(staged_json_text.replace("\r\n", "\n").encode("utf-8"))

            print("[v11.2] Rendering Markdown scientific report directly from canonical JSON into staging...", flush=True)
            staged_report_path = write_report(results_json_obj, stage_dir / "v11.2-analysis-report.md")

            print("[v11.2] Validating full 15-file inventory & publishing immutable generation with single atomic pointer...", flush=True)
            ptr_info = _publish_immutable_release(
                stage_dir,
                output_dir,
                version=str(results_json_obj["version"]),
                publication_mode=str(results_json_obj["publication_mode"]),
                expected_csv_shas=csv_shas,
                sync_top_level_mirror=True,
                issue_new_release=issue_new_release,
            )
        finally:
            if stage_dir.exists():
                shutil.rmtree(stage_dir, ignore_errors=True)

    json_path = output_dir / "eridu-v11.2-results.json"
    report_path = output_dir / "v11.2-analysis-report.md"
    rel_json = json_path.relative_to(REPO_ROOT) if json_path.is_relative_to(REPO_ROOT) else json_path
    rel_rep = report_path.relative_to(REPO_ROOT) if report_path.is_relative_to(REPO_ROOT) else report_path
    print(f"[v11.2] COMPLETE! Published {ptr_info['release_id']} -> {rel_json} and {rel_rep}.", flush=True)
    return results_json_obj


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Run ERiDU v11.2 Pillar A/B/C Scientific Analysis Suite.")
    ap.add_argument("--rebuild-cache", action="store_true", help="Re-extract all 148 SQLite journals from scratch.")
    ap.add_argument("--skip-replay", action="store_true", help="Skip 100-day historical cohort replay verification.")
    ap.add_argument("--skip-backfill", action="store_true", help="Skip offline Act II simulation for uncached runs.")
    ap.add_argument(
        "--allow-incomplete-publish",
        action="store_true",
        help="Explicitly allow publishing artifacts when --skip-replay or --skip-backfill is set.",
    )
    ap.add_argument(
        "--output-dir",
        type=Path,
        default=DOCS_V112_DIR,
        help="Target output directory (required outside docs/v11.2/ for --allow-incomplete-publish).",
    )
    ap.add_argument(
        "--issue-new-release",
        action="store_true",
        help="Mint a new canonical release_id in docs/v11.2/ (maintainer release-cutting workflow; requires re-stamping tools/v11_2/release_pins.py).",
    )
    ap.add_argument(
        "--verify",
        action="store_true",
        help="Verify CURRENT_RELEASE.json, issued-release cryptographic byte identity, immutable generation manifest, publication_mode, scientific recomputation, and top-level mirror without re-running.",
    )
    ap.add_argument(
        "--verify-numerical",
        action="store_true",
        help="Verify complete scientific/numerical consistency (exact ints, local BLAS C2 OLS abs_tol=1e-12, general floats rel_tol=1e-12, byte-exact CSV/report, and mandatory local rendering of all 6 PNGs) against live recomputation and authenticated issued reference.",
    )
    args = ap.parse_args(argv)
    if args.verify:
        v = verify_release_mirror(
            args.output_dir,
            require_canonical=True,
            require_issued_identity=True,
        )
        print(json.dumps(v, indent=2))
        return 0 if v["ok"] else 1
    if args.verify_numerical:
        v = verify_release_numerical(args.output_dir)
        print(json.dumps(v, indent=2))
        return 0 if v["ok"] else 1
    run_pipeline(
        rebuild_cache=args.rebuild_cache,
        skip_replay=args.skip_replay,
        skip_backfill=args.skip_backfill,
        allow_incomplete_publish=args.allow_incomplete_publish,
        issue_new_release=args.issue_new_release,
        output_dir=args.output_dir,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
