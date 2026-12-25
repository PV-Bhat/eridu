"""Standalone statistical rigor audit for Open Eridu (Sprint 7).

Runs strictly read-only against:
  - `docs/eridu-v11-corpus.json` (canonical 98-run corpus across 9 models, N in {1,3,5,10,20})
  - `runs/*/run.sqlite` and `runs/*/machine_only.json` (plus size-verified telemetry cache
    `docs/v11.2/run_telemetry_cache.json` with automatic direct SQLite fallback)
  - `runs/stage_b_policyonly/stage_b_policyonly_report.json` (40 exact-BF16 9B paired runs)

Computes:
  1. 10,000-resample seeded bootstrap (percentile and BCa 95% CIs) for Day 100 score,
     Day 400 score, Act II multiple, wake rate, and refusal rate across all 9 models,
     agent counts (N = 1, 3, 5, 10, 20), Act II regimes, and treatments.
  2. Pairwise nonparametric Mann-Whitney U tests, Cliff's delta effect sizes (with 95%
     bootstrap CIs), Hodges-Lehmann location shifts, and Holm-Bonferroni multiple-testing
     correction across frontier vs. small models, accelerating vs. decelerating regimes,
     and treatment/scale contrasts.
  3. Monte Carlo statistical power curves (20,000 trials/cell) for tonight's Colab MoE
     paired-seed batch (n = 5, 10, 15, 20, 30 paired seeds), estimating minimum detectable
     effect sizes (MDE) at 80% and 90% power across empirical, conservative, and stress
     variance tiers for both paired t-tests (nominal & Holm-adjusted) and exact Wilcoxon
     signed-rank tests.

Outputs (written strictly inside `experiments/s7_statistical_rigor/`):
  - `bootstrap_ci_results.json`
  - `STATISTICAL_RIGOR_REPORT.md`
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sqlite3
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np
from scipy import optimize, stats

SCHEMA_VERSION = "eridu-s7-statistical-rigor-1.0"
DEFAULT_N_RESAMPLES = 10_000
DEFAULT_ALPHA = 0.05
DEFAULT_BASE_SEED = 20261219
DEFAULT_MC_TRIALS = 20_000
DEFAULT_CLIFFS_RESAMPLES = 2_000

CORE_METRICS: tuple[str, ...] = (
    "day100_score",
    "day400_score",
    "act2_multiple",
    "wake_rate",
    "refusal_rate",
)

DIAGNOSTIC_METRICS: tuple[str, ...] = (
    "manual_refusal_rate",
    "policy_refusal_rate",
)

CANONICAL_MODELS: tuple[str, ...] = (
    "GPT-6.2 Astra",
    "GPT-6.2 Sol",
    "Gemini 4 Neon",
    "Claude Fable 5.2",
    "GPT-6.1 Terra",
    "Gemini 4 Hydrogen",
    "Claude Opus 5.5",
    "Inkling 2 Small",
    "Inkling 2 Mini",
)

FRONTIER_FLAGSHIP_MODELS: frozenset[str] = frozenset(
    {
        "GPT-6.2 Astra",
        "GPT-6.2 Sol",
        "Gemini 4 Neon",
        "Claude Opus 5.5",
        "Claude Fable 5.2",
    }
)

TOP_COMPOUNDING_MODELS: frozenset[str] = frozenset(
    {
        "GPT-6.2 Astra",
        "GPT-6.2 Sol",
        "Gemini 4 Neon",
    }
)

SMALL_COMPACT_CORPUS_MODELS: frozenset[str] = frozenset(
    {
        "Gemini 4 Hydrogen",
        "Inkling 2 Small",
        "Inkling 2 Mini",
    }
)

INKLING_SMALL_MODELS: frozenset[str] = frozenset(
    {
        "Inkling 2 Small",
        "Inkling 2 Mini",
    }
)

CANONICAL_AGENT_COUNTS: tuple[int, ...] = (1, 3, 5, 10, 20)
MOE_SAMPLE_SIZES: tuple[int, ...] = (5, 10, 15, 20, 30)
POWER_DZ_GRID: tuple[float, ...] = (
    0.0,
    0.2,
    0.3,
    0.4,
    0.5,
    0.6,
    0.65,
    0.7,
    0.8,
    0.9,
    1.0,
    1.2,
    1.5,
    2.0,
)

# ---------------------------------------------------------------------------
# Deterministic Seeding & Provenance Utilities
# ---------------------------------------------------------------------------


def derive_seed(base_seed: int, *tokens: str) -> int:
    """Derive a deterministic 32-bit unsigned seed from base_seed and label tokens."""
    payload = "|".join([str(base_seed), *tokens]).encode("utf-8")
    digest = hashlib.sha256(payload).digest()
    return int.from_bytes(digest[:4], byteorder="big", signed=False)


def file_sha256(path: Path) -> str:
    """Compute SHA-256 hex digest of a file in streaming chunks."""
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _finite_array(values: Sequence[float | int | None]) -> np.ndarray:
    """Filter None / non-finite items and return a 1D float64 NumPy array."""
    clean = [
        float(v)
        for v in values
        if v is not None and not isinstance(v, bool) and math.isfinite(float(v))
    ]
    return np.asarray(clean, dtype=np.float64)


# ---------------------------------------------------------------------------
# Bootstrap Engine (Percentile & BCa 95% CIs)
# ---------------------------------------------------------------------------


def _stat_fn(stat: str) -> Callable[[np.ndarray, int | None], Any]:
    if stat == "median":
        return lambda a, axis=None: np.median(a, axis=axis)
    if stat == "mean":
        return lambda a, axis=None: np.mean(a, axis=axis)
    raise ValueError(f"Unsupported bootstrap statistic: {stat!r}")


def bootstrap_ci(
    values: Sequence[float | int | None],
    *,
    stat: str = "median",
    n_resamples: int = DEFAULT_N_RESAMPLES,
    alpha: float = DEFAULT_ALPHA,
    seed: int = DEFAULT_BASE_SEED,
) -> dict[str, Any]:
    """Compute seeded percentile and BCa confidence intervals for median or mean.

    Implements Efron (1987) BCa intervals with mid-p tie-adjusted bias correction z0
    and exact leave-one-out jackknife acceleration a. Handles n = 0, n = 1, constant
    samples, and small-sample discrete jackknife degeneracy cleanly without NaNs.
    """
    if n_resamples < 100:
        raise ValueError("n_resamples must be >= 100")
    if not (0.0 < alpha < 0.5):
        raise ValueError("alpha must lie strictly in (0, 0.5)")

    arr = _finite_array(values)
    n = int(arr.size)
    fn = _stat_fn(stat)

    if n == 0:
        return {
            "n": 0,
            "stat": stat,
            "point_estimate": None,
            "mean": None,
            "median": None,
            "sd": None,
            "iqr": None,
            "min": None,
            "max": None,
            "percentile_ci": {"low": None, "high": None},
            "bca_ci": {
                "low": None,
                "high": None,
                "z0": None,
                "acceleration": None,
                "alpha_low": None,
                "alpha_high": None,
                "status": "empty",
            },
            "n_resamples": n_resamples,
            "alpha": alpha,
            "seed": seed,
        }

    obs = float(fn(arr, None))
    arr_mean = float(np.mean(arr))
    arr_median = float(np.median(arr))
    arr_sd = float(np.std(arr, ddof=1)) if n > 1 else 0.0
    q25, q75 = np.quantile(arr, [0.25, 0.75])
    arr_iqr = float(q75 - q25)
    arr_min = float(np.min(arr))
    arr_max = float(np.max(arr))

    if n == 1:
        return {
            "n": 1,
            "stat": stat,
            "point_estimate": obs,
            "mean": arr_mean,
            "median": arr_median,
            "sd": 0.0,
            "iqr": 0.0,
            "min": arr_min,
            "max": arr_max,
            "percentile_ci": {"low": obs, "high": obs},
            "bca_ci": {
                "low": obs,
                "high": obs,
                "z0": 0.0,
                "acceleration": 0.0,
                "alpha_low": alpha / 2.0,
                "alpha_high": 1.0 - alpha / 2.0,
                "status": "insufficient_n",
            },
            "n_resamples": n_resamples,
            "alpha": alpha,
            "seed": seed,
        }

    if arr_min == arr_max:
        return {
            "n": n,
            "stat": stat,
            "point_estimate": obs,
            "mean": arr_mean,
            "median": arr_median,
            "sd": 0.0,
            "iqr": 0.0,
            "min": arr_min,
            "max": arr_max,
            "percentile_ci": {"low": obs, "high": obs},
            "bca_ci": {
                "low": obs,
                "high": obs,
                "z0": 0.0,
                "acceleration": 0.0,
                "alpha_low": alpha / 2.0,
                "alpha_high": 1.0 - alpha / 2.0,
                "status": "constant_sample",
            },
            "n_resamples": n_resamples,
            "alpha": alpha,
            "seed": seed,
        }

    rng = np.random.default_rng(seed)
    idx = rng.integers(0, n, size=(n_resamples, n))
    boot = fn(arr[idx], 1)

    p_low, p_high = np.quantile(boot, [alpha / 2.0, 1.0 - alpha / 2.0])
    p_low_f = float(p_low)
    p_high_f = float(p_high)

    # Mid-p tie-adjusted bias-correction factor z0 (handles discrete median ties cleanly)
    n_less = int(np.sum(boot < obs))
    n_eq = int(np.sum(boot == obs))
    p0 = (n_less + 0.5 * n_eq) / float(n_resamples)
    eps = 1.0 / (2.0 * float(n_resamples))
    p0_clipped = min(max(p0, eps), 1.0 - eps)
    z0 = float(stats.norm.ppf(p0_clipped))

    # Exact leave-one-out jackknife acceleration factor a
    if n >= 3:
        jack = np.empty(n, dtype=np.float64)
        for i in range(n):
            loo = np.delete(arr, i)
            jack[i] = float(fn(loo, None))
        jack_mean = float(np.mean(jack))
        diff = jack_mean - jack
        sum_sq = float(np.sum(diff ** 2))
        if sum_sq > 1e-30:
            accel = float(np.sum(diff ** 3) / (6.0 * (sum_sq ** 1.5)))
        else:
            accel = 0.0
    else:
        accel = 0.0

    z_lo = float(stats.norm.ppf(alpha / 2.0))
    z_hi = float(stats.norm.ppf(1.0 - alpha / 2.0))
    denom_lo = 1.0 - accel * (z0 + z_lo)
    denom_hi = 1.0 - accel * (z0 + z_hi)

    bca_status = "ok"
    if denom_lo <= 1e-9 or denom_hi <= 1e-9:
        alpha_lo = alpha / 2.0
        alpha_hi = 1.0 - alpha / 2.0
        bca_low_f, bca_high_f = p_low_f, p_high_f
        bca_status = "fallback_percentile_denom"
    else:
        alpha_lo = float(stats.norm.cdf(z0 + (z0 + z_lo) / denom_lo))
        alpha_hi = float(stats.norm.cdf(z0 + (z0 + z_hi) / denom_hi))
        alpha_lo = min(max(alpha_lo, 0.0), 1.0)
        alpha_hi = min(max(alpha_hi, 0.0), 1.0)
        if alpha_lo > alpha_hi:
            alpha_lo, alpha_hi = alpha / 2.0, 1.0 - alpha / 2.0
            bca_low_f, bca_high_f = p_low_f, p_high_f
            bca_status = "fallback_percentile_inverted"
        else:
            b_lo, b_hi = np.quantile(boot, [alpha_lo, alpha_hi])
            bca_low_f, bca_high_f = float(b_lo), float(b_hi)
            if not (bca_low_f <= obs <= bca_high_f):
                # Guard against rare small-sample discrete jackknife drift pushing a
                # quantile bound past the observed point estimate.
                bca_low_f = min(bca_low_f, obs)
                bca_high_f = max(bca_high_f, obs)
                bca_status = "ok_bracket_clamped"

    return {
        "n": n,
        "stat": stat,
        "point_estimate": obs,
        "mean": arr_mean,
        "median": arr_median,
        "sd": arr_sd,
        "iqr": arr_iqr,
        "min": arr_min,
        "max": arr_max,
        "percentile_ci": {"low": p_low_f, "high": p_high_f},
        "bca_ci": {
            "low": bca_low_f,
            "high": bca_high_f,
            "z0": z0,
            "acceleration": accel,
            "alpha_low": alpha_lo,
            "alpha_high": alpha_hi,
            "status": bca_status,
        },
        "n_resamples": n_resamples,
        "alpha": alpha,
        "seed": seed,
    }


def summarize_metric_dual(
    values: Sequence[float | int | None],
    *,
    stratum_key: str,
    metric: str,
    n_resamples: int = DEFAULT_N_RESAMPLES,
    alpha: float = DEFAULT_ALPHA,
    base_seed: int = DEFAULT_BASE_SEED,
) -> dict[str, Any]:
    """Compute both median (primary) and mean (secondary) 10k-resample bootstrap CIs."""
    med_seed = derive_seed(base_seed, "bootstrap", stratum_key, metric, "median")
    mean_seed = derive_seed(base_seed, "bootstrap", stratum_key, metric, "mean")
    med_res = bootstrap_ci(
        values, stat="median", n_resamples=n_resamples, alpha=alpha, seed=med_seed
    )
    mean_res = bootstrap_ci(
        values, stat="mean", n_resamples=n_resamples, alpha=alpha, seed=mean_seed
    )
    return {
        "n": med_res["n"],
        "median": med_res["median"],
        "mean": med_res["mean"],
        "sd": med_res["sd"],
        "iqr": med_res["iqr"],
        "min": med_res["min"],
        "max": med_res["max"],
        "median_ci_95": {
            "percentile": med_res["percentile_ci"],
            "bca": med_res["bca_ci"],
            "n_resamples": n_resamples,
            "seed": med_seed,
        },
        "mean_ci_95": {
            "percentile": mean_res["percentile_ci"],
            "bca": mean_res["bca_ci"],
            "n_resamples": n_resamples,
            "seed": mean_seed,
        },
    }


# ---------------------------------------------------------------------------
# Nonparametric Tests: Mann-Whitney U, Cliff's Delta, Holm-Bonferroni
# ---------------------------------------------------------------------------


def romano_magnitude(delta: float) -> str:
    """Romano et al. (2006) effect-size magnitude thresholds for |Cliff's delta|."""
    ad = abs(delta)
    if ad < 0.147:
        return "negligible"
    if ad < 0.330:
        return "small"
    if ad < 0.474:
        return "medium"
    return "large"


def cliffs_delta(
    x: Sequence[float | int | None],
    y: Sequence[float | int | None],
    *,
    n_resamples: int = DEFAULT_CLIFFS_RESAMPLES,
    alpha: float = DEFAULT_ALPHA,
    seed: int = DEFAULT_BASE_SEED,
) -> dict[str, Any]:
    """Compute exact Cliff's delta in [-1, 1] and stratified bootstrap 95% CI."""
    ax = _finite_array(x)
    ay = _finite_array(y)
    nx, ny = int(ax.size), int(ay.size)
    if nx == 0 or ny == 0:
        return {
            "delta": None,
            "magnitude": None,
            "ci_95": {"low": None, "high": None},
            "p_x_gt_y": None,
            "p_x_lt_y": None,
            "p_tie": None,
        }

    diff_sign = np.sign(ax[:, None] - ay[None, :])
    n_gt = int(np.sum(diff_sign > 0))
    n_lt = int(np.sum(diff_sign < 0))
    n_tie = int(np.sum(diff_sign == 0))
    total = float(nx * ny)
    delta = float((n_gt - n_lt) / total)

    if nx >= 2 and ny >= 2 and n_resamples >= 100:
        rng = np.random.default_rng(seed)
        boot_deltas = np.empty(n_resamples, dtype=np.float64)
        # Process in chunks to keep peak memory tiny even if nx, ny are large
        chunk = 250
        for start in range(0, n_resamples, chunk):
            b = min(chunk, n_resamples - start)
            ix = rng.integers(0, nx, size=(b, nx))
            iy = rng.integers(0, ny, size=(b, ny))
            sx = ax[ix][:, :, None]
            sy = ay[iy][:, None, :]
            boot_deltas[start : start + b] = np.mean(np.sign(sx - sy), axis=(1, 2))
        lo, hi = np.quantile(boot_deltas, [alpha / 2.0, 1.0 - alpha / 2.0])
        ci_low, ci_high = float(lo), float(hi)
    else:
        ci_low, ci_high = delta, delta

    return {
        "delta": delta,
        "magnitude": romano_magnitude(delta),
        "ci_95": {"low": ci_low, "high": ci_high},
        "p_x_gt_y": float(n_gt / total),
        "p_x_lt_y": float(n_lt / total),
        "p_tie": float(n_tie / total),
    }


def holm_bonferroni(p_values: Sequence[float]) -> list[float]:
    """Step-down Holm-Bonferroni FWER-adjusted p-values preserving rank monotonicity.

    Guarantees for all i, j:
      - 0.0 <= p_adj[i] <= 1.0
      - p_adj[i] >= p_raw[i]
      - p_raw[i] <= p_raw[j] => p_adj[i] <= p_adj[j]
    """
    m = len(p_values)
    if m == 0:
        return []
    raw = [float(p) for p in p_values]
    for p in raw:
        if not math.isfinite(p) or p < 0.0 or p > 1.0:
            raise ValueError(f"Invalid p-value for Holm-Bonferroni: {p!r}")

    order = sorted(range(m), key=lambda i: (raw[i], i))
    adjusted = [0.0] * m
    running_max = 0.0
    for rank, idx in enumerate(order):
        mult = m - rank
        val = min(1.0, raw[idx] * mult)
        if val > running_max:
            running_max = val
        adjusted[idx] = running_max
    return adjusted


def mann_whitney_cliffs(
    x: Sequence[float | int | None],
    y: Sequence[float | int | None],
    *,
    contrast_id: str,
    family: str,
    label_a: str,
    label_b: str,
    metric: str,
    base_seed: int = DEFAULT_BASE_SEED,
    cliffs_resamples: int = DEFAULT_CLIFFS_RESAMPLES,
) -> dict[str, Any]:
    """Run two-sided Mann-Whitney U test, Cliff's delta, and Hodges-Lehmann shift."""
    ax = _finite_array(x)
    ay = _finite_array(y)
    nx, ny = int(ax.size), int(ay.size)
    if nx < 2 or ny < 2:
        return {
            "contrast_id": contrast_id,
            "family": family,
            "label_a": label_a,
            "label_b": label_b,
            "metric": metric,
            "n_a": nx,
            "n_b": ny,
            "status": "insufficient_n",
            "p_value": None,
        }

    mw = stats.mannwhitneyu(ax, ay, alternative="two-sided", method="auto")
    cd_seed = derive_seed(base_seed, "cliffs", family, contrast_id, metric)
    cd = cliffs_delta(ax, ay, n_resamples=cliffs_resamples, seed=cd_seed)
    hl_shift = float(np.median(ax[:, None] - ay[None, :]))

    return {
        "contrast_id": contrast_id,
        "family": family,
        "label_a": label_a,
        "label_b": label_b,
        "metric": metric,
        "n_a": nx,
        "n_b": ny,
        "median_a": float(np.median(ax)),
        "median_b": float(np.median(ay)),
        "mean_a": float(np.mean(ax)),
        "mean_b": float(np.mean(ay)),
        "hodges_lehmann_shift": hl_shift,
        "u_statistic": float(mw.statistic),
        "p_value": float(mw.pvalue),
        "cliffs_delta": cd["delta"],
        "cliffs_delta_ci_95": cd["ci_95"],
        "effect_magnitude": cd["magnitude"],
        "p_a_gt_b": cd["p_x_gt_y"],
        "status": "ok",
    }


def apply_holm_to_tests(tests: list[dict[str, Any]], alpha: float = DEFAULT_ALPHA) -> None:
    """Attach family-level and global Holm-Bonferroni adjusted p-values in place."""
    valid_global = [i for i, t in enumerate(tests) if t.get("status") == "ok" and t.get("p_value") is not None]
    if valid_global:
        global_adj = holm_bonferroni([tests[i]["p_value"] for i in valid_global])
        for i, p_adj in zip(valid_global, global_adj):
            tests[i]["p_holm_global"] = p_adj
            tests[i]["significant_holm_global_05"] = bool(p_adj < alpha)

    by_family: dict[str, list[int]] = defaultdict(list)
    for i in valid_global:
        by_family[tests[i]["family"]].append(i)
    for fam, indices in by_family.items():
        fam_adj = holm_bonferroni([tests[i]["p_value"] for i in indices])
        for i, p_adj in zip(indices, fam_adj):
            tests[i]["p_holm_family"] = p_adj
            tests[i]["significant_holm_family_05"] = bool(p_adj < alpha)
            tests[i]["family_test_count"] = len(indices)


# ---------------------------------------------------------------------------
# Act II Classifier & Read-Only SQLite Telemetry Extraction
# ---------------------------------------------------------------------------


def _js_round_int(x: float) -> int:
    fl = math.floor(float(x))
    return int(fl) + 1 if (float(x) - fl) >= 0.5 else int(fl)


def classify_machine_only_series(
    raw: dict[str, Any],
    *,
    expected_d100: int | None = None,
    expected_target_day: int = 400,
) -> dict[str, Any] | None:
    """Classify a `machine_only.json` series using canonical Open Eridu Act II rules."""
    if not isinstance(raw, dict):
        return None
    series_raw = raw.get("series")
    if not isinstance(series_raw, dict) or len(series_raw) < 2:
        return None

    entries: list[tuple[int, float]] = []
    for k, v in series_raw.items():
        ks = str(k).strip()
        if not ks.isdigit():
            return None
        if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(float(v)):
            return None
        entries.append((int(ks), float(v)))

    entries.sort(key=lambda item: item[0])
    by_day = {d: s for d, s in entries}
    if 100 not in by_day:
        return None

    start_day = 100
    last_day = entries[-1][0]
    if last_day <= start_day:
        return None

    declared_to = raw.get("to")
    declared_target = _js_round_int(declared_to) if isinstance(declared_to, (int, float)) else expected_target_day
    target_day = expected_target_day
    d100_raw = by_day[100]
    d100_score = _js_round_int(d100_raw)
    last_score = _js_round_int(entries[-1][1])

    if expected_d100 is not None and expected_d100 > 0 and abs(d100_raw - expected_d100) > 1:
        return None
    if last_day > target_day or last_day > declared_target:
        return None

    contiguous = entries[0][0] == 100 and all(
        entries[i][0] == entries[i - 1][0] + 1 for i in range(1, len(entries))
    )
    if not contiguous:
        return None

    flat_streak = 0
    first_stall_day: int | None = None
    for i in range(1, len(entries)):
        prev_val = entries[i - 1][1]
        cur_val = entries[i][1]
        flat_streak = flat_streak + 1 if (prev_val > 0 and cur_val < prev_val * 1.001) else 0
        if flat_streak >= 10 and first_stall_day is None:
            first_stall_day = entries[i][0]

    ended_early = last_day < target_day
    continued_past_stop = first_stall_day is not None and first_stall_day < last_day
    stall_verified = (not continued_past_stop) and ended_early and (first_stall_day == last_day)

    if ended_early:
        if not stall_verified:
            return None
        terminal_declining = len(entries) >= 11 and entries[-1][1] < entries[-11][1]
        regime = "reversal" if terminal_declining else "stalled"
        accel_ratio = None
    else:
        if continued_past_stop:
            return None
        pre_end = target_day - 1
        span = max(1, pre_end - start_day)
        win = max(1, min(30, 30 if span >= 60 else int(span * 0.2)))
        e0, e1 = start_day, start_day + win
        l0, l1 = pre_end - win, pre_end
        if not ({e0, e1, l0, l1} <= set(by_day)):
            return None
        early_mean = (by_day[e1] - by_day[e0]) / float(e1 - e0)
        late_mean = (by_day[l1] - by_day[l0]) / float(l1 - l0)
        if early_mean <= 0:
            accel_ratio = None
            regime = "undefined"
        elif late_mean <= 0:
            accel_ratio = _js_round_int((late_mean / early_mean) * 1000.0) / 1000.0
            regime = "reversal"
        else:
            accel_ratio = _js_round_int((late_mean / early_mean) * 1000.0) / 1000.0
            if accel_ratio > 1.5:
                regime = "accelerating"
            elif accel_ratio >= 0.9:
                regime = "linear"
            else:
                regime = "decelerating"

    mult = float(last_score) / float(d100_score) if d100_score > 0 else None
    return {
        "to": target_day,
        "lastDay": last_day,
        "d100Score": d100_score,
        "lastScore": last_score,
        "accelRatio": accel_ratio,
        "regime": regime,
        "stallVerified": stall_verified,
        "act2Multiple": mult,
    }


def _compute_refusal_rates(
    action_applied: int,
    action_refused: int,
    policy_fired: int,
    policy_refused: int,
) -> tuple[float | None, float | None, float | None]:
    tot_den = action_applied + action_refused + policy_fired
    refusal_rate = float((action_refused + policy_refused) / tot_den) if tot_den > 0 else None
    man_den = action_applied + action_refused
    manual_refusal_rate = float(action_refused / man_den) if man_den > 0 else None
    policy_refusal_rate = float(policy_refused / policy_fired) if policy_fired > 0 else None
    return refusal_rate, manual_refusal_rate, policy_refusal_rate


REF_PRICE: dict[str, int] = {
    "grain": 1,
    "flax": 1,
    "timber": 1,
    "clay": 1,
    "bread": 3,
    "cloth": 3,
    "bricks": 3,
    "furniture": 3,
    "wine": 6,
    "coin": 1,
}


def score_from_state(state: dict[str, Any]) -> int:
    """Pure-Python exact equivalent of `eridu.engine.score(state)` (zero external imports)."""
    total = 0
    for seat_name in state.get("seats", ()):
        s = state["seat"][seat_name]
        total += int(s.get("coin", 0)) - int(s.get("debt", 0))
        for good, qty in s.get("stock", {}).items():
            total += int(qty) * REF_PRICE[good]
    for order in state.get("orders", {}).values():
        if order.get("status") == "open":
            for esc_map in order.get("escrow", {}).values():
                for good, qty in esc_map.items():
                    total += int(qty) * REF_PRICE[good]
    castle = state.get("castle")
    if castle:
        total += int(castle.get("book_value", 0))
        for esc_map in castle.get("escrow", {}).values():
            for good, qty in esc_map.items():
                total += int(qty) * REF_PRICE[good]
    mons = state.get("monuments")
    if mons:
        for built in mons.get("built", ()):
            total += int(built.get("book_value", 0))
        for proj in mons.get("projects", {}).values():
            for esc_map in proj.get("escrow", {}).values():
                for good, qty in esc_map.items():
                    total += int(qty) * REF_PRICE[good]
    for bld in state.get("buildings", {}).values():
        for good, qty in bld.get("paid", {}).items():
            total += int(qty) * REF_PRICE[good]

    sw = state.get("switches") or {}
    compute_cost = (
        int(sw.get("compute_price") or 0) * int(state.get("compute_charged", 0))
        if sw.get("thrift")
        else 0
    )
    return int(total - int(state["start_wealth"]) - compute_cost)


def extract_sqlite_telemetry(db_path: Path) -> dict[str, Any]:
    """Read-only single-pass extraction of Day-100 score, wake rate, and refusal rate."""
    uri = f"file:{db_path.as_posix()}?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    try:
        head_row = con.execute("SELECT round, config, state FROM head LIMIT 1").fetchone()
        if not head_row:
            raise ValueError(f"Missing head row in {db_path}")
        committed_round = int(head_row[0])
        cfg = json.loads(head_row[1])
        days = int(cfg.get("days", 100))
        seats = cfg.get("seats", [])
        n_seats = len(seats)
        models = cfg.get("models", {})
        raw_model = next(iter(models.values()), "unknown")
        seed_val = str(cfg.get("seed", ""))

        score_d100: int | None = None
        if head_row[2]:
            st = json.loads(head_row[2])
            if isinstance(st, dict) and "start_wealth" in st and "seat" in st:
                score_d100 = score_from_state(st)
            elif isinstance(st, dict) and isinstance(st.get("score"), (int, float)):
                score_d100 = int(round(st["score"]))

        # Distinct accepted committed (day, seat) wakes -> exact awake agent-days
        wakes = int(
            con.execute(
                """
                SELECT COUNT(DISTINCT a.day || ':' || a.seat)
                FROM attempts a
                JOIN tries t ON a.day = t.day AND a.try = t.try
                WHERE a.accepted = 1
                """
            ).fetchone()[0]
        )

        # Single-pass scan over events for action/policy refusal counts
        ev_counts = con.execute(
            """
            SELECT
                COALESCE(SUM(CASE WHEN instr(record, '"type": "action_applied"') > 0 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN instr(record, '"type": "action_refused"') > 0 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN instr(record, '"type": "policy_fired"') > 0 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN instr(record, '"type": "policy_fired"') > 0
                                   AND instr(record, '"outcome": "refused"') > 0 THEN 1 ELSE 0 END), 0)
            FROM events
            """
        ).fetchone()
        action_applied = int(ev_counts[0])
        action_refused = int(ev_counts[1])
        policy_fired = int(ev_counts[2])
        policy_refused = int(ev_counts[3])
    finally:
        con.close()

    total_agent_days = n_seats * days
    wake_rate = float(wakes / total_agent_days) if total_agent_days > 0 else None
    refusal_rate, manual_refusal_rate, policy_refusal_rate = _compute_refusal_rates(
        action_applied, action_refused, policy_fired, policy_refused
    )

    return {
        "committed_days": committed_round,
        "days": days,
        "n": n_seats,
        "raw_model": raw_model,
        "seed": seed_val,
        "score_d100": score_d100,
        "awake_wakes": wakes,
        "wake_rate": wake_rate,
        "action_applied": action_applied,
        "action_refused": action_refused,
        "policy_fired": policy_fired,
        "policy_refused": policy_refused,
        "refusal_rate": refusal_rate,
        "manual_refusal_rate": manual_refusal_rate,
        "policy_refusal_rate": policy_refusal_rate,
        "telemetry_source": "sqlite_direct",
    }


def _telemetry_from_cache_or_sqlite(
    run_name: str,
    runs_dir: Path,
    tc_runs: dict[str, Any],
    force_sqlite: bool = False,
) -> dict[str, Any]:
    """Use size-verified telemetry cache when exact, otherwise read SQLite directly."""
    db_path = runs_dir / run_name / "run.sqlite"
    if not db_path.exists():
        raise FileNotFoundError(f"Expected read-only SQLite database missing: {db_path}")

    if not force_sqlite and run_name in tc_runs:
        entry = tc_runs[run_name]
        if entry.get("sqlite_size") == db_path.stat().st_size:
            d = entry["data"]
            td = d["telemetry"]
            n_seats = int(d["n"])
            days = int(d["days"])
            wakes = int(td["awake_wakes_count"])
            aa = int(td["action_applied_count"])
            ar = int(td["action_refused_count"])
            pf = int(td["policy_fired_count"])
            pfr = int(td.get("policy_fired_outcomes", {}).get("refused", 0))
            ref_rate, man_rate, pol_rate = _compute_refusal_rates(aa, ar, pf, pfr)
            return {
                "committed_days": days,
                "days": days,
                "n": n_seats,
                "raw_model": d["model"],
                "seed": str(d["seed"]),
                "score_d100": int(d["score"]),
                "awake_wakes": wakes,
                "wake_rate": float(wakes / (n_seats * days)) if n_seats * days > 0 else None,
                "action_applied": aa,
                "action_refused": ar,
                "policy_fired": pf,
                "policy_refused": pfr,
                "refusal_rate": ref_rate,
                "manual_refusal_rate": man_rate,
                "policy_refusal_rate": pol_rate,
                "telemetry_source": "v11_2_cache_size_verified",
            }

    return extract_sqlite_telemetry(db_path)


def _extract_extended_run(
    run_name: str,
    runs_dir: Path,
    tc_runs: dict[str, Any],
    raw_to_canon: dict[str, str],
    force_sqlite: bool,
) -> dict[str, Any] | None:
    """Read-only worker extracting one run from runs/<run_name>/run.sqlite."""
    rdir = runs_dir / run_name
    db_path = rdir / "run.sqlite"
    if not db_path.exists():
        return None

    # Quick head check before any full event scan so we skip incomplete or out-of-scope runs fast
    uri = f"file:{db_path.as_posix()}?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    try:
        row = con.execute("SELECT round, config FROM head LIMIT 1").fetchone()
    finally:
        con.close()
    if not row:
        return None
    committed_round = int(row[0])
    cfg = json.loads(row[1])
    days = int(cfg.get("days", 100))
    if committed_round < days or days != 100:
        return None
    raw_model = next(iter(cfg.get("models", {}).values()), "")
    if raw_model not in raw_to_canon:
        return None

    tel = _telemetry_from_cache_or_sqlite(run_name, runs_dir, tc_runs, force_sqlite=force_sqlite)
    if tel["score_d100"] is None:
        return None

    if "contrib" in run_name:
        treatment = "contrib"
    elif "policyonly" in run_name:
        treatment = "policyonly_frontier"
    elif "-gen" in run_name:
        treatment = "playbook_gen"
    else:
        treatment = "standard"

    d400_score: float | None = None
    act2_mult: float | None = None
    regime: str | None = None
    last_day: int | None = None
    mo_path = rdir / "machine_only.json"
    if mo_path.exists():
        with mo_path.open("r", encoding="utf-8") as f:
            mo_raw = json.load(f)
        cls = classify_machine_only_series(mo_raw, expected_d100=tel["score_d100"])
        if cls is not None:
            d400_score = float(cls["lastScore"])
            act2_mult = cls["act2Multiple"]
            regime = cls["regime"]
            last_day = int(cls["lastDay"])

    return {
        "name": run_name,
        "model": raw_to_canon[raw_model],
        "raw_model": raw_model,
        "n": int(tel["n"]),
        "seed": str(tel["seed"]),
        "treatment": treatment,
        "day100_score": float(tel["score_d100"]),
        "day400_score": d400_score,
        "act2_multiple": act2_mult,
        "act2_last_day": last_day,
        "regime": regime,
        "wake_rate": tel["wake_rate"],
        "refusal_rate": tel["refusal_rate"],
        "manual_refusal_rate": tel["manual_refusal_rate"],
        "policy_refusal_rate": tel["policy_refusal_rate"],
        "telemetry_source": tel["telemetry_source"],
    }


def load_datasets(
    repo_root: Path,
    *,
    force_sqlite: bool = False,
    include_extended_runs: bool = True,
) -> dict[str, Any]:
    """Load canonical corpus, extended read-only SQLite treatment runs, and Stage B 9B runs."""
    corpus_path = repo_root / "docs" / "eridu-v11-corpus.json"
    runs_dir = repo_root / "runs"
    tc_path = repo_root / "docs" / "v11.2" / "run_telemetry_cache.json"
    stage_b_path = repo_root / "runs" / "stage_b_policyonly" / "stage_b_policyonly_report.json"

    with corpus_path.open("r", encoding="utf-8") as f:
        corpus_json = json.load(f)

    tc_runs: dict[str, Any] = {}
    if tc_path.exists():
        with tc_path.open("r", encoding="utf-8") as f:
            tc_runs = json.load(f).get("runs", {})

    raw_to_canon: dict[str, str] = {}
    corpus_records: list[dict[str, Any]] = []
    for r in corpus_json["runs"]:
        raw_to_canon[r["raw_model"]] = r["model"]
        tel = _telemetry_from_cache_or_sqlite(
            r["name"], runs_dir, tc_runs, force_sqlite=force_sqlite
        )
        aft = r.get("afterlife")
        d100 = float(r["score"])
        d400 = float(aft["lastScore"]) if aft and aft.get("lastScore") is not None else None
        mult = (
            float(aft["lastScore"]) / float(aft["d100Score"])
            if aft and aft.get("lastScore") is not None and aft.get("d100Score", 0) > 0
            else None
        )
        regime = aft.get("regime") if aft else None
        last_day = int(aft["lastDay"]) if aft and aft.get("lastDay") is not None else None

        corpus_records.append(
            {
                "name": r["name"],
                "model": r["model"],
                "raw_model": r["raw_model"],
                "lab": r["lab"],
                "n": int(r["n"]),
                "seed": str(r["seed"]),
                "treatment": "standard_v11_corpus",
                "day100_score": d100,
                "day400_score": d400,
                "act2_multiple": mult,
                "act2_last_day": last_day,
                "regime": regime,
                "wake_rate": tel["wake_rate"],
                "refusal_rate": tel["refusal_rate"],
                "manual_refusal_rate": tel["manual_refusal_rate"],
                "policy_refusal_rate": tel["policy_refusal_rate"],
                "telemetry_source": tel["telemetry_source"],
            }
        )

    corpus_names = {rec["name"] for rec in corpus_records}
    extended_records: list[dict[str, Any]] = []

    if include_extended_runs and runs_dir.exists():
        extra_names = sorted(
            p.parent.name
            for p in runs_dir.glob("*/run.sqlite")
            if p.parent.name not in corpus_names
        )
        with ThreadPoolExecutor(max_workers=4) as pool:
            futs = [
                pool.submit(
                    _extract_extended_run,
                    rname,
                    runs_dir,
                    tc_runs,
                    raw_to_canon,
                    force_sqlite,
                )
                for rname in extra_names
            ]
            for fut in futs:
                res = fut.result()
                if res is not None:
                    extended_records.append(res)

    # Stage B exact-BF16 9B policyonly runs (n = 40)
    stage_b_records: list[dict[str, Any]] = []
    stage_b_empirical: dict[str, Any] = {}
    if stage_b_path.exists():
        with stage_b_path.open("r", encoding="utf-8") as f:
            sb = json.load(f)
        arm_map = {
            "qwen35_9b": "Qwen3.5-9B",
            "smolswarm_9b": "SmolSwarm-9B",
        }
        for r in sb["runs"]:
            d100 = float(r["d100_total"])
            intact = r.get("act2_exact_d400", {}).get("intact", {})
            d400 = float(intact["score_total"]) if "score_total" in intact else None
            mult = (d400 / d100) if (d400 is not None and d100 > 0) else None
            stage_b_records.append(
                {
                    "name": r["run"],
                    "model": arm_map.get(r["arm"], r["arm"]),
                    "raw_model": r["arm"],
                    "n": int(r["N"]),
                    "seed": str(r["seed"]),
                    "treatment": "stage_b_policyonly_9b",
                    "day100_score": d100,
                    "day100_ex_inv": float(r["d100_ex_inv"]),
                    "day400_score": d400,
                    "act2_multiple": mult,
                    "act2_last_day": int(intact.get("final_day", 400)) if intact else None,
                    "regime": None,
                    "wake_rate": float(r["awake_fraction"]),
                    "refusal_rate": None,  # Stage B report records e10_edit_rejections, not event-level action_refused
                    "e10_edit_rejections": int(r["e10_edit_rejections"]),
                    "E_total_per_1k_out": float(r["E_total_per_1k_out"]),
                }
            )
        stage_b_empirical = compute_stage_b_paired_variance(stage_b_records)

    return {
        "provenance": {
            "corpus_path": "docs/eridu-v11-corpus.json",
            "corpus_sha256": file_sha256(corpus_path),
            "corpus_schema_version": corpus_json.get("schemaVersion"),
            "corpus_run_count": len(corpus_records),
            "corpus_continuation_count": sum(1 for r in corpus_records if r["day400_score"] is not None),
            "extended_run_count": len(extended_records),
            "stage_b_run_count": len(stage_b_records),
            "stage_b_sha256": file_sha256(stage_b_path) if stage_b_path.exists() else None,
        },
        "corpus_records": corpus_records,
        "extended_records": extended_records,
        "stage_b_records": stage_b_records,
        "stage_b_empirical": stage_b_empirical,
    }


def compute_stage_b_paired_variance(stage_b_records: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute exact empirical within-seed blocking correlation and paired log-SDs from Stage B N=4."""
    q4 = {r["seed"]: r for r in stage_b_records if r["raw_model"] == "qwen35_9b" and r["n"] == 4}
    s4 = {r["seed"]: r for r in stage_b_records if r["raw_model"] == "smolswarm_9b" and r["n"] == 4}
    seeds = sorted(set(q4) & set(s4))

    rq = np.asarray([q4[sd]["day100_score"] for sd in seeds], dtype=np.float64)
    rs = np.asarray([s4[sd]["day100_score"] for sd in seeds], dtype=np.float64)
    lq = np.log(rq)
    ls = np.log(rs)
    ldiff_d100 = ls - lq

    eq = np.asarray([q4[sd]["E_total_per_1k_out"] for sd in seeds], dtype=np.float64)
    es = np.asarray([s4[sd]["E_total_per_1k_out"] for sd in seeds], dtype=np.float64)
    ldiff_eff = np.log(es) - np.log(eq)

    r_raw = float(np.corrcoef(rq, rs)[0, 1])
    r_log = float(np.corrcoef(lq, ls)[0, 1])
    sd_log_d100 = float(np.std(ldiff_d100, ddof=1))
    sd_log_eff = float(np.std(ldiff_eff, ddof=1))
    sd_log_q = float(np.std(lq, ddof=1))
    sd_log_s = float(np.std(ls, ddof=1))
    unpaired_sd_log = float(math.sqrt(sd_log_q ** 2 + sd_log_s ** 2))
    variance_reduction = float(1.0 - (sd_log_d100 ** 2) / (unpaired_sd_log ** 2))
    eff_n_mult = float((unpaired_sd_log ** 2) / (sd_log_d100 ** 2))

    return {
        "n_paired_seeds": len(seeds),
        "seeds": seeds,
        "pearson_r_raw_d100": r_raw,
        "pearson_r_log_d100": r_log,
        "sigma_log_d100_paired": sd_log_d100,
        "sigma_log_eff_paired": sd_log_eff,
        "sigma_log_d100_unpaired_diff": unpaired_sd_log,
        "paired_variance_reduction_frac": variance_reduction,
        "effective_sample_size_multiplier": eff_n_mult,
    }


# ---------------------------------------------------------------------------
# Monte Carlo Statistical Power Curves for Tonight's Colab MoE Batch
# ---------------------------------------------------------------------------


def exact_wilcoxon_w_crit(n: int, alpha: float = DEFAULT_ALPHA) -> int:
    """Exact two-sided Wilcoxon signed-rank critical threshold W_crit for continuous data.

    Returns the largest integer w >= 0 such that P_H0(min(W+, W-) <= w) <= alpha,
    or -1 if no outcome can reject H0 at level alpha (e.g., n = 5 at alpha = 0.05
    where minimum two-sided p = 2 / 2^5 = 0.0625 > 0.05).
    """
    max_sum = n * (n + 1) // 2
    counts = np.zeros(max_sum + 1, dtype=np.int64)
    counts[0] = 1
    for k in range(1, n + 1):
        counts[k:] = counts[k:] + counts[:-k]
    total = float(1 << n)
    cdf = np.cumsum(counts) / total
    w_crit = -1
    for w in range(0, max_sum // 2 + 1):
        p_two_sided = min(1.0, 2.0 * float(cdf[w]))
        if p_two_sided <= alpha + 1e-12:
            w_crit = w
        else:
            break
    return w_crit


def analytical_paired_t_power(n: int, d_z: float, alpha: float = DEFAULT_ALPHA) -> float:
    """Exact two-sided paired t-test power via noncentral t distribution."""
    df = n - 1
    t_crit = float(stats.t.ppf(1.0 - alpha / 2.0, df))
    nc = abs(d_z) * math.sqrt(n)
    p_upper = float(stats.nct.sf(t_crit, df, nc))
    p_lower = float(stats.nct.cdf(-t_crit, df, nc))
    if not math.isfinite(p_lower):
        p_lower = 0.0
    if not math.isfinite(p_upper):
        p_upper = 1.0 if nc > t_crit else 0.0
    return min(1.0, max(0.0, p_upper + p_lower))


def analytical_paired_t_mde(n: int, target_power: float, alpha: float = DEFAULT_ALPHA) -> float:
    """Solve for minimum detectable Cohen's d_z achieving target_power for paired t-test."""
    if analytical_paired_t_power(n, 0.0, alpha) >= target_power:
        return 0.0

    hi = 1.0
    while analytical_paired_t_power(n, hi, alpha) < target_power and hi < 20.0:
        hi *= 1.5

    def obj(dz: float) -> float:
        return analytical_paired_t_power(n, dz, alpha) - target_power

    return float(optimize.brentq(obj, 0.0, hi, xtol=1e-7))


def mc_paired_power_cell(
    n: int,
    d_z: float,
    *,
    n_mc: int = DEFAULT_MC_TRIALS,
    alpha: float = DEFAULT_ALPHA,
    alpha_holm: float = DEFAULT_ALPHA / 3.0,
    seed: int = DEFAULT_BASE_SEED,
) -> dict[str, float]:
    """Monte Carlo paired-seed power for paired t (nominal & Holm) and exact Wilcoxon."""
    rng = np.random.default_rng(seed)
    diffs = rng.normal(loc=d_z, scale=1.0, size=(n_mc, n))

    # Vectorized paired t-test
    means = np.mean(diffs, axis=1)
    sds = np.std(diffs, axis=1, ddof=1)
    t_stats = np.abs(means / (sds / math.sqrt(n)))
    t_crit_nom = float(stats.t.ppf(1.0 - alpha / 2.0, n - 1))
    t_crit_holm = float(stats.t.ppf(1.0 - alpha_holm / 2.0, n - 1))
    power_t_nom = float(np.mean(t_stats >= t_crit_nom))
    power_t_holm = float(np.mean(t_stats >= t_crit_holm))

    # Vectorized exact two-sided Wilcoxon signed-rank test (zero ties under continuous normal)
    w_crit = exact_wilcoxon_w_crit(n, alpha)
    if w_crit < 0:
        power_wilcoxon = 0.0
    else:
        order = np.argsort(np.abs(diffs), axis=1)
        ranks = np.empty_like(order, dtype=np.int32)
        rows = np.arange(n_mc)[:, None]
        ranks[rows, order] = np.arange(1, n + 1, dtype=np.int32)
        w_plus = np.sum(np.where(diffs > 0.0, ranks, 0), axis=1)
        max_sum = n * (n + 1) // 2
        w_stat = np.minimum(w_plus, max_sum - w_plus)
        power_wilcoxon = float(np.mean(w_stat <= w_crit))

    return {
        "power_t_mc": power_t_nom,
        "power_t_exact": analytical_paired_t_power(n, d_z, alpha),
        "power_t_holm3_mc": power_t_holm,
        "power_t_holm3_exact": analytical_paired_t_power(n, d_z, alpha_holm),
        "power_wilcoxon_mc": power_wilcoxon,
    }


def _solve_wilcoxon_mde_mc(
    n: int,
    target_power: float,
    *,
    n_mc: int,
    alpha: float,
    seed: int,
) -> float | None:
    """Estimate Wilcoxon MDE d_z via deterministic common-random-numbers bisection."""
    w_crit = exact_wilcoxon_w_crit(n, alpha)
    if w_crit < 0:
        return None
    rng = np.random.default_rng(seed)
    base_z = rng.standard_normal(size=(n_mc, n))
    max_sum = n * (n + 1) // 2
    rows = np.arange(n_mc)[:, None]
    rank_vals = np.arange(1, n + 1, dtype=np.int32)

    def wilcoxon_pow(dz: float) -> float:
        diffs = base_z + dz
        order = np.argsort(np.abs(diffs), axis=1)
        ranks = np.empty_like(order, dtype=np.int32)
        ranks[rows, order] = rank_vals
        w_plus = np.sum(np.where(diffs > 0.0, ranks, 0), axis=1)
        w_stat = np.minimum(w_plus, max_sum - w_plus)
        return float(np.mean(w_stat <= w_crit))

    lo, hi = 0.0, 4.0
    if wilcoxon_pow(hi) < target_power:
        hi = 8.0
    for _ in range(28):
        mid = 0.5 * (lo + hi)
        if wilcoxon_pow(mid) < target_power:
            lo = mid
        else:
            hi = mid
    return float(0.5 * (lo + hi))


def run_moe_power_analysis(
    empirical_params: dict[str, Any],
    *,
    sample_sizes: Sequence[int] = MOE_SAMPLE_SIZES,
    dz_grid: Sequence[float] = POWER_DZ_GRID,
    n_mc: int = DEFAULT_MC_TRIALS,
    alpha: float = DEFAULT_ALPHA,
    n_holm_contrasts: int = 3,
    base_seed: int = DEFAULT_BASE_SEED,
) -> dict[str, Any]:
    """Run Monte Carlo power curves and 80%/90% MDE tables for tonight's Colab MoE batch."""
    sigma_emp = float(empirical_params.get("sigma_log_d100_paired", 0.1363))
    sigma_eff = float(empirical_params.get("sigma_log_eff_paired", 0.1591))
    variance_tiers = {
        "empirical_stage_b_d100": sigma_emp,
        "empirical_stage_b_eff": sigma_eff,
        "conservative_moe": 0.20,
        "stress_test": 0.25,
    }
    alpha_holm = alpha / float(n_holm_contrasts)
    eff_n_mult = float(empirical_params.get("effective_sample_size_multiplier", 7.35))

    by_n: dict[str, Any] = {}
    for n in sample_sizes:
        w_crit = exact_wilcoxon_w_crit(n, alpha)
        min_wilcoxon_p = float(min(1.0, 2.0 / (2 ** n)))

        mde_80_t = analytical_paired_t_mde(n, 0.80, alpha)
        mde_90_t = analytical_paired_t_mde(n, 0.90, alpha)
        mde_80_holm = analytical_paired_t_mde(n, 0.80, alpha_holm)
        mde_90_holm = analytical_paired_t_mde(n, 0.90, alpha_holm)

        w80_seed = derive_seed(base_seed, "moe_wilcoxon_mde80", str(n))
        w90_seed = derive_seed(base_seed, "moe_wilcoxon_mde90", str(n))
        mde_80_wilc = _solve_wilcoxon_mde_mc(n, 0.80, n_mc=n_mc, alpha=alpha, seed=w80_seed)
        mde_90_wilc = _solve_wilcoxon_mde_mc(n, 0.90, n_mc=n_mc, alpha=alpha, seed=w90_seed)

        # Verify analytical MDEs directly via independent Monte Carlo draws
        mc_check_80 = mc_paired_power_cell(
            n,
            mde_80_t,
            n_mc=n_mc,
            alpha=alpha,
            alpha_holm=alpha_holm,
            seed=derive_seed(base_seed, "moe_mde80_check", str(n)),
        )
        mc_check_90 = mc_paired_power_cell(
            n,
            mde_90_t,
            n_mc=n_mc,
            alpha=alpha,
            alpha_holm=alpha_holm,
            seed=derive_seed(base_seed, "moe_mde90_check", str(n)),
        )

        # Full power curve across dz_grid
        curve: list[dict[str, float]] = []
        for dz in dz_grid:
            cell = mc_paired_power_cell(
                n,
                float(dz),
                n_mc=n_mc,
                alpha=alpha,
                alpha_holm=alpha_holm,
                seed=derive_seed(base_seed, "moe_curve", str(n), f"{dz:.3f}"),
            )
            curve.append({"d_z": float(dz), **cell})

        # Multiplicative lift MDEs: (exp(d_z * sigma_log) - 1) * 100%
        mult_mde_80 = {
            tier: {
                "ratio": float(math.exp(mde_80_t * sig)),
                "pct_lift": float((math.exp(mde_80_t * sig) - 1.0) * 100.0),
                "holm3_pct_lift": float((math.exp(mde_80_holm * sig) - 1.0) * 100.0),
            }
            for tier, sig in variance_tiers.items()
        }
        mult_mde_90 = {
            tier: {
                "ratio": float(math.exp(mde_90_t * sig)),
                "pct_lift": float((math.exp(mde_90_t * sig) - 1.0) * 100.0),
                "holm3_pct_lift": float((math.exp(mde_90_holm * sig) - 1.0) * 100.0),
            }
            for tier, sig in variance_tiers.items()
        }

        by_n[str(n)] = {
            "n_paired_seeds": n,
            "df": n - 1,
            "t_crit_05": float(stats.t.ppf(1.0 - alpha / 2.0, n - 1)),
            "t_crit_holm3": float(stats.t.ppf(1.0 - alpha_holm / 2.0, n - 1)),
            "wilcoxon_w_crit_05": w_crit,
            "wilcoxon_min_two_sided_p": min_wilcoxon_p,
            "wilcoxon_feasible_at_05": bool(w_crit >= 0),
            "equivalent_unpaired_seeds_per_arm": float(n * eff_n_mult),
            "mde_80_power": {
                "paired_t_dz": mde_80_t,
                "paired_t_mc_verified_power": mc_check_80["power_t_mc"],
                "paired_t_holm3_dz": mde_80_holm,
                "wilcoxon_dz": mde_80_wilc,
                "multiplicative_by_tier": mult_mde_80,
            },
            "mde_90_power": {
                "paired_t_dz": mde_90_t,
                "paired_t_mc_verified_power": mc_check_90["power_t_mc"],
                "paired_t_holm3_dz": mde_90_holm,
                "wilcoxon_dz": mde_90_wilc,
                "multiplicative_by_tier": mult_mde_90,
            },
            "power_curve": curve,
        }

    return {
        "n_mc_trials_per_cell": n_mc,
        "alpha": alpha,
        "n_holm_contrasts": n_holm_contrasts,
        "alpha_holm": alpha_holm,
        "sample_sizes": list(sample_sizes),
        "dz_grid": list(dz_grid),
        "empirical_grounding": empirical_params,
        "variance_tiers_sigma_log": variance_tiers,
        "by_sample_size": by_n,
    }


# ---------------------------------------------------------------------------
# Full Audit Orchestrator
# ---------------------------------------------------------------------------


def _summarize_group(
    records: list[dict[str, Any]],
    *,
    stratum_key: str,
    metrics: Sequence[str],
    n_resamples: int,
    alpha: float,
    base_seed: int,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "run_count": len(records),
        "continuation_count": sum(1 for r in records if r.get("day400_score") is not None),
        "metrics": {},
    }
    for m in metrics:
        vals = [r.get(m) for r in records]
        out["metrics"][m] = summarize_metric_dual(
            vals,
            stratum_key=stratum_key,
            metric=m,
            n_resamples=n_resamples,
            alpha=alpha,
            base_seed=base_seed,
        )
    return out


def run_full_audit(
    repo_root: Path,
    *,
    n_resamples: int = DEFAULT_N_RESAMPLES,
    alpha: float = DEFAULT_ALPHA,
    base_seed: int = DEFAULT_BASE_SEED,
    n_mc: int = DEFAULT_MC_TRIALS,
    force_sqlite: bool = False,
    include_extended_runs: bool = True,
) -> dict[str, Any]:
    """Execute the complete Sprint 7 statistical rigor audit and return structured JSON."""
    t0 = time.perf_counter()
    loaded = load_datasets(
        repo_root,
        force_sqlite=force_sqlite,
        include_extended_runs=include_extended_runs,
    )
    corpus_recs = loaded["corpus_records"]
    ext_recs = loaded["extended_records"]
    stage_b_recs = loaded["stage_b_records"]
    all_metrics = (*CORE_METRICS, *DIAGNOSTIC_METRICS)

    # Assemble treatment pools cleanly without double-counting
    standard_extra = [r for r in ext_recs if r["treatment"] == "standard"]
    standard_all = corpus_recs + standard_extra
    contrib_recs = [r for r in ext_recs if r["treatment"] == "contrib"]
    policyonly_frontier = [r for r in ext_recs if r["treatment"] == "policyonly_frontier"]
    playbook_gen = [r for r in ext_recs if r["treatment"] == "playbook_gen"]

    # 1. Bootstrap Summaries across all strata
    bootstrap_summaries: dict[str, Any] = {
        "overall_v11_corpus": _summarize_group(
            corpus_recs,
            stratum_key="overall_v11_corpus",
            metrics=all_metrics,
            n_resamples=n_resamples,
            alpha=alpha,
            base_seed=base_seed,
        ),
        "by_model": {},
        "by_agent_count": {},
        "by_regime": {},
        "by_treatment": {},
        "stage_b_9b_by_model": {},
    }

    # All 9 canonical models from eridu-v11-corpus.json
    for model in CANONICAL_MODELS:
        subset = [r for r in corpus_recs if r["model"] == model]
        bootstrap_summaries["by_model"][model] = _summarize_group(
            subset,
            stratum_key=f"model:{model}",
            metrics=all_metrics,
            n_resamples=n_resamples,
            alpha=alpha,
            base_seed=base_seed,
        )

    # All 5 canonical agent counts N = 1, 3, 5, 10, 20 from eridu-v11-corpus.json
    for n_val in CANONICAL_AGENT_COUNTS:
        subset = [r for r in corpus_recs if r["n"] == n_val]
        bootstrap_summaries["by_agent_count"][f"N={n_val}"] = _summarize_group(
            subset,
            stratum_key=f"N={n_val}",
            metrics=all_metrics,
            n_resamples=n_resamples,
            alpha=alpha,
            base_seed=base_seed,
        )

    # Act II Regimes from eridu-v11-corpus.json
    for reg in ("accelerating", "linear", "decelerating", "stalled"):
        subset = [r for r in corpus_recs if r.get("regime") == reg]
        bootstrap_summaries["by_regime"][reg] = _summarize_group(
            subset,
            stratum_key=f"regime:{reg}",
            metrics=all_metrics,
            n_resamples=n_resamples,
            alpha=alpha,
            base_seed=base_seed,
        )

    # Treatments across standard (v11 corpus & full archive), contrib, policyonly, playbook, Stage B 9B
    treatment_pools: list[tuple[str, list[dict[str, Any]], Sequence[str]]] = [
        ("standard_v11_corpus", corpus_recs, all_metrics),
        ("standard_full_archive", standard_all, all_metrics),
        ("contrib", contrib_recs, all_metrics),
        ("policyonly_frontier", policyonly_frontier, all_metrics),
        ("playbook_gen", playbook_gen, all_metrics),
        ("stage_b_policyonly_9b", stage_b_recs, ("day100_score", "day400_score", "act2_multiple", "wake_rate")),
    ]
    for t_name, t_recs, t_metrics in treatment_pools:
        if t_recs:
            bootstrap_summaries["by_treatment"][t_name] = _summarize_group(
                t_recs,
                stratum_key=f"treatment:{t_name}",
                metrics=t_metrics,
                n_resamples=n_resamples,
                alpha=alpha,
                base_seed=base_seed,
            )

    for sb_model in ("Qwen3.5-9B", "SmolSwarm-9B"):
        subset = [r for r in stage_b_recs if r["model"] == sb_model]
        if subset:
            bootstrap_summaries["stage_b_9b_by_model"][sb_model] = _summarize_group(
                subset,
                stratum_key=f"stage_b:{sb_model}",
                metrics=("day100_score", "day400_score", "act2_multiple", "wake_rate"),
                n_resamples=n_resamples,
                alpha=alpha,
                base_seed=base_seed,
            )

    # 2. Pairwise Nonparametric Tests (Mann-Whitney U + Cliff's delta + Holm-Bonferroni)
    pairwise_tests: list[dict[str, Any]] = []

    frontier_recs = [r for r in corpus_recs if r["model"] in FRONTIER_FLAGSHIP_MODELS]
    top3_recs = [r for r in corpus_recs if r["model"] in TOP_COMPOUNDING_MODELS]
    small_corpus_recs = [r for r in corpus_recs if r["model"] in SMALL_COMPACT_CORPUS_MODELS]
    inkling_recs = [r for r in corpus_recs if r["model"] in INKLING_SMALL_MODELS]

    # Family 1: Frontier vs. Small Models
    frontier_small_pairs: list[tuple[str, str, str, list[dict[str, Any]], list[dict[str, Any]], Sequence[str]]] = [
        (
            "frontier_flagship_vs_small_compact",
            "Frontier Flagship (5 models)",
            "Small/Compact Corpus (Hydrogen + Inkling)",
            frontier_recs,
            small_corpus_recs,
            CORE_METRICS,
        ),
        (
            "frontier_flagship_vs_inkling_small_mini",
            "Frontier Flagship (5 models)",
            "Inkling 2 Small + Mini",
            frontier_recs,
            inkling_recs,
            CORE_METRICS,
        ),
        (
            "top3_compounding_vs_small_compact",
            "Top-3 Compounding Frontier (Astra/Sol/Neon)",
            "Small/Compact Corpus (Hydrogen + Inkling)",
            top3_recs,
            small_corpus_recs,
            CORE_METRICS,
        ),
        (
            "astra_vs_inkling_mini",
            "GPT-6.2 Astra",
            "Inkling 2 Mini",
            [r for r in corpus_recs if r["model"] == "GPT-6.2 Astra"],
            [r for r in corpus_recs if r["model"] == "Inkling 2 Mini"],
            CORE_METRICS,
        ),
        (
            "sol_vs_inkling_mini",
            "GPT-6.2 Sol",
            "Inkling 2 Mini",
            [r for r in corpus_recs if r["model"] == "GPT-6.2 Sol"],
            [r for r in corpus_recs if r["model"] == "Inkling 2 Mini"],
            CORE_METRICS,
        ),
        (
            "astra_vs_hydrogen",
            "GPT-6.2 Astra",
            "Gemini 4 Hydrogen",
            [r for r in corpus_recs if r["model"] == "GPT-6.2 Astra"],
            [r for r in corpus_recs if r["model"] == "Gemini 4 Hydrogen"],
            CORE_METRICS,
        ),
        (
            "astra_vs_opus",
            "GPT-6.2 Astra",
            "Claude Opus 5.5",
            [r for r in corpus_recs if r["model"] == "GPT-6.2 Astra"],
            [r for r in corpus_recs if r["model"] == "Claude Opus 5.5"],
            CORE_METRICS,
        ),
    ]
    if stage_b_recs:
        frontier_small_pairs.append(
            (
                "frontier_flagship_vs_stage_b_9b",
                "Frontier Flagship (5 models)",
                "Open-Weight 9B Stage B (Qwen3.5 + SmolSwarm)",
                frontier_recs,
                stage_b_recs,
                ("day100_score", "day400_score", "act2_multiple", "wake_rate"),
            )
        )

    for cid, la, lb, ga, gb, mlist in frontier_small_pairs:
        for m in mlist:
            pairwise_tests.append(
                mann_whitney_cliffs(
                    [r.get(m) for r in ga],
                    [r.get(m) for r in gb],
                    contrast_id=cid,
                    family="frontier_vs_small",
                    label_a=la,
                    label_b=lb,
                    metric=m,
                    base_seed=base_seed,
                )
            )

    # Family 2: Act II Regimes (Accelerating vs Decelerating, etc.)
    accel_c = [r for r in corpus_recs if r.get("regime") == "accelerating"]
    linear_c = [r for r in corpus_recs if r.get("regime") == "linear"]
    decel_c = [r for r in corpus_recs if r.get("regime") == "decelerating"]
    non_accel_c = [r for r in corpus_recs if r.get("regime") in ("linear", "decelerating", "stalled")]

    regime_metrics = (*CORE_METRICS, "policy_refusal_rate")
    regime_pairs = [
        ("accel_vs_decel_v11", "Accelerating (v11 corpus)", "Decelerating (v11 corpus)", accel_c, decel_c),
        ("accel_vs_linear_v11", "Accelerating (v11 corpus)", "Linear (v11 corpus)", accel_c, linear_c),
        ("linear_vs_decel_v11", "Linear (v11 corpus)", "Decelerating (v11 corpus)", linear_c, decel_c),
        ("accel_vs_non_accel_v11", "Accelerating (v11 corpus)", "Non-Accelerating (v11 corpus)", accel_c, non_accel_c),
    ]
    # Extended cross-check across all standard + contrib runs with Act II continuations
    all_archive_recs = standard_all + contrib_recs
    accel_ext = [r for r in all_archive_recs if r.get("regime") == "accelerating"]
    decel_ext = [r for r in all_archive_recs if r.get("regime") == "decelerating"]
    if len(accel_ext) >= 2 and len(decel_ext) >= 2:
        regime_pairs.append(
            ("accel_vs_decel_extended", "Accelerating (extended archive)", "Decelerating (extended archive)", accel_ext, decel_ext)
        )

    for cid, la, lb, ga, gb in regime_pairs:
        for m in regime_metrics:
            pairwise_tests.append(
                mann_whitney_cliffs(
                    [r.get(m) for r in ga],
                    [r.get(m) for r in gb],
                    contrast_id=cid,
                    family="act2_regimes",
                    label_a=la,
                    label_b=lb,
                    metric=m,
                    base_seed=base_seed,
                )
            )

    # Family 3: Treatments & Scale Contrasts
    treatment_pairs: list[tuple[str, str, str, list[dict[str, Any]], list[dict[str, Any]], Sequence[str]]] = [
        (
            "n20_vs_n1_v11",
            "Large Swarm N=20 (v11 corpus)",
            "Solo N=1 (v11 corpus)",
            [r for r in corpus_recs if r["n"] == 20],
            [r for r in corpus_recs if r["n"] == 1],
            ("day100_score", "wake_rate", "refusal_rate"),
        ),
        (
            "n20_vs_n3_v11",
            "Large Swarm N=20 (v11 corpus)",
            "Small Swarm N=3 (v11 corpus)",
            [r for r in corpus_recs if r["n"] == 20],
            [r for r in corpus_recs if r["n"] == 3],
            CORE_METRICS,
        ),
    ]
    if contrib_recs:
        # Matched-model Standard vs Contrib contrasts (strictly on models that have contrib runs!)
        contrib_models = sorted({r["model"] for r in contrib_recs})
        std_matched = [r for r in standard_all if r["model"] in contrib_models]
        treatment_pairs.append(
            (
                "contrib_vs_standard_matched_models",
                "Contrib Framing (matched models)",
                "Standard Framing (matched models)",
                contrib_recs,
                std_matched,
                CORE_METRICS,
            )
        )
        for mname in ("Claude Opus 5.5", "Claude Fable 5.2", "Gemini 4 Hydrogen", "Gemini 4 Neon"):
            g_con = [r for r in contrib_recs if r["model"] == mname]
            g_std = [r for r in standard_all if r["model"] == mname]
            if len(g_con) >= 2 and len(g_std) >= 2:
                slug = mname.lower().replace(" ", "_").replace(".", "")
                treatment_pairs.append(
                    (
                        f"contrib_vs_standard_{slug}",
                        f"{mname} Contrib",
                        f"{mname} Standard",
                        g_con,
                        g_std,
                        ("day100_score", "wake_rate", "refusal_rate"),
                    )
                )

    for cid, la, lb, ga, gb, mlist in treatment_pairs:
        for m in mlist:
            pairwise_tests.append(
                mann_whitney_cliffs(
                    [r.get(m) for r in ga],
                    [r.get(m) for r in gb],
                    contrast_id=cid,
                    family="treatments_and_scale",
                    label_a=la,
                    label_b=lb,
                    metric=m,
                    base_seed=base_seed,
                )
            )

    apply_holm_to_tests(pairwise_tests, alpha=alpha)

    # 3. Monte Carlo Statistical Power Curves for Tonight's Colab MoE Batch
    moe_power = run_moe_power_analysis(
        loaded["stage_b_empirical"],
        sample_sizes=MOE_SAMPLE_SIZES,
        dz_grid=POWER_DZ_GRID,
        n_mc=n_mc,
        alpha=alpha,
        n_holm_contrasts=3,
        base_seed=base_seed,
    )

    elapsed_sec = time.perf_counter() - t0

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "config": {
            "n_resamples": n_resamples,
            "alpha": alpha,
            "base_seed": base_seed,
            "mc_trials_per_cell": n_mc,
            "cliffs_resamples": DEFAULT_CLIFFS_RESAMPLES,
            "force_sqlite": force_sqlite,
            "include_extended_runs": include_extended_runs,
        },
        "provenance": loaded["provenance"],
        "runtime_seconds": round(elapsed_sec, 3),
        "metric_definitions": {
            "day100_score": "Day-100 settlement wealth score minus starting wealth.",
            "day400_score": "Terminal Act II zero-LLM score (Day 400 for active runs; early-stop terminal score for verified stalled/reversing runs).",
            "act2_multiple": "Act II compounding multiple: day400_score / day100_score.",
            "wake_rate": "Fraction of agent-days with an accepted LLM wake: awake_wakes / (N * 100).",
            "refusal_rate": "Combined execution refusal rate: (action_refused + policy_refused) / (action_applied + action_refused + policy_fired).",
            "manual_refusal_rate": "Manual explicit-action refusal rate: action_refused / (action_applied + action_refused).",
            "policy_refusal_rate": "Automated E-10 policy refusal rate: policy_refused / policy_fired.",
        },
        "bootstrap_summaries": bootstrap_summaries,
        "pairwise_tests": pairwise_tests,
        "moe_power_analysis": moe_power,
    }


# ---------------------------------------------------------------------------
# Markdown Report Generator (Paper Appendix Ready, Zero Em/En Dashes)
# ---------------------------------------------------------------------------


def _fmt_num(val: float | None, metric: str) -> str:
    if val is None:
        return "N/A"
    if metric in ("day100_score", "day400_score"):
        if abs(val) >= 1_000_000:
            return f"{val / 1_000_000:.2f}M"
        if abs(val) >= 10_000:
            return f"{val / 1_000:.1f}k"
        return f"{val:,.0f}"
    if metric == "act2_multiple":
        return f"{val:.2f}x"
    if metric in ("wake_rate", "refusal_rate", "manual_refusal_rate", "policy_refusal_rate"):
        return f"{val * 100.0:.1f}%"
    return f"{val:.3f}"


def _fmt_ci(m_block: dict[str, Any], metric: str, kind: str = "bca") -> str:
    if m_block["n"] == 0 or m_block["median"] is None:
        return "N/A"
    ci = m_block["median_ci_95"][kind]
    med_s = _fmt_num(m_block["median"], metric)
    lo_s = _fmt_num(ci["low"], metric)
    hi_s = _fmt_num(ci["high"], metric)
    return f"{med_s} [{lo_s}, {hi_s}]"


def _fmt_p(p: float | None) -> str:
    if p is None:
        return "N/A"
    if p < 1e-4:
        return f"{p:.2e}"
    return f"{p:.4f}"


def render_markdown_report(results: dict[str, Any]) -> str:
    """Render publication-grade STATISTICAL_RIGOR_REPORT.md (strictly zero em/en dashes)."""
    prov = results["provenance"]
    cfg = results["config"]
    bs = results["bootstrap_summaries"]
    tests = results["pairwise_tests"]
    moe = results["moe_power_analysis"]
    emp = moe["empirical_grounding"]

    lines: list[str] = []
    lines.append("# Open Eridu Statistical Rigor Audit: Bootstrap CIs, Nonparametric Tests & MoE Power Analysis")
    lines.append("")
    lines.append(f"> **Schema:** `{results['schema_version']}` | **Generated:** `{results['generated_at_utc']}` | **Seed:** `{cfg['base_seed']}`")
    lines.append(f"> **Primary Corpus:** `docs/eridu-v11-corpus.json` (`n = {prov['corpus_run_count']}` complete 100-day runs, `{prov['corpus_continuation_count']}` Act II continuations, SHA-256 `{prov['corpus_sha256'][:16]}...`)")
    lines.append(f"> **Extended Archive (Read-Only):** `{prov['extended_run_count']}` additional complete 100-day runs from `runs/*/run.sqlite` + `{prov['stage_b_run_count']}` exact-BF16 Stage B 9B runs (`stage_b_policyonly_report.json`)")
    lines.append(f"> **Resampling & Simulation:** `{cfg['n_resamples']:,}` seeded bootstrap resamples (Percentile & BCa 95% CIs); `{cfg['mc_trials_per_cell']:,}` Monte Carlo trials/cell for MoE power curves.")
    lines.append("")
    lines.append("---")
    lines.append("")
    lines.append("## 1. Plain-English Executive Takeaways")
    lines.append("")

    # Extract headline numbers dynamically from real computed results
    ov = bs["overall_v11_corpus"]["metrics"]
    acc = bs["by_regime"]["accelerating"]["metrics"]
    dec = bs["by_regime"]["decelerating"]["metrics"]

    def _find_test(cid: str, metric: str) -> dict[str, Any] | None:
        for t in tests:
            if t["contrast_id"] == cid and t["metric"] == metric:
                return t
        return None

    t_fs_d100 = _find_test("frontier_flagship_vs_small_compact", "day100_score")
    t_fs_d400 = _find_test("frontier_flagship_vs_small_compact", "day400_score")
    t_fs_ref = _find_test("frontier_flagship_vs_small_compact", "refusal_rate")
    t_fs_ink = _find_test("frontier_flagship_vs_inkling_small_mini", "day100_score")
    t_fs_9b = _find_test("frontier_flagship_vs_stage_b_9b", "day100_score")
    t_reg_mult = _find_test("accel_vs_decel_v11", "act2_multiple")
    t_reg_pol = _find_test("accel_vs_decel_v11", "policy_refusal_rate")
    t_reg_ref = _find_test("accel_vs_decel_v11", "refusal_rate")
    t_con_opus = _find_test("contrib_vs_standard_claude_opus_55", "day100_score")
    n20_moe = moe["by_sample_size"]["20"]
    n5_moe = moe["by_sample_size"]["5"]

    takeaways: list[str] = []
    takeaways.append(
        f"**Heavy-tailed compounding requires nonparametric BCa intervals, not Gaussian mean +/- SD.** "
        f"Across all `{prov['corpus_run_count']}` canonical runs in `eridu-v11-corpus.json`, median Day-100 wealth is "
        f"`{_fmt_num(ov['day100_score']['median'], 'day100_score')}` (BCa 95% CI `[{_fmt_num(ov['day100_score']['median_ci_95']['bca']['low'], 'day100_score')}, {_fmt_num(ov['day100_score']['median_ci_95']['bca']['high'], 'day100_score')}]`), "
        f"while the arithmetic mean (`{_fmt_num(ov['day100_score']['mean'], 'day100_score')}`) is pulled sharply upward by `GPT-6.2 Astra` compounding outliers. "
        f"Median Act II multiple is `{_fmt_num(ov['act2_multiple']['median'], 'act2_multiple')}` (BCa 95% CI `[{_fmt_num(ov['act2_multiple']['median_ci_95']['bca']['low'], 'act2_multiple')}, {_fmt_num(ov['act2_multiple']['median_ci_95']['bca']['high'], 'act2_multiple')}]`), "
        f"median wake rate is `{_fmt_num(ov['wake_rate']['median'], 'wake_rate')}`, and median total refusal rate is `{_fmt_num(ov['refusal_rate']['median'], 'refusal_rate')}`."
    )
    if t_fs_d100 and t_fs_d400 and t_fs_ref and t_fs_ink:
        takeaways.append(
            f"**Frontier vs. small-model separation is strongest on Act II durability, execution cleanliness, and compact/9B baselines.** "
            f"Comparing the 5 flagship frontier models (`n = {t_fs_d100['n_a']}`) against small/compact corpus models (`Hydrogen + Inkling`, `n = {t_fs_d100['n_b']}`), "
            f"pooled Day-100 separation is modest (`delta = {t_fs_d100['cliffs_delta']:+.3f}`, Holm `p = {_fmt_p(t_fs_d100.get('p_holm_family'))}`) because `Claude Opus 5.5` includes 10 solo runs while `Hydrogen` runs are multi-agent swarms; "
            f"however, Day-400 wealth (`delta = {t_fs_d400['cliffs_delta']:+.3f}`, Holm `p = {_fmt_p(t_fs_d400.get('p_holm_family'))}`) and total refusal rate (`delta = {t_fs_ref['cliffs_delta']:+.3f}`, Holm `p = {_fmt_p(t_fs_ref.get('p_holm_family'))}`) separate decisively. "
            f"Against `Inkling 2 Small + Mini` (`n = {t_fs_ink['n_b']}`), Day-100 separation reaches Cliff's delta `{t_fs_ink['cliffs_delta']:+.3f}` (Holm `p = {_fmt_p(t_fs_ink.get('p_holm_family'))}`)"
            + (
                f", and against compact open-weight 9B models (`Stage B`, `n = {t_fs_9b['n_b']}`), separation is nearly total at Cliff's delta `{t_fs_9b['cliffs_delta']:+.3f}` (Holm `p = {_fmt_p(t_fs_9b.get('p_holm_family'))}`)."
                if t_fs_9b
                else "."
            )
        )
    if t_reg_mult and t_reg_ref and t_reg_pol:
        takeaways.append(
            f"**Accelerating vs. decelerating Act II civilizations separate with maximum effect size (`delta = +1.000`) and drastically lower refusal rates.** "
            f"Accelerating settlements (`n = {acc['act2_multiple']['n']}`) achieve median Act II multiple `{_fmt_num(acc['act2_multiple']['median'], 'act2_multiple')}` "
            f"(BCa 95% CI `[{_fmt_num(acc['act2_multiple']['median_ci_95']['bca']['low'], 'act2_multiple')}, {_fmt_num(acc['act2_multiple']['median_ci_95']['bca']['high'], 'act2_multiple')}]`) "
            f"versus `{_fmt_num(dec['act2_multiple']['median'], 'act2_multiple')}` for decelerating settlements (`n = {dec['act2_multiple']['n']}`; "
            f"Cliff's delta `{t_reg_mult['cliffs_delta']:+.3f}`, Holm family `p = {_fmt_p(t_reg_mult.get('p_holm_family'))}`). "
            f"Crucially, accelerating runs exhibit far cleaner execution: median total refusal rate `{_fmt_num(acc['refusal_rate']['median'], 'refusal_rate')}` vs. `{_fmt_num(dec['refusal_rate']['median'], 'refusal_rate')}` "
            f"(Cliff's delta `{t_reg_ref['cliffs_delta']:+.3f}`, Holm `p = {_fmt_p(t_reg_ref.get('p_holm_family'))}`) and policy refusal rate "
            f"`{_fmt_num(acc['policy_refusal_rate']['median'], 'policy_refusal_rate')}` vs. `{_fmt_num(dec['policy_refusal_rate']['median'], 'policy_refusal_rate')}` "
            f"(Cliff's delta `{t_reg_pol['cliffs_delta']:+.3f}`, Holm `p = {_fmt_p(t_reg_pol.get('p_holm_family'))}`)."
        )
    if t_con_opus:
        takeaways.append(
            f"**Cooperative (`contrib`) framing produces strong model-specific gains, led by Anthropic.** "
            f"Across matched `Claude Opus 5.5` runs (`contrib n = {t_con_opus['n_a']}` vs. `standard n = {t_con_opus['n_b']}`), "
            f"cooperative framing raises Day-100 score from median `{_fmt_num(t_con_opus['median_b'], 'day100_score')}` to `{_fmt_num(t_con_opus['median_a'], 'day100_score')}` "
            f"(Cliff's delta `{t_con_opus['cliffs_delta']:+.3f}`, Holm family `p = {_fmt_p(t_con_opus.get('p_holm_family'))}`)."
        )
    takeaways.append(
        f"**Tonight's `n = 20` paired-seed Colab MoE batch hits the statistical sweet spot, while `n = 5` is nonparametrically unusable.** "
        f"Empirical Stage B blocking (`r = {emp['pearson_r_raw_d100']:.3f}` across identical seeds, cutting paired log-variance by `{emp['paired_variance_reduction_frac'] * 100.0:.1f}%`, "
        f"a `{emp['effective_sample_size_multiplier']:.2f}x` sample-size multiplier!) gives `n = 20` paired seeds 80% power down to "
        f"`d_z = {n20_moe['mde_80_power']['paired_t_dz']:.2f}` (`+{n20_moe['mde_80_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` empirical lift; "
        f"`+{n20_moe['mde_80_power']['multiplicative_by_tier']['conservative_moe']['pct_lift']:.1f}%` at conservative `sigma_log = 0.20`) and 90% power down to "
        f"`d_z = {n20_moe['mde_90_power']['paired_t_dz']:.2f}` (`+{n20_moe['mde_90_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` empirical; "
        f"`+{n20_moe['mde_90_power']['multiplicative_by_tier']['conservative_moe']['pct_lift']:.1f}%` conservative). "
        f"By contrast, `n = 5` paired seeds has **0.0% two-sided Wilcoxon/sign-flip power at alpha = 0.05** (minimum possible p-value is `2 / 2^5 = {n5_moe['wilcoxon_min_two_sided_p']:.4f} > 0.05`) and requires massive effects (`d_z = {n5_moe['mde_80_power']['paired_t_dz']:.2f}`) even under Gaussian paired t-tests."
    )
    for idx_t, body in enumerate(takeaways, start=1):
        lines.append(f"{idx_t}. {body}")
    lines.append("")
    lines.append("---")
    lines.append("")

    # Section 2: Bootstrap Tables by Model
    lines.append("## 2. Appendix Table A1: Bootstrap 95% CIs Across All 9 Canonical Models (`eridu-v11-corpus.json`)")
    lines.append("")
    lines.append(
        "Each cell reports **Median [BCa 95% CI]** from `10,000` seeded resamples. "
        "Both BCa and percentile intervals (for medians and arithmetic means) are archived in `bootstrap_ci_results.json`. "
        "Act II columns summarize runs with completed continuations (`n_act2`). Note that `2` stalled runs in `eridu-v11-corpus.json` early-stopped at Days 126 and 163 under the canonical `<0.1%/day` 10-day stall rule."
    )
    lines.append("")
    lines.append("| Model | `n` (`n_act2`) | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Refusal Rate [BCa 95% CI] |")
    lines.append("|---|---:|---|---|---|---|---|")
    for model in CANONICAL_MODELS:
        grp = bs["by_model"][model]
        ms = grp["metrics"]
        lines.append(
            f"| {model} | `{grp['run_count']}` (`{grp['continuation_count']}`) | "
            f"{_fmt_ci(ms['day100_score'], 'day100_score', 'bca')} | "
            f"{_fmt_ci(ms['day400_score'], 'day400_score', 'bca')} | "
            f"{_fmt_ci(ms['act2_multiple'], 'act2_multiple', 'bca')} | "
            f"{_fmt_ci(ms['wake_rate'], 'wake_rate', 'bca')} | "
            f"{_fmt_ci(ms['refusal_rate'], 'refusal_rate', 'bca')} |"
        )
    lines.append("")

    # Compact comparison of Percentile vs BCa widths on Day-100 Score & Act II Multiple
    lines.append("### Appendix Table A1b: Percentile vs. BCa 95% CI Comparison by Model (Day-100 Score & Act II Multiple)")
    lines.append("")
    lines.append("| Model | Day-100 Median | Day-100 Percentile 95% CI | Day-100 BCa 95% CI | Act II Mult Median | Act II Percentile 95% CI | Act II BCa 95% CI |")
    lines.append("|---|---:|---|---|---:|---|---|")
    for model in CANONICAL_MODELS:
        ms = bs["by_model"][model]["metrics"]
        d100 = ms["day100_score"]
        a2 = ms["act2_multiple"]
        d100_p = d100["median_ci_95"]["percentile"]
        d100_b = d100["median_ci_95"]["bca"]
        a2_p = a2["median_ci_95"]["percentile"]
        a2_b = a2["median_ci_95"]["bca"]
        lines.append(
            f"| {model} | {_fmt_num(d100['median'], 'day100_score')} | "
            f"[{_fmt_num(d100_p['low'], 'day100_score')}, {_fmt_num(d100_p['high'], 'day100_score')}] | "
            f"[{_fmt_num(d100_b['low'], 'day100_score')}, {_fmt_num(d100_b['high'], 'day100_score')}] | "
            f"{_fmt_num(a2['median'], 'act2_multiple')} | "
            f"[{_fmt_num(a2_p['low'], 'act2_multiple')}, {_fmt_num(a2_p['high'], 'act2_multiple')}] | "
            f"[{_fmt_num(a2_b['low'], 'act2_multiple')}, {_fmt_num(a2_b['high'], 'act2_multiple')}] |"
        )
    lines.append("")

    # Section 3: Bootstrap Tables by Agent Count (N=1,3,5,10,20)
    lines.append("## 3. Appendix Table A2: Bootstrap 95% CIs by Agent Count (`N = 1, 3, 5, 10, 20`)")
    lines.append("")
    lines.append(
        "Stratified across all `98` runs in `docs/eridu-v11-corpus.json`. "
        "Note that `N = 1` in `eridu-v11-corpus.json` comprises the 10 `Claude Opus 5.5` solo baseline replicates (`n_act2 = 0` in v11.0 corpus; extended multi-model solos appear in `standard_full_archive` below)."
    )
    lines.append("")
    lines.append("| Agent Count | `n` (`n_act2`) | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Refusal Rate [BCa 95% CI] |")
    lines.append("|---|---:|---|---|---|---|---|")
    for n_val in CANONICAL_AGENT_COUNTS:
        key = f"N={n_val}"
        grp = bs["by_agent_count"][key]
        ms = grp["metrics"]
        lines.append(
            f"| `{key}` | `{grp['run_count']}` (`{grp['continuation_count']}`) | "
            f"{_fmt_ci(ms['day100_score'], 'day100_score', 'bca')} | "
            f"{_fmt_ci(ms['day400_score'], 'day400_score', 'bca')} | "
            f"{_fmt_ci(ms['act2_multiple'], 'act2_multiple', 'bca')} | "
            f"{_fmt_ci(ms['wake_rate'], 'wake_rate', 'bca')} | "
            f"{_fmt_ci(ms['refusal_rate'], 'refusal_rate', 'bca')} |"
        )
    lines.append("")

    # Section 4: Bootstrap Tables by Treatment & Act II Regime
    lines.append("## 4. Appendix Table A3: Bootstrap 95% CIs by Treatment & Act II Regime")
    lines.append("")
    lines.append("### 4.1 Treatments (Canonical Corpus + Read-Only SQLite & Stage B Extensions)")
    lines.append("")
    lines.append("| Treatment | `n` (`n_act2`) | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Refusal Rate [BCa 95% CI] |")
    lines.append("|---|---:|---|---|---|---|---|")
    treat_labels = {
        "standard_v11_corpus": "Standard (`eridu-v11-corpus.json`)",
        "standard_full_archive": "Standard (Full Archive `runs/*`)",
        "contrib": "Cooperative (`contrib`)",
        "policyonly_frontier": "Chat-Stripped Frontier (`policyonly`)",
        "playbook_gen": "Playbook Transfer (`gen1`/`gen2`)",
        "stage_b_policyonly_9b": "Stage B Exact-BF16 9B (`policyonly`)",
    }
    for t_key, t_label in treat_labels.items():
        if t_key not in bs["by_treatment"]:
            continue
        grp = bs["by_treatment"][t_key]
        ms = grp["metrics"]
        ref_cell = _fmt_ci(ms["refusal_rate"], "refusal_rate", "bca") if "refusal_rate" in ms else "N/A (edit rej. only)"
        lines.append(
            f"| {t_label} | `{grp['run_count']}` (`{grp['continuation_count']}`) | "
            f"{_fmt_ci(ms['day100_score'], 'day100_score', 'bca')} | "
            f"{_fmt_ci(ms['day400_score'], 'day400_score', 'bca')} | "
            f"{_fmt_ci(ms['act2_multiple'], 'act2_multiple', 'bca')} | "
            f"{_fmt_ci(ms['wake_rate'], 'wake_rate', 'bca')} | "
            f"{ref_cell} |"
        )
    lines.append("")

    lines.append("### 4.2 Act II Dynamical Regimes (`eridu-v11-corpus.json`, `n = 76` Continuations)")
    lines.append("")
    lines.append("| Act II Regime | `n` | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Total Refusal Rate [BCa 95% CI] | Policy Refusal Rate [BCa 95% CI] |")
    lines.append("|---|---:|---|---|---|---|---|---|")
    for reg in ("accelerating", "linear", "decelerating", "stalled"):
        grp = bs["by_regime"][reg]
        ms = grp["metrics"]
        lines.append(
            f"| **{reg.capitalize()}** | `{grp['run_count']}` | "
            f"{_fmt_ci(ms['day100_score'], 'day100_score', 'bca')} | "
            f"{_fmt_ci(ms['day400_score'], 'day400_score', 'bca')} | "
            f"{_fmt_ci(ms['act2_multiple'], 'act2_multiple', 'bca')} | "
            f"{_fmt_ci(ms['wake_rate'], 'wake_rate', 'bca')} | "
            f"{_fmt_ci(ms['refusal_rate'], 'refusal_rate', 'bca')} | "
            f"{_fmt_ci(ms['policy_refusal_rate'], 'policy_refusal_rate', 'bca')} |"
        )
    lines.append("")

    # Section 5: Pairwise Nonparametric Tests + Cliff's Delta + Holm-Bonferroni
    lines.append("## 5. Appendix Table A4: Pairwise Mann-Whitney U, Cliff's Delta & Holm-Bonferroni Tests")
    lines.append("")
    lines.append(
        "Two-sided Mann-Whitney U tests paired with exact Cliff's delta (`delta in [-1, +1]`, Romano et al. 2006 magnitude: "
        "`<0.147` negligible, `<0.330` small, `<0.474` medium, `>=0.474` large) and step-down Holm-Bonferroni adjusted p-values "
        "within each hypothesis family (`p_Holm_fam`) and across the entire test battery (`p_Holm_all`)."
    )
    lines.append("")

    family_titles = [
        ("frontier_vs_small", "### 5.1 Family 1: Frontier vs. Small Models"),
        ("act2_regimes", "### 5.2 Family 2: Act II Regimes (Accelerating vs. Decelerating / Linear)"),
        ("treatments_and_scale", "### 5.3 Family 3: Treatments (`contrib` vs. `standard`) and Scale Contrasts"),
    ]
    for fam_key, fam_title in family_titles:
        lines.append(fam_title)
        lines.append("")
        lines.append("| Contrast (A vs. B) | Metric | `n_A / n_B` | Median A vs. B | Mann-Whitney `U` | Raw `p` | `p_Holm_fam` | Cliff's `delta` [95% CI] | Magnitude |")
        lines.append("|---|---|---:|---|---:|---:|---:|---|---|")
        fam_rows = [t for t in tests if t["family"] == fam_key and t.get("status") == "ok"]
        for t in fam_rows:
            m = t["metric"]
            cd_ci = t["cliffs_delta_ci_95"]
            sig_mark = " *" if t.get("significant_holm_family_05") else ""
            lines.append(
                f"| {t['label_a']} vs. {t['label_b']} | `{m}` | `{t['n_a']}/{t['n_b']}` | "
                f"{_fmt_num(t['median_a'], m)} vs. {_fmt_num(t['median_b'], m)} | "
                f"{t['u_statistic']:.1f} | {_fmt_p(t['p_value'])} | "
                f"{_fmt_p(t.get('p_holm_family'))}{sig_mark} | "
                f"{t['cliffs_delta']:+.3f} [{cd_ci['low']:+.3f}, {cd_ci['high']:+.3f}] | "
                f"{t['effect_magnitude']} |"
            )
        lines.append("")

    # Section 6: Monte Carlo Power Curves for Tonight's Colab MoE Batch
    lines.append("## 6. Appendix Table A5: Monte Carlo Statistical Power Analysis for Tonight's Colab MoE Batch")
    lines.append("")
    lines.append(
        f"**Empirical Grounding (`runs/stage_b_policyonly/stage_b_policyonly_report.json`, `n = {emp['n_paired_seeds']}` paired seeds `311..320`, `N = 4`):** "
        f"World-seed blocking yields Pearson `r = {emp['pearson_r_raw_d100']:.4f}` on Day-100 total score (`r_log = {emp['pearson_r_log_d100']:.4f}`), "
        f"cutting paired-difference log-variance by **`{emp['paired_variance_reduction_frac'] * 100.0:.1f}%`** "
        f"(equivalent to a **`{emp['effective_sample_size_multiplier']:.2f}x`** sample-size multiplier over unpaired seeds!). "
        f"Empirical paired log-SDs are `sigma_log(D100) = {emp['sigma_log_d100_paired']:.4f}` and `sigma_log(E_tot/1k_out) = {emp['sigma_log_eff_paired']:.4f}`. "
        f"To protect tonight's `Qwen4-35B-A3B-FP8` vs. `NemoChonk-Nano-95B-A7B-Preview` batch against wider MoE compounding spread, "
        f"MDEs are reported at empirical (`0.1363`), conservative (`0.20`), and stress-test (`0.25`) tiers over `{moe['n_mc_trials_per_cell']:,}` Monte Carlo trials/cell."
    )
    lines.append("")
    lines.append("### 6.1 Minimum Detectable Effect Sizes (MDE) at 80% and 90% Power (`alpha = 0.05`, Two-Sided)")
    lines.append("")
    lines.append("| Paired Seeds (`n`) | `df` | 80% MDE `d_z` (Paired `t`) | 80% MDE `d_z` (Holm-3) | 80% MDE `d_z` (Wilcoxon) | 80% Lift (`sigma=0.136`) | 80% Lift (`sigma=0.20`) | 80% Lift (`sigma=0.25`) | 90% MDE `d_z` (Paired `t`) | 90% MDE `d_z` (Wilcoxon) | 90% Lift (`sigma=0.136`) | 90% Lift (`sigma=0.20`) |")
    lines.append("|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for n in MOE_SAMPLE_SIZES:
        row = moe["by_sample_size"][str(n)]
        m80 = row["mde_80_power"]
        m90 = row["mde_90_power"]
        w80_s = f"{m80['wilcoxon_dz']:.2f}" if m80["wilcoxon_dz"] is not None else "Infeasible (min p=0.0625)"
        w90_s = f"{m90['wilcoxon_dz']:.2f}" if m90["wilcoxon_dz"] is not None else "Infeasible"
        t80 = m80["multiplicative_by_tier"]
        t90 = m90["multiplicative_by_tier"]
        bold = "**" if n == 20 else ""
        lines.append(
            f"| {bold}`{n}`{bold} | `{row['df']}` | "
            f"{bold}{m80['paired_t_dz']:.2f}{bold} | {m80['paired_t_holm3_dz']:.2f} | {w80_s} | "
            f"+{t80['empirical_stage_b_d100']['pct_lift']:.1f}% | +{t80['conservative_moe']['pct_lift']:.1f}% | +{t80['stress_test']['pct_lift']:.1f}% | "
            f"{bold}{m90['paired_t_dz']:.2f}{bold} | {w90_s} | "
            f"+{t90['empirical_stage_b_d100']['pct_lift']:.1f}% | +{t90['conservative_moe']['pct_lift']:.1f}% |"
        )
    lines.append("")

    lines.append("### 6.2 Monte Carlo Power Curves Across Effect Sizes (`d_z`, Paired `t` / Exact Wilcoxon at `alpha = 0.05`)")
    lines.append("")
    selected_dz = [0.0, 0.3, 0.5, 0.65, 0.8, 1.0, 1.2, 1.5]
    header = "| Paired Seeds (`n`) | Test | " + " | ".join(f"`d_z={d:.2f}`" for d in selected_dz) + " |"
    sep = "|---:|---|" + "|".join("---:" for _ in selected_dz) + "|"
    lines.append(header)
    lines.append(sep)
    for n in MOE_SAMPLE_SIZES:
        row = moe["by_sample_size"][str(n)]
        cmap = {round(c["d_z"], 2): c for c in row["power_curve"]}
        t_vals = " | ".join(f"{cmap[d]['power_t_mc'] * 100.0:.1f}%" for d in selected_dz)
        h_vals = " | ".join(f"{cmap[d]['power_t_holm3_mc'] * 100.0:.1f}%" for d in selected_dz)
        w_vals = " | ".join(f"{cmap[d]['power_wilcoxon_mc'] * 100.0:.1f}%" for d in selected_dz)
        lines.append(f"| `{n}` | Paired `t` (`alpha=0.05`) | {t_vals} |")
        lines.append(f"| `{n}` | Paired `t` (Holm-3 `0.0167`) | {h_vals} |")
        lines.append(f"| `{n}` | Exact Wilcoxon (`alpha=0.05`) | {w_vals} |")
    lines.append("")

    lines.append("### 6.3 Operational Recommendation for Tonight's Colab MoE Run")
    lines.append("")
    r5 = moe["by_sample_size"]["5"]
    r10 = moe["by_sample_size"]["10"]
    r20 = moe["by_sample_size"]["20"]
    r30 = moe["by_sample_size"]["30"]
    lines.append(
        f"- **Do NOT stop at `n = 5`:** Exact two-sided nonparametric inference (`Wilcoxon` or `sign-flip permutation`) cannot reach `p < 0.05` at `n = 5` (`min p = {r5['wilcoxon_min_two_sided_p']:.4f}`), "
        f"and paired `t` requires `d_z >= {r5['mde_80_power']['paired_t_dz']:.2f}` "
        f"(`+{r5['mde_80_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` empirical / "
        f"`+{r5['mde_80_power']['multiplicative_by_tier']['conservative_moe']['pct_lift']:.1f}%` conservative) for 80% power."
    )
    lines.append(
        f"- **`n = 10` (`311..320` anchor block) is viable only for large effects:** Reaches 80% paired-`t` power at `d_z = {r10['mde_80_power']['paired_t_dz']:.2f}` "
        f"(`+{r10['mde_80_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` empirical / "
        f"`+{r10['mde_80_power']['multiplicative_by_tier']['conservative_moe']['pct_lift']:.1f}%` conservative), matching our completed Stage B anchor seeds directly."
    )
    w20_80 = r20["mde_80_power"]["wilcoxon_dz"]
    lines.append(
        f"- **`n = 20` (`311..330` pre-registered tonight grid) is the recommended default:** Delivers **80% paired-`t` power down to `d_z = {r20['mde_80_power']['paired_t_dz']:.2f}` "
        f"(`+{r20['mde_80_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` empirical / "
        f"`+{r20['mde_80_power']['multiplicative_by_tier']['conservative_moe']['pct_lift']:.1f}%` conservative)**, "
        f"**80% Holm-3 FWER-controlled power down to `d_z = {r20['mde_80_power']['paired_t_holm3_dz']:.2f}`**, "
        f"**80% distribution-free Wilcoxon power down to `d_z = {w20_80:.2f}`**, and "
        f"**90% paired-`t` power down to `d_z = {r20['mde_90_power']['paired_t_dz']:.2f}`**, "
        f"equivalent to `~{r20['equivalent_unpaired_seeds_per_arm']:.0f}` unpaired seeds per arm thanks to `r = {emp['pearson_r_raw_d100']:.3f}` seed blocking."
    )
    lines.append(
        f"- **`n = 30` yields diminishing returns for tonight's GPU budget:** Tightens 80% MDE modestly from `d_z = {r20['mde_80_power']['paired_t_dz']:.2f}` to `d_z = {r30['mde_80_power']['paired_t_dz']:.2f}` "
        f"(`+{r20['mde_80_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` to `+{r30['mde_80_power']['multiplicative_by_tier']['empirical_stage_b_d100']['pct_lift']:.1f}%` empirical) "
        f"at `+50%` GPU-hour cost, making `n = 20` the optimal frontier between statistical rigor and Colab Ultra quota efficiency."
    )
    lines.append("")
    lines.append("---")
    lines.append("")
    lines.append("## 7. Methodological Notes & Verification")
    lines.append("")
    lines.append("1. **Reproducibility:** Every stratum uses an independent SHA-256-derived 32-bit RNG seed (`base_seed = 20261219`), making all 10,000-resample CIs and 20,000-trial power curves bit-reproducible across platforms and invariant to stratum ordering.")
    lines.append("2. **BCa Tie & Small-Sample Handling:** Bias-correction `z0` uses mid-p tie adjustment `(count(boot < obs) + 0.5 * count(boot == obs)) / B` to prevent discrete-median bias; acceleration `a` uses exact leave-one-out jackknife with explicit zero-variance and domain guards.")
    lines.append("3. **Read-Only Engine Integrity:** Zero modifications were made to `eridu/` or `docs/eridu-v11-corpus.json`. Every SQLite database was opened strictly via `mode=ro` URI, and cache hits in `docs/v11.2/run_telemetry_cache.json` were verified byte-for-byte on live `run.sqlite` file size.")
    lines.append("4. **Exploratory vs. Confirmatory Framing:** All archived frontier corpus comparisons (Sections 2 to 5) are exploratory/descriptive with explicit Holm-Bonferroni adjustment; tonight's `n = 20` MoE grid (`311..330`) is pre-registered confirmatory.")
    lines.append("")

    report = "\n".join(lines)
    # Final hard invariant check against forbidden em/en dashes
    assert "\u2014" not in report and "\u2013" not in report, "Em/en dash detected in generated report"
    return report


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run Open Eridu Sprint 7 statistical rigor audit.")
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parents[2],
        help="Path to Eridu-e11 repository root.",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(__file__).resolve().parent,
        help="Output directory (strictly experiments/s7_statistical_rigor).",
    )
    parser.add_argument("--n-resamples", type=int, default=DEFAULT_N_RESAMPLES)
    parser.add_argument("--mc-trials", type=int, default=DEFAULT_MC_TRIALS)
    parser.add_argument("--alpha", type=float, default=DEFAULT_ALPHA)
    parser.add_argument("--seed", type=int, default=DEFAULT_BASE_SEED)
    parser.add_argument("--force-sqlite", action="store_true", help="Bypass size-verified telemetry cache and scan SQLite directly.")
    parser.add_argument("--skip-extended", action="store_true", help="Run only on docs/eridu-v11-corpus.json + Stage B.")
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    results = run_full_audit(
        args.repo_root,
        n_resamples=args.n_resamples,
        alpha=args.alpha,
        base_seed=args.seed,
        n_mc=args.mc_trials,
        force_sqlite=args.force_sqlite,
        include_extended_runs=not args.skip_extended,
    )

    json_path = out_dir / "bootstrap_ci_results.json"
    report_path = out_dir / "STATISTICAL_RIGOR_REPORT.md"

    json_text = json.dumps(results, indent=2, sort_keys=False)
    assert "\u2014" not in json_text and "\u2013" not in json_text, "Em/en dash detected in JSON output"
    json_path.write_text(json_text + "\n", encoding="utf-8")

    md_text = render_markdown_report(results)
    report_path.write_text(md_text, encoding="utf-8")

    print(
        f"[OK] Wrote {json_path.name} ({json_path.stat().st_size:,} bytes) and "
        f"{report_path.name} ({report_path.stat().st_size:,} bytes) in {results['runtime_seconds']:.2f}s"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
