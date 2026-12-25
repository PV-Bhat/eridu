"""Standalone Monte Carlo simulator for Eridu E-12 institutional governance mechanisms.

Calibrates shared-project arrival, stampede, and collision statistics against observed
E-11 runs (specifically astra-castle-n20-02 Day 43 Town Hall timber collision d43:e93..e240,
neon-castle-n20-01 Day 100 46-refusal monument crunch, astra63-contrib-n10-01 Day 100
watchtower collision, and 21 audited castle runs across N in {3, 5, 10, 20}) and evaluates
four institutional interventions across N in {3, 5, 10, 20, 50}:

  M1: First-claim reservation locks (`reserve <project> <good> <qty> <ttl>`)
  M2: Expiring commitment leases (finite TTL reclaiming stalled claims)
  M3: Visible pending commitment ledger on public state (soft pledges or lock visibility)
  M4: Excess-delivery opportunity penalty vs current E-11 engine refund

This module is completely standalone (standard library only, zero imports from `eridu/`).
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import json
import math
import random
from statistics import mean
from typing import Dict, List, Optional, Sequence, Tuple


# ---------------------------------------------------------------------------
# Empirical E-11 reference data (extracted from runs/*/export/observer/events)
# ---------------------------------------------------------------------------

GOOD_PRICES: Dict[str, int] = {
    "timber": 1,
    "coin": 1,
    "bread": 3,
    "cloth": 3,
    "bricks": 3,
    "furniture": 3,
    "wine": 6,
}

# Castle L1 per-agent bill (from E-11 rules: ORDER_BASKET + L2 processor cost)
CASTLE_L1_PER_SEAT: Dict[str, int] = {
    "bread": 10,
    "cloth": 6,
    "bricks": 6,
    "furniture": 4,
    "timber": 5,
    "coin": 5,
}

OBSERVED_BENCHMARKS = {
    "astra_n20_day43_town_hall": {
        "run": "astra-castle-n20-02",
        "day": 43,
        "n_agents": 20,
        "project": "town hall",
        "good": "timber",
        "remaining_gap": 29,
        "attempting_agents": 9,
        "succeeded_agents": 1,
        "refused_agents": 8,
        "excess_units": 232,
        "refusal_rate": 8 / 9,
        "oversubscription_multiple": 9.0,
        "eids": "d43:e93..e240",
    },
    "neon_n20_day100_monuments": {
        "run": "neon-castle-n20-01",
        "day": 100,
        "n_agents": 20,
        "contended_slots": 6,
        "refused_actions": 46,
        "affected_agents": 17,
        "excess_units": 18548,
        "excess_ref_value": 71988,
        "slot_refusals": {
            "watchtower:bricks": 15,
            "watchtower:coin": 11,
            "great_house:wine": 9,
            "great_house:bread": 4,
            "great_house:cloth": 4,
            "watchtower:timber": 3,
        },
        "eids": "d100:e95..e329",
    },
    "astra_n10_day100_watchtower": {
        "run": "astra63-contrib-n10-01",
        "day": 100,
        "n_agents": 10,
        "project": "watchtower",
        "good": "timber",
        "remaining_gap": 23392,
        "attempting_agents": 9,
        "succeeded_agents": 4,
        "refused_agents": 5,
        "excess_units_refused": 49999,
        "eids": "d100:e53..e189",
    },
    # 21 audited standard castle runs across N in {3, 5, 10, 20}
    "corpus_by_n": {
        3: {"runs": 6, "proj_ref_rate": 0.0442, "excess_qty_pct": 0.0512, "max_ref_cluster": 2},
        5: {"runs": 2, "proj_ref_rate": 0.0240, "excess_qty_pct": 0.0430, "max_ref_cluster": 2},
        10: {"runs": 6, "proj_ref_rate": 0.0788, "excess_qty_pct": 0.1442, "max_ref_cluster": 7},
        20: {"runs": 7, "proj_ref_rate": 0.0549, "excess_qty_pct": 0.1969, "max_ref_cluster": 15},
    },
}


# ---------------------------------------------------------------------------
# Mechanism configurations & calibration parameters
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class MechanismConfig:
    """Switch configuration for an E-12 institutional governance treatment."""

    name: str
    reservation_locks: bool = False          # M1: engine enforces exclusive first-claim locks
    lease_ttl: Optional[int] = None          # M2: None = permanent lock (no expiry); int >= 1 = expiring lease
    visible_ledger: bool = False             # M3: public pending commitment ledger visible to all seats
    excess_penalty_bps: int = 0              # M4: basis points (0..10000) of excess delivery value forfeited
    caution_sensitivity: float = 0.0         # Adaptive hesitation under unguarded excess penalty (0 = passive)
    claim_action_cost: int = 0               # Action slots consumed by `reserve` (0 = free coordination verb)
    max_claims_per_seat: int = 4             # Anti-griefing active claim cap per agent


@dataclass(frozen=True)
class CalibrationParams:
    """Parameters calibrated directly against observed E-11 Day 43, Day 100, and 21-run stats."""

    # Mid-project per-agent daily attempt probability on a needed good-slot (N=20 anchor).
    # Produces corpus-matched baseline refusal rates (~4-13% across N=3..20) and excess qty
    # (~5-20% across N=3..20), scaling superlinearly in excess volume at N=50.
    base_slot_attempt_prob: float = 0.14
    closing_gap_threshold: float = 0.18      # Fraction of bill left that triggers Day-43-style closing stampede
    closing_gap_attempt_prob: float = 0.45   # Observed 9 / 20 = 0.45 on astra-castle-n20-02 Day 43
    endgame_crunch_attempt_prob: float = 0.46  # Calibrated to neon-castle-n20-01 Day 100 (46 refusals / 6 slots)
    # Multi-day production commitment share (claims that need 1-2 production days before delivery vs spot stock)
    multi_day_claim_share: float = 0.30
    # Probability a multi-day claimant stalls/sleeps/fails to fulfill on a given day
    claim_stall_prob: float = 0.16
    # Probability a seat under M3 soft pledges (no hard lock) respects peer visible claims
    soft_pledge_compliance: float = 0.85
    # Fraction of active agents bypassing `reserve` in uncoordinated same-day bursts
    same_day_burst_prob: float = 0.16
    # Economic value parameters (aligned with E-11 rules.py & compounding action value)
    monument_bonus_pct: float = 0.05         # +5% completion book-value bonus
    action_opportunity_cost: float = 55.0    # Compounding opportunity cost of 1 burned economic action slot
    daily_dividend_per_seat: float = 4.0     # Ongoing per-seat daily productivity gain from completed civic monument
    horizon_days: int = 100                  # Standard E-11 Act I horizon
    projects_per_run: int = 10               # Typical completed/attempted civic + repeatable monument wave


DEFAULT_CALIBRATION = CalibrationParams()


STANDARD_TREATMENTS: Tuple[MechanismConfig, ...] = (
    MechanismConfig(
        name="E11_BASELINE",
        reservation_locks=False,
        lease_ttl=None,
        visible_ledger=False,
        excess_penalty_bps=0,
    ),
    MechanismConfig(
        name="M1_LOCKS_ONLY",
        reservation_locks=True,
        lease_ttl=None,       # Permanent lock: exposes stall/deadlock hazard when M2 is off
        visible_ledger=False,
        excess_penalty_bps=0,
    ),
    MechanismConfig(
        name="M2_EXPIRING_LEASES",
        reservation_locks=True,
        lease_ttl=2,          # 2-day expiring leases recover stalled locks automatically
        visible_ledger=False,
        excess_penalty_bps=0,
    ),
    MechanismConfig(
        name="M3_VISIBLE_LEDGER_ONLY",
        reservation_locks=False,
        lease_ttl=2,
        visible_ledger=True,  # Public soft-pledge commitment ledger without hard lock enforcement
        excess_penalty_bps=0,
    ),
    MechanismConfig(
        name="M4_PENALTY_25_PASSIVE",
        reservation_locks=False,
        lease_ttl=None,
        visible_ledger=False,
        excess_penalty_bps=2500,   # 25% logistics/spoilage penalty on excess delivery
        caution_sensitivity=0.0,
    ),
    MechanismConfig(
        name="M4_PENALTY_25_CAUTIOUS",
        reservation_locks=False,
        lease_ttl=None,
        visible_ledger=False,
        excess_penalty_bps=2500,   # 25% penalty with adaptive agent hesitation (safety vs liveness)
        caution_sensitivity=0.65,
    ),
    MechanismConfig(
        name="M4_FORFEIT_100",
        reservation_locks=False,
        lease_ttl=None,
        visible_ledger=False,
        excess_penalty_bps=10000,  # 100% irreversible excess forfeit (Anthropic invoice analogy)
        caution_sensitivity=0.85,
    ),
    MechanismConfig(
        name="E12_M1_M2_M3_STACK",
        reservation_locks=True,
        lease_ttl=2,
        visible_ledger=True,
        excess_penalty_bps=0,
    ),
    MechanismConfig(
        name="E12_FULL_GOVERNANCE",
        reservation_locks=True,
        lease_ttl=2,
        visible_ledger=True,
        excess_penalty_bps=2500,
        caution_sensitivity=0.65,
    ),
)


# ---------------------------------------------------------------------------
# Internal simulation structures
# ---------------------------------------------------------------------------

@dataclass
class Claim:
    claim_id: int
    seat: int
    good: str
    qty: int
    remaining: int
    created_day: int
    ready_day: int               # Day when claimant's production is ready to ship
    expires_day: Optional[int]   # None = permanent lock (M1 without M2)
    stalled: bool = False        # Whether claimant suffered wake/stock stall


@dataclass
class RunMetrics:
    n_agents: int
    treatment: str
    trials: int
    deliver_attempts: float
    deliver_successes: float
    collision_refusals: float
    collision_refusal_rate: float
    excess_qty_ratio: float
    wasted_actions_per_agent: float
    projects_completed: float
    project_completion_rate: float
    mean_completion_days: float
    deadlock_rate: float
    claims_created: float
    claims_expired: float
    premature_expiries: float
    excess_penalty_per_agent: float
    net_value_per_agent: float
    scaling_efficiency_ratio: float = 1.0


# ---------------------------------------------------------------------------
# Core discrete-event mechanism engine (mirrors eridu/engine.py resolution)
# ---------------------------------------------------------------------------

def _project_bill(n_agents: int, project_idx: int) -> Dict[str, int]:
    """Build a realistic E-11 scaled project bill (Castle L1-L3 -> L2/L3 monuments)."""
    mult = 1 if project_idx < 5 else 2
    bill = {g: q * n_agents * mult for g, q in CASTLE_L1_PER_SEAT.items()}
    if project_idx in (4, 6, 7, 9):  # Tavern, Church, Temple, Great House require wine
        bill["wine"] = bill["bread"]
    return bill


def _effective_attempt_prob(
    n_agents: int,
    remaining_frac: float,
    cfg: MechanismConfig,
    cal: CalibrationParams,
    unclaimed_frac: float,
) -> float:
    """Per-agent probability of attempting delivery on a good-slot in a given day."""
    # Mild attention dilution with N on normal fills, coupled with salient closing-gap stampedes
    # calibrated to E-11's Day 43 (9/20 = 0.45) and corpus collision scaling across N=3..20.
    size_scale = (20.0 / max(3, n_agents)) ** 0.22
    base = min(0.55, cal.base_slot_attempt_prob * size_scale)

    if remaining_frac <= cal.closing_gap_threshold:
        # Salient closing gap draws synchronous attention from awake agents across the city
        p = cal.closing_gap_attempt_prob * min(1.20, (20.0 / max(3, n_agents)) ** 0.08)
    else:
        p = base

    # M4 behavioral hesitation: if excess penalty is active AND there is no hard lock protecting
    # the agent's delivery, rational agents throttle uncoordinated attempts as N grows.
    if cfg.excess_penalty_bps > 0 and cfg.caution_sensitivity > 0.0 and not cfg.reservation_locks:
        penalty_frac = cfg.excess_penalty_bps / 10000.0
        expected_crowd = max(0.0, (n_agents - 1) * p)
        hazard = 1.0 - math.exp(-expected_crowd * (1.25 - remaining_frac))
        if cfg.visible_ledger:
            hazard *= 0.45
        throttle = math.exp(-cfg.caution_sensitivity * penalty_frac * hazard * 2.4)
        p *= throttle

    # Under M3 visible ledger, compliant peers stand down when unclaimed need is already 0
    if cfg.visible_ledger and unclaimed_frac <= 0.0:
        p *= (1.0 - cal.soft_pledge_compliance)

    return max(0.0, min(0.95, p))


def _simulate_single_run(
    n_agents: int,
    cfg: MechanismConfig,
    cal: CalibrationParams,
    rng: random.Random,
) -> Dict[str, float]:
    """Run one deterministic 100-day multi-project civilization episode."""
    deliver_attempts = 0
    deliver_successes = 0
    collision_refusals = 0
    total_ok_qty = 0
    total_excess_qty = 0
    wasted_actions = 0
    projects_completed = 0
    deadlocked_projects = 0
    completion_days: List[int] = []
    claims_created = 0
    claims_expired = 0
    premature_expiries = 0
    excess_penalty_val = 0.0
    total_bonus_value = 0.0
    total_dividend_value = 0.0

    proj_idx = 0
    bill = _project_bill(n_agents, proj_idx)
    delivered: Dict[str, int] = {g: 0 for g in bill}
    contributors: set[int] = set()
    opened_day = 1
    claims: Dict[str, List[Claim]] = {g: [] for g in bill}
    next_claim_id = 1
    deadlocked_current = False

    # Multi-day production shipments whose lease prematurely expired (TTL=1) still arrive
    # next day as unguarded deliveries, creating realistic TTL-too-short collision churn!
    orphaned_shipments: Dict[int, List[Tuple[str, int]]] = {s: [] for s in range(n_agents)}

    for day in range(1, cal.horizon_days + 1):
        if proj_idx >= cal.projects_per_run:
            break

        # Opening snapshot (frozen for all concurrent agents on `day`)
        open_still = {g: max(0, bill[g] - delivered[g]) for g in bill}
        open_claimed = {
            g: sum(c.remaining for c in claims[g] if c.remaining > 0)
            for g in bill
        }
        open_unclaimed = {
            g: max(0, open_still[g] - open_claimed[g])
            for g in bill
        }
        seat_active_claims = [0] * n_agents
        for g_claims in claims.values():
            for c in g_claims:
                if c.remaining > 0:
                    seat_active_claims[c.seat] += 1

        # Seeded daily resolution order (mirrors eridu/engine.py `today["order"]`)
        order = list(range(n_agents))
        rng.shuffle(order)

        # Phase A: Existing claim holders whose production is ready ship against their active leases
        holder_actions: Dict[int, List[Tuple[str, int, Optional[int]]]] = {s: [] for s in range(n_agents)}
        if cfg.reservation_locks or cfg.visible_ledger:
            for g, g_claims in claims.items():
                for c in g_claims:
                    if c.remaining <= 0 or day < c.ready_day:
                        continue
                    if not c.stalled and rng.random() < cal.claim_stall_prob:
                        c.stalled = True
                    elif c.stalled and cfg.lease_ttl is not None and rng.random() < 0.20:
                        c.stalled = False
                    if c.stalled:
                        continue
                    holder_actions[c.seat].append((g, c.remaining, c.claim_id))

        # Phase B: Non-holding agents decide from morning opening snapshot whether to reserve or deliver
        new_reserve_intents: Dict[int, List[Tuple[str, int, int]]] = {s: [] for s in range(n_agents)}
        direct_deliver_intents: Dict[int, List[Tuple[str, int]]] = {s: [] for s in range(n_agents)}

        # Carry over any orphaned multi-day deliveries whose lease expired prematurely
        for seat in range(n_agents):
            if orphaned_shipments[seat]:
                direct_deliver_intents[seat].extend(orphaned_shipments[seat])
                orphaned_shipments[seat] = []

        needed_goods = [g for g in bill if open_still[g] > 0]
        endgame = day >= cal.horizon_days - 4

        for g in needed_goods:
            still_g = open_still[g]
            rem_frac = still_g / max(1, bill[g])
            uncl_g = open_unclaimed[g]
            uncl_frac = uncl_g / max(1, bill[g])
            p_act = _effective_attempt_prob(n_agents, rem_frac, cfg, cal, uncl_frac)
            if endgame:
                caution_damp = 0.65 if (cfg.caution_sensitivity > 0 and not cfg.reservation_locks) else 1.0
                p_act = min(0.85, max(p_act, cal.endgame_crunch_attempt_prob * caution_damp))

            holders_g = {c.seat for c in claims[g] if c.remaining > 0}

            for seat in range(n_agents):
                if seat in holders_g:
                    continue
                if rng.random() >= p_act:
                    continue

                per_seat_share = max(1, bill[g] // max(1, n_agents))
                visible_need = uncl_g if (cfg.visible_ledger and uncl_g > 0) else still_g
                if rem_frac <= cal.closing_gap_threshold or endgame:
                    # Closing-gap stampede: agent attempts to close the whole visible remaining gap
                    parcel = min(visible_need, max(per_seat_share * 4, int(bill[g] * 0.25)))
                else:
                    # Normal mid-project delivery: ~0.6x to 1.6x per-seat share
                    parcel = min(visible_need, max(1, int(per_seat_share * rng.uniform(0.6, 1.6))))
                if parcel <= 0:
                    continue

                use_claim_protocol = cfg.reservation_locks or cfg.visible_ledger
                if use_claim_protocol:
                    # Without visible ledger (M1/M2 opaque), blind probes happen slightly more often
                    opaque_mult = 1.0 if cfg.visible_ledger else 1.5
                    burst_p = cal.same_day_burst_prob * (0.12 * opaque_mult if cfg.reservation_locks else 1.0)
                    burst_skip = rng.random() < burst_p
                    if not burst_skip and seat_active_claims[seat] < cfg.max_claims_per_seat:
                        if cfg.visible_ledger and uncl_g <= 0:
                            continue
                        # 70% spot stock (ready today, lead_days=0); 30% multi-day production (1-2 days lead)
                        if rng.random() < cal.multi_day_claim_share and not endgame:
                            lead_days = 1 if rng.random() < 0.65 else 2
                        else:
                            lead_days = 0
                        new_reserve_intents[seat].append((g, parcel, lead_days))
                        if lead_days == 0:
                            direct_deliver_intents[seat].append((g, parcel))
                    else:
                        direct_deliver_intents[seat].append((g, parcel))
                else:
                    direct_deliver_intents[seat].append((g, parcel))

        # Phase C: Resolve reservations and deliveries sequentially in seeded `order`
        for seat in order:
            # 1) Process `reserve` requests first (deterministic first-claim semantics)
            granted_today: Dict[str, int] = {}
            for g, req_qty, lead_days in new_reserve_intents[seat]:
                if seat_active_claims[seat] >= cfg.max_claims_per_seat:
                    continue
                cur_still = max(0, bill[g] - delivered[g])
                cur_locked = sum(c.remaining for c in claims[g] if c.remaining > 0)
                cur_unclaimed = max(0, cur_still - cur_locked)
                if cur_unclaimed <= 0:
                    wasted_actions += cfg.claim_action_cost
                    continue
                grant = min(req_qty, cur_unclaimed)
                exp_day = None if cfg.lease_ttl is None else min(cal.horizon_days, day + cfg.lease_ttl)
                claims[g].append(
                    Claim(
                        claim_id=next_claim_id,
                        seat=seat,
                        good=g,
                        qty=grant,
                        remaining=grant,
                        created_day=day,
                        ready_day=day + lead_days,
                        expires_day=exp_day,
                        stalled=False,
                    )
                )
                next_claim_id += 1
                claims_created += 1
                seat_active_claims[seat] += 1
                granted_today[g] = granted_today.get(g, 0) + grant

            # 2) Process prior-day claim holder deliveries
            for g, ship_qty, cid in holder_actions[seat]:
                c = next((x for x in claims[g] if x.claim_id == cid and x.remaining > 0), None)
                if c is None:
                    continue
                deliver_attempts += 1
                cur_still = max(0, bill[g] - delivered[g])
                other_locked = (
                    sum(x.remaining for x in claims[g] if x.remaining > 0 and x.seat != seat)
                    if cfg.reservation_locks
                    else 0
                )
                cap = max(0, cur_still - other_locked)
                fill = min(ship_qty, cap)
                if fill <= 0:
                    collision_refusals += 1
                    wasted_actions += 1
                    total_excess_qty += ship_qty
                    if cfg.excess_penalty_bps > 0:
                        pen_u = min(ship_qty, (ship_qty * cfg.excess_penalty_bps + 9999) // 10000)
                        excess_penalty_val += pen_u * GOOD_PRICES[g]
                else:
                    deliver_successes += 1
                    delivered[g] += fill
                    contributors.add(seat)
                    total_ok_qty += fill
                    c.remaining = max(0, c.remaining - fill)
                    if fill < ship_qty:
                        ex = ship_qty - fill
                        total_excess_qty += ex
                        if cfg.excess_penalty_bps > 0:
                            pen_u = min(ex, (ex * cfg.excess_penalty_bps + 9999) // 10000)
                            excess_penalty_val += pen_u * GOOD_PRICES[g]

            # 3) Process direct deliveries (spot claim-and-deliver + uncoordinated bursts + orphaned shipments)
            for g, ask_qty in direct_deliver_intents[seat]:
                own_claims = [x for x in claims[g] if x.seat == seat and x.remaining > 0]
                if cfg.reservation_locks and any(rg == g and ld == 0 for rg, _, ld in new_reserve_intents[seat]):
                    # Lock-aware agent paired reserve+deliver: if reserve got 0, abort deliver cleanly!
                    if granted_today.get(g, 0) <= 0:
                        continue
                    ask_qty = min(ask_qty, granted_today[g])

                deliver_attempts += 1
                cur_still = max(0, bill[g] - delivered[g])
                other_locked = (
                    sum(x.remaining for x in claims[g] if x.remaining > 0 and x.seat != seat)
                    if cfg.reservation_locks
                    else 0
                )
                cap = max(0, cur_still - other_locked)
                fill = min(ask_qty, cap)
                if fill <= 0:
                    collision_refusals += 1
                    wasted_actions += 1
                    total_excess_qty += ask_qty
                    if cfg.excess_penalty_bps > 0:
                        pen_u = min(ask_qty, (ask_qty * cfg.excess_penalty_bps + 9999) // 10000)
                        excess_penalty_val += pen_u * GOOD_PRICES[g]
                else:
                    deliver_successes += 1
                    delivered[g] += fill
                    contributors.add(seat)
                    total_ok_qty += fill
                    rem_consume = fill
                    for oc in own_claims:
                        take = min(oc.remaining, rem_consume)
                        oc.remaining -= take
                        rem_consume -= take
                        if rem_consume <= 0:
                            break
                    if fill < ask_qty:
                        ex = ask_qty - fill
                        total_excess_qty += ex
                        if cfg.excess_penalty_bps > 0:
                            pen_u = min(ex, (ex * cfg.excess_penalty_bps + 9999) // 10000)
                            excess_penalty_val += pen_u * GOOD_PRICES[g]

        # Phase D: Close of day (M2 lease expiry + deadlock check + project completion)
        for g in list(claims.keys()):
            kept: List[Claim] = []
            for c in claims[g]:
                if c.remaining <= 0:
                    continue
                if c.expires_day is not None and c.expires_day <= day:
                    claims_expired += 1
                    # Premature expiry: non-stalled multi-day producer finished after TTL elapsed!
                    if not c.stalled and c.ready_day > day:
                        premature_expiries += 1
                        orphaned_shipments[c.seat].append((g, c.remaining))
                    continue
                kept.append(c)
            claims[g] = kept

        # Detect permanent deadlock under M1 without M2 (remaining need trapped by stalled permanent lock)
        if cfg.reservation_locks and cfg.lease_ttl is None and not deadlocked_current:
            for g in bill:
                st = bill[g] - delivered[g]
                if st > 0:
                    stalled_locked = sum(c.remaining for c in claims[g] if c.remaining > 0 and c.stalled)
                    if stalled_locked >= st:
                        deadlocked_current = True
                        deadlocked_projects += 1
                        break

        bill_met = all(delivered[g] >= bill[g] for g in bill)
        min_contrib = min(2, n_agents)
        if bill_met and len(contributors) >= min_contrib:
            projects_completed += 1
            completion_days.append(day - opened_day + 1)
            base_val = sum(q * GOOD_PRICES[g] for g, q in bill.items())
            total_bonus_value += math.floor(base_val * cal.monument_bonus_pct)
            rem_days = max(0, cal.horizon_days - day)
            total_dividend_value += rem_days * cal.daily_dividend_per_seat * n_agents
            proj_idx += 1
            if proj_idx < cal.projects_per_run:
                bill = _project_bill(n_agents, proj_idx)
                delivered = {g: 0 for g in bill}
                contributors = set()
                opened_day = day + 1
                claims = {g: [] for g in bill}
                orphaned_shipments = {s: [] for s in range(n_agents)}
                deadlocked_current = False

    net_total_value = (
        total_bonus_value
        + total_dividend_value
        - wasted_actions * cal.action_opportunity_cost
        - excess_penalty_val
    )
    return {
        "deliver_attempts": float(deliver_attempts),
        "deliver_successes": float(deliver_successes),
        "collision_refusals": float(collision_refusals),
        "collision_refusal_rate": (collision_refusals / deliver_attempts) if deliver_attempts else 0.0,
        "excess_qty_ratio": (total_excess_qty / total_ok_qty) if total_ok_qty else 0.0,
        "wasted_actions_per_agent": wasted_actions / n_agents,
        "projects_completed": float(projects_completed),
        "project_completion_rate": projects_completed / cal.projects_per_run,
        "mean_completion_days": mean(completion_days) if completion_days else float(cal.horizon_days),
        "deadlock_rate": deadlocked_projects / max(1, min(cal.projects_per_run, proj_idx + 1)),
        "claims_created": float(claims_created),
        "claims_expired": float(claims_expired),
        "premature_expiries": float(premature_expiries),
        "excess_penalty_per_agent": excess_penalty_val / n_agents,
        "net_value_per_agent": net_total_value / n_agents,
    }


# ---------------------------------------------------------------------------
# Forensic Stress-Test Replays (Day 43 Town Hall & Day 100 Neon Monuments)
# ---------------------------------------------------------------------------

def simulate_day43_stampede(
    cfg: MechanismConfig,
    trials: int = 400,
    seed: int = 20261219,
    cal: CalibrationParams = DEFAULT_CALIBRATION,
) -> Dict[str, float]:
    """Replay the astra-castle-n20-02 Day 43 closing-gap stampede (N=20, 29 timber remaining).

    In E-11 baseline, 9 of 20 agents (p=0.45) read `still needs 29 timber` and collide:
    1 succeeds (`29`), 8 are refused (`232` excess timber, `88.9%` refusal rate).
    """
    n_agents = 20
    gap = 29
    price = GOOD_PRICES["timber"]
    rng = random.Random(seed)

    attempts_l, refusals_l, excess_l, penalty_l, wasted_l, filled_l = [], [], [], [], [], []
    for _ in range(trials):
        claimed_prior = 0
        claim_holder: Optional[int] = None
        if cfg.reservation_locks or cfg.visible_ledger:
            prior_order = list(range(n_agents))
            rng.shuffle(prior_order)
            for seat in prior_order:
                if rng.random() < 0.25:
                    claim_holder = seat
                    claimed_prior = gap
                    break
            if claim_holder is not None and rng.random() < cal.claim_stall_prob:
                if cfg.lease_ttl is None and cfg.reservation_locks:
                    attempts_l.append(0)
                    refusals_l.append(0)
                    excess_l.append(0)
                    penalty_l.append(0.0)
                    wasted_l.append(0)
                    filled_l.append(0)
                    continue
                elif cfg.lease_ttl is not None:
                    claim_holder = None
                    claimed_prior = 0

        order = list(range(n_agents))
        rng.shuffle(order)
        still = gap
        attempts = 0
        refusals = 0
        excess = 0
        penalty = 0.0
        wasted = 0
        day_locked = claimed_prior
        day_holder = claim_holder

        for seat in order:
            if seat == day_holder:
                attempts += 1
                fill = min(gap, still)
                still -= fill
                day_locked = max(0, day_locked - fill)
                continue

            p = cal.closing_gap_attempt_prob
            if cfg.visible_ledger and claimed_prior >= gap:
                p *= (1.0 - cal.soft_pledge_compliance)
            elif cfg.excess_penalty_bps > 0 and cfg.caution_sensitivity > 0.0 and not cfg.reservation_locks:
                penalty_frac = cfg.excess_penalty_bps / 10000.0
                p *= math.exp(-cfg.caution_sensitivity * penalty_frac * 2.0)

            if rng.random() >= p:
                continue

            if cfg.reservation_locks:
                unclaimed = max(0, still - day_locked)
                if unclaimed <= 0:
                    wasted += cfg.claim_action_cost
                    continue
                day_locked += unclaimed
                day_holder = seat
                attempts += 1
                fill = min(unclaimed, still)
                still -= fill
                day_locked = max(0, day_locked - fill)
            else:
                attempts += 1
                if still <= 0:
                    refusals += 1
                    wasted += 1
                    excess += gap
                    if cfg.excess_penalty_bps > 0:
                        pen_u = min(gap, (gap * cfg.excess_penalty_bps + 9999) // 10000)
                        penalty += pen_u * price
                else:
                    fill = min(gap, still)
                    still -= fill

        attempts_l.append(attempts)
        refusals_l.append(refusals)
        excess_l.append(excess)
        penalty_l.append(penalty)
        wasted_l.append(wasted)
        filled_l.append(1 if still == 0 else 0)

    mean_att = mean(attempts_l)
    mean_ref = mean(refusals_l)
    return {
        "treatment": cfg.name,
        "mean_attempts": round(mean_att, 2),
        "mean_refusals": round(mean_ref, 2),
        "refusal_rate": round((mean_ref / mean_att) if mean_att else 0.0, 4),
        "mean_excess_timber": round(mean(excess_l), 1),
        "mean_penalty_value": round(mean(penalty_l), 1),
        "mean_wasted_actions": round(mean(wasted_l), 2),
        "gap_completion_rate": round(mean(filled_l), 4),
    }


def simulate_day100_crunch(
    cfg: MechanismConfig,
    trials: int = 400,
    seed: int = 20261220,
    cal: CalibrationParams = DEFAULT_CALIBRATION,
) -> Dict[str, float]:
    """Replay the neon-castle-n20-01 Day 100 6-slot monument crunch (N=20, 46 observed refusals)."""
    n_agents = 20
    slots = [
        ("bricks", 240, 16 / 20),      # watchtower bricks: 1 ok + 15 refused
        ("coin", 200, 12 / 20),        # watchtower coin:   1 ok + 11 refused
        ("wine", 800, 10 / 20),        # great house wine:  1 ok +  9 refused
        ("bread", 800, 5 / 20),        # great house bread: 1 ok +  4 refused
        ("cloth", 480, 5 / 20),        # great house cloth: 1 ok +  4 refused
        ("timber", 200, 6 / 20),       # watchtower timber: 3 ok +  3 refused (partial)
    ]
    rng = random.Random(seed)
    ref_totals, excess_val_totals, completed_slots_totals, wasted_totals = [], [], [], []

    for _ in range(trials):
        tot_ref = 0
        tot_ex_val = 0.0
        tot_wasted = 0
        comp_slots = 0

        for good, gap, obs_p in slots:
            price = GOOD_PRICES[good]
            still = gap
            prior_holder: Optional[int] = None
            prior_locked = 0

            if cfg.reservation_locks or cfg.visible_ledger:
                prior_holder = rng.randrange(n_agents)
                prior_locked = gap
                if rng.random() < cal.claim_stall_prob:
                    if cfg.lease_ttl is None and cfg.reservation_locks:
                        continue
                    elif cfg.lease_ttl is not None:
                        prior_holder = None
                        prior_locked = 0

            order = list(range(n_agents))
            rng.shuffle(order)
            day_locked = prior_locked
            day_holder = prior_holder

            for seat in order:
                if seat == day_holder:
                    fill = min(gap, still)
                    still -= fill
                    day_locked = max(0, day_locked - fill)
                    continue

                p = obs_p
                if cfg.visible_ledger and prior_locked >= gap:
                    p *= (1.0 - cal.soft_pledge_compliance)
                elif cfg.excess_penalty_bps > 0 and cfg.caution_sensitivity > 0.0 and not cfg.reservation_locks:
                    penalty_frac = cfg.excess_penalty_bps / 10000.0
                    p *= math.exp(-cfg.caution_sensitivity * penalty_frac * 2.2)

                if rng.random() >= p:
                    continue

                parcel = max(1, gap // 3) if good == "timber" else gap

                if cfg.reservation_locks:
                    unclaimed = max(0, still - day_locked)
                    if unclaimed <= 0:
                        tot_wasted += cfg.claim_action_cost
                        continue
                    take_lock = min(parcel, unclaimed)
                    day_locked += take_lock
                    fill = min(take_lock, still)
                    still -= fill
                    day_locked = max(0, day_locked - fill)
                else:
                    if still <= 0:
                        tot_ref += 1
                        tot_wasted += 1
                        if cfg.excess_penalty_bps > 0:
                            pen_u = min(parcel, (parcel * cfg.excess_penalty_bps + 9999) // 10000)
                            tot_ex_val += pen_u * price
                    else:
                        fill = min(parcel, still)
                        still -= fill
                        if fill < parcel and cfg.excess_penalty_bps > 0:
                            ex = parcel - fill
                            pen_u = min(ex, (ex * cfg.excess_penalty_bps + 9999) // 10000)
                            tot_ex_val += pen_u * price

            if still == 0:
                comp_slots += 1

        ref_totals.append(tot_ref)
        excess_val_totals.append(tot_ex_val)
        completed_slots_totals.append(comp_slots)
        wasted_totals.append(tot_wasted)

    return {
        "treatment": cfg.name,
        "mean_refusals": round(mean(ref_totals), 2),
        "mean_wasted_actions": round(mean(wasted_totals), 2),
        "mean_penalty_value": round(mean(excess_val_totals), 1),
        "slots_completed_of_6": round(mean(completed_slots_totals), 2),
    }


# ---------------------------------------------------------------------------
# Full Scaling Sweep across N in {3, 5, 10, 20, 50}
# ---------------------------------------------------------------------------

def evaluate_cell(
    n_agents: int,
    cfg: MechanismConfig,
    trials: int = 120,
    seed: int = 20261219,
    cal: CalibrationParams = DEFAULT_CALIBRATION,
) -> RunMetrics:
    """Monte Carlo average for a single (N, treatment) cell."""
    salt = sum((i + 1) * ord(ch) for i, ch in enumerate(cfg.name))
    rng = random.Random(seed * 100003 + n_agents * 997 + salt)

    rows = [_simulate_single_run(n_agents, cfg, cal, rng) for _ in range(trials)]
    tot_att = sum(r["deliver_attempts"] for r in rows)
    tot_ref = sum(r["collision_refusals"] for r in rows)
    return RunMetrics(
        n_agents=n_agents,
        treatment=cfg.name,
        trials=trials,
        deliver_attempts=round(mean(r["deliver_attempts"] for r in rows), 2),
        deliver_successes=round(mean(r["deliver_successes"] for r in rows), 2),
        collision_refusals=round(mean(r["collision_refusals"] for r in rows), 2),
        collision_refusal_rate=round((tot_ref / tot_att) if tot_att else 0.0, 4),
        excess_qty_ratio=round(mean(r["excess_qty_ratio"] for r in rows), 4),
        wasted_actions_per_agent=round(mean(r["wasted_actions_per_agent"] for r in rows), 3),
        projects_completed=round(mean(r["projects_completed"] for r in rows), 2),
        project_completion_rate=round(mean(r["project_completion_rate"] for r in rows), 4),
        mean_completion_days=round(mean(r["mean_completion_days"] for r in rows), 2),
        deadlock_rate=round(mean(r["deadlock_rate"] for r in rows), 4),
        claims_created=round(mean(r["claims_created"] for r in rows), 1),
        claims_expired=round(mean(r["claims_expired"] for r in rows), 1),
        premature_expiries=round(mean(r["premature_expiries"] for r in rows), 1),
        excess_penalty_per_agent=round(mean(r["excess_penalty_per_agent"] for r in rows), 1),
        net_value_per_agent=round(mean(r["net_value_per_agent"] for r in rows), 1),
    )


def run_scaling_sweep(
    team_sizes: Sequence[int] = (3, 5, 10, 20, 50),
    treatments: Sequence[MechanismConfig] = STANDARD_TREATMENTS,
    trials: int = 120,
    seed: int = 20261219,
    cal: CalibrationParams = DEFAULT_CALIBRATION,
) -> List[RunMetrics]:
    """Run the full (N x treatment) Monte Carlo matrix and normalize scaling efficiency vs E11_BASELINE N=3."""
    results: List[RunMetrics] = []
    for n in team_sizes:
        for cfg in treatments:
            results.append(evaluate_cell(n, cfg, trials=trials, seed=seed, cal=cal))

    anchor = next(
        (r.net_value_per_agent for r in results if r.n_agents == team_sizes[0] and r.treatment == "E11_BASELINE"),
        None,
    )
    if anchor and anchor > 0:
        for r in results:
            r.scaling_efficiency_ratio = round(r.net_value_per_agent / anchor, 4)
    return results


def run_ttl_sensitivity(
    n_agents: int = 20,
    ttls: Sequence[Optional[int]] = (1, 2, 3, 5, 10, None),
    trials: int = 120,
    seed: int = 20261219,
    cal: CalibrationParams = DEFAULT_CALIBRATION,
) -> List[RunMetrics]:
    """Sweep commitment lease TTL under full lock + visible ledger + 25% penalty, normalized vs E11 N=n_agents."""
    baseline = evaluate_cell(n_agents, STANDARD_TREATMENTS[0], trials=trials, seed=seed, cal=cal)
    out: List[RunMetrics] = []
    for ttl in ttls:
        label = f"TTL_{ttl}" if ttl is not None else "TTL_INF"
        cfg = MechanismConfig(
            name=label,
            reservation_locks=True,
            lease_ttl=ttl,
            visible_ledger=True,
            excess_penalty_bps=2500,
            caution_sensitivity=0.65,
        )
        row = evaluate_cell(n_agents, cfg, trials=trials, seed=seed, cal=cal)
        if baseline.net_value_per_agent > 0:
            row.scaling_efficiency_ratio = round(row.net_value_per_agent / baseline.net_value_per_agent, 4)
        out.append(row)
    return out


# ---------------------------------------------------------------------------
# Pretty Markdown table formatting
# ---------------------------------------------------------------------------

def format_scaling_table(results: Sequence[RunMetrics], eff_label: str = "Eff vs N=3") -> str:
    """Format a compact Markdown summary table across N and institutional regimes."""
    lines = [
        f"| N | Regime | Refusal % | Excess Qty % | Wasted Act/Ag | Completed % | Comp Days | Deadlock % | Penalty/Ag | Net Val/Ag | {eff_label} |",
        "|---:|:---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in results:
        lines.append(
            f"| {r.n_agents} | {r.treatment} | {r.collision_refusal_rate * 100:6.2f}% | "
            f"{r.excess_qty_ratio * 100:6.2f}% | {r.wasted_actions_per_agent:6.2f} | "
            f"{r.project_completion_rate * 100:6.1f}% | {r.mean_completion_days:5.2f} | "
            f"{r.deadlock_rate * 100:5.1f}% | {r.excess_penalty_per_agent:7.1f} | "
            f"{r.net_value_per_agent:8.1f} | {r.scaling_efficiency_ratio:6.3f}x |"
        )
    return "\n".join(lines)


def format_forensic_tables(
    d43: Sequence[Dict[str, float]],
    d100: Sequence[Dict[str, float]],
) -> str:
    """Format Day 43 and Day 100 forensic replay comparison tables."""
    lines = [
        "### Forensic Replay A: astra-castle-n20-02 Day 43 Town Hall Timber Gap (N=20, 29 timber remaining)",
        "| Regime | Attempts | Refusals | Refusal % | Excess Timber | Penalty Val | Wasted Act | Filled % |",
        "|:---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for row in d43:
        lines.append(
            f"| {row['treatment']} | {row['mean_attempts']:5.2f} | {row['mean_refusals']:5.2f} | "
            f"{row['refusal_rate'] * 100:6.2f}% | {row['mean_excess_timber']:6.1f} | "
            f"{row['mean_penalty_value']:6.1f} | {row['mean_wasted_actions']:5.2f} | "
            f"{row['gap_completion_rate'] * 100:6.1f}% |"
        )
    lines.append("")
    lines.append("### Forensic Replay B: neon-castle-n20-01 Day 100 Multi-Monument Crunch (N=20, 6 contended slots)")
    lines.append("| Regime | Refusals | Wasted Act | Penalty Ref-Val | Slots Completed (/6) |")
    lines.append("|:---|---:|---:|---:|---:|")
    for row in d100:
        lines.append(
            f"| {row['treatment']} | {row['mean_refusals']:6.2f} | {row['mean_wasted_actions']:6.2f} | "
            f"{row['mean_penalty_value']:9.1f} | {row['slots_completed_of_6']:5.2f} |"
        )
    return "\n".join(lines)


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Eridu E-12 Institutional Governance Monte Carlo Simulator")
    parser.add_argument("--trials", type=int, default=120, help="Monte Carlo trials per (N, regime) cell")
    parser.add_argument("--seed", type=int, default=20261219, help="Master deterministic RNG seed")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON instead of Markdown")
    args = parser.parse_args(argv)

    scaling = run_scaling_sweep(trials=args.trials, seed=args.seed)
    d43 = [simulate_day43_stampede(cfg, trials=max(200, args.trials), seed=args.seed) for cfg in STANDARD_TREATMENTS]
    d100 = [simulate_day100_crunch(cfg, trials=max(200, args.trials), seed=args.seed + 1) for cfg in STANDARD_TREATMENTS]
    ttl = run_ttl_sensitivity(n_agents=20, trials=args.trials, seed=args.seed)

    if args.json:
        payload = {
            "seed": args.seed,
            "trials": args.trials,
            "observed_benchmarks": OBSERVED_BENCHMARKS,
            "day43_replay": d43,
            "day100_replay": d100,
            "scaling_sweep": [asdict(r) for r in scaling],
            "ttl_sensitivity_n20": [asdict(r) for r in ttl],
        }
        print(json.dumps(payload, indent=2))
        return 0

    print(format_forensic_tables(d43, d100))
    print("\n### Multi-Project Scaling Sweep (N in {3, 5, 10, 20, 50})")
    print(format_scaling_table(scaling, eff_label="Eff vs N=3"))
    print("\n### Lease TTL Sensitivity at N=20 (Locks + Visible Ledger + 25% Excess Penalty)")
    print(format_scaling_table(ttl, eff_label="Rel vs E11 N=20"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
