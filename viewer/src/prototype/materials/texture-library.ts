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
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
  type Texture,
} from "three";
import {
  acquireDecodedImage,
  hasPackedRoughness,
  publicBaseUrl,
  replaceDataArrayTexture,
  romanSources,
  type DecodedImageLease,
  type DecodedTextureImage,
  type RomanTextureChannel,
  type RomanTextureTier,
  type TextureUploader,
} from "./texture-pipeline";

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

export interface UpgradeTextureOptions {
  /** Maximum anisotropy cap (clamped to `[1, 8]`). */
  maxAniso?: number;
  /** Optional renderer hook to pre-upload the upgraded texture immediately. The decoded image is then released. */
  renderer?: TextureUploader;
  /** Replaces a `ROMAN_TEXTURE_URLS` URL with the baked file of this tier, if the bake has one. */
  tier?: RomanTextureTier;
  /** Optional guard returning `true` when the owning material store has been disposed. */
  isDisposed?: () => boolean;
}

/** Resolves a seamless 512x512 WebP PBR texture URL via `import.meta.env.BASE_URL`. */
export function getRomanTextureUrl(stem: RomanTextureStem, channel: RomanTextureChannel): string {
  return `${publicBaseUrl()}textures/roman/${stem}_${channel}.webp`;
}

/** The URLs to try for one texture, best first. */
async function upgradeUrls(url: string, tier: RomanTextureTier | undefined): Promise<string[]> {
  if (!tier) return [url];
  for (const stem of ROMAN_TEXTURE_STEMS) {
    const legacy = ROMAN_TEXTURE_URLS[stem];
    const channel = url === legacy.albedo ? "albedo" : url === legacy.normal ? "normal" : null;
    if (channel) return (await romanSources(stem, tier, legacy)).map((source) => source[channel]);
  }
  return [url];
}

/**
 * Loads an image and puts it into `target`, which keeps its `colorSpace` (`SRGBColorSpace` for albedo, linear /
 * `NoColorSpace` for normal maps) and its material binding slots.
 *
 * With `opts.renderer` the texture uploads at once, and the decoded image is then released. If the browser restores
 * a lost WebGL context, the texture loads again.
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
  let lease: DecodedImageLease | null = null;
  // `true` while `target` holds the decoded image and the GPU does not have a copy.
  let imageInUse = false;
  try {
    for (const candidate of await upgradeUrls(url, opts?.tier)) {
      lease = await acquireDecodedImage(candidate);
      if (lease) break;
    }
    if (!lease || opts?.isDisposed?.()) return false;

    const preservedColorSpace = target.colorSpace;
    const isBitmap = typeof ImageBitmap !== "undefined" && lease.image instanceof ImageBitmap;

    // WebGL texture storage has a fixed size. Drop the old storage, because the new image has a different size.
    target.dispose();
    target.image = lease.image;
    imageInUse = true;
    // `ImageBitmap` was already vertically flipped during decode (`imageOrientation: "flipY"`),
    // so leave `flipY = false` on ImageBitmaps to avoid WebGL2 warnings & double-flips.
    if (isBitmap) {
      target.flipY = false;
    }
    target.colorSpace = preservedColorSpace;
    target.wrapS = RepeatWrapping;
    target.wrapT = RepeatWrapping;
    target.anisotropy = Math.max(1, Math.min(8, Math.floor(opts?.maxAniso ?? 8)));
    target.generateMipmaps = true;
    target.minFilter = LinearMipmapLinearFilter;
    target.magFilter = LinearFilter;
    target.needsUpdate = true;

    const renderer = opts?.renderer;
    if (renderer?.initTexture) {
      const previousOnUpdate = target.onUpdate;
      target.onUpdate = (tex) => {
        imageInUse = false; // three.js calls this after the upload.
        previousOnUpdate?.(tex);
      };
      try {
        renderer.initTexture(target);
      } catch {
        // Safe no-op on mock or disposed renderers
      } finally {
        target.onUpdate = previousOnUpdate;
      }
      if (!imageInUse) {
        target.image = null;
        renderer.domElement?.addEventListener(
          "webglcontextrestored",
          () => void upgradeTexture(target, url, opts),
          { once: true },
        );
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    lease?.release(imageInUse);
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

/** Decodes the first complete pair. The legacy pair is last, and one half of it is enough. */
async function acquireRomanPair(stem: RomanTextureStem, tier: RomanTextureTier) {
  const sources = await romanSources(stem, tier, ROMAN_TEXTURE_URLS[stem]);
  for (const [i, source] of sources.entries()) {
    const [albedo, normal] = await Promise.all([
      acquireDecodedImage(source.albedo),
      acquireDecodedImage(source.normal),
    ]);
    if ((albedo && normal) || i === sources.length - 1) return { albedo, normal, packed: source.packed };
    albedo?.release();
    normal?.release();
  }
  return { albedo: null, normal: null, packed: false };
}

/**
 * Loads all 27 albedo+normal pairs into two contiguous RGBA `Uint8Array` buffers of `size × size × 27`.
 * The 256² array reads the baked `base` files, and a larger array reads the `hero` files. A layer without a baked
 * file reads its legacy 512² WebP.
 *
 * With `opts.uniforms` the function puts two new array textures into the uniforms and disposes `albedoArray` and
 * `normalArray`. Without it, the function changes the two given textures in place.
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
    renderer?: TextureUploader;
    uniforms?: { albedo: { value: DataArrayTexture }; normal: { value: DataArrayTexture } };
  },
): Promise<boolean> {
  if (typeof document === "undefined" || opts?.isDisposed?.()) return false;
  const size = Math.max(64, Math.min(512, Math.floor(opts?.size ?? 512)));
  const depth = ROMAN_TEX_ARRAY_DEPTH;
  const sliceBytes = size * size * 4;
  const albedoBuf = new Uint8Array(sliceBytes * depth);
  const normalBuf = new Uint8Array(sliceBytes * depth);

  // Little-endian RGBA: a (244, 244, 244) albedo and a flat (128, 128, 255) normal for a layer that does not load.
  new Uint32Array(albedoBuf.buffer).fill(0xfff4f4f4);
  new Uint32Array(normalBuf.buffer).fill(0xffff8080);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;

  // shortcut: a 2D canvas stores premultiplied alpha, so a packed normal loses at most 0.5 * 255 / alpha steps of 255
  // (0.6 for stone, 2.8 for window glass). Read back through WebGL if a bake needs exact normals on glossy layers.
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

  // Only for normal maps without packed roughness (all legacy WebPs).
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
  const tier: RomanTextureTier = size <= 256 ? "base" : "hero";
  const yieldFrame = () =>
    typeof requestAnimationFrame === "function" && !document.hidden
      ? new Promise<void>((r) => requestAnimationFrame(() => r()))
      : Promise.resolve();
  // Decode concurrently, then rasterize/synthesize sequentially with macrotask yields so 27 stems never burst >16ms.
  const jobs = ROMAN_TEXTURE_STEMS.map(async (stem) => ({ stem, ...(await acquireRomanPair(stem, tier)) }));
  let rasterQueue: Promise<void> = Promise.resolve();
  await Promise.all(
    jobs.map((jobPromise, i) =>
      jobPromise.then(({ stem, albedo, normal, packed }) => {
        const next = rasterQueue.then(async () => {
          try {
            if (opts?.isDisposed?.()) return;
            if (albedo) {
              rasterizeInto(albedo.image, albedoBuf, i);
              loadedCount++;
            }
            if (normal) {
              rasterizeInto(normal.image, normalBuf, i);
              if (hasPackedRoughness(normalBuf.subarray(i * sliceBytes, (i + 1) * sliceBytes))) return;
              if (packed) console.warn(`[textures] ${stem}: the manifest promises packed roughness, but the alpha is opaque`);
            }
            if (albedo || normal) {
              synthesizeSliceCavityAndRoughness(i, ROMAN_LAYER_ROUGHNESS[i] ?? 0.86, Boolean(albedo), Boolean(normal));
            }
          } finally {
            albedo?.release();
            normal?.release();
          }
          if (i < ROMAN_TEXTURE_STEMS.length - 1 && !opts?.isDisposed?.()) await yieldFrame();
        });
        rasterQueue = next;
        return next;
      }),
    ),
  );

  if (loadedCount === 0 || opts?.isDisposed?.()) return false;

  const maxAniso = Math.max(1, Math.min(8, Math.floor(opts?.maxAniso ?? 8)));
  const uniforms = opts?.uniforms;
  if (uniforms) {
    const upload = { maxAniso, renderer: opts?.renderer };
    const nextAlbedo = replaceDataArrayTexture(albedoArray, albedoBuf, size, size, depth, upload);
    uniforms.albedo.value = nextAlbedo;
    await yieldFrame();
    if (opts?.isDisposed?.()) return false;
    const nextNormal = replaceDataArrayTexture(normalArray, normalBuf, size, size, depth, upload);
    uniforms.normal.value = nextNormal;
    return true;
  }

  // WebGL texture storage has a fixed size. Drop the 1×1 storage before the images change size.
  albedoArray.dispose();
  normalArray.dispose();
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
