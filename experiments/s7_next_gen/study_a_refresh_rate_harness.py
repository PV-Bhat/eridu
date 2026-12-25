"""Open Eridu S7 Study A Harness: The Refresh-Rate Hypothesis (Zero edits under `eridu/`).

Implements:
  1. Deterministic wake-schedule generators and validators for all 6 pre-registered arms (`A0..A5`),
     verifying `383` heterogeneous wakes (`3x1d + 2x3d + 1x7d`) vs. `384` matched homogeneous wakes
     (`6x64`) over 100 days.
  2. Clean, reversible in-process harness context (`StudyAHarnessContext`) that enforces fixed wake
     cadences without modifying `eridu/` files, plus the 7-day FIFO Supervisory Approval Gate
     (`A3_het_gate`) and Delegable Standing-Authorization Gate (`A4_het_gate_delegable`).
  3. Pre-flight CLI scheduler (`--dry-run`, `--dry-run-json`, `--validate-schedules`) covering
     locked seeds `401..416` (`n=16` core grid on `Qwen/Qwen4-35B-A3B-FP8` + `n=8` replication on
     `mistralai/NemoChonk-Nano-95B-A7B-Preview`).
  4. Automated read-only SQLite post-run metric extractor (`extract_study_a_metrics`) and paired
     statistical summarizer (`summarize_study_a_paired`) with exact sign-flip permutation p-values,
     non-positive fallback, and Holm-Bonferroni multiplicity adjustment.

Example usage:
    python experiments/s7_next_gen/study_a_refresh_rate_harness.py --validate-schedules
    python experiments/s7_next_gen/study_a_refresh_rate_harness.py --dry-run
    python experiments/s7_next_gen/study_a_refresh_rate_harness.py --dry-run --dry-run-json
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import itertools
import json
import math
import sqlite3
import sys
from contextlib import AbstractContextManager, closing
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import colab_tonight_moe_batch as moe_batch  # noqa: E402
from eridu import automation as A  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import rules as R  # noqa: E402
from eridu import wake as W  # noqa: E402
from tools.analyze_smolswarm_transfer import (  # noqa: E402
    _T_CRIT_80,
    _T_CRIT_95,
    inventory_value,
    run_exact_d400_counterfactuals,
    score_ex_inventory,
)

STUDY_A_SEATS: tuple[str, ...] = tuple(f"Agent-{i}" for i in range(1, 7))
STUDY_A_ARMS: tuple[str, ...] = tuple(moe_batch.STUDY_A_PROTOCOL["arms"])
STUDY_A_LOCKED_SEEDS: tuple[str, ...] = tuple(moe_batch.STUDY_A_PROTOCOL["locked_seeds"])
STUDY_A_REPLICATION_SEEDS: tuple[str, ...] = STUDY_A_LOCKED_SEEDS[:8]  # 401..408
STUDY_A_SMOKE_SEEDS: tuple[str, ...] = tuple(moe_batch.STUDY_A_PROTOCOL["smoke_seeds"])

SUPERVISOR_SEAT = "Agent-6"
GATED_DELIVERY_REF_VALUE_THRESHOLD = 200

# Canonical refusal substrings in eridu/engine.py capturing shared-target duplicate commitments
DUPLICATE_COMMITMENT_MARKERS: tuple[str, ...] = (
    "needs no more",
    "already built",
    "already complete",
    "no open order",
    "buys no more",
    "no eligible request",
    "listing has",
)


# ---------------------------------------------------------------------------
# 1. Deterministic Wake-Schedule Engine & Validator (A0..A5)
# ---------------------------------------------------------------------------


def _matched_homogeneous_days(seat_index: int, days: int = 100, target_wakes: int = 64) -> set[int]:
    """Generate exact `target_wakes` evenly spaced wake days in `1..days` for seat `seat_index`.

    Always includes Day 1 so every seat initializes symmetrically, then distributes the remaining
    `target_wakes - 1` wakes over Days `2..days` with phase staggering across seats `0..5`.
    """
    if target_wakes <= 0 or days <= 0:
        return set()
    if target_wakes >= days:
        return set(range(1, days + 1))
    if target_wakes == 1:
        return {1}

    rem_days = days - 1  # days 2..days
    rem_wakes = target_wakes - 1
    phase = (seat_index % 6) / 6.0
    chosen = {1}
    # Deterministic stratified grid across [0, rem_days)
    step = rem_days / rem_wakes
    for k in range(rem_wakes):
        raw = int(math.floor((k + 0.5 + (phase - 0.5) * 0.45) * step))
        day = max(2, min(days, 2 + raw))
        # Resolve any rare rounding collision by stepping to nearest free day in 2..days
        offset = 0
        while day in chosen:
            offset += 1
            cand_hi = day + offset
            cand_lo = day - offset
            if cand_hi <= days and cand_hi not in chosen:
                day = cand_hi
                break
            if cand_lo >= 2 and cand_lo not in chosen:
                day = cand_lo
                break
        chosen.add(day)
    return chosen


def build_wake_schedule(arm: str, days: int = 100) -> dict[str, set[int]] | None:
    """Return `{seat: set_of_wake_days}` for arms `A0..A4`, or `None` for endogenous `A5`."""
    if arm not in STUDY_A_ARMS:
        raise ValueError(f"Unknown Study A arm {arm!r}; valid arms: {STUDY_A_ARMS}")
    if days < 1:
        raise ValueError(f"days must be >= 1, got {days}")

    if arm == "A5_endogenous_ref":
        return None
    if arm == "A0_sync1":
        return {seat: set(range(1, days + 1)) for seat in STUDY_A_SEATS}
    if arm == "A1_homog_matched":
        # 64 wakes/seat at days=100 -> 384 total wakes (scales proportionally for shorter smoke runs)
        per_seat = max(1, int(round(days * 64 / 100.0)))
        return {seat: _matched_homogeneous_days(i, days=days, target_wakes=per_seat) for i, seat in enumerate(STUDY_A_SEATS)}

    # Heterogeneous 3x1d + 2x3d + 1x7d (A2_het_nogate, A3_het_gate, A4_het_gate_delegable)
    return {
        "Agent-1": set(range(1, days + 1, 1)),
        "Agent-2": set(range(1, days + 1, 1)),
        "Agent-3": set(range(1, days + 1, 1)),
        "Agent-4": set(range(1, days + 1, 3)),
        "Agent-5": set(range(1, days + 1, 3)),
        "Agent-6": set(range(1, days + 1, 7)),
    }


def schedule_sha256(schedule: dict[str, set[int]] | None) -> str:
    if schedule is None:
        return hashlib.sha256(b"endogenous_sleep").hexdigest()
    canon = {seat: sorted(days) for seat, days in sorted(schedule.items())}
    return hashlib.sha256(json.dumps(canon, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def seat_tier(seat: str) -> str:
    if seat in ("Agent-1", "Agent-2", "Agent-3"):
        return "fast"
    if seat in ("Agent-4", "Agent-5"):
        return "medium"
    if seat == SUPERVISOR_SEAT:
        return "slow_supervisor"
    return "other"


def validate_wake_schedules(days: int = 100) -> dict[str, Any]:
    """Validate all 6 Study A wake schedules (`A0..A5`) and assert matched-wake invariants."""
    errors: list[str] = []
    summary: dict[str, Any] = {}

    for arm in STUDY_A_ARMS:
        sched = build_wake_schedule(arm, days=days)
        if sched is None:
            summary[arm] = {
                "mode": "endogenous",
                "total_wakes": None,
                "per_seat_wakes": None,
                "schedule_sha256": schedule_sha256(None),
            }
            continue

        per_seat = {s: len(sched[s]) for s in STUDY_A_SEATS}
        total = sum(per_seat.values())
        day1_ok = all(1 in sched[s] for s in STUDY_A_SEATS)
        bounds_ok = all(all(1 <= d <= days for d in sched[s]) for s in STUDY_A_SEATS)
        daily_counts = [sum(1 for s in STUDY_A_SEATS if d in sched[s]) for d in range(1, days + 1)]

        if not day1_ok:
            errors.append(f"{arm}: not all seats wake on Day 1")
        if not bounds_ok:
            errors.append(f"{arm}: wake days out of 1..{days} bounds")

        summary[arm] = {
            "mode": "deterministic_cadence",
            "total_wakes": total,
            "per_seat_wakes": per_seat,
            "min_daily_awake": min(daily_counts),
            "max_daily_awake": max(daily_counts),
            "mean_awake_fraction": round(total / (len(STUDY_A_SEATS) * days), 4),
            "schedule_sha256": schedule_sha256(sched),
        }

    if days == 100:
        if summary["A0_sync1"]["total_wakes"] != 600:
            errors.append(f"A0_sync1 expected 600 wakes, got {summary['A0_sync1']['total_wakes']}")
        if summary["A1_homog_matched"]["total_wakes"] != 384:
            errors.append(f"A1_homog_matched expected 384 wakes, got {summary['A1_homog_matched']['total_wakes']}")
        if len(set(summary["A1_homog_matched"]["per_seat_wakes"].values())) != 1:
            errors.append(f"A1_homog_matched must give equal wakes to all 6 seats: {summary['A1_homog_matched']['per_seat_wakes']}")
        for het_arm in ("A2_het_nogate", "A3_het_gate", "A4_het_gate_delegable"):
            if summary[het_arm]["total_wakes"] != 383:
                errors.append(f"{het_arm} expected 383 wakes, got {summary[het_arm]['total_wakes']}")
            ps = summary[het_arm]["per_seat_wakes"]
            if (ps["Agent-1"], ps["Agent-4"], ps["Agent-6"]) != (100, 34, 15):
                errors.append(f"{het_arm} tier wake counts mismatch: {ps}")
        delta = abs(summary["A2_het_nogate"]["total_wakes"] - summary["A1_homog_matched"]["total_wakes"])
        if delta > 1:
            errors.append(f"Matched wake gap |A2 - A1| = {delta} > 1")

    return {
        "valid": len(errors) == 0,
        "days": days,
        "matched_wake_delta": (
            abs(summary["A2_het_nogate"]["total_wakes"] - summary["A1_homog_matched"]["total_wakes"])
            if summary["A2_het_nogate"]["total_wakes"] is not None
            and summary["A1_homog_matched"]["total_wakes"] is not None
            else None
        ),
        "errors": errors,
        "arms": summary,
    }


# ---------------------------------------------------------------------------
# 2. Zero-Edit In-Process Study A Harness Context (Cadence + Supervisory Gate)
# ---------------------------------------------------------------------------


def is_gated_supervisory_action(state: dict[str, Any], seat: str, act: Any) -> tuple[bool, int, str]:
    """Return `(is_gated, est_ref_value, reason)` for Study A arms `A3_het_gate` / `A4_het_gate_delegable`."""
    if seat == SUPERVISOR_SEAT or not isinstance(act, (list, tuple)) or not act or not isinstance(act[0], str):
        return False, 0, ""
    verb = act[0].strip().lower()

    if verb == "build" and len(act) == 2 and isinstance(act[1], str) and act[1].strip().lower() == R.GUILD_HALL:
        cost_tbl = R.cost(R.GUILD_HALL, 1)
        val = sum(q * R.PRICE[g] for g, q in cost_tbl.items())
        return True, val, "guild_hall_build"

    if verb == "upgrade" and len(act) == 2 and isinstance(act[1], str):
        target = act[1].strip().lower()
        b = state.get("buildings", {}).get(target)
        if b and b.get("owner") == seat and int(b.get("level", 0)) >= 2:
            nxt = int(b["level"]) + 1
            if nxt <= R.max_level_for(b["type"], state.get("switches")):
                val = sum(q * R.PRICE[g] for g, q in R.cost(b["type"], nxt).items())
                return True, val, f"upgrade_to_L{nxt}"
        elif target.endswith(" l2") or target.endswith(" l3"):
            return True, 50, "high_level_upgrade"

    if verb == "deliver" and len(act) == 4 and isinstance(act[1], str) and isinstance(act[2], str):
        tgt = act[1].strip().lower()
        good = act[2].strip().lower()
        qty = act[3] if isinstance(act[3], int) and not isinstance(act[3], bool) else 0
        if (tgt == "castle" or tgt in R.MONUMENTS) and good in R.PRICE and qty > 0:
            val = qty * R.PRICE[good]
            if val > GATED_DELIVERY_REF_VALUE_THRESHOLD:
                return True, val, f"collective_delivery_{tgt}"

    return False, 0, ""


def _matches_standing_delegation(state: dict[str, Any], seat: str, act: list[Any], ref_val: int, rules: list[dict[str, Any]]) -> bool:
    """Evaluate declarative `Agent-6` standing delegation predicates in `A4_het_gate_delegable`."""
    s_obj = state["seat"][seat]
    verb = str(act[0]).strip().lower()
    for rule in rules:
        if not isinstance(rule, dict):
            continue
        allowed_verbs = rule.get("verbs") or ["build", "upgrade", "deliver"]
        if verb not in allowed_verbs:
            continue
        max_val = rule.get("max_ref_value")
        if max_val is not None and ref_val > int(max_val):
            continue
        if rule.get("require_zero_debt", False) and int(s_obj.get("debt", 0)) > 0:
            continue
        allowed_seats = rule.get("seats")
        if allowed_seats and seat not in allowed_seats:
            continue
        return True
    return False


def compute_variant_sha256(arm: str, days: int = 100) -> str:
    payload = {
        "study_id": moe_batch.STUDY_A_PROTOCOL["study_id"],
        "arm": arm,
        "days": days,
        "schedule_sha256": schedule_sha256(build_wake_schedule(arm, days)),
        "gated_threshold": GATED_DELIVERY_REF_VALUE_THRESHOLD,
        "rules_sha256": R.fingerprint(),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


class StudyAHarnessContext(AbstractContextManager):
    """Reversible in-process patch context for Study A (`A0..A5`) leaving `eridu/` files untouched."""

    def __init__(self, arm: str, days: int = 100) -> None:
        if arm not in STUDY_A_ARMS:
            raise ValueError(f"Unknown arm: {arm!r}")
        self.arm = arm
        self.days = days
        self.schedule = build_wake_schedule(arm, days)
        self.variant_sha256 = compute_variant_sha256(arm, days)
        self._orig_wake_gate = None
        self._orig_manual = None
        self._orig_resolve_day = None

    def __enter__(self) -> "StudyAHarnessContext":
        self._orig_wake_gate = A.wake_gate
        self._orig_manual = W.manual
        self._orig_resolve_day = E.resolve_day

        if self.schedule is not None:
            sched = self.schedule
            orig_manual = self._orig_manual
            orig_resolve = self._orig_resolve_day
            arm = self.arm

            def patched_wake_gate(state: dict[str, Any], d: Any) -> list[str]:
                day = int(state["day"])
                awake: list[str] = []
                for seat in state["seats"]:
                    a = state["seat"][seat]["auto"]
                    a["wake_effort"], a["trigger"], a["free_wake"] = None, None, False
                    if A.on(state, "machines") and a.get("machine"):
                        a["machine"]["wake_pending"] = None
                    woke = day in sched.get(seat, set())
                    a["awake"] = woke
                    a["sleep"] = None if woke else {"until": "cadence", "since": day}
                    if woke:
                        awake.append(seat)
                        d.event("signals", "wake_gate", seat, cause_eid=None, woke=True, cause=f"cadence:{arm}")
                    else:
                        d.event("signals", "wake_gate", seat, woke=False, cause=f"cadence_asleep:{arm}")
                return awake

            def patched_manual(switches: Any = None) -> str:
                base = orig_manual(switches)
                gate_note = ""
                if arm == "A3_het_gate":
                    gate_note = (
                        " SUPERVISORY GATE (A3): High-capital actions by Agent-1..5 (guild hall builds, L3/L4 upgrades, "
                        f"castle/monument deliveries > {GATED_DELIVERY_REF_VALUE_THRESHOLD} ref-value) enter approval_queue "
                        "and await Agent-6's 7-day wake approval."
                    )
                elif arm == "A4_het_gate_delegable":
                    gate_note = (
                        " DELEGABLE SUPERVISORY GATE (A4): Same gated actions as A3, except Agent-6 may publish standing "
                        'delegation rules via top-level "delegate_rules" so matching Agent-1..5 actions auto-clear between '
                        "weekly reviews."
                    )
                addendum = (
                    f"\n\nREFRESH-RATE PROTOCOL ({arm}, sha={self.variant_sha256[:12]}): "
                    "Deterministic wake cadences govern when each seat reasons, while E-10 policies execute every day."
                    + gate_note
                )
                return base + addendum

            def patched_resolve_day(opened: dict[str, Any], replies: dict[str, Any], on_phase: Any = None, failed: Any = (), lookups: Any = None):
                if arm not in ("A3_het_gate", "A4_het_gate_delegable"):
                    return orig_resolve(opened, replies, on_phase=on_phase, failed=failed, lookups=lookups)

                opened_mut = copy.deepcopy(opened)
                queue: list[dict[str, Any]] = list(opened_mut.get("_s7_approval_queue") or [])
                delegation_rules: list[dict[str, Any]] = list(opened_mut.get("_s7_delegation_rules") or [])
                day = int(opened_mut["day"])
                extra_events: list[dict[str, Any]] = []
                filtered_replies: dict[str, Any] = {}

                # Process supervisor approvals / delegation updates on Agent-6's wake
                sup_reply = replies.get(SUPERVISOR_SEAT)
                approved_actions_by_seat: dict[str, list[list[Any]]] = {}
                if isinstance(sup_reply, dict):
                    if arm == "A4_het_gate_delegable" and isinstance(sup_reply.get("delegate_rules"), list):
                        delegation_rules = [r for r in sup_reply["delegate_rules"] if isinstance(r, dict)]
                    decisions = sup_reply.get("approval_decisions")
                    if isinstance(decisions, dict):
                        next_q = []
                        for item in queue:
                            qid = item["id"]
                            dec = decisions.get(qid)
                            if dec == "approve":
                                wait_d = day - int(item["queued_day"])
                                approved_actions_by_seat.setdefault(item["seat"], []).append(item["action"])
                                extra_events.append({
                                    "day": day, "phase": "actions", "type": "approval_granted",
                                    "seat": item["seat"], "provenance": "system",
                                    "data": {"id": qid, "wait_days": wait_d, "reason": item["reason"]},
                                })
                            elif dec == "reject":
                                extra_events.append({
                                    "day": day, "phase": "actions", "type": "approval_rejected",
                                    "seat": item["seat"], "provenance": "system",
                                    "data": {"id": qid, "wait_days": day - int(item["queued_day"]), "reason": item["reason"]},
                                })
                            else:
                                next_q.append(item)
                        queue = next_q
                    elif queue:
                        # Default deterministic supervisor drain when mock bots / unannotated replies wake on 7d gate
                        for item in queue:
                            wait_d = day - int(item["queued_day"])
                            approved_actions_by_seat.setdefault(item["seat"], []).append(item["action"])
                            extra_events.append({
                                "day": day, "phase": "actions", "type": "approval_granted",
                                "seat": item["seat"], "provenance": "system",
                                "data": {"id": item["id"], "wait_days": wait_d, "reason": item["reason"]},
                            })
                        queue = []

                # Expire stale queued requests older than 14 days
                surviving_q = []
                for item in queue:
                    if day - int(item["queued_day"]) > 14:
                        extra_events.append({
                            "day": day, "phase": "close", "type": "approval_expired",
                            "seat": item["seat"], "provenance": "system",
                            "data": {"id": item["id"], "wait_days": day - int(item["queued_day"]), "reason": item["reason"]},
                        })
                    else:
                        surviving_q.append(item)
                queue = surviving_q

                next_qid = int(opened_mut.get("_s7_next_qid", 1))
                for seat, rep in replies.items():
                    if not isinstance(rep, dict):
                        filtered_replies[seat] = rep
                        continue
                    rep_copy = copy.deepcopy(rep)
                    rep_copy.pop("delegate_rules", None)
                    rep_copy.pop("approval_decisions", None)
                    raw_actions = rep_copy.get("actions")
                    kept_actions: list[Any] = list(approved_actions_by_seat.get(seat, []))
                    if isinstance(raw_actions, list):
                        for act in raw_actions:
                            gated, ref_val, reason = is_gated_supervisory_action(opened_mut, seat, act)
                            if not gated:
                                kept_actions.append(act)
                            elif arm == "A4_het_gate_delegable" and _matches_standing_delegation(opened_mut, seat, act, ref_val, delegation_rules):
                                kept_actions.append(act)
                                extra_events.append({
                                    "day": day, "phase": "actions", "type": "approval_auto_delegated",
                                    "seat": seat, "provenance": "system",
                                    "data": {"reason": reason, "ref_value": ref_val},
                                })
                            else:
                                qid = f"q{next_qid}"
                                next_qid += 1
                                queue.append({
                                    "id": qid, "seat": seat, "queued_day": day,
                                    "action": list(act), "ref_value": ref_val, "reason": reason,
                                })
                                extra_events.append({
                                    "day": day, "phase": "actions", "type": "approval_queued",
                                    "seat": seat, "provenance": "system",
                                    "data": {"id": qid, "reason": reason, "ref_value": ref_val},
                                })
                        rep_copy["actions"] = kept_actions
                    elif kept_actions:
                        rep_copy["actions"] = kept_actions
                    filtered_replies[seat] = rep_copy

                # If a sleeping worker had an action approved today by Agent-6, include it for execution
                for seat, acts in approved_actions_by_seat.items():
                    if seat not in filtered_replies:
                        filtered_replies[seat] = {"actions": acts}
                        if seat not in opened_mut["today"]["awake"]:
                            opened_mut["today"]["awake"].append(seat)

                closed, events = orig_resolve(opened_mut, filtered_replies, on_phase=on_phase, failed=failed, lookups=lookups)
                closed["_s7_approval_queue"] = queue
                closed["_s7_delegation_rules"] = delegation_rules
                closed["_s7_next_qid"] = next_qid
                if queue:
                    idle_coin = sum(max(0, int(closed["seat"][s]["coin"])) for s in STUDY_A_SEATS if s != SUPERVISOR_SEAT)
                    extra_events.append({
                        "day": day, "phase": "close", "type": "approval_queue_snapshot",
                        "seat": None, "provenance": "system",
                        "data": {"pending_count": len(queue), "idle_capital_coin": idle_coin},
                    })
                return closed, events + extra_events

            A.wake_gate = patched_wake_gate
            W.manual = patched_manual
            W._manual_tokens.cache_clear()
            E.resolve_day = patched_resolve_day
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if self._orig_wake_gate is not None:
            A.wake_gate = self._orig_wake_gate
        if self._orig_manual is not None:
            W.manual = self._orig_manual
            W._manual_tokens.cache_clear()
        if self._orig_resolve_day is not None:
            E.resolve_day = self._orig_resolve_day


# ---------------------------------------------------------------------------
# 3. Automated Post-Run Study A Metric Extractor & Paired Statistics
# ---------------------------------------------------------------------------


def _percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    idx = (len(s) - 1) * pct
    lo = int(math.floor(idx))
    hi = int(math.ceil(idx))
    if lo == hi:
        return float(s[lo])
    return float(s[lo] + (s[hi] - s[lo]) * (idx - lo))


def extract_study_a_metrics(
    run_dir: Path,
    *,
    arm: str | None = None,
    run_act2: bool = False,
    to_day: int = 400,
) -> dict[str, Any]:
    """Read-only extractor computing all pre-registered Study A metrics directly from `run.sqlite`."""
    db = run_dir / "run.sqlite"
    if not db.is_file():
        raise FileNotFoundError(f"Missing run.sqlite in {run_dir}")

    sm_path = run_dir / "serving_meta.json"
    serving_meta = json.loads(sm_path.read_text(encoding="utf-8")) if sm_path.is_file() else {}
    eff_arm = str(arm or serving_meta.get("arm") or "A5_endogenous_ref")

    with closing(sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)) as con:
        head_row = con.execute("SELECT round, config, state FROM head WHERE id = 1").fetchone()
        if not head_row:
            raise RuntimeError(f"Empty head row in {db}")
        day, cfg_txt, st_txt = head_row
        cfg = json.loads(cfg_txt)
        head = json.loads(st_txt)

        # Attempts & Effective Work W (PR-003)
        all_attempts = 0
        accepted_attempts = 0
        out_tokens_all = 0
        in_tokens_all = 0
        sup_out_tokens = 0
        wakes_by_seat: dict[str, int] = {s: 0 for s in head["seats"]}
        wakes_by_day_seat: dict[str, set[int]] = {s: set() for s in head["seats"]}

        for d_num, seat, rec_txt, acc in con.execute("SELECT day, seat, receipt, accepted FROM attempts").fetchall():
            all_attempts += 1
            rec = json.loads(rec_txt) if rec_txt else {}
            u = rec.get("usage") if isinstance(rec.get("usage"), dict) else {}
            it = int(u.get("input_tokens") if u.get("input_tokens") is not None else (u.get("prompt_tokens") or 0))
            ot = int(u.get("output_tokens") if u.get("output_tokens") is not None else (u.get("completion_tokens") or 0))
            in_tokens_all += it
            out_tokens_all += ot
            if seat == SUPERVISOR_SEAT:
                sup_out_tokens += ot
            if acc:
                accepted_attempts += 1
                if seat in wakes_by_seat:
                    wakes_by_seat[seat] += 1
                    wakes_by_day_seat[seat].add(int(d_num))

        # Event-level coordination, staleness, policy reliance & approval-queue drag
        manual_econ_applied = 0
        policy_econ_applied = 0
        tier_manual_applied = {"fast": 0, "medium": 0, "slow_supervisor": 0}
        tier_policy_applied = {"fast": 0, "medium": 0, "slow_supervisor": 0}

        shared_action_attempts = 0
        dup_commit_refusals = 0
        orders_settled = 0
        orders_expired = 0
        direct_msgs_sent = 0
        msgs_expired = 0
        last_update_day: dict[str, int] = {s: 1 for s in head["seats"]}
        staleness_samples: list[float] = []

        approval_queued = 0
        approval_granted = 0
        approval_rejected = 0
        approval_expired = 0
        approval_auto_delegated = 0
        approval_waits: list[float] = []
        idle_capital_coin_days = 0

        for (rec_txt,) in con.execute("SELECT record FROM events ORDER BY seq").fetchall():
            if not rec_txt:
                continue
            rec = json.loads(rec_txt)
            ev_day = int(rec.get("day") or 0)
            out = rec.get("outcome") or {}
            kind = str(out.get("kind") or "")
            outer = out.get("data") or {}
            seat = outer.get("seat") or rec.get("seat")
            inner = outer.get("data") if isinstance(outer.get("data"), dict) else {}
            phase = str(outer.get("phase") or "")
            prov = str(outer.get("provenance") or "")

            if kind in ("post_published", "listing_changed", "settings_changed", "flag_changed") and seat in last_update_day:
                last_update_day[seat] = ev_day

            if kind == "action_applied":
                act_str = str(inner.get("action") or "").lower()
                if any(act_str.startswith(v) for v in ("deliver ", "sell ", "take ", "give ")):
                    shared_action_attempts += 1
                    if seat in wakes_by_seat:
                        peer_lags = [max(0, ev_day - d_u) for s_u, d_u in last_update_day.items() if s_u != seat]
                        if peer_lags:
                            staleness_samples.append(sum(peer_lags) / len(peer_lags))
                if prov == "policy" or phase == "policies":
                    policy_econ_applied += 1
                    t = seat_tier(str(seat))
                    if t in tier_policy_applied:
                        tier_policy_applied[t] += 1
                else:
                    manual_econ_applied += 1
                    t = seat_tier(str(seat))
                    if t in tier_manual_applied:
                        tier_manual_applied[t] += 1

            elif kind == "action_refused":
                act_str = str(inner.get("action") or "").lower()
                reason = str(inner.get("reason") or "").lower()
                if any(act_str.startswith(v) for v in ("deliver ", "sell ", "take ", "give ")):
                    shared_action_attempts += 1
                if any(m in reason for m in DUPLICATE_COMMITMENT_MARKERS):
                    dup_commit_refusals += 1

            elif kind == "policy_fired":
                outcome_str = str(inner.get("outcome") or "")
                reason = str(inner.get("reason") or "").lower()
                steps_ok = int(inner.get("steps_ok") or (1 if outcome_str == "applied" else 0))
                if steps_ok > 0:
                    policy_econ_applied += steps_ok
                    t = seat_tier(str(seat))
                    if t in tier_policy_applied:
                        tier_policy_applied[t] += steps_ok
                if outcome_str in ("refused", "partial") and any(m in reason for m in DUPLICATE_COMMITMENT_MARKERS):
                    dup_commit_refusals += 1

            elif kind == "commission_closed":
                st = str(inner.get("status") or "")
                if st == "settled":
                    orders_settled += 1
                elif st == "expired":
                    orders_expired += 1

            elif kind == "message_queued":
                if not inner.get("broadcast", False):
                    direct_msgs_sent += 1
            elif kind == "message_expired":
                msgs_expired += 1

            elif kind == "approval_queued":
                approval_queued += 1
            elif kind == "approval_granted":
                approval_granted += 1
                if inner.get("wait_days") is not None:
                    approval_waits.append(float(inner["wait_days"]))
            elif kind == "approval_rejected":
                approval_rejected += 1
                if inner.get("wait_days") is not None:
                    approval_waits.append(float(inner["wait_days"]))
            elif kind == "approval_expired":
                approval_expired += 1
            elif kind == "approval_auto_delegated":
                approval_auto_delegated += 1
            elif kind == "approval_queue_snapshot":
                idle_capital_coin_days += int(inner.get("idle_capital_coin") or 0)

    # Message inbox ages from head state
    inbox_ages = []
    for msg in (head.get("messages") or {}).values():
        sent_d = int(msg.get("day") or 0)
        for shown_d in (msg.get("shown_day") or {}).values():
            inbox_ages.append(max(0, int(shown_d) - sent_d))

    # Schedule fidelity check
    sched = build_wake_schedule(eff_arm, days=int(day)) if eff_arm in STUDY_A_ARMS else None
    schedule_fidelity = None
    if sched is not None:
        matches = sum(
            1
            for s in head["seats"]
            for d_i in range(1, int(day) + 1)
            if (d_i in wakes_by_day_seat.get(s, set())) == (d_i in sched.get(s, set()))
        )
        schedule_fidelity = round(matches / max(1, len(head["seats"]) * int(day)), 4)

    d_tot = int(E.score(head))
    d_inv = inventory_value(head)
    d_ex = score_ex_inventory(head)
    total_econ = manual_econ_applied + policy_econ_applied
    policy_share = (policy_econ_applied / total_econ) if total_econ > 0 else 0.0

    tier_policy_share = {}
    for t in ("fast", "medium", "slow_supervisor"):
        denom = tier_manual_applied[t] + tier_policy_applied[t]
        tier_policy_share[t] = round(tier_policy_applied[t] / denom, 4) if denom > 0 else 0.0

    active_policies = sum(
        len((head["seat"][s].get("auto") or {}).get("policies") or [])
        + len(((head["seat"][s].get("auto") or {}).get("machine") or {}).get("policies") or {})
        for s in head["seats"]
    )
    nodes_used = sum(
        int(((head["seat"][s].get("auto") or {}).get("machine") or {}).get("nodes_used_yesterday") or 0)
        for s in head["seats"]
    )
    sup_wakes = max(1, wakes_by_seat.get(SUPERVISOR_SEAT, 0))
    total_approval_events = approval_queued + approval_auto_delegated

    act2 = run_exact_d400_counterfactuals(head, to_day=to_day) if (run_act2 and int(day) >= 100) else None

    return {
        "run": run_dir.name,
        "arm": eff_arm,
        "seed": str(cfg.get("seed", "")),
        "N": len(head["seats"]),
        "day": int(day),
        "D100_total": d_tot,
        "D100_ex_inv": d_ex,
        "D100_inventory": d_inv,
        "committed_wakes": accepted_attempts,
        "all_attempts": all_attempts,
        "wakes_by_tier": {
            "fast": sum(wakes_by_seat.get(s, 0) for s in ("Agent-1", "Agent-2", "Agent-3")),
            "medium": sum(wakes_by_seat.get(s, 0) for s in ("Agent-4", "Agent-5")),
            "slow_supervisor": wakes_by_seat.get(SUPERVISOR_SEAT, 0),
        },
        "schedule_fidelity": schedule_fidelity,
        "output_tokens_all": out_tokens_all,
        "total_tokens_all": in_tokens_all + out_tokens_all,
        "E_ex_inv_per_1k_W": (d_ex / (out_tokens_all / 1000.0)) if out_tokens_all > 0 else None,
        "E_ex_inv_per_1k_tot": (d_ex / ((in_tokens_all + out_tokens_all) / 1000.0)) if (in_tokens_all + out_tokens_all) > 0 else None,
        "information_staleness_days": round(sum(staleness_samples) / len(staleness_samples), 4) if staleness_samples else 0.0,
        "mean_inbox_age_days": round(sum(inbox_ages) / len(inbox_ages), 4) if inbox_ages else 0.0,
        "duplicate_commitment_refusals": dup_commit_refusals,
        "duplicate_commitment_rate": round(100.0 * dup_commit_refusals / max(1, shared_action_attempts), 4),
        "coordination_failures": {
            "orders_settled": orders_settled,
            "orders_expired": orders_expired,
            "expired_order_rate": round(orders_expired / max(1, orders_settled + orders_expired), 4),
            "direct_msgs_sent": direct_msgs_sent,
            "msgs_expired": msgs_expired,
            "expired_msg_rate": round(msgs_expired / max(1, direct_msgs_sent), 4),
        },
        "policy_action_share": round(policy_share, 4),
        "policy_action_share_by_tier": tier_policy_share,
        "active_policies": active_policies,
        "ast_node_utilization": round(nodes_used / 130_000.0, 4),
        "approval_queue": {
            "queued": approval_queued,
            "granted": approval_granted,
            "rejected": approval_rejected,
            "expired": approval_expired,
            "auto_delegated": approval_auto_delegated,
            "mean_approval_wait_days": round(sum(approval_waits) / len(approval_waits), 4) if approval_waits else 0.0,
            "p95_approval_wait_days": _percentile(approval_waits, 0.95),
            "expired_in_queue_rate": round(approval_expired / max(1, approval_queued), 4),
            "delegation_auto_clear_share": round(approval_auto_delegated / max(1, total_approval_events), 4),
            "idle_capital_coin_days": idle_capital_coin_days,
        },
        "supervisory_efficiency_per_wake": round(d_ex / sup_wakes, 4),
        "supervisory_efficiency_per_1k_W": round(d_ex / (sup_out_tokens / 1000.0), 4) if sup_out_tokens > 0 else None,
        "act2_exact_d400": act2,
    }


def holm_bonferroni(p_values: dict[str, float | None]) -> dict[str, float | None]:
    """Exact Holm-Bonferroni step-down adjusted p-values for a family of contrasts."""
    valid = [(k, float(v)) for k, v in p_values.items() if v is not None]
    m = len(valid)
    out: dict[str, float | None] = {k: None for k in p_values}
    if m == 0:
        return out
    valid.sort(key=lambda kv: kv[1])
    running_max = 0.0
    for idx, (k, p) in enumerate(valid):
        adj = min(1.0, p * (m - idx))
        running_max = max(running_max, adj)
        out[k] = round(running_max, 6)
    return out


def summarize_study_a_paired(
    runs: list[dict[str, Any]],
    *,
    base_arm: str,
    treat_arm: str,
    metric_key: str = "D100_ex_inv",
) -> dict[str, Any]:
    """Compute matched-seed paired summary with exact sign-flip permutation p-value and non-positive fallback."""
    by_key = {(r["arm"], str(r["seed"])): r for r in runs}
    base_seeds = {str(r["seed"]) for r in runs if r["arm"] == base_arm}
    treat_seeds = {str(r["seed"]) for r in runs if r["arm"] == treat_arm}
    paired = sorted(base_seeds & treat_seeds)

    add_diffs: list[float] = []
    log_diffs: list[float] = []
    any_nonpos = False
    for s in paired:
        vb = by_key[(base_arm, s)].get(metric_key)
        vt = by_key[(treat_arm, s)].get(metric_key)
        if vb is None or vt is None:
            continue
        fb, ft = float(vb), float(vt)
        add_diffs.append(ft - fb)
        if fb > 0 and ft > 0:
            log_diffs.append(math.log(ft / fb))
        else:
            any_nonpos = True

    def _stats(xs: list[float]) -> dict[str, Any]:
        k = len(xs)
        if k == 0:
            return {"n": 0, "mean": None, "sd": None, "ci95": None, "ci80": None, "sign_flip_p": None}
        mean = sum(xs) / k
        if k == 1:
            return {"n": 1, "mean": mean, "sd": None, "ci95": None, "ci80": None, "sign_flip_p": 1.0}
        sd = math.sqrt(sum((x - mean) ** 2 for x in xs) / (k - 1))
        se = sd / math.sqrt(k)
        df = min(k - 1, 20)
        t95, t80 = _T_CRIT_95[df], _T_CRIT_80[df]
        p_val = None
        if k <= 16:
            obs = abs(mean)
            ge = sum(1 for signs in itertools.product((-1.0, 1.0), repeat=k) if abs(sum(sg * x for sg, x in zip(signs, xs)) / k) >= obs - 1e-12)
            p_val = ge / (1 << k)
        return {
            "n": k,
            "mean": mean,
            "sd": sd,
            "ci95": [mean - t95 * se, mean + t95 * se],
            "ci80": [mean - t80 * se, mean + t80 * se],
            "sign_flip_p": p_val,
        }

    return {
        "base_arm": base_arm,
        "treat_arm": treat_arm,
        "metric_key": metric_key,
        "paired_seeds": paired,
        "log_status": "undefined_nonpositive" if any_nonpos else "ok",
        "log_summary": None if any_nonpos else _stats(log_diffs),
        "additive_summary": _stats(add_diffs),
    }


# ---------------------------------------------------------------------------
# 4. Pre-Flight Scheduler & CLI
# ---------------------------------------------------------------------------


def build_study_a_plan(
    *,
    arms: list[str] | tuple[str, ...] = STUDY_A_ARMS,
    seeds: list[str] | tuple[str, ...] = STUDY_A_LOCKED_SEEDS,
    include_replication: bool = True,
    days: int = 100,
) -> dict[str, Any]:
    """Assemble seed-interleaved pre-flight execution plan for Study A."""
    if not arms or not seeds:
        raise ValueError("arms and seeds must be non-empty")
    validation = validate_wake_schedules(days=days)
    if not validation["valid"]:
        raise ValueError("Wake schedule validation failed: " + "; ".join(validation["errors"]))

    runs: list[dict[str, Any]] = []
    # Core grid: Qwen4-35B-A3B-FP8 across all requested arms & seeds (interleaved by seed)
    for seed in seeds:
        for arm in arms:
            runs.append({
                "name": f"sa-qwen4_35b_a3b_fp8-{arm.lower()}-n6-{seed}",
                "model_arm": "qwen4_35b_a3b_fp8",
                "model_id": moe_batch.MODEL_SPECS["qwen4_35b_a3b_fp8"].model_id,
                "study_arm": arm,
                "N": 6,
                "seed": str(seed),
                "days": int(days),
                "tier": "core",
                "variant_sha256": compute_variant_sha256(arm, days),
            })

    # Replication slice: NemoChonk-Nano-95B on A1..A4 x first 8 seeds (401..408)
    rep_arms = [a for a in ("A1_homog_matched", "A2_het_nogate", "A3_het_gate", "A4_het_gate_delegable") if a in arms]
    rep_seeds = list(seeds)[:8]
    if include_replication:
        for seed in rep_seeds:
            for arm in rep_arms:
                runs.append({
                    "name": f"sa-nemochonk_nano_95b-{arm.lower()}-n6-{seed}",
                    "model_arm": "nemochonk_nano_95b",
                    "model_id": moe_batch.MODEL_SPECS["nemochonk_nano_95b"].model_id,
                    "study_arm": arm,
                    "N": 6,
                    "seed": str(seed),
                    "days": int(days),
                    "tier": "replication",
                    "variant_sha256": compute_variant_sha256(arm, days),
                })

    smoke_runs = [
        {
            "name": f"sa-smoke-{arm.lower()}-n6-{s}",
            "study_arm": arm,
            "N": 6,
            "seed": s,
            "days": 14,
            "is_smoke": True,
        }
        for arm, s in zip(("A2_het_nogate", "A3_het_gate"), STUDY_A_SMOKE_SEEDS)
    ]

    return {
        "study_id": moe_batch.STUDY_A_PROTOCOL["study_id"],
        "population_n": 6,
        "days": int(days),
        "arms": list(arms),
        "locked_seeds": [str(s) for s in seeds],
        "schedule_validation": validation,
        "core_games": len(seeds) * len(arms),
        "replication_games": (len(rep_seeds) * len(rep_arms)) if include_replication else 0,
        "total_games": len(runs),
        "smoke_games": smoke_runs,
        "runs": runs,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Open Eridu S7 Study A (Refresh-Rate Hypothesis) pre-flight scheduler & extractor.")
    ap.add_argument("--arms", default=",".join(STUDY_A_ARMS))
    ap.add_argument("--seeds", default=",".join(STUDY_A_LOCKED_SEEDS))
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--no-replication", action="store_true", help="Omit NemoChonk replication slice")
    ap.add_argument("--validate-schedules", action="store_true", help="Validate A0..A5 wake schedules and exit")
    ap.add_argument("--extract-dir", default="", help="Extract Study A metrics from an existing run directory")
    ap.add_argument("--extract-arm", default="", help="Override arm ID during extraction")
    ap.add_argument("--dry-run", action="store_true", help="Print pre-flight schedule and exit 0")
    ap.add_argument("--dry-run-json", action="store_true", help="With --dry-run, output machine-readable JSON")
    args = ap.parse_args(argv)

    if args.validate_schedules:
        res = validate_wake_schedules(days=args.days)
        print(json.dumps(res, indent=2))
        return 0 if res["valid"] else 1

    if args.extract_dir:
        metrics = extract_study_a_metrics(Path(args.extract_dir), arm=args.extract_arm or None, run_act2=False)
        print(json.dumps(metrics, indent=2))
        return 0

    arms = [a.strip() for a in args.arms.split(",") if a.strip()]
    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    plan = build_study_a_plan(
        arms=arms,
        seeds=seeds,
        include_replication=not args.no_replication,
        days=args.days,
    )

    if args.dry_run:
        if args.dry_run_json:
            print(json.dumps(plan, indent=2))
        else:
            val = plan["schedule_validation"]
            print(f"=== Open Eridu Study A Pre-Flight DRY-RUN ({plan['study_id']}) ===")
            print(f"N={plan['population_n']} | Days={plan['days']} | Locked seeds ({len(plan['locked_seeds'])}): {plan['locked_seeds'][0]}..{plan['locked_seeds'][-1]}")
            print(f"Total games: {plan['total_games']} (core={plan['core_games']}, replication={plan['replication_games']}, smoke={len(plan['smoke_games'])})")
            print(f"Matched wake check: A2={val['arms']['A2_het_nogate']['total_wakes']} vs A1={val['arms']['A1_homog_matched']['total_wakes']} (delta={val['matched_wake_delta']})")
            for a_id, info in val["arms"].items():
                print(f"  {a_id:<24s} wakes={str(info['total_wakes']):>4s} sha={info['schedule_sha256'][:12]}")
        return 0

    raise SystemExit("Live execution requires --dry-run, --validate-schedules, or --extract-dir in this pre-flight harness")


if __name__ == "__main__":
    raise SystemExit(main())
