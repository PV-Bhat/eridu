"""Fail-closed provenance, protected-path manifest, full-path cohort replay, and single-pass SQLite extractor.

Implements Spec v2.3 §§2, 4.2, 5.1, 6.2:
- Independent quiescence & header precondition (0 `-wal`/`-shm`/`-journal` sidecars, header bytes 18-19 == 1)
- Strict `file:<path>?mode=ro&immutable=1` read-only opens
- Raw-byte SHA-256 protected-path manifest (eridu/_SOURCES, docs/eridu-v11-corpus.json, runs/ file/size/mtime)
- 153 -> 148 complete 100d runs + 5 explicitly excluded runs
- Full-path runner replay verification for historical cohorts (`5825bb`, `ed9774`) under current engine
- Complete single-pass streaming extractor with atomic cache (`docs/v11.2/run_telemetry_cache.json`)
"""

from __future__ import annotations

import ast
import contextlib
import hashlib
import json
import math
import os
import sqlite3
import stat
import subprocess
import threading
import time
import uuid
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping, Sequence

from eridu import automation as A
from eridu import engine as E
from eridu import machine as M
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W

from . import (
    AUX_ENGINE_FILES,
    CANONICAL_RULES_SHA256,
    CANONICAL_SWITCHES,
    CORPUS_JSON_PATH,
    DOCS_V112_DIR,
    EXTRACTOR_VERSION,
    KNOWN_BACKENDS,
    KNOWN_DELIVERY_STATES,
    PRIMARY_MODELS,
    REPO_ROOT,
    RUNS_DIR,
    SWARM_ONLY_MODELS,
    SUBSTRATE_V11_1,
)
from .accounting import AccountingAccumulator, compute_accounting
from .stats_util import is_finite_number
from .telemetry_manifest import FROZEN_CORPUS_RUN_NAMES, FROZEN_EXCLUDED_RUNS, TRUSTED_TELEMETRY_BY_RUN

CACHE_PATH = DOCS_V112_DIR / "run_telemetry_cache.json"

# Exact canonical refusal classifier from `eridu/machine.py:4002-4020` (fail closed — ZERO keyword fallback!)
_ENGINE_REFUSAL_REASONS = frozenset(M.REFUSAL_REASONS)


def _classify_refusal(reason: str | None) -> str:
    cat = str(M.refusal_reason(reason or ""))
    if cat not in _ENGINE_REFUSAL_REASONS:
        raise ValueError(f"Unexpected refusal category {cat!r} from eridu.machine.refusal_reason")
    return cat


PROVENANCE_EQUIVALENCE_STATEMENT = (
    "Across 5825bb0c5b87, ed9774f40667, and bb110f463f66, simulator state transitions and base wake "
    "rendering are identical for equivalent states and inputs at N >= 3 (established by code diffs across "
    "eridu/ and empirically confirmed via 4 full-path fixtures spanning N in {3, 5} in 2 of 3 cohorts: "
    "5825bb0c5b87 and ed9774f40667). Retry recognition changed in 3ebb7f4 (HTTP 503 / service unavailable), "
    "and N in {1, 2} uses the v11.1 monument contributor cap."
)


def _sha256_bytes(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _sha256_lf_bytes(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def _reject_nonfinite_json_constant(tok: str) -> Any:
    raise ValueError(f"nonfinite_json_constant:{tok}")


def _parse_finite_json_float(tok: str) -> float:
    val = float(tok)
    if not math.isfinite(val):
        raise ValueError(f"nonfinite_json_float:{tok}")
    return val


def _is_exact_int(val: Any) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _loads_strict_json(raw: str) -> Any:
    """Strict JSON loader failing closed on duplicate keys, non-finite constants, and exponent-overflow floats (Sol R16/R17)."""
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


def _switches_equal_strict(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    """Type-strict switch equality via canonical JSON so `True != 1` (Sol R16 P1-2 / Opus R16 P1-2)."""
    try:
        return (
            json.dumps(dict(a), sort_keys=True, separators=(",", ":"))
            == json.dumps(dict(b), sort_keys=True, separators=(",", ":"))
        )
    except (TypeError, ValueError):
        return False


def verify_sqlite_file_quiescent(db_path: Path) -> None:
    """Fail closed if a single SQLite file has `-wal`/`-shm`/`-journal` sidecars or a non-rollback header (Sol R10 P0-1)."""
    if not db_path.exists() or not db_path.is_file():
        raise RuntimeError(f"Fail-closed quiescence violation: SQLite file missing: {db_path}")
    for suffix in ("-wal", "-shm", "-journal"):
        sidecar = db_path.parent / (db_path.name + suffix)
        if sidecar.exists():
            raise RuntimeError(f"Fail-closed quiescence violation: SQLite sidecar present: {sidecar.name}")
    with db_path.open("rb") as f:
        hdr = f.read(100)
    if len(hdr) < 100 or hdr[:16] != b"SQLite format 3\x00":
        raise RuntimeError(f"Fail-closed header violation (not_sqlite3): {db_path.name}")
    write_ver, read_ver = hdr[18], hdr[19]
    if write_ver != 1 or read_ver != 1:
        raise RuntimeError(
            f"Fail-closed header violation (non-rollback-journal DB: write={write_ver}, read={read_ver}): {db_path.name}"
        )


def check_archive_quiescence(runs_dir: Path = RUNS_DIR) -> dict[str, Any]:
    """Fail closed if ANY `-wal`, `-shm`, or `-journal` sidecar exists or ANY SQLite header != rollback mode.

    Checks all top-level and nested `.sqlite` files under `runs_dir` (including `_stopped`).
    SQLite file header bytes 18 and 19 store file format write/read versions: 1 = legacy rollback journal, 2 = WAL.
    """
    sidecars: list[str] = []
    sqlite_files: list[Path] = []
    for p in sorted(runs_dir.rglob("*")):
        if not p.is_file():
            continue
        name_low = p.name.lower()
        if name_low.endswith(("-wal", "-shm", "-journal")):
            sidecars.append(str(p.relative_to(runs_dir).as_posix()))
        elif name_low.endswith(".sqlite"):
            sqlite_files.append(p)

    if sidecars:
        raise RuntimeError(f"Fail-closed quiescence violation: SQLite sidecars present in runs/: {sidecars[:10]}")

    bad_headers: list[dict[str, Any]] = []
    for db_path in sqlite_files:
        try:
            verify_sqlite_file_quiescent(db_path)
        except RuntimeError as exc:
            bad_headers.append({"path": str(db_path.relative_to(runs_dir).as_posix()), "reason": str(exc)})

    if bad_headers:
        raise RuntimeError(f"Fail-closed header violation (non-rollback-journal DBs): {bad_headers[:10]}")

    return {
        "status": "quiescent_rollback_journal_verified",
        "sqlite_files_checked": len(sqlite_files),
        "sidecars_found": 0,
        "non_rollback_headers_found": 0,
    }


def open_sqlite_immutable(db_path: Path) -> sqlite3.Connection:
    """Open an existing quiescent SQLite file strictly read-only & immutable."""
    return sqlite3.connect(f"{db_path.resolve().as_uri()}?mode=ro&immutable=1", uri=True)


def capture_protected_source_manifest(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    """Capture exact raw-byte (checkout-local) AND LF-normalized hashes of `eridu/_SOURCES`, aux Act II engine files,
    and `docs/eridu-v11-corpus.json` WITHOUT touching `runs/` (archive-free CI safe; Sol R24 P0-3, Opus R24 P1-2)."""
    eridu_dir = repo_root / "eridu"
    sources_raw = {
        name: _sha256_bytes(eridu_dir / name)
        for name in RN._SOURCES
    }
    sources_lf = {
        name: _sha256_lf_bytes(eridu_dir / name)
        for name in RN._SOURCES
    }
    aux_engine_raw = {
        rel_path: _sha256_bytes(repo_root / rel_path)
        for rel_path in AUX_ENGINE_FILES
    }
    aux_engine_lf = {
        rel_path: _sha256_lf_bytes(repo_root / rel_path)
        for rel_path in AUX_ENGINE_FILES
    }
    corpus_path = repo_root / "docs" / "eridu-v11-corpus.json"
    corpus_sha = _sha256_bytes(corpus_path) if corpus_path.exists() else None
    corpus_lf_sha = _sha256_lf_bytes(corpus_path) if corpus_path.exists() else None

    return {
        "manifest_scope": "checkout_local_mutation_guard_with_cross_platform_lf_digests",
        "rules_sha256": RN.fingerprint(CANONICAL_SWITCHES),
        "eridu_sources_raw_sha256": sources_raw,
        "eridu_sources_lf_sha256": sources_lf,
        "aux_engine_raw_sha256": aux_engine_raw,
        "aux_engine_lf_sha256": aux_engine_lf,
        "corpus_json_sha256": corpus_sha,
        "corpus_json_lf_sha256": corpus_lf_sha,
    }


def capture_protected_manifest(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    """Capture exact raw-byte (checkout-local) AND LF-normalized hashes of `eridu/_SOURCES`, aux Act II engine files, `docs/eridu-v11-corpus.json`, and checkout-local `runs/` manifest."""
    base = capture_protected_source_manifest(repo_root)
    runs_dir = repo_root / "runs"
    runs_entries: list[list[Any]] = []
    if runs_dir.exists():
        for p in sorted(runs_dir.rglob("*")):
            if p.is_file():
                st = p.stat()
                runs_entries.append([p.relative_to(runs_dir).as_posix(), st.st_size, st.st_mtime_ns])
    runs_manifest_sha = hashlib.sha256(
        json.dumps(runs_entries, separators=(",", ":")).encode("utf-8")
    ).hexdigest()

    return {
        **base,
        "runs_file_count": len(runs_entries),
        "runs_manifest_scope": "checkout_local_path_size_mtime_ns",
        "runs_manifest_sha256": runs_manifest_sha,
    }


def check_runner_internal_retries_source(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    """Verify via Python AST on `eridu/runner.py` that `real_backends` and `play` assign `internal_retries = False`."""
    runner_path = repo_root / "eridu" / "runner.py"
    tree = ast.parse(runner_path.read_text(encoding="utf-8"), filename=str(runner_path))
    fns_setting_false: list[str] = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            for sub in ast.walk(node):
                if isinstance(sub, ast.Assign) and isinstance(sub.value, ast.Constant) and sub.value.value is False:
                    for tgt in sub.targets:
                        if isinstance(tgt, ast.Attribute) and tgt.attr == "internal_retries":
                            fns_setting_false.append(node.name)
                            break
    uniq = sorted(set(fns_setting_false))
    return {
        "runner_sets_internal_retries_false": ("real_backends" in uniq and "play" in uniq),
        "functions_verified_via_ast": uniq,
        "verification_method": "python_ast",
        "source_file": "eridu/runner.py",
    }


def normalize_attempt_usage(backend: str, usage: Mapping[str, Any] | None) -> dict[str, Any]:
    """Normalize one provider attempt's token usage strictly per Spec v2.3 §5.1.

    Never hides `cached > input` via `max(0, ...)` (flags `cache_split_anomaly = True`).
    Preserves `None` optional details on OpenAI HTTP.
    Preserves `agy` verbatim fields and emits `[inclusive, additive]` bracket instead of a single unverified total.
    """
    if not usage or not isinstance(usage, Mapping):
        return {
            "has_usage": False,
            "detail_status": "missing_usage",
            "total_input_tokens": None,
            "cached_input_tokens": None,
            "cache_creation_input_tokens": None,
            "uncached_input_tokens": None,
            "output_tokens": None,
            "reasoning_tokens": None,
            "thinking_tokens": None,
            "total_tokens": None,
            "agy_total_inclusive": None,
            "agy_total_additive": None,
            "cache_split_anomaly": False,
        }

    _INVALID_TYPE = object()

    def _opt_int(key: str) -> Any:
        v = usage.get(key)
        if v is None:
            return None
        if isinstance(v, bool) or not isinstance(v, int):
            return _INVALID_TYPE
        if v < 0:
            raise ValueError(f"Negative token count for {key}: {v}")
        return v

    def _incomplete_usage(status: str = "incomplete_usage_fields") -> dict[str, Any]:
        return {
            "has_usage": False,
            "detail_status": status,
            "total_input_tokens": None,
            "cached_input_tokens": None,
            "cache_creation_input_tokens": None,
            "uncached_input_tokens": None,
            "output_tokens": None,
            "reasoning_tokens": None,
            "thinking_tokens": None,
            "total_tokens": None,
            "agy_total_inclusive": None,
            "agy_total_additive": None,
            "cache_split_anomaly": False,
        }

    if backend == "claude":
        base_in_opt = _opt_int("input_tokens")
        c_create_opt = _opt_int("cache_creation_input_tokens")
        c_read_opt = _opt_int("cache_read_input_tokens")
        out_opt = _opt_int("output_tokens")
        if _INVALID_TYPE in (base_in_opt, c_create_opt, c_read_opt, out_opt):
            return _incomplete_usage("invalid_usage_field_type")
        # Require explicit core `input_tokens` AND `output_tokens` (never fabricate 0 base input!)
        if base_in_opt is None or out_opt is None:
            return _incomplete_usage()
        # Require either full three-way breakdown (both cache fields present) or base-only (both absent)
        if (c_create_opt is None) != (c_read_opt is None):
            return _incomplete_usage()
        base_in = int(base_in_opt)
        out_tok = int(out_opt)
        if c_create_opt is not None and c_read_opt is not None:
            c_create = int(c_create_opt)
            c_read = int(c_read_opt)
            tot_in = base_in + c_create + c_read
            uncached = base_in + c_create
            detail_st = "exact_three_way"
        else:
            c_create = None
            c_read = None
            tot_in = base_in
            uncached = base_in
            detail_st = "base_input_only"
        return {
            "has_usage": True,
            "detail_status": detail_st,
            "total_input_tokens": tot_in,
            "cached_input_tokens": c_read,
            "cache_creation_input_tokens": c_create,
            "uncached_input_tokens": uncached,
            "output_tokens": out_tok,
            "reasoning_tokens": None,
            "thinking_tokens": None,
            "total_tokens": tot_in + out_tok,
            "agy_total_inclusive": None,
            "agy_total_additive": None,
            "cache_split_anomaly": False,
        }

    if backend == "codex":
        if "total_tokens" in usage and "input_tokens" not in usage:
            tot = _opt_int("total_tokens")
            if tot is _INVALID_TYPE:
                return _incomplete_usage("invalid_usage_field_type")
            if tot is None:
                return _incomplete_usage()
            return {
                "has_usage": True,
                "detail_status": "total_only",
                "total_input_tokens": None,
                "cached_input_tokens": None,
                "cache_creation_input_tokens": None,
                "uncached_input_tokens": None,
                "output_tokens": None,
                "reasoning_tokens": None,
                "thinking_tokens": None,
                "total_tokens": int(tot),
                "agy_total_inclusive": None,
                "agy_total_additive": None,
                "cache_split_anomaly": False,
            }
        tot_in_opt = _opt_int("input_tokens")
        out_opt = _opt_int("output_tokens")
        c_read_opt = _opt_int("cache_read_input_tokens")
        if _INVALID_TYPE in (tot_in_opt, out_opt, c_read_opt):
            return _incomplete_usage("invalid_usage_field_type")
        if tot_in_opt is None or out_opt is None:
            return _incomplete_usage()
        tot_in = int(tot_in_opt)
        c_read = int(c_read_opt) if c_read_opt is not None else None
        out_tok = int(out_opt)
        anomaly = bool(c_read is not None and c_read > tot_in)
        uncached = (tot_in - c_read) if (c_read is not None and not anomaly) else None
        return {
            "has_usage": True,
            "detail_status": "codex_inclusive_input_no_reasoning_split",
            "total_input_tokens": tot_in,
            "cached_input_tokens": c_read,
            "cache_creation_input_tokens": None,
            "uncached_input_tokens": uncached,
            "output_tokens": out_tok,
            "reasoning_tokens": None,
            "thinking_tokens": None,
            "total_tokens": tot_in + out_tok,
            "agy_total_inclusive": None,
            "agy_total_additive": None,
            "cache_split_anomaly": anomaly,
        }

    if backend == "agy":
        tot_in_opt = _opt_int("input_tokens")
        out_opt = _opt_int("output_tokens")
        c_read_opt = _opt_int("cache_read_input_tokens")
        think_opt = _opt_int("thinking_tokens")
        if _INVALID_TYPE in (tot_in_opt, out_opt, c_read_opt, think_opt):
            return _incomplete_usage("invalid_usage_field_type")
        if tot_in_opt is None or out_opt is None:
            return _incomplete_usage()
        tot_in = int(tot_in_opt)
        c_read = int(c_read_opt) if c_read_opt is not None else None
        out_tok = int(out_opt)
        think_tok = int(think_opt) if think_opt is not None else 0
        anomaly = bool(c_read is not None and c_read > tot_in)
        uncached = (tot_in - c_read) if (c_read is not None and not anomaly) else None
        return {
            "has_usage": True,
            "detail_status": "bracketed_unverified_thinking_convention",
            "total_input_tokens": tot_in,
            "cached_input_tokens": c_read,
            "cache_creation_input_tokens": None,
            "uncached_input_tokens": uncached,
            "output_tokens": out_tok,
            "reasoning_tokens": None,
            "thinking_tokens": think_tok,
            "total_tokens": None,  # Explicitly NOT a single pooled total!
            "agy_total_inclusive": tot_in + out_tok,
            "agy_total_additive": tot_in + out_tok + think_tok,
            "cache_split_anomaly": anomaly,
        }

    # OpenAI HTTP (OpenRouter / DeepInfra)
    tot_in_opt = _opt_int("input_tokens")
    out_opt = _opt_int("output_tokens")
    c_read_opt = _opt_int("cached_input_tokens")
    reas_opt = _opt_int("reasoning_tokens")
    if _INVALID_TYPE in (tot_in_opt, out_opt, c_read_opt, reas_opt):
        return _incomplete_usage("invalid_usage_field_type")
    if tot_in_opt is None or out_opt is None:
        return _incomplete_usage()
    tot_in = int(tot_in_opt)
    c_read = int(c_read_opt) if c_read_opt is not None else None
    out_tok = int(out_opt)
    reas_tok = int(reas_opt) if reas_opt is not None else None
    anomaly = bool(c_read is not None and c_read > tot_in)
    uncached = (tot_in - c_read) if (c_read is not None and not anomaly) else None
    return {
        "has_usage": True,
        "detail_status": "openai_http_optional_details",
        "total_input_tokens": tot_in,
        "cached_input_tokens": c_read,
        "cache_creation_input_tokens": None,
        "uncached_input_tokens": uncached,
        "output_tokens": out_tok,
        "reasoning_tokens": reas_tok,
        "thinking_tokens": None,
        "total_tokens": tot_in + out_tok,
        "agy_total_inclusive": None,
        "agy_total_additive": None,
        "cache_split_anomaly": anomaly,
    }


def _extract_foreign_reads(
    reads: Any,
    reader_seat: str,
    valid_seats: frozenset[str],
    day: int,
    out_set: set[tuple[int, str, str, str]],
) -> None:
    """Decode foreign signal reads defensively per Spec v2.3 §4.2 / §6.2."""
    if not isinstance(reads, list):
        return
    for r in reads:
        if not isinstance(r, Mapping) or r.get("kind") != "signal":
            continue
        ref = r.get("ref")
        if not isinstance(ref, str) or "/" not in ref:
            continue
        owner = ref.split("/", 1)[0]
        if owner in valid_seats and owner != reader_seat:
            out_set.add((day, reader_seat, owner, ref))


def extract_run_telemetry(run_dir: Path) -> dict[str, Any]:
    """Single-pass read-only immutable SQLite extractor for one complete 100-day run."""
    db_path = run_dir / "run.sqlite"
    with closing(open_sqlite_immutable(db_path)) as con:
        head_row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if not head_row:
            raise ValueError(f"{run_dir.name}: missing head row")
        rnd, cfg_s, state_s = head_row
        day100_state_sha256 = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
        cfg = json.loads(cfg_s)
        state = json.loads(state_s)

        seats: list[str] = list(state["seats"])
        valid_seats = frozenset(seats)
        n_seats = len(seats)
        models_set = sorted(set((cfg.get("models") or {}).values()))
        model = models_set[0] if len(models_set) == 1 else "MIXED:" + ",".join(models_set)
        rsha = str(cfg.get("rules_sha256", ""))
        seed = str(cfg.get("seed", ""))
        mtime_utc = datetime.fromtimestamp(db_path.stat().st_mtime, tz=timezone.utc).strftime("%Y-%m-%d")

        pins = [
            {"model": m, "ids": json.loads(ids_s), "source": src}
            for m, ids_s, src in con.execute("SELECT model, ids, source FROM model_pins").fetchall()
        ]
        aborted_tries_list = con.execute("SELECT day, try, reason, failed FROM aborted").fetchall()
        aborted_set = {(int(d), int(t)) for d, t, _, _ in aborted_tries_list}
        stopped_row = con.execute("SELECT day, reason FROM stopped").fetchone()

        # Committed try per day = max try NOT in aborted_set (verified against day_tried events)
        all_tries = [(int(d), int(t)) for d, t in con.execute("SELECT day, try FROM tries").fetchall()]
        committed_try_by_day: dict[int, int] = {}
        for d, t in all_tries:
            if (d, t) not in aborted_set:
                committed_try_by_day[d] = max(committed_try_by_day.get(d, 0), t)

        outcomes_map = {
            (int(d), int(t), str(s)): int(ok)
            for d, t, s, ok in con.execute("SELECT day, try, seat, ok FROM outcomes").fetchall()
        }

        # --- Attempts & Receipt Audit (Spec v2.3 §2.4 & §5.1) ---
        attempt_rows_total = 0
        recorded_dispatch_attempts = 0
        proved_ok_calls = 0
        unproved_or_error_calls = 0
        locally_blocked_unlaunched = 0
        interrupted_placeholders = 0
        committed_try_attempts = 0
        aborted_try_attempts = 0
        unproved_attempts_with_roster_spans = 0
        pin_mismatch_count = 0
        codex_unverified_rows = 0
        codex_blank_pin_rows = 0
        codex_total_only_rows = 0
        claude_base_input_only_rows = 0
        missing_usage_attempts = 0
        missing_cost_attempts = 0
        cache_split_anomalies = 0
        backend_retries_dist: Counter[int] = Counter()
        system_sha_set: set[str] = set()
        backends_seen: Counter[str] = Counter()

        # Token & cost accumulators (all attempts vs committed attempts)
        tok_all: dict[str, int] = defaultdict(int)
        tok_comm: dict[str, int] = defaultdict(int)
        all_uncached_complete = True
        all_openai_cached_complete = True
        all_openai_reasoning_complete = True
        cost_usd_all = 0.0
        cost_usd_comm = 0.0
        cost_present_count = 0
        summed_receipt_seconds_all = 0.0
        summed_receipt_seconds_comm = 0.0
        zero_second_interrupted = 0
        per_day_try_seat_attempts: dict[tuple[int, int, str], list[tuple[int, bool, bool]]] = defaultdict(list)

        cur_att = con.execute(
            "SELECT day, try, seat, attempt, receipt, spans, accepted, pin_status "
            "FROM attempts ORDER BY day, try, seat, attempt"
        )
        for day_i, try_i, seat_s, att_i, rec_s, spans_s, acc_i, ps_s in cur_att:
            attempt_rows_total += 1
            is_committed = committed_try_by_day.get(int(day_i)) == int(try_i)
            if is_committed:
                committed_try_attempts += 1
            else:
                aborted_try_attempts += 1

            rec = json.loads(rec_s) if rec_s else {}
            be = str(rec.get("backend") or "")
            if be not in KNOWN_BACKENDS:
                raise ValueError(f"{run_dir.name}: unknown attempt backend {be!r} (day={day_i}, try={try_i}, seat={seat_s})")
            backends_seen[be] += 1
            if rec.get("system_sha256"):
                system_sha_set.add(str(rec["system_sha256"]))

            transport = str(rec.get("transport") or "")
            launched = rec.get("launched")
            wake_intact = bool(rec.get("wake_intact", False))
            proved = (transport == "ok") and wake_intact
            secs = float(rec.get("seconds") or 0.0)
            summed_receipt_seconds_all += secs
            if is_committed:
                summed_receipt_seconds_comm += secs

            br = int(rec.get("backend_retries") or 0)
            backend_retries_dist[br] += 1

            if transport == "interrupted":
                interrupted_placeholders += 1
                if secs == 0.0:
                    zero_second_interrupted += 1
            else:
                if not isinstance(launched, bool):
                    raise ValueError(
                        f"{run_dir.name}: missing/non-boolean receipt 'launched' ({launched!r}) "
                        f"on non-interrupted attempt (day={day_i}, try={try_i}, seat={seat_s}, transport={transport!r})"
                    )
                if launched is False:
                    locally_blocked_unlaunched += 1
                else:
                    recorded_dispatch_attempts += 1
                    if proved:
                        proved_ok_calls += 1
                    else:
                        unproved_or_error_calls += 1

            if spans_s:
                spans_d = json.loads(spans_s)
                if not proved and any(k.startswith("roster:") for k in spans_d):
                    unproved_attempts_with_roster_spans += 1

            ps = str(ps_s or "")
            if ps == "mismatch":
                pin_mismatch_count += 1
            if be == "codex":
                if ps == "unverified":
                    codex_unverified_rows += 1
                elif ps == "":
                    codex_blank_pin_rows += 1

            per_day_try_seat_attempts[(int(day_i), int(try_i), str(seat_s))].append((int(att_i), proved, bool(acc_i)))

            nu = normalize_attempt_usage(be, rec.get("usage"))
            if not nu["has_usage"]:
                missing_usage_attempts += 1
            else:
                if nu["detail_status"] == "total_only":
                    codex_total_only_rows += 1
                if nu["detail_status"] == "base_input_only":
                    claude_base_input_only_rows += 1
                if nu["cache_split_anomaly"]:
                    cache_split_anomalies += 1
                if nu["uncached_input_tokens"] is None:
                    all_uncached_complete = False
                if be == "openai":
                    if nu["cached_input_tokens"] is None:
                        all_openai_cached_complete = False
                    if nu["reasoning_tokens"] is None:
                        all_openai_reasoning_complete = False

                for k_field in (
                    "total_input_tokens", "cached_input_tokens", "cache_creation_input_tokens",
                    "uncached_input_tokens", "output_tokens", "reasoning_tokens", "thinking_tokens",
                    "total_tokens", "agy_total_inclusive", "agy_total_additive",
                ):
                    val = nu[k_field]
                    if val is not None:
                        tok_all[k_field] += int(val)
                        if is_committed:
                            tok_comm[k_field] += int(val)

            c_usd = rec.get("cost_usd")
            if (
                c_usd is None
                or isinstance(c_usd, bool)
                or not isinstance(c_usd, (int, float))
                or not math.isfinite(float(c_usd))
                or float(c_usd) < 0.0
            ):
                missing_cost_attempts += 1
            else:
                cost_present_count += 1
                cost_usd_all += float(c_usd)
                if is_committed:
                    cost_usd_comm += float(c_usd)

        # Lookup steps vs terminal wake attempts on committed tries
        committed_failed_wakes = 0
        terminal_wake_attempts = 0
        lookup_step_attempts = 0
        for (d_i, t_i, s_s), rows in per_day_try_seat_attempts.items():
            if committed_try_by_day.get(d_i) != t_i:
                continue
            ok_val = outcomes_map.get((d_i, t_i, s_s))
            if ok_val == 0:
                committed_failed_wakes += 1
            terminal_wake_attempts += 1
            # Any proved attempt before the final attempt in a committed wake is a lookup step
            proved_before_end = sum(1 for _, pr, _ in rows[:-1] if pr)
            lookup_step_attempts += proved_before_end

        primary_backend = backends_seen.most_common(1)[0][0] if backends_seen else "unknown"

        # --- Single-Pass Streaming over `events` (zero multi-million event buffer in RAM!) ---
        acct_acc = AccountingAccumulator(cfg, state)

        # Telemetry accumulators (Spec v2.3 §6.2; tracks BOTH D1..100 and D11..100 windows per §5.3)
        manual_econ_steps_by_seat: dict[str, int] = {s: 0 for s in seats}
        policy_econ_steps_by_seat: dict[str, int] = {s: 0 for s in seats}
        manual_econ_steps_d11_100_by_seat: dict[str, int] = {s: 0 for s in seats}
        policy_econ_steps_d11_100_by_seat: dict[str, int] = {s: 0 for s in seats}
        policy_econ_steps_by_day_seat: dict[tuple[int, str], int] = defaultdict(int)
        manual_econ_by_verb: Counter[str] = Counter()
        policy_econ_by_verb: Counter[str] = Counter()
        manual_actions_used_by_day_seat: dict[tuple[int, str], int] = defaultdict(int)

        def _rec_econ(s_name: str, ph: str, verb_name: str, d_num: int) -> None:
            if ph == "actions":
                manual_econ_steps_by_seat[s_name] += 1
                if d_num >= 11:
                    manual_econ_steps_d11_100_by_seat[s_name] += 1
                manual_econ_by_verb[verb_name] += 1
            elif ph == "policies":
                policy_econ_steps_by_seat[s_name] += 1
                if d_num >= 11:
                    policy_econ_steps_d11_100_by_seat[s_name] += 1
                policy_econ_steps_by_day_seat[(d_num, s_name)] += 1
                policy_econ_by_verb[verb_name] += 1

        policy_fired_count = 0
        policy_fired_outcomes: Counter[str] = Counter()
        policy_fired_steps_ok = 0
        policy_fired_steps_total = 0
        action_applied_count = 0
        action_refused_count = 0
        refusal_categories: Counter[str] = Counter()
        refusal_categories_manual: Counter[str] = Counter()
        refusal_categories_policy: Counter[str] = Counter()
        reply_invalid_count = 0
        wake_resolved_parsed = 0
        wake_resolved_unparseable = 0
        wake_resolved_failed = 0

        # Channels (direct chat, board/broadcasts, library lifecycle, listings)
        direct_msgs_sent = 0
        direct_msg_bytes = 0
        broadcasts_sent = 0
        posts_published = 0
        public_text_bytes = 0
        chat_pairs: set[tuple[str, str]] = set()
        listings_changed_count = 0
        library_events: Counter[str] = Counter()

        # Observability & sleep & allowance
        proved_roster_by_day_seat: dict[tuple[int, str], set[str]] = defaultdict(set)
        awake_wakes_set: set[tuple[int, str]] = set()
        omitted_agents_values: list[int] = []
        foreign_reads_dedup: set[tuple[int, str, str, str]] = set()
        day1_sleep_requested_seats: set[str] = set()
        wake_gate_asleep_day_seats: set[tuple[int, str]] = set()
        wake_gate_awake_count = 0
        wake_gate_asleep_count = 0

        # Per-seat production matrix (Days 1..100, 9 R.GOODS valued at R.PRICE)
        good_idx = {g: i for i, g in enumerate(R.GOODS)}
        seat_idx = {s: i for i, s in enumerate(seats)}
        prod_matrix = [[0.0] * len(R.GOODS) for _ in range(n_seats)]

        # Guild Hall staffing & Town Hall completion day for exact initial policy allowance (`machine.py:4558`)
        bldg_types_live: dict[str, str] = {
            bid: b["type"] for bid, b in E.new_state(cfg["seats"], seed=seed, days=cfg["days"], switches=cfg["switches"])["buildings"].items()
        }
        gh_staffed_by_day_seat: dict[tuple[int, str], int] = defaultdict(int)
        town_hall_completed_day: int | None = None
        market_completed_day: int | None = None

        cur_ev = con.execute("SELECT record FROM events ORDER BY seq")
        for (rec_s,) in cur_ev:
            rec = json.loads(rec_s)
            inner = (rec.get("outcome") or {}).get("data")
            if not isinstance(inner, dict):
                continue
            etype = inner.get("type")
            day = int(inner.get("day", rec.get("day", 0)))
            phase = str(inner.get("phase") or "")
            seat = inner.get("seat")
            data = inner.get("data") or {}

            # Stream directly into exact three-level accounting accumulator (constant RAM!)
            if etype in (
                "resource_flow", "trader_sale", "day_committed", "building_placed",
                "monument_completed", "monument_refunded",
            ):
                acct_acc.feed(inner)

            if etype == "building_placed":
                bid = data.get("building")
                btype = data.get("building_type")
                if bid and btype:
                    bldg_types_live[str(bid)] = str(btype)
                if seat in valid_seats:
                    _rec_econ(seat, phase, "build", day)

            elif etype == "building_state_changed":
                bstate = str(data.get("state") or "")
                if bstate in ("upgrading", "demolished") and seat in valid_seats:
                    verb = "upgrade" if bstate == "upgrading" else "demolish"
                    _rec_econ(seat, phase, verb, day)

            elif etype == "trader_sale":
                if seat in valid_seats:
                    _rec_econ(seat, phase, "sell", day)

            elif etype in ("commission_progressed", "castle_progressed", "monument_progressed"):
                if seat in valid_seats:
                    _rec_econ(seat, phase, "deliver", day)

            elif etype == "listing_changed":
                listings_changed_count += 1
                if seat in valid_seats:
                    _rec_econ(seat, phase, "list", day)

            elif etype == "resource_flow":
                cause = str(data.get("cause") or "")
                qty = int(data.get("qty", 0))
                item = str(data.get("item") or "")
                if cause == "production" and seat in seat_idx and item in good_idx and qty > 0:
                    prod_matrix[seat_idx[seat]][good_idx[item]] += float(qty * R.PRICE[item])
                # Spec v2.3 §6.2 acting-seat attribution (Sol P0.1):
                # give/fill -> qty < 0 belongs to acting seat (`src = seat`);
                # take      -> qty > 0 belongs to acting seat (`dst = seat`)!
                elif cause == "give" and qty < 0 and seat in valid_seats:
                    v = str(data.get("verb") or "give")
                    _rec_econ(seat, phase, v, day)
                elif cause == "take" and qty > 0 and seat in valid_seats:
                    _rec_econ(seat, phase, "take", day)

            elif etype == "action_applied":
                action_applied_count += 1
                if phase == "actions" and seat in valid_seats:
                    # Exact `engine.py:1221-1237`: manual actions consume shared_actions unless market is up and verb in {give, take}
                    act_raw = data.get("action")
                    if isinstance(act_raw, list) and act_raw:
                        act_verb = str(act_raw[0]).strip().lower()
                    else:
                        act_verb = str(act_raw or "").strip().split(" ", 1)[0].lower()
                    market_free = (market_completed_day is not None and day > market_completed_day and act_verb in ("give", "take"))
                    if not market_free:
                        manual_actions_used_by_day_seat[(day, seat)] += 1

            elif etype == "action_refused":
                action_refused_count += 1
                rcat = _classify_refusal(data.get("reason"))
                refusal_categories[rcat] += 1
                refusal_categories_manual[rcat] += 1
                if phase == "actions" and seat in valid_seats and data.get("charged") is True:
                    manual_actions_used_by_day_seat[(day, seat)] += 1

            elif etype == "policy_fired":
                policy_fired_count += 1
                out_k = str(data.get("outcome") or "unknown")
                policy_fired_outcomes[out_k] += 1
                policy_fired_steps_ok += int(data.get("steps_ok") or 0)
                policy_fired_steps_total += int(data.get("steps_total") or 0)
                if data.get("reason"):
                    rcat = _classify_refusal(data.get("reason"))
                    refusal_categories[rcat] += 1
                    refusal_categories_policy[rcat] += 1
                if seat in valid_seats:
                    _extract_foreign_reads(data.get("reads"), seat, valid_seats, day, foreign_reads_dedup)

            elif etype in ("signal_evaluated", "policy_evaluated"):
                if seat in valid_seats:
                    _extract_foreign_reads(data.get("reads"), seat, valid_seats, day, foreign_reads_dedup)

            elif etype == "message_queued":
                # Exact `engine.py:1164, 1647, 1710, 1746`: `to == "all"` for broadcasts; `bytes` carries UTF-8 payload size!
                to_raw = data.get("to")
                is_bc = (to_raw == "all") or bool(data.get("broadcast", False))
                b_len = int(data["bytes"]) if "bytes" in data and data["bytes"] is not None else len(str(data.get("text") or "").encode("utf-8"))
                if is_bc:
                    broadcasts_sent += 1
                    public_text_bytes += b_len
                else:
                    direct_msgs_sent += 1
                    direct_msg_bytes += b_len
                    to_list = to_raw if isinstance(to_raw, list) else ([to_raw] if isinstance(to_raw, str) else [])
                    for dst in to_list:
                        dst_s = str(dst)
                        if seat in valid_seats and dst_s in valid_seats and seat != dst_s:
                            chat_pairs.add((min(seat, dst_s), max(seat, dst_s)))

            elif etype == "post_published":
                posts_published += 1
                b_len = int(data["bytes"]) if "bytes" in data and data["bytes"] is not None else len(str(data.get("text") or "").encode("utf-8"))
                public_text_bytes += b_len

            elif etype in (
                "library_published", "library_unpublished", "library_imported",
                "library_updated", "library_broken", "library_detached",
            ):
                library_events[etype] += 1

            elif etype == "channel_delivery_checked":
                item = str(data.get("item") or "")
                if data.get("status") == "proved" and item.startswith("roster:") and seat in valid_seats:
                    proved_roster_by_day_seat[(day, seat)].add(item)

            elif etype == "wake_opened":
                if seat in valid_seats:
                    awake_wakes_set.add((day, seat))
                om = data.get("omitted") or {}
                if "Agents" in om:
                    omitted_agents_values.append(int(om["Agents"]))
                elif "Seats" in om:
                    omitted_agents_values.append(int(om["Seats"]))
                else:
                    omitted_agents_values.append(0)

            elif etype == "wake_resolved":
                st_r = str(data.get("status") or "")
                rep_r = str(data.get("reply") or "")
                if st_r == "accepted":
                    if rep_r == "unparseable":
                        wake_resolved_unparseable += 1
                    else:
                        wake_resolved_parsed += 1
                else:
                    wake_resolved_failed += 1

            elif etype == "reply_invalid":
                reply_invalid_count += 1

            elif etype == "sleep_changed":
                # Exact `automation.py:371`: sleep requested on Day 1 activates on Day 2 open (`day == 2`)!
                if day in (1, 2) and seat in valid_seats:
                    if data.get("asleep") or data.get("until") is not None or data.get("sleep") is not None:
                        day1_sleep_requested_seats.add(seat)

            elif etype == "wake_gate":
                if seat in valid_seats:
                    if bool(data.get("woke", True)):
                        wake_gate_awake_count += 1
                    else:
                        wake_gate_asleep_count += 1
                        wake_gate_asleep_day_seats.add((day, seat))

            elif etype == "staffing":
                if seat in valid_seats:
                    bmap = data.get("buildings") or {}
                    gh_w = sum(int(w) for bid, w in bmap.items() if bldg_types_live.get(str(bid)) == R.GUILD_HALL)
                    if gh_w:
                        gh_staffed_by_day_seat[(day, seat)] = gh_w

            elif etype == "monument_completed":
                mkind = str(data.get("kind"))
                if mkind == "town hall" and town_hall_completed_day is None:
                    town_hall_completed_day = day
                elif mkind == "market" and market_completed_day is None:
                    market_completed_day = day

    # --- Finalize Exact 3-Level Accounting ---
    acct = acct_acc.finalize()

    # --- Direct (Non-Broadcast) Message Delivery States (Exact Engine Strings, Fail-Closed!) ---
    direct_delivery_counts: Counter[str] = Counter()
    broadcast_delivery_counts: Counter[str] = Counter()
    for msg in (state.get("messages") or {}).values():
        is_bc = bool(msg.get("broadcast", False))
        for dst, dstate in (msg.get("delivery") or {}).items():
            ds = str(dstate)
            if ds not in KNOWN_DELIVERY_STATES:
                raise ValueError(f"{run_dir.name}: unknown message delivery state {ds!r}")
            if is_bc:
                broadcast_delivery_counts[ds] += 1
            else:
                direct_delivery_counts[ds] += 1

    exp_denom = (
        direct_delivery_counts["shown"]
        + direct_delivery_counts["policy_filled"]
        + direct_delivery_counts["expired"]
        + direct_delivery_counts["not shown"]
        + direct_delivery_counts["queued"]
    )
    direct_expiry_rate = (direct_delivery_counts["expired"] / exp_denom) if exp_denom > 0 else None

    # --- Delivered Peer Visibility (Deduped Per (day, seat) Wake Over Awake Wakes!) ---
    # Exact integer sum followed by a single IEEE-754 division guarantees 100% cross-Python-version
    # (3.11 sequential vs 3.12+ compensated sum) & PYTHONHASHSEED bit-identical determinism (Sol R8 P0-1)!
    if n_seats >= 2 and awake_wakes_set:
        total_proved_peers = sum(len(proved_roster_by_day_seat.get(ds_key, ())) for ds_key in awake_wakes_set)
        delivered_peer_vis_mean = total_proved_peers / float(len(awake_wakes_set) * (n_seats - 1))
    else:
        delivered_peer_vis_mean = None

    # --- Static Foreign AST Refs & Active Day-100 Library Importers (Canonical Engine Helpers!) ---
    static_foreign_refs_total = 0
    seats_with_foreign_refs = 0
    for s in seats:
        refs = M.external_refs_of_seat(state, s)
        static_foreign_refs_total += len(refs)
        if refs:
            seats_with_foreign_refs += 1

    lib_dict = state.get("library") or {}
    lib_importers_map = M.library_importers(state)
    publishers_set = {str(info["author"]) for info in lib_dict.values() if info.get("author")}
    foreign_importers_set: set[str] = set()
    active_foreign_imports_total = 0
    imports_by_author: Counter[str] = Counter()
    for entry_id, imp_seats in lib_importers_map.items():
        author = str((lib_dict.get(entry_id) or {}).get("author", ""))
        for imp_s in imp_seats:
            if imp_s != author:
                active_foreign_imports_total += 1
                foreign_importers_set.add(imp_s)
                imports_by_author[author] += 1
    top_author_import_share = (
        max(imports_by_author.values()) / float(active_foreign_imports_total)
        if active_foreign_imports_total > 0 else None
    )

    # --- Day-100 Building Capacity Matrix (11 R.ALL_TYPES, Great House labor=28 folded into "house") ---
    btype_idx = {bt: i for i, bt in enumerate(R.ALL_TYPES)}
    cap_matrix = [[0.0] * len(R.ALL_TYPES) for _ in range(n_seats)]
    gh_installed_count = 0
    gh_installed_slots = 0
    for b in (state.get("buildings") or {}).values():
        owner = str(b["owner"])
        bt = str(b["type"])
        lvl = int(b["level"])
        if owner not in seat_idx or bt not in btype_idx or lvl <= 0:
            continue
        if bt == "house":
            cap_matrix[seat_idx[owner]][btype_idx["house"]] += float(R.HOUSE_WORKERS[lvl])
        else:
            slots = R.SLOTS[lvl]
            cap_matrix[seat_idx[owner]][btype_idx[bt]] += float(slots)
            if bt == R.GUILD_HALL:
                gh_installed_count += 1
                gh_installed_slots += slots
    for m_built in (state.get("monuments") or {}).get("built") or ():
        if m_built.get("kind") == "great house" and str(m_built.get("owner")) in seat_idx:
            cap_matrix[seat_idx[str(m_built["owner"])]][btype_idx["house"]] += float(
                R.HOUSE_WORKERS[R.HOUSE_MAX_LEVEL] * R.GREAT_HOUSE_EQUIVALENT
            )

    # --- Exact Realized Initial Daily Policy Allowance (`eridu/machine.py:4558`) ---
    # max(0, shared_actions(state) - manual_used) + policy_actions + hall_actions (yesterday's staffed GH workers)
    base_shared = int(cfg["switches"].get("shared_actions", R.ACTIONS_PER_DAY))
    base_pol = int(cfg["switches"].get("policy_actions", 0))
    total_initial_policy_allowance = 0
    total_hall_actions = 0
    peak_daily_policy_allowance_per_seat = 0
    for d in range(1, 101):
        shared_d = base_shared + (R.TOWN_HALL_ACTIONS if (town_hall_completed_day is not None and d > town_hall_completed_day) else 0)
        for s in seats:
            hall_d = gh_staffed_by_day_seat.get((d - 1, s), 0) if d > 1 else 0
            man_u = manual_actions_used_by_day_seat.get((d, s), 0)
            allow_d = max(0, shared_d - man_u) + base_pol + hall_d
            total_initial_policy_allowance += allow_d
            total_hall_actions += hall_d
            if allow_d > peak_daily_policy_allowance_per_seat:
                peak_daily_policy_allowance_per_seat = allow_d

    # --- Productive vs. Inert Asleep Seat-Days ---
    productive_asleep = sum(1 for ds in wake_gate_asleep_day_seats if policy_econ_steps_by_day_seat.get(ds, 0) >= 1)
    inert_asleep = len(wake_gate_asleep_day_seats) - productive_asleep
    total_seat_days = 100 * n_seats

    # --- Takeoff Days (First day score/N >= threshold, right-censored -> None) ---
    d_scores = acct["daily_score"]
    takeoff = {}
    for thr_name, thr_val in (("10k", 10_000), ("30k", 30_000), ("100k", 100_000)):
        hit_day = None
        for d in range(1, 101):
            sc_d = d_scores.get(d)
            if sc_d is not None and (sc_d / float(n_seats)) >= thr_val:
                hit_day = d
                break
        takeoff[thr_name] = hit_day

    # --- Economic Action Totals & Shares ---
    tot_manual_econ = sum(manual_econ_steps_by_seat.values())
    tot_policy_econ = sum(policy_econ_steps_by_seat.values())
    tot_econ = tot_manual_econ + tot_policy_econ
    auto_share = (tot_policy_econ / float(tot_econ)) if tot_econ > 0 else None
    per_seat_total_econ = {s: manual_econ_steps_by_seat[s] + policy_econ_steps_by_seat[s] for s in seats}
    per_seat_total_econ_d11_100 = {
        s: manual_econ_steps_d11_100_by_seat[s] + policy_econ_steps_d11_100_by_seat[s] for s in seats
    }
    max_possible_pairs = (n_seats * (n_seats - 1)) // 2

    # --- Receipt USD Label & Coverage ---
    usage_cov = (
        (attempt_rows_total - missing_usage_attempts) / float(attempt_rows_total)
        if attempt_rows_total > 0 else None
    )
    cost_cov = (
        (attempt_rows_total - missing_cost_attempts) / float(attempt_rows_total)
        if attempt_rows_total > 0 else None
    )
    cli_list_price_usd_all = cost_usd_all if (primary_backend == "claude" and cost_present_count > 0) else None
    cli_list_price_usd_comm = cost_usd_comm if (primary_backend == "claude" and cost_present_count > 0) else None
    billed_api_usd_all = cost_usd_all if (primary_backend == "openai" and cost_present_count > 0) else None
    billed_api_usd_comm = cost_usd_comm if (primary_backend == "openai" and cost_present_count > 0) else None

    return {
        "run_name": run_dir.name,
        "model": model,
        "cohort_group": "primary_solo_anchored" if model in PRIMARY_MODELS else "swarm_only",
        "backend": primary_backend,
        "n": n_seats,
        "seed": seed,
        "days": int(cfg["days"]),
        "rules_sha256": rsha,
        "rules_cohort": rsha[:12],
        "day100_state_sha256": day100_state_sha256,
        "completion_date_utc": mtime_utc,
        "substrate": dict(SUBSTRATE_V11_1),
        "score": int(acct["balance_sheet"]["score"]),
        "per_agent": float(acct["balance_sheet"]["score"]) / float(n_seats),
        "wealth": int(acct["balance_sheet"]["total_wealth"]),
        "n_buildings_d100": len(state.get("buildings") or {}),
        "pins": pins,
        "system_sha256s": sorted(system_sha_set),
        "integrity": {
            "committed_failed_wakes": committed_failed_wakes,
            "aborted_tries": len(aborted_tries_list),
            "stopped": stopped_row is not None,
            "pin_mismatch_count": pin_mismatch_count,
            "codex_unverified_rows": codex_unverified_rows,
            "codex_blank_pin_rows": codex_blank_pin_rows,
            "unproved_attempts_with_roster_spans": unproved_attempts_with_roster_spans,
            "reply_invalid_count": reply_invalid_count,
            "wake_resolved_parsed": wake_resolved_parsed,
            "wake_resolved_unparseable": wake_resolved_unparseable,
            "wake_resolved_failed": wake_resolved_failed,
        },
        "resources": {
            "attempt_rows_total": attempt_rows_total,
            "recorded_dispatch_attempts": recorded_dispatch_attempts,
            "proved_ok_calls": proved_ok_calls,
            "unproved_or_error_calls": unproved_or_error_calls,
            "locally_blocked_unlaunched": locally_blocked_unlaunched,
            "interrupted_placeholders": interrupted_placeholders,
            "zero_second_interrupted_rows": zero_second_interrupted,
            "committed_try_attempts": committed_try_attempts,
            "aborted_try_attempts": aborted_try_attempts,
            "lookup_step_attempts": lookup_step_attempts,
            "terminal_wake_attempts": terminal_wake_attempts,
            "missing_usage_attempts": missing_usage_attempts,
            "missing_cost_attempts": missing_cost_attempts,
            "usage_coverage_rate": usage_cov,
            "cost_coverage_rate": cost_cov,
            "cache_split_anomalies": cache_split_anomalies,
            "codex_total_only_rows": codex_total_only_rows,
            "claude_base_input_only_rows": claude_base_input_only_rows,
            "backend_retries_dist": {str(k): v for k, v in sorted(backend_retries_dist.items())},
            "recorded_all": dict(tok_all),
            "recorded_committed": dict(tok_comm),
            "all_uncached_complete": all_uncached_complete,
            "all_openai_cached_complete": all_openai_cached_complete,
            "all_openai_reasoning_complete": all_openai_reasoning_complete,
            "cli_list_price_estimate_usd_all": cli_list_price_usd_all,
            "cli_list_price_estimate_usd_committed": cli_list_price_usd_comm,
            "billed_api_cost_usd_all": billed_api_usd_all,
            "billed_api_cost_usd_committed": billed_api_usd_comm,
            "summed_receipt_seconds_all": round(summed_receipt_seconds_all, 3),
            "summed_receipt_seconds_committed": round(summed_receipt_seconds_comm, 3),
        },
        "accounting": {
            "buckets": acct["buckets"],
            "sub_components": acct["sub_components"],
            "trade_flows": acct["trade_flows"],
            "scenarios": acct["scenarios"],
            "monuments_detail": acct["monuments_detail"],
            "balance_sheet": acct["balance_sheet"],
            "seat_wealth_private": acct["seat_wealth_private"],
            "seat_wealth_attributed_int": acct["seat_wealth_attributed_int"],
            "start_seat_wealth": acct["start_seat_wealth"],
            "invariants": acct["invariants"],
            "score_d80": d_scores.get(80),
            "score_d90": d_scores.get(90),
            "score_d100": d_scores.get(100),
            "wealth_d80": acct["daily_wealth"].get(80),
            "wealth_d100": acct["daily_wealth"].get(100),
            "wealth_at_takeoff_10k": acct["daily_wealth"].get(takeoff["10k"]) if takeoff["10k"] else None,
            "wealth_at_takeoff_10k_plus_20": (
                acct["daily_wealth"].get(takeoff["10k"] + 20)
                if (takeoff["10k"] is not None and takeoff["10k"] <= 80) else None
            ),
        },
        "telemetry": {
            "takeoff_days": takeoff,
            "delivered_peer_visibility_mean": delivered_peer_vis_mean,
            "omitted_agents_mean": (sum(omitted_agents_values) / float(len(omitted_agents_values))) if omitted_agents_values else None,
            "awake_wakes_count": len(awake_wakes_set),
            "direct_msgs_sent": direct_msgs_sent,
            "direct_msg_bytes": direct_msg_bytes,
            "unique_chat_partner_frac": (len(chat_pairs) / float(max_possible_pairs)) if max_possible_pairs > 0 else None,
            "broadcasts_sent": broadcasts_sent,
            "posts_published": posts_published,
            "public_text_bytes": public_text_bytes,
            "direct_delivery_states": dict(direct_delivery_counts),
            "broadcast_delivery_states": dict(broadcast_delivery_counts),
            "direct_expiry_rate": direct_expiry_rate,
            "static_foreign_ast_refs": static_foreign_refs_total,
            "seats_with_foreign_ast_refs": seats_with_foreign_refs,
            "recorded_evaluated_foreign_reads_lower_bound": len(foreign_reads_dedup),
            "library_entries_d100": len(lib_dict),
            "library_publishers_d100": len(publishers_set),
            "library_foreign_importers_d100": len(foreign_importers_set),
            "active_foreign_library_imports": active_foreign_imports_total,
            "top_author_import_share": top_author_import_share,
            "library_lifecycle_events": dict(library_events),
            "listings_changed_count": listings_changed_count,
            "executed_manual_econ_steps": tot_manual_econ,
            "executed_policy_econ_steps": tot_policy_econ,
            "executed_econ_steps_total": tot_econ,
            "auto_execution_share": auto_share,
            "manual_econ_by_verb": dict(manual_econ_by_verb),
            "policy_econ_by_verb": dict(policy_econ_by_verb),
            "per_seat_econ_steps": per_seat_total_econ,
            "per_seat_econ_steps_d11_100": per_seat_total_econ_d11_100,
            "policy_fired_count": policy_fired_count,
            "policy_fired_outcomes": dict(policy_fired_outcomes),
            "policy_fired_steps_ok": policy_fired_steps_ok,
            "policy_fired_steps_total": policy_fired_steps_total,
            "action_applied_count": action_applied_count,
            "action_refused_count": action_refused_count,
            "refusal_categories": dict(refusal_categories),
            "refusal_categories_manual": dict(refusal_categories_manual),
            "refusal_categories_policy": dict(refusal_categories_policy),
            "guild_hall_count_d100": gh_installed_count,
            "guild_hall_slots_d100": gh_installed_slots,
            "total_initial_policy_allowance": total_initial_policy_allowance,
            "mean_daily_initial_policy_allowance_per_seat": total_initial_policy_allowance / float(total_seat_days),
            "peak_daily_policy_allowance_per_seat": peak_daily_policy_allowance_per_seat,
            "total_hall_bonus_actions": total_hall_actions,
            "day1_sleep_requested_frac": len(day1_sleep_requested_seats) / float(n_seats),
            "wake_gate_awake_seat_days": wake_gate_awake_count,
            "wake_gate_asleep_seat_days": wake_gate_asleep_count,
            "asleep_seat_day_frac": wake_gate_asleep_count / float(total_seat_days),
            "productive_sleep_seat_day_frac": productive_asleep / float(total_seat_days),
            "inert_sleep_seat_day_frac": inert_asleep / float(total_seat_days),
            "prod_matrix": prod_matrix,
            "cap_matrix": cap_matrix,
        },
    }


def replay_run_through_runner_path(run_dir: Path) -> dict[str, Any]:
    """Full-path deterministic replay of an archived journal through runner reply-decoding, lookup, prompt-hash & engine.

    Routes recorded attempts on committed tries through `RN.decode`, `M.check_lookup`, `W.render`,
    `W.render_lookup`, `E.mark_shown`, `E.open_day`, and `E.resolve_day`, asserting:
    1. Exact integer `day_committed` score parity on all 100 days,
    2. Exact `head.state` equality at Day 100,
    3. Exact byte-level `sha256(wake.prompt)` parity against archived `receipt["wake_sha256"]` on base wakes
       AND every replayed lookup prompt step!
    """
    db_path = run_dir / "run.sqlite"
    with closing(open_sqlite_immutable(db_path)) as con:
        rnd, cfg_s, end_state_s = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        cfg = json.loads(cfg_s)
        archived_end = json.loads(end_state_s)
        aborted = {(int(d), int(t)) for d, t in con.execute("SELECT day, try FROM aborted").fetchall()}
        committed_try: dict[int, int] = {}
        for d, t in con.execute("SELECT day, try FROM tries").fetchall():
            if (int(d), int(t)) not in aborted:
                committed_try[int(d)] = max(committed_try.get(int(d), 0), int(t))

        # Archived day_committed scores
        archived_scores: dict[int, int] = {}
        for (rec_s,) in con.execute("SELECT record FROM events WHERE record LIKE '%day_committed%' ORDER BY seq"):
            rec = json.loads(rec_s)
            inner = (rec.get("outcome") or {}).get("data") or {}
            if inner.get("type") == "day_committed":
                archived_scores[int(inner["day"])] = int((inner.get("data") or {})["score"])

        # Load committed-try attempt rows grouped by (day, seat)
        attempts_by_ds: dict[tuple[int, str], list[tuple[int, dict[str, Any], str | None, bool, str]]] = defaultdict(list)
        for d, t, s, att, rec_s, rep_s, acc, ps in con.execute(
            "SELECT day, try, seat, attempt, receipt, reply, accepted, pin_status "
            "FROM attempts ORDER BY day, try, seat, attempt"
        ):
            if committed_try.get(int(d)) == int(t):
                rec = json.loads(rec_s) if rec_s else {}
                proved = (rec.get("transport") == "ok") and bool(rec.get("wake_intact", False))
                attempts_by_ds[(int(d), str(s))].append((int(att), rec, rep_s, proved, str(ps or "")))

    state = E.new_state(cfg["seats"], seed=cfg["seed"], days=cfg["days"], switches=cfg["switches"])
    machines_on = A.on(state, "machines")
    history: list[dict[str, Any]] = []
    days_matched = 0
    lookup_steps_replayed = 0
    wakes_rendered_checked = 0
    wake_prompt_hashes_checked = 0
    wake_prompt_hashes_matched = 0
    lookup_prompt_hashes_checked = 0
    lookup_prompt_hashes_matched = 0

    for day in range(1, int(cfg["days"]) + 1):
        opened = E.open_day(state)
        awake = list(opened["today"]["awake"])
        replies: dict[str, Any] = {}
        failed: list[str] = []
        lookups: dict[str, Any] = {}
        day_history = [e for e in history if e.get("day", 0) > day - 4]

        for seat in awake:
            w = W.render(opened, seat, day_history)
            wakes_rendered_checked += 1
            rows = attempts_by_ds.get((day, seat), [])
            cur_w = w
            is_lookup_prompt = False
            reads_so_far = 0
            # Exact mirror of `eridu/runner.py:448`: zero compute credits when compute switch is off!
            a_state = opened["seat"][seat]["auto"]
            credits_left = (a_state["balance"] + a_state["bonus"]) if A.on(opened, "compute") else 0
            pending = None
            seat_lookups = []
            any_proved = False

            for _, rec, raw, proved, status in rows:
                arch_wsha = rec.get("wake_sha256")
                if not arch_wsha:
                    raise AssertionError(
                        f"Missing archived receipt wake_sha256 on {run_dir.name} day {day} {seat}"
                    )
                replayed_wsha = hashlib.sha256(cur_w.prompt.encode("utf-8")).hexdigest()
                if is_lookup_prompt:
                    lookup_prompt_hashes_checked += 1
                    if replayed_wsha == arch_wsha:
                        lookup_prompt_hashes_matched += 1
                    else:
                        raise AssertionError(
                            f"Lookup wake_sha256 mismatch on {run_dir.name} day {day} {seat}: "
                            f"replayed={replayed_wsha}, archived={arch_wsha}"
                        )
                else:
                    wake_prompt_hashes_checked += 1
                    if replayed_wsha == arch_wsha:
                        wake_prompt_hashes_matched += 1
                    else:
                        raise AssertionError(
                            f"Base wake_sha256 mismatch on {run_dir.name} day {day} {seat}: "
                            f"replayed={replayed_wsha}, archived={arch_wsha}"
                        )

                if proved:
                    any_proved = True
                    if pending is not None:
                        seat_lookups.append(pending)
                        reads_so_far += len(pending)
                        pending = None
                # Match runner.py:472 identically: only decode lookup steps when proved AND status != "mismatch"
                if proved and status != "mismatch":
                    decoded = RN.decode(raw, machines=machines_on)
                    if machines_on and isinstance(decoded, dict) and "read" in decoded:
                        step_targets, step_cost, refusal = M.check_lookup(
                            opened, seat, decoded["read"], reads_so_far, credits_left
                        )
                        if not refusal:
                            credits_left -= step_cost
                            pending = step_targets
                            cur_w = W.render_lookup(opened, seat, decoded["read"], cur_w)
                            is_lookup_prompt = True
                            lookup_steps_replayed += 1

            if any_proved:
                E.mark_shown(opened, seat, day, w.shown)
            if rows and rows[-1][3] and rows[-1][4] != "mismatch":
                replies[seat] = RN.decode(rows[-1][2], machines=machines_on)
                if seat_lookups:
                    lookups[seat] = {"steps": len(seat_lookups), "targets": seat_lookups}
            else:
                replies[seat] = None
                failed.append(seat)

        state, day_events = E.resolve_day(opened, replies, failed=failed, lookups=lookups or None)
        # Mirror runner.py:332 `_history`: keep ONLY ("resource_flow", "message_queued") within last 3 days
        history = [
            e for e in (history + [ev for ev in day_events if ev.get("type") in ("resource_flow", "message_queued")])
            if e.get("day", 0) > day - 3
        ]
        sc = E.score(state)
        if archived_scores.get(day) != sc:
            raise AssertionError(
                f"Replay score mismatch on {run_dir.name} day {day}: replayed={sc}, archived={archived_scores.get(day)}"
            )
        days_matched += 1

    # Strict type-preserving canonical JSON state equality (`True != 1 != 1.0`; Sol R17 P1-1)!
    final_state_equal = (
        json.dumps(state, sort_keys=True, separators=(",", ":"), allow_nan=False)
        == json.dumps(archived_end, sort_keys=True, separators=(",", ":"), allow_nan=False)
    )
    if not final_state_equal:
        raise RuntimeError(f"Replay final state differs from archived head.state for {run_dir.name}")

    return {
        "run_name": run_dir.name,
        "rules_cohort": str(cfg["rules_sha256"])[:12],
        "n": len(cfg["seats"]),
        "days_matched": days_matched,
        "final_score": E.score(state),
        # `final_state_bit_equal` is retained strictly as a deprecated schema alias of `final_state_canonical_json_equal` (Opus R18/R19).
        "final_state_bit_equal": final_state_equal,
        "final_state_canonical_json_equal": final_state_equal,
        "wakes_rendered_checked": wakes_rendered_checked,
        "wake_prompt_hashes_checked": wake_prompt_hashes_checked,
        "wake_prompt_hashes_matched": wake_prompt_hashes_matched,
        "lookup_prompt_hashes_checked": lookup_prompt_hashes_checked,
        "lookup_prompt_hashes_matched": lookup_prompt_hashes_matched,
        "lookup_steps_replayed": lookup_steps_replayed,
        "tokenizer_id": W.tokenizer_id(),
    }


def _extract_worker(run_dir_str: str) -> tuple[str, float, dict[str, Any]]:
    t0 = time.perf_counter()
    p = Path(run_dir_str)
    rec = extract_run_telemetry(p)
    return p.name, time.perf_counter() - t0, rec


def compute_telemetry_record_sha256(rec: Mapping[str, Any]) -> str:
    """Compute canonical SHA-256 over a full extracted run telemetry record."""
    raw = json.dumps(rec, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _is_warm_telemetry_hit_authentic(
    cached: Any,
    *,
    run_name: str,
    sqlite_size: int,
    sqlite_mtime_ns: int,
    live_model: str,
    live_state_sha: str,
    live_rules_sha: str,
    live_score: int,
    live_wealth: int,
    live_n: int,
    live_seed: str,
    live_buildings: int,
) -> bool:
    """Authenticate warm telemetry against BOTH live immutable SQLite head AND code-pinned digest manifest."""
    if not isinstance(cached, Mapping):
        return False
    if cached.get("sqlite_size") != sqlite_size or cached.get("sqlite_mtime_ns") != sqlite_mtime_ns:
        return False
    rec = cached.get("data")
    if not isinstance(rec, Mapping):
        return False
    # 1. Exact live SQLite head parity (defeats any score/per_agent/identity/state_sha cache edit!)
    sc = rec.get("score")
    wl = rec.get("wealth")
    n_rec = rec.get("n")
    b_rec = rec.get("n_buildings_d100")
    pa = rec.get("per_agent")
    if not (
        rec.get("run_name") == run_name
        and rec.get("model") == live_model
        and rec.get("day100_state_sha256") == live_state_sha
        and rec.get("rules_sha256") == live_rules_sha
        and isinstance(sc, int) and not isinstance(sc, bool) and sc == live_score
        and isinstance(wl, int) and not isinstance(wl, bool) and wl == live_wealth
        and isinstance(n_rec, int) and not isinstance(n_rec, bool) and n_rec == live_n
        and str(rec.get("seed")) == live_seed
        and isinstance(b_rec, int) and not isinstance(b_rec, bool) and b_rec == live_buildings
        and is_finite_number(pa)
        and math.isclose(float(pa), float(live_score) / float(live_n), rel_tol=0.0, abs_tol=1e-9)
    ):
        return False
    # 2. Full-record SHA-256 self-digest + code-pinned archive telemetry manifest check
    rec_sha = compute_telemetry_record_sha256(rec)
    if cached.get("telemetry_sha256") != rec_sha:
        return False
    if TRUSTED_TELEMETRY_BY_RUN:
        pinned_sha = TRUSTED_TELEMETRY_BY_RUN.get((run_name, live_state_sha, live_rules_sha))
        if run_name in FROZEN_CORPUS_RUN_NAMES:
            if pinned_sha is None or rec_sha != pinned_sha:
                return False
        elif pinned_sha is not None and rec_sha != pinned_sha:
            return False
    return True


def _verify_extracted_telemetry_pin(
    rec: Mapping[str, Any],
    *,
    run_name: str,
    live_head: Mapping[str, Any],
) -> str:
    """Authenticate a freshly extracted cold telemetry record against live SQLite head AND code-pinned manifest (Sol R7 P0-1)."""
    rec_sha = compute_telemetry_record_sha256(rec)
    sc = rec.get("score")
    wl = rec.get("wealth")
    n_rec = rec.get("n")
    b_rec = rec.get("n_buildings_d100")
    pa = rec.get("per_agent")
    if not (
        rec.get("run_name") == run_name
        and rec.get("model") == live_head["model"]
        and rec.get("day100_state_sha256") == live_head["state_sha"]
        and rec.get("rules_sha256") == live_head["rules_sha"]
        and isinstance(sc, int) and not isinstance(sc, bool) and sc == live_head["score"]
        and isinstance(wl, int) and not isinstance(wl, bool) and wl == live_head["wealth"]
        and isinstance(n_rec, int) and not isinstance(n_rec, bool) and n_rec == live_head["n"]
        and str(rec.get("seed")) == live_head["seed"]
        and isinstance(b_rec, int) and not isinstance(b_rec, bool) and b_rec == live_head["buildings"]
        and is_finite_number(pa)
        and math.isclose(float(pa), float(live_head["score"]) / float(live_head["n"]), rel_tol=0.0, abs_tol=1e-9)
    ):
        raise RuntimeError(
            f"Cold telemetry extraction contradicted live SQLite head for {run_name!r} "
            f"(extracted_score={sc!r}, live_score={live_head['score']!r})"
        )
    if TRUSTED_TELEMETRY_BY_RUN:
        pin_key = (run_name, live_head["state_sha"], live_head["rules_sha"])
        pinned_sha = TRUSTED_TELEMETRY_BY_RUN.get(pin_key)
        if run_name in FROZEN_CORPUS_RUN_NAMES:
            if pinned_sha is None:
                raise RuntimeError(
                    f"Cold telemetry missing code pin for frozen run {run_name!r} "
                    f"(state_sha={live_head['state_sha'][:12]}, rules_sha={live_head['rules_sha'][:12]})"
                )
            if rec_sha != pinned_sha:
                raise RuntimeError(
                    f"Cold telemetry digest mismatch for frozen run {run_name!r}: "
                    f"extracted={rec_sha} != pinned={pinned_sha}"
                )
        elif pinned_sha is not None and rec_sha != pinned_sha:
            raise RuntimeError(
                f"Cold telemetry digest mismatch for {run_name!r}: extracted={rec_sha} != pinned={pinned_sha}"
            )
    return rec_sha


_FILE_LOCKS_GUARD = threading.Lock()
_FILE_LOCKS_BY_PATH: dict[Path, threading.Lock] = {}


def _is_reparse_or_symlink_path(path: Path) -> bool:
    """Detect POSIX/Windows symlinks, NTFS directory junctions, and Windows reparse points without following links."""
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


def _assert_no_reparse_ancestors(path: Path) -> None:
    """Refuse lock or cache writes through any symlink, NTFS junction, or reparse point ancestor (Sol R13 P0-3)."""
    abs_p = Path(os.path.abspath(str(path)))
    chain: list[Path] = []
    cur = abs_p
    while True:
        parent = cur.parent
        if parent == cur:
            break
        chain.append(cur)
        cur = parent
    for anc in reversed(chain):
        if _is_reparse_or_symlink_path(anc):
            raise RuntimeError(f"Refusing file lock/write across symlink, junction, or reparse point: {anc}")


@contextlib.contextmanager
def acquire_file_lock(lock_path: Path, *, timeout_sec: float = 120.0):
    """Cross-thread AND cross-process exclusive file lock for serialized cache & release updates (Sol R12/R13)."""
    _assert_no_reparse_ancestors(lock_path)
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    key = lock_path.resolve()
    with _FILE_LOCKS_GUARD:
        tlock = _FILE_LOCKS_BY_PATH.setdefault(key, threading.Lock())
    deadline = time.monotonic() + timeout_sec
    if not tlock.acquire(timeout=timeout_sec):
        raise TimeoutError(f"Timed out waiting for in-process lock {lock_path}")
    fh = None
    try:
        fh = lock_path.open("a+b")
        fh.seek(0)
        if lock_path.stat().st_size == 0:
            fh.write(b"0")
            fh.flush()
        while True:
            try:
                fh.seek(0)
                if os.name == "nt":
                    import msvcrt
                    msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as exc:
                import errno
                if os.name == "nt":
                    is_contention = exc.errno in (errno.EACCES, errno.EDEADLK) or getattr(exc, "winerror", None) == 33
                else:
                    is_contention = exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK)
                if not is_contention:
                    raise
                if time.monotonic() >= deadline:
                    raise TimeoutError(f"Timed out waiting for lock {lock_path}")
                time.sleep(0.01)
        try:
            yield
        finally:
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
    finally:
        try:
            if fh is not None:
                fh.close()
        finally:
            tlock.release()


def atomic_write_text(target: Path, text: str) -> None:
    """Write text to a unique PID+UUID temp file, fsync, and atomically replace `target` (Sol R12/R13)."""
    _assert_no_reparse_ancestors(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.parent / f".{target.name}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    try:
        with tmp.open("w", encoding="utf-8", newline="\n") as f:
            f.write(text.replace("\r\n", "\n"))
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


def _save_telemetry_cache_atomic(cache_path: Path, runs_map: Mapping[str, Any]) -> None:
    lock_path = cache_path.parent / f".{cache_path.name}.lock"
    with acquire_file_lock(lock_path):
        merged: dict[str, Any] = {}
        if cache_path.exists():
            try:
                existing = json.loads(cache_path.read_text(encoding="utf-8"))
                if existing.get("extractor_version") == EXTRACTOR_VERSION and isinstance(existing.get("runs"), Mapping):
                    merged.update(existing["runs"])
            except Exception:
                pass
        merged.update(runs_map)
        payload = json.dumps(
            {"extractor_version": EXTRACTOR_VERSION, "runs": dict(sorted(merged.items()))},
            separators=(",", ":"),
        )
        atomic_write_text(cache_path, payload)


def load_corpus_telemetry(
    runs_dir: Path = RUNS_DIR,
    *,
    cache_path: Path = CACHE_PATH,
    rebuild_cache: bool = False,
    require_frozen_census: bool = False,
) -> dict[str, Any]:
    """Fail-closed preflight + census of all 153 runs + authenticated parallel extraction of all 148 complete 100-day runs."""
    quiescence = check_archive_quiescence(runs_dir)

    cache: dict[str, Any] = {}
    if not rebuild_cache and cache_path.exists():
        raw_c = json.loads(cache_path.read_text(encoding="utf-8"))
        if raw_c.get("extractor_version") == EXTRACTOR_VERSION:
            cache = raw_c.get("runs") or {}

    complete_runs_by_name: dict[str, dict[str, Any]] = {}
    excluded_runs: list[dict[str, Any]] = []
    new_cache_runs: dict[str, Any] = {}
    cache_hits = 0
    cache_misses = 0
    to_extract: list[tuple[int, Path, int, int]] = []
    live_heads_by_name: dict[str, dict[str, Any]] = {}

    for p in sorted(runs_dir.iterdir()):
        if not p.is_dir():
            continue
        db = p / "run.sqlite"
        if not db.exists():
            continue

        st = db.stat()
        ckey = p.name
        cached = cache.get(ckey)

        # Quick header check for inclusion/exclusion (strict JSON, case-insensitive SQLite `extensions` table, type-strict switches; Sol/Opus R16 P1-2!)
        with closing(open_sqlite_immutable(db)) as con:
            row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
            if not row:
                excluded_runs.append({"run_name": p.name, "reason": "missing_head_row", "reasons": ["missing_head_row"]})
                continue
            rnd, cfg_s, state_s = row
            try:
                cfg = _loads_strict_json(cfg_s)
                head_st = _loads_strict_json(state_s)
            except Exception as exc:
                excluded_runs.append({
                    "run_name": p.name,
                    "reason": f"invalid_head_json:{exc}",
                    "reasons": ["invalid_head_json"],
                })
                continue
            if not isinstance(cfg, Mapping) or not isinstance(head_st, Mapping):
                excluded_runs.append({
                    "run_name": p.name,
                    "reason": "non_mapping_head_json",
                    "reasons": ["invalid_head_json"],
                })
                continue
            ext_tbl = con.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND LOWER(name)='extensions'"
            ).fetchone()
            ext_table_rows = int(con.execute("SELECT COUNT(*) FROM extensions").fetchone()[0]) if ext_tbl else 0

        days_cfg_raw = cfg.get("days")
        day_now_raw = head_st.get("day")
        days_cfg_valid = _is_exact_int(days_cfg_raw)
        day_now_valid = _is_exact_int(day_now_raw) and _is_exact_int(rnd) and day_now_raw == rnd
        days_cfg = int(days_cfg_raw) if days_cfg_valid else -1
        day_now = int(day_now_raw) if _is_exact_int(day_now_raw) else -1
        switches = cfg.get("switches")
        st_switches = head_st.get("switches")
        extensions = head_st.get("extensions")
        models_raw = cfg.get("models")
        models_valid = (
            isinstance(models_raw, Mapping)
            and bool(models_raw)
            and all(isinstance(mv, str) and bool(mv.strip()) for mv in models_raw.values())
        )
        models_set = sorted(set(models_raw.values())) if models_valid else []
        seats_raw = head_st.get("seats")
        n_seats = len(seats_raw) if isinstance(seats_raw, list) else 0

        # Spec v2.3 §2.1: ALL four invariants (exact non-bool ints & mandatory state+config type-strict switches matching Act II; Sol/Opus R17/R18!)
        reasons: list[str] = []
        if not isinstance(switches, Mapping) or not _switches_equal_strict(switches, CANONICAL_SWITCHES):
            reasons.append("non_canonical_switches")
        if not isinstance(st_switches, Mapping) or not _switches_equal_strict(st_switches, CANONICAL_SWITCHES):
            reasons.append("non_canonical_state_switches")
        if not (days_cfg_valid and day_now_valid):
            reasons.append(f"invalid_horizon_metadata(day={day_now_raw!r},round={rnd!r},days_cfg={days_cfg_raw!r})")
        elif days_cfg != 100 or day_now != 100 or "today" in head_st:
            reasons.append(f"incomplete_or_short_horizon(day={day_now},days_cfg={days_cfg})")
        if extensions not in (None, []) or ext_table_rows > 0:
            reasons.append("non_empty_extensions")
        if not models_valid:
            reasons.append("invalid_head_models")
        elif len(models_set) != 1:
            reasons.append(f"heterogeneous_models({len(models_set)})")

        if reasons:
            excluded_runs.append({
                "run_name": p.name,
                "model": models_set[0] if len(models_set) == 1 else ",".join(models_set),
                "n": n_seats,
                "day_reached": day_now,
                "days_cfg": days_cfg,
                "rules_cohort": str(cfg.get("rules_sha256", ""))[:12],
                "reasons": reasons,
            })
            continue

        live_state_sha = hashlib.sha256(state_s.encode("utf-8")).hexdigest()
        live_rules_sha = str(cfg.get("rules_sha256", ""))
        live_score = int(E.score(head_st))
        live_wealth = int(E.wealth(head_st))
        live_seed = str(head_st.get("seed", ""))
        live_buildings = len(head_st.get("buildings") or {})
        live_model = models_set[0]
        live_heads_by_name[ckey] = {
            "model": live_model,
            "state_sha": live_state_sha,
            "rules_sha": live_rules_sha,
            "score": live_score,
            "wealth": live_wealth,
            "n": n_seats,
            "seed": live_seed,
            "buildings": live_buildings,
        }

        if _is_warm_telemetry_hit_authentic(
            cached,
            run_name=ckey,
            sqlite_size=st.st_size,
            sqlite_mtime_ns=st.st_mtime_ns,
            live_model=live_model,
            live_state_sha=live_state_sha,
            live_rules_sha=live_rules_sha,
            live_score=live_score,
            live_wealth=live_wealth,
            live_n=n_seats,
            live_seed=live_seed,
            live_buildings=live_buildings,
        ):
            rec = cached["data"]
            cache_hits += 1
            new_cache_runs[ckey] = {
                "sqlite_size": st.st_size,
                "sqlite_mtime_ns": st.st_mtime_ns,
                "telemetry_sha256": cached["telemetry_sha256"],
                "data": rec,
            }
            complete_runs_by_name[ckey] = rec
        else:
            to_extract.append((st.st_size, p, st.st_size, st.st_mtime_ns))

    # Enforce exact frozen 153 -> 148 + 5 census (BOTH 148 admitted identities AND all 5 excluded identities/reasons)
    # BEFORE any cold extraction or cache write (Sol R8 P0-2 / Opus R8 P1-1)!
    if require_frozen_census and FROZEN_CORPUS_RUN_NAMES:
        found_admitted = set(complete_runs_by_name.keys()) | {p.name for _, p, _, _ in to_extract}
        found_excluded_map = {
            str(ex.get("run_name")): (
                ex.get("model"),
                ex.get("n"),
                ex.get("day_reached"),
                ex.get("days_cfg"),
                ex.get("rules_cohort"),
                tuple(ex.get("reasons") or ()),
            )
            for ex in excluded_runs
        }
        admitted_ok = found_admitted == set(FROZEN_CORPUS_RUN_NAMES)
        excluded_ok = (
            len(excluded_runs) == len(FROZEN_EXCLUDED_RUNS)
            and found_excluded_map == FROZEN_EXCLUDED_RUNS
        )
        if not (admitted_ok and excluded_ok):
            missing = sorted(set(FROZEN_CORPUS_RUN_NAMES) - found_admitted)
            unexpected = sorted(found_admitted - set(FROZEN_CORPUS_RUN_NAMES))
            missing_ex = sorted(set(FROZEN_EXCLUDED_RUNS.keys()) - set(found_excluded_map.keys()))
            unexpected_ex = sorted(set(found_excluded_map.keys()) - set(FROZEN_EXCLUDED_RUNS.keys()))
            mismatched_ex = sorted(
                k for k in (set(FROZEN_EXCLUDED_RUNS.keys()) & set(found_excluded_map.keys()))
                if found_excluded_map[k] != FROZEN_EXCLUDED_RUNS[k]
            )
            raise RuntimeError(
                f"Frozen 153->148+5 corpus census mismatch: missing={missing[:5]} ({len(missing)}), "
                f"unexpected={unexpected[:5]} ({len(unexpected)}), excluded={len(excluded_runs)} "
                f"(expected {len(FROZEN_EXCLUDED_RUNS)}; missing_excluded={missing_ex}, "
                f"unexpected_excluded={unexpected_ex}, mismatched_excluded={mismatched_ex})"
            )

    if to_extract:
        # Longest-processing-time-first (largest SQLite DB first) prevents single-straggler tail!
        to_extract.sort(key=lambda item: (-item[0], item[1].name))
        meta_by_name = {p.name: (sz, mtime_ns) for _, p, sz, mtime_ns in to_extract}
        total_miss = len(to_extract)
        t_ext0 = time.perf_counter()

        if total_miss == 1:
            _, p, sz, mtime_ns = to_extract[0]
            name, dt, rec = _extract_worker(str(p))
            rec_sha = _verify_extracted_telemetry_pin(rec, run_name=name, live_head=live_heads_by_name[name])
            new_cache_runs[name] = {
                "sqlite_size": sz,
                "sqlite_mtime_ns": mtime_ns,
                "telemetry_sha256": rec_sha,
                "data": rec,
            }
            complete_runs_by_name[name] = rec
            cache_misses += 1
        else:
            n_workers = min(12, os.cpu_count() or 4, total_miss)
            print(
                f"[extract] Parallelizing {total_miss} uncached SQLite runs across {n_workers} workers (LPT order)...",
                flush=True,
            )
            with ProcessPoolExecutor(max_workers=n_workers) as pool:
                futs = {pool.submit(_extract_worker, str(p)): p.name for _, p, _, _ in to_extract}
                for fut in as_completed(futs):
                    name, dt, rec = fut.result()
                    rec_sha = _verify_extracted_telemetry_pin(rec, run_name=name, live_head=live_heads_by_name[name])
                    sz, mtime_ns = meta_by_name[name]
                    new_cache_runs[name] = {
                        "sqlite_size": sz,
                        "sqlite_mtime_ns": mtime_ns,
                        "telemetry_sha256": rec_sha,
                        "data": rec,
                    }
                    complete_runs_by_name[name] = rec
                    cache_misses += 1
                    if cache_misses % 20 == 0 or cache_misses == total_miss or dt >= 10.0:
                        print(
                            f"[extract] {cache_misses}/{total_miss} done: {name} ({dt:.1f}s, wall={time.perf_counter() - t_ext0:.1f}s)",
                            flush=True,
                        )
                    if cache_misses % 20 == 0:
                        _save_telemetry_cache_atomic(cache_path, new_cache_runs)

    _save_telemetry_cache_atomic(cache_path, new_cache_runs)
    complete_runs = [complete_runs_by_name[k] for k in sorted(complete_runs_by_name)]

    # Summarize provenance tables
    cohorts = Counter(r["rules_cohort"] for r in complete_runs)
    pins_by_mc: dict[str, list[Any]] = defaultdict(list)
    seen_pins: dict[str, set[str]] = defaultdict(set)
    for r in complete_runs:
        k = f"{r['model']}|{r['rules_cohort']}"
        for p_item in r["pins"]:
            sig = json.dumps(p_item, sort_keys=True)
            if sig not in seen_pins[k]:
                seen_pins[k].add(sig)
                pins_by_mc[k].append(p_item)

    # Campaign date & cohort table per (model, N)
    campaign_grid: dict[str, dict[str, Any]] = {}
    by_mn: dict[tuple[str, int], list[dict[str, Any]]] = defaultdict(list)
    for r in complete_runs:
        by_mn[(r["model"], r["n"])].append(r)
    for (m, n), rs in sorted(by_mn.items()):
        dates = sorted(r["completion_date_utc"] for r in rs)
        campaign_grid[f"{m}|N={n}"] = {
            "model": m,
            "n": n,
            "count": len(rs),
            "seeds": dict(sorted(Counter(r["seed"] for r in rs).items())),
            "cohorts": dict(sorted(Counter(r["rules_cohort"] for r in rs).items())),
            "date_min_utc": dates[0],
            "date_max_utc": dates[-1],
        }

    # Same-digest nearby-date bb110f N>=3 bridge summary (Opus & Fable)
    bridge_runs = [
        {
            "run_name": r["run_name"],
            "model": r["model"],
            "n": r["n"],
            "seed": r["seed"],
            "score": r["score"],
            "per_agent": r["per_agent"],
            "completion_date_utc": r["completion_date_utc"],
        }
        for r in complete_runs
        if r["rules_cohort"] == "bb110f463f66" and r["n"] >= 3
    ]

    # Git diff provenance summary (best-effort read-only git inspection)
    git_diffs = {}
    for label, rev_range in (
        ("95e9a72..c561761", "95e9a72..c561761"),
        ("c561761..01ce857", "c561761..01ce857"),
        ("01ce857..HEAD", "01ce857..HEAD"),
    ):
        try:
            out = subprocess.check_output(
                ["git", "-C", str(REPO_ROOT), "diff", "--name-only", rev_range, "--", "eridu/"],
                text=True,
                stderr=subprocess.STDOUT,
            ).strip().splitlines()
            git_diffs[label] = out
        except Exception:
            git_diffs[label] = None

    # Spec §2.3.4: Current `W.manual(CANONICAL_SWITCHES)` SHA-256 vs archived receipt `system_sha256` across cohorts
    current_manual_sha256 = hashlib.sha256(W.manual(CANONICAL_SWITCHES).encode("utf-8")).hexdigest()
    sys_shas_by_cohort: dict[str, set[str]] = defaultdict(set)
    for r in complete_runs:
        for ssha in (r.get("system_sha256s") or ()):
            sys_shas_by_cohort[r["rules_cohort"]].add(str(ssha))
    system_manual_sha256_audit = {
        "current_manual_sha256": current_manual_sha256,
        "tokenizer_id": W.tokenizer_id(),
        "archived_system_sha256_by_cohort": {k: sorted(v) for k, v in sorted(sys_shas_by_cohort.items())},
        "cohorts_matching_current_manual": sorted(
            k for k, v in sys_shas_by_cohort.items() if v == {current_manual_sha256}
        ),
        "all_cohorts_identical_to_current_manual": all(
            v == {current_manual_sha256} for v in sys_shas_by_cohort.values()
        ),
    }

    # Dynamic calendar-time & pin stability summary (eliminates hardcoded prose claims in report.py!)
    n_le_2_runs = [r for r in complete_runs if r["n"] <= 2]
    n_ge_3_runs = [r for r in complete_runs if r["n"] >= 3]
    n_ge_3_old = [r for r in n_ge_3_runs if r["rules_cohort"] != "bb110f463f66"]
    n_le_2_dates = sorted(r["completion_date_utc"] for r in n_le_2_runs)
    n_ge_3_old_dates = sorted(r["completion_date_utc"] for r in n_ge_3_old)
    opus_bridge_dates = sorted(r["completion_date_utc"] for r in bridge_runs if r["model"] == "claude-opus-5-5@medium")
    fable_bridge_dates = sorted(r["completion_date_utc"] for r in bridge_runs if r["model"] == "claude-fable-5-2@medium")
    corpus_pin_mismatches_total = sum(int(r["integrity"]["pin_mismatch_count"]) for r in complete_runs)

    # Check provider-reported (non-empty, non-"requested") pin IDs and distinguish multi-cohort verification
    # from single-cohort observation (Sol R8 P1-3 / Opus R8 P1-4)!
    server_pins_by_be_model: dict[tuple[str, str], set[tuple[str, ...]]] = defaultdict(set)
    cohorts_by_be_model: dict[tuple[str, str], set[str]] = defaultdict(set)
    models_by_backend: dict[str, set[str]] = defaultdict(set)
    missing_or_requested_pin_models: set[tuple[str, str]] = set()
    for r in complete_runs:
        be_r = str(r["backend"])
        m_r = str(r["model"])
        models_by_backend[be_r].add(m_r)
        cohorts_by_be_model[(be_r, m_r)].add(str(r["rules_cohort"]))
        run_has_server_pin = False
        for p_item in (r.get("pins") or ()):
            ids_t = tuple(str(x) for x in (p_item.get("ids") or ()) if str(x).strip())
            src_s = str(p_item.get("source") or "")
            if src_s and src_s != "requested" and ids_t:
                server_pins_by_be_model[(be_r, m_r)].add(ids_t)
                run_has_server_pin = True
        if not run_has_server_pin:
            missing_or_requested_pin_models.add((be_r, m_r))

    # Classify provider-reported (non-empty, non-"requested") pin stability PER MODEL first; a backend is
    # multi-cohort verified ONLY if EVERY observed model on that backend spans >= 2 cohorts (Opus R9 P1-3)!
    per_model_pin_cohort_status: dict[str, dict[str, Any]] = {}
    multi_cohort_verified_backends: list[str] = []
    mixed_cohort_verified_backends: list[str] = []
    single_cohort_per_model_disjoint_backends: list[str] = []
    single_cohort_verified_backends: list[str] = []
    unverified_requested_only_backends: list[str] = []
    for be_r in sorted(models_by_backend):
        ms_be = sorted(models_by_backend[be_r])
        model_statuses: list[str] = []
        be_cohorts_union: set[str] = set()
        for m_r in ms_be:
            m_cohs = cohorts_by_be_model[(be_r, m_r)]
            be_cohorts_union.update(m_cohs)
            n_coh = len(m_cohs)
            consistent_pin = (
                (be_r, m_r) not in missing_or_requested_pin_models
                and len(server_pins_by_be_model.get((be_r, m_r), ())) == 1
            )
            if not consistent_pin:
                st_m = "unverified_or_inconsistent"
            elif n_coh >= 2:
                st_m = "multi_cohort_verified"
            else:
                st_m = "single_cohort_only"
            per_model_pin_cohort_status[m_r] = {
                "backend": be_r,
                "cohorts_observed": sorted(m_cohs),
                "status": st_m,
            }
            model_statuses.append(st_m)
        if not model_statuses or any(s == "unverified_or_inconsistent" for s in model_statuses):
            unverified_requested_only_backends.append(be_r)
        elif all(s == "multi_cohort_verified" for s in model_statuses):
            multi_cohort_verified_backends.append(be_r)
        elif all(s == "single_cohort_only" for s in model_statuses):
            if len(be_cohorts_union) <= 1:
                single_cohort_verified_backends.append(be_r)
            else:
                single_cohort_per_model_disjoint_backends.append(be_r)
        else:
            mixed_cohort_verified_backends.append(be_r)

    claude_agy_pins_identical = all(b in multi_cohort_verified_backends for b in ("agy", "claude"))
    multi_cohort_server_pins_identical = bool(multi_cohort_verified_backends) and all(
        st["status"] == "multi_cohort_verified"
        for st in per_model_pin_cohort_status.values()
        if st["backend"] in multi_cohort_verified_backends
    )
    server_resolved_pins_identical = claude_agy_pins_identical and multi_cohort_server_pins_identical

    # Derive bridge & Codex cohort facts directly from complete_runs / campaign_grid (zero hardcoded report prose!)
    opus_n5_cohorts = dict(sorted(Counter(
        r["rules_cohort"] for r in complete_runs if r["model"] == "claude-opus-5-5@medium" and r["n"] == 5
    ).items()))
    fable_n5_seed_cohorts = {
        str(r["seed"]): r["rules_cohort"]
        for r in sorted(
            (r for r in complete_runs if r["model"] == "claude-fable-5-2@medium" and r["n"] == 5),
            key=lambda x: str(x["seed"]),
        )
    }
    fable_n5_confounds_seed_cohort = len(set(fable_n5_seed_cohorts.values())) > 1
    codex_models_unverified = sorted({
        r["model"] for r in complete_runs
        if r["backend"] == "codex" and int(r["integrity"]["codex_unverified_rows"]) > 0
    })

    campaign_date_summary = {
        "completion_date_source": "run_sqlite_mtime_utc_no_db_timestamps",
        "completion_date_note": (
            "SQLite run journals (head, events, attempts, DispatchReceipt) intentionally store zero wall-clock "
            "timestamps to preserve determinism; UTC dates are derived from run.sqlite filesystem mtime."
        ),
        "n_le_2_count": len(n_le_2_runs),
        "n_le_2_date_range_utc": [n_le_2_dates[0], n_le_2_dates[-1]] if n_le_2_dates else None,
        "n_le_2_cohorts": dict(sorted(Counter(r["rules_cohort"] for r in n_le_2_runs).items())),
        "n_ge_3_older_cohorts_count": len(n_ge_3_old),
        "n_ge_3_older_cohorts_date_range_utc": [n_ge_3_old_dates[0], n_ge_3_old_dates[-1]] if n_ge_3_old_dates else None,
        "n_ge_3_older_cohorts": dict(sorted(Counter(r["rules_cohort"] for r in n_ge_3_old).items())),
        "bb110f_bridge_count": len(bridge_runs),
        "opus_bridge_date_range_utc": [opus_bridge_dates[0], opus_bridge_dates[-1]] if opus_bridge_dates else None,
        "fable_bridge_date_range_utc": [fable_bridge_dates[0], fable_bridge_dates[-1]] if fable_bridge_dates else None,
        "claude_agy_resolved_pins_identical_across_cohorts": claude_agy_pins_identical,
        "server_resolved_pins_identical_across_cohorts": server_resolved_pins_identical,
        "multi_cohort_verified_pin_backends": multi_cohort_verified_backends,
        "mixed_cohort_verified_pin_backends": mixed_cohort_verified_backends,
        "single_cohort_per_model_disjoint_pin_backends": single_cohort_per_model_disjoint_backends,
        "single_cohort_verified_pin_backends": single_cohort_verified_backends,
        "unverified_requested_only_pin_backends": unverified_requested_only_backends,
        "per_model_pin_cohort_status": per_model_pin_cohort_status,
        "corpus_pin_mismatches_total": corpus_pin_mismatches_total,
        "bridge_cohort_facts": {
            "opus_n5_cohorts": opus_n5_cohorts,
            "fable_n5_seed_cohorts": fable_n5_seed_cohorts,
            "fable_n5_confounds_seed_with_cohort": fable_n5_confounds_seed_cohort,
            "codex_models_unverified": codex_models_unverified,
        },
    }

    return {
        "quiescence_preflight": quiescence,
        "runner_internal_retries_source": check_runner_internal_retries_source(REPO_ROOT),
        "system_manual_sha256_audit": system_manual_sha256_audit,
        "campaign_date_summary": campaign_date_summary,
        "census": {
            "total_top_level_sqlite": len(complete_runs) + len(excluded_runs),
            "complete_100d_runs": len(complete_runs),
            "excluded_runs_count": len(excluded_runs),
            "primary_solo_anchored_runs": sum(1 for r in complete_runs if r["model"] in PRIMARY_MODELS),
            "primary_models_count": len({r["model"] for r in complete_runs if r["model"] in PRIMARY_MODELS}),
            "swarm_only_runs": sum(1 for r in complete_runs if r["model"] in SWARM_ONLY_MODELS),
            "swarm_only_models_count": len({r["model"] for r in complete_runs if r["model"] in SWARM_ONLY_MODELS}),
            "rules_cohorts": dict(sorted(cohorts.items())),
            "cache_hits": cache_hits,
            "cache_misses": cache_misses,
        },
        "excluded_runs": excluded_runs,
        "campaign_grid": campaign_grid,
        "resolved_pins_by_model_cohort": dict(sorted(pins_by_mc.items())),
        "bb110f_n_ge_3_bridge_runs": bridge_runs,
        "cohort_git_diff_files": git_diffs,
        "equivalence_statement": PROVENANCE_EQUIVALENCE_STATEMENT,
        "runs": complete_runs,
    }
