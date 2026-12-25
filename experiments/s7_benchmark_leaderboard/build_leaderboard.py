#!/usr/bin/env python3
"""Open Eridu Civilization Benchmark v1.0 Leaderboard Builder and Submission Validator.

Reads the canonical Open Eridu v11 benchmark corpus (and supports the legacy
docs/eridu-v11-corpus.json archive via --corpus), verifies cryptographic full-series
SHA-256 digests and Act II regime classifications, computes model-level and run-level
Pareto frontiers (score_per_wake, act2_multiple, accelerating_rate, amortization_ratio),
writes leaderboard_v1.json and LEADERBOARD.md, and validates external public lab
submissions against leaderboard_schema.json (Draft 2020-12) plus protocol invariants.

Usage:
    python experiments/s7_benchmark_leaderboard/build_leaderboard.py
    python experiments/s7_benchmark_leaderboard/build_leaderboard.py --corpus docs/eridu-v11-corpus.json
    python experiments/s7_benchmark_leaderboard/build_leaderboard.py --validate path/to/submission.json
"""

from __future__ import annotations

import argparse
import collections
from dataclasses import dataclass, field
import hashlib
import json
import math
from pathlib import Path
import re
import statistics
import sys
from typing import Any, Callable

HERE = Path(__file__).resolve().parent
REPO_E11_ROOT = HERE.parents[1]
REPO_ERIDU_ROOT = REPO_E11_ROOT.parent / "Eridu"

DEFAULT_LEGACY_CORPUS_PATH = REPO_E11_ROOT / "docs" / "eridu-v11-corpus.json"
DEFAULT_CANONICAL_CORPUS_PATH = (
    REPO_ERIDU_ROOT / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json"
)
DEFAULT_RUNS_DIR = REPO_E11_ROOT / "runs"
DEFAULT_SCHEMA_PATH = HERE / "leaderboard_schema.json"
DEFAULT_OUT_JSON = HERE / "leaderboard_v1.json"
DEFAULT_OUT_MD = HERE / "LEADERBOARD.md"

BENCHMARK_VERSION = "open-eridu-benchmark-1.0"
LEADERBOARD_SCHEMA_VERSION = "open-eridu-leaderboard-v1.0"
SUBMISSION_SCHEMA_VERSION = "open-eridu-leaderboard-submission-1.0"

CANONICAL_RULES_TABLE_SHA256 = (
    "7ae308b1d28cf3f44a31ee894afc31204397bc37fb3a9ba494cf9db080b3cc3c"
)
CANONICAL_CASTLE_ENGINE_SHA256 = (
    "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
)
CANONICAL_CORPUS_V2_SHA256 = (
    "21a959ee198010c53a68af02720e82e7727ec1d130aab7606b962113d18bf7de"
)
LEGACY_CORPUS_V1_SHA256 = (
    "6e568c47ee64878011027abdf86e2d43893de5f7512284c871936db2fe99f991"
)

APPROVED_RULES_SHA256: frozenset[str] = frozenset(
    {
        "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350",
        "ed9774f40667669be36a5d9b5857e99c9ace1984d10e9a5ad83c33c23d6ac4ab",
        "5825bb0c5b8757f39f7dfac9dc0cd88b2a50e4e9238e20b0634d361a62a0f299",
        "840d438b197a24b4d630bb8dc246b0d1780e1163d3129e0593a585dd3f9c8485",
    }
)

STEWARD_CASTLE_BOT_REF: dict[str, float] = {
    "1": 1.0,
    "2": 1.0483,
    "3": 1.0580,
    "5": 1.0618,
    "10": 1.0667,
    "20": 1.0689,
}

REGIME_KEYS = (
    "accelerating",
    "linear",
    "decelerating",
    "stalled",
    "reversal",
    "undefined",
    "incomplete",
)


# ---------------------------------------------------------------------------
# Rounding, Hashing, and Deterministic Act II Regime Classification
# ---------------------------------------------------------------------------
def js_round_int(value: float) -> int:
    """Exact match to JavaScript Math.round(x) (half toward +infinity)."""
    return int(math.floor(value + 0.5))


def js_round_3dp(value: float) -> float:
    """Exact match to JavaScript Math.round(x * 1000) / 1000."""
    return math.floor(value * 1000.0 + 0.5) / 1000.0


def round_opt(value: float | None, digits: int = 4) -> float | None:
    if value is None or not math.isfinite(value):
        return None
    return round(float(value), digits)


def median_or_none(values: list[float]) -> float | None:
    clean = [float(v) for v in values if v is not None and math.isfinite(v)]
    return float(statistics.median(clean)) if clean else None


def mean_or_none(values: list[float]) -> float | None:
    clean = [float(v) for v in values if v is not None and math.isfinite(v)]
    return float(statistics.mean(clean)) if clean else None


def normalize_seed(seed: Any) -> str:
    s = str(seed if seed is not None else "").strip()
    if s.isdigit():
        return str(int(s))
    return s


def canonical_full_series_string(runs: list[dict[str, Any]]) -> str:
    """Canonical serialization over sorted runs and every daily Act II (day, score) pair.

    Matches viewer/src/prototype/brand.ts::canonicalCorpusFullSeriesString byte-for-byte.
    """
    sorted_runs = sorted(runs, key=lambda r: str(r.get("name", "")))
    lines: list[str] = []
    for r in sorted_runs:
        score = r.get("score")
        if score is None:
            score = r.get("d100_score")
        raw_model = r.get("raw_model")
        if raw_model is None:
            raw_model = r.get("raw_model_id", "")
        seed = r.get("seed")
        rules_sha = r.get("rules_sha256")
        fp = r.get("fingerprint") if r.get("fingerprint") is not None else rules_sha
        pin_status = r.get("pin_status")
        pin_id = r.get("pin_id")

        parts = [
            "RUN",
            str(r.get("name", "")),
            str(raw_model if raw_model is not None else ""),
            str(r.get("n", "")),
            str(seed if seed is not None else ""),
            str(r.get("days", "")),
            str(r.get("committed_days", "")),
            str(score if score is not None else ""),
            str(rules_sha if rules_sha is not None else ""),
            str(fp if fp is not None else ""),
            str(pin_status if pin_status is not None else ""),
            str(pin_id if pin_id is not None else ""),
        ]
        lines.append("|".join(parts))

        af = r.get("afterlife")
        if isinstance(af, dict) and isinstance(af.get("series"), list):
            pts = sorted(af["series"], key=lambda pt: int(pt[0]))
            pair_str = ",".join(f"{int(d)}:{int(s)}" for d, s in pts)
            lines.append(f"AF|{r.get('name', '')}|to={int(af['to'])}|{pair_str}")
    return "\n".join(lines)


def compute_full_series_sha256(runs: list[dict[str, Any]]) -> str:
    """Lowercase hex SHA-256 over canonical_full_series_string(runs)."""
    payload = canonical_full_series_string(runs).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


@dataclass(frozen=True)
class ClassifiedAfterlife:
    valid: bool
    target_day: int
    last_day: int
    d100_score: int
    last_score: int
    stall_verified: bool
    accel_ratio: float | None
    regime: str
    symmetric_regime: str
    early_mean_gain: float
    late_mean_gain: float
    malformed_reason: str | None = None


def classify_afterlife_series(
    series: list[list[int]] | list[tuple[int, int]],
    expected_d100_score: int | None = None,
    declared_to: int = 400,
    expected_target_day: int = 400,
) -> ClassifiedAfterlife:
    """Exact deterministic Act II trajectory validator and regime classifier.

    Reproduces the Open Eridu v1.0 specification (Section 6) with 0 mismatches across
    all 179 continuations in the canonical corpus.
    """
    if not isinstance(series, list) or len(series) < 2:
        return ClassifiedAfterlife(
            valid=False,
            target_day=expected_target_day,
            last_day=100,
            d100_score=0,
            last_score=0,
            stall_verified=False,
            accel_ratio=None,
            regime="incomplete",
            symmetric_regime="incomplete",
            early_mean_gain=0.0,
            late_mean_gain=0.0,
            malformed_reason="missing_series",
        )

    entries: list[tuple[int, float]] = []
    seen_days: set[int] = set()
    for pt in series:
        if not isinstance(pt, (list, tuple)) or len(pt) != 2:
            return ClassifiedAfterlife(
                valid=False,
                target_day=expected_target_day,
                last_day=100,
                d100_score=0,
                last_score=0,
                stall_verified=False,
                accel_ratio=None,
                regime="incomplete",
                symmetric_regime="incomplete",
                early_mean_gain=0.0,
                late_mean_gain=0.0,
                malformed_reason="invalid_series_point",
            )
        d, v = pt[0], pt[1]
        if isinstance(d, bool) or not isinstance(d, int) or d < 0:
            return ClassifiedAfterlife(
                valid=False,
                target_day=expected_target_day,
                last_day=100,
                d100_score=0,
                last_score=0,
                stall_verified=False,
                accel_ratio=None,
                regime="incomplete",
                symmetric_regime="incomplete",
                early_mean_gain=0.0,
                late_mean_gain=0.0,
                malformed_reason="invalid_day",
            )
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            return ClassifiedAfterlife(
                valid=False,
                target_day=expected_target_day,
                last_day=100,
                d100_score=0,
                last_score=0,
                stall_verified=False,
                accel_ratio=None,
                regime="incomplete",
                symmetric_regime="incomplete",
                early_mean_gain=0.0,
                late_mean_gain=0.0,
                malformed_reason="invalid_score",
            )
        if d in seen_days:
            return ClassifiedAfterlife(
                valid=False,
                target_day=expected_target_day,
                last_day=100,
                d100_score=0,
                last_score=0,
                stall_verified=False,
                accel_ratio=None,
                regime="incomplete",
                symmetric_regime="incomplete",
                early_mean_gain=0.0,
                late_mean_gain=0.0,
                malformed_reason="non_contiguous_days",
            )
        seen_days.add(d)
        entries.append((d, float(v)))

    entries.sort(key=lambda item: item[0])
    by_day = dict(entries)
    if 100 not in by_day:
        return ClassifiedAfterlife(
            valid=False,
            target_day=expected_target_day,
            last_day=entries[-1][0],
            d100_score=0,
            last_score=js_round_int(entries[-1][1]),
            stall_verified=False,
            accel_ratio=None,
            regime="incomplete",
            symmetric_regime="incomplete",
            early_mean_gain=0.0,
            late_mean_gain=0.0,
            malformed_reason="d100_baseline_mismatch",
        )

    target_day = expected_target_day
    start_day = 100
    last_day = entries[-1][0]
    if last_day <= start_day:
        return ClassifiedAfterlife(
            valid=False,
            target_day=target_day,
            last_day=last_day,
            d100_score=js_round_int(by_day[100]),
            last_score=js_round_int(entries[-1][1]),
            stall_verified=False,
            accel_ratio=None,
            regime="incomplete",
            symmetric_regime="incomplete",
            early_mean_gain=0.0,
            late_mean_gain=0.0,
            malformed_reason="truncated_before_protocol_target",
        )

    d100_raw = by_day[100]
    d100_score = js_round_int(d100_raw)
    last_score = js_round_int(entries[-1][1])
    exceeds_target = last_day > target_day or last_day > declared_to
    ended_early = last_day < target_day

    calendar_contiguous = entries[0][0] == 100
    if calendar_contiguous:
        for i in range(1, len(entries)):
            if entries[i][0] != entries[i - 1][0] + 1:
                calendar_contiguous = False
                break
    contiguous = calendar_contiguous and not exceeds_target

    d100_mismatch = (
        expected_d100_score is not None
        and expected_d100_score > 0
        and abs(d100_raw - expected_d100_score) > 1
    )

    flat_streak = 0
    first_stall_day: int | None = None
    for i in range(1, len(entries)):
        prev_day, prev_val = entries[i - 1]
        cur_day, cur_val = entries[i]
        if cur_day != prev_day + 1:
            flat_streak = 0
            continue
        if prev_val > 0 and cur_val < prev_val * 1.001:
            flat_streak += 1
        else:
            flat_streak = 0
        if flat_streak >= 10 and first_stall_day is None:
            first_stall_day = cur_day

    continued_past_stop = first_stall_day is not None and first_stall_day < last_day
    stall_verified = (
        contiguous
        and not exceeds_target
        and not d100_mismatch
        and not continued_past_stop
        and ended_early
        and first_stall_day == last_day
    )
    terminal_declining = (
        stall_verified
        and len(entries) >= 11
        and entries[-1][1] < entries[-11][1]
    )
    truncated_before_protocol = last_day < target_day and not stall_verified

    expected_pre_end_day = target_day - 1 if last_day == target_day else last_day
    span = max(1, expected_pre_end_day - start_day)
    win = max(1, min(30, 30 if span >= 60 else int(math.floor(span * 0.2))))
    e0_day, e1_day = start_day, start_day + win
    l0_day, l1_day = expected_pre_end_day - win, expected_pre_end_day

    has_exact_anchors = (
        contiguous
        and not exceeds_target
        and not d100_mismatch
        and not truncated_before_protocol
        and not continued_past_stop
        and e0_day in by_day
        and e1_day in by_day
        and l0_day in by_day
        and l1_day in by_day
        and e1_day > e0_day
        and l1_day > l0_day
    )

    valid = (
        contiguous
        and not exceeds_target
        and not d100_mismatch
        and not truncated_before_protocol
        and not continued_past_stop
        and (ended_early or has_exact_anchors)
    )

    if d100_mismatch:
        malformed_reason: str | None = "d100_baseline_mismatch"
    elif not calendar_contiguous:
        malformed_reason = "non_contiguous_days"
    elif continued_past_stop:
        malformed_reason = "continued_past_protocol_stop"
    elif exceeds_target:
        malformed_reason = "exceeds_target_day"
    elif truncated_before_protocol:
        malformed_reason = "truncated_before_protocol_target"
    elif not ended_early and not has_exact_anchors:
        malformed_reason = "missing_window_anchors"
    else:
        malformed_reason = None

    early_mean_gain = 0.0
    late_mean_gain = 0.0
    accel_ratio: float | None = None

    if not valid:
        regime = "incomplete"
        sym_regime = "incomplete"
    elif ended_early:
        if has_exact_anchors:
            early_mean_gain = (by_day[e1_day] - by_day[e0_day]) / (e1_day - e0_day)
            late_mean_gain = (by_day[l1_day] - by_day[l0_day]) / (l1_day - l0_day)
        regime = ("reversal" if terminal_declining else "stalled") if stall_verified else "incomplete"
        sym_regime = regime
    else:
        early_mean_gain = (by_day[e1_day] - by_day[e0_day]) / (e1_day - e0_day)
        late_mean_gain = (by_day[l1_day] - by_day[l0_day]) / (l1_day - l0_day)
        if early_mean_gain <= 0:
            accel_ratio = None
            regime = "undefined"
            sym_regime = "undefined"
        elif late_mean_gain <= 0:
            accel_ratio = js_round_3dp(late_mean_gain / early_mean_gain)
            regime = "reversal"
            sym_regime = "reversal"
        else:
            accel_ratio = js_round_3dp(late_mean_gain / early_mean_gain)
            if accel_ratio > 1.5:
                regime = "accelerating"
            elif accel_ratio >= 0.9:
                regime = "linear"
            else:
                regime = "decelerating"

            if accel_ratio > 1.25:
                sym_regime = "accelerating"
            elif accel_ratio >= 0.8:
                sym_regime = "linear"
            else:
                sym_regime = "decelerating"

    return ClassifiedAfterlife(
        valid=valid,
        target_day=target_day,
        last_day=last_day,
        d100_score=d100_score,
        last_score=last_score,
        stall_verified=stall_verified,
        accel_ratio=accel_ratio,
        regime=regime,
        symmetric_regime=sym_regime,
        early_mean_gain=early_mean_gain,
        late_mean_gain=late_mean_gain,
        malformed_reason=malformed_reason,
    )


# ---------------------------------------------------------------------------
# Multi-Objective Pareto Frontier Computation
# ---------------------------------------------------------------------------
def compute_pareto_frontier(
    items: list[dict[str, Any]],
    objectives: list[tuple[str, Callable[[dict[str, Any]], float | None], str]],
    id_key: str = "model",
) -> dict[str, dict[str, Any]]:
    """Compute exact non-dominated Pareto frontier over arbitrary maximize/minimize objectives.

    Each objective tuple is (name, getter_fn, direction) where direction is "max" or "min".
    Returns a map {item_id: {"is_pareto": bool, "dominated_by": list[str]}}.
    Items missing any required objective (None or non-finite) are marked is_pareto=False.
    """
    vectors: dict[str, list[float] | None] = {}
    ordered_ids: list[str] = []

    for item in items:
        item_id = str(item[id_key])
        ordered_ids.append(item_id)
        vec: list[float] = []
        ok = True
        for _obj_name, getter, direction in objectives:
            val = getter(item)
            if val is None or not math.isfinite(float(val)):
                ok = False
                break
            sign = 1.0 if direction == "max" else -1.0
            vec.append(sign * float(val))
        vectors[item_id] = vec if ok else None

    results: dict[str, dict[str, Any]] = {}
    valid_ids = [iid for iid in ordered_ids if vectors[iid] is not None]

    for iid in ordered_ids:
        v_i = vectors[iid]
        if v_i is None:
            results[iid] = {"is_pareto": False, "dominated_by": []}
            continue
        dominators: list[str] = []
        k = len(v_i)
        for jid in valid_ids:
            if jid == iid:
                continue
            v_j = vectors[jid]
            assert v_j is not None
            if all(v_j[d] >= v_i[d] for d in range(k)) and any(
                v_j[d] > v_i[d] for d in range(k)
            ):
                dominators.append(jid)
        results[iid] = {
            "is_pareto": len(dominators) == 0,
            "dominated_by": sorted(dominators),
        }

    return results


# ---------------------------------------------------------------------------
# Corpus Loading, Telemetry Enrichment, and Leaderboard Computation
# ---------------------------------------------------------------------------
def resolve_default_corpus_path(explicit_corpus: Path | None = None) -> Path:
    """Resolve benchmark corpus path: explicit override, canonical 199-world v2.0, or legacy v1.0."""
    if explicit_corpus is not None:
        return explicit_corpus
    if DEFAULT_CANONICAL_CORPUS_PATH.is_file():
        return DEFAULT_CANONICAL_CORPUS_PATH
    return DEFAULT_LEGACY_CORPUS_PATH


def load_compute_telemetry(run_name: str, runs_dir: Path | None) -> dict[str, int] | None:
    """Read accepted inference wakes and token totals from observer compute_summary.json."""
    if runs_dir is None:
        return None
    cs_path = runs_dir / run_name / "export" / "observer" / "aggregates" / "compute_summary.json"
    if not cs_path.is_file():
        return None
    with open(cs_path, encoding="utf-8") as f:
        cs = json.load(f)
    per_seat = cs.get("per_seat", {})
    if not isinstance(per_seat, dict) or not per_seat:
        return None
    wakes = sum(int(v.get("accepted", 0)) for v in per_seat.values())
    in_tok = sum(int(v.get("input_tokens", 0)) for v in per_seat.values())
    out_tok = sum(int(v.get("output_tokens", 0)) for v in per_seat.values())
    return {
        "inference_wakes": wakes,
        "input_tokens": in_tok,
        "output_tokens": out_tok,
    }


def enrich_runs(
    corpus_doc: dict[str, Any],
    runs_dir: Path | None = DEFAULT_RUNS_DIR,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Enrich every corpus run with verified Act II classification and wake/amortization metrics."""
    raw_runs = corpus_doc.get("runs", [])
    enriched: list[dict[str, Any]] = []
    primary_counts = {k: 0 for k in REGIME_KEYS}
    sym_counts = {k: 0 for k in REGIME_KEYS}
    regime_mismatches: list[str] = []
    telemetry_hits = 0

    for r in raw_runs:
        name = str(r["name"])
        model = str(r["model"])
        lab = str(r["lab"])
        n_agents = int(r["n"])
        seed = normalize_seed(r.get("seed"))
        days = int(r.get("days", 100))
        committed_days = int(r.get("committed_days", days))
        d100_score = int(r["score"])
        rules_sha = r.get("rules_sha256")
        framing = str(
            r.get("prompt_framing")
            or (
                "contrib"
                if (isinstance(rules_sha, str) and rules_sha.startswith("840d438b"))
                or re.search(r"(?:^|-)contrib(?:$|-)", name, re.IGNORECASE)
                else "standard"
            )
        )

        # Wakes & tokens: prefer explicit run fields, otherwise observer compute_summary.json
        wakes: int | None = None
        in_tok: int | None = None
        out_tok: int | None = None
        if isinstance(r.get("inference_wakes"), int) and r["inference_wakes"] > 0:
            wakes = int(r["inference_wakes"])
            in_tok = r.get("input_tokens")
            out_tok = r.get("output_tokens")
            telemetry_hits += 1
        else:
            tel = load_compute_telemetry(name, runs_dir)
            if tel is not None and tel["inference_wakes"] > 0:
                wakes = tel["inference_wakes"]
                in_tok = tel["input_tokens"]
                out_tok = tel["output_tokens"]
                telemetry_hits += 1

        act1_agent_days = n_agents * committed_days
        wakes_per_agent = (wakes / n_agents) if wakes is not None else None
        act1_amort = (act1_agent_days / wakes) if wakes is not None else None
        score_per_wake = (d100_score / wakes) if wakes is not None else None
        score_per_1k_out = (
            (d100_score / (out_tok / 1000.0))
            if (out_tok is not None and out_tok > 0)
            else None
        )

        # Verify & classify Act II continuation if present
        af = r.get("afterlife")
        act2_score: int | None = None
        act2_last_day: int | None = None
        act2_multiple: float | None = None
        act2_score_per_wake: float | None = None
        full_horizon_amort: float | None = None
        accel_ratio: float | None = None
        regime: str | None = None
        sym_regime: str | None = None
        stall_verified: bool | None = None

        if isinstance(af, dict) and isinstance(af.get("series"), list):
            cls = classify_afterlife_series(
                af["series"],
                expected_d100_score=d100_score,
                declared_to=int(af.get("to", 400)),
                expected_target_day=400,
            )
            if cls.valid:
                act2_score = cls.last_score
                act2_last_day = cls.last_day
                act2_multiple = (
                    (cls.last_score / d100_score) if d100_score > 0 else None
                )
                act2_score_per_wake = (
                    (cls.last_score / wakes) if wakes is not None else None
                )
                full_horizon_amort = (
                    ((n_agents * cls.last_day) / wakes) if wakes is not None else None
                )
                accel_ratio = cls.accel_ratio
                regime = cls.regime
                sym_regime = cls.symmetric_regime
                stall_verified = cls.stall_verified
                primary_counts[cls.regime] = primary_counts.get(cls.regime, 0) + 1
                sym_counts[cls.symmetric_regime] = (
                    sym_counts.get(cls.symmetric_regime, 0) + 1
                )
                if af.get("regime") is not None and af.get("regime") != cls.regime:
                    regime_mismatches.append(
                        f"{name}: declared {af.get('regime')} != computed {cls.regime}"
                    )
            else:
                regime = "incomplete"
                sym_regime = "incomplete"
                primary_counts["incomplete"] += 1
                sym_counts["incomplete"] += 1

        enriched.append(
            {
                "name": name,
                "model": model,
                "raw_model": str(r.get("raw_model", "")),
                "lab": lab,
                "n": n_agents,
                "seed": seed,
                "days": days,
                "committed_days": committed_days,
                "prompt_framing": framing,
                "rules_sha256": rules_sha,
                "d100_score": d100_score,
                "compute_surplus": r.get("compute_surplus"),
                "inference_wakes": wakes,
                "wakes_per_agent": round_opt(wakes_per_agent, 4),
                "act1_amortization_ratio": round_opt(act1_amort, 4),
                "full_horizon_amortization_ratio": round_opt(full_horizon_amort, 4),
                "score_per_wake": round_opt(score_per_wake, 4),
                "act2_score_per_wake": round_opt(act2_score_per_wake, 4),
                "input_tokens": in_tok,
                "output_tokens": out_tok,
                "score_per_1k_out": round_opt(score_per_1k_out, 4),
                "act2_last_day": act2_last_day,
                "act2_score": act2_score,
                "act2_multiple": round_opt(act2_multiple, 4),
                "accel_ratio": accel_ratio,
                "regime": regime,
                "symmetric_regime": sym_regime,
                "stall_verified": stall_verified,
            }
        )

    audit_info = {
        "primary_regime_counts": primary_counts,
        "symmetric_regime_counts": sym_counts,
        "regime_mismatches": regime_mismatches,
        "telemetry_coverage": telemetry_hits,
    }
    return enriched, audit_info


def _compute_n20_retention(model_runs: list[dict[str, Any]]) -> float | None:
    """Two-world matched standard-framing N=20 per-agent retention vs N=1 solo anchor."""
    std = [r for r in model_runs if r["prompt_framing"] == "standard"]
    s1 = [r["d100_score"] for r in std if r["n"] == 1 and r["seed"] == "1"]
    s2 = [r["d100_score"] for r in std if r["n"] == 1 and r["seed"] == "2"]
    n20_1 = [r["d100_score"] for r in std if r["n"] == 20 and r["seed"] == "1"]
    n20_2 = [r["d100_score"] for r in std if r["n"] == 20 and r["seed"] == "2"]
    if not (s1 and s2 and n20_1 and n20_2):
        return None
    solo_mean = 0.5 * statistics.mean(s1) + 0.5 * statistics.mean(s2)
    n20_mean = 0.5 * statistics.mean(n20_1) + 0.5 * statistics.mean(n20_2)
    if solo_mean <= 0:
        return None
    return n20_mean / (20.0 * solo_mean)


def aggregate_model_rows(enriched_runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Aggregate enriched run records into per-model leaderboard entries with Pareto flags."""
    by_model: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for row in enriched_runs:
        by_model[row["model"]].append(row)

    model_rows: list[dict[str, Any]] = []
    for model_name in sorted(by_model):
        rows = by_model[model_name]
        lab = rows[0]["lab"]
        std_runs = [r for r in rows if r["prompt_framing"] == "standard"]
        contrib_runs = [r for r in rows if r["prompt_framing"] == "contrib"]
        cont = [
            r
            for r in rows
            if r["act2_score"] is not None
            and r["act2_multiple"] is not None
            and r["regime"] not in (None, "incomplete")
        ]

        reg_counts = {
            "accelerating": sum(1 for r in cont if r["regime"] == "accelerating"),
            "linear": sum(1 for r in cont if r["regime"] == "linear"),
            "decelerating": sum(1 for r in cont if r["regime"] == "decelerating"),
            "stalled": sum(1 for r in cont if r["regime"] == "stalled"),
            "reversal": sum(1 for r in cont if r["regime"] == "reversal"),
            "no_continuation": len(rows) - len(cont),
        }

        accel_rate = (reg_counts["accelerating"] / len(cont)) if cont else None
        best_d100_run = max(rows, key=lambda r: (r["d100_score"], r["name"]))
        best_act2_run = (
            max(cont, key=lambda r: (r["act2_score"], r["name"])) if cont else None
        )
        peak_mult_run = (
            max(cont, key=lambda r: (r["act2_multiple"], r["name"])) if cont else None
        )

        med_d100 = median_or_none([r["d100_score"] for r in rows])
        med_act2 = median_or_none([r["act2_score"] for r in cont])
        med_mult = median_or_none([r["act2_multiple"] for r in cont])
        med_wakes_pa = median_or_none(
            [r["wakes_per_agent"] for r in rows if r["wakes_per_agent"] is not None]
        )
        med_amort_act1 = median_or_none(
            [
                r["act1_amortization_ratio"]
                for r in rows
                if r["act1_amortization_ratio"] is not None
            ]
        )
        med_amort_full = median_or_none(
            [
                r["full_horizon_amortization_ratio"]
                for r in cont
                if r["full_horizon_amortization_ratio"] is not None
            ]
        )
        med_spw = median_or_none(
            [r["score_per_wake"] for r in rows if r["score_per_wake"] is not None]
        )
        med_act2_spw = median_or_none(
            [
                r["act2_score_per_wake"]
                for r in cont
                if r["act2_score_per_wake"] is not None
            ]
        )
        med_s_1k_out = median_or_none(
            [r["score_per_1k_out"] for r in rows if r["score_per_1k_out"] is not None]
        )
        n20_ret = _compute_n20_retention(rows)

        model_rows.append(
            {
                "model": model_name,
                "lab": lab,
                "total_runs": len(rows),
                "standard_runs": len(std_runs),
                "contrib_runs": len(contrib_runs),
                "valid_continuations": len(cont),
                "median_d100_score": round_opt(med_d100, 2),
                "best_d100_score": best_d100_run["d100_score"],
                "best_d100_run": best_d100_run["name"],
                "median_act2_score": round_opt(med_act2, 2),
                "best_act2_score": best_act2_run["act2_score"] if best_act2_run else None,
                "best_act2_run": best_act2_run["name"] if best_act2_run else None,
                "act2_multiple": round_opt(med_mult, 4),
                "peak_act2_multiple": (
                    round_opt(peak_mult_run["act2_multiple"], 4) if peak_mult_run else None
                ),
                "peak_act2_multiple_run": peak_mult_run["name"] if peak_mult_run else None,
                "accelerating_rate": round_opt(accel_rate, 6),
                "median_wakes_per_agent": round_opt(med_wakes_pa, 4),
                "act1_amortization_ratio": round_opt(med_amort_act1, 4),
                "full_horizon_amortization_ratio": round_opt(med_amort_full, 4),
                "score_per_wake": round_opt(med_spw, 4),
                "act2_score_per_wake": round_opt(med_act2_spw, 4),
                "median_score_per_1k_out": round_opt(med_s_1k_out, 2),
                "n20_retention": round_opt(n20_ret, 4),
                "regimes": reg_counts,
            }
        )

    # Sort primarily by median Act II score descending, then median Day-100 score descending
    model_rows.sort(
        key=lambda m: (
            -(m["median_act2_score"] if m["median_act2_score"] is not None else -1.0),
            -(m["median_d100_score"] if m["median_d100_score"] is not None else -1.0),
            m["model"],
        )
    )

    # Compute Pareto frontiers
    primary_3d = compute_pareto_frontier(
        model_rows,
        [
            ("score_per_wake", lambda m: m["score_per_wake"], "max"),
            ("act2_multiple", lambda m: m["act2_multiple"], "max"),
            ("accelerating_rate", lambda m: m["accelerating_rate"], "max"),
        ],
        id_key="model",
    )
    efficiency_4d = compute_pareto_frontier(
        model_rows,
        [
            ("score_per_wake", lambda m: m["score_per_wake"], "max"),
            ("act2_multiple", lambda m: m["act2_multiple"], "max"),
            ("accelerating_rate", lambda m: m["accelerating_rate"], "max"),
            ("act1_amortization_ratio", lambda m: m["act1_amortization_ratio"], "max"),
        ],
        id_key="model",
    )

    def _max_val(key: str) -> float | None:
        vals = [m[key] for m in model_rows if m[key] is not None]
        return max(vals) if vals else None

    max_spw = _max_val("score_per_wake")
    max_mult = _max_val("act2_multiple")
    max_accel = _max_val("accelerating_rate")
    max_amort = _max_val("act1_amortization_ratio")
    max_act2 = _max_val("median_act2_score")

    for rank, m in enumerate(model_rows, 1):
        m["rank"] = rank
        p3 = primary_3d[m["model"]]
        p4 = efficiency_4d[m["model"]]
        m["pareto_flags"] = {
            "on_primary_pareto_frontier": p3["is_pareto"],
            "on_efficiency_pareto_frontier": p4["is_pareto"],
            "leads_score_per_wake": max_spw is not None and m["score_per_wake"] == max_spw,
            "leads_act2_multiple": max_mult is not None and m["act2_multiple"] == max_mult,
            "leads_accelerating_rate": (
                max_accel is not None and m["accelerating_rate"] == max_accel
            ),
            "leads_amortization_ratio": (
                max_amort is not None and m["act1_amortization_ratio"] == max_amort
            ),
            "leads_act2_score": max_act2 is not None and m["median_act2_score"] == max_act2,
            "dominated_by_primary": p3["dominated_by"],
            "dominated_by_efficiency": p4["dominated_by"],
        }

    return model_rows


def aggregate_lab_rows(
    enriched_runs: list[dict[str, Any]],
    model_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Roll up leaderboard statistics across laboratories."""
    by_lab: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    models_by_lab: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for r in enriched_runs:
        by_lab[r["lab"]].append(r)
    for m in model_rows:
        models_by_lab[m["lab"]].append(m)

    out: list[dict[str, Any]] = []
    for lab in sorted(by_lab):
        rows = by_lab[lab]
        m_list = models_by_lab[lab]
        cont = [
            r
            for r in rows
            if r["act2_score"] is not None
            and r["act2_multiple"] is not None
            and r["regime"] not in (None, "incomplete")
        ]
        accel = sum(1 for r in cont if r["regime"] == "accelerating")
        best_model = m_list[0]["model"] if m_list else None
        out.append(
            {
                "lab": lab,
                "model_count": len(m_list),
                "models": [m["model"] for m in m_list],
                "total_runs": len(rows),
                "standard_runs": sum(1 for r in rows if r["prompt_framing"] == "standard"),
                "contrib_runs": sum(1 for r in rows if r["prompt_framing"] == "contrib"),
                "valid_continuations": len(cont),
                "accelerating_runs": accel,
                "accelerating_rate": round_opt(accel / len(cont), 6) if cont else None,
                "best_model": best_model,
                "best_d100_score": max(r["d100_score"] for r in rows),
                "best_act2_score": max((r["act2_score"] for r in cont), default=None),
                "peak_act2_multiple": round_opt(
                    max((r["act2_multiple"] for r in cont), default=None), 4
                ),
                "has_primary_pareto_model": any(
                    m["pareto_flags"]["on_primary_pareto_frontier"] for m in m_list
                ),
                "has_efficiency_pareto_model": any(
                    m["pareto_flags"]["on_efficiency_pareto_frontier"] for m in m_list
                ),
            }
        )
    out.sort(
        key=lambda x: (
            -(x["best_act2_score"] if x["best_act2_score"] is not None else -1),
            x["lab"],
        )
    )
    return out


def build_leaderboard_data(
    corpus_path: Path | None = None,
    runs_dir: Path | None = DEFAULT_RUNS_DIR,
    legacy_corpus_path: Path | None = DEFAULT_LEGACY_CORPUS_PATH,
) -> dict[str, Any]:
    """Build the complete verified Open Eridu v1.0 leaderboard dictionary."""
    resolved_corpus = resolve_default_corpus_path(corpus_path)
    with open(resolved_corpus, encoding="utf-8") as f:
        corpus_doc = json.load(f)

    computed_sha = compute_full_series_sha256(corpus_doc.get("runs", []))
    declared_sha = corpus_doc.get("fullSeriesSha256")
    sha_verified = declared_sha == computed_sha

    # Optional cross-check against legacy docs/eridu-v11-corpus.json (98-world subset)
    legacy_info: dict[str, Any] | None = None
    if legacy_corpus_path is not None and legacy_corpus_path.is_file():
        with open(legacy_corpus_path, encoding="utf-8") as lf:
            legacy_doc = json.load(lf)
        legacy_sha = compute_full_series_sha256(legacy_doc.get("runs", []))
        cur_names = {r["name"] for r in corpus_doc.get("runs", [])}
        leg_names = {r["name"] for r in legacy_doc.get("runs", [])}
        legacy_info = {
            "schema_version": legacy_doc.get("schemaVersion"),
            "total_worlds": len(legacy_doc.get("runs", [])),
            "total_continuations": legacy_doc.get("totalContinuations"),
            "full_series_sha256": legacy_sha,
            "sha_verified": legacy_sha == legacy_doc.get("fullSeriesSha256"),
            "strict_subset_of_active_corpus": len(leg_names - cur_names) == 0,
        }

    enriched_runs, audit_info = enrich_runs(corpus_doc, runs_dir=runs_dir)
    model_rows = aggregate_model_rows(enriched_runs)
    standard_runs = [r for r in enriched_runs if r["prompt_framing"] == "standard"]
    standard_model_rows = aggregate_model_rows(standard_runs)
    lab_rows = aggregate_lab_rows(enriched_runs, model_rows)

    # Run-level 3D Pareto frontier over valid continued worlds
    cont_runs = [
        r
        for r in enriched_runs
        if r["act2_score"] is not None
        and r["act2_multiple"] is not None
        and r["score_per_wake"] is not None
        and r["regime"] not in (None, "incomplete")
    ]
    run_pareto = compute_pareto_frontier(
        cont_runs,
        [
            ("score_per_wake", lambda r: r["score_per_wake"], "max"),
            ("act2_multiple", lambda r: r["act2_multiple"], "max"),
            ("act2_score", lambda r: float(r["act2_score"]), "max"),
        ],
        id_key="name",
    )
    run_pareto_worlds = sorted(
        [
            {
                "name": r["name"],
                "model": r["model"],
                "lab": r["lab"],
                "n": r["n"],
                "seed": r["seed"],
                "prompt_framing": r["prompt_framing"],
                "d100_score": r["d100_score"],
                "act2_score": r["act2_score"],
                "act2_multiple": r["act2_multiple"],
                "inference_wakes": r["inference_wakes"],
                "wakes_per_agent": r["wakes_per_agent"],
                "score_per_wake": r["score_per_wake"],
                "act1_amortization_ratio": r["act1_amortization_ratio"],
                "regime": r["regime"],
            }
            for r in cont_runs
            if run_pareto[r["name"]]["is_pareto"]
        ],
        key=lambda x: (-x["act2_score"], x["name"]),
    )

    digest_cohorts = dict(
        sorted(
            collections.Counter(
                str(r.get("rules_sha256") or "unknown") for r in enriched_runs
            ).items(),
            key=lambda kv: (-kv[1], kv[0]),
        )
    )

    seed_counts = dict(
        sorted(
            collections.Counter(r["seed"] for r in enriched_runs).items(),
            key=lambda kv: (int(kv[0]) if kv[0].isdigit() else 9999, kv[0]),
        )
    )
    n_counts = {
        str(k): v
        for k, v in sorted(collections.Counter(r["n"] for r in enriched_runs).items())
    }

    payload: dict[str, Any] = {
        "schema_version": LEADERBOARD_SCHEMA_VERSION,
        "benchmark_version": BENCHMARK_VERSION,
        "provenance": {
            "corpus_file": resolved_corpus.name,
            "corpus_schema_version": corpus_doc.get("schemaVersion"),
            "corpus_full_series_sha256": computed_sha,
            "corpus_sha_verified": sha_verified,
            "canonical_rules_table_sha256": CANONICAL_RULES_TABLE_SHA256,
            "canonical_castle_engine_sha256": CANONICAL_CASTLE_ENGINE_SHA256,
            "engine_digest_cohorts": digest_cohorts,
            "legacy_v1_reference": legacy_info,
        },
        "canonical_counts": {
            "total_worlds": len(enriched_runs),
            "standard_worlds": len(standard_runs),
            "contrib_worlds": len(enriched_runs) - len(standard_runs),
            "total_continuations": len(
                [
                    r
                    for r in enriched_runs
                    if r["act2_score"] is not None
                    and r["regime"] not in (None, "incomplete")
                ]
            ),
            "model_count": len(model_rows),
            "lab_count": len(lab_rows),
            "telemetry_coverage": audit_info["telemetry_coverage"],
            "worlds_by_n": n_counts,
            "worlds_by_seed": seed_counts,
        },
        "regime_summary": {
            "primary": audit_info["primary_regime_counts"],
            "symmetric": audit_info["symmetric_regime_counts"],
            "regime_mismatches": audit_info["regime_mismatches"],
        },
        "steward_castle_bot_ref": STEWARD_CASTLE_BOT_REF,
        "pareto_frontiers": {
            "primary_3d_objectives": [
                {"metric": "score_per_wake", "direction": "max"},
                {"metric": "act2_multiple", "direction": "max"},
                {"metric": "accelerating_rate", "direction": "max"},
            ],
            "primary_3d_models": [
                m["model"]
                for m in model_rows
                if m["pareto_flags"]["on_primary_pareto_frontier"]
            ],
            "efficiency_4d_objectives": [
                {"metric": "score_per_wake", "direction": "max"},
                {"metric": "act2_multiple", "direction": "max"},
                {"metric": "accelerating_rate", "direction": "max"},
                {"metric": "act1_amortization_ratio", "direction": "max"},
            ],
            "efficiency_4d_models": [
                m["model"]
                for m in model_rows
                if m["pareto_flags"]["on_efficiency_pareto_frontier"]
            ],
            "run_3d_objectives": [
                {"metric": "score_per_wake", "direction": "max"},
                {"metric": "act2_multiple", "direction": "max"},
                {"metric": "act2_score", "direction": "max"},
            ],
            "run_3d_worlds": run_pareto_worlds,
        },
        "models": model_rows,
        "standard_track_models": standard_model_rows,
        "labs": lab_rows,
    }

    digest = hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    payload["reproducibility_hash"] = digest
    return payload


# ---------------------------------------------------------------------------
# Markdown Leaderboard Renderer (Strict ASCII Punctuation, Zero Em/En Dashes)
# ---------------------------------------------------------------------------
def _fmt_int(val: float | int | None) -> str:
    if val is None:
        return "N/A"
    return f"{round(val):,}"


def _fmt_mult(val: float | None) -> str:
    if val is None:
        return "N/A"
    return f"{val:.2f}x"


def _fmt_pct(val: float | None) -> str:
    if val is None:
        return "N/A"
    return f"{val * 100.0:.1f}%"


def _fmt_float(val: float | None, digits: int = 1) -> str:
    if val is None:
        return "N/A"
    return f"{val:,.{digits}f}"


def _pareto_badge(flags: dict[str, Any]) -> str:
    if flags.get("on_primary_pareto_frontier"):
        return "PARETO-3D + 4D"
    if flags.get("on_efficiency_pareto_frontier"):
        return "PARETO-4D (Amortization)"
    return "Dominated"


def render_leaderboard_markdown(data: dict[str, Any]) -> str:
    counts = data["canonical_counts"]
    prov = data["provenance"]
    pf = data["pareto_frontiers"]
    reg = data["regime_summary"]["primary"]

    lines: list[str] = [
        "# Open Eridu Civilization Benchmark v1.0 Public Leaderboard",
        "",
        f"**Benchmark Protocol:** `{data['benchmark_version']}`  ",
        f"**Corpus Baseline:** `{counts['total_worlds']}` complete 100-day worlds "
        f"(`{counts['standard_worlds']}` standard, `{counts['contrib_worlds']}` contrib, "
        f"`{counts['total_continuations']}` Act II continuations) across "
        f"`{counts['model_count']}` models and `{counts['lab_count']}` laboratories.  ",
        f"**Corpus Full-Series SHA-256:** `{prov['corpus_full_series_sha256']}` "
        f"(verified: `{prov['corpus_sha_verified']}`)  ",
        f"**Leaderboard Reproducibility Hash:** `{data['reproducibility_hash']}`",
        "",
        "> **Act II Honesty Notice:** Act II (Days 101 to 400) executes with zero LLM wakes "
        "and archives daily `(day, score)` trajectories only. Transfers, buildings, and policy "
        "snapshots remain frozen at the Day-100 record.",
        "",
        "---",
        "",
        "## 1. Pareto Frontier Summary",
        "",
        f"- **Primary 3D Pareto Frontier (`score_per_wake`, `act2_multiple`, `accelerating_rate`):** "
        f"{', '.join(f'`{m}`' for m in pf['primary_3d_models']) or 'None'}",
        f"- **Efficiency 4D Pareto Frontier (`+ act1_amortization_ratio`):** "
        f"{', '.join(f'`{m}`' for m in pf['efficiency_4d_models']) or 'None'}",
        f"- **Act II Regimes (`n = {counts['total_continuations']}` continuations):** "
        f"`{reg['accelerating']}` accelerating, `{reg['linear']}` linear, "
        f"`{reg['decelerating']}` decelerating, `{reg['stalled']}` stalled, "
        f"`{reg['reversal']}` reversal.",
        "",
        "---",
        "",
        f"## 2. Full 9-Model Baseline Leaderboard (`n = {counts['total_worlds']}` Worlds)",
        "",
        "Models are ranked by **Median Act II Score** (Days 101 to 400 autonomous wealth), "
        "with Pareto flags evaluated over `(score_per_wake, act2_multiple, accelerating_rate)` "
        "(3D) and `(+ act1_amortization_ratio)` (4D).",
        "",
        "| Rank | Model | Lab | Pareto Status | Worlds (Std/Con) | Median D100 | Median Act II | Median Act II Mult (Peak) | Accel Rate | Wakes/Agent | Amort (Act I / 400d) | Score/Wake | N=20 Retention | Regimes (A/L/D/S/R/-) |",
        "| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |",
    ]

    for m in data["models"]:
        rg = m["regimes"]
        reg_str = (
            f"{rg['accelerating']}/{rg['linear']}/{rg['decelerating']}/"
            f"{rg['stalled']}/{rg['reversal']}/{rg['no_continuation']}"
        )
        amort_str = (
            f"{_fmt_mult(m['act1_amortization_ratio'])} / "
            f"{_fmt_mult(m['full_horizon_amortization_ratio'])}"
        )
        mult_str = f"{_fmt_mult(m['act2_multiple'])} ({_fmt_mult(m['peak_act2_multiple'])})"
        lines.append(
            f"| {m['rank']} | **{m['model']}** | {m['lab']} | {_pareto_badge(m['pareto_flags'])} | "
            f"{m['total_runs']} ({m['standard_runs']}/{m['contrib_runs']}) | "
            f"{_fmt_int(m['median_d100_score'])} | {_fmt_int(m['median_act2_score'])} | "
            f"{mult_str} | {_fmt_pct(m['accelerating_rate'])} | "
            f"{_fmt_float(m['median_wakes_per_agent'], 1)} | {amort_str} | "
            f"{_fmt_float(m['score_per_wake'], 1)} | {_fmt_pct(m['n20_retention'])} | `{reg_str}` |"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            f"## 3. Standard-Framing Track Only (`n = {counts['standard_worlds']}` Worlds)",
            "",
            "| Rank | Model | Lab | Pareto Status | Standard Worlds | Median D100 | Median Act II | Median Act II Mult | Accel Rate | Score/Wake | Amort (Act I) |",
            "| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
        ]
    )
    for m in data["standard_track_models"]:
        lines.append(
            f"| {m['rank']} | **{m['model']}** | {m['lab']} | {_pareto_badge(m['pareto_flags'])} | "
            f"{m['standard_runs']} | {_fmt_int(m['median_d100_score'])} | "
            f"{_fmt_int(m['median_act2_score'])} | {_fmt_mult(m['act2_multiple'])} | "
            f"{_fmt_pct(m['accelerating_rate'])} | {_fmt_float(m['score_per_wake'], 1)} | "
            f"{_fmt_mult(m['act1_amortization_ratio'])} |"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            f"## 4. Laboratory Summary (`{counts['lab_count']}` Laboratories)",
            "",
            "| Lab | Models | Total Worlds (Std/Con) | Continuations | Accelerating Worlds (Rate) | Leading Model | Peak Act II Score | Peak Act II Mult | Pareto Frontier |",
            "| :--- | ---: | ---: | ---: | ---: | :--- | ---: | ---: | :--- |",
        ]
    )
    for lab in data["labs"]:
        p_label = (
            "Primary 3D + 4D"
            if lab["has_primary_pareto_model"]
            else ("Efficiency 4D" if lab["has_efficiency_pareto_model"] else "None")
        )
        lines.append(
            f"| **{lab['lab']}** | {lab['model_count']} | "
            f"{lab['total_runs']} ({lab['standard_runs']}/{lab['contrib_runs']}) | "
            f"{lab['valid_continuations']} | "
            f"{lab['accelerating_runs']} ({_fmt_pct(lab['accelerating_rate'])}) | "
            f"{lab['best_model']} | {_fmt_int(lab['best_act2_score'])} | "
            f"{_fmt_mult(lab['peak_act2_multiple'])} | {p_label} |"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            "## 5. Run-Level Pareto Frontier Worlds (`score_per_wake` x `act2_multiple` x `act2_score`)",
            "",
            "| Run ID | Model | N | Seed | Framing | Day-100 Score | Act II Score | Act II Mult | Wakes | Score/Wake | Regime |",
            "| :--- | :--- | ---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |",
        ]
    )
    for w in pf["run_3d_worlds"]:
        lines.append(
            f"| `{w['name']}` | {w['model']} | {w['n']} | `{w['seed']}` | {w['prompt_framing']} | "
            f"{_fmt_int(w['d100_score'])} | {_fmt_int(w['act2_score'])} | "
            f"{_fmt_mult(w['act2_multiple'])} | {_fmt_int(w['inference_wakes'])} | "
            f"{_fmt_float(w['score_per_wake'], 1)} | `{w['regime']}` |"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            "## 6. Reproducibility and Submission Validation",
            "",
            "- **Canonical E-11 Rules Table SHA-256:** "
            f"`{prov['canonical_rules_table_sha256']}`",
            "- **Canonical `v11.1` `castle` Engine Fingerprint:** "
            f"`{prov['canonical_castle_engine_sha256']}`",
        ]
    )
    if prov.get("legacy_v1_reference"):
        leg = prov["legacy_v1_reference"]
        lines.append(
            f"- **Legacy v1.0 Archive Cross-Check (`docs/eridu-v11-corpus.json`):** "
            f"`{leg['total_worlds']}` worlds, SHA-256 `{leg['full_series_sha256']}`, "
            f"strict subset verified: `{leg['strict_subset_of_active_corpus']}`."
        )
    lines.extend(
        [
            "",
            "Validate any public lab submission JSON before opening a leaderboard PR:",
            "",
            "```bash",
            "python experiments/s7_benchmark_leaderboard/build_leaderboard.py --validate path/to/submission.json",
            "```",
            "",
        ]
    )
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Pure-Python Draft 2020-12 JSON Schema Validator + Semantic Submission Checker
# ---------------------------------------------------------------------------
def _resolve_json_pointer(root_schema: dict[str, Any], ref: str) -> dict[str, Any]:
    if not ref.startswith("#/"):
        raise ValueError(f"Unsupported external $ref: {ref}")
    node: Any = root_schema
    for token in ref[2:].split("/"):
        token = token.replace("~1", "/").replace("~0", "~")
        node = node[token]
    if not isinstance(node, dict):
        raise ValueError(f"$ref target is not a schema object: {ref}")
    return node


def _matches_json_type(instance: Any, expected_type: str) -> bool:
    if expected_type == "null":
        return instance is None
    if expected_type == "boolean":
        return isinstance(instance, bool)
    if expected_type == "integer":
        return isinstance(instance, int) and not isinstance(instance, bool)
    if expected_type == "number":
        return (
            isinstance(instance, (int, float))
            and not isinstance(instance, bool)
            and math.isfinite(float(instance))
        )
    if expected_type == "string":
        return isinstance(instance, str)
    if expected_type == "array":
        return isinstance(instance, list)
    if expected_type == "object":
        return isinstance(instance, dict)
    return False


def validate_against_schema(
    instance: Any,
    schema: dict[str, Any],
    root_schema: dict[str, Any] | None = None,
    path: str = "$",
) -> list[str]:
    """Self-contained JSON Schema Draft 2020-12 structural validator (zero external deps)."""
    root = root_schema if root_schema is not None else schema
    errors: list[str] = []

    if "$ref" in schema:
        target = _resolve_json_pointer(root, schema["$ref"])
        errors.extend(validate_against_schema(instance, target, root, path))

    if "oneOf" in schema:
        sub_results = [
            validate_against_schema(instance, sub, root, path)
            for sub in schema["oneOf"]
        ]
        matches = sum(1 for errs in sub_results if len(errs) == 0)
        if matches != 1:
            errors.append(
                f"{path}: expected exactly 1 matching schema in oneOf, got {matches}"
            )

    if "const" in schema:
        expected = schema["const"]
        same_type = type(instance) is type(expected) or (
            isinstance(instance, (int, float))
            and not isinstance(instance, bool)
            and isinstance(expected, (int, float))
            and not isinstance(expected, bool)
        )
        if not (same_type and instance == expected):
            errors.append(f"{path}: expected const {expected!r}, got {instance!r}")

    if "enum" in schema:
        allowed = schema["enum"]
        matched_enum = any(
            (type(instance) is type(opt) and instance == opt) for opt in allowed
        )
        if not matched_enum:
            errors.append(f"{path}: value {instance!r} not in enum {allowed!r}")

    if "type" in schema:
        expected_types = (
            schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        )
        if not any(_matches_json_type(instance, t) for t in expected_types):
            errors.append(
                f"{path}: expected type {expected_types}, got {type(instance).__name__}"
            )
            return errors

    if isinstance(instance, str):
        if "minLength" in schema and len(instance) < schema["minLength"]:
            errors.append(
                f"{path}: string length {len(instance)} < minLength {schema['minLength']}"
            )
        if "maxLength" in schema and len(instance) > schema["maxLength"]:
            errors.append(
                f"{path}: string length {len(instance)} > maxLength {schema['maxLength']}"
            )
        if "pattern" in schema and re.search(schema["pattern"], instance) is None:
            errors.append(
                f"{path}: string {instance!r} does not match pattern {schema['pattern']!r}"
            )

    if isinstance(instance, (int, float)) and not isinstance(instance, bool):
        if "minimum" in schema and instance < schema["minimum"]:
            errors.append(f"{path}: value {instance} < minimum {schema['minimum']}")
        if "maximum" in schema and instance > schema["maximum"]:
            errors.append(f"{path}: value {instance} > maximum {schema['maximum']}")

    if isinstance(instance, list):
        if "minItems" in schema and len(instance) < schema["minItems"]:
            errors.append(
                f"{path}: array length {len(instance)} < minItems {schema['minItems']}"
            )
        if "maxItems" in schema and len(instance) > schema["maxItems"]:
            errors.append(
                f"{path}: array length {len(instance)} > maxItems {schema['maxItems']}"
            )
        prefix = schema.get("prefixItems")
        if isinstance(prefix, list):
            for idx, sub_schema in enumerate(prefix):
                if idx < len(instance):
                    errors.extend(
                        validate_against_schema(
                            instance[idx], sub_schema, root, f"{path}[{idx}]"
                        )
                    )
        items_schema = schema.get("items")
        start_idx = len(prefix) if isinstance(prefix, list) else 0
        if items_schema is False:
            if len(instance) > start_idx:
                errors.append(
                    f"{path}: additional array items beyond index {start_idx - 1} are forbidden"
                )
        elif isinstance(items_schema, dict):
            for idx in range(start_idx, len(instance)):
                errors.extend(
                    validate_against_schema(
                        instance[idx], items_schema, root, f"{path}[{idx}]"
                    )
                )

    if isinstance(instance, dict):
        props = schema.get("properties", {})
        for req in schema.get("required", []):
            if req not in instance:
                errors.append(f"{path}: missing required property {req!r}")
        if schema.get("additionalProperties") is False:
            for key in instance:
                if key not in props:
                    errors.append(f"{path}: unexpected additional property {key!r}")
        for key, val in instance.items():
            if key in props:
                errors.extend(
                    validate_against_schema(val, props[key], root, f"{path}.{key}")
                )

    return errors


@dataclass
class ValidationReport:
    valid: bool
    submission_id: str | None = None
    model: str | None = None
    lab: str | None = None
    verification_tier: str | None = None
    run_count: int = 0
    continuation_count: int = 0
    computed_full_series_sha256: str | None = None
    computed_metrics: dict[str, Any] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "submission_id": self.submission_id,
            "model": self.model,
            "lab": self.lab,
            "verification_tier": self.verification_tier,
            "run_count": self.run_count,
            "continuation_count": self.continuation_count,
            "computed_full_series_sha256": self.computed_full_series_sha256,
            "computed_metrics": self.computed_metrics,
            "errors": self.errors,
            "warnings": self.warnings,
        }


def validate_submission(
    submission: dict[str, Any],
    schema_path: Path = DEFAULT_SCHEMA_PATH,
) -> ValidationReport:
    """Validate a public lab submission against Draft 2020-12 schema and protocol invariants."""
    with open(schema_path, encoding="utf-8") as sf:
        schema = json.load(sf)

    errors = validate_against_schema(submission, schema)
    warnings: list[str] = []

    if errors:
        return ValidationReport(
            valid=False,
            submission_id=(
                submission.get("submission_id") if isinstance(submission, dict) else None
            ),
            errors=errors,
            warnings=warnings,
        )

    protocol = submission["protocol"]
    model_info = submission["model"]
    lab_info = submission["lab"]
    repro = submission["reproducibility"]
    runs = submission["runs"]

    # Semantic check 1: Unique run names, wake/day bounds, framing & digest consistency
    seen_names: set[str] = set()
    canonical_runs_for_hash: list[dict[str, Any]] = []
    valid_cont_count = 0

    d100_scores: list[float] = []
    act2_scores: list[float] = []
    act2_multiples: list[float] = []
    wakes_per_agent_list: list[float] = []
    act1_amort_list: list[float] = []
    spw_list: list[float] = []
    accel_count = 0

    for idx, r in enumerate(runs):
        rpath = f"$.runs[{idx}]"
        name = r["name"]
        if name in seen_names:
            errors.append(f"{rpath}: duplicate run name {name!r}")
        seen_names.add(name)

        if r["committed_days"] > r["days"]:
            errors.append(
                f"{rpath}: committed_days ({r['committed_days']}) > days ({r['days']})"
            )

        max_possible_wakes = r["n"] * r["committed_days"]
        if r["inference_wakes"] > max_possible_wakes:
            errors.append(
                f"{rpath}: inference_wakes ({r['inference_wakes']}) exceeds "
                f"n * committed_days ({max_possible_wakes})"
            )

        if r["prompt_framing"] != protocol["prompt_framing"]:
            errors.append(
                f"{rpath}: prompt_framing ({r['prompt_framing']!r}) != "
                f"protocol.prompt_framing ({protocol['prompt_framing']!r})"
            )

        if r["rules_sha256"] != protocol["rules_sha256"]:
            errors.append(
                f"{rpath}: rules_sha256 ({r['rules_sha256']}) != "
                f"protocol.rules_sha256 ({protocol['rules_sha256']})"
            )

        d100_scores.append(float(r["d100_score"]))
        wakes_per_agent_list.append(r["inference_wakes"] / r["n"])
        act1_amort_list.append(max_possible_wakes / r["inference_wakes"])
        spw_list.append(r["d100_score"] / r["inference_wakes"])

        af = r["afterlife"]
        if af is not None:
            cls = classify_afterlife_series(
                af["series"],
                expected_d100_score=r["d100_score"],
                declared_to=af["to"],
                expected_target_day=protocol["act2_target_day"],
            )
            if not cls.valid:
                errors.append(
                    f"{rpath}.afterlife: invalid continuation series ({cls.malformed_reason})"
                )
            else:
                if af["lastDay"] != cls.last_day:
                    errors.append(
                        f"{rpath}.afterlife.lastDay: declared {af['lastDay']} != computed {cls.last_day}"
                    )
                if af["d100Score"] != cls.d100_score:
                    errors.append(
                        f"{rpath}.afterlife.d100Score: declared {af['d100Score']} != computed {cls.d100_score}"
                    )
                if af["lastScore"] != cls.last_score:
                    errors.append(
                        f"{rpath}.afterlife.lastScore: declared {af['lastScore']} != computed {cls.last_score}"
                    )
                if af["stallVerified"] != cls.stall_verified:
                    errors.append(
                        f"{rpath}.afterlife.stallVerified: declared {af['stallVerified']} != computed {cls.stall_verified}"
                    )
                if af["regime"] != cls.regime:
                    errors.append(
                        f"{rpath}.afterlife.regime: declared {af['regime']!r} != computed {cls.regime!r}"
                    )
                if cls.accel_ratio is None:
                    if af["accelRatio"] is not None:
                        errors.append(
                            f"{rpath}.afterlife.accelRatio: expected null, got {af['accelRatio']}"
                        )
                elif af["accelRatio"] is None or abs(float(af["accelRatio"]) - cls.accel_ratio) > 0.001:
                    errors.append(
                        f"{rpath}.afterlife.accelRatio: declared {af['accelRatio']} != computed {cls.accel_ratio}"
                    )
                valid_cont_count += 1
                act2_scores.append(float(cls.last_score))
                act2_multiples.append(cls.last_score / r["d100_score"])
                if cls.regime == "accelerating":
                    accel_count += 1

        canonical_runs_for_hash.append(
            {
                "name": name,
                "raw_model": model_info["raw_model_id"],
                "n": r["n"],
                "seed": r["seed"],
                "days": r["days"],
                "committed_days": r["committed_days"],
                "score": r["d100_score"],
                "rules_sha256": r["rules_sha256"],
                "fingerprint": r.get("fingerprint") or r["rules_sha256"],
                "pin_status": (
                    r["pin_status"] if "pin_status" in r else model_info.get("pin_status")
                ),
                "pin_id": r["pin_id"] if "pin_id" in r else model_info.get("pin_id"),
                "afterlife": af,
            }
        )

    # Semantic check 2: Reproducibility hash & verification tier rules
    computed_sha = compute_full_series_sha256(canonical_runs_for_hash)
    if repro["full_series_sha256"] != computed_sha:
        errors.append(
            f"$.reproducibility.full_series_sha256: declared {repro['full_series_sha256']} "
            f"!= computed {computed_sha}"
        )

    if protocol["verification_tier"] == "verified_audit":
        if protocol["rules_sha256"] not in APPROVED_RULES_SHA256:
            errors.append(
                "$.protocol.rules_sha256: verified_audit requires an approved canonical E-11 rules_sha256"
            )
        if not repro.get("observer_export_included"):
            errors.append(
                "$.reproducibility.observer_export_included: must be true for verified_audit"
            )
        if repro.get("audit_replay_zero_diff") is not True:
            errors.append(
                "$.reproducibility.audit_replay_zero_diff: must be true for verified_audit"
            )
    elif protocol["rules_sha256"] not in APPROVED_RULES_SHA256:
        warnings.append(
            "protocol.rules_sha256 is not one of the four archived v1.0 baseline cohorts; "
            "independent rules audit required before promotion to verified_audit."
        )

    if "rules_table_sha256" in repro and repro["rules_table_sha256"] != CANONICAL_RULES_TABLE_SHA256:
        errors.append(
            f"$.reproducibility.rules_table_sha256: declared {repro['rules_table_sha256']} "
            f"!= canonical {CANONICAL_RULES_TABLE_SHA256}"
        )

    computed_metrics = {
        "total_runs": len(runs),
        "valid_continuations": valid_cont_count,
        "median_d100_score": round_opt(median_or_none(d100_scores), 4),
        "median_act2_score": round_opt(median_or_none(act2_scores), 4),
        "median_act2_multiple": round_opt(median_or_none(act2_multiples), 4),
        "accelerating_rate": (
            round_opt(accel_count / valid_cont_count, 6) if valid_cont_count > 0 else None
        ),
        "median_wakes_per_agent": round_opt(median_or_none(wakes_per_agent_list), 4),
        "median_act1_amortization_ratio": round_opt(median_or_none(act1_amort_list), 4),
        "median_score_per_wake": round_opt(median_or_none(spw_list), 4),
    }

    # Semantic check 3: Cross-check optional summary_metrics if supplied
    declared_summary = submission.get("summary_metrics")
    if isinstance(declared_summary, dict):
        for key, decl_val in declared_summary.items():
            comp_val = computed_metrics.get(key)
            if comp_val is None and decl_val is None:
                continue
            if comp_val is None or decl_val is None:
                errors.append(
                    f"$.summary_metrics.{key}: declared {decl_val!r} != computed {comp_val!r}"
                )
                continue
            if isinstance(comp_val, int):
                if decl_val != comp_val:
                    errors.append(
                        f"$.summary_metrics.{key}: declared {decl_val} != computed {comp_val}"
                    )
            else:
                tol = max(1e-3, abs(float(comp_val)) * 1e-3)
                if abs(float(decl_val) - float(comp_val)) > tol:
                    errors.append(
                        f"$.summary_metrics.{key}: declared {decl_val} != computed {comp_val}"
                    )

    return ValidationReport(
        valid=len(errors) == 0,
        submission_id=submission["submission_id"],
        model=model_info["display_name"],
        lab=lab_info["name"],
        verification_tier=protocol["verification_tier"],
        run_count=len(runs),
        continuation_count=valid_cont_count,
        computed_full_series_sha256=computed_sha,
        computed_metrics=computed_metrics,
        errors=errors,
        warnings=warnings,
    )


def validate_submission_file(
    submission_path: Path,
    schema_path: Path = DEFAULT_SCHEMA_PATH,
) -> ValidationReport:
    if not submission_path.is_file():
        return ValidationReport(
            valid=False,
            errors=[f"Submission file not found: {submission_path}"],
        )
    try:
        with open(submission_path, encoding="utf-8") as f:
            payload = json.load(f)
    except json.JSONDecodeError as exc:
        return ValidationReport(
            valid=False,
            errors=[f"Invalid JSON in {submission_path}: {exc}"],
        )
    if not isinstance(payload, dict):
        return ValidationReport(
            valid=False,
            errors=["Root submission JSON must be an object."],
        )
    return validate_submission(payload, schema_path=schema_path)


# ---------------------------------------------------------------------------
# CLI Entry Point
# ---------------------------------------------------------------------------
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="Build Open Eridu Civilization Benchmark v1.0 leaderboard or validate a lab submission."
    )
    ap.add_argument(
        "--corpus",
        type=Path,
        default=None,
        help="Path to corpus JSON (defaults to canonical 199-world corpus if present, else docs/eridu-v11-corpus.json).",
    )
    ap.add_argument(
        "--runs-dir",
        type=Path,
        default=DEFAULT_RUNS_DIR,
        help="Path to observer runs directory for accepted wake and token telemetry.",
    )
    ap.add_argument(
        "--out-json",
        type=Path,
        default=DEFAULT_OUT_JSON,
        help="Output path for leaderboard_v1.json.",
    )
    ap.add_argument(
        "--out-md",
        type=Path,
        default=DEFAULT_OUT_MD,
        help="Output path for LEADERBOARD.md.",
    )
    ap.add_argument(
        "--validate",
        type=Path,
        default=None,
        help="Validate a public lab submission JSON file against leaderboard_schema.json and protocol invariants.",
    )
    ap.add_argument(
        "--schema",
        type=Path,
        default=DEFAULT_SCHEMA_PATH,
        help="Path to leaderboard_schema.json.",
    )
    ap.add_argument(
        "--json",
        action="store_true",
        help="Print validation report as JSON (with --validate).",
    )
    args = ap.parse_args(argv)

    if args.validate is not None:
        report = validate_submission_file(args.validate, schema_path=args.schema)
        if args.json:
            print(json.dumps(report.to_dict(), indent=2))
        else:
            status = "PASS" if report.valid else "FAIL"
            print(f"[{status}] {args.validate}")
            if report.submission_id:
                print(
                    f"  submission={report.submission_id} model={report.model} "
                    f"lab={report.lab} tier={report.verification_tier} "
                    f"runs={report.run_count} continuations={report.continuation_count}"
                )
            if report.computed_full_series_sha256:
                print(f"  full_series_sha256={report.computed_full_series_sha256}")
            for w in report.warnings:
                print(f"  WARNING: {w}")
            for err in report.errors:
                print(f"  ERROR: {err}")
        return 0 if report.valid else 1

    data = build_leaderboard_data(corpus_path=args.corpus, runs_dir=args.runs_dir)
    md_text = render_leaderboard_markdown(data)

    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    args.out_md.parent.mkdir(parents=True, exist_ok=True)
    args.out_md.write_text(md_text, encoding="utf-8")

    counts = data["canonical_counts"]
    pf = data["pareto_frontiers"]
    print(
        f"Generated {args.out_json.name} and {args.out_md.name}: "
        f"{counts['total_worlds']} worlds ({counts['standard_worlds']} standard, "
        f"{counts['contrib_worlds']} contrib, {counts['total_continuations']} continuations), "
        f"{counts['model_count']} models, {counts['lab_count']} labs."
    )
    print(f"  Primary 3D Pareto frontier: {pf['primary_3d_models']}")
    print(f"  Efficiency 4D Pareto frontier: {pf['efficiency_4d_models']}")
    print(f"  Run-level 3D Pareto worlds: {[w['name'] for w in pf['run_3d_worlds']]}")
    print(f"  Reproducibility hash: {data['reproducibility_hash']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
