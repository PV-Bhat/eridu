/**
 * Loading primitives for the Roman–Eridu texture library: the baked manifest, the shared image decodes,
 * the replacement of array textures, and the gate that stops useless procedural regeneration.
 *
 * `texture-library.ts` owns the layer table and the hydration. This module does not know the layer order.
 */

import { DataArrayTexture, ImageBitmapLoader, RGBAFormat, type Texture } from "three";

export type RomanTextureChannel = "albedo" | "normal";
/** `base` = 256² files for the 27-layer array. `hero` = 512² files for selected architecture. */
export type RomanTextureTier = "base" | "hero";
export type ActiveManifestTier = "pending" | "baked-avif" | "baked-webp" | "legacy-webp";

/** Vite's public base path, with one trailing slash. */
export function publicBaseUrl(): string {
  const base = import.meta.env?.BASE_URL ?? "/";
  return base.endsWith("/") ? base : `${base}/`;
}

// ---------------------------------------------------------------------------------------------------------------------
// AVIF support
// ---------------------------------------------------------------------------------------------------------------------

/** A valid 1×1 AVIF image. */
const AVIF_PROBE =
  "AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAABoAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAEAAAABAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAibWRhdBIACgc4AAaQENBpMg0cQmLk4AAWAACQNY41";

let avifSupport: Promise<boolean> | null = null;

/** Decodes a 1×1 AVIF one time and remembers the answer. It makes no network request. */
export function supportsAvif(): Promise<boolean> {
  avifSupport ??= (async () => {
    if (typeof createImageBitmap !== "function") return false;
    try {
      const bytes = Uint8Array.from(atob(AVIF_PROBE), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/avif" }));
      bitmap.close();
      return true;
    } catch {
      return false;
    }
  })();
  return avifSupport;
}

// ---------------------------------------------------------------------------------------------------------------------
// Baked manifest
// ---------------------------------------------------------------------------------------------------------------------

type FormatUrls = { avif?: string; webp?: string };
type ChannelUrls = Record<RomanTextureChannel, FormatUrls>;

export interface BakedManifest {
  packedRoughnessInAlpha: boolean;
  materials: ReadonlyMap<string, Partial<Record<RomanTextureTier, ChannelUrls>>>;
}

/** The hero names of the art brief that differ from the stems of `ROMAN_TEXTURE_STEMS`. */
const STEM_ALIASES: Readonly<Record<string, string>> = {
  harbor_quay: "harbor_quay_ashlar",
  flagstone: "roman_flagstone",
  lime_plaster: "stucco_plaster",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** FNV-1a. A new bake changes the manifest, so the hash gives each bake new URLs under the immutable cache rule. */
function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** Every string in a manifest entry, with the keys that lead to it. */
function* stringsIn(value: unknown, trail = ""): Generator<{ trail: string; text: string }> {
  if (typeof value === "string") yield { trail, text: value };
  else if (Array.isArray(value)) for (const v of value) yield* stringsIn(v, trail);
  else if (isRecord(value)) for (const [k, v] of Object.entries(value)) yield* stringsIn(v, `${trail}/${k}`);
}

function tierOf(label: string): RomanTextureTier | null {
  const base = /base|256/.test(label);
  const hero = /hero|512/.test(label);
  return base === hero ? null : base ? "base" : "hero";
}

/**
 * Reads `roman-baked/manifest.json`. `materials` can be an object with stem keys, or a list with `id` fields.
 *
 * The reader finds the files of a material by their names and keys, not by a fixed nesting: the extension gives the
 * format, `albedo` or `normal` gives the channel, and `base`/`256` or `hero`/`512` gives the tier. The file name has
 * priority over the keys. A tier without both channels is dropped, so its layer uses the legacy pair.
 */
export function parseBakedManifest(text: string, bakedBaseUrl: string): BakedManifest | null {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return null; // `vite dev` answers a missing file with index.html and status 200.
  }
  if (!isRecord(root)) return null;
  const source = root.materials ?? root.layers ?? root.textures;
  const entries: [string, unknown][] = Array.isArray(source)
    ? source.filter(isRecord).map((m) => [String(m.id ?? m.stem ?? m.name ?? ""), m])
    : isRecord(source)
      ? Object.entries(source)
      : [];

  const version = hashText(text);
  const materials = new Map<string, Partial<Record<RomanTextureTier, ChannelUrls>>>();
  for (const [id, entry] of entries) {
    const tiers: Record<RomanTextureTier, ChannelUrls> = {
      base: { albedo: {}, normal: {} },
      hero: { albedo: {}, normal: {} },
    };
    for (const { trail, text: raw } of stringsIn(entry)) {
      const format = /\.(avif|webp)$/i.exec(raw)?.[1]?.toLowerCase() as keyof FormatUrls | undefined;
      const file = raw.replaceAll("\\", "/").replace(/^.*\broman-baked\//, "");
      if (!format || !/^[\w-][\w./-]*$/.test(file) || file.includes("..") || file.includes("masters/")) continue;
      const name = file.slice(file.lastIndexOf("/") + 1).toLowerCase();
      const keys = `${trail}/${file}`.toLowerCase();
      const channel = /normal/.test(name) ? "normal" : /albedo/.test(name) ? "albedo"
        : /normal/.test(keys) ? "normal" : /albedo/.test(keys) ? "albedo" : null;
      const tier = tierOf(name) ?? tierOf(keys);
      if (channel && tier) tiers[tier][channel][format] ??= `${bakedBaseUrl}${file}?v=${version}`;
    }
    const complete: Partial<Record<RomanTextureTier, ChannelUrls>> = {};
    for (const tier of ["base", "hero"] as const) {
      const { albedo, normal } = tiers[tier];
      if ((albedo.avif && normal.avif) || (albedo.webp && normal.webp)) complete[tier] = tiers[tier];
    }
    if (complete.base || complete.hero) materials.set(STEM_ALIASES[id] ?? id, complete);
  }
  return materials.size > 0 ? { packedRoughnessInAlpha: root.packedRoughnessInAlpha === true, materials } : null;
}

let manifestPromise: Promise<BakedManifest | null> | null = null;
let activeTier: ActiveManifestTier = "pending";

/** Loads the baked manifest one time. `null` means that the library uses the legacy `textures/roman/*.webp` files. */
export function loadBakedManifest(): Promise<BakedManifest | null> {
  manifestPromise ??= (async () => {
    let manifest: BakedManifest | null = null;
    try {
      const baseUrl = `${publicBaseUrl()}textures/roman-baked/`;
      // `/textures/*` has an immutable cache header, so the manifest must ask the server each session.
      const res = await fetch(`${baseUrl}manifest.json`, { cache: "no-cache" });
      if (res.ok) manifest = parseBakedManifest(await res.text(), baseUrl);
    } catch {
      // Offline, or no fetch: use the legacy files.
    }
    activeTier = !manifest ? "legacy-webp" : (await supportsAvif()) ? "baked-avif" : "baked-webp";
    return manifest;
  })();
  return manifestPromise;
}

export interface RomanSource {
  albedo: string;
  normal: string;
  /** The manifest says that the alpha of `normal` is physical roughness. */
  packed: boolean;
}

/** The albedo and normal pairs to try, best first. The legacy pair is always last. */
export async function romanSources(
  stem: string,
  tier: RomanTextureTier,
  legacy: Readonly<Record<RomanTextureChannel, string>>,
): Promise<RomanSource[]> {
  const [manifest, avif] = await Promise.all([loadBakedManifest(), supportsAvif()]);
  const files = manifest?.materials.get(stem)?.[tier];
  const out: RomanSource[] = [];
  if (manifest && files) {
    for (const format of avif ? (["avif", "webp"] as const) : (["webp"] as const)) {
      const albedo = files.albedo[format];
      const normal = files.normal[format];
      if (albedo && normal) out.push({ albedo, normal, packed: manifest.packedRoughnessInAlpha });
    }
  }
  out.push({ ...legacy, packed: false });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Shared decodes with release
// ---------------------------------------------------------------------------------------------------------------------

export type DecodedTextureImage = ImageBitmap | HTMLImageElement;

export interface DecodedImageLease {
  readonly image: DecodedTextureImage;
  /**
   * Ends this use of the image. `EVICT_AFTER_MS` after the last release, the cache drops the image and closes an
   * `ImageBitmap`.
   * Pass `keepOpen` when a texture still holds the image and did not upload it. Then the garbage collector frees it.
   */
  release(keepOpen?: boolean): void;
}

interface DecodeEntry {
  promise: Promise<DecodedTextureImage | null>;
  uses: number;
  keepOpen: boolean;
  eviction?: ReturnType<typeof setTimeout>;
}

/**
 * The idle queue upgrades one texture in each idle slice, and several textures use the same file. This delay lets them
 * share one decode, and it still frees the images a few seconds after the last upgrade.
 */
const EVICT_AFTER_MS = 4000;

const decodes = new Map<string, DecodeEntry>();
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
    img.src = url;
  });
}

async function decodeImage(url: string): Promise<DecodedTextureImage | null> {
  const loader = getBitmapLoader();
  if (loader) {
    try {
      const bitmap = await loader.loadAsync(url);
      if (bitmap.width > 0) return bitmap;
    } catch {
      // Fall through to the HTMLImageElement path (or a silent null offline and in tests).
    }
  }
  return loadViaHtmlImage(url);
}

/**
 * Decodes `url`, and shares one fetch and one decode between all callers that hold a lease at the same time.
 * Returns `null` when the image does not load. A failed URL is not remembered, so a later call tries again.
 */
export async function acquireDecodedImage(url: string): Promise<DecodedImageLease | null> {
  let entry = decodes.get(url);
  if (!entry) {
    entry = { promise: decodeImage(url), uses: 0, keepOpen: false };
    decodes.set(url, entry);
  }
  const held = entry;
  held.uses++;
  clearTimeout(held.eviction);
  const image = await held.promise;
  if (!image) {
    if (decodes.get(url) === held) decodes.delete(url);
    return null;
  }
  let released = false;
  return {
    image,
    release(keepOpen = false) {
      if (released) return;
      released = true;
      held.keepOpen ||= keepOpen;
      if (--held.uses > 0) return;
      held.eviction = setTimeout(() => {
        if (decodes.get(url) === held) decodes.delete(url);
        if (!held.keepOpen && "close" in image) image.close();
      }, EVICT_AFTER_MS);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Texel checks and array replacement
// ---------------------------------------------------------------------------------------------------------------------

/**
 * `true` when the alpha of an RGBA normal map carries roughness. An unpacked map has alpha 255 in every texel.
 * A packed map answers at its first texels, so the full scan runs only for a legacy map.
 */
export function hasPackedRoughness(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! < 250) return true;
  return false;
}

export interface TextureUploader {
  initTexture?: (tex: Texture) => void;
  domElement?: { addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void };
}

/**
 * Makes a new array texture with the sampler, format and color space of `oldTex`, because WebGL cannot resize an
 * allocated texture. With `opts.renderer` the new texture uploads before this function returns.
 *
 * The caller must put the returned texture into its uniform in the same task. `oldTex` is disposed in the next one.
 * The uniform keeps its sampler type and the material keeps its defines, so no program compiles again.
 */
export function replaceDataArrayTexture(
  oldTex: DataArrayTexture,
  newData: Uint8Array,
  width: number,
  height: number,
  depth: number,
  opts?: { maxAniso?: number; renderer?: TextureUploader },
): DataArrayTexture {
  if (oldTex.format === RGBAFormat && newData.length !== width * height * depth * 4) {
    throw new RangeError(`array texture data has ${newData.length} bytes, not ${width}x${height}x${depth} RGBA`);
  }
  // `Texture.copy` would share the image source of `oldTex`, so copy the sampler state by hand.
  const tex = new DataArrayTexture(newData, width, height, depth);
  tex.name = oldTex.name;
  tex.format = oldTex.format;
  tex.internalFormat = oldTex.internalFormat;
  tex.type = oldTex.type;
  tex.colorSpace = oldTex.colorSpace;
  tex.wrapS = oldTex.wrapS;
  tex.wrapT = oldTex.wrapT;
  tex.wrapR = oldTex.wrapR;
  tex.minFilter = oldTex.minFilter;
  tex.magFilter = oldTex.magFilter;
  tex.generateMipmaps = oldTex.generateMipmaps;
  tex.premultiplyAlpha = oldTex.premultiplyAlpha;
  tex.unpackAlignment = oldTex.unpackAlignment;
  tex.flipY = oldTex.flipY;
  tex.anisotropy = opts?.maxAniso ?? oldTex.anisotropy;
  tex.needsUpdate = true;
  try {
    opts?.renderer?.initTexture?.(tex);
  } catch {
    // A mock or disposed renderer. The first draw uploads the texture.
  }
  setTimeout(() => oldTex.dispose(), 0);
  return tex;
}

// ---------------------------------------------------------------------------------------------------------------------
// Idle procedural gate
// ---------------------------------------------------------------------------------------------------------------------

/** The families of `makeUpgradeFamilyGenerators` in `materials.ts`, in the same order. */
export const IDLE_PROCEDURAL_FAMILIES = ["meadow", "plaster", "timber", "dressed_stone", "brick", "roof"] as const;
export type ProceduralFamily = (typeof IDLE_PROCEDURAL_FAMILIES)[number];

/** The audit measured 122.9 ms for the six families together (i7-13620H, 256²). The split is even, not measured. */
const REGEN_MS_PER_FAMILY = 122.9 / IDLE_PROCEDURAL_FAMILIES.length;

export interface IdleProceduralGateTelemetry {
  skippedProceduralFamilies: ProceduralFamily[];
  cpuSavedMsEstimate: number;
  activeManifestTier: ActiveManifestTier;
}

export interface IdleProceduralGate {
  /** Reports an image upgrade of a texture in `family`. The promise gives `false` when the upgrade failed. */
  track(family: ProceduralFamily, upgrade: Promise<boolean>): void;
  /** `false` while the image upgrades of `family` run, and after they all succeed. */
  shouldRegenerate(family: ProceduralFamily): boolean;
  telemetry(): IdleProceduralGateTelemetry;
}

/**
 * Stops the 256² procedural regeneration of a family that gets real images. `onFallback` runs one time for a family
 * that was skipped when one of its images then fails. The caller regenerates that family there.
 */
export function createIdleProceduralGate(onFallback: (family: ProceduralFamily) => void): IdleProceduralGate {
  const states = new Map<ProceduralFamily, { pending: number; failed: boolean }>();
  const skipped = new Set<ProceduralFamily>();
  return {
    track(family, upgrade) {
      const state = states.get(family) ?? { pending: 0, failed: false };
      states.set(family, state);
      state.pending++;
      void upgrade.catch(() => false).then((ok) => {
        state.pending--;
        state.failed ||= !ok;
        if (state.pending === 0 && state.failed && skipped.delete(family)) onFallback(family);
      });
    },
    shouldRegenerate(family) {
      const state = states.get(family);
      if (!state || (state.pending === 0 && state.failed)) return true;
      skipped.add(family);
      return false;
    },
    telemetry: () => ({
      skippedProceduralFamilies: [...skipped],
      cpuSavedMsEstimate: Math.round(skipped.size * REGEN_MS_PER_FAMILY * 10) / 10,
      activeManifestTier: activeTier,
    }),
  };
}

export function _resetTexturePipelineForTests(): void {
  avifSupport = null;
  manifestPromise = null;
  activeTier = "pending";
  sharedBitmapLoader = null;
  decodes.clear();
}

export const _decodeCacheSizeForTests = (): number => decodes.size;
