/**
 * Project ERiDU — Unified Castle Level Resolver, Act II Jump Beat Filter,
 * and Civic Project Provenance Popover (Citadel / Watchtower / Great House).
 *
 * Strictly empirical:
 *   - NEVER clamps recorded Day 1 castle level `0` up to `1` (unless explicit preview override is active).
 *   - Suppresses stale intermediate Act II `machine_multiple` toasts (e.g. `×20` when jumping straight to Day 400 / `77.1×`).
 *   - Extracts sponsor, contributions (promised vs delivered, policy-automated vs manual vs refused),
 *     and post-build impact strictly from recorded frame fields — zero fabrication!
 */

import { useEffect, useMemo } from "preact/hooks";
import { agentName } from "../../names";
import { getAgentColorIdentity } from "../agent-palette";
import { fmtStat } from "../brand";
import type { StoryBeat } from "../story-beats";
import {
  MAX_BUILDING_LEVEL,
  type AfterlifeSeries,
  type AgentDistrictData,
  type ResearchDayFrame,
  type SelectedBuilding,
} from "../types";
import { formatArchivalTitle } from "./citizen-metrics";
import { GovernorSeal } from "./kit";
import {
  ORDER_OF_MAGNITUDE_WONDERS,
  WONDERS,
  resolveUnlockedWonders,
  resolveWonderMilestoneForBuilding,
  type OrderOfMagnitudeWonder,
  type WonderKey,
} from "./achievements/milestones";

export {
  ORDER_OF_MAGNITUDE_WONDERS,
  WONDERS,
  resolveUnlockedWonders,
  resolveWonderMilestoneForBuilding,
  type OrderOfMagnitudeWonder,
  type WonderKey,
};

/* ────────────────────────────────────────────────────────────────────────── */
/* 1. Unified Recorded Castle Level Helper (City / Policies / Agents / 3D)    */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Single authoritative castle level resolver shared across City HUD, Policies lens,
 * Agents lens, BuildingInspector, and the 3D Citadel nameplate.
 *
 * Sprint 8 Law 3 (§II-C): ALWAYS returns the recorded `frame.castle.level` (0..12)
 * and ignores `levelPreviewOverride`, so nameplates, provenance, and inspectors
 * never misreport recorded history during a 3D tier preview.
 */
export function resolveRecordedCastleLevel(
  frame: Pick<ResearchDayFrame, "castle"> | null | undefined,
  _previewOverride?: number | null,
): number {
  const raw = frame?.castle?.level;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MAX_BUILDING_LEVEL, Math.round(raw)));
}

/** Format unified recorded castle tier tag (`"L0"`, `"L1"`, ..., `"L12"`). */
export function formatCastleLevelTag(
  frameOrLevel: Pick<ResearchDayFrame, "castle"> | number | null | undefined,
  previewOverride?: number | null,
): string {
  if (typeof frameOrLevel === "number") {
    const lvl = Number.isFinite(frameOrLevel)
      ? Math.max(0, Math.min(MAX_BUILDING_LEVEL, Math.round(frameOrLevel)))
      : 0;
    return `L${lvl}`;
  }
  return `L${resolveRecordedCastleLevel(frameOrLevel, previewOverride)}`;
}

/** Format the 3D Citadel nameplate label using the single unified recorded castle level. */
export function formatCitadelNameplate(
  frame: Pick<ResearchDayFrame, "castle"> | null | undefined,
  previewOverride?: number | null,
): string {
  return `CITADEL · ${formatCastleLevelTag(frame, previewOverride)}`;
}

/* Wonder ladder moved to canonical `ui/achievements/milestones.ts` (re-exported above). */

/* ────────────────────────────────────────────────────────────────────────── */
/* 2. Act II Direct-Jump Stale Milestone Toast Suppression                    */
/* ────────────────────────────────────────────────────────────────────────── */

export const ACT2_DIRECT_JUMP_DAY_GAP = 2;

export function isDirectAct2Jump(prevDay: number, nextDay: number): boolean {
  return Math.abs(nextDay - prevDay) > ACT2_DIRECT_JUMP_DAY_GAP;
}

function parseMultipleThreshold(beat: StoryBeat): number | null {
  const fromTitle = /×(\d+(?:\.\d+)?)/.exec(beat.title);
  if (fromTitle) {
    const n = Number(fromTitle[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const fromId = /:x(\d+(?:\.\d+)?)$/.exec(beat.id);
  if (fromId) {
    const n = Number(fromId[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function observedScoreAtOrBefore(series: AfterlifeSeries, day: number): number | null {
  let bestDay = -Infinity;
  let bestScore: number | null = null;
  for (const pt of series.points) {
    if (pt.day <= day && pt.day >= bestDay) {
      bestDay = pt.day;
      bestScore = pt.score;
    }
  }
  return bestScore;
}

export interface Act2TransitionBeatsResult {
  beats: StoryBeat[];
  suppressedCount: number;
  directJump: boolean;
  currentMultiple: number | null;
}

/**
 * Filters raw Act II `StoryBeat` emissions on a transition `prevDay -> nextDay`.
 * When the user seeks/jumps directly across a gap (`|nextDay - prevDay| > 2`),
 * any stale intermediate `machine_multiple` milestone toast (e.g. `×20` when
 * jumping straight to Day 400 at `77.1×`) is suppressed so stale milestones
 * never appear alongside the current ratio.
 */
export function resolveAct2TransitionBeats(
  series: AfterlifeSeries,
  prevDay: number,
  nextDay: number,
  rawBeats: readonly StoryBeat[],
): Act2TransitionBeatsResult {
  const directJump = isDirectAct2Jump(prevDay, nextDay);
  const d100 = series.d100Score;
  const curScore = observedScoreAtOrBefore(series, nextDay);
  const currentMultiple = d100 > 0 && curScore != null && Number.isFinite(curScore)
    ? curScore / d100
    : null;

  if (!directJump || rawBeats.length === 0) {
    return {
      beats: [...rawBeats],
      suppressedCount: 0,
      directJump,
      currentMultiple,
    };
  }

  const kept: StoryBeat[] = [];
  let suppressedCount = 0;

  for (const beat of rawBeats) {
    if (beat.kind === "machine_multiple") {
      const m = parseMultipleThreshold(beat);
      // Suppress stale intermediate multiple crossed long before the jumped target day.
      if (m != null && currentMultiple != null && currentMultiple >= m * 1.15) {
        suppressedCount++;
        continue;
      }
      // Even if ratio is unavailable, suppress multi-threshold crossing during direct jump.
      if (m != null && currentMultiple == null) {
        suppressedCount++;
        continue;
      }
    }
    kept.push(beat);
  }

  return {
    beats: kept,
    suppressedCount,
    directJump,
    currentMultiple,
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/* 3. Civic Project Provenance Extraction (Zero Fabrication)                  */
/* ────────────────────────────────────────────────────────────────────────── */

export type ProvenanceProjectKind = "citadel" | "watchtower" | "great_house" | "monument";
export type ProvenanceChannel = "policy" | "manual" | "refused" | "mixed" | "recorded";

export interface ProvenanceProposer {
  seat: string;
  label: string;
  agentId: string;
  source: string;
}

export interface ProvenanceContributor {
  seat: string;
  label: string;
  agentId: string;
  promised: number | null;
  delivered: number;
  channel: ProvenanceChannel;
  detail: string;
}

export interface MonumentProvenanceData {
  projectTitle: string;
  projectKind: ProvenanceProjectKind;
  recordedLevel: number;
  recordedTierLabel: string;
  statusLabel: string;
  proposer: ProvenanceProposer | null;
  contributions: ProvenanceContributor[];
  totals: {
    promised: number | null;
    delivered: number;
    shortfall: number | null;
    policyCount: number;
    manualCount: number;
    refusedCount: number;
  };
  impactNote: string;
  impactRecorded: boolean;
}

/** True when clicking a building should open the Civic Project Provenance popover. */
export function isCivicProvenanceBuilding(building: SelectedBuilding | null | undefined): boolean {
  if (!building) return false;
  if (building.kind === "castle") return true;
  if (building.kind === "monument") return true;
  if (building.kind === "role") {
    if (building.role === "great house") return true;
    const label = `${building.displayName ?? ""} ${building.monumentName ?? ""}`;
    if (/\b(great[\s_-]+house|watchtower)\b/i.test(label)) return true;
  }
  return false;
}

type LooseRec = Record<string, unknown>;

function asRec(v: unknown): LooseRec | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as LooseRec) : null;
}

function asNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function asStr(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function isGenericAgentLabel(value: string, seat: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (v.toLowerCase() === seat.toLowerCase()) return true;
  return /^agent-\d+$/i.test(v) || /^s\d+$/i.test(v);
}

/**
 * Rewrites bare `Agent-N` mentions in chronicle/story beat copy as `Name (Agent-N)`
 * using deterministic house color identities. Already-qualified `Name (Agent-N)`
 * mentions are left untouched.
 */
export function formatAgentMentions(
  text: string,
  agents?: readonly Pick<AgentDistrictData, "seat" | "index" | "displayName">[],
): string {
  if (!text || !/agent-\d+/i.test(text)) return text;
  return text.replace(/(?<!\()\bAgent-(\d+)\b/gi, (match, numStr: string) => {
    const n = Number.parseInt(numStr, 10);
    if (!Number.isFinite(n) || n < 1) return match;
    const seatGuess = `S${String(n - 1).padStart(2, "0")}`;
    const targetLabel = `agent-${n}`;
    const found = agents?.find(
      (a) =>
        a.seat.toLowerCase() === seatGuess.toLowerCase() ||
        agentName(a.seat).toLowerCase() === targetLabel ||
        (a.displayName && a.displayName.toLowerCase() === targetLabel),
    );
    const seat = found?.seat ?? seatGuess;
    const index = found?.index ?? Math.max(0, n - 1);
    const nickname = getAgentColorIdentity(seat, index).nickname;
    return `${nickname} (${agentName(seat)})`;
  });
}

function resolveAgent(frame: ResearchDayFrame, rawRef: string): AgentDistrictData | null {
  const ref = rawRef.trim().replace(/^@/, "");
  if (!ref) return null;
  const lower = ref.toLowerCase();
  return frame.agents.find((a) =>
    a.seat.toLowerCase() === lower ||
    a.displayName.toLowerCase() === lower ||
    agentName(a.seat).toLowerCase() === lower,
  ) ?? null;
}

function formatAgentPair(frame: ResearchDayFrame, rawRef: string): { seat: string; label: string; agentId: string } {
  const a = resolveAgent(frame, rawRef);
  if (a) {
    const rawDisplay = a.displayName?.trim() ?? "";
    const hasCustomName = rawDisplay.length > 0 && !isGenericAgentLabel(rawDisplay, a.seat);
    return {
      seat: a.seat,
      label: hasCustomName ? rawDisplay : getAgentColorIdentity(a.seat, a.index).nickname,
      agentId: hasCustomName ? a.seat : agentName(a.seat),
    };
  }
  const clean = rawRef.trim();
  const named = agentName(clean);
  if (/^S\d+$/i.test(clean)) {
    const idx = Math.max(0, Number.parseInt(clean.slice(1), 10));
    return {
      seat: clean,
      label: getAgentColorIdentity(clean, idx).nickname,
      agentId: named,
    };
  }
  return { seat: clean, label: clean, agentId: named };
}

function classifyProjectKind(building: SelectedBuilding): ProvenanceProjectKind {
  if (building.kind === "castle") return "citadel";
  const text = `${building.monumentName ?? ""} ${building.displayName ?? ""} ${building.role ?? ""}`.toLowerCase();
  if (text.includes("watchtower")) return "watchtower";
  if (building.role === "great house" || text.includes("great house") || text.includes("great_house")) {
    return "great_house";
  }
  return "monument";
}

function projectKeywordRegex(kind: ProvenanceProjectKind, building: SelectedBuilding): RegExp {
  if (kind === "citadel") return /\b(castle|citadel)\b/i;
  if (kind === "watchtower") return /\bwatchtower\b/i;
  if (kind === "great_house") return /\bgreat[\s_-]+house\b/i;
  const name = (building.monumentName || building.displayName || "monument").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${name}\\b`, "i");
}

function extractRawProjectRecord(
  frame: ResearchDayFrame,
  kind: ProvenanceProjectKind,
  building: SelectedBuilding,
): LooseRec | null {
  const frameRec = frame as unknown as LooseRec;
  const castleRec = asRec(frame.castle);
  if (kind === "citadel") return castleRec;

  const targetName = (building.monumentName || building.displayName || "").trim().toLowerCase();
  const matchesName = (candidate: string | null) =>
    Boolean(candidate && (candidate.toLowerCase() === targetName || candidate.toLowerCase().includes(targetName) || targetName.includes(candidate.toLowerCase())));

  const monContainers = [asRec(frameRec.monuments), asRec(castleRec?.monuments)];
  for (const mon of monContainers) {
    if (!mon) continue;
    const projects = asRec(mon.projects);
    if (projects) {
      for (const [k, v] of Object.entries(projects)) {
        if (matchesName(k) || (kind === "watchtower" && k.toLowerCase().includes("watchtower"))) {
          const rec = asRec(v);
          if (rec) return rec;
        }
      }
    }
    const built = mon.built;
    if (Array.isArray(built)) {
      for (const entry of built) {
        const rec = asRec(entry);
        const k = asStr(rec?.kind) ?? asStr(rec?.name);
        if (rec && (matchesName(k) || (kind === "watchtower" && Boolean(k && k.toLowerCase().includes("watchtower"))))) {
          return rec;
        }
      }
    }
  }

  const proposals = frameRec.proposals;
  if (Array.isArray(proposals)) {
    for (const p of proposals) {
      const rec = asRec(p);
      const name = asStr(rec?.project) ?? asStr(rec?.kind) ?? asStr(rec?.name) ?? asStr(rec?.target);
      if (rec && (matchesName(name) || (kind === "watchtower" && Boolean(name && name.toLowerCase().includes("watchtower"))))) {
        return rec;
      }
    }
  }

  return null;
}

function readChannel(rec: LooseRec | null, fallback: ProvenanceChannel): ProvenanceChannel {
  if (!rec) return fallback;
  const raw = (asStr(rec.channel) ?? asStr(rec.by) ?? asStr(rec.source) ?? "").toLowerCase();
  const refused = rec.refused === true || (asNum(rec.refused) ?? 0) > 0 || raw.includes("refus");
  if (refused) return "refused";
  if (raw.includes("policy") || rec.byPolicy === true) return "policy";
  if (raw.includes("manual") || raw.includes("llm") || raw.includes("human") || raw.includes("agent")) return "manual";
  return fallback;
}

/**
 * Pure extractor assembling strictly recorded provenance facts for a clicked
 * Citadel, Watchtower, Great House, or Civic Monument.
 */
export function extractMonumentProvenance(
  building: SelectedBuilding,
  frame: ResearchDayFrame,
  _afterlifeSeries?: AfterlifeSeries | null,
  previewOverride?: number | null,
): MonumentProvenanceData {
  const kind = classifyProjectKind(building);
  const castleLvl = resolveRecordedCastleLevel(frame, previewOverride);
  const castleTag = `L${castleLvl}`;
  const kwRx = projectKeywordRegex(kind, building);
  const rawRec = extractRawProjectRecord(frame, kind, building);

  const projectTitle =
    kind === "citadel"
      ? "Eridu Citadel"
      : kind === "watchtower"
        ? "Watchtower"
        : kind === "great_house"
          ? formatArchivalTitle(building.displayName || "Great House")
          : formatArchivalTitle(building.monumentName || building.displayName || "Civic Monument");

  const recordedLevel =
    kind === "citadel"
      ? castleLvl
      : typeof building.level === "number" && Number.isFinite(building.level)
        ? Math.max(0, Math.round(building.level))
        : castleLvl;

  const recordedTierLabel =
    kind === "citadel"
      ? `Citadel · ${castleTag}`
      : kind === "great_house"
        ? `Great House · L${Math.max(1, recordedLevel)}`
        : `${projectTitle} · Castle ${castleTag}`;

  const rawMonName = (building.monumentName || building.displayName || "").trim();
  const isBuiltMon =
    building.kind === "monument" &&
    frame.castle.monumentsBuilt.some((m) => m.toLowerCase() === rawMonName.toLowerCase());
  const isProgMon =
    building.kind === "monument" &&
    frame.castle.monumentsInProgress.some((m) => m.toLowerCase() === rawMonName.toLowerCase());

  const statusLabel =
    kind === "citadel"
      ? `Day ${frame.day} · ${frame.castle.monumentsBuilt.length} built`
      : kind === "great_house"
        ? building.countRepresented > 1
          ? `Lot ×${building.countRepresented}`
          : `Day ${frame.day}`
        : isBuiltMon
          ? "Completed"
          : isProgMon
            ? "Under construction"
            : `Day ${frame.day}`;

  // 1. Proposed / Sponsored by (strictly from recorded fields!)
  let proposer: ProvenanceProposer | null = null;
  const rawSponsorRef =
    asStr(rawRec?.proposer) ??
    asStr(rawRec?.proposedBy) ??
    asStr(rawRec?.proposed_by) ??
    asStr(rawRec?.sponsor) ??
    asStr(rawRec?.sponsoredBy) ??
    asStr(rawRec?.sponsored_by) ??
    asStr(rawRec?.ownerSeat);
  if (rawSponsorRef) {
    const pair = formatAgentPair(frame, rawSponsorRef);
    proposer = {
      ...pair,
      source: "Recorded project record",
    };
  } else if (kind === "great_house" && building.seat) {
    const pair = formatAgentPair(frame, building.seat);
    proposer = {
      ...pair,
      source: "Recorded district owner",
    };
  } else if (frame.messages && frame.messages.length > 0) {
    const proposalMsg = frame.messages.find(
      (m) => kwRx.test(m.text) && /\b(propos|sponsor|build|fund|pledg|watchtower|raise|construct)\b/i.test(m.text),
    );
    if (proposalMsg) {
      const pair = formatAgentPair(frame, proposalMsg.from);
      proposer = {
        ...pair,
        source: proposalMsg.byPolicy
          ? `Policy note · Day ${proposalMsg.day}`
          : `Chat record · Day ${proposalMsg.day}`,
      };
    }
  }

  // 2. Contributions: promised vs actually delivered (strictly empirical)
  const contribMap = new Map<string, ProvenanceContributor>();
  const addContrib = (
    rawSeat: string,
    promisedDelta: number | null,
    deliveredDelta: number,
    channel: ProvenanceChannel,
    detail: string,
  ) => {
    const pair = formatAgentPair(frame, rawSeat);
    const key = pair.seat.toLowerCase();
    const prev = contribMap.get(key);
    if (!prev) {
      contribMap.set(key, {
        ...pair,
        promised: promisedDelta,
        delivered: deliveredDelta,
        channel,
        detail,
      });
      return;
    }
    const nextPromised = prev.promised == null && promisedDelta == null
      ? null
      : (prev.promised ?? 0) + (promisedDelta ?? 0);
    const nextChannel: ProvenanceChannel =
      prev.channel === channel ? prev.channel : prev.channel === "recorded" ? channel : channel === "recorded" ? prev.channel : "mixed";
    contribMap.set(key, {
      ...prev,
      promised: nextPromised,
      delivered: prev.delivered + deliveredDelta,
      channel: nextChannel,
      detail: prev.detail.includes(detail) ? prev.detail : `${prev.detail}; ${detail}`,
    });
  };

  // 2a. Explicit recorded contribution tables on raw castle / monument / project record
  const rawContribs = rawRec?.contributions ?? (frame.castle as unknown as LooseRec)?.contributions;
  if (kind === "citadel" || rawRec?.contributions !== undefined) {
    if (Array.isArray(rawContribs)) {
      for (const entry of rawContribs) {
        const rec = asRec(entry);
        if (!rec) continue;
        const seatRef = asStr(rec.seat) ?? asStr(rec.agent) ?? asStr(rec.from) ?? asStr(rec.bySeat);
        if (!seatRef) continue;
        const promised = asNum(rec.promised) ?? asNum(rec.pledged) ?? asNum(rec.committed);
        const delivered = asNum(rec.delivered) ?? asNum(rec.amount) ?? asNum(rec.qty) ?? 0;
        const channel = readChannel(rec, "recorded");
        const goodLabel = asStr(rec.good) ?? asStr(rec.resource);
        const detail = channel === "refused"
          ? "Shortfall / refused"
          : goodLabel
            ? `${formatArchivalTitle(goodLabel)}`
            : "Contribution";
        addContrib(seatRef, promised, delivered, channel, detail);
      }
    } else if (asRec(rawContribs)) {
      for (const [seatRef, val] of Object.entries(asRec(rawContribs)!)) {
        if (typeof val === "number" && Number.isFinite(val)) {
          addContrib(seatRef, null, val, "recorded", "Recorded delivery");
        } else {
          const rec = asRec(val);
          if (!rec) continue;
          const promised = asNum(rec.promised) ?? asNum(rec.pledged) ?? asNum(rec.committed);
          const delivered = asNum(rec.delivered) ?? asNum(rec.amount) ?? asNum(rec.qty) ?? 0;
          const channel = readChannel(rec, "recorded");
          addContrib(seatRef, promised, delivered, channel, channel === "refused" ? "Refused" : "Contribution");
        }
      }
    }
  }

  // 2b. Live recorded cart deliveries bound for this landmark (`castle` or `great_house` owner seat)
  if (kind === "citadel") {
    for (const cart of frame.carts ?? []) {
      if (cart.toKind !== "castle") continue;
      const ch: ProvenanceChannel = cart.by === "policy" ? "policy" : "manual";
      addContrib(cart.fromSeat, null, cart.qty, ch, `${formatArchivalTitle(cart.good)} cart`);
    }
  } else if (kind === "great_house" && building.seat) {
    for (const cart of frame.carts ?? []) {
      if (cart.toSeat !== building.seat) continue;
      const ch: ProvenanceChannel = cart.by === "policy" ? "policy" : "manual";
      addContrib(cart.fromSeat, null, cart.qty, ch, `${formatArchivalTitle(cart.good)} delivery`);
    }
  }

  // 2c. Agent policies explicitly referencing this project (captures policy-automated vs refused!)
  const policyCandidates = kind === "great_house" && building.seat
    ? frame.agents.filter((a) => a.seat === building.seat)
    : frame.agents;
  let policyActionCount = 0;
  let refusedActionCount = 0;
  for (const agent of policyCandidates) {
    for (const p of agent.policies ?? []) {
      const hay = `${p.name} ${p.whenText} ${p.doText} ${p.elseText ?? ""}`;
      if (!kwRx.test(hay)) continue;
      if (p.firedToday > 0) {
        policyActionCount += p.firedToday;
        if (!contribMap.has(agent.seat.toLowerCase())) {
          addContrib(agent.seat, null, 0, "policy", `${p.firedToday}× policy fired`);
        }
      }
      if (p.refusedToday > 0) {
        refusedActionCount += p.refusedToday;
        addContrib(agent.seat, null, 0, "refused", `${p.refusedToday}× refused`);
      }
    }
  }

  const contributions = [...contribMap.values()].sort(
    (a, b) => b.delivered - a.delivered || a.label.localeCompare(b.label),
  );

  const hasPromised = contributions.some((c) => c.promised != null);
  const totalPromised = hasPromised
    ? contributions.reduce((s, c) => s + (c.promised ?? 0), 0)
    : null;
  const totalDelivered = contributions.reduce((s, c) => s + c.delivered, 0);
  const shortfall = totalPromised != null ? Math.max(0, totalPromised - totalDelivered) : null;
  const policyCount = contributions.filter((c) => c.channel === "policy" || c.channel === "mixed").length + (policyActionCount > 0 && contributions.length === 0 ? policyActionCount : 0);
  const manualCount = contributions.filter((c) => c.channel === "manual").length;
  const refusedCount = contributions.filter((c) => c.channel === "refused").length || refusedActionCount;

  // 3. Post-build production / city impact (strictly recorded — honest empty state when absent!)
  const impactRaw =
    asStr(rawRec?.impact) ??
    asStr(rawRec?.impactNote) ??
    asStr(rawRec?.bonusNote) ??
    asStr(rawRec?.effect);
  const bonusPct = asNum(rawRec?.bonusPct) ?? asNum(rawRec?.bonus_pct);
  const outputDelta = asNum(rawRec?.outputDelta) ?? asNum(rawRec?.wealthDelta) ?? asNum(rawRec?.wealth_delta);
  const mult = asNum(rawRec?.multiplier) ?? asNum(rawRec?.throughputMultiplier);

  let impactNote = "No recorded post-build bonus delta in this snapshot.";
  let impactRecorded = false;

  if (impactRaw) {
    impactNote = impactRaw;
    impactRecorded = true;
  } else if (bonusPct != null) {
    impactNote = `Recorded bonus: ${bonusPct >= 0 ? "+" : ""}${bonusPct.toFixed(1)}% output.`;
    impactRecorded = true;
  } else if (outputDelta != null) {
    impactNote = `Recorded delta: ${outputDelta >= 0 ? "+" : "−"}${fmtStat(Math.abs(outputDelta))} wealth.`;
    impactRecorded = true;
  } else if (mult != null && mult !== 1) {
    impactNote = `Recorded output multiplier: ×${mult.toFixed(2)}.`;
    impactRecorded = true;
  } else if (kind === "great_house" && building.working + building.starved + building.idle > 0) {
    impactNote = `${building.working} working · ${building.starved} starved · ${building.idle} idle on Day ${frame.day} (no separate post-build bonus delta recorded).`;
    impactRecorded = true;
  }

  return {
    projectTitle,
    projectKind: kind,
    recordedLevel,
    recordedTierLabel,
    statusLabel,
    proposer,
    contributions,
    totals: {
      promised: totalPromised,
      delivered: totalDelivered,
      shortfall,
      policyCount,
      manualCount,
      refusedCount,
    },
    impactNote,
    impactRecorded,
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/* 4. Archival Civic Project Provenance Popover Component                     */
/* ────────────────────────────────────────────────────────────────────────── */

function channelBadgeMeta(ch: ProvenanceChannel): { label: string; cls: string } {
  if (ch === "policy") return { label: "Policy", cls: "mp-channel is-policy" };
  if (ch === "manual") return { label: "Manual", cls: "mp-channel is-manual" };
  if (ch === "refused") return { label: "Refused", cls: "mp-channel is-refused" };
  if (ch === "mixed") return { label: "Mixed", cls: "mp-channel is-policy" };
  return { label: "Recorded", cls: "mp-channel" };
}

export interface MonumentProvenancePopoverProps {
  building: SelectedBuilding;
  frame: ResearchDayFrame;
  afterlifeSeries?: AfterlifeSeries | null;
  levelPreviewOverride?: number | null;
  onJumpSeat?: (seat: string) => void;
  onClose: () => void;
}

export function MonumentProvenancePopover({
  building,
  frame,
  afterlifeSeries = null,
  levelPreviewOverride = null,
  onJumpSeat,
  onClose,
}: MonumentProvenancePopoverProps) {
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const data = useMemo(
    () => extractMonumentProvenance(building, frame, afterlifeSeries, levelPreviewOverride),
    [building, frame, afterlifeSeries, levelPreviewOverride],
  );
  const wonderMilestone = useMemo(
    () => resolveWonderMilestoneForBuilding(building, frame.score),
    [building, frame.score],
  );

  const eyebrow =
    data.projectKind === "citadel"
      ? "Civic Project Provenance · Citadel"
      : data.projectKind === "watchtower"
        ? "Civic Project Provenance · Watchtower"
        : data.projectKind === "great_house"
          ? "Civic Project Provenance · Great House"
          : "Civic Project Provenance";

  return (
    <div
      class="mp-popover"
      role="dialog"
      aria-label={`${data.projectTitle} Provenance`}
      data-project-kind={data.projectKind}
      data-citadel-level={resolveRecordedCastleLevel(frame, levelPreviewOverride)}
    >
      <header class="mp-head">
        <div class="mp-head-copy">
          <span class="mp-eyebrow">{eyebrow}</span>
          <h3 class="mp-title">{data.projectTitle}</h3>
          <div class="mp-tier-line">
            <span class="mp-tier-badge mp-mono">{data.recordedTierLabel}</span>
            <span>{data.statusLabel}</span>
          </div>
        </div>
        <button
          type="button"
          class="mp-close-btn"
          aria-label="Close provenance popover"
          title="Close (Esc)"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div class="mp-body">
        <section class="mp-sec" aria-label="Order-of-magnitude score milestone">
          <span class="mp-kicker">Order-of-magnitude wonder</span>
          <p class="mp-impact-note">
            {wonderMilestone.summaryLine}
          </p>
        </section>

        <section class="mp-sec" aria-label="Proposed or sponsored by">
          <span class="mp-kicker">Proposed / sponsored by</span>
          {data.proposer ? (
            <div class="mp-sponsor-row">
              {onJumpSeat && frame.agents.some((a) => a.seat === data.proposer!.seat) ? (
                <button
                  type="button"
                  class="mp-agent-link"
                  onClick={() => onJumpSeat(data.proposer!.seat)}
                >
                  {data.proposer.label}
                  {data.proposer.agentId !== data.proposer.label && (
                    <> <span class="mp-agent-id mp-mono">({data.proposer.agentId})</span></>
                  )}
                </button>
              ) : (
                <span class="mp-sponsor-name">
                  {data.proposer.label}
                  {data.proposer.agentId !== data.proposer.label && (
                    <> <span class="mp-agent-id mp-mono">({data.proposer.agentId})</span></>
                  )}
                </span>
              )}
              <span class="mp-sponsor-meta">{data.proposer.source}</span>
            </div>
          ) : (
            <p class="mp-empty-note">Not recorded in this snapshot.</p>
          )}
        </section>

        <section class="mp-sec" aria-label="Contributions promised versus delivered">
          <div class="mp-sec-head">
            <span class="mp-kicker">Contributions · promised vs delivered</span>
            {data.contributions.length > 0 && (
              <span class="mp-sponsor-meta mp-mono">{data.contributions.length}</span>
            )}
          </div>
          {data.contributions.length === 0 ? (
            <p class="mp-empty-note">
              No per-agent sponsor or contribution table recorded in this snapshot.
            </p>
          ) : (
            <div class="mp-contrib-list">
              <table class="mp-contrib-table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th class="num">Prom.</th>
                    <th class="num">Deliv.</th>
                    <th class="num">Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {data.contributions.slice(0, 6).map((c) => {
                    const badge = channelBadgeMeta(c.channel);
                    const canJump = Boolean(onJumpSeat && frame.agents.some((a) => a.seat === c.seat));
                    return (
                      <tr key={c.seat}>
                        <td>
                          <div class="mp-agent-cell">
                            {canJump ? (
                              <button
                                type="button"
                                class="mp-agent-link"
                                onClick={() => onJumpSeat?.(c.seat)}
                              >
                                {c.label}
                              </button>
                            ) : (
                              <span>{c.label}</span>
                            )}
                            <span class="mp-agent-id mp-mono">
                              {c.agentId && c.agentId !== c.label ? `${c.agentId} · ${c.detail}` : c.detail}
                            </span>
                          </div>
                        </td>
                        <td class="num mp-mono">{c.promised != null ? fmtStat(c.promised) : "—"}</td>
                        <td class="num mp-mono">{fmtStat(c.delivered)}</td>
                        <td class="num">
                          <span class={badge.cls}>{badge.label}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div class="mp-totals-row">
                <span>
                  Delivered <b class="mp-mono">{fmtStat(data.totals.delivered)}</b>
                </span>
                {data.totals.promised != null && (
                  <span>
                    Promised <b class="mp-mono">{fmtStat(data.totals.promised)}</b>
                  </span>
                )}
                {data.totals.shortfall != null && data.totals.shortfall > 0 && (
                  <span>
                    Shortfall <b class="mp-mono">{fmtStat(data.totals.shortfall)}</b>
                  </span>
                )}
                {data.totals.refusedCount > 0 && (
                  <span>
                    Refused <b class="mp-mono">{data.totals.refusedCount}</b>
                  </span>
                )}
              </div>
            </div>
          )}
        </section>

        <section class="mp-sec" aria-label="Production or city impact afterward">
          <span class="mp-kicker">Post-build impact</span>
          <p class={`mp-impact-note${data.impactRecorded ? "" : " is-absent"}`}>
            {data.impactNote}
          </p>
        </section>
      </div>

      {data.proposer && onJumpSeat && frame.agents.some((a) => a.seat === data.proposer!.seat) && (
        <footer class="mp-foot">
          <button
            type="button"
            class="mp-outline-btn"
            onClick={() => onJumpSeat(data.proposer!.seat)}
          >
            Inspect {data.proposer.label}
          </button>
        </footer>
      )}
    </div>
  );
}

/**
 * Inline Contributions & Provenance section embedded inside `BuildingInspectorCard`
 * (replaces the separate west floating popover — Law 2 & §III-D).
 */
export function MonumentProvenanceSection({
  building,
  frame,
  afterlifeSeries = null,
  onJumpSeat,
}: {
  building: SelectedBuilding;
  frame: ResearchDayFrame;
  afterlifeSeries?: AfterlifeSeries | null;
  onJumpSeat?: (seat: string) => void;
}) {
  const data = useMemo(
    () => extractMonumentProvenance(building, frame, afterlifeSeries, null),
    [building, frame, afterlifeSeries],
  );

  return (
    <section class="bi-sec" aria-label={`Contributions on day ${frame.day}`}>
      <div class="bi-sec-head">
        <h3 class="bi-sec-title">Contributions · day {frame.day}</h3>
        {data.contributions.length > 0 && (
          <span class="bi-sec-meta mp-mono">{data.contributions.length}</span>
        )}
      </div>

      {data.contributions.length === 0 ? (
        <p class="mp-empty-note">No governor contributions recorded on day {frame.day}.</p>
      ) : (
        <>
          <div class="mp-inline-list">
            {data.contributions.slice(0, 6).map((c) => {
              const badge = channelBadgeMeta(c.channel);
              const agent = frame.agents.find((a) => a.seat === c.seat);
              const ident = getAgentColorIdentity(c.seat, agent?.index ?? 0);
              const canJump = Boolean(onJumpSeat && agent);
              return (
                <div key={c.seat} class="mp-inline-row">
                  {canJump ? (
                    <button
                      type="button"
                      class="mp-agent-link"
                      onClick={() => onJumpSeat?.(c.seat)}
                      title={`${c.label} (${c.agentId}) · ${c.detail}`}
                    >
                      <GovernorSeal seat={c.seat} index={agent?.index ?? 0} houseHex={ident.baseHex} size={18} />
                      <span>{c.label}</span>
                    </button>
                  ) : (
                    <span class="mp-agent-link">
                      <GovernorSeal seat={c.seat} index={agent?.index ?? 0} houseHex={ident.baseHex} size={18} />
                      <span>{c.label}</span>
                    </span>
                  )}
                  <span class="mp-inline-amt">{fmtStat(c.delivered)}</span>
                  <span class={badge.cls}>{badge.label}</span>
                </div>
              );
            })}
          </div>
          <div class="mp-totals-row">
            <span>
              Delivered <b class="mp-mono">{fmtStat(data.totals.delivered)}</b>
            </span>
            {data.totals.promised != null && (
              <span>
                Promised <b class="mp-mono">{fmtStat(data.totals.promised)}</b>
              </span>
            )}
            {data.totals.shortfall != null && data.totals.shortfall > 0 && (
              <span>
                Shortfall <b class="mp-mono">{fmtStat(data.totals.shortfall)}</b>
              </span>
            )}
            {data.totals.refusedCount > 0 && (
              <span>
                Refused <b class="mp-mono">{data.totals.refusedCount}</b>
              </span>
            )}
          </div>
        </>
      )}

      <p class="mp-inline-proposer">
        Proposed by:{" "}
        {data.proposer ? (
          onJumpSeat && frame.agents.some((a) => a.seat === data.proposer!.seat) ? (
            <button
              type="button"
              class="bi-link-btn"
              onClick={() => onJumpSeat(data.proposer!.seat)}
              title={`${data.proposer.label} (${data.proposer.agentId})`}
            >
              {data.proposer.label}
            </button>
          ) : (
            <span>{data.proposer.label}</span>
          )
        ) : (
          "not recorded"
        )}
      </p>

      {data.impactRecorded && (
        <p class="mp-impact-note">{data.impactNote}</p>
      )}
    </section>
  );
}
