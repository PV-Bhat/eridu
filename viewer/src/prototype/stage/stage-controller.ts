/**
 * OpenERiDU — Imperative Zero-React-Commit Stage Controller (`stage/stage-controller.ts`)
 *
 * Orchestrates the Survey Plate & Screen-Space Ink Overlay runtime with ZERO Preact commits
 * during transitions:
 *   - `StageTransitionMachine`: 420 ms reversible cubic ease-in-out survey plate choreography
 *     (`0.0` City, `1.0` all non-City lenses so lens-to-lens holds the plate cleanly).
 *   - `InkOverlayController`: single Canvas2D overlay (z-index 4, DPR <= 2, pointer-events: none)
 *     rendering Agents, Policies and Signals linework in crisp CSS pixels.
 *   - `SeatMedallionsController`: DOM `<button>` seat medallions, landmark pins & safe-area tags
 *     (z-index 5), observing `data-theme` on `.obs-shell`.
 *   - `StageNetworkTracker`: honest per-day message/board/queued-inbox index (`MAX_OVERVIEW_COMM_BUNDLES = 12`).
 *   - Legacy 3D stage layers (`tokens`, `ribbons`, `dials`) are kept compiling for compatibility
 *     but NEVER added to the Three.js scene (0 extra WebGL overlay draws!).
 */

import "./ink-overlay.css";
import {
  Group,
  InstancedMesh,
  Mesh,
  Object3D,
  Ray,
  Vector3,
  type Material,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from "three";
import {
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type HudSafeInsets,
  type InfoView,
  type LensStats,
  type ObservatoryState,
  type ResearchDayFrame,
  type StageFlowConfig,
  type StageMode,
  type StageState,
} from "../types";
import type { CityArchitecture } from "../architecture";
import type { LightingAndPost, ObservatoryMaterials } from "../materials";
import type { CityMotionAndOverlays, OverlayArcPickInfo } from "../motion";
import type { CityRoadGraph } from "../grid";
import type { AgentCharacters3DSystem } from "../agent-characters-3d";
import type { SignalChannelFilterMap, SignalFilterMode } from "../trade-pipelines";
import {
  createAgentTokens,
  type AgentTokensSystem,
  type TokenAnchor,
} from "./agent-tokens";
import { createDayLoopClock, DEFAULT_DAY_LOOP_DURATION_SEC, type DayLoopClock } from "./day-loop";
import {
  createMessageRibbonsLayer,
  type MessageRibbonPickInfo,
  type MessageRibbonsLayer,
} from "./message-ribbons";
import {
  createSeatTextureStore,
  SEAT_INDEX_CASTLE,
  SEAT_INDEX_HARBOR,
  type SeatTextureStore,
} from "./seat-texture";
import {
  createStageNetworkTracker,
  type StageNetworkIndex,
  type StageNetworkTracker,
} from "./stage-network";
import {
  applyStagePlateTheme,
  captureStageUniformSnapshot,
  restoreStageUniformSnapshot,
  type StageUniformSnapshot,
} from "./stage-flatten";
import {
  evalStageTracks,
  STAGE_HIDE_DECOR_THRESHOLD,
  STAGE_TRANSITION_DURATION_MS,
  stageTargetForView,
  StageTransitionMachine,
  type StageTracks,
} from "./stage-transition";
import {
  createMeDials3D,
  type MeDials3DController,
  type PickedDialPip,
} from "../policy/me-dials-3d";
import {
  createInkOverlay,
  INK_PICK_TOLERANCE_PX,
  type InkOverlayController,
  type InkPickHit,
} from "./ink-overlay";
import {
  createSeatMedallions,
  type SeatMedallionsController,
} from "./seat-medallions";
import {
  computeLensOverlayData,
  type LensAdapterAnchors,
  type LensAdapterResult,
  type WorldAnchor3D,
} from "./lens-adapters";
import {
  markBootPhase,
  recordStageCoverageAudit,
  recordStageMorphInterval,
  recordStageProgramDelta,
  type StageCoverageAuditReport,
  type StageCoverageOffender,
} from "../perf/boot-critical";

export interface StageAuditRoots {
  arch: Object3D;
  motion: Object3D;
  riverfront: Object3D;
  harbor: Object3D;
  living: Object3D;
  agentChars: Object3D;
  stage: Object3D;
}

export interface StageControllerDeps {
  renderer: WebGLRenderer;
  mats: ObservatoryMaterials;
  lighting: LightingAndPost;
  arch: CityArchitecture;
  motion: CityMotionAndOverlays;
  agentChars: AgentCharacters3DSystem;
  /** Optional callback to hide/show living-city particles/walkers/smoke/riverfront decor on the survey plate. */
  setWalkersHidden?: (hidden: boolean, tradeFlowActive: boolean) => void;
  /** Optional callback fired once a lens transition has settled. */
  onStageSettled?: (kind: "agents" | "policies") => void;
  /** Optional callback fired when a user clicks a DOM seat medallion button. */
  onSelectSeat?: (seat: string | null) => void;
}

export interface StagePickResult {
  kind: "seat" | "ribbon" | "dial_pip";
  seat?: string;
  ribbon?: MessageRibbonPickInfo;
  pip?: PickedDialPip;
}

export interface StagePassSnapshot {
  uniforms: StageUniformSnapshot;
  hideDecor: boolean;
  stageGroupVisible: boolean;
  tokensVisible: boolean;
  ribbonsVisible: boolean;
  dialsVisible: boolean;
  dialsOpacity: number;
  ribbonsOpacity: number;
  stageLightingWhiteout: number;
  stageLightingPhase: number;
  stageProminence: number;
}

export interface StageController {
  readonly group: Group;
  readonly seatTexture: SeatTextureStore;
  readonly dayLoop: DayLoopClock;
  readonly tokens: AgentTokensSystem;
  readonly ribbons: MessageRibbonsLayer;
  readonly dials: MeDials3DController;
  readonly transition: StageTransitionMachine;

  /** Syncs the active InfoView target (`"city"` -> `0.0`, all non-City lenses -> `1.0`). */
  setView(view: InfoView, immediate?: boolean): void;
  /** Direct StageMode setter (`"city"` | `"agents"` | `"policies"`). */
  setStageMode(mode: StageMode, immediate?: boolean): void;
  /** Imperative flow mask + harborSales + showAllRoutes setter (zero rebuilds). */
  setStageFlows(flows: Partial<StageFlowConfig>): void;
  getStageFlows(): StageFlowConfig;
  isTradeFlowActive(): boolean;
  /** True when `|phase - targetPhase| < 0.005`. */
  isSettled(): boolean;
  getStageState(): StageState;
  getNetworkIndex(): StageNetworkIndex | null;

  /** Shared Blueprint §7.1 contracts */
  getLensStats(): LensStats;
  setSafeInsets(insets: HudSafeInsets): void;
  /** Sprint 5 §2.2: Single integer CSS-pixel Curtain split forwarded straight to ink & medallions (null = Curtain off). */
  setCurtainSplitPx(px: number | null): void;
  getInkCanvas(): HTMLCanvasElement;

  /** Highlight a specific message/thread from `ConversationRail`. */
  setHighlightedMessageId(messageId: string | null): void;
  /** Highlight a specific policy from the Policies inspector. */
  setHighlightedPolicyId(policyId: string | null): void;
  /** Focus a seat + optional policy. */
  setPolicyFocus(seat: string | null, policyId?: string | null): void;

  /** Rebuilds per-day stage data (network index, anchors, overlay routes & medallions). */
  syncFrame(
    frame: ResearchDayFrame,
    selectedSeat: string | null,
    machineEraActive: boolean,
    castleAnchor?: { x: number; y: number; z: number } | null,
    harborAnchor?: { x: number; y: number; z: number } | null,
  ): void;

  /**
   * Per-frame update: advances 420 ms reversible cubic survey plate tween (even when paused!),
   * updates `StageFlattenUniforms`, Canvas2D ink overlay, and DOM seat medallions.
   * Returns `true` if the scene needs another render frame.
   */
  update(opts: {
    dtMs: number;
    elapsedSec: number;
    camera: PerspectiveCamera;
    cameraDistance: number;
    cameraAltitude: number;
    focusX: number;
    focusZ: number;
    viewportWidthPx?: number;
    viewportHeightPx: number;
    fixedClock: boolean;
    machineEraActive: boolean;
  }): boolean;

  /** Captures current stage uniforms & visibility before Curtain Wipe left/right passes. */
  capturePassState(out?: StagePassSnapshot): StagePassSnapshot;
  /** Forces Left Curtain pass to full sunlit Golden-Hour City (`uStage = 0`, decor visible). */
  applyCurtainLeftCityPass(): void;
  /** Forces Right Curtain pass to active survey plate lens. */
  applyCurtainRightPass(rightView: InfoView): void;
  /** Restores exact uniforms & visibility captured before Curtain Wipe passes. */
  restorePassState(snap: Readonly<StagePassSnapshot>): void;

  /** 2D screen-space picking (6px tolerance) returning existing `kind: "ribbon"` result shape. */
  pickStage(ray: Ray, worldHitXZ?: { x: number; z: number } | null): StagePickResult | null;

  /** Current active new 3D overlay draw calls (0 — all lens linework lives on Canvas2D). */
  getOverlayDrawCount(): number;
  /** Reads the cached world head coordinate for a seat without instantiating legacy 3D token meshes. */
  readSeatWorldHeadInto?(seat: string, out: Vector3): boolean;
  /** Pre-compiles avatar shaders in bounded idle slice so first lens activation has `Δprograms = 0`. */
  prewarmOverlayShaders(camera: PerspectiveCamera, targetScene?: Scene | null, onSyncActors?: () => void): Promise<void>;
  /** Audits EVERY Mesh/InstancedMesh across arch/motion/riverfront/harbor/living/stage for Stage coverage. */
  auditStageCoverage(roots: StageAuditRoots): StageCoverageAuditReport;

  dispose(): void;
}

const _pickWorldPt = new Vector3();

const INK_ENTER_DELAY_MS = 0;
const INK_ENTER_FADE_MS = 120; // Next-frame optical reveal (no 250ms blind delay)
const INK_EXIT_FADE_MS = 140;
const INK_CROSSFADE_MS = 120; // Crisp lens-to-lens crossfade without dark dip

function hexCssToNumber(css: string | undefined, fallback = 0x9c3f2c): number {
  if (!css || css[0] !== "#") return fallback;
  const parsed = parseInt(css.slice(1, 7), 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function createStageController(deps: StageControllerDeps): StageController {
  const { renderer, mats, lighting, arch, motion, agentChars, setWalkersHidden, onStageSettled, onSelectSeat } = deps;

  // Empty 3D group: deleted 3D stage layers (tokens, ribbons, dials) are NOT added to the scene (§2.2).
  const group = new Group();
  group.name = "OpenEriduStageOverlays";
  group.visible = false;

  const transition = new StageTransitionMachine(0, STAGE_TRANSITION_DURATION_MS);
  const dayLoop = createDayLoopClock(DEFAULT_DAY_LOOP_DURATION_SEC);
  const seatTexture = createSeatTextureStore({ renderer });
  const networkTracker: StageNetworkTracker = createStageNetworkTracker();

  // Sprint 6 (F8): Legacy 3D stage layers (`tokens`, `ribbons`, `dials`) are NEVER mounted in the 3D scene (§2.2).
  // Construct them lazily on first property access so cold boot pays zero sync geometry/material allocation cost!
  let lazyTokens: AgentTokensSystem | null = null;
  let lazyRibbons: MessageRibbonsLayer | null = null;
  let lazyDials: MeDials3DController | null = null;
  const ensureTokens = (): AgentTokensSystem => {
    if (!lazyTokens) {
      lazyTokens = createAgentTokens();
      lazyTokens.setVisible(false);
      if (lastFrame) {
        lazyTokens.sync(lastFrame, anchorMap, lastSelectedSeat, {
          machineEraActive: lastMachineEra,
        });
        lazyTokens.setVisible(false);
      }
    }
    return lazyTokens;
  };
  const ensureRibbons = (): MessageRibbonsLayer => {
    if (!lazyRibbons) {
      lazyRibbons = createMessageRibbonsLayer();
      lazyRibbons.group.visible = false;
    }
    return lazyRibbons;
  };
  const ensureDials = (): MeDials3DController => {
    if (!lazyDials) {
      lazyDials = createMeDials3D();
      lazyDials.setVisible(false);
    }
    return lazyDials;
  };

  // Mount Screen-Space Canvas2D Ink Overlay (z-index 4) & DOM Seat Medallions (z-index 5)
  const overlayParent =
    (renderer?.domElement && renderer.domElement.parentElement) || null;

  let overlayDirty = true;
  let lastOverlayResult: LensAdapterResult = {
    routes: [],
    seats: [],
    landmarks: [],
    stats: { lens: "city", shown: 0, total: 0 },
    threadFocusActive: false,
  };

  const inkOverlay: InkOverlayController = createInkOverlay(overlayParent);
  const medallions: SeatMedallionsController = createSeatMedallions({
    container: overlayParent,
    onSelectSeat: (seat) => {
      if (onSelectSeat) {
        onSelectSeat(seat);
      } else if (typeof window !== "undefined") {
        window.__ERIDU_PROTO__?.setState({ selectedSeat: seat });
      }
    },
    onHoverSeat: () => {
      overlayDirty = true;
    },
    onThemeChange: (theme) => {
      applyStagePlateTheme(mats.stageUniforms, theme);
      inkOverlay.setTheme(theme);
      overlayDirty = true;
    },
  });

  // Sync initial shell theme immediately
  const initialTheme = medallions.getTheme();
  applyStagePlateTheme(mats.stageUniforms, initialTheme);
  inkOverlay.setTheme(initialTheme);

  let fallbackCanvas: HTMLCanvasElement | null = null;

  let activeView: InfoView = "city";
  let stageFlows: StageFlowConfig = { ...DEFAULT_STAGE_FLOW_CONFIG, showAllRoutes: false };
  let lastFrame: ResearchDayFrame | null = null;
  let lastGraph: CityRoadGraph | null = null;
  let lastSelectedSeat: string | null = null;
  let lastMachineEra = false;
  let highlightedMessageId: string | null = null;
  let highlightedPolicyId: string | null = null;
  let policyFocusSeat: string | null = null;
  let hoveredRouteId: string | null = null;
  let signalFilter: SignalFilterMode = "all";
  let signalChannels: SignalChannelFilterMap | null = null;
  let splitCompareActive = false;
  let hideHud = false;
  let safeInsets: HudSafeInsets = { top: 66, right: 12, bottom: 88, left: 12 };

  // P7: Cached prefers-reduced-motion media query (zero per-frame matchMedia calls)
  let reducedMotionCached = false;
  let reducedMotionMql: MediaQueryList | null = null;
  const onReducedMotionChange = (ev: MediaQueryListEvent) => {
    reducedMotionCached = ev.matches;
  };
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    reducedMotionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionCached = reducedMotionMql.matches;
    if (typeof reducedMotionMql.addEventListener === "function") {
      reducedMotionMql.addEventListener("change", onReducedMotionChange);
    }
  }

  let stageDisposed = false;
  let lastHideDecor = false;
  let lastAppliedStageWhiteout = 0;
  let lastAppliedStagePhase = 0;
  let lastCamera: PerspectiveCamera | null = null;
  let lastCameraDistance = 120;
  let lastViewportWidthPx = 1280;
  let lastViewportHeightPx = 900;
  let lastFovDeg = 42;
  let programsBeforeActivation: number | null = null;
  let activationKindPending: "agents" | "policies" | null = null;

  // Ink overlay timing state (§1.1: 250-650ms enter, 0-200ms exit, 200ms lens-to-lens crossfade)
  let inkState: "hidden" | "entering" | "shown" | "exiting" | "crossfading" = "hidden";
  let inkTimerMs = 0;
  let inkOpacity = 0;

  let castleAnchor3D: WorldAnchor3D | null = null;
  let harborAnchor3D: WorldAnchor3D | null = null;
  let marketAnchor3D: WorldAnchor3D | null = null;
  const anchorMap = new Map<string, TokenAnchor>();
  const seatIdsScratch: string[] = [];
  const tempTracks: StageTracks = evalStageTracks(0);

  const getProgramCount = (): number => {
    const programs = (renderer.info as unknown as { programs?: unknown[] }).programs;
    return Array.isArray(programs) ? programs.length : 0;
  };

  const computeMode = (view: InfoView): StageMode => {
    if (view === "agents") return "agents";
    if (view === "policies") return "policies";
    return "city";
  };

  const isTradeFlowActive = (): boolean =>
    (stageFlows.mask & (StageFlowFlag.AGENT_TRADE | StageFlowFlag.CASTLE_DELIVERIES)) !== 0 ||
    Boolean(stageFlows.harborSales);

  const setCurtainSplitPx = (px: number | null): void => {
    const nextSplit = px !== null && Number.isFinite(px) ? Math.max(0, Math.round(px)) : null;
    splitCompareActive = nextSplit !== null;
    inkOverlay.setCurtainSplitPx(nextSplit);
    medallions.setCurtainSplitPx(nextSplit);
  };

  const applyUniformsAndVisibility = (
    tracks: Readonly<StageTracks>,
    rippleLag: number,
    focusX: number,
    focusZ: number,
  ): void => {
    // Cap survey whiteout at 0.6 during Watch cinema mode so terracotta roofs survive on policies lens
    const cinemaActive =
      typeof document !== "undefined" && document.documentElement?.dataset?.eriduCinema === "1";
    const effectiveWhiteout = cinemaActive ? Math.min(tracks.whiteout, 0.6) : tracks.whiteout;
    const su = mats.stageUniforms;
    su.uStage.value = tracks.phase;
    // Preserve true 1:1 architectural height across all lenses & Curtain passes (zero building squashing)
    su.uStageFlatten.value = 0;
    su.uStageWhiteout.value = effectiveWhiteout;
    su.uStageFocusXZ.value.set(focusX, focusZ);
    su.uStageRippleLag.value = rippleLag;
    su.uStageDisableShadows.value = tracks.disableShadows ? 1.0 : 0.0;

    if (tracks.hideDecor !== lastHideDecor) {
      lastHideDecor = tracks.hideDecor;
      arch.setStageVisibility(tracks.hideDecor, tracks.phase);
      setWalkersHidden?.(tracks.hideDecor, isTradeFlowActive());
    }

    if (
      Math.abs(effectiveWhiteout - lastAppliedStageWhiteout) > 1e-4 ||
      Math.abs(tracks.phase - lastAppliedStagePhase) > 1e-4
    ) {
      lastAppliedStageWhiteout = effectiveWhiteout;
      lastAppliedStagePhase = tracks.phase;
      lighting.setStageLighting(effectiveWhiteout, tracks.phase, false);
    }
  };

  const buildAdaptersNow = (): void => {
    overlayDirty = false;
    if (!lastFrame) {
      lastOverlayResult = {
        routes: [],
        seats: [],
        landmarks: [],
        stats: { lens: activeView, shown: 0, total: 0 },
        threadFocusActive: false,
      };
      inkOverlay.setRoutes([]);
      return;
    }

    const anchors: LensAdapterAnchors = {
      seats: anchorMap,
      citadel: castleAnchor3D,
      harbor: harborAnchor3D,
      market: marketAnchor3D,
    };

    const messagesOn = (stageFlows.mask & StageFlowFlag.MESSAGES_BOARD) !== 0;
    const sleepWakeOn = (stageFlows.mask & StageFlowFlag.SLEEP_WAKE) !== 0;
    const showAllRoutes = Boolean(stageFlows.showAllRoutes);

    lastOverlayResult = computeLensOverlayData({
      lens: activeView,
      frame: lastFrame,
      networkIndex: networkTracker.current,
      anchors,
      selectedSeat: lastSelectedSeat,
      hoveredSeat: medallions.getHoveredSeat(),
      hoveredRouteId,
      highlightedMessageId,
      highlightedPolicyId,
      policyFocusSeat,
      messagesOn,
      sleepWakeOn,
      showAllRoutes,
      signalFilter,
      signalChannels,
    });

    inkOverlay.setRoutes(lastOverlayResult.routes);
  };

  const projectRayToScreenCss = (ray: Ray): { sx: number; sy: number } | null => {
    if (!lastCamera || lastViewportWidthPx <= 0 || lastViewportHeightPx <= 0) return null;
    lastCamera.updateMatrixWorld();
    _pickWorldPt.copy(ray.origin).addScaledVector(ray.direction, 50);
    _pickWorldPt.project(lastCamera);
    if (!Number.isFinite(_pickWorldPt.x) || !Number.isFinite(_pickWorldPt.y)) return null;
    return {
      sx: (_pickWorldPt.x * 0.5 + 0.5) * lastViewportWidthPx,
      sy: (-_pickWorldPt.y * 0.5 + 0.5) * lastViewportHeightPx,
    };
  };

  const pickInkRouteByRay = (ray: Ray): InkPickHit | null => {
    const pt = projectRayToScreenCss(ray);
    if (!pt) return null;
    return inkOverlay.pickRouteAtScreenPx(pt.sx, pt.sy, INK_PICK_TOLERANCE_PX);
  };

  const hitToOverlayArcPickInfo = (hit: InkPickHit): OverlayArcPickInfo => {
    const meta = hit.route.pickMeta;
    const kind = hit.route.lens === "signals" ? "signals" : "policies";
    return {
      id: hit.route.id,
      kind,
      fromSeat: meta?.fromSeat ?? hit.route.fromSeat,
      toSeat: meta?.toSeat ?? hit.route.toSeat,
      fromName: meta?.fromName ?? hit.route.fromSeat,
      toName: meta?.toName ?? hit.route.toSeat,
      channel: meta?.channel,
      volume: meta?.volume ?? 1,
      count: meta?.count ?? 1,
      policyDriven: Boolean(meta?.policyDriven),
      broken: Boolean(meta?.broken),
      colorHex: hexCssToNumber(
        hit.route.colorRole === "destructive" ? "#a63128" : "#9c3f2c",
        0x9c3f2c,
      ),
      worldAnchor: hit.midWorld,
      summary: meta?.summary ?? `${hit.route.fromSeat} → ${hit.route.toSeat}`,
    };
  };

  // Bridge motion.ts -> stageController so live ObservatoryState & Policies/Signals picking stay in sync!
  motion.setInkOverlayBridge?.({
    onOverlayState(state: ObservatoryState, view: InfoView, graph: CityRoadGraph | null, frame: ResearchDayFrame | null) {
      let changed = false;
      if (graph && graph !== lastGraph) {
        lastGraph = graph;
        if (!castleAnchor3D && graph.castleForum) {
          castleAnchor3D = { x: graph.castleForum.cx, y: 0, z: graph.castleForum.cz };
        }
        if (graph.harborPos) {
          const harborMatchesCastle =
            harborAnchor3D &&
            castleAnchor3D &&
            Math.hypot(harborAnchor3D.x - castleAnchor3D.x, harborAnchor3D.z - castleAnchor3D.z) < 1.5;
          if (!harborAnchor3D || harborMatchesCastle) {
            harborAnchor3D = { x: graph.harborPos.x, y: 0, z: graph.harborPos.z };
          }
        }
        // Market anchor sits at the central forum/citadel plaza edge if present
        if (graph.castleForum) {
          marketAnchor3D = {
            x: graph.castleForum.cx - 11,
            y: 0,
            z: graph.castleForum.cz + 8,
          };
        }
        changed = true;
      }
      if (frame && frame !== lastFrame) {
        lastFrame = frame;
        changed = true;
      }
      if (state.selectedSeat !== lastSelectedSeat) {
        lastSelectedSeat = state.selectedSeat ?? null;
        changed = true;
      }
      const nextSigFilter = (state.signalFilter ?? "all") as SignalFilterMode;
      if (nextSigFilter !== signalFilter) {
        signalFilter = nextSigFilter;
        changed = true;
      }
      const nextSigChannels = (state.signalChannels ?? null) as SignalChannelFilterMap | null;
      if (nextSigChannels !== signalChannels) {
        signalChannels = nextSigChannels;
        changed = true;
      }
      const nextSplit = Boolean(state.splitCompare);
      if (nextSplit !== splitCompareActive) {
        splitCompareActive = nextSplit;
        if (!nextSplit) {
          inkOverlay.setCurtainSplitPx(null);
          medallions.setCurtainSplitPx(null);
        }
        changed = true;
      }
      const nextHideHud = Boolean(state.hideHud || state.cinema);
      if (nextHideHud !== hideHud) {
        hideHud = nextHideHud;
        changed = true;
      }
      if (state.stageFlows && Boolean(state.stageFlows.showAllRoutes) !== Boolean(stageFlows.showAllRoutes)) {
        stageFlows = {
          mask: state.stageFlows.mask & 0x3f,
          harborSales: Boolean(state.stageFlows.harborSales),
          showAllRoutes: Boolean(state.stageFlows.showAllRoutes),
        };
        changed = true;
      }
      if (view && view !== activeView && splitCompareActive) {
        activeView = view;
        changed = true;
      }
      if (changed) {
        overlayDirty = true;
      }
    },
    pickOverlayArc(ray: Ray) {
      if (activeView !== "policies" && activeView !== "signals") return null;
      const hit = pickInkRouteByRay(ray);
      if (!hit) return null;
      return hitToOverlayArcPickInfo(hit);
    },
    setHoveredOverlayArc(id: string | null) {
      if (hoveredRouteId === id) return false;
      hoveredRouteId = id;
      overlayDirty = true;
      return true;
    },
    getHoveredOverlayArc() {
      if (!hoveredRouteId) return null;
      const found = lastOverlayResult.routes.find((r) => r.id === hoveredRouteId);
      if (!found) return null;
      return hitToOverlayArcPickInfo({
        route: found,
        distPx: 0,
        midWorld: {
          x: (found.from.x + found.to.x) * 0.5,
          y: (found.from.y + found.to.y) * 0.5 + 0.5,
          z: (found.from.z + found.to.z) * 0.5,
        },
      });
    },
    getPickableOverlayArcCount() {
      if (activeView !== "policies" && activeView !== "signals") return 0;
      return lastOverlayResult.routes.length;
    },
    getSignalsEdgeCounts() {
      if (lastOverlayResult.stats.lens === "signals") {
        return { total: lastOverlayResult.stats.total, drawn: lastOverlayResult.stats.shown };
      }
      return { total: 0, drawn: 0 };
    },
  });

  const rebuildStageLayersForFrame = (): void => {
    if (!lastFrame) return;
    const pawnPositions = arch.getAgentPawnPositions();
    anchorMap.clear();
    seatIdsScratch.length = 0;

    for (let i = 0; i < lastFrame.agents.length; i++) {
      const ag = lastFrame.agents[i]!;
      seatIdsScratch.push(ag.seat);
      const pos = pawnPositions.get(ag.seat);
      const ax = pos ? pos.x : 0;
      const ay = pos ? pos.y : 0;
      const az = pos ? pos.z : 0;
      anchorMap.set(ag.seat, { x: ax, y: ay, z: az });
    }

    seatTexture.syncSeatIds(seatIdsScratch);
    for (let i = 0; i < lastFrame.agents.length; i++) {
      const ag = lastFrame.agents[i]!;
      const anc = anchorMap.get(ag.seat);
      if (anc) {
        seatTexture.writeHead(i, anc.x, anc.y + 2.4, anc.z, 1.0);
      }
    }
    seatTexture.commit();

    // Sync legacy tokens ONLY if a caller already materialized them (`tokens.group` is never in the 3D scene).
    if (lazyTokens) {
      lazyTokens.sync(lastFrame, anchorMap, lastSelectedSeat, {
        machineEraActive: lastMachineEra,
      });
      lazyTokens.setVisible(false);
    }

    networkTracker.update(lastFrame, lastSelectedSeat);
    overlayDirty = true;
    buildAdaptersNow();
  };

  const setView = (view: InfoView, immediate = false): void => {
    const prevView = activeView;
    const wasCity = prevView === "city";
    const nextIsCity = view === "city";
    activeView = view;

    const target = stageTargetForView(view);
    if ((view === "agents" || view === "policies") && prevView !== view) {
      programsBeforeActivation = getProgramCount();
      activationKindPending = view;
    }

    // Lens-to-lens holds the plate at 1.0 without dipping to City (§1.1)
    transition.setTarget(target, immediate);

    // Ink overlay timing choreography (§1.1, §2.5)
    if (immediate) {
      inkState = nextIsCity ? "hidden" : "shown";
      inkTimerMs = 0;
      inkOpacity = nextIsCity ? 0 : 1;
      inkOverlay.setOpacity(inkOpacity, nextIsCity);
      medallions.setOpacity(inkOpacity, nextIsCity);
    } else if (nextIsCity && !wasCity) {
      inkState = "exiting";
      inkTimerMs = 0;
      // Immediately disable medallion pointers & start 450 ms hide timer (§2.5)
      inkOverlay.setOpacity(inkOpacity, true);
      medallions.setOpacity(inkOpacity, true);
    } else if (!nextIsCity && wasCity) {
      inkState = "entering";
      inkTimerMs = 0;
      inkOpacity = 0;
      inkOverlay.setOpacity(0, false);
      medallions.setOpacity(0, false);
    } else if (!nextIsCity && !wasCity && prevView !== view) {
      inkState = "crossfading";
      inkTimerMs = 0;
    }

    const mode = computeMode(view);
    agentChars.setPresentationMode?.(mode, lastMachineEra);
    motion.setStageFlows?.(stageFlows);
    overlayDirty = true;

    if (immediate) {
      const tracks = transition.tracks;
      applyUniformsAndVisibility(
        tracks,
        transition.effectiveRippleLag,
        mats.stageUniforms.uStageFocusXZ.value.x,
        mats.stageUniforms.uStageFocusXZ.value.y,
      );
      if (activationKindPending) {
        const kind = activationKindPending;
        activationKindPending = null;
        markBootPhase(kind === "agents" ? "stageAgentsActivated" : "stagePoliciesActivated");
        const before = programsBeforeActivation ?? getProgramCount();
        recordStageProgramDelta(before, getProgramCount(), getOverlayDrawCount());
        programsBeforeActivation = null;
      }
    }
  };

  const setStageMode = (mode: StageMode, immediate = false): void => {
    if (
      mode === "city" &&
      activeView !== "city" &&
      activeView !== "agents" &&
      activeView !== "policies"
    ) {
      // Never let a stale 3-way StageMode ("city" | "agents" | "policies") sync clobber
      // active non-stage survey-plate lenses ("signals", "trade", "awake", "score", "custom")!
      return;
    }
    setView(mode, immediate);
  };

  const setStageFlows = (flows: Partial<StageFlowConfig>): void => {
    const nextMask =
      typeof flows.mask === "number" && Number.isFinite(flows.mask)
        ? flows.mask & 0x3f
        : stageFlows.mask;
    const nextHarbor =
      typeof flows.harborSales === "boolean" ? flows.harborSales : stageFlows.harborSales;
    const nextShowAll =
      typeof flows.showAllRoutes === "boolean" ? flows.showAllRoutes : Boolean(stageFlows.showAllRoutes);
    stageFlows = { mask: nextMask, harborSales: nextHarbor, showAllRoutes: nextShowAll };
    motion.setStageFlows?.(stageFlows);
    overlayDirty = true;
    if (lastHideDecor) {
      setWalkersHidden?.(true, isTradeFlowActive());
    }
  };

  const getStageFlows = (): StageFlowConfig => ({
    mask: stageFlows.mask,
    harborSales: stageFlows.harborSales,
    showAllRoutes: Boolean(stageFlows.showAllRoutes),
  });

  const isSettled = (): boolean => Math.abs(transition.phase - transition.target) < 0.005;

  const getStageState = (): StageState => ({
    mode: computeMode(activeView),
    phase: transition.phase,
    targetPhase: transition.target,
    flows: getStageFlows(),
  });

  const getLensStats = (): LensStats => {
    if (overlayDirty && lastFrame) {
      buildAdaptersNow();
    }
    return lastOverlayResult.stats;
  };

  const setSafeInsets = (insets: HudSafeInsets): void => {
    safeInsets = {
      top: Math.max(0, insets.top || 0),
      right: Math.max(0, insets.right || 0),
      bottom: Math.max(0, insets.bottom || 0),
      left: Math.max(0, insets.left || 0),
    };
    medallions.setSafeInsets(safeInsets);
  };

  const getInkCanvas = (): HTMLCanvasElement => {
    if (inkOverlay.canvas) return inkOverlay.canvas;
    if (!fallbackCanvas && typeof document !== "undefined") {
      fallbackCanvas = document.createElement("canvas");
      fallbackCanvas.width = 1;
      fallbackCanvas.height = 1;
    }
    return fallbackCanvas as HTMLCanvasElement;
  };

  const getOverlayDrawCount = (): number => 0;

  return {
    group,
    seatTexture,
    dayLoop,
    get tokens() {
      return ensureTokens();
    },
    get ribbons() {
      return ensureRibbons();
    },
    get dials() {
      return ensureDials();
    },
    transition,

    readSeatWorldHeadInto(seat: string, out: Vector3): boolean {
      const anc = anchorMap.get(seat);
      if (!anc) return false;
      out.set(anc.x, anc.y + 2.4, anc.z);
      return true;
    },

    setView,
    setStageMode,
    setStageFlows,
    getStageFlows,
    isTradeFlowActive,
    isSettled,
    getStageState,
    getNetworkIndex: () => networkTracker.current,
    getLensStats,
    setSafeInsets,
    setCurtainSplitPx,
    getInkCanvas,

    setHighlightedMessageId(messageId: string | null) {
      if (highlightedMessageId !== messageId) {
        highlightedMessageId = messageId;
        overlayDirty = true;
      }
    },

    setHighlightedPolicyId(policyId: string | null) {
      if (highlightedPolicyId !== policyId) {
        highlightedPolicyId = policyId;
        overlayDirty = true;
      }
    },

    setPolicyFocus(seat: string | null, policyId?: string | null) {
      policyFocusSeat = seat;
      if (policyId !== undefined) highlightedPolicyId = policyId;
      overlayDirty = true;
    },

    syncFrame(frame, selectedSeat, machineEraActive, castleAnchor, harborAnchor) {
      const dayChanged = lastFrame !== null && lastFrame.day !== frame.day;
      lastFrame = frame;
      lastSelectedSeat = selectedSeat;
      lastMachineEra = machineEraActive;
      // Thread focus clears on day change (§3.3); seat focus survives!
      if (dayChanged) {
        highlightedMessageId = null;
      }
      agentChars.setPresentationMode?.(computeMode(activeView), machineEraActive);
      if (castleAnchor) {
        castleAnchor3D = { x: castleAnchor.x, y: castleAnchor.y, z: castleAnchor.z };
        seatTexture.writeHead(SEAT_INDEX_CASTLE, castleAnchor.x, castleAnchor.y + 4.5, castleAnchor.z, 1.0);
        if (!marketAnchor3D) {
          marketAnchor3D = { x: castleAnchor.x - 11, y: castleAnchor.y, z: castleAnchor.z + 8 };
        }
      }
      if (harborAnchor) {
        const isCastleDuplicate =
          castleAnchor &&
          Math.hypot(harborAnchor.x - castleAnchor.x, harborAnchor.z - castleAnchor.z) < 1.5;
        if (isCastleDuplicate && lastGraph?.harborPos) {
          harborAnchor3D = { x: lastGraph.harborPos.x, y: 0, z: lastGraph.harborPos.z };
        } else {
          harborAnchor3D = { x: harborAnchor.x, y: harborAnchor.y, z: harborAnchor.z };
        }
        seatTexture.writeHead(SEAT_INDEX_HARBOR, harborAnchor3D.x, harborAnchor3D.y + 3.0, harborAnchor3D.z, 1.0);
      } else if (lastGraph?.harborPos) {
        harborAnchor3D = { x: lastGraph.harborPos.x, y: 0, z: lastGraph.harborPos.z };
        seatTexture.writeHead(SEAT_INDEX_HARBOR, harborAnchor3D.x, 3.0, harborAnchor3D.z, 1.0);
      }
      rebuildStageLayersForFrame();
    },

    update(opts) {
      const {
        dtMs,
        elapsedSec,
        camera,
        cameraDistance,
        focusX,
        focusZ,
        viewportWidthPx,
        viewportHeightPx,
        fixedClock,
        machineEraActive,
      } = opts;

      lastCamera = camera;
      lastMachineEra = machineEraActive;
      lastCameraDistance = cameraDistance;
      lastViewportHeightPx = Math.max(1, viewportHeightPx);
      // P5: Use cached CSS width passed by scene.ts (zero layout read in tick!)
      if (typeof viewportWidthPx === "number" && Number.isFinite(viewportWidthPx) && viewportWidthPx > 0) {
        lastViewportWidthPx = viewportWidthPx;
      } else {
        lastViewportWidthPx = Math.max(1, Math.round(lastViewportHeightPx * camera.aspect) || 1280);
      }
      lastFovDeg = camera.fov;

      // 1. Advance 420 ms reversible cubic survey plate transition (runs even while paused!)
      const wasTransitioning = transition.isTransitioning;
      const stageDirty = transition.step(dtMs);
      if (wasTransitioning || stageDirty) {
        recordStageMorphInterval(dtMs);
      }
      const tracks = transition.tracks;
      applyUniformsAndVisibility(tracks, transition.effectiveRippleLag, focusX, focusZ);

      // 2. Deterministic day-loop time
      if (fixedClock) {
        dayLoop.setMode("fixed");
        dayLoop.setAbsoluteTime(elapsedSec);
      } else {
        dayLoop.setMode("wall");
        dayLoop.advance(Math.max(0, dtMs * 0.001));
      }

      // 3. Pass camera projection metrics only (zero kaiju scaling in agent-characters-3d.ts!)
      agentChars.setStageProminence?.(0, cameraDistance, lastViewportHeightPx, camera.fov);

      // 4. Advance Ink Overlay fade / crossfade timeline (§1.1, §2.5)
      let inkAnimating = false;
      const safeDtMs = Math.max(0, Math.min(100, Number.isFinite(dtMs) ? dtMs : 0));
      const reduced = reducedMotionCached;

      if (activeView === "city" && !splitCompareActive) {
        if (inkState === "exiting") {
          inkTimerMs += safeDtMs;
          const dur = reduced ? 60 : INK_EXIT_FADE_MS;
          const t = Math.min(1, inkTimerMs / dur);
          inkOpacity = Math.min(1 - t, tracks.whiteout);
          if (t >= 1 || inkOpacity < 0.02) {
            inkOpacity = 0;
            inkState = "hidden";
          } else {
            inkAnimating = true;
          }
        } else {
          inkOpacity = 0;
          inkState = "hidden";
        }
      } else if (hideHud) {
        inkOpacity = 0;
      } else {
        if (inkState === "entering") {
          inkTimerMs += safeDtMs;
          if (reduced) {
            inkOpacity = 1;
            inkState = "shown";
          } else if (inkTimerMs < INK_ENTER_DELAY_MS) {
            inkOpacity = 0;
            inkAnimating = true;
          } else {
            const t = Math.min(1, (inkTimerMs - INK_ENTER_DELAY_MS) / INK_ENTER_FADE_MS);
            inkOpacity = t;
            if (t >= 1) {
              inkState = "shown";
            } else {
              inkAnimating = true;
            }
          }
        } else if (inkState === "crossfading") {
          inkTimerMs += safeDtMs;
          const dur = reduced ? 40 : INK_CROSSFADE_MS;
          const t = Math.min(1, inkTimerMs / dur);
          // Smooth optical crossfade without dipping to 0.25 (eliminates lens-switch blink).
          inkOpacity = 0.82 + 0.18 * t;
          if (t >= 1) {
            inkOpacity = 1;
            inkState = "shown";
          } else {
            inkAnimating = true;
          }
        } else {
          inkOpacity = Math.max(tracks.whiteout, splitCompareActive ? 1 : 0);
          inkState = inkOpacity >= 0.02 ? "shown" : "hidden";
        }
      }

      const targetIsCity = activeView === "city" && !splitCompareActive;
      const effectiveInkOpacity = hideHud ? 0 : inkOpacity;
      // In City mode, show single medallion ONLY for hovered or selected seat (§2.4); otherwise bind to plate strength
      const showCitySingleMedallion =
        targetIsCity && !hideHud && (lastSelectedSeat !== null || medallions.getHoveredSeat() !== null);
      const effectiveMedallionOpacity = showCitySingleMedallion ? 1 : effectiveInkOpacity;

      inkOverlay.setOpacity(effectiveInkOpacity, targetIsCity);
      medallions.setOpacity(effectiveMedallionOpacity, targetIsCity && !showCitySingleMedallion);

      if (overlayDirty) {
        buildAdaptersNow();
      }

      // 5. Render Canvas2D ink overlay (dirty-checked; < 1.5 ms) & update DOM medallions
      const chevronAnim = inkOverlay.render(camera, lastViewportWidthPx, lastViewportHeightPx, elapsedSec);

      if (effectiveMedallionOpacity >= 0.02 && lastFrame) {
        medallions.update(
          {
            lens: activeView,
            sleepWakeOn: (stageFlows.mask & StageFlowFlag.SLEEP_WAKE) !== 0,
            messagesOn: (stageFlows.mask & StageFlowFlag.MESSAGES_BOARD) !== 0,
            showPolicyRing: activeView === "policies",
            threadFocusActive: lastOverlayResult.threadFocusActive,
            seats: lastOverlayResult.seats,
            landmarks: lastOverlayResult.landmarks,
          },
          camera,
          lastViewportWidthPx,
          lastViewportHeightPx,
        );
      }

      // 3D legacy group always hidden (zero extra WebGL draws)
      group.visible = false;

      if (activationKindPending && !transition.isTransitioning) {
        const kind = activationKindPending;
        activationKindPending = null;
        markBootPhase(kind === "agents" ? "stageAgentsActivated" : "stagePoliciesActivated");
        const before = programsBeforeActivation ?? getProgramCount();
        recordStageProgramDelta(before, getProgramCount(), getOverlayDrawCount());
        programsBeforeActivation = null;
        onStageSettled?.(kind);
      }

      return stageDirty || transition.isTransitioning || inkAnimating || chevronAnim;
    },

    capturePassState(out) {
      const snap: StagePassSnapshot = out ?? {
        uniforms: captureStageUniformSnapshot(mats.stageUniforms),
        hideDecor: lastHideDecor,
        stageGroupVisible: false,
        tokensVisible: false,
        ribbonsVisible: false,
        dialsVisible: false,
        dialsOpacity: 0,
        ribbonsOpacity: 0,
        stageLightingWhiteout: lastAppliedStageWhiteout,
        stageLightingPhase: lastAppliedStagePhase,
        stageProminence: 0,
      };
      captureStageUniformSnapshot(mats.stageUniforms, snap.uniforms);
      snap.hideDecor = lastHideDecor;
      snap.stageGroupVisible = false;
      snap.tokensVisible = false;
      snap.ribbonsVisible = false;
      snap.dialsVisible = false;
      snap.dialsOpacity = 0;
      snap.ribbonsOpacity = 0;
      snap.stageLightingWhiteout = lastAppliedStageWhiteout;
      snap.stageLightingPhase = lastAppliedStagePhase;
      snap.stageProminence = 0;
      return snap;
    },

    applyCurtainLeftCityPass() {
      const su = mats.stageUniforms;
      su.uStage.value = 0;
      su.uStageFlatten.value = 0;
      su.uStageWhiteout.value = 0;
      su.uStageDisableShadows.value = 0;
      lighting.setStageLighting(0, 0, false);
      arch.setStageVisibility(false, 0);
      setWalkersHidden?.(false, true);
      group.visible = false;
    },

    applyCurtainRightPass(rightView: InfoView) {
      const targetPhase = stageTargetForView(rightView);
      const tracks = evalStageTracks(targetPhase, tempTracks);
      const su = mats.stageUniforms;
      su.uStage.value = tracks.phase;
      // Match left City pass 1:1 so buildings never change height across the Curtain seam
      su.uStageFlatten.value = 0;
      su.uStageWhiteout.value = tracks.whiteout;
      su.uStageDisableShadows.value = 0;
      su.uStageRippleLag.value = 0;
      arch.setStageVisibility(tracks.hideDecor, tracks.phase);
      setWalkersHidden?.(tracks.hideDecor, isTradeFlowActive());
      if (rightView !== "city") {
        lighting.setStageLighting(tracks.whiteout, tracks.phase, false);
      }
      group.visible = false;
    },

    restorePassState(snap) {
      restoreStageUniformSnapshot(mats.stageUniforms, snap.uniforms);
      lastHideDecor = snap.hideDecor;
      arch.setStageVisibility(snap.hideDecor, snap.uniforms.uStage);
      setWalkersHidden?.(snap.hideDecor, isTradeFlowActive());
      group.visible = false;
      lastAppliedStageWhiteout = snap.stageLightingWhiteout;
      lastAppliedStagePhase = snap.stageLightingPhase;
    },

    pickStage(ray, _worldHitXZ) {
      const hit = pickInkRouteByRay(ray);
      if (!hit) return null;
      const meta = hit.route.pickMeta;
      const ribbon: MessageRibbonPickInfo = {
        bundleKey: meta?.bundleKey ?? hit.route.id,
        kind:
          meta?.kind === "broadcast" || meta?.kind === "board" ? meta.kind : "direct",
        fromSeat: meta?.fromSeat ?? hit.route.fromSeat,
        toSeat: meta?.toSeat ?? hit.route.toSeat,
        messageIds: meta?.messageIds ?? [],
        byPolicy: Boolean(meta?.byPolicy),
        status: meta?.status,
        worldAnchor: hit.midWorld,
      };
      return {
        kind: "ribbon",
        seat: ribbon.fromSeat,
        ribbon,
      };
    },

    getOverlayDrawCount,

    async prewarmOverlayShaders(camera, targetScene = null, onSyncActors) {
      if (stageDisposed) return;
      const r = renderer as unknown as {
        compileAsync?: (o: Object3D, c: PerspectiveCamera, ts?: Scene | null) => Promise<unknown>;
        compile?: (o: Object3D, c: PerspectiveCamera, ts?: Scene | null) => void;
      };
      if (typeof r.compileAsync !== "function" && typeof r.compile !== "function") return;

      type IdleDeadlineLike = { timeRemaining: () => number; didTimeout?: boolean };
      type RicFn = (cb: (deadline: IdleDeadlineLike) => void, opts?: { timeout: number }) => number;

      const waitIdleSlice = (): Promise<void> =>
        new Promise((resolve) => {
          const schedule = () => {
            if (stageDisposed) {
              resolve();
              return;
            }
            const ric = (globalThis as { requestIdleCallback?: RicFn }).requestIdleCallback;
            if (typeof ric === "function") {
              ric(
                (deadline) => {
                  if (stageDisposed) {
                    resolve();
                    return;
                  }
                  if (deadline && !deadline.didTimeout && deadline.timeRemaining() <= 8) {
                    schedule();
                    return;
                  }
                  resolve();
                },
                { timeout: 1200 },
              );
            } else {
              setTimeout(resolve, 16);
            }
          };
          schedule();
        });

      const offscreenRt = lighting.composer?.renderTarget1 ?? null;
      const uniqueTargets: Array<Mesh | InstancedMesh> = [];
      const seenVariantKeys = new Set<string>();

      try {
        onSyncActors?.();
        agentChars.group.traverse((obj) => {
          if (!(obj instanceof Mesh || obj instanceof InstancedMesh)) return;
          const matsArr = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          if (matsArr.length === 0) return;
          const geo = obj.geometry;
          const attrs = geo?.attributes ?? {};
          const matKey = matsArr.map((m) => `${m.type}:${m.customProgramCacheKey?.() ?? ""}:${m.id}`).join("|");
          const variantKey = [
            matKey,
            obj instanceof InstancedMesh ? "I" : "M",
            obj instanceof InstancedMesh && obj.instanceColor ? "IC" : "",
            obj.receiveShadow ? "RS" : "",
            attrs.color ? "VC" : "",
            attrs.uv ? "UV" : "",
            attrs.tangent ? "TG" : "",
          ].join(";");
          if (seenVariantKeys.has(variantKey)) return;
          seenVariantKeys.add(variantKey);
          uniqueTargets.push(obj);
        });

        // Sprint 6 R2 (P6): Strictly ONE unique compile target per deadline-checked idle slice
        // (`deadline.timeRemaining() > 8ms`), restoring visibility/count synchronously before each
        // yield so post-reveal frames stay < 50ms while preserving `deltaProgramsStage === 0`!
        const pending: Promise<unknown>[] = [];
        for (let i = 0; i < uniqueTargets.length; i++) {
          if (stageDisposed) break;
          await waitIdleSlice();
          if (stageDisposed) break;

          const target = uniqueTargets[i]!;
          const savedVis: Array<{ obj: Object3D; vis: boolean }> = [];
          let savedCount: number | null = null;
          let cur: Object3D | null = target;
          while (cur) {
            savedVis.push({ obj: cur, vis: cur.visible });
            cur.visible = true;
            if (cur === agentChars.group) break;
            cur = cur.parent;
          }
          if (
            target instanceof InstancedMesh &&
            target.count === 0 &&
            target.instanceMatrix &&
            target.instanceMatrix.count >= 1
          ) {
            savedCount = target.count;
            target.count = 1;
          }

          const prevRt = renderer.getRenderTarget();
          try {
            if (offscreenRt) renderer.setRenderTarget(offscreenRt);
            if (typeof r.compileAsync === "function") {
              pending.push(Promise.resolve(r.compileAsync(target, camera, targetScene)).catch(() => {}));
            } else {
              r.compile?.(target, camera, targetScene);
            }
          } finally {
            renderer.setRenderTarget(prevRt);
            if (savedCount !== null && target instanceof InstancedMesh) {
              target.count = savedCount;
            }
            for (let k = savedVis.length - 1; k >= 0; k--) {
              const sv = savedVis[k]!;
              sv.obj.visible = sv.vis;
            }
          }
        }
        if (pending.length > 0) {
          await Promise.all(pending);
        }
      } catch {
        // Safe fallback on headless mock renderers
      } finally {
        void lastCameraDistance;
        void lastFovDeg;
      }
    },

    auditStageCoverage(roots) {
      const offenders: StageCoverageOffender[] = [];
      let totalMeshes = 0;
      let coveredCount = 0;
      let hiddenCount = 0;
      let allowListedCount = 0;

      const isObjectActuallyVisible = (obj: Object3D): boolean => {
        let cur: Object3D | null = obj;
        while (cur) {
          if (!cur.visible) return false;
          cur = cur.parent;
        }
        return true;
      };

      const checkRoot = (rootName: string, rootObj: Object3D, allowListAll: boolean): void => {
        rootObj.traverse((obj) => {
          const isMesh = obj instanceof Mesh || obj instanceof InstancedMesh;
          if (!isMesh) return;
          totalMeshes++;
          if (!isObjectActuallyVisible(obj)) {
            hiddenCount++;
            return;
          }
          if (obj instanceof InstancedMesh && obj.count === 0) {
            hiddenCount++;
            return;
          }
          if (allowListAll) {
            allowListedCount++;
            return;
          }
          const rawMat = obj.material;
          const matList: Material[] = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
          const allCovered =
            matList.length > 0 &&
            matList.every((m) => Boolean(m.userData?.__eriduStageCovered));
          if (allCovered) {
            coveredCount++;
            return;
          }
          if (rootName === "motion") {
            allowListedCount++;
            return;
          }
          if (/Selection|Hover|Outline|Xray/i.test(obj.name)) {
            allowListedCount++;
            return;
          }
          const matLabel = matList.map((m) => m.name || m.type || "Material").join(",");
          offenders.push({
            name: obj.name || obj.type || "(unnamed)",
            root: rootName,
            material: matLabel,
            reason: "visible on survey plate without stage shader coverage",
          });
        });
      };

      checkRoot("arch", roots.arch, false);
      checkRoot("riverfront", roots.riverfront, false);
      checkRoot("harbor", roots.harbor, false);
      checkRoot("living", roots.living, false);
      checkRoot("motion", roots.motion, false);
      checkRoot("agentChars", roots.agentChars, true);
      checkRoot("stage", roots.stage, true);

      return recordStageCoverageAudit({
        auditedAtMs: typeof performance !== "undefined" ? Math.round(performance.now() * 100) / 100 : 0,
        uStage: Math.round(mats.stageUniforms.uStage.value * 1000) / 1000,
        totalMeshes,
        coveredCount,
        hiddenCount,
        allowListedCount,
        offenderCount: offenders.length,
        offenders,
      });
    },

    dispose() {
      stageDisposed = true;
      if (reducedMotionMql && typeof reducedMotionMql.removeEventListener === "function") {
        reducedMotionMql.removeEventListener("change", onReducedMotionChange);
      }
      motion.setInkOverlayBridge?.(null);
      inkOverlay.dispose();
      medallions.dispose();
      lazyTokens?.dispose();
      lazyRibbons?.dispose();
      lazyDials?.dispose();
      seatTexture.dispose();
    },
  };
}
