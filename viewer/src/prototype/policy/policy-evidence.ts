/**
 * OpenERiDU Sprint 3 — Evidence-Honest Policy Execution Joiner (`policy/policy-evidence.ts`)
 *
 * Strictly DOM-free and Three.js-free.
 * Joins recorded `policy_fired` / `policy_evaluated` events to confirmed downstream
 * effects strictly via `cause_eid` / `fill_msg_id` (NEVER firing-based inference, NEVER
 * aggregate cart coincidence, NEVER substituting end-of-day stock for evaluation-time stock).
 */

import type { ObserverEvent } from "../../events.gen";
import type { MachineSnapshot, Snapshot } from "../../types";
import type {
  AgentDistrictData,
  CartLedgerLeg,
  CartTrip,
  ConfirmedEffect,
  PolicyCircuit,
  PolicyExecutionEvidence,
  PolicyRecord,
  PolicyRefusalReasonCode,
  PredicateNode,
  ResearchDayFrame,
} from "../types";
import {
  normalizePolicyId,
  normalizeSeatRef,
  parseBuildingRole,
  parseQualifiedSignalRef,
} from "./policy-compiler";

export interface IndexedPolicyFiring {
  eventId: string;
  day: number;
  seat: string;
  rawPolicyId: string;
  policyId: string;
  policyName: string;
  branch: "do" | "else" | "unknown";
  outcome: "applied" | "partial" | "refused";
  completedSteps?: number;
  totalSteps?: number;
  failedStep?: number;
  reason?: string;
  reasonCode?: PolicyRefusalReasonCode;
  reads: Array<Record<string, unknown>>;
  loopPasses: number;
  isFiredEvent: boolean;
}

export interface DayPolicyEvidenceIndex {
  /** All policy_fired / refused / partial policy_evaluated events grouped by `${seat}|${normalizedPolicyId}`. */
  firingsByPolicyKey: Map<string, IndexedPolicyFiring[]>;
  /** Exact `policy_fired` / `policy_evaluated` lookup by event ID (`eid`). */
  firingByEid: Map<string, IndexedPolicyFiring>;
  /** Confirmed downstream effects indexed by `cause_eid`. */
  effectsByCauseEid: Map<string, ConfirmedEffect[]>;
  /** Strict count of recorded `policy_fired` events per seat today (gates sleeping-automation gear ring). */
  firedCountBySeat: Map<string, number>;
  /** `fill_msg_id` captured per `cause_eid` so peer `fill` transfers carry exact request provenance. */
  fillMsgIdByCauseEid: Map<string, string>;
}

const NON_AGENT_TARGET_IDS = new Set<string>([
  "castle",
  "citadel",
  "harbor",
  "market",
  "board",
  "self",
  "broadcast",
  "request_tray",
  "none",
  "null",
  "undefined",
]);

/**
 * Return true strictly when `targetSeat` names a distinct *other* agent seat
 * (never self, never null/empty, never Citadel/Harbor/market/board, and never
 * true in a solo `N <= 1` run).
 */
export function isDistinctPeerSeat(
  targetSeat: string | null | undefined,
  ownerSeat: string,
  seatsOrAgentCount?: readonly string[] | number,
): boolean {
  if (!targetSeat) return false;
  const trimmed = targetSeat.trim();
  if (!trimmed) return false;
  if (trimmed === ownerSeat) return false;
  if (NON_AGENT_TARGET_IDS.has(trimmed.toLowerCase())) return false;
  if (typeof seatsOrAgentCount === "number") {
    if (seatsOrAgentCount <= 1) return false;
  } else if (seatsOrAgentCount) {
    if (seatsOrAgentCount.length <= 1) return false;
    if (!seatsOrAgentCount.includes(trimmed)) return false;
  }
  return true;
}

/**
 * Collect all distinct peer agent seats referenced by a policy's inward signals,
 * outward broadcasts, legacy actions, or compiled circuit branches.
 * Always returns `[]` for solo (`N <= 1`) runs.
 */
export function collectCrossAgentPeers(
  policy: Pick<PolicyRecord, "seat" | "inwardSignals" | "outwardBroadcasts" | "actions" | "circuit">,
  seatsOrAgentCount?: readonly string[] | number,
): string[] {
  if (typeof seatsOrAgentCount === "number" && seatsOrAgentCount <= 1) return [];
  if (Array.isArray(seatsOrAgentCount) && seatsOrAgentCount.length <= 1) return [];

  const peers = new Set<string>();
  for (const s of policy.inwardSignals ?? []) {
    if (isDistinctPeerSeat(s.ownerSeat, policy.seat, seatsOrAgentCount)) peers.add(s.ownerSeat);
  }
  for (const b of policy.outwardBroadcasts ?? []) {
    for (const t of b.targetSeats ?? []) {
      if (isDistinctPeerSeat(t, policy.seat, seatsOrAgentCount)) peers.add(t);
    }
  }
  for (const a of policy.actions ?? []) {
    if (isDistinctPeerSeat(a.targetSeat, policy.seat, seatsOrAgentCount)) peers.add(a.targetSeat!);
  }
  const ops = [...(policy.circuit?.thenBranch ?? []), ...(policy.circuit?.elseBranch ?? [])];
  for (const op of ops) {
    if (op.targetKind && op.targetKind !== "seat" && op.targetKind !== "broadcast") continue;
    if (isDistinctPeerSeat(op.targetSeat, policy.seat, seatsOrAgentCount)) peers.add(op.targetSeat!);
    for (const t of op.targetSeats ?? []) {
      if (isDistinctPeerSeat(t, policy.seat, seatsOrAgentCount)) peers.add(t);
    }
  }
  return Array.from(peers);
}

/**
 * Canonical pure classifier: true strictly when `policy` references at least one
 * distinct other agent seat. Never true for solo (`N <= 1`) runs or for policies
 * that only target self, Citadel/Castle, Harbor, Market, Board, or null.
 */
export function isCrossAgentPolicy(
  policy: Pick<PolicyRecord, "seat" | "inwardSignals" | "outwardBroadcasts" | "actions" | "circuit">,
  seatsOrAgentCount?: readonly string[] | number,
): boolean {
  return collectCrossAgentPeers(policy, seatsOrAgentCount).length > 0;
}

/** Classify raw engine refusal reason strings into one of the 6 zero-text reason glyph codes. */
export function classifyRefusalReason(reason: string | undefined): PolicyRefusalReasonCode | undefined {
  if (!reason) return undefined;
  const r = reason.toLowerCase();
  if (/import|broken|missing entry|library/.test(r)) return "broken_import";
  if (/coin|cash|afford|debt|credit|fund|budget/.test(r)) return "insufficient_coin";
  if (/order|no open|no eligible request|deadline|expired/.test(r)) return "no_open_order";
  if (/quota|cap|full|limit|allowance|slot|capacity|worker|no_actions/.test(r)) return "quota_or_capacity";
  if (/stock|not enough|insufficient|short|reserve|need/.test(r)) return "insufficient_stock";
  return "other";
}

function extractLoopPasses(d: Record<string, unknown>): number {
  const loopsArr = Array.isArray(d.loops) ? d.loops : null;
  if (loopsArr) {
    return loopsArr.reduce((acc, item) => {
      const rec = item as Record<string, unknown>;
      const p =
        typeof rec?.iterations === "number"
          ? rec.iterations
          : typeof rec?.passes === "number"
            ? rec.passes
            : 1;
      return acc + Math.max(0, p);
    }, 0);
  }
  if (typeof d.passes === "number") return Math.max(0, d.passes - 1);
  if (typeof d.loop_passes === "number") return Math.max(0, d.loop_passes - 1);
  return 0;
}

const NON_EFFECT_FLOW_CAUSES = new Set<string>([
  "production",
  "consumption",
  "upkeep",
  "tax",
  "cost",
  "processing",
  "refund",
  "escrow_out",
  "settled_escrow",
]);

/**
 * Build a single-day evidence index strictly from recorded observer events.
 * Order-independent: pass 1 indexes all policy firings by `eid`, pass 2 joins downstream effects by `cause_eid`.
 */
export function buildDayPolicyEvidenceIndex(
  events: readonly ObserverEvent[],
  seats: readonly string[],
  day: number,
  buildingRoleById?: ReadonlyMap<string, string>,
): DayPolicyEvidenceIndex {
  const firingsByPolicyKey = new Map<string, IndexedPolicyFiring[]>();
  const firingByEid = new Map<string, IndexedPolicyFiring>();
  const effectsByCauseEid = new Map<string, ConfirmedEffect[]>();
  const firedCountBySeat = new Map<string, number>();
  const fillMsgIdByCauseEid = new Map<string, string>();

  // Pass 1: Index all `policy_fired` / `policy_evaluated` events & capture `fill_msg_id` markers.
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    const d = (ev.data ?? {}) as Record<string, unknown>;
    const causeEid = typeof ev.cause_eid === "string" && ev.cause_eid ? ev.cause_eid : "";
    if (causeEid && typeof d.fill_msg_id === "string" && d.fill_msg_id) {
      fillMsgIdByCauseEid.set(causeEid, d.fill_msg_id);
    }

    if (ev.type !== "policy_fired" && ev.type !== "policy_evaluated") continue;
    const rawSeat = ev.seat ?? (typeof d.seat === "string" ? d.seat : "");
    const seat = normalizeSeatRef(rawSeat, seats, rawSeat) ?? rawSeat;
    const rawPid =
      typeof d.policy === "string" && d.policy
        ? d.policy
        : typeof d.policy_id === "string" && d.policy_id
          ? d.policy_id
          : typeof d.id === "string" && d.id
            ? d.id
            : "";
    const policyId = normalizePolicyId(rawPid);
    if (!seat || !policyId) continue;

    const outcomeRaw =
      typeof d.outcome === "string"
        ? d.outcome
        : typeof d.status === "string"
          ? d.status
          : "applied";
    const isFiredEvent = ev.type === "policy_fired";
    if (!isFiredEvent && outcomeRaw !== "refused" && outcomeRaw !== "partial") continue;

    const outcome: PolicyExecutionEvidence["outcome"] =
      outcomeRaw === "refused" ? "refused" : outcomeRaw === "partial" ? "partial" : "applied";
    const branch: PolicyExecutionEvidence["branch"] =
      d.branch === "do" ? "do" : d.branch === "else" ? "else" : "unknown";
    const eventId =
      typeof ev.eid === "string" && ev.eid ? ev.eid : `d${day}:syn_${i}`;
    const policyName =
      typeof d.name === "string" && d.name ? d.name : policyId;
    const reason = typeof d.reason === "string" && d.reason ? d.reason : undefined;

    const rec: IndexedPolicyFiring = {
      eventId,
      day: typeof ev.day === "number" ? ev.day : day,
      seat,
      rawPolicyId: rawPid,
      policyId,
      policyName,
      branch,
      outcome,
      ...(typeof d.steps_ok === "number" ? { completedSteps: d.steps_ok } : {}),
      ...(typeof d.steps_total === "number" ? { totalSteps: d.steps_total } : {}),
      ...(typeof d.failed_step === "number" ? { failedStep: d.failed_step } : {}),
      ...(reason ? { reason, reasonCode: classifyRefusalReason(reason) } : {}),
      reads: Array.isArray(d.reads)
        ? (d.reads.filter((r) => r && typeof r === "object") as Array<Record<string, unknown>>)
        : [],
      loopPasses: extractLoopPasses(d),
      isFiredEvent,
    };

    if (isFiredEvent) {
      firedCountBySeat.set(seat, (firedCountBySeat.get(seat) ?? 0) + 1);
    }
    if (isFiredEvent || !firingByEid.has(eventId)) {
      firingByEid.set(eventId, rec);
    }
    const key = `${seat}|${policyId}`;
    let list = firingsByPolicyKey.get(key);
    if (!list) {
      list = [];
      firingsByPolicyKey.set(key, list);
    }
    list.push(rec);
  }

  const pushEffect = (causeEid: string, eff: ConfirmedEffect) => {
    let arr = effectsByCauseEid.get(causeEid);
    if (!arr) {
      arr = [];
      effectsByCauseEid.set(causeEid, arr);
    }
    // Avoid duplicate identical legs (e.g. if both action_applied and resource_flow carry the same legId)
    if (eff.legId && arr.some((x) => x.legId === eff.legId && x.kind === eff.kind)) return;
    arr.push(eff);
  };

  // Pass 2: Join downstream confirmed effects STRICTLY via `cause_eid`.
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    const causeEid = typeof ev.cause_eid === "string" && ev.cause_eid ? ev.cause_eid : "";
    if (!causeEid || !firingByEid.has(causeEid)) continue;

    const d = (ev.data ?? {}) as Record<string, unknown>;
    const rawSeat = ev.seat ?? (typeof d.seat === "string" ? d.seat : "");
    const seat = normalizeSeatRef(rawSeat, seats, rawSeat) ?? rawSeat;
    const legId = typeof ev.eid === "string" && ev.eid ? ev.eid : undefined;

    if (ev.type === "resource_flow") {
      const cause = typeof d.cause === "string" ? d.cause : "";
      if (!cause || NON_EFFECT_FLOW_CAUSES.has(cause)) continue;

      const directed =
        d.counterpart == null &&
        typeof d.good === "string" &&
        typeof d.from === "string" &&
        typeof d.to === "string";
      const good = directed
        ? String(d.good)
        : typeof d.item === "string"
          ? d.item
          : typeof d.good === "string"
            ? d.good
            : "";
      const qty = typeof d.qty === "number" ? d.qty : Number(d.qty ?? 0);
      if (!good || !Number.isFinite(qty) || qty === 0) continue;
      const amount = Math.abs(qty);

      let fromSeat = seat;
      let toSeat: string | undefined;
      let targetKind: ConfirmedEffect["targetKind"] = "seat";
      let kind: ConfirmedEffect["kind"] = "other";

      const fillMsgId =
        (typeof d.fill_msg_id === "string" && d.fill_msg_id) ||
        fillMsgIdByCauseEid.get(causeEid);

      if (directed) {
        if (qty <= 0) continue;
        fromSeat = normalizeSeatRef(d.from, seats, String(d.from)) ?? String(d.from);
        const rawTo = String(d.to);
        if (cause === "sale" || rawTo === "harbor") {
          toSeat = "harbor";
          targetKind = "harbor";
          kind = "sell";
        } else if (rawTo === "castle" || cause === "escrow_in" || cause === "deliver") {
          toSeat = "castle";
          targetKind = "castle";
          kind = "deliver";
        } else {
          toSeat = normalizeSeatRef(rawTo, seats, rawTo) ?? rawTo;
          targetKind = "seat";
          kind = fillMsgId ? "fill" : cause === "take" ? "take" : "give";
        }
      } else if ((cause === "give" || cause === "take") && qty < 0 && typeof d.counterpart === "string") {
        fromSeat = seat;
        toSeat = normalizeSeatRef(d.counterpart, seats, d.counterpart) ?? d.counterpart;
        targetKind = "seat";
        kind = fillMsgId ? "fill" : cause === "take" ? "take" : "give";
      } else if (cause === "escrow_in" && qty < 0) {
        fromSeat = seat;
        toSeat = "castle";
        targetKind = "castle";
        kind = "deliver";
      } else if (cause === "sale" && qty < 0) {
        fromSeat = seat;
        toSeat = "harbor";
        targetKind = "harbor";
        kind = "sell";
      } else {
        continue;
      }

      pushEffect(causeEid, {
        kind,
        good,
        qty: amount,
        fromSeat,
        ...(toSeat ? { toSeat } : {}),
        targetKind,
        causeEid,
        ...(legId ? { legId } : {}),
        ...(fillMsgId ? { msgId: fillMsgId } : {}),
      });
    } else if (ev.type === "building_placed") {
      const ownerRaw = typeof d.owner === "string" ? d.owner : seat;
      const owner = normalizeSeatRef(ownerRaw, seats, ownerRaw) ?? ownerRaw;
      const role = parseBuildingRole(d.building_type ?? d.type);
      pushEffect(causeEid, {
        kind: "build",
        fromSeat: owner,
        toSeat: owner,
        targetKind: "self",
        causeEid,
        ...(legId ? { legId } : {}),
        ...(role ? { targetRole: role } : {}),
      });
    } else if (ev.type === "building_state_changed") {
      const ownerRaw = typeof d.owner === "string" ? d.owner : seat;
      const owner = normalizeSeatRef(ownerRaw, seats, ownerRaw) ?? ownerRaw;
      const st = String(d.state ?? d.pending ?? d.to ?? "").toLowerCase();
      const bId = typeof d.building === "string" ? d.building : "";
      const role =
        parseBuildingRole(d.building_type ?? d.type) ??
        (bId && buildingRoleById ? parseBuildingRole(buildingRoleById.get(bId)) : undefined);
      if (st.includes("upgrad") || st.includes("demolish")) {
        pushEffect(causeEid, {
          kind: st.includes("demolish") ? "demolish" : "upgrade",
          fromSeat: owner,
          toSeat: owner,
          targetKind: "self",
          causeEid,
          ...(legId ? { legId } : {}),
          ...(role ? { targetRole: role } : {}),
        });
      }
    } else if (ev.type === "signal_written") {
      const sigName =
        typeof d.name === "string"
          ? d.name
          : typeof d.signal === "string"
            ? d.signal
            : undefined;
      const kind: ConfirmedEffect["kind"] =
        d.kind === "pulse" || d.pulse === true ? "pulse" : "signal";
      pushEffect(causeEid, {
        kind,
        fromSeat: seat,
        toSeat: seat,
        targetKind: "self",
        causeEid,
        ...(legId ? { legId } : {}),
        ...(sigName ? { signalName: sigName } : {}),
      });
    } else if (ev.type === "message_queued") {
      const msgId = typeof d.message === "string" ? d.message : undefined;
      const rawTo = typeof d.to === "string" ? d.to : "";
      const isBroadcast = rawTo === "all" || Boolean(d.broadcast);
      const toSeat = isBroadcast
        ? undefined
        : normalizeSeatRef(rawTo, seats, seat) ?? (rawTo || undefined);
      pushEffect(causeEid, {
        kind: isBroadcast ? "broadcast" : "tell",
        fromSeat: seat,
        ...(toSeat ? { toSeat } : {}),
        targetKind: isBroadcast ? "self" : "seat",
        causeEid,
        ...(legId ? { legId } : {}),
        ...(msgId ? { msgId } : {}),
      });
    } else if (ev.type === "post_published") {
      pushEffect(causeEid, {
        kind: "post",
        fromSeat: seat,
        toSeat: seat,
        targetKind: "self",
        causeEid,
        ...(legId ? { legId } : {}),
      });
    } else if (ev.type === "action_applied") {
      const verb =
        typeof d.verb === "string"
          ? d.verb
          : typeof d.kind === "string"
            ? d.kind
            : typeof d.action === "string"
              ? d.action
              : "";
      if (verb === "list") {
        const good = typeof d.good === "string" ? d.good : typeof d.item === "string" ? d.item : undefined;
        const qty = typeof d.qty === "number" ? d.qty : undefined;
        pushEffect(causeEid, {
          kind: "list",
          ...(good ? { good } : {}),
          ...(qty !== undefined ? { qty } : {}),
          fromSeat: seat,
          toSeat: seat,
          targetKind: "self",
          causeEid,
          ...(legId ? { legId } : {}),
        });
      } else if (verb === "wake" || verb === "sleep") {
        pushEffect(causeEid, {
          kind: verb,
          fromSeat: seat,
          toSeat: seat,
          targetKind: "self",
          causeEid,
          ...(legId ? { legId } : {}),
        });
      } else if (verb === "flag" || verb === "raise_flag" || verb === "clear_flag") {
        const flagName = typeof d.flag === "string" ? d.flag : typeof d.name === "string" ? d.name : undefined;
        pushEffect(causeEid, {
          kind: "flag",
          fromSeat: seat,
          toSeat: seat,
          targetKind: "self",
          causeEid,
          ...(legId ? { legId } : {}),
          ...(flagName ? { signalName: flagName } : {}),
        });
      }
    }
  }

  return {
    firingsByPolicyKey,
    firingByEid,
    effectsByCauseEid,
    firedCountBySeat,
    fillMsgIdByCauseEid,
  };
}

/**
 * Attach recorded evaluation-time signal read values ONLY when explicitly logged in `d.reads`.
 * BINDING HONESTY RULE: NEVER touches `stock` nodes unless an explicit evaluation-time stock read
 * was logged (EOD stock is NEVER substituted!).
 */
function attachEvaluationReads(
  node: PredicateNode,
  reads: readonly Record<string, unknown>[],
  ownerSeat: string,
  seats: readonly string[],
): PredicateNode {
  if (reads.length === 0) return node;
  if (node.kind === "and" || node.kind === "or") {
    return {
      ...node,
      children: node.children.map((c) => attachEvaluationReads(c, reads, ownerSeat, seats)),
    };
  }
  if (node.kind === "not") {
    return { ...node, child: attachEvaluationReads(node.child, reads, ownerSeat, seats) };
  }
  if (node.kind === "signal") {
    for (const r of reads) {
      const rKind = typeof r.kind === "string" ? r.kind.toLowerCase() : "signal";
      if (rKind !== "signal" && rKind !== "flag") continue;
      const rawRef = r.ref ?? r.name ?? r.signal ?? r.id;
      const rawOwner = r.owner ?? r.seat;
      const parsed =
        rawOwner !== undefined && typeof rawRef === "string"
          ? parseQualifiedSignalRef(rawOwner, rawRef, ownerSeat, seats)
          : parseQualifiedSignalRef(rawRef, undefined, ownerSeat, seats);
      if (!parsed) continue;
      if (parsed.ownerSeat === node.ownerSeat && parsed.signalName === node.signalName) {
        const v = r.value;
        if (typeof v === "boolean" || typeof v === "number") {
          return { ...node, evalValue: v, ...(r.broken ? { broken: true } : {}) };
        }
      }
    }
  }
  // Explicitly DO NOT fill `node.kind === "stock"` from snapshot EOD stock!
  return node;
}

/** Extract strictly causal (<= current day) firing history counts/days from `mach.history[pid]` (max 14 days). */
export function buildFiringHistory(
  mach: MachineSnapshot | undefined,
  policyId: string,
  rawPolicyId: string,
  currentDay: number,
  firedTodayCount: number,
): number[] {
  const histRaw = mach?.history?.[rawPolicyId] ?? mach?.history?.[policyId];
  const windowDays = 14;
  const startDay = Math.max(1, currentDay - windowDays + 1);
  const byDay = new Map<number, number>();
  if (Array.isArray(histRaw)) {
    for (const entry of histRaw) {
      if (!entry || typeof entry.day !== "number") continue;
      if (entry.day < startDay || entry.day > currentDay) continue;
      if (entry.outcome === "refused") continue;
      byDay.set(entry.day, (byDay.get(entry.day) ?? 0) + 1);
    }
  }
  if (firedTodayCount > 0) {
    byDay.set(currentDay, Math.max(byDay.get(currentDay) ?? 0, firedTodayCount));
  }
  const series: number[] = [];
  for (let d = startDay; d <= currentDay; d++) {
    series.push(byDay.get(d) ?? 0);
  }
  return series;
}

/** Attach verified `PolicyExecutionEvidence[]` + causal `firingHistory` onto a compiled `PolicyCircuit`. */
export function attachEvidenceToCircuit(
  circuit: PolicyCircuit,
  index: DayPolicyEvidenceIndex,
  mach: MachineSnapshot | undefined,
  rawPolicyId: string,
  currentDay: number,
  seats: readonly string[],
): PolicyCircuit {
  const key = `${circuit.ownerSeat}|${circuit.policyId}`;
  const firings = index.firingsByPolicyKey.get(key) ?? [];

  const allReads: Record<string, unknown>[] = [];
  const evidence: PolicyExecutionEvidence[] = [];

  for (const f of firings) {
    if (f.reads.length > 0) allReads.push(...f.reads);
    const effects = index.effectsByCauseEid.get(f.eventId) ?? [];
    // Resolve branch honestly: preserve explicit `do`/`else`, allow single-branch non-refused `do` when
    // `elseBranch` is empty (e.g. Ziggurat `e469`), otherwise keep `"unknown"` (ZERO falsely lit alternate branch!).
    const resolvedBranch: PolicyExecutionEvidence["branch"] =
      f.branch !== "unknown"
        ? f.branch
        : circuit.elseBranch.length === 0 && circuit.thenBranch.length > 0 && f.outcome !== "refused"
          ? "do"
          : "unknown";
    evidence.push({
      eventId: f.eventId,
      day: f.day,
      branch: resolvedBranch,
      outcome: f.outcome,
      ...(f.completedSteps !== undefined ? { completedSteps: f.completedSteps } : {}),
      ...(f.totalSteps !== undefined ? { totalSteps: f.totalSteps } : {}),
      ...(f.failedStep !== undefined ? { failedStep: f.failedStep } : {}),
      ...(f.reason ? { reason: f.reason } : {}),
      ...(f.reasonCode ? { reasonCode: f.reasonCode } : {}),
      effects: [...effects],
    });
  }

  const trigger =
    allReads.length > 0
      ? attachEvaluationReads(circuit.trigger, allReads, circuit.ownerSeat, seats)
      : circuit.trigger;

  const firedToday = firings.filter((f) => f.outcome !== "refused").length;
  const firingHistory = buildFiringHistory(mach, circuit.policyId, rawPolicyId, currentDay, firedToday);

  return {
    ...circuit,
    trigger,
    evidence,
    firingHistory,
  };
}

/**
 * Filter `CartTrip` ledger legs strictly to those confirmed by `cause_eid` for a given policy.
 * Never returns unrelated manual/Harbor trips (e.g. Ziggurat D68 `e471` 35-wine Harbor sale!).
 */
export function findConfirmedCartLegsForPolicy(
  carts: readonly CartTrip[],
  circuit: PolicyCircuit,
): Array<{ trip: CartTrip; leg: CartLedgerLeg }> {
  const validCauseEids = new Set<string>();
  for (const ev of circuit.evidence) {
    if (ev.eventId) validCauseEids.add(ev.eventId);
  }
  const matches: Array<{ trip: CartTrip; leg: CartLedgerLeg }> = [];
  if (validCauseEids.size === 0) return matches;

  for (const trip of carts) {
    const legs = trip.legs ?? [];
    for (const leg of legs) {
      if (leg.causeEid && validCauseEids.has(leg.causeEid)) {
        matches.push({ trip, leg });
      }
    }
  }
  return matches;
}

/** Count currently queued inbox messages (`m.day <= day` and `delivery[seat] === "queued"`) per seat. */
export function countQueuedInboxBySeat(
  snapshot: Snapshot,
  seats: readonly string[],
  day: number,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of seats) counts.set(s, 0);
  for (const m of Object.values(snapshot.messages ?? {})) {
    if (!m || m.day > day || !m.delivery) continue;
    for (const [rawSeat, status] of Object.entries(m.delivery)) {
      if (status !== "queued") continue;
      const seat = normalizeSeatRef(rawSeat, seats, rawSeat) ?? rawSeat;
      counts.set(seat, (counts.get(seat) ?? 0) + 1);
    }
  }
  return counts;
}

export interface AgentPolicyEvidenceStep {
  eventId: string;
  policyId: string;
  policyName: string;
  branch: "do" | "else" | "unknown";
  outcome: "applied" | "partial" | "refused";
  completedSteps?: number;
  totalSteps?: number;
  failedStep?: number;
  reason?: string;
  effects: ConfirmedEffect[];
}

export interface AgentPolicyEvidenceSummary {
  policyCount: number;
  firedCount: number;
  refusedCount: number;
  confirmedEffectCount: number;
  confirmedCartLegs: number;
  steps: AgentPolicyEvidenceStep[];
}

/**
 * Single authoritative source of truth for Inspector, Circuit Plate, and ME Dials.
 * Aggregates directly from `PolicyRecord.circuit.evidence` (and `CartLedgerLeg.causeEid`),
 * ensuring zero contradictions between inspector counts, plate badges, and 3D dials on
 * both standard runs (`runs/*`) and community cities (`cities/*`).
 */
export function summarizeAgentPolicyEvidence(
  agent: Pick<AgentDistrictData, "seat" | "policies" | "firingsToday" | "refusalsToday" | "policyFiredTodayCount"> | null | undefined,
  frame?: Pick<ResearchDayFrame, "carts"> | null,
): AgentPolicyEvidenceSummary {
  if (!agent) {
    return {
      policyCount: 0,
      firedCount: 0,
      refusedCount: 0,
      confirmedEffectCount: 0,
      confirmedCartLegs: 0,
      steps: [],
    };
  }
  const policies = agent.policies ?? [];
  const steps: AgentPolicyEvidenceStep[] = [];
  let firedCount = 0;
  let refusedCount = 0;
  let confirmedEffectCount = 0;
  let confirmedCartLegs = 0;
  let anyCircuitPresent = false;
  const carts = frame?.carts ?? [];

  for (let i = 0; i < policies.length; i++) {
    const pol = policies[i]!;
    const circuit = pol.circuit;
    if (!circuit) continue;
    anyCircuitPresent = true;
    for (let ei = 0; ei < circuit.evidence.length; ei++) {
      const ev = circuit.evidence[ei]!;
      if (ev.outcome === "refused") refusedCount++;
      else firedCount++;
      confirmedEffectCount += ev.effects.length;
      steps.push({
        eventId: ev.eventId,
        policyId: circuit.policyId,
        policyName: pol.name || circuit.policyId,
        branch: ev.branch,
        outcome: ev.outcome,
        ...(ev.completedSteps !== undefined ? { completedSteps: ev.completedSteps } : {}),
        ...(ev.totalSteps !== undefined ? { totalSteps: ev.totalSteps } : {}),
        ...(ev.failedStep !== undefined ? { failedStep: ev.failedStep } : {}),
        ...(ev.reason ? { reason: ev.reason } : {}),
        effects: ev.effects,
      });
    }
    if (carts.length > 0 && circuit.evidence.length > 0) {
      confirmedCartLegs += findConfirmedCartLegsForPolicy(carts, circuit).length;
    }
  }

  // Legacy fallback only when circuits were not compiled onto the frame
  if (!anyCircuitPresent) {
    firedCount = agent.policyFiredTodayCount ?? agent.firingsToday ?? 0;
    refusedCount = agent.refusalsToday ?? 0;
  }

  return {
    policyCount: policies.length,
    firedCount,
    refusedCount,
    confirmedEffectCount,
    confirmedCartLegs,
    steps,
  };
}
