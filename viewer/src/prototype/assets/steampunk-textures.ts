/**
 * ERiDU Sumer-Steampunk Evolution — Procedural PBR Texture & Material Suite (`steampunk-textures.ts`)
 *
 * Generates seamless 512×512 procedural CanvasTexture PBR sets (`albedo`, `bump`, `normal`,
 * `roughness`) with `SRGBColorSpace` albedo, linear `NoColorSpace` bump/normal/roughness,
 * `RepeatWrapping`, mipmaps, and anisotropic filtering (plus automatic 1×1 `DataTexture`
 * fallback in headless Node/Vitest environments):
 *
 * 1. Four Parallel Sumer-Steampunk Architectural Style Material Sets (`SteampunkStyleMaterialSet`):
 *    - `bastion_fort`: weathered limestone & dark volcanic basalt ashlar + riveted gunmetal-bronze
 *      + rust-terracotta glazed relief + warm forge-amber glass.
 *    - `rotunda_arcade`: warm honey-ochre travertine + burnished hammered brass + Ishtar
 *      cobalt-lapis glazed tile + sunlit amber clerestory glass.
 *    - `samarra_spiral`: golden desert sandstone with oblique/incised courses + brushed copper/gold
 *      ribbing + turquoise-lapis spiral bands + warm golden lanterns.
 *    - `aqueduct_conservatory`: pale cream aqueduct stone + verdigris patinated bronze & gleaming
 *      copper pipes + botanical emerald/turquoise glazed tile + bright conservatory skylight glass.
 *    Every overlay channel (`metallic`, `glazed`, `emissive`, `glass`) enables `polygonOffset`
 *    to guarantee ZERO Z-fighting!
 *
 * 2. Four Distinct Sumer-Steampunk Road Appearance PBR Sets (`RoadAppearanceTextureSet`):
 *    - `earth_cobble`: sunlit Mediterranean sandy-buff packed earth & smooth worn pale limestone flagstones.
 *    - `travertine_avenue`: herringbone & dressed warm Mediterranean travertine pavers.
 *    - `basalt_bastion`: dark volcanic basalt flagstones inlaid with riveted bronze expansion strips.
 *    - `lapis_tramway`: warm sandstone + cobalt-lapis mosaic median + parallel brass steam-tram rails
 *      & carved stone sleepers.
 */

import * as THREE from "three";
import type { ArchitecturalStyleId, RoadAppearanceId } from "../types";

export type ConcreteRoadAppearanceId = Exclude<RoadAppearanceId, "auto">;

export interface SteampunkPbrMaps {
  albedo: THREE.Texture;
  bump: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
  dispose: () => void;
}

export interface SteampunkStyleMaterialSet {
  style: ArchitecturalStyleId;
  solid: THREE.MeshStandardMaterial;
  metallic: THREE.MeshStandardMaterial;
  glazed: THREE.MeshStandardMaterial;
  emissive: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  /** All 5 materials in one array for bulk envMap / shader wiring. */
  all: readonly THREE.MeshStandardMaterial[];
  dispose: () => void;
}

export interface RoadAppearanceTextureSet {
  id: ConcreteRoadAppearanceId;
  road: SteampunkPbrMaps;
  curb: SteampunkPbrMaps;
  roadRoughness: number;
  roadMetalness: number;
  roadNormalScale: number;
  curbColorHex: number;
  highwayTrim: {
    basaltHex: number;
    bronzeHex: number;
    dividerHex: number;
    kerbHex: number;
    railTrackStrength: number;
  };
  dispose: () => void;
}

const TEX_SIZE = 256;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function hash2i(x: number, y: number): number {
  const n = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function configureTex(tex: THREE.Texture, isSrgb: boolean, anisotropy: number): THREE.Texture {
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, Math.min(8, Math.floor(anisotropy || 1)));
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeFallbackMaps(
  albedoRgb: readonly [number, number, number],
  roughByte: number,
  anisotropy: number,
): SteampunkPbrMaps {
  const albedo = configureTex(
    new THREE.DataTexture(new Uint8Array([albedoRgb[0], albedoRgb[1], albedoRgb[2], 255]), 1, 1, THREE.RGBAFormat),
    true,
    anisotropy,
  );
  const bump = configureTex(
    new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat),
    false,
    anisotropy,
  );
  const normal = configureTex(
    new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat),
    false,
    anisotropy,
  );
  const roughness = configureTex(
    new THREE.DataTexture(new Uint8Array([roughByte, roughByte, roughByte, 255]), 1, 1, THREE.RGBAFormat),
    false,
    anisotropy,
  );
  return {
    albedo,
    bump,
    normal,
    roughness,
    dispose: () => {
      albedo.dispose();
      bump.dispose();
      normal.dispose();
      roughness.dispose();
    },
  };
}

interface PbrBuffers {
  aCanvas: HTMLCanvasElement;
  aCtx: CanvasRenderingContext2D;
  aImg: ImageData;
  bCanvas: HTMLCanvasElement;
  bCtx: CanvasRenderingContext2D;
  bImg: ImageData;
  rCanvas: HTMLCanvasElement;
  rCtx: CanvasRenderingContext2D;
  rImg: ImageData;
  height: Float32Array;
}

function allocPbrBuffers(): PbrBuffers | null {
  if (typeof document === "undefined") return null;
  try {
    const aCanvas = document.createElement("canvas");
    const bCanvas = document.createElement("canvas");
    const rCanvas = document.createElement("canvas");
    aCanvas.width = bCanvas.width = rCanvas.width = TEX_SIZE;
    aCanvas.height = bCanvas.height = rCanvas.height = TEX_SIZE;
    const aCtx = aCanvas.getContext("2d");
    const bCtx = bCanvas.getContext("2d");
    const rCtx = rCanvas.getContext("2d");
    if (!aCtx || !bCtx || !rCtx) return null;
    return {
      aCanvas,
      aCtx,
      aImg: aCtx.createImageData(TEX_SIZE, TEX_SIZE),
      bCanvas,
      bCtx,
      bImg: bCtx.createImageData(TEX_SIZE, TEX_SIZE),
      rCanvas,
      rCtx,
      rImg: rCtx.createImageData(TEX_SIZE, TEX_SIZE),
      height: new Float32Array(TEX_SIZE * TEX_SIZE),
    };
  } catch {
    return null;
  }
}

function finalizePbrBuffers(
  buf: PbrBuffers,
  normalStrength: number,
  anisotropy: number,
): SteampunkPbrMaps {
  buf.aCtx.putImageData(buf.aImg, 0, 0);
  buf.bCtx.putImageData(buf.bImg, 0, 0);
  buf.rCtx.putImageData(buf.rImg, 0, 0);

  // Derive crisp toroidal tangent-space Sobel normal map from the exact height buffer
  const nCanvas = document.createElement("canvas");
  nCanvas.width = TEX_SIZE;
  nCanvas.height = TEX_SIZE;
  const nCtx = nCanvas.getContext("2d")!;
  const nImg = nCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const h = buf.height;

  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = (y - 1 + TEX_SIZE) % TEX_SIZE;
    const yp = (y + 1) % TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1 + TEX_SIZE) % TEX_SIZE;
      const xp = (x + 1) % TEX_SIZE;
      const gx = h[y * TEX_SIZE + xp]! - h[y * TEX_SIZE + xm]!;
      const gy = h[yp * TEX_SIZE + x]! - h[ym * TEX_SIZE + x]!;
      const nx = -gx * normalStrength;
      const ny = gy * normalStrength;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * TEX_SIZE + x) * 4;
      nImg.data[idx] = clamp255((nx * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = clamp255((ny * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = clamp255((nz * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedo = configureTex(new THREE.CanvasTexture(buf.aCanvas), true, anisotropy);
  const bump = configureTex(new THREE.CanvasTexture(buf.bCanvas), false, anisotropy);
  const normal = configureTex(new THREE.CanvasTexture(nCanvas), false, anisotropy);
  const roughness = configureTex(new THREE.CanvasTexture(buf.rCanvas), false, anisotropy);

  return {
    albedo,
    bump,
    normal,
    roughness,
    dispose: () => {
      albedo.dispose();
      bump.dispose();
      normal.dispose();
      roughness.dispose();
    },
  };
}

// =============================================================================
// PART 1: 4 SUMER-STEAMPUNK ARCHITECTURAL STYLE PBR GENERATORS
// =============================================================================

function buildStyleSolidMaps(style: ArchitecturalStyleId, anisotropy: number): SteampunkPbrMaps {
  const buf = allocPbrBuffers();
  if (!buf) {
    const fallbackRgb: Record<ArchitecturalStyleId, readonly [number, number, number]> = {
      bastion_fort: [224, 220, 214],
      rotunda_arcade: [242, 236, 224],
      samarra_spiral: [244, 235, 216],
      aqueduct_conservatory: [244, 242, 236],
    };
    return makeFallbackMaps(fallbackRgb[style], 212, anisotropy);
  }

  const { aImg, bImg, rImg, height } = buf;

  for (let y = 0; y < TEX_SIZE; y++) {
    const vA = (y / TEX_SIZE) * Math.PI * 2;
    for (let x = 0; x < TEX_SIZE; x++) {
      const uA = (x / TEX_SIZE) * Math.PI * 2;
      const idx = (y * TEX_SIZE + x) * 4;
      const grain = (hash2i(x * 3 + 7, y * 5 + 11) - 0.5) * 0.09;
      const patina = 0.5 + 0.5 * Math.sin(uA * 2 - vA * 2 + Math.cos(uA * 3 + vA));

      let hVal = 0.72;
      let shade = 0.92;
      let rough = 0.82;
      let rTint = 1.0;
      let gTint = 0.992;
      let bTint = 0.980;

      if (style === "bastion_fort") {
        // Sunlit warm charcoal-bronze sandstone & battered limestone ashlar (~22% lighter/warmer — monumental, never grim/black!)
        const courseH = 64;
        const blockW = 128;
        const row = Math.floor(y / courseH);
        const ly = y % courseH;
        const sx = (x + (row % 2) * 64) % TEX_SIZE;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const seed = hash2i(col * 19 + row * 7, row * 31 + 3);
        const wobble = (hash2i(x >> 1, y >> 1) - 0.5) * 1.6;
        const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly) + wobble;
        const isMortar = edge < 2.8;
        const bevel = isMortar ? 0.0 : edge < 7.5 ? (edge - 2.8) / 4.7 : 1.0;
        const bossBand = row === 2 && !isMortar && Math.abs(ly - 32) < 9 && (lx % 64) > 22 && (lx % 64) < 42 ? 0.16 : 0.0;
        const pit = hash2i((x >> 1) + row * 17, (y >> 1) + col * 23) > 0.965 ? -0.18 : 0.0;

        hVal = isMortar ? 0.12 : clamp01(0.45 + 0.42 * bevel + bossBand + grain * 0.65 + pit);
        shade = isMortar
          ? 0.78
          : Math.max(0.88, Math.min(1.0, 0.955 + (bevel - 0.5) * 0.055 + (seed - 0.5) * 0.065 + bossBand * 0.22 + grain * 0.28 + pit * 0.16 - patina * 0.025));
        rough = isMortar ? 0.91 : Math.max(0.72, Math.min(0.90, 0.87 - 0.13 * hVal + patina * 0.03));
        // Warm golden-bronze sandstone bias under Golden Hour light
        rTint = 1.0;
        gTint = 0.976;
        bTint = 0.932;
      } else if (style === "rotunda_arcade") {
        // Warm honey-ochre honed travertine blocks with subtle Classical cornice molding & travertine veining
        const courseH = 64;
        const blockW = 128;
        const row = Math.floor(y / courseH);
        const ly = y % courseH;
        const sx = (x + (row % 2) * 64) % TEX_SIZE;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const seed = hash2i(col * 23 + row * 11, row * 29 + 5);
        const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly);
        const isMortar = edge < 2.0;
        const bevel = isMortar ? 0.0 : edge < 5.5 ? (edge - 2.0) / 3.5 : 1.0;
        const cornice = row === 4 && !isMortar && (ly >= 12 && ly <= 17 || ly >= 46 && ly <= 51) ? -0.24 : 0.0;
        const vein = Math.sin(uA * 3 + Math.cos(vA * 4) * 1.1) * 0.055;
        const pore = hash2i(Math.floor(x / 3) + row * 13, Math.floor(y / 2) + col * 19) > 0.97 ? -0.18 : 0.0;

        hVal = isMortar ? 0.14 : clamp01(0.46 + 0.42 * bevel + cornice + vein + grain * 0.5 + pore);
        shade = isMortar
          ? 0.74
          : Math.max(0.85, Math.min(1.0, 0.93 + (bevel - 0.5) * 0.05 + (seed - 0.5) * 0.055 + cornice * 0.24 + vein * 0.35 + pore * 0.18 - patina * 0.025));
        rough = isMortar ? 0.90 : Math.max(0.70, Math.min(0.90, 0.86 - 0.14 * hVal + patina * 0.03));
        rTint = 1.0;
        gTint = 0.986;
        bTint = 0.955;
      } else if (style === "samarra_spiral") {
        // Golden desert sandstone with subtle diagonal/incised helical courses echoing Malwiya spiral ramps
        const slopeY = (y + Math.floor(x * 0.25)) % TEX_SIZE; // Seamless 1:4 diagonal spiral wrap (512 * 0.25 = 128)
        const courseH = 48;
        const blockW = 96;
        const row = Math.floor(slopeY / courseH);
        const ly = slopeY % courseH;
        const sx = (x + (row % 2) * 48) % TEX_SIZE;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const seed = hash2i(col * 31 + row * 13, row * 17 + 7);
        const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly);
        const isMortar = edge < 2.1;
        const bevel = isMortar ? 0.0 : edge < 5.0 ? (edge - 2.1) / 2.9 : 1.0;
        // Incised Sumerian chevron shadow flute along every 4th spiral course
        const incised = row % 4 === 1 && !isMortar && Math.abs(ly - 24) < 5 ? -0.26 : 0.0;
        const sandRipple = Math.sin(uA * 5 + vA * 2 + Math.cos(uA * 3) * 0.9) * 0.045;

        hVal = isMortar ? 0.12 : clamp01(0.45 + 0.42 * bevel + incised + sandRipple + grain * 0.65);
        shade = isMortar
          ? 0.72
          : Math.max(0.84, Math.min(1.0, 0.925 + (bevel - 0.5) * 0.055 + (seed - 0.5) * 0.065 + incised * 0.25 + grain * 0.30 - patina * 0.028));
        rough = isMortar ? 0.92 : Math.max(0.74, Math.min(0.92, 0.89 - 0.13 * hVal + patina * 0.03));
        rTint = 1.0;
        gTint = 0.974;
        bTint = 0.925;
      } else {
        // aqueduct_conservatory: Sun-baked warm cream travertine sandstone with carved water-channel flutings (warm Mesopotamian masonry!)
        const courseH = 64;
        const blockW = 128;
        const row = Math.floor(y / courseH);
        const ly = y % courseH;
        const sx = (x + (row % 2) * 64) % TEX_SIZE;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const seed = hash2i(col * 17 + row * 29, row * 23 + 11);
        const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly);
        const isMortar = edge < 1.9;
        const bevel = isMortar ? 0.0 : edge < 5.0 ? (edge - 1.9) / 3.1 : 1.0;
        const fluteChannel = row === 5 && !isMortar ? Math.sin((x / 16) * Math.PI * 2) * 0.14 : 0.0;
        const waterStreak = Math.sin(uA * 6 + Math.cos(vA * 2) * 0.8) * 0.03;

        hVal = isMortar ? 0.14 : clamp01(0.48 + 0.40 * bevel + fluteChannel + waterStreak + grain * 0.45);
        shade = isMortar
          ? 0.76
          : Math.max(0.86, Math.min(1.0, 0.94 + (bevel - 0.5) * 0.045 + (seed - 0.5) * 0.045 + fluteChannel * 0.22 - patina * 0.022));
        rough = isMortar ? 0.90 : Math.max(0.72, Math.min(0.90, 0.87 - 0.13 * hVal + patina * 0.025));
        // Sun-baked warm cream travertine sandstone (never cold blue-white!)
        rTint = 1.0;
        gTint = 0.985;
        bTint = 0.940;
      }

      height[y * TEX_SIZE + x] = hVal;
      aImg.data[idx] = clamp255(shade * rTint * 255);
      aImg.data[idx + 1] = clamp255(shade * gTint * 255);
      aImg.data[idx + 2] = clamp255(shade * bTint * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(hVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return finalizePbrBuffers(buf, style === "bastion_fort" ? 2.5 : 2.0, anisotropy);
}

function buildStyleMetallicMaps(style: ArchitecturalStyleId, anisotropy: number): SteampunkPbrMaps {
  const buf = allocPbrBuffers();
  if (!buf) {
    return makeFallbackMaps([236, 234, 228], 84, anisotropy);
  }

  const { aImg, bImg, rImg, height } = buf;

  for (let y = 0; y < TEX_SIZE; y++) {
    const vA = (y / TEX_SIZE) * Math.PI * 2;
    const bandH = 128;
    const ly = y % bandH;
    const panelRow = Math.floor(y / bandH);
    const isBandSeam = ly < 3 || ly >= bandH - 2;
    const isRail = ly < 16 || ly >= bandH - 16;

    for (let x = 0; x < TEX_SIZE; x++) {
      const uA = (x / TEX_SIZE) * Math.PI * 2;
      const idx = (y * TEX_SIZE + x) * 4;
      const brush = (hash2i(x, (y >> 3) + panelRow * 13) - 0.5) * 0.08;
      const patina = 0.5 + 0.5 * Math.sin(uA * 3 + Math.cos(vA * 2) * 1.3);

      // Hemispherical boiler rivets along panel bands
      let rivet = 0.0;
      if (isRail && !isBandSeam) {
        const spacing = style === "bastion_fort" ? 24 : 32;
        const ryTarget = ly < 16 ? 9 : bandH - 9;
        const rxLocal = ((x + spacing / 2) % spacing) - spacing * 0.5;
        const rDist = Math.hypot(rxLocal, ly - ryTarget);
        if (rDist < 4.4) {
          rivet = Math.sqrt(Math.max(0, 1.0 - (rDist / 4.4) * (rDist / 4.4))) * 0.36;
        } else if (rDist < 5.8) {
          rivet = -0.10;
        }
      }

      let profile = 0.65;
      let minR = 0.22;
      let maxR = 0.44;
      let rTint = 1.0;
      let gTint = 0.992;
      let bTint = 0.980;

      if (style === "bastion_fort") {
        // Heavy riveted gunmetal-bronze armor plating with bold vertical plate seams & bevels
        const plateX = x % 128;
        const isVSeam = plateX < 3 || plateX >= 125;
        profile = isVSeam ? 0.14 : isRail ? 0.80 : 0.64 + Math.sin((plateX / 128) * Math.PI) * 0.14;
        minR = 0.26;
        maxR = 0.48;
      } else if (style === "rotunda_arcade") {
        // Burnished hammered brass with classical vertical architectural fluting
        const fluteW = 32;
        const lx = (x % fluteW) / fluteW;
        const hammer = Math.sin(uA * 18 + Math.cos(vA * 16)) * 0.045;
        profile = isRail ? 0.78 : 0.38 + 0.46 * Math.pow(Math.sin(lx * Math.PI), 0.75) + hammer;
        minR = 0.20;
        maxR = 0.42;
      } else if (style === "samarra_spiral") {
        // Brushed copper & gold diagonal spiral ribbing (seamless 1:2 helix pitch)
        const diagCoord = (x + y * 0.5) % 32;
        const lx = diagCoord / 32;
        profile = isRail ? 0.78 : 0.40 + 0.44 * Math.pow(Math.sin(lx * Math.PI), 0.8);
        minR = 0.22;
        maxR = 0.44;
      } else {
        // aqueduct_conservatory: Warm aged copper-verdigris patina over gleaming cylindrical copper water-lift pipes (never electric cyan!)
        const pipeW = 42.6667;
        const lx = (x % pipeW) / pipeW;
        const pipeArc = Math.sin(lx * Math.PI);
        profile = isRail ? 0.82 : 0.28 + 0.58 * Math.pow(pipeArc, 0.7);
        minR = 0.24;
        maxR = 0.52;
        // Subtle warm olive-verdigris patina in pipe valleys, warm copper crown highlight
        const valley = 1.0 - pipeArc;
        rTint = 1.0 - valley * 0.12;
        gTint = 0.99 - valley * 0.02;
        bTint = 0.93 - valley * 0.04;
      }

      const hVal = isBandSeam ? 0.08 : clamp01(profile + rivet + brush * 0.4);
      const shade = isBandSeam
        ? 0.66
        : Math.max(0.80, Math.min(1.0, 0.86 + 0.12 * hVal + brush * 0.35 - patina * 0.035));
      const rough = isBandSeam
        ? maxR
        : Math.max(minR, Math.min(maxR, maxR - (maxR - minR) * 0.85 * hVal + patina * 0.04 - rivet * 0.12));

      height[y * TEX_SIZE + x] = hVal;
      aImg.data[idx] = clamp255(shade * rTint * 255);
      aImg.data[idx + 1] = clamp255(shade * gTint * 255);
      aImg.data[idx + 2] = clamp255(shade * bTint * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(hVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return finalizePbrBuffers(buf, 2.1, anisotropy);
}

function buildStyleGlazedMaps(style: ArchitecturalStyleId, anisotropy: number): SteampunkPbrMaps {
  const buf = allocPbrBuffers();
  if (!buf) {
    return makeFallbackMaps([242, 244, 248], 56, anisotropy);
  }

  const { aImg, bImg, rImg, height } = buf;
  const courseH = style === "aqueduct_conservatory" ? 32 : 32;
  const tileW = style === "aqueduct_conservatory" ? 32 : 64;

  for (let y = 0; y < TEX_SIZE; y++) {
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const xOff = (row % 2) * (tileW / 2);

    for (let x = 0; x < TEX_SIZE; x++) {
      const sx = (x + xOff) % TEX_SIZE;
      const col = Math.floor(sx / tileW);
      const lx = sx % tileW;
      const idx = (y * TEX_SIZE + x) * 4;

      const seed = hash2i(col * 19 + 5, row * 37 + 13);
      const edgeX = Math.min(lx, tileW - 1 - lx);
      const edgeY = Math.min(ly, courseH - 1 - ly);
      const edge = Math.min(edgeX, edgeY);
      const isMortar = edge < 2.0;

      const nx = (lx / (tileW - 1)) * 2 - 1;
      const ny = (ly / (courseH - 1)) * 2 - 1;
      const pillow = Math.max(0, 1.0 - 0.24 * (nx * nx + ny * ny));
      const bevel = isMortar ? 0.0 : edge < 5.0 ? (edge - 2.0) / 3.0 : 1.0;

      // Style-specific embossed Sumerian tile motifs + palette separation (ZERO teal on samarra_spiral!)
      let motif = 0.0;
      let rTint = 1.0;
      let gTint = 1.0;
      let bTint = 1.0;
      if (!isMortar) {
        if (style === "bastion_fort") {
          // Embossed cuneiform stepped relief bars in warm kiln-terracotta glaze
          motif = Math.abs(ny) < 0.35 && Math.abs(nx) < 0.72 ? 0.14 : 0.0;
          rTint = 1.0;
          gTint = 0.97;
          bTint = 0.93;
        } else if (style === "rotunda_arcade") {
          // Ishtar-Gate rosette medallion on every 4th course
          motif = row % 4 === 2 ? Math.cos(nx * Math.PI * 0.5) * Math.cos(ny * Math.PI * 0.5) * 0.18 : 0.0;
        } else if (style === "samarra_spiral") {
          // Warm burnt-amber ochre, terracotta-gold & deep royal-cobalt helical chevron band (ZERO teal!)
          motif = Math.sin((nx + ny) * Math.PI * 1.5) * 0.12;
          const isGoldBand = row % 4 === 1;
          rTint = isGoldBand ? 1.0 : 0.985;
          gTint = isGoldBand ? 0.945 : 0.955;
          bTint = isGoldBand ? 0.84 : 0.98;
        } else {
          // Warm aged copper-verdigris botanical lotus-wave glaze inlay over travertine mortar
          motif = Math.cos(Math.hypot(nx, ny) * Math.PI) * 0.12;
          rTint = 0.975;
          gTint = 0.995;
          bTint = 0.935;
        }
      }

      const glazeWave = Math.sin(lx * 0.2 + seed * 6.28) * Math.cos(ly * 0.25 - seed * 4.2) * 0.03;
      const hVal = isMortar ? 0.08 : clamp01(0.32 + 0.52 * bevel * pillow + motif + glazeWave);
      const shade = isMortar
        ? 0.70
        : Math.max(0.84, Math.min(1.0, 0.925 + (seed - 0.5) * 0.09 + motif * 0.28 + glazeWave * 0.4));

      const baseMinR = style === "bastion_fort" ? 0.18 : 0.14;
      const baseMaxR = style === "bastion_fort" ? 0.38 : 0.34;
      const rough = isMortar
        ? baseMaxR
        : Math.max(baseMinR, Math.min(baseMaxR - 0.04, baseMinR + (1.0 - pillow) * 0.06 + (seed - 0.5) * 0.04));

      height[y * TEX_SIZE + x] = hVal;
      aImg.data[idx] = clamp255(shade * rTint * 255);
      aImg.data[idx + 1] = clamp255(shade * gTint * 255);
      aImg.data[idx + 2] = clamp255(shade * bTint * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(hVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return finalizePbrBuffers(buf, 1.9, anisotropy);
}

function buildStyleGlassMaps(style: ArchitecturalStyleId, anisotropy: number): SteampunkPbrMaps {
  const buf = allocPbrBuffers();
  if (!buf) {
    return makeFallbackMaps([228, 224, 214], 30, anisotropy);
  }

  const { aImg, bImg, rImg, height } = buf;
  const bayW = style === "aqueduct_conservatory" ? 85.3333 : 128; // Finer conservatory muntins
  const storyH = 256;

  for (let y = 0; y < TEX_SIZE; y++) {
    const storyIdx = Math.floor(y / storyH);
    const ly = y % storyH;
    const spandrelBot = style === "aqueduct_conservatory" ? 16 : 28;
    const spandrelTop = style === "aqueduct_conservatory" ? 12 : 18;
    const isSpandrel = ly < spandrelBot || ly >= storyH - spandrelTop;
    const isTransom = Math.abs(ly - Math.floor(storyH * 0.62)) < (style === "bastion_fort" ? 5 : 3.5);

    for (let x = 0; x < TEX_SIZE; x++) {
      const bayIdx = Math.floor(x / bayW);
      const lx = x % bayW;
      const idx = (y * TEX_SIZE + x) * 4;

      const pierW = style === "bastion_fort" ? 10 : style === "aqueduct_conservatory" ? 5 : 7.5;
      const isPrimaryPier = lx < pierW || lx >= bayW - pierW;
      const isSubMullion = Math.abs(lx - bayW * 0.5) < (style === "bastion_fort" ? 4.5 : 3.0);

      // Arched clerestory crown spandrel on rotunda_arcade
      let isArchHead = false;
      if (style === "rotunda_arcade" && ly > storyH * 0.74) {
        const ax = (lx / bayW) * 2 - 1;
        const ay = (ly - storyH * 0.74) / (storyH * 0.26 - spandrelTop);
        isArchHead = ax * ax + ay * ay > 1.05;
      }

      const isFrame = isPrimaryPier || isSubMullion || isSpandrel || isTransom || isArchHead;
      const seed = hash2i(bayIdx * 23 + 7, storyIdx * 41 + 11);
      const micro = (hash2i(x * 5 + 3, y * 7 + 9) - 0.5) * 0.03;

      let rC: number;
      let gC: number;
      let bC: number;
      let hVal: number;
      let rough: number;

      if (isFrame) {
        const fBase = style === "bastion_fort" ? 0.44 : style === "aqueduct_conservatory" ? 0.48 : 0.45;
        // Aged copper-verdigris glazing bars on aqueduct_conservatory, warm bronze/iron mullions elsewhere
        rC = clamp01(fBase * (style === "aqueduct_conservatory" ? 0.86 : 1.09) + micro);
        gC = clamp01(fBase * (style === "aqueduct_conservatory" ? 0.98 : 0.95) + micro);
        bC = clamp01(fBase * (style === "aqueduct_conservatory" ? 0.80 : 0.78) + micro);
        hVal = isPrimaryPier || isSpandrel ? 0.92 : 0.78;
        rough = style === "bastion_fort" ? 0.46 : 0.40;
      } else {
        const paneU = lx / bayW;
        const paneV = clamp01((ly - spandrelBot) / Math.max(1, storyH - spandrelBot - spandrelTop));
        const warmRoom = seed > 0.35 ? 1.0 : 0.45;
        const interiorWarmth = Math.exp(-Math.pow((paneV - 0.38) / 0.36, 2)) * 0.18 * warmRoom;
        const skySheen =
          Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin((paneU * 1.4 + paneV * 0.85 + seed * 2.0) * Math.PI)), 3.0) * 0.12;

        if (style === "aqueduct_conservatory") {
          // Warm sun-filtered amber-ivory botanical conservatory skylight glass (NEVER cold modern cyan glass!)
          rC = clamp01(0.90 + skySheen * 0.65 + interiorWarmth * 0.60 + micro * 0.3);
          gC = clamp01(0.87 + skySheen * 0.62 + interiorWarmth * 0.48 + micro * 0.3);
          bC = clamp01(0.75 + skySheen * 0.45 + interiorWarmth * 0.22 + micro * 0.3);
          rough = 0.08;
        } else if (style === "samarra_spiral") {
          // Warm burnt-amber ochre & sunlit gold gallery glazing (ZERO teal!)
          rC = clamp01(0.90 + interiorWarmth * 1.15 + skySheen * 0.60 + micro * 0.3);
          gC = clamp01(0.79 + interiorWarmth * 0.78 + skySheen * 0.50 + micro * 0.3);
          bC = clamp01(0.61 + interiorWarmth * 0.28 + skySheen * 0.38 + micro * 0.3);
          rough = 0.09;
        } else {
          // Warm amber forge / clerestory glass
          rC = clamp01(0.87 + interiorWarmth * 1.15 + skySheen * 0.68 + micro * 0.3);
          gC = clamp01(0.80 + interiorWarmth * 0.82 + skySheen * 0.62 + micro * 0.3);
          bC = clamp01(0.68 + interiorWarmth * 0.35 + skySheen * 0.50 + micro * 0.3);
          rough = 0.09;
        }
        hVal = 0.18;
      }

      height[y * TEX_SIZE + x] = hVal;
      aImg.data[idx] = clamp255(rC * 255);
      aImg.data[idx + 1] = clamp255(gC * 255);
      aImg.data[idx + 2] = clamp255(bC * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(hVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return finalizePbrBuffers(buf, 1.7, anisotropy);
}

/**
 * Builds a single Sumer-Steampunk Style Material Set with 5 PBR channels
 * (`solid`, `metallic`, `glazed`, `emissive`, `glass`) and `polygonOffset` on overlays.
 */
export function createSingleSteampunkStyleMaterial(
  style: ArchitecturalStyleId,
  envMap: THREE.Texture | null,
  anisotropy = 8,
): SteampunkStyleMaterialSet {
  const safeAniso = Math.max(1, Math.min(8, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 8)));
  const solidMaps = buildStyleSolidMaps(style, safeAniso);
  const metalMaps = buildStyleMetallicMaps(style, safeAniso);
  const glazedMaps = buildStyleGlazedMaps(style, safeAniso);
  const glassMaps = buildStyleGlassMaps(style, safeAniso);

  const cfg: Record<
    ArchitecturalStyleId,
    {
      solidTintHex: number;
      solidEnv: number;
      solidMetal: number;
      metalVal: number;
      glazedMetal: number;
      emissiveHex: number;
      emissiveInt: number;
      glassOpacity: number;
    }
  > = {
    bastion_fort: {
      solidTintHex: 0xfff5e6,
      solidEnv: 0.66,
      solidMetal: 0.05,
      metalVal: 0.84,
      glazedMetal: 0.12,
      emissiveHex: 0xf59e3d,
      emissiveInt: 1.35,
      glassOpacity: 0.72,
    },
    rotunda_arcade: {
      solidTintHex: 0xffffff,
      solidEnv: 0.56,
      solidMetal: 0.04,
      metalVal: 0.88,
      glazedMetal: 0.14,
      emissiveHex: 0xffc864,
      emissiveInt: 1.25,
      glassOpacity: 0.68,
    },
    samarra_spiral: {
      solidTintHex: 0xfff8eb,
      solidEnv: 0.56,
      solidMetal: 0.04,
      metalVal: 0.86,
      glazedMetal: 0.14,
      emissiveHex: 0xf59e2d,
      emissiveInt: 1.32,
      glassOpacity: 0.66,
    },
    aqueduct_conservatory: {
      solidTintHex: 0xfff8ec,
      solidEnv: 0.58,
      solidMetal: 0.03,
      metalVal: 0.78,
      glazedMetal: 0.12,
      emissiveHex: 0xffd98a,
      emissiveInt: 1.18,
      glassOpacity: 0.58,
    },
  };
  const c = cfg[style];

  const solid = new THREE.MeshStandardMaterial({
    color: new THREE.Color(c.solidTintHex),
    vertexColors: true,
    map: solidMaps.albedo,
    normalMap: solidMaps.normal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    bumpMap: solidMaps.bump,
    bumpScale: 0.24,
    roughnessMap: solidMaps.roughness,
    roughness: 1.0,
    metalness: c.solidMetal,
    envMap,
    envMapIntensity: c.solidEnv,
  });

  const metallic = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    vertexColors: true,
    map: metalMaps.albedo,
    normalMap: metalMaps.normal,
    normalScale: new THREE.Vector2(0.82, 0.82),
    bumpMap: metalMaps.bump,
    bumpScale: 0.20,
    roughnessMap: metalMaps.roughness,
    roughness: 1.0,
    metalness: c.metalVal,
    envMap,
    envMapIntensity: 1.15,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const glazed = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    vertexColors: true,
    map: glazedMaps.albedo,
    normalMap: glazedMaps.normal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    bumpMap: glazedMaps.bump,
    bumpScale: 0.22,
    roughnessMap: glazedMaps.roughness,
    roughness: 1.0,
    metalness: c.glazedMetal,
    envMap,
    envMapIntensity: 1.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const emissive = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    vertexColors: true,
    emissive: new THREE.Color(c.emissiveHex),
    emissiveIntensity: c.emissiveInt,
    roughness: 0.35,
    metalness: 0.12,
    envMap,
    envMapIntensity: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffffff),
    vertexColors: true,
    map: glassMaps.albedo,
    normalMap: glassMaps.normal,
    normalScale: new THREE.Vector2(0.62, 0.62),
    bumpMap: glassMaps.bump,
    bumpScale: 0.16,
    roughnessMap: glassMaps.roughness,
    roughness: 1.0,
    metalness: 0.24,
    transparent: true,
    opacity: c.glassOpacity,
    depthWrite: true,
    envMap,
    envMapIntensity: 1.25,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
  });

  const all = [solid, metallic, glazed, emissive, glass] as const;

  return {
    style,
    solid,
    metallic,
    glazed,
    emissive,
    glass,
    all,
    dispose: () => {
      solidMaps.dispose();
      metalMaps.dispose();
      glazedMaps.dispose();
      glassMaps.dispose();
      for (let i = 0; i < all.length; i++) {
        all[i]!.dispose();
      }
    },
  };
}

/**
 * Builds all 4 Sumer-Steampunk Style Material Sets (`bastion_fort`, `rotunda_arcade`,
 * `samarra_spiral`, `aqueduct_conservatory`) with 5 PBR channels each (`solid`, `metallic`,
 * `glazed`, `emissive`, `glass`) and `polygonOffset` on all overlay channels for zero Z-fighting!
 */
export function createSteampunkStyleMaterials(
  envMap: THREE.Texture | null,
  anisotropy = 8,
): Record<ArchitecturalStyleId, SteampunkStyleMaterialSet> {
  return {
    bastion_fort: createSingleSteampunkStyleMaterial("bastion_fort", envMap, anisotropy),
    rotunda_arcade: createSingleSteampunkStyleMaterial("rotunda_arcade", envMap, anisotropy),
    samarra_spiral: createSingleSteampunkStyleMaterial("samarra_spiral", envMap, anisotropy),
    aqueduct_conservatory: createSingleSteampunkStyleMaterial("aqueduct_conservatory", envMap, anisotropy),
  };
}

// =============================================================================
// PART 2: 4 DISTINCT SUMER-STEAMPUNK ROAD APPEARANCE PBR SETS
// =============================================================================

function buildRoadSurfaceMaps(id: ConcreteRoadAppearanceId, isCurb: boolean, anisotropy: number): SteampunkPbrMaps {
  const buf = allocPbrBuffers();
  if (!buf) {
    const fb: Record<ConcreteRoadAppearanceId, readonly [number, number, number]> = {
      earth_cobble: [205, 185, 152],
      travertine_avenue: [210, 192, 160],
      basalt_bastion: [92, 88, 84],
      lapis_tramway: [198, 182, 152],
    };
    return makeFallbackMaps(fb[id], isCurb ? 198 : 186, anisotropy);
  }

  const { aImg, bImg, rImg, height } = buf;

  for (let y = 0; y < TEX_SIZE; y++) {
    const vA = (y / TEX_SIZE) * Math.PI * 2;
    for (let x = 0; x < TEX_SIZE; x++) {
      const uA = (x / TEX_SIZE) * Math.PI * 2;
      const idx = (y * TEX_SIZE + x) * 4;
      const grit = (hash2i(x * 3 + 5, y * 7 + 13) - 0.5) * 0.10;
      const wear = Math.sin(uA * 2 + Math.cos(vA * 3) * 1.1) * 0.05;

      let rC = 196;
      let gC = 180;
      let bC = 152;
      let hVal = 0.65;
      let rough = 0.80;

      if (id === "earth_cobble") {
        // Clean, sunlit warm Mediterranean sandy-buff packed earth (#cdb998) & smooth worn pale limestone country road (Caesar III / Anno 1800 charm!)
        if (isCurb) {
          // Neat pale worn dressed limestone country edge kerbstones with soft warm buff-sand joints
          const slab = 64;
          const row = Math.floor(y / slab);
          const sx = (x + (row % 2) * 32) % TEX_SIZE;
          const col = Math.floor(sx / slab);
          const lx = sx % slab;
          const ly = y % slab;
          const edge = Math.min(lx, slab - 1 - lx, ly, slab - 1 - ly);
          const isSandJoint = edge < 2.6;
          const bevel = isSandJoint ? 0.0 : edge < 7.0 ? (edge - 2.6) / 4.4 : 1.0;
          const seed = hash2i(col * 29 + row * 13, row * 37 + 5);
          const softGrain = (hash2i(x >> 1, y >> 1) - 0.5) * 0.045;
          hVal = isSandJoint ? 0.34 + softGrain : clamp01(0.56 + 0.30 * bevel + softGrain);
          if (isSandJoint) {
            rC = 196 + softGrain * 60;
            gC = 176 + softGrain * 52;
            bC = 142 + softGrain * 42;
            rough = 0.90;
          } else {
            const t = (seed - 0.5) * 14 + wear * 55;
            const bMul = 0.92 + 0.08 * bevel;
            rC = (224 + t) * bMul;
            gC = (210 + t * 0.94) * bMul;
            bC = (182 + t * 0.84) * bMul;
            rough = clamp01(0.80 - bevel * 0.10 + softGrain * 0.2);
          }
        } else {
          // Isotropic sunlit warm Mediterranean sandy-buff packed earth (#cdb998) & worn pale limestone flagstones
          // (True Voronoi polygonal flagstones with wide drifted-sand joints; zero stripes, zero circular polka dots!)
          const softDriftA = Math.sin(uA * 2 + 0.4) * Math.cos(vA * 2 - 0.7);
          const softDriftB = Math.cos(uA * 3 - 1.1) * Math.sin(vA * 3 + 0.5);
          const softDriftC = Math.sin(uA * 4 + 1.3) * Math.sin(vA * 2 + 0.9);
          const driftField = clamp01(0.5 + softDriftA * 0.28 + softDriftB * 0.18 + softDriftC * 0.12);
          const fineSand = (hash2i(x * 3 + 7, y * 5 + 11) - 0.5) * 0.044;
          const microDust = (hash2i((x >> 1) * 13 + 5, (y >> 1) * 17 + 3) - 0.5) * 0.036;
          const smoothUndul = (driftField - 0.5) * 10.0;

          // Base sunlit warm Mediterranean sandy-buff packed earth (#cdb998 -> 205, 185, 152)
          const sandR = 204 + smoothUndul + (fineSand + microDust) * 68;
          const sandG = 184 + smoothUndul * 0.92 + (fineSand + microDust) * 60;
          const sandB = 151 + smoothUndul * 0.80 + (fineSand + microDust) * 48;

          // Seamless 12×12 toroidal Voronoi polygonal pale limestone country flagstones embedded in sandy buff earth
          const gridN = 12;
          const cellSize = TEX_SIZE / gridN;
          const gx0 = Math.floor(x / cellSize);
          const gy0 = Math.floor(y / cellSize);
          let minD1 = 999;
          let minD2 = 999;
          let bestSeed = 0;
          let bestHeight = 0;
          for (let oy = -1; oy <= 1; oy++) {
            const cy = (gy0 + oy + gridN) % gridN;
            for (let ox = -1; ox <= 1; ox++) {
              const cx = (gx0 + ox + gridN) % gridN;
              const jx = (hash2i(cx + 37, cy + 53) - 0.5) * 0.62;
              const jy = (hash2i(cx + 113, cy + 179) - 0.5) * 0.62;
              const px = (gx0 + ox + 0.5 + jx) * cellSize;
              const py = (gy0 + oy + 0.5 + jy) * cellSize;
              const d = Math.hypot(x - px, y - py) / cellSize;
              if (d < minD1) {
                minD2 = minD1;
                minD1 = d;
                bestSeed = hash2i(cx + 251, cy + 389);
                bestHeight = hash2i(cx + 503, cy + 617);
              } else if (d < minD2) {
                minD2 = d;
              }
            }
          }

          // Polygonal limestone flagstone mask with soft sandy-earth mortar joints (no circular blob clipping!)
          const vorEdge = minD2 - minD1;
          const jointW = 0.095 + driftField * 0.055; // Sand drifts softly wider across joints in sunlit patches
          const flagMask = clamp01((vorEdge - jointW) / 0.095);
          // Smooth stone visibility: worn pale limestone stones peek naturally through packed sandy earth
          const stoneExpose = clamp01(0.28 + (1.0 - driftField) * 0.50 + (bestHeight - 0.5) * 0.24);
          const blend = flagMask * stoneExpose;

          // Pale sunlit worn limestone face (#ded0b6..#d3c2a4), subtle bevel dome toward center
          const tone = (bestSeed - 0.5) * 16;
          const faceDoming = clamp01(0.95 + flagMask * 0.05);
          const stR = (224 + tone + fineSand * 46) * faceDoming;
          const stG = (210 + tone * 0.94 + fineSand * 42) * faceDoming;
          const stB = (182 + tone * 0.84 + fineSand * 36) * faceDoming;

          rC = sandR * (1 - blend) + stR * blend;
          gC = sandG * (1 - blend) + stG * blend;
          bC = sandB * (1 - blend) + stB * blend;
          hVal = clamp01(0.40 + 0.34 * blend + smoothUndul * 0.005 + fineSand * 0.35);
          rough = clamp01(0.91 - 0.13 * blend + microDust * 0.2);
        }
      } else if (id === "travertine_avenue") {
        // Bright warm cream herringbone travertine pavers with crisp terracotta curb border strips
        if (isCurb) {
          const slab = 64;
          const row = Math.floor(y / slab);
          const sx = (x + (row % 2) * 32) % TEX_SIZE;
          const col = Math.floor(sx / slab);
          const lx = sx % slab;
          const ly = y % slab;
          const edge = Math.min(lx, slab - 1 - lx, ly, slab - 1 - ly);
          const isGrout = edge < 2.2;
          const isTerraStrip = ly >= 6 && ly <= 14;
          const bevel = isGrout ? 0.35 : edge < 5.0 ? 0.82 : 1.0;
          const seed = hash2i(col * 23 + row * 11, row * 37 + 3);
          hVal = isGrout ? 0.18 : clamp01(0.58 + 0.32 * bevel + grit * 0.4);
          if (isGrout) {
            rC = 156 + grit * 55;
            gC = 140 + grit * 50;
            bC = 112 + grit * 42;
            rough = 0.92;
          } else if (isTerraStrip) {
            rC = 178 + (seed - 0.5) * 16;
            gC = 96 + (seed - 0.5) * 12;
            bC = 64 + (seed - 0.5) * 10;
            rough = 0.78;
          } else {
            const t = (seed - 0.5) * 18 + wear * 80;
            rC = (232 + t) * (0.87 + 0.13 * bevel);
            gC = (216 + t * 0.92) * (0.87 + 0.13 * bevel);
            bC = (182 + t * 0.78) * (0.87 + 0.13 * bevel);
            rough = clamp01(0.74 - bevel * 0.14 + grit * 0.2);
          }
        } else {
          // Bright sunlit cream travertine herringbone pavers (reads crisp pale cream from aerial zoom!)
          const unit = 32;
          const gx = Math.floor(x / unit);
          const gy = Math.floor(y / unit);
          const diag = (gx + gy) & 1;
          const brickIdX = diag === 0 ? gx : gx - 1;
          const brickIdY = gy;
          const lx = diag === 0 ? x % (unit * 2) : x % unit;
          const ly = diag === 0 ? y % unit : y % (unit * 2);
          const maxX = diag === 0 ? unit * 2 : unit;
          const maxY = diag === 0 ? unit : unit * 2;
          const edge = Math.min(lx, maxX - 1 - lx, ly, maxY - 1 - ly);
          const isGrout = edge < 2.0;
          const bevel = isGrout ? 0.0 : edge < 4.5 ? (edge - 2.0) / 2.5 : 1.0;
          const seed = hash2i(brickIdX * 29 + diag * 7, brickIdY * 43 + 11);
          hVal = isGrout ? 0.16 : clamp01(0.54 + 0.36 * bevel + grit * 0.45);
          if (isGrout) {
            rC = 152 + grit * 58;
            gC = 136 + grit * 52;
            bC = 108 + grit * 42;
            rough = 0.90;
          } else {
            const t = (seed - 0.5) * 22 + wear * 75;
            rC = (228 + t) * (0.85 + 0.15 * bevel);
            gC = (212 + t * 0.92) * (0.85 + 0.15 * bevel);
            bC = (178 + t * 0.78) * (0.85 + 0.15 * bevel);
            rough = clamp01(0.72 - bevel * 0.16 + grit * 0.2);
          }
        }
      } else if (id === "basalt_bastion") {
        // Warm charcoal-bronze volcanic basalt flagstones (~22% lighter & warmer!) inlaid with bold riveted gleaming bronze cross-joints!
        const courseH = 64;
        const blockW = 96;
        const row = Math.floor(y / courseH);
        const ly = y % courseH;
        const sx = (x + (row % 2) * 48) % TEX_SIZE;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const seed = hash2i(col * 37 + row * 19, row * 23 + 5);

        // Crisp riveted gleaming bronze cross-joints (horizontal expansion band at y=256 AND cross-strip at x=256 so basalt roads pop at aerial zoom!)
        const distHStrip = Math.abs(y - 256);
        const distVStrip = Math.abs(x - 256);
        const isBronzeStrip = !isCurb && (distHStrip < 12 || distVStrip < 9);
        if (isBronzeStrip) {
          const isHoriz = distHStrip < 12;
          const stripEdge = isHoriz ? 12 - distHStrip : 9 - distVStrip;
          const rx = isHoriz ? ((x + 16) % 32) - 16 : x - 256;
          const ry = isHoriz ? y - 256 : ((y + 16) % 32) - 16;
          const rDist = Math.hypot(rx, ry);
          const rivet = rDist < 4.2 ? Math.sqrt(Math.max(0, 1 - (rDist / 4.2) * (rDist / 4.2))) * 0.36 : 0.0;
          const bevel = stripEdge < 2.4 ? 0.72 : 1.0;
          hVal = clamp01(0.72 * bevel + rivet + grit * 0.25);
          rC = (206 + rivet * 42) * bevel;
          gC = (158 + rivet * 34) * bevel;
          bC = (84 + rivet * 22) * bevel;
          rough = clamp01(0.28 - rivet * 0.10 + grit * 0.14);
        } else {
          const edge = Math.min(lx, blockW - 1 - lx, ly, courseH - 1 - ly);
          const isMortar = edge < 2.4;
          const bevel = isMortar ? 0.0 : edge < 5.5 ? (edge - 2.4) / 3.1 : 1.0;
          const pit = hash2i(x >> 1, y >> 1) > 0.965 ? -0.16 : 0.0;
          hVal = isMortar ? 0.14 : clamp01(0.48 + 0.40 * bevel + grit * 0.55 + pit);
          if (isMortar) {
            rC = 82 + grit * 40;
            gC = 74 + grit * 36;
            bC = 64 + grit * 32;
            rough = 0.90;
          } else {
            // Lightened ~22% toward sunlit warm charcoal-bronze sandstone (never grim/black!)
            const base = isCurb ? 148 : 114;
            const t = (seed - 0.5) * 22 + wear * 65;
            rC = (base + t + 10) * (0.84 + 0.16 * bevel);
            gC = (base + t + 3) * (0.84 + 0.16 * bevel);
            bC = (base + t - 8) * (0.84 + 0.16 * bevel);
            rough = clamp01(0.68 - bevel * 0.14 + grit * 0.20);
          }
        }
      } else {
        // lapis_tramway: Dressed sandstone flanks + BOLD vivid cobalt-lapis mosaic median + crisp gleaming brass tram rails & stone sleepers!
        const uNorm = x / TEX_SIZE;
        if (isCurb) {
          const slab = 64;
          const row = Math.floor(y / slab);
          const lx = x % slab;
          const ly = y % slab;
          const edge = Math.min(lx, slab - 1 - lx, ly, slab - 1 - ly);
          const isGrout = edge < 2.0;
          const isLapisBorder = ly >= 8 && ly <= 22;
          const seed = hash2i(Math.floor(x / slab) * 19 + row * 7, row * 31 + 3);
          hVal = isGrout ? 0.16 : clamp01(0.62 + (isLapisBorder ? 0.14 : 0.0) + grit * 0.4);
          if (isGrout) {
            rC = 144;
            gC = 130;
            bC = 104;
            rough = 0.90;
          } else if (isLapisBorder) {
            // Deep royal Babylonian lapis (#1f4678 .. #28538a) harmonizing with Original ERiDU Castle & Guild Halls
            const tile = (x % 16) < 2 ? 0.78 : 1.0;
            rC = 34 * tile;
            gC = 74 * tile;
            bC = 126 * tile;
            rough = 0.24;
          } else {
            const t = (seed - 0.5) * 18;
            rC = 216 + t;
            gC = 198 + t * 0.92;
            bC = 166 + t * 0.8;
            rough = 0.74;
          }
        } else {
          // Wider vivid cobalt-lapis mosaic center strip (u = 0.40..0.60) + twin bright brass steam-tram rails (u = 0.27 & 0.73)
          const distRailL = Math.abs(uNorm - 0.27);
          const distRailR = Math.abs(uNorm - 0.73);
          const minRailDist = Math.min(distRailL, distRailR);
          const isBrassRail = minRailDist < 0.026;
          const isRailSlot = !isBrassRail && minRailDist < 0.040;
          const isLapisCenter = Math.abs(uNorm - 0.5) < 0.105;
          const isSleeperZone = uNorm > 0.22 && uNorm < 0.78;

          if (isBrassRail) {
            const crown = 1.0 - minRailDist / 0.026;
            hVal = clamp01(0.86 + 0.14 * crown);
            rC = 238 + crown * 17;
            gC = 196 + crown * 20;
            bC = 102 + crown * 18;
            rough = clamp01(0.16 - crown * 0.06);
          } else if (isRailSlot) {
            hVal = 0.08;
            rC = 50;
            gC = 44;
            bC = 38;
            rough = 0.88;
          } else if (isLapisCenter) {
            // Vivid glazed Ishtar cobalt-lapis mosaic center median framed by burnished gold inlay
            const tile = 16;
            const tx = x % tile;
            const ty = y % tile;
            const tEdge = Math.min(tx, tile - 1 - tx, ty, tile - 1 - ty);
            const isGrout = tEdge < 1.5;
            const tSeed = hash2i(Math.floor(x / tile) * 13, Math.floor(y / tile) * 29);
            const isGoldBorder = Math.abs(Math.abs(uNorm - 0.5) - 0.096) < 0.011;
            hVal = isGrout ? 0.20 : 0.78;
            if (isGoldBorder) {
              rC = 216;
              gC = 174;
              bC = 90;
              rough = 0.26;
            } else if (isGrout) {
              rC = 136;
              gC = 128;
              bC = 114;
              rough = 0.86;
            } else {
              // Deep royal Babylonian lapis lazuli (#1f4678 .. #28538a) with delicate warm pyrite mineral shimmer
              const v = 0.88 + tSeed * 0.24;
              const isPyrite = hash2i(x * 7 + 3, y * 13 + 5) > 0.985;
              rC = isPyrite ? 172 : 34 * v;
              gC = isPyrite ? 148 : 74 * v;
              bC = isPyrite ? 92 : 128 * v;
              rough = 0.22;
            }
          } else {
            // Dressed sandstone flanks + transverse carved granite tram sleepers across the track bed
            const rowH = isSleeperZone ? 32 : 64;
            const blockW = isSleeperZone ? 128 : 64;
            const row = Math.floor(y / rowH);
            const sx = (x + (isSleeperZone ? 0 : (row % 2) * 32)) % TEX_SIZE;
            const col = Math.floor(sx / blockW);
            const lx = sx % blockW;
            const ly = y % rowH;
            const edge = Math.min(lx, blockW - 1 - lx, ly, rowH - 1 - ly);
            const isGrout = edge < 2.0;
            const bevel = isGrout ? 0.0 : edge < 4.5 ? (edge - 2.0) / 2.5 : 1.0;
            const seed = hash2i(col * 23 + row * 17, row * 41 + 7);
            hVal = isGrout ? 0.16 : clamp01(0.50 + 0.38 * bevel + grit * 0.45);
            if (isGrout) {
              rC = 138;
              gC = 124;
              bC = 98;
              rough = 0.90;
            } else if (isSleeperZone && row % 2 === 0) {
              const t = (seed - 0.5) * 16;
              rC = (166 + t) * (0.84 + 0.16 * bevel);
              gC = (154 + t * 0.94) * (0.84 + 0.16 * bevel);
              bC = (134 + t * 0.85) * (0.84 + 0.16 * bevel);
              rough = 0.78;
            } else {
              const t = (seed - 0.5) * 22 + wear * 75;
              rC = (208 + t) * (0.84 + 0.16 * bevel);
              gC = (192 + t * 0.92) * (0.84 + 0.16 * bevel);
              bC = (160 + t * 0.80) * (0.84 + 0.16 * bevel);
              rough = clamp01(0.72 - bevel * 0.14 + grit * 0.18);
            }
          }
        }
      }

      height[y * TEX_SIZE + x] = hVal;
      aImg.data[idx] = clamp255(rC);
      aImg.data[idx + 1] = clamp255(gC);
      aImg.data[idx + 2] = clamp255(bC);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(hVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return finalizePbrBuffers(buf, id === "earth_cobble" ? 1.45 : 1.85, anisotropy);
}

const ROAD_APPEARANCE_CONFIGS: Record<
  ConcreteRoadAppearanceId,
  {
    roadRoughness: number;
    roadMetalness: number;
    roadNormalScale: number;
    curbColorHex: number;
    highwayTrim: RoadAppearanceTextureSet["highwayTrim"];
  }
> = {
  earth_cobble: {
    roadRoughness: 0.88,
    roadMetalness: 0.02,
    roadNormalScale: 0.64,
    curbColorHex: 0xe8dcc6,
    highwayTrim: {
      basaltHex: 0xbda886,
      bronzeHex: 0xcab695,
      dividerHex: 0xc4b08e,
      kerbHex: 0xe2d6be,
      railTrackStrength: 0.0,
    },
  },
  travertine_avenue: {
    roadRoughness: 0.72,
    roadMetalness: 0.04,
    roadNormalScale: 0.84,
    curbColorHex: 0xefe2c6,
    highwayTrim: {
      basaltHex: 0xa65638,
      bronzeHex: 0xc99a4a,
      dividerHex: 0xa28868,
      kerbHex: 0xeadcc0,
      railTrackStrength: 0.0,
    },
  },
  basalt_bastion: {
    roadRoughness: 0.66,
    roadMetalness: 0.15,
    roadNormalScale: 0.94,
    curbColorHex: 0xd4c6b0,
    highwayTrim: {
      basaltHex: 0x5c5349,
      bronzeHex: 0xd99c46,
      dividerHex: 0xc48b3e,
      kerbHex: 0xa89a86,
      railTrackStrength: 0.0,
    },
  },
  lapis_tramway: {
    roadRoughness: 0.66,
    roadMetalness: 0.11,
    roadNormalScale: 0.86,
    curbColorHex: 0xeae0c8,
    highwayTrim: {
      basaltHex: 0x1f4678,
      bronzeHex: 0xd9aa4c,
      dividerHex: 0x28538a,
      kerbHex: 0xe2d6be,
      railTrackStrength: 1.0,
    },
  },
};

/** Builds a single Sumer-Steampunk road appearance PBR texture set on demand. */
export function createSingleRoadAppearanceTextureSet(
  id: ConcreteRoadAppearanceId,
  anisotropy = 8,
): RoadAppearanceTextureSet {
  const safeAniso = Math.max(1, Math.min(8, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 8)));
  const c = ROAD_APPEARANCE_CONFIGS[id];
  const road = buildRoadSurfaceMaps(id, false, safeAniso);
  const curb = buildRoadSurfaceMaps(id, true, safeAniso);
  return {
    id,
    road,
    curb,
    roadRoughness: c.roadRoughness,
    roadMetalness: c.roadMetalness,
    roadNormalScale: c.roadNormalScale,
    curbColorHex: c.curbColorHex,
    highwayTrim: c.highwayTrim,
    dispose: () => {
      road.dispose();
      curb.dispose();
    },
  };
}

/** Builds all 4 distinct Sumer-Steampunk road appearance PBR texture sets (`earth_cobble`, `travertine_avenue`, `basalt_bastion`, `lapis_tramway`). */
export function createRoadAppearanceTextureSets(
  anisotropy = 8,
): Record<ConcreteRoadAppearanceId, RoadAppearanceTextureSet> {
  return {
    earth_cobble: createSingleRoadAppearanceTextureSet("earth_cobble", anisotropy),
    travertine_avenue: createSingleRoadAppearanceTextureSet("travertine_avenue", anisotropy),
    basalt_bastion: createSingleRoadAppearanceTextureSet("basalt_bastion", anisotropy),
    lapis_tramway: createSingleRoadAppearanceTextureSet("lapis_tramway", anisotropy),
  };
}

/** Builds a polished brushed-brass PBR map set for 3D steam-tram rails (`roadRailMat`). */
export function createPolishedBrassRailMaps(anisotropy = 8): SteampunkPbrMaps {
  const safeAniso = Math.max(1, Math.min(8, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 8)));
  const buf = allocPbrBuffers();
  if (!buf) {
    return makeFallbackMaps([228, 188, 104], 52, safeAniso);
  }
  const { aImg, bImg, rImg, height } = buf;
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = (y * TEX_SIZE + x) * 4;
      // Longitudinal wheel-polished brass rail crown sheen with fine rolling streaks
      const streak = (hash2i(x >> 2, y) - 0.5) * 0.08;
      const joint = (y % 128) < 2 ? -0.25 : 0.0;
      const crown = Math.sin((x / TEX_SIZE) * Math.PI);
      const hVal = clamp01(0.55 + 0.34 * crown + streak * 0.5 + joint);
      const shade = clamp01(0.86 + 0.14 * crown + streak * 0.4 + joint * 0.4);
      const rough = clamp01(0.24 - 0.10 * crown + (joint < 0 ? 0.25 : 0.0));

      height[y * TEX_SIZE + x] = hVal;
      aImg.data[idx] = clamp255(234 * shade);
      aImg.data[idx + 1] = clamp255(192 * shade);
      aImg.data[idx + 2] = clamp255(104 * shade);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(hVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }
  return finalizePbrBuffers(buf, 1.4, safeAniso);
}
