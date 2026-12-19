/**
 * Project ERiDU — Deterministic Offline 4K Cinema Runtime API (`window.__ERIDU_CINEMA__`)
 *
 * Implements Executive Panel Blueprint §4.3 (`EriduCinemaApi` v1):
 *   - Atomic `renderFrameAt(tSec)` (evaluate -> apply -> await day -> pre-roll if non-sequential -> advanceFixedStep -> flush DOM)
 *   - Zero double-stepping (D3), pure f(t) camera pose resolution (§4.2), zero CSS transitions in cinema mode (§1.2)
 *   - Cleanly unmounts HUD chrome while keeping `<CinemaTitleLayer>` & optional `<CurtainOverlay>` hairline crisp at 4K!
 */

import type { BrandIntroFrame, BrandOutroFrame } from "./brand-intro";
import type { MountedObservatoryScene } from "./scene";
import type { StoryBeat } from "./story-beats";
import {
  buildAutoStoryboardFromBeats,
  evaluateStoryboardAtTime,
  getStoryboardDurationSec,
  parseSemanticCameraTarget,
  validateStoryboard,
  type ActiveTitleCard,
  type AutoStoryboardOptions,
  type EriduStoryboardV1,
  type EvaluatedCameraSpec,
  type EvaluatedStoryboardFrame,
  type SemanticAnchorName,
  type StoryboardCameraTarget,
  type StoryboardRenderTier,
} from "./storyboard";
import { episodeToStoryboard } from "./episode/episode-engine";
import { validateEpisodeManifest } from "./episode/episode-manifest";
import {
  DEFAULT_STAGE_FLOW_CONFIG,
  type AtmospherePreset,
  type InfoView,
  type ObservatoryState,
  type ResearchDayFrame,
  type StageFlowConfig,
} from "./types";
import {
  applyCustomFilterPreset,
  customFilterToLayers,
  customFilterToSignalFilter,
  fromStoryboardCustomFilter,
  resolveCustomFilterPatch,
  type CustomFilterConfig,
  type StoryboardCustomFilterInput,
  type StoryboardCustomFilterPatch,
} from "./ui/custom-filter-model";
import { clampCurtainRatio } from "./ui/curtain-overlay";

export type CinemaRenderTier = StoryboardRenderTier;

export interface CinemaStepSnapshot {
  renderCount: number;
  timeSec: number;
  drawCalls: number;
  triangles: number;
  frameReady: boolean;
}

export interface CinemaReadyInfo {
  runId: string;
  totalDays: number;
  afterlifeLastDay: number | null;
}

export interface CinemaFrameResult {
  frame: number;
  ready: true;
  day: number;
  shotId: string;
  ms: number;
}

export interface EriduCinemaApi {
  readonly version: 1;
  ready(): Promise<CinemaReadyInfo>;
  validate(sb: unknown): { ok: true; durationSec: number } | { ok: false; errors: string[] };
  load(
    sb: unknown,
    opts?: { fps?: number; tier?: CinemaRenderTier },
  ): Promise<{ frameCount: number; durationSec: number }>;
  /** Sprint 7 (v12.3.0): Load an `EpisodeManifestV1` directly for 100% offline 4K render parity. */
  loadEpisode(
    manifest: unknown,
    opts?: { fps?: number; tier?: CinemaRenderTier; reducedMotion?: boolean },
  ): Promise<{ frameCount: number; durationSec: number }>;
  renderFrameAt(tSec: number): Promise<CinemaFrameResult>;
  /** Sprint 7 (v12.3.0): Deterministic integer frame seek (`frameIndex / activeFps`). */
  seekFrame(frameIndex: number): Promise<CinemaFrameResult>;
  advanceFixedStep(dtSec: number): CinemaStepSnapshot;
  isFrameReady(): boolean;
  getRunStoryBeats(): StoryBeat[];
  buildAutoStoryboard(opts?: AutoStoryboardOptions): EriduStoryboardV1;
  renderProceduralAudioWav?(durationSec: number, opts?: { flashSec?: number; bpm?: number }): Promise<string>;
  unload(): void;
  /** Convenience runtime controls for ad-hoc scripting & interactive verification. */
  setRenderTier(tier: CinemaRenderTier): void;
  getRenderTier(): CinemaRenderTier;
  setCameraPose(pos: [number, number, number], target: [number, number, number], fovDeg?: number): void;
  setLayer(view: InfoView): void;
  setCustomFilter(cfg: StoryboardCustomFilterInput | CustomFilterConfig | null): void;
  setCurtain(enabled: boolean, xRatio01: number, rightView?: InfoView, hairline?: boolean): void;
  setDay(day: number): Promise<void>;
  setTheme(theme: "light" | "dark"): void;
  setAtmosphere(preset: AtmospherePreset): void;
  getStoryboard(): EriduStoryboardV1 | null;
}

export interface CinemaBrandOverlayState {
  intro: BrandIntroFrame | null;
  outro: BrandOutroFrame | null;
  watermark: boolean;
}

export interface CinemaRuntimeBridge {
  getScene: () => (MountedObservatoryScene & {
    setRenderTier?: (tier: CinemaRenderTier) => void;
    getRenderTier?: () => CinemaRenderTier;
    setClockMode?: (mode: "wall" | "fixed", opts?: { timeSec?: number }) => void;
    setCinemaClock?: (paused: boolean, timeSec?: number) => void;
    advanceFixedStep?: (dtSec: number) => CinemaStepSnapshot;
    stepCinemaFrame?: (dtSec: number) => CinemaStepSnapshot;
    isFrameReady?: () => boolean;
    precompileViews?: () => Promise<void>;
    setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
    setStageFlows?: (flows: StageFlowConfig) => void;
    setPolicyFocus?: (seat: string | null, circuitId: string | null) => void;
    resolveAnchor?: (
      name: SemanticAnchorName | `seat:${string}` | `monument:${string}` | { seat: string } | { monument: string },
    ) => { pos: [number, number, number]; radius: number } | null;
    setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
    setCameraPose: (pos: [number, number, number], target: [number, number, number], fovDeg?: number) => void;
    setFrame: (frame: ResearchDayFrame, opts?: { mode?: "preview" | "commit" }) => void;
  }) | null;
  getState: () => ObservatoryState;
  getFrame: () => ResearchDayFrame | null;
  getAfterlifeLastDay: () => number | null;
  getAtlasesLoaded: () => boolean;
  getChronicleBeats: () => StoryBeat[];
  patchState: (patch: Partial<ObservatoryState>) => void;
  setTheme: (theme: "light" | "dark") => void;
  setAfterlifeDay: (day: number | null) => void;
  setCinemaMode: (active: boolean) => void;
  setCinemaTitleCards: (cards: ActiveTitleCard[]) => void;
  setCinemaBrandOverlay?: (brand: CinemaBrandOverlayState) => void;
  setCinemaCurtainHairline: (hairline: boolean) => void;
  setLastThoughtOverlay: (
    state: { agentCount: number; totalPolicies: number; day: number; hasContinuation: boolean } | null,
  ) => void;
  setPolicyFocus?: (seat: string | null, circuitId: string | null) => void;
  applyCustomFilter: (cfg: CustomFilterConfig) => void;
  loadDayFrame: (sourceId: string, day: number) => Promise<ResearchDayFrame>;
  warmDayFrame: (sourceId: string, day: number) => void;
  switchRunId: (runId: string) => Promise<void>;
  commitLoadedFrame: (frame: ResearchDayFrame) => void;
}

const CINEMA_NO_TRANSITION_STYLE_ID = "eridu-cinema-no-transitions";

function setCinemaTransitionsDisabled(disabled: boolean): void {
  if (typeof document === "undefined") return;
  const existing = document.getElementById(CINEMA_NO_TRANSITION_STYLE_ID);
  if (disabled) {
    if (!existing) {
      const style = document.createElement("style");
      style.id = CINEMA_NO_TRANSITION_STYLE_ID;
      style.textContent = "*,*::before,*::after{transition:none!important;animation:none!important;}";
      document.head.appendChild(style);
    }
  } else if (existing) {
    existing.remove();
  }
}

function flushDomPaint(): Promise<void> {
  if (typeof requestAnimationFrame === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    Promise.resolve().then(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });
  });
}

function nextAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

const FALLBACK_SEMANTIC_ANCHORS: Readonly<Record<SemanticAnchorName, [number, number, number]>> = {
  castle: [0, 12, 0],
  citadel: [0, 12, 0],
  harbor: [0, 4, 58],
  harborMouth: [0, 4, 110],
  canalHead: [-34, 4, -75],
  lighthouse: [280, 18, 120],
  offshore: [0, 14, 240],
  seafront: [0, 6, 110],
  royalBridge: [-34, 6, 0],
  world: [0, 8, 0],
};

/**
 * Resolve any semantic camera target (`citadel`, `harborMouth`, `canalHead`, `lighthouse`, `offshore`,
 * `seafront`, `royalBridge`, `seat:<id>`, `monument:<kind>`, legacy `castle`/`harbor`/`world`, or `[x,y,z]`)
 * through the active scene's `WorldPlan` anchor resolver with safe fallbacks.
 */
export function resolveSemanticTargetPosition(
  target: StoryboardCameraTarget,
  bridge: Pick<CinemaRuntimeBridge, "getScene">,
): [number, number, number] {
  const sc = bridge.getScene();
  const parsed = parseSemanticCameraTarget(target);
  if (parsed.kind === "vec3") return parsed.pos;

  if (parsed.kind === "seat") {
    if (sc?.resolveAnchor) {
      const a = sc.resolveAnchor({ seat: parsed.seat }) ?? sc.resolveAnchor(`seat:${parsed.seat}`);
      if (a) return [a.pos[0], Math.max(4, a.pos[1] + 4), a.pos[2]];
    }
    const seatAnchor = sc?.getSeatAnchor?.(parsed.seat);
    if (seatAnchor) return [seatAnchor.pos[0], Math.max(4, seatAnchor.pos[1] + 4), seatAnchor.pos[2]];
    return [0, 8, 0];
  }

  if (parsed.kind === "monument") {
    if (sc?.resolveAnchor) {
      const a = sc.resolveAnchor({ monument: parsed.monument }) ?? sc.resolveAnchor(`monument:${parsed.monument}`);
      if (a) return [a.pos[0], Math.max(6, a.pos[1] + 5), a.pos[2]];
    }
    const castleFallback = sc?.getCastleAnchor?.();
    if (castleFallback) return [castleFallback.pos[0], Math.max(8, castleFallback.pos[1] + 6), castleFallback.pos[2]];
    return [0, 10, 0];
  }

  // Named world anchor (coastal + legacy aliases)
  if (sc?.resolveAnchor) {
    const direct = sc.resolveAnchor(parsed.name);
    if (direct) return [direct.pos[0], Math.max(4, direct.pos[1] + 5), direct.pos[2]];
    if (parsed.name === "citadel") {
      const alias = sc.resolveAnchor("castle");
      if (alias) return [alias.pos[0], Math.max(8, alias.pos[1] + 6), alias.pos[2]];
    }
    if (parsed.name === "harborMouth") {
      const alias = sc.resolveAnchor("harbor");
      if (alias) return [alias.pos[0], Math.max(4, alias.pos[1] + 5), alias.pos[2]];
    }
  }

  if (parsed.name === "castle" || parsed.name === "citadel") {
    const a = sc?.getCastleAnchor?.();
    if (a) return [a.pos[0], Math.max(8, a.pos[1] + 6), a.pos[2]];
  }
  return [...FALLBACK_SEMANTIC_ANCHORS[parsed.name]];
}

function resolveTargetPosition(
  target: StoryboardCameraTarget,
  bridge: CinemaRuntimeBridge,
): [number, number, number] {
  return resolveSemanticTargetPosition(target, bridge);
}

function sphericalToCameraPos(
  target: [number, number, number],
  distance: number,
  yawDeg: number,
  pitchDeg: number,
): [number, number, number] {
  const safeDist = Math.max(12, Math.min(1200, Number.isFinite(distance) ? distance : 185));
  const yaw = ((Number.isFinite(yawDeg) ? yawDeg : 30) * Math.PI) / 180;
  const pitch = (Math.max(5, Math.min(82, Number.isFinite(pitchDeg) ? pitchDeg : 28)) * Math.PI) / 180;
  const horiz = safeDist * Math.cos(pitch);
  const x = target[0] + horiz * Math.sin(yaw);
  const y = Math.max(3.5, target[1] + safeDist * Math.sin(pitch));
  const z = target[2] + horiz * Math.cos(yaw);
  return [x, y, z];
}

function collectStoryboardDays(sb: EriduStoryboardV1): number[] {
  const days = new Set<number>();
  for (const shot of sb.shots) {
    if (typeof shot.day === "number") {
      if (shot.day >= 1 && shot.day <= 100) days.add(Math.round(shot.day));
    } else if (shot.day && typeof shot.day === "object") {
      const lo = Math.max(1, Math.min(100, Math.round(Math.min(shot.day.from, shot.day.to))));
      const hi = Math.max(1, Math.min(100, Math.round(Math.max(shot.day.from, shot.day.to))));
      const step = hi - lo > 24 ? Math.ceil((hi - lo) / 16) : 1;
      for (let d = lo; d <= hi; d += step) days.add(d);
      days.add(hi);
    }
  }
  return [...days].sort((a, b) => a - b);
}

export function createCinemaApi(bridge: CinemaRuntimeBridge): EriduCinemaApi {
  let activeStoryboard: EriduStoryboardV1 | null = null;
  let activeFps = 30;
  let activeTier: CinemaRenderTier = "cinema_4k";
  let lastRenderedTimeSec: number | null = null;
  let lastRenderedShotId: string | null = null;
  let followSmoothedTarget: [number, number, number] | null = null;
  let dayLoadInFlight = false;

  const isFrameReady = (): boolean => {
    const sc = bridge.getScene();
    const f = bridge.getFrame();
    if (!sc || !f || dayLoadInFlight) return false;
    if (typeof sc.isFrameReady === "function") return sc.isFrameReady();
    return bridge.getAtlasesLoaded();
  };

  const ensureDayLoaded = async (targetDay: number): Promise<void> => {
    const st = bridge.getState();
    const curFrame = bridge.getFrame();
    const clampedDay = Math.max(1, Math.min(curFrame?.totalDays ?? 100, Math.round(targetDay)));
    if (curFrame && curFrame.day === clampedDay && curFrame.sourceId === st.sourceId) {
      return;
    }
    dayLoadInFlight = true;
    try {
      const loaded = await bridge.loadDayFrame(st.sourceId, clampedDay);
      bridge.commitLoadedFrame(loaded);
      bridge.getScene()?.setFrame(loaded, { mode: "commit" });
      bridge.patchState({ day: clampedDay, playing: false });
    } finally {
      dayLoadInFlight = false;
    }
  };

  const applyCamera = (cam: EvaluatedCameraSpec, dtSec: number): void => {
    const sc = bridge.getScene();
    if (!sc) return;
    const fovDeg = (cam as EvaluatedCameraSpec & { fovDeg?: number }).fovDeg;

    if (cam.kind === "preset" && cam.preset) {
      sc.setCameraPreset(cam.preset as Parameters<MountedObservatoryScene["setCameraPreset"]>[0]);
      return;
    }

    const rawTarget = resolveTargetPosition(
      cam.kind === "follow" && cam.seat ? { seat: cam.seat } : cam.target,
      bridge,
    );

    let target = rawTarget;
    if (cam.kind === "follow") {
      if (!followSmoothedTarget) {
        followSmoothedTarget = [...rawTarget];
      } else {
        // Analytic exponential smoothing in fixed dt (deterministic under sequential replay)
        const alpha = 1 - Math.exp(-Math.max(0, dtSec) * 4.5);
        followSmoothedTarget = [
          followSmoothedTarget[0] + (rawTarget[0] - followSmoothedTarget[0]) * alpha,
          followSmoothedTarget[1] + (rawTarget[1] - followSmoothedTarget[1]) * alpha,
          followSmoothedTarget[2] + (rawTarget[2] - followSmoothedTarget[2]) * alpha,
        ];
      }
      target = followSmoothedTarget;
    } else {
      followSmoothedTarget = null;
    }

    const pos: [number, number, number] =
      (cam.kind === "pose" || cam.kind === "pan") && cam.pos
        ? [cam.pos[0], cam.pos[1], cam.pos[2]]
        : sphericalToCameraPos(target, cam.distance, cam.yawDeg, cam.pitchDeg);

    sc.setCameraPose(pos, target, fovDeg);
  };

  const applyEvaluatedState = async (ev: EvaluatedStoryboardFrame, dtSec: number): Promise<void> => {
    const sc = bridge.getScene();
    const curFrame = bridge.getFrame();
    const totalDays = curFrame?.totalDays ?? 100;

    // 1. Day / Act II routing (integer boundaries only)
    if (ev.act2Day != null && ev.act2Day > totalDays) {
      await ensureDayLoaded(totalDays);
      bridge.setAfterlifeDay(ev.act2Day);
    } else if (ev.ceremony === "last_thought") {
      // Always load the run's true Act I cutoff day (e.g. Day 100 or Day 200) for ceremony fidelity
      bridge.setAfterlifeDay(null);
      await ensureDayLoaded(totalDays);
    } else {
      bridge.setAfterlifeDay(null);
      await ensureDayLoaded(ev.day);
    }

    // 2. Theme & Broadcast Title Cards & Brand Intro/Outro/Watermark & Curtain Hairline (DOM state)
    bridge.setTheme(ev.theme);
    const curtainHairline = (ev.curtain as { hairline?: boolean }).hairline ?? true;
    bridge.setCinemaCurtainHairline(curtainHairline);
    bridge.setCinemaTitleCards(ev.titleCards);
    bridge.setCinemaBrandOverlay?.({
      intro: ev.brandIntro,
      outro: ev.brandOutro,
      watermark: ev.watermark,
    });

    // 3. Build single unified ObservatoryState patch (Custom Filter / View / Curtain / Layers / Sprint 3 Stage)
    const ratio = clampCurtainRatio(ev.curtain.x);
    const resolvedStageFlows: StageFlowConfig | undefined = ev.stageFlows
      ? {
          mask: ev.stageFlows.mask ?? bridge.getState().stageFlows?.mask ?? DEFAULT_STAGE_FLOW_CONFIG.mask,
          harborSales:
            ev.stageFlows.harborSales ??
            bridge.getState().stageFlows?.harborSales ??
            DEFAULT_STAGE_FLOW_CONFIG.harborSales,
        }
      : undefined;
    const baseStatePatch: Partial<ObservatoryState> = {
      playing: false,
      atmospherePreset: ev.atmosphere,
      cinematicLens: ev.cinematicLens,
      showLabels: ev.layers.labels,
      showAgentPawns: ev.layers.pawns,
      showSpeechBubbles: ev.layers.speechBubbles,
      hideHud: ev.hideHud,
      splitCompare: ev.curtain.enabled,
      splitRatio: ev.curtain.enabled ? ratio : 0.5,
      ...(resolvedStageFlows ? { stageFlows: resolvedStageFlows } : {}),
      ...(ev.stageFocusSeat ? { selectedSeat: ev.stageFocusSeat } : {}),
    };

    let syncStatePatch: Partial<ObservatoryState> = { ...baseStatePatch };
    let focusSeats: ReadonlySet<string> | null = null;
    let focusDim = 1;

    if (ev.customFilter && (ev.customFilter as { enabled?: boolean }).enabled !== false) {
      const rawCf = ev.customFilter as unknown as Record<string, unknown>;
      const presetKey =
        typeof rawCf.preset === "string"
          ? rawCf.preset
          : typeof rawCf.presetId === "string"
            ? rawCf.presetId
            : null;
      let normalized: CustomFilterConfig;
      if (rawCf.layers && typeof rawCf.layers === "object") {
        // Apply canonical preset FIRST if specified so preset defaults (e.g. signal_nerves scoreColumns=false) are never overwritten by DEFAULT_CUSTOM_FILTER!
        const base = presetKey ? applyCustomFilterPreset(presetKey) : null;
        const resolved = resolveCustomFilterPatch(rawCf as unknown as StoryboardCustomFilterPatch);
        if (base) {
          const rawLayers = rawCf.layers as Record<string, unknown>;
          normalized = {
            ...base,
            enabled: typeof rawCf.enabled === "boolean" ? rawCf.enabled : base.enabled,
            presetId: base.presetId,
            selectedSeats: Array.isArray(rawCf.selectedSeats) ? resolved.selectedSeats : base.selectedSeats,
            dimBackground: typeof rawCf.dimBackground === "number" ? resolved.dimBackground : base.dimBackground,
            layers: {
              ...base.layers,
              ...(typeof rawLayers.cityBuildings === "boolean" ? { cityBuildings: rawLayers.cityBuildings } : {}),
              ...(typeof rawLayers.scoreColumns === "boolean" ? { scoreColumns: rawLayers.scoreColumns } : {}),
              ...(typeof rawLayers.citadelSpire === "boolean" ? { citadelSpire: rawLayers.citadelSpire } : {}),
              ...(typeof rawLayers.logarithmicScale === "boolean" ? { logarithmicScale: rawLayers.logarithmicScale } : {}),
              ...(typeof rawLayers.policyHeat === "boolean" ? { policyHeat: rawLayers.policyHeat } : {}),
              ...(typeof rawLayers.policyIntensityMin === "number" ? { policyIntensityMin: rawLayers.policyIntensityMin } : {}),
              ...(typeof rawLayers.tradeCorridors === "boolean" ? { tradeCorridors: rawLayers.tradeCorridors } : {}),
              ...(rawLayers.tradePathMode === "streets" || rawLayers.tradePathMode === "corridors" ? { tradePathMode: rawLayers.tradePathMode } : {}),
              ...(typeof rawLayers.tradeGood === "string" ? { tradeGood: rawLayers.tradeGood } : {}),
              ...(typeof rawLayers.signals === "boolean" ? { signals: rawLayers.signals } : {}),
              ...(rawLayers.signalChannels && typeof rawLayers.signalChannels === "object"
                ? { signalChannels: { ...base.layers.signalChannels, ...resolved.layers.signalChannels } }
                : {}),
              ...(typeof rawLayers.awakeState === "boolean" ? { awakeState: rawLayers.awakeState } : {}),
              ...(rawLayers.streetLife && typeof rawLayers.streetLife === "object"
                ? { streetLife: { ...base.layers.streetLife, ...resolved.layers.streetLife } }
                : {}),
            },
            thresholds: rawCf.thresholds ? resolved.thresholds : base.thresholds,
          };
        } else {
          normalized = resolved;
        }
      } else {
        normalized = fromStoryboardCustomFilter({
          ...(rawCf as unknown as StoryboardCustomFilterInput),
          ...(presetKey && !rawCf.preset ? { preset: presetKey } : {}),
        });
      }
      bridge.applyCustomFilter(normalized);
      if (normalized.selectedSeats.length > 0) {
        focusSeats = new Set(normalized.selectedSeats);
        focusDim = 1 - normalized.dimBackground;
      }
      const sig = customFilterToSignalFilter(normalized);
      const legacySigMode: ObservatoryState["signalFilter"] =
        sig.mode === "direct" || sig.mode === "market" ? sig.mode : "all";
      syncStatePatch = {
        ...baseStatePatch,
        view: ev.curtain.enabled ? ev.curtain.rightView : (normalized.enabled ? "custom" : bridge.getState().view),
        customFilter: normalized,
        layers: customFilterToLayers(normalized),
        signalFilter: legacySigMode,
        signalChannels: sig.channelMap,
        tradePathMode: normalized.layers.tradePathMode,
        tradeGood: normalized.layers.tradeGood,
        showAgentPawns: normalized.layers.streetLife.pawns,
        showTrafficInAnalysis: normalized.layers.streetLife.carts,
        selectedSeat: normalized.selectedSeats.length === 1 ? normalized.selectedSeats[0]! : null,
      };
      bridge.patchState(syncStatePatch);
    } else {
      const nextView = ev.curtain.enabled ? ev.curtain.rightView : ev.view;
      if (ev.stageFocusSeat) {
        focusSeats = new Set([ev.stageFocusSeat]);
        focusDim = 0.35;
      }
      syncStatePatch = {
        ...baseStatePatch,
        view: nextView,
      };
      bridge.patchState(syncStatePatch);
    }

    bridge.setPolicyFocus?.(ev.policyPlateSeat, ev.policyCircuitId);

    // 4. Act I Cutoff "The Last Thought" Ceremony overlay
    // Step 1 already loaded totalDays, so f.day === f.totalDays and policy telemetry always match.
    if (ev.ceremony === "last_thought") {
      const f = bridge.getFrame();
      const hasCont = (bridge.getAfterlifeLastDay() ?? 0) > (f?.totalDays ?? totalDays);
      bridge.setLastThoughtOverlay(
        f
          ? {
              agentCount: f.agentCount,
              totalPolicies: f.totalPolicies,
              day: f.day,
              hasContinuation: hasCont,
            }
          : null,
      );
    } else {
      bridge.setLastThoughtOverlay(null);
    }

    // 5. Commit Preact DOM + let all React useEffects settle BEFORE pushing final WebGL state & stepping!
    await flushDomPaint();

    // 6. Enforce exact deterministic WebGL scene state AFTER React effects (prevents useEffect([theme]) or stale stateRef lag!)
    if (resolvedStageFlows) {
      sc?.setStageFlows?.(resolvedStageFlows);
    }
    sc?.setPolicyFocus?.(ev.policyPlateSeat, ev.policyCircuitId);
    if (ev.curtain.enabled) {
      sc?.setCurtainSplit?.(true, ratio, ev.curtain.rightView);
    } else {
      sc?.setCurtainSplit?.(false, 0.5, ev.view);
    }
    sc?.setFocusSeats?.(focusSeats, focusDim);
    sc?.updateState?.({ ...bridge.getState(), ...syncStatePatch });
    sc?.setAtmospherePreset(ev.atmosphere);
    sc?.setCinematicLens(ev.cinematicLens);
    if (ev.ceremony === "last_thought") {
      sc?.setInferenceState?.(ev.shotProgress01 > 0.72 ? "machine" : "shutting", {
        durationMs: 2400,
      });
    } else if (ev.act2Day == null) {
      sc?.setInferenceState?.("live");
    } else {
      sc?.setInferenceState?.("machine");
    }

    // 7. Pure f(t) Camera Pose (bypasses damping!)
    applyCamera(ev.camera, dtSec);
  };

  const advanceFixedStep = (dtSec: number): CinemaStepSnapshot => {
    const sc = bridge.getScene();
    const safeDt = Math.max(0, Number.isFinite(dtSec) ? dtSec : 0);
    if (sc?.advanceFixedStep) {
      return sc.advanceFixedStep(safeDt);
    }
    if (sc?.stepCinemaFrame) {
      return sc.stepCinemaFrame(safeDt);
    }
    return {
      renderCount: 0,
      timeSec: 0,
      drawCalls: 0,
      triangles: 0,
      frameReady: isFrameReady(),
    };
  };

  const api: EriduCinemaApi = {
    version: 1,

    async ready(): Promise<CinemaReadyInfo> {
      const deadline = Date.now() + 45_000;
      while (Date.now() < deadline) {
        if (isFrameReady()) {
          const f = bridge.getFrame()!;
          return {
            runId: f.runName || f.sourceId,
            totalDays: f.totalDays,
            afterlifeLastDay: bridge.getAfterlifeLastDay(),
          };
        }
        await new Promise((r) => setTimeout(r, 80));
      }
      throw new Error("Timed out waiting for __ERIDU_CINEMA__.ready()");
    },

    validate(sb: unknown) {
      if (sb && typeof sb === "object" && Array.isArray((sb as { chapters?: unknown }).chapters)) {
        const epRes = validateEpisodeManifest(sb);
        if (!epRes.ok || !epRes.manifest) return { ok: false, errors: epRes.errors };
        const compiled = episodeToStoryboard(epRes.manifest);
        const sbRes = validateStoryboard(compiled);
        if (!sbRes.ok) return { ok: false, errors: sbRes.errors };
        return { ok: true, durationSec: getStoryboardDurationSec(sbRes.storyboard) };
      }
      const res = validateStoryboard(sb);
      if (!res.ok) return { ok: false, errors: res.errors };
      return { ok: true, durationSec: getStoryboardDurationSec(res.storyboard) };
    },

    async loadEpisode(
      manifest: unknown,
      opts?: { fps?: number; tier?: CinemaRenderTier; reducedMotion?: boolean },
    ) {
      const epRes = validateEpisodeManifest(manifest);
      if (!epRes.ok || !epRes.manifest) {
        throw new Error(`Invalid episode manifest: ${epRes.errors.join("; ")}`);
      }
      const compiled = episodeToStoryboard(epRes.manifest, {
        fps: opts?.fps ?? 30,
        reducedMotion: opts?.reducedMotion,
      });
      return api.load(compiled, { fps: opts?.fps, tier: opts?.tier });
    },

    async load(sb: unknown, opts?: { fps?: number; tier?: CinemaRenderTier }) {
      if (sb && typeof sb === "object" && Array.isArray((sb as { chapters?: unknown }).chapters)) {
        return api.loadEpisode(sb, opts);
      }
      const res = validateStoryboard(sb);
      if (!res.ok) {
        throw new Error(`Invalid storyboard: ${res.errors.join("; ")}`);
      }
      const storyboard = res.storyboard;
      activeStoryboard = storyboard;
      activeFps = Math.max(1, Math.min(120, Math.round(opts?.fps ?? storyboard.fps ?? 30)));
      activeTier = opts?.tier ?? storyboard.renderTier ?? "cinema_4k";
      lastRenderedTimeSec = null;
      lastRenderedShotId = null;
      followSmoothedTarget = null;

      // Switch run if storyboard explicitly targets a different run
      if (storyboard.runId) {
        const cur = bridge.getFrame();
        const curName = (cur?.runName ?? "").toLowerCase();
        const curId = (cur?.sourceId ?? "").toLowerCase();
        const want = storyboard.runId.toLowerCase();
        if (curName !== want && curId !== want && curId !== `cities/${want}` && !curId.includes(`/${want}/`)) {
          await bridge.switchRunId(storyboard.runId);
          await api.ready();
        }
      }

      const sc = bridge.getScene();
      setCinemaTransitionsDisabled(true);
      bridge.setCinemaMode(true);
      bridge.patchState({ playing: false, hideHud: storyboard.hideHud !== false });

      sc?.setRenderTier?.(activeTier);
      if (sc?.setClockMode) sc.setClockMode("fixed", { timeSec: 0 });
      else sc?.setCinemaClock?.(true, 0);

      // Prefetch referenced days cleanly so day transitions during render are instant
      const src = bridge.getState().sourceId;
      for (const d of collectStoryboardDays(storyboard)) {
        bridge.warmDayFrame(src, d);
      }

      // Precompile shaders for every view variant if available
      if (sc?.precompileViews) {
        await sc.precompileViews();
      }

      const durationSec = getStoryboardDurationSec(storyboard);
      const frameCount = Math.max(1, Math.round(durationSec * activeFps));
      return { frameCount, durationSec };
    },

    async renderFrameAt(tSec: number): Promise<CinemaFrameResult> {
      const t0 = performance.now();
      if (!activeStoryboard) {
        throw new Error("No storyboard loaded. Call __ERIDU_CINEMA__.load(sb) first.");
      }
      const sc = bridge.getScene();
      const dt = 1 / activeFps;
      const ev = evaluateStoryboardAtTime(activeStoryboard, tSec);

      // Determine whether this frame is sequential (+dt from previous) or a seek requiring fixed-clock pre-roll
      const isSequential =
        lastRenderedTimeSec !== null &&
        lastRenderedShotId === ev.shotId &&
        Math.abs(tSec - (lastRenderedTimeSec + dt)) <= dt * 0.35;

      if (!isSequential) {
        // Reset fixed clock deterministically to shot-local origin and pre-roll up to 8 frames if mid-shot
        const shotStartSec = Math.max(0, tSec - ev.shotLocalSec);
        if (sc?.setClockMode) sc.setClockMode("fixed", { timeSec: shotStartSec });
        else sc?.setCinemaClock?.(true, shotStartSec);
        followSmoothedTarget = null;
      }

      await applyEvaluatedState(ev, dt);

      // Single atomic fixed-step advance (fixes D3 double-stepping!)
      if (!isSequential && ev.shotLocalSec > dt * 0.5) {
        const preSteps = Math.min(8, Math.max(1, Math.round(ev.shotLocalSec / dt)));
        const stepDt = ev.shotLocalSec / preSteps;
        for (let k = 0; k < preSteps; k++) {
          advanceFixedStep(stepDt);
        }
      } else {
        advanceFixedStep(lastRenderedTimeSec === null ? 0 : dt);
      }

      lastRenderedTimeSec = tSec;
      lastRenderedShotId = ev.shotId;

      // Present the freshly rendered WebGL buffer + committed DOM cleanly before screenshot capture
      await nextAnimationFrame();

      const frameIdx = Math.max(0, Math.round(tSec * activeFps));
      return {
        frame: frameIdx,
        ready: true,
        day: ev.act2Day ?? ev.day,
        shotId: ev.shotId,
        ms: Number((performance.now() - t0).toFixed(2)),
      };
    },

    async seekFrame(frameIndex: number): Promise<CinemaFrameResult> {
      const safeIdx = Math.max(0, Math.floor(Number.isFinite(frameIndex) ? frameIndex : 0));
      const tSec = safeIdx / activeFps;
      const res = await api.renderFrameAt(tSec);
      return { ...res, frame: safeIdx };
    },

    advanceFixedStep,
    isFrameReady,

    getRunStoryBeats(): StoryBeat[] {
      return [...bridge.getChronicleBeats()];
    },

    buildAutoStoryboard(opts?: AutoStoryboardOptions): EriduStoryboardV1 {
      const f = bridge.getFrame();
      const runId = f?.runName || f?.sourceId || "eridu-run";
      return buildAutoStoryboardFromBeats(runId, bridge.getChronicleBeats(), {
        totalDays: f?.totalDays ?? 100,
        afterlifeLastDay: bridge.getAfterlifeLastDay() ?? undefined,
        fps: 30,
        width: 3840,
        height: 2160,
        ...opts,
      });
    },

    async renderProceduralAudioWav(
      durationSec: number,
      opts?: { flashSec?: number; bpm?: number },
    ): Promise<string> {
      const { renderProceduralStingWavBase64 } = await import("./dawn-sting");
      return renderProceduralStingWavBase64(durationSec, opts);
    },

    unload(): void {
      activeStoryboard = null;
      lastRenderedTimeSec = null;
      lastRenderedShotId = null;
      followSmoothedTarget = null;
      setCinemaTransitionsDisabled(false);
      bridge.setCinemaTitleCards([]);
      bridge.setCinemaBrandOverlay?.({ intro: null, outro: null, watermark: false });
      bridge.setLastThoughtOverlay(null);
      bridge.setPolicyFocus?.(null, null);
      bridge.setCinemaMode(false);
      const sc = bridge.getScene();
      sc?.setPolicyFocus?.(null, null);
      sc?.setFocusSeats?.(null);
      if (sc?.setClockMode) sc.setClockMode("wall");
      else sc?.setCinemaClock?.(false);
      sc?.setRenderTier?.("interactive");
      bridge.patchState({ hideHud: false });
    },

    setRenderTier(tier: CinemaRenderTier): void {
      activeTier = tier;
      bridge.getScene()?.setRenderTier?.(tier);
    },

    getRenderTier(): CinemaRenderTier {
      return bridge.getScene()?.getRenderTier?.() ?? activeTier;
    },

    setCameraPose(pos: [number, number, number], target: [number, number, number], fovDeg?: number): void {
      bridge.getScene()?.setCameraPose(pos, target, fovDeg);
    },

    setLayer(view: InfoView): void {
      bridge.patchState({ view });
    },

    setCustomFilter(cfg: StoryboardCustomFilterInput | CustomFilterConfig | null): void {
      if (!cfg) {
        bridge.getScene()?.setFocusSeats?.(null);
        bridge.patchState({ view: "city" });
        return;
      }
      const resolved =
        "version" in cfg && cfg.version === 1
          ? (cfg as CustomFilterConfig)
          : fromStoryboardCustomFilter(cfg as StoryboardCustomFilterInput);
      bridge.applyCustomFilter(resolved);
    },

    setCurtain(enabled: boolean, xRatio01: number, rightView?: InfoView, hairline = true): void {
      const r = clampCurtainRatio(xRatio01);
      bridge.setCinemaCurtainHairline(hairline);
      bridge.getScene()?.setCurtainSplit?.(enabled, r, rightView);
      bridge.patchState({
        splitCompare: enabled,
        splitRatio: r,
        ...(rightView ? { view: rightView } : {}),
      });
    },

    async setDay(day: number): Promise<void> {
      await ensureDayLoaded(day);
    },

    setTheme(theme: "light" | "dark"): void {
      bridge.setTheme(theme);
    },

    setAtmosphere(preset: AtmospherePreset): void {
      bridge.getScene()?.setAtmospherePreset(preset);
      bridge.patchState({ atmospherePreset: preset });
    },

    getStoryboard(): EriduStoryboardV1 | null {
      return activeStoryboard;
    },
  };

  return api;
}

declare global {
  interface Window {
    __ERIDU_CINEMA__?: EriduCinemaApi;
    __ERIDU_RENDER_COUNT__?: number;
  }
}
