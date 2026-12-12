import {woodlandShade} from "./woodland";
import {
  ACESFilmicToneMapping,
  BackSide,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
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
  PMREMGenerator,
  RepeatWrapping,
  RGBADepthPacking,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  TextureLoader,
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
import { GOOD_COLOR } from "../icons";
import { COMMODITY_COLORS } from "./brand";
import { atmosphereLut, createCinematicLensShaderConfig, createFilmicLutShaderConfig, resolveSkyboxUrl } from "./living-city";
import {
  createPolishedBrassRailMaps,
  createRoadAppearanceTextureSets,
  createSteampunkStyleMaterials,
  type ConcreteRoadAppearanceId,
  type SteampunkStyleMaterialSet,
} from "./assets/steampunk-textures";
import type { ArchitecturalStyleId, AtmospherePreset, InfoView, RoadAppearanceId } from "./types";

export type { ConcreteRoadAppearanceId, SteampunkStyleMaterialSet } from "./assets/steampunk-textures";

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
  envMap: Texture;
  readonly atlasesLoaded: boolean;
  atlasesReady: Promise<boolean>;
  applyInfoViewMaterials: (view: InfoView) => void;
  setSplitViewUniforms: (whiteout: number, flatten: number, disableShadows?: number) => void;
  updateMaterials: (elapsedSec: number) => void;
  /** Living-city drifting cloud-shadow strength (`0` = off; clamped to `[0, 0.6]`). */
  setCloudShadows?: (strength: number) => void;
  getCloudShadowStrength?: () => number;
  /** Updates PBR IBL environment reflections across all scene materials (e.g. from loaded CC0 cloud skyboxes). */
  setEnvironmentMap?: (envTex: Texture) => void;
  /** Syncs atmosphere-reactive materials (especially GTA river water reflections & sun-glint path) to active preset. */
  setAtmosphere?: (preset: AtmospherePreset) => void;
  /** Live-switches all road, curb, junction & courtyard textures across the 4 Sumer-Steampunk road appearances with zero GPU leaks. */
  setRoadAppearance: (appearance: Exclude<RoadAppearanceId, "auto">) => void;
  getRoadAppearance?: () => Exclude<RoadAppearanceId, "auto">;
  dispose: () => void;
}

export interface LightingAndPost {
  setGraphics: (settings:Graphics)=>void;
  skyDome: Mesh;
  sunLight: DirectionalLight;
  fillLight: DirectionalLight;
  hemiLight: HemisphereLight;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  setInfoViewLighting: (view: InfoView) => void;
  setShadowExtent: (halfSize: number) => void;
  setBloomStrength: (strength: number) => void;
  /** Social-media cinematic lens: tilt-shift focus band + vignette + vibrance + soft bloom floor. */
  setCinematicLens: (enabled: boolean) => void;
  isCinematicLensEnabled: () => boolean;
  /** Scales max directional-shadow frustum coverage (render distance). */
  setShadowCoverage: (scale: number) => void;
  /** Analytic 3D-style Filmic Color-Grading LUT pass (active in `city` view; strictly bypassed in whiteout lenses). */
  setAtmosphereLut: (preset: AtmospherePreset, enabled: boolean, strength?: number) => void;
  isLutEnabled: () => boolean;
  /** Loads & binds local CC0 2K equirectangular cloud skybox + bakes PMREM IBL environment reflections. */
  setSkyboxPreset: (preset: AtmospherePreset, active: boolean, onEnvReady?: (envTex: Texture) => void) => void;
  setSkyboxActive: (active: boolean) => void;
  /** Slow photographic cloud drift rotation (`elapsedSec`). */
  updateSkyDrift: (elapsedSec: number) => void;
  getLoadedSkyboxes: () => AtmospherePreset[];
  skyUniforms: {
    uZenithColor: { value: Color };
    uHorizonColor: { value: Color };
    uGroundColor: { value: Color };
    uSunColor: { value: Color };
    uSunDir: { value: Vector3 };
  };
  /** Flushes any deferred composer/bloom resize immediately (used before Split Compare reads `composer.readBuffer`). */
  ensureComposerSize: () => void;
  resize: (width: number, height: number) => void;
  render: () => void;
  dispose: () => void;
}

/** Sun-baked, weathered Sumerian/Mediterranean architectural roof palette (deep kiln clay, burnt umber & aged slate). */
export const MUTED_ROOF_PALETTE: readonly number[] = [
  0x963f2c, // Sun-Baked Terracotta
  0x425d78, // Weathered Slate Blue
  0x546e48, // Mediterranean Sage
  0xa3722e, // Smoked Ochre
  0x8d4c52, // Aged Clay Rose
  0x694d67, // Deep Plum Tile
  0x3d6868, // Oxidized Teal Slate
  0x824227, // Burnt Umber Sienna
  0x5c6344, // Weathered Olive
  0x4d5469, // Basalt Storm Slate
  0x945b36, // Kiln Sandstone Clay
  0x703834, // Dark Charred Brick
];

/** Single-meaning Carved-Clay Policy Density ramp: warm ash stone -> low ochre -> mid kiln terracotta -> deep ember-crimson. */
export function policyHeatColor(t: number, target = new Color()): Color {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.05) {
    return target.setHex(0xd8cfc4);
  }
  if (c < 0.38) {
    const k = (c - 0.05) / 0.33;
    return target.setHex(0xd8cfc4).lerp(new Color(0xd9a75c), k);
  }
  if (c < 0.72) {
    const k = (c - 0.38) / 0.34;
    return target.setHex(0xd9a75c).lerp(new Color(0xc85a32), k);
  }
  const k = (c - 0.72) / 0.28;
  return target.setHex(0xc85a32).lerp(new Color(0x9b2c1a), k);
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

function makeMeadowTextures(anisotropy: number): { albedo: CanvasTexture; normal: CanvasTexture } {
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
  const size = 512;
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
      let r = 98 + glade * 30 + (tuft - 0.5) * 20 + dryClover * 24 + bladeA * 18;
      let g = 110 + glade * 26 + (tuft - 0.5) * 18 + dryClover * 12 + bladeB * 15;
      let b = 64 + glade * 15 + (tuft - 0.5) * 12 - dryClover * 3;
      if (earthShow > 0) {
        r = r * (1 - earthShow * 0.42) + 132 * (earthShow * 0.42);
        g = g * (1 - earthShow * 0.46) + 108 * (earthShow * 0.46);
        b = b * (1 - earthShow * 0.40) + 76 * (earthShow * 0.40);
      }
      if (flowerSpeck > 0) {
        r = Math.min(238, r + 52);
        g = Math.min(230, g + 44);
        b = Math.min(170, b + 16);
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
  const size = 512;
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
  const size = 512;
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

function makeStrataMicroTextures(anisotropy: number): {
  albedo: CanvasTexture;
  normal: CanvasTexture;
} {
  const size = 512;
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
      const macro =
        Math.sin(u * 2 + v * 1 + 0.4 * Math.cos(v * 2)) * 0.24 +
        Math.cos(u * 3 - v * 2 + 0.35 * Math.sin(u * 3)) * 0.18 +
        Math.sin(u * 6 + v * 5) * 0.11;
      const bladeWisp =
        Math.sin(u * 29 + v * 13 + Math.sin(v * 9) * 1.4) * 0.10 +
        Math.cos(u * 17 - v * 33 + Math.cos(u * 11) * 1.2) * 0.08;
      const grain = ((((x * 31 + y * 83) ^ (x * y * 11)) & 63) / 63 - 0.5) * 0.22;
      const speckSeed = ((x * 53 + y * 97) ^ (x * 13 - y * 29)) & 255;
      const isWarmSpeck = speckSeed === 7 || speckSeed === 113 || speckSeed === 191;
      const isEarthSpeck = speckSeed === 41 || speckSeed === 197 || speckSeed === 83;
      const h = Math.max(0, Math.min(1, 0.52 + macro * 0.30 + bladeWisp + grain));
      height[y * size + x] = h;

      // Rich painterly Mediterranean grass-blade & dry-clover warm-earth variation (ZERO flat olive plastic!)
      const warmGlade = Math.max(0, Math.min(1, 0.5 + macro * 1.2));
      const baseMul = 0.76 + 0.24 * h;
      let r = baseMul * (234 + warmGlade * 24 + bladeWisp * 30);
      let g = baseMul * (234 + warmGlade * 10 + bladeWisp * 22);
      let b = baseMul * (198 + (1 - warmGlade) * 16 - bladeWisp * 10);
      if (isWarmSpeck) {
        r = Math.min(254, r + 28);
        g = Math.min(248, g + 20);
        b = Math.max(145, b - 20);
      } else if (isEarthSpeck) {
        r = Math.max(148, r - 10);
        g = Math.max(138, g - 24);
        b = Math.max(112, b - 32);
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

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.65, 0.86, 0.98, [1, 1], anisotropy);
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
  const size = 512;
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
  const size = 512;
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
      const bed =
        Math.sin(v * 6 + 0.8 * Math.sin(u * 2)) * 0.34 +
        Math.cos(v * 13 - u * 3 + 0.5 * Math.cos(u * 4)) * 0.22;
      const fracture = Math.abs(Math.sin(u * 5 + v * 2 + 0.6 * Math.sin(v * 3)));
      const crack = fracture < 0.14 ? (0.14 - fracture) / 0.14 : 0;
      const grit = ((((x * 29 + y * 73) ^ (x * y * 17)) & 63) / 63 - 0.5) * 0.18;
      const h = Math.max(0, Math.min(1, 0.58 + bed * 0.36 - crack * 0.42 + grit));
      height[y * size + x] = h;

      // Layered travertine/limestone/shale rock tones
      const warmBand = Math.max(0, Math.min(1, 0.5 + bed * 0.9));
      const shade = (0.72 + 0.28 * h) * (1 - crack * 0.32);
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(Math.max(58, Math.min(240, (132 + warmBand * 46) * shade)));
      aImg.data[idx + 1] = Math.round(Math.max(58, Math.min(234, (128 + warmBand * 38) * shade)));
      aImg.data[idx + 2] = Math.round(Math.max(56, Math.min(220, (121 + warmBand * 24) * shade)));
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
  const size = 256;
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
  const size = 256;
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

function buildDaylightPmremEnv(renderer: WebGLRenderer): Texture {
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new Scene();
  const skyGeo = new SphereGeometry(40, 24, 16);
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
  return target.texture;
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
): { y: number; dx: number; dz: number } {
  const ampScale = 0.24 + 0.76 * Math.max(0, Math.min(1, edgeFactor));
  const p1 = (x * 0.24 + z * 0.97) * 0.21 - time * 1.55;
  const p2 = (x * -0.68 + z * 0.73) * 0.34 - time * 1.95;
  const p3 = (x * 0.79 + z * 0.61) * 0.51 - time * 2.35;

  const a1 = 0.072 * ampScale;
  const a2 = 0.042 * ampScale;
  const a3 = 0.022 * ampScale;

  const y = a1 * Math.sin(p1) + a2 * Math.sin(p2) + a3 * Math.sin(p3);
  const c1 = a1 * 0.21 * Math.cos(p1);
  const c2 = a2 * 0.34 * Math.cos(p2);
  const c3 = a3 * 0.51 * Math.cos(p3);
  const dx = c1 * 0.24 + c2 * -0.68 + c3 * 0.79;
  const dz = c1 * 0.97 + c2 * 0.73 + c3 * 0.61;
  return { y, dx, dz };
}

// Bake a tile of the three drifting octaves once. At the city scale the
// 512 texels span 1.88 km. Adjacent lattice rows wrap at each frequency,
// so neither the wind nor a long playback can expose a seam.
function makeCloudCover() {
  const size = 512;
  const pixels = new Uint8Array(size * size);
  const smooth = (t: number) => t*t*(3-2*t);
  const octave = (period: number, x: number, y: number) => {
    const random = new Float32Array(period*period);
    for(let i=0;i<random.length;i++) {
      const n = Math.sin((i%period+x)*127.1+(Math.floor(i/period)+y)*311.7)*43758.5453;
      random[i] = n-Math.floor(n);
    }
    return (u: number,v: number) => {
      const x=u*period, y=v*period, i=Math.floor(x), j=Math.floor(y);
      const a=smooth(x-i), b=smooth(y-j);
      const row=(k: number) => random[k*period+i]!*(1-a)+random[k*period+(i+1)%period]!*a;
      return row(j)*(1-b)+row((j+1)%period)*b;
    };
  };
  const low=octave(16,0,0), middle=octave(34,17,5), high=octave(75,-3,9);
  for(let i=0;i<pixels.length;i++) {
    const u=((i%size)+.5)/size, v=(Math.floor(i/size)+.5)/size;
    const density=.62*low(u,v)+.28*middle(u,v)+.10*high(u,v);
    pixels[i]=Math.round(255*smooth(Math.max(0,Math.min(1,(density-.5)/.24))));
  }
  const cover=new DataTexture(pixels,size,size,RedFormat);
  cover.minFilter=cover.magFilter=LinearFilter;
  cover.wrapS=cover.wrapT=RepeatWrapping;
  cover.needsUpdate=true;
  return cover;
}

export function createObservatoryMaterials(
  renderer: WebGLRenderer,
  onAtlasesLoaded?: () => void,
): ObservatoryMaterials {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const envMap = buildDaylightPmremEnv(renderer);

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
  const timeUniform = { value: 0.0 };
  const whiteoutUniform = { value: 0.0 };
  const tradeFlattenUniform = { value: 0.0 };
  const disableShadowsUniform = { value: 0.0 };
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
  // Cloud shadows modulate direct sun as the sky drifts over town.
  const cloudCover = makeCloudCover();
  const cloudTimeUniform = { value: 0.0 };
  const cloudStrengthUniform = { value: 0.0 };
  const cloudScaleUniform = { value: 0.0085 };
  const cloudWindUniform = { value: new Vector2(0.03, 0.012) };
  const CLOUD_SHADE_GLSL = `
#ifndef ERIDU_CLOUD_SHADE
#define ERIDU_CLOUD_SHADE
uniform float uCloudTime;
uniform float uCloudStrength;
uniform float uCloudScale;
uniform vec2 uCloudWind;
uniform sampler2D uCloudCover;
float eriduCloudShade(vec3 viewPos) {
  if (uCloudStrength <= 0.001) return 1.0;
  // View -> world: p_w = R^T * p_v + cameraPosition (row-vector multiply == transpose).
  vec3 worldPos = (vec4(viewPos, 0.0) * viewMatrix).xyz + cameraPosition;
  vec2 p = worldPos.xz * uCloudScale + uCloudWind * uCloudTime;
  float cover = texture2D(uCloudCover, p/16.0).r;
  return 1.0 - cover * uCloudStrength;
}
#endif
`;

  // In-shader shadow suppression so Trade & Split Compare skip shadow sampling with zero sunLight.castShadow churn
  const injectDisableShadows = (
    shader: { uniforms: Record<string, { value: unknown }> },
    fragmentShader: string,
  ): string => {
    shader.uniforms.uDisableShadows = disableShadowsUniform;
    shader.uniforms.uCloudCover = { value: cloudCover };
    shader.uniforms.uCloudTime = cloudTimeUniform;
    shader.uniforms.uCloudStrength = cloudStrengthUniform;
    shader.uniforms.uCloudScale = cloudScaleUniform;
    shader.uniforms.uCloudWind = cloudWindUniform;
    const withClouds = fragmentShader.includes("eriduCloudShade(-vViewPosition)")
      ? fragmentShader
      : fragmentShader.replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          float _eriduCloud = eriduCloudShade(-vViewPosition);
          reflectedLight.directDiffuse *= _eriduCloud;
          reflectedLight.directSpecular *= _eriduCloud;
          `,
        );
    return (
      "uniform float uDisableShadows;\n" +
      CLOUD_SHADE_GLSL +
      withClouds.replace(
        "#include <lights_fragment_begin>",
        `
        bool _eriduReceiveShadow = receiveShadow && (uDisableShadows < 0.5);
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
              float lamp = min(1.,uLanterns*2.7)*smoothstep(.53,.86,room);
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
  districtMasonry.roof.onBeforeCompile=shader=>{
    shader.fragmentShader=injectDisableShadows(shader,shader.fragmentShader);
  };
  districtMasonry.wall.onBeforeCompile=shader=>{
    shader.uniforms.uLanterns=eraNightUniform;
    const varying="varying vec2 vBays; varying vec3 vEriduWorldPos;\n";
    shader.vertexShader=varying+shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vBays=uv-vec2(64.,0.);
      vEriduWorldPos=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
    `);
    shader.fragmentShader=injectDisableShadows(shader,varying+"uniform float uLanterns;\n"+
      shader.fragmentShader.replace("#include <emissivemap_fragment>",`
        #include <emissivemap_fragment>
        vec2 pane=vBays;
        vec2 footprint=fwidth(pane);
        if (pane.x>=31.99) { ${arcade} }
        else if(pane.x>=0. && pane.x<=1.) {
          // The same room field as the street shader, integrated over
          // an unresolved pane instead of resolving individual mullions.
          float room=.5+.5*sin(dot(vEriduWorldPos,vec3(.74,1.52,.65)));
          float lamp=clamp(2.7*uLanterns,0.,1.)*smoothstep(.45,.91,room);
          totalEmissiveRadiance+=mix(vec3(.029,.05,.067),vec3(1.23,.56,.154),lamp);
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

  type AssetSurfaceTag = "body" | "roof" | "brick" | "stone" | "plaster" | "timber" | "foliage";

  const applyWhiteoutShader = (
    mat: MeshStandardMaterial,
    flattenable: boolean,
    infoRoughness = 0.94,
    surfaceTag: AssetSurfaceTag = "body",
  ): void => {
    mat.roughnessMap = null;
    const key = flattenable
      ? `eridu_whiteout_flat_v9_model_${surfaceTag}_${infoRoughness}`
      : `eridu_whiteout_v9_model_${surfaceTag}_${infoRoughness}`;
    const isRoof = surfaceTag === "roof";
    const isBrickPool = surfaceTag === "brick";
    const isTimberPool = surfaceTag === "timber";
    const isFoliagePool = surfaceTag === "foliage";
    const allowMetalHighlight = surfaceTag === "stone" || surfaceTag === "plaster" || surfaceTag === "brick";
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uLanterns = eraNightUniform;
      shader.uniforms.uTradeFlatten = tradeFlattenUniform;
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uFlatAlabasterCol = { value: flatAlabasterCol };
      shader.uniforms.uLandmarkAlabasterCol = { value: landmarkAlabasterCol };

      let vShader =
        `uniform float uWhiteout;\nuniform float uTradeFlatten;\nvarying float vInstanceTint;\nvarying vec3 vEriduWorldPos;\nvarying vec3 vEriduWorldNormal;\nvarying vec3 vRawVertCol;\n` +
        shader.vertexShader;
      const worldPosCapture = `
          vec4 _eriduWpLocal = vec4(transformed, 1.0);
          vec3 _eriduWN = objectNormal;
          #ifdef USE_INSTANCING
            _eriduWpLocal = instanceMatrix * _eriduWpLocal;
            _eriduWN = mat3(instanceMatrix) * _eriduWN;
          #endif
          vEriduWorldPos = (modelMatrix * _eriduWpLocal).xyz;
          vEriduWorldNormal = normalize(mat3(modelMatrix) * _eriduWN);
      `;
      if (flattenable) {
        vShader = vShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          #ifdef USE_INSTANCING_COLOR
            float instTintV = clamp(length(instanceColor.rgb - vec3(1.0)) * 2.8, 0.0, 1.0);
          #else
            float instTintV = 0.0;
          #endif
          transformed.y *= mix(1.0, 0.14, uTradeFlatten * (1.0 - instTintV * 0.86));
          ${worldPosCapture}
          `,
        );
      } else {
        vShader = vShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          ${worldPosCapture}
          `,
        );
      }
      shader.vertexShader = "varying vec3 vCivicLocal; varying vec2 vGlassUV;\n" + vShader.replace(
        "#include <color_vertex>",
        `
        vCivicLocal=position;
        vGlassUV = uv - vec2(64.0,0.0);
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
          vColor *= vec4(mix(color.rgb, vec3(0.918, 0.925, 0.933) * aoLumA, uWhiteout), color.a);
        #elif defined( USE_COLOR )
          float aoLum = dot(color.rgb, vec3(0.299, 0.587, 0.114)) * 0.24 + 0.76;
          vColor.rgb *= mix(color.rgb, vec3(0.918, 0.925, 0.933) * aoLum, uWhiteout);
        #endif
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= instanceColor.rgb;
          vInstanceTint = clamp(length(instanceColor.rgb - vec3(1.0)) * 2.8, 0.0, 1.0);
        #else
          vInstanceTint = 0.0;
        #endif
        #ifdef USE_BATCHING_COLOR
          vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
        #endif
        `,
      );

      // Classify the original face pigment before the district tint.
      // Eliminates bricks/stone mortar stamped onto fountain water, clay-pit mud, wooden beams, hedges, and bronze finials!
      const suppressMapExpr = isRoof
        ? "0.0"
        : isTimberPool
          ? "max(max(_mWater, _mMetal), max(_mFoliage, _mDarkRecess))"
          : isFoliagePool
            ? "max(max(_mWater, _mMetal), max(_mTimber, _mDarkRecess))"
            : "max(max(_mWater, _mMetal), max(_mFoliage, max(_mTimber, max(_mEarthFlat, _mDarkRecess))))";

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
          float _mMetal = ${
            allowMetalHighlight
              ? `smoothstep(0.60, 0.72, _vc.r)
            * smoothstep(0.44, 0.56, _vc.g)
            * smoothstep(0.28, 0.40, _vc.r - _vc.b)
            * smoothstep(0.18, 0.28, _vc.g - _vc.b)
            * (1.0 - smoothstep(0.20, 0.30, _vc.r - _vc.g))
            * (1.0 - _mWater) * (1.0 - _mFoliage)`
              : "0.0"
          };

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
          float _mEarthFlat = ${
            isBrickPool
              ? `max(_upFace, _isEarthHue * smoothstep(0.28, 0.56, _nyAbs)) * (1.0 - _mWater) * (1.0 - _mFoliage)`
              : `_upFace * _isEarthHue * (1.0 - _mWater) * (1.0 - _mFoliage)`
          };
          // Prevent flat ground soil from stealing timber grain mask
          _mTimber *= (1.0 - _mEarthFlat * 0.75);

          // 6. Dark window / doorway recesses & forged iron
          float _mDarkRecess = (1.0 - smoothstep(0.15, 0.24, _vcLum)) * (1.0 - _mWater);

          float _mSuppressMap = ${suppressMapExpr};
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
            // Subtle architectural grounding gradient: gentle damp splash near y = 0..0.7 + warm sunlit upper masonry
            float _gAo = mix(.66, 1.0, smoothstep(0.0, 1.02, max(0.0, vEriduWorldPos.y)));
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

      // C2-AT-1: Sculptural Tufte / Cities: Skylines II architectural scale-model shading in semantic lenses (`uWhiteout > 0.005`):
      // preserves directional sun-vs-shadow face depth, subtle roof-crest separation, wall-base crevice AO & window cavity relief
      // while keeping Exporter/Importer/Hub/Inactive semantic hues 100% legible & distinct (0 extra draw calls, 0 city-view impact!).
      const scaleModelWhiteoutGlsl = `
          if (uWhiteout > 0.005) {
            vec3 _wmN = normalize(vEriduWorldNormal + vec3(0.0, 0.0001, 0.0));
            float _wmSunDot = dot(_wmN, normalize(vec3(0.62, 0.58, 0.52)));
            float _wmFaceShade = mix(0.76, 1.09, smoothstep(-0.65, 0.75, _wmSunDot));
            float _wmUpMask = smoothstep(0.60, 0.82, _wmN.y);
            float _wmRoofLift = ${isRoof ? "1.11" : "1.0 + _wmUpMask * 0.08"};
            float _wmBaseAo = mix(0.74, 1.0, smoothstep(0.0, 1.25, max(0.0, vEriduWorldPos.y)));
            float _wmHeightLift = mix(0.95, 1.08, smoothstep(1.5, 12.0, max(0.0, vEriduWorldPos.y)));
            float _wmRecessAo = mix(1.0, 0.78, _mDarkRecess * (1.0 - _wmUpMask * 0.85));
            float _wmScaleShade = _wmFaceShade * _wmRoofLift * _wmBaseAo * _wmHeightLift * _wmRecessAo;
            vec3 _wmMod = diffuseColor.rgb * _wmScaleShade;
            _wmMod += vec3(0.032, 0.036, 0.042) * _wmUpMask * (${isRoof ? "0.78" : "0.42"});
            diffuseColor.rgb = mix(diffuseColor.rgb, _wmMod, uWhiteout);
          }
      `;

      const postColorMix = flattenable
        ? `
          #include <color_fragment>
          ${worldWeatheringGlsl}
          diffuseColor.rgb = mix(diffuseColor.rgb, uFlatAlabasterCol, uWhiteout * (1.0 - vInstanceTint));
          ${scaleModelWhiteoutGlsl}
        `
        : `
          #include <color_fragment>
          ${worldWeatheringGlsl}
          diffuseColor.rgb = mix(diffuseColor.rgb, uLandmarkAlabasterCol, uWhiteout * 0.82 * (1.0 - vInstanceTint));
          ${scaleModelWhiteoutGlsl}
        `;

      const fShader = surfaceVaryings +
        `uniform float uTime;\nuniform float uWhiteout;\nuniform float uInfoRough;\nuniform vec3 uFlatAlabasterCol;\nuniform vec3 uLandmarkAlabasterCol;\nvarying float vInstanceTint;\nvarying vec3 vEriduWorldPos;\nvarying vec3 vEriduWorldNormal;\nvarying vec3 vRawVertCol;\n` +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
            ${readSurface}
            #ifdef USE_MAP
              vec4 sampledDiffuseColor = texture2D( map, vMapUv );
              float _neutralizeAmt = max(uWhiteout, _mSuppressMap * (1.0 - uWhiteout));
              sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.955), _neutralizeAmt);
              diffuseColor *= sampledDiffuseColor;
            #endif
            `,
          )
          .replace("#include <color_fragment>", postColorMix)
          .replace(
            "#include <roughnessmap_fragment>",
            `
            vec4 eriduRelief = texture2D(normalMap, vNormalMapUv);
            float roughnessFactor = roughness * eriduRelief.a;
            float _rPatina = 0.94 + 0.12 * (0.5 + 0.5 * sin(vEriduWorldPos.x * 0.31 - vEriduWorldPos.z * 0.27 + vEriduWorldPos.y * 0.5));
            float _rDamp = mix(0.05, 0.0, smoothstep(0.0, 0.9, max(0.0, vEriduWorldPos.y)));
            float _baseR = clamp(roughnessFactor * _rPatina + _rDamp, ${isRoof ? "0.53" : "0.48"}, 0.98);
            _baseR = mix(_baseR, 0.82, _mTimber);
            _baseR = mix(_baseR, 0.90, _mEarthFlat);
            _baseR = mix(_baseR, 0.86, _mFoliage);
            _baseR = mix(_baseR, 0.28, _mMetal);
            _baseR = mix(_baseR, 0.10, _mWater);
            roughnessFactor = mix(_baseR, uInfoRough, uWhiteout);
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor = mix(metalnessFactor, 0.72, _mMetal);
            metalnessFactor = mix(metalnessFactor, 0.10, _mWater);
            metalnessFactor *= (1.0 - uWhiteout);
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
              float _normKeep = (1.0 - _mSuppressMap * 0.96) * (1.0 - uWhiteout * 0.68);
              mapN.xy *= normalScale * _normKeep;
              normal = normalize( tbn * mapN );
            #elif defined( USE_BUMPMAP )
              normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
            #endif
            if (uWhiteout < 0.99) {
              float _nCity = 1.0 - uWhiteout;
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
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            ${allowMetalHighlight || surfaceTag === "body" || isTimberPool ? `
            // Classic window UVs carry their own coordinates. Resolve the
            // sash and transom only when the view can distinguish them.
            vec2 pane = vGlassUV;
            vec2 footprint = fwidth(pane);
            if (uWhiteout < .01 && pane.x >= 31.99) {
              ${arcade}            } else if (uWhiteout < 0.01 && pane.x >= 0.0 && pane.x <= 1.0 && abs(vEriduWorldNormal.y) < 0.16) {
              vec2 dist = abs(pane-vec2(0.5,0.65));
              vec2 frame = smoothstep(vec2(0.008),vec2(0.038)+footprint*0.34,dist);
              vec2 border = min(pane,1.0-pane);
              float detail = 1.0-smoothstep(0.075,0.27,max(footprint.x,footprint.y));
              float clear = mix(0.88,frame.x*frame.y*smoothstep(0.012,0.058,min(border.x,border.y)),detail);
              vec3 viewDir = normalize(cameraPosition-vEriduWorldPos);
              float rim = pow(max(0.0,1.0-abs(dot(normalize(vEriduWorldNormal),viewDir))),3.0);
              float dusk = clamp(uLanterns*2.7,0.0,1.0);
              float sky = 0.19+0.46*rim+0.42*pane.y;
              // Smooth room gradients avoid slicing a pane at a grid boundary.
              float room = 0.5+0.5*sin(dot(vEriduWorldPos,vec3(0.74,1.52,0.65)));
              vec3 glass = mix(vec3(0.012,0.028,0.044),vec3(0.107,0.192,0.235),sky);
              glass *= (1.0-dusk*0.9)*(0.35+0.55*room);
              float lamp = dusk*${isTimberPool ? "(0.52+0.48*room)" : "smoothstep(0.45,0.91,room)"};
              vec3 lit = mix(vec3(1.0,0.54,0.19),vec3(1.0,0.34,0.055),room);
              totalEmissiveRadiance += (glass + lit*lamp*(1.75-0.65*pane.y))*clear;
            } else if (${isTimberPool?"false":"true"} && uLanterns > 0.001 && uWhiteout < 0.01 && _mDarkRecess > 0.2
                && abs(vEriduWorldNormal.y) < 0.16 && vEriduWorldPos.y > 1.15) {
              vec3 bay = floor(vEriduWorldPos * vec3(0.32, 0.30, 0.32) + 0.5);
              float seed = fract(sin(dot(bay,vec3(12.81,31.72,7.53))) * 4245.18);
              float glow = smoothstep(0.35,0.87,seed) * _mDarkRecess * min(1.0, uLanterns * 2.45);
              totalEmissiveRadiance += vec3(1.65,0.67,0.15) * glow;
            }` : ""}
            ${surfaceTag==="stone" ? `
            // Grazing pools of amber light climb the keep and gate piers.
            if (uWhiteout<.01 && uLanterns>.001) {
              vec2 wall=abs(vCivicLocal.xz);
              float u=min(wall.x,wall.y),v=max(wall.x,wall.y);
              float h=max(.0,vCivicLocal.y);
              float cone=1.-smoothstep(.0,.9+h*.16,min(abs(u-2.2),abs(u-6.65)));
              float reach=smoothstep(4.5,6.8,v)*(1.-smoothstep(1.,10.,h))*(1.-smoothstep(9.,11.,v));
              totalEmissiveRadiance+=vec3(.95,.39,.093)*reach*(.11+.69*cone)*min(uLanterns*2.7,1.);
            }` : ""}
            if (_mWater > 0.02 && uWhiteout < 0.99) {
              vec3 _fwV = normalize(vViewPosition);
              vec3 _fwN = normalize(normal);
              float _fwFresnel = pow(1.0 - max(dot(_fwN, _fwV), 0.0), 3.4);
              vec3 _fwSunV = normalize((viewMatrix * vec4(normalize(vec3(228.0, 122.0, 148.0)), 0.0)).xyz);
              vec3 _fwH = normalize(_fwV + _fwSunV);
              float _fwGlint = pow(max(dot(_fwN, _fwH), 0.0), 96.0);
              totalEmissiveRadiance += vec3(0.88, 0.95, 0.98) * (_fwFresnel * 0.24 + _fwGlint * 0.45) * _mWater * (1.0 - uWhiteout);
            }
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, "uniform float uLanterns;\nvarying vec3 vCivicLocal; varying vec2 vGlassUV;\n" + fShader);
    };
  };

  const applyStandardWhiteoutShader = (
    mat: MeshStandardMaterial,
    infoHex: number,
    infoRoughness = 0.94,
  ): void => {
    const key = `eridu_std_whiteout_v3_${infoHex.toString(16)}_${infoRoughness}`;
    const infoCol = new Color(infoHex);
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uInfoCol = { value: infoCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.vertexShader =
        `varying vec3 vEriduWorldPos;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          vec4 _eriduStdWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            _eriduStdWp = instanceMatrix * _eriduStdWp;
          #endif
          vEriduWorldPos = (modelMatrix * _eriduStdWp).xyz;
          `,
        );
      const fShader =
        `uniform float uWhiteout;\nuniform vec3 uInfoCol;\nuniform float uInfoRough;\nvarying vec3 vEriduWorldPos;\n` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            if (uWhiteout < 0.99) {
              float _sAo = mix(0.80, 1.0, smoothstep(0.0, 1.65, max(0.0, vEriduWorldPos.y)));
              float _sPat = 1.0 + 0.055 * sin(vEriduWorldPos.x * 0.14 + cos(vEriduWorldPos.z * 0.12) * 1.3);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * _sAo * _sPat, 1.0 - uWhiteout);
            }
            diffuseColor.rgb = mix(diffuseColor.rgb, uInfoCol, uWhiteout);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, uInfoRough, uWhiteout);
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor *= (1.0 - uWhiteout);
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

  // Fine Roman/Mesopotamian overlapping barrel terracotta roof tiles (2.2× UV density, natural matte clay — NOT glossy plastic!)
  const assetRoofMat = new MeshStandardMaterial({
    map: roofShingle.albedo,
    normalMap: roofShingle.normal,
    normalScale: new Vector2(0.84, 0.84),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.80,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.34,
  });
  applyWhiteoutShader(assetRoofMat, false, 0.94, "roof");

  const assetBodyFlatMat = new MeshStandardMaterial({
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
  applyWhiteoutShader(assetBodyFlatMat, true, 0.94, "body");

  const assetRoofFlatMat = new MeshStandardMaterial({
    map: roofShingle.albedo,
    normalMap: roofShingle.normal,
    normalScale: new Vector2(0.84, 0.84),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.80,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.34,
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

  const [assetFoliageMat, assetFoliageFlatMat] = makeAssetSurfacePair(foliagePbr, 1.05, 0.86, 0.01, 0.40, "foliage");
  const [assetPlasterMat, assetPlasterFlatMat] = makeAssetSurfacePair(troweledPlasterPbr, 0.72, 0.88, 0.02, 0.44, "plaster");
  const [assetTimberMat, assetTimberFlatMat] = makeAssetSurfacePair(cedarTimberPbr, 0.95, 0.84, 0.02, 0.42, "timber");
  const [assetStoneMat, assetStoneFlatMat] = makeAssetSurfacePair(dressedStonePbr, 0.92, 0.84, 0.03, 0.48, "stone");
  const [assetBrickMat, assetBrickFlatMat] = makeAssetSurfacePair(weatheredBrickPbr, 1.12, 0.90, 0.03, 0.42, "brick");

  // GTA Vice City 512×512 Procedural RGBA Alpha-Cutout Leaf-Cluster Canopy Textures (solid core + feathery serrated leaf perimeter + RGB bleed for zero mip fringes!)
  const makeAlphaLeafCardTexture = (kind: "broadleaf" | "cypress"): CanvasTexture => {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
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
    const windSnippet = `
      vec4 _treeInstWp = vec4(0.0, 0.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        _treeInstWp = instanceMatrix * _treeInstWp;
      #endif
      vec3 _treeWorldOrigin = (modelMatrix * _treeInstWp).xyz;
      float _windWeight = smoothstep(0.55, 3.6, transformed.y);
      float _windPhase = uTime * 1.65 + _treeWorldOrigin.x * 0.17 + _treeWorldOrigin.z * 0.13 + transformed.y * 0.45;
      transformed.x += sin(_windPhase) * ${amp.toFixed(4)} * _windWeight;
      transformed.z += cos(_windPhase * 0.82 + 1.1) * ${(amp * 0.78).toFixed(4)} * _windWeight;
    `;

    mat.customProgramCacheKey = () => `eridu_vice_city_tree_canopy_v1_${kind}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uFlatAlabasterCol = { value: flatAlabasterCol };
      shader.vertexShader =
        `uniform float uTime;\nvarying vec3 vEriduWorldPos;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          ${windSnippet}
          vec4 _eriduTreeWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            _eriduTreeWp = instanceMatrix * _eriduTreeWp;
          #endif
          vEriduWorldPos = (modelMatrix * _eriduTreeWp).xyz;
          `,
        );
      const fShader =
        `uniform float uWhiteout;\nuniform vec3 uFlatAlabasterCol;\nvarying vec3 vEriduWorldPos;\n` +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          // Preserve leaf texture at the horizon in the white model.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.32,.395,.31), uWhiteout*.54);
          `,
        );
      shader.fragmentShader = injectDisableShadows(shader, fShader);
    };

    // Matching wind-synced dappled shadow depth material!
    depthMat.customProgramCacheKey = () => `eridu_vice_city_tree_depth_v1_${kind}`;
    depthMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.vertexShader =
        `uniform float uTime;\n` +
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
  applyStandardWhiteoutShader(valleyTerrainMat, 0xd7dce0, 0.96);

  // Vertex-colored painterly Caesar III/IV meadow, countryside glades & limestone mountain ridges:
  // Multi-octave domain-warped stochastic sampling + warm atmospheric horizon haze (ZERO diagonal tiling, ZERO contour banding!).
  const meadowTerrainMat = new MeshStandardMaterial({
    map: strataMicro.albedo,
    normalMap: strataMicro.normal,
    normalScale: new Vector2(0.85, 0.85),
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
  meadowTerrainMat.customProgramCacheKey = () => "eridu_valley_terrain_v13_zagros_geology";
  meadowTerrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uLattice={value:lattice};
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uInfoTerCol = { value: terrainInfoCol };
    shader.uniforms.uHorizonHazeCol = horizonHazeUniform;
    shader.uniforms.uCityRadius = cityRadiusUniform;
    shader.uniforms.uGroveShade={value:shade.texture};
    shader.uniforms.uGroveSpan=shade.span;
    shader.uniforms.uEraWarmth = eraWarmthUniform;
    shader.uniforms.uEraNight = eraNightUniform;
    shader.uniforms.uEraCopper = eraCopperUniform;
    shader.uniforms.uEraOvercast = eraOvercastUniform;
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
            float mtnSunAspect = dot(mtnN, normalize(vec3(0.62, 0.45, 0.52)));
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
          float agroRadial = smoothstep(uCityRadius - 24.0, uCityRadius + 6.0, organicDist) * (1.0 - smoothstep(430.0, 640.0, radialDist));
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
            litBase *= mix(vec3(1.0), vec3(1.30, 0.86, 0.56), uEraWarmth * 0.78);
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
          // 4. D400 TRUE Cities: Skylines After Dark midnight sapphire-indigo darkening (~48% darker terrain -> conduits/rings pop!)
          if (uEraNight > 0.001) {
            litBase *= mix(vec3(1.0), vec3(0.30, 0.40, 0.62), uEraNight * 0.90);
          }

          // Layered Rayleigh atmospheric aerial perspective: keeps foreground foothills razor-crisp, separates mid-ridges in dusty
          // Mediterranean azure-lavender, and blends distant Zagros silhouettes gracefully into the glowing horizon!
          float midRidges = smoothstep(380.0, 920.0, radialDist);
          float farRidges = smoothstep(760.0, 1550.0, radialDist);
          float lowHorizonMask = 1.0 - smoothstep(28.0, 165.0, vTerrainWorldPos.y);
          vec3 azureAerial = mix(vec3(0.34, 0.44, 0.58), uHorizonHazeCol, 0.42 + 0.42 * lowHorizonMask);
          vec3 nightAwareAerial = mix(azureAerial, uHorizonHazeCol, clamp(uEraNight + uEraOvercast * 0.7 + uEraWarmth * 0.45, 0.0, 1.0));
          float hazeT = (midRidges * (0.16 + 0.22 * lowHorizonMask) + farRidges * 0.30) * (1.0 - uWhiteout);
          litBase = mix(litBase, nightAwareAerial, clamp(hazeT, 0.0, 0.62));
          diffuseColor.rgb = mix(litBase, uInfoTerCol, uWhiteout * 0.42);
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
            if (distNormalKeep > 0.14 && uWhiteout < 0.98) {
              vec3 mapNA = texture2D( normalMap, uvA ).xyz * 2.0 - 1.0;
              vec3 mapNB = texture2D( normalMap, uvB ).xyz * 2.0 - 1.0;
              vec2 mapNB_rot = mat2(0.0698, -0.9976, 0.9976, 0.0698) * mapNB.xy;
              vec3 mapN = vec3(mix(mapNA.xy, mapNB_rot, tBlendMap), mix(mapNA.z, mapNB.z, tBlendMap));
              #if defined( USE_PACKED_NORMALMAP )
                mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
              #endif
              mapN.xy *= normalScale * distNormalKeep * (1.0 - uWhiteout * 0.85);
              normal = normalize( tbn * mapN );
            }
          #elif defined( USE_BUMPMAP )
            normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
          #endif
          // Multi-scale craggy geological limestone/basalt facet & strata normal relief on mountain slopes & ridges (y > 1.5)
          float mtnNormMask = smoothstep(1.5, 18.0, vTerrainWorldPos.y) * (1.0 - uWhiteout);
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
          roughnessFactor = mix(roughnessFactor, 0.96, uWhiteout);
          `,
        );
    // Give the low, wooded side of each ridge a recognisable value
    // through the distance haze. Retain the local light and rock colour.
    shader.fragmentShader = injectDisableShadows(shader, fTerShader).replace(
      "#include <fog_fragment>",`
      #include <fog_fragment>
      vec2 groveUv=vTerrainWorldPos.xz/uGroveSpan+.5;
      float shade=texture2D(uGroveShade,groveUv).r;
      float bench=smoothstep(.15,4.,vTerrainWorldPos.y)*(1.-smoothstep(15.,43.,vTerrainWorldPos.y));
      float shadeAmount=(.46*shade+.17*bench)*(1.-.6*uWhiteout);
      gl_FragColor.rgb*=1.-shadeAmount*vec3(1.,.80,1.08);`);
  };

  const hexGroundMat = new MeshStandardMaterial({
    map: meadow.albedo,
    normalMap: meadow.normal,
    normalScale: new Vector2(0.6, 0.6),
    roughnessMap: whiteLinearTex,
    color: new Color(0xd6dfc6),
    roughness: 0.93,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.42,
  });
  applyStandardWhiteoutShader(hexGroundMat, 0xe1e5e8, 0.95);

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
  applyStandardWhiteoutShader(townEarthMat, 0xe1e5e8, 0.95);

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
  applyStandardWhiteoutShader(riverBankMat, 0xd3d8dc, 0.95);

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
  quayWallMat.customProgramCacheKey = () => "eridu_quay_travertine_v1";
  quayWallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uQuayInfoCol = { value: quayInfoCol };
    shader.vertexShader =
      `varying vec3 vQuayWorldPos;\nvarying vec3 vQuayWorldNormal;\nvarying vec2 vQuayUv;\n` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        vec4 _qWp = vec4(transformed, 1.0);
        vec3 _qWn = objectNormal;
        #ifdef USE_INSTANCING
          _qWp = instanceMatrix * _qWp;
          _qWn = mat3(instanceMatrix) * _qWn;
        #endif
        vQuayWorldPos = (modelMatrix * _qWp).xyz;
        vQuayWorldNormal = normalize(mat3(modelMatrix) * _qWn);
        vQuayUv = uv;
        `,
      );
    const fQuayShader =
      `uniform float uWhiteout;\nuniform vec3 uQuayInfoCol;\nvarying vec3 vQuayWorldPos;\nvarying vec3 vQuayWorldNormal;\nvarying vec2 vQuayUv;\n` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          vec3 _qN = normalize(vQuayWorldNormal + vec3(0.0, 0.0001, 0.0));
          float _qUpMask = smoothstep(0.55, 0.82, _qN.y);
          if (uWhiteout < 0.99) {
            float _qCity = 1.0 - uWhiteout;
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
          if (uWhiteout > 0.005) {
            vec3 _qWhiteCol = uQuayInfoCol * mix(0.86, 1.03, _qUpMask);
            diffuseColor.rgb = mix(diffuseColor.rgb, _qWhiteCol, uWhiteout);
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
          roughnessFactor = mix(_qBaseR, 0.94, uWhiteout);
          `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
          #include <metalnessmap_fragment>
          metalnessFactor *= (1.0 - uWhiteout);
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
  riverWaterMat.customProgramCacheKey = () => "eridu_river_water_v10_turquoise_craft";
  const waterShallowCol = new Color(0x36968e);
  const waterMidCol = new Color(0x217577);
  const waterDeepCol = new Color(0x135567);
  const waterQuayShadowCol = new Color(0x0d2b38);
  const waterSkyZenithCol = new Color(0x4b86c6);
  const waterSkyHorizonCol = new Color(0xf8ca94);
  const waterCloudCol = new Color(0xfff3df);
  const waterSunCol = new Color(0xffe0a8);
  const waterSunDir = new Vector3(228, 122, 148).normalize();
  const waterSunGlintStrength = { value: 1.05 };
  const waterFoamCol = new Color(0xf2efe4);
  const waterInfoCol = new Color(0xc3d4e3);

  const applyWaterAtmosphere = (preset: AtmospherePreset): void => {
    if (preset === "mediterranean") {
      waterShallowCol.setHex(0x3da8a6);
      waterMidCol.setHex(0x1c738a);
      waterDeepCol.setHex(0x0f4762);
      waterQuayShadowCol.setHex(0x0f3447);
      waterSkyZenithCol.setHex(0x387cd4);
      waterSkyHorizonCol.setHex(0xd6ecfa);
      waterCloudCol.setHex(0xf8fbff);
      waterSunCol.setHex(0xfff7e6);
      waterSunDir.set(160, 255, 118).normalize();
      waterSunGlintStrength.value = 0.98;
      waterFoamCol.setHex(0xf4fafc);
      riverWaterMat.envMapIntensity = 0.41;
    } else if (preset === "cyber_dusk") {
      waterShallowCol.setHex(0x225d6e);
      waterMidCol.setHex(0x133954);
      waterDeepCol.setHex(0x092036);
      waterQuayShadowCol.setHex(0x081828);
      waterSkyZenithCol.setHex(0x1b2c56);
      waterSkyHorizonCol.setHex(0xeb8d4d);
      waterCloudCol.setHex(0xffb87e);
      waterSunCol.setHex(0xffa152);
      waterSunDir.set(238, 74, 122).normalize();
      waterSunGlintStrength.value = 1.28;
      waterFoamCol.setHex(0xd6c4b8);
      riverWaterMat.envMapIntensity = 0.56;
    } else {
      // golden_hour (default)
      waterShallowCol.setHex(0x36968e);
      waterMidCol.setHex(0x217577);
      waterDeepCol.setHex(0x135567);
      waterQuayShadowCol.setHex(0x0d2b38);
      waterSkyZenithCol.setHex(0x4b86c6);
      waterSkyHorizonCol.setHex(0xf8ca94);
      waterCloudCol.setHex(0xfff3df);
      waterSunCol.setHex(0xffe0a8);
      waterSunDir.set(228, 122, 148).normalize();
      waterSunGlintStrength.value = 1.05;
      waterFoamCol.setHex(0xf2efe4);
      riverWaterMat.envMapIntensity = 0.38;
    }
  };

  riverWaterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uLattice={value:lattice};
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uShallowCol = { value: waterShallowCol };
    shader.uniforms.uMidCol = { value: waterMidCol };
    shader.uniforms.uDeepCol = { value: waterDeepCol };
    shader.uniforms.uQuayShadowCol = { value: waterQuayShadowCol };
    shader.uniforms.uSkyZenithCol = { value: waterSkyZenithCol };
    shader.uniforms.uSkyHorizonCol = { value: waterSkyHorizonCol };
    shader.uniforms.uCloudCol = { value: waterCloudCol };
    shader.uniforms.uSunCol = { value: waterSunCol };
    shader.uniforms.uSunDir = { value: waterSunDir };
    shader.uniforms.uSunGlintStrength = waterSunGlintStrength;
    shader.uniforms.uFoamCol = { value: waterFoamCol };
    shader.uniforms.uInfoWaterCol = { value: waterInfoCol };

    shader.vertexShader =
      `
      uniform float uTime;
      uniform float uWhiteout;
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
          float vAmpScale = (0.24 + 0.76 * vEdge) * vDistDamp * (1.0 - uWhiteout);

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
      uniform vec3 uShallowCol;
      uniform vec3 uMidCol;
      uniform vec3 uDeepCol;
      uniform vec3 uQuayShadowCol;
      uniform vec3 uSkyZenithCol;
      uniform vec3 uSkyHorizonCol;
      uniform vec3 uCloudCol;
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      uniform float uSunGlintStrength;
      uniform vec3 uFoamCol;
      uniform vec3 uInfoWaterCol;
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

            // Sunlit Mediterranean jade-turquoise shallow bank absorption -> rich royal lapis-teal mid-channel -> deep indigo center
            float rDepthT = clamp((rEdgeDist + rBankWarp + rLapWave) / 0.25, 0.0, 1.0);
            rCol = mix(uShallowCol, uMidCol, smoothstep(0.0, 0.46, rDepthT));
            rCol = mix(rCol, uDeepCol, smoothstep(0.36, 1.0, rDepthT));

            // Subtle wet-masonry contact shadow hugging the immediate stone quay waterline
            float rQuayShadow = 1.0 - smoothstep(0.0, 0.026, rEdgeDist);
            rCol = mix(rCol, uQuayShadowCol, rQuayShadow * 0.46);

            // Warm sunlit emerald-turquoise shallow-shelf scattering just outside the quay contact shadow
            float rShallowGlow = smoothstep(0.012, 0.052, rEdgeDist) * (1.0 - smoothstep(0.065, 0.22, rEdgeDist));
            rCol += vec3(0.022, 0.052, 0.046) * rShallowGlow * (0.65 + 0.35 * rDetailFade);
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

          diffuseColor.rgb = mix(rCol, uInfoWaterCol, uWhiteout);
          `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
          #include <roughnessmap_fragment>
          float rFoamRoughMask = 1.0 - smoothstep(0.0, 0.052, max(0.0, 0.5 - abs(vRiverUv.x - 0.5)));
          roughnessFactor = mix(mix(roughnessFactor, 0.54, rFoamRoughMask * 0.55), 0.94, uWhiteout);
          `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          #include <normal_fragment_maps>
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
          #endif

          // Short cross-current capillary waves break the wide bands of sky
          // reflected at street height. Fade below the projected pixel size.
          vec2 riffle = vRiverWorldPos.xz * vec2(0.82, 3.8) - vec2(wt * 0.32, wt * 1.46);
          rSlope += vec2(rwNoise(riffle), rwNoise(riffle + 13.0)) * 0.16 - 0.08;
          rSlope *= (0.18 + 0.82 * nDetailFade) * (1.0 - uWhiteout);
          normal = normalize(normal + (viewMatrix * vec4(rSlope.x, 0.0, rSlope.y, 0.0)).xyz);
          `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
          #include <emissivemap_fragment>
          vec3 rV = normalize(vViewPosition);
          vec3 rN = normalize(normal);
          float rCityMask = 1.0 - uWhiteout;

          // Physical Schlick Fresnel skybox & golden-hour horizon reflection at grazing angles vs turquoise depth looking down
          float rNdotV = max(dot(rN, rV), 0.0);
          float rFresnel = 0.035 + 0.965 * pow(1.0 - rNdotV, 3.6);
          vec3 rWorldV = normalize(cameraPosition - vRiverWorldPos);
          vec3 rWorldN = normalize((vec4(rN, 0.0) * viewMatrix).xyz);
          vec3 rReflDir = reflect(-rWorldV, rWorldN);
          float rSkyElev = clamp(rReflDir.y, 0.0, 1.0);
          vec3 rSkyRefl = mix(uSkyHorizonCol, uSkyZenithCol, pow(rSkyElev, 0.54));

          // Soft sunlit drifting sky cloud bands mirrored gently across the current
          vec2 rCloudUv = rReflDir.xz / (rSkyElev + 0.24) * 1.25 + vec2(uTime * 0.010, uTime * 0.004);
          float rCloudWisp = smoothstep(0.32, 0.84, rwFbm(rCloudUv * 1.45));
          rSkyRefl = mix(rSkyRefl, uCloudCol, rCloudWisp * 0.26 * (1.0 - rSkyElev * 0.52));

          // Suppress mirror sheen inside lacy quay-edge lap-foam
          float rFoamSuppress = 1.0 - (1.0 - smoothstep(0.0, 0.045, max(0.0, 0.5 - abs(vRiverUv.x - 0.5)))) * 0.58;
          diffuseColor.rgb = mix(diffuseColor.rgb, rSkyRefl * vec3(0.58,0.84,0.98), rFresnel * 0.38 * rFoamSuppress * rCityMask);

          // Warm golden-hour grazing Fresnel sheen + organic wave-crest specular sun sparkle
          float sFade = 1.0 - smoothstep(180.0, 620.0, length(cameraPosition - vRiverWorldPos));
          vec3 sunWorldDir = normalize(uSunDir);
          vec3 sunViewDir = normalize((viewMatrix * vec4(sunWorldDir, 0.0)).xyz);
          vec3 halfDir = normalize(rV + sunViewDir);
          float NdotH = max(dot(rN, halfDir), 0.0);

          float specSheen = pow(NdotH, 48.0) * 0.22;
          float specCore = pow(NdotH, 220.0) * 0.76;
          float glintN = rwNoise(vRiverWorldPos.xz * vec2(1.45, 0.72) + vec2(uTime * 0.65, -uTime * 1.15));
          float diamondGlint = pow(NdotH, 110.0) * smoothstep(0.54, 0.92, glintN) * 0.62;
          float horizonSunGlow = pow(max(dot(rReflDir, sunWorldDir), 0.0), 18.0) * rFresnel * 0.34;
          vec3 grazingSkySheen = rSkyRefl * rFresnel * 0.14 * (1.0 - rSkyElev * 0.45);

          totalEmissiveRadiance +=
            (uSunCol * ((specSheen + specCore + diamondGlint) * sFade + horizonSunGlow) * uSunGlintStrength + grazingSkySheen) * rFoamSuppress * rCityMask;
          `,
        );
    shader.fragmentShader = injectDisableShadows(shader, fWaterShader);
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
  applyStandardWhiteoutShader(roofTintMat, 0xe3e7ea, 0.94);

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
  applyStandardWhiteoutShader(cropWheatMat, 0xdce0e3, 0.95);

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
  applyStandardWhiteoutShader(cropFlaxMat, 0xdce0e3, 0.95);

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
  applyStandardWhiteoutShader(clayPitMat, 0xd7dce0, 0.96);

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
  applyStandardWhiteoutShader(foliageMat, 0xd5dade, 0.94);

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
  ): void => {
    const key = `eridu_world_road_v4_${worldScale}_${infoHex.toString(16)}_${sunSheenStrength}`;
    const infoRoadCol = new Color(infoHex);
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uInfoRoadCol = { value: infoRoadCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uSunSheen = { value: sunSheenStrength };
      shader.vertexShader =
        "uniform float uWorldScale;\nvarying vec3 vWorldRoadPos;\n" +
        shader.vertexShader.replace(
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
        "uniform float uWhiteout;\nuniform vec3 uInfoRoadCol;\nuniform float uInfoRough;\nuniform float uSunSheen;\nvarying vec3 vWorldRoadPos;\n" +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            float roadMacro = 0.96 + 0.04 * sin(vWorldRoadPos.x * 0.085 + cos(vWorldRoadPos.z * 0.075));
            diffuseColor.rgb = mix(diffuseColor.rgb * roadMacro, uInfoRoadCol, uWhiteout);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            // Subtle worn limestone micro-polish variation so sunlit stones catch light cleanly while mortar stays matte
            float stoneSheenVar = 0.92 + 0.08 * sin(vWorldRoadPos.x * 0.37 - vWorldRoadPos.z * 0.29);
            roughnessFactor = mix(clamp(roughnessFactor * stoneSheenVar, 0.34, 0.92), uInfoRough, uWhiteout);
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor *= (1.0 - uWhiteout);
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
            #include <emissivemap_fragment>
            if (uSunSheen > 0.001 && uWhiteout < 0.99) {
              vec3 rdV = normalize(vViewPosition);
              vec3 rdN = normalize(normal);
              vec3 rdSun = normalize((viewMatrix * vec4(normalize(vec3(110.0, 145.0, 85.0)), 0.0)).xyz);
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
    const key = `eridu_imperial_highway_v7_${worldScale}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uBasaltCol = { value: impBasaltCol };
      shader.uniforms.uBronzeCol = { value: impBronzeCol };
      shader.uniforms.uDividerCol = { value: impDividerCol };
      shader.uniforms.uKerbCol = { value: impKerbCol };
      shader.uniforms.uInfoRoadCol = { value: impInfoCol };
      shader.uniforms.uTramTrack = impTramTrackUniform;
      shader.uniforms.uBronzeTrim = impBronzeTrimUniform;
      shader.vertexShader =
        "uniform float uWorldScale;\nvarying vec3 vWorldRoadPos;\nvarying vec2 vRoadLocalUv;\n" +
        shader.vertexShader.replace(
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
        uniform vec3 uBasaltCol;
        uniform vec3 uBronzeCol;
        uniform vec3 uDividerCol;
        uniform vec3 uKerbCol;
        uniform vec3 uInfoRoadCol;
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

            // Soft-feathered runner strips + burnished bronze trim + optional cobalt-lapis tramway median & brass rails
            float stoneJoint = 0.90 + 0.10 * smoothstep(0.0, 0.14, abs(fract(vRoadLocalUv.x * 3.5) - 0.5));
            float basaltMask = smoothstep(0.084, 0.104, edge) * (1.0 - smoothstep(0.118, 0.140, edge));
            float bronzeMask = smoothstep(0.062, 0.072, edge) * (1.0 - smoothstep(0.084, 0.094, edge));
            float kerbMask = 1.0 - smoothstep(0.052, 0.062, edge);
            float centerJoint = 0.86 + 0.14 * smoothstep(0.0, 0.16, abs(fract(vRoadLocalUv.x * 2.4) - 0.5));
            float centerWidth = mix(0.028, 0.095, uTramTrack);
            float centerMask = (1.0 - smoothstep(centerWidth * 0.65, centerWidth, abs(rv - 0.5))) * mix(0.40, 0.94, uTramTrack);

            // Parallel gleaming brass steam-tram rails & stone sleepers when uTramTrack > 0.5 (lapis_tramway)
            float railDistL = abs(rv - 0.31);
            float railDistR = abs(rv - 0.69);
            float railAA = min(0.05,0.45*fwidth(rv));
            float railMask = (1.0 - smoothstep(0.009-railAA, 0.017+railAA, min(railDistL, railDistR))) * uTramTrack;
            float railGroove = (1.0 - smoothstep(0.016, 0.026, min(railDistL, railDistR))) * (1.0 - railMask) * uTramTrack;
            float sleeperMask = step(0.45, fract(vRoadLocalUv.x * 4.5)) * smoothstep(0.23, 0.27, rv) * (1.0 - smoothstep(0.73, 0.77, rv)) * uTramTrack;

            vec3 basaltCol = uBasaltCol * stoneJoint;
            vec3 bronzeCol = uBronzeCol * (0.94 + 0.06 * sin(vRoadLocalUv.x * 28.0));
            vec3 dividerCol = uDividerCol * centerJoint;
            vec3 kerbCol = uKerbCol * stoneJoint;

            vec3 highwayCol = diffuseColor.rgb;
            highwayCol = mix(highwayCol, highwayCol * 0.86, sleeperMask * 0.45);
            highwayCol = mix(highwayCol, dividerCol, centerMask * max(uBronzeTrim, 0.25));
            highwayCol = mix(highwayCol, basaltCol, basaltMask * 0.78 * uBronzeTrim);
            highwayCol = mix(highwayCol, bronzeCol, bronzeMask * 0.92 * uBronzeTrim);
            highwayCol = mix(highwayCol, kerbCol, kerbMask * mix(0.68, 0.26, uBronzeTrim));
            highwayCol = mix(highwayCol, vec3(0.11, 0.095, 0.08), railGroove * 0.78);
            highwayCol = mix(highwayCol, bronzeCol, railMask * 0.66);
            diffuseColor.rgb = mix(highwayCol, uInfoRoadCol, uWhiteout);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            float rRv = clamp(vRoadLocalUv.y, 0.0, 1.0);
            float rEdge = min(rRv, 1.0 - rRv);
            float rBronze = smoothstep(0.062, 0.072, rEdge) * (1.0 - smoothstep(0.084, 0.094, rEdge)) * uBronzeTrim * (1.0 - uWhiteout);
            float rRail = (1.0 - smoothstep(0.009, 0.017, min(abs(rRv - 0.31), abs(rRv - 0.69)))) * uTramTrack * (1.0 - uWhiteout);
            float rLapisCenter = (1.0 - smoothstep(0.062, 0.095, abs(rRv - 0.5))) * uTramTrack * (1.0 - uWhiteout);
            roughnessFactor = mix(roughnessFactor, 0.30, rBronze);
            roughnessFactor = mix(roughnessFactor, 0.20, rLapisCenter * 0.80);
            roughnessFactor = mix(roughnessFactor, 0.14, rRail);
            roughnessFactor = mix(roughnessFactor, 0.94, uWhiteout);
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            float mRv = clamp(vRoadLocalUv.y, 0.0, 1.0);
            float mEdge = min(mRv, 1.0 - mRv);
            float mBronze = smoothstep(0.062, 0.072, mEdge) * (1.0 - smoothstep(0.084, 0.094, mEdge)) * uBronzeTrim * (1.0 - uWhiteout);
            float mRail = (1.0 - smoothstep(0.009, 0.017, min(abs(mRv - 0.31), abs(mRv - 0.69)))) * uTramTrack * (1.0 - uWhiteout);
            metalnessFactor = mix(metalnessFactor, 0.72, mBronze);
            metalnessFactor = mix(metalnessFactor, 0.90, mRail);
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
              vec3 ihSun = normalize((viewMatrix * vec4(normalize(vec3(110.0, 145.0, 85.0)), 0.0)).xyz);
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
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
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
  });
  applyStandardWhiteoutShader(roadCurbMat, 0xdfe4e9, 0.94);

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
  applyWorldRoadUvShader(roadPlinthMat, 0.14, 0xe1e5e8, 0.95, 0.09);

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

  // 4 Sumer-Steampunk Style Material Sets + 4 Pre-Baked Road Appearance PBR Sets
  const steampunkStyles = createSteampunkStyleMaterials(envMap, maxAniso);
  const applySteampunkWhiteoutShader = (
    mat: MeshStandardMaterial,
    infoHex: number,
    infoRoughness = 0.94,
    isEmissive = false,
  ): void => {
    const key = `eridu_sp_whiteout_v1_${infoHex.toString(16)}_${infoRoughness}_${isEmissive ? 1 : 0}`;
    const infoCol = new Color(infoHex);
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uInfoCol = { value: infoCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      let fShader =
        `uniform float uWhiteout;\nuniform vec3 uInfoCol;\nuniform float uInfoRough;\n` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            diffuseColor.rgb = mix(diffuseColor.rgb, uInfoCol, uWhiteout * 0.86);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, uInfoRough, uWhiteout);
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            metalnessFactor *= (1.0 - uWhiteout);
            `,
          );
      if (isEmissive) {
        fShader = fShader.replace(
          "#include <emissivemap_fragment>",
          `
          #include <emissivemap_fragment>
          totalEmissiveRadiance *= (1.0 - uWhiteout);
          `,
        );
      }
      shader.fragmentShader = injectDisableShadows(shader, fShader);
    };
  };
  applySteampunkWhiteoutShader(roadRailMat, 0xd4dae0, 0.92, true);
  for (const styleSet of Object.values(steampunkStyles)) {
    applySteampunkWhiteoutShader(styleSet.solid, 0xd8d3ca, 0.94, false);
    applySteampunkWhiteoutShader(styleSet.metallic, 0xd2d6dc, 0.92, false);
    applySteampunkWhiteoutShader(styleSet.glazed, 0xd4d9df, 0.92, false);
    applySteampunkWhiteoutShader(styleSet.emissive, 0xe4e7eb, 0.94, true);
    applySteampunkWhiteoutShader(styleSet.glass, 0xd9dfe5, 0.90, false);
  }

  const roadAppearanceSets = createRoadAppearanceTextureSets(maxAniso);
  let activeRoadAppearance: ConcreteRoadAppearanceId = "travertine_avenue";

  let roadReady=false;
  const setRoadAppearance = (appearance: ConcreteRoadAppearanceId): void => {
    if(roadReady && appearance===activeRoadAppearance)return;
    roadReady=true;
    const next = roadAppearanceSets[appearance] ?? roadAppearanceSets.travertine_avenue;
    activeRoadAppearance = next.id;

    const applyRoadPbr = (mat: MeshStandardMaterial, roughDelta = 0, metalDelta = 0) => {
      mat.map = next.road.albedo;
      mat.normalMap = next.road.normal;
      mat.roughnessMap = next.road.roughness;
      mat.normalScale.set(next.roadNormalScale, next.roadNormalScale);
      mat.roughness = Math.max(0.45, Math.min(0.96, next.roadRoughness + roughDelta));
      mat.metalness = Math.max(0.0, Math.min(0.45, next.roadMetalness + metalDelta));
      mat.needsUpdate = true;
    };

    applyRoadPbr(roadHighwayMat, -0.02, 0.01);
    applyRoadPbr(roadImperialMat, -0.04, 0.02);
    applyRoadPbr(roadLocalMat, 0.0, 0.0);
    applyRoadPbr(roadJunctionMat, 0.0, 0.0);

    const applyCurbPbr = (mat: MeshStandardMaterial) => {
      mat.map = next.curb.albedo;
      mat.normalMap = next.curb.normal;
      mat.roughnessMap = next.curb.roughness;
      mat.color.setHex(next.curbColorHex);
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

    impBasaltCol.setHex(next.highwayTrim.basaltHex);
    impBronzeCol.setHex(next.highwayTrim.bronzeHex);
    impDividerCol.setHex(next.highwayTrim.dividerHex);
    impKerbCol.setHex(next.highwayTrim.kerbHex);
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
  applyWorldRoadUvShader(courtyardStoneMat, 0.14, 0xe1e5e8, 0.95, 0.10);

  const parkGrassMat = new MeshStandardMaterial({
    map: parkGrassPbr.albedo,
    normalMap: parkGrassPbr.normal,
    normalScale: new Vector2(0.75, 0.75),
    roughnessMap: parkGrassPbr.roughness,
    color: new Color(0xffffff),
    roughness: 0.92,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.38,
  });
  applyWorldRoadUvShader(parkGrassMat, 0.16, 0xd8dde1, 0.95, 0.0);

  const roadDirtMat = new MeshStandardMaterial({
    map: roadDirtTex,
    normalMap: flatNormalTex,
    roughnessMap: whiteLinearTex,
    roughness: 0.95,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.35,
  });
  applyStandardWhiteoutShader(roadDirtMat, 0xcbd1d7, 0.96);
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
  applyStandardWhiteoutShader(roadCobbleMat, 0xcfd5db, 0.95);

  const roadPavedMat = new MeshStandardMaterial({
    map: roadPavedTex,
    normalMap: flatNormalTex,
    roughnessMap: whiteLinearTex,
    roughness: 0.85,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.48,
  });
  applyStandardWhiteoutShader(roadPavedMat, 0xd3d9df, 0.94);

  const flattenedPadMat = new MeshStandardMaterial({
    map: paperWhiteTex,
    color: new Color(0xd6d0c4),
    roughness: 0.94,
    metalness: 0.0,
    envMap,
    envMapIntensity: 0.25,
  });
  applyShadowSuppressShader(flattenedPadMat);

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
  const applyInfoViewMaterials = (view: InfoView): void => {
    const isCity = view === "city";
    const isTrade = view === "trade";
    whiteoutUniform.value = isCity ? 0.0 : 1.0;
    tradeFlattenUniform.value = isTrade ? 1.0 : 0.0;
    disableShadowsUniform.value = isTrade ? 1.0 : 0.0;
    flattenedPadMat.color.setHex(isTrade ? 0xd4ccbe : 0xe4e8ec);
  };

  const setSplitViewUniforms = (
    whiteout: number,
    flatten: number,
    disableShadows = flatten,
  ): void => {
    whiteoutUniform.value = whiteout;
    tradeFlattenUniform.value = flatten;
    disableShadowsUniform.value = disableShadows;
  };

  // All dedicated procedural PBR maps are crisp on frame 0 (never overwrite troweled plaster with brick atlas!)
  loadedFlag = true;
  const atlasesReady = Promise.resolve(true).then((ok) => {
    onAtlasesLoaded?.();
    return ok;
  });

  const updateMaterials = (elapsedSec: number): void => {
    timeUniform.value = elapsedSec;
    cloudTimeUniform.value = elapsedSec;
    waterRippleNormal.offset.set(elapsedSec * 0.014, elapsedSec * 0.008);
  };

  const envMaterials: MeshStandardMaterial[] = [
    assetBodyMat,
    assetRoofMat,
    assetBodyFlatMat,
    assetRoofFlatMat,
    assetFoliageMat,
    assetFoliageFlatMat,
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
    ...steampunkStyles.bastion_fort.all,
    ...steampunkStyles.rotunda_arcade.all,
    ...steampunkStyles.samarra_spiral.all,
    ...steampunkStyles.aqueduct_conservatory.all,
  ];

  const setEnvironmentMap = (nextEnv: Texture): void => {
    for (let i = 0; i < envMaterials.length; i++) {
      envMaterials[i]!.envMap = nextEnv;
    }
  };

  const setAtmosphere = (preset: AtmospherePreset): void => {
    applyWaterAtmosphere(preset);
  };

  const dispose = (): void => {
    for (const tex of trackedTextures) tex.dispose();
    cloudCover.dispose();
    lattice.dispose();
    districtMasonry.wall.dispose();
    districtMasonry.roof.dispose();
    assetBodyMat.dispose();
    assetRoofMat.dispose();
    assetBodyFlatMat.dispose();
    assetRoofFlatMat.dispose();
    assetFoliageMat.dispose();
    assetFoliageFlatMat.dispose();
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
    for (const styleSet of Object.values(steampunkStyles)) styleSet.dispose();
    for (const roadSet of Object.values(roadAppearanceSets)) roadSet.dispose();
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
    envMap,
    get atlasesLoaded() {
      return loadedFlag;
    },
    atlasesReady,
    applyInfoViewMaterials,
    setSplitViewUniforms,
    updateMaterials,
    setCloudShadows: (strength: number) => {
      cloudStrengthUniform.value = Math.max(0, Math.min(0.6, Number.isFinite(strength) ? strength : 0));
    },
    getCloudShadowStrength: () => cloudStrengthUniform.value,
    setEnvironmentMap,
    setAtmosphere,
    setRoadAppearance,
    getRoadAppearance: () => activeRoadAppearance,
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
): LightingAndPost {
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;

  const skyGeo = new SphereGeometry(3200, 48, 28);
  const skyFallbackTex = makeSolidTexture([128, 160, 200, 255], true);
  const skyMat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
    uniforms: {
      uZenithColor: { value: new Color(0x2862b0) },
      uHorizonColor: { value: new Color(0xf6cfa0) },
      uGroundColor: { value: new Color(0xd4c1a4) },
      uSunColor: { value: new Color(0xffe7b8) },
      uSunDir: { value: new Vector3(0.55, 0.72, 0.42).normalize() },
      uSkyMap: { value: skyFallbackTex as Texture },
      uSkyMapMix: { value: 0.0 },
      uSkyRotation: { value: 0.0 },
      uSkyTint: { value: new Color(1.06, 0.99, 0.90) },
      uSkyExposure: { value: 1.02 },
      uSkyCityMode: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform sampler2D uSkyMap;
      uniform float uSkyMapMix;
      uniform float uSkyRotation;
      uniform vec3 uSkyTint;
      uniform float uSkyExposure;
      uniform float uSkyCityMode;
      varying vec3 vWorldDir;

      const float PI = 3.14159265359;

      float skyHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float skyNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), u.x),
          mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float skyFbm(vec2 p) {
        float v = 0.52 * skyNoise(p);
        p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.08 + vec2(11.3, -7.9);
        v += 0.28 * skyNoise(p);
        p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.11 + vec2(-6.4, 14.2);
        v += 0.14 * skyNoise(p);
        p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.05 + vec2(5.1, 8.7);
        v += 0.06 * skyNoise(p);
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;
        float yPos = clamp(y, 0.0, 1.0);
        vec3 sunDirN = normalize(uSunDir);
        float sunDot = max(dot(dir, sunDirN), 0.0);

        // Detect bright daytime vs twilight/night sky cleanly in linear RGB (blue linear zenith luma is ~0.08..0.18)
        float zenithLuma = dot(uZenithColor, vec3(0.2126, 0.7152, 0.0722));
        float dayMask = smoothstep(0.018, 0.105, zenithLuma) * uSkyCityMode;

        // 1. Calibrated linear-RGB Mediterranean Rayleigh sky (rich cerulean zenith -> sunlit azure -> warm apricot horizon!)
        vec3 horizonGlow = mix(
          mix(uHorizonColor, uSunColor, 0.20 * uSkyCityMode),
          vec3(0.68, 0.46, 0.27),
          0.52 * dayMask
        );
        vec3 midSky = mix(
          mix(horizonGlow, uZenithColor, 0.70),
          vec3(0.085, 0.245, 0.56),
          0.68 * dayMask
        );
        vec3 zenithRich = mix(
          uZenithColor,
          vec3(0.032, 0.125, 0.42),
          0.74 * dayMask
        );

        vec3 rayleighSky = y >= 0.0
          ? mix(mix(horizonGlow, midSky, pow(yPos, 0.34)), zenithRich, smoothstep(0.08, 0.46, yPos))
          : mix(horizonGlow, uGroundColor, pow(clamp(-y * 2.2, 0.0, 1.0), 0.62));

        // 2. Crisp Mie forward-scattering solar aureole & warm solar horizon bloom
        float mieBroad = pow(sunDot, 5.5) * (0.14 + 0.15 * (1.0 - yPos)) * uSkyCityMode;
        float mieTight = pow(sunDot, 40.0) * 0.26 * uSkyCityMode;
        float sunDisc = pow(sunDot, 460.0) * 1.15 * uSkyCityMode;
        rayleighSky += uSunColor * (mieBroad + mieTight + sunDisc);

        // Tight warm-gold atmospheric belt right along the lower valley rim (keeps upper sky deep azure!)
        float horizonMist = exp(-pow((y - 0.008) / 0.036, 2.0)) * (0.24 + 0.10 * mieBroad);
        rayleighSky = mix(rayleighSky, mix(horizonGlow, uSunColor, 0.22 * uSkyCityMode), horizonMist * uSkyCityMode);

        vec3 sky = rayleighSky;

        // 3. Harmonize optional CC0 photographic skybox cloud highlights & shadows over the rich Rayleigh dome
        if (uSkyMapMix > 0.001 && uSkyCityMode > 0.5) {
          float cs = cos(uSkyRotation);
          float sn = sin(uSkyRotation);
          vec3 rdir = vec3(dir.x * cs - dir.z * sn, dir.y, dir.x * sn + dir.z * cs);
          float u = fract(atan(rdir.z, rdir.x) / (2.0 * PI) + 0.5);
          float v = clamp(asin(clamp(rdir.y, -1.0, 1.0)) / PI + 0.5, 0.002, 0.998);
          vec3 photo = texture2D(uSkyMap, vec2(u, v)).rgb * uSkyTint * uSkyExposure;
          float photoLuma = dot(photo, vec3(0.2126, 0.7152, 0.0722));
          // High-contrast cloud extraction so real photographic cloud formations stand out crisply over cerulean sky
          float photoCloud = smoothstep(0.32, 0.74, photoLuma) * smoothstep(0.022, 0.12, y) * (1.0 - smoothstep(0.70, 0.96, y));
          float photoShade = smoothstep(0.30, 0.78, photoLuma);
          vec3 photoBelly = mix(midSky * 0.62, vec3(0.20, 0.27, 0.40), 0.58);
          vec3 photoCrown = mix(vec3(0.92, 0.84, 0.72), uSunColor * 1.05, 0.32 + 0.36 * pow(sunDot, 2.4));
          vec3 photoCloudLit = mix(photoBelly, photoCrown, clamp(photoShade * 0.82 + 0.18 * pow(sunDot, 2.0), 0.0, 1.0));
          sky = mix(sky, photoCloudLit, photoCloud * 0.54 * uSkyMapMix);
        }

        // 4. Layered backlit volumetric cirrus & sculpted golden-rimmed Mediterranean cumulus clouds (city mode only!)
        if (y > 0.008 && uSkyCityMode > 0.5) {
          float domeScale = 1.0 / (y + 0.135);
          vec2 windDrift = vec2(uSkyRotation * 2.4, uSkyRotation * 0.85);
          vec2 cBase = dir.xz * domeScale * 0.42 + windDrift;

          // Layer A: High-altitude wind-swept sunlit cirrus streaks
          vec2 cirrusUv = vec2(cBase.x * 1.50 + cBase.y * 0.42, cBase.y * 0.58 - cBase.x * 0.22) * 1.25;
          float cWarp = skyNoise(cirrusUv * 0.65) * 1.25;
          float cirrusN = skyFbm(cirrusUv + vec2(cWarp, -cWarp * 0.5));
          float cirrusMask = smoothstep(0.51, 0.75, cirrusN) * smoothstep(0.035, 0.14, y) * (1.0 - smoothstep(0.66, 0.94, y));
          vec3 cirrusBase = mix(uHorizonColor * 0.92, vec3(0.92, 0.87, 0.78), 0.28 + 0.72 * dayMask);
          vec3 cirrusCol = mix(cirrusBase, uSunColor * 1.06, 0.24 + 0.44 * pow(sunDot, 3.0));
          sky = mix(sky, cirrusCol, cirrusMask * (0.24 + 0.30 * dayMask));

          // Layer B: Sculpted sunlit cumulus banks with deep cool azure-slate undersides & warm golden crowns
          vec2 cumUv = cBase * 0.84 + vec2(4.7, -2.3);
          float cumWarp = skyNoise(cumUv * 0.85 + vec2(-2.1, 3.4));
          float cumD = skyFbm(cumUv + vec2(cumWarp * 0.52, -cumWarp * 0.40));
          float cumMask = smoothstep(0.45, 0.68, cumD) * smoothstep(0.025, 0.10, y) * (1.0 - smoothstep(0.42, 0.80, y));

          vec2 sunStep = normalize(sunDirN.xz + vec2(0.001, 0.001)) * 0.22;
          float cumSunD = skyFbm(cumUv + sunStep + vec2(cumWarp * 0.52, -cumWarp * 0.40));
          float litSide = clamp(0.46 + (cumD - cumSunD) * 3.4 + pow(sunDot, 2.6) * 0.34, 0.0, 1.0);
          float silverRim = smoothstep(0.44, 0.58, cumD) * (1.0 - smoothstep(0.60, 0.74, cumD)) * pow(sunDot, 4.0);

          vec3 cumBelly = mix(vec3(0.16, 0.23, 0.36), horizonGlow * 0.52, 0.24) * (0.35 + 0.65 * dayMask);
          vec3 cumCrownBase = mix(horizonGlow * 1.04, vec3(0.96, 0.88, 0.74), 0.25 + 0.75 * dayMask);
          vec3 cumCrown = mix(cumCrownBase, uSunColor * 1.08, 0.28 + 0.28 * (1.0 - yPos));
          vec3 cumCol = mix(cumBelly, cumCrown, litSide) + uSunColor * silverRim * (0.28 + 0.32 * dayMask);
          sky = mix(sky, cumCol, cumMask * (0.52 + 0.38 * dayMask));

          // Subtle low horizon mist kiss keeping mountain silhouettes crisp against the glowing rim
          float lowHorizonKiss = exp(-pow((y - 0.004) / 0.024, 2.0)) * 0.15;
          sky = mix(sky, mix(horizonGlow, uSunColor, 0.16), lowHorizonKiss);
        }

        // Below-horizon fill seamlessly matches valley ground mist
        if (y < 0.0) {
          sky = mix(horizonGlow, uGroundColor, pow(clamp(-y * 2.4, 0.0, 1.0), 0.62));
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

  const gl = renderer.getContext();
  const dbgExt = gl.getExtension("WEBGL_debug_renderer_info");
  const gpuLabel = dbgExt ? String(gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || "") : "";
  const lowTierGpu = /intel|uhd|iris|hd graphics|swiftshader|llvmpipe/i.test(gpuLabel);
  const maxDpr = lowTierGpu ? 1.0 : 1.5;

  const sunLight = new DirectionalLight(0xfff1d6, 3.15);
  sunLight.position.set(110, 145, 85);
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

  const hemiLight = new HemisphereLight(0x9bc4f0, 0x6b7c4a, 0.56);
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
      samples: 0,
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

  const setInfoViewLighting = (view: InfoView): void => {
    if (view === "city") {
      skyMat.uniforms.uZenithColor!.value.setHex(0x2862b0);
      skyMat.uniforms.uHorizonColor!.value.setHex(0xf6cfa0);
      skyMat.uniforms.uGroundColor!.value.setHex(0xd4c1a4);
      skyMat.uniforms.uSkyCityMode!.value = 1.0;
      fog.color.setHex(0xedd9be);
      fog.density = 0.00024;
      sunLight.intensity = 3.15;
      fillLight.intensity = 0.42;
      hemiLight.color.setHex(0x9bc4f0);
      hemiLight.groundColor.setHex(0x6b7c4a);
      hemiLight.intensity = 0.56;
      renderer.toneMappingExposure = 1.02;
    } else {
      // Quiet studio paper-white architectural illumination (Cities: Skylines Info-Views)
      skyMat.uniforms.uZenithColor!.value.setHex(0xb8c8da);
      skyMat.uniforms.uHorizonColor!.value.setHex(0xe5eaef);
      skyMat.uniforms.uGroundColor!.value.setHex(0xd6dce2);
      skyMat.uniforms.uSkyCityMode!.value = 0.0;
      fog.color.setHex(0xe2e7ec);
      fog.density = 0.00022;
      sunLight.intensity = 2.65;
      fillLight.intensity = 0.52;
      hemiLight.color.setHex(0xdce6f2);
      hemiLight.groundColor.setHex(0xb0b8c0);
      hemiLight.intensity = 0.72;
      renderer.toneMappingExposure = 1.0;
    }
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
    const s = graphics.bloom==="off"?0:Math.max(0, Math.min(0.25, Math.max(strength, lensPass.enabled ? lensBloomFloor : 0)));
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
    const next = Math.max(0.6, Math.min(1.8, Number.isFinite(scale) ? scale : 1));
    if (Math.abs(next - shadowCoverage) < 1e-4) return;
    shadowCoverage = next;
    setShadowExtent(lastShadowHalfSize);
  };

  // Analytic 3D-style Filmic Color-Grading LUT control (bypassed in whiteout analysis views!)
  const setAtmosphereLut = (preset: AtmospherePreset, enabled: boolean, strength = 1.0): void => {
    const cfg = atmosphereLut(preset);
    const u = lutPass.uniforms;
    (u.uShadowTint!.value as Color).setRGB(cfg.shadowTint[0], cfg.shadowTint[1], cfg.shadowTint[2]);
    (u.uMidtoneTint!.value as Color).setRGB(cfg.midtoneTint[0], cfg.midtoneTint[1], cfg.midtoneTint[2]);
    (u.uHighlightTint!.value as Color).setRGB(cfg.highlightTint[0], cfg.highlightTint[1], cfg.highlightTint[2]);
    u.uContrast!.value = cfg.contrast;
    u.uSaturation!.value = cfg.saturation;
    u.uTerracottaRichness!.value = cfg.terracottaRichness;
    u.uMicroContrast!.value = cfg.microContrast;
    u.uAirColor!.value.setHex(preset === "cyber_dusk" ? 0x4f597f : preset === "golden_hour" ? 0xc0d6ed : 0xb6d5e0);
    u.uStrength!.value = enabled ? Math.max(0, Math.min(1, strength)) : 0;
    lutActive = enabled && strength > 0.005;
    setBloomStrength(requestedBloom);
  };

  // Local CC0 2K equirectangular photographic cloud skyboxes + PMREM IBL reflection cache
  const skyLoader = new TextureLoader();
  const skyMaxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  let skyPmrem: PMREMGenerator | null = null;
  const skyTexCache = new Map<AtmospherePreset, Texture>();
  const skyEnvTargets = new Map<AtmospherePreset, WebGLRenderTarget>();
  const skyLoading = new Set<AtmospherePreset>();
  let desiredSkyPreset: AtmospherePreset = "golden_hour";
  let skyboxActive = true;
  let disposedFlag = false;

  const applyLoadedSky = (preset: AtmospherePreset, onEnvReady?: (envTex: Texture) => void): void => {
    const tex = skyTexCache.get(preset);
    if (!tex) {
      skyMat.uniforms.uSkyMapMix!.value = 0.0;
      return;
    }
    const cfg = atmosphereLut(preset);
    skyMat.uniforms.uSkyMap!.value = tex;
    (skyMat.uniforms.uSkyTint!.value as Color).setRGB(cfg.skyTint[0], cfg.skyTint[1], cfg.skyTint[2]);
    skyMat.uniforms.uSkyExposure!.value = cfg.skyExposure;
    skyMat.uniforms.uSkyMapMix!.value = skyboxActive ? 1.0 : 0.0;
    const envTarget = skyEnvTargets.get(preset);
    if (envTarget && skyboxActive) {
      scene.environment = envTarget.texture;
      onEnvReady?.(envTarget.texture);
    }
  };

  const setSkyboxPreset = (
    preset: AtmospherePreset,
    active: boolean,
    onEnvReady?: (envTex: Texture) => void,
  ): void => {
    desiredSkyPreset = preset;
    skyboxActive = active;
    if (skyTexCache.has(preset)) {
      applyLoadedSky(preset, onEnvReady);
      return;
    }
    skyMat.uniforms.uSkyMapMix!.value = 0.0;
    if (skyLoading.has(preset)) return;
    const url = resolveSkyboxUrl(preset);
    if (!url) return;
    skyLoading.add(preset);
    skyLoader.load(
      url,
      (tex) => {
        skyLoading.delete(preset);
        if (disposedFlag) {
          tex.dispose();
          return;
        }
        tex.colorSpace = SRGBColorSpace;
        tex.mapping = EquirectangularReflectionMapping;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.anisotropy = skyMaxAniso;
        tex.minFilter = LinearMipmapLinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        skyTexCache.set(preset, tex);
        try {
          if (!skyPmrem) {
            skyPmrem = new PMREMGenerator(renderer);
            skyPmrem.compileEquirectangularShader();
          }
          const envRt = skyPmrem.fromEquirectangular(tex);
          skyEnvTargets.set(preset, envRt);
        } catch {
          // Graceful fallback to procedural PMREM envMap if headless WebGL skips PMREM
        }
        if (desiredSkyPreset === preset) {
          applyLoadedSky(preset, onEnvReady);
        }
      },
      undefined,
      () => {
        skyLoading.delete(preset);
      },
    );
  };

  const setSkyboxActive = (active: boolean): void => {
    skyboxActive = active;
    skyMat.uniforms.uSkyMapMix!.value = active && skyTexCache.has(desiredSkyPreset) ? 1.0 : 0.0;
  };

  const updateSkyDrift = (elapsedSec: number): void => {
    skyMat.uniforms.uSkyRotation!.value = elapsedSec * 0.0042;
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

  const resize = (width: number, height: number): void => {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    const pr=displayRatio(graphics.resolution,Math.min(window.devicePixelRatio||1,maxDpr),
      safeW,safeH,renderer.capabilities.maxTextureSize);
    renderer.setPixelRatio(pr);
    renderer.setSize(safeW, safeH, false);
    pendingComposerW = safeW;
    pendingComposerH = safeH;
    pendingComposerPr = pr;
    composerSizeDirty = true;
    if (bloomPass.enabled || lutActive || lensPass.enabled) {
      applyComposerSizeIfDirty();
    }
  };

  const render = (): void => {
    const lutStrength = Number(lutPass.uniforms.uStrength?.value ?? 0);
    const needsComposer = bloomPass.enabled || lensPass.enabled || (lutActive && lutStrength > 0.005);
    if (needsComposer) {
      applyComposerSizeIfDirty();
      composer.render();
    } else {
      const w=Math.max(1,Math.floor(pendingComposerW*pendingComposerPr));
      const h=Math.max(1,Math.floor(pendingComposerH*pendingComposerPr));
      diagram ??= new WebGLRenderTarget(w,h,{
        ...(renderTarget.texture.format===RGBFormat
          ? { format:RGBFormat,type:UnsignedInt101111Type } : { type:HalfFloatType }),
        samples:Math.min(4,renderer.capabilities.maxSamples),
      });
      diagram.setSize(w,h);
      renderer.setRenderTarget(diagram);
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      resolveDiagram.render(renderer,diagram,diagram,0,false);
    }
  };

  const dispose = (): void => {
    disposedFlag = true;
    scene.remove(skyDome);
    skyGeo.dispose();
    skyMat.dispose();
    skyFallbackTex.dispose();
    for (const t of skyTexCache.values()) t.dispose();
    skyTexCache.clear();
    for (const rt of skyEnvTargets.values()) rt.dispose();
    skyEnvTargets.clear();
    skyPmrem?.dispose();
    renderTarget.dispose();
    lutPass.dispose();
    lutOutputPass?.dispose();
    lensPass.dispose();
    outputPass.dispose();
    diagram?.dispose();
    resolveDiagram.dispose();
    composer.dispose();
  };

  setInfoViewLighting("city");

  return {
    setGraphics(settings){
      graphics=settings;
      const u=lutPass.uniforms;
      u.uReflectionSteps!.value=({off:0,low:6,high:12,ultra:24})[graphics.reflections];
      u.uContactPairs!.value=({off:0,low:2,high:4,ultra:8})[graphics.contact];
      u.uHaze!.value=({off:0,light:.46,natural:1})[graphics.haze];
      const shadow=sunLight.shadow;
      const size=Math.min(renderer.capabilities.maxTextureSize,
        graphics.shadows==="auto" || graphics.shadows==="off"?shadowRes:Number(graphics.shadows));
      if(shadow.mapSize.width!==size || graphics.shadows==="off"){
        shadow.map?.dispose();
        shadow.map=null;
        shadow.mapSize.set(size,size);
      }
      sunLight.castShadow=graphics.shadows!=="off";
      renderer.shadowMap.enabled=sunLight.castShadow;
      renderer.shadowMap.needsUpdate=sunLight.castShadow;
      setBloomStrength(requestedBloom);
    },
    skyDome,
    sunLight,
    fillLight,
    hemiLight,
    composer,
    bloomPass,
    setInfoViewLighting,
    setShadowExtent,
    setBloomStrength,
    setCinematicLens,
    isCinematicLensEnabled: () => lensPass.enabled,
    setShadowCoverage,
    setAtmosphereLut,
    isLutEnabled: () => lutActive,
    setSkyboxPreset,
    setSkyboxActive,
    updateSkyDrift,
    getLoadedSkyboxes: () => Array.from(skyTexCache.keys()),
    skyUniforms: skyMat.uniforms as unknown as LightingAndPost["skyUniforms"],
    ensureComposerSize: applyComposerSizeIfDirty,
    resize,
    render,
    dispose,
  };
}
