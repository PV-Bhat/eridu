"""Deterministic in-memory `StewardCastle` state-dependent bot reference sweep (Pillar A1).

Runs `eridu.bots.StewardCastle` purely in memory using `eridu.engine` (zero writes to `runs/`,
zero edits to `eridu/_SOURCES`) across `N in {1, 2, 3, 5, 10, 20}` on both:
- LLM-matched seeds `{1, 2}` (primary two-world bot reference + per-world bot ratios)
- Extended seeds `{1, 2, 3, 4, 5}` (5-seed stability check)
and runs the exact zero-residual Pillar A4 accounting engine on every control run.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import statistics
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Mapping, Sequence

from eridu import bots as B
from eridu import engine as E

from . import CANONICAL_RULES_SHA256, CANONICAL_SWITCHES, DOCS_V112_DIR, REPO_ROOT, SWARM_SIZES
from .accounting import compute_accounting
from .controls_manifest import TRUSTED_BOTS_PY_SHA256, TRUSTED_STEWARD_CASTLE_BY_KEY
from .provenance import acquire_file_lock, atomic_write_text
from .stats_util import is_finite_number

CONTROLS_CACHE_PATH = DOCS_V112_DIR / "steward_castle_cache.json"
FROZEN_CONTROL_SEEDS = frozenset({"1", "2", "3", "4", "5"})
CONTROLS_DESCRIPTION = (
    "Policy-specific, state-dependent heuristic bot reference (branches on castle level, "
    "monuments, and multi-seat library publish/import; never builds Great Houses)."
)


def _bots_py_sha256(repo_root: Path = REPO_ROOT) -> str:
    """Line-ending-normalized (LF) SHA-256 of `eridu/bots.py`, matching `eridu/runner.py:85` (Opus R15 P0-1)."""
    return hashlib.sha256((repo_root / "eridu" / "bots.py").read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def _reject_nonfinite_controls(tok: str) -> Any:
    raise ValueError(f"nonfinite_json_constant:{tok}")


def _parse_finite_float_controls(tok: str) -> float:
    val = float(tok)
    if not math.isfinite(val):
        raise ValueError(f"nonfinite_json_float:{tok}")
    return val


def _loads_strict_json_controls(raw: str) -> Any:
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
        parse_constant=_reject_nonfinite_controls,
        parse_float=_parse_finite_float_controls,
    )


def compute_control_record_sha256(rec: Mapping[str, Any]) -> str:
    """Compute canonical SHA-256 over a deterministic `StewardCastle` control record."""
    raw = json.dumps(rec, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _is_control_record_valid(
    rec: Any,
    *,
    expected_n: int,
    expected_seed: str,
    expected_days: int,
    bots_sha: str,
) -> bool:
    """Validate structural invariants, accounting residuals & code-pinned control digest (Sol R7 P0-3)."""
    if not isinstance(rec, Mapping):
        return False
    n_v = rec.get("n")
    sc = rec.get("score")
    wl = rec.get("wealth")
    pa = rec.get("per_agent")
    d_v = rec.get("days")
    if not (
        isinstance(n_v, int) and not isinstance(n_v, bool) and n_v == expected_n
        and str(rec.get("seed")) == str(expected_seed)
        and isinstance(d_v, int) and not isinstance(d_v, bool) and d_v == expected_days
        and isinstance(sc, int) and not isinstance(sc, bool) and sc > 0
        and isinstance(wl, int) and not isinstance(wl, bool)
        and is_finite_number(pa)
        and math.isclose(float(pa), float(sc) / float(expected_n), rel_tol=0.0, abs_tol=1e-9)
    ):
        return False
    acct = rec.get("accounting")
    inv = acct.get("invariants") if isinstance(acct, Mapping) else None
    if not isinstance(inv, Mapping):
        return False
    if (
        inv.get("city_residual") != 0
        or inv.get("max_seat_residual") != 0
        or inv.get("max_project_escrow_residual") != 0
    ):
        return False
    key = (expected_n, str(expected_seed), expected_days)
    is_frozen_control = (
        expected_days == 100
        and expected_n in SWARM_SIZES
        and str(expected_seed) in FROZEN_CONTROL_SEEDS
    )
    if is_frozen_control:
        if bots_sha != TRUSTED_BOTS_PY_SHA256:
            return False
        pinned_sha = TRUSTED_STEWARD_CASTLE_BY_KEY.get(key)
        if pinned_sha is None:
            return False
        if compute_control_record_sha256(rec) != pinned_sha:
            return False
    elif key in TRUSTED_STEWARD_CASTLE_BY_KEY:
        if bots_sha != TRUSTED_BOTS_PY_SHA256 or compute_control_record_sha256(rec) != TRUSTED_STEWARD_CASTLE_BY_KEY[key]:
            return False
    return True


def _steward_worker(args: tuple[int, str, int]) -> tuple[int, str, float, dict[str, Any]]:
    n_seats, seed, days = args
    t0 = time.perf_counter()
    rec = run_steward_castle_once(n_seats, seed, days=days)
    return n_seats, seed, time.perf_counter() - t0, rec


def run_steward_castle_once(n_seats: int, seed: str, days: int = 100) -> dict[str, Any]:
    """Execute one deterministic in-memory `StewardCastle` game and reconcile its accounting ledger."""
    seats = [f"Agent-{i}" for i in range(1, n_seats + 1)]
    switches = dict(CANONICAL_SWITCHES)
    state = E.new_state(seats, seed=str(seed), days=days, switches=switches)
    bot_objs = {s: B.StewardCastle(s) for s in seats}
    all_events: list[dict[str, Any]] = []

    for _ in range(days):
        opened = E.open_day(state)
        replies = {}
        for s in opened["today"]["awake"]:
            bot_objs[s].observe(opened, ())
            replies[s] = bot_objs[s].decide(opened)
        state, day_events = E.resolve_day(opened, replies)
        # Engine returns all phase events including open events via day_events; add synthetic day_committed
        all_events.extend(day_events)
        all_events.append({
            "day": state["day"],
            "phase": "close",
            "type": "day_committed",
            "seat": None,
            "data": {"score": E.score(state), "wealth": E.wealth(state)},
        })

    cfg = {"seats": seats, "seed": str(seed), "days": days, "switches": switches}
    acct = compute_accounting(cfg, state, all_events)
    sc = E.score(state)
    return {
        "n": n_seats,
        "seed": str(seed),
        "days": days,
        "score": sc,
        "per_agent": sc / float(n_seats),
        "wealth": E.wealth(state),
        "accounting": {
            "buckets": acct["buckets"],
            "sub_components": acct["sub_components"],
            "monuments_detail": acct["monuments_detail"],
            "invariants": acct["invariants"],
        },
    }


def run_control_sweep(
    sizes: Sequence[int] = SWARM_SIZES,
    matched_seeds: Sequence[str] = ("1", "2"),
    extended_seeds: Sequence[str] = ("1", "2", "3", "4", "5"),
    days: int = 100,
    cache_path: Path | None = CONTROLS_CACHE_PATH,
) -> dict[str, Any]:
    """Run deterministic `StewardCastle` across all sizes and seeds (parallelized, cached & code-pinned)."""
    all_seeds = list(dict.fromkeys(list(matched_seeds) + list(extended_seeds)))
    live_bots_sha = _bots_py_sha256(REPO_ROOT)
    cached_by_key: dict[str, dict[str, Any]] = {}
    if cache_path is not None and cache_path.exists():
        try:
            raw = _loads_strict_json_controls(cache_path.read_text(encoding="utf-8"))
        except Exception as exc:
            sys.stderr.write(f"[v11.2 controls warning] Ignoring unparsable control cache {cache_path}: {exc}\n")
            raw = None
        if (
            isinstance(raw, Mapping)
            and raw.get("rules_sha256") == CANONICAL_RULES_SHA256
            and raw.get("bots_py_sha256") == live_bots_sha
            and raw.get("days") == days
            and isinstance(raw.get("runs"), Mapping)
        ):
            cached_by_key = dict(raw["runs"])

    by_ns: dict[tuple[int, str], dict[str, Any]] = {}
    jobs: list[tuple[int, str, int]] = []
    for n in sizes:
        for s in all_seeds:
            k = f"n{n}_s{s}"
            cand = cached_by_key.get(k)
            if cand is not None and _is_control_record_valid(
                cand, expected_n=n, expected_seed=s, expected_days=days, bots_sha=live_bots_sha
            ):
                by_ns[(n, s)] = cand
            else:
                jobs.append((n, s, days))

    if jobs:
        # Descending by N (LPT order so all N=20 seeds run in parallel immediately!)
        jobs.sort(key=lambda x: (-x[0], x[1]))
        if len(jobs) == 1:
            n, s, dt, rec = _steward_worker(jobs[0])
            if not _is_control_record_valid(
                rec, expected_n=n, expected_seed=s, expected_days=days, bots_sha=live_bots_sha
            ):
                raise RuntimeError(f"Refusing unverified StewardCastle control output for N={n} seed={s} days={days}")
            by_ns[(n, s)] = rec
            cached_by_key[f"n{n}_s{s}"] = rec
        else:
            n_workers = min(12, os.cpu_count() or 4, len(jobs))
            print(
                f"[controls] Running {len(jobs)} deterministic StewardCastle games across {n_workers} workers (LPT order)...",
                flush=True,
            )
            t0 = time.perf_counter()
            done = 0
            with ProcessPoolExecutor(max_workers=n_workers) as pool:
                futs = [pool.submit(_steward_worker, j) for j in jobs]
                for fut in as_completed(futs):
                    n, s, dt, rec = fut.result()
                    if not _is_control_record_valid(
                        rec, expected_n=n, expected_seed=s, expected_days=days, bots_sha=live_bots_sha
                    ):
                        raise RuntimeError(
                            f"Refusing unverified StewardCastle control output for N={n} seed={s} days={days}"
                        )
                    by_ns[(n, s)] = rec
                    cached_by_key[f"n{n}_s{s}"] = rec
                    done += 1
                    if done % 6 == 0 or done == len(jobs) or n >= 10:
                        print(
                            f"[controls] {done}/{len(jobs)} done: N={n} seed={s} score={rec['score']:,} ({dt:.1f}s, wall={time.perf_counter() - t0:.1f}s)",
                            flush=True,
                        )
        if cache_path is not None:
            # Serialize read-merge-write with cross-process lock + unique PID/UUID temp file (Sol R12 P1-4)
            lock_path = cache_path.parent / f".{cache_path.name}.lock"
            with acquire_file_lock(lock_path):
                disk_cached: dict[str, dict[str, Any]] = {}
                if cache_path.exists():
                    try:
                        raw_disk = _loads_strict_json_controls(cache_path.read_text(encoding="utf-8"))
                        if (
                            raw_disk.get("rules_sha256") == CANONICAL_RULES_SHA256
                            and raw_disk.get("bots_py_sha256") == live_bots_sha
                            and raw_disk.get("days") == days
                            and isinstance(raw_disk.get("runs"), Mapping)
                        ):
                            disk_cached = dict(raw_disk["runs"])
                    except Exception as exc:
                        sys.stderr.write(f"[v11.2 controls warning] Ignoring unparsable control cache {cache_path} during merge: {exc}\n")
                        disk_cached = {}
                combined = {**disk_cached, **cached_by_key}
                clean_cached: dict[str, dict[str, Any]] = {}
                for k, rec in sorted(combined.items()):
                    if not isinstance(rec, Mapping):
                        continue
                    rn = rec.get("n")
                    rs = rec.get("seed")
                    if (
                        isinstance(rn, int)
                        and not isinstance(rn, bool)
                        and isinstance(rs, str)
                        and k == f"n{rn}_s{rs}"
                        and _is_control_record_valid(
                            rec, expected_n=rn, expected_seed=rs, expected_days=days, bots_sha=live_bots_sha
                        )
                    ):
                        clean_cached[k] = dict(rec)
                payload = json.dumps(
                    {
                        "rules_sha256": CANONICAL_RULES_SHA256,
                        "bots_py_sha256": live_bots_sha,
                        "days": days,
                        "runs": clean_cached,
                    },
                    separators=(",", ":"),
                )
                atomic_write_text(cache_path, payload)

    runs = [by_ns[(n, s)] for n in sizes for s in all_seeds]

    has_solo_matched = all((1, s) in by_ns for s in matched_seeds)
    has_solo_ext = all((1, s) in by_ns for s in extended_seeds)
    solo_matched_mean = (
        float(statistics.mean(by_ns[(1, s)]["per_agent"] for s in matched_seeds)) if has_solo_matched else None
    )
    solo_ext_mean = (
        float(statistics.mean(by_ns[(1, s)]["per_agent"] for s in extended_seeds)) if has_solo_ext else None
    )

    by_size: dict[str, Any] = {}
    for n in sizes:
        m_pa = [by_ns[(n, s)]["per_agent"] for s in matched_seeds]
        e_pa = [by_ns[(n, s)]["per_agent"] for s in extended_seeds]
        m_mean = float(statistics.mean(m_pa))
        e_mean = float(statistics.mean(e_pa))
        per_world = (
            {
                s: by_ns[(n, s)]["per_agent"] / by_ns[(1, s)]["per_agent"]
                for s in matched_seeds
            }
            if has_solo_matched
            else {}
        )
        # Commission share of bot score across matched seeds
        m_comm_shares = [
            by_ns[(n, s)]["accounting"]["buckets"]["net_commission_surplus"] / by_ns[(n, s)]["score"]
            for s in matched_seeds
        ]
        by_size[str(n)] = {
            "n": n,
            "matched_seeds_mean_per_agent": m_mean,
            "matched_seeds_per_seed": {s: by_ns[(n, s)]["per_agent"] for s in matched_seeds},
            "rho_pooled_two_seed": (m_mean / solo_matched_mean) if solo_matched_mean is not None else None,
            "rho_per_world": per_world,
            "extended_5seed_mean_per_agent": e_mean,
            "rho_pooled_five_seed": (e_mean / solo_ext_mean) if solo_ext_mean is not None else None,
            "matched_commission_share_mean": float(statistics.mean(m_comm_shares)),
            "great_house_count_sum": sum(by_ns[(n, s)]["accounting"]["monuments_detail"]["great_house_count"] for s in all_seeds),
        }

    return {
        "bot_class": "eridu.bots.StewardCastle",
        "bots_py_sha256": live_bots_sha,
        "description": CONTROLS_DESCRIPTION,
        "matched_seeds": list(matched_seeds),
        "extended_seeds": list(extended_seeds),
        "by_size": by_size,
        "runs": runs,
    }
