// Capture 3D stills for the light Research viewer, with the screen position of every district.
//
//   npx vite --port 5391                                             in another terminal
//   PW_PATH=<path to playwright-core> node scripts/capture-run-stills.mjs [run id ...]
//
// QA_URL sets the viewer address and QA_BROWSER the browser. A GPU is needed. One camera is used for all days of a
// run, so the city grows in place while the visitor moves through the days.
//
// Writes public/corpus/stills/<id>-d<day>.webp and src/site/research/stills.json. It also copies the last day to
// public/runs/stills/<id>.webp, where `npm run bench:add` looks for the still of a run.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const viewer = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || "playwright-core");
const url = process.env.QA_URL || "http://localhost:5391/";
const outDir = path.join(viewer, "public", "corpus", "stills");
const registryDir = path.join(viewer, "public", "runs", "stills");
const manifestPath = path.join(viewer, "src", "site", "research", "stills.json");

const WIDTH = 1600;
const HEIGHT = 1000;
const FOV = 36;
const PITCH = (47 * Math.PI) / 180;
const YAW = (16 * Math.PI) / 180;

/** The cities behind the seven findings: the finding's own day, and enough others to follow the growth. */
const RUNS = {
  "sol-castle-n20-01": [10, 30, 60, 100],
  "opus56-castle-n20-01": [10, 30, 60, 100],
  "astra-castle-n20-01": [7, 30, 60, 100],
  "astra-castle-n20-02": [13, 45, 70, 100],
  "gov-opus56-c2-s1": [10, 25, 40],
  "gov-sonnet56-c3-s1": [5, 15, 40],
  // The cities that the findings are compared with.
  "opus-castle-n20-01": [10, 50, 100],
  "gov-opus56-c0-s1": [10, 25, 40],
  "gov-sonnet56-c1-s1": [5, 15, 40],
};

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((v) => v / Math.hypot(...a));

/** Projects a world point to 0..1 across and down the frame. */
function project(point, { pos, target }) {
  const forward = unit(sub(target, pos));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const v = sub(point, pos);
  const depth = dot(v, forward);
  const scale = 1 / Math.tan((FOV * Math.PI) / 360);
  return [
    0.5 + (dot(v, right) * scale) / (depth * (WIDTH / HEIGHT)) / 2,
    0.5 - (dot(v, up) * scale) / depth / 2,
  ];
}

const poseAt = (target, distance) => ({
  target,
  pos: [
    target[0] + distance * Math.cos(PITCH) * Math.sin(YAW),
    target[1] + distance * Math.sin(PITCH),
    target[2] + distance * Math.cos(PITCH) * Math.cos(YAW),
  ],
});

/** The closest camera that keeps every point inside the frame, with room for labels. */
function fit(points) {
  const range = (i) => [Math.min(...points.map((p) => p[i])), Math.max(...points.map((p) => p[i]))];
  const [x0, x1] = range(0);
  const [z0, z1] = range(2);
  let best = null;
  for (let distance = 60; distance <= 900; distance += 5) {
    for (let shift = -0.2; shift <= 0.2; shift += 0.05) {
      const pose = poseAt([(x0 + x1) / 2, 2, (z0 + z1) / 2 + shift * (z1 - z0)], distance);
      const seen = points.map((p) => project(p, pose));
      if (seen.every(([x, y]) => x > 0.09 && x < 0.91 && y > 0.12 && y < 0.88)) return pose;
      best = pose;
    }
  }
  return best;
}

const wanted = process.argv.slice(2);
const ids = wanted.length ? wanted : Object.keys(RUNS);
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {};
// The dev server lists only local runs. The deployed list also has the packed ones.
const extra = JSON.parse(fs.readFileSync(path.join(viewer, "public", "runs", "index.json"), "utf8"));
const packed = new Set(extra.map((r) => r.name));
const local = await (await fetch(new URL("runs.json", url))).json();
const catalog = [...local.filter((r) => !packed.has(r.name)), ...extra];
for (const dir of [outDir, registryDir]) fs.mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.QA_BROWSER,
  headless: false,
  args: ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--window-position=-2400,0"],
});
try {
  for (const id of ids) {
    const days = RUNS[id];
    if (!days) throw new Error(`No capture days are set for ${id}.`);
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, reducedMotion: "reduce" });
    await page.route("**/runs.json*", (route) => route.fulfill({ json: catalog }));
    page.on("pageerror", (e) => console.error(`[stills] ${id}: ${e.message}`));
    const last = days.at(-1);
    await page.goto(`${url}?screen=explore&run=${encodeURIComponent(id)}&day=${last}&lens=city`, { waitUntil: "domcontentloaded" });
    const settle = (day) => page.waitForFunction(
      ([run, d]) => {
        const s = window.__ERIDU_PROTO__?.getState?.();
        const canvas = document.querySelector(".obs-canvas");
        return window.__ERIDU_SCENE__?.isFrameReady?.() && s?.day === d && s?.sourceId?.includes(run) && canvas;
      },
      [id, day],
      { timeout: 120_000 },
    );
    await settle(last);
    await page.waitForTimeout(6000);
    await page.addStyleTag({ content: "body *{visibility:hidden!important}.obs-canvas{visibility:visible!important}" });

    const anchors = () => page.evaluate(() => {
      const scene = window.__ERIDU_SCENE__;
      const point = (a) => (a ? [...a.pos] : null);
      const seats = [];
      for (let i = 1; i <= 24; i++) {
        const a = scene.getSeatAnchor(`Agent-${i}`);
        if (a) seats.push(point(a));
      }
      return { seats, citadel: point(scene.getCastleAnchor()), harbor: point(scene.resolveAnchor("harbor")) };
    });
    const final = await anchors();
    const pose = fit([...final.seats, final.citadel, final.harbor]);
    const frames = [];
    for (const day of days) {
      await page.evaluate((d) => window.__ERIDU_PROTO__.setState({ day: d, playing: false }), day);
      await settle(day);
      await page.waitForTimeout(2500);
      await page.evaluate(({ pos, target, fov }) => {
        window.__ERIDU_SCENE__.setAutoCamera?.(false);
        window.__ERIDU_SCENE__.setCameraPose(pos, target, fov);
      }, { ...pose, fov: FOV });
      await page.waitForTimeout(3500);
      const now = await anchors();
      const at = (p) => project(p, pose).map((v) => Number(v.toFixed(4)));
      frames.push({ day, seats: now.seats.map(at), citadel: at(now.citadel), harbor: at(now.harbor) });
      const png = await page.screenshot();
      await sharp(png).webp({ quality: 74 }).toFile(path.join(outDir, `${id}-d${day}.webp`));
      console.log(`[stills] ${id} Day ${day}, ${now.seats.length} districts`);
    }
    fs.copyFileSync(path.join(outDir, `${id}-d${last}.webp`), path.join(registryDir, `${id}.webp`));
    manifest[id] = frames;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.close();
  }
} finally {
  await browser.close();
}
