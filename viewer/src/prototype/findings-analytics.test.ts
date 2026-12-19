import { describe, expect, it } from "vitest";
import rawAllCorpusDoc from "../../public/corpus/eridu-all-runs-corpus.json";
import { canonicalCorpusFullSeriesString, resolveModelBrand, type CorpusRunRecord } from "./brand";
import {
  classifyPromptFraming,
  computeBranchComparison,
  computeLogScalingData,
  computePromptFramingData,
  computeSwarmSynergyData,
  computeSyncedBranchDelta,
  deriveFourDiscoveryQuestions,
  findDefaultRivalRun,
  rankCampaignHighlights,
  type AnalyticsRunInput,
  type BranchAfterlifeSummary,
  type BranchDailyPoint,
} from "./findings-analytics";
import { paceCells } from "./pace-plate";
import {
  clearAfterlifeCache,
  hydrateCorpusRuns,
  listAvailableRuns,
  loadResearchDay,
  registerPackedRunUrl,
  resetRunListCache,
} from "./run-adapter";
import { clearRunCache, openCachedRun } from "../load";

const allCorpusDoc = rawAllCorpusDoc as unknown as {
  schemaVersion: string;
  totalCompleteRuns: number;
  totalStandardRuns: number;
  totalContribRuns: number;
  totalContinuations: number;
  fullSeriesSha256: string;
  runs: Array<CorpusRunRecord & { prompt_framing?: "standard" | "contrib" }>;
};

function toAnalyticsInputs(): AnalyticsRunInput[] {
  return allCorpusDoc.runs.map((r) => {
    const brand = resolveModelBrand(r.raw_model || r.model, r.name);
    return {
      id: `runs/${r.name}/export`,
      name: r.name,
      labId: brand.labId,
      labName: brand.labName,
      modelName: brand.modelName,
      modelShort: brand.modelShort,
      seriesHex: brand.seriesHex,
      labColor: brand.accentHex,
      markerShape: brand.markerShape,
      dashArray: brand.dashArray,
      agents: r.n,
      days: r.committed_days,
      finalScore: r.score,
      seed: r.seed ?? undefined,
      rulesSha: r.rules_sha256 ?? undefined,
      promptFraming: r.prompt_framing,
    };
  });
}

async function gzipBytesWeb(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

describe("Frontier-Lab Research Graphs Analytics & Expanded 199-Run Corpus", () => {
  it("verifies expanded 199-run corpus checksum, framing split, and all 179 PacePlate continuations", async () => {
    expect(allCorpusDoc.schemaVersion).toBe("eridu-v11-corpus-2.0");
    expect(allCorpusDoc.totalCompleteRuns).toBe(199);
    expect(allCorpusDoc.totalStandardRuns).toBe(149);
    expect(allCorpusDoc.totalContribRuns).toBe(50);
    expect(allCorpusDoc.totalContinuations).toBe(179);

    const bytes = new TextEncoder().encode(canonicalCorpusFullSeriesString(allCorpusDoc.runs));
    const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
    const digest = Array.from(new Uint8Array(hashBuf), (n) => n.toString(16).padStart(2, "0")).join("");
    expect(digest).toBe(allCorpusDoc.fullSeriesSha256);

    const contRows = allCorpusDoc.runs.filter((r) => r.afterlife);
    expect(contRows).toHaveLength(179);
    for (const r of contRows) {
      const cells = paceCells(r);
      expect(cells).toHaveLength(30);
    }
  });

  it("plots full N ∈ {1, 2, 3, 5, 10, 20} log-scale team scaling with zero N=1/N=2 exclusions", () => {
    const inputs = toAnalyticsInputs();
    const std = computeLogScalingData(inputs, { perAgent: true, framingMode: "standard" });
    expect(std.nTicks).toEqual([1, 2, 3, 5, 10, 20]);
    expect(std.points).toHaveLength(149);
    expect(std.exclNonStdN).toBe(0);
    expect(std.exclShortOrZero).toBe(0);
    expect(std.models.length).toBe(9);

    const coop = computeLogScalingData(inputs, { perAgent: true, framingMode: "contrib" });
    expect(coop.points).toHaveLength(50);
    expect(coop.models.length).toBe(5);
  });

  it("reproduces ERiDU v11.2 world-matched Swarm Synergy ratios (σ vs. N=1 solo parity)", () => {
    const inputs = toAnalyticsInputs();
    const syn = computeSwarmSynergyData(inputs, { framing: "standard", estimator: "matched_mean" });
    expect(syn.totalCells).toBe(25);
    expect(syn.cellsAboveParity).toBe(0);
    expect(syn.cellsBelowParity).toBe(25);

    const byName = new Map(syn.models.map((m) => [m.model, m]));
    expect(byName.get("GPT-6.2 Sol")!.cells.get(10)!.ratio).toBeCloseTo(0.986, 2);
    expect(byName.get("Gemini 4 Hydrogen")!.cells.get(10)!.ratio).toBeCloseTo(0.922, 2);
    expect(byName.get("GPT-6.2 Astra")!.cells.get(5)!.ratio).toBeCloseTo(0.051, 2);
    expect(byName.get("Claude Opus 5.5")!.cells.get(20)!.ratio).toBeCloseTo(0.072, 2);

    // Cooperative framing: Hydrogen N=10 exceeds its own co-op solo baseline!
    const coopSyn = computeSwarmSynergyData(inputs, { framing: "contrib", estimator: "matched_mean" });
    const coopHyd = coopSyn.models.find((m) => m.model === "Gemini 4 Hydrogen")!;
    expect(coopHyd.cells.get(10)!.ratio).toBeGreaterThan(1.5);
  });

  it("computes paired Prompt Framing lifts (Standard vs. Cooperative-Contribution)", () => {
    const inputs = toAnalyticsInputs();
    const pf = computePromptFramingData(inputs);
    expect(pf.totalContribRuns).toBe(50);
    expect(pf.byModel).toHaveLength(5);

    const lookup = (model: string, n: number) => pf.pairs.find((p) => p.model === model && p.n === n)!;
    expect(lookup("Claude Opus 5.5", 5).liftRatio).toBeCloseTo(3.23, 1);
    expect(lookup("Claude Opus 5.5", 20).liftRatio).toBeCloseTo(2.62, 1);
    expect(lookup("Claude Fable 5.2", 5).liftRatio).toBeCloseTo(2.55, 1);
    expect(lookup("Gemini 4 Hydrogen", 10).liftRatio).toBeCloseTo(1.94, 1);
    expect(lookup("GPT-6.2 Astra", 1).liftRatio).toBeLessThan(1.0);

    expect(classifyPromptFraming({ name: "opus-contrib-n5-01" })).toBe("contrib");
    expect(classifyPromptFraming({ name: "custom-run", rulesSha: "840d438b197a24b4" })).toBe("contrib");
    expect(classifyPromptFraming({ name: "astra-castle-n20-01", rulesSha: "ed9774f40667" })).toBe("standard");
  });

  it("hydrates expanded corpus even when /runs.json has curated playable cities, and loads gzipped .epack bundles cleanly", async () => {
    const origFetch = globalThis.fetch;
    const rawCorpusText = JSON.stringify(allCorpusDoc);
    const samplePack = {
      v: 1,
      manifest: { run_id: "test-pack-01", n: 2, days: 2, committed_days: 2, score: 5000, seats: ["S00", "S01"], seed: "1" },
      summary: [
        { day: 1, score: 1200, wealth: 1494 },
        { day: 2, score: 5000, wealth: 5294 },
      ],
      messages: [
        { id: "m1", day: 1, from: "S00", to: ["S01"], broadcast: false, text: "Day 1 hello", byPolicy: false, delivery: { S01: "shown" } },
        { id: "m2", day: 2, from: "S01", to: ["S00"], broadcast: false, text: "Day 2 reply", byPolicy: false, delivery: { S00: "shown" } },
      ],
      frames: [
        {
          sourceId: "runs/test-pack-01/export",
          runName: "test-pack-01",
          isSynthetic: false,
          day: 1,
          totalDays: 2,
          agentCount: 2,
          score: 1200,
          totalBuildings: 4,
          awakeCount: 2,
          asleepCount: 0,
          totalPolicies: 1,
          totalFiringsToday: 1,
          totalRefusalsToday: 0,
          totalLoopPassesToday: 0,
          castle: { level: 1, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 1 },
          agents: [],
          signalEdges: [],
          carts: [],
        },
        {
          sourceId: "runs/test-pack-01/export",
          runName: "test-pack-01",
          isSynthetic: false,
          day: 2,
          totalDays: 2,
          agentCount: 2,
          score: 5000,
          totalBuildings: 9,
          awakeCount: 1,
          asleepCount: 1,
          totalPolicies: 2,
          totalFiringsToday: 3,
          totalRefusalsToday: 0,
          totalLoopPassesToday: 1,
          castle: { level: 1, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 1 },
          agents: [],
          signalEdges: [],
          carts: [],
        },
      ],
    };
    const gzBytes = await gzipBytesWeb(JSON.stringify(samplePack));

    try {
      resetRunListCache();
      clearAfterlifeCache();
      clearRunCache();

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/runs.json")) {
          return new Response(
            JSON.stringify([
              {
                base: "runs/astra-castle-n20-01/export",
                pack: "packs/astra-castle-n20-01.epack",
                name: "astra-castle-n20-01",
                status: "complete",
                committed_days: 100,
                days: 100,
                n: 20,
                score: 13780860,
                seed: "1",
                model: "gpt-6.2-astra@medium",
                afterlife_last_day: 400,
                afterlife_regime: "linear",
                afterlife_valid: true,
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/corpus/eridu-all-runs-corpus.json")) {
          return new Response(rawCorpusText, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (url.includes("/packs/test-pack-01.epack")) {
          return new Response(gzBytes.buffer as ArrayBuffer, {
            status: 200,
            headers: { "Content-Type": "application/octet-stream" },
          });
        }
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;

      const catalog = await listAvailableRuns();
      const realRuns = catalog.filter((r) => r.kind === "real");
      expect(realRuns).toHaveLength(199);
      const astra = realRuns.find((r) => r.name === "astra-castle-n20-01")!;
      expect(astra.packUrl).toBe("packs/astra-castle-n20-01.epack");

      registerPackedRunUrl("runs/test-pack-01/export", "/packs/test-pack-01.epack");
      const d1 = await loadResearchDay("runs/test-pack-01/export", 1);
      expect(d1.score).toBe(1200);
      expect(d1.messages?.map((m) => m.id)).toEqual(["m1"]);
      const d2 = await loadResearchDay("runs/test-pack-01/export", 2);
      expect(d2.score).toBe(5000);
      expect(d2.messages?.map((m) => m.id)).toEqual(["m1", "m2"]);

      const run = await openCachedRun("runs/test-pack-01/export");
      expect(run.summary).toHaveLength(2);
      expect(run.manifest.score).toBe(5000);
      const snap2 = await run.snapshot(2);
      expect(snap2.score).toBe(5000);

      const hydrated = hydrateCorpusRuns(allCorpusDoc);
      expect(hydrated.filter((r) => r.promptFraming === "contrib")).toHaveLength(50);
    } finally {
      resetRunListCache();
      clearAfterlifeCache();
      clearRunCache();
      globalThis.fetch = origFetch;
    }
  });

  it("computes head-to-head Branch Comparator metrics, default rival selection, and Campaign Chronicle highlights", () => {
    const inputs = toAnalyticsInputs();
    const astra20 = inputs.find((r) => r.name === "astra-castle-n20-01")!;
    expect(astra20).toBeTruthy();

    const rival = findDefaultRivalRun(astra20, inputs);
    expect(rival).toBeTruthy();
    expect(rival!.id).not.toBe(astra20.id);
    expect(rival!.agents).toBe(20);
    expect(rival!.modelName).not.toBe(astra20.modelName);

    const aftMap = new Map<string, BranchAfterlifeSummary>([
      [astra20.name, { lastDay: 400, multToEnd: 2.15, regime: "linear" }],
      [rival!.name, { lastDay: 400, multToEnd: 3.4, regime: "accelerating" }],
    ]);

    const cmp = computeBranchComparison(astra20, rival!, inputs, aftMap);
    expect(cmp.sameTeamSize).toBe(true);
    expect(cmp.sameModel).toBe(false);
    expect(cmp.metrics).toHaveLength(4);
    expect(cmp.metrics[0]!.key).toBe("finalScore");
    expect(cmp.metrics[1]!.key).toBe("perAgent");
    expect(cmp.metrics[2]!.key).toBe("synergySigma");
    expect(cmp.metrics[3]!.key).toBe("afterlifeMult");
    expect(cmp.metrics[3]!.winner).toBe("b");
    expect(cmp.verdict).toMatch(/per-agent yield/i);

    const selfCmp = computeBranchComparison(astra20, astra20, inputs, aftMap);
    expect(selfCmp.verdict).toMatch(/Select a second branch/i);

    const highlights = rankCampaignHighlights(inputs, aftMap);
    expect(highlights.length).toBe(4);
    expect(highlights.map((h) => h.id)).toEqual([
      "record-wealth",
      "best-per-agent",
      "best-synergy",
      "best-afterlife",
    ]);
    expect(highlights[3]!.valueLabel).toBe("3.40×");
  });

  it("computes synced-day branch deltas with plain-English ratio, threshold lead days, tie, code-alone era, and missing-series safety", () => {
    const inputs = toAnalyticsInputs();
    const astra = inputs.find((r) => r.name === "astra-castle-n20-01")!;
    const rival = findDefaultRivalRun(astra, inputs)!;

    const seriesA: BranchDailyPoint[] = [
      { day: 10, score: 8_000 },
      { day: 30, score: 52_000 },
      { day: 60, score: 230_000 },
      { day: 100, score: 1_000_000 },
    ];
    const seriesB: BranchDailyPoint[] = [
      { day: 10, score: 6_000 },
      { day: 44, score: 51_000 },
      { day: 60, score: 100_000 },
      { day: 100, score: 500_000 },
    ];

    const d60 = computeSyncedBranchDelta(astra, seriesA, rival, seriesB, 60);
    expect(d60.leader).toBe("A");
    expect(d60.ratio).toBeCloseTo(2.3, 2);
    expect(d60.headline).toContain("2.30× richer at Day 60");
    expect(d60.headline).toContain("crossed 50k 14 days earlier");
    expect(d60.evidence).toContain("D60 score.A=230000 score.B=100000");

    // Tie handling
    const tie = computeSyncedBranchDelta(
      astra,
      [{ day: 50, score: 100_000 }],
      rival,
      [{ day: 50, score: 100_500 }],
      50,
    );
    expect(tie.leader).toBe("tie");
    expect(tie.headline).toMatch(/tied near/i);

    // Code-alone era (Day 250) using loaded continuation curves
    const d250 = computeSyncedBranchDelta(
      astra,
      seriesA,
      rival,
      seriesB,
      250,
      { lastDay: 400, points: [{ day: 100, score: 1_000_000 }, { day: 250, score: 1_800_000 }] },
      { lastDay: 400, points: [{ day: 100, score: 500_000 }, { day: 250, score: 2_700_000 }] },
    );
    expect(d250.leader).toBe("B");
    expect(d250.headline).toContain("running on code alone");
    expect(d250.headline).toContain("1.50× richer at Day 250");

    // Missing/empty series safety at Day 40
    const missing = computeSyncedBranchDelta(astra, [], rival, [], 40);
    expect(missing.ratio).toBeNull();
    expect(missing.headline).toMatch(/not loaded/i);
    expect(missing.evidence.length).toBeGreaterThan(0);
  });

  it("derives all 4 evidence-backed Discovery Questions with valid explore & compare run references", () => {
    const inputs = toAnalyticsInputs();
    const astra = inputs.find((r) => r.name === "astra-castle-n20-01")!;
    const rival = findDefaultRivalRun(astra, inputs)!;
    const aftMap = new Map<string, BranchAfterlifeSummary>([
      [astra.name, { lastDay: 400, multToEnd: 2.4, regime: "linear" }],
      [rival.name, { lastDay: 145, multToEnd: 1.04, regime: "stalled", stallVerified: true }],
    ]);

    const qs = deriveFourDiscoveryQuestions(inputs, aftMap);
    expect(qs).toHaveLength(4);
    expect(qs.map((q) => q.id)).toEqual([
      "larger-swarm",
      "small-beats-large",
      "after-intelligence",
      "why-economies-stop",
    ]);
    for (const q of qs) {
      expect(q.question.length).toBeGreaterThan(10);
      expect(q.figure.length).toBeGreaterThan(0);
      expect(q.conclusion.length).toBeGreaterThan(15);
      expect(q.evidence.length).toBeGreaterThan(0);
      expect(q.exploreRun.id).toBeTruthy();
      expect(q.comparePair[0].id).toBeTruthy();
      expect(q.comparePair[1].id).toBeTruthy();
    }
    expect(qs[1]!.question).toBe("Can three agents outperform twenty?");
    expect(qs[1]!.exploreRun.agents).toBe(3);
    expect(qs[1]!.comparePair[0].agents).toBe(3);
    expect(qs[1]!.comparePair[1].agents).toBe(20);
    expect(qs[1]!.conclusion).toContain("N=3");
    expect(qs[3]!.figure).toBe("1 stalled");

    // Empty cohort safety
    expect(deriveFourDiscoveryQuestions([])).toEqual([]);
  });
});
