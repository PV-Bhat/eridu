"""Statistical, information-theoretic, inequality, and weighted FE utilities for ERiDU v11.2.

Implements every mathematical contract specified in `docs/proposals/v11.2-analysis-spec.md` (v2.3):
- Guarded ratios & observed relative shortfall
- Two-world equal-weight arithmetic mean ratio + solo-conditional bootstrap intervals
- Exact subset (k <= 5) & modeled empirical-bank (k in {10, 20}) Jensen-corrected portfolio geometric ratio
- Ordered 6-level guarded normalized surplus capture eta(k)
- Exact tight-ceiling H*(A, K) uniform JSD & production-weighted JSD (min(H(w), ln K))
- Range-normalized Gini (negative-wealth guarded) & normalized top-seat share
- Censored takeoff quantiles (+inf for unreached) & Kaplan-Meier reach curves
- Weighted fixed-effects residualization M_W, rank/zero-variance guard, VIF, hat leverage & Cook's distance
"""

from __future__ import annotations

import itertools
import math
import statistics
import struct
import sys
from collections import Counter
from decimal import Decimal, localcontext
from fractions import Fraction
from typing import Any, Iterable, Mapping, Sequence

import numpy as np


def is_finite_number(x: Any) -> bool:
    if not isinstance(x, (int, float)) or isinstance(x, bool):
        return False
    try:
        return math.isfinite(float(x))
    except OverflowError:
        return False


def safe_ratio(num: Any, den: Any, *, require_positive_num: bool = False) -> float | None:
    """Return num / den strictly for finite numbers with den > 0 (and optionally num > 0), guarding overflow."""
    if not (is_finite_number(num) and is_finite_number(den)):
        return None
    n, d = float(num), float(den)
    if d <= 0.0:
        return None
    if require_positive_num and n <= 0.0:
        return None
    res = n / d
    return res if math.isfinite(res) else None


def js_round_int(x: float) -> int:
    """Exact ECMAScript `Math.round(x)` in IEEE-754 binary64 (half toward +infinity).

    Avoids `math.floor(x + 0.5)` half-ULP overshoot on binary64 boundary `0.49999999999999994`
    where `x + 0.5` rounds up to `1.0` while JS `Math.round` returns `0`.
    """
    v = float(x)
    if not math.isfinite(v):
        raise ValueError(f"Non-finite input to js_round_int: {x!r}")
    fl = math.floor(v)
    frac = v - fl
    return int(fl) + 1 if frac >= 0.5 else int(fl)


def js_round_3dp(x: float) -> float:
    """Match JavaScript `Math.round(x * 1000) / 1000` (exact IEEE-754 half toward +infinity)."""
    return js_round_int(float(x) * 1000.0) / 1000.0


def coasean_hurdle_multiplier(
    sigma: float | None,
    *,
    parity_direction: str | None = None,
    exact_reciprocal: float | None = None,
    exact_reciprocal_status: str | None = None,
    exact_sigma: Fraction | None = None,
    sigma_status: str | None = None,
) -> dict[str, Any]:
    """Pre-intervention Implied Coasean Break-Even Multiplier M* = 1 / sigma with exact parity,
    independent pre-rounding reciprocal classification (including representable subnormal reciprocals
    when `sigma` overflows binary64), and explicit overflow vs underflow distinction
    (Spec §4.1, Sol R38 P0-1, Sol R39 P1-3, Sol R40 P0-2, Opus R40 P1-2)."""
    if sigma_status is not None and sigma_status not in (
        "ok",
        "numeric_overflow",
        "numeric_underflow",
        "numeric_boundary_indeterminate",
    ):
        return {"m_star": None, "status": "undefined_nonpositive_or_missing"}
    if exact_sigma is not None:
        if exact_sigma <= 0:
            return {"m_star": None, "status": "undefined_nonpositive_or_missing"}
        m_ex, m_st = _fraction_to_pos_float_classified(Fraction(1) / exact_sigma)
        if m_st == "numeric_overflow":
            return {"m_star": None, "status": "undefined_overflow"}
        if m_st == "numeric_underflow":
            return {"m_star": None, "status": "undefined_underflow"}
        if m_st != "ok" or m_ex is None:
            return {"m_star": None, "status": "undefined_nonpositive_or_missing"}
        if exact_sigma == 1:
            return {"m_star": 1.0, "status": "parity"}
        status_ex = "hurdle_above_parity" if exact_sigma < 1 else "existing_surplus_over_parity"
        return {"m_star": m_ex, "status": status_ex}
    if exact_reciprocal_status is not None:
        # Consume independently classified reciprocal BEFORE checking rounded `sigma` so representable
        # reciprocals like `2^-1024` are preserved even when `sigma = 2^1024` overflowed binary64 (Sol R40 P0-2)!
        if exact_reciprocal_status == "numeric_boundary_indeterminate":
            return {"m_star": None, "status": "numeric_boundary_indeterminate"}
        if exact_reciprocal_status == "numeric_overflow":
            return {"m_star": None, "status": "undefined_overflow"}
        if exact_reciprocal_status == "numeric_underflow":
            return {"m_star": None, "status": "undefined_underflow"}
        if exact_reciprocal_status != "ok" or not is_finite_number(exact_reciprocal) or float(exact_reciprocal) <= 0.0:
            return {"m_star": None, "status": "undefined_nonpositive_or_missing"}
        m: float | None = float(exact_reciprocal)
        s_opt = float(sigma) if (is_finite_number(sigma) and float(sigma) > 0.0) else None
        if parity_direction == "below_parity":
            status = "hurdle_above_parity"
        elif parity_direction == "above_parity":
            status = "existing_surplus_over_parity"
        elif m == 1.0 and (s_opt is None or s_opt == 1.0):
            status = "parity"
            m = 1.0
        elif m > 1.0:
            status = "hurdle_above_parity"
        else:
            status = "existing_surplus_over_parity"
        return {"m_star": m, "status": status}
    if not is_finite_number(sigma) or float(sigma) <= 0.0:
        if sigma_status == "numeric_underflow":
            return {"m_star": None, "status": "undefined_overflow"}
        if sigma_status in ("numeric_overflow", "numeric_boundary_indeterminate"):
            # Overflow status alone does not distinguish representable subnormal reciprocals
            # (`2^1024 - 2^970 <= sigma < 2^1075`) from underflow (`sigma >= 2^1075`); require
            # independent exact reciprocal evidence before classifying (Sol R41 P1-2, Opus R41 P1-1)!
            return {"m_star": None, "status": "numeric_boundary_indeterminate"}
        return {"m_star": None, "status": "undefined_nonpositive_or_missing"}
    s = float(sigma)
    m = safe_ratio(1.0, s)
    if m is None:
        return {"m_star": None, "status": "undefined_overflow"}
    if parity_direction == "below_parity":
        status = "hurdle_above_parity"
    elif parity_direction == "above_parity":
        status = "existing_surplus_over_parity"
    elif s == 1.0 or m == 1.0:
        status = "parity"
        m = 1.0
    elif m > 1.0:
        status = "hurdle_above_parity"
    else:
        status = "existing_surplus_over_parity"
    return {"m_star": m, "status": status}


def _is_finite_real_or_fraction(x: Any) -> bool:
    if isinstance(x, bool):
        return False
    if isinstance(x, (int, Fraction)):
        return True
    return is_finite_number(x)


def _to_exact_fraction(x: int | float | Fraction) -> Fraction:
    if isinstance(x, Fraction):
        return x
    if isinstance(x, int) and not isinstance(x, bool):
        return Fraction(x)
    return Fraction(float(x))


_BIN64_OVERFLOW_HALF_F = Fraction(2**1024 - 2**970, 1)
_BIN64_UNDERFLOW_HALF_F = Fraction(1, 2**1075)


def _fraction_to_pos_float_classified(val: Fraction) -> tuple[float | None, str]:
    """Convert a positive exact `Fraction` to binary64, distinguishing `numeric_overflow` and `numeric_underflow`."""
    if val <= 0:
        return None, "nonpositive_value"
    if val >= _BIN64_OVERFLOW_HALF_F:
        return None, "numeric_overflow"
    if val <= _BIN64_UNDERFLOW_HALF_F:
        return None, "numeric_underflow"
    try:
        f = float(val)
    except OverflowError:
        return None, "numeric_overflow"
    if not math.isfinite(f):
        return None, "numeric_overflow"
    if f <= 0.0:
        return None, "numeric_underflow"
    return f, "ok"


def _decimal_to_pos_float_classified(val: Decimal) -> tuple[float | None, str]:
    """Convert a positive high-precision `Decimal` to binary64 with exact IEEE-754 boundary classification."""
    if not val.is_finite():
        return None, ("numeric_overflow" if val > 0 else "numeric_underflow")
    if val <= 0:
        return None, "nonpositive_value"
    with localcontext() as ctx:
        ctx.prec = 100
        ov_half = Decimal(2**1024 - 2**970)
        un_half = Decimal(1) / Decimal(2**1075)
        if val >= ov_half:
            return None, "numeric_overflow"
        if val <= un_half:
            return None, "numeric_underflow"
    f = float(val)
    if not math.isfinite(f):
        return None, "numeric_overflow"
    if f <= 0.0:
        return None, "numeric_underflow"
    return f, "ok"


def _exact_fraction_log(val: Fraction) -> float:
    """Full-precision binary64 natural logarithm of a positive exact `Fraction` via exact power-of-2 bit scaling
    into `[1/2, 2]` (zero overflow, zero underflow, zero near-1 cancellation; Sol R34 P1-2, Opus R35 P1-3)."""
    if val <= 0:
        raise ValueError(f"Expected positive Fraction for log, got {val!r}")
    if val == 1:
        return 0.0
    e = val.numerator.bit_length() - val.denominator.bit_length()
    if e > 0:
        scaled = Fraction(val.numerator, val.denominator << e)
    elif e < 0:
        scaled = Fraction(val.numerator << (-e), val.denominator)
    else:
        scaled = val
    # Guarantee `scaled` lies cleanly in `[sqrt(1/2), sqrt(2)]` (~`[0.707, 1.414]`) so `log1p(scaled - 1)` is exact:
    if scaled > Fraction(141421356, 100000000):
        scaled /= 2
        e += 1
    elif scaled < Fraction(70710678, 100000000):
        scaled *= 2
        e -= 1
    if e == 0:
        return math.log1p(float(scaled - 1))
    with localcontext() as ctx:
        ctx.prec = 50
        ln_s = (Decimal(scaled.numerator) / Decimal(scaled.denominator)).ln()
        ln_val = ln_s + Decimal(e) * Decimal(2).ln()
        return float(ln_val)


def _fraction_to_signed_float_classified(val: Fraction) -> tuple[float | None, str]:
    """Convert any exact `Fraction` to binary64, preserving exact `0.0` and classifying nonzero overflow/underflow."""
    if val == 0:
        return 0.0, "ok"
    if val > 0:
        return _fraction_to_pos_float_classified(val)
    mag, st = _fraction_to_pos_float_classified(-val)
    return (-mag if mag is not None else None), st


def _decimal_to_signed_float_classified(val: Decimal) -> tuple[float | None, str]:
    """Convert any finite high-precision `Decimal` to binary64, preserving exact `+0.0` and classifying nonzero
    overflow/underflow so sub-`2^-1075` contrasts never collapse silently to `0.0` (Opus R40 P1-1)."""
    if val == 0:
        return 0.0, "ok"
    if val > 0:
        return _decimal_to_pos_float_classified(val)
    mag, st = _decimal_to_pos_float_classified(-val)
    return (-mag if mag is not None else None), st


def _classify_signed_geo_log_exact(
    d_dec: Decimal,
    exact_prod: Fraction | None = None,
    root_power: int | None = None,
) -> tuple[float | None, str]:
    """Certify signed binary64 classification of `d = ln(exact_prod) / root_power` across the
    half-minimum-subnormal cutoff `±2^-1075` without 80-digit upward-rounding drift (Sol R41 P1-1)."""
    if exact_prod is not None and root_power is not None and root_power >= 1:
        if exact_prod == 1:
            return 0.0, "ok"
        if abs(d_dec) < Decimal("1e-300"):
            cut = _BIN64_UNDERFLOW_HALF_F
            if exact_prod > 1:
                delta = (exact_prod - 1) / root_power
                # Strict inequality ln(1 + x) < x for all x > 0 certifies underflow whenever delta <= 2^-1075!
                if delta <= cut:
                    return None, "numeric_underflow"
                # Strict lower bound ln(1 + x) > x - x^2 / 2 certifies > 2^-1075 whenever delta - M*delta^2/2 > cut!
                if delta - (root_power * delta * delta) / 2 > cut:
                    d_hi = _fraction_ln_decimal(exact_prod, 400) / Decimal(root_power)
                    f_hi = float(d_hi)
                    return (f_hi if f_hi > 0.0 else math.ulp(0.0)), "ok"
                with localcontext() as ctx:
                    ctx.prec = 800
                    d_hi = _fraction_ln_decimal(exact_prod, 800) / Decimal(root_power)
                    un_half_800 = Decimal(1) / Decimal(2**1075)
                    eps_800 = un_half_800 * Decimal("1e-700")
                    if d_hi <= un_half_800 - eps_800:
                        return None, "numeric_underflow"
                    if d_hi >= un_half_800 + eps_800:
                        f_hi = float(d_hi)
                        return (f_hi if f_hi > 0.0 else math.ulp(0.0)), "ok"
                    return None, "numeric_boundary_indeterminate"
            else:
                u = (1 - exact_prod) / root_power
                # Strict inequality -ln(1 - x) > x for all x in (0, 1) certifies |d| > 2^-1075 whenever u >= 2^-1075!
                if u >= cut:
                    d_hi = _fraction_ln_decimal(exact_prod, 400) / Decimal(root_power)
                    f_hi = float(d_hi)
                    return (f_hi if f_hi < 0.0 else -math.ulp(0.0)), "ok"
                with localcontext() as ctx:
                    ctx.prec = 800
                    d_hi = _fraction_ln_decimal(exact_prod, 800) / Decimal(root_power)
                    un_half_800 = Decimal(1) / Decimal(2**1075)
                    eps_800 = un_half_800 * Decimal("1e-700")
                    if abs(d_hi) <= un_half_800 - eps_800:
                        return None, "numeric_underflow"
                    if abs(d_hi) >= un_half_800 + eps_800:
                        f_hi = float(d_hi)
                        return (f_hi if f_hi < 0.0 else -math.ulp(0.0)), "ok"
                    return None, "numeric_boundary_indeterminate"
    return _decimal_to_signed_float_classified(d_dec)


def _classify_capped_geo_shortfall(
    exact_prod: Fraction,
    root_power: int,
    d_dec: Decimal,
    sigma_port: float | None,
) -> tuple[float | None, str]:
    """Exact-rational shortfall `1 - exact_prod^(1/root_power)` classification on the capped Geo-Port path,
    preserving exact IEEE-754 ties-to-even at `±2^-1075` (Sol R41 P1-1)."""
    if exact_prod == 1:
        return 0.0, "ok"
    if root_power == 1:
        return _fraction_to_signed_float_classified(Fraction(1) - exact_prod)
    if abs(d_dec) < Decimal("1e-300"):
        cut = _BIN64_UNDERFLOW_HALF_F
        if exact_prod > 1:
            # 1 - f^(1/M) is negative; magnitude <= cut iff f <= (1 + cut)^M.
            if exact_prod - 1 <= root_power * cut:
                return None, "numeric_underflow"
            if exact_prod - 1 > root_power * cut + (root_power * root_power) * (cut * cut):
                with localcontext() as ctx:
                    ctx.prec = 400
                    d_hi = _fraction_ln_decimal(exact_prod, 400) / Decimal(root_power)
                    sf_hi = -(d_hi + (d_hi * d_hi) / Decimal(2))
                    f_hi = float(sf_hi)
                    return (f_hi if f_hi < 0.0 else -math.ulp(0.0)), "ok"
            if root_power <= 32:
                if exact_prod <= (1 + cut) ** root_power:
                    return None, "numeric_underflow"
                return -math.ulp(0.0), "ok"
            with localcontext() as ctx:
                ctx.prec = 800
                d_hi = _fraction_ln_decimal(exact_prod, 800) / Decimal(root_power)
                sf_hi = -(d_hi + (d_hi * d_hi) / Decimal(2) + (d_hi * d_hi * d_hi) / Decimal(6))
                un_half_800 = Decimal(1) / Decimal(2**1075)
                eps_800 = un_half_800 * Decimal("1e-700")
                if abs(sf_hi) <= un_half_800 - eps_800:
                    return None, "numeric_underflow"
                if abs(sf_hi) >= un_half_800 + eps_800:
                    f_hi = float(sf_hi)
                    return (f_hi if f_hi < 0.0 else -math.ulp(0.0)), "ok"
                return None, "numeric_boundary_indeterminate"
        else:
            # 1 - f^(1/M) is positive; magnitude <= cut iff f >= (1 - cut)^M.
            if 1 - exact_prod < root_power * cut - (root_power * root_power) * (cut * cut):
                return None, "numeric_underflow"
            if 1 - exact_prod >= root_power * cut:
                with localcontext() as ctx:
                    ctx.prec = 400
                    d_hi = _fraction_ln_decimal(exact_prod, 400) / Decimal(root_power)
                    sf_hi = -(d_hi + (d_hi * d_hi) / Decimal(2))
                    f_hi = float(sf_hi)
                    return (f_hi if f_hi > 0.0 else math.ulp(0.0)), "ok"
            if root_power <= 32:
                if exact_prod >= (1 - cut) ** root_power:
                    return None, "numeric_underflow"
                return math.ulp(0.0), "ok"
            with localcontext() as ctx:
                ctx.prec = 800
                d_hi = _fraction_ln_decimal(exact_prod, 800) / Decimal(root_power)
                sf_hi = -(d_hi + (d_hi * d_hi) / Decimal(2) + (d_hi * d_hi * d_hi) / Decimal(6))
                un_half_800 = Decimal(1) / Decimal(2**1075)
                eps_800 = un_half_800 * Decimal("1e-700")
                if abs(sf_hi) <= un_half_800 - eps_800:
                    return None, "numeric_underflow"
                if abs(sf_hi) >= un_half_800 + eps_800:
                    f_hi = float(sf_hi)
                    return (f_hi if f_hi > 0.0 else math.ulp(0.0)), "ok"
                return None, "numeric_boundary_indeterminate"
    if abs(d_dec) < Decimal("1e-30"):
        return _decimal_to_signed_float_classified(-(d_dec + (d_dec * d_dec) / Decimal(2)))
    if abs(d_dec) < Decimal("1e-3"):
        d_f, _ = _decimal_to_signed_float_classified(d_dec)
        if d_f is not None:
            return float(-math.expm1(d_f)) + 0.0, "ok"
    return ((1.0 - sigma_port) if sigma_port is not None else None), "ok"


def ratio_is_below_parity(res: Mapping[str, Any]) -> bool:
    """Return True iff an arithmetic ratio result is strictly below parity (`num < den`), honoring exact
    pre-rounding parity direction & shortfall when binary64 `ratio` rounds to `1.0` (Sol R37 P0-2)."""
    if res.get("status") not in (None, "ok"):
        return False
    pdir = res.get("parity_direction")
    if pdir is not None:
        return pdir == "below_parity"
    r = res.get("ratio")
    if r is None:
        return False
    if r < 1.0:
        return True
    if r == 1.0:
        sf = res.get("shortfall")
        return sf is not None and sf > 0.0
    return False


def _is_large_exact_int(x: Any) -> bool:
    """Return True for exact Python ints or Fractions whose exact integer numerator meets or exceeds 2^53
    (above exact binary64 53-bit significand precision; Sol R36 P1-1, Sol R40 P1-1)."""
    if isinstance(x, bool):
        return False
    if isinstance(x, int):
        return abs(x) >= (1 << 53)
    if isinstance(x, Fraction):
        return abs(x.numerator) >= (1 << 53)
    return False


def _safe_scale_check(vals: Sequence[int | float | Fraction]) -> tuple[list[float], bool]:
    """Convert values to float for normal-range scale screening; return `(floats, is_extreme)` without crashing on huge Fractions."""
    floats: list[float] = []
    extreme = False
    for v in vals:
        if _is_large_exact_int(v):
            extreme = True
        try:
            fv = float(v)
        except OverflowError:
            extreme = True
            floats.append(sys.float_info.max)
            continue
        if not math.isfinite(fv) or fv > 1e100 or fv < 1e-100:
            extreme = True
        floats.append(fv)
    return floats, extreme


def _is_unrepresentable_pos_float(v: int | float | Fraction) -> bool:
    """Return True iff a positive int/Fraction/float overflows or underflows binary64 float (Sol R39 P0-2)."""
    if isinstance(v, (int, Fraction)) and not isinstance(v, bool):
        vf = Fraction(v) if isinstance(v, int) else v
        return vf >= _BIN64_OVERFLOW_HALF_F or vf <= _BIN64_UNDERFLOW_HALF_F
    fv = float(v)
    return (not math.isfinite(fv)) or fv <= 0.0


def _classified_seed_ratio_with_parity(
    sw_vals: Sequence[int | float | Fraction],
    so_vals: Sequence[int | float | Fraction],
) -> tuple[float | None, str, str | None]:
    """Compute one seed's arithmetic mean ratio with exact `Fraction` fallback on extreme scales (`> 1e100`,
    `< 1e-100`, exact integers `>= 2^53`) AND near-parity contrasts (`|sw_m - so_m| <= 1e-6 * max`), preserving
    exact `Fraction(score, n)` inputs without pre-division rounding (Sol R35/R36 P1-1, Sol R37 P0-2, Sol R38 P0-1)."""
    if not sw_vals or not so_vals:
        return None, "incomplete_or_nonfinite_bank", None
    if any(v <= 0 for v in sw_vals) or any(v <= 0 for v in so_vals):
        return None, "nonpositive_value", None
    sw_f_floats, sw_ext = _safe_scale_check(sw_vals)
    so_f_floats, so_ext = _safe_scale_check(so_vals)
    use_exact = sw_ext or so_ext
    if not use_exact:
        sw_m_est = float(statistics.mean(sw_f_floats))
        so_m_est = float(statistics.mean(so_f_floats))
        scale_est = max(sw_m_est, so_m_est)
        if scale_est > 0.0 and abs(sw_m_est - so_m_est) <= 1e-6 * scale_est:
            use_exact = True
        else:
            ps = safe_ratio(sw_m_est, so_m_est, require_positive_num=True)
            if ps is not None and ps > 0.0:
                return ps, "ok", None
            return None, ("numeric_overflow" if ps is None else "numeric_underflow"), None
    sw_m = sum((_to_exact_fraction(v) for v in sw_vals), Fraction(0)) / len(sw_vals)
    so_m = sum((_to_exact_fraction(v) for v in so_vals), Fraction(0)) / len(so_vals)
    ps_v, ps_st = _fraction_to_pos_float_classified(sw_m / so_m)
    pdir: str | None = None
    if ps_v == 1.0 and sw_m != so_m:
        pdir = "below_parity" if sw_m < so_m else "above_parity"
    return ps_v, ps_st, pdir


def _classified_seed_ratio(
    sw_vals: Sequence[int | float | Fraction],
    so_vals: Sequence[int | float | Fraction],
) -> tuple[float | None, str]:
    """Compute one seed's arithmetic mean ratio preserving exact integers >= 2^53, Fractions, extreme scales,
    and near-parity exact direction (Sol R35/R36 P1-1, Sol R37 P0-2, Sol R38 P0-1, Opus R35 P1-4)."""
    ps_v, ps_st, _ = _classified_seed_ratio_with_parity(sw_vals, so_vals)
    return ps_v, ps_st


def guarded_surplus_capture(
    y: int | float | Fraction | None,
    a: int | float | Fraction | None,
    o: int | float | Fraction | None,
    *,
    substrate: Mapping[str, Any],
    meta_y: Mapping[str, Any] | None = None,
    meta_a: Mapping[str, Any] | None = None,
    meta_o: Mapping[str, Any] | None = None,
    min_rel_surplus: int | float | Fraction = Fraction(1, 20),
    surplus_ci_low: float | None = None,
) -> dict[str, Any]:
    """Guarded Price-of-Anarchy Surplus Capture eta(k) = (Y - A) / (O - A) with strict precedence.

    Precedence:
    1. missing_or_nonfinite (Y, A, O, min_rel_surplus, or any of the 3 substrate coordinates missing/non-finite)
    2. incommensurate_inputs (supplied metadata non-mapping, missing/empty/ill-typed field, explicit invalid substrate_id, or mismatched across Y/A/O)
    3. degenerate_symmetric_alpha0 (alpha_info == alpha_spec == alpha_scale == 0)
    4. unverified_commensurability (non-zero substrate with all three metadata arguments omitted)
    5. invalid_oracle_dominated_by_autarky (exact O <= A)
    6. near_zero_surplus (exact relative surplus < min_rel_surplus [default exact 1/20 = 5%], or surplus_ci_low <= 0)
    7. undefined_overflow (exact rational result overflows finite IEEE-754 binary64)
    8. valid (correctly rounded unclipped eta, plus exact exceeds_reference_oracle boolean flag)
    """
    if (
        not (_is_finite_real_or_fraction(y) and _is_finite_real_or_fraction(a) and _is_finite_real_or_fraction(o))
        or not _is_finite_real_or_fraction(min_rel_surplus)
        or _to_exact_fraction(min_rel_surplus) < 0  # type: ignore[arg-type]
        or not isinstance(substrate, Mapping)
    ):
        return {"eta": None, "status": "missing_or_nonfinite", "exceeds_reference_oracle": None}

    # Require ALL THREE substrate coordinates explicitly present & finite (Sol R11 P1-2 / Opus R11 P1-5)!
    if not all(k in substrate for k in ("alpha_info", "alpha_spec", "alpha_scale")):
        return {"eta": None, "status": "missing_or_nonfinite", "exceeds_reference_oracle": None}
    raw_ai = substrate["alpha_info"]
    raw_as = substrate["alpha_spec"]
    raw_ac = substrate["alpha_scale"]
    if not (is_finite_number(raw_ai) and is_finite_number(raw_as) and is_finite_number(raw_ac)):
        return {"eta": None, "status": "missing_or_nonfinite", "exceeds_reference_oracle": None}

    def _valid_meta_field(field: str, val: Any) -> bool:
        if field in ("horizon", "k"):
            return isinstance(val, int) and not isinstance(val, bool) and val >= 1
        if field in ("substrate_id", "resource_budget", "estimand"):
            return isinstance(val, str) and bool(val.strip())
        return val is not None

    if meta_y is not None or meta_a is not None or meta_o is not None:
        metas = [meta_y, meta_a, meta_o]
        if any(not isinstance(m, Mapping) for m in metas):
            return {"eta": None, "status": "incommensurate_inputs", "exceeds_reference_oracle": None}
        required_keys = ("horizon", "substrate_id", "k", "resource_budget", "estimand")
        for key in required_keys:
            vals = [m.get(key) for m in metas]  # type: ignore[union-attr]
            if any(not _valid_meta_field(key, v) for v in vals) or not (vals[0] == vals[1] == vals[2]):
                return {
                    "eta": None,
                    "status": "incommensurate_inputs",
                    "mismatch_field": key,
                    "exceeds_reference_oracle": None,
                }
        # Validate `substrate_id` whenever the key is present in `substrate` (rejects explicit None/empty; Sol R14 P1-3)!
        if "substrate_id" in substrate:
            sub_id_expected = substrate["substrate_id"]
            if not _valid_meta_field("substrate_id", sub_id_expected) or meta_y.get("substrate_id") != sub_id_expected:  # type: ignore[union-attr]
                return {
                    "eta": None,
                    "status": "incommensurate_inputs",
                    "mismatch_field": "substrate_id",
                    "exceeds_reference_oracle": None,
                }

    alpha_info = float(raw_ai)
    alpha_spec = float(raw_as)
    alpha_scale = float(raw_ac)
    if alpha_info == 0.0 and alpha_spec == 0.0 and alpha_scale == 0.0:
        return {"eta": None, "status": "degenerate_symmetric_alpha0", "exceeds_reference_oracle": None}

    # Require explicit commensurability metadata before emitting numeric eta on non-zero substrates (Sol R12 P1-2)!
    if meta_y is None and meta_a is None and meta_o is None:
        return {"eta": None, "status": "unverified_commensurability", "exceeds_reference_oracle": None}

    # Exact rational arithmetic over all finite integer, Fraction, and binary64 inputs (Sol R15/R16 P1-1 / Opus R15 P1-7):
    # Default `min_rel_surplus = Fraction(1, 20)` preserves the exact 5% boundary (`Y=102, A=100, O=105 -> valid, eta=0.4`)!
    yf = _to_exact_fraction(y)  # type: ignore[arg-type]
    af = _to_exact_fraction(a)  # type: ignore[arg-type]
    of = _to_exact_fraction(o)  # type: ignore[arg-type]
    min_rel_f = _to_exact_fraction(min_rel_surplus)  # type: ignore[arg-type]

    denom_f = of - af
    if denom_f <= 0:
        return {"eta": None, "status": "invalid_oracle_dominated_by_autarky", "exceeds_reference_oracle": None}

    scale_f = max(abs(af), Fraction(1))
    rel_surplus_f = denom_f / scale_f
    if rel_surplus_f < min_rel_f:
        return {"eta": None, "status": "near_zero_surplus", "exceeds_reference_oracle": None}
    if surplus_ci_low is not None and (not is_finite_number(surplus_ci_low) or float(surplus_ci_low) <= 0.0):
        return {"eta": None, "status": "near_zero_surplus", "exceeds_reference_oracle": None}

    eta_f = (yf - af) / denom_f
    try:
        eta = float(eta_f)
    except OverflowError:
        return {"eta": None, "status": "undefined_overflow", "exceeds_reference_oracle": None}
    if not math.isfinite(eta):
        return {"eta": None, "status": "undefined_overflow", "exceeds_reference_oracle": None}
    return {
        "eta": eta,
        "status": "valid",
        "exceeds_reference_oracle": bool(yf > of),
    }


def matched_arithmetic_ratio(
    swarm_by_seed: Mapping[str, Sequence[float]],
    solo_by_seed: Mapping[str, Sequence[float]],
    seeds: Sequence[str],
    *,
    n_boot: int = 10_000,
    rng_seed: int = 20261102,
    expected_swarm_counts: Mapping[str, int] | None = None,
    expected_solo_counts: Mapping[str, int] | None = None,
    force_exact: bool = False,
) -> dict[str, Any]:
    """Compute equal-seed-weight arithmetic mean ratio and solo-conditional 95% percentile interval.

    Strictly requires ALL requested `seeds` to have complete, finite, positive banks (never silently
    drops a missing seed or undefined run while returning `status == "ok"`!).
    """
    req_seeds = [str(s) for s in seeds]
    if not req_seeds:
        return {
            "ratio": None, "shortfall": None, "ci_low": None, "ci_high": None,
            "ci_low_status": "no_matched_seeds", "ci_high_status": "no_matched_seeds",
            "requested_seeds": [], "matched_seeds": [], "rng_seed_used": rng_seed,
            "n_boot": n_boot, "status": "no_matched_seeds",
        }
    if len(set(req_seeds)) != len(req_seeds):
        return {
            "ratio": None, "shortfall": None, "ci_low": None, "ci_high": None,
            "ci_low_status": "duplicate_seeds", "ci_high_status": "duplicate_seeds",
            "requested_seeds": req_seeds, "matched_seeds": [], "rng_seed_used": rng_seed,
            "n_boot": n_boot, "status": "duplicate_seeds",
        }

    eff_swarm = {s: [v for v in (swarm_by_seed.get(s) or ()) if _is_finite_real_or_fraction(v)] for s in req_seeds}
    eff_solo = {s: [v for v in (solo_by_seed.get(s) or ()) if _is_finite_real_or_fraction(v)] for s in req_seeds}

    # Verify complete prespecified banks & zero nonfinite/dropped inputs!
    missing_or_incomplete = False
    for s in req_seeds:
        raw_sw = list(swarm_by_seed.get(s) or ())
        raw_so = list(solo_by_seed.get(s) or ())
        if not raw_sw or not raw_so:
            missing_or_incomplete = True
        if len(eff_swarm[s]) != len(raw_sw) or len(eff_solo[s]) != len(raw_so):
            missing_or_incomplete = True
        if expected_swarm_counts is not None and len(eff_swarm[s]) != int(expected_swarm_counts.get(s, 0)):
            missing_or_incomplete = True
        if expected_solo_counts is not None and len(eff_solo[s]) != int(expected_solo_counts.get(s, 0)):
            missing_or_incomplete = True

    if missing_or_incomplete:
        per_seed_safe: dict[str, float | None] = {}
        per_seed_safe_status: dict[str, str] = {}
        per_seed_safe_pdir: dict[str, str] = {}
        for s in req_seeds:
            raw_sw_s = list(swarm_by_seed.get(s) or ())
            raw_so_s = list(solo_by_seed.get(s) or ())
            seed_ok = (
                bool(raw_sw_s)
                and bool(raw_so_s)
                and len(eff_swarm[s]) == len(raw_sw_s)
                and len(eff_solo[s]) == len(raw_so_s)
                and (expected_swarm_counts is None or len(eff_swarm[s]) == int(expected_swarm_counts.get(s, 0)))
                and (expected_solo_counts is None or len(eff_solo[s]) == int(expected_solo_counts.get(s, 0)))
            )
            if seed_ok:
                ps_v, ps_st, ps_pdir = _classified_seed_ratio_with_parity(eff_swarm[s], eff_solo[s])
                per_seed_safe[s] = ps_v
                per_seed_safe_status[s] = ps_st
                if ps_pdir is not None:
                    per_seed_safe_pdir[s] = ps_pdir
            else:
                per_seed_safe[s] = None
                per_seed_safe_status[s] = "incomplete_or_nonfinite_bank"
        out_inc: dict[str, Any] = {
            "ratio": None,
            "shortfall": None,
            "numerator_mean": None,
            "denominator_mean": None,
            "per_seed_ratios": per_seed_safe,
            "per_seed_status": per_seed_safe_status,
            "ci_low": None,
            "ci_high": None,
            "ci_low_status": "incomplete_or_nonfinite_bank",
            "ci_high_status": "incomplete_or_nonfinite_bank",
            "ci_type": None,
            "requested_seeds": req_seeds,
            "matched_seeds": [s for s in req_seeds if per_seed_safe_status[s] == "ok"],
            "effective_sample": {
                "swarm_counts": {s: len(eff_swarm[s]) for s in req_seeds},
                "solo_counts": {s: len(eff_solo[s]) for s in req_seeds},
                "expected_swarm_counts": dict(expected_swarm_counts) if expected_swarm_counts is not None else None,
                "expected_solo_counts": dict(expected_solo_counts) if expected_solo_counts is not None else None,
            },
            "rng_seed_used": rng_seed,
            "n_boot": n_boot,
            "status": "incomplete_or_nonfinite_bank",
        }
        if per_seed_safe_pdir:
            out_inc["per_seed_parity_direction"] = per_seed_safe_pdir
        return out_inc

    # Strict positive-bank precondition BEFORE pooling (Sol R5 P1-3: no negative bank member can pass!)
    if any(v <= 0 for s in req_seeds for v in eff_swarm[s]) or any(
        v <= 0 for s in req_seeds for v in eff_solo[s]
    ):
        per_seed_np: dict[str, float | None] = {}
        per_seed_np_status: dict[str, str] = {}
        per_seed_np_pdir: dict[str, str] = {}
        for s in req_seeds:
            ps_v, ps_st, ps_pdir = _classified_seed_ratio_with_parity(eff_swarm[s], eff_solo[s])
            per_seed_np[s] = ps_v
            per_seed_np_status[s] = ps_st
            if ps_pdir is not None:
                per_seed_np_pdir[s] = ps_pdir
        out_np: dict[str, Any] = {
            "ratio": None,
            "shortfall": None,
            "numerator_mean": None,
            "denominator_mean": None,
            "per_seed_ratios": per_seed_np,
            "per_seed_status": per_seed_np_status,
            "ci_low": None,
            "ci_high": None,
            "ci_low_status": "nonpositive_value",
            "ci_high_status": "nonpositive_value",
            "ci_type": None,
            "requested_seeds": req_seeds,
            "matched_seeds": [s for s in req_seeds if per_seed_np_status[s] == "ok"],
            "effective_sample": {
                "swarm_counts": {s: len(eff_swarm[s]) for s in req_seeds},
                "solo_counts": {s: len(eff_solo[s]) for s in req_seeds},
            },
            "rng_seed_used": rng_seed,
            "n_boot": n_boot,
            "status": "nonpositive_value",
        }
        if per_seed_np_pdir:
            out_np["per_seed_parity_direction"] = per_seed_np_pdir
        return out_np

    eff_swarm_floats: dict[str, list[float]] = {}
    eff_solo_floats: dict[str, list[float]] = {}
    extreme_scale = False
    for s in req_seeds:
        swf, sw_ext = _safe_scale_check(eff_swarm[s])
        sof, so_ext = _safe_scale_check(eff_solo[s])
        eff_swarm_floats[s] = swf
        eff_solo_floats[s] = sof
        if sw_ext or so_ext:
            extreme_scale = True
    near_parity_exact = False
    if not extreme_scale:
        swarm_means_pre = {s: float(statistics.mean(eff_swarm_floats[s])) for s in req_seeds}
        solo_means_pre = {s: float(statistics.mean(eff_solo_floats[s])) for s in req_seeds}
        num_pre = float(statistics.mean(swarm_means_pre[s] for s in req_seeds))
        den_pre = float(statistics.mean(solo_means_pre[s] for s in req_seeds))
        if (
            abs(num_pre - den_pre) <= 1e-6 * max(num_pre, den_pre)
            or any(
                abs(swarm_means_pre[s] - solo_means_pre[s]) <= 1e-6 * max(swarm_means_pre[s], solo_means_pre[s])
                for s in req_seeds
            )
        ):
            near_parity_exact = True
    use_exact_rational = force_exact or extreme_scale or near_parity_exact
    ci_type = "solo_conditional_two_world" if len(req_seeds) == 2 else (
        "solo_conditional_seed1_only" if req_seeds == ["1"] else "solo_conditional_matched"
    )
    rng = np.random.default_rng(rng_seed)
    parity_direction: str | None = None
    per_seed_parity_direction: dict[str, str] = {}
    ci_low_parity_direction: str | None = None
    ci_high_parity_direction: str | None = None
    shortfall: float | None = None
    shortfall_status = "ok"
    reciprocal_m_star: float | None = None
    reciprocal_m_star_status: str | None = None

    def _run_exact_bootstrap_quantiles(
        num_exact: Fraction,
        solo_frac_lists: Mapping[str, list[Fraction]],
        rng_obj: Any,
    ) -> tuple[float | None, str, str | None, float | None, str, str | None]:
        n_s = len(req_seeds)
        per_seed_draw_keys: list[list[tuple[int, ...]]] = []
        per_seed_mean_caches: list[dict[tuple[int, ...], Fraction]] = []
        for s_k in req_seeds:
            m_s = len(solo_frac_lists[s_k])
            idx = rng_obj.integers(0, m_s, size=(n_boot, m_s))
            idx_sorted = np.sort(idx, axis=1)
            so_fs = solo_frac_lists[s_k]
            cache_s: dict[tuple[int, ...], Fraction] = {}
            keys_s: list[tuple[int, ...]] = []
            for row in idx_sorted.tolist():
                k_row = tuple(row)
                if k_row not in cache_s:
                    cache_s[k_row] = sum((so_fs[j] for j in k_row), Fraction(0)) / m_s
                keys_s.append(k_row)
            per_seed_draw_keys.append(keys_s)
            per_seed_mean_caches.append(cache_s)

        den_counts: Counter[Fraction] = Counter()
        if n_s == 1:
            c0 = per_seed_mean_caches[0]
            for k_row, cnt in Counter(per_seed_draw_keys[0]).items():
                den_counts[c0[k_row]] += cnt
        else:
            joint_counts = Counter(zip(*per_seed_draw_keys))
            for joint_k, cnt in joint_counts.items():
                d_f = sum((per_seed_mean_caches[i][joint_k[i]] for i in range(n_s)), Fraction(0)) / n_s
                den_counts[d_f] += cnt

        sorted_dens_desc = sorted(den_counts.items(), key=lambda kv: kv[0], reverse=True)

        def _order_stat_den(target_idx: int) -> Fraction:
            seen = 0
            for d_val, cnt in sorted_dens_desc:
                seen += cnt
                if target_idx < seen:
                    return d_val
            return sorted_dens_desc[-1][0]

        def _exact_quantile_ratio(q_f: Fraction) -> tuple[float | None, str, str | None]:
            pos_f = q_f * (n_boot - 1)
            lo_i = pos_f.numerator // pos_f.denominator
            hi_i = lo_i if pos_f == lo_i else lo_i + 1
            frac_f = pos_f - lo_i
            r_lo = num_exact / _order_stat_den(lo_i)
            if hi_i == lo_i:
                q_exact = r_lo
            else:
                r_hi = num_exact / _order_stat_den(hi_i)
                q_exact = (1 - frac_f) * r_lo + frac_f * r_hi
            qv, qst = _fraction_to_pos_float_classified(q_exact)
            qpdir: str | None = None
            if qv == 1.0 and q_exact != 1:
                qpdir = "below_parity" if q_exact < 1 else "above_parity"
            return qv, qst, qpdir

        lo_v, lo_st, lo_pd = _exact_quantile_ratio(Fraction(1, 40))
        hi_v, hi_st, hi_pd = _exact_quantile_ratio(Fraction(39, 40))
        return lo_v, lo_st, lo_pd, hi_v, hi_st, hi_pd

    if not use_exact_rational:
        # Normal-scale non-parity banks (`[1e-100, 1e100]`, no integers >= 2^53, well clear of 1.0):
        # mathematically immune to binary64 overflow, underflow, subnormal rounding, and parity reversal;
        # preserves 0.0 ULP identity across all 25 issued ERiDU cells!
        swarm_means = swarm_means_pre
        solo_means = solo_means_pre
        num: float | None = num_pre
        den: float | None = den_pre
        num_status = "ok"
        den_status = "ok"
        ratio = safe_ratio(num, den, require_positive_num=True)
        ratio_status = "ok" if (ratio is not None and ratio > 0.0) else (
            "numeric_overflow" if (num is not None and den is not None and num > 0.0 and den > 0.0 and ratio is None)
            else ("numeric_underflow" if (num is not None and den is not None and num > 0.0 and den > 0.0) else "nonpositive_value")
        )
        shortfall = (1.0 - ratio) if ratio is not None else None
        per_seed: dict[str, float | None] = {}
        per_seed_statuses: dict[str, str] = {}
        for s in req_seeds:
            ps, ps_st, ps_pdir = _classified_seed_ratio_with_parity(eff_swarm[s], eff_solo[s])
            per_seed[s] = ps
            per_seed_statuses[s] = ps_st
            if ps_pdir is not None:
                per_seed_parity_direction[s] = ps_pdir

        ci_low: float | None = None
        ci_high: float | None = None
        ci_low_status = "ok"
        ci_high_status = "ok"
        if n_boot > 0 and num is not None and num > 0.0:
            boot_dens = np.zeros(n_boot, dtype=np.float64)
            for s in req_seeds:
                arr = np.asarray(eff_solo_floats[s], dtype=np.float64)
                idx = rng.integers(0, len(arr), size=(n_boot, len(arr)))
                boot_dens += arr[idx].mean(axis=1)
            boot_dens /= float(len(req_seeds))

            if np.any(boot_dens <= 0.0) or not np.all(np.isfinite(boot_dens)):
                ci_low_status = "numeric_overflow"
                ci_high_status = "numeric_overflow"
            else:
                with np.errstate(over="ignore", divide="ignore", invalid="ignore"):
                    boot_ratios = num / boot_dens
                if np.all(np.isfinite(boot_ratios)) and np.all(boot_ratios > 0.0):
                    ci_low = float(np.percentile(boot_ratios, 2.5))
                    ci_high = float(np.percentile(boot_ratios, 97.5))
                    # If either bootstrap endpoint grazes parity (within 1e-6 of 1.0), re-evaluate exact rational
                    # quantiles with identical RNG stream so endpoint parity direction is never lost (Sol R38 P1-1)!
                    if abs(ci_low - 1.0) <= 1e-6 or abs(ci_high - 1.0) <= 1e-6:
                        num_f_b = sum(
                            (sum((_to_exact_fraction(v) for v in eff_swarm[s]), Fraction(0)) / len(eff_swarm[s]) for s in req_seeds),
                            Fraction(0),
                        ) / len(req_seeds)
                        solo_fl_b = {s: [_to_exact_fraction(v) for v in eff_solo[s]] for s in req_seeds}
                        (
                            ci_low, ci_low_status, ci_low_parity_direction,
                            ci_high, ci_high_status, ci_high_parity_direction,
                        ) = _run_exact_bootstrap_quantiles(num_f_b, solo_fl_b, np.random.default_rng(rng_seed))
                else:
                    ci_low_status = "numeric_overflow"
                    ci_high_status = "numeric_overflow"
        else:
            ci_low_status = "no_bootstrap_draws"
            ci_high_status = "no_bootstrap_draws"
    else:
        # Exact-rational path for extreme scales, exact integers >= 2^53, AND near-parity contrasts
        # (Sol R34 P0-1, Sol R37 P0-2, Sol R38 P0-1, Opus R34 P1-1/P1-2/P1-4): evaluates pooled means, shortfall,
        # parity direction, per-seed ratios, and linearly interpolated bootstrap percentiles in exact `Fraction`
        # with zero intermediate rounding, preventing parity-direction reversals and cancellation!
        n_seeds = len(req_seeds)
        swarm_means_f = {
            s: sum((_to_exact_fraction(v) for v in eff_swarm[s]), Fraction(0)) / len(eff_swarm[s])
            for s in req_seeds
        }
        solo_f_lists = {s: [_to_exact_fraction(v) for v in eff_solo[s]] for s in req_seeds}
        solo_means_f = {
            s: sum(solo_f_lists[s], Fraction(0)) / len(solo_f_lists[s])
            for s in req_seeds
        }
        num_f = sum(swarm_means_f.values(), Fraction(0)) / n_seeds
        den_f = sum(solo_means_f.values(), Fraction(0)) / n_seeds
        ratio_f = num_f / den_f

        num, num_status = _fraction_to_pos_float_classified(num_f)
        den, den_status = _fraction_to_pos_float_classified(den_f)
        ratio, ratio_status = _fraction_to_pos_float_classified(ratio_f)
        if ratio is not None:
            shortfall, shortfall_status = _fraction_to_signed_float_classified(Fraction(1) - ratio_f)
            if ratio == 1.0 and num_f != den_f:
                parity_direction = "below_parity" if num_f < den_f else "above_parity"
        if (ratio is None and ratio_status in ("numeric_overflow", "numeric_underflow")) or (
            ratio is not None and (ratio < 1e-300 or ratio > 1e300)
        ):
            # Independent pre-rounding Coasean reciprocal classification across overflow, underflow,
            # and both subnormal reciprocal-boundary regimes (Sol R39 P1-3, Sol R40 P0-2, Sol R41 P1-2, Opus R41 P1-3)!
            reciprocal_m_star, reciprocal_m_star_status = _fraction_to_pos_float_classified(den_f / num_f)

        per_seed = {}
        per_seed_statuses = {}
        for s in req_seeds:
            ps_val, ps_st = _fraction_to_pos_float_classified(swarm_means_f[s] / solo_means_f[s])
            per_seed[s] = ps_val
            per_seed_statuses[s] = ps_st
            if ps_val == 1.0 and swarm_means_f[s] != solo_means_f[s]:
                per_seed_parity_direction[s] = (
                    "below_parity" if swarm_means_f[s] < solo_means_f[s] else "above_parity"
                )

        ci_low = None
        ci_high = None
        ci_low_status = "no_bootstrap_draws"
        ci_high_status = "no_bootstrap_draws"
        if n_boot > 0:
            (
                ci_low, ci_low_status, ci_low_parity_direction,
                ci_high, ci_high_status, ci_high_parity_direction,
            ) = _run_exact_bootstrap_quantiles(num_f, solo_f_lists, rng)

    all_seeds_ok = all(st == "ok" for st in per_seed_statuses.values())
    finite_seed_vals = [v for v in per_seed.values() if v is not None] if all_seeds_ok else []
    out_ar: dict[str, Any] = {
        "ratio": ratio,
        "shortfall": shortfall,
        "numerator_mean": num,
        "denominator_mean": den,
        "per_seed_ratios": per_seed,
        "seed_min": min(finite_seed_vals) if finite_seed_vals else None,
        "seed_max": max(finite_seed_vals) if finite_seed_vals else None,
        "ci_low": ci_low,
        "ci_high": ci_high,
        "ci_type": ci_type if (ci_low is not None or ci_high is not None or ratio_status == "ok") else None,
        "requested_seeds": req_seeds,
        "matched_seeds": list(req_seeds),
        "effective_sample": {
            "swarm_counts": {s: len(eff_swarm[s]) for s in req_seeds},
            "solo_counts": {s: len(eff_solo[s]) for s in req_seeds},
        },
        "rng_seed_used": rng_seed,
        "n_boot": n_boot,
        "status": ratio_status,
    }
    if parity_direction is not None:
        out_ar["parity_direction"] = parity_direction
    if per_seed_parity_direction:
        out_ar["per_seed_parity_direction"] = per_seed_parity_direction
    if ci_low_parity_direction is not None:
        out_ar["ci_low_parity_direction"] = ci_low_parity_direction
    if ci_high_parity_direction is not None:
        out_ar["ci_high_parity_direction"] = ci_high_parity_direction
    if shortfall_status != "ok":
        out_ar["shortfall_status"] = shortfall_status
    if reciprocal_m_star_status is not None:
        out_ar["reciprocal_m_star"] = reciprocal_m_star
        out_ar["reciprocal_m_star_status"] = reciprocal_m_star_status
    if not all_seeds_ok:
        out_ar["per_seed_status"] = per_seed_statuses
    if num_status != "ok":
        out_ar["numerator_mean_status"] = num_status
    if den_status != "ok":
        out_ar["denominator_mean_status"] = den_status
    if ci_low_status != "ok":
        out_ar["ci_low_status"] = ci_low_status
    if ci_high_status != "ok":
        out_ar["ci_high_status"] = ci_high_status
    return out_ar


def _safe_exp_classified(x: float) -> tuple[float | None, str]:
    """Overflow/underflow-classified `math.exp(x)` distinguishing positive finite output from
    `numeric_overflow` and positive-estimand `numeric_underflow` to 0.0 (Sol R33 P0-2, Opus R33 P1-2)."""
    if not math.isfinite(x):
        return None, ("numeric_overflow" if x > 0.0 else "numeric_underflow")
    try:
        v = math.exp(x)
    except OverflowError:
        return None, "numeric_overflow"
    if not math.isfinite(v):
        return None, "numeric_overflow"
    if v <= 0.0:
        return None, "numeric_underflow"
    return v, "ok"


def _safe_exp(x: float) -> float | None:
    """Overflow/underflow-safe `math.exp(x)` returning None when non-finite or underflowing to 0.0."""
    v, _ = _safe_exp_classified(x)
    return v


def _safe_log_mean(values: Sequence[float]) -> float:
    """Scale-safe `ln(mean(values))` for positive finite inputs without overflow (`1e308`) or underflow (`1e-300`),
    returning exact `math.log(vmax)` on equal-valued banks and preserving bit-identical normal-scale arithmetic
    on issued ERiDU corpus values (Sol R32 P0-2, Sol R33 P1-2)."""
    vals = [float(v) for v in values]
    vmax = max(vals)
    vmin = min(vals)
    if vmin == vmax:
        return math.log(vmax)
    if vmax <= 1e100 and vmin >= 1e-100 and vmax * float(len(vals)) <= 1e150:
        return math.log(float(statistics.mean(vals)))
    scaled_mean = sum(v / vmax for v in vals) / float(len(vals))
    return math.log(vmax) + math.log(scaled_mean)


def _exact_multinomial_log_mean(values: Sequence[float], k: int) -> float:
    """Exact E[ln((1/k) * sum_{r=1}^k X_r)] for k iid draws with replacement from `values`.

    Enumerates all C(k + m - 1, m - 1) count vectors (c_1, ..., c_m) summing to k with exact
    multinomial probabilities k! / (c_1!...c_m! * m^k). Zero Monte Carlo jitter, returns exact
    `math.log(vmax)` on degenerate equal banks (Sol R33 P1-2), and uses per-composition max-rescaling
    on extreme-scale banks (`> 1e100` or `< 1e-100`) so neither `1e308` overflow nor `[1e308, 1e-300]`
    underflow occurs (Sol R32 P0-2)!
    """
    m = len(values)
    vals = [float(v) for v in values]
    vmax = max(vals)
    vmin = min(vals)
    if vmin == vmax:
        return math.log(vmax)
    use_scaled = vmax > 1e100 or vmin < 1e-100 or (vmax * float(k)) > 1e150
    log_k_fact = math.lgamma(k + 1)
    k_log_m = k * math.log(m)
    lgamma_cache = [math.lgamma(c + 1) for c in range(k + 1)]
    inv_k = 1.0 / float(k)

    if not use_scaled:
        def _compositions(rem: int, bins: int, start_idx: int, log_denom: float, weighted_sum: float) -> tuple[float, float]:
            if bins == 1:
                c = rem
                prob = math.exp(log_k_fact - (log_denom + lgamma_cache[c]) - k_log_m)
                mean_val = (weighted_sum + c * vals[start_idx]) * inv_k
                return prob * math.log(mean_val), prob
            acc_e = 0.0
            acc_p = 0.0
            v = vals[start_idx]
            for c in range(rem + 1):
                e_sub, p_sub = _compositions(rem - c, bins - 1, start_idx + 1, log_denom + lgamma_cache[c], weighted_sum + c * v)
                acc_e += e_sub
                acc_p += p_sub
            return acc_e, acc_p

        exp_ln, total_p = _compositions(k, m, 0, 0.0, 0.0)
    else:
        counts = [0] * m

        def _compositions_scaled(rem: int, bins: int, start_idx: int, log_denom: float) -> tuple[float, float]:
            if bins == 1:
                counts[start_idx] = rem
                prob = math.exp(log_k_fact - (log_denom + lgamma_cache[rem]) - k_log_m)
                c_max = max(vals[idx] for idx, cnt in enumerate(counts) if cnt > 0)
                mean_scaled = sum(cnt * (vals[idx] / c_max) for idx, cnt in enumerate(counts) if cnt > 0) * inv_k
                log_mean = math.log(c_max) + math.log(mean_scaled)
                return prob * log_mean, prob
            acc_e = 0.0
            acc_p = 0.0
            for c in range(rem + 1):
                counts[start_idx] = c
                e_sub, p_sub = _compositions_scaled(rem - c, bins - 1, start_idx + 1, log_denom + lgamma_cache[c])
                acc_e += e_sub
                acc_p += p_sub
            return acc_e, acc_p

        exp_ln, total_p = _compositions_scaled(k, m, 0, 0.0)
        if total_p > 0.0:
            exp_ln /= total_p

    if abs(total_p - 1.0) > 1e-9:
        raise RuntimeError(f"Multinomial probability normalization error: sum={total_p}")
    return exp_ln


def _safe_log_mean_relative(values: Sequence[float], anchor: float) -> float:
    """Exact-rational centered `ln(mean(values) / anchor)` avoiding subnormal rounding, overflow,
    underflow, and near-parity log cancellation (Sol R34 P1-2)."""
    anchor_f = _to_exact_fraction(anchor)
    mean_f = sum((_to_exact_fraction(v) for v in values), Fraction(0)) / len(values)
    return _exact_fraction_log(mean_f / anchor_f)


def _exact_multinomial_log_mean_relative(values: Sequence[float], k: int, anchor: float) -> float:
    """Centered exact E[ln(((1/k) * sum_{r=1}^k X_r) / anchor)] for extreme-scale or near-parity banks
    (Sol R34 P1-2)."""
    m = len(values)
    vals = [float(v) for v in values]
    vmax = max(vals)
    vmin = min(vals)
    if vmin == vmax:
        return _safe_log_mean_relative([vmax], anchor)
    anchor_f = _to_exact_fraction(anchor)
    log_k_fact = math.lgamma(k + 1)
    k_log_m = k * math.log(m)
    lgamma_cache = [math.lgamma(c + 1) for c in range(k + 1)]
    inv_k = 1.0 / float(k)

    # Sterbenz-exact shifted path when all solo values lie within [0.5 * anchor, 2.0 * anchor]:
    all_near = all(0.5 * anchor <= v <= 2.0 * anchor for v in vals)
    if all_near:
        rel_deltas = [float((_to_exact_fraction(v) - anchor_f) / anchor_f) for v in vals]

        def _comp_near(rem: int, bins: int, start_idx: int, log_denom: float, weighted_delta: float) -> tuple[float, float]:
            if bins == 1:
                c = rem
                prob = math.exp(log_k_fact - (log_denom + lgamma_cache[c]) - k_log_m)
                comp_delta = (weighted_delta + c * rel_deltas[start_idx]) * inv_k
                return prob * math.log1p(comp_delta), prob
            acc_e = 0.0
            acc_p = 0.0
            d_v = rel_deltas[start_idx]
            for c in range(rem + 1):
                e_sub, p_sub = _comp_near(
                    rem - c, bins - 1, start_idx + 1, log_denom + lgamma_cache[c], weighted_delta + c * d_v
                )
                acc_e += e_sub
                acc_p += p_sub
            return acc_e, acc_p

        exp_ln, total_p = _comp_near(k, m, 0, 0.0, 0.0)
        if abs(total_p - 1.0) > 1e-9:
            raise RuntimeError(f"Multinomial probability normalization error: sum={total_p}")
        return exp_ln / total_p if total_p > 0.0 else exp_ln

    counts = [0] * m
    log_anchor_by_val = [_exact_fraction_log(_to_exact_fraction(v) / anchor_f) for v in vals]

    def _comp_wide(rem: int, bins: int, start_idx: int, log_denom: float) -> tuple[float, float]:
        if bins == 1:
            counts[start_idx] = rem
            prob = math.exp(log_k_fact - (log_denom + lgamma_cache[rem]) - k_log_m)
            max_idx = max((idx for idx, cnt in enumerate(counts) if cnt > 0), key=lambda idx: vals[idx])
            c_max = vals[max_idx]
            mean_scaled = sum(cnt * (vals[idx] / c_max) for idx, cnt in enumerate(counts) if cnt > 0) * inv_k
            log_ratio = log_anchor_by_val[max_idx] + math.log(mean_scaled)
            return prob * log_ratio, prob
        acc_e = 0.0
        acc_p = 0.0
        for c in range(rem + 1):
            counts[start_idx] = c
            e_sub, p_sub = _comp_wide(rem - c, bins - 1, start_idx + 1, log_denom + lgamma_cache[c])
            acc_e += e_sub
            acc_p += p_sub
        return acc_e, acc_p

    exp_ln, total_p = _comp_wide(k, m, 0, 0.0)
    if abs(total_p - 1.0) > 1e-9:
        raise RuntimeError(f"Multinomial probability normalization error: sum={total_p}")
    return exp_ln / total_p if total_p > 0.0 else exp_ln


_EXACT_MULTINOMIAL_POWER_CAP = 5_000
_EXACT_SUBSET_POWER_CAP = 50_000
_GEO_BOUNDARY_NEAR_TOL = Decimal("1e-30")
_GEO_PREC120_CERTIFIED_EPS = Decimal("1e-90")


def _exact_root_to_pos_float_classified(
    exact_prod: Fraction,
    root_power: int,
    d_dec: Decimal,
) -> tuple[float | None, str]:
    """IEEE-754 correctly rounded (ties-to-even) binary64 value and exact overflow/underflow classification
    for `exact_prod**(1/root_power)` on the capped exact-product path (Sol R36 P0-1, Sol R40 P1-2, Opus R40 P1-5)."""
    if exact_prod <= 0:
        return None, "nonpositive_value"
    if exact_prod == 1:
        return 1.0, "ok"
    if root_power == 1:
        return _fraction_to_pos_float_classified(exact_prod)
    if d_dec > Decimal("709.0"):
        ov_num = ((1 << 54) - 1) ** root_power
        rhs = (exact_prod.denominator * ov_num) << (970 * root_power)
        if exact_prod.numerator >= rhs:
            return None, "numeric_overflow"
    if d_dec < Decimal("-744.0"):
        lhs_bits = exact_prod.numerator.bit_length() + 1075 * root_power
        rhs_bits = exact_prod.denominator.bit_length()
        if lhs_bits < rhs_bits or (
            lhs_bits == rhs_bits
            and (exact_prod.numerator << (1075 * root_power)) <= exact_prod.denominator
        ):
            return None, "numeric_underflow"
    with localcontext() as ctx:
        ctx.prec = 100
        val_dec = d_dec.exp()
        f = float(val_dec)
        if not math.isfinite(f):
            f = sys.float_info.max
        elif f <= 0.0:
            f = math.ulp(0.0)
        # Resolve exact or near IEEE-754 binary64 rounding midpoints using exact integer powers!
        candidates: list[tuple[float, float]] = []
        if f < sys.float_info.max:
            candidates.append((f, math.nextafter(f, math.inf)))
        if f > math.ulp(0.0):
            candidates.append((math.nextafter(f, 0.0), f))
        for lo_f, hi_f in candidates:
            mid_f = (Fraction(lo_f) + Fraction(hi_f)) / 2
            mid_dec = Decimal(mid_f.numerator) / Decimal(mid_f.denominator)
            if abs(val_dec - mid_dec) <= Decimal("1e-50") * val_dec:
                lhs = exact_prod.numerator * (mid_f.denominator ** root_power)
                rhs = exact_prod.denominator * (mid_f.numerator ** root_power)
                if lhs > rhs:
                    return hi_f, "ok"
                if lhs < rhs:
                    return lo_f, "ok"
                lo_bits = struct.unpack(">Q", struct.pack(">d", lo_f))[0]
                return (lo_f if (lo_bits & 1) == 0 else hi_f), "ok"
    return f, "ok"


def _classify_exact_root_near_boundary(
    exact_prod: Fraction,
    root_power: int,
    d_dec: Decimal,
) -> tuple[float | None, str]:
    """Decide IEEE-754 binary64 overflow/underflow and midpoint ties EXACTLY for `exact_prod**(1/root_power)`."""
    return _exact_root_to_pos_float_classified(exact_prod, root_power, d_dec)


def _classify_geo_log_at_prec120(
    d_120: Decimal,
    *,
    eps_bound: Decimal = _GEO_PREC120_CERTIFIED_EPS,
) -> tuple[float | None, str]:
    """Error-bounded IEEE-754 binary64 boundary classifier at `prec=120` for large multinomial/subset portfolios
    whose exact rational power degree exceeds the exact-product cap; fails closed as
    `numeric_boundary_indeterminate` whenever `d_120` lies within `eps_bound` of an exact tie (Sol R36 P0-1)."""
    with localcontext() as ctx:
        ctx.prec = 120
        ov_ln_120 = Decimal(2**1024 - 2**970).ln()
        un_ln_120 = -Decimal(1075) * Decimal(2).ln()
        if d_120 >= ov_ln_120 + eps_bound:
            return None, "numeric_overflow"
        if d_120 <= un_ln_120 - eps_bound:
            return None, "numeric_underflow"
        if abs(d_120 - ov_ln_120) < eps_bound or abs(d_120 - un_ln_120) < eps_bound:
            return None, "numeric_boundary_indeterminate"
        val_120 = d_120.exp()
        f = float(val_120)
        if not math.isfinite(f):
            f = sys.float_info.max
        elif f <= 0.0:
            f = math.ulp(0.0)
        return f, "ok"


def _fraction_ln_decimal(f: Fraction, prec: int) -> Decimal:
    """Compute `ln(f)` to `prec` full significant digits for any positive `Fraction` without cancellation near unity
    via exact-difference Mercator expansion `ln(1 + delta)` when `|f - 1| < 1e-10` and power-of-2 bit scaling on
    extreme exponents so `Decimal` `Emax/Emin` can never overflow (Sol R37 P1-3, Sol R39 P0-2)."""
    if f == 1:
        return Decimal(0)
    num, den = f.numerator, f.denominator
    diff = num - den
    if abs(diff) * 10_000_000_000 < den:
        with localcontext() as ctx:
            ctx.prec = prec + 12
            d1 = Decimal(diff) / Decimal(den)
            acc = d1
            pow_d = d1
            tol = abs(d1) * (Decimal(10) ** (-(prec + 6)))
            n_term = 2
            while True:
                pow_d = -pow_d * d1
                term = pow_d / Decimal(n_term)
                acc += term
                if term == 0 or abs(term) <= tol:
                    break
                n_term += 1
        with localcontext() as out_ctx:
            out_ctx.prec = prec
            return +acc
    e = num.bit_length() - den.bit_length()
    if abs(e) > 100:
        scaled = Fraction(num, den << e) if e > 0 else Fraction(num << (-e), den)
        with localcontext() as ctx:
            ctx.prec = prec + 15
            res = (Decimal(scaled.numerator) / Decimal(scaled.denominator)).ln() + Decimal(e) * Decimal(2).ln()
    else:
        with localcontext() as ctx:
            ctx.prec = prec + 15
            res = (Decimal(num) / Decimal(den)).ln()
    with localcontext() as out_ctx:
        out_ctx.prec = prec
        return +res


def _balanced_fraction_tree_product(factors: Sequence[Fraction]) -> Fraction:
    """Divide-and-conquer binary product tree of `Fraction`s for fast O(N log^2 N) reduction."""
    n = len(factors)
    if n == 0:
        return Fraction(1)
    if n == 1:
        return factors[0]
    if n == 2:
        return factors[0] * factors[1]
    mid = n // 2
    return _balanced_fraction_tree_product(factors[:mid]) * _balanced_fraction_tree_product(factors[mid:])


def _eval_multinomial_seed_log_dec_with_mass(
    sw_m: Fraction,
    so_fs: Sequence[Fraction],
    k: int,
    prec: int,
) -> tuple[Decimal, Decimal]:
    """Exact integer multinomial `(E[ln(sw_m / X_bar)], E[|ln(sw_m / X_bar)|])` in C `Decimal` at `prec` digits.

    Returns both the signed contrast and the pre-cancellation weighted log-term magnitude mass so oversized
    within-seed cancellation can never hide behind an already-cancelled seed total (Sol/Opus R39 P0-1).
    """
    n_bank = len(so_fs)
    with localcontext() as mctx:
        mctx.prec = prec
        fact = [math.factorial(i) for i in range(k + 1)]
        k_fact = fact[k]
        m_pow_k = Decimal(n_bank) ** k
        sw_m_k_f = sw_m * k
        counts = [0] * n_bank

        def _comp_dec(rem: int, bins: int, start_idx: int, prod_fact: int) -> tuple[Decimal, Decimal]:
            if bins == 1:
                counts[start_idx] = rem
                pf = prod_fact * fact[rem]
                prob_d = Decimal(k_fact // pf) / m_pow_k
                c_sum_f = sum(
                    (so_fs[idx] * cnt for idx, cnt in enumerate(counts) if cnt > 0),
                    Fraction(0),
                )
                r_f = sw_m_k_f / c_sum_f
                term = prob_d * _fraction_ln_decimal(r_f, prec)
                return term, abs(term)
            acc = Decimal(0)
            acc_abs = Decimal(0)
            for c_cnt in range(rem + 1):
                counts[start_idx] = c_cnt
                t_s, t_a = _comp_dec(rem - c_cnt, bins - 1, start_idx + 1, prod_fact * fact[c_cnt])
                acc += t_s
                acc_abs += t_a
            return acc, acc_abs

        return _comp_dec(k, n_bank, 0, 1)


def _eval_multinomial_seed_log_dec(
    sw_m: Fraction,
    so_fs: Sequence[Fraction],
    k: int,
    prec: int,
) -> Decimal:
    """Exact integer multinomial expected log contrast `E[ln(sw_m / X_bar)]` in C `Decimal` at `prec` digits."""
    val, _ = _eval_multinomial_seed_log_dec_with_mass(sw_m, so_fs, k, prec)
    return val


def _exact_multinomial_seed_product(sw_m: Fraction, so_fs: Sequence[Fraction], k: int) -> Fraction:
    """Exact rational product `prod_{c} (sw_m / X_bar_c)^{mult(c)}` over all `n_bank^k` multinomial draws."""
    n_bank = len(so_fs)
    fact = [math.factorial(i) for i in range(k + 1)]
    k_fact = fact[k]
    sw_m_k_f = sw_m * k
    counts = [0] * n_bank
    ratio_exps: Counter[Fraction] = Counter()

    def _collect(rem: int, bins: int, start_idx: int, prod_fact: int) -> None:
        if bins == 1:
            counts[start_idx] = rem
            mult = k_fact // (prod_fact * fact[rem])
            c_sum_f = sum(
                (so_fs[idx] * cnt for idx, cnt in enumerate(counts) if cnt > 0),
                Fraction(0),
            )
            ratio_exps[sw_m_k_f / c_sum_f] += mult
            return
        for c_cnt in range(rem + 1):
            counts[start_idx] = c_cnt
            _collect(rem - c_cnt, bins - 1, start_idx + 1, prod_fact * fact[c_cnt])

    _collect(k, n_bank, 0, 1)
    return _balanced_fraction_tree_product([r ** exp for r, exp in ratio_exps.items()])


def _geo_port_high_precision_eval_detail(
    sw_by_seed: Mapping[str, Sequence[int | float | Fraction]],
    so_by_seed: Mapping[str, Sequence[int | float | Fraction]],
    req_seeds: Sequence[str],
    k: int,
    plugin_log_bias: float | None,
    *,
    exact_zero_bias: bool = False,
    plugin_log_bias_f: Fraction | None = None,
) -> dict[str, Any]:
    """High-precision Geo-Port evaluator using unconditional exact `Fraction` rational product logs for both
    per-seed and pooled outputs within the unified caps (`M <= 50,000` deterministic/subset/naive; `M <= 5,000`
    multinomial) — eliminating ALL within-seed and cross-seed log cancellation — plus exact integer inequalities
    against `(2^1024 - 2^970)^M` and `(2^-1075)^M`, pre-cancellation `sum|term|` error bounds with adaptive
    `prec in {120, 240, 480}` escalation (starting at `prec >= 80` for multinomial) and fail-closed
    `numeric_boundary_indeterminate` above the caps, exact pre-rounding Coasean reciprocal boundary classification,
    exact rational `plugin_log_bias_f` subtraction with `bias_adj_parity_direction`, and Mercator `ln(1 + delta)`
    (Sol/Opus R35..R39)."""
    n_seeds = len(req_seeds)
    sw_means_f = {
        s: sum((_to_exact_fraction(v) for v in sw_by_seed[s]), Fraction(0)) / len(sw_by_seed[s])
        for s in req_seeds
    }
    so_lists_f = {s: [_to_exact_fraction(v) for v in so_by_seed[s]] for s in req_seeds}

    port_c: dict[str, int] = {}
    seed_port_cap: dict[str, int] = {}
    has_multinomial = False
    for s in req_seeds:
        so_fs = so_lists_f[s]
        n_bank = len(so_fs)
        if k == n_bank or min(so_fs) == max(so_fs):
            port_c[s] = 1
            seed_port_cap[s] = _EXACT_SUBSET_POWER_CAP
        elif k < n_bank:
            port_c[s] = math.comb(n_bank, k)
            seed_port_cap[s] = _EXACT_SUBSET_POWER_CAP
        else:
            has_multinomial = True
            port_c[s] = n_bank ** k
            seed_port_cap[s] = _EXACT_MULTINOMIAL_POWER_CAP
    L_p = math.lcm(*port_c.values())
    M_p = n_seeds * L_p
    exact_cap_p = _EXACT_MULTINOMIAL_POWER_CAP if has_multinomial else _EXACT_SUBSET_POWER_CAP

    naive_c = {
        s: (1 if min(so_lists_f[s]) == max(so_lists_f[s]) else len(so_lists_f[s]))
        for s in req_seeds
    }
    L_n = math.lcm(*naive_c.values())
    M_n = n_seeds * L_n

    seed_port_prods: dict[str, Fraction] = {}
    seed_naive_prods: dict[str, Fraction] = {}

    def _build_seed_port_product(s: str) -> Fraction:
        cached = seed_port_prods.get(s)
        if cached is not None:
            return cached
        sw_m = sw_means_f[s]
        so_fs = so_lists_f[s]
        n_bank = len(so_fs)
        if port_c[s] == 1:
            seed_p = sw_m / (sum(so_fs, Fraction(0)) / n_bank)
        elif k < n_bank:
            cm_counts: Counter[Fraction] = Counter(
                sum(c, Fraction(0)) / k for c in itertools.combinations(so_fs, k)
            )
            seed_p = _balanced_fraction_tree_product([(sw_m / cm) ** cnt for cm, cnt in cm_counts.items()])
        else:
            seed_p = _exact_multinomial_seed_product(sw_m, so_fs, k)
        seed_port_prods[s] = seed_p
        return seed_p

    def _build_seed_naive_product(s: str) -> Fraction:
        cached = seed_naive_prods.get(s)
        if cached is not None:
            return cached
        sw_m = sw_means_f[s]
        so_fs = so_lists_f[s]
        if naive_c[s] == 1:
            seed_n = sw_m / so_fs[0]
        else:
            x_counts: Counter[Fraction] = Counter(so_fs)
            seed_n = _balanced_fraction_tree_product([(sw_m / x_f) ** cnt for x_f, cnt in x_counts.items()])
        seed_naive_prods[s] = seed_n
        return seed_n

    def _build_exact_port_product() -> Fraction:
        return _balanced_fraction_tree_product(
            [_build_seed_port_product(s) ** (L_p // port_c[s]) for s in req_seeds]
        )

    def _build_exact_naive_product() -> Fraction:
        return _balanced_fraction_tree_product(
            [_build_seed_naive_product(s) ** (L_n // naive_c[s]) for s in req_seeds]
        )

    def _recompute_seed_port_at_prec_with_mass(s: str, prec: int) -> tuple[Decimal, Decimal]:
        with localcontext() as pctx:
            pctx.prec = prec
            if port_c[s] <= seed_port_cap[s]:
                sp = _build_seed_port_product(s)
                d_val = _fraction_ln_decimal(sp, prec) / Decimal(port_c[s])
                return d_val, abs(d_val)
            sw_m = sw_means_f[s]
            so_fs = so_lists_f[s]
            n_bank = len(so_fs)
            if k < n_bank:
                acc_p = Decimal(0)
                acc_abs = Decimal(0)
                n_combos = port_c[s]
                for c in itertools.combinations(so_fs, k):
                    c_m = sum(c, Fraction(0)) / k
                    term = _fraction_ln_decimal(sw_m / c_m, prec)
                    acc_p += term
                    acc_abs += abs(term)
                denom_d = Decimal(n_combos)
                return acc_p / denom_d, acc_abs / denom_d
            return _eval_multinomial_seed_log_dec_with_mass(sw_m, so_fs, k, prec=prec)

    def _recompute_d_port_at_prec_with_mass(prec: int) -> tuple[Decimal, Decimal]:
        with localcontext() as pctx:
            pctx.prec = prec
            if cached_prod_p is not None:
                d_val = _fraction_ln_decimal(cached_prod_p, prec) / Decimal(M_p)
                return d_val, abs(d_val)
            acc_p = Decimal(0)
            acc_mass = Decimal(0)
            for s in req_seeds:
                ds, ms = _recompute_seed_port_at_prec_with_mass(s, prec)
                acc_p += ds
                acc_mass += ms
            denom_s = Decimal(n_seeds)
            return acc_p / denom_s, acc_mass / denom_s

    def _recompute_d_naive_at_prec_with_mass(prec: int) -> tuple[Decimal, Decimal]:
        with localcontext() as pctx:
            pctx.prec = prec
            if cached_prod_n is not None:
                d_val = _fraction_ln_decimal(cached_prod_n, prec) / Decimal(M_n)
                return d_val, abs(d_val)
            acc_n = Decimal(0)
            acc_mass = Decimal(0)
            for s in req_seeds:
                if naive_c[s] <= _EXACT_SUBSET_POWER_CAP:
                    sn = _build_seed_naive_product(s)
                    dn = _fraction_ln_decimal(sn, prec) / Decimal(naive_c[s])
                    acc_n += dn
                    acc_mass += abs(dn)
                else:
                    sw_m = sw_means_f[s]
                    so_fs = so_lists_f[s]
                    acc_s = Decimal(0)
                    acc_sa = Decimal(0)
                    for x in so_fs:
                        term = _fraction_ln_decimal(sw_m / x, prec)
                        acc_s += term
                        acc_sa += abs(term)
                    nb_d = Decimal(len(so_fs))
                    acc_n += acc_s / nb_d
                    acc_mass += acc_sa / nb_d
            denom_s = Decimal(n_seeds)
            return acc_n / denom_s, acc_mass / denom_s

    d_port_seeds_d: list[Decimal] = []
    seed_port_abs_mass: list[Decimal] = []
    seed_port_indet: list[bool] = []
    d_naive_seeds_d: list[Decimal] = []
    seed_naive_abs_mass: list[Decimal] = []
    cached_prod_p: Fraction | None = None
    cached_prod_n: Fraction | None = None

    with localcontext() as ctx:
        ctx.prec = 80
        ov_ln_80 = Decimal(2**1024 - 2**970).ln()
        un_ln_80 = -Decimal(1075) * Decimal(2).ln()

        for s in req_seeds:
            # 1. Per-seed portfolio contrast: unconditional exact product log within per-seed cap (zero within-seed
            #    cancellation!), or prec=80 + pre-cancellation mass escalation & fail-closed above cap (Sol/Opus R39 P0-1)!
            if port_c[s] <= seed_port_cap[s]:
                sp = _build_seed_port_product(s)
                d_ps = _fraction_ln_decimal(sp, 80) / Decimal(port_c[s])
                d_port_seeds_d.append(d_ps)
                seed_port_abs_mass.append(abs(d_ps))
                seed_port_indet.append(False)
            else:
                d_ps, mass_ps = _recompute_seed_port_at_prec_with_mass(s, 80)
                s_indet = False
                if mass_ps > 0 and abs(d_ps) < Decimal("1e-30") * mass_ps:
                    s_resolved = False
                    for esc_prec in (120, 240, 480):
                        d_hi_s, mass_hi_s = _recompute_seed_port_at_prec_with_mass(s, esc_prec)
                        err_bs = mass_hi_s * (Decimal(10) ** (-(esc_prec - 15)))
                        if abs(d_hi_s) >= err_bs * Decimal("1e18"):
                            d_ps = +d_hi_s
                            mass_ps = max(abs(d_ps), +mass_hi_s)
                            s_resolved = True
                            break
                    if not s_resolved:
                        s_indet = True
                d_port_seeds_d.append(+d_ps)
                seed_port_abs_mass.append(+mass_ps)
                seed_port_indet.append(s_indet)

            # 2. Per-seed naive contrast: unconditional exact product log within M <= 50,000!
            if naive_c[s] <= _EXACT_SUBSET_POWER_CAP:
                sn = _build_seed_naive_product(s)
                d_ns = _fraction_ln_decimal(sn, 80) / Decimal(naive_c[s])
                d_naive_seeds_d.append(d_ns)
                seed_naive_abs_mass.append(abs(d_ns))
            else:
                sw_m = sw_means_f[s]
                so_fs = so_lists_f[s]
                acc_n = Decimal(0)
                acc_na = Decimal(0)
                for x in so_fs:
                    term = _fraction_ln_decimal(sw_m / x, 80)
                    acc_n += term
                    acc_na += abs(term)
                nb_d = Decimal(len(so_fs))
                d_naive_seeds_d.append(acc_n / nb_d)
                seed_naive_abs_mass.append(acc_na / nb_d)

        # 3. Pooled `d_port_d`: UNCONDITIONAL exact product log whenever `M_p <= exact_cap_p` (zero within-seed OR
        #    cross-seed cancellation!), or pre-cancellation `sum|term|` escalation & fail-closed above cap (Sol/Opus R39 P0-1)!
        d_port_indeterminate = False
        if M_p <= exact_cap_p:
            cached_prod_p = _build_exact_port_product()
            d_port_d = _fraction_ln_decimal(cached_prod_p, 80) / Decimal(M_p)
            pooled_abs_mass_port = abs(d_port_d)
        else:
            d_port_d = sum(d_port_seeds_d, Decimal(0)) / Decimal(n_seeds)
            pooled_abs_mass_port = sum(seed_port_abs_mass, Decimal(0)) / Decimal(n_seeds)
            if pooled_abs_mass_port > 0 and abs(d_port_d) < Decimal("1e-30") * pooled_abs_mass_port:
                resolved = False
                for esc_prec in (120, 240, 480):
                    d_hi, mass_hi = _recompute_d_port_at_prec_with_mass(esc_prec)
                    err_b = mass_hi * (Decimal(10) ** (-(esc_prec - 15)))
                    if abs(d_hi) >= err_b * Decimal("1e18"):
                        d_port_d = +d_hi
                        pooled_abs_mass_port = max(abs(d_port_d), +mass_hi)
                        resolved = True
                        break
                if not resolved:
                    d_port_indeterminate = True

        # 4. Pooled `d_naive_d`: UNCONDITIONAL exact product log whenever `M_n <= 50,000`!
        d_naive_indeterminate = False
        if M_n <= _EXACT_SUBSET_POWER_CAP:
            cached_prod_n = _build_exact_naive_product()
            d_naive_d = _fraction_ln_decimal(cached_prod_n, 80) / Decimal(M_n)
            pooled_abs_mass_naive = abs(d_naive_d)
        else:
            d_naive_d = sum(d_naive_seeds_d, Decimal(0)) / Decimal(n_seeds)
            pooled_abs_mass_naive = sum(seed_naive_abs_mass, Decimal(0)) / Decimal(n_seeds)
            if pooled_abs_mass_naive > 0 and abs(d_naive_d) < Decimal("1e-30") * pooled_abs_mass_naive:
                resolved_n = False
                for esc_prec in (120, 240, 480):
                    d_hi_n, mass_hi_n = _recompute_d_naive_at_prec_with_mass(esc_prec)
                    err_bn = mass_hi_n * (Decimal(10) ** (-(esc_prec - 15)))
                    if abs(d_hi_n) >= err_bn * Decimal("1e18"):
                        d_naive_d = +d_hi_n
                        pooled_abs_mass_naive = max(abs(d_naive_d), +mass_hi_n)
                        resolved_n = True
                        break
                if not resolved_n:
                    d_naive_indeterminate = True

        # 5. Classify `sigma_port` with exact integer boundary checks (`M <= cap`) & pre-cancellation margin (`M > cap`)!
        if d_port_indeterminate:
            sigma_port, port_st = None, "numeric_boundary_indeterminate"
        elif d_port_d > Decimal("1000"):
            sigma_port, port_st = None, "numeric_overflow"
        elif d_port_d < Decimal("-1000"):
            sigma_port, port_st = None, "numeric_underflow"
        else:
            port_near_boundary = (
                abs(d_port_d - ov_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
                or abs(d_port_d - un_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
            )
            if cached_prod_p is not None:
                sigma_port, port_st = _exact_root_to_pos_float_classified(cached_prod_p, M_p, d_port_d)
            elif port_near_boundary:
                d_120_p, mass_120_p = _recompute_d_port_at_prec_with_mass(120)
                eps_p = max(_GEO_PREC120_CERTIFIED_EPS, mass_120_p * Decimal("1e-100"))
                sigma_port, port_st = _classify_geo_log_at_prec120(d_120_p, eps_bound=eps_p)
            else:
                sigma_port, port_st = _decimal_to_pos_float_classified(d_port_d.exp())

        # 6. Independent Coasean reciprocal classification across overflow, underflow, indeterminate,
        #    and tiny-sigma boundaries (Sol R39 P1-3, Sol R40 P0-2, Opus R40 P1-2)!
        reciprocal_m_star: float | None = None
        reciprocal_m_star_st: str | None = None
        if d_port_indeterminate:
            reciprocal_m_star, reciprocal_m_star_st = None, "numeric_boundary_indeterminate"
        elif (sigma_port is None and port_st in ("numeric_overflow", "numeric_underflow")) or (
            sigma_port is not None and (sigma_port < 1e-300 or sigma_port > 1e300)
        ):
            neg_d = -d_port_d
            if neg_d > Decimal("1000"):
                reciprocal_m_star, reciprocal_m_star_st = None, "numeric_overflow"
            elif neg_d < Decimal("-1000"):
                reciprocal_m_star, reciprocal_m_star_st = None, "numeric_underflow"
            elif cached_prod_p is not None:
                inv_prod_p = Fraction(1) / cached_prod_p
                reciprocal_m_star, reciprocal_m_star_st = _exact_root_to_pos_float_classified(
                    inv_prod_p, M_p, neg_d
                )
            else:
                inv_near_boundary = (
                    abs(neg_d - ov_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
                    or abs(neg_d - un_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
                )
                if inv_near_boundary:
                    d_120_r, mass_120_r = _recompute_d_port_at_prec_with_mass(120)
                    eps_r = max(_GEO_PREC120_CERTIFIED_EPS, mass_120_r * Decimal("1e-100"))
                    reciprocal_m_star, reciprocal_m_star_st = _classify_geo_log_at_prec120(
                        -d_120_r, eps_bound=eps_r
                    )
                else:
                    reciprocal_m_star, reciprocal_m_star_st = _decimal_to_pos_float_classified(neg_d.exp())

        # 7. Classify `sigma_naive` with unified `M <= 50,000` cap and exact midpoint rounding!
        if d_naive_indeterminate:
            sigma_naive, naive_st = None, "numeric_boundary_indeterminate"
        elif d_naive_d > Decimal("1000"):
            sigma_naive, naive_st = None, "numeric_overflow"
        elif d_naive_d < Decimal("-1000"):
            sigma_naive, naive_st = None, "numeric_underflow"
        else:
            naive_near_boundary = (
                abs(d_naive_d - ov_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
                or abs(d_naive_d - un_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
            )
            if cached_prod_n is not None:
                sigma_naive, naive_st = _exact_root_to_pos_float_classified(cached_prod_n, M_n, d_naive_d)
            elif naive_near_boundary:
                d_120_n, mass_120_n = _recompute_d_naive_at_prec_with_mass(120)
                eps_n = max(_GEO_PREC120_CERTIFIED_EPS, mass_120_n * Decimal("1e-100"))
                sigma_naive, naive_st = _classify_geo_log_at_prec120(d_120_n, eps_bound=eps_n)
            else:
                sigma_naive, naive_st = _decimal_to_pos_float_classified(d_naive_d.exp())

        geo_parity_dir: str | None = None
        if sigma_port == 1.0 and not d_port_indeterminate and d_port_d != 0:
            geo_parity_dir = "below_parity" if d_port_d < 0 else "above_parity"

        # 8. Bias-adjusted Geo-Port using exact rational `plugin_log_bias_f` + `bias_adj_parity_direction` (Sol R38 P0-2, Opus R39 P1-5)!
        bias_adj: float | None = None
        bias_st = "ok"
        bias_adj_parity_dir: str | None = None
        has_bias_request = (plugin_log_bias_f is not None) or (plugin_log_bias is not None)
        if has_bias_request:
            is_exact_zero = (
                (plugin_log_bias_f is not None and plugin_log_bias_f == 0)
                or (plugin_log_bias_f is None and exact_zero_bias and plugin_log_bias == 0.0)
            )
            if is_exact_zero:
                bias_adj, bias_st = sigma_port, port_st
                bias_adj_parity_dir = geo_parity_dir
            elif d_port_indeterminate:
                bias_adj, bias_st = None, "numeric_boundary_indeterminate"
            else:
                if plugin_log_bias_f is not None:
                    bias_dec_80 = Decimal(plugin_log_bias_f.numerator) / Decimal(plugin_log_bias_f.denominator)
                else:
                    bias_dec_80 = Decimal.from_float(float(plugin_log_bias))  # type: ignore[arg-type]
                bias_d = d_port_d - bias_dec_80
                bias_indet = False
                bias_scale = max(pooled_abs_mass_port, abs(bias_dec_80))
                if bias_scale > 0 and abs(bias_d) < Decimal("1e-30") * bias_scale:
                    b_resolved = False
                    for esc_prec in (120, 240, 480):
                        d_hi_b, mass_hi_b = _recompute_d_port_at_prec_with_mass(esc_prec)
                        with localcontext() as bctx:
                            bctx.prec = esc_prec
                            if plugin_log_bias_f is not None:
                                b_dec_hi = Decimal(plugin_log_bias_f.numerator) / Decimal(plugin_log_bias_f.denominator)
                            else:
                                b_dec_hi = Decimal.from_float(float(plugin_log_bias))  # type: ignore[arg-type]
                            bias_hi = d_hi_b - b_dec_hi
                            err_bb = max(mass_hi_b, abs(b_dec_hi)) * (Decimal(10) ** (-(esc_prec - 15)))
                        if abs(bias_hi) >= err_bb * Decimal("1e18"):
                            bias_d = +bias_hi
                            b_resolved = True
                            break
                    if not b_resolved:
                        bias_indet = True
                if bias_indet:
                    bias_adj, bias_st = None, "numeric_boundary_indeterminate"
                elif bias_d > Decimal("1000"):
                    bias_adj, bias_st = None, "numeric_overflow"
                elif bias_d < Decimal("-1000"):
                    bias_adj, bias_st = None, "numeric_underflow"
                else:
                    bias_near_boundary = (
                        abs(bias_d - ov_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
                        or abs(bias_d - un_ln_80) <= _GEO_BOUNDARY_NEAR_TOL
                    )
                    if bias_near_boundary:
                        d_port_120_b, mass_120_b = _recompute_d_port_at_prec_with_mass(120)
                        with localcontext() as bctx:
                            bctx.prec = 120
                            if plugin_log_bias_f is not None:
                                bias_dec_120 = Decimal(plugin_log_bias_f.numerator) / Decimal(plugin_log_bias_f.denominator)
                            else:
                                bias_dec_120 = Decimal.from_float(float(plugin_log_bias))  # type: ignore[arg-type]
                            bias_d_120 = d_port_120_b - bias_dec_120
                            eps_b120 = max(_GEO_PREC120_CERTIFIED_EPS, max(mass_120_b, abs(bias_dec_120)) * Decimal("1e-100"))
                        bias_adj, bias_st = _classify_geo_log_at_prec120(bias_d_120, eps_bound=eps_b120)
                    else:
                        bias_adj, bias_st = _decimal_to_pos_float_classified(bias_d.exp())
                    if bias_adj == 1.0 and bias_st == "ok" and bias_d != 0:
                        bias_adj_parity_dir = "below_parity" if bias_d < 0 else "above_parity"

        if d_port_indeterminate:
            d_port_f: float | None = None
            d_port_f_st = "numeric_boundary_indeterminate"
        else:
            d_port_f, d_port_f_st = _classify_signed_geo_log_exact(d_port_d, cached_prod_p, M_p)
        if d_naive_indeterminate:
            d_naive_f: float | None = None
            d_naive_f_st = "numeric_boundary_indeterminate"
        else:
            d_naive_f, d_naive_f_st = _classify_signed_geo_log_exact(d_naive_d, cached_prod_n, M_n)

        per_seed_d_f: list[float | None] = []
        per_seed_d_status: dict[str, str] = {}
        for s_id, x_d, ind in zip(req_seeds, d_port_seeds_d, seed_port_indet):
            if ind:
                per_seed_d_f.append(None)
                per_seed_d_status[s_id] = "numeric_boundary_indeterminate"
            else:
                v_s, st_s = _classify_signed_geo_log_exact(x_d, seed_port_prods.get(s_id), port_c.get(s_id))
                per_seed_d_f.append(v_s)
                if st_s != "ok":
                    per_seed_d_status[s_id] = st_s

        # Cancellation-free & underflow-classified `shortfall_geo_port = 1 - exp(d_port)` (Opus R40 P1-1, Sol R41 P1-1)!
        shortfall_hp: float | None = None
        shortfall_hp_st = "ok"
        if sigma_port is not None and not d_port_indeterminate:
            if cached_prod_p is not None:
                shortfall_hp, shortfall_hp_st = _classify_capped_geo_shortfall(
                    cached_prod_p, M_p, d_port_d, sigma_port
                )
            elif d_port_d == 0:
                shortfall_hp, shortfall_hp_st = 0.0, "ok"
            elif abs(d_port_d) < Decimal("1e-30"):
                shortfall_hp, shortfall_hp_st = _decimal_to_signed_float_classified(
                    -(d_port_d + (d_port_d * d_port_d) / Decimal(2))
                )
            elif abs(d_port_d) < Decimal("1e-3") and d_port_f is not None:
                shortfall_hp = float(-math.expm1(d_port_f)) + 0.0
            else:
                shortfall_hp = 1.0 - sigma_port
        return {
            "d_port": d_port_f,
            "d_port_status": d_port_f_st,
            "sigma_port": sigma_port,
            "port_st": port_st,
            "shortfall_geo_port": shortfall_hp,
            "shortfall_geo_port_status": shortfall_hp_st,
            "d_naive": d_naive_f,
            "d_naive_status": d_naive_f_st,
            "sigma_naive": sigma_naive,
            "naive_st": naive_st,
            "per_seed_d": per_seed_d_f,
            "per_seed_d_status": per_seed_d_status,
            "bias_adj": bias_adj,
            "bias_st": bias_st,
            "bias_adj_parity_direction": bias_adj_parity_dir,
            "geo_parity_direction": geo_parity_dir,
            "reciprocal_m_star": reciprocal_m_star,
            "reciprocal_m_star_status": reciprocal_m_star_st,
        }


def _geo_port_high_precision_eval(
    sw_by_seed: Mapping[str, Sequence[int | float | Fraction]],
    so_by_seed: Mapping[str, Sequence[int | float | Fraction]],
    req_seeds: Sequence[str],
    k: int,
    plugin_log_bias: float | None,
    *,
    exact_zero_bias: bool = False,
    plugin_log_bias_f: Fraction | None = None,
) -> tuple[float | None, float | None, str, float | None, float | None, str, list[float], float | None, str]:
    """9-tuple wrapper over `_geo_port_high_precision_eval_detail` for direct callers and tests."""
    det = _geo_port_high_precision_eval_detail(
        sw_by_seed,
        so_by_seed,
        req_seeds,
        k,
        plugin_log_bias,
        exact_zero_bias=exact_zero_bias,
        plugin_log_bias_f=plugin_log_bias_f,
    )
    return (
        det["d_port"],
        det["sigma_port"],
        det["port_st"],
        det["d_naive"],
        det["sigma_naive"],
        det["naive_st"],
        det["per_seed_d"],
        det["bias_adj"],
        det["bias_st"],
    )


def portfolio_geometric_ratio(
    swarm_by_seed: Mapping[str, Sequence[float]],
    solo_by_seed: Mapping[str, Sequence[float]],
    k: int,
    seeds: Sequence[str],
    *,
    n_boot: int = 10_000,
    rng_seed: int = 20261102,
    expected_swarm_counts: Mapping[str, int] | None = None,
    expected_solo_counts: Mapping[str, int] | None = None,
) -> dict[str, Any]:
    """Jensen-corrected portfolio-matched geometric ratio (Spec v2.3.2 §3.2).

    For k <= len(solo_seed): exact enumeration over all C(n_solo, k) distinct subsets.
    For k > len(solo_seed) (k in {10, 20}): exact multinomial evaluation over all n_bank^k
    with-replacement draws from the realized empirical 5-solo bank (zero RNG jitter; tagged
    `modeled_empirical_bank`), plus realized-bank conditional variance and the across-bank
    iid delta-method plug-in bias estimate exp(-(1/(2*n_bank))*(1 - 1/k)*CV_hat^2).
    Strictly requires complete, finite, positive banks for every requested seed.
    """
    req_seeds = [str(s) for s in seeds]
    if not isinstance(k, int) or isinstance(k, bool) or k < 1:
        return {
            "status": "invalid_k",
            "comparator_mode": "unavailable",
            "evaluation_method": "unavailable",
            "d_port": None, "sigma_geo_port": None, "sigma_geo_naive": None,
            "requested_seeds": req_seeds, "matched_seeds": [],
            "effective_sample": {"swarm_counts": {}, "solo_counts": {}},
        }
    if not req_seeds:
        return {
            "status": "no_matched_seeds",
            "comparator_mode": "unavailable",
            "evaluation_method": "unavailable",
            "d_port": None, "sigma_geo_port": None, "sigma_geo_naive": None,
            "requested_seeds": [], "matched_seeds": [],
            "effective_sample": {"swarm_counts": {}, "solo_counts": {}},
        }
    if len(set(req_seeds)) != len(req_seeds):
        return {
            "status": "duplicate_seeds",
            "comparator_mode": "unavailable",
            "evaluation_method": "unavailable",
            "d_port": None, "sigma_geo_port": None, "sigma_geo_naive": None,
            "requested_seeds": req_seeds, "matched_seeds": [],
            "effective_sample": {"swarm_counts": {}, "solo_counts": {}},
        }

    eff_sample = {
        "swarm_counts": {s: sum(1 for v in (swarm_by_seed.get(s) or ()) if _is_finite_real_or_fraction(v)) for s in req_seeds},
        "solo_counts": {s: sum(1 for v in (solo_by_seed.get(s) or ()) if _is_finite_real_or_fraction(v)) for s in req_seeds},
        "expected_swarm_counts": dict(expected_swarm_counts) if expected_swarm_counts is not None else None,
        "expected_solo_counts": dict(expected_solo_counts) if expected_solo_counts is not None else None,
    }

    d_port_seeds = []
    d_naive_seeds = []
    realized_bank_cond_vars: dict[str, float | None] = {}
    realized_bank_cond_var_statuses: dict[str, str] = {}
    realized_bank_sample_cv2: dict[str, float | None] = {}
    realized_bank_sample_cv2_statuses: dict[str, str] = {}
    solo_bank_sizes: dict[str, int] = {}
    seed_modes: dict[str, str] = {}
    validated_sw: dict[str, list[int | float | Fraction]] = {}
    validated_so: dict[str, list[int | float | Fraction]] = {}
    any_extreme_scale = False
    all_port_deterministic = True

    for s in req_seeds:
        raw_sw = list(swarm_by_seed.get(s) or ())
        raw_so = list(solo_by_seed.get(s) or ())
        if any(not _is_finite_real_or_fraction(v) for v in raw_sw) or any(not _is_finite_real_or_fraction(v) for v in raw_so):
            return {
                "status": "nonfinite_value",
                "comparator_mode": "unavailable",
                "evaluation_method": "unavailable",
                "d_port": None, "sigma_geo_port": None, "sigma_geo_naive": None,
                "requested_seeds": req_seeds, "matched_seeds": [],
                "effective_sample": eff_sample,
            }
        if not raw_sw or not raw_so:
            return {
                "status": "incomplete_bank",
                "comparator_mode": "unavailable",
                "evaluation_method": "unavailable",
                "d_port": None, "sigma_geo_port": None, "sigma_geo_naive": None,
                "requested_seeds": req_seeds, "matched_seeds": [],
                "effective_sample": eff_sample,
            }
        if (
            (expected_swarm_counts is not None and len(raw_sw) != int(expected_swarm_counts.get(s, 0)))
            or (expected_solo_counts is not None and len(raw_so) != int(expected_solo_counts.get(s, 0)))
        ):
            return {
                "status": "incomplete_bank",
                "comparator_mode": "unavailable",
                "evaluation_method": "unavailable",
                "d_port": None, "sigma_geo_port": None, "sigma_geo_naive": None,
                "requested_seeds": req_seeds, "matched_seeds": [],
                "effective_sample": eff_sample,
            }
        if any(v <= 0 for v in raw_sw) or any(v <= 0 for v in raw_so):
            return {
                "status": "nonpositive_value",
                "comparator_mode": "unavailable",
                "evaluation_method": "unavailable",
                "d_port": None,
                "sigma_geo_port": None,
                "sigma_geo_naive": None,
                "requested_seeds": req_seeds,
                "matched_seeds": [],
                "effective_sample": eff_sample,
            }
        sw_vals, sw_ext = _safe_scale_check(raw_sw)
        so_vals, so_ext = _safe_scale_check(raw_so)
        validated_sw[s] = list(raw_sw)
        validated_so[s] = list(raw_so)
        has_unrep_float = any(_is_unrepresentable_pos_float(v) for v in (*raw_sw, *raw_so))
        n_bank = len(raw_so)
        solo_bank_sizes[s] = n_bank
        if not (k == n_bank or min(raw_so) == max(raw_so)):
            all_port_deterministic = False

        if has_unrep_float:
            # Route positive Fractions/ints that underflow/overflow binary64 directly to exact-rational
            # evaluation without computing provisional float logs or anchors (Sol R39 P0-2)!
            any_extreme_scale = True
            seed_modes[s] = "exact_subset_enumeration" if k <= n_bank else "modeled_empirical_bank"
            d_naive_seeds.append(0.0)
            d_port_seeds.append(0.0)
        else:
            seed_max = max(max(sw_vals), max(so_vals))
            seed_min = min(min(sw_vals), min(so_vals))
            has_large_seed_int = sw_ext or so_ext
            if seed_max >= 1e100 or seed_min <= 1e-100 or has_large_seed_int:
                any_extreme_scale = True
            use_centered_seed = (
                seed_max >= 1e100
                or seed_min <= 1e-100
                or has_large_seed_int
                or ((seed_max - seed_min) / seed_max) < 1e-3
            )
            if not use_centered_seed:
                ln_sw = _safe_log_mean(sw_vals)
                ln_so_naive = float(statistics.mean(math.log(v) for v in so_vals))
                d_naive_seeds.append(ln_sw - ln_so_naive)
                if k <= n_bank:
                    seed_modes[s] = "exact_subset_enumeration"
                    combos = list(itertools.combinations(so_vals, k))
                    mu_port = float(statistics.mean(_safe_log_mean(c) for c in combos))
                else:
                    seed_modes[s] = "modeled_empirical_bank"
                    mu_port = _exact_multinomial_log_mean(so_vals, k)
                d_port_seeds.append(ln_sw - mu_port)
            else:
                anchor = so_vals[0]
                anchor_f = _to_exact_fraction(anchor)
                ln_sw_rel = _safe_log_mean_relative(sw_vals, anchor)
                ln_so_naive_rel = float(
                    statistics.mean(_exact_fraction_log(_to_exact_fraction(v) / anchor_f) for v in so_vals)
                )
                d_naive_seeds.append(ln_sw_rel - ln_so_naive_rel)
                if k <= n_bank:
                    seed_modes[s] = "exact_subset_enumeration"
                    combos = list(itertools.combinations(so_vals, k))
                    mu_port_rel = float(statistics.mean(_safe_log_mean_relative(c, anchor) for c in combos))
                else:
                    seed_modes[s] = "modeled_empirical_bank"
                    mu_port_rel = _exact_multinomial_log_mean_relative(so_vals, k, anchor)
                d_port_seeds.append(ln_sw_rel - mu_port_rel)

        if seed_modes[s] == "modeled_empirical_bank":
            so_max = max(so_vals)
            so_min = min(so_vals)
            has_large_so_int = any(_is_large_exact_int(v) for v in raw_so)
            # Use exact rational centered moments on extreme-scale, large-int, unrepresentable-float, or
            # near-degenerate banks so midpoint rounding cannot double variance or CV^2 (Sol R35 P1-2, R39 P0-2)!
            if (
                not has_unrep_float
                and not has_large_so_int
                and so_max < 1e100
                and so_min > 1e-100
                and (so_max - so_min) / so_max >= 1e-6
            ):
                arr = np.asarray(so_vals, dtype=np.float64)
                # Exact realized-bank conditional variance: (1/k) * (1/n_bank) * sum((x_j - x_bar)^2)
                pop_var_bank = float(np.var(arr, ddof=0))
                realized_bank_cond_vars[s] = pop_var_bank / float(k)
                mean_bank = float(np.mean(arr))
                sample_var_bank = float(np.var(arr, ddof=1)) if n_bank > 1 else pop_var_bank
                realized_bank_sample_cv2[s] = sample_var_bank / (mean_bank * mean_bank)
            else:
                so_fs = [_to_exact_fraction(v) for v in raw_so]
                mean_f = sum(so_fs, Fraction(0)) / n_bank
                ss_f = sum(((x - mean_f) ** 2 for x in so_fs), Fraction(0))
                if ss_f == 0:
                    realized_bank_cond_vars[s] = 0.0
                    realized_bank_sample_cv2[s] = 0.0
                else:
                    cond_v, cond_st = _fraction_to_pos_float_classified(ss_f / (n_bank * k))
                    realized_bank_cond_vars[s] = cond_v
                    if cond_st != "ok":
                        realized_bank_cond_var_statuses[s] = cond_st
                    denom_sv = (n_bank - 1) if n_bank > 1 else n_bank
                    cv2_v, cv2_st = _fraction_to_pos_float_classified((ss_f / denom_sv) / (mean_f * mean_f))
                    realized_bank_sample_cv2[s] = cv2_v
                    if cv2_st != "ok":
                        realized_bank_sample_cv2_statuses[s] = cv2_st

    mode_set = set(seed_modes.values())
    if mode_set == {"exact_subset_enumeration"}:
        comparator_mode = "exact_subset_enumeration"
        eval_method = "exact_subset_enumeration"
    elif mode_set == {"modeled_empirical_bank"}:
        comparator_mode = "modeled_empirical_bank"
        eval_method = "exact_multinomial_empirical_bank"
    else:
        comparator_mode = "mixed_subset_and_modeled_empirical_bank"
        eval_method = "mixed_subset_and_multinomial_empirical_bank"

    d_port = float(statistics.mean(d_port_seeds))
    d_naive = float(statistics.mean(d_naive_seeds))

    # Across-bank iid delta-method plug-in bias estimate: E[D_port] ~= (1/(2*n_bank))*(1 - 1/k)*CV^2
    # (for homogeneous n_bank = 5: 0.1 * (1 - 1/k) * CV^2; averages per-seed plug-in biases when bank sizes
    # or modes differ across seeds, using 0.0 for exact-subset seeds by convention; Opus R34 P1-3, Opus R35 P1-6).
    # On the high-precision path (or whenever diagnostic `CV^2` underflows/overflows binary64), compute exact
    # rational `plugin_log_bias_f` directly from exact bank moments so cutoff decisions and representable adjusted
    # ratios never suffer float bias pre-rounding or diagnostic-CV^2 dropout (Sol R38 P0-2, Opus R38 P1-3)!
    has_modeled_seed = bool(realized_bank_sample_cv2)
    any_cv2_nonfinite = has_modeled_seed and any(v is None for v in realized_bank_sample_cv2.values())
    plugin_log_bias: float | None = None
    plugin_log_bias_f: Fraction | None = None
    plugin_bias_status = "ok"
    exact_zero_bias = False
    bias_adj_sigma: float | None = None
    bias_status = "ok"
    if has_modeled_seed:
        exact_zero_bias = all(
            min(validated_so[s]) == max(validated_so[s])
            for s in realized_bank_sample_cv2
        )
        if not any_cv2_nonfinite:
            if comparator_mode == "modeled_empirical_bank" and len(set(solo_bank_sizes.values())) == 1:
                n_bank_ref = solo_bank_sizes[req_seeds[0]]
                mean_cv2 = float(statistics.mean(v for v in realized_bank_sample_cv2.values() if v is not None))
                plugin_log_bias = (1.0 / (2.0 * float(n_bank_ref))) * (1.0 - 1.0 / float(k)) * mean_cv2
            else:
                per_seed_biases = [
                    (
                        (1.0 / (2.0 * float(solo_bank_sizes[s]))) * (1.0 - 1.0 / float(k)) * float(realized_bank_sample_cv2[s])
                        if s in realized_bank_sample_cv2 and realized_bank_sample_cv2[s] is not None
                        else 0.0
                    )
                    for s in req_seeds
                ]
                plugin_log_bias = float(statistics.mean(per_seed_biases))

    # Route exact-boundary (`|d| > 700`), near-parity (`|d| < 1e-3`), extreme-scale (`>= 1e100` or `<= 1e-100`),
    # diagnostic-CV^2 overflow/underflow, and single-seed deterministic portfolios through exact-rational /
    # high-precision Decimal evaluation so binary64 boundaries and adjacent contrasts are never misclassified,
    # while keeping all 25 issued ERiDU cells bit-for-bit identical (Sol R35/R36/R37/R38 P0-1..3)!
    need_high_prec = (
        any_extreme_scale
        or any_cv2_nonfinite
        or (all_port_deterministic and len(req_seeds) == 1)
        or abs(d_port) < 1e-3
        or abs(d_port) > 700.0
        or any(abs(ds) < 1e-3 for ds in d_port_seeds)
        or abs(d_naive) < 1e-3
        or abs(d_naive) > 700.0
        or (
            plugin_log_bias is not None
            and (
                (plugin_log_bias == 0.0 and not exact_zero_bias)
                or abs(d_port - plugin_log_bias) < 1e-3
                or abs(d_port - plugin_log_bias) > 700.0
            )
        )
    )
    if has_modeled_seed and need_high_prec:
        exact_seed_biases_f: list[Fraction] = []
        for s in req_seeds:
            if s in realized_bank_sample_cv2:
                so_fs_b = [_to_exact_fraction(v) for v in validated_so[s]]
                nb_b = len(so_fs_b)
                mf_b = sum(so_fs_b, Fraction(0)) / nb_b
                ssf_b = sum(((x - mf_b) ** 2 for x in so_fs_b), Fraction(0))
                if ssf_b == 0:
                    exact_seed_biases_f.append(Fraction(0))
                else:
                    dsv_b = (nb_b - 1) if nb_b > 1 else nb_b
                    cv2_f_b = (ssf_b / dsv_b) / (mf_b * mf_b)
                    exact_seed_biases_f.append(Fraction(k - 1, 2 * nb_b * k) * cv2_f_b)
            else:
                exact_seed_biases_f.append(Fraction(0))
        plugin_log_bias_f = sum(exact_seed_biases_f, Fraction(0)) / len(req_seeds)
        if plugin_log_bias_f == 0:
            exact_zero_bias = True
            plugin_log_bias = 0.0
            plugin_bias_status = "ok"
        else:
            exact_zero_bias = False
            plugin_log_bias, plugin_bias_status = _fraction_to_pos_float_classified(plugin_log_bias_f)

    geo_parity_direction: str | None = None
    bias_adj_parity_direction: str | None = None
    reciprocal_m_star: float | None = None
    reciprocal_m_star_status: str | None = None
    per_seed_d_status: dict[str, str] = {}
    d_port_out: float | None = d_port
    d_port_out_status = "ok"
    d_naive_out: float | None = d_naive
    d_naive_out_status = "ok"
    shortfall_geo_port: float | None = None
    shortfall_geo_port_status = "ok"
    if need_high_prec:
        det_hp = _geo_port_high_precision_eval_detail(
            validated_sw,
            validated_so,
            req_seeds,
            k,
            plugin_log_bias,
            exact_zero_bias=exact_zero_bias,
            plugin_log_bias_f=plugin_log_bias_f,
        )
        d_port_out = det_hp["d_port"]
        d_port_out_status = det_hp.get("d_port_status", "ok")
        sigma_geo_port = det_hp["sigma_port"]
        port_status = det_hp["port_st"]
        shortfall_geo_port = det_hp.get("shortfall_geo_port")
        shortfall_geo_port_status = det_hp.get("shortfall_geo_port_status", "ok")
        d_naive_out = det_hp["d_naive"]
        d_naive_out_status = det_hp.get("d_naive_status", "ok")
        sigma_geo_naive = det_hp["sigma_naive"]
        naive_status = det_hp["naive_st"]
        d_port_seeds = det_hp["per_seed_d"]
        per_seed_d_status = det_hp.get("per_seed_d_status") or {}
        bias_adj_sigma = det_hp["bias_adj"]
        bias_status = det_hp["bias_st"]
        bias_adj_parity_direction = det_hp.get("bias_adj_parity_direction")
        geo_parity_direction = det_hp["geo_parity_direction"]
        reciprocal_m_star = det_hp.get("reciprocal_m_star")
        reciprocal_m_star_status = det_hp.get("reciprocal_m_star_status")
    else:
        sigma_geo_port, port_status = _safe_exp_classified(d_port)
        sigma_geo_naive, naive_status = _safe_exp_classified(d_naive)
        if plugin_log_bias is not None:
            if exact_zero_bias and plugin_log_bias == 0.0:
                bias_adj_sigma, bias_status = sigma_geo_port, port_status
            else:
                bias_adj_sigma, bias_status = _safe_exp_classified(d_port - plugin_log_bias)
        shortfall_geo_port = (1.0 - sigma_geo_port) if sigma_geo_port is not None else None

    # Preserve every representable estimate independently and classify out-of-range fields with explicit
    # `numeric_overflow` / `numeric_underflow` / `numeric_boundary_indeterminate` statuses!
    out: dict[str, Any] = {
        "status": port_status,
        "comparator_mode": comparator_mode,
        "evaluation_method": eval_method,
        "d_port": d_port_out,
        "sigma_geo_port": sigma_geo_port,
        "shortfall_geo_port": shortfall_geo_port,
        "d_naive": d_naive_out,
        "sigma_geo_naive": sigma_geo_naive,
        "per_seed_d_port": {s: v for s, v in zip(req_seeds, d_port_seeds)},
        "solo_bank_size_by_seed": solo_bank_sizes,
        "realized_bank_conditional_var": realized_bank_cond_vars or None,
        "realized_bank_sample_cv2": realized_bank_sample_cv2 or None,
        "across_bank_delta_method_log_bias_plugin": plugin_log_bias,
        "bias_adjusted_sigma_geo_port_plugin": bias_adj_sigma,
        "requested_seeds": req_seeds,
        "matched_seeds": list(req_seeds),
        "effective_sample": eff_sample,
    }
    if geo_parity_direction is not None:
        out["geo_parity_direction"] = geo_parity_direction
    if bias_adj_parity_direction is not None:
        out["bias_adj_parity_direction"] = bias_adj_parity_direction
    if reciprocal_m_star_status is not None:
        out["reciprocal_m_star"] = reciprocal_m_star
        out["reciprocal_m_star_status"] = reciprocal_m_star_status
    if d_port_out_status != "ok" and d_port_out_status != port_status:
        out["d_port_status"] = d_port_out_status
    elif d_port_out_status == "numeric_underflow":
        out["d_port_status"] = d_port_out_status
    if d_naive_out_status != "ok" and d_naive_out_status != naive_status:
        out["d_naive_status"] = d_naive_out_status
    elif d_naive_out_status == "numeric_underflow":
        out["d_naive_status"] = d_naive_out_status
    if shortfall_geo_port_status != "ok":
        out["shortfall_geo_port_status"] = shortfall_geo_port_status
    if per_seed_d_status:
        out["per_seed_d_port_status"] = per_seed_d_status
    if port_status != "ok":
        out["sigma_geo_port_status"] = port_status
    if naive_status != "ok":
        out["sigma_geo_naive_status"] = naive_status
    if plugin_bias_status != "ok":
        out["across_bank_delta_method_log_bias_plugin_status"] = plugin_bias_status
    if (plugin_log_bias is not None or plugin_log_bias_f is not None) and bias_status != "ok":
        out["bias_adjusted_sigma_geo_port_status"] = bias_status
    if realized_bank_cond_var_statuses:
        out["realized_bank_conditional_var_status"] = realized_bank_cond_var_statuses
    if realized_bank_sample_cv2_statuses:
        out["realized_bank_sample_cv2_status"] = realized_bank_sample_cv2_statuses
    return out


def tight_jsd_ceiling(a_active: int, k_cats: int) -> float | None:
    """Exact tight attainable supremum H*(A, K) of uniform-weight JSD for A active seats and K categories.

    Writing A = q*K + r (0 <= r < K):
    H*(A, K) = -r * ((q+1)/A) * ln((q+1)/A) - (K - r) * (q/A) * ln(q/A), with 0*ln(0) := 0.
    Reduces identically to ln(A) when A <= K and ln(K) when K divides A.
    """
    if a_active < 2 or k_cats < 2:
        return None
    q, r = divmod(a_active, k_cats)
    h = 0.0
    if r > 0:
        p1 = (q + 1) / a_active
        h -= r * p1 * math.log(p1)
    if k_cats - r > 0 and q > 0:
        p0 = q / a_active
        h -= (k_cats - r) * p0 * math.log(p0)
    return h


def _entropy_probs(probs: np.ndarray) -> float:
    p = probs[probs > 0.0]
    if p.size == 0:
        return 0.0
    return float(-np.sum(p * np.log(p)))


def _active_rows_exactly_proportional(active_mat: np.ndarray) -> bool:
    """Exact rational cross-product proportionality test across all active rows (Sol R34 P1-1).

    Returns True iff all active rows are exact positive rational multiples of row 0, guaranteeing exact
    zero JSD without 80-digit Decimal normalization rounding noise.
    """
    a_active, k_cats = active_mat.shape
    if a_active < 2:
        return True
    f_rows = [
        [Fraction(float(active_mat[i, j])) for j in range(k_cats)]
        for i in range(a_active)
    ]
    r0 = f_rows[0]
    pivot_j = next((j for j in range(k_cats) if r0[j] > 0), None)
    if pivot_j is None:
        return False
    a0 = r0[pivot_j]
    for i in range(1, a_active):
        ri = f_rows[i]
        b0 = ri[pivot_j]
        if b0 <= 0:
            return False
        for j in range(k_cats):
            if r0[j] * b0 != ri[j] * a0:
                return False
    return True


def _uniform_jsd_decimal_exact(active_mat: np.ndarray) -> tuple[float, float, float] | None:
    """Exact-binary64 80-digit Decimal evaluator for uniform active-seat JSD, tight ceiling H*(A, K),
    and normalized ratio (eliminates subnormal column loss, near-identical cancellation, and proportional-row
    normalization noise; Sol R33 P0-3, Opus R33 P1-4, Sol R34 P1-1)."""
    a_active, k_cats = active_mat.shape
    with localcontext() as ctx:
        ctx.prec = 80
        a_dec = Decimal(a_active)
        q, r = divmod(a_active, k_cats)
        h_star_d = Decimal(0)
        if r > 0:
            p1 = Decimal(q + 1) / a_dec
            h_star_d -= Decimal(r) * p1 * p1.ln()
        if k_cats - r > 0 and q > 0:
            p0 = Decimal(q) / a_dec
            h_star_d -= Decimal(k_cats - r) * p0 * p0.ln()
        if h_star_d <= 0:
            return None
        h_star_f = float(h_star_d)
        if not (math.isfinite(h_star_f) and h_star_f > 0.0):
            return None
        if _active_rows_exactly_proportional(active_mat):
            return 0.0, h_star_f, 0.0

        raw_rows: list[list[Decimal]] = [
            [Decimal.from_float(float(active_mat[i, j])) for j in range(k_cats)]
            for i in range(a_active)
        ]
        totals: list[Decimal] = [sum(row, Decimal(0)) for row in raw_rows]
        if any(t <= 0 for t in totals):
            return None
        P: list[list[Decimal]] = [[val / totals[i] for val in raw_rows[i]] for i in range(a_active)]
        mix_sum: list[Decimal] = [sum((P[i][j] for i in range(a_active)), Decimal(0)) for j in range(k_cats)]
        M: list[Decimal] = [ms / a_dec for ms in mix_sum]

        jsd_d = Decimal(0)
        for i in range(a_active):
            kl_i = Decimal(0)
            for j in range(k_cats):
                pij = P[i][j]
                ms = mix_sum[j]
                mj = M[j]
                if pij <= 0:
                    if mj > 0:
                        kl_i += mj
                    continue
                if ms <= 0 or mj <= 0:
                    return None
                num = sum((pij - P[r_idx][j] for r_idx in range(a_active) if r_idx != i), Decimal(0))
                delta = num / ms
                if abs(delta) <= Decimal("1e-10"):
                    d_pow = delta * delta
                    phi_val = Decimal(0)
                    for n in range(2, 10):
                        sign = Decimal(1) if (n % 2 == 0) else Decimal(-1)
                        phi_val += sign * d_pow / Decimal(n * (n - 1))
                        d_pow *= delta
                    term = mj * phi_val
                else:
                    term = pij * (pij.ln() - mj.ln()) - pij + mj
                    if term < 0:
                        term = Decimal(0)
                kl_i += term
            jsd_d += kl_i / a_dec
        if jsd_d < 0:
            jsd_d = Decimal(0)
        jsd_norm_d = jsd_d / h_star_d
        if jsd_norm_d > Decimal(1) and jsd_norm_d < Decimal("1.000000000001"):
            jsd_norm_d = Decimal(1)
        h_star_f = float(h_star_d)
        jsd_raw_f = float(jsd_d)
        jsd_norm_f = float(jsd_norm_d)
        if not (math.isfinite(h_star_f) and h_star_f > 0.0 and math.isfinite(jsd_raw_f) and math.isfinite(jsd_norm_f)):
            return None
        return jsd_raw_f, h_star_f, jsd_norm_f


def _weighted_jsd_decimal_exact(active_mat: np.ndarray) -> tuple[float, float, float] | None:
    """Exact-binary64 80-digit Decimal evaluator for weighted JSD, ceiling `min(H(w), ln K)`, and normalized ratio.

    Converts every IEEE-754 float64 entry via `Decimal.from_float` without binary64 pre-division so subnormal
    relative masses (`[[2.5, 0], [1e-323, 0], [0, 1.5e-323]]` and `[[2, 0, 0], [0, 5e-324, 5e-324]]`) and
    middle-band Bregman ratios (`1e-4 < |delta| <= 1e-2`) preserve full 53-bit binary64 accuracy (Sol R31 P0-2,
    Opus R31 P1-2). Returns `None` iff the exact ceiling `min(H(w), ln K)` or outputs cannot be represented as
    finite binary64 floats (e.g. `[[1e300, 0], [0, 1e-30]]` where `H(w)` underflows float64 to 0.0).
    """
    a_active, k_cats = active_mat.shape
    with localcontext() as ctx:
        ctx.prec = 80
        raw_rows: list[list[Decimal]] = [
            [Decimal.from_float(float(active_mat[i, j])) for j in range(k_cats)]
            for i in range(a_active)
        ]
        totals: list[Decimal] = [sum(row, Decimal(0)) for row in raw_rows]
        if any(t <= 0 for t in totals):
            return None
        w_tot = sum(totals, Decimal(0))
        if w_tot <= 0:
            return None
        max_idx = max(range(a_active), key=lambda i: totals[i])
        other_sum = sum((totals[i] for i in range(a_active) if i != max_idx), Decimal(0))
        if other_sum <= 0:
            return None
        q = other_sum / w_tot
        # Exact -(1 - q) * ln(1 - q) without precision loss even for q ~ 10^-632:
        if q <= Decimal("1e-10"):
            q_pow = q * q
            term_max = q
            for n in range(2, 10):
                term_max -= q_pow / Decimal(n * (n - 1))
                q_pow *= q
        else:
            one_minus_q = Decimal(1) - q
            term_max = -one_minus_q * one_minus_q.ln() if one_minus_q > 0 else Decimal(0)
        ws: list[Decimal] = [t / w_tot for t in totals]
        term_others = Decimal(0)
        for i in range(a_active):
            if i != max_idx:
                wi = ws[i]
                term_others -= wi * wi.ln()
        h_w = term_max + term_others
        ln_k = Decimal(k_cats).ln()
        wt_ceiling_d = h_w if h_w < ln_k else ln_k
        if wt_ceiling_d <= 0:
            return None
        wt_ceiling_f_early = float(wt_ceiling_d)
        if not (math.isfinite(wt_ceiling_f_early) and wt_ceiling_f_early > 0.0):
            return None
        if _active_rows_exactly_proportional(active_mat):
            return 0.0, wt_ceiling_f_early, 0.0

        P: list[list[Decimal]] = [[val / totals[i] for val in raw_rows[i]] for i in range(a_active)]
        mix_rel: list[Decimal] = [
            sum((raw_rows[i][j] for i in range(a_active)), Decimal(0))
            for j in range(k_cats)
        ]
        M: list[Decimal] = [mr / w_tot for mr in mix_rel]

        jsd_d = Decimal(0)
        for i in range(a_active):
            wi = ws[i]
            kl_i = Decimal(0)
            for j in range(k_cats):
                pij = P[i][j]
                mr = mix_rel[j]
                mj = M[j]
                if pij <= 0:
                    if mj > 0:
                        kl_i += mj
                    continue
                if mr <= 0 or mj <= 0:
                    return None
                num = sum(
                    (totals[r] * (pij - P[r][j]) for r in range(a_active) if r != i),
                    Decimal(0),
                )
                delta = num / mr
                if abs(delta) <= Decimal("1e-10"):
                    d_pow = delta * delta
                    phi_val = Decimal(0)
                    for n in range(2, 10):
                        sign = Decimal(1) if (n % 2 == 0) else Decimal(-1)
                        phi_val += sign * d_pow / Decimal(n * (n - 1))
                        d_pow *= delta
                    term = mj * phi_val
                else:
                    term = pij * (pij.ln() - mj.ln()) - pij + mj
                    if term < 0:
                        term = Decimal(0)
                kl_i += term
            jsd_d += wi * kl_i
        if jsd_d < 0:
            jsd_d = Decimal(0)
        jsd_norm_d = jsd_d / wt_ceiling_d
        if jsd_norm_d > Decimal(1) and jsd_norm_d < Decimal("1.000000000001"):
            jsd_norm_d = Decimal(1)
        wt_ceiling_f = float(wt_ceiling_d)
        jsd_raw_f = float(jsd_d)
        jsd_norm_f = float(jsd_norm_d)
        if (
            not math.isfinite(wt_ceiling_f)
            or wt_ceiling_f <= 0.0
            or not math.isfinite(jsd_raw_f)
            or not math.isfinite(jsd_norm_f)
        ):
            return None
        return jsd_raw_f, wt_ceiling_f, jsd_norm_f


def specialization_metrics(matrix: Sequence[Sequence[float]]) -> dict[str, Any]:
    """Compute uniform active-seat JSD/H*(A, K), production-weighted JSD/min(H(w), ln K), and mean pairwise cosine distance.

    `matrix` has shape (N_seats, K_categories) with non-negative entries.
    """
    mat = np.asarray(matrix, dtype=np.float64)
    if mat.ndim != 2:
        raise ValueError("specialization matrix must be 2D")
    n_seats, k_cats = mat.shape
    if mat.size > 0 and (not np.all(np.isfinite(mat)) or np.any(mat < 0.0)):
        return {
            "n_seats": n_seats,
            "active_seats": 0,
            "active_producer_frac": None,
            "k_categories": k_cats,
            "jsd_raw": None,
            "jsd_ceiling_h_star": None,
            "jsd_norm": None,
            "jsd_weighted_raw": None,
            "jsd_weighted_ceiling": None,
            "jsd_weighted_norm": None,
            "mean_pairwise_cosine_distance": None,
            "status": "invalid_nonfinite_or_negative_input",
        }
    row_max = np.max(mat, axis=1) if k_cats > 0 else np.zeros(n_seats, dtype=np.float64)
    active_mask = row_max > 0.0
    a_active = int(active_mask.sum())
    active_frac = float(a_active / n_seats) if n_seats > 0 else 0.0

    if a_active < 2 or k_cats < 2:
        return {
            "n_seats": n_seats,
            "active_seats": a_active,
            "active_producer_frac": active_frac,
            "k_categories": k_cats,
            "jsd_raw": None,
            "jsd_ceiling_h_star": None,
            "jsd_norm": None,
            "jsd_weighted_raw": None,
            "jsd_weighted_ceiling": None,
            "jsd_weighted_norm": None,
            "mean_pairwise_cosine_distance": None,
            "status": "undefined_too_few_active_seats_or_categories",
        }

    # Scale each active row by its maximum BEFORE summing to eliminate finite-input reduction overflow (`[[1e308, 1e308], ...]`; Sol R18 P1-2)!
    active_mat = mat[active_mask]
    active_max = row_max[active_mask]
    scaled_rows = active_mat / active_max[:, None]
    scaled_row_sums = scaled_rows.sum(axis=1)
    P = scaled_rows / scaled_row_sums[:, None]

    global_scale = float(np.max(active_max))
    min_active_max = float(np.min(active_max))
    pos_entries = active_mat[active_mat > 0.0]
    min_pos_entry = float(np.min(pos_entries)) if pos_entries.size > 0 else 0.0
    lost_in_row_norm = bool(np.any((active_mat > 0.0) & (P <= 0.0)))
    subnormal_or_extreme_entry = (
        min_pos_entry < sys.float_info.min
        or (global_scale > 0.0 and (min_pos_entry / global_scale) < 1e-8)
        or lost_in_row_norm
    )
    active_col_mask = np.max(active_mat, axis=0) > 0.0
    rows_identical_exact = bool(np.array_equal(P, np.broadcast_to(P[0:1, :], P.shape)))

    # 1. Uniform active-seat JSD (with exact-binary64 Decimal fallback for subnormal/lost-mass/cancellation regimes; Sol R33 P0-3, Opus R33 P1-4)
    mean_p = P.mean(axis=0)
    h_mix = _entropy_probs(mean_p)
    h_cond = float(np.mean([_entropy_probs(P[i]) for i in range(a_active)]))
    jsd_raw = max(0.0, h_mix - h_cond)
    h_star = tight_jsd_ceiling(a_active, k_cats)
    lost_in_unif_mix = bool(np.any(active_col_mask & (mean_p <= 0.0)))
    if (
        subnormal_or_extreme_entry
        or lost_in_unif_mix
        or (h_mix > 0.0 and jsd_raw < 1e-4 * h_mix)
        or (jsd_raw == 0.0 and not rows_identical_exact)
    ):
        dec_unif = _uniform_jsd_decimal_exact(active_mat)
        if dec_unif is not None:
            jsd_raw, h_star, jsd_norm = dec_unif
        else:
            jsd_norm = (jsd_raw / h_star) if (h_star and h_star > 0.0) else None
    else:
        jsd_norm = (jsd_raw / h_star) if (h_star and h_star > 0.0) else None
    if jsd_norm is not None and jsd_norm > 1.0 and jsd_norm < 1.0 + 1e-12:
        jsd_norm = 1.0

    # 2. Production-weighted JSD normalized by min(H(w), ln K), preserving exact binary64 mass on subnormals,
    #    rare columns lost in mixture formation, & high-cancellation regimes (Sol R31/R32/R33 P0-3, Opus R31/R32)!
    use_decimal_wt = (
        subnormal_or_extreme_entry
        or (min_active_max < sys.float_info.min)
        or ((min_active_max / global_scale) < 1e-8)
    )
    rel_totals = (active_max / global_scale) * scaled_row_sums
    w: np.ndarray | None = None
    if not use_decimal_wt:
        if np.any(rel_totals <= 0.0) or not np.all(np.isfinite(rel_totals)):
            use_decimal_wt = True
        else:
            w = rel_totals / float(np.sum(rel_totals))
            if np.any(w <= 0.0) or not np.all(np.isfinite(w)) or float(np.max(w)) > 1.0 - 1e-8:
                use_decimal_wt = True

    wt_unrepresentable = False
    if use_decimal_wt:
        dec_out = _weighted_jsd_decimal_exact(active_mat)
        if dec_out is None:
            wt_unrepresentable = True
            jsd_wt_raw = None
            wt_ceiling = None
            jsd_wt_norm = None
        else:
            jsd_wt_raw, wt_ceiling, jsd_wt_norm = dec_out
    else:
        if w is None:
            raise RuntimeError("Missing normalized weight vector in specialization_metrics")
        h_w = _entropy_probs(w)
        mix_w = (w[:, None] * P).sum(axis=0)
        lost_in_wt_mix = bool(np.any(active_col_mask & (mix_w <= 0.0)))
        h_mix_w = _entropy_probs(mix_w)
        h_cond_w = float(sum(w[i] * _entropy_probs(P[i]) for i in range(a_active)))
        jsd_wt_raw = max(0.0, h_mix_w - h_cond_w)
        wt_ceiling = min(h_w, math.log(k_cats))
        # Route lost-mass columns, small ceilings, or high-cancellation float differences to exact 80-digit Decimal
        # Bregman KL evaluation while keeping all 196 issued ERiDU values bit-identical (Sol R32 P1-1, Sol R33 P0-3)!
        if (
            lost_in_wt_mix
            or wt_ceiling <= 1e-4
            or (h_mix_w > 0.0 and jsd_wt_raw < 1e-4 * h_mix_w)
            or (jsd_wt_raw == 0.0 and not rows_identical_exact)
        ):
            dec_out = _weighted_jsd_decimal_exact(active_mat)
            if dec_out is None:
                wt_unrepresentable = True
                jsd_wt_raw = None
                wt_ceiling = None
                jsd_wt_norm = None
            else:
                jsd_wt_raw, wt_ceiling, jsd_wt_norm = dec_out
        else:
            jsd_wt_norm = jsd_wt_raw / wt_ceiling
            if jsd_wt_norm > 1.0 and jsd_wt_norm < 1.0 + 1e-12:
                jsd_wt_norm = 1.0

    # 3. Mean pairwise cosine distance across active seats
    norms = np.linalg.norm(P, axis=1)
    U = P / norms[:, None]
    cos_mat = np.clip(U @ U.T, -1.0, 1.0)
    tri_i, tri_j = np.triu_indices(a_active, k=1)
    mean_cos_dist = float(np.mean(1.0 - cos_mat[tri_i, tri_j]))

    return {
        "n_seats": n_seats,
        "active_seats": a_active,
        "active_producer_frac": active_frac,
        "k_categories": k_cats,
        "jsd_raw": jsd_raw,
        "jsd_ceiling_h_star": h_star,
        "jsd_norm": jsd_norm,
        "jsd_weighted_raw": jsd_wt_raw,
        "jsd_weighted_ceiling": wt_ceiling if (wt_ceiling is not None and wt_ceiling > 0.0) else None,
        "jsd_weighted_norm": jsd_wt_norm,
        "mean_pairwise_cosine_distance": mean_cos_dist,
        "status": "unrepresentable_weight_dynamic_range" if wt_unrepresentable else "ok",
    }


def _safe_linear_quantile(sorted_vals: Sequence[float], q: float) -> float | None:
    """Exact linear-interpolation quantile (`numpy.percentile` convention) operating ONLY on the two
    bracketing order statistics so neither mixed-magnitude underflow (`[1e-200]*4 + [1e308]`) nor
    extreme-magnitude overflow (`[-1e308, 1e308]`) occurs (Sol R19/R20 P1-2)."""
    m = len(sorted_vals)
    if m == 0:
        return None
    pos = q * (m - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    frac = pos - lo
    a = float(sorted_vals[lo])
    if lo == hi or frac == 0.0:
        return a if math.isfinite(a) else None
    b = float(sorted_vals[hi])
    span = b - a
    if math.isfinite(span):
        val = a + frac * span
    else:
        pair_scale = max(abs(a), abs(b))
        val = ((1.0 - frac) * (a / pair_scale) + frac * (b / pair_scale)) * pair_scale
    return val if math.isfinite(val) else None


def _safe_diff(b: float | None, a: float | None) -> float | None:
    """Overflow-safe `b - a` for finite floats: subtracts directly whenever finite to avoid scaling rounding error (Sol R21 P1-2)."""
    if a is None or b is None or not (math.isfinite(a) and math.isfinite(b)):
        return None
    direct = b - a
    if math.isfinite(direct):
        return direct
    scale = max(abs(a), abs(b))
    diff = ((b / scale) - (a / scale)) * scale
    return diff if math.isfinite(diff) else None


def wealth_inequality_metrics(values: Sequence[float]) -> dict[str, Any]:
    """Compute raw Gini, range-normalized Gini (N/(N-1) * G), and normalized top-seat share C_top.

    Guards N < 2, negative wealth entries (never shifts by min!), and non-positive sum.
    """
    n = len(values)
    if any(not is_finite_number(v) for v in values):
        return {
            "n": n, "gini_raw": None, "gini_range_norm": None, "top_share_ratio": None,
            "has_negative_wealth": False, "status": "invalid_nonfinite_input",
        }
    vals = [float(v) for v in values]
    if n < 2:
        return {
            "n": n, "gini_raw": None, "gini_range_norm": None, "top_share_ratio": None,
            "has_negative_wealth": any(v < 0.0 for v in vals), "status": "undefined_n_lt_2",
        }
    has_neg = any(v < 0.0 for v in vals)
    sorted_vals = sorted(vals)
    q25 = _safe_linear_quantile(sorted_vals, 0.25)
    q50 = _safe_linear_quantile(sorted_vals, 0.50)
    q75 = _safe_linear_quantile(sorted_vals, 0.75)
    iqr = _safe_diff(q75, q25)
    if has_neg:
        return {
            "n": n, "gini_raw": None, "gini_range_norm": None, "top_share_ratio": None,
            "has_negative_wealth": True, "min_wealth": min(vals), "max_wealth": max(vals),
            "median_wealth": q50, "iqr_wealth": iqr, "status": "omitted_negative_seat_wealth",
        }
    max_v = max(vals)
    if max_v <= 0.0:
        return {
            "n": n, "gini_raw": None, "gini_range_norm": None, "top_share_ratio": None,
            "has_negative_wealth": False, "min_wealth": min(vals), "max_wealth": max(vals),
            "median_wealth": q50, "iqr_wealth": iqr, "status": "undefined_nonpositive_total",
        }
    # Scale by max_v BEFORE summing to eliminate finite-input reduction overflow (`[1e308, 1e308] -> c_top=1.0`; Sol R18 P1-2)!
    arr = np.sort(np.asarray(vals, dtype=np.float64)) / max_v
    total_scaled = float(np.sum(arr))
    idx = np.arange(1, n + 1, dtype=np.float64)
    # Exact scale-invariant standard Gini identity: (sum((2i - n - 1) * x_(i))) / (n * sum(x))
    g_raw = float(np.sum((2.0 * idx - n - 1.0) * arr) / (n * total_scaled))
    g_norm = g_raw * (n / (n - 1.0))
    c_top = float(n) / total_scaled
    return {
        "n": n,
        "gini_raw": g_raw,
        "gini_range_norm": g_norm,
        "top_share_ratio": c_top,
        "has_negative_wealth": False,
        "min_wealth": min(vals),
        "max_wealth": max(vals),
        "median_wealth": q50,
        "iqr_wealth": iqr,
        "status": "ok",
    }


def hamilton_apportion(exact_shares: Mapping[str, Fraction], seat_order: Sequence[str], target_total: int) -> dict[str, int]:
    """Deterministic Hamilton largest-remainder integer apportionment (ties broken by canonical seat_order)."""
    if sum(exact_shares.values()) != Fraction(target_total):
        raise ValueError(f"Exact shares sum {sum(exact_shares.values())} != target_total {target_total}")
    floors = {}
    remainders = {}
    for s in seat_order:
        val = exact_shares[s]
        fl = math.floor(val)
        floors[s] = fl
        remainders[s] = val - fl
    rem_units = target_total - sum(floors.values())
    ranked = sorted(seat_order, key=lambda s: (-remainders[s], seat_order.index(s)))
    out = dict(floors)
    for s in ranked[:rem_units]:
        out[s] += 1
    if sum(out.values()) != target_total:
        raise RuntimeError(f"Hamilton apportionment total mismatch: {sum(out.values())} != {target_total}")
    return out


def censored_takeoff_summary(days: Sequence[int | None], horizon: int = 100) -> dict[str, Any]:
    """Summarize right-censored takeoff days (None = unreached by `horizon`, treated as > horizon).

    Explicitly distinguishes TWO estimands when exactly 50% of runs cross by `horizon`
    (e.g., 1 of 2 runs at D88):
    1. `km_first_crossing_median_day`: Kaplan-Meier first-crossing median inf{t <= horizon: F_KM(t) >= 0.5}
       (88.0 when 1 of 2 reaches at D88; None strictly when < 50% cross).
    2. `censored_median` (ordinary sample midpoint): strictly observed when > 50% cross (or >= (n+1)/2 for odd n),
       partially identified (`midpoint_median_status = "partially_identified_50pct"`, interval `[reached[-1], >horizon]`)
       when even n has exactly n/2 crossings, and `strictly_gt_horizon` ONLY when < 50% cross!
    """
    n = len(days)
    if n == 0:
        return {
            "n": 0, "n_reached": 0, "fraction_reached": None,
            "km_first_crossing_median_day": None,
            "censored_median": None, "midpoint_median_status": "empty",
            "censored_median_gt_horizon": False, "midpoint_partially_identified": False,
            "median_among_reached_selection_biased": None,
        }
    reached = sorted(int(d) for d in days if d is not None)
    n_reached = len(reached)
    frac = n_reached / n

    # 1. Exact Kaplan-Meier first-crossing median: inf{t: F(t) >= 0.5}
    km_first_crossing_med: float | None = None
    if n_reached * 2 >= n:
        # 0-based index of first element where (idx + 1) / n >= 0.5 -> ceil(n/2) - 1
        km_idx = (n + 1) // 2 - 1
        km_first_crossing_med = float(reached[km_idx])

    # 2. Ordinary midpoint median with honest 3-way partial-identification status
    extended: list[float] = [float(d) for d in reached] + [math.inf] * (n - n_reached)
    if n % 2 == 1:
        med_val = extended[n // 2]
        if math.isinf(med_val):
            midpoint_status = "strictly_gt_horizon"
            censored_med = None
        else:
            midpoint_status = "observed"
            censored_med = float(med_val)
    else:
        lo, hi = extended[n // 2 - 1], extended[n // 2]
        if not math.isinf(lo) and not math.isinf(hi):
            midpoint_status = "observed"
            censored_med = 0.5 * (lo + hi)
        elif not math.isinf(lo) and math.isinf(hi):
            # Exactly 50% crossed: midpoint = (lo + T_hi)/2 could be <= horizon or > horizon!
            midpoint_status = "partially_identified_50pct"
            censored_med = None
        else:
            midpoint_status = "strictly_gt_horizon"
            censored_med = None

    # Exact Kaplan-Meier reach curve F(d) = P(T <= d) at canonical milestones
    milestones = [20, 30, 40, 50, 60, 70, 80, 90, horizon]
    km_reach = {str(m): round(sum(1 for d in reached if d <= m) / n, 6) for m in milestones}

    return {
        "n": n,
        "n_reached": n_reached,
        "fraction_reached": frac,
        "km_first_crossing_median_day": km_first_crossing_med,
        "censored_median": censored_med,
        "midpoint_median_status": midpoint_status,
        "censored_median_gt_horizon": bool(midpoint_status == "strictly_gt_horizon"),
        "midpoint_partially_identified": bool(midpoint_status == "partially_identified_50pct"),
        "median_among_reached_selection_biased": float(statistics.median(reached)) if reached else None,
        "min_reached": reached[0] if reached else None,
        "max_reached": reached[-1] if reached else None,
        "km_reach_curve": km_reach,
    }


def wealth_cagr(w_start: float | None, w_end: float | None, span_days: int) -> float | None:
    """Daily compound growth rate exp((ln(W_end) - ln(W_start)) / span) - 1, strictly requiring positive finite endpoints and overflow-safe log differences (Sol R17 P1-3)."""
    if not (isinstance(span_days, int) and not isinstance(span_days, bool) and span_days > 0):
        return None
    if not (is_finite_number(w_start) and is_finite_number(w_end)):
        return None
    ws, we = float(w_start), float(w_end)
    if ws <= 0.0 or we <= 0.0:
        return None
    try:
        # Use log1p path for close positive endpoints to retain precision lost by subtracting two rounded logs (Sol R18 P1-2)!
        if abs(we - ws) * 2.0 <= ws:
            log_ratio = math.log1p((we - ws) / ws)
        else:
            log_ratio = math.log(we) - math.log(ws)
        rate = math.expm1(log_ratio / float(span_days))
    except OverflowError:
        return None
    return rate if math.isfinite(rate) else None


def weighted_fe_ols(
    y: Sequence[float],
    X_cols: Mapping[str, Sequence[float]],
    fe_design: np.ndarray,
    weights: Sequence[float] | None = None,
) -> dict[str, Any]:
    """Descriptive weighted fixed-effects OLS via exact projection M_W = I - Z(Z^T W Z)^-1 Z^T W.

    Applies global post-residualization weighted standardization to predictors, checks full rank
    and non-zero residual variance, computes standardized partial slopes, univariate FE correlations,
    partial R^2, VIF, max_hat_leverage, and max_cooks_distance (two distinct diagnostics).
    Returns zero p-values / zero FDR claims (purely descriptive per Spec v2.3 §5.2).
    """
    yv = np.asarray(y, dtype=np.float64)
    pred_names = list(X_cols.keys())
    p = len(pred_names)
    if yv.ndim != 1:
        return {"status": "invalid_input_shape", "n": int(yv.shape[0]) if yv.ndim > 0 else 0, "p": p}
    n = int(yv.shape[0])
    if n == 0 or p == 0:
        return {"status": "empty_input", "n": n, "p": p}
    x_arrays: list[np.ndarray] = []
    for c in pred_names:
        col_arr = np.asarray(X_cols[c], dtype=np.float64)
        if col_arr.ndim != 1 or col_arr.shape[0] != n:
            return {"status": "invalid_input_shape", "n": n, "p": p}
        x_arrays.append(col_arr)
    X = np.column_stack(x_arrays)
    Z = np.asarray(fe_design, dtype=np.float64)
    if Z.ndim == 1:
        Z = Z[:, None]
    if Z.ndim != 2 or Z.shape[0] != n:
        return {"status": "invalid_input_shape", "n": n, "p": p}
    if not (np.all(np.isfinite(yv)) and np.all(np.isfinite(X)) and np.all(np.isfinite(Z))):
        return {"status": "invalid_nonfinite_input", "n": n, "p": p}
    if weights is None:
        w = np.ones(n, dtype=np.float64)
    else:
        w = np.asarray(weights, dtype=np.float64)
        if w.ndim != 1 or w.shape[0] != n:
            return {"status": "invalid_input_shape", "n": n, "p": p}
    if np.any(w <= 0.0) or not np.all(np.isfinite(w)):
        return {"status": "invalid_weights", "n": n}
    # Max-first extreme weight rescaling prevents float64 overflow/underflow even at `1e308` or `1e-300`,
    # rejects dynamic ranges whose smallest normalized weight underflows to 0 (`invalid_weight_dynamic_range`),
    # and preserves bit-identical normal-scale weights (`[1e-3, 1e3]`) on all issued C2 fits (Sol R28/R29 P1-2, Opus R29 P1-3)!
    w_max = float(np.max(w))
    w_min = float(np.min(w))
    if w_max > 1e3 or w_min < 1e-3:
        w_scaled = w / w_max
        if np.any(w_scaled <= 0.0) or not np.all(np.isfinite(w_scaled)):
            return {"status": "invalid_weight_dynamic_range", "n": n}
        w_scaled_mean = float(np.mean(w_scaled))
        if not math.isfinite(w_scaled_mean) or w_scaled_mean <= 0.0:
            return {"status": "invalid_weight_dynamic_range", "n": n}
        w = w_scaled / w_scaled_mean
        if np.any(w <= 0.0) or not np.all(np.isfinite(w)) or np.any(np.sqrt(w) <= 0.0):
            return {"status": "invalid_weight_dynamic_range", "n": n}

    # Scale extreme y, X columns, and Z BEFORE squaring/projection so 1e-200 / 1e200 finite inputs never
    # underflow or overflow while keeping normal-scale C2 fits bit-identical (Sol R29 P1-2, Opus R29 P1-3)!
    y_max_abs = float(np.max(np.abs(yv)))
    y_scale = 1.0
    if y_max_abs > 0.0 and (y_max_abs < 1e-100 or y_max_abs > 1e100):
        y_scale = y_max_abs
        yv = yv / y_scale
    X = X.copy()
    for j in range(p):
        col_max = float(np.max(np.abs(X[:, j])))
        if col_max > 0.0 and (col_max < 1e-100 or col_max > 1e100):
            X[:, j] = X[:, j] / col_max
    # Equilibrate each nonzero FE column individually so per-column rescaling preserves the exact column space
    # while leaving unit-scale `{0, 1}` indicators untouched and supporting empty 0-column FE designs (Sol R30 P1-1)!
    Z = Z.copy()
    for c in range(Z.shape[1]):
        z_col_max = float(np.max(np.abs(Z[:, c])))
        if z_col_max > 0.0 and z_col_max != 1.0:
            Z[:, c] = Z[:, c] / z_col_max

    # Weighted projection onto orthogonal complement of Z using sqrt(W) SVD (numerically stable!)
    sw = np.sqrt(w)
    if Z.shape[1] == 0:
        rank_fe = 0
        Q_z = np.zeros((n, 0), dtype=np.float64)
    else:
        Zw = Z * sw[:, None]
        # Rank of FE design matrix
        u_z, s_z, _ = np.linalg.svd(Zw, full_matrices=False)
        tol_z = max(Zw.shape) * np.finfo(np.float64).eps * (s_z[0] if s_z.size else 1.0)
        rank_fe = int(np.sum(s_z > tol_z))
        Q_z = u_z[:, :rank_fe]

    yw = yv * sw
    Xw = X * sw[:, None]
    y_res_w = yw - Q_z @ (Q_z.T @ yw)
    X_res_w = Xw - Q_z @ (Q_z.T @ Xw)

    within_fe_df = n - rank_fe
    w_sum = float(np.sum(w))
    yw_ms = float(np.sum(yw ** 2)) / w_sum
    tss_within = float(np.sum(y_res_w ** 2))
    y_res_ms = tss_within / w_sum
    # Purely scale-relative, weight-unit-invariant guard preventing FE projection roundoff from producing spurious diagnostics (Sol R26/R27 P1-2, Opus R28 P1-6)!
    y_var_tol = (1e-12 ** 2) * yw_ms
    if not math.isfinite(y_res_ms) or yw_ms <= 0.0 or y_res_ms <= y_var_tol:
        return {
            "status": "zero_within_fe_response_variance",
            "n": n,
            "rank_fe": rank_fe,
            "within_fe_df": within_fe_df,
            "r2_within": None,
            "standardized_slopes": {name: None for name in pred_names},
            "univariate_fe_r": {name: None for name in pred_names},
            "partial_r2": {name: None for name in pred_names},
            "max_cooks_distance": None,
        }

    # Global post-residualization weighted SD of each predictor (scale-relative against projection roundoff across all predictor units; Sol R27 P1-2, Opus R27 P1-5, Opus R28 P1-6)
    x_sds = np.sqrt(np.sum(X_res_w ** 2, axis=0) / w_sum)
    x_rms = np.sqrt(np.sum(Xw ** 2, axis=0) / w_sum)
    zero_var_cols = [
        pred_names[j] for j in range(p)
        if not math.isfinite(x_sds[j]) or not math.isfinite(x_rms[j]) or float(x_rms[j]) <= 0.0 or x_sds[j] <= 1e-12 * float(x_rms[j])
    ]
    if zero_var_cols:
        return {
            "status": "zero_variance_predictor",
            "zero_variance_predictors": zero_var_cols,
            "n": n,
            "rank_fe": rank_fe,
            "within_fe_df": within_fe_df,
        }

    X_std_w = X_res_w / x_sds[None, :]
    rank_x = int(np.linalg.matrix_rank(X_std_w))
    if rank_x < p:
        return {
            "status": "rank_deficient",
            "n": n,
            "rank_fe": rank_fe,
            "within_fe_df": within_fe_df,
            "rank_x": rank_x,
            "p": p,
        }

    residual_df = within_fe_df - p
    if residual_df <= 0:
        return {
            "status": "insufficient_df",
            "n": n,
            "rank_fe": rank_fe,
            "within_fe_df": within_fe_df,
            "residual_df": residual_df,
        }

    # Exact OLS on weighted residualized system (Frisch-Waugh-Lovell theorem)
    beta, _, _, _ = np.linalg.lstsq(X_std_w, y_res_w, rcond=None)
    e_w = y_res_w - X_std_w @ beta
    rss_full = float(np.sum(e_w ** 2))
    tss_within = float(np.sum(y_res_w ** 2))
    r2_within = (1.0 - rss_full / tss_within) if tss_within > 0.0 else None

    # Univariate weighted FE correlations
    y_norm = float(np.linalg.norm(y_res_w))
    univ_r = {}
    for j, name in enumerate(pred_names):
        xj = X_std_w[:, j]
        xn = float(np.linalg.norm(xj))
        univ_r[name] = float(np.dot(xj, y_res_w) / (xn * y_norm)) if (xn > 0.0 and y_norm > 0.0) else None

    # Partial R^2 and VIF per predictor
    partial_r2 = {}
    vifs = {}
    for j, name in enumerate(pred_names):
        others = [k for k in range(p) if k != j]
        if others:
            Xo = X_std_w[:, others]
            bo_y, _, _, _ = np.linalg.lstsq(Xo, y_res_w, rcond=None)
            rss_red = float(np.sum((y_res_w - Xo @ bo_y) ** 2))
            partial_r2[name] = ((rss_red - rss_full) / rss_red) if rss_red > 0.0 else None

            bo_x, _, _, _ = np.linalg.lstsq(Xo, X_std_w[:, j], rcond=None)
            rss_xj = float(np.sum((X_std_w[:, j] - Xo @ bo_x) ** 2))
            tss_xj = float(np.sum(X_std_w[:, j] ** 2))
            r2_j = (1.0 - rss_xj / tss_xj) if tss_xj > 0.0 else 0.0
            vifs[name] = float(1.0 / (1.0 - r2_j)) if r2_j < 1.0 - 1e-12 else math.inf
        else:
            partial_r2[name] = r2_within
            vifs[name] = 1.0

    # Full-design hat leverage h_ii and Cook's distance D_i (strictly reported as TWO separate diagnostics!)
    # Full weighted design matrix A_w = [Q_z, X_std_w] (Q_z is orthonormal and orthogonal to X_std_w!)
    Qx, _ = np.linalg.qr(X_std_w, mode="reduced")
    h_fe = np.sum(Q_z ** 2, axis=1)
    h_x = np.sum(Qx ** 2, axis=1)
    h_full = np.clip(h_fe + h_x, 0.0, 1.0)
    k_params = rank_fe + p
    # Suppress Cook's distance when residual mean square is numerically zero (exact affine fit roundoff; Sol R27 P1-2)!
    rss_ms = rss_full / w_sum
    rss_ms_tol = (1e-12 ** 2) * y_res_ms
    mse = 0.0 if (not math.isfinite(rss_ms) or rss_ms <= rss_ms_tol) else (rss_full / float(residual_df))
    cooks = []
    for i in range(n):
        denom_i = (1.0 - h_full[i]) ** 2
        if denom_i > 1e-12 and mse > 0.0:
            cooks.append(float((e_w[i] ** 2) * h_full[i] / (k_params * mse * denom_i)))
        else:
            cooks.append(math.nan)
    finite_cooks = [c for c in cooks if math.isfinite(c)]

    scaled_slopes: dict[str, float] = {}
    max_float = sys.float_info.max
    min_normal = sys.float_info.min
    for j in range(p):
        bj = float(beta[j])
        if not math.isfinite(bj):
            return {"status": "invalid_overflow", "n": n, "p": p}
        if y_scale > 1.0 and abs(bj) > max_float / y_scale:
            return {"status": "invalid_overflow", "n": n, "p": p}
        sb = bj * y_scale
        if not math.isfinite(sb):
            return {"status": "invalid_overflow", "n": n, "p": p}
        if y_scale < 1.0 and bj != 0.0 and abs(sb) < min_normal:
            return {"status": "invalid_underflow", "n": n, "p": p}
        scaled_slopes[pred_names[j]] = sb

    return {
        "status": "ok",
        "n": n,
        "p": p,
        "rank_fe": rank_fe,
        "rank_x": rank_x,
        "within_fe_df": within_fe_df,
        "residual_df": residual_df,
        "r2_within": r2_within,
        "standardized_slopes": scaled_slopes,
        "univariate_fe_r": univ_r,
        "partial_r2": partial_r2,
        "vif": {k: (v if math.isfinite(v) else None) for k, v in vifs.items()},
        "max_hat_leverage_full": float(np.max(h_full)),
        "max_hat_leverage_predictors_only": float(np.max(h_x)),
        "max_cooks_distance": max(finite_cooks) if finite_cooks else None,
        "causal_status": "observational_descriptive_non_causal",
    }
