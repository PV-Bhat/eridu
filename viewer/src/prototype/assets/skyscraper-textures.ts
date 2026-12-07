/**
 * OpenEridu — Procedural Cyber-Sumer Skyscraper PBR Texture Suite & Triplanar Box-Projected UVs
 *
 * Generates seamless, cached, ref-counted 512×512 procedural PBR maps (`map` in sRGB,
 * linear `bumpMap` & `roughnessMap`, `RepeatWrapping`, anisotropic filtering) matching
 * ERiDU's carved Mesopotamian / Mediterranean material language (`materials.ts`):
 *   1. `solid`    — Carved Ashlar Masonry (neutral-white modulated 0.84..1.00 albedo so
 *                   vertex colors tint cleanly into travertine, sandstone, terracotta, or
 *                   kiln basalt; running-bond dressed blocks, dark mortar, carved frieze band).
 *   2. `metallic` — Fluted Hammered Metal (vertical classical architectural fluting, bronze
 *                   riveted panel seams, brushed grain & patina micro-variation).
 *   3. `glazed`   — Ishtar-Gate Glazed Ceramic Tile (staggered Babylonian glazed brick courses,
 *                   pillowed beveled edges, matte recessed mortar, kiln-glaze highlight sheen).
 *   4. `glass`    — Bronze-Mullioned Architectural Glazing (rhythmic vertical mullions, floor
 *                   spandrel bands, warm recessed interior depth hints — never flat cellophane).
 *
 * Also exports `applyBoxProjectedUVs(geometry, tileMeters?)` for distortion-free architectural
 * UVs across any ArchCode / `MeshComposer` geometry (boxes, cylinders, cones, domes, arches,
 * lofts, extrusions). Safe in Node/Vitest headless runs via automatic 1×1 `DataTexture` fallback.
 */

import * as THREE from "three";

export interface SkyscraperPbrChannel {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpScale: number;
}

export interface SkyscraperPbrTextureSet {
  solid: SkyscraperPbrChannel;
  metallic: SkyscraperPbrChannel;
  glazed: SkyscraperPbrChannel;
  glass: SkyscraperPbrChannel;
  dispose: () => void;
}

const TEX_SIZE = 512;

interface ChannelCanvasResult {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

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

function configureTexture(
  tex: THREE.Texture,
  isSrgb: boolean,
  anisotropy: number,
): THREE.Texture {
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

function makeFallbackChannel(
  albedoRgb: readonly [number, number, number],
  roughnessByte: number,
  anisotropy: number,
): ChannelCanvasResult {
  const aData = new Uint8Array([albedoRgb[0], albedoRgb[1], albedoRgb[2], 255]);
  const bData = new Uint8Array([128, 128, 128, 255]);
  const rData = new Uint8Array([roughnessByte, roughnessByte, roughnessByte, 255]);
  const map = configureTexture(new THREE.DataTexture(aData, 1, 1, THREE.RGBAFormat), true, anisotropy);
  const bumpMap = configureTexture(new THREE.DataTexture(bData, 1, 1, THREE.RGBAFormat), false, anisotropy);
  const roughnessMap = configureTexture(new THREE.DataTexture(rData, 1, 1, THREE.RGBAFormat), false, anisotropy);
  return { map, bumpMap, roughnessMap };
}

function createCanvasTriple():
  | {
      aCanvas: HTMLCanvasElement;
      aCtx: CanvasRenderingContext2D;
      aImg: ImageData;
      bCanvas: HTMLCanvasElement;
      bCtx: CanvasRenderingContext2D;
      bImg: ImageData;
      rCanvas: HTMLCanvasElement;
      rCtx: CanvasRenderingContext2D;
      rImg: ImageData;
    }
  | null {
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
    };
  } catch {
    return null;
  }
}

function finalizeCanvasTriple(
  triple: NonNullable<ReturnType<typeof createCanvasTriple>>,
  anisotropy: number,
): ChannelCanvasResult {
  triple.aCtx.putImageData(triple.aImg, 0, 0);
  triple.bCtx.putImageData(triple.bImg, 0, 0);
  triple.rCtx.putImageData(triple.rImg, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(triple.aCanvas), true, anisotropy),
    bumpMap: configureTexture(new THREE.CanvasTexture(triple.bCanvas), false, anisotropy),
    roughnessMap: configureTexture(new THREE.CanvasTexture(triple.rCanvas), false, anisotropy),
  };
}

/**
 * 1. Carved Ashlar Masonry (`solid` channel):
 *    Neutral-white modulated albedo (`0.84..1.00`) so vertex colors tint accurately into
 *    travertine, sandstone, fired terracotta, or kiln basalt without washing out; running-bond
 *    dressed stone blocks, recessed dark mortar joints, carved Mesopotamian dentil frieze band,
 *    diagonal mason chisel tooling, travertine mineral pores, and weathered patina.
 */
function buildCarvedAshlarChannel(anisotropy: number): SkyscraperPbrChannel {
  const triple = createCanvasTriple();
  if (!triple) {
    return { ...makeFallbackChannel([242, 240, 236], 210, anisotropy), bumpScale: 0.32 };
  }

  const courseH = 64; // 8 dressed ashlar courses per 512px tile
  const blockW = 128; // 4 wide dressed stone blocks per course
  const { aImg, bImg, rImg } = triple;

  for (let y = 0; y < TEX_SIZE; y++) {
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const isFriezeBand = row === 3; // Carved Sumerian string-course relief frieze
    const xOff = (row % 2) * (blockW / 2);
    const vAngle = (y / TEX_SIZE) * Math.PI * 2;

    for (let x = 0; x < TEX_SIZE; x++) {
      const sx = (x + xOff) % TEX_SIZE;
      const col = Math.floor(sx / blockW);
      const lx = sx % blockW;
      const uAngle = (x / TEX_SIZE) * Math.PI * 2;

      const blockSeed = hash2i(col + row * 13, row * 29 + 7);
      const wobble = (hash2i(x >> 1, y >> 1) - 0.5) * 1.4;
      const edgeX = Math.min(lx, blockW - 1 - lx);
      const edgeY = Math.min(ly, courseH - 1 - ly);
      const edge = Math.min(edgeX, edgeY) + wobble;

      const isMortar = edge < 2.2;
      const bevelT = isMortar ? 0.0 : edge < 6.0 ? (edge - 2.2) / 3.8 : 1.0;

      // Carved Mesopotamian stepped-dentil & chevron relief groove along frieze course
      let friezeCarve = 0.0;
      if (isFriezeBand && !isMortar) {
        if (ly >= 10 && ly <= 15) {
          friezeCarve = -0.32;
        } else if (ly >= courseH - 16 && ly <= courseH - 11) {
          friezeCarve = -0.32;
        } else if (ly > 18 && ly < courseH - 19) {
          const dentilX = (x % 32) / 32;
          const isRecessedDentil = dentilX > 0.58;
          const innerY = Math.abs(ly - courseH * 0.5) / 13;
          friezeCarve = isRecessedDentil ? -0.26 * (1.0 - innerY * 0.25) : 0.14;
        }
      }

      // Subtle diagonal mason chisel marks + sedimentary mineral veining + fine stone pores
      const chisel = Math.sin((lx + ly * 0.42) * 0.68 + blockSeed * 6.28) * 0.032;
      const vein =
        Math.sin(uAngle * 2 + Math.cos(vAngle * 3) * 1.15) * 0.045 +
        Math.cos(vAngle * 4 - Math.sin(uAngle * 2) * 0.85) * 0.025;
      const fineGrain = (hash2i(x * 3 + 11, y * 5 + 17) - 0.5) * 0.085;
      const pore = hash2i(Math.floor(x / 3) + row * 19, Math.floor(y / 2) + col * 23) > 0.972 ? -0.20 : 0.0;

      // Slow seamless weathering patina across courses
      const patina = 0.5 + 0.5 * Math.sin(uAngle * 2 - vAngle * 2 + Math.cos(uAngle * 3 + vAngle));

      const heightVal = isMortar
        ? clamp01(0.10 + fineGrain * 0.4)
        : clamp01(0.42 + 0.44 * bevelT + friezeCarve * 0.42 + chisel + vein + fineGrain * 0.65 + pore);

      // Neutral-white modulated albedo (`0.84..1.00` on faces, `0.70..0.77` inside recessed mortar seams)
      let albedoShade: number;
      if (isMortar) {
        albedoShade = clamp01(0.72 + fineGrain * 0.35);
      } else {
        const blockVar = (blockSeed - 0.5) * 0.065;
        const reliefShadow = friezeCarve < 0 ? friezeCarve * 0.26 : friezeCarve * 0.12;
        albedoShade = Math.max(
          0.84,
          Math.min(1.0, 0.915 + (bevelT - 0.5) * 0.055 + blockVar + reliefShadow + fineGrain * 0.25 + pore * 0.22 - patina * 0.028),
        );
      }

      // Roughness `0.72..0.92` (mortar & pores rougher, honed ashlar faces slightly smoother)
      const roughVal = isMortar
        ? 0.92
        : clamp01(0.90 - 0.16 * heightVal + patina * 0.03 + (pore < 0 ? 0.06 : 0.0));
      const clampedRough = Math.max(0.72, Math.min(0.92, roughVal));

      const idx = (y * TEX_SIZE + x) * 4;
      // Ultra-subtle warm neutral-white so both light travertine & dark kiln basalt stay color-true
      aImg.data[idx] = clamp255(albedoShade * 255);
      aImg.data[idx + 1] = clamp255(albedoShade * 0.994 * 255);
      aImg.data[idx + 2] = clamp255(albedoShade * 0.984 * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(heightVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(clampedRough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return { ...finalizeCanvasTriple(triple, anisotropy), bumpScale: 0.32 };
}

/**
 * 2. Fluted Hammered Metal (`metallic` channel):
 *    Brushed vertical classical architectural fluting, horizontal bronze panel seams with
 *    hemispherical rivet studs, hammered planishing dimples & subtle patina micro-grain.
 */
function buildFlutedMetalChannel(anisotropy: number): SkyscraperPbrChannel {
  const triple = createCanvasTriple();
  if (!triple) {
    return { ...makeFallbackChannel([240, 238, 234], 88, anisotropy), bumpScale: 0.22 };
  }

  const fluteCount = 16; // 16 vertical architectural flutes across 512px
  const fluteW = TEX_SIZE / fluteCount;
  const bandH = 128; // 4 riveted metal panel courses vertically
  const rivetSpacing = 32;
  const { aImg, bImg, rImg } = triple;

  for (let y = 0; y < TEX_SIZE; y++) {
    const ly = y % bandH;
    const panelRow = Math.floor(y / bandH);
    const vAngle = (y / TEX_SIZE) * Math.PI * 2;
    const isBandSeam = ly < 3 || ly >= bandH - 2;
    const isTrimRail = ly < 16 || ly >= bandH - 16;

    for (let x = 0; x < TEX_SIZE; x++) {
      const uAngle = (x / TEX_SIZE) * Math.PI * 2;
      const lx = (x % fluteW) / fluteW; // 0..1 across single flute
      const fluteIdx = Math.floor(x / fluteW);

      // Vertical classical fluting: crisp arris ridges flanking concave curved channels
      const fluteWave = Math.sin(lx * Math.PI);
      const fluteHeight = isTrimRail ? 0.78 : 0.38 + 0.44 * Math.pow(fluteWave, 0.75);

      // Hemispherical bronze rivet studs along upper & lower band rails
      let rivetBump = 0.0;
      if (isTrimRail && !isBandSeam) {
        const ryTarget = ly < 16 ? 9 : bandH - 9;
        const rxLocal = ((x + 16) % rivetSpacing) - rivetSpacing * 0.5;
        const ryLocal = ly - ryTarget;
        const rDist = Math.hypot(rxLocal, ryLocal);
        if (rDist < 4.2) {
          rivetBump = Math.sqrt(Math.max(0, 1.0 - (rDist / 4.2) * (rDist / 4.2))) * 0.34;
        } else if (rDist < 5.6) {
          rivetBump = -0.10; // Subtle recessed seat around rivet base
        }
      }

      // Vertical directional brushed-metal streaks + gentle hammered planishing micro-dimples
      const brushLine = (hash2i(x, Math.floor(y / 14) + panelRow * 7) - 0.5) * 0.075;
      const hammerDimple =
        Math.sin(uAngle * 14 + Math.cos(vAngle * 12) * 0.9) *
        Math.cos(vAngle * 16 - Math.sin(uAngle * 10) * 0.8) *
        0.04;
      const patinaCloud = 0.5 + 0.5 * Math.sin(uAngle * 3 + Math.cos(vAngle * 2) * 1.4);
      const fluteVar = (hash2i(fluteIdx + 5, panelRow * 17 + 3) - 0.5) * 0.04;

      const heightVal = isBandSeam
        ? 0.08
        : clamp01(fluteHeight + rivetBump + brushLine * 0.45 + hammerDimple);

      // Neutral-bright modulated albedo (`0.82..1.00`) so bronze, verdigris & gold glow richly
      const albedoShade = isBandSeam
        ? 0.68
        : Math.max(
            0.82,
            Math.min(1.0, 0.87 + 0.11 * heightVal + brushLine * 0.35 + fluteVar - patinaCloud * 0.035),
          );

      // Roughness `0.22..0.46`: burnished flute crowns & rivets smooth (`0.22`), grooves & seams oxidized (`0.46`)
      const roughVal = isBandSeam
        ? 0.46
        : Math.max(0.22, Math.min(0.46, 0.42 - 0.18 * heightVal + patinaCloud * 0.045 - rivetBump * 0.14));

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clamp255(albedoShade * 255);
      aImg.data[idx + 1] = clamp255(albedoShade * 0.996 * 255);
      aImg.data[idx + 2] = clamp255(albedoShade * 0.988 * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(heightVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(roughVal * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return { ...finalizeCanvasTriple(triple, anisotropy), bumpScale: 0.22 };
}

/**
 * 3. Ishtar-Gate Glazed Ceramic Tile (`glazed` channel):
 *    Authentic staggered Mesopotamian glazed brick courses with softly pillowed tile faces,
 *    subtle beveled mortar joints, and glossy kiln-glaze highlight variation (`r = 0.14..0.34`).
 */
function buildGlazedCeramicChannel(anisotropy: number): SkyscraperPbrChannel {
  const triple = createCanvasTriple();
  if (!triple) {
    return { ...makeFallbackChannel([244, 245, 248], 56, anisotropy), bumpScale: 0.24 };
  }

  const courseH = 32; // 16 staggered Babylonian glazed brick courses per 512px
  const tileW = 64; // 8 glazed bricks per course
  const { aImg, bImg, rImg } = triple;

  for (let y = 0; y < TEX_SIZE; y++) {
    const row = Math.floor(y / courseH);
    const ly = y % courseH;
    const xOff = (row % 2) * (tileW / 2);

    for (let x = 0; x < TEX_SIZE; x++) {
      const sx = (x + xOff) % TEX_SIZE;
      const col = Math.floor(sx / tileW);
      const lx = sx % tileW;

      const tileSeed = hash2i(col * 17 + 3, row * 31 + 11);
      const edgeX = Math.min(lx, tileW - 1 - lx);
      const edgeY = Math.min(ly, courseH - 1 - ly);
      const edge = Math.min(edgeX, edgeY);

      const isMortar = edge < 2.0;
      // Soft pillowed kiln-glaze meniscus dome on every glazed ceramic brick
      const nx = (lx / (tileW - 1)) * 2 - 1;
      const ny = (ly / (courseH - 1)) * 2 - 1;
      const pillow = Math.max(0, 1.0 - 0.22 * (nx * nx + ny * ny));
      const edgeBevel = isMortar ? 0.0 : edge < 5.5 ? (edge - 2.0) / 3.5 : 1.0;

      // Subtle kiln-glaze pooling ripple & occasional geometric Ishtar-Gate rosette relief band
      const isDecorCourse = row % 8 === 3;
      const rosette =
        isDecorCourse && !isMortar && edgeX > 10 && edgeY > 5
          ? Math.sin(((lx - tileW * 0.5) / 14) * Math.PI) * Math.cos(((ly - courseH * 0.5) / 8) * Math.PI) * 0.14
          : 0.0;
      const glazeWave = Math.sin(lx * 0.19 + tileSeed * 6.28) * Math.cos(ly * 0.26 - tileSeed * 4.1) * 0.035;
      const micro = (hash2i(x * 7 + 3, y * 11 + 5) - 0.5) * 0.025;

      const heightVal = isMortar
        ? 0.08
        : clamp01(0.32 + 0.54 * edgeBevel * pillow + rosette + glazeWave + micro);

      // Neutral-bright ceramic albedo (`0.84..1.00` on glazed bricks, slightly darker recessed mortar)
      const tileTone = (tileSeed - 0.5) * 0.095;
      const edgeHighlight = !isMortar && edge >= 2.5 && edge < 5.5 ? 0.035 : 0.0;
      const albedoShade = isMortar
        ? 0.66
        : Math.max(0.83, Math.min(1.0, 0.92 + tileTone + edgeHighlight + glazeWave * 0.45 + rosette * 0.25));

      // Roughness `0.14..0.34`: glassy kiln-glaze faces (`0.14..0.22`), matte recessed mortar (`0.34`)
      const roughVal = isMortar
        ? 0.34
        : Math.max(0.14, Math.min(0.28, 0.16 + (1.0 - pillow) * 0.05 + (tileSeed - 0.5) * 0.04));

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clamp255(albedoShade * 0.992 * 255);
      aImg.data[idx + 1] = clamp255(albedoShade * 0.998 * 255);
      aImg.data[idx + 2] = clamp255(albedoShade * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(heightVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(roughVal * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return { ...finalizeCanvasTriple(triple, anisotropy), bumpScale: 0.24 };
}

/**
 * 4. Bronze-Mullioned Architectural Glazing (`glass` channel):
 *    Rhythmic vertical/horizontal bronze mullion grid + architectural floor-slab spandrel bands +
 *    warm recessed interior reflection depth hints so glass facades read as crisp architectural
 *    curtain walls & lancet bays (NEVER blurry floating blue cellophane!).
 */
function buildMullionedGlassChannel(anisotropy: number): SkyscraperPbrChannel {
  const triple = createCanvasTriple();
  if (!triple) {
    return { ...makeFallbackChannel([218, 224, 232], 32, anisotropy), bumpScale: 0.18 };
  }

  const bayW = 128; // 4 rhythmic lancet/curtain window bays across 512px
  const storyH = 256; // 2 grand architectural stories vertically per 512px
  const { aImg, bImg, rImg } = triple;

  for (let y = 0; y < TEX_SIZE; y++) {
    const storyIdx = Math.floor(y / storyH);
    const ly = y % storyH;
    // Architectural spandrel slab band at base/top of each floor + slender intermediate transom rail
    const isSpandrel = ly < 30 || ly >= storyH - 18;
    const isSpandrelTrim = (ly >= 26 && ly < 33) || (ly >= storyH - 21 && ly < storyH - 15);
    const isTransom = Math.abs(ly - Math.floor(storyH * 0.62)) < 4;

    for (let x = 0; x < TEX_SIZE; x++) {
      const bayIdx = Math.floor(x / bayW);
      const lx = x % bayW;

      // Primary structural bronze piers at bay edges + slender center vertical mullion
      const isPrimaryPier = lx < 8 || lx >= bayW - 8;
      const isSubMullion = Math.abs(lx - bayW * 0.5) < 3.5;
      const isFrame = isPrimaryPier || isSubMullion || isSpandrel || isTransom;

      const baySeed = hash2i(bayIdx * 19 + 5, storyIdx * 37 + 13);
      const micro = (hash2i(x * 5 + 1, y * 9 + 7) - 0.5) * 0.03;

      let rCol: number;
      let gCol: number;
      let bCol: number;
      let heightVal: number;
      let roughVal: number;

      if (isFrame) {
        // Dark burnished architectural bronze mullions & recessed floor-slab spandrel bands
        const isRidge = isSpandrelTrim || lx === 7 || lx === bayW - 8;
        const spandrelRib = isSpandrel ? 0.5 + 0.5 * Math.sin((lx / bayW) * Math.PI * 8) : 0.5;
        const frameTone = isSpandrel ? 0.48 + 0.08 * spandrelRib : 0.44 + (isRidge ? 0.12 : 0.0);
        rCol = clamp01(frameTone * 1.08 + micro);
        gCol = clamp01(frameTone * 0.98 + micro);
        bCol = clamp01(frameTone * 0.84 + micro);
        heightVal = isPrimaryPier || isSpandrelTrim ? 0.94 : isSpandrel ? 0.82 : 0.78;
        roughVal = isSpandrel ? 0.48 : 0.38;
      } else {
        // Recessed architectural glass pane with subtle warm interior room glow & crisp diagonal sky reflection
        const paneU = lx / bayW;
        const paneV = (ly - 30) / (storyH - 48); // 0 = bottom sill, 1 = top lintel
        const warmRoom = baySeed > 0.42 ? 1.0 : 0.35;
        // Soft recessed ceiling-slab shadow near top of bay + subtle warm interior light toward lower-mid pane
        const interiorGlow = Math.exp(-Math.pow((paneV - 0.36) / 0.34, 2)) * 0.16 * warmRoom;
        const topShadow = paneV > 0.84 ? (paneV - 0.84) / 0.16 : 0.0;
        // Subtle crisp diagonal architectural sky-reflection band across the glass
        const skyReflect = Math.pow(
          Math.max(0, 0.5 + 0.5 * Math.sin((paneU * 1.4 + paneV * 0.9 + baySeed * 2.1) * Math.PI)),
          3.0,
        ) * 0.11;
        // Edge mullion ambient occlusion framing each pane
        const distPier = Math.min(lx - 8, bayW - 8 - lx, Math.abs(lx - bayW * 0.5) - 3.5);
        const edgeAo = distPier < 7 ? 0.88 + 0.12 * Math.max(0, distPier / 7) : 1.0;

        const baseGlass = (0.82 + skyReflect - topShadow * 0.14) * edgeAo;
        rCol = clamp01(baseGlass + interiorGlow * 1.18 + micro * 0.4);
        gCol = clamp01(baseGlass + interiorGlow * 0.86 + micro * 0.4);
        bCol = clamp01(baseGlass * 1.03 + interiorGlow * 0.42 + skyReflect * 0.25 + micro * 0.4);
        heightVal = clamp01(0.18 + micro * 0.2);
        roughVal = 0.09;
      }

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clamp255(rCol * 255);
      aImg.data[idx + 1] = clamp255(gCol * 255);
      aImg.data[idx + 2] = clamp255(bCol * 255);
      aImg.data[idx + 3] = 255;

      const bByte = clamp255(heightVal * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clamp255(roughVal * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  return { ...finalizeCanvasTriple(triple, anisotropy), bumpScale: 0.18 };
}

// Ref-counted shared cache so both main 3D city (`architecture.ts`) & Blueprint Studio share GPU textures safely
interface CachedSkyscraperTextures {
  solid: SkyscraperPbrChannel;
  metallic: SkyscraperPbrChannel;
  glazed: SkyscraperPbrChannel;
  glass: SkyscraperPbrChannel;
  anisotropy: number;
  refCount: number;
}

let cachedPbr: CachedSkyscraperTextures | null = null;

function setChannelAnisotropy(ch: SkyscraperPbrChannel, aniso: number): void {
  ch.map.anisotropy = aniso;
  ch.bumpMap.anisotropy = aniso;
  ch.roughnessMap.anisotropy = aniso;
  ch.map.needsUpdate = true;
  ch.bumpMap.needsUpdate = true;
  ch.roughnessMap.needsUpdate = true;
}

function disposeChannel(ch: SkyscraperPbrChannel): void {
  ch.map.dispose();
  ch.bumpMap.dispose();
  ch.roughnessMap.dispose();
}

/**
 * Returns a cached, ref-counted Cyber-Sumer skyscraper PBR texture suite (`solid`, `metallic`,
 * `glazed`, `glass`). Call `dispose()` on unmount; GPU textures are released automatically once
 * all holders have disposed.
 */
export function createSkyscraperPbrTextures(anisotropy = 8): SkyscraperPbrTextureSet {
  const safeAniso = Math.max(1, Math.min(8, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 8)));
  if (!cachedPbr) {
    cachedPbr = {
      solid: buildCarvedAshlarChannel(safeAniso),
      metallic: buildFlutedMetalChannel(safeAniso),
      glazed: buildGlazedCeramicChannel(safeAniso),
      glass: buildMullionedGlassChannel(safeAniso),
      anisotropy: safeAniso,
      refCount: 0,
    };
  } else if (safeAniso > cachedPbr.anisotropy) {
    setChannelAnisotropy(cachedPbr.solid, safeAniso);
    setChannelAnisotropy(cachedPbr.metallic, safeAniso);
    setChannelAnisotropy(cachedPbr.glazed, safeAniso);
    setChannelAnisotropy(cachedPbr.glass, safeAniso);
    cachedPbr.anisotropy = safeAniso;
  }

  const ref = cachedPbr;
  ref.refCount++;
  let handleDisposed = false;

  return {
    solid: ref.solid,
    metallic: ref.metallic,
    glazed: ref.glazed,
    glass: ref.glass,
    dispose: () => {
      if (handleDisposed) return;
      handleDisposed = true;
      ref.refCount--;
      if (ref.refCount <= 0) {
        disposeChannel(ref.solid);
        disposeChannel(ref.metallic);
        disposeChannel(ref.glazed);
        disposeChannel(ref.glass);
        if (cachedPbr === ref) {
          cachedPbr = null;
        }
      }
    },
  };
}

/** Convenience helper to bind a `SkyscraperPbrChannel` (`map`, `bumpMap`, `bumpScale`, `roughnessMap`) onto a material. */
export function applySkyscraperChannelTextures(
  mat: THREE.MeshStandardMaterial,
  channel: SkyscraperPbrChannel,
): void {
  mat.map = channel.map;
  mat.bumpMap = channel.bumpMap;
  mat.bumpScale = channel.bumpScale;
  mat.roughnessMap = channel.roughnessMap;
  mat.needsUpdate = true;
}

/**
 * Computes crisp, distortion-free world-space box-projected UVs from vertex `(position, normal)`
 * so EVERY ArchCode / `MeshComposer` primitive (boxes, cylinders, cones, domes, arches, lofts,
 * extrusions) displays unstretched carved masonry, metal fluting, ceramic tiles, and curtain glass:
 *   - Horizontal faces (`|ny| >= |nx| && |ny| >= |nz|`) -> `(x, z) / tileMeters`
 *   - X-facing walls (`|nx| >= |nz|`)                   -> `(z, y) / tileMeters`
 *   - Z-facing walls                                    -> `(x, y) / tileMeters`
 *
 * For non-indexed triangle geometry (standard `MeshComposer` output), uses the triangle face
 * normal so all 3 vertices share one projection plane with zero seam warping across corners.
 */
export function applyBoxProjectedUVs(
  geometry: THREE.BufferGeometry,
  tileMeters = 4.0,
): void {
  const posAttr = geometry.getAttribute("position");
  if (!posAttr || posAttr.count === 0) return;

  const count = posAttr.count;
  const invScale = 1.0 / Math.max(0.25, Number.isFinite(tileMeters) ? tileMeters : 4.0);
  const uvs = new Float32Array(count * 2);

  let normAttr = geometry.getAttribute("normal");
  if (!normAttr) {
    geometry.computeVertexNormals();
    normAttr = geometry.getAttribute("normal");
  }

  const isNonIndexed = !geometry.index && count % 3 === 0;
  if (isNonIndexed) {
    for (let i = 0; i < count; i += 3) {
      const x0 = posAttr.getX(i);
      const y0 = posAttr.getY(i);
      const z0 = posAttr.getZ(i);
      const x1 = posAttr.getX(i + 1);
      const y1 = posAttr.getY(i + 1);
      const z1 = posAttr.getZ(i + 1);
      const x2 = posAttr.getX(i + 2);
      const y2 = posAttr.getY(i + 2);
      const z2 = posAttr.getZ(i + 2);

      // Compute exact geometric face normal so beveled/curved triangles never split projection planes
      const e1x = x1 - x0;
      const e1y = y1 - y0;
      const e1z = z1 - z0;
      const e2x = x2 - x0;
      const e2y = y2 - y0;
      const e2z = z2 - z0;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;

      if (nx * nx + ny * ny + nz * nz < 1e-12 && normAttr) {
        nx = normAttr.getX(i);
        ny = normAttr.getY(i);
        nz = normAttr.getZ(i);
      }

      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      const az = Math.abs(nz);

      if (ay >= ax && ay >= az) {
        // Horizontal roofs, terraces & plinths -> (x, z)
        uvs[i * 2] = x0 * invScale;
        uvs[i * 2 + 1] = z0 * invScale;
        uvs[(i + 1) * 2] = x1 * invScale;
        uvs[(i + 1) * 2 + 1] = z1 * invScale;
        uvs[(i + 2) * 2] = x2 * invScale;
        uvs[(i + 2) * 2 + 1] = z2 * invScale;
      } else if (ax >= az) {
        // X-facing vertical walls -> (z, y)
        uvs[i * 2] = z0 * invScale;
        uvs[i * 2 + 1] = y0 * invScale;
        uvs[(i + 1) * 2] = z1 * invScale;
        uvs[(i + 1) * 2 + 1] = y1 * invScale;
        uvs[(i + 2) * 2] = z2 * invScale;
        uvs[(i + 2) * 2 + 1] = y2 * invScale;
      } else {
        // Z-facing vertical walls -> (x, y)
        uvs[i * 2] = x0 * invScale;
        uvs[i * 2 + 1] = y0 * invScale;
        uvs[(i + 1) * 2] = x1 * invScale;
        uvs[(i + 1) * 2 + 1] = y1 * invScale;
        uvs[(i + 2) * 2] = x2 * invScale;
        uvs[(i + 2) * 2 + 1] = y2 * invScale;
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const ax = normAttr ? Math.abs(normAttr.getX(i)) : 0;
      const ay = normAttr ? Math.abs(normAttr.getY(i)) : 1;
      const az = normAttr ? Math.abs(normAttr.getZ(i)) : 0;

      if (ay >= ax && ay >= az) {
        uvs[i * 2] = x * invScale;
        uvs[i * 2 + 1] = z * invScale;
      } else if (ax >= az) {
        uvs[i * 2] = z * invScale;
        uvs[i * 2 + 1] = y * invScale;
      } else {
        uvs[i * 2] = x * invScale;
        uvs[i * 2 + 1] = y * invScale;
      }
    }
  }

  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

/** Applies tailored architectural box-projected UVs across all 4 textured channels of a compiled skyscraper. */
export function applySkyscraperUVs(
  compiled: {
    solidGeometry?: THREE.BufferGeometry | null;
    metallicGeometry?: THREE.BufferGeometry | null;
    glazedGeometry?: THREE.BufferGeometry | null;
    glassGeometry?: THREE.BufferGeometry | null;
  },
  tileMeters = 4.0,
): void {
  const base = Math.max(0.25, Number.isFinite(tileMeters) ? tileMeters : 4.0);
  if (compiled.solidGeometry) applyBoxProjectedUVs(compiled.solidGeometry, base);
  if (compiled.metallicGeometry) applyBoxProjectedUVs(compiled.metallicGeometry, base * 0.8);
  if (compiled.glazedGeometry) applyBoxProjectedUVs(compiled.glazedGeometry, base * 0.85);
  if (compiled.glassGeometry) applyBoxProjectedUVs(compiled.glassGeometry, base * 0.95);
}
