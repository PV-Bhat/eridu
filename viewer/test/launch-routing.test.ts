import { describe, expect, it } from "vitest";
import corpusJson from "../../docs/eridu-v11-corpus.json";
import evolvedJson from "../../data/evolved_scaling_final.json";
import studyJson from "../public/corpus/eridu-v11-scaling-study.json";
import { normalizeBaseUrl, resolveAppRoute, withBase } from "../src/launch/routing";
import { initialPanelAndEraFromSearch } from "../src/prototype";

describe("OpenERiDU dual-surface routing (Launch Atlas vs Dedicated 3D Observatory)", () => {
  it("resolves clean roots to launch page for both domain root and subpath bases", () => {
    expect(resolveAppRoute("/", "", "/")).toBe("launch");
    expect(resolveAppRoute("/index.html", "", "/")).toBe("launch");
    expect(resolveAppRoute("/eridu/", "", "/eridu/")).toBe("launch");
    expect(resolveAppRoute("/eridu", "", "/eridu/")).toBe("launch");
    expect(resolveAppRoute("/eridu/index.html", "", "/eridu/")).toBe("launch");
  });

  it("resolves dedicated viewer paths to viewer surface", () => {
    expect(resolveAppRoute("/viewer", "", "/")).toBe("viewer");
    expect(resolveAppRoute("/viewer/", "", "/")).toBe("viewer");
    expect(resolveAppRoute("/viewer/index.html", "", "/")).toBe("viewer");
    expect(resolveAppRoute("/observatory", "", "/")).toBe("viewer");
    expect(resolveAppRoute("/prototype", "", "/")).toBe("viewer");
    expect(resolveAppRoute("/eridu/viewer", "", "/eridu/")).toBe("viewer");
    expect(resolveAppRoute("/eridu/observatory/", "", "/eridu/")).toBe("viewer");
  });

  it("resolves viewer deep-link query params directly to viewer surface", () => {
    expect(resolveAppRoute("/eridu/", "?city=openeridu-ziggurat-metro-01&day=200", "/eridu/")).toBe("viewer");
    expect(resolveAppRoute("/", "?run=synthetic:n100", "/")).toBe("viewer");
    expect(resolveAppRoute("/", "?findings=1", "/")).toBe("viewer");
    expect(resolveAppRoute("/", "?findings=1&run=astra-castle-n20-01", "/")).toBe("viewer");
    expect(resolveAppRoute("/", "?day=400", "/")).toBe("viewer");
    expect(resolveAppRoute("/", "?view=findings", "/")).toBe("viewer");
    expect(resolveAppRoute("/", "?prototype=1", "/")).toBe("viewer");
  });

  it("preserves legacy ?classic=1 routing unless overridden by viewer path or ?prototype", () => {
    expect(resolveAppRoute("/", "?classic=1", "/")).toBe("classic");
    expect(resolveAppRoute("/", "?classic=1&run=latest", "/")).toBe("classic");
    expect(resolveAppRoute("/viewer", "?classic=1", "/")).toBe("viewer");
    expect(resolveAppRoute("/", "?classic=1&prototype=1", "/")).toBe("viewer");
  });

  it("prefixes assets and routes consistently with BASE_URL via withBase()", () => {
    expect(normalizeBaseUrl("/")).toBe("/");
    expect(normalizeBaseUrl("/eridu")).toBe("/eridu/");
    expect(withBase("/corpus/eridu-v11-corpus.json", "/")).toBe("/corpus/eridu-v11-corpus.json");
    expect(withBase("/corpus/eridu-v11-corpus.json", "/eridu/")).toBe("/eridu/corpus/eridu-v11-corpus.json");
    expect(withBase("/viewer?city=openeridu-ziggurat-metro-01", "/eridu/")).toBe(
      "/eridu/viewer?city=openeridu-ziggurat-metro-01",
    );
    expect(withBase("https://openeridu.com", "/eridu/")).toBe("https://openeridu.com");
    expect(withBase("#figures", "/eridu/")).toBe("#figures");
  });

  it("opens Findings modal automatically when ?findings=1 is passed", () => {
    expect(initialPanelAndEraFromSearch("?findings=1").panel).toBe("findings");
    expect(initialPanelAndEraFromSearch("?findings=true").panel).toBe("findings");
    expect(initialPanelAndEraFromSearch("?findings=1&run=astra-castle-n20-01").panel).toBe("findings");
    expect(initialPanelAndEraFromSearch("?panel=findings").panel).toBe("findings");
  });
});

describe("Numerical reconciliation: eridu-v11-scaling-study.json v2.0 vs tracked corpus & evolved JSON", () => {
  it("validates schema v2.0 provenance and confirms 25/25 standard cells fall below 1.00x parity (raw & control-adj)", () => {
    expect(studyJson.schemaVersion).toBe("eridu-v11-scaling-study-2.0");
    expect(studyJson.teamSizes).toEqual([1, 2, 3, 5, 10, 20]);
    expect(studyJson.provenance.standardBaselineTotalRuns).toBe(148);
    expect(studyJson.provenance.trackedCorpusRuns).toBe(98);
    expect(studyJson.provenance.trackedCorpusMultiAgentRuns).toBe(88);
    expect(studyJson.provenance.trackedCorpusSoloRuns).toBe(10);
    expect(studyJson.provenance.trackedCorpusContinuations).toBe(76);
    expect(studyJson.provenance.contribCohortCompletedRuns).toBe(77);
    expect(studyJson.provenance.foreignLibraryImportsInMultiAgentCorpus).toBe(0);

    // Reconcile distinct cooperative (contrib) run membership & sum of k across all 4 published families
    const contribRunSet = new Set<string>();
    let contribKSum = 0;
    for (const s of studyJson.contribSynergy) {
      for (const c of s.cells) {
        if (!c) continue;
        contribKSum += c.k;
        expect(c.runs).toHaveLength(c.k);
        for (const runName of c.runs) contribRunSet.add(runName);
      }
    }
    expect(contribKSum).toBe(studyJson.provenance.contribCohortCompletedRuns);
    expect(contribRunSet.size).toBe(77);

    // Verify tracked corpus counts & exact 3 rules hashes
    expect(corpusJson.totalCompleteRuns).toBe(98);
    expect(corpusJson.totalContinuations).toBe(76);
    const hashCounts: Record<string, number> = {};
    for (const r of corpusJson.runs) {
      const pfx = r.rules_sha256.slice(0, 6);
      hashCounts[pfx] = (hashCounts[pfx] ?? 0) + 1;
    }
    expect(hashCounts).toEqual(studyJson.provenance.trackedCorpusRulesHashes);

    // Verify 25/25 standard multi-agent cells are strictly below 1.00x (both dynamic raw S(N) and controlAdjSynergy)
    expect(studyJson.standardSynergy).toHaveLength(5);
    let multiAgentCells = 0;
    for (const series of studyJson.standardSynergy) {
      expect(series.cells).toHaveLength(6);
      expect(series.pairedFiveSoloVsSharedN5.seed1).toBeLessThan(1.0);
      expect(series.pairedFiveSoloVsSharedN5.seed2).toBeLessThan(1.0);
      for (const cell of series.cells) {
        if (cell.n === 1) {
          expect(cell.mean / series.n1Mean).toBeCloseTo(1.0, 6);
          expect(cell.controlAdjSynergy).toBe(1.0);
        } else {
          expect(cell.mean / series.n1Mean).toBeLessThan(1.0);
          expect(cell.controlAdjSynergy!).toBeLessThan(1.0);
          multiAgentCells++;
        }
      }
    }
    expect(multiAgentCells).toBe(25);
  });

  it("reconciles EVERY standard cell (model, N >= 3) mean against docs/eridu-v11-corpus.json within 0.1", () => {
    const corpusBuckets = new Map<string, number[]>();
    for (const r of corpusJson.runs) {
      const key = `${r.model}|${r.n}`;
      if (!corpusBuckets.has(key)) corpusBuckets.set(key, []);
      corpusBuckets.get(key)!.push(r.score / r.n);
    }

    let checked = 0;
    for (const series of studyJson.standardSynergy) {
      for (const cell of series.cells) {
        if (cell.n < 3) continue;
        const vals = corpusBuckets.get(`${series.model}|${cell.n}`);
        expect(vals, `Missing corpus runs for ${series.model} N=${cell.n}`).toBeDefined();
        expect(vals!.length).toBe(cell.k);
        const recomputedMean = vals!.reduce((a, b) => a + b, 0) / vals!.length;
        expect(Math.abs(cell.mean - recomputedMean)).toBeLessThanOrEqual(0.1);
        checked++;
      }
    }
    // 5 full-curve models × 4 sizes (N=3,5,10,20) = 20 cells
    expect(checked).toBe(20);

    // Also reconcile Claude Fable 5.2 standard cells in promptFraming against corpus
    const fable = studyJson.promptFraming.find((p) => p.model === "Claude Fable 5.2");
    expect(fable).toBeDefined();
    for (let i = 2; i < studyJson.teamSizes.length; i++) {
      const n = studyJson.teamSizes[i]!;
      const cell = fable!.standardCells[i]!;
      const vals = corpusBuckets.get(`Claude Fable 5.2|${n}`)!;
      const recomputedMean = vals.reduce((a, b) => a + b, 0) / vals.length;
      expect(vals.length).toBe(cell.k);
      expect(Math.abs(cell.mean - recomputedMean)).toBeLessThanOrEqual(0.1);
    }
  });

  it("reconciles modeAEvolvedTransfer (evolveN10 & evolveN1Control) against data/evolved_scaling_final.json", () => {
    const n10Src = evolvedJson.results["Evolve-N10"];
    const n1Src = evolvedJson.results["Evolve-N1"];
    const sizes = ["1", "2", "3", "5", "10", "20"] as const;

    expect(studyJson.modeAEvolvedTransfer.evolveN10.betaAll).toBeCloseTo(n10Src.beta_all.beta, 2);
    expect(studyJson.modeAEvolvedTransfer.evolveN1Control.betaAll).toBeCloseTo(n1Src.beta_all.beta, 2);

    sizes.forEach((sz, idx) => {
      expect(studyJson.modeAEvolvedTransfer.evolveN10.wealthPerAgent[idx]).toBeCloseTo(
        n10Src.per_n[sz].mean_score_per_agent,
        1,
      );
      expect(studyJson.modeAEvolvedTransfer.evolveN10.totalWealth[idx]).toBeCloseTo(
        n10Src.per_n[sz].mean_score,
        1,
      );
      expect(studyJson.modeAEvolvedTransfer.evolveN1Control.wealthPerAgent[idx]).toBeCloseTo(
        n1Src.per_n[sz].mean_score_per_agent,
        1,
      );
      expect(studyJson.modeAEvolvedTransfer.evolveN1Control.totalWealth[idx]).toBeCloseTo(
        n1Src.per_n[sz].mean_score,
        1,
      );
    });
  });
});
