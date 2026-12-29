#!/usr/bin/env node
// Fails when a light page (Home, Guide, Benchmark, Research, Data) stops being light. Run it after `npm run build`.
//
//   node scripts/check-site-bundle.mjs [--dist <dir>]
//
// It reads the built files, not the build config: from each page it follows every script that the browser loads at
// once, and then every script that the page can load later. There are three doors to 3D code:
//
//   viewer-boot          Explore, Watch and Run a swarm. No light page opens it.
//   research-stage-boot  The live 3D Research Explorer (housed inside /explore?mode=research). No light page opens it.
//   home-stage-boot      The live city of the walk on Home. Only the walk may import it, and only on demand.
//
// Each light-page stage has exactly one importer: a script that only its own page runs. On that page the stage is where
// the light part ends. On every other page that importer is stopped, because those pages never run it. Guide, Benchmark,
// Editorial Research and Data reach no 3D code at all, neither at once nor later.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const MAX_JS_KB = 45;
const MAX_HOME_KB = 230;
const PAGES = { "/": "index.html", "/guide": "guide.html", "/bench": "bench.html", "/research": "research.html", "/data": "data.html" };
const VIEWER_DOOR = /(?:^|\/)viewer-boot-[^/]+\.js$/;
const RESEARCH_STAGE_DOOR = /(?:^|\/)research-stage-boot-[^/]+\.js$/;
/**
 * `preloaded`: whether the page preloads the importer itself. The walk arrives on demand from the site entry, so Home
 * preloads nothing of it. Editorial `/research` is zero-3D (`research-stage-boot` belongs exclusively to `/explore`).
 */
const STAGES = [
  { name: "home-stage-boot", route: "/", file: /(?:^|\/)home-stage-boot-[^/]+\.js$/, preloaded: false },
];
const SITE_ENTRY = /(?:^|\/)site-[^/]+\.js$/;
/**
 * The renderer class, the include syntax of its shader chunks and the global that Three.js registers. Minifying keeps
 * all three. A small shader that a page writes for itself has none of them, so it may stay.
 */
const THREE = /WebGLRenderer|#include <\w+>|__THREE__/;
const VIEWER_CHUNK = /(?:^|\/)(?:vendor-three|shared-engine|scene|prototype|run-adapter)-[^/]+\.js$/;

const viewer = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = process.argv.indexOf("--dist");
const dist = at > 0 ? path.resolve(process.argv[at + 1]) : path.join(viewer, "dist");
const kb = (bytes) => bytes / 1024;
const gzip = (file) => zlib.gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length;

const scripts = new Map();
function parse(file) {
  let entry = scripts.get(file);
  if (!entry) {
    const code = fs.readFileSync(path.join(dist, file), "utf8");
    const resolve = (ref) => path.posix.join(path.posix.dirname(file), ref);
    entry = {
      now: [...code.matchAll(/(?:\bfrom|\bimport)\s*["'`](\.[^"'`]+\.js)["'`]/g)].map((m) => resolve(m[1])),
      later: [...code.matchAll(/\bimport\(\s*["'`](\.[^"'`]+\.js)["'`]/g)].map((m) => resolve(m[1])),
      three: THREE.test(code) || VIEWER_CHUNK.test(file),
    };
    scripts.set(file, entry);
  }
  return entry;
}

/** Every script from `roots` along `edges`. `stop` names the scripts that this page never runs. */
function reach(roots, edges, stop) {
  const seen = new Set();
  const queue = [...roots];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || stop(file)) continue;
    seen.add(file);
    queue.push(...edges(parse(file)));
  }
  return seen;
}

const local = (url) => decodeURIComponent(url).replace(/^.*?(assets|fonts|sky|brand)\//, "$1/");
const failures = [];
const pages = {};
for (const [route, page] of Object.entries(PAGES)) {
  const pagePath = path.join(dist, page);
  if (!fs.existsSync(pagePath)) {
    failures.push(`${route}: the build has no ${page}`);
    continue;
  }
  const html = fs.readFileSync(pagePath, "utf8");
  const attrs = (pattern) => [...html.matchAll(pattern)].map((m) => local(m[1]));
  const roots = [
    ...attrs(/<script\b[^>]*\bsrc="([^"]+\.js)"/g),
    ...attrs(/<link\b[^>]*rel="modulepreload"[^>]*href="([^"]+\.js)"/g),
  ];
  if (!roots.length) failures.push(`${route}: ${page} loads no script`);
  // Home loads one more chunk at once: the site entry that boot imports.
  const site = roots.flatMap((file) => parse(file).later).filter((file) => SITE_ENTRY.test(file));
  pages[route] = { page, roots, site, css: [...new Set(attrs(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+\.css)"/g))] };
}

// The site entry can import each page, but a page runs only its own. Each stage has one importer, which imports it on
// demand and which no other page runs at once.
const assets = fs.readdirSync(path.join(dist, "assets")).filter((name) => name.endsWith(".js")).map((name) => `assets/${name}`);
for (const stage of STAGES) {
  const importers = assets.filter((file) => [...parse(file).now, ...parse(file).later].some((ref) => stage.file.test(ref)));
  if (importers.length !== 1) {
    failures.push(`${stage.route}: ${importers.length} scripts import ${stage.name}, not one`);
    continue;
  }
  const importer = importers[0];
  stage.importer = importer;
  if (parse(importer).now.some((ref) => stage.file.test(ref))) failures.push(`${stage.route}: ${stage.name} loads at once, not on demand`);
  if (SITE_ENTRY.test(importer)) failures.push(`${stage.route}: the site entry imports ${stage.name}, so every page could open it`);
  for (const [route, { roots, site }] of Object.entries(pages)) {
    const own = route === stage.route;
    if (roots.some((file) => stage.file.test(file))) failures.push(`${route}: preloads ${stage.name}`);
    if (stage.preloaded && own !== roots.includes(importer)) failures.push(`${route}: ${own ? "does not preload" : "preloads"} ${importer}`);
    // Another page must not run the importer at once, or stopping there would hide what it loads.
    if (!own && reach([...roots, ...site], (s) => s.now, (file) => VIEWER_DOOR.test(file)).has(importer)) {
      failures.push(`${route}: loads ${importer}, the door of ${stage.route}, at once`);
    }
  }
}

const rows = [];
for (const [route, { page, roots, site, css }] of Object.entries(pages)) {
  const mine = STAGES.find((stage) => stage.route === route);
  // On its own page a stage is the end of the light part. On every other page its importer is.
  const stop = (file) =>
    VIEWER_DOOR.test(file) || STAGES.some((stage) => (stage === mine ? stage.file.test(file) : stage.importer !== undefined && file === stage.importer));
  const first = reach([...roots, ...site], (s) => s.now, stop);
  const all = reach(first, (s) => [...s.now, ...s.later], stop);

  const js = [...first].reduce((sum, file) => sum + gzip(file), 0);
  if (kb(js) > MAX_JS_KB) failures.push(`${route}: ${kb(js).toFixed(1)} KB of JavaScript, above ${MAX_JS_KB} KB`);
  for (const file of all) {
    if (parse(file).three || RESEARCH_STAGE_DOOR.test(file) || STAGES.some((stage) => stage.file.test(file))) {
      failures.push(`${route}: ${file} holds or belongs to the 3D viewer`);
    }
  }

  let total = js + gzip(page) + css.reduce((sum, file) => sum + gzip(file), 0);
  if (route === "/") {
    // Fonts and the sky photo do not compress, so their file size is their transfer size.
    const media = ["fonts/newsreader-latin-500-normal.woff2", "fonts/inter-latin-400-600-normal.woff2", "sky/golden-day.webp"];
    total += media.reduce((sum, file) => sum + fs.statSync(path.join(dist, file)).size, 0);
    if (kb(total) > MAX_HOME_KB) failures.push(`${route}: ${kb(total).toFixed(1)} KB in total, above ${MAX_HOME_KB} KB`);
  }
  // What the stage of this page adds when the visitor reaches it: its own chunks and the shared 3D code. A light chunk
  // that the stage also imports (the walk, say) is already counted with the page.
  let later = 0;
  if (mine?.importer) {
    const doors = parse(mine.importer).later.filter((file) => mine.file.test(file));
    const city = reach(doors, (s) => s.now, (file) => VIEWER_DOOR.test(file));
    if (![...city].some((file) => parse(file).three)) failures.push(`${route}: the stage holds no 3D code`);
    later = [...city].filter((file) => !all.has(file)).reduce((sum, file) => sum + gzip(file), 0);
  }
  rows.push({ route, "JS gzip KB": +kb(js).toFixed(1), scripts: first.size, "total KB": +kb(total).toFixed(1), "3D on demand KB": +kb(later).toFixed(1) });
}

console.table(rows);
if (failures.length) {
  console.error("SITE BUNDLE: FAIL\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log(
  `SITE BUNDLE: PASS (JS at most ${MAX_JS_KB} KB on each page, Home at most ${MAX_HOME_KB} KB, ` +
    "3D code only behind the stage of /, none on /guide, /bench, /research and /data)",
);
