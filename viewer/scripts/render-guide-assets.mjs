import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import preact from "@preact/preset-vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "eridu-guide-assets-"));
const outBundle = path.join(tmpBase, "dist");
const rawPngDir = path.join(tmpBase, "png");
const finalDir = path.join(root, "public", "guide", "models");
fs.mkdirSync(rawPngDir, { recursive: true });
fs.mkdirSync(finalDir, { recursive: true });

const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;

await build({
  root,
  configFile: false,
  publicDir: false,
  cacheDir: path.join(tmpBase, "vite-cache"),
  logLevel: "error",
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [preact()],
  build: {
    outDir: outBundle,
    emptyOutDir: true,
    minify: false,
    reportCompressedSize: false,
    copyPublicDir: false,
    rollupOptions: {
      input: path.join(here, "render-guide-assets.entry.js"),
      output: { entryFileNames: "main.js" },
    },
  },
  resolve: {
    alias: { "@viewer": path.join(root, "src") },
    dedupe: ["three"],
  },
});

const doc = `<!doctype html><html><body style="margin:0"><script>
window.onerror = (m, s, l, c, e) => fetch("/log", { method: "POST", body: "ERR: " + m + " " + (e && e.stack || "") });
window.onunhandledrejection = (e) => fetch("/log", { method: "POST", body: "REJ: " + (e.reason && e.reason.stack || e.reason) });
</script><script type="module" src="/main.js"></script></body></html>`;

let proc;
let done = false;
const profile = path.join(tmpBase, "edge-prof");
fs.mkdirSync(profile, { recursive: true });

function killEdge() {
  if (proc && proc.pid) {
    spawnSync("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" });
  }
}

const server = createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  if (urlPath === "/") {
    res.writeHead(200, { "Content-Type": "text/html" }).end(doc);
    return;
  }
  if (req.method === "POST") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const data = Buffer.concat(chunks);
    if (urlPath === "/log") {
      console.log(data.toString("utf8"));
    } else if (/^\/[a-zA-Z0-9_-]+\.png$/.test(urlPath)) {
      fs.writeFileSync(path.join(rawPngDir, urlPath.slice(1)), data);
    } else if (urlPath === "/end") {
      res.end("ok");
      done = true;
      server.close();
      killEdge();
      // Convert trimmed PNGs to crisp WebPs via Python Pillow
      const py = spawnSync(
        "py",
        [
          "-3.12",
          "-c",
          `
import os
from pathlib import Path
from PIL import Image
src = Path(${JSON.stringify(rawPngDir)})
dst = Path(${JSON.stringify(finalDir)})
dst.mkdir(parents=True, exist_ok=True)
total = 0
for p in sorted(src.glob("*.png")):
    im = Image.open(p).convert("RGBA")
    bbox = im.getbbox()
    if bbox:
        pad = 6
        x0 = max(0, bbox[0] - pad)
        y0 = max(0, bbox[1] - pad)
        x1 = min(im.width, bbox[2] + pad)
        y1 = min(im.height, bbox[3] + pad)
        im = im.crop((x0, y0, x1, y1))
    out = dst / (p.stem + ".webp")
    im.save(out, "WEBP", quality=90, method=5)
    total += out.stat().st_size
    print(f"  {out.name:24s} {im.width}x{im.height}  {out.stat().st_size:>7,} B")
print(f"TOTAL: {len(list(dst.glob('*.webp')))} WebPs, {total/1024:.1f} KB")
`,
        ],
        { stdio: "inherit" },
      );
      try {
        fs.rmSync(tmpBase, { recursive: true, force: true });
      } catch {
        // ignore temp cleanup errors
      }
      process.exit(py.status || 0);
      return;
    }
    res.end("ok");
    return;
  }
  const f = path.join(outBundle, urlPath.slice(1));
  if (fs.existsSync(f) && fs.statSync(f).isFile()) {
    res.writeHead(200, { "Content-Type": "text/javascript" });
    fs.createReadStream(f).pipe(res);
    return;
  }
  res.writeHead(404).end();
});

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  proc = spawn(
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--mute-audio",
      "--user-data-dir=" + profile,
      "--window-size=640,640",
      "--enable-unsafe-swiftshader",
      `http://127.0.0.1:${port}/`,
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );
  proc.stderr.on("data", (buf) => {
    const s = buf.toString();
    if (/FATAL|ERROR/i.test(s)) console.error(s.slice(0, 300));
  });
});

setTimeout(() => {
  if (!done) {
    console.error("Timed out rendering guide assets");
    killEdge();
    process.exit(1);
  }
}, 180000);
