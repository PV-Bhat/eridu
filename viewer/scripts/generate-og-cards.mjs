#!/usr/bin/env node
/**
 * Open ERiDU 1200x630 social cards: the white sun logo, a real golden-hour sky, and a Roman harbor city drawn in vectors.
 *
 *   og-home      the logo and the question
 *   og-bench     what a team of 20 is worth, for 5 models
 *   og-research  the Promise Gap
 *   og-explore   the 3D cities
 *   og-data      one mark for every run in the registry
 *   og-ep1       Episode 1
 *   og-guide     the interactive guide
 *   og-swarm     running your own AI swarm
 *
 * Run counts, solo equivalents and score curves are computed from the shipped JSON. `PROMISE_GAP` mirrors
 * `headcount-bench-data.ts`, and `platform-seo.test.ts` compares the two. Nothing is fetched from the network.
 *
 * Usage:
 *   node scripts/generate-og-cards.mjs               # SVG + PNG (if a rasterizer is available)
 *   node scripts/generate-og-cards.mjs --svg-only    # SVG only
 *   node scripts/generate-og-cards.mjs --only og-home,og-data
 *   node scripts/generate-og-cards.mjs --out <dir>
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parityTable, registryCounts } from "../src/bench/registry.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER_ROOT = path.resolve(HERE, "..");
const PUBLIC = path.join(VIEWER_ROOT, "public");
const DEFAULT_OUT_DIR = path.join(PUBLIC, "brand", "og");
const WIDTH = 1200;
const HEIGHT = 630;

/** Share of commitments not kept, by team size. Change it in `headcount-bench-data.ts` first. */
const PROMISE_GAP = [[2, 8.6], [3, 12], [5, 16.1], [10, 19.7], [20, 24.5]];

const FOLIO = "#121826";
const WHITE = "#ffffff";
const SOFT = "#ffe9d2";
/** The dawn orange of the brand. */
const DAWN = "#f08a45";
const SERIF = "'Newsreader', Georgia, serif";
const SANS = "'Inter', 'Segoe UI', system-ui, sans-serif";
const HORIZON = 512;

// ---------------------------------------------------------------------------------------------------------------------
// The sky: the graded Poly Haven photo of the home page (CC0, "Kloppenheim 06 (Pure Sky)", see build-golden-sky.py).
// ---------------------------------------------------------------------------------------------------------------------
const SKY_FILE = path.join(PUBLIC, "sky", "golden-day.avif");
/** Shape of the photo, and where its horizon and its sun are, as shares of its height and width. */
const SKY = { ratio: 9 / 16, horizon: 0.864, sun: 0.575 };
let skyData;
const skyUrl = () => (skyData ??= `data:image/avif;base64,${fs.readFileSync(SKY_FILE).toString("base64")}`);

/** Puts the photo's horizon on ours. `zoom` 1 fits the width of the card, `pan` picks the crop, `mirror` moves the sun. */
function skyView({ zoom = 1, pan = 0.5, mirror = false }) {
  const w = WIDTH * zoom;
  const h = w * SKY.ratio;
  const x = (WIDTH - w) * pan;
  const sun = x + SKY.sun * w;
  return { x, y: HORIZON - SKY.horizon * h, w, h, mirror, sunX: Math.round(mirror ? WIDTH - sun : sun) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Drawing. A building has its own units: x from its center line, height up from the ground. Light comes from the
// right. `city` flips a building that stands right of the sun, so every lit edge faces the light in the photo.
// ---------------------------------------------------------------------------------------------------------------------
const n1 = (v) => String(Math.round(v * 10) / 10);
const range = (n) => Array.from({ length: n }, (_, i) => i);
const poly = (points, close = true) => points.map(([x, h], i) => `${i ? "L" : "M"}${n1(x)} ${n1(-h)}`).join("") + (close ? "Z" : "");
const slab = (x0, x1, h0, h1) => poly([[x0, h0], [x0, h1], [x1, h1], [x1, h0]]);
/** A highlight on a level edge. It grows from nothing at `x0` to its full weight at `x1`. */
const gleam = (x0, x1, h) => poly([[x0, h], [x1, h + 0.75], [x1, h - 0.75]]);
const seg = (x0, h0, x1, h1) => poly([[x0, h0], [x1, h1]], false);
/** The curve over an opening. `flat` below 1 gives a segmental arch. */
const curve = (x0, x1, h, flat = 1) => `M${n1(x0)} ${n1(-h)}A${n1((x1 - x0) / 2)} ${n1(((x1 - x0) / 2) * flat)} 0 0 1 ${n1(x1)} ${n1(-h)}`;
const arch = (x0, x1, h0, spring, flat = 1) => `${curve(x0, x1, spring, flat)}V${n1(-h0)}H${n1(x0)}Z`;
/** The inside of an arch that faces the light: the far jamb and the vault above it, thinning out past the crown. */
const soffit = (x0, x1, h0, spring, flat = 1) => {
  const r = (x1 - x0) / 2;
  const steps = range(10).map((i) => i / 9);
  const vault = (inset) => steps.map((t) => {
    const a = Math.PI * (1 - t * 0.72);
    const k = r - inset * (1 - t);
    return [x0 + r + k * Math.cos(a), spring + k * flat * Math.sin(a)];
  });
  return poly([[x0, h0], ...vault(0), ...vault(1.5).reverse(), [x0 + 1.5, h0]]);
};
/** Seeded noise, so that each run of this script draws the same city. */
function random(seed) {
  let a = Math.imul(seed, 0x9e3779b1);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Puts a small drawing (absolute M, L and C only) at a place. */
const stamp = (d, x, h, s, flip = 1) => {
  let i = 0;
  return d.replace(/-?\d+(?:\.\d+)?/g, (v) => (i++ % 2 ? n1(v * s - h) : n1(x + v * s * flip)));
};

const STATUE = "M-2.4 0L-1.7 -7C-2.6 -8 -2.2 -9.5 -0.9 -9.7C-1.5 -12 1.5 -12 0.9 -9.7C2.2 -9.5 2.6 -8 1.7 -7L2.4 0Z";
const ORATOR = "M-2.4 0L-1.7 -7C-2.6 -8 -2.2 -9.5 -0.9 -9.7C-1.5 -12 1.5 -12 0.9 -9.7C2 -9.7 3.6 -11.5 5.2 -13.5L5.8 -13C4.6 -10.5 3 -8.3 1.7 -7L2.4 0Z";
const HORSE =
  "M2 -13C4 -15 9 -14 13 -14.5C15 -16 16.5 -19 18.5 -21L19.5 -23L20.3 -21.2C22 -20.5 23.5 -18.5 24.5 -17L23.5 -15.8L20.8 -16.6C20 -14.5 19.5 -12.5 19 -11L23 -9L21.5 -4.5L20.2 -5L21 -8L16.5 -8.5L15.5 -4.5L16 0L14.3 0L14 -5L13.5 -8.2C10.5 -7.6 8 -7.8 6.5 -8.2L5.5 -4.8L6.5 0L4.8 0L3.8 -5L3.5 -9C2.6 -9.5 2.2 -11 2 -12C0.5 -10.5 0 -8 -0.5 -6C-1.5 -9 -0.5 -12.5 2 -13Z";

const PLANES = {
  mid: { id: "mid", dark: "#5b3d4c", light: "#d99a72", rim: "#ffdca4", rimWidth: 1.3, detail: 0.55 },
  near: { id: "near", dark: "#1d1526", light: "#c08763", rim: "#ffdfae", rimWidth: 1.5, detail: 0.7 },
};
const pen = (color, width, opacity) => `fill="none" stroke="${color}" stroke-width="${width}" stroke-opacity="${n1(opacity * 10) / 10}" stroke-linejoin="round"`;
/** What a sheet can hold, in printing order. */
const INKS = {
  back: (p) => `fill="${p.dark}"`,
  stone: (p) => `fill="url(#${p.id}-stone)" fill-rule="evenodd"`,
  tile: (p) => `fill="url(#${p.id}-tile)"`,
  leaf: (p) => `fill="url(#${p.id}-leaf)"`,
  round: () => `fill="url(#round)"`,
  sail: () => `fill="url(#sail)"`,
  dark: (p) => `fill="${p.dark}"`,
  glow: () => `fill="url(#lamp)"`,
  relief: (p) => `fill="${p.light}" fill-opacity="0.75"`,
  shadow: (p) => pen(p.dark, 0.9, p.detail * 0.75),
  light: (p) => pen(p.light, 0.9, p.detail),
  bronze: (p) => `fill="${p.dark}"`,
  rim: (p) => pen(p.rim, p.rimWidth, 0.95),
  gleam: (p) => `fill="${p.rim}"`,
};
class Sheet {
  parts = {};
  add(ink, ...paths) {
    (this.parts[ink] ??= []).push(...paths);
    return this;
  }
  print(plane) {
    return Object.entries(INKS)
      .filter(([ink]) => this.parts[ink])
      .map(([ink, style]) => {
        const paths = this.parts[ink];
        // Lines share one path. Filled shapes overlap, so each keeps its own.
        const lines = ink === "shadow" || ink === "light" || ink === "rim";
        return lines ? `<path d="${paths.join("")}" ${style(plane)}/>` : `<g ${style(plane)}>${paths.map((d) => `<path d="${d}"/>`).join("")}</g>`;
      })
      .join("");
  }
}

/** A course of molding: a lit top edge, a shadow below it, and ends that stand out from the wall. */
function cornice(a, x0, x1, h, { out = 3, depth = 4, dentils = false, rim = false } = {}) {
  a.add("stone", poly([[x0, h - depth], [x0 - out, h - 1.6], [x0 - out, h], [x1 + out, h], [x1 + out, h - 1.6], [x1, h - depth]]));
  a.add("light", seg(x0 - out, h - 0.4, x1 + out, h - 0.4)).add("shadow", seg(x0, h - depth, x1, h - depth));
  if (dentils) for (let x = x0 + 1.5; x < x1; x += 3.4) a.add("shadow", seg(x, h - depth - 0.4, x, h - depth - 2.6));
  if (rim) a.add("gleam", gleam(x0 + (x1 - x0) * 0.3, x1 + out, h));
}

/** A Corinthian column: a molded base, a swelling shaft with flutes, a leafy bell and an abacus. */
function column(a, x, h0, h1, w, { rim = false } = {}) {
  const cap = w * 1.25;
  const foot = w * 0.5;
  const top = h1 - cap;
  const belly = h0 + (h1 - h0) * 0.36;
  const right = [[x + w * 0.5, h0 + foot], [x + w * 0.51, belly], [x + w * 0.42, top]];
  a.add(
    "stone",
    slab(x - w * 0.78, x + w * 0.78, h0, h0 + foot * 0.55),
    slab(x - w * 0.64, x + w * 0.64, h0 + foot * 0.55, h0 + foot),
    poly([[x - w * 0.5, h0 + foot], [x - w * 0.51, belly], [x - w * 0.42, top], ...[...right].reverse()]),
    poly([[x - w * 0.42, top], [x - w * 0.5, top + cap * 0.45], [x - w * 0.8, h1 - cap * 0.18], [x - w * 0.8, h1], [x + w * 0.8, h1], [x + w * 0.8, h1 - cap * 0.18], [x + w * 0.5, top + cap * 0.45], [x + w * 0.42, top]]),
  );
  for (const k of [-0.27, -0.06, 0.15]) a.add("shadow", seg(x + k * w, h0 + foot + 1, x + k * w * 0.86, top - 0.6));
  a.add("shadow", seg(x - w * 0.44, top, x + w * 0.44, top), seg(x - w * 0.2, top + 1, x - w * 0.32, h1 - cap * 0.3), seg(x + w * 0.2, top + 1, x + w * 0.32, h1 - cap * 0.3));
  a.add("light", seg(x + w * 0.38, h0 + foot, x + w * 0.32, top), seg(x - w * 0.8, h1, x + w * 0.8, h1), seg(x + w * 0.44, top + 1, x + w * 0.74, h1 - cap * 0.2), seg(x - w * 0.6, h0 + foot * 0.8, x + w * 0.6, h0 + foot * 0.8));
  if (rim) a.add("rim", poly([...right, [x + w * 0.8, h1 - cap * 0.18]], false));
}

/** A colonnade under a gable: steps, columns, architrave, frieze, a carved pediment and roof statues. */
function porch(a, { w, n, hc, cw, steps = 4, rise = w * 0.19, wall = 0 }) {
  const [L, R] = [-w / 2, w / 2];
  for (const i of range(steps)) {
    const o = (steps - i) * 4 + 3;
    a.add("stone", slab(L - o, R + o, i * 2.6, (i + 1) * 2.6)).add("light", seg(L - o, (i + 1) * 2.6 - 0.3, R + o, (i + 1) * 2.6 - 0.3));
  }
  const f = steps * 2.6;
  const t = f + hc;
  const gap = (w - cw * 1.5) / (n - 1);
  const at = (i) => L + cw * 0.75 + i * gap;
  // The hall behind the columns. With `wall` 1 the outer bays stay open to the sky.
  a.add("back", slab(at(wall), at(n - 1 - wall), f, t)).add("glow", slab(-gap * 0.34, gap * 0.34, f, f + hc * 0.66)).add("bronze", slab(-gap * 0.16, gap * 0.16, f, f + hc * 0.12), stamp(ORATOR, 0, f + hc * 0.12, (hc * 0.36) / 13));
  for (const i of range(n)) column(a, at(i), f, t, cw, { rim: i === n - 1 });
  const e = hc * 0.2 + 3;
  a.add("stone", slab(L, R, t, t + e)).add("shadow", seg(L, t + e * 0.2, R, t + e * 0.2), seg(L, t + e * 0.42, R, t + e * 0.42));
  a.add("light", seg(L, t + e * 0.46, R, t + e * 0.46), seg(L, t + 0.4, R, t + 0.4));
  for (let g = L + 3; g < R - 2; g += gap / 3) a.add("light", seg(g, t + e * 0.55, g, t + e * 0.82));
  const c = t + e + 3;
  cornice(a, L, R, c, { out: 5, depth: 3.4, dentils: true });
  // The raking cornice goes around a sunk field with its carved group.
  a.add("stone", poly([[L - 5, c], [0, c + rise], [R + 5, c]])).add("dark", poly([[L + 9, c + 1.6], [0, c + rise - 4], [R - 9, c + 1.6]]));
  for (const [k, s] of [[0, 1], [-0.17, 0.78], [0.17, 0.78], [-0.33, 0.52], [0.33, 0.52], [-0.47, 0.3], [0.47, 0.3]]) {
    a.add("relief", stamp(k ? STATUE : ORATOR, k * w * 0.8, c + 1.6, ((rise - 8) * s) / 12.5));
  }
  a.add("light", seg(L - 1, c + 1.4, 0, c + rise - 2.6), seg(0, c + rise - 2.6, R + 1, c + 1.4));
  a.add("rim", poly([[-w * 0.12, c + rise * 0.76], [0, c + rise], [R + 5, c]], false));
  const s = 0.62 + w / 420;
  a.add("stone", slab(-3, 3, c + rise - 2, c + rise + 2), stamp(ORATOR, 0, c + rise + 2, s), stamp(STATUE, L - 1, c, s * 0.85), stamp(STATUE, R + 1, c, s * 0.85));
}

function temple() {
  const a = new Sheet();
  porch(a, { w: 128, n: 6, hc: 58, cw: 9, steps: 5, wall: 1 });
  // Two horses on pedestals guard the steps.
  for (const s of [-1, 1]) {
    a.add("stone", slab(s * 88 - 9, s * 88 + 9, 0, 13), slab(s * 88 - 10.5, s * 88 + 10.5, 13, 15.5), stamp(HORSE, s * 88 - s * 11, 15.5, 0.9, s)).add("light", seg(s * 88 - 10.5, 15.2, s * 88 + 10.5, 15.2));
  }
  return [a];
}

function colosseum() {
  const a = new Sheet();
  const rand = random(7);
  const R = 172;
  const tiers = [0, 34, 67, 99, 131];
  /** A point on the oval wall. The rings bow upward, as they do from the level of the river. */
  const at = (deg, h, k = 1) => {
    const t = (deg * Math.PI) / 180;
    return [R * k * Math.sin(t), h * (1 + 0.075 * Math.cos(t))];
  };
  const ring = (h, from = -90, k = 1) => range(31).map((i) => at(from + ((90 - from) * i) / 30, h, k));
  const body = poly([[-R, 0], ...ring(tiers[4]), [R, 0]]);
  a.add("stone", body).add("round", body);
  const step = 180 / 27;
  const vault = (c, half, top) => range(9).map((j) => at(c - half * Math.cos((j / 8) * Math.PI), top + half * 2.6 * Math.sin((j / 8) * Math.PI)));
  for (const i of range(27)) {
    const c = -90 + step * (i + 0.5);
    for (const t of [0, 1, 2]) {
      const h0 = tiers[t] + (t ? 4.5 : 0);
      const spring = tiers[t] + 17;
      const opening = (half, top) => poly([at(c - half, h0), ...vault(c, half, top), at(c + half, h0)]);
      a.add("dark", opening(2.2, spring));
      if (rand() < [0.62, 0.42, 0.3][t]) a.add("glow", opening(1.15, spring - 3));
      else if (t) a.add("relief", stamp(STATUE, ...at(c, h0), 0.86));
      a.add("light", poly(vault(c, 2.75, spring), false), poly([at(c, spring + 5.8), at(c, spring + 8.4)], false));
    }
    // Half columns between the bays. The attic has flat pilasters, small windows, brackets and masts for the awning.
    const p = c + step / 2;
    for (const t of [0, 1, 2, 3]) {
      a.add("light", poly([at(p + 0.3, tiers[t] + 3), at(p + 0.3, tiers[t + 1] - 5)], false), poly([at(p - 0.7, tiers[t + 1] - 5.4), at(p + 0.7, tiers[t + 1] - 5.4)], false));
      a.add("shadow", poly([at(p - 0.5, tiers[t] + 3), at(p - 0.5, tiers[t + 1] - 5)], false));
    }
    if (i % 2) a.add("dark", poly([at(c - 1, 109), at(c - 1, 115), at(c + 1, 115), at(c + 1, 109)]));
    a.add("shadow", poly([at(c, 120), at(c, 124)], false));
    if (Math.abs(c) < 86) a.add("stone", poly([at(c - 0.24, 125), at(c - 0.24, 141), at(c + 0.24, 141), at(c + 0.24, 125)]));
  }
  for (const h of tiers.slice(1)) {
    a.add("light", poly(ring(h, -90, 1.008), false), poly(ring(h - 4.6), false)).add("shadow", poly(ring(h - 1.7, -90, 1.004), false), poly(ring(h - 5.4), false));
  }
  a.add("rim", poly([at(90, tiers[4]), [R, 0]], false));
  a.add("gleam", poly([...ring(tiers[4] + 0.8, -40, 1.006), ...ring(tiers[4] - 0.8, -40, 1.006).reverse().map(([x, h], i) => [x, h + 1.6 * (i / 30)])]));
  return [a];
}

/** The great dome: a drum with niches, step rings, ribs and coffers, a lantern over the oculus, and a porch in front. */
function pantheon() {
  const a = new Sheet();
  const front = new Sheet();
  const [R, D, rise] = [82, 84, 58];
  // Side halls with half-round thermal windows, wall niches and roof statues.
  for (const s of [-1, 1]) {
    const [x0, x1] = s < 0 ? [-168, -74] : [74, 168];
    a.add("stone", slab(x0, x1, 0, 50));
    cornice(a, x0, x1, 53, { dentils: true, rim: true });
    a.add("tile", poly([[x0 - 1, 53], [x0 + 8, 64], [x1 - 8, 64], [x1 + 1, 53]]));
    for (let x = x0 + 8; x < x1 - 6; x += 4) a.add("shadow", seg(x, 54, x + (x < (x0 + x1) / 2 ? 1.6 : -1.6), 63.5));
    for (const i of range(3)) {
      const x = x0 + 17 + i * 30;
      a.add("dark", arch(x - 10, x + 10, 26, 28), arch(x - 4.5, x + 4.5, 0, 13));
      a.add("glow", arch(x - 8.6, x - 3.6, 27, 28, 1.4), arch(x - 2.4, x + 2.4, 27, 32, 1.1), arch(x + 3.6, x + 8.6, 27, 28, 1.4));
      a.add("light", curve(x - 11.5, x + 11.5, 27)).add("shadow", seg(x - 11.5, 25, x + 11.5, 25)).add("relief", stamp(STATUE, x, 1, 1.1));
      if (i < 2) for (const o of [13, 17]) a.add("light", seg(x + o, 2, x + o, 47)).add("shadow", seg(x + o - 1.4, 2, x + o - 1.4, 47));
      a.add("stone", stamp(i % 2 ? ORATOR : STATUE, x, 64, 1));
    }
    if (s > 0) a.add("rim", seg(x1, 0, x1, 50), seg(x1 - 8, 64, x1 + 1, 53));
  }
  const wall = slab(-R, R, 0, D);
  a.add("stone", wall).add("round", wall);
  for (const h of [52, 68, D]) cornice(a, -R, R, h, { dentils: h === D, rim: h === D });
  const rad = Math.PI / 180;
  for (const deg of [-72, -58, -44, -30, -16, 0, 16, 30, 44, 58, 72]) {
    const x = R * Math.sin(deg * rad);
    const w = 5.4 * Math.cos(deg * rad) + 0.6;
    a.add("dark", arch(x - w, x + w, 54, 58, 0.9), slab(x - w * 0.5, x + w * 0.5, 72, 78)).add("light", curve(x - w - 1, x + w + 1, 58, 0.95));
  }
  for (const [i, k] of [1, 0.955, 0.91].entries()) {
    const [h0, h1] = [D + i * 4.4, D + (i + 1) * 4.4];
    a.add("stone", slab(-R * k, R * k, h0, h1)).add("light", seg(-R * k, h1, R * k, h1)).add("shadow", seg(-R * k, h0 + 0.8, R * k, h0 + 0.8)).add("gleam", gleam(R * k * 0.2, R * k, h1));
  }
  const base = D + 13.2;
  const Q = R * 0.875;
  /** A point on the dome. `phi` goes around it and `lat` goes up, both in degrees. */
  const on = (phi, lat) => [Q * Math.sin(phi * rad) * Math.cos(lat * rad), base + rise * Math.sin(lat * rad) + 5 * Math.cos(phi * rad) * Math.cos(lat * rad) * Math.sin(lat * rad)];
  const side = (phi) => range(27).map((i) => on(phi, i * 3));
  const shell = poly([...side(-90), ...side(90).reverse()]);
  a.add("tile", shell).add("round", shell);
  for (const phi of range(13).map((i) => -78 + i * 13)) a.add("light", poly(side(phi + 1.6), false)).add("shadow", poly(side(phi - 0.8), false));
  for (const lat of [16, 32, 47, 61]) a.add("shadow", poly(range(25).map((i) => on(-90 + i * 7.5, lat)), false));
  a.add("rim", poly(side(90), false));
  const o = base + rise - 1;
  a.add("stone", slab(-15, 15, o - 1, o + 4), slab(-12, 12, o + 17, o + 20.5), poly([[-13, o + 20.5], [0, o + 30], [13, o + 20.5]]), stamp(ORATOR, 0, o + 29, 1.05));
  a.add("back", slab(-9, 9, o + 4, o + 17)).add("sail", slab(-9, 9, o + 4, o + 17));
  for (const x of [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5]) a.add("bronze", slab(x - 1, x + 1, o + 4, o + 17));
  a.add("light", seg(-15, o + 4, 15, o + 4), seg(-12, o + 20.2, 12, o + 20.2)).add("rim", seg(0, o + 30, 13, o + 20.5), seg(11.6, o + 4, 11.6, o + 17));
  porch(front, { w: 108, n: 8, hc: 43, cw: 6.6, rise: 22 });
  return [a, front];
}

/** Three bays, columns on pedestals, a carved frieze, an inscribed attic and a bronze four-horse chariot. */
function triumphalArch() {
  const a = new Sheet();
  const [W, H] = [62, 84];
  a.add("stone", slab(-W, W, 0, H) + arch(-16, 16, 0, 45) + arch(-46, -28, 0, 29) + arch(28, 46, 0, 29));
  a.add("gleam", soffit(-16, 16, 0, 45), soffit(-46, -28, 0, 29), soffit(28, 46, 0, 29)).add("rim", seg(W, 14, W, 66));
  for (const [x, r, s] of [[0, 18.6, 45], [-37, 11, 29], [37, 11, 29]]) {
    a.add("light", curve(x - r, x + r, s), seg(x - r - 2, s, x - r + 2.6, s), seg(x + r - 2.6, s, x + r + 2, s)).add("shadow", curve(x - r - 1.6, x + r + 1.6, s));
    a.add("stone", poly([[x - 2, s + r - 3], [x - 3, s + r + 3], [x + 3, s + r + 3], [x + 2, s + r - 3]])).add("light", seg(x + 2.6, s + r - 3, x + 3.4, s + r + 3));
  }
  // Winged figures beside the great arch, and panels above the side bays.
  for (const s of [-1, 1]) a.add("relief", poly([[s * 11, 61], [s * 21, 53], [s * 22, 60], [s * 17, 65]]), poly([[s * 31, 45], [s * 43, 45], [s * 43, 52], [s * 31, 52]]));
  for (const x of [-56, -22, 22, 56]) {
    a.add("stone", slab(x - 5.6, x + 5.6, 0, 14), slab(x - 6.6, x + 6.6, 13, 15.5)).add("light", seg(x - 6.6, 15.2, x + 6.6, 15.2), seg(x - 5.6, 2.4, x + 5.6, 2.4));
    column(a, x, 15.5, 66, 6.6, { rim: x === 56 });
    a.add("stone", slab(x - 6.4, x + 6.4, 66, 82)).add("light", seg(x + 6.2, 67, x + 6.2, 81));
    // The attic keeps its inscription clear, so only the outer columns carry a statue.
    if (Math.abs(x) > 30) a.add("stone", stamp(STATUE, x, 85, 1.5)).add("rim", seg(x + 3, 88, x + 2.6, 98));
  }
  a.add("shadow", seg(-W, 69, W, 69), seg(-W, 72, W, 72)).add("light", seg(-W, 72.6, W, 72.6));
  for (let x = -W + 3; x < W - 2; x += 5.2) a.add("relief", stamp(STATUE, x, 73, 0.52));
  cornice(a, -W, W, 85, { out: 6, depth: 5, dentils: true, rim: true });
  a.add("stone", slab(-W + 3, W - 3, 85, 112)).add("dark", slab(-29, 29, 89, 108)).add("relief", slab(-27.4, 27.4, 90.4, 106.6));
  for (const [h, w] of [[103, 23], [99.5, 21], [96, 24], [92.8, 15]]) a.add("shadow", seg(-w, h, w, h));
  a.add("light", seg(W - 3, 86, W - 3, 111));
  cornice(a, -W + 3, W - 3, 115, { out: 4, dentils: true, rim: true });
  a.add("stone", slab(-26, 26, 115, 119));
  for (const [x, h] of [[-5, 119.6], [-1.5, 119.2], [2, 118.8], [5.5, 118.4]]) a.add("bronze", stamp(HORSE, x, h, 0.94));
  a.add("bronze", poly([[-18, 122], [-19, 131], [-9, 129], [-6, 122]]), stamp(ORATOR, -13, 128, 1.15), `${curve(-17, -8.2, 122.5)}${curve(-17, -8.2, 122.5, -1)}`, stamp(STATUE, -W + 9, 115, 1), stamp(STATUE, W - 9, 115, 1));
  a.add("rim", seg(20.5, 139.4, 25.5, 134), seg(-11.4, 131, -7, 143));
  return [a];
}

/** The harbor light: a tapering tower, an eight-sided stage, a round stage and the fire. */
function pharos() {
  const a = new Sheet();
  a.add("stone", poly([[-46, 0], [-44, 12], [44, 12], [46, 0]]));
  cornice(a, -44, 44, 14, { out: 2, rim: true });
  for (const x of [-34, -20, 20, 34]) a.add("dark", arch(x - 3.4, x + 3.4, 0, 6));
  const foot = poly([[-27, 14], [-22.5, 96], [22.5, 96], [27, 14]]);
  a.add("stone", foot).add("round", foot);
  for (const [i, h] of [24, 42, 60, 78].entries()) {
    const w = 25.8 - i * 1.05;
    a.add("light", seg(-w, h - 5, w, h - 5)).add("shadow", seg(-w, h - 6.2, w, h - 6.2));
    for (const x of [-13, 0, 13]) {
      a.add("dark", arch(x - 2.6, x + 2.6, h, h + 7)).add("light", seg(x - 3.6, h - 0.8, x + 3.6, h - 0.8));
      if ((i + x) % 3 === 0) a.add("glow", arch(x - 1.5, x + 1.5, h + 0.6, h + 6.4));
    }
  }
  a.add("dark", arch(-5, 5, 14, 20)).add("glow", arch(-3.2, 3.2, 14, 19.4));
  /** A gallery on brackets, with a railing. */
  const gallery = (w, h) => {
    cornice(a, -w, w, h, { out: 5, depth: 5, dentils: true, rim: true });
    a.add("light", seg(-w - 4, h + 5.4, w + 4, h + 5.4)).add("gleam", gleam(-w * 0.2, w + 4, h + 5.6));
    const posts = Math.round((2 * w + 8) / 3.2);
    for (const i of range(posts + 1)) a.add("shadow", seg(-w - 4 + ((2 * w + 8) * i) / posts, h, -w - 4 + ((2 * w + 8) * i) / posts, h + 5.4));
  };
  gallery(22.5, 100);
  for (const x of [-25, 25]) a.add("stone", stamp(STATUE, x, 100, 1.1));
  const eight = poly([[-16, 100], [-14.5, 148], [14.5, 148], [16, 100]]);
  a.add("stone", eight).add("round", eight).add("shadow", seg(-6.6, 100, -6, 148)).add("light", seg(6.6, 100, 6, 148));
  for (const h of [110, 128]) {
    for (const x of [-10.5, 0, 10.5]) a.add("dark", arch(x - 1.9, x + 1.9, h, h + 7)).add("light", seg(x - 2.6, h - 0.6, x + 2.6, h - 0.6));
    a.add("glow", arch(-1.1, 1.1, h, h + 6.6));
  }
  gallery(14.5, 152);
  const drum = slab(-9.5, 9.5, 152, 170);
  a.add("stone", drum).add("round", drum).add("dark", arch(-2.2, 2.2, 158, 163));
  cornice(a, -9.5, 9.5, 173, { rim: true });
  a.add("glow", slab(-7, 7, 173, 187));
  for (const x of [-7.6, -2.6, 2.6, 7.6]) a.add("bronze", slab(x - 0.9, x + 0.9, 173, 187));
  cornice(a, -8.5, 8.5, 190, { out: 2.5, rim: true });
  a.add("stone", "M-9 -190C-8 -198 -3 -201 0 -204C3 -201 8 -198 9 -190Z", stamp(ORATOR, 0, 203, 1.1));
  a.add("rim", "M0 -204C3 -201 8 -198 9 -190", seg(27, 14, 22.5, 95), seg(16, 105, 14.5, 147), seg(9.5, 157, 9.5, 169));
  return [a];
}

/** Two rows of arches that carry a water channel. `n` is the number of great arches. */
const aqueduct = (n) => () => {
  const a = new Sheet();
  const span = 40;
  const W = (n * span) / 2;
  let wall = slab(-W, W, 0, 88);
  for (const i of range(n)) {
    const x = -W + i * span;
    wall += arch(x + 5, x + span - 5, 0, 40);
    a.add("gleam", soffit(x + 5, x + span - 5, 0, 40)).add("light", curve(x + 3, x + span - 3, 40), seg(x - 5.6, 39, x + 5.6, 39)).add("shadow", seg(x - 5, 37.6, x + 5, 37.6));
    // The wedge stones of the great arch, and the courses of the pier.
    for (const j of range(9)) {
      const [cos, sin] = [Math.cos((Math.PI * (j + 0.5)) / 9), Math.sin((Math.PI * (j + 0.5)) / 9)];
      a.add("shadow", seg(x + span / 2 - 15.4 * cos, 40 + 15.4 * sin, x + span / 2 - 18.6 * cos, 40 + 18.6 * sin));
    }
    for (const h of [8, 16, 24, 32]) a.add("shadow", seg(x - 5, h, x + 5, h));
    for (const k of range(3)) {
      const [u, v] = [x + (k * span) / 3 + 2.7, x + ((k + 1) * span) / 3 - 2.7];
      wall += arch(u, v, 65, 73);
      a.add("gleam", soffit(u, v, 65, 73)).add("light", curve(u - 1.1, v + 1.1, 73));
    }
  }
  a.add("stone", wall);
  cornice(a, -W, W, 64, { out: 1, depth: 3 });
  cornice(a, -W, W, 91, { out: 1.5, dentils: true });
  a.add("stone", slab(-W, W, 91, 95)).add("rim", seg(-W, 95, W, 95));
  return [a];
};

/** A bridge of flat arches with a gentle hump, cutwaters, niches and statues on the parapet. */
const bridge = (n, span = 62) => () => {
  const a = new Sheet();
  const W = (n * span) / 2;
  const deck = (x) => 27 + 9 * (1 - (x / W) ** 2);
  const top = (o) => range(41).map((i) => -W + (2 * W * i) / 40).map((x) => [x, deck(x) + o]);
  let wall = poly([[-W, 0], ...top(0), [W, 0]]);
  for (const i of range(n)) {
    const x = -W + i * span;
    const [x0, x1] = [x + 6, x + span - 6];
    const flat = (deck(x + span / 2) - 13) / ((x1 - x0) / 2);
    wall += arch(x0, x1, 0, 5, flat);
    a.add("gleam", soffit(x0, x1, 0, 5, flat)).add("light", curve(x0 - 2, x1 + 2, 5, flat));
    if (!i) continue;
    a.add("stone", poly([[x - 8, 0], [x - 6, 9], [x, 13], [x + 6, 9], [x + 8, 0]])).add("light", poly([[x, 13], [x + 6, 9], [x + 8, 0]], false));
    a.add("dark", arch(x - 3, x + 3, 15, 20)).add("relief", stamp(STATUE, x, 15, 0.7));
    a.add("stone", slab(x - 2.6, x + 2.6, deck(x), deck(x) + 8), stamp(STATUE, x, deck(x) + 8, 0.95)).add("rim", seg(x + 1.8, deck(x) + 8, x + 1.6, deck(x) + 16));
  }
  a.add("stone", wall, poly([...top(4), ...top(0).reverse()]));
  a.add("light", poly(top(0), false)).add("shadow", poly(top(-1.4), false)).add("rim", poly(top(4), false));
  return [a];
};

/** A long hall from its side: an arcade, a lean-to roof, upper windows and a ridge with palmettes. */
function basilica() {
  const a = new Sheet();
  const W = 104;
  a.add("stone", slab(-W, W, 0, 38), slab(-W + 14, W - 14, 38, 68));
  for (const i of range(13)) {
    const x = -W + 8 + i * 15.7;
    a.add("dark", arch(x - 5, x + 5, 0, 18)).add("light", curve(x - 6, x + 6, 18), seg(x + 7.8, 0, x + 7.8, 30)).add("shadow", seg(x + 6.8, 0, x + 6.8, 30));
    if (i % 3 !== 1) a.add("glow", arch(x - 2.8, x + 2.8, 0, 16));
    if (i === 0 || i === 12) continue;
    a.add("dark", arch(x - 3.6, x + 3.6, 49, 57)).add("light", seg(x - 5, 48, x + 5, 48));
    if (i % 2) a.add("glow", arch(x - 2.3, x + 2.3, 50, 56.6));
  }
  cornice(a, -W, W, 35, { dentils: true });
  a.add("tile", poly([[-W - 3, 35], [-W + 14, 47], [W - 14, 47], [W + 3, 35]]), poly([[-W + 9, 68], [-W + 26, 88], [W - 26, 88], [W - 9, 68]]));
  for (let x = -W + 2; x < W; x += 4.2) a.add("shadow", seg(x, 35.6, x * 0.87, 46.6), seg(x * 0.9, 69, x * 0.77, 87.4));
  cornice(a, -W + 14, W - 14, 69, { out: 5, dentils: true });
  for (let x = -W + 26; x <= W - 25; x += 7.8) a.add("stone", poly([[x - 1.5, 88], [x, 92], [x + 1.5, 88]]));
  a.add("rim", seg(-W + 26, 88, W - 26, 88), seg(W - 26, 88, W - 9, 68), seg(W - 14, 47, W + 3, 35), seg(W, 0, W, 31));
  a.add("stone", stamp(ORATOR, W - 26, 88, 1), stamp(ORATOR, -W + 26, 88, 1));
  return [a];
}

/** A victory column. A carved band climbs it to a statue. */
function victoryColumn() {
  const a = new Sheet();
  a.add("stone", slab(-13, 13, 0, 18), slab(-9, 9, 18, 23), poly([[-6.5, 23], [-5.6, 128], [-10, 134], [-10, 137], [10, 137], [10, 134], [5.6, 128], [6.5, 23]]), slab(-4.5, 4.5, 137, 144), stamp(ORATOR, 0, 144, 1.5));
  a.add("round", slab(-6.5, 6.5, 23, 128)).add("dark", slab(-3, 3, 0, 10));
  for (const h of range(17).map((i) => 26 + i * 6)) a.add("shadow", seg(-6.3, h, 6.3, h + 3.4)).add("light", seg(-6.3, h + 1.1, 6.3, h + 4.5));
  cornice(a, -13, 13, 18, { out: 2, rim: true });
  a.add("rim", seg(6.5, 23, 5.6, 128), seg(2.4, 146, 2.3, 156));
  return [a];
}

/** A town house. The seed picks its size, roof and windows, and gives some an open loggia or a roof tower. */
const house = (seed) => () => {
  const a = new Sheet();
  const rand = random(seed);
  const w = 21 + rand() * 19;
  const floors = 2 + Math.floor(rand() * 2.4);
  const h = floors * 13 + 3;
  const bays = Math.max(3, Math.round(w / 6));
  const loggia = rand() < 0.45;
  a.add("stone", slab(-w, w, 0, h));
  for (const f of range(floors)) {
    const g = f * 13;
    if (f) a.add("light", seg(-w, g + 1, w, g + 1)).add("shadow", seg(-w, g, w, g));
    for (const i of range(bays)) {
      const x = -w + ((i + 0.5) * 2 * w) / bays;
      const lit = rand() < 0.4;
      if (f === 0 || (loggia && f === floors - 1)) {
        const s = Math.min(4.6, w / bays - 1.5);
        const sill = g + (f ? 3 : 0);
        a.add("dark", arch(x - s, x + s, sill, g + 11 - s));
        if (lit) a.add("glow", arch(x - s + 1.1, x + s - 1.1, sill, g + 10 - s));
      } else {
        a.add("dark", slab(x - 1.8, x + 1.8, g + 4, g + 10)).add("light", seg(x - 2.6, g + 3.6, x + 2.6, g + 3.6));
        if (lit) a.add("glow", slab(x - 1.1, x + 1.1, g + 4.4, g + 9.6));
      }
    }
  }
  const pitch = 7 + rand() * 4;
  const hip = rand() < 0.6 ? w * 0.42 : 0;
  const eave = w + 3.4;
  a.add("tile", poly([[-eave, h], [-hip, h + pitch], [hip, h + pitch], [eave, h]]));
  for (let x = -w; x < w + 1; x += 3.6) {
    const up = pitch * Math.min(1, (eave - Math.abs(x * 0.7)) / (eave - hip));
    a.add("shadow", seg(x, h + 0.4, x * 0.7, h + up - 0.5));
  }
  a.add("shadow", seg(-eave, h - 0.6, eave, h - 0.6)).add("light", seg(-eave, h + 0.5, eave, h + 0.5));
  a.add("rim", poly([[-hip, h + pitch], [hip, h + pitch], [eave, h]], false), seg(w, 1, w, h - 1));
  if (rand() < 0.4) {
    const x = -w * 0.35;
    const t = h + pitch;
    a.add("stone", slab(x - 5.5, x + 5.5, h, t + 11)).add("dark", arch(x - 3.6, x - 0.6, t + 2, t + 6), arch(x + 0.6, x + 3.6, t + 2, t + 6)).add("tile", poly([[x - 7.5, t + 11], [x, t + 16], [x + 7.5, t + 11]]));
    a.add("rim", poly([[x, t + 16], [x + 7.5, t + 11]], false), seg(x + 5.5, t, x + 5.5, t + 10.5));
  }
  return [a];
};

const cypress = (seed, h = 62) => () => {
  const a = new Sheet();
  const rand = random(seed);
  const side = (s) =>
    range(15).map((i) => {
      const t = i / 14;
      const w = h * 0.105 * Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.9)) ** 0.75 * (1 - t * 0.35);
      return [s * (w * (0.84 + rand() * 0.32) + (i % 2 ? 0.7 : 0)), 3 + t * (h - 3)];
    });
  const [left, right] = [side(-1), side(1)];
  a.add("leaf", slab(-0.9, 0.9, 0, 5), poly([...left, [0.3, h + 3], ...[...right].reverse()]));
  for (const i of range(9)) a.add("shadow", seg(h * (rand() * 0.07 - 0.05), 8 + i * h * 0.09, h * (rand() * 0.06 - 0.03), 14 + i * h * 0.09));
  a.add("rim", poly(right.slice(1, 11), false));
  return [a];
};

/** A stone pine: a trunk that forks under a flat crown of clumps. */
const pine = (seed, h = 74) => () => {
  const a = new Sheet();
  const rand = random(seed);
  const y = (k) => n1(-h * k);
  a.add("leaf", `M-2.2 0C-1.5 ${y(0.3)} -3 ${y(0.5)} -1 ${y(0.62)}L-15 ${y(0.8)}L-13 ${y(0.82)}L0 ${y(0.68)}L3 ${y(0.84)}L5 ${y(0.84)}L2 ${y(0.66)}L16 ${y(0.81)}L17 ${y(0.79)}L2 ${y(0.58)}C1 ${y(0.4)} 2 ${y(0.2)} 2.6 0Z`);
  a.add("leaf", poly([[-h * 0.36, h * 0.81], [-h * 0.2, h * 0.92], [h * 0.2, h * 0.92], [h * 0.36, h * 0.81]]));
  for (const i of range(15)) {
    const u = -1 + (i * 2) / 14;
    const [x, c] = [u * h * 0.38, h * (0.82 + 0.13 * (1 - u * u)) + (rand() - 0.5) * 3];
    const [rx, ry] = [h * (0.075 + rand() * 0.04), h * (0.045 + rand() * 0.025)];
    a.add("leaf", `${curve(x - rx, x + rx, c, ry / rx)}${curve(x + rx, x - rx, c, ry / rx).replace("M", "L")}Z`);
    if (u > -0.55) a.add(u > 0.15 ? "rim" : "light", `M${n1(x)} ${n1(-c - ry)}A${n1(rx)} ${n1(ry)} 0 0 1 ${n1(x + rx * 0.9)} ${n1(-c - ry * 0.4)}`);
  }
  a.add("rim", seg(2.4, 3, 1.4, h * 0.56));
  return [a];
};

/** A quay: a river wall with a coping, stone courses, drains and mooring posts. */
const quay = (w, seed = 3) => () => {
  const a = new Sheet();
  const rand = random(seed);
  const W = w / 2;
  a.add("stone", slab(-W, W, -1, 12)).add("light", seg(-W, 9.6, W, 9.6)).add("shadow", seg(-W, 8.8, W, 8.8), seg(-W, 4.8, W, 4.8)).add("rim", seg(-W, 12, W, 12));
  for (let x = -W + 6; x < W - 4; x += 11 + rand() * 7) a.add("shadow", seg(x, 4.8, x, 8.8), seg(x + 5, 0, x + 5, 4.8));
  for (let x = -W + 22; x < W - 26; x += 58 + rand() * 34) a.add("dark", arch(x - 3.4, x + 3.4, 0, 2.6)).add("light", curve(x - 4.4, x + 4.4, 2.6)).add("stone", slab(x + 20, x + 22.4, 12, 16));
  return [a];
};

/** A coaster with a lateen sail: a planked hull, a mast, a long yard, rigging and its crew. */
function lateen() {
  const a = new Sheet();
  a.add("bronze", "M-30 -10C-26 -2 -18 1 -4 1C12 1 24 -2 33 -13L29 -12C20 -7 8 -6 -6 -6C-16 -6 -24 -7 -30 -10Z", poly([[-2.2, 5], [1, 62], [2.4, 62], [1, 5]]), poly([[-27, 8], [-24, 15], [-15, 13], [-14, 6]]), poly([[-27, 16], [26, 88], [27, 87], [-26, 15]]), stamp(STATUE, -9, 6, 0.85), stamp(STATUE, 16, 7, 0.8));
  a.add("sail", "M-25 -19C-14 -34 4 -60 24 -85C26 -58 22 -36 13 -13C2 -20 -11 -21 -25 -19Z");
  a.add("shadow", "M-8 -20C2 -36 14 -56 23 -78", "M3 -17C11 -34 18 -52 23.5 -70", seg(1.6, 62, 30, 11), seg(1.6, 62, -28, 11));
  a.add("light", "M-27 -7C-20 -4 -10 -3 2 -3C14 -3 22 -5 29 -10").add("rim", "M24 -85C26 -58 22 -36 13 -13", "M12 -0.5C20 -2.5 27 -6 33 -13");
  return [a];
}

/** Hills on the horizon, with a far aqueduct, villas and rows of cypresses, all in one hazy tone. */
function hills(sunX) {
  const ridge = (seed, base, amp) => {
    const rand = random(seed);
    const waves = range(5).map((i) => [rand() * 6.3, (i + 1) * (0.0026 + rand() * 0.0016), amp / (i + 1.4)]);
    // The hills open below the sun, so that the light keeps its place.
    return (x) => (base + waves.reduce((sum, [p, f, w]) => sum + Math.sin(x * f + p) * w, 0)) * (1 - 0.8 * Math.exp(-(((x - sunX) / 150) ** 2)));
  };
  const [far, close] = [ridge(5, 50, 15), ridge(12, 28, 10)];
  const shape = (at) => poly([[0, 0], ...range(121).map((i) => [i * 10, at(i * 10)]), [1200, 0]]);
  const rand = random(31);
  let town = "";
  for (let x = 6; x < 1200; x += 6 + rand() * 12) {
    if (Math.abs(x - sunX) < 110) continue;
    const h = close(x);
    const kind = rand();
    if (kind < 0.5) town += poly([[x - 1.3, h - 1], [x - 0.9, h + 5], [x, h + 8 + rand() * 4], [x + 0.9, h + 5], [x + 1.3, h - 1]]);
    else if (kind < 0.86) town += poly([[x - 5, h - 3], [x - 5, h + 3.4], [x - 5.8, h + 3.4], [x, h + 5.8], [x + 5.8, h + 3.4], [x + 5, h + 3.4], [x + 5, h - 3]]);
    else town += slab(x - 6, x + 6, h - 3, h + 5) + poly([[x - 7, h + 5], [x, h + 8.4], [x + 7, h + 5]]) + slab(x + 9, x + 12, h - 3, h + 10);
  }
  // The aqueduct crosses a valley on the side away from the sun.
  const from = sunX > WIDTH / 2 ? 330 : 700;
  const water = slab(from, from + 190, 14, 47) + range(16).map((i) => arch(from + 2 + i * 11.8, from + 11 + i * 11.8, 14, 38)).join("");
  return `<path d="${shape(far)}" fill="url(#ridge-far)"/><path d="${water}" fill="#a26a62" fill-rule="evenodd"/><path d="${seg(from, 47, from + 190, 47)}" stroke="#ffd9a0" stroke-width="0.8"/><path d="${shape(close)}" fill="url(#ridge-near)"/><path d="${town}" fill="#8b5a5c"/>`;
}

/** Sunlight on the water: short strokes in a path that is narrow at the horizon and opens toward the viewer. */
function glints(sunX) {
  const rand = random(77);
  const d = range(230).map((i) => {
    const t = (i / 230) ** 1.35;
    const y = HORIZON + 5 + t * 92;
    const x = sunX + (rand() + rand() + rand() - 1.5) * (34 + t * 190);
    const w = (3 + rand() * 15) * (0.55 + t * 1.5);
    const h = 0.35 + t * 1.1 * rand();
    return `M${n1(x - w)} ${n1(y)}Q${n1(x)} ${n1(y - h)} ${n1(x + w)} ${n1(y)}Q${n1(x)} ${n1(y + h)} ${n1(x - w)} ${n1(y)}Z`;
  });
  return `<path d="${d.join("")}" fill="url(#glint)"/>`;
}

/**
 * The city on the water, and its broken reflection. `view` moves and scales the plan of the city. An item is
 * [building, x, height of its ground, size]; the later ones stand in front. Boats are placed on the card itself.
 */
function city({ sunX, view, mid, near, boats = [] }) {
  const place = (plane) => ([draw, x, ground = 0, size = 1]) => {
    const px = view.x + x * view.s;
    const s = view.s * size;
    return `<g transform="translate(${n1(px)} ${n1(HORIZON - ground * view.s)}) scale(${(px > sunX ? -s : s).toFixed(3)} ${s.toFixed(3)})">${draw().map((sheet) => sheet.print(plane)).join("")}</g>`;
  };
  // The slopes under the second row.
  const lift = (x) => Math.max(0, ...mid.map(([, mx, ground = 0]) => ground * view.s * Math.max(0, 1 - Math.abs(view.x + mx * view.s - x) / (110 * view.s)) ** 0.5));
  const slope = poly([[0, -4], ...range(151).map((i) => [i * 8, lift(i * 8)]), [1200, -4]]);
  const boat = lateen()[0].print(PLANES.near);
  return `<g id="city">
    <g transform="translate(0 ${HORIZON})">${hills(sunX)}<path d="${slope}" fill="url(#mid-ground)"/></g>
    ${mid.map(place(PLANES.mid)).join("\n    ")}
    <rect y="${HORIZON - 120}" width="${WIDTH}" height="124" fill="url(#haze)"/>
    ${near.map(place(PLANES.near)).join("\n    ")}
  </g>
  <g mask="url(#mirror-mask)"><g filter="url(#ripple)"><use href="#city" transform="translate(0 ${n1(HORIZON * 1.62)}) scale(1 -0.62)"/></g></g>
  ${glints(sunX)}
  ${boats.map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${x > sunX ? -s : s} ${s})"><g transform="scale(1 -0.5)" opacity="0.3">${boat}</g>${boat}</g>`).join("\n  ")}`;
}

const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(PUBLIC, ...parts), "utf8"));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const millions = (score, digits = 1) => `${(score / 1e6).toFixed(digits)}M`;

function loadGroundedData() {
  const { runs } = readJson("corpus", "bench-registry.json");
  const landing = readJson("corpus", "landing-series.json");
  const ep1 = readJson("episodes", "ep1.json");
  const series = (id) => {
    const found = landing.series.find((s) => s.runId === id);
    if (!found) throw new Error(`landing-series.json has no series for ${id}`);
    return found;
  };
  return {
    runs,
    counts: registryCounts(runs),
    // Two matched seeds, standard prompt: the five models of the published table.
    bars: parityTable(runs).filter((r) => r.framing === "standard" && r.seeds.length === 2),
    ep1: { title: ep1.title, leader: series(ep1.runId), twin: series(ep1.compareRunId), crossover: landing.overtake.day },
  };
}

/** The original lockup, path for path, in pure white. `width` is the width of its 1024-unit canvas. */
function logo(x, y, width) {
  const source = fs.readFileSync(path.join(PUBLIC, "brand", "open-eridu-logo.svg"), "utf8");
  const inner = source.slice(source.indexOf(">") + 1, source.lastIndexOf("</svg>"));
  return `<g transform="translate(${x} ${y}) scale(${(width / 1024).toFixed(5)})" fill="${WHITE}">${inner}</g>`;
}

const text = (x, y, size, value, { fill = WHITE, font = SANS, weight = 400, anchor = "start", spacing = 0, figures = false } = {}) =>
  `<text x="${n1(x)}" y="${n1(y)}" fill="${fill}" font-family="${font}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${figures ? ' font-variant-numeric="tabular-nums"' : ""}${spacing ? ` letter-spacing="${spacing}"` : ""}>${esc(value)}</text>`;
/** Display lines. `nudge` moves each line left by the blank side of its first letter, so that the ink meets the margin. */
const headline = (x, y, size, lines, { leading = 1.06, nudge = [], ...options } = {}) =>
  lines.map((line, i) => text(x - (nudge[i] ?? 0) * size, y + i * size * leading, size, line, { font: SERIF, weight: 500, spacing: -(size / 50).toFixed(2), ...options })).join("\n  ");

// The plan of the city, from the left bank over the bridge to the harbor. Units are the units of the buildings.
const TOWN = {
  mid: [
    [aqueduct(9), 120, 18, 0.9], [house(60), 40, 12, 0.85], [cypress(3, 60), 72, 14], [house(63), 112, 16, 0.85], [house(11), 332, 30, 0.8], [cypress(4, 58), 372, 34], [house(24), 420, 44, 0.8], [temple, 508, 58, 0.62], [cypress(6, 66), 440, 48], [cypress(9, 54), 574, 50],
    [house(17), 622, 40, 0.85], [house(5), 688, 32, 0.8], [cypress(12, 60), 730, 26], [house(29), 780, 16, 0.8], [house(8), 838, 10, 0.75],
    [house(14), 1452, 10, 0.75], [house(33), 1506, 22, 0.8], [cypress(15, 58), 1546, 30], [house(66), 1586, 34, 0.8], [house(21), 1700, 46, 0.8], [victoryColumn, 1758, 40, 0.85], [cypress(18, 64), 1790, 44], [house(3), 1840, 40, 0.85],
    [aqueduct(5), 2120, 24, 0.8], [house(27), 1908, 44, 0.8], [cypress(22, 56), 1950, 40], [house(19), 1990, 36, 0.8], [house(52), 2050, 28, 0.8], [cypress(24, 60), 2010, 30], [house(55), 2134, 14, 0.85],
  ],
  near: [
    [quay(900, 3), 420], [quay(850, 8), 1791],
    [pine(2, 92), 26, 11], [house(41), 84, 11], [cypress(31, 74), 128, 11], [colosseum, 318, 11], [cypress(33, 70), 502, 11], [cypress(35, 56), 516, 11], [temple, 606, 11, 0.94], [cypress(37, 66), 702, 11],
    [triumphalArch, 772, 11, 0.92], [pine(5, 66), 850, 11],
    [bridge(8), 1118],
    [cypress(39, 60), 1392, 11], [house(44), 1424, 11, 0.92], [pine(7, 78), 1476, 11], [pantheon, 1642, 11], [cypress(43, 72), 1817, 11], [basilica, 1922, 11, 0.9], [cypress(47, 64), 2023, 11], [cypress(48, 50), 2036, 11], [pharos, 2092, 0, 0.86], [cypress(49, 60), 2152, 11], [cypress(50, 48), 2166, 11],
  ],
};
/** Closer: the monuments of the left bank, the bridge in the sun, and the dome. */
const CLOSE = {
  mid: [
    [aqueduct(5), 20, 26], [house(11), 150, 40, 0.9], [cypress(4, 62), 196, 46], [house(24), 372, 40, 0.9], [cypress(6, 66), 420, 46], [house(17), 470, 34, 0.9], [house(5), 556, 26, 0.9], [cypress(12, 60), 600, 20], [house(29), 640, 10, 0.8],
    [house(14), 872, 8, 0.7], [house(33), 918, 18, 0.8], [cypress(15, 58), 950, 24], [house(66), 1000, 30, 0.8], [victoryColumn, 1170, 30, 0.92],
  ],
  near: [
    [quay(700, 3), 330], [quay(300, 8), 1060],
    [cypress(30, 82), 9, 11], [colosseum, 198, 11, 0.98], [cypress(33, 78), 384, 11], [cypress(35, 60), 400, 11], [temple, 486, 11, 0.92], [triumphalArch, 632, 11, 0.76], [cypress(37, 58), 576, 11],
    [bridge(4, 58), 796],
    [cypress(39, 60), 928, 11], [pantheon, 1076, 11, 0.8], [cypress(43, 66), 1210, 11],
  ],
};

/** Sky, city and water, then the words. `sky` picks the crop of the photo, and with it the place of the sun. */
function card({ title, sky = {}, view = { x: 0, s: 0.55 }, plan = TOWN, boats, content }) {
  const photo = skyView(sky);
  const { sunX } = photo;
  const stops = (list) => list.map(([at, color, alpha = 1]) => `<stop offset="${at}" stop-color="${color}"${alpha < 1 ? ` stop-opacity="${alpha}"` : ""}/>`).join("");
  /** A gradient up a building, in the units of the building. */
  const up = (id, height, list) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${-height}" x2="0" y2="0">${stops(list)}</linearGradient>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <defs>
    ${up("near-stone", 150, [[0, "#55394b"], [0.55, "#5d3f4b"], [1, "#4a3040"]])}
    ${up("near-tile", 150, [[0, "#7d4840"], [1, "#6b3a38"]])}
    ${up("near-leaf", 90, [[0, "#3b2f35"], [1, "#271d2b"]])}
    ${up("mid-stone", 150, [[0, "#8a5a5c"], [1, "#a87060"]])}
    ${up("mid-tile", 150, [[0, "#a06050"], [1, "#a5624e"]])}
    ${up("mid-leaf", 90, [[0, "#705050"], [1, "#8a5f58"]])}
    ${up("mid-ground", 50, [[0, "#80545a"], [1, "#6d4550"]])}
    ${up("ridge-far", 70, [[0, "#b67a70"], [1, "#e0a06a"]])}
    ${up("ridge-near", 45, [[0, "#996562"], [1, "#c98a62"]])}
    ${up("sail", 85, [[0, "#ffd9a6"], [1, "#c9805a"]])}
    <linearGradient id="round">${stops([[0, "#150d1d", 0.62], [0.42, "#150d1d", 0.12], [0.62, DAWN, 0.06], [0.9, "#ffb878", 0.34], [1, "#ffdca8", 0.6]])}</linearGradient>
    <linearGradient id="lamp" x2="0" y2="1">${stops([[0, "#b8583a"], [0.45, "#f0a050"], [1, "#ffd48a"]])}</linearGradient>
    <linearGradient id="veil" x2="0" y2="1">${stops([[0, "#241436", 0], [0.4, "#241436", 0.12], [0.66, "#241436", 0.34], [0.78, "#241436", 0.3], [1, "#241436", 0]])}</linearGradient>
    <linearGradient id="haze" x2="0" y2="1">${stops([[0, "#ffc27a", 0], [0.6, "#ffb870", 0.14], [1, "#ffb870", 0.34]])}</linearGradient>
    <linearGradient id="sea" x2="0" y2="1">${stops([[0, "#6a3f48", 0.25], [0.45, "#33263e", 0.72], [1, FOLIO, 0.96]])}</linearGradient>
    <linearGradient id="deep" x2="0" y2="1">${stops([[0, FOLIO, 0], [0.55, FOLIO, 0.62], [1, FOLIO, 0.8]])}</linearGradient>
    <linearGradient id="mirror" x2="0" y2="1">${stops([[0, "#fff", 0.85], [0.5, "#fff", 0.45], [1, "#fff", 0.05]])}</linearGradient>
    <mask id="mirror-mask"><rect y="${HORIZON}" width="${WIDTH}" height="${HEIGHT - HORIZON}" fill="url(#mirror)"/></mask>
    <radialGradient id="glint" gradientUnits="userSpaceOnUse" cx="${sunX}" cy="${HORIZON}" r="260">${stops([[0, "#fff3d2"], [0.35, "#ffcf85", 0.8], [1, DAWN, 0]])}</radialGradient>
    <radialGradient id="sun" gradientUnits="userSpaceOnUse" cx="${sunX}" cy="${HORIZON - 14}" r="330">${stops([[0, "#fff4d6", 0.95], [0.1, "#ffe0a0", 0.62], [0.4, "#ffb45a", 0.16], [1, DAWN, 0]])}</radialGradient>
    <filter id="ripple" filterUnits="userSpaceOnUse" x="0" y="${HORIZON}" width="${WIDTH}" height="${HEIGHT - HORIZON}">
      <feTurbulence type="fractalNoise" baseFrequency="0.012 0.22" numOctaves="2" seed="4"/>
      <feDisplacementMap in="SourceGraphic" scale="13" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="0.9 0.35"/>
    </filter>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${FOLIO}"/>
  <image href="${skyUrl()}" x="${n1(photo.x)}" y="${n1(photo.y)}" width="${n1(photo.w)}" height="${n1(photo.h)}" preserveAspectRatio="none"${photo.mirror ? ` transform="translate(${WIDTH} 0) scale(-1 1)"` : ""}/>
  <rect width="${WIDTH}" height="${HORIZON}" fill="url(#veil)"/>
  <rect width="${WIDTH}" height="${HORIZON}" fill="url(#sun)"/>
  <rect y="${HORIZON}" width="${WIDTH}" height="${HEIGHT - HORIZON}" fill="url(#sea)"/>
  ${city({ sunX, view, boats, ...plan })}
  <rect y="${HORIZON + 34}" width="${WIDTH}" height="${HEIGHT - HORIZON - 34}" fill="url(#deep)"/>
  ${content}
</svg>
`;
}

const MARGIN = 64;
const EDGE = WIDTH - MARGIN;
/** The wordmark's own ink starts 47 units into its canvas. */
const corner = () => logo(MARGIN - 9, 26, 196);
const footer = (value) => text(MARGIN, 596, 21, value, { fill: SOFT }) + "\n  " + text(EDGE, 596, 21, "openeridu.com", { fill: SOFT, anchor: "end" });
/** The line above the figure on the right. */
const caption = (x, value) => text(x, 96, 21, value, { fill: SOFT });

function home() {
  return card({
    title: "Open ERiDU: can twenty AIs build a better city than one?",
    sky: { zoom: 1.04, pan: 1 },
    boats: [[566, 545, 0.4]],
    content: `${logo(292, 22, 616)}
  ${headline(600, 358, 46, ["Can twenty AIs build a better city than one?"], { anchor: "middle" })}
  ${text(600, 596, 22, "An open research environment for AI agent swarms", { fill: SOFT, anchor: "middle" })}`,
  });
}

function bench({ bars }) {
  const x = 676;
  const cell = (EDGE - x + 4) / bars[0].seats;
  const rows = bars.map((b, i) => {
    const y = 142 + i * 56;
    const heads = range(b.seats).map((n) => {
      const part = Math.max(0, Math.min(1, b.value - n));
      const box = (w, opacity) => `<rect x="${n1(x + n * cell)}" y="${y + 9}" width="${n1(w)}" height="15" rx="2" fill="${WHITE}"${opacity ? ` opacity="${opacity}"` : ""}/>`;
      return part === 1 ? box(cell - 4) : box(cell - 4, 0.24) + (part > 0 ? box((cell - 4) * part) : "");
    });
    return `${text(x, y, 19, b.model)}${text(EDGE, y, 24, b.value.toFixed(1), { weight: 600, anchor: "end", figures: true })}${heads.join("")}`;
  });
  return card({
    title: "Headcount Bench: what a team of 20 AI agents is worth in soloists",
    sky: { zoom: 1.12, pan: 0.85 },
    boats: [[640, 536, 0.4]],
    content: `${corner()}
  ${headline(MARGIN, 206, 62, ["Twenty AIs beat one,", "but rarely do the", "work of twenty"], { nudge: [0.03, 0.01, 0] })}
  ${caption(x, "What a team of 20 is worth in soloists")}
  ${rows.join("\n  ")}
  ${footer("Headcount Bench")}`,
  });
}

function research() {
  const [left, base, width] = [690, 392, 74];
  const pitch = (EDGE - left - width) / (PROMISE_GAP.length - 1);
  const columns = PROMISE_GAP.map(([seats, pct], i) => {
    const x = left + i * pitch;
    const h = pct * 9.8;
    return `<path d="M${n1(x)} ${base}V${n1(base - h + 3)}q0 -3 3 -3h${width - 6}q3 0 3 3V${base}Z" fill="${WHITE}"/>` +
      text(x + width / 2, base - h - 12, 24, `${pct}%`, { weight: 600, anchor: "middle", figures: true }) +
      text(x + width / 2, base - 13, 20, seats, { fill: "#6d3a35", weight: 600, anchor: "middle" });
  });
  return card({
    title: "The Promise Gap: bigger AI swarms break more commitments",
    sky: { zoom: 1.2, pan: 0.4, mirror: true },
    boats: [[560, 538, 0.42]],
    content: `${corner()}
  ${headline(MARGIN, 206, 62, ["Bigger swarms", "break more", "commitments"], { nudge: [0.03, 0.01, 0.03] })}
  ${caption(left, "Commitments not kept, by number of agents")}
  ${columns.join("\n  ")}
  <path d="M${left} ${base + 0.5}H${EDGE}" stroke="${WHITE}" stroke-opacity="0.55"/>
  ${footer("Seven findings on AI agent swarms")}`,
  });
}

function explore({ counts }) {
  return card({
    title: `Project ERiDU: explore ${counts.total} cities built by AI`,
    sky: { zoom: 1.16, pan: 0.15 },
    view: { x: 0, s: 1 },
    plan: CLOSE,
    boats: [[884, 556, 0.6], [742, 541, 0.36]],
    content: `${corner()}
  ${headline(MARGIN, 210, 76, ["Walk through", "cities built by AI"], { nudge: [0.01, 0.03] })}
  ${footer(`Project ERiDU · ${counts.total} runs, ${counts.models} models in 3D`)}`,
  });
}

function guide() {
  return card({
    title: "Interactive Guide: Project ERiDU and ERiDU Explorer",
    sky: { zoom: 1.14, pan: 0.55 },
    view: { x: -42, s: 0.72 },
    plan: TOWN,
    boats: [[710, 542, 0.44]],
    content: `${corner()}
  ${headline(MARGIN, 206, 68, ["A city run", "by AI agents"], { nudge: [0.02, 0.01] })}
  ${text(MARGIN, 366, 23, "Buildings, supply chains, policies, and scaling from 1 to 20.", { fill: SOFT })}
  ${footer("Interactive Guide · Project ERiDU")}`,
  });
}

function swarm() {
  return card({
    title: "Run your own AI swarm in Project ERiDU",
    sky: { zoom: 1.22, pan: 0.72, mirror: true },
    view: { x: 0, s: 0.8 },
    plan: CLOSE,
    boats: [[600, 540, 0.46]],
    content: `${corner()}
  ${headline(MARGIN, 206, 68, ["Run your own", "AI swarm"], { nudge: [0.02, 0.02] })}
  ${text(MARGIN, 366, 23, "A live city on your machine on the Headcount Bench economy.", { fill: SOFT })}
  ${footer("Project ERiDU · pip install project-eridu")}`,
  });
}

/** One mark for each run: full for benchmark runs, outlined for pilots. */
function runData({ runs, counts }) {
  const sorted = [...runs].sort((a, b) => Number(a.kind === "pilot") - Number(b.kind === "pilot") || a.id.localeCompare(b.id));
  const left = 676;
  const perRow = 25;
  const pitch = (EDGE - left + 5) / perRow;
  const marks = sorted.map((r, i) => {
    const [x, y, w] = [left + (i % perRow) * pitch, 122 + Math.floor(i / perRow) * 23, pitch - 5];
    return r.kind === "pilot"
      ? `<rect x="${n1(x + 0.9)}" y="${y + 0.9}" width="${n1(w - 1.8)}" height="15.2" rx="1.6" fill="none" stroke="${WHITE}" stroke-width="1.8"/>`
      : `<rect x="${n1(x)}" y="${y}" width="${n1(w)}" height="17" rx="2" fill="${WHITE}"/>`;
  });
  return card({
    title: `Open data: ${counts.total} AI swarm runs`,
    sky: { zoom: 1.3, pan: 0.35, mirror: true },
    boats: [[618, 537, 0.42]],
    content: `${corner()}
  ${headline(MARGIN, 208, 76, [`${counts.total} runs,`, "open data"], { nudge: [0.03, 0.03] })}
  ${text(MARGIN, 344, 24, `${counts.models} models from ${counts.labs} labs`, { fill: SOFT })}
  ${caption(left, `${counts.corpus} benchmark runs, ${counts.pilot} pilots`)}
  ${marks.join("")}
  ${footer("Headcount Bench data")}`,
  });
}

function episode1({ ep1 }) {
  const [left, right, top, base] = [690, EDGE, 142, 354];
  const x = (day) => left + ((day - 100) / 300) * (right - left);
  const y = (score) => base - (score / ep1.leader.d400Score) * (base - top);
  const line = ({ days, scores }) =>
    days.flatMap((d, i) => ((d - 100) % 10 === 0 ? [`${x(d).toFixed(1)} ${y(scores[i]).toFixed(1)}`] : [])).join("L");
  const at = ep1.leader.scores[ep1.leader.days.indexOf(ep1.crossover)];
  return card({
    title: `Episode 1: ${ep1.title}`,
    sky: { zoom: 1.08, pan: 0.6, mirror: true },
    boats: [[590, 538, 0.42]],
    content: `${corner()}
  ${headline(MARGIN, 198, 76, ["The Minds", "Went Quiet"], { nudge: [0.03, 0.01] })}
  ${text(MARGIN, 333, 24, "Twenty AIs ran a city for 100 days.", { fill: SOFT })}
  ${text(MARGIN, 365, 24, "Then every model was switched off.", { fill: SOFT })}
  ${caption(left, "Two cities, same model, no AI after Day 100")}
  <path d="M${left} ${base + 14.5}H${right}" stroke="${WHITE}" stroke-opacity="0.45"/>
  <path d="M${line(ep1.twin)}" fill="none" stroke="${WHITE}" stroke-opacity="0.75" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="1 9"/>
  <path d="M${line(ep1.leader)}" fill="none" stroke="${WHITE}" stroke-width="5" stroke-linecap="round"/>
  <circle cx="${x(ep1.crossover).toFixed(1)}" cy="${y(at).toFixed(1)}" r="8" fill="#8a4a50" stroke="${WHITE}" stroke-width="4"/>
  ${text(x(ep1.crossover) + 19, y(at) + 21, 20, `Day ${ep1.crossover}: lead changes`)}
  ${text(right - 22, y(ep1.leader.d400Score) + 4, 25, millions(ep1.leader.d400Score), { weight: 600, anchor: "end", figures: true })}
  ${text(right, y(ep1.twin.d400Score) + 44, 22, millions(ep1.twin.d400Score), { fill: SOFT, anchor: "end", figures: true })}
  ${text(left, base + 38, 19, "Day 100")}
  ${text(right, base + 38, 19, "Day 400", { anchor: "end" })}
  ${footer("Episode 1")}`,
  });
}

/** The page fonts as data URLs. A `file://` page may not load font files. */
const fontFaces = () => [
  ["Newsreader", "500", "newsreader-latin-500-normal.woff2"],
  ["Inter", "400 600", "inter-latin-400-600-normal.woff2"],
].map(([family, weight, file]) =>
  `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(PUBLIC, "fonts", file)).toString("base64")}) format("woff2")}`).join("\n");

function findHeadlessBrowser() {
  const envBin = process.env.ERIDU_BROWSER_BIN || process.env.CHROME_PATH || process.env.EDGE_PATH;
  const candidates = [
    envBin,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      if (fs.existsSync(bin)) return bin;
    } catch {
      /* ignore */
    }
  }
  return null;
}

const PNG_IEND_TRAILER = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

function readCompletePngDimensions(pngPath) {
  try {
    const buf = fs.readFileSync(pngPath);
    if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    if (!buf.subarray(buf.length - 8).equals(PNG_IEND_TRAILER)) return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
  } catch {
    return null;
  }
}

function rasterizeCardWithHeadlessBrowser(browserBin, svgPath, pngPath, tmpRoot) {
  return new Promise((resolve) => {
    if (fs.existsSync(pngPath)) {
      try { fs.unlinkSync(pngPath); } catch { /* ignore */ }
    }
    const stem = path.basename(svgPath, ".svg");
    const uniqueTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const htmlPath = path.join(tmpRoot, `${stem}-${uniqueTag}.html`);
    const profileDir = path.join(tmpRoot, `prof-${stem}-${uniqueTag}`);
    fs.mkdirSync(profileDir, { recursive: true });

    const svgContent = fs.readFileSync(svgPath, "utf8");
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaces()}
  html, body { margin: 0; padding: 0; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: #121826; }
  svg { display: block; width: ${WIDTH}px; height: ${HEIGHT}px; }
</style>
</head>
<body>${svgContent}</body>
</html>`;
    fs.writeFileSync(htmlPath, html, "utf8");

    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-extensions",
      "--disable-default-apps",
      "--disable-component-update",
      "--disable-background-networking",
      "--disable-crash-reporter",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--virtual-time-budget=2000",
      `--user-data-dir=${profileDir}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ];

    const child = spawn(browserBin, args, { stdio: "ignore", windowsHide: true });
    let settled = false;

    const cleanupAndResolve = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      try { child.kill(); } catch { /* ignore */ }
      try { child.unref(); } catch { /* ignore */ }
      resolve(result);
    };

    const checkDone = () => {
      const dims = readCompletePngDimensions(pngPath);
      if (dims && dims.width === WIDTH && dims.height === HEIGHT) {
        cleanupAndResolve({ ok: true, dims });
        return true;
      }
      return false;
    };

    // Poll for complete PNG (verified by IEND chunk) so Windows crashpad helper threads never stall exit.
    const poll = setInterval(() => { checkDone(); }, 250);
    const timer = setTimeout(() => {
      if (!checkDone()) {
        cleanupAndResolve({ ok: false, reason: "Headless browser screenshot timed out" });
      }
    }, 90_000);

    child.on("error", (err) => cleanupAndResolve({ ok: false, reason: err.message }));
    child.on("exit", (code) => {
      if (!checkDone()) {
        cleanupAndResolve({ ok: false, reason: `Browser exited ${code} without valid ${WIDTH}x${HEIGHT} PNG` });
      }
    });
  });
}

export async function generateOgCards(opts = {}) {
  const outDir = path.resolve(opts.outDir ?? DEFAULT_OUT_DIR);
  const svgOnly = Boolean(opts.svgOnly);
  const onlySet = Array.isArray(opts.only) && opts.only.length > 0 ? new Set(opts.only) : null;
  fs.mkdirSync(outDir, { recursive: true });

  const data = loadGroundedData();
  const allCards = [
    { stem: "og-home", svg: home() },
    { stem: "og-bench", svg: bench(data) },
    { stem: "og-research", svg: research() },
    { stem: "og-explore", svg: explore(data) },
    { stem: "og-data", svg: runData(data) },
    { stem: "og-ep1", svg: episode1(data) },
    { stem: "og-guide", svg: guide() },
    { stem: "og-swarm", svg: swarm() },
  ];
  const cards = onlySet ? allCards.filter((c) => onlySet.has(c.stem)) : allCards;

  const results = [];
  const pendingBrowser = [];

  for (const card of cards) {
    const svgPath = path.join(outDir, `${card.stem}.svg`);
    fs.writeFileSync(svgPath, card.svg, "utf8");
    const entry = {
      stem: card.stem,
      svgPath,
      svgBytes: Buffer.byteLength(card.svg, "utf8"),
      pngPath: null,
      pngBytes: 0,
      rasterizer: null,
    };
    if (!svgOnly) {
      const pngPath = path.join(outDir, `${card.stem}.png`);
      pendingBrowser.push({ entry, svgPath, pngPath });
    }
    results.push(entry);
  }

  if (pendingBrowser.length > 0) {
    const browserBin = findHeadlessBrowser();
    if (browserBin) {
      // Keep transient Edge profiles outside public/ (inside gitignored .eridu-cache) so public release scanners never hit transient files.
      const cacheBase = path.join(VIEWER_ROOT, ".eridu-cache");
      fs.mkdirSync(cacheBase, { recursive: true });
      const tmpRoot = fs.mkdtempSync(path.join(cacheBase, "og-raster-"));
      try {
        // Rasterize sequentially (1 browser at a time) with 1 retry so cold Edge sandbox startup never drops the first card.
        for (const item of pendingBrowser) {
          let r = await rasterizeCardWithHeadlessBrowser(browserBin, item.svgPath, item.pngPath, tmpRoot);
          if (!r.ok) {
            r = await rasterizeCardWithHeadlessBrowser(browserBin, item.svgPath, item.pngPath, tmpRoot);
          }
          if (r.ok) {
            item.entry.pngPath = item.pngPath;
            item.entry.pngBytes = r.dims.bytes;
            item.entry.rasterizer = path.basename(browserBin);
          } else {
            item.entry.rasterError = r.reason;
          }
        }
      } finally {
        try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    }
  }

  return { outDir, data, results };
}

function parseCliArgs(argv) {
  let outDir = DEFAULT_OUT_DIR;
  let svgOnly = false;
  let only = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--svg-only") svgOnly = true;
    else if (arg === "--out" && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === "--only" && argv[i + 1]) {
      only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--only=")) {
      only = arg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  return { outDir, svgOnly, only };
}

/** The harbor without a card around it, for `export-hero-waterfront.mjs`. */
export {
  INKS, PLANES, TOWN, aqueduct, arch, basilica, cypress, house, lateen, n1, pine, poly, quay, random, range, seg, slab, temple,
  victoryColumn,
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  generateOgCards(cli)
    .then(({ outDir, data, results }) => {
      console.log(`[og-cards] ${JSON.stringify(data.counts)}`);
      console.log(`[og-cards] Output directory: ${outDir}`);
      for (const r of results) {
        const pngNote = r.pngPath
          ? ` | PNG ${(r.pngBytes / 1024).toFixed(1)} KB (${WIDTH}x${HEIGHT} via ${r.rasterizer})`
          : r.rasterError
            ? ` | PNG skipped (${r.rasterError})`
            : " | SVG only";
        if (!cli.svgOnly && !r.pngPath) process.exitCode = 1;
        console.log(`  - ${r.stem}.svg (${(r.svgBytes / 1024).toFixed(1)} KB)${pngNote}`);
      }
    })
    .catch((err) => {
      console.error("[og-cards] FAILED:", err);
      process.exit(1);
    });
}
