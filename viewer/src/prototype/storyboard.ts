/**
 * Project ERiDU — Deterministic Storyboard JSON v1 Schema & Frame Evaluator
 *
 * Pure, side-effect-free schema validation, easing curves, interpolation,
 * curtain sweeps (0..1), custom filter presets, title card fade opacity,
 * and automatic storyboard generation from real `StoryBeat` lists.
 */

import { brandIntroFrame, brandOutroFrame, type BrandIntroFrame, type BrandOutroFrame } from "./brand-intro";
import type { StoryBeat } from "./story-beats";
import type { SignalChannelId } from "./trade-pipelines";
import type { AtmospherePreset, InfoView, PolicyMetric, StageFlowConfig } from "./types";
import type { DirectorStageFxSpec } from "./tutorial/director-stage-fx";
import type { CustomFilterPartial } from "./ui/custom-filter-model";

export const STORYBOARD_SCHEMA_VERSION = 1 as const;

export type StoryboardEasing =
  | "linear"
  | "easeInOutCubic"
  | "easeOutCubic"
  | "easeInOutQuint"
  | "smootherstep"
  | "step";

export type StoryboardRenderTier = "interactive" | "studio" | "cinema_4k";

/** Canonical D1 signal channel enum imported from `trade-pipelines.ts`. */
export type StoryboardSignalChannel = SignalChannelId;

export interface StoryboardCustomFilter extends CustomFilterPartial {
  enabled: boolean;
  version?: 1;
  preset?: string;
  /** Concise shorthand fields (normalized alongside unified `CustomFilterConfig` v1 fields). */
  highlightSeats?: string[];
  signalChannels?: StoryboardSignalChannel[];
  tradeGoods?: string[];
  policyMetric?: PolicyMetric;
  dimOthers?: boolean;
  onlyAwake?: boolean;
  minWealth?: number;
  showTraffic?: boolean;
}

export interface StoryboardCurtainSpec {
  enabled: boolean;
  x: number | [number, number];
  leftView?: InfoView;
  rightView?: InfoView;
  ease?: StoryboardEasing;
  hairline?: boolean;
}

/** Named semantic world anchors resolved via WorldPlan / scene (v12.2.0 coastal + legacy valley). */
export type SemanticAnchorName =
  | "castle"
  | "harbor"
  | "world"
  | "citadel"
  | "harborMouth"
  | "canalHead"
  | "lighthouse"
  | "offshore"
  | "seafront"
  | "royalBridge";

export const SEMANTIC_ANCHOR_NAMES: ReadonlySet<string> = new Set<SemanticAnchorName>([
  "castle",
  "harbor",
  "world",
  "citadel",
  "harborMouth",
  "canalHead",
  "lighthouse",
  "offshore",
  "seafront",
  "royalBridge",
]);

export type StoryboardCameraTarget =
  | [number, number, number]
  | SemanticAnchorName
  | `seat:${string}`
  | `monument:${string}`
  | { seat: string }
  | { monument: string };

export type ParsedCameraTarget =
  | { kind: "vec3"; pos: [number, number, number] }
  | { kind: "anchor"; name: SemanticAnchorName }
  | { kind: "seat"; seat: string }
  | { kind: "monument"; monument: string };

/** Parse any StoryboardCameraTarget (including `seat:<id>` and `monument:<kind>`) into a tagged union. */
export function parseSemanticCameraTarget(target: StoryboardCameraTarget): ParsedCameraTarget {
  if (Array.isArray(target)) {
    return { kind: "vec3", pos: [target[0], target[1], target[2]] };
  }
  if (typeof target === "string") {
    if (target.startsWith("seat:")) {
      return { kind: "seat", seat: target.slice(5).trim() };
    }
    if (target.startsWith("monument:")) {
      return { kind: "monument", monument: target.slice(9).trim() };
    }
    return { kind: "anchor", name: target as SemanticAnchorName };
  }
  if ("monument" in target) {
    return { kind: "monument", monument: target.monument };
  }
  return { kind: "seat", seat: target.seat };
}

export function isValidStoryboardCameraTarget(raw: unknown): raw is StoryboardCameraTarget {
  if (isVec3(raw)) return true;
  if (typeof raw === "string") {
    if (SEMANTIC_ANCHOR_NAMES.has(raw)) return true;
    if (raw.startsWith("seat:") && raw.slice(5).trim().length > 0) return true;
    if (raw.startsWith("monument:") && raw.slice(9).trim().length > 0) return true;
    return false;
  }
  if (isRecord(raw)) {
    if (typeof raw.seat === "string" && raw.seat.trim().length > 0) return true;
    if (typeof raw.monument === "string" && raw.monument.trim().length > 0) return true;
  }
  return false;
}

export interface StoryboardCameraSpec {
  kind: "orbit" | "pan" | "follow" | "preset" | "pose";
  target?: StoryboardCameraTarget;
  distance?: number | [number, number];
  yawDeg?: number | [number, number];
  pitchDeg?: number | [number, number];
  fovDeg?: number | [number, number];
  pos?: [number, number, number];
  fromPos?: [number, number, number];
  toPos?: [number, number, number];
  fromTarget?: [number, number, number];
  toTarget?: [number, number, number];
  preset?: string;
  seat?: string;
  orbitDegPerSec?: number;
  ease?: StoryboardEasing;
}

export interface StoryboardLayers {
  city?: boolean;
  policies?: boolean;
  signals?: boolean;
  trade?: boolean;
  scores?: boolean;
  labels?: boolean;
  pawns?: boolean;
  speechBubbles?: boolean;
}

export type StoryboardResolvedLayers = Required<StoryboardLayers>;

export type StoryboardShotKind = "scene" | "brand_intro" | "brand_outro";

export interface StoryboardStageFlowsSpec {
  /** 6-bit `StageFlowFlag` bitmask (0..63), or omit to keep default. */
  mask?: number;
  /** Independent Harbor sales sub-toggle under Trade (never feeds Castle). */
  harborSales?: boolean;
}

export interface StoryboardShot {
  id: string;
  kind?: StoryboardShotKind;
  durationSec: number;
  label?: string;
  day: number | { from: number; to: number; ease?: StoryboardEasing };
  camera: StoryboardCameraSpec;
  view?: InfoView;
  layers?: StoryboardLayers;
  customFilter?: StoryboardCustomFilter | null;
  curtain?: StoryboardCurtainSpec | null;
  atmosphere?: AtmospherePreset;
  theme?: "light" | "dark";
  cinematicLens?: boolean;
  ceremony?: "none" | "last_thought";
  hideHud?: boolean;
  /** Sprint 3: 6-bit UKKIN stage flow toggles + independent Harbor sales flag. */
  stageFlows?: StoryboardStageFlowsSpec;
  /** Sprint 3: Optional seat to spotlight on the Agent Stage (`view: "agents"`). */
  stageFocusSeat?: string;
  /** Sprint 3: Optional seat whose ME Circuit Plate is opened (`view: "policies"`). */
  policyPlateSeat?: string;
  /** Sprint 3: Optional normalized policy ID (e.g. `"p17"`) to highlight in the Circuit Plate/Tablet. */
  policyCircuitId?: string;
  /** v12.8.0: Optional 3D episode stage cues (completed public-work highlight rings, Day-1 role-sort district rings, 3D animated director stage FX). */
  stageCues?: {
    publicWorks?: readonly string[];
    activePublicWork?: string | null;
    roleGroups?: ReadonlyArray<{ seat: string; color: number }> | null;
    directorFx?: DirectorStageFxSpec | null;
  } | null;
}

export interface StoryboardTitleCard {
  id: string;
  startSec: number;
  endSec: number;
  heading: string;
  subheading?: string;
  kicker?: string;
  position?: "center" | "lower_third" | "top_left";
  style?: "editorial" | "ceremony" | "minimal";
  fadeSec?: number;
}

export interface StoryboardAudioSpec {
  bed?: string;
}

export interface EriduStoryboardV1 {
  version: 1;
  title: string;
  subtitle?: string;
  runId?: string;
  fps?: number;
  width?: number;
  height?: number;
  renderTier?: StoryboardRenderTier;
  theme?: "light" | "dark";
  atmosphere?: AtmospherePreset;
  hideHud?: boolean;
  watermark?: boolean;
  audio?: StoryboardAudioSpec;
  shots: StoryboardShot[];
  titleCards?: StoryboardTitleCard[];
}

export interface EvaluatedCurtainState {
  enabled: boolean;
  x: number;
  leftView: InfoView;
  rightView: InfoView;
  hairline: boolean;
}

export interface EvaluatedCameraSpec {
  kind: StoryboardCameraSpec["kind"];
  target: StoryboardCameraTarget;
  distance: number;
  yawDeg: number;
  pitchDeg: number;
  fovDeg: number;
  pos?: [number, number, number];
  preset?: string;
  seat?: string;
  orbitDegPerSec: number;
}

export interface ActiveTitleCard extends StoryboardTitleCard {
  opacity01: number;
}

export interface EvaluatedStoryboardFrame {
  timeSec: number;
  totalDurationSec: number;
  shotIndex: number;
  shotId: string;
  shotKind: StoryboardShotKind;
  shotLocalSec: number;
  shotProgress01: number;
  done: boolean;
  day: number;
  act2Day: number | null;
  view: InfoView;
  layers: StoryboardResolvedLayers;
  customFilter: StoryboardCustomFilter | null;
  curtain: EvaluatedCurtainState;
  atmosphere: AtmospherePreset;
  theme: "light" | "dark";
  cinematicLens: boolean;
  ceremony: "none" | "last_thought";
  hideHud: boolean;
  watermark: boolean;
  brandIntro: BrandIntroFrame | null;
  brandOutro: BrandOutroFrame | null;
  camera: EvaluatedCameraSpec;
  titleCards: ActiveTitleCard[];
  stageFlows: Partial<StageFlowConfig> | null;
  stageFocusSeat: string | null;
  policyPlateSeat: string | null;
  policyCircuitId: string | null;
}

const VALID_EASINGS: ReadonlySet<string> = new Set<StoryboardEasing>([
  "linear",
  "easeInOutCubic",
  "easeOutCubic",
  "easeInOutQuint",
  "smootherstep",
  "step",
]);

const VALID_RENDER_TIERS: ReadonlySet<string> = new Set<StoryboardRenderTier>([
  "interactive",
  "studio",
  "cinema_4k",
]);

const VALID_VIEWS: ReadonlySet<string> = new Set<InfoView>([
  "city",
  "agents",
  "policies",
  "signals",
  "trade",
  "awake",
  "score",
  "custom",
]);

const VALID_ATMOSPHERES: ReadonlySet<string> = new Set<string>([
  "mediterranean",
  "golden_hour",
  "cyber_dusk",
  "dawn_eridu",
  // Sprint 7 (v12.2.0) canonical atmosphere presets (Owner Override #423: Synthwave Dawn)
  "dawn_rise",
  "mediterranean_noon",
  "golden_harbor",
  "nordic_crisp",
  "synthwave_dawn",
  // Silent legacy alias
  "synthwave_dusk",
]);

/** Map Sprint 7 atmosphere aliases cleanly to legacy AtmospherePreset IDs until v12.2.0 presets expand. */
export function normalizeStoryboardAtmosphere(raw: string | undefined, fallback: AtmospherePreset = "golden_hour"): AtmospherePreset {
  switch (raw) {
    case "dawn_rise":
    case "dawn_eridu":
      return "dawn_eridu";
    case "mediterranean_noon":
    case "mediterranean":
      return "mediterranean";
    case "golden_harbor":
    case "golden_hour":
      return "golden_hour";
    case "synthwave_dawn":
    case "synthwave_dusk":
    case "cyber_dusk":
      return "cyber_dusk";
    case "nordic_crisp":
      return "mediterranean";
    default:
      return fallback;
  }
}

const VALID_SHOT_KINDS: ReadonlySet<string> = new Set<StoryboardShotKind>([
  "scene",
  "brand_intro",
  "brand_outro",
]);

const VALID_POLICY_METRICS: ReadonlySet<string> = new Set<PolicyMetric>([
  "policies",
  "firings",
  "loops",
  "refusals",
  "imports",
]);

const VALID_SIGNAL_CHANNELS: ReadonlySet<string> = new Set<StoryboardSignalChannel>([
  "direct",
  "market",
  "order",
  "trader",
  "self",
]);

const LEGACY_SIGNAL_CHANNEL_ALIASES: Readonly<Record<string, StoryboardSignalChannel>> = {
  signal: "direct",
  import: "direct",
};

function normalizeSignalChannel(raw: string): StoryboardSignalChannel | null {
  if (VALID_SIGNAL_CHANNELS.has(raw)) return raw as StoryboardSignalChannel;
  return LEGACY_SIGNAL_CHANNEL_ALIASES[raw] ?? null;
}

const VALID_CAMERA_KINDS: ReadonlySet<string> = new Set<StoryboardCameraSpec["kind"]>([
  "orbit",
  "pan",
  "follow",
  "preset",
  "pose",
]);

const VALID_THEMES: ReadonlySet<string> = new Set(["light", "dark"]);
const VALID_CEREMONIES: ReadonlySet<string> = new Set(["none", "last_thought"]);
const VALID_CARD_POSITIONS: ReadonlySet<string> = new Set(["center", "lower_third", "top_left"]);
const VALID_CARD_STYLES: ReadonlySet<string> = new Set(["editorial", "ceremony", "minimal"]);
const LAYER_KEYS: readonly (keyof StoryboardLayers)[] = [
  "city",
  "policies",
  "signals",
  "trade",
  "scores",
  "labels",
  "pawns",
  "speechBubbles",
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
}

function isRangeTuple(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && v.every(isFiniteNumber);
}

function clamp01(t: number): number {
  if (!Number.isFinite(t)) return 0;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Pure easing function clamped strictly to `[0, 1]`.
 */
export function applyEasing(t: number, ease: StoryboardEasing = "linear"): number {
  const u = clamp01(t);
  switch (ease) {
    case "easeOutCubic":
      return 1 - (1 - u) ** 3;
    case "easeInOutCubic":
      return u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2;
    case "easeInOutQuint":
      return u < 0.5 ? 16 * u ** 5 : 1 - ((-2 * u + 2) ** 5) / 2;
    case "smootherstep":
      return u * u * u * (u * (u * 6 - 15) + 10);
    case "step":
      return u >= 1 ? 1 : 0;
    case "linear":
    default:
      return u;
  }
}

/**
 * Total duration of a storyboard in seconds (sum of shot durations).
 */
export function getStoryboardDurationSec(sb: EriduStoryboardV1): number {
  let total = 0;
  for (const shot of sb.shots) {
    if (Number.isFinite(shot.durationSec) && shot.durationSec > 0) {
      total += shot.durationSec;
    }
  }
  return total;
}

const VALID_CUSTOM_FILTER_PRESETS = new Set<string>([
  "trade_wealth",
  "signal_nerves",
  "policy_engine",
  "agent_spotlight",
]);

const ROOT_SCHEMA_KEYS = [
  "version",
  "title",
  "subtitle",
  "runId",
  "fps",
  "width",
  "height",
  "renderTier",
  "theme",
  "atmosphere",
  "hideHud",
  "watermark",
  "audio",
  "shots",
  "titleCards",
] as const;

const AUDIO_SCHEMA_KEYS = ["bed"] as const;

const SHOT_SCHEMA_KEYS = [
  "id",
  "kind",
  "durationSec",
  "label",
  "day",
  "camera",
  "view",
  "layers",
  "customFilter",
  "curtain",
  "atmosphere",
  "theme",
  "cinematicLens",
  "ceremony",
  "hideHud",
  "stageFlows",
  "stageFocusSeat",
  "policyPlateSeat",
  "policyCircuitId",
  "stageCues",
] as const;

const STAGE_FLOWS_SCHEMA_KEYS = ["mask", "harborSales"] as const;

const DAY_RANGE_SCHEMA_KEYS = ["from", "to", "ease"] as const;

const CAMERA_SCHEMA_KEYS = [
  "kind",
  "target",
  "distance",
  "yawDeg",
  "pitchDeg",
  "fovDeg",
  "pos",
  "fromPos",
  "toPos",
  "fromTarget",
  "toTarget",
  "preset",
  "seat",
  "orbitDegPerSec",
  "ease",
] as const;

const CURTAIN_SCHEMA_KEYS = ["enabled", "x", "leftView", "rightView", "ease", "hairline"] as const;

const CUSTOM_FILTER_SCHEMA_KEYS = [
  "enabled",
  "version",
  "preset",
  "presetId",
  "selectedSeats",
  "highlightSeats",
  "dimBackground",
  "dimOthers",
  "signalChannels",
  "tradeGoods",
  "policyMetric",
  "onlyAwake",
  "minWealth",
  "showTraffic",
  "layers",
  "thresholds",
] as const;

const CUSTOM_FILTER_LAYER_SCHEMA_KEYS = [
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

const SIGNAL_CHANNEL_SCHEMA_KEYS = ["direct", "order", "market", "trader", "self"] as const;
const STREET_LIFE_SCHEMA_KEYS = ["pawns", "walkers", "carts"] as const;
const THRESHOLD_SCHEMA_KEYS = ["minWealth", "minAutomationPct"] as const;

const TITLE_CARD_SCHEMA_KEYS = [
  "id",
  "startSec",
  "endSec",
  "heading",
  "subheading",
  "kicker",
  "position",
  "style",
  "fadeSec",
] as const;

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return prev[n]!;
}

function closestSuggestion(token: string, candidates: readonly string[], maxDist = 2): string | null {
  let best: string | null = null;
  let bestDist = maxDist + 1;
  const needle = token.toLowerCase();
  for (const cand of candidates) {
    const d = levenshtein(needle, cand.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return bestDist <= maxDist ? best : null;
}

function checkUnknownKeys(
  raw: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  errors: string[],
): void {
  const allowedSet = new Set<string>(allowed);
  for (const key of Object.keys(raw)) {
    if (!allowedSet.has(key)) {
      const sug = closestSuggestion(key, allowed, 2);
      errors.push(
        sug
          ? `${path}.${key}: unknown key (did you mean '${sug}'?).`
          : `${path}.${key}: unknown key (allowed: ${allowed.join(", ")}).`,
      );
    }
  }
}

function validateCustomFilter(raw: unknown, path: string, errors: string[]): void {
  if (raw === null || raw === undefined) return;
  if (!isRecord(raw)) {
    errors.push(`${path} must be an object or null.`);
    return;
  }
  checkUnknownKeys(raw, CUSTOM_FILTER_SCHEMA_KEYS, path, errors);
  if (typeof raw.enabled !== "boolean") {
    errors.push(`${path}.enabled must be a boolean.`);
  }
  const validatePresetToken = (val: unknown, fieldPath: string) => {
    if (typeof val !== "string") {
      errors.push(`${fieldPath} must be a string.`);
      return;
    }
    if (!VALID_CUSTOM_FILTER_PRESETS.has(val)) {
      const sug = closestSuggestion(val, [...VALID_CUSTOM_FILTER_PRESETS], 2);
      errors.push(
        sug
          ? `${fieldPath} '${val}' is not a recognized preset (did you mean '${sug}'?).`
          : `${fieldPath} '${val}' is not a recognized preset (valid: ${[...VALID_CUSTOM_FILTER_PRESETS].join("|")}).`,
      );
    }
  };
  if (raw.preset !== undefined && raw.preset !== null) {
    validatePresetToken(raw.preset, `${path}.preset`);
  }
  if (raw.presetId !== undefined && raw.presetId !== null) {
    validatePresetToken(raw.presetId, `${path}.presetId`);
  }
  if (raw.selectedSeats !== undefined) {
    if (!Array.isArray(raw.selectedSeats) || !raw.selectedSeats.every((s) => typeof s === "string")) {
      errors.push(`${path}.selectedSeats must be an array of strings.`);
    }
  }
  if (raw.highlightSeats !== undefined) {
    if (!Array.isArray(raw.highlightSeats) || !raw.highlightSeats.every((s) => typeof s === "string")) {
      errors.push(`${path}.highlightSeats must be an array of strings.`);
    }
  }
  if (raw.dimBackground !== undefined && (!isFiniteNumber(raw.dimBackground) || raw.dimBackground < 0 || raw.dimBackground > 1)) {
    errors.push(`${path}.dimBackground must be a finite number in [0, 1].`);
  }
  if (raw.signalChannels !== undefined) {
    if (
      !Array.isArray(raw.signalChannels) ||
      !raw.signalChannels.every((c) => typeof c === "string" && normalizeSignalChannel(c) !== null)
    ) {
      errors.push(`${path}.signalChannels must only contain direct|market|order|trader|self.`);
    } else {
      // Normalize legacy aliases ("signal" / "import" -> "direct") cleanly without duplicates
      const normalized: StoryboardSignalChannel[] = [];
      for (const c of raw.signalChannels as string[]) {
        const ch = normalizeSignalChannel(c)!;
        if (!normalized.includes(ch)) normalized.push(ch);
      }
      raw.signalChannels = normalized;
    }
  }
  if (raw.tradeGoods !== undefined) {
    if (!Array.isArray(raw.tradeGoods) || !raw.tradeGoods.every((g) => typeof g === "string")) {
      errors.push(`${path}.tradeGoods must be an array of strings.`);
    }
  }
  if (raw.policyMetric !== undefined) {
    if (typeof raw.policyMetric !== "string" || !VALID_POLICY_METRICS.has(raw.policyMetric)) {
      errors.push(`${path}.policyMetric must be one of policies|firings|loops|refusals|imports.`);
    }
  }
  if (raw.dimOthers !== undefined && typeof raw.dimOthers !== "boolean") {
    errors.push(`${path}.dimOthers must be a boolean.`);
  }
  if (raw.onlyAwake !== undefined && typeof raw.onlyAwake !== "boolean") {
    errors.push(`${path}.onlyAwake must be a boolean.`);
  }
  if (raw.minWealth !== undefined && !isFiniteNumber(raw.minWealth)) {
    errors.push(`${path}.minWealth must be a finite number.`);
  }
  if (raw.showTraffic !== undefined && typeof raw.showTraffic !== "boolean") {
    errors.push(`${path}.showTraffic must be a boolean.`);
  }
  if (raw.layers !== undefined) {
    if (!isRecord(raw.layers)) {
      errors.push(`${path}.layers must be an object.`);
    } else {
      checkUnknownKeys(raw.layers, CUSTOM_FILTER_LAYER_SCHEMA_KEYS, `${path}.layers`, errors);
      if (raw.layers.signalChannels !== undefined) {
        if (!isRecord(raw.layers.signalChannels)) {
          errors.push(`${path}.layers.signalChannels must be an object.`);
        } else {
          checkUnknownKeys(
            raw.layers.signalChannels,
            SIGNAL_CHANNEL_SCHEMA_KEYS,
            `${path}.layers.signalChannels`,
            errors,
          );
        }
      }
      if (raw.layers.streetLife !== undefined) {
        if (!isRecord(raw.layers.streetLife)) {
          errors.push(`${path}.layers.streetLife must be an object.`);
        } else {
          checkUnknownKeys(raw.layers.streetLife, STREET_LIFE_SCHEMA_KEYS, `${path}.layers.streetLife`, errors);
        }
      }
    }
  }
  if (raw.thresholds !== undefined) {
    if (!isRecord(raw.thresholds)) {
      errors.push(`${path}.thresholds must be an object.`);
    } else {
      checkUnknownKeys(raw.thresholds, THRESHOLD_SCHEMA_KEYS, `${path}.thresholds`, errors);
    }
  }
}

function validateCurtain(raw: unknown, path: string, errors: string[]): void {
  if (raw === null || raw === undefined) return;
  if (!isRecord(raw)) {
    errors.push(`${path} must be an object or null.`);
    return;
  }
  checkUnknownKeys(raw, CURTAIN_SCHEMA_KEYS, path, errors);
  if (typeof raw.enabled !== "boolean") {
    errors.push(`${path}.enabled must be a boolean.`);
  }
  if (isFiniteNumber(raw.x)) {
    if (raw.x < 0 || raw.x > 1) {
      errors.push(`${path}.x must be within [0, 1].`);
    }
  } else if (isRangeTuple(raw.x)) {
    if (raw.x[0] < 0 || raw.x[0] > 1 || raw.x[1] < 0 || raw.x[1] > 1) {
      errors.push(`${path}.x range values must both be within [0, 1].`);
    }
  } else {
    errors.push(`${path}.x must be a number or [from, to] tuple in [0, 1].`);
  }
  if (raw.leftView !== undefined && (typeof raw.leftView !== "string" || !VALID_VIEWS.has(raw.leftView))) {
    errors.push(`${path}.leftView must be a valid InfoView.`);
  }
  if (raw.rightView !== undefined && (typeof raw.rightView !== "string" || !VALID_VIEWS.has(raw.rightView))) {
    errors.push(`${path}.rightView must be a valid InfoView.`);
  }
  if (raw.ease !== undefined && (typeof raw.ease !== "string" || !VALID_EASINGS.has(raw.ease))) {
    errors.push(`${path}.ease must be a valid StoryboardEasing.`);
  }
  if (raw.hairline !== undefined && typeof raw.hairline !== "boolean") {
    errors.push(`${path}.hairline must be a boolean.`);
  }
}

function validateCamera(raw: unknown, path: string, errors: string[]): void {
  if (!isRecord(raw)) {
    errors.push(`${path} must be an object.`);
    return;
  }
  checkUnknownKeys(raw, CAMERA_SCHEMA_KEYS, path, errors);
  if (typeof raw.kind !== "string" || !VALID_CAMERA_KINDS.has(raw.kind)) {
    errors.push(`${path}.kind must be one of orbit|pan|follow|preset|pose.`);
  }
  if (raw.target !== undefined) {
    if (!isValidStoryboardCameraTarget(raw.target)) {
      errors.push(
        `${path}.target must be [x,y,z], a semantic anchor (citadel|harborMouth|canalHead|lighthouse|offshore|seafront|royalBridge|castle|harbor|world), "seat:<id>", "monument:<kind>", { seat }, or { monument }.`,
      );
    }
  }
  for (const key of ["distance", "yawDeg", "pitchDeg", "fovDeg"] as const) {
    const val = raw[key];
    if (val !== undefined && !isFiniteNumber(val) && !isRangeTuple(val)) {
      errors.push(`${path}.${key} must be a finite number or [from, to] tuple.`);
    }
  }
  for (const key of ["pos", "fromPos", "toPos", "fromTarget", "toTarget"] as const) {
    const val = raw[key];
    if (val !== undefined && !isVec3(val)) {
      errors.push(`${path}.${key} must be a [x, y, z] finite number tuple.`);
    }
  }
  if (raw.preset !== undefined && typeof raw.preset !== "string") {
    errors.push(`${path}.preset must be a string.`);
  }
  if (raw.seat !== undefined && typeof raw.seat !== "string") {
    errors.push(`${path}.seat must be a string.`);
  }
  if (raw.orbitDegPerSec !== undefined && !isFiniteNumber(raw.orbitDegPerSec)) {
    errors.push(`${path}.orbitDegPerSec must be a finite number.`);
  }
  if (raw.ease !== undefined && (typeof raw.ease !== "string" || !VALID_EASINGS.has(raw.ease))) {
    errors.push(`${path}.ease must be a valid StoryboardEasing.`);
  }
  if (raw.hairline !== undefined && typeof raw.hairline !== "boolean") {
    errors.push(`${path}.hairline must be a boolean.`);
  }
}

/**
 * Strictly validate an untrusted JSON object against Storyboard v1.
 */
export function validateStoryboard(
  raw: unknown,
): { ok: true; storyboard: EriduStoryboardV1 } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ["Storyboard root must be a JSON object."] };
  }
  checkUnknownKeys(raw, ROOT_SCHEMA_KEYS, "storyboard", errors);
  if (raw.version !== STORYBOARD_SCHEMA_VERSION) {
    errors.push(`version must equal ${STORYBOARD_SCHEMA_VERSION}.`);
  }
  if (typeof raw.title !== "string" || raw.title.trim().length === 0) {
    errors.push("title must be a non-empty string.");
  }
  if (raw.subtitle !== undefined && typeof raw.subtitle !== "string") {
    errors.push("subtitle must be a string.");
  }
  if (raw.runId !== undefined && typeof raw.runId !== "string") {
    errors.push("runId must be a string.");
  }
  if (raw.fps !== undefined && (!isFiniteNumber(raw.fps) || raw.fps <= 0)) {
    errors.push("fps must be a positive finite number.");
  }
  if (raw.width !== undefined && (!isFiniteNumber(raw.width) || raw.width <= 0)) {
    errors.push("width must be a positive finite number.");
  }
  if (raw.height !== undefined && (!isFiniteNumber(raw.height) || raw.height <= 0)) {
    errors.push("height must be a positive finite number.");
  }
  if (
    raw.renderTier !== undefined &&
    (typeof raw.renderTier !== "string" || !VALID_RENDER_TIERS.has(raw.renderTier))
  ) {
    errors.push("renderTier must be one of interactive|studio|cinema_4k.");
  }
  if (raw.theme !== undefined && (typeof raw.theme !== "string" || !VALID_THEMES.has(raw.theme))) {
    errors.push("theme must be 'light' or 'dark'.");
  }
  if (
    raw.atmosphere !== undefined &&
    (typeof raw.atmosphere !== "string" || !VALID_ATMOSPHERES.has(raw.atmosphere))
  ) {
    errors.push("atmosphere must be one of mediterranean|golden_hour|cyber_dusk.");
  }
  if (raw.hideHud !== undefined && typeof raw.hideHud !== "boolean") {
    errors.push("hideHud must be a boolean.");
  }
  if (raw.watermark !== undefined && typeof raw.watermark !== "boolean") {
    errors.push("watermark must be a boolean.");
  }
  if (raw.audio !== undefined) {
    if (!isRecord(raw.audio)) {
      errors.push("audio must be an object.");
    } else {
      checkUnknownKeys(raw.audio, AUDIO_SCHEMA_KEYS, "audio", errors);
      if (raw.audio.bed !== undefined && typeof raw.audio.bed !== "string") {
        errors.push("audio.bed must be a string.");
      }
    }
  }

  if (!Array.isArray(raw.shots) || raw.shots.length === 0) {
    errors.push("shots must be a non-empty array.");
  } else {
    const seenIds = new Set<string>();
    raw.shots.forEach((shot, i) => {
      const p = `shots[${i}]`;
      if (!isRecord(shot)) {
        errors.push(`${p} must be an object.`);
        return;
      }
      checkUnknownKeys(shot, SHOT_SCHEMA_KEYS, p, errors);
      if (typeof shot.id !== "string" || shot.id.trim().length === 0) {
        errors.push(`${p}.id must be a non-empty string.`);
      } else if (seenIds.has(shot.id)) {
        errors.push(`${p}.id '${shot.id}' is duplicated.`);
      } else {
        seenIds.add(shot.id);
      }
      if (shot.kind !== undefined && (typeof shot.kind !== "string" || !VALID_SHOT_KINDS.has(shot.kind))) {
        errors.push(`${p}.kind must be one of scene|brand_intro|brand_outro.`);
      }
      if (!isFiniteNumber(shot.durationSec) || shot.durationSec <= 0) {
        errors.push(`${p}.durationSec must be a finite number > 0.`);
      }
      if (shot.label !== undefined && typeof shot.label !== "string") {
        errors.push(`${p}.label must be a string.`);
      }
      if (isFiniteNumber(shot.day)) {
        if (shot.day < 0) errors.push(`${p}.day must be >= 0.`);
      } else if (isRecord(shot.day)) {
        checkUnknownKeys(shot.day, DAY_RANGE_SCHEMA_KEYS, `${p}.day`, errors);
        if (!isFiniteNumber(shot.day.from) || shot.day.from < 0) {
          errors.push(`${p}.day.from must be a finite number >= 0.`);
        }
        if (!isFiniteNumber(shot.day.to) || shot.day.to < 0) {
          errors.push(`${p}.day.to must be a finite number >= 0.`);
        }
        if (
          shot.day.ease !== undefined &&
          (typeof shot.day.ease !== "string" || !VALID_EASINGS.has(shot.day.ease))
        ) {
          errors.push(`${p}.day.ease must be a valid StoryboardEasing.`);
        }
      } else {
        errors.push(`${p}.day must be a number or { from, to, ease? }.`);
      }

      validateCamera(shot.camera, `${p}.camera`, errors);

      if (shot.view !== undefined && (typeof shot.view !== "string" || !VALID_VIEWS.has(shot.view))) {
        errors.push(`${p}.view must be a valid InfoView.`);
      }
      if (shot.layers !== undefined) {
        if (!isRecord(shot.layers)) {
          errors.push(`${p}.layers must be an object.`);
        } else {
          checkUnknownKeys(shot.layers, LAYER_KEYS, `${p}.layers`, errors);
          for (const k of LAYER_KEYS) {
            if (shot.layers[k] !== undefined && typeof shot.layers[k] !== "boolean") {
              errors.push(`${p}.layers.${k} must be a boolean.`);
            }
          }
        }
      }
      validateCustomFilter(shot.customFilter, `${p}.customFilter`, errors);
      validateCurtain(shot.curtain, `${p}.curtain`, errors);

      if (
        shot.atmosphere !== undefined &&
        (typeof shot.atmosphere !== "string" || !VALID_ATMOSPHERES.has(shot.atmosphere))
      ) {
        errors.push(`${p}.atmosphere must be one of mediterranean|golden_hour|cyber_dusk.`);
      }
      if (shot.theme !== undefined && (typeof shot.theme !== "string" || !VALID_THEMES.has(shot.theme))) {
        errors.push(`${p}.theme must be 'light' or 'dark'.`);
      }
      if (shot.cinematicLens !== undefined && typeof shot.cinematicLens !== "boolean") {
        errors.push(`${p}.cinematicLens must be a boolean.`);
      }
      if (
        shot.ceremony !== undefined &&
        (typeof shot.ceremony !== "string" || !VALID_CEREMONIES.has(shot.ceremony))
      ) {
        errors.push(`${p}.ceremony must be 'none' or 'last_thought'.`);
      }
      if (shot.hideHud !== undefined && typeof shot.hideHud !== "boolean") {
        errors.push(`${p}.hideHud must be a boolean.`);
      }
      if (shot.stageFlows !== undefined) {
        if (!isRecord(shot.stageFlows)) {
          errors.push(`${p}.stageFlows must be an object.`);
        } else {
          checkUnknownKeys(shot.stageFlows, STAGE_FLOWS_SCHEMA_KEYS, `${p}.stageFlows`, errors);
          if (
            shot.stageFlows.mask !== undefined &&
            (!isFiniteNumber(shot.stageFlows.mask) ||
              !Number.isInteger(shot.stageFlows.mask) ||
              shot.stageFlows.mask < 0 ||
              shot.stageFlows.mask > 63)
          ) {
            errors.push(`${p}.stageFlows.mask must be an integer bitmask in [0, 63].`);
          }
          if (shot.stageFlows.harborSales !== undefined && typeof shot.stageFlows.harborSales !== "boolean") {
            errors.push(`${p}.stageFlows.harborSales must be a boolean.`);
          }
        }
      }
      for (const field of ["stageFocusSeat", "policyPlateSeat", "policyCircuitId"] as const) {
        const val = shot[field];
        if (val !== undefined && (typeof val !== "string" || val.trim().length === 0)) {
          errors.push(`${p}.${field} must be a non-empty string.`);
        }
      }
    });
  }

  if (raw.titleCards !== undefined) {
    if (!Array.isArray(raw.titleCards)) {
      errors.push("titleCards must be an array.");
    } else {
      const seenCardIds = new Set<string>();
      raw.titleCards.forEach((card, i) => {
        const p = `titleCards[${i}]`;
        if (!isRecord(card)) {
          errors.push(`${p} must be an object.`);
          return;
        }
        checkUnknownKeys(card, TITLE_CARD_SCHEMA_KEYS, p, errors);
        if (typeof card.id !== "string" || card.id.trim().length === 0) {
          errors.push(`${p}.id must be a non-empty string.`);
        } else if (seenCardIds.has(card.id)) {
          errors.push(`${p}.id '${card.id}' is duplicated.`);
        } else {
          seenCardIds.add(card.id);
        }
        if (!isFiniteNumber(card.startSec) || card.startSec < 0) {
          errors.push(`${p}.startSec must be a finite number >= 0.`);
        }
        if (!isFiniteNumber(card.endSec) || (isFiniteNumber(card.startSec) && card.endSec <= card.startSec)) {
          errors.push(`${p}.endSec must be a finite number > startSec.`);
        }
        if (typeof card.heading !== "string" || card.heading.trim().length === 0) {
          errors.push(`${p}.heading must be a non-empty string.`);
        }
        if (card.subheading !== undefined && typeof card.subheading !== "string") {
          errors.push(`${p}.subheading must be a string.`);
        }
        if (card.kicker !== undefined && typeof card.kicker !== "string") {
          errors.push(`${p}.kicker must be a string.`);
        }
        if (
          card.position !== undefined &&
          (typeof card.position !== "string" || !VALID_CARD_POSITIONS.has(card.position))
        ) {
          errors.push(`${p}.position must be center|lower_third|top_left.`);
        }
        if (
          card.style !== undefined &&
          (typeof card.style !== "string" || !VALID_CARD_STYLES.has(card.style))
        ) {
          errors.push(`${p}.style must be editorial|ceremony|minimal.`);
        }
        if (card.fadeSec !== undefined && (!isFiniteNumber(card.fadeSec) || card.fadeSec < 0)) {
          errors.push(`${p}.fadeSec must be a finite number >= 0.`);
        }
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, storyboard: raw as unknown as EriduStoryboardV1 };
}

function defaultLayersForView(view: InfoView, hideHud: boolean): StoryboardResolvedLayers {
  return {
    city: true,
    policies: view === "policies",
    signals: view === "signals",
    trade: view === "trade",
    scores: view === "score",
    labels: !hideHud,
    pawns: true,
    speechBubbles: false,
  };
}

function evalScalarOrRange(
  val: number | [number, number] | undefined,
  easedT: number,
  fallback: number,
): number {
  if (val === undefined) return fallback;
  if (typeof val === "number") return val;
  return lerp(val[0], val[1], easedT);
}

function evaluateCamera(
  spec: StoryboardCameraSpec,
  localSec: number,
  progress01: number,
): EvaluatedCameraSpec {
  const ease = spec.ease ?? "easeInOutCubic";
  const easedT = applyEasing(progress01, ease);
  const orbitDegPerSec = spec.orbitDegPerSec ?? (spec.kind === "orbit" ? 4.0 : 0);

  let target: StoryboardCameraTarget = spec.target ?? (spec.seat ? { seat: spec.seat } : "world");
  if (spec.fromTarget && spec.toTarget) {
    target = lerpVec3(spec.fromTarget, spec.toTarget, easedT);
  }

  let pos: [number, number, number] | undefined = spec.pos;
  if (spec.fromPos && spec.toPos) {
    pos = lerpVec3(spec.fromPos, spec.toPos, easedT);
  }

  const baseYaw = evalScalarOrRange(spec.yawDeg, easedT, 0);
  const yawDeg = spec.kind === "orbit" && !Array.isArray(spec.yawDeg)
    ? baseYaw + orbitDegPerSec * localSec
    : baseYaw;

  return {
    kind: spec.kind,
    target,
    distance: evalScalarOrRange(spec.distance, easedT, 72),
    yawDeg,
    pitchDeg: evalScalarOrRange(spec.pitchDeg, easedT, 32),
    fovDeg: evalScalarOrRange(spec.fovDeg, easedT, 45),
    ...(pos ? { pos } : {}),
    ...(spec.preset !== undefined ? { preset: spec.preset } : {}),
    ...(spec.seat !== undefined ? { seat: spec.seat } : {}),
    orbitDegPerSec,
  };
}

/**
 * Pure camera pose solver `f(t)` converting an evaluated camera spec and
 * resolved world target `[x, y, z]` into an exact Three.js camera pose with
 * zero scene damping.
 */
export function computeCameraPoseFromEvaluated(
  cam: EvaluatedCameraSpec,
  resolvedTarget: [number, number, number],
): { pos: [number, number, number]; target: [number, number, number]; fovDeg: number } {
  const target: [number, number, number] = [
    resolvedTarget[0],
    resolvedTarget[1],
    resolvedTarget[2],
  ];
  if (cam.pos) {
    return {
      pos: [cam.pos[0], cam.pos[1], cam.pos[2]],
      target,
      fovDeg: cam.fovDeg,
    };
  }
  const yawRad = (cam.yawDeg * Math.PI) / 180;
  const clampedPitch = Math.max(-85, Math.min(85, cam.pitchDeg));
  const pitchRad = (clampedPitch * Math.PI) / 180;
  const horiz = cam.distance * Math.cos(pitchRad);
  return {
    pos: [
      target[0] + horiz * Math.sin(yawRad),
      target[1] + cam.distance * Math.sin(pitchRad),
      target[2] + horiz * Math.cos(yawRad),
    ],
    target,
    fovDeg: cam.fovDeg,
  };
}

function evaluateTitleCards(
  cards: readonly StoryboardTitleCard[] | undefined,
  timeSec: number,
): ActiveTitleCard[] {
  if (!cards || cards.length === 0) return [];
  const active: ActiveTitleCard[] = [];
  for (const card of cards) {
    if (timeSec < card.startSec || timeSec > card.endSec) continue;
    const span = card.endSec - card.startSec;
    const fadeSec = card.fadeSec !== undefined ? card.fadeSec : Math.min(0.6, span / 3);
    let opacity01 = 1;
    if (fadeSec > 0) {
      const fadeIn = applyEasing((timeSec - card.startSec) / fadeSec, "easeInOutCubic");
      const fadeOut = applyEasing((card.endSec - timeSec) / fadeSec, "easeInOutCubic");
      opacity01 = clamp01(Math.min(fadeIn, fadeOut));
    }
    active.push({ ...card, opacity01 });
  }
  return active;
}

/**
 * Pure deterministic evaluator returning the exact visual state of a storyboard
 * at timestamp `timeSec`.
 */
export function evaluateStoryboardAtTime(
  sb: EriduStoryboardV1,
  timeSec: number,
): EvaluatedStoryboardFrame {
  const totalDurationSec = getStoryboardDurationSec(sb);
  const safeInput = Number.isFinite(timeSec) ? timeSec : 0;
  const clampedTime = totalDurationSec > 0
    ? Math.max(0, Math.min(totalDurationSec, safeInput))
    : 0;
  const done = totalDurationSec > 0 && safeInput >= totalDurationSec;

  if (sb.shots.length === 0) {
    const view: InfoView = "city";
    const hideHud = sb.hideHud ?? true;
    return {
      timeSec: clampedTime,
      totalDurationSec: 0,
      shotIndex: -1,
      shotId: "",
      shotKind: "scene",
      shotLocalSec: 0,
      shotProgress01: 1,
      done: true,
      day: 1,
      act2Day: null,
      view,
      layers: defaultLayersForView(view, hideHud),
      customFilter: null,
      curtain: { enabled: false, x: 0.5, leftView: view, rightView: view, hairline: true },
      atmosphere: sb.atmosphere ?? "golden_hour",
      theme: sb.theme ?? "light",
      cinematicLens: true,
      ceremony: "none",
      hideHud,
      watermark: Boolean(sb.watermark),
      brandIntro: null,
      brandOutro: null,
      camera: {
        kind: "orbit",
        target: "world",
        distance: 72,
        yawDeg: 0,
        pitchDeg: 32,
        fovDeg: 45,
        orbitDegPerSec: 0,
      },
      titleCards: evaluateTitleCards(sb.titleCards, clampedTime),
      stageFlows: null,
      stageFocusSeat: null,
      policyPlateSeat: null,
      policyCircuitId: null,
    };
  }

  let acc = 0;
  let shotIndex = sb.shots.length - 1;
  let shotLocalSec = sb.shots[shotIndex]!.durationSec;
  for (let i = 0; i < sb.shots.length; i++) {
    const dur = Math.max(0, sb.shots[i]!.durationSec);
    if (clampedTime < acc + dur || i === sb.shots.length - 1) {
      shotIndex = i;
      shotLocalSec = Math.max(0, Math.min(dur, clampedTime - acc));
      break;
    }
    acc += dur;
  }

  const shot = sb.shots[shotIndex]!;
  const shotProgress01 = shot.durationSec > 0 ? clamp01(shotLocalSec / shot.durationSec) : 1;

  // Interpolate simulation day
  const rawDay = typeof shot.day === "number"
    ? shot.day
    : lerp(shot.day.from, shot.day.to, applyEasing(shotProgress01, shot.day.ease ?? "linear"));
  const day = Math.max(0, Math.round(rawDay));
  const act2Day = day > 100 ? day : null;

  const view: InfoView = shot.view ?? "city";
  const hideHud = shot.hideHud ?? sb.hideHud ?? true;
  const layers: StoryboardResolvedLayers = {
    ...defaultLayersForView(view, hideHud),
    ...(shot.layers ?? {}),
  };

  let curtain: EvaluatedCurtainState;
  if (shot.curtain && shot.curtain.enabled) {
    const cEase = shot.curtain.ease ?? "easeInOutCubic";
    const cVal = typeof shot.curtain.x === "number"
      ? shot.curtain.x
      : lerp(shot.curtain.x[0], shot.curtain.x[1], applyEasing(shotProgress01, cEase));
    curtain = {
      enabled: true,
      x: clamp01(cVal),
      leftView: shot.curtain.leftView ?? view,
      rightView: shot.curtain.rightView ?? (view === "trade" ? "city" : "trade"),
      hairline: shot.curtain.hairline ?? true,
    };
  } else {
    curtain = {
      enabled: false,
      x: 0.5,
      leftView: view,
      rightView: view,
      hairline: true,
    };
  }

  const customFilter: StoryboardCustomFilter | null = shot.customFilter
    ? {
        ...shot.customFilter,
        ...(shot.customFilter.highlightSeats ? { highlightSeats: [...shot.customFilter.highlightSeats] } : {}),
        ...(shot.customFilter.signalChannels ? { signalChannels: [...shot.customFilter.signalChannels] } : {}),
        ...(shot.customFilter.tradeGoods ? { tradeGoods: [...shot.customFilter.tradeGoods] } : {}),
      }
    : null;

  const shotKind: StoryboardShotKind = shot.kind ?? "scene";
  const brandIntro =
    shotKind === "brand_intro"
      ? brandIntroFrame(shotLocalSec, {
          preDawnSec: 0.4,
          totalDurationSec: Math.max(2.2, shot.durationSec),
        })
      : null;
  const brandOutro =
    shotKind === "brand_outro"
      ? brandOutroFrame(shotLocalSec, Math.max(0.5, shot.durationSec))
      : null;

  return {
    timeSec: clampedTime,
    totalDurationSec,
    shotIndex,
    shotId: shot.id,
    shotKind,
    shotLocalSec,
    shotProgress01,
    done,
    day,
    act2Day,
    view,
    layers,
    customFilter,
    curtain,
    atmosphere: shot.atmosphere ?? (shotKind === "brand_intro" || shotKind === "brand_outro" ? "dawn_eridu" : sb.atmosphere ?? "golden_hour"),
    theme: shot.theme ?? sb.theme ?? "light",
    cinematicLens: shot.cinematicLens ?? true,
    ceremony: shot.ceremony ?? "none",
    hideHud,
    watermark: Boolean(sb.watermark) && shotKind === "scene",
    brandIntro,
    brandOutro,
    camera: evaluateCamera(shot.camera, shotLocalSec, shotProgress01),
    titleCards: evaluateTitleCards(sb.titleCards, clampedTime),
    stageFlows: shot.stageFlows
      ? {
          ...(shot.stageFlows.mask !== undefined ? { mask: shot.stageFlows.mask } : {}),
          ...(shot.stageFlows.harborSales !== undefined ? { harborSales: shot.stageFlows.harborSales } : {}),
        }
      : null,
    stageFocusSeat: shot.stageFocusSeat ?? null,
    policyPlateSeat: shot.policyPlateSeat ?? null,
    policyCircuitId: shot.policyCircuitId ?? null,
  };
}

export interface AutoStoryboardSignalSummary {
  direct?: number;
  market?: number;
  order?: number;
  trader?: number;
  self?: number;
  crossAgentTotal?: number;
}

export interface AutoStoryboardOptions {
  title?: string;
  totalDays?: number;
  afterlifeLastDay?: number;
  fps?: number;
  width?: number;
  height?: number;
  signalSummary?: AutoStoryboardSignalSummary;
}

/**
 * Automatically build a cohesive 5-to-7 shot cinematic Storyboard v1 from any
 * run's extracted `StoryBeat` list.
 */
export function buildAutoStoryboardFromBeats(
  runId: string,
  beats: readonly StoryBeat[],
  opts: AutoStoryboardOptions = {},
): EriduStoryboardV1 {
  const totalDays = Math.max(10, opts.totalDays ?? 100);
  const afterlifeLastDay = opts.afterlifeLastDay && opts.afterlifeLastDay > totalDays
    ? opts.afterlifeLastDay
    : undefined;
  const title = opts.title?.trim() || `Eridu Chronicle — ${runId}`;

  const byKind = (kind: StoryBeat["kind"]): StoryBeat | undefined =>
    beats.find((b) => b.kind === kind);
  const bestSeatBeat =
    beats.find((b) => b.kind === "rank_change" && b.seat) ??
    beats.find((b) => b.kind === "first_guild" && b.seat) ??
    beats.find((b) => b.kind === "tower_rises" && b.seat) ??
    beats.find((b) => Boolean(b.seat));

  const tradeBeat = byKind("trade_boom");
  const policyBeat = byKind("policy_surge");
  const castleBeat = byKind("castle_up") ?? byKind("monument_done");
  const machineBeat = byKind("machine_multiple") ?? byKind("machine_stall");

  const earlyEndDay = Math.min(totalDays, Math.max(12, Math.round(totalDays * 0.2)));
  const tradeCenterDay = tradeBeat
    ? Math.max(2, Math.min(totalDays, tradeBeat.day))
    : Math.max(2, Math.round(totalDays * 0.4));
  const tradeFrom = Math.max(1, tradeCenterDay - 4);
  const tradeTo = Math.min(totalDays, tradeCenterDay + 4);

  const policyCenterDay = policyBeat
    ? Math.max(2, Math.min(totalDays, policyBeat.day))
    : Math.max(2, Math.round(totalDays * 0.55));
  const leaderDay = bestSeatBeat
    ? Math.max(1, Math.min(totalDays, bestSeatBeat.day))
    : Math.max(1, Math.round(totalDays * 0.7));
  const castleDay = castleBeat
    ? Math.max(1, Math.min(totalDays, castleBeat.day))
    : Math.max(1, Math.round(totalDays * 0.85));

  const shots: StoryboardShot[] = [];
  const titleCards: StoryboardTitleCard[] = [];
  let cursorSec = 0;

  // 0. Brand Intro (Opus Wave 4 §4: 3.0s Sunrise-over-the-i in dawn_eridu)
  const sBrandIntroDur = 3.0;
  shots.push({
    id: "brand_intro",
    kind: "brand_intro",
    durationSec: sBrandIntroDur,
    label: "Project ERiDU — Sunrise Over the i",
    day: 1,
    camera: { kind: "orbit", target: "world", distance: [108, 94], yawDeg: [10, 22], pitchDeg: [34, 30], ease: "easeInOutCubic" },
    view: "city",
    atmosphere: "dawn_eridu",
    theme: "dark",
    cinematicLens: true,
    hideHud: true,
  });
  cursorSec += sBrandIntroDur;

  // 1. Opening establish orbit
  const s1Dur = 7;
  shots.push({
    id: "establish",
    durationSec: s1Dur,
    label: "Opening Establishing Orbit",
    day: { from: 1, to: earlyEndDay, ease: "easeInOutCubic" },
    camera: { kind: "orbit", target: "world", distance: [108, 86], yawDeg: [20, 65], pitchDeg: [34, 28], ease: "easeInOutCubic" },
    view: "city",
    atmosphere: "golden_hour",
    theme: "light",
    cinematicLens: true,
    hideHud: true,
  });
  titleCards.push({
    id: "card-opening",
    startSec: cursorSec + 0.4,
    endSec: cursorSec + 5.8,
    kicker: runId,
    heading: title,
    subheading: `From Day 1 to Day ${afterlifeLastDay ?? totalDays}`,
    position: "center",
    style: "editorial",
    fadeSec: 0.7,
  });
  cursorSec += s1Dur;

  // 2. Trade boom curtain sweep (0..1 full-screen sweep!)
  const s2Dur = 8;
  shots.push({
    id: "trade_curtain",
    durationSec: s2Dur,
    label: "Trade Boom Curtain Sweep",
    day: { from: tradeFrom, to: tradeTo, ease: "linear" },
    camera: { kind: "orbit", target: "world", distance: 78, yawDeg: [70, 115], pitchDeg: 31, ease: "easeInOutCubic" },
    view: "city",
    layers: { city: true, trade: true, pawns: true, labels: false },
    curtain: { enabled: true, x: [0.0, 1.0], leftView: "city", rightView: "trade", ease: "easeInOutCubic", hairline: true },
    atmosphere: "mediterranean",
    theme: "light",
    cinematicLens: true,
    hideHud: true,
  });
  titleCards.push({
    id: "card-trade",
    startSec: cursorSec + 0.5,
    endSec: cursorSec + 6.5,
    kicker: `Day ${tradeCenterDay}`,
    heading: tradeBeat ? tradeBeat.title : "Commerce Across the Valley",
    subheading: tradeBeat ? tradeBeat.line : "Comparing sunlit streets against live caravan flows.",
    position: "lower_third",
    style: "editorial",
    fadeSec: 0.6,
  });
  cursorSec += s2Dur;

  // 3. Optional policy web shot (only if we still fit <= 7 total shots with brand_outro)
  const hasAct2 = Boolean(afterlifeLastDay || machineBeat);
  if (policyBeat && shots.length + (hasAct2 ? 5 : 4) <= 7) {
    const sPolDur = 6;
    shots.push({
      id: "policy_web",
      durationSec: sPolDur,
      label: "Policy Automation Web",
      day: { from: Math.max(1, policyCenterDay - 2), to: Math.min(totalDays, policyCenterDay + 2), ease: "linear" },
      camera: { kind: "orbit", target: "world", distance: 84, yawDeg: [120, 165], pitchDeg: 40, ease: "easeInOutCubic" },
      view: "policies",
      layers: { city: true, policies: true, signals: true, labels: false },
      atmosphere: "mediterranean",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
    });
    cursorSec += sPolDur;
  }

  // 4. Leader custom-filter spotlight (Opus #212: never claim cross-agent signals if run has 0 cross-agent edges!)
  const s3Dur = 7;
  const seat = bestSeatBeat?.seat;
  const crossAgentEdges =
    opts.signalSummary?.crossAgentTotal ??
    ((opts.signalSummary?.direct ?? 0) +
      (opts.signalSummary?.market ?? 0) +
      (opts.signalSummary?.order ?? 0) +
      (opts.signalSummary?.trader ?? 0));
  const hasExplicitZeroCrossAgent = opts.signalSummary !== undefined && crossAgentEdges === 0;
  shots.push({
    id: "leader_spotlight",
    durationSec: s3Dur,
    label: hasExplicitZeroCrossAgent ? "HQ Beacon & Trade Spotlight" : "Leader Custom-Filter Spotlight",
    day: leaderDay,
    camera: seat
      ? { kind: "follow", target: { seat }, seat, distance: 38, yawDeg: [15, 75], pitchDeg: 26, ease: "easeInOutCubic" }
      : { kind: "orbit", target: "castle", distance: 46, yawDeg: [30, 85], pitchDeg: 26, ease: "easeInOutCubic" },
    view: "custom",
    customFilter: {
      enabled: true,
      version: 1,
      preset: seat ? "agent_spotlight" : "trade_wealth",
      ...(seat ? { selectedSeats: [seat], highlightSeats: [seat] } : {}),
      dimBackground: 0.55,
      dimOthers: true,
      showTraffic: true,
      signalChannels: hasExplicitZeroCrossAgent ? ["self"] : ["direct", "market", "order", "trader", "self"],
      layers: {
        cityBuildings: true,
        scoreColumns: false,
        citadelSpire: false,
        tradeCorridors: true,
        signals: true,
        signalChannels: hasExplicitZeroCrossAgent
          ? { direct: false, market: false, order: false, trader: false, self: true }
          : { direct: true, market: true, order: true, trader: true, self: true },
        streetLife: { pawns: true, walkers: true, carts: true },
      },
    },
    atmosphere: "golden_hour",
    theme: "dark",
    cinematicLens: true,
    hideHud: true,
  });
  titleCards.push({
    id: "card-leader",
    startSec: cursorSec + 0.5,
    endSec: cursorSec + 6.0,
    kicker: `Day ${leaderDay}`,
    heading: bestSeatBeat
      ? bestSeatBeat.title
      : hasExplicitZeroCrossAgent
        ? "Autonomous HQ Beacons & Trade"
        : "Leading District Spotlight",
    subheading: bestSeatBeat
      ? bestSeatBeat.line
      : hasExplicitZeroCrossAgent
        ? "Self-triggered district beacons and caravan trade corridors."
        : "Isolating the highest-momentum seat in the valley.",
    position: "lower_third",
    style: "minimal",
    fadeSec: 0.5,
  });
  cursorSec += s3Dur;

  // 5. Optional castle milestone hero (only if we still fit <= 7 shots with brand_outro)
  if (castleBeat && shots.length + (hasAct2 ? 4 : 3) <= 7) {
    const sCasDur = 6;
    shots.push({
      id: "castle_milestone",
      durationSec: sCasDur,
      label: "Citadel Milestone",
      day: castleDay,
      camera: { kind: "orbit", target: "castle", distance: [44, 34], yawDeg: [200, 250], pitchDeg: [22, 18], ease: "easeInOutCubic" },
      view: "city",
      atmosphere: "golden_hour",
      theme: "light",
      cinematicLens: true,
      hideHud: true,
    });
    cursorSec += sCasDur;
  }

  // 6. Day-100 Ceremony — "The Last Thought"
  const sCeremonyDur = 8;
  shots.push({
    id: "day100_ceremony",
    durationSec: sCeremonyDur,
    label: `Day ${totalDays} — The Last Thought`,
    day: totalDays,
    camera: { kind: "orbit", target: "world", distance: [72, 102], yawDeg: [240, 300], pitchDeg: [24, 34], ease: "easeInOutQuint" },
    view: "city",
    atmosphere: "cyber_dusk",
    theme: "dark",
    cinematicLens: true,
    ceremony: "last_thought",
    hideHud: true,
  });
  titleCards.push({
    id: "card-ceremony",
    startSec: cursorSec + 0.6,
    endSec: cursorSec + sCeremonyDur - 0.5,
    kicker: `Day ${totalDays}`,
    heading: "The Last Thought",
    subheading: "Every mind goes quiet. The written programs keep running.",
    position: "center",
    style: "ceremony",
    fadeSec: 0.9,
  });
  cursorSec += sCeremonyDur;

  // 7. Optional Act II coda + Brand Outro (Opus Wave 4 §4: 2.5s closing mark + watermark)
  if (hasAct2) {
    const endDay = afterlifeLastDay ?? Math.max(totalDays + 1, machineBeat?.day ?? totalDays + 60);
    const sCodaDur = 8;
    shots.push({
      id: "act2_coda",
      durationSec: sCodaDur,
      label: "Act II — Running on Code Alone",
      day: { from: totalDays + 1, to: endDay, ease: "easeInOutCubic" },
      camera: { kind: "orbit", target: "world", distance: [92, 118], yawDeg: [300, 355], pitchDeg: [30, 36], ease: "easeInOutCubic" },
      view: "score",
      layers: { city: true, scores: true, trade: true, labels: false },
      atmosphere: "cyber_dusk",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
    });
    titleCards.push({
      id: "card-coda",
      startSec: cursorSec + 0.5,
      endSec: cursorSec + sCodaDur - 0.5,
      kicker: `Days ${totalDays + 1}–${endDay}`,
      heading: machineBeat ? machineBeat.title : "Running on Code Alone",
      subheading: machineBeat ? machineBeat.line : "Autonomous institutions compound past the end of Act I.",
      position: "lower_third",
      style: "ceremony",
      fadeSec: 0.8,
    });
    cursorSec += sCodaDur;
  }

  shots.push({
    id: "brand_outro",
    kind: "brand_outro",
    durationSec: 2.5,
    label: "Project ERiDU — Closing Mark",
    day: hasAct2 ? (afterlifeLastDay ?? Math.max(totalDays + 1, machineBeat?.day ?? totalDays + 60)) : totalDays,
    camera: { kind: "orbit", target: "castle", distance: [56, 72], yawDeg: [315, 340], pitchDeg: [36, 38], ease: "easeOutCubic" },
    view: "city",
    atmosphere: "dawn_eridu",
    theme: "dark",
    cinematicLens: true,
    hideHud: true,
  });

  return {
    version: STORYBOARD_SCHEMA_VERSION,
    title,
    runId,
    fps: opts.fps ?? 30,
    width: opts.width ?? 3840,
    height: opts.height ?? 2160,
    renderTier: "cinema_4k",
    theme: "dark",
    atmosphere: "dawn_eridu",
    hideHud: true,
    watermark: true,
    audio: { bed: "procedural" },
    shots,
    titleCards,
  };
}
