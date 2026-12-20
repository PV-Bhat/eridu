/**
 * Project ERiDU — Research Room Screen (`research/research-screen.tsx`, v12.3.0)
 *
 * Right-hand archival sheet covering 62% of viewport width at >= 1100px (full width below),
 * leaving the live dimmed 3D city visible on the left with zero DOM scrim (Blueprint §1.5).
 *
 *   - Section A: The 7 empirical figure questions as clickable door rows opening
 *     `FindingsModal` at chapters 00–06 via `onOpenFigure(chapterIndex)`.
 *   - Section B: 9 grounded Model Cards with lab filter, regime legend, and
 *     `"Open its cities"` triggers calling `onOpenModelCities(modelKey)`.
 */

import { lazy, Suspense } from "preact/compat";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ModelLabId } from "../brand";
import { CORPUS_FACTS } from "../corpus-facts";
import { LAB_IDENTITIES, LabIcon } from "../ui/lab-brand";
import { ModelCard } from "./model-card";
import {
  MODEL_CARDS_DATA,
  RESEARCH_FIGURES,
  type ModelCardData,
  type ResearchFigureDoor,
} from "./model-cards-data";
import "./research-screen.css";

const RunDiffView = lazy(() =>
  import("./diff/run-diff-view").then((m) => ({ default: m.RunDiffView })),
);
const SeedVarianceView = lazy(() =>
  import("./diff/seed-variance-view").then((m) => ({ default: m.SeedVarianceView })),
);
const RegimeScatterSvg = lazy(() =>
  import("./figures/regime-scatter-svg").then((m) => ({ default: m.RegimeScatterSvg })),
);
const ScalingCurveSvg = lazy(() =>
  import("./figures/scaling-curve-svg").then((m) => ({ default: m.ScalingCurveSvg })),
);
const SleepEconomyChart = lazy(() =>
  import("./figures/sleep-economy-chart").then((m) => ({ default: m.SleepEconomyChart })),
);
const ModelEvalDrawer = lazy(() =>
  import("./model-eval-drawer").then((m) => ({ default: m.ModelEvalDrawer })),
);
const NetworkDivergenceView = lazy(() =>
  import("./network-lens/network-divergence-view").then((m) => ({
    default: m.NetworkDivergenceView,
  })),
);
const RegimeExplorer = lazy(() =>
  import("./regime-explorer").then((m) => ({ default: m.RegimeExplorer })),
);

function ResearchLazyFallback({ label }: { label: string }) {
  return (
    <div class="rs-lazy-loading" role="status" aria-live="polite">
      Loading {label}…
    </div>
  );
}

export type ResearchViewTab = "overview" | "figures" | "regimes" | "diff" | "networks";

export interface ResearchScreenProps {
  models?: readonly ModelCardData[];
  figures?: readonly ResearchFigureDoor[];
  theme?: "light" | "dark";
  initialTab?: ResearchViewTab;
  onOpenFigure: (chapterIndex: number) => void;
  onOpenModelCities: (modelKey: string) => void;
  onOpenRun?: (runId: string) => void;
  onOpenAct2Run?: (runId: string, targetDay: number) => void;
  onOpenComparison?: (runA: string, runB: string, day: number) => void;
  onOpenDayLens?: (
    runId: string,
    day: number,
    lens: "agents" | "trade" | "policies",
    seat?: string,
  ) => void;
  onClose?: () => void;
  /** Invoked once on entering Research so the host can frame the left 3D city overview. */
  onResearchEnter?: () => void;
}

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

const RESEARCH_VIEW_TABS: ReadonlyArray<{ id: ResearchViewTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "figures", label: "Interactive figures" },
  { id: "regimes", label: `After the agents leave · ${CORPUS_FACTS.totalContinuations} runs` },
  { id: "diff", label: "Compare two runs" },
  { id: "networks", label: "How agents connect" },
];

export function ResearchScreen({
  models = MODEL_CARDS_DATA,
  figures = RESEARCH_FIGURES,
  theme,
  initialTab = "overview",
  onOpenFigure,
  onOpenModelCities,
  onOpenRun,
  onOpenAct2Run,
  onOpenComparison,
  onOpenDayLens,
  onClose,
  onResearchEnter,
}: ResearchScreenProps) {
  const [activeTab, setActiveTab] = useState<ResearchViewTab>(initialTab);
  const [labFilter, setLabFilter] = useState<ModelLabId | "all">("all");
  const [compareOpen, setCompareOpen] = useState(false);
  const [figureExpanded, setFigureExpanded] = useState(false);
  const [diffPair, setDiffPair] = useState<{ runA: string; runB: string; seq: number }>({
    runA: "astra-castle-n20-02",
    runB: "astra-castle-n20-01",
    seq: 0,
  });
  const isDark = detectDarkTheme(theme);

  const onResearchEnterRef = useRef(onResearchEnter);
  onResearchEnterRef.current = onResearchEnter;
  useEffect(() => {
    onResearchEnterRef.current?.();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (figureExpanded) {
          e.preventDefault();
          setFigureExpanded(false);
          return;
        }
        if (compareOpen) {
          e.preventDefault();
          setCompareOpen(false);
          return;
        }
        if (onClose) {
          e.preventDefault();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, compareOpen, figureExpanded]);

  const handleOpenRun = (runId: string) => {
    onOpenRun?.(runId);
  };

  const handleOpenAct2 = (runId: string, targetDay: number) => {
    if (onOpenAct2Run) {
      onOpenAct2Run(runId, targetDay);
    } else {
      onOpenRun?.(runId);
    }
  };

  const handleOpenComparison = (runA: string, runB: string, day: number) => {
    if (onOpenComparison) {
      onOpenComparison(runA, runB, day);
    } else if (day > 100 && onOpenAct2Run) {
      onOpenAct2Run(runA, day);
    } else {
      onOpenRun?.(runA);
    }
  };

  const handleOpenDayLens = (
    runId: string,
    day: number,
    lens: "agents" | "trade" | "policies",
    seat?: string,
  ) => {
    if (onOpenDayLens) {
      onOpenDayLens(runId, day, lens, seat);
    } else {
      onOpenRun?.(runId);
    }
  };

  const labOptions = useMemo(() => {
    const counts = new Map<ModelLabId, number>();
    for (const m of models) {
      counts.set(m.labId, (counts.get(m.labId) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => (LAB_IDENTITIES[a[0]]?.order ?? 99) - (LAB_IDENTITIES[b[0]]?.order ?? 99))
      .map(([labId, count]) => ({
        labId,
        label: LAB_IDENTITIES[labId]?.shortName ?? labId,
        count,
      }));
  }, [models]);

  const visibleModels = useMemo(
    () => (labFilter === "all" ? models : models.filter((m) => m.labId === labFilter)),
    [models, labFilter],
  );

  return (
    <aside class={"rs-screen" + (figureExpanded ? " is-expanded" : "")} aria-label="Research">
      <div class="rs-sheet">
        <header class="rs-header">
          <div class="rs-header-copy">
            <h1 class="rs-title">Research</h1>
            <p class="rs-ledger">
              <span><span class="rs-mono">{CORPUS_FACTS.totalCompleteRuns}</span> worlds</span>
              <span aria-hidden="true">·</span>
              <span><span class="rs-mono">{CORPUS_FACTS.totalStandardRuns}</span> standard</span>
              <span aria-hidden="true">·</span>
              <span><span class="rs-mono">{CORPUS_FACTS.totalContribRuns}</span> cooperative</span>
              <span aria-hidden="true">·</span>
              <span><span class="rs-mono">{CORPUS_FACTS.totalContinuations}</span> continuations</span>
              <span aria-hidden="true">·</span>
              <span><span class="rs-mono">{CORPUS_FACTS.labCount}</span> labs</span>
              <span aria-hidden="true">·</span>
              <span><span class="rs-mono">{CORPUS_FACTS.modelCount}</span> models</span>
              <span aria-hidden="true">·</span>
              <span title={`Frozen benchmark snapshot ${CORPUS_FACTS.schemaVersion} (${CORPUS_FACTS.frozenAt}). Live local archives may include additional post-freeze or community runs.`}>
                Frozen benchmark (<span class="rs-mono">{CORPUS_FACTS.excludedIncompleteRuns}</span> incomplete excl.)
              </span>
            </p>
          </div>
          <div class="rs-header-actions">
            <button
              type="button"
              class={"rs-compare-btn" + (figureExpanded ? " is-active" : "")}
              aria-pressed={figureExpanded}
              data-testid="research-expand-figure"
              onClick={() => setFigureExpanded((v) => !v)}
            >
              {figureExpanded ? "Restore width" : "Expand figure"}
            </button>
            <button
              type="button"
              class={"rs-compare-btn" + (compareOpen ? " is-active" : "")}
              aria-pressed={compareOpen}
              onClick={() => setCompareOpen((v) => !v)}
            >
              {compareOpen ? "Close comparison" : "Compare models"}
            </button>
            {onClose && (
              <button
                type="button"
                class="rs-close-btn"
                onClick={onClose}
                aria-label="Close Research"
                title="Close Research (Esc)"
              >
                ×
              </button>
            )}
          </div>
        </header>

        <nav class="rs-view-tabs" role="tablist" aria-label="Research views">
          {RESEARCH_VIEW_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              class={"rs-view-tab" + (activeTab === tab.id ? " is-active" : "")}
              data-research-tab={tab.id}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {compareOpen && (
          <div class="rs-drawer-host" data-testid="research-compare-drawer">
            <Suspense fallback={<ResearchLazyFallback label="model comparison" />}>
              <ModelEvalDrawer
                theme={theme}
                onOpenRun={handleOpenRun}
                onOpenModelCities={onOpenModelCities}
                onClose={() => setCompareOpen(false)}
              />
            </Suspense>
          </div>
        )}

        {activeTab === "overview" && (
          <>
            <section class="rs-section" aria-labelledby="rs-figures-heading">
          <div class="rs-section-head">
            <h2 id="rs-figures-heading" class="rs-section-title">
              Seven empirical questions
            </h2>
            <span class="rs-section-meta">
              Figures <span class="rs-mono">00–06</span>
            </span>
          </div>

          <ol class="rs-figure-list">
            {figures.map((fig) => (
              <li key={fig.chapterId} class="rs-figure-item">
                <button
                  type="button"
                  class="rs-figure-row"
                  data-chapter={fig.chapterIndex}
                  onClick={() => onOpenFigure(fig.chapterIndex)}
                >
                  <span class="rs-figure-num">{fig.num}</span>
                  <span class="rs-figure-question">{fig.question}</span>
                  <span class="rs-figure-pop">{fig.populationNote}</span>
                  <span class="rs-figure-arrow" aria-hidden="true">→</span>
                </button>
              </li>
            ))}
          </ol>
        </section>

        <section class="rs-section rs-section--models" aria-labelledby="rs-models-heading">
          <div class="rs-section-head rs-section-head--models">
            <div>
              <h2 id="rs-models-heading" class="rs-section-title">
                Model cards
              </h2>
              <p class="rs-section-note">
                Every metric is computed directly from the {CORPUS_FACTS.totalCompleteRuns}-world corpus. Per-agent retention pairs standard N=20 runs against matched N=1 solo seeds.
              </p>
            </div>
            <span class="rs-section-meta">
              <span class="rs-mono">{visibleModels.length}</span> of <span class="rs-mono">{models.length}</span> models
            </span>
          </div>

          <div class="rs-toolbar">
            <div class="rs-lab-filters" role="tablist" aria-label="Filter models by lab">
              <button
                type="button"
                role="tab"
                aria-selected={labFilter === "all"}
                class={"rs-lab-tab" + (labFilter === "all" ? " is-active" : "")}
                onClick={() => setLabFilter("all")}
              >
                <span>All labs</span>
                <span class="rs-lab-tab-n">{models.length}</span>
              </button>
              {labOptions.map((opt) => (
                <button
                  key={opt.labId}
                  type="button"
                  role="tab"
                  aria-selected={labFilter === opt.labId}
                  class={"rs-lab-tab" + (labFilter === opt.labId ? " is-active" : "")}
                  onClick={() => setLabFilter(opt.labId)}
                >
                  <LabIcon labId={opt.labId} size={13} isDark={isDark} />
                  <span>{opt.label}</span>
                  <span class="rs-lab-tab-n">{opt.count}</span>
                </button>
              ))}
            </div>

            <div class="rs-regime-legend" aria-label="Act II continuation regime legend">
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--accel" aria-hidden="true" />
                Accelerating (<span class="rs-mono">{CORPUS_FACTS.regimes.accelerating}</span>)
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--linear" aria-hidden="true" />
                Near-linear (<span class="rs-mono">{CORPUS_FACTS.regimes.nearLinear}</span>)
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--decel" aria-hidden="true" />
                Decelerating (<span class="rs-mono">{CORPUS_FACTS.regimes.decelerating}</span>)
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--stall" aria-hidden="true" />
                Stalled (<span class="rs-mono">{CORPUS_FACTS.regimes.stalled}</span>)
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--rev" aria-hidden="true" />
                Reversal (<span class="rs-mono">{CORPUS_FACTS.regimes.reversal}</span>)
              </span>
            </div>
          </div>

          <div class="rs-cards-grid">
            {visibleModels.map((card) => (
              <ModelCard
                key={card.modelKey}
                card={card}
                isDark={isDark}
                onOpenModelCities={onOpenModelCities}
                onOpenRun={onOpenRun}
              />
            ))}
          </div>
        </section>
          </>
        )}

        {activeTab === "figures" && (
          <div class="rs-module-stack" data-testid="research-tab-figures">
            <Suspense fallback={<ResearchLazyFallback label="scaling curve" />}>
              <ScalingCurveSvg
                theme={theme}
                expanded={figureExpanded}
                onToggleExpand={() => setFigureExpanded((v) => !v)}
                onOpenRun={handleOpenRun}
              />
            </Suspense>
            <Suspense fallback={<ResearchLazyFallback label="regime scatter" />}>
              <RegimeScatterSvg
                theme={theme}
                expanded={figureExpanded}
                onToggleExpand={() => setFigureExpanded((v) => !v)}
                onOpenRun={handleOpenRun}
              />
            </Suspense>
            <Suspense fallback={<ResearchLazyFallback label="sleep economy figure" />}>
              <SleepEconomyChart
                theme={theme}
                expanded={figureExpanded}
                onToggleExpand={() => setFigureExpanded((v) => !v)}
                onOpenRun={handleOpenRun}
              />
            </Suspense>
          </div>
        )}

        {activeTab === "regimes" && (
          <div class="rs-module-stack" data-testid="research-tab-regimes">
            <Suspense fallback={<ResearchLazyFallback label="regime explorer" />}>
              <RegimeExplorer theme={theme} onOpenAct2Run={handleOpenAct2} />
            </Suspense>
          </div>
        )}

        {activeTab === "diff" && (
          <div class="rs-module-stack" data-testid="research-tab-diff">
            <Suspense fallback={<ResearchLazyFallback label="trajectory diff" />}>
              <RunDiffView
                key={`${diffPair.runA}:${diffPair.runB}:${diffPair.seq}`}
                initialRunA={diffPair.runA}
                initialRunB={diffPair.runB}
                theme={theme}
                onOpenComparison={handleOpenComparison}
              />
            </Suspense>
            <Suspense fallback={<ResearchLazyFallback label="seed variance matrix" />}>
              <SeedVarianceView
                theme={theme}
                onOpenPair={(runA, runB) =>
                  setDiffPair((prev) => ({ runA, runB, seq: prev.seq + 1 }))
                }
              />
            </Suspense>
          </div>
        )}

        {activeTab === "networks" && (
          <div class="rs-module-stack" data-testid="research-tab-networks">
            <Suspense fallback={<ResearchLazyFallback label="network divergence" />}>
              <NetworkDivergenceView onOpenDayLens={handleOpenDayLens} />
            </Suspense>
          </div>
        )}
      </div>
    </aside>
  );
}

export default ResearchScreen;
