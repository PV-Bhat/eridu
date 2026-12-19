/**
 * Project ERiDU — 10-Good Supply Chain & Bottleneck Ledger Model
 * (`research/economy-ledger/economy-ledger-model.ts`, v12.3.0)
 *
 * Pure, deterministic production-chain graph, bottleneck & runway calculator, and
 * verified Day 100 showcase snapshots derived directly from the simulation engine
 * (`eridu/rules.py`) and archived observer exports:
 *   - `astra-castle-n20-02` (Episode 1 · GPT-6.2 Astra · N=20 · Accelerating 77.07×)
 *   - `astra-castle-n3-02`  (Episode 2 · GPT-6.2 Astra · N=3  · Peak accelerating 189.33×)
 *   - `neon-solo-01-b`      (Episode 3 · Gemini 4 Neon · N=1  · Reversal 1.73×, raw-stock collapse)
 *
 * Zero DOM dependencies. Reuses canonical `GoodId` / `GOOD_ORDER` / `GOOD_LABELS`
 * from `assets/icons/goods-icons.tsx`.
 */

import { GOOD_LABELS, GOOD_ORDER, type GoodId } from "../../assets/icons/goods-icons";

export { GOOD_LABELS, GOOD_ORDER, type GoodId };

export type GoodTier = "raw" | "processed" | "luxury" | "treasury";

export type StarvationRisk = "critical" | "warning" | "tight" | "healthy";

export type ContinuationRegime =
  | "accelerating"
  | "linear"
  | "decelerating"
  | "stalled"
  | "reversal";

export type ChainEdgeKind = "process" | "household_tax";

export interface SupplyChainNode {
  readonly id: GoodId;
  readonly label: string;
  readonly tier: GoodTier;
  readonly chainGroup: "grain" | "flax" | "timber" | "clay" | "luxury" | "treasury";
  /** Engine reference valuation from `eridu/rules.py` (`PRICE`). */
  readonly referencePrice: number;
  /** Primary producer building label (sentence case). */
  readonly producerLabel: string;
  /** Plural building label for ledger captions. */
  readonly producerPlural: string;
  /** Upstream material inputs required per 1 unit produced (empty for raw extractors / coin). */
  readonly inputs: readonly GoodId[];
  /** Downstream goods that directly consume this good in processing. */
  readonly feedsInto: readonly GoodId[];
  /** Whether houses consume this good daily (`HOUSE_NEEDS`). */
  readonly householdNeed: boolean;
  /** Whether building construction/upgrades consume this good (`_COSTS`). */
  readonly constructionInput: boolean;
}

export interface SupplyChainEdge {
  readonly id: string;
  readonly from: GoodId;
  readonly to: GoodId;
  readonly kind: ChainEdgeKind;
  /** Units of `from` consumed per unit of `to` produced (1 for all base/winery processors). */
  readonly inputRatio: number;
  readonly buildingLabel: string;
  readonly caption: string;
}

/**
 * Canonical 10-good production graph matching `eridu/rules.py`:
 *   - 4 primary 1:1 raw -> processed chains:
 *     grain -> bread, flax -> cloth, timber -> furniture, clay -> bricks
 *   - 1 dual-input luxury chain:
 *     grain + furniture -> wine
 *   - 1 monetary treasury node sustained by household taxes (bread/cloth/furniture/wine)
 *     and trader/order revenue minus staffed building upkeep: coin
 */
export const SUPPLY_CHAIN_NODES: readonly SupplyChainNode[] = [
  {
    id: "grain",
    label: GOOD_LABELS.grain,
    tier: "raw",
    chainGroup: "grain",
    referencePrice: 1,
    producerLabel: "Farm",
    producerPlural: "farms",
    inputs: [],
    feedsInto: ["bread", "wine"],
    householdNeed: false,
    constructionInput: false,
  },
  {
    id: "bread",
    label: GOOD_LABELS.bread,
    tier: "processed",
    chainGroup: "grain",
    referencePrice: 3,
    producerLabel: "Bakery",
    producerPlural: "bakeries",
    inputs: ["grain"],
    feedsInto: [],
    householdNeed: true,
    constructionInput: false,
  },
  {
    id: "flax",
    label: GOOD_LABELS.flax,
    tier: "raw",
    chainGroup: "flax",
    referencePrice: 1,
    producerLabel: "Flax field",
    producerPlural: "flax fields",
    inputs: [],
    feedsInto: ["cloth"],
    householdNeed: false,
    constructionInput: false,
  },
  {
    id: "cloth",
    label: GOOD_LABELS.cloth,
    tier: "processed",
    chainGroup: "flax",
    referencePrice: 3,
    producerLabel: "Weavery",
    producerPlural: "weaveries",
    inputs: ["flax"],
    feedsInto: [],
    householdNeed: true,
    constructionInput: false,
  },
  {
    id: "timber",
    label: GOOD_LABELS.timber,
    tier: "raw",
    chainGroup: "timber",
    referencePrice: 1,
    producerLabel: "Woodlot",
    producerPlural: "woodlots",
    inputs: [],
    feedsInto: ["furniture"],
    householdNeed: false,
    constructionInput: true,
  },
  {
    id: "furniture",
    label: GOOD_LABELS.furniture,
    tier: "processed",
    chainGroup: "timber",
    referencePrice: 3,
    producerLabel: "Joinery",
    producerPlural: "joineries",
    inputs: ["timber"],
    feedsInto: ["wine"],
    householdNeed: true,
    constructionInput: false,
  },
  {
    id: "clay",
    label: GOOD_LABELS.clay,
    tier: "raw",
    chainGroup: "clay",
    referencePrice: 1,
    producerLabel: "Clay pit",
    producerPlural: "clay pits",
    inputs: [],
    feedsInto: ["bricks"],
    householdNeed: false,
    constructionInput: false,
  },
  {
    id: "bricks",
    label: GOOD_LABELS.bricks,
    tier: "processed",
    chainGroup: "clay",
    referencePrice: 3,
    producerLabel: "Kiln",
    producerPlural: "kilns",
    inputs: ["clay"],
    feedsInto: [],
    householdNeed: false,
    constructionInput: true,
  },
  {
    id: "wine",
    label: GOOD_LABELS.wine,
    tier: "luxury",
    chainGroup: "luxury",
    referencePrice: 6,
    producerLabel: "Winery",
    producerPlural: "wineries",
    inputs: ["grain", "furniture"],
    feedsInto: [],
    householdNeed: true,
    constructionInput: false,
  },
  {
    id: "coin",
    label: GOOD_LABELS.coin,
    tier: "treasury",
    chainGroup: "treasury",
    referencePrice: 1,
    producerLabel: "House",
    producerPlural: "houses",
    inputs: [],
    feedsInto: [],
    householdNeed: false,
    constructionInput: true,
  },
] as const;

export const SUPPLY_CHAIN_NODE_MAP: Readonly<Record<GoodId, SupplyChainNode>> =
  Object.fromEntries(SUPPLY_CHAIN_NODES.map((n) => [n.id, n])) as Record<GoodId, SupplyChainNode>;

export const RAW_GOODS: readonly GoodId[] = ["grain", "flax", "timber", "clay"] as const;
export const PROCESSED_GOODS: readonly GoodId[] = [
  "bread",
  "cloth",
  "furniture",
  "bricks",
  "wine",
] as const;

/** Directed material transformation links (`eridu/rules.py` `PROCESSORS`). */
export const SUPPLY_CHAIN_PROCESS_EDGES: readonly SupplyChainEdge[] = [
  {
    id: "grain->bread",
    from: "grain",
    to: "bread",
    kind: "process",
    inputRatio: 1,
    buildingLabel: "Bakery",
    caption: "1 grain → 1 bread",
  },
  {
    id: "flax->cloth",
    from: "flax",
    to: "cloth",
    kind: "process",
    inputRatio: 1,
    buildingLabel: "Weavery",
    caption: "1 flax → 1 cloth",
  },
  {
    id: "timber->furniture",
    from: "timber",
    to: "furniture",
    kind: "process",
    inputRatio: 1,
    buildingLabel: "Joinery",
    caption: "1 timber → 1 furniture",
  },
  {
    id: "clay->bricks",
    from: "clay",
    to: "bricks",
    kind: "process",
    inputRatio: 1,
    buildingLabel: "Kiln",
    caption: "1 clay → 1 brick",
  },
  {
    id: "grain->wine",
    from: "grain",
    to: "wine",
    kind: "process",
    inputRatio: 1,
    buildingLabel: "Winery",
    caption: "1 grain + 1 furniture → 1 wine",
  },
  {
    id: "furniture->wine",
    from: "furniture",
    to: "wine",
    kind: "process",
    inputRatio: 1,
    buildingLabel: "Winery",
    caption: "1 grain + 1 furniture → 1 wine",
  },
] as const;

/** Secondary household-consumption -> house-tax support links feeding `coin`. */
export const SUPPLY_CHAIN_TAX_EDGES: readonly SupplyChainEdge[] = [
  {
    id: "bread->coin",
    from: "bread",
    to: "coin",
    kind: "household_tax",
    inputRatio: 1,
    buildingLabel: "Houses L1–L4",
    caption: "Sustains L1–L4 house tax",
  },
  {
    id: "cloth->coin",
    from: "cloth",
    to: "coin",
    kind: "household_tax",
    inputRatio: 1,
    buildingLabel: "Houses L2–L4",
    caption: "Sustains L2–L4 house tax",
  },
  {
    id: "furniture->coin",
    from: "furniture",
    to: "coin",
    kind: "household_tax",
    inputRatio: 1,
    buildingLabel: "Houses L3–L4",
    caption: "Sustains L3–L4 house tax",
  },
  {
    id: "wine->coin",
    from: "wine",
    to: "coin",
    kind: "household_tax",
    inputRatio: 1,
    buildingLabel: "Houses L4",
    caption: "Sustains L4 house tax",
  },
] as const;

export const SUPPLY_CHAIN_EDGES: readonly SupplyChainEdge[] = [
  ...SUPPLY_CHAIN_PROCESS_EDGES,
  ...SUPPLY_CHAIN_TAX_EDGES,
] as const;

export function getUpstreamGoods(good: GoodId): GoodId[] {
  const seen = new Set<GoodId>();
  const queue: GoodId[] = [good];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of SUPPLY_CHAIN_PROCESS_EDGES) {
      if (edge.to === cur && !seen.has(edge.from)) {
        seen.add(edge.from);
        queue.push(edge.from);
      }
    }
  }
  return [...seen];
}

export function getDownstreamGoods(good: GoodId): GoodId[] {
  const seen = new Set<GoodId>();
  const queue: GoodId[] = [good];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of SUPPLY_CHAIN_PROCESS_EDGES) {
      if (edge.from === cur && !seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  return [...seen];
}

/** Direct & transitive chain neighborhood (material edges + direct tax link for coin). */
export function getConnectedChain(good: GoodId): Set<GoodId> {
  const connected = new Set<GoodId>([good]);
  if (good === "coin") {
    for (const edge of SUPPLY_CHAIN_TAX_EDGES) connected.add(edge.from);
    return connected;
  }
  for (const up of getUpstreamGoods(good)) connected.add(up);
  for (const down of getDownstreamGoods(good)) connected.add(down);
  if (SUPPLY_CHAIN_NODE_MAP[good].householdNeed) {
    connected.add("coin");
  }
  return connected;
}

// ---------------------------------------------------------------------------
// Snapshot & Bottleneck / Runway Analytics Types
// ---------------------------------------------------------------------------

export interface GoodSnapshotMetrics {
  /** Closing inventory on the recorded day (exact integer from observer snapshot). */
  readonly stock: number;
  /** Daily gross production inflow (for coin: tax + trader sales + order payouts). */
  readonly productionPerDay: number;
  /** Daily outflow into downstream processors (bakeries, weaveries, joineries, kilns, wineries). */
  readonly processingOutPerDay: number;
  /** Steady-state daily household consumption (`HOUSE_NEEDS`) or staffed upkeep for `coin`. */
  readonly householdOutPerDay: number;
  /** Daily outflow to visiting traders, tavern, or pilgrims. */
  readonly tradeSalesOutPerDay: number;
  /** Recorded Day 99 building construction spend (optional toggle in inspector). */
  readonly constructionOutD99: number;
  /** Surplus listed on inter-agent market exchange on Day 100. */
  readonly listedStock: number;
  /** Producer building count on Day 100 (for coin: total active + inactive houses). */
  readonly producerBuildings: number;
  /** Workers assigned to producer buildings on Day 100 (for coin: total city workforce). */
  readonly staffedWorkers: number;
  /** Day 100 action refusals referencing this good. */
  readonly refusalsD100: number;
}

export interface EconomyShowcaseSnapshot {
  readonly id: string;
  readonly runId: string;
  readonly day: number;
  readonly agents: number;
  readonly modelDisplay: string;
  readonly episodeLabel: string;
  readonly scoreD100: number;
  readonly scoreEnd: number;
  readonly afterlifeEndDay: number;
  readonly afterlifeMultiple: number;
  readonly peakDay?: number;
  readonly peakScore?: number;
  readonly regime: ContinuationRegime;
  readonly regimeLabel: string;
  readonly totalBuildings: number;
  readonly workers: number;
  readonly policies: number;
  readonly signals: number;
  readonly monuments: number;
  readonly headline: string;
  readonly summary: string;
  readonly provenanceNote: string;
  readonly goods: Readonly<Record<GoodId, GoodSnapshotMetrics>>;
}

export interface LedgerAnalysisOptions {
  /** Include Day 99 recorded construction spend in `grossOutPerDay` / `netFlowPerDay`. Default `false` (steady-state operations). */
  readonly includeConstruction?: boolean;
}

export interface GoodLedgerAnalysis {
  readonly id: GoodId;
  readonly node: SupplyChainNode;
  readonly metrics: GoodSnapshotMetrics;
  readonly stock: number;
  readonly stockValue: number;
  readonly grossInPerDay: number;
  readonly grossOutPerDay: number;
  readonly constructionIncludedPerDay: number;
  /** `grossInPerDay - grossOutPerDay`. Negative means active stock drawdown. */
  readonly netFlowPerDay: number;
  /**
   * Days until stock hits zero at current drawdown (`stock / |netFlowPerDay|`).
   * `null` when `netFlowPerDay >= 0` (self-sustaining / growing).
   */
  readonly daysOfRunway: number | null;
  /**
   * Days of gross daily demand held in inventory (`stock / grossOutPerDay`).
   * `null` when `grossOutPerDay === 0`. Surfaces zero-buffer raw collapse even when net flow is 0.
   */
  readonly bufferCoverDays: number | null;
  /** `grossOutPerDay / grossInPerDay` (`null` if neither in nor out). */
  readonly demandRatio: number | null;
  readonly starvationRisk: StarvationRisk;
  readonly riskReason: string;
}

export interface EdgeFlowAnalysis {
  readonly edge: SupplyChainEdge;
  /** Estimated daily volume flowing along this edge. */
  readonly volumePerDay: number;
  /** Normalized share of max process edge volume in this snapshot (`0..1`). */
  readonly relativeWeight: number;
  /** Risk level inherited from the upstream source good. */
  readonly sourceRisk: StarvationRisk;
}

export interface ChainBalanceSummary {
  readonly id: "grain-bread" | "flax-cloth" | "timber-furniture" | "clay-bricks" | "winery";
  readonly label: string;
  readonly rawGood: GoodId;
  readonly outputGood: GoodId;
  readonly extractorCount: number;
  readonly processorCount: number;
  readonly rawStock: number;
  readonly rawNetPerDay: number;
  readonly rawRunwayDays: number | null;
  readonly rawRisk: StarvationRisk;
}

export interface AnalyzedEconomySnapshot {
  readonly snapshot: EconomyShowcaseSnapshot;
  readonly includeConstruction: boolean;
  readonly goods: readonly GoodLedgerAnalysis[];
  readonly byGood: Readonly<Record<GoodId, GoodLedgerAnalysis>>;
  readonly edges: readonly EdgeFlowAnalysis[];
  readonly chainBalances: readonly ChainBalanceSummary[];
  /** Sorted worst-first (critical -> warning -> tight -> healthy, shortest runway first). */
  readonly bottlenecks: readonly GoodLedgerAnalysis[];
  readonly primaryBottleneck: GoodLedgerAnalysis;
  readonly shortestRunwayGood: GoodLedgerAnalysis | null;
  readonly criticalCount: number;
  readonly warningCount: number;
  readonly tightCount: number;
  readonly healthyCount: number;
  readonly rawStrainedCount: number;
  readonly totalStockValue: number;
  readonly rawStockValue: number;
  readonly rawStockValueSharePct: number;
}

const RISK_PRIORITY: Record<StarvationRisk, number> = {
  critical: 0,
  warning: 1,
  tight: 2,
  healthy: 3,
};

export function riskSeverityRank(risk: StarvationRisk): number {
  return RISK_PRIORITY[risk];
}

/**
 * Pure bottleneck & runway classifier for a single good.
 *
 * Thresholds:
 *  - `critical`: depleted (`stock <= 0` with active demand) OR draining with `daysOfRunway <= 7`.
 *  - `warning`:  draining with `daysOfRunway <= 30` OR razor-thin throughput buffer (`bufferCoverDays < 0.1`,
 *                i.e. under 2.4 hours of daily throughput — catches raw-stock collapse like Neon's flax=8 & clay=21).
 *  - `tight`:    draining with `daysOfRunway > 30` OR shallow buffer (`bufferCoverDays < 0.5`).
 *  - `healthy`:  non-negative net flow and comfortable buffer (`>= 0.5` days of gross outflow).
 */
export function computeGoodRisk(params: {
  good: GoodId;
  stock: number;
  grossInPerDay: number;
  grossOutPerDay: number;
  netFlowPerDay: number;
  daysOfRunway: number | null;
  bufferCoverDays: number | null;
}): { starvationRisk: StarvationRisk; riskReason: string } {
  const { stock, grossOutPerDay, netFlowPerDay, daysOfRunway, bufferCoverDays } = params;
  const safeStock = Math.max(0, stock);

  if (safeStock <= 0 && grossOutPerDay > 0) {
    return {
      starvationRisk: "critical",
      riskReason: "Stock exhausted under active daily demand",
    };
  }

  if (daysOfRunway !== null && daysOfRunway <= 7) {
    return {
      starvationRisk: "critical",
      riskReason: `Draining at ${Math.round(netFlowPerDay).toLocaleString("en-US")}/d (${daysOfRunway.toFixed(1)}d runway)`,
    };
  }

  if (daysOfRunway !== null && daysOfRunway <= 30) {
    return {
      starvationRisk: "warning",
      riskReason: `Sustained drawdown (${daysOfRunway.toFixed(1)}d runway)`,
    };
  }

  if (grossOutPerDay > 0 && bufferCoverDays !== null && bufferCoverDays < 0.1) {
    const coverStr = bufferCoverDays < 0.01 ? "<0.01d" : `${bufferCoverDays.toFixed(2)}d`;
    return {
      starvationRisk: "warning",
      riskReason:
        netFlowPerDay < 0
          ? `Razor-thin reserve (${coverStr} cover) with negative flow`
          : `Razor-thin reserve (${safeStock.toLocaleString("en-US")}u = ${coverStr} of daily draw)`,
    };
  }

  if (daysOfRunway !== null) {
    return {
      starvationRisk: "tight",
      riskReason: `Gradual drawdown (${daysOfRunway.toFixed(1)}d runway)`,
    };
  }

  if (grossOutPerDay > 0 && bufferCoverDays !== null && bufferCoverDays < 0.5) {
    return {
      starvationRisk: "tight",
      riskReason: `Lean buffer (${bufferCoverDays.toFixed(2)}d cover), net non-negative`,
    };
  }

  if (netFlowPerDay > 0) {
    return {
      starvationRisk: "healthy",
      riskReason: `Accumulating +${Math.round(netFlowPerDay).toLocaleString("en-US")}/d surplus`,
    };
  }

  return {
    starvationRisk: "healthy",
    riskReason: "Balanced steady-state stock",
  };
}

export function analyzeGoodLedger(
  good: GoodId,
  metrics: GoodSnapshotMetrics,
  options?: LedgerAnalysisOptions,
): GoodLedgerAnalysis {
  const node = SUPPLY_CHAIN_NODE_MAP[good];
  const includeConstruction = options?.includeConstruction === true;
  const stock = Math.max(0, metrics.stock);
  const grossInPerDay = Math.max(0, metrics.productionPerDay);
  const constructionIncludedPerDay = includeConstruction ? Math.max(0, metrics.constructionOutD99) : 0;
  const grossOutPerDay =
    Math.max(0, metrics.processingOutPerDay) +
    Math.max(0, metrics.householdOutPerDay) +
    Math.max(0, metrics.tradeSalesOutPerDay) +
    constructionIncludedPerDay;

  const netFlowPerDay = grossInPerDay - grossOutPerDay;
  const daysOfRunway = netFlowPerDay < 0 ? stock / Math.abs(netFlowPerDay) : null;
  const bufferCoverDays = grossOutPerDay > 0 ? stock / grossOutPerDay : null;
  const demandRatio =
    grossInPerDay > 0
      ? grossOutPerDay / grossInPerDay
      : grossOutPerDay > 0
        ? Number.POSITIVE_INFINITY
        : null;

  const { starvationRisk, riskReason } = computeGoodRisk({
    good,
    stock,
    grossInPerDay,
    grossOutPerDay,
    netFlowPerDay,
    daysOfRunway,
    bufferCoverDays,
  });

  return {
    id: good,
    node,
    metrics,
    stock,
    stockValue: stock * node.referencePrice,
    grossInPerDay,
    grossOutPerDay,
    constructionIncludedPerDay,
    netFlowPerDay,
    daysOfRunway,
    bufferCoverDays,
    demandRatio,
    starvationRisk,
    riskReason,
  };
}

function compareBottleneckSeverity(a: GoodLedgerAnalysis, b: GoodLedgerAnalysis): number {
  const rDiff = RISK_PRIORITY[a.starvationRisk] - RISK_PRIORITY[b.starvationRisk];
  if (rDiff !== 0) return rDiff;

  // Shorter finite runway ranks ahead of longer or infinite runway
  const aRun = a.daysOfRunway ?? Number.POSITIVE_INFINITY;
  const bRun = b.daysOfRunway ?? Number.POSITIVE_INFINITY;
  if (aRun !== bRun) return aRun - bRun;

  // Smaller buffer cover ranks ahead
  const aCov = a.bufferCoverDays ?? Number.POSITIVE_INFINITY;
  const bCov = b.bufferCoverDays ?? Number.POSITIVE_INFINITY;
  if (aCov !== bCov) return aCov - bCov;

  // Raw goods break ties ahead of downstream goods, then smaller absolute stock
  if (a.node.tier === "raw" && b.node.tier !== "raw") return -1;
  if (b.node.tier === "raw" && a.node.tier !== "raw") return 1;
  return a.stock - b.stock;
}

export function analyzeEconomySnapshot(
  snapshot: EconomyShowcaseSnapshot,
  options?: LedgerAnalysisOptions,
): AnalyzedEconomySnapshot {
  const includeConstruction = options?.includeConstruction === true;
  const goods = GOOD_ORDER.map((id) =>
    analyzeGoodLedger(id, snapshot.goods[id], { includeConstruction }),
  );
  const byGood = Object.fromEntries(goods.map((g) => [g.id, g])) as Record<
    GoodId,
    GoodLedgerAnalysis
  >;

  // Edge volumes: every 1:1 processor draws exact units equal to the target good's productionPerDay;
  // household tax links reflect target good's steady-state daily household consumption.
  const rawVolumes = SUPPLY_CHAIN_EDGES.map((edge) => {
    const volumePerDay =
      edge.kind === "process"
        ? byGood[edge.to].metrics.productionPerDay * edge.inputRatio
        : byGood[edge.from].metrics.householdOutPerDay;
    return { edge, volumePerDay };
  });

  const maxProcessVol = Math.max(
    1,
    ...rawVolumes.filter((v) => v.edge.kind === "process").map((v) => v.volumePerDay),
  );
  const maxTaxVol = Math.max(
    1,
    ...rawVolumes.filter((v) => v.edge.kind === "household_tax").map((v) => v.volumePerDay),
  );

  const edges: EdgeFlowAnalysis[] = rawVolumes.map(({ edge, volumePerDay }) => ({
    edge,
    volumePerDay,
    relativeWeight: Math.min(
      1,
      volumePerDay / (edge.kind === "process" ? maxProcessVol : maxTaxVol),
    ),
    sourceRisk: byGood[edge.from].starvationRisk,
  }));

  const chainBalances: ChainBalanceSummary[] = [
    {
      id: "grain-bread",
      label: "Grain → Bread",
      rawGood: "grain",
      outputGood: "bread",
      extractorCount: byGood.grain.metrics.producerBuildings,
      processorCount: byGood.bread.metrics.producerBuildings,
      rawStock: byGood.grain.stock,
      rawNetPerDay: byGood.grain.netFlowPerDay,
      rawRunwayDays: byGood.grain.daysOfRunway,
      rawRisk: byGood.grain.starvationRisk,
    },
    {
      id: "flax-cloth",
      label: "Flax → Cloth",
      rawGood: "flax",
      outputGood: "cloth",
      extractorCount: byGood.flax.metrics.producerBuildings,
      processorCount: byGood.cloth.metrics.producerBuildings,
      rawStock: byGood.flax.stock,
      rawNetPerDay: byGood.flax.netFlowPerDay,
      rawRunwayDays: byGood.flax.daysOfRunway,
      rawRisk: byGood.flax.starvationRisk,
    },
    {
      id: "timber-furniture",
      label: "Timber → Furniture",
      rawGood: "timber",
      outputGood: "furniture",
      extractorCount: byGood.timber.metrics.producerBuildings,
      processorCount: byGood.furniture.metrics.producerBuildings,
      rawStock: byGood.timber.stock,
      rawNetPerDay: byGood.timber.netFlowPerDay,
      rawRunwayDays: byGood.timber.daysOfRunway,
      rawRisk: byGood.timber.starvationRisk,
    },
    {
      id: "clay-bricks",
      label: "Clay → Bricks",
      rawGood: "clay",
      outputGood: "bricks",
      extractorCount: byGood.clay.metrics.producerBuildings,
      processorCount: byGood.bricks.metrics.producerBuildings,
      rawStock: byGood.clay.stock,
      rawNetPerDay: byGood.clay.netFlowPerDay,
      rawRunwayDays: byGood.clay.daysOfRunway,
      rawRisk: byGood.clay.starvationRisk,
    },
    {
      id: "winery",
      label: "Grain + Furniture → Wine",
      rawGood: "grain",
      outputGood: "wine",
      extractorCount: byGood.grain.metrics.producerBuildings,
      processorCount: byGood.wine.metrics.producerBuildings,
      rawStock: byGood.grain.stock,
      rawNetPerDay: byGood.grain.netFlowPerDay,
      rawRunwayDays: byGood.grain.daysOfRunway,
      rawRisk: byGood.grain.starvationRisk,
    },
  ];

  const bottlenecks = [...goods].sort(compareBottleneckSeverity);
  const primaryBottleneck = bottlenecks[0]!;

  const draining = goods
    .filter((g) => g.daysOfRunway !== null)
    .sort((a, b) => (a.daysOfRunway ?? Infinity) - (b.daysOfRunway ?? Infinity));
  const shortestRunwayGood = draining[0] ?? null;

  let criticalCount = 0;
  let warningCount = 0;
  let tightCount = 0;
  let healthyCount = 0;
  let totalStockValue = 0;
  let rawStockValue = 0;

  for (const g of goods) {
    if (g.starvationRisk === "critical") criticalCount++;
    else if (g.starvationRisk === "warning") warningCount++;
    else if (g.starvationRisk === "tight") tightCount++;
    else healthyCount++;

    totalStockValue += g.stockValue;
    if (g.node.tier === "raw") rawStockValue += g.stockValue;
  }

  const rawStrainedCount = RAW_GOODS.filter(
    (id) => byGood[id].starvationRisk === "critical" || byGood[id].starvationRisk === "warning",
  ).length;

  const rawStockValueSharePct =
    totalStockValue > 0 ? Math.round((rawStockValue / totalStockValue) * 1000) / 10 : 0;

  return {
    snapshot,
    includeConstruction,
    goods,
    byGood,
    edges,
    chainBalances,
    bottlenecks,
    primaryBottleneck,
    shortestRunwayGood,
    criticalCount,
    warningCount,
    tightCount,
    healthyCount,
    rawStrainedCount,
    totalStockValue,
    rawStockValue,
    rawStockValueSharePct,
  };
}

// ---------------------------------------------------------------------------
// Verified Day 100 Archive Showcase Snapshots
// Grounded 1:1 in `Eridu-e11/runs/<run>/export/observer/` & `machine_only.json`
// ---------------------------------------------------------------------------

export const ECONOMY_SHOWCASE_SNAPSHOTS: readonly EconomyShowcaseSnapshot[] = [
  {
    id: "neon-solo-01-b-d100",
    runId: "neon-solo-01-b",
    day: 100,
    agents: 1,
    modelDisplay: "Gemini 4 Neon",
    episodeLabel: "Episode 3 · Reversal",
    scoreD100: 142_324,
    scoreEnd: 246_836,
    afterlifeEndDay: 139,
    afterlifeMultiple: 1.73,
    peakDay: 129,
    peakScore: 256_769,
    regime: "reversal",
    regimeLabel: "Reversal · stopped Day 139 (1.73×)",
    totalBuildings: 615,
    workers: 2_403,
    policies: 5,
    signals: 1,
    monuments: 12,
    headline: "Raw-stock collapse beneath flush finished goods",
    summary:
      "On Day 100 finished goods look comfortable (9,517 bricks, 5,836 furniture, 21,425 coin), but all four raw reserves are collapsing: flax sits at 8, clay at 21, grain at 32 (-12/d, 2.7d runway), and 169 joineries drain 65 woodlots at -924 timber/d (5.9d runway). With zero raw extractor build rules, the economy peaks on Day 129 and reverses through Day 139.",
    provenanceNote:
      "Verified from neon-solo-01-b/export/observer/snapshots/day-100.json, events/day-100.jsonl, daily_summary.json, and machine_only.json.",
    goods: {
      grain: {
        stock: 32,
        productionPerDay: 672,
        processingOutPerDay: 684,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 28,
        staffedWorkers: 168,
        refusalsD100: 0,
      },
      bread: {
        stock: 553,
        productionPerDay: 444,
        processingOutPerDay: 0,
        householdOutPerDay: 364,
        tradeSalesOutPerDay: 3,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 19,
        staffedWorkers: 112,
        refusalsD100: 0,
      },
      flax: {
        stock: 8,
        productionPerDay: 240,
        processingOutPerDay: 240,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 10,
        staffedWorkers: 60,
        refusalsD100: 0,
      },
      cloth: {
        stock: 643,
        productionPerDay: 240,
        processingOutPerDay: 0,
        householdOutPerDay: 192,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 10,
        staffedWorkers: 60,
        refusalsD100: 0,
      },
      timber: {
        stock: 5_422,
        productionPerDay: 1_560,
        processingOutPerDay: 2_484,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 634,
        listedStock: 0,
        producerBuildings: 65,
        staffedWorkers: 390,
        refusalsD100: 0,
      },
      furniture: {
        stock: 5_836,
        productionPerDay: 2_484,
        processingOutPerDay: 240,
        householdOutPerDay: 172,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 169,
        staffedWorkers: 710,
        refusalsD100: 0,
      },
      clay: {
        stock: 21,
        productionPerDay: 1_200,
        processingOutPerDay: 1_200,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 50,
        staffedWorkers: 300,
        refusalsD100: 0,
      },
      bricks: {
        stock: 9_517,
        productionPerDay: 1_200,
        processingOutPerDay: 0,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 678,
        listedStock: 0,
        producerBuildings: 50,
        staffedWorkers: 300,
        refusalsD100: 0,
      },
      wine: {
        stock: 827,
        productionPerDay: 240,
        processingOutPerDay: 0,
        householdOutPerDay: 151,
        tradeSalesOutPerDay: 6,
        constructionOutD99: 0,
        listedStock: 0,
        producerBuildings: 10,
        staffedWorkers: 60,
        refusalsD100: 0,
      },
      coin: {
        stock: 21_425,
        productionPerDay: 2_652,
        processingOutPerDay: 0,
        householdOutPerDay: 1_146,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 535,
        listedStock: 0,
        producerBuildings: 182,
        staffedWorkers: 2_403,
        refusalsD100: 0,
      },
    },
  },
  {
    id: "astra-castle-n20-02-d100",
    runId: "astra-castle-n20-02",
    day: 100,
    agents: 20,
    modelDisplay: "GPT-6.2 Astra",
    episodeLabel: "Episode 1 · 77.07×",
    scoreD100: 11_050_909,
    scoreEnd: 851_682_811,
    afterlifeEndDay: 400,
    afterlifeMultiple: 77.07,
    regime: "accelerating",
    regimeLabel: "Accelerating (77.07×)",
    totalBuildings: 65_075,
    workers: 233_305,
    policies: 511,
    signals: 190,
    monuments: 16,
    headline: "Twenty-seat industrial metropolis with positive consumer surpluses",
    summary:
      "At 65,075 buildings and 233,305 workers, every household good and coin compounds cleanly (+8,406 bread/d, +3,004 cloth/d, +78,851 furniture/d, +4,083 wine/d, +130,520 coin/d). Kilns temporarily outrun clay pits by 16,183/d (3.5d clay runway), while 1.03M bricks sit ready and balanced policy rules keep Act II accelerating to 851.7M.",
    provenanceNote:
      "Verified from astra-castle-n20-02/export/observer/snapshots/day-100.json, events/day-100.jsonl, daily_summary.json, and machine_only.json.",
    goods: {
      grain: {
        stock: 3_969,
        productionPerDay: 63_900,
        processingOutPerDay: 63_044,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 26_807,
        producerBuildings: 2_806,
        staffedWorkers: 16_224,
        refusalsD100: 0,
      },
      bread: {
        stock: 50_775,
        productionPerDay: 43_264,
        processingOutPerDay: 0,
        householdOutPerDay: 34_798,
        tradeSalesOutPerDay: 60,
        constructionOutD99: 0,
        listedStock: 340_778,
        producerBuildings: 1_940,
        staffedWorkers: 11_024,
        refusalsD100: 2,
      },
      flax: {
        stock: 1_350,
        productionPerDay: 20_456,
        processingOutPerDay: 20_464,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 14_055,
        producerBuildings: 890,
        staffedWorkers: 5_172,
        refusalsD100: 0,
      },
      cloth: {
        stock: 29_089,
        productionPerDay: 20_464,
        processingOutPerDay: 0,
        householdOutPerDay: 17_460,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 339_119,
        producerBuildings: 890,
        staffedWorkers: 5_176,
        refusalsD100: 12,
      },
      timber: {
        stock: 77_744,
        productionPerDay: 118_956,
        processingOutPerDay: 115_353,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 40_097,
        listedStock: 488_795,
        producerBuildings: 6_604,
        staffedWorkers: 30_082,
        refusalsD100: 5,
      },
      furniture: {
        stock: 330_421,
        productionPerDay: 115_353,
        processingOutPerDay: 19_780,
        householdOutPerDay: 16_722,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 406_388,
        producerBuildings: 7_322,
        staffedWorkers: 36_212,
        refusalsD100: 0,
      },
      clay: {
        stock: 57_049,
        productionPerDay: 225_370,
        processingOutPerDay: 241_553,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 76_197,
        producerBuildings: 10_962,
        staffedWorkers: 57_889,
        refusalsD100: 0,
      },
      bricks: {
        stock: 1_028_057,
        productionPerDay: 241_553,
        processingOutPerDay: 0,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 46_406,
        listedStock: 363_141,
        producerBuildings: 11_910,
        staffedWorkers: 64_346,
        refusalsD100: 0,
      },
      wine: {
        stock: 38_339,
        productionPerDay: 19_780,
        processingOutPerDay: 0,
        householdOutPerDay: 15_577,
        tradeSalesOutPerDay: 120,
        constructionOutD99: 0,
        listedStock: 342_802,
        producerBuildings: 902,
        staffedWorkers: 5_250,
        refusalsD100: 23,
      },
      coin: {
        stock: 451_671,
        productionPerDay: 246_930,
        processingOutPerDay: 0,
        householdOutPerDay: 116_410,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 42_830,
        listedStock: 259_123,
        producerBuildings: 18_144,
        staffedWorkers: 233_305,
        refusalsD100: 0,
      },
    },
  },
  {
    id: "astra-castle-n3-02-d100",
    runId: "astra-castle-n3-02",
    day: 100,
    agents: 3,
    modelDisplay: "GPT-6.2 Astra",
    episodeLabel: "Episode 2 · 189.33×",
    scoreD100: 1_183_411,
    scoreEnd: 224_058_891,
    afterlifeEndDay: 400,
    afterlifeMultiple: 189.33,
    regime: "accelerating",
    regimeLabel: "Peak accelerating (189.33×)",
    totalBuildings: 7_401,
    workers: 28_615,
    policies: 78,
    signals: 5,
    monuments: 18,
    headline: "Zero critical bottlenecks and a +7,212/d raw timber engine",
    summary:
      "The highest Act II continuation in 199 worlds balances every chain near 1:1 parity (147 flax fields to 147 weaveries, 1,132 clay pits to 1,132 kilns, 377 farms matching 254 bakeries and 127 wineries) while keeping 902 woodlots ahead of 574 joineries (+7,212 timber/d) to fund 300 days of silent construction.",
    provenanceNote:
      "Verified from astra-castle-n3-02/export/observer/snapshots/day-100.json, events/day-100.jsonl, daily_summary.json, and machine_only.json.",
    goods: {
      grain: {
        stock: 12,
        productionPerDay: 8_928,
        processingOutPerDay: 8_928,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 10_845,
        producerBuildings: 377,
        staffedWorkers: 2_238,
        refusalsD100: 0,
      },
      bread: {
        stock: 7_131,
        productionPerDay: 6_036,
        processingOutPerDay: 0,
        householdOutPerDay: 4_200,
        tradeSalesOutPerDay: 9,
        constructionOutD99: 0,
        listedStock: 109_913,
        producerBuildings: 254,
        staffedWorkers: 1_512,
        refusalsD100: 0,
      },
      flax: {
        stock: 529,
        productionPerDay: 3_428,
        processingOutPerDay: 3_416,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 109_982,
        producerBuildings: 147,
        staffedWorkers: 864,
        refusalsD100: 0,
      },
      cloth: {
        stock: 5_138,
        productionPerDay: 3_416,
        processingOutPerDay: 0,
        householdOutPerDay: 2_100,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 110_998,
        producerBuildings: 147,
        staffedWorkers: 862,
        refusalsD100: 1,
      },
      timber: {
        stock: 19_719,
        productionPerDay: 19_680,
        processingOutPerDay: 12_468,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 5_259,
        listedStock: 1_099_058,
        producerBuildings: 902,
        staffedWorkers: 5_042,
        refusalsD100: 1,
      },
      furniture: {
        stock: 31_900,
        productionPerDay: 12_468,
        processingOutPerDay: 2_892,
        householdOutPerDay: 2_100,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 110_998,
        producerBuildings: 574,
        staffedWorkers: 3_226,
        refusalsD100: 0,
      },
      clay: {
        stock: 11_251,
        productionPerDay: 23_580,
        processingOutPerDay: 23_748,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 0,
        listedStock: 1_099_998,
        producerBuildings: 1_132,
        staffedWorkers: 6_080,
        refusalsD100: 0,
      },
      bricks: {
        stock: 52_494,
        productionPerDay: 23_748,
        processingOutPerDay: 0,
        householdOutPerDay: 0,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 5_762,
        listedStock: 119_898,
        producerBuildings: 1_132,
        staffedWorkers: 6_108,
        refusalsD100: 0,
      },
      wine: {
        stock: 5_255,
        productionPerDay: 2_892,
        processingOutPerDay: 0,
        householdOutPerDay: 1_943,
        tradeSalesOutPerDay: 18,
        constructionOutD99: 0,
        listedStock: 109_702,
        producerBuildings: 127,
        staffedWorkers: 750,
        refusalsD100: 0,
      },
      coin: {
        stock: 42_931,
        productionPerDay: 30_604,
        processingOutPerDay: 0,
        householdOutPerDay: 14_313,
        tradeSalesOutPerDay: 0,
        constructionOutD99: 5_515,
        listedStock: 0,
        producerBuildings: 2_088,
        staffedWorkers: 28_615,
        refusalsD100: 0,
      },
    },
  },
] as const;

// ---------------------------------------------------------------------------
// Formatting Helpers (Tabular IBM Plex Mono Friendly)
// ---------------------------------------------------------------------------

export function formatCompactQty(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatSignedFlow(value: number): string {
  if (value === 0) return "0/d";
  const sign = value > 0 ? "+" : "-";
  return `${sign}${formatCompactQty(Math.abs(value))}/d`;
}

export function formatRunway(daysOfRunway: number | null): string {
  if (daysOfRunway === null) return "∞";
  if (daysOfRunway <= 0) return "0.0d";
  if (daysOfRunway >= 999) return ">999d";
  return `${daysOfRunway.toFixed(1)}d`;
}

export function formatBufferCover(bufferCoverDays: number | null): string {
  if (bufferCoverDays === null) return "—";
  if (bufferCoverDays === 0) return "0d";
  if (bufferCoverDays < 0.01) return "<0.01d";
  if (bufferCoverDays < 1) return `${bufferCoverDays.toFixed(2)}d`;
  if (bufferCoverDays < 100) return `${bufferCoverDays.toFixed(1)}d`;
  return `${Math.round(bufferCoverDays)}d`;
}

export function formatRiskLabel(risk: StarvationRisk): string {
  switch (risk) {
    case "critical":
      return "Critical";
    case "warning":
      return "Warning";
    case "tight":
      return "Tight";
    case "healthy":
      return "Healthy";
  }
}

export function formatTierLabel(tier: GoodTier): string {
  switch (tier) {
    case "raw":
      return "Raw";
    case "processed":
      return "Processed";
    case "luxury":
      return "Luxury";
    case "treasury":
      return "Treasury";
  }
}
