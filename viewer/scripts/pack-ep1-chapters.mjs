#!/usr/bin/env node
/**
 * Project ERiDU — Episode 1 Progressive Chapter Pack Analyzer & Builder (Sprint 7)
 *
 * Inspects `Eridu-e11/runs/astra-castle-n20-02/export/observer` strictly READ-ONLY,
 * packs frames through the exact viewer `buildFrameFromRealDay` pipeline, and compares:
 *   - Raw observer archive (100 snapshots + 100 event JSONLs + Day 100 raw snapshot)
 *   - Full 100-day `.epack` (gzip-7 / gzip-9 / brotli)
 *   - 18-key-day Episode 1 fast-start `.epack` (`[1,2,24,28,33,34,36,41,43,45,50,70,75,85,90,96,99,100]`)
 *   - Per-chapter progressive slices (Chapters 1..6)
 *
 * Writes ONLY under `viewer/public/episodes/` (or `--out-dir` / scratch):
 *   - `ep1-faststart.epack`       (gzip-9 compact 18-key-day `.epack` v2 bundle)
 *   - `ep1-chapters-index.json`   (lightweight progressive chapter-index manifest + exact byte telemetry)
 *
 * Usage:
 *   node scripts/pack-ep1-chapters.mjs
 *   ERIDU_REPLAY_ROOT=C:/Users/astro/Desktop/Eridu-e11/runs node scripts/pack-ep1-chapters.mjs [--write-full <path>]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, "..");
const replayRoot = path.resolve(
  process.env.ERIDU_REPLAY_ROOT || "C:/Users/astro/Desktop/Eridu-e11/runs",
);
const RUN_ID = "astra-castle-n20-02";
const COMPARE_RUN_ID = "astra-castle-n20-01";
const EP1_KEY_DAYS = [1, 2, 24, 28, 33, 34, 36, 41, 43, 45, 50, 70, 75, 85, 90, 96, 99, 100];

const CHAPTER_SPEC = [
  { id: "ch1-first-light", index: 1, title: "First light", act: 1, range: [1, 33], keyDays: [1, 2, 24, 28, 33] },
  { id: "ch2-the-last-29-timber", index: 2, title: "The last 29 timber", act: 1, range: [33, 43], keyDays: [33, 34, 36, 41, 43] },
  { id: "ch3-the-day-nobody-woke", index: 3, title: "The day nobody woke", act: 1, range: [44, 46], keyDays: [45] },
  { id: "ch4-the-rules-start-building", index: 4, title: "The rules start building", act: 1, range: [50, 96], keyDays: [50, 70, 75, 85, 90, 96] },
  { id: "ch5-the-last-day", index: 5, title: "The last day", act: 1, range: [97, 100], keyDays: [99, 100] },
  { id: "ch6-three-hundred-days", index: 6, title: "Three hundred days of consequence", act: 2, range: [100, 400], keyDays: [100] },
];

const argv = process.argv.slice(2);
function getArg(flag, fallback = null) {
  const idx = argv.indexOf(flag);
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  const eq = argv.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : fallback;
}

const outDir = path.resolve(
  getArg("--out-dir") || path.join(viewerRoot, "public", "episodes"),
);
const writeFullPath = getArg("--write-full");

const runDir = path.join(replayRoot, RUN_ID);
const obsDir = path.join(runDir, "export", "observer");
if (!fs.existsSync(obsDir)) {
  console.error(`ERROR: Observer export not found at ${obsDir}`);
  process.exit(1);
}

// Guard: never write inside replayRoot / Eridu-e11
const normReplay = path.resolve(replayRoot).toLowerCase();
const normOut = path.resolve(outDir).toLowerCase();
if (normOut.startsWith(normReplay)) {
  console.error(`REFUSED: Output directory (${outDir}) must never point inside replayRoot (${replayRoot}).`);
  process.exit(1);
}

const NON_TRANSFER_RE =
  /"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;
const PROD_RE = /"cause"\s*:\s*"production"/;
const BLDG_RE = /"building"\s*:\s*"([^"]+)"/;
const POS_QTY_RE = /"qty"\s*:\s*([1-9]\d*(?:\.\d+)?|0\.[0-9]*[1-9]\d*)/;

function fastFilterEvents(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const text = fs.readFileSync(filePath, "utf8");
  const lines = text.split("\n");
  const events = [];
  const produced = [];
  let hasProd = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length <= 10 || line.includes('"channel_delivery_checked"')) continue;
    if (line.includes('"resource_flow"')) {
      if (PROD_RE.test(line)) {
        hasProd = true;
        if (POS_QTY_RE.test(line)) {
          const m = BLDG_RE.exec(line);
          if (m) produced.push(m[1]);
        }
        continue;
      }
      if (NON_TRANSFER_RE.test(line)) continue;
    }
    try {
      const ev = JSON.parse(line);
      if (ev && typeof ev.type === "string") events.push(ev);
    } catch {
      // ignore truncated trailing line
    }
  }
  if (hasProd) events.push({ type: "_eridu_produced_buildings", data: { ids: produced } });
  return events;
}

function mb(bytes) {
  return Number((bytes / 1_000_000).toFixed(4));
}

function kb(bytes) {
  return Number((bytes / 1_000).toFixed(2));
}

function measureBuffer(buf) {
  const gz7 = zlib.gzipSync(buf, { level: 7 });
  const gz9 = zlib.gzipSync(buf, { level: 9 });
  const br9 = zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 },
  });
  return {
    rawBytes: buf.length,
    rawMB: mb(buf.length),
    gzip7Bytes: gz7.length,
    gzip7MB: mb(gz7.length),
    gzip9Bytes: gz9.length,
    gzip9MB: mb(gz9.length),
    brotli9Bytes: br9.length,
    brotli9MB: mb(br9.length),
    gz9Buffer: gz9,
  };
}

function extractMessagesForFrames(frameList, rawMessagesByDay) {
  const msgMap = new Map();
  for (const fr of frameList) {
    const list = rawMessagesByDay.get(fr.day) || [];
    for (const msg of list) {
      msgMap.set(msg.id, msg);
    }
  }
  return [...msgMap.values()].sort((a, b) => b.day - a.day || a.id.localeCompare(b.id));
}

const t0 = Date.now();
const manifest = JSON.parse(fs.readFileSync(path.join(obsDir, "run_manifest.json"), "utf8"));
const summaryPath = path.join(obsDir, "aggregates", "daily_summary.json");
const summaryDoc = fs.existsSync(summaryPath) ? JSON.parse(fs.readFileSync(summaryPath, "utf8")) : { days: [] };
const summary = Array.isArray(summaryDoc) ? summaryDoc : summaryDoc.days || [];
const maxDay = Math.max(1, Number(manifest.committed_days ?? manifest.days ?? 100));

// Measure raw observer archive sizes (read-only)
let rawSnapshotsBytes = 0;
let rawEventsBytes = 0;
let rawDay100SnapshotBytes = 0;
let rawKeyDaysSnapshotsBytes = 0;
let rawKeyDaysEventsBytes = 0;
const keyDaySet = new Set(EP1_KEY_DAYS);

for (let d = 1; d <= maxDay; d++) {
  const pad = String(d).padStart(3, "0");
  const snapPath = path.join(obsDir, "snapshots", `day-${pad}.json`);
  const evPath = path.join(obsDir, "events", `day-${pad}.jsonl`);
  const snapSize = fs.existsSync(snapPath) ? fs.statSync(snapPath).size : 0;
  const evSize = fs.existsSync(evPath) ? fs.statSync(evPath).size : 0;
  rawSnapshotsBytes += snapSize;
  rawEventsBytes += evSize;
  if (d === 100) rawDay100SnapshotBytes = snapSize;
  if (keyDaySet.has(d)) {
    rawKeyDaysSnapshotsBytes += snapSize;
    rawKeyDaysEventsBytes += evSize;
  }
}

// Measure machine_only.json for Act II (Ch 6) and sibling compare run
const moPath = path.join(runDir, "machine_only.json");
const moRawBytes = fs.existsSync(moPath) ? fs.statSync(moPath).size : 0;
const moData = fs.existsSync(moPath) ? JSON.parse(fs.readFileSync(moPath, "utf8")) : null;
const compareMoPath = path.join(replayRoot, COMPARE_RUN_ID, "machine_only.json");
const compareMoRawBytes = fs.existsSync(compareMoPath) ? fs.statSync(compareMoPath).size : 0;

// Spin up Vite SSR to run the exact viewer `buildFrameFromRealDay` pipeline
const server = await createServer({
  root: viewerRoot,
  server: { middlewareMode: true },
  logLevel: "error",
});

try {
  const { buildFrameFromRealDay } = await server.ssrLoadModule("/src/prototype/run-adapter.ts");
  const runShim = { manifest, summary };

  const allFrames = [];
  const frameByDay = new Map();
  const rawMessagesByDay = new Map();
  const perDayTelemetry = [];

  for (let d = 1; d <= maxDay; d++) {
    const pad = String(d).padStart(3, "0");
    const snapPath = path.join(obsDir, "snapshots", `day-${pad}.json`);
    if (!fs.existsSync(snapPath)) continue;
    const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
    const evs = fastFilterEvents(path.join(obsDir, "events", `day-${pad}.jsonl`));
    const frame = buildFrameFromRealDay(`runs/${RUN_ID}/export`, RUN_ID, runShim, d, snap, null, evs, null);
    if (Array.isArray(frame.messages)) {
      rawMessagesByDay.set(d, frame.messages);
    }
    frame.messages = undefined;
    allFrames.push(frame);
    frameByDay.set(d, frame);

    if (keyDaySet.has(d)) {
      const fBuf = Buffer.from(JSON.stringify(frame), "utf8");
      const fGz = zlib.gzipSync(fBuf, { level: 9 });
      perDayTelemetry.push({
        day: d,
        score: Math.round(frame.score ?? frame.totalScore ?? 0),
        buildings: frame.totalBuildings ?? 0,
        rawFrameBytes: fBuf.length,
        gzip9FrameBytes: fGz.length,
        gzip9FrameKB: kb(fGz.length),
      });
    }
  }

  // 1. Full 100-day `.epack` (exact `pack-all-runs.mjs` format)
  const fullMessages = extractMessagesForFrames(allFrames, rawMessagesByDay);
  const fullPayload = {
    v: 2,
    frameSchemaVersion: 2,
    manifest,
    summary,
    messages: fullMessages,
    frames: allFrames,
  };
  const fullBuf = Buffer.from(JSON.stringify(fullPayload), "utf8");
  const fullMetrics = measureBuffer(fullBuf);

  // 2. 18-key-day Episode 1 fast-start `.epack`
  const keyFrames = EP1_KEY_DAYS.map((d) => frameByDay.get(d)).filter(Boolean);
  const keyMessages = extractMessagesForFrames(keyFrames, rawMessagesByDay);
  const fastStartPayload = {
    v: 2,
    frameSchemaVersion: 2,
    progressive: true,
    episodeId: "ep1-the-minds-went-quiet",
    keyDays: EP1_KEY_DAYS,
    manifest,
    summary,
    messages: keyMessages,
    frames: keyFrames,
  };
  const fastStartBuf = Buffer.from(JSON.stringify(fastStartPayload), "utf8");
  const fastStartMetrics = measureBuffer(fastStartBuf);

  // 3. Per-chapter slice measurements (key days only vs full chapter day range)
  const chaptersReport = [];
  for (const ch of CHAPTER_SPEC) {
    const chKeyFrames = ch.keyDays.map((d) => frameByDay.get(d)).filter(Boolean);
    const chKeyMsgs = extractMessagesForFrames(chKeyFrames, rawMessagesByDay);
    const chKeyPayload = {
      v: 2,
      frameSchemaVersion: 2,
      chapterId: ch.id,
      days: ch.keyDays,
      messages: chKeyMsgs,
      frames: chKeyFrames,
      ...(ch.act === 2 && moData ? { continuation: moData } : {}),
    };
    const chKeyBuf = Buffer.from(JSON.stringify(chKeyPayload), "utf8");
    const chKeyM = measureBuffer(chKeyBuf);

    const rangeStart = Math.max(1, ch.range[0]);
    const rangeEnd = Math.min(maxDay, ch.range[1]);
    const chFullFrames = [];
    for (let d = rangeStart; d <= rangeEnd; d++) {
      const fr = frameByDay.get(d);
      if (fr) chFullFrames.push(fr);
    }
    const chFullMsgs = extractMessagesForFrames(chFullFrames, rawMessagesByDay);
    const chFullBuf = Buffer.from(
      JSON.stringify({ v: 2, frameSchemaVersion: 2, chapterId: ch.id, messages: chFullMsgs, frames: chFullFrames }),
      "utf8",
    );
    const chFullM = measureBuffer(chFullBuf);

    chaptersReport.push({
      id: ch.id,
      index: ch.index,
      title: ch.title,
      act: ch.act,
      dayRange: ch.range,
      keyDays: ch.keyDays,
      keyFrameCount: chKeyFrames.length,
      fullRangeFrameCount: chFullFrames.length,
      keySlice: {
        rawBytes: chKeyM.rawBytes,
        gzip9Bytes: chKeyM.gzip9Bytes,
        gzip9KB: kb(chKeyM.gzip9Bytes),
        brotli9Bytes: chKeyM.brotli9Bytes,
        brotli9KB: kb(chKeyM.brotli9Bytes),
      },
      fullRangeSlice: {
        rawBytes: chFullM.rawBytes,
        gzip9Bytes: chFullM.gzip9Bytes,
        gzip9KB: kb(chFullM.gzip9Bytes),
        brotli9Bytes: chFullM.brotli9Bytes,
        brotli9KB: kb(chFullM.brotli9Bytes),
      },
    });
  }

  // Write ONLY to outDir (`viewer/public/episodes/` by default)
  fs.mkdirSync(outDir, { recursive: true });
  const fastStartFile = path.join(outDir, "ep1-faststart.epack");
  fs.writeFileSync(fastStartFile, fastStartMetrics.gz9Buffer);
  const fastStartSha256 = crypto.createHash("sha256").update(fastStartMetrics.gz9Buffer).digest("hex");

  if (writeFullPath) {
    const absFull = path.resolve(writeFullPath);
    if (absFull.toLowerCase().startsWith(normReplay)) {
      throw new Error(`Refused to write full pack inside replayRoot: ${absFull}`);
    }
    fs.mkdirSync(path.dirname(absFull), { recursive: true });
    fs.writeFileSync(absFull, fullMetrics.gz9Buffer);
  }

  const savingsPctGzip9 = Number(
    ((1 - fastStartMetrics.gzip9Bytes / Math.max(1, fullMetrics.gzip9Bytes)) * 100).toFixed(2),
  );
  const compressionVsRawObserver = Number(
    ((rawSnapshotsBytes + rawEventsBytes) / Math.max(1, fastStartMetrics.gzip9Bytes)).toFixed(1),
  );

  // Estimate network boot times (seconds) for faststart vs full pack
  const estTransferSec = (bytes, mbps) => Number(((bytes * 8) / (mbps * 1_000_000)).toFixed(3));

  const indexManifest = {
    version: 1,
    episodeId: "ep1-the-minds-went-quiet",
    runId: RUN_ID,
    compareRunId: COMPARE_RUN_ID,
    generatedAt: new Date().toISOString(),
    strategy: "progressive-keyframe-faststart",
    fastStartPack: {
      file: "ep1-faststart.epack",
      url: "/episodes/ep1-faststart.epack",
      sha256: fastStartSha256,
      keyDays: EP1_KEY_DAYS,
      frameCount: keyFrames.length,
      messageCount: keyMessages.length,
      rawBytes: fastStartMetrics.rawBytes,
      rawMB: fastStartMetrics.rawMB,
      gzip7Bytes: fastStartMetrics.gzip7Bytes,
      gzip7MB: fastStartMetrics.gzip7MB,
      gzip9Bytes: fastStartMetrics.gzip9Bytes,
      gzip9MB: fastStartMetrics.gzip9MB,
      brotli9Bytes: fastStartMetrics.brotli9Bytes,
      brotli9MB: fastStartMetrics.brotli9MB,
      estTransferSec: {
        "10Mbps": estTransferSec(fastStartMetrics.gzip9Bytes, 10),
        "25Mbps": estTransferSec(fastStartMetrics.gzip9Bytes, 25),
        "50Mbps": estTransferSec(fastStartMetrics.gzip9Bytes, 50),
      },
    },
    fullPackComparison: {
      frameCount: allFrames.length,
      messageCount: fullMessages.length,
      rawBytes: fullMetrics.rawBytes,
      rawMB: fullMetrics.rawMB,
      gzip7Bytes: fullMetrics.gzip7Bytes,
      gzip7MB: fullMetrics.gzip7MB,
      gzip9Bytes: fullMetrics.gzip9Bytes,
      gzip9MB: fullMetrics.gzip9MB,
      brotli9Bytes: fullMetrics.brotli9Bytes,
      brotli9MB: fullMetrics.brotli9MB,
      estTransferSec: {
        "10Mbps": estTransferSec(fullMetrics.gzip9Bytes, 10),
        "25Mbps": estTransferSec(fullMetrics.gzip9Bytes, 25),
        "50Mbps": estTransferSec(fullMetrics.gzip9Bytes, 50),
      },
      fastStartSavingsPctGzip9: savingsPctGzip9,
      sizeRatioFastStartOverFull: Number((fastStartMetrics.gzip9Bytes / Math.max(1, fullMetrics.gzip9Bytes)).toFixed(4)),
    },
    rawObserverArchive: {
      totalSnapshotsBytes: rawSnapshotsBytes,
      totalSnapshotsMB: mb(rawSnapshotsBytes),
      totalEventsBytes: rawEventsBytes,
      totalEventsMB: mb(rawEventsBytes),
      totalRawBytes: rawSnapshotsBytes + rawEventsBytes,
      totalRawMB: mb(rawSnapshotsBytes + rawEventsBytes),
      day100SnapshotBytes: rawDay100SnapshotBytes,
      day100SnapshotMB: mb(rawDay100SnapshotBytes),
      keyDaysRawSnapshotsMB: mb(rawKeyDaysSnapshotsBytes),
      keyDaysRawEventsMB: mb(rawKeyDaysEventsBytes),
      machineOnlyBytes: moRawBytes,
      compareMachineOnlyBytes: compareMoRawBytes,
      compressionRatioVsRawObserver: compressionVsRawObserver,
    },
    chapters: chaptersReport,
    keyDayBreakdown: perDayTelemetry,
    elapsedMs: Date.now() - t0,
  };

  const indexFile = path.join(outDir, "ep1-chapters-index.json");
  fs.writeFileSync(indexFile, JSON.stringify(indexManifest, null, 2) + "\n", "utf8");

  console.log("EP1_PROGRESSIVE_PACK_REPORT", JSON.stringify({
    outDir,
    fastStartFile,
    indexFile,
    elapsedMs: indexManifest.elapsedMs,
    rawObserverMB: indexManifest.rawObserverArchive.totalRawMB,
    day100RawSnapshotMB: indexManifest.rawObserverArchive.day100SnapshotMB,
    full100DayEpack: {
      rawMB: fullMetrics.rawMB,
      gzip7MB: fullMetrics.gzip7MB,
      gzip9MB: fullMetrics.gzip9MB,
      brotli9MB: fullMetrics.brotli9MB,
    },
    fastStart18KeyDaysEpack: {
      frames: keyFrames.length,
      rawMB: fastStartMetrics.rawMB,
      gzip7MB: fastStartMetrics.gzip7MB,
      gzip9MB: fastStartMetrics.gzip9MB,
      brotli9MB: fastStartMetrics.brotli9MB,
      savingsPctGzip9,
      compressionRatioVsRawObserver: compressionVsRawObserver,
      estTransferSec25Mbps: indexManifest.fastStartPack.estTransferSec["25Mbps"],
    },
    chaptersGzip9KB: chaptersReport.map((c) => ({
      ch: c.index,
      title: c.title,
      keyDays: c.keyDays,
      keyGzip9KB: c.keySlice.gzip9KB,
      fullRangeGzip9KB: c.fullRangeSlice.gzip9KB,
    })),
  }, null, 2));
} finally {
  await server.close();
}
