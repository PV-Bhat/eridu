#!/usr/bin/env node
/**
 * Eridu Story Extractor CLI (Pure Node 24, zero external dependencies)
 *
 * Inspects real Project ERiDU runs (`runs/<name>/export/observer/...`) or
 * bundled public cities (`viewer/public/cities/<slug>/...`), extracts key
 * narrative moments (founding, castle level-ups, wealth crossings, trade
 * surges, policy surges, Day-100 shutoff, Act II machine continuation), and
 * optionally emits a valid Storyboard JSON v1 file.
 *
 * Usage:
 *   node skills/eridu-video-director/scripts/extract-story.mjs --list
 *   node skills/eridu-video-director/scripts/extract-story.mjs --run <name-or-path> [--json] [--emit-storyboard <out.json>]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(SKILL_ROOT, "..", "..");
const RUNS_DIR = path.join(REPO_ROOT, "runs");
const CITIES_DIR = path.join(REPO_ROOT, "viewer", "public", "cities");

const WEALTH_MILESTONES = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];

function parseArgs(argv) {
  const opts = {
    list: false,
    run: null,
    json: false,
    emitStoryboard: null,
    preset: "4k",
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list" || arg === "-l") opts.list = true;
    else if ((arg === "--run" || arg === "-r") && argv[i + 1]) opts.run = argv[++i];
    else if (arg === "--json") opts.json = true;
    else if ((arg === "--emit-storyboard" || arg === "--out") && argv[i + 1]) {
      opts.emitStoryboard = argv[++i];
    } else if (arg === "--preset" && argv[i + 1]) opts.preset = argv[++i];
    else if (arg === "--help" || arg === "-h") opts.help = true;
  }
  return opts;
}

function printHelp() {
  console.log(`Eridu Story Extractor (zero-dep Node 24)

Usage:
  node skills/eridu-video-director/scripts/extract-story.mjs --list
  node skills/eridu-video-director/scripts/extract-story.mjs --run <name-or-path> [options]

Options:
  --list, -l                    List available runs under runs/ and viewer/public/cities/
  --run, -r <name-or-path>      Run ID, public city slug, or absolute/relative path to run dir
  --json                        Output structured JSON instead of readable summary
  --emit-storyboard <out.json>  Write a customized Storyboard JSON v1 file to <out.json>
  --preset <preview|720p|1080p|4k>  Default render preset embedded in emitted storyboard (default: 4k)
  --help, -h                    Show this help message
`);
}

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readJsonIfExists(p) {
  try {
    const raw = await fs.readFile(p, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function listAvailableRuns() {
  const results = [];

  if (await pathExists(RUNS_DIR)) {
    const entries = await fs.readdir(RUNS_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const runDir = path.join(RUNS_DIR, entry.name);
      const manifestPath = path.join(runDir, "export", "observer", "run_manifest.json");
      const dailyPath = path.join(runDir, "export", "observer", "aggregates", "daily_summary.json");
      if (await pathExists(manifestPath)) {
        const manifest = await readJsonIfExists(manifestPath);
        results.push({
          id: entry.name,
          source: "runs",
          path: runDir,
          days: manifest?.committed_days ?? manifest?.days ?? null,
          agents: manifest?.n ?? (manifest?.models ? Object.keys(manifest.models).length : null),
          hasDailySummary: await pathExists(dailyPath),
          hasMachineOnly: await pathExists(path.join(runDir, "export", "machine_only.json")),
        });
      }
    }
  }

  const registryPath = path.join(CITIES_DIR, "registry.json");
  if (await pathExists(registryPath)) {
    const reg = await readJsonIfExists(registryPath);
    if (Array.isArray(reg?.cities)) {
      for (const city of reg.cities) {
        const cityDir = path.join(CITIES_DIR, city.slug);
        results.push({
          id: city.slug,
          source: "public-city",
          path: cityDir,
          title: city.title,
          days: city.days ?? null,
          agents: city.agents ?? null,
          score: city.score ?? null,
          afterlifeLastDay: city.afterlifeLastDay ?? null,
          afterlifeRegime: city.afterlifeRegime ?? null,
          hasDailySummary: await pathExists(path.join(cityDir, "cache", "export", "summary.json")),
          hasMachineOnly: await pathExists(path.join(cityDir, "cache", "machine_only.json")),
        });
      }
    }
  }

  return results;
}

async function resolveRunDirectory(runRef) {
  const candidates = [
    path.resolve(process.cwd(), runRef),
    path.join(RUNS_DIR, runRef),
    path.join(CITIES_DIR, runRef),
  ];
  for (const c of candidates) {
    if (await pathExists(c)) return c;
  }
  throw new Error(
    `Could not locate run "${runRef}". Checked:\n  - ${candidates.join("\n  - ")}\nUse --list to see available runs.`
  );
}

function normalizeDaysArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.days)) return raw.days;
  return [];
}

function extractSeats(manifest, days) {
  const seats = new Set();
  if (manifest?.models && typeof manifest.models === "object") {
    for (const k of Object.keys(manifest.models)) seats.add(k);
  }
  for (const d of days) {
    if (d?.ledger_checksum && typeof d.ledger_checksum === "object") {
      for (const k of Object.keys(d.ledger_checksum)) seats.add(k);
    }
  }
  return Array.from(seats);
}

function computeTopSeat(days, seats) {
  const last = days[days.length - 1];
  if (!last?.ledger_checksum || seats.length === 0) return seats[0] || "Agent-1";
  let best = seats[0];
  let bestVal = -Infinity;
  for (const seat of seats) {
    const c = last.ledger_checksum[seat];
    if (!c) continue;
    const total = (c.buildings || 0) + (c.coin || 0) + (c.stock || 0) + (c.escrow || 0) - (c.debt || 0);
    if (total > bestVal) {
      bestVal = total;
      best = seat;
    }
  }
  return best;
}

function computeMaxHouseLevel(dayObj) {
  const h = dayObj?.houses_by_active_level;
  if (!h || typeof h !== "object") return 0;
  let maxLvl = 0;
  for (const [k, v] of Object.entries(h)) {
    const lvl = Number(k);
    if (Number.isFinite(lvl) && Number(v) > 0 && lvl > maxLvl) {
      maxLvl = lvl;
    }
  }
  return maxLvl;
}

async function scanObserverEventsTelemetry(runDir, isCity, totalAct1Days) {
  const evDir = isCity
    ? path.join(runDir, "cache", "export", "observer", "events")
    : path.join(runDir, "export", "observer", "events");
  const channels = { direct: 0, market: 0, order: 0, trader: 0, self: 0, crossAgentTotal: 0, peakDay: null };
  const earlyEnd = Math.max(1, Math.round(totalAct1Days * 0.33));
  const midEnd = Math.max(earlyEnd + 1, Math.round(totalAct1Days * 0.67));
  const tradeByRange = [
    { range: `D1-D${earlyEnd}`, fromDay: 1, toDay: earlyEnd, carts: 0 },
    { range: `D${earlyEnd + 1}-D${midEnd}`, fromDay: earlyEnd + 1, toDay: midEnd, carts: 0 },
    { range: `D${midEnd + 1}-D${Math.max(midEnd + 1, totalAct1Days)}`, fromDay: midEnd + 1, toDay: Math.max(midEnd + 1, totalAct1Days), carts: 0 },
  ];
  if (!(await pathExists(evDir))) {
    return { signalChannels: channels, tradeByRange };
  }
  const files = (await fs.readdir(evDir)).filter((f) => f.endsWith(".jsonl")).sort();
  let peakDayScore = 0;
  for (const f of files) {
    const m = /day-(\d+)/i.exec(f);
    const dayNum = m ? Number(m[1]) : 0;
    const raw = await fs.readFile(path.join(evDir, f), "utf8").catch(() => "");
    let dayCross = 0;
    let dayCarts = 0;
    for (const line of raw.split("\n")) {
      if (line.length < 10) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      const t = String(ev?.type || "");
      const cause = String(ev?.cause || ev?.data?.cause || "");
      if (t === "message_sent" || t === "message_queued") {
        channels.direct++;
        dayCross++;
      } else if (t === "listing_changed" || t === "market_cleared" || t === "post_published") {
        channels.market++;
        dayCross++;
      } else if (t === "commission_opened" || t === "commission_progressed" || t === "commission_closed" || t === "order_posted") {
        channels.order++;
        dayCross++;
      } else if (t === "trader_arrived" || t === "trader_closed" || t === "harbor_trade") {
        channels.trader++;
        dayCross++;
      } else if (t === "signal_evaluated" || t === "policy_fired" || t === "wake_gate") {
        const sigKind = String(ev?.channel || ev?.signal || ev?.data?.signal || "").toLowerCase();
        if (sigKind.includes("market") || sigKind.includes("price")) { channels.market++; dayCross++; }
        else if (sigKind.includes("order") || sigKind.includes("castle")) { channels.order++; dayCross++; }
        else if (sigKind.includes("trader") || sigKind.includes("harbor")) { channels.trader++; dayCross++; }
        else if (sigKind.includes("msg") || sigKind.includes("direct") || sigKind.includes("import")) { channels.direct++; dayCross++; }
        else { channels.self++; }
      } else if (t === "resource_flow" && /give|take|trade|transfer|order|trader/i.test(cause)) {
        dayCarts++;
      }
    }
    if (dayCross > peakDayScore && dayNum > 0) {
      peakDayScore = dayCross;
      channels.peakDay = dayNum;
    }
    const bucket = dayNum <= earlyEnd ? tradeByRange[0] : dayNum <= midEnd ? tradeByRange[1] : tradeByRange[2];
    if (bucket) bucket.carts += dayCarts;
  }
  channels.crossAgentTotal = channels.direct + channels.market + channels.order + channels.trader;
  return { signalChannels: channels, tradeByRange };
}

function extractStoryData({ runId, sourceKind, runDir, manifest, cityMeta, dailyRaw, machineRaw, eventTelemetry }) {
  const days = normalizeDaysArray(dailyRaw);
  const seats = extractSeats(manifest, days);
  const topSeat = computeTopSeat(days, seats);
  const totalAct1Days = days.length > 0
    ? Number(days[days.length - 1].day ?? days.length)
    : Number(manifest?.committed_days ?? manifest?.days ?? cityMeta?.days ?? 1);

  const beats = [];
  if (days.length > 0) {
    const first = days[0];
    beats.push({
      id: "founding",
      kind: "founding",
      day: Number(first.day ?? 1),
      title: "Founding Dawn",
      detail: `${seats.length || cityMeta?.agents || "?"} agents establish the river valley settlement (wealth ${first.wealth ?? 0}, score ${first.score ?? 0}).`,
      metric: first.score ?? first.wealth ?? 0,
    });
  }

  let highestLevelSeen = 0;
  let crossedWealth = new Set();
  let peakTrade = { day: 1, volume: -1 };
  let peakPolicy = { day: 1, count: -1 };
  let prevPolicies = 0;
  let firstAutoDay = null;

  for (const d of days) {
    const dayNum = Number(d.day ?? 0);
    const maxLvl = computeMaxHouseLevel(d);
    if (maxLvl > highestLevelSeen && dayNum > 1) {
      highestLevelSeen = maxLvl;
      beats.push({
        id: `house-level-${maxLvl}`,
        kind: "castle_level_up",
        day: dayNum,
        title: `District Tier ${maxLvl} Unlocked`,
        detail: `Active housing reaches Level ${maxLvl} on Day ${dayNum}.`,
        metric: maxLvl,
      });
    }

    const wealth = Number(d.wealth ?? d.score ?? 0);
    for (const ms of WEALTH_MILESTONES) {
      if (wealth >= ms && !crossedWealth.has(ms)) {
        crossedWealth.add(ms);
        beats.push({
          id: `wealth-${ms}`,
          kind: "wealth_crossing",
          day: dayNum,
          title: `Wealth Crosses ${ms.toLocaleString("en-US")}`,
          detail: `Aggregate civilization wealth hits ${Math.round(wealth).toLocaleString("en-US")} on Day ${dayNum}.`,
          metric: wealth,
        });
      }
    }

    const tradeVol = Number(d.gives ?? 0) + Number(d.takes ?? 0) + Number(d.orders_settled ?? 0);
    if (tradeVol > peakTrade.volume) {
      peakTrade = { day: dayNum, volume: tradeVol };
    }

    const policies = Number(d.automation?.policies ?? 0);
    if (firstAutoDay === null && policies > 0) {
      firstAutoDay = dayNum;
      beats.push({
        id: "first-automation",
        kind: "policy_surge",
        day: dayNum,
        title: "First Automation Compiled",
        detail: `Day ${dayNum} activates ${policies} standing trade policies across ${d.automation?.seats ?? 0} seats.`,
        metric: policies,
      });
    }
    const deltaPol = policies - prevPolicies;
    if (deltaPol > peakPolicy.count) {
      peakPolicy = { day: dayNum, count: deltaPol };
    }
    prevPolicies = policies;
  }

  if (peakTrade.volume > 0) {
    beats.push({
      id: "peak-trade",
      kind: "trade_surge",
      day: peakTrade.day,
      title: "Peak Trade Volume",
      detail: `Highest daily exchange flow (${peakTrade.volume} settled/transfer events) recorded on Day ${peakTrade.day}.`,
      metric: peakTrade.volume,
    });
  }

  const contStartDay = Number(machineRaw?.start_day ?? machineRaw?.from ?? 0);
  const cutoffDay =
    contStartDay > 0 && contStartDay <= totalAct1Days
      ? contStartDay
      : totalAct1Days;
  const dCutoff = days.find((d) => Number(d.day) === cutoffDay) || days[days.length - 1];
  beats.push({
    id: cutoffDay === 100 ? "day-100-shutoff" : `day-${cutoffDay}-shutoff`,
    kind: "day_100_shutoff",
    day: cutoffDay,
    title: `Day ${cutoffDay}: The Last Thought`,
    detail: `LLM deliberation concludes on Day ${cutoffDay} (score ${dCutoff?.score ?? cityMeta?.score ?? "n/a"}, wealth ${dCutoff?.wealth ?? "n/a"}).`,
    metric: Number(dCutoff?.score ?? cityMeta?.score ?? 0),
  });

  let afterlife = null;
  if (machineRaw) {
    const startScore = Number(machineRaw.start_score ?? dCutoff?.score ?? 0);
    const lastScore = Number(machineRaw.last_score ?? startScore);
    const multiplier = startScore > 0 ? Number((lastScore / startScore).toFixed(3)) : null;
    afterlife = {
      continuationKind: machineRaw.continuationKind ?? "reduced_policy_simulation",
      regime: machineRaw.trajectoryClass ?? cityMeta?.afterlifeRegime ?? "unknown",
      startDay: Number(machineRaw.start_day ?? machineRaw.from ?? cutoffDay),
      lastDay: Number(machineRaw.last_day ?? machineRaw.to ?? cutoffDay),
      startScore,
      lastScore,
      multiplier,
      stalled: Boolean(machineRaw.stalled),
    };
    beats.push({
      id: "act2-afterlife",
      kind: "act2_continuation",
      day: afterlife.lastDay,
      title: "Act II: Machine Afterlife",
      detail: `Zero-LLM continuation runs Days ${afterlife.startDay}–${afterlife.lastDay} (${afterlife.regime}, ${multiplier ?? "?"}× score multiplier to ${lastScore.toLocaleString("en-US")}).`,
      metric: lastScore,
    });
  }

  beats.sort((a, b) => a.day - b.day);

  const firstDay = days[0];
  const lastDay = days[days.length - 1];

  return {
    runId,
    sourceKind,
    path: runDir,
    title: cityMeta?.title || runId,
    modelSummary: manifest?.models
      ? Array.from(new Set(Object.values(manifest.models).map((m) => m?.requested || m?.id).filter(Boolean)))
      : cityMeta?.model
        ? [cityMeta.model]
        : [],
    agentCount: seats.length || cityMeta?.agents || 0,
    topSeat,
    seats,
    act1Days: totalAct1Days,
    startScore: Number(firstDay?.score ?? 0),
    endScore: Number(lastDay?.score ?? cityMeta?.score ?? 0),
    startWealth: Number(firstDay?.wealth ?? 0),
    endWealth: Number(lastDay?.wealth ?? cityMeta?.score ?? 0),
    peakTrade,
    signalChannels: eventTelemetry?.signalChannels ?? { direct: 0, market: 0, order: 0, trader: 0, self: 0, crossAgentTotal: 0, peakDay: null },
    tradeByRange: eventTelemetry?.tradeByRange ?? [],
    afterlife,
    beats,
  };
}

const PRESET_DIMS = {
  preview: { width: 960, height: 540, fps: 24, renderTier: "studio" },
  "720p": { width: 1280, height: 720, fps: 30, renderTier: "cinema_4k" },
  "1080p": { width: 1920, height: 1080, fps: 30, renderTier: "cinema_4k" },
  "4k": { width: 3840, height: 2160, fps: 30, renderTier: "cinema_4k" },
};

function buildStoryboardFromStory(story, presetName) {
  const preset = PRESET_DIMS[presetName] || PRESET_DIMS["4k"];
  const act1End = Math.max(2, story.act1Days || 100);
  const tradeDay = Math.max(1, Math.min(act1End, story.peakTrade?.day || Math.round(act1End * 0.45)));
  const policyDay = Math.max(1, Math.min(act1End, Math.round(act1End * 0.65)));
  const cutoffDay = act1End >= 100 ? 100 : act1End;
  const act2End = story.afterlife?.lastDay || act1End;
  const hasAfterlife = Boolean(story.afterlife && act2End > cutoffDay);

  const shots = [
    {
      id: "brand-intro",
      kind: "brand_intro",
      label: "open ERiDU — Sunrise Over the i",
      durationSec: 3.0,
      day: 1,
      view: "city",
      atmosphere: "dawn_eridu",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
      layers: { city: true, pawns: true, trade: false, policies: false, signals: false, labels: false, scores: false, speechBubbles: false },
      camera: {
        kind: "orbit",
        target: "castle",
        distance: [72, 62],
        yawDeg: [-30, -20],
        pitchDeg: [32, 28],
        ease: "easeInOutCubic",
      },
    },
    {
      id: "establishing-orbit",
      label: "Founding Dawn",
      durationSec: 6,
      day: { from: 1, to: Math.max(2, Math.round(act1End * 0.2)), ease: "easeInOutCubic" },
      view: "city",
      atmosphere: "golden_hour",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
      layers: { city: true, pawns: true, trade: false, policies: false, signals: false, labels: false, scores: false, speechBubbles: false },
      camera: {
        kind: "orbit",
        target: "castle",
        distance: [68, 50],
        yawDeg: [-25, 35],
        pitchDeg: [28, 24],
        ease: "easeInOutCubic",
      },
    },
    {
      id: "trade-curtain-sweep",
      label: "Trade Surge Curtain",
      durationSec: 7,
      day: { from: Math.max(1, tradeDay - 3), to: tradeDay, ease: "easeInOutCubic" },
      view: "trade",
      atmosphere: "mediterranean",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
      layers: { city: true, pawns: true, trade: true, policies: false, signals: false, labels: false, scores: false, speechBubbles: false },
      curtain: {
        enabled: true,
        x: [0.0, 1.0],
        leftView: "city",
        rightView: "trade",
        ease: "easeInOutQuint",
      },
      camera: {
        kind: "orbit",
        target: "harbor",
        distance: [56, 44],
        yawDeg: [40, 95],
        pitchDeg: [32, 26],
        ease: "easeInOutCubic",
      },
    },
    {
      id: "policy-web",
      label: (story.signalChannels?.crossAgentTotal ?? 0) > 0 ? "Signal Channels & Automation Web" : "HQ Beacons & Compiled Policies",
      durationSec: 6,
      day: { from: Math.max(1, policyDay - 4), to: policyDay, ease: "easeInOutCubic" },
      view: "custom",
      atmosphere: "cyber_dusk",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
      layers: { city: true, pawns: false, trade: true, policies: true, signals: true, labels: false, scores: false, speechBubbles: false },
      customFilter: (story.signalChannels?.crossAgentTotal ?? 0) > 0
        ? {
            enabled: true,
            preset: "signal_nerves",
            dimBackground: 0.55,
            layers: {
              cityBuildings: true,
              scoreColumns: false,
              citadelSpire: false,
              policyHeat: false,
              tradeCorridors: false,
              signals: true,
              signalChannels: {
                direct: true,
                market: true,
                order: true,
                trader: true,
                self: true,
              },
              streetLife: { pawns: true, walkers: false, carts: false },
            },
          }
        : {
            enabled: true,
            preset: "policy_engine",
            dimBackground: 0.55,
            layers: {
              cityBuildings: true,
              scoreColumns: false,
              citadelSpire: false,
              policyHeat: true,
              tradeCorridors: false,
              signals: true,
              signalChannels: {
                direct: false,
                market: false,
                order: false,
                trader: false,
                self: true,
              },
              streetLife: { pawns: true, walkers: false, carts: false },
            },
          },
      camera: {
        kind: "orbit",
        target: "world",
        distance: [72, 60],
        yawDeg: [100, 165],
        pitchDeg: [42, 34],
        ease: "easeInOutCubic",
      },
    },
    {
      id: "last-thought-ceremony",
      label: cutoffDay === 100 ? "Day 100: The Last Thought" : "Act I Finale",
      durationSec: 6,
      day: { from: Math.max(1, cutoffDay - 2), to: cutoffDay, ease: "smootherstep" },
      view: "city",
      atmosphere: "cyber_dusk",
      theme: "dark",
      cinematicLens: true,
      ceremony: cutoffDay === 100 ? "last_thought" : "none",
      hideHud: true,
      layers: { city: true, pawns: true, trade: false, policies: true, signals: true, labels: false, scores: false, speechBubbles: false },
      camera: {
        kind: "orbit",
        target: "castle",
        distance: [42, 34],
        yawDeg: [170, 215],
        pitchDeg: [22, 16],
        ease: "smootherstep",
      },
    },
  ];

  if (hasAfterlife) {
    shots.push({
      id: "act2-machine-coda",
      label: "Act II Machine Afterlife",
      durationSec: 6,
      day: { from: cutoffDay, to: act2End, ease: "easeInOutCubic" },
      view: "score",
      atmosphere: "cyber_dusk",
      theme: "dark",
      cinematicLens: true,
      hideHud: true,
      layers: { city: true, pawns: false, trade: false, policies: true, signals: false, labels: false, scores: true, speechBubbles: false },
      camera: {
        kind: "orbit",
        target: "world",
        distance: [58, 78],
        yawDeg: [220, 290],
        pitchDeg: [30, 26],
        ease: "easeInOutCubic",
      },
    });
  }

  shots.push({
    id: "closing-skyline-hero",
    label: "Closing Skyline",
    durationSec: 5,
    day: hasAfterlife ? act2End : act1End,
    view: "city",
    atmosphere: "golden_hour",
    theme: "dark",
    cinematicLens: true,
    hideHud: true,
    layers: { city: true, pawns: true, trade: false, policies: false, signals: false, labels: false, scores: false, speechBubbles: false },
    camera: {
      kind: "orbit",
      target: "castle",
      distance: [54, 66],
      yawDeg: [295, 340],
      pitchDeg: [36, 38],
      ease: "easeOutCubic",
    },
  });

  shots.push({
    id: "brand-outro",
    kind: "brand_outro",
    label: "open ERiDU — Closing Mark",
    durationSec: 2.5,
    day: hasAfterlife ? act2End : act1End,
    view: "city",
    atmosphere: "dawn_eridu",
    theme: "dark",
    cinematicLens: true,
    hideHud: true,
    layers: { city: true, pawns: true, trade: false, policies: false, signals: false, labels: false, scores: false, speechBubbles: false },
    camera: {
      kind: "orbit",
      target: "castle",
      distance: [66, 76],
      yawDeg: [340, 355],
      pitchDeg: [38, 40],
      ease: "easeOutCubic",
    },
  });

  const totalSec = shots.reduce((acc, s) => acc + s.durationSec, 0);

  return {
    version: 1,
    title: `${story.title} — Founding to Afterlife`,
    subtitle: `${story.agentCount} Agents · ${story.act1Days} Act I Days${hasAfterlife ? ` · Act II to Day ${act2End}` : ""}`,
    runId: story.runId,
    fps: preset.fps,
    width: preset.width,
    height: preset.height,
    renderTier: preset.renderTier,
    theme: "dark",
    atmosphere: "dawn_eridu",
    hideHud: true,
    watermark: true,
    audio: { bed: "procedural" },
    shots,
    titleCards: [
      {
        id: "opening-title",
        startSec: 3.5,
        endSec: 7.8,
        kicker: "open ERiDU",
        heading: story.title,
        subheading: `${story.agentCount} agents · Score ${story.endScore.toLocaleString("en-US")}`,
        position: "lower_third",
        style: "editorial",
        fadeSec: 0.8,
      },
      {
        id: "ceremony-title",
        startSec: 22.8,
        endSec: 27.4,
        kicker: cutoffDay === 100 ? "DAY 100" : `DAY ${cutoffDay}`,
        heading: cutoffDay === 100 ? "The Last Thought" : "Act I Concludes",
        subheading: hasAfterlife
          ? `Handing the city to its compiled policies (${story.afterlife.multiplier ?? "?"}× continuation)`
          : `Final Act I score ${story.endScore.toLocaleString("en-US")}`,
        position: "center",
        style: "ceremony",
        fadeSec: 0.9,
      },
      {
        id: "closing-title",
        startSec: Math.max(0, totalSec - 7.0),
        endSec: Math.max(1, totalSec - 2.8),
        kicker: "open ERiDU OBSERVATORY",
        heading: story.title,
        subheading: hasAfterlife
          ? `Day ${act2End} · ${story.afterlife.regime} · ${story.afterlife.lastScore.toLocaleString("en-US")}`
          : `Day ${act1End} · Wealth ${story.endWealth.toLocaleString("en-US")}`,
        position: "lower_third",
        style: "minimal",
        fadeSec: 0.8,
      },
    ],
  };
}

function printHumanSummary(story) {
  console.log(`\n=== Story Brief: ${story.title} (${story.runId}) ===`);
  console.log(`Source:   ${story.sourceKind} (${story.path})`);
  console.log(`Agents:   ${story.agentCount} (top seat: ${story.topSeat})`);
  if (story.modelSummary.length > 0) {
    console.log(`Models:   ${story.modelSummary.join(", ")}`);
  }
  console.log(`Act I:    ${story.act1Days} days | Score ${story.startScore.toLocaleString("en-US")} -> ${story.endScore.toLocaleString("en-US")} | Wealth ${story.startWealth.toLocaleString("en-US")} -> ${story.endWealth.toLocaleString("en-US")}`);
  if (story.afterlife) {
    console.log(`Act II:   Days ${story.afterlife.startDay}–${story.afterlife.lastDay} | Regime: ${story.afterlife.regime} | Multiplier: ${story.afterlife.multiplier ?? "n/a"}x | Last score: ${story.afterlife.lastScore.toLocaleString("en-US")}`);
  }
  console.log(`\nKey Narrative Beats (${story.beats.length}):`);
  for (const b of story.beats) {
    console.log(`  Day ${String(b.day).padStart(3, " ")}  [${b.kind}]  ${b.title} — ${b.detail}`);
  }
  console.log("");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.list && !opts.run)) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  if (opts.list) {
    const items = await listAvailableRuns();
    if (opts.json) {
      console.log(JSON.stringify(items, null, 2));
      return;
    }
    console.log(`\nAvailable Project ERiDU runs & public cities (${items.length}):\n`);
    for (const it of items) {
      const tag = it.source === "public-city" ? "[city]" : "[run] ";
      const days = it.days != null ? `${it.days}d` : "?d";
      const agents = it.agents != null ? `${it.agents}a` : "?a";
      const extra = it.afterlifeLastDay ? ` | Act II -> d${it.afterlifeLastDay} (${it.afterlifeRegime || "?"})` : "";
      console.log(`  ${tag} ${it.id.padEnd(30, " ")} ${days.padStart(5, " ")}  ${agents.padStart(4, " ")}${extra}`);
    }
    console.log("");
    return;
  }

  const runDir = await resolveRunDirectory(opts.run);
  const runId = path.basename(runDir);

  // Detect layout: runs/<name>/export/observer/... vs viewer/public/cities/<slug>/cache/...
  const isCity = await pathExists(path.join(runDir, "cache", "export", "summary.json"));
  const manifest = isCity
    ? await readJsonIfExists(path.join(runDir, "cache", "export", "observer", "run_manifest.json"))
    : await readJsonIfExists(path.join(runDir, "export", "observer", "run_manifest.json"));
  const dailyRaw = isCity
    ? await readJsonIfExists(path.join(runDir, "cache", "export", "summary.json"))
    : await readJsonIfExists(path.join(runDir, "export", "observer", "aggregates", "daily_summary.json"));
  const machineRaw = isCity
    ? await readJsonIfExists(path.join(runDir, "cache", "machine_only.json"))
    : await readJsonIfExists(path.join(runDir, "export", "machine_only.json"));

  let cityMeta = null;
  if (isCity) {
    const reg = await readJsonIfExists(path.join(CITIES_DIR, "registry.json"));
    cityMeta = reg?.cities?.find((c) => c.slug === runId) || null;
  }

  const act1DaysGuess = Math.max(1, Number(manifest?.committed_days ?? manifest?.days ?? cityMeta?.days ?? 100));
  const eventTelemetry = await scanObserverEventsTelemetry(runDir, isCity, act1DaysGuess);

  const story = extractStoryData({
    runId,
    sourceKind: isCity ? "public-city" : "runs",
    runDir,
    manifest,
    cityMeta,
    dailyRaw,
    machineRaw,
    eventTelemetry,
  });

  if (opts.emitStoryboard) {
    const outPath = path.resolve(process.cwd(), opts.emitStoryboard);
    const sb = buildStoryboardFromStory(story, opts.preset);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(sb, null, 2) + "\n", "utf8");
    if (!opts.json) {
      console.log(`Emitted Storyboard v1 JSON -> ${outPath}`);
    }
  }

  if (opts.json) {
    console.log(JSON.stringify(story, null, 2));
  } else {
    printHumanSummary(story);
  }
}

main().catch((err) => {
  console.error(`[extract-story] ERROR: ${err.message}`);
  process.exit(1);
});
