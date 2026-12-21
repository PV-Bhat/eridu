import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerDir = path.resolve(here, "..");

const env = {
  ...process.env,
  VITE_BASE_PATH: "/",
  VITE_SITE_URL: "https://openeridu.com",
};

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const build = spawnSync(npmCmd, ["run", "build"], { cwd: viewerDir, env, stdio: "inherit", shell: true });
if (build.status !== 0) process.exit(build.status ?? 1);

const stage = spawnSync(process.execPath, [path.join(here, "stage-deploy-packs.mjs")], {
  cwd: viewerDir,
  env,
  stdio: "inherit",
});
process.exit(stage.status ?? 0);
