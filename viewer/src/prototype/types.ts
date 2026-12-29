/**
 * Project Eridu — Real Research Observatory Shared Contract
 *
 * Strictly grounded in established Project Eridu vocabulary:
 *   - 11 real building types (house, great house, farm, flax field, clay pit, woodlot,
 *     bakery, weavery, kiln, joinery, winery, guild hall) + Castle, Harbor, Civic Monuments.
 *   - Real agent programs (signals, ordered policies, library imports, firings, refusals, loops).
 *   - Real goods/coin cart flows on flat ground-level roads & river bridges.
 *   - Real awake/asleep deliberation states & Cities: Skylines / Caesar III info-views.
 */

import type { ModelLabId } from "./brand";

export type InfoView = "city" | "agents" | "policies" | "signals" | "trade" | "awake" | "score" | "custom";
export type LensId = InfoView;

export interface LensStats {
  lens: LensId;
  shown: number;
  total: number;
  byChannel?: Record<"direct" | "orders" | "market" | "trader", { shown: number; total: number }>;
}

export interface HudSafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Sprint 5: Score bar graph tick step per notch (0 when in log mode). */
export interface ScoreScaleInfo {
  agentTick: number;
  totalTick: number;
}

/** Sprint 5: Post-present curtain scissor callback (exact CSS px drawn on screen). */
export type CurtainPresentedCallback = (splitCssPx: number, ratio01: number) => void;

/** Sprint 5: Signals legend channel keys matching `renderInkLegendSampleSvg(channel, theme)`. */
export type InkLegendChannel = "direct" | "orders" | "market" | "trader";

/** Sprint 3: 6-bit UKKIN Stage flow toggle bitmask (zero-rebuild uniform/layer visibility). */
export const StageFlowFlag = {
  MESSAGES_BOARD: 1,
  SLEEP_WAKE: 2,
  AGENT_TRADE: 4,
  CASTLE_DELIVERIES: 8,
  SIGNALS: 16,
  ME_DIALS: 32,
} as const;
export type StageFlowFlagBit = (typeof StageFlowFlag)[keyof typeof StageFlowFlag];
export type StageFlowMask = number;

export const DEFAULT_STAGE_FLOW_MASK: StageFlowMask =
  StageFlowFlag.MESSAGES_BOARD | StageFlowFlag.SLEEP_WAKE; // 3

export interface StageFlowConfig {
  /** 6-bit bitmask composed of `StageFlowFlag` bits (default `MESSAGES_BOARD | SLEEP_WAKE = 3`). */
  mask: StageFlowMask;
  /** Independent Harbor sales sub-toggle under Trade; Harbor transactions NEVER feed Castle Deliveries. */
  harborSales: boolean;
  /** Show all available lens routes instead of capping at the overview top-N (default false). */
  showAllRoutes?: boolean;
}

export const DEFAULT_STAGE_FLOW_CONFIG: StageFlowConfig = {
  mask: DEFAULT_STAGE_FLOW_MASK,
  harborSales: false,
  showAllRoutes: false,
};

export type StageMode = "city" | "agents" | "policies";

export interface StageState {
  /** Active visual stage mode (`city` = 0, `policies` = 0.35, `agents` = 1.0). */
  mode: StageMode;
  /** Live continuous stage transition phase in `[0, 1]`. */
  phase: number;
  /** Target phase in `[0, 1]`. */
  targetPhase: number;
  /** Active 6-bit flow configuration + independent Harbor sales toggle. */
  flows: StageFlowConfig;
  /** Right-edge HUD safe inset in CSS pixels (e.g. 340px Thread Rail via `camera.setViewOffset`). */
  rightInsetPx?: number;
}

/** Sprint 3: Persisted/packed ResearchDayFrame schema version (`2` adds verified PolicyCircuit + evidence). */
export const CURRENT_FRAME_SCHEMA_VERSION = 2;
export type PolicyMetric = "policies" | "firings" | "loops" | "refusals" | "imports";
export type ZoomTier = "street" | "district" | "macro";
/** Viewer render distance (scales LOD thresholds, detail radius, camera far plane, fog, shadow coverage & living-city VFX draw distance). */
export type RenderDistancePreset = "near" | "balanced" | "far" | "ultra";
export const RENDER_DISTANCE_PRESETS: readonly RenderDistancePreset[] = ["near", "balanced", "far", "ultra"];
export const DEFAULT_RENDER_DISTANCE: RenderDistancePreset = "far";

/** Only canonical looks belong in selectors. Old URLs and saved shots remain valid inputs. */
export const ATMOSPHERE_PRESET_IDS = [
  "dawn_rise", "mediterranean_noon", "golden_harbor", "nordic_crisp", "synthwave_dawn",
] as const;
export type AtmosphereId = typeof ATMOSPHERE_PRESET_IDS[number];
export const ATMOSPHERE_ALIASES = {
  dawn_eridu: "dawn_rise", mediterranean: "mediterranean_noon",
  golden_hour: "golden_harbor", cyber_dusk: "synthwave_dawn", synthwave_dusk: "synthwave_dawn",
} as const satisfies Record<string, AtmosphereId>;
export type AtmospherePreset = AtmosphereId | keyof typeof ATMOSPHERE_ALIASES;
export const DEFAULT_ATMOSPHERE_PRESET: AtmosphereId = "golden_harbor";

export function resolveAtmospherePreset(id?: string | null): AtmosphereId {
  if (id && Object.hasOwn(ATMOSPHERE_ALIASES, id)) return ATMOSPHERE_ALIASES[id as keyof typeof ATMOSPHERE_ALIASES];
  return ATMOSPHERE_PRESET_IDS.find(key => key === id) ?? DEFAULT_ATMOSPHERE_PRESET;
}

/** 4 parallel, cross-stackable yet visually distinct Sumer-steampunk mid-rise architectural styles (L1..L10 + Castles). */
export type ArchitecturalStyleId =
  | "bastion_fort"
  | "rotunda_arcade"
  | "samarra_spiral"
  | "aqueduct_conservatory";

export const DEFAULT_ARCHITECTURAL_STYLE: ArchitecturalStyleId = "rotunda_arcade";

export interface CrossStyleStack {
  base: ArchitecturalStyleId;
  body: ArchitecturalStyleId;
  crown: ArchitecturalStyleId;
}

export interface ArchitecturalStyleMeta {
  id: ArchitecturalStyleId;
  name: string;
  shortName: string;
  silhouette: string;
  tagline: string;
  castleName: string;
  defaultRoad: Exclude<RoadAppearanceId, "auto">;
  accentHex: string;
  maxedCityId: string;
  maxedCityName: string;
}

/** Style-aware & era-aware Sumer-steampunk street/avenue/tramway appearances. */
export type RoadAppearanceId =
  | "auto"
  | "earth_cobble"
  | "travertine_avenue"
  | "basalt_bastion"
  | "lapis_tramway";

export const DEFAULT_ROAD_APPEARANCE: RoadAppearanceId = "auto";

export interface RoadAppearanceMeta {
  id: RoadAppearanceId;
  name: string;
  shortName: string;
  description: string;
  accentHex: string;
}

export const ARCHITECTURAL_STYLES: readonly ArchitecturalStyleMeta[] = [
  {
    id: "bastion_fort",
    name: "Bastion Fort",
    shortName: "Bastion Fort",
    silhouette: "Boxy Fortified Keep",
    tagline: "Battered limestone & basalt blocks, corner watch-turrets, riveted bronze buttresses & crenellated ramparts",
    castleName: "Ur-Kish Star Bastion",
    defaultRoad: "basalt_bastion",
    accentHex: "#c87d44",
    maxedCityId: "synthetic:max-bastion_fort",
    maxedCityName: "Ur-Kish · Bastion Fort",
  },
  {
    id: "rotunda_arcade",
    name: "Rotunda Dome",
    shortName: "Rotunda Dome",
    silhouette: "Round Arched Drums",
    tagline: "Sculptural travertine drums, semicircular colonnaded arcades, ribbed cobalt-lapis domes & brass oculus bays",
    castleName: "Eridu Grand Rotunda",
    defaultRoad: "travertine_avenue",
    accentHex: "#3b82b6",
    maxedCityId: "synthetic:max-rotunda_arcade",
    maxedCityName: "Eridu · Rotunda Dome",
  },
  {
    id: "samarra_spiral",
    name: "Samarra Spiral",
    shortName: "Samarra Spiral",
    silhouette: "Twisted Stepped Ramp",
    tagline: "Malwiya-inspired bold twisting stories, exterior sandstone-and-copper spiral ramps & terracotta-cobalt glaze",
    castleName: "Malwiya Helical Citadel",
    defaultRoad: "lapis_tramway",
    accentHex: "#d99b38",
    maxedCityId: "synthetic:max-samarra_spiral",
    maxedCityName: "Malwiya · Samarra Spiral",
  },
  {
    id: "aqueduct_conservatory",
    name: "Aqueduct Terrace",
    shortName: "Aqueduct Terrace",
    silhouette: "Arched Hanging Terraces",
    tagline: "Connecting arched sandstone viaducts, cantilevered cypress garden terraces, copper water-lifts & verdigris conservatories",
    castleName: "Enki Viaduct Palace",
    defaultRoad: "lapis_tramway",
    accentHex: "#3f9c82",
    maxedCityId: "synthetic:max-aqueduct_conservatory",
    maxedCityName: "Enki · Aqueduct Terrace",
  },
] as const;

export const ARCHITECTURAL_STYLE_BY_ID: Readonly<Record<ArchitecturalStyleId, ArchitecturalStyleMeta>> = {
  bastion_fort: ARCHITECTURAL_STYLES[0]!,
  rotunda_arcade: ARCHITECTURAL_STYLES[1]!,
  samarra_spiral: ARCHITECTURAL_STYLES[2]!,
  aqueduct_conservatory: ARCHITECTURAL_STYLES[3]!,
};

/** Flagship handcrafted Classic ERiDU L1–L12 evolution & maxed metropolis showcase run ID. */
export const CLASSIC_MAXED_CITY_ID = "synthetic:max-eridu";
export const CLASSIC_MAXED_CITY_NAME = "Eridu Grand Metropolis";
/** Dedicated All-Monuments Imperial Showcase (12B score -> all 8 Wonders + Stage 6 Harbor Basin + Specialists + Racing Chariots). */
export const IMPERIAL_MONUMENTS_SHOWCASE_ID = "synthetic:imperial-monuments-showcase";
export const IMPERIAL_MONUMENTS_SHOWCASE_NAME = "All-Monuments Imperial Showcase";

export const ROAD_APPEARANCES: readonly RoadAppearanceMeta[] = [
  { id: "auto", name: "Match Era Level", shortName: "Auto", description: "Evolves streets naturally from sunlit country lanes to travertine avenues, bronze flagstones & brass tramways", accentHex: "#d8b470" },
  { id: "earth_cobble", name: "Sunlit Country Lane", shortName: "Country Lane", description: "Warm sandy-buff packed earth road bordered by worn pale limestone kerbstones", accentHex: "#cdb998" },
  { id: "travertine_avenue", name: "Dressed Travertine Avenue", shortName: "Travertine", description: "Herringbone warm limestone pavers, carved curbs & brass bollards", accentHex: "#d4be96" },
  { id: "basalt_bastion", name: "Basalt & Riveted Bronze", shortName: "Basalt Bronze", description: "Volcanic basalt flagstones inlaid with riveted bronze expansion strips", accentHex: "#7b8085" },
  { id: "lapis_tramway", name: "Royal Lapis Brass Tramway", shortName: "Brass Rails", description: "Travertine & deep Babylonian lapis promenade fitted with dual-lane brass steam-tram rails", accentHex: "#28538a" },
] as const;

export const MAX_BUILDING_LEVEL = 12;
export const MAX_CART_LEVEL = 10;

export interface LevelMilestoneInfo {
  level: number;
  stories: number;
  eraTag: string;
  title: string;
  visualUnlock: string;
  throughputNote: string;
}

export const BUILDING_LEVEL_MILESTONES: readonly LevelMilestoneInfo[] = [
  { level: 1, stories: 1, eraTag: "Founding", title: "Timber & Clay Homestead", visualUnlock: "Handcrafted mudbrick cottages, granaries & country lanes", throughputNote: "Classic Eridu · Tier 1" },
  { level: 2, stories: 2, eraTag: "Founding", title: "Stone-Plinth Townhouse", visualUnlock: "Limestone plinths, pitched terracotta eaves & wooden shutters", throughputNote: "Classic Eridu · Tier 2" },
  { level: 3, stories: 2, eraTag: "Guild", title: "Courtyard Villa & Craft Hall", visualUnlock: "Peristyle courtyards, spinning windmills & twin brick kilns", throughputNote: "Classic Eridu · Tier 3" },
  { level: 4, stories: 3, eraTag: "Guild", title: "Atrium Insula & Workshop", visualUnlock: "Multi-story atrium villas, shop awnings & travertine avenues", throughputNote: "Classic Eridu · Tier 4" },
  { level: 5, stories: 4, eraTag: "Civic", title: "Terraced Mediterranean Block", visualUnlock: "Stepped tiled roofs, cedar pergolas, belvederes & granary mills", throughputNote: "Classic Eridu · Tier 5" },
  { level: 6, stories: 5, eraTag: "Civic", title: "Colonnaded Courtyard Mid-Rise", visualUnlock: "Connected 4–5F urban blocks, arched loggias & boiler carts", throughputNote: "Classic Eridu · Tier 6" },
  { level: 7, stories: 6, eraTag: "High-Guild", title: "Hanging-Garden Terrace Hall", visualUnlock: "Hanging cypress terraces, copper stills, jib cranes & steam carriages", throughputNote: "Classic Eridu · Tier 7" },
  { level: 8, stories: 7, eraTag: "High-Guild", title: "Grand Arcade Residence", visualUnlock: "Stepped 6–7F Bologna-Babylon arcades, clock towers & bronze streets", throughputNote: "Classic Eridu · Tier 8" },
  { level: 9, stories: 8, eraTag: "Metropolis", title: "Lapis-Trimmed Grand Mid-Rise", visualUnlock: "Deep royal lapis friezes, hanging gardens & rail-coach tramways", throughputNote: "Classic Eridu · Tier 9" },
  { level: 10, stories: 10, eraTag: "Apex", title: "Grand Imperial Basilica", visualUnlock: "Full 8–10F Roman residences, domed guild basilicas & Sovereign Citadel L10", throughputNote: "Classic Eridu · Tier 10" },
  { level: 11, stories: 11, eraTag: "Imperial", title: "Senator's Peristyle Quarter", visualUnlock: "Double-courtyard travertine insulae, grand loggias & aqueduct terraces", throughputNote: "Classic Eridu · Tier 11" },
  { level: 12, stories: 12, eraTag: "Apex", title: "Apex Caesar V Metropolis", visualUnlock: "Monumental 12F Imperial Capitol, Pharos Grand Harbor & marble civic avenues", throughputNote: "Classic Eridu · Tier 12 Apex" },
] as const;

export interface CartLevelMilestone {
  level: number;
  name: string;
  propulsion: string;
  visualSignature: string;
  speedMult: number;
}

export const CART_LEVEL_MILESTONES: readonly CartLevelMilestone[] = [
  { level: 1, name: "Timber Handcart", propulsion: "Manual", visualSignature: "Two-wheel wooden barrow with raw cargo sacks", speedMult: 1.0 },
  { level: 2, name: "Oxen Plank Cart", propulsion: "Draft", visualSignature: "Heavy cedar bed with iron-banded spoked wheels", speedMult: 1.06 },
  { level: 3, name: "Canvas Merchant Wagon", propulsion: "Draft", visualSignature: "Ribbed linen canopy & hanging brass oil lantern", speedMult: 1.12 },
  { level: 4, name: "Painted Guild Dray", propulsion: "Dual-Axle", visualSignature: "Four-wheel plank freighter with glazed commodity crates", speedMult: 1.18 },
  { level: 5, name: "Bronze-Banded Freighter", propulsion: "Geared Axle", visualSignature: "Riveted copper corner plates & brass leaf-springs", speedMult: 1.24 },
  { level: 6, name: "Pressurized Boiler Cart", propulsion: "Early Steam", visualSignature: "Compact upright copper boiler & slender exhaust stack", speedMult: 1.32 },
  { level: 7, name: "Sumer Steam-Carriage", propulsion: "Steam Engine", visualSignature: "Horizontal riveted brass boiler, spoked flywheels & amber headlamps", speedMult: 1.4 },
  { level: 8, name: "Armored Foundry Traction", propulsion: "Twin-Piston Steam", visualSignature: "Basalt-and-brass engine cab, glowing firebox & steam plume", speedMult: 1.48 },
  { level: 9, name: "Lapis Guild Rail-Coach", propulsion: "Rail Steam", visualSignature: "Glazed cobalt-lapis freight body with brass cowcatcher & twin stacks", speedMult: 1.56 },
  { level: 10, name: "Apex Articulated Steam-Tram", propulsion: "Pneumatic Rail-Steam", visualSignature: "Sleek dual-bay copper-and-lapis steam-tram with gilded dome & rail lanterns", speedMult: 1.65 },
] as const;

export const BUILDING_ROLES = [
  "house",
  "great house",
  "farm",
  "flax field",
  "clay pit",
  "woodlot",
  "bakery",
  "weavery",
  "kiln",
  "joinery",
  "winery",
  "guild hall",
] as const;

export type BuildingRole = (typeof BUILDING_ROLES)[number];

export type RoleZone = "core" | "workshop" | "extractor" | "guild";

export const ROLE_ZONE: Record<BuildingRole, RoleZone> = {
  house: "core",
  "great house": "core",
  bakery: "workshop",
  weavery: "workshop",
  kiln: "workshop",
  joinery: "workshop",
  winery: "workshop",
  farm: "extractor",
  "flax field": "extractor",
  "clay pit": "extractor",
  woodlot: "extractor",
  "guild hall": "guild",
};

export interface RoleAggregate {
  role: BuildingRole;
  count: number;
  maxLevel: number;
  working: number;
  starved: number;
  idle: number;
  pending: number;
}

export interface PolicySignalInput {
  ownerSeat: string;
  signalName: string;
  mode: string; // "sig" | "prev" | "rose" | "sig_exists"
  valueText: string;
  broken?: boolean;
}

export interface PolicyBroadcast {
  kind: "signal" | "pulse" | "flag" | "tell" | "broadcast";
  name: string;
  targetSeats: string[]; // subscribers or direct recipients
  summary: string;
}

export type PolicyCompareOp = ">" | ">=" | "<" | "<=" | "==" | "!=" | "between";

/** Sprint 3: Zero-text policy predicate AST compiled directly from raw machine `when` S-expressions (NEVER `whenText`). */
export type PredicateNode =
  | { kind: "and"; children: PredicateNode[] }
  | { kind: "or"; children: PredicateNode[] }
  | { kind: "not"; child: PredicateNode }
  | {
      kind: "stock";
      good: string;
      op: PolicyCompareOp;
      threshold: number;
      upperThreshold?: number;
      /** Observed evaluation-time stock ONLY when explicitly present in event evidence (NEVER EOD stock). */
      evalValue?: number | null;
      seat?: string;
      scope?: "stock" | "escrow" | "reserve" | "net" | "listed";
    }
  | {
      kind: "signal";
      ownerSeat: string;
      signalName: string;
      mode: "sig" | "prev" | "rose" | "exists" | "flag" | "broken";
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: boolean | number | null;
      broken?: boolean;
    }
  | {
      kind: "order";
      field: "open" | "need" | "remaining" | "deadline" | "delivered" | "count" | "any";
      good?: string;
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: boolean | number | null;
    }
  | {
      kind: "trader";
      field: "open" | "announced" | "price" | "quota" | "remaining" | "premium" | "days_left" | "any";
      good?: string;
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: boolean | number | null;
    }
  | {
      kind: "market";
      field: "listed" | "listing" | "price" | "remaining" | "keep" | "available" | "has_listing";
      good?: string;
      seat?: string;
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: boolean | number | null;
    }
  | {
      kind: "clock";
      field: "day" | "mod" | "days_left" | "phase" | "sleep_days" | "awake";
      divisor?: number;
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: number | boolean | null;
    }
  | {
      kind: "metric";
      metric:
        | "coin"
        | "debt"
        | "wealth"
        | "workers"
        | "free_workers"
        | "compute"
        | "castle_level"
        | "castle_need"
        | "monument_need"
        | "buildings"
        | "building_level"
        | "unread_requests"
        | "requests"
        | "messages"
        | "score";
      good?: string;
      role?: string;
      seat?: string;
      affordRole?: string;
      affordLevel?: number;
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: number | boolean | null;
    }
  | {
      kind: "census";
      field: "buildings" | "workers" | "working" | "starved" | "idle" | "awake" | "asleep" | "seats" | "monuments";
      censusOp?: "count" | "count_ge" | "pending";
      minLevel?: number;
      role?: string;
      seat?: string;
      op?: PolicyCompareOp;
      threshold?: number;
      upperThreshold?: number;
      evalValue?: number | boolean | null;
    }
  | { kind: "always" }
  | { kind: "never" }
  | {
      kind: "sealed";
      /** Preserved strictly for the collapsed `</>` source escape hatch (never shown as default UI text). */
      rawOp?: string;
      rawExpr?: unknown;
      reason?: "unsupported" | "legacy" | "empty";
    };

/** Alias matching Opus R2 spec naming (`GlyphNode` === `PredicateNode`). */
export type GlyphNode = PredicateNode;

export type PolicyTargetKind =
  | "seat"
  | "castle"
  | "harbor"
  | "self"
  | "request_tray"
  | "market"
  | "board"
  | "broadcast";

export interface PolicyOpNode {
  stepIndex: number;
  verb: string;
  good?: string;
  qty?: number;
  dynamicQty?: boolean;
  targetSeat?: string;
  targetSeats?: string[];
  targetKind?: PolicyTargetKind;
  targetRole?: BuildingRole;
  signalName?: string;
  value?: number | boolean | string;
  sealed?: boolean;
  /** Preserved strictly for the collapsed `</>` source escape hatch. */
  rawOp?: unknown;
}

export type ConfirmedEffectKind =
  | "give"
  | "take"
  | "fill"
  | "deliver"
  | "sell"
  | "list"
  | "build"
  | "upgrade"
  | "demolish"
  | "signal"
  | "pulse"
  | "flag"
  | "tell"
  | "broadcast"
  | "post"
  | "wake"
  | "sleep"
  | "other";

export interface ConfirmedEffect {
  kind: ConfirmedEffectKind;
  good?: string;
  qty?: number;
  fromSeat?: string;
  toSeat?: string;
  targetKind?: "seat" | "castle" | "harbor" | "self";
  causeEid: string;
  legId?: string;
  msgId?: string;
  signalName?: string;
  targetRole?: BuildingRole;
}

export type PolicyRefusalReasonCode =
  | "insufficient_stock"
  | "quota_or_capacity"
  | "insufficient_coin"
  | "no_open_order"
  | "broken_import"
  | "other";

export interface PolicyExecutionEvidence {
  eventId: string;
  day: number;
  branch: "do" | "else" | "unknown";
  outcome: "applied" | "partial" | "refused";
  completedSteps?: number;
  totalSteps?: number;
  failedStep?: number;
  reason?: string;
  reasonCode?: PolicyRefusalReasonCode;
  effects: ConfirmedEffect[];
}

export interface PolicyCircuit {
  schemaVersion: 1;
  ownerSeat: string;
  /** Normalized policy ID (e.g. `"p17"`, never `"Agent-1/p17"`). */
  policyId: string;
  version: number;
  orderIndex: number;
  trigger: PredicateNode;
  thenBranch: PolicyOpNode[];
  elseBranch: PolicyOpNode[];
  importedFrom?: {
    authorSeat: string;
    entryRef: string;
    version?: number;
    broken?: boolean;
  };
  paused: boolean;
  isLoop?: boolean;
  incompleteStructure?: boolean;
  evidence: PolicyExecutionEvidence[];
  firingHistory: number[];
  glyphCoverage: number;
}

export interface PolicyActionItem {
  verb: string; // "give" | "take" | "fill" | "deliver" | "sell" | "build" | "upgrade" | "wake" | "sleep" | ...
  targetSeat?: string; // destination seat, "castle", "harbor", or own seat
  targetRole?: BuildingRole;
  good?: string;
  qty?: number;
  summary: string;
  executedToday: boolean;
  /** Sprint 3: Explicit branch provenance (`"do"` vs `"else"`). */
  branch?: "do" | "else";
}

export interface PolicyRecord {
  id: string;
  seat: string;
  name: string;
  version: number;
  orderIndex: number;
  whenText: string;
  doText: string;
  elseText: string;
  importRef?: string;
  importBroken?: boolean;
  paused: boolean;
  firedToday: number;
  refusedToday: number;
  loopPassesToday: number;
  outcomeToday: "applied" | "partial" | "refused" | "idle";
  reasonToday?: string;
  inwardSignals: PolicySignalInput[];
  outwardBroadcasts: PolicyBroadcast[];
  actions: PolicyActionItem[];
  /** Sprint 3: Compiled zero-text ME Policy Circuit + verified execution evidence. */
  circuit?: PolicyCircuit;
}

export interface SignalRecord {
  id: string;
  seat: string;
  name: string;
  kind: "computed" | "latch" | "pulse" | "counter";
  valueText: string;
  on: boolean;
  rose: boolean;
  broken: boolean;
  importRef?: string;
  readers: string[]; // seats reading this signal
}

export type SignalEdgeKind = "signal" | "market" | "order" | "trader" | "import";

export interface SignalEdge {
  fromSeat: string;
  toSeat: string;
  signals: string[];
  activeToday: boolean;
  broken: boolean;
  kind?: SignalEdgeKind;
  count?: number;
}

export interface AgentChatMessage {
  id: string;
  day: number;
  from: string;
  to: string[];
  broadcast: boolean;
  text: string;
  byPolicy: boolean;
  delivery: Record<string, string>;
}

export interface AgentBoardPost {
  seat: string;
  displayName: string;
  version: number;
  text: string;
  readers: string[];
  updatedToday: boolean;
  day: number;
}

export interface AgentActionLogItem {
  day: number;
  source: "hand" | "auto";
  sourceLabel: string;
  kind:
    | "built"
    | "upgraded"
    | "removed"
    | "transfer"
    | "policy-new"
    | "policy-edit"
    | "policy-del"
    | "message"
    | "refused"
    | "other";
  detail: string;
  reason?: string;
}

export interface SpeechBubbleAnchor {
  seat: string;
  displayName: string;
  text: string;
  toLabel: string;
  kind: "direct" | "broadcast" | "post";
  byPolicy: boolean;
  day: number;
  isToday: boolean;
  moreCount: number;
  x: number;
  y: number;
  visible: boolean;
  colorCss: string;
}

export interface CartPolicyRef {
  seat: string;
  policyId: string;
  policyName: string;
  qty: number;
  eventId?: string;
}

export interface CartLedgerLeg {
  qty: number;
  cause: string;
  eventId?: string;
  causeEid?: string;
  policySeat?: string;
  policyId?: string;
  policyName?: string;
}

export interface CartTrip {
  id: string;
  /** Recorded simulation day on which this trip was dispatched (Sprint 8 Phase 0 seam). */
  day?: number;
  fromSeat: string;
  toSeat: string; // seat id, or "castle", or "harbor"
  toKind: "agent" | "castle" | "harbor";
  good: string;
  qty: number;
  by: "policy" | "hand";
  /** Number of counted ledger resource_flow legs aggregated into this route. */
  eventCount?: number;
  /** Primary policy owner seat (may differ from fromSeat on pull/"take" policies!). */
  policySeat?: string;
  policyId?: string;
  policyName?: string;
  /** All distinct policy references contributing to this aggregated route. */
  policyRefs?: CartPolicyRef[];
  /** Individual ledger legs contributing to this aggregated route. */
  legs?: CartLedgerLeg[];
  /** Visual & mechanical cart evolution level (`1..10`), derived from sender/city progression. */
  cartLevel?: number;
  label: string;
}

export interface AgentDistrictData {
  seat: string;
  displayName: string;
  index: number;
  /** Axial Mega-Hex coordinates (q, r) around central Castle hex (0, 0). */
  q: number;
  r: number;
  /** Distinct muted roof/banner color (hex number). */
  colorHex: number;
  /** Real wealth / coin / workers / debt from snapshot. */
  coin: number;
  wealth: number;
  workers: number;
  stock: Record<string, number>;
  /** Real awake/asleep deliberation status. */
  awake: boolean;
  wakeCause?: string;
  sleepUntil?: number | string | null;
  effort: string;
  computeSpentToday: number;
  computeBalance: number;
  /** Real aggregated building counts & levels per role (driven by policies!). */
  roles: Record<BuildingRole, RoleAggregate>;
  totalBuildings: number;
  guildHallCount: number;
  maxHouseLevel: number;
  /** Real automation / policy metrics. */
  signals: SignalRecord[];
  policies: PolicyRecord[];
  policyCount: number;
  firingsToday: number;
  refusalsToday: number;
  loopPassesToday: number;
  libraryImports: number;
  /** Dominant economic specialization label derived from actual buildings (e.g. "Farming & Bakery", "Kiln & Bricks", "Guild Compounding"). */
  specialization: string;
  /** Round 17: Real board post, action log, construction counters, RPG archetype, home building & wealth ledger. */
  boardPost?: AgentBoardPost | null;
  recentActions?: AgentActionLogItem[];
  pendingBuildsToday?: number;
  pendingUpgradesToday?: number;
  homeBuildingName?: string;
  homeBuildingKind?: "ziggurat" | "citadel" | "mega" | "guild" | "house";
  archetype?: string;
  /** Round 18: Guild leadership rank kept separate from industry archetype (e.g. "Grand Guildmaster"). */
  rankTitle?: string;
  ledger?: { coin: number; debt: number; stock: number; escrow: number; buildings: number };
  /** Sprint 3: Count of confirmed `policy_fired` events for this seat today (gates sleeping-automation gear ring). */
  policyFiredTodayCount?: number;
  /** Sprint 3: Count of messages currently in `"queued"` delivery state waiting for this seat. */
  queuedInboxCount?: number;
  /** Sprint 7 (v12.1.0): Remaining listed surplus per good today from `snapshot.seats[seat].listings`. */
  listedGoods?: Partial<Record<string, number>>;
  /** Sprint 7 (v12.1.0): Goods that hit zero with an active consumer or a shortage refusal today. */
  shortageGoods?: string[];
}

/** Round 25: 10 perceptually distinct commodity colors (min pairwise CIE ΔE2000 = 21.18 >= 20.0!) shared by 3D Trade & HUD. */
export const COMMODITY_HEX: Record<string, number> = {
  grain: 0xfacc15,
  bread: 0xfb923c,
  bricks: 0xb91c1c,
  clay: 0xf472b6,
  timber: 0x15803d,
  wood: 0x15803d,
  furniture: 0x06b6d4,
  flax: 0xa3e635,
  cloth: 0x1e3a8a,
  wine: 0xc026d3,
  coin: 0x986c16,
  signal: 0x0ea5e9,
};

export interface CastleCoreData {
  level: number;
  monumentsBuilt: string[];
  monumentsInProgress: string[];
  openOrders: number;
  openTraders: number;
}

export type AfterlifeRegime =
  | "accelerating"
  | "linear"
  | "decelerating"
  | "reversal"
  | "stalled"
  | "incomplete"
  | "undefined"
  | "none";

export interface AfterlifePoint {
  day: number;
  score: number;
  dailyGain: number;
}

export interface AfterlifeSeries {
  runName: string;
  targetDay: number;
  lastDay: number;
  stalledAtCeiling: boolean;
  /** True when the series strictly hit the 10-day `<0.1%/day` ceiling from `tools/machine_only.py`. */
  stallVerified: boolean;
  d100Score: number;
  d399Score: number;
  lastScore: number;
  multToEnd: number;
  gainD101: number;
  gainPreEnd: number;
  /** Unrounded 30-day (or 20% window) early mean daily gain `(score(D130) - score(D100)) / 30`. */
  earlyMeanGain: number;
  /** Unrounded 30-day (or 20% window) late pre-settlement mean daily gain `(score(D399) - score(D369)) / 30`. */
  lateMeanGain: number;
  /** `lateMeanGain / earlyMeanGain` (`null` whenever `stalled`, `incomplete`, or `earlyMeanGain <= 0` -> `"undefined"`!). */
  accelRatio: number | null;
  regime: AfterlifeRegime;
  points: AfterlifePoint[];
}

export interface AfterlifeLoadResult {
  status: "ok" | "missing" | "error";
  series: AfterlifeSeries | null;
  error?: string;
}

export interface TimelineMilestone {
  day: number;
  kind: "castle" | "monument" | "wealth" | "policy";
  title: string;
  detail: string;
  seat?: string;
}

export interface MachineEraVisualState {
  active: boolean;
  progress: number;
  regime: AfterlifeRegime;
  gainRatio: number;
  /** Optional real score multiplier vs Day 100 baseline (e.g. 1.0 -> 18.1 @ D250 -> 37.7 @ D400, 1.8 @ Neon D163). */
  scoreMultiplier?: number;
  /** Strictly causal high-water peak multiplier observed over [D100..selectedDay] (never leaks future days on rewind!). */
  peakScoreMultiplier?: number;
}

export interface RisingLotDebug {
  risingCount: number;
  retainedRisingCount: number;
  newRisingCount: number;
  /** Independent audit: lots whose `slotKey` existed yesterday and shifted world `(x, z)` by `> 0.05` units. */
  movedRetainedCount: number;
  /** Independent audit: lots placed at yesterday's `(x, z)` coordinate under a different `slotKey`. */
  reusedCoordNewSlotCount: number;
  retainedRisingIds: string[];
  movedRetainedIds: string[];
  newRisingIds: string[];
  sampleIds: string[];
}

export type BlueprintPlanShape =
  | "rect"
  | "chamfered_oct"
  | "cruciform"
  | "u_courtyard"
  | "o_atrium"
  | "twin_tower"
  | "tri_wing"
  | "hex_prism"
  | "battered_ziggurat";

export type BlueprintFacadeStyle =
  | "fluted_ribs"
  | "colonnade_arcade"
  | "recessed_lancet"
  | "bronze_diagrid"
  | "stepped_curtain"
  | "hanging_terrace"
  | "vertical_fins"
  | "carved_relief";

export type BlueprintWindowPattern =
  | "amber_lanterns"
  | "lapis_strips"
  | "furnace_slits"
  | "grand_arch_bays"
  | "observatory_oculus";

export type BlueprintAppendageKind =
  | "skybridge"
  | "buttresses"
  | "cantilever_balcony"
  | "corner_turrets"
  | "hanging_garden"
  | "water_cascade"
  | "wind_catcher"
  | "astronomical_dome"
  | "obelisk_spire"
  | "bronze_beacon";

export type CyberSumerMaterialId =
  | "travertine"
  | "fired_terracotta"
  | "kiln_basalt"
  | "glazed_lapis"
  | "verdigris_copper"
  | "burnished_bronze"
  | "alabaster_gold"
  | "smoked_obsidian_glass"
  | "cedar_lattice"
  | "sandstone_ashlar";

export interface BlueprintSection {
  widthRatio: number;
  depthRatio: number;
  height: number;
  offsetX?: number;
  offsetZ?: number;
  twistDeg?: number;
  taperTop?: number;
  facade: BlueprintFacadeStyle;
  windowPattern: BlueprintWindowPattern;
  materialPrimary: CyberSumerMaterialId;
  materialTrim: CyberSumerMaterialId;
  materialAccent: CyberSumerMaterialId;
  emissiveColor?: string;
}

export interface BlueprintAppendage {
  kind: BlueprintAppendageKind;
  atSection: number;
  scale?: number;
  material?: CyberSumerMaterialId;
}

export type ArchPrimitiveKind =
  | "box"
  | "cylinder"
  | "cone"
  | "prism"
  | "sphere"
  | "dome"
  | "torus"
  | "arch"
  | "extrude_polygon"
  | "loft"
  | "tube_path";

export interface ArchMaterialSpec {
  color: string; // ANY valid #rrggbb hex color!
  roughness?: number; // 0..1
  metalness?: number; // 0..1
  emissive?: string; // optional #rrggbb emissive glow
  emissiveIntensity?: number; // 0..4
  opacity?: number; // 0.1..1.0 (translucent glass/water supported!)
  preset?: CyberSumerMaterialId;
  texture?: string; // optional procedural PBR texture hint
}

export type ModularSlot = "podium" | "body" | "setback" | "crown" | "wings";

export interface ModularStackSpec {
  /** Cohesive Cyber-Sumer palette ID (e.g. "sumerian_travertine", "kiln_basalt"). */
  style: string;
  /** Grounded podium module ID (6 podium modules). */
  base: string;
  /** Ordered bottom-to-top list of body and setback module IDs (16 modules). */
  floors: string[];
  /** Crown/roof module ID (6 crown modules). */
  roof: string;
  /** Side wing / corner accent module ID ("none" default; 4 wing modules). */
  accent?: string;
  /** Optional legacy alias fallbacks accepted during normalization (always serialized as style/base/floors/roof/accent). */
  schemaVersion?: "modular_v1";
  palette?: string;
  paletteId?: string;
  podium?: string;
  tiers?: string[];
  crown?: string;
  wings?: string;
  scale?: number;
}

export interface ArchPrimitiveOp {
  kind: ArchPrimitiveKind;
  pos: [number, number, number]; // [x, y, z] in meters (y=0 is ground)
  rot?: [number, number, number]; // Euler radians [rx, ry, rz]
  scale?: [number, number, number];
  /** Primitive-specific geometry params (w, d, h, rBot, rTop, sides, tube, arc, points, slices, etc.). */
  w?: number;
  d?: number;
  h?: number;
  rBot?: number;
  rTop?: number;
  r?: number;
  tube?: number;
  sides?: number;
  points?: Array<[number, number]>; // for extrude_polygon
  path?: Array<[number, number, number]>; // for tube_path
  slices?: Array<{ y: number; points: Array<[number, number]> }>; // for loft
  material: ArchMaterialSpec;
  tag?: string; // optional constituent kit tag (e.g. "skybridge_span", "hanging_garden_terrace")
}

export interface BlueprintSpec {
  id: string;
  name: string;
  tier: number; // 1..6+ (T3=14-36m, T4=32-68m, T5=68-125m, T6=125-260m+)
  /** Primary blueprint representation format (`modular_v1` stackable kit vs legacy `archcode_v1`). */
  format?: "modular_v1" | "archcode_v1";
  /** Stackable Cyber-Sumer modular building specification (primary OpenEridu v1 format). */
  modularStack?: ModularStackSpec;
  plan: BlueprintPlanShape;
  baseWidth: number;
  baseDepth: number;
  sections: BlueprintSection[];
  appendages: BlueprintAppendage[];
  /** Optional custom hex color overrides on top of Cyber-Sumer presets (unlimited creative palette!). */
  customColors?: Record<string, string>;
  /** Safe, deterministic OpenEridu ArchCode procedural building program authored by an agent or human! */
  archCode?: string;
  /** Crash-safe compiled primitive IR emitted by executing `archCode` (up to 6,000 primitives!). */
  primitives?: ArchPrimitiveOp[];
  /** Named constituent architectural kit models used in this design. */
  constituentModels?: string[];
  /** Optional relative path or data URL of the 4-view architectural preview sheet rendered by the agent. */
  previewImageUrl?: string;
  paletteSummary?: string;
  architectNote?: string;
}

export interface BlueprintRecord {
  spec: BlueprintSpec;
  format?: "modular_v1" | "archcode_v1";
  modularStack?: ModularStackSpec;
  authorSeat: string;
  authorNickname?: string;
  /** Cultural origination & peer adoption metadata (OpenEridu modular_v1 -15% resource discount mechanic). */
  originatorSeatId?: string;
  adoptedBySeats?: string[];
  adoptionCount?: number;
  resourceDiscountPct?: number;
  designedDay: number;
  computeSpent: number;
  licenseFeeCoin: number;
  licenseFeeCompute: number;
  licensees: string[];
  builtCount: number;
  craftScore: number; // 0..100 deterministic structural/aesthetic score
  daylightScore: number; // 0..100
  throughputMultiplier: number;
  totalHeightMeters: number;
  /** Strict score-gated architectural height cap (`max_height_for_score`) in meters when certified. */
  scoreHeightCapMeters?: number;
  blueprintHash: string;
  structuralNotes?: string[];
}

export interface CityTowerPlacement {
  id: string;
  blueprintId: string;
  ownerSeat: string;
  authorSeat: string;
  tier: number;
  builtDay: number;
  level: number;
  craftScore: number;
  throughputMultiplier: number;
}

export interface OpenEriduTheme {
  id: string;
  name: string;
  skyTopHex?: string;
  skyHorizonHex?: string;
  fogHex?: string;
  sunHex?: string;
  ambientHex?: string;
  accentHex?: string;
  waterHex?: string;
  mood?: "golden_hour" | "kiln_twilight" | "lapis_dawn" | "desert_noon";
}

export interface CommunitySubmissionMeta {
  slug: string;
  title: string;
  tagline?: string;
  author: string;
  engineVersion: string;
  verifiedStatus: "verified_vanilla" | "verified_custom_mod" | "self_reported";
  customMods?: string[];
  bundleSha256?: string;
  highestTier?: number;
  uniqueBlueprints?: number;
  sourceRepoUrl?: string;
  submittedAt?: string;
}

export interface ResearchDayFrame {
  /** Sprint 3: Schema version for persisted/packed frames (`CURRENT_FRAME_SCHEMA_VERSION = 2`). */
  frameSchemaVersion?: number;
  sourceId: string;
  runName: string;
  isSynthetic: boolean;
  day: number;
  totalDays: number;
  agentCount: number;
  score: number;
  totalBuildings: number;
  awakeCount: number;
  asleepCount: number;
  totalPolicies: number;
  totalFiringsToday: number;
  totalRefusalsToday: number;
  totalLoopPassesToday: number;
  castle: CastleCoreData;
  agents: AgentDistrictData[];
  signalEdges: SignalEdge[];
  carts: CartTrip[];
  /** Round 17/18: Real chat messages, board posts & 100%-reconciled settlement wealth ledger totals. */
  messages?: AgentChatMessage[];
  messagesTodayCount?: number;
  boardPosts?: AgentBoardPost[];
  ledgerTotals?: {
    coin: number;
    debt: number;
    stock: number;
    escrow: number;
    buildings: number;
    computeSurplus: number;
    publicWorks: number;
    totalWealth?: number;
  };
  /** Public Launch ERiDU v11 model branding & run spec metadata. */
  modelId?: string;
  modelName?: string;
  labId?: ModelLabId;
  labName?: string;
  labLogo?: string;
  labColor?: string;
  displayTitle?: string;
  scenario?: string;
  seed?: string;
  pinStatus?: string;
  eriduVersion?: string;
  rulesSha?: string;
  fingerprint?: string;
  afterlife?: AfterlifeSeries | null;
  /** Explicit continuation load status (`"ok" | "missing" | "error"`) so HTTP 500/network failures are NEVER confused with missing 404! */
  afterlifeResult?: AfterlifeLoadResult;
  /** Independent rules/manifest Day-0 starting wealth (`agentCount * 147`) and compute cost (`0` under value_first). */
  startWealth?: number;
  computeCost?: number;
  /** Independent reconciliation check: `(totalWealth - startWealth - computeCost) - score` (MUST be `0` on valid runs!). */
  accountingDelta?: number;
  /** True when the day's event file returned a non-2xx HTTP status or network error (distinct from a valid empty 200 ""). */
  eventsUnavailable?: boolean;
  /** Explicit error message if day events failed to load (never silently swallowed). */
  eventsLoadError?: string | null;
  /** Real recorded Act I timeline milestones (Castle L1/L2/L3, wealth crossings, monuments, policy surge). */
  milestones?: TimelineMilestone[];
  /** Sumer-steampunk architectural style, road appearance & city level (`1..10`) metadata. */
  architecturalStyle?: ArchitecturalStyleId;
  defaultRoadAppearance?: Exclude<RoadAppearanceId, "auto">;
  cityTierLevel?: number;
  /** OpenEridu: Agent-designed skyscraper blueprints, constructed towers, custom visual theme & PR provenance. */
  blueprints?: BlueprintRecord[];
  towers?: CityTowerPlacement[];
  cityTheme?: OpenEriduTheme | null;
  submission?: CommunitySubmissionMeta | null;
  highestArchitecturalTier?: number;
  urbanCongestionEfficiency?: number;
  runMode?: "reference" | "llm";
  totalTowers?: number;
}

export interface RunOption {
  id: string; // e.g. "runs/astra-castle-n20-01/export" or "synthetic:n100"
  name: string;
  kind: "real" | "synthetic";
  agents?: number;
  days: number;
  status: string;
  /** Public Launch ERiDU v11 Simulation Archive metadata (enriched from run_manifest.json + machine_only.json). */
  modelId?: string;
  rawModel?: string;
  modelName?: string;
  labId?: ModelLabId;
  labName?: string;
  labLogo?: string;
  labColor?: string;
  displayTitle?: string;
  scenario?: string;
  seed?: string;
  finalScore?: number;
  isSmoke?: boolean;
  mtime?: number;
  runDate?: string;
  rulesSha?: string;
  fingerprint?: string;
  pinStatus?: string;
  pinId?: string;
  /** Prompt objective framing: `"standard"` (baseline collective score) vs `"contrib"` (cooperative-contribution attribution). */
  promptFraming?: "standard" | "contrib";
  /** Optional relative URL of a self-contained gzipped `.epack` bundle for static hosting (e.g. `"packs/astra-castle-n20-01.epack"`). */
  packUrl?: string;
  afterlifeLastDay?: number | null;
  afterlifeTargetDay?: number;
  afterlifeD100?: number;
  afterlifeD399?: number;
  afterlifeLastScore?: number;
  afterlifeGainD101?: number;
  afterlifeGainPreEnd?: number;
  afterlifeEarlyGain?: number;
  afterlifeLateGain?: number;
  afterlifeAccel?: number | null;
  afterlifeRegime?: AfterlifeRegime;
  afterlifeStalled?: boolean;
  afterlifeStallVerified?: boolean;
  /** OpenEridu community city submission & architectural evolution metadata. */
  isCommunityCity?: boolean;
  communitySlug?: string;
  submissionAuthor?: string;
  submissionTagline?: string;
  verifiedStatus?: "verified_vanilla" | "verified_custom_mod" | "self_reported";
  customMods?: string[];
  highestTier?: number;
  uniqueBlueprints?: number;
  totalTowers?: number;
  runMode?: "reference" | "llm";
  cityThemeName?: string;
  bundleSha256?: string;
}

export interface EconomicBuildingAnchor {
  id: string;
  seat: string | null;
  kind: "role" | "castle" | "harbor" | "monument" | "warehouse";
  role?: BuildingRole;
  monumentName?: string;
  poolKey: string;
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  halfD: number;
  working: number;
  starved: number;
  level: number;
}

export type WalkerMissionKind = "commute" | "supply" | "market" | "guild" | "promenade";

export interface ActiveWalkerSnapshot {
  kind: "walkerPeasant" | "walkerArtisan" | "walkerScholar" | "walkerNoble";
  mission: WalkerMissionKind;
  seat: string | null;
  fromBuildingId: string;
  toBuildingId: string;
  fromRole: string;
  toRole: string;
  worldX: number;
  worldZ: number;
  t: number;
  paused: boolean;
}

export interface SelectedBuilding {
  id: string;
  kind: "role" | "castle" | "harbor" | "monument" | "skyscraper";
  seat?: string;
  displayName: string;
  role?: BuildingRole;
  monumentName?: string;
  level: number;
  /** How many real Eridu buildings this single placed mesh/complex represents (e.g. 1, 10, 100, 1000). */
  countRepresented: number;
  /** Total real count of this role across the owning agent's district. */
  totalRoleCount: number;
  /** Human-readable architectural tier (e.g. "Single", "×10 Compound", "×100 Megacomplex", "×1,000 Citadel"). */
  tierLabel: string;
  working: number;
  starved: number;
  idle: number;
  worldPos: [number, number, number];
  footprintRadius: number;
  /** Exact scaled oriented base footprint half-extents (world units) & Y-rotation for Cities: Skylines perimeter outlines. */
  footprintHalfW?: number;
  footprintHalfD?: number;
  footprintYaw?: number;
  footprintShape?: "rect" | "circle";
  /** OpenEridu skyscraper provenance when `kind === "skyscraper"`. */
  blueprint?: BlueprintRecord;
  tower?: CityTowerPlacement;
  /** Active architectural style & L1..L10 levelling metadata for Goal-Gradient Inspector UX. */
  styleId?: ArchitecturalStyleId;
  maxLevel?: number;
  /** Actual rendered story count of the 3D mesh (matches `compiled.stories`, e.g. 6 for L10 Winery, 10 for L10 Guild Hall). */
  stories?: number;
  /** Role-specific L10 story ceiling (e.g. 4 for Farm, 6 for Winery, 8 for House, 10 for Guild Hall). */
  maxStories?: number;
  /** Role-specific architectural title (e.g. "Steam Distillery", "Botanical Conservatory", "Civic Guild Hall"). */
  roleTierTitle?: string;
  /** Honest explanation of why this lot is at its current level & what drives progression. */
  levelReason?: string;
  nextMilestone?: string;
}

export interface ObservatoryState {
  sourceId: string;
  day: number;
  view: InfoView;
  layers?: import("./score-columns").Layers;
  policyMetric: PolicyMetric;
  zoom: ZoomTier;
  playing: boolean;
  speed: number;
  splitCompare: boolean;
  /** Split Compare vertical divider ratio in `[MIN, MAX]` (default `0.5`). */
  splitRatio: number;
  /** Trade & Carts filter synced between HUD and 3D Trade map. */
  cartFilter: "all" | "policy" | "hand";
  tradePathMode?: "corridors" | "streets";
  tradeGood?: string;
  selectedSeat: string | null;
  selectedPolicyId: string | null;
  selectedCartId: string | null;
  selectedBuilding: SelectedBuilding | null;
  showLabels: boolean;
  cinema: boolean;
  /** Search filter for jumping to any agent in N=100 cities. */
  searchQuery: string;
  /** Round 17: Agent pawns, speech bubbles, analysis traffic toggle, signal layer filter & Trade producer highlight. */
  showAgentPawns: boolean;
  showSpeechBubbles: boolean;
  showTrafficInAnalysis: boolean;
  signalFilter: "all" | "direct" | "market";
  /** Sprint 2 (D1/D6): Canonical per-channel signal visibility map (`direct | market | order | trader | self`). */
  signalChannels?: Partial<Record<import("./trade-pipelines").SignalChannelId, boolean>>;
  /** Sprint 2 (D6): Last non-city lens selected & bottom-left legend drawer visibility (persists filter when closed). */
  lens?: Exclude<InfoView, "city">;
  legendOpen?: boolean;
  /** Sprint 2 (D2/D6): Unified first-class Custom Filter configuration (JSON-serializable for Director & 4K Storyboards). */
  customFilter?: import("./ui/custom-filter-model").CustomFilterConfig;
  tradeProducerGood: "none" | "all" | "grain" | "bread" | "cloth" | "bricks" | "timber" | "wine";
  /** Studio & Settings: viewer render distance (default `"far"`). */
  graphics?: import('./graphics').Graphics;
  renderDistance?: RenderDistancePreset;
  /** Studio & Settings: city lighting & sky preset (default `"golden_harbor"`). */
  atmospherePreset?: AtmospherePreset;
  /** Studio & Settings: subtle social-media tilt-shift + vignette + vibrance + soft bloom lens (default `false`). */
  cinematicLens?: boolean;
  /** Studio & Settings: living-city VFX (smoke, birds, glints, mist, lanterns, pennants, cloud shadows; default `true`). */
  livingCity?: boolean;
  /** Active modular architectural style across buildings, castles & bridges (default `"rotunda_arcade"`). */
  architecturalStyle?: ArchitecturalStyleId;
  /** Optional interactive cross-style modular stack override (mix any Base + Body + Crown across the 4 styles). */
  crossStyleStack?: CrossStyleStack | null;
  /** Active road surfacing appearance (`"auto"` matches style & level, or explicit override). */
  roadAppearance?: RoadAppearanceId;
  /** Interactive Level Progression Explorer (`null` = live run levels, or `1..10` to inspect any city at that exact level). */
  levelPreviewOverride?: number | null;
  /** Optional subtle Web Audio tactile micro-feedback chimes on level-up / style switch (default `false`). */
  soundFeedback?: boolean;
  /** Photo / Showcase Mode (`H`): hides HUD chrome and floating 3D-projected nameplates for clean screenshots. */
  hideHud?: boolean;
  /** Sprint 3: 6-bit UKKIN Stage flow toggles + independent Harbor sales flag. */
  stageFlows?: StageFlowConfig;
}

export interface ProjectedLabel {
  wealth?: number;
  change?: number;
  id: string;
  kind: "agent" | "castle" | "harbor";
  text: string;
  subtext: string;
  x: number;
  y: number;
  visible: boolean;
  colorCss: string;
  awake?: boolean;
  selected?: boolean;
  policyCount?: number;
}

export interface ObservatoryTelemetry {
  fps: number;
  drawCalls: number;
  triangles: number;
  instances: number;
  cameraAltitude: number;
  detectedZoom: ZoomTier;
  agentCount: number;
  activeCarts: number;
  giftRiderCount?: number;
  activeWalkers?: number;
  overlaySegments?: number;
  overlayArrows?: number;
  signalsEdgesTotal?: number;
  signalsEdgesDrawn?: number;
  lensStats?: LensStats;
  scoreScale?: ScoreScaleInfo;
  atlasesLoaded: boolean;
}

export const DEFAULT_OBSERVATORY_STATE: ObservatoryState = {
  sourceId: "auto",
  day: 12,
  view: "city",
  policyMetric: "policies",
  zoom: "district",
  playing: true,
  speed: 1,
  splitCompare: false,
  splitRatio: 0.5,
  cartFilter: "all",
  selectedSeat: null,
  selectedPolicyId: null,
  selectedCartId: null,
  selectedBuilding: null,
  showLabels: true,
  cinema: false,
  searchQuery: "",
  showAgentPawns: true,
  showSpeechBubbles: true,
  showTrafficInAnalysis: false,
  signalFilter: "all",
  tradeProducerGood: "none",
  renderDistance: "far",
  atmospherePreset: DEFAULT_ATMOSPHERE_PRESET,
  cinematicLens: false,
  livingCity: true,
  architecturalStyle: DEFAULT_ARCHITECTURAL_STYLE,
  crossStyleStack: null,
  roadAppearance: DEFAULT_ROAD_APPEARANCE,
  levelPreviewOverride: null,
  soundFeedback: false,
};

/** Public QA & debug hook on window.__ERIDU_PROTO__ for deterministic verification. */
export interface ObservatoryDebugApi {
  setState: (patch: Partial<ObservatoryState>) => void;
  getState: () => ObservatoryState;
  getFrame: () => ResearchDayFrame | null;
  getTelemetry: () => ObservatoryTelemetry;
  getRuns: () => RunOption[];
  focusSeat: (seat: string) => void;
  focusBuilding?: (worldPos: readonly [number, number, number], radius?: number) => void;
  setHideHud?: (hidden: boolean) => void;
  setCameraPreset: (
    preset:
      | ZoomTier
      | "hero"
      | "street_close"
      | "river_bridge"
      | "skyline"
      | "overview"
      | "citadel"
      | "harbor"
      | "suburbs",
  ) => void;
  setCameraPose: (pos: [number, number, number], target: [number, number, number]) => void;
  captureDataUrl: () => string | null;
  /** Optional Round 9/15/16 QA hooks for verifying persistent carts+riders, live world coords & deadlock-free wait times. */
  getActiveCarts?: () => Array<{
    id: string;
    kind: "cart" | "rider";
    runtimeId: number;
    daySpawned: number;
    good: string;
    t: number;
    fromSeat: string;
    toSeat: string;
    worldX: number;
    worldZ: number;
    waitSec: number;
  }>;
  getActiveWalkers?: () => ActiveWalkerSnapshot[];
  pickBuildingAt?: (ndcX: number, ndcY: number) => SelectedBuilding | null;
  getSampleBuildingScreenPos?: () => { x: number; y: number; building: SelectedBuilding } | null;
  /** Round 20/22/23: Prefetch await, rebuild time (ms), rising lot debug, scale ratio & Act II machine era visuals. */
  awaitPrefetch?: (day: number) => Promise<void>;
  getLastBuildMs?: () => number;
  getRisingLotCount?: () => number;
  getRisingLotDebug?: () => RisingLotDebug;
  getBuildingScaleRatio?: () => number;
  setMachineEraVisual?: (state: MachineEraVisualState) => void;
  /** Living-city & render-distance QA hooks. */
  setRenderDistance?: (preset: RenderDistancePreset) => void;
  setAtmospherePreset?: (preset: AtmospherePreset) => void;
  setTimeOfDay?: (preset: AtmospherePreset) => void;
  setCinematicLens?: (enabled: boolean) => void;
  getRenderSettings?: () => {
    graphics: import('./graphics').Graphics;
    pixelRatio: number;
    shadowSize: number;
    renderDistance: RenderDistancePreset;
    renderDistanceMultiplier: number;
    atmospherePreset: AtmospherePreset;
    cinematicLens: boolean;
    livingCity: boolean;
    cameraFar: number;
    fogDensity: number;
  };
  getLivingCityStats?: () => Record<string, unknown>;
  /** Sumer-steampunk style, cross-style stacker, road appearance & L1..L10 progression explorer QA hooks. */
  setArchitecturalStyle?: (style: ArchitecturalStyleId) => void;
  setCrossStyleStack?: (stack: CrossStyleStack | null) => void;
  setRoadAppearance?: (road: RoadAppearanceId) => void;
  setLevelPreviewOverride?: (level: number | null) => void;
}

declare global {
  interface Window {
    __ERIDU_PROTO__?: ObservatoryDebugApi;
  }
}
