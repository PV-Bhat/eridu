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

export default defineConfig({
  plugins: [
    preact(),
    {
      name: "eridu-data",
      configureServer(server) {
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
