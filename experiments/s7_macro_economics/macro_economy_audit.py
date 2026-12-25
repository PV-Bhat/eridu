"""Macroeconomic Inequality, Specialization, and Trade Velocity Audit Engine.

Pure-Python (standard library only) macroeconomic analyzer scanning read-only
`Eridu-e11/runs/*/run.sqlite` and `Eridu-e11/docs/eridu-v11-corpus.json` across
all complete multi-agent civilizations (N in {2, 3, 5, 10, 20}, Days 1..100, plus
Act II Days 100..400 continuations).

Computes per-city:
  1. Daily and Day-100 Gini coefficients of agent wealth and production (both
     raw Gini in [0, 1] and finite-sample N-normalized Gini in [0, 1]), verified
     by exact zero-diff ledger conservation against final SQLite head state.
  2. Herfindahl-Hirschman Indices (HHI) of sectoral specialization across the 10
     tradable goods (grain, bread, flax, cloth, timber, furniture, clay, bricks,
     wine, coin): within-agent HHI, cross-agent sector HHI (raw and N-normalized),
     city-wide macro good HHI, per-good HHI, and Krugman specialization index.
  3. Inter-agent trade velocity (trade-to-output ratio and wealth-normalized
     daily turnover), market (listing `take`) vs direct-delivery (`give`) share,
     automated policy vs manual trade share, and Market-monument pre/post jump.
  4. Rank correlations (Spearman rho with exact Student-t and permutation p-values)
     with Day 100 score, Day 100 per-agent score, and Act II compounding multiple,
     plus 2x2 specialization-by-inequality quadrant tests, within-N / within-family
     controlled partial correlations, and cross-family comparisons (OpenAI, Google,
     Anthropic, Thinking Machines, and explicit xAI coverage audit).

Strictly read-only on all `runs/` and `docs/` inputs. Outputs strictly under
`experiments/s7_macro_economics/`.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
from contextlib import closing
import json
import math
import os
from pathlib import Path
import random
import re
import sqlite3
import statistics
import time
from typing import Any

# ---------------------------------------------------------------------------
# Canonical Paths & Frozen Economy Constants (mirroring eridu/rules.py, read-only)
# ---------------------------------------------------------------------------

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_RUNS_DIR = REPO_ROOT / "runs"
DEFAULT_CORPUS_PATH = REPO_ROOT / "docs" / "eridu-v11-corpus.json"
DEFAULT_OUT_JSON = SCRIPT_DIR / "macro_stats.json"

TEN_GOODS: tuple[str, ...] = (
    "grain",
    "bread",
    "flax",
    "cloth",
    "timber",
    "furniture",
    "clay",
    "bricks",
    "wine",
    "coin",
)
PHYSICAL_GOODS: tuple[str, ...] = (
    "grain",
    "bread",
    "flax",
    "cloth",
    "timber",
    "furniture",
    "clay",
    "bricks",
    "wine",
)
GOOD_INDEX: dict[str, int] = {g: i for i, g in enumerate(TEN_GOODS)}
PRICE: dict[str, int] = {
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

# Canonical Day 0 per-seat starting wealth:
#   30 coin + (10 bread * 3 + 20 timber * 1 + 12 bricks * 3)
#   + book_value(2x house L1 [8 each] + 1x farm L1 [6] + 1x bakery L1 [9]) = 147
START_COIN = 30
START_STOCK: dict[str, int] = {"bread": 10, "timber": 20, "bricks": 12}
START_BUILDING_BOOK_VALUE = 8 + 8 + 6 + 9  # 31
START_SEAT_WEALTH = (
    START_COIN
    + sum(qty * PRICE[g] for g, qty in START_STOCK.items())
    + START_BUILDING_BOOK_VALUE
)  # 147

# Primary coin generation causes (excluding inter-agent give/take redistribution)
COIN_GENERATION_CAUSES = frozenset({"tax", "payout", "sale"})
ZERO_WEALTH_EFFECT_CAUSES = frozenset({"cost", "escrow_in", "escrow_out"})
MULTI_AGENT_NS = (2, 3, 5, 10, 20)
FAMILY_ORDER = ("OpenAI", "Google", "Anthropic", "Thinking Machines", "xAI")

# Compiled fast patterns matching exact canonical Journal JSON event serialization
_RE_RF = re.compile(
    r'"phase":\s*"([^"]+)".*?"seat":\s*"([^"]+)".*?"item":\s*"([^"]+)",\s*"qty":\s*(-?\d+),\s*"cause":\s*"([^"]+)"'
)


# ---------------------------------------------------------------------------
# Model & Family Canonicalization
# ---------------------------------------------------------------------------

def canonicalize_model_and_family(raw_model: str, corpus_entry: dict[str, Any] | None = None) -> tuple[str, str]:
    """Map raw model string to (display_model, model_family)."""
    rm = (raw_model or "").strip().lower()
    if "gpt-6.3-astra" in rm:
        return "GPT-6.3 Astra", "OpenAI"
    if "gpt-6.2-astra" in rm:
        return "GPT-6.2 Astra", "OpenAI"
    if "gpt-6.2-sol" in rm:
        return "GPT-6.2 Sol", "OpenAI"
    if "gpt-6.1-terra" in rm:
        return "GPT-6.1 Terra", "OpenAI"
    if "gemini-4-neon" in rm:
        return "Gemini 4 Neon", "Google"
    if "gemini-4-hydrogen" in rm:
        return "Gemini 4 Hydrogen", "Google"
    if "gemini-helium" in rm:
        return "Gemini Helium", "Google"
    if "claude-opus-5-5" in rm:
        return "Claude Opus 5.5", "Anthropic"
    if "claude-fable-5-2" in rm:
        return "Claude Fable 5.2", "Anthropic"
    if "inkling-2-small" in rm:
        return "Inkling 2 Small", "Thinking Machines"
    if "inkling-2-mini" in rm:
        return "Inkling 2 Mini", "Thinking Machines"
    if "grok" in rm or "xai" in rm:
        return raw_model, "xAI"
    if corpus_entry:
        lab = corpus_entry.get("lab", "Unknown")
        if lab == "Google DeepMind":
            lab = "Google"
        return str(corpus_entry.get("model", raw_model)), lab
    return raw_model or "Unknown", "Unknown"


def classify_framing(run_name: str) -> str:
    """Classify experimental framing from run directory name."""
    low = run_name.lower()
    if "policyonly" in low:
        return "policyonly"
    if "-gen1-" in low or "-gen2-" in low:
        return "playbook_gen"
    if "-contrib-" in low:
        return "contrib"
    return "standard"


# ---------------------------------------------------------------------------
# Pure-Python Macroeconomic Indices (Guaranteed Exact Bounds in [0, 1])
# ---------------------------------------------------------------------------

def gini_coefficient(values: list[float] | tuple[float, ...], clamp_negative: bool = True) -> float:
    """Exact discrete Gini coefficient in [0.0, 1.0].

    Uses sorted O(N log N) formulation:
      G = sum_{i=1..N} (2*i - N - 1) * x_(i) / (N * sum(x))
    Negative values are clamped to 0.0 by default so G stays strictly in [0, 1]
    even if an agent carries net debt exceeding assets.
    """
    n = len(values)
    if n <= 1:
        return 0.0
    xs = sorted(max(0.0, float(v)) if clamp_negative else float(v) for v in values)
    total = sum(xs)
    if total <= 0.0:
        return 0.0
    weighted = 0.0
    for idx, x in enumerate(xs, start=1):
        weighted += (2 * idx - n - 1) * x
    g = weighted / (n * total)
    # Guard against floating-point rounding drift at exact endpoints
    if g < 0.0:
        return 0.0
    if g > 1.0:
        return 1.0
    return float(g)


def normalized_gini(values: list[float] | tuple[float, ...], clamp_negative: bool = True) -> float:
    """Finite-sample Deltas (2003) normalized Gini: G* = (N / (N - 1)) * G in [0.0, 1.0].

    Removes the mechanical (N - 1)/N upper bound so N=2 cities (raw max 0.50)
    and N=20 cities (raw max 0.95) are directly comparable.
    """
    n = len(values)
    if n <= 1:
        return 0.0
    g = gini_coefficient(values, clamp_negative=clamp_negative)
    g_norm = g * (n / (n - 1.0))
    return min(1.0, max(0.0, float(g_norm)))


def herfindahl_index(values: list[float] | tuple[float, ...]) -> float:
    """Herfindahl-Hirschman Index (HHI) = sum_k (s_k)^2 in [0.0, 1.0].

    Returns 0.0 when all entries are non-positive (zero total activity).
    Otherwise satisfies 1/K <= HHI <= 1.0 for K positive-capacity categories.
    """
    xs = [max(0.0, float(v)) for v in values]
    total = sum(xs)
    if total <= 0.0:
        return 0.0
    hhi = sum((x / total) ** 2 for x in xs)
    return min(1.0, max(0.0, float(hhi)))


def normalized_hhi(values: list[float] | tuple[float, ...], k: int | None = None) -> float:
    """N-normalized HHI: (HHI - 1/K) / (1 - 1/K) in [0.0, 1.0].

    Maps uniform distribution (1/K across K entities) to 0.0 and single-entity
    monopoly (1.0) to 1.0. Returns 0.0 when K <= 1 or total <= 0.
    """
    m = len(values) if k is None else int(k)
    if m <= 1:
        return 0.0
    total = sum(max(0.0, float(v)) for v in values)
    if total <= 0.0:
        return 0.0
    raw = herfindahl_index(values)
    floor = 1.0 / m
    norm = (raw - floor) / (1.0 - floor)
    return min(1.0, max(0.0, float(norm)))


def krugman_specialization_index(matrix: list[list[float]]) -> float:
    """Krugman sectoral specialization index in [0.0, 1.0].

    Given an N x G matrix of agent-by-good output values:
      K = (1 / (2 * N_active)) * sum_i sum_g |s_{i,g} - s_{city,g}|
    Equals 0.0 when every agent produces the exact same good mix as the city
    (identical generalists) and approaches 1.0 under disjoint specialization.
    """
    if not matrix:
        return 0.0
    n_goods = len(matrix[0])
    city_totals = [0.0] * n_goods
    agent_totals = []
    for row in matrix:
        row_sum = 0.0
        for g_idx, val in enumerate(row):
            v = max(0.0, float(val))
            city_totals[g_idx] += v
            row_sum += v
        agent_totals.append(row_sum)
    grand_total = sum(city_totals)
    if grand_total <= 0.0:
        return 0.0
    city_shares = [c / grand_total for c in city_totals]
    diffs = []
    for row, a_tot in zip(matrix, agent_totals):
        if a_tot <= 0.0:
            continue
        l1 = sum(abs(max(0.0, float(v)) / a_tot - city_shares[g_idx]) for g_idx, v in enumerate(row))
        diffs.append(0.5 * l1)
    if not diffs:
        return 0.0
    val = sum(diffs) / len(diffs)
    return min(1.0, max(0.0, float(val)))


def compute_specialization_suite(matrix: list[list[float]], goods: tuple[str, ...] = TEN_GOODS) -> dict[str, Any]:
    """Compute complete HHI and Krugman specialization metrics from an N x G output matrix."""
    n_agents = len(matrix)
    n_goods = len(goods)
    city_by_good = [0.0] * n_goods
    agent_totals = [0.0] * n_agents
    for i, row in enumerate(matrix):
        for g in range(n_goods):
            v = max(0.0, float(row[g]))
            city_by_good[g] += v
            agent_totals[i] += v
    grand_total = sum(city_by_good)

    # 1. Within-agent sectoral HHI (how concentrated is each agent across the 10 goods?)
    agent_hhis = [herfindahl_index(row) for row in matrix]
    agent_hhi_mean = sum(agent_hhis) / n_agents if n_agents else 0.0
    if grand_total > 0.0:
        agent_hhi_weighted = sum(
            (agent_totals[i] / grand_total) * agent_hhis[i] for i in range(n_agents)
        )
    else:
        agent_hhi_weighted = 0.0

    # Physical 9-goods-only within-agent HHI (excluding coin)
    phys_indices = [GOOD_INDEX[g] for g in PHYSICAL_GOODS if g in GOOD_INDEX and GOOD_INDEX[g] < n_goods]
    agent_hhis_phys = [herfindahl_index([row[idx] for idx in phys_indices]) for row in matrix]
    agent_hhi_physical_mean = sum(agent_hhis_phys) / n_agents if n_agents else 0.0

    # 2. Cross-agent concentration HHI per good (division of labor across N agents)
    per_good_hhi: dict[str, float | None] = {}
    per_good_hhi_norm: dict[str, float | None] = {}
    active_raw = []
    active_norm = []
    sector_hhi_weighted = 0.0
    sector_hhi_norm_weighted = 0.0
    phys_total = sum(city_by_good[idx] for idx in phys_indices)
    sector_hhi_phys_norm_weighted = 0.0

    for g_idx, gname in enumerate(goods):
        g_tot = city_by_good[g_idx]
        if g_tot <= 0.0:
            per_good_hhi[gname] = None
            per_good_hhi_norm[gname] = None
            continue
        col = [matrix[i][g_idx] for i in range(n_agents)]
        h_raw = herfindahl_index(col)
        h_norm = normalized_hhi(col, k=n_agents)
        per_good_hhi[gname] = round(h_raw, 6)
        per_good_hhi_norm[gname] = round(h_norm, 6)
        active_raw.append(h_raw)
        active_norm.append(h_norm)
        if grand_total > 0.0:
            w = g_tot / grand_total
            sector_hhi_weighted += w * h_raw
            sector_hhi_norm_weighted += w * h_norm
        if g_idx in phys_indices and phys_total > 0.0:
            sector_hhi_phys_norm_weighted += (g_tot / phys_total) * h_norm

    sector_hhi_mean = sum(active_raw) / len(active_raw) if active_raw else 0.0
    sector_hhi_norm_mean = sum(active_norm) / len(active_norm) if active_norm else 0.0

    # 3. City-wide macro concentration across the 10 goods
    city_good_hhi = herfindahl_index(city_by_good)
    city_good_hhi_norm = normalized_hhi(city_by_good, k=n_goods)

    # 4. Krugman specialization index (true cross-agent mix divergence)
    krugman = krugman_specialization_index(matrix)
    phys_matrix = [[row[idx] for idx in phys_indices] for row in matrix]
    krugman_phys = krugman_specialization_index(phys_matrix)

    good_shares = {
        gname: round((city_by_good[g_idx] / grand_total) if grand_total > 0 else 0.0, 6)
        for g_idx, gname in enumerate(goods)
    }

    return {
        "agent_hhi_mean": round(min(1.0, max(0.0, agent_hhi_mean)), 6),
        "agent_hhi_weighted": round(min(1.0, max(0.0, agent_hhi_weighted)), 6),
        "agent_hhi_physical_mean": round(min(1.0, max(0.0, agent_hhi_physical_mean)), 6),
        "sector_hhi_weighted": round(min(1.0, max(0.0, sector_hhi_weighted)), 6),
        "sector_hhi_mean": round(min(1.0, max(0.0, sector_hhi_mean)), 6),
        "sector_hhi_norm": round(min(1.0, max(0.0, sector_hhi_norm_weighted)), 6),
        "sector_hhi_norm_mean": round(min(1.0, max(0.0, sector_hhi_norm_mean)), 6),
        "sector_hhi_physical_norm": round(min(1.0, max(0.0, sector_hhi_phys_norm_weighted)), 6),
        "city_good_hhi": round(min(1.0, max(0.0, city_good_hhi)), 6),
        "city_good_hhi_norm": round(min(1.0, max(0.0, city_good_hhi_norm)), 6),
        "krugman_spec": round(min(1.0, max(0.0, krugman)), 6),
        "krugman_spec_physical": round(min(1.0, max(0.0, krugman_phys)), 6),
        "active_goods_count": len(active_raw),
        "per_good_hhi": per_good_hhi,
        "per_good_hhi_norm": per_good_hhi_norm,
        "good_value_shares": good_shares,
    }


# ---------------------------------------------------------------------------
# Pure-Python Statistical Engine (Spearman, Exact Beta/t CDF, Permutation, MWU)
# ---------------------------------------------------------------------------

def _betacf(a: float, b: float, x: float) -> float:
    """Lentz continued fraction for regularized incomplete beta I_x(a, b)."""
    max_iter = 200
    eps = 3.0e-12
    fpmin = 1.0e-30
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def regularized_incomplete_beta(a: float, b: float, x: float) -> float:
    """Regularized incomplete beta function I_x(a, b) in [0, 1]."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
        + a * math.log(x) + b * math.log(1.0 - x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def student_t_two_sided_p(t_stat: float, df: int) -> float:
    """Exact two-sided Student-t p-value using regularized incomplete beta."""
    if df <= 0:
        return 1.0
    if not math.isfinite(t_stat):
        return 0.0
    x = df / (df + t_stat * t_stat)
    p = regularized_incomplete_beta(0.5 * df, 0.5, x)
    return min(1.0, max(0.0, float(p)))


def average_ranks(values: list[float]) -> list[float]:
    """Compute ascending 1-based average ranks with exact tie handling."""
    indexed = sorted(enumerate(values), key=lambda kv: kv[1])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_r = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_r
        i = j + 1
    return ranks


def _pearson_on_lists(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 3 or n != len(ys):
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    num = 0.0
    dx2 = 0.0
    dy2 = 0.0
    for x, y in zip(xs, ys):
        ax = x - mx
        by = y - my
        num += ax * by
        dx2 += ax * ax
        dy2 += by * by
    if dx2 <= 0.0 or dy2 <= 0.0:
        return None
    return max(-1.0, min(1.0, num / math.sqrt(dx2 * dy2)))


def spearman_correlation(
    xs: list[float],
    ys: list[float],
    permutations: int = 0,
    seed: int = 20261219,
) -> dict[str, Any]:
    """Spearman rank correlation with exact Student-t p-value and optional permutation p-value."""
    pairs = [
        (float(x), float(y))
        for x, y in zip(xs, ys)
        if x is not None and y is not None and math.isfinite(float(x)) and math.isfinite(float(y))
    ]
    n = len(pairs)
    if n < 3:
        return {"n": n, "rho": None, "p_value": None, "p_perm": None}
    vx = [p[0] for p in pairs]
    vy = [p[1] for p in pairs]
    rx = average_ranks(vx)
    ry = average_ranks(vy)
    rho = _pearson_on_lists(rx, ry)
    if rho is None:
        return {"n": n, "rho": None, "p_value": None, "p_perm": None}
    if abs(rho) >= 1.0 - 1e-12:
        p_t = 0.0
    else:
        t_stat = rho * math.sqrt((n - 2.0) / max(1e-15, 1.0 - rho * rho))
        p_t = student_t_two_sided_p(t_stat, n - 2)

    p_perm = None
    if permutations > 0:
        rng = random.Random(seed)
        ry_copy = list(ry)
        mx = sum(rx) / n
        my = sum(ry) / n
        ax = [x - mx for x in rx]
        denom_x = math.sqrt(sum(v * v for v in ax))
        denom_y = math.sqrt(sum((y - my) ** 2 for y in ry))
        denom = denom_x * denom_y
        abs_rho = abs(rho) - 1e-12
        exceed = 0
        for _ in range(permutations):
            rng.shuffle(ry_copy)
            num = sum(a * (y - my) for a, y in zip(ax, ry_copy))
            r_sim = abs(num / denom) if denom > 0.0 else 0.0
            if r_sim >= abs_rho:
                exceed += 1
        p_perm = (exceed + 1.0) / (permutations + 1.0)

    return {
        "n": n,
        "rho": round(rho, 4),
        "p_value": round(p_t, 6),
        "p_perm": round(p_perm, 6) if p_perm is not None else None,
    }


def mann_whitney_u(group_a: list[float], group_b: list[float]) -> dict[str, Any]:
    """Two-sided Mann-Whitney U test (tie-corrected normal approx) plus Cliff's delta."""
    a = [float(v) for v in group_a if v is not None and math.isfinite(float(v))]
    b = [float(v) for v in group_b if v is not None and math.isfinite(float(v))]
    na, nb = len(a), len(b)
    if na == 0 or nb == 0:
        return {"n_a": na, "n_b": nb, "u": None, "cliffs_delta": None, "p_value": None}
    combined = a + b
    ranks = average_ranks(combined)
    r_a = sum(ranks[:na])
    u_a = r_a - na * (na + 1) / 2.0
    u_b = na * nb - u_a
    # Cliff's delta = (2 * U_a / (na * nb)) - 1 in [-1, 1]
    cliffs = (2.0 * u_a / (na * nb)) - 1.0

    # Tie correction for variance
    counts: dict[float, int] = {}
    for v in combined:
        counts[v] = counts.get(v, 0) + 1
    n_tot = na + nb
    tie_term = sum(c * c * c - c for c in counts.values() if c > 1)
    denom = n_tot * (n_tot - 1)
    var_u = (na * nb / 12.0) * ((n_tot + 1.0) - (tie_term / denom if denom > 0 else 0.0))
    if var_u <= 0.0:
        p_val = 1.0
    else:
        mu = 0.5 * na * nb
        # Continuity correction
        z = (abs(u_a - mu) - 0.5) / math.sqrt(var_u)
        z = max(0.0, z)
        p_val = math.erfc(z / math.sqrt(2.0))
    return {
        "n_a": na,
        "n_b": nb,
        "u": round(min(u_a, u_b), 2),
        "cliffs_delta": round(cliffs, 4),
        "p_value": round(min(1.0, max(0.0, p_val)), 6),
    }


def summarize_dist(values: list[float]) -> dict[str, Any]:
    """Compact robust summary (n, mean, median, iqr, min, max)."""
    clean = sorted(float(v) for v in values if v is not None and math.isfinite(float(v)))
    n = len(clean)
    if n == 0:
        return {"n": 0, "mean": None, "median": None, "q25": None, "q75": None, "min": None, "max": None}
    med = statistics.median(clean)
    if n >= 4:
        qs = statistics.quantiles(clean, n=4)
        q25, q75 = qs[0], qs[2]
    else:
        q25, q75 = clean[0], clean[-1]
    return {
        "n": n,
        "mean": round(sum(clean) / n, 4),
        "median": round(med, 4),
        "q25": round(q25, 4),
        "q75": round(q75, 4),
        "min": round(clean[0], 4),
        "max": round(clean[-1], 4),
    }


# ---------------------------------------------------------------------------
# Act II Continuation Summarizer (matching tools/build_city_registry.py)
# ---------------------------------------------------------------------------

def summarize_afterlife_file(mo_path: Path, corpus_af: dict[str, Any] | None = None) -> dict[str, Any]:
    """Summarize Act II continuation from machine_only.json and/or corpus afterlife."""
    if mo_path.is_file():
        raw = json.loads(mo_path.read_text(encoding="utf-8"))
        series_dict = raw.get("series") if isinstance(raw, dict) else None
        if isinstance(series_dict, dict):
            entries = sorted(
                ((int(k), float(v)) for k, v in series_dict.items() if str(k).isdigit()),
                key=lambda kv: kv[0],
            )
            if len(entries) >= 2:
                start_day, start_score = entries[0]
                last_day, last_score = entries[-1]
                target_day = int(raw.get("to", max(400, last_day)))
                pre_idx = max(0, len(entries) - (2 if last_day == target_day else 1))
                pre_day = entries[pre_idx][0]
                span = max(1, pre_day - start_day)
                win = max(1, min(30, int(span * 0.25)))
                by_day = dict(entries)
                early_gain = (by_day[start_day + win] - start_score) / win if (start_day + win) in by_day else 0.0
                late_gain = (by_day[pre_day] - by_day[pre_day - win]) / win if (pre_day - win) in by_day else 0.0

                flat = 0
                first_stall: int | None = None
                peak_score = start_score
                peak_day = start_day
                for i in range(1, len(entries)):
                    d_i, cur_v = entries[i]
                    if cur_v > peak_score:
                        peak_score = cur_v
                        peak_day = d_i
                    prev_v = entries[i - 1][1]
                    flat = flat + 1 if (prev_v > 0 and cur_v < prev_v * 1.001) else 0
                    if flat >= 10 and first_stall is None:
                        first_stall = d_i
                stall_verified = last_day < target_day and first_stall == last_day

                accel: float | None = None
                if last_day < target_day:
                    if last_score < peak_score * 0.99:
                        regime = "reversal"
                    else:
                        regime = "stalled" if stall_verified else "incomplete"
                elif early_gain <= 0:
                    regime = "undefined"
                elif late_gain <= 0:
                    accel = round(late_gain / early_gain, 3)
                    regime = "reversal"
                else:
                    accel = round(late_gain / early_gain, 3)
                    regime = "accelerating" if accel > 1.5 else "linear" if accel >= 0.9 else "decelerating"

                # Preserve exact corpus regime when present and verify score parity
                corpus_score_match = None
                if corpus_af:
                    corpus_score_match = (
                        int(round(last_score)) == int(corpus_af.get("lastScore", -1))
                        and int(round(start_score)) == int(corpus_af.get("d100Score", -1))
                    )
                    if corpus_af.get("regime"):
                        regime = str(corpus_af["regime"])
                    if corpus_af.get("accelRatio") is not None:
                        accel = float(corpus_af["accelRatio"])

                multiple = (last_score / start_score) if start_score > 0 else None
                return {
                    "has_afterlife": True,
                    "source": "machine_only.json",
                    "start_day": start_day,
                    "last_day": last_day,
                    "target_day": target_day,
                    "d100_score_af": int(round(start_score)),
                    "last_score": int(round(last_score)),
                    "peak_day": peak_day,
                    "peak_score": int(round(peak_score)),
                    "act2_multiple": round(multiple, 4) if multiple is not None else None,
                    "accel_ratio": accel,
                    "regime": regime,
                    "stall_verified": stall_verified,
                    "corpus_afterlife_match": corpus_score_match,
                }

    if corpus_af:
        d100_s = float(corpus_af.get("d100Score", 0))
        last_s = float(corpus_af.get("lastScore", 0))
        multiple = (last_s / d100_s) if d100_s > 0 else None
        return {
            "has_afterlife": True,
            "source": "eridu-v11-corpus.json",
            "start_day": 100,
            "last_day": int(corpus_af.get("lastDay", 400)),
            "target_day": int(corpus_af.get("to", 400)),
            "d100_score_af": int(round(d100_s)),
            "last_score": int(round(last_s)),
            "peak_day": int(corpus_af.get("lastDay", 400)),
            "peak_score": int(round(last_s)),
            "act2_multiple": round(multiple, 4) if multiple is not None else None,
            "accel_ratio": corpus_af.get("accelRatio"),
            "regime": str(corpus_af.get("regime", "none")),
            "stall_verified": bool(corpus_af.get("stallVerified", False)),
            "corpus_afterlife_match": True,
        }

    return {
        "has_afterlife": False,
        "source": None,
        "start_day": None,
        "last_day": None,
        "target_day": None,
        "d100_score_af": None,
        "last_score": None,
        "peak_day": None,
        "peak_score": None,
        "act2_multiple": None,
        "accel_ratio": None,
        "regime": "none",
        "stall_verified": False,
        "corpus_afterlife_match": None,
    }


# ---------------------------------------------------------------------------
# Exact Head-State Wealth Verification (Independent of eridu import)
# ---------------------------------------------------------------------------

def exact_head_seat_wealth(state: dict[str, Any]) -> dict[str, int]:
    """Compute exact per-seat wealth directly from SQLite head.state JSON."""
    seats = state["seats"]
    escrow_val = {s: 0 for s in seats}

    for order in state.get("orders", {}).values():
        if order.get("status") == "open":
            for s, bag in order.get("escrow", {}).items():
                if s in escrow_val:
                    escrow_val[s] += sum(int(q) * PRICE[g] for g, q in bag.items())
    castle = state.get("castle")
    if castle:
        for s, bag in castle.get("escrow", {}).items():
            if s in escrow_val:
                escrow_val[s] += sum(int(q) * PRICE[g] for g, q in bag.items())
    mons = state.get("monuments")
    if mons:
        for proj in mons.get("projects", {}).values():
            for s, bag in proj.get("escrow", {}).items():
                if s in escrow_val:
                    escrow_val[s] += sum(int(q) * PRICE[g] for g, q in bag.items())

    bldg_val = {s: 0 for s in seats}
    for b in state.get("buildings", {}).values():
        owner = b.get("owner")
        if owner in bldg_val:
            bldg_val[owner] += sum(int(q) * PRICE[g] for g, q in b.get("paid", {}).items())

    out: dict[str, int] = {}
    for s in seats:
        sd = state["seat"][s]
        stock_v = sum(int(q) * PRICE[g] for g, q in sd.get("stock", {}).items())
        out[s] = int(sd["coin"]) - int(sd["debt"]) + stock_v + escrow_val[s] + bldg_val[s]
    return out


def exact_head_city_score(state: dict[str, Any], seat_w: dict[str, int]) -> tuple[int, int]:
    """Compute exact (city_wealth, city_score) from SQLite head.state."""
    total_w = sum(seat_w.values())
    castle = state.get("castle")
    if castle:
        total_w += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        total_w += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    sw = state.get("switches") or {}
    comp_cost = int(sw.get("compute_price") or 0) * int(state.get("compute_charged", 0)) if sw.get("thrift") else 0
    score = total_w - int(state["start_wealth"]) - comp_cost
    return total_w, score


# ---------------------------------------------------------------------------
# Single-Run Macroeconomic Extractor (Read-Only SQLite)
# ---------------------------------------------------------------------------

def audit_single_run(
    run_dir: Path,
    corpus_entry: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Scan one run's read-only run.sqlite (+ machine_only.json) and compute all macro metrics."""
    db_path = run_dir / "run.sqlite"
    if not db_path.is_file():
        return None
    run_name = run_dir.name
    uri = db_path.resolve().as_uri() + "?mode=ro"

    with closing(sqlite3.connect(uri, uri=True)) as conn:
        row = conn.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if not row:
            return None
        committed_days, cfg_s, state_s = row
        if committed_days < 100:
            return None
        cfg = json.loads(cfg_s)
        seats: list[str] = list(cfg.get("seats", []))
        n = len(seats)
        if n < 2:
            return None

        state = json.loads(state_s)
        seat_idx = {s: i for i, s in enumerate(seats)}
        models_map = cfg.get("models", {})
        raw_models = sorted(set(models_map.values())) if isinstance(models_map, dict) else [str(models_map)]
        raw_model = raw_models[0] if len(raw_models) == 1 else ",".join(raw_models)
        display_model, model_family = canonicalize_model_and_family(raw_model, corpus_entry)

        # Day-indexed accumulators (1..100)
        horizon = min(100, int(committed_days))
        wealth_delta = [[0] * n for _ in range(horizon + 1)]
        daily_prod_val = [[0] * n for _ in range(horizon + 1)]
        cum_output_mat = [[0.0] * 10 for _ in range(n)]
        late_output_mat = [[0.0] * 10 for _ in range(n)]
        cum_units_mat = [[0] * 10 for _ in range(n)]
        cum_net_va = [0] * n
        cum_phys_prod = [0] * n

        daily_trade_val = [0] * (horizon + 1)
        daily_market_val = [0] * (horizon + 1)
        daily_direct_val = [0] * (horizon + 1)
        trade_by_good = [0] * 10

        market_val = 0
        direct_val = 0
        market_units_pos = 0
        market_units_neg = 0
        direct_units_pos = 0
        direct_units_neg = 0
        market_tx = 0
        direct_tx = 0
        policy_trade_val = 0
        manual_trade_val = 0
        policy_trade_tx = 0
        manual_trade_tx = 0

        # Single fast SQLite scan over wealth/production/trade-relevant events
        sql = """
            SELECT round, record
            FROM events
            WHERE round <= ?
              AND (
                    (instr(record, '"resource_flow"') > 0
                     AND instr(record, '"cause": "cost"') = 0
                     AND instr(record, '"cause": "escrow_in"') = 0
                     AND instr(record, '"cause": "escrow_out"') = 0)
                 OR instr(record, '"demolished"') > 0
              )
        """
        for day, rec_s in conn.execute(sql, (horizon,)):
            if '"type": "resource_flow"' in rec_s:
                m = _RE_RF.search(rec_s)
                if m:
                    phase, seat, item, qty_s, cause = m.groups()
                    qty = int(qty_s)
                else:
                    rec = json.loads(rec_s)
                    if rec.get("type") != "resource_flow":
                        continue
                    ev = rec["outcome"]["data"]
                    d_obj = ev["data"]
                    phase = ev["phase"]
                    seat = ev["seat"]
                    item = d_obj["item"]
                    qty = int(d_obj["qty"])
                    cause = d_obj["cause"]

                if cause in ZERO_WEALTH_EFFECT_CAUSES:
                    continue
                si = seat_idx.get(seat)
                if si is None:
                    continue
                p = PRICE[item]
                val = qty * p
                wealth_delta[day][si] += val

                if cause == "production" and qty > 0:
                    gi = GOOD_INDEX[item]
                    daily_prod_val[day][si] += val
                    cum_output_mat[si][gi] += val
                    cum_units_mat[si][gi] += qty
                    cum_phys_prod[si] += val
                    cum_net_va[si] += val
                    if day >= 76:
                        late_output_mat[si][gi] += val
                elif cause == "processing" and qty < 0:
                    cum_net_va[si] += val  # subtract raw input consumed
                elif item == "coin" and qty > 0 and cause in COIN_GENERATION_CAUSES:
                    gi = GOOD_INDEX["coin"]
                    daily_prod_val[day][si] += val
                    cum_output_mat[si][gi] += val
                    cum_units_mat[si][gi] += qty
                    if cause in ("tax", "payout"):
                        cum_net_va[si] += val
                    elif cause == "sale":
                        cum_net_va[si] += val
                    if day >= 76:
                        late_output_mat[si][gi] += val
                elif cause == "sale" and qty < 0:
                    cum_net_va[si] += val  # net trader premium = coin_in - good_out * PRICE
                elif cause == "take":
                    if qty > 0:
                        market_val += val
                        market_units_pos += qty
                        market_tx += 1
                        daily_trade_val[day] += val
                        daily_market_val[day] += val
                        trade_by_good[GOOD_INDEX[item]] += val
                        if phase == "policies":
                            policy_trade_val += val
                            policy_trade_tx += 1
                        else:
                            manual_trade_val += val
                            manual_trade_tx += 1
                    elif qty < 0:
                        market_units_neg += -qty
                elif cause == "give":
                    if qty > 0:
                        direct_val += val
                        direct_units_pos += qty
                        direct_tx += 1
                        daily_trade_val[day] += val
                        daily_direct_val[day] += val
                        trade_by_good[GOOD_INDEX[item]] += val
                        if phase == "policies":
                            policy_trade_val += val
                            policy_trade_tx += 1
                        else:
                            manual_trade_val += val
                            manual_trade_tx += 1
                    elif qty < 0:
                        direct_units_neg += -qty
            elif '"demolished"' in rec_s:
                rec = json.loads(rec_s)
                if rec.get("type") == "building_state_changed":
                    ev = rec["outcome"]["data"]
                    if ev["data"].get("state") == "demolished":
                        si = seat_idx.get(ev["seat"])
                        if si is not None:
                            wealth_delta[day][si] -= int(ev["data"]["book_value"])

    # Exact head state verification
    exact_d100_seat_wealth = exact_head_seat_wealth(state)
    exact_city_wealth, exact_city_score = exact_head_city_score(state, exact_d100_seat_wealth)

    # Reconstruct daily per-seat wealth trajectories across Days 1..100
    running_wealth = [START_SEAT_WEALTH] * n
    wealth_gini_series: list[float] = []
    wealth_gini_norm_series: list[float] = []
    prod_gini_series: list[float] = []
    prod_gini_norm_series: list[float] = []
    daily_vel_wealth_series: list[float] = []
    negative_wealth_seat_days = 0

    for day in range(1, horizon + 1):
        day_deltas = wealth_delta[day]
        for i in range(n):
            running_wealth[i] += day_deltas[i]
            if running_wealth[i] < 0:
                negative_wealth_seat_days += 1
        wealth_gini_series.append(gini_coefficient(running_wealth))
        wealth_gini_norm_series.append(normalized_gini(running_wealth))
        prod_gini_series.append(gini_coefficient(daily_prod_val[day]))
        prod_gini_norm_series.append(normalized_gini(daily_prod_val[day]))
        tot_day_wealth = sum(max(0, w) for w in running_wealth)
        daily_vel_wealth_series.append(daily_trade_val[day] / max(1.0, float(tot_day_wealth)))

    # Conservation check on Day 100 (must be exact 0 when committed_days == 100)
    max_wealth_recon_err = max(
        abs(running_wealth[i] - exact_d100_seat_wealth[seats[i]]) for i in range(n)
    ) if committed_days == 100 else None

    # Buildings-only Day 100 Gini
    bldg_by_seat = [0] * n
    for b in state.get("buildings", {}).values():
        si = seat_idx.get(b.get("owner"))
        if si is not None:
            bldg_by_seat[si] += sum(int(q) * PRICE[g] for g, q in b.get("paid", {}).items())
    buildings_gini_d100 = gini_coefficient(bldg_by_seat)
    buildings_gini_norm_d100 = normalized_gini(bldg_by_seat)

    # Top-1 wealth share on Day 100
    d100_w_pos = [max(0, w) for w in running_wealth]
    d100_w_sum = sum(d100_w_pos)
    top1_wealth_share_d100 = (max(d100_w_pos) / d100_w_sum) if d100_w_sum > 0 else (1.0 / n)

    # Cumulative 100-day production Gini
    cum_agent_output = [sum(row) for row in cum_output_mat]
    gross_output_total = sum(cum_agent_output)
    prod_gini_cum = gini_coefficient(cum_agent_output)
    prod_gini_norm_cum = normalized_gini(cum_agent_output)
    prod_gini_physical_cum = gini_coefficient(cum_phys_prod)
    prod_gini_physical_norm_cum = normalized_gini(cum_phys_prod)
    net_va_gini_cum = gini_coefficient(cum_net_va)
    net_va_gini_norm_cum = normalized_gini(cum_net_va)

    # Sectoral Specialization Suite (Cumulative Days 1..100 + Late Days 76..100)
    spec_cum = compute_specialization_suite(cum_output_mat, TEN_GOODS)
    spec_late = compute_specialization_suite(late_output_mat, TEN_GOODS)

    # Inter-agent trade metrics
    trade_val_total = market_val + direct_val
    trade_units_total = market_units_pos + direct_units_pos
    trade_tx_total = market_tx + direct_tx
    trade_balance_err = abs(market_units_pos - market_units_neg) + abs(direct_units_pos - direct_units_neg)

    market_share_val = (market_val / trade_val_total) if trade_val_total > 0 else None
    direct_share_val = (direct_val / trade_val_total) if trade_val_total > 0 else None
    market_share_tx = (market_tx / trade_tx_total) if trade_tx_total > 0 else None
    direct_share_tx = (direct_tx / trade_tx_total) if trade_tx_total > 0 else None
    policy_trade_share_val = (policy_trade_val / trade_val_total) if trade_val_total > 0 else None
    manual_trade_share_val = (manual_trade_val / trade_val_total) if trade_val_total > 0 else None

    trade_velocity_gdp = (trade_val_total / gross_output_total) if gross_output_total > 0 else 0.0
    trade_velocity_wealth_daily_mean = sum(daily_vel_wealth_series) / len(daily_vel_wealth_series)
    trade_velocity_wealth_cum = trade_val_total / max(1.0, float(d100_w_sum))
    trade_value_per_agent_day = trade_val_total / (n * horizon)

    # Monument & Castle institutional milestones
    castle_level_d100 = int((state.get("castle") or {}).get("level", 0))
    built_mons = (state.get("monuments") or {}).get("built", [])
    monuments_built_count = len(built_mons)
    market_mon = next((m for m in built_mons if m.get("kind") == "market"), None)
    has_market_monument = market_mon is not None
    market_monument_day = int(market_mon["completed_day"]) if market_mon and market_mon.get("completed_day") else None

    vel_pre_market = None
    vel_post_market = None
    if market_monument_day is not None and 2 <= market_monument_day <= horizon - 1:
        pre_slice = daily_vel_wealth_series[: market_monument_day]
        post_slice = daily_vel_wealth_series[market_monument_day:]
        if pre_slice and post_slice:
            vel_pre_market = round(sum(pre_slice) / len(pre_slice), 6)
            vel_post_market = round(sum(post_slice) / len(post_slice), 6)

    # Act II continuation
    corpus_af = corpus_entry.get("afterlife") if corpus_entry else None
    afterlife = summarize_afterlife_file(run_dir / "machine_only.json", corpus_af)

    # Cross-check Day 100 score against corpus JSON when present
    corpus_d100_match = None
    if corpus_entry is not None:
        corpus_d100_match = int(corpus_entry.get("score", -1)) == int(exact_city_score)

    return {
        "name": run_name,
        "model": display_model,
        "raw_model": raw_model,
        "model_family": model_family,
        "n": n,
        "seed": str(cfg.get("seed", "")),
        "framing": classify_framing(run_name),
        "in_v11_corpus": corpus_entry is not None,
        "committed_days": int(committed_days),
        "score_d100": int(exact_city_score),
        "score_per_agent_d100": round(exact_city_score / n, 2),
        "city_wealth_d100": int(exact_city_wealth),
        "seat_wealth_total_d100": int(d100_w_sum),
        "castle_level_d100": castle_level_d100,
        "monuments_built_count": monuments_built_count,
        "has_market_monument": has_market_monument,
        "market_monument_day": market_monument_day,
        "corpus_d100_match": corpus_d100_match,
        "max_wealth_recon_err": max_wealth_recon_err,
        "trade_balance_err": trade_balance_err,
        "negative_wealth_seat_days": negative_wealth_seat_days,
        "inequality": {
            "wealth_gini_d100": round(wealth_gini_series[-1], 6),
            "wealth_gini_norm_d100": round(wealth_gini_norm_series[-1], 6),
            "wealth_gini_mean": round(sum(wealth_gini_series) / horizon, 6),
            "wealth_gini_norm_mean": round(sum(wealth_gini_norm_series) / horizon, 6),
            "wealth_gini_peak": round(max(wealth_gini_series), 6),
            "wealth_gini_norm_peak": round(max(wealth_gini_norm_series), 6),
            "wealth_gini_d25": round(wealth_gini_series[24], 6),
            "wealth_gini_d50": round(wealth_gini_series[49], 6),
            "wealth_gini_d75": round(wealth_gini_series[74], 6),
            "wealth_gini_slope_d25_d100": round(wealth_gini_series[-1] - wealth_gini_series[24], 6),
            "top1_wealth_share_d100": round(top1_wealth_share_d100, 6),
            "buildings_gini_d100": round(buildings_gini_d100, 6),
            "buildings_gini_norm_d100": round(buildings_gini_norm_d100, 6),
            "prod_gini_cum": round(prod_gini_cum, 6),
            "prod_gini_norm_cum": round(prod_gini_norm_cum, 6),
            "prod_gini_daily_mean": round(sum(prod_gini_series) / horizon, 6),
            "prod_gini_daily_norm_mean": round(sum(prod_gini_norm_series) / horizon, 6),
            "prod_gini_d25": round(prod_gini_series[24], 6),
            "prod_gini_d50": round(prod_gini_series[49], 6),
            "prod_gini_d75": round(prod_gini_series[74], 6),
            "prod_gini_d100": round(prod_gini_series[-1], 6),
            "prod_gini_physical_cum": round(prod_gini_physical_cum, 6),
            "prod_gini_physical_norm_cum": round(prod_gini_physical_norm_cum, 6),
            "net_va_gini_cum": round(net_va_gini_cum, 6),
            "net_va_gini_norm_cum": round(net_va_gini_norm_cum, 6),
            "wealth_gini_deciles": [round(wealth_gini_series[d - 1], 5) for d in range(10, 101, 10)],
            "prod_gini_deciles": [round(prod_gini_series[d - 1], 5) for d in range(10, 101, 10)],
        },
        "specialization": {
            **spec_cum,
            "late_agent_hhi_mean": spec_late["agent_hhi_mean"],
            "late_sector_hhi_weighted": spec_late["sector_hhi_weighted"],
            "late_sector_hhi_norm": spec_late["sector_hhi_norm"],
            "late_city_good_hhi": spec_late["city_good_hhi"],
            "late_krugman_spec": spec_late["krugman_spec"],
            "gross_output_total": int(round(gross_output_total)),
            "gross_output_per_agent_day": round(gross_output_total / (n * horizon), 2),
        },
        "trade": {
            "has_trade": trade_val_total > 0,
            "trade_value_total": int(trade_val_total),
            "trade_units_total": int(trade_units_total),
            "trade_tx_count": int(trade_tx_total),
            "market_value": int(market_val),
            "direct_value": int(direct_val),
            "market_tx_count": int(market_tx),
            "direct_tx_count": int(direct_tx),
            "market_share_value": round(market_share_val, 6) if market_share_val is not None else None,
            "direct_share_value": round(direct_share_val, 6) if direct_share_val is not None else None,
            "market_share_tx": round(market_share_tx, 6) if market_share_tx is not None else None,
            "direct_share_tx": round(direct_share_tx, 6) if direct_share_tx is not None else None,
            "policy_trade_value": int(policy_trade_val),
            "manual_trade_value": int(manual_trade_val),
            "policy_trade_tx_count": int(policy_trade_tx),
            "manual_trade_tx_count": int(manual_trade_tx),
            "policy_trade_share_value": round(policy_trade_share_val, 6) if policy_trade_share_val is not None else None,
            "manual_trade_share_value": round(manual_trade_share_val, 6) if manual_trade_share_val is not None else None,
            "trade_velocity_gdp": round(trade_velocity_gdp, 6),
            "trade_velocity_wealth_daily_mean": round(trade_velocity_wealth_daily_mean, 6),
            "trade_velocity_wealth_cum": round(trade_velocity_wealth_cum, 6),
            "trade_value_per_agent_day": round(trade_value_per_agent_day, 4),
            "trade_velocity_pre_market": vel_pre_market,
            "trade_velocity_post_market": vel_post_market,
            "trade_value_by_good": {TEN_GOODS[i]: int(trade_by_good[i]) for i in range(10)},
        },
        "afterlife": afterlife,
    }


def _audit_worker(args: tuple[str, dict[str, Any] | None]) -> dict[str, Any] | None:
    run_dir_str, corpus_entry = args
    return audit_single_run(Path(run_dir_str), corpus_entry)


# ---------------------------------------------------------------------------
# Feature Extraction & Cohort Statistical Analysis
# ---------------------------------------------------------------------------

METRIC_EXTRACTORS: dict[str, Any] = {
    "wealth_gini_d100": lambda r: r["inequality"]["wealth_gini_d100"],
    "wealth_gini_norm_d100": lambda r: r["inequality"]["wealth_gini_norm_d100"],
    "wealth_gini_mean": lambda r: r["inequality"]["wealth_gini_mean"],
    "wealth_gini_norm_mean": lambda r: r["inequality"]["wealth_gini_norm_mean"],
    "buildings_gini_norm_d100": lambda r: r["inequality"]["buildings_gini_norm_d100"],
    "prod_gini_cum": lambda r: r["inequality"]["prod_gini_cum"],
    "prod_gini_norm_cum": lambda r: r["inequality"]["prod_gini_norm_cum"],
    "prod_gini_daily_mean": lambda r: r["inequality"]["prod_gini_daily_mean"],
    "agent_hhi_mean": lambda r: r["specialization"]["agent_hhi_mean"],
    "agent_hhi_weighted": lambda r: r["specialization"]["agent_hhi_weighted"],
    "sector_hhi_weighted": lambda r: r["specialization"]["sector_hhi_weighted"],
    "sector_hhi_norm": lambda r: r["specialization"]["sector_hhi_norm"],
    "late_sector_hhi_norm": lambda r: r["specialization"]["late_sector_hhi_norm"],
    "city_good_hhi": lambda r: r["specialization"]["city_good_hhi"],
    "krugman_spec": lambda r: r["specialization"]["krugman_spec"],
    "late_krugman_spec": lambda r: r["specialization"]["late_krugman_spec"],
    "trade_velocity_gdp": lambda r: r["trade"]["trade_velocity_gdp"],
    "trade_velocity_wealth_daily_mean": lambda r: r["trade"]["trade_velocity_wealth_daily_mean"],
    "trade_value_per_agent_day": lambda r: r["trade"]["trade_value_per_agent_day"],
    "market_share_value": lambda r: r["trade"]["market_share_value"],
    "direct_share_value": lambda r: r["trade"]["direct_share_value"],
    "policy_trade_share_value": lambda r: r["trade"]["policy_trade_share_value"],
}

OUTCOME_EXTRACTORS: dict[str, Any] = {
    "score_d100": lambda r: r["score_d100"],
    "score_per_agent_d100": lambda r: r["score_per_agent_d100"],
    "act2_multiple": lambda r: r["afterlife"]["act2_multiple"],
    "act2_accel_ratio": lambda r: r["afterlife"]["accel_ratio"],
}


def compute_correlation_matrix(
    runs: list[dict[str, Any]],
    permutations: int = 0,
    seed: int = 20261219,
) -> dict[str, dict[str, Any]]:
    """Compute Spearman correlations between all macro metrics and economic outcomes."""
    out: dict[str, dict[str, Any]] = {}
    for m_idx, (m_name, m_fn) in enumerate(METRIC_EXTRACTORS.items()):
        out[m_name] = {}
        mx = [m_fn(r) for r in runs]
        for o_idx, (o_name, o_fn) in enumerate(OUTCOME_EXTRACTORS.items()):
            oy = [o_fn(r) for r in runs]
            out[m_name][o_name] = spearman_correlation(
                mx, oy, permutations=permutations, seed=seed + m_idx * 31 + o_idx
            )
    return out


def compute_within_stratum_partial_correlations(
    runs: list[dict[str, Any]],
    stratum_fn: Any,
    permutations: int = 1000,
    seed: int = 20261219,
) -> dict[str, dict[str, Any]]:
    """Rank-residualized partial Spearman correlation controlling for discrete strata.

    Within each stratum (e.g. N, or (N, model_family)) with at least 3 valid runs,
    both predictor and outcome are converted to centered within-stratum rank
    percentiles in [-0.5, +0.5], then correlated across the pooled strata.
    """
    out: dict[str, dict[str, Any]] = {}
    for m_idx, (m_name, m_fn) in enumerate(METRIC_EXTRACTORS.items()):
        out[m_name] = {}
        for o_idx, (o_name, o_fn) in enumerate(OUTCOME_EXTRACTORS.items()):
            buckets: dict[Any, list[tuple[float, float]]] = {}
            for r in runs:
                xv = m_fn(r)
                yv = o_fn(r)
                if xv is None or yv is None:
                    continue
                if not (math.isfinite(float(xv)) and math.isfinite(float(yv))):
                    continue
                buckets.setdefault(stratum_fn(r), []).append((float(xv), float(yv)))
            pooled_x: list[float] = []
            pooled_y: list[float] = []
            strata_used = 0
            for pairs in buckets.values():
                if len(pairs) < 3:
                    continue
                strata_used += 1
                rx = average_ranks([p[0] for p in pairs])
                ry = average_ranks([p[1] for p in pairs])
                k = len(pairs)
                # Center within stratum to [-0.5, +0.5]
                pooled_x.extend((v - 0.5 * (k + 1.0)) / k for v in rx)
                pooled_y.extend((v - 0.5 * (k + 1.0)) / k for v in ry)
            res = spearman_correlation(
                pooled_x, pooled_y, permutations=permutations, seed=seed + 500 + m_idx * 31 + o_idx
            )
            res["strata_used"] = strata_used
            out[m_name][o_name] = res
    return out


def compute_quadrant_test(
    runs: list[dict[str, Any]],
    spec_key: str = "krugman_spec",
    ineq_key: str = "wealth_gini_norm_d100",
    within_n_medians: bool = True,
) -> dict[str, Any]:
    """2x2 test of Specialized/Unequal vs Egalitarian/Generalist cities."""
    spec_fn = METRIC_EXTRACTORS[spec_key]
    ineq_fn = METRIC_EXTRACTORS[ineq_key]

    by_n: dict[int, list[dict[str, Any]]] = {}
    for r in runs:
        by_n.setdefault(r["n"], []).append(r)

    if within_n_medians:
        spec_cut = {n: statistics.median(spec_fn(r) for r in grp) for n, grp in by_n.items()}
        ineq_cut = {n: statistics.median(ineq_fn(r) for r in grp) for n, grp in by_n.items()}
    else:
        g_spec = statistics.median(spec_fn(r) for r in runs)
        g_ineq = statistics.median(ineq_fn(r) for r in runs)
        spec_cut = {n: g_spec for n in by_n}
        ineq_cut = {n: g_ineq for n in by_n}

    quads: dict[str, list[dict[str, Any]]] = {
        "specialized_unequal": [],
        "specialized_egalitarian": [],
        "generalist_unequal": [],
        "egalitarian_generalist": [],
    }
    for r in runs:
        hi_spec = spec_fn(r) >= spec_cut[r["n"]]
        hi_ineq = ineq_fn(r) >= ineq_cut[r["n"]]
        if hi_spec and hi_ineq:
            quads["specialized_unequal"].append(r)
        elif hi_spec and not hi_ineq:
            quads["specialized_egalitarian"].append(r)
        elif not hi_spec and hi_ineq:
            quads["generalist_unequal"].append(r)
        else:
            quads["egalitarian_generalist"].append(r)

    summary = {}
    for qname, qruns in quads.items():
        af_mults = [r["afterlife"]["act2_multiple"] for r in qruns if r["afterlife"]["act2_multiple"] is not None]
        accel_cnt = sum(1 for r in qruns if r["afterlife"]["regime"] == "accelerating")
        af_cnt = sum(1 for r in qruns if r["afterlife"]["has_afterlife"])
        fam_counts: dict[str, int] = {}
        for r in qruns:
            fam_counts[r["model_family"]] = fam_counts.get(r["model_family"], 0) + 1
        summary[qname] = {
            "count": len(qruns),
            "afterlife_count": af_cnt,
            "accelerating_count": accel_cnt,
            "accelerating_rate": round(accel_cnt / af_cnt, 4) if af_cnt > 0 else None,
            "score_d100": summarize_dist([r["score_d100"] for r in qruns]),
            "score_per_agent_d100": summarize_dist([r["score_per_agent_d100"] for r in qruns]),
            "act2_multiple": summarize_dist(af_mults),
            "trade_velocity_gdp": summarize_dist([r["trade"]["trade_velocity_gdp"] for r in qruns]),
            "market_share_value": summarize_dist([r["trade"]["market_share_value"] for r in qruns if r["trade"]["market_share_value"] is not None]),
            "family_counts": fam_counts,
        }

    su = quads["specialized_unequal"]
    eg = quads["egalitarian_generalist"]
    se = quads["specialized_egalitarian"]
    gu = quads["generalist_unequal"]

    tests = {
        "specialized_unequal_vs_egalitarian_generalist": {
            "score_d100": mann_whitney_u([r["score_d100"] for r in su], [r["score_d100"] for r in eg]),
            "score_per_agent_d100": mann_whitney_u(
                [r["score_per_agent_d100"] for r in su], [r["score_per_agent_d100"] for r in eg]
            ),
            "act2_multiple": mann_whitney_u(
                [r["afterlife"]["act2_multiple"] for r in su if r["afterlife"]["act2_multiple"] is not None],
                [r["afterlife"]["act2_multiple"] for r in eg if r["afterlife"]["act2_multiple"] is not None],
            ),
        },
        "specialized_egalitarian_vs_egalitarian_generalist": {
            "score_per_agent_d100": mann_whitney_u(
                [r["score_per_agent_d100"] for r in se], [r["score_per_agent_d100"] for r in eg]
            ),
            "act2_multiple": mann_whitney_u(
                [r["afterlife"]["act2_multiple"] for r in se if r["afterlife"]["act2_multiple"] is not None],
                [r["afterlife"]["act2_multiple"] for r in eg if r["afterlife"]["act2_multiple"] is not None],
            ),
        },
        "specialized_egalitarian_vs_specialized_unequal": {
            "score_per_agent_d100": mann_whitney_u(
                [r["score_per_agent_d100"] for r in se], [r["score_per_agent_d100"] for r in su]
            ),
            "act2_multiple": mann_whitney_u(
                [r["afterlife"]["act2_multiple"] for r in se if r["afterlife"]["act2_multiple"] is not None],
                [r["afterlife"]["act2_multiple"] for r in su if r["afterlife"]["act2_multiple"] is not None],
            ),
        },
        "generalist_unequal_vs_egalitarian_generalist": {
            "score_per_agent_d100": mann_whitney_u(
                [r["score_per_agent_d100"] for r in gu], [r["score_per_agent_d100"] for r in eg]
            ),
            "act2_multiple": mann_whitney_u(
                [r["afterlife"]["act2_multiple"] for r in gu if r["afterlife"]["act2_multiple"] is not None],
                [r["afterlife"]["act2_multiple"] for r in eg if r["afterlife"]["act2_multiple"] is not None],
            ),
        },
    }

    return {
        "spec_metric": spec_key,
        "ineq_metric": ineq_key,
        "within_n_medians": within_n_medians,
        "cutoffs_by_n": {
            str(n): {"spec": round(spec_cut[n], 5), "ineq": round(ineq_cut[n], 5)}
            for n in sorted(by_n)
        },
        "quadrants": summary,
        "mann_whitney_tests": tests,
    }


def summarize_group_profile(runs: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute full macroeconomic profile for any group of runs (family, model, N, or regime)."""
    if not runs:
        return {"count": 0, "afterlife_count": 0}
    af_runs = [r for r in runs if r["afterlife"]["has_afterlife"]]
    af_mults = [r["afterlife"]["act2_multiple"] for r in af_runs if r["afterlife"]["act2_multiple"] is not None]
    trade_runs = [r for r in runs if r["trade"]["has_trade"]]
    regimes: dict[str, int] = {}
    for r in af_runs:
        reg = r["afterlife"]["regime"]
        regimes[reg] = regimes.get(reg, 0) + 1

    # Aggregate 10-good per-good HHI medians
    per_good_hhi_norm_med = {}
    for g in TEN_GOODS:
        vals = [r["specialization"]["per_good_hhi_norm"][g] for r in runs if r["specialization"]["per_good_hhi_norm"][g] is not None]
        per_good_hhi_norm_med[g] = round(statistics.median(vals), 4) if vals else None

    return {
        "count": len(runs),
        "afterlife_count": len(af_runs),
        "trade_active_count": len(trade_runs),
        "market_monument_count": sum(1 for r in runs if r["has_market_monument"]),
        "n_distribution": {str(nv): sum(1 for r in runs if r["n"] == nv) for nv in MULTI_AGENT_NS if any(r["n"] == nv for r in runs)},
        "regimes": regimes,
        "score_d100": summarize_dist([r["score_d100"] for r in runs]),
        "score_per_agent_d100": summarize_dist([r["score_per_agent_d100"] for r in runs]),
        "act2_multiple": summarize_dist(af_mults),
        "wealth_gini_d100": summarize_dist([r["inequality"]["wealth_gini_d100"] for r in runs]),
        "wealth_gini_norm_d100": summarize_dist([r["inequality"]["wealth_gini_norm_d100"] for r in runs]),
        "wealth_gini_mean": summarize_dist([r["inequality"]["wealth_gini_mean"] for r in runs]),
        "buildings_gini_norm_d100": summarize_dist([r["inequality"]["buildings_gini_norm_d100"] for r in runs]),
        "prod_gini_cum": summarize_dist([r["inequality"]["prod_gini_cum"] for r in runs]),
        "prod_gini_norm_cum": summarize_dist([r["inequality"]["prod_gini_norm_cum"] for r in runs]),
        "agent_hhi_mean": summarize_dist([r["specialization"]["agent_hhi_mean"] for r in runs]),
        "sector_hhi_weighted": summarize_dist([r["specialization"]["sector_hhi_weighted"] for r in runs]),
        "sector_hhi_norm": summarize_dist([r["specialization"]["sector_hhi_norm"] for r in runs]),
        "late_sector_hhi_norm": summarize_dist([r["specialization"]["late_sector_hhi_norm"] for r in runs]),
        "city_good_hhi": summarize_dist([r["specialization"]["city_good_hhi"] for r in runs]),
        "krugman_spec": summarize_dist([r["specialization"]["krugman_spec"] for r in runs]),
        "late_krugman_spec": summarize_dist([r["specialization"]["late_krugman_spec"] for r in runs]),
        "trade_velocity_gdp": summarize_dist([r["trade"]["trade_velocity_gdp"] for r in runs]),
        "trade_velocity_wealth_daily_mean": summarize_dist([r["trade"]["trade_velocity_wealth_daily_mean"] for r in runs]),
        "trade_value_per_agent_day": summarize_dist([r["trade"]["trade_value_per_agent_day"] for r in runs]),
        "market_share_value": summarize_dist([r["trade"]["market_share_value"] for r in trade_runs]),
        "direct_share_value": summarize_dist([r["trade"]["direct_share_value"] for r in trade_runs]),
        "policy_trade_share_value": summarize_dist([r["trade"]["policy_trade_share_value"] for r in trade_runs]),
        "per_good_hhi_norm_median": per_good_hhi_norm_med,
    }


def analyze_market_monument_natural_experiment(runs: list[dict[str, Any]]) -> dict[str, Any]:
    """Paired pre-Market vs post-Market trade velocity comparison."""
    paired = [
        r for r in runs
        if r["has_market_monument"]
        and r["trade"]["trade_velocity_pre_market"] is not None
        and r["trade"]["trade_velocity_post_market"] is not None
    ]
    pre_vals = [r["trade"]["trade_velocity_pre_market"] for r in paired]
    post_vals = [r["trade"]["trade_velocity_post_market"] for r in paired]
    ratios = [
        (post / pre) for pre, post in zip(pre_vals, post_vals) if pre > 0
    ]
    increases = sum(1 for pre, post in zip(pre_vals, post_vals) if post > pre)
    no_market = [r for r in runs if not r["has_market_monument"]]
    return {
        "cities_with_market": sum(1 for r in runs if r["has_market_monument"]),
        "cities_without_market": len(no_market),
        "paired_cities_count": len(paired),
        "post_gt_pre_count": increases,
        "post_gt_pre_rate": round(increases / len(paired), 4) if paired else None,
        "pre_market_velocity_daily": summarize_dist(pre_vals),
        "post_market_velocity_daily": summarize_dist(post_vals),
        "post_to_pre_ratio": summarize_dist(ratios),
        "with_market_trade_velocity_gdp": summarize_dist(
            [r["trade"]["trade_velocity_gdp"] for r in runs if r["has_market_monument"]]
        ),
        "without_market_trade_velocity_gdp": summarize_dist(
            [r["trade"]["trade_velocity_gdp"] for r in no_market]
        ),
        "with_vs_without_market_mwu": mann_whitney_u(
            [r["trade"]["trade_velocity_gdp"] for r in runs if r["has_market_monument"]],
            [r["trade"]["trade_velocity_gdp"] for r in no_market],
        ),
        "market_completion_day": summarize_dist(
            [r["market_monument_day"] for r in runs if r["market_monument_day"] is not None]
        ),
    }


def analyze_good_level_macro(runs: list[dict[str, Any]]) -> dict[str, Any]:
    """Summarize sectoral concentration (HHI) and trade share for each of the 10 goods."""
    total_trade_all = sum(r["trade"]["trade_value_total"] for r in runs)
    out = {}
    for g in TEN_GOODS:
        hhi_raw = [r["specialization"]["per_good_hhi"][g] for r in runs if r["specialization"]["per_good_hhi"][g] is not None]
        hhi_norm = [r["specialization"]["per_good_hhi_norm"][g] for r in runs if r["specialization"]["per_good_hhi_norm"][g] is not None]
        shares = [r["specialization"]["good_value_shares"][g] for r in runs]
        trade_g = sum(r["trade"]["trade_value_by_good"][g] for r in runs)
        out[g] = {
            "reference_price": PRICE[g],
            "active_cities": len(hhi_raw),
            "hhi_raw": summarize_dist(hhi_raw),
            "hhi_norm": summarize_dist(hhi_norm),
            "city_output_share": summarize_dist(shares),
            "total_trade_value": int(trade_g),
            "share_of_all_trade_value": round(trade_g / total_trade_all, 6) if total_trade_all > 0 else 0.0,
        }
    return out


# ---------------------------------------------------------------------------
# Full Archive Orchestrator
# ---------------------------------------------------------------------------

def run_full_audit(
    runs_dir: Path = DEFAULT_RUNS_DIR,
    corpus_path: Path = DEFAULT_CORPUS_PATH,
    workers: int = 4,
    permutations: int = 1000,
) -> dict[str, Any]:
    """Run complete macroeconomic audit across all multi-agent runs in Eridu-e11."""
    t0 = time.time()
    corpus = json.loads(corpus_path.read_text(encoding="utf-8"))
    corpus_runs = corpus.get("runs", [])
    corpus_by_name = {r["name"]: r for r in corpus_runs}
    corpus_multi_names = sorted(r["name"] for r in corpus_runs if int(r.get("n", 0)) >= 2)
    corpus_solo_names = sorted(r["name"] for r in corpus_runs if int(r.get("n", 0)) == 1)

    candidate_dirs = sorted(
        p for p in runs_dir.iterdir()
        if p.is_dir() and (p / "run.sqlite").is_file()
    )
    tasks = [(str(p), corpus_by_name.get(p.name)) for p in candidate_dirs]

    results: list[dict[str, Any]] = []
    if workers > 1 and len(tasks) > 4:
        with ProcessPoolExecutor(max_workers=workers) as ex:
            for item in ex.map(_audit_worker, tasks):
                if item is not None:
                    results.append(item)
    else:
        for task in tasks:
            item = _audit_worker(task)
            if item is not None:
                results.append(item)

    results.sort(key=lambda r: (r["n"], r["model_family"], r["model"], r["name"]))

    # Verify conservation & corpus alignment
    max_recon_err_all = max(
        (r["max_wealth_recon_err"] for r in results if r["max_wealth_recon_err"] is not None),
        default=0,
    )
    max_trade_bal_err_all = max((r["trade_balance_err"] for r in results), default=0)
    v11_runs = [r for r in results if r["in_v11_corpus"]]
    v11_d100_mismatches = [r["name"] for r in v11_runs if r["corpus_d100_match"] is False]
    v11_af_mismatches = [
        r["name"] for r in v11_runs
        if r["afterlife"]["corpus_afterlife_match"] is False
    ]

    # Cohort breakdowns
    by_n: dict[str, Any] = {}
    for nv in MULTI_AGENT_NS:
        grp = [r for r in results if r["n"] == nv]
        if grp:
            by_n[str(nv)] = {
                "profile": summarize_group_profile(grp),
                "correlations": compute_correlation_matrix(grp, permutations=permutations),
            }

    by_family: dict[str, Any] = {}
    for fam in FAMILY_ORDER:
        grp = [r for r in results if r["model_family"] == fam]
        if grp:
            by_family[fam] = {
                "profile": summarize_group_profile(grp),
                "correlations": compute_correlation_matrix(grp, permutations=permutations),
                "partial_within_n": compute_within_stratum_partial_correlations(
                    grp, lambda r: r["n"], permutations=permutations
                ),
                "quadrant_test": compute_quadrant_test(grp, "krugman_spec", "wealth_gini_norm_d100", within_n_medians=True),
            }
        else:
            by_family[fam] = {
                "profile": {"count": 0, "afterlife_count": 0},
                "note": "Zero archived runs found for xAI in Eridu-e11/runs/ or Eridu-e11/docs/eridu-v11-corpus.json.",
                "correlations": {},
            }

    by_model: dict[str, Any] = {}
    for mname in sorted({r["model"] for r in results}):
        grp = [r for r in results if r["model"] == mname]
        by_model[mname] = {
            "model_family": grp[0]["model_family"],
            "profile": summarize_group_profile(grp),
        }

    by_regime: dict[str, Any] = {}
    for reg in ("accelerating", "linear", "decelerating", "stalled", "reversal", "none"):
        grp = [r for r in results if r["afterlife"]["regime"] == reg]
        if grp:
            by_regime[reg] = summarize_group_profile(grp)

    by_framing: dict[str, Any] = {}
    for fr in ("standard", "contrib", "playbook_gen", "policyonly"):
        grp = [r for r in results if r["framing"] == fr]
        if grp:
            by_framing[fr] = summarize_group_profile(grp)

    # Inequality dynamics over Act I (Days 10..100) across all runs and by family
    inequality_trajectory = {}
    for label, grp in [("all", results)] + [(f, [r for r in results if r["model_family"] == f]) for f in FAMILY_ORDER if any(r["model_family"] == f for r in results)]:
        dec_w = []
        dec_p = []
        for idx in range(10):
            dec_w.append(round(statistics.median(r["inequality"]["wealth_gini_deciles"][idx] for r in grp), 5))
            dec_p.append(round(statistics.median(r["inequality"]["prod_gini_deciles"][idx] for r in grp), 5))
        inequality_trajectory[label] = {
            "days": list(range(10, 101, 10)),
            "median_wealth_gini": dec_w,
            "median_prod_gini": dec_p,
        }

    # Notable exemplar cities (highest score, highest Act II multiple, highest specialization, highest/lowest Gini, highest trade velocity)
    def _pick(fn: Any, reverse: bool = True, subset: list[dict[str, Any]] | None = None, k: int = 5) -> list[dict[str, Any]]:
        pool = [r for r in (subset if subset is not None else results) if fn(r) is not None]
        ranked = sorted(pool, key=fn, reverse=reverse)[:k]
        return [
            {
                "name": r["name"],
                "model": r["model"],
                "model_family": r["model_family"],
                "n": r["n"],
                "score_d100": r["score_d100"],
                "score_per_agent_d100": r["score_per_agent_d100"],
                "act2_multiple": r["afterlife"]["act2_multiple"],
                "regime": r["afterlife"]["regime"],
                "wealth_gini_d100": r["inequality"]["wealth_gini_d100"],
                "wealth_gini_norm_d100": r["inequality"]["wealth_gini_norm_d100"],
                "prod_gini_cum": r["inequality"]["prod_gini_cum"],
                "sector_hhi_norm": r["specialization"]["sector_hhi_norm"],
                "krugman_spec": r["specialization"]["krugman_spec"],
                "agent_hhi_mean": r["specialization"]["agent_hhi_mean"],
                "trade_velocity_gdp": r["trade"]["trade_velocity_gdp"],
                "market_share_value": r["trade"]["market_share_value"],
            }
            for r in ranked
        ]

    exemplars = {
        "top_score_d100": _pick(lambda r: r["score_d100"], True, k=8),
        "top_act2_multiple": _pick(lambda r: r["afterlife"]["act2_multiple"], True, k=8),
        "most_specialized_krugman": _pick(lambda r: r["specialization"]["krugman_spec"], True, k=8),
        "most_specialized_sector_hhi_norm": _pick(lambda r: r["specialization"]["sector_hhi_norm"], True, k=8),
        "most_unequal_wealth_gini_norm": _pick(lambda r: r["inequality"]["wealth_gini_norm_d100"], True, k=8),
        "most_egalitarian_top_performers": _pick(
            lambda r: r["inequality"]["wealth_gini_norm_d100"],
            False,
            subset=[r for r in results if r["score_per_agent_d100"] >= 100000],
            k=8,
        ),
        "highest_trade_velocity_gdp": _pick(lambda r: r["trade"]["trade_velocity_gdp"], True, k=8),
    }

    # Sensitivity cohort excluding the 3 non-standard ablation/playbook runs
    frontier_std_contrib = [r for r in results if r["framing"] in ("standard", "contrib")]

    elapsed = round(time.time() - t0, 2)

    return {
        "schema_version": "eridu-s7-macro-economy-1.0",
        "elapsed_seconds": elapsed,
        "goods": list(TEN_GOODS),
        "reference_prices": PRICE,
        "archive_integrity": {
            "total_run_sqlite_scanned": len(candidate_dirs),
            "multi_agent_complete_runs": len(results),
            "multi_agent_with_afterlife": sum(1 for r in results if r["afterlife"]["has_afterlife"]),
            "v11_corpus_total_runs": len(corpus_runs),
            "v11_corpus_solo_runs": len(corpus_solo_names),
            "v11_corpus_multi_agent_runs": len(corpus_multi_names),
            "v11_corpus_multi_agent_matched": len(v11_runs),
            "v11_corpus_d100_score_mismatches": v11_d100_mismatches,
            "v11_corpus_afterlife_mismatches": v11_af_mismatches,
            "max_wealth_reconstruction_error": max_recon_err_all,
            "max_trade_balance_error": max_trade_bal_err_all,
            "xai_archived_runs": sum(1 for r in results if r["model_family"] == "xAI"),
        },
        "overall": {
            "profile": summarize_group_profile(results),
            "correlations": compute_correlation_matrix(results, permutations=permutations),
            "partial_within_n": compute_within_stratum_partial_correlations(
                results, lambda r: r["n"], permutations=permutations
            ),
            "partial_within_n_and_family": compute_within_stratum_partial_correlations(
                results, lambda r: (r["n"], r["model_family"]), permutations=permutations
            ),
            "quadrant_test_krugman_vs_wealth_gini": compute_quadrant_test(
                results, "krugman_spec", "wealth_gini_norm_d100", within_n_medians=True
            ),
            "quadrant_test_sector_hhi_vs_wealth_gini": compute_quadrant_test(
                results, "sector_hhi_norm", "wealth_gini_norm_d100", within_n_medians=True
            ),
            "quadrant_test_agent_hhi_vs_wealth_gini": compute_quadrant_test(
                results, "agent_hhi_mean", "wealth_gini_norm_d100", within_n_medians=True
            ),
            "quadrant_test_krugman_vs_prod_gini": compute_quadrant_test(
                results, "krugman_spec", "prod_gini_norm_cum", within_n_medians=True
            ),
        },
        "cohorts": {
            "v11_corpus_multi_agent": {
                "profile": summarize_group_profile(v11_runs),
                "correlations": compute_correlation_matrix(v11_runs, permutations=permutations),
                "partial_within_n": compute_within_stratum_partial_correlations(
                    v11_runs, lambda r: r["n"], permutations=permutations
                ),
                "quadrant_test_krugman_vs_wealth_gini": compute_quadrant_test(
                    v11_runs, "krugman_spec", "wealth_gini_norm_d100", within_n_medians=True
                ),
            },
            "frontier_standard_and_contrib": {
                "profile": summarize_group_profile(frontier_std_contrib),
                "correlations": compute_correlation_matrix(frontier_std_contrib, permutations=permutations),
                "partial_within_n": compute_within_stratum_partial_correlations(
                    frontier_std_contrib, lambda r: r["n"], permutations=permutations
                ),
            },
        },
        "by_n": by_n,
        "by_family": by_family,
        "by_model": by_model,
        "by_regime": by_regime,
        "by_framing": by_framing,
        "good_level_macro": analyze_good_level_macro(results),
        "market_monument_experiment": analyze_market_monument_natural_experiment(results),
        "inequality_trajectory": inequality_trajectory,
        "exemplars": exemplars,
        "runs": results,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Project ERiDU macroeconomic inequality, specialization, and trade audit.")
    parser.add_argument("--runs-dir", type=Path, default=DEFAULT_RUNS_DIR)
    parser.add_argument("--corpus", type=Path, default=DEFAULT_CORPUS_PATH)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_JSON)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--permutations", type=int, default=1000)
    args = parser.parse_args()

    payload = run_full_audit(
        runs_dir=args.runs_dir,
        corpus_path=args.corpus,
        workers=max(1, args.workers),
        permutations=max(0, args.permutations),
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, indent=2, sort_keys=False) + "\n", encoding="utf-8")

    integ = payload["archive_integrity"]
    print(
        f"Macro economy audit complete in {payload['elapsed_seconds']}s: "
        f"{integ['multi_agent_complete_runs']} multi-agent runs "
        f"({integ['multi_agent_with_afterlife']} Act II continuations, "
        f"{integ['v11_corpus_multi_agent_matched']}/{integ['v11_corpus_multi_agent_runs']} v11 corpus matched, "
        f"max_wealth_err={integ['max_wealth_reconstruction_error']}, "
        f"max_trade_bal_err={integ['max_trade_balance_error']})."
    )
    print(f"Saved: {args.out}")


if __name__ == "__main__":
    main()
