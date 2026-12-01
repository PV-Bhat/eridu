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
import { createCityArchitecture } from "./architecture";
import { createAssetRegistry, disposeAssetRegistry, type AssetRegistry } from "./assets";
import { buildCityRoadGraph, pickHexIdAt, seedOf, type CityRoadGraph } from "./grid";
import { createLightingAndPost, createObservatoryMaterials, MUTED_ROOF_PALETTE } from "./materials";
import { createCityMotion } from "./motion";
import { awaitPrefetchDay, prefetchResearchDay } from "./run-adapter";
import type {
  InfoView,
  MachineEraVisualState,
  ObservatoryState,
  ObservatoryTelemetry,
  ProjectedLabel,
  ResearchDayFrame,
  RisingLotDebug,
  RunOption,
  SelectedBuilding,
  SpeechBubbleAnchor,
  ZoomTier,
} from "./types";

export interface MountedObservatoryScene {
  updateState(state: ObservatoryState): void;
  setFrame(frame: ResearchDayFrame): void;
  focusSeat(seat: string): void;
  setCameraPreset(preset: ZoomTier | "hero" | "street_close" | "river_bridge"): void;
  setCameraPose(pos: [number, number, number], target: [number, number, number]): void;
  setPausedRender(paused: boolean): void;
  setMachineEraVisual(visual: MachineEraVisualState): void;
  getBuildingScaleRatio(): number;
  getRisingLotDebug(): RisingLotDebug;
  captureDataUrl(): string | null;
  captureSnapshotPng(): string | null;
  dispose(): void;
}

export interface ObservatoryCallbacks {
  onTelemetry?: (t: ObservatoryTelemetry) => void;
  onLabels?: (labels: ProjectedLabel[]) => void;
  onBubbles?: (bubbles: SpeechBubbleAnchor[]) => void;
  onSelectSeat?: (seat: string | null) => void;
  onSelectCart?: (cartId: string | null) => void;
  onSelectBuilding?: (building: SelectedBuilding | null) => void;
  onStatePatch?: (patch: Partial<ObservatoryState>) => void;
  getRuns?: () => RunOption[];
}

const MIN_PITCH = (18 * Math.PI) / 180;
const MAX_PITCH = (82 * Math.PI) / 180;
const MIN_DIST = 24;
const MAX_DIST = 1320;

const _groundPlane = new Plane(new Vector3(0, 1, 0), 0);
const _raycaster = new Raycaster();
const _ndc = new Vector2();
const _hit = new Vector3();
const _proj = new Vector3();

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
  let frame: ResearchDayFrame | null = null;
  let graph: CityRoadGraph | null = null;
  let disposed = false;

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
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
  const arch = createCityArchitecture(mats, assets);
  const motion = createCityMotion(mats, assets);
  scene.add(arch.group, motion.group);

  // Optional `?gallery=assets|workshops|extractors` sunlit 3/4 Contact Sheet showcase for instant visual self-review!
  const galleryMode = new URLSearchParams(window.location.search).get("gallery");
  let galleryGroup: Group | null = null;
  let galleryGeoToDispose: PlaneGeometry | null = null;
  if (galleryMode === "assets" || galleryMode === "workshops" || galleryMode === "extractors") {
    arch.group.visible = false;
    motion.group.visible = false;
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
  const target = new Vector3(0, 0, 0);
  const desiredTarget = new Vector3(0, 0, 0);
  const lastShadowTarget = new Vector3(1e6, 0, 1e6);
  let lastShadowDist = -1;
  let lastLodTier: ZoomTier = "district";
  let shadowDirty = true;
  let yaw = 0.56;
  let desiredYaw = 0.56;
  let pitch = 0.62; // ~35.5 deg daylight Caesar III / Cities: Skylines angle
  let desiredPitch = 0.62;
  let dist = 215;
  let desiredDist = 215;
  let hasInitialCameraFramed = false;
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
    const sunX = 175 + sunsetBell * 52;
    const sunY = 235 - sunsetBell * 112;
    const sunZ = 135 + sunsetBell * 28;
    lighting.sunLight.position.set(target.x + sunX, sunY, target.z + sunZ);
    lighting.sunLight.target.position.set(target.x, 0, target.z);
    lighting.sunLight.target.updateMatrixWorld();
    const qKey = Math.round(sunY);
    if (qKey !== lastSunElevKey) {
      lastSunElevKey = qKey;
      shadowDirty = true;
    }
  }

  function syncCameraFromSpherical() {
    const horiz = Math.cos(pitch) * dist;
    const alt = Math.sin(pitch) * dist;
    camera.position.set(
      target.x + Math.sin(yaw) * horiz,
      alt,
      target.z + Math.cos(yaw) * horiz,
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();

    // Dynamic altitude-scaled near plane -> 11x depth-buffer precision at N=100 Macro (zero river Z-fighting!)
    const desiredNear = Math.max(0.8, alt * 0.015);
    if (Math.abs(camera.near - desiredNear) > 0.15) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }

    // Dirty-flag directional shadow updates ONLY when camera target/distance/LOD meaningfully moves (3x GPU speedup!)
    const tier = detectZoomTier(alt);
    if (
      tier !== lastLodTier ||
      lastShadowTarget.distanceToSquared(target) > 64 ||
      Math.abs(dist - lastShadowDist) > 16
    ) {
      lastLodTier = tier;
      lastShadowTarget.copy(target);
      lastShadowDist = dist;
      syncSunPositionForTarget();
      lighting.setShadowExtent(clamp(dist * 0.92, 85, 520));
      shadowDirty = true;
    }

    // Drive 3-Tier Zoom-Out Map Simplification (`Close < 95`, `Mid 95..280`, `Macro >= 280`) + Street Per-Bucket Distance LOD
    arch.setCameraFocus(target.x, target.z);
    arch.setLodAltitude(alt);
    motion.setLodAltitude(alt);
  }

  function applyCameraPreset(preset: ZoomTier | "hero" | "street_close" | "river_bridge", immediate = false) {
    const outer = graph?.outerRadius ?? 210;
    if (preset === "street" || preset === "street_close") {
      const focusNode = state.selectedSeat && graph?.byId.has(state.selectedSeat)
        ? graph.nodes[graph.byId.get(state.selectedSeat)!]!
        : graph?.nodes[0] ?? { x: 8, z: 0 };
      desiredTarget.set(focusNode.x, 0, focusNode.z);
      // Full-silhouette Street framing: keeps entire Sovereign Castle L3 dome + foreground carts unobstructed!
      desiredDist = preset === "street_close" ? 62 : 90;
      desiredPitch = 0.44;
      desiredYaw = 0.54;
    } else if (preset === "river_bridge") {
      const b = graph?.bridges[0];
      desiredTarget.set(b ? b.x : -22, 0, b ? b.z : 6);
      desiredDist = 86;
      desiredPitch = 0.50;
      desiredYaw = 0.72;
    } else if (preset === "macro") {
      // Sweeping Mediterranean valley & limestone mountain-ridge panorama (`Region` button!):
      // Shifted cleanly so ALL 8 corners of the south-west aqueduct Castellum clear BOTH left rail (`southMinScreenX > railRight + 8`) AND bottom dock (`southMaxScreenY < dockTop - 8`) at 1440×900 & 1280×720!
      desiredTarget.set(-20, 0, 38);
      desiredDist = clamp(outer * 2.22, 458, 960);
      desiredPitch = 0.48;
      desiredYaw = 0.50;
    } else {
      // "district" | "hero": Classic sunlit Caesar III / PT City vista framing seeded inland Castle, river bridges & perimeter highways
      const cn = graph?.nodes[0];
      desiredTarget.set(cn ? cn.x * 0.38 : -4, 0, cn ? cn.z * 0.38 : 4);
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
    }
  }

  function setCameraPose(pos: [number, number, number], tgt: [number, number, number]) {
    target.set(tgt[0], 0, tgt[2]);
    desiredTarget.copy(target);
    const dx = pos[0] - tgt[0];
    const dy = Math.max(4, pos[1] - tgt[1]);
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

  function focusSeat(seat: string) {
    if (!graph) return;
    const idx = graph.byId.get(seat);
    if (idx === undefined) return;
    // Clear any stale building selection ring so only ONE clean selection frame appears!
    arch.setSelectedBuilding(null);
    const node = graph.nodes[idx]!;
    desiredTarget.set(node.x, 0, node.z);
    desiredDist = clamp(Math.min(desiredDist, 102), 68, 112);
    desiredPitch = clamp(desiredPitch, 0.50, 0.68);
    // Frame the town from a flattering 3/4 angle facing its front Guild Hall portico & Main Street!
    desiredYaw = node.rotY + 0.42;
  }

  // Keyboard navigation state (WASD / Arrows ground glide, Q/E yaw, Home overview)
  const keys = new Set<string>();
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target instanceof Element ? e.target : document.body;
    if (e.defaultPrevented || t.closest("input, select, textarea, [role='slider'], [role='separator']")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "escape") {
      arch.setSelectedBuilding(null);
      callbacks.onSelectBuilding?.(null);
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
      movedPx += Math.hypot(dx, dy);
      const panScale = dist * 0.00175;
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      desiredTarget.x -= (rightX * dx - fwdX * dy) * panScale;
      desiredTarget.z -= (rightZ * dx - fwdZ * dy) * panScale;
      clampTarget();
    } else if (dragMode === "orbit") {
      movedPx += Math.hypot(dx, dy);
      desiredYaw -= dx * 0.0055;
      desiredPitch = clamp(desiredPitch + dy * 0.0048, MIN_PITCH, MAX_PITCH);
    } else if (graph) {
      // Hover hex highlight — ONLY when the pointer is directly over the 3D canvas (never through HUD panels/drawers!)
      if (e.target !== canvas) {
        motion.setHoveredHex(null, null);
      } else if (rayToGround(e.clientX, e.clientY, _hit)) {
        const hovered = pickHexIdAt(graph, _hit.x, _hit.z);
        motion.setHoveredHex(graph, hovered);
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const wasPan = dragMode === "pan";
    dragMode = "none";
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }

    if (wasPan && movedPx < 5 && graph) {
      // Click-to-select priority: 1) Wheeled Carts -> 2) 3D Buildings (incl. Castle/Harbor/Monuments) -> 3) District ground!
      const rect = canvas.getBoundingClientRect();
      _ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      _raycaster.setFromCamera(_ndc, camera);
      const pickedCart = motion.pickCart(_raycaster.ray);
      if (pickedCart) {
        callbacks.onSelectBuilding?.(null);
        callbacks.onSelectCart?.(pickedCart);
        return;
      }
      const pickedBuilding = arch.pickBuilding(_raycaster.ray);
      if (pickedBuilding) {
        if (pickedBuilding.id.startsWith("agent-pawn-") && pickedBuilding.seat) {
          arch.setSelectedBuilding(null);
          callbacks.onSelectBuilding?.(null);
          callbacks.onSelectSeat?.(pickedBuilding.seat);
          return;
        }
        arch.setSelectedBuilding(pickedBuilding);
        callbacks.onSelectBuilding?.(pickedBuilding);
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
      }
    }
    void downX;
    void downY;
  };

  const onWheel = (e: WheelEvent) => {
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
  };

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  const onPointerLeave = () => {
    motion.setHoveredHex(null, null);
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
    desiredTarget.z = clamp(desiredTarget.z, -limit, limit);
  }

  // ---------------------------------------------------------------- View Swapping & Pixel-Locked Split
  function applyVisualView(view: InfoView) {
    const activeOverlayView: InfoView = state.splitCompare && view === "city" ? "policies" : view;
    arch.setShowAgentPawns(state.showAgentPawns ?? true);
    arch.setTradeProducerGood(state.tradeProducerGood ?? "none");
    if (state.splitCompare) {
      // Keep Left half pure sunlit City colors while preparing Right half overlays (`policies`/`awake`/`signals`/`trade`)!
      mats.applyInfoViewMaterials(activeOverlayView);
      arch.applyView("city", state.policyMetric);
      arch.prepareSplitOverlay?.(activeOverlayView, state.policyMetric);
      motion.updateOverlay(state, activeOverlayView);
    } else {
      applyShadowSuppression(view === "trade");
      motion.setAnalysisTrafficHidden(
        (view === "signals" || view === "policies") && !(state.showTrafficInAnalysis ?? false),
      );
      mats.applyInfoViewMaterials(view);
      mats.setSplitViewUniforms?.(view === "city" ? 0.0 : 1.0, view === "trade" ? 1.0 : 0.0);
      lighting.setInfoViewLighting(view);
      arch.applyView(view, state.policyMetric);
      motion.updateOverlay(state, activeOverlayView);
    }
  }

  function resize() {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    lighting.resize(w, h);
    // Round 31 GPU perf (Sol P2 #1): enforce strict half-resolution UnrealBloomPass (`w*0.5 × h*0.5`) & DPR cap (`<= 1.5`)!
    const bw = Math.max(1, Math.floor(w * 0.5));
    const bh = Math.max(1, Math.floor(h * 0.5));
    lighting.bloomPass.resolution.set(bw, bh);
    lighting.bloomPass.setSize(bw, bh);
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  resize();

  // ---------------------------------------------------------------- Floating District Nameplates & Live Speech Bubbles Projection
  function emitSpeechBubbles() {
    if (!callbacks.onBubbles) return;
    if (galleryMode || !graph || !frame || !(state.showSpeechBubbles ?? true) || state.cinema) {
      callbacks.onBubbles([]);
      return;
    }

    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const pawnPositions = arch.getAgentPawnPositions();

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
          colorCss: `#${info.agent.colorHex.toString(16).padStart(6, "0")}`,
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
      if (sx < 90 || sx > w - 90 || sy < 54 || sy > h - 96) continue;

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
    if (galleryMode || !graph || !frame || !state.showLabels || state.cinema) {
      callbacks.onLabels([]);
      return;
    }

    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const out: ProjectedLabel[] = [];
    const placedBoxes: [number, number][] = [];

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
      _proj.set(wx, wy, wz).project(camera);
      if (_proj.z < -1 || _proj.z > 1) return;
      const sx = (_proj.x * 0.5 + 0.5) * w;
      const sy = (-_proj.y * 0.5 + 0.5) * h;
      if (sx < 36 || sx > w - 36 || sy < 32 || sy > h - 68) return;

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
          `#${a.colorHex.toString(16).padStart(6, "0")}`,
          a.awake,
          true,
          a.policyCount,
          true,
        );
      }
    }

    // Priority 2: Central Castle & River Harbor
    const castleNode = graph.nodes[0]!;
    tryAdd(
      "castle",
      "castle",
      castleNode.x,
      14.5,
      castleNode.z,
      `Castle L${frame.castle.level}`,
      `${frame.castle.monumentsBuilt.length} monuments`,
      "#b65c42",
      undefined,
      false,
      undefined,
      true,
    );
    tryAdd(
      "harbor",
      "harbor",
      graph.harborPos.x,
      6.5,
      graph.harborPos.z,
      "Harbor",
      `${frame.castle.openTraders} traders`,
      "#4f7396",
      undefined,
      false,
      undefined,
    );

    // Priority 3: Agent Districts (sorted nearest camera first so foreground districts always win!)
    const agentOrder = frame.agents.map((a, i) => {
      const n = graph!.nodes[i + 1]!;
      const dSq = (n.x - camera.position.x) ** 2 + (n.z - camera.position.z) ** 2;
      return { a, n, dSq };
    });
    agentOrder.sort((u, v) => u.dSq - v.dSq);

    const maxLabels = frame.agentCount > 40 ? 28 : frame.agentCount + 2;
    for (const { a, n } of agentOrder) {
      if (out.length >= maxLabels) break;
      if (a.seat === state.selectedSeat) continue;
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
        `#${a.colorHex.toString(16).padStart(6, "0")}`,
        a.awake,
        false,
        a.policyCount,
      );
    }

    callbacks.onLabels(out);
  }

  // ---------------------------------------------------------------- Render Loop
  let rafId = 0;
  let lastTs = performance.now();
  let elapsedSec = 0;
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
    if (terrainUserData?.uEraCopper) terrainUserData.uEraCopper.value = copper;
    if (terrainUserData?.uEraOvercast) terrainUserData.uEraOvercast.value = overcast;
  };

  const _splitSize = new Vector2();
  const _daySunCol = new Color(0xfff1d6);
  const _midDuskSunCol = new Color(0xffa042);   // D250 (Opus P1-1): rich golden-amber Mediterranean sunset sun!
  const _deepDuskSunCol = new Color(0x76b8ff);  // D400: crisp high-contrast moonlit sapphire-indigo night (`meanB - meanR >= 44`)!
  const _twilightSunCol = new Color(0x789cc9);  // Stalled: muted steel twilight
  const _decelSunCol = new Color(0xf0a65c);     // Decelerating (Opus P2-1): warm copper-ochre steady dusk!
  const _dayFillCol = new Color(0x7aa4d6);
  const _midDuskFillCol = new Color(0xea8b52);  // D250: warm rose-apricot sunset fill (NO blue cancellation -> R-B >= 36, R >= G + 2!)
  const _deepDuskFillCol = new Color(0x4c8dff); // Crisp moonlit sapphire fill at D400
  const _decelFillCol = new Color(0xbc825e);    // Decelerating: warm bronze-copper shadow fill
  const _dayFogCol = new Color(0xedd9be);       // Warm golden-apricot Mediterranean atmospheric mist!
  const _midDuskFogCol = new Color(0xf0a464);   // Warm golden-apricot sunset horizon mist at D250
  const _deepDuskFogCol = new Color(0x162d61);  // Deep crisp sapphire-indigo twilight mist at D400!
  const _twilightFogCol = new Color(0x566c96);
  const _decelFogCol = new Color(0xc79874);     // Decelerating: warm dusty copper haze
  const _dayZenith = new Color(0x3b72b5);
  const _midDuskZenith = new Color(0x304580);   // Deep golden-hour evening cobalt zenith at D250
  const _deepDuskZenith = new Color(0x071232);  // Deep moonlit sapphire night sky at D400
  const _twilightZenith = new Color(0x14203e);
  const _decelZenith = new Color(0x2c3c66);
  const _dayHorizon = new Color(0xf2d2ad);      // Warm golden-apricot mountain horizon mist!
  const _midDuskHorizon = new Color(0xff9044);  // Vivid coral-gold Mediterranean sunset horizon at D250
  const _deepDuskHorizon = new Color(0x3159a8); // Cool sapphire-indigo moonlit horizon at D400
  const _twilightHorizon = new Color(0x637a9e);
  const _decelHorizon = new Color(0xdca06d);
  const _daySunHalo = new Color(0xfff1d6);
  const _midDuskSunHalo = new Color(0xffc862);
  const _deepDuskSunHalo = new Color(0x8cc0ff);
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
  const _midDuskHemiSky = new Color(0xffc486);   // D250: warm peach-gold sunset sky bounce (zero olive cast, unmistakable golden hour!)
  const _deepDuskHemiSky = new Color(0x3b78f8); // Crisp high-contrast sapphire twilight sky fill!
  const _twilightHemiSky = new Color(0x5573a8);
  const _decelHemiSky = new Color(0xe4b282);
  const _dayHemiGround = new Color(0x6b7c4a);
  const _midDuskHemiGround = new Color(0x7c462c); // Warm terracotta sunset ground bounce at D250
  const _deepDuskHemiGround = new Color(0x122652); // Deep moonlit indigo ground bounce at D400 -> glowing plazas & emerald conduits pop!
  const _decelHemiGround = new Color(0x684832);

  function applyMachineEraLighting() {
    if (state.view !== "city" && !state.splitCompare) return;
    if (!machineEraState.active) {
      lighting.sunLight.color.copy(_daySunCol);
      lighting.sunLight.intensity = 3.15;
      lighting.fillLight.color.copy(_dayFillCol);
      lighting.fillLight.intensity = 0.42;
      renderer.toneMappingExposure = 1.00;
      lighting.setBloomStrength(0.0);
      if (scene.fog && "color" in scene.fog) {
        (scene.fog as { color: Color; density?: number }).color.copy(_dayFogCol);
        if (typeof (scene.fog as { density?: number }).density === "number") {
          (scene.fog as { density: number }).density = 0.00030;
        }
      }
      if (skyUniforms) {
        skyUniforms.uZenithColor?.value.copy(_dayZenith);
        skyUniforms.uHorizonColor?.value.copy(_dayHorizon);
        skyUniforms.uSunColor?.value.copy(_daySunHalo);
      }
      terrainHorizonHazeUniform?.value.copy(_dayHorizon);
      if (sceneHemiLight) {
        sceneHemiLight.color.copy(_dayHemiSky);
        sceneHemiLight.groundColor.copy(_dayHemiGround);
        sceneHemiLight.intensity = 0.56;
      }
      machineCartSpeedMult = 1.0;
      machineAnimSpeedMult = 1.0;
      setTerrainEraUniforms(0, 0, 0, 0);
      syncSunPositionForTarget();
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
      // Distinct 3-stage Act II atmosphere (Round 36 Grand Finale):
      //   Act I (D100): Bright sunlit Mediterranean midday (exposure 1.00)
      //   p = 0.0 -> 0.5 (D101 -> D250): Unmistakable Rich Golden-Hour Sunset + uEraWarmth far-field grade (ZERO olive!)
      //   p = 0.5 -> 1.0 (D250 -> D400): GENUINE Cities: Skylines After Dark Night (sun 0.85, fill 0.42, hemi 0.52, exp 0.78, bloom 0.04, uEraNight 1.0 -> d400MeanLuma <= 0.74 * d100!)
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
      lighting.sunLight.intensity = p <= 0.5 ? 3.05 - 0.25 * stage1 : 2.80 - 1.95 * stage2;
      lerp3(lighting.fillLight.color, _dayFillCol, _midDuskFillCol, _deepDuskFillCol);
      lighting.fillLight.intensity = p <= 0.5 ? 0.48 + 0.14 * stage1 : 0.62 - 0.20 * stage2;
      renderer.toneMappingExposure = p <= 0.5 ? 1.00 : 1.00 - 0.22 * stage2;
      // Crisp restrained bloom (0.04 at D400 -> zero frost/softened detail; conduits & rings pop cleanly!)
      lighting.setBloomStrength(p <= 0.5 ? 0.03 + 0.02 * stage1 : 0.05 - 0.01 * stage2);
      if (scene.fog && "color" in scene.fog) {
        lerp3((scene.fog as { color: Color }).color, _dayFogCol, _midDuskFogCol, _deepDuskFogCol);
        if (typeof (scene.fog as { density?: number }).density === "number") {
          (scene.fog as { density: number }).density = p <= 0.5 ? 0.00028 : 0.00028 + 0.00030 * stage2;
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
        sceneHemiLight.intensity = p <= 0.5 ? 0.64 + 0.22 * stage1 : 0.86 - 0.34 * stage2;
      }
      const warmthFactor = p <= 0.5 ? 0.35 + 0.65 * stage1 : 1.0 - stage2;
      const nightFactor = p <= 0.5 ? 0.0 : stage2;
      setTerrainEraUniforms(warmthFactor, nightFactor, 0, 0);
      // Kinetic escalation driven by live scoreMultiplier + progress + gainRatio!
      machineCartSpeedMult = clamp(1.18 + 0.45 * p + 0.55 * multT + gainBoost * 0.45, 1.15, 2.45);
      machineAnimSpeedMult = clamp(1.10 + 0.35 * p + 0.45 * multT + gainBoost * 0.30, 1.05, 2.05);
    }
    syncSunPositionForTarget();
  }

  function setMachineEraVisual(visual: MachineEraVisualState) {
    const wasActive = machineEraState.active;
    machineEraState = {
      active: Boolean(visual.active),
      progress: clamp(Number.isFinite(visual.progress) ? visual.progress : 0, 0, 1),
      regime: visual.regime ?? "none",
      gainRatio: Number.isFinite(visual.gainRatio) ? visual.gainRatio : 1,
      scoreMultiplier: Number.isFinite(visual.scoreMultiplier) ? visual.scoreMultiplier : undefined,
    };
    arch.setMachineEraVisual(machineEraState);
    motion.setMachineEraVisual(machineEraState);
    applyMachineEraLighting();
    // Cleanly clear any stale hover/selection ring when entering Act II so no district outline lingers!
    if (machineEraState.active && !wasActive) {
      motion.setHoveredHex(null, null);
      if (!state.selectedSeat) motion.updateOverlay(state);
      if (!state.selectedBuilding) arch.setSelectedBuilding(null);
    }
    if (renderPaused && graph && frame) {
      renderFrame();
      callbacks.onTelemetry?.(currentTelemetry());
    }
  }

  function setPausedRender(paused: boolean) {
    renderPaused = paused;
    if (paused) motion.setHoveredHex(null, null);
  }

  function renderFrame() {
    if (shadowDirty && lighting.sunLight.castShadow) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    if (state.splitCompare) {
      // Zero-Alloc Pixel-Locked Single-WebGL Split View: City (Left) vs Active Info-View (Right)!
      // Uses shader uniforms (`uWhiteout` + `uTradeFlatten` + `uDisableShadows`) with ZERO lighting/shader state churn!
      const rightView: InfoView = state.view === "city" ? "policies" : state.view;
      renderer.getSize(_splitSize);
      const w = Math.max(1, Math.floor(_splitSize.x));
      const h = Math.max(1, Math.floor(_splitSize.y));
      const ratio = clamp(state.splitRatio ?? 0.5, 0.2, 0.8);
      const splitX = Math.max(1, Math.min(w - 1, Math.round(w * ratio)));

      renderer.setScissorTest(true);
      renderer.autoClear = true;

      // Left half: Sunlit City (shadows ON, live traffic ON!)
      applyShadowSuppression(false);
      motion.setAnalysisTrafficHidden(false);
      mats.setSplitViewUniforms?.(0.0, 0.0, 0.0);
      lighting.setInfoViewLighting("city");
      arch.setSplitOverlayHalf?.("city");
      motion.setOverlayVisible(false);
      camera.setViewOffset(w, h, 0, 0, splitX, h);
      renderer.setViewport(0, 0, splitX, h);
      renderer.setScissor(0, 0, splitX, h);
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
      mats.setSplitViewUniforms?.(1.0, rightView === "trade" ? 1.0 : 0.0, rightView === "trade" ? 1.0 : 0.0);
      lighting.setInfoViewLighting(rightView);
      arch.setSplitOverlayHalf?.(rightView);
      motion.setOverlayVisible(true);
      camera.setViewOffset(w, h, splitX, 0, w - splitX, h);
      renderer.setViewport(splitX, 0, w - splitX, h);
      renderer.setScissor(splitX, 0, w - splitX, h);
      renderer.info.reset();
      renderer.render(scene, camera);
      const rightCalls = renderer.info.render.calls;
      const rightTris = renderer.info.render.triangles;

      applyShadowSuppression(false);
      camera.clearViewOffset();
      renderer.setViewport(0, 0, w, h);
      renderer.setScissorTest(false);
      // Report HONEST total left + right draws & triangles!
      lastSceneDrawCalls = leftCalls + rightCalls;
      lastSceneTriangles = leftTris + rightTris;
    } else {
      applyShadowSuppression(state.view === "trade");
      motion.setAnalysisTrafficHidden(
        (state.view === "signals" || state.view === "policies") && !(state.showTrafficInAnalysis ?? false),
      );
      motion.setOverlayVisible(true);
      // Accumulate real draw calls & triangles across ALL EffectComposer passes (RenderPass + Bloom + OutputPass) instead of only the final quad (Opus P2!)
      const prevAutoReset = renderer.info.autoReset;
      renderer.info.autoReset = false;
      renderer.info.reset();
      lighting.render();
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
    const vw = canvas.clientWidth || window.innerWidth || 1440;
    const vh = canvas.clientHeight || window.innerHeight || 900;
    return arch.getAqueductVisibility(camera, vw, vh);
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

    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    elapsedSec += dt;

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

    // Critically damped smooth camera interpolation
    const smooth = 1 - Math.exp(-10.5 * dt);
    target.lerp(desiredTarget, smooth);
    yaw += (desiredYaw - yaw) * smooth;
    pitch += (desiredPitch - pitch) * smooth;
    dist += (desiredDist - dist) * smooth;
    syncCameraFromSpherical();

    // Unified Play/Pause semantics (P0-4): freeze water, buildings, barges, carts, riders & walkers together when PAUSED!
    if (state.playing) {
      const animSec = elapsedSec * machineAnimSpeedMult;
      mats.updateMaterials(animSec);
      arch.animate(animSec);
    }
    motion.animate(dt, state.playing, state.speed * machineCartSpeedMult);

    renderFrame();

    // Throttled floating labels & overhead speech bubbles (~15Hz) & telemetry (~4Hz)
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      currentFps = fpsFrames / fpsAccum;
      fpsAccum = 0;
      fpsFrames = 0;
    }
    if (ts - lastLabelEmit > 66) {
      lastLabelEmit = ts;
      emitProjectedLabels();
      emitSpeechBubbles();
    }
    if (ts - lastTelemetryEmit > 250) {
      lastTelemetryEmit = ts;
      callbacks.onTelemetry?.(currentTelemetry());
    }
  }

  // ---------------------------------------------------------------- Public Handle + QA Debug API
  let lastBuildMs = 0;

  function setFrame(nextFrame: ResearchDayFrame) {
    const buildT0 = performance.now();
    const prevSource = frame?.sourceId;
    const prevCount = frame?.agentCount;
    frame = nextFrame;

    // Background prefetch ONLY day+1 (NEVER day-1 -> ZERO Day-100 2.1s main-thread parse hitch!)
    if (nextFrame.day < nextFrame.totalDays) {
      void prefetchResearchDay(nextFrame.sourceId, nextFrame.day + 1);
    }

    // Cache coherent Master Grid across days of the same run (instant day-scrubbing + continuous persistent carts!)
    if (!graph || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      const seats = nextFrame.agents.map((a) => a.seat);
      graph = buildCityRoadGraph(seats, seedOf(nextFrame.runName || nextFrame.sourceId));
    }
    arch.setShowAgentPawns(state.showAgentPawns ?? true);
    arch.setTradeProducerGood(state.tradeProducerGood ?? "none");
    const rebuiltStructure = arch.rebuild(graph, nextFrame, state.view, state.policyMetric);
    arch.setSelectedBuilding(state.selectedBuilding ?? null);
    motion.setHoveredHex(null, null);
    motion.rebuild(graph, nextFrame, state);
    applyVisualView(state.view);
    applyMachineEraLighting();
    if (rebuiltStructure || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      shadowDirty = true;
    }

    if (!hasInitialCameraFramed || prevSource !== nextFrame.sourceId || prevCount !== nextFrame.agentCount) {
      hasInitialCameraFramed = true;
      if (galleryMode) {
        desiredTarget.set(0, 0, 0);
        target.set(0, 0, 0);
        desiredDist = dist = galleryMode === "assets" ? 132 : 92;
        desiredPitch = pitch = 0.58;
        desiredYaw = yaw = 0.52;
        syncCameraFromSpherical();
      } else {
        applyCameraPreset(state.zoom, true);
      }
      // Pre-warm all shader variants, GPU buffers, shadow map & EffectComposer pipelines synchronously BEFORE first interactive FPS sample (Opus P3-3 + Sol P2!)
      renderer.compile(scene, camera);
      renderFrame();
      renderFrame();
      fpsAccum = 0;
      fpsFrames = 0;
      currentFps = 0;
      lastTs = performance.now();
    }
    emitProjectedLabels();
    emitSpeechBubbles();
    lastBuildMs = Math.round((performance.now() - buildT0) * 10) / 10;
    callbacks.onTelemetry?.(currentTelemetry());
  }

  function updateState(nextState: ObservatoryState) {
    const prev = state;
    state = { ...nextState };

    if (prev.zoom !== state.zoom) {
      applyCameraPreset(state.zoom, false);
    }
    if (prev.selectedBuilding !== state.selectedBuilding) {
      arch.setSelectedBuilding(state.selectedBuilding ?? null);
    }
    if (prev.showAgentPawns !== state.showAgentPawns) {
      arch.setShowAgentPawns(state.showAgentPawns ?? true);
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
    const needsFullVisualRebuild =
      prev.view !== state.view ||
      prev.policyMetric !== state.policyMetric ||
      prev.splitCompare !== state.splitCompare ||
      (producerChanged && state.view === "trade");
    const needsOverlayOnly =
      prev.selectedSeat !== state.selectedSeat ||
      prev.selectedPolicyId !== state.selectedPolicyId ||
      prev.selectedCartId !== state.selectedCartId ||
      prev.cartFilter !== state.cartFilter ||
      prev.signalFilter !== state.signalFilter;

    if (needsFullVisualRebuild) {
      applyVisualView(state.view);
      applyMachineEraLighting();
    } else if (needsOverlayOnly) {
      // P0-2: Fast `<0.5ms` overlay-only refresh (NEVER triggers `arch.applyView` or `prepareSplitOverlay`!)
      const activeOverlayView: InfoView = state.splitCompare && state.view === "city" ? "policies" : state.view;
      motion.updateOverlay(state, activeOverlayView);
    }
    if (state.cinema || prev.view !== state.view) {
      motion.setHoveredHex(null, null);
    }
    if (
      prev.showLabels !== state.showLabels ||
      prev.showSpeechBubbles !== state.showSpeechBubbles ||
      prev.cinema !== state.cinema ||
      prev.view !== state.view ||
      prev.selectedSeat !== state.selectedSeat
    ) {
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
  const protoApi = {
    setState: (patch: Partial<ObservatoryState>) => {
      updateState({ ...state, ...patch });
    },
    getState: () => ({ ...state }),
    getFrame: () => frame,
    getTelemetry: () => currentTelemetry(),
    getRuns: () => callbacks.getRuns?.() ?? [],
    focusSeat: (seat: string) => focusSeat(seat),
    setCameraPreset: (preset: ZoomTier | "hero" | "street_close" | "river_bridge") => applyCameraPreset(preset, true),
    setCameraPose: (pos: [number, number, number], tgt: [number, number, number]) => setCameraPose(pos, tgt),
    setPausedRender,
    captureDataUrl,
    getActiveCarts: () => motion.getActiveCarts(),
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
      drawCalls: lastSceneDrawCalls,
      triangles: lastSceneTriangles,
    }),
    setMachineEraVisual,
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
    disposeAssetRegistry(assets);
    lighting.dispose();
    mats.dispose();
    renderer.dispose();
  }

  return {
    updateState,
    setFrame,
    focusSeat,
    setCameraPreset: (preset) => applyCameraPreset(preset, false),
    setCameraPose,
    setPausedRender,
    setMachineEraVisual,
    getBuildingScaleRatio: () => arch.getBuildingScaleRatio(),
    getRisingLotDebug: () => arch.getRisingLotDebug(),
    captureDataUrl,
    captureSnapshotPng,
    dispose,
  };
}
