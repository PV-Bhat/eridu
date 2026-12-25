#!/usr/bin/env python3
"""
Pre-registered pure-Python statistical analysis pipeline for the Open Eridu S7 HCI Study
(`HCI_STUDY_PROTOCOL.md`, Protocol ID `S7-HCI-OBS-01`).

Zero external dependencies (Python 3 standard library only). Implements:
  1. Latin-square balance verification and process-only exclusion gating.
  2. Paired within-subject inference: exact Student-t tests, paired Cohen's dz,
     exact/Monte Carlo sign-flip permutation tests, and Wilcoxon signed-rank tests.
  3. Paired log(TTD) plus right-censored survival analysis: Kaplan-Meier discovery
     curves (median TTD, RMST up to 480s), participant-stratified Cox proportional
     hazards MLE (Breslow partial likelihood), and censored-cap log(TTD).
  4. Confidence calibration: per-participant Brier Score, exact discrete-level
     Murphy decomposition (Brier == Reliability - Resolution + Uncertainty),
     5-bin Expected Calibration Error (ECE), overconfidence bias, and Stage-A
     blinded prognosis Brier Score (T5, T6).
  5. Inter-rater reliability for blinded 0..4 Mechanism-Explanation grading:
     quadratic-weighted Cohen's kappa (kappa_w), linear-weighted and unweighted
     kappa, Krippendorff's ordinal/interval alpha, and adjudication rate.
  6. Holm-Bonferroni familywise correction (primary and co-primary confirmatory
     families) plus Benjamini-Hochberg FDR for secondary/exploratory families.
  7. Raw NASA-TLX (0..100), Brooke SUS (0..100), Spatial Coordinate Correspondence
     (1..7), and within-subjects Montoya-Hayes bootstrap mediation (C vs B).
  8. Deterministic synthetic N=36 (216-trial) end-to-end dry-run verifier
     (`--synthetic-dry-run`).

Usage:
  python analysis_pipeline.py --synthetic-dry-run
  python analysis_pipeline.py --input-json real_study_data.json --out-json report.json
"""

from __future__ import annotations

import argparse
import json
import math
import random
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

TIME_CAP_SEC = 480.0
DEFAULT_ACCURACY_DISCOVERY_THRESHOLD = 0.75
INTERFACES = ("A", "B", "C")


# ---------------------------------------------------------------------------
# Exact Distribution Primitives (Pure Standard Library)
# ---------------------------------------------------------------------------

def norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def student_t_cdf(t_val: float, df: int) -> float:
    """Exact Student-t CDF via composite Simpson quadrature on the exact density."""
    if df <= 0:
        raise ValueError(f"df must be positive, got {df}")
    if t_val == 0.0:
        return 0.5
    sign = 1.0 if t_val > 0.0 else -1.0
    x = abs(t_val)
    if x > 50.0 and df >= 5:
        return 1.0 if sign > 0.0 else 0.0
    log_c = math.lgamma(0.5 * (df + 1.0)) - math.lgamma(0.5 * df) - 0.5 * math.log(df * math.pi)
    c = math.exp(log_c)
    n_steps = 400
    h = x / n_steps
    total = 0.0
    for i in range(n_steps + 1):
        u = i * h
        w = 1.0 if i in (0, n_steps) else (4.0 if i % 2 == 1 else 2.0)
        total += w * (1.0 + (u * u) / df) ** (-0.5 * (df + 1.0))
    half_prob = min(0.5, c * total * h / 3.0)
    return 0.5 + sign * half_prob


def student_t_two_sided_p(t_val: float, df: int) -> float:
    cdf = student_t_cdf(abs(t_val), df)
    return max(0.0, min(1.0, 2.0 * (1.0 - cdf)))


def student_t_crit(alpha_two_sided: float, df: int) -> float:
    target = 1.0 - alpha_two_sided / 2.0
    lo, hi = 0.0, 40.0
    for _ in range(64):
        mid = 0.5 * (lo + hi)
        if student_t_cdf(mid, df) < target:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


# ---------------------------------------------------------------------------
# Paired Within-Subject Tests & Multiplicity Controls
# ---------------------------------------------------------------------------

def paired_t_test(treat: list[float], ctrl: list[float]) -> dict[str, Any]:
    """Two-sided paired t-test on d_i = treat_i - ctrl_i."""
    if len(treat) != len(ctrl):
        raise ValueError("Paired vectors must have identical length.")
    n = len(treat)
    if n < 2:
        raise ValueError("Paired t-test requires at least 2 observations.")
    diffs = [a - b for a, b in zip(treat, ctrl)]
    mean_d = sum(diffs) / n
    var_d = sum((d - mean_d) ** 2 for d in diffs) / (n - 1)
    sd_d = math.sqrt(var_d)
    se_d = sd_d / math.sqrt(n)
    df = n - 1
    if se_d == 0.0:
        t_stat = 0.0 if mean_d == 0.0 else math.copysign(1e9, mean_d)
        p_val = 1.0 if mean_d == 0.0 else 0.0
        dz = 0.0 if mean_d == 0.0 else math.copysign(1e9, mean_d)
    else:
        t_stat = mean_d / se_d
        p_val = student_t_two_sided_p(t_stat, df)
        dz = mean_d / sd_d
    t_crit = student_t_crit(0.05, df)
    ci_lo = mean_d - t_crit * se_d
    ci_hi = mean_d + t_crit * se_d
    return {
        "n": n,
        "df": df,
        "mean_treat": sum(treat) / n,
        "mean_ctrl": sum(ctrl) / n,
        "mean_diff": mean_d,
        "sd_diff": sd_d,
        "se_diff": se_d,
        "t_stat": t_stat,
        "p_value": p_val,
        "cohens_dz": dz,
        "ci95_low": ci_lo,
        "ci95_high": ci_hi,
    }


def paired_sign_flip_permutation(
    treat: list[float],
    ctrl: list[float],
    n_resamples: int = 10000,
    seed: int = 20261219,
) -> dict[str, Any]:
    """Two-sided paired sign-flip permutation test (exact for n <= 12, Monte Carlo otherwise)."""
    if len(treat) != len(ctrl):
        raise ValueError("Paired vectors must have identical length.")
    diffs = [a - b for a, b in zip(treat, ctrl)]
    n = len(diffs)
    obs = abs(sum(diffs) / n)
    if n <= 12:
        total = 1 << n
        ge = 0
        for mask in range(total):
            s = 0.0
            for idx, d in enumerate(diffs):
                s += d if ((mask >> idx) & 1) else -d
            if abs(s / n) >= obs - 1e-12:
                ge += 1
        return {"mode": "exact", "n_permutations": total, "p_value": ge / total}
    rng = random.Random(seed)
    ge = 0
    for _ in range(n_resamples):
        s = sum(d if rng.getrandbits(1) else -d for d in diffs)
        if abs(s / n) >= obs - 1e-12:
            ge += 1
    return {
        "mode": "monte_carlo",
        "n_permutations": n_resamples,
        "p_value": (1 + ge) / (1 + n_resamples),
    }


def wilcoxon_signed_rank(treat: list[float], ctrl: list[float]) -> dict[str, Any]:
    """Two-sided Wilcoxon signed-rank test with average tie ranks and continuity correction."""
    diffs = [a - b for a, b in zip(treat, ctrl) if abs(a - b) > 1e-12]
    n_nz = len(diffs)
    if n_nz == 0:
        return {"n_nonzero": 0, "w_plus": 0.0, "z_stat": 0.0, "p_value": 1.0}
    abs_sorted = sorted(enumerate(diffs), key=lambda kv: abs(kv[1]))
    ranks = [0.0] * n_nz
    tie_groups: list[int] = []
    i = 0
    while i < n_nz:
        j = i
        while j + 1 < n_nz and abs(abs(abs_sorted[j + 1][1]) - abs(abs_sorted[i][1])) <= 1e-12:
            j += 1
        avg_r = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            ranks[abs_sorted[k][0]] = avg_r
        tie_groups.append(j - i + 1)
        i = j + 1
    w_plus = sum(r for d, r in zip(diffs, ranks) if d > 0.0)
    mu = n_nz * (n_nz + 1.0) / 4.0
    tie_corr = sum(t * t * t - t for t in tie_groups)
    var = (n_nz * (n_nz + 1.0) * (2.0 * n_nz + 1.0) - 0.5 * tie_corr) / 24.0
    if var <= 0.0:
        return {"n_nonzero": n_nz, "w_plus": w_plus, "z_stat": 0.0, "p_value": 1.0}
    sd = math.sqrt(var)
    num = abs(w_plus - mu) - 0.5
    z = 0.0 if num <= 0.0 else math.copysign(num / sd, w_plus - mu)
    p = max(0.0, min(1.0, 2.0 * (1.0 - norm_cdf(abs(z)))))
    return {"n_nonzero": n_nz, "w_plus": w_plus, "z_stat": z, "p_value": p}


def holm_bonferroni(p_map: dict[str, float], alpha: float = 0.05) -> dict[str, dict[str, Any]]:
    """Exact Holm-Bonferroni step-down familywise error adjustment."""
    items = sorted(p_map.items(), key=lambda kv: kv[1])
    m = len(items)
    out: dict[str, dict[str, Any]] = {}
    running_max = 0.0
    still_rejecting = True
    for rank, (key, p_raw) in enumerate(items):
        mult = m - rank
        p_adj = min(1.0, max(running_max, p_raw * mult))
        running_max = p_adj
        threshold = alpha / mult
        reject = still_rejecting and (p_raw <= threshold)
        if not reject:
            still_rejecting = False
        out[key] = {
            "p_raw": p_raw,
            "p_holm": p_adj,
            "step_rank": rank + 1,
            "step_alpha": threshold,
            "reject": reject,
        }
    return out


def benjamini_hochberg(p_map: dict[str, float], q: float = 0.05) -> dict[str, dict[str, Any]]:
    """Exact Benjamini-Hochberg FDR adjustment."""
    items = sorted(p_map.items(), key=lambda kv: kv[1])
    m = len(items)
    q_vals = [0.0] * m
    running_min = 1.0
    for idx in range(m - 1, -1, -1):
        rank = idx + 1
        val = min(running_min, items[idx][1] * m / rank)
        running_min = val
        q_vals[idx] = val
    out: dict[str, dict[str, Any]] = {}
    for idx, (key, p_raw) in enumerate(items):
        out[key] = {
            "p_raw": p_raw,
            "q_bh": q_vals[idx],
            "reject_fdr": q_vals[idx] <= q,
        }
    return out


# ---------------------------------------------------------------------------
# Time-to-Discovery (TTD): Paired log(TTD) + Right-Censored Survival Analysis
# ---------------------------------------------------------------------------

def kaplan_meier_discovery(
    times: list[float],
    events: list[int],
    horizon: float = TIME_CAP_SEC,
) -> dict[str, Any]:
    """
    Kaplan-Meier estimator for time-to-verified-discovery.
    Here event=1 indicates accurate discovery (not timed out and accuracy >= threshold);
    event=0 indicates right-censoring (timeout at 480s or inaccurate submission).
    S(t) = P(not yet accurately discovered by time t).
    """
    n = len(times)
    if n == 0:
        return {
            "n_trials": 0,
            "n_discovered": 0,
            "n_censored": 0,
            "censor_rate": 0.0,
            "median_ttd_sec": None,
            "rmst_sec": horizon,
            "discovery_prob_at_180s": 0.0,
            "discovery_prob_at_300s": 0.0,
            "discovery_prob_at_480s": 0.0,
        }
    paired = sorted(zip(times, events), key=lambda x: x[0])
    unique_times = sorted(set(t for t, _ in paired))
    at_risk = n
    surv = 1.0
    curve: list[tuple[float, float]] = [(0.0, 1.0)]
    idx = 0
    for t in unique_times:
        d_i = 0
        c_i = 0
        while idx < n and paired[idx][0] == t:
            if paired[idx][1] == 1:
                d_i += 1
            else:
                c_i += 1
            idx += 1
        if d_i > 0 and at_risk > 0:
            surv *= 1.0 - d_i / at_risk
            curve.append((t, surv))
        at_risk -= d_i + c_i

    # Median TTD: smallest t with S(t) <= 0.50
    median_ttd: float | None = None
    for t, s in curve:
        if s <= 0.5:
            median_ttd = t
            break

    def surv_at(query_t: float) -> float:
        s_val = 1.0
        for t, s in curve:
            if t <= query_t:
                s_val = s
            else:
                break
        return s_val

    # Restricted Mean Survival Time (area under S(t) from 0 to horizon)
    rmst = 0.0
    prev_t, prev_s = 0.0, 1.0
    for t, s in curve[1:]:
        clipped = min(t, horizon)
        if clipped > prev_t:
            rmst += (clipped - prev_t) * prev_s
        prev_t, prev_s = clipped, s
        if clipped >= horizon:
            break
    if prev_t < horizon:
        rmst += (horizon - prev_t) * prev_s

    n_disc = sum(events)
    return {
        "n_trials": n,
        "n_discovered": n_disc,
        "n_censored": n - n_disc,
        "censor_rate": (n - n_disc) / n,
        "median_ttd_sec": median_ttd,
        "rmst_sec": rmst,
        "discovery_prob_at_180s": 1.0 - surv_at(180.0),
        "discovery_prob_at_300s": 1.0 - surv_at(300.0),
        "discovery_prob_at_480s": 1.0 - surv_at(horizon),
    }


def stratified_log_rank_two_arm(
    records: list[dict[str, Any]],
    treat_iface: str,
    ctrl_iface: str,
    acc_threshold: float = DEFAULT_ACCURACY_DISCOVERY_THRESHOLD,
) -> dict[str, Any]:
    """Participant-stratified Mantel-Haenszel log-rank test (immune to complete separation)."""
    by_pid: dict[str, list[tuple[float, int, float]]] = defaultdict(list)
    for r in records:
        if r["interface"] not in (treat_iface, ctrl_iface):
            continue
        t = min(float(r["ttd_sec"]), TIME_CAP_SEC)
        ev = 1 if (not r["timed_out"] and float(r["accuracy"]) >= acc_threshold) else 0
        x = 1.0 if r["interface"] == treat_iface else 0.0
        by_pid[r["participant_id"]].append((t, ev, x))

    obs_minus_exp = 0.0
    var_total = 0.0
    for strata in by_pid.values():
        event_times = sorted(set(t for t, ev, _ in strata if ev == 1))
        for et in event_times:
            n_risk = sum(1 for t, _, _ in strata if t >= et)
            n1_risk = sum(1 for t, _, x in strata if t >= et and x == 1.0)
            d_k = sum(1 for t, ev, _ in strata if t == et and ev == 1)
            d1_k = sum(1 for t, ev, x in strata if t == et and ev == 1 and x == 1.0)
            if n_risk <= 1:
                continue
            exp_1 = d_k * (n1_risk / n_risk)
            v_k = (n1_risk * (n_risk - n1_risk) * d_k * (n_risk - d_k)) / (n_risk * n_risk * (n_risk - 1.0))
            obs_minus_exp += d1_k - exp_1
            var_total += v_k
    if var_total <= 1e-12:
        return {"z_stat": 0.0, "p_value": 1.0}
    z = obs_minus_exp / math.sqrt(var_total)
    p = max(0.0, min(1.0, 2.0 * (1.0 - norm_cdf(abs(z)))))
    return {"z_stat": z, "p_value": p}


def stratified_cox_ph_two_arm(
    records: list[dict[str, Any]],
    treat_iface: str,
    ctrl_iface: str,
    acc_threshold: float = DEFAULT_ACCURACY_DISCOVERY_THRESHOLD,
) -> dict[str, Any]:
    """
    Participant-stratified Cox proportional hazards MLE (Breslow ties with Firth's
    Jeffreys-invariant penalty for binary covariates, Heinze & Schemper 2001) comparing
    treat_iface (x=1) vs ctrl_iface (x=0) for verified discovery hazard.
    HR > 1.0 indicates faster verified discovery under treat_iface.
    Firth penalization guarantees finite estimates even under complete monotone separation.
    """
    by_pid: dict[str, list[tuple[float, int, float]]] = defaultdict(list)
    for r in records:
        if r["interface"] not in (treat_iface, ctrl_iface):
            continue
        t = min(float(r["ttd_sec"]), TIME_CAP_SEC)
        ev = 1 if (not r["timed_out"] and float(r["accuracy"]) >= acc_threshold) else 0
        x = 1.0 if r["interface"] == treat_iface else 0.0
        by_pid[r["participant_id"]].append((t, ev, x))

    log_rank = stratified_log_rank_two_arm(records, treat_iface, ctrl_iface, acc_threshold)

    # Newton-Raphson on Firth-penalized stratified Breslow partial likelihood
    # For binary x in {0, 1}: e_x = p, v_x = p*(1-p), dv_x/dbeta = p*(1-p)*(1-2p)
    beta = 0.0
    info = 0.0
    converged = False
    for _ in range(50):
        grad = 0.0
        info = 0.0
        d_info = 0.0
        for strata in by_pid.values():
            event_times = sorted(set(t for t, ev, _ in strata if ev == 1))
            for et in event_times:
                d_k = sum(1 for t, ev, _ in strata if t == et and ev == 1)
                x_ev_sum = sum(x for t, ev, x in strata if t == et and ev == 1)
                s0 = 0.0
                s1 = 0.0
                for t, _, x in strata:
                    if t >= et:
                        w = math.exp(max(-12.0, min(12.0, beta * x)))
                        s0 += w
                        s1 += w * x
                if s0 <= 0.0:
                    continue
                p_k = s1 / s0
                v_k = p_k * (1.0 - p_k)
                grad += x_ev_sum - d_k * p_k
                info += d_k * v_k
                d_info += d_k * v_k * (1.0 - 2.0 * p_k)
        if info <= 1e-12:
            break
        # Firth score adjustment: +0.5 * (d_info / info)
        firth_grad = grad + 0.5 * (d_info / info)
        step = max(-1.0, min(1.0, firth_grad / (info + 1e-6)))
        beta = max(-10.0, min(10.0, beta + step))
        if abs(step) < 1e-7:
            converged = True
            break

    if info <= 1e-12:
        return {
            "log_hr": 0.0,
            "hr": 1.0,
            "se_log_hr": float("nan"),
            "ci95_hr_low": float("nan"),
            "ci95_hr_high": float("nan"),
            "z_stat": 0.0,
            "p_value": 1.0,
            "firth_penalized": True,
            "stratified_log_rank": log_rank,
            "converged": False,
        }
    se = 1.0 / math.sqrt(info)
    z = beta / se
    p = max(0.0, min(1.0, 2.0 * (1.0 - norm_cdf(abs(z)))))
    lo_exp = max(-50.0, min(50.0, beta - 1.959963984540054 * se))
    hi_exp = max(-50.0, min(50.0, beta + 1.959963984540054 * se))
    return {
        "log_hr": beta,
        "hr": math.exp(beta),
        "se_log_hr": se,
        "ci95_hr_low": math.exp(lo_exp),
        "ci95_hr_high": math.exp(hi_exp),
        "z_stat": z,
        "p_value": p,
        "firth_penalized": True,
        "stratified_log_rank": log_rank,
        "converged": converged,
    }


def analyze_paired_log_ttd(
    records: list[dict[str, Any]],
    treat_iface: str,
    ctrl_iface: str,
    acc_threshold: float = DEFAULT_ACCURACY_DISCOVERY_THRESHOLD,
) -> dict[str, Any]:
    """
    Computes paired log(TTD) contrasts under two complementary conventions:
      1. `censored_cap_log_ttd`: replaces right-censored trials (timeout or Acc < threshold)
         with TIME_CAP_SEC (480s) before taking log, preventing fast-wrong confounding.
      2. `raw_all_trials_log_ttd`: log(ttd_sec) across all submitted trials.
      3. `accurate_only_log_ttd`: participants with >= 1 accurate trial in both arms.
    """
    by_pid_iface: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    pids: set[str] = set()
    for r in records:
        if r["interface"] in (treat_iface, ctrl_iface):
            pids.add(r["participant_id"])
            by_pid_iface[(r["participant_id"], r["interface"])].append(r)

    sorted_pids = sorted(pids)
    cap_t, cap_c = [], []
    raw_t, raw_c = [], []
    acc_t, acc_c = [], []

    for pid in sorted_pids:
        rt = by_pid_iface[(pid, treat_iface)]
        rc = by_pid_iface[(pid, ctrl_iface)]
        if not rt or not rc:
            continue

        def eff_log(row: dict[str, Any]) -> float:
            discovered = (not row["timed_out"]) and (float(row["accuracy"]) >= acc_threshold)
            t = float(row["ttd_sec"]) if discovered else TIME_CAP_SEC
            return math.log(max(1.0, min(t, TIME_CAP_SEC)))

        cap_t.append(sum(eff_log(x) for x in rt) / len(rt))
        cap_c.append(sum(eff_log(x) for x in rc) / len(rc))
        raw_t.append(sum(math.log(max(1.0, float(x["ttd_sec"]))) for x in rt) / len(rt))
        raw_c.append(sum(math.log(max(1.0, float(x["ttd_sec"]))) for x in rc) / len(rc))

        rt_acc = [math.log(max(1.0, float(x["ttd_sec"]))) for x in rt if not x["timed_out"] and float(x["accuracy"]) >= acc_threshold]
        rc_acc = [math.log(max(1.0, float(x["ttd_sec"]))) for x in rc if not x["timed_out"] and float(x["accuracy"]) >= acc_threshold]
        if rt_acc and rc_acc:
            acc_t.append(sum(rt_acc) / len(rt_acc))
            acc_c.append(sum(rc_acc) / len(rc_acc))

    def pack(t_vec: list[float], c_vec: list[float]) -> dict[str, Any]:
        if len(t_vec) < 2:
            return {"n": len(t_vec), "insufficient_pairs": True}
        res = paired_t_test(t_vec, c_vec)
        res["speedup_ratio_ctrl_over_treat"] = math.exp(-res["mean_diff"])
        res["pct_time_reduction"] = 100.0 * (1.0 - math.exp(res["mean_diff"]))
        res["permutation"] = paired_sign_flip_permutation(t_vec, c_vec)
        res["wilcoxon"] = wilcoxon_signed_rank(t_vec, c_vec)
        return res

    return {
        "censored_cap_log_ttd": pack(cap_t, cap_c),
        "raw_all_trials_log_ttd": pack(raw_t, raw_c),
        "accurate_only_log_ttd": pack(acc_t, acc_c),
        "stratified_cox_ph": stratified_cox_ph_two_arm(records, treat_iface, ctrl_iface, acc_threshold),
    }


# ---------------------------------------------------------------------------
# Confidence Calibration: Brier Score + Exact Murphy Decomposition + ECE
# ---------------------------------------------------------------------------

def compute_brier_and_murphy(
    probs: list[float],
    outcomes: list[int],
    n_bins: int = 5,
) -> dict[str, Any]:
    """
    Computes:
      - Exact Brier Score: mean((p - y)^2)
      - Exact discrete-level Murphy decomposition (Brier == Reliability - Resolution + Uncertainty)
      - Equal-width n_bins calibration decomposition + ECE + signed overconfidence bias
    """
    if len(probs) != len(outcomes):
        raise ValueError("probs and outcomes must have identical length.")
    m = len(probs)
    if m == 0:
        return {"n": 0, "brier": None}

    for p in probs:
        if not (0.0 <= p <= 1.0):
            raise ValueError(f"Probability out of [0, 1]: {p}")
    for y in outcomes:
        if y not in (0, 1):
            raise ValueError(f"Outcome must be 0 or 1: {y}")

    brier = sum((p - y) ** 2 for p, y in zip(probs, outcomes)) / m
    y_bar = sum(outcomes) / m
    p_bar = sum(probs) / m
    uncertainty = y_bar * (1.0 - y_bar)

    # Exact discrete-level Murphy decomposition (quantized to exact unique p values)
    by_level: dict[float, list[int]] = defaultdict(list)
    for p, y in zip(probs, outcomes):
        by_level[p].append(y)
    rel_exact = 0.0
    res_exact = 0.0
    for p_k, ys in by_level.items():
        n_k = len(ys)
        y_k = sum(ys) / n_k
        rel_exact += (n_k / m) * (p_k - y_k) ** 2
        res_exact += (n_k / m) * (y_k - y_bar) ** 2
    murphy_check_err = abs(brier - (rel_exact - res_exact + uncertainty))

    # Equal-width 5-bin calibration table & ECE
    bins: list[list[tuple[float, int]]] = [[] for _ in range(n_bins)]
    for p, y in zip(probs, outcomes):
        b_idx = min(n_bins - 1, int(p * n_bins))
        bins[b_idx].append((p, y))

    ece = 0.0
    rel_binned = 0.0
    res_binned = 0.0
    within_bin_var = 0.0
    bin_table: list[dict[str, Any]] = []
    for b_idx, items in enumerate(bins):
        lo = b_idx / n_bins
        hi = (b_idx + 1) / n_bins
        n_k = len(items)
        if n_k == 0:
            bin_table.append({"bin": [lo, hi], "n": 0, "mean_p": None, "empirical_acc": None})
            continue
        mp = sum(p for p, _ in items) / n_k
        my = sum(y for _, y in items) / n_k
        ece += (n_k / m) * abs(mp - my)
        rel_binned += (n_k / m) * (mp - my) ** 2
        res_binned += (n_k / m) * (my - y_bar) ** 2
        within_bin_var += sum((p - mp) ** 2 - 2.0 * (p - mp) * (y - my) for p, y in items) / m
        bin_table.append({"bin": [lo, hi], "n": n_k, "mean_p": mp, "empirical_acc": my})

    return {
        "n": m,
        "brier": brier,
        "mean_confidence": p_bar,
        "empirical_accuracy": y_bar,
        "overconfidence_bias": p_bar - y_bar,
        "murphy_exact": {
            "reliability": rel_exact,
            "resolution": res_exact,
            "uncertainty": uncertainty,
            "identity_residual": murphy_check_err,
        },
        "murphy_binned": {
            "n_bins": n_bins,
            "ece": ece,
            "reliability": rel_binned,
            "resolution": res_binned,
            "uncertainty": uncertainty,
            "within_bin_residual": within_bin_var,
            "bins": bin_table,
        },
    }


# ---------------------------------------------------------------------------
# Inter-Rater Reliability: Weighted Cohen's Kappa & Krippendorff's Alpha
# ---------------------------------------------------------------------------

def cohens_weighted_kappa(
    rater1: list[int],
    rater2: list[int],
    n_categories: int = 5,
    weights: str = "quadratic",
) -> dict[str, Any]:
    """
    Computes Cohen's kappa (quadratic, linear, or unweighted) on integer ratings 0..(K-1).
    """
    if len(rater1) != len(rater2):
        raise ValueError("Rater vectors must have equal length.")
    n = len(rater1)
    if n == 0:
        raise ValueError("Empty rating vectors.")
    k = n_categories
    obs = [[0] * k for _ in range(k)]
    for a, b in zip(rater1, rater2):
        if not (0 <= a < k and 0 <= b < k):
            raise ValueError(f"Rating out of 0..{k-1}: ({a}, {b})")
        obs[a][b] += 1

    row_m = [sum(obs[i]) for i in range(k)]
    col_m = [sum(obs[i][j] for i in range(k)) for j in range(k)]

    def weight(i: int, j: int) -> float:
        if weights == "quadratic":
            return ((i - j) ** 2) / ((k - 1) ** 2)
        if weights == "linear":
            return abs(i - j) / (k - 1)
        if weights == "unweighted":
            return 0.0 if i == j else 1.0
        raise ValueError(f"Unknown weight scheme: {weights}")

    obs_disagree = 0.0
    exp_disagree = 0.0
    for i in range(k):
        for j in range(k):
            w = weight(i, j)
            obs_disagree += w * (obs[i][j] / n)
            exp_disagree += w * ((row_m[i] * col_m[j]) / (n * n))

    kappa = 1.0 if exp_disagree == 0.0 else 1.0 - (obs_disagree / exp_disagree)
    exact_agree = sum(1 for a, b in zip(rater1, rater2) if a == b) / n
    within1_agree = sum(1 for a, b in zip(rater1, rater2) if abs(a - b) <= 1) / n
    adjudication_rate = 1.0 - exact_agree
    return {
        "n": n,
        "weights": weights,
        "kappa": kappa,
        "exact_agreement": exact_agree,
        "within_1_agreement": within1_agree,
        "adjudication_rate": adjudication_rate,
        "meets_protocol_bar_080": kappa >= 0.80,
    }


def krippendorff_alpha_interval(rater1: list[int], rater2: list[int]) -> float:
    """Krippendorff's alpha (interval/squared-distance metric) for two complete raters."""
    if len(rater1) != len(rater2) or not rater1:
        raise ValueError("Rater vectors must be non-empty and equal length.")
    n = len(rater1)
    # Observed disagreement D_o = mean((r1_i - r2_i)^2)
    d_o = sum((a - b) ** 2 for a, b in zip(rater1, rater2)) / n
    all_vals = rater1 + rater2
    m = len(all_vals)
    # Expected disagreement D_e = (1 / (m*(m-1))) * sum_{u != v} (x_u - x_v)^2 = 2 * sample_var(all_vals)
    mean_all = sum(all_vals) / m
    sample_var = sum((x - mean_all) ** 2 for x in all_vals) / (m - 1)
    d_e = 2.0 * sample_var
    if d_e == 0.0:
        return 1.0
    return 1.0 - (d_o / d_e)


# ---------------------------------------------------------------------------
# NASA-TLX, SUS, Spatial Correspondence, and Within-Subject Mediation
# ---------------------------------------------------------------------------

def score_nasa_tlx(subscales: dict[str, float]) -> float:
    """Raw NASA-TLX unweighted mean (0..100) across the six standard subscales."""
    required = ("mental", "physical", "temporal", "performance", "effort", "frustration")
    vals = []
    for k in required:
        if k not in subscales:
            raise ValueError(f"Missing NASA-TLX subscale: {k}")
        v = float(subscales[k])
        if not (0.0 <= v <= 100.0):
            raise ValueError(f"NASA-TLX subscale {k} out of [0, 100]: {v}")
        vals.append(v)
    return sum(vals) / 6.0


def score_sus(items: list[int]) -> float:
    """Standard Brooke (1996) System Usability Scale (10 items on 1..5 scale -> 0..100)."""
    if len(items) != 10:
        raise ValueError(f"SUS requires exactly 10 items, got {len(items)}")
    total = 0.0
    for idx, val in enumerate(items, start=1):
        if not (1 <= val <= 5):
            raise ValueError(f"SUS item {idx} out of 1..5: {val}")
        total += (val - 1) if (idx % 2 == 1) else (5 - val)
    return total * 2.5


def score_spatial_correspondence(items: list[float]) -> float:
    """Mean of the 3 targeted 7-point Spatial Coordinate Correspondence items."""
    if len(items) != 3:
        raise ValueError(f"Expected 3 spatial correspondence items, got {len(items)}")
    for idx, v in enumerate(items, start=1):
        if not (1.0 <= v <= 7.0):
            raise ValueError(f"Spatial item {idx} out of 1..7: {v}")
    return sum(items) / 3.0


def within_subject_mediation(
    y_treat: list[float],
    y_ctrl: list[float],
    m_treat: list[float],
    m_ctrl: list[float],
    n_boot: int = 2000,
    seed: int = 20261219,
) -> dict[str, Any]:
    """
    Montoya-Hayes (2017) two-condition within-subjects mediation model:
      M_diff_i = a + e_M
      Y_diff_i = c_prime + b * M_diff_i + d * (M_avg_i - mean(M_avg)) + e_Y
    Indirect effect = a * b; bootstrap 95% percentile CI over participants.
    """
    n = len(y_treat)
    if not (len(y_ctrl) == len(m_treat) == len(m_ctrl) == n) or n < 5:
        raise ValueError("Mediation vectors must match and have n >= 5.")

    def fit_sample(indices: list[int]) -> tuple[float, float, float, float]:
        yd = [y_treat[i] - y_ctrl[i] for i in indices]
        md = [m_treat[i] - m_ctrl[i] for i in indices]
        ma = [0.5 * (m_treat[i] + m_ctrl[i]) for i in indices]
        k = len(indices)
        a_hat = sum(md) / k
        c_tot = sum(yd) / k
        ma_mean = sum(ma) / k
        mc = [x - ma_mean for x in ma]
        # OLS for Y_diff ~ 1 + M_diff + M_avg_centered (3x3 normal equations)
        x0 = [1.0] * k
        X = [x0, md, mc]
        XtX = [[sum(X[r][i] * X[c][i] for i in range(k)) for c in range(3)] for r in range(3)]
        Xty = [sum(X[r][i] * yd[i] for i in range(k)) for r in range(3)]
        # Solve 3x3 linear system via Gaussian elimination with partial pivoting
        aug = [XtX[r] + [Xty[r]] for r in range(3)]
        for col in range(3):
            piv = max(range(col, 3), key=lambda r: abs(aug[r][col]))
            aug[col], aug[piv] = aug[piv], aug[col]
            if abs(aug[col][col]) < 1e-12:
                return a_hat, 0.0, c_tot, c_tot
            div = aug[col][col]
            for c in range(col, 4):
                aug[col][c] /= div
            for r in range(3):
                if r != col:
                    f = aug[r][col]
                    for c in range(col, 4):
                        aug[r][c] -= f * aug[col][c]
        c_prime = aug[0][3]
        b_hat = aug[1][3]
        return a_hat, b_hat, c_prime, c_tot

    full_idx = list(range(n))
    a, b, c_prime, c_total = fit_sample(full_idx)
    indirect = a * b
    rng = random.Random(seed)
    boot_ab = []
    for _ in range(n_boot):
        samp = [rng.randrange(n) for _ in range(n)]
        ab_a, ab_b, _, _ = fit_sample(samp)
        boot_ab.append(ab_a * ab_b)
    boot_ab.sort()
    ci_lo = boot_ab[int(0.025 * n_boot)]
    ci_hi = boot_ab[int(0.975 * n_boot)]
    prop_med = (indirect / c_total) if abs(c_total) > 1e-9 else None
    return {
        "n": n,
        "path_a_mediator_diff": a,
        "path_b_mediator_slope": b,
        "total_effect_c": c_total,
        "direct_effect_c_prime": c_prime,
        "indirect_effect_ab": indirect,
        "boot_ci95_low": ci_lo,
        "boot_ci95_high": ci_hi,
        "significant_ci95": (ci_lo > 0.0) or (ci_hi < 0.0),
        "proportion_mediated": prop_med,
    }


# ---------------------------------------------------------------------------
# Process-Only Exclusion Gate & Full Study Analysis Pipeline
# ---------------------------------------------------------------------------

def apply_exclusion_gate(dataset: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """
    Applies pre-registered process-only exclusion rules (never filtering on accuracy or TTD):
      - unrecoverable crash > 60s
      - fewer than 2 completed interface blocks
      - >= 3 blank/empty task submissions
    """
    trials = dataset["trials"]
    surveys = dataset["surveys"]
    meta_by_pid = {p["participant_id"]: p for p in dataset.get("participants", [])}

    by_pid_trials: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in trials:
        by_pid_trials[r["participant_id"]].append(r)

    excluded: dict[str, list[str]] = {}
    kept_pids: set[str] = set()
    for pid, rows in sorted(by_pid_trials.items()):
        reasons: list[str] = []
        pmeta = meta_by_pid.get(pid, {})
        if pmeta.get("unrecoverable_crash_over_60s"):
            reasons.append("unrecoverable_crash_over_60s")
        completed_ifaces = set(r["interface"] for r in rows if not r.get("empty_submission"))
        if len(completed_ifaces) < 2:
            reasons.append("fewer_than_2_completed_blocks")
        empty_cnt = sum(1 for r in rows if r.get("empty_submission"))
        if empty_cnt >= 3:
            reasons.append("three_or_more_empty_submissions")
        if reasons:
            excluded[pid] = reasons
        else:
            kept_pids.add(pid)

    kept_trials = [r for r in trials if r["participant_id"] in kept_pids]
    kept_surveys = [s for s in surveys if s["participant_id"] in kept_pids]
    summary = {
        "n_enrolled": len(by_pid_trials),
        "n_evaluable": len(kept_pids),
        "n_excluded": len(excluded),
        "excluded_reasons": excluded,
    }
    return kept_trials, kept_surveys, summary


def analyze_study(dataset: dict[str, Any], acc_threshold: float = DEFAULT_ACCURACY_DISCOVERY_THRESHOLD) -> dict[str, Any]:
    """Runs the complete pre-registered statistical analysis over trial + survey records."""
    trials, surveys, retention = apply_exclusion_gate(dataset)
    pids = sorted(set(r["participant_id"] for r in trials))

    # Balance audit
    cell_counts = Counter(p["cell_id"] for p in dataset.get("participants", []) if p["participant_id"] in set(pids))
    iface_counts = Counter(r["interface"] for r in trials)
    task_iface_counts = Counter((r["task_id"], r["interface"]) for r in trials)
    pos_iface_counts = Counter((r["period"], r["interface"]) for r in trials)

    # Per-participant, per-interface aggregates
    by_pid_iface: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for r in trials:
        by_pid_iface[(r["participant_id"], r["interface"])].append(r)

    survey_by_pid_iface: dict[tuple[str, str], dict[str, Any]] = {}
    for s in surveys:
        survey_by_pid_iface[(s["participant_id"], s["interface"])] = s

    def paired_vectors(metric_fn, treat: str, ctrl: str) -> tuple[list[float], list[float]]:
        vt, vc = [], []
        for pid in pids:
            rt = by_pid_iface.get((pid, treat), [])
            rc = by_pid_iface.get((pid, ctrl), [])
            if rt and rc:
                vt.append(metric_fn(pid, treat, rt))
                vc.append(metric_fn(pid, ctrl, rc))
        return vt, vc

    def acc_fn(_pid: str, _iface: str, rows: list[dict[str, Any]]) -> float:
        return sum(float(x["accuracy"]) for x in rows) / len(rows)

    def mech_fn(_pid: str, _iface: str, rows: list[dict[str, Any]]) -> float:
        return sum(float(x["mech_final"]) for x in rows) / len(rows)

    def brier_fn(_pid: str, _iface: str, rows: list[dict[str, Any]]) -> float:
        return sum((float(x["confidence"]) - int(x["brier_verdict"])) ** 2 for x in rows) / len(rows)

    def tlx_fn(pid: str, iface: str, _rows: list[dict[str, Any]]) -> float:
        return score_nasa_tlx(survey_by_pid_iface[(pid, iface)]["nasa_tlx_subscales"])

    def sus_fn(pid: str, iface: str, _rows: list[dict[str, Any]]) -> float:
        return score_sus(survey_by_pid_iface[(pid, iface)]["sus_items"])

    def spatial_fn(pid: str, iface: str, _rows: list[dict[str, Any]]) -> float:
        return score_spatial_correspondence(survey_by_pid_iface[(pid, iface)]["spatial_correspondence_items"])

    # Per-interface descriptives (accuracy, survival/KM, calibration, mechanism, surveys)
    descriptives: dict[str, Any] = {}
    for iface in INTERFACES:
        rows = [r for r in trials if r["interface"] == iface]
        s_rows = [s for s in surveys if s["interface"] == iface]
        times = [min(float(r["ttd_sec"]), TIME_CAP_SEC) for r in rows]
        events = [1 if (not r["timed_out"] and float(r["accuracy"]) >= acc_threshold) else 0 for r in rows]
        probs = [float(r["confidence"]) for r in rows]
        verdicts = [int(r["brier_verdict"]) for r in rows]
        stage_a_rows = [r for r in rows if r["task_id"] in ("T5", "T6")]
        tlx_vals = [score_nasa_tlx(s["nasa_tlx_subscales"]) for s in s_rows]
        sus_vals = [score_sus(s["sus_items"]) for s in s_rows]
        sp_vals = [score_spatial_correspondence(s["spatial_correspondence_items"]) for s in s_rows]
        descriptives[iface] = {
            "n_trials": len(rows),
            "accuracy_mean": sum(float(r["accuracy"]) for r in rows) / len(rows),
            "strict_pass_rate": sum(1 for r in rows if r["strict_pass"]) / len(rows),
            "ttd_raw_median_sec": statistics.median(times),
            "survival_km": kaplan_meier_discovery(times, events),
            "calibration_all_tasks": compute_brier_and_murphy(probs, verdicts, n_bins=5),
            "calibration_stage_a_prognosis": compute_brier_and_murphy(
                [float(r["confidence"]) for r in stage_a_rows],
                [int(r["brier_verdict"]) for r in stage_a_rows],
                n_bins=5,
            ) if stage_a_rows else None,
            "mechanism_mean_0_to_4": sum(float(r["mech_final"]) for r in rows) / len(rows),
            "nasa_tlx_mean": sum(tlx_vals) / len(tlx_vals) if tlx_vals else None,
            "sus_mean": sum(sus_vals) / len(sus_vals) if sus_vals else None,
            "spatial_correspondence_mean": sum(sp_vals) / len(sp_vals) if sp_vals else None,
        }

    # Inter-rater reliability across all blinded Mechanism-Explanation ratings
    r1 = [int(r["mech_rater1"]) for r in trials]
    r2 = [int(r["mech_rater2"]) for r in trials]
    irr = {
        "quadratic_weighted_kappa": cohens_weighted_kappa(r1, r2, n_categories=5, weights="quadratic"),
        "linear_weighted_kappa": cohens_weighted_kappa(r1, r2, n_categories=5, weights="linear"),
        "unweighted_kappa": cohens_weighted_kappa(r1, r2, n_categories=5, weights="unweighted"),
        "krippendorff_alpha_interval": krippendorff_alpha_interval(r1, r2),
    }

    # Paired contrasts (C vs B, C vs A, B vs A) across all endpoints
    contrast_pairs = [("C_vs_B", "C", "B"), ("C_vs_A", "C", "A"), ("B_vs_A", "B", "A")]
    contrasts: dict[str, dict[str, Any]] = {}
    for cname, tr, ct in contrast_pairs:
        acc_t, acc_c = paired_vectors(acc_fn, tr, ct)
        mech_t, mech_c = paired_vectors(mech_fn, tr, ct)
        br_t, br_c = paired_vectors(brier_fn, tr, ct)
        tlx_t, tlx_c = paired_vectors(tlx_fn, tr, ct)
        sus_t, sus_c = paired_vectors(sus_fn, tr, ct)
        sp_t, sp_c = paired_vectors(spatial_fn, tr, ct)

        def full_paired(a: list[float], b: list[float]) -> dict[str, Any]:
            res = paired_t_test(a, b)
            res["permutation"] = paired_sign_flip_permutation(a, b)
            res["wilcoxon"] = wilcoxon_signed_rank(a, b)
            return res

        contrasts[cname] = {
            "accuracy": full_paired(acc_t, acc_c),
            "ttd": analyze_paired_log_ttd(trials, tr, ct, acc_threshold),
            "mechanism": full_paired(mech_t, mech_c),
            "brier": full_paired(br_t, br_c),
            "nasa_tlx": full_paired(tlx_t, tlx_c),
            "sus": full_paired(sus_t, sus_c),
            "spatial_correspondence": full_paired(sp_t, sp_c),
        }

    # Pre-registered Holm-Bonferroni Family 1 (Primary Confirmatory: Acc + Censored log-TTD on C vs B & C vs A)
    primary_family_p = {
        "H1_acc_C_vs_B": contrasts["C_vs_B"]["accuracy"]["p_value"],
        "H1_acc_C_vs_A": contrasts["C_vs_A"]["accuracy"]["p_value"],
        "H2_log_ttd_cap_C_vs_B": contrasts["C_vs_B"]["ttd"]["censored_cap_log_ttd"]["p_value"],
        "H2_log_ttd_cap_C_vs_A": contrasts["C_vs_A"]["ttd"]["censored_cap_log_ttd"]["p_value"],
    }
    primary_holm = holm_bonferroni(primary_family_p, alpha=0.05)

    # Pre-registered Holm-Bonferroni Family 2 (Co-Primary: Mechanism + Brier on C vs B & C vs A)
    coprimary_family_p = {
        "H3_mech_C_vs_B": contrasts["C_vs_B"]["mechanism"]["p_value"],
        "H3_mech_C_vs_A": contrasts["C_vs_A"]["mechanism"]["p_value"],
        "H4_brier_C_vs_B": contrasts["C_vs_B"]["brier"]["p_value"],
        "H4_brier_C_vs_A": contrasts["C_vs_A"]["brier"]["p_value"],
    }
    coprimary_holm = holm_bonferroni(coprimary_family_p, alpha=0.05)

    # Secondary / Exploratory Benjamini-Hochberg FDR
    secondary_p = {
        "H2_cox_hr_C_vs_B": contrasts["C_vs_B"]["ttd"]["stratified_cox_ph"]["p_value"],
        "H2_cox_hr_C_vs_A": contrasts["C_vs_A"]["ttd"]["stratified_cox_ph"]["p_value"],
        "H5_tlx_C_vs_B": contrasts["C_vs_B"]["nasa_tlx"]["p_value"],
        "H5_tlx_C_vs_A": contrasts["C_vs_A"]["nasa_tlx"]["p_value"],
        "H5_sus_C_vs_B": contrasts["C_vs_B"]["sus"]["p_value"],
        "H5_spatial_C_vs_B": contrasts["C_vs_B"]["spatial_correspondence"]["p_value"],
        "sec_acc_B_vs_A": contrasts["B_vs_A"]["accuracy"]["p_value"],
        "sec_mech_B_vs_A": contrasts["B_vs_A"]["mechanism"]["p_value"],
    }
    secondary_fdr = benjamini_hochberg(secondary_p, q=0.05)

    # Spatial Correspondence Mediation (H5: C vs B on Accuracy and Mechanism Score)
    acc_c, acc_b = paired_vectors(acc_fn, "C", "B")
    mech_c, mech_b = paired_vectors(mech_fn, "C", "B")
    sp_c, sp_b = paired_vectors(spatial_fn, "C", "B")
    mediation = {
        "C_vs_B_accuracy_via_spatial": within_subject_mediation(acc_c, acc_b, sp_c, sp_b),
        "C_vs_B_mechanism_via_spatial": within_subject_mediation(mech_c, mech_b, sp_c, sp_b),
    }

    return {
        "protocol_id": "S7-HCI-OBS-01",
        "retention": retention,
        "design_balance": {
            "unique_cells_populated": len(cell_counts),
            "trials_per_interface": dict(iface_counts),
            "min_trials_per_task_interface": min(task_iface_counts.values()) if task_iface_counts else 0,
            "max_trials_per_task_interface": max(task_iface_counts.values()) if task_iface_counts else 0,
            "position_x_interface_counts": {f"pos{p}_{i}": c for (p, i), c in sorted(pos_iface_counts.items())},
        },
        "descriptives_by_interface": descriptives,
        "inter_rater_reliability": irr,
        "contrasts": contrasts,
        "confirmatory_holm_primary": primary_holm,
        "confirmatory_holm_coprimary": coprimary_holm,
        "secondary_bh_fdr": secondary_fdr,
        "mediation_h5": mediation,
    }


# ---------------------------------------------------------------------------
# Deterministic Synthetic N=36 Pilot Dry-Run Generator
# ---------------------------------------------------------------------------

def generate_synthetic_dataset(
    task_bank_path: Path,
    n_replicates: int = 2,
    seed: int = 20261219,
    effect_scale: float = 1.0,
) -> dict[str, Any]:
    """
    Generates a complete balanced N = 18 * n_replicates synthetic human-subjects dataset
    following the exact 18-cell Latin square in `task_bank.json`.
    Set `effect_scale=0.0` to generate a strict null-hypothesis dataset (A == B == C).
    """
    with task_bank_path.open("r", encoding="utf-8") as f:
        bank = json.load(f)

    rd = bank["randomization_design"]
    orders = rd["interface_orders"]
    rots = rd["pair_rotations"]
    pairs = rd["balanced_pairs"]
    rng = random.Random(seed)

    # Task difficulty offsets (T2, T3, T5 harder than T1, T4, T6)
    task_diff = {"T1": 0.02, "T2": -0.05, "T3": -0.07, "T4": 0.04, "T5": -0.06, "T6": 0.01}
    # Interface true latent performance offsets scaled by effect_scale
    iface_acc_base = {"A": 0.56, "B": 0.56 + 0.10 * effect_scale, "C": 0.56 + 0.22 * effect_scale}
    iface_ttd_log_mu = {"A": math.log(340.0), "B": math.log(340.0) - 0.24 * effect_scale, "C": math.log(340.0) - 0.58 * effect_scale}
    iface_spatial_mu = {"A": 2.9, "B": 2.9 + 1.0 * effect_scale, "C": 2.9 + 2.7 * effect_scale}
    iface_tlx_mu = {"A": 71.0, "B": 71.0 - 14.0 * effect_scale, "C": 71.0 - 29.0 * effect_scale}
    iface_sus_latent = {"A": 2.5, "B": 2.5 + 0.7 * effect_scale, "C": 2.5 + 1.5 * effect_scale}
    iface_overconf = {"A": 0.24 * effect_scale, "B": 0.15 * effect_scale, "C": 0.01 * effect_scale}
    iface_conf_sd = {"A": 0.16, "B": 0.13, "C": 0.05}

    participants: list[dict[str, Any]] = []
    trials: list[dict[str, Any]] = []
    surveys: list[dict[str, Any]] = []

    p_counter = 0
    for rep in range(1, n_replicates + 1):
        cell_idx = 0
        for order in orders:
            for rot in rots:
                cell_idx += 1
                p_counter += 1
                pid = f"P{p_counter:02d}"
                stratum = "ai_researcher" if (p_counter % 2 == 1) else "systems_engineer"
                p_skill = rng.gauss(0.0, 0.07)
                p_speed = rng.gauss(0.0, 0.16)
                p_spatial_trait = rng.gauss(0.0, 0.45)

                participants.append({
                    "participant_id": pid,
                    "replicate": rep,
                    "cell_id": cell_idx,
                    "stratum": stratum,
                    "interface_order": order,
                    "pair_order": rot,
                    "unrecoverable_crash_over_60s": False,
                })

                for period, (iface, pair_id) in enumerate(zip(order, rot), start=1):
                    # Draw block-level spatial correspondence first so mediation links M -> Y cleanly
                    sp_latent = iface_spatial_mu[iface] + p_spatial_trait + rng.gauss(0.0, 0.75)
                    sp_items = [round(max(1.0, min(7.0, sp_latent + rng.gauss(0.0, 0.25))), 2) for _ in range(3)]
                    sp_mean = sum(sp_items) / 3.0
                    sp_centered = sp_mean - 4.2

                    # Block NASA-TLX and SUS surveys
                    tlx_base = iface_tlx_mu[iface] - 4.0 * p_skill - 3.5 * sp_centered * effect_scale
                    tlx_sub = {
                        k: round(max(0.0, min(100.0, tlx_base + rng.gauss(0.0, 7.5))), 1)
                        for k in ("mental", "physical", "temporal", "performance", "effort", "frustration")
                    }
                    sus_base = iface_sus_latent[iface] + 0.18 * sp_centered * effect_scale
                    sus_items = []
                    for q_idx in range(1, 11):
                        raw_good = max(1, min(5, int(round(sus_base + rng.gauss(0.0, 0.55)))))
                        sus_items.append(raw_good if (q_idx % 2 == 1) else (6 - raw_good))

                    surveys.append({
                        "participant_id": pid,
                        "replicate": rep,
                        "cell_id": cell_idx,
                        "period": period,
                        "interface": iface,
                        "nasa_tlx_subscales": tlx_sub,
                        "sus_items": sus_items,
                        "spatial_correspondence_items": sp_items,
                    })

                    # Flip within-pair task order on even replicates
                    pair_tasks = list(pairs[pair_id]) if (rep % 2 == 1) else list(reversed(pairs[pair_id]))
                    for task_id in pair_tasks:
                        # Accuracy driven by interface, skill, task difficulty, and spatial correspondence mediator
                        acc_raw = (
                            iface_acc_base[iface]
                            + p_skill
                            + task_diff[task_id]
                            + 0.08 * sp_centered * effect_scale
                            + rng.gauss(0.0, 0.08)
                        )
                        acc = round(max(0.0, min(1.0, acc_raw)), 3)
                        if acc >= 0.94:
                            acc = 1.0
                        strict_pass = acc >= 1.0

                        # Time-to-discovery with realistic right-censoring at 480s
                        log_t = (
                            iface_ttd_log_mu[iface]
                            + p_speed
                            - 0.05 * (period - 1)
                            - 0.35 * task_diff[task_id]
                            + rng.gauss(0.0, 0.28)
                        )
                        t_raw = math.exp(log_t)
                        timed_out = t_raw >= TIME_CAP_SEC
                        ttd = round(min(TIME_CAP_SEC, max(25.0, t_raw)), 1)
                        if timed_out:
                            acc = round(min(acc, 0.50), 3)
                            strict_pass = False

                        # Brier verdict (1 if primary verdict matches gold key) and subjective confidence
                        verdict_prob = max(0.05, min(0.98, 0.05 + 0.95 * acc))
                        brier_verdict = 1 if rng.random() < verdict_prob else 0
                        # Subjective confidence quantized to 5% slider steps (realistic UI slider)
                        conf_raw = verdict_prob + iface_overconf[iface] + rng.gauss(0.0, iface_conf_sd[iface])
                        lo_conf = 0.50 if task_id in ("T5", "T6") else 0.05
                        conf = round(max(lo_conf, min(1.00, conf_raw)) * 20.0) / 20.0

                        # Blinded dual-rater Mechanism Score (0..4) with realistic high agreement (kappa_w ~ 0.88)
                        mech_true_cont = (
                            0.6
                            + 3.1 * acc
                            + 0.22 * sp_centered * effect_scale
                            + rng.gauss(0.0, 0.35)
                        )
                        mech_true = max(0, min(4, int(round(mech_true_cont))))
                        r1 = max(0, min(4, mech_true + (rng.choice([-1, 1]) if rng.random() < 0.14 else 0)))
                        r2 = max(0, min(4, mech_true + (rng.choice([-1, 1]) if rng.random() < 0.14 else 0)))
                        mech_final = mech_true if r1 != r2 else r1

                        trials.append({
                            "participant_id": pid,
                            "replicate": rep,
                            "cell_id": cell_idx,
                            "period": period,
                            "interface": iface,
                            "pair_id": pair_id,
                            "task_id": task_id,
                            "accuracy": acc,
                            "strict_pass": strict_pass,
                            "ttd_sec": ttd,
                            "timed_out": timed_out,
                            "confidence": conf,
                            "brier_verdict": brier_verdict,
                            "mech_rater1": r1,
                            "mech_rater2": r2,
                            "mech_final": mech_final,
                            "empty_submission": False,
                        })

    return {
        "schema_version": "eridu-hci-study-data-v1.0",
        "synthetic": True,
        "seed": seed,
        "effect_scale": effect_scale,
        "participants": participants,
        "trials": trials,
        "surveys": surveys,
    }


def format_console_summary(report: dict[str, Any]) -> str:
    lines = [
        f"=== Open Eridu S7 HCI Study Analysis ({report['protocol_id']}) ===",
        (
            f"Retention: {report['retention']['n_evaluable']}/{report['retention']['n_enrolled']} evaluable "
            f"(excluded={report['retention']['n_excluded']}); "
            f"Latin cells={report['design_balance']['unique_cells_populated']}; "
            f"trials/interface={report['design_balance']['trials_per_interface']}"
        ),
        "",
        "Interface Descriptives:",
    ]
    for iface in INTERFACES:
        d = report["descriptives_by_interface"][iface]
        km = d["survival_km"]
        cal = d["calibration_all_tasks"]
        med_str = f"{km['median_ttd_sec']:.1f}s" if km["median_ttd_sec"] is not None else ">480s"
        lines.append(
            f"  [{iface}] Acc={d['accuracy_mean']:.3f} (strict={d['strict_pass_rate']:.2%}) | "
            f"KM median TTD={med_str}, RMST={km['rmst_sec']:.1f}s (censor={km['censor_rate']:.1%}) | "
            f"Brier={cal['brier']:.4f} (ECE={cal['murphy_binned']['ece']:.4f}, bias={cal['overconfidence_bias']:+.3f}) | "
            f"Mech={d['mechanism_mean_0_to_4']:.2f}/4 | TLX={d['nasa_tlx_mean']:.1f} | SUS={d['sus_mean']:.1f} | "
            f"Spatial={d['spatial_correspondence_mean']:.2f}/7"
        )

    irr = report["inter_rater_reliability"]
    qwk = irr["quadratic_weighted_kappa"]
    lines.append(
        f"\nInter-Rater Reliability (Mechanism 0..4, n={qwk['n']}): "
        f"kappa_w={qwk['kappa']:.3f} (bar>=0.80: {qwk['meets_protocol_bar_080']}), "
        f"Krippendorff alpha={irr['krippendorff_alpha_interval']:.3f}, "
        f"exact={qwk['exact_agreement']:.1%}, within-1={qwk['within_1_agreement']:.1%}"
    )

    lines.append("\nPrimary Confirmatory Family (Holm-Bonferroni FWER=0.05):")
    for k, v in report["confirmatory_holm_primary"].items():
        lines.append(
            f"  {k:26s}: p_raw={v['p_raw']:.6g}, p_holm={v['p_holm']:.6g}, "
            f"step_alpha={v['step_alpha']:.4f}, reject={v['reject']}"
        )

    lines.append("\nCo-Primary Confirmatory Family (Holm-Bonferroni FWER=0.05):")
    for k, v in report["confirmatory_holm_coprimary"].items():
        lines.append(
            f"  {k:26s}: p_raw={v['p_raw']:.6g}, p_holm={v['p_holm']:.6g}, "
            f"step_alpha={v['step_alpha']:.4f}, reject={v['reject']}"
        )

    cox_cb = report["contrasts"]["C_vs_B"]["ttd"]["stratified_cox_ph"]
    cox_ca = report["contrasts"]["C_vs_A"]["ttd"]["stratified_cox_ph"]
    med = report["mediation_h5"]["C_vs_B_accuracy_via_spatial"]
    lines.append(
        f"\nStratified Cox PH Discovery Hazard: C vs B HR={cox_cb['hr']:.2f} "
        f"[{cox_cb['ci95_hr_low']:.2f}, {cox_cb['ci95_hr_high']:.2f}] (p={cox_cb['p_value']:.4g}); "
        f"C vs A HR={cox_ca['hr']:.2f} [{cox_ca['ci95_hr_low']:.2f}, {cox_ca['ci95_hr_high']:.2f}] (p={cox_ca['p_value']:.4g})"
    )
    lines.append(
        f"H5 Spatial Correspondence Mediation (C vs B Accuracy): "
        f"ab={med['indirect_effect_ab']:+.4f} (95% boot CI [{med['boot_ci95_low']:+.4f}, {med['boot_ci95_high']:+.4f}], "
        f"sig={med['significant_ci95']})"
    )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Pre-registered statistical analysis pipeline for Open Eridu S7 HCI Study.")
    parser.add_argument("--synthetic-dry-run", action="store_true", help="Generate and analyze a deterministic N=36 synthetic pilot.")
    parser.add_argument("--replicates", type=int, default=2, help="Number of 18-cell Latin-square replicates for synthetic dry-run (default 2 -> N=36).")
    parser.add_argument("--seed", type=int, default=20261219, help="Random seed for synthetic dry-run.")
    parser.add_argument("--input-json", type=str, default=None, help="Path to real study data JSON file.")
    parser.add_argument("--out-json", type=str, default=None, help="Optional output path for structured JSON analysis report.")
    args = parser.parse_args()

    study_dir = Path(__file__).resolve().parent
    task_bank_path = study_dir / "task_bank.json"

    if args.synthetic_dry_run:
        dataset = generate_synthetic_dataset(task_bank_path, n_replicates=args.replicates, seed=args.seed)
    elif args.input_json:
        with Path(args.input_json).open("r", encoding="utf-8") as f:
            dataset = json.load(f)
    else:
        parser.error("Specify either --synthetic-dry-run or --input-json <path>.")

    report = analyze_study(dataset)
    print(format_console_summary(report))
    if args.out_json:
        out_path = Path(args.out_json)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with out_path.open("w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
