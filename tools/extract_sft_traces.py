"""Extract verified Qwen4-35B-A3B SFT / ReST-EM training traces from audited ERiDU `run.sqlite` journals.

Strict scientific guardrails:
  1. HARD EVAL-SEED EXCLUSION: Refuses any run whose seed is in the locked evaluation set
     (`LOCKED_EVAL_SEEDS = {"1", "2", "3", "4"}`) so held-out scaling evaluation can never leak.
  2. EXACT MANUAL RECONSTRUCTION: Prepends the exact canonical `eridu.wake.manual(switches)` matching
     the run's switches (verified byte-for-byte against `system_sha256` when present).
  3. AUDIT GATE: Optionally verifies `eridu.audit.audit(run_dir)` passes before extracting any trace.
  4. SEAT-LEVEL CREDIT FILTERING (for Stage-B ReST-EM): Optionally filters to top-contributing seats
     within a run to prevent free-rider gradient contamination.

Output format: OpenAI/ChatML messages JSONL (`{"messages": [...], "meta": {...}}`) ready for
assistant-only loss masking in Unsloth / TRL (`train_on_responses_only`).

Usage:
    python tools/extract_sft_traces.py --runs-glob "runs/synth-n10-*" --out data/sft_n10_swarm.jsonl --expect-seats 10
    python tools/extract_sft_traces.py --runs-glob "runs/synth-n1-*"  --out data/sft_n1_solo.jsonl  --expect-seats 1
"""

from __future__ import annotations

import argparse
import glob
import hashlib
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import audit as AU  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import llm as L     # noqa: E402
from eridu import wake as W    # noqa: E402

LOCKED_EVAL_SEEDS = frozenset({"1", "2", "3", "4"})
JSON_ONLY_FOOTER = L.JSON_ONLY
NO_TOOLS_HEADER = L.NO_TOOLS


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _is_active_reply(reply: str) -> bool:
    try:
        obj = json.loads(reply)
        if isinstance(obj, dict):
            return bool(obj.get("settings") or obj.get("actions"))
    except Exception:
        pass
    return '"settings"' in reply or '"actions"' in reply


def extract_run(
    run_dir: Path,
    *,
    expect_seats: int | None = None,
    min_score_per_agent: float | None = None,
    top_seat_frac: float = 1.0,
    run_audit: bool = False,
    allow_eval_seeds: bool = False,
    skip_perturb_init: bool = True,
    max_sleep_per_seat: int | None = None,
) -> tuple[list[dict], dict]:
    db = run_dir / "run.sqlite"
    if not db.exists():
        raise FileNotFoundError(f"missing {db}")

    if run_audit:
        # eridu.audit.audit(db) raises on any failure and returns a summary dict on success.
        rep = AU.audit(db)
        if not isinstance(rep, dict) or rep.get("days", 0) <= 0:
            raise ValueError(f"{run_dir.name}: audit returned unexpected report: {rep}")

    with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)) as con:
        head_row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if not head_row:
            raise ValueError(f"{run_dir.name}: missing head row")
        committed_days, cfg_raw, st_raw = head_row
        cfg = json.loads(cfg_raw)
        st = json.loads(st_raw)

        seed = str(cfg.get("seed", st.get("seed", "")))
        if not allow_eval_seeds and seed in LOCKED_EVAL_SEEDS:
            raise ValueError(f"CONTAMINATION BLOCKED: {run_dir.name} uses locked eval seed {seed!r}")

        seats = list(st.get("seats") or [])
        n_seats = len(seats)
        if expect_seats is not None and n_seats != expect_seats:
            raise ValueError(f"{run_dir.name}: expected N={expect_seats}, got N={n_seats}")

        score = E.wealth(st) - st.get("start_wealth", 0)
        score_per_agent = score / max(1, n_seats)
        if min_score_per_agent is not None and score_per_agent < min_score_per_agent:
            return [], {
                "run": run_dir.name,
                "skipped": f"score_per_agent {score_per_agent:.1f} < {min_score_per_agent}",
                "score": score,
                "N": n_seats,
                "seed": seed,
            }

        # Optional per-seat credit filtering (prevents free-rider contamination in ReST-EM)
        keep_seats = set(seats)
        if 0.0 < top_seat_frac < 1.0 and n_seats > 1:
            seat_wealth = []
            for s in seats:
                sw_val = E.seat_wealth(st, s) if hasattr(E, "seat_wealth") else st["seat"][s].get("coin", 0)
                seat_wealth.append((sw_val, s))
            seat_wealth.sort(reverse=True)
            k = max(1, int(round(n_seats * top_seat_frac)))
            keep_seats = {s for _, s in seat_wealth[:k]}

        switches = cfg.get("switches") or st.get("switches") or {}
        manual = W.manual(switches)
        manual_sha = _sha256(manual)

        rows = con.execute(
            "SELECT day, try, seat, attempt, prompt, reply, receipt FROM attempts "
            "WHERE accepted = 1 ORDER BY day, try, seat, attempt"
        ).fetchall()

    examples: list[dict] = []
    skipped_perturb = 0
    for day, tr, seat, att, prompt, reply, receipt_raw in rows:
        if seat not in keep_seats or not prompt or not reply:
            continue
        if skip_perturb_init:
            try:
                rep_obj = json.loads(reply)
                if isinstance(rep_obj, dict) and str(rep_obj.get("note", "")).startswith("[PERTURB_INIT]"):
                    skipped_perturb += 1
                    continue
            except Exception:
                pass
        rec = json.loads(receipt_raw) if receipt_raw else {}
        if rec.get("system_sha256") and rec["system_sha256"] != manual_sha:
            raise ValueError(
                f"{run_dir.name} d{day} {seat}: system_sha256 mismatch ({rec['system_sha256'][:12]} != {manual_sha[:12]})"
            )
        # Canonical single-user-message format matching eridu/llm.py OpenAIHTTP.__call__ byte-for-byte!
        user_content = f"{NO_TOOLS_HEADER}\n\n# GAME RULES\n{manual}\n\n# THIS WAKE\n{prompt}{JSON_ONLY_FOOTER}"
        is_act = _is_active_reply(reply)
        examples.append({
            "messages": [
                {"role": "user", "content": user_content},
                {"role": "assistant", "content": reply.strip()},
            ],
            "meta": {
                "run": run_dir.name,
                "seed": seed,
                "N": n_seats,
                "day": day,
                "seat": seat,
                "is_active": is_act,
                "score": score,
                "score_per_agent": round(score_per_agent, 2),
                "manual_sha256": manual_sha[:16],
            },
        })

    if max_sleep_per_seat is not None:
        # Keep ALL active turns; keep up to `max_sleep_per_seat` evenly-spaced sleep turns per seat
        # so repetitive AUDIT OK sleep wakes never drown out policy-authoring turns during SFT!
        sleep_by_seat: dict[str, list[int]] = {}
        for idx, ex in enumerate(examples):
            if not ex["meta"]["is_active"]:
                sleep_by_seat.setdefault(ex["meta"]["seat"], []).append(idx)
        keep_indices: set[int] = {i for i, ex in enumerate(examples) if ex["meta"]["is_active"]}
        for seat_idxs in sleep_by_seat.values():
            if max_sleep_per_seat <= 0:
                continue
            if len(seat_idxs) <= max_sleep_per_seat:
                keep_indices.update(seat_idxs)
            elif max_sleep_per_seat == 1:
                keep_indices.add(seat_idxs[len(seat_idxs) // 2])
            else:
                step = (len(seat_idxs) - 1) / (max_sleep_per_seat - 1)
                for j in range(max_sleep_per_seat):
                    keep_indices.add(seat_idxs[int(round(j * step))])
        examples = [ex for i, ex in enumerate(examples) if i in keep_indices]

    summary = {
        "run": run_dir.name,
        "seed": seed,
        "N": n_seats,
        "days": committed_days,
        "score": score,
        "score_per_agent": round(score_per_agent, 2),
        "examples": len(examples),
        "skipped_perturb_init": skipped_perturb,
        "kept_seats": len(keep_seats),
    }
    return examples, summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs-glob", required=True, help="Glob matching run directories containing run.sqlite")
    ap.add_argument("--out", required=True, help="Output JSONL path")
    ap.add_argument("--expect-seats", type=int, default=None)
    ap.add_argument("--min-score-per-agent", type=float, default=None)
    ap.add_argument("--top-seat-frac", type=float, default=1.0, help="Keep top fraction of seats per run (0..1)")
    ap.add_argument("--max-sleep-per-seat", type=int, default=None, help="Cap sleep-only turns per seat (evenly spaced across the run)")
    ap.add_argument("--max-active", type=int, default=None, help="Cap total active turns for strict cross-arm budget matching")
    ap.add_argument("--max-sleep", type=int, default=None, help="Cap total sleep turns for strict cross-arm budget matching")
    ap.add_argument("--audit", action="store_true", help="Run eridu.audit.audit() on each journal before extracting")
    args = ap.parse_args()

    run_dirs = sorted(Path(p) for p in glob.glob(args.runs_glob) if (Path(p) / "run.sqlite").exists())
    if not run_dirs:
        raise SystemExit(f"No run directories matched {args.runs_glob!r}")

    all_examples: list[dict] = []
    summaries: list[dict] = []
    for rd in run_dirs:
        ex, sm = extract_run(
            rd,
            expect_seats=args.expect_seats,
            min_score_per_agent=args.min_score_per_agent,
            top_seat_frac=args.top_seat_frac,
            run_audit=args.audit,
            max_sleep_per_seat=args.max_sleep_per_seat,
        )
        all_examples.extend(ex)
        summaries.append(sm)
        print(f"  {sm}", flush=True)

    if args.max_active is not None or args.max_sleep is not None:
        kept: list[dict] = []
        n_act = 0
        n_slp = 0
        for item in all_examples:
            is_act = bool(item["meta"].get("is_active"))
            if is_act:
                if args.max_active is None or n_act < args.max_active:
                    kept.append(item)
                    n_act += 1
            else:
                if args.max_sleep is None or n_slp < args.max_sleep:
                    kept.append(item)
                    n_slp += 1
        all_examples = kept

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    asst_chars = 0
    max_total_chars = 0
    active_turns = 0
    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        for item in all_examples:
            u = item["messages"][0]["content"]
            a = item["messages"][1]["content"]
            asst_chars += len(a)
            max_total_chars = max(max_total_chars, len(u) + len(a))
            if '"settings"' in a or '"actions"' in a:
                active_turns += 1
            f.write(json.dumps(item, ensure_ascii=False) + "\n")

    print(
        f"Wrote {len(all_examples)} verified traces from {len(summaries)} runs -> {out_path} "
        f"(active={active_turns}, sleep={len(all_examples)-active_turns}, "
        f"asst_chars={asst_chars:,}, max_example_chars={max_total_chars:,})"
    )


if __name__ == "__main__":
    main()
