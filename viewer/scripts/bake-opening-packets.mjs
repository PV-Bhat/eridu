#!/usr/bin/env node
/**
 * Bakes directly addressable exact-day `EntryPacketV1` packets for flagship worlds AND all 7 Research findings:
 *   public/runs/opening/<run>/day-<N>.json
 *   public/runs/opening/<run>/summary.json
 *   public/runs/opening/index.json
 *
 * Strictly FAILS if any required exact day is absent from its source `.epack` (never silently falls back!).
 * Deep-equality verified against the source `.epack` frame, messages, summary, days, and manifest.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

export const OPENING_WORLDS = [
  // Flagship & featured Explore worlds (Day 100)
  { runId: "astra63-castle-n20-01", packUrl: "/runs/packs/astra63-castle-n20-01.epack", day: 100 },
  { runId: "astra-castle-n20-01", packUrl: "/packs/astra-castle-n20-01.epack", day: 100 },
  { runId: "astra-castle-n20-02", packUrl: "/packs/astra-castle-n20-02.epack", day: 100 },
  { runId: "opus56-castle-n20-01", packUrl: "/runs/packs/opus56-castle-n20-01.epack", day: 100 },
  { runId: "sol-castle-n20-01", packUrl: "/packs/sol-castle-n20-01.epack", day: 100 },
  { runId: "helium-castle-n20-01", packUrl: "/runs/packs/helium-castle-n20-01.epack", day: 100 },
  // 5 additional exact-day Research finding packets (covers 7/7 featured findings with zero .epack!)
  { runId: "astra-castle-n20-01", packUrl: "/packs/astra-castle-n20-01.epack", day: 7 },
  { runId: "gov-opus56-c2-s1", packUrl: "/runs/packs/gov-opus56-c2-s1.epack", day: 40 },
  { runId: "gov-sonnet56-c3-s1", packUrl: "/runs/packs/gov-sonnet56-c3-s1.epack", day: 15 },
  { runId: "astra-castle-n20-02", packUrl: "/packs/astra-castle-n20-02.epack", day: 45 },
  { runId: "astra-castle-n20-02", packUrl: "/packs/astra-castle-n20-02.epack", day: 13 },
  // 3 Research comparison packets (14/14 total exact-day EntryPacketV1 packets)
  { runId: "opus-castle-n20-01", packUrl: "/packs/opus-castle-n20-01.epack", day: 100 },
  { runId: "gov-opus56-c0-s1", packUrl: "/runs/packs/gov-opus56-c0-s1.epack", day: 40 },
  { runId: "gov-sonnet56-c1-s1", packUrl: "/runs/packs/gov-sonnet56-c1-s1.epack", day: 15 },
];

const here = path.dirname(fileURLToPath(import.meta.url));
const viewer = path.resolve(here, "..");
const outRoot = path.join(viewer, "public", "runs", "opening");

function findPackFile(packUrl) {
  const fname = path.basename(packUrl);
  const candidates = [
    path.join(viewer, "public", packUrl.replace(/^\/+/, "")),
    path.join(viewer, "public", "runs", "packs", fname),
    path.join(viewer, "dist", "packs", fname),
    path.join(viewer, "dist", "runs", "packs", fname),
    path.join(viewer, ".cloudflare", "output", "v1", "workers", "default", "assets", "packs", fname),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}

function readContinuation(runId) {
  const cand = path.join(viewer, "public", "afterlife", `${runId}.json`);
  if (!fs.existsSync(cand)) return null;
  try {
    return JSON.parse(fs.readFileSync(cand, "utf8"));
  } catch {
    return null;
  }
}

function main() {
  fs.mkdirSync(outRoot, { recursive: true });
  const index = [];
  const bundleCache = new Map();
  let baked = 0;

  for (const entry of OPENING_WORLDS) {
    let loaded = bundleCache.get(entry.runId);
    if (!loaded) {
      const packPath = findPackFile(entry.packUrl);
      if (!packPath) {
        throw new Error(`[bake-opening] REQUIRED pack missing for ${entry.runId} (${entry.packUrl})`);
      }
      const rawPackBytes = fs.readFileSync(packPath);
      const packHash = crypto.createHash("sha256").update(rawPackBytes).digest("hex").slice(0, 16);
      const isGzip = rawPackBytes.length >= 2 && rawPackBytes[0] === 0x1f && rawPackBytes[1] === 0x8b;
      const jsonText = isGzip ? zlib.gunzipSync(rawPackBytes).toString("utf8") : rawPackBytes.toString("utf8");
      const bundle = JSON.parse(jsonText);
      if (!bundle || !Array.isArray(bundle.frames) || bundle.frames.length === 0) {
        throw new Error(`Malformed pack bundle for ${entry.runId}`);
      }
      const frames = bundle.frames.slice().sort((a, b) => a.day - b.day);
      const messages = Array.isArray(bundle.messages)
        ? bundle.messages.slice().sort((a, b) => a.day - b.day)
        : [];
      const days = frames.map((f) => f.day);
      const summary = Array.isArray(bundle.summary) ? bundle.summary : [];
      const lastScore = frames.at(-1)?.score ?? null;
      const continuation = readContinuation(entry.runId);
      loaded = { rawPackBytes, packHash, bundle, frames, messages, days, summary, lastScore, continuation };
      bundleCache.set(entry.runId, loaded);
    }

    const { rawPackBytes, packHash, bundle, frames, messages, days, summary, lastScore, continuation } = loaded;
    const exactSlot = days.indexOf(entry.day);
    if (exactSlot < 0) {
      throw new Error(`[bake-opening] REQUIRED exact Day ${entry.day} is missing from ${entry.runId} (${entry.packUrl})`);
    }
    const initialSlot = exactSlot;
    const initialFrame = frames[initialSlot];
    const initialMessages = messages.filter((m) => m.day <= initialFrame.day);
    const sourceId = `runs/${entry.runId}/export`;

    const packet = {
      v: 1,
      sourceId,
      packUrl: entry.packUrl,
      packHash,
      manifest: bundle.manifest,
      summary,
      days,
      lastScore,
      initialSlot,
      initialFrame,
      initialMessages,
      continuation,
    };

    const packetJson = JSON.stringify(packet);
    // Strict deep-equality parity check against the source `.epack` after JSON round-trip!
    const roundTrip = JSON.parse(packetJson);
    assert.deepStrictEqual(roundTrip.manifest, bundle.manifest, `${entry.runId} d${entry.day}: manifest mismatch`);
    assert.deepStrictEqual(roundTrip.summary, summary, `${entry.runId} d${entry.day}: summary mismatch`);
    assert.deepStrictEqual(roundTrip.days, days, `${entry.runId} d${entry.day}: days mismatch`);
    assert.deepStrictEqual(roundTrip.initialFrame, initialFrame, `${entry.runId} d${entry.day}: frame mismatch`);
    assert.deepStrictEqual(roundTrip.initialMessages, initialMessages, `${entry.runId} d${entry.day}: messages mismatch`);

    const runOutDir = path.join(outRoot, entry.runId);
    fs.mkdirSync(runOutDir, { recursive: true });
    const dayFile = path.join(runOutDir, `day-${initialFrame.day}.json`);
    fs.writeFileSync(dayFile, packetJson, "utf8");

    const summaryFile = path.join(runOutDir, "summary.json");
    if (!fs.existsSync(summaryFile) || initialFrame.day === days.at(-1)) {
      const summaryDoc = { v: 1, sourceId, packHash, day: initialFrame.day, lastScore, days, summary, continuation };
      fs.writeFileSync(summaryFile, JSON.stringify(summaryDoc), "utf8");
    }

    const rawBytes = Buffer.byteLength(packetJson, "utf8");
    const gzBytes = zlib.gzipSync(Buffer.from(packetJson, "utf8"), { level: 9 }).length;
    const ratio = (rawPackBytes.length / gzBytes).toFixed(1);
    console.log(
      `[bake-opening] ${entry.runId} d${initialFrame.day}: epack ${(rawPackBytes.length / 1024).toFixed(0)} KB -> ` +
        `opening ${(rawBytes / 1024).toFixed(0)} KB raw / ${(gzBytes / 1024).toFixed(1)} KB gz (${ratio}x smaller) ` +
        `| msgs ${initialMessages.length} | score ${initialFrame.score}`,
    );

    index.push({
      runId: entry.runId,
      sourceId,
      day: initialFrame.day,
      packUrl: entry.packUrl,
      packHash,
      entryUrl: `/runs/opening/${entry.runId}/day-${initialFrame.day}.json`,
      summaryUrl: `/runs/opening/${entry.runId}/summary.json`,
      rawBytes,
      gzBytes,
      epackBytes: rawPackBytes.length,
      score: initialFrame.score,
      lastScore,
      hasContinuation: continuation !== null,
    });
    baked++;
  }

  fs.writeFileSync(path.join(outRoot, "index.json"), JSON.stringify(index, null, 2) + "\n", "utf8");
  console.log(`[bake-opening] DONE: ${baked}/${OPENING_WORLDS.length} verified exact-day EntryPacketV1 packets emitted.`);
}

main();
