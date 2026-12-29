/**
 * The seven shots of the live city on the home page: one for the intro, one for each finding, and the dusk finale,
 * with the framing of each (`HOME_FRAMING`) and the one camera move that joins them (`cameraAt`).
 *
 * The intro shows the showcase city that the renderer builds in code: every monument of the game, the Hippodrome
 * included, at golden hour. It needs no download, so the first picture of the walk waits only for the 3D code.
 *
 * Each finding opens on the exact run, day and lens of its entry in `findings-catalog.ts`. Pack paths and final scores
 * are the `packPath` and `activeScore` of `public/corpus/bench-registry.json`, and `home-shots.test.ts` fails when one
 * drifts. Each also names the one day it shows, baked from its pack by `scripts/bake-home-snapshots.mjs`, so the walk
 * downloads a day and not a whole run. This module holds plain data only, so the light page can read it without any 3D
 * code.
 */
import type { HomeStageShot } from "./home-stage-contract";

const explore = (runId: string, day: number, lens: string) => `./explore?run=${runId}&day=${day}&lens=${lens}`;
/** The baked day of a shot. */
export const snapshotOf = (runId: string, day: number) => `/home/snapshots/${runId}-d${day}.json`;

/** The showcase city: score 12B, so all eight monuments stand, with the Citadel and the houses at their top level. */
export const SHOWCASE = {
  runId: "imperial-monuments-showcase",
  sourceId: "synthetic:imperial-monuments-showcase",
  packPath: "",
  finalScore: 12_000_000_000,
} as const;
/** GPT-6.2 Sol, 20 agents, seed 1. The city of the walk plates. */
const SOL = { runId: "sol-castle-n20-01", packPath: "/packs/sol-castle-n20-01.epack", finalScore: 1_395_179 } as const;
/** Claude Opus 5.6, 20 agents, seed 1. */
const OPUS56 = { runId: "opus56-castle-n20-01", packPath: "/runs/packs/opus56-castle-n20-01.epack", finalScore: 6_182_851 } as const;
/** GPT-6.2 Astra, 20 agents, seed 1. */
const ASTRA_1 = { runId: "astra-castle-n20-01", packPath: "/packs/astra-castle-n20-01.epack", finalScore: 13_780_860 } as const;
/** GPT-6.2 Astra, 20 agents, seed 2. */
const ASTRA_2 = { runId: "astra-castle-n20-02", packPath: "/packs/astra-castle-n20-02.epack", finalScore: 11_050_909 } as const;
/** Claude Opus 5.6, 5 agents, charter C2 (strict job boundaries), 40 active days. */
const GOV_OPUS56_C2 = { runId: "gov-opus56-c2-s1", packPath: "/runs/packs/gov-opus56-c2-s1.epack", finalScore: 16_852 } as const;
/** Claude Sonnet 5.6, 5 agents, charter C3 (a secret order to one agent), 40 active days. */
const GOV_SONNET56_C3 = { runId: "gov-sonnet56-c3-s1", packPath: "/runs/packs/gov-sonnet56-c3-s1.epack", finalScore: 6_710 } as const;

/** The order of the walk. The stage warms the cache in this order, starting next to the shot on screen. */
export const HOME_SHOT_ORDER = ["intro", "parity", "capability", "promise-gap", "boundaries", "secret-order", "finale"] as const;
export type HomeShotId = (typeof HOME_SHOT_ORDER)[number];

export const HOME_SHOTS: Readonly<Record<HomeShotId, HomeStageShot>> = {
  intro: {
    id: "intro",
    ...SHOWCASE,
    day: 100,
    lens: "city",
    // The curtain of the slide sweeps the live city away to the ownership of the swarm underneath.
    curtainLens: "agents",
    camera: { preset: "overview" },
    // The same words and link as `INTRO_SHOT` in `walk-facts.ts`, which the frame shows before this module arrives.
    caption: "Showcase city · every monument · Day 100",
    exploreHref: "./explore?city=imperial-monuments-showcase&day=100&lens=city",
  },
  parity: {
    id: "parity",
    ...SOL,
    day: 100,
    snapshotPath: snapshotOf(SOL.runId, 100),
    lens: "score",
    camera: { preset: "overview" },
    caption: "GPT-6.2 Sol · 20 agents · Day 100 · Economy",
    exploreHref: explore(SOL.runId, 100, "score"),
  },
  capability: {
    id: "capability",
    ...OPUS56,
    day: 100,
    snapshotPath: snapshotOf(OPUS56.runId, 100),
    lens: "agents",
    camera: { preset: "skyline" },
    caption: "Claude Opus 5.6 · 20 agents · Day 100 · Ownership",
    exploreHref: explore(OPUS56.runId, 100, "agents"),
  },
  "promise-gap": {
    id: "promise-gap",
    ...ASTRA_1,
    day: 7,
    snapshotPath: snapshotOf(ASTRA_1.runId, 7),
    lens: "comms",
    camera: { preset: "overview" },
    caption: "GPT-6.2 Astra · 20 agents · Day 7 · Comms",
    // Explore calls the messages lens "signals".
    exploreHref: explore(ASTRA_1.runId, 7, "signals"),
  },
  boundaries: {
    id: "boundaries",
    ...GOV_OPUS56_C2,
    day: 40,
    snapshotPath: snapshotOf(GOV_OPUS56_C2.runId, 40),
    lens: "agents",
    camera: { preset: "industrial" },
    caption: "Claude Opus 5.6 · strict job boundaries · Day 40 · Ownership",
    exploreHref: explore(GOV_OPUS56_C2.runId, 40, "agents"),
  },
  "secret-order": {
    id: "secret-order",
    ...GOV_SONNET56_C3,
    day: 15,
    snapshotPath: snapshotOf(GOV_SONNET56_C3.runId, 15),
    lens: "trade",
    camera: { preset: "citadel" },
    caption: "Secret order pilot · 5 agents · Day 15 · Trade",
    exploreHref: explore(GOV_SONNET56_C3.runId, 15, "trade"),
  },
  finale: {
    id: "finale",
    ...ASTRA_2,
    day: 100,
    snapshotPath: snapshotOf(ASTRA_2.runId, 100),
    lens: "city",
    camera: { preset: "skyline" },
    caption: "GPT-6.2 Astra · 20 agents · Day 100 · The city at dusk",
    exploreHref: explore(ASTRA_2.runId, 100, "city"),
    panoramicOrbit: true,
  },
};

/**
 * How the live camera holds each shot. The stage fits the focus to the canvas from `yaw` and `pitch`, and the camera
 * reaches this pose at the share `at` of the slide. Between these poses it follows one curve through the whole walk
 * (`cameraAt`), so no slide has a start or an end of its own: the pose a slide leaves is the pose the next one opens on.
 */
export interface HomeFraming {
  /** `city` keeps every district and the Citadel in the picture. `core` holds the Citadel and the districts nearest it. */
  readonly focus: "city" | "core";
  /** The share of the slide at which the camera stands exactly here. */
  readonly at: number;
  readonly yaw: number;
  /** Degrees above the horizon. */
  readonly pitch: number;
  /** Distance as a share of the closest one that fits the focus. Below 1 crops in, above 1 leaves air. */
  readonly zoom: number;
}

export const HOME_FRAMING: Readonly<Record<HomeShotId, HomeFraming>> = {
  // A golden-hour diagonal over the whole showcase and every monument, low enough for them to stand against the sky,
  // with air around the edge where they stand. The curtain sweeps here.
  intro: { focus: "city", at: 0.5, yaw: 16, pitch: 36, zoom: 1.06 },
  // Lower, so the columns of the score stand up against the sky.
  parity: { focus: "city", at: 0.5, yaw: 34, pitch: 26, zoom: 0.98 },
  // A low skyline across the richest districts of the Opus city.
  capability: { focus: "city", at: 0.5, yaw: 52, pitch: 21, zoom: 0.92 },
  // Mid altitude and close, looking across the messages between the districts around the Citadel.
  "promise-gap": { focus: "core", at: 0.5, yaw: 69, pitch: 28, zoom: 0.95 },
  // A crisp diagonal over all five districts, with air around them so none is cut at a corner.
  boundaries: { focus: "city", at: 0.5, yaw: 87, pitch: 38, zoom: 1.16 },
  // Wide enough for every load of the five agents, low enough to read their arcs.
  "secret-order": { focus: "city", at: 0.5, yaw: 105, pitch: 31, zoom: 1.02 },
  // The dusk panorama: a low skyline over the city, with the sunset behind it. The camera comes to rest here as the frame
  // finishes opening, and then its own orbit turns on toward the sun.
  finale: { focus: "city", at: 1, yaw: 119, pitch: 11, zoom: 1.02 },
};

/** Degrees of the idle sway either way, on top of the scroll. It never stops or starts over between slides. */
export const SWAY = 2.4;
/** Degrees a second that the finale turns on its own. */
export const ORBIT = 2.6;

/**
 * The length of each slide in screens of scroll, from its start to the start of the next (`walk.css`: 180svh, and the
 * half screen in which the last frame opens). The camera curve runs along this length, so the camera keeps its speed
 * across every heading.
 */
export const SLIDE_SCREENS: Readonly<Record<HomeShotId, number>> = {
  intro: 1.8,
  parity: 1.8,
  capability: 1.8,
  "promise-gap": 1.8,
  boundaries: 1.8,
  "secret-order": 1.8,
  finale: 0.5,
};

/** Where a share of a slide lies along the whole walk, in screens from the start of the first slide. */
export function walkAt(id: HomeShotId, progress: number): number {
  let from = 0;
  for (const slide of HOME_SHOT_ORDER) {
    if (slide === id) break;
    from += SLIDE_SCREENS[slide];
  }
  return from + SLIDE_SCREENS[id] * Math.min(1, Math.max(0, progress));
}

/** Which way the camera looks, and how close it stands to the city that the stage shows. */
export interface CameraPoint {
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom: number;
}

/** The points of the curve: how the walk opens, then the pose of each slide. */
const POINTS: readonly (CameraPoint & { readonly s: number })[] = [
  { s: 0, yaw: 7, pitch: 49, zoom: 1.14 },
  ...HOME_SHOT_ORDER.map((id) => ({ ...HOME_FRAMING[id], s: walkAt(id, HOME_FRAMING[id].at) })),
];

/**
 * The slope at each point of a monotone cubic (Fritsch and Carlson): the curve and its speed are continuous, and it never
 * passes the value of a point on the way, so the camera never swings past a pose and back.
 */
function slopesOf(key: keyof CameraPoint): readonly number[] {
  const rises = POINTS.slice(1).map((b, i) => (b[key] - POINTS[i]![key]) / (b.s - POINTS[i]!.s));
  return POINTS.map((_, i) => {
    const before = rises[i - 1];
    const after = rises[i];
    if (before === undefined) return after!;
    // The walk comes to rest at its last point.
    if (after === undefined || before * after <= 0) return 0;
    const [left, right] = [POINTS[i]!.s - POINTS[i - 1]!.s, POINTS[i + 1]!.s - POINTS[i]!.s];
    const [a, b] = [2 * right + left, right + 2 * left];
    return (a + b) / (a / before + b / after);
  });
}
const SLOPES = { yaw: slopesOf("yaw"), pitch: slopesOf("pitch"), zoom: slopesOf("zoom") } as const;

/**
 * The one camera move of the walk, at `s` screens from its start (`walkAt`). It depends on the scroll alone and not on the
 * city that stands, so when a heading brings in a new city, that city appears from exactly where the last one was seen.
 */
export function cameraAt(s: number): CameraPoint {
  const last = POINTS.length - 1;
  const x = Math.min(POINTS[last]!.s, Math.max(0, s));
  const i = Math.max(0, Math.min(last - 1, POINTS.findIndex((p) => p.s >= x) - 1));
  const [a, b] = [POINTS[i]!, POINTS[i + 1]!];
  const h = b.s - a.s;
  const t = (x - a.s) / h;
  const on = (key: keyof CameraPoint) =>
    a[key] * (1 + 2 * t) * (1 - t) ** 2 +
    b[key] * t * t * (3 - 2 * t) +
    h * (SLOPES[key][i]! * t * (1 - t) ** 2 + SLOPES[key][i + 1]! * t * t * (t - 1));
  return { yaw: on("yaw"), pitch: on("pitch"), zoom: on("zoom") };
}
