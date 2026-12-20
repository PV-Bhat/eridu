/**
 * Project ERiDU — Interactive Policy Dependency & Feedback Loop DAG Model
 * (`research/policy-graph/policy-dag-model.ts`, v12.3.0)
 *
 * Strictly pure TypeScript (zero DOM, zero Three.js, zero Node built-ins).
 * Parses real archived Eridu policy ASTs (`when`, `do`, `else`) and signals
 * into a directed resource-building-policy dependency graph, detects closed
 * self-expanding Act II feedback loops vs open/brittle chains via Tarjan SCC
 * + bounded elementary cycle search, diagnoses structural failure modes such
 * as `keep=0` trader leaks and missing supply expansion, and computes a
 * deterministic 3-column architectural SVG layout.
 *
 * All three curated showcase presets (`astra-castle-n3-02`,
 * `astra-castle-n20-02`, and `neon-solo-01-b`) embed verbatim Day-100 policy
 * ASTs and exact corpus metrics from the verified Eridu replay archive.
 */

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export type PolicyDagNodeKind = "resource" | "building" | "policy";

export type PolicyDagEdgeKind = "triggers" | "consumes" | "produces" | "upgrades";

export type PolicyDagCycleKind =
  | "self_expanding"
  | "upgrade_only"
  | "unbalanced_demand";

export type PolicyDagVerdict = "closed_self_expanding" | "open_brittle";

export type PolicyDiagnosticCode =
  | "unprotected_sell_leak"
  | "missing_supply_expansion"
  | "missing_action_expansion"
  | "processor_staffing_inversion"
  | "act1_horizon_cutoff"
  | "dead_signal";

export interface PolicySignalInput {
  id: string;
  name: string;
  kind?: string;
  expr?: unknown;
  value?: unknown;
}

export interface PolicyRuleInput {
  id: string;
  name: string;
  ownerSeat?: string;
  when: unknown;
  do: unknown[];
  else?: unknown[];
  paused?: boolean;
}

export interface PolicyProgramInput {
  runId: string;
  title: string;
  model: string;
  lab: string;
  agents: number;
  seed: string;
  focusSeat: string;
  d100Score?: number;
  finalScore?: number;
  finalDay?: number;
  peakScore?: number;
  peakDay?: number;
  act2Multiple?: number;
  accelRatio?: number | null;
  regime?: "accelerating" | "linear" | "decelerating" | "stalled" | "reversal" | "custom";
  totalRunPolicies?: number;
  totalRunSignals?: number;
  day100Buildings?: number;
  day100BuildingCounts?: Partial<Record<string, number>>;
  day100Stock?: Partial<Record<string, number>>;
  summaryNote?: string;
  signals?: readonly PolicySignalInput[];
  policies: readonly PolicyRuleInput[];
}

export interface PolicyDagNode {
  id: string;
  kind: PolicyDagNodeKind;
  label: string;
  sublabel?: string;
  /** Semantic subgroup for layout and filtering. */
  group:
    | "civic"
    | "construction_bldg"
    | "sustenance_bldg"
    | "capacity_res"
    | "construction_res"
    | "sustenance_res"
    | "builder_policy"
    | "supply_policy"
    | "sink_policy";
  /** For policies: true if `when` remains live past Day 100 in Act II. */
  act2Active?: boolean;
  /** For buildings: whether at least one Act II-live policy executes `build` on it. */
  expandedByPolicy?: boolean;
  /** For buildings: whether at least one Act II-live policy executes `upgrade` on it. */
  upgradedByPolicy?: boolean;
  /** For policies/resources: flagged if an unprotected `keep=0` leak touches it. */
  hasLeakWarning?: boolean;
  /** Policy metadata for inspector details. */
  ownerSeat?: string;
  policyId?: string;
  whenSummary?: string;
  verbs?: readonly string[];
  day100Count?: number;
}

export interface PolicyDagEdge {
  id: string;
  source: string;
  target: string;
  kind: PolicyDagEdgeKind;
  label: string;
  /** True when the edge represents an unprotected `keep=0` drain or brittle sink. */
  isLeak?: boolean;
  /** True when this edge stays active during Act II (Days 101-400). */
  act2Active: boolean;
}

export interface PolicyDagCycle {
  id: string;
  label: string;
  shortLabel: string;
  kind: PolicyDagCycleKind;
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  description: string;
}

export interface PolicyDagDiagnostic {
  id: string;
  code: PolicyDiagnosticCode;
  severity: "warning" | "info";
  title: string;
  detail: string;
  nodeIds: readonly string[];
  edgeIds: readonly string[];
}

export interface PolicyDagMetrics {
  nodeCount: number;
  resourceCount: number;
  buildingCount: number;
  policyCount: number;
  act2ActivePolicyCount: number;
  edgeCount: number;
  totalCycleCount: number;
  selfExpandingCycleCount: number;
  /** Number of the 11 canonical building types with Act II-live `build` edges. */
  expandedBuildingTypes: number;
  totalCanonicalBuildingTypes: number;
  /** Number of construction suppliers (`woodlot`, `clay pit`, `kiln`) expanded by policy. */
  expandedConstructionSuppliers: number;
  /** Number of household sustenance buildings (`farm`, `bakery`, `flax field`, `weavery`, `winery`, `joinery`) expanded. */
  expandedSustenanceBuildings: number;
  hasGuildExpansion: boolean;
  hasHouseExpansion: boolean;
  unprotectedSellLeakCount: number;
  warningCount: number;
}

export interface PolicyDagAnalysis {
  input: PolicyProgramInput;
  verdict: PolicyDagVerdict;
  verdictLabel: "Closed self-expanding loop" | "Open / brittle chain";
  verdictSummary: string;
  nodes: readonly PolicyDagNode[];
  edges: readonly PolicyDagEdge[];
  cycles: readonly PolicyDagCycle[];
  diagnostics: readonly PolicyDagDiagnostic[];
  metrics: PolicyDagMetrics;
}

export interface PolicyDagNodePosition {
  id: string;
  column: 0 | 1 | 2;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PolicyDagEdgeGeometry {
  id: string;
  path: string;
  labelX: number;
  labelY: number;
  isReturnArc: boolean;
}

export interface PolicyDagLayout {
  width: number;
  height: number;
  columnHeaders: readonly { column: 0 | 1 | 2; x: number; label: string; count: number }[];
  nodePositions: Readonly<Record<string, PolicyDagNodePosition>>;
  edgeGeometry: Readonly<Record<string, PolicyDagEdgeGeometry>>;
}

export type ShowcasePresetId =
  | "astra-castle-n3-02"
  | "astra-castle-n20-02"
  | "neon-solo-01-b";

// ---------------------------------------------------------------------------
// Canonical Eridu Engine Economy Tables (grounded in `eridu/rules.py`)
// ---------------------------------------------------------------------------

export const ERIDU_GOODS = [
  "grain",
  "bread",
  "flax",
  "cloth",
  "timber",
  "furniture",
  "clay",
  "bricks",
  "wine",
  "coin",
] as const;

export const ERIDU_CAPACITIES = ["workers", "actions"] as const;

export const ERIDU_ALL_RESOURCES = [...ERIDU_CAPACITIES, ...ERIDU_GOODS] as const;

export const ERIDU_BUILDINGS = [
  "house",
  "guild hall",
  "woodlot",
  "clay pit",
  "kiln",
  "farm",
  "bakery",
  "flax field",
  "weavery",
  "joinery",
  "winery",
] as const;

export type EriduBuildingType = (typeof ERIDU_BUILDINGS)[number];
export type EriduResourceType = (typeof ERIDU_ALL_RESOURCES)[number];

const GOODS_SET = new Set<string>(ERIDU_GOODS);
const BUILDING_SET = new Set<string>(ERIDU_BUILDINGS);

const CONSTRUCTION_SUPPLIER_BUILDINGS: readonly EriduBuildingType[] = [
  "woodlot",
  "clay pit",
  "kiln",
];

const SUSTENANCE_BUILDINGS: readonly EriduBuildingType[] = [
  "farm",
  "bakery",
  "flax field",
  "weavery",
  "joinery",
  "winery",
];

const EXTRACTOR_BUILDINGS = new Set<string>(["farm", "flax field", "woodlot", "clay pit"]);
const PROCESSOR_BUILDINGS = new Set<string>(["bakery", "weavery", "kiln", "joinery", "winery"]);

interface BuildingEconomySpec {
  produces: readonly EriduResourceType[];
  consumes: readonly EriduResourceType[];
  group: "civic" | "construction_bldg" | "sustenance_bldg";
  label: string;
}

const BUILDING_ECONOMY: Readonly<Record<EriduBuildingType, BuildingEconomySpec>> = {
  house: {
    produces: ["workers", "coin"],
    consumes: ["bread", "cloth", "furniture", "wine"],
    group: "civic",
    label: "House",
  },
  "guild hall": {
    produces: ["actions"],
    consumes: ["workers"],
    group: "civic",
    label: "Guild hall",
  },
  woodlot: {
    produces: ["timber"],
    consumes: ["workers"],
    group: "construction_bldg",
    label: "Woodlot",
  },
  "clay pit": {
    produces: ["clay"],
    consumes: ["workers"],
    group: "construction_bldg",
    label: "Clay pit",
  },
  kiln: {
    produces: ["bricks"],
    consumes: ["clay", "workers"],
    group: "construction_bldg",
    label: "Kiln",
  },
  farm: {
    produces: ["grain"],
    consumes: ["workers"],
    group: "sustenance_bldg",
    label: "Farm",
  },
  bakery: {
    produces: ["bread"],
    consumes: ["grain", "workers"],
    group: "sustenance_bldg",
    label: "Bakery",
  },
  "flax field": {
    produces: ["flax"],
    consumes: ["workers"],
    group: "sustenance_bldg",
    label: "Flax field",
  },
  weavery: {
    produces: ["cloth"],
    consumes: ["flax", "workers"],
    group: "sustenance_bldg",
    label: "Weavery",
  },
  joinery: {
    produces: ["furniture"],
    consumes: ["timber", "workers"],
    group: "sustenance_bldg",
    label: "Joinery",
  },
  winery: {
    produces: ["wine"],
    consumes: ["grain", "furniture", "workers"],
    group: "sustenance_bldg",
    label: "Winery",
  },
};

const RESOURCE_META: Readonly<
  Record<EriduResourceType, { label: string; group: "capacity_res" | "construction_res" | "sustenance_res" }>
> = {
  workers: { label: "Workers", group: "capacity_res" },
  actions: { label: "Actions", group: "capacity_res" },
  coin: { label: "Coin", group: "capacity_res" },
  timber: { label: "Timber", group: "construction_res" },
  clay: { label: "Clay", group: "construction_res" },
  bricks: { label: "Bricks", group: "construction_res" },
  grain: { label: "Grain", group: "sustenance_res" },
  bread: { label: "Bread", group: "sustenance_res" },
  flax: { label: "Flax", group: "sustenance_res" },
  cloth: { label: "Cloth", group: "sustenance_res" },
  furniture: { label: "Furniture", group: "sustenance_res" },
  wine: { label: "Wine", group: "sustenance_res" },
};

// ---------------------------------------------------------------------------
// Node ID Helpers
// ---------------------------------------------------------------------------

export function buildingNodeId(b: string): string {
  return `bldg:${b.toLowerCase().replace(/\s+/g, "_")}`;
}

export function resourceNodeId(r: string): string {
  return `res:${r.toLowerCase()}`;
}

export function policyNodeId(id: string): string {
  return `pol:${id}`;
}

function normalizeBuildingName(raw: unknown): EriduBuildingType | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase().replace(/\s+l\d+$/i, "").trim();
  return BUILDING_SET.has(clean) ? (clean as EriduBuildingType) : null;
}

function normalizeGoodName(raw: unknown): EriduResourceType | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase();
  return GOODS_SET.has(clean) ? (clean as EriduResourceType) : null;
}

function humanizePolicyName(name: string): string {
  return name
    .trim()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[a-z]/, (c) => c.toUpperCase());
}

// ---------------------------------------------------------------------------
// AST Analysis Helpers
// ---------------------------------------------------------------------------

interface VarBinding {
  goods: Set<EriduResourceType>;
  buildings: Set<EriduBuildingType>;
  /** True when the variable can evaluate to 0 as a keep floor (e.g. `days_left == 0` or `house_need - 24 * count`). */
  canBeZeroKeep: boolean;
  /** True when the variable carries an explicit positive reserve subtraction. */
  hasPositiveKeepFloor: boolean;
  /** Goods referenced directly inside a `stock(g)` expression bound to this variable. */
  directStockGoods: Set<EriduResourceType>;
  /** Goods subtracted by a zero-able keep variable. */
  fragileKeepGoods: Set<EriduResourceType>;
}

interface ExtractedPolicyFacts {
  policy: PolicyRuleInput;
  act2Active: boolean;
  whenSummary: string;
  verbs: Set<string>;
  triggerResources: Set<EriduResourceType>;
  triggerBuildings: Set<EriduBuildingType>;
  triggerSignals: Set<string>;
  builtBuildings: Set<EriduBuildingType>;
  upgradedBuildings: Set<EriduBuildingType>;
  soldGoods: Set<EriduResourceType>;
  deliveredGoods: Set<EriduResourceType>;
  listedGoods: Set<EriduResourceType>;
  takenGoods: Set<EriduResourceType>;
  /** Goods sold with explicit `keep=0` (direct `stock(g)` with no keep floor). */
  unprotectedSellLeaks: Set<EriduResourceType>;
  /** Goods sold whose keep formula can collapse to 0 (e.g. capacity-assuming subtraction or `days_left == 0 -> 0`). */
  fragileKeepSellGoods: Set<EriduResourceType>;
  /** Staffing priority lists emitted by `["priority", [...]]`. */
  priorityOrders: string[][];
}

function emptyBinding(): VarBinding {
  return {
    goods: new Set(),
    buildings: new Set(),
    canBeZeroKeep: false,
    hasPositiveKeepFloor: false,
    directStockGoods: new Set(),
    fragileKeepGoods: new Set(),
  };
}

function collectLiteralDomains(
  expr: unknown,
  env: Map<string, VarBinding>,
  goodsOut: Set<EriduResourceType>,
  buildingsOut: Set<EriduBuildingType>,
): void {
  if (typeof expr === "string") {
    const g = normalizeGoodName(expr);
    if (g) goodsOut.add(g);
    const b = normalizeBuildingName(expr);
    if (b) buildingsOut.add(b);
    return;
  }
  if (!Array.isArray(expr) || expr.length === 0) return;
  const [op, ...args] = expr;
  if (op === "var" && typeof args[0] === "string") {
    const b = env.get(args[0]);
    if (b) {
      for (const g of b.goods) goodsOut.add(g);
      for (const bl of b.buildings) buildingsOut.add(bl);
    }
    return;
  }
  for (const child of args) {
    collectLiteralDomains(child, env, goodsOut, buildingsOut);
  }
}

function resolveGoodExpr(expr: unknown, env: Map<string, VarBinding>): EriduResourceType[] {
  const out = new Set<EriduResourceType>();
  if (typeof expr === "string") {
    const g = normalizeGoodName(expr);
    if (g) out.add(g);
  } else if (Array.isArray(expr) && expr[0] === "var" && typeof expr[1] === "string") {
    const b = env.get(expr[1]);
    if (b) for (const g of b.goods) out.add(g);
  } else if (Array.isArray(expr)) {
    collectLiteralDomains(expr, env, out, new Set());
  }
  return [...out];
}

function resolveBuildingExpr(expr: unknown, env: Map<string, VarBinding>): EriduBuildingType[] {
  const out = new Set<EriduBuildingType>();
  if (typeof expr === "string") {
    const b = normalizeBuildingName(expr);
    if (b) out.add(b);
  } else if (Array.isArray(expr) && expr[0] === "var" && typeof expr[1] === "string") {
    const b = env.get(expr[1]);
    if (b) for (const bl of b.buildings) out.add(bl);
  } else if (Array.isArray(expr)) {
    collectLiteralDomains(expr, env, new Set(), out);
  }
  return [...out];
}

/** Check whether an AST `when` clause remains live past Day 100 during Act II (Days 101-400). */
export function evaluateAct2Liveness(
  whenExpr: unknown,
  paused?: boolean,
): { act2Active: boolean; summary: string } {
  if (paused) {
    return { act2Active: false, summary: "Paused on Day 100" };
  }
  if (whenExpr === false) {
    return { act2Active: false, summary: "Disabled (false)" };
  }
  if (whenExpr === true || whenExpr === undefined || whenExpr === null) {
    return { act2Active: true, summary: "Always active (Act I & II)" };
  }
  const s = JSON.stringify(whenExpr);

  // Detect hardcoded Act I day cutoffs like `["<", ["day"], 100]`, `["<=", ["day"], 98]`, `["==", ["day"], 99]`
  const act1CutoffRe =
    /\["(?:<|<=|==)",\s*\["day"\],\s*(\d+)\]/;
  const m = act1CutoffRe.exec(s);
  if (m) {
    const cutoff = Number(m[1]);
    if (Number.isFinite(cutoff) && cutoff <= 100) {
      return {
        act2Active: false,
        summary: `Act I cutoff (day ${s.includes('"<="') ? "<=" : s.includes('"=="') ? "==" : "<"} ${cutoff})`,
      };
    }
  }

  // Relative horizon guards (`days_left > 0`, `day < days`) remain active across extended 400-day Act II!
  if (s.includes('"days_left"')) {
    return { act2Active: true, summary: "Relative horizon (days_left)" };
  }
  if (s.includes('["days"]')) {
    return { act2Active: true, summary: "Relative horizon (day < days)" };
  }
  if (s.includes('"trader_open"')) {
    return { act2Active: true, summary: "When trader open (Act I & II)" };
  }
  if (s.includes('"first_order"') || s.includes('"orders"')) {
    return { act2Active: true, summary: "When order open (Act I & II)" };
  }
  if (s.includes('"monument"') || s.includes('"castle_level"')) {
    return { act2Active: true, summary: "Civic milestone guard (Act I & II)" };
  }
  return { act2Active: true, summary: "Conditional (Act I & II)" };
}

/** Detect if a numeric expression explicitly contains a `0` branch or capacity-subtracting keep floor. */
function inspectKeepExpression(expr: unknown): {
  canBeZero: boolean;
  hasFloor: boolean;
  isCapacitySubtracted: boolean;
} {
  const s = JSON.stringify(expr);
  const isCapacitySubtracted =
    s.includes('"house_need"') && s.includes('"count_ge"') && s.includes('"-"');
  const hasZeroOnEnd =
    s.includes('["==",["days_left"],0],0') || s.includes('["==", ["days_left"], 0], 0');
  const hasPositiveFloor =
    s.includes('"house_need"') ||
    s.includes('"hall_actions"') ||
    s.includes('"actions_left"') ||
    s.includes('"timber_target"') ||
    s.includes('"brick_target"') ||
    /\d+/.test(s);
  const exactZero = expr === 0;
  return {
    canBeZero: exactZero || hasZeroOnEnd || isCapacitySubtracted,
    hasFloor: !exactZero && hasPositiveFloor,
    isCapacitySubtracted,
  };
}

/** Check whether a `sell` qty expression drains `stock(good)` directly without a positive keep subtraction. */
function classifySellQuantity(
  good: EriduResourceType,
  qtyExpr: unknown,
  env: Map<string, VarBinding>,
): "keep_zero" | "fragile_keep" | "protected" {
  // Walk expressions like `["min", ["stock", "bricks"], ["var", "av_k"]]`
  // or `["min", ["var", "sp_w"], ["var", "av_w"]]`
  // or `["-", ["stock", "wine"], ["house_need", "wine"]]`
  const inspect = (node: unknown): "keep_zero" | "fragile_keep" | "protected" | null => {
    if (!Array.isArray(node) || node.length === 0) return null;
    const [op, ...args] = node;
    if (op === "stock") {
      // Selling raw `["stock", good]` directly with NO subtraction!
      return "keep_zero";
    }
    if (op === "-") {
      // `["-", ["stock", g], keepExpr]`
      const lhs = args[0];
      const rhs = args[1];
      if (Array.isArray(lhs) && lhs[0] === "stock") {
        if (rhs === 0) return "keep_zero";
        if (Array.isArray(rhs) && rhs[0] === "var" && typeof rhs[1] === "string") {
          const b = env.get(rhs[1]);
          if (b?.canBeZeroKeep) return "fragile_keep";
          if (b?.hasPositiveKeepFloor) return "protected";
        }
        const k = inspectKeepExpression(rhs);
        if (k.canBeZero && !k.hasFloor) return "keep_zero";
        if (k.isCapacitySubtracted) return "fragile_keep";
        return "protected";
      }
    }
    if (op === "var" && typeof args[0] === "string") {
      const b = env.get(args[0]);
      if (b) {
        if (b.directStockGoods.has(good)) return "keep_zero";
        if (b.fragileKeepGoods.has(good)) return "fragile_keep";
        if (b.hasPositiveKeepFloor) return "protected";
      }
      return null;
    }
    if (op === "min" || op === "max" || op === "clamp") {
      let sawFragile = false;
      let sawProtected = false;
      for (const child of args) {
        const res = inspect(child);
        if (res === "keep_zero") return "keep_zero";
        if (res === "fragile_keep") sawFragile = true;
        if (res === "protected") sawProtected = true;
      }
      if (sawFragile) return "fragile_keep";
      if (sawProtected) return "protected";
      return null;
    }
    return null;
  };

  return inspect(qtyExpr) ?? "protected";
}

/** Recursively extract sensor reads (resources, buildings, signals) from any expression. */
function collectSensors(
  expr: unknown,
  env: Map<string, VarBinding>,
  signalsByName: Map<string, PolicySignalInput>,
  visitedSignals: Set<string>,
  outRes: Set<EriduResourceType>,
  outBldg: Set<EriduBuildingType>,
  outSigs: Set<string>,
): void {
  if (!Array.isArray(expr) || expr.length === 0) return;
  const [op, ...args] = expr;
  if (typeof op !== "string") {
    for (const item of expr) {
      collectSensors(item, env, signalsByName, visitedSignals, outRes, outBldg, outSigs);
    }
    return;
  }

  switch (op) {
    case "stock":
    case "house_need":
    case "listing_avail":
    case "best_listing":
    case "listings":
    case "listing":
    case "orders":
    case "first_order":
    case "order_needs":
    case "trader_open":
    case "best_trader":
    case "trader_price":
    case "trader_avail":
    case "castle_needs":
    case "project_needs": {
      for (const a of args) {
        for (const g of resolveGoodExpr(a, env)) outRes.add(g);
      }
      break;
    }
    case "coin":
    case "cash":
    case "debt":
      outRes.add("coin");
      break;
    case "workers":
    case "free_workers":
    case "building_slots":
      outRes.add("workers");
      break;
    case "actions_left":
    case "hall_actions":
      outRes.add("actions");
      break;
    case "count":
    case "count_ge":
    case "pending":
    case "buildings":
    case "can_afford": {
      for (const b of resolveBuildingExpr(args[0], env)) {
        outBldg.add(b);
      }
      if (op === "can_afford") {
        // Building / upgrading checks timber, bricks, and (for L2+) coin!
        outRes.add("timber");
        outRes.add("bricks");
        const lvl = typeof args[1] === "number" ? args[1] : null;
        if (lvl === null || lvl >= 2) {
          outRes.add("coin");
        }
      }
      break;
    }
    case "sig":
    case "prev":
    case "rose": {
      const sigName = typeof args[0] === "string" ? args[0].split("/").pop() ?? args[0] : "";
      if (sigName) {
        outSigs.add(sigName);
        if (!visitedSignals.has(sigName)) {
          visitedSignals.add(sigName);
          const sigDef = signalsByName.get(sigName);
          if (sigDef?.expr) {
            collectSensors(
              sigDef.expr,
              env,
              signalsByName,
              visitedSignals,
              outRes,
              outBldg,
              outSigs,
            );
          }
        }
      }
      break;
    }
    default:
      break;
  }

  for (const child of args) {
    if (Array.isArray(child)) {
      collectSensors(child, env, signalsByName, visitedSignals, outRes, outBldg, outSigs);
    }
  }
}

/** Walk a policy's `do` / `else` step arrays, resolving local variables and extracting actions & sensors. */
function walkPolicySteps(
  steps: unknown,
  env: Map<string, VarBinding>,
  signalsByName: Map<string, PolicySignalInput>,
  facts: ExtractedPolicyFacts,
): void {
  if (!Array.isArray(steps)) return;
  for (const step of steps) {
    if (!Array.isArray(step) || step.length === 0) continue;
    const [op, ...args] = step;
    if (typeof op !== "string") {
      walkPolicySteps(step, env, signalsByName, facts);
      continue;
    }

    if (op === "let" && typeof args[0] === "string") {
      const varName = args[0];
      const valExpr = args[1];
      collectSensors(
        valExpr,
        env,
        signalsByName,
        new Set(),
        facts.triggerResources,
        facts.triggerBuildings,
        facts.triggerSignals,
      );
      const binding = env.get(varName) ?? emptyBinding();
      collectLiteralDomains(valExpr, env, binding.goods, binding.buildings);

      // Track whether this variable holds raw `stock(g)` or a keep floor
      if (Array.isArray(valExpr)) {
        const s = JSON.stringify(valExpr);
        if (valExpr[0] === "stock") {
          for (const g of resolveGoodExpr(valExpr[1], env)) binding.directStockGoods.add(g);
        } else if (valExpr[0] === "-" && Array.isArray(valExpr[1]) && valExpr[1][0] === "stock") {
          const stockGoods = resolveGoodExpr(valExpr[1][1], env);
          const subKind = classifySellQuantity(stockGoods[0] ?? "coin", valExpr, env);
          for (const g of stockGoods) {
            if (subKind === "keep_zero") binding.directStockGoods.add(g);
            else if (subKind === "fragile_keep") binding.fragileKeepGoods.add(g);
            else binding.hasPositiveKeepFloor = true;
          }
        } else if (/^kp_|^keep$/i.test(varName) || s.includes('"house_need"')) {
          const keepInfo = inspectKeepExpression(valExpr);
          if (keepInfo.canBeZero) binding.canBeZeroKeep = true;
          if (keepInfo.hasFloor) binding.hasPositiveKeepFloor = true;
        }
      }
      env.set(varName, binding);
      continue;
    }

    if (op === "for" || op === "foreach") {
      const loopVar = typeof args[0] === "string" ? args[0] : null;
      const iterExpr = args[1];
      const body = args[2];
      collectSensors(
        iterExpr,
        env,
        signalsByName,
        new Set(),
        facts.triggerResources,
        facts.triggerBuildings,
        facts.triggerSignals,
      );
      const childEnv = new Map(env);
      if (loopVar && Array.isArray(iterExpr)) {
        const binding = emptyBinding();
        if (iterExpr[0] === "buildings") {
          for (const b of resolveBuildingExpr(iterExpr[1], env)) binding.buildings.add(b);
        } else if (iterExpr[0] === "orders" || iterExpr[0] === "listings") {
          for (const g of resolveGoodExpr(iterExpr[1], env)) binding.goods.add(g);
        }
        childEnv.set(loopVar, binding);
      }
      walkPolicySteps(body, childEnv, signalsByName, facts);
      continue;
    }

    if (op === "while") {
      collectSensors(
        args[0],
        env,
        signalsByName,
        new Set(),
        facts.triggerResources,
        facts.triggerBuildings,
        facts.triggerSignals,
      );
      walkPolicySteps(args[1], env, signalsByName, facts);
      continue;
    }

    if (op === "if" || op === "when") {
      collectSensors(
        args[0],
        env,
        signalsByName,
        new Set(),
        facts.triggerResources,
        facts.triggerBuildings,
        facts.triggerSignals,
      );
      walkPolicySteps(args[1], env, signalsByName, facts);
      if (args[2]) walkPolicySteps(args[2], env, signalsByName, facts);
      continue;
    }

    if (op === "try" || op === "block") {
      for (const child of args) {
        walkPolicySteps(child, env, signalsByName, facts);
      }
      continue;
    }

    // Real action verbs
    facts.verbs.add(op);
    for (const a of args) {
      collectSensors(
        a,
        env,
        signalsByName,
        new Set(),
        facts.triggerResources,
        facts.triggerBuildings,
        facts.triggerSignals,
      );
    }

    if (op === "build") {
      const bldgs = resolveBuildingExpr(args[0], env);
      for (const b of bldgs) facts.builtBuildings.add(b);
      facts.triggerResources.add("timber");
      facts.triggerResources.add("bricks");
      facts.triggerResources.add("actions");
    } else if (op === "upgrade") {
      const bldgs = resolveBuildingExpr(args[0], env);
      for (const b of bldgs) facts.upgradedBuildings.add(b);
      facts.triggerResources.add("timber");
      facts.triggerResources.add("bricks");
      facts.triggerResources.add("coin");
      facts.triggerResources.add("actions");
    } else if (op === "sell") {
      const goods = resolveGoodExpr(args[1], env);
      for (const g of goods) {
        facts.soldGoods.add(g);
        const safety = classifySellQuantity(g, args[2], env);
        if (safety === "keep_zero") {
          facts.unprotectedSellLeaks.add(g);
        } else if (safety === "fragile_keep") {
          facts.fragileKeepSellGoods.add(g);
        }
      }
    } else if (op === "deliver") {
      const goods = resolveGoodExpr(args[1], env);
      for (const g of goods) facts.deliveredGoods.add(g);
    } else if (op === "list") {
      const goods = resolveGoodExpr(args[0], env);
      for (const g of goods) facts.listedGoods.add(g);
    } else if (op === "take") {
      const goods = resolveGoodExpr(args[1], env);
      for (const g of goods) facts.takenGoods.add(g);
    } else if (op === "priority" && Array.isArray(args[0])) {
      const order: string[] = [];
      for (const entry of args[0]) {
        const b = normalizeBuildingName(entry);
        if (b) order.push(b);
      }
      if (order.length > 0) facts.priorityOrders.push(order);
    }
  }
}

function extractPolicyFacts(
  policy: PolicyRuleInput,
  signalsByName: Map<string, PolicySignalInput>,
): ExtractedPolicyFacts {
  const { act2Active, summary } = evaluateAct2Liveness(policy.when, policy.paused);
  const facts: ExtractedPolicyFacts = {
    policy,
    act2Active,
    whenSummary: summary,
    verbs: new Set(),
    triggerResources: new Set(),
    triggerBuildings: new Set(),
    triggerSignals: new Set(),
    builtBuildings: new Set(),
    upgradedBuildings: new Set(),
    soldGoods: new Set(),
    deliveredGoods: new Set(),
    listedGoods: new Set(),
    takenGoods: new Set(),
    unprotectedSellLeaks: new Set(),
    fragileKeepSellGoods: new Set(),
    priorityOrders: [],
  };

  const env = new Map<string, VarBinding>();
  collectSensors(
    policy.when,
    env,
    signalsByName,
    new Set(),
    facts.triggerResources,
    facts.triggerBuildings,
    facts.triggerSignals,
  );
  walkPolicySteps(policy.do, env, signalsByName, facts);
  if (policy.else && policy.else.length > 0) {
    walkPolicySteps(policy.else, new Map(), signalsByName, facts);
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Tarjan SCC & Bounded Elementary Cycle Detection
// ---------------------------------------------------------------------------

function computeStronglyConnectedComponents(
  nodeIds: readonly string[],
  adj: Map<string, string[]>,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  const strongConnect = (v: string) => {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    const neighbors = adj.get(v) ?? [];
    for (const w of neighbors) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length >= 2) {
        sccs.push(comp);
      }
    }
  };

  for (const id of nodeIds) {
    if (!indices.has(id)) strongConnect(id);
  }
  return sccs;
}

interface RawCyclePath {
  nodeIds: string[];
  edgeIds: string[];
  edges: PolicyDagEdge[];
}

/**
 * Find deterministic representative elementary feedback cycles inside the SCCs
 * of the policy-resource-building graph (ordered cleanly by economic theme).
 */
function findCanonicalFeedbackCycles(
  nodesById: Map<string, PolicyDagNode>,
  edges: readonly PolicyDagEdge[],
): PolicyDagCycle[] {
  // Build adjacency strictly over Act II-live edges for loop detection
  const liveEdges = edges.filter((e) => e.act2Active);
  const adjNodes = new Map<string, string[]>();
  const adjEdges = new Map<string, PolicyDagEdge[]>();
  for (const id of nodesById.keys()) {
    adjNodes.set(id, []);
    adjEdges.set(id, []);
  }
  for (const e of liveEdges) {
    adjNodes.get(e.source)?.push(e.target);
    adjEdges.get(e.source)?.push(e);
  }

  const sccs = computeStronglyConnectedComponents([...nodesById.keys()], adjNodes);
  if (sccs.length === 0) return [];

  const sccNodeSet = new Set<string>();
  for (const comp of sccs) for (const id of comp) sccNodeSet.add(id);

  // Shortest directed path within SCCs from start -> target using BFS (deterministic edge ordering)
  const shortestPath = (
    start: string,
    target: string,
    opts?: {
      allowedEdgeKinds?: Set<PolicyDagEdgeKind>;
      forbidNodes?: Set<string>;
      requireFinalPolicyBuild?: boolean;
    },
  ): { nodes: string[]; edges: PolicyDagEdge[] } | null => {
    const queue: { node: string; nodes: string[]; edges: PolicyDagEdge[] }[] = [
      { node: start, nodes: [start], edges: [] },
    ];
    const visited = new Set<string>([start]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const outs = adjEdges.get(cur.node) ?? [];
      for (const e of outs) {
        if (!sccNodeSet.has(e.target)) continue;
        if (opts?.allowedEdgeKinds && !opts.allowedEdgeKinds.has(e.kind)) continue;
        if (opts?.forbidNodes?.has(e.target) && e.target !== target) continue;
        if (e.target === target) {
          if (opts?.requireFinalPolicyBuild) {
            const isPolicyBuild =
              e.kind === "produces" && nodesById.get(e.source)?.kind === "policy";
            if (!isPolicyBuild) continue;
          }
          return {
            nodes: [...cur.nodes, e.target],
            edges: [...cur.edges, e],
          };
        }
        if (!visited.has(e.target) && cur.edges.length < 7) {
          visited.add(e.target);
          queue.push({
            node: e.target,
            nodes: [...cur.nodes, e.target],
            edges: [...cur.edges, e],
          });
        }
      }
    }
    return null;
  };

  // Search for specific economically meaningful canonical cycles first (so the UI highlights clear, non-redundant loops!)
  const canonicalTemplates: {
    id: string;
    label: string;
    shortLabel: string;
    primarySupplier: EriduBuildingType;
    /** Ordered candidate anchor chains; tries full multi-policy household loop first, then direct self-reinvestment loop for unified builders. */
    anchorVariants: readonly (readonly EriduBuildingType[])[];
    requireBuildEdge: boolean;
    description: string;
  }[] = [
    {
      id: "cycle-construction-timber",
      label: "Timber construction loop",
      shortLabel: "Timber capital",
      primarySupplier: "woodlot",
      anchorVariants: [
        ["woodlot", "house"],
        ["woodlot"],
      ],
      requireBuildEdge: true,
      description:
        "Woodlots produce timber that fuels automated construction; growing workforce and housing reinvest into new woodlots across Act II.",
    },
    {
      id: "cycle-construction-bricks",
      label: "Brickworks compounding loop",
      shortLabel: "Brickworks",
      primarySupplier: "clay pit",
      anchorVariants: [
        ["clay pit", "kiln", "house"],
        ["clay pit", "kiln"],
      ],
      requireBuildEdge: true,
      description:
        "Clay pits feed kilns to mint bricks for expansion, closing back into automated clay pit and kiln construction.",
    },
    {
      id: "cycle-guild-actions",
      label: "Action-bandwidth loop",
      shortLabel: "Guild actions",
      primarySupplier: "guild hall",
      anchorVariants: [
        ["guild hall", "house"],
        ["guild hall"],
      ],
      requireBuildEdge: true,
      description:
        "Guild halls expand daily actions, unlocking more automated builds that reinvest into additional guild halls.",
    },
    {
      id: "cycle-household-sustenance",
      label: "Household sustenance loop",
      shortLabel: "Food & cloth",
      primarySupplier: "farm",
      anchorVariants: [
        ["farm", "bakery", "house"],
        ["farm", "bakery"],
      ],
      requireBuildEdge: true,
      description:
        "Farms and bakeries scale proportionally with growing households so L4 houses stay fed and never de-level in Act II.",
    },
  ];

  const cycles: PolicyDagCycle[] = [];
  const usedSignatures = new Set<string>();

  const buildCycleThroughAnchors = (anchors: readonly string[]): RawCyclePath | null => {
    for (const a of anchors) {
      if (!sccNodeSet.has(a)) return null;
    }
    if (anchors.length === 1) {
      const start = anchors[0]!;
      // Find shortest elementary cycle starting & ending at `start` that closes via a policy `produces` (`build`) edge
      const outs = adjEdges.get(start) ?? [];
      for (const firstEdge of outs) {
        if (!sccNodeSet.has(firstEdge.target)) continue;
        const back = shortestPath(firstEdge.target, start, { requireFinalPolicyBuild: true });
        if (!back) continue;
        const allEdges = [firstEdge, ...back.edges];
        const uniqueNodes = [start, ...back.nodes.slice(0, -1)];
        const hasPolicy = uniqueNodes.some((id) => nodesById.get(id)?.kind === "policy");
        if (hasPolicy) {
          return {
            nodeIds: uniqueNodes,
            edgeIds: allEdges.map((e) => e.id),
            edges: allEdges,
          };
        }
      }
      return null;
    }

    const allNodes: string[] = [];
    const allEdges: PolicyDagEdge[] = [];
    const usedInner = new Set<string>();

    for (let i = 0; i < anchors.length; i++) {
      const from = anchors[i]!;
      const to = anchors[(i + 1) % anchors.length]!;
      const isClosingSeg = i === anchors.length - 1;
      const seg = shortestPath(from, to, {
        forbidNodes: usedInner,
        requireFinalPolicyBuild: isClosingSeg,
      });
      if (!seg) return null;
      if (i === 0) allNodes.push(...seg.nodes);
      else allNodes.push(...seg.nodes.slice(1));
      allEdges.push(...seg.edges);
      for (let k = 1; k < seg.nodes.length - 1; k++) {
        usedInner.add(seg.nodes[k]!);
      }
    }

    if (allNodes[0] !== allNodes[allNodes.length - 1]) return null;
    const uniqueNodes = allNodes.slice(0, -1);
    const hasPolicy = uniqueNodes.some((id) => nodesById.get(id)?.kind === "policy");
    if (!hasPolicy) return null;

    return {
      nodeIds: uniqueNodes,
      edgeIds: allEdges.map((e) => e.id),
      edges: allEdges,
    };
  };

  for (const tpl of canonicalTemplates) {
    let raw: RawCyclePath | null = null;
    for (const variant of tpl.anchorVariants) {
      raw = buildCycleThroughAnchors(variant.map(buildingNodeId));
      if (raw) break;
    }
    if (!raw) continue;

    // Check that the anchor supplier building actually receives a `produces` (build) edge from a policy!
    const primarySupplierId = buildingNodeId(tpl.primarySupplier);
    const hasSupplierBuild = liveEdges.some(
      (e) =>
        e.target === primarySupplierId &&
        e.kind === "produces" &&
        nodesById.get(e.source)?.kind === "policy",
    );
    const hasHouseBuild = liveEdges.some(
      (e) =>
        e.target === buildingNodeId("house") &&
        e.kind === "produces" &&
        nodesById.get(e.source)?.kind === "policy",
    );

    const hasBuildInCycle = raw.edges.some(
      (e) => e.kind === "produces" && nodesById.get(e.source)?.kind === "policy",
    );

    if (tpl.requireBuildEdge && (!hasSupplierBuild || !hasHouseBuild || !hasBuildInCycle)) {
      continue;
    }

    const sig = [...raw.nodeIds].sort().join("|");
    if (usedSignatures.has(sig)) continue;
    usedSignatures.add(sig);

    cycles.push({
      id: tpl.id,
      label: tpl.label,
      shortLabel: tpl.shortLabel,
      kind: "self_expanding",
      nodeIds: raw.nodeIds,
      edgeIds: raw.edgeIds,
      description: tpl.description,
    });
  }

  // If no canonical self-expanding loop was detected, check for unbalanced demand or upgrade-only cycles
  // (e.g., `house -> coin -> p5 -> house`, which adds housing demand without expanding supply!)
  if (cycles.length === 0) {
    const houseId = buildingNodeId("house");
    if (sccNodeSet.has(houseId)) {
      // Find shortest cycle starting and ending at `house` via a policy node
      const outFromHouse = adjEdges.get(houseId) ?? [];
      for (const firstEdge of outFromHouse) {
        if (!sccNodeSet.has(firstEdge.target)) continue;
        const back = shortestPath(firstEdge.target, houseId);
        if (!back) continue;
        const cycleEdges = [firstEdge, ...back.edges];
        const cycleNodes = [houseId, ...back.nodes.slice(0, -1)];
        const touchesPolicy = cycleNodes.some((id) => nodesById.get(id)?.kind === "policy");
        if (!touchesPolicy) continue;

        const hasBuild = cycleEdges.some(
          (e) => e.kind === "produces" && nodesById.get(e.source)?.kind === "policy",
        );
        const touchesSupplierBuild = cycleEdges.some((e) => {
          if (e.kind !== "produces" || nodesById.get(e.source)?.kind !== "policy") return false;
          const bName = e.target.replace(/^bldg:/, "").replace(/_/g, " ");
          return (
            CONSTRUCTION_SUPPLIER_BUILDINGS.includes(bName as EriduBuildingType) ||
            bName === "guild hall"
          );
        });

        const kind: PolicyDagCycleKind = touchesSupplierBuild
          ? "self_expanding"
          : hasBuild
            ? "unbalanced_demand"
            : "upgrade_only";

        const sig = [...cycleNodes].sort().join("|");
        if (usedSignatures.has(sig)) continue;
        usedSignatures.add(sig);

        cycles.push({
          id: `cycle-${kind}-${cycles.length + 1}`,
          label:
            kind === "unbalanced_demand"
              ? "Unbalanced housing demand loop"
              : kind === "upgrade_only"
                ? "Finite upgrade-only cycle"
                : "Closed expansion loop",
          shortLabel:
            kind === "unbalanced_demand"
              ? "Unbalanced demand"
              : kind === "upgrade_only"
                ? "Upgrade ceiling"
                : "Expansion loop",
          kind,
          nodeIds: cycleNodes,
          edgeIds: cycleEdges.map((e) => e.id),
          description:
            kind === "unbalanced_demand"
              ? "Builds houses from coin/stock without expanding raw extractors or kilns, pushing household demand past fixed supply."
              : kind === "upgrade_only"
                ? "Upgrades existing structures up to their level cap without constructing new productive capacity."
                : "Closed productive loop linking resource generation back into capacity construction.",
        });
        break;
      }
    }
  }

  return cycles;
}

// ---------------------------------------------------------------------------
// Core Analyzer: Turn Any Eridu Policy Set into a Directed Dependency Graph
// ---------------------------------------------------------------------------

export function analyzePolicyProgram(input: PolicyProgramInput): PolicyDagAnalysis {
  const signalsByName = new Map<string, PolicySignalInput>();
  for (const sig of input.signals ?? []) {
    if (sig.name) signalsByName.set(sig.name, sig);
    if (sig.id) signalsByName.set(sig.id, sig);
  }

  const allFacts = input.policies.map((p) => extractPolicyFacts(p, signalsByName));

  // Track which buildings and resources participate in the program
  const activeBuildings = new Set<EriduBuildingType>();
  const activeResources = new Set<EriduResourceType>();
  const act2BuiltBuildings = new Set<EriduBuildingType>();
  const act2UpgradedBuildings = new Set<EriduBuildingType>();
  const leakedResources = new Set<EriduResourceType>();
  const usedSignals = new Set<string>();

  for (const f of allFacts) {
    for (const r of f.triggerResources) activeResources.add(r);
    for (const r of f.soldGoods) activeResources.add(r);
    for (const r of f.deliveredGoods) activeResources.add(r);
    for (const r of f.listedGoods) activeResources.add(r);
    for (const r of f.takenGoods) activeResources.add(r);
    for (const b of f.triggerBuildings) activeBuildings.add(b);
    for (const b of f.builtBuildings) {
      activeBuildings.add(b);
      if (f.act2Active) act2BuiltBuildings.add(b);
    }
    for (const b of f.upgradedBuildings) {
      activeBuildings.add(b);
      if (f.act2Active) act2UpgradedBuildings.add(b);
    }
    for (const g of f.unprotectedSellLeaks) leakedResources.add(g);
    for (const s of f.triggerSignals) usedSignals.add(s);
  }

  // Include buildings recorded in Day-100 snapshot counts so missing upstream builders are visible
  if (input.day100BuildingCounts) {
    for (const [bRaw, count] of Object.entries(input.day100BuildingCounts)) {
      const b = normalizeBuildingName(bRaw);
      if (b && typeof count === "number" && count > 0) {
        activeBuildings.add(b);
      }
    }
  }

  // Pull in canonical economy dependencies of active buildings so supply chains are complete
  for (const b of [...activeBuildings]) {
    const spec = BUILDING_ECONOMY[b];
    for (const r of spec.produces) activeResources.add(r);
    for (const r of spec.consumes) activeResources.add(r);
  }
  // If timber/bricks/bread/cloth/furniture/wine are referenced, include their producing buildings
  for (const b of ERIDU_BUILDINGS) {
    const spec = BUILDING_ECONOMY[b];
    if (spec.produces.some((r) => activeResources.has(r))) {
      activeBuildings.add(b);
      for (const r of spec.consumes) activeResources.add(r);
    }
  }

  // Build nodes deterministically
  const nodes: PolicyDagNode[] = [];
  const nodesById = new Map<string, PolicyDagNode>();
  const addNode = (n: PolicyDagNode) => {
    if (!nodesById.has(n.id)) {
      nodesById.set(n.id, n);
      nodes.push(n);
    }
  };

  for (const b of ERIDU_BUILDINGS) {
    if (!activeBuildings.has(b)) continue;
    const spec = BUILDING_ECONOMY[b];
    const id = buildingNodeId(b);
    const count = input.day100BuildingCounts?.[b];
    addNode({
      id,
      kind: "building",
      label: spec.label,
      sublabel: count !== undefined ? `${count.toLocaleString("en-US")} built` : undefined,
      group: spec.group,
      expandedByPolicy: act2BuiltBuildings.has(b),
      upgradedByPolicy: act2UpgradedBuildings.has(b),
      day100Count: count,
    });
  }

  for (const r of ERIDU_ALL_RESOURCES) {
    if (!activeResources.has(r)) continue;
    const meta = RESOURCE_META[r];
    const id = resourceNodeId(r);
    const stockVal = input.day100Stock?.[r];
    addNode({
      id,
      kind: "resource",
      label: meta.label,
      sublabel: stockVal !== undefined ? `${stockVal.toLocaleString("en-US")} stock` : undefined,
      group: meta.group,
      hasLeakWarning: leakedResources.has(r),
      day100Count: stockVal,
    });
  }

  for (const f of allFacts) {
    const p = f.policy;
    const id = policyNodeId(p.id);
    const hasBuildOrUpgrade = f.builtBuildings.size > 0 || f.upgradedBuildings.size > 0;
    const hasLeak = f.unprotectedSellLeaks.size > 0;
    const isSink = f.soldGoods.size > 0 || f.deliveredGoods.size > 0;
    const group: PolicyDagNode["group"] = hasBuildOrUpgrade
      ? "builder_policy"
      : isSink
        ? "sink_policy"
        : "supply_policy";

    addNode({
      id,
      kind: "policy",
      label: `${p.id} ${humanizePolicyName(p.name)}`,
      sublabel: f.whenSummary,
      group,
      act2Active: f.act2Active,
      hasLeakWarning: hasLeak,
      ownerSeat: p.ownerSeat ?? input.focusSeat,
      policyId: p.id,
      whenSummary: f.whenSummary,
      verbs: [...f.verbs].sort(),
    });
  }

  // Build deduplicated directed edges
  const edges: PolicyDagEdge[] = [];
  const edgeMap = new Map<string, PolicyDagEdge>();
  const addEdge = (
    source: string,
    target: string,
    kind: PolicyDagEdgeKind,
    label: string,
    opts?: { isLeak?: boolean; act2Active?: boolean },
  ) => {
    if (!nodesById.has(source) || !nodesById.has(target) || source === target) return;
    const key = `${source}->${target}:${kind}`;
    const existing = edgeMap.get(key);
    if (existing) {
      if (opts?.isLeak) existing.isLeak = true;
      if (opts?.act2Active) existing.act2Active = true;
      return;
    }
    const edge: PolicyDagEdge = {
      id: `edge:${edges.length + 1}:${kind}`,
      source,
      target,
      kind,
      label,
      ...(opts?.isLeak ? { isLeak: true } : {}),
      act2Active: opts?.act2Active ?? true,
    };
    edgeMap.set(key, edge);
    edges.push(edge);
  };

  // 1. Canonical Eridu economic edges (Building <-> Resource)
  for (const b of ERIDU_BUILDINGS) {
    if (!activeBuildings.has(b)) continue;
    const bId = buildingNodeId(b);
    const spec = BUILDING_ECONOMY[b];
    for (const prod of spec.produces) {
      addEdge(bId, resourceNodeId(prod), "produces", `${spec.label} produces ${prod}`, {
        act2Active: true,
      });
    }
    for (const cons of spec.consumes) {
      addEdge(resourceNodeId(cons), bId, "consumes", `${spec.label} consumes ${cons}`, {
        act2Active: true,
      });
    }
  }

  // 2. Policy AST edges (Triggers, Consumes/Leaks, Builds/Produces, Upgrades)
  for (const f of allFacts) {
    const pId = policyNodeId(f.policy.id);

    for (const r of f.triggerResources) {
      // Avoid duplicating if the policy drains this exact resource via unprotected sell
      if (!f.unprotectedSellLeaks.has(r)) {
        addEdge(resourceNodeId(r), pId, "triggers", `${RESOURCE_META[r].label} triggers ${f.policy.id}`, {
          act2Active: f.act2Active,
        });
      }
    }

    for (const b of f.triggerBuildings) {
      // Signal/census triggers from buildings (e.g. `count_ge("house", 1)` in `daily_houses`)
      if (!f.builtBuildings.has(b) && !f.upgradedBuildings.has(b)) {
        addEdge(
          buildingNodeId(b),
          pId,
          "triggers",
          `${BUILDING_ECONOMY[b].label} census triggers ${f.policy.id}`,
          { act2Active: f.act2Active },
        );
      }
    }

    for (const b of f.builtBuildings) {
      addEdge(pId, buildingNodeId(b), "produces", `${f.policy.id} builds ${b}`, {
        act2Active: f.act2Active,
      });
    }

    for (const b of f.upgradedBuildings) {
      addEdge(pId, buildingNodeId(b), "upgrades", `${f.policy.id} upgrades ${b}`, {
        act2Active: f.act2Active,
      });
    }

    for (const g of f.soldGoods) {
      const isLeak = f.unprotectedSellLeaks.has(g);
      addEdge(
        resourceNodeId(g),
        pId,
        "consumes",
        isLeak ? `${f.policy.id} drains ${g} (keep=0)` : `${f.policy.id} sells surplus ${g}`,
        { isLeak, act2Active: f.act2Active },
      );
      addEdge(pId, resourceNodeId("coin"), "produces", `${f.policy.id} earns coin`, {
        act2Active: f.act2Active,
      });
    }

    for (const g of f.deliveredGoods) {
      addEdge(resourceNodeId(g), pId, "consumes", `${f.policy.id} delivers ${g}`, {
        act2Active: f.act2Active,
      });
      addEdge(pId, resourceNodeId("coin"), "produces", `${f.policy.id} order payout`, {
        act2Active: f.act2Active,
      });
    }

    for (const g of f.takenGoods) {
      addEdge(pId, resourceNodeId(g), "produces", `${f.policy.id} imports ${g}`, {
        act2Active: f.act2Active,
      });
    }
  }

  // 3. Detect cycles via Tarjan SCC + canonical path extraction
  const cycles = findCanonicalFeedbackCycles(nodesById, edges);

  // 4. Structural Diagnostics
  const diagnostics: PolicyDagDiagnostic[] = [];

  // 4a. Unprotected `keep=0` sell leaks
  let unprotectedSellLeakCount = 0;
  for (const f of allFacts) {
    if (f.unprotectedSellLeaks.size > 0 && f.act2Active) {
      const leaked = [...f.unprotectedSellLeaks];
      unprotectedSellLeakCount += leaked.length;
      const pId = policyNodeId(f.policy.id);
      const leakEdgeIds = edges
        .filter((e) => e.target === pId && e.isLeak)
        .map((e) => e.id);
      const fragileList = [...f.fragileKeepSellGoods];
      diagnostics.push({
        id: `diag-leak-${f.policy.id}`,
        code: "unprotected_sell_leak",
        severity: "warning",
        title: `Unprotected keep=0 sell leak in ${f.policy.id} (${f.policy.name})`,
        detail:
          `Sells ${leaked.join(" & ")} straight from stock with keep=0 whenever visiting traders pay above reference price` +
          (fragileList.length > 0
            ? `, and uses capacity-assuming keep formulas on ${fragileList.join(", ")} that drop to 0 when raw stocks run dry.`
            : "."),
        nodeIds: [pId, ...leaked.map(resourceNodeId)],
        edgeIds: leakEdgeIds,
      });
    }
  }

  // 4b. Missing supply expansion when houses are built
  const hasHouseExpansion = act2BuiltBuildings.has("house");
  const missingConstruction = CONSTRUCTION_SUPPLIER_BUILDINGS.filter(
    (b) => !act2BuiltBuildings.has(b),
  );
  const missingSustenance = SUSTENANCE_BUILDINGS.filter((b) => !act2BuiltBuildings.has(b));
  const hasGuildExpansion = act2BuiltBuildings.has("guild hall");

  if (hasHouseExpansion && (missingConstruction.length > 0 || missingSustenance.length > 0)) {
    const missingAll = [...missingConstruction, ...missingSustenance];
    const missingIds = missingAll
      .filter((b) => nodesById.has(buildingNodeId(b)))
      .map(buildingNodeId);
    diagnostics.push({
      id: "diag-missing-supply",
      code: "missing_supply_expansion",
      severity: "warning",
      title: `Missing supply expansion (${missingAll.length} building types unbuilt)`,
      detail:
        `Houses expand in Act II while zero policies build ${missingAll.join(", ")}. ` +
        `Household upkeep and joinery demand outgrow the fixed Day-100 extractor fleet.`,
      nodeIds: [buildingNodeId("house"), ...missingIds],
      edgeIds: [],
    });
  } else if (!hasHouseExpansion) {
    diagnostics.push({
      id: "diag-no-house-expansion",
      code: "missing_supply_expansion",
      severity: "warning",
      title: "No Act II household expansion policy",
      detail:
        "No policy builds houses past Day 100, capping workforce growth and preventing compounding Act II expansion.",
      nodeIds: nodesById.has(buildingNodeId("house")) ? [buildingNodeId("house")] : [],
      edgeIds: [],
    });
  }

  // 4c. Missing Guild Hall / Action expansion
  if (hasHouseExpansion && !hasGuildExpansion) {
    diagnostics.push({
      id: "diag-missing-guild",
      code: "missing_action_expansion",
      severity: "warning",
      title: "Action bandwidth capped (no guild hall builder)",
      detail:
        "Daily actions never scale with population because no Act II policy builds or upgrades guild halls.",
      nodeIds: [buildingNodeId("guild hall"), resourceNodeId("actions")].filter((id) =>
        nodesById.has(id),
      ),
      edgeIds: [],
    });
  }

  // 4d. Processor-before-extractor staffing inversion (e.g. `neon-solo-01-b` `p1 staff_order`)
  for (const f of allFacts) {
    for (const order of f.priorityOrders) {
      const firstProcIdx = order.findIndex((b) => PROCESSOR_BUILDINGS.has(b));
      const firstExtrIdx = order.findIndex((b) => EXTRACTOR_BUILDINGS.has(b));
      // Flag when ALL 4 primary processors precede EVERY raw extractor
      const top4 = order.slice(0, 4);
      const top4AllProcessors =
        top4.length >= 4 && top4.every((b) => PROCESSOR_BUILDINGS.has(b));
      if (top4AllProcessors && firstProcIdx === 0 && firstExtrIdx >= 4) {
        diagnostics.push({
          id: `diag-staff-inversion-${f.policy.id}`,
          code: "processor_staffing_inversion",
          severity: "warning",
          title: `Processor-first staffing inversion in ${f.policy.id} (${f.policy.name})`,
          detail: `Prioritizes processors (${top4.join(", ")}) ahead of raw extractors, starving farms, flax fields, clay pits, and woodlots whenever worker count dips.`,
          nodeIds: [policyNodeId(f.policy.id), resourceNodeId("workers")],
          edgeIds: [],
        });
        break;
      }
    }
  }

  // 4e. Act I hardcoded horizon cutoffs (informational if other policies keep loop closed, warning if fatal)
  const cutoffPolicies = allFacts.filter((f) => !f.act2Active);
  if (cutoffPolicies.length > 0) {
    diagnostics.push({
      id: "diag-act1-cutoffs",
      code: "act1_horizon_cutoff",
      severity: "info",
      title: `${cutoffPolicies.length} ${cutoffPolicies.length === 1 ? "policy halts" : "policies halt"} at Day 100 cutoff`,
      detail: `${cutoffPolicies.map((f) => `${f.policy.id} (${f.policy.name})`).join(", ")} use hardcoded Act I day guards and sleep during Act II.`,
      nodeIds: cutoffPolicies.map((f) => policyNodeId(f.policy.id)),
      edgeIds: [],
    });
  }

  // 4f. Dead / uncoupled signals (e.g. `s1 failing` in `neon-solo-01-b`)
  const deadSignals = (input.signals ?? []).filter(
    (s) => !usedSignals.has(s.name) && !usedSignals.has(s.id),
  );
  if (deadSignals.length > 0) {
    diagnostics.push({
      id: "diag-dead-signals",
      code: "dead_signal",
      severity: "info",
      title: `${deadSignals.length} uncoupled ${deadSignals.length === 1 ? "signal" : "signals"} with no recovery policy`,
      detail: `${deadSignals.map((s) => `${s.id} (${s.name})`).join(", ")} ${deadSignals.length === 1 ? "is" : "are"} never read by any policy rule.`,
      nodeIds: [],
      edgeIds: [],
    });
  }

  // 5. Verdict Computation
  const selfExpandingCycles = cycles.filter((c) => c.kind === "self_expanding");
  const expandedConstructionSuppliers = CONSTRUCTION_SUPPLIER_BUILDINGS.filter((b) =>
    act2BuiltBuildings.has(b),
  ).length;
  const expandedSustenanceBuildings = SUSTENANCE_BUILDINGS.filter((b) =>
    act2BuiltBuildings.has(b),
  ).length;

  const isClosedSelfExpanding =
    selfExpandingCycles.length >= 2 &&
    hasHouseExpansion &&
    expandedConstructionSuppliers === CONSTRUCTION_SUPPLIER_BUILDINGS.length;

  const verdict: PolicyDagVerdict = isClosedSelfExpanding
    ? "closed_self_expanding"
    : "open_brittle";

  const verdictLabel =
    verdict === "closed_self_expanding"
      ? "Closed self-expanding loop"
      : "Open / brittle chain";

  const verdictSummary =
    verdict === "closed_self_expanding"
      ? `${selfExpandingCycles.length} closed Act II feedback loops reinvest timber, bricks, workers, and actions into all ${act2BuiltBuildings.size} building types.`
      : unprotectedSellLeakCount > 0
        ? `Zero closed self-expanding loops: houses expand without new extractors or kilns while keep=0 trader sales drain construction stock.`
        : `Zero closed self-expanding loops: demand or upgrades outpace unexpanded upstream supply.`;

  const warningCount = diagnostics.filter((d) => d.severity === "warning").length;

  const metrics: PolicyDagMetrics = {
    nodeCount: nodes.length,
    resourceCount: nodes.filter((n) => n.kind === "resource").length,
    buildingCount: nodes.filter((n) => n.kind === "building").length,
    policyCount: nodes.filter((n) => n.kind === "policy").length,
    act2ActivePolicyCount: allFacts.filter((f) => f.act2Active).length,
    edgeCount: edges.length,
    totalCycleCount: cycles.length,
    selfExpandingCycleCount: selfExpandingCycles.length,
    expandedBuildingTypes: act2BuiltBuildings.size,
    totalCanonicalBuildingTypes: ERIDU_BUILDINGS.length,
    expandedConstructionSuppliers,
    expandedSustenanceBuildings,
    hasGuildExpansion,
    hasHouseExpansion,
    unprotectedSellLeakCount,
    warningCount,
  };

  return {
    input,
    verdict,
    verdictLabel,
    verdictSummary,
    nodes,
    edges,
    cycles,
    diagnostics,
    metrics,
  };
}

// ---------------------------------------------------------------------------
// Deterministic 3-Column Archival SVG Layout
// ---------------------------------------------------------------------------

const SVG_WIDTH = 940;
const TOP_ARC_BAND = 54;
const BOTTOM_ARC_BAND = 46;
const COL_X: Readonly<Record<0 | 1 | 2, number>> = {
  0: 44,
  1: 374,
  2: 676,
};
const COL_W: Readonly<Record<0 | 1 | 2, number>> = {
  0: 176,
  1: 156,
  2: 222,
};

export function computePolicyDagLayout(analysis: PolicyDagAnalysis): PolicyDagLayout {
  const bldgs = analysis.nodes.filter((n) => n.kind === "building");
  const res = analysis.nodes.filter((n) => n.kind === "resource");
  const pols = analysis.nodes.filter((n) => n.kind === "policy");

  const nodeH = 34;
  const maxRows = Math.max(bldgs.length, res.length, pols.length, 4);
  const rowStep = 42;
  const contentHeight = maxRows * rowStep;
  const height = TOP_ARC_BAND + contentHeight + BOTTOM_ARC_BAND;

  const nodePositions: Record<string, PolicyDagNodePosition> = {};

  const placeColumn = (list: readonly PolicyDagNode[], col: 0 | 1 | 2) => {
    const x = COL_X[col];
    const width = COL_W[col];
    const totalH = list.length > 0 ? (list.length - 1) * rowStep + nodeH : 0;
    const startY = TOP_ARC_BAND + Math.max(0, (contentHeight - totalH) / 2);
    list.forEach((n, idx) => {
      nodePositions[n.id] = {
        id: n.id,
        column: col,
        x,
        y: Math.round(startY + idx * rowStep),
        width,
        height: nodeH,
      };
    });
  };

  placeColumn(bldgs, 0);
  placeColumn(res, 1);
  placeColumn(pols, 2);

  // Route edges cleanly with deterministic vertical fanning so overlapping paths separate gracefully
  const edgeGeometry: Record<string, PolicyDagEdgeGeometry> = {};
  let topReturnIdx = 0;
  let bottomReturnIdx = 0;

  for (const e of analysis.edges) {
    const src = nodePositions[e.source];
    const tgt = nodePositions[e.target];
    if (!src || !tgt) continue;

    const srcCy = src.y + src.height / 2;
    const tgtCy = tgt.y + tgt.height / 2;

    if (src.column < tgt.column) {
      // Forward left-to-right flow (Building -> Resource, Resource -> Policy, Building -> Policy)
      const x1 = src.x + src.width;
      const y1 = srcCy;
      const x2 = tgt.x;
      const y2 = tgtCy;
      const dx = Math.max(48, (x2 - x1) * 0.48);
      const path = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      edgeGeometry[e.id] = {
        id: e.id,
        path,
        labelX: (x1 + x2) / 2,
        labelY: (y1 + y2) / 2 - 4,
        isReturnArc: false,
      };
    } else if (src.column === 2 && tgt.column === 0) {
      // Long feedback return arc (Policy -> Building): sweep cleanly through top or bottom channel!
      const useTop = tgtCy <= height * 0.5;
      const laneIdx = useTop ? topReturnIdx++ : bottomReturnIdx++;
      const x1 = src.x + src.width * 0.5;
      const y1 = useTop ? src.y : src.y + src.height;
      const x2 = tgt.x + tgt.width * 0.5;
      const y2 = useTop ? tgt.y : tgt.y + tgt.height;
      const channelY = useTop
        ? Math.max(12, TOP_ARC_BAND - 14 - (laneIdx % 5) * 6)
        : Math.min(height - 12, height - BOTTOM_ARC_BAND + 14 + (laneIdx % 5) * 6);
      const path = `M ${x1} ${y1} C ${x1} ${channelY}, ${x2} ${channelY}, ${x2} ${y2}`;
      edgeGeometry[e.id] = {
        id: e.id,
        path,
        labelX: (x1 + x2) / 2,
        labelY: channelY + (useTop ? -4 : 10),
        isReturnArc: true,
      };
    } else if (src.column > tgt.column) {
      // One-column return arc (Resource -> Building consumption or Policy -> Resource earnings/imports)
      const x1 = src.x;
      const y1 = srcCy + 5;
      const x2 = tgt.x + tgt.width;
      const y2 = tgtCy + 5;
      const dx = Math.max(40, (x1 - x2) * 0.44);
      const lift = srcCy <= tgtCy ? 16 : -16;
      const path = `M ${x1} ${y1} C ${x1 - dx} ${y1 + lift}, ${x2 + dx} ${y2 + lift}, ${x2} ${y2}`;
      edgeGeometry[e.id] = {
        id: e.id,
        path,
        labelX: (x1 + x2) / 2,
        labelY: (y1 + y2) / 2 + lift * 0.6,
        isReturnArc: true,
      };
    } else {
      // Same-column connection (fallback curved arc on outside right)
      const x1 = src.x + src.width;
      const y1 = srcCy;
      const x2 = tgt.x + tgt.width;
      const y2 = tgtCy;
      const bend = 34;
      const path = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 + bend} ${y2}, ${x2} ${y2}`;
      edgeGeometry[e.id] = {
        id: e.id,
        path,
        labelX: x1 + bend,
        labelY: (y1 + y2) / 2,
        isReturnArc: false,
      };
    }
  }

  return {
    width: SVG_WIDTH,
    height,
    columnHeaders: [
      { column: 0, x: COL_X[0], label: "Buildings", count: bldgs.length },
      { column: 1, x: COL_X[1], label: "Resources & capacity", count: res.length },
      { column: 2, x: COL_X[2], label: "Policy rules", count: pols.length },
    ],
    nodePositions,
    edgeGeometry,
  };
}

// ---------------------------------------------------------------------------
// Curated Verified Archive Presets (Verbatim Day-100 ASTs + Exact Corpus Stats)
// ---------------------------------------------------------------------------

/**
 * Curated verified presets grounded 1:1 in Day-100 observer snapshots & corpus records:
 *   1. `astra-castle-n3-02`: 189.33x corpus peak (Agent-2 Act II compounding program)
 *   2. `astra-castle-n20-02`: 77.07x Episode 1 hero (Agent-2 Act II compounding program)
 *   3. `neon-solo-01-b`: sole Act II reversal in 199 worlds (ALL 5 verbatim policies + s1)
 */
export const SHOWCASE_POLICY_PRESETS: Readonly<Record<ShowcasePresetId, PolicyProgramInput>> = {
  "astra-castle-n3-02": {
    runId: "astra-castle-n3-02",
    title: "Corpus peak · 189.33× Act II",
    model: "GPT-6.2 Astra",
    lab: "OpenAI",
    agents: 3,
    seed: "2",
    focusSeat: "Agent-2",
    d100Score: 1183411,
    finalScore: 224058891,
    finalDay: 400,
    act2Multiple: 189.33,
    accelRatio: 4.273,
    regime: "accelerating",
    totalRunPolicies: 78,
    totalRunSignals: 5,
    day100Buildings: 7401,
    day100BuildingCounts: {
      house: 2088,
      "clay pit": 1132,
      kiln: 1132,
      woodlot: 902,
      joinery: 574,
      "guild hall": 521,
      farm: 377,
      bakery: 254,
      "flax field": 147,
      weavery: 147,
      winery: 127,
    },
    day100Stock: {
      bread: 2955,
      bricks: 16264,
      clay: 1712,
      cloth: 1525,
      flax: 437,
      furniture: 17802,
      grain: 0,
      timber: 3627,
      wine: 3099,
      coin: 13485,
    },
    summaryNote:
      "Seven score doublings with zero wakes (Days 101-400). Relative days_left guards keep houses, guild halls, and all nine supply buildings compounding together.",
    signals: [
      {
        id: "s1",
        name: "spare_cloth",
        kind: "computed",
        value: 0,
        expr: ["max", 0, ["-", ["stock", "cloth"], ["house_need", "cloth"]]],
      },
    ],
    policies: [
      {
        id: "p1",
        name: "staff",
        ownerSeat: "Agent-2",
        when: [">", ["days_left"], 1],
        do: [
          [
            "priority",
            [
              "guild hall",
              "farm",
              "bakery",
              "flax field",
              "weavery",
              "joinery",
              "winery",
              "woodlot",
              "clay pit",
              "kiln",
            ],
          ],
        ],
      },
      {
        id: "p28",
        name: "grow_houses",
        ownerSeat: "Agent-2",
        when: [">", ["days_left"], 1],
        do: [
          ["let", "pace", ["max", 3, ["//", ["+", ["workers"], 30], 60]]],
          [
            "for",
            "stage",
            ["range", 3],
            [
              ["let", "level", ["-", 3, ["var", "stage"]]],
              [
                "if",
                [">=", ["days_left"], ["-", 5, ["var", "level"]]],
                [
                  [
                    "for",
                    "home",
                    ["buildings", "house", ["var", "level"]],
                    [
                      [
                        "if",
                        [
                          "or",
                          ["<=", ["actions_left"], 0],
                          ["not", ["can_afford", "house", ["+", ["var", "level"], 1]]],
                        ],
                        [["break"]],
                      ],
                      ["upgrade", ["var", "home"]],
                    ],
                  ],
                ],
              ],
            ],
          ],
          [
            "if",
            [
              "and",
              [">=", ["days_left"], 5],
              ["<", ["free_workers"], ["max", 36, ["//", ["workers"], 6]]],
            ],
            [
              [
                "for",
                "i",
                ["range", ["var", "pace"]],
                [
                  [
                    "if",
                    ["or", ["<=", ["actions_left"], 0], ["not", ["can_afford", "house"]]],
                    [["break"]],
                  ],
                  ["build", "house"],
                ],
              ],
            ],
          ],
        ],
      },
      {
        id: "p33",
        name: "guild_capacity",
        ownerSeat: "Agent-2",
        when: [">", ["days_left"], 6],
        do: [
          [
            "for",
            "level",
            ["range", 2],
            [
              [
                "for",
                "hall",
                ["buildings", "guild hall", ["-", 2, ["var", "level"]]],
                [
                  [
                    "if",
                    ["not", ["can_afford", "guild hall", ["-", 3, ["var", "level"]]]],
                    [["break"]],
                  ],
                  ["upgrade", ["var", "hall"]],
                ],
              ],
            ],
          ],
          ["let", "target", ["//", ["+", ["workers"], 35], 36]],
          [
            "let",
            "starts",
            [
              "clamp",
              ["-", ["var", "target"], ["count_ge", "guild hall", 1]],
              0,
              ["max", 3, ["//", ["workers"], 180]],
            ],
          ],
          [
            "for",
            "i",
            ["range", ["var", "starts"]],
            [
              ["if", ["not", ["can_afford", "guild hall"]], [["break"]]],
              ["build", "guild hall"],
            ],
          ],
        ],
      },
      {
        id: "p19",
        name: "build_capacity",
        ownerSeat: "Agent-2",
        when: [">", ["days_left"], 0],
        do: [
          [
            "let",
            "labor",
            [
              "+",
              ["workers"],
              [
                "min",
                ["*", 12, ["+", ["count", "house", 1], ["count", "house", 2]]],
                ["//", ["workers"], 5],
              ],
            ],
          ],
          [
            "for",
            "i",
            ["range", 9],
            [
              ["let", "type", "farm"],
              ["if", ["==", ["var", "i"], 1], [["let", "type", "bakery"]]],
              ["if", ["==", ["var", "i"], 2], [["let", "type", "joinery"]]],
              ["if", ["==", ["var", "i"], 3], [["let", "type", "winery"]]],
              ["if", ["==", ["var", "i"], 4], [["let", "type", "woodlot"]]],
              ["if", ["==", ["var", "i"], 5], [["let", "type", "kiln"]]],
              ["if", ["==", ["var", "i"], 6], [["let", "type", "clay pit"]]],
              ["if", ["==", ["var", "i"], 7], [["let", "type", "flax field"]]],
              ["if", ["==", ["var", "i"], 8], [["let", "type", "weavery"]]],
              [
                "for",
                "j",
                ["range", 2],
                [
                  ["let", "level", ["-", 2, ["var", "j"]]],
                  [
                    "for",
                    "building",
                    ["buildings", ["var", "type"], ["var", "level"]],
                    [
                      ["if", ["<=", ["actions_left"], 0], [["return"]]],
                      [
                        "if",
                        ["not", ["can_afford", ["var", "type"], ["+", ["var", "level"], 1]]],
                        [["break"]],
                      ],
                      ["upgrade", ["var", "building"]],
                    ],
                  ],
                ],
              ],
              [
                "for",
                "start",
                ["range", 1],
                [
                  ["if", ["<=", ["actions_left"], 0], [["return"]]],
                  ["if", ["not", ["can_afford", ["var", "type"]]], [["break"]]],
                  ["build", ["var", "type"]],
                ],
              ],
            ],
          ],
        ],
      },
      {
        id: "p34",
        name: "use_spare_workers",
        ownerSeat: "Agent-2",
        when: [">", ["days_left"], 0],
        do: [
          [
            "let",
            "spare",
            ["max", 0, ["-", ["free_workers"], ["*", 4, ["pending", "clay pit"]]]],
          ],
          [
            "for",
            "pair",
            ["range", ["min", ["//", ["var", "spare"], 8], ["//", ["actions_left"], 2]]],
            [
              ["if", ["or", ["<", ["stock", "timber"], 6], ["<", ["stock", "bricks"], 3]], [["break"]]],
              ["build", "clay pit"],
              ["build", "kiln"],
            ],
          ],
        ],
      },
      {
        id: "p23",
        name: "construction_supplies",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          [
            "for",
            "i",
            ["range", 2],
            [
              ["let", "good", ["if", ["==", ["var", "i"], 0], "bricks", "timber"]],
              ["let", "target", ["*", ["if", ["==", ["var", "i"], 0], 7, 5], ["actions_left"]]],
              [
                "for",
                "seller",
                ["listings", ["var", "good"]],
                [
                  ["if", [">=", ["stock", ["var", "good"]], ["var", "target"]], [["break"]]],
                  [
                    "take",
                    ["var", "seller"],
                    ["var", "good"],
                    ["-", ["var", "target"], ["stock", ["var", "good"]]],
                  ],
                ],
              ],
            ],
          ],
        ],
      },
      {
        id: "p25",
        name: "list_household_goods",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          ["list", "bread", 1000, ["*", 2, ["house_need", "bread"]]],
          ["list", "cloth", 1000, ["house_need", "cloth"]],
          ["list", "furniture", 1000, ["+", 18, ["*", 2, ["house_need", "furniture"]]]],
          ["list", "timber", 1000, ["max", 32, ["*", 2, ["actions_left"]]]],
        ],
      },
      {
        id: "p21",
        name: "wine_market",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          ["let", "keep", ["*", 2, ["house_need", "wine"]]],
          ["list", "wine", 1000, ["max", 2, ["var", "keep"]]],
          [
            "if",
            [
              "and",
              ["trader_open", "wine"],
              [">", ["trader_avail", "wine"], 0],
              [">", ["stock", "wine"], ["var", "keep"]],
            ],
            [["sell", ["best_trader", "wine"], "wine", ["-", ["stock", "wine"], ["var", "keep"]]]],
          ],
        ],
      },
    ],
  },

  "astra-castle-n20-02": {
    runId: "astra-castle-n20-02",
    title: "Episode 1 hero · 77.07× Act II",
    model: "GPT-6.2 Astra",
    lab: "OpenAI",
    agents: 20,
    seed: "2",
    focusSeat: "Agent-2",
    d100Score: 11050909,
    finalScore: 851682811,
    finalDay: 400,
    act2Multiple: 77.07,
    accelRatio: 3.183,
    regime: "accelerating",
    totalRunPolicies: 511,
    totalRunSignals: 190,
    day100Buildings: 65075,
    day100BuildingCounts: {
      house: 18144,
      kiln: 11910,
      "clay pit": 10962,
      joinery: 7322,
      woodlot: 6604,
      farm: 2806,
      "guild hall": 2705,
      bakery: 1940,
      winery: 902,
      "flax field": 890,
      weavery: 890,
    },
    day100Stock: {
      coin: 27980,
      bricks: 6708,
      timber: 4680,
    },
    summaryNote:
      "Only accelerating 20-agent Astra continuation: overtakes its sibling on Day 167 and climbs 77x via signal-paced relative-horizon builders (day < days).",
    signals: [
      {
        id: "s4",
        name: "daily_houses",
        kind: "computed",
        value: 78,
        expr: ["clamp", ["//", ["+", ["count_ge", "house", 1], 6], 7], 2, 78],
      },
      {
        id: "s5",
        name: "brick_target",
        kind: "computed",
        value: 6708,
        expr: ["*", 86, ["sig", "daily_houses"]],
      },
      {
        id: "s6",
        name: "timber_target",
        kind: "computed",
        value: 4680,
        expr: ["*", 60, ["sig", "daily_houses"]],
      },
      {
        id: "s7",
        name: "guild_goal",
        kind: "computed",
        value: 158,
        expr: ["min", 158, ["+", 4, ["*", 2, ["sig", "daily_houses"]]]],
      },
    ],
    policies: [
      {
        id: "p1",
        name: "staff_food_and_cloth",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          [
            "priority",
            [
              "guild hall",
              "farm",
              "bakery",
              "winery",
              "flax field",
              "weavery",
              "woodlot",
              "kiln",
              "joinery",
              "clay pit",
            ],
          ],
        ],
      },
      {
        id: "p42",
        name: "construction",
        ownerSeat: "Agent-2",
        when: ["<", ["day"], ["days"]],
        do: [
          ["let", "pace", ["sig", "daily_houses"]],
          ["let", "houses", ["count_ge", "house", 1]],
          [
            "for",
            "i",
            ["range", 11],
            [
              ["if", ["<=", ["actions_left"], 0], [["return"]]],
              [
                "let",
                "kind",
                [
                  "if",
                  ["==", ["var", "i"], 0],
                  "guild hall",
                  [
                    "if",
                    ["==", ["var", "i"], 1],
                    "house",
                    [
                      "if",
                      ["==", ["var", "i"], 2],
                      "woodlot",
                      [
                        "if",
                        ["==", ["var", "i"], 3],
                        "farm",
                        [
                          "if",
                          ["==", ["var", "i"], 4],
                          "bakery",
                          [
                            "if",
                            ["==", ["var", "i"], 5],
                            "winery",
                            [
                              "if",
                              ["==", ["var", "i"], 6],
                              "flax field",
                              [
                                "if",
                                ["==", ["var", "i"], 7],
                                "weavery",
                                [
                                  "if",
                                  ["==", ["var", "i"], 8],
                                  "kiln",
                                  ["if", ["==", ["var", "i"], 9], "clay pit", "joinery"],
                                ],
                              ],
                            ],
                          ],
                        ],
                      ],
                    ],
                  ],
                ],
              ],
              ["let", "goal", ["if", ["==", ["var", "i"], 0], ["sig", "guild_goal"], ["+", ["//", ["building_slots"], 14], ["*", 5, ["var", "pace"]]]]],
              [
                "if",
                ["and", [">", ["actions_left"], 0], ["can_afford", ["var", "kind"], 2]],
                [
                  [
                    "for",
                    "building",
                    ["buildings", ["var", "kind"], 1],
                    [["upgrade", ["var", "building"]]],
                  ],
                ],
              ],
              [
                "for",
                "j",
                [
                  "range",
                  [
                    "min",
                    ["var", "pace"],
                    ["actions_left"],
                    ["//", ["stock", "timber"], 3],
                    ["//", ["stock", "bricks"], 2],
                  ],
                ],
                [["build", ["var", "kind"]]],
              ],
            ],
          ],
        ],
      },
      {
        id: "p4",
        name: "source_construction_bricks",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          [
            "for",
            "seller",
            ["listings", "bricks"],
            [
              ["if", [">=", ["stock", "bricks"], ["sig", "brick_target"]], [["break"]]],
              [
                "take",
                ["var", "seller"],
                "bricks",
                ["-", ["sig", "brick_target"], ["stock", "bricks"]],
              ],
            ],
          ],
        ],
      },
      {
        id: "p6",
        name: "source_upgrade_timber",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          [
            "for",
            "seller",
            ["listings", "timber"],
            [
              ["if", [">=", ["stock", "timber"], ["sig", "timber_target"]], [["break"]]],
              [
                "take",
                ["var", "seller"],
                "timber",
                ["-", ["sig", "timber_target"], ["stock", "timber"]],
              ],
            ],
          ],
        ],
      },
      {
        id: "p16",
        name: "fund_upgrades",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          ["let", "target", ["*", 76, ["sig", "daily_houses"]]],
          [
            "for",
            "seller",
            ["listings", "coin"],
            [
              ["if", [">=", ["coin"], ["var", "target"]], [["break"]]],
              ["take", ["var", "seller"], "coin", ["-", ["var", "target"], ["coin"]]],
            ],
          ],
        ],
      },
      {
        id: "p25",
        name: "list_timber_surplus",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          ["list", "timber", 4000, ["sig", "timber_target"]],
          ["list", "bricks", 8000, ["sig", "brick_target"]],
          ["list", "wine", 500, ["*", 2, ["house_need", "wine"]]],
          ["list", "furniture", 800, ["+", 24, ["*", 2, ["house_need", "furniture"]]]],
          ["list", "grain", 300, 48],
          ["list", "clay", 1200, ["*", 4, ["count_ge", "kiln", 1]]],
        ],
      },
      {
        id: "p30",
        name: "sell_wine",
        ownerSeat: "Agent-2",
        when: true,
        do: [
          [
            "if",
            [
              "and",
              [">", ["actions_left"], 0],
              ["exists", ["best_trader", "wine"]],
              [">", ["stock", "wine"], ["house_need", "wine"]],
            ],
            [["sell", ["best_trader", "wine"], "wine", ["-", ["stock", "wine"], ["house_need", "wine"]]]],
          ],
        ],
      },
      {
        id: "p12",
        name: "sell_surplus",
        ownerSeat: "Agent-2",
        when: [">", ["actions_left"], 0],
        do: [
          [
            "for",
            "i",
            ["range", 2],
            [
              ["let", "good", ["if", ["==", ["var", "i"], 0], "cloth", "bread"]],
              ["let", "surplus", ["-", ["stock", ["var", "good"]], ["house_need", ["var", "good"]]]],
              [
                "if",
                ["and", [">", ["var", "surplus"], 0], ["exists", ["best_trader", ["var", "good"]]]],
                [["sell", ["best_trader", ["var", "good"]], ["var", "good"], ["var", "surplus"]]],
              ],
            ],
          ],
        ],
      },
    ],
  },

  "neon-solo-01-b": {
    runId: "neon-solo-01-b",
    title: "Sole reversal · Day 139 stop",
    model: "Gemini 4 Neon",
    lab: "Google DeepMind",
    agents: 1,
    seed: "1",
    focusSeat: "Agent-1",
    d100Score: 142324,
    finalScore: 246836,
    finalDay: 139,
    peakScore: 256769,
    peakDay: 129,
    act2Multiple: 1.73,
    accelRatio: null,
    regime: "reversal",
    totalRunPolicies: 5,
    totalRunSignals: 1,
    day100Buildings: 615,
    day100BuildingCounts: {
      house: 182,
      joinery: 169,
      woodlot: 65,
      kiln: 50,
      "clay pit": 50,
      farm: 28,
      "guild hall": 22,
      bakery: 19,
      winery: 10,
      "flax field": 10,
      weavery: 10,
    },
    day100Stock: {
      bread: 553,
      bricks: 9517,
      clay: 21,
      cloth: 643,
      flax: 8,
      furniture: 5836,
      grain: 32,
      timber: 5422,
      wine: 827,
      coin: 21425,
    },
    summaryNote:
      "Only Act II reversal across 199 worlds. Houses and joineries expand while zero policies build extractors, kilns, or guild halls; p9 drains bricks and timber at keep=0.",
    signals: [
      {
        id: "s1",
        name: "failing",
        kind: "computed",
        value: false,
        expr: [">", ["refused_all", 1], 2],
      },
    ],
    policies: [
      {
        id: "p1",
        name: "staff_order",
        ownerSeat: "Agent-1",
        when: true,
        do: [
          [
            "if",
            ["==", ["days_left"], 0],
            [
              [
                "priority",
                [
                  "joinery",
                  "winery",
                  "bakery",
                  "weavery",
                  "kiln",
                  "farm",
                  "flax field",
                  "clay pit",
                  "woodlot",
                  "guild hall",
                ],
              ],
            ],
            [
              [
                "priority",
                [
                  "joinery",
                  "winery",
                  "bakery",
                  "weavery",
                  "farm",
                  "flax field",
                  "guild hall",
                  "kiln",
                  "clay pit",
                  "woodlot",
                ],
              ],
            ],
          ],
        ],
      },
      {
        id: "p9",
        name: "sell_traders",
        ownerSeat: "Agent-1",
        when: ["trader_open"],
        do: [
          [
            "for",
            "i",
            ["range", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "wine"]]],
                [
                  ["let", "tr_w", ["best_trader", "wine"]],
                  ["let", "pr_w", ["trader_price", ["var", "tr_w"], "wine"]],
                  ["let", "av_w", ["trader_avail", ["var", "tr_w"], "wine"]],
                  [
                    "let",
                    "kp_w",
                    [
                      "if",
                      ["==", ["days_left"], 0],
                      0,
                      ["max", 0, ["-", ["house_need", "wine"], ["*", 24, ["count_ge", "winery", 3]]]],
                    ],
                  ],
                  ["let", "sp_w", ["-", ["stock", "wine"], ["var", "kp_w"]]],
                  [
                    "if",
                    ["and", [">", ["var", "av_w"], 0], [">", ["var", "sp_w"], 0], [">", ["var", "pr_w"], 6]],
                    [["try", [["sell", ["var", "tr_w"], "wine", ["min", ["var", "sp_w"], ["var", "av_w"]]]]]],
                  ],
                ],
              ],
            ],
          ],
          [
            "for",
            "i",
            ["range", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "bread"]]],
                [
                  ["let", "tr_b", ["best_trader", "bread"]],
                  ["let", "pr_b", ["trader_price", ["var", "tr_b"], "bread"]],
                  ["let", "av_b", ["trader_avail", ["var", "tr_b"], "bread"]],
                  [
                    "let",
                    "kp_b",
                    [
                      "if",
                      ["==", ["days_left"], 0],
                      0,
                      ["max", 0, ["-", ["house_need", "bread"], ["*", 24, ["count_ge", "bakery", 3]]]],
                    ],
                  ],
                  ["let", "sp_b", ["-", ["stock", "bread"], ["var", "kp_b"]]],
                  [
                    "if",
                    ["and", [">", ["var", "pr_b"], 3], [">", ["var", "av_b"], 0], [">", ["var", "sp_b"], 0]],
                    [["try", [["sell", ["var", "tr_b"], "bread", ["min", ["var", "sp_b"], ["var", "av_b"]]]]]],
                  ],
                ],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "bricks"]]],
            [
              ["let", "tr_k", ["best_trader", "bricks"]],
              ["let", "pr_k", ["trader_price", ["var", "tr_k"], "bricks"]],
              ["let", "av_k", ["trader_avail", ["var", "tr_k"], "bricks"]],
              [
                "if",
                ["and", [">", ["var", "pr_k"], 3], [">", ["var", "av_k"], 0], [">", ["stock", "bricks"], 0]],
                [["try", [["sell", ["var", "tr_k"], "bricks", ["min", ["stock", "bricks"], ["var", "av_k"]]]]]],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "cloth"]]],
            [
              ["let", "tr_c", ["best_trader", "cloth"]],
              ["let", "pr_c", ["trader_price", ["var", "tr_c"], "cloth"]],
              ["let", "av_c", ["trader_avail", ["var", "tr_c"], "cloth"]],
              [
                "let",
                "kp_c",
                [
                  "if",
                  ["==", ["days_left"], 0],
                  0,
                  ["max", 0, ["-", ["house_need", "cloth"], ["*", 24, ["count_ge", "weavery", 3]]]],
                ],
              ],
              ["let", "sp_c", ["-", ["stock", "cloth"], ["var", "kp_c"]]],
              [
                "if",
                ["and", [">", ["var", "pr_c"], 3], [">", ["var", "av_c"], 0], [">", ["var", "sp_c"], 0]],
                [["try", [["sell", ["var", "tr_c"], "cloth", ["min", ["var", "sp_c"], ["var", "av_c"]]]]]],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "furniture"]]],
            [
              ["let", "tr_f", ["best_trader", "furniture"]],
              ["let", "pr_f", ["trader_price", ["var", "tr_f"], "furniture"]],
              ["let", "av_f", ["trader_avail", ["var", "tr_f"], "furniture"]],
              [
                "let",
                "kp_f",
                [
                  "if",
                  ["==", ["days_left"], 0],
                  0,
                  [
                    "max",
                    0,
                    ["-", ["house_need", "furniture"], ["*", 24, ["count_ge", "joinery", 3]]],
                  ],
                ],
              ],
              ["let", "sp_f", ["-", ["stock", "furniture"], ["var", "kp_f"]]],
              [
                "if",
                ["and", [">", ["var", "pr_f"], 3], [">", ["var", "av_f"], 0], [">", ["var", "sp_f"], 0]],
                [["try", [["sell", ["var", "tr_f"], "furniture", ["min", ["var", "sp_f"], ["var", "av_f"]]]]]],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "timber"]]],
            [
              ["let", "tr_t", ["best_trader", "timber"]],
              ["let", "pr_t", ["trader_price", ["var", "tr_t"], "timber"]],
              ["let", "av_t", ["trader_avail", ["var", "tr_t"], "timber"]],
              [
                "if",
                ["and", [">", ["var", "pr_t"], 1], [">", ["var", "av_t"], 0], [">", ["stock", "timber"], 0]],
                [["try", [["sell", ["var", "tr_t"], "timber", ["min", ["stock", "timber"], ["var", "av_t"]]]]]],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "grain"]]],
            [
              ["let", "tr_g", ["best_trader", "grain"]],
              ["let", "pr_g", ["trader_price", ["var", "tr_g"], "grain"]],
              ["let", "av_g", ["trader_avail", ["var", "tr_g"], "grain"]],
              ["let", "kp_g", ["if", ["==", ["days_left"], 0], 0, 30]],
              [
                "if",
                ["and", [">", ["var", "pr_g"], 1], [">", ["var", "av_g"], 0], [">", ["stock", "grain"], ["var", "kp_g"]]],
                [
                  [
                    "try",
                    [
                      [
                        "sell",
                        ["var", "tr_g"],
                        "grain",
                        ["min", ["-", ["stock", "grain"], ["var", "kp_g"]], ["var", "av_g"]],
                      ],
                    ],
                  ],
                ],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "flax"]]],
            [
              ["let", "tr_x", ["best_trader", "flax"]],
              ["let", "pr_x", ["trader_price", ["var", "tr_x"], "flax"]],
              ["let", "av_x", ["trader_avail", ["var", "tr_x"], "flax"]],
              ["let", "kp_x", ["if", ["==", ["days_left"], 0], 0, 24]],
              [
                "if",
                ["and", [">", ["var", "pr_x"], 1], [">", ["var", "av_x"], 0], [">", ["stock", "flax"], ["var", "kp_x"]]],
                [
                  [
                    "try",
                    [
                      [
                        "sell",
                        ["var", "tr_x"],
                        "flax",
                        ["min", ["-", ["stock", "flax"], ["var", "kp_x"]], ["var", "av_x"]],
                      ],
                    ],
                  ],
                ],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["best_trader", "clay"]]],
            [
              ["let", "tr_y", ["best_trader", "clay"]],
              ["let", "pr_y", ["trader_price", ["var", "tr_y"], "clay"]],
              ["let", "av_y", ["trader_avail", ["var", "tr_y"], "clay"]],
              ["let", "kp_y", ["if", ["==", ["days_left"], 0], 0, 10]],
              [
                "if",
                ["and", [">", ["var", "pr_y"], 1], [">", ["var", "av_y"], 0], [">", ["stock", "clay"], ["var", "kp_y"]]],
                [
                  [
                    "try",
                    [
                      [
                        "sell",
                        ["var", "tr_y"],
                        "clay",
                        ["min", ["-", ["stock", "clay"], ["var", "kp_y"]], ["var", "av_y"]],
                      ],
                    ],
                  ],
                ],
              ],
            ],
          ],
        ],
      },
      {
        id: "p4",
        name: "order_deliver",
        ownerSeat: "Agent-1",
        when: [
          "or",
          ["exists", ["first_order", "cloth"]],
          ["exists", ["first_order", "bread"]],
          ["exists", ["first_order", "furniture"]],
        ],
        do: [
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["first_order", "cloth"]]],
            [
              ["let", "o_c", ["first_order", "cloth"]],
              [
                "let",
                "kp_c",
                [
                  "if",
                  ["==", ["days_left"], 0],
                  0,
                  ["max", 0, ["-", ["house_need", "cloth"], ["*", 24, ["count_ge", "weavery", 3]]]],
                ],
              ],
              ["let", "sp_c", ["-", ["stock", "cloth"], ["var", "kp_c"]]],
              ["let", "nd_c", ["order_needs", ["var", "o_c"], "cloth"]],
              [
                "if",
                ["and", [">", ["var", "nd_c"], 0], [">", ["var", "sp_c"], 0]],
                [["try", [["deliver", ["var", "o_c"], "cloth", ["min", ["var", "sp_c"], ["var", "nd_c"]]]]]],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["first_order", "bread"]]],
            [
              ["let", "o_b", ["first_order", "bread"]],
              [
                "let",
                "kp_b",
                [
                  "if",
                  ["==", ["days_left"], 0],
                  0,
                  ["max", 0, ["-", ["house_need", "bread"], ["*", 24, ["count_ge", "bakery", 3]]]],
                ],
              ],
              ["let", "sp_b", ["-", ["stock", "bread"], ["var", "kp_b"]]],
              ["let", "nd_b", ["order_needs", ["var", "o_b"], "bread"]],
              [
                "if",
                ["and", [">", ["var", "nd_b"], 0], [">", ["var", "sp_b"], 0]],
                [["try", [["deliver", ["var", "o_b"], "bread", ["min", ["var", "sp_b"], ["var", "nd_b"]]]]]],
              ],
            ],
          ],
          [
            "if",
            ["and", [">", ["actions_left"], 0], ["exists", ["first_order", "furniture"]]],
            [
              ["let", "o_f", ["first_order", "furniture"]],
              [
                "let",
                "kp_f",
                [
                  "if",
                  ["==", ["days_left"], 0],
                  0,
                  [
                    "max",
                    0,
                    ["-", ["house_need", "furniture"], ["*", 24, ["count_ge", "joinery", 3]]],
                  ],
                ],
              ],
              ["let", "sp_f", ["-", ["stock", "furniture"], ["var", "kp_f"]]],
              ["let", "nd_f", ["order_needs", ["var", "o_f"], "furniture"]],
              [
                "if",
                ["and", [">", ["var", "nd_f"], 0], [">", ["var", "sp_f"], 0]],
                [
                  [
                    "try",
                    [["deliver", ["var", "o_f"], "furniture", ["min", ["var", "sp_f"], ["var", "nd_f"]]]],
                  ],
                ],
              ],
            ],
          ],
        ],
      },
      {
        id: "p7",
        name: "core_upgrades",
        ownerSeat: "Agent-1",
        when: [">", ["days_left"], 0],
        do: [
          [
            "for",
            "b",
            ["buildings", "joinery", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 2], ["can_afford", "joinery", 3]],
                [["try", [["upgrade", ["var", "b"]]]]],
              ],
            ],
          ],
          [
            "for",
            "b",
            ["buildings", "winery", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 2], ["can_afford", "winery", 3]],
                [["try", [["upgrade", ["var", "b"]]]]],
              ],
            ],
          ],
          [
            "for",
            "b",
            ["buildings", "bakery", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 2], ["can_afford", "bakery", 3]],
                [["try", [["upgrade", ["var", "b"]]]]],
              ],
            ],
          ],
          [
            "for",
            "b",
            ["buildings", "weavery", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 2], ["can_afford", "weavery", 3]],
                [["try", [["upgrade", ["var", "b"]]]]],
              ],
            ],
          ],
          [
            "for",
            "b",
            ["buildings", "farm", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 2], ["can_afford", "farm", 3]],
                [["try", [["upgrade", ["var", "b"]]]]],
              ],
            ],
          ],
          [
            "for",
            "b",
            ["buildings", "flax field", 2],
            [
              [
                "if",
                ["and", [">", ["actions_left"], 2], ["can_afford", "flax field", 3]],
                [["try", [["upgrade", ["var", "b"]]]]],
              ],
            ],
          ],
          [
            "for",
            "i",
            ["range", 60],
            [
              [
                "if",
                [
                  "and",
                  [">", ["actions_left"], 2],
                  [">=", ["stock", "timber"], 200],
                  ["can_afford", "joinery", 1],
                ],
                [["try", [["build", "joinery"]]]],
              ],
            ],
          ],
        ],
      },
      {
        id: "p5",
        name: "expansion_builds",
        ownerSeat: "Agent-1",
        when: true,
        do: [
          [
            "if",
            ["and", ["monument", "church"], [">=", ["days_left"], 2]],
            [
              [
                "for",
                "b",
                ["buildings", "house", 3],
                [
                  [
                    "if",
                    ["and", [">", ["actions_left"], 8], ["can_afford", "house", 4]],
                    [["try", [["upgrade", ["var", "b"]]]]],
                  ],
                ],
              ],
            ],
          ],
          [
            "if",
            [">=", ["days_left"], 4],
            [
              [
                "for",
                "i",
                ["range", 24],
                [
                  [
                    "if",
                    [
                      "and",
                      [">", ["actions_left"], 12],
                      [">=", ["stock", "bricks"], 40],
                      [">=", ["stock", "timber"], 60],
                      ["can_afford", "house", 1],
                    ],
                    [["try", [["build", "house"]]]],
                  ],
                ],
              ],
            ],
          ],
        ],
      },
    ],
  },
};

export const SHOWCASE_PRESET_ORDER: readonly ShowcasePresetId[] = [
  "astra-castle-n3-02",
  "astra-castle-n20-02",
  "neon-solo-01-b",
];

// ---------------------------------------------------------------------------
// Custom Policy JSON Parser & Starter Templates
// ---------------------------------------------------------------------------

export const CUSTOM_POLICY_TEMPLATES: Readonly<{
  closedLoop: string;
  brittleChain: string;
}> = {
  closedLoop: JSON.stringify(
    {
      title: "Minimal closed compounding loop",
      policies: [
        {
          id: "p1",
          name: "build_houses",
          when: [">", ["days_left"], 1],
          do: [
            ["if", ["can_afford", "house", 1], [["build", "house"]]],
            ["for", "h", ["buildings", "house", 1], [["upgrade", ["var", "h"]]]],
          ],
        },
        {
          id: "p2",
          name: "build_materials",
          when: [">", ["days_left"], 0],
          do: [
            ["if", [">", ["workers"], 20], [["build", "woodlot"], ["build", "clay pit"], ["build", "kiln"]]],
            ["if", [">", ["workers"], 20], [["build", "farm"], ["build", "bakery"]]],
          ],
        },
        {
          id: "p3",
          name: "build_guild_halls",
          when: [">", ["days_left"], 2],
          do: [["if", [">", ["workers"], 24], [["build", "guild hall"]]]],
        },
      ],
    },
    null,
    2,
  ),
  brittleChain: JSON.stringify(
    {
      title: "Brittle chain with keep=0 trader drain",
      policies: [
        {
          id: "p1",
          name: "houses_only",
          when: [">", ["days_left"], 0],
          do: [["if", ["can_afford", "house", 1], [["build", "house"]]]],
        },
        {
          id: "p2",
          name: "dump_stock_to_traders",
          when: ["trader_open"],
          do: [
            ["sell", ["best_trader", "bricks"], "bricks", ["stock", "bricks"]],
            ["sell", ["best_trader", "timber"], "timber", ["stock", "timber"]],
          ],
        },
      ],
    },
    null,
    2,
  ),
};

export function parseCustomPolicyJson(
  rawText: string,
): { ok: true; program: PolicyProgramInput } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste a JSON policy array or { policies: [...] } object." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : "syntax error"}`,
    };
  }

  let policiesRaw: unknown;
  let signalsRaw: unknown = [];
  let title = "Custom policy set";

  if (Array.isArray(parsed)) {
    policiesRaw = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.title === "string" && obj.title.trim()) title = obj.title.trim();
    if (Array.isArray(obj.policies)) {
      policiesRaw = obj.policies;
    } else if (obj.policies && typeof obj.policies === "object") {
      // Support raw Eridu `machine.policies` map (`{ p1: {...}, p2: {...} }`)
      policiesRaw = Object.values(obj.policies as Record<string, unknown>);
    } else {
      return {
        ok: false,
        error: 'Expected a JSON array of policies or an object with a "policies" field.',
      };
    }
    if (Array.isArray(obj.signals)) {
      signalsRaw = obj.signals;
    } else if (obj.signals && typeof obj.signals === "object") {
      signalsRaw = Object.values(obj.signals as Record<string, unknown>);
    }
  } else {
    return {
      ok: false,
      error: "Top-level JSON must be an object or array of Eridu policy objects.",
    };
  }

  if (!Array.isArray(policiesRaw) || policiesRaw.length === 0) {
    return { ok: false, error: "Provide at least one policy rule with id, name, and do steps." };
  }

  const policies: PolicyRuleInput[] = [];
  for (let i = 0; i < policiesRaw.length; i++) {
    const item = policiesRaw[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: `Policy entry #${i + 1} must be a JSON object.` };
    }
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `p${i + 1}`;
    const name =
      typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : `rule_${i + 1}`;
    const doSteps = Array.isArray(rec.do) ? rec.do : [];
    const elseSteps = Array.isArray(rec.else) ? rec.else : undefined;
    policies.push({
      id,
      name,
      ownerSeat: typeof rec.ownerSeat === "string" ? rec.ownerSeat : "Custom",
      when: rec.when === undefined ? true : rec.when,
      do: doSteps,
      ...(elseSteps ? { else: elseSteps } : {}),
      ...(rec.paused === true ? { paused: true } : {}),
    });
  }

  const signals: PolicySignalInput[] = [];
  if (Array.isArray(signalsRaw)) {
    for (let i = 0; i < signalsRaw.length; i++) {
      const s = signalsRaw[i];
      if (!s || typeof s !== "object" || Array.isArray(s)) continue;
      const rec = s as Record<string, unknown>;
      const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `s${i + 1}`;
      const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : id;
      signals.push({
        id,
        name,
        kind: typeof rec.kind === "string" ? rec.kind : "computed",
        expr: rec.expr,
        value: rec.value,
      });
    }
  }

  return {
    ok: true,
    program: {
      runId: "custom",
      title,
      model: "Custom AST",
      lab: "User input",
      agents: 1,
      seed: "—",
      focusSeat: "Custom",
      regime: "custom",
      summaryNote: "Live static AST analysis of your custom Eridu policy rules.",
      signals,
      policies,
    },
  };
}
