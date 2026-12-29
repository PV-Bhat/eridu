// Build the expanded ERiDU research corpus JSON (`viewer/public/corpus/eridu-all-runs-corpus.json`)
// from all complete >=100-day runs in ERIDU_REPLAY_ROOT without touching protected `docs/eridu-v11-corpus.json`.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, "..");
const runsRoot = path.resolve(
  process.env.ERIDU_REPLAY_ROOT || "C:/Users/astro/Desktop/Eridu-e11/runs",
);
const outPath = path.resolve(viewerRoot, "public", "corpus", "eridu-all-runs-corpus.json");

const server = await createServer({
  root: viewerRoot,
  server: { middlewareMode: true },
  logLevel: "error",
});

try {
  const brand = await server.ssrLoadModule("/src/prototype/brand.ts");
  const { resolveModelBrand, classifyAfterlifeSeries, canonicalCorpusFullSeriesString } = brand;

  const names = fs.readdirSync(runsRoot).sort();
  const runs = [];
  const excludedSmoke = [];
  let totalContinuations = 0;

  const primaryCounts = { accelerating: 0, linear: 0, decelerating: 0, stalled: 0, reversal: 0, undefined: 0, incomplete: 0 };
  const symCounts = { accelerating: 0, linear: 0, decelerating: 0, stalled: 0, reversal: 0, undefined: 0, incomplete: 0 };

  for (const name of names) {
    const manPath = path.join(runsRoot, name, "export", "observer", "run_manifest.json");
    if (!fs.existsSync(manPath)) continue;
    let m;
    try {
      m = JSON.parse(fs.readFileSync(manPath, "utf8"));
    } catch {
      continue;
    }
    const committedDays = Number(m.committed_days ?? m.days ?? 0);
    const score = typeof m.score === "number" && Number.isFinite(m.score) ? Math.round(m.score) : 0;
    const n = typeof m.n === "number" && m.n > 0 ? m.n : 0;
    if (committedDays < 100 || score <= 0 || n <= 0) {
      excludedSmoke.push({ name, days: committedDays, score, n });
      continue;
    }

    let rawModel = "";
    let pinStatus = null;
    if (m.models && typeof m.models === "object") {
      for (const info of Object.values(m.models)) {
        if (info && typeof info.requested === "string" && info.requested.trim()) {
          rawModel = info.requested.trim();
          if (typeof info.pin_status === "string") pinStatus = info.pin_status;
          break;
        }
      }
    }
    let pinId = null;
    if (m.pins && typeof m.pins === "object") {
      for (const p of Object.values(m.pins)) {
        if (p && Array.isArray(p.ids) && typeof p.ids[0] === "string" && p.ids[0]) {
          pinId = p.ids[0];
          break;
        }
      }
    }

    const brandInfo = resolveModelBrand(rawModel, name);
    const rulesSha = typeof m.rules_sha256 === "string" ? m.rules_sha256 : null;
    const isContrib =
      (rulesSha !== null && rulesSha.startsWith("840d438b")) ||
      /(?:^|-)contrib(?:$|-)/i.test(name);
    const promptFraming = isContrib ? "contrib" : "standard";
    const mtimeMs = fs.statSync(manPath).mtimeMs;
    const runDate = new Date(mtimeMs).toISOString().slice(0, 10);

    // Load & strictly validate machine_only.json if present
    let afterlife = null;
    const moPath = path.join(runsRoot, name, "machine_only.json");
    if (fs.existsSync(moPath)) {
      try {
        const rawMo = JSON.parse(fs.readFileSync(moPath, "utf8"));
        const cls = classifyAfterlifeSeries(name, rawMo, {
          expectedD100Score: score,
          expectedTargetDay: 400,
        });
        if (cls && cls.valid && cls.points.length > 0) {
          const seriesPairs = cls.points.map((pt) => [pt.day, pt.score]);
          // Double-check strict PacePlate invariant: series[0][1] === score & contiguous 100..lastDay
          const d0Match = seriesPairs[0]?.[0] === 100 && seriesPairs[0]?.[1] === score;
          const endMatch =
            seriesPairs.at(-1)?.[0] === cls.lastDay && seriesPairs.at(-1)?.[1] === cls.lastScore;
          const contOk = seriesPairs.every(
            ([d, v], idx) => d === 100 + idx && Number.isSafeInteger(v),
          );
          if (d0Match && endMatch && contOk) {
            afterlife = {
              to: cls.targetDay,
              lastDay: cls.lastDay,
              d100Score: cls.d100Score,
              lastScore: cls.lastScore,
              accelRatio: cls.accelRatio,
              regime: cls.regime,
              stallVerified: cls.stallVerified,
              series: seriesPairs,
            };
            totalContinuations++;
            const regKey = cls.regime in primaryCounts ? cls.regime : "incomplete";
            primaryCounts[regKey]++;
            if (cls.accelRatio != null && Number.isFinite(cls.accelRatio) && cls.accelRatio > 0 && !cls.stallVerified && cls.regime !== "reversal" && cls.regime !== "undefined") {
              const a = Math.round(cls.accelRatio * 1000) / 1000;
              if (a > 1.25) symCounts.accelerating++;
              else if (a >= 0.8) symCounts.linear++;
              else symCounts.decelerating++;
            } else {
              symCounts[regKey]++;
            }
          }
        }
      } catch {
        // Ignore malformed continuation file
      }
    }

    runs.push({
      name,
      model: brandInfo.modelName,
      raw_model: rawModel || brandInfo.rawModelId,
      lab: brandInfo.labName,
      n,
      seed: typeof m.seed === "string" ? m.seed : null,
      days: Number(m.days ?? committedDays),
      committed_days: committedDays,
      score,
      compute_surplus: typeof m.compute_surplus === "number" ? Math.round(m.compute_surplus) : null,
      rules_sha256: rulesSha,
      fingerprint: typeof m.fingerprint === "string" ? m.fingerprint : rulesSha,
      pin_status: pinStatus,
      pin_id: pinId,
      run_date: runDate,
      prompt_framing: promptFraming,
      afterlife,
    });
  }

  runs.sort((a, b) => a.name.localeCompare(b.name));
  const canonicalStr = canonicalCorpusFullSeriesString(runs);
  const fullSeriesSha256 = crypto.createHash("sha256").update(canonicalStr, "utf8").digest("hex");

  const doc = {
    schemaVersion: "eridu-v11-corpus-2.0",
    generatedAt: new Date().toISOString(),
    totalCompleteRuns: runs.length,
    totalStandardRuns: runs.filter((r) => r.prompt_framing === "standard").length,
    totalContribRuns: runs.filter((r) => r.prompt_framing === "contrib").length,
    totalContinuations,
    excludedIncompleteRuns: excludedSmoke.length,
    fullSeriesSha256,
    regimeCounts: {
      primary: primaryCounts,
      symmetric: symCounts,
    },
    // Verified deterministic StewardCastle mechanical control baseline from ERiDU v11.2 Report §3.4 (2-seed pool)
    stewardCastleBotRef: {
      1: 1.0,
      2: 1.0483,
      3: 1.058,
      5: 1.0618,
      10: 1.0667,
      20: 1.0689,
    },
    runs,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const jsonText = JSON.stringify(doc);
  fs.writeFileSync(outPath, jsonText, "utf8");
  console.log(
    `Wrote ${outPath}: ${runs.length} complete runs (${doc.totalStandardRuns} standard, ${doc.totalContribRuns} contrib), ${totalContinuations} valid continuations, ${excludedSmoke.length} smoke excluded, ${(jsonText.length / 1e6).toFixed(2)} MB`,
  );
  console.log("Primary regimes:", primaryCounts);
  console.log("SHA-256:", fullSeriesSha256);
} finally {
  await server.close();
}
