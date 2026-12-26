// Capture the plates of the walk on the home page: eight camera steps through one real 20-agent city, by day and at night.
//
//   npx vite --port 5391                                             in another terminal
//   PW_PATH=<path to playwright-core> node scripts/capture-city-walk.mjs [step ...]
//
// QA_URL sets the viewer address and QA_BROWSER the browser (default: Edge). It runs headless and needs a GPU.
//
// Each plate is the city without its sky: the page shows its own sky photo behind it, so the sky stands still while the
// city comes closer. The script draws every frame twice, over black and over white, and reads the alpha from the
// difference. The camera is level and the frame is shifted instead of tilted, so walls stay vertical and the horizon is
// at the same height as the `horizon` in src/site/home/walk-path.ts.
//
// Writes public/corpus/walk/step-0N.webp (day) and step-0N-night.webp.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const viewer = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || "playwright-core");
const url = process.env.QA_URL || "http://localhost:5391/";
const outDir = path.join(viewer, "public", "corpus", "walk");

const RUN = "sol-castle-n20-01";
const DAY = 100;
const WIDTH = 1920;
const HEIGHT = 1080;
const MAX_BYTES = 85 * 1024;

/**
 * Up the canal to the bridge, right past the Forum, along the avenue to the Colosseum, then up and back.
 * `yaw` 0 looks north, 90 looks east. `horizon` is a share of the frame height. `reach` moves the point that the viewer
 * loads detail for, and only the high step needs it.
 */
const STEPS = [
  { pos: [-46, 10, 345], yaw: 0, fov: 34, horizon: 0.5 },
  { pos: [-46, 8, 215], yaw: 0, fov: 40, horizon: 0.5 },
  { pos: [-46, 5.5, 104], yaw: 0, fov: 50, horizon: 0.5 },
  { pos: [-62, 5.5, 3], yaw: 90, fov: 60, horizon: 0.5 },
  { pos: [-34, 5.5, 16], yaw: 64, fov: 58, horizon: 0.5 },
  { pos: [45, 5, 3], yaw: 90, fov: 50, horizon: 0.5 },
  { pos: [118, 5.5, 1], yaw: 88, fov: 50, horizon: 0.5 },
  { pos: [306, 46, 6], yaw: -90, fov: 42, horizon: 0.3, reach: 200 },
];

/** The far hills take the color of the horizon in the sky photo of the same theme. */
const LIGHT = {
  "": { sky: "golden_harbor", fog: "#d88a55", haze: "#c8744c" },
  "-night": { sky: "synthwave_dawn", fog: "#5a3a4c", haze: "#6d3f40" },
};

/** Cleans the edge of a cut-out plate in place. */
function trim(rgba, step) {
  const at = (x, y) => (y * WIDTH + x) * 4;
  // Far water is a pale line at the horizon, which the sky photo has already. Drop long flat pale runs there, but
  // only below open sky, because a wall can look the same.
  const row = Math.round(step.horizon * HEIGHT);
  if (!step.reach) {
    for (let y = row - 12; y < row + 14; y++) {
      let from = 0;
      for (let x = 0; x <= WIDTH; x++) {
        const i = at(x, y);
        const j = at(from, y);
        const flat = x < WIDTH && rgba[i + 3] > 0 && rgba[at(x, row - 16) + 3] === 0 && rgba[i] > 200 && rgba[i + 1] > 150 &&
          Math.abs(rgba[i] - rgba[j]) + Math.abs(rgba[i + 1] - rgba[j + 1]) + Math.abs(rgba[i + 2] - rgba[j + 2]) < 26;
        if (flat) continue;
        if (x - from > 26) for (let k = from; k < x; k++) rgba[at(k, y) + 3] = 0;
        from = x;
      }
    }
  }
  // Keep only what stands on the ground. Birds and smoke would grow with the plate.
  const keep = new Uint8Array(WIDTH * HEIGHT);
  const queue = [];
  const visit = (x, y) => {
    const n = y * WIDTH + x;
    if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT || keep[n] || rgba[n * 4 + 3] < 110) return;
    keep[n] = 1;
    queue.push(n);
  };
  for (let x = 0; x < WIDTH; x++) visit(x, HEIGHT - 1);
  while (queue.length) {
    const n = queue.pop();
    const x = n % WIDTH;
    const y = (n - x) / WIDTH;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) visit(x + dx, y + dy);
  }
  const source = Buffer.from(rgba);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = at(x, y);
      if (rgba[i + 3] === 0 || rgba[i + 3] === 255 && keep[y * WIDTH + x]) continue;
      // An edge pixel takes the color of the solid pixels beside it, so no trace of the capture color is left.
      const sum = [0, 0, 0];
      let solid = 0;
      let grounded = false;
      for (let v = Math.max(0, y - 2); v <= Math.min(HEIGHT - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(WIDTH - 1, x + 2); u++) {
          const j = at(u, v);
          if (!keep[v * WIDTH + u]) continue;
          grounded = true;
          if (source[j + 3] < 255) continue;
          solid++;
          for (let c = 0; c < 3; c++) sum[c] += source[j + c];
        }
      }
      if (!grounded) rgba.fill(0, i, i + 4);
      else if (solid) for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(sum[c] / solid);
    }
  }
}

const wanted = process.argv.slice(2).map(Number);
const steps = STEPS.map((step, i) => ({ ...step, n: i + 1 })).filter((s) => !wanted.length || wanted.includes(s.n));
// The dev server lists only local runs. The deployed list also has the packed ones.
const extra = JSON.parse(fs.readFileSync(path.join(viewer, "public", "runs", "index.json"), "utf8"));
const packed = new Set(extra.map((r) => r.name));
const local = await (await fetch(new URL("runs.json", url))).json();
const catalog = [...local.filter((r) => !packed.has(r.name)), ...extra];
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.QA_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, reducedMotion: "reduce" });
  page.on("pageerror", (e) => console.error(`[walk] ${e.message}`));
  await page.route("**/runs.json*", (route) => route.fulfill({ json: catalog }));
  // Three.js reports each scene and renderer to this object when it exists.
  await page.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__seen = [];
    window.__THREE_DEVTOOLS__.addEventListener("observe", (e) => window.__seen.push(e.detail));
  });
  await page.goto(`${url}?screen=explore&run=${RUN}&day=${DAY}&lens=city`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    ([run, day]) => {
      const s = window.__ERIDU_PROTO__?.getState?.();
      return window.__ERIDU_SCENE__?.isFrameReady?.() && s?.day === day && s?.sourceId?.includes(run);
    },
    [RUN, DAY],
    { timeout: 240_000 },
  );
  await page.waitForTimeout(6000);
  await page.addStyleTag({ content: "body *{visibility:hidden!important}.obs-canvas{visibility:visible!important}" });

  await page.evaluate(() => {
    const walk = (window.__walk = { camera: null, background: null });
    const scene = (walk.scene = window.__seen.find((o) => o.isScene && o.children.length > 10));
    for (const renderer of window.__seen.filter((o) => o.isWebGLRenderer || o.constructor.name === "WebGLRenderer")) {
      const render = renderer.render.bind(renderer);
      renderer.render = (s, camera) => {
        const c = walk.camera;
        if (s !== scene || !camera.isPerspectiveCamera || !c) return render(s, camera);
        const yaw = (c.yaw * Math.PI) / 180;
        const [x, y, z] = c.pos;
        camera.position.set(x, y, z);
        camera.lookAt(x + Math.sin(yaw), y, z - Math.cos(yaw));
        camera.fov = c.fov;
        camera.near = 0.5;
        camera.updateProjectionMatrix();
        camera.projectionMatrix.elements[9] = 2 * c.horizon - 1;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        camera.updateMatrixWorld(true);
        const background = scene.background;
        if (walk.background) scene.background = scene.fog.color.clone().set(walk.background);
        render(s, camera);
        scene.background = background;
      };
    }
  });

  /** Asks the viewer for a frame. The nudge makes it draw again when nothing else changed. */
  const draw = (step, light, background, nudge) =>
    page.evaluate(
      ({ step, light, background, nudge }) => {
        const viewer = window.__ERIDU_SCENE__;
        const { scene } = window.__walk;
        const yaw = (step.yaw * Math.PI) / 180;
        const [dx, dz] = [Math.sin(yaw), -Math.cos(yaw)];
        const [x, y, z] = step.pos;
        window.__walk.camera = step;
        window.__walk.background = background;
        viewer.setAutoCamera?.(false);
        viewer.setHideHud?.(true);
        scene.children[0].visible = false; // The sky dome.
        viewer.setLivingCityEnabled?.(false); // Smoke and birds.
        scene.fog.color.set(light.fog);
        scene.traverse((o) => {
          for (const m of [o.material ?? []].flat()) {
            const haze = m.userData?.uHorizonHazeCol;
            if (haze) haze.value = scene.fog.color.clone().set(light.haze);
          }
        });
        // The viewer picks what to draw from its own camera, so that one stands behind ours with a wider lens.
        if (step.reach) viewer.setCameraPose([x, y + nudge, z], [x + dx * step.reach, 1, z + dz * step.reach], step.fov);
        else viewer.setCameraPose([x - dx * 14, y + 8 + nudge, z - dz * 14], [x + dx * 60, 1, z + dz * 60], 80);
      },
      { step, light, background, nudge },
    );
  const pixels = async () => sharp(await page.screenshot()).removeAlpha().raw().toBuffer();

  for (const [suffix, light] of Object.entries(LIGHT)) {
    await page.evaluate((sky) => window.__ERIDU_SCENE__.setAtmospherePreset(sky), light.sky);
    await page.waitForTimeout(3000);
    for (const step of steps) {
      await draw(step, light, "#000000", 0);
      await page.waitForTimeout(2500);
      await draw(step, light, "#000000", 0.001);
      await page.waitForTimeout(700);
      const black = await pixels();
      await draw(step, light, "#ffffff", 0.002);
      await page.waitForTimeout(700);
      const white = await pixels();

      let range = 0;
      const spread = (i) => white[i] - black[i] + white[i + 1] - black[i + 1] + white[i + 2] - black[i + 2];
      for (let i = 0; i < 3 * WIDTH * 20; i += 3) range = Math.max(range, spread(i));
      if (range < 300) throw new Error(`Step ${step.n}: the sky did not change between the two frames.`);
      const out = Buffer.alloc(WIDTH * HEIGHT * 4);
      for (let p = 0; p < WIDTH * HEIGHT; p++) {
        const share = 1 - spread(p * 3) / range;
        const alpha = share > 0.94 ? 1 : share < 0.06 ? 0 : share;
        out[p * 4 + 3] = Math.round(alpha * 255);
        if (alpha) for (let c = 0; c < 3; c++) out[p * 4 + c] = Math.min(255, black[p * 3 + c] / alpha);
      }
      trim(out, step);
      const plate = sharp(out, { raw: { width: WIDTH, height: HEIGHT, channels: 4 } });
      const encode = (quality) =>
        plate.clone().webp({ quality, alphaQuality: 60, effort: 6, smartSubsample: true, preset: "photo" }).toBuffer();
      let quality = 70;
      let file = await encode(quality);
      while (file.length > MAX_BYTES && quality > 20) file = await encode((quality -= 4));
      const name = `step-0${step.n}${suffix}.webp`;
      fs.writeFileSync(path.join(outDir, name), file);
      console.log(`[walk] ${name}: ${(file.length / 1024).toFixed(1)} KB at quality ${quality}`);
    }
  }
} finally {
  await browser.close();
}
