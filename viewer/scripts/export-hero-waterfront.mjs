#!/usr/bin/env node
/**
 * The Roman harbor of the `og-home` card, without the card: the same buildings, planes, gradients and plan, drawn on a
 * transparent sky so that `src/site/home/waterfront.ts` can put a live sky above it and live water below it.
 *
 *   public/brand/hero-roman-waterfront.svg         the city, quay edge on y = 0, transparent above, nothing below
 *   public/brand/hero-roman-waterfront-lights.svg  the lit windows only, white, hidden where a building stands in front
 *   public/brand/hero-sailboat.svg                 the coaster with the lateen sail, waterline on y = 0
 *
 * Units are the pixels of the 1200 x 630 card. The card shows x 0 to 1200. Wide screens see more, so both banks go on
 * with more of the same town, out to x -600 and x 1800. The middle 1200 is the card, path for path.
 *
 * Usage: node scripts/export-hero-waterfront.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  INKS, PLANES, TOWN, aqueduct, arch, basilica, cypress, house, lateen, n1, pine, poly, quay, random, range, seg, slab, temple,
  victoryColumn,
} from "./generate-og-cards.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, "..", "public", "brand");

/** The scale and the sun of `og-home`: `view.s` 0.55, and the sun of the photo at zoom 1.04 and pan 1. */
const S = 0.55;
const SUN_X = 670;
/** The drawing, in card pixels. `waterfront.ts` has the same numbers. */
const X0 = -600;
const X1 = 1800;
const TOP = 128;
const BOTTOM = 4;

// More of the same town on both banks. Same buildings, new seeds. Units are those of `TOWN`: x / 0.55 is the card.
const WEST = {
  mid: [
    [house(79), -1020, 22, 0.8], [house(78), -900, 30, 0.8], [cypress(58, 60), -820, 30], [house(77), -760, 26, 0.8],
    [aqueduct(7), -560, 20, 0.85], [victoryColumn, -360, 26, 0.8], [house(76), -300, 22, 0.8], [cypress(57, 58), -170, 18],
    [house(75), -120, 14, 0.8],
  ],
  near: [
    [quay(1080, 9), -565],
    [pine(11, 70), -1080, 11], [house(74), -1030, 11, 0.85], [cypress(56, 56), -965, 11], [temple, -880, 11, 0.7],
    [cypress(55, 66), -770, 11], [house(73), -720, 11, 0.85], [pine(10, 72), -650, 11], [house(72), -580, 11, 0.9],
    [cypress(54, 60), -520, 11], [basilica, -420, 11, 0.8], [cypress(53, 70), -284, 11], [cypress(52, 58), -270, 11],
    [house(71), -226, 11, 0.85], [pine(9, 80), -160, 11], [house(70), -96, 11, 0.9], [cypress(51, 64), -40, 11],
  ],
};
const EAST = {
  mid: [
    [house(85), 2250, 16, 0.8], [aqueduct(6), 2460, 22, 0.85], [cypress(64, 58), 2620, 28], [house(86), 2700, 30, 0.8],
    [victoryColumn, 2790, 32, 0.8], [house(87), 2880, 30, 0.8], [cypress(65, 60), 3000, 26], [house(88), 3100, 22, 0.8],
    [house(89), 3230, 16, 0.8],
  ],
  near: [
    [quay(1100, 10), 2766],
    [house(80), 2230, 11, 0.9], [cypress(59, 62), 2278, 11], [pine(12, 76), 2330, 11], [house(81), 2400, 11, 0.85],
    [cypress(60, 54), 2446, 11], [basilica, 2580, 11, 0.8], [cypress(61, 66), 2680, 11], [house(82), 2740, 11, 0.9],
    [pine(13, 70), 2810, 11], [temple, 2930, 11, 0.7], [cypress(62, 60), 3018, 11], [house(83), 3080, 11, 0.85],
    [cypress(63, 70), 3140, 11], [house(84), 3210, 11, 0.9], [pine(14, 72), 3270, 11],
  ],
};
const PLAN = { mid: [...WEST.mid, ...TOWN.mid, ...EAST.mid], near: [...WEST.near, ...TOWN.near, ...EAST.near] };

/** `hills` of the card on a wider strip. The ridges are the same curves, and the card keeps its own villas. */
function hills() {
  const ridge = (seed, base, amp) => {
    const rand = random(seed);
    const waves = range(5).map((i) => [rand() * 6.3, (i + 1) * (0.0026 + rand() * 0.0016), amp / (i + 1.4)]);
    return (x) => (base + waves.reduce((sum, [p, f, w]) => sum + Math.sin(x * f + p) * w, 0)) * (1 - 0.8 * Math.exp(-(((x - SUN_X) / 150) ** 2)));
  };
  const [far, close] = [ridge(5, 50, 15), ridge(12, 28, 10)];
  const steps = (X1 - X0) / 10;
  const shape = (at) => poly([[X0, 0], ...range(steps + 1).map((i) => [X0 + i * 10, at(X0 + i * 10)]), [X1, 0]]);
  const villas = (seed, from, to) => {
    const rand = random(seed);
    let town = "";
    for (let x = from; x < to; x += 6 + rand() * 12) {
      if (Math.abs(x - SUN_X) < 110) continue;
      const h = close(x);
      const kind = rand();
      if (kind < 0.5) town += poly([[x - 1.3, h - 1], [x - 0.9, h + 5], [x, h + 8 + rand() * 4], [x + 0.9, h + 5], [x + 1.3, h - 1]]);
      else if (kind < 0.86) town += poly([[x - 5, h - 3], [x - 5, h + 3.4], [x - 5.8, h + 3.4], [x, h + 5.8], [x + 5.8, h + 3.4], [x + 5, h + 3.4], [x + 5, h - 3]]);
      else town += slab(x - 6, x + 6, h - 3, h + 5) + poly([[x - 7, h + 5], [x, h + 8.4], [x + 7, h + 5]]) + slab(x + 9, x + 12, h - 3, h + 10);
    }
    return town;
  };
  const town = villas(32, X0 + 6, 0) + villas(31, 6, 1200) + villas(33, 1206, X1);
  const from = 330; // The far aqueduct, on the side away from the sun, as on the card.
  const water = slab(from, from + 190, 14, 47) + range(16).map((i) => arch(from + 2 + i * 11.8, from + 11 + i * 11.8, 14, 38)).join("");
  return `<path d="${shape(far)}" fill="url(#ridge-far)"/><path d="${water}" fill="#a26a62" fill-rule="evenodd"/><path d="${seg(from, 47, from + 190, 47)}" stroke="#ffd9a0" stroke-width="0.8"/><path d="${shape(close)}" fill="url(#ridge-near)"/><path d="${town}" fill="#8b5a5c"/>`;
}

/** The lit windows: lamps in white, every other shape in black so that what stands in front hides them. */
function printLights(sheet) {
  return Object.keys(INKS)
    .filter((ink) => sheet.parts[ink] && !["shadow", "light", "rim"].includes(ink))
    .map((ink) => {
      const rule = ink === "stone" ? ' fill-rule="evenodd"' : "";
      return `<g fill="${ink === "glow" ? "#fff" : "#000"}"${rule}>${sheet.parts[ink].map((d) => `<path d="${d}"/>`).join("")}</g>`;
    })
    .join("");
}

function harbor(lights) {
  const print = (sheet, plane) => (lights ? printLights(sheet) : sheet.print(plane));
  const place = (plane) => ([draw, x, ground = 0, size = 1]) => {
    const px = x * S;
    const s = S * size;
    return `<g transform="translate(${n1(px)} ${n1(-ground * S)}) scale(${(px > SUN_X ? -s : s).toFixed(3)} ${s.toFixed(3)})">${draw().map((sheet) => print(sheet, plane)).join("")}</g>`;
  };
  const lift = (x) => Math.max(0, ...PLAN.mid.map(([, mx, ground = 0]) => ground * S * Math.max(0, 1 - Math.abs(mx * S - x) / (110 * S)) ** 0.5));
  const slope = poly([[X0, -BOTTOM], ...range((X1 - X0) / 8 + 1).map((i) => [X0 + i * 8, lift(X0 + i * 8)]), [X1, -BOTTOM]]);
  const back = lights ? `<path d="${slope}" fill="#000"/>` : `${hills()}<path d="${slope}" fill="url(#mid-ground)"/>`;
  const haze = lights ? "" : `<rect x="${X0}" y="-120" width="${X1 - X0}" height="124" fill="url(#haze)"/>`;
  return `${back}
  ${PLAN.mid.map(place(PLANES.mid)).join("\n  ")}
  ${haze}
  ${PLAN.near.map(place(PLANES.near)).join("\n  ")}`;
}

const stops = (list) => list.map(([at, color, alpha = 1]) => `<stop offset="${at}" stop-color="${color}"${alpha < 1 ? ` stop-opacity="${alpha}"` : ""}/>`).join("");
const up = (id, height, list) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${-height}" x2="0" y2="0">${stops(list)}</linearGradient>`;
/** The gradients of `card()` in `generate-og-cards.mjs`, minus the sky and the sea. */
const DEFS = `<defs>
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
  <linearGradient id="round">${stops([[0, "#150d1d", 0.62], [0.42, "#150d1d", 0.12], [0.62, "#f08a45", 0.06], [0.9, "#ffb878", 0.34], [1, "#ffdca8", 0.6]])}</linearGradient>
  <linearGradient id="lamp" x2="0" y2="1">${stops([[0, "#b8583a"], [0.45, "#f0a050"], [1, "#ffd48a"]])}</linearGradient>
  <linearGradient id="haze" x2="0" y2="1">${stops([[0, "#ffc27a", 0], [0.6, "#ffb870", 0.14], [1, "#ffb870", 0.34]])}</linearGradient>
</defs>`;

const svg = (box, body, defs = DEFS) => {
  const [x, y, w, h] = box;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">
${defs}
${body}
</svg>
`;
};

const BOX = [X0, -TOP, X1 - X0, TOP + BOTTOM];
/** The boat of the card: x from -32 to 36 and the mast top at 90 above the waterline, the keel 2 below it. */
const BOAT_BOX = [-32, -90, 68, 92];

const files = [
  ["hero-roman-waterfront.svg", svg(BOX, harbor(false))],
  ["hero-roman-waterfront-lights.svg", svg(BOX, harbor(true), "")],
  ["hero-sailboat.svg", svg(BOAT_BOX, lateen()[0].print(PLANES.near), `<defs>${up("sail", 85, [[0, "#ffd9a6"], [1, "#c9805a"]])}</defs>`)],
];
fs.mkdirSync(OUT, { recursive: true });
for (const [name, text] of files) {
  fs.writeFileSync(path.join(OUT, name), text, "utf8");
  console.log(`[hero-waterfront] ${name} ${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`);
}
// The harbor light of the card, for the beacon in `waterfront.ts`: x 2092 at size 0.86, its fire 173 to 187 units up.
console.log(`[hero-waterfront] beacon at x ${n1(2092 * S)}, ${n1(180 * S * 0.86)} above the quay. Box ${BOX.join(" ")}`);
