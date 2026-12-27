import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Texture } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERIDU_MICRO_DETAIL_GLSL, microDetailApplyGlsl, validateMicroDetailGlsl } from "./micro-detail-glsl";
import {
  ROMAN_LAYER_ROUGHNESS,
  ROMAN_TEXTURE_STEMS,
  ROMAN_TEXTURE_URLS,
  createPlaceholderPbrArrayPair,
  hydratePbrArrayPair,
  upgradeTexture,
} from "./texture-library";
import {
  IDLE_PROCEDURAL_FAMILIES,
  _decodeCacheSizeForTests,
  _resetTexturePipelineForTests,
  acquireDecodedImage,
  createIdleProceduralGate,
  hasPackedRoughness,
  loadBakedManifest,
  parseBakedManifest,
  replaceDataArrayTexture,
  romanSources,
  supportsAvif,
} from "./texture-pipeline";

type Rgba = [number, number, number, number];

/** Stands for a decoded file. The fake canvas reads `fill` back, so a test can follow texels into the array. */
class FakeBitmap {
  width = 4;
  height = 4;
  closed = 0;
  constructor(readonly url: string, readonly fill: Rgba) {}
  close() {
    this.closed++;
    this.width = 0;
  }
}

/** Files of the fake server: a URL without its query gives a texel color or a text. */
let files: Map<string, Rgba | string>;
let fetched: string[];
let bitmaps: FakeBitmap[];
let avif: boolean;

const STEM = "travertine_ashlar";
const LAYER = ROMAN_TEXTURE_STEMS.indexOf(STEM);
const legacy = ROMAN_TEXTURE_URLS[STEM];
const BAKED = "/textures/roman-baked/";

/** The shape that `scripts/optimize-textures.mjs` writes. */
function bakedManifest(stems: readonly string[], heroes: readonly string[] = []) {
  const channel = (name: string) =>
    Object.fromEntries(["avif", "webp"].map((ext) => [ext, { file: `${name}.${ext}`, bytes: 1 }]));
  const tier = (stem: string, size: number) => ({
    albedo: channel(`${stem}_albedo_${size}`),
    normal_roughness: channel(`${stem}_normal_roughness_${size}`),
  });
  return JSON.stringify({
    packedRoughnessInAlpha: true,
    resolutions: { base: 256, hero: 512 },
    materials: Object.fromEntries(
      stems.map((stem) => [stem, { base: tier(stem, 256), ...(heroes.includes(stem) ? { hero: tier(stem, 512) } : {}) }]),
    ),
  });
}

function serveBaked(stem: string, size: number, normal: Rgba) {
  for (const ext of ["avif", "webp"]) {
    files.set(`${BAKED}${stem}_albedo_${size}.${ext}`, [200, 180, 160, 255]);
    files.set(`${BAKED}${stem}_normal_roughness_${size}.${ext}`, normal);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  _resetTexturePipelineForTests();
  files = new Map();
  fetched = [];
  bitmaps = [];
  avif = true;
  for (const stem of ROMAN_TEXTURE_STEMS) {
    files.set(ROMAN_TEXTURE_URLS[stem].albedo, [150, 140, 130, 255]);
    files.set(ROMAN_TEXTURE_URLS[stem].normal, [128, 128, 255, 255]);
  }
  vi.stubGlobal("ImageBitmap", FakeBitmap);
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    const file = files.get(url.replace(/\?.*$/, ""));
    return { ok: file !== undefined, text: async () => file, blob: async () => ({ url, file }) };
  });
  vi.stubGlobal("createImageBitmap", async (blob: Blob | { url: string; file?: Rgba }) => {
    if (blob instanceof Blob) {
      if (!avif) throw new Error("no AVIF decoder");
      return new FakeBitmap("probe", [0, 0, 0, 0]);
    }
    if (!Array.isArray(blob.file)) throw new Error("not an image");
    const bitmap = new FakeBitmap(blob.url, blob.file);
    bitmaps.push(bitmap);
    return bitmap;
  });
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      let fill: Rgba = [0, 0, 0, 0];
      const ctx = {
        save() {},
        restore() {},
        clearRect() {},
        translate() {},
        scale() {},
        drawImage(image: FakeBitmap) {
          if (image.closed) throw new Error("drew a closed bitmap");
          fill = image.fill;
        },
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 0; i < data.length; i++) data[i] = fill[i % 4]!;
          return { data };
        },
      };
      return canvas;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The first texel of one layer. */
const texel = (tex: DataArrayTexture, layer: number) => {
  const { data, width, height } = tex.image as { data: Uint8Array; width: number; height: number };
  return [...data.subarray(layer * width * height * 4, layer * width * height * 4 + 4)];
};

const hydrate = (extra: Parameters<typeof hydratePbrArrayPair>[2] = {}) => {
  const { albedoArray, normalArray } = createPlaceholderPbrArrayPair();
  const uniforms = { albedo: { value: albedoArray }, normal: { value: normalArray } };
  return { albedoArray, normalArray, uniforms, done: hydratePbrArrayPair(albedoArray, normalArray, { size: 64, uniforms, ...extra }) };
};

/** Acts like `WebGLRenderer.initTexture`, which calls `onUpdate` after the upload. */
const uploader = () => ({ initTexture: vi.fn((tex: Texture) => tex.onUpdate?.(tex)) });

describe("Finding A: the baked manifest and its tiers", () => {
  it("probes AVIF one time and falls back to WebP", async () => {
    avif = false;
    expect(await supportsAvif()).toBe(false);
    avif = true;
    expect(await supportsAvif()).toBe(false);

    files.set(`${BAKED}manifest.json`, bakedManifest([STEM]));
    const sources = await romanSources(STEM, "base", legacy);
    expect(sources.map((s) => s.albedo.replace(/\?.*/, ""))).toEqual([`${BAKED}${STEM}_albedo_256.webp`, legacy.albedo]);
    expect(createIdleProceduralGate(() => {}).telemetry().activeManifestTier).toBe("baked-webp");
  });

  it("orders AVIF, WebP and legacy, and gives a hero file only to a hero layer", async () => {
    files.set(`${BAKED}manifest.json`, bakedManifest([STEM, "linen_awning"], [STEM]));
    const names = async (stem: typeof STEM | "linen_awning", tier: "base" | "hero") =>
      (await romanSources(stem, tier, ROMAN_TEXTURE_URLS[stem])).map((s) => s.normal.replace(/\?.*/, "").replace(/^.*\//, ""));
    expect(await names(STEM, "hero")).toEqual([
      `${STEM}_normal_roughness_512.avif`,
      `${STEM}_normal_roughness_512.webp`,
      `${STEM}_normal.webp`,
    ]);
    expect(await names("linen_awning", "hero")).toEqual(["linen_awning_normal.webp"]);
    expect(await names("linen_awning", "base")).toHaveLength(3);
  });

  it("reads list manifests, full paths and the names of the art brief", () => {
    const text = JSON.stringify({
      materials: [{
        id: "harbor_quay",
        outputs: [
          { tier: "base", files: [
            { path: "viewer/public/textures/roman-baked/base/harbor_quay_albedo.avif" },
            { path: "viewer\\public\\textures\\roman-baked\\base\\harbor_quay_normal_roughness.avif" },
          ] },
          { path: "masters/harbor_quay_albedo_512.webp" },
        ],
      }],
    });
    const tiers = parseBakedManifest(text, BAKED)!.materials.get("harbor_quay_ashlar")!;
    expect(tiers.base!.normal.avif).toMatch(/^\/textures\/roman-baked\/base\/harbor_quay_normal_roughness\.avif\?v=\w+$/);
    expect(tiers.hero).toBeUndefined();
  });

  it("rejects paths that leave the folder, half pairs, and an HTML answer", () => {
    const parse = (files: string[]) => parseBakedManifest(JSON.stringify({ materials: { a: files } }), BAKED);
    expect(parse(["../x_albedo_256.webp", "../x_normal_256.webp"])).toBeNull();
    expect(parse(["https://e.com/x_albedo_256.webp", "https://e.com/x_normal_256.webp"])).toBeNull();
    expect(parse(["x_albedo_256.webp"])).toBeNull();
    expect(parse(["x_albedo_256.avif", "x_normal_256.webp"])).toBeNull();
    expect(parseBakedManifest("<!doctype html>", BAKED)).toBeNull();
  });

  it("changes the asset URLs when the bake changes", () => {
    const url = (text: string) => parseBakedManifest(text, BAKED)!.materials.get(STEM)!.base!.albedo.avif;
    expect(url(bakedManifest([STEM]))).toBe(url(bakedManifest([STEM])));
    expect(url(bakedManifest([STEM]))).not.toBe(url(bakedManifest([STEM, "linen_awning"])));
  });

  it("uses the legacy files when the manifest is absent", async () => {
    const { uniforms, done } = hydrate();
    expect(await done).toBe(true);
    expect(await loadBakedManifest()).toBeNull();
    expect(createIdleProceduralGate(() => {}).telemetry().activeManifestTier).toBe("legacy-webp");
    expect(fetched.filter((u) => u.endsWith(".webp"))).toHaveLength(ROMAN_TEXTURE_STEMS.length * 2);
    expect(uniforms.albedo.value.image.depth).toBe(ROMAN_TEXTURE_STEMS.length);
  });

  it("falls back to the legacy pair of one layer when its baked files do not decode", async () => {
    files.set(`${BAKED}manifest.json`, bakedManifest([STEM]));
    files.set(`${BAKED}${STEM}_albedo_256.avif`, [1, 1, 1, 255]); // Its normal map is missing in both formats.
    const { uniforms, done } = hydrate();
    expect(await done).toBe(true);
    expect(texel(uniforms.albedo.value, LAYER)[0]).toBeGreaterThan(100);
    vi.runAllTimers();
    expect(bitmaps.every((b) => b.closed === 1)).toBe(true);
  });
});

describe("Finding B: the idle procedural gate", () => {
  const flush = () => vi.advanceTimersByTimeAsync(0);

  it("skips a family while its images load and after they finish", async () => {
    const onFallback = vi.fn();
    const gate = createIdleProceduralGate(onFallback);
    let finish = (_ok: boolean) => {};
    gate.track("meadow", new Promise((r) => (finish = r)));
    expect(gate.shouldRegenerate("meadow")).toBe(false);
    finish(true);
    await flush();
    expect(gate.shouldRegenerate("meadow")).toBe(false);
    expect(gate.shouldRegenerate("brick")).toBe(true);
    expect(gate.telemetry()).toMatchObject({ skippedProceduralFamilies: ["meadow"], cpuSavedMsEstimate: 20.5 });
    expect(onFallback).not.toHaveBeenCalled();
  });

  it("regenerates a family whose images failed before its turn", async () => {
    const gate = createIdleProceduralGate(() => {});
    gate.track("roof", Promise.resolve(true));
    gate.track("roof", Promise.reject(new Error("offline")));
    await flush();
    expect(gate.shouldRegenerate("roof")).toBe(true);
  });

  it("calls the fallback one time, after the last image, when a skipped family fails", async () => {
    const onFallback = vi.fn();
    const gate = createIdleProceduralGate(onFallback);
    let finish = (_ok: boolean) => {};
    gate.track("roof", Promise.resolve(false));
    gate.track("roof", new Promise((r) => (finish = r)));
    expect(gate.shouldRegenerate("roof")).toBe(false);
    await flush();
    expect(onFallback).not.toHaveBeenCalled();
    finish(false);
    await flush();
    expect(onFallback.mock.calls).toEqual([["roof"]]);
    expect(gate.telemetry()).toMatchObject({ skippedProceduralFamilies: [], cpuSavedMsEstimate: 0 });
  });

  it("estimates the full audited pass when all six families are skipped", () => {
    const gate = createIdleProceduralGate(() => {});
    for (const family of IDLE_PROCEDURAL_FAMILIES) {
      gate.track(family, Promise.resolve(true));
      gate.shouldRegenerate(family);
    }
    expect(gate.telemetry().cpuSavedMsEstimate).toBe(122.9);
  });
});

describe("Finding C: packed roughness", () => {
  it("detects roughness in the alpha of a normal map", () => {
    expect(hasPackedRoughness([128, 128, 255, 255, 128, 128, 255, 255])).toBe(false);
    expect(hasPackedRoughness([128, 128, 255, 255, 128, 128, 255, 249])).toBe(true);
  });

  it("copies a packed pair without a change and runs the heuristic only for legacy layers", async () => {
    files.set(`${BAKED}manifest.json`, bakedManifest([STEM]));
    serveBaked(STEM, 256, [120, 140, 250, 190]);
    const { uniforms, done } = hydrate();
    expect(await done).toBe(true);
    expect(texel(uniforms.normal.value, LAYER)).toEqual([120, 140, 250, 190]);
    expect(texel(uniforms.albedo.value, LAYER)).toEqual([200, 180, 160, 255]);

    const brick = ROMAN_TEXTURE_STEMS.indexOf("roman_brick");
    expect(texel(uniforms.normal.value, brick)[3]).toBe(Math.round((ROMAN_LAYER_ROUGHNESS[brick]! - 0.22) * 255));
  });

  it("uses the heuristic and warns when the bake lost its alpha", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    files.set(`${BAKED}manifest.json`, bakedManifest([STEM]));
    serveBaked(STEM, 256, [128, 128, 255, 255]);
    const { uniforms, done } = hydrate();
    await done;
    expect(warn).toHaveBeenCalledOnce();
    expect(texel(uniforms.normal.value, LAYER)[3]).toBeLessThan(250);
  });
});

describe("Finding D: release of decoded images", () => {
  it("shares one decode and closes it after the last release", async () => {
    const [a, b] = await Promise.all([acquireDecodedImage(legacy.albedo), acquireDecodedImage(legacy.albedo)]);
    expect(fetched).toEqual([legacy.albedo]);
    a!.release();
    a!.release();
    expect(bitmaps[0]!.closed).toBe(0);
    b!.release();
    vi.runAllTimers();
    expect(bitmaps[0]!.closed).toBe(1);
    expect(_decodeCacheSizeForTests()).toBe(0);
  });

  it("keeps a released image for a short time, so the next texture of the idle queue shares it", async () => {
    (await acquireDecodedImage(legacy.albedo))!.release();
    vi.advanceTimersByTime(3000);
    const next = await acquireDecodedImage(legacy.albedo);
    vi.runAllTimers();
    expect(next!.image).toBe(bitmaps[0]);
    expect(bitmaps[0]!.closed).toBe(0);
    expect(fetched).toEqual([legacy.albedo]);
  });

  it("does not remember a failed URL", async () => {
    expect(await acquireDecodedImage("/late.webp")).toBeNull();
    files.set("/late.webp", [1, 2, 3, 255]);
    expect(await acquireDecodedImage("/late.webp")).not.toBeNull();
  });

  it("holds no decoded image after the array hydration, also when it is disposed during the load", async () => {
    await hydrate().done;
    let disposed = false;
    const late = hydrate({ isDisposed: () => disposed });
    disposed = true;
    expect(await late.done).toBe(false);
    vi.runAllTimers();
    expect(bitmaps.length).toBeGreaterThan(0);
    expect(bitmaps.every((b) => b.closed === 1)).toBe(true);
    expect(_decodeCacheSizeForTests()).toBe(0);
  });

  it("closes the image of a single texture only after its upload", async () => {
    const uploaded = new Texture();
    expect(await upgradeTexture(uploaded, legacy.albedo, { renderer: uploader() })).toBe(true);
    vi.runAllTimers();
    expect(bitmaps[0]!.closed).toBe(1);
    expect(uploaded.image).toBeNull();
    expect(uploaded.onUpdate).toBeNull();

    const notUploaded = new Texture();
    await upgradeTexture(notUploaded, legacy.albedo, { renderer: { initTexture: () => {} } });
    vi.runAllTimers();
    expect(notUploaded.image).toBe(bitmaps[1]);
    expect(bitmaps[1]!.closed).toBe(0);
    expect(_decodeCacheSizeForTests()).toBe(0);
  });

  it("loads a released texture again when the browser restores the WebGL context", async () => {
    const domElement = new EventTarget();
    const renderer = { ...uploader(), domElement };
    await upgradeTexture(new Texture(), legacy.albedo, { renderer });
    domElement.dispatchEvent(new Event("webglcontextrestored"));
    await vi.waitFor(() => expect(renderer.initTexture).toHaveBeenCalledTimes(2));
  });
});

describe("Finding E: replacement of array textures", () => {
  it("makes a new texture with the same sampler state and disposes the old one in a later task", () => {
    const { albedoArray: old } = createPlaceholderPbrArrayPair();
    const disposed = vi.fn();
    old.addEventListener("dispose", disposed);
    const renderer = { initTexture: vi.fn() };
    const next = replaceDataArrayTexture(old, new Uint8Array(4 * 4 * 27 * 4), 4, 4, 27, { maxAniso: 8, renderer });

    expect(next).not.toBe(old);
    expect(next.source).not.toBe(old.source);
    expect(old.image.width).toBe(1);
    for (const key of ["format", "type", "internalFormat", "colorSpace", "wrapS", "wrapT", "wrapR", "minFilter",
      "magFilter", "generateMipmaps", "flipY", "premultiplyAlpha", "unpackAlignment"] as const) {
      expect(next[key], key).toBe(old[key]);
    }
    expect(next).toMatchObject({ colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter, anisotropy: 8, isDataArrayTexture: true });
    expect(renderer.initTexture).toHaveBeenCalledWith(next);
    expect(disposed).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(disposed).toHaveBeenCalledOnce();
  });

  it("rejects data of the wrong size", () => {
    const { albedoArray } = createPlaceholderPbrArrayPair();
    expect(() => replaceDataArrayTexture(albedoArray, new Uint8Array(8), 4, 4, 27)).toThrow(RangeError);
  });

  it("puts new textures into the uniforms and does not resize the placeholders", async () => {
    const { albedoArray, normalArray, uniforms, done } = hydrate();
    await done;
    expect(uniforms.albedo.value).not.toBe(albedoArray);
    expect(uniforms.normal.value).not.toBe(normalArray);
    expect(uniforms.normal.value.image.width).toBe(64);
    expect(albedoArray.image.width).toBe(1);
  });

  it("disposes the old storage before an in-place change, which materials.ts uses until it is wired", async () => {
    const { albedoArray, normalArray } = createPlaceholderPbrArrayPair();
    const widthAtDispose: number[] = [];
    albedoArray.addEventListener("dispose", () => widthAtDispose.push(albedoArray.image.width));
    expect(await hydratePbrArrayPair(albedoArray, normalArray, { size: 64 })).toBe(true);
    expect(widthAtDispose).toEqual([1]);
    expect(albedoArray.image.width).toBe(64);
  });
});

describe("Path C: street-level GLSL", () => {
  const apply = microDetailApplyGlsl({ worldPos: "vP", worldNormal: "vN", relief: "mapN", stone: "1.0", wet: "1.0", waterY: "-0.58" });

  it("passes the static check for GLSL ES 1.00", () => {
    expect(validateMicroDetailGlsl()).toEqual({ ok: true, errors: [] });
    expect(validateMicroDetailGlsl(apply)).toEqual({ ok: true, errors: [] });
  });

  it("fades out between 18 m and 52 m and under both whiteouts", () => {
    expect(apply).toContain(
      "float microMask = (1.0 - smoothstep(18.0, 52.0, vCamDist)) * (1.0 - max(uWhiteout, uStageWhiteout));",
    );
    expect(ERIDU_MICRO_DETAIL_GLSL).toContain("if (microMask * max(stone, wet) > 0.004) {");
  });

  it("keeps the camera distance of a host that has it", () => {
    const host = { worldPos: "p", worldNormal: "n", relief: "r", stone: "1.0" };
    expect(microDetailApplyGlsl(host)).toContain("float vCamDist = length(vViewPosition);");
    expect(microDetailApplyGlsl({ ...host, hasCamDistVarying: true })).not.toContain("float vCamDist");
  });

  it.each([
    ["textureLod(m, uv, 0.0)", "WebGL2 texture call"],
    ["texelFetch(m, p, 0)", "WebGL2 texture call"],
    ["uniform sampler2D uExtra;", "texture sampler"],
    ["float a = fwidth(b);", "derivative"],
    ["float a = b / c;", "unguarded division"],
    ["float a = b / 0.0;", "unguarded division"],
    ["float a = b / max(c, d);", "unguarded division"],
    ["vec3 n = normalize(v);", "normalize"],
    ["float a = pow(b, 2.0);", "undefined input range"],
    ["float a = smoothstep(1.0, 0.5, b);", "smoothstep"],
    ["float a = b * 2;", "integer literal"],
    ["for (;;) {}", "loop"],
    ["{", "unbalanced"],
  ])("rejects %s", (code, reason) => {
    expect(validateMicroDetailGlsl(code).errors.join()).toContain(reason);
  });

  it("accepts guarded divisions and ignores comments", () => {
    const code = "float a = b / max(length(v), 0.0001); // textureLod(x) / y\nfloat c = b / 2.0;";
    expect(validateMicroDetailGlsl(code)).toEqual({ ok: true, errors: [] });
  });
});
