/** A single HTML file that can be copied to a classroom machine and opened via file://. */
import fs from "node:fs";
import path from "node:path";
import { build } from "vite";
import preact from "@preact/preset-vite";
import { packObserver } from "./river.mjs";

const source = process.argv[2] ?? "public/cities/openeridu-ziggurat-metro-01/cache/export/observer";
const lab = source === "--lab";
const target = process.argv[3] ?? (lab ? "output/Benchmark lab.html" : "output/Eridu.html");
if (!target.endsWith(".html")) throw Error("Choose a new .html file");
// Only the checked-in public release may seed the offline comparison archive.
const data = lab ? JSON.parse(fs.readFileSync("../docs/eridu-v11-corpus.json", "utf8")) : packObserver(source);
const entry = lab ? "src/river/standalone-lab.tsx" : "src/river/classroom.tsx";
const title = lab ? "Offline benchmark lab" : "Offline River Atlas";
const [bundle] = await build({
  configFile: false, publicDir: false, plugins: [preact()],
  build: {
    write: false,
    lib: { entry, formats: ["iife"], name: "Eridu" },
  },
});
const script = bundle.output.find(o => o.type === "chunk");
const style = bundle.output.find(o => o.fileName.endsWith(".css"));
if (bundle.output.length !== 2 || !script || !style) throw Error("Unexpected external assets in offline build");
const credits = ["../LICENSE","node_modules/preact/LICENSE"].map(f=>fs.readFileSync(f,"utf8")).join("\n");
// Keep file contents in a non-executable JSON element. No user-controlled text in HTML or code.
const observations = JSON.stringify(data).replaceAll("<", "\\u003c");
const html = [
  "<!doctype html><html lang=en><head><meta charset=utf-8>",
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'">',
  "<title>ERiDU · "+title+"</title>",
  "<!--\n"+credits+"\n-->",
  "<style>"+style.source+"</style></head><body>",
  '<div id="app"></div><noscript>Enable JavaScript to explore the replay.</noscript>',
  '<script id="observations" type="application/json">'+observations+"</script>",
  "<script>"+script.code.replace(/<\/script/gi,"<\\/script")+"</script></body></html>",
].join("\n");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, html, { flag: "wx" });
console.log(target, lab ? data.runs.length+" runs," : data.days.length+" days,", Buffer.byteLength(html), "bytes");
