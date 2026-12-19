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

import { useEffect, useMemo, useState } from "preact/hooks";
import type { ModelLabId } from "../brand";
import { CORPUS_FACTS } from "../corpus-facts";
import { LAB_IDENTITIES, LabIcon } from "../ui/lab-brand";
import { RunDiffView } from "./diff/run-diff-view";
import { SeedVarianceView } from "./diff/seed-variance-view";
import { RegimeScatterSvg } from "./figures/regime-scatter-svg";
import { ScalingCurveSvg } from "./figures/scaling-curve-svg";
import { SleepEconomyChart } from "./figures/sleep-economy-chart";
import { ModelCard } from "./model-card";
import {
  MODEL_CARDS_DATA,
  RESEARCH_FIGURES,
  type ModelCardData,
  type ResearchFigureDoor,
} from "./model-cards-data";
import { ModelEvalDrawer } from "./model-eval-drawer";
import { NetworkDivergenceView } from "./network-lens/network-divergence-view";
import { RegimeExplorer } from "./regime-explorer";
import "./research-screen.css";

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
  { id: "regimes", label: "179 regimes" },
  { id: "diff", label: "Trajectory diff" },
  { id: "networks", label: "4-layer networks" },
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
}: ResearchScreenProps) {
  const [activeTab, setActiveTab] = useState<ResearchViewTab>(initialTab);
  const [labFilter, setLabFilter] = useState<ModelLabId | "all">("all");
  const [compareOpen, setCompareOpen] = useState(false);
  const [diffPair, setDiffPair] = useState<{ runA: string; runB: string; seq: number }>({
    runA: "astra-castle-n20-02",
    runB: "astra-castle-n20-01",
    seq: 0,
  });
  const isDark = detectDarkTheme(theme);

  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (compareOpen) {
          setCompareOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, compareOpen]);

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
    <aside class="rs-screen" aria-label="Research">
      <div class="rs-sheet">
        <header class="rs-header">
          <div class="rs-header-copy">
            <h1 class="rs-title">Research</h1>
            <p class="rs-ledger">
              <span>{CORPUS_FACTS.totalCompleteRuns} worlds</span>
              <span aria-hidden="true">·</span>
              <span>{CORPUS_FACTS.totalStandardRuns} standard</span>
              <span aria-hidden="true">·</span>
              <span>{CORPUS_FACTS.totalContribRuns} cooperative</span>
              <span aria-hidden="true">·</span>
              <span>{CORPUS_FACTS.totalContinuations} continuations</span>
              <span aria-hidden="true">·</span>
              <span>{CORPUS_FACTS.labCount} labs</span>
              <span aria-hidden="true">·</span>
              <span>{CORPUS_FACTS.modelCount} models</span>
            </p>
          </div>
          <div class="rs-header-actions">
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
            <ModelEvalDrawer
              theme={theme}
              onOpenRun={handleOpenRun}
              onOpenModelCities={onOpenModelCities}
              onClose={() => setCompareOpen(false)}
            />
          </div>
        )}

        {activeTab === "overview" && (
          <>
            <section class="rs-section" aria-labelledby="rs-figures-heading">
          <div class="rs-section-head">
            <h2 id="rs-figures-heading" class="rs-section-title">
              Seven empirical questions
            </h2>
            <span class="rs-section-meta">Figures 00–06</span>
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
              {visibleModels.length} of {models.length} models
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
                Accelerating ({CORPUS_FACTS.regimes.accelerating})
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--linear" aria-hidden="true" />
                Near-linear ({CORPUS_FACTS.regimes.nearLinear})
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--decel" aria-hidden="true" />
                Decelerating ({CORPUS_FACTS.regimes.decelerating})
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--stall" aria-hidden="true" />
                Stalled ({CORPUS_FACTS.regimes.stalled})
              </span>
              <span class="rs-legend-item">
                <span class="rs-swatch rs-reg--rev" aria-hidden="true" />
                Reversal ({CORPUS_FACTS.regimes.reversal})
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
            <ScalingCurveSvg theme={theme} onOpenRun={handleOpenRun} />
            <RegimeScatterSvg theme={theme} onOpenRun={handleOpenRun} />
            <SleepEconomyChart theme={theme} onOpenRun={handleOpenRun} />
          </div>
        )}

        {activeTab === "regimes" && (
          <div class="rs-module-stack" data-testid="research-tab-regimes">
            <RegimeExplorer theme={theme} onOpenAct2Run={handleOpenAct2} />
          </div>
        )}

        {activeTab === "diff" && (
          <div class="rs-module-stack" data-testid="research-tab-diff">
            <RunDiffView
              key={`${diffPair.runA}:${diffPair.runB}:${diffPair.seq}`}
              initialRunA={diffPair.runA}
              initialRunB={diffPair.runB}
              theme={theme}
              onOpenComparison={handleOpenComparison}
            />
            <SeedVarianceView
              theme={theme}
              onOpenPair={(runA, runB) =>
                setDiffPair((prev) => ({ runA, runB, seq: prev.seq + 1 }))
              }
            />
          </div>
        )}

        {activeTab === "networks" && (
          <div class="rs-module-stack" data-testid="research-tab-networks">
            <NetworkDivergenceView onOpenDayLens={handleOpenDayLens} />
          </div>
        )}
      </div>
    </aside>
  );
}
