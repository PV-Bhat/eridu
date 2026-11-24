// The Eridu viewer's dev server. Run data is served under /data/ from the repository's runs/ and viewer/fixtures/
// folders, through data-guard.js: only files inside an observer/ folder, and inside a private/ folder only when
// ERIDU_PRIVATE=1 is set (the opt-in that lets the Agent Inspector read prompts and replies). Vite's own static
// serving is denied the fixtures, every private/ folder and every journal (docs/viewer-design.md, section F).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import preact from "@preact/preset-vite";
import { defineConfig } from "vite";
// @ts-expect-error: a plain ES module, tested by test/guard.test.js
import { allowedFile } from "./data-guard.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const roots = [path.join(repo, "runs"), path.join(here, "fixtures")];

// The runs the viewer can open, newest first, for the run picker and ?run=latest: each run folder's final export,
// or its live export while the run plays. Only names and manifest counts leave the server.
function listRuns() {
  const dir = path.join(repo, "runs");
  const out: { base: string; name: string; live: boolean; status: string; committed_days: number; days: number;
               mtime: number }[] = [];
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const name of names) {
    for (const kind of ["export", "live"]) {
      const man = path.join(dir, name, kind, "observer", "run_manifest.json");
      let m: { status?: string; committed_days?: number; days?: number };
      try { m = JSON.parse(fs.readFileSync(man, "utf8")); } catch { continue; }
      const entry = { base: `runs/${name}/${kind}`, name, live: kind === "live", status: m.status ?? "complete",
                      committed_days: m.committed_days ?? 0, days: m.days ?? 0, mtime: fs.statSync(man).mtimeMs };
      const twin = out.find((r) => r.name === name);
      if (!twin) out.push(entry);
      else if (twin.live && !entry.live) Object.assign(twin, entry);   // a finished run: its final export wins
      break;                                                             // export exists: skip the live copy
    }
  }
  const playing = (r: { status: string }) => (r.status === "in progress" ? 1 : 0);
  return out.sort((a, b) => playing(b) - playing(a) || b.mtime - a.mtime);
}

export default defineConfig({
  plugins: [
    preact(),
    {
      name: "eridu-data",
      configureServer(server) {
        server.middlewares.use("/runs.json", (_req, res) => {
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(listRuns()));
        });
        server.middlewares.use("/data/", (req, res) => {
          const rel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
          const file = allowedFile(roots, path.resolve(repo, rel), process.env.ERIDU_PRIVATE === "1");
          if (!file) {
            res.statusCode = 404;
            res.end();
            return;
          }
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Type", file.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8");
          fs.createReadStream(file).pipe(res);
        });
      },
    },
  ],
  server: {
    port: 5173,
    strictPort: true,
    fs: { deny: [".env", ".env.*", "**/fixtures/**", "**/private/**", "**/*.sqlite*", "**/runs/**"] },
  },
});
