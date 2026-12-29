#!/usr/bin/env node
// Bakes the one day that each finding slide of the home page shows, so the walk downloads a day and not a whole run.
//
//   node scripts/bake-home-snapshots.mjs [--base http://127.0.0.1:4173] [--packs <dir>]
//
// Each shot reads its pack from `public/<packPath>`, from `--packs <dir>/<file>`, or from `--base` (a running
// `vite preview` or `vite`, which serves the packs that arrive at deploy time). It writes
// `public/home/snapshots/<runId>-d<day>.json`: the frame of that day exactly as the pack holds it, with the messages that
// the stage reads. Comms shows every message up to the day, so its shot keeps them all. The other lenses draw none, so
// their shots keep the messages of the day only.
//
// SHOTS mirrors `snapshotPath` in `src/site/home/home-shots.ts`, and `home-shots.test.ts` fails when they differ. The
// stage falls back to the pack for any shot whose file is missing, so a partial bake never breaks the walk.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

export const SHOTS = [
  { runId: "sol-castle-n20-01", day: 100, packPath: "/packs/sol-castle-n20-01.epack", lens: "score" },
  { runId: "opus56-castle-n20-01", day: 100, packPath: "/runs/packs/opus56-castle-n20-01.epack", lens: "agents" },
  { runId: "astra-castle-n20-01", day: 7, packPath: "/packs/astra-castle-n20-01.epack", lens: "comms" },
  { runId: "gov-opus56-c2-s1", day: 40, packPath: "/runs/packs/gov-opus56-c2-s1.epack", lens: "agents" },
  { runId: "gov-sonnet56-c3-s1", day: 15, packPath: "/runs/packs/gov-sonnet56-c3-s1.epack", lens: "trade" },
  { runId: "astra-castle-n20-02", day: 100, packPath: "/packs/astra-castle-n20-02.epack", lens: "city" },
];

const viewer = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const base = arg("--base");
const packsDir = arg("--packs");
const outDir = path.join(viewer, "public", "home", "snapshots");

async function readPack(packPath) {
  const local = [path.join(viewer, "public", packPath), packsDir && path.join(packsDir, path.basename(packPath))].filter(Boolean);
  for (const file of local) if (fs.existsSync(file)) return fs.readFileSync(file);
  if (!base) throw new Error(`${packPath} is not in public/ and no --base or --packs was given`);
  const res = await fetch(new URL(packPath, base));
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${packPath}`);
  return Buffer.from(await res.arrayBuffer());
}

function decode(bytes) {
  const text = bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
  return JSON.parse(text);
}

const registry = JSON.parse(fs.readFileSync(path.join(viewer, "public", "corpus", "bench-registry.json"), "utf8"));
fs.mkdirSync(outDir, { recursive: true });
let failed = 0;
for (const shot of SHOTS) {
  try {
    const pack = decode(await readPack(shot.packPath));
    const frame = (pack.frames ?? []).find((f) => f.day === shot.day);
    if (!frame) throw new Error(`no Day ${shot.day} in ${shot.packPath}`);
    // The order of the page: a stable sort by day, as `run-adapter.ts` sorts them.
    const messages = (Array.isArray(pack.messages) ? pack.messages.slice() : []).sort((a, b) => a.day - b.day);
    const kept = messages.filter((m) => (shot.lens === "comms" ? m.day <= shot.day : m.day === shot.day));
    // Strip unused inspector-only policy AST/circuit/action payloads (~85% of raw bytes) while keeping counts & firing status.
    const slimAgents = Array.isArray(frame.agents)
      ? frame.agents.map(({ recentActions: _ra, policies, ...rest }) => ({
          ...rest,
          policies: Array.isArray(policies)
            ? policies.map((pol) => ({
                id: pol.id,
                firedToday: pol.firedToday ?? 0,
                ...(pol.outcomeToday ? { outcomeToday: pol.outcomeToday } : {}),
              }))
            : [],
        }))
      : frame.agents;
    const { boardPosts: _bp, ...slimFrame } = frame;
    const out = { v: 1, runId: shot.runId, day: shot.day, source: shot.packPath, frame: { ...slimFrame, agents: slimAgents, messages: kept } };
    const json = JSON.stringify(out);
    const file = path.join(outDir, `${shot.runId}-d${shot.day}.json`);
    fs.writeFileSync(file, json);
    const run = (registry.runs ?? []).find((r) => r.id === shot.runId);
    const expected = shot.day === 100 ? run?.d100Score : undefined;
    const check = expected === undefined ? "" : frame.score === expected ? " · score matches registry" : ` · SCORE ${frame.score} != registry ${expected}`;
    if (expected !== undefined && frame.score !== expected) failed++;
    const gz = zlib.gzipSync(json, { level: 9 }).length;
    console.log(
      `${path.relative(viewer, file)}: ${(json.length / 1024).toFixed(0)} KB, ${(gz / 1024).toFixed(0)} KB gzip · ` +
        `${frame.agents?.length ?? 0} agents · score ${frame.score} · ${kept.length} messages${check}`,
    );
  } catch (error) {
    failed++;
    console.error(`${shot.runId} Day ${shot.day}: ${error instanceof Error ? error.message : error}`);
  }
}
if (failed) {
  console.error(`HOME SNAPSHOTS: ${failed} of ${SHOTS.length} failed. The walk reads their packs instead.`);
  process.exit(1);
}
console.log(`HOME SNAPSHOTS: ${SHOTS.length} days baked into ${path.relative(viewer, outDir)}`);
