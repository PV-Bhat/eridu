import { describe, expect, it } from "vitest";
import type { BenchRegistry } from "../../bench/registry";
import { getFindingById } from "../../prototype/research/findings-catalog";
import { HOME_FRAMING, HOME_SHOTS, HOME_SHOT_ORDER } from "./home-shots";
import { compact, fitShot } from "./home-stage-boot";

// The project has no Node types, so this names the few calls that the tests make.
const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const fs = getBuiltinModule("node:fs") as {
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
  readdirSync(dir: string, options: { recursive: true }): string[];
};
const viewer = `${(import.meta as unknown as { dirname: string }).dirname}/../../..`;
const read = (file: string) => fs.readFileSync(`${viewer}/${file}`, "utf8");
const registry = JSON.parse(read("public/corpus/bench-registry.json")) as BenchRegistry;
/** The published replays: `runs/packs/` lives in the repository, `packs/` arrives at deploy time. */
const published = new Map(
  (JSON.parse(read("public/runs/index.json")) as { name: string; pack: string; days: number; score: number }[]).map((r) => [r.name, r]),
);
/** En and em dashes, written as code points so that this file holds neither. */
const DASH = new RegExp(`[${String.fromCodePoint(0x2013, 0x2014)}]`);
/** Explore names the messages lens "signals". */
const EXPLORE_LENS: Record<string, string> = { comms: "signals" };

describe("the shots of the live city on the home page", () => {
  it("has one shot for each slide, in the order of the walk", () => {
    expect(Object.keys(HOME_SHOTS).sort()).toEqual([...HOME_SHOT_ORDER].sort());
    for (const id of HOME_SHOT_ORDER) expect(HOME_SHOTS[id].id).toBe(id);
  });

  it("uses the exact pack, final score and days of a real run", () => {
    for (const shot of Object.values(HOME_SHOTS)) {
      const run = registry.runs.find((r) => r.id === shot.runId);
      expect(run, shot.id).toBeDefined();
      expect(shot.packPath, shot.id).toBe(run!.packPath);
      expect(shot.finalScore, shot.id).toBe(run!.activeScore);
      expect(shot.day, shot.id).toBeGreaterThanOrEqual(1);
      expect(shot.day, shot.id).toBeLessThanOrEqual(run!.days);
      // A replay that the repository publishes itself must be on disk and agree with its catalog.
      const row = published.get(shot.runId);
      if (shot.packPath.startsWith("/runs/packs/")) {
        expect(row?.pack, shot.id).toBe(shot.packPath.slice(1));
        expect(row?.score, shot.id).toBe(shot.finalScore);
        expect(fs.existsSync(`${viewer}/public${shot.packPath}`), shot.id).toBe(true);
      }
    }
  });

  it("opens each finding on the run, day and lens of the research catalog", () => {
    for (const id of ["parity", "capability", "promise-gap", "boundaries", "secret-order"] as const) {
      const finding = getFindingById(id)!;
      const shot = HOME_SHOTS[id];
      expect(shot.runId, id).toBe(finding.runId);
      expect(shot.day, id).toBe(finding.day);
      expect(EXPLORE_LENS[shot.lens] ?? shot.lens, id).toBe(finding.lens);
    }
  });

  it("links each shot to the same view in Explore, and says it without dashes", () => {
    for (const shot of Object.values(HOME_SHOTS)) {
      const url = new URL(shot.exploreHref, "https://openeridu.com/");
      expect(url.pathname, shot.id).toBe("/explore");
      expect(url.searchParams.get("run"), shot.id).toBe(shot.runId);
      expect(Number(url.searchParams.get("day")), shot.id).toBe(shot.day);
      expect(url.searchParams.get("lens"), shot.id).toBe(EXPLORE_LENS[shot.lens] ?? shot.lens);
      expect(shot.caption, shot.id).not.toMatch(DASH);
      expect(shot.caption, shot.id).toContain(`Day ${shot.day}`);
    }
  });

  it("frames every slide, and turns the camera with the scroll on each", () => {
    expect(Object.keys(HOME_FRAMING).sort()).toEqual([...HOME_SHOT_ORDER].sort());
    for (const id of HOME_SHOT_ORDER) {
      const f = HOME_FRAMING[id];
      // The side of the city that the presets of the viewer look from.
      expect(f.yaw, id).toBeGreaterThanOrEqual(0);
      expect(f.yaw, id).toBeLessThanOrEqual(60);
      expect(f.pitch, id).toBeGreaterThanOrEqual(10);
      expect(f.pitch, id).toBeLessThanOrEqual(60);
      expect(f.sweep, id).toBeGreaterThanOrEqual(18);
      expect(f.drift, id).toBeGreaterThan(0);
      expect(f.zoom, id).toBeGreaterThan(0.8);
    }
    // All five districts of the charter run stay in the picture.
    expect(HOME_FRAMING.boundaries).toMatchObject({ focus: "city" });
    expect(HOME_FRAMING.boundaries.zoom).toBeGreaterThanOrEqual(1);
    // The finale is the lowest shot and turns fastest.
    const finale = HOME_FRAMING.finale;
    expect(finale.drift).toBe(2.6);
    expect(Math.min(...HOME_SHOT_ORDER.map((id) => HOME_FRAMING[id].pitch))).toBe(finale.pitch);
  });

  it("ends on the night panorama, and only the finale orbits", () => {
    expect(Object.values(HOME_SHOTS).filter((s) => s.panoramicOrbit).map((s) => s.id)).toEqual(["finale"]);
    expect(HOME_SHOTS.finale).toMatchObject({ runId: "astra-castle-n20-02", day: 100, lens: "city" });
  });
});

describe("the live stage of the home page", () => {
  it("is a door that light code opens on demand only", () => {
    const shots = read("src/site/home/home-shots.ts");
    // The shots are plain data for the light page: types only, no renderer.
    expect([...shots.matchAll(/^import\s+(?!type\b)/gm)]).toEqual([]);
    const statics = fs
      .readdirSync(`${viewer}/src/site`, { recursive: true })
      .map((f) => f.replace(/\\/g, "/"))
      .filter((f) => /\.tsx?$/.test(f) && !/home-stage-boot\.ts$|\.test\.tsx?$/.test(f))
      .filter((f) => /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s*["'][^"']*home-stage-boot["']/m.test(read(`src/site/${f}`)));
    expect(statics).toEqual([]);
    const boot = read("src/site/home/home-stage-boot.ts");
    // The canvas never takes the scroll, and never opens the door of Research.
    expect(boot).toMatch(/canvas\.style\.pointerEvents = "none"/);
    expect(boot).not.toMatch(/research-stage-boot["']/);
    expect(boot).not.toMatch(DASH);
  });

  it("writes the numbers of the viewer short, and frames every district", () => {
    expect([compact(0), compact(812), compact(16_852), compact(1_395_179), compact(13_780_860), compact(851_682_811)]).toEqual(
      ["0", "812", "16.9K", "1.40M", "13.8M", "852M"],
    );
    const places = [[-120, 2, -80], [140, 2, 60], [10, 80, 0]] as const;
    for (const aspect of [0.5, 1.6]) {
      const shot = fitShot(places, aspect)!;
      expect(shot.distance).toBeGreaterThan(60);
      expect(shot.pitchDeg).toBe(aspect < 0.9 ? 56 : 36);
    }
    expect(fitShot([], 1.6)).toBeNull();
    // A lower camera needs more distance to keep the same places in the picture.
    const low = fitShot(places, 1.6, 37, 54, 15)!;
    expect(low.pitchDeg).toBe(15);
    expect(low.distance).toBeGreaterThan(fitShot(places, 1.6, 37)!.distance * 0.8);
  });

  it("keeps the frame free of tooltips, bubbles and landmark chips, and darkens its sky at night", () => {
    const boot = read("src/site/home/home-stage-boot.ts");
    expect(boot).toMatch(/\.home-live-stage,\.home-live-stage \*\{pointer-events:none!important/);
    expect(boot).toMatch(/removeAttribute\("title"\)/);
    expect(boot).toMatch(/showSpeechBubbles: false/);
    expect(boot).not.toMatch(/is-castle|is-bubble/);
    expect(boot).toMatch(/setScrollProgress\(slideId, progress\)/);
    expect(boot).toMatch(/scene\.onBeforeRender = /);
  });
});
