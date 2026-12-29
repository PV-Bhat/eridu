/**
 * 100% source-verified Open ERiDU engine & Explorer facts for `/guide`.
 * Every number comes directly from `eridu/rules.py`, `eridu/engine.py`, `eridu/automation.py`,
 * `eridu/machine.py`, `eridu/traders.py`, and `viewer/src/prototype/index.tsx`.
 */

export type RawGood = "grain" | "flax" | "timber" | "clay";
export type ProcessedGood = "bread" | "cloth" | "furniture" | "bricks" | "wine";
export type GoodId = RawGood | ProcessedGood | "coin";

export const PRICES: Readonly<Record<GoodId, number>> = {
  grain: 1,
  flax: 1,
  timber: 1,
  clay: 1,
  bread: 3,
  cloth: 3,
  furniture: 3,
  bricks: 3,
  wine: 6,
  coin: 1,
};

export interface LevelStats {
  readonly level: 1 | 2 | 3;
  readonly slots: number;
  readonly rate: number;
  readonly upkeep: number;
  readonly extractorCost: string;
  readonly processorCost: string;
}

export const BUILDING_LEVELS: readonly LevelStats[] = [
  { level: 1, slots: 2, rate: 2, upkeep: 1, extractorCost: "3 timber, 1 bricks", processorCost: "3 timber, 2 bricks" },
  { level: 2, slots: 4, rate: 3, upkeep: 2, extractorCost: "4 timber, 4 bricks, 5 coin", processorCost: "5 timber, 6 bricks, 5 coin" },
  { level: 3, slots: 6, rate: 4, upkeep: 3, extractorCost: "6 timber, 8 bricks, 10 coin", processorCost: "8 timber, 10 bricks, 10 coin" },
];

export interface SupplyChain {
  readonly id: "grain" | "flax" | "timber" | "clay" | "wine";
  readonly label: string;
  readonly rawLabel: string;
  readonly rawGood: GoodId;
  readonly secondaryGood?: GoodId;
  readonly extractorId?: string;
  readonly extractorName?: string;
  readonly processorId: string;
  readonly processorName: string;
  readonly outputGood: ProcessedGood;
  readonly outputLabel: string;
  readonly castleUnlock?: number;
}

export const SUPPLY_CHAINS: readonly SupplyChain[] = [
  {
    id: "grain",
    label: "Grain",
    rawLabel: "Grain",
    rawGood: "grain",
    extractorId: "farm",
    extractorName: "Farm",
    processorId: "bakery",
    processorName: "Bakery",
    outputGood: "bread",
    outputLabel: "Bread",
  },
  {
    id: "flax",
    label: "Flax",
    rawLabel: "Flax",
    rawGood: "flax",
    extractorId: "flax-field",
    extractorName: "Flax Field",
    processorId: "weavery",
    processorName: "Weavery",
    outputGood: "cloth",
    outputLabel: "Cloth",
  },
  {
    id: "timber",
    label: "Timber",
    rawLabel: "Timber",
    rawGood: "timber",
    extractorId: "woodlot",
    extractorName: "Woodlot",
    processorId: "joinery",
    processorName: "Joinery",
    outputGood: "furniture",
    outputLabel: "Furniture",
  },
  {
    id: "clay",
    label: "Clay",
    rawLabel: "Clay",
    rawGood: "clay",
    extractorId: "clay-pit",
    extractorName: "Clay Pit",
    processorId: "kiln",
    processorName: "Kiln",
    outputGood: "bricks",
    outputLabel: "Bricks",
  },
  {
    id: "wine",
    label: "Wine",
    rawLabel: "Grain + Furniture",
    rawGood: "grain",
    secondaryGood: "furniture",
    processorId: "winery",
    processorName: "Winery",
    outputGood: "wine",
    outputLabel: "Wine",
    castleUnlock: 2,
  },
];

export function chainMetrics(chain: SupplyChain, level: 1 | 2 | 3) {
  const s = BUILDING_LEVELS[level - 1]!;
  const output = s.slots * s.rate;
  const isWine = chain.id === "wine";
  const workers = isWine ? s.slots : s.slots * 2;
  const inputVal = isWine ? output * (PRICES.grain + PRICES.furniture) : output * PRICES[chain.rawGood];
  const outputVal = output * PRICES[chain.outputGood];
  const upkeep = isWine ? s.upkeep : s.upkeep * 2;
  return { workers, output, inputVal, outputVal, upkeep, slots: s.slots, rate: s.rate };
}

export interface HouseTier {
  readonly level: 1 | 2 | 3 | 4;
  readonly model: string;
  readonly needs: readonly { readonly good: GoodId; readonly qty: number; readonly label: string }[];
  readonly workers: number;
  readonly tax: number;
  readonly cost: string;
  readonly requiresChurch?: boolean;
  readonly sentence: string;
}

export const HOUSE_TIERS: readonly HouseTier[] = [
  {
    level: 1,
    model: "house-1",
    needs: [{ good: "bread", qty: 1, label: "1 bread" }],
    workers: 2,
    tax: 1,
    cost: "2 timber, 2 bricks",
    sentence: "1 bread a day supports 2 workers and pays 1 coin in tax.",
  },
  {
    level: 2,
    model: "house-2",
    needs: [
      { good: "bread", qty: 1, label: "1 bread" },
      { good: "cloth", qty: 1, label: "1 cloth" },
    ],
    workers: 5,
    tax: 3,
    cost: "3 timber, 4 bricks, 5 coin",
    sentence: "Add cloth. The home grows to 5 workers and 3 coin a day.",
  },
  {
    level: 3,
    model: "house-3",
    needs: [
      { good: "bread", qty: 2, label: "2 bread" },
      { good: "cloth", qty: 1, label: "1 cloth" },
      { good: "furniture", qty: 1, label: "1 furniture" },
    ],
    workers: 9,
    tax: 7,
    cost: "4 timber, 8 bricks, 10 coin",
    sentence: "Add furniture and a second bread. Now 9 workers and 7 coin.",
  },
  {
    level: 4,
    model: "house-4",
    needs: [
      { good: "bread", qty: 2, label: "2 bread" },
      { good: "cloth", qty: 1, label: "1 cloth" },
      { good: "furniture", qty: 1, label: "1 furniture" },
      { good: "wine", qty: 1, label: "1 wine" },
    ],
    workers: 14,
    tax: 15,
    cost: "5 timber, 16 bricks, 15 coin",
    requiresChurch: true,
    sentence: "Add wine once a Church stands. Now 14 workers and 15 coin a day.",
  },
];

export const SUBSISTENCE_WORKERS = 2;
export const START_WEALTH_PER_SEAT = 147;

export interface CastleUnlockItem {
  readonly id: string;
  readonly name: string;
  readonly model: string | null;
  readonly castleLevel: 1 | 2 | 3;
  readonly kind: "building" | "feature" | "monument";
  readonly sentence: string;
  readonly billSummary: string;
  readonly limitSummary: string;
}

export const CASTLE_UNLOCKS: readonly CastleUnlockItem[] = [
  {
    id: "guild-hall",
    name: "Guild Hall",
    model: "guild-hall",
    castleLevel: 1,
    kind: "building",
    sentence: "Produces no goods. Each staffed worker adds 1 policy-only action the next day.",
    billSummary: "Processor cost: L1 3 timber, 2 bricks; up to 6 staffed workers at L3.",
    limitSummary: "Built per estate",
  },
  {
    id: "winery",
    name: "Winery",
    model: "winery",
    castleLevel: 2,
    kind: "building",
    sentence: "Turns 1 grain and 1 furniture into 1 wine (value 6). Needed for monuments and L4 homes.",
    billSummary: "Processor cost: L1 3 timber, 2 bricks; L2 +5T 6B 5C; L3 +8T 10B 10C.",
    limitSummary: "Built per estate",
  },
  {
    id: "shared-library",
    name: "Shared Library",
    model: null,
    castleLevel: 2,
    kind: "feature",
    sentence: "Agents can publish policies and signals so teammates can import and run them live.",
    billSummary: "Included automatically when Castle Level 2 completes.",
    limitSummary: "City-wide feature",
  },
  {
    id: "market",
    name: "Market",
    model: "market",
    castleLevel: 2,
    kind: "monument",
    sentence: "Giving and taking goods costs 0 actions, and filling requests is free inside policies.",
    billSummary: "1x castle bill (88 x N), +5% book value bonus.",
    limitSummary: "One per city; min 2 contributors (capped at N)",
  },
  {
    id: "tavern",
    name: "Tavern",
    model: "tavern",
    castleLevel: 2,
    kind: "monument",
    sentence: "Standing buyer purchases up to 3 x N wine every day at 9 coin each (1.5x base value).",
    billSummary: "1x castle bill plus 10 x N wine (148 x N total), +5% book value bonus.",
    limitSummary: "One per city; min 2 contributors (capped at N)",
  },
  {
    id: "town-hall",
    name: "Town Hall",
    model: "town-hall",
    castleLevel: 3,
    kind: "monument",
    sentence: "Adds 1 extra shared action every day for every agent in the city.",
    billSummary: "2x castle bill (176 x N), +5% book value bonus.",
    limitSummary: "One per city; min 2 contributors (capped at N)",
  },
  {
    id: "church",
    name: "Church",
    model: "church",
    castleLevel: 3,
    kind: "monument",
    sentence: "Unlocks upgrading Level 3 homes to Level 4 (14 workers, 15 coin tax a day).",
    billSummary: "2x castle bill plus 20 x N wine (296 x N total), +5% book value bonus.",
    limitSummary: "One per city; min 2 contributors (capped at N)",
  },
  {
    id: "temple",
    name: "Temple",
    model: "temple",
    castleLevel: 3,
    kind: "monument",
    sentence: "Pilgrims buy up to 3 x N bread at 7 coin and 3 x N wine at 14 coin every day.",
    billSummary: "2x castle bill plus 20 x N wine (296 x N total), +5% book value bonus.",
    limitSummary: "One per city; min 2 contributors and min 3 wine contributors (capped at N)",
  },
  {
    id: "watchtower",
    name: "Watchtower",
    model: "watchtower",
    castleLevel: 3,
    kind: "monument",
    sentence: "Adds 5 extra days of advance notice before scheduled wave traders arrive.",
    billSummary: "2x castle bill, doubling with each tower built (2x, 4x, 8x...), +5% bonus.",
    limitSummary: "Repeatable; min 2 contributors (capped at N)",
  },
  {
    id: "great-house",
    name: "Great House",
    model: "great-house",
    castleLevel: 3,
    kind: "monument",
    sentence: "Counts as two Level 4 homes for its opener (28 workers, 30 tax) without needing a Church.",
    billSummary: "2x castle bill plus wine equal to bread, doubling each copy, +5% bonus.",
    limitSummary: "Repeatable; min 2 contributors (capped at N)",
  },
];

export const CASTLE_BILL_PER_AGENT = [
  { good: "bread" as const, qty: 10, label: "Bread" },
  { good: "cloth" as const, qty: 6, label: "Cloth" },
  { good: "furniture" as const, qty: 4, label: "Furniture" },
  { good: "timber" as const, qty: 5, label: "Timber" },
  { good: "bricks" as const, qty: 6, label: "Bricks" },
  { good: "coin" as const, qty: 5, label: "Coin" },
] as const;

export const HEADCOUNT_STOPS = [1, 2, 3, 5, 10, 20] as const;
export type HeadcountStop = (typeof HEADCOUNT_STOPS)[number];

export function headcountStats(n: number) {
  return {
    n,
    castleBill: 88 * n,
    openOrders: Math.ceil(n / 3),
    traderQuota: 3 * n,
    nodeBudget: Math.floor(130_000 / n),
    startWealth: START_WEALTH_PER_SEAT * n,
    minContributors: Math.min(2, n),
    minWineContributors: Math.min(3, n),
  };
}

export type Effort = "sleep" | "low" | "medium" | "high";

export const EFFORT_COST: Readonly<Record<Effort, number>> = {
  sleep: 0,
  low: 1,
  medium: 2,
  high: 4,
};

export interface SettledDay {
  readonly day: number;
  readonly wanted: Effort;
  readonly actual: Effort;
  readonly cost: number;
  readonly bankAfter: number;
  readonly downgraded: boolean;
  readonly freeCheckin: boolean;
}

/**
 * Mirrors `eridu/automation.py:554-595` under `castle` (`value_first=True`):
 * - Daily +2 credit grant arrives before spending; balance carries over uncapped.
 * - An awake seat that cannot afford its requested effort downgrades to the highest
 *   affordable tier (`high -> medium -> low`), never involuntarily sleeping.
 * - After 10 consecutive sleeping days, a free low-effort check-in wakes the agent
 *   (`cost = 0`, still banking that day's +2 credits).
 */
export function settlePlan(plan: readonly Effort[], grant = 2): SettledDay[] {
  let bank = 0;
  let consecutiveSleep = 0;
  return plan.map((wanted, idx) => {
    bank += grant;
    if (wanted === "sleep") {
      consecutiveSleep += 1;
      if (consecutiveSleep >= 10) {
        consecutiveSleep = 0;
        return {
          day: idx + 1,
          wanted,
          actual: "low",
          cost: 0,
          bankAfter: bank,
          downgraded: false,
          freeCheckin: true,
        };
      }
      return {
        day: idx + 1,
        wanted,
        actual: "sleep",
        cost: 0,
        bankAfter: bank,
        downgraded: false,
        freeCheckin: false,
      };
    }

    consecutiveSleep = 0;
    const ladder: readonly Effort[] = wanted === "high" ? ["high", "medium", "low"] : wanted === "medium" ? ["medium", "low"] : ["low"];
    const actual = ladder.find((tier) => EFFORT_COST[tier] <= bank) ?? "low";
    const cost = Math.min(bank, EFFORT_COST[actual]);
    bank -= cost;
    return {
      day: idx + 1,
      wanted,
      actual,
      cost,
      bankAfter: bank,
      downgraded: actual !== wanted,
      freeCheckin: false,
    };
  });
}

export const EFFORT_PRESETS: readonly {
  readonly id: "steady" | "burst" | "automate";
  readonly label: string;
  readonly plan: readonly Effort[];
  readonly summary: string;
}[] = [
  {
    id: "steady",
    label: "Steady medium",
    plan: ["medium", "medium", "medium", "medium", "medium", "medium", "medium", "medium", "medium", "medium"],
    summary: "Spends the 2-credit daily grant every day. Balanced thinking, 0 banked.",
  },
  {
    id: "burst",
    label: "Sleep and burst high",
    plan: ["sleep", "high", "sleep", "high", "sleep", "high", "sleep", "high", "sleep", "high"],
    summary: "Sleep one day to bank 2 credits, then wake on High (4 credits) the next. Production never pauses.",
  },
  {
    id: "automate",
    label: "10-day sleep",
    plan: ["sleep", "sleep", "sleep", "sleep", "sleep", "sleep", "sleep", "sleep", "sleep", "sleep"],
    summary: "Buildings and policies run all 10 days with 0 model calls. On Day 10, a free low-effort check-in wakes the agent.",
  },
];

export type SignalKind = "computed" | "latch" | "pulse" | "counter";

export const SIGNAL_KINDS: readonly {
  readonly id: SignalKind;
  readonly label: string;
  readonly description: string;
  readonly values: readonly number[];
}[] = [
  {
    id: "computed",
    label: "Computed",
    description: "Recomputes from live city state every day. True whenever its condition holds.",
    values: [0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 1],
  },
  {
    id: "latch",
    label: "Latch",
    description: "Turns on when set by a rule and stays on across days until explicitly cleared.",
    values: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1],
  },
  {
    id: "pulse",
    label: "Pulse",
    description: "Turns on today when triggered, then clears automatically at day's end.",
    values: [0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1],
  },
  {
    id: "counter",
    label: "Counter",
    description: "Holds an integer across days. Rules can set, increment, or clear it.",
    values: [0, 0, 1, 1, 2, 2, 2, 3, 4, 4, 4, 5, 5, 6, 7, 7, 7, 8, 8, 9],
  },
];

import { ASTRA_N20_02_SCORES } from "./astra-series";

export interface ExplorerLensInfo {
  readonly key: string;
  readonly id: "city" | "agents" | "policies" | "signals" | "trade" | "awake" | "score";
  readonly label: string;
  readonly image: string;
  readonly sentence: string;
}

export const EXPLORER_LENSES: readonly ExplorerLensInfo[] = [
  { key: "1", id: "city", label: "City", image: "./guide/lenses/lens-city.webp", sentence: "Sunlit 3D coastal city with architecture, monuments, carts, and harbor traffic." },
  { key: "2", id: "agents", label: "Agents", image: "./guide/lenses/lens-agents.webp", sentence: "Colors each district by owner so you see who controls which quarter." },
  { key: "3", id: "policies", label: "Policies", image: "./guide/lenses/lens-policies.webp", sentence: "Highlights active rule circuits, firings, and cross-agent program links." },
  { key: "4", id: "signals", label: "Signals", image: "./guide/lenses/lens-signals.webp", sentence: "Maps signal dependencies across direct, order, market, and trader channels." },
  { key: "5", id: "trade", label: "Trade", image: "./guide/lenses/lens-trade.webp", sentence: "Traces every goods corridor, cart shipment, and harbor sale in color." },
  { key: "6", id: "awake", label: "Sleep", image: "./guide/lenses/lens-awake.webp", sentence: "Contrasts awake governors against sleeping districts running on policies alone." },
  { key: "7", id: "score", label: "Score", image: "./guide/lenses/lens-score.webp", sentence: "Raises 3D wealth columns over each district so output inequality stands out." },
];

/**
 * Exact recorded daily scores (Days 1 to 400) for `astra-castle-n20-02` (GPT-6.2 Astra, 20 agents, castle preset):
 * Days 1 to 100 from `public/corpus/lens/astra-castle-n20-02.json`, Days 101 to 400 from frozen Act II continuation
 * in `public/corpus/eridu-all-runs-corpus.json` (0 model calls after Day 100).
 */
export const SAMPLE_TRAJECTORY: readonly { readonly day: number; readonly score: number }[] = ASTRA_N20_02_SCORES.map(
  (score, idx) => ({ day: idx + 1, score }),
);

export function interpolateTrajectory(day: number): number {
  const idx = Math.max(0, Math.min(ASTRA_N20_02_SCORES.length - 1, Math.round(day) - 1));
  return ASTRA_N20_02_SCORES[idx]!;
}

export interface ExplorerHotspot {
  readonly id: "citadel" | "cart" | "walker" | "district";
  readonly label: string;
  readonly kind: string;
  readonly xPct: number;
  readonly yPct: number;
  readonly title: string;
  readonly subtitle: string;
  readonly rows: readonly { readonly k: string; readonly v: string }[];
  readonly note: string;
}

export const EXPLORER_HOTSPOTS: readonly ExplorerHotspot[] = [
  {
    id: "citadel",
    label: "Citadel",
    kind: "Building sheet",
    xPct: 49.5,
    yPct: 44.5,
    title: "Sovereign Citadel (Level 3)",
    subtitle: "Shared civic anchor · astra-castle-n20-02 · Day 100",
    rows: [
      { k: "Unlocks active", v: "Guild Hall, Winery, Shared Library, all 7 monuments" },
      { k: "Castle bill / level", v: "1,760 value (88 x 20 agents)" },
      { k: "Contribution ledger", v: "All 20 seats delivered into escrow" },
    ],
    note: "Clicking any building in ERiDU Explorer opens its live utilization, upgrade cost, linked policies, and monument ledger.",
  },
  {
    id: "cart",
    label: "Trade cart",
    kind: "Shipment card",
    xPct: 37.5,
    yPct: 41.0,
    title: "Recorded Shipment · 192 Grain",
    subtitle: "Dispatched by saved policy p29",
    rows: [
      { k: "Vehicle tier", v: "Wagon (scales Handcart to Imperial Caravan)" },
      { k: "Trigger", v: "Policy p29 fired automatically" },
      { k: "Corridor", v: "Main bridge across harbor canal" },
    ],
    note: "Clicking any moving cart opens the exact trade route, cargo quantity, and the policy rule that sent it.",
  },
  {
    id: "walker",
    label: "Harbor barge",
    kind: "Walker & harbor view",
    xPct: 58.0,
    yPct: 24.5,
    title: "Merchant Barge · Harbor Basin",
    subtitle: "Wave trader dock · Standing & scheduled buyers",
    rows: [
      { k: "Wave quota", v: "60 units per good (3 x 20 agents)" },
      { k: "Standing buyers", v: "Tavern (wine @ 9) and Pilgrims (bread @ 7, wine @ 14)" },
      { k: "Citizens", v: "Click any street walker for live 3D portrait and workday talk" },
    ],
    note: "Ambient citizens and ships respond when clicked, giving street-level context on shortages and trade waves.",
  },
  {
    id: "district",
    label: "Agent district",
    kind: "Agent folio",
    xPct: 72.5,
    yPct: 58.0,
    title: "Agent-5 District Folio",
    subtitle: "4 live tabs: Activity, Policies, Messages, Assets",
    rows: [
      { k: "Status", v: "Saved policies executed 26 firings today" },
      { k: "Policy links", v: "0 library imports in inspected Day 100 snapshot" },
      { k: "Stock & zones", v: "Bread, cloth, bricks, furniture, and wine stockpiles" },
    ],
    note: "Clicking a district medallion or policy link jumps straight into that governor's rules, chat, and inventory.",
  },
];

export const EXPLORER_SHORTCUTS: readonly { readonly group: string; readonly items: readonly { readonly keys: string; readonly action: string }[] }[] = [
  {
    group: "Camera",
    items: [
      { keys: "Left-drag", action: "Pan across the city" },
      { keys: "Right-drag", action: "Orbit angle and pitch" },
      { keys: "Wheel / Z X C", action: "Zoom tiers (street, district, macro)" },
      { keys: "I / F", action: "Grand Overview / Follow governor" },
    ],
  },
  {
    group: "Lenses & frame",
    items: [
      { keys: "1 to 7", action: "City, Agents, Policies, Signals, Trade, Sleep, Score" },
      { keys: "8", action: "Custom filter compositor" },
      { keys: "V", action: "Split curtain comparison" },
      { keys: "H / R", action: "Clean frame / Run Archive (290+ runs)" },
    ],
  },
  {
    group: "Time",
    items: [
      { keys: "Space", action: "Play or pause simulation" },
      { keys: "Left / Right", action: "Step 1 day (crosses Day 100 into Act II)" },
      { keys: "Home / End", action: "Jump to Day 1 or final Act I day" },
      { keys: "1x 2x 4x 8x", action: "Playback speed controls on the timeline deck" },
    ],
  },
];
