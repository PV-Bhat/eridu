/**
 * Project ERiDU — Agent Deck Sort, Filter, Behavioral Archetype Classifier
 * & Multi-Agent Stat Delta Matrix (`cards/deck-filters/deck-sort-filter.ts`)
 *
 * Pure, deterministic TypeScript module operating over `AgentCardModel` /
 * `ResearchDayFrame` / `AgentDistrictData` snapshots with zero DOM or side effects.
 */

import { getAgentColorIdentity, type AgentColorIdentity } from "../../agent-palette";
import { GOOD_LABELS, GOOD_ORDER, type AgentCardState, type GoodId } from "../../assets/icons";
import type {
  AgentBoardPost,
  AgentChatMessage,
  AgentDistrictData,
  CartTrip,
  PolicyRecord,
  ResearchDayFrame,
  SignalEdge,
} from "../../types";
import {
  computeCanonicalAutomation,
  deriveCanonicalCitizenRole,
  type CanonicalAutomationStats,
} from "../../ui/citizen-metrics";
import { compactNumber, quantity, type Card } from "../card-model";

// ---------------------------------------------------------------------------
// Behavioral Archetype Taxonomy (6 Canonical Archetypes)
// ---------------------------------------------------------------------------

export type BehavioralArchetypeId =
  | "silent_automator"
  | "timber_baron"
  | "harbor_merchant"
  | "broadcast_coordinator"
  | "citadel_architect"
  | "balanced_steward";

export type BehavioralArchetypeLabel =
  | "Silent Automator"
  | "Timber Baron"
  | "Harbor Merchant"
  | "Broadcast Coordinator"
  | "Citadel Architect"
  | "Balanced Steward";

export interface BehavioralArchetypeMeta {
  id: BehavioralArchetypeId;
  label: BehavioralArchetypeLabel;
  summary: string;
  /** Semantic CSS custom property token from `ui/tokens.css` (Dawn-compliant). */
  accentVar: string;
  /** Crisp 16x16 monochrome SVG path (`stroke-width: 1.5`) for archetype stamps. */
  glyphPath: string;
}

export const BEHAVIORAL_ARCHETYPE_ORDER: readonly BehavioralArchetypeId[] = [
  "silent_automator",
  "timber_baron",
  "harbor_merchant",
  "broadcast_coordinator",
  "citadel_architect",
  "balanced_steward",
] as const;

export const BEHAVIORAL_ARCHETYPES: Readonly<Record<BehavioralArchetypeId, BehavioralArchetypeMeta>> = {
  silent_automator: {
    id: "silent_automator",
    label: "Silent Automator",
    summary: "Sleeps while compiled policies keep production and logistics running.",
    accentVar: "--lapis",
    glyphPath: "M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M4 4l1.1 1.1M10.9 10.9 12 12M12 4l-1.1 1.1M5.1 10.9 4 12M8 5.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z",
  },
  timber_baron: {
    id: "timber_baron",
    label: "Timber Baron",
    summary: "Concentrates woodlots, joineries, and timber-to-furniture stock.",
    accentVar: "--c-fired",
    glyphPath: "M8 2 3.5 7.5h3L4.2 11.5h7.6L9.5 7.5h3L8 2ZM8 11.5V14.5M5.8 14.5h4.4",
  },
  harbor_merchant: {
    id: "harbor_merchant",
    label: "Harbor Merchant",
    summary: "Drives maritime trader sales, surplus listings, and coin liquidity.",
    accentVar: "--c-goods",
    glyphPath: "M8 2.2v9.6M5.2 5.4h5.6M3.2 9.4a4.8 4.8 0 0 0 9.6 0M6.4 3.4a1.6 1.6 0 1 1 3.2 0",
  },
  broadcast_coordinator: {
    id: "broadcast_coordinator",
    label: "Broadcast Coordinator",
    summary: "Coordinates neighbors through broadcasts, board posts, and shared signals.",
    accentVar: "--c-signal",
    glyphPath: "M8 9.2a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6ZM5.2 10.6a3.9 3.9 0 0 1 0-5.4M10.8 5.2a3.9 3.9 0 0 1 0 5.4M3.1 12.5a6.6 6.6 0 0 1 0-9.2M12.9 3.3a6.6 6.6 0 0 1 0 9.2",
  },
  citadel_architect: {
    id: "citadel_architect",
    label: "Citadel Architect",
    summary: "Supplies the Citadel and builds guild halls, great houses, and civic tiers.",
    accentVar: "--dawn-ink",
    glyphPath: "M3 14h10M4.2 14V7.2h7.6V14M4.2 7.2V4.2h2v1.6h1.6V3h.4v2.8h1.6V4.2h2v3M6.8 14v-3.2h2.4V14",
  },
  balanced_steward: {
    id: "balanced_steward",
    label: "Balanced Steward",
    summary: "Maintains a diversified household across goods, workforce, and steady upkeep.",
    accentVar: "--muted-foreground",
    glyphPath: "M8 2.4v11.2M3.2 5.2h9.6M3.2 5.2 1.8 9.4h2.8L3.2 5.2ZM12.8 5.2l-1.4 4.2h2.8l-1.4-4.2ZM5.4 13.6h5.2",
  },
};

export interface ArchetypeClassification {
  id: BehavioralArchetypeId;
  label: BehavioralArchetypeLabel;
  /** Primary confidence / strength score in `0..100`. */
  score: number;
  /** All six archetype scores (`0..100`) for transparent inspection & testing. */
  scores: Readonly<Record<BehavioralArchetypeId, number>>;
  /** Plain sentence-case reasons grounded in the agent's recorded metrics. */
  evidence: readonly string[];
}

// ---------------------------------------------------------------------------
// Agent Card Model & Snapshot Inputs
// ---------------------------------------------------------------------------

export interface GoodStockItem {
  good: GoodId;
  label: string;
  qty: number;
  share: number;
  listed: number;
  shortage: boolean;
}

export interface AgentStockProfile {
  /** Exact 10-good inventory ordered by `GOOD_ORDER` (grain..coin). */
  items: readonly GoodStockItem[];
  byGood: Readonly<Record<GoodId, GoodStockItem>>;
  totalUnits: number;
  nonCoinUnits: number;
  listedTotal: number;
  shortageCount: number;
  dominantGood: GoodId | null;
  dominantCommodity: Exclude<GoodId, "coin"> | null;
  /** Normalized HHI concentration index in `0..1` (`0` uniform across 10 goods, `1` single-good). */
  specializationIndex: number;
  /** Percentage form (`0..100`, 1 decimal) of `specializationIndex`. */
  specializationPct: number;
  /** Top 3 non-zero holdings sorted descending. */
  topGoods: readonly GoodStockItem[];
}

export interface AgentSleepHistory {
  asleepDays: number;
  observedDays: number;
}

export interface AgentBehaviorMetrics {
  wealth: number;
  wealthShare: number;
  buildings: number;
  workers: number;
  activePolicies: number;
  totalPolicies: number;
  firingsToday: number;
  refusalsToday: number;
  automationPct: number;
  /** Sleep percentage (`0..100`) over observed history, Act II (100), or single-day snapshot. */
  sleepPct: number;
  sleepPctSource: "history" | "act2" | "day_snapshot";
  tradeInflow: number;
  tradeOutflow: number;
  /** Positive = net exporter (`outflow - inflow`), negative = net importer. */
  tradeNetFlow: number;
  tradeGrossVolume: number;
  harborSalesQty: number;
  harborTripsCount: number;
  castleDeliveryQty: number;
  castleTripsCount: number;
  broadcastMessagesToday: number;
  directMessagesToday: number;
  boardReadersCount: number;
  hasUpdatedBoardPost: boolean;
  outwardSignalSubscribers: number;
  crossHousePolicyCount: number;
}

export interface AgentCardModel {
  seat: string;
  displayName: string;
  index: number;
  rank: number;
  totalAgents: number;
  day: number;
  act2: boolean;
  state: AgentCardState;
  identity: AgentColorIdentity;
  /** Original district role / specialization label in sentence case (matching Astra's `Card.archetype`). */
  industryRole: string;
  /** Behavioral archetype classification from this engine. */
  archetype: ArchetypeClassification;
  automation: CanonicalAutomationStats;
  metrics: AgentBehaviorMetrics;
  stockProfile: AgentStockProfile;
  /** Normalized ratio to richest seat (`0..1`). */
  wealthRatio: number;
  /** Normalized ratio to largest workforce (`0..1`). */
  workforceRatio: number;
  /** Original snapshot reference preserved read-only for downstream consumers. */
  agent: AgentDistrictData;
}

export interface AgentSnapshotOverrides {
  /** Optional explicit historical sleep percentage (`0..100`) or multi-day counts. */
  sleepPct?: number;
  sleepHistory?: AgentSleepHistory;
  /** Optional explicit trade metrics when building from a standalone snapshot without `carts`. */
  tradeInflow?: number;
  tradeOutflow?: number;
  harborSalesQty?: number;
  harborTripsCount?: number;
  castleDeliveryQty?: number;
  castleTripsCount?: number;
  broadcastMessagesToday?: number;
  directMessagesToday?: number;
}

export interface BuildDeckModelsOptions {
  act2?: boolean;
  /** Optional multi-day sleep history keyed by `seat`. */
  sleepHistoryBySeat?: ReadonlyMap<string, AgentSleepHistory>;
  /** Optional per-seat overrides (e.g. from pre-aggregated archives or unit tests). */
  overridesBySeat?: ReadonlyMap<string, AgentSnapshotOverrides>;
}

// ---------------------------------------------------------------------------
// Internal Pure Helpers
// ---------------------------------------------------------------------------

const SPECIALIST_THRESHOLD = 42;
const SPECIALIST_TIE_ORDER: readonly Exclude<BehavioralArchetypeId, "balanced_steward">[] = [
  "timber_baron",
  "harbor_merchant",
  "broadcast_coordinator",
  "citadel_architect",
  "silent_automator",
];

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function toSentenceCase(text: string): string {
  const clean = text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/&/g, "and")
    .trim()
    .toLowerCase();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "District steward";
}

function countActivePolicies(agent: AgentDistrictData): number {
  if (agent.policies.length > 0) {
    return agent.policies.reduce((sum, p) => sum + (p.paused ? 0 : 1), 0);
  }
  return Math.max(0, agent.policyCount ?? 0);
}

function policyCrossesOtherSeat(policy: PolicyRecord, knownSeats: ReadonlySet<string>): boolean {
  const isOther = (seat?: string): boolean =>
    Boolean(seat && seat !== policy.seat && seat !== "castle" && seat !== "harbor" && (knownSeats.size === 0 || knownSeats.has(seat)));

  return (
    policy.actions.some((a) => isOther(a.targetSeat)) ||
    policy.inwardSignals.some((s) => isOther(s.ownerSeat)) ||
    policy.outwardBroadcasts.some((b) => b.targetSeats.some(isOther))
  );
}

function countHarborSellPolicies(agent: AgentDistrictData): number {
  let count = 0;
  for (const p of agent.policies) {
    if (p.paused) continue;
    const sellsOrLists = p.actions.some(
      (a) =>
        a.targetSeat === "harbor" ||
        a.verb === "sell" ||
        a.verb === "list" ||
        /harbor|trader/i.test(a.summary),
    );
    if (sellsOrLists) count += 1;
  }
  return count;
}

function countCastleDeliverPolicies(agent: AgentDistrictData): number {
  let count = 0;
  for (const p of agent.policies) {
    if (p.paused) continue;
    const deliversCastle = p.actions.some(
      (a) =>
        a.targetSeat === "castle" ||
        a.verb === "deliver" ||
        /castle|citadel|monument/i.test(a.summary),
    );
    if (deliversCastle) count += 1;
  }
  return count;
}

function computeStockProfile(agent: AgentDistrictData): AgentStockProfile {
  const rawItems: Array<{ good: GoodId; qty: number; listed: number; shortage: boolean }> = [];
  let totalUnits = 0;
  let nonCoinUnits = 0;
  let listedTotal = 0;
  let shortageCount = 0;

  for (const good of GOOD_ORDER) {
    const qty = Math.max(0, quantity(agent, good));
    const listed = Math.max(0, agent.listedGoods?.[good] ?? 0);
    const shortage = Boolean(agent.shortageGoods?.includes(good));
    rawItems.push({ good, qty, listed, shortage });
    totalUnits += qty;
    if (good !== "coin") nonCoinUnits += qty;
    listedTotal += listed;
    if (shortage) shortageCount += 1;
  }

  let sumSq = 0;
  let dominantGood: GoodId | null = null;
  let dominantQty = 0;
  let dominantCommodity: Exclude<GoodId, "coin"> | null = null;
  let dominantCommodityQty = 0;

  const items: GoodStockItem[] = [];
  const byGood = {} as Record<GoodId, GoodStockItem>;

  for (const raw of rawItems) {
    const share = totalUnits > 0 ? raw.qty / totalUnits : 0;
    sumSq += share * share;
    if (raw.qty > dominantQty) {
      dominantQty = raw.qty;
      dominantGood = raw.good;
    }
    if (raw.good !== "coin" && raw.qty > dominantCommodityQty) {
      dominantCommodityQty = raw.qty;
      dominantCommodity = raw.good;
    }
    const item: GoodStockItem = {
      good: raw.good,
      label: GOOD_LABELS[raw.good],
      qty: raw.qty,
      share,
      listed: raw.listed,
      shortage: raw.shortage,
    };
    items.push(item);
    byGood[raw.good] = item;
  }

  // Normalized Herfindahl-Hirschman Index over N = 10 goods: (HHI - 1/N) / (1 - 1/N)
  const n = GOOD_ORDER.length;
  const specializationIndex =
    totalUnits > 0 ? clamp((sumSq - 1 / n) / (1 - 1 / n), 0, 1) : 0;

  const topGoods = [...items]
    .filter((i) => i.qty > 0)
    .sort((a, b) => b.qty - a.qty || GOOD_ORDER.indexOf(a.good) - GOOD_ORDER.indexOf(b.good))
    .slice(0, 3);

  return {
    items,
    byGood,
    totalUnits,
    nonCoinUnits,
    listedTotal,
    shortageCount,
    dominantGood,
    dominantCommodity,
    specializationIndex,
    specializationPct: round1(specializationIndex * 100),
    topGoods,
  };
}

// ---------------------------------------------------------------------------
// Multi-Day Sleep History Helper
// ---------------------------------------------------------------------------

/** Compute exact historical sleep counts across a sequence of recorded frames. */
export function computeSleepHistoryFromFrames(
  frames: readonly ResearchDayFrame[],
): Map<string, AgentSleepHistory> {
  const map = new Map<string, AgentSleepHistory>();
  for (const frame of frames) {
    for (const agent of frame.agents) {
      const cur = map.get(agent.seat) ?? { asleepDays: 0, observedDays: 0 };
      cur.observedDays += 1;
      if (!agent.awake) cur.asleepDays += 1;
      map.set(agent.seat, cur);
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Behavioral Archetype Classifier
// ---------------------------------------------------------------------------

/**
 * Pure deterministic behavioral archetype classifier.
 * Evaluates all 5 specialist behavioral profiles against recorded metrics and
 * assigns `Balanced Steward` when no specialist crosses the dominance threshold.
 */
export function classifyAgentArchetype(
  agent: AgentDistrictData,
  metrics: AgentBehaviorMetrics,
  stockProfile: AgentStockProfile,
  act2 = false,
): ArchetypeClassification {
  const roles = agent.roles ?? ({} as AgentDistrictData["roles"]);
  const totalBuildings = Math.max(1, metrics.buildings);

  // 1. Silent Automator
  const silentActive = !agent.awake || act2;
  let silentScore = 0;
  if (silentActive || metrics.sleepPct >= 60) {
    if (silentActive && (metrics.firingsToday > 0 || metrics.activePolicies >= 3)) {
      silentScore += 35;
    } else if (silentActive && metrics.activePolicies > 0) {
      silentScore += 20;
    }
    if (metrics.sleepPct >= 50) {
      silentScore += clamp(((metrics.sleepPct - 40) / 60) * 26, 0, 26);
    }
    if (metrics.automationPct >= 60) {
      silentScore += clamp(((metrics.automationPct - 50) / 50) * 24, 0, 24);
    }
    if (metrics.firingsToday >= 5 || metrics.activePolicies >= 8) {
      silentScore += 12;
    } else if (metrics.firingsToday >= 1 || metrics.activePolicies >= 4) {
      silentScore += 6;
    }
    if (metrics.broadcastMessagesToday === 0 && metrics.directMessagesToday === 0) {
      silentScore += 5;
    }
  }
  silentScore = Math.round(clamp(silentScore, 0, 100));

  // 2. Timber Baron
  const woodlot = roles.woodlot;
  const joinery = roles.joinery;
  const timberBuildings = (woodlot?.count ?? 0) + (joinery?.count ?? 0);
  const timberBuildingShare = timberBuildings / totalBuildings;
  const timberUnits = stockProfile.byGood.timber.qty + stockProfile.byGood.furniture.qty;
  const timberStockShare =
    stockProfile.nonCoinUnits > 0 ? timberUnits / stockProfile.nonCoinUnits : 0;
  const timberListed = stockProfile.byGood.timber.listed + stockProfile.byGood.furniture.listed;
  const timberHint = /timber|wood|joiner|furniture/i.test(
    `${agent.specialization ?? ""} ${agent.archetype ?? ""}`,
  );
  let timberScore = 0;
  if (timberBuildings > 0 || timberUnits > 0 || timberListed > 0) {
    timberScore += clamp(timberBuildingShare * 90, 0, 44);
    timberScore += clamp(timberStockShare * 58, 0, 30);
    if ((woodlot?.maxLevel ?? 0) >= 3 || (joinery?.maxLevel ?? 0) >= 3 || timberBuildings >= 5) {
      timberScore += 14;
    }
    if (timberListed > 0) {
      timberScore += clamp(timberListed / 20, 4, 12);
    }
    if (timberHint && (timberBuildingShare >= 0.2 || timberStockShare >= 0.25)) {
      timberScore += 12;
    }
  }
  timberScore = Math.round(clamp(timberScore, 0, 100));

  // 3. Harbor Merchant
  const harborPolicies = countHarborSellPolicies(agent);
  const coinShare =
    stockProfile.totalUnits > 0 ? stockProfile.byGood.coin.qty / stockProfile.totalUnits : 0;
  let harborScore = 0;
  if (
    metrics.harborSalesQty > 0 ||
    metrics.harborTripsCount > 0 ||
    harborPolicies > 0 ||
    stockProfile.listedTotal > 0 ||
    metrics.tradeNetFlow > 0
  ) {
    if (metrics.harborTripsCount > 0 || metrics.harborSalesQty > 0) {
      harborScore += 28 + clamp(metrics.harborSalesQty / 12, 0, 22);
    }
    if (harborPolicies > 0) {
      harborScore += clamp(harborPolicies * 11, 0, 24);
    }
    if (stockProfile.listedTotal > 0) {
      harborScore += clamp(stockProfile.listedTotal / 35, 6, 20);
    }
    if (coinShare >= 0.35 && (metrics.harborSalesQty > 0 || stockProfile.listedTotal > 0 || metrics.tradeOutflow > 0)) {
      harborScore += 12;
    }
    if (metrics.tradeNetFlow > 0) {
      harborScore += clamp(metrics.tradeNetFlow / 60, 4, 12);
    }
  }
  harborScore = Math.round(clamp(harborScore, 0, 100));

  // 4. Broadcast Coordinator
  let broadcastScore = 0;
  if (
    metrics.broadcastMessagesToday > 0 ||
    metrics.directMessagesToday > 0 ||
    metrics.outwardSignalSubscribers > 0 ||
    metrics.boardReadersCount > 0 ||
    metrics.hasUpdatedBoardPost
  ) {
    if (metrics.broadcastMessagesToday > 0) {
      broadcastScore += 26 + clamp(metrics.broadcastMessagesToday * 8, 0, 22);
    }
    if (metrics.directMessagesToday > 0) {
      broadcastScore += clamp(metrics.directMessagesToday * 4, 0, 14);
    }
    if (metrics.outwardSignalSubscribers > 0) {
      broadcastScore += clamp(metrics.outwardSignalSubscribers * 6, 0, 30);
    }
    if (metrics.hasUpdatedBoardPost) {
      broadcastScore += 8;
    }
    if (metrics.boardReadersCount > 0) {
      broadcastScore += clamp(metrics.boardReadersCount * 2.5, 0, 15);
    }
    if (metrics.crossHousePolicyCount >= 2) {
      broadcastScore += clamp(metrics.crossHousePolicyCount * 4, 0, 14);
    }
  }
  broadcastScore = Math.round(clamp(broadcastScore, 0, 100));

  // 5. Citadel Architect
  const guildHalls = Math.max(agent.guildHallCount ?? 0, roles["guild hall"]?.count ?? 0);
  const greatHouses = roles["great house"]?.count ?? 0;
  const maxGuildLevel = roles["guild hall"]?.maxLevel ?? 0;
  const maxHouseLevel = Math.max(
    agent.maxHouseLevel ?? 0,
    roles.house?.maxLevel ?? 0,
    roles["great house"]?.maxLevel ?? 0,
  );
  const castlePolicies = countCastleDeliverPolicies(agent);
  const hasMonumentalHome =
    agent.homeBuildingKind === "citadel" ||
    agent.homeBuildingKind === "ziggurat" ||
    agent.homeBuildingKind === "mega";
  const masonryShare =
    ((roles["clay pit"]?.count ?? 0) + (roles.kiln?.count ?? 0)) / totalBuildings;

  let citadelScore = 0;
  if (
    metrics.castleDeliveryQty > 0 ||
    metrics.castleTripsCount > 0 ||
    castlePolicies > 0 ||
    guildHalls > 0 ||
    greatHouses > 0 ||
    maxHouseLevel >= 4 ||
    hasMonumentalHome
  ) {
    if (metrics.castleTripsCount > 0 || metrics.castleDeliveryQty > 0) {
      citadelScore += 22 + clamp(metrics.castleDeliveryQty / 15, 0, 18);
    } else if (castlePolicies > 0) {
      citadelScore += clamp(castlePolicies * 10, 0, 20);
    }
    if (guildHalls > 0) {
      citadelScore += clamp(guildHalls * 11, 0, 24);
    }
    if (greatHouses > 0) {
      citadelScore += clamp(greatHouses * 9, 0, 18);
    }
    if (maxHouseLevel >= 4 || maxGuildLevel >= 3 || hasMonumentalHome) {
      citadelScore += 18;
    }
    if (metrics.buildings >= 50 || masonryShare >= 0.35) {
      citadelScore += 10;
    }
  }
  citadelScore = Math.round(clamp(citadelScore, 0, 100));

  // 6. Balanced Steward baseline score (rewards diversified multi-chain holdings)
  const activeNonCoinGoods = stockProfile.items.filter((i) => i.good !== "coin" && i.qty > 0).length;
  const balancedScore = Math.round(
    clamp(
      34 + (1 - stockProfile.specializationIndex) * 28 + Math.min(20, activeNonCoinGoods * 3.5),
      20,
      85,
    ),
  );

  const scores: Record<BehavioralArchetypeId, number> = {
    silent_automator: silentScore,
    timber_baron: timberScore,
    harbor_merchant: harborScore,
    broadcast_coordinator: broadcastScore,
    citadel_architect: citadelScore,
    balanced_steward: balancedScore,
  };

  // Pick winning specialist if it clears the dominance threshold
  let winner: BehavioralArchetypeId = "balanced_steward";
  let bestSpecialistScore = -1;
  for (const id of SPECIALIST_TIE_ORDER) {
    const sc = scores[id];
    if (sc > bestSpecialistScore) {
      bestSpecialistScore = sc;
      if (sc >= SPECIALIST_THRESHOLD) {
        winner = id;
      }
    }
  }

  const evidence = buildArchetypeEvidence(winner, agent, metrics, stockProfile, {
    timberBuildings,
    timberBuildingShare,
    timberStockShare,
    guildHalls,
    greatHouses,
    maxHouseLevel,
    harborPolicies,
  });

  return {
    id: winner,
    label: BEHAVIORAL_ARCHETYPES[winner].label,
    score: scores[winner],
    scores,
    evidence,
  };
}

function buildArchetypeEvidence(
  id: BehavioralArchetypeId,
  agent: AgentDistrictData,
  metrics: AgentBehaviorMetrics,
  stockProfile: AgentStockProfile,
  extra: {
    timberBuildings: number;
    timberBuildingShare: number;
    timberStockShare: number;
    guildHalls: number;
    greatHouses: number;
    maxHouseLevel: number;
    harborPolicies: number;
  },
): string[] {
  const out: string[] = [];
  switch (id) {
    case "silent_automator":
      out.push(`${Math.round(metrics.sleepPct)}% sleep rate · ${metrics.automationPct}% automated`);
      out.push(`${metrics.firingsToday} policy firings across ${metrics.activePolicies} active rules`);
      break;
    case "timber_baron":
      out.push(
        `${extra.timberBuildings} woodlot and joinery sites (${Math.round(extra.timberBuildingShare * 100)}% of district)`,
      );
      out.push(
        `${compactNumber(stockProfile.byGood.timber.qty)} timber · ${compactNumber(stockProfile.byGood.furniture.qty)} furniture (${Math.round(extra.timberStockShare * 100)}% of goods)`,
      );
      break;
    case "harbor_merchant":
      if (metrics.harborSalesQty > 0) {
        out.push(`${compactNumber(metrics.harborSalesQty)} sold to harbor across ${metrics.harborTripsCount} trips`);
      } else if (extra.harborPolicies > 0) {
        out.push(`${extra.harborPolicies} active harbor sale and listing rules`);
      }
      if (stockProfile.listedTotal > 0) {
        out.push(`${compactNumber(stockProfile.listedTotal)} units listed as surplus`);
      }
      out.push(`${compactNumber(stockProfile.byGood.coin.qty)} coin on hand`);
      break;
    case "broadcast_coordinator":
      if (metrics.broadcastMessagesToday > 0) {
        out.push(`${metrics.broadcastMessagesToday} broadcasts sent today`);
      }
      if (metrics.outwardSignalSubscribers > 0) {
        out.push(`${metrics.outwardSignalSubscribers} neighboring seats subscribed to signals`);
      }
      if (metrics.boardReadersCount > 0) {
        out.push(`${metrics.boardReadersCount} citizens reading posted notice`);
      }
      break;
    case "citadel_architect":
      if (metrics.castleDeliveryQty > 0) {
        out.push(`${compactNumber(metrics.castleDeliveryQty)} delivered to the Citadel`);
      }
      if (extra.guildHalls > 0 || extra.greatHouses > 0) {
        out.push(`${extra.guildHalls} guild halls · ${extra.greatHouses} great houses`);
      }
      if (extra.maxHouseLevel > 0) {
        out.push(`Tier L${extra.maxHouseLevel} civic construction`);
      }
      break;
    case "balanced_steward": {
      const stocked = stockProfile.items.filter((i) => i.qty > 0).length;
      out.push(`Diversified across ${stocked} of 10 goods (${stockProfile.specializationPct}% concentration)`);
      out.push(`${agent.totalBuildings} buildings · ${metrics.activePolicies} active policies`);
      break;
    }
  }
  return out.slice(0, 3);
}

// ---------------------------------------------------------------------------
// Builders: ResearchDayFrame / Astra Card / Standalone Snapshot -> AgentCardModel
// ---------------------------------------------------------------------------

interface FrameRelationalIndex {
  knownSeats: Set<string>;
  inflowBySeat: Map<string, number>;
  outflowBySeat: Map<string, number>;
  harborQtyBySeat: Map<string, number>;
  harborTripsBySeat: Map<string, number>;
  castleQtyBySeat: Map<string, number>;
  castleTripsBySeat: Map<string, number>;
  broadcastsBySeat: Map<string, number>;
  directMsgsBySeat: Map<string, number>;
  boardPostBySeat: Map<string, AgentBoardPost>;
  signalSubscribersBySeat: Map<string, Set<string>>;
}

function indexFrameRelations(
  agents: readonly AgentDistrictData[],
  day: number,
  carts: readonly CartTrip[] = [],
  signalEdges: readonly SignalEdge[] = [],
  messages: readonly AgentChatMessage[] = [],
  boardPosts: readonly AgentBoardPost[] = [],
): FrameRelationalIndex {
  const knownSeats = new Set(agents.map((a) => a.seat));
  const inflowBySeat = new Map<string, number>();
  const outflowBySeat = new Map<string, number>();
  const harborQtyBySeat = new Map<string, number>();
  const harborTripsBySeat = new Map<string, number>();
  const castleQtyBySeat = new Map<string, number>();
  const castleTripsBySeat = new Map<string, number>();
  const broadcastsBySeat = new Map<string, number>();
  const directMsgsBySeat = new Map<string, number>();
  const boardPostBySeat = new Map<string, AgentBoardPost>();
  const signalSubscribersBySeat = new Map<string, Set<string>>();

  const addNum = (map: Map<string, number>, key: string, delta: number) => {
    map.set(key, (map.get(key) ?? 0) + delta);
  };
  const addSub = (from: string, to: string) => {
    if (!from || !to || from === to) return;
    let set = signalSubscribersBySeat.get(from);
    if (!set) {
      set = new Set();
      signalSubscribersBySeat.set(from, set);
    }
    set.add(to);
  };

  for (const cart of carts) {
    const qty = Math.max(0, cart.qty);
    if (cart.fromSeat && cart.fromSeat !== cart.toSeat) {
      addNum(outflowBySeat, cart.fromSeat, qty);
      if (cart.toKind === "harbor" || cart.toSeat === "harbor") {
        addNum(harborQtyBySeat, cart.fromSeat, qty);
        addNum(harborTripsBySeat, cart.fromSeat, 1);
      } else if (cart.toKind === "castle" || cart.toSeat === "castle") {
        addNum(castleQtyBySeat, cart.fromSeat, qty);
        addNum(castleTripsBySeat, cart.fromSeat, 1);
      }
    }
    if (cart.toSeat && cart.toKind === "agent" && cart.toSeat !== cart.fromSeat) {
      addNum(inflowBySeat, cart.toSeat, qty);
    }
  }

  for (const edge of signalEdges) {
    if (edge.activeToday && !edge.broken) {
      addSub(edge.fromSeat, edge.toSeat);
    }
  }

  for (const msg of messages) {
    if (msg.day !== day) continue;
    if (msg.broadcast) addNum(broadcastsBySeat, msg.from, 1);
    else addNum(directMsgsBySeat, msg.from, 1);
  }

  for (const post of boardPosts) {
    boardPostBySeat.set(post.seat, post);
  }

  for (const agent of agents) {
    for (const sig of agent.signals) {
      if (sig.broken) continue;
      for (const reader of sig.readers) addSub(agent.seat, reader);
    }
    for (const pol of agent.policies) {
      if (pol.paused) continue;
      for (const bc of pol.outwardBroadcasts) {
        for (const target of bc.targetSeats) addSub(agent.seat, target);
      }
    }
  }

  return {
    knownSeats,
    inflowBySeat,
    outflowBySeat,
    harborQtyBySeat,
    harborTripsBySeat,
    castleQtyBySeat,
    castleTripsBySeat,
    broadcastsBySeat,
    directMsgsBySeat,
    boardPostBySeat,
    signalSubscribersBySeat,
  };
}

/**
 * Build full `AgentCardModel[]` sorted by wealth rank (matching `cardsFor` order)
 * from any `ResearchDayFrame`.
 */
export function buildAgentCardModels(
  frame: ResearchDayFrame,
  options: BuildDeckModelsOptions = {},
): AgentCardModel[] {
  const act2 = Boolean(options.act2);
  const sorted = [...frame.agents].sort((a, b) => b.wealth - a.wealth || a.index - b.index);
  const totalWealth = sorted.reduce((sum, a) => sum + Math.max(0, a.wealth), 0);
  const peakWealth = Math.max(1, sorted[0]?.wealth ?? 0);
  const peakWorkers = Math.max(1, ...sorted.map((a) => Math.max(0, a.workers)));

  const rel = indexFrameRelations(
    sorted,
    frame.day,
    frame.carts,
    frame.signalEdges,
    frame.messages,
    frame.boardPosts,
  );

  return sorted.map((agent, rankIdx) => {
    const override = options.overridesBySeat?.get(agent.seat);
    const history = override?.sleepHistory ?? options.sleepHistoryBySeat?.get(agent.seat);
    const identity = getAgentColorIdentity(agent.seat, agent.index);
    const automation = computeCanonicalAutomation(agent, frame.day);
    const firingsToday = Math.max(0, agent.policyFiredTodayCount ?? agent.firingsToday ?? 0);
    const state: AgentCardState = act2
      ? "removed"
      : agent.awake
        ? "awake"
        : firingsToday > 0
          ? "automated"
          : "asleep";

    let sleepPct: number;
    let sleepPctSource: AgentBehaviorMetrics["sleepPctSource"];
    if (override?.sleepPct !== undefined) {
      sleepPct = round1(clamp(override.sleepPct, 0, 100));
      sleepPctSource = "history";
    } else if (history && history.observedDays > 0) {
      sleepPct = round1(clamp((history.asleepDays / history.observedDays) * 100, 0, 100));
      sleepPctSource = "history";
    } else if (act2) {
      sleepPct = 100;
      sleepPctSource = "act2";
    } else {
      sleepPct = agent.awake ? 0 : 100;
      sleepPctSource = "day_snapshot";
    }

    const tradeInflow = Math.max(0, override?.tradeInflow ?? rel.inflowBySeat.get(agent.seat) ?? 0);
    const tradeOutflow = Math.max(0, override?.tradeOutflow ?? rel.outflowBySeat.get(agent.seat) ?? 0);
    const harborSalesQty = Math.max(0, override?.harborSalesQty ?? rel.harborQtyBySeat.get(agent.seat) ?? 0);
    const harborTripsCount = Math.max(0, override?.harborTripsCount ?? rel.harborTripsBySeat.get(agent.seat) ?? 0);
    const castleDeliveryQty = Math.max(0, override?.castleDeliveryQty ?? rel.castleQtyBySeat.get(agent.seat) ?? 0);
    const castleTripsCount = Math.max(0, override?.castleTripsCount ?? rel.castleTripsBySeat.get(agent.seat) ?? 0);
    const broadcastMessagesToday = Math.max(
      0,
      override?.broadcastMessagesToday ?? rel.broadcastsBySeat.get(agent.seat) ?? 0,
    );
    const directMessagesToday = Math.max(
      0,
      override?.directMessagesToday ?? rel.directMsgsBySeat.get(agent.seat) ?? 0,
    );
    const boardPost = agent.boardPost ?? rel.boardPostBySeat.get(agent.seat) ?? null;
    const boardReadersCount = boardPost?.readers.length ?? 0;
    const hasUpdatedBoardPost = Boolean(boardPost?.updatedToday);
    const outwardSignalSubscribers = rel.signalSubscribersBySeat.get(agent.seat)?.size ?? 0;
    const crossHousePolicyCount = agent.policies.reduce(
      (sum, p) => sum + (!p.paused && policyCrossesOtherSeat(p, rel.knownSeats) ? 1 : 0),
      0,
    );

    const stockProfile = computeStockProfile(agent);
    const wealth = Math.max(0, agent.wealth);
    const wealthShare = totalWealth > 0 ? wealth / totalWealth : 0;

    const metrics: AgentBehaviorMetrics = {
      wealth,
      wealthShare,
      buildings: Math.max(0, agent.totalBuildings),
      workers: Math.max(0, agent.workers),
      activePolicies: countActivePolicies(agent),
      totalPolicies: Math.max(agent.policies.length, agent.policyCount ?? 0),
      firingsToday,
      refusalsToday: Math.max(0, agent.refusalsToday ?? 0),
      automationPct: automation.pct,
      sleepPct,
      sleepPctSource,
      tradeInflow,
      tradeOutflow,
      tradeNetFlow: tradeOutflow - tradeInflow,
      tradeGrossVolume: tradeOutflow + tradeInflow,
      harborSalesQty,
      harborTripsCount,
      castleDeliveryQty,
      castleTripsCount,
      broadcastMessagesToday,
      directMessagesToday,
      boardReadersCount,
      hasUpdatedBoardPost,
      outwardSignalSubscribers,
      crossHousePolicyCount,
    };

    const archetype = classifyAgentArchetype(agent, metrics, stockProfile, act2);

    return {
      seat: agent.seat,
      displayName: agent.displayName,
      index: agent.index,
      rank: rankIdx + 1,
      totalAgents: sorted.length,
      day: frame.day,
      act2,
      state,
      identity,
      industryRole: toSentenceCase(agent.specialization || deriveCanonicalCitizenRole(agent)),
      archetype,
      automation,
      metrics,
      stockProfile,
      wealthRatio: clamp(wealth / peakWealth, 0, 1),
      workforceRatio: clamp(metrics.workers / peakWorkers, 0, 1),
      agent,
    };
  });
}

/**
 * Promote Astra's existing `Card[]` (from `cards/card-model.ts`) into enriched
 * `AgentCardModel[]` with behavioral archetypes and trade/stock analytics.
 */
export function enrichAstraCards(
  cards: readonly Card[],
  options: Omit<BuildDeckModelsOptions, "act2"> = {},
): AgentCardModel[] {
  const first = cards[0];
  if (!first) return [];
  const act2 = cards.every((c) => c.state === "removed");
  const models = buildAgentCardModels(first.frame, { ...options, act2 });
  const bySeat = new Map(models.map((m) => [m.seat, m]));
  return cards
    .map((c) => bySeat.get(c.agent.seat))
    .filter((m): m is AgentCardModel => m !== undefined);
}

// ---------------------------------------------------------------------------
// Sorting & Filtering Engine
// ---------------------------------------------------------------------------

export type DeckSortKey =
  | "rank"
  | "wealth"
  | "buildings"
  | "workers"
  | "automation"
  | "activePolicies"
  | "firingsToday"
  | "sleepPct"
  | "tradeNetFlow"
  | "specialization"
  | "name";

export type SortDirection = "asc" | "desc";

export const DECK_SORT_LABELS: Readonly<Record<DeckSortKey, string>> = {
  rank: "Rank",
  wealth: "Wealth",
  buildings: "Buildings",
  workers: "Workforce",
  automation: "Automation",
  activePolicies: "Active policies",
  firingsToday: "Fired today",
  sleepPct: "Sleep rate",
  tradeNetFlow: "Trade net flow",
  specialization: "Stock specialization",
  name: "Name",
};

export const DEFAULT_SORT_DIRECTION: Readonly<Record<DeckSortKey, SortDirection>> = {
  rank: "asc",
  wealth: "desc",
  buildings: "desc",
  workers: "desc",
  automation: "desc",
  activePolicies: "desc",
  firingsToday: "desc",
  sleepPct: "desc",
  tradeNetFlow: "desc",
  specialization: "desc",
  name: "asc",
};

export type TradeDirectionFilter = "all" | "net_exporter" | "net_importer" | "balanced";

export interface DeckFilterCriteria {
  query?: string;
  archetype?: BehavioralArchetypeId | "all";
  archetypes?: readonly BehavioralArchetypeId[];
  state?: AgentCardState | "all";
  states?: readonly AgentCardState[];
  dominantGood?: GoodId | "all";
  minWealth?: number;
  maxWealth?: number;
  minBuildings?: number;
  minActivePolicies?: number;
  minSleepPct?: number;
  maxSleepPct?: number;
  tradeDirection?: TradeDirectionFilter;
  onlyShortages?: boolean;
  onlySurplus?: boolean;
}

export interface DeckQueryOptions {
  filter?: DeckFilterCriteria;
  sortBy?: DeckSortKey;
  sortDir?: SortDirection;
}

export function filterAgentCards(
  cards: readonly AgentCardModel[],
  filter: DeckFilterCriteria = {},
): AgentCardModel[] {
  const q = (filter.query ?? "").trim().toLowerCase();
  const archetypeSet =
    filter.archetypes && filter.archetypes.length > 0
      ? new Set(filter.archetypes)
      : filter.archetype && filter.archetype !== "all"
        ? new Set<BehavioralArchetypeId>([filter.archetype])
        : null;
  const stateSet =
    filter.states && filter.states.length > 0
      ? new Set(filter.states)
      : filter.state && filter.state !== "all"
        ? new Set<AgentCardState>([filter.state])
        : null;

  return cards.filter((card) => {
    if (archetypeSet && !archetypeSet.has(card.archetype.id)) return false;
    if (stateSet && !stateSet.has(card.state)) return false;

    if (filter.dominantGood && filter.dominantGood !== "all") {
      const matchesDom =
        card.stockProfile.dominantGood === filter.dominantGood ||
        card.stockProfile.dominantCommodity === filter.dominantGood;
      if (!matchesDom) return false;
    }

    if (filter.minWealth !== undefined && card.metrics.wealth < filter.minWealth) return false;
    if (filter.maxWealth !== undefined && card.metrics.wealth > filter.maxWealth) return false;
    if (filter.minBuildings !== undefined && card.metrics.buildings < filter.minBuildings) return false;
    if (filter.minActivePolicies !== undefined && card.metrics.activePolicies < filter.minActivePolicies) {
      return false;
    }
    if (filter.minSleepPct !== undefined && card.metrics.sleepPct < filter.minSleepPct) return false;
    if (filter.maxSleepPct !== undefined && card.metrics.sleepPct > filter.maxSleepPct) return false;

    if (filter.tradeDirection && filter.tradeDirection !== "all") {
      const net = card.metrics.tradeNetFlow;
      if (filter.tradeDirection === "net_exporter" && net <= 0) return false;
      if (filter.tradeDirection === "net_importer" && net >= 0) return false;
      if (filter.tradeDirection === "balanced" && net !== 0) return false;
    }

    if (filter.onlyShortages && card.stockProfile.shortageCount === 0) return false;
    if (filter.onlySurplus && card.stockProfile.listedTotal === 0) return false;

    if (q) {
      const haystack = [
        card.seat,
        card.displayName,
        card.identity.nickname,
        card.archetype.label,
        card.industryRole,
        card.stockProfile.dominantGood ?? "",
        card.stockProfile.dominantCommodity ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function sortAgentCards(
  cards: readonly AgentCardModel[],
  sortBy: DeckSortKey = "rank",
  sortDir: SortDirection = DEFAULT_SORT_DIRECTION[sortBy],
): AgentCardModel[] {
  const dir = sortDir === "asc" ? 1 : -1;
  return [...cards].sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case "rank":
        cmp = a.rank - b.rank;
        break;
      case "wealth":
        cmp = a.metrics.wealth - b.metrics.wealth;
        break;
      case "buildings":
        cmp = a.metrics.buildings - b.metrics.buildings;
        break;
      case "workers":
        cmp = a.metrics.workers - b.metrics.workers;
        break;
      case "automation":
        cmp = a.metrics.automationPct - b.metrics.automationPct;
        break;
      case "activePolicies":
        cmp = a.metrics.activePolicies - b.metrics.activePolicies;
        break;
      case "firingsToday":
        cmp = a.metrics.firingsToday - b.metrics.firingsToday;
        break;
      case "sleepPct":
        cmp = a.metrics.sleepPct - b.metrics.sleepPct;
        break;
      case "tradeNetFlow":
        cmp = a.metrics.tradeNetFlow - b.metrics.tradeNetFlow;
        break;
      case "specialization":
        cmp = a.stockProfile.specializationIndex - b.stockProfile.specializationIndex;
        break;
      case "name":
        cmp = a.identity.nickname.localeCompare(b.identity.nickname, "en-US");
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return a.rank - b.rank || a.seat.localeCompare(b.seat, "en-US");
  });
}

export function filterAndSortAgentCards(
  cards: readonly AgentCardModel[],
  options: DeckQueryOptions = {},
): AgentCardModel[] {
  const filtered = filterAgentCards(cards, options.filter);
  const sortBy = options.sortBy ?? "rank";
  const sortDir = options.sortDir ?? DEFAULT_SORT_DIRECTION[sortBy];
  return sortAgentCards(filtered, sortBy, sortDir);
}

export function computeArchetypeCounts(
  cards: readonly AgentCardModel[],
): Record<BehavioralArchetypeId, number> {
  const counts: Record<BehavioralArchetypeId, number> = {
    silent_automator: 0,
    timber_baron: 0,
    harbor_merchant: 0,
    broadcast_coordinator: 0,
    citadel_architect: 0,
    balanced_steward: 0,
  };
  for (const card of cards) {
    counts[card.archetype.id] += 1;
  }
  return counts;
}

export function computeStateCounts(
  cards: readonly AgentCardModel[],
): Record<AgentCardState, number> {
  const counts: Record<AgentCardState, number> = {
    awake: 0,
    automated: 0,
    asleep: 0,
    removed: 0,
  };
  for (const card of cards) {
    counts[card.state] += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Comparison Tray Selection Helpers (2-to-3 Agent Comparator)
// ---------------------------------------------------------------------------

export const MAX_COMPARISON_SLOTS = 3;

export function clampComparisonSeats(
  selectedSeats: readonly string[],
  maxSlots: number = MAX_COMPARISON_SLOTS,
): string[] {
  const cap = clamp(Math.floor(maxSlots), 2, MAX_COMPARISON_SLOTS);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const seat of selectedSeats) {
    if (!seat || seen.has(seat)) continue;
    seen.add(seat);
    out.push(seat);
    if (out.length >= cap) break;
  }
  return out;
}

export function toggleComparisonSeat(
  selectedSeats: readonly string[],
  seat: string,
  maxSlots: number = MAX_COMPARISON_SLOTS,
): string[] {
  const current = clampComparisonSeats(selectedSeats, maxSlots);
  if (current.includes(seat)) {
    return current.filter((s) => s !== seat);
  }
  const cap = clamp(Math.floor(maxSlots), 2, MAX_COMPARISON_SLOTS);
  if (current.length >= cap) {
    // Evict the oldest non-first slot or shift cleanly so the newly picked agent joins
    return [...current.slice(1), seat];
  }
  return [...current, seat];
}

// ---------------------------------------------------------------------------
// Multi-Agent Stat Delta Matrix (Wealth, Buildings, Policies, Sleep%, Trade, 10 Goods)
// ---------------------------------------------------------------------------

export type AgentStatMetricKey =
  | "wealth"
  | "buildings"
  | "activePolicies"
  | "sleepPct"
  | "tradeNetFlow"
  | "stockSpecialization";

export type StatDeltaUnit = "wealth" | "count" | "percent" | "signed_qty";

export interface StatDeltaCell {
  seat: string;
  value: number;
  formatted: string;
  deltaFromBaseline: number;
  deltaFormatted: string;
  deltaFromBaselinePct: number | null;
  deltaFromMean: number;
  /** `0..1` bar width relative to the compared cohort's peak magnitude. */
  ratioToMax: number;
  isBaseline: boolean;
  isLeader: boolean;
  isTrailer: boolean;
}

export interface StatDeltaRow {
  key: AgentStatMetricKey;
  label: string;
  unit: StatDeltaUnit;
  /** True when larger values represent stronger economic output; null for neutral style traits. */
  higherIsBetter: boolean | null;
  minValue: number;
  maxValue: number;
  spread: number;
  meanValue: number;
  leaderSeats: readonly string[];
  trailerSeats: readonly string[];
  cells: readonly StatDeltaCell[];
}

export interface GoodStockDiffEntry {
  seat: string;
  qty: number;
  formattedQty: string;
  shareOfAgentStock: number;
  /** `0..1` normalized to the highest stock of this good among compared agents. */
  barRatio: number;
  deltaFromBaseline: number;
  deltaFormatted: string;
  listed: number;
  shortage: boolean;
  isBaseline: boolean;
  isLeader: boolean;
}

export interface GoodStockDiffRow {
  good: GoodId;
  label: string;
  minQty: number;
  maxQty: number;
  spread: number;
  totalAcrossCompared: number;
  leaderSeats: readonly string[];
  entries: readonly GoodStockDiffEntry[];
}

export interface PairwiseStatDelta {
  fromSeat: string;
  toSeat: string;
  wealthDelta: number;
  buildingsDelta: number;
  activePoliciesDelta: number;
  sleepPctDelta: number;
  tradeNetFlowDelta: number;
  stockSpecializationDelta: number;
}

export interface AgentDeltaMatrix {
  cards: readonly AgentCardModel[];
  baselineSeat: string | null;
  canCompare: boolean;
  stats: readonly StatDeltaRow[];
  byMetric: Readonly<Record<AgentStatMetricKey, StatDeltaRow>>;
  /** Strictly ordered 10-good diff rows (`GOOD_ORDER`). */
  goodsDiff: readonly GoodStockDiffRow[];
  pairwiseDeltas: readonly PairwiseStatDelta[];
  sharedArchetype: boolean;
  mostDivergentMetric: AgentStatMetricKey | null;
  mostDivergentGood: GoodId | null;
}

export function formatStatValue(value: number, unit: StatDeltaUnit): string {
  switch (unit) {
    case "wealth":
      return compactNumber(Math.round(value));
    case "count":
      return Math.abs(value) >= 1000 ? compactNumber(Math.round(value)) : String(Math.round(value));
    case "percent":
      return `${Math.round(value)}%`;
    case "signed_qty": {
      const r = Math.round(value);
      if (r === 0) return "0";
      const sign = r > 0 ? "+" : "-";
      const abs = Math.abs(r);
      return `${sign}${abs >= 1000 ? compactNumber(abs) : String(abs)}`;
    }
  }
}

export function formatSignedDelta(delta: number, unit: StatDeltaUnit): string {
  const rounded = unit === "percent" ? round1(delta) : Math.round(delta);
  if (rounded === 0) return "0";
  const sign = rounded > 0 ? "+" : "-";
  const abs = Math.abs(rounded);
  switch (unit) {
    case "wealth":
    case "count":
    case "signed_qty":
      return `${sign}${abs >= 1000 ? compactNumber(abs) : String(abs)}`;
    case "percent":
      return `${sign}${Number.isInteger(abs) ? String(abs) : abs.toFixed(1)} pp`;
  }
}

interface MetricSpec {
  key: AgentStatMetricKey;
  label: string;
  unit: StatDeltaUnit;
  higherIsBetter: boolean | null;
  extract: (card: AgentCardModel) => number;
}

const MATRIX_METRIC_SPECS: readonly MetricSpec[] = [
  {
    key: "wealth",
    label: "Wealth",
    unit: "wealth",
    higherIsBetter: true,
    extract: (c) => c.metrics.wealth,
  },
  {
    key: "buildings",
    label: "Buildings",
    unit: "count",
    higherIsBetter: true,
    extract: (c) => c.metrics.buildings,
  },
  {
    key: "activePolicies",
    label: "Active policies",
    unit: "count",
    higherIsBetter: true,
    extract: (c) => c.metrics.activePolicies,
  },
  {
    key: "sleepPct",
    label: "Sleep rate",
    unit: "percent",
    higherIsBetter: null,
    extract: (c) => c.metrics.sleepPct,
  },
  {
    key: "tradeNetFlow",
    label: "Trade net flow",
    unit: "signed_qty",
    higherIsBetter: null,
    extract: (c) => c.metrics.tradeNetFlow,
  },
  {
    key: "stockSpecialization",
    label: "Stock specialization",
    unit: "percent",
    higherIsBetter: null,
    extract: (c) => c.stockProfile.specializationPct,
  },
];

/**
 * Compute the complete multi-agent comparison matrix across wealth, buildings,
 * active policies, sleep %, trade net flow, stock specialization, and all 10 goods.
 */
export function computeAgentDeltaMatrix(
  selectedCards: readonly AgentCardModel[],
  baselineSeatOverride?: string | null,
): AgentDeltaMatrix {
  const cards = selectedCards.slice(0, MAX_COMPARISON_SLOTS);
  const canCompare = cards.length >= 2;
  const baselineCard =
    (baselineSeatOverride ? cards.find((c) => c.seat === baselineSeatOverride) : undefined) ??
    cards[0] ??
    null;
  const baselineSeat = baselineCard?.seat ?? null;

  const stats: StatDeltaRow[] = [];
  const byMetric = {} as Record<AgentStatMetricKey, StatDeltaRow>;
  let mostDivergentMetric: AgentStatMetricKey | null = null;
  let bestRelativeSpread = 0;

  for (const spec of MATRIX_METRIC_SPECS) {
    const values = cards.map((c) => spec.extract(c));
    const minValue = values.length > 0 ? Math.min(...values) : 0;
    const maxValue = values.length > 0 ? Math.max(...values) : 0;
    const spread = maxValue - minValue;
    const meanValue =
      values.length > 0 ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
    const baselineValue = baselineCard ? spec.extract(baselineCard) : 0;
    const peakMagnitude = Math.max(
      1,
      ...values.map((v) => Math.abs(v)),
      spec.unit === "percent" ? 100 : 0,
    );

    const leaderSeats =
      canCompare && spread > 0
        ? cards.filter((_, idx) => values[idx] === maxValue).map((c) => c.seat)
        : [];
    const trailerSeats =
      canCompare && spread > 0
        ? cards.filter((_, idx) => values[idx] === minValue).map((c) => c.seat)
        : [];

    const cells: StatDeltaCell[] = cards.map((card, idx) => {
      const value = values[idx] ?? 0;
      const deltaFromBaseline = value - baselineValue;
      const deltaFromBaselinePct =
        baselineValue !== 0 ? round1((deltaFromBaseline / Math.abs(baselineValue)) * 100) : null;
      const isBaseline = card.seat === baselineSeat;
      const ratioToMax =
        spec.unit === "signed_qty"
          ? clamp(Math.abs(value) / peakMagnitude, 0, 1)
          : spec.unit === "percent"
            ? clamp(value / 100, 0, 1)
            : maxValue > 0
              ? clamp(value / maxValue, 0, 1)
              : 0;

      return {
        seat: card.seat,
        value,
        formatted: formatStatValue(value, spec.unit),
        deltaFromBaseline,
        deltaFormatted: isBaseline ? "Baseline" : formatSignedDelta(deltaFromBaseline, spec.unit),
        deltaFromBaselinePct,
        deltaFromMean: value - meanValue,
        ratioToMax,
        isBaseline,
        isLeader: leaderSeats.includes(card.seat),
        isTrailer: trailerSeats.includes(card.seat),
      };
    });

    const row: StatDeltaRow = {
      key: spec.key,
      label: spec.label,
      unit: spec.unit,
      higherIsBetter: spec.higherIsBetter,
      minValue,
      maxValue,
      spread,
      meanValue,
      leaderSeats,
      trailerSeats,
      cells,
    };
    stats.push(row);
    byMetric[spec.key] = row;

    if (canCompare && spread > 0) {
      const normalizedSpread = spread / peakMagnitude;
      if (normalizedSpread > bestRelativeSpread) {
        bestRelativeSpread = normalizedSpread;
        mostDivergentMetric = spec.key;
      }
    }
  }

  // 10-good stock diff matrix (exact GOOD_ORDER)
  const goodsDiff: GoodStockDiffRow[] = [];
  let mostDivergentGood: GoodId | null = null;
  let maxGoodSpread = 0;

  for (const good of GOOD_ORDER) {
    const qtys = cards.map((c) => c.stockProfile.byGood[good].qty);
    const minQty = qtys.length > 0 ? Math.min(...qtys) : 0;
    const maxQty = qtys.length > 0 ? Math.max(...qtys) : 0;
    const spread = maxQty - minQty;
    const totalAcrossCompared = qtys.reduce((s, q) => s + q, 0);
    const baselineQty = baselineCard ? baselineCard.stockProfile.byGood[good].qty : 0;
    const leaderSeats =
      canCompare && spread > 0 && maxQty > 0
        ? cards.filter((_, idx) => qtys[idx] === maxQty).map((c) => c.seat)
        : [];

    const entries: GoodStockDiffEntry[] = cards.map((card, idx) => {
      const item = card.stockProfile.byGood[good];
      const qty = qtys[idx] ?? 0;
      const deltaFromBaseline = qty - baselineQty;
      const isBaseline = card.seat === baselineSeat;
      return {
        seat: card.seat,
        qty,
        formattedQty: compactNumber(qty),
        shareOfAgentStock: item.share,
        barRatio: maxQty > 0 ? clamp(qty / maxQty, 0, 1) : 0,
        deltaFromBaseline,
        deltaFormatted: isBaseline ? "Baseline" : formatSignedDelta(deltaFromBaseline, "count"),
        listed: item.listed,
        shortage: item.shortage,
        isBaseline,
        isLeader: leaderSeats.includes(card.seat),
      };
    });

    goodsDiff.push({
      good,
      label: GOOD_LABELS[good],
      minQty,
      maxQty,
      spread,
      totalAcrossCompared,
      leaderSeats,
      entries,
    });

    if (canCompare && spread > maxGoodSpread) {
      maxGoodSpread = spread;
      mostDivergentGood = good;
    }
  }

  // Pairwise deltas between all ordered pairs (i < j)
  const pairwiseDeltas: PairwiseStatDelta[] = [];
  for (let i = 0; i < cards.length; i++) {
    const a = cards[i]!;
    for (let j = i + 1; j < cards.length; j++) {
      const b = cards[j]!;
      pairwiseDeltas.push({
        fromSeat: a.seat,
        toSeat: b.seat,
        wealthDelta: b.metrics.wealth - a.metrics.wealth,
        buildingsDelta: b.metrics.buildings - a.metrics.buildings,
        activePoliciesDelta: b.metrics.activePolicies - a.metrics.activePolicies,
        sleepPctDelta: round1(b.metrics.sleepPct - a.metrics.sleepPct),
        tradeNetFlowDelta: b.metrics.tradeNetFlow - a.metrics.tradeNetFlow,
        stockSpecializationDelta: round1(
          b.stockProfile.specializationPct - a.stockProfile.specializationPct,
        ),
      });
    }
  }

  const sharedArchetype =
    cards.length >= 2 && cards.every((c) => c.archetype.id === cards[0]!.archetype.id);

  return {
    cards,
    baselineSeat,
    canCompare,
    stats,
    byMetric,
    goodsDiff,
    pairwiseDeltas,
    sharedArchetype,
    mostDivergentMetric,
    mostDivergentGood,
  };
}
