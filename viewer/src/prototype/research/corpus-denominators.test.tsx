import { describe, expect, it } from "vitest";
import corpusJson from "../../../public/corpus/eridu-all-runs-corpus.json";
import {
  CORPUS_FACTS,
  computeCorpusFacts,
  describeLiveCatalogScope,
  type CorpusDocumentLike,
} from "../corpus-facts";
import { PLATFORM_CORPUS_MANIFEST } from "../platform/platform-manifest";
import { LAYER_DIVERGENCE_STATS } from "./figures/layer-divergence-card";
import { MODEL_CARDS_DATA, RESEARCH_FIGURES } from "./model-cards-data";
import { buildRegimeEntries } from "./regime-explorer";

async function readLocalText(relPath: string): Promise<string> {
  const fsId = "node:fs";
  const fs = (await import(/* @vite-ignore */ fsId)) as { readFileSync(url: URL, enc: string): string };
  return fs.readFileSync(new URL(relPath, import.meta.url), "utf8");
}

const findingsModalRaw = await readLocalText("../findings-modal.tsx");
const findingsModalCssRaw = await readLocalText("../findings-modal.css");
const researchScreenRaw = await readLocalText("./research-screen.tsx");
const runSelectorModalRaw = await readLocalText("../ui/run-selector-modal.tsx");

describe("Unified corpus denominators & Figure 02 epistemic honesty", () => {
  it("locks every CORPUS_FACTS cohort field 1:1 against eridu-all-runs-corpus.json", () => {
    const computed = computeCorpusFacts(corpusJson as unknown as CorpusDocumentLike);
    expect(computed).toEqual(CORPUS_FACTS);

    // Arithmetic closure across every cohort partition
    expect(CORPUS_FACTS.totalStandardRuns + CORPUS_FACTS.totalContribRuns).toBe(
      CORPUS_FACTS.totalCompleteRuns,
    );
    expect(
      CORPUS_FACTS.primaryPlottedContinuations + CORPUS_FACTS.nonPlottedContinuations,
    ).toBe(CORPUS_FACTS.totalContinuations);
    expect(
      CORPUS_FACTS.regimes.accelerating +
        CORPUS_FACTS.regimes.nearLinear +
        CORPUS_FACTS.regimes.decelerating,
    ).toBe(CORPUS_FACTS.primaryPlottedContinuations);
    expect(CORPUS_FACTS.regimes.stalled + CORPUS_FACTS.regimes.reversal).toBe(
      CORPUS_FACTS.nonPlottedContinuations,
    );
    expect(CORPUS_FACTS.totalCompleteRuns + CORPUS_FACTS.excludedIncompleteRuns).toBe(
      CORPUS_FACTS.totalArchiveEntriesAtFreeze,
    );

    const ruleSum = Object.values(CORPUS_FACTS.ruleCohortCounts).reduce((a, b) => a + b, 0);
    expect(ruleSum).toBe(CORPUS_FACTS.totalCompleteRuns);
    expect(Object.keys(CORPUS_FACTS.ruleCohortCounts)).toHaveLength(
      CORPUS_FACTS.ruleCohortCount,
    );
  });

  it("reconciles PLATFORM_CORPUS_MANIFEST, MODEL_CARDS_DATA, RESEARCH_FIGURES, RegimeExplorer, and LayerDivergenceCard with CORPUS_FACTS", () => {
    // Platform manifest
    expect(PLATFORM_CORPUS_MANIFEST.schemaVersion).toBe(CORPUS_FACTS.schemaVersion);
    expect(PLATFORM_CORPUS_MANIFEST.frozenAt).toBe(CORPUS_FACTS.frozenAt);
    expect(PLATFORM_CORPUS_MANIFEST.completeWorlds).toBe(CORPUS_FACTS.totalCompleteRuns);
    expect(PLATFORM_CORPUS_MANIFEST.standardRuns).toBe(CORPUS_FACTS.totalStandardRuns);
    expect(PLATFORM_CORPUS_MANIFEST.cooperativeRuns).toBe(CORPUS_FACTS.totalContribRuns);
    expect(PLATFORM_CORPUS_MANIFEST.continuations).toBe(CORPUS_FACTS.totalContinuations);
    expect(PLATFORM_CORPUS_MANIFEST.plottedContinuations).toBe(
      CORPUS_FACTS.primaryPlottedContinuations,
    );
    expect(PLATFORM_CORPUS_MANIFEST.nonPlottedContinuations).toBe(
      CORPUS_FACTS.nonPlottedContinuations,
    );
    expect(PLATFORM_CORPUS_MANIFEST.excludedIncompleteRuns).toBe(
      CORPUS_FACTS.excludedIncompleteRuns,
    );
    expect(PLATFORM_CORPUS_MANIFEST.ruleCohortCount).toBe(CORPUS_FACTS.ruleCohortCount);
    expect(PLATFORM_CORPUS_MANIFEST.soloControlModels).toBe(CORPUS_FACTS.soloControlModelCount);
    expect(PLATFORM_CORPUS_MANIFEST.largeNetworkRunsAudited).toBe(
      CORPUS_FACTS.largeNetworkRunsAudited,
    );
    expect(PLATFORM_CORPUS_MANIFEST.models).toBe(CORPUS_FACTS.modelCount);
    expect(PLATFORM_CORPUS_MANIFEST.labs).toBe(CORPUS_FACTS.labCount);
    expect(PLATFORM_CORPUS_MANIFEST.figures).toBe(CORPUS_FACTS.figureCount);

    // Model cards solo-control count & totals
    const soloModels = MODEL_CARDS_DATA.filter((m) => m.n20Retention !== null);
    expect(soloModels).toHaveLength(CORPUS_FACTS.soloControlModelCount);
    expect(MODEL_CARDS_DATA.reduce((s, m) => s + m.runCount, 0)).toBe(
      CORPUS_FACTS.totalCompleteRuns,
    );

    // Research figure doors reference reconciled CORPUS_FACTS figures
    expect(RESEARCH_FIGURES).toHaveLength(CORPUS_FACTS.figureCount);
    expect(RESEARCH_FIGURES[0]?.populationNote).toContain(
      `n=${CORPUS_FACTS.totalCompleteRuns}`,
    );
    expect(RESEARCH_FIGURES[0]?.populationNote).toContain(
      `${CORPUS_FACTS.excludedIncompleteRuns} incomplete excl.`,
    );
    expect(RESEARCH_FIGURES[2]?.populationNote).toContain(
      `n=${CORPUS_FACTS.soloControlModelCount} models`,
    );
    expect(RESEARCH_FIGURES[5]?.populationNote).toContain(
      `${CORPUS_FACTS.primaryPlottedContinuations} plotted + ${CORPUS_FACTS.nonPlottedContinuations} stall/rev`,
    );

    // Regime Explorer & 4-Layer Network Divergence Card
    expect(buildRegimeEntries()).toHaveLength(CORPUS_FACTS.totalContinuations);
    expect(LAYER_DIVERGENCE_STATS.runsAudited).toBe(CORPUS_FACTS.largeNetworkRunsAudited);
  });

  it("distinguishes frozen benchmark, filtered subsets, and live local supersets transparently via describeLiveCatalogScope", () => {
    const frozen = describeLiveCatalogScope({
      catalogAiLabTotal: 199,
      catalogCompleteRuns: 199,
      catalogContinuations: 179,
    });
    expect(frozen.isFrozenBenchmark).toBe(true);
    expect(frozen.postFreezeExtraCompleteRuns).toBe(0);
    expect(frozen.catalogIncompleteRuns).toBe(0);
    expect(frozen.scopeLabel).toBe("Frozen benchmark · n = 199");

    const liveSuperset = describeLiveCatalogScope({
      catalogAiLabTotal: 242,
      catalogCompleteRuns: 235,
      catalogContinuations: 211,
    });
    expect(liveSuperset.isFrozenBenchmark).toBe(false);
    expect(liveSuperset.postFreezeExtraCompleteRuns).toBe(36);
    expect(liveSuperset.catalogIncompleteRuns).toBe(7);
    expect(liveSuperset.scopeLabel).toBe("Live local catalog · n = 235 (benchmark = 199)");

    const filtered = describeLiveCatalogScope({
      catalogAiLabTotal: 42,
      catalogCompleteRuns: 42,
    });
    expect(filtered.isFrozenBenchmark).toBe(false);
    expect(filtered.scopeLabel).toBe("Filtered view · n = 42 of 199 benchmark");
  });

  it("wires CORPUS_FACTS and scope reconciliation across Research, Findings, and Branch Atlas", () => {
    // ResearchScreen tab label pulls dynamically from CORPUS_FACTS
    expect(researchScreenRaw).toContain("`After the agents leave · ${CORPUS_FACTS.totalContinuations} runs`");
    expect(researchScreenRaw).toContain("CORPUS_FACTS.excludedIncompleteRuns");
    expect(researchScreenRaw).not.toMatch(/label:\s*"179 regimes"/);

    // FindingsModal reconciles live local catalog vs frozen benchmark without silently hardcoding 199
    expect(findingsModalRaw).toContain("describeLiveCatalogScope");
    expect(findingsModalRaw).toContain('data-testid="findings-scope-badge"');
    expect(findingsModalRaw).toContain("All Rule Cohorts ({allCompleteCount} complete");
    expect(findingsModalRaw).toContain("positive-gain plotted");
    expect(findingsModalRaw).toContain("CORPUS_FACTS.primaryPlottedContinuations");
    expect(findingsModalRaw).toContain("CORPUS_FACTS.nonPlottedContinuations");
    expect(findingsModalRaw).toContain("CORPUS_FACTS.excludedIncompleteRuns");

    // Branch Atlas explains archive superset alongside frozen benchmark behind "How these are counted"
    expect(runSelectorModalRaw).toContain("How these are counted");
    expect(runSelectorModalRaw).toContain("in the benchmark");
    expect(runSelectorModalRaw).toContain("Frozen benchmark:");
    expect(runSelectorModalRaw).toContain("CORPUS_FACTS.excludedIncompleteRuns");
  });

  it("exposes Figure 02 Estimator sensitivity switch and separates Measured finding from Proposed mechanism to test", () => {
    expect(findingsModalRaw).toContain('data-testid="fig2-estimator-bar"');
    expect(findingsModalRaw).toContain('data-testid="fig2-estimator-switch"');
    expect(findingsModalRaw).toContain('role="radiogroup"');
    expect(findingsModalRaw).toContain('role="radio"');
    expect(findingsModalRaw).toContain("Estimator sensitivity");
    expect(findingsModalRaw).toContain("World-matched mean");
    expect(findingsModalRaw).toContain("Median");
    expect(findingsModalRaw).toContain('data-estimator="matched_mean"');
    expect(findingsModalRaw).toContain('data-estimator="median"');

    // Explicit dynamic live readouts on both estimator buttons (no stale hardcoded 25/25 vs 20/25)
    expect(findingsModalRaw).toContain("fig2MeanData.cellsBelowParity");
    expect(findingsModalRaw).toContain("fig2MedianData.cellsBelowParity");

    // Epistemic separation between Measured finding & Proposed mechanism to test
    expect(findingsModalRaw).toContain('data-testid="fig2-measured-finding"');
    expect(findingsModalRaw).toContain("Measured finding");
    expect(findingsModalRaw).toContain('data-testid="fig2-proposed-mechanism"');
    expect(findingsModalRaw).toContain("Proposed mechanism to test");
    expect(findingsModalRaw).toContain("Hypothesized, not yet causally isolated");

    // Styling adheres to Archival Parchment / Nocturnal Folio tokens (zero retired coral #e8846b)
    expect(findingsModalCssRaw).toContain(".fm-estimator-bar");
    expect(findingsModalCssRaw).toContain(".fm-estimator-switch");
    expect(findingsModalCssRaw).toContain(".fm-science-card.is-measured");
    expect(findingsModalCssRaw).toContain(".fm-science-card.is-hypothesis");
    expect(findingsModalCssRaw).not.toMatch(/#e8846b/i);
    expect(findingsModalRaw).not.toMatch(/#e8846b/i);
    expect(findingsModalRaw).not.toMatch(/\bOpenERiDU\b|\bOpenEridu\b/);
    expect(findingsModalRaw).not.toMatch(/\bdusk\b/i);
  });
});
