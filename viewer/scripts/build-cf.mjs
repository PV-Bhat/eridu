import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerDir = path.resolve(here, "..");

const env = {
  ...process.env,
  VITE_BASE_PATH: process.env.VITE_BASE_PATH || "/",
  VITE_SITE_URL: process.env.VITE_SITE_URL || "https://openeridu.com",
};

function runStep(label, cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { cwd: viewerDir, env, stdio: "inherit", ...opts });
  if (res.error) {
    console.error(`[build:cf] ${label} failed to spawn: ${res.error.message}`);
    process.exit(1);
  }
  if (res.signal) {
    console.error(`[build:cf] ${label} terminated by signal ${res.signal}`);
    process.exit(1);
  }
  if (res.status !== 0) {
    console.error(`[build:cf] ${label} exited with status ${String(res.status)}`);
    process.exit(typeof res.status === "number" && res.status > 0 ? res.status : 1);
  }
}

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
runStep("generate-afterlife", process.execPath, [path.join(here, "generate-afterlife.mjs")]);
runStep("bake-opening-packets", process.execPath, [path.join(here, "bake-opening-packets.mjs")]);
runStep("build", npmCmd, ["run", "build"], { shell: process.platform === "win32" });
runStep("stage-deploy-packs", process.execPath, [path.join(here, "stage-deploy-packs.mjs")]);
runStep("validate-public-release", process.execPath, [path.join(here, "validate-public-release.mjs"), "--strict"]);
console.log("[build:cf] Complete verified release artifact ready.");
