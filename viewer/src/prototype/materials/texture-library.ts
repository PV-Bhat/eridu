/**
 * Roman–Eridu Nano Banana PBR Texture Library (B3, zero shader permutation).
 *
 * Upgrades existing procedural `CanvasTexture` instances **in place** using
 * `ImageBitmapLoader` (with graceful `HTMLImageElement` fallback and silent
 * offline/test fail-safe).
 *
 * Critical invariant: NEVER assign a new `map` / `normalMap` slot to a material
 * that did not already have one at boot — that would alter WebGL shader defines
 * and trigger program recompilation (`deltaPrograms` must remain strictly `0`).
 */

import {
  DataArrayTexture,
  ImageBitmapLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
  type Texture,
} from "three";

export const ROMAN_TEXTURE_STEMS = [
  "travertine_ashlar",     // 1 -> slice 0
  "roman_brick",           // 2 -> slice 1
  "stucco_plaster",        // 3 -> slice 2
  "ochre_stucco",          // 4 -> slice 3
  "fluted_travertine",     // 5 -> slice 4
  "half_timber_plaster",   // 6 -> slice 5
  "cedar_door_timber",     // 7 -> slice 6
  "roman_timber",          // 8 -> slice 7
  "terracotta_tiles",      // 9 -> slice 8
  "terracotta_ochre",      // 10 -> slice 9
  "terracotta_crimson",    // 11 -> slice 10
  "verdigris_bronze",      // 12 -> slice 11
  "eridu_lapis_frieze",    // 13 -> slice 12
  "courtyard_paving",      // 14 -> slice 13
  "roman_flagstone",       // 15 -> slice 14
  "harbor_quay_ashlar",    // 16 -> slice 15
  "linen_awning",          // 17 -> slice 16
  "pine_cypress_bark",     // 18 -> slice 17
  "mediterranean_foliage", // 19 -> slice 18
  "terrain_meadow",        // 20 -> slice 19
  "farmland_loam",         // 21 -> slice 20
  "coastal_rock",          // 22 -> slice 21
  "travertine_molding_trim", // 23 -> slice 22 (smooth honed trim, zero brick joints)
  "travertine_rusticated",   // 24 -> slice 23 (heavy beveled Roman arcade ashlar)
  "marble_temple_polychrome",// 25 -> slice 24 (Caesar IV polychrome marble paving)
  "roman_window_glass",      // 26 -> slice 25 (dark glass + slender bronze 2x3 muntins)
  "roman_louvered_shutter",  // 27 -> slice 26 (framed louvered Mediterranean shutter)
] as const;

export const ROMAN_TEX_ARRAY_DEPTH = ROMAN_TEXTURE_STEMS.length; // 27

/** Calibrated per-layer PBR roughness values (`[0..1]`, packed into `uPbrNormalArray.a` at hydrate time). */
export const ROMAN_LAYER_ROUGHNESS: readonly number[] = [
  0.80, // 1: travertine_ashlar
  0.88, // 2: roman_brick
  0.86, // 3: stucco_plaster
  0.86, // 4: ochre_stucco
  0.76, // 5: fluted_travertine
  0.86, // 6: half_timber_plaster
  0.74, // 7: cedar_door_timber
  0.82, // 8: roman_timber
  0.78, // 9: terracotta_tiles
  0.78, // 10: terracotta_ochre
  0.76, // 11: terracotta_crimson
  0.42, // 12: verdigris_bronze (patinated metal sheen)
  0.34, // 13: eridu_lapis_frieze (glazed ceramic tile)
  0.84, // 14: courtyard_paving
  0.82, // 15: roman_flagstone
  0.86, // 16: harbor_quay_ashlar
  0.92, // 17: linen_awning
  0.92, // 18: pine_cypress_bark
  0.84, // 19: mediterranean_foliage
  0.94, // 20: terrain_meadow
  0.96, // 21: farmland_loam
  0.88, // 22: coastal_rock
  0.68, // 23: travertine_molding_trim (smooth honed travertine coping/sill)
  0.84, // 24: travertine_rusticated (beveled ground-floor Roman ashlar)
  0.58, // 25: marble_temple_polychrome (polished temple plaza marble)
  0.18, // 26: roman_window_glass (glossy dark architectural window glass)
  0.78, // 27: roman_louvered_shutter (framed louvered timber shutter)
] as const;

export type RomanTextureStem = (typeof ROMAN_TEXTURE_STEMS)[number];
export type RomanTextureChannel = "albedo" | "normal";

export interface UpgradeTextureOptions {
  /** Maximum anisotropy cap (clamped to `[1, 8]`). */
  maxAniso?: number;
  /** Optional renderer hook to pre-upload the upgraded texture immediately. */
  renderer?: { initTexture?: (tex: Texture) => void };
  /** Optional guard returning `true` when the owning material store has been disposed. */
  isDisposed?: () => boolean;
}

/** Resolves a seamless 512x512 WebP PBR texture URL via `import.meta.env.BASE_URL`. */
export function getRomanTextureUrl(stem: RomanTextureStem, channel: RomanTextureChannel): string {
  const rawBase =
    typeof import.meta !== "undefined" && import.meta.env && typeof import.meta.env.BASE_URL === "string"
      ? import.meta.env.BASE_URL
      : "/";
  const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  return `${base}textures/roman/${stem}_${channel}.webp`;
}

type DecodedTextureImage = ImageBitmap | HTMLImageElement;

const decodedCache = new Map<string, Promise<DecodedTextureImage | null>>();
let sharedBitmapLoader: ImageBitmapLoader | null = null;

function getBitmapLoader(): ImageBitmapLoader | null {
  if (typeof createImageBitmap !== "function" || typeof fetch !== "function") return null;
  if (!sharedBitmapLoader) {
    sharedBitmapLoader = new ImageBitmapLoader();
    sharedBitmapLoader.setOptions({
      imageOrientation: "flipY",
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
  }
  return sharedBitmapLoader;
}

function loadViaHtmlImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    try {
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

function loadTextureImage(url: string): Promise<DecodedTextureImage | null> {
  const cached = decodedCache.get(url);
  if (cached) return cached;

  const promise = (async (): Promise<DecodedTextureImage | null> => {
    const loader = getBitmapLoader();
    if (loader) {
      try {
        const bitmap = await loader.loadAsync(url);
        if (bitmap && typeof bitmap.width === "number" && bitmap.width > 0) {
          return bitmap;
        }
      } catch {
        // Fall through to HTMLImageElement fallback (or silent null offline/in tests)
      }
    }
    return loadViaHtmlImage(url);
  })();

  decodedCache.set(url, promise);
  return promise;
}

/**
 * Loads a WebP texture asynchronously and mutates `target` **in place** while
 * preserving its existing `colorSpace` (`SRGBColorSpace` for albedo, linear /
 * `NoColorSpace` for normal maps) and material binding slots.
 *
 * Returns `true` when upgraded successfully, or `false` safely when offline,
 * running in Node/Vitest, or disposed before completion.
 */
export async function upgradeTexture(
  target: Texture,
  url: string,
  opts?: UpgradeTextureOptions,
): Promise<boolean> {
  if (!target || !url || opts?.isDisposed?.()) return false;
  try {
    const decoded = await loadTextureImage(url);
    if (!decoded || opts?.isDisposed?.()) return false;

    const preservedColorSpace = target.colorSpace;
    const isBitmap = typeof ImageBitmap !== "undefined" && decoded instanceof ImageBitmap;
    const maxAniso = Math.max(1, Math.min(8, Math.floor(opts?.maxAniso ?? 8)));

    target.image = decoded;
    // `ImageBitmap` was already vertically flipped during decode (`imageOrientation: "flipY"`),
    // so leave `flipY = false` on ImageBitmaps to avoid WebGL2 warnings & double-flips.
    if (isBitmap) {
      target.flipY = false;
    }
    target.colorSpace = preservedColorSpace;
    target.wrapS = RepeatWrapping;
    target.wrapT = RepeatWrapping;
    target.anisotropy = Math.min(8, maxAniso);
    target.generateMipmaps = true;
    target.minFilter = LinearMipmapLinearFilter;
    target.magFilter = LinearFilter;
    target.needsUpdate = true;

    const initTex = opts?.renderer?.initTexture;
    if (typeof initTex === "function") {
      try {
        initTex.call(opts?.renderer, target);
      } catch {
        // Safe no-op on mock or disposed renderers
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Pre-resolved albedo + normal URL pair for every seamless Nano Banana Roman–Eridu PBR texture set. */
export const ROMAN_TEXTURE_URLS: Readonly<
  Record<RomanTextureStem, Readonly<{ albedo: string; normal: string }>>
> = Object.fromEntries(
  ROMAN_TEXTURE_STEMS.map((stem) => [
    stem,
    {
      albedo: getRomanTextureUrl(stem, "albedo"),
      normal: getRomanTextureUrl(stem, "normal"),
    },
  ]),
) as Record<RomanTextureStem, Readonly<{ albedo: string; normal: string }>>;

export interface PbrArrayPair {
  albedoArray: DataArrayTexture;
  normalArray: DataArrayTexture;
  depth: number;
}

/**
 * Create a lightweight `1×1×22` placeholder `DataArrayTexture` pair (white albedo + flat
 * `(128,128,255)` tangent-space normal) so WebGL2 `sampler2DArray` uniforms are always bound
 * at boot with zero cold shader recompilation (`deltaPrograms === 0`).
 */
export function createPlaceholderPbrArrayPair(
  depth = ROMAN_TEX_ARRAY_DEPTH,
): PbrArrayPair {
  const albedoBytes = new Uint8Array(depth * 4);
  const normalBytes = new Uint8Array(depth * 4);
  for (let i = 0; i < depth; i++) {
    const o = i * 4;
    albedoBytes[o] = 255;
    albedoBytes[o + 1] = 255;
    albedoBytes[o + 2] = 255;
    albedoBytes[o + 3] = 255;
    normalBytes[o] = 128;
    normalBytes[o + 1] = 128;
    normalBytes[o + 2] = 255;
    normalBytes[o + 3] = Math.round((ROMAN_LAYER_ROUGHNESS[i] ?? 0.86) * 255);
  }

  const albedoArray = new DataArrayTexture(albedoBytes, 1, 1, depth);
  albedoArray.format = RGBAFormat;
  albedoArray.type = UnsignedByteType;
  albedoArray.colorSpace = SRGBColorSpace;
  albedoArray.wrapS = RepeatWrapping;
  albedoArray.wrapT = RepeatWrapping;
  albedoArray.minFilter = LinearMipmapLinearFilter;
  albedoArray.magFilter = LinearFilter;
  albedoArray.generateMipmaps = true;
  albedoArray.flipY = false;
  albedoArray.needsUpdate = true;

  const normalArray = new DataArrayTexture(normalBytes, 1, 1, depth);
  normalArray.format = RGBAFormat;
  normalArray.type = UnsignedByteType;
  normalArray.colorSpace = NoColorSpace;
  normalArray.wrapS = RepeatWrapping;
  normalArray.wrapT = RepeatWrapping;
  normalArray.minFilter = LinearMipmapLinearFilter;
  normalArray.magFilter = LinearFilter;
  normalArray.generateMipmaps = true;
  normalArray.flipY = false;
  normalArray.needsUpdate = true;

  return { albedoArray, normalArray, depth };
}

/**
 * Asynchronously loads all 22 seamless Nano Banana WebP albedo+normal pairs and upgrades
 * `albedoArray` & `normalArray` **in place** (`512×512×22` contiguous RGBA `Uint8Array`).
 *
 * Safe no-op returning `false` offline, in Node/Vitest, or if disposed mid-load.
 */
export async function hydratePbrArrayPair(
  albedoArray: DataArrayTexture,
  normalArray: DataArrayTexture,
  opts?: {
    size?: number;
    maxAniso?: number;
    isDisposed?: () => boolean;
    renderer?: { initTexture?: (tex: Texture) => void };
  },
): Promise<boolean> {
  if (typeof document === "undefined" || opts?.isDisposed?.()) return false;
  const size = Math.max(64, Math.min(512, Math.floor(opts?.size ?? 512)));
  const depth = ROMAN_TEX_ARRAY_DEPTH;
  const sliceBytes = size * size * 4;
  const albedoBuf = new Uint8Array(sliceBytes * depth);
  const normalBuf = new Uint8Array(sliceBytes * depth);

  for (let i = 0; i < albedoBuf.length; i += 4) {
    albedoBuf[i] = 244;
    albedoBuf[i + 1] = 244;
    albedoBuf[i + 2] = 244;
    albedoBuf[i + 3] = 255;
    normalBuf[i] = 128;
    normalBuf[i + 1] = 128;
    normalBuf[i + 2] = 255;
    normalBuf[i + 3] = 255;
  }

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;

  const rasterizeInto = (
    decoded: DecodedTextureImage,
    dst: Uint8Array,
    sliceIndex: number,
  ): void => {
    const isBitmap = typeof ImageBitmap !== "undefined" && decoded instanceof ImageBitmap;
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    if (!isBitmap) {
      ctx.translate(0, size);
      ctx.scale(1, -1);
    }
    ctx.drawImage(decoded, 0, 0, size, size);
    ctx.restore();
    const imgData = ctx.getImageData(0, 0, size, size).data;
    dst.set(imgData, sliceIndex * sliceBytes);
  };

  // Caesar V Secret #1 (0.00 ms/frame!): Synthesize per-texel micro-roughness into normalBuf.a
  // (matte mortar/valleys 0.96 vs honed crowns 0.56-0.62, rubbed bronze 0.24 vs patinated crevice 0.86)
  // + subtle 0.82..1.0 crevice-AO into albedoBuf so every surface pops under sunlit grazing rays!
  const synthesizeSliceCavityAndRoughness = (
    sliceIndex: number,
    baseRough: number,
    hasAlbedo: boolean,
    hasNormal: boolean,
  ): void => {
    const base = sliceIndex * sliceBytes;
    const pixelCount = size * size;
    const isMetalOrGlaze = baseRough <= 0.45;
    let meanLum = 0.5;
    if (hasAlbedo) {
      let sum = 0;
      for (let p = base; p < base + sliceBytes; p += 16) {
        sum += 0.299 * albedoBuf[p]! + 0.587 * albedoBuf[p + 1]! + 0.114 * albedoBuf[p + 2]!;
      }
      meanLum = Math.max(24, sum / Math.max(1, Math.ceil(pixelCount / 4)));
    }
    const crownRough = isMetalOrGlaze ? Math.max(0.24, baseRough - 0.14) : Math.max(0.56, baseRough - 0.22);
    const valleyRough = isMetalOrGlaze ? 0.86 : 0.96;

    for (let p = base; p < base + sliceBytes; p += 4) {
      const nz = hasNormal ? (normalBuf[p + 2]! / 255) * 2 - 1 : 1;
      const lum = hasAlbedo
        ? 0.299 * albedoBuf[p]! + 0.587 * albedoBuf[p + 1]! + 0.114 * albedoBuf[p + 2]!
        : meanLum;
      const lumDip = Math.max(0, (meanLum - lum) / meanLum);
      const cav = Math.max(0, Math.min(1, (1 - Math.max(0, nz)) * 4.2 + lumDip * 0.72));
      const rough = crownRough + (valleyRough - crownRough) * cav;
      normalBuf[p + 3] = Math.max(0, Math.min(255, Math.round(rough * 255)));
      if (hasAlbedo) {
        const ao = 1 - 0.18 * Math.min(1, cav * 1.15);
        albedoBuf[p] = Math.max(0, Math.min(255, Math.round(albedoBuf[p]! * ao)));
        albedoBuf[p + 1] = Math.max(0, Math.min(255, Math.round(albedoBuf[p + 1]! * ao)));
        albedoBuf[p + 2] = Math.max(0, Math.min(255, Math.round(albedoBuf[p + 2]! * ao)));
      }
    }
  };

  let loadedCount = 0;
  const jobs = ROMAN_TEXTURE_STEMS.map((stem, i) => {
    const pair = ROMAN_TEXTURE_URLS[stem];
    const layerRough = ROMAN_LAYER_ROUGHNESS[i] ?? 0.86;
    return Promise.all([loadTextureImage(pair.albedo), loadTextureImage(pair.normal)]).then(
      ([aImg, nImg]) => {
        if (opts?.isDisposed?.()) return;
        const hasA = Boolean(aImg);
        const hasN = Boolean(nImg);
        if (aImg) {
          rasterizeInto(aImg, albedoBuf, i);
          loadedCount++;
        }
        if (nImg) {
          rasterizeInto(nImg, normalBuf, i);
        }
        if (hasA || hasN) {
          synthesizeSliceCavityAndRoughness(i, layerRough, hasA, hasN);
        }
      },
    );
  });
  await Promise.all(jobs);

  if (loadedCount === 0 || opts?.isDisposed?.()) return false;

  const maxAniso = Math.max(1, Math.min(8, Math.floor(opts?.maxAniso ?? 8)));
  albedoArray.image = { data: albedoBuf, width: size, height: size, depth };
  albedoArray.anisotropy = maxAniso;
  albedoArray.minFilter = LinearMipmapLinearFilter;
  albedoArray.magFilter = LinearFilter;
  albedoArray.generateMipmaps = true;
  albedoArray.flipY = false;
  albedoArray.needsUpdate = true;

  normalArray.image = { data: normalBuf, width: size, height: size, depth };
  normalArray.anisotropy = maxAniso;
  normalArray.minFilter = LinearMipmapLinearFilter;
  normalArray.magFilter = LinearFilter;
  normalArray.generateMipmaps = true;
  normalArray.flipY = false;
  normalArray.needsUpdate = true;

  const initTex = opts?.renderer?.initTexture;
  if (typeof initTex === "function") {
    try {
      initTex.call(opts?.renderer, albedoArray);
      initTex.call(opts?.renderer, normalArray);
    } catch {
      // Safe no-op on mock or disposed renderers
    }
  }
  return true;
}

/** Clears the decoded URL cache (used by tests or full renderer teardown if needed). */
export function _clearRomanTextureCacheForTests(): void {
  decodedCache.clear();
}
