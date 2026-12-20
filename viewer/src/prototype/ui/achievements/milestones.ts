/**
 * Canonical Wonder & Harbor Milestone Definitions (`ui/achievements/milestones.ts`).
 *
 * Single source of truth (Sprint 8 Phase 0 — Law 2, Law 3, Gate 7):
 * Replaces the three duplicate wonder tables previously split across
 * `ui/monument-provenance.tsx`, `ui/proclamation-scrolls.tsx`, and `walker-dialogue.ts`.
 */

import { fmtStat } from "../../brand";
import {
  HARBOR_TRADE_STAGE_LABELS,
  HARBOR_TRADE_STAGE_THRESHOLDS,
  harborTradeStageFromCount,
  type HarborTradeStage,
} from "../../riverfront";
import { MAX_BUILDING_LEVEL, type ResearchDayFrame, type SelectedBuilding } from "../../types";

export type WonderKey =
  | "bridgeheadArch"
  | "monumentTemple"
  | "monumentTheatre"
  | "wonderImperialBaths"
  | "wonderColosseum"
  | "wonderPalatineForum"
  | "wonderGrandPortus"
  | "wonderCircusMaximus";

export type HarborStageKey =
  | "harbor_0"
  | "harbor_1"
  | "harbor_2"
  | "harbor_3"
  | "harbor_4"
  | "harbor_5"
  | "harbor_6";

export interface OrderOfMagnitudeWonder {
  readonly key: WonderKey;
  readonly name: string;
  readonly romanClass: string;
  readonly order: number;
  readonly threshold: number;
  readonly shortThreshold: string;
  readonly proclamationDetail: string;
  /** Optional honest note when a wonder has an additional 3D city-placement gate beyond score. */
  readonly placementGateLabel?: string;
}

export type WonderMilestone = OrderOfMagnitudeWonder;

export interface PlacedWonderInfo {
  readonly key: WonderKey;
  readonly worldPos: readonly [number, number, number];
}

export interface HarborStageMilestone {
  readonly stage: HarborTradeStage;
  readonly key: HarborStageKey;
  readonly name: string;
  readonly threshold: number;
}

/** Single canonical Order-of-Magnitude Wonder Ladder (1K -> 10B). */
export const WONDERS: readonly OrderOfMagnitudeWonder[] = [
  {
    key: "bridgeheadArch",
    name: "Triumphal Arch",
    romanClass: "Civic Gateway",
    order: 3,
    threshold: 1_000,
    shortThreshold: "1K",
    proclamationDetail: "A dressed travertine arch now crowns the approach road.",
    placementGateLabel: "Appears at 250 buildings",
  },
  {
    key: "monumentTemple",
    name: "Marble Temple",
    romanClass: "Sacred Sanctuary",
    order: 4,
    threshold: 10_000,
    shortThreshold: "10K",
    proclamationDetail: "Fluted marble columns rise above the forum precinct.",
    placementGateLabel: "Appears when a Temple civic work is built",
  },
  {
    key: "monumentTheatre",
    name: "Roman Theatre",
    romanClass: "Civic Amphitheatre",
    order: 5,
    threshold: 100_000,
    shortThreshold: "100K",
    proclamationDetail: "Citizens gather beneath the crimson velarium before dusk.",
    placementGateLabel: "Appears when a Theatre is built or in mature cities",
  },
  {
    key: "wonderImperialBaths",
    name: "Imperial Baths",
    romanClass: "Thermae Complex",
    order: 6,
    threshold: 1_000_000,
    shortThreshold: "1M",
    proclamationDetail: "Vaulted marble steam halls and turquoise pools open to every district.",
  },
  {
    key: "wonderColosseum",
    name: "Colosseum",
    romanClass: "Imperial Amphitheatre",
    order: 7,
    threshold: 10_000_000,
    shortThreshold: "10M",
    proclamationDetail: "A monumental Flavian amphitheatre now dominates the city skyline.",
  },
  {
    key: "wonderPalatineForum",
    name: "Palatine Forum",
    romanClass: "Sovereign Sanctuary",
    order: 8,
    threshold: 100_000_000,
    shortThreshold: "100M",
    proclamationDetail: "Gilded sanctuary domes unite the surrounding houses along the ridge.",
  },
  {
    key: "wonderGrandPortus",
    name: "Grand Port",
    romanClass: "Maritime Colossus",
    order: 9,
    threshold: 1_000_000_000,
    shortThreshold: "1B",
    proclamationDetail: "Fortified stone moles welcome fleets from every corner of the sea.",
  },
  {
    key: "wonderCircusMaximus",
    name: "Hippodrome",
    romanClass: "Imperial Hippodrome",
    order: 10,
    threshold: 10_000_000_000,
    shortThreshold: "10B",
    proclamationDetail: "The grand Hippodrome echoes across the valley on race day.",
  },
] as const;

/** Compatibility alias pointing to the single `WONDERS` table. */
export const ORDER_OF_MAGNITUDE_WONDERS: readonly OrderOfMagnitudeWonder[] = WONDERS;

/** Single canonical 7-stage Harbor progression table derived directly from `riverfront.ts`. */
export const HARBOR_STAGES: readonly HarborStageMilestone[] = ([0, 1, 2, 3, 4, 5, 6] as const).map(
  (stage) => ({
    stage,
    key: `harbor_${stage}` as HarborStageKey,
    name: HARBOR_TRADE_STAGE_LABELS[stage] ?? `Stage ${stage}`,
    threshold: HARBOR_TRADE_STAGE_THRESHOLDS[stage] ?? 0,
  }),
);

export { harborTradeStageFromCount, type HarborTradeStage };

/** Exact match of `architecture.ts:8369-8382` score-driven visual tier for the 3D Citadel. */
export function resolveCitadelVisualTier(recordedLevel: number, score: number): number {
  const safeLevel = Number.isFinite(recordedLevel)
    ? Math.max(0, Math.min(MAX_BUILDING_LEVEL, Math.round(recordedLevel)))
    : 0;
  const safeScore = Number.isFinite(score) ? Math.max(0, score) : 0;
  if (safeLevel >= 3) {
    if (safeScore >= 10_000_000) return 12;
    if (safeScore >= 1_000_000) return 10;
    if (safeScore >= 250_000) return 8;
    if (safeScore >= 50_000) return 6;
    if (safeScore >= 10_000) return 4;
    return 3;
  }
  return Math.max(1, Math.min(MAX_BUILDING_LEVEL, safeLevel || 1));
}

/**
 * Canonical recorded city tier selector (B1 single source of truth shared by
 * `BuildingInspectorCard`, `CityCraftPanel`, and `PreviewBanner`).
 * Mirrors `architecture.ts:8369-8388` so every surface reports the exact same active city tier.
 */
export function resolveRecordedCityTier(
  frame: Pick<ResearchDayFrame, "castle" | "score" | "cityTierLevel" | "agents"> | null | undefined,
): number {
  if (!frame) return 1;
  const rawCastle = frame.castle?.level;
  const recordedCastle =
    typeof rawCastle === "number" && Number.isFinite(rawCastle)
      ? Math.max(0, Math.min(MAX_BUILDING_LEVEL, Math.round(rawCastle)))
      : 0;
  const citadelVisual = resolveCitadelVisualTier(recordedCastle, frame.score);
  let maxHouse = 1;
  for (const a of frame.agents ?? []) {
    if (typeof a.maxHouseLevel === "number" && Number.isFinite(a.maxHouseLevel)) {
      if (a.maxHouseLevel > maxHouse) maxHouse = a.maxHouseLevel;
    }
  }
  const tierHint =
    typeof frame.cityTierLevel === "number" && Number.isFinite(frame.cityTierLevel)
      ? frame.cityTierLevel
      : 1;
  const resolved = Math.max(1, recordedCastle, citadelVisual, tierHint, maxHouse);
  return Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(resolved)));
}

export function resolveUnlockedWonders(score: number): OrderOfMagnitudeWonder[] {
  const s = Number.isFinite(score) ? Math.max(0, score) : 0;
  return WONDERS.filter((w) => s >= w.threshold);
}

/** Highest unlocked wonder key for a given city score, or `null` below 1K. */
export function highestUnlockedWonderKey(score: number): WonderKey | null {
  const unlocked = resolveUnlockedWonders(score);
  return unlocked.length > 0 ? unlocked[unlocked.length - 1]!.key : null;
}

/** First recorded day in a score timeline where `score >= threshold`, or `null` if unknown/unreached. */
export function resolveWonderReachedDay(
  threshold: number,
  timeline: ReadonlyArray<{ day: number; score: number }> | null | undefined,
): number | null {
  if (!timeline || timeline.length === 0) return null;
  let bestDay: number | null = null;
  for (const pt of timeline) {
    if (Number.isFinite(pt.score) && pt.score >= threshold) {
      if (bestDay === null || pt.day < bestDay) bestDay = pt.day;
    }
  }
  return bestDay;
}

export function resolveWonderMilestoneForBuilding(
  building: SelectedBuilding | null | undefined,
  score: number,
): {
  current: OrderOfMagnitudeWonder | null;
  next: OrderOfMagnitudeWonder | null;
  summaryLine: string;
} {
  const s = Number.isFinite(score) ? Math.max(0, score) : 0;
  const hay = `${building?.id ?? ""} ${building?.monumentName ?? ""} ${building?.displayName ?? ""}`.toLowerCase();
  const matched =
    WONDERS.find(
      (w) =>
        hay.includes(w.key.toLowerCase()) ||
        hay.includes(w.name.toLowerCase()) ||
        (w.key === "monumentTheatre" && /theat(er|re)/.test(hay)) ||
        (w.key === "bridgeheadArch" && /\barch\b/.test(hay)) ||
        (w.key === "monumentTemple" && /temple|peripteros/.test(hay)) ||
        (w.key === "wonderColosseum" && /colosseum|flavian/.test(hay)) ||
        (w.key === "wonderCircusMaximus" && /circus|hippodrome/.test(hay)) ||
        (w.key === "wonderImperialBaths" && /baths|thermae/.test(hay)) ||
        (w.key === "wonderPalatineForum" && /palatine/.test(hay)) ||
        (w.key === "wonderGrandPortus" && /portus/.test(hay)),
    ) ?? null;
  const unlocked = resolveUnlockedWonders(s);
  const current = matched ?? (unlocked.length > 0 ? unlocked[unlocked.length - 1]! : null);
  const next = WONDERS.find((w) => s < w.threshold) ?? null;
  if (matched) {
    const nextPart = next
      ? `Next wonder: ${next.name} (${next.shortThreshold})`
      : "All wonders reached";
    return {
      current: matched,
      next,
      summaryLine: `Score milestone: unlocked at ${matched.shortThreshold} · ${nextPart}`,
    };
  }
  if (current) {
    const nextPart = next
      ? `Next wonder: ${next.name} (${next.shortThreshold})`
      : "All wonders reached";
    return {
      current,
      next,
      summaryLine: `Current wonder: ${current.name} (${current.shortThreshold}) · ${nextPart}`,
    };
  }
  return {
    current: null,
    next,
    summaryLine: next
      ? `Score: ${fmtStat(s)} · Next wonder: ${next.name} (${next.shortThreshold})`
      : `Score: ${fmtStat(s)}`,
  };
}
