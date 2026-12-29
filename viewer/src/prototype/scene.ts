import { homeShot } from "./platform/home-shot";
import { getAgentColorIdentity } from "./agent-palette";
import { formatCitadelNameplate } from "./ui/monument-provenance";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { createScoreColumns, showsColumns, defaults } from "./score-columns";
import { actorCadence } from "./playback";
import { createAgentCharacters3D } from "./agent-characters-3d";
import { cityVisibility } from "./city-visibility";
import { createActorBatch } from "./actor-batch";
import { createCityArchitecture } from "./architecture";
import { createAssetRegistry, disposeAssetRegistry, getMaterializedAssetCount, type AssetRegistry } from "./assets";
import { buildCityRoadGraph, pickHexIdAt, seedOf, worldPlanFor, type CityRoadGraph } from "./grid";
import { coastalPlan, getActiveWorldPlan, setActiveWorldPlan, valleyPlan, type WorldPlan } from "./world-plan";
import { screenFromSearch, seatInFrame } from "./platform/screens";
import { BRAND_LOGO_VIEWBOX, FIRST_LIGHT_WASH_SEC } from "./brand-intro";
import type { DawnLutId } from "./lut/dawn-luts";
import { createHarborShipsSystem } from "./harbor-ships";
import { MONUMENT_SFX_ROLES, playClickSfx, playVoiceClip, resolveClickSfxRole } from "./audio/click-sfx";
import { createSpatialAmbientScheduler, type SpatialEmitterInput } from "./audio/spatial-ambient";
import { coastalAmbienceSfx, type CoastalAmbienceZone } from "./ambient-city-sfx";
import { resolveLivingDialogue, type PickedLivingEntity } from "./walker-dialogue";
import { WONDERS, type PlacedWonderInfo } from "./ui/achievements/milestones";
import { createRiverfront, harborTradeStageFromCount, settlementStage } from "./riverfront";
import { createDistrictStudy, deltaColor, signed, type Measure } from "./district-change";
import {
  atmospherePalette,
  createLivingCity,
  renderDistanceMultiplier,
  resolveAtmospherePreset,
  type AtmosphereId,
  type AtmospherePreset,
  type LivingCityStats,
} from "./living-city";
import { createLightingAndPost, createObservatoryMaterials, MUTED_ROOF_PALETTE } from "./materials";
import {
  createCityMotion,
  detectCivicCompletionEvents,
  type CivicCompletionEvent,
  type CivicCompletionKind,
  type OverlayArcPickInfo,
} from "./motion";
export { detectCivicCompletionEvents, type CivicCompletionEvent, type CivicCompletionKind };
import { createStageController, type StagePassSnapshot } from "./stage/stage-controller";
import { createDirectorStageFx, type DirectorStageFxSpec } from "./tutorial/director-stage-fx";
import { finishRunSwitch, getArrivalEvents, onArrivalComplete, onArrivalReveal } from "../arrival";
import { createGpuBudgetMonitor } from "./perf/gpu-budget-monitor";
import {
  DeferredShadowBakeController,
  getActiveBackgroundTask,
  getBootPerfMarks,
  markBootPhase,
  recordFirstDrawResourceCounts,
  recordFirstFramePrograms,
  recordPmremBakeMs,
  recordPostRevealFrameGap,
  recordProgramBreakdown,
  recordProgramsAtCompileEnd,
  recordRendersBeforeSetFrame,
  withBackgroundTask,
  type StageCoverageAuditReport,
} from "./perf/boot-critical";
import { awaitPrefetchDay } from "./run-adapter";
import {
  ARCHITECTURAL_STYLE_BY_ID,
  DEFAULT_ARCHITECTURAL_STYLE,
  DEFAULT_ROAD_APPEARANCE,
  MAX_BUILDING_LEVEL,
  type ArchitecturalStyleId,
  type CrossStyleStack,
  type CurtainPresentedCallback,
  type HudSafeInsets as SharedHudSafeInsets,
  type InfoView,
  type LensStats,
  type MachineEraVisualState,
  type ObservatoryState,
  type ObservatoryTelemetry,
  type OpenEriduTheme,
  type ProjectedLabel,
  type RenderDistancePreset,
  type ScoreScaleInfo,
  type StageFlowConfig,
  type StageMode,
  type StageState,
  type ResearchDayFrame,
  type RisingLotDebug,
  type RoadAppearanceId,
  type RunOption,
  type SelectedBuilding,
  type SpeechBubbleAnchor,
  type ZoomTier,
} from "./types";

/** Live Studio & Settings render snapshot (Render Distance + Atmosphere + Cinematic Lens + Living City). */
import { normalizeGraphics, type Graphics } from "./graphics";

export interface ObservatoryRenderSettings {
  graphics:Graphics;
  pixelRatio:number;
  shadowSize:number;
  renderDistance: RenderDistancePreset;
  renderDistanceMultiplier: number;
  atmospherePreset: AtmosphereId;
  cinematicLens: boolean;
  livingCity: boolean;
  cameraFar: number;
  fogDensity: number;
}

type SceneAnchor = keyof WorldPlan["anchors"] | "castle" | "harbor" | "world" | "royal_bridge" | "river_bridge" | { seat: string };

export type ShowcaseCameraPreset =
  | ZoomTier
  | "hero"
  | "street_close"
  | "street_promenade"
  | "forum_plaza"
  | "river_bridge"
  | "royal_bridge"
  | "seafront"
  | "offshore"
  | "skyline"
  | "overview"
  | "citadel"
  | "harbor"
  | "industrial"
  | "monuments"
  | "follow_caravan"
  | "countryside"
  | "suburbs"
  | "isometric"
  | "free_orbit";

export const LOW_ALTITUDE_CAMERA_PRESETS: readonly { id: "street_promenade" | "forum_plaza"; label: string }[] = [
  { id: "street_promenade", label: "Street Promenade" },
  { id: "forum_plaza", label: "Forum Plaza" },
];

export interface DirectShotOptions {
  target: readonly [number, number, number];
  distance: number;
  yawDeg: number;
  pitchDeg: number;
  durationMs: number;
  ease: "glide" | "cut";
  orbitDegPerSec?: number;
}

/** undefined means a different role. A missing store must never select a nearby house. */
export function storageSite(query: string, buildings: readonly SelectedBuilding[], seat?: string | null, x = 0, z = 0) {
  const role = query.toLowerCase().split(/[^a-z0-9]+/).find(w => w === "warehouse" || w === "granary");
  if (!role) return undefined;
  let best: SelectedBuilding | null = null, distance = Infinity;
  for (const b of buildings) {
    if (!b.id.endsWith("-" + role) || (seat && seat !== b.seat)) continue;
    const d = Math.hypot(b.worldPos[0] - x, b.worldPos[2] - z);
    if (d < distance) { best = b; distance = d; }
  }
  return best;
}

export type GuideTarget = {kind:"castle"} | {kind:"villa"; seat:string}
  | {kind:"building"; id:string} | {kind:"cart"; id:string};
export interface GuidePoint { x: number; y: number; visible: boolean }
export type GuideAnchor = WorldAnchor & { frontYawDeg: number };

export interface WorldAnchor {
  pos: [number, number, number];
  radius: number;
}

export interface EpisodeStageCues {
  publicWorks?: readonly string[];
  activePublicWork?: string | null;
  roleGroups?: ReadonlyArray<{ seat: string; color: number }> | null;
  directorFx?: DirectorStageFxSpec | null;
}

export type InferenceStateMode = "live" | "shutting" | "machine";

export interface InferenceStateOptions {
  order?: readonly string[];
  durationMs?: number;
}

export type FlourishKind = "castle_up" | "monument_done" | "first_guild" | "rank_leader";

export interface FlourishFocus {
  kind?: "seat" | "castle" | "world";
  seat?: string;
  pos?: readonly [number, number, number];
  radius?: number;
}

export type RenderTier = "interactive" | "studio" | "cinema_4k";
export type ClockMode = "wall" | "fixed";

export interface CinemaStepResult {
  renderCount: number;
  timeSec: number;
  drawCalls: number;
  triangles: number;
  frameReady: boolean;
}

export interface BootMarks {
  registryReadyMs: number | null;
  firstFramePresentedMs: number | null;
}

export interface PerfMetrics {
  renderTier: RenderTier;
  coldBootMs: number;
  materialsInitMs: number;
  assetsInitMs: number;
  archInitMs: number;
  lastBuildMs: number;
  structuralBuildCount?: number;
  scrubBuildCount: number;
  scrubBuildP50Ms: number;
  scrubBuildP95Ms: number;
  frameStats: FrameTimeStats;
  drawCalls: number;
  triangles: number;
  renderCount: number;
  idleSkippedFrames: number;
  pixelRatio: number;
  shadowBakeCount?: number;
  precompileDone?: boolean;
  /** Real integer WebGL program count (`renderer.info.programs.length`). */
  programs: number;
  programCountAtFrame0?: number | null;
  programBreakdown?: { frame0Programs: number | null; totalPrograms: number } | null;
  programsBeforeStage: number;
  programsAfterStage: number;
  /** Exact integer Δprograms across Stage/Policy activation (gate: `=== 0`, never `null`). */
  deltaPrograms: number;
  /** Active Sprint 3 overlay draw count (tokens + ribbons + dials <= 13). */
  overlayDrawCount: number;
  textureUpgrade?: {
    currentTexResolution: number;
    upgradeStartMs: number | null;
    upgradeDoneMs: number | null;
    upgradeDurationMs: number | null;
    longestTaskMs: number;
    tasksCompleted: number;
    totalTasks: number;
  };
  bootMarks: BootMarks;
  materializedBundles: {
    base: number;
    highTier: number;
    total: number;
    materializedPools: number;
    registeredPoolSpecs: number;
    atFirstFrameTotal: number | null;
  };
}

export interface FrameTimeStats {
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  fps: number;
  sampleCount: number;
  inFlight: boolean;
}

export interface ProjectedOverlayArcCallout {
  arc: OverlayArcPickInfo;
  sx: number;
  sy: number;
  pinned: boolean;
}

/** Extra viewport safe insets (px) for open HUD drawers (Inspector, Rail, Legend, Dock). */
export type HudSafeInsets = Partial<SharedHudSafeInsets>;

export interface LocateSiteQuery {
  label?: string | null;
  monumentKey?: string | null;
  role?: string | null;
  seat?: string | null;
  fallbackPos?: readonly [number, number, number] | null;
  nearPos?: readonly [number, number, number] | null;
  radius?: number;
}

export interface LocateSiteResult {
  pos: [number, number, number];
  radius: number;
  label: string;
  highlighted: boolean;
}

export interface ChronicleCameraFocus {
  label?: string | null;
  role?: string | null;
  monumentKey?: string | null;
  seat?: string | null;
  category?: string | null;
  worldPos?: readonly [number, number, number] | null;
  /** Force camera flight even when Auto-camera is Off (e.g., explicit user click on arrow/Locate). */
  force?: boolean;
}

export type SceneHandle = MountedObservatoryScene;

export interface MountedObservatoryScene {
  /** Run the visual clock independently of simulation playback. */
  setAmbientMotion(on: boolean): void;
  setEpisodeStageCues(cues: EpisodeStageCues | null, act2Day?: number | null): void;
  /** Animated 3D Director Stage FX layer (resource flow ribbons, autopilot gears, Zzz, spotlights, comparison pillars). */
  setDirectorStageFx?(spec: DirectorStageFxSpec | null): void;
  /** Resolve a real building anchor by role and optional preferred seat for tight tutorial/episode cuts. */
  getEconomicBuildingAnchor?(query: { roles: readonly string[]; seat?: string | null }): WorldAnchor | null;
  updateState(state: ObservatoryState): void;
  setFrame(frame: ResearchDayFrame, opts?: { mode?: "preview" | "commit" }): void;
  prepareFrame(next:ResearchDayFrame,imminent?:boolean):Promise<void>;
  setDistrictStudy(anchor: ResearchDayFrame | null, metric: Measure): void;
  focusSeat(seat: string): void;
  watchJourney(id: string, report: (progress: number | null, queued: boolean) => void): boolean;
  stopJourney(): void;
  focusBuilding(worldPos: readonly [number, number, number], radius?: number): void;
  getGuideAnchor(t: GuideTarget): GuideAnchor | null;
  trackGuide(t: GuideTarget, cb: (p: GuidePoint | null) => void): () => void;
  selectGuide(t: GuideTarget): boolean;
  locateSite(query: LocateSiteQuery): LocateSiteResult | null;
  /** Opt-in documentary Auto-camera (defaults off; yields immediately on any manual user camera input). */
  setAutoCamera(enabled: boolean, opts?: { feedDriven?: boolean }): void;
  isAutoCameraEnabled(): boolean;
  /** Smoothly frame a live Chronicle event (when Auto-camera is ON, or when `event.force === true`). */
  focusChronicleEvent(event: ChronicleCameraFocus): boolean;
  setHideHud(hidden: boolean): void;
  /** C7-SK-1: Dynamic extra HUD drawer insets (px) so open slide-overs/ProductionStage never slice 3D bubbles or nameplates. */
  setHudSafeInsets(insets: HudSafeInsets): void;
  clearPinnedOverlayArc(): void;
  setCameraPreset(preset: ShowcaseCameraPreset): void;
  setCameraPose(pos: [number, number, number], target: [number, number, number], fovDeg?: number): void;
  /** Allocation-free immediate camera update for scroll-driven walk loops (avoids Vector3/Promise churn). */
  setWalkPose?(tx: number, ty: number, tz: number, distance: number, yawDeg: number, pitchDeg: number): void;
  getCameraPose(): number[];
  setPausedRender(paused: boolean): void;
  setMachineEraVisual(visual: MachineEraVisualState): void;
  /** Fixed Act I Day 100 city total score for monotonic 3D Score Bar scaling across days. */
  setRunScaleScore(score: number): void;
  getBuildingScaleRatio(): number;
  getRisingLotDebug(): RisingLotDebug;
  captureDataUrl(): string | null;
  captureSnapshotPng(): string | null;
  /** Studio & Settings: viewer render distance (`near` 0.65x | `balanced` 1.0x | `far` 1.55x | `ultra` 2.45x). */
  setRenderDistance(preset: RenderDistancePreset): void;
  /** Accept canonical skies and old share links. Cloud and haze values reset with undefined. */
  setAtmospherePreset(preset: AtmospherePreset): void;
  setCloudCoverage(coverage?: number): void;
  setHaze(haze?: number): void;
  setFirstLight(amount: number): void;
  setDawnLutPreset(id: DawnLutId | null): void;
  beginDawnMatchCut(): void;
  /** Alias for `setAtmospherePreset` (Brand/Cinema API compatibility, e.g. `setTimeOfDay("dawn_eridu")`). */
  setTimeOfDay?(preset: AtmospherePreset): void;
  /** Studio & Settings: social-media tilt-shift + vignette + vibrance + soft bloom lens. */
  setCinematicLens(enabled: boolean): void;
  /** Studio & Settings: master toggle for living-city VFX (smoke, birds, glints, mist, lanterns, pennants, cloud shadows). */
  setLivingCityEnabled(enabled: boolean): void;
  /** Sumer-Steampunk modular architectural style (`bastion_fort` | `rotunda_arcade` | `samarra_spiral` | `aqueduct_conservatory`). */
  setArchitecturalStyle(style: ArchitecturalStyleId): void;
  /** Interactive cross-style modular stacker (`null` = uniform style across base/body/crown). */
  setCrossStyleStack(stack: CrossStyleStack | null): void;
  /** Sumer-Steampunk road surfacing appearance (`auto` | `earth_cobble` | `travertine_avenue` | `basalt_bastion` | `lapis_tramway`). */
  setRoadAppearance(road: RoadAppearanceId): void;
  /** Interactive L1..L10 progression explorer (`null` = live run levels). */
  setLevelPreviewOverride(level: number | null): void;
  getRenderSettings(): ObservatoryRenderSettings;
  getLivingCityStats(): LivingCityStats;
  /** Director API (§5): Eased cinematic camera shot with optional dwell orbit drift, terrain clamp & zero gimbal flips. */
  directShot?(opts: DirectShotOptions): Promise<void>;
  /** Director API (§5): Fires immediately on any user camera input (pointerdown, wheel, camera keys) so Director yields. */
  onUserCameraInput?(cb: () => void): () => void;
  /** Director API (§5): World anchor & framing radius for a citizen's district/home. */
  getSeatAnchor?(seat: string): WorldAnchor | null;
  /** Director API (§5): World anchor & framing radius for the central Eridu Citadel. */
  getCastleAnchor?(): WorldAnchor | null;
  /** Director API (§5): World anchor & framing radius for a named monument. */
  getMonumentAnchor?(name: string): WorldAnchor | null;
  /** Director API (§5): Day-100 "The Last Thought" sequential mind-light dimming & cool machine route glow. */
  setInferenceState?(mode: InferenceStateMode, opts?: InferenceStateOptions): void;
  /** Director API (§5): Single eased <=1.5s world flourish (no confetti/particles) + persistent leader banner. */
  flourish?(kind: FlourishKind, focus: FlourishFocus): void;
  /** Director API (§4c): Trigger a 2.0s one-shot road-hugging policy-firing pulse for Follow mode. */
  triggerPolicyFirePulse?(
    target: string | { fromSeat: string; toSeat?: string; good?: string },
    opts?: { durationMs?: number; reducedMotion?: boolean },
  ): number;
  /** Rolling frame-time stats for 60 FPS flight verification. */
  getFrameTimeStats?(): FrameTimeStats;
  /** Two-tier render profile (`interactive` | `studio` | `cinema_4k`). */
  setRenderTier(tier: RenderTier): void;
  getRenderTier(): RenderTier;
  /** Deterministic offline 4K cinema clock control. */
  setClockMode(mode: ClockMode, opts?: { timeSec?: number }): void;
  /** The fraction of the shown day (`0..1`) from the intraday clock. `scrub` moves walkers, carts and boats by the change. */
  setDayProgress?(frac: number, opts?: { scrub?: boolean }): void;
  advanceFixedStep(dtSec: number): CinemaStepResult;
  setCinemaClock(paused: boolean, timeSec?: number): void;
  stepCinemaFrame(dtSec: number): CinemaStepResult;
  isFrameReady(): boolean;
  /** Shader precompilation & day-load readiness signals. */
  precompileViews(): Promise<void>;
  setDayLoadInFlight(loading: boolean): void;
  /** Resolve named world-plan anchors, legacy shot names or a seat. */
  resolveAnchor(name: SceneAnchor): WorldAnchor | null;
  /** Forward focus-seat dimming to motion/architecture layers. */
  setFocusSeats?(seats: ReadonlySet<string> | null, dim?: number): void;
  /** Re-bakes the sun shadows on the next frame, e.g. after a host has scaled the buildings for a rise. */
  refreshShadows?(): void;
  /** Full 0%..100% curtain split hook with zero-waste single-pass fast paths at 0% and 100%. */
  setCurtainSplit(enabled: boolean, xRatio01: number, rightViewSpec?: InfoView): void;
  /** Sprint 5: Zero-React-commit live curtain split drag setter (consumed at top of next `tick`). */
  setCurtainSplitLive(ratio01: number): void;
  /** Sprint 5: Current Score bar graph notch steps (`agentTick`, `totalTick`; 0 in log mode). */
  getScoreScale(): ScoreScaleInfo;
  /** Shifts camera projection horizontally via `camera.setViewOffset` for the 340px Thread Rail without moving camera matrices! */
  setViewOffsetPx(rightInsetPx: number): void;
  /** Imperative zero-React-commit Stage mode setter (`city` -> 0.0, `policies` -> 0.35, `agents` -> 1.0). */
  setStageMode(mode: StageMode, immediate?: boolean): void;
  /** Imperative 6-bit Stage flow bitmask + independent harborSales toggle (zero rebuilds). */
  setStageFlows(flows: Partial<StageFlowConfig>): void;
  /** Returns current live Stage state (`mode`, `phase`, `targetPhase`, `flows`). */
  getStageState(): StageState;
  /** Returns current lens route counts & per-channel stats for legends (`Showing N of M`). */
  getLensStats(): LensStats;
  /** True when Stage phase has settled at its target (`|phase - target| < 0.005`). */
  isStageSettled(): boolean;
  /** Frames a list of agent seats inside the visible viewport LEFT of the right rail (honoring `setViewOffset`). */
  frameSeats(seatIds: readonly string[], rightInsetPx?: number): { pos: [number, number, number]; target: [number, number, number]; framedCount: number };
  /** Available horizontal map width excluding the right ConversationRail (`viewportW - rightInsetPx`). */
  getAvailableMapWidthPx(): number;
  /** Current WebGL curtain scissor X in CSS pixels (`round(availableMapW * splitRatio)`). */
  getCurtainSplitPx(): number;
  /** Bidirectional highlight from ConversationRail into 3D message ribbons. */
  setHighlightedMessageId(messageId: string | null): void;
  /** Bidirectional highlight from CircuitPlate / PolicyTablet into 3D ME Floor Clock-Dials. */
  setHighlightedPolicyId(policyId: string | null): void;
  /** Sets active policy seat & circuit focus (used by CircuitPlate & cinema-api). */
  setPolicyFocus(seat: string | null, policyId?: string | null): void;
  /** Projects an agent seat's live 3D head/disc anchor to viewport CSS pixels for anchored `<CircuitPlate>`. */
  projectSeatToScreen(seat: string): { x: number; y: number; visible: boolean } | null;
  /** Read-only list of Order-of-Magnitude Wonders currently standing in the 3D city (Sprint 8 Phase 0 seam). */
  getPlacedWonders(): readonly PlacedWonderInfo[];
  /** Traverses all scene roots and records Stage porcelain coverage audit in `window.__ERIDU_PERF__.stageCoverage`. */
  auditStageCoverage(): StageCoverageAuditReport;
  /** Boot, scrub, and frame-time performance telemetry. */
  getPerfMetrics(): PerfMetrics;
  dispose(): void;
}

export interface ObservatoryCallbacks {
  onScoreHover?: (seat:string|null)=>void;
  onPresented?: (frame: ResearchDayFrame) => void;
  onTelemetry?: (t: ObservatoryTelemetry) => void;
  onLabels?: (labels: ProjectedLabel[]) => void;
  onBubbles?: (bubbles: SpeechBubbleAnchor[]) => void;
  onSelectSeat?: (seat: string | null) => void;
  onOpenPolicies?: (seat: string) => void;
  onVessel?: (v:import("./harbor-ships").VesselObservation|null)=>void;
  onSelectLiving?: (entity: PickedLivingEntity | null) => void;
  onSelectCart?: (cartId: string | null) => void;
  /** Unified Sprint 8 shipment/walker selection seam: fires once with `(tripId, entity)` instead of both `onSelectLiving` & `onSelectCart`. */
  onSelectShipment?: (tripId: string | null, entity: PickedLivingEntity | null) => void;
  onSelectBuilding?: (building: SelectedBuilding | null) => void;
  onOverlayArcCallout?: (callout: ProjectedOverlayArcCallout | null) => void;
  onStatePatch?: (patch: Partial<ObservatoryState>) => void;
  onBootProgress?: (
    fraction: number,
    title: string,
    detail: string,
    track?: "scene" | "city" | "shaders" | "data",
    local01?: number,
  ) => void;
  /** Sprint 5: Invoked right after `presentFrame` with the exact integer CSS px drawn for the Curtain seam. */
  onCurtainPresented?: CurtainPresentedCallback;
  /** Fired whenever Auto-camera turns on or disengages automatically on user pan/drag/scroll. */
  onAutoCameraChange?: (enabled: boolean) => void;
  /** Fired each time Auto-camera finishes a full gentle 360° orbit around the active Chronicle point of interest. */
  onAutoCameraOrbitComplete?: () => void;
  getRuns?: () => RunOption[];
}

/** How a page of the site, rather than Explore, hosts the renderer. */
export interface ObservatoryHostOptions {
  /**
   * The renderer lives inside a page of the site (Home or Research), which drives the camera itself. The opening of
   * Explore's home screen (the dawn match cut over the open sea, or its landing shot) never plays, even on `/`.
   */
  readonly site?: boolean;
  /**
   * Crisp presentation for a large framed stage: hardware multisampling on the scene pass and a pixel density up to
   * 1.75 on capable GPUs. A low tier GPU keeps the regular path.
   */
  readonly crisp?: boolean;
}

// Wide horizon tilt (`maxPolarAngle = Math.PI * 0.478` ≈ 86° from zenith -> ~4° elevation above horizon)
// so tilting up reveals a dramatic panoramic cloud-filled sky behind the Great Castle & Ziggurats!
const MAX_POLAR_ANGLE = Math.PI * 0.478;
const MIN_PITCH = Math.PI * 0.5 - MAX_POLAR_ANGLE;
const MAX_PITCH = (82 * Math.PI) / 180;
const MIN_TARGET_Y = 0.4;
const MIN_CAMERA_Y = 3.2;
// Let street inspection resolve a handcart beneath the standard orbit.
const MIN_DIST = 6.5;

const _groundPlane = new Plane(new Vector3(0, 1, 0), 0);
const _raycaster = new Raycaster();
const _ndc = new Vector2();
const _hit = new Vector3();
const _wheelHit = new Vector3();
const _proj = new Vector3();
const _worldUp = new Vector3(0, 1, 0);
const _sunRight = new Vector3();
const _sunUp = new Vector3();

/** Sprint 5 (§2.2): Single integer CSS pixel formula for Curtain split (zero inset anywhere). */
export function computeCurtainSplitPx(ratio01: number, cssWidthPx: number): number {
  const safeW = Math.max(1, Math.round(Number.isFinite(cssWidthPx) ? cssWidthPx : 1));
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio01) ? ratio01 : 0.5));
  return Math.round(safeW * clamped);
}

/** Sprint 5 (§1.3 item 3): Fog haze density multiplier & clamp (<= 0.00060). */
export function computeEffectiveFogDensity(
  baseDensity: number,
  distScale: number,
  haze: "off" | "light" | "natural",
): number {
  const mult = haze === "off" ? 0 : haze === "light" ? 1.48 : 2.22;
  return Math.min(0.00060, Math.max(0, baseDensity * distScale * mult));
}

/** Sprint 5 (W8): Quantize directional shadow half-extent to 1.25x geometric steps to eliminate zoom edge shimmer. */
export function quantizeShadowExtent(rawExt: number, minExt = 85, maxExt = 680): number {
  const clamped = Math.max(minExt, Math.min(maxExt, Number.isFinite(rawExt) ? rawExt : minExt));
  const stepIdx = Math.max(0, Math.round(Math.log(clamped / 85) / Math.log(1.25)));
  return Math.max(minExt, Math.min(maxExt, 85 * Math.pow(1.25, stepIdx)));
}

/** Sprint 6 Round 2 (P6): Minimum delay after arrival veil finishes before background texture upgrade & idle prewarm start. */
export const POST_REVEAL_IDLE_DELAY_MS = 1200;

/** Sprint 6 Round 2 (P0): Frame gap threshold (ms) for post-reveal stall attribution. */
/**
 * Cooperative main-thread yield helper for boot slices (Sprint 7 §6):
 * Uses `scheduler.yield()` where available so the arrival sunrise compositor and rAF clock
 * never experience >34ms main-thread gaps during scene/shader boot preparation.
 */
export function yieldBootSlice(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === "function") {
    return sched.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export const POST_REVEAL_GAP_THRESHOLD_MS = 40;

/** Sprint 6 Round 2 (P1): Hold all WebGL draws while `frame === null` and the arrival veil is still active. */
export function shouldHoldEmptyValleyDraw(opts: {
  hasFrame: boolean;
  clockMode: ClockMode;
  renderTier: RenderTier;
  galleryMode: boolean;
  arrivalVeilActive: boolean;
}): boolean {
  return (
    !opts.hasFrame &&
    opts.clockMode === "wall" &&
    opts.renderTier !== "cinema_4k" &&
    !opts.galleryMode &&
    opts.arrivalVeilActive
  );
}

// Persistent in-memory LRU cache of deterministic CityRoadGraphs across run switches (Game Cache L3!)
const CITY_GRAPH_LRU = new Map<string, CityRoadGraph>();
const MAX_CACHED_CITY_GRAPHS = 8;

function getOrBuildCachedCityGraph(key: string, seats: string[], seed: number): CityRoadGraph {
  const existing = CITY_GRAPH_LRU.get(key);
  if (existing && existing.nodes.length === seats.length + 1) {
    CITY_GRAPH_LRU.delete(key);
    CITY_GRAPH_LRU.set(key, existing);
    return existing;
  }
  const built = buildCityRoadGraph(seats, seed);
  CITY_GRAPH_LRU.set(key, built);
  if (CITY_GRAPH_LRU.size > MAX_CACHED_CITY_GRAPHS) {
    const oldest = CITY_GRAPH_LRU.keys().next().value;
    if (oldest !== undefined) CITY_GRAPH_LRU.delete(oldest);
  }
  return built;
}

function detectZoomTier(altitude: number): ZoomTier {
  if (altitude < 95) return "street";
  if (altitude < 175) return "district";
  return "macro";
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function mountObservatoryScene(
  canvas: HTMLCanvasElement,
  initialState: ObservatoryState,
  callbacks: ObservatoryCallbacks = {},
  host: ObservatoryHostOptions = {},
): MountedObservatoryScene {
  const bootT0 = performance.now();
  // Home writes a share URL as soon as its data arrives. Preserve the entry URL
  // if the renderer chunk mounts after that history.replaceState call.
  const navigation = performance.getEntriesByType("navigation")[0];
  const entrySearch = navigation ? new URL(navigation.name).search : location.search;
  const search = new URLSearchParams(entrySearch);
  const valley = (new URLSearchParams(location.search).get("world") ?? search.get("world")) === "valley";
  // A stage on a page of the site sits on `/` too, but frames its own shots: never the opening of Explore's home.
  const initialHome = !host.site && screenFromSearch(entrySearch) === "home" &&
    !search.has("pose") && !search.has("cinema") && !search.has("zoom");
  let plan = getActiveWorldPlan();
  if ((plan.kind === "valley") !== valley) {
    plan = valley ? valleyPlan(plan.seed) : coastalPlan(plan.nSeats, 38, plan.seed);
    setActiveWorldPlan(plan);
  }
  let MAX_DIST = Math.max(1320, 3.4 * plan.R);
  let state: ObservatoryState = { ...initialState };
  let graphics=normalizeGraphics(state.graphics);
  let frame: ResearchDayFrame | null = null;
  let pendingPresentation = false;
  let graph: CityRoadGraph | null = null;
  let disposed = false;
  let renderTier: RenderTier = "interactive";
  let clockMode: ClockMode = "wall";
  let dayLoadInFlight = false;
  let compilePending = false;
  let firstFramePresentedMarked = false;
  let firstRenderWallTs: number | null = null;
  let firstSetFrameMarked = false;
  let firstDrawMarked = false;
  let idleUpgradeScheduled = false;
  let idlePrecompileRequested = false;
  let idlePrecompileStarted = false;
  let precompileDone = false;
  let arrivalVeilGone = false;
  let diagramTargetPrewarmed = false;
  let prewarmFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let postRevealDelayTimer: ReturnType<typeof setTimeout> | null = null;
  let revealCompleteWallTs: number | null = null;
  let lastTickWallTs = 0;
  let lastFrameRenderEndTs = 0;
  let shadowBakedThisTick = false;
  const earlyCompilePromises: Promise<unknown>[] = [];
  const earlyCompiledMeshKeys = new Set<string>();
  let shadowBakeCount = 0;
  let registryReadyMs: number | null = null;
  let firstFramePresentedMs: number | null = null;
  let firstFrameMaterializedBundles: number | null = null;
  let pendingCommitFrame: ResearchDayFrame | null = null;
  let lastShadowBakeTs = 0;
  let baseInteractiveDpr = 1.0;
  let scrubShadowTimer: ReturnType<typeof setTimeout> | null = null;
  let shadowSettleTimer: ReturnType<typeof setTimeout> | null = null;
  let cachedCssW = Math.max(1, canvas.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1280) || 1280);
  let cachedCssH = Math.max(1, canvas.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 720) || 720);
  let pendingCurtainSplitRatio: number | null = null;
  let lastPresentedCurtainSplitPx = -1;
  let lastSentStageCurtainSplitPx: number | null = null;
  let curtainCityDirty = true;
  let curtainLensDirty = true;
  let curtainAlternator = 0;
  let lastCurtainStateHash = "";
  let lastCurtainCamValid = false;
  let lastCurtainCe0 = 0;
  let lastCurtainCe4 = 0;
  let lastCurtainCe8 = 0;
  let lastCurtainCe12 = 0;
  let lastCurtainCe13 = 0;
  let lastCurtainCe14 = 0;
  let lastCurtainPe0 = 0;
  let lastCurtainPe5 = 0;
  const markCurtainTargetsDirty = (city = true, lens = true) => {
    if (city) curtainCityDirty = true;
    if (lens) curtainLensDirty = true;
  };
  // Sprint 5 (R1 + ?qa=1): Track every canvas backing resize and verify same-task presentFrame redraw.
  const qaModeEnabled =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("qa") === "1";
  interface QaResizeEntry {
    tsMs: number;
    w: number;
    h: number;
    pr: number;
    caller: string;
    redrawnInSameTask: boolean;
  }
  const qaResizeLog: QaResizeEntry[] = [];
  let pendingQaResizeEntry: QaResizeEntry | null = null;
  if (qaModeEnabled && typeof window !== "undefined") {
    const perfBag = ((window as unknown as { __ERIDU_PERF__?: Record<string, unknown> }).__ERIDU_PERF__ ??= {});
    perfBag.resizeLog = qaResizeLog;
  }
  let lastSetFrameTs = 0;
  const SCRUB_BUILD_WINDOW = 64;
  const scrubBuildTimesMs = new Float64Array(SCRUB_BUILD_WINDOW);
  let scrubBuildHead = 0;
  let scrubBuildTotal = 0;
  let scrubBuildSamples = 0;
  let materialsInitMs = 0;
  let assetsInitMs = 0;
  let archInitMs = 0;
  let coldBootMs = 0;
  const gpuBudgetMonitor = createGpuBudgetMonitor();
  let gpuBudgetBaselineMarked = false;
  let gpuBudgetPresentedCount = 0;
  gpuBudgetMonitor.publishToGlobal();

  const renderer = new WebGLRenderer({
    canvas,
    // The full-screen film pass covers every pixel. Multisampling the
    // presentation buffer resolves four identical samples on every frame.
    antialias: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  // Sprint 6 Round 2 (P2): Skip redundant synchronous gl.getShaderInfoLog / gl.getProgramInfoLog / LINK_STATUS
  // stalls on every WebGLProgram first-use in production (keep enabled in DEV and `?qa=1`).
  const isDevBuild = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (renderer.debug) {
    renderer.debug.checkShaderErrors = isDevBuild || qaModeEnabled;
  }
  // Detect integrated/software GPUs so we NEVER overwrite `@art-textures`'s `DPR = 1.0` fill optimization!
  const glCtx = renderer.getContext();
  const dbgExt = glCtx.getExtension("WEBGL_debug_renderer_info");
  const gpuVendorStr = dbgExt ? String(glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || "") : "";
  const isIntegratedGpu = /Intel|UHD|Iris|HD Graphics|SwiftShader|llvmpipe/i.test(gpuVendorStr);
  baseInteractiveDpr = Math.min(window.devicePixelRatio || 1, isIntegratedGpu ? 1.0 : 1.5);
  renderer.setPixelRatio(baseInteractiveDpr);

  const scene = new Scene();
  const camera = new PerspectiveCamera(42, 16 / 9, 2.2, 4800);
  callbacks.onBootProgress?.(0.26, "Raising the city", "materials and environment", "scene", 0.15);

  const matsT0 = performance.now();
  markBootPhase("mountStart");
  const mats = createObservatoryMaterials(renderer);
  materialsInitMs = Math.round((performance.now() - matsT0) * 100) / 100;
  recordPmremBakeMs(mats.pmremBakeMs);
  markBootPhase("matsDone");
  scene.environment = mats.envMap;
  callbacks.onBootProgress?.(0.32, "Raising the city", "sunlight and shadows", "scene", 0.40);

  // Cold Dawn #4: Defer initial expensive directional shadow bake on interactive boot from frame 0 -> idle+1 with smooth uShadowFade!
  const isGalleryUrl = typeof window !== "undefined" && Boolean(new URLSearchParams(window.location.search).get("gallery"));
  const shadowDefer = new DeferredShadowBakeController(!isGalleryUrl);
  if (shadowDefer.isAwaitingFirstBake) {
    renderer.shadowMap.needsUpdate = false;
    mats.stageUniforms.uShadowFade.value = 0.0;
  }

  /**
   * Shader-based shadow gate (§6.2):
   *   - `sunLight.castShadow` and `renderer.shadowMap.enabled` NEVER change after boot (`Δprograms = 0`).
   *   - Delegates strictly to `mats.setUserShadowsDisabled` / `mats.uniforms.uDisableShadows`.
   */
  function applyShadowSuppression(disableShadows: boolean) {
    if (graphics.shadows === "off") {
      mats.setUserShadowsDisabled?.(true);
      if (mats.uniforms?.uDisableShadows) mats.uniforms.uDisableShadows.value = 1.0;
      return;
    }
    mats.setUserShadowsDisabled?.(false);
    if (mats.uniforms?.uDisableShadows) {
      mats.uniforms.uDisableShadows.value = disableShadows ? 1.0 : 0.0;
    }
  }

  const assetsT0 = performance.now();
  const assets = createAssetRegistry();
  assetsInitMs = Math.round((performance.now() - assetsT0) * 100) / 100;
  try {
    performance.mark?.("eridu:registryReady");
  } catch { /* ignore */ }
  registryReadyMs = Math.round((performance.now() - bootT0) * 100) / 100;
  const lighting = createLightingAndPost(renderer, scene, camera, { crisp: host.crisp === true });
  callbacks.onBootProgress?.(0.38, "Raising the city", "architecture and streets", "scene", 0.65);

  // Sprint 6 (F1 + F3 + F5): Helpers for offscreen-RT shader compilation (`srgb-linear`, zero wasted `srgb` programs!)
  const precompileParamAtBoot =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("precompile") : null;

  function shaderVariantKey(obj: Object3D): string | null {
    const anyObj = obj as unknown as {
      isMesh?: boolean;
      isLine?: boolean;
      isPoints?: boolean;
      isSprite?: boolean;
      isInstancedMesh?: boolean;
      material?: { id?: number } | Array<{ id?: number }>;
      geometry?: BufferGeometry;
      instanceColor?: unknown;
      receiveShadow?: boolean;
    };
    if (!(anyObj.isMesh || anyObj.isLine || anyObj.isPoints || anyObj.isSprite)) return null;
    const rawMat = anyObj.material;
    if (!rawMat) return null;
    const matKey = Array.isArray(rawMat) ? rawMat.map((m) => m?.id ?? 0).join(",") : String(rawMat.id ?? 0);
    const geo = anyObj.geometry;
    const hasColor = geo?.attributes?.color ? 1 : 0;
    const hasNormal = geo?.attributes?.normal ? 1 : 0;
    const hasUv = geo?.attributes?.uv ? 1 : 0;
    const hasInst = anyObj.isInstancedMesh ? 1 : 0;
    const hasInstCol = anyObj.instanceColor ? 1 : 0;
    const recvSh = anyObj.receiveShadow ? 1 : 0;
    return `${matKey}|${hasInst}|${hasInstCol}|${hasColor}|${hasNormal}|${hasUv}|${recvSh}`;
  }

  function collectCompileTargets(
    roots: readonly Object3D[],
    opts: { includeHidden?: boolean; includeEmpty?: boolean; allowedMaterials?: ReadonlySet<unknown> } = {},
  ): Object3D[] {
    const includeHidden = Boolean(opts.includeHidden);
    const includeEmpty = Boolean(opts.includeEmpty);
    const allowedMats = opts.allowedMaterials ?? null;
    const seenKeys = new Set<string>();
    const out: Object3D[] = [];
    const visit = (obj: Object3D) => {
      if (!includeHidden && !obj.visible) return;
      const isInst = obj instanceof InstancedMesh;
      if (isInst && !includeEmpty && obj.count === 0) {
        return;
      }
      const geo = (obj as unknown as { geometry?: BufferGeometry }).geometry;
      if (geo instanceof InstancedBufferGeometry && !includeEmpty && geo.instanceCount === 0) {
        return;
      }
      const key = obj.layers.test(camera.layers) ? shaderVariantKey(obj) : null;
      if (key !== null) {
        let allowed = true;
        if (allowedMats) {
          const rawMat = (obj as unknown as { material?: unknown }).material;
          if (Array.isArray(rawMat)) {
            allowed = rawMat.some((m) => allowedMats.has(m));
          } else {
            allowed = allowedMats.has(rawMat);
          }
        }
        if (allowed && !seenKeys.has(key)) {
          seenKeys.add(key);
          out.push(obj);
        }
      }
      const children = obj.children;
      for (let i = 0; i < children.length; i++) {
        visit(children[i]!);
      }
    };
    for (let i = 0; i < roots.length; i++) {
      visit(roots[i]!);
    }
    return out;
  }

  function compileObjectsInOffscreenTarget(objects: readonly Object3D[], useAsync = true): Promise<void> {
    if (objects.length === 0 || disposed) return Promise.resolve();
    const r = renderer as unknown as {
      compileAsync?: (o: Object3D, c: PerspectiveCamera, ts?: Scene | null) => Promise<unknown>;
      compile?: (o: Object3D, c: PerspectiveCamera, ts?: Scene | null) => void;
    };
    if (typeof r.compileAsync !== "function" && typeof r.compile !== "function") return Promise.resolve();
    (lighting as { ensureComposerSize?: () => void }).ensureComposerSize?.();
    const prevRt = renderer.getRenderTarget();
    const offscreenRt = lighting.composer?.renderTarget1 ?? null;
    const pending: Promise<unknown>[] = [];
    try {
      if (offscreenRt) renderer.setRenderTarget(offscreenRt);
      for (let i = 0; i < objects.length; i++) {
        const obj = objects[i]!;
        if (useAsync && typeof r.compileAsync === "function") {
          pending.push(Promise.resolve(r.compileAsync(obj, camera, scene)).catch(() => {}));
        } else {
          r.compile?.(obj, camera, scene);
        }
      }
    } catch {
      // Safe fallback on mock renderers
    } finally {
      renderer.setRenderTarget(prevRt);
    }
    if (pending.length === 0) return Promise.resolve();
    return Promise.all(pending).then(() => {});
  }

  function kickEarlyCompileObjects(objects: readonly Object3D[]): void {
    if (disposed || clockMode === "fixed" || isGalleryUrl || precompileParamAtBoot === "off") return;
    const fresh: Object3D[] = [];
    for (let i = 0; i < objects.length; i++) {
      const o = objects[i]!;
      const dedupeKey = `${o.id}:${shaderVariantKey(o) ?? ""}`;
      if (!earlyCompiledMeshKeys.has(dedupeKey)) {
        earlyCompiledMeshKeys.add(dedupeKey);
        fresh.push(o);
      }
    }
    if (fresh.length === 0) return;
    markBootPhase("compileStart");
    earlyCompilePromises.push(compileObjectsInOffscreenTarget(fresh, true));
  }

  // Share the analytical boundary between the two city-only post passes.
  interface SplitMaskPass {
    enabled: boolean;
    uniforms?: Record<string, { value: unknown }>;
    material?: {
      name?: string;
      fragmentShader?: string;
      uniforms?: Record<string, { value: unknown }>;
      needsUpdate?: boolean;
    };
  }
  const composerPasses = lighting.composer.passes as unknown as SplitMaskPass[];
  const composerRenderPass = composerPasses[0] ?? null;
  let splitLutPass: SplitMaskPass | null = null;
  let splitLensPass: SplitMaskPass | null = null;
  for (let i = 0; i < composerPasses.length; i++) {
    const p = composerPasses[i]!;
    const mName = p.material?.name;
    if (mName === "EriduFilmicLutShader") splitLutPass = p;
    else if (mName === "EriduCinematicLensShader") splitLensPass = p;
  }
  function setPostSplitX(splitU: number) {
    if (splitLutPass?.uniforms?.uSplitX) splitLutPass.uniforms.uSplitX.value = splitU;
    if (splitLensPass?.uniforms?.uSplitX) splitLensPass.uniforms.uSplitX.value = splitU;
  }

  const archT0 = performance.now();
  const arch = createCityArchitecture(mats, assets);
  archInitMs = Math.round((performance.now() - archT0) * 100) / 100;
  // Home showcase always displays level-12 monuments; overlap high-tier chunk load with motion/living init.
  if (host.site) void (arch as { ensureHighTiersReady?: () => Promise<void> }).ensureHighTiersReady?.();
  markBootPhase("archDone");
  // Sprint 6 Round 2: Compile ONLY already-populated sky & valley terrain meshes at `archDone` (`includeEmpty: false`).
  // Empty `arch.group` InstancedMesh pools lack `instanceColor` until `arch.rebuild` runs, so precompiling them empty
  // burned ~15-20 dead `USE_INSTANCING_COLOR=0` programs; P4 kicks populated `arch.group` right after `arch.rebuild`!
  kickEarlyCompileObjects(
    collectCompileTargets([scene, arch.group], {
      includeHidden: false,
      includeEmpty: false,
    }),
  );
  (arch as { setOnHighTiersLoaded?: (cb: () => void) => void }).setOnHighTiersLoaded?.(() => {
    withBackgroundTask("highTiersLoaded", () => {
      if (!firstFramePresentedMarked) pendingPresentation = true;
      // Rebind the tower mask when the real Citadel replaces its loading slot.
      if (!disposed && frame && (showsColumns(state) || (state.view === "custom" && state.layers?.citadel))) {
        score.update(frame, state, arch.scoreSites(), scoreUpdateOptions());
        overlaysDirty = true;
      }
      shadowDirty = true;
      if (stageController.transition.tracks.hideDecor) {
        arch.setStageVisibility(true, stageController.transition.phase);
        scheduleDeferredStageCoverageAudit();
      }
      markFrameDirty();
    });
  });
  const motion = createCityMotion(mats, assets);
  motion.group.matrixAutoUpdate = false;
  motion.group.updateMatrix();
  markBootPhase("motionDone");
  const living = createLivingCity();
  const riverfront = createRiverfront(mats.riverWaterMat,assets,mats,
    ()=>new Worker(new URL('./courts.worker.ts',import.meta.url),{type:'module'}),
    ()=>{
      shadowDirty=true;
      if (riverfrontStageDecorHidden) {
        enforceRiverfrontStageDecorHidden();
        scheduleDeferredStageCoverageAudit();
      }
      markFrameDirty();
    });
  riverfront.group.matrixAutoUpdate = false;
  riverfront.group.updateMatrix();
  let lastStage=-1;
  let lastFrontierBucket=-1;
  scene.add(riverfront.group);
  markBootPhase("riverfrontDone");
  kickEarlyCompileObjects(
    collectCompileTargets([riverfront.group], { includeHidden: false, includeEmpty: false }),
  );
  // Sprint 6 (F8): Lazily construct Score Columns on first use (or post-reveal idle prewarm) so Frame-1 sync mount pays zero cost!
  type ScoreColumnsSystem = ReturnType<typeof createScoreColumns>;
  let scoreImpl: ScoreColumnsSystem | null = null;
  const emptyScoreMarkers = new Map<string, never>() as ScoreColumnsSystem["markers"];
  const ensureScore = (): ScoreColumnsSystem => {
    if (!scoreImpl) {
      scoreImpl = createScoreColumns();
      scoreImpl.group.visible = false;
      scene.add(scoreImpl.group);
    }
    return scoreImpl;
  };
  const score = {
    get group() {
      return ensureScore().group;
    },
    get isInitialized() {
      return scoreImpl !== null;
    },
    get markers() {
      return scoreImpl ? scoreImpl.markers : emptyScoreMarkers;
    },
    hit(rc: Raycaster) {
      return scoreImpl ? scoreImpl.hit(rc) : null;
    },
    update(...args: Parameters<ScoreColumnsSystem["update"]>) {
      return ensureScore().update(...args);
    },
    animate(dt: number) {
      return scoreImpl ? scoreImpl.animate(dt) : false;
    },
    getScale() {
      return scoreImpl ? scoreImpl.getScale() : { agentTick: 0, totalTick: 0 };
    },
    dispose() {
      scoreImpl?.dispose();
    },
  };
  let runScaleScore = 0;
  let episodeScoreDay: number | null = null;
  function cityTotalOnly() {
    return machineEraState.active || (episodeScoreDay != null && episodeScoreDay > 100);
  }

  function scoreUpdateOptions() {
    const multiplier = machineEraState.active ? machineEraState.scoreMultiplier : undefined;
    let recordedCityTotal: number | undefined;
    if (frame?.afterlife && cityTotalOnly()) {
      // Watch supplies an exact day. Explore's lighting multiplier floors reversals
      // at 1, so recover the recorded point from its Day 100..400 progress.
      if (episodeScoreDay != null) {
        recordedCityTotal = frame.afterlife.points.find(p => p.day === episodeScoreDay)?.score;
      } else if (multiplier === 1) {
        const day = frame.totalDays + Math.round(machineEraState.progress * (400 - frame.totalDays));
        const point = frame.afterlife.points.find(p => p.day === day);
        if (point && point.score < frame.score) recordedCityTotal = point.score;
      }
    }
    return {
      runScaleScore: runScaleScore > 0 ? runScaleScore : undefined,
      act2CityTotalOnly: cityTotalOnly(),
      machineScoreMultiplier: multiplier,
      recordedCityTotal,
    };
  }
  function scoreHit(x:number, rect:DOMRect) {
    if(!score.markers.size || (state.splitCompare && x-rect.left < getCurtainSplitPx()))return null;
    return score.hit(_raycaster);
  }
  let riverfrontStageDecorHidden = false;
  const savedRiverfrontChildVis = new WeakMap<Object3D, boolean>();

  function enforceRiverfrontStageDecorHidden(): void {
    const children = riverfront.group.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!;
      const isRiverWaterMesh = child instanceof Mesh && child.material === mats.riverWaterMat;
      if (isRiverWaterMesh) {
        child.visible = true;
        continue;
      }
      if (!savedRiverfrontChildVis.has(child)) {
        savedRiverfrontChildVis.set(child, child.visible);
      }
      child.visible = false;
    }
  }

  function setRiverfrontStageDecorHidden(hidden: boolean): void {
    if (hidden === riverfrontStageDecorHidden) {
      if (hidden) enforceRiverfrontStageDecorHidden();
      return;
    }
    riverfrontStageDecorHidden = hidden;
    if (hidden) {
      enforceRiverfrontStageDecorHidden();
    } else {
      const children = riverfront.group.children;
      for (let i = 0; i < children.length; i++) {
        const child = children[i]!;
        const isRiverWaterMesh = child instanceof Mesh && child.material === mats.riverWaterMat;
        if (isRiverWaterMesh) continue;
        const prev = savedRiverfrontChildVis.get(child);
        if (prev !== undefined) {
          child.visible = prev;
        }
      }
    }
  }

  function drawLens(draw:()=>void){
    const hasCols = score.markers.size > 0;
    if (score.isInitialized) score.group.visible = hasCols;
    riverfront.guilds.visible=!showsColumns(state) && !riverfrontStageDecorHidden;
    if(riverfront.guilds.visible && (state.view!=="city" || state.splitCompare)){
      const custom=state.view==="custom" ? state.layers??defaults : null;
      riverfront.tintGuilds(custom?.sleep?"awake":custom?.policies || state.view==="city"?"policies":state.view,arch.districtPigment);
    }
    if(hasCols)arch.drawWithColumns(score.markers,draw);
    else draw();
  }
  function activity(isLens:boolean){
    const layers=isLens && state.view==="custom" ? state.layers??defaults : null;
    const hideStageWalkers = stageController.transition.tracks.hideDecor;
    const walkers = !hideStageWalkers && (layers?.walkers??(livingCityOn && graphics.crowds));
    motion.setStreetActivity(walkers,layers?.carts??true);
    riverfront.setActivity(walkers,!hideStageWalkers && livingCityOn && graphics.fountains);
    // Sprint 3 R2: Machine-era avatar hiding is conditional on "city" mode (agents stay visible as protagonists in Stage/Policies!).
    // Set E2 (#929): Classical 1.88m Roman Governors are enabled in City view too (legacy agentMeeple stays "agents"-lens only).
    const hideForMachineEra = machineEraState.active && state.view === "city";
    agentChars.setVisible((layers?.pawns??state.showAgentPawns??true) && !hideForMachineEra && !galleryMode);
  }
  // Sprint 6 (F8): Lazily construct District Study only when the user actually compares two days.
  type DistrictStudySystem = ReturnType<typeof createDistrictStudy>;
  let districtStudyImpl: DistrictStudySystem | null = null;
  const emptyDistrictMarkers = new Map<string, never>() as DistrictStudySystem["markers"];
  const ensureDistrictStudy = (): DistrictStudySystem => {
    if (!districtStudyImpl) {
      districtStudyImpl = createDistrictStudy();
      scene.add(districtStudyImpl.group);
    }
    return districtStudyImpl;
  };
  const districtStudy = {
    get group() {
      return ensureDistrictStudy().group;
    },
    get markers() {
      return districtStudyImpl ? districtStudyImpl.markers : emptyDistrictMarkers;
    },
    set(anchor: ResearchDayFrame | null, metric: Measure) {
      if (!anchor && !districtStudyImpl) return;
      ensureDistrictStudy().set(anchor, metric);
    },
    rebuild(f: ResearchDayFrame | null, g: CityRoadGraph | null) {
      if (!districtStudyImpl) return;
      districtStudyImpl.rebuild(f, g);
    },
    dispose() {
      districtStudyImpl?.dispose();
    },
  };
  function setDistrictStudy(anchor: ResearchDayFrame | null, metric: Measure) {
    districtStudy.set(anchor,metric);
    districtStudy.rebuild(frame,graph);
    emitProjectedLabels();
    markFrameDirty();
  }
  const harborShips = createHarborShipsSystem();
  const spatialAmbient = createSpatialAmbientScheduler();
  const _ambientEmitters: SpatialEmitterInput[] = [];
  const _ambientProj = new Vector3();
  const projectAmbientScreenX = (ax: number, az: number): number => {
    _ambientProj.set(ax, 1.5, az).project(camera);
    return Number.isFinite(_ambientProj.x) ? _ambientProj.x : 0;
  };
  let lastAmbientScanMs = -Infinity;
  const agentChars = createAgentCharacters3D();
  markBootPhase("actorsDone");
  callbacks.onBootProgress?.(0.45, "Raising the city", "geometry built", "scene", 1.0);
  let actorsDirty=true;
  const paint = cityVisibility([arch.group,motion.group,riverfront.group,agentChars.group,harborShips.group]);
  const multiDraw=renderer.extensions.has("WEBGL_multi_draw");
  const actors = [createActorBatch(agentChars.group,multiDraw), createActorBatch(harborShips.group,multiDraw)];
  arch.setExternalSystems({ agentCharacters: true, harborShips: true });
  const stageController = createStageController({
    renderer,
    mats,
    lighting,
    arch,
    motion,
    agentChars,
    onSelectSeat: (seat) => callbacks.onSelectSeat?.(seat),
    setWalkersHidden: (hidden, tradeFlowActive) => {
      setRiverfrontStageDecorHidden(hidden);
      living.setSplitHalfVisible(!hidden);
      living.group.visible = !hidden && livingCityOn && !galleryMode;
      harborShips.setVisible(!hidden && (state.view === "city" || state.splitCompare) && !galleryMode);
      const showWalkers = !hidden && livingCityOn && graphics.crowds;
      // Trade keeps its own vehicles when the survey transition hides scenery.
      const showCarts = state.view === "trade" || !hidden || tradeFlowActive;
      motion.setStreetActivity(showWalkers, showCarts);
      riverfront.setActivity(showWalkers, !hidden && livingCityOn && graphics.fountains);
      if (hidden && !stageController.transition.isTransitioning) {
        scheduleDeferredStageCoverageAudit();
      }
    },
    onStageSettled: () => {
      // §2.5: Flush batched actor matrices on every lens settle so paused City never retains stage residue!
      actorsDirty = true;
      markFrameDirty();
      scheduleDeferredStageCoverageAudit();
    },
  });
  markBootPhase("stageDone");

  // §1.2 Theme observation + Sprint 5 (§1.3 + W4): bind single-source atmosphere sync to terrain haze + `.obs-shell` `--stage-bg`.
  const shellElForAtmosphere =
    typeof document !== "undefined"
      ? ((canvas.closest(".obs-shell") ?? document.querySelector(".obs-shell")) as HTMLElement | null)
      : null;
  lighting.bindAtmosphereTargets?.(
    (mats.meadowTerrainMat.userData.uHorizonHazeCol as { value: Color } | undefined) ?? null,
    shellElForAtmosphere,
  );
  const readShellPlateTheme = (): "light" | "dark" => {
    if (typeof document !== "undefined") {
      const shell = canvas.closest(".obs-shell") ?? document.querySelector(".obs-shell");
      const attr = shell?.getAttribute("data-theme");
      if (attr === "dark") return "dark";
      if (attr === "light") return "light";
    }
    return "light";
  };
  let activePlateTheme: "light" | "dark" = readShellPlateTheme();
  const homeSky = (): "synthwave_dawn" | null =>
    shellElForAtmosphere?.dataset.screen === "home" ? "synthwave_dawn" : null;
  let landingSky = homeSky();
  const applyPlateThemeEverywhere = (nextTheme: "light" | "dark", markDirty = true) => {
    activePlateTheme = nextTheme;
    mats.setPlateTheme?.(nextTheme);
    lighting.setPlateTheme?.(nextTheme);
    arch.setPlateTheme?.(nextTheme);
    markCurtainTargetsDirty(false, true);
    if (markDirty) markFrameDirty();
  };
  applyPlateThemeEverywhere(activePlateTheme, false);
  let themeObserver: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    const shell = canvas.closest(".obs-shell") ?? document.querySelector(".obs-shell");
    if (shell) {
      themeObserver = new MutationObserver(() => {
        const nextTheme = readShellPlateTheme();
        if (nextTheme !== activePlateTheme) {
          applyPlateThemeEverywhere(nextTheme);
        }
        const nextSky = homeSky();
        if (landingSky !== nextSky) {
          landingSky = nextSky;
          cancelDawnMatchCut();
          applyAtmospherePreset(state.atmospherePreset ?? "golden_harbor", 0);
        }
      });
      themeObserver.observe(shell, { attributes: true, attributeFilter: ["data-theme", "data-screen"] });
    }
  }
  let deferredCoverageTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleDeferredStageCoverageAudit(): void {
    if (disposed || deferredCoverageTimer !== null) return;
    // Wait cleanly past the 420ms morph window + 1 idle beat before running the automatic background audit
    deferredCoverageTimer = setTimeout(() => {
      deferredCoverageTimer = null;
      if (disposed) return;
      if (stageController.transition.isTransitioning) {
        scheduleDeferredStageCoverageAudit();
        return;
      }
      if (stageController.transition.tracks.hideDecor) {
        runStageCoverageAudit();
      }
    }, 180);
  }
  function runStageCoverageAudit(): StageCoverageAuditReport {
    return stageController.auditStageCoverage({
      arch: arch.group,
      motion: motion.group,
      riverfront: riverfront.group,
      harbor: harborShips.group,
      living: living.group,
      agentChars: agentChars.group,
      stage: stageController.group,
    });
  }
  function projectSeatToScreen(seat: string): { x: number; y: number; visible: boolean } | null {
    if (!seat) return null;
    let found =
      typeof stageController.readSeatWorldHeadInto === "function"
        ? stageController.readSeatWorldHeadInto(seat, _proj)
        : stageController.tokens.readSeatWorldHeadInto(seat, _proj);
    if (!found) {
      const anc = getSeatAnchor(seat);
      if (!anc) return null;
      _proj.set(anc.pos[0], anc.pos[1] + 2.4, anc.pos[2]);
      found = true;
    }
    if (!found) return null;
    camera.updateMatrixWorld();
    _proj.project(camera);
    const w = cachedCssW;
    const h = cachedCssH;
    const x = Math.round((_proj.x * 0.5 + 0.5) * w);
    const y = Math.round((-_proj.y * 0.5 + 0.5) * h);
    const visible = _proj.z >= -1 && _proj.z <= 1 && x >= -40 && x <= w + 40 && y >= -40 && y <= h + 40;
    return { x, y, visible };
  }
  function getAvailableMapWidthPx(): number {
    const w = cachedCssW;
    if (state.splitCompare) return w;
    const inset = railRightInsetPx > 0.5 && w > railRightInsetPx + 120 ? railRightInsetPx : 0;
    return Math.max(1, w - inset);
  }
  function getCurtainSplitPx(): number {
    return computeCurtainSplitPx(state.splitRatio ?? 0.5, cachedCssW);
  }
  function frameSeats(
    seatIds: readonly string[],
    rightInsetPx?: number,
  ): { pos: [number, number, number]; target: [number, number, number]; framedCount: number } {
    if (typeof rightInsetPx === "number" && Number.isFinite(rightInsetPx)) {
      // Preserve live ResizeObserver-measured rail width when active (never overwrite 420px with a hardcoded 340px fallback!)
      const effectiveInset =
        rightInsetPx > 0 && railRightInsetPx > 0 ? railRightInsetPx : rightInsetPx;
      setViewOffsetPx(effectiveInset);
    }
    const ids =
      seatIds && seatIds.length > 0
        ? seatIds
        : frame
          ? frame.agents.map((a) => a.seat)
          : [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumY = 0;
    let count = 0;
    for (let i = 0; i < ids.length; i++) {
      const seat = ids[i]!;
      const anc = getSeatAnchor(seat);
      if (!anc) continue;
      const [ax, ay, az] = anc.pos;
      if (!Number.isFinite(ax) || !Number.isFinite(az)) continue;
      if (ax < minX) minX = ax;
      if (ax > maxX) maxX = ax;
      if (az < minZ) minZ = az;
      if (az > maxZ) maxZ = az;
      sumY += ay;
      count++;
    }
    if (count === 0) {
      const curPose: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
      const curTgt: [number, number, number] = [target.x, target.y, target.z];
      return { pos: curPose, target: curTgt, framedCount: 0 };
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const cy = Math.max(MIN_TARGET_Y, sumY / count + 1.2);
    const spanX = Math.max(16, maxX - minX + 18);
    const spanZ = Math.max(16, maxZ - minZ + 18);
    const radius = Math.hypot(spanX * 0.5, spanZ * 0.5);
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    const availW = getAvailableMapWidthPx();
    const effAspect = Math.max(0.55, availW / h);
    const vFovRad = (camera.fov * Math.PI) / 180;
    const tanHalfV = Math.tan(vFovRad * 0.5);
    const tanHalfH = tanHalfV * effAspect;
    // Compute distance so BOTH horizontal (left-of-rail) and vertical spans fit cleanly with 1.38x breathing room!
    const distV = (spanZ * 0.5 * 1.42) / Math.max(0.15, tanHalfV);
    const distH = (spanX * 0.5 * 1.42) / Math.max(0.15, tanHalfH);
    const distR = (radius * 1.38) / Math.max(0.15, Math.min(tanHalfV, tanHalfH));
    const fitDist = clamp(Math.max(count === 1 ? 42 : 48, distV, distH, distR), 34, 340);
    const elevPitch = count <= 2 ? 0.68 : 0.74; // ~39-42 deg clear isometric stage view
    const azimYaw = 0.42;
    const horiz = fitDist * Math.cos(elevPitch);
    const camX = cx + Math.sin(azimYaw) * horiz;
    const camY = Math.max(18, cy + fitDist * Math.sin(elevPitch));
    const camZ = cz + Math.cos(azimYaw) * horiz;
    setCameraPose([camX, camY, camZ], [cx, cy, cz]);
    applyCameraRailOffset();
    if (clockMode === "fixed" && graph && frame) {
      renderFrame();
    }
    return {
      pos: [Math.round(camX * 10) / 10, Math.round(camY * 10) / 10, Math.round(camZ * 10) / 10],
      target: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10, Math.round(cz * 10) / 10],
      framedCount: count,
    };
  }
  const curtainStageSnap: StagePassSnapshot = stageController.capturePassState();
  if (shadowDefer.isAwaitingFirstBake) {
    lighting.setShadowFade(0.0);
  }
  scene.add(arch.group, motion.group, living.group, harborShips.group, agentChars.group, stageController.group);

  // ---------------------------------------------------------------- Director Ceremony, Mind Lights & World Flourishes (§4a, §4d, §5)
  const MAX_MIND_LIGHTS = 128;
  const directorGroup = new Group();
  directorGroup.name = "DirectorCeremonyAndFlourishes";
  scene.add(directorGroup);

  // Per-agent Guild/Home "Last Ember" Ceremony Rig (shown ONLY during Day-100 "shutting" fade; strictly zero pulse/breath, hidden in "live" & "machine")
  const mindQuadGeo = new PlaneGeometry(1, 1);
  const mindInstGeo = new InstancedBufferGeometry();
  mindInstGeo.index = mindQuadGeo.index;
  mindInstGeo.setAttribute("position", mindQuadGeo.getAttribute("position"));
  mindInstGeo.setAttribute("uv", mindQuadGeo.getAttribute("uv"));
  const mindOriginAttr = new InstancedBufferAttribute(new Float32Array(MAX_MIND_LIGHTS * 3), 3);
  const mindStateAttr = new InstancedBufferAttribute(new Float32Array(MAX_MIND_LIGHTS * 3), 3); // x: intensity [0..1], y: seed, z: size
  mindInstGeo.setAttribute("aOrigin", mindOriginAttr);
  mindInstGeo.setAttribute("aState", mindStateAttr);
  mindInstGeo.instanceCount = 0;

  const mindLightOpacityUniform = { value: 1.0 };
  const mindLightMat = new ShaderMaterial({
    name: "Director_MindLights",
    uniforms: {
      uOpacity: mindLightOpacityUniform,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aOrigin;
      attribute vec3 aState;
      varying vec2 vUv;
      varying float vIntensity;
      void main() {
        vUv = uv;
        vIntensity = aState.x;
        float sz = aState.z * (0.55 + 0.45 * aState.x);
        vec4 mv = modelViewMatrix * vec4(aOrigin, 1.0);
        mv.xy += position.xy * sz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vIntensity;
      void main() {
        if (vIntensity <= 0.004 || uOpacity <= 0.004) discard;
        vec2 q = vUv * 2.0 - 1.0;
        float r2 = dot(q, q);
        if (r2 > 1.0) discard;
        float core = exp(-r2 * 13.5);
        float halo = exp(-r2 * 3.2) * 0.42;
        vec3 warmGold = vec3(1.0, 0.80, 0.42);
        vec3 deepEmber = vec3(0.92, 0.44, 0.16);
        vec3 ivory = vec3(1.0, 0.96, 0.84);
        vec3 baseCol = mix(deepEmber, warmGold, clamp(vIntensity * 1.15, 0.0, 1.0));
        vec3 col = mix(baseCol, ivory, core * 0.72);
        float a = (core + halo) * vIntensity * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col * a, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const mindLightMesh = new Mesh(mindInstGeo, mindLightMat);
  mindLightMesh.name = "Director_MindLights";
  mindLightMesh.frustumCulled = false;
  mindLightMesh.matrixAutoUpdate = false;
  mindLightMesh.renderOrder = 7;
  mindLightMesh.visible = false;
  directorGroup.add(mindLightMesh);

  // Civic Project & Citadel Completion Pulse Rig (reuses `mindLightMat` — ZERO new ShaderMaterial / ZERO new programs!)
  // Warm burnished Dawn-gold architectural lantern glow + gentle upward incense/ember rise over completed landmarks.
  // Hidden (`visible = false`) whenever idle so normal frames pay 0 extra draw calls.
  const MAX_COMPLETION_PULSES = 4;
  const COMPLETION_MOTES_PER_PULSE = 14;
  const COMPLETION_SLOTS_PER_PULSE = 1 + COMPLETION_MOTES_PER_PULSE;
  const MAX_COMPLETION_QUADS = MAX_COMPLETION_PULSES * COMPLETION_SLOTS_PER_PULSE;
  const COMPLETION_DURATION_SEC = 3.2;

  const completionInstGeo = new InstancedBufferGeometry();
  completionInstGeo.index = mindQuadGeo.index;
  completionInstGeo.setAttribute("position", mindQuadGeo.getAttribute("position"));
  completionInstGeo.setAttribute("uv", mindQuadGeo.getAttribute("uv"));
  const completionOriginAttr = new InstancedBufferAttribute(new Float32Array(MAX_COMPLETION_QUADS * 3), 3);
  const completionStateAttr = new InstancedBufferAttribute(new Float32Array(MAX_COMPLETION_QUADS * 3), 3);
  completionInstGeo.setAttribute("aOrigin", completionOriginAttr);
  completionInstGeo.setAttribute("aState", completionStateAttr);
  completionInstGeo.instanceCount = 0;

  const completionPulseMesh = new Mesh(completionInstGeo, mindLightMat);
  completionPulseMesh.name = "Director_CivicCompletionPulses";
  completionPulseMesh.frustumCulled = false;
  completionPulseMesh.matrixAutoUpdate = false;
  completionPulseMesh.renderOrder = 7;
  completionPulseMesh.visible = false;
  directorGroup.add(completionPulseMesh);

  interface ActiveCompletionPulse {
    active: boolean;
    kind: CivicCompletionKind;
    elapsedSec: number;
    durationSec: number;
    x: number;
    y: number;
    z: number;
    radius: number;
    riseHeight: number;
    lanternSize: number;
    seed: number;
  }
  const completionPulses: ActiveCompletionPulse[] = Array.from({ length: MAX_COMPLETION_PULSES }, () => ({
    active: false,
    kind: "monument",
    elapsedSec: 0,
    durationSec: COMPLETION_DURATION_SEC,
    x: 0,
    y: 0,
    z: 0,
    radius: 3.0,
    riseHeight: 11.0,
    lanternSize: 4.5,
    seed: 0,
  }));
  let hasActiveCompletionPulse = false;

  function clearCompletionPulses() {
    for (let i = 0; i < MAX_COMPLETION_PULSES; i++) {
      completionPulses[i]!.active = false;
      completionPulses[i]!.elapsedSec = 0;
    }
    hasActiveCompletionPulse = false;
    completionInstGeo.instanceCount = 0;
    completionPulseMesh.visible = false;
  }

  function triggerCivicCompletionPulses(events: readonly CivicCompletionEvent[]) {
    if (events.length === 0) return;
    const castleAnchor = getCastleAnchor();
    const castleCrownY = arch.getCastleCrownY();
    for (let e = 0; e < events.length; e++) {
      const ev = events[e]!;
      // Find a free slot or recycle the oldest active pulse slot
      let targetSlot = -1;
      let maxElapsed = -1;
      for (let i = 0; i < MAX_COMPLETION_PULSES; i++) {
        const s = completionPulses[i]!;
        if (!s.active) {
          targetSlot = i;
          break;
        }
        if (s.elapsedSec > maxElapsed) {
          maxElapsed = s.elapsedSec;
          targetSlot = i;
        }
      }
      if (targetSlot < 0) continue;

      let px = castleAnchor ? castleAnchor.pos[0] : 0;
      let py = castleAnchor ? Math.max(4.5, castleCrownY + 1.2) : 12.0;
      let pz = castleAnchor ? castleAnchor.pos[2] : 0;
      let radius = 3.2;
      let riseHeight = 12.5;
      let lanternSize = 4.6;

      if (ev.kind === "castle_upgrade") {
        radius = 4.6;
        riseHeight = 16.0;
        lanternSize = 6.2;
      } else if (ev.kind === "monument") {
        const ma = ev.targetName ? getMonumentAnchor(ev.targetName) : null;
        if (ma) {
          px = ma.pos[0];
          py = Math.max(5.0, ma.pos[1] + 2.8);
          pz = ma.pos[2];
          radius = clamp(ma.radius * 0.24, 2.2, 4.4);
        }
        riseHeight = 12.5;
        lanternSize = 4.6;
      } else if (ev.kind === "great_house") {
        const sa = ev.seat ? getSeatAnchor(ev.seat) : null;
        if (sa) {
          px = sa.pos[0];
          py = Math.max(4.6, sa.pos[1] + 3.2);
          pz = sa.pos[2];
        }
        radius = 2.4;
        riseHeight = 9.5;
        lanternSize = 3.6;
      }

      const slot = completionPulses[targetSlot]!;
      slot.active = true;
      slot.kind = ev.kind;
      slot.elapsedSec = 0;
      slot.durationSec = COMPLETION_DURATION_SEC;
      slot.x = px;
      slot.y = py;
      slot.z = pz;
      slot.radius = radius;
      slot.riseHeight = riseHeight;
      slot.lanternSize = lanternSize;
      slot.seed = ((ev.day * 0.371 + targetSlot * 0.618 + ev.nextValue * 0.173) % 1 + 1) % 1;
    }
    hasActiveCompletionPulse = true;
    syncDirectorRigVisibility();
  }

  function updateCompletionPulses(dtSec: number): boolean {
    if (!hasActiveCompletionPulse) return false;
    const cityVisible = (state.view === "city" || state.splitCompare) && !galleryMode;
    if (!cityVisible) {
      completionPulseMesh.visible = false;
      return false;
    }
    const originArr = completionOriginAttr.array as Float32Array;
    const stateArr = completionStateAttr.array as Float32Array;
    let outIdx = 0;
    let anyActive = false;

    for (let i = 0; i < MAX_COMPLETION_PULSES; i++) {
      const s = completionPulses[i]!;
      if (!s.active) continue;
      s.elapsedSec += dtSec;
      const t = clamp(s.elapsedSec / s.durationSec, 0, 1);
      if (t >= 1) {
        s.active = false;
        continue;
      }
      anyActive = true;
      const easeIn = Math.min(1, t / 0.14);
      const easeOut = 1 - Math.pow(1 - t, 2.4);
      const fadeOut = Math.pow(1 - Math.max(0, (t - 0.18) / 0.82), 1.6);
      const lanternIntensity = easeIn * easeIn * (3 - 2 * easeIn) * fadeOut;

      // 1. Soft grounded Dawn-gold architectural lantern glow above the completed landmark
      const o0 = outIdx * 3;
      originArr[o0] = s.x;
      originArr[o0 + 1] = s.y + 1.6 * easeOut;
      originArr[o0 + 2] = s.z;
      stateArr[o0] = lanternIntensity;
      stateArr[o0 + 1] = s.seed;
      stateArr[o0 + 2] = s.lanternSize * (0.86 + 0.24 * easeOut);
      outIdx++;

      // Landmark completion ember motes disabled per user direction (keep only soft grounded lantern glow).
    }

    hasActiveCompletionPulse = anyActive;
    completionInstGeo.instanceCount = outIdx;
    if (outIdx > 0) {
      completionOriginAttr.needsUpdate = true;
      completionStateAttr.needsUpdate = true;
    }
    completionPulseMesh.visible = anyActive && outIdx > 0 && cityVisible;
    return anyActive;
  }

  // Per-agent Mind-Light Inference Ceremony state
  interface MindLightSlot {
    seat: string;
    awake: boolean;
    x: number;
    y: number;
    z: number;
    seed: number;
    size: number;
    dimStartSec: number;
    currentIntensity: number;
  }
  let mindLightSlots: MindLightSlot[] = [];
  let inferenceMode: InferenceStateMode = "live";
  let inferenceClockSec = 0;
  let inferenceDurationSec = 3.0;

  function syncMindLightSlots() {
    if (!frame || !graph) {
      mindLightSlots = [];
      mindInstGeo.instanceCount = 0;
      mindLightMesh.visible = false;
      return;
    }
    const plazas = arch.getDistrictPlazaAnchors();
    const prevBySeat = new Map(mindLightSlots.map((s) => [s.seat, s] as const));
    const nextSlots: MindLightSlot[] = [];
    const originArr = mindOriginAttr.array as Float32Array;
    const stateArr = mindStateAttr.array as Float32Array;
    const count = Math.min(MAX_MIND_LIGHTS, frame.agents.length);
    for (let i = 0; i < count; i++) {
      const a = frame.agents[i]!;
      const plaza = plazas.get(a.seat);
      const nodeIdx = graph.byId.get(a.seat);
      const node = nodeIdx !== undefined ? graph.nodes[nodeIdx] : undefined;
      const x = plaza ? plaza.x : (node?.x ?? 0);
      const z = plaza ? plaza.z : (node?.z ?? 0);
      const y = 6.4 + Math.min(3.2, (a.guildHallCount > 0 ? 1.4 : 0) + (a.maxHouseLevel || 1) * 0.25);
      const prev = prevBySeat.get(a.seat);
      const seed = (i * 0.6180339887) % 1;
      const size = a.guildHallCount > 0 ? 3.2 : 2.5;
      const baseIntensity = inferenceMode === "machine" ? 0.0 : a.awake ? 1.0 : 0.08;
      const currentIntensity = inferenceMode === "shutting" && prev ? prev.currentIntensity : baseIntensity;
      nextSlots.push({
        seat: a.seat,
        awake: a.awake,
        x,
        y,
        z,
        seed,
        size,
        dimStartSec: prev?.dimStartSec ?? 0,
        currentIntensity,
      });
      originArr[i * 3] = x;
      originArr[i * 3 + 1] = y;
      originArr[i * 3 + 2] = z;
      stateArr[i * 3] = currentIntensity;
      stateArr[i * 3 + 1] = seed;
      stateArr[i * 3 + 2] = size;
    }
    mindLightSlots = nextSlots;
    mindInstGeo.instanceCount = nextSlots.length;
    mindOriginAttr.needsUpdate = true;
    mindStateAttr.needsUpdate = true;
    syncDirectorRigVisibility();
  }

  function syncDirectorRigVisibility() {
    const cityVisible = (state.view === "city" || state.splitCompare) && !galleryMode;
    directorGroup.visible = cityVisible;
    // Per Directive #96: Keep ember orbs hidden in Act I ("live") & "machine" — show ONLY during the ~3s "shutting" fade!
    mindLightMesh.visible =
      cityVisible &&
      mindLightSlots.length > 0 &&
      inferenceMode === "shutting" &&
      inferenceClockSec < inferenceDurationSec + 0.45;
    completionPulseMesh.visible = cityVisible && hasActiveCompletionPulse && completionInstGeo.instanceCount > 0;
  }

  function updateInferenceCeremony(dtSec: number): boolean {
    let stillAnimating = false;
    if (inferenceMode === "shutting") {
      inferenceClockSec += dtSec;
      if (shellElForAtmosphere?.dataset.screen === "tutorial") {
        mats.setWindowPower?.(1 - Math.min(1, inferenceClockSec / inferenceDurationSec));
      }
      const stateArr = mindStateAttr.array as Float32Array;
      const fadeSpan = 0.34;
      let anyLit = false;
      for (let i = 0; i < mindLightSlots.length; i++) {
        const sl = mindLightSlots[i]!;
        const startVal = sl.awake ? 1.0 : 0.0;
        const localT = clamp((inferenceClockSec - sl.dimStartSec) / fadeSpan, 0, 1);
        const eased = 1 - localT * localT * (3 - 2 * localT);
        sl.currentIntensity = startVal * eased;
        stateArr[i * 3] = sl.currentIntensity;
        if (sl.currentIntensity > 0.004) anyLit = true;
      }
      mindStateAttr.needsUpdate = true;
      // Keep animating throughout the ceremony so carts keep gliding while minds go quiet!
      stillAnimating = anyLit || inferenceClockSec < inferenceDurationSec + 0.45;
    }
    syncDirectorRigVisibility();
    return stillAnimating;
  }

  // World Flourish Rig (ZERO particles, ZERO confetti — 1 eased architectural ring + translucent light veil <= 1.4s)
  const flourishRingGeo = new RingGeometry(0.84, 1.0, 48);
  flourishRingGeo.rotateX(-Math.PI / 2);
  const flourishRingMat = new MeshBasicMaterial({
    color: 0xf4c462,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const flourishRingMesh = new Mesh(flourishRingGeo, flourishRingMat);
  flourishRingMesh.name = "Director_FlourishRing";
  flourishRingMesh.visible = false;
  flourishRingMesh.renderOrder = 6;
  directorGroup.add(flourishRingMesh);

  const flourishVeilGeo = new CylinderGeometry(0.92, 1.0, 1.0, 32, 1, true);
  flourishVeilGeo.translate(0, 0.5, 0);
  const flourishVeilOpacityUniform = { value: 0 };
  const flourishVeilColorUniform = { value: new Color(0xf4c462) };
  const flourishVeilMat = new ShaderMaterial({
    name: "Director_FlourishVeil",
    uniforms: {
      uOpacity: flourishVeilOpacityUniform,
      uColor: flourishVeilColorUniform,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float vertical = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.28, 1.0, vUv.y));
        float a = vertical * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const flourishVeilMesh = new Mesh(flourishVeilGeo, flourishVeilMat);
  flourishVeilMesh.name = "Director_FlourishVeil";
  flourishVeilMesh.visible = false;
  flourishVeilMesh.renderOrder = 6;
  directorGroup.add(flourishVeilMesh);

  // Subtle Persistent Rivalry Leader Banner (§4d — bronze staff + crimson/gold swallowtail pennant at #1 home)
  const leaderBannerGroup = new Group();
  leaderBannerGroup.name = "Director_LeaderBanner";
  leaderBannerGroup.visible = false;
  const bannerStaffGeo = new CylinderGeometry(0.055, 0.075, 5.8, 6);
  bannerStaffGeo.translate(0, 2.9, 0);
  const bannerStaffMat = new MeshStandardMaterial({ color: 0x5c4328, roughness: 0.42, metalness: 0.65 });
  const bannerStaffMesh = new Mesh(bannerStaffGeo, bannerStaffMat);
  bannerStaffMesh.castShadow = true;
  leaderBannerGroup.add(bannerStaffMesh);

  const bannerFinialGeo = new SphereGeometry(0.15, 8, 6);
  const bannerFinialMat = new MeshStandardMaterial({ color: 0xe2ae48, roughness: 0.28, metalness: 0.85 });
  const bannerFinialMesh = new Mesh(bannerFinialGeo, bannerFinialMat);
  bannerFinialMesh.position.y = 5.85;
  leaderBannerGroup.add(bannerFinialMesh);

  const bannerClothGeo = new BufferGeometry();
  bannerClothGeo.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        0, 5.58, 0,  2.15, 5.26, 0,  0, 4.46, 0,
        2.15, 5.26, 0,  1.65, 4.92, 0,  0, 4.46, 0,
      ]),
      3,
    ),
  );
  bannerClothGeo.computeVertexNormals();
  const bannerClothMat = new MeshStandardMaterial({
    color: 0xa63429,
    emissive: 0x3a120c,
    emissiveIntensity: 0.22,
    roughness: 0.62,
    metalness: 0.08,
    side: DoubleSide,
  });
  const bannerClothMesh = new Mesh(bannerClothGeo, bannerClothMat);
  leaderBannerGroup.add(bannerClothMesh);
  directorGroup.add(leaderBannerGroup);

  interface ActiveFlourish {
    kind: FlourishKind;
    elapsedSec: number;
    durationSec: number;
    x: number;
    y: number;
    z: number;
    radius: number;
    height: number;
  }
  let activeFlourish: ActiveFlourish | null = null;
  let leaderBannerUnfurlSec = -1;
  let leaderBannerSeat: string | null = null;

  function updateFlourish(dtSec: number): boolean {
    let busy = false;
    if (activeFlourish) {
      activeFlourish.elapsedSec += dtSec;
      const t = clamp(activeFlourish.elapsedSec / activeFlourish.durationSec, 0, 1);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const bell = Math.sin(t * Math.PI);
      const rScale = activeFlourish.radius * (0.48 + 0.62 * easeOut);
      flourishRingMesh.visible = true;
      flourishRingMesh.position.set(activeFlourish.x, activeFlourish.y + 0.24, activeFlourish.z);
      flourishRingMesh.scale.set(rScale, 1, rScale);
      flourishRingMat.opacity = bell * 0.56;

      flourishVeilMesh.visible = true;
      flourishVeilMesh.position.set(activeFlourish.x, activeFlourish.y + 0.1, activeFlourish.z);
      flourishVeilMesh.scale.set(activeFlourish.radius * (0.62 + 0.22 * easeOut), activeFlourish.height * (0.45 + 0.55 * easeOut), activeFlourish.radius * (0.62 + 0.22 * easeOut));
      flourishVeilOpacityUniform.value = bell * 0.34;

      if (t >= 1) {
        activeFlourish = null;
        flourishRingMesh.visible = false;
        flourishVeilMesh.visible = false;
        flourishRingMat.opacity = 0;
        flourishVeilOpacityUniform.value = 0;
      } else {
        busy = true;
      }
    }
    if (leaderBannerUnfurlSec >= 0) {
      leaderBannerUnfurlSec += dtSec;
      const t = clamp(leaderBannerUnfurlSec / 1.15, 0, 1);
      const easeOut = 1 - Math.pow(1 - t, 3);
      bannerClothMesh.scale.set(0.08 + 0.92 * easeOut, 0.35 + 0.65 * easeOut, 1);
      if (t >= 1) {
        leaderBannerUnfurlSec = -1;
        bannerClothMesh.scale.set(1, 1, 1);
      } else {
        busy = true;
      }
    }
    return busy;
  }

  // ---------------------------------------------------------------- Studio Render Settings (Render Distance / Atmosphere / Lens / Living City)
  let renderDistancePreset: RenderDistancePreset = state.renderDistance ?? "far";
  let renderDistMult = renderDistanceMultiplier(renderDistancePreset);
  // A landing look must not overwrite the selected Explore or episode sky.
  const sceneSky = (preset?: string | null) => landingSky ?? resolveAtmospherePreset(preset);
  let atmospherePreset = sceneSky(search.get("sky") ?? state.atmospherePreset);
  let cinematicLensOn = state.cinematicLens ?? false;
  let livingCityOn = state.livingCity ?? true;
  let activeArchitecturalStyle: ArchitecturalStyleId = state.architecturalStyle ?? DEFAULT_ARCHITECTURAL_STYLE;
  let activeCrossStyleStack: CrossStyleStack | null = state.crossStyleStack
    ? { base: state.crossStyleStack.base, body: state.crossStyleStack.body, crown: state.crossStyleStack.crown }
    : null;
  let activeRoadAppearance: RoadAppearanceId = state.roadAppearance ?? DEFAULT_ROAD_APPEARANCE;
  let activeLevelOverride: number | null =
    typeof state.levelPreviewOverride === "number" && Number.isFinite(state.levelPreviewOverride)
      ? Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(state.levelPreviewOverride)))
      : null;
  let lastHoverPickTs = 0;
  let lastHoverHexId: string | null = null;
  let lastHoverBldgId: string | null = null;
  let hideHudMode = Boolean(state.hideHud);
  // NP-4: Smart render-on-demand dirty flag & render counter (skips redundant 60 FPS GPU draws when paused & settled!)
  let frameDirty = true;
  let renderCount = 0;
  let idleSkippedFrames = 0;
  let wasIdlePaused = false;
  function markFrameDirty() {
    frameDirty = true;
  }

  function syncRoadsToMotion() {
    const effectiveCityLevel =
      activeLevelOverride !== null
        ? activeLevelOverride
        : (frame?.cityTierLevel ?? null);
    motion.setRoadAppearance(activeRoadAppearance, "rotunda_arcade", effectiveCityLevel);
  }

  function syncResolvedSelectedBuilding() {
    const prev = state.selectedBuilding;
    if (!prev) return;
    const resolved = arch.getResolvedSelectedBuilding();
    const changed =
      !resolved ||
      resolved.id !== prev.id ||
      resolved.level !== prev.level ||
      resolved.tierLabel !== prev.tierLabel ||
      resolved.footprintHalfW !== prev.footprintHalfW ||
      resolved.footprintHalfD !== prev.footprintHalfD ||
      Math.hypot(resolved.worldPos[0] - prev.worldPos[0], resolved.worldPos[2] - prev.worldPos[2]) > 0.05;
    if (changed) {
      state = { ...state, selectedBuilding: resolved };
      callbacks.onSelectBuilding?.(resolved);
    }
  }

  function syncPhotoModeHidden() {
    const hidden = hideHudMode || Boolean(state.cinema) || Boolean(episodeCues?.roleGroups?.length);
    arch.setHighlightsHidden(hidden);
    (motion as { setHideHud?: (h: boolean) => void }).setHideHud?.(hidden);
    if (hidden) {
      motion.setHoveredHex(null, null);
      arch.setHoveredBuilding(null);
    }
  }

  function applyArchitecturalStyle(style: ArchitecturalStyleId) {
    activeArchitecturalStyle = style;
    arch.setArchitecturalStyle(style);
    syncResolvedSelectedBuilding();
    living.setSteampunkSteamAnchors(arch.getSteampunkSteamAnchors());
    syncRoadsToMotion();
    shadowDirty = true;
    markFrameDirty();
    emitProjectedLabels();
  }

  function applyCrossStyleStack(stack: CrossStyleStack | null) {
    activeCrossStyleStack = stack ? { base: stack.base, body: stack.body, crown: stack.crown } : null;
    arch.setCrossStyleStack(activeCrossStyleStack);
    syncResolvedSelectedBuilding();
    living.setSteampunkSteamAnchors(arch.getSteampunkSteamAnchors());
    shadowDirty = true;
    markFrameDirty();
    emitProjectedLabels();
  }

  function applyRoadAppearance(road: RoadAppearanceId) {
    activeRoadAppearance = road;
    syncRoadsToMotion();
    markFrameDirty();
  }

  function applyLevelPreviewOverride(level: number | null) {
    const next =
      typeof level === "number" && Number.isFinite(level)
        ? Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)))
        : null;
    activeLevelOverride = next;
    arch.setLevelPreviewOverride(next);
    syncResolvedSelectedBuilding();
    motion.setLevelPreviewOverride(next);
    if (frame) riverfront.setBeacon(arch.getHarborBerthAnchor(),next ?? frame.cityTierLevel ?? frame.castle.level,arch.getHarborPharosWorldPos());
    living.setSteampunkSteamAnchors(arch.getSteampunkSteamAnchors());
    syncRoadsToMotion();
    shadowDirty = true;
    markFrameDirty();
    emitProjectedLabels();
    emitSpeechBubbles();
  }

  if (state.levelPreviewOverride !== undefined && state.levelPreviewOverride !== null) {
    arch.setLevelPreviewOverride(activeLevelOverride);
    motion.setLevelPreviewOverride(activeLevelOverride);
  }
  if (state.architecturalStyle && state.architecturalStyle !== DEFAULT_ARCHITECTURAL_STYLE) {
    arch.setArchitecturalStyle(activeArchitecturalStyle);
  }
  if (activeCrossStyleStack) {
    arch.setCrossStyleStack(activeCrossStyleStack);
  }
  syncRoadsToMotion();
  let fogDistScale = 1;
  let fogBaseDensity = 0.0003;
  let fogWrittenDensity = -1;
  let shadowCoverageScale = 1;

  /** Re-applies the render-distance fog scale on top of whatever base density the active lighting path wrote (§1.3 item 3). */
  function syncFogDistance() {
    const fog = scene.fog as { density?: number } | null;
    if (!fog || typeof fog.density !== "number") return;
    if (fog.density !== fogWrittenDensity) fogBaseDensity = fog.density;
    const next = computeEffectiveFogDensity(fogBaseDensity, fogDistScale, graphics.haze);
    fog.density = next;
    fogWrittenDensity = next;
  }

  // Optional `?gallery=assets|workshops|extractors` sunlit 3/4 Contact Sheet showcase for instant visual self-review!
  const galleryMode = new URLSearchParams(window.location.search).get("gallery");
  let galleryGroup: Group | null = null;
  let galleryGeoToDispose: PlaneGeometry | null = null;
  if (galleryMode === "assets" || galleryMode === "workshops" || galleryMode === "extractors") {
    arch.group.visible = false;
    motion.group.visible = false;
    living.setEnabled(false);
    harborShips.setVisible(false);
    agentChars.setVisible(false);
    galleryGroup = new Group();
    galleryGroup.name = "AssetContactSheetGallery";

    galleryGeoToDispose = new PlaneGeometry(420, 420);
    galleryGeoToDispose.rotateX(-Math.PI / 2);
    const floor = new Mesh(galleryGeoToDispose, mats.hexGroundMat);
    floor.position.y = -0.02;
    floor.receiveShadow = true;
    galleryGroup.add(floor);

    const workshopKeys: (keyof AssetRegistry)[] = [
      "houseL1", "houseL2", "houseL3", "houseL4", "greatHouse",
      "urbanRowHouses", "urbanMarketArcade", "imperialRowInsula",
      "urbanQuarterBlock", "imperialQuarterBlock",
      "guildHallL1", "guildHallL2", "guildHallL3",
      "megaResidential", "megaWorkshop", "megaExtractor", "megaGuild",
      "citadelResidential", "citadelWorkshop", "citadelExtractor", "citadelGuild", "apexZiggurat",
      "bakeryL1", "bakeryL2", "bakeryL3",
      "weaveryL1", "weaveryL2", "weaveryL3",
      "kilnL1", "kilnL2", "kilnL3",
      "joineryL1", "joineryL2", "joineryL3",
      "wineryL1", "wineryL2", "wineryL3",
      "constructionSmall", "constructionLarge",
    ];
    const extractorKeys: (keyof AssetRegistry)[] = [
      "farmL1", "farmL2", "farmL3",
      "flaxFieldL1", "flaxFieldL2", "flaxFieldL3",
      "clayPitL1", "clayPitL2", "clayPitL3",
      "woodlotL1", "woodlotL2", "woodlotL3",
      "castle", "castleL3", "harbor",
      "monumentMarket", "monumentTavern", "monumentTownHall", "monumentChurch", "monumentTemple", "monumentWatchtower",
      "bridgeArch",
      "decorParkGarden", "decorFountainPlaza", "decorGazebo", "decorStatuePlinth",
      "decorAqueductArch", "decorAqueductCistern", "decorStreetLamp", "decorMarketStall", "riverBarge",
      "cartWood", "cartTimber", "cartBricks", "cartGrain", "cartWine", "cartBread", "cartCloth",
      "walkerHorseRider", "walkerPeasant", "walkerArtisan", "walkerScholar", "walkerNoble",
      "ruralOrchardPlot", "ruralWheatPatch", "riverReeds",
      "agentMeeple", "treeCypress", "treeBroadleaf", "rockOutcrop", "stockpileYard", "warehouse",
    ];
    const keys =
      galleryMode === "workshops"
        ? workshopKeys
        : galleryMode === "extractors"
          ? extractorKeys
          : [...workshopKeys, ...extractorKeys];

    const cols = galleryMode === "assets" ? 10 : 6;
    const spacing = 16.5;
    const rows = Math.ceil(keys.length / cols);
    const m4 = new Matrix4();
    const col = new Color();

    keys.forEach((key, idx) => {
      const bundle = assets[key];
      const gx = (idx % cols - (cols - 1) * 0.5) * spacing;
      const gz = (Math.floor(idx / cols) - (rows - 1) * 0.5) * spacing;
      const roofHex = MUTED_ROOF_PALETTE[idx % MUTED_ROOF_PALETTE.length]!;
      m4.makeTranslation(gx, 0, gz);

      const bodyIm = new InstancedMesh(bundle.body, mats.assetBodyMat, 1);
      bodyIm.setMatrixAt(0, m4);
      bodyIm.setColorAt(0, col.setHex(0xffffff));
      bodyIm.castShadow = true;
      bodyIm.receiveShadow = true;
      galleryGroup!.add(bodyIm);

      if (bundle.roof) {
        const roofIm = new InstancedMesh(bundle.roof, mats.assetRoofMat, 1);
        roofIm.setMatrixAt(0, m4);
        roofIm.setColorAt(0, col.setHex(roofHex));
        roofIm.castShadow = true;
        roofIm.receiveShadow = true;
        galleryGroup!.add(roofIm);
      }
      if (bundle.animated) {
        const [px, py, pz] = bundle.animated.pivot;
        const animIm = new InstancedMesh(bundle.animated.geometry, mats.assetBodyMat, 1);
        m4.makeTranslation(gx + px, py, gz + pz);
        animIm.setMatrixAt(0, m4);
        animIm.setColorAt(0, col.setHex(0xffffff));
        animIm.castShadow = true;
        galleryGroup!.add(animIm);
      }
    });
    scene.add(galleryGroup);
  }

  // Capture true scene draw calls & triangles right after RenderPass (before bloom/output passes!)
  let lastSceneDrawCalls = 0;
  let lastSceneTriangles = 0;
  const firstPass = lighting.composer.passes[0];
  if (firstPass) {
    const origRender = firstPass.render.bind(firstPass);
    firstPass.render = (r, writeBuf, readBuf, deltaTime, maskActive) => {
      r.info.reset();
      origRender(r, writeBuf, readBuf, deltaTime, maskActive);
      lastSceneDrawCalls = r.info.render.calls;
      lastSceneTriangles = r.info.render.triangles;
    };
  }

  // ---------------------------------------------------------------- Cities: Skylines Camera Controller
  const target = new Vector3(0, MIN_TARGET_Y, 0);
  const desiredTarget = new Vector3(0, MIN_TARGET_Y, 0);
  let returning=false;
  let journey: {
    origin:{target:Vector3; pitch:number; dist:number; yaw:number};
    elapsed:number;
    obstacles: ReturnType<typeof arch.getBuildingRoadFootprints>;
    id: string;
    ship: number|null;
    moving: boolean;
    report: (progress: number | null, queued: boolean) => void;
    lastPercent: number;
  } | null = null;
  function stopJourney(restore=true) {
    const previous=journey;
    journey=null;
    if (previous && restore) {
      const o=previous.origin;
      desiredTarget.copy(o.target);
      desiredDist=o.dist;
      desiredYaw=o.yaw;
      desiredPitch=o.pitch;
      returning=true;
      markFrameDirty();
    }
    previous?.report(null,false);
  }
  function watchJourney(id: string, report: (progress: number | null, queued: boolean) => void) {
    stopJourney(false);
    const ship=id.startsWith("barge/") ? Number(id.slice(6)) : null;
    const boat=ship===null ? null : harborShips.observe(ship);
    if(ship!==null && (!boat || state.view!=="city"))return false;
    const at = boat ? {...boat,queued:false} : motion.journeyTarget(id);
    if (!at || state.playing || (ship===null && state.selectedCartId!==id) || state.splitCompare ||
      (state.view!=="city" && state.view!=="trade"))return false;
    returning=false;
    const origin={target:target.clone(),dist,pitch,yaw};
    journey={id,ship,origin,elapsed:0,moving:!at.queued,report,lastPercent:-1,obstacles:arch.getBuildingRoadFootprints()};
    desiredDist=state.view==="trade"?32:37;
    if (boat) {
      desiredTarget.set(boat.x,1,boat.z);
      desiredDist=29; desiredPitch=.63;
      desiredYaw=Math.round(yaw/Math.PI)*Math.PI+.27;
    } else frameShipment(at);
    markFrameDirty();
    return true;
  }
  function frameShipment(at:{x:number;z:number}) {
    if (!journey) return;
    // Keep north stable through a turn. In the camera-facing corridor the
    // nearest roof edge gives a lower bound for a clear viewing angle.
    const s=Math.sin(desiredYaw),c=Math.cos(desiredYaw);
    const shift=state.view==="trade" ? 1.25 : 0;
    desiredTarget.set(at.x-c*shift,1.15,at.z+s*shift);
    let angle=.84;
    for(const block of journey.obstacles){
      const dx=block.x-at.x,dz=block.z-at.z;
      const forward=dx*s+dz*c;
      if(forward<=0 || forward>30 || !block.height)continue;
      const a=block.yaw-desiredYaw;
      const u=Math.abs(Math.cos(a)), v=Math.abs(Math.sin(a));
      const lateral=dx*c-dz*s;
      if(Math.abs(lateral)>1.65+block.halfW*u+block.halfD*v)continue;
      const depth=Math.max(1.5,forward-block.halfW*v-block.halfD*u);
      angle=Math.max(angle,Math.atan2(block.height+.75,depth));
    }
    desiredPitch=Math.min(1.18,angle);
  }
  const _lookAtPt = new Vector3();
  const lastShadowTarget = new Vector3(1e6, 0, 1e6);
  let lastShadowDist = -1;
  let lastShadowAlt = -1;
  let lastLodTier: ZoomTier = "district";
  let lastLodTierSwitchMs = 0;
  const lastLodCamPos = new Vector3(1e6, 1e6, 1e6);
  let lastLodFov = -1;
  let lastLodMult = -1;
  function detectZoomTierHysteresis(altitude: number, prev: ZoomTier): ZoomTier {
    // ±15% deadband prevents street <-> district <-> macro oscillation near 95m / 175m
    if (prev === "street") {
      if (altitude >= 201.25) return "macro";
      if (altitude >= 109.25) return "district";
      return "street";
    }
    if (prev === "district") {
      if (altitude < 80.75) return "street";
      if (altitude >= 201.25) return "macro";
      return "district";
    }
    // macro
    if (altitude < 80.75) return "street";
    if (altitude < 148.75) return "district";
    return "macro";
  }
  let shadowDirty = true;
  let followupSun=false;
  // A run switch draws the new city first and builds its waterfront and particles just after.
  let followupWorld: (() => void) | null = null;
  const lastShadowCamPos = new Vector3(1e6, 0, 1e6);
  let lastShadowCamMoveMs = 0;
  let yaw = 0.56;
  let desiredYaw = 0.56;
  let pitch = 0.62; // ~35.5 deg daylight Caesar III / Cities: Skylines angle
  let desiredPitch = 0.62;
  let dist = 215;
  let desiredDist = 215;
  let hasInitialCameraFramed = false;
  const initialPose = search.get("pose")?.split(",").map(Number);
  let cameraDirty = true;
  const momentum = new Float64Array(6);
  // Exact critically damped response. Retain velocity through successive
  // wheel ticks and pointer events even on a variable-refresh display.
  function coast(axis:number,current:number,goal:number,dt:number,rate:number) {
    const x=current-goal;
    const c=momentum[axis]!+x*rate;
    const decay=Math.exp(-rate*dt);
    momentum[axis]=(momentum[axis]!-c*rate*dt)*decay;
    return goal+(x+c*dt)*decay;
  }
  let overlaysDirty = true;
  let aqueductVisDirty = true;
  let cachedAqueductVis: ReturnType<typeof arch.getAqueductVisibility> | null = null;
  let machineEraState: MachineEraVisualState = { active: false, progress: 0, regime: "none", gainRatio: 1 };
  let lastSunElevKey = -1;

  function syncSunPositionForTarget() {
    // Slightly lower sun elevation during D250 golden-hour sunset (`p ≈ 0.5`) so buildings cast unmistakable long golden-hour shadows!
    let sunsetBell = 0;
    if (
      machineEraState.active &&
      machineEraState.regime !== "stalled" &&
      machineEraState.regime !== "reversal" &&
      machineEraState.regime !== "incomplete" &&
      machineEraState.regime !== "undefined"
    ) {
      const p = clamp(machineEraState.progress, 0, 1);
      sunsetBell = Math.sin(p * Math.PI); // Peaks cleanly at p = 0.5 (D250)!
    }
    let sunX = 175 + sunsetBell * 52;
    let sunY = 235 - sunsetBell * 112;
    let sunZ = 135 + sunsetBell * 28;
    if (!machineEraState.active && (state.view === "city" || state.splitCompare)) {
      // Act I: Studio atmosphere preset drives sun elevation (golden hour = low sculptural sun & long crisp shadows!)
      if (dawnCut?.start === null) {
        ({ x: sunX, y: sunY, z: sunZ } = dawnCut.sunOffset);
      } else {
        [sunX, sunY, sunZ] = atmospherePalette(atmospherePreset).sunOffset;
      }
    }
    // Astra R1: Decouple shadow-frustum clearance from artistic sun elevation!
    // Scale the light distance uniformly along the SAME artistic ray so tall towers cast magnificent long shadows
    // without ever lifting the sun angle or shifting apparent time of day.
    const sunDir = lighting.skyUniforms.uSunDir.value.set(sunX, sunY, sunZ).normalize();
    let rayScale = 1.0;
    const skyline = arch.getSkylineBounds();
    if (skyline.maxHeight > 18) {
      const neededY = skyline.maxHeight * 2.1 + 92;
      if (neededY > sunY) {
        rayScale = clamp(neededY / Math.max(36, sunY), 1.0, 2.8);
      }
    }
    // Sprint 5 (W8): Snap directional shadow light target to the shadow-map texel grid in light space
    // so every shadow bake shifts by an exact integer number of shadow texels (zero edge shimmer/crawl).
    const shadowMapW = Math.max(256, lighting.sunLight.shadow.mapSize.width || 1024);
    const curShadowExt = Math.max(45, Math.abs(lighting.sunLight.shadow.camera.right - lighting.sunLight.shadow.camera.left) * 0.5);
    const texelSize = (2 * curShadowExt) / shadowMapW;
    _sunRight.crossVectors(_worldUp, sunDir);
    if (_sunRight.lengthSq() < 1e-6) {
      _sunRight.set(1, 0, 0);
    } else {
      _sunRight.normalize();
    }
    _sunUp.crossVectors(sunDir, _sunRight).normalize();
    const uSnap = Math.round((target.x * _sunRight.x + target.z * _sunRight.z) / texelSize) * texelSize;
    const vSnap = Math.round((target.x * _sunUp.x + target.z * _sunUp.z) / texelSize) * texelSize;
    const wProj = target.x * sunDir.x + target.z * sunDir.z;
    const snapX = _sunRight.x * uSnap + _sunUp.x * vSnap + sunDir.x * wProj;
    const snapY = _sunRight.y * uSnap + _sunUp.y * vSnap + sunDir.y * wProj;
    const snapZ = _sunRight.z * uSnap + _sunUp.z * vSnap + sunDir.z * wProj;
    lighting.sunLight.position.set(
      snapX + sunX * rayScale,
      snapY + sunY * rayScale,
      snapZ + sunZ * rayScale,
    );
    lighting.sunLight.target.position.set(snapX, snapY, snapZ);
    lighting.sunLight.target.updateMatrixWorld();
    // Synchronize river water sun-glint direction directly with the live scene sun across all presets & Machine Era!
    (mats as { setSunDirection?: (dir: Vector3) => void }).setSunDirection?.(sunDir);
    const qKey = Math.round(sunY * rayScale) * 31 + Math.round(sunDir.y * 1000);
    if (qKey !== lastSunElevKey) {
      lastSunElevKey = qKey;
      shadowDirty = true;
    }
  }

  function desiredShadowExtent(): number {
    const skyline = arch.getSkylineBounds();
    const tallPad = skyline.maxHeight > 18 ? skyline.maxHeight * 1.55 : 0;
    let raw = (dist * 0.92 + tallPad) * shadowCoverageScale;
    if (graph) {
      // Never spread the shadow map past the built city: overview texels stay on buildings and monuments.
      // The 1.12 covers the rounding of the quantized steps, which can go down.
      const cityReach = graph.cityExtentRadius + Math.hypot(target.x, target.z) + tallPad + 14;
      raw = Math.min(raw, cityReach * 1.12);
    }
    return quantizeShadowExtent(raw, 85, 680 * shadowCoverageScale);
  }

  function syncCameraFromSpherical() {
    target.y = Math.max(MIN_TARGET_Y, target.y);
    desiredTarget.y = Math.max(MIN_TARGET_Y, desiredTarget.y);
    const horiz = Math.cos(pitch) * dist;
    const camX = target.x + Math.sin(yaw) * horiz;
    const camZ = target.z + Math.cos(yaw) * horiz;
    // Keep extreme zoom-in clear of the central Citadel roof/dome envelope without limiting street or caravan views (J2-02).
    let floorY = MIN_CAMERA_Y;
    const cn = graph?.nodes[0];
    if (cn && clockMode !== "fixed") {
      const dCitadel = Math.hypot(camX - cn.x, camZ - cn.z);
      const castleRoof = arch.getCastleCrownY();
      if (castleRoof > 6 && dCitadel < 14.5) {
        const t = clamp((14.5 - dCitadel) / 5.5, 0, 1);
        const smooth = t * t * (3 - 2 * t);
        floorY = Math.max(floorY, MIN_CAMERA_Y + smooth * Math.max(0, castleRoof + 3.2 - MIN_CAMERA_Y));
      }
    }
    const alt = Math.max(floorY, target.y + Math.sin(pitch) * dist);
    camera.position.set(camX, alt, camZ);
    // Smooth horizon gaze lift ONLY when tilted low (< ~15° elevation) so sweeping down to 86° frames a dramatic skyline + huge cloud sky!
    // Preserves 100% identical framing at all standard presets (`street` 0.44, `macro` 0.48, `district` 0.60).
    const lowTiltT = clamp((0.26 - pitch) / Math.max(0.001, 0.26 - MIN_PITCH), 0, 1);
    const skyLookLift = lowTiltT * lowTiltT * clamp(dist * 0.16, 4, 24) * Math.min(1, (dist-MIN_DIST)/(24-MIN_DIST));
    _lookAtPt.set(target.x, target.y + skyLookLift, target.z);
    camera.lookAt(_lookAtPt);
    camera.updateMatrixWorld();
    // Keep photographic cloud skybox centered on camera XZ so horizon haze never drifts when panning across the valley!
    lighting.skyDome.position.set(camera.position.x, 0, camera.position.z);

    // Dynamic altitude-scaled near plane + smooth telephoto overview FOV (44° street <60m -> 35° overview >175m)
    const desiredNear = Math.max(Math.min(1.4, dist * 0.055), alt * 0.025);
    const fovT = clamp((alt - 60) / (175 - 60), 0, 1);
    // The full governor spread needs the wide lens supplied by the role shot.
    const shotLens = episodeCues?.roleGroups?.length || (episodeScoreDay != null && state.view === "score");
    const desiredFov = shotLens ? camera.fov : 44 - 9 * (fovT * fovT * (3 - 2 * fovT));
    if (Math.abs(camera.near - desiredNear) > 0.15 || Math.abs(camera.fov - desiredFov) > 0.25) {
      camera.near = desiredNear;
      if (Math.abs(camera.fov - desiredFov) > 0.25) camera.fov = desiredFov;
      camera.updateProjectionMatrix();
    }

    // Sprint 5 (W8): Texel-snapped target, 1.25x quantized shadow extent, and deferred shadow bakes during camera motion
    // (bake immediately only when target exits central 60% of covered box; otherwise bake 120ms after motion settles).
    const prevLodTier = lastLodTier;
    const rawTier = detectZoomTierHysteresis(alt, prevLodTier);
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const tier =
      rawTier !== prevLodTier && lastLodTierSwitchMs > 0 && nowMs - lastLodTierSwitchMs < 2000 && clockMode !== "fixed" && renderTier !== "cinema_4k"
        ? prevLodTier
        : rawTier;
    if (tier !== prevLodTier) lastLodTierSwitchMs = nowMs;
    const curShadowExt = Math.max(85, Math.abs(lighting.sunLight.shadow.camera.right - lighting.sunLight.shadow.camera.left) * 0.5);
    const desiredShadowExt = desiredShadowExtent();
    const centralRadius = curShadowExt * 0.60;
    const leftCentralBox =
      lastShadowDist < 0 ||
      Math.abs(target.x - lastShadowTarget.x) > centralRadius ||
      Math.abs(target.z - lastShadowTarget.z) > centralRadius;
    const extentChanged = Math.abs(desiredShadowExt - curShadowExt) > 1.0;
    const targetShifted = lastShadowTarget.distanceToSquared(target) > 16;
    // A host page flies the camera with `setCameraPose`, which leaves no drag, key or shot behind.
    const cameraMoved = camera.position.distanceToSquared(lastShadowCamPos) > 1e-4;
    const gliding = cameraMoved && nowMs - lastShadowCamMoveMs < 100;
    if (cameraMoved) {
      lastShadowCamPos.copy(camera.position);
      lastShadowCamMoveMs = nowMs;
    }
    const isCameraActivelyMoving =
      gliding ||
      dragMode !== "none" ||
      keys.size > 0 ||
      activeShot !== null ||
      Math.abs(desiredDist - dist) > 0.5 ||
      target.distanceToSquared(desiredTarget) > 0.05;

    lastLodTier = tier;
    if (
      leftCentralBox ||
      clockMode === "fixed" ||
      renderTier === "cinema_4k" ||
      (!isCameraActivelyMoving && (extentChanged || targetShifted))
    ) {
      if (shadowSettleTimer !== null) {
        clearTimeout(shadowSettleTimer);
        shadowSettleTimer = null;
      }
      lastShadowTarget.copy(target);
      lastShadowDist = dist;
      lastShadowAlt = alt;
      lighting.setShadowExtent(desiredShadowExt);
      syncSunPositionForTarget();
      shadowDirty = true;
    } else if (extentChanged || targetShifted) {
      if (shadowSettleTimer !== null) clearTimeout(shadowSettleTimer);
      shadowSettleTimer = setTimeout(() => {
        shadowSettleTimer = null;
        if (disposed || graphics.shadows === "off") return;
        const ext = desiredShadowExtent();
        lastShadowTarget.copy(target);
        lastShadowDist = dist;
        lastShadowAlt = camera.position.y;
        lighting.setShadowExtent(ext);
        syncSunPositionForTarget();
        shadowDirty = true;
        markFrameDirty();
      }, 120);
    }

    // Drive 3-Tier Zoom-Out Map Simplification (`Close < 95`, `Mid 95..280`, `Macro >= 280`) + Street Per-Bucket Distance LOD
    // B7 Overview Budget: keep close street/district views at full `renderDistMult`, but smoothly taper the multiplier
    // back to 1.0 between dist 180..260 so wide overview shots cull tiny L1–L4 detail props/decor/walkers (`<= 900k tris`).
    const overviewTaperT = clamp((dist - 180) / 80, 0, 1);
    const overviewSmooth = overviewTaperT * overviewTaperT * (3 - 2 * overviewTaperT);
    const effectiveLodMult =
      renderTier === "cinema_4k" || renderDistancePreset === "ultra"
        ? renderDistMult
        : renderDistMult + (1.0 - renderDistMult) * overviewSmooth;
    const detailLodAlt = alt * (renderDistMult / Math.max(0.4, effectiveLodMult));
    const camMovedSq = camera.position.distanceToSquared(lastLodCamPos);
    const fovDelta = Math.abs(camera.fov - lastLodFov);
    const multDelta = Math.abs(effectiveLodMult - lastLodMult);
    if (camMovedSq >= 0.25 || fovDelta >= 0.25 || multDelta >= 0.02 || tier !== prevLodTier || clockMode === "fixed" || renderTier === "cinema_4k") {
      lastLodCamPos.copy(camera.position);
      lastLodFov = camera.fov;
      lastLodMult = effectiveLodMult;
      arch.setCameraFocus(target.x, target.z);
      arch.setLodAltitude(detailLodAlt);
      motion.setLodAltitude(alt / Math.max(0.4, effectiveLodMult));
      riverfront.setLodAltitude?.(detailLodAlt / renderDistMult);
      harborShips.setLodAltitude(alt, effectiveLodMult);
      agentChars.setLodAltitude(alt, effectiveLodMult);
    }
    living.setCameraState(target.x, target.z, alt);
    cameraDirty = false;
    overlaysDirty = true;
    // Sprint 5 (P10): Only recompute aqueduct visibility when altitude tier changes (not every camera step).
    if (tier !== prevLodTier) aqueductVisDirty = true;
    markFrameDirty();
  }

  // ---------------------------------------------------------------- Director Shot, User-Input Yield & World Anchors (§5)
  interface ActiveDirectShot {
    startTarget: Vector3;
    endTarget: Vector3;
    startDist: number;
    endDist: number;
    startYaw: number;
    endYaw: number;
    startPitch: number;
    endPitch: number;
    elapsedMs: number;
    durationMs: number;
    orbitRadPerSec: number;
    resolve: () => void;
  }
  let activeShot: ActiveDirectShot | null = null;
  let shotOrbitRadPerSec = 0;
  let autoCameraEnabled = false;
  let autoCameraFeedDriven = false;
  let autoCameraOrbitAccumRad = 0;
  let autoCameraNextShotAtMs = 0;
  let autoCameraStep = 0;
  let followCaravanActive = false;
  let followCaravanId: string | null = null;
  const userCameraInputListeners = new Set<() => void>();

  function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  }

  function cancelDirectShot() {
    cancelDawnMatchCut();
    shotOrbitRadPerSec = 0;
    if (activeShot) {
      const done = activeShot.resolve;
      activeShot = null;
      done();
    }
  }

  function onUserCameraInput(cb: () => void): () => void {
    userCameraInputListeners.add(cb);
    return () => {
      userCameraInputListeners.delete(cb);
    };
  }

  function setAutoCamera(enabled: boolean, opts?: { feedDriven?: boolean }) {
    const next = Boolean(enabled);
    const changed = autoCameraEnabled !== next;
    autoCameraEnabled = next;
    if (!next) {
      autoCameraFeedDriven = false;
      autoCameraOrbitAccumRad = 0;
      followCaravanActive = false;
      followCaravanId = null;
      cancelDirectShot();
      shotOrbitRadPerSec = 0;
      autoCameraNextShotAtMs = 0;
    } else {
      stopJourney(false);
      followCaravanActive = false;
      followCaravanId = null;
      autoCameraOrbitAccumRad = 0;
      autoCameraNextShotAtMs = 0;
      autoCameraFeedDriven = Boolean(opts?.feedDriven);
      if (!autoCameraFeedDriven) {
        stepDocumentaryCamera();
      }
    }
    if (changed) {
      callbacks.onAutoCameraChange?.(autoCameraEnabled);
    }
    markFrameDirty();
  }

  function notifyUserCameraInput() {
    followCaravanActive = false;
    followCaravanId = null;
    if (autoCameraEnabled) {
      autoCameraEnabled = false;
      autoCameraFeedDriven = false;
      autoCameraOrbitAccumRad = 0;
      autoCameraNextShotAtMs = 0;
      callbacks.onAutoCameraChange?.(false);
    }
    cancelDirectShot();
    cancelLensPitchTween(true);
    for (const cb of userCameraInputListeners) {
      try {
        cb();
      } catch {
        /* isolate listener error */
      }
    }
  }

  function setWalkPose(tx: number, ty: number, tz: number, distance: number, yawDeg: number, pitchDeg: number): void {
    cancelLensPitchTween(true);
    stopJourney(false);
    cancelDirectShot();
    returning = false;
    momentum.fill(0);
    const limit = cameraTargetLimit();
    const nx = clamp(Number.isFinite(tx) ? tx : 0, -limit, limit);
    const ny = Math.max(MIN_TARGET_Y, Number.isFinite(ty) ? ty : MIN_TARGET_Y);
    const nz = clamp(Number.isFinite(tz) ? tz : 0, -limit, limit);
    const nd = clamp(Number.isFinite(distance) ? distance : dist, MIN_DIST, MAX_DIST);
    const np = clamp(((Number.isFinite(pitchDeg) ? pitchDeg : (pitch * 180) / Math.PI) * Math.PI) / 180, MIN_PITCH, MAX_PITCH);
    const rawYaw = ((Number.isFinite(yawDeg) ? yawDeg : (yaw * 180) / Math.PI) * Math.PI) / 180;
    const nyaw = yaw + Math.atan2(Math.sin(rawYaw - yaw), Math.cos(rawYaw - yaw));
    target.set(nx, ny, nz);
    desiredTarget.set(nx, ny, nz);
    dist = desiredDist = nd;
    pitch = desiredPitch = np;
    yaw = desiredYaw = nyaw;
    shotOrbitRadPerSec = 0;
    syncCameraFromSpherical();
    markFrameDirty();
  }

  function directShot(opts: DirectShotOptions): Promise<void> {
    cancelLensPitchTween(true);
    // Home's ambient drift also starts on reveal. Give the first composition its full six seconds.
    if (dawnCut && opts.orbitDegPerSec && screenFromSearch(location.search) === "home") return Promise.resolve();
    stopJourney(false);
    cancelDirectShot();
    returning = false;
    momentum.fill(0);

    const limit = cameraTargetLimit();
    const endTarget = new Vector3(
      clamp(Number.isFinite(opts.target[0]) ? opts.target[0] : 0, -limit, limit),
      Math.max(MIN_TARGET_Y, Number.isFinite(opts.target[1]) ? opts.target[1] : MIN_TARGET_Y),
      clamp(Number.isFinite(opts.target[2]) ? opts.target[2] : 0, -limit, limit),
    );
    const endDist = clamp(Number.isFinite(opts.distance) ? opts.distance : dist, MIN_DIST, MAX_DIST);
    const endPitch = clamp(
      ((Number.isFinite(opts.pitchDeg) ? opts.pitchDeg : (pitch * 180) / Math.PI) * Math.PI) / 180,
      MIN_PITCH,
      MAX_PITCH,
    );
    const rawYaw = ((Number.isFinite(opts.yawDeg) ? opts.yawDeg : (yaw * 180) / Math.PI) * Math.PI) / 180;
    // Shortest angular delta prevents gimbal flips / full-circle spins
    const yawDelta = Math.atan2(Math.sin(rawYaw - yaw), Math.cos(rawYaw - yaw));
    const endYaw = yaw + yawDelta;

    const reduced = prefersReducedMotion();
    const rawDuration = Number.isFinite(opts.durationMs) ? opts.durationMs : 1800;
    const isCut = opts.ease === "cut" || reduced;
    const durationMs = isCut ? Math.min(Math.max(0, rawDuration), 400) : clamp(rawDuration, 16, 12000);
    const orbitRadPerSec = reduced
      ? 0
      : ((Number.isFinite(opts.orbitDegPerSec) ? opts.orbitDegPerSec! : 0) * Math.PI) / 180;

    if (durationMs <= 16) {
      target.copy(endTarget);
      desiredTarget.copy(endTarget);
      dist = desiredDist = endDist;
      pitch = desiredPitch = endPitch;
      yaw = desiredYaw = endYaw;
      shotOrbitRadPerSec = orbitRadPerSec;
      syncCameraFromSpherical();
      markFrameDirty();
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      activeShot = {
        startTarget: target.clone(),
        endTarget,
        startDist: dist,
        endDist,
        startYaw: yaw,
        endYaw,
        startPitch: pitch,
        endPitch,
        elapsedMs: 0,
        durationMs,
        orbitRadPerSec,
        resolve,
      };
      markFrameDirty();
    });
  }

  function getSeatAnchor(seat: string): WorldAnchor | null {
    if (!graph) return null;
    const plaza = arch.getDistrictPlazaAnchors().get(seat);
    if (plaza) {
      return { pos: [plaza.x, 2.0, plaza.z], radius: 16 };
    }
    const idx = graph.byId.get(seat);
    if (idx === undefined) return null;
    const node = graph.nodes[idx];
    if (!node) return null;
    return { pos: [node.x, 2.0, node.z], radius: 16 };
  }

  function getCastleAnchor(): WorldAnchor | null {
    if (!graph) return null;
    const cn = graph.nodes[0];
    const cx = cn ? cn.x : graph.castleForum.cx;
    const cz = cn ? cn.z : graph.castleForum.cz;
    const crownY = arch.getCastleCrownY();
    return { pos: [cx, clamp(crownY * 0.35, 2.0, 18.0), cz], radius: 26 };
  }

  function getHarborWorldPos(): { x: number; y: number; z: number } | null {
    const berth = arch.getHarborBerthAnchor();
    if (berth && Number.isFinite(berth.x) && Number.isFinite(berth.z)) {
      return { x: berth.x, y: 2.0, z: berth.z };
    }
    if (graph?.harborPos && Number.isFinite(graph.harborPos.x) && Number.isFinite(graph.harborPos.z)) {
      return { x: graph.harborPos.x, y: 2.0, z: graph.harborPos.z };
    }
    return null;
  }

  function getMonumentAnchor(name: string): WorldAnchor | null {
    if (!graph) return null;
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const want = norm(name || "");
    if (want === "harbor") {
      const hp = getHarborWorldPos();
      return hp ? { pos: [hp.x, hp.y, hp.z], radius: 34 } : null;
    }
    const anchors = arch.getEconomicBuildingAnchors();
    let best: (typeof anchors)[number] | null = null;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i]!;
      if (a.kind !== "monument" || !a.monumentName) continue;
      const got = norm(a.monumentName);
      if (want && got === want) {
        best = a;
        break;
      }
      if (!best && want && (got.includes(want) || want.includes(got))) {
        best = a;
      }
    }
    if (best) {
      return {
        pos: [best.x, 3.0, best.z],
        radius: Math.max(12, Math.hypot(best.halfW || 4, best.halfD || 4) * 2.5),
      };
    }
    return getCastleAnchor();
  }

  function setInferenceState(mode: InferenceStateMode, opts?: InferenceStateOptions) {
    inferenceMode = mode;
    mats.setWindowPower?.(mode === "machine" && shellElForAtmosphere?.dataset.screen === "tutorial" ? 0 : 1);
    ceremonyPaused = false;
    const durMs = Math.max(400, Number.isFinite(opts?.durationMs) ? opts!.durationMs! : 3000);
    inferenceDurationSec = durMs / 1000;
    const order = opts?.order ?? (frame ? frame.agents.filter((a) => a.awake).map((a) => a.seat) : []);

    if (mode === "live") {
      inferenceClockSec = 0;
      syncMindLightSlots();
      living.setInferenceState?.("live");
      (motion as { setMachineMode?: (active: boolean) => void }).setMachineMode?.(false);
      if (!machineEraState.active) {
        mats.setMachineEraAtmosphere?.(false, 0);
      }
    } else if (mode === "shutting") {
      inferenceClockSec = 0;
      if (mindLightSlots.length === 0) syncMindLightSlots();
      const rankBySeat = new Map<string, number>();
      for (let i = 0; i < order.length; i++) rankBySeat.set(order[i]!, i);
      const awakeCount = Math.max(1, order.length || mindLightSlots.filter((s) => s.awake).length);
      const spreadSec = Math.max(0.4, inferenceDurationSec - 0.34);
      let fallbackIdx = 0;
      const stateArr = mindStateAttr.array as Float32Array;
      for (let i = 0; i < mindLightSlots.length; i++) {
        const sl = mindLightSlots[i]!;
        const rank = rankBySeat.has(sl.seat) ? rankBySeat.get(sl.seat)! : (sl.awake ? fallbackIdx++ : awakeCount);
        sl.dimStartSec = awakeCount <= 1 ? 0.1 : (Math.min(rank, awakeCount - 1) / Math.max(1, awakeCount - 1)) * spreadSec;
        sl.currentIntensity = sl.awake ? 1.0 : 0.0;
        stateArr[i * 3] = sl.currentIntensity;
      }
      mindStateAttr.needsUpdate = true;
      living.setInferenceState?.("shutting", { order });
    } else {
      // "machine": minds off; single data-driven route-glow source via trade-pipelines (`motion.setMachineMode(true)`) + desaturated slate lanterns
      const stateArr = mindStateAttr.array as Float32Array;
      for (let i = 0; i < mindLightSlots.length; i++) {
        mindLightSlots[i]!.currentIntensity = 0.0;
        stateArr[i * 3] = 0.0;
      }
      mindStateAttr.needsUpdate = true;
      living.setInferenceState?.("machine", { order });
      (motion as { setMachineMode?: (active: boolean) => void }).setMachineMode?.(true);
      mats.setMachineEraAtmosphere?.(true, Math.max(0.25, machineEraState.progress));
    }
    syncDirectorRigVisibility();
    markFrameDirty();
  }

  function flourish(kind: FlourishKind, focus: FlourishFocus) {
    let fx = 0;
    let fy = 0;
    let fz = 0;
    let rad = focus.radius ?? 10;
    if (focus.pos) {
      fx = focus.pos[0];
      fy = Math.max(0, focus.pos[1]);
      fz = focus.pos[2];
    } else if (focus.seat) {
      const a = getSeatAnchor(focus.seat);
      if (a) {
        fx = a.pos[0];
        fy = 0;
        fz = a.pos[2];
        rad = focus.radius ?? a.radius * 0.65;
      }
    } else if (focus.kind === "castle" || kind === "castle_up") {
      const c = getCastleAnchor();
      if (c) {
        fx = c.pos[0];
        fy = 0;
        fz = c.pos[2];
        rad = focus.radius ?? 15;
      }
    }

    const reduced = prefersReducedMotion();
    if (kind === "rank_leader") {
      leaderBannerGroup.visible = true;
      leaderBannerGroup.position.set(fx + 2.4, 0, fz + 2.4);
      leaderBannerSeat = focus.seat ?? leaderBannerSeat;
      leaderBannerUnfurlSec = reduced ? -1 : 0;
      if (reduced) bannerClothMesh.scale.set(1, 1, 1);
      else bannerClothMesh.scale.set(0.08, 0.35, 1);
    }

    if (reduced) {
      markFrameDirty();
      return;
    }

    const colorHex =
      kind === "castle_up"
        ? 0xf4c462
        : kind === "monument_done"
          ? 0xf2a84c
          : kind === "first_guild"
            ? 0xe4b85e
            : 0xd96b43;
    flourishRingMat.color.setHex(colorHex);
    flourishVeilColorUniform.value.setHex(colorHex);
    activeFlourish = {
      kind,
      elapsedSec: 0,
      durationSec: kind === "castle_up" || kind === "monument_done" ? 1.4 : 1.2,
      x: fx,
      y: fy,
      z: fz,
      radius: clamp(rad, 4.5, 22),
      height: kind === "castle_up" ? 34 : kind === "monument_done" ? 18 : kind === "first_guild" ? 12 : 9,
    };
    markFrameDirty();
  }

  // Shot cues can arrive before their day finishes loading. Rebind them to
  // the placed footprints on frame changes, without replaying the flourish.
  const episodeRings = new Group();
  episodeRings.name = "EpisodeStageRings";
  episodeRings.renderOrder = 30;
  scene.add(episodeRings);

  const directorStageFx = createDirectorStageFx({
    getFrame: () => frame,
    getEconomicBuildingAnchors: () => arch.getEconomicBuildingAnchors(),
    getSeatAnchor: (seat) => getSeatAnchor(seat),
    getCastleAnchor: () => getCastleAnchor(),
    getMonumentAnchor: (name) => getMonumentAnchor(name),
    getHarborAnchor: () => {
      const berth = arch.getHarborBerthAnchor();
      return berth ? { pos: [berth.x, 1, berth.z], radius: 14 } : resolveAnchor("harborMouth");
    },
    resolveSeatInFrame: (seat) => seatInFrame(frame, seat) ?? seat,
  });
  scene.add(directorStageFx.group);

  let explicitDirectorFx: DirectorStageFxSpec | null = null;
  function syncDirectorStageFx() {
    directorStageFx.setSpec(explicitDirectorFx ?? episodeCues?.directorFx ?? null);
    markFrameDirty();
  }
  function setDirectorStageFx(spec: DirectorStageFxSpec | null) {
    explicitDirectorFx = spec;
    syncDirectorStageFx();
  }
  function getEconomicBuildingAnchor(query: { roles: readonly string[]; seat?: string | null }): WorldAnchor | null {
    const anchors = arch.getEconomicBuildingAnchors();
    if (!anchors.length) return null;
    const roleSet = new Set(query.roles);
    const preferredSeat = query.seat ? (seatInFrame(frame, query.seat) ?? query.seat) : null;
    let best: (typeof anchors)[number] | null = null;
    let bestScore = Infinity;
    for (const a of anchors) {
      if (!a.role || !roleSet.has(a.role)) continue;
      let sc = 0;
      if (preferredSeat && a.seat !== preferredSeat) sc += 250;
      if (a.working <= 0) sc += 40;
      sc += Math.hypot(a.x, a.z) * 0.2;
      if (sc < bestScore) {
        bestScore = sc;
        best = a;
      }
    }
    if (!best) return null;
    return { pos: [best.x, 2, best.z], radius: Math.max(4, Math.max(best.halfW, best.halfD)) };
  }
  const episodeRingGeo = new RingGeometry(0.84, 1, 64).rotateX(-Math.PI / 2);
  const episodeRingMaterials = new Map<number, MeshBasicMaterial>();
  let episodeCues: EpisodeStageCues | null = null;
  let episodeFlourish: ActiveFlourish | null = null;
  let lastFlourishedWork: string | null = null;
  const workKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const dawnGold = 0xff902b;
  const activeGold = 0xffdf60;
  const ringBorder = 0x693417;

  function addEpisodeRing(name: string, x: number, y: number, z: number, radius: number, color: number, order = 1) {
    let material = episodeRingMaterials.get(color);
    if (!material) {
      // World-anchored annotations must survive occlusion by roofs, steps and the stage plate.
      material = new MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false,
        fog: false, toneMapped: false, opacity: 0.98 });
      episodeRingMaterials.set(color, material);
    }
    const ring = new Mesh(episodeRingGeo, material);
    ring.name = name;
    ring.position.set(x, y + 0.35, z);
    ring.scale.set(radius, 1, radius);
    ring.renderOrder = order;
    episodeRings.add(ring);
  }

  function pulseEpisodeRings(time: number) {
    const pulse = Math.sin(time * 2.4);
    const gold = episodeRingMaterials.get(dawnGold);
    const active = episodeRingMaterials.get(activeGold);
    if (gold) gold.opacity = 0.94 + 0.05 * pulse;
    if (active) active.opacity = 0.90 + 0.10 * pulse;
  }

  function syncEpisodeRings() {
    episodeRings.clear();
    for (const material of episodeRingMaterials.values()) material.dispose();
    episodeRingMaterials.clear();
    markCurtainTargetsDirty();
    markFrameDirty();
    const works = new Set(episodeCues?.publicWorks?.map(workKey));
    const active = workKey(episodeCues?.activePublicWork ?? "");
    if (lastFlourishedWork && !works.has(lastFlourishedWork)) {
      lastFlourishedWork = null;
      if (episodeFlourish && episodeFlourish === activeFlourish) {
        activeFlourish = null;
        flourishRingMesh.visible = flourishVeilMesh.visible = false;
      }
      episodeFlourish = null;
    }
    if (!episodeCues || !frame || !graph) return;
    for (const { seat, color } of episodeCues.roleGroups ?? []) {
      const id = seatInFrame(frame, seat) ?? seat;
      const anchor = getSeatAnchor(id);
      if (!anchor) continue;
      const y = arch.getDistrictPlazaAnchors().get(id)?.y ?? 0;
      // Episode 1 encoded the terracotta swatch one green step too high.
      const pigment = color === 0xc95b38 ? 0xc95a38 : color;
      addEpisodeRing(id, anchor.pos[0], y, anchor.pos[2], 10.8, pigment);
      addEpisodeRing(id + "-inner", anchor.pos[0], y, anchor.pos[2], 7.9, pigment);
    }
    if (!works.size) return;
    // Placed forum footprints are independent of LOD and click visibility.
    // The two rows are 6.9 m apart, so leave a gap between adjacent outlines.
    for (const building of arch.getEconomicBuildingAnchors()) {
      if (building.kind !== "monument" || !building.monumentName || !building.working) continue;
      const key = workKey(building.monumentName);
      if (!works.has(key)) continue;
      const { x, z } = building;
      const y = 0.1;
      const radius = clamp(Math.max(building.halfW, building.halfD) * 1.06, 3, 3.4);
      addEpisodeRing(key + "-edge", x, y, z, radius * 1.08, ringBorder, 0);
      addEpisodeRing(key, x, y, z, radius, key === active ? activeGold : dawnGold);
      if (key === active) addEpisodeRing(key + "-beacon", x, y, z, radius * 0.68, activeGold);
      if (key === active && key !== lastFlourishedWork) {
        lastFlourishedWork = key;
        const previous = activeFlourish;
        flourish("monument_done", { pos: [x, y, z], radius });
        episodeFlourish = previous !== activeFlourish ? activeFlourish : null;
      }
    }
    pulseEpisodeRings(animSec);
  }

  function setEpisodeStageCues(cues: EpisodeStageCues | null, act2Day: number | null = null) {
    if (episodeScoreDay !== act2Day) {
      episodeScoreDay = act2Day;
      if (!disposed && frame && (state.view === "score" || state.view === "custom")) {
        score.update(frame, state, arch.scoreSites(), scoreUpdateOptions());
        overlaysDirty = true;
        markFrameDirty();
      }
    }
    if (episodeCues === cues) return;
    const hadRoles = Boolean(episodeCues?.roleGroups?.length);
    episodeCues = cues;
    if (hadRoles !== Boolean(cues?.roleGroups?.length) && !disposed) {
      // Fixed-size seat medallions otherwise cover the rear row of role rings.
      syncPhotoModeHidden();
      overlaysDirty = true;
    }
    syncEpisodeRings();
    syncDirectorStageFx();
  }

  // Rolling frame-time stats for 60 FPS flight proof (§5)
  const FRAME_TIME_WINDOW = 120;
  const frameTimesMs = new Float64Array(FRAME_TIME_WINDOW);
  let frameTimeHead = 0;
  let frameTimeCount = 0;
  function recordFrameTime(ms: number) {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 500) return;
    frameTimesMs[frameTimeHead] = ms;
    frameTimeHead = (frameTimeHead + 1) % FRAME_TIME_WINDOW;
    if (frameTimeCount < FRAME_TIME_WINDOW) frameTimeCount++;
  }
  function getFrameTimeStats(): FrameTimeStats {
    if (frameTimeCount === 0) {
      return { avgMs: 0, p95Ms: 0, maxMs: 0, fps: Math.round(currentFps), sampleCount: 0, inFlight: activeShot !== null };
    }
    const vals: number[] = [];
    let sum = 0;
    let max = 0;
    for (let i = 0; i < frameTimeCount; i++) {
      const v = frameTimesMs[i]!;
      vals.push(v);
      sum += v;
      if (v > max) max = v;
    }
    vals.sort((a, b) => a - b);
    const p95 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))]!;
    const avg = sum / frameTimeCount;
    return {
      avgMs: Math.round(avg * 100) / 100,
      p95Ms: Math.round(p95 * 100) / 100,
      maxMs: Math.round(max * 100) / 100,
      fps: Math.round((1000 / Math.max(1, avg)) * 10) / 10,
      sampleCount: frameTimeCount,
      inFlight: activeShot !== null,
    };
  }

  let showcaseToastUntilMs = 0;

  const craneMs = 6000;
  let dawnCut: {
    origin: Vector3;
    yaw: number;
    distance: number;
    hero: ReturnType<typeof seafrontPose>;
    sunOffset: Vector3;
    unveiled: boolean;
    start: number | null;
    shiftX: number;
    shiftY: number;
    weight: number;
  } | null = null;

  // The sky shader uses a direction at infinity. Project the same ray through the
  // real camera (including its low-orbit gaze lift), then shift the optical centre.
  function alignDawnSun() {
    if (!dawnCut) return;
    const rect = canvas.getBoundingClientRect();
    const clip = document.querySelector("#arrival .arrival-sun-clip")?.getBoundingClientRect();
    const logo = BRAND_LOGO_VIEWBOX;
    const w = rect.width || cachedCssW, h = rect.height || cachedCssH;
    const x = clip?.width ? clip.left + clip.width * logo.sunCenterXPct - rect.left : w * 0.5;
    const y = clip?.width
      ? clip.bottom - (logo.horizonY - logo.sunPeakY) * clip.width / logo.width - rect.top
      : h * 0.56;
    const focal = h * 0.5 / Math.tan(camera.getEffectiveFOV() * Math.PI / 360);
    // At 7 degrees the normal Dawn Rise sun would be ~140px above the sea.
    // Open at first contact instead, with the same azimuth. Solve the angle
    // between the loader horizon and disc centre in the camera's tilted frustum.
    const gaze = Math.asin(camera.getWorldDirection(new Vector3()).y);
    const horizon = clip?.width ? clip.bottom - rect.top : h * 0.56;
    const elevation = gaze - Math.atan(Math.tan(gaze) - (horizon - y) / focal);
    const radius = clip?.width ? Math.atan(logo.sunRadius * clip.width / logo.width / focal) : 1.6 * Math.PI / 180;
    const offset = dawnCut.sunOffset;
    offset.setY(0).setLength(300 * Math.cos(elevation)).setY(300 * Math.sin(elevation));
    lighting.setArrivalSun(offset, radius / (1.6 * Math.PI / 180));
    syncSunPositionForTarget();
    const ray = offset.clone().transformDirection(camera.matrixWorldInverse);
    dawnCut.shiftX = (w * 0.5 - focal * ray.x / ray.z - x) / w;
    dawnCut.shiftY = (h * 0.5 + focal * ray.y / ray.z - y) / h;
    applyCameraRailOffset();
  }

  function beginDawnMatchCut() {
    if (landingSky || disposed || !frame || dawnCut || clockMode !== "wall" || state.view !== "city" ||
        state.splitCompare || galleryMode || machineEraState.active) return;
    if (prefersReducedMotion()) {
      applyAtmospherePreset("golden_harbor", 0);
      applyCameraPreset("seafront", true);
      return;
    }
    stopJourney(false);
    cancelDirectShot();
    cancelLensPitchTween(true);
    momentum.fill(0);
    returning = false;
    applyAtmospherePreset("dawn_rise", 0);
    lighting.setFirstLight(1);
    const sun = atmospherePalette("dawn_rise").sunOffset;
    const { offshore } = plan.anchors;
    yaw = desiredYaw = Math.atan2(-sun[0], -sun[2]);
    pitch = desiredPitch = MIN_PITCH;
    dist = desiredDist = Math.min(120, plan.R * 0.26);
    const horizontal = dist * Math.cos(pitch);
    target.set(offshore.x - Math.sin(yaw) * horizontal, MIN_TARGET_Y, offshore.z - Math.cos(yaw) * horizontal);
    desiredTarget.copy(target);
    const hero = seafrontPose();
    hero.yaw = yaw + Math.atan2(Math.sin(hero.yaw - yaw), Math.cos(hero.yaw - yaw));
    const unveiled = !isArrivalVeilActive() && !document.getElementById("arrival")?.getClientRects().length;
    dawnCut = {
      origin: target.clone(), yaw, distance: dist, hero, unveiled, sunOffset: new Vector3(...sun),
      start: null, shiftX: 0, shiftY: 0, weight: 1,
    };
    syncCameraFromSpherical();
    alignDawnSun();
    markFrameDirty();
  }

  function startDawnCrane() {
    if (!dawnCut?.unveiled || dawnCut.start !== null) return;
    dawnCut.start = performance.now();
    applyAtmospherePreset("golden_harbor", craneMs);
  }

  function cancelDawnMatchCut() {
    if (!dawnCut) return;
    if (dawnCut.start === null) {
      lighting.setArrivalSun(new Vector3(...atmospherePalette(atmospherePreset).sunOffset), 1);
    }
    dawnCut = null;
    lighting.setFirstLight(0);
    applyCameraRailOffset();
    markFrameDirty();
  }

  function stepDawnMatchCut() {
    const cut = dawnCut;
    if (!cut || cut.start === null) return false;
    // Use real presentation time, independent of the capped simulation step.
    const ms = performance.now() - cut.start;
    const u = clamp(ms / craneMs, 0, 1);
    const s = u * u * u * (u * (u * 6 - 15) + 10);
    cut.weight = 1 - s;
    target.lerpVectors(cut.origin, cut.hero.target, s);
    desiredTarget.copy(target);
    dist = desiredDist = cut.distance + (cut.hero.distance - cut.distance) * s;
    yaw = desiredYaw = cut.yaw + (cut.hero.yaw - cut.yaw) * s;
    pitch = desiredPitch = MIN_PITCH + (cut.hero.pitch - MIN_PITCH) * s;
    lighting.setFirstLight(1 - clamp(ms / (FIRST_LIGHT_WASH_SEC * 1000), 0, 1));
    if (u >= 1) dawnCut = null;
    applyCameraRailOffset();
    syncCameraFromSpherical();
    return true;
  }

  function seafrontPose() {
    const { seafront, harborMouth } = plan.anchors;
    // Look along the promenade with enough water in the foreground to see the piers.
    return {
      target: new Vector3(seafront.x, plan.R * 0.016, seafront.z),
      yaw: Math.atan2(seafront.x - harborMouth.x, plan.R * 0.24),
      pitch: 0.23,
      distance: plan.R * 0.58,
    };
  }

  function pickBestActiveCaravan(): { id: string; worldX: number; worldZ: number; cartLevel: number } | null {
    const carts = motion.getActiveCarts();
    if (!carts || carts.length === 0) return null;
    let best: { id: string; worldX: number; worldZ: number; cartLevel: number } | null = null;
    let bestScore = -1;
    for (let i = 0; i < carts.length; i++) {
      const c = carts[i]!;
      if (c.kind !== "cart") continue;
      const lvl = c.cartLevel ?? 1;
      const movingBonus = c.waitSec < 0.6 ? 50 : 0;
      const midProgressBonus = c.t > 0.08 && c.t < 0.88 ? 25 : 0;
      const score = lvl * 12 + movingBonus + midProgressBonus;
      if (score > bestScore) {
        bestScore = score;
        best = { id: c.id, worldX: c.worldX, worldZ: c.worldZ, cartLevel: lvl };
      }
    }
    return best;
  }

  function resolveIndustrialQuarterAnchor(variantIdx = 0): [number, number, number] {
    const roles = new Set(["kiln", "bakery", "winery", "weavery", "joinery", "warehouse", "granary"]);
    const anchors = arch.getEconomicBuildingAnchors();
    const candidates: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i]!;
      if (a.role && roles.has(a.role)) candidates.push({ x: a.x, y: 0.4, z: a.z });
    }
    if (candidates.length === 0) {
      const clickables = arch.getClickableBuildings();
      for (let i = 0; i < clickables.length; i++) {
        const b = clickables[i]!;
        if (b.role && roles.has(b.role)) {
          candidates.push({ x: b.worldPos[0], y: b.worldPos[1], z: b.worldPos[2] });
        }
      }
    }
    if (candidates.length > 0) {
      const pick = candidates[Math.abs(variantIdx) % candidates.length]!;
      return [pick.x, Math.max(MIN_TARGET_Y + 1.2, pick.y + 1.5), pick.z];
    }
    const cn = graph?.nodes[0] ?? plan.anchors.citadel;
    return [cn.x + 28, MIN_TARGET_Y + 1.5, cn.z + 18];
  }

  function resolveHighestWonderAnchor(variantIdx = 0): [number, number, number] {
    const placed = arch.getPlacedWonders();
    if (placed.length > 0) {
      const priority = [
        "wonderCircusMaximus",
        "wonderColosseum",
        "wonderPalatineForum",
        "wonderImperialBaths",
        "wonderGrandPortus",
        "monumentTheatre",
        "monumentTemple",
        "bridgeheadArch",
      ];
      const ordered = [...placed].sort((a, b) => {
        const ia = priority.indexOf(a.key);
        const ib = priority.indexOf(b.key);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      const pick = ordered[Math.abs(variantIdx) % ordered.length]!;
      return [pick.worldPos[0], Math.max(MIN_TARGET_Y + 2.5, pick.worldPos[1] + 3.0), pick.worldPos[2]];
    }
    const cn = graph?.nodes[0] ?? plan.anchors.citadel;
    return [cn.x, MIN_TARGET_Y + 3.5, cn.z];
  }

  function resolveHarborBasinAnchor(): { target: [number, number, number]; dist: number; pitch: number; yaw: number } {
    if (plan.kind === "coastal") {
      const bx = plan.canalX;
      const bz = plan.canalRange[0] - 2.0;
      return { target: [bx, MIN_TARGET_Y + 1.5, bz], dist: 66, pitch: 0.30, yaw: 0.62 };
    }
    const berth = arch.getHarborBerthAnchor();
    const hx = berth ? berth.x : (graph?.harborPos.x ?? plan.anchors.harborMouth.x);
    const hz = berth ? berth.z : (graph?.harborPos.z ?? plan.anchors.harborMouth.z);
    return { target: [hx, MIN_TARGET_Y + 1.5, hz], dist: 56, pitch: 0.32, yaw: 0.68 };
  }

  function stepDocumentaryCamera() {
    if (!autoCameraEnabled) return;
    const step = autoCameraStep++;
    const chapter = step % 5;
    const now = performance.now();
    autoCameraNextShotAtMs = now + 9500;
    const orbitSign = step % 2 === 0 ? 1 : -1;

    if (chapter === 0) {
      // Chapter 0: Human-scale street-level angle watching Imperial Caravans & walkers
      const cart = pickBestActiveCaravan();
      if (cart) {
        void directShot({
          target: [cart.worldX, 1.5, cart.worldZ],
          distance: 26,
          yawDeg: ((step * 67) % 360) - 180,
          pitchDeg: 17,
          durationMs: 1800,
          ease: "glide",
          orbitDegPerSec: 2.2 * orbitSign,
        });
        return;
      }
      const bz = graph?.bridges[0]?.z ?? 18.0;
      const px = plan.canalCenterX(bz - 8) - plan.canalHalfWidth(bz - 8) - 5.5;
      void directShot({
        target: [px, 1.6, bz - 8],
        distance: 28,
        yawDeg: 36,
        pitchDeg: 16,
        durationMs: 1800,
        ease: "glide",
        orbitDegPerSec: 2.0 * orbitSign,
      });
      return;
    }

    if (chapter === 1) {
      // Chapter 1: Harbor Basin docks, cranes & moored ships
      const hb = resolveHarborBasinAnchor();
      void directShot({
        target: hb.target,
        distance: hb.dist,
        yawDeg: ((hb.yaw * 180) / Math.PI) + (step % 3) * 18 - 18,
        pitchDeg: (hb.pitch * 180) / Math.PI,
        durationMs: 2000,
        ease: "glide",
        orbitDegPerSec: 2.1 * orbitSign,
      });
      return;
    }

    if (chapter === 2) {
      // Chapter 2: Bustling Industrial & Workshop blocks
      const ind = resolveIndustrialQuarterAnchor(step);
      void directShot({
        target: ind,
        distance: 48,
        yawDeg: 38 + (step % 4) * 32,
        pitchDeg: 22,
        durationMs: 1900,
        ease: "glide",
        orbitDegPerSec: 2.3 * orbitSign,
      });
      return;
    }

    if (chapter === 3) {
      // Chapter 3: Unlocked Wonders (Colosseum, Imperial Baths, Hippodrome, Theatre, Temple)
      const wPos = resolveHighestWonderAnchor(step);
      void directShot({
        target: wPos,
        distance: 60,
        yawDeg: 34 + (step % 5) * 28,
        pitchDeg: 21,
        durationMs: 2000,
        ease: "glide",
        orbitDegPerSec: 2.0 * orbitSign,
      });
      return;
    }

    // Chapter 4: Rotate across top governor districts or countryside skyline (never a tight Citadel loop!)
    const seats = frame?.agents ? [...frame.agents].sort((a, b) => b.wealth - a.wealth) : [];
    const pickSeat = seats.length > 0 ? seats[Math.floor(step / 5) % Math.min(6, seats.length)] : null;
    const seatAnchor = pickSeat ? getSeatAnchor(pickSeat.seat) : null;
    if (seatAnchor) {
      void directShot({
        target: seatAnchor.pos,
        distance: 58,
        yawDeg: 28 + (step % 6) * 25,
        pitchDeg: 24,
        durationMs: 2000,
        ease: "glide",
        orbitDegPerSec: 2.0 * orbitSign,
      });
      return;
    }
    const cn = graph?.nodes[0] ?? plan.anchors.citadel;
    void directShot({
      target: [cn.x * 0.25, MIN_TARGET_Y + 2.0, cn.z * 0.25],
      distance: Math.max(120, (graph?.outerRadius ?? plan.R) * 0.72),
      yawDeg: 48,
      pitchDeg: 18,
      durationMs: 2200,
      ease: "glide",
      orbitDegPerSec: 1.6 * orbitSign,
    });
  }

  function focusChronicleEvent(event: ChronicleCameraFocus): boolean {
    if (!autoCameraEnabled && !event.force) return false;
    followCaravanActive = false;
    followCaravanId = null;
    const hit = locateSite({
      label: event.label ?? null,
      role: event.role ?? null,
      monumentKey: event.monumentKey ?? null,
      seat: event.seat ?? null,
      fallbackPos: event.worldPos ?? null,
    });
    const resolvedPos: [number, number, number] | null = hit
      ? [hit.pos[0], hit.pos[1], hit.pos[2]]
      : event.worldPos
        ? [event.worldPos[0], event.worldPos[1], event.worldPos[2]]
        : null;
    if (!hit && resolvedPos) {
      focusBuilding(resolvedPos, 6.0);
    }
    if (autoCameraEnabled && resolvedPos) {
      autoCameraFeedDriven = true;
      autoCameraOrbitAccumRad = 0;
      autoCameraNextShotAtMs = performance.now() + 24_000;
      const scenicDist = Math.max(28, Math.min(72, (hit?.radius ?? 14) * 3.0));
      const startYawDeg = ((yaw * 180) / Math.PI) + 22;
      void directShot({
        target: [resolvedPos[0], Math.max(MIN_TARGET_Y + 1.2, resolvedPos[1] + 1.8), resolvedPos[2]],
        distance: scenicDist,
        yawDeg: startYawDeg,
        pitchDeg: 22,
        durationMs: 1650,
        ease: "glide",
        // Graceful 360° orbit (~16.4s per full revolution) around the Chronicle point of interest
        orbitDegPerSec: prefersReducedMotion() ? 0 : 22,
      });
    }
    return Boolean(resolvedPos);
  }

  function applyCameraPreset(
    preset: ShowcaseCameraPreset,
    immediate = false,
  ) {
    stopJourney();
    cancelDirectShot();
    if (preset !== "follow_caravan") {
      followCaravanActive = false;
      followCaravanId = null;
    }
    if (
      preset === "overview" ||
      preset === "citadel" ||
      preset === "harbor" ||
      preset === "industrial" ||
      preset === "monuments" ||
      preset === "follow_caravan" ||
      preset === "countryside" ||
      preset === "royal_bridge" || preset === "river_bridge" ||
      preset === "seafront" || preset === "offshore" ||
      preset === "street" ||
      preset === "street_close" ||
      preset === "street_promenade" ||
      preset === "forum_plaza" ||
      preset === "suburbs" ||
      preset === "skyline"
    ) {
      showcaseToastUntilMs = performance.now() + 4500;
    }
    const { anchors, R } = plan;
    const outer = graph?.outerRadius ?? R;
    const cn = graph?.nodes[0] ?? anchors.citadel;
    if (preset === "street_promenade") {
      // True human-scale street-level promenade (y ≈ 7.2m) watching sidewalks, walkers & Imperial Caravans!
      const bz = graph?.bridges[0]?.z ?? 18.0;
      const promX = plan.canalCenterX(bz - 8) - plan.canalHalfWidth(bz - 8) - 5.5;
      desiredTarget.set(promX, MIN_TARGET_Y + 1.2, bz - 8);
      desiredDist = 25;
      desiredPitch = Math.max(MIN_PITCH, 0.24);
      let promYaw = 0.54;
      const horiz = Math.cos(desiredPitch) * desiredDist;
      if (plan.isWater(desiredTarget.x + Math.sin(promYaw) * horiz, desiredTarget.z + Math.cos(promYaw) * horiz, 2.5)) {
        promYaw = -0.54;
      }
      desiredYaw = promYaw;
    } else if (preset === "forum_plaza") {
      // Low-altitude eye-level framing inside the Castle Forum Plaza looking across the forecourt toward the Citadel facade
      const cf = graph?.castleForum;
      const fx = cf ? cf.cx : cn.x;
      const fz = cf ? cf.cz : cn.z;
      desiredTarget.set(fx, MIN_TARGET_Y + 2.4, fz);
      desiredDist = 24;
      desiredPitch = Math.max(MIN_PITCH, 0.115);
      let plazaYaw = 0.34;
      const horiz = Math.cos(desiredPitch) * desiredDist;
      if (plan.isWater(fx + Math.sin(plazaYaw) * horiz, fz + Math.cos(plazaYaw) * horiz, 2.5)) {
        plazaYaw = -0.34;
      }
      desiredYaw = plazaYaw;
    } else if (preset === "street" || preset === "street_close") {
      const focusNode = state.selectedSeat && graph?.byId.has(state.selectedSeat)
        ? graph.nodes[graph.byId.get(state.selectedSeat)!]!
        : cn;
      desiredTarget.set(focusNode.x, MIN_TARGET_Y + 1.2, focusNode.z);
      desiredDist = preset === "street_close" ? 28 : 42;
      desiredPitch = 0.26;
      desiredYaw = 0.54;
    } else if (preset === "citadel") {
      // Sovereign Citadel: hero architectural angle on Pantheon dome & Marble Temple
      desiredTarget.set(cn.x, MIN_TARGET_Y + 4.2, cn.z);
      desiredDist = 68;
      desiredPitch = 0.36;
      desiredYaw = 0.54;
    } else if (preset === "harbor") {
      // Harbor Basin & Docks: golden low angle over the progressive Inner Basin, cranes & moored ships
      const hb = resolveHarborBasinAnchor();
      desiredTarget.set(hb.target[0], hb.target[1], hb.target[2]);
      desiredDist = hb.dist;
      desiredPitch = hb.pitch;
      desiredYaw = hb.yaw;
    } else if (preset === "industrial") {
      // Industrial Quarter: close-up over Kilns, Bakeries, Wineries, Granaries & Warehouses
      const ind = resolveIndustrialQuarterAnchor(0);
      desiredTarget.set(ind[0], ind[1], ind[2]);
      desiredDist = 48;
      desiredPitch = 0.36;
      desiredYaw = 0.64;
    } else if (preset === "monuments") {
      // Colosseum & Monuments: frames the highest unlocked Wonder standing in the city
      const wPos = resolveHighestWonderAnchor(0);
      desiredTarget.set(wPos[0], wPos[1], wPos[2]);
      desiredDist = 62;
      desiredPitch = 0.34;
      desiredYaw = 0.60;
    } else if (preset === "follow_caravan") {
      // Follow Caravan: live low-altitude tracking shot gliding alongside an active Imperial Caravan
      const cart = pickBestActiveCaravan();
      followCaravanActive = true;
      followCaravanId = cart?.id ?? null;
      if (cart) {
        desiredTarget.set(cart.worldX, 1.4, cart.worldZ);
        desiredDist = 23;
        desiredPitch = 0.27;
        desiredYaw = 0.58;
      } else {
        const bz = graph?.bridges[0]?.z ?? 18.0;
        desiredTarget.set(plan.canalCenterX(bz), 1.4, bz);
        desiredDist = 28;
        desiredPitch = 0.28;
        desiredYaw = 0.56;
      }
    } else if (preset === "seafront") {
      const pose = seafrontPose();
      desiredTarget.copy(pose.target);
      desiredDist = pose.distance;
      desiredPitch = pose.pitch;
      desiredYaw = pose.yaw;
    } else if (preset === "offshore") {
      const { offshore, overview } = anchors;
      const dx = offshore.x - overview.x, dz = offshore.z - overview.z;
      desiredTarget.set(overview.x, R * 0.026, overview.z);
      desiredPitch = 0.18;
      desiredYaw = Math.atan2(dx, dz);
      desiredDist = Math.hypot(dx, dz) / Math.cos(desiredPitch);
    } else if (preset === "countryside" || preset === "suburbs") {
      // Countryside & Farms: wheat fields, orchards & cypresses looking back across the city skyline
      const subR = Math.max(58, outer * 0.48);
      desiredTarget.set(cn.x * 0.35 + subR * 0.42, MIN_TARGET_Y + 1.5, cn.z * 0.35 + subR * 0.36);
      desiredDist = Math.max(122, outer * 0.72);
      desiredPitch = 0.25;
      desiredYaw = 0.78;
    } else if (preset === "overview") {
      desiredTarget.set(anchors.overview.x, MIN_TARGET_Y, anchors.overview.z);
      desiredDist = R * 1.58;
      desiredPitch = 0.60;
      desiredYaw = 0.36;
    } else if (preset === "skyline") {
      // Unclipped heroic skyline framing centered on exact geometric midpoint of all placed skyscrapers,
      // computing perspective frustum distance from BOTH horizontal `spanRadius` AND vertical `crownClearH`
      // so ZERO towers clip left, right, or top at 1440×900 or 1280×720 on Ziggurat Metro & Crimson Basalt!
      const skyline = arch.getSkylineBounds();
      const cx = skyline.towerCount > 0 ? skyline.centerX : cn.x;
      const cz = skyline.towerCount > 0 ? skyline.centerZ : cn.z;
      const crownClearH = Math.max(28, skyline.maxHeight * 1.24);
      const focusY = Math.max(MIN_TARGET_Y, Math.min(46, crownClearH * 0.36));
      const vFovRad = (camera.fov * Math.PI) / 180;
      // Astra R1: Honor true viewport aspect on portrait screens (e.g. 390x844) instead of clamping to 1.2!
      const aspect = Math.max(0.42, camera.aspect || 16 / 9);
      const hFovHalf = Math.atan(Math.tan(vFovRad * 0.5) * aspect);
      const effectiveSpan = Math.max(26, skyline.spanRadius);
      const distForWidth = (effectiveSpan * 1.34) / Math.max(0.18, Math.sin(hFovHalf));
      const distForHeight =
        (crownClearH * 0.68) / Math.max(0.28, Math.tan(vFovRad * 0.5)) + effectiveSpan * 0.42;
      desiredTarget.set(cx, focusY, cz);
      desiredDist = clamp(Math.max(155, distForWidth, distForHeight), 155, 480);
      desiredPitch = 0.25;
      desiredYaw = 0.64;
    } else if (preset === "royal_bridge" || preset === "river_bridge") {
      desiredTarget.set(anchors.royalBridge.x, MIN_TARGET_Y, anchors.royalBridge.z);
      desiredDist = plan.canalHalfWidth(anchors.royalBridge.z) * 6;
      desiredPitch = 0.50;
      desiredYaw = 0.72;
    } else if (preset === "macro") {
      desiredTarget.set(anchors.macro.x, MIN_TARGET_Y, anchors.macro.z);
      desiredDist = clamp(2.3 * plan.R, 458, 2.6 * plan.R);
      desiredPitch = 0.48;
      desiredYaw = 0.50;
    } else if (preset === "isometric") {
      // Classic crisp 35.264° / 45° architectural isometric view framing Eridu Citadel & Euphrates bend
      desiredTarget.set(anchors.macro.x, MIN_TARGET_Y, anchors.macro.z);
      desiredDist = clamp(outer * 1.12, 210, 320);
      desiredPitch = 0.6154797;
      desiredYaw = Math.PI * 0.25;
    } else if (preset === "free_orbit") {
      // Release Director/Tour cleanly at current camera pose
      desiredTarget.copy(target);
      desiredDist = dist;
      desiredPitch = pitch;
      desiredYaw = yaw;
    } else {
      // "district" | "hero": Classic sunlit Caesar III / PT City vista framing seeded inland Castle, river bridges & perimeter highways
      desiredTarget.set(cn.x * 0.38, MIN_TARGET_Y, cn.z * 0.38);
      desiredDist = clamp(outer * 0.86, 175, 255);
      desiredPitch = 0.60;
      desiredYaw = 0.54;
    }
    desiredDist = clamp(desiredDist, MIN_DIST, MAX_DIST);
    desiredYaw = yaw + Math.atan2(Math.sin(desiredYaw - yaw), Math.cos(desiredYaw - yaw));
    if (immediate) {
      momentum.fill(0);
      target.copy(desiredTarget);
      dist = desiredDist;
      pitch = desiredPitch;
      yaw = desiredYaw;
      syncCameraFromSpherical();
    }
    markFrameDirty();
  }

  function setCameraPose(pos: [number, number, number], tgt: [number, number, number], fovDeg?: number) {
    cancelDirectShot();
    momentum.fill(0);
    if (fovDeg !== undefined && Number.isFinite(fovDeg)) {
      const nextFov = clamp(fovDeg, 20, 85);
      if (Math.abs(camera.fov - nextFov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }
    target.set(tgt[0], Math.max(MIN_TARGET_Y, tgt[1]), tgt[2]);
    desiredTarget.copy(target);
    const dx = pos[0] - tgt[0];
    const dy = Math.max(MIN_CAMERA_Y - target.y, pos[1] - target.y);
    const dz = pos[2] - tgt[2];
    const h = Math.hypot(dx, dz);
    dist = clamp(Math.hypot(h, dy), MIN_DIST, MAX_DIST);
    desiredDist = dist;
    pitch = clamp(Math.atan2(dy, Math.max(0.01, h)), MIN_PITCH, MAX_PITCH);
    desiredPitch = pitch;
    yaw = Math.atan2(dx, dz);
    desiredYaw = yaw;
    syncCameraFromSpherical();
  }

  function frameColumns() {
    // Look along the river rather than across the nearest row of seats.
    // Leave room for the open ledger at left and the time ruler below.
    const seats=Array.from(score.markers.values());
    if(!seats.length)return;
    if (seats.length === 1 && seats[0]!.seat === "castle" && cityTotalOnly()) {
      const { x, z, target: height } = seats[0]!;
      // Leave headroom for playback without moving the camera on every score tick.
      const middle = Math.max(75, height * 0.5);
      const distance = middle * 5;
      setCameraPose([x + 0.18 * distance, middle + 0.55 * distance, z + 0.81 * distance], [x, middle, z]);
      return;
    }
    const xs=seats.map(s=>s.x), zs=seats.map(s=>s.z);
    const left=Math.min(...xs),right=Math.max(...xs),back=Math.min(...zs),front=Math.max(...zs);
    const wide=camera.aspect>1.15;
    const d=Math.min(MAX_DIST,Math.max(165,(front-back)*1.51,(right-left)*2.12/camera.aspect));
    const x=(left+right)*.5-(wide ? .117:0)*d,z=(front+back)*.5+.076*d;
    setCameraPose([x+.068*d,19+.554*d,z+.83*d],[x,19,z]);
  }

  function focusSeat(seat: string) {
    if (!graph) return;
    const idx = graph.byId.get(seat);
    if (idx === undefined) return;
    cancelDirectShot();
    // Clear any stale building selection ring so only ONE clean selection frame appears!
    arch.setSelectedBuilding(null);
    const node = graph.nodes[idx]!;
    desiredTarget.set(node.x, MIN_TARGET_Y, node.z);
    desiredDist = clamp(Math.min(desiredDist, 102), 68, 112);
    desiredPitch = clamp(desiredPitch, 0.50, 0.68);
    // Frame the town from a flattering 3/4 angle facing its front Guild Hall portico & Main Street!
    desiredYaw = node.rotY + 0.42;
    markFrameDirty();
  }

  function highlightNearestClickable(worldPos: readonly [number, number, number], maxRadius = 18): SelectedBuilding | null {
    const clickables = arch.getClickableBuildings();
    let best: SelectedBuilding | null = null;
    let bestD2 = maxRadius * maxRadius;
    for (let i = 0; i < clickables.length; i++) {
      const b = clickables[i]!;
      const dx = b.worldPos[0] - worldPos[0];
      const dz = b.worldPos[2] - worldPos[2];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = b;
      }
    }
    if (best) {
      arch.setSelectedBuilding(best);
    }
    return best;
  }

  function focusBuilding(worldPos: readonly [number, number, number], radius = 5.0, highlight?: SelectedBuilding | null) {
    stopJourney(false);
    cancelDirectShot();
    returning = false;
    momentum.fill(0);
    const r = Math.max(2.2, Number.isFinite(radius) ? radius : 5.0);
    const liftY = Math.max(MIN_TARGET_Y, (worldPos[1] || 0) + Math.min(8.0, r * 0.55));
    const clampedDist = clamp(Math.max(40, r * 5.8), 40, 108);
    const clampedPitchDeg = (clamp(pitch, 0.38, 0.56) * 180) / Math.PI;
    if (highlight) {
      arch.setSelectedBuilding(highlight);
    } else if (highlight === undefined) {
      highlightNearestClickable(worldPos, Math.max(14, r * 1.4));
    }
    void directShot({
      target: [worldPos[0], liftY, worldPos[2]],
      distance: clampedDist,
      yawDeg: (yaw * 180) / Math.PI,
      pitchDeg: clampedPitchDeg,
      durationMs: 750,
      ease: "glide",
    });
    markFrameDirty();
  }

  function selectCartHit(pickedCart: string, pickedCartHit?: import("./motion").PickedCartInfo | null) {
    const trip = frame?.carts.find((c) => c.id === pickedCart);
    const vehicleLabel = pickedCartHit?.label || (trip?.cartLevel ? (trip.cartLevel <= 2 ? "Handcart" : trip.cartLevel <= 4 ? "Ox Cart" : trip.cartLevel <= 6 ? "Wagon" : trip.cartLevel <= 8 ? "Trade Convoy" : "Imperial Caravan") : "Trade Convoy");
    const isChariot = pickedCartHit?.role === "charioteer";
    const resolvedTripId = isChariot ? null : pickedCart;
    const cartEntity: PickedLivingEntity = {
      id: pickedCart,
      kind: "cart",
      role: isChariot ? "Charioteer" : vehicleLabel,
      label: vehicleLabel,
      cargoGood: pickedCartHit?.cargoGood ?? trip?.good,
      agentSeat: pickedCartHit?.agentSeat ?? trip?.fromSeat,
      targetRole: pickedCartHit?.targetRole ?? trip?.toKind ?? trip?.toSeat,
      tripId: resolvedTripId,
    };
    const dlg = resolveLivingDialogue(cartEntity, frame);
    playClickSfx("cart");
    playVoiceClip(dlg.voiceKey);
    callbacks.onSelectBuilding?.(null);
    if (callbacks.onSelectShipment) {
      callbacks.onSelectShipment(resolvedTripId, cartEntity);
    } else {
      callbacks.onSelectLiving?.(cartEntity);
      if (resolvedTripId) callbacks.onSelectCart?.(resolvedTripId);
    }
    markFrameDirty();
  }

  function selectBuildingHit(pickedBuilding: SelectedBuilding) {
    if (callbacks.onSelectShipment) callbacks.onSelectShipment(null, null);
    else callbacks.onSelectLiving?.(null);
    if (pickedBuilding.id.endsWith("-charter-board") && pickedBuilding.seat) {
      playClickSfx("guild_hall");
      arch.setSelectedBuilding(null);
      callbacks.onSelectBuilding?.(null);
      if (callbacks.onOpenPolicies) callbacks.onOpenPolicies(pickedBuilding.seat);
      else callbacks.onSelectSeat?.(pickedBuilding.seat);
      markFrameDirty();
      return;
    }
    const clickedRole = resolveClickSfxRole(pickedBuilding.roleTierTitle || pickedBuilding.displayName || pickedBuilding.kind);
    playClickSfx(clickedRole);
    if (clickedRole === "citadel" || (MONUMENT_SFX_ROLES as readonly string[]).includes(clickedRole)) {
      void import("./soundscape").then((m) => m.soundscape.playMonumentChime(clickedRole)).catch(() => {});
    }
    if (pickedBuilding.id.startsWith("agent-pawn-") && pickedBuilding.seat) {
      arch.setSelectedBuilding(null);
      callbacks.onSelectBuilding?.(null);
      callbacks.onSelectSeat?.(pickedBuilding.seat);
      markFrameDirty();
      return;
    }
    arch.setSelectedBuilding(pickedBuilding);
    callbacks.onSelectBuilding?.(pickedBuilding);
    markFrameDirty();
  }

  function guideBuilding(t: Exclude<GuideTarget, {kind:"cart"}>) {
    const buildings = arch.getClickableBuildings();
    if (t.kind === "building") return buildings.find(b => b.id === t.id);
    if (t.kind === "castle") return buildings.find(b => b.kind === "castle");
    const node = graph?.nodes[graph.byId.get(t.seat) ?? -1];
    let best: SelectedBuilding | undefined, nearest = Infinity;
    for (const b of buildings) {
      if (b.seat !== t.seat || b.role !== "guild hall" || b.id.endsWith("-warehouse")) continue;
      const d = node ? Math.hypot(b.worldPos[0] - node.x, b.worldPos[2] - node.z) : 0;
      if (d < nearest) { best = b; nearest = d; }
    }
    return best;
  }

  function getGuideAnchor(t: GuideTarget): GuideAnchor | null {
    if (t.kind === "cart") {
      const at = motion.journeyTarget(t.id);
      return at && { pos: [at.x, 1, at.z], radius: 2, frontYawDeg: 0 };
    }
    const b = guideBuilding(t);
    const seat = t.kind === "villa" ? t.seat : b?.seat;
    const node = seat ? graph?.nodes[graph.byId.get(seat) ?? -1] : graph?.nodes[0];
    const anchor = b ? { pos: b.worldPos, radius: b.footprintRadius }
      : t.kind === "villa" ? getSeatAnchor(t.seat) : t.kind === "castle" ? getCastleAnchor() : null;
    return anchor && { ...anchor, frontYawDeg: (node?.rotY ?? b?.footprintYaw ?? 0) * 180 / Math.PI };
  }

  function selectGuide(t: GuideTarget): boolean {
    if (t.kind === "cart") {
      if (!motion.journeyTarget(t.id)) return false;
      callbacks.onVessel?.(null);
      selectCartHit(t.id);
    } else {
      const b = guideBuilding(t);
      callbacks.onVessel?.(null);
      if (b) selectBuildingHit(b);
      else if (t.kind === "villa" && getSeatAnchor(t.seat)) {
        callbacks.onSelectBuilding?.(null);
        callbacks.onSelectSeat?.(t.seat);
      } else return false;
    }
    return true;
  }

  // Cache fixed anchors per frame and reuse the cart, vector and callback buffers.
  const guideVector = new Vector3();
  const guides: Array<() => void> = [];
  function trackGuide(t: GuideTarget, cb: (p: GuidePoint | null) => void) {
    const point = { x: 0, y: 0, visible: false };
    const cart = { x: 0, z: 0, progress: 0, queued: false };
    let source: ResearchDayFrame | null | undefined;
    let anchor: GuideAnchor | null = null;
    function project() {
      if (t.kind === "cart") {
        if (!motion.journeyTarget(t.id, cart)) return cb(null);
        guideVector.set(cart.x, 1, cart.z);
      } else {
        if (source !== frame) { source = frame; anchor = getGuideAnchor(t); }
        if (!anchor) return cb(null);
        guideVector.fromArray(anchor.pos);
      }
      guideVector.project(camera);
      const sign = guideVector.z > 1 ? -1 : 1;
      point.x = (1 + sign * guideVector.x) * cachedCssW / 2;
      point.y = (1 - sign * guideVector.y) * cachedCssH / 2;
      point.visible = Math.abs(guideVector.z) <= 1 && Math.abs(guideVector.x) <= 1 && Math.abs(guideVector.y) <= 1;
      cb(point);
    }
    guides.push(project);
    markFrameDirty();
    return () => { const i = guides.indexOf(project); if (i >= 0) guides.splice(i, 1); };
  }

  function locateSite(query: LocateSiteQuery): LocateSiteResult | null {
    const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    const rawLabel = (query.label ?? "").trim();
    const rawRole = (query.role ?? "").trim();
    const wantLabel = norm(rawLabel);
    const wantRole = norm(rawRole);
    const wantKey = norm(query.monumentKey);
    const refX = query.nearPos ? query.nearPos[0] : target.x;
    const refZ = query.nearPos ? query.nearPos[2] : target.z;
    const clickables = arch.getClickableBuildings();
    const dist2ToRef = (x: number, z: number) => {
      const dx = x - refX;
      const dz = z - refZ;
      return dx * dx + dz * dz;
    };
    const flyAndReturn = (
      pos: [number, number, number],
      radius: number,
      label: string,
      hit: SelectedBuilding | null,
    ): LocateSiteResult => {
      const effectiveRadius = Number.isFinite(query.radius) && query.radius! > 0 ? query.radius! : radius;
      const resolvedHit = hit ?? highlightNearestClickable(pos, Math.max(14, effectiveRadius * 1.4));
      focusBuilding(pos, effectiveRadius, resolvedHit);
      return { pos, radius: effectiveRadius, label, highlighted: Boolean(resolvedHit) };
    };

    const storage = storageSite(rawRole || rawLabel, clickables, query.seat, refX, refZ);
    if (storage !== undefined) return storage && flyAndReturn(storage.worldPos,
      Math.max(8, storage.footprintRadius), storage.displayName, storage);
    const terms = (value?: string | null) => new Set([norm(value), ...(value ?? "").toLowerCase().split(/[^a-z0-9]+/)]);
    const requested = new Set([...terms(rawLabel), ...terms(rawRole)]);
    const matches = (word: string) => requested.has(word);

    // 1. Order-of-Magnitude Wonders (8 canonical landmarks)
    const WONDER_ALIASES: Readonly<Record<string, readonly string[]>> = {
      bridgeheadArch: ["bridgeheadarch", "triumphalarch", "arch", "bridgehead", "gateway"],
      monumentTemple: ["monumenttemple", "marbletemple", "temple", "peripteros", "sanctuary", "shrine"],
      monumentTheatre: ["monumenttheatre", "romantheatre", "romantheater", "theatre", "theater", "amphitheatre", "stage"],
      wonderImperialBaths: ["wonderimperialbaths", "imperialbaths", "baths", "thermae", "bathhouse"],
      wonderColosseum: ["wondercolosseum", "colosseum", "flavian", "arena", "gladiator"],
      wonderPalatineForum: ["wonderpalatineforum", "palatineforum", "palatine", "forum", "senate"],
      wonderGrandPortus: ["wondergrandportus", "grandport", "grandportus", "portus"],
      wonderCircusMaximus: ["wondercircusmaximus", "hippodrome", "circusmaximus", "circus"],
    };
    const placedWonders = arch.getPlacedWonders();
    for (const w of WONDERS) {
      const aliases = WONDER_ALIASES[w.key] ?? [norm(w.key), norm(w.name)];
      const matchesWonder =
        (wantKey && (wantKey === norm(w.key) || aliases.includes(wantKey))) ||
        aliases.some(matches);
      if (!matchesWonder) continue;
      const placed = placedWonders.find((p) => p.key === w.key);
      if (placed) {
        const matchBldg = clickables.find(
          (b) =>
            norm(b.id).includes(norm(w.key)) ||
            norm(b.monumentName).includes(norm(w.name)) ||
            norm(b.displayName).includes(norm(w.name)),
        ) ?? null;
        return flyAndReturn(
          [placed.worldPos[0], placed.worldPos[1], placed.worldPos[2]],
          Math.max(14, matchBldg?.footprintRadius ?? 18),
          w.name,
          matchBldg,
        );
      }
    }

    // 2. Sovereign Citadel / Castle
    const CITADEL_KEYS = ["citadel", "castle", "sovereigncitadel", "capitol", "palace", "keep"];
    if (
      CITADEL_KEYS.some(matches)
    ) {
      const castleBldg = clickables.find((b) => b.kind === "castle") ?? null;
      const anchor = getCastleAnchor();
      if (castleBldg) {
        return flyAndReturn(castleBldg.worldPos, Math.max(14, castleBldg.footprintRadius || 16), "Citadel", castleBldg);
      }
      if (anchor) {
        return flyAndReturn(anchor.pos, 18, "Citadel", null);
      }
    }

    // 3. Harbor / River Port / Quays / Pharos
    const HARBOR_KEYS = ["harbor", "harbour", "port", "quay", "quays", "dock", "docks", "wharf", "pharos", "lighthouse", "riverfront"];
    if (
      HARBOR_KEYS.some(matches)
    ) {
      const harborBldg = clickables.find((b) => b.kind === "harbor") ?? null;
      const hp = getHarborWorldPos();
      if (harborBldg) {
        return flyAndReturn(harborBldg.worldPos, Math.max(14, harborBldg.footprintRadius || 16), "Harbor", harborBldg);
      }
      if (hp) {
        return flyAndReturn([hp.x, hp.y, hp.z], 18, "Harbor", null);
      }
    }

    // 4. Direct match across all clickable buildings & civic monuments (roles, workshops, houses, watchtowers, etc.)
    const ROLE_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
      bakery: ["bakery", "bakehouse", "bread", "oven"],
      kiln: ["kiln", "brick", "bricks", "brickyard", "pottery"],
      "clay pit": ["claypit", "clay", "quarry"],
      joinery: ["joinery", "carpenter", "furniture", "woodworks"],
      woodlot: ["woodlot", "sawmill", "lumber", "timber", "mill"],
      farm: ["farm", "wheat", "grain", "field", "fields"],
      winery: ["winery", "vineyard", "wine"],
      "flax field": ["flaxfield", "flax", "flaxfarm", "linen"],
      weavery: ["weavery", "loom", "weaver", "cloth", "textile"],
      "great house": ["greathouse", "villa", "manor", "estate"],
      house: ["house", "houses", "insula", "home", "residence", "quarter"],
      "guild hall": ["guildhall", "guild", "hall", "office"],
      watchtower: ["watchtower", "tower", "gate", "guard", "citywatch", "wall"],
    };
    const wantTerms = new Set<string>();
    if (wantLabel) wantTerms.add(wantLabel);
    if (wantRole) wantTerms.add(wantRole);
    for (const [canonicalRole, syns] of Object.entries(ROLE_SYNONYMS)) {
      if (syns.some(matches)) {
        wantTerms.add(norm(canonicalRole));
        for (const s of syns) wantTerms.add(s);
      }
    }

    if (wantTerms.size > 0 && clickables.length > 0) {
      let bestBldg: SelectedBuilding | null = null;
      let bestScore = -Infinity;
      for (let i = 0; i < clickables.length; i++) {
        const b = clickables[i]!;
        const role = terms(b.role), name = terms(b.displayName);
        const monument = terms(b.monumentName), id = terms(b.id);
        let matchWeight = 0;
        for (const t of wantTerms) {
          if (t.length < 3) continue;
          if (monument.has(t)) matchWeight = Math.max(matchWeight, 120);
          else if (role.has(t)) matchWeight = Math.max(matchWeight, 100);
          else if (name.has(t)) matchWeight = Math.max(matchWeight, 85);
          else if (id.has(t)) matchWeight = Math.max(matchWeight, 65);
        }
        if (matchWeight <= 0) continue;
        const seatBonus = query.seat && b.seat === query.seat ? 40 : 0;
        const d = Math.sqrt(dist2ToRef(b.worldPos[0], b.worldPos[2]));
        const score = matchWeight + seatBonus - d * 0.05;
        if (score > bestScore) {
          bestScore = score;
          bestBldg = b;
        }
      }
      if (bestBldg) {
        return flyAndReturn(
          bestBldg.worldPos,
          Math.max(8, bestBldg.footprintRadius || 10),
          bestBldg.monumentName || bestBldg.displayName || rawLabel || "Site",
          bestBldg,
        );
      }
    }

    // 5. Economic building anchors & decor anchors (markets / fountains / monuments)
    if (wantTerms.size > 0) {
      const econ = arch.getEconomicBuildingAnchors();
      let bestEcon: (typeof econ)[number] | null = null;
      let bestEconScore = -Infinity;
      for (let i = 0; i < econ.length; i++) {
        const a = econ[i]!;
        const aliases = new Set([...terms(a.role), ...terms(a.monumentName)]);
        const matched = [...wantTerms].some(t => t.length >= 3 && aliases.has(t));
        if (!matched) continue;
        const seatBonus = query.seat && a.seat === query.seat ? 40 : 0;
        const d = Math.sqrt(dist2ToRef(a.x, a.z));
        const sc = 80 + seatBonus - d * 0.05;
        if (sc > bestEconScore) {
          bestEconScore = sc;
          bestEcon = a;
        }
      }
      if (bestEcon) {
        const rad = Math.max(10, Math.hypot(bestEcon.halfW || 4, bestEcon.halfD || 4) * 2.2);
        return flyAndReturn([bestEcon.x, 2.5, bestEcon.z], rad, bestEcon.monumentName || rawLabel || "Site", null);
      }
      if (["market", "bazaar", "stall"].some(matches)) {
        const markets = arch.getDecorAnchors().markets;
        if (markets.length > 0) {
          const nearest = [...markets].sort((a, b) => dist2ToRef(a.x, a.z) - dist2ToRef(b.x, b.z))[0]!;
          return flyAndReturn([nearest.x, nearest.y, nearest.z], 10, "Market", null);
        }
      }
      if (["fountain", "plaza", "square"].some(matches)) {
        const fountains = arch.getDecorAnchors().fountains;
        if (fountains.length > 0) {
          const nearest = [...fountains].sort((a, b) => dist2ToRef(a.x, a.z) - dist2ToRef(b.x, b.z))[0]!;
          return flyAndReturn([nearest.x, nearest.y, nearest.z], 10, "Plaza", null);
        }
      }
    }

    // 6. Governor seat anchor fallback
    if (query.seat) {
      const seatAnchor = getSeatAnchor(query.seat);
      if (seatAnchor) {
        const guildBldg = clickables.find((b) => b.seat === query.seat && b.role === "guild hall") ??
          clickables.find((b) => b.seat === query.seat) ?? null;
        return flyAndReturn(seatAnchor.pos, seatAnchor.radius, rawLabel || query.seat, guildBldg);
      }
    }

    // 7. Generic fallback world position or Citadel center
    if (query.fallbackPos && Number.isFinite(query.fallbackPos[0]) && Number.isFinite(query.fallbackPos[2])) {
      return flyAndReturn(
        [query.fallbackPos[0], query.fallbackPos[1] || 1, query.fallbackPos[2]],
        14,
        rawLabel || "Site",
        null,
      );
    }
    const castleFallback = getCastleAnchor();
    return castleFallback ? flyAndReturn(castleFallback.pos, 18, "Citadel", null) : null;
  }

  function setHideHud(hidden: boolean) {
    const next = Boolean(hidden);
    if (hideHudMode === next && Boolean(state.hideHud) === next) return;
    hideHudMode = next;
    state = { ...state, hideHud: next };
    syncPhotoModeHidden();
    markFrameDirty();
    overlaysDirty = false;
    emitProjectedLabels();
    emitSpeechBubbles();
  }

  // Keyboard navigation state (WASD / Arrows ground glide, Q/E yaw, Home overview)
  const keys = new Set<string>();
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target instanceof Element ? e.target : document.body;
    if (e.defaultPrevented || t.closest("input, select, textarea, [role='slider'], [role='separator']")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "escape") {
      if (pinnedArcId !== null) {
        clearPinnedOverlayArc();
      }
      arch.setSelectedBuilding(null);
      callbacks.onSelectBuilding?.(null);
      markFrameDirty();
      return;
    }
    if (k === "home") {
      e.preventDefault();
      notifyUserCameraInput();
    spatialAmbient.notifyUserGesture();
      applyCameraPreset("macro");
      return;
    }
    if (
      k === "w" || k === "a" || k === "s" || k === "d" ||
      k === "q" || k === "e" ||
      k === "arrowup" || k === "arrowdown" || k === "arrowleft" || k === "arrowright"
    ) {
      notifyUserCameraInput();
    spatialAmbient.notifyUserGesture();
      keys.add(k);
      markFrameDirty();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.key.toLowerCase());
  };
  const onBlur = () => keys.clear();
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  // Pointer navigation (Left-drag pan, Right/Middle-drag orbit+tilt, Scroll zoom toward cursor, Click pick)
  let dragMode: "none" | "pan" | "orbit" = "none";
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let movedPx = 0;
  let lastHoverArcId: string | null = null;
  let pinnedArcId: string | null = null;
  let lastArcCalloutKey = "";

  function isOverlayArcPickingActive(clientX: number, rect: DOMRect): boolean {
    if (state.cinema || hideHudMode || motion.getPickableOverlayArcCount() === 0) return false;
    if (state.splitCompare) {
      return clientX - rect.left >= getCurtainSplitPx();
    }
    return state.view !== "city";
  }

  function hideCurtainTraffic(view: InfoView) {
    return !stageController.isTradeFlowActive() &&
      (view === "agents" || ((view === "signals" || view === "policies") && !state.showTrafficInAnalysis));
  }

  // Hover and click share the same ray and precedence. Broad ink/road hit
  // regions must never take a visible traveller's click.
  const pickCenter = new Vector3();
  function pickPointerTarget(clientX: number, rect: DOMRect) {
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ray = _raycaster.ray;
    const column = scoreHit(clientX, rect);
    if (column) return { kind: "score", column } as const;
    const leftCity = state.splitCompare && clientX - rect.left < getCurtainSplitPx();
    const view = leftCity ? "city" : state.splitCompare && state.view === "city" ? "policies" : state.view;
    if (!state.splitCompare || leftCity || !hideCurtainTraffic(view)) {
      const roadWalker = motion.pickWalkerAt?.(ray) ?? null;
      const quayWalker = riverfront.pickWalkerAt?.(ray) ?? null;
      const walkerHit = roadWalker && quayWalker
        ? (roadWalker.dist <= quayWalker.dist ? roadWalker : quayWalker)
        : (roadWalker ?? quayWalker);
      const walker = walkerHit?.hit;
      const cart = motion.pickCartAt?.(ray)?.hit;
      // Walker capsules can overlap the middle of a cart on narrow roads.
      // In an overlap, prefer the body whose center is closest to the pointer.
      if (walker && cart) {
        pickCenter.fromArray(cart.worldPos);
        pickCenter.y += cart.kind === "rider" ? 0.9 : 0.85;
        const cartOffsetSq = ray.distanceSqToPoint(pickCenter);
        pickCenter.fromArray(walker.worldPos);
        pickCenter.y += 1.225;
        if (cartOffsetSq < ray.distanceSqToPoint(pickCenter)) return { kind: "cart", id: cart.id, cart } as const;
      }
      if (walker) return { kind: "walker", walker } as const;
      const id = motion.pickCartAt ? cart?.id : motion.pickCart(ray);
      if (id) return { kind: "cart", id, cart } as const;
    }
    if (view === "city" && harborShips.group.visible && !frame?.isSynthetic) {
      const boat = harborShips.pick(ray);
      if (boat) return { kind: "ship", boat } as const;
    }
    const stage = view === "agents" || view === "policies" ? stageController.pickStage(ray) : null;
    if (stage && stage.kind !== "ribbon") return { kind: "stage", stage } as const;
    if (isOverlayArcPickingActive(clientX, rect)) {
      const arc = motion.pickOverlayArc(ray);
      if (arc) return { kind: "arc", arc } as const;
    }
    return stage ? { kind: "stage", stage } as const : null;
  }

  function emitOverlayArcCallout(
    arc: OverlayArcPickInfo | null,
    pinned: boolean,
    pointerClientX?: number,
    pointerClientY?: number,
  ) {
    if (!arc || state.cinema || hideHudMode) {
      if (lastArcCalloutKey !== "") {
        lastArcCalloutKey = "";
        callbacks.onOverlayArcCallout?.(null);
      }
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    let sx: number;
    let sy: number;
    if (!pinned && pointerClientX !== undefined && pointerClientY !== undefined) {
      sx = pointerClientX - rect.left + 16;
      sy = pointerClientY - rect.top - 18;
    } else {
      _proj.set(arc.worldAnchor.x, arc.worldAnchor.y, arc.worldAnchor.z).project(camera);
      if (_proj.z < -1 || _proj.z > 1) {
        if (lastArcCalloutKey !== "") {
          lastArcCalloutKey = "";
          callbacks.onOverlayArcCallout?.(null);
        }
        return;
      }
      sx = (_proj.x * 0.5 + 0.5) * w;
      sy = (-_proj.y * 0.5 + 0.5) * h - 18;
    }
    const clampedX = Math.round(clamp(sx, 118, Math.max(120, w - 280)));
    const clampedY = Math.round(clamp(sy, 90, Math.max(94, h - 150)));
    const key = `${arc.id}|${pinned ? 1 : 0}|${clampedX}|${clampedY}`;
    if (key === lastArcCalloutKey) return;
    lastArcCalloutKey = key;
    callbacks.onOverlayArcCallout?.({ arc, sx: clampedX, sy: clampedY, pinned });
  }

  function clearPinnedOverlayArc() {
    const hadPinned = pinnedArcId !== null;
    pinnedArcId = null;
    lastHoverArcId = null;
    const changed = motion.setHoveredOverlayArc(null);
    emitOverlayArcCallout(null, false);
    if (hadPinned || changed) markFrameDirty();
  }

  function syncPinnedOverlayArcProjection() {
    if (pinnedArcId === null) return;
    const liveArc = motion.getHoveredOverlayArc();
    if (!liveArc || liveArc.id !== pinnedArcId || state.cinema || hideHudMode || (state.view === "city" && !state.splitCompare)) {
      clearPinnedOverlayArc();
      return;
    }
    emitOverlayArcCallout(liveArc, true);
  }

  function rayToGround(clientX: number, clientY: number, out: Vector3): boolean {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    _raycaster.setFromCamera(_ndc, camera);
    return _raycaster.ray.intersectPlane(_groundPlane, out) !== null;
  }

  const onPointerDown = (e: PointerEvent) => {
    stopJourney();
    if (e.button === 0) dragMode = "pan";
    else if (e.button === 2 || e.button === 1) dragMode = "orbit";
    else return;
    notifyUserCameraInput();
    spatialAmbient.notifyUserGesture();
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    movedPx = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  const onPointerMove = (e: PointerEvent) => {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    if (dragMode === "pan") {
      arch.setHoveredBuilding(null);
      lastHoverBldgId = null;
      if (pinnedArcId === null && lastHoverArcId !== null) {
        lastHoverArcId = null;
        motion.setHoveredOverlayArc(null);
        emitOverlayArcCallout(null, false);
      }
      movedPx += Math.hypot(dx, dy);
      const panScale = dist * 0.00175;
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      desiredTarget.x -= (rightX * dx - fwdX * dy) * panScale;
      desiredTarget.z -= (rightZ * dx - fwdZ * dy) * panScale;
      clampTarget();
      markFrameDirty();
    } else if (dragMode === "orbit") {
      arch.setHoveredBuilding(null);
      lastHoverBldgId = null;
      if (pinnedArcId === null && lastHoverArcId !== null) {
        lastHoverArcId = null;
        motion.setHoveredOverlayArc(null);
        emitOverlayArcCallout(null, false);
      }
      movedPx += Math.hypot(dx, dy);
      desiredYaw -= dx * 0.0055;
      desiredPitch = clamp(desiredPitch + dy * 0.0048, MIN_PITCH, MAX_PITCH);
      markFrameDirty();
    } else if (graph) {
      // Hover hex highlight + tactile building footprint outline + C2-NP-1 3D flow arc hover picking (throttled <= 24Hz)!
      if (e.target !== canvas || e.buttons !== 0 || state.cinema || hideHudMode) {
        if (canvas.style.cursor === "pointer") canvas.style.cursor = "";
        if (lastHoverHexId !== null || lastHoverBldgId !== null || (pinnedArcId === null && lastHoverArcId !== null)) {
          lastHoverHexId = null;
          lastHoverBldgId = null;
          motion.setHoveredHex(null, null);
          arch.setHoveredBuilding(null);
          if (pinnedArcId === null && lastHoverArcId !== null) {
            lastHoverArcId = null;
            motion.setHoveredOverlayArc(null);
            emitOverlayArcCallout(null, false);
          }
          markFrameDirty();
        }
      } else {
        const nowTs = performance.now();
        if (nowTs - lastHoverPickTs >= 42) {
          lastHoverPickTs = nowTs;
          const rect = canvas.getBoundingClientRect();
          const hasRay = rayToGround(e.clientX, e.clientY, _hit);
          const pick = pickPointerTarget(e.clientX, rect);
          const pickedArc = pick?.kind === "arc" ? pick.arc : null;
          const overActor = pick?.kind === "walker" || pick?.kind === "cart" || pick?.kind === "ship";
          callbacks.onScoreHover?.(pick?.kind === "score" ? pick.column : null);
          const nextCursor = pick ? "pointer" : "";
          if (canvas.style.cursor !== nextCursor) canvas.style.cursor = nextCursor;

          if (overActor) {
            clearPinnedOverlayArc();
          } else if (pinnedArcId === null) {
            const nextArcId = pickedArc?.id ?? null;
            if (nextArcId !== lastHoverArcId) {
              lastHoverArcId = nextArcId;
              const changed = motion.setHoveredOverlayArc(nextArcId);
              if (changed) markFrameDirty();
            }
            emitOverlayArcCallout(pickedArc, false, e.clientX, e.clientY);
          }

          if (state.view !== "city" || pick || isOverlayArcPickingActive(e.clientX, rect)) {
            if (lastHoverBldgId !== null) {
              lastHoverBldgId = null;
              arch.setHoveredBuilding(null);
              markFrameDirty();
            }
            if (hasRay || pick) {
              const hovered = pick ? null : pickHexIdAt(graph, _hit.x, _hit.z);
              if (hovered !== lastHoverHexId) {
                lastHoverHexId = hovered;
                motion.setHoveredHex(graph, hovered);
                overlaysDirty = true;
                markFrameDirty();
              }
            }
          } else if (hasRay) {
            const hovered = pickHexIdAt(graph, _hit.x, _hit.z);
            const hoveredBldg = arch.pickBuilding(_raycaster.ray);
            const nextBldgId = hoveredBldg?.id ?? null;
            if (hovered !== lastHoverHexId || nextBldgId !== lastHoverBldgId) {
              if (hovered !== lastHoverHexId) overlaysDirty = true;
              lastHoverHexId = hovered;
              lastHoverBldgId = nextBldgId;
              motion.setHoveredHex(graph, hovered);
              arch.setHoveredBuilding(hoveredBldg);
              markFrameDirty();
            }
          }
        }
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const wasPan = dragMode === "pan";
    dragMode = "none";
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }

    if (wasPan && movedPx < 5 && graph) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      _raycaster.setFromCamera(_ndc, camera);
      const pick = pickPointerTarget(e.clientX, rect);
      if (pick?.kind === "score") {
        const col = pick.column;
        callbacks.onSelectBuilding?.(null);
        callbacks.onSelectSeat?.(col==="castle"?null:col);
        callbacks.onScoreHover?.(col);
        markFrameDirty();
        return;
      }
      if (pick?.kind === "stage") {
        const stageHit = pick.stage;
        arch.setSelectedBuilding(null);
        callbacks.onSelectBuilding?.(null);
        if (stageHit.kind === "dial_pip" && stageHit.pip) {
          stageController.setPolicyFocus(stageHit.pip.seat, stageHit.pip.policyId);
          callbacks.onSelectSeat?.(stageHit.pip.seat);
        } else if (stageHit.kind === "ribbon" && stageHit.ribbon) {
          stageController.setHighlightedMessageId(stageHit.ribbon.messageIds[0] ?? null);
          callbacks.onSelectSeat?.(stageHit.ribbon.fromSeat);
        } else if (stageHit.seat) {
          callbacks.onSelectSeat?.(stageHit.seat);
        }
        markFrameDirty();
        return;
      }
      if (pick?.kind === "arc") {
        const pickedArc = pick.arc;
        if (pinnedArcId === pickedArc.id) {
          clearPinnedOverlayArc();
        } else {
          pinnedArcId = pickedArc.id;
          lastHoverArcId = pickedArc.id;
          motion.setHoveredOverlayArc(pickedArc.id);
          emitOverlayArcCallout(pickedArc, true);
          markFrameDirty();
        }
        return;
      }
      if (pinnedArcId !== null || lastHoverArcId !== null) {
        clearPinnedOverlayArc();
      }
      const boat = pick?.kind === "ship" ? pick.boat : null;
      callbacks.onVessel?.(boat);
      if (boat) {
        const shipEntity: PickedLivingEntity = {
          id: `ship-${boat.id}`,
          kind: "ship",
          role: boat.label ?? boat.shipClass ?? "Fishing Boat",
          label: boat.label ?? "Fishing Boat",
          origin: boat.origin,
          cargoGood: boat.cargoGood,
          state: boat.state,
          tripId: boat.tripId,
          worldPos: [boat.x, -0.58, boat.z],
        };
        const dlg = resolveLivingDialogue(shipEntity, frame);
        playClickSfx("ship");
        playVoiceClip(dlg.voiceKey);
        if (callbacks.onSelectShipment) callbacks.onSelectShipment(boat.tripId ?? null, shipEntity);
        else callbacks.onSelectLiving?.(shipEntity);
        markFrameDirty();
        return;
      }
      if (pick?.kind === "walker") {
        const pickedWalkerHit = pick.walker;
        const trueLabel = pickedWalkerHit.label || pickedWalkerHit.role;
        const walkerEntity: PickedLivingEntity = {
          id: pickedWalkerHit.id,
          kind: "walker",
          role: trueLabel,
          label: trueLabel,
          homeRole: pickedWalkerHit.homeRole,
          targetRole: pickedWalkerHit.targetRole,
          cargoGood: pickedWalkerHit.cargoGood ?? undefined,
          agentSeat: pickedWalkerHit.agentSeat ?? undefined,
          tripId: null,
          worldPos: pickedWalkerHit.worldPos,
        };
        const dlg = resolveLivingDialogue(walkerEntity, frame);
        playClickSfx(resolveClickSfxRole(trueLabel));
        playVoiceClip(dlg.voiceKey);
        callbacks.onSelectBuilding?.(null);
        if (callbacks.onSelectShipment) callbacks.onSelectShipment(null, walkerEntity);
        else callbacks.onSelectLiving?.(walkerEntity);
        markFrameDirty();
        return;
      }
      if (pick?.kind === "cart") {
        return selectCartHit(pick.id, pick.cart);
      }
      const pickedBuilding = arch.pickBuilding(_raycaster.ray);
      if (pickedBuilding) return selectBuildingHit(pickedBuilding);
      if (_raycaster.ray.intersectPlane(_groundPlane, _hit)) {
        const picked = pickHexIdAt(graph, _hit.x, _hit.z);
        arch.setSelectedBuilding(null);
        callbacks.onSelectBuilding?.(null);
        if (picked && picked !== "castle") {
          callbacks.onSelectSeat?.(picked);
        } else {
          callbacks.onSelectSeat?.(null);
        }
        markFrameDirty();
      }
    }
    void downX;
    void downY;
  };

  const onWheel = (e: WheelEvent) => {
    stopJourney();
    notifyUserCameraInput();
    spatialAmbient.notifyUserGesture();
    e.preventDefault();
    const hasBeforeHit = rayToGround(e.clientX, e.clientY, _wheelHit);
    const factor = Math.exp(clamp(e.deltaY, -180, 180) * 0.0011);
    const nextDist = clamp(desiredDist * factor, MIN_DIST, MAX_DIST);
    const ratio = nextDist / desiredDist;
    desiredDist = nextDist;
    // Zoom smoothly toward cursor point on the ground (Cities: Skylines style; P11 scratch vector)
    if (hasBeforeHit && ratio < 0.999) {
      desiredTarget.lerp(_wheelHit, (1 - ratio) * 0.38);
      clampTarget();
    }
    markFrameDirty();
  };

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  const onPointerLeave = () => {
    callbacks.onScoreHover?.(null);
    if (canvas.style.cursor === "pointer") canvas.style.cursor = "";
    if (lastHoverHexId !== null || lastHoverBldgId !== null || (pinnedArcId === null && lastHoverArcId !== null)) {
      if (lastHoverHexId !== null) overlaysDirty = true;
      lastHoverHexId = null;
      lastHoverBldgId = null;
      motion.setHoveredHex(null, null);
      arch.setHoveredBuilding(null);
      if (pinnedArcId === null && lastHoverArcId !== null) {
        lastHoverArcId = null;
        motion.setHoveredOverlayArc(null);
        emitOverlayArcCallout(null, false);
      }
      markFrameDirty();
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);

  function cameraTargetLimit() {
    return Math.max(plan.eastCoastX, plan.anchors.offshore.z, (graph?.outerRadius ?? plan.R) * 1.15);
  }

  function clampTarget() {
    const limit = cameraTargetLimit();
    desiredTarget.x = clamp(desiredTarget.x, -limit, limit);
    desiredTarget.y = Math.max(MIN_TARGET_Y, desiredTarget.y);
    desiredTarget.z = clamp(desiredTarget.z, -limit, limit);
  }

  // §1.1 Lens camera pitch rule: if pitch < 30° on entering a lens, ease pitch to 38° over 600ms and restore on return to City.
  const LENS_MIN_PITCH_RAD = (30 * Math.PI) / 180;
  const LENS_TARGET_PITCH_RAD = (38 * Math.PI) / 180;
  const LENS_PITCH_TWEEN_SEC = 0.6;
  let savedCityPitchForLens: number | null = null;
  let lensPitchTween: { from: number; to: number; elapsed: number; duration: number } | null = null;
  let lastVisualView: InfoView = state.view;
  let lastLensTransitionMeta: { from: InfoView; to: InfoView; tsMs: number } | null = null;

  function cancelLensPitchTween(clearSaved = false) {
    lensPitchTween = null;
    if (clearSaved) savedCityPitchForLens = null;
  }

  function startLensPitchTween(targetPitch: number) {
    const clampedTarget = clamp(targetPitch, MIN_PITCH, MAX_PITCH);
    const reduced =
      typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    if (clockMode === "fixed" || reduced) {
      lensPitchTween = null;
      desiredPitch = pitch = clampedTarget;
      syncCameraFromSpherical();
      return;
    }
    lensPitchTween = {
      from: pitch,
      to: clampedTarget,
      elapsed: 0,
      duration: LENS_PITCH_TWEEN_SEC,
    };
    desiredPitch = clampedTarget;
    markFrameDirty();
  }

  function stepLensPitchTween(dt: number): boolean {
    if (!lensPitchTween) return false;
    lensPitchTween.elapsed += dt;
    const u = clamp(lensPitchTween.elapsed / lensPitchTween.duration, 0, 1);
    const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    pitch = clamp(lensPitchTween.from + (lensPitchTween.to - lensPitchTween.from) * ease, MIN_PITCH, MAX_PITCH);
    desiredPitch = pitch;
    syncCameraFromSpherical();
    if (u >= 1) {
      lensPitchTween = null;
    }
    return true;
  }

  // ---------------------------------------------------------------- View Swapping & Pixel-Locked Split
  function applyVisualView(view: InfoView, applied?:InfoView) {
    const prevView = lastVisualView;
    lastVisualView = view;
    if (prevView !== view) {
      lastLensTransitionMeta = { from: prevView, to: view, tsMs: Math.round(performance.now()) };
      // §1.1 Camera pitch rule on City <-> Lens transitions
      if (!state.splitCompare && prevView === "city" && view !== "city") {
        if (desiredPitch < LENS_MIN_PITCH_RAD) {
          savedCityPitchForLens = desiredPitch;
          startLensPitchTween(LENS_TARGET_PITCH_RAD);
        } else {
          savedCityPitchForLens = null;
        }
      } else if (!state.splitCompare && prevView !== "city" && view === "city") {
        if (savedCityPitchForLens !== null) {
          const restore = savedCityPitchForLens;
          savedCityPitchForLens = null;
          startLensPitchTween(restore);
        }
      }
    }
    // §2.5: Flush batched actor matrices at the START of every lens transition even when paused!
    actorsDirty = true;
    markFrameDirty();

    const activeOverlayView: InfoView = state.splitCompare && view === "city" ? "policies" : view;
    const combined=view==="custom" ? state.layers??defaults : null;
    const ground:InfoView = combined?.sleep ? "awake" : combined?.policies ? "policies"
      : view==="score" || combined ? "city" : activeOverlayView;
    if(frame){
      score.update(
        frame,
        state,
        (showsColumns(state) || combined?.citadel) ? arch.scoreSites() : new Map(),
        scoreUpdateOptions(),
      );
    }
    callbacks.onScoreHover?.(null);
    arch.setShowAgentPawns(state.showAgentPawns ?? true);
    arch.setTradeProducerGood(state.tradeProducerGood ?? "none");
    arch.setRouteContext({
      tradeGood: state.tradeGood,
      selectedSeat: state.selectedSeat,
      cartFilter: state.cartFilter ?? "all",
      signalFilter: state.signalFilter ?? "all",
    });
    if (state.splitCompare) {
      // Keep Left half pure sunlit City colors while preparing Right half survey plate lens overlays
      mats.applyInfoViewMaterials(activeOverlayView);
      arch.applyView("city", state.policyMetric);
      arch.prepareSplitOverlay?.(ground === "agents" ? "city" : ground, state.policyMetric);
      motion.updateOverlay(state, activeOverlayView);
      stageController.setView(activeOverlayView, true);
    } else {
      // §1.2: Sun shadows stay ON at 45% intensity in all lenses (unless user set graphics.shadows === "off")
      applyShadowSuppression(false);
      motion.setAnalysisTrafficHidden(
        (view === "signals" || view === "policies") && !(state.showTrafficInAnalysis ?? false),
      );
      mats.applyInfoViewMaterials(view);
      // Zero instant `uWhiteout` sets! ALL non-City lenses tween smoothly over 420ms via `stageController.setView`!
      mats.setSplitViewUniforms?.(0.0, view === "trade" ? 1.0 : 0.0, 0.0);
      if (view === "city") {
        applyAtmospherePaletteBase();
        lighting.setInfoViewLighting("city");
        applyMachineEraLighting();
      }
      if (ground !== applied) arch.applyView(ground, state.policyMetric);
      motion.updateOverlay(state, activeOverlayView);
      stageController.setView(view, clockMode === "fixed");
    }
    syncLivingCityView();
  }

  /** Quiet neutral studio sun for whiteout analysis lenses (never tinted by the city atmosphere preset). */
  function applyNeutralAnalysisLighting() {
    lighting.sunLight.color.setHex(0xfff1d6);
    lighting.fillLight.color.setHex(0x7aa4d6);
    lighting.setBloomStrength(0.0);
    if (!machineEraState.active) setTerrainEraUniforms(0, 0, 0, 0);
    syncSunPositionForTarget();
    syncFogDistance();
  }

  /** Living-city VFX visibility, cloud shadows & cinematic lens follow the active InfoView (hidden in whiteout lenses!). */
  function cityCloudStrength(): number {
    if (!livingCityOn || !graphics.clouds || galleryMode) return 0;
    const base = atmospherePalette(atmospherePreset).cloudShadow;
    return machineEraState.active ? base * 0.5 : base;
  }

  function syncLivingCityView(durationMs?: number) {
    const isCity = state.view === "city";
    const showCityPost = (isCity || state.splitCompare) && !galleryMode;
    const isAct1CitySky = (isCity || state.splitCompare) && !machineEraState.active && !galleryMode;
    living.setEnabled(livingCityOn && !galleryMode);
    living.setEffects(graphics);
    activity(true);
    actorsDirty=true;
    living.setView(state.view, state.splitCompare);
    living.setSplitHalfVisible(true);
    harborShips.setVisible((isCity || state.splitCompare) && !riverfrontStageDecorHidden && !galleryMode);
    if (riverfrontStageDecorHidden) {
      living.group.visible = false;
      enforceRiverfrontStageDecorHidden();
    } else {
      living.group.visible = livingCityOn && !galleryMode;
    }
    mats.setCloudShadows?.(!state.splitCompare && !isCity ? 0 : cityCloudStrength());
    lighting.setSkyboxPreset(atmospherePreset, isAct1CitySky, (envTex) => {
      mats.setEnvironmentMap?.(envTex);
      markFrameDirty();
    }, durationMs);
    if (!isAct1CitySky) {
      lighting.setSkyboxActive(false);
    }
    // Filmic LUT & Tilt-Shift (`cinematicLens`) stay active on full City view AND on the left City half of Split Compare (`vUv.x < uSplitX`),
    // while strictly bypassed in full whiteout analysis lenses (`trade`/`policies`/`signals`/`awake`)!
    setPostSplitX(state.splitCompare ? clamp(state.splitRatio ?? 0.5, 0, 1) : 1.0);
    lighting.setAtmosphereLut(atmospherePreset, showCityPost, machineEraState.active ? 0.65 : 1.0);
    const dawnLutId: DawnLutId | null =
      !showCityPost
        ? null
        : atmospherePreset === "dawn_rise"
          ? "dawn_archival_film"
          : atmospherePreset === "golden_harbor"
            ? "golden_harbor_cinema"
            : atmospherePreset === "synthwave_dawn"
              ? "synthwave_dawn"
              : null;
    lighting.setDawnLutPreset?.(dawnLutId);
    lighting.setCinematicLens(cinematicLensOn && showCityPost);
  }

  const hudSafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  let railRightInsetPx = 0;

  function applyCameraRailOffset() {
    if (state.splitCompare) {
      camera.clearViewOffset();
      return;
    }
    const w = cachedCssW;
    const h = cachedCssH;
    const effectiveRight = Math.max(railRightInsetPx, hudSafeInsets.right);
    const effectiveLeft = hudSafeInsets.left;
    const netShiftX = (effectiveRight - effectiveLeft) * 0.5;
    if (dawnCut) {
      const { shiftX, shiftY, weight } = dawnCut;
      camera.setViewOffset(w, h, shiftX * w * weight + netShiftX * (1 - weight), shiftY * h * weight, w, h);
      return;
    }
    if (Math.abs(netShiftX) > 0.5 && w > effectiveRight + effectiveLeft + 120) {
      // Shift optical frustum cleanly so the visible city centers inside the shared safe map rectangle
      // WITHOUT modifying camera.position, camera.quaternion, or camera.matrixWorld!
      camera.setViewOffset(w, h, netShiftX, 0, w, h);
    } else {
      camera.clearViewOffset();
    }
  }

  function setViewOffsetPx(rightInsetPx: number) {
    const next = Math.max(0, Math.round(Number.isFinite(rightInsetPx) ? rightInsetPx : 0));
    if (next === railRightInsetPx) return;
    railRightInsetPx = next;
    applyCameraRailOffset();
    overlaysDirty = true;
    markFrameDirty();
    if (clockMode === "fixed" && graph && frame) {
      renderFrame();
    }
  }

  function recordCanvasResize(caller: string) {
    if (!qaModeEnabled) return;
    const entry: QaResizeEntry = {
      tsMs: Math.round(performance.now()),
      w: cachedCssW,
      h: cachedCssH,
      pr: Math.round(renderer.getPixelRatio() * 100) / 100,
      caller,
      redrawnInSameTask: false,
    };
    qaResizeLog.push(entry);
    pendingQaResizeEntry = entry;
    queueMicrotask(() => {
      if (pendingQaResizeEntry === entry && !entry.redrawnInSameTask && !disposed) {
        console.warn("[Eridu QA R1] canvas resized without redraw", caller, entry);
      }
    });
  }

  function resize(caller = "resize", syncPresent = false) {
    cachedCssW = Math.max(1, canvas.clientWidth || window.innerWidth || 1);
    cachedCssH = Math.max(1, canvas.clientHeight || window.innerHeight || 1);
    camera.aspect = cachedCssW / cachedCssH;
    if (dawnCut?.start === null) alignDawnSun();
    else applyCameraRailOffset();
    const didResize = lighting.resize(cachedCssW, cachedCssH);
    if (didResize) {
      markCurtainTargetsDirty(true, true);
      recordCanvasResize(caller);
    }
    overlaysDirty = true;
    aqueductVisDirty = true;
    markFrameDirty();
    // Sprint 5 (W3 + Rule R1): Any canvas backing size change must redraw synchronously in the same task
    // (held only while the initial boot veil/compile hold is active before firstDraw).
    if (didResize && syncPresent && frame && graph && !disposed && !renderPaused && !isBootDrawHeld()) {
      syncCurtainSplitBeforeStep();
      stepWorld(0, false);
      presentFrame(true, performance.now());
    }
  }

  const ro = new ResizeObserver(() => resize("ResizeObserver", true));
  ro.observe(canvas);
  resize("init", false);

  // ---------------------------------------------------------------- Floating District Nameplates & Live Speech Bubbles Projection

  function setHudSafeInsets(insets: HudSafeInsets) {
    const nextTop = Math.max(0, Math.round(insets.top ?? 0));
    const nextRight = Math.max(0, Math.round(insets.right ?? 0));
    const nextBottom = Math.max(0, Math.round(insets.bottom ?? 0));
    const nextLeft = Math.max(0, Math.round(insets.left ?? 0));
    if (
      hudSafeInsets.top === nextTop &&
      hudSafeInsets.right === nextRight &&
      hudSafeInsets.bottom === nextBottom &&
      hudSafeInsets.left === nextLeft
    ) {
      return;
    }
    hudSafeInsets.top = nextTop;
    hudSafeInsets.right = nextRight;
    hudSafeInsets.bottom = nextBottom;
    hudSafeInsets.left = nextLeft;
    // §6.3 & §7.1: forward safe insets to StageController (medallion tags & dependency callouts) and center camera in safe rectangle
    stageController.setSafeInsets({ top: nextTop, right: nextRight, bottom: nextBottom, left: nextLeft });
    if (!state.splitCompare) {
      applyCameraRailOffset();
    }
    overlaysDirty = false;
    emitProjectedLabels();
    emitSpeechBubbles();
    markFrameDirty();
  }

  function emitSpeechBubbles() {
    if (!callbacks.onBubbles) return;
    if (
      galleryMode ||
      !graph ||
      !frame ||
      !(state.showSpeechBubbles ?? true) ||
      state.cinema ||
      hideHudMode ||
      frame.sourceId.startsWith("synthetic:max-")
    ) {
      callbacks.onBubbles([]);
      return;
    }

    const w = cachedCssW;
    const h = cachedCssH;
    const charPositions = agentChars.getPawnPositions();
    const pawnPositions = charPositions.size > 0 ? charPositions : arch.getAgentPawnPositions();

    const agentBySeat = new Map(frame.agents.map((a, idx) => [a.seat, { agent: a, idx }] as const));
    interface Candidate {
      seat: string;
      displayName: string;
      text: string;
      toLabel: string;
      kind: "direct" | "broadcast" | "post";
      byPolicy: boolean;
      day: number;
      isToday: boolean;
      moreCount: number;
      colorCss: string;
      priority: number;
      distSq: number;
    }

    const bestBySeat = new Map<string, Candidate>();
    const countBySeat = new Map<string, number>();
    const consider = (
      seat: string,
      text: string,
      day: number,
      isToday: boolean,
      kind: "direct" | "broadcast" | "post",
      toLabel: string,
      byPolicy: boolean,
    ) => {
      const info = agentBySeat.get(seat);
      if (!info) return;
      const clean = text.replace(/\s+/g, " ").trim();
      if (!clean) return;
      // Return a clean snippet (up to ~110 chars, NO manual JS "…") so CSS `-webkit-line-clamp: 2` renders ONE crisp ellipsis!
      const truncated = clean.length > 112 ? clean.slice(0, 112).replace(/[.…\s]+$/, "") : clean;
      countBySeat.set(seat, (countBySeat.get(seat) ?? 0) + 1);
      const pawn = pawnPositions.get(seat);
      const node = graph!.nodes[info.idx + 1];
      const wx = pawn?.x ?? node?.x ?? 0;
      const wz = pawn?.z ?? node?.z ?? 0;
      const distSq = (wx - camera.position.x) ** 2 + (wz - camera.position.z) ** 2;
      const isSelected = state.selectedSeat === seat;
      const kindBonus = kind === "direct" ? 20 : kind === "broadcast" ? 12 : 4;
      const priority = (isSelected ? 1000 : 0) + (isToday ? 100 : 0) + kindBonus + day * 0.1;
      const prev = bestBySeat.get(seat);
      if (!prev || priority > prev.priority) {
        bestBySeat.set(seat, {
          seat,
          displayName: info.agent.displayName,
          text: truncated,
          toLabel,
          kind,
          byPolicy,
          day,
          isToday,
          moreCount: 0,
          colorCss: getAgentColorIdentity(info.agent.seat, info.agent.index).baseHex,
          priority,
          distSq,
        });
      }
    };

    // 1. Direct & broadcast messages (today prioritized, latest earlier messages as truthful fallback)
    if (frame.messages) {
      for (let i = 0; i < frame.messages.length; i++) {
        const m = frame.messages[i]!;
        if (m.day > frame.day) continue;
        const kind: "direct" | "broadcast" = m.broadcast ? "broadcast" : "direct";
        const toLabel = m.broadcast
          ? "all"
          : m.to.length > 1
            ? `${m.to[0]} +${m.to.length - 1}`
            : m.to[0] ?? "all";
        consider(m.from, m.text, m.day, m.day === frame.day, kind, toLabel, m.byPolicy);
      }
    }
    // 2. Public notice-board posts
    if (frame.boardPosts) {
      for (let i = 0; i < frame.boardPosts.length; i++) {
        const p = frame.boardPosts[i]!;
        consider(p.seat, p.text, p.day, p.day === frame.day, "post", "Board", false);
      }
    }
    for (let i = 0; i < frame.agents.length; i++) {
      const a = frame.agents[i]!;
      if (a.boardPost) {
        consider(a.seat, a.boardPost.text, a.boardPost.day, a.boardPost.day === frame.day, "post", "Board", false);
      }
    }

    const candidates = [...bestBySeat.values()];
    candidates.sort((u, v) => {
      if (u.priority !== v.priority) return v.priority - u.priority;
      return u.distSq - v.distSq;
    });

    const out: SpeechBubbleAnchor[] = [];
    const placed: [number, number][] = [];
    const maxBubbles = 5;

    const nowMs = performance.now();
    const showcaseToastActive = nowMs < showcaseToastUntilMs;
    const topRightToolbarLeft = Math.max(w * 0.52, w - 450);
    const bubbleMinX = 116 + hudSafeInsets.left;
    const bubbleMaxX = w - 124 - hudSafeInsets.right;
    const bubbleMinY = 146 + hudSafeInsets.top;
    const bubbleMaxY = h - 134 - hudSafeInsets.bottom;

    for (let i = 0; i < candidates.length && out.length < maxBubbles; i++) {
      const c = candidates[i]!;
      const info = agentBySeat.get(c.seat);
      const pawn = pawnPositions.get(c.seat);
      const node = info ? graph.nodes[info.idx + 1] : undefined;
      const wx = pawn?.x ?? node?.x ?? 0;
      const wy = pawn ? pawn.y + 2.5 : 7.35;
      const wz = pawn?.z ?? node?.z ?? 0;

      _proj.set(wx, wy, wz).project(camera);
      if (_proj.z < -1 || _proj.z > 1) continue;
      const sx = (_proj.x * 0.5 + 0.5) * w;
      const sy = (-_proj.y * 0.5 + 0.5) * h;
      // C2-SK-2 + C7-SK-1: HUD-drawer-aware viewport safe margins (speech bubbles render ~74px ABOVE sy & ~210px wide).
      // Clears Top Navigation Bar, Left Icon Rail, Bottom Timeline Dock, active bottom/side HUD drawers
      // (Economic Production, New Run Studio, Active Jobs, Inspectors), top-right toolbar, Split Bar, and Showcase toast!
      if (sx < bubbleMinX || sx > bubbleMaxX || sy < bubbleMinY || sy > bubbleMaxY) continue;
      if (sx > topRightToolbarLeft && sy < 192 + hudSafeInsets.top) continue;
      if (showcaseToastActive && Math.abs(sx - w * 0.5) < 235 && sy < 212 + hudSafeInsets.top) continue;
      if (state.splitCompare && Math.abs(sx - w * 0.5) < 310 && sy < 188 + hudSafeInsets.top) continue;

      const isSel = c.seat === state.selectedSeat;
      if (!isSel) {
        let overlap = false;
        for (const [px, py] of placed) {
          if (Math.abs(sx - px) < 168 && Math.abs(sy - py) < 58) {
            overlap = true;
            break;
          }
        }
        if (overlap) continue;
      }
      placed.push([sx, sy]);
      out.push({
        seat: c.seat,
        displayName: c.displayName,
        text: c.text,
        toLabel: c.toLabel,
        kind: c.kind,
        byPolicy: c.byPolicy,
        day: c.day,
        isToday: c.isToday,
        moreCount: Math.max(0, (countBySeat.get(c.seat) ?? 1) - 1),
        x: Math.round(sx),
        y: Math.round(sy),
        visible: true,
        colorCss: c.colorCss,
      });
    }

    callbacks.onBubbles(out);
  }

  function emitProjectedLabels() {
    if (!callbacks.onLabels) return;
    if (
      galleryMode ||
      !graph ||
      !frame ||
      !state.showLabels ||
      state.cinema ||
      hideHudMode ||
      landingSky !== null ||
      shellElForAtmosphere?.dataset.screen === "home" ||
      episodeCues?.roleGroups?.length
    ) {
      callbacks.onLabels([]);
      return;
    }

    const w = cachedCssW;
    const h = cachedCssH;
    const out: ProjectedLabel[] = [];
    const placedBoxes: [number, number][] = [];
    const forceMinX = 68 + hudSafeInsets.left;
    const forceMaxX = w - (hudSafeInsets.right > 0 ? 78 + hudSafeInsets.right : 68);
    const forceMinY = 80 + hudSafeInsets.top;
    const forceMaxY = h - (hudSafeInsets.bottom > 0 ? 120 + hudSafeInsets.bottom : 112);
    const labelMinX = 116 + hudSafeInsets.left;
    const labelMaxX = w - 96 - hudSafeInsets.right;
    const labelMinY = 86 + hudSafeInsets.top;
    const labelMaxY = h - 118 - hudSafeInsets.bottom;

    const hasScoreColumns = score.markers.size > 0;
    const tryAdd = (
      id: string,
      kind: "agent" | "castle" | "harbor",
      wx: number,
      wy: number,
      wz: number,
      text: string,
      subtext: string,
      colorCss: string,
      awake: boolean | undefined,
      selected: boolean,
      policyCount: number | undefined,
      force = false,
    ) => {
      const column=score.markers.get(id);
      if (hasScoreColumns && cityTotalOnly() && kind === "agent" && !column) return;
      let sx = 0;
      let sy = 0;
      if(column) {
        _proj.set(column.x,column.top + 0.7,column.z).project(camera);
        if (state.splitCompare && (_proj.x * 0.5 + 0.5) * w < getCurtainSplitPx()) return;
        if (id === "castle") text = "Total";
        // If a very tall bar's crown projects above the top viewport edge, keep its label
        // cleanly anchored inside the upper safe margin as long as its column shaft is on-screen!
        if (_proj.z < -1 || _proj.z > 1) return;
        sx = (_proj.x * 0.5 + 0.5) * w;
        sy = (-_proj.y * 0.5 + 0.5) * h;
        const topClampY = 74 + hudSafeInsets.top;
        const botClampY = h - (hudSafeInsets.bottom > 0 ? 116 + hudSafeInsets.bottom : 108);
        if (sy < topClampY) {
          _proj.set(column.x, Math.max(2, column.height * 0.45), column.z).project(camera);
          if (_proj.z < -1 || _proj.z > 1) return;
          const midY = (-_proj.y * 0.5 + 0.5) * h;
          if (midY < topClampY - 40 || midY > h + 40) return;
          sx = (_proj.x * 0.5 + 0.5) * w;
          sy = Math.max(topClampY, Math.min(botClampY, midY));
        }
        if (sx < 56 || sx > w - 56 || sy > botClampY) return;
      } else {
        _proj.set(wx, wy, wz).project(camera);
        if (_proj.z < -1 || _proj.z > 1) return;
        sx = (_proj.x * 0.5 + 0.5) * w;
        sy = (-_proj.y * 0.5 + 0.5) * h;
        // C2-SK-2 + C7-SK-1: HUD-drawer-aware nameplate safe margins (clears Top Bar, Left Rail,
        // Top-Right Toolbar, AND any active bottom/side HUD drawers including on landmarks!).
        if (force) {
          if (sx < forceMinX || sx > forceMaxX || sy < forceMinY || sy > forceMaxY) return;
        } else {
          if (sx < labelMinX || sx > labelMaxX || sy < labelMinY || sy > labelMaxY) return;
          if (sx < 210 + hudSafeInsets.left && sy < 138 + hudSafeInsets.top) return;
          if (sx > Math.max(w * 0.55, w - 430) && sy < 130 + hudSafeInsets.top) return;
        }
      }

      // Screen-space decluttering for City view; score-bar labels resolve exact pill layout with vertical nudging in React!
      if (!force && !column) {
        for (const [px, py] of placedBoxes) {
          if (Math.abs(sx - px) < 76 && Math.abs(sy - py) < 26) return;
        }
      }
      placedBoxes.push([sx, sy]);
      out.push({
        id,
        kind,
        text,
        subtext,
        x: Math.round(sx),
        y: Math.round(sy),
        visible: true,
        colorCss,
        awake,
        selected,
        policyCount,
        wealth: column?.value,
        change: districtStudy.markers.get(id)?.change,
      });
    };

    // Priority 1: Selected Agent (always shown)
    if (state.selectedSeat) {
      const idx = graph.byId.get(state.selectedSeat);
      const a = frame.agents.find((ag) => ag.seat === state.selectedSeat);
      if (idx !== undefined && a) {
        const n = graph.nodes[idx]!;
        tryAdd(
          a.seat,
          "agent",
          n.x,
          6.8,
          n.z,
          a.displayName,
          a.specialization,
          getAgentColorIdentity(a.seat, a.index).baseHex,
          a.awake,
          true,
          a.policyCount,
          true,
        );
      }
    }

    // Priority 1b: Hovered Agent District in City view (replaces overview nameplate clutter with crisp on-hover discovery!)
    if (lastHoverHexId && lastHoverHexId !== "castle" && lastHoverHexId !== state.selectedSeat && state.view === "city") {
      const hIdx = graph.byId.get(lastHoverHexId);
      const ha = frame.agents.find((ag) => ag.seat === lastHoverHexId);
      if (hIdx !== undefined && ha) {
        const hn = graph.nodes[hIdx]!;
        tryAdd(
          ha.seat,
          "agent",
          hn.x,
          6.5,
          hn.z,
          ha.displayName,
          ha.specialization,
          getAgentColorIdentity(ha.seat, ha.index).baseHex,
          ha.awake,
          false,
          ha.policyCount,
          true,
        );
      }
    }

    // Priority 2: Central Eridu Citadel & River Harbor (anchored cleanly just above the static Roman Capitolium dome finial/lantern!)
    // Suppress the Citadel nameplate when the Score lens's Citadel total spire badge occupies the exact same anchor (J3-02).
    const castleNode = graph.nodes[0]!;
    if (!hasScoreColumns || !score.markers.has("castle")) {
      const castleLabelText = formatCitadelNameplate(frame, activeLevelOverride);
      const castleSubtext = `${frame.castle.monumentsBuilt.length} monuments`;
      const castleLabelY = Math.max(14.2, arch.getCastleCrownY() + 1.1);
      tryAdd(
        "castle",
        "castle",
        castleNode.x,
        castleLabelY,
        castleNode.z + 5.0,
        castleLabelText,
        castleSubtext,
        "#c47b3e",
        undefined,
        false,
        undefined,
        true,
      );
    }
    if (!hasScoreColumns) {
      const berthLabelPos = arch.getHarborBerthAnchor();
      const harborLabelY = Math.max(12.2, arch.getHarborCrownY() + 2.2);
      tryAdd(
        "harbor",
        "harbor",
        berthLabelPos.x,
        harborLabelY,
        berthLabelPos.z,
        "Harbor",
        `${frame.castle.openTraders} traders`,
        "#4f7396",
        undefined,
        false,
        undefined,
      );
    }

    // Priority 3: Agent Districts
    // Astra R1 / #114 Defect #2: Suppress ordinary agent district nameplates in resting City view until hovered or selected!
    // Always show all district labels in analysis lenses (policies/awake/signals/trade/score) and district-study comparisons.
    const comparing = districtStudy.markers.size > 0;
    const showAllDistrictLabels = comparing || hasScoreColumns || state.view !== "city";
    if (showAllDistrictLabels && (camera.position.y >= 54 || comparing || hasScoreColumns)) {
      const agentOrder = frame.agents.map((a, i) => {
        const n = graph!.nodes[i + 1]!;
        const dSq = (n.x - camera.position.x) ** 2 + (n.z - camera.position.z) ** 2;
        return { a, n, dSq };
      });
      const magnitude = (id: string) => Math.abs(districtStudy.markers.get(id)?.change ?? 0);
      agentOrder.sort((u, v) =>
        hasScoreColumns
          ? (score.markers.get(v.a.seat)?.value ?? -1) - (score.markers.get(u.a.seat)?.value ?? -1)
          : comparing
            ? magnitude(v.a.seat) - magnitude(u.a.seat)
            : u.dSq - v.dSq,
      );

      const maxLabels = hasScoreColumns ? frame.agentCount + 4 : frame.agentCount > 40 ? 28 : frame.agentCount + 2;
      for (const { a, n } of agentOrder) {
        if (out.length >= maxLabels) break;
        if (a.seat === state.selectedSeat) continue;
        const marker = districtStudy.markers.get(a.seat);
        if (comparing && !marker) continue;
        if (marker) {
          tryAdd(a.seat,"agent",n.x,marker.top+0.6,n.z,a.displayName,signed(marker.change),
            deltaColor(marker.change),a.awake,false,undefined);
          continue;
        }
        let sub = a.specialization;
        if (state.view === "policies") sub = `${a.policyCount} pol · ${a.firingsToday} fired`;
        else if (state.view === "awake") sub = a.awake ? `Awake · ${a.computeSpentToday}c` : "Asleep";
        else if (state.view === "signals") sub = `${a.signals.length} sig`;
        tryAdd(
          a.seat,
          "agent",
          n.x,
          6.2,
          n.z,
          a.displayName,
          sub,
          getAgentColorIdentity(a.seat, a.index).baseHex,
          a.awake,
          false,
          a.policyCount,
        );
      }
    }

    callbacks.onLabels(out);
    syncPinnedOverlayArcProjection();
  }

  // ---------------------------------------------------------------- Render Loop
  let rafId = 0;
  let lastTs = performance.now();
  let elapsedSec = 0;
  let animSec = 0;
  let quayTime = 0;
  let citizenTime = 0;
  /** Seconds of walker, quay and harbor motion that one whole recorded day spans while scrubbing within it. */
  const INTRADAY_ACTOR_SEC = 36;
  /** The fraction of the shown day, `0..1`, from the intraday clock. */
  let dayProgress = 0;
  /** Actor motion from an intraday scrub, applied once on the next step. */
  let pendingScrubActorDt = 0;
  let cadence = 1;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 0;
  let lastLabelEmit = 0;
  let lastTelemetryEmit = 0;
  let lastStageMorphEndTs = -1e9;
  let renderPaused = false;
  let ambientMotion = false;
  let ceremonyPaused = false;

  function setAmbientMotion(on: boolean) {
    // Pausing during the last thought must also suspend its independent clock.
    ceremonyPaused = !on && inferenceMode === "shutting";
    if (ambientMotion === on) return;
    ambientMotion = on;
    actorsDirty = true;
    markCurtainTargetsDirty();
    markFrameDirty();
  }

  let machineCartSpeedMult = 1.0;
  let machineAnimSpeedMult = 1.0;
  const terrainUserData = mats.meadowTerrainMat.userData as {
    uHorizonHazeCol?: { value: Color };
    uEraWarmth?: { value: number };
    uEraNight?: { value: number };
    uEraCopper?: { value: number };
    uEraOvercast?: { value: number };
  } | undefined;
  const terrainHorizonHazeUniform = terrainUserData?.uHorizonHazeCol;
  const setTerrainEraUniforms = (warmth: number, night: number, copper: number, overcast: number) => {
    if (terrainUserData?.uEraWarmth) terrainUserData.uEraWarmth.value = warmth;
    if (terrainUserData?.uEraNight) terrainUserData.uEraNight.value = night;
    riverfront.setNight(night);
    if (terrainUserData?.uEraCopper) terrainUserData.uEraCopper.value = copper;
    if (terrainUserData?.uEraOvercast) terrainUserData.uEraOvercast.value = overcast;
  };

  const _splitSize = new Vector2();
  const _daySunCol = new Color(0xfff1d6);
  const _midDuskSunCol = new Color(0xffa44c);   // Warm late-afternoon golden-amber sunset sun
  const _deepDuskSunCol = new Color(0xf6ab5c);  // Warm Kiln-Obsidian Ember Twilight: rich copper-amber sun rim
  const _twilightSunCol = new Color(0xa3978e);  // Stalled: muted volcanic ash-stone twilight
  const _decelSunCol = new Color(0xe8a05a);     // Decelerating: warm copper-ochre steady dusk
  const _dayFillCol = new Color(0x7aa4d6);
  const _midDuskFillCol = new Color(0xe88f56);  // Warm apricot-terracotta sunset shadow bounce
  const _deepDuskFillCol = new Color(0x9e6748); // Rich smoked umber-terracotta fill bounce (zero cold slate/navy!)
  const _decelFillCol = new Color(0xb87e5a);    // Warm bronze-copper shadow fill
  const _dayFogCol = new Color(0xedd9be);       // Warm golden-apricot Mediterranean atmospheric mist
  const _midDuskFogCol = new Color(0xb39a88);   // Dusty taupe sunset haze over the land
  const _deepDuskFogCol = new Color(0x34241c);  // Rich smoked umber-terracotta evening mist
  const _twilightFogCol = new Color(0x4e484a);
  const _decelFogCol = new Color(0xa89282);     // Dusty taupe haze over the land
  const _dayZenith = new Color(0x3b72b5);
  const _midDuskZenith = new Color(0x3a3248);   // Warm plum-slate evening twilight zenith
  const _deepDuskZenith = new Color(0x211819);  // Warm smoked obsidian-umber twilight sky
  const _twilightZenith = new Color(0x211e24);
  const _decelZenith = new Color(0x322b36);
  const _dayHorizon = new Color(0xf2d2ad);      // Warm golden-apricot mountain horizon mist
  const _midDuskHorizon = new Color(0xe0a878);  // Soft honey Mediterranean sunset horizon
  const _deepDuskHorizon = new Color(0x9c6a4e); // Soft amber-rose horizon band
  const _twilightHorizon = new Color(0x6e6562);
  const _decelHorizon = new Color(0xd69a68);
  const _daySunHalo = new Color(0xfff1d6);
  const _midDuskSunHalo = new Color(0xffc666);
  const _deepDuskSunHalo = new Color(0xf7b262);
  const _tmpCol = new Color();

  // Locate sky-dome ShaderMaterial & HemisphereLight cleanly once from scene children for zero-alloc Act II twilight transitions!
  let skyUniforms: {
    uZenithColor?: { value: Color };
    uHorizonColor?: { value: Color };
    uSunColor?: { value: Color };
  } | null = null;
  let sceneHemiLight: { color: Color; groundColor: Color; intensity: number } | null = null;
  for (const child of scene.children) {
    const mat = (child as { material?: { uniforms?: Record<string, { value: Color }> } }).material;
    if (mat?.uniforms?.uZenithColor && mat.uniforms.uHorizonColor) {
      skyUniforms = mat.uniforms;
    }
    if ((child as { isHemisphereLight?: boolean }).isHemisphereLight) {
      sceneHemiLight = child as unknown as { color: Color; groundColor: Color; intensity: number };
    }
  }
  const _dayHemiSky = new Color(0x9bc4f0);
  const _midDuskHemiSky = new Color(0xf6be84);   // Warm peach-gold sunset sky bounce
  const _deepDuskHemiSky = new Color(0x8a5c44);  // Warm smoked umber-terracotta dusk sky bounce
  const _twilightHemiSky = new Color(0x6b6362);
  const _decelHemiSky = new Color(0xe0ae7e);
  const _dayHemiGround = new Color(0x6b7c4a);
  const _midDuskHemiGround = new Color(0x7c462c); // Warm terracotta sunset ground bounce
  const _deepDuskHemiGround = new Color(0x362218); // Warm kiln-basalt earth bounce so glowing towers & furnace strips pop!
  const _decelHemiGround = new Color(0x684832);

  // OpenEridu declarative custom city theme state + clean restore baseline
  let activeCityTheme: OpenEriduTheme | null = null;
  const defaultWaterColorHex = mats.riverWaterMat.color.getHex();
  const parseSafeHexColor = (hex?: string): number | null => {
    if (typeof hex !== "string") return null;
    const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
    return m ? parseInt(m[1]!, 16) : null;
  };
  function applyMachineEraLighting() {
    if (state.view !== "city" && !state.splitCompare) return;
    if (!machineEraState.active) {
      const pal = atmospherePalette(atmospherePreset);
      lighting.sunLight.color.copy(_daySunCol);
      lighting.sunLight.intensity = pal.sunIntensity;
      lighting.fillLight.color.copy(_dayFillCol);
      lighting.fillLight.intensity = pal.fillIntensity;
      renderer.toneMappingExposure = pal.exposure;
      lighting.setBloomStrength(pal.bloom);
      if (scene.fog && "density" in scene.fog && typeof (scene.fog as { density?: number }).density === "number") {
        (scene.fog as { density: number }).density = pal.fogDensity;
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon);
        skyUniforms.uSunColor?.value.copy(_daySunHalo);
      }
      lighting.skyUniforms.uGroundColor.value.setHex(pal.skyGround);
      lighting.aerialFogColor?.copy(_dayFogCol);
      lighting.syncHorizonFogColor?.();
      if (sceneHemiLight) {
        sceneHemiLight.color.copy(_dayHemiSky);
        sceneHemiLight.groundColor.copy(_dayHemiGround);
        sceneHemiLight.intensity = pal.hemiIntensity;
      }
      machineCartSpeedMult = 1.0;
      machineAnimSpeedMult = 1.0;
      setTerrainEraUniforms(pal.terrainWarmth, pal.terrainNight, 0, 0);
      syncSunPositionForTarget();
      syncFogDistance();
      return;
    }
    const p = clamp(machineEraState.progress, 0, 1);
    const gainBoost = clamp((machineEraState.gainRatio - 0.8) * 0.35, 0, 0.55);
    const isStalled =
      machineEraState.regime === "stalled" ||
      machineEraState.regime === "reversal" ||
      machineEraState.regime === "incomplete" ||
      machineEraState.regime === "undefined";
    const isDecelerating = machineEraState.regime === "decelerating";
    if (isStalled) {
      // Round 36 (Opus P2): Immediate subdued overcast cool-twilight standstill atmosphere even at early p = 0.21 (Neon D163)!
      const blend = 0.76 + 0.24 * p;
      _tmpCol.copy(_daySunCol).lerp(_twilightSunCol, blend);
      lighting.sunLight.color.copy(_tmpCol);
      lighting.sunLight.intensity = 1.62 - 0.32 * p;
      lighting.fillLight.color.copy(_dayFillCol).lerp(_deepDuskFillCol, blend * 0.55);
      lighting.fillLight.intensity = 0.60 + 0.10 * p;
      renderer.toneMappingExposure = 0.86 - 0.04 * p;
      lighting.setBloomStrength(0.0);
      if (scene.fog && "density" in scene.fog && typeof (scene.fog as { density?: number }).density === "number") {
        (scene.fog as { density: number }).density = 0.00044 + 0.00010 * p;
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith).lerp(_twilightZenith, blend);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon).lerp(_twilightHorizon, blend);
        skyUniforms.uSunColor?.value.copy(_daySunHalo).lerp(_twilightSunCol, blend);
      }
      lighting.aerialFogColor?.copy(_dayFogCol).lerp(_twilightFogCol, blend);
      lighting.syncHorizonFogColor?.();
      if (sceneHemiLight) {
        sceneHemiLight.color.copy(_dayHemiSky).lerp(_twilightHemiSky, blend);
        sceneHemiLight.groundColor.copy(_dayHemiGround).lerp(_deepDuskHemiGround, blend * 0.72);
        sceneHemiLight.intensity = 0.66 + 0.12 * p;
      }
      setTerrainEraUniforms(0, 0, 0, blend);
      machineCartSpeedMult = 0.35;
      machineAnimSpeedMult = 0.40;
    } else if (isDecelerating) {
      // Opus P2-1: Decelerating has its OWN distinct warm copper-ochre steady dusk (distinct from BOTH stalled AND thriving!)
      const blend = 0.52 + 0.48 * p;
      lighting.sunLight.color.copy(_daySunCol).lerp(_decelSunCol, blend);
      lighting.sunLight.intensity = 2.72 - 0.48 * p;
      lighting.fillLight.color.copy(_dayFillCol).lerp(_decelFillCol, blend);
      lighting.fillLight.intensity = 0.56 + 0.14 * p;
      renderer.toneMappingExposure = 0.96 - 0.04 * p;
      lighting.setBloomStrength(0.025 + 0.025 * p);
      if (scene.fog && "density" in scene.fog && typeof (scene.fog as { density?: number }).density === "number") {
        (scene.fog as { density: number }).density = 0.00032 + 0.00008 * p;
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith).lerp(_decelZenith, blend);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon).lerp(_decelHorizon, blend);
        skyUniforms.uSunColor?.value.copy(_daySunHalo).lerp(_decelSunCol, blend);
      }
      lighting.aerialFogColor?.copy(_dayFogCol).lerp(_decelFogCol, blend);
      lighting.syncHorizonFogColor?.();
      if (sceneHemiLight) {
        sceneHemiLight.color.copy(_dayHemiSky).lerp(_decelHemiSky, blend);
        sceneHemiLight.groundColor.copy(_dayHemiGround).lerp(_decelHemiGround, blend);
        sceneHemiLight.intensity = 0.72 + 0.14 * p;
      }
      setTerrainEraUniforms(0, 0, blend, 0);
      machineCartSpeedMult = 0.85;
      machineAnimSpeedMult = 0.85;
    } else {
      // Cohesive 3-stage Act II Warm Kiln-Obsidian Ember Twilight:
      //   p = 0.0 -> 0.5 (D101 -> D250): Rich Golden-Hour Sunset over the compounding city
      //   p = 0.5 -> 1.0 (D250 -> D400): Warm Kiln-Obsidian Ember Twilight with glowing copper-amber rim & hearth warmth (ZERO cold navy wash!)
      const stage1 = clamp(p * 2.0, 0, 1);
      const stage2 = clamp((p - 0.5) * 2.0, 0, 1);
      const mult = Math.max(
        1,
        Number.isFinite(machineEraState.scoreMultiplier) ? (machineEraState.scoreMultiplier as number) : 1 + p * 36,
      );
      const multT = clamp(Math.log10(Math.max(1, mult)) / 2.2, 0, 1);
      const lerp3 = (out: Color, a: Color, b: Color, c: Color) => {
        if (p <= 0.5) out.copy(a).lerp(b, 0.30 + 0.70 * stage1);
        else out.copy(b).lerp(c, stage2);
      };
      lerp3(_tmpCol, _daySunCol, _midDuskSunCol, _deepDuskSunCol);
      lighting.sunLight.color.copy(_tmpCol);
      lighting.sunLight.intensity = p <= 0.5 ? 3.05 - 0.35 * stage1 : 2.70 - 1.05 * stage2;
      lerp3(lighting.fillLight.color, _dayFillCol, _midDuskFillCol, _deepDuskFillCol);
      lighting.fillLight.intensity = p <= 0.5 ? 0.48 + 0.14 * stage1 : 0.62 - 0.08 * stage2;
      renderer.toneMappingExposure = p <= 0.5 ? 1.02 - 0.02 * stage1 : 1.00 - 0.08 * stage2;
      // Restrained warm ember bloom so bronze crowns, furnace windows & terracotta conduits glow crisply without frost
      lighting.setBloomStrength(p <= 0.5 ? 0.03 + 0.02 * stage1 : 0.05 + 0.015 * stage2);
      if (scene.fog && "density" in scene.fog && typeof (scene.fog as { density?: number }).density === "number") {
        (scene.fog as { density: number }).density = p <= 0.5 ? 0.00028 : 0.00028 + 0.00024 * stage2;
      }
      if (skyUniforms) {
        if (skyUniforms.uZenithColor) lerp3(skyUniforms.uZenithColor.value, _dayZenith, _midDuskZenith, _deepDuskZenith);
        if (skyUniforms.uHorizonColor) lerp3(skyUniforms.uHorizonColor.value, _dayHorizon, _midDuskHorizon, _deepDuskHorizon);
        if (skyUniforms.uSunColor) lerp3(skyUniforms.uSunColor.value, _daySunHalo, _midDuskSunHalo, _deepDuskSunHalo);
      }
      if (lighting.aerialFogColor) lerp3(lighting.aerialFogColor, _dayFogCol, _midDuskFogCol, _deepDuskFogCol);
      lighting.syncHorizonFogColor?.();
      if (sceneHemiLight) {
        lerp3(sceneHemiLight.color, _dayHemiSky, _midDuskHemiSky, _deepDuskHemiSky);
        lerp3(sceneHemiLight.groundColor, _dayHemiGround, _midDuskHemiGround, _deepDuskHemiGround);
        sceneHemiLight.intensity = p <= 0.5 ? 0.64 + 0.20 * stage1 : 0.84 - 0.14 * stage2;
      }
      const warmthFactor = p <= 0.5 ? 0.38 + 0.54 * stage1 : 0.92 - 0.16 * stage2;
      const nightFactor = p <= 0.5 ? stage1*.19 : .19+stage2*.32;
      setTerrainEraUniforms(warmthFactor, nightFactor, 0, 0);
      // Kinetic escalation driven by live scoreMultiplier + progress + gainRatio!
      machineCartSpeedMult = clamp(1.18 + 0.45 * p + 0.55 * multT + gainBoost * 0.45, 1.15, 2.45);
      machineAnimSpeedMult = clamp(1.10 + 0.35 * p + 0.45 * multT + gainBoost * 0.30, 1.05, 2.05);
    }
    syncSunPositionForTarget();
    syncFogDistance();
  }

  /** Keep the Act II transition baseline in sync with the selected sky. */
  function applyAtmospherePaletteBase() {
    const pal = atmospherePalette(atmospherePreset);
    _daySunCol.setHex(pal.sunColor);
    _dayFillCol.setHex(pal.fillColor);
    _dayFogCol.setHex(pal.fogColor);
    _dayZenith.setHex(pal.zenith);
    _dayHorizon.setHex(pal.horizon);
    _daySunHalo.setHex(pal.sunHalo);
    _dayHemiSky.setHex(pal.hemiSky);
    _dayHemiGround.setHex(pal.hemiGround);

    mats.setAtmosphere?.(atmospherePreset);
    living.setAtmosphere(atmospherePreset);
    motion.setDuskBoost?.(machineEraState.active
      ? clamp(machineEraState.progress * 0.8, 0.25, 0.9)
      : pal.windowsLit);
  }

  function applyCityThemeOverride(theme: OpenEriduTheme | null | undefined) {
    // A city's water tint is independent of the selected sky and the survey plate theme.
    if (activeCityTheme?.waterHex === theme?.waterHex) return;
    activeCityTheme = theme ?? null;
    mats.riverWaterMat.color.setHex(parseSafeHexColor(theme?.waterHex) ?? defaultWaterColorHex);
    markFrameDirty();
  }

  function applyAtmospherePreset(preset: AtmospherePreset, durationMs?: number) {
    atmospherePreset = sceneSky(preset);
    const effDuration = clockMode === "fixed" ? 0 : durationMs;
    applyAtmospherePaletteBase();
    // Drive sky, sun, fill, hemi, water, clouds, LUT, Dawn 3D LUT strip, and PMREM env-map in one transition BEFORE syncing Act II / night uniforms so `selected` & `savedCity*` never lag behind.
    syncLivingCityView(effDuration);
    if (state.view === "city" || state.splitCompare) {
      if (machineEraState.active) {
        applyMachineEraLighting();
      } else {
        if (effDuration === 0) lighting.setInfoViewLighting("city");
        const pal = atmospherePalette(atmospherePreset);
        lighting.setBloomStrength(pal.bloom);
        setTerrainEraUniforms(pal.terrainWarmth, pal.terrainNight, 0, 0);
        syncSunPositionForTarget();
        syncFogDistance();
      }
    }
    lastSunElevKey = -1;
    shadowDirty = true;
    markCurtainTargetsDirty(true, false);
    markFrameDirty();
  }

  function applyRenderDistance(preset: RenderDistancePreset) {
    renderDistancePreset = preset === "near" || preset === "balanced" || preset === "ultra" ? preset : "far";
    renderDistMult = renderDistanceMultiplier(renderDistancePreset);
    arch.setRenderDistanceMultiplier(renderDistMult);
    living.setDrawDistanceMultiplier(renderDistMult);
    // Camera far plane (sky dome radius 3200 ALWAYS stays strictly inside!) + aerial-perspective haze + shadow frustum coverage.
    const skyline = arch.getSkylineBounds();
    const minTallFar = skyline.maxHeight > 18 ? 5600 : 4200;
    const nextFar = clamp(4800 * renderDistMult, minTallFar, 9600);
    if (Math.abs(camera.far - nextFar) > 1) {
      camera.far = nextFar;
      camera.updateProjectionMatrix();
    }
    fogDistScale = Math.pow(renderDistMult, -0.8);
    syncFogDistance();
    shadowCoverageScale = clamp(Math.sqrt(renderDistMult), 0.8, 1.6);
    lighting.setShadowCoverage(shadowCoverageScale);
    lastShadowDist = -1;
    cameraDirty = true;
    shadowDirty = true;
    aqueductVisDirty = true;
    markFrameDirty();
  }

  function setLivingCityEnabled(enabled: boolean) {
    livingCityOn = enabled;
    syncLivingCityView();
    markFrameDirty();
  }

  function setCinematicLens(enabled: boolean) {
    cinematicLensOn = enabled;
    syncLivingCityView();
    markFrameDirty();
  }

  function applyGraphics(next:Graphics){
    const resizeNeeded=graphics.resolution!==next.resolution;
    graphics=next;
    arch.setBuildingQuality(next.buildings);
    // §6.2 Shadow gate: update `uDisableShadows` & `sunLight.shadow.intensity` with ZERO shader recompiles!
    mats.setUserShadowsDisabled?.(next.shadows === "off");
    lighting.setGraphics(next);
    syncFogDistance();
    syncLivingCityView();
    cameraDirty=true;
    shadowDirty = next.shadows !== "off";
    markCurtainTargetsDirty(true, true);
    if(resizeNeeded)resize("applyGraphics", true);
    markFrameDirty();
  }

  function getRenderSettings(): ObservatoryRenderSettings {
    return {
      graphics:{...graphics},
      pixelRatio:renderer.getPixelRatio(),
      shadowSize: graphics.shadows === "off" ? 0 : lighting.sunLight.shadow.mapSize.x,
      renderDistance: renderDistancePreset,
      renderDistanceMultiplier: renderDistMult,
      atmospherePreset,
      cinematicLens: cinematicLensOn,
      livingCity: livingCityOn,
      cameraFar: camera.far,
      fogDensity: (scene.fog as { density?: number } | null)?.density ?? 0,
    };
  }

  lighting.setGraphics(graphics);
  arch.setBuildingQuality(graphics.buildings);
  resize();
  applyAtmospherePaletteBase();
  applyRenderDistance(renderDistancePreset);
  syncLivingCityView();

  function setMachineEraVisual(visual: MachineEraVisualState) {
    if (visual.active) cancelDawnMatchCut();
    const wasActive = machineEraState.active;
    machineEraState = {
      active: Boolean(visual.active),
      progress: clamp(Number.isFinite(visual.progress) ? visual.progress : 0, 0, 1),
      regime: visual.regime ?? "none",
      gainRatio: Number.isFinite(visual.gainRatio) ? visual.gainRatio : 1,
      scoreMultiplier: Number.isFinite(visual.scoreMultiplier) ? visual.scoreMultiplier : undefined,
      peakScoreMultiplier: Number.isFinite(visual.peakScoreMultiplier) ? visual.peakScoreMultiplier : undefined,
    };
    riverfront.setMachine(machineEraState);
    arch.setMachineEraVisual(machineEraState);
    motion.setMachineEraVisual(machineEraState);
    living.setMachineEraVisual(machineEraState, arch.getAct2StackAnchors());
    harborShips.setMachineEraVisual(machineEraState);
    mats.setMachineEraAtmosphere?.(machineEraState.active, machineEraState.progress);
    applyMachineEraLighting();
    syncLivingCityView();
    syncDirectorRigVisibility();
    if (frame && (showsColumns(state) || (state.layers ?? defaults).citadel) && (state.view === "score" || state.view === "custom")) {
      score.update(frame, state, arch.scoreSites(), scoreUpdateOptions());
      // On a direct Explore link the phase can arrive after the initial Day 100 frame.
      if (wasActive !== machineEraState.active && state.view === "score" && !state.splitCompare &&
          initialPose?.length !== 6 && shellElForAtmosphere?.dataset.screen === "explore") {
        frameColumns();
      }
      overlaysDirty = true;
    }
    // Cleanly clear any stale hover/selection ring when entering Act II so no district outline lingers!
    if (machineEraState.active && !wasActive) {
      motion.setHoveredHex(null, null);
      if (!state.selectedSeat) motion.updateOverlay(state);
      if (!state.selectedBuilding) arch.setSelectedBuilding(null);
    }
    markFrameDirty();
    if (renderPaused && graph && frame) {
      renderFrame();
      callbacks.onTelemetry?.(currentTelemetry());
    }
  }

  function setPausedRender(paused: boolean) {
    renderPaused = paused;
    if (paused) {
      lastHoverHexId = null;
      lastHoverBldgId = null;
      motion.setHoveredHex(null, null);
      clearPinnedOverlayArc();
    } else {
      markFrameDirty();
    }
  }

  function canBakeShadowNowAt(nowBake: number): boolean {
    return (
      clockMode === "fixed" ||
      renderTier === "cinema_4k" ||
      lastShadowBakeTs === 0 ||
      nowBake - lastShadowBakeTs >= 250
    );
  }

  function renderFrame() {
    for (const actor of actors) actor.sync(state.playing || ambientMotion || actorsDirty || !!journey);
    actorsDirty=false;
    camera.updateMatrixWorld();
    const city = !state.splitCompare && state.view==="city" && !galleryMode;
    if(graphics.shadows==='off')shadowDirty=false;
    const nowBake = performance.now();
    const canBakeShadowNow = !shadowDefer.isAwaitingFirstBake && canBakeShadowNowAt(nowBake);
    const willBakeShadow =
      !followupWorld &&
      !shadowDefer.isAwaitingFirstBake &&
      graphics.shadows !== "off" &&
      lighting.sunLight.castShadow &&
      (renderer.shadowMap.needsUpdate || (shadowDirty && canBakeShadowNow));
    const analysis=!state.splitCompare && (state.view==="score" || state.view==="custom");
    arch.prepareParcels(camera,city||analysis,willBakeShadow,analysis?score.markers:undefined);
    // §1.1 Continuity contract: river, bridges, and quays remain visible in EVERY lens (including Signals, Trade, Awake).
    // For the one beat before its follow-up, the old waterfront would stand on the new coast.
    riverfront.group.visible = !galleryMode && !!frame && !frame.isSynthetic && !followupWorld;
    paint(camera, (city||analysis) && !willBakeShadow, drawScene, state.renderDistance==="ultra");
    if(followupWorld) {
      const run = followupWorld;
      followupWorld = null;
      run();
      markFrameDirty();
    }
    if(followupSun) {
      // The first presented frame already has the new measurements and
      // parcels. Re-light them on the next beat to avoid two upload peaks.
      followupSun=false;
      if(!willBakeShadow && graphics.shadows!=="off"){
        syncSunPositionForTarget();
        shadowDirty=true;
      }
    }
    if (pendingPresentation && frame) {
      pendingPresentation = false;
      const presentedTs = performance.now();
      (window as unknown as { __ERIDU_LAST_PRESENTED__?: { day: number; ts: number } }).__ERIDU_LAST_PRESENTED__ = {
        day: frame.day,
        ts: presentedTs,
      };
      try { performance.mark?.(`eridu:dayPresented:${frame.day}`); } catch { /* ignore */ }
      markBootPhase("dayPresented");
      callbacks.onPresented?.(frame);
    }
    if (!firstFramePresentedMarked && frame && renderCount > 0) {
      const nowPresent = performance.now();
      if (firstRenderWallTs === null) firstRenderWallTs = nowPresent;
      // Cold Dawn E7: Emit firstFramePresented immediately once the first real city frame draws on interactive boot
      // (eliminating the 300-987ms hold while async high-tier bundles finish upgrading in the background;
      // cinema_4k/fixed still waits strictly for `!highTiersLoading` in `isFrameReady()`!).
      const highTiersLoading = Boolean((arch as { isHighTiersLoading?: () => boolean }).isHighTiersLoading?.());
      const waitForHighTiers = clockMode === "fixed" || renderTier === "cinema_4k";
      if (!waitForHighTiers || !highTiersLoading) {
        firstFramePresentedMarked = true;
        markBootPhase("firstFramePresented");
        markBootPhase("interactiveReady");
        startQaFlashSamplerIfNeeded();
        firstFramePresentedMs = Math.round((nowPresent - bootT0) * 100) / 100;
        const poolStats = arch.getMaterializedPoolStats?.();
        firstFrameMaterializedBundles =
          getMaterializedAssetCount(assets) + (poolStats?.materializedHighTiers ?? 0);
        // Sprint 6 Round 2 (P6): Warm diagram target behind the opaque veil peak hold (2 rAFs after first draw,
        // right after shadowDefer) so zero OutputPass compile spikes occur after reveal, and defer texture upgrade
        // + sliced idle prewarm strictly to `>= 1.2s` after `onArrivalComplete`!
        scheduleDiagramPrewarmBehindVeil();
        maybeSchedulePostRevealPrecompile();
        if (host.site) hydrateSiteTextures();
      } else {
        markFrameDirty();
      }
    }
  }

  function readLiveProgramCount(): number {
    const progs = (renderer.info as unknown as { programs?: unknown[] }).programs;
    return Array.isArray(progs) ? progs.length : 0;
  }

  function drawScene() {
    frameDirty = false;
    renderCount++;
    const isFirstDraw = !firstDrawMarked && frame !== null;
    let firstDrawProgsBefore = 0;
    let firstDrawTexBefore = 0;
    let firstDrawGeoBefore = 0;
    if (isFirstDraw) {
      firstDrawMarked = true;
      firstDrawProgsBefore = readLiveProgramCount();
      firstDrawTexBefore = renderer.info.memory?.textures ?? 0;
      firstDrawGeoBefore = renderer.info.memory?.geometries ?? 0;
      markBootPhase("firstDrawStart");
    }
    (window as unknown as { __ERIDU_RENDER_COUNT?: number }).__ERIDU_RENDER_COUNT = renderCount;
    if (shadowDefer.isAwaitingFirstBake || followupWorld) {
      renderer.shadowMap.needsUpdate = false;
    } else if (shadowDirty && graphics.shadows !== "off" && lighting.sunLight.castShadow) {
      const nowBake = performance.now();
      const canBakeNow = canBakeShadowNowAt(nowBake);
      if (canBakeNow) {
        renderer.shadowMap.needsUpdate = true;
        shadowDirty = false;
        shadowBakeCount++;
        shadowBakedThisTick = true;
        lastShadowBakeTs = nowBake;
      } else if (scrubShadowTimer === null) {
        scrubShadowTimer = setTimeout(() => {
          scrubShadowTimer = null;
          if (disposed) return;
          shadowDirty = true;
          markFrameDirty();
        }, 90);
      }
    }
    if (state.splitCompare) {
      // Sprint 5 (§2.2 + §2.3 Curtain Step A & B):
      // Two offscreen sRGB targets (`curtainCity`, `curtainLens`) rendered with complete single-view state ONLY when stale,
      // then composited via one full-screen wipe quad at exact `uSplitX = splitPx / cachedCssW` (zero inset, shared full-frame camera).
      const rightView: InfoView = state.view === "city" ? "policies" : state.view;
      const splitPx = getCurtainSplitPx();
      const splitUv = cachedCssW > 0 ? clamp(splitPx / cachedCssW, 0, 1) : 0.5;
      const skipLeft = splitPx <= 0;
      const skipRight = splitPx >= cachedCssW;

      camera.clearViewOffset();
      const ce = camera.matrixWorld.elements;
      const pe = camera.projectionMatrix.elements;
      const camMoved =
        !lastCurtainCamValid ||
        Math.abs(ce[0]! - lastCurtainCe0) > 1e-4 ||
        Math.abs(ce[4]! - lastCurtainCe4) > 1e-4 ||
        Math.abs(ce[8]! - lastCurtainCe8) > 1e-4 ||
        Math.abs(ce[12]! - lastCurtainCe12) > 1e-3 ||
        Math.abs(ce[13]! - lastCurtainCe13) > 1e-3 ||
        Math.abs(ce[14]! - lastCurtainCe14) > 1e-3 ||
        Math.abs(pe[0]! - lastCurtainPe0) > 1e-4 ||
        Math.abs(pe[5]! - lastCurtainPe5) > 1e-4;
      const stateHash = `${frame?.sourceId ?? ""}|${frame?.day ?? -1}|${rightView}|${activePlateTheme}|${atmospherePreset}|${state.selectedSeat ?? ""}|${state.selectedPolicyId ?? ""}|${state.tradeGood ?? ""}|${state.signalFilter ?? ""}|${state.policyMetric ?? ""}|${state.stageFlows?.mask ?? 0}|${graphics.resolution}|${graphics.shadows}|${cachedCssW}x${cachedCssH}`;
      if (camMoved || stateHash !== lastCurtainStateHash) {
        lastCurtainCamValid = true;
        lastCurtainCe0 = ce[0]!;
        lastCurtainCe4 = ce[4]!;
        lastCurtainCe8 = ce[8]!;
        lastCurtainCe12 = ce[12]!;
        lastCurtainCe13 = ce[13]!;
        lastCurtainCe14 = ce[14]!;
        lastCurtainPe0 = pe[0]!;
        lastCurtainPe5 = pe[5]!;
        lastCurtainStateHash = stateHash;
        curtainCityDirty = true;
        curtainLensDirty = true;
      }
      if (stageController.transition.isTransitioning || lighting.isAtmosphereTransitioning() || shadowDirty || clockMode === "fixed") {
        curtainCityDirty = true;
        curtainLensDirty = true;
      } else if ((!host.site || state.playing) && (state.playing || ambientMotion || journey !== null || arch.getRisingLotCount() > 0)) {
        if (!curtainCityDirty && !curtainLensDirty) {
          if (curtainAlternator === 0) curtainCityDirty = true;
          else curtainLensDirty = true;
          curtainAlternator = 1 - curtainAlternator;
        }
      }

      const needRenderLeft = !skipLeft && curtainCityDirty;
      const needRenderRight = !skipRight && curtainLensDirty;
      let leftCalls = 0;
      let leftTris = 0;
      let rightCalls = 0;
      let rightTris = 0;

      if (needRenderLeft || needRenderRight) {
        renderer.autoClear = true;
        const prevLutActive = lighting.isLutEnabled();
        const prevCinematicLens = lighting.isCinematicLensEnabled();
        stageController.capturePassState(curtainStageSnap);
        try {
          if (needRenderLeft) {
            // Left half: complete single-view City state through full Filmic LUT + ACES + sRGB pipeline
            stageController.applyCurtainLeftCityPass();
            for (const actor of actors) actor.sync(true);
            applyShadowSuppression(false);
            motion.setAnalysisTrafficHidden(false);
            mats.setSplitViewUniforms?.(0.0, 0.0, 0.0);
            lighting.setInfoViewLighting("city");
            applyMachineEraLighting();
            lighting.setSkyboxActive(!machineEraState.active && !galleryMode);
            lighting.setAtmosphereLut(atmospherePreset, true, machineEraState.active ? 0.65 : 1.0);
            lighting.setCinematicLens(cinematicLensOn);
            syncFogDistance();
            mats.setCloudShadows?.(cityCloudStrength());
            living.setSplitHalfVisible(true);
            living.group.visible = livingCityOn && !galleryMode;
            if (score.isInitialized) score.group.visible = false;
            riverfront.guilds.visible = true;
            activity(false);
            harborShips.setVisible(!galleryMode);
            arch.setSplitOverlayHalf?.("city");
            motion.setOverlayVisible(false);
            renderer.info.reset();
            lighting.renderToCurtainTarget?.("city");
            leftCalls = renderer.info.render.calls;
            leftTris = renderer.info.render.triangles;
            curtainCityDirty = false;
          }

          if (needRenderRight) {
            // Right half: complete single-view Survey Plate Lens through diagram + OutputPass pipeline
            renderer.shadowMap.needsUpdate = false;
            applyShadowSuppression(false);
            motion.setAnalysisTrafficHidden(hideCurtainTraffic(rightView));
            mats.setSplitViewUniforms?.(0.0, rightView === "trade" ? 1.0 : 0.0, 0.0);
            lighting.setSkyboxActive(false);
            mats.setCloudShadows?.(0);
            living.setSplitHalfVisible(false);
            living.group.visible = false;
            activity(true);
            harborShips.setVisible(false);
            const mix = rightView === "custom" ? state.layers ?? defaults : null;
            arch.setSplitOverlayHalf?.(
              rightView === "agents" || rightView === "signals"
                ? "city"
                : rightView === "policies"
                  ? "policies"
                  : mix?.sleep
                    ? "awake"
                    : mix?.policies
                      ? "policies"
                      : mix || rightView === "score"
                        ? "city"
                        : rightView,
            );
            stageController.applyCurtainRightPass(rightView);
            syncFogDistance();
            for (const actor of actors) actor.sync(true);
            motion.setOverlayVisible(landingSky === null && shellElForAtmosphere?.dataset.screen !== "home");
            renderer.info.reset();
            drawLens(() => lighting.renderToCurtainTarget?.("lens"));
            rightCalls = renderer.info.render.calls;
            rightTris = renderer.info.render.triangles;
            curtainLensDirty = false;
          }
        } finally {
          stageController.restorePassState(curtainStageSnap);
          // Keep the city half animated and pickable between lens passes.
          motion.setAnalysisTrafficHidden(false);
          lighting.setAtmosphereLut(atmospherePreset, prevLutActive, machineEraState.active ? 0.65 : 1.0);
          lighting.setCinematicLens(prevCinematicLens);
          for (const actor of actors) actor.sync(true);
          harborShips.setVisible(!galleryMode);
          applyShadowSuppression(false);
          applyCameraRailOffset();
          renderer.setScissorTest(false);
        }
      }

      renderer.info.reset();
      lighting.compositeCurtain?.(splitUv);
      const postCalls = renderer.info.render.calls;
      const postTris = renderer.info.render.triangles;
      lastSceneDrawCalls = leftCalls + rightCalls + postCalls;
      lastSceneTriangles = leftTris + rightTris + postTris;
    } else {
      setPostSplitX(1.0);
      applyShadowSuppression(false);
      const hideStageTraffic =
        (state.view === "agents" || state.view === "policies") &&
        stageController.transition.tracks.hideDecor &&
        !stageController.isTradeFlowActive();
      motion.setAnalysisTrafficHidden(
        hideStageTraffic ||
          ((state.view === "signals" || state.view === "policies") && !(state.showTrafficInAnalysis ?? false)),
      );
      motion.setOverlayVisible(landingSky === null && shellElForAtmosphere?.dataset.screen !== "home");
      syncFogDistance();
      // Accumulate real draw calls & triangles across ALL EffectComposer passes (RenderPass + Bloom + OutputPass) instead of only the final quad (Opus P2!)
      const prevAutoReset = renderer.info.autoReset;
      renderer.info.autoReset = false;
      renderer.info.reset();
      drawLens(()=>lighting.render());
      const frameCalls = renderer.info.render.calls;
      const frameTris = renderer.info.render.triangles;
      renderer.info.autoReset = prevAutoReset;
      if (frameCalls > 0) {
        lastSceneDrawCalls = frameCalls;
        lastSceneTriangles = frameTris;
      }
    }
    if (isFirstDraw) {
      markBootPhase("firstDrawEnd");
      const progs = (renderer.info as unknown as { programs?: Array<{ cacheKey?: string; name?: string }> }).programs;
      const progsAfter = Array.isArray(progs) ? progs.length : 0;
      recordFirstDrawResourceCounts({
        programsBefore: firstDrawProgsBefore,
        programsAfter: progsAfter,
        texturesBefore: firstDrawTexBefore,
        texturesAfter: renderer.info.memory?.textures ?? 0,
        geometriesBefore: firstDrawGeoBefore,
        geometriesAfter: renderer.info.memory?.geometries ?? 0,
      });
      recordFirstFramePrograms(progsAfter);
      recordProgramBreakdown(progs, true);
      if (shadowDefer.isAwaitingFirstBake) {
        shadowDefer.scheduleAfterFirstDraw(() => {
          if (disposed) return;
          withBackgroundTask("shadowDeferBake", () => {
            mats.stageUniforms.uShadowFade.value = shadowDefer.fade01;
            lighting.setShadowFade(shadowDefer.fade01);
            shadowDirty = true;
            markFrameDirty();
          });
        });
      }
    }
  }

  function liveAqueductVisibility() {
    if (!aqueductVisDirty && cachedAqueductVis) return cachedAqueductVis;
    const vw = canvas.clientWidth || window.innerWidth || 1440;
    const vh = canvas.clientHeight || window.innerHeight || 900;
    cachedAqueductVis = arch.getAqueductVisibility(camera, vw, vh);
    aqueductVisDirty = false;
    return cachedAqueductVis;
  }

  function currentTelemetry(): ObservatoryTelemetry {
    const lod = arch.getLodStats();
    const ov = motion.getOverlayCounts();
    return {
      fps: Math.round(currentFps),
      drawCalls: lastSceneDrawCalls,
      triangles: lastSceneTriangles,
      instances: arch.getInstanceCount() + motion.getInstanceCount(),
      structuralInstances: arch.getInstanceCount(),
      cameraAltitude: Math.round(camera.position.y * 10) / 10,
      detectedZoom: detectZoomTier(camera.position.y),
      agentCount: frame?.agentCount ?? 0,
      activeCarts: motion.getActiveCartCount(),
      giftRiderCount: motion.getActiveGiftRidersCount(),
      activeGiftRiders: motion.getActiveGiftRidersCount(),
      activeWalkers: motion.getActiveWalkersCount(),
      overlaySegments: ov.segments,
      overlayArrows: ov.arrows,
      signalsEdgesTotal: ov.signalsEdgesTotal,
      signalsEdgesDrawn: ov.signalsEdgesDrawn,
      lensStats: stageController.getLensStats(),
      scoreScale: score.getScale(),
      atlasesLoaded: mats.atlasesLoaded,
      aqueductVisibility: liveAqueductVisibility(),
      ...(lod as unknown as Record<string, unknown>),
    } as ObservatoryTelemetry;
  }

  function stepWorld(dt: number, forceAnimate: boolean) {
    elapsedSec += dt;
    // A shipment can take longer to traverse a city than the day stays
    // on screen. Animate the existing fleet locally with the observer day
    // pinned. The ledger, event time and agent state never advance here.
    if (journey && journey.ship !== null) {
      const boat = harborShips.observe(journey.ship);
      if (!boat || keys.size || Math.hypot(boat.x - desiredTarget.x, boat.z - desiredTarget.z) > 20) stopJourney();
      else {
        journey.elapsed += dt;
        desiredTarget.set(boat.x, 1, boat.z);
        const nearBridge = graph?.bridges.some((b) => Math.abs(b.z - boat.z) < 8);
        desiredPitch = nearBridge ? 1.06 : 0.63;
        if (journey.lastPercent < 0 || Math.floor(journey.elapsed * 3) > Math.floor((journey.elapsed - dt) * 3)) {
          callbacks.onVessel?.(boat);
          journey.lastPercent = 0;
          journey.report(0, boat.state === "docked trading");
        }
      }
    } else if (journey) {
      const at = motion.journeyTarget(journey.id);
      if (!at || keys.size || (journey.moving && at.queued)) stopJourney(!keys.size);
      else {
        journey.elapsed += dt;
        journey.moving ||= !at.queued;
        frameShipment(at);
        const pct = Math.floor(at.progress * 100);
        if (journey.lastPercent !== (at.queued ? -2 : pct)) {
          journey.lastPercent = at.queued ? -2 : pct;
          journey.report(pct, at.queued);
        }
      }
    } else if (followCaravanActive && !keys.size && dragMode === "none") {
      const activeCarts = motion.getActiveCarts();
      let tracked = followCaravanId
        ? activeCarts.find((c) => c.id === followCaravanId && c.kind === "cart") ?? null
        : null;
      if (!tracked) {
        const nextBest = pickBestActiveCaravan();
        if (nextBest) {
          followCaravanId = nextBest.id;
          tracked = activeCarts.find((c) => c.id === nextBest.id) ?? null;
        }
      }
      if (tracked) {
        desiredTarget.set(tracked.worldX, 1.4, tracked.worldZ);
        desiredDist = 23;
        desiredPitch = 0.27;
        if (!prefersReducedMotion()) {
          desiredYaw += 0.042 * dt;
        }
        markFrameDirty();
      }
    } else if (autoCameraEnabled && !autoCameraFeedDriven && !activeShot && !keys.size && dragMode === "none" && state.view === "city") {
      const nowMs = performance.now();
      if (autoCameraNextShotAtMs === 0 || nowMs >= autoCameraNextShotAtMs) {
        stepDocumentaryCamera();
      }
    }
    if (keys.size > 0) {
      const glideSpeed = Math.max(22, dist * 0.9) * dt;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      if (keys.has("w") || keys.has("arrowup")) {
        desiredTarget.x += fwdX * glideSpeed;
        desiredTarget.z += fwdZ * glideSpeed;
      }
      if (keys.has("s") || keys.has("arrowdown")) {
        desiredTarget.x -= fwdX * glideSpeed;
        desiredTarget.z -= fwdZ * glideSpeed;
      }
      if (keys.has("d") || keys.has("arrowright")) {
        desiredTarget.x += rightX * glideSpeed;
        desiredTarget.z += rightZ * glideSpeed;
      }
      if (keys.has("a") || keys.has("arrowleft")) {
        desiredTarget.x -= rightX * glideSpeed;
        desiredTarget.z -= rightZ * glideSpeed;
      }
      if (keys.has("q")) desiredYaw -= 1.35 * dt;
      if (keys.has("e")) desiredYaw += 1.35 * dt;
      clampTarget();
    }

    let cameraMoving = stepDawnMatchCut();
    if (dawnCut || cameraMoving) {
      // Hold the exact dawn ray until the compositor signals the veil has gone.
      cameraMoving ||= cameraDirty;
    } else if (activeShot) {
      if (dt === 0) {
        syncCameraFromSpherical();
        cameraMoving = true;
      } else {
        activeShot.elapsedMs += dt * 1000;
        const u = clamp(activeShot.elapsedMs / Math.max(1, activeShot.durationMs), 0, 1);
        const s = u * u * u * (u * (u * 6 - 15) + 10);
        target.lerpVectors(activeShot.startTarget, activeShot.endTarget, s);
        dist = activeShot.startDist + (activeShot.endDist - activeShot.startDist) * s;
        yaw = activeShot.startYaw + (activeShot.endYaw - activeShot.startYaw) * s;
        pitch = clamp(activeShot.startPitch + (activeShot.endPitch - activeShot.startPitch) * s, MIN_PITCH, MAX_PITCH);
        desiredTarget.copy(target);
        desiredDist = dist;
        desiredYaw = yaw;
        desiredPitch = pitch;
        momentum.fill(0);
        cameraMoving = true;
        if (u >= 1) {
          const done = activeShot.resolve;
          shotOrbitRadPerSec = activeShot.orbitRadPerSec;
          activeShot = null;
          shadowDirty = true;
          done();
        }
        syncCameraFromSpherical();
      }
    } else {
      if (shotOrbitRadPerSec !== 0 && dragMode === "none" && keys.size === 0 && !journey) {
        const dYaw = shotOrbitRadPerSec * dt;
        desiredYaw += dYaw;
        yaw = desiredYaw;
        momentum[3] = 0;
        cameraMoving = true;
        if (autoCameraEnabled && autoCameraFeedDriven) {
          autoCameraOrbitAccumRad += Math.abs(dYaw);
          if (autoCameraOrbitAccumRad >= Math.PI * 2) {
            autoCameraOrbitAccumRad = 0;
            callbacks.onAutoCameraOrbitComplete?.();
          }
        }
      }
      const targetErrSq = target.distanceToSquared(desiredTarget);
      const yawErr = Math.abs(desiredYaw - yaw);
      const pitchErr = Math.abs(desiredPitch - pitch);
      const distErr = Math.abs(desiredDist - dist);
      cameraMoving =
        cameraMoving ||
        cameraDirty ||
        keys.size > 0 ||
        targetErrSq > 1e-6 ||
        yawErr > 1e-4 ||
        pitchErr > 1e-4 ||
        distErr > 1e-3;
      if (cameraMoving) {
        const k = journey ? 2.4 + Math.min(1, journey.elapsed / 1.35) * 8 : returning ? 4.6 : 11.5;
        const smooth = 1 - Math.exp(-k * dt);
        if (returning && distErr < 0.01 && targetErrSq < 0.001) returning = false;
        if (dt === 0) {
          target.copy(desiredTarget);
          yaw = desiredYaw;
          pitch = desiredPitch;
          dist = desiredDist;
        } else if (journey || returning) {
          momentum.fill(0);
          target.lerp(desiredTarget, smooth);
          yaw += (desiredYaw - yaw) * smooth;
          pitch += (desiredPitch - pitch) * smooth;
          dist += (desiredDist - dist) * smooth;
        } else {
          const rate = dragMode === "none" ? 20 : 34;
          target.set(
            coast(0, target.x, desiredTarget.x, dt, rate),
            coast(1, target.y, desiredTarget.y, dt, rate),
            coast(2, target.z, desiredTarget.z, dt, rate),
          );
          yaw = coast(3, yaw, desiredYaw, dt, rate);
          pitch = clamp(coast(4, pitch, desiredPitch, dt, rate), MIN_PITCH, MAX_PITCH);
          dist = clamp(coast(5, dist, desiredDist, dt, 20), MIN_DIST, MAX_DIST);
          if (targetErrSq < 1e-5 && yawErr < 0.0002 && pitchErr < 0.0002 && distErr < 0.002) momentum.fill(0);
        }
        syncCameraFromSpherical();
      }
    }

    const lensPitchMoving = stepLensPitchTween(dt);
    const atmoFading = lighting.isAtmosphereTransitioning();
    const hasActiveRise = arch.getRisingLotCount() > 0;
    const ceremonyKeepRolling = (!ceremonyPaused || forceAnimate || state.playing) && updateInferenceCeremony(dt);
    const flourishPaused = episodeFlourish && episodeFlourish === activeFlourish && !ambientMotion && !forceAnimate;
    const flourishBusy = !flourishPaused && updateFlourish(dt);
    const completionBusy = updateCompletionPulses(dt);
    if (score.animate(dt)) {
      frameDirty = true;
      overlaysDirty = true;
    }
    // Cold Dawn #4: advance smooth shadow fade-in after idle+1 shadow bake
    const shadowFading = shadowDefer.stepFade(dt * 1000);
    if (shadowFading) {
      mats.stageUniforms.uShadowFade.value = shadowDefer.fade01;
      lighting.setShadowFade(shadowDefer.fade01);
    }
    // Survey plate 420ms cubic ease-in-out tween + Canvas2D ink overlay + DOM medallions (runs even when paused)
    const stageBusy = stageController.update({
      dtMs: dt * 1000,
      elapsedSec,
      camera,
      cameraDistance: dist,
      cameraAltitude: camera.position.y,
      focusX: target.x,
      focusZ: target.z,
      viewportWidthPx: cachedCssW,
      viewportHeightPx: cachedCssH,
      fixedClock: clockMode === "fixed",
      machineEraActive: machineEraState.active,
    });
    if (wasStageBusy && !stageBusy) {
      // §2.5: flush actor matrices cleanly on transition settle even when simulation is paused!
      actorsDirty = true;
      frameDirty = true;
    }
    wasStageBusy = stageBusy;
    const worldAnimating = forceAnimate || state.playing || ambientMotion || ceremonyKeepRolling;
    const machineAmbience = ambientMotion && !forceAnimate && !state.playing && inferenceMode === "machine";
    const trafficAnimating = worldAnimating && !machineAmbience;
    const directorFxActive = directorStageFx.isActive();
    const shouldRender =
      worldAnimating ||
      directorFxActive ||
      journey !== null ||
      cameraMoving ||
      lensPitchMoving ||
      atmoFading ||
      frameDirty ||
      shadowDirty ||
      shadowFading ||
      stageBusy ||
      hasActiveRise ||
      flourishBusy ||
      completionBusy;

    if (shouldRender) {
      if (worldAnimating) {
        animSec += dt * (machineAmbience ? 0.45 : machineAnimSpeedMult);
        if (episodeCues?.publicWorks?.length) pulseEpisodeRings(animSec);
        if (directorFxActive) directorStageFx.animate(animSec);
        mats.updateMaterials(animSec);
        arch.animate(animSec);
        if (arch.consumeShadowRefresh()) shadowDirty = true;
        living.animate(animSec);
        lighting.updateSkyDrift(animSec);
      } else if (hasActiveRise || directorFxActive) {
        animSec += dt;
        if (directorFxActive) directorStageFx.animate(animSec);
        if (hasActiveRise) {
          arch.animate(animSec);
          if (arch.consumeShadowRefresh()) shadowDirty = true;
        }
      }
      const targetCadence = actorCadence(state.speed);
      cadence = dt > 0 ? cadence + (targetCadence - cadence) * (1 - Math.exp(-dt * 9)) : targetCadence;
      const actorDt = dt * cadence * machineAnimSpeedMult;
      if (trafficAnimating || journey) quayTime += actorDt;
      if (trafficAnimating) citizenTime += actorDt;
      // An intraday scrub moves the actors once by the scrubbed distance, even while the days are paused.
      const scrubDt = trafficAnimating ? 0 : pendingScrubActorDt;
      pendingScrubActorDt = 0;
      const scrubbed = scrubDt !== 0;
      if (actorsDirty || trafficAnimating || journey || scrubbed) {
        if (livingCityOn && !galleryMode && !frame?.isSynthetic) riverfront.animate(quayTime);
        // Boats only sail forward, so a backward scrub leaves them where they are.
        const shipDt = scrubbed ? Math.max(0, scrubDt) : actorDt;
        harborShips.animate(quayTime, shipDt, !trafficAnimating && shipDt <= 0 && journey?.ship == null, mats.uniforms.uTime.value);
        agentChars.animate(citizenTime, scrubbed ? Math.abs(scrubDt) : actorDt, !trafficAnimating && !scrubbed);
      }
      if (state.view === "city" && spatialAmbient.hasUserGesture() && !spatialAmbient.isMuted()) {
        const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (nowMs - lastAmbientScanMs >= 2500) {
          lastAmbientScanMs = nowMs;
          _ambientEmitters.length = 0;
          const bldgs = arch.getClickableBuildings();
          for (let i = 0; i < bldgs.length; i++) {
            const b = bldgs[i]!;
            _ambientEmitters.push({
              role: b.roleTierTitle || b.displayName || b.kind,
              x: b.worldPos[0],
              z: b.worldPos[2],
              active: true,
            });
          }
          const berth = arch.getHarborBerthAnchor();
          if (berth) {
            _ambientEmitters.push({ role: "harbor", x: berth.x, z: berth.z, active: true });
            _ambientEmitters.push({ role: "fish_market", x: berth.bankX, z: berth.z - 8, active: true });
          }
          for (const actor of motion.getActiveCarts()) {
            _ambientEmitters.push({ role: actor.kind, x: actor.worldX, z: actor.worldZ });
          }
          for (let id = 0; id < harborShips.getActiveShipCount(); id++) {
            const ship = harborShips.observe(id);
            if (ship) _ambientEmitters.push({ role: "ship", x: ship.x, z: ship.z });
          }
          spatialAmbient.scanEmitters(_ambientEmitters, true, nowMs);
        }
        let treeDistanceM: number | undefined;
        let fountainDistanceM: number | undefined;
        let monumentDistanceM: number | undefined;
        let nearbyBldgs = 0;
        for (let i = 0; i < _ambientEmitters.length; i++) {
          const em = _ambientEmitters[i]!;
          const dx = em.x - target.x;
          const dz = em.z - target.z;
          const d = Math.hypot(dx, dz);
          if (d <= 48) nearbyBldgs++;
          if (/(farm|orchard|woodlot|lumber|garden|park|grove|flax)/i.test(em.role)) {
            if (treeDistanceM === undefined || d < treeDistanceM) treeDistanceM = d;
          }
          if (/(fountain|baths|aqueduct|cistern|spring|plaza|forum)/i.test(em.role)) {
            if (fountainDistanceM === undefined || d < fountainDistanceM) fountainDistanceM = d;
          }
          if (/(colosseum|hippodrome|circus|temple|theatre|baths|palatine|grandport|citadel|castle|lighthouse)/i.test(em.role)) {
            if (monumentDistanceM === undefined || d < monumentDistanceM) monumentDistanceM = d;
          }
        }
        const [cMinZ, cMaxZ] = plan.canalRange;
        const clampedCanalZ = Math.max(cMinZ, Math.min(cMaxZ, target.z));
        const canalDistanceM = Math.hypot(
          Math.max(0, Math.abs(target.x - plan.canalCenterX(clampedCanalZ)) - plan.canalHalfWidth(clampedCanalZ)),
          target.z - clampedCanalZ,
        );
        const seaDistanceM = plan.kind === "coastal"
          ? Math.max(0, Math.min(plan.seafrontZ - target.z, plan.eastCoastX - target.x))
          : undefined;
        const streetActivity = Math.min(
          1,
          nearbyBldgs / 18 * 0.55 +
            Math.min(1, motion.getActiveCartCount() / 18) * 0.25 +
            Math.min(1, motion.getActiveWalkersCount() / 60) * 0.20,
        );
        const acousticZone: CoastalAmbienceZone =
          seaDistanceM !== undefined && seaDistanceM < 46
            ? "harbor"
            : monumentDistanceM !== undefined && monumentDistanceM < 34
              ? "monument"
              : fountainDistanceM !== undefined && fountainDistanceM < 24
                ? "fountain"
                : streetActivity >= 0.58 || nearbyBldgs >= 16
                  ? "city_core"
                  : nearbyBldgs >= 5
                    ? "residential"
                    : "farmland";
        coastalAmbienceSfx.updateScene({
          cameraAltitude: camera.position.y,
          zone: acousticZone,
        });
        spatialAmbient.tick({
          nowMs,
          targetX: target.x,
          targetZ: target.z,
          camY: camera.position.y,
          hidden: typeof document !== "undefined" ? document.hidden : false,
          projectScreenX: projectAmbientScreenX,
          treeDistanceM,
          canalDistanceM,
          fountainDistanceM,
          seaDistanceM,
          streetActivity,
          day: frame?.day ?? 1,
        });
      }
      motion.animate(dt, (trafficAnimating && dt > 0) || journey !== null, journey ? 0.42 : cadence * machineCartSpeedMult);
    }
    return { shouldRender, cameraMoving };
  }

  let wasCameraMovingForLabels = false;

  function syncCurtainSplitBeforeStep(): number | null {
    if (pendingCurtainSplitRatio !== null) {
      state = { ...state, splitRatio: pendingCurtainSplitRatio };
      pendingCurtainSplitRatio = null;
      overlaysDirty = true;
    }
    if (!state.splitCompare) {
      if (lastSentStageCurtainSplitPx !== null) {
        lastSentStageCurtainSplitPx = null;
        stageController.setCurtainSplitPx(null);
      }
      lastPresentedCurtainSplitPx = -1;
      return null;
    }
    const splitPx = getCurtainSplitPx();
    if (splitPx !== lastSentStageCurtainSplitPx) {
      lastSentStageCurtainSplitPx = splitPx;
      stageController.setCurtainSplitPx(splitPx);
    }
    return splitPx;
  }

  function presentFrame(forceLabels: boolean, ts = 0, isCameraMoving = false) {
    renderFrame();
    for (let i = 0; i < guides.length; i++) guides[i]!();
    // Even after a long compositor stall, present one clear, aligned frame
    // before starting either the camera or the six-second lighting transition.
    if (dawnCut?.start === null) startDawnCrane();
    if (pendingQaResizeEntry) {
      pendingQaResizeEntry.redrawnInSameTask = true;
      pendingQaResizeEntry = null;
    }
    if (qaModeEnabled && firstFramePresentedMarked && (isCameraMoving || dragMode !== "none" || state.splitCompare)) {
      sampleQaFrameLuminance("frame");
    }
    const morphCoolingDown =
      stageController.transition.isTransitioning || (ts > 0 && ts - lastStageMorphEndTs < 180);
    // Sprint 5 (P4): 66ms label/bubble emit cadence while camera moves; immediate emit on settle.
    const labelCadenceMs = isCameraMoving ? 66 : 32;
    const justSettled = wasCameraMovingForLabels && !isCameraMoving;
    wasCameraMovingForLabels = isCameraMoving;
    if (forceLabels || (justSettled && !morphCoolingDown)) {
      lastLabelEmit = ts;
      overlaysDirty = false;
      emitProjectedLabels();
      emitSpeechBubbles();
    } else if (overlaysDirty && !morphCoolingDown && ts - lastLabelEmit > labelCadenceMs) {
      lastLabelEmit = ts;
      overlaysDirty = false;
      emitProjectedLabels();
      emitSpeechBubbles();
    }
  }

  function tick(ts: number) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    const tickNow = performance.now();
    const wallGapMs = lastTickWallTs > 0 ? Math.max(0, tickNow - lastTickWallTs) : 0;
    lastTickWallTs = tickNow;
    shadowBakedThisTick = false;

    // Freeze background 3D WebGL draws cleanly while full-screen Economy & Statistics modal is open,
    // or while deterministic offline 4K cinema clock is in fixed mode!
    if (renderPaused || clockMode !== "wall") {
      lastTs = ts;
      return;
    }

    // Clamp only the physics step. Clamping telemetry too hid sub-20 FPS stalls.
    const elapsed = Math.max(0.001, (ts - lastTs) / 1000);
    const dt = Math.min(0.05, elapsed);
    lastTs = ts;

    // Sprint 5 (§2.2): Single clock — consume pending Curtain split & sync ink/medallion clip BEFORE stepWorld!
    if (siteUpgradePending && !idleUpgradeScheduled && firstFramePresentedMarked && camera.position.y < 90) {
      siteUpgradePending = false;
      schedulePostRevealBackgroundWork();
    }
    const activeCurtainSplitPx = syncCurtainSplitBeforeStep();
    const { shouldRender, cameraMoving } = stepWorld(dt, false);
    const isInteracting = dragMode !== "none" || cameraMoving || keys.size > 0;
    // Sprint 5 (P3): Uniform-only raymarch tap cap while moving, restored 160ms after settle.
    lighting.setInteractionQuality?.(isInteracting, () => markFrameDirty());
    if (stageController.transition.isTransitioning) {
      lastStageMorphEndTs = ts;
    }
    const morphCoolingDown =
      stageController.transition.isTransitioning || ts - lastStageMorphEndTs < 180;

    // Sprint 6 Round 2 (P1 + F2): Hold ALL WebGL draws while `frame === null` behind the arrival veil
    // (eliminating the 1.32s hidden empty-valley draw -> `rendersBeforeSetFrame === 0`) AND hold initial
    // first draw until parallel shader compilation finishes so rAF stays smooth!
    const holdBootDraw = isBootDrawHeld();
    let renderMsThisTick = 0;
    if (shouldRender && !holdBootDraw) {
      if (wasIdlePaused) {
        wasIdlePaused = false;
        fpsAccum = 0;
        fpsFrames = 0;
      }
      const renderT0 = performance.now();
      presentFrame(false, ts, isInteracting);
      // Sprint 5 (§2.2): Notify CurtainOverlay handle in the exact same task straight after presentFrame!
      if (state.splitCompare && activeCurtainSplitPx !== null && activeCurtainSplitPx !== lastPresentedCurtainSplitPx) {
        lastPresentedCurtainSplitPx = activeCurtainSplitPx;
        callbacks.onCurtainPresented?.(activeCurtainSplitPx, clamp(state.splitRatio ?? 0.5, 0, 1));
      }
      renderMsThisTick = performance.now() - renderT0;
      lastFrameRenderEndTs = renderT0 + renderMsThisTick;
      const frameMs = Math.max(renderMsThisTick, elapsed * 1000);
      recordFrameTime(frameMs);
      gpuBudgetMonitor.recordRendererFrame(frameMs, renderer.info);
      gpuBudgetPresentedCount++;
      if (!gpuBudgetBaselineMarked && gpuBudgetPresentedCount >= 2) {
        gpuBudgetBaselineMarked = true;
        gpuBudgetMonitor.markSteadyStateBaseline();
        gpuBudgetMonitor.publishToGlobal();
      } else if (gpuBudgetPresentedCount % 30 === 0) {
        gpuBudgetMonitor.publishToGlobal();
      }

      fpsAccum += elapsed;
      fpsFrames++;
      if (fpsAccum >= 0.4) {
        currentFps = fpsFrames / fpsAccum;
        fpsAccum = 0;
        fpsFrames = 0;
      }
    } else {
      wasIdlePaused = true;
      idleSkippedFrames++;
      if (wasCameraMovingForLabels) {
        wasCameraMovingForLabels = false;
        overlaysDirty = false;
        emitProjectedLabels();
        emitSpeechBubbles();
      } else if (overlaysDirty && !morphCoolingDown && ts - lastLabelEmit > 32) {
        lastLabelEmit = ts;
        overlaysDirty = false;
        emitProjectedLabels();
        emitSpeechBubbles();
      }
    }

    // Sprint 6 Round 2 (P0): Tag any post-reveal `> 40ms` frame gap with the active/recent background task!
    if (firstFramePresentedMarked && (revealCompleteWallTs !== null || !isArrivalVeilActive())) {
      if (revealCompleteWallTs === null) {
        revealCompleteWallTs = firstRenderWallTs ?? tickNow;
      }
      const observedGapMs = Math.max(wallGapMs, renderMsThisTick);
      if (observedGapMs > POST_REVEAL_GAP_THRESHOLD_MS && tickNow >= revealCompleteWallTs) {
        const bg = getActiveBackgroundTask();
        const texStats = (mats as {
          getTextureUpgradeStats?: () => { upgradeStartMs: number | null; upgradeDoneMs: number | null };
        }).getTextureUpgradeStats?.();
        const texUpgradeActive =
          texStats !== undefined && texStats.upgradeStartMs !== null && texStats.upgradeDoneMs === null;
        const recentAgoMs = bg.lastEndedMs !== null ? Math.max(0, tickNow - bg.lastEndedMs) : null;
        const activeTask =
          bg.current ??
          (bg.last && recentAgoMs !== null && recentAgoMs <= observedGapMs + 24 ? bg.last : null) ??
          (texUpgradeActive ? "textureUpgrade" : null) ??
          (shadowBakedThisTick ? "shadowBake" : null) ??
          (renderMsThisTick > 30 ? "renderFrame" : "unattributed");
        recordPostRevealFrameGap({
          tsMs: tickNow,
          msSinceReveal: Math.max(0, tickNow - revealCompleteWallTs),
          gapMs: observedGapMs,
          renderMs: renderMsThisTick,
          activeTask,
          recentTask: bg.last,
          recentTaskEndedAgoMs: recentAgoMs,
        });
      }
    }

    if (shouldRender && !morphCoolingDown && ts - lastTelemetryEmit > 250) {
      lastTelemetryEmit = ts;
      callbacks.onTelemetry?.(currentTelemetry());
    }
  }

  // ---------------------------------------------------------------- Public Handle + QA Debug API
  let lastBuildMs = 0;
  let lastAppliedViewSig = "";
  let lastStructureSig = "";
  let wasStageBusy = false;
  let bootCompileStarted = false;

  /**
   * Sprint 6 (F1 + F2 + F3 + F5): Non-blocking offscreen-RT boot shader warm-up.
   * Compiles ONLY visible non-empty Frame-1 city groups into `lighting.composer.renderTarget1`
   * (`srgb-linear` — eliminating ~110 wasted `srgb` programs!), joins with early `archDone`
   * overlap promises, holds initial first draw until ready (12s safety timeout), and emits
   * truthful `shaders k of n` progress while rAF runs smoothly!
   */
  function startBootCompileAsyncProgress(): void {
    if (bootCompileStarted || disposed || clockMode === "fixed" || galleryMode) return;
    if (precompileParamAtBoot === "off") return;
    const asyncCompiler = renderer as unknown as {
      compileAsync?: (s: Object3D, c: PerspectiveCamera, ts?: Scene | null) => Promise<unknown>;
    };
    if (typeof asyncCompiler.compileAsync !== "function") return;
    bootCompileStarted = true;
    compilePending = true;
    markBootPhase("compileStart");
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      compilePending = false;
      markBootPhase("compileEnd");
      recordProgramsAtCompileEnd(readLiveProgramCount());
      callbacks.onBootProgress?.(0.90, "Raising the city", "shaders ready", "shaders", 1);
      markFrameDirty();
    };
    const readReadyFraction = (): { ready: number; total: number } => {
      const progs = (renderer.info as unknown as { programs?: Array<{ isReady?: () => boolean }> }).programs;
      if (!Array.isArray(progs) || progs.length === 0) return { ready: 0, total: 0 };
      let ready = 0;
      for (let i = 0; i < progs.length; i++) {
        const p = progs[i];
        if (!p || typeof p.isReady !== "function" || p.isReady()) ready++;
      }
      return { ready, total: progs.length };
    };
    pollTimer = setInterval(() => {
      if (disposed || finished) {
        if (pollTimer !== null) clearInterval(pollTimer);
        pollTimer = null;
        return;
      }
      const { ready, total } = readReadyFraction();
      if (total > 0) {
        const local01 = Math.min(1, ready / total);
        const frac = 0.45 + 0.45 * local01;
        callbacks.onBootProgress?.(frac, "Raising the city", `shaders ${ready} of ${total}`, "shaders", local01);
      }
    }, 50);
    // Sprint 6 (F2): Raise safety timeout from 4.5s to 12s so GPU parallel compile finishes cleanly
    // without dropping into a synchronous first-draw stall!
    const safetyTimer = setTimeout(done, 12000);
    // Sprint 7 (§6): Run boot preparation across cooperative `yieldBootSlice()` slices while
    // `compilePending = true` holds `tick()` (preserving `rendersBeforeSetFrame === 0` and exact shader program count).
    void (async () => {
      try {
        await yieldBootSlice();
        if (disposed || finished) return;
        // Sync opening camera + actor batches before final target collection so LOD thresholds (e.g. harbor ships) match Frame 1.
        syncCameraFromSpherical();
        camera.updateMatrixWorld();
        for (const actor of actors) actor.sync(true);
        actorsDirty = false;
        const bootCity = !state.splitCompare && state.view === "city" && !galleryMode;
        const bootAnalysis = !state.splitCompare && (state.view === "score" || state.view === "custom");
        const bootWillBakeShadow =
          !shadowDefer.isAwaitingFirstBake &&
          graphics.shadows !== "off" &&
          lighting.sunLight.castShadow &&
          (renderer.shadowMap.needsUpdate || shadowDirty);
        arch.prepareParcels(
          camera,
          bootCity || bootAnalysis,
          bootWillBakeShadow,
          bootAnalysis ? score.markers : undefined,
        );
        riverfront.group.visible = !galleryMode && !!frame && !frame.isSynthetic;

        await yieldBootSlice();
        if (disposed || finished) return;

        // Collect ONLY visible non-empty meshes on active camera layers (+ visible populated scoreImpl.group on Research).
        const frame1Roots: Object3D[] = [
          arch.group,
          motion.group,
          riverfront.group,
          living.group,
          harborShips.group,
          agentChars.group,
        ];
        if (scoreImpl && scoreImpl.group.visible && showsColumns(state)) {
          frame1Roots.push(scoreImpl.group);
        }
        for (let i = 0; i < scene.children.length; i++) {
          const ch = scene.children[i]!;
          if (
            ch.visible &&
            ch !== arch.group &&
            ch !== motion.group &&
            ch !== riverfront.group &&
            ch !== living.group &&
            ch !== harborShips.group &&
            ch !== agentChars.group &&
            ch !== stageController.group &&
            ch !== directorGroup &&
            (!scoreImpl || ch !== scoreImpl.group) &&
            (!districtStudyImpl || ch !== districtStudyImpl.group)
          ) {
            frame1Roots.push(ch);
          }
        }
        const frame1Targets = collectCompileTargets(frame1Roots, {
          includeHidden: false,
          includeEmpty: false,
        });
        const compiledVariantKeys = new Set<string>();
        for (let i = 0; i < frame1Targets.length; i++) {
          const vk = shaderVariantKey(frame1Targets[i]!);
          if (vk !== null) compiledVariantKeys.add(vk);
        }
        const frame1Promise = compileObjectsInOffscreenTarget(frame1Targets, true);

        await yieldBootSlice();
        if (disposed || finished) return;

        // Precompile composer post passes & upload boot textures during the compile hold so ZERO programs/textures stall firstDraw.
        (lighting as { ensureComposerSize?: () => void }).ensureComposerSize?.();
        const postPassPromise = Promise.resolve(
          (lighting as { precompilePostPasses?: (r: WebGLRenderer, c: PerspectiveCamera) => unknown }).precompilePostPasses?.(
            renderer,
            camera,
          ),
        ).catch(() => {});

        await yieldBootSlice();
        if (disposed || finished) return;

        const bootTexPromise = Promise.resolve(
          (mats as { initBootTextures?: (r: WebGLRenderer) => unknown }).initBootTextures?.(renderer),
        ).catch(() => {});
        await Promise.all([...earlyCompilePromises, frame1Promise, postPassPromise, bootTexPromise]);

        // Re-check harbor ships in case the camera crossed the harbor visibility threshold during the compile hold.
        if (!disposed && !finished && harborShips.group.visible) {
          for (const actor of actors) actor.sync(true);
          const lateHarbor = collectCompileTargets([harborShips.group], {
            includeHidden: false,
            includeEmpty: false,
          }).filter((obj) => {
            const vk = shaderVariantKey(obj);
            return vk !== null && !compiledVariantKeys.has(vk);
          });
          if (lateHarbor.length > 0) {
            await compileObjectsInOffscreenTarget(lateHarbor, true);
          }
        }
      } catch {
        /* ignore compile rejections */
      } finally {
        clearTimeout(safetyTimer);
        done();
      }
    })();
  }

  function recordScrubBuild(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return;
    scrubBuildTimesMs[scrubBuildHead] = ms;
    scrubBuildHead = (scrubBuildHead + 1) % SCRUB_BUILD_WINDOW;
    scrubBuildTotal++;
    if (scrubBuildSamples < SCRUB_BUILD_WINDOW) scrubBuildSamples++;
  }

  function clearScrubShadowTimer() {
    if (scrubShadowTimer !== null) {
      clearTimeout(scrubShadowTimer);
      scrubShadowTimer = null;
    }
    if (shadowSettleTimer !== null) {
      clearTimeout(shadowSettleTimer);
      shadowSettleTimer = null;
    }
  }

  function setRenderTier(tier: RenderTier) {
    const next: RenderTier = tier === "studio" || tier === "cinema_4k" ? tier : "interactive";
    if (renderTier === next) return;
    renderTier = next;
    clearScrubShadowTimer();
    const archOpt = arch as { setLodForceMax?: (forceMax: boolean) => void };
    const motionOpt = motion as { setRenderTier?: (t: RenderTier) => void };
    let didTierResize = false;

    if (next === "interactive") {
      archOpt.setLodForceMax?.(false);
      didTierResize = Boolean(lighting.setRenderTierConfig?.("interactive"));
      motionOpt.setRenderTier?.("interactive");
      living.setRenderTier?.("interactive");
    } else if (next === "studio") {
      archOpt.setLodForceMax?.(false);
      didTierResize = Boolean(lighting.setRenderTierConfig?.("studio"));
      applyRenderDistance("far");
      motionOpt.setRenderTier?.("studio");
      living.setRenderTier?.("studio");
    } else {
      // "cinema_4k": exact window.devicePixelRatio (bypasses iGPU cap!), zero LOD pop, 4096 shadows, ultra far plane
      archOpt.setLodForceMax?.(true);
      didTierResize = Boolean(lighting.setRenderTierConfig?.("cinema_4k"));
      applyRenderDistance("ultra");
      living.setEnabled(true);
      living.setRenderTier?.("cinema_4k");
      motionOpt.setRenderTier?.("cinema_4k");
      followupSun = false;
      shadowDefer.forceImmediate();
      mats.stageUniforms.uShadowFade.value = 1.0;
      lighting.setShadowFade(1.0);
      shadowDirty = true;
      void (arch as { ensureHighTiersReady?: () => Promise<void> }).ensureHighTiersReady?.();
    }
    (mats as { setTextureTier?: (t: RenderTier) => void }).setTextureTier?.(next);
    markCurtainTargetsDirty(true, true);
    if (didTierResize) {
      recordCanvasResize("setRenderTier");
    }
    resize("setRenderTier", true);
    cameraDirty = true;
    shadowDirty = true;
    markFrameDirty();
    if (didTierResize && frame && graph && !disposed && !renderPaused) {
      syncCurtainSplitBeforeStep();
      stepWorld(0, false);
      presentFrame(true, performance.now());
    }
  }

  function getRenderTier(): RenderTier {
    return renderTier;
  }

  function setClockMode(mode: ClockMode, opts?: { timeSec?: number }) {
    if (mode === "fixed") cancelDawnMatchCut();
    clockMode = mode === "fixed" ? "fixed" : "wall";
    if (clockMode === "fixed") {
      shadowDefer.forceImmediate();
      mats.stageUniforms.uShadowFade.value = 1.0;
      lighting.setShadowFade(1.0);
    }
    if (opts?.timeSec !== undefined && Number.isFinite(opts.timeSec)) {
      const t = Math.max(0, opts.timeSec);
      elapsedSec = animSec = quayTime = citizenTime = t;
      mats.updateMaterials(animSec);
      living.animate(animSec);
      lighting.updateSkyDrift(animSec);
    }
    if (clockMode === "wall") {
      lastTs = performance.now();
    }
    markFrameDirty();
  }

  /**
   * The fraction of the shown day (`0..1`). A scrub moves the walkers, carts and boats by the distance between the old and
   * new fraction, so dragging from 42.0 to 42.9 visibly moves the city. Playback only records it: the wall clock already
   * animates the actors while the days play. Discrete state (buildings, scores) stays on the integer day.
   */
  function setDayProgress(frac: number, opts?: { scrub?: boolean }) {
    const next = Number.isFinite(frac) ? clamp(frac, 0, 1) : 0;
    let delta = next - dayProgress;
    dayProgress = next;
    if (!opts?.scrub || disposed || clockMode !== "wall") return;
    // Spinning past midnight in either direction is a short step, not a whole day backwards.
    if (delta > 0.5) delta -= 1;
    else if (delta < -0.5) delta += 1;
    if (Math.abs(delta) < 1e-4) return;
    const step = delta * INTRADAY_ACTOR_SEC;
    quayTime = Math.max(0, quayTime + step);
    citizenTime = Math.max(0, citizenTime + step);
    pendingScrubActorDt += step;
    actorsDirty = true;
    markFrameDirty();
  }

  function setCinemaClock(paused: boolean, timeSec?: number) {
    setClockMode(paused ? "fixed" : "wall", { timeSec });
  }

  function setDayLoadInFlight(loading: boolean) {
    dayLoadInFlight = Boolean(loading);
  }

  function isArrivalVeilActive(): boolean {
    if (arrivalVeilGone || galleryMode) return false;
    const events = getArrivalEvents();
    if (events.some((e) => e.kind === "finish")) {
      arrivalVeilGone = true;
      return false;
    }
    return events.some((e) => e.kind === "begin");
  }

  function isBootDrawHeld(): boolean {
    const holdEmptyValley = shouldHoldEmptyValleyDraw({
      hasFrame: frame !== null,
      clockMode,
      renderTier,
      galleryMode: Boolean(galleryMode),
      arrivalVeilActive: isArrivalVeilActive() || Boolean(host.site),
    });
    const holdForCompile =
      compilePending && !firstDrawMarked && clockMode === "wall" && renderTier !== "cinema_4k" && !galleryMode;
    return holdEmptyValley || holdForCompile;
  }

  /**
   * Sprint 6 Round 2 (P6): Warm the diagram resolve OutputPass behind the 250ms opaque veil peak hold
   * (2 rAFs after first draw, right after deferred shadow bake) so it never spikes post-reveal frames
   * and never adds to `programsAtFirstFrame` or `firstDraw` latency.
   */
  function scheduleDiagramPrewarmBehindVeil(): void {
    if (disposed || diagramTargetPrewarmed || galleryMode || !isArrivalVeilActive()) return;
    const runBehindVeil = () => {
      if (disposed || diagramTargetPrewarmed || !isArrivalVeilActive()) return;
      diagramTargetPrewarmed = true;
      withBackgroundTask("prewarmDiagramTarget", () => {
        (lighting as { ensureComposerSize?: () => void }).ensureComposerSize?.();
        (lighting as { prewarmDiagramTarget?: () => void }).prewarmDiagramTarget?.();
      });
    };
    if (typeof requestAnimationFrame === "function" && typeof document !== "undefined" && !document.hidden) {
      requestAnimationFrame(() => {
        if (disposed || diagramTargetPrewarmed || !isArrivalVeilActive()) return;
        requestAnimationFrame(runBehindVeil);
      });
    } else {
      setTimeout(runBehindVeil, 32);
    }
  }

  function isBackgroundBusy(): boolean {
    return Boolean(
      dayLoadInFlight ||
        dragMode !== "none" ||
        keys.size > 0 ||
        stageController.transition.isTransitioning ||
        lighting.isAtmosphereTransitioning() ||
        (lastSetFrameTs > 0 && performance.now() - lastSetFrameTs < 250),
    );
  }

  /** GL-5: On static/overview site stages (Research / Home), keep crisp 128px materials until close zoom. */
  let siteUpgradePending = Boolean(host.site);
  function hydrateSiteTextures(): void {
    if (disposed || idleUpgradeScheduled) return;
    if (host.site && camera.position.y >= 90) {
      siteUpgradePending = true;
      return;
    }
    siteUpgradePending = false;
    schedulePostRevealBackgroundWork();
  }

  function schedulePostRevealBackgroundWork(): void {
    if (disposed || postRevealDelayTimer !== null || (idleUpgradeScheduled && idlePrecompileStarted)) return;
    postRevealDelayTimer = setTimeout(() => {
      postRevealDelayTimer = null;
      if (disposed) return;
      // GL-5: Never kick off 55 Roman texture fetches on distant static site stages.
      if (!idleUpgradeScheduled && (!host.site || camera.position.y < 90)) {
        idleUpgradeScheduled = true;
        siteUpgradePending = false;
        withBackgroundTask("scheduleIdleTextureUpgrade", () => {
          (mats as { scheduleIdleTextureUpgrade?: (delayMs?: number, isBusy?: () => boolean) => void }).scheduleIdleTextureUpgrade?.(
            0,
            isBackgroundBusy,
          );
        });
      }
      if (!idlePrecompileStarted && !host.site) {
        schedulePostFirstFramePrecompile();
      } else if (host.site) {
        idlePrecompileStarted = true;
        precompileDone = true;
      }
    }, Math.max(POST_REVEAL_IDLE_DELAY_MS, host.site ? 1800 : POST_REVEAL_IDLE_DELAY_MS));
  }

  // Sprint 6 Round 2 (P6): Strictly defer texture upgrades & idle prewarm until `>= 1.2s` AFTER
  // the arrival veil completes so reveal & welcome-card frames have every gap `< 50ms`!
  // P0-2: Start the Dawn Match Cut crane immediately under Beat 2 dissolve (never wait for full fade-out!).
  const arrivalRevealUnsub = onArrivalReveal(() => {
    if (dawnCut) {
      dawnCut.unveiled = true;
      markFrameDirty();
    }
  });
  const arrivalCompleteUnsub = onArrivalComplete(() => {
    arrivalVeilGone = true;
    if (dawnCut) {
      dawnCut.unveiled = true;
      markFrameDirty();
    }
    if (revealCompleteWallTs === null) revealCompleteWallTs = performance.now();
    if (prewarmFallbackTimer !== null) {
      clearTimeout(prewarmFallbackTimer);
      prewarmFallbackTimer = null;
    }
    if (firstFramePresentedMarked && !disposed) {
      schedulePostRevealBackgroundWork();
    }
  });

  function maybeSchedulePostRevealPrecompile(): void {
    if (disposed || (idleUpgradeScheduled && idlePrecompileStarted)) return;
    const hasActiveVeil = isArrivalVeilActive();
    if (!hasActiveVeil || galleryMode) {
      if (revealCompleteWallTs === null) revealCompleteWallTs = performance.now();
      schedulePostRevealBackgroundWork();
      return;
    }
    // Safety fallback in case arrival was dismissed without emitting or in headless runs
    if (prewarmFallbackTimer === null) {
      prewarmFallbackTimer = setTimeout(() => {
        prewarmFallbackTimer = null;
        arrivalVeilGone = true;
        if (revealCompleteWallTs === null) revealCompleteWallTs = performance.now();
        if (!disposed) {
          schedulePostRevealBackgroundWork();
        }
      }, 1500);
    }
  }

  function schedulePostFirstFramePrecompile() {
    if (idlePrecompileStarted || disposed) return;
    idlePrecompileStarted = true;
    const r = renderer as unknown as {
      compileAsync?: (s: Object3D, c: PerspectiveCamera, ts?: Scene | null) => Promise<unknown>;
      compile?: (s: Object3D, c: PerspectiveCamera, ts?: Scene | null) => void;
    };
    const waitForIdleBudget = (minRemainingMs = 8): Promise<void> =>
      new Promise((resolve) => {
        let deferrals = 0;
        const maxDeferrals = 6;
        const ric =
          typeof window !== "undefined"
            ? (
                window as {
                  requestIdleCallback?: (
                    cb: (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void,
                    o?: { timeout: number },
                  ) => number;
                }
              ).requestIdleCallback
            : undefined;
        if (typeof ric === "function") {
          const onIdle = (deadline: { didTimeout: boolean; timeRemaining: () => number }) => {
            if (disposed) {
              resolve();
              return;
            }
            const remaining = typeof deadline?.timeRemaining === "function" ? deadline.timeRemaining() : minRemainingMs;
            const tooCloseToRender = performance.now() - lastFrameRenderEndTs < 4;
            if ((isBackgroundBusy() || (!deadline?.didTimeout && (remaining < minRemainingMs || tooCloseToRender))) && deferrals < maxDeferrals) {
              deferrals++;
              ric(onIdle, { timeout: 600 });
              return;
            }
            resolve();
          };
          ric(onIdle, { timeout: 600 });
        } else {
          setTimeout(resolve, 32);
        }
      });
    const compileGroupSlicedAsync = async (rootObj: Group, taskLabel: string, onlyHidden = false) => {
      if (disposed) return;
      const uniqueTargets = collectCompileTargets([rootObj], {
        includeHidden: true,
        includeEmpty: true,
      }).filter((obj) => !onlyHidden || !obj.visible);
      if (uniqueTargets.length === 0) return;
      const offscreenRt = lighting.composer?.renderTarget1 ?? null;
      const pending: Promise<unknown>[] = [];
      try {
        // Sprint 6 Round 2 (P6): Pace idle prewarm strictly to ONE target per deadline-checked idle slice
        // (`timeRemaining() >= 8ms`), restoring visibility/count immediately after each synchronous dispatch
        // so hidden meshes never flash across frames and every post-reveal frame gap stays `< 50ms`!
        for (let i = 0; i < uniqueTargets.length; i++) {
          if (disposed) break;
          await waitForIdleBudget(8);
          if (disposed) break;
          const target = uniqueTargets[i]!;
          withBackgroundTask(taskLabel, () => {
            const prevVis = target.visible;
            let savedInstCount: number | null = null;
            let savedGeoInstCount: number | null = null;
            const targetGeo = (target as unknown as { geometry?: BufferGeometry }).geometry;
            const prevRt = renderer.getRenderTarget();
            try {
              target.visible = true;
              if (
                target instanceof InstancedMesh &&
                target.count === 0 &&
                target.instanceMatrix &&
                target.instanceMatrix.count >= 1
              ) {
                savedInstCount = target.count;
                target.count = 1;
              } else if (
                targetGeo instanceof InstancedBufferGeometry &&
                targetGeo.instanceCount === 0
              ) {
                savedGeoInstCount = targetGeo.instanceCount;
                targetGeo.instanceCount = 1;
              }
              if (offscreenRt) renderer.setRenderTarget(offscreenRt);
              if (typeof r.compileAsync === "function") {
                pending.push(Promise.resolve(r.compileAsync(target, camera, scene)).catch(() => {}));
              } else {
                r.compile?.(target, camera, scene);
              }
            } finally {
              renderer.setRenderTarget(prevRt);
              if (savedInstCount !== null && target instanceof InstancedMesh) {
                target.count = savedInstCount;
              }
              if (savedGeoInstCount !== null && targetGeo instanceof InstancedBufferGeometry) {
                targetGeo.instanceCount = savedGeoInstCount;
              }
              target.visible = prevVis;
            }
          });
        }
        if (pending.length > 0) {
          await Promise.all(pending);
        }
      } catch { /* ignore */ }
    };
    // Bounded post-reveal async idle prewarm (GL-2: skip throwaway PMREM sky bake on interactive tier).
    const slots: Array<() => Promise<void> | void> = [
      async () => {
        // Prewarm hidden dusk/night atmosphere layers (`LivingCity_DawnLanterns`, `riverfront.lights`/`pools`)
        // so the first cold switch to `dawn_rise` / `synthwave_dawn` incurs Δprograms = 0.
        await compileGroupSlicedAsync(living.group, "prewarmLivingGroup", true);
        await compileGroupSlicedAsync(riverfront.group, "prewarmRiverfrontGroup", true);
      },
      async () => {
        if (diagramTargetPrewarmed) return;
        await waitForIdleBudget(10);
        if (disposed || diagramTargetPrewarmed) return;
        diagramTargetPrewarmed = true;
        withBackgroundTask("prewarmDiagramTarget", () => {
          (lighting as { ensureComposerSize?: () => void }).ensureComposerSize?.();
          (lighting as { prewarmDiagramTarget?: () => void }).prewarmDiagramTarget?.();
        });
      },
      async () => {
        await waitForIdleBudget(10);
        if (disposed) return;
        await stageController.prewarmOverlayShaders(camera, scene, () => {
          withBackgroundTask("prewarmOverlayShaders", () => {
            for (const actor of actors) actor.sync(true);
          });
        });
      },
      async () => {
        await waitForIdleBudget(10);
        if (disposed) return;
        const scoreGrp = withBackgroundTask("prewarmScoreInit", () => score.group);
        await compileGroupSlicedAsync(scoreGrp, "prewarmScoreGroup");
      },
      async () => {
        await compileGroupSlicedAsync(motion.group, "prewarmMotionGroup");
      },
      async () => {
        await compileGroupSlicedAsync(arch.group, "prewarmArchGroup");
      },
    ];
    let idx = 0;
    const finishPrewarm = () => {
      precompileDone = true;
      const progs = (renderer.info as unknown as { programs?: Array<{ cacheKey?: string; name?: string }> }).programs;
      recordProgramBreakdown(progs, false);
      markBootPhase("prewarmDone");
    };
    const runAll = async () => {
      while (!disposed && idx < slots.length) {
        const step = slots[idx++]!;
        try {
          await step();
        } catch {
          /* ignore */
        }
      }
      if (!disposed) {
        finishPrewarm();
      }
    };
    void runAll();
  }

  async function precompileViews(): Promise<void> {
    // Opus #242 1(a): Present the city frame FIRST! In interactive mode, defer lens precompilation
    // strictly until AFTER the arrival veil is gone, using sliced async prewarm.
    if (renderTier === "cinema_4k" || clockMode === "fixed") {
      compilePending = true;
      const savedScoreVisible = score.group.visible;
      const prevRt = renderer.getRenderTarget();
      try {
        (lighting as { ensureComposerSize?: () => void }).ensureComposerSize?.();
        (lighting as { prewarmDiagramTarget?: () => void }).prewarmDiagramTarget?.();
        const offscreenRt = lighting.composer?.renderTarget1 ?? null;
        const r = renderer as unknown as {
          compileAsync?: (s: Object3D, c: PerspectiveCamera, ts?: Scene | null) => Promise<unknown>;
          compile?: (s: Object3D, c: PerspectiveCamera, ts?: Scene | null) => void;
        };
        score.group.visible = true;
        // Sprint 6 (F1): Bind `lighting.composer.renderTarget1` around cinema compile so zero wasted `srgb` programs build!
        if (offscreenRt) renderer.setRenderTarget(offscreenRt);
        let pScore: Promise<unknown> | undefined;
        let pScene: Promise<unknown> | undefined;
        try {
          if (typeof r.compileAsync === "function") {
            pScore = r.compileAsync(score.group, camera, scene);
            pScene = r.compileAsync(scene, camera);
          } else {
            r.compile?.(score.group, camera, scene);
            r.compile?.(scene, camera);
          }
        } finally {
          renderer.setRenderTarget(prevRt);
        }
        if (pScore) await pScore;
        if (pScene) await pScene;
        precompileDone = true;
      } catch {
        /* ignore compile errors on unsupported mock renderers */
      } finally {
        renderer.setRenderTarget(prevRt);
        score.group.visible = savedScoreVisible;
        compilePending = false;
        markFrameDirty();
      }
      return;
    }

    idlePrecompileRequested = true;
    if (firstFramePresentedMarked && !idlePrecompileStarted) {
      maybeSchedulePostRevealPrecompile();
    }
  }

  function isFrameReady(): boolean {
    const skyReady = (lighting as { isSkyboxReady?: () => boolean }).isSkyboxReady?.() ?? true;
    const highTiersLoading = Boolean((arch as { isHighTiersLoading?: () => boolean }).isHighTiersLoading?.());
    return (
      !disposed &&
      frame !== null &&
      !pendingPresentation &&
      !dayLoadInFlight &&
      !highTiersLoading &&
      Boolean(mats.atlasesLoaded) &&
      skyReady &&
      !compilePending &&
      !shadowDirty &&
      !followupWorld
    );
  }

  function resolveAnchor(name: SceneAnchor): WorldAnchor | null {
    if (name === "castle") return getCastleAnchor();
    if (typeof name === "string" && graph) {
      const key = name === "harbor" ? "harborMouth" : name === "world" ? "macro" :
        name === "royal_bridge" || name === "river_bridge" ? "royalBridge" : name;
      const point = plan.anchors[key];
      if (!point) return null;
      const wide = key === "overview" || key === "macro";
      return { pos: [point.x, wide ? 0 : 2, point.z], radius: wide ? plan.R : plan.harbor.width };
    }
    if (typeof name === "object" && name !== null && typeof name.seat === "string") {
      return getSeatAnchor(name.seat);
    }
    return null;
  }

  function setFocusSeats(seats: ReadonlySet<string> | null, dim?: number) {
    (motion as { setFocusSeats?: (s: ReadonlySet<string> | null, d?: number) => void }).setFocusSeats?.(seats, dim);
    (arch as { setFocusSeats?: (s: ReadonlySet<string> | null, d?: number) => void }).setFocusSeats?.(seats, dim);
    markFrameDirty();
  }

  function advanceFixedStep(dtSec: number): CinemaStepResult {
    if (clockMode === "wall") {
      throw new Error("setClockMode('fixed') first");
    }
    const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
    if (pendingCommitFrame && frame === pendingCommitFrame) {
      pendingCommitFrame = null;
    }
    const activeSplitPx = syncCurtainSplitBeforeStep();
    stepWorld(dt, true);
    actorsDirty = true;
    followupSun = false;
    clearScrubShadowTimer();
    if (graphics.shadows !== "off" && lighting.sunLight.castShadow && shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
    } else if (graphics.shadows === "off" || !lighting.sunLight.castShadow) {
      shadowDirty = false;
    }
    presentFrame(true);
    if (state.splitCompare && activeSplitPx !== null && activeSplitPx !== lastPresentedCurtainSplitPx) {
      lastPresentedCurtainSplitPx = activeSplitPx;
      callbacks.onCurtainPresented?.(activeSplitPx, clamp(state.splitRatio ?? 0.5, 0, 1));
    }
    shadowDirty = false;

    return {
      renderCount,
      timeSec: animSec,
      drawCalls: lastSceneDrawCalls,
      triangles: lastSceneTriangles,
      frameReady: isFrameReady(),
    };
  }

  function stepCinemaFrame(dtSec: number): CinemaStepResult {
    if (clockMode !== "fixed") {
      setClockMode("fixed");
    }
    return advanceFixedStep(dtSec);
  }

  function setCurtainSplitLive(ratio01: number) {
    pendingCurtainSplitRatio = clamp(Number.isFinite(ratio01) ? ratio01 : 0.5, 0, 1);
    markFrameDirty();
  }

  function getScoreScale(): ScoreScaleInfo {
    return score.getScale();
  }

  function setCurtainSplit(enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) {
    const nextEnabled = Boolean(enabled);
    const nextRatio = clamp(Number.isFinite(xRatio01) ? xRatio01 : 0.5, 0, 1);
    const nextView = rightViewSpec !== undefined ? rightViewSpec : state.view;
    const onlyRatioChanged = nextEnabled === Boolean(state.splitCompare) && nextView === state.view;
    pendingCurtainSplitRatio = null;
    const patch: Partial<ObservatoryState> = {
      splitCompare: nextEnabled,
      splitRatio: nextRatio,
    };
    if (rightViewSpec !== undefined) {
      patch.view = nextView;
    }
    state = { ...state, ...patch };
    applyCameraRailOffset();
    const splitPx = syncCurtainSplitBeforeStep();
    setPostSplitX(nextEnabled ? nextRatio : 1.0);
    if (!onlyRatioChanged) {
      markCurtainTargetsDirty(true, true);
      applyVisualView(state.view);
      applyMachineEraLighting();
      overlaysDirty = false;
      emitProjectedLabels();
      emitSpeechBubbles();
    }
    markFrameDirty();
    if (clockMode === "fixed" && graph && frame) {
      renderFrame();
      if (nextEnabled && splitPx !== null) {
        lastPresentedCurtainSplitPx = splitPx;
        callbacks.onCurtainPresented?.(splitPx, nextRatio);
      }
    }
    callbacks.onStatePatch?.(patch);
  }

  function getPerfMetrics(): PerfMetrics {
    let scrubP50 = 0;
    let scrubP95 = 0;
    if (scrubBuildSamples > 0) {
      const vals: number[] = [];
      for (let i = 0; i < scrubBuildSamples; i++) {
        vals.push(scrubBuildTimesMs[i]!);
      }
      vals.sort((a, b) => a - b);
      scrubP50 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.5))]!;
      scrubP95 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))]!;
    }
    const bootMarksState = getBootPerfMarks();
    const livePrograms = Array.isArray((renderer.info as unknown as { programs?: unknown[] }).programs)
      ? (renderer.info as unknown as { programs: unknown[] }).programs.length
      : 0;
    const programsBeforeStage = bootMarksState.programsBeforeStage ?? livePrograms;
    const programsAfterStage = bootMarksState.programsAfterStage ?? livePrograms;
    const deltaPrograms = Math.max(0, programsAfterStage - programsBeforeStage);
    const overlayDrawCount = stageController.getOverlayDrawCount();
    return {
      renderTier,
      coldBootMs,
      materialsInitMs,
      assetsInitMs,
      archInitMs,
      lastBuildMs,
      structuralBuildCount: (arch as { getStructuralBuildCount?: () => number }).getStructuralBuildCount?.() ?? 0,
      scrubBuildCount: scrubBuildTotal,
      scrubBuildP50Ms: Math.round(scrubP50 * 100) / 100,
      scrubBuildP95Ms: Math.round(scrubP95 * 100) / 100,
      frameStats: getFrameTimeStats(),
      drawCalls: lastSceneDrawCalls,
      triangles: lastSceneTriangles,
      renderCount,
      idleSkippedFrames,
      pixelRatio: renderer.getPixelRatio(),
      shadowBakeCount,
      precompileDone,
      programs: livePrograms,
      programCountAtFrame0:
        bootMarksState.programsAtFirstFrame ??
        (typeof window !== "undefined"
          ? ((window as unknown as { __ERIDU_PERF__?: { programBreakdown?: { frame0Programs?: number | null } } })
              .__ERIDU_PERF__?.programBreakdown?.frame0Programs ?? null)
          : null),
      programBreakdown:
        typeof window !== "undefined"
          ? ((window as unknown as {
              __ERIDU_PERF__?: { programBreakdown?: { frame0Programs: number | null; totalPrograms: number } };
            }).__ERIDU_PERF__?.programBreakdown ?? {
              frame0Programs: bootMarksState.programsAtFirstFrame,
              totalPrograms: livePrograms,
            })
          : { frame0Programs: bootMarksState.programsAtFirstFrame, totalPrograms: livePrograms },
      programsBeforeStage,
      programsAfterStage,
      deltaPrograms,
      overlayDrawCount,
      textureUpgrade: (mats as { getTextureUpgradeStats?: () => PerfMetrics["textureUpgrade"] }).getTextureUpgradeStats?.(),
      bootMarks: {
        registryReadyMs,
        firstFramePresentedMs,
      },
      materializedBundles: (() => {
        const base = getMaterializedAssetCount(assets);
        const poolStats = arch.getMaterializedPoolStats?.();
        const highTier = poolStats?.materializedHighTiers ?? 0;
        return {
          base,
          highTier,
          total: base + highTier,
          materializedPools: poolStats?.materializedPools ?? 0,
          registeredPoolSpecs: poolStats?.registeredSpecs ?? 0,
          atFirstFrameTotal: firstFrameMaterializedBundles,
        };
      })(),
    };
  }

  function setFrame(nextFrame: ResearchDayFrame, opts?: { mode?: "preview" | "commit" }) {
    const isFirstSetFrame = !firstSetFrameMarked;
    if (isFirstSetFrame) {
      firstSetFrameMarked = true;
      recordRendersBeforeSetFrame(renderCount);
      markBootPhase("setFrameStart");
    }
    const mode = opts?.mode ?? "commit";
    const isPreview = mode === "preview";
    if (frame && (nextFrame.sourceId !== frame.sourceId || nextFrame.agentCount !== frame.agentCount)) cancelDawnMatchCut();
    if (frame !== nextFrame) stopJourney(false);
    const buildT0 = performance.now();
    const isRapidScrub = lastSetFrameTs > 0 && buildT0 - lastSetFrameTs < 120;
    lastSetFrameTs = buildT0;
    const prevFrameForEvents = frame;
    const prevSource = frame?.sourceId;
    const prevCount = frame?.agentCount;
    const advancing=state.playing && frame && frame.sourceId===nextFrame.sourceId &&
      frame.agentCount===nextFrame.agentCount && nextFrame.day>frame.day && nextFrame.day-frame.day<=2;
    frame = nextFrame;
    pendingPresentation = !isPreview;
    if (isPreview) {
      pendingCommitFrame = nextFrame;
    } else {
      pendingCommitFrame = null;
    }

    // Cache coherent Master Grid across days AND across run switches (Game Cache L3 -> instant run switches!)
    if (!graph || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      const seats = nextFrame.agents.map((a) => a.seat);
      const graphKey = `${plan.kind}|${nextFrame.runName || nextFrame.sourceId}|${nextFrame.agentCount}`;
      setActiveWorldPlan(plan);
      graph = getOrBuildCachedCityGraph(graphKey, seats, seedOf(nextFrame.runName || nextFrame.sourceId));
      // The graph cache can return an earlier run without invoking the grid solver.
      plan = worldPlanFor(graph);
      setActiveWorldPlan(plan);
      MAX_DIST = Math.max(1320, 3.4 * plan.R);
      dist = Math.min(dist, MAX_DIST);
      desiredDist = Math.min(desiredDist, MAX_DIST);
      // Architecture adds the day's growing mole tips during rebuild.
      mats.setCoastalWater(plan.kind === "coastal" ? plan : null);
      mats.meadowTerrainMat.userData.uCityRadius.value = plan.R;
    }
    arch.setShowAgentPawns(state.showAgentPawns ?? true);
    arch.setTradeProducerGood(state.tradeProducerGood ?? "none");
    arch.setRouteContext({
      tradeGood: state.tradeGood,
      selectedSeat: state.selectedSeat,
      cartFilter: state.cartFilter ?? "all",
      signalFilter: state.signalFilter ?? "all",
    });
    if (prevSource !== nextFrame.sourceId && nextFrame.architecturalStyle) {
      activeArchitecturalStyle = nextFrame.architecturalStyle;
      arch.setArchitecturalStyle(nextFrame.architecturalStyle);
      if (state.architecturalStyle !== nextFrame.architecturalStyle) {
        state = { ...state, architecturalStyle: nextFrame.architecturalStyle };
        callbacks.onStatePatch?.({ architecturalStyle: nextFrame.architecturalStyle });
      }
    }
    let needsHighTiers = (nextFrame.castle.level ?? 0) >= 4 || (nextFrame.cityTierLevel ?? 0) >= 4;
    if (!needsHighTiers) {
      const ags = nextFrame.agents;
      for (let i = 0; i < ags.length; i++) {
        if ((ags[i]!.maxHouseLevel ?? 1) >= 4) {
          needsHighTiers = true;
          break;
        }
      }
    }
    if (needsHighTiers) {
      void (arch as { ensureHighTiersReady?: () => Promise<void> }).ensureHighTiersReady?.();
    }
    const nextStructSig = arch.getStructureSignature?.(graph, nextFrame) ?? "";
    // Zero-rebuild timeline scrubbing: while dragging (`mode: "preview"`), never run `arch.rebuild()` on the same run;
    // commit the final structure exactly once on release (`mode: "commit"`).
    const skipArchPreview =
      isPreview &&
      prevSource === nextFrame.sourceId &&
      prevCount === nextFrame.agentCount;
    const rebuiltStructure = skipArchPreview
      ? false
      : arch.rebuild(graph, nextFrame, state.view, state.policyMetric);
    if (episodeCues) syncEpisodeRings();
    if (directorStageFx.isActive() || explicitDirectorFx || episodeCues?.directorFx) {
      directorStageFx.rebuild();
    }
    if (!skipArchPreview && nextStructSig.length > 0) {
      lastStructureSig = nextStructSig;
    }
    if (rebuiltStructure && state.selectedBuilding) {
      syncResolvedSelectedBuilding();
    } else {
      arch.setSelectedBuilding(state.selectedBuilding ?? null);
    }
    syncPhotoModeHidden();
    applyCityThemeOverride(nextFrame.cityTheme);
    // Sprint 6 Round 2 (P4): Kick async shader compile for newly populated `arch.group` meshes right after
    // `arch.rebuild` inside the first `setFrame` so GPU compilation overlaps `motion.rebuild`, riverfront,
    // living, ships, agents, and stage sync!
    if (isFirstSetFrame && !isPreview) {
      kickEarlyCompileObjects(
        collectCompileTargets([arch.group], {
          includeHidden: false,
          includeEmpty: false,
        }),
      );
    }
    const skyline = arch.getSkylineBounds();
    if (skyline.maxHeight > 18 && !advancing && !isPreview) {
      const neededFar = clamp(Math.max(camera.far, 5600), 5600, 9600);
      if (Math.abs(camera.far - neededFar) > 1) {
        camera.far = neededFar;
        camera.updateProjectionMatrix();
      }
      lastShadowDist = -1;
      syncSunPositionForTarget();
      shadowDirty = true;
    }
    motion.setHoveredHex(null, null);
    arch.setHoveredBuilding(null);
    motion.setLevelPreviewOverride(activeLevelOverride);
    // §6.2: Preview path skips `motion.rebuild` completely; commit runs full rebuild once on release!
    if (isPreview) {
      markFrameDirty();
      lastBuildMs = Math.round((performance.now() - buildT0) * 10) / 10;
      recordScrubBuild(lastBuildMs);
      return;
    }
    const switchedRun = prevSource !== undefined && prevSource !== nextFrame.sourceId;
    const deferWorld = switchedRun && clockMode === "wall" && renderTier === "interactive" && !renderPaused;
    // A follow-up that never ran leaves the waterfront and particles behind: this frame rebuilds them.
    const worldStale = followupWorld !== null;
    followupWorld = null;
    // Tutorial checkpoints need this day’s trips, even when only two days apart.
    motion.rebuild(graph, nextFrame, state, arch.getEconomicBuildingAnchors(), shellElForAtmosphere?.dataset.screen === "tutorial");
    districtStudy.rebuild(nextFrame,graph);
    syncRoadsToMotion();
    // Only rebuild living-city VFX anchors when structural architecture or run actually changes (ZERO day-to-day smoke/lantern pop!)
    const newLots = worldStale || rebuiltStructure || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount;
    const cityGraph = graph;
    let rebuildWaterfront: (() => void) | null = null;
    if (!nextFrame.isSynthetic && !galleryMode) {
      const stage=settlementStage(nextFrame.totalBuildings);
      const frontierBucket=nextFrame.totalBuildings < 80 ? 0 : 1;
      let loads = 0;
      const carts = nextFrame.carts;
      for (let i = 0; i < carts.length; i++) {
        const t = carts[i]!;
        if (t.toKind === "harbor" || t.fromSeat === "harbor") loads++;
      }
      // Track real cumulative harbor trades per run sourceId so Day 1 starts genuinely humble (Stage 0)
      // while Day 100 direct jumps reflect mature port volume cleanly (#969 #2).
      const prevHt = (scene.userData as { _harborTrades?: { sourceId: string; byDay: Map<number, number> } })._harborTrades;
      const htState = prevHt && prevHt.sourceId === nextFrame.sourceId
        ? prevHt
        : { sourceId: nextFrame.sourceId, byDay: new Map<number, number>() };
      (scene.userData as { _harborTrades?: { sourceId: string; byDay: Map<number, number> } })._harborTrades = htState;
      htState.byDay.set(nextFrame.day, loads);
      let cumulativeHarborTrades = 0;
      for (const [d, cnt] of htState.byDay) {
        if (d <= nextFrame.day) cumulativeHarborTrades += cnt;
      }
      if (nextFrame.day >= 20 && htState.byDay.size < Math.min(5, nextFrame.day)) {
        cumulativeHarborTrades = Math.max(cumulativeHarborTrades, Math.round(loads * nextFrame.day * 0.45));
      }
      riverfront.setHarborTradeStage?.(harborTradeStageFromCount(cumulativeHarborTrades));
      const reroute = newLots || stage!==lastStage || frontierBucket!==lastFrontierBucket;
      rebuildWaterfront = () => {
        riverfront.rebuild(cityGraph,reroute ? arch.getBuildingRoadFootprints() : null,motion.getAvenueLights(),stage,loads,
          arch.getHarborBerthAnchor(),activeLevelOverride ?? nextFrame.cityTierLevel ?? nextFrame.castle.level,
          state.playing && nextFrame.day < nextFrame.totalDays, nextFrame.totalBuildings, arch.getHarborPharosWorldPos(), arch.hasForumTheatre());
        if (riverfrontStageDecorHidden) {
          enforceRiverfrontStageDecorHidden();
        }
      };
      living.setProsperity?.(stage, loads);
      lastStage=stage;
      lastFrontierBucket=frontierBucket;
    }
    const rebuildWorld = () => {
      rebuildWaterfront?.();
      if (newLots) {
        living.rebuild(cityGraph, arch.getEconomicBuildingAnchors(), arch.getDecorAnchors());
        living.setSteampunkSteamAnchors(arch.getSteampunkSteamAnchors());
      }
    };
    if (!deferWorld) rebuildWorld();
    if (prevSource !== nextFrame.sourceId) {
      leaderBannerGroup.visible = false;
      leaderBannerSeat = null;
      leaderBannerUnfurlSec = -1;
      clearCompletionPulses();
    } else if (prevFrameForEvents && (nextFrame.day < prevFrameForEvents.day || nextFrame.day - prevFrameForEvents.day > 2)) {
      clearCompletionPulses();
    } else if (advancing && prevFrameForEvents && !prefersReducedMotion() && (state.view === "city" || state.splitCompare) && !galleryMode) {
      const completedEvents = detectCivicCompletionEvents(prevFrameForEvents, nextFrame);
      if (completedEvents.length > 0) {
        triggerCivicCompletionPulses(completedEvents);
      }
    }
    syncMindLightSlots();
    harborShips.setFrame(
      nextFrame,
      arch.getHarborBerthAnchor(),
      graph.bridges.map((b) => b.z),
    );
    harborShips.setMachineEraVisual(machineEraState);
    if (machineEraState.active) {
      living.setMachineEraVisual(machineEraState, arch.getAct2StackAnchors());
    }
    actorsDirty=true;
    agentChars.sync(nextFrame, arch.getDistrictPlazaAnchors(), state.selectedSeat);
    const castleAnchor = getCastleAnchor();
    const harborPos = getHarborWorldPos();
    stageController.syncFrame(
      nextFrame,
      state.selectedSeat,
      machineEraState.active,
      castleAnchor ? { x: castleAnchor.pos[0], y: castleAnchor.pos[1], z: castleAnchor.pos[2] } : null,
      harborPos,
    );
    // Skip redundant heavy applyVisualView work when only day/frame changed and view/split/context hasn't changed!
    const viewSig = `${state.view}|${state.splitCompare ? 1 : 0}|${state.policyMetric}|${state.showAgentPawns ?? 1}|${state.tradeProducerGood ?? ""}|${state.tradeGood ?? ""}|${state.selectedSeat ?? ""}|${state.cartFilter ?? ""}|${state.signalFilter ?? ""}|${state.showTrafficInAnalysis ?? 0}|${state.layers ? JSON.stringify(state.layers) : ""}`;
    if (viewSig !== lastAppliedViewSig) {
      lastAppliedViewSig = viewSig;
      applyVisualView(state.view, state.view);
    } else if (showsColumns(state) || (state.view === "custom" && (state.layers ?? defaults).citadel)) {
      score.update(nextFrame, state, arch.scoreSites(), scoreUpdateOptions());
    }
    applyMachineEraLighting();
    if(advancing && rebuiltStructure){
      followupSun=true;
    } else if (rebuiltStructure || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      if (renderTier === "interactive" && isRapidScrub && clockMode === "wall") {
        if (scrubShadowTimer !== null) clearTimeout(scrubShadowTimer);
        scrubShadowTimer = setTimeout(() => {
          scrubShadowTimer = null;
          if (disposed || renderTier !== "interactive") return;
          shadowDirty = true;
          markFrameDirty();
        }, 90);
      } else {
        clearScrubShadowTimer();
        shadowDirty = true;
      }
    }
    if (deferWorld) {
      followupWorld = () => {
        if (disposed || graph !== cityGraph) return;
        rebuildWorld();
        if (machineEraState.active) living.setMachineEraVisual(machineEraState, arch.getAct2StackAnchors());
        // The new city may be larger or smaller than the last: refit and re-bake even if the camera rests.
        lighting.setShadowExtent(desiredShadowExtent());
        syncSunPositionForTarget();
        shadowDirty = true;
      };
    }

    if (!hasInitialCameraFramed || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      const restorePose = !hasInitialCameraFramed && initialPose?.length === 6 &&
        initialPose.every(n=>Number.isFinite(n) && Math.abs(n)<4000) && initialPose[1]! > initialPose[4]!;
      hasInitialCameraFramed = true;
      if (galleryMode) {
        desiredTarget.set(0, 0, 0);
        target.set(0, 0, 0);
        desiredDist = dist = galleryMode === "assets" ? 132 : 92;
        desiredPitch = pitch = 0.58;
        desiredYaw = yaw = 0.52;
        syncCameraFromSpherical();
      } else if (restorePose && initialPose) {
        setCameraPose([initialPose[0]!,initialPose[1]!,initialPose[2]!],[initialPose[3]!,initialPose[4]!,initialPose[5]!]);
      } else if (isFirstSetFrame && initialHome && state.view === "city" && !state.splitCompare) {
        if (landingSky && !valley && !search.has("sky")) {
          void directShot(homeShot(getCastleAnchor()?.pos, innerWidth < 768));
        } else if (search.has("sky") || valley) applyCameraPreset("seafront", true);
        else beginDawnMatchCut();
      } else if (showsColumns(state)) {
        frameColumns();
      } else if (state.zoom === "district" && !nextFrame.isSynthetic && state.view === "city" &&
        !state.splitCompare && !new URLSearchParams(location.search).has("zoom") && camera.aspect > 1.15) {
        // Establish the two city landmarks on opposite sides of the
        // frame. Keep the four seeded forum sites and portrait crops safe.
        const { cx, cz } = graph.castleForum;
        const port = graph.harborPos;
        const span = Math.hypot(cx-port.x,cz-port.z);
        const direction = cx < port.x ? 1 : -1;
        const tx = (cx+port.x)*0.5 + direction*12;
        const tz = (cz+port.z)*0.5 + 15;
        const scale = clamp(Math.max(1,span/85) * Math.max(1,1.53/camera.aspect),1,1.7);
        if (nextFrame.totalBuildings<1200)
          setCameraPose([tx+47*scale*direction,83*scale,tz+107*scale],[tx,2,tz-7]);
        else setCameraPose([tx+62*scale*direction,4+39*scale,tz+86*scale],[tx,4,tz]);
      } else {
        applyCameraPreset(state.zoom, true);
      }
      // The dirty frame below schedules the first visible draw. Compiling even
      // culled materials and rendering two throwaway passes blocked the UI
      // before a new city could be inspected, including behind opaque dialogs.
      fpsAccum = 0;
      fpsFrames = 0;
      currentFps = 0;
      lastTs = performance.now();
    }
    aqueductVisDirty = true;
    overlaysDirty = false;
    markCurtainTargetsDirty(true, true);
    markFrameDirty();
    emitProjectedLabels();
    emitSpeechBubbles();
    lastBuildMs = Math.round((performance.now() - buildT0) * 10) / 10;
    recordScrubBuild(lastBuildMs);
    if (isFirstSetFrame) {
      try { performance.mark?.("eridu:setFrameDone"); } catch { /* ignore */ }
      markBootPhase("setFrameEnd");
      callbacks.onBootProgress?.(
        0.78,
        "Raising the city",
        `Day ${nextFrame.day} · ${nextFrame.agentCount} agents · ${nextFrame.totalBuildings.toLocaleString()} buildings`,
        "city",
        1.0,
      );
      startBootCompileAsyncProgress();
    } else if (prevSource && prevSource !== nextFrame.sourceId) {
      // Sprint 5 (W5): Run switch keeps previous city crisp (zero canvas opacity dip; coral hairline stays).
      finishRunSwitch();
    }
    callbacks.onTelemetry?.(currentTelemetry());
  }

  function updateState(nextState: ObservatoryState) {
    if (journey && ((journey.ship===null && nextState.selectedCartId !== journey.id) || nextState.playing ||
      nextState.view !== state.view || nextState.splitCompare || nextState.day !== state.day)) stopJourney(false);
    const prev = state;
    state = { ...nextState };
    if (state.view !== "city" || state.splitCompare) cancelDawnMatchCut();
    markFrameDirty();

    if (prev.zoom !== state.zoom) {
      applyCameraPreset(state.zoom, false);
    }
    if (prev.selectedBuilding !== state.selectedBuilding) {
      arch.setSelectedBuilding(state.selectedBuilding ?? null);
    }
    if (prev.showAgentPawns !== state.showAgentPawns) {
      arch.setShowAgentPawns(state.showAgentPawns ?? true);
      syncLivingCityView();
    }
    if (prev.showTrafficInAnalysis !== state.showTrafficInAnalysis) {
      motion.setAnalysisTrafficHidden(
        !state.splitCompare &&
          (state.view === "signals" || state.view === "policies") &&
          !(state.showTrafficInAnalysis ?? false),
      );
    }
    const producerChanged = prev.tradeProducerGood !== state.tradeProducerGood;
    if (producerChanged) {
      arch.setTradeProducerGood(state.tradeProducerGood ?? "none");
    }
    // Studio & Settings: Render Distance / Atmosphere / Cinematic Lens / Living City (all optional, backward compatible).
    if(prev.graphics!==state.graphics)applyGraphics(normalizeGraphics(state.graphics));
    if (state.renderDistance !== undefined && state.renderDistance !== renderDistancePreset) {
      applyRenderDistance(state.renderDistance);
    }
    if (state.architecturalStyle !== undefined && state.architecturalStyle !== activeArchitecturalStyle) {
      applyArchitecturalStyle(state.architecturalStyle);
    }
    const nextCross = state.crossStyleStack ?? null;
    const crossChanged =
      (nextCross === null) !== (activeCrossStyleStack === null) ||
      (nextCross !== null &&
        activeCrossStyleStack !== null &&
        (nextCross.base !== activeCrossStyleStack.base ||
          nextCross.body !== activeCrossStyleStack.body ||
          nextCross.crown !== activeCrossStyleStack.crown));
    if (crossChanged) {
      applyCrossStyleStack(nextCross);
    }
    if (state.roadAppearance !== undefined && state.roadAppearance !== activeRoadAppearance) {
      applyRoadAppearance(state.roadAppearance);
    }
    const nextLvl =
      typeof state.levelPreviewOverride === "number" && Number.isFinite(state.levelPreviewOverride)
        ? Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(state.levelPreviewOverride)))
        : null;
    if (nextLvl !== activeLevelOverride) {
      applyLevelPreviewOverride(nextLvl);
    }
    const atmosphereChanged = state.atmospherePreset !== undefined &&
      resolveAtmospherePreset(state.atmospherePreset) !== resolveAtmospherePreset(prev.atmospherePreset);
    const lensChanged = state.cinematicLens !== undefined && state.cinematicLens !== cinematicLensOn;
    const livingChanged = state.livingCity !== undefined && state.livingCity !== livingCityOn;
    if (lensChanged) cinematicLensOn = Boolean(state.cinematicLens);
    if (livingChanged) livingCityOn = Boolean(state.livingCity);
    if (atmosphereChanged) {
      cancelDawnMatchCut();
      applyAtmospherePreset(state.atmospherePreset!);
    } else if (lensChanged || livingChanged) {
      syncLivingCityView();
    }
    if (state.stageFlows !== undefined && state.stageFlows !== prev.stageFlows) {
      stageController.setStageFlows(state.stageFlows);
      markCurtainTargetsDirty(false, true);
    }
    if (prev.splitCompare !== state.splitCompare) {
      applyCameraRailOffset();
      syncCurtainSplitBeforeStep();
      markCurtainTargetsDirty(true, true);
    } else if (prev.splitRatio !== state.splitRatio) {
      syncCurtainSplitBeforeStep();
    }
    const needsFullVisualRebuild =
      prev.view !== state.view || prev.layers !== state.layers ||
      prev.policyMetric !== state.policyMetric ||
      prev.splitCompare !== state.splitCompare ||
      (producerChanged && state.view === "trade");
    const needsOverlayOnly =
      prev.selectedSeat !== state.selectedSeat ||
      prev.selectedPolicyId !== state.selectedPolicyId ||
      prev.selectedCartId !== state.selectedCartId ||
      prev.cartFilter !== state.cartFilter ||
      prev.tradePathMode !== state.tradePathMode ||
      prev.tradeGood !== state.tradeGood ||
      prev.signalFilter !== state.signalFilter ||
      prev.signalChannels !== state.signalChannels;

    if (needsFullVisualRebuild) {
      // Pure lens/view switches do NOT move buildings — avoid forcing a full directional shadow-map re-bake on every lens click (G-P8)!
      if (prev.splitCompare !== state.splitCompare) shadowDirty = true;
      markCurtainTargetsDirty(true, true);
      applyVisualView(state.view);
      if(!showsColumns(prev) && showsColumns(state) && !state.splitCompare &&
        prev.view!=="custom" && prev.view!=="score")frameColumns();
      applyMachineEraLighting();
      if (clockMode === "fixed" && graph && frame) {
        renderFrame();
      }
    } else if (needsOverlayOnly) {
      // Fast `<1ms` overlay + route-house-tint refresh (recolors Origin/Destination/Hub houses without geometry rebuild!)
      markCurtainTargetsDirty(false, true);
      const activeOverlayView: InfoView = state.splitCompare && state.view === "city" ? "policies" : state.view;
      arch.setRouteContext({
        tradeGood: state.tradeGood,
        selectedSeat: state.selectedSeat,
        cartFilter: state.cartFilter ?? "all",
        signalFilter: state.signalFilter ?? "all",
      });
      motion.updateOverlay(state, activeOverlayView);
      markFrameDirty();
    }
    if (prev.selectedSeat !== state.selectedSeat && frame) {
      actorsDirty=true;
      agentChars.sync(frame, arch.getDistrictPlazaAnchors(), state.selectedSeat);
    }
    if (state.hideHud !== undefined && Boolean(state.hideHud) !== hideHudMode) {
      hideHudMode = Boolean(state.hideHud);
    }
    if (
      prev.cinema !== state.cinema ||
      Boolean(prev.hideHud) !== hideHudMode
    ) {
      syncPhotoModeHidden();
    }
    if (state.cinema || hideHudMode || prev.view !== state.view || (prev.splitCompare && !state.splitCompare)) {
      motion.setHoveredHex(null, null);
      arch.setHoveredBuilding(null);
      clearPinnedOverlayArc();
    } else if (needsOverlayOnly) {
      syncPinnedOverlayArcProjection();
    }
    if (
      prev.layers !== state.layers || prev.splitRatio !== state.splitRatio ||
      prev.showLabels !== state.showLabels ||
      prev.showSpeechBubbles !== state.showSpeechBubbles ||
      prev.cinema !== state.cinema ||
      Boolean(prev.hideHud) !== hideHudMode ||
      prev.view !== state.view ||
      prev.selectedSeat !== state.selectedSeat
    ) {
      overlaysDirty = false;
      emitProjectedLabels();
      emitSpeechBubbles();
    }
  }

  function captureDataUrl(): string | null {
    try {
      renderFrame();
      const lensActive = state.view !== "city" || Boolean(state.splitCompare);
      const inkCanvas = lensActive ? stageController.getInkCanvas() : null;
      if (inkCanvas && inkCanvas.width > 0 && inkCanvas.height > 0 && typeof document !== "undefined") {
        const composite = document.createElement("canvas");
        composite.width = canvas.width;
        composite.height = canvas.height;
        const ctx = composite.getContext("2d");
        if (ctx) {
          ctx.drawImage(canvas, 0, 0, composite.width, composite.height);
          ctx.drawImage(inkCanvas, 0, 0, composite.width, composite.height);
          return composite.toDataURL("image/png");
        }
      }
      return canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  function captureSnapshotPng(): string | null {
    return captureDataUrl();
  }

  function pickBuildingAt(ndcX: number, ndcY: number): SelectedBuilding | null {
    _ndc.set(ndcX, ndcY);
    _raycaster.setFromCamera(_ndc, camera);
    const hit = arch.pickBuilding(_raycaster.ray);
    arch.setSelectedBuilding(hit);
    markFrameDirty();
    callbacks.onSelectBuilding?.(hit);
    return hit;
  }

  function getSampleBuildingScreenPos(): { x: number; y: number; building: SelectedBuilding } | null {
    const candidates = arch.getClickableBuildings();
    const rect = canvas.getBoundingClientRect();
    let best: { x: number; y: number; building: SelectedBuilding; score: number } | null = null;
    for (let i = 0; i < candidates.length; i++) {
      const building = candidates[i]!;
      _proj.set(building.worldPos[0], building.worldPos[1] + 2.2, building.worldPos[2]).project(camera);
      if (_proj.z < -1 || _proj.z > 1) continue;
      if (Math.abs(_proj.x) > 0.78 || Math.abs(_proj.y) > 0.70) continue;
      const centerDist = Math.hypot(_proj.x, _proj.y);
      const priorityBonus =
        building.tierLabel.includes("Citadel") || building.tierLabel.includes("Megacomplex")
          ? 0.0
          : building.role === "guild hall"
            ? 0.25
            : building.kind === "castle"
              ? 0.45
              : 0.6;
      const score = centerDist + priorityBonus;
      if (!best || score < best.score) {
        const x = Math.round(rect.left + (_proj.x * 0.5 + 0.5) * rect.width);
        const y = Math.round(rect.top + (-_proj.y * 0.5 + 0.5) * rect.height);
        best = { x, y, building, score };
      }
    }
    if (best) return { x: best.x, y: best.y, building: best.building };
    // Fallback if nothing strictly centered in frustum
    const building = arch.getSampleClickableBuilding();
    if (!building) return null;
    _proj.set(building.worldPos[0], building.worldPos[1] + 2.2, building.worldPos[2]).project(camera);
    if (_proj.z < -1 || _proj.z > 1) return null;
    const x = Math.round(rect.left + (_proj.x * 0.5 + 0.5) * rect.width);
    const y = Math.round(rect.top + (-_proj.y * 0.5 + 0.5) * rect.height);
    return { x, y, building };
  }

  // Register window.__ERIDU_PROTO__ synchronously before returning so index.tsx can hook setState!
  // Public Studio setters keep `state` in sync and echo a patch so the HUD Settings panel reflects the live value.
  function publicSetRenderDistance(preset: RenderDistancePreset) {
    state = { ...state, renderDistance: preset };
    applyRenderDistance(preset);
    callbacks.onStatePatch?.({ renderDistance: renderDistancePreset });
  }
  function publicSetAtmospherePreset(preset: AtmospherePreset) {
    cancelDawnMatchCut();
    const prevId = resolveAtmospherePreset(state.atmospherePreset ?? "golden_harbor");
    const id = resolveAtmospherePreset(preset);
    const patch = { atmospherePreset: id };
    state = { ...state, ...patch };
    gpuBudgetMonitor.beginPresetSwitch(prevId, id, renderer.info.programs?.length ?? 0);
    applyAtmospherePreset(id);
    gpuBudgetMonitor.endPresetSwitch(renderer.info.programs?.length ?? 0);
    gpuBudgetMonitor.publishToGlobal();
    callbacks.onStatePatch?.(patch);
  }

  const atmosphereControls = {
    beginDawnMatchCut,
    setCloudCoverage(coverage?: number) {
      lighting.setCloudCoverage(coverage);
      markFrameDirty();
    },
    setHaze(haze?: number) {
      lighting.setHaze(haze);
      markFrameDirty();
    },
    setFirstLight(amount: number) {
      lighting.setFirstLight(amount);
      markFrameDirty();
    },
    setDawnLutPreset(id: DawnLutId | null) {
      lighting.setDawnLutPreset(id);
      markFrameDirty();
    },
  };
  function publicSetCinematicLens(enabled: boolean) {
    state = { ...state, cinematicLens: enabled };
    setCinematicLens(enabled);
    callbacks.onStatePatch?.({ cinematicLens: enabled });
  }
  function publicSetLivingCity(enabled: boolean) {
    state = { ...state, livingCity: enabled };
    setLivingCityEnabled(enabled);
    callbacks.onStatePatch?.({ livingCity: enabled });
  }
  function publicSetArchitecturalStyle(style: ArchitecturalStyleId) {
    state = { ...state, architecturalStyle: style };
    applyArchitecturalStyle(style);
    callbacks.onStatePatch?.({ architecturalStyle: style });
  }
  function publicSetCrossStyleStack(stack: CrossStyleStack | null) {
    const clean = stack ? { base: stack.base, body: stack.body, crown: stack.crown } : null;
    state = { ...state, crossStyleStack: clean };
    applyCrossStyleStack(clean);
    callbacks.onStatePatch?.({ crossStyleStack: clean });
  }
  function publicSetRoadAppearance(road: RoadAppearanceId) {
    state = { ...state, roadAppearance: road };
    applyRoadAppearance(road);
    callbacks.onStatePatch?.({ roadAppearance: road });
  }
  function publicSetLevelPreviewOverride(level: number | null) {
    const next =
      typeof level === "number" && Number.isFinite(level)
        ? Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)))
        : null;
    state = { ...state, levelPreviewOverride: next };
    applyLevelPreviewOverride(next);
    callbacks.onStatePatch?.({ levelPreviewOverride: next });
  }
  const protoApi = {
    ...atmosphereControls,
    setState: (patch: Partial<ObservatoryState>) => {
      updateState({ ...state, ...patch });
    },
    getState: () => ({ ...state }),
    getFrame: () => frame,
    getTelemetry: () => currentTelemetry(),
    getRuns: () => callbacks.getRuns?.() ?? [],
    focusSeat: (seat: string) => focusSeat(seat),
    focusBuilding: (worldPos: readonly [number, number, number], radius?: number) => focusBuilding(worldPos, radius),
    locateSite: (query: LocateSiteQuery) => locateSite(query),
    setAutoCamera: (enabled: boolean, opts?: { feedDriven?: boolean }) => setAutoCamera(enabled, opts),
    isAutoCameraEnabled: () => autoCameraEnabled,
    focusChronicleEvent: (ev: ChronicleCameraFocus) => focusChronicleEvent(ev),
    setHideHud: (hidden: boolean) => setHideHud(hidden),
    setCameraPreset: (preset: ShowcaseCameraPreset) => applyCameraPreset(preset, true),
    getCameraPresets: (): ShowcaseCameraPreset[] => [
      "overview", "harbor", "street_promenade", "citadel", "industrial", "monuments", "follow_caravan", "countryside",
      "street", "street_close", "forum_plaza", "suburbs", "skyline", "royal_bridge", "seafront", "offshore",
      "isometric", "macro", "district", "hero", "free_orbit",
    ],
    setCameraPose: (pos: [number, number, number], tgt: [number, number, number], fovDeg?: number) => setCameraPose(pos, tgt, fovDeg),
    getCameraPose: () => [...camera.position.toArray(), ...target.toArray()],
    setPausedRender,
    captureDataUrl,
    getActiveCarts: () => motion.getActiveCarts(),
    getActiveWalkers: () => motion.getActiveWalkers(),
    getCompletedCartTrips: () => motion.getCompletedCartTrips(),
    pickBuildingAt,
    getSampleBuildingScreenPos,
    getClickableBuildings: () => arch.getClickableBuildings(),
    awaitPrefetch: (day: number) => awaitPrefetchDay(frame?.sourceId ?? state.sourceId, day),
    getLastBuildMs: () => lastBuildMs,
    getRisingLotCount: () => arch.getRisingLotCount(),
    getRisingLotDebug: () => arch.getRisingLotDebug(),
    getBuildingScaleRatio: () => arch.getBuildingScaleRatio(),
    getAqueductVisibility: () => liveAqueductVisibility(),
    getDebugSceneInfo: () => ({
      aqueductVisibility: liveAqueductVisibility(),
      ...arch.getDebugVisibility(),
      cameraAltitude: Math.round(camera.position.y * 10) / 10,
      maxPolarAngle: MAX_POLAR_ANGLE,
      lutEnabled: lighting.isLutEnabled(),
      loadedSkyboxes: lighting.getLoadedSkyboxes(),
      activeShips: harborShips.getActiveShipCount(),
      dockedShips: harborShips.getDockedShipCount(),
      drawCalls: lastSceneDrawCalls,
      triangles: lastSceneTriangles,
      programs: Array.isArray((renderer.info as unknown as { programs?: unknown[] }).programs)
        ? (renderer.info as unknown as { programs: unknown[] }).programs.length
        : 0,
      programCount: Array.isArray((renderer.info as unknown as { programs?: unknown[] }).programs)
        ? (renderer.info as unknown as { programs: unknown[] }).programs.length
        : 0,
      overlayDrawCount: stageController.getOverlayDrawCount(),
      renderCount,
      idleSkippedFrames,
      pickableOverlayArcs: motion.getPickableOverlayArcCount(),
      triStats: arch.getTriangleStats(),
      gpuRenderer: (() => {
        const gl = renderer.getContext();
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "") : "unknown";
      })(),
    }),
    setMachineEraVisual,
    setRenderDistance: (preset: RenderDistancePreset) => publicSetRenderDistance(preset),
    setAtmospherePreset: (preset: AtmospherePreset) => publicSetAtmospherePreset(preset),
    setTimeOfDay: (preset: AtmospherePreset) => publicSetAtmospherePreset(preset),
    setCinematicLens: (enabled: boolean) => publicSetCinematicLens(enabled),
    setLivingCityEnabled: (enabled: boolean) => publicSetLivingCity(enabled),
    setArchitecturalStyle: (style: ArchitecturalStyleId) => publicSetArchitecturalStyle(style),
    setCrossStyleStack: (stack: CrossStyleStack | null) => publicSetCrossStyleStack(stack),
    setRoadAppearance: (road: RoadAppearanceId) => publicSetRoadAppearance(road),
    setLevelPreviewOverride: (level: number | null) => publicSetLevelPreviewOverride(level),
    setHudSafeInsets,
    getHudSafeInsets: () => ({ ...hudSafeInsets }),
    getRenderSettings: () => ({ ...getRenderSettings(), atmospherePreset }),
    getLivingCityStats: () => ({ ...living.getStats() }) as Record<string, unknown>,
    directShot,
    onUserCameraInput,
    getGuideAnchor, trackGuide, selectGuide,
    getSeatAnchor,
    getCastleAnchor,
    getMonumentAnchor,
    setAmbientMotion,
    setEpisodeStageCues,
    setDirectorStageFx,
    getEconomicBuildingAnchor,
    setInferenceState,
    flourish,
    triggerPolicyFirePulse: (
      target: string | { fromSeat: string; toSeat?: string; good?: string },
      opts?: { durationMs?: number; reducedMotion?: boolean },
    ) => {
      const n = (
        motion as {
          triggerPolicyFirePulse?: (
            t: string | { fromSeat: string; toSeat?: string; good?: string },
            o?: { durationMs?: number; reducedMotion?: boolean },
          ) => number;
        }
      ).triggerPolicyFirePulse?.(target, opts) ?? 0;
      if (n > 0) markFrameDirty();
      return n;
    },
    getFrameTimeStats,
    setRenderTier,
    getRenderTier,
    setClockMode,
    setDayProgress,
    advanceFixedStep,
    setCinemaClock,
    stepCinemaFrame,
    isFrameReady,
    precompileViews,
    setDayLoadInFlight,
    resolveAnchor,
    setFocusSeats,
    setCurtainSplit,
    setCurtainSplitLive,
    getScoreScale,
    setViewOffsetPx,
    setStageMode: (mode: StageMode, immediate?: boolean) => {
      actorsDirty = true;
      // Preserve non-City survey plate lenses (`signals`, `trade`, `awake`, `score`, `custom`) when a caller maps them to legacy StageMode `"city"`.
      const targetView: InfoView =
        mode === "city" &&
        state.view !== "city" &&
        state.view !== "agents" &&
        state.view !== "policies"
          ? state.view
          : mode;
      stageController.setView(targetView, immediate);
      markFrameDirty();
    },
    setStageFlows: (flows: Partial<StageFlowConfig>) => {
      stageController.setStageFlows(flows);
      markFrameDirty();
    },
    getStageState: () => stageController.getStageState(),
    getLensStats: () => stageController.getLensStats(),
    isStageSettled: () => stageController.isSettled(),
    frameSeats,
    getAvailableMapWidthPx,
    getCurtainSplitPx,
    setHighlightedMessageId: (messageId: string | null) => {
      stageController.setHighlightedMessageId(messageId);
      markFrameDirty();
    },
    setHighlightedPolicyId: (policyId: string | null) => {
      stageController.setHighlightedPolicyId(policyId);
      markFrameDirty();
    },
    setPolicyFocus: (seat: string | null, policyId?: string | null) => {
      stageController.setPolicyFocus(seat, policyId);
      markFrameDirty();
    },
    projectSeatToScreen,
    getPlacedWonders: () => arch.getPlacedWonders(),
    auditStageCoverage: runStageCoverageAudit,
    getPerfMetrics,
  };
  window.__ERIDU_PROTO__ = protoApi;

  // Sprint 5 (§1.1 + §6.5): QA-only per-frame moving luminance flash sampler + 500ms idle sampler behind `?qa=1`.
  let qaFlashTimer: ReturnType<typeof setInterval> | null = null;
  let qaContextLostCount = 0;
  let qaLastContextLostTsMs: number | null = null;
  let qaSampleCtx: CanvasRenderingContext2D | null = null;
  let qaFlashLog: Array<Record<string, unknown>> | null = null;
  let qaPrevLuma2: number | null = null;
  let qaPrevLuma1: number | null = null;
  let qaFrameSampleCount = 0;
  const onWebglContextLost = () => {
    qaContextLostCount++;
    qaLastContextLostTsMs = Math.round(performance.now());
  };
  function sampleQaFrameLuminance(source: "frame" | "interval"): void {
    if (!qaSampleCtx || !qaFlashLog || disposed || canvas.width <= 0 || canvas.height <= 0) return;
    try {
      qaSampleCtx.drawImage(canvas, 0, 0, 16, 16);
      const pixels = qaSampleCtx.getImageData(0, 0, 16, 16).data;
      let sum = 0;
      const count = 16 * 16;
      for (let i = 0; i < pixels.length; i += 4) {
        sum += 0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;
      }
      const meanLuma = Math.round((sum / count) * 100) / 100;
      if (source === "frame") {
        qaFrameSampleCount++;
        const perfBag = (window as unknown as { __ERIDU_PERF__?: Record<string, unknown> }).__ERIDU_PERF__;
        if (perfBag) perfBag.qaFrameSampleCount = qaFrameSampleCount;
        if (qaPrevLuma2 !== null && qaPrevLuma1 !== null) {
          const dPrev = Math.abs(qaPrevLuma1 - qaPrevLuma2);
          const dNext = Math.abs(qaPrevLuma1 - meanLuma);
          if (dPrev > 12 && dNext > 12) {
            qaFlashLog.push({
              kind: "spike",
              tsMs: Math.round(performance.now()),
              meanLuma: qaPrevLuma1,
              prevLuma: qaPrevLuma2,
              nextLuma: meanLuma,
              delta: Math.round(Math.min(dPrev, dNext) * 100) / 100,
              lens: state.view,
              day: frame?.day ?? null,
              lastLensTransition: lastLensTransitionMeta ? { ...lastLensTransitionMeta } : null,
              contextLostCount: qaContextLostCount,
              lastContextLostTsMs: qaLastContextLostTsMs,
            });
          }
        }
        qaPrevLuma2 = qaPrevLuma1;
        qaPrevLuma1 = meanLuma;
      }
      if (meanLuma > 225) {
        qaFlashLog.push({
          kind: "bright",
          source,
          tsMs: Math.round(performance.now()),
          meanLuma,
          lens: state.view,
          day: frame?.day ?? null,
          lastLensTransition: lastLensTransitionMeta ? { ...lastLensTransitionMeta } : null,
          contextLostCount: qaContextLostCount,
          lastContextLostTsMs: qaLastContextLostTsMs,
          arrivalEvents: getArrivalEvents(),
        });
      }
    } catch { /* ignore tainted/unavailable canvas readback */ }
  }
  function startQaFlashSamplerIfNeeded(): void {
    if (!qaModeEnabled || !qaSampleCtx || qaFlashTimer !== null || disposed) return;
    qaFlashTimer = setInterval(() => sampleQaFrameLuminance("interval"), 500);
  }
  if (qaModeEnabled && typeof document !== "undefined") {
    canvas.addEventListener("webglcontextlost", onWebglContextLost);
    const perfBag = ((window as unknown as { __ERIDU_PERF__?: Record<string, unknown> }).__ERIDU_PERF__ ??= {});
    qaFlashLog = [];
    perfBag.flashLog = qaFlashLog;
    perfBag.resizeLog = qaResizeLog;
    perfBag.qaFrameSampleCount = 0;
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = 16;
    sampleCanvas.height = 16;
    qaSampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    // Sprint 6 (F10): Do NOT start `qaFlashTimer` during mount — start strictly after `interactiveReady`!
  }

  syncCameraFromSpherical();
  coldBootMs = Math.round((performance.now() - bootT0) * 100) / 100;
  markBootPhase("mountEnd");
  rafId = requestAnimationFrame(tick);

  function dispose() {
    disposed = true;
    arrivalRevealUnsub();
    arrivalCompleteUnsub();
    if (prewarmFallbackTimer !== null) {
      clearTimeout(prewarmFallbackTimer);
      prewarmFallbackTimer = null;
    }
    if (postRevealDelayTimer !== null) {
      clearTimeout(postRevealDelayTimer);
      postRevealDelayTimer = null;
    }
    themeObserver?.disconnect();
    themeObserver = null;
    if (qaFlashTimer !== null) {
      clearInterval(qaFlashTimer);
      qaFlashTimer = null;
    }
    if (qaModeEnabled) {
      canvas.removeEventListener("webglcontextlost", onWebglContextLost);
    }
    clearScrubShadowTimer();
    if (deferredCoverageTimer !== null) {
      clearTimeout(deferredCoverageTimer);
      deferredCoverageTimer = null;
    }
    cancelDirectShot();
    userCameraInputListeners.clear();
    cancelAnimationFrame(rafId);
    ro.disconnect();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("contextmenu", onContextMenu);
    if (window.__ERIDU_PROTO__) delete window.__ERIDU_PROTO__;
    if (galleryGroup) scene.remove(galleryGroup);
    galleryGeoToDispose?.dispose();
    scene.remove(directorGroup);
    setEpisodeStageCues(null);
    setDirectorStageFx(null);
    scene.remove(directorStageFx.group);
    directorStageFx.dispose();
    scene.remove(episodeRings);
    episodeRingGeo.dispose();
    mindQuadGeo.dispose();
    mindInstGeo.dispose();
    completionInstGeo.dispose();
    mindLightMat.dispose();
    flourishRingGeo.dispose();
    flourishRingMat.dispose();
    flourishVeilGeo.dispose();
    flourishVeilMat.dispose();
    bannerStaffGeo.dispose();
    bannerStaffMat.dispose();
    bannerFinialGeo.dispose();
    bannerFinialMat.dispose();
    bannerClothGeo.dispose();
    bannerClothMat.dispose();
    arch.dispose();
    motion.dispose();
    living.dispose();
    spatialAmbient.dispose();
    riverfront.dispose();
    score.dispose();
    districtStudy.dispose();
    for (const actor of actors) actor.dispose();
    shadowDefer.dispose();
    stageController.dispose();
    harborShips.dispose();
    agentChars.dispose();
    disposeAssetRegistry(assets);
    lighting.dispose();
    mats.dispose();
    renderer.dispose();
  }

  return {
    updateState,
    setDistrictStudy,
    watchJourney,
    stopJourney,
    setFrame,
    async prepareFrame(next,imminent){
      if(graph && frame?.sourceId===next.sourceId && frame.agentCount===next.agentCount){
        if(imminent)arch.prepareLots(graph,next,state.view,state.policyMetric);
        await motion.prepareRoads(graph,next);
      }
    },
    focusSeat,
    focusBuilding,
    locateSite,
    setAutoCamera,
    isAutoCameraEnabled: () => autoCameraEnabled,
    focusChronicleEvent,
    setHideHud,
    setHudSafeInsets,
    clearPinnedOverlayArc,
    setCameraPreset: (preset) => applyCameraPreset(preset, false),
    setCameraPose,
    setWalkPose,
    getCameraPose: () => [...camera.position.toArray(),...target.toArray()],
    setPausedRender,
    setMachineEraVisual,
    setRunScaleScore(nextScore: number) {
      const clean = Number.isFinite(nextScore) && nextScore > 0 ? nextScore : 0;
      if (Math.abs(clean - runScaleScore) < 1e-3) return;
      runScaleScore = clean;
      if (frame && (showsColumns(state) || (state.layers ?? defaults).citadel) && (state.view === "score" || state.view === "custom")) {
        score.update(frame, state, arch.scoreSites(), scoreUpdateOptions());
        overlaysDirty = true;
        markFrameDirty();
      }
    },
    getBuildingScaleRatio: () => arch.getBuildingScaleRatio(),
    getRisingLotDebug: () => arch.getRisingLotDebug(),
    captureDataUrl,
    captureSnapshotPng,
    setRenderDistance: publicSetRenderDistance,
    ...atmosphereControls,
    setAtmospherePreset: publicSetAtmospherePreset,
    setTimeOfDay: publicSetAtmospherePreset,
    setCinematicLens: publicSetCinematicLens,
    setLivingCityEnabled: publicSetLivingCity,
    setArchitecturalStyle: publicSetArchitecturalStyle,
    setCrossStyleStack: publicSetCrossStyleStack,
    setRoadAppearance: publicSetRoadAppearance,
    setLevelPreviewOverride: publicSetLevelPreviewOverride,
    getRenderSettings,
    getLivingCityStats: () => living.getStats(),
    directShot,
    onUserCameraInput,
    getGuideAnchor, trackGuide, selectGuide,
    getSeatAnchor,
    getCastleAnchor,
    getMonumentAnchor,
    setAmbientMotion,
    setEpisodeStageCues,
    setDirectorStageFx,
    getEconomicBuildingAnchor,
    setInferenceState,
    flourish,
    triggerPolicyFirePulse: protoApi.triggerPolicyFirePulse,
    getFrameTimeStats,
    setRenderTier,
    getRenderTier,
    setClockMode,
    setDayProgress,
    advanceFixedStep,
    setCinemaClock,
    stepCinemaFrame,
    isFrameReady,
    precompileViews,
    setDayLoadInFlight,
    resolveAnchor,
    setFocusSeats,
    refreshShadows: () => {
      shadowDirty = true;
      markFrameDirty();
    },
    setCurtainSplit,
    setCurtainSplitLive,
    getScoreScale,
    setViewOffsetPx,
    setStageMode: protoApi.setStageMode,
    setStageFlows: protoApi.setStageFlows,
    getStageState: protoApi.getStageState,
    getLensStats: protoApi.getLensStats,
    isStageSettled: protoApi.isStageSettled,
    frameSeats,
    getAvailableMapWidthPx,
    getCurtainSplitPx,
    setHighlightedMessageId: protoApi.setHighlightedMessageId,
    setHighlightedPolicyId: protoApi.setHighlightedPolicyId,
    setPolicyFocus: protoApi.setPolicyFocus,
    projectSeatToScreen,
    getPlacedWonders: () => arch.getPlacedWonders(),
    auditStageCoverage: runStageCoverageAudit,
    getPerfMetrics,
    dispose,
  };
}
