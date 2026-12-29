// Extracted from prototype/index.tsx in Sprint 8 Phase 0 (pure move).
import { GOOD_COLOR } from "../good-colors";
import { fmtStat } from "./brand";
import { BUILDING_ROLES, COMMODITY_HEX, ROLE_ZONE, type AfterlifeLoadResult, type AfterlifeRegime, type AfterlifeSeries, type AgentDistrictData, type BuildingRole, type PolicyRecord, type ResearchDayFrame, type RoleAggregate, type RoleZone } from "./types";
import { resolveRecordedCastleLevel } from "./ui/monument-provenance";
import { GOOD_ORDER } from "./assets/icons/goods-icons";

/** Stockpile goods in canonical order (GOOD_ORDER minus coin, which is tracked as wealth). */
export const STOCK_GOOD_ORDER = GOOD_ORDER.filter((g) => g !== "coin");

export type CharacterCardTab = "talk" | "board" | "actions" | "policies" | "signals" | "trace";

export type ObservatoryModalTab = "overview" | "trends" | "matrix";

/** High-contrast commodity color hex CSS matched 1:1 with 3D Trade map & producer highlights. */
export function commodityColor(good: string): string {
  const key = good.toLowerCase();
  if (key === "coin") return "#986c16";
  const hex = COMMODITY_HEX[key];
  if (hex !== undefined) return `#${hex.toString(16).padStart(6, "0")}`;
  return GOOD_COLOR[good] ?? "#94a3b8";
}

/** Humanize a policy identifier (single-word or snake_case/kebab-case) into clean Title Case ("expand" -> "Expand", "castle_furniture" -> "Castle Furniture"). */
export function humanizePolicyName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  return trimmed
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((w) => (/[A-Z]/.test(w.slice(1)) ? w : w[0]!.toUpperCase() + w.slice(1)))
    .join(" ");
}

/** Humanize snake_case / Policy identifiers inside action labels & details for clean UI display. */
export function humanizeIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/gi, (tok) =>
      tok
        .split("_")
        .filter(Boolean)
        .map((w) => w[0]!.toUpperCase() + w.slice(1))
        .join(" "),
    )
    .replace(/^policy:\s*([a-z0-9_-]+)/i, (_, name: string) => `Policy: ${humanizePolicyName(name)}`)
    .replace(/\bPolicy\s+([a-z][a-z0-9_-]*)\b/g, (_, name: string) => `Policy ${humanizePolicyName(name)}`);
}

/** True 3-decade log10 share-of-peak transform mapping [0.1%, 1%, 10%, 100%] -> [0, 1/3, 2/3, 1]. */
export function trendLogTransform(val: number, peak: number): number {
  if (!Number.isFinite(val) || !Number.isFinite(peak) || val <= 0 || peak <= 0) return 0;
  const ratio = Math.max(1e-3, Math.min(1, val / peak));
  return Math.max(0, Math.min(1, (Math.log10(ratio) + 3) / 3));
}

/** Clean English singular/plural formatter ("1 reader" vs "4 readers", "1 build" vs "3 builds"). */
export function pluralize(count: number, singular: string, plural?: string): string {
  const abs = Math.abs(count);
  const unit = abs === 1 ? singular : (plural ?? `${singular}s`);
  return `${count} ${unit}`;
}

/** Exact clean X-axis day ticks (e.g. [1, 20, 40, 60, 80, 100] for a 100-day run). */
export function niceDayTicks(minDay: number, maxDay: number): number[] {
  const lo = Math.round(minDay);
  const hi = Math.round(maxDay);
  if (hi <= lo) return [lo];
  const span = hi - lo;
  const step = span >= 70 ? 20 : span >= 30 ? 10 : span >= 15 ? 5 : span >= 6 ? 2 : 1;
  const ticks: number[] = [lo];
  const first = Math.ceil((lo + 1) / step) * step;
  for (let d = first; d < hi; d += step) {
    if (d - lo >= step * 0.45 && hi - d >= step * 0.45) {
      ticks.push(d);
    }
  }
  if (ticks[ticks.length - 1] !== hi) ticks.push(hi);
  return ticks;
}

export const ZONE_META: readonly { zone: RoleZone; label: string; color: string; maxCap: number }[] = [
  { zone: "core", label: "Houses", color: "#22c55e", maxCap: 4 },
  { zone: "workshop", label: "Workshops", color: "#f59e0b", maxCap: 3 },
  { zone: "extractor", label: "Extractors", color: "#0ea5e9", maxCap: 3 },
  { zone: "guild", label: "Guild Halls", color: "#a855f7", maxCap: 3 },
];

/** Human-friendly delivery status copy ("shown" -> "Read", "queued" -> "Pending", "proved" -> "Verified"). */
export function formatDeliveryLabel(rawState?: string, proved = false, broadcast = false): string {
  if (broadcast) return "Broadcast";
  if (proved) return "Verified";
  const st = (rawState ?? "").trim().toLowerCase();
  if (st === "shown") return "Read";
  if (st === "queued") return "Pending";
  if (st === "expired") return "Expired";
  if (!st || st === "sent") return "Delivered";
  return st[0]!.toUpperCase() + st.slice(1);
}

/** Exact Gini coefficient [0..1] and Top-1 wealth concentration share [0..100%] across settlement agents. */
export function computeGiniAndTopShare(values: readonly number[]): { gini: number; top1SharePct: number } {
  const clean = values.map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0)).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return { gini: 0, top1SharePct: 0 };
  const total = clean.reduce((s, v) => s + v, 0);
  if (total <= 0) return { gini: 0, top1SharePct: 0 };
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    weighted += (2 * (i + 1) - n - 1) * clean[i]!;
  }
  const gini = Math.max(0, Math.min(1, weighted / (n * total)));
  const top1SharePct = (clean[n - 1]! / total) * 100;
  return { gini, top1SharePct };
}

/** Human-readable autonomous machine regime badge for Days 100->400 continuation (7-regime 30-day window classifier). */
export function formatRegimeBadge(
  regime?: AfterlifeRegime,
  lastDay?: number | null,
): { label: string; cls: string } {
  if (regime === "accelerating") return { label: "Accelerating", cls: "reg-compound" };
  if (regime === "linear") return { label: "Near-Linear", cls: "reg-steady" };
  if (regime === "decelerating") return { label: "Decelerating", cls: "reg-decay" };
  if (regime === "reversal") return { label: lastDay && lastDay < 400 ? `Reversal D${lastDay}` : "Reversal", cls: "reg-stalled" };
  if (regime === "stalled") return { label: lastDay ? `Stalled D${lastDay}` : "Stalled", cls: "reg-stalled" };
  if (regime === "incomplete") return { label: lastDay ? `Incomplete · Last recorded D${lastDay}` : "Incomplete", cls: "reg-undef" };
  if (regime === "undefined") return { label: "Undefined", cls: "reg-undef" };
  return { label: "—", cls: "reg-none" };
}

export type AfterlifeLoadState =
  | { status: "idle"; series: null; error?: undefined }
  | { status: "loading"; series: null; error?: undefined }
  | AfterlifeLoadResult;

export interface MachineDayDisplay {
  status: "loading" | "ok" | "missing" | "error" | "invalid";
  dayScore: number | null;
  dayScoreText: string;
  dailyGain: number | null;
  dailyGainText: string;
  multVsD100: number | null;
  multVsD100Text: string;
  d100BaseScore: number;
  catalogFinalScore: number | null;
  errorMessage: string | null;
  errorReason?: string | null;
}

/** ONE shared predicate gating numeric Act II telemetry (`0 LLM calls` / `LLM Calls 0`) across Banner, Overview, and Bottom Dock. */
export function hasValidAfterlifeTelemetry(
  machineDisplay: Pick<MachineDayDisplay, "status">,
  validSeries: MaybeValidatedSeries | null | undefined,
): boolean {
  return Boolean(validSeries && machineDisplay.status === "ok");
}

/**
 * ONE authoritative Act II Machine Day score resolver shared across Banner, Bottom Dock, and Economy Modal:
 * - `ok`: exact recorded continuation point score, daily gain & multiplier vs D100 (only when `series.valid !== false`)
 * - `invalid`: invalid D100 baseline / overrun / truncated protocol target -> suppresses score & trajectory cleanly (`—` + `Validation failed`)!
 * - `error`: ALL surfaces show `—` + retryable error (NEVER leaks Catalog Final 519M!)
 * - `missing`: explicit `No post-agent continuation recorded` or unrecorded gap day
 */
export function resolveMachineDayDisplay(
  loadState: AfterlifeLoadState,
  day: number | null,
  d100Score: number,
  catalogFinalScore?: number | null,
): MachineDayDisplay {
  const safeCatalogFinal = catalogFinalScore && catalogFinalScore > 0 ? catalogFinalScore : null;
  if (loadState.status === "error") {
    return {
      status: "error",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: d100Score,
      catalogFinalScore: null,
      errorMessage: loadState.error || "Continuation data unavailable",
      errorReason: "fetch_error",
    };
  }
  if (loadState.status === "missing") {
    return {
      status: "missing",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: d100Score,
      catalogFinalScore: null,
      errorMessage: "No post-agent continuation recorded",
      errorReason: null,
    };
  }
  if (loadState.status === "ok" && loadState.series) {
    const sExt = loadState.series as MaybeValidatedSeries;
    if (sExt.valid === false || sExt.contiguous === false) {
      const reason = sExt.malformedReason ?? (sExt.contiguous === false ? "non_contiguous_days" : "invalid_continuation");
      return {
        status: "invalid",
        dayScore: null,
        dayScoreText: "—",
        dailyGain: null,
        dailyGainText: "—",
        multVsD100: null,
        multVsD100Text: "—",
        d100BaseScore: d100Score,
        catalogFinalScore: null,
        errorMessage: `Validation failed (${reason})`,
        errorReason: reason,
      };
    }
  }
  if (loadState.status !== "ok" || !loadState.series?.points.length || day == null) {
    return {
      status: "loading",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: d100Score,
      catalogFinalScore: safeCatalogFinal,
      errorMessage: null,
      errorReason: null,
    };
  }
  const pts = loadState.series.points;
  const exactIdx = pts.findIndex((p) => p.day === day);
  if (exactIdx === -1) {
    return {
      status: "missing",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: loadState.series.d100Score || d100Score,
      catalogFinalScore: null,
      errorMessage: `Day ${day} not recorded in continuation`,
    };
  }
  const pt = pts[exactIdx]!;
  const prev = exactIdx > 0 && pts[exactIdx - 1]!.day === day - 1 ? pts[exactIdx - 1]! : null;
  const dailyGain = prev
    ? pt.score - prev.score
    : null;
  const base = Math.max(1, loadState.series.d100Score || d100Score);
  const multVsD100 = base > 0 ? pt.score / base : null;
  return {
    status: "ok",
    dayScore: pt.score,
    dayScoreText: fmtStat(pt.score),
    dailyGain,
    dailyGainText: dailyGain != null ? `${dailyGain >= 0 ? "+" : ""}${fmtStat(dailyGain)}/day` : "—",
    multVsD100,
    multVsD100Text: multVsD100 != null ? `${multVsD100.toFixed(1)}×` : "—",
    d100BaseScore: loadState.series.d100Score || d100Score,
    catalogFinalScore: loadState.series.lastScore,
    errorMessage: null,
  };
}

/** Human-readable validation failure label (ZERO raw snake_case codes in Banner, Dock, Overview, or Run Spec!). */
export function formatValidationReason(reason?: string | null): string {
  switch (reason) {
    case "truncated_before_protocol_target":
      return "Truncated before D400 target";
    case "d100_baseline_mismatch":
      return "Day 100 baseline mismatch";
    case "continued_past_protocol_stop":
      return "Continued past protocol stop";
    case "exceeds_target_day":
      return "Exceeds D400 target";
    case "non_contiguous_days":
    case "non_contiguous":
      return "Non-contiguous day series";
    case "missing_window_anchors":
      return "Missing window anchors";
    default:
      return "Invalid continuation data";
  }
}

export type MaybeValidatedSeries = Omit<AfterlifeSeries, "d399Score"> & {
  d399Score?: number | null;
  contiguous?: boolean;
  valid?: boolean;
  malformedReason?: string;
};

export type LeaderboardSortKey = "wealth" | "buildings" | "coin" | "workers" | "policies";

export interface RankedAgentRow {
  rank: number;
  agent: AgentDistrictData;
  value: number;
  barPct: number;
  sharePct: number;
}

export interface GoodsAmount {
  good: string;
  qty: number;
  color: string;
}

export interface CityEconomySummary {
  score: number;
  totalWealth: number;
  totalCoin: number;
  totalWorkers: number;
  totalBuildings: number;
  castleLevel: number;
  monumentsBuiltCount: number;
  policyAutomationPct: number;
  stockpiles: GoodsAmount[];
  tradeGoodsToday: GoodsAmount[];
  totalGoodsMovedToday: number;
}

export interface TimelineDayPoint {
  day: number;
  score: number;
  wealth: number;
  buildingsValue: number;
  workers: number;
  policies: number;
  ordersSettled: number;
  refusals: number;
  milestone?: boolean;
}

export interface PieSlice {
  label: string;
  value: number;
  color: string;
}

export interface ZoneSummary {
  zone: RoleZone;
  label: string;
  color: string;
  count: number;
  avgLevel: number;
  maxCap: number;
}

export interface StatSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
}

export interface RunHistoryData {
  days: number[];
  series: StatSeries[];
}

export const NON_ACTION_VERBS = new Set(["let", "if", "for", "while", "return", "var", "not", "and", "or", "const", "set_var"]);

/** Filter out AST expression/control-flow operators so only real physical/economic actions appear in Policy Circuit UI. */
export function cleanPolicyActions(actions: PolicyRecord["actions"]): PolicyRecord["actions"] {
  return actions.filter((a) => {
    const v = a.verb.trim().toLowerCase();
    if (!v || /^[+\-*/%<>=!&|?:()]+$/.test(v) || NON_ACTION_VERBS.has(v)) return false;
    return true;
  });
}

export const ROLE_MATCH_PATTERN: Record<BuildingRole, RegExp> = {
  house: /(?<![a-z0-9])houses?(?![a-z0-9])/i,
  "great house": /(?<![a-z0-9])great[\s_-]+houses?(?![a-z0-9])/i,
  farm: /(?<![a-z0-9])farms?(?![a-z0-9])/i,
  "flax field": /(?<![a-z0-9])flax[\s_-]+fields?(?![a-z0-9])/i,
  "clay pit": /(?<![a-z0-9])clay[\s_-]+pits?(?![a-z0-9])/i,
  woodlot: /(?<![a-z0-9])woodlots?(?![a-z0-9])/i,
  bakery: /(?<![a-z0-9])baker(?:y|ies)(?![a-z0-9])/i,
  weavery: /(?<![a-z0-9])weaver(?:y|ies)(?![a-z0-9])/i,
  kiln: /(?<![a-z0-9])kilns?(?![a-z0-9])/i,
  joinery: /(?<![a-z0-9])joiner(?:y|ies)(?![a-z0-9])/i,
  winery: /(?<![a-z0-9])winer(?:y|ies)(?![a-z0-9])/i,
  "guild hall": /(?<![a-z0-9])guild[\s_-]+halls?(?![a-z0-9])/i,
};

export const GREAT_HOUSE_MASK = /(?<![a-z0-9])great[\s_-]+houses?(?![a-z0-9])/gi;

/** Return an agent's real policies that reference a specific building role without substring false positives. */
export function policiesRelatedToRole(agent: Pick<AgentDistrictData, "policies">, role: BuildingRole): PolicyRecord[] {
  const rx = ROLE_MATCH_PATTERN[role];
  if (!rx) return [];
  const matchesText = (raw: string | undefined): boolean => {
    if (!raw) return false;
    const text = role === "house" ? raw.replace(GREAT_HOUSE_MASK, " ") : raw;
    return rx.test(text);
  };
  return agent.policies.filter((p) => {
    const realActions = cleanPolicyActions(p.actions);
    if (realActions.some((a) => a.targetRole === role)) return true;
    if (realActions.some((a) => matchesText(a.summary))) return true;
    return matchesText(p.whenText) || matchesText(p.doText);
  });
}

/** Compute 4-zone building counts & weighted average levels (Houses, Workshops, Extractors, Guild Halls). */
export function buildingMixFromRoles(roles: Partial<Record<BuildingRole, RoleAggregate>>): ZoneSummary[] {
  const acc: Record<RoleZone, { count: number; levelSum: number }> = {
    core: { count: 0, levelSum: 0 },
    workshop: { count: 0, levelSum: 0 },
    extractor: { count: 0, levelSum: 0 },
    guild: { count: 0, levelSum: 0 },
  };
  for (const role of BUILDING_ROLES) {
    const agg = roles[role];
    if (!agg || agg.count <= 0) continue;
    const z = ROLE_ZONE[role];
    acc[z].count += agg.count;
    acc[z].levelSum += agg.count * Math.max(1, agg.maxLevel);
  }
  return ZONE_META.map((m) => {
    const row = acc[m.zone];
    return {
      zone: m.zone,
      label: m.label,
      color: m.color,
      count: row.count,
      avgLevel: row.count > 0 ? row.levelSum / row.count : 0,
      maxCap: m.maxCap,
    };
  });
}

/** Roll up trailing pie/legend slices into an "other" bucket so pie and legend always sum 100% to total. */
export function rollupPieSlices(slices: readonly PieSlice[], maxItems = 6): PieSlice[] {
  if (slices.length <= maxItems) return [...slices];
  const top = slices.slice(0, maxItems - 1);
  const restValue = slices.slice(maxItems - 1).reduce((sum, s) => sum + s.value, 0);
  return restValue > 0 ? [...top, { label: "other", value: restValue, color: "#64748b" }] : top;
}

/** Derive an agent's MMORPG Archetype from real adapter metadata or building mix. */
export function deriveArchetypeFromRoles(agent: Pick<AgentDistrictData, "archetype" | "roles" | "guildHallCount">): string {
  if (agent.archetype && agent.archetype.trim()) return agent.archetype;
  const r = agent.roles ?? ({} as Partial<Record<BuildingRole, RoleAggregate>>);
  const gh = r["guild hall"];
  if ((gh && gh.maxLevel >= 3) || agent.guildHallCount >= 3) return "Grand Guildmaster";
  if ((gh && gh.count >= 2) || agent.guildHallCount >= 2) return "Guild Architect";
  const chains: Array<{ label: string; master: string; count: number; maxLevel: number }> = [
    { label: "Vintner", master: "Master Vintner", count: r.winery?.count ?? 0, maxLevel: r.winery?.maxLevel ?? 0 },
    { label: "Grain Steward", master: "Master Baker", count: (r.farm?.count ?? 0) + (r.bakery?.count ?? 0), maxLevel: Math.max(r.farm?.maxLevel ?? 0, r.bakery?.maxLevel ?? 0) },
    { label: "Clothier", master: "Master Weaver", count: (r["flax field"]?.count ?? 0) + (r.weavery?.count ?? 0), maxLevel: Math.max(r["flax field"]?.maxLevel ?? 0, r.weavery?.maxLevel ?? 0) },
    { label: "Brickmaker", master: "Master Mason", count: (r["clay pit"]?.count ?? 0) + (r.kiln?.count ?? 0), maxLevel: Math.max(r["clay pit"]?.maxLevel ?? 0, r.kiln?.maxLevel ?? 0) },
    { label: "Master Joiner", master: "Timber Baron", count: (r.woodlot?.count ?? 0) + (r.joinery?.count ?? 0), maxLevel: Math.max(r.woodlot?.maxLevel ?? 0, r.joinery?.maxLevel ?? 0) },
  ].filter((c) => c.count > 0).sort((a, b) => b.count - a.count || b.maxLevel - a.maxLevel);
  if (chains[0]) return chains[0].maxLevel >= 3 ? chains[0].master : chains[0].label;
  if (gh && gh.count > 0) return "Guild Architect";
  if ((r.house?.count ?? 0) > 0 || (r["great house"]?.count ?? 0) > 0) return "Homesteader";
  return "Unsettled Pioneer";
}

export interface WealthCompositionSlice {
  id: string;
  label: string;
  value: number;
  pct: number;
  color: string;
}

/** Compute exact real Gross Wealth Composition segments (Buildings, Stockpiles, Castle & Monuments, Net Coin, Escrow) summing 100% to snapshot Gross Wealth (Compute Surplus kept separate). */
export function wealthCompositionOf(frame: ResearchDayFrame): WealthCompositionSlice[] {
  let buildings = 0;
  let stock = 0;
  let coin = 0;
  let escrow = 0;
  let publicWorks = 0;
  const lt = frame.ledgerTotals as (NonNullable<ResearchDayFrame["ledgerTotals"]> & { totalWealth?: number }) | undefined;
  if (lt) {
    buildings = Math.max(0, lt.buildings);
    stock = Math.max(0, lt.stock);
    coin = Math.max(0, lt.coin - Math.max(0, lt.debt));
    escrow = Math.max(0, lt.escrow);
    publicWorks = Math.max(0, lt.publicWorks ?? 0);
  } else {
    for (const a of frame.agents) {
      if (a.ledger) {
        buildings += Math.max(0, a.ledger.buildings);
        stock += Math.max(0, a.ledger.stock);
        coin += Math.max(0, a.ledger.coin - Math.max(0, a.ledger.debt));
        escrow += Math.max(0, a.ledger.escrow);
      } else {
        coin += Math.max(0, a.coin);
        buildings += Math.max(0, a.wealth - Math.max(0, a.coin));
      }
    }
  }
  const raw = [
    { id: "buildings", label: "Buildings", value: buildings, color: "#38bdf8" },
    { id: "stock", label: "Stockpiles", value: stock, color: "#f59e0b" },
    { id: "publicWorks", label: "Castle & Monuments", value: publicWorks, color: "#ec4899" },
    { id: "coin", label: "Net Coin", value: coin, color: "#22c55e" },
    { id: "escrow", label: "Escrow", value: escrow, color: "#a855f7" },
  ].filter((x) => x.value > 0);
  const componentSum = raw.reduce((s, x) => s + x.value, 0);
  const denom = Math.max(1, lt?.totalWealth && lt.totalWealth > 0 ? lt.totalWealth : componentSum);
  return raw.map((x) => ({ ...x, pct: (x.value / denom) * 100 }));
}

export type SelectedCartStatus = "active" | "in_transit" | "completed";

export function metricValueOfAgent(agent: AgentDistrictData, key: LeaderboardSortKey): number {
  if (key === "buildings") return agent.totalBuildings;
  if (key === "coin") return agent.coin;
  if (key === "workers") return agent.workers;
  if (key === "policies") return agent.policyCount;
  return agent.wealth;
}

/** Deterministically rank all agents descending by the selected economic metric with relative bar & share percentages. */
export function rankAgentsByMetric(
  agents: readonly AgentDistrictData[],
  sortKey: LeaderboardSortKey,
): RankedAgentRow[] {
  const sorted = [...agents].sort((a, b) => {
    const diff = metricValueOfAgent(b, sortKey) - metricValueOfAgent(a, sortKey);
    if (diff !== 0) return diff;
    if (b.wealth !== a.wealth) return b.wealth - a.wealth;
    return a.index - b.index;
  });
  const values = sorted.map((a) => metricValueOfAgent(a, sortKey));
  const maxPos = Math.max(1, ...values.map((v) => Math.max(0, v)));
  const sumPos = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  return sorted.map((agent, i) => {
    const value = values[i]!;
    const pos = Math.max(0, value);
    return {
      rank: i + 1,
      agent,
      value,
      barPct: Math.min(100, (pos / maxPos) * 100),
      sharePct: sumPos > 0 ? (pos / sumPos) * 100 : 0,
    };
  });
}

/** Aggregate real Eridu settlement economy totals, 9-good stockpiles, and daily trade volumes from a ResearchDayFrame. */
export function aggregateCityEconomy(frame: ResearchDayFrame): CityEconomySummary {
  let totalWealth = 0;
  let totalCoin = 0;
  let totalWorkers = 0;
  const stockAcc = new Map<string, number>();
  for (const g of STOCK_GOOD_ORDER) stockAcc.set(g, 0);

  for (const a of frame.agents) {
    totalWealth += a.wealth;
    totalCoin += a.coin;
    totalWorkers += a.workers;
    for (const [good, rawQty] of Object.entries(a.stock ?? {})) {
      if (!Number.isFinite(rawQty) || rawQty <= 0) continue;
      stockAcc.set(good, (stockAcc.get(good) ?? 0) + rawQty);
    }
  }

  const orderedGoods = new Set<string>(STOCK_GOOD_ORDER);
  const stockpiles: GoodsAmount[] = [
    ...STOCK_GOOD_ORDER.map((good) => ({
      good,
      qty: stockAcc.get(good) ?? 0,
      color: commodityColor(good),
    })),
    ...[...stockAcc.entries()]
      .filter(([g, q]) => !orderedGoods.has(g) && q > 0)
      .map(([good, qty]) => ({ good, qty, color: commodityColor(good) })),
  ];

  const tradeAcc = new Map<string, number>();
  let totalGoodsMovedToday = 0;
  let policyCarts = 0;
  for (const c of frame.carts) {
    if (c.by === "policy") policyCarts++;
    if (Number.isFinite(c.qty) && c.qty > 0) {
      tradeAcc.set(c.good, (tradeAcc.get(c.good) ?? 0) + c.qty);
      totalGoodsMovedToday += c.qty;
    }
  }
  const tradeGoodsToday: GoodsAmount[] = [...tradeAcc.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([good, qty]) => ({ good, qty, color: commodityColor(good) }));

  const policyAutomationPct = frame.carts.length > 0 ? Math.round((policyCarts / frame.carts.length) * 100) : 0;

  return {
    score: frame.score,
    totalWealth,
    totalCoin,
    totalWorkers,
    totalBuildings: frame.totalBuildings,
    castleLevel: resolveRecordedCastleLevel(frame),
    monumentsBuiltCount: frame.castle.monumentsBuilt.length,
    policyAutomationPct,
    stockpiles,
    tradeGoodsToday,
    totalGoodsMovedToday,
  };
}

export function formatCompact(n: number): string {
  return fmtStat(n);
}

/** Exact unified day coordinate transform for the Trajectory chart across [minDay..maxDay] (Act I 1-100 or Full 1-400). */
export function trajectoryDayFromRatio(ratio: number, minDay: number, maxDay: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return Math.max(minDay, Math.min(maxDay, Math.round(minDay + clamped * Math.max(0, maxDay - minDay))));
}
