/**
 * Shared Kit — Formatting, canonical party names, policy throughput, and single governor-state rule.
 * Authoritative specification: docs/SPRINT8_FABLE_UI_MASTER_PLAN.md (§I Law 2, §II-A, §III-C, Part IV).
 */

import { agentName } from "../../../names";
import { getAgentColorIdentity } from "../../agent-palette";
import type { AgentCardState } from "../../assets/icons";
import { fmtStat } from "../../brand";
import type { AgentDistrictData, ResearchDayFrame } from "../../types";

export const GOVERNOR_STATE_LABELS: Readonly<Record<AgentCardState, string>> = {
  awake: "Awake",
  automated: "Automated",
  asleep: "Asleep",
  removed: "Rules running",
};

/**
 * Single authoritative governor state rule (Law 2 & Gate 7).
 * Shared across Citizens cards, Governor Roster rail, Governor Inspector, and Economy.
 */
export function resolveGovernorState(
  agent: Pick<AgentDistrictData, "awake" | "firingsToday" | "policyFiredTodayCount">,
  act2: boolean,
): AgentCardState {
  if (act2) return "removed";
  if (agent.awake) return "awake";
  return (agent.policyFiredTodayCount ?? agent.firingsToday ?? 0) > 0 ? "automated" : "asleep";
}

export interface GovernorStateCounts {
  awake: number;
  automated: number;
  asleep: number;
  removed: number;
  total: number;
}

/** Count governors in each canonical state using `resolveGovernorState`. */
export function summarizeGovernorStates(
  agents: ReadonlyArray<Pick<AgentDistrictData, "awake" | "firingsToday" | "policyFiredTodayCount">>,
  act2: boolean,
): GovernorStateCounts {
  const counts: GovernorStateCounts = {
    awake: 0,
    automated: 0,
    asleep: 0,
    removed: 0,
    total: agents.length,
  };
  for (const agent of agents) {
    counts[resolveGovernorState(agent, act2)] += 1;
  }
  return counts;
}

/** Canonical human summary: "15 awake · 5 automated · 0 asleep" (or "20 rules running" in Act II). */
export function formatGovernorStateSummary(counts: GovernorStateCounts, act2 = false): string {
  if (act2 || counts.removed > 0) {
    return `${counts.removed} rules running`;
  }
  return `${counts.awake} awake · ${counts.automated} automated · ${counts.asleep} asleep`;
}

/** Clean singular/plural formatter ("1 agent" vs "20 agents", "1 policy" vs "28 policies"). */
export function plural(count: number, singular: string, pluralForm?: string): string {
  const n = Number.isFinite(count) ? count : 0;
  const word = n === 1 ? singular : (pluralForm ?? `${singular}s`);
  return `${n.toLocaleString("en-US")} ${word}`;
}

const COMPACT_FMT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Compact archival numeral ("11.1M", "43.1k", "464"). */
export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) < 1000) return Math.round(n).toLocaleString("en-US");
  return COMPACT_FMT.format(n).replace("K", "k");
}

/** Canonical score display ("11.1M"). */
export function formatScore(score: number): string {
  return fmtStat(score);
}

/** Exact integer quantity ("464", "11,050,909"). */
export function formatQty(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return Math.round(n).toLocaleString("en-US");
}

/** Signed daily delta ("+1.2k", "−450", "0"). Uses true minus sign U+2212. */
export function formatSignedDelta(delta: number): string {
  if (!Number.isFinite(delta) || delta === 0) return "0";
  const sign = delta > 0 ? "+" : "\u2212";
  return `${sign}${formatCompactNumber(Math.abs(delta))}`;
}

/**
 * Unified policy throughput formatter (Law 2 / §II-A):
 * Names both distinct policies executed and total policy runs so no two screens disagree.
 * Example: "16 of 28 policies ran · 19 runs"
 */
export function formatPolicyThroughput(
  executedPolicies: number,
  totalPolicies: number,
  totalRuns?: number,
): string {
  const exec = Math.max(0, Math.round(executedPolicies));
  const total = Math.max(0, Math.round(totalPolicies));
  const polWord = total === 1 ? "policy" : "policies";
  const base = `${exec.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${polWord} ran`;
  if (totalRuns === undefined || !Number.isFinite(totalRuns)) return base;
  const runs = Math.max(0, Math.round(totalRuns));
  return `${base} · ${plural(runs, "run")}`;
}

export type Party =
  | { kind: "governor"; seat: string; name: string; houseHex: string; index: number }
  | { kind: "place"; place: "citadel" | "harbor"; name: string };

/**
 * Resolve a trip endpoint or seat id into a canonical `Party` object.
 * Maps `"castle"` / `"citadel"` -> Citadel, `"harbor"` / `"port"` -> Harbor,
 * and agent seats -> house nickname + pigment (never raw `"Agent-8"` when frame is present).
 */
export function resolveParty(
  seatOrPlace: string | null | undefined,
  kind?: "agent" | "castle" | "harbor" | "citadel" | null,
  frame?: Pick<ResearchDayFrame, "agents"> | null,
): Party {
  const raw = (seatOrPlace ?? "").trim();
  const low = raw.toLowerCase();
  if (kind === "castle" || kind === "citadel" || low === "castle" || low === "citadel") {
    return { kind: "place", place: "citadel", name: "Citadel" };
  }
  if (kind === "harbor" || low === "harbor" || low === "port") {
    return { kind: "place", place: "harbor", name: "Harbor" };
  }
  const agents = frame?.agents ?? [];
  const foundIdx = agents.findIndex(
    (a) => a.seat === raw || a.displayName === raw || agentName(a.seat) === raw,
  );
  if (foundIdx >= 0) {
    const agent = agents[foundIdx]!;
    const idx = agent.index ?? foundIdx;
    const id = getAgentColorIdentity(agent.seat, idx);
    return {
      kind: "governor",
      seat: agent.seat,
      name: id.nickname,
      houseHex: id.baseHex,
      index: idx,
    };
  }
  // Fallback when frame is absent: derive deterministic index from seat string
  const numMatch = raw.match(/(\d+)/);
  const parsed = numMatch ? Number.parseInt(numMatch[1]!, 10) : 0;
  const idx = raw.startsWith("S") ? Math.max(0, parsed) : Math.max(0, parsed - 1);
  const id = getAgentColorIdentity(raw || "Agent-1", idx);
  return {
    kind: "governor",
    seat: raw || "Agent-1",
    name: raw ? id.nickname : "Unknown",
    houseHex: id.baseHex,
    index: idx,
  };
}

/**
 * Canonical display name for any governor or civic place (Law 2):
 * Returns house nickname ("Indigo") or canonical place ("Citadel" / "Harbor").
 */
export function partyName(
  seatOrPlace: string | null | undefined,
  kind?: "agent" | "castle" | "harbor" | "citadel" | null,
  frame?: Pick<ResearchDayFrame, "agents"> | null,
): string {
  return resolveParty(seatOrPlace, kind, frame).name;
}
