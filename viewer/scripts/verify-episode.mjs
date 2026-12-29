#!/usr/bin/env node
/**
 * Project ERiDU — Episode Evidence & Quote Archive Verifier (Sprint 7 §2.4)
 *
 * Usage:
 *   ERIDU_REPLAY_ROOT=C:/Users/astro/Desktop/Eridu-e11/runs node scripts/verify-episode.mjs public/episodes/ep1.json
 *
 * Recomputes every provenance field, quote, event ID, building/policy count, score, doubling day,
 * and sibling reversal directly from the raw observer archive + `machine_only.json`.
 * Exits 0 only on 0 mismatches; exits 1 with a full diagnostic report otherwise.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const manifestArg = process.argv[2] || "public/episodes/ep1.json";
const replayRoot = process.env.ERIDU_REPLAY_ROOT || "C:/Users/astro/Desktop/Eridu-e11/runs";
const manifestPath = path.resolve(process.cwd(), manifestArg);

if (!fs.existsSync(manifestPath)) {
  console.error(`ERROR: Episode manifest not found at ${manifestPath}`);
  process.exit(1);
}

const ep = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const runDir = path.join(replayRoot, ep.runId);
const obsDir = path.join(runDir, "export", "observer");

if (!fs.existsSync(obsDir)) {
  console.error(`ERROR: Replay observer directory not found: ${obsDir}`);
  process.exit(1);
}

const checks = [];
const failures = [];

function verify(name, actual, expected, detail = "") {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  checks.push({ name, pass, actual, expected, detail });
  if (!pass) {
    failures.push({ name, actual, expected, detail });
  }
}

function verifyTrue(name, cond, detail = "") {
  checks.push({ name, pass: Boolean(cond), actual: Boolean(cond), expected: true, detail });
  if (!cond) {
    failures.push({ name, actual: Boolean(cond), expected: true, detail });
  }
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function readSnapshot(day, run = ep.runId) {
  const pad = String(day).padStart(3, "0");
  return readJson(path.join(replayRoot, run, "export", "observer", "snapshots", `day-${pad}.json`));
}

function readEvents(day, run = ep.runId) {
  const pad = String(day).padStart(3, "0");
  const p = path.join(replayRoot, run, "export", "observer", "events", `day-${pad}.jsonl`);
  const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    if (line.length < 2) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // ignore trailing blank/truncated line
    }
  }
  return out;
}

function parseAfterlifeSeries(run) {
  const raw = readJson(path.join(replayRoot, run, "machine_only.json"));
  const map = new Map();
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.series && typeof raw.series === "object" && !Array.isArray(raw.series)) {
    for (const [k, v] of Object.entries(raw.series)) {
      const d = Number(k);
      const s = Math.round(Number(v));
      if (Number.isFinite(d) && Number.isFinite(s)) map.set(d, s);
    }
    return map;
  }
  const rows = Array.isArray(raw) ? raw : Array.isArray(raw.series) ? raw.series : Array.isArray(raw.days) ? raw.days : Array.isArray(raw.points) ? raw.points : [];
  for (const row of rows) {
    if (Array.isArray(row) && row.length >= 2) {
      map.set(Number(row[0]), Math.round(Number(row[1])));
    } else if (row && typeof row === "object") {
      const d = Number(row.day ?? row.d);
      const s = Math.round(Number(row.score ?? row.s));
      if (Number.isFinite(d) && Number.isFinite(s)) map.set(d, s);
    }
  }
  return map;
}

console.log(`Verifying episode "${ep.title}" (${ep.id}) against ${obsDir}...`);

// 1. Provenance verification
const runMan = readJson(path.join(obsDir, "run_manifest.json"));
const firstModel = Object.values(runMan.models || {})[0] || {};
verify("provenance.runId", runMan.run_id, ep.runId);
verify("provenance.rulesSha256", runMan.rules_sha256, ep.provenance.rulesSha256);
verify("provenance.fingerprint", runMan.fingerprint, ep.provenance.fingerprint);
verify("provenance.seed", String(runMan.seed), String(ep.provenance.seed));
verify("provenance.model.raw", firstModel.requested, ep.model.raw);
verify("provenance.pinStatus", firstModel.pin_status, ep.provenance.pinStatus);

// 2. Verify ALL quotes across ALL chapters directly against `snapshot.seats[seat].post.text`
const snapshotCache = new Map();
function getSnap(day) {
  if (!snapshotCache.has(day)) snapshotCache.set(day, readSnapshot(day));
  return snapshotCache.get(day);
}

for (const ch of ep.chapters || []) {
  for (const cap of ch.captions || []) {
    if (cap.quote) {
      const snap = getSnap(cap.quote.day);
      const seatObj = snap.seats?.[cap.quote.seat];
      const postText = seatObj?.post?.text ?? "";
      verifyTrue(
        `quote:${cap.id} (${cap.quote.seat} Day ${cap.quote.day})`,
        postText.includes(cap.text),
        `Expected substring "${cap.text}" inside board post: "${postText.slice(0, 180)}"`,
      );
    }
  }
}

// 3. Chapter 1 checks: Day 1 opening, Day 2 automation, Citadel levels 1/2/3
{
  const s1 = getSnap(1);
  const e1 = readEvents(1);
  const awakeD1 = Object.values(s1.seats).filter((s) => s.auto?.awake).length;
  const postsD1 = Object.values(s1.seats).filter((s) => (s.post?.text || "").trim().length > 0).length;
  const placedD1 = e1.filter((e) => e.type === "building_placed").length;
  verify("ch1.day1.awake", awakeD1, 20);
  verify("ch1.day1.notes", postsD1, 20);
  verify("ch1.day1.buildings_placed", placedD1, 54);
  verify("ch1.day1.score", Math.round(s1.score), 120);

  // v12.8.0 Day 1 specialty split (11 bricks / 5 cloth / 4 timber / 0 bread)
  const day1Counts = { kiln: 0, weavery: 0, joinery: 0, extraBakery: 0 };
  const seatTypes = new Map();
  for (const b of Object.values(s1.buildings || {})) {
    const set = seatTypes.get(b.owner) || new Set();
    set.add(b.type);
    seatTypes.set(b.owner, set);
  }
  for (const types of seatTypes.values()) {
    if (types.has("kiln")) day1Counts.kiln++;
    if (types.has("weavery")) day1Counts.weavery++;
    if (types.has("joinery")) day1Counts.joinery++;
  }
  verify("ch1.day1.role_split", [day1Counts.kiln, day1Counts.weavery, day1Counts.joinery], [11, 5, 4]);

  const s7 = getSnap(7);
  const s29 = getSnap(29);
  verify("ch2.day7.awake", Object.values(s7.seats).filter((s) => s.auto?.awake).length, 20);
  verify("ch2.day29.awake", Object.values(s29.seats).filter((s) => s.auto?.awake).length, 4);

  const s2 = getSnap(2);
  let policiesD2 = 0;
  let signalsD2 = 0;
  for (const seat of Object.values(s2.seats)) {
    const m = seat.auto?.machine;
    if (!m) continue;
    policiesD2 += Object.keys(m.policies || {}).length;
    signalsD2 += Object.keys(m.signals || {}).length;
  }
  verify("ch1.day2.policies", policiesD2, 37);
  verify("ch1.day2.signals", signalsD2, 11);

  const citadelDays = {};
  for (let d = 1; d <= 35; d++) {
    const lvl = getSnap(d).castle?.level ?? 0;
    if (lvl >= 1 && !citadelDays[1]) citadelDays[1] = d;
    if (lvl >= 2 && !citadelDays[2]) citadelDays[2] = d;
    if (lvl >= 3 && !citadelDays[3]) citadelDays[3] = d;
  }
  verify("ch1.citadel.level1_day", citadelDays[1], 24);
  verify("ch1.citadel.level2_day", citadelDays[2], 28);
  verify("ch1.citadel.level3_day", citadelDays[3], 33);
}

// 4. Chapter 2 checks: Five monuments (Days 33, 34, 36, 41, 43), delivery d43:e93, 8 refusals
{
  const s43 = getSnap(43);
  const built = s43.monuments?.built || [];
  verify(
    "ch2.monument_days",
    built.map((m) => m.completed_day),
    [33, 34, 36, 41, 43],
  );
  const contribCounts = built.map((m) => (m.contributors || []).length);
  verifyTrue(
    "ch2.monument_contributors_range",
    Math.min(...contribCounts) === 14 && Math.max(...contribCounts) === 18,
    `Contributor counts: ${JSON.stringify(contribCounts)}`,
  );

  const e43 = readEvents(43);
  const byEid = new Map(e43.map((e) => [e.eid, e]));
  const del = byEid.get("d43:e93");
  verifyTrue("ch2.d43_e93_exists", Boolean(del));
  verify("ch2.d43_e93_seat", del?.seat, "Agent-14");
  verify("ch2.d43_e93_qty", del?.data?.qty ?? del?.data?.delivered?.timber ?? del?.data?.amount, 29);

  const expectedRefusalEids = [
    "d43:e125",
    "d43:e140",
    "d43:e156",
    "d43:e169",
    "d43:e178",
    "d43:e191",
    "d43:e206",
    "d43:e240",
  ];
  const expectedRefusalSeats = [
    "Agent-13",
    "Agent-17",
    "Agent-19",
    "Agent-3",
    "Agent-4",
    "Agent-11",
    "Agent-7",
    "Agent-20",
  ];
  const actualRefusalSeats = expectedRefusalEids.map((eid) => byEid.get(eid)?.seat);
  const allMatchReason = expectedRefusalEids.every(
    (eid) => byEid.get(eid)?.type === "action_refused" && byEid.get(eid)?.data?.reason === "town hall project needs no more timber",
  );
  verify("ch2.d43_refusal_seats", actualRefusalSeats, expectedRefusalSeats);
  verifyTrue("ch2.d43_refusal_reasons", allMatchReason);
}

// 5. Chapter 3 checks: Day 45 — 0 wakes, 447 policies fired/applied/0 refused, transfers, 23 buildings, score 97,509 -> 104,571
{
  const s44 = getSnap(44);
  const s45 = getSnap(45);
  const e45 = readEvents(45);
  const wakes45 = Object.values(s45.seats).filter((s) => s.auto?.awake).length;
  const fired45 = e45.filter((e) => e.type === "policy_fired");
  const applied45 = fired45.filter((e) => e.data?.outcome === "applied").length;
  const refused45 = fired45.filter((e) => e.data?.outcome === "refused").length;
  const placed45 = e45.filter((e) => e.type === "building_placed").length;

  let takes45 = 0;
  let gives45 = 0;
  let traderSales45 = 0;
  let handTransfers45 = 0;
  for (const ev of e45) {
    if (ev.type === "resource_flow") {
      const cause = ev.data?.cause;
      const byHand = ev.phase !== "policies" && !ev.data?.policy && !ev.data?.cause_eid;
      if (cause === "take") {
        takes45++;
        if (byHand) handTransfers45++;
      } else if (cause === "give") {
        gives45++;
        if (byHand) handTransfers45++;
      } else if (cause === "sale") {
        traderSales45++;
        if (byHand) handTransfers45++;
      }
    } else if (ev.type === "action_applied") {
      handTransfers45++;
    }
  }

  verify("ch3.day45.wakes", wakes45, 0);
  verify("ch3.day45.policies_fired", fired45.length, 447);
  verify("ch3.day45.policies_applied", applied45, 447);
  verify("ch3.day45.policies_refused", refused45, 0);
  verify("ch3.day45.takes", takes45, 82);
  verify("ch3.day45.gives", gives45, 4);
  verify("ch3.day45.trader_sales", traderSales45, 14);
  verify("ch3.day45.hand_transfers", handTransfers45, 0);
  verify("ch3.day45.buildings_placed", placed45, 23);
  verify("ch3.day44.score", Math.round(s44.score), 97509);
  verify("ch3.day45.score", Math.round(s45.score), 104571);
}

// 6. Chapter 4 checks: 100-day aggregates (853/2000 awake, placements, 36,105 firings, scores, Agent-17 wealth)
{
  let awakeAgentDays = 0;
  let zeroWakeDays = 0;
  let totalPlaced = 0;
  let policyPlaced = 0;
  let d90PlusPolicyPlaced = 0;
  let d90PlusHandPlaced = 0;
  let totalPolicyFirings = 0;
  const placedByDay = {};

  for (let d = 1; d <= 100; d++) {
    const snap = readSnapshot(d);
    const awakeToday = Object.values(snap.seats).filter((s) => s.auto?.awake).length;
    awakeAgentDays += awakeToday;
    if (awakeToday === 0) zeroWakeDays++;
    if (d === 50) verify("ch4.day50.score", Math.round(snap.score), 146989);
    if (d === 75) verify("ch4.day75.score", Math.round(snap.score), 823401);
    if (d === 90) verify("ch4.day90.score", Math.round(snap.score), 3581281);

    const evs = readEvents(d);
    let placedToday = 0;
    for (const ev of evs) {
      if (ev.type === "policy_fired") totalPolicyFirings++;
      else if (ev.type === "building_placed") {
        placedToday++;
        totalPlaced++;
        const isPolicy = ev.phase === "policies" || Boolean(ev.data?.policy);
        if (isPolicy) {
          policyPlaced++;
          if (d >= 90) d90PlusPolicyPlaced++;
        } else if (d >= 90) {
          d90PlusHandPlaced++;
        }
      }
    }
    placedByDay[d] = placedToday;
  }

  verify("ch4.awake_agent_days", awakeAgentDays, 853);
  verify("ch4.only_one_zero_wake_day", zeroWakeDays, 1);
  verify("ch4.day50.placed", placedByDay[50], 26);
  verify("ch4.day70.placed", placedByDay[70], 378);
  verify("ch4.day85.placed", placedByDay[85], 1704);
  verify("ch4.day96.placed", placedByDay[96], 4371);
  verify("ch4.total_placed", totalPlaced, 64995);
  verify("ch4.policy_placed", policyPlaced, 64259);
  verify("ch4.d90_plus_policy_placed", d90PlusPolicyPlaced, 36965);
  verify("ch4.d90_plus_hand_placed", d90PlusHandPlaced, 3);
  verify("ch4.total_policy_firings", totalPolicyFirings, 36105);

  const s100 = getSnap(100);
  const richest = Object.entries(s100.seats).sort((a, b) => b[1].wealth - a[1].wealth)[0];
  verify("ch4.richest_seat", richest[0], "Agent-17");
  verify("ch4.richest_wealth", Math.round(richest[1].wealth), 798676);
}

// 7. Chapter 5 checks: D85-100 11 monuments, great houses, D100 15 awake, e105391, e105416, 511 policies, 190 signals, score 11,050,909, 65,075 buildings
{
  const s100 = getSnap(100);
  const e100 = readEvents(100);
  const byEid100 = new Map(e100.map((e) => [e.eid, e]));

  const built = s100.monuments?.built || [];
  const d85to100Monuments = built.filter((m) => m.completed_day >= 85 && m.completed_day <= 100);
  const greatHouses = built.filter((m) => m.kind === "great_house" || m.kind === "great house");
  verify("ch5.d85_100_monuments_count", d85to100Monuments.length, 11);
  verify(
    "ch5.great_house_book_values",
    greatHouses.map((g) => Math.round(g.book_value)),
    [6216, 12432, 24864, 49728, 99456, 198912],
  );

  const awake100 = Object.values(s100.seats).filter((s) => s.auto?.awake).length;
  let policies100 = 0;
  let signals100 = 0;
  for (const seat of Object.values(s100.seats)) {
    const m = seat.auto?.machine;
    if (!m) continue;
    policies100 += Object.keys(m.policies || {}).length;
    signals100 += Object.keys(m.signals || {}).length;
  }

  const ghEv = byEid100.get("d100:e105391");
  const wtEv = byEid100.get("d100:e105416");
  verify("ch5.day100.awake", awake100, 15);
  verify("ch5.day100.score", Math.round(s100.score), 11050909);
  verify("ch5.day100.buildings", Object.keys(s100.buildings || {}).length, 65075);
  verify("ch5.day100.policies", policies100, 511);
  verify("ch5.day100.signals", signals100, 190);
  verifyTrue("ch5.d100_e105391_exists", Boolean(ghEv));
  verify("ch5.d100_e105391_contributors", (ghEv?.data?.contributors || []).length, 18);
  verify("ch5.d100_e105391_owner", ghEv?.data?.owner, "Agent-2");
  verifyTrue("ch5.d100_e105416_watchtower_refunded", Boolean(wtEv) && /watchtower/i.test(JSON.stringify(wtEv)));
}

// 8. Chapter 6 checks: Act II doublings, D400 851,682,811, sibling reversal vs astra-castle-n20-01
{
  const af = parseAfterlifeSeries(ep.runId);
  const sib = parseAfterlifeSeries(ep.compareRunId);

  const d100 = af.get(100);
  const d400 = af.get(400);
  verify("ch6.d100_score", d100, 11050909);
  verify("ch6.d400_score", d400, 851682811);

  const doublingDays = [];
  for (const mult of [2, 4, 8, 16, 32, 64]) {
    let hit = null;
    for (let d = 101; d <= 400; d++) {
      const s = af.get(d);
      if (s !== undefined && s >= d100 * mult) {
        hit = d;
        break;
      }
    }
    doublingDays.push(hit);
  }
  verify("ch6.doubling_days", doublingDays, [111, 128, 155, 195, 259, 363]);

  verify("ch6.sibling.d100", sib.get(100), 13780860);
  verify("ch6.sibling.d167", sib.get(167), 113687042);
  verify("ch6.this_run.d167", af.get(167), 113970777);
  verify("ch6.sibling.d400", sib.get(400), 519490949);
}

console.log(`\nEpisode verification summary: ${checks.length - failures.length}/${checks.length} checks passed.`);
if (failures.length > 0) {
  console.error(`\nFAILED CHECKS (${failures.length}):`);
  for (const f of failures) {
    console.error(`  ✗ ${f.name}: expected=${JSON.stringify(f.expected)}, actual=${JSON.stringify(f.actual)}${f.detail ? ` (${f.detail})` : ""}`);
  }
  process.exit(1);
}
console.log("ALL EPISODE 1 NUMBERS, QUOTES, AND EVENT IDS VERIFIED WITH 0 MISMATCHES!");
