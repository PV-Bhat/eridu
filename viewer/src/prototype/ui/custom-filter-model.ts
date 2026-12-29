/**
 * Project ERiDU — Pure Custom Filter Model (Version 1)
 *
 * ZERO JSX · ZERO Preact imports · ZERO CSS imports.
 * Shared 1:1 between the interactive `<CustomFilterPanel>`, `storyboard.ts`,
 * `window.__ERIDU_CINEMA__`, and Node CLI tooling.
 */

import type { Layers } from "../score-columns";
import type { SignalChannelId, SignalFilterMode } from "../trade-pipelines";
import { DEFAULT_STAGE_FLOW_MASK, type AgentDistrictData, type StageFlowMask } from "../types";

/** Sprint 3: Policy outcome facet filter values. */
export type PolicyOutcomeFacet = "applied" | "partial" | "refused" | "idle" | "paused";

export const POLICY_OUTCOME_FACETS: readonly PolicyOutcomeFacet[] = [
  "applied",
  "partial",
  "refused",
  "idle",
  "paused",
] as const;

export interface PolicyFilterFacets {
  outcomes: Record<PolicyOutcomeFacet, boolean>;
  /** `null` = any, `true` = `byPolicy` only, `false` = manual only. */
  byPolicy: boolean | null;
  /** `null` = any, `true` = imported only, `false` = local only. */
  imported: boolean | null;
}

/** 1:1 with `trade-pipelines.ts` `SIGNAL_CHANNEL_SPECS` (`order` = Citadel Orders, `trader` = Harbor Traders). */
export type SignalChannelKey = SignalChannelId;

export const SIGNAL_CHANNEL_KEYS: readonly SignalChannelKey[] = [
  "direct",
  "order",
  "market",
  "trader",
  "self",
] as const;

export type CustomFilterPresetId =
  | "trade_wealth"
  | "signal_nerves"
  | "policy_engine"
  | "agent_spotlight";

export const CUSTOM_FILTER_PRESET_IDS: readonly CustomFilterPresetId[] = [
  "trade_wealth",
  "signal_nerves",
  "policy_engine",
  "agent_spotlight",
] as const;

export const FIRST_OPEN_CUSTOM_FILTER_PRESET: CustomFilterPresetId = "signal_nerves";

export interface CustomFilterConfig {
  version: 1;
  enabled: boolean;
  presetId: string | null;
  /** Empty array = all agents. */
  selectedSeats: string[];
  /** 0..0.9 background dimming factor (default 0.5). */
  dimBackground: number;
  layers: {
    cityBuildings: boolean;
    scoreColumns: boolean;
    citadelSpire: boolean;
    logarithmicScale: boolean;
    policyHeat: boolean;
    /** 0..1 minimum policy activity intensity threshold. */
    policyIntensityMin: number;
    tradeCorridors: boolean;
    tradePathMode: "corridors" | "streets";
    /** "" = all goods. */
    tradeGood: string;
    signals: boolean;
    signalChannels: Record<SignalChannelKey, boolean>;
    awakeState: boolean;
    streetLife: {
      pawns: boolean;
      walkers: boolean;
      carts: boolean;
    };
  };
  thresholds: {
    minWealth: number | null;
    /** 0..100 minimum automation ratio percentage. */
    minAutomationPct: number | null;
  };
  /** Sprint 3: Policy & Stage Flow facets (defaults preserve legacy behavior). */
  policyFacets?: PolicyFilterFacets;
  stageFlows?: StageFlowMask;
  harborSales?: boolean;
}

export interface CustomFilterPartial {
  enabled?: boolean;
  presetId?: string | null;
  selectedSeats?: string[];
  dimBackground?: number;
  layers?: Partial<Omit<CustomFilterConfig["layers"], "signalChannels" | "streetLife">> & {
    signalChannels?: Partial<Record<SignalChannelKey, boolean>>;
    streetLife?: Partial<CustomFilterConfig["layers"]["streetLife"]>;
  };
  thresholds?: Partial<CustomFilterConfig["thresholds"]>;
  policyFacets?: Partial<Omit<PolicyFilterFacets, "outcomes">> & {
    outcomes?: Partial<Record<PolicyOutcomeFacet, boolean>>;
  };
  stageFlows?: StageFlowMask;
  harborSales?: boolean;
}

/** Unified Storyboard v1 customFilter patch referencing a preset + optional partial overrides. */
export type StoryboardCustomFilterPatch = {
  preset?: CustomFilterPresetId;
} & CustomFilterPartial;

/** Legacy shorthand storyboard custom filter input (normalized via `fromStoryboardCustomFilter`). */
export interface StoryboardCustomFilterInput {
  enabled?: boolean;
  preset?: string;
  highlightSeats?: string[];
  signalChannels?: string[];
  tradeGoods?: string[];
  dimOthers?: boolean;
  onlyAwake?: boolean;
  minWealth?: number;
  showTraffic?: boolean;
}

export interface CustomFilterSignalProjection {
  mode: SignalFilterMode;
  enabledChannels: SignalChannelKey[];
  channelMap: Record<SignalChannelKey, boolean>;
}

export interface CustomFilterPreset {
  id: CustomFilterPresetId;
  label: string;
  shortLabel: string;
  description: string;
  patch: CustomFilterPartial;
}

export const TRADE_GOOD_OPTIONS: readonly { id: string; label: string }[] = [
  { id: "", label: "All Goods" },
  { id: "grain", label: "Grain" },
  { id: "bread", label: "Bread" },
  { id: "bricks", label: "Bricks" },
  { id: "clay", label: "Clay" },
  { id: "timber", label: "Timber" },
  { id: "furniture", label: "Furniture" },
  { id: "flax", label: "Flax" },
  { id: "cloth", label: "Cloth" },
  { id: "wine", label: "Wine" },
  { id: "coin", label: "Coin" },
] as const;

const ALL_CHANNELS_ON: Record<SignalChannelKey, boolean> = {
  direct: true,
  order: true,
  market: true,
  trader: true,
  self: true,
};

const ALL_OUTCOMES_ON: Record<PolicyOutcomeFacet, boolean> = {
  applied: true,
  partial: true,
  refused: true,
  idle: true,
  paused: true,
};

export const DEFAULT_POLICY_FACETS: PolicyFilterFacets = {
  outcomes: { ...ALL_OUTCOMES_ON },
  byPolicy: null,
  imported: null,
};

export const DEFAULT_CUSTOM_FILTER: CustomFilterConfig = {
  version: 1,
  enabled: false,
  presetId: null,
  selectedSeats: [],
  dimBackground: 0.5,
  layers: {
    cityBuildings: true,
    scoreColumns: true,
    citadelSpire: true,
    logarithmicScale: false,
    policyHeat: false,
    policyIntensityMin: 0,
    tradeCorridors: false,
    tradePathMode: "corridors",
    tradeGood: "",
    signals: true,
    signalChannels: { ...ALL_CHANNELS_ON },
    awakeState: false,
    streetLife: {
      pawns: true,
      walkers: true,
      carts: true,
    },
  },
  thresholds: {
    minWealth: null,
    minAutomationPct: null,
  },
  policyFacets: {
    outcomes: { ...ALL_OUTCOMES_ON },
    byPolicy: null,
    imported: null,
  },
  stageFlows: DEFAULT_STAGE_FLOW_MASK,
  harborSales: false,
};

export const CUSTOM_FILTER_PRESETS: readonly CustomFilterPreset[] = [
  {
    id: "trade_wealth",
    label: "Trade & Wealth",
    shortLabel: "Trade",
    description: "Score columns + trade corridors + active carts with light dimming",
    patch: {
      enabled: true,
      dimBackground: 0.4,
      layers: {
        cityBuildings: true,
        scoreColumns: true,
        citadelSpire: true,
        policyHeat: false,
        tradeCorridors: true,
        tradePathMode: "corridors",
        tradeGood: "",
        signals: false,
        awakeState: false,
        streetLife: { pawns: true, walkers: false, carts: true },
      },
      thresholds: { minWealth: null, minAutomationPct: null },
    },
  },
  {
    id: "signal_nerves",
    label: "Signal Nerves",
    shortLabel: "Signals",
    description: "All 5 sensing channels highlighted against dimmed masonry",
    patch: {
      enabled: true,
      dimBackground: 0.55,
      layers: {
        cityBuildings: true,
        scoreColumns: false,
        citadelSpire: false,
        policyHeat: false,
        tradeCorridors: false,
        signals: true,
        signalChannels: { ...ALL_CHANNELS_ON },
        awakeState: false,
        streetLife: { pawns: true, walkers: false, carts: false },
      },
      thresholds: { minWealth: null, minAutomationPct: null },
    },
  },
  {
    id: "policy_engine",
    label: "Policy Engine",
    shortLabel: "Policies",
    description: "Policy firing heat + awake state + direct/order signals",
    patch: {
      enabled: true,
      dimBackground: 0.55,
      layers: {
        cityBuildings: true,
        scoreColumns: false,
        citadelSpire: false,
        policyHeat: true,
        policyIntensityMin: 0.15,
        tradeCorridors: false,
        signals: true,
        signalChannels: {
          direct: true,
          order: true,
          market: false,
          trader: false,
          self: true,
        },
        awakeState: true,
        streetLife: { pawns: true, walkers: false, carts: false },
      },
      thresholds: { minWealth: null, minAutomationPct: null },
    },
  },
  {
    id: "agent_spotlight",
    label: "Agent Spotlight",
    shortLabel: "Spotlight",
    description: "High-dim stage isolating selected agents with full layers",
    patch: {
      enabled: true,
      dimBackground: 0.78,
      layers: {
        cityBuildings: true,
        scoreColumns: true,
        citadelSpire: true,
        policyHeat: true,
        policyIntensityMin: 0,
        tradeCorridors: true,
        tradePathMode: "streets",
        signals: true,
        signalChannels: { ...ALL_CHANNELS_ON },
        awakeState: true,
        streetLife: { pawns: true, walkers: true, carts: true },
      },
    },
  },
] as const;

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function asNullableNumber(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}

function normalizeSeats(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function normalizeTradeGood(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const id = raw.trim().toLowerCase();
  return TRADE_GOOD_OPTIONS.some((g) => g.id === id) ? id : "";
}

function cloneDefault(): CustomFilterConfig {
  return {
    version: 1,
    enabled: DEFAULT_CUSTOM_FILTER.enabled,
    presetId: DEFAULT_CUSTOM_FILTER.presetId,
    selectedSeats: [],
    dimBackground: DEFAULT_CUSTOM_FILTER.dimBackground,
    layers: {
      ...DEFAULT_CUSTOM_FILTER.layers,
      signalChannels: { ...ALL_CHANNELS_ON },
      streetLife: { ...DEFAULT_CUSTOM_FILTER.layers.streetLife },
    },
    thresholds: { ...DEFAULT_CUSTOM_FILTER.thresholds },
    policyFacets: {
      outcomes: { ...ALL_OUTCOMES_ON },
      byPolicy: null,
      imported: null,
    },
    stageFlows: DEFAULT_STAGE_FLOW_MASK,
    harborSales: false,
  };
}

function asNullableBool(v: unknown, fallback: boolean | null): boolean | null {
  if (v === null || v === undefined) return fallback;
  return typeof v === "boolean" ? v : fallback;
}

function normalizeStageFlows(v: unknown, fallback: StageFlowMask): StageFlowMask {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return (Math.floor(v) & 0x3f) as StageFlowMask;
}

/** Build a clean, validated `CustomFilterConfig` by overlaying optional partial fields onto defaults. */
export function createCustomFilter(partial?: CustomFilterPartial): CustomFilterConfig {
  const base = cloneDefault();
  if (!partial) return base;

  const layers = partial.layers;
  const thresholds = partial.thresholds;

  return {
    version: 1,
    enabled: asBool(partial.enabled, base.enabled),
    presetId: typeof partial.presetId === "string" ? partial.presetId : null,
    selectedSeats: normalizeSeats(partial.selectedSeats),
    dimBackground: clamp(partial.dimBackground ?? base.dimBackground, 0, 0.9, base.dimBackground),
    layers: {
      cityBuildings: asBool(layers?.cityBuildings, base.layers.cityBuildings),
      scoreColumns: asBool(layers?.scoreColumns, base.layers.scoreColumns),
      citadelSpire: asBool(layers?.citadelSpire, base.layers.citadelSpire),
      logarithmicScale: asBool(layers?.logarithmicScale, base.layers.logarithmicScale),
      policyHeat: asBool(layers?.policyHeat, base.layers.policyHeat),
      policyIntensityMin: clamp(
        layers?.policyIntensityMin ?? base.layers.policyIntensityMin,
        0,
        1,
        base.layers.policyIntensityMin,
      ),
      tradeCorridors: asBool(layers?.tradeCorridors, base.layers.tradeCorridors),
      tradePathMode: layers?.tradePathMode === "streets" ? "streets" : "corridors",
      tradeGood: normalizeTradeGood(layers?.tradeGood),
      signals: asBool(layers?.signals, base.layers.signals),
      signalChannels: {
        direct: asBool(layers?.signalChannels?.direct, base.layers.signalChannels.direct),
        order: asBool(layers?.signalChannels?.order, base.layers.signalChannels.order),
        market: asBool(layers?.signalChannels?.market, base.layers.signalChannels.market),
        trader: asBool(layers?.signalChannels?.trader, base.layers.signalChannels.trader),
        self: asBool(layers?.signalChannels?.self, base.layers.signalChannels.self),
      },
      awakeState: asBool(layers?.awakeState, base.layers.awakeState),
      streetLife: {
        pawns: asBool(layers?.streetLife?.pawns, base.layers.streetLife.pawns),
        walkers: asBool(layers?.streetLife?.walkers, base.layers.streetLife.walkers),
        carts: asBool(layers?.streetLife?.carts, base.layers.streetLife.carts),
      },
    },
    thresholds: {
      minWealth: asNullableNumber(thresholds?.minWealth, 0, Number.MAX_SAFE_INTEGER),
      minAutomationPct: asNullableNumber(thresholds?.minAutomationPct, 0, 100),
    },
    policyFacets: {
      outcomes: {
        applied: asBool(partial.policyFacets?.outcomes?.applied, true),
        partial: asBool(partial.policyFacets?.outcomes?.partial, true),
        refused: asBool(partial.policyFacets?.outcomes?.refused, true),
        idle: asBool(partial.policyFacets?.outcomes?.idle, true),
        paused: asBool(partial.policyFacets?.outcomes?.paused, true),
      },
      byPolicy: asNullableBool(partial.policyFacets?.byPolicy, null),
      imported: asNullableBool(partial.policyFacets?.imported, null),
    },
    stageFlows: normalizeStageFlows(partial.stageFlows, DEFAULT_STAGE_FLOW_MASK),
    harborSales: asBool(partial.harborSales, false),
  };
}

/** Apply one of the curated 1-click presets on top of `current` (preserving selected seats when spotlighting). */
export function applyCustomFilterPreset(
  presetId: string,
  current?: CustomFilterConfig,
): CustomFilterConfig {
  const preset = CUSTOM_FILTER_PRESETS.find((p) => p.id === presetId);
  if (!preset) return current ? createCustomFilter(current) : cloneDefault();

  const base = current ?? cloneDefault();
  return createCustomFilter({
    ...base,
    ...preset.patch,
    presetId: preset.id,
    enabled: true,
    selectedSeats: preset.id === "agent_spotlight" ? base.selectedSeats : (preset.patch.selectedSeats ?? base.selectedSeats),
    layers: {
      ...base.layers,
      ...preset.patch.layers,
      signalChannels: {
        ...base.layers.signalChannels,
        ...preset.patch.layers?.signalChannels,
      },
      streetLife: {
        ...base.layers.streetLife,
        ...preset.patch.layers?.streetLife,
      },
    },
    thresholds: {
      ...base.thresholds,
      ...preset.patch.thresholds,
    },
  });
}

/**
 * First-time open helper: if the user has never customized or enabled the filter yet,
 * automatically apply `"signal_nerves"` so opening Custom immediately reveals structure.
 */
export function openCustomFilterFirstTime(
  current?: CustomFilterConfig | null,
): CustomFilterConfig {
  if (!current || (!current.enabled && current.presetId === null && current.selectedSeats.length === 0)) {
    return applyCustomFilterPreset(FIRST_OPEN_CUSTOM_FILTER_PRESET, current ?? undefined);
  }
  return createCustomFilter(current);
}

/**
 * Resolve a unified `StoryboardCustomFilterPatch` (optional `preset` + partial `CustomFilterConfig`
 * overrides) onto a validated `CustomFilterConfig`.
 */
export function resolveCustomFilterPatch(
  patch: StoryboardCustomFilterPatch | null | undefined,
  base?: CustomFilterConfig,
): CustomFilterConfig {
  const start = base ? createCustomFilter(base) : cloneDefault();
  if (!patch) return start;

  const presetKey = patch.preset ?? patch.presetId ?? undefined;
  const afterPreset = presetKey
    ? applyCustomFilterPreset(presetKey, start)
    : start;

  return createCustomFilter({
    ...afterPreset,
    ...patch,
    presetId: presetKey ?? (patch.presetId !== undefined ? patch.presetId : afterPreset.presetId),
    enabled: patch.enabled !== undefined ? patch.enabled : true,
    selectedSeats: patch.selectedSeats ?? afterPreset.selectedSeats,
    layers: {
      ...afterPreset.layers,
      ...patch.layers,
      signalChannels: {
        ...afterPreset.layers.signalChannels,
        ...patch.layers?.signalChannels,
      },
      streetLife: {
        ...afterPreset.layers.streetLife,
        ...patch.layers?.streetLife,
      },
    },
    thresholds: {
      ...afterPreset.thresholds,
      ...patch.thresholds,
    },
  });
}

/** Standard Levenshtein edit distance for helpful typo diagnostics. */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost,
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n]!;
}

/** Suggest the closest allowed key within `maxDist` (default 2) using Levenshtein distance. */
export function suggestNearestKey(
  key: string,
  allowed: readonly string[],
  maxDist = 2,
): string | null {
  const lower = key.toLowerCase();
  let best: string | null = null;
  let bestDist = maxDist + 1;
  for (const candidate of allowed) {
    const d = levenshteinDistance(lower, candidate.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = candidate;
    }
  }
  return best;
}

const ROOT_ALLOWED_KEYS: readonly string[] = [
  "version",
  "enabled",
  "preset",
  "presetId",
  "selectedSeats",
  "dimBackground",
  "layers",
  "thresholds",
  "policyFacets",
  "stageFlows",
  "harborSales",
] as const;

const POLICY_FACETS_ALLOWED_KEYS: readonly string[] = [
  "outcomes",
  "byPolicy",
  "imported",
] as const;

const LAYERS_ALLOWED_KEYS: readonly string[] = [
  "cityBuildings",
  "scoreColumns",
  "citadelSpire",
  "logarithmicScale",
  "policyHeat",
  "policyIntensityMin",
  "tradeCorridors",
  "tradePathMode",
  "tradeGood",
  "signals",
  "signalChannels",
  "awakeState",
  "streetLife",
] as const;

const STREET_LIFE_ALLOWED_KEYS: readonly string[] = [
  "pawns",
  "walkers",
  "carts",
] as const;

const THRESHOLDS_ALLOWED_KEYS: readonly string[] = [
  "minWealth",
  "minAutomationPct",
] as const;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function checkUnknownKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  prefix: string,
  errors: string[],
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (allowedSet.has(key)) continue;
    const hint = suggestNearestKey(key, allowed, 2);
    errors.push(
      `Unknown key '${prefix}.${key}'${hint ? ` (did you mean '${hint}'?)` : ""}`,
    );
  }
}

/**
 * Strict zero-silent-fallback validator for `CustomFilterPatch` payloads (Director / Storyboard).
 * Rejects unknown keys and unrecognized presets with Levenshtein `<= 2` suggestions.
 */
export function validateCustomFilterPatch(
  raw: unknown,
  pathPrefix = "customFilter",
): { ok: true; config: CustomFilterConfig } | { ok: false; errors: string[] } {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      errors: [`${pathPrefix} must be a plain object`],
    };
  }

  const errors: string[] = [];
  checkUnknownKeys(raw, ROOT_ALLOWED_KEYS, pathPrefix, errors);

  for (const pField of ["preset", "presetId"] as const) {
    const val = raw[pField];
    if (val !== undefined && val !== null && val !== "") {
      if (typeof val !== "string" || !CUSTOM_FILTER_PRESET_IDS.includes(val as CustomFilterPresetId)) {
        const s = typeof val === "string" ? val : String(val);
        const hint = typeof val === "string"
          ? suggestNearestKey(val, CUSTOM_FILTER_PRESET_IDS, 2)
          : null;
        errors.push(
          `Unrecognized preset "${s}"${hint ? ` (did you mean "${hint}"?)` : ""}. Valid presets: ${CUSTOM_FILTER_PRESET_IDS.join(", ")}`,
        );
      }
    }
  }

  if (raw.layers !== undefined) {
    if (!isPlainObject(raw.layers)) {
      errors.push(`${pathPrefix}.layers must be a plain object`);
    } else {
      checkUnknownKeys(raw.layers, LAYERS_ALLOWED_KEYS, `${pathPrefix}.layers`, errors);
      if (raw.layers.signalChannels !== undefined) {
        if (!isPlainObject(raw.layers.signalChannels)) {
          errors.push(`${pathPrefix}.layers.signalChannels must be a plain object`);
        } else {
          checkUnknownKeys(
            raw.layers.signalChannels,
            SIGNAL_CHANNEL_KEYS,
            `${pathPrefix}.layers.signalChannels`,
            errors,
          );
        }
      }
      if (raw.layers.streetLife !== undefined) {
        if (!isPlainObject(raw.layers.streetLife)) {
          errors.push(`${pathPrefix}.layers.streetLife must be a plain object`);
        } else {
          checkUnknownKeys(
            raw.layers.streetLife,
            STREET_LIFE_ALLOWED_KEYS,
            `${pathPrefix}.layers.streetLife`,
            errors,
          );
        }
      }
    }
  }

  if (raw.thresholds !== undefined) {
    if (!isPlainObject(raw.thresholds)) {
      errors.push(`${pathPrefix}.thresholds must be a plain object`);
    } else {
      checkUnknownKeys(raw.thresholds, THRESHOLDS_ALLOWED_KEYS, `${pathPrefix}.thresholds`, errors);
    }
  }

  if (raw.policyFacets !== undefined) {
    if (!isPlainObject(raw.policyFacets)) {
      errors.push(`${pathPrefix}.policyFacets must be a plain object`);
    } else {
      checkUnknownKeys(raw.policyFacets, POLICY_FACETS_ALLOWED_KEYS, `${pathPrefix}.policyFacets`, errors);
      if (raw.policyFacets.outcomes !== undefined) {
        if (!isPlainObject(raw.policyFacets.outcomes)) {
          errors.push(`${pathPrefix}.policyFacets.outcomes must be a plain object`);
        } else {
          checkUnknownKeys(
            raw.policyFacets.outcomes,
            POLICY_OUTCOME_FACETS,
            `${pathPrefix}.policyFacets.outcomes`,
            errors,
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, config: resolveCustomFilterPatch(raw as StoryboardCustomFilterPatch) };
}

/** Deterministic compact JSON serializer for URLs, localStorage, and Director storyboards. */
export function serializeCustomFilter(cfg: CustomFilterConfig): string {
  const normalized = createCustomFilter(cfg);
  const canonical = {
    version: 1 as const,
    enabled: normalized.enabled,
    presetId: normalized.presetId,
    selectedSeats: [...normalized.selectedSeats].sort(),
    dimBackground: Number(normalized.dimBackground.toFixed(3)),
    layers: {
      cityBuildings: normalized.layers.cityBuildings,
      scoreColumns: normalized.layers.scoreColumns,
      citadelSpire: normalized.layers.citadelSpire,
      logarithmicScale: normalized.layers.logarithmicScale,
      policyHeat: normalized.layers.policyHeat,
      policyIntensityMin: Number(normalized.layers.policyIntensityMin.toFixed(3)),
      tradeCorridors: normalized.layers.tradeCorridors,
      tradePathMode: normalized.layers.tradePathMode,
      tradeGood: normalized.layers.tradeGood,
      signals: normalized.layers.signals,
      signalChannels: {
        direct: normalized.layers.signalChannels.direct,
        order: normalized.layers.signalChannels.order,
        market: normalized.layers.signalChannels.market,
        trader: normalized.layers.signalChannels.trader,
        self: normalized.layers.signalChannels.self,
      },
      awakeState: normalized.layers.awakeState,
      streetLife: {
        pawns: normalized.layers.streetLife.pawns,
        walkers: normalized.layers.streetLife.walkers,
        carts: normalized.layers.streetLife.carts,
      },
    },
    thresholds: {
      minWealth: normalized.thresholds.minWealth,
      minAutomationPct: normalized.thresholds.minAutomationPct,
    },
    policyFacets: {
      outcomes: {
        applied: normalized.policyFacets?.outcomes.applied ?? true,
        partial: normalized.policyFacets?.outcomes.partial ?? true,
        refused: normalized.policyFacets?.outcomes.refused ?? true,
        idle: normalized.policyFacets?.outcomes.idle ?? true,
        paused: normalized.policyFacets?.outcomes.paused ?? true,
      },
      byPolicy: normalized.policyFacets?.byPolicy ?? null,
      imported: normalized.policyFacets?.imported ?? null,
    },
    stageFlows: normalized.stageFlows ?? DEFAULT_STAGE_FLOW_MASK,
    harborSales: Boolean(normalized.harborSales),
  };
  return JSON.stringify(canonical);
}

/** Safe parser/validator with clamping — never throws on malformed JSON or partial payloads. */
export function deserializeCustomFilter(raw: string | unknown): CustomFilterConfig {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return cloneDefault();
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return cloneDefault();
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return cloneDefault();
  }
  const rec = obj as Record<string, unknown>;
  const rawLayers = (rec.layers && typeof rec.layers === "object" && !Array.isArray(rec.layers))
    ? (rec.layers as Record<string, unknown>)
    : undefined;
  const rawChannels = (rawLayers?.signalChannels && typeof rawLayers.signalChannels === "object" && !Array.isArray(rawLayers.signalChannels))
    ? (rawLayers.signalChannels as Record<string, unknown>)
    : undefined;
  const rawStreet = (rawLayers?.streetLife && typeof rawLayers.streetLife === "object" && !Array.isArray(rawLayers.streetLife))
    ? (rawLayers.streetLife as Record<string, unknown>)
    : undefined;
  const rawThresholds = (rec.thresholds && typeof rec.thresholds === "object" && !Array.isArray(rec.thresholds))
    ? (rec.thresholds as Record<string, unknown>)
    : undefined;
  const rawPolicyFacets = (rec.policyFacets && typeof rec.policyFacets === "object" && !Array.isArray(rec.policyFacets))
    ? (rec.policyFacets as Record<string, unknown>)
    : undefined;
  const rawOutcomes = (rawPolicyFacets?.outcomes && typeof rawPolicyFacets.outcomes === "object" && !Array.isArray(rawPolicyFacets.outcomes))
    ? (rawPolicyFacets.outcomes as Record<string, unknown>)
    : undefined;

  return createCustomFilter({
    enabled: typeof rec.enabled === "boolean" ? rec.enabled : undefined,
    presetId: typeof rec.presetId === "string" ? rec.presetId : null,
    selectedSeats: Array.isArray(rec.selectedSeats) ? (rec.selectedSeats as string[]) : undefined,
    dimBackground: typeof rec.dimBackground === "number" ? rec.dimBackground : undefined,
    layers: rawLayers
      ? {
          cityBuildings: typeof rawLayers.cityBuildings === "boolean" ? rawLayers.cityBuildings : undefined,
          scoreColumns: typeof rawLayers.scoreColumns === "boolean" ? rawLayers.scoreColumns : undefined,
          citadelSpire: typeof rawLayers.citadelSpire === "boolean" ? rawLayers.citadelSpire : undefined,
          logarithmicScale: typeof rawLayers.logarithmicScale === "boolean" ? rawLayers.logarithmicScale : undefined,
          policyHeat: typeof rawLayers.policyHeat === "boolean" ? rawLayers.policyHeat : undefined,
          policyIntensityMin: typeof rawLayers.policyIntensityMin === "number" ? rawLayers.policyIntensityMin : undefined,
          tradeCorridors: typeof rawLayers.tradeCorridors === "boolean" ? rawLayers.tradeCorridors : undefined,
          tradePathMode: rawLayers.tradePathMode === "streets" ? "streets" : "corridors",
          tradeGood: typeof rawLayers.tradeGood === "string" ? rawLayers.tradeGood : "",
          signals: typeof rawLayers.signals === "boolean" ? rawLayers.signals : undefined,
          signalChannels: rawChannels
            ? {
                direct: typeof rawChannels.direct === "boolean" ? rawChannels.direct : undefined,
                order: typeof rawChannels.order === "boolean" ? rawChannels.order : undefined,
                market: typeof rawChannels.market === "boolean" ? rawChannels.market : undefined,
                trader: typeof rawChannels.trader === "boolean" ? rawChannels.trader : undefined,
                self: typeof rawChannels.self === "boolean" ? rawChannels.self : undefined,
              }
            : undefined,
          awakeState: typeof rawLayers.awakeState === "boolean" ? rawLayers.awakeState : undefined,
          streetLife: rawStreet
            ? {
                pawns: typeof rawStreet.pawns === "boolean" ? rawStreet.pawns : undefined,
                walkers: typeof rawStreet.walkers === "boolean" ? rawStreet.walkers : undefined,
                carts: typeof rawStreet.carts === "boolean" ? rawStreet.carts : undefined,
              }
            : undefined,
        }
      : undefined,
    thresholds: rawThresholds
      ? {
          minWealth: asNullableNumber(rawThresholds.minWealth, 0, Number.MAX_SAFE_INTEGER),
          minAutomationPct: asNullableNumber(rawThresholds.minAutomationPct, 0, 100),
        }
      : undefined,
    policyFacets: rawPolicyFacets
      ? {
          outcomes: rawOutcomes
            ? {
                applied: typeof rawOutcomes.applied === "boolean" ? rawOutcomes.applied : undefined,
                partial: typeof rawOutcomes.partial === "boolean" ? rawOutcomes.partial : undefined,
                refused: typeof rawOutcomes.refused === "boolean" ? rawOutcomes.refused : undefined,
                idle: typeof rawOutcomes.idle === "boolean" ? rawOutcomes.idle : undefined,
                paused: typeof rawOutcomes.paused === "boolean" ? rawOutcomes.paused : undefined,
              }
            : undefined,
          byPolicy: asNullableBool(rawPolicyFacets.byPolicy, null),
          imported: asNullableBool(rawPolicyFacets.imported, null),
        }
      : undefined,
    stageFlows: typeof rec.stageFlows === "number" ? normalizeStageFlows(rec.stageFlows, DEFAULT_STAGE_FLOW_MASK) : undefined,
    harborSales: typeof rec.harborSales === "boolean" ? rec.harborSales : undefined,
  });
}

/**
 * @deprecated Prefer unified `resolveCustomFilterPatch()` with `StoryboardCustomFilterPatch`.
 * Retained as a clean shim for legacy shorthand storyboard `customFilter` payloads.
 */
export function fromStoryboardCustomFilter(
  raw: StoryboardCustomFilterInput | null | undefined,
): CustomFilterConfig {
  if (!raw) return cloneDefault();

  let cfg = raw.preset ? applyCustomFilterPreset(raw.preset) : cloneDefault();
  cfg.enabled = raw.enabled !== false;

  if (Array.isArray(raw.highlightSeats)) {
    cfg.selectedSeats = normalizeSeats(raw.highlightSeats);
  }
  if (typeof raw.dimOthers === "boolean") {
    cfg.dimBackground = raw.dimOthers ? Math.max(cfg.dimBackground, 0.65) : 0;
  }
  if (typeof raw.onlyAwake === "boolean") {
    cfg.layers.awakeState = raw.onlyAwake;
  }
  if (typeof raw.minWealth === "number" && Number.isFinite(raw.minWealth)) {
    cfg.thresholds.minWealth = Math.max(0, raw.minWealth);
  }
  if (typeof raw.showTraffic === "boolean") {
    cfg.layers.streetLife = {
      ...cfg.layers.streetLife,
      carts: raw.showTraffic,
      walkers: raw.showTraffic,
    };
  }
  if (Array.isArray(raw.tradeGoods) && raw.tradeGoods.length > 0) {
    cfg.layers.tradeCorridors = true;
    cfg.layers.tradeGood = normalizeTradeGood(raw.tradeGoods[0]);
  }
  if (Array.isArray(raw.signalChannels) && raw.signalChannels.length > 0) {
    const channelMap: Record<SignalChannelKey, boolean> = {
      direct: false,
      order: false,
      market: false,
      trader: false,
      self: false,
    };
    for (const token of raw.signalChannels) {
      const k = token.trim().toLowerCase();
      if (k === "direct" || k === "signal" || k === "import") channelMap.direct = true;
      else if (k === "order" || k === "castle") channelMap.order = true;
      else if (k === "market") channelMap.market = true;
      else if (k === "trader" || k === "harbor") channelMap.trader = true;
      else if (k === "self") channelMap.self = true;
    }
    cfg.layers.signals = true;
    cfg.layers.signalChannels = channelMap;
  }

  return createCustomFilter(cfg);
}

/** Map a `CustomFilterConfig` onto the 3D scene's `score-columns.ts` `Layers` contract. */
export function customFilterToLayers(cfg: CustomFilterConfig): Layers {
  return {
    columns: cfg.layers.scoreColumns,
    citadel: cfg.layers.citadelSpire,
    logarithmic: cfg.layers.logarithmicScale,
    signals: cfg.layers.signals,
    trade: cfg.layers.tradeCorridors,
    policies: cfg.layers.policyHeat,
    sleep: cfg.layers.awakeState,
    pawns: cfg.layers.streetLife.pawns,
    walkers: cfg.layers.streetLife.walkers,
    carts: cfg.layers.streetLife.carts,
  };
}

/** Map active per-channel toggles to the existing `SignalFilterMode` + exact enabled channel list. */
export function customFilterToSignalFilter(cfg: CustomFilterConfig): CustomFilterSignalProjection {
  const ch = cfg.layers.signalChannels;
  const enabledChannels = SIGNAL_CHANNEL_KEYS.filter((k) => Boolean(ch[k]));
  const channelMap: Record<SignalChannelKey, boolean> = {
    direct: Boolean(ch.direct),
    order: Boolean(ch.order),
    market: Boolean(ch.market),
    trader: Boolean(ch.trader),
    self: Boolean(ch.self),
  };

  let mode: SignalFilterMode = "all";
  if (enabledChannels.length === SIGNAL_CHANNEL_KEYS.length || enabledChannels.length === 0) {
    mode = "all";
  } else if (enabledChannels.length === 1) {
    mode = enabledChannels[0]!;
  } else if (
    enabledChannels.every((k) => k === "market" || k === "order" || k === "trader")
  ) {
    mode = "market";
  } else {
    mode = "all";
  }

  return { mode, enabledChannels, channelMap };
}

/** Compute an agent's firing-to-policy automation ratio percentage (`0..100`). */
export function computeAgentAutomationPct(
  agent: Pick<AgentDistrictData, "policyCount" | "firingsToday">,
): number {
  if (agent.policyCount > 0) {
    return Math.min(100, Math.round((agent.firingsToday / agent.policyCount) * 100));
  }
  return agent.firingsToday > 0 ? 100 : 0;
}

/** Evaluate whether an agent passes `selectedSeats`, `minWealth`, and `minAutomationPct`. */
export function matchesCustomFilterAgent(
  agent: Pick<AgentDistrictData, "seat" | "wealth" | "policyCount" | "firingsToday" | "awake">,
  cfg: CustomFilterConfig,
): boolean {
  if (!cfg.enabled) return true;

  if (cfg.selectedSeats.length > 0 && !cfg.selectedSeats.includes(agent.seat)) {
    return false;
  }
  if (cfg.thresholds.minWealth !== null && agent.wealth < cfg.thresholds.minWealth) {
    return false;
  }
  if (cfg.thresholds.minAutomationPct !== null) {
    const autoPct = computeAgentAutomationPct(agent);
    if (autoPct < cfg.thresholds.minAutomationPct) return false;
  }
  return true;
}

/** Concise human-readable summary for the Timeline bar's Active Filter Chip. */
export function describeCustomFilterSummary(cfg: CustomFilterConfig): string {
  if (!cfg.enabled) return "Filter Off";

  const parts: string[] = [];
  if (cfg.layers.tradeCorridors) {
    parts.push(cfg.layers.tradeGood ? `Trade:${cfg.layers.tradeGood}` : "Trade");
  }
  if (cfg.layers.signals) {
    const count = SIGNAL_CHANNEL_KEYS.filter((k) => cfg.layers.signalChannels[k]).length;
    parts.push(count === 5 ? "Signals" : count === 0 ? "Signals(0)" : `Signals(${count}/5)`);
  }
  if (cfg.layers.policyHeat) parts.push("Policies");
  if (cfg.layers.scoreColumns && !cfg.layers.policyHeat && !cfg.layers.tradeCorridors) {
    parts.push("Scores");
  }
  if (cfg.layers.awakeState) parts.push("Awake");

  const meta: string[] = [];
  if (cfg.selectedSeats.length > 0) {
    meta.push(
      cfg.selectedSeats.length === 1
        ? "1 agent"
        : `${cfg.selectedSeats.length} agents`,
    );
  }
  if (cfg.thresholds.minWealth !== null && cfg.thresholds.minWealth > 0) {
    meta.push(`≥${Math.round(cfg.thresholds.minWealth)}w`);
  }
  if (cfg.thresholds.minAutomationPct !== null && cfg.thresholds.minAutomationPct > 0) {
    meta.push(`≥${Math.round(cfg.thresholds.minAutomationPct)}% auto`);
  }

  const head = parts.length > 0 ? parts.join(" + ") : "Custom";
  return meta.length > 0 ? `${head} · ${meta.join(" · ")}` : head;
}
