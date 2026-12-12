import { getAgentColorIdentity } from "./avatar-mannequin";
import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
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
import { createAssetRegistry, disposeAssetRegistry, type AssetRegistry } from "./assets";
import { buildCityRoadGraph, pickHexIdAt, seedOf, type CityRoadGraph } from "./grid";
import { createHarborShipsSystem } from "./harbor-ships";
import { createRiverfront, settlementStage } from "./riverfront";
import { createDistrictStudy, deltaColor, signed, type Measure } from "./district-change";
import {
  atmospherePalette,
  createLivingCity,
  renderDistanceMultiplier,
  type LivingCityStats,
} from "./living-city";
import { createLightingAndPost, createObservatoryMaterials, MUTED_ROOF_PALETTE } from "./materials";
import { createCityMotion, type OverlayArcPickInfo } from "./motion";
import { awaitPrefetchDay } from "./run-adapter";
import {
  ARCHITECTURAL_STYLE_BY_ID,
  DEFAULT_ARCHITECTURAL_STYLE,
  DEFAULT_ROAD_APPEARANCE,
  MAX_BUILDING_LEVEL,
  type ArchitecturalStyleId,
  type AtmospherePreset,
  type CrossStyleStack,
  type InfoView,
  type MachineEraVisualState,
  type ObservatoryState,
  type ObservatoryTelemetry,
  type OpenEriduTheme,
  type ProjectedLabel,
  type RenderDistancePreset,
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
  atmospherePreset: AtmospherePreset;
  cinematicLens: boolean;
  livingCity: boolean;
  cameraFar: number;
  fogDensity: number;
}

export type ShowcaseCameraPreset =
  | ZoomTier
  | "hero"
  | "street_close"
  | "river_bridge"
  | "skyline"
  | "overview"
  | "citadel"
  | "harbor"
  | "suburbs";

export interface ProjectedOverlayArcCallout {
  arc: OverlayArcPickInfo;
  sx: number;
  sy: number;
  pinned: boolean;
}

/** C7-SK-1: Extra viewport safe insets (px) for open HUD drawers (New Run Studio, Active Jobs, ProductionStage, Inspectors). */
export interface HudSafeInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface MountedObservatoryScene {
  updateState(state: ObservatoryState): void;
  setFrame(frame: ResearchDayFrame): void;
  prepareFrame(next:ResearchDayFrame,imminent?:boolean):Promise<void>;
  setDistrictStudy(anchor: ResearchDayFrame | null, metric: Measure): void;
  focusSeat(seat: string): void;
  watchJourney(id: string, report: (progress: number | null, queued: boolean) => void): boolean;
  stopJourney(): void;
  focusBuilding(worldPos: readonly [number, number, number], radius?: number): void;
  setHideHud(hidden: boolean): void;
  /** C7-SK-1: Dynamic extra HUD drawer insets (px) so open slide-overs/ProductionStage never slice 3D bubbles or nameplates. */
  setHudSafeInsets(insets: HudSafeInsets): void;
  clearPinnedOverlayArc(): void;
  setCameraPreset(preset: ShowcaseCameraPreset): void;
  setCameraPose(pos: [number, number, number], target: [number, number, number]): void;
  getCameraPose(): number[];
  setPausedRender(paused: boolean): void;
  setMachineEraVisual(visual: MachineEraVisualState): void;
  getBuildingScaleRatio(): number;
  getRisingLotDebug(): RisingLotDebug;
  captureDataUrl(): string | null;
  captureSnapshotPng(): string | null;
  /** Studio & Settings: viewer render distance (`near` 0.65x | `balanced` 1.0x | `far` 1.55x | `ultra` 2.45x). */
  setRenderDistance(preset: RenderDistancePreset): void;
  /** Studio & Settings: city lighting & sky preset (`golden_hour` | `mediterranean` | `cyber_dusk`). */
  setAtmospherePreset(preset: AtmospherePreset): void;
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
  dispose(): void;
}

export interface ObservatoryCallbacks {
  onScoreHover?: (seat:string|null)=>void;
  onPresented?: (frame: ResearchDayFrame) => void;
  onTelemetry?: (t: ObservatoryTelemetry) => void;
  onLabels?: (labels: ProjectedLabel[]) => void;
  onBubbles?: (bubbles: SpeechBubbleAnchor[]) => void;
  onSelectSeat?: (seat: string | null) => void;
  onVessel?: (v:import("./harbor-ships").VesselObservation|null)=>void;
  onSelectCart?: (cartId: string | null) => void;
  onSelectBuilding?: (building: SelectedBuilding | null) => void;
  onOverlayArcCallout?: (callout: ProjectedOverlayArcCallout | null) => void;
  onStatePatch?: (patch: Partial<ObservatoryState>) => void;
  getRuns?: () => RunOption[];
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
const MAX_DIST = 1320;

const _groundPlane = new Plane(new Vector3(0, 1, 0), 0);
const _raycaster = new Raycaster();
const _ndc = new Vector2();
const _hit = new Vector3();
const _proj = new Vector3();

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
): MountedObservatoryScene {
  let state: ObservatoryState = { ...initialState };
  let graphics=normalizeGraphics(state.graphics);
  let frame: ResearchDayFrame | null = null;
  let pendingPresentation = false;
  let graph: CityRoadGraph | null = null;
  let disposed = false;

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
  // Detect integrated/software GPUs so we NEVER overwrite `@art-textures`'s `DPR = 1.0` fill optimization!
  const glCtx = renderer.getContext();
  const dbgExt = glCtx.getExtension("WEBGL_debug_renderer_info");
  const gpuVendorStr = dbgExt ? String(glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || "") : "";
  const isIntegratedGpu = /Intel|UHD|Iris|HD Graphics|SwiftShader|llvmpipe/i.test(gpuVendorStr);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isIntegratedGpu ? 1.0 : 1.5));

  const scene = new Scene();
  const camera = new PerspectiveCamera(42, 16 / 9, 2.2, 4800);

  const mats = createObservatoryMaterials(renderer);
  scene.environment = mats.envMap;

  /**
   * Shader-based shadow suppression for Trade & Split Compare Right Half:
   *   - Drives `@art-textures`'s `mats.uniforms.uDisableShadows` directly so `sunLight.castShadow` NEVER toggles
   *     per frame in Split Compare (ZERO lighting/shader program state churn -> +10–15 FPS Split win!).
   */
  function applyShadowSuppression(disableShadows: boolean) {
    if(graphics.shadows==='off')return;
    if (mats.uniforms?.uDisableShadows) {
      mats.uniforms.uDisableShadows.value = disableShadows ? 1.0 : 0.0;
      lighting.sunLight.castShadow = true;
    } else {
      const want = !disableShadows;
      if (lighting.sunLight.castShadow !== want) {
        lighting.sunLight.castShadow = want;
        if (want) shadowDirty = true;
      }
    }
  }

  const assets = createAssetRegistry();
  const lighting = createLightingAndPost(renderer, scene, camera);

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

  const arch = createCityArchitecture(mats, assets);
  const motion = createCityMotion(mats, assets);
  const living = createLivingCity();
  const riverfront = createRiverfront(mats.riverWaterMat,assets,mats,
    ()=>new Worker(new URL('./courts.worker.ts',import.meta.url),{type:'module'}),
    ()=>{shadowDirty=true;markFrameDirty()});
  let lastStage=-1;
  scene.add(riverfront.group);
  const score = createScoreColumns();
  scene.add(score.group);
  function scoreHit(x:number, rect:DOMRect) {
    if(!score.markers.size || (state.splitCompare && x-rect.left < rect.width*(state.splitRatio??.5)))return null;
    return score.hit(_raycaster);
  }
  function drawLens(draw:()=>void){
    score.group.visible=score.markers.size>0;
    riverfront.guilds.visible=!showsColumns(state);
    if(riverfront.guilds.visible && (state.view!=="city" || state.splitCompare)){
      const custom=state.view==="custom" ? state.layers??defaults : null;
      riverfront.tintGuilds(custom?.sleep?"awake":custom?.policies || state.view==="city"?"policies":state.view,arch.districtPigment);
    }
    if(score.group.visible)arch.drawWithColumns(score.markers,draw);
    else draw();
  }
  function activity(isLens:boolean){
    const layers=isLens && state.view==="custom" ? state.layers??defaults : null;
    const walkers=layers?.walkers??(livingCityOn && graphics.crowds);
    motion.setStreetActivity(walkers,layers?.carts??true);
    riverfront.setActivity(walkers,livingCityOn && graphics.fountains);
    agentChars.setVisible((layers?.pawns??state.showAgentPawns??true) && !machineEraState.active && !galleryMode);
  }
  const districtStudy = createDistrictStudy();
  scene.add(districtStudy.group);
  function setDistrictStudy(anchor: ResearchDayFrame | null, metric: Measure) {
    districtStudy.set(anchor,metric);
    districtStudy.rebuild(frame,graph);
    emitProjectedLabels();
    markFrameDirty();
  }
  const harborShips = createHarborShipsSystem();
  const agentChars = createAgentCharacters3D();
  let actorsDirty=true;
  const paint = cityVisibility([arch.group,motion.group,riverfront.group,agentChars.group,harborShips.group]);
  const multiDraw=renderer.extensions.has("WEBGL_multi_draw");
  const actors = [createActorBatch(agentChars.group,multiDraw), createActorBatch(harborShips.group,multiDraw)];
  arch.setExternalSystems({ agentCharacters: true, harborShips: true });
  scene.add(arch.group, motion.group, living.group, harborShips.group, agentChars.group);

  // ---------------------------------------------------------------- Studio Render Settings (Render Distance / Atmosphere / Lens / Living City)
  let renderDistancePreset: RenderDistancePreset = state.renderDistance ?? "far";
  let renderDistMult = renderDistanceMultiplier(renderDistancePreset);
  let atmospherePreset: AtmospherePreset = state.atmospherePreset ?? "golden_hour";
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
    const hidden = hideHudMode || Boolean(state.cinema);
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
    if (frame) riverfront.setBeacon(arch.getHarborBerthAnchor(),next ?? frame.cityTierLevel ?? frame.castle.level);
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

  /** Re-applies the render-distance fog scale on top of whatever base density the active lighting path wrote. */
  function syncFogDistance() {
    const fog = scene.fog as { density?: number } | null;
    if (!fog || typeof fog.density !== "number") return;
    if (fog.density !== fogWrittenDensity) fogBaseDensity = fog.density;
    const next = fogBaseDensity * fogDistScale * ({off:0,light:.46,natural:1})[graphics.haze];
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
  let shadowDirty = true;
  let followupSun=false;
  let yaw = 0.56;
  let desiredYaw = 0.56;
  let pitch = 0.62; // ~35.5 deg daylight Caesar III / Cities: Skylines angle
  let desiredPitch = 0.62;
  let dist = 215;
  let desiredDist = 215;
  let hasInitialCameraFramed = false;
  const initialPose = new URLSearchParams(location.search).get("pose")?.split(",").map(Number);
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
      const off = atmospherePalette(effectiveAtmospherePreset()).sunOffset;
      sunX = off[0];
      sunY = off[1];
      sunZ = off[2];
    }
    // Keep directional sun cleanly elevated above tall OpenEridu skyscrapers so upper spires cast full shadow ribbons!
    const skyline = arch.getSkylineBounds();
    if (skyline.maxHeight > 18) {
      sunY = Math.max(sunY, skyline.maxHeight * 2.1 + 92);
    }
    lighting.sunLight.position.set(target.x + sunX, sunY, target.z + sunZ);
    lighting.sunLight.target.position.set(target.x, 0, target.z);
    lighting.sunLight.target.updateMatrixWorld();
    lighting.skyUniforms.uSunDir.value.set(sunX, sunY, sunZ).normalize();
    const qKey = Math.round(sunY);
    if (qKey !== lastSunElevKey) {
      lastSunElevKey = qKey;
      shadowDirty = true;
    }
  }

  function syncCameraFromSpherical() {
    target.y = Math.max(MIN_TARGET_Y, target.y);
    desiredTarget.y = Math.max(MIN_TARGET_Y, desiredTarget.y);
    const horiz = Math.cos(pitch) * dist;
    const alt = Math.max(MIN_CAMERA_Y, target.y + Math.sin(pitch) * dist);
    camera.position.set(
      target.x + Math.sin(yaw) * horiz,
      alt,
      target.z + Math.cos(yaw) * horiz,
    );
    // Smooth horizon gaze lift ONLY when tilted low (< ~15° elevation) so sweeping down to 86° frames a dramatic skyline + huge cloud sky!
    // Preserves 100% identical framing at all standard presets (`street` 0.44, `macro` 0.48, `district` 0.60).
    const lowTiltT = clamp((0.26 - pitch) / Math.max(0.001, 0.26 - MIN_PITCH), 0, 1);
    const skyLookLift = lowTiltT * lowTiltT * clamp(dist * 0.16, 4, 24) * Math.min(1, (dist-MIN_DIST)/(24-MIN_DIST));
    _lookAtPt.set(target.x, target.y + skyLookLift, target.z);
    camera.lookAt(_lookAtPt);
    camera.updateMatrixWorld();
    // Keep photographic cloud skybox centered on camera XZ so horizon haze never drifts when panning across the valley!
    lighting.skyDome.position.set(camera.position.x, 0, camera.position.z);

    // Dynamic altitude-scaled near plane -> 11x depth-buffer precision at N=100 Macro (zero river Z-fighting!)
    const desiredNear = Math.max(Math.min(.8,dist*.04), alt * 0.015);
    if (Math.abs(camera.near - desiredNear) > 0.15) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }

    // High-FPS Quantized Shadow-Map Sync: NEVER re-rasterize directional shadows while smoothly orbiting or tiny panning!
    // Triggers ONLY on LOD tier change, >= 10u target displacement, or >= 22% altitude shift.
    const tier = detectZoomTier(alt);
    const altRatioDelta =
      lastShadowAlt <= 0 ? 1 : Math.abs(alt - lastShadowAlt) / Math.max(1, lastShadowAlt);
    if (
      tier !== lastLodTier ||
      lastShadowTarget.distanceToSquared(target) >= 100 ||
      altRatioDelta >= 0.22 ||
      lastShadowDist < 0
    ) {
      lastLodTier = tier;
      lastShadowTarget.copy(target);
      lastShadowDist = dist;
      lastShadowAlt = alt;
      syncSunPositionForTarget();
      const skyline = arch.getSkylineBounds();
      const tallPad = skyline.maxHeight > 18 ? skyline.maxHeight * 1.55 : 0;
      lighting.setShadowExtent(clamp((dist * 0.92 + tallPad) * shadowCoverageScale, 85, 680 * shadowCoverageScale));
      shadowDirty = true;
    }

    // Drive 3-Tier Zoom-Out Map Simplification (`Close < 95`, `Mid 95..280`, `Macro >= 280`) + Street Per-Bucket Distance LOD
    // Render Distance: architecture divides by its own multiplier internally; motion receives the effective altitude.
    arch.setCameraFocus(target.x, target.z);
    arch.setLodAltitude(alt);
    motion.setLodAltitude(alt / renderDistMult);
    living.setCameraState(target.x, target.z, alt);
    harborShips.setLodAltitude(alt, renderDistMult);
    agentChars.setLodAltitude(alt, renderDistMult);
    cameraDirty = false;
    overlaysDirty = true;
    aqueductVisDirty = true;
    markFrameDirty();
  }

  let showcaseToastUntilMs = 0;

  function applyCameraPreset(
    preset: ShowcaseCameraPreset,
    immediate = false,
  ) {
    stopJourney();
    if (
      preset === "overview" ||
      preset === "citadel" ||
      preset === "harbor" ||
      preset === "street" ||
      preset === "street_close" ||
      preset === "suburbs" ||
      preset === "skyline"
    ) {
      showcaseToastUntilMs = performance.now() + 4500;
    }
    const outer = graph?.outerRadius ?? 210;
    const cn = graph?.nodes[0];
    if (preset === "street" || preset === "street_close") {
      const focusNode = state.selectedSeat && graph?.byId.has(state.selectedSeat)
        ? graph.nodes[graph.byId.get(state.selectedSeat)!]!
        : cn ?? { x: 8, z: 0 };
      desiredTarget.set(focusNode.x, MIN_TARGET_Y, focusNode.z);
      // Full-silhouette Street framing: keeps entire Sovereign Citadel dome + sunlit street promenade unobstructed!
      desiredDist = preset === "street_close" ? 62 : 84;
      desiredPitch = 0.42;
      desiredYaw = 0.54;
    } else if (preset === "citadel") {
      // Curated Showcase: Sovereign Citadel Piazza, royal cypresses, market stalls & downtown mid-rise skyline
      desiredTarget.set(cn ? cn.x : 14, MIN_TARGET_Y + 3.5, cn ? cn.z + 5.0 : 5);
      desiredDist = 82;
      desiredPitch = 0.42;
      desiredYaw = 0.52;
    } else if (preset === "harbor") {
      // Curated Showcase: Riverfront, Stone Bridges, Customs Harbor, Pharos Beacon & docking trade ships
      const berth = arch.getHarborBerthAnchor();
      desiredTarget.set(berth.x - 4.0, MIN_TARGET_Y + 1.5, berth.z + 2.0);
      desiredDist = 78;
      desiredPitch = 0.44;
      desiredYaw = -0.68;
    } else if (preset === "suburbs") {
      // Curated Showcase: Concentric skyline taper, suburban cottage skirt, golden wheat fields & olive groves
      const subR = Math.max(54, outer * 0.46);
      desiredTarget.set(subR * 0.82, MIN_TARGET_Y + 1.0, subR * 0.66);
      desiredDist = 132;
      desiredPitch = 0.38;
      desiredYaw = 0.72;
    } else if (preset === "overview") {
      // Curated Showcase: Grand Metropolis Valley framing Eridu Citadel, Euphrates bend, bridges, skyline taper & farmland
      desiredTarget.set(cn ? cn.x * 0.32 : -4, MIN_TARGET_Y, cn ? cn.z * 0.36 : 4);
      desiredDist = clamp(outer * 0.94, 188, 270);
      desiredPitch = 0.56;
      desiredYaw = 0.54;
    } else if (preset === "skyline") {
      // Unclipped heroic skyline framing centered on exact geometric midpoint of all placed skyscrapers,
      // computing perspective frustum distance from BOTH horizontal `spanRadius` AND vertical `crownClearH`
      // so ZERO towers clip left, right, or top at 1440×900 or 1280×720 on Ziggurat Metro & Crimson Basalt!
      const skyline = arch.getSkylineBounds();
      const cx = skyline.towerCount > 0 ? skyline.centerX : (cn ? cn.x * 0.4 : 0);
      const cz = skyline.towerCount > 0 ? skyline.centerZ : (cn ? cn.z * 0.4 : 0);
      const crownClearH = Math.max(28, skyline.maxHeight * 1.24);
      const focusY = Math.max(MIN_TARGET_Y, Math.min(46, crownClearH * 0.36));
      const vFovRad = (camera.fov * Math.PI) / 180;
      const aspect = Math.max(1.2, camera.aspect || 16 / 9);
      const hFovHalf = Math.atan(Math.tan(vFovRad * 0.5) * aspect);
      const effectiveSpan = Math.max(26, skyline.spanRadius);
      const distForWidth = (effectiveSpan * 1.34) / Math.max(0.35, Math.sin(hFovHalf));
      const distForHeight =
        (crownClearH * 0.68) / Math.max(0.28, Math.tan(vFovRad * 0.5)) + effectiveSpan * 0.42;
      desiredTarget.set(cx, focusY, cz);
      desiredDist = clamp(Math.max(155, distForWidth, distForHeight), 155, 480);
      desiredPitch = 0.25;
      desiredYaw = 0.64;
    } else if (preset === "river_bridge") {
      const b = graph?.bridges[0];
      desiredTarget.set(b ? b.x : -22, MIN_TARGET_Y, b ? b.z : 6);
      desiredDist = 86;
      desiredPitch = 0.50;
      desiredYaw = 0.72;
    } else if (preset === "macro") {
      // Sweeping Mediterranean valley & limestone mountain-ridge panorama (`Region` button!):
      // Shifted cleanly so ALL 8 corners of the south-west aqueduct Castellum clear BOTH left rail (`southMinScreenX > railRight + 8`) AND bottom dock (`southMaxScreenY < dockTop - 8`) at 1440×900 & 1280×720!
      desiredTarget.set(-20, MIN_TARGET_Y, 38);
      desiredDist = clamp(outer * 2.22, 458, 960);
      desiredPitch = 0.48;
      desiredYaw = 0.50;
    } else {
      // "district" | "hero": Classic sunlit Caesar III / PT City vista framing seeded inland Castle, river bridges & perimeter highways
      desiredTarget.set(cn ? cn.x * 0.38 : -4, MIN_TARGET_Y, cn ? cn.z * 0.38 : 4);
      desiredDist = clamp(outer * 0.86, 175, 255);
      desiredPitch = 0.60;
      desiredYaw = 0.54;
    }
    if (immediate) {
      target.copy(desiredTarget);
      dist = desiredDist;
      pitch = desiredPitch;
      yaw = desiredYaw;
      syncCameraFromSpherical();
    } else {
      markFrameDirty();
    }
  }

  function setCameraPose(pos: [number, number, number], tgt: [number, number, number]) {
    momentum.fill(0);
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

  function focusBuilding(worldPos: readonly [number, number, number], radius = 5.0) {
    const r = Math.max(2.2, Number.isFinite(radius) ? radius : 5.0);
    const liftY = Math.max(MIN_TARGET_Y, (worldPos[1] || 0) + Math.min(8.0, r * 0.55));
    desiredTarget.set(worldPos[0], liftY, worldPos[2]);
    desiredDist = clamp(Math.max(40, r * 7.2), 40, 108);
    desiredPitch = clamp(desiredPitch, 0.38, 0.56);
    clampTarget();
    markFrameDirty();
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
      applyCameraPreset("macro");
      return;
    }
    if (
      k === "w" || k === "a" || k === "s" || k === "d" ||
      k === "q" || k === "e" ||
      k === "arrowup" || k === "arrowdown" || k === "arrowleft" || k === "arrowright"
    ) {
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
      const ratio = clamp(state.splitRatio ?? 0.5, 0.2, 0.8);
      return clientX - rect.left >= rect.width * ratio;
    }
    return state.view !== "city";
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
          const overlayZone = isOverlayArcPickingActive(e.clientX, rect);
          let pickedArc: OverlayArcPickInfo | null = null;
          if (overlayZone && rect.width > 0 && rect.height > 0) {
            pickedArc = motion.pickOverlayArc(_raycaster.ray);
          }
          const hover=scoreHit(e.clientX,rect);
          callbacks.onScoreHover?.(hover);
          const nextCursor = hover || pickedArc ? "pointer" : "";
          if (canvas.style.cursor !== nextCursor) canvas.style.cursor = nextCursor;

          if (pinnedArcId === null) {
            const nextArcId = pickedArc?.id ?? null;
            if (nextArcId !== lastHoverArcId) {
              lastHoverArcId = nextArcId;
              const changed = motion.setHoveredOverlayArc(nextArcId);
              if (changed) markFrameDirty();
            }
            emitOverlayArcCallout(pickedArc, false, e.clientX, e.clientY);
          }

          if (state.view !== "city" || overlayZone) {
            if (lastHoverBldgId !== null) {
              lastHoverBldgId = null;
              arch.setHoveredBuilding(null);
              markFrameDirty();
            }
            if (hasRay) {
              const hovered = pickedArc ? null : pickHexIdAt(graph, _hit.x, _hit.z);
              if (hovered !== lastHoverHexId) {
                lastHoverHexId = hovered;
                motion.setHoveredHex(graph, hovered);
                markFrameDirty();
              }
            }
          } else if (hasRay) {
            const hovered = pickHexIdAt(graph, _hit.x, _hit.z);
            const hoveredBldg = arch.pickBuilding(_raycaster.ray);
            const nextBldgId = hoveredBldg?.id ?? null;
            if (hovered !== lastHoverHexId || nextBldgId !== lastHoverBldgId) {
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
      // Click-to-select priority: 0) 3D Overlay Flow Arcs (Trade/Policies/Signals/Split right half) -> 1) Carts -> 2) Buildings -> 3) District ground!
      const rect = canvas.getBoundingClientRect();
      _ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      _raycaster.setFromCamera(_ndc, camera);
      const col=scoreHit(e.clientX,rect);
      if(col){
        callbacks.onSelectBuilding?.(null);
        callbacks.onSelectSeat?.(col==="castle"?null:col);
        callbacks.onScoreHover?.(col);
        markFrameDirty();
        return;
      }
      if (isOverlayArcPickingActive(e.clientX, rect)) {
        const pickedArc = motion.pickOverlayArc(_raycaster.ray);
        if (pickedArc) {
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
      }
      if (pinnedArcId !== null) {
        clearPinnedOverlayArc();
      }
      const boat = state.view==="city" && !state.splitCompare && !frame?.isSynthetic ?
        harborShips.pick(_raycaster.ray) : null;
      callbacks.onVessel?.(boat);
      if(boat){markFrameDirty();return;}
      const pickedCart = motion.pickCart(_raycaster.ray);
      if (pickedCart) {
        callbacks.onSelectBuilding?.(null);
        callbacks.onSelectCart?.(pickedCart);
        markFrameDirty();
        return;
      }
      const pickedBuilding = arch.pickBuilding(_raycaster.ray);
      if (pickedBuilding) {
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
        return;
      }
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
    e.preventDefault();
    const beforeHit = rayToGround(e.clientX, e.clientY, _hit) ? _hit.clone() : null;
    const factor = Math.exp(clamp(e.deltaY, -180, 180) * 0.0011);
    const nextDist = clamp(desiredDist * factor, MIN_DIST, MAX_DIST);
    const ratio = nextDist / desiredDist;
    desiredDist = nextDist;
    // Zoom smoothly toward cursor point on the ground (Cities: Skylines style!)
    if (beforeHit && ratio < 0.999) {
      desiredTarget.lerp(beforeHit, (1 - ratio) * 0.38);
      clampTarget();
    }
    markFrameDirty();
  };

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  const onPointerLeave = () => {
    callbacks.onScoreHover?.(null);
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
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);

  function clampTarget() {
    const limit = Math.max(110, (graph?.outerRadius ?? 120) * 1.15);
    desiredTarget.x = clamp(desiredTarget.x, -limit, limit);
    desiredTarget.y = Math.max(MIN_TARGET_Y, desiredTarget.y);
    desiredTarget.z = clamp(desiredTarget.z, -limit, limit);
  }

  // ---------------------------------------------------------------- View Swapping & Pixel-Locked Split
  function applyVisualView(view: InfoView, applied?:InfoView) {
    const activeOverlayView: InfoView = state.splitCompare && view === "city" ? "policies" : view;
    const combined=view==="custom" ? state.layers??defaults : null;
    const ground:InfoView = combined?.sleep ? "awake" : combined?.policies ? "policies"
      : view==="score" || combined ? "city" : activeOverlayView;
    if(frame){
      score.update(frame,state,(showsColumns(state) || combined?.citadel) ? arch.scoreSites() : new Map());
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
      // Keep Left half pure sunlit City colors while preparing Right half overlays (`policies`/`awake`/`signals`/`trade`)!
      mats.applyInfoViewMaterials(activeOverlayView);
      arch.applyView("city", state.policyMetric);
      arch.prepareSplitOverlay?.(ground, state.policyMetric);
      motion.updateOverlay(state, activeOverlayView);
    } else {
      applyShadowSuppression(view === "trade");
      motion.setAnalysisTrafficHidden(
        (view === "signals" || view === "policies") && !(state.showTrafficInAnalysis ?? false),
      );
      mats.applyInfoViewMaterials(view);
      mats.setSplitViewUniforms?.(view === "city" ? 0.0 : view==="score" || view==="custom" ? .62 : 1.0, view === "trade" ? 1.0 : 0.0);
      lighting.setInfoViewLighting(view);
      if (view !== "city") applyNeutralAnalysisLighting();
      if(ground!==applied)arch.applyView(ground, state.policyMetric);
      motion.updateOverlay(state, activeOverlayView);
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

  function syncLivingCityView() {
    const isCity = state.view === "city";
    const showCityPost = (isCity || state.splitCompare) && !galleryMode;
    const isAct1CitySky = (isCity || state.splitCompare) && !machineEraState.active && !galleryMode;
    living.setEnabled(livingCityOn && !galleryMode);
    living.setEffects(graphics);
    activity(true);
    actorsDirty=true;
    living.setView(state.view, state.splitCompare);
    living.setSplitHalfVisible(true);
    harborShips.setVisible((isCity || state.splitCompare) && !galleryMode);
    mats.setCloudShadows?.(!state.splitCompare && !isCity ? 0 : cityCloudStrength());
    // Photographic CC0 cloud skybox + PMREM IBL in Act I city view (cleanly disabled in whiteout analysis lenses & Act II dynamic twilight!)
    lighting.setSkyboxPreset(atmospherePreset, isAct1CitySky, (envTex) => {
      mats.setEnvironmentMap?.(envTex);
      markFrameDirty();
    });
    if (!isAct1CitySky) {
      lighting.setSkyboxActive(false);
    }
    // Filmic LUT & Tilt-Shift (`cinematicLens`) stay active on full City view AND on the left City half of Split Compare (`vUv.x < uSplitX`),
    // while strictly bypassed in full whiteout analysis lenses (`trade`/`policies`/`signals`/`awake`)!
    setPostSplitX(state.splitCompare ? clamp(state.splitRatio ?? 0.5, 0.2, 0.8) : 1.0);
    lighting.setAtmosphereLut(atmospherePreset, showCityPost, machineEraState.active ? 0.65 : 1.0);
    lighting.setCinematicLens(cinematicLensOn && showCityPost);
  }

  function resize() {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    lighting.resize(w, h);
    overlaysDirty = true;
    aqueductVisDirty = true;
    markFrameDirty();
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  resize();

  // ---------------------------------------------------------------- Floating District Nameplates & Live Speech Bubbles Projection
  const hudSafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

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
    overlaysDirty = false;
    emitProjectedLabels();
    emitSpeechBubbles();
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

    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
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
          colorCss: getAgentColorIdentity(info.agent.seat,info.agent.index).baseHex,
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
    if (galleryMode || !graph || !frame || !state.showLabels || state.cinema || hideHudMode) {
      callbacks.onLabels([]);
      return;
    }

    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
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
      if(column) {
        _proj.set(column.x,column.top,column.z).project(camera);
        if(state.splitCompare && _proj.x*.5+.5 < (state.splitRatio??.5))return;
        if(id==="castle")text="TOTAL · CITY SCORE";
      } else _proj.set(wx, wy, wz).project(camera);
      if (_proj.z < -1 || _proj.z > 1) return;
      const sx = (_proj.x * 0.5 + 0.5) * w;
      const sy = (-_proj.y * 0.5 + 0.5) * h;
      // C2-SK-2 + C7-SK-1: HUD-drawer-aware nameplate safe margins (clears Top Bar, Left Rail,
      // Top-Right Toolbar, AND any active bottom/side HUD drawers including on landmarks!).
      if (force) {
        if (sx < forceMinX || sx > forceMaxX || sy < forceMinY || sy > forceMaxY) return;
      } else {
        if (sx < labelMinX || sx > labelMaxX || sy < labelMinY || sy > labelMaxY) return;
        if (sx < 210 + hudSafeInsets.left && sy < 138 + hudSafeInsets.top) return;
        if (sx > Math.max(w * 0.55, w - 430) && sy < 130 + hudSafeInsets.top) return;
      }

      // Screen-space decluttering so N=100 Macro never becomes a wall of overlapping pills!
      if (!force) {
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
          getAgentColorIdentity(a.seat,a.index).baseHex,
          a.awake,
          true,
          a.policyCount,
          true,
        );
      }
    }

    // Priority 2: Central Eridu Citadel & River Harbor (anchored cleanly above the dome/astrolabe crown + reflects live preview/era level!)
    const castleNode = graph.nodes[0]!;
    const effectiveCastleLevel =
      activeLevelOverride !== null ? activeLevelOverride : Math.max(1, frame.castle.level);
    const castleLabelText = `ERIDU CITADEL · L${effectiveCastleLevel}`;
    const castleSubtext = `${frame.castle.monumentsBuilt.length} monuments`;
    const castleLabelY = Math.max(14.5, arch.getCastleCrownY() + 3.0);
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

    // Priority 3: Agent Districts (Smart Nameplate LOD: smoothly hide secondary district pills when zoomed closely < 54u onto street detail!)
    const comparing = districtStudy.markers.size > 0;
    if (camera.position.y >= 54 || comparing || score.markers.size) {
      const agentOrder = frame.agents.map((a, i) => {
        const n = graph!.nodes[i + 1]!;
        const dSq = (n.x - camera.position.x) ** 2 + (n.z - camera.position.z) ** 2;
        return { a, n, dSq };
      });
      const magnitude = (id: string) => Math.abs(districtStudy.markers.get(id)?.change ?? 0);
      agentOrder.sort((u, v) => comparing ? magnitude(v.a.seat)-magnitude(u.a.seat) : u.dSq - v.dSq);

      const maxLabels = frame.agentCount > 40 ? 28 : frame.agentCount + 2;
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
          getAgentColorIdentity(a.seat,a.index).baseHex,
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
  let quayTime = 0;
  let citizenTime = 0;
  let cadence = 1;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 0;
  let lastLabelEmit = 0;
  let lastTelemetryEmit = 0;
  let renderPaused = false;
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
  const _midDuskFogCol = new Color(0xe6a168);   // Warm golden-apricot sunset horizon mist
  const _deepDuskFogCol = new Color(0x34241c);  // Rich smoked umber-terracotta evening mist
  const _twilightFogCol = new Color(0x4e484a);
  const _decelFogCol = new Color(0xc49572);     // Warm dusty copper haze
  const _dayZenith = new Color(0x3b72b5);
  const _midDuskZenith = new Color(0x3a3248);   // Warm plum-slate evening twilight zenith
  const _deepDuskZenith = new Color(0x211819);  // Warm smoked obsidian-umber twilight sky
  const _twilightZenith = new Color(0x211e24);
  const _decelZenith = new Color(0x322b36);
  const _dayHorizon = new Color(0xf2d2ad);      // Warm golden-apricot mountain horizon mist
  const _midDuskHorizon = new Color(0xf29048);  // Vivid copper-gold Mediterranean sunset horizon
  const _deepDuskHorizon = new Color(0xa85d32); // Luminous kiln-amber copper horizon band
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
  const effectiveAtmospherePreset = (): AtmospherePreset => {
    const mood = activeCityTheme?.mood;
    if (mood === "kiln_twilight" || mood === "lapis_dawn") return "cyber_dusk";
    if (mood === "desert_noon") return "mediterranean";
    if (mood === "golden_hour") return "golden_hour";
    return atmospherePreset;
  };

  function applyMachineEraLighting() {
    if (state.view !== "city" && !state.splitCompare) return;
    if (!machineEraState.active) {
      // Act I: Studio atmosphere preset (or validated OpenEridu city theme) — base `_day*` palette is preset-driven.
      const pal = atmospherePalette(effectiveAtmospherePreset());
      lighting.sunLight.color.copy(_daySunCol);
      lighting.sunLight.intensity = pal.sunIntensity;
      lighting.fillLight.color.copy(_dayFillCol);
      lighting.fillLight.intensity = pal.fillIntensity;
      renderer.toneMappingExposure = pal.exposure;
      lighting.setBloomStrength(pal.bloom);
      if (scene.fog && "color" in scene.fog) {
        (scene.fog as { color: Color; density?: number }).color.copy(_dayFogCol);
        if (typeof (scene.fog as { density?: number }).density === "number") {
          (scene.fog as { density: number }).density = pal.fogDensity;
        }
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon);
        skyUniforms.uSunColor?.value.copy(_daySunHalo);
      }
      lighting.skyUniforms.uGroundColor.value.setHex(pal.skyGround);
      terrainHorizonHazeUniform?.value.copy(_dayHorizon);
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
      if (scene.fog && "color" in scene.fog) {
        (scene.fog as { color: Color; density?: number }).color.copy(_dayFogCol).lerp(_twilightFogCol, blend);
        if (typeof (scene.fog as { density?: number }).density === "number") {
          (scene.fog as { density: number }).density = 0.00044 + 0.00010 * p;
        }
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith).lerp(_twilightZenith, blend);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon).lerp(_twilightHorizon, blend);
        skyUniforms.uSunColor?.value.copy(_daySunHalo).lerp(_twilightSunCol, blend);
      }
      terrainHorizonHazeUniform?.value.copy(_dayHorizon).lerp(_twilightHorizon, blend);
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
      if (scene.fog && "color" in scene.fog) {
        (scene.fog as { color: Color; density?: number }).color.copy(_dayFogCol).lerp(_decelFogCol, blend);
        if (typeof (scene.fog as { density?: number }).density === "number") {
          (scene.fog as { density: number }).density = 0.00032 + 0.00008 * p;
        }
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith).lerp(_decelZenith, blend);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon).lerp(_decelHorizon, blend);
        skyUniforms.uSunColor?.value.copy(_daySunHalo).lerp(_decelSunCol, blend);
      }
      terrainHorizonHazeUniform?.value.copy(_dayHorizon).lerp(_decelHorizon, blend);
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
      if (scene.fog && "color" in scene.fog) {
        lerp3((scene.fog as { color: Color }).color, _dayFogCol, _midDuskFogCol, _deepDuskFogCol);
        if (typeof (scene.fog as { density?: number }).density === "number") {
          (scene.fog as { density: number }).density = p <= 0.5 ? 0.00028 : 0.00028 + 0.00024 * stage2;
        }
      }
      if (skyUniforms) {
        if (skyUniforms.uZenithColor) lerp3(skyUniforms.uZenithColor.value, _dayZenith, _midDuskZenith, _deepDuskZenith);
        if (skyUniforms.uHorizonColor) lerp3(skyUniforms.uHorizonColor.value, _dayHorizon, _midDuskHorizon, _deepDuskHorizon);
        if (skyUniforms.uSunColor) lerp3(skyUniforms.uSunColor.value, _daySunHalo, _midDuskSunHalo, _deepDuskSunHalo);
      }
      if (terrainHorizonHazeUniform) {
        lerp3(terrainHorizonHazeUniform.value, _dayHorizon, _midDuskHorizon, _deepDuskHorizon);
      }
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

  /** Copies the active Studio atmosphere preset (plus optional validated OpenEridu city theme) into the shared `_day*` base palette. */
  function applyAtmospherePaletteBase() {
    const effPreset = effectiveAtmospherePreset();
    const pal = atmospherePalette(effPreset);
    _daySunCol.setHex(pal.sunColor);
    _dayFillCol.setHex(pal.fillColor);
    _dayFogCol.setHex(pal.fogColor);
    _dayZenith.setHex(pal.zenith);
    _dayHorizon.setHex(pal.horizon);
    _daySunHalo.setHex(pal.sunHalo);
    _dayHemiSky.setHex(pal.hemiSky);
    _dayHemiGround.setHex(pal.hemiGround);

    if (activeCityTheme) {
      const skyTop = parseSafeHexColor(activeCityTheme.skyTopHex);
      const skyHorizon = parseSafeHexColor(activeCityTheme.skyHorizonHex);
      const fogCol = parseSafeHexColor(activeCityTheme.fogHex);
      const sunCol = parseSafeHexColor(activeCityTheme.sunHex);
      const ambCol = parseSafeHexColor(activeCityTheme.ambientHex);
      const accCol = parseSafeHexColor(activeCityTheme.accentHex);
      const waterCol = parseSafeHexColor(activeCityTheme.waterHex);
      if (skyTop !== null) _dayZenith.setHex(skyTop);
      if (skyHorizon !== null) _dayHorizon.setHex(skyHorizon);
      if (fogCol !== null) _dayFogCol.setHex(fogCol);
      if (sunCol !== null) _daySunCol.setHex(sunCol);
      if (accCol !== null || sunCol !== null) _daySunHalo.setHex(accCol ?? sunCol!);
      if (ambCol !== null) {
        _dayHemiSky.setHex(ambCol);
        _dayFillCol.setHex(ambCol);
      }
      mats.riverWaterMat.color.setHex(waterCol !== null ? waterCol : defaultWaterColorHex);
    } else {
      mats.riverWaterMat.color.setHex(defaultWaterColorHex);
    }

    mats.setAtmosphere?.(effPreset);
    living.setAtmosphere(effPreset);
  }

  function applyCityThemeOverride(theme: OpenEriduTheme | null | undefined) {
    const next = theme ?? null;
    const prevKey = activeCityTheme
      ? `${activeCityTheme.id}|${activeCityTheme.mood ?? ""}|${activeCityTheme.skyTopHex ?? ""}|${activeCityTheme.skyHorizonHex ?? ""}|${activeCityTheme.fogHex ?? ""}|${activeCityTheme.sunHex ?? ""}|${activeCityTheme.waterHex ?? ""}`
      : "";
    const nextKey = next
      ? `${next.id}|${next.mood ?? ""}|${next.skyTopHex ?? ""}|${next.skyHorizonHex ?? ""}|${next.fogHex ?? ""}|${next.sunHex ?? ""}|${next.waterHex ?? ""}`
      : "";
    if (prevKey === nextKey) return;
    activeCityTheme = next;
    applyAtmospherePaletteBase();
    if (state.view === "city" || state.splitCompare) {
      lighting.setInfoViewLighting("city");
      applyMachineEraLighting();
    }
    syncLivingCityView();
    lastSunElevKey = -1;
    syncSunPositionForTarget();
    shadowDirty = true;
    markFrameDirty();
  }

  function applyAtmospherePreset(preset: AtmospherePreset) {
    atmospherePreset = preset === "mediterranean" || preset === "cyber_dusk" ? preset : "golden_hour";
    applyAtmospherePaletteBase();
    if (state.view === "city" || state.splitCompare) {
      lighting.setInfoViewLighting("city");
      applyMachineEraLighting();
    }
    syncLivingCityView();
    lastSunElevKey = -1;
    syncSunPositionForTarget();
    shadowDirty = true;
    if (state.view !== "city" && !state.splitCompare) {
      // Restore whiteout analysis lighting cleanly (never tinted by the preset).
      lighting.setInfoViewLighting(state.view);
      applyNeutralAnalysisLighting();
    }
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
    lighting.setGraphics(next);
    if(resizeNeeded)resize();
    syncFogDistance();
    syncLivingCityView();
    cameraDirty=true;
    shadowDirty=true;
    markFrameDirty();
  }

  function getRenderSettings(): ObservatoryRenderSettings {
    return {
      graphics:{...graphics},
      pixelRatio:renderer.getPixelRatio(),
      shadowSize:lighting.sunLight.castShadow?lighting.sunLight.shadow.mapSize.x:0,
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
    applyMachineEraLighting();
    syncLivingCityView();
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

  function renderFrame() {
    for (const actor of actors) actor.sync(state.playing || actorsDirty || !!journey);
    actorsDirty=false;
    camera.updateMatrixWorld();
    const city = !state.splitCompare && state.view==="city" && !galleryMode;
    if(graphics.shadows==='off')shadowDirty=false;
    const shadows = renderer.shadowMap.needsUpdate || shadowDirty;
    const analysis=!state.splitCompare && (state.view==="score" || state.view==="custom");
    arch.prepareParcels(camera,city||analysis,shadows,analysis?score.markers:undefined);
    riverfront.group.visible = !galleryMode && !!frame && !frame.isSynthetic
      && (state.view === "city" || state.splitCompare || state.view==="custom" || state.view==="score");
    paint(camera, (city||analysis) && !shadows, drawScene, state.renderDistance==="ultra");
    if(followupSun) {
      // The first presented frame already has the new measurements and
      // parcels. Re-light them on the next beat to avoid two upload peaks.
      followupSun=false;
      if(!shadows && graphics.shadows!=="off"){
        syncSunPositionForTarget();
        shadowDirty=true;
      }
    }
    if (pendingPresentation && frame) {
      pendingPresentation = false;
      callbacks.onPresented?.(frame);
    }
  }

  function drawScene() {
    frameDirty = false;
    renderCount++;
    (window as unknown as { __ERIDU_RENDER_COUNT?: number }).__ERIDU_RENDER_COUNT = renderCount;
    if (shadowDirty && lighting.sunLight.castShadow) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    if (state.splitCompare) {
      // Flush any deferred composer resize (e.g. after resizing while in Trade view) BEFORE reading `composer.readBuffer`!
      (lighting as { ensureComposerSize?: () => void }).ensureComposerSize?.();
      // Zero-Alloc Pixel-Locked Single-WebGL Split View: City (Left) vs Active Info-View (Right)!
      // Renders both halves into `composer.readBuffer` so Filmic LUT + Tilt-Shift (`cinematicLens`) run cleanly on `vUv.x < uSplitX`
      // while the Right whiteout analysis half stays 100% crisp and ungraded!
      const rightView: InfoView = state.view === "city" ? "policies" : state.view;
      renderer.getSize(_splitSize);
      const w = Math.max(1, Math.floor(_splitSize.x));
      const h = Math.max(1, Math.floor(_splitSize.y));
      const ratio = clamp(state.splitRatio ?? 0.5, 0.2, 0.8);
      const rt = lighting.composer.readBuffer;
      const useSplitComposer = Boolean(rt && (lighting.isLutEnabled() || lighting.isCinematicLensEnabled()));

      const targetW = useSplitComposer ? rt.width : w;
      const targetH = useSplitComposer ? rt.height : h;
      const splitPx = Math.max(1, Math.min(targetW - 1, Math.round(targetW * ratio)));
      const exactSplitU = splitPx / targetW;
      setPostSplitX(exactSplitU);

      renderer.autoClear = true;

      // Left half: Sunlit City (shadows ON, live traffic ON, photographic skybox ON!)
      applyShadowSuppression(false);
      motion.setAnalysisTrafficHidden(false);
      mats.setSplitViewUniforms?.(0.0, 0.0, 0.0);
      lighting.setInfoViewLighting("city");
      if (!machineEraState.active) applyMachineEraLighting();
      const cityExposure = renderer.toneMappingExposure;
      lighting.setSkyboxActive(!machineEraState.active && !galleryMode);
      syncFogDistance();
      mats.setCloudShadows?.(cityCloudStrength());
      living.setSplitHalfVisible(true);
      score.group.visible=false;
      riverfront.guilds.visible=true;
      activity(false);
      harborShips.setVisible(!galleryMode);
      arch.setSplitOverlayHalf?.("city");
      motion.setOverlayVisible(false);
      camera.setViewOffset(targetW, targetH, 0, 0, splitPx, targetH);
      if (useSplitComposer) {
        rt.scissorTest = true;
        rt.viewport.set(0, 0, splitPx, targetH);
        rt.scissor.set(0, 0, splitPx, targetH);
        renderer.setRenderTarget(rt);
      } else {
        renderer.setScissorTest(true);
        renderer.setViewport(0, 0, splitPx, targetH);
        renderer.setScissor(0, 0, splitPx, targetH);
      }
      renderer.info.reset();
      renderer.render(scene, camera);
      const leftCalls = renderer.info.render.calls;
      const leftTris = renderer.info.render.triangles;

      // Right half: Active Info-View (in-shader `uDisableShadows` for Trade -> ZERO phantom shadows, ZERO duplicate shadow-map pass!)
      renderer.shadowMap.needsUpdate = false;
      applyShadowSuppression(rightView === "trade");
      motion.setAnalysisTrafficHidden(
        (rightView === "signals" || rightView === "policies") && !(state.showTrafficInAnalysis ?? false),
      );
      // The Trade lens normally flattens lots in the vertex shader.
      // Compare keeps shared heights and only suppresses shadows.
      mats.setSplitViewUniforms?.(rightView==="score" || rightView==="custom" ? .62 : 1, 0, rightView === "trade" ? 1.0 : 0.0);
      lighting.setInfoViewLighting(rightView);
      if (!machineEraState.active) lighting.sunLight.color.setHex(0xfff1d6);
      lighting.setSkyboxActive(false);
      syncFogDistance();
      mats.setCloudShadows?.(0);
      living.setSplitHalfVisible(false);
      // The quay group owns masonry, plazas and guild towers too. Keep
      // their transforms intact across the seam, only mute the activity.
      activity(true);
      harborShips.setVisible(false);
      const mix=rightView==="custom"?state.layers??defaults:null;
      arch.setSplitOverlayHalf?.(mix?.sleep ? "awake" : mix?.policies ? "policies"
        : mix || rightView==="score" ? "city" : rightView);
      motion.setOverlayVisible(true);
      camera.setViewOffset(targetW, targetH, splitPx, 0, targetW - splitPx, targetH);
      if (useSplitComposer) {
        rt.viewport.set(splitPx, 0, targetW - splitPx, targetH);
        rt.scissor.set(splitPx, 0, targetW - splitPx, targetH);
        renderer.setRenderTarget(rt);
      } else {
        renderer.setViewport(splitPx, 0, targetW - splitPx, targetH);
        renderer.setScissor(splitPx, 0, targetW - splitPx, targetH);
      }
      renderer.info.reset();
      drawLens(()=>renderer.render(scene, camera));
      const rightCalls = renderer.info.render.calls;
      const rightTris = renderer.info.render.triangles;

      harborShips.setVisible(!galleryMode);
      applyShadowSuppression(false);
      camera.clearViewOffset();

      let postCalls = 0;
      let postTris = 0;
      if (useSplitComposer) {
        rt.scissorTest = false;
        rt.viewport.set(0, 0, targetW, targetH);
        rt.scissor.set(0, 0, targetW, targetH);
        renderer.setRenderTarget(null);
        renderer.setViewport(0, 0, w, h);
        renderer.setScissorTest(false);
        // Run composer post passes (`lutPass` + `lensPass` masked strictly to `vUv.x < exactSplitU` + `outputPass`) WITHOUT re-rendering the scene!
        renderer.toneMappingExposure = cityExposure;
        const prevRenderEnabled = composerRenderPass ? composerRenderPass.enabled : true;
        const prevBloomEnabled = lighting.bloomPass.enabled;
        if (composerRenderPass) composerRenderPass.enabled = false;
        lighting.bloomPass.enabled = false;
        const prevAutoReset = renderer.info.autoReset;
        renderer.info.autoReset = false;
        renderer.info.reset();
        lighting.composer.render();
        postCalls = renderer.info.render.calls;
        postTris = renderer.info.render.triangles;
        renderer.info.autoReset = prevAutoReset;
        if (composerRenderPass) composerRenderPass.enabled = prevRenderEnabled;
        lighting.bloomPass.enabled = prevBloomEnabled;
      } else {
        renderer.setViewport(0, 0, w, h);
        renderer.setScissorTest(false);
      }
      // Report HONEST total left + right + post draws & triangles!
      lastSceneDrawCalls = leftCalls + rightCalls + postCalls;
      lastSceneTriangles = leftTris + rightTris + postTris;
    } else {
      setPostSplitX(1.0);
      applyShadowSuppression(state.view === "trade");
      motion.setAnalysisTrafficHidden(
        (state.view === "signals" || state.view === "policies") && !(state.showTrafficInAnalysis ?? false),
      );
      motion.setOverlayVisible(true);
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
      atlasesLoaded: mats.atlasesLoaded,
      aqueductVisibility: liveAqueductVisibility(),
      ...(lod as unknown as Record<string, unknown>),
    } as ObservatoryTelemetry;
  }

  function tick(ts: number) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    // Freeze background 3D WebGL draws cleanly while full-screen Economy & Statistics modal is open!
    if (renderPaused) {
      lastTs = ts;
      return;
    }

    // Clamp only the physics step. Clamping telemetry too hid sub-20 FPS stalls.
    const elapsed = Math.max(0.001, (ts - lastTs) / 1000);
    const dt = Math.min(0.05, elapsed);
    lastTs = ts;
    elapsedSec += dt;
    // A shipment can take longer to traverse a city than the day stays
    // on screen. Animate the existing fleet locally with the observer day
    // pinned. The ledger, event time and agent state never advance here.
    if(journey && journey.ship!==null){
      const boat=harborShips.observe(journey.ship);
      if(!boat || keys.size || Math.hypot(boat.x-desiredTarget.x,boat.z-desiredTarget.z)>20)stopJourney();
      else {
        journey.elapsed+=dt;
        desiredTarget.set(boat.x,1,boat.z);
        const nearBridge=graph?.bridges.some(b=>Math.abs(b.z-boat.z)<8);
        desiredPitch=nearBridge?1.06:.63;
        if(journey.lastPercent<0 || Math.floor(journey.elapsed*3)>Math.floor((journey.elapsed-dt)*3)){
          callbacks.onVessel?.(boat);
          journey.lastPercent=0;
          journey.report(0,boat.state==="docked trading");
        }
      }
    } else if (journey) {
      const at = motion.journeyTarget(journey.id);
      if (!at || keys.size || (journey.moving && at.queued)) stopJourney(!keys.size);
      else {
        journey.elapsed+=dt;
        journey.moving ||= !at.queued;
        frameShipment(at);
        const pct = Math.floor(at.progress*100);
        if (journey.lastPercent !== (at.queued ? -2 : pct)) {
          journey.lastPercent = at.queued ? -2 : pct;
          journey.report(pct, at.queued);
        }
      }
    }

    // Keyboard smooth Cities: Skylines glide (altitude-scaled!)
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

    // Critically damped smooth camera interpolation (skip all camera/LOD updates once settled -> zero idle churn!)
    const targetErrSq = target.distanceToSquared(desiredTarget);
    const yawErr = Math.abs(desiredYaw - yaw);
    const pitchErr = Math.abs(desiredPitch - pitch);
    const distErr = Math.abs(desiredDist - dist);
    const cameraMoving =
      cameraDirty || keys.size > 0 || targetErrSq > 1e-6 || yawErr > 1e-4 || pitchErr > 1e-4 || distErr > 1e-3;
    if (cameraMoving) {
      // Ease into a moving target, then tighten the spring to prevent lag.
      const k=journey ? 2.4+Math.min(1,journey.elapsed/1.35)*8 : returning?4.6:11.5;
      const smooth = 1 - Math.exp(-k * dt);
      if(returning && distErr<.01 && targetErrSq<.001)returning=false;
      if(journey || returning) {
        momentum.fill(0);
        target.lerp(desiredTarget,smooth);
        yaw+=(desiredYaw-yaw)*smooth;
        pitch+=(desiredPitch-pitch)*smooth;
        dist+=(desiredDist-dist)*smooth;
      } else {
        const rate=dragMode==="none"?20:34;
        target.set(coast(0,target.x,desiredTarget.x,dt,rate),coast(1,target.y,desiredTarget.y,dt,rate),
          coast(2,target.z,desiredTarget.z,dt,rate));
        yaw=coast(3,yaw,desiredYaw,dt,rate);
        pitch=clamp(coast(4,pitch,desiredPitch,dt,rate),MIN_PITCH,MAX_PITCH);
        dist=clamp(coast(5,dist,desiredDist,dt,20),MIN_DIST,MAX_DIST);
        if(targetErrSq<1e-5 && yawErr<.0002 && pitchErr<.0002 && distErr<.002)momentum.fill(0);
      }
      syncCameraFromSpherical();
    }

    // NP-4: Zero-Idle-Draw Smart Render-on-Demand when PAUSED & camera settled!
    // Skips redundant 60 FPS WebGL + EffectComposer passes (~95% GPU savings, especially in 2x-pass Split Compare!)
    // while waking in < 1ms on ANY camera move, hover/selection, state change, rise animation, resize, or Play toggle.
    const hasActiveRise = arch.getRisingLotCount() > 0;
    if(score.animate(dt)){frameDirty=true;overlaysDirty=true;}
    const shouldRender = state.playing || journey !== null || cameraMoving || frameDirty || shadowDirty || hasActiveRise;

    if (shouldRender) {
      if (wasIdlePaused) {
        wasIdlePaused = false;
        fpsAccum = 0;
        fpsFrames = 0;
      }
      const animSec = elapsedSec * machineAnimSpeedMult;
      if (state.playing) {
        mats.updateMaterials(animSec);
        arch.animate(animSec);
        if (arch.consumeShadowRefresh()) shadowDirty = true;
        living.animate(animSec);
        lighting.updateSkyDrift(animSec);
      } else if (hasActiveRise) {
        arch.animate(animSec);
        if (arch.consumeShadowRefresh()) shadowDirty = true;
      }
      const targetCadence = actorCadence(state.speed);
      cadence += (targetCadence-cadence) * (1-Math.exp(-dt*9));
      const actorDt = dt * cadence * machineAnimSpeedMult;
      if (state.playing || journey) quayTime += actorDt;
      if (state.playing) citizenTime += actorDt;
      if (actorsDirty || state.playing || journey) {
        if (livingCityOn && !galleryMode && !frame?.isSynthetic) riverfront.animate(quayTime);
        harborShips.animate(quayTime, actorDt, !state.playing && journey?.ship==null, mats.uniforms.uTime.value);
        agentChars.animate(citizenTime, actorDt, !state.playing);
      }
      motion.animate(dt, state.playing || journey !== null, journey ? .42 : cadence * machineCartSpeedMult);

      renderFrame();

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
    }

    // Dirty-gated floating labels & speech bubbles (30Hz silky glide while moving, 0Hz when settled!) + telemetry (~4Hz)
    if (overlaysDirty && ts - lastLabelEmit > 32) {
      lastLabelEmit = ts;
      overlaysDirty = false;
      emitProjectedLabels();
      emitSpeechBubbles();
    }
    if (shouldRender && ts - lastTelemetryEmit > 250) {
      lastTelemetryEmit = ts;
      callbacks.onTelemetry?.(currentTelemetry());
    }
  }

  // ---------------------------------------------------------------- Public Handle + QA Debug API
  let lastBuildMs = 0;

  function setFrame(nextFrame: ResearchDayFrame) {
    if (frame !== nextFrame) stopJourney(false);
    const buildT0 = performance.now();
    const prevSource = frame?.sourceId;
    const prevCount = frame?.agentCount;
    const advancing=state.playing && frame && frame.sourceId===nextFrame.sourceId &&
      frame.agentCount===nextFrame.agentCount && nextFrame.day>frame.day && nextFrame.day-frame.day<=2;
    frame = nextFrame;
    pendingPresentation = true;

    // Cache coherent Master Grid across days AND across run switches (Game Cache L3 -> instant run switches!)
    if (!graph || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      const seats = nextFrame.agents.map((a) => a.seat);
      const graphKey = `${nextFrame.runName || nextFrame.sourceId}|${nextFrame.agentCount}`;
      graph = getOrBuildCachedCityGraph(graphKey, seats, seedOf(nextFrame.runName || nextFrame.sourceId));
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
    const rebuiltStructure = arch.rebuild(graph, nextFrame, state.view, state.policyMetric);
    if (rebuiltStructure && state.selectedBuilding) {
      syncResolvedSelectedBuilding();
    } else {
      arch.setSelectedBuilding(state.selectedBuilding ?? null);
    }
    syncPhotoModeHidden();
    applyCityThemeOverride(nextFrame.cityTheme);
    const skyline = arch.getSkylineBounds();
    if (skyline.maxHeight > 18 && !advancing) {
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
    motion.rebuild(graph, nextFrame, state, arch.getEconomicBuildingAnchors());
    districtStudy.rebuild(nextFrame,graph);
    syncRoadsToMotion();
    // Only rebuild living-city VFX anchors when structural architecture or run actually changes (ZERO day-to-day smoke/lantern pop!)
    const newLots = rebuiltStructure || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount;
    if (!nextFrame.isSynthetic && !galleryMode) {
      const stage=settlementStage(nextFrame.totalBuildings);
      const loads=nextFrame.carts.filter(t=>t.toKind==="harbor" || t.fromSeat==="harbor").length;
      riverfront.rebuild(graph,newLots || stage!==lastStage ? arch.getBuildingRoadFootprints() : null,motion.getAvenueLights(),stage,loads,
        arch.getHarborBerthAnchor(),activeLevelOverride ?? nextFrame.cityTierLevel ?? nextFrame.castle.level,
        state.playing && nextFrame.day < nextFrame.totalDays);
      lastStage=stage;
    }
    if (newLots) {
      living.rebuild(graph, arch.getEconomicBuildingAnchors(), arch.getDecorAnchors());
      living.setSteampunkSteamAnchors(arch.getSteampunkSteamAnchors());
    }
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
    // The frame rebuild has already committed the active surface once.
    applyVisualView(state.view, state.view);
    applyMachineEraLighting();
    if(advancing && rebuiltStructure){
      followupSun=true;
    } else if (rebuiltStructure || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      shadowDirty = true;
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
    markFrameDirty();
    emitProjectedLabels();
    emitSpeechBubbles();
    lastBuildMs = Math.round((performance.now() - buildT0) * 10) / 10;
    callbacks.onTelemetry?.(currentTelemetry());
  }

  function updateState(nextState: ObservatoryState) {
    if (journey && ((journey.ship===null && nextState.selectedCartId !== journey.id) || nextState.playing ||
      nextState.view !== state.view || nextState.splitCompare || nextState.day !== state.day)) stopJourney(false);
    const prev = state;
    state = { ...nextState };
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
    const atmosphereChanged = state.atmospherePreset !== undefined && state.atmospherePreset !== atmospherePreset;
    const lensChanged = state.cinematicLens !== undefined && state.cinematicLens !== cinematicLensOn;
    const livingChanged = state.livingCity !== undefined && state.livingCity !== livingCityOn;
    if (lensChanged) cinematicLensOn = Boolean(state.cinematicLens);
    if (livingChanged) livingCityOn = Boolean(state.livingCity);
    if (atmosphereChanged) {
      applyAtmospherePreset(state.atmospherePreset!);
    } else if (lensChanged || livingChanged) {
      syncLivingCityView();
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
      prev.signalFilter !== state.signalFilter;

    if (needsFullVisualRebuild) {
      shadowDirty = true;
      applyVisualView(state.view);
      if(!showsColumns(prev) && showsColumns(state) && !state.splitCompare &&
        prev.view!=="custom" && prev.view!=="score")frameColumns();
      applyMachineEraLighting();
    } else if (needsOverlayOnly) {
      // Fast `<1ms` overlay + route-house-tint refresh (recolors Origin/Destination/Hub houses without geometry rebuild!)
      const activeOverlayView: InfoView = state.splitCompare && state.view === "city" ? "policies" : state.view;
      arch.setRouteContext({
        tradeGood: state.tradeGood,
        selectedSeat: state.selectedSeat,
        cartFilter: state.cartFilter ?? "all",
        signalFilter: state.signalFilter ?? "all",
      });
      motion.updateOverlay(state, activeOverlayView);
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
    state = { ...state, atmospherePreset: preset };
    applyAtmospherePreset(preset);
    callbacks.onStatePatch?.({ atmospherePreset });
  }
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
    setState: (patch: Partial<ObservatoryState>) => {
      updateState({ ...state, ...patch });
    },
    getState: () => ({ ...state }),
    getFrame: () => frame,
    getTelemetry: () => currentTelemetry(),
    getRuns: () => callbacks.getRuns?.() ?? [],
    focusSeat: (seat: string) => focusSeat(seat),
    focusBuilding: (worldPos: readonly [number, number, number], radius?: number) => focusBuilding(worldPos, radius),
    setHideHud: (hidden: boolean) => setHideHud(hidden),
    setCameraPreset: (preset: ShowcaseCameraPreset) => applyCameraPreset(preset, true),
    setCameraPose: (pos: [number, number, number], tgt: [number, number, number]) => setCameraPose(pos, tgt),
    setPausedRender,
    captureDataUrl,
    getActiveCarts: () => motion.getActiveCarts(),
    getActiveWalkers: () => motion.getActiveWalkers(),
    getCompletedCartTrips: () => motion.getCompletedCartTrips(),
    pickBuildingAt,
    getSampleBuildingScreenPos,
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
    setCinematicLens: (enabled: boolean) => publicSetCinematicLens(enabled),
    setLivingCityEnabled: (enabled: boolean) => publicSetLivingCity(enabled),
    setArchitecturalStyle: (style: ArchitecturalStyleId) => publicSetArchitecturalStyle(style),
    setCrossStyleStack: (stack: CrossStyleStack | null) => publicSetCrossStyleStack(stack),
    setRoadAppearance: (road: RoadAppearanceId) => publicSetRoadAppearance(road),
    setLevelPreviewOverride: (level: number | null) => publicSetLevelPreviewOverride(level),
    setHudSafeInsets,
    getHudSafeInsets: () => ({ ...hudSafeInsets }),
    getRenderSettings,
    getLivingCityStats: () => ({ ...living.getStats() }) as Record<string, unknown>,
  };
  window.__ERIDU_PROTO__ = protoApi;

  syncCameraFromSpherical();
  rafId = requestAnimationFrame(tick);

  function dispose() {
    disposed = true;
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
    arch.dispose();
    motion.dispose();
    living.dispose();
    riverfront.dispose();
    score.dispose();
    districtStudy.dispose();
    for (const actor of actors) actor.dispose();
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
    setHideHud,
    setHudSafeInsets,
    clearPinnedOverlayArc,
    setCameraPreset: (preset) => applyCameraPreset(preset, false),
    setCameraPose,
    getCameraPose: () => [...camera.position.toArray(),...target.toArray()],
    setPausedRender,
    setMachineEraVisual,
    getBuildingScaleRatio: () => arch.getBuildingScaleRatio(),
    getRisingLotDebug: () => arch.getRisingLotDebug(),
    captureDataUrl,
    captureSnapshotPng,
    setRenderDistance: publicSetRenderDistance,
    setAtmospherePreset: publicSetAtmospherePreset,
    setCinematicLens: publicSetCinematicLens,
    setLivingCityEnabled: publicSetLivingCity,
    setArchitecturalStyle: publicSetArchitecturalStyle,
    setCrossStyleStack: publicSetCrossStyleStack,
    setRoadAppearance: publicSetRoadAppearance,
    setLevelPreviewOverride: publicSetLevelPreviewOverride,
    getRenderSettings,
    getLivingCityStats: () => living.getStats(),
    dispose,
  };
}
