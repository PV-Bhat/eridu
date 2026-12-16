"""Canonical Replay, Audit Verification, and Viewer/SFT Trace Generator for Evolved E-10 Webs.

Runs a purely LLM-evolved `champion.json` web through the 100% canonical `eridu.runner.play()`
engine + `eridu.audit.audit()` verifier:
  1. Confirms bit-exact agreement between `fast_sim` evolution scores and canonical `eridu.engine`.
  2. Produces canonical `run.sqlite` journals that can be inspected live in the ERiDU Viewer.
  3. Optionally generates multi-seed canonical runs (including optional mid-game wake/sleep
     turns) ready for `tools/extract_sft_traces.py` to create 100% ZERO-HUMAN-CODED SFT
     datasets for Qwen4-35B-A3B distillation!

Usage:
    # Single viewer-ready canonical verification run (100% audit-verified):
    python tools/verify_and_export_evolved.py \
        --champion data/evolve_n10/champion.json \
        --seats 10 --seeds 101 --out-root runs/evolved_replays --prefix evolved-n10-champ
"""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import runner as RN  # noqa: E402
from tools.evolve_e10_webs import _eval_one_seed  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402

LOCKED_EVAL_SEEDS = frozenset({"1", "2", "3", "4"})
CASTLE_SWITCHES = dict(PRESETS["castle"])


class EvolvedWebBackend:
    """Canonical `eridu.runner.play()` backend that executes a purely LLM-evolved E-10 web."""

    def __init__(self, genome: dict, seat: str, seats: list[str], sleep_check_day: int | None = None):
        self.genome = genome
        self.seat = seat
        self.seats = list(seats)
        self.idx = self.seats.index(seat)
        self.sleep_check_day = sleep_check_day
        self._did_day1 = False

    def _build_day1_reply(self) -> dict:
        g = self.genome
        acts = list(g.get("day1_actions") or [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]])
        sigs = list(g.get("signals") or [])
        pols = list(g.get("policies") or [])
        role_variants = g.get("role_variants") or {}
        role_keys = sorted(role_variants.keys()) if isinstance(role_variants, dict) else []
        role_name = "generalist"
        if role_keys:
            role_name = role_keys[self.idx % len(role_keys)]
            rv = role_variants[role_name] or {}
            if rv.get("day1_actions"):
                acts = list(rv["day1_actions"])
            if rv.get("extra_signals"):
                sigs = sigs + list(rv["extra_signals"])
            if rv.get("extra_policies"):
                by_nm = {p["name"]: p for p in pols if isinstance(p, dict) and "name" in p}
                for ep in rv["extra_policies"]:
                    if isinstance(ep, dict) and "name" in ep:
                        by_nm[ep["name"]] = ep
                pols = list(by_nm.values())

        wake_policy = None
        if self.sleep_check_day is not None:
            sigs = sigs + [{
                "name": "sft_checkpoint_tick",
                "kind": "computed",
                "expr": ["==", ["day"], self.sleep_check_day],
            }]
            wake_policy = {
                "signals": ["sft_checkpoint_tick"],
                "from": [],
                "source": "manual",
                "effort": "low",
            }

        mach: dict = {"policies": {"set": pols}}
        if sigs:
            mach["signals"] = {"set": sigs}

        return {
            "note": (
                f"Day 1 ({g.get('id', 'evolved')}, role={role_name}, N={len(self.seats)}): "
                f"install autonomous E-10 policy+signal web ({len(pols)} policies, {len(sigs)} signals) "
                f"and sleep on wake_policy."
            ),
            "actions": acts[:3],
            "settings": {"wake_policy": wake_policy, "machine": mach},
            "sleep": {"until": "wake_policy"},
        }

    def __call__(self, system: str, prompt: str, keys=None) -> tuple[dict, dict]:
        if not self._did_day1:
            self._did_day1 = True
            rep = self._build_day1_reply()
        else:
            rep = {
                "note": "Autonomous E-10 web is healthy and compounding on schedule; no manual edits needed. Returning to sleep.",
                "sleep": {"until": "wake_policy"},
            }
        raw = json.dumps(rep, ensure_ascii=False)
        meta = {
            "seconds": 0.0,
            "returncode": 0,
            "retries": 0,
            "model_requested": f"evolved:{self.genome.get('id', 'champ')}",
            "model_ids": [f"evolved:{self.genome.get('id', 'champ')}"],
            "model_source": "evolved_e10",
            "raw_full": raw,
        }
        return rep, meta


def run_one(
    genome: dict,
    *,
    n_seats: int,
    seed: str,
    days: int,
    run_dir: Path,
    sleep_check_day: int | None = None,
    verify_fast_sim: bool = True,
) -> dict:
    if str(seed) in LOCKED_EVAL_SEEDS:
        raise ValueError(f"Blocked locked eval seed {seed!r} in canonical replay export")
    seats = [f"Agent-{i}" for i in range(1, n_seats + 1)]
    backends = {
        s: EvolvedWebBackend(genome, s, seats, sleep_check_day=sleep_check_day)
        for s in seats
    }
    t0 = time.perf_counter()
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    db_path = run_dir / "run.sqlite"

    RN.play(
        db_path,
        seats,
        str(seed),
        backends,
        days=days,
        workers=1,
        probe=None,
        switches=CASTLE_SWITCHES,
    )
    rep = AU.audit(db_path)
    audit_ok = isinstance(rep, dict) and rep.get("days") == days
    with closing(sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro", uri=True)) as con:
        row = con.execute("SELECT state FROM head WHERE id = 1").fetchone()
        wakes = con.execute("SELECT count(*) FROM attempts WHERE accepted = 1").fetchone()[0]
    state = json.loads(row[0])
    canon_score = E.score(state)

    fast_match = None
    fast_score = None
    if verify_fast_sim and sleep_check_day is None:
        fs = _eval_one_seed(genome, n_seats, str(seed), days)
        fast_score = fs["score"]
        fast_match = (fast_score == canon_score)

    return {
        "run_dir": str(run_dir),
        "seed": str(seed),
        "seats": n_seats,
        "days": days,
        "wakes": wakes,
        "canon_score": canon_score,
        "canon_score_per_agent": round(canon_score / max(1, n_seats), 2),
        "fast_sim_score": fast_score,
        "bit_exact_fast_sim": fast_match,
        "audit_ok": audit_ok,
        "audit_issues": [] if audit_ok else [str(rep)],
        "wall_sec": round(time.perf_counter() - t0, 2),
    }


def _worker_run(job: tuple) -> dict:
    genome, n_seats, sd, days, rd, sleep_check_day, verify_fast_sim = job
    return run_one(
        genome,
        n_seats=n_seats,
        seed=sd,
        days=days,
        run_dir=rd,
        sleep_check_day=sleep_check_day,
        verify_fast_sim=verify_fast_sim,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description="Canonical audit verification & viewer replay for evolved E-10 webs")
    ap.add_argument("--champion", type=Path, required=True)
    ap.add_argument("--seats", type=int, default=10)
    ap.add_argument("--seeds", default="101")
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--out-root", type=Path, default=ROOT / "runs" / "evolved_replays")
    ap.add_argument("--prefix", default="evolved")
    ap.add_argument("--sleep-check-day", type=int, default=None, help="Optional mid-game sleep-only wake day for balanced SFT traces")
    ap.add_argument("--no-fast-check", action="store_true")
    ap.add_argument("--workers", type=int, default=1)
    args = ap.parse_args()

    bundle = json.loads(args.champion.read_text(encoding="utf-8"))
    genome = bundle["genome"]
    seeds: list[str] = []
    for part in args.seeds.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            seeds.extend(str(x) for x in range(int(a), int(b) + 1))
        else:
            seeds.append(part)

    jobs = [
        (
            genome,
            args.seats,
            sd,
            args.days,
            args.out_root / f"{args.prefix}-n{args.seats}-s{sd}",
            args.sleep_check_day,
            not args.no_fast_check,
        )
        for sd in seeds
    ]
    results = []
    if args.workers <= 1 or len(jobs) == 1:
        for j in jobs:
            results.append(_worker_run(j))
    else:
        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            for fut in as_completed([pool.submit(_worker_run, j) for j in jobs]):
                results.append(fut.result())

    for res in sorted(results, key=lambda r: r["run_dir"]):
        rd = Path(res["run_dir"])
        print(
            f"[verify] {rd.name}: canon={res['canon_score']:,} ({res['canon_score_per_agent']:,.1f}/ag) "
            f"wakes={res['wakes']} fast={res['fast_sim_score']} exact={res['bit_exact_fast_sim']} "
            f"audit_ok={res['audit_ok']} ({res['wall_sec']}s)",
            flush=True,
        )
        if not res["audit_ok"]:
            print(f"  AUDIT ISSUES: {res['audit_issues']}", flush=True)


if __name__ == "__main__":
    main()
