import type { AgentDistrictData, ResearchDayFrame, PolicyRecord } from "../types";
import type { AgentCardState, GoodId } from "../assets/icons";
import { getAgentColorIdentity } from "../agent-palette";
import { computeCanonicalAutomation, deriveCanonicalCitizenRole } from "../ui/citizen-metrics";
import { hasPackedRun, loadResearchDay, loadDayEventsFast } from "../run-adapter";
import { openCachedRun } from "../../load";
import { normalizePolicyId } from "../policy/policy-compiler";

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
  const other = (seat?: string) => !!seat && seat !== policy.seat && frame.agents.some(a => a.seat === seat);
  return policy.actions.some(a => other(a.targetSeat)) || policy.inwardSignals.some(s => other(s.ownerSeat))
    || policy.outwardBroadcasts.some(b => b.targetSeats.some(other));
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
