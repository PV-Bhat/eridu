// Run from anywhere with Node and the viewer's installed sharp.
// The Rust CLI calls this same entry point after baking the float-filtered mips.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const viewer = fileURLToPath(new URL("../", import.meta.url));
const crate = resolve(viewer, "../rust/eridu-matsynth");
const cache = join(crate, "target/masters");
const original = join(viewer, "public/textures/roman");
const output = join(viewer, "public/textures/roman-baked");
const overrides = join(output, "masters");
const heroes = ["travertine_ashlar", "harbor_quay_ashlar", "coastal_rock", "roman_brick",
  "roman_flagstone", "stucco_plaster", "terracotta_tiles", "fluted_travertine"];
const sizes = { base: 256, hero: 512 };
const formats = ["avif", "webp"];
const source = readFileSync(join(viewer, "src/prototype/materials/texture-library.ts"), "utf8");
function readArray(name) {
  const match = source.match(new RegExp(name + "[^=]*=\\s*\\[([^\\]]+)\\]"));
  assert(match, "Missing loader constant " + name);
  return JSON.parse("[" + match[1].replace(/\/\/.*/g, "").replace(/,\s*$/, "") + "]");
}
const stems = readArray("ROMAN_TEXTURE_STEMS");
const baseline = readArray("ROMAN_LAYER_ROUGHNESS");
assert.equal(new Set(stems).size, 27);
assert.equal(stems.length, baseline.length);
assert(heroes.every(id => stems.includes(id)));
mkdirSync(output, { recursive: true });

function manifest(dir) {
  const file = join(dir, "manifest.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}
function pair(dir, id, suffix = "", ext = ".png") {
  return ["_albedo", ext === ".png" ? "_normal_roughness" : "_normal"]
    .map(channel => join(dir, id + channel + suffix + ext));
}
function override(id) {
  const files = pair(overrides, id);
  if (!files.some(f => existsSync(f))) return null;
  assert(files.every(f => existsSync(f)), "Incomplete master pair for " + id);
  return files;
}
if (heroes.slice(0, 6).some(id => !override(id) && !manifest(cache)?.materials[id])) {
  execFileSync("cargo", ["run", "--release", "--locked", "--", "--masters-only"],
    { cwd: crate, stdio: "inherit" });
}
const generated = manifest(cache);
const custom = manifest(overrides);
const legacy = {
  source: "ERiDU viewer/public/textures/roman, original 512 px WebP pairs",
  roughnessSource: "ROMAN_LAYER_ROUGHNESS in viewer/src/prototype/materials/texture-library.ts",
  packedRoughnessInAlpha: false, materials: {},
};
const baked = {
  version: 1, packedRoughnessInAlpha: true, resolutions: sizes,
  albedo: "sRGB", normal: "OpenGL tangent RGB, linear perceptual roughness A, straight alpha",
  filter: "Linear light box, normalized mean normal, Toksvig variance added to mean r^4",
  upstream: generated?.upstream ?? custom?.upstream ?? null, materials: {},
};
async function decode(file, side, channels) {
  const { data, info } = await sharp(file, { failOn: "warning" }).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [side, side, channels],
    typeof file === "string" ? file : "encoded image");
  return data;
}

const linear = Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4);
const srgb = x => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));

// For legacy maps without height, preserve the pigment. Estimate additional
// roughness from surface slope and unresolved normal variance only.
function filter(rgb, normal, width, side, roughness) {
  const step = width / side, count = step ** 2, channels = normal.length / width ** 2;
  const albedo = Buffer.alloc(side ** 2 * 3), packed = Buffer.alloc(side ** 2 * 4);
  for (let p = 0; p < side ** 2; p++) {
    const start = (Math.floor(p / side) * width + p % side) * step;
    let r = 0, g = 0, b = 0, x = 0, y = 0, z = 0, r4 = 0;
    for (let j = 0; j < step; j++) for (let k = 0; k < step; k++) {
      const i = start + j * width + k, o = channels * i;
      r += linear[rgb[3 * i]];
      g += linear[rgb[3 * i + 1]];
      b += linear[rgb[3 * i + 2]];
      const nx = normal[o] - 127.5, ny = normal[o + 1] - 127.5, nz = normal[o + 2] - 127.5;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      x += nx / len;
      y += ny / len;
      z += nz / len;
      const finish = channels === 4 ? normal[o + 3] / 255 : Math.min(0.98, roughness + 0.16 * (1 - nz / len));
      r4 += finish ** 4;
    }
    const length = Math.max(1e-8, Math.sqrt(x * x + y * y + z * z));
    const variance = Math.max(0, count / length - 1);
    albedo[3 * p] = srgb(r / count);
    albedo[3 * p + 1] = srgb(g / count);
    albedo[3 * p + 2] = srgb(b / count);
    packed[4 * p] = Math.round(127.5 * (1 + x / length));
    packed[4 * p + 1] = Math.round(127.5 * (1 + y / length));
    packed[4 * p + 2] = Math.round(127.5 * (1 + z / length));
    packed[4 * p + 3] = Math.round(255 * Math.min(1, r4 / count + variance) ** 0.25);
  }
  return [albedo, packed];
}

const stats = {};
function checkNormals(data, reference, file, format) {
  let lo = 255, hi = 0, angle = 0, alpha = 0, lengthError = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    lo = Math.min(lo, a);
    hi = Math.max(hi, a);
    alpha += Math.abs(a - reference[i + 3]);
    let dot = 0, d2 = 0, r2 = 0;
    for (let c = i; c < i + 3; c++) {
      const v = data[c] - 127.5, u = reference[c] - 127.5;
      dot += u * v;
      d2 += v * v;
      r2 += u * u;
    }
    lengthError += Math.abs(Math.sqrt(d2) / 127.5 - 1);
    angle += Math.acos(Math.max(-1, Math.min(1, dot / Math.sqrt(d2 * r2)))) * 180 / Math.PI;
  }
  const pixels = data.length / 4;
  if (angle / pixels >= (format === "webp" ? 12 : 8) || alpha / pixels >= 8) return null;
  assert(lo < 255 && hi > 0 && angle / pixels < 12 && alpha / pixels < 8,
    file + " failed normal/alpha check " + [lo, hi, angle / pixels, alpha / pixels]);
  const s = stats[format] ??= { pixels: 0, angle: 0, alpha: 0, lengthError: 0 };
  s.pixels += pixels;
  s.angle += angle;
  s.alpha += alpha;
  s.lengthError += lengthError;
  return [lo, hi];
}

async function encode(id, side, channel, format, raw) {
  const isNormal = channel === "normal_roughness";
  const name = id + "_" + channel + "_" + side + "." + format;
  const path = join(output, name);
  const channels = isNormal ? 4 : 3;
  const img = sharp(raw, { raw: { width: side, height: side, channels } });
  if (format === "avif") {
    img.avif({ quality: isNormal ? 53 : 39, effort: 5, chromaSubsampling: "4:4:4" });
  } else {
    img.webp({ quality: isNormal ? 65 : 60, alphaQuality: 25, smartSubsample: true, effort: 5 });
  }
  // Inspect bytes before opening the destination. On Windows libvips can
  // retain a mapping on a decoded file and block a higher-quality retry.
  let encoded = await img.toBuffer();
  const decoded = await decode(encoded, side, channels);
  const info = { file: name, bytes: encoded.length };
  if (isNormal) {
    info.alphaRange = checkNormals(decoded, raw, name, format);
    if (!info.alphaRange && format === "avif") {
      encoded = await sharp(raw, { raw: { width: side, height: side, channels } })
        .avif({ quality: 76, effort: 5, chromaSubsampling: "4:4:4" }).toBuffer();
      info.bytes = encoded.length;
      info.alphaRange = checkNormals(await decode(encoded, side, channels), raw, name, format);
      assert(info.alphaRange, name);
      console.log("Used high quality AVIF for", name);
    } else if (!info.alphaRange) {
      // WebP 4:2:0 can erase alternating slopes. Switch that map to RGB
      // coding with explicit five-bit quantization and no chroma subsampling.
      const reduced = raw.map(v => Math.round(Math.round(v * 31 / 255) * 255 / 31));
      encoded = await sharp(reduced, { raw: { width: side, height: side, channels } })
        .webp({ lossless: true, effort: 5 }).toBuffer();
      info.bytes = encoded.length;
      info.alphaRange = checkNormals(await decode(encoded, side, channels), raw, name, format);
      assert(info.alphaRange, name);
      console.log("Used RGB WebP for", name);
    }
  }
  writeFileSync(path, encoded);
  return info;
}

const totals = { original: 0, baseAVIF: 0, heroAVIF: 0, baseWebP: 0, heroWebP: 0 };
const rows = [];
async function processMaterial(id, index) {
  const old = pair(original, id, "", ".webp");
  const [a, n] = await Promise.all(old.map(f => decode(f, 512, 3)));
  const [albedoBytes, normalBytes] = old.map(f => statSync(f).size);
  legacy.materials[id] = { albedoBytes, normalBytes, roughness: baseline[index], seed: null, tileMeters: null };
  const row = { id, ...totals, original: albedoBytes + normalBytes };
  const master = override(id);
  const recipe = (master ? custom : generated)?.materials[id];
  const entry = baked.materials[id] = {
    source: master ? "masters override" : recipe ? "Matsynth" : "legacy WebP",
    seed: recipe?.seed ?? null, tileMeters: recipe ? Number(recipe.tileMeters.toFixed(4)) : null,
    roughnessSource: master || recipe ? "master alpha" : "layer calibration + normal slope",
    ...(!recipe && !master ? { calibratedRoughness: baseline[index] } : {}),
  };
  if (master && custom?.upstream) entry.upstream = custom.upstream;
  const inputs = master ? [await decode(master[0], 1024, 3), await decode(master[1], 1024, 4)] : [a, n];
  for (const [tier, side] of Object.entries(sizes)) {
    if (tier === "hero" && !heroes.includes(id)) continue;
    const files = pair(cache, id, "_" + side);
    const maps = recipe && !master
      ? [await decode(files[0], side, 3), await decode(files[1], side, 4)]
      : filter(...inputs, master ? 1024 : 512, side, baseline[index]);
    const level = entry[tier] = { albedo: {}, normal_roughness: {} };
    for (const [i, channel] of Object.keys(level).entries()) {
      for (const format of formats) {
        const info = await encode(id, side, channel, format, maps[i]);
        level[channel][format] = info;
        row[tier + (format === "avif" ? "AVIF" : "WebP")] += info.bytes;
      }
    }
  }
  rows[index] = row;
  console.log("Verified", id);
}

// Keep peak memory and native encoder thread count bounded.
sharp.concurrency(2);
for (let i = 0; i < stems.length; i += 3) {
  await Promise.all(stems.slice(i, i + 3).map((id, k) => processMaterial(id, i + k)));
}
for (const row of rows) for (const key of Object.keys(totals)) totals[key] += row[key];
baked.bytes = totals;
for (const [dir, data] of [[original, legacy], [output, baked]]) {
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(data, null, 2) + "\n");
}
console.table([...rows, { id: "Total bytes", ...totals }]);
for (const [format, s] of Object.entries(stats)) {
  const bytes = format === "avif" ? totals.baseAVIF + totals.heroAVIF : totals.baseWebP + totals.heroWebP;
  console.log(format, { bytes, saved: totals.original - bytes, meanDegrees: s.angle / s.pixels,
    meanLengthError: s.lengthError / s.pixels, meanRoughnessError: s.alpha / (255 * s.pixels) });
}
console.log("Combined encoded bytes", totals.baseAVIF + totals.heroAVIF + totals.baseWebP + totals.heroWebP);
