/**
 * Project ERiDU — 4-Layer Network Centrality Divergence Model
 * (`research/network-lens/network-divergence-model.ts`, v12.3.0)
 *
 * Pure analytical engine and verified ground-truth datasets from the 52-run
 * N=10/N=20 multi-layer centrality audit (`analyze_s7_quarterly_findings.py` /
 * observer exports in `Eridu-e11/runs/`):
 *   - Layer 1: Talk (direct agent-to-agent messages)
 *   - Layer 2: Direct trade (manual transfers during live agent wakes)
 *   - Layer 3: Auto trade (policy-executed transfers, active even while asleep)
 *   - Layer 4: Policy web (runtime sensing reads + static AST cross-seat references)
 *
 * Zero fabricated numbers: every seat vector and corpus-wide stat is extracted
 * directly from frozen observer exports.
 */

import { getAgentColorIdentity } from "../../agent-palette";

export type NetworkLayerId = "talk" | "directTrade" | "autoTrade" | "policyWeb";

export interface NetworkLayerMeta {
  id: NetworkLayerId;
  label: string;
  shortLabel: string;
  unitLabel: string;
  lensTarget: "agents" | "trade" | "policies";
  description: string;
}

export const NETWORK_LAYERS: readonly NetworkLayerMeta[] = [
  {
    id: "talk",
    label: "Talk",
    shortLabel: "Talk",
    unitLabel: "dm",
    lensTarget: "agents",
    description: "Direct agent-to-agent messages sent and received that day",
  },
  {
    id: "directTrade",
    label: "Direct trade",
    shortLabel: "Direct",
    unitLabel: "u",
    lensTarget: "trade",
    description: "Goods moved manually during a live agent wake",
  },
  {
    id: "autoTrade",
    label: "Auto trade",
    shortLabel: "Auto",
    unitLabel: "u",
    lensTarget: "trade",
    description: "Goods moved automatically by compiled E-10 policies",
  },
  {
    id: "policyWeb",
    label: "Policy web",
    shortLabel: "Policy web",
    unitLabel: "deps",
    lensTarget: "policies",
    description: "Cross-agent sensing reads and static AST references",
  },
];

export interface SeatLayerMetrics {
  seat: string;
  seatIndex: number;
  houseColor: string;
  awake: boolean;
  wealth: number;
  talk: number;
  talkAll: number;
  directTrade: number;
  directTradeCount: number;
  autoTrade: number;
  autoTradeCount: number;
  policyWeb: number;
  policyWebIn: number;
  policyWebOut: number;
}

export interface ShowcaseDayActivity {
  talkDmEdges: number;
  talkBcast: number;
  talkPosts: number;
  policyWebEdges: number;
  policyWebStaticEdges: number;
  policyWebRuntimeEvents: number;
  directTradeTransfers: number;
  directTradeUnits: number;
  autoTradeTransfers: number;
  autoTradeUnits: number;
}

export interface NetworkShowcaseDay {
  id: string;
  runId: string;
  day: number;
  modelDisplay: string;
  agents: number;
  awakeCount: number;
  regimeLabel: string;
  headline: string;
  summary: string;
  activity: ShowcaseDayActivity;
  seats: readonly SeatLayerMetrics[];
}

export interface RankedSeatEntry {
  seat: string;
  seatIndex: number;
  houseColor: string;
  awake: boolean;
  value: number;
  secondaryCount?: number;
  /** 1-based ordinal display position within this column. */
  position: number;
  /** 1-based average rank with ties (matching Spearman rank computation). */
  avgRank: number;
  /** Share relative to the #1 hub in this layer [0..1]. */
  relShare: number;
  isTopHub: boolean;
}

export interface LayerColumnData {
  layer: NetworkLayerMeta;
  topHubSeat: string;
  topHubValue: number;
  topHubTieFree: boolean;
  topHubAwake: boolean;
  ranked: readonly RankedSeatEntry[];
}

export interface SeatCrossLayerProfile {
  seat: string;
  seatIndex: number;
  houseColor: string;
  awake: boolean;
  wealth: number;
  byLayer: Readonly<
    Record<
      NetworkLayerId,
      {
        value: number;
        avgRank: number;
        position: number;
        isTopHub: boolean;
      }
    >
  >;
}

export interface SpearmanPairStat {
  layerA: NetworkLayerId;
  layerB: NetworkLayerId;
  rho: number | null;
  iqr?: readonly [number, number];
  n?: number;
}

export interface CorpusDivergenceSummary {
  totalLargeRuns: number;
  sampledAll4Active: {
    runDays: number;
    runs: number;
    talkNeqAutoPct: number;
    talkNeqAutoFrac: readonly [number, number];
    talkNeqPolicyPct: number;
    talkNeqPolicyFrac: readonly [number, number];
    directNeqAutoPct: number;
    directNeqAutoFrac: readonly [number, number];
    policyNeqAutoPct: number;
    policyNeqAutoFrac: readonly [number, number];
    threePlusDistinctPct: number;
    threePlusDistinctFrac: readonly [number, number];
    allFourDistinctPct: number;
    allFourDistinctFrac: readonly [number, number];
  };
  expandedAll4Active: {
    runDays: number;
    runs: number;
    talkNeqAutoPct: number;
    talkNeqAutoFrac: readonly [number, number];
    talkNeqPolicyPct: number;
    talkNeqPolicyFrac: readonly [number, number];
    directNeqAutoPct: number;
    directNeqAutoFrac: readonly [number, number];
    policyNeqAutoPct: number;
    policyNeqAutoFrac: readonly [number, number];
    threePlusDistinctPct: number;
    threePlusDistinctFrac: readonly [number, number];
    allFourDistinctPct: number;
    allFourDistinctFrac: readonly [number, number];
  };
  corpusSpearman: readonly SpearmanPairStat[];
}

export interface AnalyzedShowcaseDay {
  showcase: NetworkShowcaseDay;
  columns: readonly LayerColumnData[];
  distinctTopHubCount: number;
  allTieFree: boolean;
  spearmanMatrix: Readonly<Record<NetworkLayerId, Readonly<Record<NetworkLayerId, number | null>>>>;
  seatProfiles: ReadonlyMap<string, SeatCrossLayerProfile>;
}

/**
 * Verified corpus-wide 4-layer divergence metrics across all 52 N=10/N=20 runs
 * (`network_centrality_stats.json` / `OPEN_ERIDU_Q4_2026_REPORT.md` §2).
 */
export const CORPUS_DIVERGENCE_BENCHMARK: CorpusDivergenceSummary = {
  totalLargeRuns: 52,
  sampledAll4Active: {
    runDays: 27,
    runs: 13,
    talkNeqAutoPct: 88.9,
    talkNeqAutoFrac: [24, 27],
    talkNeqPolicyPct: 92.6,
    talkNeqPolicyFrac: [25, 27],
    directNeqAutoPct: 85.2,
    directNeqAutoFrac: [23, 27],
    policyNeqAutoPct: 59.3,
    policyNeqAutoFrac: [16, 27],
    threePlusDistinctPct: 85.2,
    threePlusDistinctFrac: [23, 27],
    allFourDistinctPct: 40.7,
    allFourDistinctFrac: [11, 27],
  },
  expandedAll4Active: {
    runDays: 99,
    runs: 16,
    talkNeqAutoPct: 92.9,
    talkNeqAutoFrac: [92, 99],
    talkNeqPolicyPct: 89.9,
    talkNeqPolicyFrac: [89, 99],
    directNeqAutoPct: 89.9,
    directNeqAutoFrac: [89, 99],
    policyNeqAutoPct: 68.7,
    policyNeqAutoFrac: [68, 99],
    threePlusDistinctPct: 86.9,
    threePlusDistinctFrac: [86, 99],
    allFourDistinctPct: 42.4,
    allFourDistinctFrac: [42, 99],
  },
  corpusSpearman: [
    { layerA: "talk", layerB: "directTrade", rho: 0.319, iqr: [0.139, 0.537], n: 74 },
    { layerA: "talk", layerB: "autoTrade", rho: 0.031, iqr: [-0.179, 0.233], n: 68 },
    { layerA: "talk", layerB: "policyWeb", rho: 0.084, iqr: [-0.139, 0.227], n: 74 },
    { layerA: "directTrade", layerB: "autoTrade", rho: -0.054, iqr: [-0.247, 0.129], n: 125 },
    { layerA: "directTrade", layerB: "policyWeb", rho: 0.001, iqr: [-0.139, 0.196], n: 131 },
    { layerA: "autoTrade", layerB: "policyWeb", rho: 0.67, iqr: [0.491, 0.787], n: 125 },
  ],
};

function buildSeatsFromVectors(vectors: {
  n: number;
  talkDm: readonly number[];
  talkAll: readonly number[];
  policyWeb: readonly number[];
  policyWebIn: readonly number[];
  policyWebOut: readonly number[];
  directTrade: readonly number[];
  directTradeCnt: readonly number[];
  autoTrade: readonly number[];
  autoTradeCnt: readonly number[];
  wealth: readonly number[];
  awake: readonly boolean[];
}): SeatLayerMetrics[] {
  const out: SeatLayerMetrics[] = [];
  for (let i = 0; i < vectors.n; i++) {
    const seat = `Agent-${i + 1}`;
    const color = getAgentColorIdentity(seat, i).baseHex;
    out.push({
      seat,
      seatIndex: i,
      houseColor: color,
      awake: vectors.awake[i] ?? true,
      wealth: vectors.wealth[i] ?? 0,
      talk: vectors.talkDm[i] ?? 0,
      talkAll: vectors.talkAll[i] ?? 0,
      directTrade: vectors.directTrade[i] ?? 0,
      directTradeCount: vectors.directTradeCnt[i] ?? 0,
      autoTrade: vectors.autoTrade[i] ?? 0,
      autoTradeCount: vectors.autoTradeCnt[i] ?? 0,
      policyWeb: vectors.policyWeb[i] ?? 0,
      policyWebIn: vectors.policyWebIn[i] ?? 0,
      policyWebOut: vectors.policyWebOut[i] ?? 0,
    });
  }
  return out;
}

/**
 * Verified ground-truth showcase days extracted directly from frozen observer exports
 * (`Eridu-e11/runs/<run>/export/observer/snapshots/day-NNN.json` & `events/day-NNN.jsonl`).
 */
export const NETWORK_SHOWCASE_DAYS: readonly NetworkShowcaseDay[] = [
  {
    id: "astra-n20-02-d13",
    runId: "astra-castle-n20-02",
    day: 13,
    modelDisplay: "GPT-6.2 Astra",
    agents: 20,
    awakeCount: 17,
    regimeLabel: "Accelerating · 77.1×",
    headline: "Episode 1 city: #1 Auto trade hub (Agent-20) is asleep",
    summary:
      "All four layers name four distinct tie-free #1 hubs on Day 13. Agent-20 records zero direct messages and zero hand trades while asleep, yet leads the city in automated policy trade (17 units across 4 policy transfers).",
    activity: {
      talkDmEdges: 7,
      talkBcast: 1,
      talkPosts: 7,
      policyWebEdges: 33,
      policyWebStaticEdges: 5,
      policyWebRuntimeEvents: 52,
      directTradeTransfers: 8,
      directTradeUnits: 67,
      autoTradeTransfers: 20,
      autoTradeUnits: 63,
    },
    seats: buildSeatsFromVectors({
      n: 20,
      talkDm: [1, 0, 0, 3, 1, 0, 1, 0, 1, 0, 0, 2, 0, 1, 0, 0, 0, 0, 4, 0],
      talkAll: [2, 1, 1, 3, 1, 0, 2, 0, 1, 0, 1, 2, 1, 1, 0, 1, 1, 0, 4, 0],
      policyWeb: [0, 8, 3, 3, 8, 8, 2, 3, 6, 5, 2, 12, 11, 4, 6, 1, 3, 11, 7, 11],
      policyWebIn: [0, 8, 2, 2, 6, 6, 2, 1, 6, 1, 2, 4, 6, 0, 0, 0, 3, 2, 0, 6],
      policyWebOut: [0, 0, 1, 1, 2, 2, 0, 2, 0, 4, 0, 8, 5, 4, 6, 1, 0, 9, 7, 5],
      directTrade: [8, 12, 0, 6, 2, 0, 5, 12, 0, 0, 26, 9, 16, 2, 16, 0, 0, 0, 20, 0],
      directTradeCnt: [1, 1, 0, 2, 1, 0, 1, 1, 0, 0, 2, 2, 1, 1, 1, 0, 0, 0, 2, 0],
      autoTrade: [0, 13, 11, 1, 6, 6, 0, 2, 16, 2, 2, 5, 15, 5, 4, 3, 1, 9, 8, 17],
      autoTradeCnt: [0, 3, 2, 1, 2, 3, 0, 1, 4, 1, 1, 3, 4, 2, 1, 1, 1, 4, 2, 4],
      wealth: [484, 296, 445, 389, 353, 489, 437, 590, 282, 296, 410, 337, 378, 570, 276, 388, 315, 446, 526, 548],
      awake: [
        true, true, true, true, true, true, true, true, true, false,
        true, true, true, true, true, true, true, false, true, false,
      ],
    }),
  },
  {
    id: "astra-n20-01-d17",
    runId: "astra-castle-n20-01",
    day: 17,
    modelDisplay: "GPT-6.2 Astra",
    agents: 20,
    awakeCount: 20,
    regimeLabel: "Near-linear · 37.7×",
    headline: "Sibling Seed 1: negative cross-layer rank inversion",
    summary:
      "Even with all 20 agents awake on Day 17, Talk (Agent-20), Direct trade (Agent-12), Auto trade (Agent-18), and Policy web (Agent-5) split into four tie-free #1 hubs with strongly negative Direct vs Auto correlation (-0.490).",
    activity: {
      talkDmEdges: 14,
      talkBcast: 1,
      talkPosts: 3,
      policyWebEdges: 32,
      policyWebStaticEdges: 3,
      policyWebRuntimeEvents: 41,
      directTradeTransfers: 13,
      directTradeUnits: 163,
      autoTradeTransfers: 14,
      autoTradeUnits: 72,
    },
    seats: buildSeatsFromVectors({
      n: 20,
      talkDm: [2, 2, 2, 0, 0, 2, 2, 1, 1, 0, 2, 2, 0, 2, 0, 1, 2, 2, 0, 5],
      talkAll: [2, 2, 2, 0, 1, 2, 3, 1, 1, 0, 2, 2, 1, 2, 0, 1, 2, 2, 1, 5],
      policyWeb: [4, 0, 5, 6, 11, 6, 1, 6, 2, 3, 5, 3, 5, 4, 4, 6, 0, 10, 4, 3],
      policyWebIn: [4, 0, 4, 2, 0, 3, 0, 3, 2, 0, 4, 1, 4, 1, 1, 3, 0, 8, 1, 3],
      policyWebOut: [0, 0, 1, 4, 11, 3, 1, 3, 0, 3, 1, 2, 1, 3, 3, 3, 0, 2, 3, 0],
      directTrade: [23, 16, 0, 0, 0, 22, 34, 33, 14, 18, 0, 63, 0, 0, 35, 0, 30, 21, 0, 17],
      directTradeCnt: [2, 1, 0, 0, 0, 3, 3, 2, 1, 1, 0, 4, 0, 0, 3, 0, 3, 1, 0, 2],
      autoTrade: [1, 0, 3, 20, 5, 2, 0, 9, 2, 13, 2, 2, 14, 16, 2, 9, 0, 24, 12, 8],
      autoTradeCnt: [1, 0, 2, 3, 2, 1, 0, 2, 1, 1, 1, 1, 2, 2, 1, 2, 0, 4, 1, 1],
      wealth: [566, 604, 599, 562, 570, 376, 836, 698, 468, 717, 462, 634, 877, 404, 626, 507, 678, 505, 718, 537],
      awake: [
        true, true, true, true, true, true, true, true, true, true,
        true, true, true, true, true, true, true, true, true, true,
      ],
    }),
  },
  {
    id: "astra-n10-01-d26",
    runId: "astra-castle-n10-01",
    day: 26,
    modelDisplay: "GPT-6.2 Astra",
    agents: 10,
    awakeCount: 10,
    regimeLabel: "Accelerating · 26.6×",
    headline: "10-agent accelerating city: four distinct hubs at mid-Act I",
    summary:
      "At N=10, Agent-9 leads direct messages while ranking near the bottom of the policy web (#9.5). Agent-5 executes 55 automated units with zero hand transfers, while Agent-10 anchors 13 sensing dependencies.",
    activity: {
      talkDmEdges: 7,
      talkBcast: 0,
      talkPosts: 1,
      policyWebEdges: 16,
      policyWebStaticEdges: 3,
      policyWebRuntimeEvents: 20,
      directTradeTransfers: 3,
      directTradeUnits: 58,
      autoTradeTransfers: 9,
      autoTradeUnits: 106,
    },
    seats: buildSeatsFromVectors({
      n: 10,
      talkDm: [2, 0, 1, 1, 2, 0, 1, 1, 4, 2],
      talkAll: [2, 0, 1, 1, 2, 0, 1, 1, 5, 2],
      policyWeb: [2, 1, 3, 4, 10, 3, 4, 5, 1, 13],
      policyWebIn: [2, 1, 1, 1, 8, 3, 2, 2, 0, 3],
      policyWebOut: [0, 0, 2, 3, 2, 0, 2, 3, 1, 10],
      directTrade: [24, 26, 32, 0, 0, 0, 26, 8, 0, 0],
      directTradeCnt: [1, 1, 2, 0, 0, 0, 1, 1, 0, 0],
      autoTrade: [17, 8, 9, 6, 55, 14, 34, 8, 18, 43],
      autoTradeCnt: [1, 1, 2, 1, 4, 1, 2, 1, 1, 4],
      wealth: [1164, 1230, 1504, 1164, 1246, 1164, 1194, 818, 1170, 1021],
      awake: [true, true, true, true, true, true, true, true, true, true],
    }),
  },
];

/** 1-based average descending ranks (exact match with `average_ranks_desc` in analyze_s7_quarterly_findings.py). */
export function averageRanksDesc(values: readonly number[]): number[] {
  const indexed = values
    .map((v, idx) => ({ v, idx }))
    .sort((a, b) => b.v - a.v || a.idx - b.idx);
  const ranks = new Array<number>(values.length).fill(0);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1]!.v === indexed[i]!.v) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k]!.idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

/** Exact Spearman rank correlation coefficient with average-rank tie handling (rounded to 3 decimals). */
export function computeSpearmanRho(x: readonly number[], y: readonly number[]): number | null {
  if (x.length < 3 || x.length !== y.length) return null;
  const uniqueX = new Set(x);
  const uniqueY = new Set(y);
  if (uniqueX.size <= 1 || uniqueY.size <= 1) return null;

  const rx = averageRanksDesc(x);
  const ry = averageRanksDesc(y);
  const mx = rx.reduce((s, v) => s + v, 0) / rx.length;
  const my = ry.reduce((s, v) => s + v, 0) / ry.length;

  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    const ax = rx[i]! - mx;
    const ay = ry[i]! - my;
    num += ax * ay;
    dx += ax * ax;
    dy += ay * ay;
  }
  if (dx <= 0 || dy <= 0) return null;
  const rho = num / Math.sqrt(dx * dy);
  return Math.round(rho * 1000) / 1000;
}

function layerValueOf(seat: SeatLayerMetrics, layerId: NetworkLayerId): number {
  if (layerId === "talk") return seat.talk;
  if (layerId === "directTrade") return seat.directTrade;
  if (layerId === "autoTrade") return seat.autoTrade;
  return seat.policyWeb;
}

function layerSecondaryCountOf(seat: SeatLayerMetrics, layerId: NetworkLayerId): number | undefined {
  if (layerId === "directTrade") return seat.directTradeCount;
  if (layerId === "autoTrade") return seat.autoTradeCount;
  return undefined;
}

/** Pure analyzer computing ranked columns, distinct hub counts, cross-layer seat profiles, and 4x4 Spearman matrix. */
export function analyzeShowcaseDay(showcase: NetworkShowcaseDay): AnalyzedShowcaseDay {
  const vectorsByLayer: Record<NetworkLayerId, number[]> = {
    talk: showcase.seats.map((s) => s.talk),
    directTrade: showcase.seats.map((s) => s.directTrade),
    autoTrade: showcase.seats.map((s) => s.autoTrade),
    policyWeb: showcase.seats.map((s) => s.policyWeb),
  };

  const ranksByLayer: Record<NetworkLayerId, number[]> = {
    talk: averageRanksDesc(vectorsByLayer.talk),
    directTrade: averageRanksDesc(vectorsByLayer.directTrade),
    autoTrade: averageRanksDesc(vectorsByLayer.autoTrade),
    policyWeb: averageRanksDesc(vectorsByLayer.policyWeb),
  };

  const columns: LayerColumnData[] = NETWORK_LAYERS.map((layer) => {
    const rawVals = vectorsByLayer[layer.id];
    const avgRanks = ranksByLayer[layer.id];
    const maxVal = Math.max(0, ...rawVals);

    const ordered = showcase.seats
      .map((s, idx) => ({
        seat: s,
        value: layerValueOf(s, layer.id),
        avgRank: avgRanks[idx]!,
      }))
      .sort((a, b) => b.value - a.value || a.seat.seatIndex - b.seat.seatIndex);

    const top = ordered[0]!;
    const second = ordered[1];
    const topHubTieFree = top.value > 0 && (!second || top.value > second.value);

    const ranked: RankedSeatEntry[] = ordered.map((item, pos) => ({
      seat: item.seat.seat,
      seatIndex: item.seat.seatIndex,
      houseColor: item.seat.houseColor,
      awake: item.seat.awake,
      value: item.value,
      secondaryCount: layerSecondaryCountOf(item.seat, layer.id),
      position: pos + 1,
      avgRank: item.avgRank,
      relShare: maxVal > 0 ? item.value / maxVal : 0,
      isTopHub: pos === 0 && item.value > 0,
    }));

    return {
      layer,
      topHubSeat: top.seat.seat,
      topHubValue: top.value,
      topHubTieFree,
      topHubAwake: top.seat.awake,
      ranked,
    };
  });

  const topHubSet = new Set(columns.map((c) => c.topHubSeat));
  const distinctTopHubCount = topHubSet.size;
  const allTieFree = columns.every((c) => c.topHubTieFree);

  const spearmanMatrix = {} as Record<NetworkLayerId, Record<NetworkLayerId, number | null>>;
  for (const a of NETWORK_LAYERS) {
    spearmanMatrix[a.id] = {} as Record<NetworkLayerId, number | null>;
    for (const b of NETWORK_LAYERS) {
      spearmanMatrix[a.id][b.id] =
        a.id === b.id ? 1 : computeSpearmanRho(vectorsByLayer[a.id], vectorsByLayer[b.id]);
    }
  }

  const posByLayerSeat = new Map<string, number>();
  for (const col of columns) {
    for (const r of col.ranked) {
      posByLayerSeat.set(`${col.layer.id}|${r.seat}`, r.position);
    }
  }

  const seatProfiles = new Map<string, SeatCrossLayerProfile>();
  for (let i = 0; i < showcase.seats.length; i++) {
    const s = showcase.seats[i]!;
    const byLayer = {} as Record<
      NetworkLayerId,
      { value: number; avgRank: number; position: number; isTopHub: boolean }
    >;
    for (const col of columns) {
      const value = layerValueOf(s, col.layer.id);
      const pos = posByLayerSeat.get(`${col.layer.id}|${s.seat}`) ?? i + 1;
      byLayer[col.layer.id] = {
        value,
        avgRank: ranksByLayer[col.layer.id][i]!,
        position: pos,
        isTopHub: col.topHubSeat === s.seat && value > 0,
      };
    }
    seatProfiles.set(s.seat, {
      seat: s.seat,
      seatIndex: s.seatIndex,
      houseColor: s.houseColor,
      awake: s.awake,
      wealth: s.wealth,
      byLayer,
    });
  }

  return {
    showcase,
    columns,
    distinctTopHubCount,
    allTieFree,
    spearmanMatrix,
    seatProfiles,
  };
}

/** Build a symmetric 4x4 lookup matrix from corpus-wide pairwise median Spearman stats. */
export function buildCorpusSpearmanMatrix(
  benchmark: CorpusDivergenceSummary = CORPUS_DIVERGENCE_BENCHMARK,
): Readonly<Record<NetworkLayerId, Readonly<Record<NetworkLayerId, SpearmanPairStat | null>>>> {
  const mat = {} as Record<NetworkLayerId, Record<NetworkLayerId, SpearmanPairStat | null>>;
  for (const a of NETWORK_LAYERS) {
    mat[a.id] = {} as Record<NetworkLayerId, SpearmanPairStat | null>;
    for (const b of NETWORK_LAYERS) {
      mat[a.id][b.id] = a.id === b.id ? { layerA: a.id, layerB: b.id, rho: 1 } : null;
    }
  }
  for (const pair of benchmark.corpusSpearman) {
    mat[pair.layerA][pair.layerB] = pair;
    mat[pair.layerB][pair.layerA] = {
      layerA: pair.layerB,
      layerB: pair.layerA,
      rho: pair.rho,
      iqr: pair.iqr,
      n: pair.n,
    };
  }
  return mat;
}
