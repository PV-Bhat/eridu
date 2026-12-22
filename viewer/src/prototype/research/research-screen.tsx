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
import { ScreenIcon } from "../assets/icons";
import type { ModelLabId } from "../brand";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  FEATURE,
  OPEN_ERIDU_IDENTITY,
  SOLO_EQUIVALENT_N20,
} from "../platform/platform-manifest";
import { LAB_IDENTITIES, LabIcon, resolveModelChartStyle } from "../ui/lab-brand";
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
  focusFigure?: number | null;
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
  onWatchEpisode?: () => void;
  onOpenLanding?: () => void;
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
  focusFigure = null,
  onOpenFigure,
  onOpenModelCities,
  onOpenRun,
  onOpenAct2Run,
  onOpenComparison,
  onOpenDayLens,
  onWatchEpisode,
  onOpenLanding,
  onClose,
  onResearchEnter,
}: ResearchScreenProps) {
  const [activeTab, setActiveTab] = useState<ResearchViewTab>(
    focusFigure != null ? "figures" : initialTab,
  );
  const [labFilter, setLabFilter] = useState<ModelLabId | "all">("all");
  const [compareOpen, setCompareOpen] = useState(false);
  const [figureExpanded, setFigureExpanded] = useState(false);
  const [diffPair, setDiffPair] = useState<{ runA: string; runB: string; seq: number }>({
    runA: "astra-castle-n20-02",
    runB: "astra-castle-n20-01",
    seq: 0,
  });
  const dataSectionRef = useRef<HTMLDivElement | null>(null);
  const isDark = detectDarkTheme(theme);

  const onResearchEnterRef = useRef(onResearchEnter);
  onResearchEnterRef.current = onResearchEnter;
  useEffect(() => {
    onResearchEnterRef.current?.();
  }, []);

  useEffect(() => {
    if (focusFigure == null) return;
    setActiveTab("figures");
    const timer = window.setTimeout(() => {
      const targetAnchor =
        focusFigure === 1 || focusFigure === 2
          ? "scaling"
          : focusFigure === 4 || focusFigure === 5
            ? "regimes"
            : focusFigure === 6
              ? "sleep"
              : null;
      const el = targetAnchor
        ? document.querySelector<HTMLElement>(`[data-rs-figure-slot="${targetAnchor}"]`)
        : null;
      (el ?? dataSectionRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusFigure]);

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

  const handleWatchEpisode = () => {
    if (onWatchEpisode) {
      onWatchEpisode();
    } else {
      onOpenRun?.(FEATURE.run);
    }
  };

  return (
    <aside class={"rs-screen" + (figureExpanded ? " is-expanded" : "")} aria-label="Findings">
      <div class="rs-sheet">
        <header class="rs-header">
          <div class="rs-header-copy">
            <div class="rs-title-row">
              <h1 class="rs-title">Findings</h1>
              {onOpenLanding && (
                <button
                  type="button"
                  class="rs-home-link"
                  onClick={onOpenLanding}
                  title="Return to Open ERiDU overview"
                >
                  Open ERiDU home
                </button>
              )}
            </div>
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
                aria-label="Close Findings"
                title="Close Findings (Esc)"
              >
                ×
              </button>
            )}
          </div>
        </header>

        {/* ── North Star Strip: Headline + Clickable 5-Bar Chart + Watch Episode 1 ── */}
        <section class="rs-northstar" aria-label="Benchmark North Star">
          <div class="rs-northstar-top">
            <div class="rs-northstar-copy">
              <h2 class="rs-northstar-headline">{OPEN_ERIDU_IDENTITY.coreStatement}</h2>
              <p class="rs-northstar-sub">
                Teamwork score at 20 agents (standard instructions; perfect team ={" "}
                <span class="rs-mono">20</span>). This measures teamwork, not wealth: Astra built
                the richest city. Only 5 of 9 models have solo baselines.
              </p>
            </div>
            <button
              type="button"
              class="rs-watch-cta"
              onClick={handleWatchEpisode}
              title={`Watch Episode 1: ${FEATURE.title} (${FEATURE.facts})`}
            >
              <ScreenIcon screen="watch" size={16} />
              <span>Watch Episode 1</span>
            </button>
          </div>

          <div class="rs-solo-bars" role="group" aria-label="Solo-equivalent N equals 20 benchmark">
            {SOLO_EQUIVALENT_N20.map((bar) => {
              const pct = Math.max(4, Math.min(100, (bar.score / bar.maxScore) * 100));
              const barColor = resolveModelChartStyle(bar.modelName, bar.labId, isDark).color;
              return (
                <button
                  key={bar.id}
                  type="button"
                  class="rs-solo-row"
                  data-run-id={bar.runId}
                  onClick={() => handleOpenRun(bar.runId)}
                  title={`Open ${bar.modelName} (${bar.runId}) in Project ERiDU`}
                >
                  <span class="rs-solo-model">
                    <span class="rs-solo-logo" aria-hidden="true">
                      <LabIcon labId={bar.labId} size={14} isDark={isDark} />
                    </span>
                    <span class="rs-solo-name-wrap">
                      <span class="rs-solo-name">{bar.modelName}</span>
                      {bar.note && <span class="rs-solo-note">{bar.note}</span>}
                    </span>
                  </span>
                  <span class="rs-solo-track" aria-hidden="true">
                    <span
                      class="rs-solo-fill"
                      style={{ width: `${pct.toFixed(1)}%`, backgroundColor: barColor }}
                    />
                  </span>
                  <span class="rs-solo-val rs-mono">{bar.score.toFixed(1)}</span>
                </button>
              );
            })}
          </div>

          <p class="rs-epistemic-note">
            Exploratory benchmark: most standard multi-agent cells use k=2 matched seeds vs k=10
            solo. These averages are means. On medians, GPT-6.2 Sol passes parity at all five team
            sizes. Nine individual standard runs beat parity (including two 20-agent Hydrogen cities
            at 21.2 and 22.0), and cooperative framing (n=50) pushes Hydrogen past 1.0x in single
            runs, while 0 of 25 standard team-size means reach parity. Evolved strategies are
            excluded from blind frontier curves.
          </p>
        </section>

        {/* ── Four Bite-Sized Finding Cards ── */}
        <section class="rs-takeaways" aria-label="Key findings">
          <div class="rs-findings-grid">
            <article class="rs-finding-card">
              <div class="rs-finding-stat rs-mono">2.64M vs 1.80M</div>
              <h3 class="rs-finding-title">Best soloist is not the best teammate</h3>
              <p class="rs-finding-desc">
                GPT-6.2 Astra averages 2.64M solo (n=10), yet its two 10-agent cities averaged 1.80M total.
              </p>
              <button
                type="button"
                class="rs-finding-link"
                onClick={() => handleOpenRun("astra-castle-n10-01")}
              >
                See it in the city →
              </button>
            </article>

            <article class="rs-finding-card">
              <div class="rs-finding-stat rs-mono">12 of 179 · 189.3x peak</div>
              <h3 class="rs-finding-title">12 of 179 sped up with zero AI</h3>
              <p class="rs-finding-desc">
                All 12 accelerating continuations are Astra or Sol, peaking at 189.3x on astra-castle-n3-02.
              </p>
              <button
                type="button"
                class="rs-finding-link"
                onClick={() => handleOpenAct2("astra-castle-n3-02", 400)}
              >
                See it in the city →
              </button>
            </article>

            <article class="rs-finding-card">
              <div class="rs-finding-stat rs-mono">Day 167 · 851.68M vs 519M</div>
              <h3 class="rs-finding-title">The city that was behind won</h3>
              <p class="rs-finding-desc">
                astra-castle-n20-02 trailed by 2.7M on Day 100, overtook on Day 167, and finished 64% ahead.
              </p>
              <button
                type="button"
                class="rs-finding-link"
                onClick={() => handleOpenAct2("astra-castle-n20-02", 167)}
              >
                See it in the city →
              </button>
            </article>

            <article class="rs-finding-card">
              <div class="rs-finding-stat rs-mono">0 / 3,244 · 92.9% mismatch</div>
              <h3 class="rs-finding-title">0 of 3,244 unprompted code imports</h3>
              <p class="rs-finding-desc">
                Zero foreign policy imports across 147 unguided runs, and 92.9% Talk #1 ≠ Auto-trade #1 across 99 active run-days.
              </p>
              <button
                type="button"
                class="rs-finding-link"
                onClick={() => handleOpenDayLens("astra-castle-n20-02", 13, "trade")}
              >
                See it in the city →
              </button>
            </article>
          </div>
        </section>

        <div ref={dataSectionRef} class="rs-all-data-head">
          <h2 class="rs-all-data-title">All the data</h2>
        </div>

        <nav class="rs-view-tabs" role="tablist" aria-label="Findings data views">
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
              <span class="rs-legend-item" data-regime="accelerating">
                <span class="rs-swatch rs-reg--accel" aria-hidden="true" />
                Speeding up (<span class="rs-mono">{CORPUS_FACTS.regimes.accelerating}</span>)
              </span>
              <span class="rs-legend-item" data-regime="linear">
                <span class="rs-swatch rs-reg--linear" aria-hidden="true" />
                Steady growth (<span class="rs-mono">{CORPUS_FACTS.regimes.nearLinear}</span>)
              </span>
              <span class="rs-legend-item" data-regime="decelerating">
                <span class="rs-swatch rs-reg--decel" aria-hidden="true" />
                Slowing down (<span class="rs-mono">{CORPUS_FACTS.regimes.decelerating}</span>)
              </span>
              <span class="rs-legend-item" data-regime="stalled">
                <span class="rs-swatch rs-reg--stall" aria-hidden="true" />
                Flatlined (<span class="rs-mono">{CORPUS_FACTS.regimes.stalled}</span>)
              </span>
              <span class="rs-legend-item" data-regime="reversal">
                <span class="rs-swatch rs-reg--rev" aria-hidden="true" />
                Went backwards (<span class="rs-mono">{CORPUS_FACTS.regimes.reversal}</span>)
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
            <div data-rs-figure-slot="scaling">
              <Suspense fallback={<ResearchLazyFallback label="scaling curve" />}>
                <ScalingCurveSvg
                  theme={theme}
                  expanded={figureExpanded}
                  onToggleExpand={() => setFigureExpanded((v) => !v)}
                  onOpenRun={handleOpenRun}
                />
              </Suspense>
            </div>
            <div data-rs-figure-slot="regimes">
              <Suspense fallback={<ResearchLazyFallback label="regime scatter" />}>
                <RegimeScatterSvg
                  theme={theme}
                  expanded={figureExpanded}
                  onToggleExpand={() => setFigureExpanded((v) => !v)}
                  onOpenRun={handleOpenRun}
                />
              </Suspense>
            </div>
            <div data-rs-figure-slot="sleep">
              <Suspense fallback={<ResearchLazyFallback label="sleep economy figure" />}>
                <SleepEconomyChart
                  theme={theme}
                  expanded={figureExpanded}
                  onToggleExpand={() => setFigureExpanded((v) => !v)}
                  onOpenRun={handleOpenRun}
                />
              </Suspense>
            </div>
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
