/**
 * Project ERiDU — Studio Coastal Camera Shot & Storyboard Library (v12.3.0)
 *
 * Fourteen director-grade coastal & human-scale camera shot presets anchored strictly to
 * `coastalPlan(N)` semantics (Sprint 7 Blueprint §4.2, §4.5, §5; Owner Dawn
 * Override #423):
 *   - Zero literal world coordinates inside presets (every target resolves via
 *     semantic WorldPlan anchors, `seat:<id>`, or `monument:<kind>`).
 *   - Distances scale cleanly with the coastal radius law
 *     `R(N, rho) = 140 + 50*sqrt(N) + max(0, rho - 38)` across N = 1..140.
 *   - Canonical Dawn atmosphere IDs only (`dawn_rise`, `mediterranean_noon`,
 *     `golden_harbor`, `nordic_crisp`, `synthwave_dawn`).
 *   - 1-click export to strictly validated `EriduStoryboardV1` JSON ready for
 *     offline 1080p / 4K rendering via `eridu-cinema-render`.
 */

import {
  ATMOSPHERE_IDS,
  atmospherePalette,
  type AtmosphereId,
} from "../../living-city";
import {
  computeCameraPoseFromEvaluated,
  STORYBOARD_SCHEMA_VERSION,
  validateStoryboard,
  type EriduStoryboardV1,
  type StoryboardCameraSpec,
  type StoryboardCameraTarget,
  type StoryboardCurtainSpec,
  type StoryboardEasing,
  type StoryboardShot,
  type StoryboardTitleCard,
} from "../../storyboard";
import type { AtmospherePreset as LegacyStoryboardAtmosphere, InfoView } from "../../types";
import { coastalPlan, type WorldPlan } from "../../world-plan";

export type CoastalShotCategory = "waterfront" | "civic" | "telemetry" | "act2";
export type CoastalShotFilterCategory = "all" | CoastalShotCategory;

export type FramingGuideKind =
  | "horizon_low"
  | "rule_of_thirds"
  | "leading_canal"
  | "golden_ascent"
  | "shipping_lanes"
  | "bridge_crossing"
  | "district_macro"
  | "forum_symmetry"
  | "policy_lattice"
  | "curtain_split"
  | "dawn_orbit"
  | "archipelago_wide"
  | "street_avenue"
  | "forum_eye_level";

export interface CoastalShotFramingSpec {
  guide: FramingGuideKind;
  /** Normalized vertical horizon placement inside the 16:9 viewfinder (0 = top, 1 = bottom). */
  horizonY01: number;
  /** Primary focal anchor inside the viewfinder (normalized [x, y] in 0..1). */
  focalPoint: readonly [number, number];
  /** True azimuth/elevation sun disc cue inside the viewfinder (normalized [x, y] in 0..1). */
  sunPoint: readonly [number, number];
  /** Camera travel / sightline vector [x1, y1, x2, y2] in normalized 0..1 space. */
  sightline: readonly [number, number, number, number];
  /** Framing ratio stamp displayed on the viewfinder margin. */
  aspectLabel: string;
  /** Optional vertical curtain split position (0..1) for split-view shots. */
  curtainSplit01?: number;
}

export interface CoastalShotPreset {
  readonly id: string;
  readonly index: number;
  readonly title: string;
  readonly subtitle: string;
  readonly category: CoastalShotCategory;
  readonly act: 1 | 2;
  /** Standing factual record-scope notice for Act II shots (Blueprint §0, §2.2). */
  readonly act2Notice?: string;
  /** Semantic camera target (never a literal [x,y,z] coordinate tuple). */
  readonly anchor: StoryboardCameraTarget;
  /** Matching `coastalPlan(N).anchors` key for deterministic 3D pose preview. */
  readonly worldPlanAnchor: keyof WorldPlan["anchors"];
  /** Target elevation above sea datum (meters) for camera aim point. */
  readonly targetElevationY: number;
  /** Canonical Sprint 7 Dawn atmosphere preset ID. */
  readonly atmosphere: AtmosphereId;
  /** Sentence-case Dawn atmosphere display label. */
  readonly atmosphereLabel: string;
  /** Primary Observatory lens mode. */
  readonly view: InfoView;
  /** Sentence-case lens display label. */
  readonly lensLabel: string;
  /** Recommended UI surface polarity for title cards & HUD parity. */
  readonly theme: "light" | "dark";
  /** Storyboard camera motion kind. */
  readonly cameraKind: "orbit" | "follow";
  /** Distance scaling law relative to `coastalPlan(N).R` (or fixed human-scale meters for `eye_level`). */
  readonly distanceMode: "plan_r" | "macro_law" | "eye_level";
  /** Start and end camera distance expressed as multiples of `plan.R`. */
  readonly distanceFactorR: readonly [number, number];
  /** Optional fixed human-scale distance range in meters used when `distanceMode === "eye_level"`. */
  readonly eyeLevelDistanceM?: readonly [number, number];
  /** Start and end camera yaw in degrees (0° = south looking north; -90° = west looking east). */
  readonly yawDeg: readonly [number, number];
  /** Start and end camera pitch in degrees (clamped safely inside [5°, 82°]). */
  readonly pitchDeg: readonly [number, number];
  /** Start and end vertical field of view in degrees. */
  readonly fovDeg: readonly [number, number];
  /** Camera interpolation easing curve. */
  readonly ease: StoryboardEasing;
  /** Optional continuous angular orbit rate in deg/sec. */
  readonly orbitDegPerSec?: number;
  /** Shot duration in seconds for Studio preview and Storyboard v1 export. */
  readonly durationSec: number;
  /** Single day or smooth day range spanned by the shot. */
  readonly day: number | { readonly from: number; readonly to: number; readonly ease?: StoryboardEasing };
  /** Enable cinematic lens depth and subtle anamorphic polish. */
  readonly cinematicLens: boolean;
  /** Optional Act I cutoff ceremony mode. */
  readonly ceremony?: "none" | "last_thought";
  /** Optional split-screen curtain sweep specification. */
  readonly curtain?: StoryboardCurtainSpec;
  /** Optional seat ID spotlighted on the Agent Stage. */
  readonly stageFocusSeat?: string;
  /** Miniature SVG viewfinder framing metadata. */
  readonly framing: CoastalShotFramingSpec;
}

export interface CoastalCameraPose {
  pos: [number, number, number];
  target: [number, number, number];
  fovDeg: number;
}

export interface ResolvedCoastalShotCamera {
  shotId: string;
  nSeats: number;
  planR: number;
  maxDistLimit: number;
  anchor: StoryboardCameraTarget;
  worldPlanAnchor: keyof WorldPlan["anchors"];
  targetPos: [number, number, number];
  startPose: CoastalCameraPose;
  endPose: CoastalCameraPose;
  distanceRange: [number, number];
  yawDeg: [number, number];
  pitchDeg: [number, number];
  fovDeg: [number, number];
  atmosphere: AtmosphereId;
  view: InfoView;
  theme: "light" | "dark";
  ease: StoryboardEasing;
  curtain?: StoryboardCurtainSpec;
  ceremony?: "none" | "last_thought";
}

export interface DawnAtmosphereMeta {
  id: AtmosphereId;
  label: string;
  zenithHex: string;
  horizonHex: string;
  discTopHex: string;
  discBottomHex: string;
  elevationDeg: number;
  azimuthDeg: number;
}

export interface CoastalShotResolveOptions {
  plan?: WorldPlan;
  nSeats?: number;
  maxBuiltRadius?: number;
  seed?: number;
  seatOverride?: string;
}

export interface CoastalStoryboardExportOptions extends CoastalShotResolveOptions {
  runId?: string;
  fps?: number;
  preset?: "1080p" | "4k";
  includeTitleCard?: boolean;
  title?: string;
  dayOverride?: number;
}

export const ACT2_RECORD_SCOPE_NOTICE =
  "City shown as built on Day 100. After that, only the score is recorded.";

/** Maximum distance accepted unclamped by `cinema-api.ts` spherical camera solver. */
const CINEMA_SAFE_MAX_DIST = 1180;
const CINEMA_SAFE_MIN_DIST = 24;

function toHex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Compatibility boundary matching `scene.ts` (`viewerSky`): `storyboard.ts`
 * `validateStoryboard` explicitly accepts all 5 canonical Sprint 7 Dawn IDs,
 * while legacy `types.ts` still narrows the static union.
 */
function toStoryboardAtmosphere(id: AtmosphereId): LegacyStoryboardAtmosphere {
  return id as unknown as LegacyStoryboardAtmosphere;
}

const DAWN_CANONICAL_LABELS: Readonly<Record<AtmosphereId, string>> = {
  dawn_rise: "Dawn Rise",
  mediterranean_noon: "Mediterranean Noon",
  golden_harbor: "Golden Harbor",
  nordic_crisp: "Nordic Crisp",
  synthwave_dawn: "Synthwave Dawn",
};

export const DAWN_ATMOSPHERE_META: Readonly<Record<AtmosphereId, DawnAtmosphereMeta>> =
  Object.fromEntries(
    ATMOSPHERE_IDS.map((id) => {
      const p = atmospherePalette(id);
      return [
        id,
        {
          id,
          label: DAWN_CANONICAL_LABELS[id],
          zenithHex: toHex(p.zenith),
          horizonHex: toHex(p.horizon),
          discTopHex: toHex(p.discTop),
          discBottomHex: toHex(p.discBottom),
          elevationDeg: p.elevation,
          azimuthDeg: p.azimuth,
        },
      ];
    }),
  ) as Record<AtmosphereId, DawnAtmosphereMeta>;

export const COASTAL_SHOT_CATEGORIES: readonly {
  readonly id: CoastalShotFilterCategory;
  readonly label: string;
}[] = [
  { id: "all", label: "All shots" },
  { id: "waterfront", label: "Waterfront" },
  { id: "civic", label: "Civic" },
  { id: "telemetry", label: "Telemetry" },
  { id: "act2", label: "Act II" },
] as const;

/**
 * Fourteen director-grade coastal & human-scale camera presets anchored strictly to `coastalPlan(N)`.
 */
export const COASTAL_SHOT_LIBRARY: readonly CoastalShotPreset[] = [
  {
    id: "dawn-cape-lighthouse",
    index: 1,
    title: "Dawn Over Cape Lighthouse",
    subtitle: "Low offshore glide framing the south-east headland beacon against the rising 7° eastern sun.",
    category: "waterfront",
    act: 1,
    anchor: "lighthouse",
    worldPlanAnchor: "lighthouse",
    targetElevationY: 18,
    atmosphere: "dawn_rise",
    atmosphereLabel: "Dawn Rise",
    view: "city",
    lensLabel: "City",
    theme: "dark",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.36, 0.25],
    yawDeg: [-102, -78],
    pitchDeg: [8, 13],
    fovDeg: [38, 42],
    ease: "easeInOutCubic",
    durationSec: 12,
    day: { from: 1, to: 14, ease: "easeInOutCubic" },
    cinematicLens: true,
    framing: {
      guide: "horizon_low",
      horizonY01: 0.64,
      focalPoint: [0.68, 0.48],
      sunPoint: [0.28, 0.56],
      sightline: [0.18, 0.72, 0.64, 0.50],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "seafront-promenade-sweep",
    index: 2,
    title: "Seafront Promenade Sweep",
    subtitle: "Lateral tracking sweep along the limestone seawall, quay lamps, and harbor piers.",
    category: "waterfront",
    act: 1,
    anchor: "seafront",
    worldPlanAnchor: "seafront",
    targetElevationY: 6,
    atmosphere: "golden_harbor",
    atmosphereLabel: "Golden Harbor",
    view: "city",
    lensLabel: "City",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.58, 0.44],
    yawDeg: [28, -14],
    pitchDeg: [13, 16],
    fovDeg: [46, 42],
    ease: "smootherstep",
    durationSec: 14,
    day: { from: 25, to: 60, ease: "linear" },
    cinematicLens: true,
    framing: {
      guide: "rule_of_thirds",
      horizonY01: 0.54,
      focalPoint: [0.34, 0.54],
      sunPoint: [0.76, 0.34],
      sightline: [0.82, 0.68, 0.22, 0.58],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "grand-canal-basin-reveal",
    index: 3,
    title: "Grand Canal Basin Reveal",
    subtitle: "Northbound crane reveal following the canal corridor into its square turning basin.",
    category: "waterfront",
    act: 1,
    anchor: "canalHead",
    worldPlanAnchor: "canalHead",
    targetElevationY: 5,
    atmosphere: "mediterranean_noon",
    atmosphereLabel: "Mediterranean Noon",
    view: "city",
    lensLabel: "City",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.50, 0.34],
    yawDeg: [-10, 14],
    pitchDeg: [22, 34],
    fovDeg: [44, 40],
    ease: "easeInOutQuint",
    durationSec: 12,
    day: { from: 30, to: 55, ease: "easeInOutCubic" },
    cinematicLens: true,
    framing: {
      guide: "leading_canal",
      horizonY01: 0.34,
      focalPoint: [0.50, 0.44],
      sunPoint: [0.56, 0.14],
      sightline: [0.50, 0.86, 0.50, 0.40],
      aspectLabel: "16:9",
    },
  },
  {
    id: "citadel-terrace-ascent",
    index: 4,
    title: "Citadel Terrace Ascent",
    subtitle: "Rising architectural orbit around the Sovereign Citadel forum as stone tiers ascend.",
    category: "civic",
    act: 1,
    anchor: "citadel",
    worldPlanAnchor: "citadel",
    targetElevationY: 12,
    atmosphere: "golden_harbor",
    atmosphereLabel: "Golden Harbor",
    view: "city",
    lensLabel: "City",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.38, 0.25],
    yawDeg: [22, 58],
    pitchDeg: [16, 36],
    fovDeg: [42, 36],
    ease: "easeOutCubic",
    durationSec: 11,
    day: { from: 24, to: 33, ease: "easeOutCubic" },
    cinematicLens: true,
    framing: {
      guide: "golden_ascent",
      horizonY01: 0.62,
      focalPoint: [0.50, 0.42],
      sunPoint: [0.78, 0.36],
      sightline: [0.28, 0.74, 0.56, 0.36],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "harbor-shipping-lanes",
    index: 5,
    title: "Harbor Shipping Lanes",
    subtitle: "East mole vantage tracking offshore sea traders, twin breakwaters, and coastal trade corridors.",
    category: "waterfront",
    act: 1,
    anchor: "harborMouth",
    worldPlanAnchor: "harborMouth",
    targetElevationY: 5,
    atmosphere: "golden_harbor",
    atmosphereLabel: "Golden Harbor",
    view: "trade",
    lensLabel: "Trade",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.46, 0.56],
    yawDeg: [46, 18],
    pitchDeg: [24, 31],
    fovDeg: [46, 48],
    ease: "easeInOutCubic",
    durationSec: 13,
    day: { from: 44, to: 58, ease: "linear" },
    cinematicLens: true,
    framing: {
      guide: "shipping_lanes",
      horizonY01: 0.42,
      focalPoint: [0.42, 0.56],
      sunPoint: [0.80, 0.28],
      sightline: [0.78, 0.76, 0.38, 0.52],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "royal-bridge-signal-crossing",
    index: 6,
    title: "Royal Bridge Signal Crossing",
    subtitle: "Crisp instrument angle over the Royal Bridge tracing direct and market signal lanes across the canal.",
    category: "telemetry",
    act: 1,
    anchor: "royalBridge",
    worldPlanAnchor: "royalBridge",
    targetElevationY: 6,
    atmosphere: "nordic_crisp",
    atmosphereLabel: "Nordic Crisp",
    view: "signals",
    lensLabel: "Signals",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.28, 0.22],
    yawDeg: [32, 56],
    pitchDeg: [28, 24],
    fovDeg: [38, 35],
    ease: "easeInOutCubic",
    durationSec: 10,
    day: 45,
    cinematicLens: false,
    framing: {
      guide: "bridge_crossing",
      horizonY01: 0.36,
      focalPoint: [0.50, 0.52],
      sunPoint: [0.64, 0.22],
      sightline: [0.22, 0.56, 0.78, 0.48],
      aspectLabel: "16:9",
    },
  },
  {
    id: "agent-district-macro",
    index: 7,
    title: "Agent District Macro",
    subtitle: "Tight telephoto follow framing a single citizen parcel, artisan workshops, and live house crest.",
    category: "telemetry",
    act: 1,
    anchor: "seat:Agent-14",
    worldPlanAnchor: "citadel",
    targetElevationY: 6,
    atmosphere: "nordic_crisp",
    atmosphereLabel: "Nordic Crisp",
    view: "agents",
    lensLabel: "Agents",
    theme: "light",
    cameraKind: "follow",
    distanceMode: "plan_r",
    distanceFactorR: [0.24, 0.17],
    yawDeg: [-24, 18],
    pitchDeg: [28, 20],
    fovDeg: [34, 30],
    ease: "easeOutCubic",
    durationSec: 10,
    day: 43,
    cinematicLens: true,
    stageFocusSeat: "Agent-14",
    framing: {
      guide: "district_macro",
      horizonY01: 0.28,
      focalPoint: [0.50, 0.54],
      sunPoint: [0.66, 0.18],
      sightline: [0.34, 0.66, 0.50, 0.54],
      aspectLabel: "16:9",
    },
  },
  {
    id: "monument-forum-push",
    index: 8,
    title: "Monument Forum Push-In",
    subtitle: "Symmetrical dolly push toward a collaborative civic monument flanked by radial boulevards.",
    category: "civic",
    act: 1,
    anchor: "monument:town_hall",
    worldPlanAnchor: "citadel",
    targetElevationY: 10,
    atmosphere: "mediterranean_noon",
    atmosphereLabel: "Mediterranean Noon",
    view: "agents",
    lensLabel: "Agents",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.32, 0.20],
    yawDeg: [-16, 12],
    pitchDeg: [24, 18],
    fovDeg: [40, 32],
    ease: "easeInOutQuint",
    durationSec: 11,
    day: { from: 33, to: 43, ease: "easeInOutCubic" },
    cinematicLens: true,
    framing: {
      guide: "forum_symmetry",
      horizonY01: 0.48,
      focalPoint: [0.50, 0.48],
      sunPoint: [0.52, 0.14],
      sightline: [0.50, 0.80, 0.50, 0.48],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "policy-web-dawn-lattice",
    index: 9,
    title: "Policy Web Dawn Lattice",
    subtitle: "Elevated pre-sunrise oblique tilt illuminating autonomous policy circuits over lit neighborhoods.",
    category: "telemetry",
    act: 1,
    anchor: "offshore",
    worldPlanAnchor: "overview",
    targetElevationY: 8,
    atmosphere: "synthwave_dawn",
    atmosphereLabel: "Synthwave Dawn",
    view: "policies",
    lensLabel: "Policies",
    theme: "dark",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [1.18, 1.02],
    yawDeg: [14, -22],
    pitchDeg: [46, 52],
    fovDeg: [44, 42],
    ease: "smootherstep",
    durationSec: 14,
    day: { from: 50, to: 96, ease: "linear" },
    cinematicLens: false,
    framing: {
      guide: "policy_lattice",
      horizonY01: 0.26,
      focalPoint: [0.50, 0.58],
      sunPoint: [0.70, 0.24],
      sightline: [0.72, 0.72, 0.30, 0.56],
      aspectLabel: "16:9",
    },
  },
  {
    id: "last-thought-curtain-sweep",
    index: 10,
    title: "Last Thought Curtain Sweep",
    subtitle: "Day 100 lateral split-curtain sweep parting the lit metropolis from the quiet Awake lens.",
    category: "civic",
    act: 1,
    anchor: "citadel",
    worldPlanAnchor: "citadel",
    targetElevationY: 12,
    atmosphere: "synthwave_dawn",
    atmosphereLabel: "Synthwave Dawn",
    view: "city",
    lensLabel: "City / Awake",
    theme: "dark",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [0.68, 0.56],
    yawDeg: [-28, 20],
    pitchDeg: [26, 22],
    fovDeg: [44, 40],
    ease: "easeInOutCubic",
    durationSec: 13,
    day: 100,
    cinematicLens: true,
    ceremony: "last_thought",
    curtain: {
      enabled: true,
      x: [0.15, 0.85],
      leftView: "city",
      rightView: "awake",
      ease: "easeInOutCubic",
      hairline: true,
    },
    framing: {
      guide: "curtain_split",
      horizonY01: 0.46,
      focalPoint: [0.50, 0.48],
      sunPoint: [0.72, 0.42],
      sightline: [0.22, 0.50, 0.78, 0.50],
      aspectLabel: "2.39:1",
      curtainSplit01: 0.52,
    },
  },
  {
    id: "act2-clockwork-dawn-orbit",
    index: 11,
    title: "Act II Clockwork Dawn Orbit",
    subtitle: "High, slow offshore orbit turning east into first light as autonomous Act II scores compound.",
    category: "act2",
    act: 2,
    act2Notice: ACT2_RECORD_SCOPE_NOTICE,
    anchor: "offshore",
    worldPlanAnchor: "offshore",
    targetElevationY: 14,
    atmosphere: "dawn_rise",
    atmosphereLabel: "Dawn Rise",
    view: "score",
    lensLabel: "Score",
    theme: "dark",
    cameraKind: "orbit",
    distanceMode: "plan_r",
    distanceFactorR: [1.56, 1.40],
    yawDeg: [-68, -108],
    pitchDeg: [38, 22],
    fovDeg: [48, 44],
    ease: "smootherstep",
    orbitDegPerSec: -2.4,
    durationSec: 16,
    day: { from: 100, to: 400, ease: "linear" },
    cinematicLens: true,
    framing: {
      guide: "dawn_orbit",
      horizonY01: 0.52,
      focalPoint: [0.46, 0.54],
      sunPoint: [0.24, 0.45],
      sightline: [0.78, 0.40, 0.24, 0.52],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "wide-coastal-archipelago",
    index: 12,
    title: "Wide Coastal Archipelago",
    subtitle: "Full coastal macro framing the limestone plain, harbor cape, farmland apron, and far ridge.",
    category: "waterfront",
    act: 1,
    anchor: "world",
    worldPlanAnchor: "macro",
    targetElevationY: 8,
    atmosphere: "nordic_crisp",
    atmosphereLabel: "Nordic Crisp",
    view: "city",
    lensLabel: "City",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "macro_law",
    distanceFactorR: [2.3, 2.55],
    yawDeg: [24, 48],
    pitchDeg: [30, 34],
    fovDeg: [36, 40],
    ease: "linear",
    durationSec: 14,
    day: 100,
    cinematicLens: true,
    framing: {
      guide: "archipelago_wide",
      horizonY01: 0.32,
      focalPoint: [0.50, 0.56],
      sunPoint: [0.68, 0.20],
      sightline: [0.24, 0.70, 0.76, 0.62],
      aspectLabel: "16:9",
    },
  },
  {
    id: "street_promenade",
    index: 13,
    title: "Street Promenade",
    subtitle: "Low-altitude eye-level street view looking along the travertine avenue and market colonnade toward the civic skyline.",
    category: "civic",
    act: 1,
    anchor: "seafront",
    worldPlanAnchor: "seafront",
    targetElevationY: 2.2,
    atmosphere: "golden_harbor",
    atmosphereLabel: "Golden Harbor",
    view: "city",
    lensLabel: "City",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "eye_level",
    distanceFactorR: [0.09, 0.07],
    eyeLevelDistanceM: [32, 24],
    yawDeg: [-32, -22],
    pitchDeg: [5, 6],
    fovDeg: [52, 48],
    ease: "easeInOutCubic",
    durationSec: 11,
    day: { from: 40, to: 65, ease: "linear" },
    cinematicLens: true,
    framing: {
      guide: "street_avenue",
      horizonY01: 0.58,
      focalPoint: [0.50, 0.54],
      sunPoint: [0.76, 0.36],
      sightline: [0.50, 0.90, 0.50, 0.54],
      aspectLabel: "2.39:1",
    },
  },
  {
    id: "forum_plaza",
    index: 14,
    title: "Forum Plaza",
    subtitle: "Low-altitude eye-level civic square framing the Roman forum plaza, flanking porticos, and Capitolium podium steps.",
    category: "civic",
    act: 1,
    anchor: "citadel",
    worldPlanAnchor: "citadel",
    targetElevationY: 3.0,
    atmosphere: "mediterranean_noon",
    atmosphereLabel: "Mediterranean Noon",
    view: "city",
    lensLabel: "City",
    theme: "light",
    cameraKind: "orbit",
    distanceMode: "eye_level",
    distanceFactorR: [0.10, 0.07],
    eyeLevelDistanceM: [36, 26],
    yawDeg: [-14, 14],
    pitchDeg: [6, 5],
    fovDeg: [54, 46],
    ease: "smootherstep",
    durationSec: 12,
    day: 75,
    cinematicLens: true,
    framing: {
      guide: "forum_eye_level",
      horizonY01: 0.60,
      focalPoint: [0.50, 0.46],
      sunPoint: [0.62, 0.16],
      sightline: [0.36, 0.84, 0.64, 0.52],
      aspectLabel: "2.39:1",
    },
  },
] as const;

export function getCoastalShotById(id: string): CoastalShotPreset | undefined {
  return COASTAL_SHOT_LIBRARY.find((s) => s.id === id);
}

export function filterCoastalShots(
  category: CoastalShotFilterCategory = "all",
  atmosphere: "all" | AtmosphereId = "all",
): readonly CoastalShotPreset[] {
  return COASTAL_SHOT_LIBRARY.filter((shot) => {
    if (category !== "all" && shot.category !== category) return false;
    if (atmosphere !== "all" && shot.atmosphere !== atmosphere) return false;
    return true;
  });
}

function resolveSeatAnchor(anchor: StoryboardCameraTarget, seatOverride?: string): StoryboardCameraTarget {
  const trimmed = seatOverride?.trim();
  if (!trimmed) return anchor;
  if (typeof anchor === "string" && anchor.startsWith("seat:")) {
    return `seat:${trimmed}`;
  }
  return anchor;
}

/**
 * Resolve a coastal shot preset against `coastalPlan(N)` into concrete start/end
 * camera poses, scaled distance bounds, and target anchor coordinates.
 */
export function resolveCoastalShotCamera(
  preset: CoastalShotPreset,
  opts: CoastalShotResolveOptions = {},
): ResolvedCoastalShotCamera {
  const nSeats = Math.max(1, Math.round(opts.nSeats ?? opts.plan?.nSeats ?? 20));
  const maxBuiltRadius = opts.maxBuiltRadius ?? 38;
  const seed = opts.seed ?? 1337;
  const plan = opts.plan ?? coastalPlan(nSeats, maxBuiltRadius, seed);

  // Blueprint §4.2 camera scaling law: MAX_DIST = max(1320, 3.4*R)
  const maxDistLimit = Math.max(1320, 3.4 * plan.R);
  const safeCeiling = Math.min(CINEMA_SAFE_MAX_DIST, maxDistLimit);

  let d0: number;
  let d1: number;
  if (preset.distanceMode === "macro_law") {
    // Blueprint §4.2 macro distance law: clamp(2.3 * R, 458, 2.6 * R)
    const macroBase = clamp(2.3 * plan.R, 458, 2.6 * plan.R);
    const macroEnd = clamp(preset.distanceFactorR[1] * plan.R, 458, 2.6 * plan.R);
    d0 = round2(clamp(macroBase, CINEMA_SAFE_MIN_DIST, safeCeiling));
    d1 = round2(clamp(macroEnd, CINEMA_SAFE_MIN_DIST, safeCeiling));
  } else if (preset.distanceMode === "eye_level") {
    // Human-scale eye-level presets stay at realistic pedestrian/terrace distance regardless of N
    const [m0, m1] = preset.eyeLevelDistanceM ?? [32, 24];
    d0 = round2(clamp(m0, CINEMA_SAFE_MIN_DIST, safeCeiling));
    d1 = round2(clamp(m1, CINEMA_SAFE_MIN_DIST, safeCeiling));
  } else {
    d0 = round2(clamp(preset.distanceFactorR[0] * plan.R, CINEMA_SAFE_MIN_DIST, safeCeiling));
    d1 = round2(clamp(preset.distanceFactorR[1] * plan.R, CINEMA_SAFE_MIN_DIST, safeCeiling));
  }

  const pt = plan.anchors[preset.worldPlanAnchor];
  const targetPos: [number, number, number] = [
    round2(pt.x),
    round2(preset.targetElevationY),
    round2(pt.z),
  ];

  const resolvedAnchor = resolveSeatAnchor(preset.anchor, opts.seatOverride);
  const startPose = computeCameraPoseFromEvaluated(
    {
      kind: preset.cameraKind,
      target: resolvedAnchor,
      distance: d0,
      yawDeg: preset.yawDeg[0],
      pitchDeg: preset.pitchDeg[0],
      fovDeg: preset.fovDeg[0],
      orbitDegPerSec: preset.orbitDegPerSec ?? 0,
    },
    targetPos,
  );
  const endPose = computeCameraPoseFromEvaluated(
    {
      kind: preset.cameraKind,
      target: resolvedAnchor,
      distance: d1,
      yawDeg: preset.yawDeg[1],
      pitchDeg: preset.pitchDeg[1],
      fovDeg: preset.fovDeg[1],
      orbitDegPerSec: preset.orbitDegPerSec ?? 0,
    },
    targetPos,
  );

  const clampPoseY = (pose: CoastalCameraPose): CoastalCameraPose => ({
    pos: [round2(pose.pos[0]), round2(Math.max(3.5, pose.pos[1])), round2(pose.pos[2])],
    target: [round2(pose.target[0]), round2(pose.target[1]), round2(pose.target[2])],
    fovDeg: round2(pose.fovDeg),
  });

  return {
    shotId: preset.id,
    nSeats: plan.nSeats,
    planR: round2(plan.R),
    maxDistLimit: round2(maxDistLimit),
    anchor: resolvedAnchor,
    worldPlanAnchor: preset.worldPlanAnchor,
    targetPos,
    startPose: clampPoseY(startPose),
    endPose: clampPoseY(endPose),
    distanceRange: [d0, d1],
    yawDeg: [preset.yawDeg[0], preset.yawDeg[1]],
    pitchDeg: [preset.pitchDeg[0], preset.pitchDeg[1]],
    fovDeg: [preset.fovDeg[0], preset.fovDeg[1]],
    atmosphere: preset.atmosphere,
    view: preset.view,
    theme: preset.theme,
    ease: preset.ease,
    ...(preset.curtain ? { curtain: preset.curtain } : {}),
    ...(preset.ceremony ? { ceremony: preset.ceremony } : {}),
  };
}

/**
 * Compile one `CoastalShotPreset` into a schema-pure `StoryboardShot` anchored
 * semantically to `coastalPlan(N)`.
 */
export function buildShotStoryboardSpec(
  preset: CoastalShotPreset,
  opts: CoastalStoryboardExportOptions = {},
): StoryboardShot {
  const resolved = resolveCoastalShotCamera(preset, opts);
  const seatName =
    opts.seatOverride?.trim() ||
    preset.stageFocusSeat ||
    (typeof resolved.anchor === "string" && resolved.anchor.startsWith("seat:")
      ? resolved.anchor.slice(5)
      : undefined);

  const camera: StoryboardCameraSpec = {
    kind: preset.cameraKind,
    target: resolved.anchor,
    distance: [resolved.distanceRange[0], resolved.distanceRange[1]],
    yawDeg: [preset.yawDeg[0], preset.yawDeg[1]],
    pitchDeg: [preset.pitchDeg[0], preset.pitchDeg[1]],
    fovDeg: [preset.fovDeg[0], preset.fovDeg[1]],
    ease: preset.ease,
    ...(preset.cameraKind === "follow" && seatName ? { seat: seatName } : {}),
    ...(preset.orbitDegPerSec !== undefined ? { orbitDegPerSec: preset.orbitDegPerSec } : {}),
  };

  const daySpec: StoryboardShot["day"] =
    typeof opts.dayOverride === "number" && Number.isFinite(opts.dayOverride) && opts.dayOverride >= 0
      ? Math.round(opts.dayOverride)
      : typeof preset.day === "number"
        ? preset.day
        : {
            from: preset.day.from,
            to: preset.day.to,
            ...(preset.day.ease ? { ease: preset.day.ease } : {}),
          };

  const shot: StoryboardShot = {
    id: preset.id,
    kind: "scene",
    durationSec: preset.durationSec,
    label: preset.title,
    day: daySpec,
    camera,
    view: preset.view,
    atmosphere: toStoryboardAtmosphere(preset.atmosphere),
    theme: preset.theme,
    cinematicLens: preset.cinematicLens,
    hideHud: true,
    ...(preset.ceremony ? { ceremony: preset.ceremony } : {}),
    ...(preset.curtain
      ? {
          curtain: {
            enabled: preset.curtain.enabled,
            x: Array.isArray(preset.curtain.x)
              ? [preset.curtain.x[0], preset.curtain.x[1]]
              : preset.curtain.x,
            ...(preset.curtain.leftView ? { leftView: preset.curtain.leftView } : {}),
            ...(preset.curtain.rightView ? { rightView: preset.curtain.rightView } : {}),
            ...(preset.curtain.ease ? { ease: preset.curtain.ease } : {}),
            ...(preset.curtain.hairline !== undefined ? { hairline: preset.curtain.hairline } : {}),
          },
        }
      : {}),
    ...(seatName && preset.stageFocusSeat ? { stageFocusSeat: seatName } : {}),
  };

  return shot;
}

function buildTitleCardForShot(
  preset: CoastalShotPreset,
  startSec: number,
  runId: string,
): StoryboardTitleCard {
  const endSec = round2(startSec + Math.min(preset.durationSec - 0.6, 5.2));
  return {
    id: `card-${preset.id}`,
    startSec: round2(startSec + 0.4),
    endSec: Math.max(round2(startSec + 1.2), endSec),
    kicker: `${runId} · ${preset.atmosphereLabel}`,
    heading: preset.title,
    subheading: preset.act2Notice ?? preset.subtitle,
    position: "lower_third",
    style: preset.ceremony === "last_thought" ? "ceremony" : "editorial",
    fadeSec: 0.55,
  };
}

/**
 * 1-click export of any coastal shot preset to a strictly validated
 * `EriduStoryboardV1` JSON document ready for `eridu-cinema-render`.
 */
export function exportCoastalShotStoryboard(
  presetOrId: CoastalShotPreset | string,
  opts: CoastalStoryboardExportOptions = {},
): EriduStoryboardV1 {
  const preset = typeof presetOrId === "string" ? getCoastalShotById(presetOrId) : presetOrId;
  if (!preset) {
    throw new Error(`Unknown coastal shot preset: "${String(presetOrId)}".`);
  }

  const runId = opts.runId?.trim() || "astra-castle-n20-02";
  const renderPreset = opts.preset === "1080p" ? "1080p" : "4k";
  const width = renderPreset === "1080p" ? 1920 : 3840;
  const height = renderPreset === "1080p" ? 1080 : 2160;
  const fps = typeof opts.fps === "number" && Number.isFinite(opts.fps) && opts.fps > 0
    ? Math.round(opts.fps)
    : 30;
  const shot = buildShotStoryboardSpec(preset, opts);

  const subtitle = preset.act2Notice
    ? `${preset.subtitle} ${preset.act2Notice}`
    : preset.subtitle;

  const sb: EriduStoryboardV1 = {
    version: STORYBOARD_SCHEMA_VERSION,
    title: opts.title?.trim() || `Project ERiDU · ${preset.title}`,
    subtitle,
    runId,
    fps,
    width,
    height,
    renderTier: "cinema_4k",
    theme: preset.theme,
    atmosphere: toStoryboardAtmosphere(preset.atmosphere),
    hideHud: true,
    watermark: false,
    shots: [shot],
    ...(opts.includeTitleCard !== false
      ? { titleCards: [buildTitleCardForShot(preset, 0, runId)] }
      : {}),
  };

  const check = validateStoryboard(sb);
  if (!check.ok) {
    throw new Error(`Exported coastal storyboard failed validation: ${check.errors.join("; ")}`);
  }
  return check.storyboard;
}

/**
 * Export an ordered selection of coastal shots (defaults to all library shots) as a
 * single multi-shot `EriduStoryboardV1` director reel ready for 4K rendering.
 */
export function exportCoastalReelStoryboard(
  presetIds?: readonly string[],
  opts: CoastalStoryboardExportOptions = {},
): EriduStoryboardV1 {
  const chosen: CoastalShotPreset[] =
    presetIds && presetIds.length > 0
      ? presetIds.map((id) => {
          const found = getCoastalShotById(id);
          if (!found) throw new Error(`Unknown coastal shot preset in reel: "${id}".`);
          return found;
        })
      : [...COASTAL_SHOT_LIBRARY];

  const runId = opts.runId?.trim() || "astra-castle-n20-02";
  const renderPreset = opts.preset === "1080p" ? "1080p" : "4k";
  const width = renderPreset === "1080p" ? 1920 : 3840;
  const height = renderPreset === "1080p" ? 1080 : 2160;
  const fps = typeof opts.fps === "number" && Number.isFinite(opts.fps) && opts.fps > 0
    ? Math.round(opts.fps)
    : 30;

  const shots: StoryboardShot[] = [];
  const titleCards: StoryboardTitleCard[] = [];
  let cursorSec = 0;

  for (const preset of chosen) {
    const shot = buildShotStoryboardSpec(preset, opts);
    shots.push(shot);
    if (opts.includeTitleCard !== false) {
      titleCards.push(buildTitleCardForShot(preset, cursorSec, runId));
    }
    cursorSec += shot.durationSec;
  }

  const first = chosen[0]!;
  const hasAct2 = chosen.some((s) => s.act === 2);
  const sb: EriduStoryboardV1 = {
    version: STORYBOARD_SCHEMA_VERSION,
    title: opts.title?.trim() || `Project ERiDU · Coastal Director Reel (${chosen.length} shots)`,
    subtitle: hasAct2
      ? `Coastal camera reel anchored to coastalPlan(N). ${ACT2_RECORD_SCOPE_NOTICE}`
      : "Coastal camera reel anchored to coastalPlan(N).",
    runId,
    fps,
    width,
    height,
    renderTier: "cinema_4k",
    theme: first.theme,
    atmosphere: toStoryboardAtmosphere(first.atmosphere),
    hideHud: true,
    watermark: false,
    shots,
    ...(opts.includeTitleCard !== false ? { titleCards } : {}),
  };

  const check = validateStoryboard(sb);
  if (!check.ok) {
    throw new Error(`Exported coastal reel failed validation: ${check.errors.join("; ")}`);
  }
  return check.storyboard;
}

export function formatCoastalShotFilename(preset: CoastalShotPreset, runId = "astra-castle-n20-02"): string {
  const safeRun = runId.trim().replace(/[^a-zA-Z0-9._-]+/g, "-") || "eridu";
  return `${safeRun}-${preset.id}.storyboard.json`;
}

export function serializeCoastalStoryboardJson(sb: EriduStoryboardV1): string {
  return `${JSON.stringify(sb, null, 2)}\n`;
}

export function buildCinemaRenderCommandForShot(
  preset: CoastalShotPreset,
  opts: { filename?: string; runId?: string; preset?: "1080p" | "4k"; fps?: number } = {},
): string {
  const file = opts.filename ?? formatCoastalShotFilename(preset, opts.runId);
  const res = opts.preset === "1080p" ? "1080p" : "4k";
  const fps = typeof opts.fps === "number" && Number.isFinite(opts.fps) && opts.fps > 0
    ? Math.round(opts.fps)
    : 30;
  return `node scripts/render-episode-4k.mjs ./${file} --preset ${res} --fps ${fps}`;
}

export function formatCoastalAnchorLabel(anchor: StoryboardCameraTarget): string {
  if (Array.isArray(anchor)) return "World pose";
  if (typeof anchor === "string") {
    if (anchor.startsWith("seat:")) return `Seat · ${anchor.slice(5)}`;
    if (anchor.startsWith("monument:")) {
      return `Monument · ${anchor.slice(9).replace(/_/g, " ")}`;
    }
    switch (anchor) {
      case "lighthouse": return "Cape lighthouse";
      case "seafront": return "Seafront quay";
      case "canalHead": return "Canal basin";
      case "citadel":
      case "castle": return "Citadel forum";
      case "harborMouth":
      case "harbor": return "Harbor mouth";
      case "royalBridge": return "Royal bridge";
      case "offshore": return "Offshore approach";
      case "world": return "Coastal macro";
      default: return anchor;
    }
  }
  if ("monument" in anchor) return `Monument · ${anchor.monument.replace(/_/g, " ")}`;
  return `Seat · ${anchor.seat}`;
}
