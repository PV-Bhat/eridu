// Copy the live home metadata into the static head of `index.html`.
// Social and AI crawlers do not run JavaScript, so both must say the same thing.
//
//   node scripts/sync-static-head.mjs            report what differs (exit 1 if anything does)
//   node scripts/sync-static-head.mjs --write    update index.html
//   --file <path>                                work on another copy
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const viewerRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fileArg = process.argv.indexOf("--file");
const indexPath = fileArg > 0 ? path.resolve(process.argv[fileArg + 1]) : path.join(viewerRoot, "index.html");
const version = JSON.parse(fs.readFileSync(path.join(viewerRoot, "package.json"), "utf8")).version;

const server = await createServer({
  root: viewerRoot,
  configFile: false,
  define: { __APP_VERSION__: JSON.stringify(version) },
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, ws: false },
  logLevel: "error",
});
let home;
let seo;
try {
  seo = await server.ssrLoadModule("/src/prototype/platform-seo.ts");
  home = seo.resolvePlatformSeo({ screen: "home" });
} finally {
  await server.close();
}

const PLACEHOLDER = "%VITE_SITE_URL%";
const local = (text) => text.replaceAll(seo.DEFAULT_SITE_URL, PLACEHOLDER);
const attr = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

let html = fs.readFileSync(indexPath, "utf8");
const changed = [];
function swap(name, pattern, next) {
  const hit = pattern.exec(html);
  if (!hit) throw new Error(`index.html has no ${name}`);
  if (hit[0] === next) return;
  changed.push(name);
  html = html.slice(0, hit.index) + next + html.slice(hit.index + hit[0].length);
}

swap("title", /<title>[^<]*<\/title>/, `<title>${attr(home.title)}</title>`);
for (const { tag, attrs } of home.metaTags) {
  const key = attrs.name ? "name" : "property";
  // The page has its own theme color, robots line and canonical link.
  if (tag !== "meta" || ["theme-color", "robots"].includes(attrs[key])) continue;
  swap(attrs[key], new RegExp(`<meta ${key}="${attrs[key]}" content="[^"]*" ?/?>`),
    `<meta ${key}="${attrs[key]}" content="${attr(local(attrs.content))}" />`);
}
swap("JSON-LD", /<script id="eridu-jsonld" type="application\/ld\+json">[\s\S]*?<\/script>/,
  `<script id="eridu-jsonld" type="application/ld+json">\n${local(seo.serializeJsonLd(home.jsonLd))}\n</script>`);

if (!changed.length) {
  console.log("[static-head] index.html is up to date.");
} else if (process.argv.includes("--write")) {
  fs.writeFileSync(indexPath, html);
  console.log(`[static-head] Updated ${changed.join(", ")}.`);
} else {
  console.error(`[static-head] index.html is out of date: ${changed.join(", ")}. Run with --write.`);
  process.exit(1);
}
