import {
  ACESFilmicToneMapping,
  BackSide,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  HalfFloatType,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  PMREMGenerator,
  RepeatWrapping,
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
import { GOOD_COLOR } from "../icons";
import { COMMODITY_COLORS } from "./brand";
import type { InfoView } from "./types";

export interface ObservatoryMaterials {
  // Natural valley, ground, strata & water
  valleyTerrainMat: MeshStandardMaterial;
  meadowTerrainMat: MeshStandardMaterial;
  hexGroundMat: MeshStandardMaterial;
  townEarthMat: MeshStandardMaterial;
  riverBankMat: MeshStandardMaterial;
  quayWallMat: MeshStandardMaterial;
  riverWaterMat: MeshStandardMaterial;

  // 11-role architectural & extractor materials
  assetBodyMat: MeshStandardMaterial;
  assetRoofMat: MeshStandardMaterial;
  assetBodyFlatMat: MeshStandardMaterial;
  assetRoofFlatMat: MeshStandardMaterial;
  plasterWallMat: MeshStandardMaterial;
  roofTintMat: MeshStandardMaterial;
  timberMat: MeshStandardMaterial;
  brickStoneMat: MeshStandardMaterial;
  cropWheatMat: MeshStandardMaterial;
  cropFlaxMat: MeshStandardMaterial;
  clayPitMat: MeshStandardMaterial;
  foliageMat: MeshStandardMaterial;
  rockMat: MeshStandardMaterial;
  agentMeepleMat: MeshStandardMaterial;
  agentGlowMat: MeshStandardMaterial;

  // Flat ground-level unified road & civic plaza materials (Caesar IV sandstone cohesion)
  roadHighwayMat: MeshStandardMaterial;
  roadImperialMat: MeshStandardMaterial;
  roadLocalMat: MeshStandardMaterial;
  roadJunctionMat: MeshStandardMaterial;
  roadCurbMat: MeshStandardMaterial;
  roadPlinthMat: MeshStandardMaterial;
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
  dispose: () => void;
}

export interface LightingAndPost {
  skyDome: Mesh;
  sunLight: DirectionalLight;
  fillLight: DirectionalLight;
  hemiLight: HemisphereLight;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  setInfoViewLighting: (view: InfoView) => void;
  setShadowExtent: (halfSize: number) => void;
  setBloomStrength: (strength: number) => void;
  resize: (width: number, height: number) => void;
  render: () => void;
  dispose: () => void;
}

/** Refined muted Caesar III architectural roof palette (no neon hues). */
export const MUTED_ROOF_PALETTE: readonly number[] = [
  0xb8523b, // Terracotta
  0x4c6b8a, // Slate Blue
  0x648056, // Mediterranean Sage
  0xc28e3c, // Warm Ochre
  0xa85f66, // Dusty Rose
  0x7a5c78, // Muted Plum
  0x487a7a, // Teal Slate
  0x9e5434, // Burnt Sienna
  0x6d7452, // Olive Moss
  0x5a6178, // Storm Slate
  0xb57548, // Sandstone Clay
  0x874945, // Deep Brick
];

/** Smooth Cities: Skylines Land-Value / Policy Density color ramp: matte grey -> cobalt -> emerald. */
export function policyHeatColor(t: number, target = new Color()): Color {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.05) {
    return target.setHex(0xd8dde2);
  }
  if (c < 0.5) {
    const k = (c - 0.05) / 0.45;
    return target.setHex(0xc8d4e3).lerp(new Color(0x3b7dd8), k);
  }
  const k = (c - 0.5) / 0.5;
  return target.setHex(0x3b7dd8).lerp(new Color(0x16a34a), k);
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
      nImg.data[idx + 3] = 255;

      // Recessed mortar/crevices stay rougher; raised faces slightly smoother
      const rVal = Math.round((maxRough - (maxRough - minRough) * Math.max(0, Math.min(1, height[y * size + x]!))) * 255);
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
  normal.anisotropy = anisotropy;
  normal.minFilter = LinearMipmapLinearFilter;
  normal.needsUpdate = true;

  const roughness = new CanvasTexture(rCanvas);
  roughness.colorSpace = NoColorSpace;
  roughness.wrapS = RepeatWrapping;
  roughness.wrapT = RepeatWrapping;
  roughness.repeat.set(repeat[0], repeat[1]);
  roughness.anisotropy = anisotropy;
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
      // Multi-frequency dappled organic meadow patches + dry grass flecks
      const macro =
        Math.sin(u * 2 + v * 1) * 0.24 +
        Math.cos(u * 3 - v * 2) * 0.19 +
        Math.sin(u * 5 + v * 4) * 0.12 +
        Math.cos(u * 9 - v * 7) * 0.08;
      const hash = (((x * 37 + y * 91) ^ (x * y * 13)) & 63) / 63;
      const drySpeck = hash > 0.88 ? 0.12 : 0.0;
      const h = Math.max(0, Math.min(1, 0.52 + macro * 0.36 + (hash - 0.5) * 0.16));
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(92 + h * 40 + drySpeck * 45);
      aImg.data[idx + 1] = Math.round(122 + h * 40 + drySpeck * 24);
      aImg.data[idx + 2] = Math.round(60 + h * 26 + drySpeck * 10);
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

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.5, 0.88, 0.98, [18, 18], anisotropy);
  roughness.dispose();
  return { albedo, normal };
}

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

  const cols = 6;
  const rows = 8;
  const tileW = size / cols;
  const tileH = size / rows;

  for (let y = 0; y < size; y++) {
    const rowIdx = Math.floor(y / tileH);
    const ly = (y % tileH) / tileH; // 0 = top under overlap, 1 = bottom lip
    const xStagger = (rowIdx % 2) * (tileW * 0.5);
    for (let x = 0; x < size; x++) {
      const sx = (x + xStagger) % size;
      const colIdx = Math.floor(sx / tileW);
      const lx = (sx % tileW) / tileW; // 0..1 across barrel tile
      // Barrel-tile rib arch + overlapping horizontal shingle course shadow lip
      const barrel = Math.sin(lx * Math.PI);
      const courseDrop = ly > 0.87 ? (1.0 - ly) / 0.13 : Math.min(1.0, ly / 0.12 + 0.35);
      const tileSeed = (((rowIdx * 41 + colIdx * 73) * 19) & 31) / 31;
      const h = Math.max(0, Math.min(1, (0.35 + 0.55 * barrel) * (0.45 + 0.55 * courseDrop) + (tileSeed - 0.5) * 0.06));
      height[y * size + x] = h;

      // Neutral high-value shade (0.83..1.00) so InstancedMesh roof tints stay vibrant & crisp
      const shade = Math.round((0.83 + 0.17 * h) * 255);
      const idx = (y * size + x) * 4;
      aImg.data[idx] = shade;
      aImg.data[idx + 1] = Math.round(shade * 0.992);
      aImg.data[idx + 2] = Math.round(shade * 0.98);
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

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.2, 0.76, 0.92, [1, 1], anisotropy);
  return { albedo, normal, roughness };
}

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
      const seam = edge < 2 ? 0.55 : edge < 5 ? 0.85 : 1.0;
      const grain = ((((x * 29 + y * 67) ^ (row * 17 + col * 53)) & 31) - 15) * 0.008;
      const h = Math.max(0, Math.min(1, 0.74 * seam + 0.18 + grain));
      height[y * size + x] = h;

      // Keep albedo light neutral (0.90..1.00) so vertexColors PALETTE hues remain pure & sunlit
      const shade = Math.round((0.90 + 0.10 * h) * 255);
      const idx = (y * size + x) * 4;
      aImg.data[idx] = shade;
      aImg.data[idx + 1] = shade;
      aImg.data[idx + 2] = Math.round(shade * 0.99);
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

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.35, 0.78, 0.94, [1, 1], anisotropy);
  return { albedo, normal, roughness };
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
        // Seamless isotropic Caesar IV warm dressed sandstone flagstones + cobbles for world-space XZ tiling
        // Running-bond multi-scale stone pavers with crisp weathered joints — 100% seamless across local & junction!
        const rowH = 64;
        const row = Math.floor(y / rowH);
        const ly = y % rowH;
        const blockW = row % 2 === 0 ? 96 : 64;
        const xOff = ((row * 37) % size + size) % size;
        const sx = (x + xOff) % size;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const edge = Math.min(lx, blockW - 1 - lx, ly, rowH - 1 - ly);
        const chamfer = edge < 2 ? 0.56 : edge < 5 ? 0.84 : 1.0;
        const cellHash = (((row * 53 + col * 97) ^ (row * 17)) & 15) - 7;
        const fineGrain = (((x * 19 + y * 41) ^ (x * y * 7)) & 15) - 7;
        const microPit = (((Math.floor(x / 3) * 31 + Math.floor(y / 3) * 67) & 31) === 0 ? -0.14 : 0);
        const h = Math.max(
          0,
          Math.min(1, 0.78 * chamfer + 0.14 + cellHash * 0.005 + fineGrain * 0.003 + microPit),
        );
        height[y * size + x] = h;
        const warmShift = cellHash * 1.45 + fineGrain * 0.65;
        const shade = 0.84 + 0.16 * chamfer;
        aImg.data[idx] = Math.round(Math.max(120, Math.min(242, (214 + warmShift) * shade)));
        aImg.data[idx + 1] = Math.round(Math.max(110, Math.min(234, (200 + warmShift * 0.96) * shade)));
        aImg.data[idx + 2] = Math.round(Math.max(95, Math.min(215, (173 + warmShift * 0.82) * shade)));
      } else {
        // courtyard: Warm sunlit dressed limestone & sandstone plaza tiles (#dfd2b8) for city block courtyards & plinths
        const slab = 64;
        const row = Math.floor(y / slab);
        const xOff = (row % 2) * (slab / 2);
        const sx = (x + xOff) % size;
        const col = Math.floor(sx / slab);
        const lx = sx % slab;
        const ly = y % slab;
        const edge = Math.min(lx, slab - 1 - lx, ly, slab - 1 - ly);
        const insetBand = edge >= 7 && edge < 9 ? 0.93 : 1.0;
        const groove = edge < 2 ? 0.66 : edge < 4 ? 0.87 : insetBand;
        const hash = (((row * 53 + col * 97) & 15) - 7) * 1.4;
        const speck = (((x * 23 + y * 43) & 7) - 3) * 0.9;
        height[y * size + x] = Math.max(0, Math.min(1, 0.78 * groove + 0.14 + hash * 0.004));
        aImg.data[idx] = Math.round((223 + hash + speck) * (0.86 + 0.14 * groove));
        aImg.data[idx + 1] = Math.round((210 + hash + speck) * (0.86 + 0.14 * groove));
        aImg.data[idx + 2] = Math.round((184 + hash * 0.8 + speck) * (0.86 + 0.14 * groove));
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
    kind === "courtyard" ? 1.55 : 1.72,
    0.82,
    0.96,
    repeat,
    anisotropy,
  );
  return { albedo, normal, roughness };
}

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
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const stripeA = Math.sin(((x + y) / size) * Math.PI * 8) * 0.5 + 0.5;
      const stripeB = Math.sin(((x - y) / size) * Math.PI * 8) * 0.5 + 0.5;
      const lawn = 0.65 * stripeA + 0.35 * stripeB;
      const blade = (((x * 43 + y * 89) ^ (x * y * 13)) & 31) / 31;
      height[y * size + x] = 0.48 + blade * 0.34 + lawn * 0.14;
      aImg.data[idx] = Math.round(74 + lawn * 18 + (blade - 0.5) * 18);
      aImg.data[idx + 1] = Math.round(132 + lawn * 24 + (blade - 0.5) * 20);
      aImg.data[idx + 2] = Math.round(62 + lawn * 12 + (blade - 0.5) * 12);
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

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.35, 0.86, 0.96, [1, 1], anisotropy);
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

  const courseH = 64;
  const blockW = 128;
  for (let y = 0; y < size; y++) {
    // v=1 top of wall, v=0 waterline base (with subtle moss darkening in bottom quarter)
    const vNorm = 1.0 - y / size;
    const mossFactor = vNorm < 0.28 ? (0.28 - vNorm) / 0.28 : 0.0;
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const xOff = (row % 2) * (blockW / 2);

    for (let x = 0; x < size; x++) {
      const sx = (x + xOff) % size;
      const col = Math.floor(sx / blockW);
      const lx = sx % blockW;
      const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly);
      const mortar = edge < 3 ? 0.45 : edge < 6 ? 0.82 : 1.0;
      const hash = (((row * 43 + col * 89) & 15) - 7) * 1.8;
      const grain = ((((x * 23 + y * 59) ^ (row * 17)) & 31) - 15) * 0.4;
      const h = Math.max(0, Math.min(1, 0.78 * mortar + 0.14 + grain * 0.008));
      height[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const baseR = (211 + hash + grain) * (0.76 + 0.24 * mortar);
      const baseG = (198 + hash + grain) * (0.76 + 0.24 * mortar);
      const baseB = (174 + hash * 0.8 + grain) * (0.76 + 0.24 * mortar);
      // Subtle mossy waterline dampness at base of quay wall
      aImg.data[idx] = Math.round(baseR * (1 - mossFactor * 0.34));
      aImg.data[idx + 1] = Math.round(baseG * (1 - mossFactor * 0.20));
      aImg.data[idx + 2] = Math.round(baseB * (1 - mossFactor * 0.38));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = ClampToEdgeWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 1.8, 0.74, 0.94, [1, 1], anisotropy);
  normal.wrapT = ClampToEdgeWrapping;
  roughness.wrapT = ClampToEdgeWrapping;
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
      const tuft =
        Math.sin(u * 13 + v * 9) * 0.08 +
        Math.cos(u * 19 - v * 15) * 0.06;
      const grain = ((((x * 31 + y * 83) ^ (x * y * 11)) & 63) / 63 - 0.5) * 0.22;
      const speckSeed = ((x * 53 + y * 97) ^ (x * 13 - y * 29)) & 255;
      const isWarmSpeck = speckSeed === 7 || speckSeed === 113;
      const isEarthSpeck = speckSeed === 41 || speckSeed === 197;
      const h = Math.max(0, Math.min(1, 0.52 + macro * 0.32 + tuft + grain));
      height[y * size + x] = h;

      // Rich painterly tonal variation (0.76..1.03) with sunlit warm sage & cool olive-clover micro-tufts + subtle wildflower/earth flecks
      const warmGlade = Math.max(0, Math.min(1, 0.5 + macro * 1.15));
      const baseMul = 0.78 + 0.22 * h;
      let r = baseMul * (232 + warmGlade * 22);
      let g = baseMul * (236 + warmGlade * 12);
      let b = baseMul * (206 + (1 - warmGlade) * 14);
      if (isWarmSpeck) {
        r = Math.min(252, r + 24);
        g = Math.min(248, g + 18);
        b = Math.max(150, b - 18);
      } else if (isEarthSpeck) {
        r = Math.max(150, r - 14);
        g = Math.max(145, g - 22);
        b = Math.max(120, b - 28);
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

function makeFoliageClusterTextures(anisotropy: number): {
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

  // Rich olive/cypress shaded canopy base (#2e5028)
  aCtx.fillStyle = "#315329";
  aCtx.fillRect(0, 0, size, size);

  // Seamless toroidal painterly leaf-cluster brushstrokes (olive, cypress, mid-emerald, sunlit sage tips)
  const palette = ["#2a4a24", "#3d6431", "#4d783a", "#5d8c44", "#76a250", "#8fb861"];
  for (let i = 0; i < 680; i++) {
    const cx = ((i * 197 + ((i * i) % 83) * 11) % size);
    const cy = ((i * 271 + ((i * 37) % 97) * 7) % size);
    const rx = 10 + (i % 14);
    const ry = 6 + ((i * 3) % 8);
    const rot = ((i * 53) % 314) / 100;
    const toneIdx = i < 190 ? 0 : i < 360 ? 1 : i < 490 ? 2 : i < 585 ? 3 : i < 645 ? 4 : 5;
    const col = palette[toneIdx]!;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (cx + ox < -32 || cx + ox > size + 32 || cy + oy < -32 || cy + oy > size + 32) continue;
        aCtx.save();
        aCtx.translate(cx + ox, cy + oy);
        aCtx.rotate(rot);
        aCtx.fillStyle = col;
        aCtx.beginPath();
        aCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.restore();
      }
    }
  }

  const aImg = aCtx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const lum = (aImg.data[idx]! * 0.3 + aImg.data[idx + 1]! * 0.58 + aImg.data[idx + 2]! * 0.12) / 255;
    const micro = ((((i * 37) ^ (i >> 3)) & 31) / 31 - 0.5) * 0.18;
    height[i] = Math.max(0, Math.min(1, lum * 0.92 + 0.08 + micro));
  }

  const albedo = new CanvasTexture(aCanvas);
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;
  albedo.wrapT = RepeatWrapping;
  albedo.anisotropy = anisotropy;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.needsUpdate = true;

  const { normal, roughness } = deriveNormalAndRoughness(height, size, 2.25, 0.72, 0.94, [1, 1], anisotropy);
  return { albedo, normal, roughness };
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
  tex.needsUpdate = true;
  return tex;
}

function makeNormalFromPaint(
  heightFn: (x: number, y: number, size: number) => number,
  strength: number,
  repeat: [number, number],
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
  tex.needsUpdate = true;
  return tex;
}

function makeWaterRippleNormalTexture(): CanvasTexture {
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

export function createObservatoryMaterials(
  renderer: WebGLRenderer,
  onAtlasesLoaded?: () => void,
): ObservatoryMaterials {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const envMap = buildDaylightPmremEnv(renderer);

  const flatNormalTex = makeSolidTexture([128, 128, 255, 255], false);
  const whiteLinearTex = makeSolidTexture([255, 255, 255, 255], false);
  const paperWhiteTex = makePaperWhiteTexture();
  const waterRippleNormal = makeWaterRippleNormalTexture();
  const meadow = makeMeadowTextures(maxAniso);
  const roofShingle = makeMediterraneanRoofTextures(maxAniso);
  const archMicro = makeArchitecturalMicroTextures(maxAniso);
  const roadSeamlessPbr = makeCaesarRoadTextures("junction", maxAniso);
  const courtyardPbr = makeCaesarRoadTextures("courtyard", maxAniso);
  const parkGrassPbr = makeParkGrassTextures(maxAniso);
  const riverBankPbr = makeRiverBankTextures(maxAniso);
  const quayWallPbr = makeQuayWallTextures(maxAniso);
  const strataMicro = makeStrataMicroTextures(maxAniso);
  const foliagePbr = makeFoliageClusterTextures(maxAniso);
  const rockStrataPbr = makeRockStrataTextures(maxAniso);

  // Tactile procedural textures for 11 building roles, roofs, timber, crops, and 3 road tiers
  const plasterTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#efe4ce";
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = "rgba(165, 144, 114, 0.24)";
    ctx.lineWidth = 2;
    const rowH = 32;
    for (let y = 0; y < s; y += rowH) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y);
      ctx.stroke();
      const off = ((y / rowH) % 2) * 32;
      for (let x = off; x < s; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + rowH);
        ctx.stroke();
      }
    }
  }, [2, 2]);

  const roofTileTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#ece7e0";
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
      ctx.fillRect(0, y, s, 8);
      ctx.fillStyle = "rgba(0,0,0,0.14)";
      ctx.fillRect(0, y + 14, s, 2);
    }
    ctx.strokeStyle = "rgba(0,0,0,0.09)";
    ctx.lineWidth = 1.5;
    for (let x = 0; x < s; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, s);
      ctx.stroke();
    }
  }, [3, 3]);
  const roofTileNormal = makeNormalFromPaint(
    (x, y) => 0.5 + 0.35 * Math.sin((y / 16) * Math.PI * 2) + 0.18 * Math.cos((x / 16) * Math.PI * 2),
    1.5,
    [3, 3],
  );

  const timberTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#91623a";
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? "#855732" : "#996a41";
      ctx.fillRect(0, y, s, 30);
      ctx.fillStyle = "#5c391e";
      ctx.fillRect(0, y + 30, s, 2);
    }
  }, [2, 2]);

  const brickStoneTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#b56947";
    ctx.fillRect(0, 0, s, s);
    const bh = 24;
    const bw = 48;
    for (let row = 0; row < s / bh; row++) {
      const y = row * bh;
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col <= s / bw; col++) {
        const x = col * bw + off;
        const shade = ((row * 19 + col * 37) & 7) - 3;
        ctx.fillStyle = `rgb(${180 + shade * 4}, ${105 + shade * 3}, ${72 + shade * 2})`;
        ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      }
    }
  }, [2, 2]);

  const wheatTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#cfa142";
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) {
      ctx.fillStyle = "#dfba5c";
      ctx.fillRect(x, 0, 9, s);
      ctx.fillStyle = "#9b742a";
      ctx.fillRect(x + 11, 0, 5, s);
    }
  }, [3, 3]);
  const cropFurrowNormal = makeNormalFromPaint(
    (x) => 0.5 + 0.45 * Math.sin((x / 16) * Math.PI * 2),
    1.8,
    [3, 3],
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
  }, [3, 3]);

  const clayPitTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#b5693d";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = i % 2 === 0 ? "rgba(92, 46, 22, 0.35)" : "rgba(219, 152, 102, 0.3)";
      ctx.lineWidth = 4;
      ctx.strokeRect(i * 10 + 4, i * 10 + 4, s - i * 20 - 8, s - i * 20 - 8);
    }
  }, [1, 1]);

  const roadDirtTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#b59467";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 450; i++) {
      const x = (i * 71) % s;
      const y = (i * 113) % s;
      ctx.fillStyle = i % 3 === 0 ? "#a38255" : "#c4a476";
      ctx.fillRect(x, y, 3, 3);
    }
  }, [1, 1]);

  const roadCobbleTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#9c8d77";
    ctx.fillRect(0, 0, s, s);
    const cell = 32;
    for (let row = 0; row < s / cell; row++) {
      const off = (row % 2) * (cell / 2);
      for (let col = -1; col <= s / cell; col++) {
        const shade = ((row * 13 + col * 29) & 7) * 3;
        ctx.fillStyle = `rgb(${188 + shade}, ${172 + shade}, ${148 + shade})`;
        ctx.fillRect(col * cell + off + 2, row * cell + 2, cell - 4, cell - 4);
      }
    }
  }, [2, 2]);

  const roadPavedTex = makeTiledTexture((ctx, s) => {
    ctx.fillStyle = "#d9cfb9";
    ctx.fillRect(0, 0, s, s);
    // Caesar III-inspired mosaic border strips along both curbs
    ctx.fillStyle = "#a35b43";
    ctx.fillRect(0, 8, s, 10);
    ctx.fillRect(0, s - 18, s, 10);
    ctx.fillStyle = "#486a91";
    ctx.fillRect(0, 20, s, 6);
    ctx.fillRect(0, s - 26, s, 6);
    ctx.strokeStyle = "rgba(120, 106, 86, 0.35)";
    ctx.lineWidth = 2;
    for (let x = 0; x < s; x += 64) {
      ctx.strokeRect(x + 1, 30, 62, s - 60);
    }
  }, [2, 2]);

  // Zero-recompile shared shader uniforms (uTime for water, uWhiteout for InfoViews, uTradeFlatten & uDisableShadows for Split Compare)
  const timeUniform = { value: 0.0 };
  const whiteoutUniform = { value: 0.0 };
  const tradeFlattenUniform = { value: 0.0 };
  const disableShadowsUniform = { value: 0.0 };

  // In-shader shadow suppression so Trade & Split Compare skip shadow sampling with zero sunLight.castShadow churn
  const injectDisableShadows = (
    shader: { uniforms: Record<string, { value: unknown }> },
    fragmentShader: string,
  ): string => {
    shader.uniforms.uDisableShadows = disableShadowsUniform;
    return (
      "uniform float uDisableShadows;\n" +
      fragmentShader.replace(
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

  const applyShadowSuppressShader = (mat: MeshStandardMaterial): void => {
    mat.customProgramCacheKey = () => "eridu_shadow_suppress_v1";
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = injectDisableShadows(shader, shader.fragmentShader);
    };
  };

  const flatAlabasterCol = new Color(0xd6d0c4);
  const landmarkAlabasterCol = new Color(0xd6d1c9);

  const applyWhiteoutShader = (
    mat: MeshStandardMaterial,
    flattenable: boolean,
    infoRoughness = 0.94,
  ): void => {
    const key = flattenable ? `eridu_whiteout_flat_v4_${infoRoughness}` : `eridu_whiteout_v5_${infoRoughness}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uTradeFlatten = tradeFlattenUniform;
      shader.uniforms.uInfoRough = { value: infoRoughness };
      shader.uniforms.uFlatAlabasterCol = { value: flatAlabasterCol };
      shader.uniforms.uLandmarkAlabasterCol = { value: landmarkAlabasterCol };

      let vShader = `uniform float uWhiteout;\nuniform float uTradeFlatten;\n` + shader.vertexShader;
      if (flattenable) {
        vShader = vShader.replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          transformed.y *= mix(1.0, 0.08, uTradeFlatten);
          `,
        );
      }
      shader.vertexShader = vShader.replace(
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
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= instanceColor.rgb;
        #endif
        #ifdef USE_BATCHING_COLOR
          vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
        #endif
        `,
      );

      const postColorMix = flattenable
        ? `
          #include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, uFlatAlabasterCol, uWhiteout);
        `
        : `
          #include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, uLandmarkAlabasterCol, uWhiteout * 0.82);
        `;

      const fShader =
        `uniform float uWhiteout;\nuniform float uInfoRough;\nuniform vec3 uFlatAlabasterCol;\nuniform vec3 uLandmarkAlabasterCol;\n` +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
            #ifdef USE_MAP
              vec4 sampledDiffuseColor = texture2D( map, vMapUv );
              sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.955), uWhiteout);
              diffuseColor *= sampledDiffuseColor;
            #endif
            `,
          )
          .replace("#include <color_fragment>", postColorMix)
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

  const applyStandardWhiteoutShader = (
    mat: MeshStandardMaterial,
    infoHex: number,
    infoRoughness = 0.94,
  ): void => {
    const key = `eridu_std_whiteout_v2_${infoHex.toString(16)}_${infoRoughness}`;
    const infoCol = new Color(infoHex);
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uInfoCol = { value: infoCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
      const fShader =
        `uniform float uWhiteout;\nuniform vec3 uInfoCol;\nuniform float uInfoRough;\n` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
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

  const assetBodyMat = new MeshStandardMaterial({
    map: archMicro.albedo,
    normalMap: archMicro.normal,
    normalScale: new Vector2(0.48, 0.48),
    roughnessMap: archMicro.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.38,
  });
  applyWhiteoutShader(assetBodyMat, false, 0.94);

  const assetRoofMat = new MeshStandardMaterial({
    map: roofShingle.albedo,
    normalMap: roofShingle.normal,
    normalScale: new Vector2(0.85, 0.85),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.42,
  });
  applyWhiteoutShader(assetRoofMat, false, 0.94);

  const assetBodyFlatMat = new MeshStandardMaterial({
    map: archMicro.albedo,
    normalMap: archMicro.normal,
    normalScale: new Vector2(0.48, 0.48),
    roughnessMap: archMicro.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.38,
  });
  applyWhiteoutShader(assetBodyFlatMat, true, 0.94);

  const assetRoofFlatMat = new MeshStandardMaterial({
    map: roofShingle.albedo,
    normalMap: roofShingle.normal,
    normalScale: new Vector2(0.85, 0.85),
    roughnessMap: roofShingle.roughness,
    color: new Color(0xffffff),
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.42,
  });
  applyWhiteoutShader(assetRoofFlatMat, true, 0.94);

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
  meadowTerrainMat.userData.uCityRadius = cityRadiusUniform;
  meadowTerrainMat.userData.uEraWarmth = eraWarmthUniform;
  meadowTerrainMat.userData.uEraNight = eraNightUniform;
  meadowTerrainMat.userData.uEraCopper = eraCopperUniform;
  meadowTerrainMat.userData.uEraOvercast = eraOvercastUniform;
  meadowTerrainMat.customProgramCacheKey = () => "eridu_valley_terrain_v8";
  meadowTerrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uInfoTerCol = { value: terrainInfoCol };
    shader.uniforms.uHorizonHazeCol = horizonHazeUniform;
    shader.uniforms.uCityRadius = cityRadiusUniform;
    shader.uniforms.uEraWarmth = eraWarmthUniform;
    shader.uniforms.uEraNight = eraNightUniform;
    shader.uniforms.uEraCopper = eraCopperUniform;
    shader.uniforms.uEraOvercast = eraOvercastUniform;
    shader.vertexShader =
      "uniform float uWhiteout;\nvarying vec3 vTerrainWorldPos;\nvarying float vCamDist;\n" +
      shader.vertexShader
        .replace(
          "#include <uv_vertex>",
          `
          #include <uv_vertex>
          vec3 wTerPos = (modelMatrix * vec4(position, 1.0)).xyz;
          vTerrainWorldPos = wTerPos;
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
uniform float uEraWarmth;
uniform float uEraNight;
uniform float uEraCopper;
uniform float uEraOvercast;
varying vec3 vTerrainWorldPos;
varying float vCamDist;
float eriduHash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float eriduVNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = eriduHash21(i);
  float b = eriduHash21(i + vec2(1.0, 0.0));
  float c = eriduHash21(i + vec2(0.0, 1.0));
  float d = eriduHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float eriduFbm3(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += amp * eriduVNoise(p);
    p = rot * p * 2.07 + vec2(17.3, -11.9);
    amp *= 0.48;
  }
  return v;
}
` +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
          #ifdef USE_MAP
            vec2 wp = vTerrainWorldPos.xz;
            // Fade high-frequency grass/slope texture detail smoothly at macro distance (95..220u) -> ZERO diagonal stripes or moire in Region view!
            float macroFade = smoothstep(95.0, 220.0, vCamDist);
            vec2 warp = vec2(
              eriduFbm3(wp * 0.0085 + vec2(3.7, -5.1)),
              eriduFbm3(wp * 0.0085 + vec2(-9.2, 6.4))
            ) - 0.5;
            vec2 uvA = (mat2(0.8910, 0.4540, -0.4540, 0.8910) * (wp + warp * 36.0)) * 0.029;
            vec2 uvB = (mat2(-0.4848, 0.8746, -0.8746, -0.4848) * (wp - warp * 28.0)) * 0.0135;
            float tBlendMap = smoothstep(0.22, 0.78, eriduFbm3(wp * 0.0072 + vec2(11.4, -7.8)));
            vec4 terrSampleA = texture2D( map, uvA );
            vec4 terrSampleB = texture2D( map, uvB );
            vec4 terrMapMixed = mix(terrSampleA, terrSampleB, tBlendMap);
            // Smoothly dissolve texture micro-contrast into velvety uniform luminance at Region/macro distance!
            terrMapMixed.rgb = mix(terrMapMixed.rgb, vec3(0.95), macroFade * 0.86);
            terrMapMixed.rgb = mix(terrMapMixed.rgb, vec3(0.96), uWhiteout);
            diffuseColor *= terrMapMixed;
          #endif
          `,
        )
        .replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          vec2 tp = vTerrainWorldPos.xz;
          float macroColorFade = smoothstep(95.0, 220.0, vCamDist);
          // Smooth organic valley meadow gradient (high-frequency mottle fades cleanly at macro altitude -> zero striping!)
          float fbmBroad = eriduFbm3(tp * 0.0042 + vec2(1.7, 4.3));
          float fbmMed = eriduFbm3(tp * 0.0145 + vec2(-6.1, 2.9));
          float fbmFine = eriduVNoise(tp * 0.052 + vec2(fbmMed * 2.5, -fbmBroad * 2.5));
          float glade = clamp(0.56 * fbmBroad + (0.30 * fbmMed + 0.14 * fbmFine) * (1.0 - macroColorFade * 0.65), 0.0, 1.0);
          float meadowZone = 1.0 - smoothstep(4.5, 24.0, max(0.0, vTerrainWorldPos.y));
          vec3 cloverShift = vec3(0.85, 0.93, 0.78);
          vec3 sunlitShift = vec3(1.12, 1.05, 0.84);
          vec3 painterlyTint = mix(cloverShift, sunlitShift, smoothstep(0.22, 0.78, glade));

          // Soft warm sunlit harvest meadows in outer valley ring
          float outskirtDist = smoothstep(88.0, 165.0, length(tp));
          float flatOutskirt = (1.0 - smoothstep(1.2, 3.5, abs(vTerrainWorldPos.y))) * outskirtDist;
          float soilMask = smoothstep(0.52, 0.76, eriduFbm3(tp * 0.0085 + vec2(19.2, -13.7))) * flatOutskirt;
          vec3 warmMeadowLoam = vec3(1.07, 0.96, 0.75);
          painterlyTint = mix(painterlyTint, warmMeadowLoam, soilMask * 0.34);

          // Textured warm Mediterranean limestone rock strata + subtle sunlit snow-dusted high peaks (NO cold grey cones!)
          float screeHeight = smoothstep(10.0, 52.0, max(0.0, vTerrainWorldPos.y));
          float rockMacro = eriduFbm3(tp * 0.0095 + vec2(vTerrainWorldPos.y * 0.014, -vTerrainWorldPos.y * 0.011));
          float rockDetail = eriduFbm3(tp * 0.032 - vec2(rockMacro * 3.1, rockMacro * 2.4));
          float strataWarp = eriduFbm3(tp * 0.014 + vec2(5.2, -3.8)) * 14.0;
          float strataVeins = smoothstep(0.25, 0.75, eriduVNoise(vec2(tp.x * 0.018 + rockMacro * 2.0, (vTerrainWorldPos.y + strataWarp) * 0.075)));
          float cragMask = smoothstep(0.22, 0.78, 0.45 * rockMacro + 0.30 * rockDetail + 0.25 * strataVeins);
          vec3 rockUmber = vec3(0.80, 0.75, 0.68);      // Warm sunlit Mediterranean dolomite-slate
          vec3 rockLimestone = vec3(1.15, 1.06, 0.90);  // Warm golden-ochre travertine cliffs
          vec3 snowDust = vec3(1.22, 1.20, 1.16);       // Sunlit alpine snow-dusted summits
          vec3 organicRock = mix(rockUmber, rockLimestone, cragMask);
          float snowMask = smoothstep(104.0, 152.0, vTerrainWorldPos.y + (rockMacro - 0.35) * 34.0);
          organicRock = mix(organicRock, snowDust, snowMask * 0.76);
          vec3 hillTint = mix(vec3(0.95 + 0.09 * fbmMed), organicRock, screeHeight);

          vec3 finalTint = mix(hillTint, painterlyTint, meadowZone);
          vec3 litBase = diffuseColor.rgb * finalTint;

          // Round 38 (Opus P2-2): Multi-octave organic boundary warp (±36u — ZERO elliptical lawn moat!) + rich peri-urban pasture contrast readable from Region altitude!
          float radialDist = length(tp);
          float warpCoarse = eriduFbm3(tp * 0.0065 + vec2(9.1, -4.3)) - 0.5;
          float warpMed = eriduFbm3(tp * 0.0155 + vec2(-7.8, 12.4)) - 0.5;
          float edgeOrganicWarp = warpCoarse * 52.0 + warpMed * 20.0;
          float organicDist = radialDist + edgeOrganicWarp;
          float agroRadial = smoothstep(uCityRadius - 36.0, uCityRadius - 6.0, organicDist) * (1.0 - smoothstep(430.0, 640.0, radialDist));
          float agroElev = 1.0 - smoothstep(3.5, 13.5, max(0.0, vTerrainWorldPos.y));
          float estateCluster = smoothstep(0.14, 0.46, eriduFbm3(tp * 0.0044 + vec2(-3.1, 7.4)));
          float agroMask = agroRadial * agroElev * (0.74 + 0.26 * estateCluster) * (1.0 - uWhiteout);

          // Rich low-frequency (24-45u) grazing-pasture golden hay, olive pasture & warm sunlit loam across the peri-urban valley floor!
          float greenbeltRing = smoothstep(uCityRadius - 68.0, uCityRadius - 22.0, organicDist) * (1.0 - agroMask * 0.78) * agroElev * (1.0 - uWhiteout);
          if (greenbeltRing > 0.005) {
            float gPatch = eriduFbm3(tp * 0.016 + vec2(-5.4, 8.2));
            float gMacro = eriduFbm3(tp * 0.0082 + vec2(14.1, -9.6));
            float gDetail = eriduFbm3(tp * 0.030 + vec2(12.3, -7.1));
            vec3 hayMeadow = vec3(0.44, 0.34, 0.085);     // Sunlit golden-ochre hay meadow (clearly visible at Region 260u!)
            vec3 olivePasture = vec3(0.082, 0.175, 0.036); // Rich deep olive grazing pasture
            vec3 warmLoam = vec3(0.34, 0.20, 0.068);       // Warm sunlit loam & fallow earth patches
            vec3 beltCol = mix(olivePasture, hayMeadow, smoothstep(0.24, 0.72, 0.58 * gPatch + 0.42 * gMacro));
            beltCol = mix(beltCol, warmLoam, smoothstep(0.56, 0.80, gDetail) * 0.52);
            litBase = mix(litBase, beltCol, greenbeltRing * 0.80);
          }

          if (agroMask > 0.005) {
            // Hand-surveyed ~18deg rotated field grid with gentle organic curvature & natural 2-way parcel subdivision
            vec2 fWarp = vec2(
              eriduFbm3(tp * 0.0036 + vec2(4.2, -2.7)) - 0.5,
              eriduFbm3(tp * 0.0036 + vec2(-6.5, 5.1)) - 0.5
            ) * 14.0;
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

          // Warm apricot-gold / sapphire-night atmospheric horizon haze blends distant mountains seamlessly into sky!
          float horizonDist = smoothstep(290.0, 1080.0, radialDist);
          float lowHorizonMask = 1.0 - smoothstep(45.0, 185.0, vTerrainWorldPos.y);
          float hazeT = horizonDist * (0.42 + 0.42 * lowHorizonMask) * (1.0 - uWhiteout);
          litBase = mix(litBase, uHorizonHazeCol, clamp(hazeT, 0.0, 0.78));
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
            float macroNormFade = smoothstep(95.0, 220.0, vCamDist);
            vec2 wpn = vTerrainWorldPos.xz;
            vec2 nWarp = vec2(
              eriduFbm3(wpn * 0.0085 + vec2(3.7, -5.1)),
              eriduFbm3(wpn * 0.0085 + vec2(-9.2, 6.4))
            ) - 0.5;
            vec2 nUvA = (mat2(0.8910, 0.4540, -0.4540, 0.8910) * (wpn + nWarp * 36.0)) * 0.029;
            vec2 nUvB = (mat2(-0.4848, 0.8746, -0.8746, -0.4848) * (wpn - nWarp * 28.0)) * 0.0135;
            float tBlendNorm = smoothstep(0.22, 0.78, eriduFbm3(wpn * 0.0072 + vec2(11.4, -7.8)));
            vec3 mapNA = texture2D( normalMap, nUvA ).xyz * 2.0 - 1.0;
            vec3 mapNB = texture2D( normalMap, nUvB ).xyz * 2.0 - 1.0;
            vec2 mapNB_rot = mat2(0.0698, -0.9976, 0.9976, 0.0698) * mapNB.xy;
            vec3 mapN = vec3(mix(mapNA.xy, mapNB_rot, tBlendNorm), mix(mapNA.z, mapNB.z, tBlendNorm));
            #if defined( USE_PACKED_NORMALMAP )
              mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
            #endif
            // Suppress valley grass normal aliasing at macro distance while preserving mountain rock texture!
            float mtnKeep = smoothstep(10.0, 42.0, max(0.0, vTerrainWorldPos.y));
            float distNormalKeep = mix(1.0 - macroNormFade * 0.88, 1.0 - macroNormFade * 0.35, mtnKeep);
            mapN.xy *= normalScale * distNormalKeep * (1.0 - uWhiteout * 0.85);
            normal = normalize( tbn * mapN );
          #elif defined( USE_BUMPMAP )
            normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
          #endif
          // Sculpted rocky limestone crag normal relief on upper hillsides & mountain peaks
          float rockReliefMask = smoothstep(14.0, 58.0, max(0.0, vTerrainWorldPos.y)) * (1.0 - uWhiteout);
          if (rockReliefMask > 0.01) {
            float n0 = eriduFbm3(vTerrainWorldPos.xz * 0.022 + vec2(vTerrainWorldPos.y * 0.015, 0.0));
            float n1 = eriduFbm3(vTerrainWorldPos.xz * 0.022 + vec2(0.20 + vTerrainWorldPos.y * 0.015, 0.0));
            float n2 = eriduFbm3(vTerrainWorldPos.xz * 0.022 + vec2(vTerrainWorldPos.y * 0.015, 0.20));
            vec3 worldCragBump = vec3((n1 - n0) * 1.55, (n0 - 0.5) * 0.30, (n2 - n0) * 1.55) * rockReliefMask;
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
    shader.fragmentShader = injectDisableShadows(shader, fTerShader);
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

  const quayWallMat = new MeshStandardMaterial({
    map: quayWallPbr.albedo,
    normalMap: quayWallPbr.normal,
    normalScale: new Vector2(0.95, 0.95),
    roughnessMap: quayWallPbr.roughness,
    roughness: 0.88,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.44,
    polygonOffset: false,
    depthWrite: true,
  });
  applyStandardWhiteoutShader(quayWallMat, 0xdfe4e8, 0.94);

  const riverWaterMat = new MeshStandardMaterial({
    color: new Color(0xffffff),
    normalMap: waterRippleNormal,
    normalScale: new Vector2(0.0, 0.0),
    roughness: 0.44,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.42,
    polygonOffset: false,
    depthWrite: true,
  });
  riverWaterMat.customProgramCacheKey = () => "eridu_river_water_v7";
  const waterShallowCol = new Color(0x2b5d66);
  const waterMidCol = new Color(0x205262);
  const waterDeepCol = new Color(0x163d4d);
  const waterQuayShadowCol = new Color(0x153340);
  const waterSkyReflectCol = new Color(0x7aa8c4);
  const waterFoamCol = new Color(0xadc8c6);
  const waterInfoCol = new Color(0xc3d4e3);
  riverWaterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uWhiteout = whiteoutUniform;
    shader.uniforms.uShallowCol = { value: waterShallowCol };
    shader.uniforms.uMidCol = { value: waterMidCol };
    shader.uniforms.uDeepCol = { value: waterDeepCol };
    shader.uniforms.uQuayShadowCol = { value: waterQuayShadowCol };
    shader.uniforms.uSkyReflectCol = { value: waterSkyReflectCol };
    shader.uniforms.uFoamCol = { value: waterFoamCol };
    shader.uniforms.uInfoWaterCol = { value: waterInfoCol };

    shader.vertexShader =
      "varying vec2 vRiverUv;\nvarying vec3 vRiverWorldPos;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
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
      uniform vec3 uSkyReflectCol;
      uniform vec3 uFoamCol;
      uniform vec3 uInfoWaterCol;
      varying vec2 vRiverUv;
      varying vec3 vRiverWorldPos;
      ` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
          #include <color_fragment>
          float rCamDist = length(cameraPosition - vRiverWorldPos);
          float rDetailFade = 1.0 - smoothstep(150.0, 520.0, rCamDist);
          float rEdgeDist = min(vRiverUv.x, 1.0 - vRiverUv.x);
          float rShoreWave = (0.006 * sin(vRiverWorldPos.z * 0.16 + uTime * 1.35 + 0.8 * cos(vRiverWorldPos.x * 0.21)) + 0.003 * cos(vRiverWorldPos.z * 0.34 - uTime * 1.75)) * rDetailFade;
          float rDepthT = clamp((rEdgeDist + rShoreWave) / 0.16, 0.0, 1.0);
          vec3 rCol = mix(uShallowCol, uMidCol, smoothstep(0.0, 0.48, rDepthT));
          rCol = mix(rCol, uDeepCol, smoothstep(0.42, 1.0, rDepthT));

          // Quay wall contact darkening to wet stone shadow (#153340) along limestone embankments
          float rQuayShadow = 1.0 - smoothstep(0.0, 0.055, rEdgeDist);
          rCol = mix(rCol, uQuayShadowCol, rQuayShadow * 0.72);

          // Domain-warped organic shallow-water caustic shimmer (breaks any linear wave banding)
          float rWarpA = 0.45 * sin(vRiverWorldPos.z * 0.19 + vRiverWorldPos.x * 0.13);
          float rWarpB = 0.40 * cos(vRiverWorldPos.x * 0.23 - vRiverWorldPos.z * 0.17);
          vec2 rp = vRiverWorldPos.xz - vec2(0.0, uTime * 1.4) + vec2(rWarpA, rWarpB);
          float cA = sin(dot(rp, vec2(0.866, 0.500)) * 1.15 + 0.55 * cos(dot(rp, vec2(-0.500, 0.866)) * 0.62));
          float cB = sin(dot(rp, vec2(-0.422, 0.906)) * 1.38 - uTime * 0.85 + 0.45 * sin(dot(rp, vec2(0.906, 0.422)) * 0.54));
          float rCaustic = pow(max(0.0, 1.0 - abs(cA + cB) * 0.5), 4.5);
          float rCausticMask = (1.0 - smoothstep(0.035, 0.18, rEdgeDist)) * smoothstep(0.015, 0.048, rEdgeDist) * rDetailFade;
          rCol += vec3(0.030, 0.042, 0.028) * rCaustic * rCausticMask;

          // Organic downstream mid-channel water tone modulation with cross-axis domain warp
          float rWave1 = sin(dot(rp, vec2(0.9455, 0.3256)) * 0.34 + 0.65 * sin(dot(rp, vec2(-0.4067, 0.9135)) * 0.21));
          float rWave2 = cos(dot(rp, vec2(0.3907, 0.9205)) * 0.52 - uTime * 0.55 + 0.48 * cos(dot(rp, vec2(-0.8746, 0.4848)) * 0.27));
          float rCurrent = 0.5 + 0.5 * (0.58 * rWave1 + 0.42 * rWave2);
          rCol += vec3(0.008, 0.015, 0.017) * rCurrent * rDetailFade;

          // Ultra-delicate waterline edge feather
          float rEdgeOffset = abs(vRiverUv.x - 0.5) + rShoreWave * 0.7;
          float rFoamMask = smoothstep(0.484, 0.499, rEdgeOffset);
          float rFoamMod = 0.52 + 0.48 * sin(vRiverWorldPos.z * 0.41 + uTime * 2.0 + 1.15 * cos(vRiverWorldPos.x * 0.57));
          float rFoam = rFoamMask * clamp(rFoamMod, 0.0, 1.0) * rDetailFade;
          rCol = mix(rCol, uFoamCol, rFoam * 0.14);
          diffuseColor.rgb = mix(rCol, uInfoWaterCol, uWhiteout);
          `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          #include <normal_fragment_maps>
          float nCamDist = length(cameraPosition - vRiverWorldPos);
          float nDetailFade = 1.0 - smoothstep(120.0, 460.0, nCamDist);
          float wt = uTime;
          vec2 nWarp = vec2(
            0.38 * sin(vRiverWorldPos.z * 0.23 + vRiverWorldPos.x * 0.17),
            0.34 * cos(vRiverWorldPos.x * 0.27 - vRiverWorldPos.z * 0.19)
          );
          vec2 wp = vRiverWorldPos.xz - vec2(0.0, wt * 1.35) + nWarp;
          // 5 rotated non-orthogonal high-frequency silky grain waves with independent phase jitter (zero vertical banding)
          vec2 wd1 = vec2(0.9455, 0.3256);
          vec2 wd2 = vec2(0.3907, 0.9205);
          vec2 wd3 = vec2(-0.4067, 0.9135);
          vec2 wd4 = vec2(-0.8746, 0.4848);
          vec2 wd5 = vec2(-0.8829, -0.4695);
          float ph1 = dot(wp, wd1) * 2.45 - wt * 1.15 + 0.55 * sin(dot(wp, wd3) * 0.85);
          float ph2 = dot(wp, wd2) * 3.31 - wt * 1.45 + 0.48 * cos(dot(wp, wd4) * 1.05);
          float ph3 = dot(wp, wd3) * 4.49 - wt * 1.75 + 0.42 * sin(dot(wp, wd1) * 0.92);
          float ph4 = dot(wp, wd4) * 5.87 + wt * 1.55 + 0.36 * cos(dot(wp, wd2) * 1.13);
          float ph5 = dot(wp, wd5) * 7.19 - wt * 2.05;
          vec2 rSlope = (
            wd1 * cos(ph1) * 0.025 +
            wd2 * cos(ph2) * 0.020 +
            wd3 * cos(ph3) * 0.016 +
            wd4 * cos(ph4) * 0.012 +
            wd5 * cos(ph5) * 0.009
          ) * nDetailFade * (1.0 - uWhiteout);
          normal = normalize(normal + (viewMatrix * vec4(rSlope.x, 0.0, rSlope.y, 0.0)).xyz);
          `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
          #include <emissivemap_fragment>
          vec3 rV = normalize(vViewPosition);
          vec3 rN = normalize(normal);
          float rFresnel = pow(1.0 - max(dot(rN, rV), 0.0), 3.8);
          float rCityMask = 1.0 - uWhiteout;
          diffuseColor.rgb = mix(diffuseColor.rgb, uSkyReflectCol, rFresnel * 0.40 * rCityMask);

          // Tiny sharp pinpoint sun glints from micro-ripples (zero broad white bands)
          float sFade = 1.0 - smoothstep(110.0, 380.0, length(cameraPosition - vRiverWorldPos));
          vec3 sunViewDir = normalize((viewMatrix * vec4(normalize(vec3(110.0, 145.0, 85.0)), 0.0)).xyz);
          vec3 halfDir = normalize(rV + sunViewDir);
          float cap1 = sin(dot(vRiverWorldPos.xz, vec2(4.73, 3.31)) - uTime * 3.2 + 0.6 * cos(vRiverWorldPos.z * 0.8));
          float cap2 = cos(dot(vRiverWorldPos.xz, vec2(-3.17, 5.19)) + uTime * 2.6 + 0.6 * sin(vRiverWorldPos.x * 0.9));
          float capMask = smoothstep(0.68, 0.99, 0.5 + 0.5 * cap1 * cap2);
          float glint = pow(max(dot(rN, halfDir), 0.0), 130.0) * capMask;
          totalEmissiveRadiance += vec3(1.0, 0.94, 0.80) * (glint * 0.42 * sFade * rCityMask);
          `,
        );
    shader.fragmentShader = injectDisableShadows(shader, fWaterShader);
  };

  const plasterWallMat = new MeshStandardMaterial({
    map: plasterTex,
    normalMap: flatNormalTex,
    normalScale: new Vector2(0.9, 0.9),
    roughnessMap: whiteLinearTex,
    roughness: 0.88,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.48,
  });
  applyStandardWhiteoutShader(plasterWallMat, 0xe9ecee, 0.94);

  const roofTintMat = new MeshStandardMaterial({
    map: roofTileTex,
    normalMap: roofTileNormal,
    normalScale: new Vector2(0.95, 0.95),
    roughnessMap: whiteLinearTex,
    color: new Color(0xffffff),
    roughness: 0.84,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.5,
  });
  applyStandardWhiteoutShader(roofTintMat, 0xe3e7ea, 0.94);

  const timberMat = new MeshStandardMaterial({
    map: timberTex,
    normalMap: flatNormalTex,
    normalScale: new Vector2(0.65, 0.65),
    roughnessMap: whiteLinearTex,
    roughness: 0.86,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.42,
  });
  applyStandardWhiteoutShader(timberMat, 0xdfe3e6, 0.94);

  const brickStoneMat = new MeshStandardMaterial({
    map: brickStoneTex,
    normalMap: flatNormalTex,
    normalScale: new Vector2(1.0, 1.0),
    roughnessMap: whiteLinearTex,
    roughness: 0.88,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.45,
  });
  applyStandardWhiteoutShader(brickStoneMat, 0xe2e6e9, 0.94);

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
    normalScale: new Vector2(1.05, 1.05),
    roughnessMap: foliagePbr.roughness,
    color: new Color(0xffffff),
    roughness: 0.85,
    metalness: 0.01,
    envMap,
    envMapIntensity: 0.44,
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
  ): void => {
    const key = `eridu_world_road_v3_${worldScale}_${infoHex.toString(16)}`;
    const infoRoadCol = new Color(infoHex);
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uInfoRoadCol = { value: infoRoadCol };
      shader.uniforms.uInfoRough = { value: infoRoughness };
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
        "uniform float uWhiteout;\nuniform vec3 uInfoRoadCol;\nuniform float uInfoRough;\nvarying vec3 vWorldRoadPos;\n" +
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
      shader.fragmentShader = injectDisableShadows(shader, fWorldRoadShader);
    };
  };

  const impBasaltCol = new Color(0x5c574f);
  const impBronzeCol = new Color(0xc49444);
  const impDividerCol = new Color(0x756c5e);
  const impKerbCol = new Color(0xdfd5c2);
  const impInfoCol = new Color(0xcfd5db);

  const applyImperialHighwayShader = (mat: MeshStandardMaterial, worldScale: number): void => {
    const key = `eridu_imperial_highway_v5_${worldScale}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWhiteout = whiteoutUniform;
      shader.uniforms.uWorldScale = { value: worldScale };
      shader.uniforms.uBasaltCol = { value: impBasaltCol };
      shader.uniforms.uBronzeCol = { value: impBronzeCol };
      shader.uniforms.uDividerCol = { value: impDividerCol };
      shader.uniforms.uKerbCol = { value: impKerbCol };
      shader.uniforms.uInfoRoadCol = { value: impInfoCol };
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
            float rutL = exp(-pow((rv - 0.32) / 0.048, 2.0));
            float rutR = exp(-pow((rv - 0.68) / 0.048, 2.0));
            diffuseColor.rgb *= 1.0 - 0.055 * (rutL + rutR) * impCity;

            // Soft-feathered charcoal-slate limestone runner strips + delicate burnished bronze trim melting into sandstone flagstones
            float stoneJoint = 0.90 + 0.10 * smoothstep(0.0, 0.14, abs(fract(vRoadLocalUv.x * 3.5) - 0.5));
            float basaltMask = smoothstep(0.084, 0.104, edge) * (1.0 - smoothstep(0.118, 0.140, edge));
            float bronzeMask = smoothstep(0.062, 0.072, edge) * (1.0 - smoothstep(0.084, 0.094, edge));
            float kerbMask = 1.0 - smoothstep(0.052, 0.062, edge);
            float centerJoint = 0.86 + 0.14 * smoothstep(0.0, 0.16, abs(fract(vRoadLocalUv.x * 2.4) - 0.5));
            float centerMask = (1.0 - smoothstep(0.014, 0.025, abs(rv - 0.5))) * 0.36;

            vec3 basaltCol = uBasaltCol * stoneJoint;
            vec3 bronzeCol = uBronzeCol * (0.94 + 0.06 * sin(vRoadLocalUv.x * 28.0));
            vec3 dividerCol = uDividerCol * centerJoint;
            vec3 kerbCol = uKerbCol * stoneJoint;

            vec3 highwayCol = diffuseColor.rgb;
            highwayCol = mix(highwayCol, dividerCol, centerMask);
            highwayCol = mix(highwayCol, basaltCol, basaltMask * 0.72);
            highwayCol = mix(highwayCol, bronzeCol, bronzeMask * 0.90);
            highwayCol = mix(highwayCol, kerbCol, kerbMask * 0.22);
            diffuseColor.rgb = mix(highwayCol, uInfoRoadCol, uWhiteout);
            `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
            #include <roughnessmap_fragment>
            float rEdge = min(clamp(vRoadLocalUv.y, 0.0, 1.0), 1.0 - clamp(vRoadLocalUv.y, 0.0, 1.0));
            float rBronze = smoothstep(0.062, 0.072, rEdge) * (1.0 - smoothstep(0.084, 0.094, rEdge)) * (1.0 - uWhiteout);
            roughnessFactor = mix(roughnessFactor, 0.36, rBronze);
            roughnessFactor = mix(roughnessFactor, 0.94, uWhiteout);
            `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            `
            #include <metalnessmap_fragment>
            float mEdge = min(clamp(vRoadLocalUv.y, 0.0, 1.0), 1.0 - clamp(vRoadLocalUv.y, 0.0, 1.0));
            float mBronze = smoothstep(0.062, 0.072, mEdge) * (1.0 - smoothstep(0.084, 0.094, mEdge)) * (1.0 - uWhiteout);
            metalnessFactor = mix(metalnessFactor, 0.65, mBronze) * (1.0 - uWhiteout);
            `,
          );
      shader.fragmentShader = injectDisableShadows(shader, fImpShader);
    };
  };

  const roadHighwayMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.78, 0.78),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.9,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyImperialHighwayShader(roadHighwayMat, 0.125);

  const roadImperialMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.8, 0.8),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.88,
    metalness: 0.04,
    envMap,
    envMapIntensity: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyImperialHighwayShader(roadImperialMat, 0.125);

  const roadLocalMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.78, 0.78),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.9,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.36,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyWorldRoadUvShader(roadLocalMat, 0.125, 0xd9dfe4, 0.95);

  const roadJunctionMat = new MeshStandardMaterial({
    map: roadSeamlessPbr.albedo,
    normalMap: roadSeamlessPbr.normal,
    normalScale: new Vector2(0.78, 0.78),
    roughnessMap: roadSeamlessPbr.roughness,
    roughness: 0.9,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.36,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applyWorldRoadUvShader(roadJunctionMat, 0.125, 0xd9dfe4, 0.95);

  const roadCurbMat = new MeshStandardMaterial({
    map: courtyardPbr.albedo,
    normalMap: courtyardPbr.normal,
    normalScale: new Vector2(0.65, 0.65),
    roughnessMap: courtyardPbr.roughness,
    color: new Color(0xebe2cf),
    roughness: 0.88,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.4,
  });
  applyStandardWhiteoutShader(roadCurbMat, 0xdfe4e9, 0.94);

  const roadPlinthMat = new MeshStandardMaterial({
    map: courtyardPbr.albedo,
    normalMap: courtyardPbr.normal,
    normalScale: new Vector2(0.78, 0.78),
    roughnessMap: courtyardPbr.roughness,
    color: new Color(0xefe6d4),
    roughness: 0.88,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.4,
  });
  applyWorldRoadUvShader(roadPlinthMat, 0.14, 0xe1e5e8, 0.95);

  const courtyardStoneMat = new MeshStandardMaterial({
    map: courtyardPbr.albedo,
    normalMap: courtyardPbr.normal,
    normalScale: new Vector2(0.78, 0.78),
    roughnessMap: courtyardPbr.roughness,
    color: new Color(0xf4ecdc),
    roughness: 0.9,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.38,
    polygonOffset: false,
    depthWrite: true,
  });
  applyWorldRoadUvShader(courtyardStoneMat, 0.14, 0xe1e5e8, 0.95);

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
  applyWorldRoadUvShader(parkGrassMat, 0.16, 0xd8dde1, 0.95);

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
    plasterTex,
    roofTileTex,
    roofTileNormal,
    timberTex,
    brickStoneTex,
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

  // Upgrade plaster/brick normals asynchronously from existing /sumerpunk/ maps while keeping frame-0 crisp
  const loader = new TextureLoader();
  const loadPng = (url: string, srgb: boolean): Promise<Texture | null> =>
    new Promise((resolve) => {
      loader.load(
        url,
        (tex) => {
          tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
          tex.wrapS = RepeatWrapping;
          tex.wrapT = ClampToEdgeWrapping;
          tex.anisotropy = maxAniso;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
          trackedTextures.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });

  const atlasesReady = (async () => {
    const [clayNorm, clayRough] = await Promise.all([
      loadPng("/sumerpunk/atlas_clay_normal.png", false),
      loadPng("/sumerpunk/atlas_clay_roughness.png", false),
    ]);
    if (clayNorm) {
      plasterWallMat.normalMap = clayNorm;
      brickStoneMat.normalMap = clayNorm;
    }
    if (clayRough) {
      plasterWallMat.roughnessMap = clayRough;
    }
    plasterWallMat.needsUpdate = true;
    brickStoneMat.needsUpdate = true;
    loadedFlag = true;
    onAtlasesLoaded?.();
    return Boolean(clayNorm);
  })();

  const updateMaterials = (elapsedSec: number): void => {
    timeUniform.value = elapsedSec;
    waterRippleNormal.offset.set(elapsedSec * 0.014, elapsedSec * 0.008);
  };

  const dispose = (): void => {
    for (const tex of trackedTextures) tex.dispose();
    assetBodyMat.dispose();
    assetRoofMat.dispose();
    assetBodyFlatMat.dispose();
    assetRoofFlatMat.dispose();
    valleyTerrainMat.dispose();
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
    cropWheatMat.dispose();
    cropFlaxMat.dispose();
    clayPitMat.dispose();
    foliageMat.dispose();
    rockMat.dispose();
    agentMeepleMat.dispose();
    agentGlowMat.dispose();
    roadHighwayMat.dispose();
    roadImperialMat.dispose();
    roadLocalMat.dispose();
    roadJunctionMat.dispose();
    roadCurbMat.dispose();
    roadPlinthMat.dispose();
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
    assetBodyMat,
    assetRoofMat,
    assetBodyFlatMat,
    assetRoofFlatMat,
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
    dispose,
  };
}

export function createLightingAndPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
): LightingAndPost {
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;

  const skyGeo = new SphereGeometry(3200, 32, 20);
  const skyMat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
    uniforms: {
      uZenithColor: { value: new Color(0x3b72b5) },
      uHorizonColor: { value: new Color(0xcde2f5) },
      uGroundColor: { value: new Color(0xc2cfbb) },
      uSunColor: { value: new Color(0xfff1d6) },
      uSunDir: { value: new Vector3(0.55, 0.72, 0.42).normalize() },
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
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;
        // Soft warm Mediterranean atmospheric haze band across the horizon closes any bright white gap between northern peaks!
        vec3 warmBand = mix(uHorizonColor, uSunColor, 0.24);
        vec3 sky = y >= 0.0
          ? mix(warmBand, uZenithColor, pow(clamp(y, 0.0, 1.0), 0.52))
          : mix(warmBand, uGroundColor, pow(clamp(-y * 2.2, 0.0, 1.0), 0.62));
        float hazeBelt = exp(-pow((y - 0.015) / 0.095, 2.0)) * 0.16;
        sky = mix(sky, warmBand, hazeBelt);
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, 16.0) * 0.14 + pow(sunDot, 220.0) * 0.65;
        sky += uSunColor * halo;
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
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
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.025;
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
  const ctxAttrs = renderer.getContextAttributes?.();
  const useComposerSamples =
    pixelRatio <= 1 && !ctxAttrs?.antialias ? Math.min(2, renderer.capabilities.maxSamples || 0) : 0;

  const renderTarget = new WebGLRenderTarget(
    Math.max(1, Math.floor(w * pixelRatio)),
    Math.max(1, Math.floor(h * pixelRatio)),
    {
      type: HalfFloatType,
      samples: useComposerSamples,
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
  composer.addPass(outputPass);

  const setInfoViewLighting = (view: InfoView): void => {
    if (view === "city") {
      skyMat.uniforms.uZenithColor!.value.setHex(0x3b72b5);
      skyMat.uniforms.uHorizonColor!.value.setHex(0xf2d2ad);
      skyMat.uniforms.uGroundColor!.value.setHex(0xd6c7ae);
      fog.color.setHex(0xedd9be);
      fog.density = 0.00030;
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
    const ext = Math.max(45, Math.min(340, halfSize));
    sunLight.shadow.camera.left = -ext;
    sunLight.shadow.camera.right = ext;
    sunLight.shadow.camera.top = ext;
    sunLight.shadow.camera.bottom = -ext;
    sunLight.shadow.camera.far = Math.max(480, ext * 3.8);
    sunLight.shadow.camera.updateProjectionMatrix();
  };

  const setBloomStrength = (strength: number): void => {
    const s = Math.max(0, Math.min(0.25, strength));
    bloomPass.strength = s;
    bloomPass.enabled = s > 0.005;
  };

  const resize = (width: number, height: number): void => {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    const pr = Math.min(window.devicePixelRatio || 1, maxDpr);
    renderer.setPixelRatio(pr);
    renderer.setSize(safeW, safeH, false);
    composer.setPixelRatio(pr);
    composer.setSize(safeW, safeH);
    const bw = Math.max(1, Math.floor((safeW * pr) / 2));
    const bh = Math.max(1, Math.floor((safeH * pr) / 2));
    bloomPass.resolution.set(bw, bh);
    bloomPass.setSize(bw, bh);
  };

  const render = (): void => {
    if (bloomPass.enabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const dispose = (): void => {
    scene.remove(skyDome);
    skyGeo.dispose();
    skyMat.dispose();
    renderTarget.dispose();
    composer.dispose();
  };

  setInfoViewLighting("city");

  return {
    skyDome,
    sunLight,
    fillLight,
    hemiLight,
    composer,
    bloomPass,
    setInfoViewLighting,
    setShadowExtent,
    setBloomStrength,
    resize,
    render,
    dispose,
  };
}
