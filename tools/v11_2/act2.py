"""Pillar C Axis C4 — Act II Post-Inference Institutional Persistence (`Days 100 -> 400`, 0 LLM Calls).

Implements Spec v2.3 / v2.3.1 §5.4:
- Exact parity with `viewer/src/prototype/brand.ts:196-400` (JS half-up `Math.round` on ALL mirrored
  fields including `to` and scores, full `win` formula, `expectedPreEndDay`, 6-step malformed
  precedence, first-trigger adjacent 10-day `<0.1%/day` stall verification, early `reversal`,
  full-horizon `early <= 0 -> "undefined"`, `late <= 0 -> "reversal"`; scientific stall predicate
  `_is_stall_day` uses exact `machine_only.py:51` float semantics on `|score| <= 2^53` and
  overflow-safe exact integer `cur * 1000 < prev * 1001` above `2^53`, keeping viewer parity separate)
- Strict raw `to` presence/value validation & malformed-trajectory quarantine (invalid runs NEVER
  publish a numeric D400 score or observed regime, and strictly increment both `u_regime` & `u_d400`)
- Pure in-memory checkpointed backfill simulator (ZERO writes to `runs/`!):
  1. Stopping-protocol cache (`docs/v11.2/act2_backfill_cache.json`) cryptographically bound to
     `source_state_sha256`, `rules_sha256`, `extend_py_sha256`, `stop_on_flat`, `to`, and
     `protocol_version`, with frozen deterministic compute-budget cap `MAX_BUILDING_DAYS = 500_000`
     and natural-termination precedence (`d == 400` or valid 10-day protocol stop preserved on cap ties)
  2. Real atomic per-day gzipped on-disk checkpoints (`docs/v11.2/checkpoints/*.ckpt.json.gz`)
     enabling bit-identical resume from disk (retained for `administrative_work_cap` runs)
  3. Separate deterministic no-stop fixed-horizon `S_400` continuation (`docs/v11.2/act2_nostop_cache.json`)
     for early-stopped runs (enforcing prefix identity through stop day, NEVER passed to `classify_afterlife`)
- Separate outcome-specific missingness counts `(n, a, u_regime, u_d400)` per cell
- Descriptive Act I / Act II Seam Slope Ratio `(S_110 - S_100) / (S_100 - S_90)` + `W_100 > 0`-guarded delta
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import os
import statistics
import sys
import time
import uuid
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import closing
from fractions import Fraction
from pathlib import Path
from typing import Any, Mapping, Sequence

from eridu import engine as E
from eridu import extend as X
from eridu import runner as RN

from . import (
    ACT2_CACHE_PROTOCOL_VERSION,
    ACT2_CALIBRATION_BENCHMARK,
    ALL_MODELS,
    CANONICAL_RULES_SHA256,
    CANONICAL_SWITCHES,
    CHECKPOINTS_DIR,
    DOCS_V112_DIR,
    MAX_BUILDING_DAYS,
    MULTI_SIZES,
    PRESPECIFIED_PRIMARY_SINGLETON_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS,
    PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS,
    PRESPECIFIED_SOLO_BANK_RUN_IDS,
    PRESPECIFIED_SWARM_MATCHED_RUN_IDS,
    PRIMARY_MODELS,
    REPO_ROOT,
    RUNS_DIR,
    SWARM_SIZES,
)
from .act2_manifest import (
    TRUSTED_ACT1_ANCHORS_BY_RUN,
    TRUSTED_ACT2_ARCHIVED_SERIES_SHA256,
    TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256,
    TRUSTED_ACT2_NATURAL_TRAJECTORY,
    TRUSTED_ACT2_RUN_BINDINGS,
    TRUSTED_ACT2_TRAJECTORY_BY_CAP,
)
from .provenance import _assert_no_reparse_ancestors, acquire_file_lock, atomic_write_text, open_sqlite_immutable, verify_sqlite_file_quiescent
from .stats_util import is_finite_number, js_round_3dp, js_round_int, safe_ratio

BACKFILL_CACHE_PATH = DOCS_V112_DIR / "act2_backfill_cache.json"
NOSTOP_CACHE_PATH = DOCS_V112_DIR / "act2_nostop_cache.json"
# Line-ending-normalized (LF) SHA-256 digests matching `eridu/runner.py:85` (Opus R15 P0-1)!
TRUSTED_EXTEND_PY_SHA256 = "94766dc7d749bcbde3b1dc4331c877a0c0e0df993be2e9c34ec94c02ee9fe475"
TRUSTED_MACHINE_ONLY_SHA256 = "2a9ea300db81ea202bd52f119b5dd1d219c7997eb0464782903a317159361244"
HISTORICAL_EQUIVALENT_N3_RULES_SHA256: frozenset[str] = frozenset(
    {v[1] for v in TRUSTED_ACT1_ANCHORS_BY_RUN.values()} - {CANONICAL_RULES_SHA256}
)
VERIFIED_ENGINE_RULES_SHA256: frozenset[str] = frozenset(
    {CANONICAL_RULES_SHA256} | set(HISTORICAL_EQUIVALENT_N3_RULES_SHA256)
)


def _is_hex64(val: Any) -> bool:
    """Return True strictly for a 64-character lowercase hexadecimal SHA-256 digest (Sol R14 P0-1)."""
    return isinstance(val, str) and len(val) == 64 and all(c in "0123456789abcdef" for c in val)


def _switches_equal_strict(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    """Type-strict switch-dict equality via canonical JSON so `True` and `1` never compare equal (Opus R15 P1-6)."""
    try:
        return (
            json.dumps(dict(a), sort_keys=True, separators=(",", ":"))
            == json.dumps(dict(b), sort_keys=True, separators=(",", ":"))
        )
    except (TypeError, ValueError):
        return False


def _machine_only_py_sha256(repo_root: Path = REPO_ROOT) -> str:
    """Line-ending-normalized (LF) SHA-256 of `tools/machine_only.py` (Opus R15 P0-1 / P1-1)."""
    return hashlib.sha256((repo_root / "tools" / "machine_only.py").read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def _live_engine_matches_verified_rules(
    rules_sha: str,
    *,
    n_seats: int | None = None,
    state_switches: Mapping[str, Any] | None = None,
) -> bool:
    """Verify canonical engine, LF-normalized `eridu/extend.py` & `tools/machine_only.py` bindings, type-strict switches, and `N >= 3` historical-cohort scope (Sol R14/R15 / Opus R15)."""
    if RN.fingerprint(CANONICAL_SWITCHES) != CANONICAL_RULES_SHA256:
        return False
    if _extend_py_sha256(REPO_ROOT) != TRUSTED_EXTEND_PY_SHA256:
        return False
    if _machine_only_py_sha256(REPO_ROOT) != TRUSTED_MACHINE_ONLY_SHA256:
        return False
    if not _is_hex64(rules_sha):
        return False
    if state_switches is not None and not _switches_equal_strict(state_switches, CANONICAL_SWITCHES):
        return False
    if rules_sha == CANONICAL_RULES_SHA256:
        return (n_seats is None) or (_is_exact_int(n_seats) and n_seats >= 1)
    if rules_sha in HISTORICAL_EQUIVALENT_N3_RULES_SHA256:
        # Spec §2.1: historical-cohort equivalence to canonical v11.1 applies strictly for N >= 3!
        return _is_exact_int(n_seats) and n_seats >= 3
    return False


def _extend_py_sha256(repo_root: Path = REPO_ROOT) -> str:
    """Line-ending-normalized (LF) SHA-256 of `eridu/extend.py`, matching `eridu/runner.py:85` (Opus R15 P0-1)."""
    return hashlib.sha256((repo_root / "eridu" / "extend.py").read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def _checkpoint_path(
    checkpoints_dir: Path,
    run_name: str,
    stop_on_flat: bool,
    max_building_days: int = MAX_BUILDING_DAYS,
) -> Path:
    mode = "stop" if stop_on_flat else "nostop"
    if max_building_days == MAX_BUILDING_DAYS:
        return checkpoints_dir / f"{run_name}.{mode}.ckpt.json.gz"
    return checkpoints_dir / f"{run_name}.{mode}.cap{int(max_building_days)}.ckpt.json.gz"


def save_checkpoint_atomic(ckpt_path: Path, payload: Mapping[str, Any]) -> str:
    """Persist an atomic deterministic gzipped resumable checkpoint using unique PID+UUID temp file, fsync, and PermissionError retries (Sol R13 P1-4 / Opus R13 P1-4)."""
    _assert_no_reparse_ancestors(ckpt_path)
    ckpt_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = ckpt_path.parent / f".{ckpt_path.name}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    raw_json = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    try:
        with tmp_path.open("wb") as raw_f:
            with gzip.GzipFile(filename="", fileobj=raw_f, mode="wb", compresslevel=6, mtime=0) as gz:
                gz.write(raw_json)
            raw_f.flush()
            os.fsync(raw_f.fileno())
        for attempt in range(12):
            try:
                os.replace(tmp_path, ckpt_path)
                break
            except PermissionError:
                if attempt == 11:
                    raise
                time.sleep(0.002 * (attempt + 1))
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return hashlib.sha256(ckpt_path.read_bytes()).hexdigest()


def _is_exact_int(x: Any) -> bool:
    return isinstance(x, int) and not isinstance(x, bool)


def _no_duplicate_keys_hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    """Strict JSON object hook that fails closed on any duplicate member key (Sol R11 P0-1)."""
    out: dict[str, Any] = {}
    for k, v in pairs:
        if k in out:
            raise ValueError(f"duplicate_json_key:{k}")
        out[k] = v
    return out


def _reject_nonfinite_json_constant(tok: str) -> Any:
    raise ValueError(f"nonfinite_json_constant:{tok}")


def _parse_finite_json_float(tok: str) -> float:
    val = float(tok)
    if not math.isfinite(val):
        raise ValueError(f"nonfinite_json_float:{tok}")
    return val


def _loads_strict_no_duplicate_keys(raw_text: str) -> Any:
    """Parse JSON rejecting any duplicate object member keys, non-finite constants, and float-overflow tokens (Sol R11/R16/R17)."""
    return json.loads(
        raw_text,
        object_pairs_hook=_no_duplicate_keys_hook,
        parse_constant=_reject_nonfinite_json_constant,
        parse_float=_parse_finite_json_float,
    )


def _parse_ascii_uint_str(s: str) -> int | None:
    """Exact ECMAScript parity with `brand.ts:210-214`: ASCII digits whose IEEE-754 float is a finite integer."""
    if not (len(s) > 0 and s.isascii() and s.isdigit()):
        return None
    try:
        f = float(s)
    except OverflowError:
        return None
    if not math.isfinite(f) or f < 0.0 or not f.is_integer():
        return None
    return int(f)


def _is_ascii_uint_str(s: str) -> bool:
    return _parse_ascii_uint_str(s) is not None


# Exact ECMAScript WhiteSpace + LineTerminator set (`String.prototype.trim`)
_JS_TRIM_CHARS = (
    "\t\n\v\f\r \u00a0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000\ufeff"
)


def _js_trim(s: str) -> str:
    """Match ECMAScript `String.prototype.trim()` exactly (differs from Python `str.strip()` on U+FEFF & U+001C..001F)."""
    return s.strip(_JS_TRIM_CHARS)


def compute_canonical_state_sha256(state: Mapping[str, Any]) -> str:
    """Compute canonical SHA-256 over a serialized ERiDU state dict (binds direct resume & checkpoint snapshots)."""
    raw = json.dumps(state, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _extract_source_identity(state: Mapping[str, Any]) -> tuple[list[str], str, dict[str, Any]]:
    """Extract canonical `(seats, seed, switches)` identity from an immutable Day-100 state."""
    seats = state.get("seats")
    seed = state.get("seed")
    switches = state.get("switches")
    if not (isinstance(seats, list) and seats and all(isinstance(s, str) for s in seats)):
        raise ValueError("Invalid state seats")
    if not isinstance(seed, str):
        raise ValueError("Invalid state seed")
    if not isinstance(switches, Mapping):
        raise ValueError("Invalid state switches")
    return list(seats), str(seed), dict(switches)


def _validate_daily_buildings(
    daily_buildings: Any,
    *,
    last_day: int,
    prev_cum: int,
    last_bldgs: int,
    cum_work: int,
) -> tuple[bool, str | None]:
    """Validate exact per-day building-count vector (`101..last_day`) and its cumulative sums."""
    expected_len = last_day - 100
    if expected_len <= 0:
        return False, "invalid_last_day_for_daily_buildings"
    if not isinstance(daily_buildings, list) or len(daily_buildings) != expected_len:
        return False, "invalid_daily_buildings_length"
    if not all(_is_exact_int(x) and x >= 0 for x in daily_buildings):
        return False, "invalid_daily_buildings_elements"
    if daily_buildings[-1] != last_bldgs:
        return False, "daily_buildings_last_day_mismatch"
    if sum(daily_buildings[:-1]) != prev_cum:
        return False, "daily_buildings_prev_sum_mismatch"
    if sum(daily_buildings) != cum_work:
        return False, "daily_buildings_cum_sum_mismatch"
    return True, None


def compute_act2_trajectory_sha256(rec: Mapping[str, Any]) -> str:
    """Compute canonical cap-independent trajectory SHA-256 over deterministic Act II outputs."""
    ser_norm = {
        str(int(k)): int(v)
        for k, v in sorted((rec.get("series") or {}).items(), key=lambda kv: int(kv[0]))
    }
    payload = {
        "protocol_version": rec["protocol_version"],
        "source_state_sha256": rec["source_state_sha256"],
        "rules_sha256": rec["rules_sha256"],
        "extend_py_sha256": rec["extend_py_sha256"],
        "stop_on_flat": bool(rec["stop_on_flat"]),
        "to": int(rec["to"]),
        "last_day": int(rec["last_day"]),
        "flat": int(rec["flat"]),
        "prev_cum_building_days": int(rec["prev_cum_building_days"]),
        "last_day_buildings": int(rec["last_day_buildings"]),
        "cum_building_days": int(rec["cum_building_days"]),
        "termination_status": str(rec["termination_status"]),
        "series": ser_norm,
        "daily_buildings": [int(x) for x in rec["daily_buildings"]],
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def compute_act2_record_sha256(rec: Mapping[str, Any]) -> str:
    """Compute canonical full-record SHA-256 (including `max_building_days` & checkpoint link) for generated cache entries."""
    ser_norm = {
        str(int(k)): int(v)
        for k, v in sorted((rec.get("series") or {}).items(), key=lambda kv: int(kv[0]))
    }
    payload = {
        "protocol_version": rec["protocol_version"],
        "source_state_sha256": rec["source_state_sha256"],
        "rules_sha256": rec["rules_sha256"],
        "extend_py_sha256": rec["extend_py_sha256"],
        "stop_on_flat": bool(rec["stop_on_flat"]),
        "to": int(rec["to"]),
        "last_day": int(rec["last_day"]),
        "flat": int(rec["flat"]),
        "max_building_days": int(rec["max_building_days"]),
        "prev_cum_building_days": int(rec["prev_cum_building_days"]),
        "last_day_buildings": int(rec["last_day_buildings"]),
        "cum_building_days": int(rec["cum_building_days"]),
        "termination_status": str(rec["termination_status"]),
        "series": ser_norm,
        "daily_buildings": [int(x) for x in rec["daily_buildings"]],
        "has_resume_snapshot": bool(rec.get("has_resume_snapshot", False)),
        "checkpoint_sha256": rec.get("checkpoint_sha256"),
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def compute_act2_checkpoint_record_sha256(ckpt: Mapping[str, Any]) -> str:
    """Compute canonical SHA-256 over a full on-disk checkpoint payload (trajectory + source/snapshot hashes)."""
    ser_norm = {
        str(int(k)): int(v)
        for k, v in sorted((ckpt.get("series") or {}).items(), key=lambda kv: int(kv[0]))
    }
    payload = {
        "protocol_version": ckpt["protocol_version"],
        "source_state_sha256": ckpt["source_state_sha256"],
        "source_state_canonical_sha256": ckpt["source_state_canonical_sha256"],
        "rules_sha256": ckpt["rules_sha256"],
        "extend_py_sha256": ckpt["extend_py_sha256"],
        "stop_on_flat": bool(ckpt["stop_on_flat"]),
        "to": int(ckpt["to"]),
        "last_day": int(ckpt["last_day"]),
        "flat": int(ckpt["flat"]),
        "max_building_days": int(ckpt["max_building_days"]),
        "prev_cum_building_days": int(ckpt["prev_cum_building_days"]),
        "last_day_buildings": int(ckpt["last_day_buildings"]),
        "cum_building_days": int(ckpt["cum_building_days"]),
        "termination_status": str(ckpt["termination_status"]),
        "series": ser_norm,
        "daily_buildings": [int(x) for x in ckpt["daily_buildings"]],
        "state_snapshot_sha256": ckpt["state_snapshot_sha256"],
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def compute_archived_act2_payload_sha256(payload: Mapping[str, Any]) -> str:
    """Compute canonical SHA-256 over an archived `runs/<run>/machine_only.json` payload (Sol R7 P0-2)."""
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _check_act2_pin(
    *,
    run_name: str | None,
    state_sha: str,
    rules_sha: str,
    stop_on_flat: bool,
    expected_max_building_days: int | None,
    term: str,
    traj_sha: str,
    snapshot_sha: str | None = None,
) -> tuple[bool, str | None]:
    """Enforce mandatory code-pinned bindings, trajectory digests & checkpoint snapshot digests (Sol R6/R7)."""
    if run_name is not None and (run_name, stop_on_flat) in TRUSTED_ACT2_RUN_BINDINGS:
        pinned_st, pinned_r = TRUSTED_ACT2_RUN_BINDINGS[(run_name, stop_on_flat)]
        if state_sha != pinned_st or rules_sha != pinned_r:
            return False, "frozen_run_binding_mismatch"
        if expected_max_building_days == MAX_BUILDING_DAYS:
            if (state_sha, stop_on_flat, MAX_BUILDING_DAYS) not in TRUSTED_ACT2_TRAJECTORY_BY_CAP:
                return False, "missing_frozen_trajectory_pin"
            if (
                term == "administrative_work_cap"
                and (state_sha, stop_on_flat, MAX_BUILDING_DAYS) not in TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256
            ):
                return False, "missing_frozen_checkpoint_snapshot_pin"

    if expected_max_building_days is not None and term in ("completed_d400", "protocol_early_stop", "administrative_work_cap"):
        pinned_cap = TRUSTED_ACT2_TRAJECTORY_BY_CAP.get((state_sha, stop_on_flat, expected_max_building_days))
        if pinned_cap is not None and traj_sha != pinned_cap:
            return False, "trajectory_pin_mismatch"
        if snapshot_sha is not None and term == "administrative_work_cap":
            pinned_snap = TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256.get((state_sha, stop_on_flat, expected_max_building_days))
            if pinned_snap is not None and snapshot_sha != pinned_snap:
                return False, "checkpoint_snapshot_pin_mismatch"

    if term in ("completed_d400", "protocol_early_stop"):
        pinned_nat = TRUSTED_ACT2_NATURAL_TRAJECTORY.get((state_sha, stop_on_flat))
        if pinned_nat is not None and traj_sha != pinned_nat:
            return False, "natural_trajectory_pin_mismatch"

    return True, None


def _has_verified_trajectory_pin(
    *,
    run_name: str,
    state_sha: str,
    rules_sha: str,
    stop_on_flat: bool,
    expected_max_building_days: int,
    term: str,
    traj_sha: str,
    ckpt_verified: bool = False,
) -> bool:
    """Return True ONLY when a cached/generated Act II trajectory explicitly matches a code-pinned digest (Sol R13 P0-1)."""
    if (run_name, stop_on_flat) not in TRUSTED_ACT2_RUN_BINDINGS:
        return False
    pinned_st, pinned_r = TRUSTED_ACT2_RUN_BINDINGS[(run_name, stop_on_flat)]
    if state_sha != pinned_st or rules_sha != pinned_r:
        return False
    if term in ("completed_d400", "protocol_early_stop"):
        pinned_nat = TRUSTED_ACT2_NATURAL_TRAJECTORY.get((state_sha, stop_on_flat))
        if pinned_nat is not None and traj_sha == pinned_nat:
            return True
        pinned_cap = TRUSTED_ACT2_TRAJECTORY_BY_CAP.get((state_sha, stop_on_flat, expected_max_building_days))
        return pinned_cap is not None and traj_sha == pinned_cap
    if term == "administrative_work_cap":
        pinned_cap = TRUSTED_ACT2_TRAJECTORY_BY_CAP.get((state_sha, stop_on_flat, expected_max_building_days))
        pinned_snap = TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256.get((state_sha, stop_on_flat, expected_max_building_days))
        return (
            pinned_cap is not None
            and traj_sha == pinned_cap
            and pinned_snap is not None
            and ckpt_verified
        )
    return False


_SAFE_FLOAT_STALL_INT_MAX = 1 << 53


def _is_stall_day(prev_v: int, cur_v: int) -> bool:
    """Single shared stall predicate for BOTH simulator and validator (Sol R13 P1-1 / Opus R12 P1-7).

    Exact IEEE-754 parity with `tools/machine_only.py:51` (`prev > 0 and cur < prev * 1.001`) on the safe
    integer domain `|score| <= 2^53`, and exact overflow-safe integer arithmetic `cur * 1000 < prev * 1001`
    above `2^53`.
    """
    if prev_v <= 0:
        return False
    if prev_v <= _SAFE_FLOAT_STALL_INT_MAX and abs(cur_v) <= _SAFE_FLOAT_STALL_INT_MAX:
        return cur_v < prev_v * 1.001
    return cur_v * 1000 < prev_v * 1001


def _recompute_flat_and_first_stall(ser_int: Mapping[int, int], last_day: int) -> tuple[int, int | None]:
    """Recompute exact trailing `flat` streak and first-trigger 10-day `<0.1%/day` stall day from integer series."""
    flat_streak = 0
    first_stall: int | None = None
    for d in range(101, last_day + 1):
        flat_streak = (flat_streak + 1) if _is_stall_day(ser_int[d - 1], ser_int[d]) else 0
        if flat_streak >= 10 and first_stall is None:
            first_stall = d
    return flat_streak, first_stall


def _validate_series_structure(
    raw_series: Any,
    *,
    expected_d100_score: int | None = None,
    expected_to: int = 400,
    require_end_day: int | None = None,
    disallow_stall_before_end: bool = False,
    strict_generated: bool = False,
) -> tuple[bool, str | None, dict[int, int], int]:
    """Strictly validate full Act II calendar contiguity, integer scores, baseline & stall consistency.

    When `strict_generated=True` (pipeline-generated caches & checkpoints):
    - Requires exact Python `int` scores (never bool, float, or near-integer tolerance like `102.0000000001`).
    - Requires EXACT Day-100 baseline match (`ser_int[100] == expected_d100_score`, zero ±1 viewer tolerance).
    """
    if not isinstance(raw_series, Mapping) or len(raw_series) < 2:
        return False, "invalid_or_too_few_points", {}, 100
    ser_int: dict[int, int] = {}
    for k, v in raw_series.items():
        ks = str(k) if strict_generated else _js_trim(str(k))
        d = _parse_ascii_uint_str(ks)
        if d is None or (strict_generated and (len(ks) > 9 or ks != str(d))):
            return False, "invalid_day_key", {}, 100
        if strict_generated:
            if not _is_exact_int(v):
                return False, "noninteger_score", {}, 100
            iv = int(v)
        else:
            if not is_finite_number(v):
                return False, "nonfinite_score", {}, 100
            fv = float(v)
            iv = js_round_int(fv)
            if abs(fv - float(iv)) > 1e-9:
                return False, "noninteger_score", {}, 100
        if d < 100 or d in ser_int:
            return False, "invalid_or_duplicate_day", {}, 100
        ser_int[d] = iv

    days_sorted = sorted(ser_int.keys())
    if days_sorted[0] != 100:
        return False, "missing_day_100", {}, days_sorted[-1]
    last_day = days_sorted[-1]
    if last_day <= 100:
        return False, "no_post_d100_days", {}, last_day
    if last_day > expected_to:
        return False, "exceeds_target_day", {}, last_day
    if len(days_sorted) != (last_day - 100 + 1) or any(days_sorted[i] != 100 + i for i in range(len(days_sorted))):
        return False, "non_contiguous_days", {}, last_day
    if expected_d100_score is not None:
        if strict_generated:
            if ser_int[100] != int(expected_d100_score):
                return False, "d100_baseline_mismatch", {}, last_day
        elif abs(ser_int[100] - int(expected_d100_score)) > 1:
            return False, "d100_baseline_mismatch", {}, last_day
    if require_end_day is not None and last_day != require_end_day:
        return False, "unexpected_end_day", {}, last_day

    if disallow_stall_before_end:
        _, first_stall = _recompute_flat_and_first_stall(ser_int, last_day)
        if first_stall is not None:
            return False, "missed_protocol_early_stop", {}, last_day

    return True, None, ser_int, last_day


def _validate_checkpoint_semantics(
    data: Any,
    *,
    expected_stop_on_flat: bool,
    expected_to: int = 400,
    expected_d100_score: int | None = None,
    expected_max_building_days: int | None = None,
    require_bindings: tuple[str, str, str] | None = None,
    expected_source_identity: tuple[list[str], str, Mapping[str, Any]] | None = None,
    expected_source_canonical_sha256: str | None = None,
    run_name: str | None = None,
    require_exact_cap: bool = False,
) -> tuple[bool, str | None]:
    """Validate EVERY type, series, flat-streak, work-counter, source/snapshot hash, pin & live E.score invariant."""
    if not isinstance(data, Mapping):
        return False, "not_mapping"
    if require_bindings is not None:
        exp_st_sha, exp_r_sha, exp_ext_sha = require_bindings
        if (
            data.get("protocol_version") != ACT2_CACHE_PROTOCOL_VERSION
            or data.get("source_state_sha256") != exp_st_sha
            or data.get("rules_sha256") != exp_r_sha
            or data.get("extend_py_sha256") != exp_ext_sha
        ):
            return False, "binding_mismatch"
    if expected_source_canonical_sha256 is not None:
        if data.get("source_state_canonical_sha256") != expected_source_canonical_sha256:
            return False, "source_state_canonical_sha256_mismatch"
    if data.get("stop_on_flat") is not expected_stop_on_flat:
        return False, "stop_on_flat_mismatch"
    if not _is_exact_int(data.get("to")) or data["to"] != expected_to:
        return False, "invalid_to"
    last_day = data.get("last_day")
    flat_stored = data.get("flat")
    cum_work = data.get("cum_building_days")
    prev_cum = data.get("prev_cum_building_days")
    last_bldgs = data.get("last_day_buildings")
    ckpt_max = data.get("max_building_days")
    if not all(_is_exact_int(x) for x in (last_day, flat_stored, cum_work, prev_cum, last_bldgs, ckpt_max)):
        return False, "noninteger_metadata"
    if flat_stored < 0 or cum_work < 0 or prev_cum < 0 or last_bldgs < 0 or ckpt_max <= 0:
        return False, "negative_metadata"
    if prev_cum + last_bldgs != cum_work:
        return False, "work_counter_mismatch"
    if prev_cum >= ckpt_max:
        return False, "cap_already_crossed_before_last_day"
    if expected_max_building_days is not None and prev_cum >= expected_max_building_days:
        return False, "cap_already_crossed_before_expected_max"

    db_ok, db_err = _validate_daily_buildings(
        data.get("daily_buildings"),
        last_day=last_day,
        prev_cum=prev_cum,
        last_bldgs=last_bldgs,
        cum_work=cum_work,
    )
    if not db_ok:
        return False, db_err

    snap = data.get("state_snapshot")
    if not isinstance(snap, Mapping):
        return False, "missing_state_snapshot"
    # Closed-day invariant (`eridu/engine.py:368`): saved checkpoints MUST NOT contain an open `"today"`!
    if "today" in snap:
        return False, "snapshot_day_not_closed"
    if not _is_exact_int(snap.get("day")) or snap["day"] != last_day:
        return False, "snapshot_day_mismatch"
    if not _is_exact_int(snap.get("days")) or snap["days"] != expected_to:
        return False, "snapshot_horizon_mismatch"
    snap_seats = snap.get("seats")
    snap_seed = snap.get("seed")
    snap_switches = snap.get("switches")
    snap_seat_map = snap.get("seat")
    if not (isinstance(snap_seats, list) and snap_seats and all(isinstance(s, str) for s in snap_seats)):
        return False, "snapshot_invalid_seats"
    if not isinstance(snap_seed, str):
        return False, "snapshot_invalid_seed"
    if not isinstance(snap_switches, Mapping):
        return False, "snapshot_invalid_switches"
    if not isinstance(snap_seat_map, Mapping) or set(snap_seat_map.keys()) != set(snap_seats):
        return False, "snapshot_seat_map_mismatch"
    if expected_source_identity is not None:
        exp_seats, exp_seed, exp_switches = expected_source_identity
        if (
            snap_seats != list(exp_seats)
            or snap_seed != str(exp_seed)
            or dict(snap_switches) != dict(exp_switches)
        ):
            return False, "snapshot_source_identity_mismatch"
    snap_bldgs = snap.get("buildings")
    if not isinstance(snap_bldgs, Mapping) or len(snap_bldgs) != last_bldgs:
        return False, "snapshot_buildings_mismatch"

    snap_sha = compute_canonical_state_sha256(snap)
    stored_snap_sha = data.get("state_snapshot_sha256")
    if not isinstance(stored_snap_sha, str) or len(stored_snap_sha) != 64 or stored_snap_sha != snap_sha:
        return False, "state_snapshot_sha256_mismatch"

    ser_ok, ser_err, ser_int, ld = _validate_series_structure(
        data.get("series"),
        expected_d100_score=expected_d100_score,
        expected_to=expected_to,
        require_end_day=last_day,
        strict_generated=True,
    )
    if not ser_ok or ld != last_day:
        return False, ser_err or "series_invalid"

    # Live terminal score parity against saved state_snapshot!
    try:
        live_snap_score = int(E.score(snap))
    except Exception:
        return False, "snapshot_score_error"
    if live_snap_score != ser_int[last_day]:
        return False, "snapshot_score_mismatch"

    recomp_flat, first_stall = _recompute_flat_and_first_stall(ser_int, last_day)
    if flat_stored != recomp_flat:
        return False, "flat_streak_mismatch"

    term = data.get("termination_status")
    if term == "completed_d400":
        if last_day != expected_to:
            return False, "completed_d400_wrong_day"
        if expected_stop_on_flat and first_stall is not None and first_stall < last_day:
            return False, "completed_d400_missed_early_stop"
    elif term == "protocol_early_stop":
        if not expected_stop_on_flat or not (110 <= last_day < expected_to):
            return False, "early_stop_wrong_day"
        if first_stall != last_day or recomp_flat != 10:
            return False, "early_stop_stall_mismatch"
    elif term == "administrative_work_cap":
        if not (100 < last_day < expected_to):
            return False, "work_cap_wrong_day"
        if expected_stop_on_flat and first_stall is not None:
            return False, "work_cap_missed_early_stop"
        if not (prev_cum < ckpt_max <= cum_work):
            return False, "work_cap_crossing_invalid"
        if expected_max_building_days is not None:
            if require_exact_cap and ckpt_max != expected_max_building_days:
                return False, "work_cap_max_mismatch"
            if ckpt_max > expected_max_building_days:
                return False, "work_cap_exceeds_expected_max"
    elif term == "in_progress":
        if not (100 < last_day < expected_to):
            return False, "in_progress_wrong_day"
        if expected_stop_on_flat and first_stall is not None:
            return False, "in_progress_missed_early_stop"
        if cum_work >= ckpt_max:
            return False, "in_progress_exceeded_cap"
    else:
        return False, "unknown_termination_status"

    if require_bindings is not None:
        exp_st_sha, exp_r_sha, _ = require_bindings
        traj_sha = compute_act2_trajectory_sha256(data)
        if data.get("trajectory_sha256") != traj_sha:
            return False, "checkpoint_trajectory_sha256_mismatch"
        if not isinstance(data.get("source_state_canonical_sha256"), str) or len(data["source_state_canonical_sha256"]) != 64:
            return False, "missing_source_state_canonical_sha256"
        if data.get("record_sha256") != compute_act2_checkpoint_record_sha256(data):
            return False, "checkpoint_record_sha256_mismatch"
        pin_ok, pin_err = _check_act2_pin(
            run_name=run_name,
            state_sha=exp_st_sha,
            rules_sha=exp_r_sha,
            stop_on_flat=expected_stop_on_flat,
            expected_max_building_days=ckpt_max,
            term=str(term),
            traj_sha=traj_sha,
            snapshot_sha=snap_sha,
        )
        if not pin_ok:
            return False, pin_err
        if (
            expected_max_building_days is not None
            and expected_max_building_days != ckpt_max
            and (term in ("in_progress", "completed_d400", "protocol_early_stop") or require_exact_cap)
        ):
            pin_ok_exp, pin_err_exp = _check_act2_pin(
                run_name=run_name,
                state_sha=exp_st_sha,
                rules_sha=exp_r_sha,
                stop_on_flat=expected_stop_on_flat,
                expected_max_building_days=expected_max_building_days,
                term=str(term),
                traj_sha=traj_sha,
                snapshot_sha=snap_sha,
            )
            if not pin_ok_exp:
                return False, pin_err_exp

    return True, None


def _verify_retained_checkpoint(
    cached_rec: Mapping[str, Any],
    checkpoints_dir: Path,
    run_name: str,
    *,
    expected_state_sha256: str,
    expected_rules_sha256: str,
    expected_extend_py_sha256: str,
    expected_d100_score: int | None = None,
    expected_max_building_days: int = MAX_BUILDING_DAYS,
    stop_on_flat: bool = True,
    expected_source_identity: tuple[list[str], str, Mapping[str, Any]] | None = None,
    expected_source_canonical_sha256: str | None = None,
) -> bool:
    """Verify live on disk that a retained checkpoint exists, matches its SHA-256, and passes full semantic & pin validation."""
    if cached_rec.get("has_resume_snapshot") is not True:
        return False
    expected_sha = cached_rec.get("checkpoint_sha256")
    if not isinstance(expected_sha, str) or len(expected_sha) != 64:
        return False
    p = _checkpoint_path(checkpoints_dir, run_name, stop_on_flat, expected_max_building_days)
    if not (p.exists() and p.is_file()):
        return False
    if hashlib.sha256(p.read_bytes()).hexdigest() != expected_sha:
        return False
    ckpt = load_checkpoint_if_valid(
        p,
        expected_state_sha256=expected_state_sha256,
        expected_rules_sha256=expected_rules_sha256,
        expected_extend_py_sha256=expected_extend_py_sha256,
        expected_stop_on_flat=stop_on_flat,
        expected_to=400,
        expected_d100_score=expected_d100_score,
        expected_max_building_days=expected_max_building_days,
        expected_source_identity=expected_source_identity,
        expected_source_canonical_sha256=expected_source_canonical_sha256,
        run_name=run_name,
        require_exact_cap=True,
    )
    if ckpt is None:
        return False
    # Verify exact parity between the retained checkpoint and its cache summary record!
    if (
        ckpt.get("last_day") != cached_rec.get("last_day")
        or ckpt.get("flat") != cached_rec.get("flat")
        or ckpt.get("cum_building_days") != cached_rec.get("cum_building_days")
        or ckpt.get("prev_cum_building_days") != cached_rec.get("prev_cum_building_days")
        or ckpt.get("last_day_buildings") != cached_rec.get("last_day_buildings")
        or ckpt.get("daily_buildings") != cached_rec.get("daily_buildings")
        or ckpt.get("max_building_days") != cached_rec.get("max_building_days")
        or ckpt.get("termination_status") != cached_rec.get("termination_status")
        or ckpt.get("series") != cached_rec.get("series")
    ):
        return False
    return True


def load_checkpoint_if_valid(
    ckpt_path: Path,
    *,
    expected_state_sha256: str,
    expected_rules_sha256: str,
    expected_extend_py_sha256: str,
    expected_stop_on_flat: bool,
    expected_to: int = 400,
    expected_d100_score: int | None = None,
    expected_max_building_days: int | None = None,
    expected_source_identity: tuple[list[str], str, Mapping[str, Any]] | None = None,
    expected_source_canonical_sha256: str | None = None,
    run_name: str | None = None,
    require_exact_cap: bool = False,
) -> dict[str, Any] | None:
    """Load an on-disk gzipped checkpoint strictly if every cryptographic, pin, protocol, series & state invariant matches."""
    if not ckpt_path.exists():
        return None
    try:
        with gzip.open(ckpt_path, "rb") as gz:
            data = _loads_strict_no_duplicate_keys(gz.read().decode("utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    ok, _ = _validate_checkpoint_semantics(
        data,
        expected_stop_on_flat=expected_stop_on_flat,
        expected_to=expected_to,
        expected_d100_score=expected_d100_score,
        expected_max_building_days=expected_max_building_days,
        require_bindings=(expected_state_sha256, expected_rules_sha256, expected_extend_py_sha256),
        expected_source_identity=expected_source_identity,
        expected_source_canonical_sha256=expected_source_canonical_sha256,
        run_name=run_name,
        require_exact_cap=require_exact_cap,
    )
    return data if ok else None


def _safe_js_round_3dp(x: float | None) -> float | None:
    """Guarded JS `Math.round(x * 1000) / 1000` returning None on non-finite or overflowed intermediates (Sol R9 P1-1)."""
    if not is_finite_number(x):
        return None
    fv = float(x)
    scaled = fv * 1000.0
    if not math.isfinite(scaled):
        return None
    return js_round_3dp(fv)


def _js_own_property_order(items: Sequence[tuple[Any, Any]]) -> list[tuple[Any, Any]]:
    """Match ECMAScript `OrdinaryOwnPropertyKeys`: array-index keys (0..2^32-2) ascending first, then insertion order."""
    arr_idx: list[tuple[int, Any, Any]] = []
    other: list[tuple[Any, Any]] = []
    for k, v in items:
        ks = str(k)
        if ks.isascii() and ks.isdigit() and (ks == "0" or not ks.startswith("0")) and len(ks) <= 10:
            n = int(ks)
            if 0 <= n < 0xFFFFFFFF:
                arr_idx.append((n, k, v))
                continue
        other.append((k, v))
    arr_idx.sort(key=lambda t: t[0])
    return [(k, v) for _, k, v in arr_idx] + other


ACT2_ACCEL_THRESHOLD = 1.5
ACT2_LINEAR_THRESHOLD = 0.9
ACT2_SYM_ACCEL_THRESHOLD = 1.25
ACT2_SYM_LINEAR_THRESHOLD = 0.80


def classify_completed_d400_from_rounded_ratio(accel_ratio: float) -> tuple[str, str]:
    """Shared threshold classifier for completed D400 positive-ratio trajectories (Opus R21 P1-8)."""
    regime = "accelerating" if accel_ratio > ACT2_ACCEL_THRESHOLD else (
        "linear" if accel_ratio >= ACT2_LINEAR_THRESHOLD else "decelerating"
    )
    symmetric_regime = "accelerating" if accel_ratio > ACT2_SYM_ACCEL_THRESHOLD else (
        "linear" if accel_ratio >= ACT2_SYM_LINEAR_THRESHOLD else "decelerating"
    )
    return regime, symmetric_regime


def derive_completed_d400_metrics(
    early_mean_gain: Any,
    late_mean_gain: Any,
) -> tuple[float | None, float | None, str, str]:
    """Shared deterministic derivation of `(accel_ratio, log_accel, regime, symmetric_regime_080_125)` from
    `(early_mean_gain, late_mean_gain)` used identically by BOTH producer (`classify_afterlife_viewer_parity`)
    and verifier (`cli._validate_results_payload_consistency`) to guarantee zero rounding-tie drift (Sol/Opus R22 P1-1)."""
    if (
        not is_finite_number(early_mean_gain)
        or not is_finite_number(late_mean_gain)
        or float(early_mean_gain) <= 0.0
    ):
        return None, None, "undefined", "undefined"
    emg = float(early_mean_gain)
    lmg = float(late_mean_gain)
    if lmg <= 0.0:
        # Negative ratio: JS Math.round rounds toward +inf on halves (guarded against finite overflow!)
        raw_neg = safe_ratio(lmg, emg)
        return _safe_js_round_3dp(raw_neg), None, "reversal", "reversal"
    raw_ratio = safe_ratio(lmg, emg)
    accel_ratio = _safe_js_round_3dp(raw_ratio)
    if raw_ratio is None or accel_ratio is None:
        return None, None, "undefined", "undefined"
    # Compute log_accel via log(late) - log(early) so finite positive underflow
    # (where late / early underflows to 0.0) matches Node's decelerating/0.0 without ValueError (Sol R10 P1-1)!
    lr = math.log(lmg) - math.log(emg)
    log_accel = lr if math.isfinite(lr) else None
    regime, symmetric_regime = classify_completed_d400_from_rounded_ratio(accel_ratio)
    return accel_ratio, log_accel, regime, symmetric_regime


def classify_afterlife_viewer_parity(
    payload: Mapping[str, Any],
    *,
    expected_d100_score: int | None = None,
    expected_target_day: int | None = 400,
) -> dict[str, Any]:
    """Python mirror of `viewer/src/prototype/brand.ts:196-400` (`classifyAfterlifeSeries` & `multToEnd`).

    Shared validated input domain: distinct canonical integer day keys and finite scores within
    IEEE-754 binary64 safe-integer precision (`|score| <= 2^53 - 1`) and non-overflowing arithmetic
    range (all 140 observed corpus trajectories match Node/TS field-for-field; `OrdinaryOwnPropertyKeys`
    ordering and finite-overflow guards keep degenerate fixtures well-defined without raising
    `ValueError`, while scientific endpoints in `compute_c4_act2` preserve arbitrary exact Python
    integers directly from the validated raw integer series).
    Uses JS `Math.round` (`js_round_int`) consistently on all mirrored fields (`to`, scores, targets),
    and explicitly separates `declared_target_present` so missing `to` is NEVER silently treated as `to == 400`.
    """
    raw_series = payload.get("series") if isinstance(payload, Mapping) else None
    if not isinstance(raw_series, Mapping):
        return {
            "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
            "malformed_reason": "invalid_payload", "declared_target_present": False,
            "declared_target_day": None, "declared_target_is_400": False,
            "last_day": 100, "d100_score": None, "d399_score": None, "d400_score": None,
            "last_score": None, "stall_verified": False, "first_stall_day": None,
            "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
            "log_accel": None, "d110_score": None, "mult_to_end": None,
        }

    entries: list[tuple[int, float]] = []
    for k, v in _js_own_property_order(list(raw_series.items())):
        ks = _js_trim(str(k))
        d = _parse_ascii_uint_str(ks)
        if d is None:
            return {
                "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                "malformed_reason": "invalid_day_key", "declared_target_present": False,
                "declared_target_day": None, "declared_target_is_400": False,
                "last_day": 100, "d100_score": None, "d399_score": None, "d400_score": None,
                "last_score": None, "stall_verified": False, "first_stall_day": None,
                "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                "log_accel": None, "d110_score": None, "mult_to_end": None,
            }
        if not is_finite_number(v):
            return {
                "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                "malformed_reason": "nonfinite_score", "declared_target_present": False,
                "declared_target_day": None, "declared_target_is_400": False,
                "last_day": 100, "d100_score": None, "d399_score": None, "d400_score": None,
                "last_score": None, "stall_verified": False, "first_stall_day": None,
                "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                "log_accel": None, "d110_score": None, "mult_to_end": None,
            }
        if d < 0:
            return {
                "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                "malformed_reason": "negative_day", "declared_target_present": False,
                "declared_target_day": None, "declared_target_is_400": False,
                "last_day": 100, "d100_score": None, "d399_score": None, "d400_score": None,
                "last_score": None, "stall_verified": False, "first_stall_day": None,
                "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                "log_accel": None, "d110_score": None, "mult_to_end": None,
            }
        entries.append((d, float(v)))

    if len(entries) < 2:
        return {
            "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
            "malformed_reason": "too_few_points", "declared_target_present": False,
            "declared_target_day": None, "declared_target_is_400": False,
            "last_day": 100, "d100_score": None, "d399_score": None, "d400_score": None,
            "last_score": None, "stall_verified": False, "first_stall_day": None,
            "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
            "log_accel": None, "d110_score": None, "mult_to_end": None,
        }
    entries.sort(key=lambda t: t[0])
    by_day = dict(entries)
    if 100 not in by_day:
        return {
            "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
            "malformed_reason": "missing_day_100", "declared_target_present": False,
            "declared_target_day": None, "declared_target_is_400": False,
            "last_day": entries[-1][0], "d100_score": None, "d399_score": None, "d400_score": None,
            "last_score": None, "stall_verified": False, "first_stall_day": None,
            "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
            "log_accel": None, "d110_score": None, "mult_to_end": None,
        }

    raw_to = payload.get("to")
    declared_target_present = is_finite_number(raw_to)
    declared_target_day: int | None = js_round_int(float(raw_to)) if declared_target_present else None
    declared_target_exact_400 = bool(declared_target_present and float(raw_to) == 400.0)
    effective_declared_target = declared_target_day if declared_target_day is not None else 400
    normalized_expected_target: int | None = (
        js_round_int(float(expected_target_day))
        if (expected_target_day is not None and is_finite_number(expected_target_day) and float(expected_target_day) > 100.0)
        else None
    )
    target_day = normalized_expected_target if normalized_expected_target is not None else effective_declared_target
    start_day = 100
    last_day = entries[-1][0]
    if last_day <= start_day:
        return {
            "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
            "malformed_reason": "no_post_d100_days", "declared_target_present": declared_target_present,
            "declared_target_day": declared_target_day,
            "declared_target_is_400": declared_target_exact_400,
            "last_day": last_day, "d100_score": js_round_int(by_day[100]),
            "d399_score": None, "d400_score": None, "last_score": js_round_int(entries[-1][1]),
            "stall_verified": False, "first_stall_day": None,
            "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
            "log_accel": None, "d110_score": None, "mult_to_end": None,
        }

    last_score = js_round_int(entries[-1][1])
    exceeds_target = (last_day > target_day) or (last_day > effective_declared_target)
    ended_early = last_day < target_day

    calendar_contiguous = (entries[0][0] == 100) and all(
        entries[i][0] == entries[i - 1][0] + 1 for i in range(1, len(entries))
    )
    contiguous = calendar_contiguous and (not exceeds_target)

    d100_raw = by_day[100]
    d100_score = js_round_int(d100_raw)
    d100_mismatch = (
        expected_d100_score is not None
        and is_finite_number(expected_d100_score)
        and expected_d100_score > 0
        and abs(d100_raw - float(expected_d100_score)) > 1.0
    )

    # First-trigger adjacent 10-day <0.1%/day stall verification (`tools/machine_only.py:51-53`)
    flat_streak = 0
    first_stall_day: int | None = None
    for i in range(1, len(entries)):
        prev_day, prev_val = entries[i - 1]
        cur_day, cur_val = entries[i]
        if cur_day != prev_day + 1:
            flat_streak = 0
            continue
        flat_streak = (flat_streak + 1) if (prev_val > 0.0 and cur_val < prev_val * 1.001) else 0
        if flat_streak >= 10 and first_stall_day is None:
            first_stall_day = cur_day

    continued_past_stop = (first_stall_day is not None) and (first_stall_day < last_day)
    stall_verified = (
        contiguous
        and (not exceeds_target)
        and (not d100_mismatch)
        and (not continued_past_stop)
        and ended_early
        and (first_stall_day == last_day)
    )
    # Early reversal = net decline over terminal 10-day window (`brand.ts:282-285`)
    terminal_declining = (
        stall_verified
        and len(entries) >= 11
        and entries[-1][1] < entries[-11][1]
    )
    truncated_before_protocol = (
        normalized_expected_target is not None
        and last_day < normalized_expected_target
        and (not stall_verified)
    )

    expected_pre_end_day = (target_day - 1) if (last_day == target_day) else last_day
    span = max(1, expected_pre_end_day - start_day)
    win = max(1, min(30, 30 if span >= 60 else int(math.floor(span * 0.2))))
    e0_day, e1_day = start_day, start_day + win
    l0_day, l1_day = expected_pre_end_day - win, expected_pre_end_day
    has_exact_anchors = (
        contiguous
        and (not exceeds_target)
        and (not d100_mismatch)
        and (not truncated_before_protocol)
        and (not continued_past_stop)
        and (e0_day in by_day) and (e1_day in by_day)
        and (l0_day in by_day) and (l1_day in by_day)
        and (e1_day > e0_day) and (l1_day > l0_day)
    )

    valid = (
        contiguous
        and (not exceeds_target)
        and (not d100_mismatch)
        and (not truncated_before_protocol)
        and (not continued_past_stop)
        and (ended_early or has_exact_anchors)
    )

    # Exact 6-step malformed precedence (`brand.ts:325-337`)
    malformed_reason: str | None = None
    if d100_mismatch:
        malformed_reason = "d100_baseline_mismatch"
    elif not calendar_contiguous:
        malformed_reason = "non_contiguous_days"
    elif continued_past_stop:
        malformed_reason = "continued_past_protocol_stop"
    elif exceeds_target:
        malformed_reason = "exceeds_target_day"
    elif truncated_before_protocol:
        malformed_reason = "truncated_before_protocol_target"
    elif (not ended_early) and (not has_exact_anchors):
        malformed_reason = "missing_window_anchors"

    early_mean_gain: float | None = 0.0
    late_mean_gain: float | None = 0.0
    accel_ratio: float | None = None
    log_accel: float | None = None
    symmetric_regime: str | None = None

    if not valid:
        regime = "incomplete"
        symmetric_regime = "incomplete"
    elif ended_early:
        if has_exact_anchors:
            ediff = by_day[e1_day] - by_day[e0_day]
            ldiff = by_day[l1_day] - by_day[l0_day]
            early_mean_gain = safe_ratio(ediff, float(e1_day - e0_day)) if math.isfinite(ediff) else None
            late_mean_gain = safe_ratio(ldiff, float(l1_day - l0_day)) if math.isfinite(ldiff) else None
        regime = ("reversal" if terminal_declining else "stalled") if stall_verified else "incomplete"
        symmetric_regime = regime
    else:
        ediff = by_day[e1_day] - by_day[e0_day]
        ldiff = by_day[l1_day] - by_day[l0_day]
        early_mean_gain = safe_ratio(ediff, float(e1_day - e0_day)) if math.isfinite(ediff) else None
        late_mean_gain = safe_ratio(ldiff, float(l1_day - l0_day)) if math.isfinite(ldiff) else None
        accel_ratio, log_accel, regime, symmetric_regime = derive_completed_d400_metrics(
            early_mean_gain, late_mean_gain
        )

    return {
        "valid": valid,
        "regime": regime,
        "symmetric_regime_080_125": symmetric_regime,
        "malformed_reason": malformed_reason,
        "declared_target_present": declared_target_present,
        "declared_target_day": declared_target_day,
        "declared_target_is_400": declared_target_exact_400,
        "last_day": last_day,
        "d100_score": d100_score,
        "d399_score": js_round_int(by_day[399]) if 399 in by_day else None,
        "d400_score": js_round_int(by_day[400]) if 400 in by_day else None,
        "last_score": last_score,
        "stall_verified": stall_verified,
        "first_stall_day": first_stall_day,
        "early_mean_gain": early_mean_gain,
        "late_mean_gain": late_mean_gain,
        "accel_ratio": accel_ratio,
        "log_accel": log_accel,
        "d110_score": js_round_int(by_day[110]) if 110 in by_day else None,
        "mult_to_end": _safe_js_round_3dp(safe_ratio(last_score, max(1, d100_score))),
    }


def load_end_state_readonly(run_dir: Path) -> dict[str, Any]:
    """Load Day-100 state strictly via `?mode=ro&immutable=1`."""
    state, _, _ = load_end_state_with_bindings(run_dir)
    return state


def _validate_raw_archived_series_schema(
    payload: Mapping[str, Any],
    expected_d100_score: int,
) -> tuple[bool, str | None]:
    """Validate raw archived `machine_only.json` against the strict integer schema BEFORE viewer classification (Sol R10 P0-1)."""
    if not isinstance(payload, Mapping):
        return False, "invalid_archived_json"
    raw_to = payload.get("to")
    if not (_is_exact_int(raw_to) and raw_to == 400):
        return False, "declared_target_not_400"
    raw_series = payload.get("series")
    if not isinstance(raw_series, Mapping) or len(raw_series) < 2:
        return False, "invalid_archived_series"
    for k, v in raw_series.items():
        if not (isinstance(k, str) and k.isascii() and k.isdigit() and (k == "0" or not k.startswith("0"))):
            return False, "noncanonical_archived_day_key"
        if not _is_exact_int(v):
            return False, "noninteger_archived_score"
    if "100" not in raw_series:
        return False, "missing_day_100"
    if raw_series["100"] != expected_d100_score:
        return False, "d100_baseline_mismatch"
    return True, None


def load_live_act1_anchors(run_dir: Path, *, verify_frozen_pin: bool = True) -> dict[str, Any]:
    """Load & authenticate Day-100 state/identity AND unique Day-90 commit strictly read-only after quiescence preflight (Sol R10 P0-1)."""
    db_path = run_dir / "run.sqlite"
    verify_sqlite_file_quiescent(db_path)
    with closing(open_sqlite_immutable(db_path)) as con:
        head_row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if head_row is None:
            raise ValueError(f"{run_dir.name}: missing_head_row")
        day, cfg_s, state_s = head_row
        has_events = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND LOWER(name)='events'"
        ).fetchone() is not None
        if not has_events:
            raise ValueError(f"{run_dir.name}: missing_events_table")
        # Reject any previously extended SQLite journal (case-insensitive SQLite identifier matching; Sol R15 P0-1 / R16 P1-2)!
        has_extensions_tbl = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND LOWER(name)='extensions'"
        ).fetchone() is not None
        if has_extensions_tbl:
            ext_count = int(con.execute("SELECT COUNT(*) FROM extensions").fetchone()[0])
            if ext_count > 0:
                raise ValueError(f"{run_dir.name}: nonempty_extensions_history (rows={ext_count})")
        d90_commit_records: list[Mapping[str, Any]] = []
        for (rec_s,) in con.execute(
            "SELECT record FROM events WHERE round = 90 ORDER BY ordinal DESC"
        ):
            try:
                rec = _loads_strict_no_duplicate_keys(rec_s)
            except ValueError as exc:
                if str(exc).startswith("duplicate_json_key:"):
                    raise ValueError(f"{run_dir.name}: duplicate_json_key_in_d90_event ({exc})") from exc
                raise ValueError(f"{run_dir.name}: invalid_d90_event_json") from exc
            if not isinstance(rec, Mapping):
                continue
            outcome = rec.get("outcome")
            inner = outcome.get("data") if isinstance(outcome, Mapping) else None
            if isinstance(inner, Mapping) and inner.get("type") == "day_committed":
                d90_commit_records.append(inner)
        if len(d90_commit_records) != 1:
            raise ValueError(f"{run_dir.name}: missing_or_ambiguous_d90_commit (found {len(d90_commit_records)})")
        sole_d90 = d90_commit_records[0]
        if not (_is_exact_int(sole_d90.get("day")) and sole_d90["day"] == 90):
            raise ValueError(f"{run_dir.name}: invalid_d90_commit_day")
        sole_d90_data = sole_d90.get("data")
        sc90 = sole_d90_data.get("score") if isinstance(sole_d90_data, Mapping) else None
        if not _is_exact_int(sc90):
            raise ValueError(f"{run_dir.name}: invalid_d90_commit_score")
        score_d90 = int(sc90)
    try:
        state = _loads_strict_no_duplicate_keys(state_s)
        cfg = _loads_strict_no_duplicate_keys(cfg_s)
    except ValueError as exc:
        raise ValueError(f"{run_dir.name}: duplicate_or_invalid_head_json ({exc})") from exc
    if not (isinstance(state, Mapping) and isinstance(cfg, Mapping)):
        raise ValueError(f"{run_dir.name}: invalid_head_json_type")
    # Require exact Day-100 agreement across head.round, state.day, state.days, and config.days (Sol R12 P0-1)!
    if not (
        _is_exact_int(day)
        and day == 100
        and _is_exact_int(state.get("days"))
        and state["days"] == 100
        and _is_exact_int(state.get("day"))
        and state["day"] == 100
        and "today" not in state
    ):
        raise ValueError(
            f"{run_dir.name}: non_d100_or_unfinished_head (round={day!r}, state.day={state.get('day')!r}, state.days={state.get('days')!r})"
        )
    # Unconditional config field presence, exact types & Day-100 agreement across head.round, state, and config (Sol R13 P0-1 / Opus R13 P1-3)!
    if "days" not in cfg or not (_is_exact_int(cfg["days"]) and cfg["days"] == 100):
        raise ValueError(f"{run_dir.name}: non_d100_or_missing_config_days ({cfg.get('days')!r})")
    raw_state_seats = state.get("seats")
    if not isinstance(raw_state_seats, list) or not raw_state_seats or not all(isinstance(s, str) and bool(s) for s in raw_state_seats):
        raise ValueError(f"{run_dir.name}: invalid_head_state_seats")
    if (
        "seats" not in cfg
        or not isinstance(cfg["seats"], list)
        or not all(isinstance(s, str) and bool(s) for s in cfg["seats"])
        or cfg["seats"] != raw_state_seats
    ):
        raise ValueError(f"{run_dir.name}: missing_or_mismatched_config_seats")
    raw_state_seed = state.get("seed")
    if not isinstance(raw_state_seed, str) or not raw_state_seed:
        raise ValueError(f"{run_dir.name}: invalid_head_state_seed")
    if "seed" not in cfg or not isinstance(cfg["seed"], str) or cfg["seed"] != raw_state_seed:
        raise ValueError(f"{run_dir.name}: missing_or_mismatched_config_seed")
    models_map = cfg.get("models")
    if (
        not isinstance(models_map, Mapping)
        or set(models_map.keys()) != set(raw_state_seats)
        or not all(isinstance(v, str) and bool(v) for v in models_map.values())
    ):
        raise ValueError(f"{run_dir.name}: missing_or_mismatched_config_models")
    state_sha = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
    rules_sha = cfg.get("rules_sha256")
    if not _is_hex64(rules_sha):
        raise ValueError(f"{run_dir.name}: missing_or_invalid_config_rules_sha256")
    if state.get("extensions") not in (None, []):
        raise ValueError(f"{run_dir.name}: nonempty_extensions_history")
    state_switches = state.get("switches")
    cfg_switches = cfg.get("switches")
    if not isinstance(state_switches, Mapping):
        raise ValueError(f"{run_dir.name}: invalid_head_state_switches")
    if not isinstance(cfg_switches, Mapping) or not _switches_equal_strict(cfg_switches, state_switches):
        raise ValueError(f"{run_dir.name}: missing_or_mismatched_config_switches")
    if "traders" in cfg and (type(cfg["traders"]) is not type(state_switches.get("traders")) or cfg["traders"] != state_switches.get("traders")):
        raise ValueError(f"{run_dir.name}: missing_or_mismatched_config_switches")
    if rules_sha in HISTORICAL_EQUIVALENT_N3_RULES_SHA256:
        if not _switches_equal_strict(state_switches, CANONICAL_SWITCHES):
            raise ValueError(f"{run_dir.name}: rules_switches_protocol_mismatch")
    else:
        if RN.fingerprint(state_switches) != rules_sha:
            raise ValueError(f"{run_dir.name}: rules_switches_protocol_mismatch")
    rules_cohort = rules_sha[:12]
    seats = list(raw_state_seats)
    models_set = sorted(set(models_map.values()))
    is_homogeneous_model = (len(models_set) == 1)
    live_model = models_set[0] if is_homogeneous_model else None
    score_d100 = int(E.score(state))
    wealth_d100 = int(E.wealth(state))
    n_seats = len(seats)
    seed_s = str(state.get("seed", ""))
    n_bldgs = len(state.get("buildings") or {})
    if verify_frozen_pin and run_dir.name in TRUSTED_ACT1_ANCHORS_BY_RUN:
        expected_tuple = TRUSTED_ACT1_ANCHORS_BY_RUN[run_dir.name]
        observed_tuple = (
            state_sha, rules_sha, rules_cohort, live_model, n_seats,
            seed_s, score_d100, wealth_d100, score_d90, n_bldgs,
        )
        if observed_tuple != expected_tuple:
            raise ValueError(f"{run_dir.name}: frozen_act1_anchor_pin_mismatch")
    return {
        "state": state,
        "state_sha": state_sha,
        "rules_sha": rules_sha,
        "rules_cohort": rules_cohort,
        "score_d100": score_d100,
        "wealth_d100": wealth_d100,
        "score_d90": score_d90,
        "n": n_seats,
        "seed": seed_s,
        "model": live_model,
        "models_set": models_set,
        "is_homogeneous_model": is_homogeneous_model,
        "n_buildings_d100": n_bldgs,
        "src_ident": _extract_source_identity(state),
        "src_canon_sha": compute_canonical_state_sha256(state),
        "has_events_table": True,
    }


def load_end_state_with_bindings(run_dir: Path) -> tuple[dict[str, Any], str, str]:
    """Load Day-100 state + exact raw `state_s` SHA-256 + `rules_sha256` strictly read-only."""
    anc = load_live_act1_anchors(run_dir)
    return anc["state"], anc["state_sha"], anc["rules_sha"]


def simulate_act2_in_memory(
    state: dict[str, Any],
    *,
    to_days: int = 400,
    stop_on_flat: bool = True,
    max_building_days: int = MAX_BUILDING_DAYS,
    resume_checkpoint: Mapping[str, Any] | None = None,
    on_day_complete=None,
) -> dict[str, Any]:
    """Pure in-memory Act II simulator with deterministic work cap and natural-termination precedence.

    - Mirrors `tools/machine_only.py:40-54` identically when `stop_on_flat=True`.
    - Exact cap precedence (Sol P0.4): after completing day `d` and recording `series[d]`:
        1. If `d == to_days`: stop -> `termination_status = "completed_d400"`
        2. Else if `stop_on_flat` and `flat >= 10`: stop -> `termination_status = "protocol_early_stop"`
        3. Else if `cum_building_days >= max_building_days`: stop -> `termination_status = "administrative_work_cap"`
    - Supports exact bit-identical checkpoint/resume via `resume_checkpoint`!
    """
    src_ident = _extract_source_identity(state)
    src_canon_sha = compute_canonical_state_sha256(state)
    if resume_checkpoint is not None:
        ck_ok, ck_err = _validate_checkpoint_semantics(
            resume_checkpoint,
            expected_stop_on_flat=stop_on_flat,
            expected_to=to_days,
            expected_d100_score=int(E.score(state)),
            expected_max_building_days=max_building_days,
            expected_source_identity=src_ident,
            expected_source_canonical_sha256=src_canon_sha,
        )
        if not ck_ok:
            raise ValueError(f"Invalid resume_checkpoint: {ck_err}")
        st = json.loads(json.dumps(resume_checkpoint["state_snapshot"]))
        series: dict[str, int] = {str(k): int(v) for k, v in resume_checkpoint["series"].items()}
        flat = int(resume_checkpoint["flat"])
        cum_work = int(resume_checkpoint["cum_building_days"])
        prev_cum_work = int(resume_checkpoint["prev_cum_building_days"])
        last_day_buildings = int(resume_checkpoint["last_day_buildings"])
        daily_buildings: list[int] = [int(x) for x in resume_checkpoint["daily_buildings"]]
        termination = resume_checkpoint.get("termination_status")
    else:
        st = json.loads(json.dumps(state))
        if to_days <= st["days"]:
            raise ValueError(f"State already has {st['days']} days >= {to_days}")
        X.apply(st, {"to_days": to_days, "at_day": st["day"], "traders": X.extra_traders(st, 1, to_days)})
        series = {str(st["day"]): E.score(st)}
        flat = 0
        cum_work = 0
        prev_cum_work = 0
        last_day_buildings = len(st.get("buildings") or {})
        daily_buildings = []
        termination = None

    if termination in ("completed_d400", "protocol_early_stop"):
        return {
            "to": to_days,
            "stop_on_flat": stop_on_flat,
            "series": series,
            "flat": flat,
            "cum_building_days": cum_work,
            "prev_cum_building_days": prev_cum_work,
            "last_day_buildings": last_day_buildings,
            "daily_buildings": list(daily_buildings),
            "max_building_days": max_building_days,
            "termination_status": termination,
            "last_day": int(st["day"]),
            "source_state_canonical_sha256": src_canon_sha,
            "state_snapshot_sha256": compute_canonical_state_sha256(st),
            "state_snapshot": st,
        }
    # Same-cap idempotency (Sol P0-2 / Opus P1-1): if a resumed checkpoint has ALREADY reached
    # or exceeded `max_building_days`, return it unchanged as `administrative_work_cap` — NEVER
    # advance an extra day beyond the frozen work cap!
    if resume_checkpoint is not None and cum_work >= max_building_days:
        return {
            "to": to_days,
            "stop_on_flat": stop_on_flat,
            "series": series,
            "flat": flat,
            "cum_building_days": cum_work,
            "prev_cum_building_days": prev_cum_work,
            "last_day_buildings": last_day_buildings,
            "daily_buildings": list(daily_buildings),
            "max_building_days": max_building_days,
            "termination_status": "administrative_work_cap",
            "last_day": int(st["day"]),
            "source_state_canonical_sha256": src_canon_sha,
            "state_snapshot_sha256": compute_canonical_state_sha256(st),
            "state_snapshot": st,
        }
    termination = None  # strictly cum_work < max_building_days -> safe to continue!

    while st["day"] < to_days:
        opened = E.open_day(st)
        st, _ = E.resolve_day(opened, {seat: {} for seat in opened["today"]["awake"]})
        d = int(st["day"])
        prev = series[str(d - 1)]
        cur_score = E.score(st)
        series[str(d)] = cur_score
        flat = (flat + 1) if _is_stall_day(prev, cur_score) else 0
        prev_cum_work = cum_work
        last_day_buildings = len(st.get("buildings") or {})
        daily_buildings.append(last_day_buildings)
        cum_work = prev_cum_work + last_day_buildings

        # Exact natural-termination precedence BEFORE administrative work cap!
        if d >= to_days:
            termination = "completed_d400"
        elif stop_on_flat and flat >= 10:
            termination = "protocol_early_stop"
        elif cum_work >= max_building_days:
            termination = "administrative_work_cap"

        if on_day_complete is not None:
            on_day_complete({
                "to": to_days,
                "stop_on_flat": stop_on_flat,
                "series": series,
                "flat": flat,
                "cum_building_days": cum_work,
                "prev_cum_building_days": prev_cum_work,
                "last_day_buildings": last_day_buildings,
                "daily_buildings": list(daily_buildings),
                "max_building_days": max_building_days,
                "termination_status": termination or "in_progress",
                "last_day": d,
                "source_state_canonical_sha256": src_canon_sha,
                "state_snapshot_sha256": compute_canonical_state_sha256(st),
                "state_snapshot": st,
            })

        if termination is not None:
            break

    return {
        "to": to_days,
        "stop_on_flat": stop_on_flat,
        "series": series,
        "flat": flat,
        "cum_building_days": cum_work,
        "prev_cum_building_days": prev_cum_work,
        "last_day_buildings": last_day_buildings,
        "daily_buildings": list(daily_buildings),
        "max_building_days": max_building_days,
        "termination_status": termination or "completed_d400",
        "last_day": int(st["day"]),
        "source_state_canonical_sha256": src_canon_sha,
        "state_snapshot_sha256": compute_canonical_state_sha256(st),
        "state_snapshot": st,
    }


def _load_json_cache(path: Path, *, max_building_days: int = MAX_BUILDING_DAYS) -> dict[str, Any]:
    """Load cap-isolated Act II cache records, supporting multi-cap `runs_by_cap` while preserving legacy top-level `runs` (Sol R15 P1-1)."""
    if not path.exists():
        return {"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": max_building_days, "runs": {}}
    raw = _loads_strict_no_duplicate_keys(path.read_text(encoding="utf-8"))
    if not isinstance(raw, Mapping):
        return {"protocol_version": ACT2_CACHE_PROTOCOL_VERSION, "max_building_days": max_building_days, "runs": {}}
    cap_key = str(int(max_building_days))
    rbc = raw.get("runs_by_cap")
    if isinstance(rbc, Mapping) and isinstance(rbc.get(cap_key), Mapping):
        selected = dict(rbc[cap_key])
    elif raw.get("max_building_days") == max_building_days and isinstance(raw.get("runs"), Mapping):
        selected = dict(raw["runs"])
    elif isinstance(raw.get("runs"), Mapping):
        # Allow reading naturally-terminated records from another cap if valid, without discarding other caps on save!
        selected = dict(raw["runs"])
    else:
        selected = {}
    return {
        "protocol_version": raw.get("protocol_version", ACT2_CACHE_PROTOCOL_VERSION),
        "max_building_days": max_building_days,
        "runs": selected,
    }


def _save_json_cache(
    path: Path,
    data: Mapping[str, Any],
    *,
    max_building_days: int = MAX_BUILDING_DAYS,
    updated_keys: set[str] | None = None,
) -> None:
    """Serialize cap-isolated delta read-merge-write of Act II JSON caches under cross-process lock (Sol R15 P1-1 / Opus R15 P1-5)."""
    lock_path = path.parent / f".{path.name}.lock"
    cap_key = str(int(max_building_days))
    canon_key = str(int(MAX_BUILDING_DAYS))
    with acquire_file_lock(lock_path):
        runs_by_cap: dict[str, dict[str, Any]] = {}
        if path.exists():
            try:
                existing = _loads_strict_no_duplicate_keys(path.read_text(encoding="utf-8"))
                if isinstance(existing, Mapping) and existing.get("protocol_version") == ACT2_CACHE_PROTOCOL_VERSION:
                    if isinstance(existing.get("runs_by_cap"), Mapping):
                        for ck, cruns in existing["runs_by_cap"].items():
                            if isinstance(ck, str) and isinstance(cruns, Mapping):
                                runs_by_cap[ck] = dict(cruns)
                    if isinstance(existing.get("runs"), Mapping) and _is_exact_int(existing.get("max_building_days")):
                        ex_ck = str(int(existing["max_building_days"]))
                        bucket = runs_by_cap.setdefault(ex_ck, {})
                        for ek, ev in existing["runs"].items():
                            bucket.setdefault(ek, ev)
            except Exception as exc:
                print(f"[act2] warning: ignoring unparsable cache {path}: {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
        target_bucket = runs_by_cap.setdefault(cap_key, {})
        src_runs = data.get("runs") or {}
        keys_to_write = updated_keys if updated_keys is not None else set(src_runs.keys())
        for k in keys_to_write:
            if k in src_runs:
                rec = src_runs[k]
                target_bucket[k] = {rk: rv for rk, rv in rec.items() if rk != "state_snapshot"}
        # Keep canonical `runs` at top-level when present so canonical readers & alternate-cap deltas NEVER clobber each other!
        if canon_key in runs_by_cap and runs_by_cap[canon_key]:
            top_cap = MAX_BUILDING_DAYS
            top_runs = runs_by_cap[canon_key]
        else:
            top_cap = int(max_building_days)
            top_runs = target_bucket
        sorted_rbc = {ck: dict(sorted(cruns.items())) for ck, cruns in sorted(runs_by_cap.items()) if cruns}
        payload = json.dumps(
            {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "max_building_days": top_cap,
                "runs": dict(sorted(top_runs.items())),
                "runs_by_cap": sorted_rbc,
            },
            separators=(",", ":"),
        )
        atomic_write_text(path, payload)


def _cache_entry_valid(
    cached: Mapping[str, Any] | None,
    *,
    expected_max_building_days: int,
    expected_state_sha256: str,
    expected_rules_sha256: str,
    expected_extend_py_sha256: str,
    expected_stop_on_flat: bool,
    expected_to: int = 400,
    expected_d100_score: int | None = None,
    run_name: str | None = None,
) -> bool:
    """Strictly validate a generated backfill or no-stop cache entry against state, engine, types, pins & cap-crossing."""
    if not isinstance(cached, Mapping):
        return False
    if cached.get("protocol_version") != ACT2_CACHE_PROTOCOL_VERSION:
        return False
    if cached.get("source_state_sha256") != expected_state_sha256:
        return False
    if cached.get("rules_sha256") != expected_rules_sha256:
        return False
    if cached.get("extend_py_sha256") != expected_extend_py_sha256:
        return False
    if cached.get("stop_on_flat") is not expected_stop_on_flat:
        return False
    if not _is_exact_int(cached.get("to")) or cached["to"] != expected_to:
        return False
    term = cached.get("termination_status")
    if term not in ("completed_d400", "protocol_early_stop", "administrative_work_cap"):
        return False
    if term == "protocol_early_stop" and not expected_stop_on_flat:
        return False
    cached_last_day = cached.get("last_day")
    cached_cum = cached.get("cum_building_days")
    cached_prev_cum = cached.get("prev_cum_building_days")
    cached_last_bldgs = cached.get("last_day_buildings")
    cached_max = cached.get("max_building_days")
    cached_flat = cached.get("flat")
    if not all(
        _is_exact_int(x)
        for x in (cached_last_day, cached_cum, cached_prev_cum, cached_last_bldgs, cached_max, cached_flat)
    ):
        return False
    if (
        cached_cum < 0
        or cached_prev_cum < 0
        or cached_last_bldgs < 0
        or cached_max <= 0
        or cached_flat < 0
    ):
        return False
    if cached_prev_cum + cached_last_bldgs != cached_cum:
        return False
    # First-crossing invariant: the run MUST have been strictly below BOTH its recorded cap and expected cap before last_day!
    if cached_prev_cum >= cached_max or cached_prev_cum >= expected_max_building_days:
        return False

    db_ok, _ = _validate_daily_buildings(
        cached.get("daily_buildings"),
        last_day=cached_last_day,
        prev_cum=cached_prev_cum,
        last_bldgs=cached_last_bldgs,
        cum_work=cached_cum,
    )
    if not db_ok:
        return False

    ser_ok, _, ser_int, ld = _validate_series_structure(
        cached.get("series"),
        expected_d100_score=expected_d100_score,
        expected_to=expected_to,
        require_end_day=cached_last_day,
        disallow_stall_before_end=(expected_stop_on_flat and term == "administrative_work_cap"),
        strict_generated=True,
    )
    if not ser_ok or ld != cached_last_day:
        return False
    recomp_flat, first_stall = _recompute_flat_and_first_stall(ser_int, ld)
    if cached_flat != recomp_flat:
        return False

    # Self-consistency digest & mandatory code-pinned cryptographic trajectory manifest (Sol R6 P0-1/P0-2)!
    rec_sha = cached.get("record_sha256")
    if not isinstance(rec_sha, str) or len(rec_sha) != 64:
        return False
    if rec_sha != compute_act2_record_sha256(cached):
        return False
    traj_sha = compute_act2_trajectory_sha256(cached)
    pin_ok, _ = _check_act2_pin(
        run_name=run_name,
        state_sha=expected_state_sha256,
        rules_sha=expected_rules_sha256,
        stop_on_flat=expected_stop_on_flat,
        expected_max_building_days=expected_max_building_days,
        term=str(term),
        traj_sha=traj_sha,
    )
    if not pin_ok:
        return False

    if term == "completed_d400":
        if ld != expected_to:
            return False
        if expected_stop_on_flat and first_stall is not None and first_stall < ld:
            return False
    elif term == "protocol_early_stop":
        if not (110 <= ld < expected_to) or first_stall != ld or recomp_flat != 10:
            return False
    elif term == "administrative_work_cap":
        if not (100 < ld < expected_to):
            return False
        if cached_max != expected_max_building_days:
            return False
        if not (cached_prev_cum < expected_max_building_days <= cached_cum):
            return False
        return True

    # Natural completions (`completed_d400` / `protocol_early_stop`): valid whenever cap was not crossed before `last_day`
    if cached_max == expected_max_building_days:
        return True
    if cached_prev_cum < expected_max_building_days:
        return True
    return False


def _act2_sim_worker(args: tuple[str, bool, int, str, str]) -> tuple[str, int, float, dict[str, Any]]:
    rdir_str, stop_on_flat, max_building_days, ckpt_dir_str, extend_sha = args
    rdir = Path(rdir_str)
    ckpt_dir = Path(ckpt_dir_str)
    t0 = time.perf_counter()
    st100, state_sha, rules_sha = load_end_state_with_bindings(rdir)
    n_seats_live = len(st100.get("seats") or [])
    if not _live_engine_matches_verified_rules(
        rules_sha,
        n_seats=n_seats_live,
        state_switches=st100.get("switches"),
    ):
        raise RuntimeError(
            f"Refusing Act II simulation for {rdir.name}: live engine/extend.py fingerprint, switches, or historical cohort N={n_seats_live} for rules {rules_sha[:12]} is not verified"
        )
    src_ident = _extract_source_identity(st100)
    src_canon_sha = compute_canonical_state_sha256(st100)
    d100_score_live = int(E.score(st100))
    b_init = len(st100.get("buildings") or {})
    ckpt_path = _checkpoint_path(ckpt_dir, rdir.name, stop_on_flat, max_building_days)
    mode_tag = "stop" if stop_on_flat else "nostop"
    ckpt_lock_path = ckpt_dir / (
        f".{rdir.name}.{mode_tag}.ckpt.lock"
        if max_building_days == MAX_BUILDING_DAYS
        else f".{rdir.name}.{mode_tag}.cap{int(max_building_days)}.ckpt.lock"
    )

    # Serialize the ENTIRE per-run/mode/cap checkpoint lifecycle (load -> simulate -> save -> verify -> retry/unlink)
    # across concurrent processes (Sol R13/R14 P1-4/P1-1) and NEVER resume from an unpinned checkpoint (Sol R13 P0-1)!
    with acquire_file_lock(ckpt_lock_path):
        existing_ckpt: dict[str, Any] | None = None
        resume_candidates = [ckpt_path]
        if max_building_days > MAX_BUILDING_DAYS:
            canon_ckpt = _checkpoint_path(ckpt_dir, rdir.name, stop_on_flat, MAX_BUILDING_DAYS)
            if canon_ckpt != ckpt_path:
                resume_candidates.append(canon_ckpt)
        for cand_path in resume_candidates:
            if not cand_path.exists():
                continue
            cand_ckpt = load_checkpoint_if_valid(
                cand_path,
                expected_state_sha256=state_sha,
                expected_rules_sha256=rules_sha,
                expected_extend_py_sha256=extend_sha,
                expected_stop_on_flat=stop_on_flat,
                expected_to=400,
                expected_d100_score=d100_score_live,
                expected_max_building_days=max_building_days,
                expected_source_identity=src_ident,
                expected_source_canonical_sha256=src_canon_sha,
                run_name=rdir.name,
            )
            if cand_ckpt is not None and cand_ckpt.get("termination_status") == "administrative_work_cap":
                cand_cap = cand_ckpt.get("max_building_days")
                pinned_snap = (
                    TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256.get((state_sha, stop_on_flat, int(cand_cap)))
                    if _is_exact_int(cand_cap)
                    else None
                )
                pinned_traj = (
                    TRUSTED_ACT2_TRAJECTORY_BY_CAP.get((state_sha, stop_on_flat, int(cand_cap)))
                    if _is_exact_int(cand_cap)
                    else None
                )
                # ONLY resume checkpoints whose D100->cap history & state snapshot explicitly match code pins (Sol R13 P0-1)!
                if (
                    _is_exact_int(cand_cap)
                    and cand_cap <= max_building_days
                    and pinned_snap is not None
                    and pinned_traj is not None
                    and cand_ckpt.get("state_snapshot_sha256") == pinned_snap
                    and cand_ckpt.get("trajectory_sha256") == pinned_traj
                ):
                    if cand_ckpt["cum_building_days"] < max_building_days or cand_cap == max_building_days:
                        existing_ckpt = cand_ckpt
                        break

        last_ckpt_sha: dict[str, str | None] = {"sha": None}

        def _on_day(chk: Mapping[str, Any]) -> None:
            bound_chk = {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": state_sha,
                "rules_sha256": rules_sha,
                "extend_py_sha256": extend_sha,
                **chk,
            }
            bound_chk["trajectory_sha256"] = compute_act2_trajectory_sha256(bound_chk)
            bound_chk["record_sha256"] = compute_act2_checkpoint_record_sha256(bound_chk)
            # Persist atomic on-disk checkpoint after EVERY completed day (Spec §6.1)!
            last_ckpt_sha["sha"] = save_checkpoint_atomic(ckpt_path, bound_chk)
            if b_init >= 1000 and (chk["last_day"] % 5 == 0 or chk["termination_status"] != "in_progress"):
                nb = len((chk.get("state_snapshot") or {}).get("buildings") or {})
                print(
                    f"[act2]   tick {rdir.name}: d={chk['last_day']} bldgs={nb:,} "
                    f"cum_work={chk['cum_building_days']:,}/{max_building_days:,} ({time.perf_counter() - t0:.1f}s)",
                    flush=True,
                )

        def _build_and_verify(resume_from: Mapping[str, Any] | None) -> tuple[dict[str, Any], bool]:
            last_ckpt_sha["sha"] = None
            sim = simulate_act2_in_memory(
                st100,
                to_days=400,
                stop_on_flat=stop_on_flat,
                max_building_days=max_building_days,
                resume_checkpoint=resume_from,
                on_day_complete=_on_day,
            )
            has_resume_snapshot = False
            ckpt_rel: str | None = None
            ckpt_sha: str | None = None
            if sim["termination_status"] == "administrative_work_cap":
                has_resume_snapshot = ckpt_path.exists()
                try:
                    ckpt_rel = ckpt_path.relative_to(REPO_ROOT).as_posix()
                except ValueError:
                    ckpt_rel = str(ckpt_path)
                ckpt_sha = last_ckpt_sha["sha"] or (
                    hashlib.sha256(ckpt_path.read_bytes()).hexdigest() if ckpt_path.exists() else None
                )
            else:
                if ckpt_path.exists():
                    ckpt_path.unlink(missing_ok=True)

            slim_rec = {
                "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
                "source_state_sha256": state_sha,
                "rules_sha256": rules_sha,
                "extend_py_sha256": extend_sha,
                **{k: v for k, v in sim.items() if k != "state_snapshot"},
                "has_resume_snapshot": has_resume_snapshot,
                "checkpoint_rel_path": ckpt_rel,
                "checkpoint_sha256": ckpt_sha,
            }
            slim_rec["record_sha256"] = compute_act2_record_sha256(slim_rec)
            valid_rec = _cache_entry_valid(
                slim_rec,
                expected_max_building_days=max_building_days,
                expected_state_sha256=state_sha,
                expected_rules_sha256=rules_sha,
                expected_extend_py_sha256=extend_sha,
                expected_stop_on_flat=stop_on_flat,
                expected_to=400,
                expected_d100_score=d100_score_live,
                run_name=rdir.name,
            )
            if valid_rec and slim_rec["termination_status"] == "administrative_work_cap":
                valid_rec = _verify_retained_checkpoint(
                    slim_rec,
                    ckpt_dir,
                    rdir.name,
                    expected_state_sha256=state_sha,
                    expected_rules_sha256=rules_sha,
                    expected_extend_py_sha256=extend_sha,
                    expected_d100_score=d100_score_live,
                    expected_max_building_days=max_building_days,
                    stop_on_flat=stop_on_flat,
                    expected_source_identity=src_ident,
                    expected_source_canonical_sha256=src_canon_sha,
                )
            return slim_rec, valid_rec

        slim, ok = _build_and_verify(existing_ckpt)
        if not ok and existing_ckpt is not None:
            # Resumed checkpoint produced a pin/parity mismatch -> discard tainted checkpoint & recompute cleanly from D100!
            if ckpt_path.exists():
                ckpt_path.unlink(missing_ok=True)
            slim, ok = _build_and_verify(None)
        if not ok:
            raise RuntimeError(f"Worker Act II result failed pinned cache/checkpoint validation for {rdir.name}")
        return rdir.name, b_init, time.perf_counter() - t0, slim


def _run_binding_hashes(r: Mapping[str, Any], runs_dir: Path) -> tuple[str, str]:
    """Retrieve live `(day100_state_sha256, rules_sha256)` directly from immutable SQLite when present (Sol R6 P0-1)."""
    rname = str(r["run_name"])
    sqlite_p = runs_dir / rname / "run.sqlite"
    if sqlite_p.exists():
        _, st_sha_live, r_sha_live = load_end_state_with_bindings(runs_dir / rname)
        return st_sha_live, r_sha_live
    st_sha = r.get("day100_state_sha256")
    r_sha = r.get("rules_sha256")
    if isinstance(st_sha, str) and len(st_sha) == 64 and isinstance(r_sha, str) and len(r_sha) == 64:
        return st_sha, r_sha
    raise FileNotFoundError(f"Missing run.sqlite and valid binding hashes for {rname}")


def aggregate_act2_summaries(
    per_run_act2: Sequence[Mapping[str, Any]],
    *,
    cell_denominator_scope: str,
    strict_prespecified_ids: bool = True,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Shared deterministic aggregator computing ALL 45 `cell_act2_table` rows & ALL 25 `d400_matched_synergy` rows
    directly from authenticated `per_run_act2` records (shared by `compute_c4_act2` and canonical verifier; Sol R18 P0-2)."""
    by_mn: dict[tuple[str, int], list[Mapping[str, Any]]] = defaultdict(list)
    for rec in per_run_act2:
        if rec.get("identity_authenticated") is True:
            by_mn[(str(rec["model"]), int(rec["n"]))].append(rec)

    cell_act2_table: list[dict[str, Any]] = []
    ordered_keys: list[tuple[str, int]] = [
        (m, k) for m in ALL_MODELS for k in SWARM_SIZES if (m, k) in by_mn
    ]
    extra_keys = sorted(k for k in by_mn if k not in set(ordered_keys))
    for model, k in ordered_keys + extra_keys:
        ms = by_mn.get((model, k), [])
        if not ms:
            continue
        n_cell = len(ms)
        u_regime = sum(1 for x in ms if not x["regime_observed_valid"])
        u_d400 = sum(1 for x in ms if x["fixed_horizon_d400_score"] is None)
        reg_ctr = Counter(x["regime"] for x in ms if x["regime_observed_valid"])
        a_accel = reg_ctr["accelerating"]
        a_lin = reg_ctr["linear"]
        if a_accel + u_regime > n_cell or a_lin + u_regime > n_cell:
            raise RuntimeError(
                f"Act II disjointness invariant violated for {model} N={k}: "
                f"a_accel={a_accel}, a_lin={a_lin}, u_regime={u_regime}, n={n_cell}"
            )

        d400_vals = [x["fixed_horizon_d400_per_agent"] for x in ms if x["fixed_horizon_d400_per_agent"] is not None]
        seam_vals = [x["seam_slope_ratio"] for x in ms if x["seam_slope_ratio"] is not None]
        seam_norm_vals = [x["seam_delta_norm_w100"] for x in ms if x["seam_delta_norm_w100"] is not None]
        mult_vals = [x["fixed_horizon_d400_mult"] for x in ms if x["fixed_horizon_d400_mult"] is not None]

        u_d400_all_cap = all(
            x["fixed_horizon_d400_termination"] == "administrative_work_cap"
            for x in ms
            if x["fixed_horizon_d400_score"] is None
        )
        cell_act2_table.append({
            "model": model,
            "n": k,
            "n_runs": n_cell,
            "denominator_scope": cell_denominator_scope,
            "u_regime": u_regime,
            "u_d400": u_d400,
            "regimes_observed": dict(sorted(reg_ctr.items())),
            "accel_frac_bounds": [a_accel / float(n_cell), (a_accel + u_regime) / float(n_cell)],
            "linear_frac_bounds": [a_lin / float(n_cell), (a_lin + u_regime) / float(n_cell)],
            "d400_per_agent_mean_observed": float(statistics.mean(d400_vals)) if (d400_vals and u_d400 == 0) else None,
            "d400_per_agent_median_observed": float(statistics.median(d400_vals)) if (d400_vals and u_d400 == 0) else None,
            "d400_per_agent_complete_case_only": float(statistics.mean(d400_vals)) if d400_vals else None,
            "d400_bounds_status": (
                "exact_complete"
                if u_d400 == 0
                else ("unbounded_cap" if u_d400_all_cap else "incomplete_or_malformed")
            ),
            "d400_mult_median_observed": float(statistics.median(mult_vals)) if (mult_vals and u_d400 == 0) else None,
            "seam_slope_ratio_median": float(statistics.median(seam_vals)) if seam_vals else None,
            "seam_delta_norm_w100_mean": float(statistics.mean(seam_norm_vals)) if seam_norm_vals else None,
        })

    d400_synergy_matched: list[dict[str, Any]] = []
    act2_name_counts = Counter(x["run_name"] for x in per_run_act2)
    act2_by_name = {
        x["run_name"]: x
        for x in per_run_act2
        if act2_name_counts[x["run_name"]] == 1 and x["identity_authenticated"]
    }
    target_d400_cells = [
        (m, k, PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS) for (m, k) in PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS
    ] + [
        (m, k, s_tup) for (m, k), s_tup in PRESPECIFIED_PRIMARY_SINGLETON_CELLS.items()
    ]
    for model, k, req_seeds in target_d400_cells:
        if strict_prespecified_ids:
            swarms = []
            for s in req_seeds:
                rid = PRESPECIFIED_SWARM_MATCHED_RUN_IDS.get((model, k, s))
                row = act2_by_name.get(rid) if rid is not None else None
                if row is not None and row["model"] == model and row["n"] == k and str(row["seed"]) == str(s):
                    swarms.append(row)
            so_sub = []
            for s in req_seeds:
                for rid in PRESPECIFIED_SOLO_BANK_RUN_IDS.get((model, s), ()):
                    row = act2_by_name.get(rid)
                    if row is not None and row["model"] == model and row["n"] == 1 and str(row["seed"]) == str(s):
                        so_sub.append(row)
            expected_sw_n = len(req_seeds)
            expected_so_n = sum(len(PRESPECIFIED_SOLO_BANK_RUN_IDS.get((model, s), ())) for s in req_seeds)
            seeds_avail = list(req_seeds)
            bank_complete = (len(swarms) == expected_sw_n and len(so_sub) == expected_so_n)
        else:
            swarms = [x for x in by_mn.get((model, k), []) if str(x["seed"]) in req_seeds]
            if not swarms:
                continue
            seeds_avail = sorted({str(x["seed"]) for x in swarms})
            so_sub = [x for x in by_mn.get((model, 1), []) if str(x["seed"]) in seeds_avail]
            bank_complete = bool(swarms and so_sub) and all(
                any(str(x["seed"]) == s for x in so_sub) for s in seeds_avail
            )

        sw_u = sum(1 for x in swarms if x["fixed_horizon_d400_score"] is None)
        so_sub_u = sum(1 for x in so_sub if x["fixed_horizon_d400_score"] is None)
        if not bank_complete:
            rat = None
            status = "incomplete_or_malformed"
        elif sw_u > 0 or so_sub_u > 0:
            missing_rows = [x for x in (swarms + so_sub) if x["fixed_horizon_d400_score"] is None]
            all_due_to_cap = all(x["fixed_horizon_d400_termination"] == "administrative_work_cap" for x in missing_rows)
            rat = None
            status = "unbounded_cap" if all_due_to_cap else "incomplete_or_malformed"
        else:
            sw_mean = float(statistics.mean(
                statistics.mean(x["fixed_horizon_d400_per_agent"] for x in swarms if str(x["seed"]) == s)
                for s in seeds_avail
            ))
            so_mean = float(statistics.mean(
                statistics.mean(x["fixed_horizon_d400_per_agent"] for x in so_sub if str(x["seed"]) == s)
                for s in seeds_avail
            ))
            rat = safe_ratio(sw_mean, so_mean, require_positive_num=True)
            status = "exact_complete" if rat is not None else "outside_ratio_domain"

        verified_so_sub = [
            x for x in so_sub
            if x.get("identity_authenticated") is True and x.get("outcome_verified") is True
        ]
        d400_synergy_matched.append({
            "model": model,
            "n": k,
            "matched_seeds": seeds_avail,
            "swarm_u_d400": sw_u,
            "solo_u_d400": so_sub_u,
            "solo_bank_total": len(verified_so_sub),
            "solo_bank_cap_count": sum(
                1 for x in verified_so_sub
                if x.get("fixed_horizon_d400_termination") == "administrative_work_cap"
            ),
            "d400_ratio_matched": rat,
            "d400_shortfall_matched": (1.0 - rat) if rat is not None else None,
            "status": status,
        })

    return cell_act2_table, d400_synergy_matched


def compute_c4_act2(
    runs: Sequence[Mapping[str, Any]],
    runs_dir: Path = RUNS_DIR,
    *,
    backfill_cache_path: Path = BACKFILL_CACHE_PATH,
    nostop_cache_path: Path = NOSTOP_CACHE_PATH,
    checkpoints_dir: Path = CHECKPOINTS_DIR,
    max_building_days: int = MAX_BUILDING_DAYS,
    run_missing_backfills: bool = True,
    strict_prespecified_ids: bool = True,
    require_live_sqlite_for_frozen: bool = True,
    require_frozen_roster: bool = False,
) -> dict[str, Any]:
    """Compute full C4 Act II persistence, backfill missing runs offline (parallelized), and compute seam slope ratios."""
    extend_sha = _extend_py_sha256(REPO_ROOT)
    bf_cache = _load_json_cache(backfill_cache_path, max_building_days=max_building_days)
    ns_cache = _load_json_cache(nostop_cache_path, max_building_days=max_building_days)
    bf_dirty = False
    ns_dirty = False

    runs_by_name: dict[str, Mapping[str, Any]] = {}
    duplicate_run_names: set[str] = set()
    for _r in runs:
        _rn = str(_r["run_name"])
        if _rn in runs_by_name:
            duplicate_run_names.add(_rn)
        else:
            runs_by_name[_rn] = _r

    missing_frozen_roster_runs = sorted(set(TRUSTED_ACT1_ANCHORS_BY_RUN) - set(runs_by_name))
    extra_frozen_roster_runs = sorted(set(runs_by_name) - set(TRUSTED_ACT1_ANCHORS_BY_RUN))
    if require_frozen_roster and (missing_frozen_roster_runs or extra_frozen_roster_runs or duplicate_run_names):
        raise RuntimeError(
            "Frozen 148-run Act II roster mismatch: "
            f"missing={len(missing_frozen_roster_runs)}, extra={len(extra_frozen_roster_runs)}, "
            f"duplicates={len(duplicate_run_names)}"
        )
    if not missing_frozen_roster_runs and not extra_frozen_roster_runs and not duplicate_run_names:
        cell_denominator_scope = "frozen_148_roster"
    elif not extra_frozen_roster_runs and not duplicate_run_names:
        cell_denominator_scope = "caller_supplied_subset"
    else:
        cell_denominator_scope = "non_canonical_roster"

    # Lazy live-SQLite ground-truth source bindings & authenticated Act I anchors (Sol R9/R10 P0-1)
    # Tuple: (state_sha, rules_sha, src_ident, src_canon_sha, binding_evidence, live_anc, live_err)
    live_source_cache: dict[
        str,
        tuple[str | None, str | None, tuple[list[str], str, dict[str, Any]] | None, str | None, str, dict[str, Any] | None, str | None],
    ] = {}

    def _classify_live_anchor_error(exc: Exception) -> str:
        msg = str(exc)
        if "quiescence violation" in msg or "header violation" in msg:
            return "sqlite_preflight_failed"
        if "missing_events_table" in msg:
            return "missing_events_table"
        if "nonempty_extensions_history" in msg:
            return "nonempty_extensions_history"
        if (
            "missing_or_ambiguous_d90_commit" in msg
            or "invalid_d90_commit_day" in msg
            or "invalid_d90_commit_score" in msg
            or "duplicate_json_key_in_d90_event" in msg
            or "invalid_d90_event_json" in msg
        ):
            return "missing_or_ambiguous_d90_commit"
        if "non_d100_or_unfinished_head" in msg or "non_d100_or_missing_config_days" in msg or "non_d100_config_days" in msg:
            return "non_d100_head"
        if (
            "missing_or_mismatched_config_" in msg
            or "invalid_head_state_" in msg
            or "missing_or_invalid_config_rules_sha256" in msg
            or "rules_switches_protocol_mismatch" in msg
        ):
            return "invalid_or_incomplete_head_config"
        if "duplicate_or_invalid_head_json" in msg or "invalid_head_json_type" in msg:
            return "duplicate_or_invalid_head_json"
        if "frozen_act1_anchor_pin_mismatch" in msg:
            return "frozen_act1_anchor_pin_mismatch"
        return "live_sqlite_anchor_error"

    def _get_live_source(
        rname: str,
    ) -> tuple[str | None, str | None, tuple[list[str], str, dict[str, Any]] | None, str | None, str, dict[str, Any] | None, str | None]:
        if rname not in live_source_cache:
            sqlite_p = runs_dir / rname / "run.sqlite"
            if sqlite_p.exists():
                try:
                    anc = load_live_act1_anchors(runs_dir / rname, verify_frozen_pin=True)
                    live_source_cache[rname] = (
                        anc["state_sha"],
                        anc["rules_sha"],
                        anc["src_ident"],
                        anc["src_canon_sha"],
                        "live_sqlite_head",
                        anc,
                        None,
                    )
                except Exception as exc:
                    err_code = _classify_live_anchor_error(exc)
                    live_source_cache[rname] = (None, None, None, None, err_code, None, err_code)
            elif rname in TRUSTED_ACT1_ANCHORS_BY_RUN and require_live_sqlite_for_frozen:
                live_source_cache[rname] = (
                    None, None, None, None, "missing_live_sqlite", None, "missing_live_sqlite_for_frozen_run"
                )
            else:
                try:
                    st_sha_fb, r_sha_fb = _run_binding_hashes(runs_by_name[rname], runs_dir)
                    live_source_cache[rname] = (st_sha_fb, r_sha_fb, None, None, "caller_supplied_no_sqlite", None, None)
                except (FileNotFoundError, ValueError, KeyError):
                    # Caller-only row without optional binding hashes MUST NOT crash before identity partitioning (Sol R12 P0-1 / Opus R12 P1-2)!
                    live_source_cache[rname] = (None, None, None, None, "caller_missing_binding_hashes", None, None)
        return live_source_cache[rname]

    def _validate_caller_act1_anchors(
        r: Mapping[str, Any],
        live_anc: Mapping[str, Any] | None,
        live_err: str | None = None,
        rname: str | None = None,
    ) -> tuple[bool, str | None]:
        """Reconcile caller-supplied Act I anchors & identity strictly against authenticated live SQLite & pins (Sol R10 P0-1 / Opus R10 P1-2)."""
        if live_err is not None:
            return False, live_err
        sc_raw = r.get("score")
        n_raw = r.get("n")
        model_raw = r.get("model")
        seed_raw = r.get("seed")
        cohort_raw = r.get("rules_cohort")
        acct = r.get("accounting")
        if not (
            _is_exact_int(sc_raw)
            and _is_exact_int(n_raw)
            and n_raw > 0
            and isinstance(model_raw, str) and bool(model_raw.strip())
            and isinstance(seed_raw, str) and bool(seed_raw.strip())
            and isinstance(cohort_raw, str) and bool(cohort_raw.strip())
            and isinstance(acct, Mapping)
        ):
            return False, "invalid_caller_act1_anchor_type"
        d90_raw = acct.get("score_d90")
        w100_raw = acct.get("wealth_d100")
        if not (_is_exact_int(d90_raw) and _is_exact_int(w100_raw)):
            return False, "invalid_caller_act1_anchor_type"
        nb_raw = r.get("n_buildings_d100")
        if nb_raw is not None and (not _is_exact_int(nb_raw) or nb_raw < 0):
            return False, "invalid_caller_act1_anchor_type"
        if live_anc is not None:
            if not live_anc.get("is_homogeneous_model", False):
                return False, "multi_model_run_not_homogeneous"
            if int(sc_raw) != int(live_anc["score_d100"]):
                return False, "caller_act1_anchor_mismatch"
            if int(n_raw) != int(live_anc["n"]):
                return False, "caller_act1_anchor_mismatch"
            if seed_raw != str(live_anc["seed"]):
                return False, "caller_act1_anchor_mismatch"
            if model_raw != live_anc["model"]:
                return False, "caller_act1_anchor_mismatch"
            if cohort_raw != str(live_anc["rules_cohort"]):
                return False, "caller_act1_anchor_mismatch"
            if nb_raw is not None and int(nb_raw) != int(live_anc["n_buildings_d100"]):
                return False, "caller_act1_anchor_mismatch"
            if int(w100_raw) != int(live_anc["wealth_d100"]):
                return False, "caller_act1_anchor_mismatch"
            if int(d90_raw) != int(live_anc["score_d90"]):
                return False, "caller_act1_anchor_mismatch"
        elif rname is not None and rname in TRUSTED_ACT1_ANCHORS_BY_RUN:
            _, _, pin_coh, pin_mod, pin_n, pin_seed, pin_s100, pin_w100, pin_s90, pin_nb = TRUSTED_ACT1_ANCHORS_BY_RUN[rname]
            if (
                int(sc_raw) != pin_s100
                or int(n_raw) != pin_n
                or seed_raw != pin_seed
                or model_raw != pin_mod
                or cohort_raw != pin_coh
                or int(w100_raw) != pin_w100
                or int(d90_raw) != pin_s90
                or (nb_raw is not None and int(nb_raw) != pin_nb)
            ):
                return False, "frozen_act1_anchor_pin_mismatch"
        return True, None

    def _is_cached_entry_usable(
        cached_rec: Mapping[str, Any] | None,
        *,
        rname: str,
        st_sha: str,
        r_sha: str,
        d100_sc: int,
        stop_on_flat: bool,
        src_ident: tuple[list[str], str, dict[str, Any]] | None,
        src_canon_sha: str | None,
    ) -> tuple[bool, bool, bool]:
        """Return `(usable, verified_checkpoint, trajectory_pin_matched)` enforcing explicit trajectory pin matching (Sol R13 P0-1)."""
        if not _cache_entry_valid(
            cached_rec,
            expected_max_building_days=max_building_days,
            expected_state_sha256=st_sha,
            expected_rules_sha256=r_sha,
            expected_extend_py_sha256=extend_sha,
            expected_stop_on_flat=stop_on_flat,
            expected_d100_score=d100_sc,
            run_name=rname,
        ):
            return False, False, False
        ckpt_ok = False
        if cached_rec.get("termination_status") == "administrative_work_cap":
            ckpt_p = _checkpoint_path(checkpoints_dir, rname, stop_on_flat, max_building_days)
            is_pinned_ckpt = (st_sha, stop_on_flat, max_building_days) in TRUSTED_ACT2_CHECKPOINT_SNAPSHOT_SHA256
            requires_ckpt = bool(is_pinned_ckpt or cached_rec.get("has_resume_snapshot") is True or ckpt_p.exists())
            if requires_ckpt:
                ckpt_ok = _verify_retained_checkpoint(
                    cached_rec,
                    checkpoints_dir,
                    rname,
                    expected_state_sha256=st_sha,
                    expected_rules_sha256=r_sha,
                    expected_extend_py_sha256=extend_sha,
                    expected_d100_score=d100_sc,
                    expected_max_building_days=max_building_days,
                    stop_on_flat=stop_on_flat,
                    expected_source_identity=src_ident,
                    expected_source_canonical_sha256=src_canon_sha,
                )
                if not ckpt_ok:
                    return False, False, False
        pin_matched = _has_verified_trajectory_pin(
            run_name=rname,
            state_sha=st_sha,
            rules_sha=r_sha,
            stop_on_flat=stop_on_flat,
            expected_max_building_days=max_building_days,
            term=str(cached_rec.get("termination_status") or ""),
            traj_sha=compute_act2_trajectory_sha256(cached_rec),
            ckpt_verified=ckpt_ok,
        )
        return True, ckpt_ok, pin_matched

    def _resolve_source_policy(rname: str) -> str:
        """Freeze Act II source kind for all 148 corpus runs (128 archived vs 20 generated; Sol R7 P0-2)."""
        if rname in TRUSTED_ACT2_ARCHIVED_SERIES_SHA256:
            return "frozen_archived"
        if (rname, True) in TRUSTED_ACT2_RUN_BINDINGS:
            return "frozen_generated"
        return "unpinned_dynamic"

    def _load_and_verify_archived(rname: str, mo_path: Path, policy: str) -> tuple[dict[str, Any] | None, str | None, str]:
        """Load and (for frozen corpus archive runs) cryptographically authenticate `machine_only.json`."""
        sqlite_exists = (runs_dir / rname / "run.sqlite").exists()
        if policy == "frozen_archived" and require_live_sqlite_for_frozen and not sqlite_exists:
            return None, "missing_live_sqlite_for_frozen_run", "missing_live_sqlite"
        unpinned_ev = "unpinned_unverified"
        if not mo_path.exists():
            return None, "missing_frozen_archive_file", (
                ("live_sqlite_head" if sqlite_exists else "caller_supplied_no_sqlite")
                if policy == "frozen_archived" else unpinned_ev
            )
        try:
            payload = _loads_strict_no_duplicate_keys(mo_path.read_text(encoding="utf-8"))
        except ValueError as exc:
            err_code = "duplicate_archived_json_key" if str(exc).startswith("duplicate_json_key:") else "invalid_archived_json"
            return None, err_code, (
                ("live_sqlite_head" if sqlite_exists else "caller_supplied_no_sqlite")
                if policy == "frozen_archived" else unpinned_ev
            )
        except Exception:
            return None, "invalid_archived_json", (
                ("live_sqlite_head" if sqlite_exists else "caller_supplied_no_sqlite")
                if policy == "frozen_archived" else unpinned_ev
            )
        if not isinstance(payload, dict):
            return None, "invalid_archived_json", (
                ("live_sqlite_head" if sqlite_exists else "caller_supplied_no_sqlite")
                if policy == "frozen_archived" else unpinned_ev
            )
        if policy == "frozen_archived":
            st_sha, r_sha, _, _, bind_ev, _, live_err_a = _get_live_source(rname)
            if live_err_a is not None or st_sha is None or r_sha is None:
                return None, live_err_a or "archived_source_binding_mismatch", bind_ev
            exp_st, exp_r, exp_p_sha = TRUSTED_ACT2_ARCHIVED_SERIES_SHA256[rname]
            if st_sha != exp_st or r_sha != exp_r:
                return None, "archived_source_binding_mismatch", bind_ev
            if compute_archived_act2_payload_sha256(payload) != exp_p_sha:
                return None, "archived_payload_pin_mismatch", bind_ev
            return payload, None, bind_ev
        return payload, None, unpinned_ev

    # Pre-pass 1: Parallelize all missing/unbound/invalid stopping-protocol backfills (LPT order!)
    freshly_simulated_stop: set[str] = set()
    freshly_simulated_nostop: set[str] = set()
    if run_missing_backfills:
        bf_jobs: list[tuple[int, str, str]] = []
        for r in runs:
            rname = str(r["run_name"])
            if rname in duplicate_run_names:
                continue
            rdir = runs_dir / rname
            mo_path = rdir / "machine_only.json"
            policy = _resolve_source_policy(rname)
            if policy == "frozen_archived":
                continue  # Frozen archived runs NEVER silently switch to generated backfill!
            if policy == "frozen_generated" and mo_path.exists():
                continue  # Unexpected machine_only.json dropped onto a frozen generated run -> quarantine in main pass!
            if policy == "frozen_generated" and require_live_sqlite_for_frozen and not (rdir / "run.sqlite").exists():
                continue  # Missing live SQLite for frozen generated run -> quarantine in main pass!
            if policy == "unpinned_dynamic" and mo_path.exists():
                continue
            cached = (bf_cache.get("runs") or {}).get(rname)
            st_sha, r_sha, src_ident, src_canon_sha, _, live_anc, live_err_p1 = _get_live_source(rname)
            anc_ok, _ = _validate_caller_act1_anchors(r, live_anc, live_err_p1, rname)
            if not anc_ok or st_sha is None or r_sha is None:
                continue  # Contradictory caller Act I anchors or preflight error -> quarantine cleanly in main pass!
            if live_anc is not None and not _live_engine_matches_verified_rules(
                r_sha, n_seats=int(live_anc["n"]), state_switches=live_anc["state"].get("switches")
            ):
                continue  # Unverified engine/switches or N<3 historical cohort -> fail closed in main pass!
            usable, _, pin_matched = _is_cached_entry_usable(
                cached,
                rname=rname,
                st_sha=st_sha,
                r_sha=r_sha,
                d100_sc=int(r["score"]),
                stop_on_flat=True,
                src_ident=src_ident,
                src_canon_sha=src_canon_sha,
            )
            # Re-simulate whenever cache is unusable OR lacks an explicit trajectory pin so cold & warm runs agree (Sol R13 P0-1 / Opus R13 P1-2)!
            if not (usable and pin_matched):
                bf_jobs.append((int(r.get("n_buildings_d100", 0)), rname, str(rdir)))
        if bf_jobs:
            bf_jobs.sort(key=lambda x: (-x[0], x[1]))
            n_workers = min(12, os.cpu_count() or 4, len(bf_jobs))
            print(
                f"[act2] Running {len(bf_jobs)} stopping-protocol backfills across {n_workers} workers "
                f"(LPT order, cap={max_building_days:,}, bound checkpoints in {checkpoints_dir})...",
                flush=True,
            )
            t_bf0 = time.perf_counter()
            if len(bf_jobs) == 1:
                rname, b_init, dt, slim = _act2_sim_worker(
                    (bf_jobs[0][2], True, max_building_days, str(checkpoints_dir), extend_sha)
                )
                st_sha, r_sha, src_ident, src_canon_sha, _, _, _ = _get_live_source(rname)
                ok_w, _, _ = _is_cached_entry_usable(
                    slim, rname=rname, st_sha=st_sha or "", r_sha=r_sha or "",
                    d100_sc=int(runs_by_name[rname]["score"]), stop_on_flat=True,
                    src_ident=src_ident, src_canon_sha=src_canon_sha,
                )
                if not ok_w:
                    raise RuntimeError(f"Refusing unverified backfill worker output for {rname}")
                bf_cache.setdefault("runs", {})[rname] = slim
                freshly_simulated_stop.add(rname)
                _save_json_cache(backfill_cache_path, bf_cache, max_building_days=max_building_days, updated_keys={rname})
                print(
                    f"[act2] backfill 1/1 done: {rname} (d100_b={b_init}) -> {slim['termination_status']} "
                    f"last_day={slim['last_day']} cum_work={slim['cum_building_days']:,} ({dt:.1f}s)",
                    flush=True,
                )
            else:
                done = 0
                with ProcessPoolExecutor(max_workers=n_workers) as pool:
                    futs = [
                        pool.submit(_act2_sim_worker, (rdir_s, True, max_building_days, str(checkpoints_dir), extend_sha))
                        for _, _, rdir_s in bf_jobs
                    ]
                    for fut in as_completed(futs):
                        rname, b_init, dt, slim = fut.result()
                        st_sha, r_sha, src_ident, src_canon_sha, _, _, _ = _get_live_source(rname)
                        ok_w, _, _ = _is_cached_entry_usable(
                            slim, rname=rname, st_sha=st_sha or "", r_sha=r_sha or "",
                            d100_sc=int(runs_by_name[rname]["score"]), stop_on_flat=True,
                            src_ident=src_ident, src_canon_sha=src_canon_sha,
                        )
                        if not ok_w:
                            raise RuntimeError(f"Refusing unverified backfill worker output for {rname}")
                        bf_cache.setdefault("runs", {})[rname] = slim
                        freshly_simulated_stop.add(rname)
                        _save_json_cache(backfill_cache_path, bf_cache, max_building_days=max_building_days, updated_keys={rname})
                        done += 1
                        print(
                            f"[act2] backfill {done}/{len(bf_jobs)} done: {rname} (d100_b={b_init}) -> {slim['termination_status']} "
                            f"last_day={slim['last_day']} cum_work={slim['cum_building_days']:,} "
                            f"ckpt={slim['has_resume_snapshot']} ({dt:.1f}s, wall={time.perf_counter() - t_bf0:.1f}s)",
                            flush=True,
                        )

        # Pre-pass 2: Identify all valid protocol_early_stop runs missing from nostop cache & parallelize!
        ns_jobs: list[tuple[int, str, str]] = []
        for r in runs:
            rname = str(r["run_name"])
            if rname in duplicate_run_names:
                continue
            rdir = runs_dir / rname
            mo_path = rdir / "machine_only.json"
            policy = _resolve_source_policy(rname)
            is_early = False
            if policy in ("frozen_archived", "frozen_generated") and require_live_sqlite_for_frozen and not (rdir / "run.sqlite").exists():
                continue
            st_sha_p2, r_sha_p2, src_ident_p2, src_canon_p2, _, live_anc_p2, live_err_p2 = _get_live_source(rname)
            anc_ok_p2, _ = _validate_caller_act1_anchors(r, live_anc_p2, live_err_p2, rname)
            if not anc_ok_p2 or st_sha_p2 is None or r_sha_p2 is None:
                continue
            if policy == "frozen_archived" or (policy == "unpinned_dynamic" and mo_path.exists()):
                payload, arch_err, _ = _load_and_verify_archived(rname, mo_path, policy)
                if arch_err is None and payload is not None:
                    raw_ok_p2, _ = _validate_raw_archived_series_schema(payload, int(r["score"]))
                    if raw_ok_p2:
                        cls_tmp = classify_afterlife_viewer_parity(payload, expected_d100_score=int(r["score"]), expected_target_day=400)
                        if cls_tmp.get("valid") and cls_tmp.get("declared_target_is_400") and payload["series"].get("100") == int(r["score"]) and cls_tmp.get("last_day") != 400 and cls_tmp.get("stall_verified"):
                            is_early = True
            elif policy == "frozen_generated" and mo_path.exists():
                is_early = False  # Unexpected archive file on frozen generated run -> quarantined in main pass!
            else:
                cached = (bf_cache.get("runs") or {}).get(rname)
                bf_ok, _, bf_pin_matched = _is_cached_entry_usable(
                    cached,
                    rname=rname,
                    st_sha=st_sha_p2,
                    r_sha=r_sha_p2,
                    d100_sc=int(r["score"]),
                    stop_on_flat=True,
                    src_ident=src_ident_p2,
                    src_canon_sha=src_canon_p2,
                )
                if bf_ok and (bf_pin_matched or rname in freshly_simulated_stop) and cached.get("termination_status") == "protocol_early_stop":
                    is_early = True
            if is_early:
                ns_cached = (ns_cache.get("runs") or {}).get(rname)
                ns_usable, _, ns_pin_matched = _is_cached_entry_usable(
                    ns_cached,
                    rname=rname,
                    st_sha=st_sha_p2,
                    r_sha=r_sha_p2,
                    d100_sc=int(r["score"]),
                    stop_on_flat=False,
                    src_ident=src_ident_p2,
                    src_canon_sha=src_canon_p2,
                )
                if not (ns_usable and ns_pin_matched):
                    if live_anc_p2 is None or _live_engine_matches_verified_rules(
                        r_sha_p2, n_seats=int(live_anc_p2["n"]), state_switches=live_anc_p2["state"].get("switches")
                    ):
                        ns_jobs.append((int(r.get("n_buildings_d100", 0)), rname, str(rdir)))
        if ns_jobs:
            ns_jobs.sort(key=lambda x: (-x[0], x[1]))
            n_workers = min(12, os.cpu_count() or 4, len(ns_jobs))
            print(
                f"[act2] Running {len(ns_jobs)} fixed-horizon no-stop continuations across {n_workers} workers...",
                flush=True,
            )
            t_ns0 = time.perf_counter()
            if len(ns_jobs) == 1:
                rname, b_init, dt, slim = _act2_sim_worker(
                    (ns_jobs[0][2], False, max_building_days, str(checkpoints_dir), extend_sha)
                )
                st_sha, r_sha, src_ident, src_canon_sha, _, _, _ = _get_live_source(rname)
                ok_w, _, _ = _is_cached_entry_usable(
                    slim, rname=rname, st_sha=st_sha or "", r_sha=r_sha or "",
                    d100_sc=int(runs_by_name[rname]["score"]), stop_on_flat=False,
                    src_ident=src_ident, src_canon_sha=src_canon_sha,
                )
                if not ok_w:
                    raise RuntimeError(f"Refusing unverified nostop worker output for {rname}")
                ns_cache.setdefault("runs", {})[rname] = slim
                freshly_simulated_nostop.add(rname)
                _save_json_cache(nostop_cache_path, ns_cache, max_building_days=max_building_days, updated_keys={rname})
                print(
                    f"[act2] nostop 1/1 done: {rname} -> {slim['termination_status']} last_day={slim['last_day']} ({dt:.1f}s)",
                    flush=True,
                )
            else:
                done = 0
                with ProcessPoolExecutor(max_workers=n_workers) as pool:
                    futs = [
                        pool.submit(_act2_sim_worker, (rdir_s, False, max_building_days, str(checkpoints_dir), extend_sha))
                        for _, _, rdir_s in ns_jobs
                    ]
                    for fut in as_completed(futs):
                        rname, b_init, dt, slim = fut.result()
                        st_sha, r_sha, src_ident, src_canon_sha, _, _, _ = _get_live_source(rname)
                        ok_w, _, _ = _is_cached_entry_usable(
                            slim, rname=rname, st_sha=st_sha or "", r_sha=r_sha or "",
                            d100_sc=int(runs_by_name[rname]["score"]), stop_on_flat=False,
                            src_ident=src_ident, src_canon_sha=src_canon_sha,
                        )
                        if not ok_w:
                            raise RuntimeError(f"Refusing unverified nostop worker output for {rname}")
                        ns_cache.setdefault("runs", {})[rname] = slim
                        freshly_simulated_nostop.add(rname)
                        _save_json_cache(nostop_cache_path, ns_cache, max_building_days=max_building_days, updated_keys={rname})
                        done += 1
                        print(
                            f"[act2] nostop {done}/{len(ns_jobs)} done: {rname} -> {slim['termination_status']} "
                            f"last_day={slim['last_day']} d400={slim['series'].get('400')} ({dt:.1f}s, wall={time.perf_counter() - t_ns0:.1f}s)",
                            flush=True,
                        )

    per_run_act2: list[dict[str, Any]] = []
    raw_viewer_regimes_all: list[str] = []
    archived_files_count = 0
    backfilled_count = 0
    reused_higher_cap_natural_count = 0
    nostop_computed_count = 0
    ingestion_declared_to_mismatches = 0
    malformed_runs_quarantined = 0

    seen_pinned_dup_names: set[str] = set()
    for r in runs:
        rname = str(r["run_name"])
        rdir = runs_dir / rname
        mo_path = rdir / "machine_only.json"
        sqlite_present = (rdir / "run.sqlite").exists()

        source_kind: str
        stop_payload: dict[str, Any] | None = None
        stop_termination: str
        cum_work: int | None = None
        has_resume_snapshot = False
        outcome_verified = False

        policy = _resolve_source_policy(rname)
        is_duplicate_rname = rname in duplicate_run_names
        st_sha_m, r_sha_m, src_ident_m, src_canon_m, raw_be_m, live_anc_main, live_err_main = _get_live_source(rname)
        if is_duplicate_rname:
            anchors_ok, anchors_err = False, "duplicate_run_name"
        else:
            anchors_ok, anchors_err = _validate_caller_act1_anchors(r, live_anc_main, live_err_main, rname)

        # Authenticated identity emission (Sol R11/R12 P0-1, Opus R11/R12 P1-1..P1-2 & P1-9):
        # 1. Live SQLite authenticated (`has_auth_live_identity`): verified live identity -> enters its true `(model, n)` cell
        #    (`authenticated_cell` if `anchors_ok` else `authenticated_cell_quarantined`).
        # 2. Frozen corpus pinned run (`rname in TRUSTED_ACT1_ANCHORS_BY_RUN`) whose live SQLite failed preflight/missing/opt-out,
        #    OR first occurrence of a duplicated frozen pinned run name (Opus R12 P1-1): cryptographically pinned `(model, n)` keeps
        #    conservative cell bounds intact (`pinned_identity_quarantined`) without ever shrinking cell `n` or trusting caller!
        # 3. Unpinned anchor-valid caller-only rows (no live SQLite & no pin): NEVER authenticated (`identity_authenticated=False`,
        #    `identity_source="caller_unverified"`, `cell_assignment="unverified_caller_excluded"`), strictly outside cell denominators!
        # 4. Unpinned failed SQLite, invalid caller anchors, or extra duplicate rows: `identity_authenticated=False`, `unassigned_quarantined`.
        has_auth_live_identity = bool(
            (not is_duplicate_rname)
            and live_anc_main is not None
            and live_err_main is None
            and live_anc_main.get("is_homogeneous_model", False)
        )
        is_first_pinned_dup = bool(is_duplicate_rname and (rname in TRUSTED_ACT1_ANCHORS_BY_RUN) and (rname not in seen_pinned_dup_names))
        if is_first_pinned_dup:
            seen_pinned_dup_names.add(rname)
        has_pinned_corpus_identity = bool(
            ((not is_duplicate_rname) or is_first_pinned_dup)
            and (rname in TRUSTED_ACT1_ANCHORS_BY_RUN)
        )
        if has_auth_live_identity and live_anc_main is not None:
            identity_authenticated = True
            identity_source = "live_sqlite_authenticated"
            cell_assignment = "authenticated_cell" if anchors_ok else "authenticated_cell_quarantined"
            emit_model: Any = live_anc_main["model"]
            emit_n: Any = int(live_anc_main["n"])
            emit_seed: Any = str(live_anc_main["seed"])
            emit_cohort: Any = str(live_anc_main["rules_cohort"])
            emit_nb: Any = int(live_anc_main["n_buildings_d100"])
        elif has_pinned_corpus_identity:
            _, _, pin_coh, pin_mod, pin_n, pin_seed, _, _, _, pin_nb = TRUSTED_ACT1_ANCHORS_BY_RUN[rname]
            identity_authenticated = True
            identity_source = "pinned_corpus_identity"
            cell_assignment = "pinned_identity_cell" if anchors_ok else "pinned_identity_quarantined"
            emit_model = pin_mod
            emit_n = int(pin_n)
            emit_seed = str(pin_seed)
            emit_cohort = str(pin_coh)
            emit_nb = int(pin_nb)
        elif (not is_duplicate_rname) and (not sqlite_present) and (live_err_main is None) and anchors_ok:
            identity_authenticated = False
            identity_source = "caller_unverified"
            cell_assignment = "unverified_caller_excluded"
            emit_model = r.get("model")
            emit_n = r.get("n")
            emit_seed = r.get("seed")
            emit_cohort = r.get("rules_cohort")
            emit_nb = int(r.get("n_buildings_d100", 0)) if _is_exact_int(r.get("n_buildings_d100", 0)) else None
        else:
            identity_authenticated = False
            identity_source = "duplicate_rejected" if is_duplicate_rname else "unauthenticated"
            cell_assignment = "unassigned_quarantined"
            emit_model = r.get("model")
            emit_n = r.get("n")
            emit_seed = r.get("seed")
            emit_cohort = r.get("rules_cohort")
            emit_nb = int(r.get("n_buildings_d100", 0)) if _is_exact_int(r.get("n_buildings_d100", 0)) else None

        caller_identity_diverged = bool(
            identity_authenticated
            and (
                r.get("model") != emit_model
                or r.get("n") != emit_n
                or r.get("seed") != emit_seed
                or r.get("rules_cohort") != emit_cohort
            )
        )

        d100_sc: int | None = int(r["score"]) if anchors_ok else None
        d90_sc: int | None = (int(r["accounting"]["score_d90"]) if (anchors_ok and isinstance(r.get("accounting"), Mapping)) else None)
        w100: int | None = (int(r["accounting"]["wealth_d100"]) if (anchors_ok and isinstance(r.get("accounting"), Mapping)) else None)
        n_seats_valid: int | None = int(emit_n) if (anchors_ok and _is_exact_int(emit_n)) else None

        binding_evidence: str = (
            raw_be_m
            if policy != "unpinned_dynamic"
            else ("unpinned_unverified" if live_err_main is None else raw_be_m)
        )
        if not anchors_ok:
            # Contradictory caller Act I anchors, SQLite preflight/D90/pin failure, or missing frozen SQLite -> fail closed!
            if live_err_main == "missing_live_sqlite_for_frozen_run":
                binding_evidence = "missing_live_sqlite"
                source_kind = "archived_machine_only_missing_sqlite" if policy == "frozen_archived" else "offline_backfill_missing_live_sqlite"
                stop_termination = "archived_malformed" if policy == "frozen_archived" else "backfill_malformed"
            elif live_err_main is not None:
                binding_evidence = live_err_main
                source_kind = "live_sqlite_anchor_rejected"
                stop_termination = "caller_anchor_mismatch"
            else:
                binding_evidence = "live_sqlite_anchor_conflict" if sqlite_present else "caller_anchor_invalid"
                source_kind = "caller_anchor_rejected"
                stop_termination = "caller_anchor_mismatch"
            malformed_runs_quarantined += 1
            cls_stop = {
                "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                "malformed_reason": anchors_err or "caller_act1_anchor_mismatch",
                "declared_target_present": False, "declared_target_day": None, "declared_target_is_400": False,
                "last_day": 100, "d100_score": None, "d399_score": None, "d400_score": None,
                "last_score": None, "stall_verified": False, "first_stall_day": None,
                "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                "log_accel": None, "d110_score": None, "mult_to_end": None,
            }
        elif policy == "frozen_generated" and mo_path.exists():
            # Frozen generated backfill run MUST NOT be silently overridden by a dropped `machine_only.json` (Sol R7 P0-2)!
            source_kind = "unexpected_archived_machine_only_json"
            stop_termination = "archived_malformed"
            malformed_runs_quarantined += 1
            cls_stop = {
                "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                "malformed_reason": "unexpected_archive_file_for_generated_run",
                "declared_target_present": False, "declared_target_day": None, "declared_target_is_400": False,
                "last_day": 100, "d100_score": d100_sc, "d399_score": None, "d400_score": None,
                "last_score": d100_sc, "stall_verified": False, "first_stall_day": None,
                "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                "log_accel": None, "d110_score": None, "mult_to_end": None,
            }
        elif policy == "frozen_archived" or (policy == "unpinned_dynamic" and mo_path.exists()):
            if mo_path.exists():
                archived_files_count += 1
                source_kind = "archived_machine_only_json"
            else:
                source_kind = "archived_machine_only_missing"
            stop_payload, arch_err, binding_evidence = _load_and_verify_archived(rname, mo_path, policy)
            if arch_err is not None or stop_payload is None:
                stop_termination = "archived_malformed"
                malformed_runs_quarantined += 1
                cls_stop = {
                    "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                    "malformed_reason": arch_err or "archived_payload_pin_mismatch",
                    "declared_target_present": False, "declared_target_day": None, "declared_target_is_400": False,
                    "last_day": 100, "d100_score": d100_sc, "d399_score": None, "d400_score": None,
                    "last_score": d100_sc, "stall_verified": False, "first_stall_day": None,
                    "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                    "log_accel": None, "d110_score": None, "mult_to_end": None,
                }
            else:
                # Validate raw archived series against exact integer schema BEFORE invoking viewer classifier (Sol R10 P0-1)!
                raw_ok, raw_err = _validate_raw_archived_series_schema(stop_payload, int(d100_sc))
                cls_stop = classify_afterlife_viewer_parity(
                    stop_payload, expected_d100_score=d100_sc, expected_target_day=400
                )
                if not cls_stop.get("declared_target_is_400", False):
                    ingestion_declared_to_mismatches += 1
                    if cls_stop.get("malformed_reason") is None:
                        cls_stop["malformed_reason"] = "declared_target_not_400"
                if not raw_ok:
                    if raw_err == "declared_target_not_400" and cls_stop.get("declared_target_is_400", False):
                        ingestion_declared_to_mismatches += 1
                    cls_stop["valid"] = False
                    cls_stop["regime"] = "incomplete"
                    cls_stop["symmetric_regime_080_125"] = "incomplete"
                    cls_stop["malformed_reason"] = raw_err
                # Exact scientific ingestion D100 baseline parity using validated RAW integers (NEVER binary64-rounded viewer score; Sol R12 P1-1)!
                raw_ser_chk = stop_payload.get("series") if isinstance(stop_payload, Mapping) else None
                exact_d100_match = bool(
                    raw_ok
                    and isinstance(raw_ser_chk, Mapping)
                    and _is_exact_int(raw_ser_chk.get("100"))
                    and raw_ser_chk["100"] == d100_sc
                )
                if not exact_d100_match and cls_stop.get("malformed_reason") is None:
                    cls_stop["malformed_reason"] = "d100_baseline_mismatch"
                ingestion_valid = bool(raw_ok and cls_stop.get("valid") and cls_stop.get("declared_target_is_400") and exact_d100_match)
                if ingestion_valid and cls_stop.get("last_day") == 400:
                    stop_termination = "completed_d400"
                    outcome_verified = bool(policy == "frozen_archived" and binding_evidence == "live_sqlite_head")
                elif ingestion_valid and cls_stop.get("stall_verified"):
                    stop_termination = "protocol_early_stop"
                    outcome_verified = bool(policy == "frozen_archived" and binding_evidence == "live_sqlite_head")
                else:
                    stop_termination = "archived_malformed"
                    outcome_verified = False
                    malformed_runs_quarantined += 1
                    cls_stop["valid"] = False
                    cls_stop["regime"] = "incomplete"
                    cls_stop["symmetric_regime_080_125"] = "incomplete"
        elif policy == "frozen_generated" and require_live_sqlite_for_frozen and not sqlite_present:
            # Frozen generated run requires live SQLite head by default (Sol R8 P1-2)!
            binding_evidence = "missing_live_sqlite"
            source_kind = "offline_backfill_missing_live_sqlite"
            stop_termination = "backfill_malformed"
            malformed_runs_quarantined += 1
            cls_stop = {
                "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                "malformed_reason": "missing_live_sqlite_for_frozen_run",
                "declared_target_present": False, "declared_target_day": None, "declared_target_is_400": False,
                "last_day": 100, "d100_score": d100_sc, "d399_score": None, "d400_score": None,
                "last_score": d100_sc, "stall_verified": False, "first_stall_day": None,
                "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                "log_accel": None, "d110_score": None, "mult_to_end": None,
            }
        else:
            st_sha, r_sha, src_ident, src_canon_sha, raw_be = st_sha_m or "", r_sha_m or "", src_ident_m, src_canon_m, raw_be_m
            binding_evidence = raw_be if policy != "unpinned_dynamic" else "unpinned_unverified"
            cached = (bf_cache.get("runs") or {}).get(rname)
            cached_usable, cached_ckpt_ok, cached_pin_matched = _is_cached_entry_usable(
                cached,
                rname=rname,
                st_sha=st_sha,
                r_sha=r_sha,
                d100_sc=d100_sc,
                stop_on_flat=True,
                src_ident=src_ident,
                src_canon_sha=src_canon_sha,
            )
            was_freshly_simulated_stop = rname in freshly_simulated_stop
            if cached_usable and (cached_pin_matched or was_freshly_simulated_stop or not run_missing_backfills):
                stop_payload = {"to": 400, "series": cached["series"]}
                stop_termination = str(cached["termination_status"])
                cum_work = int(cached["cum_building_days"])
                has_resume_snapshot = cached_ckpt_ok
                if cached.get("max_building_days") != max_building_days:
                    reused_higher_cap_natural_count += 1
                source_kind = "offline_backfill_computed" if was_freshly_simulated_stop else "offline_backfill_cache"
            elif cached is not None and not run_missing_backfills:
                # Present in cache but failed cryptographic/structural/pin/checkpoint-parity validation -> quarantine loudly!
                stop_payload = None
                stop_termination = "backfill_malformed"
                malformed_runs_quarantined += 1
                source_kind = "offline_backfill_cache_invalid"
            elif run_missing_backfills and (
                live_anc_main is not None
                and _live_engine_matches_verified_rules(
                    r_sha, n_seats=int(live_anc_main["n"]), state_switches=live_anc_main["state"].get("switches")
                )
            ):
                _, _, _, slim = _act2_sim_worker((str(rdir), True, max_building_days, str(checkpoints_dir), extend_sha))
                ok_w, ckpt_ok_w, w_pin_matched = _is_cached_entry_usable(
                    slim,
                    rname=rname,
                    st_sha=st_sha,
                    r_sha=r_sha,
                    d100_sc=d100_sc,
                    stop_on_flat=True,
                    src_ident=src_ident,
                    src_canon_sha=src_canon_sha,
                )
                if not ok_w:
                    raise RuntimeError(f"Refusing unverified backfill worker output on retry path for {rname}")
                stop_payload = {"to": 400, "series": slim["series"]}
                stop_termination = str(slim["termination_status"])
                cum_work = int(slim["cum_building_days"])
                has_resume_snapshot = ckpt_ok_w
                cached_pin_matched = w_pin_matched
                bf_cache.setdefault("runs", {})[rname] = slim
                freshly_simulated_stop.add(rname)
                _save_json_cache(backfill_cache_path, bf_cache, max_building_days=max_building_days, updated_keys={rname})
                bf_dirty = False
                source_kind = "offline_backfill_computed"
            elif run_missing_backfills:
                stop_payload = None
                stop_termination = "unverified_engine_or_cohort_rules"
                malformed_runs_quarantined += 1
                source_kind = "offline_backfill_unverified_rules"
            else:
                stop_payload = None
                stop_termination = "not_backfilled"
                source_kind = "missing"

            if source_kind in ("offline_backfill_cache", "offline_backfill_computed"):
                backfilled_count += 1

            if stop_payload is not None and stop_termination in ("completed_d400", "protocol_early_stop"):
                cls_stop = classify_afterlife_viewer_parity(
                    stop_payload, expected_d100_score=d100_sc, expected_target_day=400
                )
                label_matches = (
                    (stop_termination == "completed_d400" and cls_stop.get("last_day") == 400)
                    or (stop_termination == "protocol_early_stop" and cls_stop.get("stall_verified") and cls_stop.get("last_day", 400) < 400)
                )
                if not (cls_stop.get("valid") and cls_stop.get("declared_target_is_400") and label_matches):
                    stop_termination = "backfill_malformed"
                    malformed_runs_quarantined += 1
                    cls_stop["valid"] = False
                    cls_stop["regime"] = "incomplete"
                    cls_stop["symmetric_regime_080_125"] = "incomplete"
                    cls_stop["malformed_reason"] = cls_stop.get("malformed_reason") or "termination_label_mismatch"
            elif stop_payload is not None and stop_termination == "administrative_work_cap":
                cap_ok, cap_reason, ser_int, ld = _validate_series_structure(
                    stop_payload.get("series"),
                    expected_d100_score=d100_sc,
                    expected_to=400,
                    disallow_stall_before_end=True,
                    strict_generated=True,
                )
                if not (cap_ok and 100 < ld < 400 and cum_work is not None and cum_work >= max_building_days):
                    stop_termination = "backfill_malformed"
                    malformed_runs_quarantined += 1
                    cls_stop = {
                        "valid": False, "regime": "incomplete", "symmetric_regime_080_125": "incomplete",
                        "malformed_reason": cap_reason or "invalid_capped_series",
                        "declared_target_present": False, "declared_target_day": None, "declared_target_is_400": False,
                        "last_day": ld, "d100_score": d100_sc, "d399_score": None, "d400_score": None,
                        "last_score": d100_sc, "stall_verified": False, "first_stall_day": None,
                        "early_mean_gain": None, "late_mean_gain": None, "accel_ratio": None,
                        "log_accel": None, "d110_score": None, "mult_to_end": None,
                    }
                else:
                    cls_raw_viewer = classify_afterlife_viewer_parity(
                        stop_payload, expected_d100_score=d100_sc, expected_target_day=400
                    )
                    cls_stop = {
                        "valid": False,
                        "regime": "administrative_work_cap",
                        "raw_viewer_regime": str(cls_raw_viewer["regime"]),
                        "symmetric_regime_080_125": "administrative_work_cap",
                        "malformed_reason": "administrative_work_cap",
                        "declared_target_present": True,
                        "declared_target_day": 400,
                        "declared_target_is_400": True,
                        "last_day": ld,
                        "d100_score": d100_sc,
                        "d399_score": ser_int.get(399),
                        "d400_score": ser_int.get(400),
                        "last_score": ser_int.get(ld, d100_sc),
                        "stall_verified": False,
                        "first_stall_day": None,
                        "early_mean_gain": None,
                        "late_mean_gain": None,
                        "accel_ratio": None,
                        "log_accel": None,
                        "d110_score": ser_int.get(110),
                        "mult_to_end": (
                            _safe_js_round_3dp(safe_ratio(ser_int.get(ld, d100_sc), d100_sc))
                            if (d100_sc is not None and d100_sc > 0)
                            else None
                        ),
                    }
                    if has_auth_live_identity and cached_pin_matched:
                        outcome_verified = True
                    elif (
                        has_auth_live_identity
                        and live_anc_main is not None
                        and source_kind == "offline_backfill_computed"
                        and _live_engine_matches_verified_rules(
                            r_sha, n_seats=int(live_anc_main["n"]), state_switches=live_anc_main["state"].get("switches")
                        )
                    ):
                        binding_evidence = "deterministic_live_simulation"
                        outcome_verified = True
            else:
                cls_stop = {
                    "valid": False,
                    "regime": "incomplete",
                    "symmetric_regime_080_125": "incomplete",
                    "malformed_reason": stop_termination,
                    "declared_target_present": False,
                    "declared_target_day": None,
                    "declared_target_is_400": False,
                    "last_day": 100,
                    "d100_score": d100_sc,
                    "d399_score": None,
                    "d400_score": None,
                    "last_score": d100_sc,
                    "stall_verified": False,
                    "first_stall_day": None,
                    "early_mean_gain": None,
                    "late_mean_gain": None,
                    "accel_ratio": None,
                    "log_accel": None,
                    "d110_score": None,
                    "mult_to_end": None,
                }
            if stop_termination in ("completed_d400", "protocol_early_stop") and cls_stop.get("valid"):
                if has_auth_live_identity and cached_pin_matched:
                    outcome_verified = True
                elif (
                    has_auth_live_identity
                    and live_anc_main is not None
                    and source_kind == "offline_backfill_computed"
                    and _live_engine_matches_verified_rules(
                        r_sha, n_seats=int(live_anc_main["n"]), state_switches=live_anc_main["state"].get("switches")
                    )
                ):
                    binding_evidence = "deterministic_live_simulation"
                    outcome_verified = True

        # --- Separate Fixed-Horizon S_400 Path (ONLY verified outcomes may enter scientific aggregates; Sol R12 P0-1 / Opus R12 P1-2!) ---
        # Extract scientific integer endpoints directly from validated raw integer `series` (avoiding IEEE-754 >2^53 rounding; Sol R11 P1-1)!
        raw_stop_ser = stop_payload.get("series") if isinstance(stop_payload, Mapping) else None
        raw_d400_val = raw_stop_ser.get("400") if isinstance(raw_stop_ser, Mapping) else None
        raw_stop_d400_score: int | None = int(raw_d400_val) if _is_exact_int(raw_d400_val) else None
        fixed_d400_score: int | None = None
        fixed_d400_source: str = "quarantined_invalid"
        fixed_d400_termination: str = stop_termination
        nostop_prefix_verified: bool | None = None

        if not outcome_verified and stop_termination in ("completed_d400", "protocol_early_stop", "administrative_work_cap"):
            # Unpinned archive or unverified cache: keep viewer fields diagnostic ONLY; NEVER admit into scientific cell stats!
            unv_tag = "unverified_unpinned_archive" if source_kind == "archived_machine_only_json" else "unverified_unpinned_cache"
            fixed_d400_score = None
            fixed_d400_source = unv_tag
            fixed_d400_termination = unv_tag
        elif stop_termination == "completed_d400" and cls_stop.get("valid") and cls_stop.get("declared_target_is_400"):
            fixed_d400_score = raw_stop_d400_score if raw_stop_d400_score is not None else cls_stop["d400_score"]
            fixed_d400_source = source_kind
            fixed_d400_termination = "completed_d400"
        elif stop_termination == "administrative_work_cap":
            fixed_d400_score = None
            fixed_d400_source = source_kind
            fixed_d400_termination = "administrative_work_cap"
        elif stop_termination == "protocol_early_stop" and cls_stop.get("valid") and cls_stop.get("declared_target_is_400"):
            st_sha, r_sha, src_ident, src_canon_sha = st_sha_m or "", r_sha_m or "", src_ident_m, src_canon_m
            ns_cached = (ns_cache.get("runs") or {}).get(rname)
            ns_usable, _, ns_pin_matched = _is_cached_entry_usable(
                ns_cached,
                rname=rname,
                st_sha=st_sha,
                r_sha=r_sha,
                d100_sc=d100_sc,
                stop_on_flat=False,
                src_ident=src_ident,
                src_canon_sha=src_canon_sha,
            )
            ns_freshly_simulated = rname in freshly_simulated_nostop
            if ns_usable and (ns_pin_matched or ns_freshly_simulated or not run_missing_backfills):
                ns_rec = ns_cached
            elif ns_cached is not None and not run_missing_backfills:
                # Present in no-stop cache but structurally/cryptographically/pin invalid -> quarantine loudly!
                ns_rec = None
                malformed_runs_quarantined += 1
                nostop_prefix_verified = False
                fixed_d400_score = None
                fixed_d400_termination = "nostop_malformed"
                fixed_d400_source = "quarantined_nostop_malformed"
            elif run_missing_backfills and (
                live_anc_main is not None
                and _live_engine_matches_verified_rules(
                    r_sha, n_seats=int(live_anc_main["n"]), state_switches=live_anc_main["state"].get("switches")
                )
            ):
                _, _, _, ns_rec = _act2_sim_worker((str(rdir), False, max_building_days, str(checkpoints_dir), extend_sha))
                ok_ns, _, ns_w_pin_matched = _is_cached_entry_usable(
                    ns_rec,
                    rname=rname,
                    st_sha=st_sha,
                    r_sha=r_sha,
                    d100_sc=d100_sc,
                    stop_on_flat=False,
                    src_ident=src_ident,
                    src_canon_sha=src_canon_sha,
                )
                if not ok_ns:
                    raise RuntimeError(f"Refusing unverified nostop worker output on retry path for {rname}")
                ns_pin_matched = ns_w_pin_matched
                ns_cache.setdefault("runs", {})[rname] = ns_rec
                freshly_simulated_nostop.add(rname)
                _save_json_cache(nostop_cache_path, ns_cache, max_building_days=max_building_days, updated_keys={rname})
                ns_dirty = False
                ns_freshly_simulated = True
            else:
                ns_rec = None

            if ns_rec is not None:
                ns_verified = bool(
                    has_auth_live_identity
                    and (
                        ns_pin_matched
                        or (
                            ns_freshly_simulated
                            and live_anc_main is not None
                            and _live_engine_matches_verified_rules(
                                r_sha, n_seats=int(live_anc_main["n"]), state_switches=live_anc_main["state"].get("switches")
                            )
                        )
                    )
                )
                ns_term = str(ns_rec.get("termination_status") or "")
                ns_ok, _, ns_ser_int, ns_ld = _validate_series_structure(
                    ns_rec.get("series"),
                    expected_d100_score=d100_sc,
                    expected_to=400,
                    require_end_day=(400 if ns_term == "completed_d400" else None),
                    strict_generated=True,
                )
                stop_ser = stop_payload["series"] if stop_payload else {}
                prefix_ok = ns_ok and all(
                    ns_ser_int.get(int(k)) == int(v)
                    for k, v in stop_ser.items()
                )
                if not ns_ok or not prefix_ok or ns_term not in ("completed_d400", "administrative_work_cap"):
                    if not run_missing_backfills:
                        malformed_runs_quarantined += 1
                        nostop_prefix_verified = False
                        fixed_d400_score = None
                        fixed_d400_termination = "nostop_malformed"
                        fixed_d400_source = "quarantined_nostop_malformed"
                    else:
                        raise RuntimeError(f"No-stop continuation invalid or prefix diverged for {rname}!")
                elif not ns_verified:
                    nostop_prefix_verified = False
                    fixed_d400_score = None
                    fixed_d400_termination = "unverified_unpinned_cache"
                    fixed_d400_source = "unverified_unpinned_cache"
                else:
                    nostop_computed_count += 1
                    nostop_prefix_verified = True
                    fixed_d400_termination = ns_term
                    fixed_d400_source = "nostop_fixed_horizon_continuation"
                    fixed_d400_score = int(ns_ser_int[400]) if ns_term == "completed_d400" else None
        else:
            # Malformed / invalid / missing run: NEVER publish a numeric D400 score!
            fixed_d400_score = None
            fixed_d400_source = f"quarantined_{stop_termination}"
            fixed_d400_termination = stop_termination

        # --- Descriptive Act I / Act II Seam Slope Ratio: (S_110 - S_100) / (S_100 - S_90) ---
        # Strictly guarded for verified outcomes, exact finite anchors & valid/capped trajectories; uses raw integer D110,
        # exact Fraction + math.log1p for near-equal positive gains (avoiding cancellation; Sol R12 P1-1), and
        # arbitrary-precision math.log(int) for large ratios (zero OverflowError; Sol R11 P1-1)!
        seam_eligible = bool(
            outcome_verified
            and anchors_ok
            and d100_sc is not None
            and (cls_stop.get("valid") or stop_termination == "administrative_work_cap")
        )
        raw_d110 = raw_stop_ser.get("110") if (seam_eligible and isinstance(raw_stop_ser, Mapping)) else None
        d110_sc = (int(raw_d110) if _is_exact_int(raw_d110) else cls_stop.get("d110_score")) if seam_eligible else None
        gain_90_100 = (d100_sc - int(d90_sc)) if (seam_eligible and _is_exact_int(d90_sc)) else None
        gain_100_110 = (int(d110_sc) - d100_sc) if (seam_eligible and _is_exact_int(d110_sc)) else None
        seam_ratio = (
            safe_ratio(gain_100_110, gain_90_100)
            if (gain_90_100 is not None and gain_100_110 is not None and gain_90_100 > 0)
            else None
        )
        seam_log_ratio: float | None = None
        if gain_90_100 is not None and gain_100_110 is not None and gain_90_100 > 0 and gain_100_110 > 0:
            try:
                diff_seam = gain_100_110 - gain_90_100
                if abs(diff_seam) * 2 <= gain_90_100:
                    rel_diff = float(Fraction(diff_seam, gain_90_100))
                    slr = math.log1p(rel_diff)
                else:
                    slr = math.log(gain_100_110) - math.log(gain_90_100)
                seam_log_ratio = slr if math.isfinite(slr) else None
            except (OverflowError, ValueError):
                seam_log_ratio = None
        seam_delta_norm_w100 = (
            safe_ratio(gain_100_110 - gain_90_100, w100)
            if (gain_90_100 is not None and gain_100_110 is not None and _is_exact_int(w100) and w100 > 0)
            else None
        )

        regime_observed_valid = bool(
            outcome_verified
            and anchors_ok
            and stop_termination in ("completed_d400", "protocol_early_stop")
            and cls_stop.get("valid")
            and cls_stop.get("declared_target_is_400")
        )
        raw_last_v = raw_stop_ser.get(str(cls_stop["last_day"])) if (isinstance(raw_stop_ser, Mapping) and cls_stop.get("last_score") is not None) else None
        exact_last_score = int(raw_last_v) if _is_exact_int(raw_last_v) else cls_stop["last_score"]

        rec_out: dict[str, Any] = {
            "run_name": rname,
            "model": emit_model,
            "n": emit_n,
            "seed": emit_seed,
            "rules_cohort": emit_cohort,
            "n_buildings_d100": emit_nb,
            "identity_authenticated": identity_authenticated,
            "identity_source": identity_source,
            "cell_assignment": cell_assignment,
            "outcome_verified": outcome_verified,
            "source_kind": source_kind,
            "binding_evidence": binding_evidence,
            "stop_termination_status": stop_termination,
            "cum_building_days": cum_work,
            "has_resume_snapshot": has_resume_snapshot,
            "viewer_parity_valid": bool(cls_stop["valid"]),
            "regime_observed_valid": regime_observed_valid,
            "declared_target_is_400": bool(cls_stop["declared_target_is_400"]),
            "regime": cls_stop["regime"],
            "raw_viewer_regime": str(cls_stop.get("raw_viewer_regime", cls_stop["regime"])),
            "symmetric_regime_080_125": cls_stop["symmetric_regime_080_125"],
            "malformed_reason": cls_stop["malformed_reason"],
            "stop_last_day": cls_stop["last_day"],
            "d100_score": d100_sc,
            "stop_last_score": exact_last_score,
            "raw_stop_d400_score": raw_stop_d400_score,
            "stop_mult_to_end": cls_stop["mult_to_end"],
            "early_mean_gain": cls_stop["early_mean_gain"],
            "late_mean_gain": cls_stop["late_mean_gain"],
            "accel_ratio": cls_stop["accel_ratio"],
            "log_accel": cls_stop["log_accel"],
            "fixed_horizon_d400_termination": fixed_d400_termination,
            "fixed_horizon_d400_source": fixed_d400_source,
            "fixed_horizon_d400_score": fixed_d400_score,
            "fixed_horizon_d400_per_agent": (
                safe_ratio(fixed_d400_score, n_seats_valid)
                if (fixed_d400_score is not None and n_seats_valid is not None)
                else None
            ),
            "fixed_horizon_d400_mult": (
                safe_ratio(fixed_d400_score, d100_sc)
                if (fixed_d400_score is not None and d100_sc is not None)
                else None
            ),
            "nostop_prefix_verified": nostop_prefix_verified,
            "gain_d90_d100": gain_90_100,
            "gain_d100_d110": gain_100_110,
            "seam_slope_ratio": seam_ratio,
            "seam_log_ratio": seam_log_ratio,
            "seam_delta_norm_w100": seam_delta_norm_w100,
        }
        if caller_identity_diverged:
            rec_out["caller_claimed_identity"] = {
                "model": r.get("model"),
                "n": r.get("n"),
                "seed": r.get("seed"),
                "rules_cohort": r.get("rules_cohort"),
            }
        per_run_act2.append(rec_out)
        raw_viewer_regimes_all.append(str(cls_stop.get("raw_viewer_regime", cls_stop["regime"])))

    if bf_dirty:
        _save_json_cache(backfill_cache_path, bf_cache, max_building_days=max_building_days)
    if ns_dirty:
        _save_json_cache(nostop_cache_path, ns_cache, max_building_days=max_building_days)

    # --- Outcome-Specific Missingness & Bounds per (model, N) Cell ---
    # ONLY rows with verified source identity (live SQLite or pinned corpus identity) enter `(model, n)` cell denominators!
    # Unverified caller-only rows & unauthenticated failures stay strictly outside scientific cell denominators (Sol R11 P0-1 / Opus R11 P1-1 & P1-2).
    by_mn: dict[tuple[str, int], list[dict[str, Any]]] = defaultdict(list)
    unassigned_quarantined_runs: list[dict[str, Any]] = []
    unverified_caller_runs: list[dict[str, Any]] = []
    for rec in per_run_act2:
        if rec["identity_authenticated"] and isinstance(rec.get("model"), str) and _is_exact_int(rec.get("n")):
            by_mn[(rec["model"], rec["n"])].append(rec)
        elif rec["cell_assignment"] == "unverified_caller_excluded":
            unverified_caller_runs.append(rec)
        else:
            unassigned_quarantined_runs.append(rec)

    # Corpus-wide regime counters STRICTLY mirror authenticated cell summaries & verified outcomes (Sol R13 P0-2)!
    # Raw viewer classifications remain preserved on per-run records and in `raw_viewer_regime_counts_all` for diagnostics only.
    auth_cell_rows = [rec for ms in by_mn.values() for rec in ms]
    regime_counts_all: Counter[str] = Counter()
    sym_regime_counts_all: Counter[str] = Counter()
    for x in auth_cell_rows:
        if x["regime_observed_valid"]:
            regime_counts_all[str(x["regime"])] += 1
            sym_regime_counts_all[str(x["symmetric_regime_080_125"])] += 1
        elif x["stop_termination_status"] == "administrative_work_cap" and x["outcome_verified"]:
            regime_counts_all["administrative_work_cap"] += 1
            sym_regime_counts_all["administrative_work_cap"] += 1
        else:
            regime_counts_all["unverified_or_missing"] += 1
            sym_regime_counts_all["unverified_or_missing"] += 1
    raw_viewer_regime_counts_all = Counter(raw_viewer_regimes_all)

    cell_act2_table, d400_synergy_matched = aggregate_act2_summaries(
        per_run_act2,
        cell_denominator_scope=cell_denominator_scope,
        strict_prespecified_ids=strict_prespecified_ids,
    )

    d110_cov_count = sum(1 for x in per_run_act2 if x["gain_d100_d110"] is not None)
    verified_runs_count = sum(1 for x in per_run_act2 if x["outcome_verified"])
    if (
        malformed_runs_quarantined == 0
        and run_missing_backfills
        and cell_denominator_scope == "frozen_148_roster"
        and max_building_days == MAX_BUILDING_DAYS
        and d110_cov_count != verified_runs_count
    ):
        raise RuntimeError(
            f"Expected 100% empirical D110 coverage across frozen 148-run corpus at canonical cap, got {d110_cov_count}/{verified_runs_count}"
        )

    # Restrict corpus-wide cap/backfill summaries strictly to authenticated, outcome-verified rows (Opus R12 P1-8)!
    auth_rows = [x for x in per_run_act2 if x["identity_authenticated"]]
    cap_rows = [
        x for x in auth_rows
        if x["stop_termination_status"] == "administrative_work_cap" and x["outcome_verified"]
    ]
    binding_cap_row = min(cap_rows, key=lambda x: (int(x["stop_last_day"]), x["run_name"])) if cap_rows else None
    min_all_row = min(auth_rows, key=lambda x: (int(x["stop_last_day"]), x["run_name"])) if auth_rows else None

    # Dynamically derive completed non-Astra backfill peak & notable capped examples for report.py (zero hardcoded prose!)
    completed_non_astra = [
        x for x in auth_rows
        if x["outcome_verified"]
        and x["source_kind"].startswith("offline_backfill")
        and x["stop_termination_status"] == "completed_d400"
        and isinstance(x.get("model"), str)
        and "astra" not in x["model"]
        and x["cum_building_days"] is not None
    ]
    largest_non_astra = (
        max(completed_non_astra, key=lambda x: int(x["cum_building_days"]))
        if completed_non_astra else None
    )
    cap_with_mult = [x for x in cap_rows if is_finite_number(x.get("stop_mult_to_end"))]
    highest_mult_cap = max(cap_with_mult, key=lambda x: float(x["stop_mult_to_end"])) if cap_with_mult else None
    cap_with_nb = [x for x in cap_rows if _is_exact_int(x.get("n_buildings_d100"))]
    smallest_d100_cap = min(cap_with_nb, key=lambda x: int(x["n_buildings_d100"])) if cap_with_nb else None

    bench_run_rec = next((x for x in per_run_act2 if x["run_name"] == ACT2_CALIBRATION_BENCHMARK["benchmark_run"]), None)
    calibration_benchmark = {
        **ACT2_CALIBRATION_BENCHMARK,
        "d100_buildings_verified": (
            int(bench_run_rec["n_buildings_d100"])
            if (bench_run_rec is not None and _is_exact_int(bench_run_rec.get("n_buildings_d100")))
            else None
        ),
    }

    return {
        "protocol_config": {
            "protocol_version": ACT2_CACHE_PROTOCOL_VERSION,
            "target_day": 400,
            "max_building_days": max_building_days,
            "extend_py_sha256": extend_sha,
            "machine_only_py_sha256": _machine_only_py_sha256(REPO_ROOT),
            "cap_precedence": "natural_termination (d==400 or 10d <0.1% stop) takes precedence over administrative_work_cap",
            "checkpoint_persistence": (
                "atomic per-day gzipped checkpoints under docs/v11.2/checkpoints/ "
                "(retained for administrative_work_cap runs; per fail-closed pin policy, only code-pinned "
                "administrative_work_cap checkpoints are auto-resumed while interrupted unpinned in-progress runs restart cleanly from Day 100)"
            ),
            "calibration_benchmark": calibration_benchmark,
            "seam_confounds_disclosed": [
                "Act I horizon-end behavior and sleeping seats on Days 90-100",
                "Day-100 terminal order expiration and escrow refund (eridu/engine.py:1374-1401)",
                "Extension trader schedule switch (eridu/extend.py:extra_traders) at Day 101",
            ],
        },
        "coverage_summary": {
            "total_runs": len(per_run_act2),
            "archived_machine_only_files": archived_files_count,
            "backfilled_offline_runs": backfilled_count,
            "reused_higher_cap_naturally_terminated_runs": reused_higher_cap_natural_count,
            "nostop_fixed_horizon_continuations": nostop_computed_count,
            "ingestion_declared_to_mismatches": ingestion_declared_to_mismatches,
            "malformed_runs_quarantined": malformed_runs_quarantined,
            "unassigned_quarantined_count": len(unassigned_quarantined_runs),
            "unverified_caller_excluded_count": len(unverified_caller_runs),
            "cell_runs_total": sum(c["n_runs"] for c in cell_act2_table),
            "cell_denominator_scope": cell_denominator_scope,
            "missing_frozen_roster_runs_count": len(missing_frozen_roster_runs),
            "d110_coverage_count": d110_cov_count,
            "min_all_runs_last_day": int(min_all_row["stop_last_day"]) if min_all_row else None,
            "min_all_runs_last_day_run": min_all_row["run_name"] if min_all_row else None,
            "min_stop_last_day": int(binding_cap_row["stop_last_day"]) if binding_cap_row else None,
            "min_stop_last_day_run": binding_cap_row["run_name"] if binding_cap_row else None,
            "min_post_d100_days": (int(binding_cap_row["stop_last_day"]) - 100) if binding_cap_row else None,
            "administrative_cap_count": len(cap_rows),
            "administrative_cap_checkpoints_retained": sum(1 for x in cap_rows if x["has_resume_snapshot"]),
            "largest_completed_non_astra_backfill": (
                {
                    "run_name": largest_non_astra["run_name"],
                    "cum_building_days": int(largest_non_astra["cum_building_days"]),
                    "headroom_factor": float(max_building_days) / float(largest_non_astra["cum_building_days"]),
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
            "total_u_regime": sum(1 for x in per_run_act2 if not x["regime_observed_valid"]),
            "total_u_d400": sum(1 for x in per_run_act2 if x["fixed_horizon_d400_score"] is None),
            "cell_u_regime": sum(c["u_regime"] for c in cell_act2_table),
            "cell_u_d400": sum(c["u_d400"] for c in cell_act2_table),
            "outcome_verified_count": sum(1 for x in per_run_act2 if x["outcome_verified"]),
            "regime_counts_all": dict(sorted(regime_counts_all.items())),
            "symmetric_regime_080_125_counts_all": dict(sorted(sym_regime_counts_all.items())),
            "raw_viewer_regime_counts_all": dict(sorted(raw_viewer_regime_counts_all.items())),
        },
        "cell_act2_table": cell_act2_table,
        "unassigned_quarantined_runs": [x["run_name"] for x in unassigned_quarantined_runs],
        "unverified_caller_runs": [x["run_name"] for x in unverified_caller_runs],
        "d400_matched_synergy": d400_synergy_matched,
        "per_run_act2": per_run_act2,
    }
