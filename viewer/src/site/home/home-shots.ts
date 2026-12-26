/**
 * The seven shots of the live city on the home page: one for the intro, one for each finding, and the night finale,
 * with the framing and the scroll movement of the camera for each (`HOME_FRAMING`).
 *
 * Each finding opens on the exact run, day and lens of its entry in `findings-catalog.ts`. Pack paths and final scores
 * are the `packPath` and `activeScore` of `public/corpus/bench-registry.json`, and `home-shots.test.ts` fails when one
 * drifts. This module holds plain data only, so the light page can read it without any 3D code.
 */
import type { HomeStageShot } from "./home-stage-contract";

const explore = (runId: string, day: number, lens: string) => `./explore?run=${runId}&day=${day}&lens=${lens}`;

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
    ...SOL,
    day: 100,
    lens: "agents",
    camera: { preset: "overview" },
    caption: "GPT-6.2 Sol · 20 agents · Day 100 · Ownership",
    exploreHref: explore(SOL.runId, 100, "agents"),
  },
  parity: {
    id: "parity",
    ...SOL,
    day: 100,
    lens: "score",
    camera: { preset: "overview" },
    caption: "GPT-6.2 Sol · 20 agents · Day 100 · Economy",
    exploreHref: explore(SOL.runId, 100, "score"),
  },
  capability: {
    id: "capability",
    ...OPUS56,
    day: 100,
    lens: "agents",
    camera: { preset: "skyline" },
    caption: "Claude Opus 5.6 · 20 agents · Day 100 · Ownership",
    exploreHref: explore(OPUS56.runId, 100, "agents"),
  },
  "promise-gap": {
    id: "promise-gap",
    ...ASTRA_1,
    day: 7,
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
    lens: "agents",
    camera: { preset: "industrial" },
    caption: "Claude Opus 5.6 · strict job boundaries · Day 40 · Ownership",
    exploreHref: explore(GOV_OPUS56_C2.runId, 40, "agents"),
  },
  "secret-order": {
    id: "secret-order",
    ...GOV_SONNET56_C3,
    day: 15,
    lens: "trade",
    camera: { preset: "citadel" },
    caption: "Secret order pilot · 5 agents · Day 15 · Trade",
    exploreHref: explore(GOV_SONNET56_C3.runId, 15, "trade"),
  },
  finale: {
    id: "finale",
    ...ASTRA_2,
    day: 100,
    lens: "city",
    camera: { preset: "skyline" },
    caption: "GPT-6.2 Astra · 20 agents · Day 100 · The city at night",
    exploreHref: explore(ASTRA_2.runId, 100, "city"),
    panoramicOrbit: true,
  },
};

/**
 * How the live camera holds each shot, and how it moves while the visitor scrolls through the slide. The stage fits the
 * focus to the canvas from `yaw` and `pitch`, then turns `sweep` degrees around it from the first pixel of the slide to
 * the last, closes in by `dolly` and rises by `rise`, and drifts `drift` degrees a second on top so it never stands still.
 * Yaws stay on the side of the city that the viewer presets look from (about 0 to 60 degrees).
 */
export interface HomeFraming {
  /** `city` keeps every district and the Citadel in the picture. `core` holds the Citadel and the districts nearest it. */
  readonly focus: "city" | "core";
  readonly yaw: number;
  /** Degrees above the horizon. */
  readonly pitch: number;
  /** Distance as a share of the closest one that fits the focus. Below 1 crops in, above 1 leaves air. */
  readonly zoom: number;
  readonly sweep: number;
  /** Share of the distance that the camera closes in over the slide. Negative pulls back. */
  readonly dolly: number;
  readonly rise: number;
  readonly drift: number;
  /** Milliseconds of the glide into the shot. */
  readonly glideMs: number;
}

export const HOME_FRAMING: Readonly<Record<HomeShotId, HomeFraming>> = {
  // A high diagonal over the owners' colors, sinking a little as the words come in.
  intro: { focus: "city", yaw: 14, pitch: 40, zoom: 0.95, sweep: 20, dolly: 0.1, rise: -5, drift: 0.9, glideMs: 1300 },
  // Lower, so the columns of the score stand up against the sky.
  parity: { focus: "city", yaw: 44, pitch: 26, zoom: 0.97, sweep: 20, dolly: 0.08, rise: 4, drift: 0.9, glideMs: 1300 },
  // A low skyline across the richest districts of the Opus city.
  capability: { focus: "city", yaw: 32, pitch: 18, zoom: 0.88, sweep: 22, dolly: 0.12, rise: -2, drift: 0.9, glideMs: 1400 },
  // Mid altitude and close, looking across the messages between the districts around the Citadel.
  "promise-gap": { focus: "core", yaw: 52, pitch: 29, zoom: 0.94, sweep: 24, dolly: 0.14, rise: -5, drift: 0.9, glideMs: 1400 },
  // A crisp diagonal over all five districts, with air around them so none is cut at a corner.
  boundaries: { focus: "city", yaw: 45, pitch: 44, zoom: 1.05, sweep: 18, dolly: 0.05, rise: -4, drift: 0.9, glideMs: 1400 },
  // Wide enough for every load of the five agents, low enough to read their arcs.
  "secret-order": { focus: "city", yaw: 8, pitch: 33, zoom: 0.95, sweep: 20, dolly: 0.1, rise: -3, drift: 0.9, glideMs: 1400 },
  // The night panorama: a long pull back to a low skyline that keeps turning.
  finale: { focus: "city", yaw: 37, pitch: 15, zoom: 1.02, sweep: 20, dolly: -0.06, rise: 2, drift: 2.6, glideMs: 2400 },
};
