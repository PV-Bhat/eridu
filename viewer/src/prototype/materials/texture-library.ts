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
  ImageBitmapLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  type Texture,
} from "three";

export const ROMAN_TEXTURE_STEMS = [
  "terrain_meadow",
  "travertine_ashlar",
  "terracotta_tiles",
  "roman_flagstone",
  "stucco_plaster",
  "coastal_rock",
  "farmland_loam",
  "mediterranean_foliage",
  "roman_timber",
  "eridu_lapis_frieze",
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

/** Clears the decoded URL cache (used by tests or full renderer teardown if needed). */
export function _clearRomanTextureCacheForTests(): void {
  decodedCache.clear();
}
