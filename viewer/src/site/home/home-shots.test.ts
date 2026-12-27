import { describe, expect, it } from "vitest";
import type { BenchRegistry } from "../../bench/registry";
import { MONUMENT_TIERS, monumentCount } from "../../prototype/monument-tiers";
import { getFindingById } from "../../prototype/research/findings-catalog";
import { HOME_FRAMING, HOME_SHOTS, HOME_SHOT_ORDER, ORBIT, SHOWCASE, SLIDE_SCREENS, SWAY, cameraAt, snapshotOf, walkAt } from "./home-shots";
import { compact, fitShot, idleYaw, settleAt } from "./home-stage-boot";
import { INTRO_SHOT } from "./walk-facts";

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

  it("opens on the showcase city, built in code with every monument, and needs no download", () => {
    const intro = HOME_SHOTS.intro;
    expect(intro).toMatchObject({ ...SHOWCASE, day: 100, lens: "city" });
    // Its curtain sweeps the live city away to the ownership of the swarm. No other slide has one.
    expect(intro.curtainLens).toBe("agents");
    expect(Object.values(HOME_SHOTS).filter((s) => s.curtainLens).map((s) => s.id)).toEqual(["intro"]);
    expect(intro.snapshotPath).toBeUndefined();
    expect(monumentCount(intro.finalScore)).toBe(MONUMENT_TIERS.length);
    // The frame shows the caption and the link of the first shot before this module arrives.
    expect({ caption: intro.caption, exploreHref: intro.exploreHref }).toEqual(INTRO_SHOT);
  });

  it("reads one baked day for each recorded shot, the same days the bake script writes", () => {
    const script = read("scripts/bake-home-snapshots.mjs");
    const baked = [...script.matchAll(/\{ runId: "([^"]+)", day: (\d+), packPath: "([^"]+)", lens: "(\w+)" \}/g)].map(
      ([, runId, day, packPath, lens]) => ({ runId, day: Number(day), packPath, lens }),
    );
    const recorded = Object.values(HOME_SHOTS).filter((s) => !s.sourceId);
    expect(baked).toEqual(recorded.map(({ runId, day, packPath, lens }) => ({ runId, day, packPath, lens })));
    for (const shot of recorded) expect(shot.snapshotPath, shot.id).toBe(snapshotOf(shot.runId, shot.day));
  });

  it("uses the exact pack, final score and days of a real run", () => {
    for (const shot of Object.values(HOME_SHOTS).filter((s) => !s.sourceId)) {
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
      // Explore opens a city built in code from `?city=`, and a recorded run from `?run=`.
      expect(url.searchParams.get(shot.sourceId ? "city" : "run"), shot.id).toBe(shot.runId);
      expect(Number(url.searchParams.get("day")), shot.id).toBe(shot.day);
      expect(url.searchParams.get("lens"), shot.id).toBe(EXPLORE_LENS[shot.lens] ?? shot.lens);
      expect(shot.caption, shot.id).not.toMatch(DASH);
      expect(shot.caption, shot.id).toContain(`Day ${shot.day}`);
    }
  });

  it("leaves each slide on the exact pose that the next one opens on", () => {
    for (let i = 1; i < HOME_SHOT_ORDER.length; i++) {
      const [before, after] = [HOME_SHOT_ORDER[i - 1]!, HOME_SHOT_ORDER[i]!];
      expect(walkAt(before, 1), after).toBeCloseTo(walkAt(after, 0), 9);
      const [left, right] = [cameraAt(walkAt(before, 1)), cameraAt(walkAt(after, 0))];
      for (const key of ["yaw", "pitch", "zoom"] as const) expect(left[key], `${after} ${key}`).toBeCloseTo(right[key], 6);
    }
    // Progress outside a slide holds its ends, so a report from the page can never throw the camera off its path.
    expect(walkAt("parity", -3)).toBe(walkAt("parity", 0));
    expect(walkAt("parity", 9)).toBe(walkAt("parity", 1));
    expect(cameraAt(-5)).toEqual(cameraAt(0));
    expect(cameraAt(99)).toEqual(cameraAt(walkAt("finale", 1)));
  });

  it("moves the camera at one gentle speed through the whole walk, with no turn back and no jump in speed", () => {
    const end = walkAt("finale", 1);
    const h = 0.001;
    const speed = (s: number, key: "yaw" | "pitch" | "zoom") => (cameraAt(s + h)[key] - cameraAt(s)[key]) / h;
    for (let s = 0; s + 2 * h < end; s += 0.01) {
      // Degrees a screen of scroll: always clockwise, and far from a spin.
      expect(speed(s, "yaw"), `yaw at ${s.toFixed(2)}`).toBeGreaterThan(-1e-6);
      expect(speed(s, "yaw"), `yaw at ${s.toFixed(2)}`).toBeLessThan(16);
      expect(Math.abs(speed(s, "pitch")), `pitch at ${s.toFixed(2)}`).toBeLessThan(24);
      // The speed itself is continuous, across a heading as anywhere else.
      for (const key of ["yaw", "pitch", "zoom"] as const) expect(Math.abs(speed(s + h, key) - speed(s, key)), `${key} at ${s.toFixed(2)}`).toBeLessThan(0.15);
    }
    // The whole walk turns less than half around the city, where it used to go all the way and more.
    expect(cameraAt(end).yaw - cameraAt(0).yaw).toBeLessThan(180);
  });

  it("sways without ever starting over, and only the finale adds an orbit", () => {
    for (const held of [0, 2, 4, 8, 12, 500]) expect(Math.abs(idleYaw(held))).toBeLessThanOrEqual(SWAY + 1e-9);
    expect(idleYaw(0, 26)).toBe(26);
    expect(ORBIT).toBe(2.6);
    // The orbit always wins over the sway, so the finale never turns back.
    for (let t = 0; t < 20; t += 0.25) expect(idleYaw(t + 0.25, ORBIT * (t + 0.25))).toBeGreaterThan(idleYaw(t, ORBIT * t));
  });

  it("starts a new city almost whole and settles it, with no pop and no overshoot", () => {
    expect(settleAt(0)).toBeCloseTo(0.94, 6);
    expect(settleAt(1)).toBeCloseTo(1, 6);
    expect(settleAt(2)).toBeCloseTo(1, 6);
    for (let i = 1; i <= 100; i++) {
      expect(settleAt(i / 100)).toBeGreaterThanOrEqual(settleAt((i - 1) / 100));
      expect(settleAt(i / 100)).toBeLessThanOrEqual(1);
    }
  });

  it("frames every slide on the camera path", () => {
    expect(Object.keys(HOME_FRAMING).sort()).toEqual([...HOME_SHOT_ORDER].sort());
    for (const id of HOME_SHOT_ORDER) {
      const f = HOME_FRAMING[id];
      expect(f.pitch, id).toBeGreaterThanOrEqual(10);
      expect(f.pitch, id).toBeLessThanOrEqual(60);
      expect(f.zoom, id).toBeGreaterThan(0.8);
      expect(SLIDE_SCREENS[id], id).toBeGreaterThan(0);
      const { yaw, pitch, zoom } = cameraAt(walkAt(id, f.at));
      expect(yaw, id).toBeCloseTo(f.yaw, 6);
      expect(pitch, id).toBeCloseTo(f.pitch, 6);
      expect(zoom, id).toBeCloseTo(f.zoom, 6);
    }
    // All five districts of the charter run stay in the picture.
    expect(HOME_FRAMING.boundaries).toMatchObject({ focus: "city" });
    expect(HOME_FRAMING.boundaries.zoom).toBeGreaterThanOrEqual(1);
    // The finale is the lowest shot, and comes to rest looking over the city at the sunset.
    const finale = HOME_FRAMING.finale;
    expect(Math.min(...HOME_SHOT_ORDER.map((id) => HOME_FRAMING[id].pitch))).toBe(finale.pitch);
    expect(finale.at).toBe(1);
    expect(finale.yaw).toBeGreaterThan(112);
    expect(finale.yaw).toBeLessThan(124);
  });

  it("ends on the dusk panorama, and only the finale orbits", () => {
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

  it("keeps the frame free of browser tooltips, bubbles and landmark chips, and darkens its sky at night", () => {
    const boot = read("src/site/home/home-stage-boot.ts");
    expect(boot).toMatch(/\.home-live-stage,\.home-live-stage \*\{pointer-events:none!important/);
    expect(boot).toMatch(/removeAttribute\("title"\)/);
    expect(boot).toMatch(/showSpeechBubbles: false/);
    expect(boot).not.toMatch(/is-castle|is-bubble/);
    expect(boot).toMatch(/setScrollProgress\(slideId, progress\)/);
    expect(boot).toMatch(/scene\.onBeforeRender = /);
    // The night keeps the photo clouds in view, with no tint that floods the low sky.
    expect(boot).not.toMatch(/uSkyPhotoLowTint/);
    expect(read("src/prototype/materials.ts")).not.toMatch(/uSkyPhotoLowTint/);
  });

  it("darkens the mountains and the water with the sky, stops at dusk on the finale, and leaves its panorama clear", () => {
    const boot = read("src/site/home/home-stage-boot.ts");
    const materials = read("src/prototype/materials.ts");
    for (const key of ["uHorizonHazeCol", "uSkyHorizonCol", "uSkyZenithCol", "uSunCol"]) {
      expect(boot, key).toContain(`["${key}", MIDNIGHT.`);
      expect(materials, key).toMatch(new RegExp(`${key}(: \\{ value| = horizonHazeUniform)`));
    }
    expect(boot).toContain("m.uniform.value.copy(m.kept)");
    expect(Number(/FINALE_NIGHT = ([\d.]+)/.exec(boot)![1])).toBeLessThan(0.8);
    expect(boot).toContain("|| presented.panoramicOrbit) return [];");
    expect(HOME_SHOTS.finale.caption).toContain("The city at dusk");
  });

  it("melts the last picture of a city into the next one, and never blanks the frame in between", () => {
    const boot = read("src/site/home/home-stage-boot.ts");
    // One copy on the GPU, in the task that drew the picture. Nothing is encoded or read back.
    expect(boot).toContain("still.drawImage(canvas, 0, 0);");
    expect(boot).not.toMatch(/toDataURL|toBlob|getImageData|captureDataUrl|captureSnapshotPng/);
    expect(boot).toMatch(/if \(shownFrame\) await keepLastPicture\(signal\);\s+return day;/);
    expect(Number(/MELT_MS = (\d+)/.exec(boot)![1])).toBe(420);
    // The camera takes its place again right after the renderer has opened the new city on a view of its own.
    const draw = boot.slice(boot.indexOf("draw(request, frame) {"), boot.indexOf("onShown(request) {"));
    expect(draw.indexOf("raiseBridge();")).toBeLessThan(draw.indexOf("scene.setFrame("));
    expect(draw.indexOf("place(request.shot,")).toBeGreaterThan(draw.indexOf("scene.setFrame("));
    // The page smooths the scroll once. The stage follows it almost directly.
    expect(Number(/const SCROLL_LAG = ([\d.]+)/.exec(boot)![1])).toBeLessThanOrEqual(0.06);
  });

  it("takes the pointer only on the emblems of the agents and their reset chip, never the wheel", () => {
    const boot = read("src/site/home/home-stage-boot.ts");
    expect(boot).toContain(".home-live-stage :is(.hs-emblem,.hs-reset){pointer-events:auto!important}");
    expect(boot).not.toMatch(/addEventListener\("(wheel|touchmove|scroll)"/);
    expect(boot).not.toMatch(/preventDefault\(\)/);
    // A click picks an agent out or lets it go, the same rule as `toggleFocus`.
    expect(boot).toContain("setFocus(toggleFocus(focus, seat))");
    expect(boot).toContain("setFocus(toggleFocus(focus, null))");
  });

  it("hosts the renderer as a page of the site: no opening of Explore over the sea, crisp on a desktop", () => {
    const boot = read("src/site/home/home-stage-boot.ts");
    expect(boot).toContain("{ site: true, crisp: !constrained }");
    const scene = read("src/prototype/scene.ts");
    expect(scene).toContain("const initialHome = !host.site && screenFromSearch(entrySearch)");
  });
});
