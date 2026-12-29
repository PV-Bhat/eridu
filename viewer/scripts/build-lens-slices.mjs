// Build the per-seat slices behind the light Research viewer, from the packed replays.
//
//   node scripts/build-lens-slices.mjs                build what is missing or older than its pack
//   node scripts/build-lens-slices.mjs --force        rebuild all
//   node scripts/build-lens-slices.mjs <id> [<id>]    rebuild some runs
//
// Reads the packs in the registry and writes public/corpus/lens/detail/<id>.json. The reader and the shape are in
// src/site/research/slice.ts. `npm run bench:add` writes the smaller city totals in public/corpus/lens/<id>.json.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { createServer } from "vite";

const self = fileURLToPath(import.meta.url);
const viewer = path.resolve(path.dirname(self), "..");
const publicDir = path.join(viewer, "public");
const outDir = path.join(publicDir, "corpus", "lens", "detail");
const frozenRoot = path.resolve(process.env.ERIDU_PACKS_SOURCE || path.join(viewer, "..", "..", "pvb-astro", "public", "openeridu"));

const QUOTE_LENGTH = 180;
const HOMES = ["house", "great house"];
const FIELDS = ["farm", "flax field", "clay pit", "woodlot"];
const WORKSHOPS = ["bakery", "weavery", "kiln", "joinery", "winery", "guild hall"];

/** Nothing private may enter a public slice. The same checks guard the packs in `bench-add.mjs`. */
const PRIVATE = [
  /[A-Za-z]:\\\\?(?:Users|home)\\\\?/i,
  /\/(?:Users|home)\/[a-z]/i,
  /\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,})/,
  /[A-Za-z0-9._%+-]+@(?:gmail|yahoo|hotmail|outlook|icloud|protonmail)\.com/i,
];

const clip = (text, n) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n).replace(/\s+\S*$/, "")}...`;
};

/** Sums rows of `[from, to, tag, amount]` by from, to and tag, then flattens them for one day. */
function merge(rows) {
  const sums = new Map();
  for (const [from, to, tag, amount] of rows) {
    const key = `${from},${to},${tag}`;
    sums.set(key, (sums.get(key) ?? 0) + amount);
  }
  return [...sums].flatMap(([key, amount]) => [...key.split(",").map(Number), Math.round(amount)]);
}

function detail(id, bundle, hardcodedLastDay) {
  const { frames, messages } = bundle;
  const last = frames.at(-1);
  const seats = last.agents.map((a) => a.seat);
  const index = new Map(seats.map((seat, i) => [seat, i]));
  index.set("castle", seats.length).set("harbor", seats.length + 1);
  const bySeat = (pick) => seats.map((seat) => frames.map((f) => pick(f.agents.find((a) => a.seat === seat))));
  const count = (roles) => (a) => (a ? roles.reduce((n, role) => n + (a.roles[role]?.count ?? 0), 0) : 0);

  // Tag 1 marks a load that a policy sent. Coin is a payment, not a load.
  const trade = frames.map((f) => merge(f.carts.flatMap((c) => {
    const from = index.get(c.fromSeat);
    const to = index.get(c.toSeat);
    if (from === undefined || to === undefined || from === to || c.good.toLowerCase() === "coin") return [];
    return [[from, to, c.by === "policy" ? 1 : 0, c.qty]];
  })));

  // Tag 1 marks a link whose source no longer resolves. Harbor listings are not links between agents.
  const links = frames.map((f) => merge(f.signalEdges.flatMap((e) => {
    const from = index.get(e.fromSeat);
    const to = index.get(e.toSeat);
    if (from === undefined || to === undefined || from === to || from >= seats.length || to >= seats.length) return [];
    return [[from, to, e.broken ? 1 : 0, 1]];
  })));

  const direct = frames.map(() => []);
  const broadcast = frames.map(() => []);
  const quotes = frames.map(() => null);
  const dayIndex = new Map(frames.map((f, i) => [f.day, i]));
  // Messages are stored newest first. Each day quotes its first direct message, or else its first broadcast.
  for (const m of [...messages].reverse()) {
    const d = dayIndex.get(m.day);
    const from = index.get(m.from);
    if (d === undefined || from === undefined || m.byPolicy) continue;
    const to = m.broadcast ? [] : m.to.map((seat) => index.get(seat)).filter((i) => i !== undefined && i !== from);
    if (m.broadcast) broadcast[d].push(from);
    for (const i of to) direct[d].push([from, i, 0, 1]);
    const target = to[0] ?? -1;
    if (!quotes[d] || (quotes[d][1] === -1 && target !== -1)) quotes[d] = [from, target, clip(m.text, QUOTE_LENGTH)];
  }

  // Rules with a literal day bound: seat, name, last day it can fire, first and last day installed.
  const flags = new Map();
  const usage = seats.map(() => new Map());
  for (const f of frames) {
    for (const a of f.agents) {
      const seat = index.get(a.seat);
      for (const rule of a.policies) {
        if (rule.firedToday > 0) usage[seat].set(rule.name, (usage[seat].get(rule.name) ?? 0) + 1);
        const until = hardcodedLastDay(rule);
        if (until === null) continue;
        const key = `${seat}|${rule.id}|${until}`;
        const seen = flags.get(key);
        if (seen) seen[4] = f.day;
        else flags.set(key, [seat, rule.name, until, f.day, f.day]);
      }
    }
  }

  const civic = new Map();
  for (const f of frames) for (const name of f.castle.monumentsBuilt) if (!civic.has(name)) civic.set(name, f.day);

  return {
    v: 1,
    id,
    seats,
    craft: last.agents.map((a) => a.specialization ?? ""),
    days: frames.map((f) => f.day),
    score: frames.map((f) => Math.round(f.score)),
    wealth: bySeat((a) => Math.round(a?.wealth ?? 0)),
    homes: bySeat(count(HOMES)),
    fields: bySeat(count(FIELDS)),
    workshops: bySeat(count(WORKSHOPS)),
    awake: bySeat((a) => (a?.awake ? 1 : 0)).map((row) => row.join("")),
    rules: bySeat((a) => a?.policyCount ?? 0),
    fired: bySeat((a) => a?.firingsToday ?? 0),
    refused: bySeat((a) => a?.refusalsToday ?? 0),
    trade,
    links,
    direct: direct.map(merge),
    broadcast,
    quotes,
    flags: [...flags.values()],
    topRule: usage.map((m) => [...m].sort((a, b) => b[1] - a[1])[0] ?? null),
    civic: [...civic],
  };
}

const packPath = (run) => (run.frozen ? path.join(frozenRoot, run.packPath) : path.join(publicDir, run.packPath));

const argv = process.argv.slice(2);
const force = argv.includes("--force");
const worker = argv.indexOf("--worker");
const only = argv.filter((a, i) => !a.startsWith("--") && (worker < 0 || i !== worker + 1));
const { runs } = JSON.parse(fs.readFileSync(path.join(publicDir, "corpus", "bench-registry.json"), "utf8"));
const unknown = only.filter((id) => !runs.some((r) => r.id === id));
if (unknown.length) throw new Error(`Not in the registry: ${unknown.join(", ")}`);

if (worker < 0) {
  const jobs = only.length ? 1 : 4;
  await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [self, ...argv, "--worker", `${i}/${jobs}`], { cwd: viewer, stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`worker ${i} stopped with exit code ${code}`))));
  })));
  const files = fs.readdirSync(outDir);
  const sizes = files.map((f) => fs.statSync(path.join(outDir, f)).size).sort((a, b) => a - b);
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  console.log(
    `[lens-slices] ${files.length} of ${runs.length} runs, median ${kb(sizes[sizes.length >> 1])}, ` +
      `largest ${kb(sizes.at(-1))}, total ${kb(sizes.reduce((a, b) => a + b, 0))}`,
  );
  if (!only.length && files.length !== runs.length) throw new Error("The slices do not match the registry.");
} else {
  const [index, total] = argv[worker + 1].split("/").map(Number);
  const server = await createServer({
    root: viewer,
    configFile: false,
    define: { __APP_VERSION__: '""' },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, ws: false },
    logLevel: "error",
  });
  try {
    const { hardcodedLastDay } = await server.ssrLoadModule("/src/prototype/observability/lens-diagnostics.ts");
    fs.mkdirSync(outDir, { recursive: true });
    const mine = (only.length ? runs.filter((r) => only.includes(r.id)) : runs).filter((_, i) => i % total === index);
    for (const run of mine) {
      const pack = packPath(run);
      const out = path.join(outDir, `${run.id}.json`);
      if (!fs.existsSync(pack)) throw new Error(`${run.id}: no pack at ${pack}`);
      if (!force && !only.length && fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(pack).mtimeMs) continue;
      const bundle = JSON.parse(zlib.gunzipSync(fs.readFileSync(pack)).toString("utf8"));
      const text = JSON.stringify(detail(run.id, bundle, hardcodedLastDay));
      const leak = PRIVATE.find((pattern) => pattern.test(text));
      if (leak) throw new Error(`${run.id}: the slice matches ${leak}`);
      fs.writeFileSync(out, text);
    }
  } finally {
    await server.close();
  }
}
