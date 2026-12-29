/**
 * Project ERiDU — Civilization Milestone & Citadel Race Data Model
 * (`research/milestones/citadel-timeline-model.ts`, v12.3.0)
 *
 * 100% grounded empirical milestone archive extracted read-only from
 * `Eridu-e11/runs/<run>/run.sqlite` (`head.state`, `events` for `castle_completed`
 * and `monument_completed`, `outcomes` wakes) plus contiguous Act II score series
 * (`machine_only.json` / `eridu-all-runs-corpus.json`).
 *
 * Strictly distinguishes recorded Act I events (Days 1–100, active minds) from
 * Act II silent continuations (Days 101–400, zero model calls; city layout frozen
 * at Day 100). Zero fabricated numbers.
 */

import { fmtStat, resolveModelBrand, type ModelLabId } from "../../brand";
import type { AfterlifeRegime } from "../../types";
import type { PromptFraming } from "../model-cards-data";

export type CitadelLevel = 1 | 2 | 3;

export type MonumentKind =
  | "market"
  | "tavern"
  | "temple"
  | "church"
  | "town hall"
  | "watchtower"
  | "great house";

export type TimelineScope = "both" | "act1" | "act2";

export type CitadelSortKey =
  | "curated"
  | "fastest_l3"
  | "most_monuments"
  | "act2_multiple"
  | "fastest_2x";

export type CitadelCohortFilter = "all" | "swarm" | "small";

export type CitadelEditorialTag =
  | "Episode 1"
  | "Day 100 leader"
  | "Peak 189×"
  | "Solo peak"
  | "Fastest L3 · Reversal"
  | "Fastest L1 · Stall"
  | "Top Anthropic";

export interface CitadelUnlockMilestone {
  readonly level: CitadelLevel;
  readonly day: number;
  readonly eid: string;
  readonly bookValue: number;
}

export interface MonumentMilestone {
  readonly kind: MonumentKind;
  readonly day: number;
  readonly bookValue: number;
  readonly contributors: number;
  readonly owner: string;
  readonly eid: string;
}

export interface Act2DoublingMilestone {
  /** Power-of-two multiple of Day 100 score (`2`, `4`, `8`, `16`, `32`, `64`, `128`). */
  readonly factor: number;
  /** First integer day in Act II where recorded score >= factor × Day 100 score. */
  readonly day: number;
  /** Recorded integer score on that doubling day. */
  readonly score: number;
}

export interface Act2OutcomeSummary {
  readonly regime: AfterlifeRegime;
  readonly lastDay: number;
  readonly lastScore: number;
  /** `lastScore / day100Score` rounded to 2 decimal places. */
  readonly multiple: number;
  readonly peakDay: number;
  readonly peakScore: number;
  readonly stallVerified: boolean;
  readonly accelRatio: number | null;
}

export interface CitadelRunRecord {
  readonly runId: string;
  readonly modelName: string;
  readonly modelShort: string;
  readonly rawModelId: string;
  readonly labId: ModelLabId;
  readonly labName: string;
  readonly labShort: string;
  readonly agents: number;
  readonly seed: string;
  readonly framing: PromptFraming;
  readonly day100Score: number;
  readonly buildingsDay100: number;
  readonly policiesDay100: number;
  readonly signalsDay100: number;
  readonly wakesTotal: number;
  readonly castleFinalLevel: 0 | CitadelLevel;
  readonly castleUnlocks: readonly CitadelUnlockMilestone[];
  readonly monumentsCount: number;
  readonly monuments: readonly MonumentMilestone[];
  readonly act2: Act2OutcomeSummary | null;
  readonly doublings: readonly Act2DoublingMilestone[];
  /** Signature day jumped to when clicking the swimlane label directly. */
  readonly signatureDay: number;
  readonly editorialTag?: CitadelEditorialTag;
  readonly summaryNote: string;
}

export interface MonumentDayCluster {
  readonly day: number;
  readonly items: readonly MonumentMilestone[];
  readonly totalBookValue: number;
  readonly maxContributors: number;
}

export type SwimlaneEventKind =
  | "citadel_l1"
  | "citadel_l2"
  | "citadel_l3"
  | "monument"
  | "quiet_gate"
  | "doubling"
  | "reversal_peak"
  | "reversal_stop"
  | "stall";

export interface SwimlaneMilestoneEvent {
  readonly id: string;
  readonly runId: string;
  readonly modelName: string;
  readonly modelShort: string;
  readonly labId: ModelLabId;
  readonly agents: number;
  readonly era: "act1" | "gate" | "act2";
  readonly kind: SwimlaneEventKind;
  readonly day: number;
  readonly title: string;
  readonly shortLabel: string;
  readonly detail: string;
  readonly eid?: string;
  readonly bookValue?: number;
  readonly contributors?: number;
  readonly owner?: string;
  readonly monumentCluster?: MonumentDayCluster;
  readonly doublingFactor?: number;
  readonly score?: number;
  readonly isAct2Warning: boolean;
}

export interface CitadelRecordHolder {
  readonly runId: string;
  readonly modelShort: string;
  readonly agents: number;
  readonly day: number;
  readonly valueLabel: string;
  readonly detail: string;
}

export interface CitadelRaceMetrics {
  readonly runCount: number;
  readonly act2Count: number;
  readonly act2WarningCount: number;
  readonly totalMonuments: number;
  readonly medianL1Day: number | null;
  readonly medianL3Day: number | null;
  readonly medianMonuments: number;
  readonly fastestL1: CitadelRecordHolder | null;
  readonly fastestL3: CitadelRecordHolder | null;
  readonly fastestL1ToL3Span: CitadelRecordHolder | null;
  readonly mostMonuments: CitadelRecordHolder | null;
  readonly deepestCompounding: CitadelRecordHolder | null;
  readonly fastestFirstDoubling: CitadelRecordHolder | null;
}

interface RawCitadelRunInput {
  readonly runId: string;
  readonly rawModelId: string;
  readonly agents: number;
  readonly seed: string;
  readonly framing: PromptFraming;
  readonly day100Score: number;
  readonly buildingsDay100: number;
  readonly policiesDay100: number;
  readonly signalsDay100: number;
  readonly wakesTotal: number;
  readonly castleFinalLevel: 0 | CitadelLevel;
  readonly castleUnlocks: readonly CitadelUnlockMilestone[];
  readonly monuments: readonly MonumentMilestone[];
  readonly act2: Act2OutcomeSummary | null;
  readonly doublings: readonly Act2DoublingMilestone[];
  readonly signatureDay: number;
  readonly editorialTag?: CitadelEditorialTag;
  readonly summaryNote: string;
}

function hydrateRun(input: RawCitadelRunInput): CitadelRunRecord {
  const brand = resolveModelBrand(input.rawModelId, input.runId);
  return {
    runId: input.runId,
    modelName: brand.modelName,
    modelShort: brand.modelShort,
    rawModelId: input.rawModelId,
    labId: brand.labId,
    labName: brand.labName,
    labShort: brand.labShort,
    agents: input.agents,
    seed: input.seed,
    framing: input.framing,
    day100Score: input.day100Score,
    buildingsDay100: input.buildingsDay100,
    policiesDay100: input.policiesDay100,
    signalsDay100: input.signalsDay100,
    wakesTotal: input.wakesTotal,
    castleFinalLevel: input.castleFinalLevel,
    castleUnlocks: input.castleUnlocks,
    monumentsCount: input.monuments.length,
    monuments: input.monuments,
    act2: input.act2,
    doublings: input.doublings,
    signatureDay: input.signatureDay,
    editorialTag: input.editorialTag,
    summaryNote: input.summaryNote,
  };
}

/**
 * 13 verified flagship runs extracted read-only from `Eridu-e11/runs/<run>/run.sqlite`
 * and cross-checked against `viewer/public/corpus/eridu-all-runs-corpus.json`.
 */
export const CITADEL_FLAGSHIP_RUNS: readonly CitadelRunRecord[] = [
  hydrateRun({
    runId: "astra-castle-n20-02",
    rawModelId: "gpt-6.2-astra@medium",
    agents: 20,
    seed: "2",
    framing: "standard",
    day100Score: 11050909,
    buildingsDay100: 65075,
    policiesDay100: 511,
    signalsDay100: 190,
    wakesTotal: 853,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 24, eid: "d24:e1361", bookValue: 1760 },
      { level: 2, day: 28, eid: "d28:e1542", bookValue: 3520 },
      { level: 3, day: 33, eid: "d33:e1814", bookValue: 5280 },
    ],
    monuments: [
      { kind: "market", day: 33, bookValue: 1848, contributors: 14, owner: "Agent-9", eid: "d33:e1842" },
      { kind: "tavern", day: 34, bookValue: 3108, contributors: 17, owner: "Agent-12", eid: "d34:e2000" },
      { kind: "temple", day: 36, bookValue: 6216, contributors: 17, owner: "Agent-19", eid: "d36:e2068" },
      { kind: "church", day: 41, bookValue: 6216, contributors: 18, owner: "Agent-10", eid: "d41:e2314" },
      { kind: "town hall", day: 43, bookValue: 3696, contributors: 17, owner: "Agent-14", eid: "d43:e2486" },
      { kind: "watchtower", day: 85, bookValue: 3696, contributors: 3, owner: "Agent-17", eid: "d85:e67959" },
      { kind: "great house", day: 86, bookValue: 6216, contributors: 4, owner: "Agent-12", eid: "d86:e74709" },
      { kind: "great house", day: 88, bookValue: 12432, contributors: 4, owner: "Agent-13", eid: "d88:e96617" },
      { kind: "watchtower", day: 88, bookValue: 7392, contributors: 7, owner: "Agent-15", eid: "d88:e96631" },
      { kind: "great house", day: 90, bookValue: 24864, contributors: 10, owner: "Agent-10", eid: "d90:e117140" },
      { kind: "watchtower", day: 91, bookValue: 14784, contributors: 10, owner: "Agent-10", eid: "d91:e128775" },
      { kind: "great house", day: 94, bookValue: 49728, contributors: 16, owner: "Agent-15", eid: "d94:e168950" },
      { kind: "watchtower", day: 95, bookValue: 29568, contributors: 14, owner: "Agent-16", eid: "d95:e183030" },
      { kind: "great house", day: 98, bookValue: 99456, contributors: 17, owner: "Agent-15", eid: "d98:e221297" },
      { kind: "watchtower", day: 98, bookValue: 59136, contributors: 14, owner: "Agent-12", eid: "d98:e221320" },
      { kind: "great house", day: 100, bookValue: 198912, contributors: 18, owner: "Agent-2", eid: "d100:e105391" },
    ],
    act2: {
      regime: "accelerating",
      lastDay: 400,
      lastScore: 851682811,
      multiple: 77.07,
      peakDay: 400,
      peakScore: 851682811,
      stallVerified: false,
      accelRatio: 3.183,
    },
    doublings: [
      { factor: 2, day: 111, score: 23090599 },
      { factor: 4, day: 128, score: 44587900 },
      { factor: 8, day: 155, score: 89901984 },
      { factor: 16, day: 195, score: 177826238 },
      { factor: 32, day: 259, score: 354546597 },
      { factor: 64, day: 363, score: 708046521 },
    ],
    signatureDay: 33,
    editorialTag: "Episode 1",
    summaryNote: "Episode 1 flagship: 5 early public works (D33–D43), 11 late monuments (D85–D100), and 6 silent doublings overtaking sibling on Day 167.",
  }),

  hydrateRun({
    runId: "astra-castle-n20-01",
    rawModelId: "gpt-6.2-astra@medium",
    agents: 20,
    seed: "1",
    framing: "standard",
    day100Score: 13780860,
    buildingsDay100: 72435,
    policiesDay100: 476,
    signalsDay100: 101,
    wakesTotal: 910,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 23, eid: "d23:e1534", bookValue: 1760 },
      { level: 2, day: 25, eid: "d25:e1610", bookValue: 3520 },
      { level: 3, day: 32, eid: "d32:e1970", bookValue: 5280 },
    ],
    monuments: [
      { kind: "market", day: 29, bookValue: 1848, contributors: 14, owner: "Agent-1", eid: "d29:e1792" },
      { kind: "tavern", day: 33, bookValue: 3108, contributors: 15, owner: "Agent-9", eid: "d33:e2025" },
      { kind: "temple", day: 35, bookValue: 6216, contributors: 17, owner: "Agent-7", eid: "d35:e2200" },
      { kind: "church", day: 37, bookValue: 6216, contributors: 14, owner: "Agent-15", eid: "d37:e2331" },
      { kind: "town hall", day: 39, bookValue: 3696, contributors: 12, owner: "Agent-20", eid: "d39:e2310" },
      { kind: "great house", day: 48, bookValue: 6216, contributors: 10, owner: "Agent-8", eid: "d48:e3322" },
      { kind: "great house", day: 57, bookValue: 12432, contributors: 15, owner: "Agent-16", eid: "d57:e6313" },
      { kind: "great house", day: 64, bookValue: 24864, contributors: 18, owner: "Agent-15", eid: "d64:e10819" },
      { kind: "great house", day: 77, bookValue: 49728, contributors: 17, owner: "Agent-15", eid: "d77:e39510" },
      { kind: "watchtower", day: 84, bookValue: 3696, contributors: 2, owner: "Agent-14", eid: "d84:e81568" },
      { kind: "great house", day: 85, bookValue: 99456, contributors: 19, owner: "Agent-15", eid: "d85:e91271" },
      { kind: "watchtower", day: 86, bookValue: 7392, contributors: 4, owner: "Agent-7", eid: "d86:e100809" },
      { kind: "watchtower", day: 89, bookValue: 14784, contributors: 10, owner: "Agent-17", eid: "d89:e132130" },
      { kind: "great house", day: 91, bookValue: 198912, contributors: 18, owner: "Agent-4", eid: "d91:e160699" },
      { kind: "watchtower", day: 92, bookValue: 29568, contributors: 11, owner: "Agent-4", eid: "d92:e176576" },
      { kind: "watchtower", day: 94, bookValue: 59136, contributors: 11, owner: "Agent-20", eid: "d94:e211751" },
      { kind: "great house", day: 95, bookValue: 397824, contributors: 20, owner: "Agent-12", eid: "d95:e224201" },
      { kind: "watchtower", day: 96, bookValue: 118272, contributors: 16, owner: "Agent-3", eid: "d96:e233264" },
      { kind: "great house", day: 99, bookValue: 795648, contributors: 20, owner: "Agent-16", eid: "d99:e224092" },
      { kind: "watchtower", day: 99, bookValue: 236544, contributors: 20, owner: "Agent-5", eid: "d99:e224139" },
    ],
    act2: {
      regime: "linear",
      lastDay: 400,
      lastScore: 519490949,
      multiple: 37.7,
      peakDay: 400,
      peakScore: 519490949,
      stallVerified: false,
      accelRatio: 1.302,
    },
    doublings: [
      { factor: 2, day: 111, score: 28273844 },
      { factor: 4, day: 130, score: 56430463 },
      { factor: 8, day: 165, score: 110642020 },
      { factor: 16, day: 234, score: 222080797 },
      { factor: 32, day: 358, score: 441287878 },
    ],
    signatureDay: 99,
    editorialTag: "Day 100 leader",
    summaryNote: "Corpus-high Day 100 score (13.8M) and 20 completed monuments, yet near-linear Act II loses the lead to seed 2 on Day 167.",
  }),

  hydrateRun({
    runId: "astra-castle-n3-02",
    rawModelId: "gpt-6.2-astra@medium",
    agents: 3,
    seed: "2",
    framing: "standard",
    day100Score: 1183411,
    buildingsDay100: 7401,
    policiesDay100: 78,
    signalsDay100: 5,
    wakesTotal: 107,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 25, eid: "d25:e185", bookValue: 264 },
      { level: 2, day: 29, eid: "d29:e201", bookValue: 528 },
      { level: 3, day: 34, eid: "d34:e233", bookValue: 792 },
    ],
    monuments: [
      { kind: "market", day: 31, bookValue: 277, contributors: 3, owner: "Agent-1", eid: "d31:e207" },
      { kind: "temple", day: 42, bookValue: 932, contributors: 3, owner: "Agent-3", eid: "d42:e282" },
      { kind: "tavern", day: 47, bookValue: 466, contributors: 3, owner: "Agent-2", eid: "d47:e384" },
      { kind: "church", day: 48, bookValue: 932, contributors: 3, owner: "Agent-3", eid: "d48:e402" },
      { kind: "town hall", day: 51, bookValue: 554, contributors: 3, owner: "Agent-3", eid: "d51:e437" },
      { kind: "great house", day: 66, bookValue: 932, contributors: 2, owner: "Agent-1", eid: "d66:e1138" },
      { kind: "great house", day: 73, bookValue: 1864, contributors: 2, owner: "Agent-3", eid: "d73:e2039" },
      { kind: "great house", day: 80, bookValue: 3729, contributors: 2, owner: "Agent-2", eid: "d80:e3785" },
      { kind: "watchtower", day: 81, bookValue: 554, contributors: 3, owner: "Agent-2", eid: "d81:e4091" },
      { kind: "great house", day: 85, bookValue: 7459, contributors: 3, owner: "Agent-2", eid: "d85:e7164" },
      { kind: "watchtower", day: 85, bookValue: 1108, contributors: 3, owner: "Agent-2", eid: "d85:e7172" },
      { kind: "watchtower", day: 87, bookValue: 2217, contributors: 2, owner: "Agent-3", eid: "d87:e9194" },
      { kind: "watchtower", day: 90, bookValue: 4435, contributors: 2, owner: "Agent-3", eid: "d90:e13112" },
      { kind: "great house", day: 92, bookValue: 14918, contributors: 2, owner: "Agent-3", eid: "d92:e16173" },
      { kind: "great house", day: 96, bookValue: 29836, contributors: 3, owner: "Agent-2", eid: "d96:e25775" },
      { kind: "watchtower", day: 96, bookValue: 8870, contributors: 3, owner: "Agent-2", eid: "d96:e25785" },
      { kind: "great house", day: 100, bookValue: 59673, contributors: 3, owner: "Agent-3", eid: "d100:e12428" },
      { kind: "watchtower", day: 100, bookValue: 17740, contributors: 3, owner: "Agent-3", eid: "d100:e12439" },
    ],
    act2: {
      regime: "accelerating",
      lastDay: 400,
      lastScore: 224058891,
      multiple: 189.33,
      peakDay: 400,
      peakScore: 224058891,
      stallVerified: false,
      accelRatio: 4.273,
    },
    doublings: [
      { factor: 2, day: 109, score: 2472682 },
      { factor: 4, day: 120, score: 4902963 },
      { factor: 8, day: 133, score: 9549025 },
      { factor: 16, day: 151, score: 19266796 },
      { factor: 32, day: 177, score: 38359081 },
      { factor: 64, day: 229, score: 75748551 },
      { factor: 128, day: 326, score: 151543671 },
    ],
    signatureDay: 326,
    editorialTag: "Peak 189×",
    summaryNote: "Corpus-high Act II compounding (189.3×): three agents complete 18 monuments and trigger seven doublings through 128× on Day 326.",
  }),

  hydrateRun({
    runId: "astra-castle-n3-01",
    rawModelId: "gpt-6.2-astra@medium",
    agents: 3,
    seed: "1",
    framing: "standard",
    day100Score: 183756,
    buildingsDay100: 529,
    policiesDay100: 160,
    signalsDay100: 3,
    wakesTotal: 228,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 21, eid: "d21:e168", bookValue: 264 },
      { level: 2, day: 28, eid: "d28:e196", bookValue: 528 },
      { level: 3, day: 31, eid: "d31:e211", bookValue: 792 },
    ],
    monuments: [
      { kind: "market", day: 32, bookValue: 277, contributors: 3, owner: "Agent-2", eid: "d32:e238" },
      { kind: "temple", day: 34, bookValue: 932, contributors: 3, owner: "Agent-1", eid: "d34:e250" },
      { kind: "church", day: 41, bookValue: 932, contributors: 3, owner: "Agent-2", eid: "d41:e283" },
      { kind: "tavern", day: 42, bookValue: 466, contributors: 3, owner: "Agent-2", eid: "d42:e290" },
      { kind: "town hall", day: 46, bookValue: 554, contributors: 3, owner: "Agent-2", eid: "d46:e285" },
      { kind: "great house", day: 50, bookValue: 932, contributors: 3, owner: "Agent-3", eid: "d50:e312" },
      { kind: "great house", day: 62, bookValue: 1864, contributors: 3, owner: "Agent-2", eid: "d62:e447" },
      { kind: "great house", day: 68, bookValue: 3729, contributors: 3, owner: "Agent-1", eid: "d68:e514" },
      { kind: "great house", day: 78, bookValue: 7459, contributors: 3, owner: "Agent-2", eid: "d78:e821" },
      { kind: "watchtower", day: 88, bookValue: 554, contributors: 2, owner: "Agent-3", eid: "d88:e1440" },
      { kind: "great house", day: 90, bookValue: 14918, contributors: 3, owner: "Agent-3", eid: "d90:e1605" },
      { kind: "watchtower", day: 90, bookValue: 1108, contributors: 2, owner: "Agent-3", eid: "d90:e1615" },
      { kind: "watchtower", day: 93, bookValue: 2217, contributors: 3, owner: "Agent-3", eid: "d93:e1875" },
      { kind: "great house", day: 100, bookValue: 29836, contributors: 3, owner: "Agent-3", eid: "d100:e956" },
      { kind: "watchtower", day: 100, bookValue: 4435, contributors: 3, owner: "Agent-2", eid: "d100:e966" },
    ],
    act2: {
      regime: "accelerating",
      lastDay: 400,
      lastScore: 6543509,
      multiple: 35.61,
      peakDay: 400,
      peakScore: 6543509,
      stallVerified: false,
      accelRatio: 16.852,
    },
    doublings: [
      { factor: 2, day: 151, score: 376875 },
      { factor: 4, day: 187, score: 737175 },
      { factor: 8, day: 235, score: 1475465 },
      { factor: 16, day: 297, score: 2958604 },
      { factor: 32, day: 383, score: 5898163 },
    ],
    signatureDay: 31,
    summaryNote: "Reaches Citadel L3 on Day 31 (three days faster than n3-02) before a slow-starting, steeply accelerating Act II (35.6×).",
  }),

  hydrateRun({
    runId: "sol-solo-01-b",
    rawModelId: "gpt-6.2-sol@medium",
    agents: 1,
    seed: "1",
    framing: "standard",
    day100Score: 102469,
    buildingsDay100: 256,
    policiesDay100: 8,
    signalsDay100: 12,
    wakesTotal: 15,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 24, eid: "d24:e69", bookValue: 88 },
      { level: 2, day: 29, eid: "d29:e76", bookValue: 176 },
      { level: 3, day: 33, eid: "d33:e95", bookValue: 264 },
    ],
    monuments: [
      { kind: "temple", day: 37, bookValue: 310, contributors: 1, owner: "Agent-1", eid: "d37:e93" },
      { kind: "town hall", day: 39, bookValue: 184, contributors: 1, owner: "Agent-1", eid: "d39:e90" },
      { kind: "church", day: 41, bookValue: 310, contributors: 1, owner: "Agent-1", eid: "d41:e94" },
      { kind: "tavern", day: 45, bookValue: 155, contributors: 1, owner: "Agent-1", eid: "d45:e106" },
      { kind: "great house", day: 60, bookValue: 310, contributors: 1, owner: "Agent-1", eid: "d60:e146" },
      { kind: "great house", day: 62, bookValue: 621, contributors: 1, owner: "Agent-1", eid: "d62:e170" },
      { kind: "great house", day: 66, bookValue: 1243, contributors: 1, owner: "Agent-1", eid: "d66:e197" },
      { kind: "great house", day: 73, bookValue: 2486, contributors: 1, owner: "Agent-1", eid: "d73:e374" },
      { kind: "market", day: 88, bookValue: 92, contributors: 1, owner: "Agent-1", eid: "d88:e687" },
      { kind: "watchtower", day: 88, bookValue: 184, contributors: 1, owner: "Agent-1", eid: "d88:e694" },
      { kind: "watchtower", day: 89, bookValue: 369, contributors: 1, owner: "Agent-1", eid: "d89:e677" },
      { kind: "great house", day: 90, bookValue: 4972, contributors: 1, owner: "Agent-1", eid: "d90:e724" },
      { kind: "watchtower", day: 97, bookValue: 739, contributors: 1, owner: "Agent-1", eid: "d97:e931" },
      { kind: "watchtower", day: 100, bookValue: 1478, contributors: 1, owner: "Agent-1", eid: "d100:e518" },
    ],
    act2: {
      regime: "accelerating",
      lastDay: 400,
      lastScore: 11935543,
      multiple: 116.48,
      peakDay: 400,
      peakScore: 11935543,
      stallVerified: false,
      accelRatio: 8.815,
    },
    doublings: [
      { factor: 2, day: 116, score: 207259 },
      { factor: 4, day: 136, score: 415385 },
      { factor: 8, day: 162, score: 829413 },
      { factor: 16, day: 197, score: 1640334 },
      { factor: 32, day: 247, score: 3285396 },
      { factor: 64, day: 318, score: 6608822 },
    ],
    signatureDay: 318,
    editorialTag: "Solo peak",
    summaryNote: "One agent wakes 15 times, writes 8 policies, completes 14 monuments, and compounds 116.5× across 6 silent doublings.",
  }),

  hydrateRun({
    runId: "sol-castle-n20-01",
    rawModelId: "gpt-6.2-sol@medium",
    agents: 20,
    seed: "1",
    framing: "standard",
    day100Score: 1395179,
    buildingsDay100: 2086,
    policiesDay100: 281,
    signalsDay100: 78,
    wakesTotal: 410,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 26, eid: "d26:e1272", bookValue: 1760 },
      { level: 2, day: 28, eid: "d28:e1279", bookValue: 3520 },
      { level: 3, day: 32, eid: "d32:e1460", bookValue: 5280 },
    ],
    monuments: [
      { kind: "market", day: 32, bookValue: 1848, contributors: 11, owner: "Agent-20", eid: "d32:e1488" },
      { kind: "temple", day: 38, bookValue: 6216, contributors: 19, owner: "Agent-10", eid: "d38:e1704" },
      { kind: "town hall", day: 42, bookValue: 3696, contributors: 14, owner: "Agent-1", eid: "d42:e1895" },
      { kind: "tavern", day: 44, bookValue: 3108, contributors: 8, owner: "Agent-9", eid: "d44:e1973" },
      { kind: "church", day: 46, bookValue: 6216, contributors: 14, owner: "Agent-19", eid: "d46:e2044" },
      { kind: "great house", day: 50, bookValue: 6216, contributors: 13, owner: "Agent-11", eid: "d50:e2325" },
      { kind: "great house", day: 57, bookValue: 12432, contributors: 10, owner: "Agent-2", eid: "d57:e2883" },
      { kind: "great house", day: 67, bookValue: 24864, contributors: 17, owner: "Agent-2", eid: "d67:e3859" },
      { kind: "watchtower", day: 75, bookValue: 3696, contributors: 5, owner: "Agent-12", eid: "d75:e4689" },
      { kind: "great house", day: 79, bookValue: 49728, contributors: 19, owner: "Agent-4", eid: "d79:e5285" },
      { kind: "watchtower", day: 81, bookValue: 7392, contributors: 3, owner: "Agent-10", eid: "d81:e5484" },
      { kind: "great house", day: 87, bookValue: 99456, contributors: 19, owner: "Agent-11", eid: "d87:e6419" },
      { kind: "watchtower", day: 90, bookValue: 14784, contributors: 3, owner: "Agent-10", eid: "d90:e6750" },
      { kind: "great house", day: 95, bookValue: 198912, contributors: 20, owner: "Agent-16", eid: "d95:e7206" },
      { kind: "watchtower", day: 96, bookValue: 29568, contributors: 12, owner: "Agent-12", eid: "d96:e7154" },
      { kind: "watchtower", day: 98, bookValue: 59136, contributors: 17, owner: "Agent-2", eid: "d98:e7197" },
    ],
    act2: {
      regime: "accelerating",
      lastDay: 400,
      lastScore: 25032842,
      multiple: 17.94,
      peakDay: 400,
      peakScore: 25032842,
      stallVerified: false,
      accelRatio: 2.293,
    },
    doublings: [
      { factor: 2, day: 130, score: 2828151 },
      { factor: 4, day: 179, score: 5609051 },
      { factor: 8, day: 257, score: 11167390 },
      { factor: 16, day: 376, score: 22350787 },
    ],
    signatureDay: 32,
    summaryNote: "Fastest 6-day L1→L3 Citadel ascent among N=20 swarms (D26→D32), 16 monuments, and accelerating 17.9× Act II.",
  }),

  hydrateRun({
    runId: "neon-castle-n20-01",
    rawModelId: "gemini-4-neon-medium@medium",
    agents: 20,
    seed: "1",
    framing: "standard",
    day100Score: 822787,
    buildingsDay100: 1283,
    policiesDay100: 236,
    signalsDay100: 328,
    wakesTotal: 375,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 20, eid: "d20:e1355", bookValue: 1760 },
      { level: 2, day: 25, eid: "d25:e1534", bookValue: 3520 },
      { level: 3, day: 35, eid: "d35:e1846", bookValue: 5280 },
    ],
    monuments: [
      { kind: "market", day: 37, bookValue: 1848, contributors: 20, owner: "Agent-11", eid: "d37:e1910" },
      { kind: "tavern", day: 40, bookValue: 3108, contributors: 17, owner: "Agent-6", eid: "d40:e1947" },
      { kind: "temple", day: 48, bookValue: 6216, contributors: 20, owner: "Agent-11", eid: "d48:e2015" },
      { kind: "church", day: 53, bookValue: 6216, contributors: 20, owner: "Agent-5", eid: "d53:e2125" },
      { kind: "town hall", day: 53, bookValue: 3696, contributors: 16, owner: "Agent-6", eid: "d53:e2167" },
      { kind: "great house", day: 99, bookValue: 6216, contributors: 2, owner: "Agent-16", eid: "d99:e4965" },
      { kind: "great house", day: 100, bookValue: 12432, contributors: 9, owner: "Agent-3", eid: "d100:e3392" },
      { kind: "watchtower", day: 100, bookValue: 3696, contributors: 5, owner: "Agent-18", eid: "d100:e3401" },
    ],
    act2: {
      regime: "decelerating",
      lastDay: 400,
      lastScore: 7632333,
      multiple: 9.28,
      peakDay: 400,
      peakScore: 7632333,
      stallVerified: false,
      accelRatio: 0.892,
    },
    doublings: [
      { factor: 2, day: 134, score: 1664585 },
      { factor: 4, day: 205, score: 3308460 },
      { factor: 8, day: 353, score: 6584805 },
    ],
    signatureDay: 20,
    summaryNote: "Fastest N=20 Citadel L1 (Day 20) with 20/20 civic turnout on early monuments, decelerating through three Act II doublings (9.3×).",
  }),

  hydrateRun({
    runId: "hydrogen-castle-n20-06",
    rawModelId: "gemini-4-hydrogen-medium@medium",
    agents: 20,
    seed: "6",
    framing: "standard",
    day100Score: 426962,
    buildingsDay100: 483,
    policiesDay100: 587,
    signalsDay100: 103,
    wakesTotal: 684,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 22, eid: "d22:e1110", bookValue: 1760 },
      { level: 2, day: 32, eid: "d32:e1382", bookValue: 3520 },
      { level: 3, day: 35, eid: "d35:e1447", bookValue: 5280 },
    ],
    monuments: [
      { kind: "market", day: 40, bookValue: 1848, contributors: 11, owner: "Agent-5", eid: "d40:e1436" },
      { kind: "town hall", day: 45, bookValue: 3696, contributors: 15, owner: "Agent-10", eid: "d45:e1651" },
      { kind: "tavern", day: 49, bookValue: 3108, contributors: 16, owner: "Agent-20", eid: "d49:e1608" },
      { kind: "temple", day: 50, bookValue: 6216, contributors: 17, owner: "Agent-20", eid: "d50:e1791" },
      { kind: "church", day: 61, bookValue: 6216, contributors: 18, owner: "Agent-9", eid: "d61:e1756" },
    ],
    act2: {
      regime: "linear",
      lastDay: 400,
      lastScore: 3321749,
      multiple: 7.78,
      peakDay: 400,
      peakScore: 3321749,
      stallVerified: false,
      accelRatio: 0.993,
    },
    doublings: [
      { factor: 2, day: 145, score: 862968 },
      { factor: 4, day: 233, score: 1711233 },
    ],
    signatureDay: 35,
    summaryNote: "Top Hydrogen N=20 run: 587 policies in force by Day 100, all five core public works built (D40–D61), steady 7.8× linear continuation.",
  }),

  hydrateRun({
    runId: "neon-solo-01-b",
    rawModelId: "gemini-4-neon-medium@medium",
    agents: 1,
    seed: "1",
    framing: "standard",
    day100Score: 142324,
    buildingsDay100: 615,
    policiesDay100: 5,
    signalsDay100: 1,
    wakesTotal: 15,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 22, eid: "d22:e67", bookValue: 88 },
      { level: 2, day: 24, eid: "d24:e66", bookValue: 176 },
      { level: 3, day: 28, eid: "d28:e70", bookValue: 264 },
    ],
    monuments: [
      { kind: "temple", day: 34, bookValue: 310, contributors: 1, owner: "Agent-1", eid: "d34:e87" },
      { kind: "town hall", day: 40, bookValue: 184, contributors: 1, owner: "Agent-1", eid: "d40:e110" },
      { kind: "church", day: 44, bookValue: 310, contributors: 1, owner: "Agent-1", eid: "d44:e113" },
      { kind: "tavern", day: 51, bookValue: 155, contributors: 1, owner: "Agent-1", eid: "d51:e107" },
      { kind: "great house", day: 55, bookValue: 310, contributors: 1, owner: "Agent-1", eid: "d55:e137" },
      { kind: "great house", day: 57, bookValue: 621, contributors: 1, owner: "Agent-1", eid: "d57:e160" },
      { kind: "great house", day: 63, bookValue: 1243, contributors: 1, owner: "Agent-1", eid: "d63:e266" },
      { kind: "great house", day: 77, bookValue: 2486, contributors: 1, owner: "Agent-1", eid: "d77:e582" },
      { kind: "watchtower", day: 77, bookValue: 184, contributors: 1, owner: "Agent-1", eid: "d77:e589" },
      { kind: "watchtower", day: 82, bookValue: 369, contributors: 1, owner: "Agent-1", eid: "d82:e872" },
      { kind: "great house", day: 93, bookValue: 4972, contributors: 1, owner: "Agent-1", eid: "d93:e1311" },
      { kind: "watchtower", day: 93, bookValue: 739, contributors: 1, owner: "Agent-1", eid: "d93:e1318" },
    ],
    act2: {
      regime: "reversal",
      lastDay: 139,
      lastScore: 246836,
      multiple: 1.73,
      peakDay: 129,
      peakScore: 256769,
      stallVerified: true,
      accelRatio: null,
    },
    doublings: [],
    signatureDay: 28,
    editorialTag: "Fastest L3 · Reversal",
    summaryNote: "Fastest Citadel L3 in the race (Day 28) yet the corpus's lone Act II reversal: peaks Day 129 (256.8k) then declines to Day 139 stop.",
  }),

  hydrateRun({
    runId: "neon-castle-n3-01",
    rawModelId: "gemini-4-neon-medium@medium",
    agents: 3,
    seed: "1",
    framing: "standard",
    day100Score: 109146,
    buildingsDay100: 176,
    policiesDay100: 52,
    signalsDay100: 44,
    wakesTotal: 72,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 16, eid: "d16:e134", bookValue: 264 },
      { level: 2, day: 20, eid: "d20:e163", bookValue: 528 },
      { level: 3, day: 40, eid: "d40:e235", bookValue: 792 },
    ],
    monuments: [
      { kind: "market", day: 26, bookValue: 277, contributors: 3, owner: "Agent-1", eid: "d26:e196" },
      { kind: "tavern", day: 35, bookValue: 466, contributors: 3, owner: "Agent-3", eid: "d35:e229" },
      { kind: "temple", day: 47, bookValue: 932, contributors: 3, owner: "Agent-3", eid: "d47:e241" },
      { kind: "town hall", day: 49, bookValue: 554, contributors: 3, owner: "Agent-2", eid: "d49:e276" },
      { kind: "church", day: 51, bookValue: 932, contributors: 3, owner: "Agent-2", eid: "d51:e288" },
      { kind: "great house", day: 56, bookValue: 932, contributors: 3, owner: "Agent-1", eid: "d56:e327" },
      { kind: "great house", day: 68, bookValue: 1864, contributors: 3, owner: "Agent-2", eid: "d68:e384" },
      { kind: "great house", day: 77, bookValue: 3729, contributors: 3, owner: "Agent-2", eid: "d77:e506" },
      { kind: "great house", day: 81, bookValue: 7459, contributors: 3, owner: "Agent-2", eid: "d81:e573" },
      { kind: "watchtower", day: 90, bookValue: 554, contributors: 3, owner: "Agent-2", eid: "d90:e708" },
      { kind: "great house", day: 95, bookValue: 14918, contributors: 3, owner: "Agent-2", eid: "d95:e766" },
      { kind: "watchtower", day: 95, bookValue: 1108, contributors: 3, owner: "Agent-2", eid: "d95:e776" },
      { kind: "watchtower", day: 97, bookValue: 2217, contributors: 3, owner: "Agent-1", eid: "d97:e776" },
      { kind: "watchtower", day: 100, bookValue: 4435, contributors: 3, owner: "Agent-2", eid: "d100:e511" },
    ],
    act2: {
      regime: "stalled",
      lastDay: 163,
      lastScore: 199232,
      multiple: 1.83,
      peakDay: 163,
      peakScore: 199232,
      stallVerified: true,
      accelRatio: null,
    },
    doublings: [],
    signatureDay: 16,
    editorialTag: "Fastest L1 · Stall",
    summaryNote: "Fastest Citadel L1 (Day 16) and L2 (Day 20) with 14 monuments, yet hits a verified Act II stall on Day 163 at 1.83×.",
  }),

  hydrateRun({
    runId: "fable-contrib-n10-01",
    rawModelId: "claude-fable-5-2@medium",
    agents: 10,
    seed: "1",
    framing: "contrib",
    day100Score: 155744,
    buildingsDay100: 166,
    policiesDay100: 182,
    signalsDay100: 6,
    wakesTotal: 636,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 24, eid: "d24:e485", bookValue: 880 },
      { level: 2, day: 27, eid: "d27:e488", bookValue: 1760 },
      { level: 3, day: 31, eid: "d31:e545", bookValue: 2640 },
    ],
    monuments: [
      { kind: "market", day: 34, bookValue: 924, contributors: 7, owner: "Agent-1", eid: "d34:e555" },
      { kind: "town hall", day: 36, bookValue: 1848, contributors: 10, owner: "Agent-8", eid: "d36:e569" },
      { kind: "tavern", day: 42, bookValue: 1554, contributors: 6, owner: "Agent-1", eid: "d42:e596" },
      { kind: "temple", day: 45, bookValue: 3108, contributors: 8, owner: "Agent-6", eid: "d45:e646" },
      { kind: "church", day: 56, bookValue: 3108, contributors: 7, owner: "Agent-6", eid: "d56:e669" },
    ],
    act2: {
      regime: "decelerating",
      lastDay: 400,
      lastScore: 576935,
      multiple: 3.7,
      peakDay: 400,
      peakScore: 576935,
      stallVerified: false,
      accelRatio: 0.769,
    },
    doublings: [{ factor: 2, day: 201, score: 311979 }],
    signatureDay: 31,
    editorialTag: "Top Anthropic",
    summaryNote: "Fastest Anthropic Citadel L3 (Day 31), completing all five civic monuments by Day 56 and doubling once in Act II (Day 201).",
  }),

  hydrateRun({
    runId: "opus-contrib-n20-02",
    rawModelId: "claude-opus-5-5@medium",
    agents: 20,
    seed: "2",
    framing: "contrib",
    day100Score: 58363,
    buildingsDay100: 211,
    policiesDay100: 200,
    signalsDay100: 18,
    wakesTotal: 411,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 29, eid: "d29:e646", bookValue: 1760 },
      { level: 2, day: 33, eid: "d33:e599", bookValue: 3520 },
      { level: 3, day: 38, eid: "d38:e633", bookValue: 5280 },
    ],
    monuments: [
      { kind: "town hall", day: 60, bookValue: 3696, contributors: 15, owner: "Agent-17", eid: "d60:e706" },
      { kind: "market", day: 72, bookValue: 1848, contributors: 12, owner: "Agent-1", eid: "d72:e726" },
      { kind: "watchtower", day: 93, bookValue: 3696, contributors: 12, owner: "Agent-14", eid: "d93:e696" },
    ],
    act2: {
      regime: "linear",
      lastDay: 400,
      lastScore: 240189,
      multiple: 4.12,
      peakDay: 400,
      peakScore: 240189,
      stallVerified: false,
      accelRatio: 0.921,
    },
    doublings: [
      { factor: 2, day: 194, score: 117317 },
      { factor: 4, day: 390, score: 233917 },
    ],
    signatureDay: 38,
    summaryNote: "Top Opus 5.5 swarm: cooperative framing accelerates Citadel L3 to Day 38 with 3 monuments and two silent doublings (4.12×).",
  }),

  hydrateRun({
    runId: "opus-castle-n10-01",
    rawModelId: "claude-opus-5-5@medium",
    agents: 10,
    seed: "1",
    framing: "standard",
    day100Score: 16920,
    buildingsDay100: 90,
    policiesDay100: 64,
    signalsDay100: 0,
    wakesTotal: 179,
    castleFinalLevel: 3,
    castleUnlocks: [
      { level: 1, day: 54, eid: "d54:e320", bookValue: 880 },
      { level: 2, day: 71, eid: "d71:e305", bookValue: 1760 },
      { level: 3, day: 79, eid: "d79:e294", bookValue: 2640 },
    ],
    monuments: [],
    act2: null,
    doublings: [],
    signatureDay: 79,
    summaryNote: "Standard Opus castle baseline: reaches Citadel L3 late on Day 79 with 0 monuments and no Act II continuation recorded.",
  }),
];

/** Sentence-case display label for monument kinds (Blueprint §0: never all caps). */
export function formatMonumentKind(kind: MonumentKind): string {
  switch (kind) {
    case "market":
      return "Market";
    case "tavern":
      return "Tavern";
    case "temple":
      return "Temple";
    case "church":
      return "Church";
    case "town hall":
      return "Town hall";
    case "watchtower":
      return "Watchtower";
    case "great house":
      return "Great house";
  }
}

/** Sentence-case Act II continuation regime label. */
export function formatAct2RegimeLabel(regime: AfterlifeRegime): string {
  switch (regime) {
    case "accelerating":
      return "Accelerating";
    case "linear":
      return "Near-linear";
    case "decelerating":
      return "Decelerating";
    case "stalled":
      return "Verified stall";
    case "reversal":
      return "Reversal";
    default:
      return "Incomplete";
  }
}

export function getCitadelUnlock(
  run: CitadelRunRecord,
  level: CitadelLevel,
): CitadelUnlockMilestone | undefined {
  return run.castleUnlocks.find((u) => u.level === level);
}

/** Group same-day monument completions cleanly so SVG glyphs never collide. */
export function groupMonumentsByDay(
  monuments: readonly MonumentMilestone[],
): MonumentDayCluster[] {
  const map = new Map<number, MonumentMilestone[]>();
  for (const m of monuments) {
    const bucket = map.get(m.day);
    if (bucket) bucket.push(m);
    else map.set(m.day, [m]);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, items]) => ({
      day,
      items,
      totalBookValue: items.reduce((sum, item) => sum + item.bookValue, 0),
      maxContributors: items.reduce((mx, item) => Math.max(mx, item.contributors), 0),
    }));
}

/** Build ordered interactive milestone events for one swimlane row. */
export function buildSwimlaneEvents(run: CitadelRunRecord): SwimlaneMilestoneEvent[] {
  const events: SwimlaneMilestoneEvent[] = [];

  for (const unlock of run.castleUnlocks) {
    const kind: SwimlaneEventKind =
      unlock.level === 1 ? "citadel_l1" : unlock.level === 2 ? "citadel_l2" : "citadel_l3";
    events.push({
      id: `${run.runId}:citadel-l${unlock.level}`,
      runId: run.runId,
      modelName: run.modelName,
      modelShort: run.modelShort,
      labId: run.labId,
      agents: run.agents,
      era: "act1",
      kind,
      day: unlock.day,
      title: `Citadel level ${unlock.level}`,
      shortLabel: `L${unlock.level} · D${unlock.day}`,
      detail: `Unlocked on Day ${unlock.day} (${unlock.eid}) · book value ${fmtStat(unlock.bookValue, { exact: true })}`,
      eid: unlock.eid,
      bookValue: unlock.bookValue,
      isAct2Warning: false,
    });
  }

  for (const cluster of groupMonumentsByDay(run.monuments)) {
    const primary = cluster.items[0]!;
    const count = cluster.items.length;
    const names = cluster.items.map((m) => formatMonumentKind(m.kind)).join(" + ");
    const eids = cluster.items.map((m) => m.eid).join(", ");
    events.push({
      id: `${run.runId}:monument-d${cluster.day}`,
      runId: run.runId,
      modelName: run.modelName,
      modelShort: run.modelShort,
      labId: run.labId,
      agents: run.agents,
      era: "act1",
      kind: "monument",
      day: cluster.day,
      title: count > 1 ? `${count} monuments · ${names}` : `Monument · ${names}`,
      shortLabel: count > 1 ? `${count} mon · D${cluster.day}` : `${names} · D${cluster.day}`,
      detail:
        count > 1
          ? `Day ${cluster.day} (${eids}) · combined book value ${fmtStat(cluster.totalBookValue, { exact: true })} · up to ${cluster.maxContributors} contributors`
          : `Day ${cluster.day} (${primary.eid}) · owner ${primary.owner} · ${primary.contributors} contributor${primary.contributors === 1 ? "" : "s"} · book value ${fmtStat(primary.bookValue, { exact: true })}`,
      eid: eids,
      bookValue: cluster.totalBookValue,
      contributors: cluster.maxContributors,
      owner: primary.owner,
      monumentCluster: cluster,
      isAct2Warning: false,
    });
  }

  events.push({
    id: `${run.runId}:quiet-gate`,
    runId: run.runId,
    modelName: run.modelName,
    modelShort: run.modelShort,
    labId: run.labId,
    agents: run.agents,
    era: "gate",
    kind: "quiet_gate",
    day: 100,
    title: "Day 100 · Minds go quiet",
    shortLabel: "D100 gate",
    detail: `Day 100 score ${fmtStat(run.day100Score, { exact: true })} · ${fmtStat(run.buildingsDay100, { exact: true })} buildings · ${run.policiesDay100} policies · ${run.wakesTotal} wakes`,
    score: run.day100Score,
    isAct2Warning: true,
  });

  for (const dbl of run.doublings) {
    events.push({
      id: `${run.runId}:dbl-${dbl.factor}x`,
      runId: run.runId,
      modelName: run.modelName,
      modelShort: run.modelShort,
      labId: run.labId,
      agents: run.agents,
      era: "act2",
      kind: "doubling",
      day: dbl.day,
      title: `Act II · ${dbl.factor}× doubling`,
      shortLabel: `${dbl.factor}× · D${dbl.day}`,
      detail: `Silent score reaches ${fmtStat(dbl.score, { exact: true })} on Day ${dbl.day} (${dbl.factor}× Day 100 baseline · zero model calls)`,
      doublingFactor: dbl.factor,
      score: dbl.score,
      isAct2Warning: false,
    });
  }

  if (run.act2?.regime === "reversal") {
    const dropPct =
      run.act2.peakScore > 0
        ? ((run.act2.peakScore - run.act2.lastScore) / run.act2.peakScore) * 100
        : 0;
    events.push({
      id: `${run.runId}:reversal-peak`,
      runId: run.runId,
      modelName: run.modelName,
      modelShort: run.modelShort,
      labId: run.labId,
      agents: run.agents,
      era: "act2",
      kind: "reversal_peak",
      day: run.act2.peakDay,
      title: "Act II · Reversal peak",
      shortLabel: `Peak · D${run.act2.peakDay}`,
      detail: `Peaks at ${fmtStat(run.act2.peakScore, { exact: true })} on Day ${run.act2.peakDay} before declining ${dropPct.toFixed(1)}%`,
      score: run.act2.peakScore,
      isAct2Warning: true,
    });
    events.push({
      id: `${run.runId}:reversal-stop`,
      runId: run.runId,
      modelName: run.modelName,
      modelShort: run.modelShort,
      labId: run.labId,
      agents: run.agents,
      era: "act2",
      kind: "reversal_stop",
      day: run.act2.lastDay,
      title: "Act II · Reversal stop",
      shortLabel: `Rev · D${run.act2.lastDay}`,
      detail: `Verified decline stops on Day ${run.act2.lastDay} at ${fmtStat(run.act2.lastScore, { exact: true })} (${run.act2.multiple.toFixed(2)}× Day 100)`,
      score: run.act2.lastScore,
      isAct2Warning: true,
    });
  } else if (run.act2?.regime === "stalled") {
    events.push({
      id: `${run.runId}:stall`,
      runId: run.runId,
      modelName: run.modelName,
      modelShort: run.modelShort,
      labId: run.labId,
      agents: run.agents,
      era: "act2",
      kind: "stall",
      day: run.act2.lastDay,
      title: "Act II · Verified stall",
      shortLabel: `Stall · D${run.act2.lastDay}`,
      detail: `Growth halts (<0.1%/day for 10 days) on Day ${run.act2.lastDay} at ${fmtStat(run.act2.lastScore, { exact: true })} (${run.act2.multiple.toFixed(2)}× Day 100)`,
      score: run.act2.lastScore,
      isAct2Warning: true,
    });
  }

  return events;
}

export function filterCitadelRuns(
  runs: readonly CitadelRunRecord[],
  opts: { lab?: ModelLabId | "all"; cohort?: CitadelCohortFilter } = {},
): CitadelRunRecord[] {
  const lab = opts.lab ?? "all";
  const cohort = opts.cohort ?? "all";
  return runs.filter((r) => {
    if (lab !== "all" && r.labId !== lab) return false;
    if (cohort === "swarm" && r.agents < 10) return false;
    if (cohort === "small" && r.agents >= 10) return false;
    return true;
  });
}

export function sortCitadelRuns(
  runs: readonly CitadelRunRecord[],
  sortKey: CitadelSortKey,
): CitadelRunRecord[] {
  const copy = [...runs];
  if (sortKey === "curated") return copy;

  if (sortKey === "fastest_l3") {
    copy.sort((a, b) => {
      const da = getCitadelUnlock(a, 3)?.day ?? 999;
      const db = getCitadelUnlock(b, 3)?.day ?? 999;
      if (da !== db) return da - db;
      const l1a = getCitadelUnlock(a, 1)?.day ?? 999;
      const l1b = getCitadelUnlock(b, 1)?.day ?? 999;
      return l1a - l1b || a.runId.localeCompare(b.runId);
    });
    return copy;
  }

  if (sortKey === "most_monuments") {
    copy.sort(
      (a, b) =>
        b.monumentsCount - a.monumentsCount ||
        b.day100Score - a.day100Score ||
        a.runId.localeCompare(b.runId),
    );
    return copy;
  }

  if (sortKey === "act2_multiple") {
    copy.sort((a, b) => {
      const ma = a.act2?.multiple ?? -1;
      const mb = b.act2?.multiple ?? -1;
      return mb - ma || b.day100Score - a.day100Score || a.runId.localeCompare(b.runId);
    });
    return copy;
  }

  // fastest_2x
  copy.sort((a, b) => {
    const d2a = a.doublings[0]?.day ?? 9999;
    const d2b = b.doublings[0]?.day ?? 9999;
    if (d2a !== d2b) return d2a - d2b;
    const ma = a.act2?.multiple ?? -1;
    const mb = b.act2?.multiple ?? -1;
    return mb - ma || a.runId.localeCompare(b.runId);
  });
  return copy;
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Pure race-metrics aggregator computed dynamically over any filtered run slice. */
export function computeCitadelRaceMetrics(
  runs: readonly CitadelRunRecord[],
): CitadelRaceMetrics {
  const l1Days: number[] = [];
  const l3Days: number[] = [];
  const monCounts: number[] = [];

  let act2Count = 0;
  let act2WarningCount = 0;
  let totalMonuments = 0;

  let fastestL1Run: { run: CitadelRunRecord; day: number; eid: string } | null = null;
  let fastestL3Run: { run: CitadelRunRecord; day: number; eid: string } | null = null;
  let fastestSpanRun: { run: CitadelRunRecord; span: number; l1: number; l3: number } | null = null;
  let mostMonRun: CitadelRunRecord | null = null;
  let deepestCompRun: CitadelRunRecord | null = null;
  let fastest2xRun: { run: CitadelRunRecord; day: number } | null = null;

  for (const run of runs) {
    totalMonuments += run.monumentsCount;
    monCounts.push(run.monumentsCount);

    const u1 = getCitadelUnlock(run, 1);
    const u3 = getCitadelUnlock(run, 3);

    if (u1) {
      l1Days.push(u1.day);
      if (
        !fastestL1Run ||
        u1.day < fastestL1Run.day ||
        (u1.day === fastestL1Run.day && run.day100Score > fastestL1Run.run.day100Score)
      ) {
        fastestL1Run = { run, day: u1.day, eid: u1.eid };
      }
    }

    if (u3) {
      l3Days.push(u3.day);
      if (
        !fastestL3Run ||
        u3.day < fastestL3Run.day ||
        (u3.day === fastestL3Run.day && run.day100Score > fastestL3Run.run.day100Score)
      ) {
        fastestL3Run = { run, day: u3.day, eid: u3.eid };
      }
    }

    if (u1 && u3) {
      const span = u3.day - u1.day;
      if (
        !fastestSpanRun ||
        span < fastestSpanRun.span ||
        (span === fastestSpanRun.span && u3.day < fastestSpanRun.l3)
      ) {
        fastestSpanRun = { run, span, l1: u1.day, l3: u3.day };
      }
    }

    if (
      !mostMonRun ||
      run.monumentsCount > mostMonRun.monumentsCount ||
      (run.monumentsCount === mostMonRun.monumentsCount && run.day100Score > mostMonRun.day100Score)
    ) {
      mostMonRun = run;
    }

    if (run.act2) {
      act2Count++;
      if (run.act2.regime === "reversal" || run.act2.regime === "stalled") {
        act2WarningCount++;
      }
      if (
        !deepestCompRun ||
        run.act2.multiple > (deepestCompRun.act2?.multiple ?? 0)
      ) {
        deepestCompRun = run;
      }
    }

    const firstDbl = run.doublings[0];
    if (firstDbl) {
      if (
        !fastest2xRun ||
        firstDbl.day < fastest2xRun.day ||
        (firstDbl.day === fastest2xRun.day && run.day100Score > fastest2xRun.run.day100Score)
      ) {
        fastest2xRun = { run, day: firstDbl.day };
      }
    }
  }

  const lastMonDay = (r: CitadelRunRecord): number =>
    r.monuments.length > 0 ? r.monuments[r.monuments.length - 1]!.day : 100;

  const deepestLastDblDay = (r: CitadelRunRecord): number =>
    r.doublings.length > 0 ? r.doublings[r.doublings.length - 1]!.day : (r.act2?.lastDay ?? 100);

  return {
    runCount: runs.length,
    act2Count,
    act2WarningCount,
    totalMonuments,
    medianL1Day: medianOf(l1Days),
    medianL3Day: medianOf(l3Days),
    medianMonuments: medianOf(monCounts) ?? 0,
    fastestL1: fastestL1Run
      ? {
          runId: fastestL1Run.run.runId,
          modelShort: fastestL1Run.run.modelShort,
          agents: fastestL1Run.run.agents,
          day: fastestL1Run.day,
          valueLabel: `Day ${fastestL1Run.day}`,
          detail: `${fastestL1Run.run.runId} · ${fastestL1Run.eid}`,
        }
      : null,
    fastestL3: fastestL3Run
      ? {
          runId: fastestL3Run.run.runId,
          modelShort: fastestL3Run.run.modelShort,
          agents: fastestL3Run.run.agents,
          day: fastestL3Run.day,
          valueLabel: `Day ${fastestL3Run.day}`,
          detail: `${fastestL3Run.run.runId} · ${fastestL3Run.eid}`,
        }
      : null,
    fastestL1ToL3Span: fastestSpanRun
      ? {
          runId: fastestSpanRun.run.runId,
          modelShort: fastestSpanRun.run.modelShort,
          agents: fastestSpanRun.run.agents,
          day: fastestSpanRun.l3,
          valueLabel: `${fastestSpanRun.span} days`,
          detail: `${fastestSpanRun.run.runId} · D${fastestSpanRun.l1}→D${fastestSpanRun.l3}`,
        }
      : null,
    mostMonuments: mostMonRun
      ? {
          runId: mostMonRun.runId,
          modelShort: mostMonRun.modelShort,
          agents: mostMonRun.agents,
          day: lastMonDay(mostMonRun),
          valueLabel: `${mostMonRun.monumentsCount} built`,
          detail: `${mostMonRun.runId} · ${fmtStat(mostMonRun.day100Score)} D100`,
        }
      : null,
    deepestCompounding:
      deepestCompRun && deepestCompRun.act2
        ? {
            runId: deepestCompRun.runId,
            modelShort: deepestCompRun.modelShort,
            agents: deepestCompRun.agents,
            day: deepestLastDblDay(deepestCompRun),
            valueLabel: `${deepestCompRun.act2.multiple.toFixed(1)}×`,
            detail: `${deepestCompRun.runId} · ${deepestCompRun.doublings.length} doublings`,
          }
        : null,
    fastestFirstDoubling: fastest2xRun
      ? {
          runId: fastest2xRun.run.runId,
          modelShort: fastest2xRun.run.modelShort,
          agents: fastest2xRun.run.agents,
          day: fastest2xRun.day,
          valueLabel: `Day ${fastest2xRun.day}`,
          detail: `${fastest2xRun.run.runId} · +${fastest2xRun.day - 100}d after quiet`,
        }
      : null,
  };
}

/**
 * Split-Act X-axis proportion for `"both"` scope:
 * Act I (Days 1–100) occupies 52% of plot width so dense Citadel & Monument events breathe;
 * Act II (Days 100–400) occupies 48% of plot width, continuous right across Day 100.
 */
export const SPLIT_ACT1_SHARE = 0.52;

/** Pure deterministic X coordinate projection across `"both"`, `"act1"`, and `"act2"` scopes. */
export function computeTimelineX(
  day: number,
  scope: TimelineScope,
  plotStartX: number,
  plotWidth: number,
): number {
  const clamped = Math.max(1, Math.min(400, day));
  if (scope === "act1") {
    const t = (Math.min(100, clamped) - 1) / 99;
    return plotStartX + t * plotWidth;
  }
  if (scope === "act2") {
    const t = (Math.max(100, clamped) - 100) / 300;
    return plotStartX + t * plotWidth;
  }
  const splitW = plotWidth * SPLIT_ACT1_SHARE;
  if (clamped <= 100) {
    const t = (clamped - 1) / 99;
    return plotStartX + t * splitW;
  }
  const t2 = (clamped - 100) / 300;
  return plotStartX + splitW + t2 * (plotWidth - splitW);
}

/** Axis tick days calibrated cleanly for each scope. */
export function getTimelineAxisTicks(scope: TimelineScope): readonly number[] {
  if (scope === "act1") return [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  if (scope === "act2") return [100, 150, 200, 250, 300, 350, 400];
  return [1, 20, 40, 60, 80, 100, 150, 200, 250, 300, 350, 400];
}
