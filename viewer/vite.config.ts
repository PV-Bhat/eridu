// The Eridu viewer's dev server. Run data is served under /data/ from the repository's runs/ and
// viewer/fixtures/ folders. Paths under a private/ folder are refused unless ERIDU_PRIVATE=1 is set: the
// opt-in that lets the Agent Inspector read prompts and replies (docs/viewer-design.md, section F).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const roots = [path.join(repo, "runs"), path.join(here, "fixtures")];

export default defineConfig({
  plugins: [
    preact(),
    {
      name: "eridu-data",
      configureServer(server) {
        server.middlewares.use("/data/", (req, res) => {
          const rel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
          const file = path.resolve(repo, rel);
          const allowed = roots.some((root) => file.startsWith(root + path.sep));
          const privatePath = file.split(path.sep).includes("private");
          if (!allowed || (privatePath && process.env.ERIDU_PRIVATE !== "1") || !fs.existsSync(file)
              || !fs.statSync(file).isFile()) {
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
  server: { port: 5173, strictPort: true },
});
