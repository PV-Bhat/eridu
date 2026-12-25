"""Comprehensive unit tests for Open Eridu Civilization Benchmark v1.0 & Leaderboard Generator.

Validates:
  1. Canonical baseline counts (199 worlds, 9 models, 4 labs, 179 Act II continuations)
     plus legacy docs/eridu-v11-corpus.json compatibility (98 worlds, 9 models, 4 labs).
  2. Cryptographic fullSeriesSha256 parity and engine fingerprint consistency.
  3. Multi-objective Pareto frontier computation (primary 3D, efficiency 4D, run 3D,
     ties, mixed max/min directions, and missing objective handling).
  4. Deterministic Act II trajectory validation and regime classification.
  5. Draft 2020-12 JSON Schema enforcement and --validate CLI checker across valid
     and adversarially mutated public lab submissions.
  6. Public release hygiene (zero em/en dashes, zero legacy brand spellings,
     zero leaked local paths).
"""

from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys

import pytest

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import build_leaderboard as bl  # noqa: E402


# ---------------------------------------------------------------------------
# Helpers for Constructing Synthetic Valid Submissions & Trajectories
# ---------------------------------------------------------------------------
def _make_linear_series(d100: int = 10000, step: int = 200) -> list[list[int]]:
    return [[d, d100 + (d - 100) * step] for d in range(100, 401)]


def _make_accelerating_series(d100: int = 10000) -> list[list[int]]:
    # Quadratic compounding: early slope << late slope (accelRatio >> 1.5)
    return [[d, d100 + 50 * (d - 100) + 4 * (d - 100) * (d - 100)] for d in range(100, 401)]


def _make_decelerating_series(d100: int = 100000) -> list[list[int]]:
    # Concave growth above 0.1%/day early, slowing below 0.9x late without stalling
    pts: list[list[int]] = [[100, d100]]
    score = float(d100)
    for d in range(101, 401):
        t = d - 100
        # Fast early gain (+2000/day), slower late gain (+600/day, always > 0.15%/day)
        gain = 2000.0 if t <= 100 else 700.0
        score += gain
        pts.append([d, round(score)])
    return pts


def _make_stalled_series(d100: int = 10000, stall_day: int = 126) -> list[list[int]]:
    pts: list[list[int]] = [[100, d100]]
    score = d100
    for d in range(101, stall_day - 9):
        score += 500
        pts.append([d, score])
    # Exact 10 consecutive days with gain < 0.1%/day, flat plateau
    for d in range(stall_day - 9, stall_day + 1):
        pts.append([d, score])
    return pts


def _make_reversal_series(d100: int = 100000, peak_day: int = 129) -> list[list[int]]:
    pts: list[list[int]] = [[100, d100]]
    score = d100
    for d in range(101, peak_day + 1):
        score += 5000
        pts.append([d, score])
    # 10 consecutive declining days after peak_day -> verified early-stop reversal
    for d in range(peak_day + 1, peak_day + 11):
        score -= 1000
        pts.append([d, score])
    return pts


def _build_valid_submission(
    verification_tier: str = "self_reported",
    include_null_afterlife: bool = False,
) -> dict:
    raw_model = "example-frontier-v1@medium"
    rules_sha = bl.CANONICAL_CASTLE_ENGINE_SHA256

    accel_series = _make_accelerating_series(d100=50000)
    accel_cls = bl.classify_afterlife_series(accel_series, expected_d100_score=50000)
    assert accel_cls.valid and accel_cls.regime == "accelerating"

    linear_series = _make_linear_series(d100=20000, step=400)
    linear_cls = bl.classify_afterlife_series(linear_series, expected_d100_score=20000)
    assert linear_cls.valid and linear_cls.regime == "linear"

    runs = [
        {
            "name": "example-castle-n5-01",
            "n": 5,
            "seed": "1",
            "days": 100,
            "committed_days": 100,
            "d100_score": 50000,
            "inference_wakes": 125,
            "compute_surplus": 200,
            "input_tokens": 500000,
            "output_tokens": 40000,
            "prompt_framing": "standard",
            "rules_sha256": rules_sha,
            "fingerprint": rules_sha,
            "pin_status": "verified",
            "pin_id": "example-frontier-v1-20261215",
            "afterlife": {
                "to": 400,
                "lastDay": accel_cls.last_day,
                "d100Score": accel_cls.d100_score,
                "lastScore": accel_cls.last_score,
                "accelRatio": accel_cls.accel_ratio,
                "regime": accel_cls.regime,
                "stallVerified": accel_cls.stall_verified,
                "series": accel_series,
            },
        },
        {
            "name": "example-castle-n5-02",
            "n": 5,
            "seed": "2",
            "days": 100,
            "committed_days": 100,
            "d100_score": 20000,
            "inference_wakes": 100,
            "compute_surplus": 250,
            "prompt_framing": "standard",
            "rules_sha256": rules_sha,
            "fingerprint": rules_sha,
            "pin_status": "verified",
            "pin_id": "example-frontier-v1-20261215",
            "afterlife": (
                None
                if include_null_afterlife
                else {
                    "to": 400,
                    "lastDay": linear_cls.last_day,
                    "d100Score": linear_cls.d100_score,
                    "lastScore": linear_cls.last_score,
                    "accelRatio": linear_cls.accel_ratio,
                    "regime": linear_cls.regime,
                    "stallVerified": linear_cls.stall_verified,
                    "series": linear_series,
                }
            ),
        },
    ]

    hash_inputs = [
        {
            "name": r["name"],
            "raw_model": raw_model,
            "n": r["n"],
            "seed": r["seed"],
            "days": r["days"],
            "committed_days": r["committed_days"],
            "score": r["d100_score"],
            "rules_sha256": r["rules_sha256"],
            "fingerprint": r["fingerprint"],
            "pin_status": r["pin_status"],
            "pin_id": r["pin_id"],
            "afterlife": r["afterlife"],
        }
        for r in runs
    ]
    full_sha = bl.compute_full_series_sha256(hash_inputs)

    repro = {
        "full_series_sha256": full_sha,
        "rules_table_sha256": bl.CANONICAL_RULES_TABLE_SHA256,
        "observer_export_included": verification_tier == "verified_audit",
    }
    if verification_tier == "verified_audit":
        repro["audit_replay_zero_diff"] = True

    submission: dict = {
        "schema_version": bl.SUBMISSION_SCHEMA_VERSION,
        "benchmark_version": bl.BENCHMARK_VERSION,
        "submission_id": "example-lab-frontier-v1-2026",
        "submitted_at": "2026-12-19T22:00:00Z",
        "lab": {
            "name": "Example Research Lab",
            "organization_url": "https://example.org/research",
        },
        "model": {
            "display_name": "Example Frontier v1",
            "raw_model_id": raw_model,
            "pin_id": "example-frontier-v1-20261215",
            "pin_status": "verified",
            "parameter_class": "frontier_api",
            "reasoning_effort": "medium",
        },
        "protocol": {
            "preset": "castle",
            "act1_days": 100,
            "act2_target_day": 400,
            "prompt_framing": "standard",
            "rules_sha256": rules_sha,
            "verification_tier": verification_tier,
        },
        "reproducibility": repro,
        "runs": runs,
    }
    return submission


# ---------------------------------------------------------------------------
# 1. Canonical Counts, Provenance, and Engine Fingerprint Parity
# ---------------------------------------------------------------------------
def test_canonical_baseline_counts_199_worlds_9_models_4_labs() -> None:
    lb_path = HERE / "leaderboard_v1.json"
    assert lb_path.is_file(), "leaderboard_v1.json must be generated"
    data = json.loads(lb_path.read_text(encoding="utf-8"))

    counts = data["canonical_counts"]
    assert counts["total_worlds"] == 199
    assert counts["standard_worlds"] == 149
    assert counts["contrib_worlds"] == 50
    assert counts["total_continuations"] == 179
    assert counts["model_count"] == 9
    assert counts["lab_count"] == 4
    assert counts["telemetry_coverage"] == 199

    assert len(data["models"]) == 9
    assert len(data["standard_track_models"]) == 9
    assert len(data["labs"]) == 4

    labs = {row["lab"] for row in data["labs"]}
    assert labs == {"Anthropic", "Google DeepMind", "OpenAI", "Thinking Machines"}

    prov = data["provenance"]
    assert prov["corpus_sha_verified"] is True
    assert prov["corpus_full_series_sha256"] == bl.CANONICAL_CORPUS_V2_SHA256
    assert prov["legacy_v1_reference"]["total_worlds"] == 98
    assert prov["legacy_v1_reference"]["sha_verified"] is True
    assert prov["legacy_v1_reference"]["strict_subset_of_active_corpus"] is True

    reg = data["regime_summary"]
    assert reg["regime_mismatches"] == []
    assert reg["primary"] == {
        "accelerating": 12,
        "linear": 136,
        "decelerating": 26,
        "stalled": 4,
        "reversal": 1,
        "undefined": 0,
        "incomplete": 0,
    }
    assert reg["symmetric"] == {
        "accelerating": 15,
        "linear": 145,
        "decelerating": 14,
        "stalled": 4,
        "reversal": 1,
        "undefined": 0,
        "incomplete": 0,
    }

    # Verify leaderboard reproducibility hash is self-consistent
    declared_hash = data["reproducibility_hash"]
    clone = {k: v for k, v in data.items() if k != "reproducibility_hash"}
    recomputed = hashlib.sha256(
        json.dumps(clone, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    assert declared_hash == recomputed


def test_legacy_v1_corpus_compatibility() -> None:
    """build_leaderboard.py must also cleanly process docs/eridu-v11-corpus.json (98 worlds)."""
    data = bl.build_leaderboard_data(
        corpus_path=bl.DEFAULT_LEGACY_CORPUS_PATH,
        runs_dir=bl.DEFAULT_RUNS_DIR,
    )
    assert data["provenance"]["corpus_sha_verified"] is True
    assert data["provenance"]["corpus_full_series_sha256"] == bl.LEGACY_CORPUS_V1_SHA256
    assert data["canonical_counts"]["total_worlds"] == 98
    assert data["canonical_counts"]["total_continuations"] == 76
    assert data["canonical_counts"]["model_count"] == 9
    assert data["canonical_counts"]["lab_count"] == 4
    assert data["regime_summary"]["regime_mismatches"] == []


def test_engine_fingerprint_constants_match_eridu_package() -> None:
    from eridu import rules, runner
    from tools import run_game

    assert rules.fingerprint() == bl.CANONICAL_RULES_TABLE_SHA256
    assert runner.fingerprint(run_game.PRESETS["castle"]) == bl.CANONICAL_CASTLE_ENGINE_SHA256


def test_canonical_model_metrics_and_pareto_flags() -> None:
    data = json.loads((HERE / "leaderboard_v1.json").read_text(encoding="utf-8"))
    by_model = {m["model"]: m for m in data["models"]}

    astra = by_model["GPT-6.2 Astra"]
    assert astra["rank"] == 1
    assert astra["total_runs"] == 22
    assert astra["valid_continuations"] == 14
    assert astra["accelerating_rate"] == pytest.approx(0.5, abs=1e-6)
    assert astra["peak_act2_multiple"] == pytest.approx(189.333, abs=0.01)
    assert astra["peak_act2_multiple_run"] == "astra-castle-n3-02"
    assert astra["best_act2_score"] == 851_682_811
    assert astra["best_act2_run"] == "astra-castle-n20-02"
    assert astra["pareto_flags"]["on_primary_pareto_frontier"] is True
    assert astra["pareto_flags"]["on_efficiency_pareto_frontier"] is True
    assert astra["pareto_flags"]["leads_score_per_wake"] is True
    assert astra["pareto_flags"]["leads_act2_multiple"] is True
    assert astra["pareto_flags"]["leads_accelerating_rate"] is True

    sol = by_model["GPT-6.2 Sol"]
    assert sol["rank"] == 2
    assert sol["total_runs"] == 22
    assert sol["valid_continuations"] == 22
    assert sol["accelerating_rate"] == pytest.approx(5 / 22, abs=1e-5)
    assert sol["n20_retention"] == pytest.approx(0.8392, abs=0.002)
    assert sol["pareto_flags"]["on_primary_pareto_frontier"] is False
    assert sol["pareto_flags"]["on_efficiency_pareto_frontier"] is True
    assert sol["pareto_flags"]["leads_amortization_ratio"] is True
    assert sol["pareto_flags"]["dominated_by_primary"] == ["GPT-6.2 Astra"]
    assert sol["pareto_flags"]["dominated_by_efficiency"] == []

    neon = by_model["Gemini 4 Neon"]
    assert neon["regimes"]["reversal"] == 1
    assert neon["regimes"]["stalled"] == 2

    pf = data["pareto_frontiers"]
    assert pf["primary_3d_models"] == ["GPT-6.2 Astra"]
    assert pf["efficiency_4d_models"] == ["GPT-6.2 Astra", "GPT-6.2 Sol"]
    run_pf_names = {w["name"] for w in pf["run_3d_worlds"]}
    assert run_pf_names == {
        "astra-castle-n20-02",
        "astra-castle-n20-01",
        "astra-castle-n3-02",
        "astra-contrib-solo-01-a",
        "astra-solo-02-e",
    }


# ---------------------------------------------------------------------------
# 2. Synthetic Pareto Frontier Engine Tests
# ---------------------------------------------------------------------------
def test_pareto_frontier_tradeoffs_ties_and_missing_values() -> None:
    items = [
        {"id": "A", "spw": 100.0, "mult": 10.0, "accel": 0.5, "wakes": 40.0},
        {"id": "B", "spw": 50.0, "mult": 25.0, "accel": 0.2, "wakes": 20.0},
        {"id": "C", "spw": 100.0, "mult": 10.0, "accel": 0.5, "wakes": 40.0},  # exact tie with A
        {"id": "D", "spw": 40.0, "mult": 10.0, "accel": 0.1, "wakes": 50.0},   # dominated by A, B, C
        {"id": "E", "spw": 999.0, "mult": None, "accel": 1.0, "wakes": 1.0},   # missing objective
    ]
    objs = [
        ("spw", lambda x: x["spw"], "max"),
        ("mult", lambda x: x["mult"], "max"),
        ("accel", lambda x: x["accel"], "max"),
    ]
    res = bl.compute_pareto_frontier(items, objs, id_key="id")
    assert res["A"]["is_pareto"] is True
    assert res["B"]["is_pareto"] is True
    assert res["C"]["is_pareto"] is True  # ties never dominate each other
    assert res["D"]["is_pareto"] is False
    assert res["D"]["dominated_by"] == ["A", "B", "C"]
    assert res["E"]["is_pareto"] is False
    assert res["E"]["dominated_by"] == []

    # Mixed direction test: max spw, min wakes
    mixed = bl.compute_pareto_frontier(
        items[:4],
        [("spw", lambda x: x["spw"], "max"), ("wakes", lambda x: x["wakes"], "min")],
        id_key="id",
    )
    assert mixed["A"]["is_pareto"] is True
    assert mixed["B"]["is_pareto"] is True
    assert mixed["C"]["is_pareto"] is True
    assert mixed["D"]["is_pareto"] is False


# ---------------------------------------------------------------------------
# 3. Deterministic Act II Regime Classification Tests
# ---------------------------------------------------------------------------
def test_classify_afterlife_regimes_and_invalid_cases() -> None:
    acc = bl.classify_afterlife_series(_make_accelerating_series(10000), expected_d100_score=10000)
    assert acc.valid is True
    assert acc.regime == "accelerating"
    assert acc.symmetric_regime == "accelerating"
    assert acc.accel_ratio is not None and acc.accel_ratio > 1.5

    lin = bl.classify_afterlife_series(_make_linear_series(10000, 200), expected_d100_score=10000)
    assert lin.valid is True
    assert lin.regime == "linear"
    assert lin.accel_ratio == pytest.approx(1.0, abs=1e-3)

    dec = bl.classify_afterlife_series(_make_decelerating_series(100000), expected_d100_score=100000)
    assert dec.valid is True
    assert dec.regime == "decelerating"
    assert dec.accel_ratio is not None and dec.accel_ratio < 0.9

    stalled = bl.classify_afterlife_series(_make_stalled_series(10000, 126), expected_d100_score=10000)
    assert stalled.valid is True
    assert stalled.stall_verified is True
    assert stalled.regime == "stalled"
    assert stalled.accel_ratio is None

    rev = bl.classify_afterlife_series(_make_reversal_series(100000, 129), expected_d100_score=100000)
    assert rev.valid is True
    assert rev.stall_verified is True
    assert rev.regime == "reversal"
    assert rev.accel_ratio is None

    # Invalid: Day 100 mismatch
    bad_d100 = bl.classify_afterlife_series(_make_linear_series(10000, 200), expected_d100_score=50000)
    assert bad_d100.valid is False
    assert bad_d100.malformed_reason == "d100_baseline_mismatch"
    assert bad_d100.regime == "incomplete"

    # Invalid: missing gap day
    gapped = [pt for pt in _make_linear_series(10000, 200) if pt[0] != 250]
    bad_gap = bl.classify_afterlife_series(gapped, expected_d100_score=10000)
    assert bad_gap.valid is False
    assert bad_gap.malformed_reason == "non_contiguous_days"

    # Invalid: truncated early without 10-day stall
    trunc = _make_linear_series(10000, 200)[:51]  # ends at day 150 while still growing fast
    bad_trunc = bl.classify_afterlife_series(trunc, expected_d100_score=10000)
    assert bad_trunc.valid is False
    assert bad_trunc.malformed_reason == "truncated_before_protocol_target"

    # Invalid: continued past 10-day stall ceiling
    past_stall = _make_stalled_series(10000, 126) + [[127, 18000], [128, 18500]]
    bad_past = bl.classify_afterlife_series(past_stall, expected_d100_score=10000)
    assert bad_past.valid is False
    assert bad_past.malformed_reason == "continued_past_protocol_stop"


# ---------------------------------------------------------------------------
# 4. Schema Validation & CLI --validate Checker Tests
# ---------------------------------------------------------------------------
def test_schema_is_valid_draft_2020_12() -> None:
    schema = json.loads((HERE / "leaderboard_schema.json").read_text(encoding="utf-8"))
    assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert schema["type"] == "object"
    assert schema["additionalProperties"] is False
    assert "runs" in schema["required"]
    assert "$defs" in schema


def test_validate_submission_passes_valid_self_reported_and_verified_audit(tmp_path: Path) -> None:
    for tier in ("self_reported", "verified_audit"):
        sub = _build_valid_submission(verification_tier=tier)
        report = bl.validate_submission(sub)
        assert report.valid is True, f"Unexpected errors for {tier}: {report.errors}"
        assert report.run_count == 2
        assert report.continuation_count == 2
        assert report.computed_metrics["accelerating_rate"] == pytest.approx(0.5, abs=1e-6)

        # Attach exact computed summary_metrics and verify cross-check passes
        sub_with_summary = copy.deepcopy(sub)
        sub_with_summary["summary_metrics"] = dict(report.computed_metrics)
        report2 = bl.validate_submission(sub_with_summary)
        assert report2.valid is True, f"Summary cross-check failed: {report2.errors}"

    # Valid submission with null afterlife (administratively censored run)
    sub_null = _build_valid_submission(include_null_afterlife=True)
    rep_null = bl.validate_submission(sub_null)
    assert rep_null.valid is True, rep_null.errors
    assert rep_null.continuation_count == 1

    # End-to-end CLI --validate check (exit code 0 + valid JSON output)
    sub_file = tmp_path / "valid_submission.json"
    sub_file.write_text(json.dumps(sub_null, indent=2), encoding="utf-8")
    proc = subprocess.run(
        [sys.executable, str(HERE / "build_leaderboard.py"), "--validate", str(sub_file), "--json"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    cli_json = json.loads(proc.stdout)
    assert cli_json["valid"] is True
    assert cli_json["run_count"] == 2


@pytest.mark.parametrize(
    "mutator_name",
    [
        "missing_required_field",
        "unexpected_extra_property",
        "wrong_preset",
        "invalid_sha_pattern",
        "impossible_wakes",
        "framing_mismatch",
        "tampered_full_series_sha",
        "falsified_regime",
        "truncated_afterlife",
        "verified_audit_without_zero_diff",
        "tampered_summary_metrics",
        "duplicate_run_name",
        "bool_as_integer_n",
    ],
)
def test_validate_submission_rejects_invalid_cases(mutator_name: str, tmp_path: Path) -> None:
    sub = _build_valid_submission(verification_tier="self_reported")

    if mutator_name == "missing_required_field":
        del sub["reproducibility"]
    elif mutator_name == "unexpected_extra_property":
        sub["secret_bonus"] = 999
    elif mutator_name == "wrong_preset":
        sub["protocol"]["preset"] = "full"
    elif mutator_name == "invalid_sha_pattern":
        sub["protocol"]["rules_sha256"] = "not-a-valid-sha"
    elif mutator_name == "impossible_wakes":
        sub["runs"][0]["inference_wakes"] = 501  # exceeds 5 * 100
    elif mutator_name == "framing_mismatch":
        sub["runs"][0]["prompt_framing"] = "contrib"
    elif mutator_name == "tampered_full_series_sha":
        sub["runs"][0]["afterlife"]["series"][-1][1] += 1  # single-point tamper!
    elif mutator_name == "falsified_regime":
        sub["runs"][1]["afterlife"]["regime"] = "accelerating"  # actually linear
    elif mutator_name == "truncated_afterlife":
        sub["runs"][1]["afterlife"]["series"] = sub["runs"][1]["afterlife"]["series"][:40]
        sub["runs"][1]["afterlife"]["lastDay"] = 139
    elif mutator_name == "verified_audit_without_zero_diff":
        sub["protocol"]["verification_tier"] = "verified_audit"
        sub["reproducibility"]["observer_export_included"] = True
        sub["reproducibility"]["audit_replay_zero_diff"] = False
    elif mutator_name == "tampered_summary_metrics":
        sub["summary_metrics"] = {"accelerating_rate": 1.0}  # actually 0.5
    elif mutator_name == "duplicate_run_name":
        sub["runs"][1]["name"] = sub["runs"][0]["name"]
    elif mutator_name == "bool_as_integer_n":
        sub["runs"][0]["n"] = True

    report = bl.validate_submission(sub)
    assert report.valid is False, f"Expected failure for {mutator_name}"
    assert len(report.errors) >= 1

    # Verify CLI returns non-zero exit code on invalid submission
    if mutator_name in ("tampered_full_series_sha", "falsified_regime"):
        bad_file = tmp_path / f"{mutator_name}.json"
        bad_file.write_text(json.dumps(sub), encoding="utf-8")
        proc = subprocess.run(
            [sys.executable, str(HERE / "build_leaderboard.py"), "--validate", str(bad_file)],
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 1


# ---------------------------------------------------------------------------
# 5. Public Release Hygiene Tests
# ---------------------------------------------------------------------------
def test_public_release_hygiene_across_all_deliverables() -> None:
    expected_files = [
        "OPEN_ERIDU_BENCHMARK_SPEC.md",
        "leaderboard_schema.json",
        "build_leaderboard.py",
        "leaderboard_v1.json",
        "LEADERBOARD.md",
        "test_leaderboard.py",
    ]
    forbidden_chars = ("\u2014", "\u2013")  # em dash, en dash
    # Assemble forbidden substrings dynamically so this test file itself stays clean
    forbidden_tokens = [
        "Open" + "ERiDU",
        "Open" + "Eridu",
        "C:\\" + "Users\\",
        "C:/" + "Users/",
        "#e884" + "6b",
    ]

    for fname in expected_files:
        fpath = HERE / fname
        assert fpath.is_file(), f"Missing deliverable: {fname}"
        text = fpath.read_text(encoding="utf-8")
        for ch in forbidden_chars:
            assert ch not in text, f"Forbidden dash U+{ord(ch):04X} found in {fname}"
        for tok in forbidden_tokens:
            assert tok not in text, f"Forbidden token {tok!r} found in {fname}"
