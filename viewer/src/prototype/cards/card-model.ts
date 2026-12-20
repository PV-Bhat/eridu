import type { AgentDistrictData, ResearchDayFrame, PolicyRecord } from "../types";
import { GOOD_LABELS, GOOD_ORDER, type AgentCardState, type GoodId } from "../assets/icons";
import { getAgentColorIdentity } from "../agent-palette";
import { computeCanonicalAutomation, deriveCanonicalCitizenRole } from "../ui/citizen-metrics";
import { hasPackedRun, loadResearchDay, loadDayEventsFast } from "../run-adapter";
import { openCachedRun } from "../../load";
import { normalizePolicyId } from "../policy/policy-compiler";
import { isCrossAgentPolicy, isDistinctPeerSeat, summarizeAgentPolicyEvidence } from "../policy/policy-evidence";

export { isCrossAgentPolicy };

export const stateNames: Record<AgentCardState, string> = {
  awake: "Awake", automated: "Automated", asleep: "Asleep", removed: "Rules running",
};

export function quantity(agent: AgentDistrictData, good: GoodId) {
  return good === "coin" ? agent.coin : agent.stock?.[good] ?? 0;
}

const formatter = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const compactNumber = (n: number) => formatter.format(n).replace("K", "k");

function sentence(text: string) {
  const clean = text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/&/g, "and").trim().toLowerCase();
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function topGoodFor(agent: AgentDistrictData): { good: GoodId; qty: number; traded: boolean } {
  if (agent.listedGoods) {
    let bestListed: GoodId | undefined;
    let bestListedQty = 0;
    for (const good of GOOD_ORDER) {
      const n = agent.listedGoods[good] ?? 0;
      if (n > bestListedQty) {
        bestListed = good;
        bestListedQty = n;
      }
    }
    if (bestListed) return { good: bestListed, qty: bestListedQty, traded: true };
  }
  let best: GoodId = "coin";
  let bestQty = 0;
  for (const good of GOOD_ORDER) {
    if (good === "coin") continue;
    const n = quantity(agent, good);
    if (n > bestQty) {
      best = good;
      bestQty = n;
    }
  }
  if (bestQty > 0) return { good: best, qty: bestQty, traded: false };
  return { good: "coin", qty: quantity(agent, "coin"), traded: false };
}

/**
 * Return the archetype shared by strictly >50% of cards in the deck, or null if no majority exists.
 */
export function majorityArchetypeFor(cards: readonly Pick<Card, "archetype">[]): string | null {
  if (cards.length < 2) return null;
  const counts = new Map<string, number>();
  for (const card of cards) {
    counts.set(card.archetype, (counts.get(card.archetype) ?? 0) + 1);
  }
  let top = "";
  let topCount = 0;
  for (const [arch, count] of counts) {
    if (count > topCount) {
      top = arch;
      topCount = count;
    }
  }
  return topCount > cards.length / 2 ? top : null;
}

/**
 * For Roster Deck cards, suppress the deck majority archetype noise and show the citizen's
 * top traded or held good instead; show the archetype whenever it differs from the majority.
 */
export function deckSubtitleFor(card: Pick<Card, "agent" | "archetype">, majorityArchetype: string | null): string {
  if (!majorityArchetype || card.archetype !== majorityArchetype) return card.archetype;
  const top = topGoodFor(card.agent);
  if (top.qty <= 0) return card.archetype;
  const label = GOOD_LABELS[top.good].toLowerCase();
  return top.traded ? `Trades ${label}` : `Holds ${label}`;
}

export function cardsFor(frame: ResearchDayFrame, act2: boolean) {
  const agents = [...frame.agents].sort((a,b) => b.wealth-a.wealth || a.index-b.index);
  const wealth = agents.reduce((sum,a) => sum + Math.max(0,a.wealth), 0);
  const peak = Math.max(1, agents[0]?.wealth ?? 0);
  const workers = Math.max(1, ...agents.map(a => a.workers));
  return agents.map((agent, index) => {
    const identity = getAgentColorIdentity(agent.seat, agent.index);
    const automation = computeCanonicalAutomation(agent, frame.day);
    const state: AgentCardState = act2 ? "removed" : agent.awake ? "awake" :
      (agent.policyFiredTodayCount ?? agent.firingsToday) > 0 ? "automated" : "asleep";
    return {
      frame, agent, state, rank: index+1, identity, automation,
      archetype: sentence(agent.specialization || deriveCanonicalCitizenRole(agent)),
      share: wealth ? Math.max(0, agent.wealth)/wealth : 0,
      wealthRatio: agent.wealth/peak, workforceRatio: agent.workers/workers,
    };
  });
}
export type Card = ReturnType<typeof cardsFor>[number];

export function policyLabel(policy: PolicyRecord) {
  const action = policy.actions[0];
  const label = action && /^p\d+$/i.test(policy.name)
    ? [action.verb, action.good ?? action.targetRole].filter(Boolean).join(" ") : policy.name;
  return sentence(label || policy.id);
}

export function crossesHouses(policy: PolicyRecord, frame: ResearchDayFrame) {
  return isCrossAgentPolicy(policy, frame.agents.map(a => a.seat));
}

export interface BehavioralSummary {
  status: string;
  executedPolicies: number;
  totalPolicies: number;
  highlights: string[];
  line1: string;
  workforceLabel: string;
  automationPct: number;
  line2: string;
}

const GOOD_LOWER_MAP: Record<string, string> = Object.fromEntries(
  GOOD_ORDER.map((g) => [g, GOOD_LABELS[g].toLowerCase()]),
);

function humanGood(good?: string): string {
  if (!good) return "";
  const lower = good.trim().toLowerCase();
  return GOOD_LOWER_MAP[lower] ?? lower.replace(/[_-]+/g, " ");
}

function pluralRole(role?: string): string {
  if (!role) return "building";
  return role.trim().toLowerCase().replace(/[_-]+/g, " ");
}

/**
 * Canonical count of executed/fired policies today for an agent.
 * Shares `summarizeAgentPolicyEvidence` with the Activity tab (`wake-trace.tsx`) so the
 * top Behavioral Summary, Policy throughput stat bar, and Activity tab never disagree.
 */
export function resolveExecutedPoliciesToday(
  agent: Pick<AgentDistrictData, "seat" | "policies" | "policyCount" | "firingsToday" | "refusalsToday" | "policyFiredTodayCount">,
  frame?: Pick<ResearchDayFrame, "carts"> | null,
): { executed: number; total: number } {
  const policies = agent.policies ?? [];
  const total = policies.length > 0 ? policies.length : Math.max(0, agent.policyCount ?? 0);
  if (policies.some((p) => Boolean(p.circuit))) {
    const summary = summarizeAgentPolicyEvidence(agent, frame);
    return { executed: summary.firedCount, total: summary.policyCount > 0 ? summary.policyCount : total };
  }
  if (policies.length > 0) {
    const executed = policies.filter(
      (p) => p.firedToday > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial",
    ).length;
    return { executed, total };
  }
  return {
    executed: Math.min(total, Math.max(0, agent.policyFiredTodayCount ?? agent.firingsToday ?? 0)),
    total,
  };
}

/**
 * Derive a crisp 2-line behavioral narrative strictly from real frame/agent/policy/cart data.
 * Zero hardcoded activity strings; strictly honors solo (`N <= 1`) runs by never referencing peers.
 */
export function buildBehavioralSummary(card: Pick<Card, "frame" | "agent" | "identity" | "state" | "automation">): BehavioralSummary {
  const { frame, agent, identity, state, automation } = card;
  const name = identity.nickname || agent.displayName;
  const seats = frame.agents.map((a) => a.seat);
  const nameBySeat = new Map<string, string>();
  for (const a of frame.agents) {
    nameBySeat.set(a.seat, getAgentColorIdentity(a.seat, a.index).nickname || a.displayName);
  }

  const status =
    state === "removed"
      ? `${name} is running on policies alone.`
      : state === "automated"
        ? `${name} is operating autonomously.`
        : state === "awake"
          ? `${name} is awake and active.`
          : `${name} is asleep with no policy activity.`;

  const policies = agent.policies ?? [];
  const { executed: executedPolicies, total: totalPolicies } = resolveExecutedPoliciesToday(agent, frame);
  const executedPolicyList = policies.filter(
    (p) =>
      (p.circuit ? p.circuit.evidence.some((ev) => ev.outcome !== "refused") : false) ||
      p.firedToday > 0 ||
      p.outcomeToday === "applied" ||
      p.outcomeToday === "partial",
  );

  // Score candidate real action highlights from today's policy-driven carts + executed policy actions/effects
  const scores = new Map<string, { weight: number; order: number }>();
  let orderSeq = 0;
  const recordHighlight = (label: string, weight: number) => {
    const clean = label.trim();
    if (!clean) return;
    const cur = scores.get(clean);
    if (cur) cur.weight += weight;
    else scores.set(clean, { weight, order: orderSeq++ });
  };

  const outboundCarts = (frame.carts ?? []).filter((c) => c.fromSeat === agent.seat && c.qty > 0);
  const policyCarts = outboundCarts.filter((c) => c.by === "policy");
  const relevantCarts = policyCarts.length > 0 ? policyCarts : outboundCarts;
  for (const cart of relevantCarts) {
    const g = humanGood(cart.good);
    const qtyWeight = Math.max(1, Math.min(1000, cart.qty)) + (cart.by === "policy" ? 500 : 0);
    if (cart.toKind === "castle") {
      recordHighlight(g ? `${g} deliveries to Citadel` : "deliveries to Citadel", qtyWeight);
    } else if (cart.toKind === "harbor") {
      recordHighlight(g ? `${g} sales at Harbor` : "sales at Harbor", qtyWeight);
    } else if (cart.toKind === "agent" && isDistinctPeerSeat(cart.toSeat, agent.seat, seats)) {
      const peer = nameBySeat.get(cart.toSeat!) ?? cart.toSeat!;
      recordHighlight(g ? `${g} transfers to ${peer}` : `transfers to ${peer}`, qtyWeight);
    }
  }

  for (const pol of executedPolicyList) {
    const confirmedEffects = (pol.circuit?.evidence ?? [])
      .filter((ev) => ev.outcome !== "refused")
      .flatMap((ev) => ev.effects ?? []);
    if (confirmedEffects.length > 0) {
      for (const eff of confirmedEffects) {
        const g = humanGood(eff.good);
        if (eff.kind === "deliver") {
          recordHighlight(g ? `${g} deliveries to Citadel` : "deliveries to Citadel", 200);
        } else if (eff.kind === "sell") {
          recordHighlight(g ? `${g} sales at Harbor` : "sales at Harbor", 200);
        } else if ((eff.kind === "give" || eff.kind === "fill") && isDistinctPeerSeat(eff.toSeat, agent.seat, seats)) {
          const peer = nameBySeat.get(eff.toSeat!) ?? eff.toSeat!;
          recordHighlight(g ? `${g} transfers to ${peer}` : `transfers to ${peer}`, 180);
        } else if (eff.kind === "build") {
          recordHighlight(`${pluralRole(eff.targetRole)} construction`, 140);
        } else if (eff.kind === "upgrade") {
          recordHighlight(`${pluralRole(eff.targetRole)} upgrades`, 140);
        } else if (eff.kind === "list") {
          recordHighlight(g ? `${g} market listings` : "market listings", 120);
        } else if (eff.kind === "post") {
          recordHighlight("board updates", 90);
        } else if ((eff.kind === "tell" || eff.kind === "broadcast") && seats.length > 1) {
          recordHighlight("peer messages", 90);
        }
      }
      continue;
    }

    for (const act of pol.actions ?? []) {
      if (!act.executedToday) continue;
      const g = humanGood(act.good);
      const verb = act.verb.toLowerCase();
      if (verb === "deliver" || act.targetSeat === "castle") {
        recordHighlight(g ? `${g} deliveries to Citadel` : "deliveries to Citadel", 150);
      } else if (verb === "sell" || act.targetSeat === "harbor") {
        recordHighlight(g ? `${g} sales at Harbor` : "sales at Harbor", 150);
      } else if ((verb === "give" || verb === "fill") && isDistinctPeerSeat(act.targetSeat, agent.seat, seats)) {
        const peer = nameBySeat.get(act.targetSeat!) ?? act.targetSeat!;
        recordHighlight(g ? `${g} transfers to ${peer}` : `transfers to ${peer}`, 130);
      } else if (verb === "build") {
        recordHighlight(`${pluralRole(act.targetRole)} construction`, 110);
      } else if (verb === "upgrade") {
        recordHighlight(`${pluralRole(act.targetRole)} upgrades`, 110);
      } else if (verb === "list") {
        recordHighlight(g ? `${g} market listings` : "market listings", 90);
      } else if (verb === "post") {
        recordHighlight("board updates", 70);
      } else if ((verb === "tell" || verb === "send" || verb === "broadcast" || verb === "group_message") && seats.length > 1) {
        recordHighlight("peer messages", 70);
      }
    }
  }

  const highlights = [...scores.entries()]
    .sort((a, b) => b[1].weight - a[1].weight || a[1].order - b[1].order)
    .slice(0, 2)
    .map(([label]) => label);

  const policyClause =
    totalPolicies === 0
      ? "No policies configured yet."
      : `${executedPolicies} of ${totalPolicies} ${totalPolicies === 1 ? "policy" : "policies"} executed today${highlights.length > 0 ? ` (${highlights.join(", ")})` : ""}.`;

  const workforceLabel = compactNumber(agent.workers);
  const automationPct = automation.pct;

  return {
    status,
    executedPolicies,
    totalPolicies,
    highlights,
    line1: `${status} ${policyClause}`,
    workforceLabel,
    automationPct,
    line2: `Workforce ${workforceLabel} · Automation ${automationPct}%`,
  };
}

type Totals = Map<string, number>;
const history = new Map<string, Totals>();
const keyOf = (seat: string, id: string) => seat + "/" + normalizePolicyId(id);

function countFrame(frame: ResearchDayFrame) {
  const totals: Totals = new Map();
  for (const agent of frame.agents) for (const p of agent.policies)
    totals.set(keyOf(agent.seat,p.id), p.firedToday);
  return totals;
}

// Read only while a full card is open. Retain tiny day totals across rank changes.
async function countDay(frame: ResearchDayFrame, day: number, signal: AbortSignal) {
  const key = frame.sourceId + "|" + day;
  const cached = history.get(key);
  if (cached) return cached;
  let totals: Totals = new Map();
  if (frame.isSynthetic || hasPackedRun(frame.sourceId) || frame.sourceId.startsWith("cities/")) {
    const record = await loadResearchDay(frame.sourceId, day);
    if (record.eventsUnavailable) throw new Error("Missing events");
    totals = countFrame(record);
  } else {
    const run = await openCachedRun(frame.sourceId);
    signal.throwIfAborted();
    const result = await loadDayEventsFast(frame.sourceId, run, day, signal, false);
    if (result.eventsUnavailable) throw new Error("Missing events");
    for (const event of result.events) {
      if (event.type !== "policy_fired") continue;
      const data = event.data as unknown as Record<string, unknown>;
      const seat = event.seat ?? data.seat;
      const id = data.policy ?? data.policy_id ?? data.id;
      if (typeof seat !== "string" || typeof id !== "string") continue;
      const token = keyOf(seat, id);
      totals.set(token, (totals.get(token) ?? 0)+1);
    }
  }
  signal.throwIfAborted();
  history.set(key, totals);
  if (history.size > 20) history.delete(history.keys().next().value!);
  return totals;
}

export async function policyWindow(frame: ResearchDayFrame, signal: AbortSignal) {
  const sums = countFrame(frame);
  for (let d=frame.day-1; d>=Math.max(1, frame.day-9); --d) {
    signal.throwIfAborted();
    const totals = await countDay(frame,d,signal);
    for (const [key,n] of totals) sums.set(key,(sums.get(key) ?? 0)+n);
  }
  return (policy: PolicyRecord) => sums.get(keyOf(policy.seat, policy.id)) ?? 0;
}
