import {woodlandShade} from "./woodland";
import { coastGrowth, getActiveWorldPlan, type WorldPlan } from "./world-plan";
import { syncPorterSunDir } from "./street-life";
import {
  ACESFilmicToneMapping,
  BackSide,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DirectionalLight,
  DoubleSide,
  ImageBitmapLoader,
  Quaternion,
  DepthTexture, DataTexture, RedFormat, LinearFilter,
  FogExp2,
  HalfFloatType, RGBFormat, UnsignedInt101111Type,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  RGBADepthPacking,
  SRGBColorSpace,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { pixelRatio as displayRatio, standard, type Graphics } from "./graphics";
import { GOOD_COLOR } from "../good-colors";
import { MUTED_ROOF_PALETTE } from "./roof-palette";
export { MUTED_ROOF_PALETTE };
import { COMMODITY_COLORS } from "./brand";
import {
  atmosphereLut, atmospherePalette, CLOUD_FIELD_URL, createCinematicLensShaderConfig,
  createFilmicLutShaderConfig, resolveAtmospherePreset, SKY_PHOTO_LOOKS, SKY_PHOTO_URLS,
  type AtmosphereId, type AtmospherePreset,
} from "./living-city";
import { createDawnLutDataTexture, type DawnLutId } from "./lut/dawn-luts";
import {
  ROMAN_TEXTURE_URLS,
  createPlaceholderPbrArrayPair,
  hydratePbrArrayPair,
  upgradeTexture,
} from "./materials/texture-library";
import {
  IDLE_PROCEDURAL_FAMILIES, createIdleProceduralGate,
  type IdleProceduralGate, type IdleProceduralGateTelemetry, type ProceduralFamily,
} from "./materials/texture-pipeline";
import { ERIDU_MICRO_DETAIL_GLSL, microDetailApplyGlsl } from "./materials/micro-detail-glsl";
import {
  STAGE_CAP_LANDMARK,
  STAGE_CAP_ORDINARY,
  STAGE_FLATTEN_BEGINNORMAL_GLSL,
  STAGE_FLATTEN_BEGINVERTEX_GLSL,
  STAGE_FLATTEN_VERT_UNIFORMS_GLSL,
  STAGE_LAYER_RANK,
  STAGE_PLATE_PALETTES,
  STAGE_PORCELAIN_PALETTE,
  STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL,
  applyStagePlateTheme,
  buildStagePorcelainFragGlsl,
  createStageFlattenUniforms,
  stageLayerLiftOffset,
  type StageFlattenUniforms,
  type StageLayerRankName,
  type StagePlateTheme,
  type StageSurfaceKind,
} from "./stage/stage-flatten";
import {
  createPolishedBrassRailMaps,
  createSingleRoadAppearanceTextureSet,
  createSingleSteampunkStyleMaterial,
  type ConcreteRoadAppearanceId,
  type RoadAppearanceTextureSet,
  type SteampunkStyleMaterialSet,
} from "./assets/steampunk-textures";
import { getArrivalEvents, onArrivalComplete } from "../arrival";
import { installProgramAudit } from "./perf/program-audit";
import type { ArchitecturalStyleId, InfoView, RoadAppearanceId } from "./types";

export type { ConcreteRoadAppearanceId, SteampunkStyleMaterialSet } from "./assets/steampunk-textures";

// Sprint 5 (§1.3 item 4): Painterly distance fog falloff — cap keeps ridge shapes, luma term protects sunlit walls and lifts darks first.
ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  fogFactor = min(fogFactor, 0.86);
  float eriduFogLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  fogFactor *= mix(1.0, 0.74, smoothstep(0.30, 1.10, eriduFogLuma));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif
`;

function glslSmoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Sprint 5 (§1.3 item 1): Pure linear-RGB computation of what the procedural sky dome displays at the horizon
 * away from the sun (`horizonGlow`). Used as the single source of truth for `skyMat.uniforms.uAirColor`, terrain
 * `uHorizonHazeCol`, `renderer.setClearColor`, and `.obs-shell` `--stage-bg`. `fog.color` starts from it too.
 */
export function computeSkyHorizonLinear(
  zenith: Color,
  horizon: Color,
  sun: Color,
  skyCityMode: number,
  out = new Color(),
): Color {
  const mode = Math.max(0, Math.min(1, Number.isFinite(skyCityMode) ? skyCityMode : 1));
  // Match the swatch's horizon, with only a small sun-coloured aerial veil.
  out.copy(horizon).lerp(sun, 0.035 * mode);
  return out;
}

export interface ObservatoryMaterials {
  // Natural valley, ground, strata & water
  valleyTerrainMat: MeshStandardMaterial;
  meadowTerrainMat: MeshStandardMaterial;
  hexGroundMat: MeshStandardMaterial;
  townEarthMat: MeshStandardMaterial;
  riverBankMat: MeshStandardMaterial;
  quayWallMat: MeshStandardMaterial;
  riverWaterMat: MeshStandardMaterial;

  // Architectural & extractor materials (unique PBR surfaces — zero bricks on trees, plaster, wood, roofs, or carts!)
  districtMasonry?: { wall: MeshLambertMaterial; roof: MeshLambertMaterial };
  assetBodyMat: MeshStandardMaterial;
  assetRoofMat: MeshStandardMaterial;
  assetBodyFlatMat: MeshStandardMaterial;
  assetRoofFlatMat: MeshStandardMaterial;
  /** Vertex-colored AssetPool-ready surface materials (preserve MeshComposer vertex colors + Trade flattening). */
  assetFoliageMat: MeshStandardMaterial;
  assetFoliageFlatMat: MeshStandardMaterial;
  assetReedsSwayMat: MeshStandardMaterial;
  assetPlasterMat: MeshStandardMaterial;
  assetPlasterFlatMat: MeshStandardMaterial;
  assetTimberMat: MeshStandardMaterial;
  assetTimberFlatMat: MeshStandardMaterial;
  assetStoneMat: MeshStandardMaterial;
  assetStoneFlatMat: MeshStandardMaterial;
  assetBrickMat: MeshStandardMaterial;
  assetBrickFlatMat: MeshStandardMaterial;
  /** Standalone (non-vertex-colored) dedicated PBR materials for direct meshes & custom geometry. */
  plasterWallMat: MeshStandardMaterial;
  roofTintMat: MeshStandardMaterial;
  timberMat: MeshStandardMaterial;
  brickStoneMat: MeshStandardMaterial;
  weatheredBrickMat: MeshStandardMaterial;
  dressedStoneMat: MeshStandardMaterial;
  cropWheatMat: MeshStandardMaterial;
  cropFlaxMat: MeshStandardMaterial;
  clayPitMat: MeshStandardMaterial;
  foliageMat: MeshStandardMaterial;
  /** GTA Vice City alpha-cutout canopy leaf-card PBR materials + matching dappled shadow depth materials! */
  treeCanopyBroadleafMat?: MeshStandardMaterial;
  treeCanopyCypressMat?: MeshStandardMaterial;
  treeCanopyBroadleafDepthMat?: MeshDepthMaterial;
  treeCanopyCypressDepthMat?: MeshDepthMaterial;
  rockMat: MeshStandardMaterial;
  agentMeepleMat: MeshStandardMaterial;
  agentGlowMat: MeshStandardMaterial;

  /** 4 parallel Sumer-Steampunk architectural style PBR material sets (`solid`, `metallic`, `glazed`, `emissive`, `glass`). */
  steampunkStyles: Record<ArchitecturalStyleId, SteampunkStyleMaterialSet>;

  // Flat ground-level unified road & civic plaza materials (Caesar IV sandstone cohesion + 4 Sumer-Steampunk appearances)
  roadHighwayMat: MeshStandardMaterial;
  roadImperialMat: MeshStandardMaterial;
  roadLocalMat: MeshStandardMaterial;
  roadJunctionMat: MeshStandardMaterial;
  roadCurbMat: MeshStandardMaterial;
  roadPlinthMat: MeshStandardMaterial;
  /** Polished brushed-brass material for 3D steam-tram rails (`lapis_tramway`) and avenue brass accents. */
  roadRailMat: MeshStandardMaterial;
  courtyardStoneMat: MeshStandardMaterial;
  parkGrassMat: MeshStandardMaterial;
  roadDirtMat: MeshStandardMaterial;
  roadCobbleMat: MeshStandardMaterial;
  roadPavedMat: MeshStandardMaterial;

  // Info-view overlay & non-blooming vector materials
  flattenedPadMat: MeshStandardMaterial;
  policyHeatMat: MeshStandardMaterial;
  awakeColumnMat: MeshStandardMaterial;
  circuitInwardMat: MeshBasicMaterial;
  circuitOutwardMat: MeshBasicMaterial;
  circuitActionMat: MeshBasicMaterial;
  signalLinkMat: MeshBasicMaterial;
  signalCoverageMat: MeshBasicMaterial;
  signalBrokenMat: MeshBasicMaterial;
  tradeGoodMats: Record<string, MeshBasicMaterial>;

  uniforms: {
    uTime: { value: number };
    uWhiteout: { value: number };
    uTradeFlatten: { value: number };
    uDisableShadows: { value: number };
  };
  /** Sprint 3 shared UKKIN Stage Ripple-Crush & Cool Porcelain whiteout uniforms (independent of uTradeFlatten). */
  stageUniforms: StageFlattenUniforms;
  /** Cold Dawn #4 telemetry: synchronous daylight PMREM bake duration in ms. */
  pmremBakeMs: number;
  /**
   * Injects always-compiled whiteout + Stage Ripple-Crush uniforms into an external MeshStandardMaterial
   * (e.g. skyscraper & citadel plaza materials in architecture.ts) so InfoView/Stage toggles NEVER swap materials (`Δprograms = 0`).
   */
  applyStageMaterialHook: (
    mat: MeshStandardMaterial,
    opts?: {
      landmark?: boolean;
      groundY?: number;
      surfaceKind?: StageSurfaceKind;
      infoHex?: number;
      infoRoughness?: number;
      isEmissive?: boolean;
    },
  ) => void;
  envMap: Texture;
  readonly atlasesLoaded: boolean;
  atlasesReady: Promise<boolean>;
  applyInfoViewMaterials: (view: InfoView) => void;
  setSplitViewUniforms: (whiteout: number, flatten: number, disableShadows?: number) => void;
  /** Gates shadows strictly via `uDisableShadows` without touching `sunLight.castShadow` or `renderer.shadowMap.enabled`. */
  setUserShadowsDisabled?: (disabled: boolean) => void;
  /** Switches all survey plate uniforms between Warm Limestone (light) and Navy Slate (dark). */
  setPlateTheme?: (theme: StagePlateTheme) => void;
  updateMaterials: (elapsedSec: number) => void;
  /** Living-city drifting cloud-shadow strength (`0` = off; clamped to `[0, 0.6]`). */
  setCloudShadows?: (strength: number) => void;
  getCloudShadowStrength?: () => number;
  /** Updates PBR reflections across the scene after the procedural sky bake. */
  setEnvironmentMap?: (envTex: Texture) => void;
  /** Sprint 6 (F4): Registers external PBR materials (e.g. architecture/motion) so skybox env swaps update them with zero shader split. */
  registerEnvMaterial?: (mat: MeshStandardMaterial) => void;
  /** Syncs atmosphere-reactive materials (especially GTA river water reflections & sun-glint path) to active preset. */
  setAtmosphere?: (preset: AtmospherePreset) => void;
  /** Locks water sun-glints and specular highlights directly to the live scene sun direction vector. */
  setSunDirection?: (dir: Vector3) => void;
  setCoastalWater: (coast: CoastalWater | null) => void;
  /** Smoothly shifts terrain & water shader uniforms into the Act II Machine Era (copper warmth, dusk/lantern sheen). */
  setWindowPower?: (power: number) => void;
  setMachineEraAtmosphere?: (active: boolean, progress: number) => void;
  /** Live-switches all road, curb, junction & courtyard textures across the 4 Sumer-Steampunk road appearances with zero GPU leaks. */
  setRoadAppearance: (appearance: Exclude<RoadAppearanceId, "auto">) => void;
  getRoadAppearance?: () => Exclude<RoadAppearanceId, "auto">;
  /** Progressively upgrades fast-boot 128² procedural PBR textures to 256² during browser idle slices (1 texture/slice, >8ms remaining). */
  scheduleIdleTextureUpgrade?: (delayMs?: number, isBusy?: () => boolean) => void;
  /** Sprint 6 R2 (P3): Pre-uploads Frame-1 atlases & shared shader textures to GPU during the compile hold so firstDraw never stalls on texture uploads. */
  initBootTextures?: (targetRenderer?: WebGLRenderer) => void;
  /** Telemetry for post-first-frame idle procedural PBR texture upgrade (Opus #251). */
  getTextureUpgradeStats?: () => {
    currentTexResolution: number;
    upgradeStartMs: number | null;
    upgradeDoneMs: number | null;
    upgradeDurationMs: number | null;
    longestTaskMs: number;
    tasksCompleted: number;
    totalTasks: number;
  } & Partial<IdleProceduralGateTelemetry>;
  /** Sets active procedural PBR texture resolution tier (`interactive` 256/512, `studio` 512, `cinema_4k` 1024). */
  setTextureTier?: (tier: "interactive" | "studio" | "cinema_4k") => void;
  dispose: () => void;
}

export interface LightingAndPost {
  setGraphics: (settings:Graphics)=>void;
  /** Switches engine quality tier (`interactive` / `studio` / `cinema_4k`). Returns true if canvas backing size changed. */
  setRenderTierConfig?: (tier: "interactive" | "studio" | "cinema_4k") => boolean;
  getRenderTierConfig?: () => "interactive" | "studio" | "cinema_4k";
  /** True when active skybox has finished loading (or skybox is inactive). */
  isSkyboxReady?: () => boolean;
  skyDome: Mesh;
  sunLight: DirectionalLight;
  fillLight: DirectionalLight;
  hemiLight: HemisphereLight;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  setInfoViewLighting: (view: InfoView) => void;
  /** Smoothly blends sky dome, fog, shadow strength & bloom into the active Warm Limestone / Navy Slate survey plate. */
  setStageLighting: (stageWhiteout: number, stagePhase: number, bypassPost?: boolean) => void;
  /** Switches survey plate lighting between Light (Warm Limestone) and Dark (Navy Slate). */
  setPlateTheme?: (theme: StagePlateTheme) => void;
  /** Cold Dawn #4: smoothly fades baked directional shadows in (`0 -> 1`) after idle+1 shadow bake completes. */
  setShadowFade: (fade01: number) => void;
  setShadowExtent: (halfSize: number) => void;
  setBloomStrength: (strength: number) => void;
  /** Social-media cinematic lens: tilt-shift focus band + vignette + vibrance + soft bloom floor. */
  setCinematicLens: (enabled: boolean) => void;
  isCinematicLensEnabled: () => boolean;
  /** Scales max directional-shadow frustum coverage (render distance). */
  setShadowCoverage: (scale: number) => void;
  /** Analytic 3D-style Filmic Color-Grading LUT pass (active in `city` view; strictly bypassed in whiteout lenses). */
  setAtmosphereLut: (preset: AtmospherePreset, enabled: boolean, strength?: number) => void;
  setLutStrip: (texture: Texture | null, mix?: number) => void;
  setDawnLutPreset: (id: DawnLutId | null) => void;
  setFirstLight: (amount: number) => void;
  setArrivalSun: (offset: Vector3, discScale: number) => void;
  setCloudCoverage: (coverage?: number) => void;
  setHaze: (haze?: number) => void;
  isLutEnabled: () => boolean;
  /** Select the procedural sky and schedule its 256px reflection bake. */
  setSkyboxPreset: (preset: AtmospherePreset, active: boolean, onEnvReady?: (envTex: Texture) => void, durationMs?: number) => void;
  isAtmosphereTransitioning: () => boolean;
  setSkyboxActive: (active: boolean) => void;
  /** Shared simulation clock, frozen with the city. */
  updateSkyDrift: (elapsedSec: number) => void;
  getLoadedSkyboxes: () => AtmospherePreset[];
  skyUniforms: {
    uZenithColor: { value: Color };
    uHorizonColor: { value: Color };
    uGroundColor: { value: Color };
    uSunColor: { value: Color };
    uSunDir: { value: Vector3 };
    uTime: { value: number };
    uCloudField: { value: Texture };
    uCloudBase: { value: number };
    uCloudWind: { value: Vector2 };
    uCloudCoverage: { value: number };
    uCloudSharp: { value: number };
    uCloudSteps: { value: number };
    uCirrus: { value: number };
    uHaze: { value: number };
  };
  /** Flushes any deferred composer/bloom resize immediately (used before Split Compare reads `composer.readBuffer`). */
  ensureComposerSize: () => void;
  /** Pre-allocates the analytical MSAA `diagram` render target during arrival splash so first lens switch has 0 target-alloc hitch (G-P8). */
  prewarmDiagramTarget?: () => void;
  /** Sprint 6 R2 (P3): Compiles active Frame-1 composer post-pass materials (LUT/bloom/output) against their exact matching render targets during the compile hold. */
  precompilePostPasses?: (targetRenderer?: WebGLRenderer, targetCamera?: Camera) => Promise<void>;
  /** P0-4: Idempotently pre-compiles sky-bake & PMREM programs behind the post-reveal idle budget so first preset switch has deltaPrograms === 0. */
  prewarmSkyBake?: () => void;
  /** Sprint 5 (§1.3 item 1): Computes linear sky horizon colour from live sky uniforms. */
  skyHorizonLinear?: (out?: Color) => Color;
  /** Sprint 5 (§1.3 + W4): Binds terrain horizon haze uniform and `.obs-shell` element for single-source atmosphere sync. */
  bindAtmosphereTargets?: (horizonHazeUniform: { value: Color } | null, shellEl: HTMLElement | null) => void;
  /** Sprint 5 (§1.3 + W4): Copies live sky horizon (or plate bg) into sky uAirColor, terrain haze, clearColor and `--stage-bg`, and mixes the fog from it. */
  syncHorizonFogColor?: (overrideColor?: Color) => void;
  /** The haze over the land, mixed into the fog by `syncHorizonFogColor`. */
  aerialFogColor?: Color;
  /** Sprint 5 (P3): Caps LUT raymarch taps while camera moves and restores 160ms after settle (uniforms only). */
  setInteractionQuality?: (moving: boolean, onRestore?: () => void) => void;
  /** Sprint 5 (Curtain Step B): Renders current scene with active path into offscreen sRGB wipe cache target. */
  renderToCurtainTarget?: (slot: "city" | "lens") => void;
  /** Sprint 5 (Curtain Step B): Draws single full-screen wipe quad from cached City and Lens targets. */
  compositeCurtain?: (splitUv01: number) => void;
  /** Resizes renderer & composer; skips WebGL buffer clears when `(width, height, pr)` are unchanged. Returns true if canvas backing size changed. */
  resize: (width: number, height: number) => boolean;
  render: () => void;
  dispose: () => void;
}

/** Sun-baked roof palette lives in zero-dep `./roof-palette.ts` and is re-exported above. */

const _ph0 = new Color(0xd8cfc4);
const _ph1 = new Color(0xd9a75c);
const _ph2 = new Color(0xc85a32);
const _ph3 = new Color(0x9b2c1a);

/** Single-meaning Carved-Clay Policy Density ramp: warm ash stone -> low ochre -> mid kiln terracotta -> deep ember-crimson. */
export function policyHeatColor(t: number, target = new Color()): Color {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.05) {
    return target.copy(_ph0);
  }
  if (c < 0.38) {
    const k = (c - 0.05) / 0.33;
    return target.copy(_ph0).lerp(_ph1, k);
  }
  if (c < 0.72) {
    const k = (c - 0.38) / 0.34;
    return target.copy(_ph1).lerp(_ph2, k);
  }
  const k = (c - 0.72) / 0.28;
  return target.copy(_ph2).lerp(_ph3, k);
}

/** Clean Awake / Sleep / Signal-or-Error Wake semantic tint for info-views & solid metric pillars. */
export function awakeTintColor(
  state: "awake" | "asleep" | "signal_wake",
  target = new Color(),
): Color {
  if (state === "awake") return target.setHex(0xf59e0b);
  if (state === "signal_wake") return target.setHex(0xe05a47);
  return target.setHex(0x4776a8);
}

function makeSolidTexture(rgba: [number, number, number, number], srgb: boolean): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 4;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${rgba[3] / 255})`;
  ctx.fillRect(0, 0, 4, 4);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makePaperWhiteTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f2f4f6";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 600; i++) {
    const x = (i * 53) % size;
    const y = (i * 97) % size;
    const v = 236 + ((i * 17) % 12);
    ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function deriveNormalAndRoughness(
  height: Float32Array,
  size: number,
  strength: number,
  minRough: number,
  maxRough: number,
  repeat: [number, number],
  anisotropy: number,
): { normal: CanvasTexture; roughness: CanvasTexture } {
  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d")!;
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d")!;
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const gx = height[y * size + xp]! - height[y * size + xm]!;
      const gy = height[yp * size + x]! - height[ym * size + x]!;
      const nx = -gx * strength;
      const ny = gy * strength;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      // Recessed mortar/crevices stay rougher; raised faces slightly smoother
      const rVal = Math.round((maxRough - (maxRough - minRough) * Math.max(0, Math.min(1, height[y * size + x]!))) * 255);
      // The matching relief and roughness share wrap, pitch and UVs.
      // Carry roughness in the unused normal alpha for architecture shading.
      nImg.data[idx + 3] = rVal;
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normal = new CanvasTexture(nCanvas);
  normal.colorSpace = NoColorSpace;
  normal.wrapS = RepeatWrapping;
  normal.wrapT = RepeatWrapping;
  normal.repeat.set(repeat[0], repeat[1]);
  // Average subpixel relief sooner at grazing angles to suppress specular
  // sparkle. Preserve full anisotropic filtering on the painted albedo.
  normal.anisotropy = Math.min(4,anisotropy);
  normal.minFilter = LinearMipmapLinearFilter;
  normal.needsUpdate = true;

  const roughness = new CanvasTexture(rCanvas);
  roughness.colorSpace = NoColorSpace;
  roughness.wrapS = RepeatWrapping;
  roughness.wrapT = RepeatWrapping;
  roughness.repeat.set(repeat[0], repeat[1]);
  roughness.anisotropy = normal.anisotropy;
  roughness.minFilter = LinearMipmapLinearFilter;
  roughness.needsUpdate = true;

  return { normal, roughness };
}

let _proceduralTexSize = 128;

function makeMeadowTextures(anisotropy: number): { albedo: CanvasTexture; normal: CanvasTexture } {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      // Painterly Mediterranean grass glades + dry-clover warm-earth variation + fine directional blade strokes
      const macro =
        Math.sin(u * 2 + v * 1 + 0.5 * Math.cos(v * 2)) * 0.24 +
        Math.cos(u * 3 - v * 2 + 0.4 * Math.sin(u * 3)) * 0.20 +
        Math.sin(u * 5 + v * 4) * 0.12 +
        Math.cos(u * 9 - v * 7) * 0.08;
      const bladeA = Math.sin(u * 34 + v * 14 + Math.sin(v * 11) * 1.4) * 0.11;
      const bladeB = Math.cos(u * 22 - v * 38 + Math.cos(u * 13) * 1.2) * 0.09;
      const hash = (((x * 37 + y * 91) ^ (x * y * 13)) & 63) / 63;
      const warmPatch = Math.max(0, Math.min(1, 0.5 + Math.sin(u * 3 + Math.cos(v * 2) * 1.2) * 0.55));
      const dryClover = warmPatch > 0.62 ? (warmPatch - 0.62) / 0.38 : 0.0;
      const earthFleck = hash < 0.09 ? (0.09 - hash) / 0.09 : 0.0;
      const drySpeck = hash > 0.87 ? 0.16 : 0.0;
      const h = Math.max(0, Math.min(1, 0.52 + macro * 0.30 + (bladeA + bladeB) * 0.65 + (hash - 0.5) * 0.18));
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      // Natural sunlit Mesopotamian olive-meadow sage (desaturated away from harsh neon green so golden-hour stonework is hero!)
      let r = 112 + h * 36 + dryClover * 24 + drySpeck * 38;
      let g = 116 + h * 30 + dryClover * 12 + drySpeck * 24;
      let b = 68 + h * 20 - dryClover * 4 + drySpeck * 10;
      if (earthFleck > 0) {
        r = r * (1 - earthFleck * 0.35) + 132 * (earthFleck * 0.35);
        g = g * (1 - earthFleck * 0.40) + 110 * (earthFleck * 0.40);
        b = b * (1 - earthFleck * 0.36) + 80 * (earthFleck * 0.36);
      }
      aImg.data[idx] = Math.round(Math.max(42, Math.min(225, r)));
      aImg.data[idx + 1] = Math.round(Math.max(52, Math.min(220, g)));
      aImg.data[idx + 2] = Math.round(Math.max(32, Math.min(170, b)));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(18, 18);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.85, 0.88, 0.98, [18, 18], anisotropy);
  roughness.dispose();
  return { albedo, normal };
}

/** Crisp fine Roman/Mesopotamian overlapping barrel terracotta roof tiles (2.2× UV density, natural matte clay — ZERO chunky scales!). */
function makeMediterraneanRoofTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  // Fine authentic Roman imbrex-and-tegula barrel ribs (12 narrow barrel ridges × 14 overlapping courses, tiled at 2.2× repeat)
  const cols = 12;
  const rows = 14;
  const tileW = size / cols;
  const tileH = size / rows;

  for (let y = 0; y < size; y++) {
    const rowIdx = Math.floor(y / tileH);
    const ly = (y % tileH) / tileH; // 0 = top under overlap, 1 = bottom eave lip
    for (let x = 0; x < size; x++) {
      const colIdx = Math.floor(x / tileW);
      const lx = (x % tileW) / tileW; // 0..1 across barrel rib

      // Clean semi-cylindrical Roman barrel tile ridge + subtle gentle eave lip shadow (NO oversized fish-scale curves)
      const barrel = Math.pow(Math.max(0, Math.sin(lx * Math.PI)), 0.72);
      const grooveMask = Math.pow(Math.max(0, 1.0 - Math.sin(lx * Math.PI)), 2.6);
      const lipShadow = ly > 0.87 ? (ly - 0.87) / 0.13 : 0.0;
      const topUnderLip = ly < 0.14 ? 1.0 - ly / 0.14 : 0.0;

      const tileHash = ((rowIdx * 43 + colIdx * 79) ^ (rowIdx * 17 - colIdx * 31)) & 63;
      const tileSeed = tileHash / 63;
      const kilnSmoke = tileHash < 11 ? 0.11 : tileHash < 22 ? 0.05 : 0.0;
      const microPit = (((x * 37 + y * 83) ^ (x * y * 5)) & 31) === 0 ? -0.07 : 0.0;
      const clayGrain = ((((x * 23 + y * 59) ^ (rowIdx * 19 + colIdx * 47)) & 31) / 31 - 0.5) * 0.065;

      // Subtle weathered eave patina gradient across courses
      const eaveWear = 0.04 * Math.sin((x / size) * Math.PI * 6 + Math.cos((y / size) * Math.PI * 4));
      const h = Math.max(
        0.10,
        Math.min(
          1,
          0.36 + 0.52 * barrel - topUnderLip * 0.24 - lipShadow * 0.16 - grooveMask * 0.18 + (tileSeed - 0.5) * 0.06 + clayGrain + microPit,
        ),
      );
      height[y * size + x] = h;

      // Balanced matte clay tonal modulation (0.64 groove/overlap crevices .. 0.96 sun-baked crowns)
      const creviceDark = grooveMask * 0.15 + topUnderLip * 0.13 + lipShadow * 0.08;
      const shadeVal = Math.max(0.60, Math.min(0.97, 0.74 + 0.21 * h + (tileSeed - 0.5) * 0.09 - kilnSmoke - creviceDark - eaveWear));
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(shadeVal * 255);
      aImg.data[idx + 1] = Math.round(shadeVal * (0.968 - kilnSmoke * 0.10) * 255);
      aImg.data[idx + 2] = Math.round(shadeVal * (0.932 - kilnSmoke * 0.14) * 255);
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const roofRepeat: [number, number] = [2.2, 2.2];
  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(roofRepeat[0], roofRepeat[1]);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.15, 0.74, 0.95, roofRepeat, anisotropy);
  return { albedo, normal, roughness };
}

/**
 * Brick-free universal craft-plaster / fine mineral micro-grain PBR maps for shared `assetBodyMat` / `assetBodyFlatMat`.
 * Guarantees trees, carts, horses, sails, wood, awnings, and painted stucco NEVER show brick seams!
 */
function makeArchitecturalMicroTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      // Seamless toroidal organic craft surface undulation + fine mineral tooth (zero grid/brick seams)
      const swell =
        Math.sin(u * 2 + Math.cos(v * 2) * 0.9) * 0.22 +
        Math.cos(v * 3 - Math.sin(u * 3) * 0.8) * 0.16 +
        Math.sin(u * 5 + v * 4 + 0.6 * Math.cos(v * 5)) * 0.10;
      const trowel = Math.sin(u * 7 - v * 6 + Math.sin(u * 3 + v * 2) * 1.4) * 0.065;
      const fineTooth = ((((x * 31 + y * 73) ^ (x * y * 11)) & 63) / 63 - 0.5) * 0.14;
      const microPore = (((Math.floor(x / 2) * 43 + Math.floor(y / 2) * 89) & 63) === 0 ? -0.07 : 0.0);

      const h = Math.max(0, Math.min(1, 0.56 + swell * 0.34 + trowel + fineTooth + microPore));
      height[y * size + x] = h;

      // Subtle, bright neutral-warm shading multiplier (0.89..1.00) so vertex colors remain vivid and crisp
      const shade = Math.max(0.88, Math.min(1.0, 0.915 + (h - 0.5) * 0.15));
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(shade * 255);
      aImg.data[idx + 1] = Math.round(shade * 0.992 * 255);
      aImg.data[idx + 2] = Math.round(shade * 0.978 * 255);
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 0.85, 0.76, 0.94, [1, 1], anisotropy);
  return { albedo, normal, roughness };
}

/** Dedicated 512×512 PBR sun-baked dark weathered Sumerian brickwork (burnt umber, smoked sienna, dark mortar & cracks). */
function makeWeatheredBrickPbr(anisotropy: number): {
  albedo: CanvasTexture;
  neutralAlbedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d")!;
  const nImg = nCtx.createImageData(size, size);

  const courseH = 32;
  const blockW = 64;
  // Deep sun-baked Sumerian kiln brick palette (burnt umber, weathered sienna, smoked ochre, charred brick)
  const brickPalette: ReadonlyArray<readonly [number, number, number]> = [
    [122, 64, 41],
    [102, 52, 33],
    [138, 76, 47],
    [88, 45, 29],
    [114, 62, 39],
    [130, 72, 45],
    [80, 42, 30],
    [108, 58, 36],
  ];

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const xOff = (row % 2) * (blockW / 2);
    for (let x = 0; x < size; x++) {
      const sx = (x + xOff) % size;
      const col = Math.floor(sx / blockW);
      const lx = sx % blockW;
      const hash = ((row * 47 + col * 89) ^ (row * 23 - col * 17)) & 63;
      const wobble = (((x * 17 + y * 31) & 7) - 3) * 0.3;
      const edgeX = Math.min(lx, blockW - 1 - lx);
      const edgeY = Math.min(ly, courseH - 1 - ly);
      const edge = Math.min(edgeX, edgeY) + wobble;
      const chip = edgeX + edgeY < 10 && (hash & 7) < 3 ? (10 - (edgeX + edgeY)) / 10 : 0;
      const isMortar = edge < 2.6;
      const mortarFactor = isMortar ? 0.16 : edge < 5.2 ? 0.66 : 1.0 - chip * 0.44;
      const crack = (hash & 15) === 5 && Math.abs(lx - blockW * 0.55 - Math.cos(ly * 0.24) * 3.0) < 1.1 ? 0.36 : 0;
      const grain = ((((x * 29 + y * 73) ^ (x * y * 7)) & 31) - 15) * 0.009;
      const soot = 0.5 + 0.5 * Math.sin((x / size) * Math.PI * 4 + Math.cos((y / size) * Math.PI * 4));

      const h = Math.max(0, Math.min(1, 0.78 * mortarFactor + 0.12 + grain - crack));
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      if (isMortar) {
        const m = 0.82 + grain * 2.0;
        aImg.data[idx] = Math.round(52 * m);
        aImg.data[idx + 1] = Math.round(41 * m);
        aImg.data[idx + 2] = Math.round(33 * m);

        const nm = Math.round(Math.max(92, Math.min(155, (118 + grain * 180))));
        nImg.data[idx] = nm;
        nImg.data[idx + 1] = Math.round(nm * 0.93);
        nImg.data[idx + 2] = Math.round(nm * 0.86);
      } else {
        const base = brickPalette[hash & 7]!;
        const wear = (0.76 + 0.24 * h) * (1.0 - soot * 0.15 - crack * 0.45);
        aImg.data[idx] = Math.round(Math.max(26, Math.min(218, base[0] * wear + grain * 110)));
        aImg.data[idx + 1] = Math.round(Math.max(20, Math.min(176, base[1] * wear + grain * 80)));
        aImg.data[idx + 2] = Math.round(Math.max(16, Math.min(148, base[2] * wear + grain * 60)));

        const cellTone = (hash / 63 - 0.5) * 0.16;
        const nVal = Math.max(0.58, Math.min(0.98, (0.76 + 0.22 * h + cellTone) * (1.0 - soot * 0.11 - crack * 0.35)));
        nImg.data[idx] = Math.round(nVal * 255);
        nImg.data[idx + 1] = Math.round(nVal * 0.945 * 255);
        nImg.data[idx + 2] = Math.round(nVal * 0.895 * 255);
      }
      aImg.data[idx + 3] = 255;
      nImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(2, 2);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const neutralAlbedo = new CanvasTexture(nCanvas);
  neutralAlbedo.colorSpace = SRGBColorSpace;
  neutralAlbedo.wrapS = RepeatWrapping;
  neutralAlbedo.wrapT = RepeatWrapping;
  neutralAlbedo.repeat.set(1, 1);
  neutralAlbedo.anisotropy = anisotropy;
  neutralAlbedo.minFilter = LinearMipmapLinearFilter;
  neutralAlbedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 3.05, 0.72, 0.98, [2, 2], anisotropy);
  return { albedo, neutralAlbedo, normal, roughness };
}

/** Carved warm Mesopotamian limestone / travertine monumental ashlar masonry (Castle, monuments, plazas, bridges, aqueducts). */
function makeDressedStonePbr(anisotropy: number): {
  albedo: CanvasTexture;
  neutralAlbedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d")!;
  const nImg = nCtx.createImageData(size, size);

  // Monumental large dressed ashlar blocks (4 courses × 4 wide slabs — unmistakably carved limestone, NOT small bricks)
  const courseH = 128;
  const blockW = 128;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const xOff = (row % 2) * (blockW / 2);
    const vNorm = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const sx = (x + xOff) % size;
      const col = Math.floor(sx / blockW);
      const lx = sx % blockW;
      const uNorm = (x / size) * Math.PI * 2;

      const hash = ((row * 59 + col * 97) ^ (row * 31 - col * 19)) & 63;
      const blockTone = hash / 63;
      const edgeX = Math.min(lx, blockW - 1 - lx);
      const edgeY = Math.min(ly, courseH - 1 - ly);
      const edge = Math.min(edgeX, edgeY);

      // Crisp thin chiseled ashlar joint + gentle chamfered stone arris
      const isJoint = edge < 2.2;
      const bevel = isJoint ? 0.28 : edge < 6.0 ? 0.72 + ((edge - 2.2) / 3.8) * 0.28 : 1.0;

      // Subtle diagonal mason chisel tooling + warm travertine mineral veins & pores
      const chisel = Math.sin((lx + ly * 0.45) * 0.65 + hash) * 0.028;
      const vein = Math.sin(uNorm * 2 + Math.cos(vNorm * 3) * 1.1) * 0.055;
      const pore = (((Math.floor(x / 3) * 41 + Math.floor(y / 2) * 83) ^ (hash * 7)) & 63) === 0 ? -0.14 : 0.0;
      const fineGrit = ((((x * 23 + y * 61) ^ (x * y * 5)) & 31) / 31 - 0.5) * 0.06;

      const h = Math.max(0, Math.min(1, 0.78 * bevel + 0.12 + chisel + vein + pore + fineGrit));
      height[y * size + x] = h;

      const patina = 0.5 + 0.5 * Math.cos(uNorm * 2 - vNorm * 2 + Math.sin(uNorm * 3));
      const idx = (y * size + x) * 4;
      if (isJoint) {
        aImg.data[idx] = Math.round(138 + fineGrit * 90);
        aImg.data[idx + 1] = Math.round(126 + fineGrit * 80);
        aImg.data[idx + 2] = Math.round(105 + fineGrit * 65);

        const nJoint = Math.round(166 + fineGrit * 70);
        nImg.data[idx] = nJoint;
        nImg.data[idx + 1] = Math.round(nJoint * 0.97);
        nImg.data[idx + 2] = Math.round(nJoint * 0.92);
      } else {
        const shade = (0.86 + 0.14 * h + (blockTone - 0.5) * 0.09) * (1.0 - patina * 0.06);
        aImg.data[idx] = Math.round(Math.max(120, Math.min(248, 224 * shade)));
        aImg.data[idx + 1] = Math.round(Math.max(112, Math.min(240, 211 * shade)));
        aImg.data[idx + 2] = Math.round(Math.max(96, Math.min(220, 184 * shade)));

        const nShade = Math.max(0.76, Math.min(1.0, 0.88 + (h - 0.5) * 0.18 + (blockTone - 0.5) * 0.07 - patina * 0.04));
        nImg.data[idx] = Math.round(nShade * 255);
        nImg.data[idx + 1] = Math.round(nShade * 0.985 * 255);
        nImg.data[idx + 2] = Math.round(nShade * 0.955 * 255);
      }
      aImg.data[idx + 3] = 255;
      nImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(1, 1);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const neutralAlbedo = new CanvasTexture(nCanvas);
  neutralAlbedo.colorSpace = SRGBColorSpace;
  neutralAlbedo.wrapS = RepeatWrapping;
  neutralAlbedo.wrapT = RepeatWrapping;
  neutralAlbedo.repeat.set(1, 1);
  neutralAlbedo.anisotropy = anisotropy;
  neutralAlbedo.minFilter = LinearMipmapLinearFilter;
  neutralAlbedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.15, 0.68, 0.94, [1, 1], anisotropy);
  return { albedo, neutralAlbedo, normal, roughness };
}

/** Hand-troweled aged Mediterranean lime stucco plaster — smooth sweeping trowel arcs, warm patina, ZERO bricks! */
function makeTroweledPlasterPbr(anisotropy: number): {
  albedo: CanvasTexture;
  neutralAlbedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d")!;
  const nImg = nCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      // Sweeping hand-trowel plaster arcs + soft lime-wash clouds (100% seamless toroidal, zero rectangular seams)
      const sweepA = Math.sin(u * 2 + Math.sin(v * 2) * 1.45) * Math.cos(v * 2 - Math.cos(u * 3) * 0.9);
      const sweepB = Math.sin(u * 4 - v * 3 + Math.sin(u * 2 + v * 2) * 1.2) * 0.55;
      const trowelRidge = Math.pow(Math.abs(Math.sin(u * 3 + v * 2 + sweepA * 1.1)), 0.65) * 0.22;
      const limeTooth = ((((x * 29 + y * 67) ^ (x * y * 13)) & 63) / 63 - 0.5) * 0.11;
      const sandFleck = (((x * 53 + y * 97) & 127) === 11 ? -0.09 : 0.0);

      const h = Math.max(0, Math.min(1, 0.52 + sweepA * 0.18 + sweepB * 0.12 + trowelRidge * 0.28 + limeTooth + sandFleck));
      height[y * size + x] = h;

      const warmCloud = 0.5 + 0.5 * sweepA;
      const shade = 0.90 + (h - 0.5) * 0.16;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(Math.max(165, Math.min(250, (226 + warmCloud * 14) * shade)));
      aImg.data[idx + 1] = Math.round(Math.max(154, Math.min(242, (212 + warmCloud * 12) * shade)));
      aImg.data[idx + 2] = Math.round(Math.max(132, Math.min(220, (186 + warmCloud * 8) * shade)));
      aImg.data[idx + 3] = 255;

      const nShade = Math.max(0.84, Math.min(1.0, 0.92 + (h - 0.5) * 0.16));
      nImg.data[idx] = Math.round(nShade * 255);
      nImg.data[idx + 1] = Math.round(nShade * 0.988 * 255);
      nImg.data[idx + 2] = Math.round(nShade * 0.968 * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(2, 2);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const neutralAlbedo = new CanvasTexture(nCanvas);
  neutralAlbedo.colorSpace = SRGBColorSpace;
  neutralAlbedo.wrapS = RepeatWrapping;
  neutralAlbedo.wrapT = RepeatWrapping;
  neutralAlbedo.repeat.set(1, 1);
  neutralAlbedo.anisotropy = anisotropy;
  neutralAlbedo.minFilter = LinearMipmapLinearFilter;
  neutralAlbedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.45, 0.80, 0.96, [2, 2], anisotropy);
  return { albedo, neutralAlbedo, normal, roughness };
}

/** Authentic directional cedar plank wood-grain PBR (woodlots, wharves, pilings, carts, timber beams). */
function makeCedarTimberPbr(anisotropy: number): {
  albedo: CanvasTexture;
  neutralAlbedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d")!;
  const nImg = nCtx.createImageData(size, size);

  const plankH = 64; // 8 rich hand-hewn cedar planks per sheet
  for (let y = 0; y < size; y++) {
    const plankIdx = Math.floor(y / plankH);
    const ly = y % plankH;
    const uSeed = ((plankIdx * 43 + 17) & 31) / 31;
    const vNorm = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const uNorm = (x / size) * Math.PI * 2;
      const edgeY = Math.min(ly, plankH - 1 - ly);
      const isSeam = edgeY < 2;
      const seamBevel = isSeam ? 0.18 : edgeY < 5 ? 0.70 : 1.0;

      // Flowing directional wood-grain growth rings + fine longitudinal cedar fibers + subtle knot swirl
      const knotDx = ((x + plankIdx * 113) % size) - 256;
      const knotDy = (ly - plankH * 0.52) * 3.4;
      const knotDist = Math.hypot(knotDx * 0.42, knotDy);
      const knotWarp = Math.exp(-knotDist * 0.045) * 2.2;
      const ringPhase = (ly * 0.46 + Math.sin(uNorm * 2 + uSeed * 6.28) * 3.2 + Math.cos(uNorm * 4 + vNorm) * 1.1 + knotWarp);
      const ring = 0.5 + 0.5 * Math.sin(ringPhase * 2.1);
      const fiber = Math.sin(ly * 2.4 + Math.sin(uNorm * 5 + plankIdx) * 1.5) * 0.14;
      const micro = ((((x * 19 + y * 83) ^ (plankIdx * 37)) & 31) / 31 - 0.5) * 0.08;

      const h = Math.max(0, Math.min(1, seamBevel * (0.64 + 0.24 * ring + fiber * 0.45) + 0.08 + micro));
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      if (isSeam) {
        aImg.data[idx] = 44;
        aImg.data[idx + 1] = 26;
        aImg.data[idx + 2] = 14;

        nImg.data[idx] = 124;
        nImg.data[idx + 1] = 114;
        nImg.data[idx + 2] = 104;
      } else {
        const plankTone = 0.84 + uSeed * 0.28;
        const grainShade = (0.76 + 0.24 * ring + fiber * 0.22 - knotWarp * 0.06) * plankTone;
        aImg.data[idx] = Math.round(Math.max(46, Math.min(198, 122 * grainShade)));
        aImg.data[idx + 1] = Math.round(Math.max(28, Math.min(148, 80 * grainShade)));
        aImg.data[idx + 2] = Math.round(Math.max(16, Math.min(104, 46 * grainShade)));

        const nShade = Math.max(0.70, Math.min(1.0, (0.82 + 0.16 * ring + fiber * 0.16) * (0.94 + uSeed * 0.10)));
        nImg.data[idx] = Math.round(nShade * 255);
        nImg.data[idx + 1] = Math.round(nShade * 0.965 * 255);
        nImg.data[idx + 2] = Math.round(nShade * 0.92 * 255);
      }
      aImg.data[idx + 3] = 255;
      nImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(2, 2);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const neutralAlbedo = new CanvasTexture(nCanvas);
  neutralAlbedo.colorSpace = SRGBColorSpace;
  neutralAlbedo.wrapS = RepeatWrapping;
  neutralAlbedo.wrapT = RepeatWrapping;
  neutralAlbedo.repeat.set(1, 1);
  neutralAlbedo.anisotropy = anisotropy;
  neutralAlbedo.minFilter = LinearMipmapLinearFilter;
  neutralAlbedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.45, 0.68, 0.94, [2, 2], anisotropy);
  return { albedo, neutralAlbedo, normal, roughness };
}

function makeCaesarRoadTextures(
  kind: "highway" | "local" | "junction" | "courtyard",
  anisotropy: number,
): { albedo: CanvasTexture; normal: CanvasTexture; roughness: CanvasTexture } {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const repeat: [number, number] = [1, 1];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (kind === "highway" || kind === "local" || kind === "junction") {
        // Seamless isotropic warm hand-dressed Mesopotamian sandstone & travertine flagstones with weathered earth grout
        const rowH = 64;
        const row = Math.floor(y / rowH);
        const ly = y % rowH;
        const blockW = row % 2 === 0 ? 96 : 64;
        const xOff = ((row * 37) % size + size) % size;
        const sx = (x + xOff) % size;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const edgeWobble = (((x * 13 + y * 29) & 7) - 3) * 0.24;
        const edge = Math.min(lx, blockW - 1 - lx, ly, rowH - 1 - ly) + edgeWobble;
        const isGrout = edge < 2.2;
        const chamfer = isGrout ? 0.34 : edge < 5.5 ? 0.78 : 1.0;
        const cellHash = (((row * 53 + col * 97) ^ (row * 17 - col * 11)) & 31) - 15;
        const fineGrain = (((x * 19 + y * 41) ^ (x * y * 7)) & 15) - 7;
        const microPit = (((Math.floor(x / 3) * 31 + Math.floor(y / 3) * 67) & 31) === 0 ? -0.16 : 0);
        const uNorm = (x / size) * Math.PI * 2;
        const vNorm = (y / size) * Math.PI * 2;
        const footWear = Math.sin(uNorm * 2 + Math.cos(vNorm * 3) * 1.1) * 0.05;
        const h = Math.max(
          0,
          Math.min(1, 0.76 * chamfer + 0.14 + cellHash * 0.004 + fineGrain * 0.004 + microPit),
        );
        height[y * size + x] = h;
        if (isGrout) {
          aImg.data[idx] = Math.round(138 + fineGrain * 1.4);
          aImg.data[idx + 1] = Math.round(123 + fineGrain * 1.2);
          aImg.data[idx + 2] = Math.round(98 + fineGrain * 1.0);
        } else {
          const warmShift = cellHash * 1.45 + fineGrain * 0.85 + footWear * 90;
          const ochreHint = ((row * 19 + col * 37) & 7) === 2 ? 9 : 0;
          const shade = 0.80 + 0.20 * chamfer;
          aImg.data[idx] = Math.round(Math.max(88, Math.min(232, (201 + warmShift + ochreHint) * shade)));
          aImg.data[idx + 1] = Math.round(Math.max(80, Math.min(220, (183 + warmShift * 0.92 + ochreHint * 0.6) * shade)));
          aImg.data[idx + 2] = Math.round(Math.max(66, Math.min(198, (151 + warmShift * 0.76) * shade)));
        }
      } else {
        // courtyard: Sun-warmed hand-dressed travertine & honey-sandstone plaza flagstones with weathered sandy-umber grout
        const slab = 64;
        const row = Math.floor(y / slab);
        const xOff = (row % 2) * (slab / 2);
        const sx = (x + xOff) % size;
        const col = Math.floor(sx / slab);
        const lx = sx % slab;
        const ly = y % slab;
        const edgeWobble = (((x * 17 + y * 31) & 7) - 3) * 0.22;
        const edge = Math.min(lx, slab - 1 - lx, ly, slab - 1 - ly) + edgeWobble;
        const isGrout = edge < 2.2;
        const insetBand = edge >= 7.5 && edge < 9.5 ? 0.94 : 1.0;
        const groove = isGrout ? 0.42 : edge < 4.8 ? 0.84 : insetBand;
        const cellHash = (((row * 53 + col * 97) ^ (row * 23 - col * 13)) & 31) - 15;
        const speck = (((x * 23 + y * 43) ^ (x * y * 5)) & 15) - 7;
        const pore = (((Math.floor(x / 3) * 41 + Math.floor(y / 2) * 83) & 63) === 0 ? -0.14 : 0);
        const uNorm = (x / size) * Math.PI * 2;
        const vNorm = (y / size) * Math.PI * 2;
        const patina = 0.5 + 0.5 * Math.sin(uNorm * 2 - vNorm * 2 + Math.cos(uNorm * 3));
        height[y * size + x] = Math.max(0, Math.min(1, 0.76 * groove + 0.14 + cellHash * 0.003 + pore));
        if (isGrout) {
          aImg.data[idx] = Math.round(146 + speck * 1.4);
          aImg.data[idx + 1] = Math.round(130 + speck * 1.2);
          aImg.data[idx + 2] = Math.round(104 + speck * 1.0);
        } else {
          const tone = cellHash * 1.25 + speck * 0.75 - patina * 9;
          const warmStone = ((row * 31 + col * 17) & 7) < 2 ? 7 : 0;
          const shade = 0.84 + 0.16 * groove;
          aImg.data[idx] = Math.round(Math.max(110, Math.min(238, (216 + tone + warmStone) * shade)));
          aImg.data[idx + 1] = Math.round(Math.max(102, Math.min(226, (198 + tone * 0.92 + warmStone * 0.5) * shade)));
          aImg.data[idx + 2] = Math.round(Math.max(84, Math.min(200, (165 + tone * 0.76) * shade)));
        }
      }
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(repeat[0], repeat[1]);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(
    height,
    size,
    kind === "courtyard" ? 1.65 : 1.82,
    kind === "courtyard" ? 0.56 : 0.48,
    0.92,
    repeat,
    anisotropy,
  );
  return { albedo, normal, roughness };
}

/** Painterly living Mediterranean park turf: varied grass blades, warm dry-clover & earth flecks (ZERO flat plastic stripes!). */
function makeParkGrassTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const idx = (y * size + x) * 4;
      // Seamless organic meadow patches + directional sunlit grass-blade wisps + warm clover/earth micro-tufts
      const glade =
        0.5 +
        0.24 * Math.sin(u * 2 + Math.cos(v * 2) * 1.2) +
        0.18 * Math.cos(v * 3 - Math.sin(u * 3) * 0.9) +
        0.10 * Math.sin(u * 5 + v * 4);
      const bladeA = Math.sin(u * 38 + v * 16 + Math.sin(v * 12) * 1.6) * 0.14;
      const bladeB = Math.cos(u * 24 - v * 42 + Math.cos(u * 14) * 1.4) * 0.12;
      const tuft = (((x * 43 + y * 89) ^ (x * y * 13)) & 63) / 63;
      const dryClover = Math.max(0, Math.min(1, (glade - 0.54) * 2.4));
      const earthShow = tuft < 0.11 ? (0.11 - tuft) / 0.11 : 0.0;
      const flowerSpeck = (((x * 61 + y * 107) ^ (x * 19 - y * 23)) & 255) === 13 ? 1.0 : 0.0;

      const h = Math.max(0, Math.min(1, 0.46 + glade * 0.22 + (bladeA + bladeB) * 0.72 + (tuft - 0.5) * 0.24));
      height[y * size + x] = h;

      // Desaturated sunlit Mesopotamian olive-meadow park turf (harmonizes with warm sandstone & brass avenues!)
      let r = 104 + glade * 34 + (tuft - 0.5) * 24 + dryClover * 30 + bladeA * 20;
      let g = 109 + glade * 26 + (tuft - 0.5) * 19 + dryClover * 14 + bladeB * 15;
      let b = 62 + glade * 14 + (tuft - 0.5) * 12 - dryClover * 5;
      if (earthShow > 0) {
        r = r * (1 - earthShow * 0.48) + 144 * (earthShow * 0.48);
        g = g * (1 - earthShow * 0.50) + 118 * (earthShow * 0.50);
        b = b * (1 - earthShow * 0.44) + 82 * (earthShow * 0.44);
      }
      if (flowerSpeck > 0) {
        r = Math.min(242, r + 58);
        g = Math.min(232, g + 46);
        b = Math.min(176, b + 18);
      }
      aImg.data[idx] = Math.round(Math.max(42, Math.min(235, r)));
      aImg.data[idx + 1] = Math.round(Math.max(58, Math.min(230, g)));
      aImg.data[idx + 2] = Math.round(Math.max(30, Math.min(180, b)));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.95, 0.86, 0.98, [1, 1], anisotropy);
  return { albedo, normal, roughness };
}

function makeRiverBankTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const vAngle = (y / size) * Math.PI * 2;
    const edgeWobble =
      Math.sin(vAngle * 2) * 0.028 +
      Math.cos(vAngle * 5 + 1.1) * 0.015 +
      Math.sin(vAngle * 9 - 0.7) * 0.008;

    for (let x = 0; x < size; x++) {
      // On riverGeos.banks: u=0 and u=1 are outer meadow edges, u=0.5 is center under the river
      const distFromOuter = Math.min(x / size, 1.0 - x / size) + edgeWobble;
      const idx = (y * size + x) * 4;
      const hash = (((x * 37 + y * 91) ^ (x * y * 17)) & 63) / 63;
      const pebbleSeed = (((Math.floor(x / 6) * 53 + Math.floor(y / 6) * 97) * 19) & 31) / 31;

      if (distFromOuter < 0.145) {
        // Outer mossy riverbank grass blending cleanly into valley meadow (#6a8847 .. #7d9d54)
        const grassFade = Math.max(0, Math.min(1, (0.145 - distFromOuter) / 0.045));
        const h = 0.55 + (hash - 0.5) * 0.25;
        height[y * size + x] = h;
        const r = Math.round((102 + h * 28) * grassFade + 186 * (1 - grassFade));
        const g = Math.round((134 + h * 28) * grassFade + 162 * (1 - grassFade));
        const b = Math.round((68 + h * 18) * grassFade + 118 * (1 - grassFade));
        aImg.data[idx] = r;
        aImg.data[idx + 1] = g;
        aImg.data[idx + 2] = b;
      } else if (distFromOuter < 0.245) {
        // Pebbled sandy-earth shore (#bfa67c with warm river pebbles)
        const isPebble = pebbleSeed > 0.76 ? 1.0 : 0.0;
        const pebbleTone = 0.78 + hash * 0.34;
        const h = 0.42 + isPebble * 0.38 + (hash - 0.5) * 0.14;
        height[y * size + x] = h;
        aImg.data[idx] = Math.round((188 + (hash - 0.5) * 26) * (isPebble ? pebbleTone * 0.88 : 1));
        aImg.data[idx + 1] = Math.round((164 + (hash - 0.5) * 22) * (isPebble ? pebbleTone * 0.88 : 1));
        aImg.data[idx + 2] = Math.round((122 + (hash - 0.5) * 18) * (isPebble ? pebbleTone * 0.90 : 1));
      } else {
        // Damp darker wet-sand band right beside & under the waterline (#7d694b)
        const wetT = Math.max(0, Math.min(1, (distFromOuter - 0.245) / 0.055));
        const h = 0.22 + (hash - 0.5) * 0.12;
        height[y * size + x] = h;
        aImg.data[idx] = Math.round(182 - 58 * wetT + (hash - 0.5) * 16);
        aImg.data[idx + 1] = Math.round(158 - 52 * wetT + (hash - 0.5) * 14);
        aImg.data[idx + 2] = Math.round(118 - 42 * wetT + (hash - 0.5) * 12);
      }
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = ClampToEdgeWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.5, 0.78, 0.96, [1, 1], anisotropy);
  normal.wrapS = ClampToEdgeWrapping;
  roughness.wrapS = ClampToEdgeWrapping;
  return { albedo, normal, roughness };
}

function makeQuayWallTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  // Warm sun-baked Mediterranean honey-travertine dressed ashlar blocks (waterline dampness & moss live in world-space shader!)
  const courseH = 64;
  const blockW = 128;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const xOff = (row % 2) * (blockW / 2);

    for (let x = 0; x < size; x++) {
      const sx = (x + xOff) % size;
      const col = Math.floor(sx / blockW);
      const lx = sx % blockW;
      const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly);
      const isMortar = edge < 2.6;
      const bevel = isMortar ? 0.0 : edge < 7.0 ? (edge - 2.6) / 4.4 : 1.0;

      // Deterministic per-block warm limestone/ochre/ivory stone-to-stone variation
      const blockSeed = (((row * 47 + col * 97 + (row ^ col) * 19) & 63) / 63) - 0.5;
      const blockWarm = (((row * 29 + col * 53) & 31) / 31) - 0.5;
      // Subtle horizontal travertine sedimentary bedding + fine chisel micro-pitting
      const strata = Math.sin((y + blockSeed * 18) * 0.24 + Math.sin(x * 0.05) * 1.4) * 3.8;
      const pitSeed = ((x * 37 + y * 73) ^ (x * 13 - y * 29)) & 255;
      const pit = pitSeed < 10 ? -0.10 : 0.0;
      const grain = ((((x * 23 + y * 59) ^ (row * 17)) & 31) - 15) * 0.36;

      const h = isMortar
        ? Math.max(0.05, 0.22 + grain * 0.01)
        : Math.max(0, Math.min(1, 0.56 + 0.34 * bevel + blockSeed * 0.06 + strata * 0.008 + pit + grain * 0.006));
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      if (isMortar) {
        // Warm sandy-buff lime mortar joints
        aImg.data[idx] = Math.round(Math.max(0, Math.min(255, 174 + grain * 1.4)));
        aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, 154 + grain * 1.3)));
        aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, 122 + grain * 1.1)));
      } else {
        const shade = 0.88 + 0.12 * bevel + pit * 0.35;
        const r = (228 + blockSeed * 22 + blockWarm * 10 + strata + grain) * shade;
        const g = (206 + blockSeed * 19 + blockWarm * 4 + strata * 0.88 + grain * 0.92) * shade;
        const b = (168 + blockSeed * 15 - blockWarm * 6 + strata * 0.72 + grain * 0.80) * shade;
        aImg.data[idx] = Math.round(Math.max(0, Math.min(255, r)));
        aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
        aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      }
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.05, 0.70, 0.92, [1, 1], anisotropy);
  normal.wrapT = RepeatWrapping;
  roughness.wrapT = RepeatWrapping;
  return { albedo, normal, roughness };
}

/** Fast tileable 2D lattice hash in [0, 1] with exact integer period `p` (zero trig). */
function periodicHash2D(ix: number, iy: number, p: number, seed: number): number {
  const x = ((ix % p) + p) % p;
  const y = ((iy % p) + p) % p;
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Seamless tileable bilinear value noise over unit UV `[0, 1)^2` with integer frequency `period`. */
function periodicValueNoise2D(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = periodicHash2D(ix, iy, period, seed);
  const n10 = periodicHash2D(ix + 1, iy, period, seed);
  const n01 = periodicHash2D(ix, iy + 1, period, seed);
  const n11 = periodicHash2D(ix + 1, iy + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/** Seamless 4-octave value-noise fbm in `[0, 1]` (ZERO sinusoid terms). */
function periodicFbm4(u: number, v: number, basePeriod: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let oct = 0; oct < 4; oct++) {
    sum += amp * periodicValueNoise2D(u, v, period, seed + oct * 31);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

/** Seamless tileable Voronoi edge crack metric (`F2 - F1`) over integer cell grid `cells`. */
function periodicVoronoiEdge2D(u: number, v: number, cells: number, seed: number): number {
  const gx = u * cells;
  const gy = v * cells;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);
  let f1 = 99;
  let f2 = 99;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      const jx = periodicHash2D(nx, ny, cells, seed) * 0.78 + 0.11;
      const jy = periodicHash2D(nx, ny, cells, seed + 17) * 0.78 + 0.11;
      const px = nx + jx - gx;
      const py = ny + jy - gy;
      const dist = Math.sqrt(px * px + py * py);
      if (dist < f1) {
        f2 = f1;
        f1 = dist;
      } else if (dist < f2) {
        f2 = dist;
      }
    }
  }
  return Math.max(0, f2 - f1);
}

function makeStrataMicroTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v01 = y / size;
    for (let x = 0; x < size; x++) {
      const u01 = x / size;
      // P0-5: 4-octave seamless value-noise fbm (ZERO sinusoid terms — kills corrugated ribbing).
      const macroFbm = periodicFbm4(u01, v01, 4, 101) - 0.5;
      const microTuft = periodicFbm4(u01, v01, 16, 211) - 0.5;
      const grain = ((((x * 31 + y * 83) ^ (x * y * 11)) & 63) / 63 - 0.5) * 0.16;
      const speckSeed = ((x * 53 + y * 97) ^ (x * 13 - y * 29)) & 255;
      const isWarmSpeck = speckSeed === 7 || speckSeed === 113 || speckSeed === 191;
      const isEarthSpeck = speckSeed === 41 || speckSeed === 197 || speckSeed === 83;
      const h = Math.max(0, Math.min(1, 0.52 + macroFbm * 0.48 + microTuft * 0.24 + grain));
      height[y * size + x] = h;

      // Rich painterly Mediterranean grass-blade & dry-clover warm-earth variation (ZERO flat olive plastic!)
      const warmGlade = Math.max(0, Math.min(1, 0.5 + macroFbm * 1.4));
      const baseMul = 0.80 + 0.20 * h;
      let r = baseMul * (234 + warmGlade * 22 + microTuft * 24);
      let g = baseMul * (234 + warmGlade * 10 + microTuft * 18);
      let b = baseMul * (198 + (1 - warmGlade) * 14 - microTuft * 10);
      if (isWarmSpeck) {
        r = Math.min(254, r + 24);
        g = Math.min(248, g + 18);
        b = Math.max(145, b - 18);
      } else if (isEarthSpeck) {
        r = Math.max(148, r - 10);
        g = Math.max(138, g - 20);
        b = Math.max(112, b - 28);
      }
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(Math.max(0, Math.min(255, r)));
      aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.repeat.set(1, 1);
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.15, 0.86, 0.98, [1, 1], anisotropy);
  roughness.dispose();
  return { albedo, normal };
}

/** Lush botanical leaf-cluster PBR (olive, cypress, laurel, sunlit sage tips; matte roughness 0.78–0.92; ZERO bricks!). */
function makeFoliageClusterTextures(anisotropy: number): {
  albedo: CanvasTexture;
  neutralAlbedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;

  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d")!;

  // Rich olive/cypress shaded canopy base
  aCtx.fillStyle = "#2b4b24";
  aCtx.fillRect(0, 0, size, size);

  // Seamless toroidal layered botanical pointed-leaf clusters (olive, cypress, mid-emerald, sunlit sage)
  const palette = ["#24421f", "#335929", "#426d33", "#52813d", "#6a9849", "#84b05a", "#9ec46e"];
  for (let i = 0; i < 940; i++) {
    const cx = (i * 197 + ((i * i) % 89) * 11) % size;
    const cy = (i * 271 + ((i * 37) % 97) * 7) % size;
    const rx = 8 + (i % 13);
    const ry = 3.8 + ((i * 3) % 6);
    const rot = ((i * 59) % 314) / 100;
    const toneIdx =
      i < 210 ? 0 : i < 410 ? 1 : i < 590 ? 2 : i < 730 ? 3 : i < 835 ? 4 : i < 905 ? 5 : 6;
    const col = palette[toneIdx]!;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (cx + ox < -28 || cx + ox > size + 28 || cy + oy < -28 || cy + oy > size + 28) continue;
        aCtx.save();
        aCtx.translate(cx + ox, cy + oy);
        aCtx.rotate(rot);
        aCtx.fillStyle = col;
        // Pointed botanical olive/laurel leaf silhouette
        aCtx.beginPath();
        aCtx.moveTo(-rx, 0);
        aCtx.quadraticCurveTo(0, -ry * 1.45, rx, 0);
        aCtx.quadraticCurveTo(0, ry * 1.45, -rx, 0);
        aCtx.fill();
        // Subtle sunlit central leaf midrib vein on upper canopy leaves
        if (toneIdx >= 3) {
          aCtx.strokeStyle = "rgba(210, 232, 165, 0.22)";
          aCtx.lineWidth = 1;
          aCtx.beginPath();
          aCtx.moveTo(-rx * 0.72, 0);
          aCtx.lineTo(rx * 0.72, 0);
          aCtx.stroke();
        }
        aCtx.restore();
      }
    }
  }

  const aImg = aCtx.getImageData(0, 0, size, size);
  const nImg = nCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const lum = (aImg.data[idx]! * 0.3 + aImg.data[idx + 1]! * 0.58 + aImg.data[idx + 2]! * 0.12) / 255;
    const micro = ((((i * 37) ^ (i >> 3)) & 31) / 31 - 0.5) * 0.16;
    const h = Math.max(0, Math.min(1, lum * 1.15 + 0.06 + micro));
    height[i] = h;

    // Neutral high-value leaf shading multiplier (0.72..1.00) so vertex-colored trees keep brown trunks & rich green canopies!
    const nShade = Math.max(0.72, Math.min(1.0, 0.74 + h * 0.26));
    nImg.data[idx] = Math.round(nShade * 0.975 * 255);
    nImg.data[idx + 1] = Math.round(nShade * 255);
    nImg.data[idx + 2] = Math.round(nShade * 0.96 * 255);
    nImg.data[idx + 3] = 255;
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const neutralAlbedo = new CanvasTexture(nCanvas);
  neutralAlbedo.colorSpace = SRGBColorSpace;
  neutralAlbedo.wrapS = RepeatWrapping;
  neutralAlbedo.wrapT = RepeatWrapping;
  neutralAlbedo.anisotropy = anisotropy;
  neutralAlbedo.minFilter = LinearMipmapLinearFilter;
  neutralAlbedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.55, 0.78, 0.92, [1, 1], anisotropy);
  return { albedo, neutralAlbedo, normal, roughness };
}

function makeRockStrataTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
  roughness: CanvasTexture;
} {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v01 = y / size;
    for (let x = 0; x < size; x++) {
      const u01 = x / size;
      // P0-5: Voronoi-crack + 4-octave periodic fbm (ZERO horizontal banding sinusoids).
      const warpU = (periodicValueNoise2D(u01, v01, 4, 307) - 0.5) * 0.06;
      const warpV = (periodicValueNoise2D(u01, v01, 4, 353) - 0.5) * 0.06;
      const edgeDist = periodicVoronoiEdge2D(u01 + warpU, v01 + warpV, 6, 409);
      const crack = edgeDist < 0.085 ? (0.085 - edgeDist) / 0.085 : 0;
      const fbm = periodicFbm4(u01, v01, 5, 503);
      const grit = ((((x * 29 + y * 73) ^ (x * y * 17)) & 63) / 63 - 0.5) * 0.14;
      const h = Math.max(0, Math.min(1, 0.52 + (fbm - 0.5) * 0.58 - crack * 0.38 + grit));
      height[y * size + x] = h;

      // Warm coastal limestone tones (#B9AE98 family) with natural Voronoi crevice shading
      const warmPatch = Math.max(0, Math.min(1, fbm));
      const shade = (0.76 + 0.24 * h) * (1 - crack * 0.28);
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(Math.max(72, Math.min(238, (164 + warmPatch * 32) * shade)));
      aImg.data[idx + 1] = Math.round(Math.max(68, Math.min(232, (156 + warmPatch * 28) * shade)));
      aImg.data[idx + 2] = Math.round(Math.max(60, Math.min(216, (138 + warmPatch * 22) * shade)));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.35, 0.78, 0.96, [1, 1], anisotropy);
  return { albedo, normal, roughness };
}

function makeTiledTexture(
  drawFn: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeat: [number, number],
  anisotropy = 1,
): CanvasTexture {
  const size = _proceduralTexSize;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  drawFn(ctx, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeNormalFromPaint(
  heightFn: (x: number, y: number, size: number) => number,
  strength: number,
  repeat: [number, number],
  anisotropy = 1,
): CanvasTexture {
  const size = _proceduralTexSize;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      height[y * size + x] = heightFn(x, y, size);
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const gx = height[y * size + xp]! - height[y * size + xm]!;
      const gy = height[yp * size + x]! - height[ym * size + x]!;
      const nx = -gx * strength;
      const ny = gy * strength;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = NoColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeWaterRippleNormalTexture(anisotropy = 1): CanvasTexture {
  return makeNormalFromPaint(
    (x, y, size) => {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      return (
        0.5 +
        0.2 * Math.sin(u * 4 + v * 2) +
        0.15 * Math.cos(u * 6 - v * 5) +
        0.1 * Math.sin(u * 9 + v * 7)
      );
    },
    1.1,
    [10, 10],
    anisotropy,
  );
}

function buildDaylightPmremEnv(renderer: WebGLRenderer): { texture: Texture; bakeMs: number } {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const pmrem = new PMREMGenerator(renderer);
  // Cold Dawn #4 PMREM Audit: `fromScene` uses cubemap generation, NOT equirectangular shader;
  // skipping the unused `compileEquirectangularShader()` eliminates a synchronous WebGL program compile at boot,
  // and an analytic 12×8 sphere produces identical per-fragment sky gradients with 4× fewer vertices.
  const envScene = new Scene();
  const skyGeo = new SphereGeometry(40, 12, 8);
  const skyMat = new ShaderMaterial({
    side: BackSide,
    uniforms: {},
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      void main() {
        float h = clamp(vPos.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 nadir = vec3(0.42, 0.48, 0.34);
        vec3 horizon = vec3(0.84, 0.90, 0.95);
        vec3 zenith = vec3(0.24, 0.48, 0.78);
        vec3 col = h < 0.5
          ? mix(nadir, horizon, smoothstep(0.0, 0.5, h))
          : mix(horizon, zenith, smoothstep(0.5, 0.92, h));
        vec3 sunDir = normalize(vec3(0.58, 0.68, 0.45));
        float sunSpec = pow(max(dot(normalize(vPos), sunDir), 0.0), 28.0);
        col += vec3(0.65, 0.58, 0.45) * sunSpec;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const envMesh = new Mesh(skyGeo, skyMat);
  envScene.add(envMesh);

  const target = pmrem.fromScene(envScene, 0.03);
  skyGeo.dispose();
  skyMat.dispose();
  pmrem.dispose();
  const bakeMs = typeof performance !== "undefined" ? Math.round((performance.now() - t0) * 100) / 100 : 0;
  return { texture: target.texture, bakeMs };
}

function activeCoastalWater() {
  const plan = getActiveWorldPlan();
  return plan.kind === "coastal" ? plan : null;
}

export interface CoastalWater {
  R: number;
  seafrontZ: number;
  eastCoastX: number;
  /** World XZ, one point at each breakwater tip. */
  moleTips?: readonly [readonly [number, number], readonly [number, number]];
}

/**
 * Exact shared 3D river surface swell height & analytic gradient (`dy/dx`, `dy/dz`),
 * mirrored identically in `riverWaterMat`'s vertex shader so floating & sailing riverboats
 * physically ride, pitch, and roll on the live 3D waves with zero clipping or air gaps!
 */
export function sampleRiverWave(
  x: number,
  z: number,
  time: number,
  edgeFactor = 1.0,
  coast: CoastalWater | null = activeCoastalWater(),
): { y: number; dx: number; dz: number } {
  const ampScale = 0.24 + 0.76 * Math.max(0, Math.min(1, edgeFactor));
  const p1 = (x * 0.24 + z * 0.97) * 0.21 - time * 1.55;
  const p2 = (x * -0.68 + z * 0.73) * 0.34 - time * 1.95;
  const p3 = (x * 0.79 + z * 0.61) * 0.51 - time * 2.35;

  const a1 = 0.068 * ampScale;
  const a2 = 0.036 * ampScale;
  const a3 = 0.018 * ampScale;
  const offshore = coast ? glslSmoothstep(0.26, 0.46, Math.max(x - coast.eastCoastX, z - coast.seafrontZ) / coast.R) : 0;
  const phase = (0.32 * x + 0.95 * z) * 0.09 - 0.72 * time;
  const swell = 0.16 * offshore;
  const y = a1 * Math.sin(p1) + a2 * Math.sin(p2) + a3 * Math.sin(p3) + swell * Math.sin(phase);
  const c1 = a1 * 0.21 * Math.cos(p1);
  const c2 = a2 * 0.34 * Math.cos(p2);
  const c3 = a3 * 0.51 * Math.cos(p3);
  const slope = 0.09 * swell * Math.cos(phase);
  const dx = c1 * 0.24 + c2 * -0.68 + c3 * 0.79 + slope * 0.32;
  const dz = c1 * 0.97 + c2 * 0.73 + c3 * 0.61 + slope * 0.95;
  return { y, dx, dz };
}

/** Signed XZ displacement added to a receiver position, in world units. */
export function computeCloudShadowOffset(sunDir: { x: number; y: number; z: number }, baseHeight = 900) {
  const scale = -baseHeight / Math.max(0.12, sunDir.y);
  return { x: sunDir.x * scale, z: sunDir.z * scale };
}

function createCloudField() {
  // Alpha encodes height. Decode without premultiplication or colour conversion.
  const texture = new Texture();
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.flipY = false;
  const ready = new ImageBitmapLoader()
    .setOptions({ premultiplyAlpha: "none", colorSpaceConversion: "none" })
    .loadAsync(CLOUD_FIELD_URL)
    .then(image => {
      texture.image = image;
      texture.needsUpdate = true;
      return true;
    }).catch(error => {
      console.warn("Could not load cloud-field.png", error);
      return false;
    });
  const initial = atmospherePalette();
  const uniforms = {
    uCloudField: { value: texture },
    uCloudTime: { value: 0 },
    uCloudScale: { value: 1 / 4096 },
    uCloudWind: { value: new Vector2(6.4, 2.4) },
    uCloudBase: { value: 900 },
    uCloudSharp: { value: 1.35 },
    uCloudCoverage: { value: initial.cloudCoverage },
    uCloudEnabled: { value: 1 },
    uCirrus: { value: initial.cirrus },
    uCloudSteps: { value: 3 },
    uSunDir: { value: new Vector3(...initial.sunOffset).normalize() },
  };
  return { uniforms, ready, users: 0, updateWater: (_progress: number) => {} };
}

type SkyPhotoName = keyof typeof SKY_PHOTO_URLS;

/** The decoded sky photos, shared by every renderer of the page, so a second city never downloads them again. */
const skyPhotoBitmaps = new Map<SkyPhotoName, Promise<ImageBitmap | null>>();

function skyPhotoBitmap(name: SkyPhotoName): Promise<ImageBitmap | null> {
  let pending = skyPhotoBitmaps.get(name);
  if (!pending) {
    pending = (async () => {
      if (typeof createImageBitmap !== "function") return null;
      for (const url of SKY_PHOTO_URLS[name]) {
        try {
          // Rows from the top, so the shader reads the photo with flipY off.
          return await new ImageBitmapLoader().setOptions({ premultiplyAlpha: "none", imageOrientation: "from-image" }).loadAsync(url);
        } catch {
          // A browser without AVIF goes on to the WebP.
        }
      }
      return null;
    })();
    skyPhotoBitmaps.set(name, pending);
    // A failed photo may be asked for again by the next city.
    void pending.then((bitmap) => {
      if (!bitmap) skyPhotoBitmaps.delete(name);
    });
  }
  return pending;
}

function createSkyPhotoTexture(): Texture {
  const texture = new Texture();
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

/**
 * The photographic sky dome: the golden-hour and nightfall photos of the page sky, wrapped around the hemisphere.
 *
 * One photo width spans 90 degrees of azimuth and is mirrored on each side, so 360 degrees close seamlessly (two mirrored
 * pairs). The sun column of the photo turns with the sun of the look. Elevation is eased so the horizon keeps the scale of
 * the photo and the zenith fades into the blurred top of the photo, without a pinch. The two sides of each mirror read
 * the photo at different heights, so no cloud faces its own twin. Clouds drift as two half-cycle copies
 * that cross-fade, stopping at the horizon. `uSkyPhotoTint` keeps the clouds of the photo in the colors of the look.
 */
export const SKY_PHOTO_GLSL = `
      uniform sampler2D uSkyDay, uSkyNight;
      uniform vec2 uSkyPhotoReady;
      uniform float uSkyPhoto, uSkyPhotoNight, uSkyPhotoTint, uSkyStars;

      const float SKY_PHOTO_HORIZON = 0.864;
      const float SKY_PHOTO_SUN = 0.575;
      const float SKY_PHOTO_SPAN = 1.5707963;

      float skyLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

      // u across the photo (mirrored), v from its top, and how high the ray stands (0 horizon, 1 zenith).
      vec3 skyPhotoUv(vec3 dir) {
        float sunAz = atan(uSunDir.x + 1e-6, -uSunDir.z);
        // The nudge keeps atan defined straight overhead, where the zenith fade takes over anyway.
        float turn = atan(dir.x + 1e-6, -dir.z) - sunAz;
        float u = SKY_PHOTO_SUN + turn / SKY_PHOTO_SPAN;
        float el = clamp(asin(clamp(dir.y, 0.0, 1.0)) / 1.57079633, 0.0, 1.0);
        float t = 1.0 - pow(max(1.0 - el, 1e-5), 1.6);
        // Odd around every mirror line, and whole over a full turn.
        t = clamp(t * (1.0 + 0.34 * sin(2.0 * (turn - (1.0 - SKY_PHOTO_SUN) * SKY_PHOTO_SPAN))), 0.0, 1.0);
        return vec3(u, SKY_PHOTO_HORIZON * (1.0 - t), el);
      }

      vec2 skyPhotoFold(float u, float v) { return vec2(1.0 - abs(1.0 - mod(u, 2.0)), v); }

      vec3 skyPhotoSample(sampler2D photo, vec3 p, float a, float drift) {
        vec2 A = skyPhotoFold(p.x - drift * (a - 0.5), p.y);
        vec2 B = skyPhotoFold(p.x - drift * (fract(a + 0.5) - 0.5), p.y);
        return mix(texture2D(photo, A).rgb, texture2D(photo, B).rgb, abs(1.0 - 2.0 * a));
      }

      // The photographic sky toward dir, given the procedural gradient of the look for its tint.
      vec3 skyPhoto(vec3 dir, vec3 grad, out float presence) {
        float night = uSkyPhotoNight * uSkyPhotoReady.y;
        presence = mix(uSkyPhotoReady.x, 1.0, night);
        if (presence < 0.001) return grad;
        vec3 p = skyPhotoUv(dir);
        float drift = 0.035 * smoothstep(0.05, 0.6, 1.0 - p.y / SKY_PHOTO_HORIZON);
        float a = fract(uTime / 48.0);
        vec2 at = skyPhotoFold(p.x, p.y);
        vec3 photo = vec3(0.0);
        vec3 ref = vec3(0.0);
        vec3 top = vec3(0.0);
        if (night < 0.999) {
          photo = skyPhotoSample(uSkyDay, p, a, drift);
          ref = texture2D(uSkyDay, at, 5.0).rgb;
          top = texture2D(uSkyDay, vec2(0.5, 0.03), 8.0).rgb;
        }
        if (night > 0.001) {
          photo = mix(photo, skyPhotoSample(uSkyNight, p, a, drift), night);
          ref = mix(ref, texture2D(uSkyNight, at, 5.0).rgb, night);
          top = mix(top, texture2D(uSkyNight, vec2(0.5, 0.03), 8.0).rgb, night);
        }
        // The zenith fades into the blurred top of the photo, so the azimuth never pinches into a star of streaks.
        float zenith = smoothstep(0.7, 0.97, p.z);
        photo = mix(photo, top, zenith);
        ref = mix(ref, top, zenith);
        // The look keeps its colors and takes the light and shade of the clouds.
        float shade = clamp(skyLuma(photo) / max(skyLuma(ref), 0.004), 0.25, 3.0);
        return mix(photo, grad * shade, uSkyPhotoTint);
      }

      // Crisp twinkling stars in the clear dark sky, one chance per cell of a grid on the sphere.
      float skyHash(vec3 c) { return fract(sin(dot(c, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      // pixel: the width of a pixel in cells, measured by the caller outside any branch.
      vec3 skyStarLight(vec3 dir, vec3 sky, float pixel) {
        vec3 cell = floor(dir * 90.0);
        float h = skyHash(cell);
        if (h < 0.955) return vec3(0.0);
        vec3 jitter = vec3(skyHash(cell + 17.0), skyHash(cell + 43.0), skyHash(cell + 71.0)) * 0.4 + 0.3;
        float d = length(dir - normalize((cell + jitter) / 90.0)) * 90.0;
        float size = max(0.085, 1.2 * pixel) * (1.0 + 1.4 * step(0.992, h));
        float point = 1.0 - smoothstep(0.0, size, d);
        float twinkle = 0.62 + 0.38 * sin(uTime * (0.7 + 2.4 * skyHash(cell + 5.0)) + h * 91.0);
        float clear = 1.0 - smoothstep(0.012, 0.05, skyLuma(sky));
        float magnitude = 0.35 + 0.65 * skyHash(cell + 29.0) + 1.2 * step(0.992, h);
        return vec3(0.84, 0.89, 1.0) * point * twinkle * clear * magnitude * smoothstep(0.06, 0.32, dir.y);
      }
`;

// One texture and clock per renderer, shared even when materials boot before lighting.
const fields = new WeakMap<WebGLRenderer, ReturnType<typeof createCloudField>>();
function acquireField(renderer: WebGLRenderer) {
  const field = fields.get(renderer) ?? createCloudField();
  fields.set(renderer, field);
  field.users++;
  return field;
}

function releaseField(renderer: WebGLRenderer) {
  const field = fields.get(renderer);
  if (!field || --field.users > 0) return;
  fields.delete(renderer);
  const texture = field.uniforms.uCloudField.value;
  texture.dispose();
  void field.ready.then(() => (texture.image as ImageBitmap | null)?.close());
}

const CLOUD_FIELD_GLSL = `
  uniform sampler2D uCloudField;
  uniform vec3 uSunDir;
  uniform vec2 uCloudWind;
  uniform float uCloudTime, uCloudScale, uCloudBase, uCloudSharp, uCloudCoverage, uCloudEnabled;
  vec4 cloudSample(vec2 xz) {
    return texture2D(uCloudField, (xz + uCloudWind * uCloudTime) * uCloudScale);
  }
  float cloudCoverAt(vec4 cell) {
    float edge = (cell.r - (1.0 - uCloudCoverage)) / max(0.001, uCloudCoverage);
    return clamp((edge - 0.26 * (cell.g - 0.4)) * uCloudSharp, 0.0, 1.0)
         * smoothstep(0.0, 0.04, uCloudCoverage) * uCloudEnabled;
  }
`;

const CLOUD_SHADE_GLSL = CLOUD_FIELD_GLSL + `
  uniform float uCloudStrength;
  float eriduCloudShade(vec3 viewPos) {
    if (uCloudStrength <= 0.001 || uCloudEnabled < 0.5) return 1.0;
    vec3 worldPos = (vec4(viewPos, 0.0) * viewMatrix).xyz + cameraPosition;
    vec2 shadowXZ = worldPos.xz - (uSunDir.xz / max(0.12, uSunDir.y)) * uCloudBase;
    return 1.0 - smoothstep(0.0, 0.65, cloudCoverAt(cloudSample(shadowXZ))) * uCloudStrength;
  }
  // Uniform CDF of the sine-based room field. Keep the same threshold at both LODs.
  float eriduRoomLight(float room, float fraction) {
    float threshold = 0.5 + 0.5 * cos(3.14159265 * fraction);
    return smoothstep(threshold - 0.015, threshold + 0.015, room) * smoothstep(0.0, 0.05, fraction);
  }
`;

export function createObservatoryMaterials(
  renderer: WebGLRenderer,
  onAtlasesLoaded?: () => void,
): ObservatoryMaterials {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const { texture: envMap, bakeMs: pmremBakeMs } = buildDaylightPmremEnv(renderer);

  const flatNormalTex = makeSolidTexture([128, 128, 255, 255], false);
  const whiteLinearTex = makeSolidTexture([255, 255, 255, 255], false);
  const paperWhiteTex = makePaperWhiteTexture();
  const waterRippleNormal = makeWaterRippleNormalTexture(maxAniso);
  const meadow = makeMeadowTextures(maxAniso);
  const roofShingle = makeMediterraneanRoofTextures(maxAniso);
  const archMicro = makeArchitecturalMicroTextures(maxAniso);
  const weatheredBrickPbr = makeWeatheredBrickPbr(maxAniso);
  const dressedStonePbr = makeDressedStonePbr(maxAniso);
  const troweledPlasterPbr = makeTroweledPlasterPbr(maxAniso);
  const cedarTimberPbr = makeCedarTimberPbr(maxAniso);
  const roadSeamlessPbr = makeCaesarRoadTextures("junction", maxAniso);
  const courtyardPbr = makeCaesarRoadTextures("courtyard", maxAniso);
  const parkGrassPbr = makeParkGrassTextures(maxAniso);
  const riverBankPbr = makeRiverBankTextures(maxAniso);
  const quayWallPbr = makeQuayWallTextures(maxAniso);
  const strataMicro = makeStrataMicroTextures(maxAniso);
  const foliagePbr = makeFoliageClusterTextures(maxAniso);
  const rockStrataPbr = makeRockStrataTextures(maxAniso);

  // Hand-troweled aged Mediterranean lime stucco (ZERO bricks!)
  const plasterTex = troweledPlasterPbr.albedo;

  const roofTileTex = roofShingle.albedo;
  const roofTileNormal = roofShingle.normal;

  // Authentic directional cedar plank wood-grain
  const timberTex = cedarTimberPbr.albedo;

  const brickStoneTex = weatheredBrickPbr.albedo;

  const wheatTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#cfa142";
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) {
      ctx.fillStyle = "#dfba5c";
      ctx.fillRect(x, 0, 9, s);
      ctx.fillStyle = "#9b742a";
      ctx.fillRect(x + 11, 0, 5, s);
    }
  }, [3, 3], maxAniso);
  const cropFurrowNormal = makeNormalFromPaint(
    (x) => 0.5 + 0.45 * Math.sin((x / 16) * Math.PI * 2),
    1.8,
    [3, 3],
    maxAniso,
  );

  const flaxTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#4c7aa8";
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) {
      ctx.fillStyle = "#5d90c2";
      ctx.fillRect(x, 0, 9, s);
      ctx.fillStyle = "#3f6548";
      ctx.fillRect(x + 11, 0, 5, s);
    }
  }, [3, 3], maxAniso);

  const clayPitTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#94502d";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = i % 2 === 0 ? "rgba(62, 28, 12, 0.42)" : "rgba(186, 122, 78, 0.28)";
      ctx.lineWidth = 4;
      ctx.strokeRect(i * 10 + 4, i * 10 + 4, s - i * 20 - 8, s - i * 20 - 8);
    }
  }, [1, 1], maxAniso);

  const roadDirtTex = makeTiledTexture((ctx, s) => {
    // Clean sunlit warm Mediterranean sandy-buff packed country lane (#cdb998)
    ctx.fillStyle = "#cdb998";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 420; i++) {
      const x = (i * 71) % s;
      const y = (i * 113) % s;
      ctx.fillStyle = i % 3 === 0 ? "#c3ae8c" : "#d7c6a7";
      ctx.fillRect(x, y, 2, 2);
    }
  }, [1, 1], maxAniso);

  const roadCobbleTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#6c5f4e";
    ctx.fillRect(0, 0, s, s);
    const cell = 32;
    for (let row = 0; row < s / cell; row++) {
      const off = (row % 2) * (cell / 2);
      for (let col = -1; col <= s / cell; col++) {
        const shade = (((row * 13 + col * 29) & 15) - 7) * 2.5;
        ctx.fillStyle = `rgb(${Math.round(158 + shade)}, ${Math.round(143 + shade)}, ${Math.round(121 + shade)})`;
        ctx.fillRect(col * cell + off + 2, row * cell + 2, cell - 4, cell - 4);
      }
    }
  }, [2, 2], maxAniso);

  const roadPavedTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#c7bba4";
    ctx.fillRect(0, 0, s, s);
    // Caesar III-inspired mosaic border strips along both curbs
    ctx.fillStyle = "#8a4833";
    ctx.fillRect(0, 8, s, 10);
    ctx.fillRect(0, s - 18, s, 10);
    ctx.fillStyle = "#3f5d80";
    ctx.fillRect(0, 20, s, 6);
    ctx.fillRect(0, s - 26, s, 6);
    ctx.strokeStyle = "rgba(84, 72, 56, 0.42)";
    ctx.lineWidth = 2;
    for (let x = 0; x < s; x += 64) {
      ctx.strokeRect(x + 1, 30, 62, s - 60);
    }
  }, [2, 2], maxAniso);

  // Zero-recompile shared shader uniforms (uTime for water, uWhiteout for InfoViews, uTradeFlatten & uDisableShadows for Split Compare)
  const field = acquireField(renderer);
  const clouds = field.uniforms;
  const timeUniform = clouds.uCloudTime;
  const whiteoutUniform = { value: 0.0 };
  const tradeFlattenUniform = { value: 0.0 };
  const disableShadowsUniform = { value: 0.0 };
  let userShadowsDisabled = false;
  let viewShadowsDisabled = false;
  const syncDisableShadows = (): void => {
    disableShadowsUniform.value = userShadowsDisabled || viewShadowsDisabled ? 1.0 : 0.0;
  };
  // Shared Warm Limestone / Navy Slate Survey Plate uniforms (independent of uTradeFlatten)
  const stageUniforms = createStageFlattenUniforms("light");
  let activePlateTheme: StagePlateTheme = "light";
  const markStageCovered = (mat: MeshStandardMaterial | MeshLambertMaterial, kind: string): void => {
    mat.userData.__eriduStageCovered = true;
    mat.userData.__eriduStageKind = kind;
  };
  const bindStageUniforms = (
    shader: { uniforms: Record<string, { value: unknown }> },
    capScale: number = STAGE_CAP_ORDINARY,
    groundY = 0.0,
    layerRank: StageLayerRankName = "relief",
  ): void => {
    shader.uniforms.uStage = stageUniforms.uStage;
    shader.uniforms.uStageFlatten = stageUniforms.uStageFlatten;
    shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
    shader.uniforms.uStageFocusXZ = stageUniforms.uStageFocusXZ;
    shader.uniforms.uStageRippleRadius = stageUniforms.uStageRippleRadius;
    shader.uniforms.uStageRippleLag = stageUniforms.uStageRippleLag;
    shader.uniforms.uStageCapH = stageUniforms.uStageCapH;
    shader.uniforms.uStageLocalCapScale = { value: capScale };
    shader.uniforms.uStageGroundY = { value: groundY };
    shader.uniforms.uStageLayerLift = { value: stageLayerLiftOffset(layerRank) };
    shader.uniforms.uStageDisableShadows = stageUniforms.uStageDisableShadows;
    shader.uniforms.uShadowFade = stageUniforms.uShadowFade;
    shader.uniforms.uStageReliefTopCol = stageUniforms.uStageReliefTopCol;
    shader.uniforms.uStageParcelEdgeCol = stageUniforms.uStageParcelEdgeCol;
    shader.uniforms.uStageGroundCol = stageUniforms.uStageGroundCol;
    shader.uniforms.uStageWaterCol = stageUniforms.uStageWaterCol;
    shader.uniforms.uStageParcelCol = stageUniforms.uStageParcelCol;
    shader.uniforms.uStageRoadCol = stageUniforms.uStageRoadCol;
    shader.uniforms.uStageRoofBaseCol = stageUniforms.uStageRoofBaseCol;
    shader.uniforms.uStageRoofHueKeep = stageUniforms.uStageRoofHueKeep;
    shader.uniforms.uStageBridgeCol = stageUniforms.uStageBridgeCol;
    shader.uniforms.uStageTreeCol = stageUniforms.uStageTreeCol;
    shader.uniforms.uStageTreeMix = stageUniforms.uStageTreeMix;
    shader.uniforms.uStageBgCol = stageUniforms.uStageBgCol;
  };
  // A single linear sample of the lattice reconstructs the original
  // smoothstep interpolation of four corner hashes. The field repeats
  // after 512 cells and is shared by the meadows, rock and wave octaves.
  const values=new Uint8Array(512*512);
  for(let i=0;i<values.length;i++) {
    const x=(i%512-256)*.1031, y=(Math.floor(i/512)-256)*.1031;
    const a=x-Math.floor(x),b=y-Math.floor(y);
    const dot=a*(b+33.33)+b*(a+33.33)+a*(a+33.33);
    const h=(a+b+2*dot)*(a+dot);
    values[i]=Math.round(255*(h-Math.floor(h)));
  }
  const lattice=new DataTexture(values,512,512,RedFormat);
  lattice.minFilter=lattice.magFilter=LinearFilter;
  lattice.wrapS=lattice.wrapT=RepeatWrapping;
  lattice.needsUpdate=true;
  const cloudStrengthUniform = { value: 0 };
  const windowFraction = { value: atmospherePalette().windowsLit };
  let windowPower = 1;
  const lanternUniform = { get value() { return windowFraction.value * windowPower; } };

  // In-shader shadow suppression so Trade, Stage (>=0.6), Split Compare & Cold Dawn deferred shadows skip sampling with zero sunLight.castShadow churn
  const injectDisableShadows = (
    shader: { uniforms: Record<string, { value: unknown }> },
    fragmentShader: string,
  ): string => {
    shader.uniforms.uDisableShadows = disableShadowsUniform;
    shader.uniforms.uStageDisableShadows = stageUniforms.uStageDisableShadows;
    shader.uniforms.uShadowFade = stageUniforms.uShadowFade;
    Object.assign(shader.uniforms, clouds, { uCloudStrength: cloudStrengthUniform });
    const withClouds = fragmentShader.includes("float _eriduCloud = eriduCloudShade(-vViewPosition)")
      ? fragmentShader
      : fragmentShader.replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          float _eriduCloud = eriduCloudShade(-vViewPosition);
          reflectedLight.directDiffuse *= _eriduCloud;
          reflectedLight.directSpecular *= _eriduCloud;
          `,
        );
    const hasStageShadowDecls = withClouds.includes("uniform float uStageDisableShadows;");
    const shadowDecls = hasStageShadowDecls
      ? "uniform float uDisableShadows;\n"
      : "uniform float uDisableShadows;\nuniform float uStageDisableShadows;\nuniform float uShadowFade;\n";
    return (
      shadowDecls +
      CLOUD_SHADE_GLSL +
      withClouds.replace(
        "#include <lights_fragment_begin>",
        `
        bool _eriduReceiveShadow = receiveShadow && (uDisableShadows < 0.5) && (uStageDisableShadows < 0.5) && (uShadowFade > 0.01);
        #define receiveShadow _eriduReceiveShadow
        #include <lights_fragment_begin>
        #undef receiveShadow
        `,
      )
    );
  };

  const arcade = `
              // Far townhouses retain their arcaded piano nobile and room
              // lights. Filter against pixel coverage before the film pass.
              vec2 bay = fract(pane);
              vec2 aa = clamp(footprint*.55,vec2(.008),vec2(.35));
              float x = abs(bay.x-.5);
              float ground = 1.-step(1.,pane.y);
              float arch = .47+sqrt(max(.0,.117-x*x));
              float lintel = mix(.755,arch,ground);
              float openX = 1.-smoothstep(.195-aa.x,.195+aa.x,x-.14*ground);
              float openY = 1.-smoothstep(-aa.y,aa.y,max(bay.y-lintel,.245-.24*ground-bay.y));
              float reveal = openX*openY;
              float rail = smoothstep(.0,.034+aa.x,x)*smoothstep(.0,.029+aa.y,abs(bay.y-.58));
              float recess = smoothstep(.0,.11+aa.y,lintel-bay.y);
              float sill = 1.-smoothstep(.0,.065+aa.y,abs(bay.y-.2));
              float edge = 1.-smoothstep(.0,.09+aa.y,1.-bay.y);
              diffuseColor.rgb *= 1.-.17*ground-.21*edge-.25*sill*openX;
              diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.023,.026,.032),.96*reveal);
              float room = .5+.5*sin(dot(vEriduWorldPos,vec3(.36,.6,.4))+floor(pane.x)*2.12+floor(pane.y)*3.91);
              float lamp = eriduRoomLight(room, uLanterns);
              vec3 glass = mix(vec3(.018,.049,.075),vec3(1.7,.76,.19),lamp);
              totalEmissiveRadiance += glass*reveal*mix(rail,.79,smoothstep(.04,.18,aa.x))*recess;
  `;

  // At district range masonry relief becomes smaller than a pixel. Shade
  // those hulls with the actual daylight rig, cloud field and PCF sun map,
  // skipping the close-up surface classifiers and microfacet calculations.
  const districtMasonry = {
    wall: new MeshLambertMaterial({vertexColors:true, color:new Color(1.09,1.065,1.03)}),
    roof: new MeshLambertMaterial({vertexColors:true, color:new Color(1.19,1.14,1.09),map:roofShingle.albedo}),
  };
  markStageCovered(districtMasonry.roof, "roof");
  districtMasonry.roof.customProgramCacheKey = () => "eridu_district_roof_stage_v3";
  districtMasonry.roof.onBeforeCompile=shader=>{
    bindStageUniforms(shader, STAGE_CAP_ORDINARY, 0.0, "relief");
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.vertexShader =
      `${STAGE_FLATTEN_VERT_UNIFORMS_GLSL}varying vec3 vEriduWorldNormal;\n` +
      shader.vertexShader
        .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${STAGE_FLATTEN_BEGINNORMAL_GLSL}`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\n${STAGE_FLATTEN_BEGINVERTEX_GLSL}\nvec3 _dmRN = objectNormal;\n#ifdef USE_INSTANCING\n_dmRN = mat3(instanceMatrix) * _dmRN;\n#endif\nvEriduWorldNormal = normalize(mat3(modelMatrix) * _dmRN);\n`,
        );
    shader.fragmentShader=injectDisableShadows(
      shader,
      `${STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL}uniform float uWhiteout;\nvarying vec3 vEriduWorldNormal;\n` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>\nfloat _dmRoofPlateW = max(uWhiteout, uStageWhiteout);\nif (_dmRoofPlateW < 0.99) {\n  // Caesar V Secret #3: eave darkening, sunlit ridge warmth & analytic barrel-rib micro-contrast\n  float _dmSlope = clamp(vEriduWorldNormal.y, 0.0, 1.0);\n  float _dmRib = 0.955 + 0.045 * sin((vEriduWorldNormal.x * 24.0 + vEriduWorldNormal.z * 24.0) * 1.4);\n  vec3 _dmRoofShade = diffuseColor.rgb * mix(0.86, 1.08, smoothstep(0.20, 0.88, _dmSlope)) * _dmRib;\n  diffuseColor.rgb = mix(diffuseColor.rgb, _dmRoofShade, 1.0 - _dmRoofPlateW);\n}\nif (_dmRoofPlateW > 0.004) {\n  vec3 _dmRoofTarget = mix(uStageRoofBaseCol, diffuseColor.rgb, uStageRoofHueKeep);\n  diffuseColor.rgb = mix(diffuseColor.rgb, _dmRoofTarget, _dmRoofPlateW);\n}\n`,
      ),
    );
  };
  markStageCovered(districtMasonry.wall, "building");
  districtMasonry.wall.customProgramCacheKey = () => "eridu_district_wall_stage_v2";
  districtMasonry.wall.onBeforeCompile=shader=>{
    bindStageUniforms(shader, STAGE_CAP_ORDINARY, 0.0, "relief");
    shader.uniforms.uLanterns = lanternUniform;
    const varying="varying vec2 vBays; varying vec3 vEriduWorldPos; varying vec3 vEriduWorldNormal;\n";
    shader.vertexShader =
      STAGE_FLATTEN_VERT_UNIFORMS_GLSL +
      varying +
      shader.vertexShader
        .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${STAGE_FLATTEN_BEGINNORMAL_GLSL}`)
        .replace("#include <begin_vertex>",`
          #include <begin_vertex>
          ${STAGE_FLATTEN_BEGINVERTEX_GLSL}
          vBays=uv-vec2(64.,0.);
          vec3 _dmWN = objectNormal;
          #ifdef USE_INSTANCING
            vEriduWorldPos=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
            _dmWN = mat3(instanceMatrix) * _dmWN;
          #else
            vEriduWorldPos=(modelMatrix*vec4(transformed,1.)).xyz;
          #endif
          vEriduWorldNormal = normalize(mat3(modelMatrix) * _dmWN);
        `);
    shader.fragmentShader=injectDisableShadows(shader, STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL + varying + "uniform float uLanterns;\n" +
      shader.fragmentShader
        .replace("#include <color_fragment>", `#include <color_fragment>\nif (uStageWhiteout < 0.99) {\n  // Caesar V Secret #3: damp plinth grounding AO + under-eave cornice shadow\n  float _dmPlinthAo = mix(0.68, 1.0, smoothstep(0.0, 1.1, max(0.0, vEriduWorldPos.y)));\n  float _dmEaveAo = 1.0 - 0.12 * smoothstep(0.82, 0.98, fract(vEriduWorldPos.y * 0.36));\n  diffuseColor.rgb *= mix(1.0, _dmPlinthAo * _dmEaveAo, 1.0 - uStageWhiteout);\n}\n${buildStagePorcelainFragGlsl("building")}`)
        .replace("#include <emissivemap_fragment>",`
          #include <emissivemap_fragment>
          if (uStageWhiteout < 0.01) {
            vec2 pane=vBays;
            vec2 footprint=fwidth(pane);
            if (pane.x>=31.99) { ${arcade} }
            else if(pane.x>=0. && pane.x<=1.) {
              // The same room field as the street shader, integrated over
              // an unresolved pane instead of resolving individual mullions.
              float room=.5+.5*sin(dot(vEriduWorldPos,vec3(.74,1.52,.65)));
              float lamp=eriduRoomLight(room, uLanterns);
              totalEmissiveRadiance+=mix(vec3(.029,.05,.067),vec3(1.23,.56,.154),lamp);
            }
          }
        `));
  };

  const applyShadowSuppressShader = (mat: MeshStandardMaterial): void => {
    mat.customProgramCacheKey = () => "eridu_shadow_suppress_v1";
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = injectDisableShadows(shader, shader.fragmentShader);
    };
  };

  const flatAlabasterCol = new Color(0xd6d0c4);
  const landmarkAlabasterCol = new Color(0xd6d1c9);

  type AssetSurfaceTag = "body" | "roof" | "brick" | "stone" | "plaster" | "timber" | "foliage" | "reeds";

  // WebGL2 22-layer Roman-Eridu PBR DataArrayTexture (placeholder at boot -> 0 cold shader delta!)
  const { albedoArray: pbrAlbedoArray, normalArray: pbrNormalArray } = createPlaceholderPbrArrayPair();
  let pbrArrayHydrating = false;
  let pbrArrayHydrated = false;
  const pbrAlbedoArrayUniform = { value: pbrAlbedoArray };
  const pbrNormalArrayUniform = { value: pbrNormalArray };
  const pbrArrayReadyUniform = { value: 0.0 };

  const applyWhiteoutShader = (
    mat: MeshStandardMaterial,
    flattenable: boolean,
    infoRoughness = 0.94,
    surfaceTag: AssetSurfaceTag = "body",
  ): void => {
    mat.roughnessMap = null;
    markStageCovered(mat, flattenable ? "building" : "landmark");
    // Sprint 6 R2 Program Diet: `uIsBrickPool`, `uIsTimberPool`, `uIsStonePool`, `uIsFoliagePool`, `uIsReedPool`,
    // `uAllowTradeFlatten`, `uTopLift`, `uAllowMetalHighlight`, and `uInfoRough` are uniforms — collapsing all 7
    // asset whiteout keys down to 2 (`roof` vs unified `masonry`) with bit-for-bit identical shading!
    const isRoof = surfaceTag === "roof";
    const key = isRoof ? "eridu_whiteout_v14_stage_roof" : "eridu_whiteout_v15_stage_masonry";
    const stageCapScale = flattenable ? STAGE_CAP_ORDINARY : STAGE_CAP_LANDMARK;
    const isBrickPool = surfaceTag === "brick";
    const isTimberPool = surfaceTag === "timber";
    const isStonePool = surfaceTag === "stone";
    const isReedPool = surfaceTag === "reeds";
    const isFoliagePool = surfaceTag === "foliage" || isReedPool;
    const allowMetalHighlight = surfaceTag === "stone" || surfaceTag === "plaster" || surfaceTag === "brick";
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uLanterns = lanternUniform;
      shader.uniforms.uTradeFlatten = tradeFlattenUniform;
      shader.uniforms.uAllowTradeFlatten = { value: flattenable ? 1.0 : 0.0 };
      shader.uniforms.uTopLift = { value: flattenable ? 1.0 : 0.98 };
      shader.uniforms.uAllowMetalHighlight = { value: allowMetalHighlight ? 1.0 : 0.0 };
      shader.uniforms.uIsBrickPool = { value: isBrickPool ? 1.0 : 0.0 };
      shader.uniforms.uIsTimberPool = { value: isTimberPool ? 1.0 : 0.0 };
      shader.uniforms.uIsStonePool = { value: isStonePool ? 1.0 : 0.0 };
      shader.uniforms.uIsFoliagePool = { value: isFoliagePool ? 1.0 : 0.0 };
      shader.uniforms.uIsReedPool = { value: isReedPool ? 1.0 : 0.0 };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uFlatAlabasterCol = { value: flatAlabasterCol };
      shader.uniforms.uLandmarkAlabasterCol = { value: landmarkAlabasterCol };
      shader.uniforms.uPbrAlbedoArray = pbrAlbedoArrayUniform;
      shader.uniforms.uPbrNormalArray = pbrNormalArrayUniform;
      shader.uniforms.uPbrArrayReady = pbrArrayReadyUniform;
      shader.uniforms.uSunDir = clouds.uSunDir;
      bindStageUniforms(shader, stageCapScale, 0.0);

      let vShader =
        `${STAGE_FLATTEN_VERT_UNIFORMS_GLSL}${isRoof ? "" : "uniform float uTime;\nuniform float uIsReedPool;\nuniform float uIsBrickPool;\nuniform float uIsTimberPool;\nuniform float uIsFoliagePool;\n"}attribute float aTexLayer;\nuniform float uWhiteout;\nuniform float uTradeFlatten;\nuniform float uAllowTradeFlatten;\nuniform float uAllowMetalHighlight;\nvarying float vTexLayer;\nvarying float vIsRoofVert;\nvarying float vInstanceTint;\nvarying vec3 vEriduWorldPos;\nvarying vec3 vEriduWorldNormal;\nvarying vec3 vRawVertCol;\nvarying vec3 vRawInstCol;\nvarying vec2 vRawUv;\n` +
        shader.vertexShader.replace(
          "#include <beginnormal_vertex>",
          `#include <beginnormal_vertex>\n${STAGE_FLATTEN_BEGINNORMAL_GLSL}`,
        );
      const reedWindSway = isRoof
        ? ""
        : `
          if (uIsReedPool > 0.5) {
            // World-coherent traveling river breeze on foxtail stalks & plumes (pebbles/roots at y <= 0.16 stay pinned)
            float _reedH = smoothstep(0.16, 1.26, position.y);
            float _reedFlex = _reedH * _reedH;
            if (_reedFlex > 0.0005) {
              vec3 _reedOrigin = vec3(0.0);
              #ifdef USE_INSTANCING
                _reedOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
              #else
                _reedOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
              #endif
              float _gPhase = _reedOrigin.x * 0.12 + _reedOrigin.z * 0.095 - uTime * 1.48;
              float _gWave = sin(_gPhase) + 0.45 * sin(_gPhase * 1.93 + 1.4);
              float _flut = sin(uTime * 3.35 + _reedOrigin.x * 0.72 + _reedOrigin.z * 0.64 + position.x * 4.2 + position.z * 3.6);
              vec3 _windW = vec3(
                (_gWave * 0.175 + _flut * 0.036) * _reedFlex,
                0.0,
                (_gWave * 0.105 + _flut * 0.028) * _reedFlex
              );
              #ifdef USE_INSTANCING
                vec3 _axX = normalize((modelMatrix * vec4(instanceMatrix[0].xyz, 0.0)).xyz);
                vec3 _axZ = normalize((modelMatrix * vec4(instanceMatrix[2].xyz, 0.0)).xyz);
                float _lx = dot(_windW, _axX);
                float _lz = dot(_windW, _axZ);
              #else
                float _lx = _windW.x;
                float _lz = _windW.z;
              #endif
              transformed.x += _lx;
              transformed.z += _lz;
              transformed.y -= (_lx * _lx + _lz * _lz) * 0.42;
            }
          }
        `;
      const worldPosCapture = `
          ${reedWindSway}
          vec4 _eriduWpLocal = vec4(transformed, 1.0);
          vec3 _eriduWN = objectNormal;
          #ifdef USE_INSTANCING
            _eriduWpLocal = instanceMatrix * _eriduWpLocal;
            _eriduWN = mat3(instanceMatrix) * _eriduWN;
          #endif
          vEriduWorldPos = (modelMatrix * _eriduWpLocal).xyz;
          vEriduWorldNormal = normalize(mat3(modelMatrix) * _eriduWN);
      `;
      vShader = vShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        // Decode aTexLayer + 32 roof-tint flag (supports future merged body+roof 1-draw assets while keeping 0..22 unchanged!)
        vRawUv = uv;
        float _isRoofEnc = step(31.5, aTexLayer);
        vTexLayer = aTexLayer - _isRoofEnc * 32.0;
        vIsRoofVert = _isRoofEnc;
        if (uAllowTradeFlatten > 0.5) {
          #ifdef USE_INSTANCING_COLOR
            float instTintV = clamp(length(instanceColor.rgb - vec3(1.0)) * 2.8, 0.0, 1.0);
          #else
            float instTintV = 0.0;
          #endif
          transformed.y *= mix(1.0, 0.14, uTradeFlatten * (1.0 - instTintV * 0.86));
        }
        ${STAGE_FLATTEN_BEGINVERTEX_GLSL}
        ${worldPosCapture}
        `,
      );
      shader.vertexShader = "varying vec3 vCivicLocal; varying vec2 vGlassUV;\n" + vShader.replace(
        "#include <color_vertex>",
        `
        vCivicLocal=position;
        vGlassUV = uv - vec2(64.0,0.0);
        float _effVertW = max(uWhiteout, uStageWhiteout);
        #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
          vRawVertCol = color.rgb;
        #else
          vRawVertCol = vec3(1.0);
        #endif
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
          vColor = vec4( 1.0 );
        #endif
        #ifdef USE_COLOR_ALPHA
          float aoLumA = dot(color.rgb, vec3(0.299, 0.587, 0.114)) * 0.24 + 0.76;
          vColor *= vec4(mix(color.rgb, vec3(0.918, 0.925, 0.933) * aoLumA, _effVertW), color.a);
        #elif defined( USE_COLOR )
          float aoLum = dot(color.rgb, vec3(0.299, 0.587, 0.114)) * 0.24 + 0.76;
          vColor.rgb *= mix(color.rgb, vec3(0.918, 0.925, 0.933) * aoLum, _effVertW);
        #endif
        #ifdef USE_INSTANCING_COLOR
          vRawInstCol = instanceColor.rgb;
          vColor.rgb *= instanceColor.rgb;
          vInstanceTint = clamp(length(instanceColor.rgb - vec3(1.0)) * 2.8, 0.0, 1.0);
        #else
          vRawInstCol = vec3(1.0);
          vInstanceTint = 0.0;
        #endif
        #ifdef USE_BATCHING_COLOR
          vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
        #endif
        `,
      );

      // Classify the original face pigment before the district tint.
      // Eliminates bricks/stone mortar stamped onto fountain water, clay-pit mud, wooden beams, hedges, and bronze finials!
      const surfaceClassifyGlsl = isRoof
        ? `
          float _mWater = 0.0;
          float _mFoliage = 0.0;
          float _mMetal = 0.0;
          float _mTimber = 0.0;
          float _mEarthFlat = 0.0;
          float _mDarkRecess = 0.0;
          float _mSuppressMap = 0.0;
        `
        : `
          vec3 _vc = pow(max(vRawVertCol, vec3(0.0001)), vec3(0.4545));
          float _vcLum = dot(_vc, vec3(0.299, 0.587, 0.114));
          float _nyAbs = abs(vEriduWorldNormal.y);
          float _upFace = smoothstep(0.60, 0.72, _nyAbs);
          float _rgRatio = (_vc.r - _vc.g) / max(0.025, _vc.g - _vc.b);

          // 1. Water pixels (fountain water basins & clay-pit puddles: teal/blue horizontal faces)
          float _mWater = smoothstep(0.08, 0.16, _vc.b - _vc.r)
            * smoothstep(0.30, 0.42, _vc.b)
            * smoothstep(0.55, 0.78, _nyAbs);

          // 2. Foliage / leaf pixels (hanging gardens, planter shrubs, tree canopies)
          float _mFoliage = smoothstep(0.04, 0.11, _vc.g - _vc.r)
            * smoothstep(0.07, 0.15, _vc.g - _vc.b)
            * (1.0 - _mWater);

          // 3. Burnished brass / bronze / gold finials (architectural pools only — never wheat/thatch!)
          float _mMetal = uAllowMetalHighlight > 0.5
            ? smoothstep(0.60, 0.72, _vc.r)
              * smoothstep(0.44, 0.56, _vc.g)
              * smoothstep(0.28, 0.40, _vc.r - _vc.b)
              * smoothstep(0.18, 0.28, _vc.g - _vc.b)
              * (1.0 - smoothstep(0.20, 0.30, _vc.r - _vc.g))
              * (1.0 - _mWater) * (1.0 - _mFoliage)
            : 0.0;

          // 4. Timber / cedar wood beams, crane posts, tree trunks & shutters (warm brown, excludes brick-red)
          float _mTimber = smoothstep(0.08, 0.16, _vc.r - _vc.b)
            * smoothstep(0.03, 0.08, _vc.r - _vc.g)
            * smoothstep(0.035, 0.085, _vc.g - _vc.b)
            * (1.0 - smoothstep(1.50, 2.15, _rgRatio))
            * smoothstep(0.10, 0.20, _vcLum)
            * (1.0 - smoothstep(0.56, 0.68, _vcLum))
            * (1.0 - _mWater) * (1.0 - _mFoliage) * (1.0 - _mMetal);

          // 5. Packed earth / clay-pit mud / ochre soil (suppress running-bond bricks on horizontal/sloped soil faces!)
          float _isEarthHue = smoothstep(0.08, 0.18, _vc.r - _vc.b)
            * (1.0 - smoothstep(1.85, 2.45, _rgRatio))
            * (1.0 - smoothstep(0.62, 0.74, _vcLum));
          float _mEarthFlat = mix(
            _upFace * _isEarthHue,
            max(_upFace, _isEarthHue * smoothstep(0.28, 0.56, _nyAbs)),
            uIsBrickPool
          ) * (1.0 - _mWater) * (1.0 - _mFoliage);
          // Prevent flat ground soil from stealing timber grain mask
          _mTimber *= (1.0 - _mEarthFlat * 0.75);

          // 6. Dark window / doorway recesses & forged iron
          float _mDarkRecess = (1.0 - smoothstep(0.15, 0.24, _vcLum)) * (1.0 - _mWater);

          float _supFoliage = _mFoliage * (1.0 - uIsFoliagePool);
          float _supTimber = _mTimber * (1.0 - uIsTimberPool);
          float _supEarth = _mEarthFlat * (1.0 - max(uIsTimberPool, uIsFoliagePool));
          float _mSuppressMap = max(max(_mWater, _mMetal), max(_mDarkRecess, max(_supFoliage, max(_supTimber, _supEarth))));
        `;

      // Surface class depends only on the authored vertex color and normal.
      // Resolve it once per corner, keeping world-space light and wear per pixel.
      const surfaceVaryings=isRoof ? "" : "varying vec4 vPigmentA; varying vec3 vPigmentB;\n";
      if(!isRoof) shader.vertexShader=surfaceVaryings+shader.vertexShader.replace(
        "#include <project_vertex>",`
          ${surfaceClassifyGlsl}
          vPigmentA=vec4(_mWater,_mFoliage,_mMetal,_mTimber);
          vPigmentB=vec3(_mEarthFlat,_mDarkRecess,_mSuppressMap);
          #include <project_vertex>
        `);
      const readSurface=isRoof ? surfaceClassifyGlsl : `
        float _mWater=vPigmentA.x, _mFoliage=vPigmentA.y, _mMetal=vPigmentA.z, _mTimber=vPigmentA.w;
        float _mEarthFlat=vPigmentB.x, _mDarkRecess=vPigmentB.y, _mSuppressMap=vPigmentB.z;
      `;

      const worldWeatheringGlsl = isRoof
        ? `
          if (uWhiteout < 0.99) {
            float _wCity = 1.0 - uWhiteout;
            // Natural weathered Mediterranean roof patina & subtle eave darkening (no glossy green plastic!)
            float _rMacro = sin(vEriduWorldPos.x * 0.13 + cos(vEriduWorldPos.z * 0.11) * 1.3) * cos(vEriduWorldPos.z * 0.14 - vEriduWorldPos.y * 0.25);
            float _rMicro = sin(vEriduWorldPos.x * 0.62 + vEriduWorldPos.z * 0.58) * 0.035;
            float _rPatina = 1.0 + _rMacro * .085 + _rMicro;
            _rPatina *= .955+.082*smoothstep(-.86,.45,_rMacro-_rMicro);
            float _greenSat = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 3.2, 0.0, 1.0);
            vec3 _sageDesat = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.32, 0.56, 0.12))) * vec3(0.95, 1.00, 0.88), _greenSat * 0.34);
            float _brickMask = clamp((_sageDesat.r - max(_sageDesat.g, _sageDesat.b) * 0.94) * 2.8, 0.0, 1.0);
            vec3 _clayDeep = mix(vec3(1.0), vec3(0.86, 0.80, 0.74), _brickMask * 0.48);
            diffuseColor.rgb = mix(diffuseColor.rgb, _sageDesat * _clayDeep * _rPatina, _wCity);
          }
        `
        : `
          if (uWhiteout < 0.99) {
            float _wCity = 1.0 - uWhiteout;
            // Subtle Caesar IV architectural grounding gradient: damp contact grime at plinth base (y = 0..0.95) + sunlit upper masonry (skipped on merged roof vertices)
            float _gAo = mix(mix(0.62, 1.0, smoothstep(0.0, 0.95, max(0.0, vEriduWorldPos.y))), 1.0, vIsRoofVert);
            vec3 _sunLift = mix(vec3(1.0), vec3(1.032, 1.020, 0.992), smoothstep(2.0, 7.5, max(0.0, vEriduWorldPos.y)));
            // Multi-scale world-space plaster/masonry patina variation
            float _pMacro = sin(vEriduWorldPos.x * 0.11 + cos(vEriduWorldPos.z * 0.09) * 1.4) * cos(vEriduWorldPos.z * 0.12 - vEriduWorldPos.y * 0.35);
            float _pMicro = sin(vEriduWorldPos.x * 0.53 + vEriduWorldPos.y * 0.85) * cos(vEriduWorldPos.z * 0.47 - vEriduWorldPos.y * 0.62);
            float _patina = 1.0 + (_pMacro * 0.055 + _pMicro * 0.038);

            // Surface-class micro-albedo modulation (zero brick bleed on wood/mud/water!)
            float _woodFiber = 0., _mudClod = 0., _waterCaustic = 0.;
            if (_mTimber>.001) _woodFiber = sin(vEriduWorldPos.y * 16.0 + vEriduWorldPos.x * 11.0 + sin(vEriduWorldPos.z * 7.5) * 1.8) * 0.075;
            if (_mEarthFlat>.001) _mudClod = (sin(vEriduWorldPos.x * 4.2 + cos(vEriduWorldPos.z * 3.9) * 1.6) * 0.065 + cos(vEriduWorldPos.x * 9.8 - vEriduWorldPos.z * 8.6) * 0.045);
            if (_mWater>.001) {
            float _caustA = sin(vEriduWorldPos.x * 6.4 + vEriduWorldPos.z * 5.1 - uTime * 2.1);
            float _caustB = cos(vEriduWorldPos.x * 5.2 - vEriduWorldPos.z * 6.8 + uTime * 1.75);
            _waterCaustic = pow(max(0.0, 0.5 + 0.5 * _caustA * _caustB), 3.0) * 0.16;
            }

            float _brickMask = clamp((diffuseColor.r - max(diffuseColor.g, diffuseColor.b) * 0.94) * 3.0, 0.0, 1.0) * (1.0 - _mEarthFlat) * (1.0 - _mTimber);
            vec3 _brickDeep = mix(vec3(1.0), vec3(0.84, 0.78, 0.72), _brickMask * 0.55);

            vec3 _weathered = diffuseColor.rgb * _brickDeep * _gAo * _sunLift * _patina;
            _weathered *= (1.0 + _woodFiber * _mTimber + _mudClod * _mEarthFlat);
            _weathered += vec3(0.08, 0.14, 0.14) * _waterCaustic * _mWater;
            diffuseColor.rgb = mix(diffuseColor.rgb, _weathered, _wCity);
          }
        `;

      // Unified Warm Limestone / Navy Slate Survey Plate shader mix (Blueprint §1.2 & §4.4):
      // Both `uWhiteout` and `uStageWhiteout` output identical plate colours (22% light / 15% dark roof hue kept,
      // <= 60% Policies brass district shade mixed into plate colour, Trade semantic tint preserved when `uTradeFlatten > 0.5`).
      const plateMixGlsl = isRoof
        ? `
          float _effPlateW = max(uWhiteout, uStageWhiteout);
          if (_effPlateW > 0.004) {
            vec3 _roofHue = vRawVertCol * vRawInstCol;
            vec3 _roofPlate = mix(uStageRoofBaseCol, _roofHue, uStageRoofHueKeep);
            if (vInstanceTint > 0.05) {
              _roofPlate = mix(_roofPlate, vRawInstCol, vInstanceTint * 0.82);
            }
            diffuseColor.rgb = mix(diffuseColor.rgb, _roofPlate, _effPlateW);
          }
        `
        : `
          float _effPlateW = max(uWhiteout, uStageWhiteout);
          if (_effPlateW > 0.004) {
            if (vIsRoofVert > 0.5) {
              vec3 _mRoofHue = vRawVertCol * vRawInstCol;
              vec3 _mRoofPlate = mix(uStageRoofBaseCol, _mRoofHue, uStageRoofHueKeep);
              if (vInstanceTint > 0.05) {
                _mRoofPlate = mix(_mRoofPlate, vRawInstCol, vInstanceTint * 0.82);
              }
              diffuseColor.rgb = mix(diffuseColor.rgb, _mRoofPlate, _effPlateW);
            } else if (uIsFoliagePool > 0.5) {
              diffuseColor.rgb = mix(diffuseColor.rgb, uStageTreeCol, _effPlateW * uStageTreeMix);
            } else {
              vec3 _stWn = normalize(vEriduWorldNormal + vec3(0.0, 0.0001, 0.0));
              float _stUp = clamp(_stWn.y, 0.0, 1.0);
              vec3 _stBaseCol = mix(uStageParcelEdgeCol, uStageReliefTopCol * uTopLift, smoothstep(0.18, 0.72, _stUp));
              float _stStepShade = mix(0.95, 1.0, clamp(vStageHeight01 * 0.7 + _stUp * 0.3, 0.0, 1.0));
              vec3 _plateCol = _stBaseCol * _stStepShade;
              if (vInstanceTint > 0.005) {
                float _tintMix = uTradeFlatten > 0.5 ? (vInstanceTint * 0.82) : (vInstanceTint * 0.78);
                _plateCol = mix(_plateCol, vRawInstCol * mix(0.88, 1.04, _stUp), _tintMix);
              }
              diffuseColor.rgb = mix(diffuseColor.rgb, _plateCol, _effPlateW);
            }
          }
        `;

      const postColorMix = `
          #include <color_fragment>
          if (_useGlassTex > 0.5) {
            diffuseColor.rgb = mix(_glassAlbCol, vec3(0.955), _effFragW);
          } else {
            ${worldWeatheringGlsl}
          }
          ${plateMixGlsl}
        `;

      const fShader = surfaceVaryings +
        STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL + (isRoof ? "" : ERIDU_MICRO_DETAIL_GLSL) +
        `${isRoof ? "" : "uniform float uIsTimberPool;\nuniform float uIsStonePool;\nuniform float uIsFoliagePool;\n"}#if __VERSION__ >= 300\nuniform highp sampler2DArray uPbrAlbedoArray;\nuniform highp sampler2DArray uPbrNormalArray;\n#endif\nuniform float uPbrArrayReady;\nuniform float uTime;\nuniform float uWhiteout;\nuniform float uTradeFlatten;\nuniform float uTopLift;\nuniform float uInfoRough;\nuniform vec3 uFlatAlabasterCol;\nuniform vec3 uLandmarkAlabasterCol;\nvarying float vTexLayer;\nvarying float vIsRoofVert;\nvarying float vInstanceTint;\nvarying vec3 vEriduWorldPos;\nvarying vec3 vEriduWorldNormal;\nvarying vec3 vRawVertCol;\nvarying vec3 vRawInstCol;\nvarying vec2 vRawUv;\n` +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
            ${readSurface}
            float _effFragW = max(uWhiteout, uStageWhiteout);
            float _isGlassPane = step(63.5, vRawUv.x) * (1.0 - step(65.5, vRawUv.x));
            float _useGlassTex = 0.0;
            vec3 _glassAlbCol = vec3(0.0);
            float _hasArrLayer = step(0.5, uPbrArrayReady) * step(0.5, vTexLayer) * (1.0 - step(0.5, _mWater));
            float _pbrLayer = clamp(floor(vTexLayer - 0.5), 0.0, 26.0);
            #ifdef USE_MAP
              vec4 sampledDiffuseColor = texture2D( map, vMapUv );
              #if __VERSION__ >= 300
                if (_isGlassPane > 0.5 && uPbrArrayReady > 0.5) {
                  // Architectural window glass (layer 26, slice 25) — NEVER fall through to brick/stone!
                  _useGlassTex = 1.0;
                  _glassAlbCol = texture(uPbrAlbedoArray, vec3(fract(vRawUv), 25.0)).rgb;
                  sampledDiffuseColor = vec4(1.0);
                } else if (_hasArrLayer > 0.5) {
                  // Sample DataArrayTexture with raw unrepeated UVs (never pre-multiplied legacy vMapUv!)
                  vec4 _arrAlb = texture(uPbrAlbedoArray, vec3(vRawUv, _pbrLayer));
                  float _isFoliageArr = step(17.5, _pbrLayer) * (1.0 - step(18.5, _pbrLayer));
                  float _vcMax = max(vRawVertCol.r, max(vRawVertCol.g, vRawVertCol.b));
                  float _vcMin = min(vRawVertCol.r, min(vRawVertCol.g, vRawVertCol.b));
                  float _vcNearWhite = 1.0 - smoothstep(0.08, 0.28, _vcMax - _vcMin);
                  float _arrLum = max(0.04, dot(_arrAlb.rgb, vec3(0.299, 0.587, 0.114)));
                  vec3 _arrChroma = clamp(_arrAlb.rgb / max(_arrLum, 0.28), 0.68, 1.32);
                  float _archVal = clamp(0.62 + _arrLum * 0.48, 0.56, 1.08);
                  vec3 _arrTinted = _arrChroma * _archVal;
                  // Keep dark weathered bricks & rich wood deep (no 1.18x washout!)
                  vec3 _arrFull = clamp(_arrAlb.rgb * 1.03, 0.0, 1.0);
                  // World-space anti-tiling organic patina, soot & rainwater drip weathering
                  float _mwA = sin(vEriduWorldPos.x * 0.42 + vEriduWorldPos.z * 0.29) * cos(vEriduWorldPos.z * 0.37 - vEriduWorldPos.x * 0.21);
                  float _mwB = sin(vEriduWorldPos.x * 1.13 - vEriduWorldPos.z * 0.89 + vEriduWorldPos.y * 0.65);
                  float _macroWeather = clamp(0.95 + 0.095 * _mwA + 0.055 * _mwB, 0.80, 1.08);
                  float _dripWave = smoothstep(0.55, 0.98, 0.5 + 0.5 * sin(vEriduWorldPos.x * 2.9 + vEriduWorldPos.z * 3.1));
                  float _dripMask = (1.0 - vIsRoofVert) * (1.0 - abs(vEriduWorldNormal.y)) * smoothstep(0.8, 3.2, max(0.0, vEriduWorldPos.y));
                  float _drip = 1.0 - 0.075 * _dripWave * _dripMask;
                  float _plinthDamp = mix(0.84, 1.0, smoothstep(0.0, 1.05, max(0.0, vEriduWorldPos.y)));
                  float _roofWarm = vIsRoofVert > 0.5 ? mix(0.94, 1.06, smoothstep(1.5, 6.5, max(0.0, vEriduWorldPos.y))) : 1.0;
                  vec3 _archFinal = mix(_arrTinted, _arrFull, _vcNearWhite * 0.72) * _macroWeather * _drip * _plinthDamp * _roofWarm;
                  // Unlock high-contrast Caesar IV / Cities: Skylines layered leaf depth (0.52..1.18) on all greenery & pots!
                  float _leafVal = clamp(0.52 + _arrLum * 0.68, 0.52, 1.18);
                  vec3 _leafFinal = _arrChroma * _leafVal * clamp(0.92 + 0.08 * _mwA, 0.84, 1.08);
                  vec3 _arrFinal = mix(_archFinal, _leafFinal, _isFoliageArr);
                  sampledDiffuseColor = vec4(mix(_arrFinal, vec3(0.955), _effFragW), 1.0);
                } else {
                  float _neutralizeAmt = max(_effFragW, _mSuppressMap * (1.0 - _effFragW));
                  sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.955), _neutralizeAmt);
                }
              #else
                float _neutralizeAmt = max(_effFragW, _mSuppressMap * (1.0 - _effFragW));
                sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.955), _neutralizeAmt);
              #endif
              diffuseColor *= sampledDiffuseColor;
            #endif
            `,
          )
          .replace("#include <color_fragment>", postColorMix)
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #if __VERSION__ >= 300
              // Per-layer PBR roughness is packed directly into uPbrNormalArray.a at hydrate time!
              vec4 eriduRelief = _useGlassTex > 0.5
                ? texture(uPbrNormalArray, vec3(fract(vRawUv), 25.0))
                : _hasArrLayer > 0.5
                  ? texture(uPbrNormalArray, vec3(vRawUv, _pbrLayer))
                  : texture2D(normalMap, vNormalMapUv);
            #else
              vec4 eriduRelief = texture2D(normalMap, vNormalMapUv);
            #endif
            float roughnessFactor = _useGlassTex > 0.5 ? 0.22 : (_hasArrLayer > 0.5 ? eriduRelief.a : (roughness * eriduRelief.a));
            float _rPatina = 0.94 + 0.12 * (0.5 + 0.5 * sin(vEriduWorldPos.x * 0.31 - vEriduWorldPos.z * 0.27 + vEriduWorldPos.y * 0.5));
            float _rDamp = mix(0.05, 0.0, smoothstep(0.0, 0.9, max(0.0, vEriduWorldPos.y)));
            float _minR = _useGlassTex > 0.5 ? 0.18 : (_hasArrLayer > 0.5 ? 0.30 : ${isRoof ? "0.53" : "0.48"});
            float _baseR = _useGlassTex > 0.5 ? 0.22 : clamp(roughnessFactor * _rPatina + _rDamp, _minR, 0.98);
            _baseR = mix(_baseR, 0.82, _mTimber * (1.0 - _useGlassTex));
            _baseR = mix(_baseR, 0.90, _mEarthFlat * (1.0 - _useGlassTex));
            _baseR = mix(_baseR, 0.86, _mFoliage * (1.0 - _useGlassTex));
            _baseR = mix(_baseR, 0.28, _mMetal * (1.0 - _useGlassTex));
            _baseR = mix(_baseR, 0.10, _mWater * (1.0 - _useGlassTex));
            roughnessFactor = mix(_baseR, uInfoRough, max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor = mix(metalnessFactor, 0.72, _mMetal);
            metalnessFactor = mix(metalnessFactor, 0.10, _mWater);
            metalnessFactor *= (1.0 - max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `
            #ifdef USE_NORMALMAP_OBJECTSPACE
              normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
              #ifdef FLIP_SIDED
                normal = - normal;
              #endif
              #ifdef DOUBLE_SIDED
                normal = normal * faceDirection;
              #endif
              normal = normalize( normalMatrix * normal );
            #elif defined( USE_NORMALMAP_TANGENTSPACE )
              vec3 mapN = eriduRelief.xyz * 2.0 - 1.0;
              #if defined( USE_PACKED_NORMALMAP )
                mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
              #endif
              float _normKeep = (_hasArrLayer > 0.5 || _useGlassTex > 0.5)
                ? (1.0 - max(uWhiteout, uStageWhiteout) * 0.72)
                : (1.0 - _mSuppressMap * 0.96) * (1.0 - max(uWhiteout, uStageWhiteout) * 0.72);
              float _arrNormBoost = step(17.5, _pbrLayer) * (1.0 - step(18.5, _pbrLayer)) > 0.5 ? 1.55 : 1.25;
              mapN.xy *= normalScale * _normKeep * ((_hasArrLayer > 0.5 || _useGlassTex > 0.5) ? _arrNormBoost : 1.0);
              normal = normalize( tbn * mapN );
            #elif defined( USE_BUMPMAP )
              normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
            #endif
            float _effNormW = max(uWhiteout, uStageWhiteout);
            if (_effNormW < 0.99) {
              float _nCity = 1.0 - _effNormW;
              // Live animated water ripples on fountain basins & clay-pit puddles
              if (_mWater > 0.02) {
                float _wp1 = dot(vEriduWorldPos.xz, vec2(4.8, 3.1)) - uTime * 2.9;
                float _wp2 = dot(vEriduWorldPos.xz, vec2(-3.6, 5.4)) + uTime * 2.3;
                vec3 _wBump = vec3(cos(_wp1) * 0.065 - sin(_wp2) * 0.055, 0.0, sin(_wp1) * 0.055 + cos(_wp2) * 0.065) * _mWater * _nCity;
                normal = normalize(normal + (viewMatrix * vec4(_wBump, 0.0)).xyz);
              }
              // Longitudinal wood-grain fiber relief on timber beams & trunks
              if (_mTimber > 0.02) {
                float _tg = cos(vEriduWorldPos.y * 20.0 + vEriduWorldPos.x * 14.0 + sin(vEriduWorldPos.z * 9.0)) * 0.075 * _mTimber * _nCity;
                normal = normalize(normal + (viewMatrix * vec4(_tg, _tg * 0.4, -_tg * 0.7, 0.0)).xyz);
              }
              // Organic sculpted packed-earth / mud micro-bump on clay pits & dirt ramps
              if (_mEarthFlat > 0.02) {
                float _egX = cos(vEriduWorldPos.x * 5.5 + sin(vEriduWorldPos.z * 4.8)) * 0.095;
                float _egZ = sin(vEriduWorldPos.z * 6.2 - cos(vEriduWorldPos.x * 5.1)) * 0.095;
                normal = normalize(normal + (viewMatrix * vec4(_egX * _mEarthFlat * _nCity, 0.0, _egZ * _mEarthFlat * _nCity, 0.0)).xyz);
              }
            }
            ${isRoof ? "" : microDetailApplyGlsl({
              worldPos: "vEriduWorldPos",
              worldNormal: "vEriduWorldNormal",
              relief: "(eriduRelief.xyz * 2.0 - 1.0)",
              // Stone, brick, plaster and paving layers. Timber, cloth, bark, foliage and glass stay as they are.
              stone: `(1.0 - _useGlassTex) * (1.0 - _mSuppressMap) * (_hasArrLayer > 0.5
                ? step(_pbrLayer, 4.5) + step(12.5, _pbrLayer) * step(_pbrLayer, 15.5) + step(20.5, _pbrLayer) * step(_pbrLayer, 23.5)
                : uIsStonePool)`,
            })}
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            float _effEmissW = max(uWhiteout, uStageWhiteout);
            ${!isRoof ? `
            // Classic window UVs carry their own coordinates. Resolve the
            // sash and transom only when the view can distinguish them.
            vec2 pane = vGlassUV;
            vec2 footprint = fwidth(pane);
            if (uIsFoliagePool < 0.5) {
              if (_effEmissW < .01 && pane.x >= 31.99) {
                ${arcade}              } else if (_effEmissW < 0.01 && pane.x >= 0.0 && pane.x <= 1.0 && abs(vEriduWorldNormal.y) < 0.16) {
                vec2 dist = abs(pane-vec2(0.5,0.65));
                vec2 frame = smoothstep(vec2(0.008),vec2(0.038)+footprint*0.34,dist);
                vec2 border = min(pane,1.0-pane);
                float detail = 1.0-smoothstep(0.075,0.27,max(footprint.x,footprint.y));
                float clear = mix(0.88,frame.x*frame.y*smoothstep(0.012,0.058,min(border.x,border.y)),detail);
                vec3 viewDir = normalize(cameraPosition-vEriduWorldPos);
                float rim = pow(max(0.0,1.0-abs(dot(normalize(vEriduWorldNormal),viewDir))),3.0);
                float dusk = clamp((uLanterns - 0.16) * 2.4, 0.0, 1.0);
                float sky = 0.16 + 0.36 * rim + 0.30 * pane.y;
                // Reconstruct exact 3D window-pane center via UV Jacobian so every pixel of a pane shares one room hash (ZERO mid-pane splits!)
                vec2 _px = dFdx(pane);
                vec2 _py = dFdy(pane);
                float _det = _px.x * _py.y - _px.y * _py.x;
                vec3 _winCenter = vEriduWorldPos;
                if (abs(_det) > 1e-7) {
                  vec2 _dUv = vec2(0.5) - pane;
                  float _sx = clamp((_dUv.x * _py.y - _dUv.y * _py.x) / _det, -256.0, 256.0);
                  float _sy = clamp((_px.x * _dUv.y - _px.y * _dUv.x) / _det, -256.0, 256.0);
                  _winCenter += dFdx(vEriduWorldPos) * _sx + dFdy(vEriduWorldPos) * _sy;
                }
                vec3 _winCell = floor(_winCenter * 1.15 + 0.5);
                float room = fract(sin(dot(_winCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
                vec3 glass = mix(vec3(0.010, 0.020, 0.032), vec3(0.068, 0.118, 0.152), sky);
                glass *= (1.0 - dusk * 0.85) * (0.50 + 0.38 * room);
                float paneMask = smoothstep(0.48, 0.54, room);
                float lamp = eriduRoomLight(room, uLanterns) * dusk * paneMask;
                // Warm hearth amber #FFB45E (linear ~1.0, 0.456, 0.112)
                vec3 lit = mix(vec3(1.0, 0.456, 0.112), vec3(0.95, 0.34, 0.065), room * 0.45);
                totalEmissiveRadiance += (glass + lit * lamp * (1.55 - 0.45 * pane.y)) * clear;
              }
              // Phase 0: dark-vertex-colour night glow removed so shadowed stone/wood recesses never glow orange!
              // Track 2 (#938): removed unmotivated synthetic amber wall-floodlight cones on stone pools
              // so night lighting comes naturally from warm amber windows + physical flaming bronze tripod braziers.
            } else if (_effEmissW < 0.01) {
              // Stylized AAA foliage subsurface sky-bounce & backlit crown rim (zero black silhouettes at dawn/night!)
              vec3 _folN = normalize(vEriduWorldNormal + vec3(0.0, 0.0001, 0.0));
              vec3 _folV = normalize(cameraPosition - vEriduWorldPos);
              float _folUp = smoothstep(-0.35, 0.85, _folN.y);
              float _folRim = pow(1.0 - max(dot(_folN, _folV), 0.0), 2.3);
              float _folH = smoothstep(0.35, 3.8, vEriduWorldPos.y);
              float _duskWarm = clamp(uLanterns * 1.4, 0.0, 1.0);
              vec3 _folBounceDay = mix(vec3(0.11, 0.16, 0.11), vec3(0.24, 0.30, 0.18), _folUp * 0.72 + _folH * 0.28);
              // At dusk only a trace of bounce, so a crown is a soft dark shape and not a green lamp.
              vec3 _folBounceDusk = mix(vec3(0.035, 0.042, 0.040), vec3(0.070, 0.074, 0.060), _folUp * 0.68 + _folH * 0.32);
              vec3 _folRimTint = mix(vec3(0.18, 0.26, 0.10), vec3(0.16, 0.10, 0.05), _duskWarm);
              totalEmissiveRadiance += diffuseColor.rgb * (mix(_folBounceDay, _folBounceDusk, _duskWarm) + _folRimTint * _folRim * (0.35 + 0.45 * _folH));
            }` : ""}
            if (_mWater > 0.02 && _effEmissW < 0.99) {
              vec3 _fwV = normalize(vViewPosition);
              vec3 _fwN = normalize(normal);
              float _fwFresnel = pow(1.0 - max(dot(_fwN, _fwV), 0.0), 3.4);
              vec3 _fwSunV = normalize((viewMatrix * vec4(normalize(uSunDir), 0.0)).xyz);
              vec3 _fwH = normalize(_fwV + _fwSunV);
              float _fwGlint = pow(max(dot(_fwN, _fwH), 0.0), 96.0);
              totalEmissiveRadiance += vec3(0.88, 0.95, 0.98) * (_fwFresnel * 0.24 + _fwGlint * 0.45) * _mWater * (1.0 - _effEmissW);
            }
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, "uniform float uLanterns;\nvarying vec3 vCivicLocal; varying vec2 vGlassUV;\n" + fShader);
    };
  };

  // Sprint 6 R2 Program Diet: Shared uniform descriptor & GLSL snippet unifying all StageSurfaceKind
  // variants into 1 program for `applyStandardWhiteoutShader` and 1 program for `applySteampunkWhiteoutShader`!
  const STAGE_PLATE_MIX_ONE = { value: 1.0 };
  const resolveStagePlateParams = (stageSurface: StageSurfaceKind) => {
    const shouldCrush = stageSurface === "building" || stageSurface === "landmark" || stageSurface === "roof";
    const plateMode = stageSurface === "roof" ? 1.0 : stageSurface === "building" || stageSurface === "landmark" ? 2.0 : 0.0;
    const flatPlateCol =
      stageSurface === "water"
        ? stageUniforms.uStageWaterCol
        : stageSurface === "parcel"
          ? stageUniforms.uStageParcelCol
          : stageSurface === "road"
            ? stageUniforms.uStageRoadCol
            : stageSurface === "bridge"
              ? stageUniforms.uStageBridgeCol
              : stageSurface === "tree"
                ? stageUniforms.uStageTreeCol
                : stageUniforms.uStageGroundCol;
    const flatPlateMix = stageSurface === "tree" ? stageUniforms.uStageTreeMix : STAGE_PLATE_MIX_ONE;
    const topLift = stageSurface === "landmark" ? 0.98 : 1.0;
    return { shouldCrush, plateMode, flatPlateCol, flatPlateMix, topLift };
  };
  const STAGE_BEGINNORMAL_GATED_GLSL = STAGE_FLATTEN_BEGINNORMAL_GLSL.replace(
    "if (uStageFlatten > 0.0005)",
    "if (uStageShouldCrush > 0.5 && uStageFlatten > 0.0005)",
  );
  const UNIFIED_STAGE_PLATE_FRAG_GLSL = (effVar: string) => `
    if (${effVar} > 0.004) {
      if (uStagePlateMode < 0.5) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageFlatPlateCol, ${effVar} * uStageFlatPlateMix);
      } else if (uStagePlateMode < 1.5) {
        vec3 _stRoofTarget = mix(uStageRoofBaseCol, diffuseColor.rgb, uStageRoofHueKeep);
        diffuseColor.rgb = mix(diffuseColor.rgb, _stRoofTarget, ${effVar});
      } else {
        vec3 _stWn = normalize(vEriduWorldNormal);
        float _stUp = clamp(_stWn.y, 0.0, 1.0);
        vec3 _stBaseCol = mix(uStageParcelEdgeCol, uStageReliefTopCol * uStageTopLift, smoothstep(0.18, 0.72, _stUp));
        float _stStepShade = mix(0.95, 1.0, clamp(vStageHeight01 * 0.7 + _stUp * 0.3, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, _stBaseCol * _stStepShade, ${effVar});
      }
    }
  `;

  const applyStandardWhiteoutShader = (
    mat: MeshStandardMaterial,
    infoHex: number,
    infoRoughness = 0.94,
    stageSurface: StageSurfaceKind = "building",
    layerRank: StageLayerRankName = stageSurface === "ground" || stageSurface === "parcel" ? "pads" : "relief",
  ): void => {
    markStageCovered(mat, stageSurface);
    // Sprint 6 R2 Program Diet: all `StageSurfaceKind` variants share ONE compiled program via uniforms!
    const key = "eridu_std_whiteout_v8_stage";
    const infoCol = new Color(infoHex);
    const { shouldCrush, plateMode, flatPlateCol, flatPlateMix, topLift } = resolveStagePlateParams(stageSurface);
    const capScale = stageSurface === "landmark" ? STAGE_CAP_LANDMARK : STAGE_CAP_ORDINARY;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uInfoCol = { value: infoCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uStageShouldCrush = { value: shouldCrush ? 1.0 : 0.0 };
      shader.uniforms.uStagePlateMode = { value: plateMode };
      shader.uniforms.uStageFlatPlateCol = flatPlateCol;
      shader.uniforms.uStageFlatPlateMix = flatPlateMix;
      shader.uniforms.uStageTopLift = { value: topLift };
      bindStageUniforms(shader, capScale, 0.0, layerRank);
      const vStd =
        `${STAGE_FLATTEN_VERT_UNIFORMS_GLSL}uniform float uStageShouldCrush;\nvarying vec3 vEriduWorldPos;\nvarying vec3 vEriduWorldNormal;\n` +
        shader.vertexShader.replace(
          "#include <beginnormal_vertex>",
          `#include <beginnormal_vertex>\n${STAGE_BEGINNORMAL_GATED_GLSL}`,
        );
      shader.vertexShader = vStd.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        ${STAGE_FLATTEN_BEGINVERTEX_GLSL}
        vec4 _eriduStdWp = vec4(transformed, 1.0);
        vec3 _eriduStdWn = objectNormal;
        #ifdef USE_INSTANCING
          _eriduStdWp = instanceMatrix * _eriduStdWp;
          _eriduStdWn = mat3(instanceMatrix) * _eriduStdWn;
        #endif
        vEriduWorldPos = (modelMatrix * _eriduStdWp).xyz;
        vEriduWorldNormal = normalize(mat3(modelMatrix) * _eriduStdWn);
        `,
      );
      const fShader =
        `${STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL}uniform float uWhiteout;\nuniform vec3 uInfoCol;\nuniform float uInfoRough;\nuniform float uStagePlateMode;\nuniform vec3 uStageFlatPlateCol;\nuniform float uStageFlatPlateMix;\nuniform float uStageTopLift;\nvarying vec3 vEriduWorldPos;\nvarying vec3 vEriduWorldNormal;\n` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            float _effStdW = max(uWhiteout, uStageWhiteout);
            if (_effStdW < 0.99) {
              float _sAo = mix(0.80, 1.0, smoothstep(0.0, 1.65, max(0.0, vEriduWorldPos.y)));
              float _sPat = 1.0 + 0.055 * sin(vEriduWorldPos.x * 0.14 + cos(vEriduWorldPos.z * 0.12) * 1.3);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * _sAo * _sPat, 1.0 - _effStdW);
            }
            ${UNIFIED_STAGE_PLATE_FRAG_GLSL("_effStdW")}
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, uInfoRough, max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor *= (1.0 - max(uWhiteout, uStageWhiteout));
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, fShader);
    };
  };

  // Shared brick-free craft-plaster / mineral micro-grain body material (safe for carts, horses, sails, awnings & mixed props)
  const assetBodyMat = new MeshStandardMaterial({
    map: archMicro.albedo,
    normalMap: archMicro.normal,
    normalScale: new Vector2(0.46, 0.46),
    roughnessMap: archMicro.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.42,
  });
  applyWhiteoutShader(assetBodyMat, false, 0.94, "body");

  // Fine Roman/Mesopotamian overlapping barrel terracotta roof tiles (crisp close-up relief, natural matte clay)
  const assetRoofMat = new MeshStandardMaterial({
    map: roofShingle.albedo,
    normalMap: roofShingle.normal,
    normalScale: new Vector2(1.04, 1.04),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.36,
  });
  applyWhiteoutShader(assetRoofMat, false, 0.94, "roof");

  const assetBodyFlatMat = new MeshStandardMaterial({
    map: archMicro.albedo,
    normalMap: archMicro.normal,
    normalScale: new Vector2(0.54, 0.54),
    roughnessMap: archMicro.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.44,
  });
  applyWhiteoutShader(assetBodyFlatMat, true, 0.94, "body");

  const assetRoofFlatMat = new MeshStandardMaterial({
    map: roofShingle.albedo,
    normalMap: roofShingle.normal,
    normalScale: new Vector2(1.04, 1.04),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.36,
  });
  applyWhiteoutShader(assetRoofFlatMat, true, 0.94, "roof");

  // Vertex-colored AssetPool-ready surface materials (preserve MeshComposer vertex colors + Trade flattening + smart per-fragment surface classification!)
  const makeAssetSurfacePair = (
    pbr: { neutralAlbedo: CanvasTexture; normal: CanvasTexture; roughness: CanvasTexture },
    normalStr: number,
    roughness: number,
    metalness: number,
    envIntensity: number,
    surfaceTag: AssetSurfaceTag,
  ): [MeshStandardMaterial, MeshStandardMaterial] => {
    const baseCfg = {
      map: pbr.neutralAlbedo,
      normalMap: pbr.normal,
      normalScale: new Vector2(normalStr, normalStr),
      roughnessMap: pbr.roughness,
      color: new Color(0xffffff),
      vertexColors: true,
      roughness,
      metalness,
      envMap,
      envMapIntensity: envIntensity,
    };
    const mFull = new MeshStandardMaterial(baseCfg);
    applyWhiteoutShader(mFull, false, 0.94, surfaceTag);
    const mFlat = new MeshStandardMaterial(baseCfg);
    applyWhiteoutShader(mFlat, true, 0.94, surfaceTag);
    return [mFull, mFlat];
  };

  const [assetFoliageMat, assetFoliageFlatMat] = makeAssetSurfacePair(foliagePbr, 0.82, 0.84, 0.01, 0.44, "foliage");
  const [assetReedsSwayMat, assetReedsSwayFlatMat] = makeAssetSurfacePair(foliagePbr, 0.88, 0.84, 0.01, 0.44, "reeds");
  assetReedsSwayFlatMat.dispose();
  const [assetPlasterMat, assetPlasterFlatMat] = makeAssetSurfacePair(troweledPlasterPbr, 0.88, 0.85, 0.02, 0.46, "plaster");
  const [assetTimberMat, assetTimberFlatMat] = makeAssetSurfacePair(cedarTimberPbr, 1.02, 0.82, 0.02, 0.44, "timber");
  const [assetStoneMat, assetStoneFlatMat] = makeAssetSurfacePair(dressedStonePbr, 1.14, 0.80, 0.03, 0.52, "stone");
  const [assetBrickMat, assetBrickFlatMat] = makeAssetSurfacePair(weatheredBrickPbr, 1.32, 0.86, 0.03, 0.44, "brick");

  // GTA Vice City 512×512 Procedural RGBA Alpha-Cutout Leaf-Cluster Canopy Textures (solid core + feathery serrated leaf perimeter + RGB bleed for zero mip fringes!)
  const makeAlphaLeafCardTexture = (kind: "broadleaf" | "cypress"): CanvasTexture => {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.scale(size / 512, size / 512);
      let s = kind === "broadleaf" ? 13371 : 91827;
      const rand = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };

      const drawLeaf = (x: number, y: number, rx: number, ry: number, ang: number, fill: string) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(0, -ry);
        ctx.quadraticCurveTo(rx * 1.15, -ry * 0.15, 0, ry);
        ctx.quadraticCurveTo(-rx * 1.15, -ry * 0.15, 0, -ry);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      if (kind === "broadleaf") {
        // Subtle woody inner twig forks anchoring the bottom stem into 3 bough lobes
        ctx.strokeStyle = "#3f2b19";
        ctx.lineCap = "round";
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(256, 466);
        ctx.lineTo(256, 300);
        ctx.moveTo(256, 340);
        ctx.lineTo(156, 226);
        ctx.moveTo(256, 326);
        ctx.lineTo(356, 222);
        ctx.stroke();

        // 6 lush overlapping Mediterranean oak/olive crown lobe centers (solid opaque core + airy serrated perimeter!)
        const lobes: readonly [number, number, number, number][] = [
          [256, 226, 152, 132],
          [164, 272, 118, 104],
          [348, 268, 120, 104],
          [256, 150, 118, 98],
          [214, 336, 98, 84],
          [300, 332, 98, 84],
        ];
        // Layer 1: Deep emerald inner canopy shadow clusters (prevents mipmap alpha collapse!)
        const darkTones = ["#233e1a", "#2a4920", "#305424"];
        for (let i = 0; i < 150; i++) {
          const lobe = lobes[i % lobes.length]!;
          const a = rand() * Math.PI * 2;
          const r = Math.sqrt(rand()) * 0.88;
          const lx = lobe[0] + Math.cos(a) * lobe[2] * r;
          const ly = lobe[1] + Math.sin(a) * lobe[3] * r;
          drawLeaf(lx, ly, 16 + rand() * 14, 26 + rand() * 16, a + (rand() - 0.5) * 0.9, darkTones[i % darkTones.length]!);
        }
        // Layer 2: Rich mid-tone Mediterranean olive & oak leaves fanning outward into a crisp serrated silhouette
        const midTones = ["#3d6629", "#4a7431", "#547e36", "#456d2d"];
        for (let i = 0; i < 230; i++) {
          const lobe = lobes[i % lobes.length]!;
          const a = rand() * Math.PI * 2;
          const r = 0.25 + Math.sqrt(rand()) * 0.84;
          const lx = lobe[0] + Math.cos(a) * lobe[2] * r;
          const ly = lobe[1] + Math.sin(a) * lobe[3] * r;
          if (lx < 28 || lx > 484 || ly < 24 || ly > 474) continue;
          drawLeaf(lx, ly, 12 + rand() * 11, 21 + rand() * 14, a + (rand() - 0.5) * 0.7, midTones[i % midTones.length]!);
        }
        // Layer 3: Sunlit golden-olive upper leaf highlights
        const sunTones = ["#6b913d", "#7da346", "#8db250", "#628939"];
        for (let i = 0; i < 140; i++) {
          const lobe = lobes[i % 4]!;
          const a = rand() * Math.PI * 2;
          const r = Math.sqrt(rand()) * 0.92;
          const lx = lobe[0] + Math.cos(a) * lobe[2] * r;
          const ly = lobe[1] - 18 + Math.sin(a) * lobe[3] * r * 0.82;
          if (lx < 32 || lx > 480 || ly < 26 || ly > 420) continue;
          drawLeaf(lx, ly, 9 + rand() * 9, 17 + rand() * 12, a + (rand() - 0.5) * 0.8, sunTones[i % sunTones.length]!);
        }
      } else {
        // Tall feathery Mediterranean Italian Cypress / coastal frond spray tapering to a flame apex
        ctx.strokeStyle = "#3a2717";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(256, 496);
        ctx.lineTo(256, 78);
        ctx.stroke();

        const darkCyp = ["#1c361a", "#23431f", "#294d24"];
        const midCyp = ["#335c29", "#3d6930", "#477536"];
        const tipCyp = ["#58853e", "#699548", "#77a252"];

        // 3 layered passes from dark core -> mid fronds -> sunlit feathery upward tips
        for (let pass = 0; pass < 3; pass++) {
          const count = pass === 0 ? 180 : pass === 1 ? 240 : 140;
          const pal = pass === 0 ? darkCyp : pass === 1 ? midCyp : tipCyp;
          for (let i = 0; i < count; i++) {
            const v = 0.06 + rand() * 0.88; // 0 = top apex, 1 = bottom base
            const y = 32 + v * 448;
            // Classic Mediterranean cypress flame profile: broad lower-mid swell, slender flame apex!
            const profile = Math.sin(Math.pow(v, 0.72) * Math.PI * 0.92);
            const halfSpan = (pass === 0 ? 128 : 162) * Math.max(0.08, profile);
            const side = rand() * 2 - 1;
            const x = 256 + side * halfSpan * (pass === 2 ? 0.55 + rand() * 0.52 : Math.sqrt(rand()));
            if (x < 24 || x > 488 || y < 22 || y > 490) continue;
            // Upward-sweeping cypress frond spray angle!
            const ang = side * (0.28 + rand() * 0.42);
            const rx = pass === 0 ? 13 + rand() * 10 : pass === 1 ? 10 + rand() * 8 : 7 + rand() * 6;
            const ry = pass === 0 ? 28 + rand() * 16 : pass === 1 ? 22 + rand() * 14 : 16 + rand() * 11;
            drawLeaf(x, y, rx, ry, ang, pal[i % pal.length]!);
          }
        }
      }

      // RGB alpha-bleed protection: fill transparent pixels (`alpha === 0`) with dark leaf green so mipmaps NEVER fringe white/black!
      ctx.restore();
      const img = ctx.getImageData(0, 0, size, size);
      const d = img.data;
      const bgR = kind === "broadleaf" ? 56 : 44;
      const bgG = kind === "broadleaf" ? 90 : 76;
      const bgB = kind === "broadleaf" ? 40 : 36;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3]! < 8) {
          d[i] = bgR;
          d[i + 1] = bgG;
          d[i + 2] = bgB;
          d[i + 3] = 0;
        }
      }
      ctx.putImageData(img, 0, 0);
    }

    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = ClampToEdgeWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    return tex;
  };

  const canopyBroadleafTex = makeAlphaLeafCardTexture("broadleaf");
  const canopyCypressTex = makeAlphaLeafCardTexture("cypress");

  const applyTreeCanopyShader = (
    mat: MeshStandardMaterial,
    depthMat: MeshDepthMaterial,
    kind: "broadleaf" | "cypress",
  ): void => {
    const amp = kind === "broadleaf" ? 0.085 : 0.065;
    const windAmpUniform = { value: amp };
    const windSnippet = `
      vec4 _treeInstWp = vec4(0.0, 0.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        _treeInstWp = instanceMatrix * _treeInstWp;
      #endif
      vec3 _treeWorldOrigin = (modelMatrix * _treeInstWp).xyz;
      float _windWeight = smoothstep(0.55, 3.6, transformed.y);
      float _windPhase = uTime * 1.65 + _treeWorldOrigin.x * 0.17 + _treeWorldOrigin.z * 0.13 + transformed.y * 0.45;
      transformed.x += sin(_windPhase) * uCanopyWindAmp * _windWeight;
      transformed.z += cos(_windPhase * 0.82 + 1.1) * (uCanopyWindAmp * 0.78) * _windWeight;
    `;

    // Sprint 6 (F6): Canopy wind amplitude is a uniform so broadleaf & cypress share one program key!
    mat.customProgramCacheKey = () => "eridu_vice_city_tree_canopy_v4";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uCanopyWindAmp = windAmpUniform;
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
      shader.uniforms.uStageTreeCol = stageUniforms.uStageTreeCol;
      shader.uniforms.uStageTreeMix = stageUniforms.uStageTreeMix;
      shader.uniforms.uSunDir = clouds.uSunDir;
      shader.uniforms.uSunColor = { value: new Color(0xffdfa2) };
      shader.uniforms.uEraNight = eraNightUniform;
      shader.vertexShader =
        `uniform float uTime;\nuniform float uCanopyWindAmp;\nvarying vec3 vEriduWorldPos;\nvarying float vLocalY;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          ${windSnippet}
          vLocalY = transformed.y;
          vec4 _eriduTreeWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            _eriduTreeWp = instanceMatrix * _eriduTreeWp;
          #endif
          vEriduWorldPos = (modelMatrix * _eriduTreeWp).xyz;
          `,
        );
      const fShader =
        `uniform float uWhiteout;\nuniform float uStageWhiteout;\nuniform vec3 uStageTreeCol;\nuniform float uStageTreeMix;\nuniform vec3 uSunColor;\nuniform float uEraNight;\nvarying vec3 vEriduWorldPos;\nvarying float vLocalY;\n` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            float _effTreeW = max(uWhiteout, uStageWhiteout);
            if (_effTreeW > 0.004) {
              diffuseColor.rgb = mix(diffuseColor.rgb, uStageTreeCol, _effTreeW * uStageTreeMix);
            } else {
              // Caesar V Secret #10: vertical crown height AO
              diffuseColor.rgb *= mix(0.72, 1.10, smoothstep(0.5, 4.0, vLocalY));
              // The crowns darken with the meadow they stand on.
              diffuseColor.rgb *= mix(vec3(1.0), vec3(0.34, 0.35, 0.40), smoothstep(0.0, 0.6, uEraNight));
            }
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            float _effTreeEmissW = max(uWhiteout, uStageWhiteout);
            if (_effTreeEmissW < 0.99) {
              // Caesar V Secret #10: directional sun-backlit wrap subsurface translucency + soft crown sky lift
              vec3 _tvDir = normalize(cameraPosition - vEriduWorldPos);
              float _wrapSss = pow(clamp(dot(_tvDir, -normalize(uSunDir)), 0.0, 1.0), 3.0) * 0.28;
              totalEmissiveRadiance += diffuseColor.rgb * (0.10 + _wrapSss * uSunColor) * (1.0 - _effTreeEmissW)
                * (1.0 - 0.85 * smoothstep(0.0, 0.36, uEraNight)); // At dusk a crown is dark, not lit from inside.
            }
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, fShader);
    };

    // Matching wind-synced dappled shadow depth material!
    depthMat.customProgramCacheKey = () => "eridu_vice_city_tree_depth_v2";
    depthMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uCanopyWindAmp = windAmpUniform;
      shader.vertexShader =
        `uniform float uTime;\nuniform float uCanopyWindAmp;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          ${windSnippet}
          `,
        );
    };
  };

  const treeCanopyBroadleafMat = new MeshStandardMaterial({
    map: canopyBroadleafTex,
    color: new Color(0xffffff),
    vertexColors: true,
    alphaTest: 0.42,
    side: DoubleSide,
    roughness: 0.84,
    metalness: 0.0,
    envMap,
    envMapIntensity: 0.36,
  });
  const treeCanopyBroadleafDepthMat = new MeshDepthMaterial({
    depthPacking: RGBADepthPacking,
    map: canopyBroadleafTex,
    alphaTest: 0.42,
    side: DoubleSide,
  });
  applyTreeCanopyShader(treeCanopyBroadleafMat, treeCanopyBroadleafDepthMat, "broadleaf");

  const treeCanopyCypressMat = new MeshStandardMaterial({
    map: canopyCypressTex,
    color: new Color(0xffffff),
    vertexColors: true,
    alphaTest: 0.42,
    side: DoubleSide,
    roughness: 0.84,
    metalness: 0.0,
    envMap,
    envMapIntensity: 0.36,
  });
  const treeCanopyCypressDepthMat = new MeshDepthMaterial({
    depthPacking: RGBADepthPacking,
    map: canopyCypressTex,
    alphaTest: 0.42,
    side: DoubleSide,
  });
  applyTreeCanopyShader(treeCanopyCypressMat, treeCanopyCypressDepthMat, "cypress");

  // Materials (vertexColors=false by default so InstancedMesh.setColorAt works seamlessly without requiring vertex colors!)
  const applyOrganicGroundShader = (
    mat: MeshStandardMaterial,
    worldScale: number,
    _infoHex: number,
    infoRoughness = 0.95,
    ochreMix = 0.24,
    surfaceKind: "ground" | "parcel" = "ground",
  ): void => {
    markStageCovered(mat, surfaceKind === "parcel" ? "parcel" : "terrain");
    // Program Diet: `uWorldScale`, `uStageGroundCol`, `uOchreMix` are uniforms -> 1 shared organic ground program!
    const key = `eridu_organic_ground_v5_stage`;
    const plateUniform = surfaceKind === "parcel" ? stageUniforms.uStageParcelCol : stageUniforms.uStageGroundCol;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uLattice = { value: lattice };
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uOchreMix = { value: ochreMix };
      shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
      shader.uniforms.uStageGroundCol = plateUniform;
      shader.vertexShader =
        "uniform float uWorldScale;\nvarying vec3 vOrgPos;\n" +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          `
          #include <uv_vertex>
          vec4 wOrgLocal = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wOrgLocal = instanceMatrix * wOrgLocal;
          #endif
          vOrgPos = (modelMatrix * wOrgLocal).xyz;
          vec2 wOrgUv = vOrgPos.xz * uWorldScale;
          #ifdef USE_MAP
            vMapUv = wOrgUv;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = wOrgUv;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = wOrgUv;
          #endif
          `,
        );
      shader.fragmentShader =
        "uniform float uWhiteout;\nuniform float uStageWhiteout;\nuniform vec3 uStageGroundCol;\nuniform sampler2D uLattice;\nuniform float uInfoRough;\nuniform float uOchreMix;\nvarying vec3 vOrgPos;\nfloat orgNoise(vec2 p){vec2 f=fract(p);vec2 uv=floor(p)+f*f*(3.-2.*f)+256.5;return texture2D(uLattice,uv/512.).r;}\n" +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            vec2 gp = vOrgPos.xz;
            float nMacro = orgNoise(gp * 0.022 + vec2(3.1, -7.4));
            float nMed = orgNoise(gp * 0.085 + vec2(-5.2, 4.9));
            float nFine = orgNoise(gp * 0.28 + vec2(nMed * 1.4, -nMacro * 1.2));
            float dry = smoothstep(0.32, 0.78, nMacro * 0.58 + nMed * 0.42);
            float tuft = (nFine - 0.5) * 0.14;
            vec3 oliveMeadow = vec3(0.84, 0.88, 0.72);
            vec3 dryStraw = vec3(1.16, 1.04, 0.76);
            vec3 sunlitEarth = vec3(1.06, 0.90, 0.68);
            float earthPatch = smoothstep(0.56, 0.84, orgNoise(gp * 0.042 + vec2(-9.3, 6.1)) * 0.65 + nMed * 0.35);
            vec3 orgTint = mix(oliveMeadow, dryStraw, dry);
            orgTint = mix(orgTint, sunlitEarth, earthPatch * 0.42);
            orgTint = mix(vec3(1.0), orgTint, uOchreMix) + vec3(tuft * 0.85, tuft * 0.78, tuft * 0.55);
            float _effOrgW = max(uWhiteout, uStageWhiteout);
            diffuseColor.rgb = mix(diffuseColor.rgb * orgTint, uStageGroundCol, _effOrgW);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            float _rBreak = (orgNoise(vOrgPos.xz * 0.085 + vec2(-5.2, 4.9)) - 0.5) * 0.14
                          + (orgNoise(vOrgPos.xz * 0.28 + vec2(3.7, -2.1)) - 0.5) * 0.08;
            float _rVar = clamp(roughnessFactor + _rBreak, 0.78, 0.98);
            roughnessFactor = mix(_rVar, uInfoRough, max(uWhiteout, uStageWhiteout));
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, shader.fragmentShader);
    };
  };

  const valleyTerrainMat = new MeshStandardMaterial({
    map: meadow.albedo,
    normalMap: meadow.normal,
    normalScale: new Vector2(0.75, 0.75),
    roughnessMap: whiteLinearTex,
    roughness: 0.94,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.42,
  });
  applyOrganicGroundShader(valleyTerrainMat, 0.055, 0xd7dce0, 0.96, 0.45);

  // Vertex-colored painterly Caesar III/IV meadow, countryside glades & limestone mountain ridges:
  // Multi-octave domain-warped stochastic sampling + warm atmospheric horizon haze (ZERO diagonal tiling, ZERO contour banding!).
  const meadowTerrainMat = new MeshStandardMaterial({
    map: strataMicro.albedo,
    normalMap: strataMicro.normal,
    normalScale: new Vector2(0.18, 0.18),
    roughnessMap: whiteLinearTex,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.4,
  });
  const terrainInfoCol = new Color(0xd7dce0);
  // Warm golden-apricot Mediterranean atmospheric horizon haze + Round 36 procedural countryside & era-grade uniforms!
  const horizonHazeUniform = { value: new Color(0xf2d2ad) };
  const cityRadiusUniform = { value: 132.0 };
  const eraWarmthUniform = { value: 0.0 };
  const eraNightUniform = { value: 0.0 };
  const eraCopperUniform = { value: 0.0 };
  const eraOvercastUniform = { value: 0.0 };
  meadowTerrainMat.userData.uHorizonHazeCol = horizonHazeUniform;
  const shade=woodlandShade();
  meadowTerrainMat.userData.woodland=shade;
  meadowTerrainMat.userData.uCityRadius = cityRadiusUniform;
  meadowTerrainMat.userData.uEraWarmth = eraWarmthUniform;
  meadowTerrainMat.userData.uEraNight = eraNightUniform;
  meadowTerrainMat.userData.uEraCopper = eraCopperUniform;
  meadowTerrainMat.userData.uEraOvercast = eraOvercastUniform;
  markStageCovered(meadowTerrainMat, "terrain");
  meadowTerrainMat.customProgramCacheKey = () => "eridu_valley_terrain_v16_stage_plate";
  meadowTerrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uLattice={value:lattice};
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
    shader.uniforms.uStageGroundCol = stageUniforms.uStageGroundCol;
    shader.uniforms.uInfoTerCol = stageUniforms.uStageGroundCol;
    shader.uniforms.uHorizonHazeCol = horizonHazeUniform;
    shader.uniforms.uCityRadius = cityRadiusUniform;
    shader.uniforms.uGroveShade={value:shade.texture};
    shader.uniforms.uGroveSpan=shade.span;
    shader.uniforms.uEraWarmth = eraWarmthUniform;
    shader.uniforms.uEraNight = eraNightUniform;
    shader.uniforms.uEraCopper = eraCopperUniform;
    shader.uniforms.uEraOvercast = eraOvercastUniform;
    shader.uniforms.uSunDir = clouds.uSunDir;
    shader.uniforms.uCoastalMode = coastUniforms.uCoastalMode;
    shader.uniforms.uCoastSeafrontZ = coastUniforms.uCoastSeafrontZ;
    shader.uniforms.uCoastEastX = coastUniforms.uCoastEastX;
    shader.vertexShader =
      "uniform float uWhiteout;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\nvarying float vCamDist;\n" +
      shader.vertexShader
        .replace(
          "#include <uv_vertex>",
          `
          #include <uv_vertex>
          vec3 wTerPos = (modelMatrix * vec4(position, 1.0)).xyz;
          vTerrainWorldPos = wTerPos;
          vTerrainWorldNormal = normalize(mat3(modelMatrix) * normal);
          vCamDist = length((modelViewMatrix * vec4(position, 1.0)).xyz);
          vec2 baseTerUv = wTerPos.xz * 0.025;
          #ifdef USE_MAP
            vMapUv = baseTerUv;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = baseTerUv;
          #endif
          `,
        )
        .replace(
          "#include <color_vertex>",
          `
          #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
            vColor = vec4( 1.0 );
          #endif
          #ifdef USE_COLOR_ALPHA
            float aoLumA = dot(color.rgb, vec3(0.299, 0.587, 0.114)) * 0.24 + 0.76;
            vColor *= vec4(mix(color.rgb, vec3(0.918, 0.925, 0.933) * aoLumA, uWhiteout), color.a);
          #elif defined( USE_COLOR )
            float aoLum = dot(color.rgb, vec3(0.299, 0.587, 0.114)) * 0.24 + 0.76;
            vColor.rgb *= mix(color.rgb, vec3(0.918, 0.925, 0.933) * aoLum, uWhiteout);
          #endif
          `,
        );
    const fTerShader =
      `uniform float uWhiteout;
uniform vec3 uInfoTerCol;
uniform vec3 uHorizonHazeCol;
uniform float uCityRadius;
uniform sampler2D uGroveShade;
uniform float uGroveSpan;
uniform float uEraWarmth;
uniform float uEraNight;
uniform float uEraCopper;
uniform float uEraOvercast;
uniform float uCoastalMode;
uniform float uCoastSeafrontZ;
uniform float uCoastEastX;
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;
varying float vCamDist;
float eriduHash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
uniform sampler2D uLattice;
float eriduVNoise(vec2 p) {
  vec2 f=fract(p);
  vec2 uv=floor(p)+f*f*(3.-2.*f)+256.5;
  return texture2D(uLattice,uv/512.).r;
}
float eriduFbm2(vec2 p) {
  float v = 0.62 * eriduVNoise(p);
  p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.07 + vec2(17.3, -11.9);
  v += 0.38 * eriduVNoise(p);
  return v;
}
float eriduRidge2(vec2 p) {
  float n1 = 1.0 - abs(eriduVNoise(p) * 2.0 - 1.0);
  p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.13 + vec2(-13.1, 9.7);
  float n2 = 1.0 - abs(eriduVNoise(p) * 2.0 - 1.0);
  return n1 * n1 * 0.62 + n2 * n2 * 0.38;
}
` +
      shader.fragmentShader
        .replace(
          "#include <fog_pars_fragment>",
          `
          #include <fog_pars_fragment>
          // The air in front of the land at height y. The flats take the haze of the land with a trace of the horizon.
          // A ridge takes a cooler share of it, half as bright, so it reads as a hill against the sunset.
          vec3 eriduRidgeHaze(float y) {
            vec3 land = uHorizonHazeCol;
            #ifdef USE_FOG
              land = fogColor;
            #endif
            float ridge = smoothstep(12.0, 60.0, y);
            vec3 slope = mix(uHorizonHazeCol, land, 0.80);
            slope = mix(vec3(dot(slope, vec3(0.2126, 0.7152, 0.0722))), slope, 0.80) * vec3(0.48, 0.52, 0.60);
            return mix(mix(uHorizonHazeCol, land, 0.85), slope, ridge);
          }
          `,
        )
        .replace(
          "#include <map_fragment>",
          `
          // The two warp samples and the UV transforms serve both the
          // pigment and the relief. Mountain relief persists past the
          // point where the pigment is completely faded out.
          #if defined(USE_MAP) || defined(USE_NORMALMAP_TANGENTSPACE)
            vec2 wp = vTerrainWorldPos.xz;
            float nMapA = eriduVNoise(wp * 0.0085 + vec2(3.7, -5.1));
            float nMapB = eriduVNoise(wp * 0.0085 + vec2(-9.2, 6.4));
            vec2 warp = vec2(nMapA, nMapB) - 0.5;
            vec2 uvA = (mat2(0.8910, 0.4540, -0.4540, 0.8910) * (wp + warp * 34.0)) * 0.029;
            vec2 uvB = (mat2(-0.4848, 0.8746, -0.8746, -0.4848) * (wp - warp * 26.0)) * 0.0135;
            float tBlendMap = smoothstep(0.22, 0.78, 0.5 * (nMapA + nMapB));
          #endif
          #ifdef USE_MAP
            float macroFade = smoothstep(145.0, 290.0, vCamDist);
            vec4 terrMapMixed = vec4(0.95, 0.95, 0.95, 1.0);
            if (macroFade < 0.96 && uWhiteout < 0.98) {
              terrMapMixed = mix(texture2D( map, uvA ), texture2D( map, uvB ), tBlendMap);
              terrMapMixed.rgb = mix(terrMapMixed.rgb, vec3(0.95), macroFade * 0.78);
              terrMapMixed.rgb = mix(terrMapMixed.rgb, vec3(0.96), uWhiteout);
            } else {
              terrMapMixed.rgb = mix(vec3(0.95), vec3(0.96), uWhiteout);
            }
            diffuseColor *= terrMapMixed;
          #endif
          `,
        )
        .replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          vec2 tp = vTerrainWorldPos.xz;
          float macroColorFade = smoothstep(145.0, 290.0, vCamDist);
          // Share 2 clean 2-octave FBM samples across valley meadow, greenbelt & field-boundary warp (~80% fewer hashes/pixel!)
          float fbmBroad = eriduFbm2(tp * 0.0046 + vec2(1.7, 4.3));
          float fbmMed = eriduFbm2(tp * 0.0145 + vec2(-6.1, 2.9));
          float fbmCross = eriduVNoise(tp * 0.0072 + vec2(9.1, -4.3));
          float fbmTuft = eriduVNoise(tp * 0.068 + vec2(fbmMed * 2.1, -fbmCross * 1.8));
          float meadowDetailKeep = 1.0 - macroColorFade * 0.55;
          float glade = clamp(0.50 * fbmBroad + 0.36 * fbmMed + 0.14 * fbmTuft * meadowDetailKeep, 0.0, 1.0);
          float meadowZone = 1.0 - smoothstep(4.5, 24.0, max(0.0, vTerrainWorldPos.y));
          // Natural sunlit Mesopotamian olive-meadow sage & golden-hay glades (desaturated away from harsh neon green!)
          vec3 cloverShift = vec3(0.86, 0.90, 0.74);
          vec3 sunlitShift = vec3(1.16, 1.05, 0.80);
          vec3 painterlyTint = mix(cloverShift, sunlitShift, smoothstep(0.20, 0.78, glade));

          // C6-AT-1: Painterly sunlit golden-straw patches, lush clover hollows, warm sandy-loam verges & delicate wildflowers
          // across unbuilt early/live city blocks & pastures (eliminates flat billiard-table green felt at 0 extra draw calls!)
          float innerFlatMask = (1.0 - smoothstep(1.2, 3.5, abs(vTerrainWorldPos.y))) * meadowZone;
          float strawPatch = smoothstep(0.46, 0.78, 0.50 * fbmMed + 0.34 * fbmCross + 0.16 * fbmTuft) * innerFlatMask;
          float cloverPocket = smoothstep(0.26, 0.62, 1.0 - fbmMed) * smoothstep(0.32, 0.72, fbmTuft) * innerFlatMask;
          float loamPatch = smoothstep(0.60, 0.84, fbmCross * 0.62 + fbmTuft * 0.38) * innerFlatMask;
          painterlyTint = mix(painterlyTint, vec3(1.18, 1.07, 0.77), strawPatch * 0.32 * meadowDetailKeep);
          painterlyTint = mix(painterlyTint, vec3(0.82, 0.89, 0.70), cloverPocket * 0.26 * meadowDetailKeep);
          painterlyTint = mix(painterlyTint, vec3(1.13, 0.98, 0.72), loamPatch * 0.28 * meadowDetailKeep);

          // Soft warm sunlit harvest meadows in outer valley ring
          float radialDist = length(tp);
          float outskirtDist = smoothstep(88.0, 165.0, radialDist);
          float flatOutskirt = (1.0 - smoothstep(1.2, 3.5, abs(vTerrainWorldPos.y))) * outskirtDist;
          float soilMask = smoothstep(0.52, 0.76, fbmCross) * flatOutskirt;
          vec3 warmMeadowLoam = vec3(1.07, 0.96, 0.75);
          painterlyTint = mix(painterlyTint, warmMeadowLoam, soilMask * 0.34);

          // Delicate close/mid-altitude Mediterranean wildflower & dry-seed dabs in sunlit meadow clearings
          float wfNearFade = (1.0 - smoothstep(85.0, 215.0, vCamDist)) * innerFlatMask * (1.0 - uWhiteout);
          if (wfNearFade > 0.01) {
            vec2 wfCell = floor(tp * 0.92 + vec2(fbmMed * 0.8, fbmCross * 0.8));
            float wfRoll = eriduHash21(wfCell);
            float wfMask = smoothstep(0.958, 0.990, wfRoll) * smoothstep(0.40, 0.78, fbmTuft) * wfNearFade;
            vec3 wfCol = fract(wfRoll * 73.1) > 0.42 ? vec3(1.26, 1.18, 0.86) : vec3(1.22, 0.96, 0.68);
            painterlyTint = mix(painterlyTint, wfCol, wfMask * 0.58);
          }

          // Sculpted Zagros / Mediterranean Mountain Geological Shader (strictly active for y > 1.5; ZERO impact on flat valley floor or whiteout!)
          float mtnMask = smoothstep(1.5, 18.0, vTerrainWorldPos.y) * (1.0 - uWhiteout);
          vec3 finalTint = mix(vec3(1.0), painterlyTint, meadowZone);
          vec3 litBase = diffuseColor.rgb * finalTint;
          // Gently desaturate valley grass toward warm sunlit olive-meadow green so golden-hour stone buildings & roads stay hero!
          float valleyGrassLum = dot(litBase, vec3(0.32, 0.56, 0.12));
          litBase = mix(litBase, vec3(valleyGrassLum) * vec3(1.05, 1.00, 0.82), meadowZone * 0.30 * (1.0 - uWhiteout));

          if (mtnMask > 0.004) {
            vec3 mtnN = normalize(vTerrainWorldNormal + vec3(0.0, 0.0001, 0.0));
            float mtnFlat = clamp(mtnN.y, 0.0, 1.0);
            float mtnSlope = 1.0 - mtnFlat;
            float mtnSunAspect = dot(mtnN, normalize(uSunDir));
            float rockMacro = eriduFbm2(tp * 0.0082 + vec2(vTerrainWorldPos.y * 0.012, -vTerrainWorldPos.y * 0.010));
            float rockRidge = eriduRidge2(tp * 0.0135 + vec2(rockMacro * 1.6, -fbmMed * 1.4));

            // Tilted sedimentary limestone & basalt geological stratification bands
            float strataWarp = rockMacro * 16.0 + fbmBroad * 9.0;
            float strataY = vTerrainWorldPos.y * 0.24 + strataWarp + dot(tp, vec2(0.006, -0.004));
            float strataBand = 0.5 + 0.5 * sin(strataY);
            float strataFine = 0.5 + 0.5 * sin(strataY * 2.7 + rockRidge * 2.4);
            float strataMod = mix(0.76, 1.14, smoothstep(0.18, 0.82, strataBand * 0.65 + strataFine * 0.35));

            // 1. Lush Mediterranean cypress/olive foothill forest skirt (y = 1.5..56u on gentler slopes)
            float forestTop = 44.0 + (rockMacro - 0.5) * 28.0 + (fbmBroad - 0.5) * 18.0;
            float foothillForestMask = (1.0 - smoothstep(14.0, forestTop, vTerrainWorldPos.y)) * (1.0 - smoothstep(0.24, 0.50, mtnSlope));
            vec3 forestDeep = vec3(0.068, 0.118, 0.044);
            vec3 forestSunlit = vec3(0.165, 0.215, 0.078);
            vec3 forestCol = mix(forestDeep, forestSunlit, smoothstep(0.22, 0.78, fbmMed * 0.55 + rockRidge * 0.45));

            // 2. Warm sun-baked Zagros ochre-sandstone & weathered limestone scree slopes
            vec3 ochreScree = vec3(0.36, 0.26, 0.165);
            vec3 warmLimestone = vec3(0.52, 0.43, 0.31);
            vec3 screeCol = mix(ochreScree, warmLimestone, smoothstep(0.20, 0.82, rockMacro * 0.55 + strataBand * 0.45)) * strataMod;

            // 3. Exposed dark slate-basalt steep cliff escarpments
            float cliffMask = smoothstep(0.24, 0.54, mtnSlope + (rockRidge - 0.5) * 0.22) * smoothstep(8.0, 34.0, vTerrainWorldPos.y);
            vec3 darkBasalt = vec3(0.145, 0.160, 0.190);
            vec3 ironSlate = vec3(0.265, 0.235, 0.215);
            vec3 cliffCol = mix(darkBasalt, ironSlate, smoothstep(0.25, 0.78, strataBand * 0.60 + rockRidge * 0.40)) * mix(0.84, 1.12, strataFine);

            // 4. Deep cool indigo-slate shadowed ravines & sheltered gullies
            float ravineMask = smoothstep(0.52, 0.88, (1.0 - rockRidge) * 0.65 + (1.0 - smoothstep(-0.35, 0.45, mtnSunAspect)) * 0.45) * smoothstep(12.0, 52.0, vTerrainWorldPos.y);
            vec3 ravineCol = vec3(0.115, 0.148, 0.208);

            // 5. Restrained crisp alpine snow accents ONLY on the highest peaks & sheltered upper ledges (y > 142u — never bleaching flanks!)
            float snowElev = smoothstep(142.0, 198.0, vTerrainWorldPos.y + (rockMacro - 0.45) * 26.0 + (rockRidge - 0.5) * 14.0);
            float snowLedge = smoothstep(0.32, 0.68, mtnFlat + strataFine * 0.14);
            float snowMask = snowElev * snowLedge;
            vec3 snowCol = mix(vec3(0.76, 0.82, 0.90), vec3(0.98, 0.96, 0.92), smoothstep(-0.1, 0.65, mtnSunAspect));

            vec3 geoCol = mix(screeCol, cliffCol, cliffMask);
            geoCol = mix(geoCol, forestCol, foothillForestMask * 0.88);
            geoCol = mix(geoCol, ravineCol, ravineMask * 0.48);
            // Warm sunlit limestone crest accent on sun-facing mid/high ridges
            geoCol *= mix(vec3(0.84, 0.88, 0.98), vec3(1.14, 1.05, 0.92), smoothstep(-0.45, 0.70, mtnSunAspect));
            geoCol = mix(geoCol, snowCol, snowMask * 0.86);

            // Harmonize with sculpted vertex-color biome palette while eliminating flat beige wash
            vec3 blendedMtn = mix(litBase * mix(0.72, 1.05, strataMod), geoCol, 0.72);
            litBase = mix(litBase, blendedMtn, mtnMask);
          }

          // Multi-octave organic boundary warp (±36u — ZERO elliptical lawn moat!) reusing shared noise!
          float edgeOrganicWarp = (fbmCross - 0.5) * 52.0 + (fbmMed - 0.5) * 20.0;
          float organicDist = radialDist + edgeOrganicWarp;
          float agroRadial = smoothstep(uCityRadius - 24.0, uCityRadius + 6.0, organicDist) * (1.0 - smoothstep(1.2 * uCityRadius, 1.8 * uCityRadius, radialDist));
          float agroElev = 1.0 - smoothstep(3.5, 13.5, max(0.0, vTerrainWorldPos.y));
          float estateCluster = smoothstep(0.14, 0.46, fbmBroad);
          float agroMask = agroRadial * agroElev * (0.74 + 0.26 * estateCluster) * (1.0 - uWhiteout);

          // Soft peri-urban grazing-meadow feathering (warm olive pasture, golden hay & sunlit loam) bridging outer cottages directly into valley farmland!
          float greenbeltRing = smoothstep(uCityRadius - 42.0, uCityRadius - 4.0, organicDist) * (1.0 - agroMask * 0.72) * agroElev * (1.0 - uWhiteout);
          if (greenbeltRing > 0.005) {
            vec3 hayMeadow = vec3(0.42, 0.34, 0.11);
            vec3 olivePasture = vec3(0.145, 0.172, 0.072);
            vec3 warmLoam = vec3(0.34, 0.22, 0.088);
            vec3 beltCol = mix(olivePasture, hayMeadow, smoothstep(0.24, 0.72, 0.58 * fbmMed + 0.42 * fbmCross));
            beltCol = mix(beltCol, warmLoam, smoothstep(0.56, 0.80, fbmBroad) * 0.52);
            litBase = mix(litBase, beltCol, greenbeltRing * 0.74);
          }

          if (agroMask > 0.005) {
            // Hand-surveyed ~18deg rotated field grid with gentle organic curvature & natural 2-way parcel subdivision
            vec2 fWarp = vec2(fbmBroad - 0.5, fbmCross - 0.5) * 14.0;
            vec2 rotP = mat2(0.951, -0.309, 0.309, 0.951) * (tp + fWarp);
            vec2 gridScale = vec2(66.0, 50.0);
            vec2 pCell = floor(rotP / gridScale);
            vec2 pLocal = fract(rotP / gridScale);
            float splitRoll = eriduHash21(pCell + vec2(11.7, 3.3));
            vec2 subId = pCell * 2.0;
            vec2 subUv = pLocal;
            float longAxisX = 1.0;
            if (splitRoll < 0.35) {
              float halfX = step(0.5, pLocal.x);
              subId.x += halfX;
              subUv.x = fract(pLocal.x * 2.0);
              longAxisX = 0.0;
            } else if (splitRoll < 0.70) {
              float halfY = step(0.5, pLocal.y);
              subId.y += halfY;
              subUv.y = fract(pLocal.y * 2.0);
              longAxisX = 1.0;
            }
            float cropRoll = eriduHash21(subId * 1.37 + vec2(4.1, -7.3));
            float shadeRoll = eriduHash21(subId * 2.11 + vec2(-9.4, 5.8));
            // Exact linear-space Mediterranean palette (golden harvest wheat, warm terracotta-ochre plowed earth, olive-sage orchards & pastures!)
            vec3 wheatCol = mix(vec3(0.54, 0.36, 0.068), vec3(0.68, 0.48, 0.115), shadeRoll);
            vec3 plowedCol = mix(vec3(0.28, 0.135, 0.044), vec3(0.38, 0.195, 0.068), shadeRoll);
            vec3 orchardCol = mix(vec3(0.095, 0.185, 0.038), vec3(0.145, 0.245, 0.054), shadeRoll);
            vec3 pastureCol = mix(vec3(0.165, 0.275, 0.062), vec3(0.225, 0.315, 0.075), shadeRoll);
            vec3 fieldCol = cropRoll < 0.36 ? wheatCol : (cropRoll < 0.62 ? plowedCol : (cropRoll < 0.84 ? orchardCol : pastureCol));
            // Anti-aliased harvest-row / furrow striping & planted olive-tree canopy stipple
            float stripeFade = 1.0 - smoothstep(260.0, 560.0, vCamDist);
            float furrowCoord = mix(subUv.x, subUv.y, longAxisX);
            float furrowWave = sin(furrowCoord * 44.0) * 0.5 + 0.5;
            if (cropRoll < 0.62) {
              float amp = (cropRoll < 0.36 ? 0.11 : 0.15) * stripeFade;
              fieldCol *= (1.0 - amp) + (2.0 * amp) * furrowWave;
            } else if (cropRoll < 0.84) {
              float treeDot = (sin(subUv.x * 26.0) * 0.5 + 0.5) * (sin(subUv.y * 26.0) * 0.5 + 0.5);
              fieldCol *= 0.88 + 0.24 * treeDot * stripeFade;
            }
            // Subtle sunlit cloud/soil variation across parcels so no two fields look flat
            fieldCol *= 0.90 + 0.20 * fbmBroad;
            // Crisp thin cypress hedgerow & dry-stone border separating adjacent fields
            float edgeDist = min(min(subUv.x, 1.0 - subUv.x), min(subUv.y, 1.0 - subUv.y));
            float borderMask = 1.0 - smoothstep(0.016, 0.048, edgeDist);
            vec3 hedgeCol = mix(vec3(0.048, 0.072, 0.022), vec3(0.24, 0.20, 0.13), step(0.65, shadeRoll));
            fieldCol = mix(fieldCol, hedgeCol, borderMask * 0.78);
            litBase = mix(litBase, fieldCol, agroMask * 0.86);
          }

          // Round 36 (Opus P2 + Sol Visual Note): Era atmosphere grading on valley & far-field terrain!
          // 1. D250 Golden-Hour Sunset warmth (eliminates far-field olive cast -> warm golden-apricot everywhere!)
          if (uEraWarmth > 0.001) {
            litBase *= mix(vec3(1.0), vec3(1.12, 0.96, 0.82), uEraWarmth * 0.78);
          }
          // 2. Decelerating warm copper-ochre steady dusk
          if (uEraCopper > 0.001) {
            litBase *= mix(vec3(1.0), vec3(1.12, 0.92, 0.74), uEraCopper * 0.58);
          }
          // 3. Stalled subdued overcast cool-twilight (immediate standstill mood at Neon D163!)
          if (uEraOvercast > 0.001) {
            float lumaO = dot(litBase, vec3(0.299, 0.587, 0.114));
            litBase = mix(litBase, vec3(lumaO) * vec3(0.66, 0.74, 0.88), uEraOvercast * 0.56);
          }
          // 4. Twilight: charcoal olive and slate, so the meadows stay dark grass and never turn violet.
          if (uEraNight > 0.001) {
            litBase *= mix(vec3(1.0), vec3(0.38, 0.44, 0.52), uEraNight * 0.90);
          }

          // Aerial perspective: the foothills stay crisp, and the far ridges cool toward the haze of the land. They never take
          // the glow of the horizon behind them, so a ridge always stands darker than a sunset sky.
          float midRidges = smoothstep(380.0, 920.0, radialDist);
          float farRidges = smoothstep(760.0, 1550.0, radialDist);
          float lowHorizonMask = 1.0 - smoothstep(28.0, 165.0, vTerrainWorldPos.y);
          vec3 aerial = eriduRidgeHaze(vTerrainWorldPos.y) * mix(vec3(0.94, 0.98, 1.04), vec3(1.0), lowHorizonMask);
          float _hazeInvW = 1.0 - max(uWhiteout, uStageWhiteout);
          float _litLuma = dot(litBase, vec3(0.2126, 0.7152, 0.0722));
          litBase = mix(litBase, vec3(_litLuma), farRidges * 0.06 * _hazeInvW);
          float hazeT = (midRidges * 0.18 + farRidges * 0.58) * _hazeInvW;
          litBase = mix(litBase, aerial, clamp(hazeT, 0.0, 0.62));
          // Secret #5b: Glossy dark wet-sand swash strip (y in [-0.6, +0.42], roughness ~0.24) gated strictly to the shoreline.
          float wetShoreDist = max(tp.y - uCoastSeafrontZ, tp.x - uCoastEastX);
          float wetShoreMask = smoothstep(-3.8, -0.6, wetShoreDist) * (1.0 - smoothstep(1.8, 5.2, wetShoreDist));
          float wetSandBand = uCoastalMode * wetShoreMask * (1.0 - smoothstep(-0.08, 0.42, vTerrainWorldPos.y)) * smoothstep(-0.75, -0.42, vTerrainWorldPos.y) * _hazeInvW;
          float swashNoise = eriduFbm2(tp * 0.14 + vec2(3.1, -5.7));
          float wetSandMask = wetSandBand * smoothstep(0.18, 0.82, 0.65 + (swashNoise - 0.5) * 0.85);
          vec3 wetSandCol = vec3(0.19, 0.15, 0.105);
          litBase = mix(litBase, wetSandCol, wetSandMask * 0.78);
          float _effTerPlateW = max(uWhiteout, uStageWhiteout);
          diffuseColor.rgb = mix(litBase, uStageGroundCol, _effTerPlateW);
          `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          #ifdef USE_NORMALMAP_OBJECTSPACE
            normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
            #ifdef FLIP_SIDED
              normal = - normal;
            #endif
            #ifdef DOUBLE_SIDED
              normal = normal * faceDirection;
            #endif
            normal = normalize( normalMatrix * normal );
          #elif defined( USE_NORMALMAP_TANGENTSPACE )
            float macroNormFade = smoothstep(145.0, 290.0, vCamDist);
            float mtnKeep = smoothstep(10.0, 42.0, max(0.0, vTerrainWorldPos.y));
            float distNormalKeep = mix(1.0 - macroNormFade * 0.82, 1.0 - macroNormFade * 0.35, mtnKeep);
            float _effTerW = max(uWhiteout, uStageWhiteout);
            if (distNormalKeep > 0.14 && _effTerW < 0.98) {
              vec3 mapNA = texture2D( normalMap, uvA ).xyz * 2.0 - 1.0;
              vec3 mapNB = texture2D( normalMap, uvB ).xyz * 2.0 - 1.0;
              vec2 mapNB_rot = mat2(0.0698, -0.9976, 0.9976, 0.0698) * mapNB.xy;
              vec3 mapN = vec3(mix(mapNA.xy, mapNB_rot, tBlendMap), mix(mapNA.z, mapNB.z, tBlendMap));
              #if defined( USE_PACKED_NORMALMAP )
                mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
              #endif
              mapN.xy *= normalScale * distNormalKeep * (1.0 - _effTerW * 0.85);
              normal = normalize( tbn * mapN );
            }
          #elif defined( USE_BUMPMAP )
            normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
          #endif
          // Multi-scale craggy geological limestone/basalt facet & strata normal relief on mountain slopes & ridges (y > 1.5)
          float mtnNormMask = smoothstep(1.5, 18.0, vTerrainWorldPos.y) * (1.0 - max(uWhiteout, uStageWhiteout));
          if (mtnNormMask > 0.01) {
            vec3 mN = normalize(vTerrainWorldNormal + vec3(0.0, 0.0001, 0.0));
            float mSlope = 1.0 - clamp(mN.y, 0.0, 1.0);
            // 1. Macro angular ridge facets (bold sunlit vs shadowed rock planes visible from city overview!)
            vec2 rmP = vTerrainWorldPos.xz * 0.0085 + vec2(vTerrainWorldPos.y * 0.006, -vTerrainWorldPos.y * 0.005);
            float rm0 = eriduRidge2(rmP);
            float rm1 = eriduRidge2(rmP + vec2(0.08, 0.0));
            float rm2 = eriduRidge2(rmP + vec2(0.0, 0.08));
            // 2. Mid-scale craggy rock fracture micro-normals
            vec2 rfP = vTerrainWorldPos.xz * 0.028 + vec2(vTerrainWorldPos.y * 0.018, -vTerrainWorldPos.y * 0.014);
            float rf0 = eriduFbm2(rfP);
            float rf1 = eriduFbm2(rfP + vec2(0.16, 0.0));
            float rf2 = eriduFbm2(rfP + vec2(0.0, 0.16));
            // 3. Horizontal sedimentary cliff-strata ledge step relief on steeper rock faces
            float strataStep = cos(vTerrainWorldPos.y * 0.34 + rm0 * 3.2) * smoothstep(0.22, 0.58, mSlope) * 0.36;
            vec3 worldCragBump = vec3(
              (rm1 - rm0) * 3.4 + (rf1 - rf0) * 1.9,
              strataStep + (rm0 - 0.5) * 0.25,
              (rm2 - rm0) * 3.4 + (rf2 - rf0) * 1.9
            ) * mtnNormMask * (0.45 + 0.75 * mSlope);
            normal = normalize(normal + (viewMatrix * vec4(worldCragBump, 0.0)).xyz);
          }
          `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.24, wetSandMask * 0.90);
          roughnessFactor = mix(roughnessFactor, 0.96, max(uWhiteout, uStageWhiteout));
          `,
        );
    // Give the low, wooded side of each ridge a recognisable value
    // through the distance haze. Retain the local light and rock colour.
    shader.fragmentShader = injectDisableShadows(shader, "uniform float uStageWhiteout;\nuniform vec3 uStageGroundCol;\n" + fTerShader).replace(
      "#include <fog_fragment>",`
      #include <fog_fragment>
      vec2 groveUv=vTerrainWorldPos.xz/uGroveSpan+.5;
      float shade=texture2D(uGroveShade,groveUv).r;
      float bench=smoothstep(.15,4.,vTerrainWorldPos.y)*(1.-smoothstep(15.,43.,vTerrainWorldPos.y));
      float shadeAmount=(.46*shade+.17*bench)*(1.-.6*uWhiteout)*(1.-uStageWhiteout);
      gl_FragColor.rgb*=1.-shadeAmount*vec3(1.,.80,1.08);
      // #643: Fade outer terrain slab boundary seamlessly into atmospheric horizon haze (zero hard edge).
      float _edgeRadial = length(vTerrainWorldPos.xz);
      float _edgeFade = smoothstep(1180.0, 1660.0, _edgeRadial) * (1.0 - max(uWhiteout, uStageWhiteout));
      // Under a bright sun the far limestone would outshine the sky, so distance also takes light from a ridge.
      float _far = smoothstep(12.0, 60.0, vTerrainWorldPos.y) * smoothstep(600.0, 1300.0, _edgeRadial) * (1.0 - max(uWhiteout, uStageWhiteout));
      gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.60, 0.63, 0.70), _far * (1.0 - smoothstep(0.0, 0.30, uEraNight)));
      // The flats melt into the air. A ridge keeps some of its relief and settles into a darker silhouette.
      vec3 _edgeCol = eriduRidgeHaze(vTerrainWorldPos.y);
      _edgeFade *= 1.0 - 0.45 * smoothstep(12.0, 60.0, vTerrainWorldPos.y);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, _edgeCol, _edgeFade);`);
  };

  const hexGroundMat = new MeshStandardMaterial({
    map: meadow.albedo,
    normalMap: meadow.normal,
    normalScale: new Vector2(0.65, 0.65),
    roughnessMap: whiteLinearTex,
    color: new Color(0xd6dfc6),
    roughness: 0.93,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.42,
  });
  applyOrganicGroundShader(hexGroundMat, 0.095, 0xe4dac8, 0.95, 0.55, "parcel");

  const townEarthMat = new MeshStandardMaterial({
    map: archMicro.albedo,
    normalMap: archMicro.normal,
    normalScale: new Vector2(0.42, 0.42),
    roughnessMap: archMicro.roughness,
    color: new Color(0xcbb692),
    roughness: 0.92,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.36,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyStandardWhiteoutShader(townEarthMat, 0xe4dac8, 0.95, "parcel");

  const riverBankMat = new MeshStandardMaterial({
    map: riverBankPbr.albedo,
    normalMap: riverBankPbr.normal,
    normalScale: new Vector2(0.75, 0.75),
    roughnessMap: riverBankPbr.roughness,
    roughness: 0.94,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.36,
    polygonOffset: false,
    depthWrite: true,
  });
  applyStandardWhiteoutShader(riverBankMat, 0xd3d8dc, 0.95, "ground");

  // C3-AT-1: Warm Sun-Baked Honey-Travertine Quays & Bridge Piers with World-Space Waterline Moisture/Moss Patina
  // & Sunlit Dressed Coping-Stone Esplanade Borders (0 extra draw calls or textures; crisp whiteout bypass!).
  const quayWallMat = new MeshStandardMaterial({
    map: quayWallPbr.albedo,
    normalMap: quayWallPbr.normal,
    normalScale: new Vector2(1.05, 1.05),
    roughnessMap: quayWallPbr.roughness,
    roughness: 0.84,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.52,
    polygonOffset: false,
    depthWrite: true,
  });
  const quayInfoCol = new Color(0xdfe4e8);
  markStageCovered(quayWallMat, "landmark");
  quayWallMat.customProgramCacheKey = () => "eridu_quay_travertine_v4_stage";
  quayWallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uQuayInfoCol = { value: quayInfoCol };
    bindStageUniforms(shader, STAGE_CAP_LANDMARK, 0.0, "relief");
    shader.vertexShader =
      `${STAGE_FLATTEN_VERT_UNIFORMS_GLSL}varying vec3 vQuayWorldPos;\nvarying vec3 vQuayWorldNormal;\nvarying vec3 vEriduWorldNormal;\nvarying vec2 vQuayUv;\n` +
      shader.vertexShader
        .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${STAGE_FLATTEN_BEGINNORMAL_GLSL}`)
        .replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          ${STAGE_FLATTEN_BEGINVERTEX_GLSL}
          vec4 _qWp = vec4(transformed, 1.0);
          vec3 _qWn = objectNormal;
          #ifdef USE_INSTANCING
            _qWp = instanceMatrix * _qWp;
            _qWn = mat3(instanceMatrix) * _qWn;
          #endif
          vQuayWorldPos = (modelMatrix * _qWp).xyz;
          vQuayWorldNormal = normalize(mat3(modelMatrix) * _qWn);
          vEriduWorldNormal = vQuayWorldNormal;
          vQuayUv = uv;
          `,
        );
    const fQuayShader =
      `${STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL}uniform float uWhiteout;\nuniform vec3 uQuayInfoCol;\nvarying vec3 vQuayWorldPos;\nvarying vec3 vQuayWorldNormal;\nvarying vec3 vEriduWorldNormal;\nvarying vec2 vQuayUv;\n` +
      ERIDU_MICRO_DETAIL_GLSL +
      shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>\n${microDetailApplyGlsl({
            worldPos: "vQuayWorldPos", worldNormal: "vQuayWorldNormal", relief: "mapN",
            stone: "1.0", wet: "1.0", waterY: "-0.58",
          })}`,
        )
        .replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          vec3 _qN = normalize(vQuayWorldNormal + vec3(0.0, 0.0001, 0.0));
          float _qUpMask = smoothstep(0.55, 0.82, _qN.y);
          float _effQuayW = max(uWhiteout, uStageWhiteout);
          if (_effQuayW < 0.99) {
            float _qCity = 1.0 - _effQuayW;
            // Dual-scale world-space honey-travertine warmth variation (eliminates flat grey concrete strips!)
            float _qPatMacro = sin(vQuayWorldPos.z * 0.085 + cos(vQuayWorldPos.x * 0.11) * 1.4) * 0.055;
            float _qPatMicro = cos(vQuayWorldPos.z * 0.34 - vQuayWorldPos.x * 0.29 + vQuayWorldPos.y * 1.6) * 0.032;
            vec3 _qCol = diffuseColor.rgb * (1.0 + _qPatMacro + _qPatMicro);
            // Warm sunlit Mediterranean travertine tone boost on upper quay esplanade + dressed coping-stone borders
            float _qIsDeckH = 1.0 - smoothstep(0.06, 0.22, abs(vQuayWorldPos.y - 0.18));
            float _qEdgeV = min(fract(vQuayUv.y), 1.0 - fract(vQuayUv.y));
            float _qCopingBorder = (1.0 - smoothstep(0.115, 0.155, _qEdgeV)) * _qUpMask * _qIsDeckH;
            float _qCopingGroove = smoothstep(0.125, 0.145, _qEdgeV) * (1.0 - smoothstep(0.145, 0.165, _qEdgeV)) * _qUpMask * _qIsDeckH;
            _qCol *= mix(1.0, 1.06, _qUpMask);
            _qCol = mix(_qCol, _qCol * vec3(1.08, 1.06, 1.02), _qCopingBorder * 0.85);
            _qCol *= (1.0 - _qCopingGroove * 0.20);

            // True world-space waterline moisture & mossy river-algae patina on vertical quay walls & bridge piers (waterY = -0.58)
            float _qWaveH = sin(vQuayWorldPos.z * 0.42 + cos(vQuayWorldPos.x * 0.35) * 1.2) * 0.085 + cos(vQuayWorldPos.z * 1.15) * 0.035;
            float _qRelY = vQuayWorldPos.y + _qWaveH;
            float _qSideMask = 1.0 - _qUpMask;
            float _qWetMoss = (1.0 - smoothstep(-0.46, -0.06, _qRelY)) * _qSideMask;
            float _qDampBand = (1.0 - smoothstep(-0.22, 0.10, _qRelY)) * _qSideMask;
            float _qCrownLift = smoothstep(0.03, 0.17, vQuayWorldPos.y) * _qSideMask;
            float colony=.5+.5*sin(vQuayWorldPos.z*6.4+sin(vQuayWorldPos.z*1.65)*2.3+_qRelY*3.1);
            _qCol*=mix(1.,.51,_qDampBand);
            _qCol=mix(_qCol,mix(vec3(.048,.072,.036),vec3(.146,.173,.042),colony),_qWetMoss*.88);
            _qCol+=vec3(.09,.086,.057)*_qSideMask*(1.-smoothstep(.0,.038,abs(_qRelY+.36)));
            _qCol *= (1.0 + _qCrownLift * 0.10);

            diffuseColor.rgb = mix(diffuseColor.rgb, _qCol, _qCity);
          }
          if (_effQuayW > 0.004) {
            vec3 _qPlateCol = uStageBridgeCol * mix(0.88, 1.0, _qUpMask);
            diffuseColor.rgb = mix(diffuseColor.rgb, _qPlateCol, _effQuayW);
          }
          `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
          #include <roughnessmap_fragment>
          vec3 _qNr = normalize(vQuayWorldNormal + vec3(0.0, 0.0001, 0.0));
          float _qUpR = smoothstep(0.55, 0.82, _qNr.y);
          float _qWaveR = sin(vQuayWorldPos.z * 0.42 + cos(vQuayWorldPos.x * 0.35) * 1.2) * 0.085;
          float _qWetR = (1.0 - smoothstep(-0.42, -0.02, vQuayWorldPos.y + _qWaveR)) * (1.0 - _qUpR);
          float _qBaseR = mix(roughnessFactor, 0.28, _qWetR * 0.80);
          roughnessFactor = mix(_qBaseR, 0.94, max(uWhiteout, uStageWhiteout));
          `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
          #include <metalnessmap_fragment>
          metalnessFactor *= (1.0 - max(uWhiteout, uStageWhiteout));
          `,
        );
    shader.fragmentShader = injectDisableShadows(shader, fQuayShader);
  };

  // Craft River Water (`AT-1`): organic dual-scale current normals (zero diagonal corduroy stripes),
  // luminous Mediterranean jade-turquoise shallow bank absorption, rhythmic lacy quay-edge lap-foam & golden-hour Fresnel sky reflection!
  const riverWaterMat = new MeshStandardMaterial({
    color: new Color(0xffffff),
    normalMap: waterRippleNormal,
    normalScale: new Vector2(0.0, 0.0),
    roughness: 0.29,
    metalness: 0.015,
    envMap,
    envMapIntensity: 0.38,
    polygonOffset: false,
    depthWrite: true,
  });
  markStageCovered(riverWaterMat, "water");
  riverWaterMat.customProgramCacheKey = () => "eridu_river_water_v13_stage_porcelain";
  const waterShallowCol = new Color(0x4a877e);
  const waterMidCol = new Color(0x165169);
  const waterDeepCol = new Color(0x0b2d42);
  const waterQuayShadowCol = new Color(0x091f2a);
  const waterSkyZenithCol = new Color(0x4b86c6);
  const waterSkyHorizonCol = new Color(0xf8ca94);
  const waterCloudCol = new Color(0xfff3df);
  const waterSunCol = new Color(0xffe0a8);
  const waterSunDir = clouds.uSunDir.value;
  const waterSunGlintStrength = { value: 0.96 };
  const waterFoamCol = new Color(0xf2efe4);
  /** The sky that the water mirrors. A stage that darkens its own sky darkens these with it (`home-stage-boot.ts`). */
  const waterSkyUniforms = {
    uSkyZenithCol: { value: waterSkyZenithCol }, uSkyHorizonCol: { value: waterSkyHorizonCol },
    uSunCol: { value: waterSunCol }, uSunGlintStrength: waterSunGlintStrength,
  };
  const waterInfoCol = new Color(0xc3d4e3);

  const coastUniforms = {
    uCoastSeafrontZ: { value: 0 }, uCoastEastX: { value: 0 },
    uCityRadius: cityRadiusUniform, uCoastalMode: { value: 0 },
    uMoleWest: { value: new Vector2(1e6, 1e6) }, uMoleEast: { value: new Vector2(1e6, 1e6) },
  };
  Object.assign(riverWaterMat.userData, coastUniforms, waterSkyUniforms);
  const setCoastalWater = (coast: CoastalWater | null) => {
    coastUniforms.uCoastalMode.value = coast ? 1 : 0;
    if (!coast) {
      cityRadiusUniform.value = getActiveWorldPlan().R;
      return;
    }
    coastUniforms.uCoastSeafrontZ.value = coast.seafrontZ;
    coastUniforms.uCoastEastX.value = coast.eastCoastX;
    cityRadiusUniform.value = Math.max(1, coast.R);
    coastUniforms.uMoleWest.value.fromArray(coast.moleTips?.[0] ?? [1e6, 1e6]);
    coastUniforms.uMoleEast.value.fromArray(coast.moleTips?.[1] ?? [1e6, 1e6]);
  };
  // Geometry is immutable for a run. Re-evaluate only on a plan or dressing
  // change so paused, rewound and exported frames share the same breakwater tips.
  let lastPlan: WorldPlan | undefined;
  let lastGrowth = -1;
  const syncWaterPlan = () => {
    const plan = getActiveWorldPlan();
    const growth = coastGrowth(plan);
    if (plan === lastPlan && growth === lastGrowth) return;
    lastPlan = plan;
    lastGrowth = growth;
    setCoastalWater(plan.kind === "coastal" ? plan : null);
    if (plan.kind === "coastal" && growth >= 0.12) {
      const [west, east] = plan.moles;
      coastUniforms.uMoleWest.value.set(west.x, west.z + west.length * growth);
      coastUniforms.uMoleEast.value.set(east.x, east.z + east.length * growth);
    }
  };
  syncWaterPlan();
  meadowTerrainMat.onBeforeRender = syncWaterPlan;
  riverWaterMat.onBeforeRender = syncWaterPlan;

  const coastGlsl = `
    uniform float uCoastSeafrontZ, uCoastEastX, uCityRadius, uCoastalMode;
    uniform vec2 uMoleWest, uMoleEast;
    float shoreDistance(vec2 p) { return max(p.y - uCoastSeafrontZ, p.x - uCoastEastX); }
  `;

  let waterLook: AtmosphereId | undefined;
  let shadowTarget = 0;
  let waterProgress = 1;
  let machineNight = 0;
  const applyWaterAtmosphere = (preset: AtmospherePreset): void => {
    const id = resolveAtmospherePreset(preset);
    if (id === waterLook) return;
    const pal = atmospherePalette(id);
    const looks = {
      // Shallow, channel, deep, quay, clouds, foam, glint, reflection intensity
      dawn_rise: [0x3a6472, 0x274a5e, 0x1a3246, 0x132432, 0xe9c4a8, 0xe6dad0, 1.08, 0.46],
      mediterranean_noon: [0x4d9286, 0x165874, 0x0a3049, 0x0a2130, 0xfbfdff, 0xedf3f4, 0.92, 0.44],
      golden_harbor: [0x2e6e7d, 0x1f4f6b, 0x14334c, 0x102838, 0xf0dcc0, 0xece6d8, 0.88, 0.42],
      nordic_crisp: [0x518c8a, 0x23546b, 0x102e45, 0x0a2130, 0xf4f8ff, 0xedf3f4, 0.88, 0.40],
      synthwave_dawn: [0x1f3952, 0x162940, 0x0e1b2e, 0x0a1420, 0xc39a80, 0xc9bfb6, 1.30, 0.40],
    } as const;
    const [shallow, mid, deep, quay, cloud, foam, glint, env] = looks[id];
    const colors = [waterShallowCol, waterMidCol, waterDeepCol, waterQuayShadowCol, waterCloudCol,
      waterFoamCol, waterSkyZenithCol, waterSkyHorizonCol, waterSunCol];
    const from = colors.map(color => color.clone());
    const to = [shallow, mid, deep, quay, cloud, foam, pal.zenith, pal.horizon, pal.sunColor].map(hex => new Color(hex));
    // Low light on the water takes the color of the lower edge of the sun, so its path is amber and never burns to white.
    to.at(-1)!.lerp(new Color(pal.discBottom), 0.55);
    const oldGlint = waterSunGlintStrength.value, oldEnv = riverWaterMat.envMapIntensity;
    const oldWindows = windowFraction.value, oldShadow = cloudStrengthUniform.value;
    field.updateWater = t => {
      waterProgress = t;
      colors.forEach((color, i) => color.lerpColors(from[i]!, to[i]!, t));
      waterSunGlintStrength.value = oldGlint + (glint - oldGlint) * t;
      riverWaterMat.envMapIntensity = oldEnv + (env - oldEnv) * t;
      windowFraction.value = Math.max(machineNight, oldWindows + (pal.windowsLit - oldWindows) * t);
      cloudStrengthUniform.value = shadowTarget > 0 ? oldShadow + (shadowTarget - oldShadow) * t : 0;
    };
    field.updateWater(waterLook ? 0 : 1);
    waterLook = id;
  };

  riverWaterMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, coastUniforms);
    shader.uniforms.uLattice={value:lattice};
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
    shader.uniforms.uStageWaterCol = stageUniforms.uStageWaterCol;
    shader.uniforms.uShallowCol = { value: waterShallowCol };
    shader.uniforms.uMidCol = { value: waterMidCol };
    shader.uniforms.uDeepCol = { value: waterDeepCol };
    shader.uniforms.uQuayShadowCol = { value: waterQuayShadowCol };
    Object.assign(shader.uniforms, waterSkyUniforms);
    shader.uniforms.uHorizonHazeCol = horizonHazeUniform;
    shader.uniforms.uCloudCol = { value: waterCloudCol };
    shader.uniforms.uFoamCol = { value: waterFoamCol };
    shader.uniforms.uInfoWaterCol = { value: waterInfoCol };
    shader.uniforms.uEraCopper = eraCopperUniform;

    shader.vertexShader = coastGlsl +
      `
      uniform float uTime;
      uniform float uWhiteout;
      uniform float uStageWhiteout;
      varying vec2 vRiverUv;
      varying vec3 vRiverWorldPos;
      varying float vWaveCrest;
      varying vec2 vWaveSlope;
      ` +
      shader.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          `
          #include <beginnormal_vertex>
          vec3 wBasePos = (modelMatrix * vec4(position, 1.0)).xyz;
          float vEdge = smoothstep(0.0, 0.16, min(uv.x, 1.0 - uv.x));
          float vDistDamp = 1.0 - smoothstep(260.0, 740.0, length(cameraPosition - wBasePos));
          float vAmpScale = (0.24 + 0.76 * vEdge) * vDistDamp * (1.0 - max(uWhiteout, uStageWhiteout));

          float wp1 = dot(wBasePos.xz, vec2(0.24, 0.97)) * 0.21 - uTime * 1.55;
          float wp2 = dot(wBasePos.xz, vec2(-0.68, 0.73)) * 0.34 - uTime * 1.95;
          float wp3 = dot(wBasePos.xz, vec2(0.79, 0.61)) * 0.51 - uTime * 2.35;

          float wa1 = 0.068 * vAmpScale;
          float wa2 = 0.036 * vAmpScale;
          float wa3 = 0.018 * vAmpScale;

          float wDispY = wa1 * sin(wp1) + wa2 * sin(wp2) + wa3 * sin(wp3);
          float wc1 = wa1 * 0.21 * cos(wp1);
          float wc2 = wa2 * 0.34 * cos(wp2);
          float wc3 = wa3 * 0.51 * cos(wp3);
          float wDx = wc1 * 0.24 + wc2 * -0.68 + wc3 * 0.79;
          float wDz = wc1 * 0.97 + wc2 * 0.73 + wc3 * 0.61;
          float offshore = uCoastalMode * smoothstep(0.26, 0.46, shoreDistance(wBasePos.xz) / max(1.0, uCityRadius));
          float swell = 0.16 * offshore * (1.0 - max(uWhiteout, uStageWhiteout));
          float phase = dot(wBasePos.xz, vec2(0.32, 0.95)) * 0.09 - 0.72 * uTime;
          wDispY += swell * sin(phase);
          wDx += 0.32 * 0.09 * swell * cos(phase);
          wDz += 0.95 * 0.09 * swell * cos(phase);
          // Gentle vertex swell normal (prevents repetitive diagonal plane-wave corduroy stripes; fine current normals live in fragment!)
          objectNormal = normalize(vec3(-wDx * 0.55, 1.0, -wDz * 0.55));
          vWaveCrest = clamp(wDispY / max(0.001, 0.122), -1.0, 1.0);
          vWaveSlope = vec2(wDx, wDz);
          `,
        )
        .replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          transformed.y += wDispY;
          vRiverUv = uv;
          vRiverWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          `,
        );

    const fWaterShader =
      `
      uniform float uTime;
      uniform float uWhiteout;
      uniform float uStageWhiteout;
      uniform vec3 uStageWaterCol;
      uniform vec3 uShallowCol;
      uniform vec3 uMidCol;
      uniform vec3 uDeepCol;
      uniform vec3 uQuayShadowCol;
      uniform vec3 uSkyZenithCol;
      uniform vec3 uSkyHorizonCol;
      uniform vec3 uHorizonHazeCol; // The live air of the sky at the horizon.
      uniform vec3 uCloudCol;
      uniform vec3 uSunCol;
      uniform float uSunGlintStrength;
      uniform vec3 uFoamCol;
      uniform vec3 uInfoWaterCol;
      uniform float uEraCopper;
      varying vec2 vRiverUv;
      varying vec3 vRiverWorldPos;
      varying float vWaveCrest;
      varying vec2 vWaveSlope;

      float rwHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      uniform sampler2D uLattice;
      float rwNoise(vec2 p) {
        vec2 f=fract(p);
        vec2 uv=floor(p)+f*f*(3.-2.*f)+256.5;
        return texture2D(uLattice,uv/512.).r;
      }
      float rwFbm(vec2 p) {
        float v = 0.60 * rwNoise(p);
        p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.09 + vec2(13.7, -9.4);
        v += 0.40 * rwNoise(p);
        return v;
      }
      ` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          float rCamDist = length(cameraPosition - vRiverWorldPos);
          float rDetailFade = 1.0 - smoothstep(200.0, 680.0, rCamDist);
          float rCenterDist = abs(vRiverUv.x - 0.5); // 0 = center channel, 0.5 = quay edge
          float rEdgeDist = max(0.0, 0.5 - rCenterDist);

          // Bank warp and lapping cannot bring the middle 40% of the
          // water within the absorption ramp. Keep the deep color there.
          vec3 rCol=uDeepCol;
          if(rEdgeDist < .30) {
            // Organic shoreline depth warp + gentle rhythmic lap motion (no straight mechanical bank stripes)
            float rBankWarp = (rwFbm(vRiverWorldPos.xz * 0.085 + vec2(0.0, -uTime * 0.18)) - 0.5) * 0.048;
            float rLapWave = (rwNoise(vec2(vRiverWorldPos.z * 0.24 - uTime * 0.55, vRiverWorldPos.x * 0.18)) - 0.5) * 0.022 * rDetailFade;

            // Sunlit Mediterranean shallow turquoise Beer-Lambert absorption -> lapis-teal mid-channel -> deep indigo center
            float rDepthT = clamp((rEdgeDist + rBankWarp + rLapWave) / 0.27, 0.0, 1.0);
            vec3 rBeerTrans = exp(-rDepthT * vec3(4.2, 1.55, 1.05));
            vec3 rShallowClear = uShallowCol * vec3(0.92, 1.15, 1.14);
            rCol = mix(uDeepCol, mix(uMidCol, rShallowClear, smoothstep(0.18, 0.92, rBeerTrans.g)), clamp(rBeerTrans.b * 1.12, 0.0, 1.0));
            rCol = mix(rCol, uDeepCol, smoothstep(0.62, 1.0, rDepthT));

            // Subtle wet-masonry contact shadow hugging the immediate stone quay waterline
            float rQuayShadow = 1.0 - smoothstep(0.0, 0.024, rEdgeDist);
            rCol = mix(rCol, uQuayShadowCol, rQuayShadow * 0.42);

            // Clean sunlit emerald-turquoise shallow-shelf scattering just outside the quay contact shadow
            float rShallowGlow = smoothstep(0.008, 0.048, rEdgeDist) * (1.0 - smoothstep(0.075, 0.24, rEdgeDist));
            rCol += vec3(0.018, 0.068, 0.064) * rShallowGlow * (0.72 + 0.28 * rDetailFade);
          }
          rCol += vec3(0.014, 0.036, 0.034) * max(0.0, vWaveCrest) * rDetailFade;
          rCol *= 1.0 - 0.06 * max(0.0, -vWaveCrest) * rDetailFade;

          if(rEdgeDist<.22 && rDetailFade>0.) {
            // Organic domain-warped shallow riverbed caustics along sunlit banks
            vec2 rCausticWarp = vec2(
              rwNoise(vRiverWorldPos.xz * 0.14 + vec2(uTime * 0.12, -uTime * 0.24)),
              rwNoise(vRiverWorldPos.xz * 0.14 + vec2(-uTime * 0.16, -uTime * 0.19) + vec2(7.3, 4.1))
            ) - 0.5;
            vec2 rp = vRiverWorldPos.xz - vec2(0.0, uTime * 1.15) + rCausticWarp * 2.4;
            float cA = sin(dot(rp, vec2(0.866, 0.500)) * 1.12 + 0.55 * cos(dot(rp, vec2(-0.500, 0.866)) * 0.64));
            float cB = sin(dot(rp, vec2(-0.422, 0.906)) * 1.32 - uTime * 0.85 + 0.45 * sin(dot(rp, vec2(0.906, 0.422)) * 0.56));
            float rCaustic = pow(max(0.0, 1.0 - abs(cA + cB) * 0.5), 4.2);
            float rCausticMask = smoothstep(0.014, 0.048, rEdgeDist) * (1.0 - smoothstep(0.06, 0.22, rEdgeDist)) * rDetailFade;
            rCol += vec3(0.048, 0.072, 0.056) * rCaustic * rCausticMask;

          }
          // Away from the edge only breaking crests carry foam.
          if(rEdgeDist<.062 || (vWaveCrest>.74 && rDetailFade>0.)) {
            float rFoamNoise = rwFbm(vec2(vRiverWorldPos.z * 0.38 - uTime * 0.42, vRiverWorldPos.x * 0.52 + uTime * 0.16));
            float rLapCycle = 0.5 + 0.5 * sin(rEdgeDist * 68.0 - uTime * 2.15 + rFoamNoise * 5.2);
            float rQuayRim = 1.0 - smoothstep(0.004, 0.030, rEdgeDist + (rFoamNoise - 0.5) * 0.018);
            float rLapBand = smoothstep(0.010, 0.024, rEdgeDist) * (1.0 - smoothstep(0.028, 0.062, rEdgeDist)) * smoothstep(0.56, 0.94, rLapCycle * (0.45 + 0.55 * rFoamNoise));
            float rShoreFoam = (rQuayRim * smoothstep(0.28, 0.82, rFoamNoise) * 0.68 + rLapBand * 0.44) * (0.35 + 0.65 * rDetailFade);
            float rCrestFoam = smoothstep(0.74, 0.99, vWaveCrest) * smoothstep(0.58, 0.92, rFoamNoise) * 0.08 * rDetailFade;
            float rFoamAmount = clamp(rShoreFoam + rCrestFoam, 0.0, 0.56);
            rCol = mix(rCol, uFoamCol, rFoamAmount);
          }

          if (uCoastalMode > 0.5) {
            vec2 p = vRiverWorldPos.xz;
            float shore = shoreDistance(p);
            float depth = smoothstep(-28.0, 0.55 * uCityRadius, shore);
            // #643: Wide smoothstep transition around harbor mouth / seawall Z so canal glides into sea with zero seam.
            float sea = smoothstep(-34.0, 28.0, shore);
            vec3 shallowSea = mix(uShallowCol, uShallowCol * vec3(0.84, 1.24, 1.32), smoothstep(-16.0, 18.0, shore));
            vec3 tint = mix(shallowSea, uDeepCol, depth);
            rCol = mix(rCol, tint, sea);
            float beach = smoothstep(0.90, 0.94, abs(p.x) / uCityRadius);
            float tip = min(distance(p, uMoleWest), distance(p, uMoleEast));
            float froth = rwNoise(p * 0.54 + uTime * vec2(0.14, -0.32));
            float foam = max(1.0 - smoothstep(2.6, 5.2, tip),
              beach * (1.0 - smoothstep(0.1, 3.0, abs(shore - 1.4 * froth))));
            rCol = mix(rCol, uFoamCol, foam * (0.12 + 0.48 * froth));
          }
          // B5: Pull water albedo saturation -12% for warm Mediterranean land/sky color harmony.
          float rColLuma = dot(rCol, vec3(0.2126, 0.7152, 0.0722));
          rCol = mix(vec3(rColLuma), rCol, 0.88);
          float _effRiverW = max(uWhiteout, uStageWhiteout);
          diffuseColor.rgb = mix(rCol, uStageWaterCol, _effRiverW);
          `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
          #include <roughnessmap_fragment>
          float rFoamRoughMask = 1.0 - smoothstep(0.0, 0.052, max(0.0, 0.5 - abs(vRiverUv.x - 0.5)));
          roughnessFactor = mix(mix(roughnessFactor, 0.54, rFoamRoughMask * 0.55), 0.94, max(uWhiteout, uStageWhiteout));
          `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          // Open water has constant transverse UVs. Sample the ripple map
          // in world space below instead of building a degenerate tangent basis.
          float nCamDist = length(cameraPosition - vRiverWorldPos);
          float nDetailFade = 1.0 - smoothstep(170.0, 620.0, nCamDist);
          float wt = uTime;

          // Organic dual-scale current normals via finite-difference FBM + irrationally rotated normal-map ripples
          // (completely eliminates repetitive diagonal white ripple stripes across both wide overview and harbor close-up!)
          vec2 nFlowA = vRiverWorldPos.xz * vec2(0.19, 0.14) + vec2(0.0, -wt * 0.42);
          vec2 nFlowB = (mat2(0.8746, -0.4848, 0.4848, 0.8746) * vRiverWorldPos.xz) * 0.34 + vec2(wt * 0.24, -wt * 0.31);
          vec2 nWarpA = vec2(rwNoise(nFlowA * 0.55 + vec2(4.1, 1.9)), rwNoise(nFlowA * 0.55 + vec2(-3.7, 8.2))) - 0.5;
          vec2 nWarpB = vec2(rwNoise(nFlowB * 0.60 + vec2(-6.3, 2.7)), rwNoise(nFlowB * 0.60 + vec2(5.4, -4.9))) - 0.5;
          vec2 pN1 = nFlowA + nWarpA * 0.85;
          vec2 pN2 = nFlowB + nWarpB * 0.65;

          float gX1 = rwNoise(pN1 + vec2(0.18, 0.0)) - rwNoise(pN1 - vec2(0.18, 0.0));
          float gZ1 = rwNoise(pN1 + vec2(0.0, 0.18)) - rwNoise(pN1 - vec2(0.0, 0.18));
          float gX2 = rwNoise(pN2 + vec2(0.16, 0.0)) - rwNoise(pN2 - vec2(0.16, 0.0));
          float gZ2 = rwNoise(pN2 + vec2(0.0, 0.16)) - rwNoise(pN2 - vec2(0.0, 0.16));

          vec2 rSlope = vec2(gX1, gZ1) * 0.22 + (mat2(0.8746, 0.4848, -0.4848, 0.8746) * vec2(gX2, gZ2)) * 0.15;

          // Irrationally rotated dual-scale micro-ripple normal map for crisp close-up capillary shimmer (zero axis-aligned grid!)
          #ifdef USE_NORMALMAP
            vec2 microUvA = (mat2(0.8746, -0.4848, 0.4848, 0.8746) * (vRiverWorldPos.xz + nWarpA * 1.8)) * 0.11 + vec2(wt * 0.016, -wt * 0.068);
            vec2 microUvB = (mat2(0.6018, 0.7986, -0.7986, 0.6018) * (vRiverWorldPos.xz - nWarpB * 1.4)) * 0.19 + vec2(-wt * 0.036, -wt * 0.048);
            vec2 mA = texture2D(normalMap, microUvA).xy * 2.0 - 1.0;
            vec2 mB = texture2D(normalMap, microUvB).xy * 2.0 - 1.0;
            vec2 mRotA = mat2(0.8746, 0.4848, -0.4848, 0.8746) * mA;
            vec2 mRotB = mat2(0.6018, -0.7986, 0.7986, 0.6018) * mB;
            rSlope += (mRotA * 0.030 + mRotB * 0.022);
            // B5: Second scrolling normal octave at 4x frequency, faded smoothly out beyond 60m (kills near-field smear).
            float nNearFade = 1.0 - smoothstep(24.0, 60.0, nCamDist);
            if (nNearFade > 0.01) {
              vec2 microUvC = (mat2(0.4540, -0.8910, 0.8910, 0.4540) * (vRiverWorldPos.xz + nWarpB * 0.6)) * 0.76 + vec2(wt * 0.088, -wt * 0.145);
              vec2 mC = texture2D(normalMap, microUvC).xy * 2.0 - 1.0;
              vec2 mRotC = mat2(0.4540, 0.8910, -0.8910, 0.4540) * mC;
              rSlope += mRotC * (0.028 * nNearFade);
            }
          #endif

          // Filter each band in its own projected footprint. Independent,
          // oblique wave packets avoid both stretched cells and coherent stripes.
          vec3 rWorldV = normalize(cameraPosition - vRiverWorldPos);
          float seaMask = uCoastalMode * smoothstep(0.0, 6.0, shoreDistance(vRiverWorldPos.xz));
          float grazing = seaMask * (1.0 - smoothstep(0.42, 0.74, abs(rWorldV.y)));
          // Multi-directional irrationally rotated capillary ripples (eliminates horizontal 4.6:1 white banding in basin & channel)
          vec2 riffleA = mat2(0.8746, -0.4848, 0.4848, 0.8746) * (vRiverWorldPos.xz + nWarpA * 0.72) * 0.68 - vec2(wt * 0.26, wt * 0.54);
          vec2 riffleB = mat2(0.7986, 0.6018, -0.6018, 0.7986) * (vRiverWorldPos.xz - nWarpB * 0.64) * 1.18 - vec2(-wt * 0.34, wt * 0.42);
          vec2 channelA = mat2(0.8746, 0.4848, -0.4848, 0.8746) * (vec2(rwNoise(riffleA), rwNoise(riffleA + 13.7)) - 0.5);
          vec2 channelB = mat2(0.7986, -0.6018, 0.6018, 0.7986) * (vec2(rwNoise(riffleB), rwNoise(riffleB + 29.3)) - 0.5);
          vec2 channel = (channelA * 0.62 + channelB * 0.38) * 0.095;
          vec2 wave = vRiverWorldPos.xz + 0.62 * nWarpA + 0.34 * nWarpB;
          vec2 swell = mat2(0.94, -0.34, 0.34, 0.94) * wave * vec2(0.58, 0.42) - wt * vec2(0.32, 0.14);
          vec2 chopUV = mat2(0.8290, 0.5592, -0.5592, 0.8290) * wave * vec2(1.42, 1.08) - wt * vec2(0.68, 0.28);
          vec2 fine = mat2(0.6820, -0.7314, 0.7314, 0.6820) * wave * vec2(2.85, 2.15) - wt * vec2(0.92, -0.36);
          vec3 footprint = vec3(length(fwidth(swell)), length(fwidth(chopUV)), length(fwidth(fine)));
          vec3 resolved = 1.0 - smoothstep(vec3(0.32), vec3(1.45), footprint);
          vec2 bend = vec2(rwNoise(swell), rwNoise(swell + 17.4)) - 0.5;
          vec2 chop = vec2(rwNoise(chopUV + bend), rwNoise(chopUV - bend + 37.2)) - 0.5;
          vec2 grain = vec2(rwNoise(fine + 1.1 * chop), rwNoise(fine - 0.9 * chop + 11.6)) - 0.5;
          vec2 capillary = 0.072 * resolved.x * bend + 0.088 * resolved.y * chop + 0.074 * resolved.z * grain;
          float unresolved = grazing * (1.0 - dot(resolved, vec3(0.48, 0.33, 0.19)));
          rSlope += mix(channel, capillary, mix(0.56, 1.0, grazing));
          // Transfer subpixel slope variance into the material's specular lobe.
          roughnessFactor = min(1.0, roughnessFactor + 0.10 * unresolved);
          // Calm shimmer near quay walls/piers, crisper current ripples through open mid-channel
          float rBankCalm = 0.48 + 0.52 * smoothstep(0.0, 0.14, max(0.0, 0.5 - abs(vRiverUv.x - 0.5)));
          rSlope *= (0.18 + 0.82 * nDetailFade) * rBankCalm * (1.0 - max(uWhiteout, uStageWhiteout));
          normal = normalize(normal + (viewMatrix * vec4(rSlope.x, 0.0, rSlope.y, 0.0)).xyz);
          `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
          #include <emissivemap_fragment>
          vec3 rV = normalize(vViewPosition);
          vec3 rN = normalize(normal);
          float rCityMask = 1.0 - max(uWhiteout, uStageWhiteout);

          // Physical Schlick Fresnel skybox & golden-hour horizon reflection at grazing angles vs turquoise depth looking down
          float rNdotV = clamp(dot(rN, rV), 0.0, 1.0);
          float horizon = seaMask * (1.0 - smoothstep(0.015, 0.12, abs(rWorldV.y)));
          rNdotV = mix(rNdotV, abs(rWorldV.y), horizon);
          float rFresnel = 0.035 + 0.965 * pow(1.0 - rNdotV, 3.6);
          vec3 rWorldN = normalize((vec4(rN, 0.0) * viewMatrix).xyz);
          vec3 rReflDir = reflect(-rWorldV, rWorldN);
          float rSkyElev = mix(clamp(rReflDir.y, 0.0, 1.0), abs(rWorldV.y), horizon);
          vec2 reflectedXZ = vRiverWorldPos.xz + rReflDir.xz * (uCloudBase - vRiverWorldPos.y) / max(rSkyElev, 0.05);
          float rCloudWisp = cloudCoverAt(cloudSample(reflectedXZ)) * smoothstep(0.04, 0.18, rSkyElev);

          // Suppress mirror sheen inside lacy quay-edge lap-foam
          float rFoamSuppress = 1.0 - (1.0 - smoothstep(0.0, 0.045, max(0.0, 0.5 - abs(vRiverUv.x - 0.5)))) * 0.58;
          // Preserve true warm golden-hour & dusk sky-reflection hue (no cyan red-channel crush!) + Act II copper/ember horizon bounce
          vec3 rEraHorizon = mix(uSkyHorizonCol, vec3(0.86, 0.60, 0.40), clamp(uEraCopper * 0.30, 0.0, 0.30));
          vec3 rSkyReflWarm = mix(rEraHorizon, uSkyZenithCol, pow(rSkyElev, 0.52));
          rSkyReflWarm = mix(rSkyReflWarm, uCloudCol, rCloudWisp * 0.30 * (1.0 - rSkyElev * 0.48));
          // B5: Gentle peach Fresnel sky-reflection tint sampling horizon color at grazing angles.
          vec3 rFresnelTint = mix(rEraHorizon, rSkyReflWarm * vec3(0.96, 0.97, 1.00), smoothstep(0.05, 0.45, rNdotV));
          diffuseColor.rgb = mix(diffuseColor.rgb, rFresnelTint, rFresnel * 0.54 * rFoamSuppress * rCityMask);

          // Warm golden-hour grazing Fresnel sheen + dual-octave wave-crest diamond sparkle surviving hero overview distances
          float sDist = length(cameraPosition - vRiverWorldPos);
          float sFade = 1.0 - smoothstep(320.0, 980.0, sDist);
          vec3 sunWorldDir = normalize(uSunDir);
          vec3 sunViewDir = normalize((viewMatrix * vec4(sunWorldDir, 0.0)).xyz);
          vec3 halfDir = normalize(rV + sunViewDir);
          float NdotH = clamp(dot(rN, halfDir), 0.0, 1.0);

          float specSheen = pow(NdotH, 28.0) * 0.20;
          float specCore = pow(NdotH, mix(140.0, 64.0, unresolved)) * (0.48 - 0.22 * unresolved);
          vec2 glintUv1 = mat2(0.8746, -0.4848, 0.4848, 0.8746) * vRiverWorldPos.xz * vec2(1.08, 0.92) + vec2(uTime * 0.48, -uTime * 0.72);
          vec2 glintUv2 = mat2(0.5592, 0.8290, -0.8290, 0.5592) * vRiverWorldPos.xz * vec2(0.95, 1.12) + vec2(-uTime * 0.36, -uTime * 0.62) + vec2(5.1, 9.3);
          float glintN1 = rwNoise(glintUv1);
          float glintN2 = rwNoise(glintUv2);
          float localGlint = smoothstep(0.52, 0.90, glintN1 * 0.56 + glintN2 * 0.44);
          float crest = dot(capillary, vec2(6.2, 4.4)) + 0.45 * gX2;
          // The filtered slope already contains derivatives. Reuse its footprint
          // here so the glint filter never takes an undefined second derivative.
          float width = 0.22 * dot(min(footprint, vec3(1.0)), resolved);
          float fleck = smoothstep(0.08 - width, 0.70 + width, crest);
          float diamondGlint = pow(NdotH, 84.0) * mix(localGlint, fleck, grazing) * 0.42;
          float horizonSunGlow = pow(max(dot(rReflDir, sunWorldDir), 0.0), 14.0) * rFresnel * 0.34;
          // Anisotropic glitter path runs from the distant horizon down to the quay.
          vec2 sunAxis = sunWorldDir.xz / max(length(sunWorldDir.xz), 0.001);
          float alignment = clamp(dot(-rWorldV.xz, sunAxis) / max(length(rWorldV.xz), 0.001), 0.0, 1.0);
          float path = pow(alignment, 145.0) * exp(-3.2 * abs(rWorldV.y - sunWorldDir.y));
          float sparkle = smoothstep(0.51, 0.83, glintN1 * 0.55 + glintN2 * 0.45);
          sparkle = mix(sparkle, mix(fleck, 0.20, unresolved), grazing);
          float glitter = path * mix(0.24, 0.08 + 2.8 * sparkle, sFade) * (1.0 - smoothstep(0.35, 0.9, sunWorldDir.y));
          vec3 rSunTint = mix(uSunCol, vec3(1.0, 0.72, 0.40), clamp(uEraCopper * 0.38, 0.0, 0.45));
          vec3 grazingSkySheen = rSkyReflWarm * rFresnel * 0.18 * (1.0 - rSkyElev * 0.42);

          totalEmissiveRadiance +=
            (rSunTint * ((specSheen + specCore + diamondGlint) * sFade + horizonSunGlow + glitter) * uSunGlintStrength * eriduCloudShade(-vViewPosition) + grazingSkySheen) * rFoamSuppress * rCityMask;
          `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
          // A sea pixel spans many metres at the skyline. Fade the entire
          // lighting result into the same air colour as the dome, keeping
          // the broad solar reflection through the haze.
          // B5: Also blend the far sea edge into that air over the last 8% of distance to erase the double horizon line.
          float seaFarDist = max(920.0, uCityRadius * 7.5);
          float seaEdgeBlend = smoothstep(seaFarDist * 0.92, seaFarDist, rCamDist) * uCoastalMode;
          float seaHaze = max(horizon * smoothstep(120.0, 460.0, rCamDist), seaEdgeBlend) * rCityMask;
          vec3 seaAir = uHorizonHazeCol;
          seaAir += rSunTint * (horizonSunGlow + 0.90 * path) * uSunGlintStrength;
          outgoingLight = mix(outgoingLight, seaAir, seaHaze);
          #include <opaque_fragment>
          `,
        )
        // The sun path, the sheen and the glints below are drawn by hand. The highlight of the renderer adds the blue fill
        // light on top, which stood on the canal as white and blue blotches.
        .replace(
          "#include <lights_fragment_end>",
          `
          #include <lights_fragment_end>
          reflectedLight.directSpecular *= 0.10;
          `,
        )
        // Water that already is the air of the horizon takes no haze of the land on top.
        .replace(
          "#include <fog_fragment>",
          `
          vec3 rAired = gl_FragColor.rgb;
          #include <fog_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, rAired, seaHaze);
          `,
        );
    shader.fragmentShader = injectDisableShadows(shader, coastGlsl + fWaterShader);
  };

  // Hand-troweled aged Mediterranean lime stucco (bright sun-bleached plaster — crisp contrast against timber & brick!)
  const plasterWallMat = new MeshStandardMaterial({
    map: plasterTex,
    normalMap: troweledPlasterPbr.normal,
    normalScale: new Vector2(0.86, 0.86),
    roughnessMap: troweledPlasterPbr.roughness,
    color: new Color(0xf8f2e8),
    roughness: 0.90,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.42,
  });
  applyStandardWhiteoutShader(plasterWallMat, 0xe9ecee, 0.94);

  const roofTintMat = new MeshStandardMaterial({
    map: roofTileTex,
    normalMap: roofTileNormal,
    normalScale: new Vector2(1.08, 1.08),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    roughness: 0.84,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.48,
  });
  applyStandardWhiteoutShader(roofTintMat, 0xe0cfba, 0.94, "roof");

  // Authentic directional cedar plank wood-grain normal & roughness (rich warm darkened timber workshops!)
  const timberMat = new MeshStandardMaterial({
    map: timberTex,
    normalMap: cedarTimberPbr.normal,
    normalScale: new Vector2(1.06, 1.06),
    roughnessMap: cedarTimberPbr.roughness,
    color: new Color(0xc7a37e),
    roughness: 0.80,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.40,
  });
  applyStandardWhiteoutShader(timberMat, 0xdfe3e6, 0.94);

  // Sun-baked ancient Sumerian weathered brickwork (deep earthen terracotta-brick kilns & industrial annexes!)
  const brickStoneMat = new MeshStandardMaterial({
    map: brickStoneTex,
    normalMap: weatheredBrickPbr.normal,
    normalScale: new Vector2(1.24, 1.24),
    roughnessMap: weatheredBrickPbr.roughness,
    color: new Color(0xd6a688),
    roughness: 0.92,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.38,
  });
  applyStandardWhiteoutShader(brickStoneMat, 0xe2e6e9, 0.94);

  const weatheredBrickMat = new MeshStandardMaterial({
    map: weatheredBrickPbr.albedo,
    normalMap: weatheredBrickPbr.normal,
    normalScale: new Vector2(1.28, 1.28),
    roughnessMap: weatheredBrickPbr.roughness,
    color: new Color(0xd09a7c),
    roughness: 0.93,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.38,
  });
  applyStandardWhiteoutShader(weatheredBrickMat, 0xdfe3e7, 0.94);

  // Carved warm Mesopotamian limestone / travertine ashlar blocks (crisp honed stone sheen for Castle, monuments, plazas!)
  const dressedStoneMat = new MeshStandardMaterial({
    map: dressedStonePbr.albedo,
    normalMap: dressedStonePbr.normal,
    normalScale: new Vector2(1.02, 1.02),
    roughnessMap: dressedStonePbr.roughness,
    color: new Color(0xe8e5de),
    roughness: 0.76,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.56,
  });
  applyStandardWhiteoutShader(dressedStoneMat, 0xe4e8ec, 0.94);

  const cropWheatMat = new MeshStandardMaterial({
    map: wheatTex,
    normalMap: cropFurrowNormal,
    normalScale: new Vector2(0.8, 0.8),
    roughnessMap: whiteLinearTex,
    roughness: 0.92,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.4,
  });
  applyStandardWhiteoutShader(cropWheatMat, 0xdce0e3, 0.95, "ground");

  const cropFlaxMat = new MeshStandardMaterial({
    map: flaxTex,
    normalMap: cropFurrowNormal,
    normalScale: new Vector2(0.8, 0.8),
    roughnessMap: whiteLinearTex,
    roughness: 0.9,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.4,
  });
  applyStandardWhiteoutShader(cropFlaxMat, 0xdce0e3, 0.95, "ground");

  const clayPitMat = new MeshStandardMaterial({
    map: clayPitTex,
    normalMap: flatNormalTex,
    normalScale: new Vector2(0.8, 0.8),
    roughnessMap: whiteLinearTex,
    roughness: 0.94,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.35,
  });
  applyStandardWhiteoutShader(clayPitMat, 0xd7dce0, 0.96, "ground");

  const foliageMat = new MeshStandardMaterial({
    map: foliagePbr.albedo,
    normalMap: foliagePbr.normal,
    normalScale: new Vector2(1.12, 1.12),
    roughnessMap: foliagePbr.roughness,
    color: new Color(0xffffff),
    roughness: 0.86,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.40,
  });
  applyStandardWhiteoutShader(foliageMat, 0xbcc0a4, 0.94, "tree");

  const rockMat = new MeshStandardMaterial({
    map: rockStrataPbr.albedo,
    normalMap: rockStrataPbr.normal,
    normalScale: new Vector2(1.15, 1.15),
    roughnessMap: rockStrataPbr.roughness,
    color: new Color(0xffffff),
    roughness: 0.92,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.42,
  });
  applyStandardWhiteoutShader(rockMat, 0xd8dde2, 0.95);

  const agentMeepleMat = new MeshStandardMaterial({
    map: paperWhiteTex,
    normalMap: flatNormalTex,
    roughnessMap: whiteLinearTex,
    color: new Color(0xffffff),
    roughness: 0.48,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.65,
  });
  applyShadowSuppressShader(agentMeepleMat);

  // Warm golden-cyan luminous emissive rim glow material for floating Agent Pawns & highlight halos
  const agentGlowMat = new MeshStandardMaterial({
    color: new Color(0xffffff),
    emissive: new Color(0x67e8f9),
    emissiveIntensity: 0.95,
    roughness: 0.24,
    metalness: 0.12,
    envMap,
    envMapIntensity: 0.75,
    transparent: true,
    opacity: 0.9,
    depthWrite: true,
  });
  const glowGoldCol = new Color(0xfbbf24);
  const glowCyanCol = new Color(0x38bdf8);
  agentGlowMat.customProgramCacheKey = () => "eridu_agent_glow_v2";
  agentGlowMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowGold = { value: glowGoldCol };
    shader.uniforms.uGlowCyan = { value: glowCyanCol };
    const fGlowShader =
      "uniform vec3 uGlowGold;\nuniform vec3 uGlowCyan;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `
        #include <emissivemap_fragment>
        vec3 gV = normalize(vViewPosition);
        vec3 gN = normalize(normal);
        float gRim = pow(1.0 - max(dot(gN, gV), 0.0), 2.1);
        vec3 baseGlow = mix(uGlowGold, uGlowCyan, clamp(0.35 + 0.65 * gRim, 0.0, 1.0));
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          totalEmissiveRadiance = mix(vColor.rgb * 0.85, baseGlow * 1.15, gRim * 0.45);
        #else
          totalEmissiveRadiance = baseGlow * (0.72 + 0.65 * gRim);
        #endif
        `,
      );
    shader.fragmentShader = injectDisableShadows(shader, fGlowShader);
  };

  const applyWorldRoadUvShader = (
    mat: MeshStandardMaterial,
    worldScale: number,
    infoHex: number,
    infoRoughness = 0.95,
    sunSheenStrength = 0.14,
    layerRank: StageLayerRankName = "roads",
  ): void => {
    markStageCovered(mat, layerRank === "roads" ? "road" : "pad");
    const isPadSurface = layerRank === "pads" || layerRank === "plinths";
    // Sprint 6 R2 Program Diet: `uWorldScale`, `uStageRoadCol`, `uSunSheen`, `uStageLayerLift` are all uniforms -> 1 shared program!
    mat.customProgramCacheKey = () => "eridu_world_road_v8_stage";
    const layerLiftVal = stageLayerLiftOffset(layerRank);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
      shader.uniforms.uStageRoadCol = isPadSurface ? stageUniforms.uStageParcelCol : stageUniforms.uStageRoadCol;
      shader.uniforms.uStageLayerLift = { value: layerLiftVal };
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uSunSheen = { value: sunSheenStrength };
      shader.uniforms.uSunDir = clouds.uSunDir;
      shader.vertexShader =
        "uniform float uWorldScale;\nuniform float uStageWhiteout;\nuniform float uStageLayerLift;\nvarying vec3 vWorldRoadPos;\n" +
        shader.vertexShader
          .replace(
            "#include <begin_vertex>",
            `
            #include <begin_vertex>
            if (uStageWhiteout > 0.0005 && uStageLayerLift > 0.0) {
              transformed.y += uStageLayerLift * uStageWhiteout;
            }
            `,
          )
          .replace(
            "#include <uv_vertex>",
            `
            #include <uv_vertex>
            vec4 wRoadLocal = vec4(position, 1.0);
            #ifdef USE_INSTANCING
              wRoadLocal = instanceMatrix * wRoadLocal;
            #endif
            vWorldRoadPos = (modelMatrix * wRoadLocal).xyz;
            vec2 wRoadUv = vWorldRoadPos.xz * uWorldScale;
            #ifdef USE_MAP
              vMapUv = wRoadUv;
            #endif
            #ifdef USE_NORMALMAP
              vNormalMapUv = wRoadUv;
            #endif
            #ifdef USE_ROUGHNESSMAP
              vRoughnessMapUv = wRoadUv;
            #endif
            `,
          );
      const fWorldRoadShader =
        "uniform float uWhiteout;\nuniform float uStageWhiteout;\nuniform vec3 uStageRoadCol;\nuniform float uInfoRough;\nuniform float uSunSheen;\nvarying vec3 vWorldRoadPos;\n" +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            float roadMacro = 0.96 + 0.04 * sin(vWorldRoadPos.x * 0.085 + cos(vWorldRoadPos.z * 0.075));
            float _effRdW = max(uWhiteout, uStageWhiteout);
            diffuseColor.rgb = mix(diffuseColor.rgb * roadMacro, uStageRoadCol, _effRdW);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            // Subtle worn limestone micro-polish variation so sunlit stones catch light cleanly while mortar stays matte
            float stoneSheenVar = 0.92 + 0.08 * sin(vWorldRoadPos.x * 0.37 - vWorldRoadPos.z * 0.29);
            roughnessFactor = mix(clamp(roughnessFactor * stoneSheenVar, 0.34, 0.92), uInfoRough, max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor *= (1.0 - max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            if (uSunSheen > 0.001 && uWhiteout < 0.99) {
              vec3 rdV = normalize(vViewPosition);
              vec3 rdN = normalize(normal);
              vec3 rdSun = normalize((viewMatrix * vec4(normalize(uSunDir), 0.0)).xyz);
              vec3 rdH = normalize(rdV + rdSun);
              float stoneMask = smoothstep(0.68, 0.38, roughnessFactor);
              float rdSpec = pow(max(dot(rdN, rdH), 0.0), 26.0) * (0.35 + 0.65 * stoneMask);
              float rdFres = pow(1.0 - max(dot(rdN, rdV), 0.0), 3.2) * 0.28 * stoneMask;
              float rdDistFade = 1.0 - smoothstep(160.0, 440.0, length(cameraPosition - vWorldRoadPos));
              totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * ((rdSpec + rdFres) * uSunSheen * rdDistFade * (1.0 - uWhiteout));
            }
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, fWorldRoadShader);
    };
  };

  const impBasaltCol = new Color(0x5c574f);
  const impBronzeCol = new Color(0xc49444);
  const impDividerCol = new Color(0x756c5e);
  const impKerbCol = new Color(0xdfd5c2);
  const impInfoCol = new Color(0xcfd5db);
  const impTramTrackUniform = { value: 0.0 };
  const impBronzeTrimUniform = { value: 1.0 };

  const applyImperialHighwayShader = (mat: MeshStandardMaterial, worldScale: number): void => {
    markStageCovered(mat, "road");
    // Program Diet: `uWorldScale` is a uniform -> 1 shared highway program!
    const key = `eridu_imperial_highway_v11_stage`;
    const roadLift = stageLayerLiftOffset("roads");
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uStageWhiteout = stageUniforms.uStageWhiteout;
      shader.uniforms.uStageRoadCol = stageUniforms.uStageRoadCol;
      shader.uniforms.uStageLayerLift = { value: roadLift };
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uBasaltCol = { value: impBasaltCol };
      shader.uniforms.uBronzeCol = { value: impBronzeCol };
      shader.uniforms.uDividerCol = { value: impDividerCol };
      shader.uniforms.uKerbCol = { value: impKerbCol };
      shader.uniforms.uTramTrack = impTramTrackUniform;
      shader.uniforms.uBronzeTrim = impBronzeTrimUniform;
      shader.uniforms.uSunDir = clouds.uSunDir;
      shader.vertexShader =
        "uniform float uWorldScale;\nuniform float uStageWhiteout;\nuniform float uStageLayerLift;\nvarying vec3 vWorldRoadPos;\nvarying vec2 vRoadLocalUv;\n" +
        shader.vertexShader
          .replace(
            "#include <begin_vertex>",
            `
            #include <begin_vertex>
            if (uStageWhiteout > 0.0005 && uStageLayerLift > 0.0) {
              transformed.y += uStageLayerLift * uStageWhiteout;
            }
            `,
          )
          .replace(
            "#include <uv_vertex>",
          `
          #include <uv_vertex>
          vec4 wImpLocal = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wImpLocal = instanceMatrix * wImpLocal;
          #endif
          vWorldRoadPos = (modelMatrix * wImpLocal).xyz;
          vRoadLocalUv = uv;
          vec2 wImpUv = vWorldRoadPos.xz * uWorldScale;
          #ifdef USE_MAP
            vMapUv = wImpUv;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = wImpUv;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = wImpUv;
          #endif
          `,
        );
      const fImpShader =
        `
        uniform float uWhiteout;
        uniform float uStageWhiteout;
        uniform vec3 uStageRoadCol;
        uniform vec3 uBasaltCol;
        uniform vec3 uBronzeCol;
        uniform vec3 uDividerCol;
        uniform vec3 uKerbCol;
        uniform float uTramTrack;
        uniform float uBronzeTrim;
        varying vec3 vWorldRoadPos;
        varying vec2 vRoadLocalUv;
        ` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            float impCity = 1.0 - uWhiteout;
            float impMacro = 0.96 + 0.04 * sin(vWorldRoadPos.x * 0.085 + cos(vWorldRoadPos.z * 0.075));
            diffuseColor.rgb *= mix(impMacro, 1.0, uWhiteout);

            float rv = clamp(vRoadLocalUv.y, 0.0, 1.0);
            float edge = min(rv, 1.0 - rv);
            // Subtle worn cart wheel ruts along lanes (v ~ 0.32 and 0.68)
            vec2 ruts = (rv - vec2(0.32,0.68)) / 0.075;
            vec2 wear = exp(-ruts*ruts);
            float verge = 1.0-smoothstep(0.045,0.21,edge);
            diffuseColor.rgb *= 1.0 - (0.13 * (wear.x + wear.y) + 0.24 * verge) * impCity;

            // #643: Restrained Roman travertine/basalt flagstones with subtle recessed lapis curb inlay & weathered bronze trim (never loud blue-and-gold!)
            float stoneJoint = 0.90 + 0.10 * smoothstep(0.0, 0.14, abs(fract(vRoadLocalUv.x * 3.5) - 0.5));
            float basaltMask = smoothstep(0.088, 0.106, edge) * (1.0 - smoothstep(0.122, 0.142, edge));
            float lapisInlayMask = smoothstep(0.068, 0.074, edge) * (1.0 - smoothstep(0.084, 0.090, edge)) * max(uTramTrack, 0.35 * uBronzeTrim);
            float kerbMask = 1.0 - smoothstep(0.052, 0.064, edge);
            float centerJoint = 0.88 + 0.12 * smoothstep(0.0, 0.16, abs(fract(vRoadLocalUv.x * 2.4) - 0.5));
            float centerWidth = mix(0.020, 0.036, uTramTrack);
            float centerMask = (1.0 - smoothstep(centerWidth * 0.65, centerWidth, abs(rv - 0.5))) * mix(0.28, 0.46, uTramTrack);

            // Subtle inset weathered-bronze tram rails (no garish bright gold stripes)
            float railDistL = abs(rv - 0.31);
            float railDistR = abs(rv - 0.69);
            float railAA = min(0.05, 0.45 * fwidth(rv));
            float railMask = (1.0 - smoothstep(0.006 - railAA, 0.012 + railAA, min(railDistL, railDistR))) * uTramTrack;
            float railGroove = (1.0 - smoothstep(0.011, 0.020, min(railDistL, railDistR))) * (1.0 - railMask) * uTramTrack;
            float sleeperMask = step(0.45, fract(vRoadLocalUv.x * 4.5)) * smoothstep(0.23, 0.27, rv) * (1.0 - smoothstep(0.73, 0.77, rv)) * uTramTrack;

            vec3 basaltCol = mix(vec3(0.32, 0.30, 0.27), uBasaltCol, 0.55) * stoneJoint;
            vec3 lapisInlayCol = vec3(0.18, 0.28, 0.48) * stoneJoint;
            vec3 mutedBronzeCol = mix(vec3(0.44, 0.37, 0.27), uBronzeCol, 0.32);
            vec3 dividerCol = mix(basaltCol, uDividerCol, 0.35) * centerJoint;
            vec3 kerbCol = mix(vec3(0.78, 0.73, 0.63), uKerbCol, 0.55) * stoneJoint;

            vec3 highwayCol = diffuseColor.rgb;
            highwayCol = mix(highwayCol, highwayCol * 0.90, sleeperMask * 0.32);
            highwayCol = mix(highwayCol, dividerCol, centerMask * max(uBronzeTrim, 0.22));
            highwayCol = mix(highwayCol, basaltCol, basaltMask * 0.65 * uBronzeTrim);
            highwayCol = mix(highwayCol, lapisInlayCol, lapisInlayMask * 0.52);
            highwayCol = mix(highwayCol, kerbCol, kerbMask * mix(0.68, 0.38, uBronzeTrim));
            highwayCol = mix(highwayCol, vec3(0.14, 0.13, 0.11), railGroove * 0.62);
            highwayCol = mix(highwayCol, mutedBronzeCol, railMask * 0.58);
            float _effImpW = max(uWhiteout, uStageWhiteout);
            diffuseColor.rgb = mix(highwayCol, uStageRoadCol, _effImpW);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            float rRv = clamp(vRoadLocalUv.y, 0.0, 1.0);
            float rEdge = min(rRv, 1.0 - rRv);
            float rCityEff = 1.0 - max(uWhiteout, uStageWhiteout);
            float rLapisInlay = smoothstep(0.068, 0.074, rEdge) * (1.0 - smoothstep(0.084, 0.090, rEdge)) * max(uTramTrack, 0.35 * uBronzeTrim) * rCityEff;
            float rRail = (1.0 - smoothstep(0.006, 0.012, min(abs(rRv - 0.31), abs(rRv - 0.69)))) * uTramTrack * rCityEff;
            roughnessFactor = mix(roughnessFactor, 0.44, rLapisInlay * 0.65);
            roughnessFactor = mix(roughnessFactor, 0.34, rRail);
            roughnessFactor = mix(roughnessFactor, 0.94, max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            float mRv = clamp(vRoadLocalUv.y, 0.0, 1.0);
            float mRail = (1.0 - smoothstep(0.006, 0.012, min(abs(mRv - 0.31), abs(mRv - 0.69)))) * uTramTrack * (1.0 - uWhiteout);
            metalnessFactor = mix(metalnessFactor, 0.36, mRail);
            metalnessFactor *= (1.0 - uWhiteout);
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            if (uWhiteout < 0.99) {
              vec3 ihV = normalize(vViewPosition);
              vec3 ihN = normalize(normal);
              vec3 ihSun = normalize((viewMatrix * vec4(normalize(uSunDir), 0.0)).xyz);
              vec3 ihH = normalize(ihV + ihSun);
              float ihStone = smoothstep(0.68, 0.36, roughnessFactor);
              float ihSpec = pow(max(dot(ihN, ihH), 0.0), 28.0) * (0.40 + 0.60 * ihStone);
              float ihFres = pow(1.0 - max(dot(ihN, ihV), 0.0), 3.0) * 0.25 * ihStone;
              float ihFade = 1.0 - smoothstep(180.0, 480.0, length(cameraPosition - vWorldRoadPos));
              totalEmissiveRadiance += vec3(1.0, 0.95, 0.84) * ((ihSpec + ihFres) * 0.16 * ihFade * (1.0 - uWhiteout));
            }
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, fImpShader);
    };
  };

  const roadHighwayMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.84, 0.84),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.72,
    metalness: 0.05,
    envMap,
    envMapIntensity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyImperialHighwayShader(roadHighwayMat, 0.125);

  const roadImperialMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.86, 0.86),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.70,
    metalness: 0.06,
    envMap,
    envMapIntensity: 0.76,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyImperialHighwayShader(roadImperialMat, 0.125);

  const roadLocalMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.84, 0.84),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.74,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyWorldRoadUvShader(roadLocalMat, 0.125, 0xd9dfe4, 0.95, 0.15);

  const roadJunctionMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.84, 0.84),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.74,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  applyWorldRoadUvShader(roadJunctionMat, 0.125, 0xd9dfe4, 0.95, 0.15);

  const roadCurbMat = new MeshStandardMaterial({
    map: courtyardPbr.albedo,
    normalMap: courtyardPbr.normal,
    normalScale: new Vector2(0.72, 0.72),
    roughnessMap: courtyardPbr.roughness,
    color: new Color(0xe6d9bf),
    roughness: 0.78,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.52,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  applyStandardWhiteoutShader(roadCurbMat, 0xc6b79c, 0.94, "road", "roads");

  const roadPlinthMat = new MeshStandardMaterial({
    map: courtyardPbr.albedo,
    normalMap: courtyardPbr.normal,
    normalScale: new Vector2(0.84, 0.84),
    roughnessMap: courtyardPbr.roughness,
    color: new Color(0xe9dcc2),
    roughness: 0.78,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.54,
  });
  applyWorldRoadUvShader(roadPlinthMat, 0.14, 0xe1e5e8, 0.95, 0.09, "plinths");

  // Polished gleaming brushed-brass 3D tramway rails & avenue brass fittings (`lapis_tramway` / `travertine_avenue`)
  const brassRailPbr = createPolishedBrassRailMaps(maxAniso);
  const roadRailMat = new MeshStandardMaterial({
    map: brassRailPbr.albedo,
    normalMap: brassRailPbr.normal,
    normalScale: new Vector2(0.68, 0.68),
    roughnessMap: brassRailPbr.roughness,
    color: new Color(0xe4b878),
    emissive: new Color(0x725014),
    emissiveIntensity: 0.18,
    roughness: 0.34,
    metalness: 0.78,
    envMap,
    envMapIntensity: 1.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // 4 Sumer-Steampunk Style Material Sets (lazy-caching Proxy: 0ms cold-boot cost when styled mode is inactive!)
  let currentEnvMap: Texture | null = envMap;
  const STEAMPUNK_STYLE_KEYS: readonly ArchitecturalStyleId[] = [
    "bastion_fort",
    "rotunda_arcade",
    "samarra_spiral",
    "aqueduct_conservatory",
  ];
  const materializedSteampunkStyles = new Map<ArchitecturalStyleId, SteampunkStyleMaterialSet>();

  const applySteampunkWhiteoutShader = (
    mat: MeshStandardMaterial,
    infoHex: number,
    infoRoughness = 0.94,
    _isEmissive = false,
    stageSurface: StageSurfaceKind = "building",
    groundY = 0.0,
  ): void => {
    markStageCovered(mat, stageSurface);
    const { shouldCrush, plateMode, flatPlateCol, flatPlateMix, topLift } = resolveStagePlateParams(stageSurface);
    const capScale = stageSurface === "landmark" ? STAGE_CAP_LANDMARK : STAGE_CAP_ORDINARY;
    const layerRank: StageLayerRankName = stageSurface === "ground" || stageSurface === "parcel" ? "plinths" : "relief";
    // Sprint 6 R2 Program Diet: ALL steampunk/skyscraper/citadel materials share ONE program via uniforms!
    const key = "eridu_sp_whiteout_v6_stage";
    const infoCol = new Color(infoHex);
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uInfoCol = { value: infoCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uStageShouldCrush = { value: shouldCrush ? 1.0 : 0.0 };
      shader.uniforms.uStagePlateMode = { value: plateMode };
      shader.uniforms.uStageFlatPlateCol = flatPlateCol;
      shader.uniforms.uStageFlatPlateMix = flatPlateMix;
      shader.uniforms.uStageTopLift = { value: topLift };
      bindStageUniforms(shader, capScale, groundY, layerRank);
      const vShader =
        `${STAGE_FLATTEN_VERT_UNIFORMS_GLSL}uniform float uStageShouldCrush;\nvarying vec3 vEriduWorldNormal;\nvarying vec3 vEriduPatinaPos;\n` +
        shader.vertexShader.replace(
          "#include <beginnormal_vertex>",
          `#include <beginnormal_vertex>\n${STAGE_BEGINNORMAL_GATED_GLSL}`,
        );
      shader.vertexShader = vShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        ${STAGE_FLATTEN_BEGINVERTEX_GLSL}
        vec4 _spWp = vec4(transformed, 1.0);
        vec3 _spWn = objectNormal;
        #ifdef USE_INSTANCING
          _spWp = instanceMatrix * _spWp;
          _spWn = mat3(instanceMatrix) * _spWn;
        #endif
        vEriduPatinaPos = (modelMatrix * _spWp).xyz;
        vEriduWorldNormal = normalize(mat3(modelMatrix) * _spWn);
        `,
      );
      const fShader =
        `${STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL}uniform float uWhiteout;\nuniform vec3 uInfoCol;\nuniform float uInfoRough;\nuniform float uStagePlateMode;\nuniform vec3 uStageFlatPlateCol;\nuniform float uStageFlatPlateMix;\nuniform float uStageTopLift;\nvarying vec3 vEriduWorldNormal;\nvarying vec3 vEriduPatinaPos;\n` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            float _effSpW = max(uWhiteout, uStageWhiteout);
            // #643: Subtle weathered stone patina & plinth base grounding so ashlar masonry never reads sterile/plastic.
            float _spPatina = fract(sin(dot(floor(vEriduPatinaPos.xz * 0.45 + vEriduPatinaPos.y * 0.25), vec2(127.1, 311.7))) * 43758.5453);
            float _spBaseWeath = 1.0 - smoothstep(0.0, 2.8, max(0.0, vEriduPatinaPos.y));
            vec3 _spTint = mix(vec3(0.95, 0.94, 0.91), vec3(1.03, 1.01, 0.97), _spPatina) * (1.0 - _spBaseWeath * 0.08);
            diffuseColor.rgb = mix(diffuseColor.rgb * _spTint, diffuseColor.rgb, _effSpW);
            ${UNIFIED_STAGE_PLATE_FRAG_GLSL("_effSpW")}
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            float _spRoughVar = clamp(roughnessFactor + (fract(sin(dot(floor(vEriduPatinaPos.xz * 0.55), vec2(269.5, 183.3))) * 43758.5453) - 0.5) * 0.09, 0.12, 0.98);
            roughnessFactor = mix(_spRoughVar, uInfoRough, max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor *= (1.0 - max(uWhiteout, uStageWhiteout));
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            totalEmissiveRadiance *= (1.0 - max(uWhiteout, uStageWhiteout));
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, fShader);
    };
  };
  applySteampunkWhiteoutShader(roadRailMat, 0xd4dae0, 0.92, true, "ground");

  const applyStageMaterialHook: ObservatoryMaterials["applyStageMaterialHook"] = (mat, opts) => {
    const surfaceKind = opts?.surfaceKind ?? (opts?.landmark ? "landmark" : "building");
    applySteampunkWhiteoutShader(
      mat,
      opts?.infoHex ?? 0xe2e6ea,
      opts?.infoRoughness ?? 0.92,
      Boolean(opts?.isEmissive),
      surfaceKind,
      opts?.groundY ?? 0.0,
    );
  };

  // B3: Track textures upgraded in place to Nano Banana WebP maps so procedural idle swaps never overwrite them.
  const romanUpgradedTextures = new WeakSet<Texture>();
  let romanUpgradeActive = false;

  const upgradeSingleRomanTexture = (tex: Texture | null | undefined, url: string): Promise<boolean> => {
    if (!tex || !url) return Promise.resolve(false);
    // Use 256² baked AVIF/WebP on interactive tier so upgrades share cached decodes with the PBR texture array.
    const tier = currentTexResolution > 256 ? "hero" : "base";
    return upgradeTexture(tex, url, {
      tier,
      maxAniso,
      renderer,
      isDisposed: () => materialsDisposed,
    }).then((ok) => {
      if (ok) romanUpgradedTextures.add(tex);
      return ok;
    });
  };

  const upgradeStyleGlazedToRomanLapis = (styleSet: SteampunkStyleMaterialSet): void => {
    if (styleSet.glazed.map) {
      void upgradeSingleRomanTexture(styleSet.glazed.map, ROMAN_TEXTURE_URLS.eridu_lapis_frieze.albedo);
    }
    if (styleSet.glazed.normalMap) {
      void upgradeSingleRomanTexture(styleSet.glazed.normalMap, ROMAN_TEXTURE_URLS.eridu_lapis_frieze.normal);
    }
  };

  const getOrCreateSteampunkStyle = (style: ArchitecturalStyleId): SteampunkStyleMaterialSet => {
    const cached = materializedSteampunkStyles.get(style);
    if (cached) return cached;
    const styleSet = createSingleSteampunkStyleMaterial(style, currentEnvMap, maxAniso);
    applySteampunkWhiteoutShader(styleSet.solid, 0xd8d3ca, 0.94, false);
    applySteampunkWhiteoutShader(styleSet.metallic, 0xd2d6dc, 0.92, false);
    applySteampunkWhiteoutShader(styleSet.glazed, 0xd4d9df, 0.92, false);
    applySteampunkWhiteoutShader(styleSet.emissive, 0xe4e7eb, 0.94, true);
    applySteampunkWhiteoutShader(styleSet.glass, 0xd9dfe5, 0.90, false);
    if (romanUpgradeActive) {
      upgradeStyleGlazedToRomanLapis(styleSet);
    }
    materializedSteampunkStyles.set(style, styleSet);
    return styleSet;
  };

  const steampunkStyles = new Proxy({} as Record<ArchitecturalStyleId, SteampunkStyleMaterialSet>, {
    get(_t, prop) {
      if (typeof prop === "string" && (STEAMPUNK_STYLE_KEYS as readonly string[]).includes(prop)) {
        return getOrCreateSteampunkStyle(prop as ArchitecturalStyleId);
      }
      return undefined;
    },
    has(_t, prop) {
      return typeof prop === "string" && (STEAMPUNK_STYLE_KEYS as readonly string[]).includes(prop);
    },
    ownKeys() {
      return [...STEAMPUNK_STYLE_KEYS];
    },
    getOwnPropertyDescriptor(_t, prop) {
      if (typeof prop === "string" && (STEAMPUNK_STYLE_KEYS as readonly string[]).includes(prop)) {
        return {
          enumerable: true,
          configurable: true,
          get: () => getOrCreateSteampunkStyle(prop as ArchitecturalStyleId),
        };
      }
      return undefined;
    },
  });

  // Lazy-on-demand Road Appearance PBR Sets: compile ONLY `travertine_avenue` at boot, others on first selection!
  const roadAppearanceCache = new Map<ConcreteRoadAppearanceId, RoadAppearanceTextureSet>();
  const getOrCreateRoadAppearance = (appearance: ConcreteRoadAppearanceId): RoadAppearanceTextureSet => {
    const cached = roadAppearanceCache.get(appearance);
    if (cached) return cached;
    const created = createSingleRoadAppearanceTextureSet(appearance, maxAniso);
    roadAppearanceCache.set(appearance, created);
    return created;
  };
  let activeRoadAppearance: ConcreteRoadAppearanceId = "travertine_avenue";
  getOrCreateRoadAppearance("travertine_avenue");

  let roadReady=false;
  const setRoadAppearance = (appearance: ConcreteRoadAppearanceId): void => {
    if(roadReady && appearance===activeRoadAppearance)return;
    roadReady=true;
    const next = getOrCreateRoadAppearance(appearance);
    activeRoadAppearance = next.id;

    // #643: Keep late-game `lapis_tramway` roads grounded on weathered Roman travertine/basalt flagstones
    // with restrained recessed lapis curb inlay & muted bronze instead of garish bright blue-and-gold textures.
    const flagstoneBase = next.id === "lapis_tramway" ? getOrCreateRoadAppearance("travertine_avenue") : next;
    const applyRoadPbr = (mat: MeshStandardMaterial, roughDelta = 0, metalDelta = 0) => {
      mat.map = flagstoneBase.road.albedo;
      mat.normalMap = flagstoneBase.road.normal;
      mat.roughnessMap = flagstoneBase.road.roughness;
      mat.normalScale.set(flagstoneBase.roadNormalScale, flagstoneBase.roadNormalScale);
      mat.roughness = Math.max(0.54, Math.min(0.96, flagstoneBase.roadRoughness + roughDelta));
      mat.metalness = Math.max(0.0, Math.min(0.18, flagstoneBase.roadMetalness + metalDelta));
      mat.needsUpdate = true;
    };

    applyRoadPbr(roadHighwayMat, -0.02, 0.01);
    applyRoadPbr(roadImperialMat, -0.04, 0.02);
    applyRoadPbr(roadLocalMat, 0.0, 0.0);
    applyRoadPbr(roadJunctionMat, 0.0, 0.0);

    const applyCurbPbr = (mat: MeshStandardMaterial) => {
      // Understated sunlit Roman travertine sidewalk flagstones for Classic `travertine_avenue` (#957):
      // eliminates loud red railway-sleeper stripes on raised sidewalks!
      if (next.id === "travertine_avenue") {
        mat.map = courtyardPbr.albedo;
        mat.normalMap = courtyardPbr.normal;
        mat.roughnessMap = courtyardPbr.roughness;
        mat.color.setHex(0xe8dcc4);
      } else {
        mat.map = next.curb.albedo;
        mat.normalMap = next.curb.normal;
        mat.roughnessMap = next.curb.roughness;
        mat.color.setHex(next.curbColorHex);
      }
      mat.needsUpdate = true;
    };
    applyCurbPbr(roadCurbMat);
    applyCurbPbr(roadPlinthMat);

    // Keep Castle Plaza, Guild Plazas & urban courtyards permanently on warm travertine flagstone PBR
    // (never overwrite with 1D striped curb maps!) — tint subtly per road tier only.
    const courtyardTintByRoad: Record<ConcreteRoadAppearanceId, number> = {
      earth_cobble: 0xdfd0b4,
      travertine_avenue: 0xe9dcc2,
      basalt_bastion: 0xd9d1c2,
      lapis_tramway: 0xe4d7be,
    };
    courtyardStoneMat.color.setHex(courtyardTintByRoad[next.id]);
    courtyardStoneMat.needsUpdate = true;

    impBasaltCol.setHex(next.id === "lapis_tramway" ? 0x4b4640 : next.highwayTrim.basaltHex);
    impBronzeCol.setHex(next.id === "lapis_tramway" ? 0x7c6848 : next.highwayTrim.bronzeHex);
    impDividerCol.setHex(next.id === "lapis_tramway" ? 0x5d574f : next.highwayTrim.dividerHex);
    impKerbCol.setHex(next.id === "lapis_tramway" ? 0xd8ccb4 : next.highwayTrim.kerbHex);
    impTramTrackUniform.value = next.highwayTrim.railTrackStrength;
    impBronzeTrimUniform.value = next.id === "earth_cobble" ? 0.0 : 1.0;
  };

  const courtyardStoneMat = new MeshStandardMaterial({
    map: courtyardPbr.albedo,
    normalMap: courtyardPbr.normal,
    normalScale: new Vector2(0.88, 0.88),
    roughnessMap: courtyardPbr.roughness,
    color: new Color(0xe7d9be),
    roughness: 0.76,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.58,
    polygonOffset: false,
    depthWrite: true,
  });
  applyWorldRoadUvShader(courtyardStoneMat, 0.14, 0xe1e5e8, 0.95, 0.10, "pads");

  const parkGrassMat = new MeshStandardMaterial({
    map: parkGrassPbr.albedo,
    normalMap: parkGrassPbr.normal,
    normalScale: new Vector2(0.82, 0.82),
    roughnessMap: parkGrassPbr.roughness,
    color: new Color(0xffffff),
    roughness: 0.92,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.38,
  });
  applyOrganicGroundShader(parkGrassMat, 0.16, 0xd8dde1, 0.95, 0.58);

  const roadDirtMat = new MeshStandardMaterial({
    map: roadDirtTex,
    normalMap: flatNormalTex,
    roughnessMap: whiteLinearTex,
    roughness: 0.95,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.35,
  });
  applyStandardWhiteoutShader(roadDirtMat, 0xc6b79c, 0.96, "road", "roads");
  const dirtShader=roadDirtMat.onBeforeCompile;
  roadDirtMat.customProgramCacheKey=()=>"eridu-cart-ruts-v1";
  roadDirtMat.onBeforeCompile=(shader,renderer)=>{
    dirtShader.call(roadDirtMat,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",`
      #include <map_fragment>
      vec2 p=vEriduWorldPos.xz;
      float grit=fract(sin(dot(floor(p*6.),vec2(12.99,76.8)))*43658.);
      float offset=abs(vMapUv.y-.5+.017*sin(vMapUv.x*4.)+.022*(grit-.5));
      float tread=1.-smoothstep(.043,.115,abs(offset-.235));
      float grass=smoothstep(.35,.52,offset)+.37*(1.-smoothstep(.0,.13,offset));
      vec3 loam=mix(vec3(.39,.247,.131),vec3(.61,.43,.24),tread);
      diffuseColor.rgb=mix(loam,vec3(.14,.155,.073),grass)*(.9+.21*grit+.08*sin(dot(p,vec2(.8,1.3))));
    `);
  };

  const roadCobbleMat = new MeshStandardMaterial({
    map: roadCobbleTex,
    normalMap: flatNormalTex,
    roughnessMap: whiteLinearTex,
    roughness: 0.9,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.42,
  });
  applyStandardWhiteoutShader(roadCobbleMat, 0xc6b79c, 0.95, "road", "roads");

  const roadPavedMat = new MeshStandardMaterial({
    map: roadPavedTex,
    normalMap: flatNormalTex,
    roughnessMap: whiteLinearTex,
    roughness: 0.85,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.48,
  });
  applyStandardWhiteoutShader(roadPavedMat, 0xc6b79c, 0.94, "road", "roads");

  const flattenedPadMat = new MeshStandardMaterial({
    map: paperWhiteTex,
    color: new Color(0xd6d0c4),
    roughness: 0.94,
    metalness: 0.0,
    envMap,
    envMapIntensity: 0.25,
  });
  applyStandardWhiteoutShader(flattenedPadMat, 0xe4e8ec, 0.95, "ground", "pads");

  const policyHeatMat = new MeshStandardMaterial({
    map: paperWhiteTex,
    color: new Color(0xffffff),
    roughness: 0.86,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.35,
  });
  applyShadowSuppressShader(policyHeatMat);

  const awakeColumnMat = new MeshStandardMaterial({
    map: paperWhiteTex,
    color: new Color(0xffffff),
    roughness: 0.66,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.45,
  });
  applyShadowSuppressShader(awakeColumnMat);

  // Crisp non-blooming vector & overlay materials
  const circuitInwardMat = new MeshBasicMaterial({
    color: new Color(0x0ea5e9),
    toneMapped: false,
  });
  const circuitOutwardMat = new MeshBasicMaterial({
    color: new Color(0x10b981),
    toneMapped: false,
  });
  const circuitActionMat = new MeshBasicMaterial({
    color: new Color(0xf59e0b),
    toneMapped: false,
  });

  const signalLinkMat = new MeshBasicMaterial({
    color: new Color(0x1d4ed8),
    toneMapped: false,
  });
  const signalCoverageMat = new MeshBasicMaterial({
    color: new Color(0x60a5fa),
    transparent: true,
    opacity: 0.11,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const signalBrokenMat = new MeshBasicMaterial({
    color: new Color(0xef4444),
    toneMapped: false,
  });

  const tradeGoodMats: Record<string, MeshBasicMaterial> = {};
  for (const [good, cssHex] of Object.entries({ ...GOOD_COLOR, ...COMMODITY_COLORS })) {
    tradeGoodMats[good] = new MeshBasicMaterial({
      color: new Color(cssHex),
      toneMapped: false,
    });
  }

  let loadedFlag = false;
  const trackedTextures: Texture[] = [
    flatNormalTex,
    whiteLinearTex,
    paperWhiteTex,
    waterRippleNormal,
    meadow.albedo,
    meadow.normal,
    troweledPlasterPbr.albedo,
    troweledPlasterPbr.neutralAlbedo,
    troweledPlasterPbr.normal,
    troweledPlasterPbr.roughness,
    cedarTimberPbr.albedo,
    cedarTimberPbr.neutralAlbedo,
    cedarTimberPbr.normal,
    cedarTimberPbr.roughness,
    dressedStonePbr.albedo,
    dressedStonePbr.neutralAlbedo,
    dressedStonePbr.normal,
    dressedStonePbr.roughness,
    weatheredBrickPbr.albedo,
    weatheredBrickPbr.neutralAlbedo,
    weatheredBrickPbr.normal,
    weatheredBrickPbr.roughness,
    wheatTex,
    cropFurrowNormal,
    flaxTex,
    clayPitTex,
    roadDirtTex,
    roadCobbleTex,
    roadPavedTex,
    roadSeamlessPbr.albedo,
    roadSeamlessPbr.normal,
    roadSeamlessPbr.roughness,
    courtyardPbr.albedo,
    courtyardPbr.normal,
    courtyardPbr.roughness,
    parkGrassPbr.albedo,
    parkGrassPbr.normal,
    parkGrassPbr.roughness,
    riverBankPbr.albedo,
    riverBankPbr.normal,
    riverBankPbr.roughness,
    quayWallPbr.albedo,
    quayWallPbr.normal,
    quayWallPbr.roughness,
    strataMicro.albedo,
    strataMicro.normal,
    foliagePbr.albedo,
    foliagePbr.neutralAlbedo,
    foliagePbr.normal,
    foliagePbr.roughness,
    rockStrataPbr.albedo,
    rockStrataPbr.normal,
    rockStrataPbr.roughness,
    roofShingle.albedo,
    roofShingle.normal,
    roofShingle.roughness,
    archMicro.albedo,
    archMicro.normal,
    archMicro.roughness,
    canopyBroadleafTex,
    canopyCypressTex,
    envMap,
  ];

  // Zero-allocation <0.01ms InfoView / Split Compare uniform toggles (zero texture/map swaps or sunLight.castShadow churn)
  // All non-City lenses tween cleanly over 420ms via `stageUniforms.uStageWhiteout`; `uWhiteout` stays 0 (except Split Compare right pass).
  const applyInfoViewMaterials = (view: InfoView): void => {
    const isTrade = view === "trade";
    whiteoutUniform.value = 0.0;
    tradeFlattenUniform.value = isTrade ? 1.0 : 0.0;
    viewShadowsDisabled = false;
    syncDisableShadows();
    flattenedPadMat.color.setHex(STAGE_PLATE_PALETTES[activePlateTheme].parcel);
  };

  const setSplitViewUniforms = (
    whiteout: number,
    flatten: number,
    disableShadows = 0,
  ): void => {
    whiteoutUniform.value = whiteout;
    tradeFlattenUniform.value = flatten;
    viewShadowsDisabled = disableShadows > 0.5;
    syncDisableShadows();
  };

  const setUserShadowsDisabled = (disabled: boolean): void => {
    userShadowsDisabled = Boolean(disabled);
    syncDisableShadows();
  };

  const setPlateTheme = (theme: StagePlateTheme): void => {
    activePlateTheme = theme === "dark" ? "dark" : "light";
    applyStagePlateTheme(stageUniforms, activePlateTheme);
    flattenedPadMat.color.setHex(STAGE_PLATE_PALETTES[activePlateTheme].parcel);
  };

  // All dedicated procedural PBR maps are crisp on frame 0 (never overwrite troweled plaster with brick atlas!)
  loadedFlag = true;
  const atlasesReady = Promise.resolve(true).then((ok) => {
    onAtlasesLoaded?.();
    return ok;
  });

  const updateMaterials = (elapsedSec: number): void => {
    timeUniform.value = elapsedSec;
    waterRippleNormal.offset.set(elapsedSec * 0.014, elapsedSec * 0.008);
  };

  const envMaterials: MeshStandardMaterial[] = [
    assetBodyMat,
    assetRoofMat,
    assetBodyFlatMat,
    assetRoofFlatMat,
    assetFoliageMat,
    assetFoliageFlatMat,
    assetReedsSwayMat,
    assetPlasterMat,
    assetPlasterFlatMat,
    assetTimberMat,
    assetTimberFlatMat,
    assetStoneMat,
    assetStoneFlatMat,
    assetBrickMat,
    assetBrickFlatMat,
    treeCanopyBroadleafMat,
    treeCanopyCypressMat,
    valleyTerrainMat,
    meadowTerrainMat,
    hexGroundMat,
    townEarthMat,
    riverBankMat,
    quayWallMat,
    riverWaterMat,
    plasterWallMat,
    roofTintMat,
    timberMat,
    brickStoneMat,
    weatheredBrickMat,
    dressedStoneMat,
    cropWheatMat,
    cropFlaxMat,
    clayPitMat,
    foliageMat,
    rockMat,
    agentMeepleMat,
    agentGlowMat,
    roadHighwayMat,
    roadImperialMat,
    roadLocalMat,
    roadJunctionMat,
    roadCurbMat,
    roadPlinthMat,
    roadRailMat,
    courtyardStoneMat,
    parkGrassMat,
    roadDirtMat,
    roadCobbleMat,
    roadPavedMat,
    flattenedPadMat,
    policyHeatMat,
    awakeColumnMat,
  ];

  const envMaterialSet = new Set<MeshStandardMaterial>(envMaterials);

  const registerEnvMaterial = (mat: MeshStandardMaterial): void => {
    if (!mat) return;
    if (!envMaterialSet.has(mat)) {
      envMaterialSet.add(mat);
      envMaterials.push(mat);
    }
    if (mat.envMap !== currentEnvMap) {
      mat.envMap = currentEnvMap;
    }
  };

  const setEnvironmentMap = (nextEnv: Texture): void => {
    if (!nextEnv || nextEnv === currentEnvMap) return;
    currentEnvMap = nextEnv;
    for (let i = 0; i < envMaterials.length; i++) {
      envMaterials[i]!.envMap = nextEnv;
    }
    for (const styleSet of materializedSteampunkStyles.values()) {
      for (let i = 0; i < styleSet.all.length; i++) {
        styleSet.all[i]!.envMap = nextEnv;
      }
    }
  };

  const setAtmosphere = (preset: AtmospherePreset): void => {
    applyWaterAtmosphere(preset);
  };

  const setSunDirection = (dir: Vector3): void => {
    if (dir && Number.isFinite(dir.x) && Number.isFinite(dir.y) && Number.isFinite(dir.z) && dir.lengthSq() > 1e-6) {
      waterSunDir.copy(dir).normalize();
    }
  };

  const setMachineEraAtmosphere = (active: boolean, progress: number): void => {
    const p = active ? Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)) : 0;
    eraCopperUniform.value = p;
    eraWarmthUniform.value = p * 0.45;
    eraNightUniform.value = p * 0.25;
    machineNight = p * 0.75;
    if (waterProgress === 1) windowFraction.value = Math.max(machineNight, atmospherePalette(waterLook).windowsLit);
  };

  let materialsDisposed = false;
  let bootTexturesInitialized = false;
  let idleUpgradeScheduled = false;
  let idleUpgradeTimer: ReturnType<typeof setTimeout> | null = null;
  let idleUpgradeArrivalUnsub: (() => void) | null = null;
  let currentTexResolution = _proceduralTexSize;
  let upgradeStartMs: number | null = null;
  let upgradeDoneMs: number | null = null;
  let upgradeLongestTaskMs = 0;
  let upgradeTasksCompleted = 0;
  let upgradeTotalTasks = 21;
  let idleGate: IdleProceduralGate | null = null;

  // Sprint 6 R2 (P3): Pre-upload Frame-1 atlases & shared shader textures during the compile hold
  // so GPU texture uploads & mipmap generation never stall `firstDraw`!
  const initBootTextures = (targetRenderer: WebGLRenderer = renderer): void => {
    if (bootTexturesInitialized || materialsDisposed) return;
    const initTex = (targetRenderer as unknown as { initTexture?: (t: Texture) => void }).initTexture;
    if (typeof initTex !== "function") {
      bootTexturesInitialized = true;
      return;
    }
    bootTexturesInitialized = true;
    const bootTextures: Texture[] = [
      flatNormalTex,
      whiteLinearTex,
      paperWhiteTex,
      lattice,
      ...(clouds.uCloudField.value.image ? [clouds.uCloudField.value] : []),
      shade.texture,
      envMap,
      waterRippleNormal,
      meadow.albedo,
      meadow.normal,
      strataMicro.albedo,
      strataMicro.normal,
      riverBankPbr.albedo,
      riverBankPbr.normal,
      riverBankPbr.roughness,
      quayWallPbr.albedo,
      quayWallPbr.normal,
      quayWallPbr.roughness,
      archMicro.albedo,
      archMicro.normal,
      archMicro.roughness,
      roofShingle.albedo,
      roofShingle.normal,
      roofShingle.roughness,
      troweledPlasterPbr.albedo,
      troweledPlasterPbr.neutralAlbedo,
      troweledPlasterPbr.normal,
      troweledPlasterPbr.roughness,
      cedarTimberPbr.albedo,
      cedarTimberPbr.neutralAlbedo,
      cedarTimberPbr.normal,
      cedarTimberPbr.roughness,
      dressedStonePbr.albedo,
      dressedStonePbr.neutralAlbedo,
      dressedStonePbr.normal,
      dressedStonePbr.roughness,
      weatheredBrickPbr.albedo,
      weatheredBrickPbr.neutralAlbedo,
      weatheredBrickPbr.normal,
      weatheredBrickPbr.roughness,
      foliagePbr.albedo,
      foliagePbr.neutralAlbedo,
      foliagePbr.normal,
      foliagePbr.roughness,
      rockStrataPbr.albedo,
      rockStrataPbr.normal,
      rockStrataPbr.roughness,
      canopyBroadleafTex,
      canopyCypressTex,
      courtyardPbr.albedo,
      courtyardPbr.normal,
      courtyardPbr.roughness,
      parkGrassPbr.albedo,
      parkGrassPbr.normal,
      parkGrassPbr.roughness,
      roadDirtTex,
    ];
    const activeRoad = roadAppearanceCache.get(activeRoadAppearance);
    if (activeRoad) {
      bootTextures.push(
        activeRoad.road.albedo,
        activeRoad.road.normal,
        activeRoad.road.roughness,
        activeRoad.curb.albedo,
        activeRoad.curb.normal,
        activeRoad.curb.roughness,
      );
    }
    const seen = new Set<Texture>();
    for (let i = 0; i < bootTextures.length; i++) {
      const tex = bootTextures[i];
      if (!tex || seen.has(tex)) continue;
      seen.add(tex);
      try {
        initTex.call(targetRenderer, tex);
      } catch {
        // Safe fallback on headless mock renderers
      }
    }
  };

  const swapTexImage = (dst: Texture, src: Texture, uploadRenderer?: WebGLRenderer): void => {
    if (romanUpgradedTextures.has(dst)) {
      try {
        src.dispose();
      } catch {
        // Ignore
      }
      return;
    }
    dst.dispose();
    dst.image = src.image;
    dst.needsUpdate = true;
    src.dispose();
    if (uploadRenderer) {
      const initTex = (uploadRenderer as unknown as { initTexture?: (t: Texture) => void }).initTexture;
      if (typeof initTex === "function") {
        try {
          initTex.call(uploadRenderer, dst);
        } catch {
          // Safe fallback on headless mock renderers
        }
      }
    }
  };

  interface TextureSwapPair {
    dst: Texture;
    src: Texture;
  }

  const makeUpgradeFamilyGenerators = (targetSize: number): Array<() => TextureSwapPair[]> => [
    () => {
      const prev = _proceduralTexSize;
      _proceduralTexSize = targetSize;
      try {
        const next = makeMeadowTextures(maxAniso);
        return [
          { dst: meadow.albedo, src: next.albedo },
          { dst: meadow.normal, src: next.normal },
        ];
      } finally {
        _proceduralTexSize = prev;
      }
    },
    () => {
      const prev = _proceduralTexSize;
      _proceduralTexSize = targetSize;
      try {
        const next = makeTroweledPlasterPbr(maxAniso);
        return [
          { dst: troweledPlasterPbr.albedo, src: next.albedo },
          { dst: troweledPlasterPbr.neutralAlbedo, src: next.neutralAlbedo },
          { dst: troweledPlasterPbr.normal, src: next.normal },
          { dst: troweledPlasterPbr.roughness, src: next.roughness },
        ];
      } finally {
        _proceduralTexSize = prev;
      }
    },
    () => {
      const prev = _proceduralTexSize;
      _proceduralTexSize = targetSize;
      try {
        const next = makeCedarTimberPbr(maxAniso);
        return [
          { dst: cedarTimberPbr.albedo, src: next.albedo },
          { dst: cedarTimberPbr.neutralAlbedo, src: next.neutralAlbedo },
          { dst: cedarTimberPbr.normal, src: next.normal },
          { dst: cedarTimberPbr.roughness, src: next.roughness },
        ];
      } finally {
        _proceduralTexSize = prev;
      }
    },
    () => {
      const prev = _proceduralTexSize;
      _proceduralTexSize = targetSize;
      try {
        const next = makeDressedStonePbr(maxAniso);
        return [
          { dst: dressedStonePbr.albedo, src: next.albedo },
          { dst: dressedStonePbr.neutralAlbedo, src: next.neutralAlbedo },
          { dst: dressedStonePbr.normal, src: next.normal },
          { dst: dressedStonePbr.roughness, src: next.roughness },
        ];
      } finally {
        _proceduralTexSize = prev;
      }
    },
    () => {
      const prev = _proceduralTexSize;
      _proceduralTexSize = targetSize;
      try {
        const next = makeWeatheredBrickPbr(maxAniso);
        return [
          { dst: weatheredBrickPbr.albedo, src: next.albedo },
          { dst: weatheredBrickPbr.neutralAlbedo, src: next.neutralAlbedo },
          { dst: weatheredBrickPbr.normal, src: next.normal },
          { dst: weatheredBrickPbr.roughness, src: next.roughness },
        ];
      } finally {
        _proceduralTexSize = prev;
      }
    },
    () => {
      const prev = _proceduralTexSize;
      _proceduralTexSize = targetSize;
      try {
        const next = makeMediterraneanRoofTextures(maxAniso);
        return [
          { dst: roofShingle.albedo, src: next.albedo },
          { dst: roofShingle.normal, src: next.normal },
          { dst: roofShingle.roughness, src: next.roughness },
        ];
      } finally {
        _proceduralTexSize = prev;
      }
    },
  ];

  // Sprint 6 R2 (P6): Defer idle texture upgrades until >= 1.2s after `onArrivalComplete` (with safe fallback)
  // and split upgrades to strictly ONE texture swap+upload per deadline-checked idle slice (`timeRemaining() > 12ms`),
  // suspending automatically while `isBusy?.()` reports active scroll, scrub, lens switch, or camera motion!
  const scheduleIdleTextureUpgrade = (delayMs = 1200, isBusy?: () => boolean): void => {
    const interactiveTarget = 256;
    if (idleUpgradeScheduled || materialsDisposed || currentTexResolution >= interactiveTarget) return;
    if (typeof document === "undefined") return;
    idleUpgradeScheduled = true;

    const minDelay = Math.max(0, Number.isFinite(delayMs) ? delayMs : 1200);
    const generators = makeUpgradeFamilyGenerators(interactiveTarget);
    const pendingSwaps: TextureSwapPair[] = [];
    // Skip bulk 256² procedural canvas regeneration upfront; Roman baked WebPs cover all 6 families,
    // and `idleGate` regenerates any individual family automatically if its baked file fails to load.
    let genIdx = generators.length;

    // B3: Queue ALL 10 seamless Nano Banana 512x512 WebP albedo+normal pairs for zero-permutation in-place upgrade.
    // Note: Do NOT overwrite alpha-cutout card masks (`canopyBroadleafTex`/`canopyCypressTex`); WebPs are opaque (`alpha=false`).
    const romanQueue: Array<[Texture | null | undefined, string]> = [
      // 1. Meadow terrain
      [meadow.albedo, ROMAN_TEXTURE_URLS.terrain_meadow.albedo],
      [meadow.normal, ROMAN_TEXTURE_URLS.terrain_meadow.normal],
      [strataMicro.albedo, ROMAN_TEXTURE_URLS.terrain_meadow.albedo],
      [strataMicro.normal, ROMAN_TEXTURE_URLS.terrain_meadow.normal],
      // 2. Farmland loam
      [clayPitTex, ROMAN_TEXTURE_URLS.farmland_loam.albedo],
      [cropFurrowNormal, ROMAN_TEXTURE_URLS.farmland_loam.normal],
      // 3. Coastal limestone rock
      [rockStrataPbr.albedo, ROMAN_TEXTURE_URLS.coastal_rock.albedo],
      [rockStrataPbr.normal, ROMAN_TEXTURE_URLS.coastal_rock.normal],
      [riverBankPbr.albedo, ROMAN_TEXTURE_URLS.coastal_rock.albedo],
      [riverBankPbr.normal, ROMAN_TEXTURE_URLS.coastal_rock.normal],
      // 4. Travertine ashlar (civic masonry, arches) and harbor quay ashlar
      [dressedStonePbr.albedo, ROMAN_TEXTURE_URLS.travertine_ashlar.albedo],
      [dressedStonePbr.normal, ROMAN_TEXTURE_URLS.travertine_ashlar.normal],
      [archMicro.albedo, ROMAN_TEXTURE_URLS.travertine_ashlar.albedo],
      [archMicro.normal, ROMAN_TEXTURE_URLS.travertine_ashlar.normal],
      [quayWallPbr.albedo, ROMAN_TEXTURE_URLS.harbor_quay_ashlar.albedo],
      [quayWallPbr.normal, ROMAN_TEXTURE_URLS.harbor_quay_ashlar.normal],
      // 5. Stucco plaster (houses & domestic walls)
      [troweledPlasterPbr.albedo, ROMAN_TEXTURE_URLS.stucco_plaster.albedo],
      [troweledPlasterPbr.normal, ROMAN_TEXTURE_URLS.stucco_plaster.normal],
      // 6. Terracotta tegula/imbrex tiles (roofs)
      [roofShingle.albedo, ROMAN_TEXTURE_URLS.terracotta_tiles.albedo],
      [roofShingle.normal, ROMAN_TEXTURE_URLS.terracotta_tiles.normal],
      // 7. Roman flagstone (courtyards + active travertine_avenue road set)
      [courtyardPbr.albedo, ROMAN_TEXTURE_URLS.roman_flagstone.albedo],
      [courtyardPbr.normal, ROMAN_TEXTURE_URLS.roman_flagstone.normal],
      // 8. Mediterranean foliage (volumetric crowns & shrubs)
      [foliagePbr.albedo, ROMAN_TEXTURE_URLS.mediterranean_foliage.albedo],
      [foliagePbr.normal, ROMAN_TEXTURE_URLS.mediterranean_foliage.normal],
      // 9. Roman cedar timber
      [cedarTimberPbr.albedo, ROMAN_TEXTURE_URLS.roman_timber.albedo],
      [cedarTimberPbr.normal, ROMAN_TEXTURE_URLS.roman_timber.normal],
      // 10. Roman brick
      [weatheredBrickPbr.albedo, ROMAN_TEXTURE_URLS.roman_brick.albedo],
      [weatheredBrickPbr.normal, ROMAN_TEXTURE_URLS.roman_brick.normal],
    ];
    const baseRoad = roadAppearanceCache.get("travertine_avenue");
    if (baseRoad) {
      romanQueue.push(
        [baseRoad.road.albedo, ROMAN_TEXTURE_URLS.roman_flagstone.albedo],
        [baseRoad.road.normal, ROMAN_TEXTURE_URLS.roman_flagstone.normal],
      );
    }
    // 10. Eridu lapis glaze frieze (already-materialized steampunk glazed slots; lazy ones upgrade in getOrCreateSteampunkStyle)
    for (const styleSet of materializedSteampunkStyles.values()) {
      romanQueue.push(
        [styleSet.glazed.map, ROMAN_TEXTURE_URLS.eridu_lapis_frieze.albedo],
        [styleSet.glazed.normalMap, ROMAN_TEXTURE_URLS.eridu_lapis_frieze.normal],
      );
    }
    let romanIdx = 0;

    // 6 family CPU builds + 21 single-texture swaps (2+4+4+4+4+3) + Nano Banana WebP upgrades
    upgradeTotalTasks = generators.length + 21 + romanQueue.length;

    type IdleDeadlineLike = { timeRemaining: () => number; didTimeout?: boolean };
    type RicFn = (cb: (deadline: IdleDeadlineLike) => void, opts?: { timeout: number }) => number;

    const scheduleIdleSlice = (fn: () => void): void => {
      if (materialsDisposed) return;
      const ric = (globalThis as { requestIdleCallback?: RicFn }).requestIdleCallback;
      if (typeof ric === "function") {
        ric(
          (deadline) => {
            if (materialsDisposed) return;
            if (isBusy?.() || (deadline && !deadline.didTimeout && deadline.timeRemaining() <= 12)) {
              idleUpgradeTimer = setTimeout(() => {
                idleUpgradeTimer = null;
                scheduleIdleSlice(fn);
              }, isBusy?.() ? 180 : 32);
              return;
            }
            fn();
          },
          { timeout: 1400 },
        );
      } else {
        idleUpgradeTimer = setTimeout(() => {
          idleUpgradeTimer = null;
          if (materialsDisposed) return;
          if (isBusy?.()) {
            scheduleIdleSlice(fn);
            return;
          }
          fn();
        }, 64);
      }
    };

    const gate = (idleGate = createIdleProceduralGate((family) => {
      scheduleIdleSlice(() => {
        for (const p of generators[IDLE_PROCEDURAL_FAMILIES.indexOf(family)]!()) swapTexImage(p.dst, p.src, renderer);
      });
    }));
    const familyOf = new Map<Texture, ProceduralFamily>([
      [meadow.albedo, "meadow"], [meadow.normal, "meadow"],
      [troweledPlasterPbr.albedo, "plaster"], [troweledPlasterPbr.normal, "plaster"],
      [cedarTimberPbr.albedo, "timber"], [cedarTimberPbr.normal, "timber"],
      [dressedStonePbr.albedo, "dressed_stone"], [dressedStonePbr.normal, "dressed_stone"],
      [weatheredBrickPbr.albedo, "brick"], [weatheredBrickPbr.normal, "brick"],
      [roofShingle.albedo, "roof"], [roofShingle.normal, "roof"],
    ]);

    const runNextSlice = (): void => {
      if (materialsDisposed || currentTexResolution >= interactiveTarget) {
        while (pendingSwaps.length > 0) {
          pendingSwaps.pop()?.src.dispose();
        }
        if (upgradeDoneMs === null) upgradeDoneMs = Math.round(performance.now() * 10) / 10;
        return;
      }
      if (upgradeStartMs === null) {
        upgradeStartMs = Math.round(performance.now() * 10) / 10;
      }
      const t0 = performance.now();
      if (pendingSwaps.length > 0) {
        // Strictly ONE texture swap + GPU pre-upload per idle slice!
        const pair = pendingSwaps.shift()!;
        try {
          swapTexImage(pair.dst, pair.src, renderer);
        } catch {
          try {
            pair.src.dispose();
          } catch {
            // Ignore
          }
        }
        upgradeTasksCompleted++;
      } else if (romanIdx < romanQueue.length) {
        romanUpgradeActive = true;
        const [tex, url] = romanQueue[romanIdx++]!;
        const upgrade = upgradeSingleRomanTexture(tex, url);
        const family = tex && familyOf.get(tex);
        if (family) gate.track(family, upgrade);
        upgradeTasksCompleted++;
      } else if (genIdx < generators.length) {
        const family = IDLE_PROCEDURAL_FAMILIES[genIdx]!;
        const gen = generators[genIdx++]!;
        try {
          const pairs = gate.shouldRegenerate(family) ? gen() : [];
          for (let i = 0; i < pairs.length; i++) {
            pendingSwaps.push(pairs[i]!);
          }
        } catch {
          // Headless fallback safe
        }
        upgradeTasksCompleted++;
      }
      const taskMs = Math.round((performance.now() - t0) * 10) / 10;
      if (taskMs > upgradeLongestTaskMs) upgradeLongestTaskMs = taskMs;

      if (pendingSwaps.length > 0 || romanIdx < romanQueue.length || genIdx < generators.length) {
        scheduleIdleSlice(runNextSlice);
      } else {
        currentTexResolution = interactiveTarget;
        upgradeDoneMs = Math.round(performance.now() * 10) / 10;
        if (!pbrArrayHydrating && !pbrArrayHydrated && !materialsDisposed) {
          pbrArrayHydrating = true;
          (globalThis as Record<string, unknown>).__ERIDU_PBR_READY__ = false;
          const arraySize = _proceduralTexSize <= 256 ? 256 : 512;
          void hydratePbrArrayPair(pbrAlbedoArray, pbrNormalArray, {
            size: arraySize,
            maxAniso,
            isDisposed: () => materialsDisposed,
            renderer,
            uniforms: { albedo: pbrAlbedoArrayUniform, normal: pbrNormalArrayUniform },
          }).then((ok) => {
            if (!ok || materialsDisposed) return;
            pbrArrayHydrated = true;
            pbrArrayReadyUniform.value = 1.0;
            (globalThis as Record<string, unknown>).__ERIDU_PBR_READY__ = true;
          });
        }
      }
    };

    let started = false;
    const startAfterDelay = (waitMs: number): void => {
      if (started || materialsDisposed) return;
      started = true;
      if (idleUpgradeArrivalUnsub) {
        idleUpgradeArrivalUnsub();
        idleUpgradeArrivalUnsub = null;
      }
      if (idleUpgradeTimer !== null) {
        clearTimeout(idleUpgradeTimer);
        idleUpgradeTimer = null;
      }
      if (waitMs <= 0) {
        scheduleIdleSlice(runNextSlice);
      } else {
        idleUpgradeTimer = setTimeout(() => {
          idleUpgradeTimer = null;
          if (!materialsDisposed) scheduleIdleSlice(runNextSlice);
        }, waitMs);
      }
    };

    let events: ReturnType<typeof getArrivalEvents> = [];
    try {
      events = getArrivalEvents();
    } catch {
      events = [];
    }
    const began = events.some((e) => e.kind === "begin");
    const finished = events.find((e) => e.kind === "finish");
    if (began && !finished) {
      idleUpgradeArrivalUnsub = onArrivalComplete(() => {
        startAfterDelay(minDelay);
      });
      // Safe fallback in case arrival dismissed silently or in headless harness
      idleUpgradeTimer = setTimeout(() => {
        idleUpgradeTimer = null;
        startAfterDelay(minDelay);
      }, 3500);
    } else if (finished) {
      const elapsedSinceReveal = Math.max(0, performance.now() - finished.tsMs);
      startAfterDelay(Math.max(0, minDelay - elapsedSinceReveal));
    } else {
      startAfterDelay(minDelay);
    }
  };

  const getTextureUpgradeStats = () => ({
    currentTexResolution,
    upgradeStartMs,
    upgradeDoneMs,
    upgradeDurationMs:
      upgradeStartMs !== null && upgradeDoneMs !== null
        ? Math.round((upgradeDoneMs - upgradeStartMs) * 10) / 10
        : null,
    longestTaskMs: upgradeLongestTaskMs,
    tasksCompleted: upgradeTasksCompleted,
    totalTasks: upgradeTotalTasks,
    ...idleGate?.telemetry(),
  });

  const setTextureTier = (tier: "interactive" | "studio" | "cinema_4k"): void => {
    if (materialsDisposed || typeof document === "undefined") return;
    const targetSize = tier === "cinema_4k" ? 1024 : tier === "studio" ? 512 : currentTexResolution;
    if (targetSize <= currentTexResolution) return;
    const generators = makeUpgradeFamilyGenerators(targetSize);
    for (let i = 0; i < generators.length; i++) {
      try {
        const pairs = generators[i]!();
        for (let j = 0; j < pairs.length; j++) {
          const p = pairs[j]!;
          swapTexImage(p.dst, p.src);
        }
      } catch {
        /* headless fallback safe */
      }
    }
    currentTexResolution = targetSize;
  };

  const dispose = (): void => {
    materialsDisposed = true;
    if (idleUpgradeTimer !== null) {
      clearTimeout(idleUpgradeTimer);
      idleUpgradeTimer = null;
    }
    if (idleUpgradeArrivalUnsub) {
      idleUpgradeArrivalUnsub();
      idleUpgradeArrivalUnsub = null;
    }
    for (const tex of trackedTextures) tex.dispose();
    pbrAlbedoArrayUniform.value.dispose();
    pbrNormalArrayUniform.value.dispose();
    releaseField(renderer);
    lattice.dispose();
    districtMasonry.wall.dispose();
    districtMasonry.roof.dispose();
    assetBodyMat.dispose();
    assetRoofMat.dispose();
    assetBodyFlatMat.dispose();
    assetRoofFlatMat.dispose();
    assetFoliageMat.dispose();
    assetFoliageFlatMat.dispose();
    assetReedsSwayMat.dispose();
    assetPlasterMat.dispose();
    assetPlasterFlatMat.dispose();
    assetTimberMat.dispose();
    assetTimberFlatMat.dispose();
    assetStoneMat.dispose();
    assetStoneFlatMat.dispose();
    assetBrickMat.dispose();
    assetBrickFlatMat.dispose();
    valleyTerrainMat.dispose();
    shade.texture.dispose();
    meadowTerrainMat.dispose();
    hexGroundMat.dispose();
    townEarthMat.dispose();
    riverBankMat.dispose();
    quayWallMat.dispose();
    riverWaterMat.dispose();
    plasterWallMat.dispose();
    roofTintMat.dispose();
    timberMat.dispose();
    brickStoneMat.dispose();
    weatheredBrickMat.dispose();
    dressedStoneMat.dispose();
    cropWheatMat.dispose();
    cropFlaxMat.dispose();
    clayPitMat.dispose();
    foliageMat.dispose();
    treeCanopyBroadleafMat.dispose();
    treeCanopyCypressMat.dispose();
    treeCanopyBroadleafDepthMat.dispose();
    treeCanopyCypressDepthMat.dispose();
    rockMat.dispose();
    agentMeepleMat.dispose();
    agentGlowMat.dispose();
    roadHighwayMat.dispose();
    roadImperialMat.dispose();
    roadLocalMat.dispose();
    roadJunctionMat.dispose();
    roadCurbMat.dispose();
    roadPlinthMat.dispose();
    roadRailMat.dispose();
    brassRailPbr.dispose();
    for (const styleSet of materializedSteampunkStyles.values()) styleSet.dispose();
    materializedSteampunkStyles.clear();
    for (const roadSet of roadAppearanceCache.values()) roadSet.dispose();
    roadAppearanceCache.clear();
    courtyardStoneMat.dispose();
    parkGrassMat.dispose();
    roadDirtMat.dispose();
    roadCobbleMat.dispose();
    roadPavedMat.dispose();
    flattenedPadMat.dispose();
    policyHeatMat.dispose();
    awakeColumnMat.dispose();
    circuitInwardMat.dispose();
    circuitOutwardMat.dispose();
    circuitActionMat.dispose();
    signalLinkMat.dispose();
    signalCoverageMat.dispose();
    signalBrokenMat.dispose();
    for (const mat of Object.values(tradeGoodMats)) mat.dispose();
  };

  return {
    districtMasonry,
    assetBodyMat,
    assetRoofMat,
    assetBodyFlatMat,
    assetRoofFlatMat,
    assetFoliageMat,
    assetFoliageFlatMat,
    assetReedsSwayMat,
    assetPlasterMat,
    assetPlasterFlatMat,
    assetTimberMat,
    assetTimberFlatMat,
    assetStoneMat,
    assetStoneFlatMat,
    assetBrickMat,
    assetBrickFlatMat,
    treeCanopyBroadleafMat,
    treeCanopyCypressMat,
    treeCanopyBroadleafDepthMat,
    treeCanopyCypressDepthMat,
    valleyTerrainMat,
    meadowTerrainMat,
    hexGroundMat,
    townEarthMat,
    riverBankMat,
    quayWallMat,
    riverWaterMat,
    plasterWallMat,
    roofTintMat,
    timberMat,
    brickStoneMat,
    weatheredBrickMat,
    dressedStoneMat,
    cropWheatMat,
    cropFlaxMat,
    clayPitMat,
    foliageMat,
    rockMat,
    agentMeepleMat,
    agentGlowMat,
    steampunkStyles,
    roadHighwayMat,
    roadImperialMat,
    roadLocalMat,
    roadJunctionMat,
    roadCurbMat,
    roadPlinthMat,
    roadRailMat,
    courtyardStoneMat,
    parkGrassMat,
    roadDirtMat,
    roadCobbleMat,
    roadPavedMat,
    flattenedPadMat,
    policyHeatMat,
    awakeColumnMat,
    circuitInwardMat,
    circuitOutwardMat,
    circuitActionMat,
    signalLinkMat,
    signalCoverageMat,
    signalBrokenMat,
    tradeGoodMats,
    uniforms: {
      uTime: timeUniform,
      uWhiteout: whiteoutUniform,
      uTradeFlatten: tradeFlattenUniform,
      uDisableShadows: disableShadowsUniform,
    },
    stageUniforms,
    pmremBakeMs,
    applyStageMaterialHook,
    envMap,
    get atlasesLoaded() {
      return loadedFlag;
    },
    atlasesReady,
    applyInfoViewMaterials,
    setSplitViewUniforms,
    setUserShadowsDisabled,
    setPlateTheme,
    updateMaterials,
    setCloudShadows: (strength: number) => {
      shadowTarget = Math.max(0, Math.min(0.6, Number.isFinite(strength) ? strength : 0));
      if (waterProgress === 1 || !shadowTarget) cloudStrengthUniform.value = shadowTarget;
    },
    getCloudShadowStrength: () => cloudStrengthUniform.value,
    setEnvironmentMap,
    registerEnvMaterial,
    setAtmosphere,
    setSunDirection,
    setCoastalWater,
    setWindowPower: (power: number) => { windowPower = power; },
    setMachineEraAtmosphere,
    setRoadAppearance,
    getRoadAppearance: () => activeRoadAppearance,
    scheduleIdleTextureUpgrade,
    initBootTextures,
    getTextureUpgradeStats,
    setTextureTier,
    dispose,
  };
}

const FUSED_LUT_BYPASS_RE = /gl_FragColor\s*=\s*base;\s*return;/;
const FUSED_LUT_FINAL_RE = /gl_FragColor\s*=\s*vec4\(outCol,\s*base\.a\);/;

/**
 * Pure helper that fuses Three.js `#include <tonemapping_fragment>` and
 * `#include <colorspace_fragment>` directly into the Filmic LUT fragment shader
 * on both exit paths (early bypass & graded output), eliminating a redundant
 * full-screen HalfFloat round-trip + `OutputPass` draw. Throws cleanly if the
 * upstream `createFilmicLutShaderConfig` markers ever drift.
 */
export function buildFusedFilmicLutOutputFragmentShader(baseFrag: string): string {
  if (!FUSED_LUT_BYPASS_RE.test(baseFrag)) {
    throw new Error("buildFusedFilmicLutOutputFragmentShader: missing bypass marker `gl_FragColor = base; return;`");
  }
  if (!FUSED_LUT_FINAL_RE.test(baseFrag)) {
    throw new Error(
      "buildFusedFilmicLutOutputFragmentShader: missing final output marker `gl_FragColor = vec4(outCol, base.a);`",
    );
  }
  return baseFrag
    .replace(
      FUSED_LUT_BYPASS_RE,
      "gl_FragColor = base;\n          #include <tonemapping_fragment>\n          #include <colorspace_fragment>\n          return;",
    )
    .replace(
      FUSED_LUT_FINAL_RE,
      "gl_FragColor = vec4(outCol, base.a);\n          #include <tonemapping_fragment>\n          #include <colorspace_fragment>",
    );
}

export function createLightingAndPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  /** `crisp`: hardware multisampling on the scene pass and up to 1.75 pixel density, for a framed stage of the site. */
  opts: { readonly crisp?: boolean } = {},
): LightingAndPost {
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;

  const field = acquireField(renderer);
  const clouds = field.uniforms;
  const initial = atmospherePalette();
  const initialPhotoLook = SKY_PHOTO_LOOKS[resolveAtmospherePreset()];
  const skyDayTexture = createSkyPhotoTexture();
  const skyNightTexture = createSkyPhotoTexture();
  const skyGeo = new SphereGeometry(1, 32, 20);
  const skyMat = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, toneMapped: true,
    uniforms: {
      ...clouds,
      uTime: clouds.uCloudTime,
      uZenithColor: { value: new Color(initial.zenith) },
      uHorizonColor: { value: new Color(initial.horizon) },
      uGroundColor: { value: new Color(initial.skyGround) },
      uSunColor: { value: new Color(initial.sunColor) },
      uDiscTop: { value: new Color(initial.discTop) },
      uDiscScale: { value: 1 },
      uDiscBottom: { value: new Color(initial.discBottom) },
      uSkyCityMode: { value: 1 },
      uAirColor: { value: new Color(initial.horizon) },
      uHaze: { value: 0.5 },
      // The photographic sky. Each photo counts in `uSkyPhotoReady` once it is on the GPU, so nothing samples an empty one.
      uSkyDay: { value: skyDayTexture },
      uSkyNight: { value: skyNightTexture },
      uSkyPhotoReady: { value: new Vector2(0, 0) },
      uSkyPhoto: { value: 1 },
      uSkyPhotoNight: { value: initialPhotoLook.night },
      uSkyPhotoTint: { value: initialPhotoLook.tint },
      uSkyStars: { value: initialPhotoLook.stars },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        // Ignore dome translation, including vertical camera motion. Pin depth at the far plane.
        vWorldDir = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: CLOUD_FIELD_GLSL.replaceAll("uCloudTime", "uTime") + SKY_PHOTO_GLSL + `
      uniform vec3 uZenithColor, uHorizonColor, uGroundColor, uSunColor, uAirColor;
      uniform vec3 uDiscTop, uDiscBottom;
      uniform float uDiscScale;
      uniform float uSkyCityMode, uCirrus, uHaze;
      uniform int uCloudSteps;
      varying vec3 vWorldDir;

      // The field's red channel places the same cloud banks as the ground shadows.
      // Layer rotated copies of its puff and erosion channels within each bank.
      float cloudMass(vec2 uv, float h) {
        vec4 cell = texture2D(uCloudField, uv);
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
        vec2 q = turn * uv * 2.37 + vec2(0.07, 0.11) * h;
        vec4 detail = texture2D(uCloudField, q);
        vec4 tuft = texture2D(uCloudField, turn * q * 2.61 + 0.12 * h);
        float bank = texture2D(uCloudField, turn * uv * 0.44 + vec2(0.16, 0.08)).r;
        float shape = 0.72 * cell.r + 0.42 * bank + 0.27 * (detail.r - 0.5) + 0.12 * (tuft.r - 0.5)
                      + 0.12 * (cell.g - 0.5) + 0.08 * (detail.g - 0.5) - 0.10;
        // A broad condensation zone and a rounded, thinning crown. Avoid discrete
        // changes in thickness at boundaries between the texture's Worley cells.
        float cap = mix(0.42, 0.95, smoothstep(0.42, 0.96, shape));
        float profile = (h - 0.39 * cap) / (0.50 * cap);
        float density = smoothstep(0.0, 0.57, (shape - (0.97 - uCloudCoverage)) * uCloudSharp + 0.20);
        return density * exp(-profile * profile);
      }

      vec3 cloudDeck(vec3 sky, vec3 ray, float mu, float visibility) {
        // B5: Clamp cloud projection divisor to max(ray.y, 0.10) and fade zenith alpha to eliminate radial streaks.
        float safeRayY = max(ray.y, 0.10);
        float entry = (uCloudBase - cameraPosition.y) / safeRayY;
        float haze = smoothstep(1400.0, 11000.0 - 3800.0 * uHaze, entry);
        vec2 base = (cameraPosition.xz + ray.xz * entry + uCloudWind * uTime) * uCloudScale;
        // Limit the slant footprint of the sparse march near the horizon.
        float slab = 220.0 / max(ray.y, 0.34);
        float ds = slab / float(uCloudSteps);
        vec3 inscatter = vec3(0.0);
        float transmission = 1.0;
        float forward = pow(mu, 7.0);
        float lowSun = 1.0 - smoothstep(0.08, 0.62, uSunDir.y);
        vec3 ambient = mix(vec3(0.30, 0.34, 0.42), vec3(0.145, 0.135, 0.205), lowSun)
                     + 0.32 * uZenithColor;
        vec3 sunlight = mix(uSunColor, uDiscTop, 0.30);
        for (int i = 0; i < 6; ++i) {
          if (i >= uCloudSteps) break;
          float h = (float(i) + 0.5) / float(uCloudSteps);
          vec2 uv = base + ray.xz * (slab * h * uCloudScale);
          float mass = cloudMass(uv, h);
          // Probe toward the sun even at interactive quality. Only exposed
          // slopes receive warm forward scatter, never a contour around the deck.
          float shade = cloudMass(uv + uSunDir.xz * (86.0 * uCloudScale), h + uSunDir.y * (86.0 / 220.0));
          float direct = exp(-3.6 * shade - 1.45 * mass);
          float facing = smoothstep(0.0, 0.65, mass - shade);
          float light = (0.24 + 0.95 * h) * direct + 0.36 * facing;
          vec3 source = ambient + sunlight * (light + forward * (0.68 * direct + 0.76 * facing));
          float opacity = 1.0 - exp(-0.0085 * mass * ds);
          inscatter += transmission * opacity * source;
          transmission *= 1.0 - opacity;
        }
        float zenithCloudFade = 1.0 - smoothstep(0.85, 0.99, ray.y);
        float weight = visibility * smoothstep(0.0, 0.10, uCloudCoverage) * (1.0 - haze) * zenithCloudFade;
        vec3 bank = mix(inscatter, uAirColor * (1.0 - transmission), haze * 0.60);
        return mix(sky, sky * transmission + bank, weight);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;
        float cosine = clamp(dot(dir, uSunDir), -1.0, 1.0);
        float mu = max(0.0, cosine);
        float elevation = degrees(asin(clamp(uSunDir.y, -1.0, 1.0)));
        float radius = uDiscScale * radians(1.25 + 0.35 * (1.0 - smoothstep(0.0, 9.0, elevation))
                                     - 0.35 * smoothstep(20.0, 40.0, elevation));
        float r = length(dir - uSunDir) / (2.0 * sin(radius * 0.5));
        float aa = clamp(fwidth(r) * 0.5, 0.001, 0.25);
        // Derivatives before any branch: the width of a pixel in cells of the star grid.
        float starPixel = length(fwidth(dir)) * 90.0;
        vec3 sky = mix(uAirColor, uGroundColor, pow(clamp((-y - 0.05) * 2.4, 0.0, 1.0), 0.62));
        // The glow around the sun. It reaches the horizon and just below it, as it does on the far water, so no dark band
        // stands between the sky and the sea.
        vec2 horizontal = dir.xz / max(0.001, length(dir.xz));
        float az = max(0.0, dot(horizontal, uSunDir.xz / max(0.001, length(uSunDir.xz))));
        float belt = pow(az, 6.0) * exp(-y * y * 42.0) * (1.0 - smoothstep(0.0, 46.0, elevation));
        const float g = 0.76;
        float mie = (1.0 - g*g) / (12.56637 * pow(1.0 + g*g - 2.0*g*cosine, 1.5));
        vec3 glow = uSkyCityMode * uSunColor * (0.60 * mie + 0.58 * belt) * smoothstep(-0.10, -0.03, y);
        if (y <= 0.0) sky += glow * (1.0 - 0.55 * uSkyPhoto * uSkyCityMode * max(uSkyPhotoReady.x, uSkyPhotoReady.y * uSkyPhotoNight));
        if (y > 0.0) {
          // Three stops, like a real low sun: the glow of the horizon, a dusty rose and steel band, then the zenith. A straight
          // blend of a warm horizon into a blue zenith collides in one hard stripe.
          float warm = uSkyCityMode * clamp((uHorizonColor.r - uHorizonColor.b) / max(uHorizonColor.r, 0.001), 0.0, 1.0);
          vec3 band = mix(uHorizonColor, uZenithColor, 0.56);
          band = mix(band, skyLuma(band) * vec3(1.10, 0.97, 0.98), 0.5 * warm);
          vec3 grad = mix(mix(uHorizonColor, band, smoothstep(0.0, 0.30, y)), uZenithColor, smoothstep(0.10, 0.78, y));
          // The real sky photo over the gradient of the look. A lens plate (uSkyCityMode 0) fades it with the rest.
          float presence = 0.0;
          vec3 photoSky = grad;
          if (uSkyPhoto * uSkyCityMode > 0.001) photoSky = skyPhoto(dir, grad, presence);
          float photoW = uSkyPhoto * uSkyCityMode * presence;
          sky = mix(grad, photoSky, photoW);
          // Over the photo the band is wider, so the sea fog melts into its dark horizon rows without a blue seam.
          sky = mix(uAirColor, sky, smoothstep(0.0, mix(0.035 + 0.045 * uHaze, 0.08 + 0.05 * uHaze, photoW), y));
          // The photo has its own glow and its own clouds over the sun, so the drawn sun stays soft over it.
          sky += glow * (1.0 - 0.55 * photoW);
          float limb = sqrt(max(0.0, 1.0 - r*r));
          float v = clamp(0.5 + 0.5 * (y - uSunDir.y) / (radius * max(0.1, length(uSunDir.xz))), 0.0, 1.0);
          vec3 disc = mix(uDiscBottom, uDiscTop, v);
          float innerCorona = exp(-max(0.0, r - 0.85) * 1.45) * 2.15;
          float outerCorona = exp(-r * 0.58) * 0.52;
          sky += disc * (innerCorona + outerCorona) * smoothstep(0.0, 0.025, y) * uSkyCityMode * (1.0 - 0.45 * photoW);
          sky += disc * (20.0 + 18.0 * limb) * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, r)) * uSkyCityMode * (1.0 - 0.85 * photoW);
          if (uSkyStars > 0.001) sky += skyStarLight(dir, sky, starPixel) * uSkyStars;

          // The photo already holds the clouds. Under a full photo the cloud march below never runs.
          float visibility = uSkyCityMode * uCloudEnabled * (1.0 - photoW) * (1.0 - smoothstep(650.0, 850.0, cameraPosition.y));
          if (visibility > 0.0 && y > 0.015) {
            vec2 along = normalize(uCloudWind + vec2(0.0001, 0.0));
            vec2 high = cameraPosition.xz + dir.xz * ((2400.0 - cameraPosition.y) / max(y, 0.10))
                      + uCloudWind * (0.35 * uTime);
            vec2 uv = vec2(dot(high, along) * 0.62, dot(high, vec2(-along.y, along.x))) * uCloudScale;
            // Soften the longitudinal streaks with a second, sheared octave.
            vec4 veil = texture2D(uCloudField, uv);
            float fibre = texture2D(uCloudField, uv * vec2(1.7, 1.3) + 0.035 * veil.rg).b;
            float wisp = smoothstep(0.23, 0.91, mix(veil.b, fibre, 0.36));
            float zenithCirrusFade = 1.0 - smoothstep(0.85, 0.99, y);
            sky = mix(sky, uSunColor + 0.35 * uZenithColor,
                      visibility * uCirrus * 0.48 * wisp * smoothstep(0.06, 0.32, y) * zenithCirrusFade);
            if (uCloudCoverage > 0.0 && (uCloudBase - cameraPosition.y) < y * 12500.0)
              sky = cloudDeck(sky, dir, mu, visibility);
          }
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  // Let opaque depth reject the procedural sky behind roofs and terrain.
  skyDome.renderOrder = 100;
  scene.add(skyDome);
  // Both photos are small (under 40 KB each) and decode off the main thread. The sky stays procedural until each lands.
  let skyPhotosDisposed = false;
  const skyPhotoReady = skyMat.uniforms.uSkyPhotoReady!.value as Vector2;
  ([["day", skyDayTexture], ["night", skyNightTexture]] as const).forEach(([name, texture], i) => {
    void skyPhotoBitmap(name).then((bitmap) => {
      if (!bitmap || skyPhotosDisposed) return;
      texture.image = bitmap;
      texture.needsUpdate = true;
      skyPhotoReady.setComponent(i, 1);
    });
  });

  const gl = renderer.getContext();
  const dbgExt = gl.getExtension("WEBGL_debug_renderer_info");
  const gpuLabel = dbgExt ? String(gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || "") : "";
  const lowTierGpu = /intel|uhd|iris|hd graphics|swiftshader|llvmpipe/i.test(gpuLabel);
  // A crisp stage on a capable GPU renders the scene pass multisampled, straight from the hardware, at up to 1.75x.
  // A dense screen needs fewer samples for the same edges, so it takes two instead of four.
  const crisp = opts.crisp === true && !lowTierGpu;
  const maxDpr = lowTierGpu ? 1.0 : crisp ? 1.75 : 1.5;
  const crispSamples = crisp ? Math.min((window.devicePixelRatio || 1) >= 1.5 ? 2 : 4, renderer.capabilities.maxSamples || 0) : 0;

  const sunLight = new DirectionalLight(0xfff1d6, 3.15);
  sunLight.position.set(...initial.sunOffset);
  sunLight.castShadow = true;
  const shadowRes = lowTierGpu ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 520;
  const d = 120;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00032;
  sunLight.shadow.normalBias = 0.028;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fillLight = new DirectionalLight(0x7aa4d6, 0.42);
  fillLight.position.set(-90, 65, -75);
  scene.add(fillLight);

  // B5: Cool slate-blue hemisphere ground bounce (#6F7896) so golden-hour shade reads subtly cool against warm dawn sun.
  const hemiLight = new HemisphereLight(0x9bc4f0, 0x6f7896, 0.25);
  scene.add(hemiLight);

  const fog = new FogExp2(0xd8e5ef, 0.00032);
  scene.fog = fog;

  const sizeVec = new Vector2();
  renderer.getSize(sizeVec);
  const w = Math.max(1, sizeVec.x);
  const h = Math.max(1, sizeVec.y);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
  renderer.setPixelRatio(pixelRatio);
  // Keep four-sample edges for direct analytical drawings, and allocate
  // that buffer only when an analytical view is actually opened.
  let diagram: WebGLRenderTarget | undefined;
  const resolveDiagram = new OutputPass();
  resolveDiagram.renderToScreen=true;

  const renderTarget = new WebGLRenderTarget(
    Math.max(1, Math.floor(w * pixelRatio)),
    Math.max(1, Math.floor(h * pixelRatio)),
    {
      // The city fills the target. An opaque, filterable floating-point
      // light buffer halves read/write traffic while retaining HDR glints.
      ...(renderer.extensions.has("EXT_color_buffer_float")
        ? {format:RGBFormat,type:UnsignedInt101111Type}
        : {type:HalfFloatType}),
      samples: crispSamples,
      depthTexture: new DepthTexture(Math.max(1, Math.floor(w * pixelRatio)), Math.max(1, Math.floor(h * pixelRatio))),
      stencilBuffer: false,
    },
  );

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Zero-neon daylight: bloom is disabled by default so roads, vectors, and roofs stay razor sharp.
  const halfW = Math.max(1, Math.floor((w * pixelRatio) / 2));
  const halfH = Math.max(1, Math.floor((h * pixelRatio) / 2));
  const bloomPass = new UnrealBloomPass(new Vector2(halfW, halfH), 0.0, 0.18, 1.65);
  bloomPass.enabled = false;
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  // Analytic 3D-style Filmic Color-Grading LUT pass (Cities: Skylines II / Manor Lords film stock; active in `city` view only).
  const lutCfg = createFilmicLutShaderConfig(Math.max(1, w * pixelRatio), Math.max(1, h * pixelRatio));
  const lutPass = new ShaderPass(lutCfg);
  // The composer trades read/write targets after each pass. Resolve the
  // current depth attachment at draw time, including scissored comparisons.
  lutPass.material.onBeforeRender = () => {
    lutPass.uniforms.uCityDepth!.value = composer.readBuffer.depthTexture;
    const projection = camera.projectionMatrix.elements;
    lutPass.uniforms.uProjection!.value.set(projection[10], projection[14]);
    lutPass.uniforms.uCameraHeight!.value = camera.position.y;
    const world = camera.matrixWorld.elements;
    lutPass.uniforms.uViewUp!.value.set(world[1],world[5],world[9]);
    lutPass.uniforms.uRayScale!.value.set(1/projection[0]!,1/projection[5]!);
    // The opening match cut shifts the frustum to align with the loader sun.
    // Include that shift when identifying grazing water in the depth buffer.
    const coast = activeCoastalWater();
    lutPass.uniforms.uSeaView!.value.set(
      world[1]! * projection[8]! / projection[0]! + world[5]! * projection[9]! / projection[5]!,
      coast ? camera.position.y - coast.seaLevel : 0,
    );
  };
  lutPass.enabled = false;
  composer.addPass(lutPass);

  // Fast-path fused LUT + ACES Filmic ToneMapping + sRGB Output pass: eliminates the extra full-screen
  // HalfFloat write/read + OutputPass draw whenever Cinematic Tilt-Shift Lens is OFF (99% of daylight frames!).
  let lutOutputPass: ShaderPass | null = null;
  try {
    const fusedLutFrag = buildFusedFilmicLutOutputFragmentShader(lutCfg.fragmentShader);
    lutOutputPass = new ShaderPass({
      ...lutCfg,
      name: "EriduFilmicLutOutputShader",
      fragmentShader: fusedLutFrag,
    });
    lutOutputPass.material.toneMapped = true;
    lutOutputPass.material.onBeforeRender = lutPass.material.onBeforeRender;
    // Share uniform object references with `lutPass` (including `uSplitX` mutated by Split Compare in scene.ts)
    for (const key of Object.keys(lutPass.uniforms)) {
      if (key === "tDiffuse") continue;
      lutOutputPass.uniforms[key] = lutPass.uniforms[key]!;
      lutOutputPass.material.uniforms[key] = lutPass.uniforms[key]!;
    }
    lutOutputPass.enabled = true;
    composer.addPass(lutOutputPass);
  } catch (err) {
    console.warn("[Eridu] Falling back to unfused LUT + OutputPass:", err);
  }

  // Use one aperture and one set of split-aware taps in both modes.
  const lensPass = new ShaderPass(createCinematicLensShaderConfig(w*pixelRatio,h*pixelRatio));
  lensPass.material.onBeforeRender = () => {
    lensPass.uniforms.uCityDepth!.value = composer.readBuffer.depthTexture;
    const projection = camera.projectionMatrix.elements;
    lensPass.uniforms.uProjection!.value.set(projection[10], projection[14]);
    lensPass.uniforms.uFocusDist!.value = Math.max(20, camera.position.length() * 0.65);
  };
  lensPass.enabled = false;
  composer.addPass(lensPass);
  outputPass.enabled = false;
  composer.addPass(outputPass);

  let graphics=standard;
  let requestedBloom = 0;
  let shadowCoverage = 1;
  let lastShadowHalfSize = d;
  const lensBloomFloor = 0.045;
  let lutActive = true;
  let pendingComposerW = w;
  let pendingComposerH = h;
  let pendingComposerPr = pixelRatio;
  let composerSizeDirty = false;

  const syncPostPassRouting = (): void => {
    const canFuseLutOutput = lutOutputPass !== null && lutActive && !lensPass.enabled;
    if (lutOutputPass) lutOutputPass.enabled = canFuseLutOutput;
    lutPass.enabled = lutActive && !canFuseLutOutput;
    outputPass.enabled = !canFuseLutOutput && (bloomPass.enabled || lutActive || lensPass.enabled);
  };
  syncPostPassRouting();

  let plateTheme: StagePlateTheme = "light";
  const plateBgColor = new Color(STAGE_PLATE_PALETTES.light.bg);
  const plateFogColor = new Color(STAGE_PLATE_PALETTES.light.bg);
  const plateSunColorLight = new Color(0xfff7eb);
  const plateSunColorDark = new Color(0xcdd8ec);
  const plateHemiSkyLight = new Color(0xf2ede3);
  const plateHemiGroundLight = new Color(0xcfc3ae);
  const plateHemiSkyDark = new Color(0x6b7fa6);
  const plateHemiGroundDark = new Color(0x25304a);
  const goldenSunColor = new Color(0xfff1d6);
  const savedCityZenith = new Color(0x3f6aa8);
  const savedCityHorizon = new Color(0xf8c98e);
  const savedCityGround = new Color(0xd8c3a5);
  const savedCityFog = new Color(0xebd4b6);
  const savedCitySunColor = new Color(0xffdfa2);
  const savedCityHemiSky = new Color(0x8fb4f0);
  const savedCityHemiGround = new Color(0x6f82a8);
  let savedCitySunIntensity = 3.45;
  let savedCityFillIntensity = 0.68;
  let savedCityHemiIntensity = 0.74;
  let savedCityExposure = 1.05;
  let stageBypassPostActive = false;
  let desiredShadowFade = 1.0;
  let plateShadowScale = 1.0;
  let plateBloomScale = 1.0;
  let lastStageWhiteout = 0.0;
  let lastStagePhase = 0.0;
  let baseLutStrength = 1.0;
  let baseLutEnabled = true;

  const syncShadowIntensity = (): void => {
    const eff =
      graphics.shadows === "off"
        ? 0
        : Math.max(0, Math.min(1, desiredShadowFade * plateShadowScale));
    const shadowWithIntensity = sunLight.shadow as unknown as { intensity?: number };
    if (typeof shadowWithIntensity.intensity === "number") {
      shadowWithIntensity.intensity = eff;
    }
  };

  // Sprint 5 (§1.3 item 1 + W4): Single atmosphere colour source syncing fog, sky uAirColor, terrain haze, clear colour, and `--stage-bg`.
  const skyHorizonScratch = new Color();
  /** The haze of the look over the land (`fogColor` of its palette). Act II writes its own (`scene.ts`). */
  const aerialFogColor = new Color(initial.fogColor);
  let boundHorizonHazeUniform: { value: Color } | null = null;
  let boundShellEl: HTMLElement | null = null;
  let lastStageBgHex = "";

  const skyHorizonLinear = (out = new Color()): Color =>
    computeSkyHorizonLinear(
      skyMat.uniforms.uZenithColor!.value as Color,
      skyMat.uniforms.uHorizonColor!.value as Color,
      skyMat.uniforms.uSunColor!.value as Color,
      Number(skyMat.uniforms.uSkyCityMode!.value ?? 1),
      out,
    );

  const syncHorizonFogColor = (overrideColor?: Color): void => {
    const col = overrideColor ? skyHorizonScratch.copy(overrideColor) : skyHorizonLinear(skyHorizonScratch);
    // The sky and the far sea share the glow of the horizon. The land takes a calmer haze, so a sunset lights the sky
    // and never paints the city and the mountains in its own orange. A lens plate has one color for all.
    fog.color.copy(col);
    if (!overrideColor) fog.color.lerp(aerialFogColor, 0.7 * Number(skyMat.uniforms.uSkyCityMode!.value ?? 1));
    (skyMat.uniforms.uAirColor!.value as Color).copy(col);
    if (boundHorizonHazeUniform) {
      boundHorizonHazeUniform.value.copy(col);
    }
    renderer.setClearColor(col, 1);
    if (boundShellEl) {
      const hex = `#${col.getHexString()}`;
      if (hex !== lastStageBgHex) {
        lastStageBgHex = hex;
        boundShellEl.style.setProperty("--stage-bg", hex);
      }
    }
  };

  const bindAtmosphereTargets = (horizonHazeUniform: { value: Color } | null, shellEl: HTMLElement | null): void => {
    boundHorizonHazeUniform = horizonHazeUniform;
    boundShellEl = shellEl;
    lastStageBgHex = "";
    syncHorizonFogColor(lastStageWhiteout >= 0.995 ? plateFogColor : undefined);
  };

  const setPlateTheme = (theme: StagePlateTheme): void => {
    plateTheme = theme === "dark" ? "dark" : "light";
    const pal = STAGE_PLATE_PALETTES[plateTheme];
    plateBgColor.setHex(pal.bg);
    plateFogColor.setHex(pal.bg);
    if (lastStageWhiteout > 0.002 || lastStagePhase > 0.002) {
      setStageLighting(lastStageWhiteout, lastStagePhase, lastStageWhiteout >= 0.995);
    }
  };

  const setInfoViewLighting = (_view: InfoView): void => {
    const palette = atmospherePalette(selected);
    // Always preserve City base lighting; all non-City lenses ease smoothly into the Warm Limestone / Navy Slate plate via `setStageLighting` over 420ms.
    stageBypassPostActive = false;
    skyDome.visible = true;
    scene.background = null;
    skyMat.uniforms.uZenithColor!.value.setHex(palette.zenith);
    skyMat.uniforms.uHorizonColor!.value.setHex(palette.horizon);
    skyMat.uniforms.uGroundColor!.value.setHex(palette.skyGround);
    skyMat.uniforms.uSunColor!.value.setHex(palette.sunColor);
    skyMat.uniforms.uSkyCityMode!.value = 1.0;
    aerialFogColor.setHex(palette.fogColor);
    syncHorizonFogColor();
    fog.density = palette.fogDensity;
    sunLight.color.setHex(palette.sunColor);
    sunLight.intensity = palette.sunIntensity;
    fillLight.color.setHex(palette.fillColor);
    fillLight.intensity = palette.fillIntensity;
    hemiLight.color.setHex(palette.hemiSky);
    hemiLight.groundColor.setHex(palette.hemiGround);
    hemiLight.intensity = palette.hemiIntensity;
    renderer.toneMappingExposure = palette.exposure;
    savedCityZenith.copy(skyMat.uniforms.uZenithColor!.value as Color);
    savedCityHorizon.copy(skyMat.uniforms.uHorizonColor!.value as Color);
    savedCityGround.copy(skyMat.uniforms.uGroundColor!.value as Color);
    savedCityFog.copy(fog.color);
    savedCitySunColor.copy(sunLight.color);
    savedCityHemiSky.copy(hemiLight.color);
    savedCityHemiGround.copy(hemiLight.groundColor);
    savedCitySunIntensity = sunLight.intensity;
    savedCityFillIntensity = fillLight.intensity;
    savedCityHemiIntensity = hemiLight.intensity;
    savedCityExposure = renderer.toneMappingExposure;
  };

  const setStageLighting = (stageWhiteout: number, stagePhase: number, bypassPost = stageWhiteout >= 0.995): void => {
    const w01 = Math.max(0, Math.min(1, stageWhiteout));
    const p01 = Math.max(0, Math.min(1, stagePhase));
    const wasInStage = lastStageWhiteout > 0.002 || lastStagePhase > 0.002;
    // Capture the live lighting at the start of leaving City.
    // so transitions from any atmosphere/theme into Light or Dark plate are 100% smooth and monotonic!
    if (lastStageWhiteout <= 0.002 && w01 > 0.002) {
      savedCityZenith.copy(skyMat.uniforms.uZenithColor!.value as Color);
      savedCityHorizon.copy(skyMat.uniforms.uHorizonColor!.value as Color);
      savedCityGround.copy(skyMat.uniforms.uGroundColor!.value as Color);
      savedCityFog.copy(fog.color);
      savedCitySunColor.copy(sunLight.color);
      savedCityHemiSky.copy(hemiLight.color);
      savedCityHemiGround.copy(hemiLight.groundColor);
      savedCitySunIntensity = sunLight.intensity;
      savedCityFillIntensity = fillLight.intensity;
      savedCityHemiIntensity = hemiLight.intensity;
      savedCityExposure = renderer.toneMappingExposure;
    }
    lastStageWhiteout = w01;
    lastStagePhase = p01;
    // Ease bloom to 0 and sun shadows to 45% strength across the 420ms plate transition (Blueprint §1.2)
    plateBloomScale = 1.0 - w01;
    plateShadowScale = 1.0 - 0.55 * w01;
    syncShadowIntensity();
    const uLutStrength = lutPass.uniforms.uStrength;
    if (uLutStrength) {
      uLutStrength.value = baseLutEnabled ? Math.max(0, Math.min(1, baseLutStrength * (1.0 - w01))) : 0;
    }
    // Sprint 5 (W6): Smoothly fade contact shading, reflections, micro-contrast, and day-bloom before diagram handoff.
    const uPostFade = lutPass.uniforms.uPostFade;
    if (uPostFade) {
      uPostFade.value = 1.0 - glslSmoothstep(0.90, 0.995, w01);
    }
    setBloomStrength(requestedBloom);

    stageBypassPostActive = bypassPost && w01 >= 0.995;
    if (w01 <= 0.002 && p01 <= 0.002) {
      skyDome.visible = true;
      scene.background = null;
      if (wasInStage) {
        (skyMat.uniforms.uZenithColor!.value as Color).copy(savedCityZenith);
        (skyMat.uniforms.uHorizonColor!.value as Color).copy(savedCityHorizon);
        (skyMat.uniforms.uGroundColor!.value as Color).copy(savedCityGround);
        skyMat.uniforms.uSkyCityMode!.value = 1.0;
        sunLight.color.copy(savedCitySunColor);
        sunLight.intensity = savedCitySunIntensity;
        fillLight.intensity = savedCityFillIntensity;
        hemiLight.color.copy(savedCityHemiSky);
        hemiLight.groundColor.copy(savedCityHemiGround);
        hemiLight.intensity = savedCityHemiIntensity;
        renderer.toneMappingExposure = savedCityExposure;
        fog.density = atmospherePalette(selected).fogDensity;
        syncHorizonFogColor();
      } else {
        sunLight.color.copy(savedCitySunColor);
      }
      return;
    }

    const isDark = plateTheme === "dark";
    const pal = STAGE_PLATE_PALETTES[plateTheme];
    plateBgColor.setHex(pal.bg);
    plateFogColor.setHex(pal.bg);
    const targetSunCol = isDark ? plateSunColorDark : plateSunColorLight;
    const targetHemiSky = isDark ? plateHemiSkyDark : plateHemiSkyLight;
    const targetHemiGround = isDark ? plateHemiGroundDark : plateHemiGroundLight;
    const targetSunInt = isDark ? 1.85 : 2.05;
    const targetFillInt = isDark ? 0.42 : 0.45;
    const targetHemiInt = isDark ? 0.85 : 0.78;
    const targetExposure = 0.96;

    sunLight.color.copy(savedCitySunColor).lerp(targetSunCol, w01);
    sunLight.intensity = savedCitySunIntensity + (targetSunInt - savedCitySunIntensity) * w01;
    fillLight.intensity = savedCityFillIntensity + (targetFillInt - savedCityFillIntensity) * w01;
    hemiLight.color.copy(savedCityHemiSky).lerp(targetHemiSky, w01);
    hemiLight.groundColor.copy(savedCityHemiGround).lerp(targetHemiGround, w01);
    hemiLight.intensity = savedCityHemiIntensity + (targetHemiInt - savedCityHemiIntensity) * w01;
    renderer.toneMappingExposure = savedCityExposure + (targetExposure - savedCityExposure) * w01;
    fog.density = 0.00027 + (0.00015 - 0.00027) * w01;

    if (w01 >= 0.995) {
      skyDome.visible = false;
      scene.background = plateBgColor;
      (skyMat.uniforms.uZenithColor!.value as Color).copy(plateBgColor);
      (skyMat.uniforms.uHorizonColor!.value as Color).copy(plateBgColor);
      (skyMat.uniforms.uGroundColor!.value as Color).copy(plateBgColor);
      skyMat.uniforms.uSkyCityMode!.value = 0.0;
      syncHorizonFogColor(plateFogColor);
    } else {
      skyDome.visible = true;
      scene.background = null;
      (skyMat.uniforms.uZenithColor!.value as Color).copy(savedCityZenith).lerp(plateBgColor, w01);
      (skyMat.uniforms.uHorizonColor!.value as Color).copy(savedCityHorizon).lerp(plateBgColor, w01);
      (skyMat.uniforms.uGroundColor!.value as Color).copy(savedCityGround).lerp(plateBgColor, w01);
      skyMat.uniforms.uSkyCityMode!.value = 1.0 - w01;
      syncHorizonFogColor();
    }
  };

  const setShadowFade = (fade01: number): void => {
    desiredShadowFade = Math.max(0, Math.min(1, Number.isFinite(fade01) ? fade01 : 1));
    syncShadowIntensity();
  };

  const setShadowExtent = (halfSize: number): void => {
    lastShadowHalfSize = halfSize;
    const ext = Math.max(45, Math.min(340 * shadowCoverage, halfSize));
    sunLight.shadow.camera.left = -ext;
    sunLight.shadow.camera.right = ext;
    sunLight.shadow.camera.top = ext;
    sunLight.shadow.camera.bottom = -ext;
    sunLight.shadow.camera.far = Math.max(480, ext * 3.8);
    sunLight.shadow.camera.updateProjectionMatrix();
  };

  const setBloomStrength = (strength: number): void => {
    requestedBloom = strength;
    const scaled = strength * plateBloomScale;
    const floor = lensPass.enabled ? lensBloomFloor * plateBloomScale : 0;
    const s = graphics.bloom==="off"?0:Math.max(0, Math.min(0.25, Math.max(scaled, floor)));
    const daylight=graphics.bloom!=="full" && lutActive && !lensPass.enabled && s<=.022;
    lutPass.uniforms.uDayBloom!.value=daylight ? s : 0;
    bloomPass.strength = s;
    bloomPass.enabled = !daylight && s > 0.005;
    syncPostPassRouting();
  };

  const setCinematicLens = (enabled: boolean): void => {
    if (lensPass.enabled === enabled) return;
    lensPass.enabled = enabled;
    setBloomStrength(requestedBloom);
  };

  const setShadowCoverage = (scale: number): void => {
    const next = Math.max(0.6, Math.min(2.6, Number.isFinite(scale) ? scale : 1));
    if (Math.abs(next - shadowCoverage) < 1e-4) return;
    shadowCoverage = next;
    setShadowExtent(lastShadowHalfSize);
  };

  const identity = lutCfg.uniforms.uLutA.value;
  const grade = lutPass.uniforms;
  grade.uLutA!.value = grade.uLutB!.value = identity;
  const clamp01 = (x: number) => Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  let desiredSkyPreset: AtmosphereId = "golden_harbor";
  let skyboxActive = true;
  let disposedFlag = false;
  let skyIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let skyPmrem: PMREMGenerator | null = null;
  let skyBakeMat: ShaderMaterial | null = null;
  let skyBakeEnvScene: Scene | null = null;
  let skyBakePrewarmed = false;
  let onEnvironment: ((texture: Texture) => void) | undefined;
  const skyEnvTargets = new Map<AtmosphereId, WebGLRenderTarget>();
  const skyLoading = new Set<AtmosphereId>();
  const programAudit = installProgramAudit(renderer);
  let frame0Audited = false;
  let selected: AtmosphereId | undefined;
  let cloudOverride: number | undefined;
  let hazeOverride: number | undefined;
  const liveSun = clouds.uSunDir.value.clone();
  const liveColors = [
    skyMat.uniforms.uZenithColor!.value, skyMat.uniforms.uHorizonColor!.value,
    skyMat.uniforms.uGroundColor!.value, skyMat.uniforms.uSunColor!.value,
    sunLight.color, fillLight.color, hemiLight.color, hemiLight.groundColor,
    skyMat.uniforms.uDiscTop!.value, skyMat.uniforms.uDiscBottom!.value,
    grade.uShadowTint!.value, grade.uHighlightTint!.value, aerialFogColor,
  ] as Color[];
  // Keep the last presented values independent of scene.ts's target writes. A second
  // selection during a fade starts from the actual intermediate colour and sun ray.
  const presented = liveColors.map(c => c.clone());
  const levels = {
    sun: initial.sunIntensity, fill: initial.fillIntensity, hemi: initial.hemiIntensity,
    exposure: initial.exposure, fog: initial.fogDensity, softness: 1,
  };
  let transition: ((now: number) => boolean) | undefined;
  let lutTransition: ((now: number) => boolean) | undefined;
  // A crisp stage holds the whole city at once, so each look grades its architecture a step clearer: crisper roof and
  // cornice edges, richer terracotta, a touch more contrast between lit walls and shade.
  const clarity = opts.crisp === true ? { contrast: 1.04, terracotta: 1.45, edges: 1.5 } : { contrast: 1, terracotta: 1, edges: 1 };

  const selectLook =(preset: AtmospherePreset, durationMs?: number) => {
    const id = resolveAtmospherePreset(preset);
    if (selected === id && !(transition && durationMs === 0)) return;
    const pal = atmospherePalette(id), cfg = atmosphereLut(id), photoLook = SKY_PHOTO_LOOKS[id];
    const start = performance.now();
    const animate = durationMs !== 0 && selected !== undefined && frame0Audited &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    selected = id;
    const from = presented.map(c => c.clone());
    const to = [pal.zenith, pal.horizon, pal.skyGround, pal.sunColor, pal.sunColor, pal.fillColor,
      pal.hemiSky, pal.hemiGround, pal.discTop, pal.discBottom, cfg.shadowTint, cfg.highlightTint, pal.fogColor]
      .map(hex => new Color(hex));
    const previous = { ...levels };
    const source = liveSun.clone(), target = new Vector3(...pal.sunOffset).normalize();
    const arc = new Quaternion().setFromUnitVectors(source, target);
    const rotation = new Quaternion();
    const scalars = [
      [grade.uContrast!, cfg.contrast * clarity.contrast], [grade.uContrastPivot!, cfg.contrastPivot],
      [grade.uVibrance!, cfg.vibrance], [grade.uSaturation!, cfg.saturation],
      [grade.uTerracottaRichness!, cfg.terracottaRichness * clarity.terracotta], [grade.uMicroContrast!, cfg.microContrast * clarity.edges],
      [clouds.uCloudCoverage, pal.cloudCoverage], [clouds.uCirrus, pal.cirrus],
      [skyMat.uniforms.uDiscScale!, 1],
      [skyMat.uniforms.uHaze!, pal.fogDensity / 0.0006],
      // The sky photo cross-fades with the look: golden hour, nightfall, or the clouds of the photo in the colors of noon.
      [skyMat.uniforms.uSkyPhotoNight!, photoLook.night],
      [skyMat.uniforms.uSkyPhotoTint!, photoLook.tint],
      [skyMat.uniforms.uSkyStars!, photoLook.stars],
    ] as const;
    const values = scalars.map(([u]) => Number(u.value));
    const step = (now: number) => {
      const t = animate ? glslSmoothstep(0, durationMs ?? 600, now - start) : 1;
      const sunT = animate ? glslSmoothstep(0, durationMs ?? 1200, now - start) : 1;
      const blend = (a: number, b: number) => a + (b - a) * t;
      const city = skyboxActive && lastStageWhiteout < 0.002;
      scalars.forEach(([u, value], i) => { u.value = blend(values[i]!, value); });
      if (cloudOverride !== undefined) clouds.uCloudCoverage.value = cloudOverride;
      if (hazeOverride !== undefined) skyMat.uniforms.uHaze!.value = hazeOverride;
      field.updateWater(t);
      presented.forEach((c, i) => {
        c.lerpColors(from[i]!, to[i]!, t);
        if (city || i >= 8) liveColors[i]!.copy(c);
      });
      levels.sun = blend(previous.sun, pal.sunIntensity);
      levels.fill = blend(previous.fill, pal.fillIntensity);
      levels.hemi = blend(previous.hemi, pal.hemiIntensity);
      levels.exposure = blend(previous.exposure, pal.exposure);
      levels.fog = blend(previous.fog, pal.fogDensity);
      levels.softness = blend(previous.softness, id === "nordic_crisp" ? 0.55 : 1);
      liveSun.copy(source).applyQuaternion(rotation.identity().slerp(arc, sunT)).normalize();
      if (city) {
        fog.density = levels.fog;
        sunLight.intensity = levels.sun;
        fillLight.intensity = levels.fill;
        hemiLight.intensity = levels.hemi;
        renderer.toneMappingExposure = levels.exposure;
        sunLight.shadow.radius = levels.softness;
        clouds.uSunDir.value.copy(liveSun);
        syncPorterSunDir(liveSun);
        const distance = sunLight.position.distanceTo(sunLight.target.position);
        sunLight.position.copy(sunLight.target.position).addScaledVector(liveSun, distance);
        syncHorizonFogColor();
        savedCityZenith.copy(skyMat.uniforms.uZenithColor!.value as Color);
        savedCityHorizon.copy(skyMat.uniforms.uHorizonColor!.value as Color);
        savedCityGround.copy(skyMat.uniforms.uGroundColor!.value as Color);
        savedCityFog.copy(fog.color);
        savedCitySunColor.copy(sunLight.color);
        savedCityHemiSky.copy(hemiLight.color);
        savedCityHemiGround.copy(hemiLight.groundColor);
        savedCitySunIntensity = sunLight.intensity;
        savedCityFillIntensity = fillLight.intensity;
        savedCityHemiIntensity = hemiLight.intensity;
        savedCityExposure = renderer.toneMappingExposure;
      }
      return sunT < 1;
    };
    transition = step(start) ? step : undefined;
  };

  const setAtmosphereLut = (preset: AtmospherePreset, enabled: boolean, strength = 1): void => {
    selectLook(preset);
    baseLutEnabled = enabled;
    baseLutStrength = clamp01(strength);
    grade.uStrength!.value = enabled ? baseLutStrength * (1 - lastStageWhiteout) : 0;
    lutActive = enabled && strength > 0.005;
    setBloomStrength(requestedBloom);
  };

  // Strips are borrowed. Keep the two sampler bindings stable throughout each fade.
  const setLutStrip = (texture: Texture | null, mix = texture ? 1 : 0) => {
    invalidate();
    const start = performance.now();
    const fromMix = Number(grade.uLutMix!.value);
    const toMix = texture ? clamp01(mix) : 0;
    const useB = Number(grade.uLutBlend!.value) < 0.5;
    const destination = useB ? grade.uLutB! : grade.uLutA!;
    destination.value = texture ?? identity;
    const blend = Number(grade.uLutBlend!.value);
    lutTransition = now => {
      const t = glslSmoothstep(0, 600, now - start);
      grade.uLutBlend!.value = blend + ((useB ? 1 : 0) - blend) * t;
      grade.uLutMix!.value = fromMix + (toMix - fromMix) * t;
      return t < 1;
    };
  };

  // Only lazily created strips belong to this renderer. External setLutStrip textures are borrowed.
  const dawnLuts = new Map<DawnLutId, Texture>();
  const setDawnLutPreset = (id: DawnLutId | null) => {
    if (disposedFlag) return;
    if (!id || id === "identity_32") return setLutStrip(null);
    let strip = dawnLuts.get(id);
    if (!strip) {
      strip = createDawnLutDataTexture(id);
      dawnLuts.set(id, strip);
    }
    setLutStrip(strip);
  };

  const bindEnvironment = () => {
    const target = skyEnvTargets.get(desiredSkyPreset);
    if (skyboxActive && target && !transition && scene.environment !== target.texture) {
      scene.environment = target.texture;
      onEnvironment?.(target.texture);
    }
  };

  // The host's environment callback invalidates its paused frame on demand. Resending
  // the current texture is cheap because setEnvironmentMap guards identical bindings (and falsy textures).
  const invalidate = () => {
    onEnvironment?.(scene.environment as Texture);
  };
  const prepareAtmosphere = () => {
    const now = performance.now();
    if (lutTransition && !lutTransition(now)) lutTransition = undefined;
    if (transition) {
      if (!transition(now)) {
        transition = undefined;
        bindEnvironment();
        if (graphics.shadows !== "off" && skyboxActive) renderer.shadowMap.needsUpdate = true;
      } else if (skyboxActive) {
        renderer.shadowMap.needsUpdate = false;
      }
    }
    // The host extends the light arm up to 2.8x over tall skylines. Keep the
    // receiving ground inside the depth range even at 4.5 degrees elevation.
    if (renderer.shadowMap.needsUpdate && skyboxActive) {
      const shadowCamera = sunLight.shadow.camera;
      const far = sunLight.position.distanceTo(sunLight.target.position) + 1.5 * shadowCamera.right;
      if (far > shadowCamera.far) {
        shadowCamera.far = far;
        shadowCamera.updateProjectionMatrix();
      }
    }
    if (transition || lutTransition) invalidate();
    // scene.ts owns view-distance and quality scaling. Apply the tween only for
    // this draw so its next syncFogDistance never compounds our multiplier.
    const density = fog.density;
    if (skyboxActive && lastStageWhiteout < 0.002 && (transition || hazeOverride !== undefined)) {
      fog.density *= (hazeOverride === undefined ? levels.fog : hazeOverride * 0.0006)
        / atmospherePalette(selected).fogDensity;
    }
    return density;
  };

  type SkyIdleDeadline = { timeRemaining: () => number; didTimeout?: boolean };
  type SkyRicFn = (cb: (deadline: SkyIdleDeadline) => void, opts?: { timeout: number }) => number;

  const runSkyIdleSlot = (minRemainingMs: number, fn: () => void): void => {
    if (disposedFlag) return;
    const ric = (globalThis as { requestIdleCallback?: SkyRicFn }).requestIdleCallback;
    if (typeof ric === "function") {
      ric(
        (deadline) => {
          if (disposedFlag) return;
          if (deadline && !deadline.didTimeout && deadline.timeRemaining() <= minRemainingMs) {
            runSkyIdleSlot(minRemainingMs, fn);
            return;
          }
          fn();
        },
        { timeout: 1500 },
      );
    } else {
      skyIdleTimer = setTimeout(() => {
        skyIdleTimer = null;
        if (!disposedFlag) fn();
      }, 32);
    }
  };

  // P0-4: Hoist ONE persistent `skyPmrem`, `skyBakeMat`, and `skyBakeEnvScene` so preset switches
  // update uniforms in place (zero per-bake `new ShaderMaterial(...)` and zero cold shader delta).
  const ensureSkyBakeResources = (): void => {
    if (!skyBakeMat || !skyBakeEnvScene) {
      skyBakeMat = new ShaderMaterial({
        side: BackSide, depthWrite: false, fog: false, toneMapped: true,
        vertexShader: skyMat.vertexShader, fragmentShader: skyMat.fragmentShader,
        uniforms: {
          ...skyMat.uniforms,
          uZenithColor: { value: new Color() }, uHorizonColor: { value: new Color() },
          uGroundColor: { value: new Color() }, uSunColor: { value: new Color() },
          uAirColor: { value: new Color() },
          uDiscTop: { value: new Color() }, uDiscBottom: { value: new Color() },
          uDiscScale: { value: 1 },
          uSunDir: { value: new Vector3(0, 1, 0) }, uSkyCityMode: { value: 1 },
          uCloudEnabled: { value: 0 }, uTime: { value: 0 }, uCloudSteps: { value: clouds.uCloudSteps.value },
          uCloudCoverage: { value: 0 }, uCirrus: { value: 0 },
          uHaze: { value: 0.5 },
          uSkyPhotoNight: { value: 0 }, uSkyPhotoTint: { value: 0 }, uSkyStars: { value: 0 },
        },
      });
      skyBakeEnvScene = new Scene();
      const mesh = new Mesh(skyGeo, skyBakeMat);
      mesh.frustumCulled = false;
      skyBakeEnvScene.add(mesh);
    }
    skyPmrem ??= new PMREMGenerator(renderer);
  };

  const populateSkyBakeUniforms = (id: AtmosphereId, cloudsLoaded: boolean): void => {
    if (!skyBakeMat) return;
    const pal = atmospherePalette(id);
    const u = skyBakeMat.uniforms;
    const zenith = u.uZenithColor!.value as Color;
    const horizon = u.uHorizonColor!.value as Color;
    const sun = u.uSunColor!.value as Color;
    zenith.setHex(pal.zenith);
    horizon.setHex(pal.horizon);
    (u.uGroundColor!.value as Color).setHex(pal.skyGround);
    sun.setHex(pal.sunColor);
    computeSkyHorizonLinear(zenith, horizon, sun, 1, u.uAirColor!.value as Color);
    (u.uDiscTop!.value as Color).setHex(pal.discTop);
    (u.uDiscBottom!.value as Color).setHex(pal.discBottom);
    u.uDiscScale!.value = 1;
    (u.uSunDir!.value as Vector3).set(...pal.sunOffset).normalize();
    u.uSkyCityMode!.value = 1;
    u.uCloudEnabled!.value = cloudsLoaded ? 1 : 0;
    u.uTime!.value = 0;
    u.uCloudSteps!.value = clouds.uCloudSteps.value;
    u.uCloudCoverage!.value = pal.cloudCoverage;
    u.uCirrus!.value = pal.cirrus;
    u.uHaze!.value = pal.fogDensity / 0.0006;
    // Reflections see the same photo sky as the eye, without the stars.
    const photoLook = SKY_PHOTO_LOOKS[id];
    u.uSkyPhotoNight!.value = photoLook.night;
    u.uSkyPhotoTint!.value = photoLook.tint;
    u.uSkyStars!.value = 0;
  };

  /** GL-2: No-op on interactive tier (eliminates 483-617ms throwaway PMREM post-reveal spike). */
  const prewarmSkyBake = (): void => {
    if (disposedFlag || skyBakePrewarmed || activeRenderTier === "interactive") return;
    skyBakePrewarmed = true;
    try {
      ensureSkyBakeResources();
      populateSkyBakeUniforms(desiredSkyPreset, false);
      const throwaway = skyPmrem!.fromScene(skyBakeEnvScene!, 0, 0.1, 100, { size: 16 });
      throwaway.dispose();
    } catch (error) {
      console.warn("Procedural sky-bake prewarm failed", error);
    }
  };

  let openingEnvPreset: AtmosphereId | null = desiredSkyPreset;
  // Bake the very same shader in an isolated scene. On interactive tier, skip the redundant
  // post-reveal 256px convolution for the opening sky preset (mats.envMap already covers boot).
  const queueSkyBake = (id: AtmosphereId) => {
    if (!frame0Audited || skyEnvTargets.has(id) || skyLoading.has(id)) return;
    if (activeRenderTier === "interactive" && id === openingEnvPreset) return;
    skyLoading.add(id);
    void field.ready.then(loaded => runSkyIdleSlot(12, () => {
      skyLoading.delete(id);
      if (disposedFlag || id !== desiredSkyPreset || !skyboxActive) return;
      try {
        ensureSkyBakeResources();
        populateSkyBakeUniforms(id, Boolean(loaded));
        skyEnvTargets.set(id, skyPmrem!.fromScene(skyBakeEnvScene!, 0, 0.1, 100, { size: 256 }));
        bindEnvironment();
      } catch (error) {
        console.warn("Procedural environment bake failed", id, error);
      }
    }));
  };

  const setSkyboxPreset: LightingAndPost["setSkyboxPreset"] = (preset, active, onEnvReady, durationMs) => {
    desiredSkyPreset = resolveAtmospherePreset(preset);
    skyboxActive = active;
    onEnvironment = onEnvReady;
    selectLook(preset, durationMs);
    if (active) {
      bindEnvironment();
      queueSkyBake(desiredSkyPreset);
    }
  };
  const setSkyboxActive = (active: boolean) => {
    skyboxActive = active;
    if (active) {
      bindEnvironment();
      queueSkyBake(desiredSkyPreset);
    }
  };
  const updateSkyDrift = (elapsedSec: number) => {
    clouds.uCloudTime.value = elapsedSec;
  };

  const applyComposerSizeIfDirty = (): void => {
    if (!composerSizeDirty) return;
    composerSizeDirty = false;
    composer.setPixelRatio(pendingComposerPr);
    composer.setSize(pendingComposerW, pendingComposerH);
    const bw = Math.max(1, Math.floor((pendingComposerW * pendingComposerPr) / 2));
    const bh = Math.max(1, Math.floor((pendingComposerH * pendingComposerPr) / 2));
    bloomPass.resolution.set(bw, bh);
    bloomPass.setSize(bw, bh);
    const fullW = Math.max(1, pendingComposerW * pendingComposerPr);
    const fullH = Math.max(1, pendingComposerH * pendingComposerPr);
    (lutPass.uniforms.uResolution!.value as Vector2).set(fullW, fullH);
    (lensPass.uniforms.uResolution!.value as Vector2).set(fullW, fullH);
  };

  let activeRenderTier: "interactive" | "studio" | "cinema_4k" = "interactive";
  let activeSamples = crispSamples;
  let lastCanvasW = Math.max(1, Math.floor(w));
  let lastCanvasH = Math.max(1, Math.floor(h));
  let lastCanvasPr = pixelRatio;

  const resolveTierMaxDpr = (): number => {
    const rawDpr = window.devicePixelRatio || 1;
    if (activeRenderTier === "cinema_4k") return rawDpr;
    if (activeRenderTier === "studio") return Math.min(rawDpr, 1.5);
    return Math.min(rawDpr, maxDpr);
  };

  const resize = (width: number, height: number): boolean => {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    const pr =
      activeRenderTier === "cinema_4k"
        ? Math.min(window.devicePixelRatio || 1, renderer.capabilities.maxTextureSize / Math.max(safeW, safeH))
        : displayRatio(graphics.resolution, resolveTierMaxDpr(), safeW, safeH, renderer.capabilities.maxTextureSize);
    if (safeW === lastCanvasW && safeH === lastCanvasH && Math.abs(pr - lastCanvasPr) < 1e-4) {
      return false;
    }
    lastCanvasW = safeW;
    lastCanvasH = safeH;
    lastCanvasPr = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(safeW, safeH, false);
    pendingComposerW = safeW;
    pendingComposerH = safeH;
    pendingComposerPr = pr;
    composerSizeDirty = true;
    if (bloomPass.enabled || lutActive || lensPass.enabled) {
      applyComposerSizeIfDirty();
    }
    return true;
  };

  let diagramResolveCompiled = false;
  let lastDiagramW = 0;
  let lastDiagramH = 0;
  let lastDiagramSamples = -1;
  const prewarmDiagramTarget = (): void => {
    const dw = Math.max(1, Math.floor(pendingComposerW * pendingComposerPr));
    const dh = Math.max(1, Math.floor(pendingComposerH * pendingComposerPr));
    const targetSamples = activeRenderTier === "interactive" ? crispSamples : Math.min(activeSamples || 4, renderer.capabilities.maxSamples);
    if (
      diagram &&
      diagramResolveCompiled &&
      lastDiagramW === dw &&
      lastDiagramH === dh &&
      lastDiagramSamples === targetSamples
    ) {
      return;
    }
    if (diagram && diagram.samples !== targetSamples) {
      diagram.dispose();
      diagram = undefined;
    }
    diagram ??= new WebGLRenderTarget(dw, dh, {
      ...(renderTarget.texture.format === RGBFormat
        ? { format: RGBFormat, type: UnsignedInt101111Type }
        : { type: HalfFloatType }),
      samples: targetSamples,
    });
    if (lastDiagramW !== dw || lastDiagramH !== dh) {
      diagram.setSize(dw, dh);
    }
    lastDiagramW = dw;
    lastDiagramH = dh;
    lastDiagramSamples = targetSamples;
    if (!diagramResolveCompiled) {
      diagramResolveCompiled = true;
      // OutputPass lazily populates its SRGB_TRANSFER + toneMapping defines inside `render()` on first call!
      // Render 1x1 into a tiny offscreen scratch target so its EXACT program compiles during prewarm (raw Δprograms = 0 during morph!).
      let scratchRt: WebGLRenderTarget | null = null;
      const prevRt = renderer.getRenderTarget();
      const prevRenderToScreen = resolveDiagram.renderToScreen;
      try {
        scratchRt = new WebGLRenderTarget(1, 1);
        resolveDiagram.renderToScreen = false;
        resolveDiagram.render(renderer, scratchRt, diagram, 0, false);
      } catch {
        // Safe fallback on headless mock renderers
      } finally {
        resolveDiagram.renderToScreen = prevRenderToScreen;
        renderer.setRenderTarget(prevRt);
        scratchRt?.dispose();
      }
    }
  };

  // Sprint 5 (Curtain Step B): Two offscreen sRGB wipe-cache targets + single full-screen composite quad.
  let curtainCityTarget: WebGLRenderTarget | null = null;
  let curtainLensTarget: WebGLRenderTarget | null = null;
  let curtainTargetW = 0;
  let curtainTargetH = 0;
  const curtainQuadScene = new Scene();
  const curtainQuadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const curtainQuadGeo = new PlaneGeometry(2, 2);
  const curtainQuadMat = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    uniforms: {
      tCity: { value: null as Texture | null },
      tLens: { value: null as Texture | null },
      uSplitX: { value: 0.5 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tCity;
      uniform sampler2D tLens;
      uniform float uSplitX;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vUv.x < uSplitX ? texture2D(tCity, vUv) : texture2D(tLens, vUv);
      }
    `,
  });
  const curtainQuadMesh = new Mesh(curtainQuadGeo, curtainQuadMat);
  curtainQuadMesh.frustumCulled = false;
  curtainQuadScene.add(curtainQuadMesh);

  const ensureCurtainTargets = (): { city: WebGLRenderTarget; lens: WebGLRenderTarget } => {
    const dw = Math.max(1, Math.floor(pendingComposerW * pendingComposerPr));
    const dh = Math.max(1, Math.floor(pendingComposerH * pendingComposerPr));
    if (!curtainCityTarget || !curtainLensTarget) {
      const opts = {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      };
      curtainCityTarget = new WebGLRenderTarget(dw, dh, opts);
      curtainLensTarget = new WebGLRenderTarget(dw, dh, opts);
      curtainTargetW = dw;
      curtainTargetH = dh;
    } else if (curtainTargetW !== dw || curtainTargetH !== dh) {
      curtainCityTarget.setSize(dw, dh);
      curtainLensTarget.setSize(dw, dh);
      curtainTargetW = dw;
      curtainTargetH = dh;
    }
    return { city: curtainCityTarget, lens: curtainLensTarget };
  };

  const renderToCurtainTarget = (slot: "city" | "lens"): void => {
    const density = slot === "city" ? prepareAtmosphere() : fog.density;
    try {
      drawCurtainTarget(slot);
    } finally {
      fog.density = density;
    }
  };

  const drawCurtainTarget = (slot: "city" | "lens"): void => {
    const targets = ensureCurtainTargets();
    const dest = slot === "city" ? targets.city : targets.lens;
    const lutStrength = Number(lutPass.uniforms.uStrength?.value ?? 0);
    const needsComposer = !stageBypassPostActive && (bloomPass.enabled || lensPass.enabled || (lutActive && lutStrength > 0.005));
    prewarmDiagramTarget();
    const prevRenderToScreen = resolveDiagram.renderToScreen;
    if (needsComposer) {
      applyComposerSizeIfDirty();
      const prevComposerRTS = composer.renderToScreen;
      const prevLutOutEnabled = lutOutputPass ? lutOutputPass.enabled : false;
      const prevLutEnabled = lutPass.enabled;
      const prevOutputEnabled = outputPass.enabled;
      const prevLutSplit = lutPass.uniforms.uSplitX?.value;
      const prevLensSplit = lensPass.uniforms.uSplitX?.value;
      try {
        if (lutPass.uniforms.uSplitX) lutPass.uniforms.uSplitX.value = 1.0;
        if (lensPass.uniforms.uSplitX) lensPass.uniforms.uSplitX.value = 1.0;
        if (lutOutputPass) lutOutputPass.enabled = false;
        lutPass.enabled = lutActive && lutStrength > 0.005;
        outputPass.enabled = false;
        composer.renderToScreen = false;
        composer.render();
        resolveDiagram.renderToScreen = false;
        resolveDiagram.render(renderer, dest, composer.readBuffer, 0, false);
      } finally {
        if (lutPass.uniforms.uSplitX && prevLutSplit !== undefined) lutPass.uniforms.uSplitX.value = prevLutSplit;
        if (lensPass.uniforms.uSplitX && prevLensSplit !== undefined) lensPass.uniforms.uSplitX.value = prevLensSplit;
        composer.renderToScreen = prevComposerRTS;
        if (lutOutputPass) lutOutputPass.enabled = prevLutOutEnabled;
        lutPass.enabled = prevLutEnabled;
        outputPass.enabled = prevOutputEnabled;
        resolveDiagram.renderToScreen = prevRenderToScreen;
        renderer.setRenderTarget(null);
      }
    } else {
      try {
        renderer.setRenderTarget(diagram!);
        renderer.render(scene, camera);
        resolveDiagram.renderToScreen = false;
        resolveDiagram.render(renderer, dest, diagram!, 0, false);
      } finally {
        resolveDiagram.renderToScreen = prevRenderToScreen;
        renderer.setRenderTarget(null);
      }
    }
  };

  const compositeCurtain = (splitUv01: number): void => {
    const targets = ensureCurtainTargets();
    curtainQuadMat.uniforms.tCity!.value = targets.city.texture;
    curtainQuadMat.uniforms.tLens!.value = targets.lens.texture;
    curtainQuadMat.uniforms.uSplitX!.value = Math.max(0, Math.min(1, splitUv01));
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, pendingComposerW, pendingComposerH);
    renderer.render(curtainQuadScene, curtainQuadCam);
  };

  // Sprint 6 R2 (P3): Precompile active Frame-1 composer post-pass materials (LUT, bloom/composite,
  // and output pass) against their exact matching render targets during the compile hold so ZERO
  // post-pass shaders or sky textures stall inside `firstDraw`!
  const precompilePostPasses = async (
    targetRenderer: WebGLRenderer = renderer,
    targetCamera: Camera = camera,
  ): Promise<void> => {
    if (disposedFlag) return;
    applyComposerSizeIfDirty();
    syncPostPassRouting();

    const r = targetRenderer as unknown as {
      initTexture?: (t: Texture) => void;
      compileAsync?: (o: Mesh, c: Camera) => Promise<unknown>;
      compile?: (o: Mesh, c: Camera) => void;
      getRenderTarget: () => WebGLRenderTarget | null;
      setRenderTarget: (rt: WebGLRenderTarget | null) => void;
    };

    if (typeof r.initTexture === "function") {
      r.initTexture(identity);
      if (clouds.uCloudField.value.image) r.initTexture(clouds.uCloudField.value);
    }

    const compileQuad = (
      mesh: Mesh | undefined,
      rt: WebGLRenderTarget | null,
      pending: Promise<unknown>[],
    ): void => {
      if (!mesh) return;
      try {
        r.setRenderTarget(rt);
        if (typeof r.compileAsync === "function") {
          pending.push(Promise.resolve(r.compileAsync(mesh, curtainQuadCam)).catch(() => {}));
        } else if (typeof r.compile === "function") {
          r.compile(mesh, curtainQuadCam);
        }
      } catch {
        // Safe fallback on mock renderers
      }
    };

    const syncLutUniformsForCompile = (pass: ShaderPass): void => {
      if (pass.uniforms.tDiffuse) {
        pass.uniforms.tDiffuse.value = composer.readBuffer.texture;
      }
      if (pass.uniforms.uCityDepth) {
        pass.uniforms.uCityDepth.value = composer.readBuffer.depthTexture;
      }
      const projection = targetCamera.projectionMatrix.elements;
      if (pass.uniforms.uProjection?.value && projection[0] && projection[5]) {
        (pass.uniforms.uProjection.value as Vector2).set(projection[10]!, projection[14]!);
        (pass.uniforms.uRayScale!.value as Vector2).set(1 / projection[0]!, 1 / projection[5]!);
      }
      if (pass.uniforms.uCameraHeight) {
        pass.uniforms.uCameraHeight.value = targetCamera.position.y;
      }
    };

    const prevRt = r.getRenderTarget();
    const pending: Promise<unknown>[] = [];
    try {
      type PassWithQuad = { fsQuad?: { _mesh?: Mesh }; _fsQuad?: { _mesh?: Mesh } };

      // 1. Active fused LUT + ToneMapping + sRGB Output pass (default Frame-1 path -> renders to screen `null`)
      // Three.js 0.187.0 exposes `_fsQuad` on ShaderPass/UnrealBloomPass (older versions used `fsQuad`).
      if (lutOutputPass?.enabled) {
        syncLutUniformsForCompile(lutOutputPass);
        const p = lutOutputPass as unknown as PassWithQuad;
        const quadMesh = (p._fsQuad ?? p.fsQuad)?._mesh;
        compileQuad(quadMesh, null, pending);
      }

      // 2. Active unfused LUT pass (renders into HDR `composer.writeBuffer`)
      if (lutPass.enabled) {
        syncLutUniformsForCompile(lutPass);
        const p = lutPass as unknown as PassWithQuad;
        const quadMesh = (p._fsQuad ?? p.fsQuad)?._mesh;
        compileQuad(quadMesh, composer.writeBuffer, pending);
      }

      // 3. Active Cinematic Lens pass (only compiled if enabled on Frame 1)
      if (lensPass.enabled) {
        if (lensPass.uniforms.tDiffuse) {
          lensPass.uniforms.tDiffuse.value = composer.readBuffer.texture;
        }
        const p = lensPass as unknown as PassWithQuad;
        const quadMesh = (p._fsQuad ?? p.fsQuad)?._mesh;
        const target = outputPass.enabled ? composer.writeBuffer : null;
        compileQuad(quadMesh, target, pending);
      }

      // 4. Active Bloom pass (only compiled if enabled on Frame 1 so unused bloom doesn't add 5+ programs!)
      if (bloomPass.enabled) {
        const bp = bloomPass as unknown as {
          _fsQuad?: { _mesh?: Mesh; material?: ShaderMaterial };
          fsQuad?: { _mesh?: Mesh; material?: ShaderMaterial };
          materialHighPassFilter?: ShaderMaterial;
          separableBlurMaterials?: ShaderMaterial[];
          compositeMaterial?: ShaderMaterial;
          renderTargetBright?: WebGLRenderTarget;
          renderTargetsHorizontal?: WebGLRenderTarget[];
        };
        const fsQuad = bp._fsQuad ?? bp.fsQuad;
        const origMat = fsQuad?.material;
        try {
          if (fsQuad && bp.materialHighPassFilter && bp.renderTargetBright) {
            fsQuad.material = bp.materialHighPassFilter;
            compileQuad(fsQuad._mesh, bp.renderTargetBright, pending);
          }
          if (fsQuad && Array.isArray(bp.separableBlurMaterials) && Array.isArray(bp.renderTargetsHorizontal)) {
            for (let i = 0; i < bp.separableBlurMaterials.length; i++) {
              const blurMat = bp.separableBlurMaterials[i];
              const rt = bp.renderTargetsHorizontal[i] ?? bp.renderTargetBright ?? composer.writeBuffer;
              if (blurMat && rt) {
                fsQuad.material = blurMat;
                compileQuad(fsQuad._mesh, rt, pending);
              }
            }
          }
          if (fsQuad && bp.compositeMaterial) {
            fsQuad.material = bp.compositeMaterial;
            compileQuad(fsQuad._mesh, composer.writeBuffer, pending);
          }
        } finally {
          if (fsQuad && origMat) fsQuad.material = origMat;
        }
      }

      // 5. Active OutputPass (only when unfused fallback or lens/bloom is active on Frame 1)
      if (outputPass.enabled) {
        let scratchRt: WebGLRenderTarget | null = null;
        const prevRTS = outputPass.renderToScreen;
        try {
          scratchRt = new WebGLRenderTarget(1, 1);
          outputPass.renderToScreen = false;
          outputPass.render(targetRenderer, scratchRt, composer.readBuffer, 0, false);
        } catch {
          // Safe fallback on headless mock renderers
        } finally {
          outputPass.renderToScreen = prevRTS;
          scratchRt?.dispose();
        }
      }
    } finally {
      r.setRenderTarget(prevRt);
    }

    if (pending.length > 0) {
      await Promise.all(pending);
    }
  };

  const render = (): void => {
    const density = prepareAtmosphere();
    try {
      drawFrame();
    } finally {
      fog.density = density;
    }
  };
  const drawFrame = (): void => {
    const lutStrength = Number(lutPass.uniforms.uStrength?.value ?? 0);
    const needsComposer = !stageBypassPostActive && (bloomPass.enabled || lensPass.enabled || (lutActive && lutStrength > 0.005));
    if (needsComposer) {
      applyComposerSizeIfDirty();
      composer.render();
    } else {
      prewarmDiagramTarget();
      renderer.setRenderTarget(diagram!);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      resolveDiagram.render(renderer, diagram!, diagram!, 0, false);
    }
    if (!frame0Audited) {
      frame0Audited = true;
      if (programAudit.enabled) {
        programAudit.markFrame0();
      }
      if (skyboxActive && activeRenderTier !== "interactive") queueSkyBake(desiredSkyPreset);
    }
  };

  let interactionMoving = false;
  let interactionRestoreTimer: ReturnType<typeof setTimeout> | null = null;

  const dispose = (): void => {
    disposedFlag = true;
    programAudit.dispose();
    if (skyIdleTimer !== null) {
      clearTimeout(skyIdleTimer);
      skyIdleTimer = null;
    }
    if (interactionRestoreTimer !== null) {
      clearTimeout(interactionRestoreTimer);
      interactionRestoreTimer = null;
    }
    scene.remove(skyDome);
    skyGeo.dispose();
    skyMat.dispose();
    // The decoded photos stay with the page for the next city. Only this renderer's copies on the GPU go.
    skyPhotosDisposed = true;
    skyDayTexture.dispose();
    skyNightTexture.dispose();
    releaseField(renderer);
    identity.dispose();
    for (const texture of dawnLuts.values()) texture.dispose();
    dawnLuts.clear();
    for (const rt of skyEnvTargets.values()) rt.dispose();
    skyEnvTargets.clear();
    skyBakeMat?.dispose();
    skyBakeMat = null;
    skyBakeEnvScene = null;
    skyPmrem?.dispose();
    skyPmrem = null;
    renderTarget.dispose();
    lutPass.dispose();
    lutOutputPass?.dispose();
    lensPass.dispose();
    outputPass.dispose();
    diagram?.dispose();
    resolveDiagram.dispose();
    curtainCityTarget?.dispose();
    curtainLensTarget?.dispose();
    curtainQuadGeo.dispose();
    curtainQuadMat.dispose();
    composer.dispose();
  };

  const applyLutQuality = (): void => {
    clouds.uCloudSteps.value = lowTierGpu || activeRenderTier === "interactive" || interactionMoving ? 3 : 6;
    clouds.uCloudEnabled.value = graphics.clouds ? 1 : 0;
    const u = lutPass.uniforms;
    const rawRefl = ({ off: 0, low: 6, high: 12, ultra: 24 })[graphics.reflections];
    const rawContact = ({ off: 0, low: 2, high: 4, ultra: 8 })[graphics.contact];
    // On integrated GPUs in interactive tier, bound per-pixel SSR/contact raymarch taps so 1440x900 stays locked at 60 FPS;
    // studio and cinema_4k keep full configured raymarch quality.
    // Cap interactive-tier SSR/contact depth taps for steady 60fps while preserving full quality in studio/cinema_4k.
    const capInteractive = lowTierGpu && activeRenderTier === "interactive";
    const baseRefl = capInteractive ? Math.min(rawRefl, 4) : activeRenderTier === "interactive" ? Math.min(rawRefl, 8) : rawRefl;
    const baseContact = capInteractive ? Math.min(rawContact, 2) : activeRenderTier === "interactive" ? Math.min(rawContact, 4) : rawContact;
    u.uReflectionSteps!.value = interactionMoving ? Math.min(baseRefl, 6) : baseRefl;
    u.uContactPairs!.value = interactionMoving ? Math.min(baseContact, 2) : baseContact;
  };

  const setInteractionQuality = (moving: boolean, onRestore?: () => void): void => {
    if (moving) {
      if (interactionRestoreTimer !== null) {
        clearTimeout(interactionRestoreTimer);
        interactionRestoreTimer = null;
      }
      if (!interactionMoving) {
        interactionMoving = true;
        applyLutQuality();
      }
      return;
    }
    if (interactionMoving && interactionRestoreTimer === null) {
      interactionRestoreTimer = setTimeout(() => {
        interactionRestoreTimer = null;
        if (disposedFlag) return;
        interactionMoving = false;
        applyLutQuality();
        onRestore?.();
      }, 160);
    }
  };

  const setRenderTierConfig = (tier: "interactive" | "studio" | "cinema_4k"): boolean => {
    activeRenderTier = tier;
    const maxTex = renderer.capabilities.maxTextureSize || 4096;
    const maxSamples = renderer.capabilities.maxSamples || 0;
    const dpr = window.devicePixelRatio || 1;
    let nextShadowSize = lowTierGpu ? 1024 : 1536;
    let nextPr = Math.min(dpr, maxDpr);
    let nextSamples = crispSamples;
    let nextCoverage = 1.0;

    if (tier === "studio") {
      nextShadowSize = Math.min(2048, maxTex);
      nextPr = Math.min(dpr, 1.5);
      nextSamples = Math.min(2, maxSamples);
      nextCoverage = 1.25;
    } else if (tier === "cinema_4k") {
      nextShadowSize = Math.min(4096, maxTex);
      nextPr = dpr;
      nextSamples = Math.min(4, maxSamples);
      nextCoverage = 2.45;
      lutActive = true;
    }

    // Shadow gate (§6.2): NEVER mutate `sunLight.castShadow` or `renderer.shadowMap.enabled` after boot!
    // Respect `graphics.shadows === "off"` cleanly without forcing shadows back on.
    const shadowsOff = graphics.shadows === "off";
    const shadow = sunLight.shadow;
    if (!shadowsOff) {
      const targetSize = graphics.shadows === "auto" ? nextShadowSize : Math.min(maxTex, Number(graphics.shadows));
      if (shadow.mapSize.width !== targetSize || shadow.mapSize.height !== targetSize) {
        shadow.map?.dispose();
        shadow.map = null;
        shadow.mapSize.set(targetSize, targetSize);
      }
      renderer.shadowMap.needsUpdate = true;
    } else {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
    }
    syncShadowIntensity();

    setShadowCoverage(nextCoverage);

    const safeW = Math.max(1, Math.floor(pendingComposerW));
    const safeH = Math.max(1, Math.floor(pendingComposerH));
    const finalPr =
      tier === "cinema_4k"
        ? Math.min(nextPr, maxTex / Math.max(safeW, safeH))
        : displayRatio(graphics.resolution, nextPr, safeW, safeH, maxTex);
    const didCanvasResize =
      safeW !== lastCanvasW || safeH !== lastCanvasH || Math.abs(finalPr - lastCanvasPr) >= 1e-4;
    if (didCanvasResize) {
      lastCanvasW = safeW;
      lastCanvasH = safeH;
      lastCanvasPr = finalPr;
      renderer.setPixelRatio(finalPr);
      renderer.setSize(safeW, safeH, false);
    }
    pendingComposerPr = finalPr;

    if (nextSamples !== activeSamples) {
      activeSamples = nextSamples;
      const rw = Math.max(1, Math.floor(safeW * finalPr));
      const rh = Math.max(1, Math.floor(safeH * finalPr));
      const nextTarget = new WebGLRenderTarget(rw, rh, {
        ...(renderer.extensions.has("EXT_color_buffer_float")
          ? { format: RGBFormat, type: UnsignedInt101111Type }
          : { type: HalfFloatType }),
        samples: nextSamples,
        depthTexture: new DepthTexture(rw, rh),
        stencilBuffer: false,
      });
      composer.renderTarget1.dispose();
      composer.renderTarget2.dispose();
      composer.reset(nextTarget);
      renderTarget.dispose();
    }

    composerSizeDirty = true;
    applyComposerSizeIfDirty();
    applyLutQuality();
    syncPostPassRouting();
    return didCanvasResize;
  };

  setInfoViewLighting("city");

  return {
    setRenderTierConfig,
    getRenderTierConfig: () => activeRenderTier,
    isSkyboxReady: () => !skyboxActive || !skyLoading.has(desiredSkyPreset),
    setGraphics(settings){
      graphics=settings;
      applyLutQuality();
      // Shadow gate (§6.2): NEVER change `sunLight.castShadow` or `renderer.shadowMap.enabled` after boot
      // (both are shader program keys in WebGLPrograms.js:358,372 and cause multi-second stalls!).
      const shadow = sunLight.shadow;
      if (graphics.shadows === "off") {
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
      } else {
        const size = Math.min(
          renderer.capabilities.maxTextureSize,
          graphics.shadows === "auto" ? shadowRes : Number(graphics.shadows),
        );
        if (shadow.mapSize.width !== size || shadow.mapSize.height !== size) {
          shadow.map?.dispose();
          shadow.map = null;
          shadow.mapSize.set(size, size);
        }
        renderer.shadowMap.needsUpdate = true;
      }
      syncShadowIntensity();
      setBloomStrength(requestedBloom);
    },
    skyDome,
    sunLight,
    fillLight,
    hemiLight,
    composer,
    bloomPass,
    setInfoViewLighting,
    setStageLighting,
    setPlateTheme,
    setShadowFade,
    setShadowExtent,
    setBloomStrength,
    setCinematicLens,
    isCinematicLensEnabled: () => lensPass.enabled,
    setShadowCoverage,
    setAtmosphereLut,
    setLutStrip,
    setDawnLutPreset,
    setArrivalSun(offset, discScale) {
      // The next preset must slerp from the actual rising sun, including on resize.
      liveSun.copy(offset).normalize();
      clouds.uSunDir.value.copy(liveSun);
      syncPorterSunDir(liveSun);
      skyMat.uniforms.uDiscScale!.value = discScale;
    },
    setFirstLight(amount) {
      grade.uFirstLight!.value = clamp01(amount);
      invalidate();
    },
    setCloudCoverage(coverage) {
      cloudOverride = coverage === undefined ? undefined : clamp01(coverage);
      clouds.uCloudCoverage.value = cloudOverride ?? atmospherePalette(selected).cloudCoverage;
      invalidate();
    },
    setHaze(haze) {
      hazeOverride = haze === undefined ? undefined : clamp01(haze);
      skyMat.uniforms.uHaze!.value = hazeOverride ?? atmospherePalette(selected).fogDensity / 0.0006;
      invalidate();
    },
    isLutEnabled: () => lutActive,
    setSkyboxPreset,
    isAtmosphereTransitioning: () => Boolean(transition || lutTransition),
    setSkyboxActive,
    updateSkyDrift,
    getLoadedSkyboxes: () => Array.from(skyEnvTargets.keys()),
    skyUniforms: skyMat.uniforms as unknown as LightingAndPost["skyUniforms"],
    ensureComposerSize: applyComposerSizeIfDirty,
    prewarmDiagramTarget,
    precompilePostPasses,
    prewarmSkyBake,
    skyHorizonLinear,
    bindAtmosphereTargets,
    syncHorizonFogColor,
    aerialFogColor,
    setInteractionQuality,
    renderToCurtainTarget,
    compositeCurtain,
    resize,
    render,
    dispose,
  };
}
