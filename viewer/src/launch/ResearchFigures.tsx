/**
 * OpenERiDU — Interactive Frontier-Lab Research Figures (01–04).
 *
 * Dynamically loads `/corpus/eridu-v11-corpus.json` (98 tracked runs, 76 Act II continuations)
 * and `/corpus/eridu-v11-scaling-study.json` (schema v2.0 — 148 standard baseline runs,
 * 77 cooperative contrib runs (4 full-curve families), exact cell means/medians/ranges/seed counts k, paired 5×Solo
 * controls) respecting `import.meta.env.BASE_URL` via `withBase(...)`.
 *
 * Raw S(N) is ALWAYS computed dynamically at render time as `cell.mean / series.n1Mean`.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { fmtStat, type ModelMarkerShape } from "../prototype/brand";
import { Button, Separator, TabsList, TabsTrigger, ToggleGroup, ToggleGroupItem } from "../prototype/ui/primitives";
import { withBase, type AtlasTheme } from "./routing";

export type FigureId = "synergy" | "wealth" | "prompt" | "afterlife";

interface CorpusAfterlife {
  to: number;
  lastDay: number;
  d100Score: number;
  lastScore: number;
  accelRatio: number | null;
  regime: string;
  stallVerified: boolean;
  series: [number, number][];
}

interface CorpusRun {
  name: string;
  model: string;
  raw_model?: string;
  lab: string;
  n: number;
  seed: string;
  days: number;
  committed_days: number;
  score: number;
  rules_sha256: string;
  afterlife?: CorpusAfterlife | null;
}

interface CorpusPayload {
  schemaVersion: number;
  totalCompleteRuns: number;
  totalContinuations: number;
  fullSeriesSha256: string;
  runs: CorpusRun[];
}

interface StudyCell {
  n?: number;
  k: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  runs: string[];
  controlAdjSynergy?: number;
}

interface StandardSynergySeries {
  model: string;
  lab: string;
  n1Mean: number;
  n1Median: number;
  n1Seeds: number;
  pairedFiveSoloVsSharedN5: { seed1: number; seed2: number };
  cells: StudyCell[];
}

interface ContribSynergySeries {
  model: string;
  lab: string;
  n1Mean: number;
  n1Median: number;
  n1Seeds: number;
  cells: StudyCell[];
}

interface PromptFramingSeries {
  model: string;
  lab: string;
  standardCells: (StudyCell | null)[];
  contribCells: (StudyCell | null)[];
}

interface ScalingStudyV2Payload {
  schemaVersion: string;
  provenance: {
    standardBaselineTotalRuns: number;
    trackedCorpusRuns: number;
    trackedCorpusMultiAgentRuns: number;
    trackedCorpusSoloRuns: number;
    trackedCorpusContinuations: number;
    trackedCorpusRulesHashes: Record<string, number>;
    contribCohortCompletedRuns: number;
    foreignLibraryImportsInMultiAgentCorpus: number;
    estimatorNote: string;
    standardCellsBelowParity: number;
    standardCellsTotal: number;
  };
  teamSizes: number[];
  standardSynergy: StandardSynergySeries[];
  contribSynergy: ContribSynergySeries[];
  promptFraming: PromptFramingSeries[];
}

interface ModelVisualStyle {
  light: string;
  dark: string;
  shape: ModelMarkerShape;
  dash: string;
  logoUrl: string;
  monoLogo: boolean;
  labName: string;
  shortName: string;
}

/**
 * Muted Archival Atlas ink palette for both Light Parchment (#faf6ee) and Nocturnal Folio (#1f1b17).
 * Reserves Kiln Vermilion (#994226 / #d47652) strictly for Act II / verified stalls;
 * Claude Opus 5.5 uses muted archival garnet (#8f3b58 / #c97b93).
 */
const MODEL_STYLES: Record<string, ModelVisualStyle> = {
  "GPT-6.2 Astra": {
    light: "#146b53",
    dark: "#5eb890",
    shape: "circle",
    dash: "",
    logoUrl: "/brand/models/openai.svg",
    monoLogo: true,
    labName: "OpenAI",
    shortName: "Astra",
  },
  "GPT-6.2 Sol": {
    light: "#2d6a62",
    dark: "#64a89d",
    shape: "triangle",
    dash: "6 3",
    logoUrl: "/brand/models/openai.svg",
    monoLogo: true,
    labName: "OpenAI",
    shortName: "Sol",
  },
  "GPT-6.1 Terra": {
    light: "#4e6b4f",
    dark: "#829e8d",
    shape: "square",
    dash: "3 3",
    logoUrl: "/brand/models/openai.svg",
    monoLogo: true,
    labName: "OpenAI",
    shortName: "Terra",
  },
  "Gemini 4 Neon": {
    light: "#24476e",
    dark: "#7aa7d9",
    shape: "circle",
    dash: "",
    logoUrl: "/brand/models/gemini-color.svg",
    monoLogo: false,
    labName: "Google DeepMind",
    shortName: "Neon",
  },
  "Gemini 4 Hydrogen": {
    light: "#484587",
    dark: "#9a96d6",
    shape: "diamond",
    dash: "6 3",
    logoUrl: "/brand/models/gemini-color.svg",
    monoLogo: false,
    labName: "Google DeepMind",
    shortName: "Hydrogen",
  },
  "Claude Fable 5.2": {
    light: "#9a6620",
    dark: "#d19a52",
    shape: "triangle",
    dash: "",
    logoUrl: "/brand/models/claude-color.svg",
    monoLogo: false,
    labName: "Anthropic",
    shortName: "Fable 5.2",
  },
  "Claude Opus 5.5": {
    light: "#8f3b58",
    dark: "#c97b93",
    shape: "square",
    dash: "5 3",
    logoUrl: "/brand/models/claude-color.svg",
    monoLogo: false,
    labName: "Anthropic",
    shortName: "Opus 5.5",
  },
  "Inkling 2 Small": {
    light: "#57534e",
    dark: "#c4b8a6",
    shape: "circle",
    dash: "",
    logoUrl: "/brand/models/thinkingmachines.svg",
    monoLogo: true,
    labName: "Thinking Machines",
    shortName: "Inkling 2S",
  },
  "Inkling 2 Mini": {
    light: "#78716c",
    dark: "#9c907f",
    shape: "diamond",
    dash: "4 3",
    logoUrl: "/brand/models/thinkingmachines.svg",
    monoLogo: true,
    labName: "Thinking Machines",
    shortName: "Inkling 2M",
  },
};

function getModelStyle(modelName: string): ModelVisualStyle {
  return (
    MODEL_STYLES[modelName] ?? {
      light: "#574d41",
      dark: "#bfb3a0",
      shape: "circle",
      dash: "",
      logoUrl: "/brand/eridu-sunburst.svg",
      monoLogo: false,
      labName: "OpenERiDU",
      shortName: modelName,
    }
  );
}

function seriesColor(modelName: string, theme: AtlasTheme): string {
  const s = getModelStyle(modelName);
  return theme === "dark" ? s.dark : s.light;
}

/** Colorblind-safe geometric SVG marker (`hollow = true` flags single-seed k=1 cells). */
function MarkerGlyph({
  shape,
  cx,
  cy,
  r = 4.2,
  color,
  hollow = false,
}: {
  shape: ModelMarkerShape;
  cx: number;
  cy: number;
  r?: number;
  color: string;
  hollow?: boolean;
}) {
  const fill = hollow ? "var(--surface)" : color;
  const stroke = color;
  const sw = hollow ? 1.9 : 1.25;
  if (shape === "square") {
    return (
      <rect
        x={cx - r * 0.88}
        y={cy - r * 0.88}
        width={r * 1.76}
        height={r * 1.76}
        fill={fill}
        stroke={stroke}
        stroke-width={sw}
      />
    );
  }
  if (shape === "diamond") {
    const d = r * 1.16;
    return (
      <polygon
        points={`${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`}
        fill={fill}
        stroke={stroke}
        stroke-width={sw}
      />
    );
  }
  if (shape === "triangle") {
    const h = r * 1.15;
    const w = r * 1.12;
    return (
      <polygon
        points={`${cx},${cy - h} ${cx + w},${cy + h * 0.82} ${cx - w},${cy + h * 0.82}`}
        fill={fill}
        stroke={stroke}
        stroke-width={sw}
      />
    );
  }
  return <circle cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} stroke-width={sw} />;
}

/** Greedy non-overlapping vertical placement for right-end line labels. */
function resolveLabelY<T extends { id: string; rawY: number }>(
  items: T[],
  minY: number,
  maxY: number,
  minGap = 15,
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY);
  const placed: { id: string; y: number }[] = [];
  for (const item of sorted) {
    let y = Math.max(minY, Math.min(maxY, item.rawY));
    if (placed.length > 0) {
      const prev = placed[placed.length - 1]!;
      if (y - prev.y < minGap) y = prev.y + minGap;
    }
    placed.push({ id: item.id, y });
  }
  for (let i = placed.length - 1; i >= 0; i--) {
    const cur = placed[i]!;
    if (i === placed.length - 1 && cur.y > maxY) {
      cur.y = maxY;
    } else if (i < placed.length - 1) {
      const next = placed[i + 1]!;
      if (next.y - cur.y < minGap) {
        cur.y = Math.max(minY, next.y - minGap);
      }
    }
  }
  return new Map(placed.map((p) => [p.id, p.y]));
}

function meanOf(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

const FIGURE_TABS: readonly { id: FigureId; num: string; shortLabel: string }[] = [
  { id: "synergy", num: "01", shortLabel: "Synergy S(N)" },
  { id: "wealth", num: "02", shortLabel: "Absolute Wealth" },
  { id: "prompt", num: "03", shortLabel: "Prompt Framing" },
  { id: "afterlife", num: "04", shortLabel: "Machine Afterlife" },
];

interface ReadoutState {
  title: string;
  subtitle?: string;
  rows: { label: string; value: string; color?: string }[];
  actionLabel?: string;
  actionUrl?: string;
}

export interface ResearchFiguresProps {
  theme: AtlasTheme;
  onOpenViewer: (viewerPath: string) => void;
}

export function ResearchFigures({ theme, onOpenViewer }: ResearchFiguresProps) {
  const [activeFig, setActiveFig] = useState<FigureId>("synergy");
  const [corpus, setCorpus] = useState<CorpusPayload | null>(null);
  const [study, setStudy] = useState<ScalingStudyV2Payload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isolatedModel, setIsolatedModel] = useState<string | null>(null);
  const [hoveredModel, setHoveredModel] = useState<string | null>(null);

  // Figure 1 controls (single-denominator V(N)/(N·V(1)) strictly preserved)
  const [fig1Prompt, setFig1Prompt] = useState<"standard" | "contrib">("standard");
  const [fig1Metric, setFig1Metric] = useState<"raw" | "control">("raw");

  // Figure 2 controls
  const [fig2Scale, setFig2Scale] = useState<"log" | "linear">("log");
  const [fig2Metric, setFig2Metric] = useState<"perAgent" | "total">("perAgent");

  // Figure 3 controls
  const [fig3Mode, setFig3Mode] = useState<"multiples" | "ratio">("multiples");

  // Figure 4 controls
  const [fig4Metric, setFig4Metric] = useState<"absolute" | "indexed">("absolute");
  const [fig4Filter, setFig4Filter] = useState<"featured" | "all">("featured");

  // Hover & tap-pinned readout state (supports mouse hover AND mobile tap/keyboard selection)
  const [hoverReadout, setHoverReadout] = useState<ReadoutState | null>(null);
  const [pinnedReadout, setPinnedReadout] = useState<ReadoutState | null>(null);
  const activeReadout = hoverReadout ?? pinnedReadout;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(withBase("/corpus/eridu-v11-corpus.json")).then((r) => {
        if (!r.ok) throw new Error(`Corpus HTTP ${r.status}`);
        return r.json() as Promise<CorpusPayload>;
      }),
      fetch(withBase("/corpus/eridu-v11-scaling-study.json")).then((r) => {
        if (!r.ok) throw new Error(`Scaling study HTTP ${r.status}`);
        return r.json() as Promise<ScalingStudyV2Payload>;
      }),
    ])
      .then(([corpusJson, studyJson]) => {
        if (cancelled) return;
        setCorpus(corpusJson);
        setStudy(studyJson);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setHoverReadout(null);
    setPinnedReadout(null);
    setIsolatedModel(null);
    setHoveredModel(null);
  }, [activeFig]);

  const activeIndex = FIGURE_TABS.findIndex((t) => t.id === activeFig);
  const activeTabMeta = FIGURE_TABS[activeIndex] ?? FIGURE_TABS[0]!;

  const stepFigure = (delta: number) => {
    const nextIdx = (activeIndex + delta + FIGURE_TABS.length) % FIGURE_TABS.length;
    setActiveFig(FIGURE_TABS[nextIdx]!.id);
  };

  const focusModel = hoveredModel ?? isolatedModel;
  const lineOpacity = (modelName: string, baseOpacity = 1) => {
    if (!focusModel) return baseOpacity;
    return focusModel === modelName ? 1 : 0.16;
  };

  // ── Dynamic Editorial Narrative synced to active figure & toggles ──
  const asideCopy = useMemo((): { headline: string; paragraphs: string[]; estimator?: string } => {
    if (activeFig === "synergy") {
      if (fig1Prompt === "standard") {
        return {
          headline: "All 25 standard-prompt mean cells fall below solo parity (20/25 on medians)",
          estimator:
            fig1Metric === "control"
              ? "Estimator: Control-adjusted σ_adj(N) vs StewardCastle ceil(N/3) · k=2 shared vs k=10 solo · N=1–2 monument cap relaxed"
              : "Estimator: Mean per-agent wealth(N) ÷ Solo N=1 mean (20/25 below parity on medians; k=2 shared vs k=10 solo)",
          paragraphs: [
            "Swarm Scaling Synergy S(N) = V(N) / (N · V(1)) compares per-agent output in a team of size N against each model's own 10-seed solo baseline (most multi-agent cells pool k = 2 shared runs; monument contributor thresholds are capped at min(required, N) for N = 1–2). On world-matched means, all 25/25 standard cells fall below 1.00× parity (GPT-6.2 Sol peaks at 0.99× raw / 0.92× control-adj at N=10; Hydrogen at 0.92× / 0.86× at N=5). On medians, 20/25 fall below parity while GPT-6.2 Sol exceeds its solo median at every group size (1.01×–1.46×).",
            "Individual solo capability and collective retention diverge sharply: GPT-6.2 Astra leads solo wealth at 2.64M yet drops to 0.05×–0.26× raw (0.05×–0.24× control-adj) in teams (N=20 is a single-seed hollow marker, k=1). Because solo means can be heavy-tailed, the paired world-matched 5×Solo vs. Shared(N=5) check below confirms 10/10 below parity on identical worlds.",
          ],
        };
      }
      return {
        headline: "Cooperative framing lifts wealth, yet 3 of 4 families still drop sharply by N=20",
        estimator: "Estimator: Cooperative (contrib) mean per-agent wealth(N) ÷ contrib Solo N=1 mean (77 audited runs, 4 full-curve families)",
        paragraphs: [
          "Switching to the cooperative-contribution prompt (contrib) produces one clear empirical exception: Gemini 4 Hydrogen exceeds its modest 17.4k solo baseline at N=5 (1.28×) and N=10 (1.43×) before settling near parity at N=20 (1.04×).",
          "Across the three higher-performing families—Gemini 4 Neon (0.28× at N=20), Claude Fable 5.2 (0.23× at N=20; n=2 solo seeds and k=1 single-seed hollow markers at N=2..20), and Claude Opus 5.5 (0.13× at N=20)—per-agent output still falls 72%–87% below solo.",
        ],
      };
    }

    if (activeFig === "wealth") {
      const scaleDesc =
        fig2Scale === "log"
          ? "Log10 spacing reveals ~330×–1,150× separation across frontier labs at equal team sizes (N=3..20; 66×–206× at N=1..2 where monument contributor rules are relaxed) alongside the steep N=1→2 drop."
          : "Linear scale highlights GPT-6.2 Astra's solo compounding dominance (2.64M/agent) and its N=20 total city wealth (13.8M, single-seed k=1 hollow marker).";
      const metricDesc =
        fig2Metric === "perAgent"
          ? "Per-Agent Wealth shows each model's average output per seat. Most models remain flat or decline from N=3 to N=20, while Astra rises on its single N=20 seed (689k/agent, k=1) yet still sits far below its 2.64M solo average."
          : "Total City Wealth shows aggregate civilization output. Larger teams build larger total cities, yet total output grows sublinearly relative to N isolated solo runs.";
      return {
        headline:
          fig2Metric === "perAgent"
            ? "Three orders of magnitude separate labs—with the sharpest drop from N=1 to N=2"
            : "Total city wealth expands with team size, yet trails N isolated solo runs",
        estimator: "Dotted N=1,2: Audited Solo/N=2 Grid means · Solid N=3..20: Live 98-run corpus means (hollow = k=1)",
        paragraphs: [scaleDesc, metricDesc],
      };
    }

    if (activeFig === "prompt") {
      if (fig3Mode === "multiples") {
        return {
          headline: "Cooperative prompting lifts output across families—but leaves the N=1→2 drop intact",
          estimator: "Dashed: Standard prompt cell means · Solid: Cooperative (contrib) cell means (hollow = k=1)",
          paragraphs: [
            "Replacing individual wealth framing with a cooperative objective lifts multi-agent output across all four families—up to 2.6× for Opus 5.5 at N=20 and 2.4× for Fable 5.2 at N=10—though effects are non-uniform: Gemini 4 Neon dips below Standard at N=5 (25.2k vs 40.7k) and N=10 (39.2k vs 40.8k) before lifting +31% at N=20 (44.8k vs 34.3k).",
            "Even under cooperative framing, Neon, Fable, and Opus still drop ~66%–67% from N=1 to N=2 and 72%–87% by N=20. Whether post-training on executable stigmergic code can tilt the scaling slope itself is the hypothesis under test in Section 4.",
          ],
        };
      }
      return {
        headline: "Prompt uplift reaches 2×–3× on weaker swarms, yet crosses below 1.0× on Neon N=5–10",
        estimator: "Ratio: Cooperative (contrib) cell mean ÷ Standard cell mean (1.0× = parity)",
        paragraphs: [
          "Plotting the exact Cooperative ÷ Standard ratio highlights where incentive framing actually moves the needle. Opus 5.5 gains 1.6×–3.0× across every multi-agent size, and Fable 5.2 lifts 1.71× at N=3 and stays above 2.2× from N=5 to N=20 (k=1 contrib seeds).",
          "Hydrogen gains up to 1.47× at N=10 before converging to 1.03× at N=20, while Neon illustrates prompt sensitivity—gaining at N=1, N=3, and N=20 (+31%) while underperforming Standard at N=5 (0.62×).",
        ],
      };
    }

    // Figure 4: Machine Afterlife
    const viewNote =
      fig4Metric === "absolute"
        ? "Absolute Log10 wealth separates autonomous compounding giants—peaking at 519.5M (astra-castle-n20-01)—from stalled economies frozen near their Day-100 floor."
        : "Indexed growth (× Day 100) normalizes starting scale, revealing astra-castle-n3-02 compounding 189.3× across 300 days with zero LLM inference.";
    const filterNote =
      fig4Filter === "featured"
        ? "Showing representative lab champions alongside the two verified ceiling stalls: terra-castle-02 (Day 126) and neon-castle-n3-01 (Day 163), marked with Kiln Vermilion ×."
        : `Displaying all ${fig4Runs.all.length || 76} audited Act II daily trajectories live from eridu-v11-corpus.json. Select any curve to pin its full Day-100 → Day-400 measurements below.`;
    return {
      headline:
        fig4Metric === "indexed"
          ? "Durable E-10 institutions compound up to 189.3× after every AI is switched off"
          : "Switch off every AI at Day 100: compiled institutions reach 519.5M on 0 LLM calls",
      estimator: "Live daily series from eridu-v11-corpus.json (76 continuations · Days 100 → 400 · 0 LLM calls)",
      paragraphs: [viewNote, filterNote],
    };
  }, [activeFig, fig1Prompt, fig1Metric, fig2Scale, fig2Metric, fig3Mode, fig4Metric, fig4Filter]);

  // ── Figure 2 derived data: N=1,2 Solo Grid + N=3..20 Live Corpus (exact means!) ──
  const fig2Series = useMemo(() => {
    if (!corpus) return [];
    const byModel = new Map<string, Map<number, CorpusRun[]>>();
    for (const run of corpus.runs) {
      if (!byModel.has(run.model)) byModel.set(run.model, new Map());
      const byN = byModel.get(run.model)!;
      if (!byN.has(run.n)) byN.set(run.n, []);
      byN.get(run.n)!.push(run);
    }
    const studyByModel = new Map<string, StandardSynergySeries>();
    for (const s of study?.standardSynergy ?? []) studyByModel.set(s.model, s);

    const orderedModels = [
      "GPT-6.2 Astra",
      "GPT-6.2 Sol",
      "Gemini 4 Neon",
      "Gemini 4 Hydrogen",
      "Claude Fable 5.2",
      "GPT-6.1 Terra",
      "Claude Opus 5.5",
      "Inkling 2 Small",
      "Inkling 2 Mini",
    ];
    const sizes = [1, 2, 3, 5, 10, 20];

    return orderedModels
      .filter((m) => byModel.has(m))
      .map((modelName) => {
        const byN = byModel.get(modelName)!;
        const stSeries = studyByModel.get(modelName);
        const points: {
          n: number;
          value: number;
          k: number;
          minVal: number;
          maxVal: number;
          source: "soloGrid" | "corpus";
          repRunName: string;
        }[] = [];

        for (const n of sizes) {
          const corpusRuns = byN.get(n);
          if (n >= 3 && corpusRuns && corpusRuns.length > 0) {
            const vals = corpusRuns.map((r) => (fig2Metric === "perAgent" ? r.score / Math.max(1, r.n) : r.score));
            const mVal = meanOf(vals);
            const sorted = [...corpusRuns].sort((a, b) => a.score - b.score);
            const rep = sorted[Math.floor(sorted.length / 2)]!;
            points.push({
              n,
              value: mVal,
              k: corpusRuns.length,
              minVal: Math.min(...vals),
              maxVal: Math.max(...vals),
              source: "corpus",
              repRunName: rep.name,
            });
          } else if (n <= 2 && stSeries) {
            const cell = stSeries.cells.find((c) => c.n === n);
            if (cell) {
              const mult = fig2Metric === "perAgent" ? 1 : n;
              points.push({
                n,
                value: cell.mean * mult,
                k: cell.k,
                minVal: cell.min * mult,
                maxVal: cell.max * mult,
                source: corpusRuns && corpusRuns.length > 0 ? "corpus" : "soloGrid",
                repRunName: cell.runs[0] ?? `${modelName}-n${n}`,
              });
            }
          }
        }
        return { modelName, points };
      });
  }, [corpus, study, fig2Metric]);

  // ── Figure 4 derived data (100% live from corpus afterlife.series — all 76 continuations) ──
  const fig4Runs = useMemo(() => {
    if (!corpus) return { all: [], featured: [], stalls: [] as CorpusRun[] };
    const withAfterlife = corpus.runs.filter(
      (r): r is CorpusRun & { afterlife: CorpusAfterlife } =>
        Boolean(r.afterlife && Array.isArray(r.afterlife.series) && r.afterlife.series.length >= 2),
    );
    const stalls = withAfterlife.filter((r) => r.afterlife.stallVerified || r.afterlife.regime === "stalled");

    const featuredNames = new Set<string>(stalls.map((s) => s.name));
    featuredNames.add("astra-castle-n20-01");
    featuredNames.add("astra-castle-n3-02");
    const bestByModel = new Map<string, (typeof withAfterlife)[number]>();
    for (const r of withAfterlife) {
      const prev = bestByModel.get(r.model);
      if (!prev || r.afterlife.lastScore > prev.afterlife.lastScore) {
        bestByModel.set(r.model, r);
      }
    }
    for (const r of bestByModel.values()) featuredNames.add(r.name);

    const featured = withAfterlife
      .filter((r) => featuredNames.has(r.name))
      .sort((a, b) => b.afterlife.lastScore - a.afterlife.lastScore);

    return { all: withAfterlife, featured, stalls };
  }, [corpus]);

  // ── Legend list for the currently active figure ──
  const legendModels = useMemo(() => {
    if (activeFig === "synergy" && study) {
      return fig1Prompt === "standard"
        ? study.standardSynergy.map((r) => r.model)
        : study.contribSynergy.map((r) => r.model);
    }
    if (activeFig === "wealth") return fig2Series.map((s) => s.modelName);
    if (activeFig === "prompt" && study) return study.promptFraming.map((r) => r.model);
    if (activeFig === "afterlife") {
      const seen = new Set<string>();
      for (const r of fig4Runs.featured) seen.add(r.model);
      return Array.from(seen);
    }
    return [];
  }, [activeFig, study, fig1Prompt, fig2Series, fig4Runs]);

  const pinPoint = (model: string, readout: ReadoutState) => {
    setHoveredModel(model);
    setPinnedReadout(readout);
  };

  // ── Figure 1 Renderer: Swarm Scaling Synergy S(N) (Strictly Single-Denominator) ──
  const renderFigure1 = () => {
    if (!study) return null;
    const W = 720;
    const H = 396;
    const pad = { top: 28, right: 148, bottom: 48, left: 56 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const sizes = study.teamSizes;
    const xAt = (n: number) => {
      const idx = sizes.indexOf(n);
      return pad.left + ((idx >= 0 ? idx : 0) / (sizes.length - 1)) * plotW;
    };

    const rows =
      fig1Prompt === "standard"
        ? study.standardSynergy.map((s) => ({
            modelName: s.model,
            n1Mean: s.n1Mean,
            n1Median: s.n1Median,
            points: s.cells.map((c) => {
              const n = c.n ?? 1;
              const rawS = c.mean / s.n1Mean;
              const val = fig1Metric === "control" ? (c.controlAdjSynergy ?? rawS) : rawS;
              return { n, val, rawS, controlS: c.controlAdjSynergy ?? null, cell: c };
            }),
          }))
        : study.contribSynergy.map((s) => ({
            modelName: s.model,
            n1Mean: s.n1Mean,
            n1Median: s.n1Median,
            points: s.cells.map((c) => {
              const n = c.n ?? 1;
              const rawS = c.mean / s.n1Mean;
              return { n, val: rawS, rawS, controlS: null, cell: c };
            }),
          }));

    const maxDataVal = Math.max(1.15, ...rows.flatMap((r) => r.points.map((p) => p.val)));
    const yMax = Math.ceil(maxDataVal * 4) / 4;
    const yAt = (val: number) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;
    const yTicks = [0, 0.25, 0.5, 0.75, 1.0, ...(yMax >= 1.5 ? [1.25, 1.5] : yMax >= 1.25 ? [1.25] : [])];
    const parityY = yAt(1.0);

    const endLabelsRaw = rows.map((r) => {
      const last = r.points[r.points.length - 1]!;
      const st = getModelStyle(r.modelName);
      return {
        id: r.modelName,
        label: `${st.shortName} (${last.val.toFixed(2)}×)`,
        rawY: yAt(last.val),
        color: seriesColor(r.modelName, theme),
      };
    });
    const resolvedY = resolveLabelY(endLabelsRaw, pad.top + 8, pad.top + plotH - 6, 16);

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        class="oe-fig-svg"
        role="img"
        aria-label="Swarm Scaling Synergy S(N) across N=1 to N=20"
        onMouseLeave={() => {
          setHoveredModel(null);
          setHoverReadout(null);
        }}
      >
        <rect
          x={pad.left}
          y={parityY}
          width={plotW}
          height={Math.max(0, pad.top + plotH - parityY)}
          fill="var(--accent-warm)"
          opacity={theme === "dark" ? 0.05 : 0.04}
        />
        <text x={pad.left + 8} y={pad.top + plotH - 10} class="oe-svg-zone-note" fill="var(--accent-warm)">
          SUBLINEAR LOSS ZONE (&lt; 1.00× SOLO PARITY)
        </text>

        {yTicks.map((t) => {
          const y = yAt(t);
          const isParity = Math.abs(t - 1.0) < 1e-6;
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke={isParity ? "var(--foreground)" : "var(--border)"}
                stroke-width={isParity ? 1.4 : 1}
                stroke-dasharray={isParity ? "5 4" : undefined}
                opacity={isParity ? 0.72 : 0.7}
              />
              <text x={pad.left - 8} y={y + 3.5} text-anchor="end" class="oe-svg-tick">
                {t.toFixed(2)}×
              </text>
            </g>
          );
        })}

        <text x={pad.left + 8} y={parityY - 6} class="oe-svg-ref-label">
          1.00× Linear Scaling Parity (mean/agent ÷ solo mean) · Hollow marker = k=1 single seed
        </text>

        <line x1={pad.left} x2={pad.left + plotW} y1={pad.top + plotH} y2={pad.top + plotH} stroke="var(--border-strong)" />
        {sizes.map((n) => (
          <g key={n}>
            <line x1={xAt(n)} x2={xAt(n)} y1={pad.top + plotH} y2={pad.top + plotH + 5} stroke="var(--border-strong)" />
            <text x={xAt(n)} y={pad.top + plotH + 19} text-anchor="middle" class="oe-svg-tick">
              N={n}
            </text>
          </g>
        ))}
        <text x={pad.left + plotW / 2} y={H - 8} text-anchor="middle" class="oe-svg-axis-title">
          Swarm Population Size (N Agents)
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          text-anchor="middle"
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          class="oe-svg-axis-title"
        >
          {fig1Prompt === "standard" && fig1Metric === "control"
            ? "Control-Adjusted Synergy σ_adj(N)"
            : "Swarm Scaling Synergy S(N)"}
        </text>

        {rows.map((r) => {
          const st = getModelStyle(r.modelName);
          const color = seriesColor(r.modelName, theme);
          const pts = r.points.map((p) => `${xAt(p.n)},${yAt(p.val)}`).join(" ");
          return (
            <g key={r.modelName} opacity={lineOpacity(r.modelName, 0.96)}>
              <polyline
                fill="none"
                stroke={color}
                stroke-width={focusModel === r.modelName ? 2.7 : 2.05}
                stroke-dasharray={st.dash || undefined}
                points={pts}
              />
              {r.points.map((p) => {
                const isSingleSeed = p.cell.k === 1;
                const readout: ReadoutState = {
                  title: `${r.modelName} · N = ${p.n}`,
                  subtitle: `${fig1Prompt === "standard" ? "Standard Prompt" : "Cooperative (contrib)"} · k = ${p.cell.k} ${p.cell.k === 1 ? "seed (single)" : "seeds"}`,
                  rows: [
                    {
                      label: fig1Prompt === "standard" && fig1Metric === "control" ? "Control-Adj σ_adj" : "Raw S(N)",
                      value: `${p.val.toFixed(2)}×`,
                      color,
                    },
                    ...(fig1Prompt === "standard" && fig1Metric === "control"
                      ? [{ label: "Raw S(N)", value: `${p.rawS.toFixed(2)}×` }]
                      : []),
                    { label: "Mean / Agent", value: fmtStat(p.cell.mean) },
                    { label: "Solo N=1 Mean", value: fmtStat(r.n1Mean) },
                    ...(p.cell.k >= 2
                      ? [{ label: "Seed Range", value: `${fmtStat(p.cell.min)}–${fmtStat(p.cell.max)}` }]
                      : []),
                  ],
                };
                return (
                  <g
                    key={p.n}
                    tabIndex={0}
                    role="button"
                    aria-label={`${r.modelName} N=${p.n}: ${p.val.toFixed(2)}x, mean ${fmtStat(p.cell.mean)} per agent, k=${p.cell.k}`}
                    style="cursor: pointer"
                    onMouseEnter={() => {
                      setHoveredModel(r.modelName);
                      setHoverReadout(readout);
                    }}
                    onClick={() => pinPoint(r.modelName, readout)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pinPoint(r.modelName, readout);
                      }
                    }}
                  >
                    <circle cx={xAt(p.n)} cy={yAt(p.val)} r="10" fill="transparent" />
                    <MarkerGlyph
                      shape={st.shape}
                      cx={xAt(p.n)}
                      cy={yAt(p.val)}
                      r={4.3}
                      color={color}
                      hollow={isSingleSeed}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

        {endLabelsRaw.map((item) => {
          const y = resolvedY.get(item.id) ?? item.rawY;
          const xEnd = xAt(sizes[sizes.length - 1]!);
          return (
            <g
              key={item.id}
              opacity={lineOpacity(item.id, 1)}
              style="cursor: pointer"
              onMouseEnter={() => setHoveredModel(item.id)}
              onClick={() => setIsolatedModel((cur) => (cur === item.id ? null : item.id))}
            >
              {Math.abs(y - item.rawY) > 3 && (
                <line
                  x1={xEnd + 5}
                  x2={xEnd + 11}
                  y1={item.rawY}
                  y2={y}
                  stroke={item.color}
                  stroke-width="0.9"
                  opacity="0.55"
                />
              )}
              <text x={xEnd + 13} y={y + 3.5} class="oe-svg-end-label" fill={item.color}>
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  // ── Figure 2 Renderer: Absolute Wealth Scaling (N=1,2 Solo Grid + N=3..20 Live Corpus) ──
  const renderFigure2 = () => {
    if (!corpus) return null;
    const W = 720;
    const H = 396;
    const pad = { top: 28, right: 148, bottom: 48, left: 64 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const sizes = [1, 2, 3, 5, 10, 20];
    const xAt = (n: number) => {
      const idx = sizes.indexOf(n);
      return pad.left + ((idx >= 0 ? idx : 0) / (sizes.length - 1)) * plotW;
    };

    const allVals = fig2Series.flatMap((s) => s.points.map((p) => p.value)).filter((v) => v > 0);
    const maxVal = Math.max(10_000, ...allVals);
    const minLog = 2.4;
    const maxLog = Math.ceil(Math.log10(maxVal * 1.35) * 2) / 2;

    const yAt = (v: number) => {
      if (fig2Scale === "log") {
        const lv = Math.log10(Math.max(100, v));
        const frac = (lv - minLog) / Math.max(0.5, maxLog - minLog);
        return pad.top + plotH - Math.max(0, Math.min(1, frac)) * plotH;
      }
      return pad.top + plotH - (Math.max(0, v) / (maxVal * 1.08)) * plotH;
    };

    const yTicks =
      fig2Scale === "log"
        ? [1_000, 10_000, 100_000, 1_000_000, 10_000_000].filter(
            (t) => Math.log10(t) >= minLog && Math.log10(t) <= maxLog,
          )
        : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxVal * f));

    const endLabelsRaw = fig2Series
      .filter((s) => s.points.length > 0)
      .map((s) => {
        const last = s.points[s.points.length - 1]!;
        const st = getModelStyle(s.modelName);
        return {
          id: s.modelName,
          label: `${st.shortName} (${fmtStat(last.value)})`,
          rawY: yAt(last.value),
          endX: xAt(last.n),
          color: seriesColor(s.modelName, theme),
        };
      });
    const resolvedY = resolveLabelY(endLabelsRaw, pad.top + 8, pad.top + plotH - 6, 15);

    // Subtle vertical divider between Solo/N=2 Grid and Tracked Corpus N=3..20
    const splitX = (xAt(2) + xAt(3)) / 2;

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        class="oe-fig-svg"
        role="img"
        aria-label="Absolute Wealth Scaling across 9 frontier models from N=1 to N=20"
        onMouseLeave={() => {
          setHoveredModel(null);
          setHoverReadout(null);
        }}
      >
        <line
          x1={splitX}
          x2={splitX}
          y1={pad.top + 16}
          y2={pad.top + plotH}
          stroke="var(--border-strong)"
          stroke-width="1"
          stroke-dasharray="2 3"
          opacity="0.7"
        />
        <text x={(pad.left + splitX) / 2} y={pad.top + 10} text-anchor="middle" class="oe-svg-note">
          N=1,2 Solo Grid
        </text>
        <text x={(splitX + pad.left + plotW) / 2} y={pad.top + 10} text-anchor="middle" class="oe-svg-note">
          N=3..20 Tracked Corpus (98 Runs) · Hollow = k=1 single seed
        </text>

        {yTicks.map((t) => {
          const y = yAt(t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={pad.left + plotW} y1={y} y2={y} stroke="var(--border)" stroke-width="1" opacity="0.7" />
              <text x={pad.left - 8} y={y + 3.5} text-anchor="end" class="oe-svg-tick">
                {fmtStat(t)}
              </text>
            </g>
          );
        })}

        <line x1={pad.left} x2={pad.left + plotW} y1={pad.top + plotH} y2={pad.top + plotH} stroke="var(--border-strong)" />
        {sizes.map((n) => (
          <g key={n}>
            <line x1={xAt(n)} x2={xAt(n)} y1={pad.top + plotH} y2={pad.top + plotH + 5} stroke="var(--border-strong)" />
            <text x={xAt(n)} y={pad.top + plotH + 19} text-anchor="middle" class="oe-svg-tick">
              N={n}
            </text>
          </g>
        ))}

        <text x={pad.left + plotW / 2} y={H - 8} text-anchor="middle" class="oe-svg-axis-title">
          Swarm Population Size (N Agents · 148 Standard Baseline Runs)
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          text-anchor="middle"
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          class="oe-svg-axis-title"
        >
          {fig2Metric === "perAgent" ? "Day-100 Mean Wealth / Agent" : "Day-100 Mean Total Wealth"} (
          {fig2Scale === "log" ? "Log10" : "Linear"})
        </text>

        {fig2Series.map((s) => {
          const st = getModelStyle(s.modelName);
          const color = seriesColor(s.modelName, theme);
          const op = lineOpacity(s.modelName, 0.94);

          const soloPts = s.points.filter((p) => p.n <= 3);
          const corpusPts = s.points.filter((p) => p.n >= 3);

          return (
            <g key={s.modelName} opacity={op}>
              {/* Dotted connector from N=1 -> N=2 -> N=3 (Solo/N=2 Grid bridge) */}
              {soloPts.length >= 2 && soloPts[0]!.n <= 2 && (
                <polyline
                  fill="none"
                  stroke={color}
                  stroke-width={focusModel === s.modelName ? 2.1 : 1.55}
                  stroke-dasharray="3 3"
                  opacity="0.72"
                  points={soloPts.map((p) => `${xAt(p.n)},${yAt(p.value)}`).join(" ")}
                />
              )}
              {/* Solid/family line across N=3..20 tracked corpus */}
              {corpusPts.length >= 2 && (
                <polyline
                  fill="none"
                  stroke={color}
                  stroke-width={focusModel === s.modelName ? 2.6 : 1.95}
                  stroke-dasharray={st.dash || undefined}
                  points={corpusPts.map((p) => `${xAt(p.n)},${yAt(p.value)}`).join(" ")}
                />
              )}
              {s.points.map((p) => {
                const archiveUrl = "/viewer?findings=1";
                const readout: ReadoutState = {
                  title: `${s.modelName} · N = ${p.n}`,
                  subtitle: `${st.labName} · ${p.source === "soloGrid" ? "Solo/N=2 Grid" : "Tracked Corpus"} · k = ${p.k}`,
                  rows: [
                    {
                      label: fig2Metric === "perAgent" ? "Mean / Agent" : "Mean Total",
                      value: fmtStat(p.value),
                      color,
                    },
                    ...(p.k >= 2 ? [{ label: "Range", value: `${fmtStat(p.minVal)}–${fmtStat(p.maxVal)}` }] : []),
                    { label: "Representative", value: p.repRunName },
                  ],
                  actionLabel: "Browse full Corpus Archive →",
                  actionUrl: archiveUrl,
                };
                return (
                  <g
                    key={p.n}
                    tabIndex={0}
                    role="button"
                    aria-label={`${s.modelName} N=${p.n}: ${fmtStat(p.value)}, k=${p.k}`}
                    style="cursor: pointer"
                    onMouseEnter={() => {
                      setHoveredModel(s.modelName);
                      setHoverReadout(readout);
                    }}
                    onClick={() => pinPoint(s.modelName, readout)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pinPoint(s.modelName, readout);
                      }
                    }}
                  >
                    <circle cx={xAt(p.n)} cy={yAt(p.value)} r="10" fill="transparent" />
                    <MarkerGlyph
                      shape={st.shape}
                      cx={xAt(p.n)}
                      cy={yAt(p.value)}
                      r={4.2}
                      color={color}
                      hollow={p.k === 1}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

        {endLabelsRaw.map((item) => {
          const y = resolvedY.get(item.id) ?? item.rawY;
          const xRight = pad.left + plotW;
          return (
            <g
              key={item.id}
              opacity={lineOpacity(item.id, 1)}
              style="cursor: pointer"
              onMouseEnter={() => setHoveredModel(item.id)}
              onClick={() => setIsolatedModel((cur) => (cur === item.id ? null : item.id))}
            >
              <line
                x1={item.endX + 5}
                x2={xRight + 10}
                y1={item.rawY}
                y2={y}
                stroke={item.color}
                stroke-width="0.85"
                opacity="0.45"
              />
              <text x={xRight + 13} y={y + 3.5} class="oe-svg-end-label" fill={item.color}>
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  // ── Figure 3 Renderer: Prompt Framing Uplift (Standard vs Cooperative contrib) ──
  const renderFigure3 = () => {
    if (!study) return null;
    const sizes = study.teamSizes;

    if (fig3Mode === "multiples") {
      return (
        <div
          class="oe-fig3-grid"
          onMouseLeave={() => {
            setHoveredModel(null);
            setHoverReadout(null);
          }}
        >
          {study.promptFraming.map((fam) => {
            const st = getModelStyle(fam.model);
            const color = seriesColor(fam.model, theme);
            const W = 340;
            const H = 186;
            const pad = { top: 14, right: 20, bottom: 28, left: 46 };
            const pW = W - pad.left - pad.right;
            const pH = H - pad.top - pad.bottom;
            const vals = [
              ...fam.standardCells.filter((c): c is StudyCell => c !== null).map((c) => c.mean),
              ...fam.contribCells.filter((c): c is StudyCell => c !== null).map((c) => c.mean),
            ];
            const yMax = Math.max(1000, ...vals) * 1.12;
            const xAt = (i: number) => pad.left + (i / (sizes.length - 1)) * pW;
            const yAt = (v: number) => pad.top + pH - (v / yMax) * pH;
            const stdPts = fam.standardCells
              .map((c, i) => (c !== null ? `${xAt(i)},${yAt(c.mean)}` : null))
              .filter(Boolean)
              .join(" ");
            const conPts = fam.contribCells
              .map((c, i) => (c !== null ? `${xAt(i)},${yAt(c.mean)}` : null))
              .filter(Boolean)
              .join(" ");

            // Dynamically compute accurate sub-caption from exact cell means
            const cN1 = fam.contribCells[0]?.mean ?? null;
            const cN20 = fam.contribCells[5]?.mean ?? null;
            const sN20 = fam.standardCells[5]?.mean ?? null;
            const cN10 = fam.contribCells[4]?.mean ?? null;
            const sN10 = fam.standardCells[4]?.mean ?? null;
            let subCaption = "";
            if (fam.model === "Gemini 4 Neon" && cN20 && sN20 && cN1) {
              const liftPct = Math.round(((cN20 - sN20) / sN20) * 100);
              const dropPct = Math.round((1 - cN20 / cN1) * 100);
              subCaption = `+${liftPct}% at N=20 (dips at N=5,10) · −${dropPct}% vs solo`;
            } else if (fam.model === "Gemini 4 Hydrogen" && cN10 && sN10) {
              const liftPct = Math.round(((cN10 - sN10) / sN10) * 100);
              subCaption = `+${liftPct}% at N=10 (${fmtStat(cN10)} vs ${fmtStat(sN10)}) · 1.43× solo`;
            } else if (fam.model === "Claude Fable 5.2" && cN10 && sN10 && cN1 && cN20) {
              const ratio = (cN10 / sN10).toFixed(1);
              const dropPct = Math.round((1 - cN20 / cN1) * 100);
              subCaption = `${ratio}× at N=10 (k=1 contrib) · −${dropPct}% vs solo`;
            } else if (cN20 && sN20 && cN1) {
              const ratio = (cN20 / sN20).toFixed(1);
              const dropPct = Math.round((1 - cN20 / cN1) * 100);
              subCaption = `${ratio}× at N=20 (${fmtStat(cN20)} vs ${fmtStat(sN20)}) · −${dropPct}% vs solo`;
            }

            return (
              <div
                key={fam.model}
                class={`oe-fig3-panel${focusModel && focusModel !== fam.model ? " is-dim" : ""}`}
                onMouseEnter={() => setHoveredModel(fam.model)}
              >
                <div class="oe-fig3-panel-head">
                  <span class="oe-fig3-panel-title">
                    <img
                      src={withBase(st.logoUrl)}
                      alt=""
                      class={`oe-lab-ico${st.monoLogo ? " is-mono" : ""}`}
                      width="13"
                      height="13"
                    />
                    {fam.model}
                  </span>
                  <span class="oe-fig3-panel-sub">{subCaption}</span>
                </div>
                <svg viewBox={`0 0 ${W} ${H}`} class="oe-fig-svg-mini" role="img" aria-label={fam.model}>
                  {[0, 0.5, 1].map((frac) => {
                    const v = yMax * frac;
                    const y = yAt(v);
                    return (
                      <g key={frac}>
                        <line x1={pad.left} x2={pad.left + pW} y1={y} y2={y} stroke="var(--border)" stroke-width="0.9" opacity="0.7" />
                        <text x={pad.left - 6} y={y + 3} text-anchor="end" class="oe-svg-tick-sm">
                          {fmtStat(v)}
                        </text>
                      </g>
                    );
                  })}
                  {sizes.map((n, i) => (
                    <text key={n} x={xAt(i)} y={pad.top + pH + 15} text-anchor="middle" class="oe-svg-tick-sm">
                      {n}
                    </text>
                  ))}
                  <polyline
                    fill="none"
                    stroke="var(--muted-foreground)"
                    stroke-width="1.65"
                    stroke-dasharray="4 3"
                    points={stdPts}
                  />
                  <polyline fill="none" stroke={color} stroke-width="2.15" points={conPts} />
                  {sizes.map((n, i) => {
                    const sc = fam.standardCells[i] ?? null;
                    const cc = fam.contribCells[i] ?? null;
                    const ratio = sc && cc ? cc.mean / sc.mean : null;
                    const readout: ReadoutState = {
                      title: `${fam.model} · N = ${n}`,
                      subtitle: "Standard vs. Cooperative (contrib) cell means",
                      rows: [
                        {
                          label: `Cooperative (k=${cc?.k ?? 0})`,
                          value: cc ? fmtStat(cc.mean) : "—",
                          color,
                        },
                        {
                          label: `Standard (k=${sc?.k ?? 0})`,
                          value: sc ? fmtStat(sc.mean) : "Not run",
                        },
                        ...(ratio !== null ? [{ label: "Uplift Ratio", value: `${ratio.toFixed(2)}× Standard` }] : []),
                      ],
                    };
                    return (
                      <g
                        key={n}
                        tabIndex={0}
                        role="button"
                        aria-label={`${fam.model} N=${n}: contrib ${cc ? fmtStat(cc.mean) : "none"}, standard ${sc ? fmtStat(sc.mean) : "none"}`}
                        style="cursor: pointer"
                        onMouseEnter={() => {
                          setHoveredModel(fam.model);
                          setHoverReadout(readout);
                        }}
                        onClick={() => pinPoint(fam.model, readout)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            pinPoint(fam.model, readout);
                          }
                        }}
                      >
                        {sc && (
                          <circle
                            cx={xAt(i)}
                            cy={yAt(sc.mean)}
                            r="3.1"
                            fill={sc.k === 1 ? "var(--surface)" : "var(--muted-foreground)"}
                            stroke="var(--muted-foreground)"
                            stroke-width="1.4"
                          />
                        )}
                        {cc && (
                          <MarkerGlyph
                            shape={st.shape}
                            cx={xAt(i)}
                            cy={yAt(cc.mean)}
                            r={3.8}
                            color={color}
                            hollow={cc.k === 1}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })}
          <div class="oe-fig3-key">
            <span>
              <i class="oe-key-dash" /> Dashed gray: Standard prompt
            </span>
            <span>
              <i class="oe-key-solid" /> Solid color: Cooperative (contrib) prompt · Hollow = k=1 single seed
            </span>
          </div>
        </div>
      );
    }

    // Uplift Ratio mode (Contrib / Standard across N=1..20)
    const W = 720;
    const H = 390;
    const pad = { top: 28, right: 148, bottom: 48, left: 56 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const xAt = (i: number) => pad.left + (i / (sizes.length - 1)) * plotW;
    const yMax = 3.4;
    const yAt = (v: number) => pad.top + plotH - (Math.max(0, v) / yMax) * plotH;
    const parityY = yAt(1.0);

    const ratioSeries = study.promptFraming.map((fam) => {
      const points = sizes
        .map((n, i) => {
          const sc = fam.standardCells[i] ?? null;
          const cc = fam.contribCells[i] ?? null;
          if (!sc || !cc) return null;
          return { n, idx: i, ratio: cc.mean / sc.mean, sc, cc };
        })
        .filter((p): p is NonNullable<typeof p> => p !== null);
      return { fam, points };
    });

    const endLabelsRaw = ratioSeries
      .filter((s) => s.points.length > 0)
      .map((s) => {
        const last = s.points[s.points.length - 1]!;
        const st = getModelStyle(s.fam.model);
        return {
          id: s.fam.model,
          label: `${st.shortName} (${last.ratio.toFixed(2)}×)`,
          rawY: yAt(last.ratio),
          color: seriesColor(s.fam.model, theme),
        };
      });
    const resolvedY = resolveLabelY(endLabelsRaw, pad.top + 8, pad.top + plotH - 6, 16);

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        class="oe-fig-svg"
        role="img"
        aria-label="Prompt Framing Uplift Ratio across N=1 to N=20"
        onMouseLeave={() => {
          setHoveredModel(null);
          setHoverReadout(null);
        }}
      >
        {[0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0].map((t) => {
          const y = yAt(t);
          const isParity = Math.abs(t - 1.0) < 1e-6;
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke={isParity ? "var(--foreground)" : "var(--border)"}
                stroke-width={isParity ? 1.4 : 1}
                stroke-dasharray={isParity ? "5 4" : undefined}
                opacity={isParity ? 0.72 : 0.7}
              />
              <text x={pad.left - 8} y={y + 3.5} text-anchor="end" class="oe-svg-tick">
                {t.toFixed(1)}×
              </text>
            </g>
          );
        })}
        <text x={pad.left + 8} y={parityY - 6} class="oe-svg-ref-label">
          1.0× Parity (Cooperative = Standard) · Hollow marker = k=1 in either arm
        </text>

        <line x1={pad.left} x2={pad.left + plotW} y1={pad.top + plotH} y2={pad.top + plotH} stroke="var(--border-strong)" />
        {sizes.map((n, i) => (
          <text key={n} x={xAt(i)} y={pad.top + plotH + 19} text-anchor="middle" class="oe-svg-tick">
            N={n}
          </text>
        ))}
        <text x={pad.left + plotW / 2} y={H - 8} text-anchor="middle" class="oe-svg-axis-title">
          Swarm Population Size (N Agents)
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          text-anchor="middle"
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          class="oe-svg-axis-title"
        >
          Cooperative / Standard Ratio (×)
        </text>

        {ratioSeries.map(({ fam, points }) => {
          const st = getModelStyle(fam.model);
          const color = seriesColor(fam.model, theme);
          const pts = points.map((p) => `${xAt(p.idx)},${yAt(p.ratio)}`).join(" ");
          return (
            <g key={fam.model} opacity={lineOpacity(fam.model, 0.96)}>
              <polyline fill="none" stroke={color} stroke-width="2.1" points={pts} />
              {points.map((p) => {
                const readout: ReadoutState = {
                  title: `${fam.model} · N = ${p.n}`,
                  subtitle: `Cooperative (k=${p.cc.k}) ÷ Standard (k=${p.sc.k})`,
                  rows: [
                    { label: "Uplift Ratio", value: `${p.ratio.toFixed(2)}×`, color },
                    { label: "Cooperative Mean", value: fmtStat(p.cc.mean) },
                    { label: "Standard Mean", value: fmtStat(p.sc.mean) },
                  ],
                };
                return (
                  <g
                    key={p.n}
                    tabIndex={0}
                    role="button"
                    aria-label={`${fam.model} N=${p.n}: ${p.ratio.toFixed(2)}x uplift`}
                    style="cursor: pointer"
                    onMouseEnter={() => {
                      setHoveredModel(fam.model);
                      setHoverReadout(readout);
                    }}
                    onClick={() => pinPoint(fam.model, readout)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pinPoint(fam.model, readout);
                      }
                    }}
                  >
                    <circle cx={xAt(p.idx)} cy={yAt(p.ratio)} r="10" fill="transparent" />
                    <MarkerGlyph
                      shape={st.shape}
                      cx={xAt(p.idx)}
                      cy={yAt(p.ratio)}
                      r={4.2}
                      color={color}
                      hollow={p.cc.k === 1 || p.sc.k === 1}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

        {endLabelsRaw.map((item) => {
          const y = resolvedY.get(item.id) ?? item.rawY;
          return (
            <text
              key={item.id}
              x={pad.left + plotW + 12}
              y={y + 3.5}
              class="oe-svg-end-label"
              fill={item.color}
              opacity={lineOpacity(item.id, 1)}
            >
              {item.label}
            </text>
          );
        })}
      </svg>
    );
  };

  // ── Figure 4 Renderer: Two-Act Machine Afterlife (Day 100 -> 400, 0 LLM Calls) ──
  const renderFigure4 = () => {
    if (!corpus || fig4Runs.all.length === 0) return null;
    const W = 720;
    const H = 396;
    const pad = { top: 28, right: 156, bottom: 48, left: 64 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const xAt = (day: number) => pad.left + ((Math.max(100, Math.min(400, day)) - 100) / 300) * plotW;

    const displayed = fig4Filter === "all" ? fig4Runs.all : fig4Runs.featured;
    const featuredSet = new Set(fig4Runs.featured.map((r) => r.name));

    const minLog = fig4Metric === "absolute" ? 3.2 : 0;
    const maxLog = fig4Metric === "absolute" ? 8.85 : 2.38;
    const valOf = (pt: [number, number], d100: number) =>
      fig4Metric === "absolute" ? Math.max(1000, pt[1]) : Math.max(1, pt[1] / Math.max(1, d100));
    const yAt = (v: number) => {
      const lv = Math.log10(Math.max(1, v));
      const frac = (lv - minLog) / Math.max(0.5, maxLog - minLog);
      return pad.top + plotH - Math.max(0, Math.min(1, frac)) * plotH;
    };

    const yTicks =
      fig4Metric === "absolute"
        ? [10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 500_000_000]
        : [1, 2, 5, 10, 30, 100, 200];

    const samplePath = (series: [number, number][], d100: number) => {
      const pts: string[] = [];
      for (let i = 0; i < series.length; i++) {
        if (i === 0 || i === series.length - 1 || i % 4 === 0) {
          const p = series[i]!;
          pts.push(`${xAt(p[0]).toFixed(1)},${yAt(valOf(p, d100)).toFixed(1)}`);
        }
      }
      return pts.join(" ");
    };

    const labelCandidates = fig4Runs.featured
      .filter((r) => !r.afterlife.stallVerified)
      .slice(0, 7)
      .map((r) => {
        const lastVal =
          fig4Metric === "absolute"
            ? r.afterlife.lastScore
            : r.afterlife.lastScore / Math.max(1, r.afterlife.d100Score);
        const st = getModelStyle(r.model);
        return {
          id: r.name,
          model: r.model,
          label:
            fig4Metric === "absolute"
              ? `${st.shortName} N=${r.n} (${fmtStat(lastVal)})`
              : `${st.shortName} N=${r.n} (${lastVal.toFixed(1)}×)`,
          rawY: yAt(lastVal),
          color: seriesColor(r.model, theme),
          run: r,
        };
      });
    const resolvedY = resolveLabelY(labelCandidates, pad.top + 8, pad.top + plotH - 6, 16);

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        class="oe-fig-svg"
        role="img"
        aria-label="Two-Act Machine Afterlife Day 100 to Day 400 on 0 LLM Calls"
        onMouseLeave={() => {
          setHoveredModel(null);
          setHoverReadout(null);
        }}
      >
        <line
          x1={pad.left}
          x2={pad.left}
          y1={pad.top}
          y2={pad.top + plotH}
          stroke="var(--accent-warm)"
          stroke-width="1.6"
          stroke-dasharray="4 3"
        />
        <text x={pad.left + 6} y={pad.top + 11} class="oe-svg-zone-note" fill="var(--accent-warm)">
          DAY 100 · ALL LLMs PERMANENTLY SWITCHED OFF (0 CALLS)
        </text>

        {yTicks.map((t) => {
          const y = yAt(t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={pad.left + plotW} y1={y} y2={y} stroke="var(--border)" stroke-width="1" opacity="0.7" />
              <text x={pad.left - 8} y={y + 3.5} text-anchor="end" class="oe-svg-tick">
                {fig4Metric === "absolute" ? fmtStat(t) : `${t}×`}
              </text>
            </g>
          );
        })}

        <line x1={pad.left} x2={pad.left + plotW} y1={pad.top + plotH} y2={pad.top + plotH} stroke="var(--border-strong)" />
        {[100, 150, 200, 250, 300, 350, 400].map((d) => (
          <g key={d}>
            <line x1={xAt(d)} x2={xAt(d)} y1={pad.top + plotH} y2={pad.top + plotH + 5} stroke="var(--border-strong)" />
            <text x={xAt(d)} y={pad.top + plotH + 19} text-anchor="middle" class="oe-svg-tick">
              D{d}
            </text>
          </g>
        ))}
        <text x={pad.left + plotW / 2} y={H - 8} text-anchor="middle" class="oe-svg-axis-title">
          Act II Machine Afterlife Horizon (Days 100 → 400 · {fig4Runs.all.length} Audited Continuations)
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          text-anchor="middle"
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
          class="oe-svg-axis-title"
        >
          {fig4Metric === "absolute" ? "Total City Wealth (Log10)" : "Post-Agent Growth Multiple (× Day 100, Log10)"}
        </text>

        {fig4Filter === "all" &&
          displayed
            .filter((r) => !featuredSet.has(r.name))
            .map((r) => {
              const color = seriesColor(r.model, theme);
              const mult = r.afterlife.lastScore / Math.max(1, r.afterlife.d100Score);
              const readout: ReadoutState = {
                title: `${r.name} (${r.model} · N=${r.n})`,
                subtitle: `Regime: ${r.afterlife.regime} · Last Day ${r.afterlife.lastDay}`,
                rows: [
                  { label: "Day 100 Baseline", value: fmtStat(r.afterlife.d100Score) },
                  { label: `Day ${r.afterlife.lastDay} Wealth`, value: fmtStat(r.afterlife.lastScore), color },
                  { label: "0-LLM Compounding", value: `${mult.toFixed(1)}×` },
                  { label: "Seed / Rules", value: `s${r.seed} · ${r.rules_sha256.slice(0, 6)}` },
                ],
                actionLabel: "Browse full Corpus Archive →",
                actionUrl: "/viewer?findings=1",
              };
              return (
                <polyline
                  key={r.name}
                  fill="none"
                  stroke={color}
                  stroke-width="1.05"
                  opacity={focusModel ? (focusModel === r.model ? 0.55 : 0.06) : 0.24}
                  points={samplePath(r.afterlife.series, r.afterlife.d100Score)}
                  style="cursor: pointer"
                  onMouseEnter={() => {
                    setHoveredModel(r.model);
                    setHoverReadout(readout);
                  }}
                  onClick={() => pinPoint(r.model, readout)}
                />
              );
            })}

        {fig4Runs.featured.map((r) => {
          const isStall = r.afterlife.stallVerified;
          const color = isStall ? "var(--accent-warm)" : seriesColor(r.model, theme);
          const lastPt = r.afterlife.series[r.afterlife.series.length - 1]!;
          const lx = xAt(lastPt[0]);
          const ly = yAt(valOf(lastPt, r.afterlife.d100Score));
          const mult = r.afterlife.lastScore / Math.max(1, r.afterlife.d100Score);
          const readout: ReadoutState = {
            title: `${r.name} (${r.model} · N=${r.n})`,
            subtitle: isStall
              ? `VERIFIED CEILING STALL · Halted at Day ${r.afterlife.lastDay}`
              : `Act II ${r.afterlife.regime} · 0 LLM Calls`,
            rows: [
              { label: "Day 100 Baseline", value: fmtStat(r.afterlife.d100Score) },
              { label: `Day ${r.afterlife.lastDay} Wealth`, value: fmtStat(r.afterlife.lastScore), color },
              { label: "Post-Agent Multiple", value: `${mult.toFixed(1)}×` },
              { label: "Seed / Rules", value: `s${r.seed} · ${r.rules_sha256.slice(0, 6)}` },
            ],
            actionLabel: "Browse full Corpus Archive →",
            actionUrl: "/viewer?findings=1",
          };
          return (
            <g
              key={r.name}
              tabIndex={0}
              role="button"
              aria-label={`${r.name}: Day ${r.afterlife.lastDay} wealth ${fmtStat(r.afterlife.lastScore)}, ${mult.toFixed(1)}x`}
              opacity={lineOpacity(r.model, 0.96)}
              style="cursor: pointer"
              onMouseEnter={() => {
                setHoveredModel(r.model);
                setHoverReadout(readout);
              }}
              onClick={() => pinPoint(r.model, readout)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pinPoint(r.model, readout);
                }
              }}
            >
              <polyline
                fill="none"
                stroke={color}
                stroke-width={isStall ? 2.1 : 2.15}
                stroke-dasharray={isStall ? "3 2.5" : undefined}
                points={samplePath(r.afterlife.series, r.afterlife.d100Score)}
              />
              {isStall ? (
                <g>
                  <line x1={lx - 4.5} y1={ly - 4.5} x2={lx + 4.5} y2={ly + 4.5} stroke="var(--accent-warm)" stroke-width="2" />
                  <line x1={lx + 4.5} y1={ly - 4.5} x2={lx - 4.5} y2={ly + 4.5} stroke="var(--accent-warm)" stroke-width="2" />
                  <text x={lx + 7} y={ly + 3.5} class="oe-svg-stall-label" fill="var(--accent-warm)">
                    Stall D{r.afterlife.lastDay} ({getModelStyle(r.model).shortName})
                  </text>
                </g>
              ) : (
                <circle cx={lx} cy={ly} r="3.4" fill={color} />
              )}
            </g>
          );
        })}

        {labelCandidates.map((item) => {
          const y = resolvedY.get(item.id) ?? item.rawY;
          return (
            <text
              key={item.id}
              x={pad.left + plotW + 10}
              y={y + 3.5}
              class="oe-svg-end-label"
              fill={item.color}
              opacity={lineOpacity(item.model, 1)}
              style="cursor: pointer"
              onMouseEnter={() => setHoveredModel(item.model)}
              onClick={() => onOpenViewer(`/viewer?findings=1&run=${encodeURIComponent(item.run.name)}`)}
            >
              {item.label}
            </text>
          );
        })}
      </svg>
    );
  };

  // ── Accessible Underlying Data Table for active figure ──
  const renderAccessibleTable = () => {
    if (!study || !corpus) return null;
    if (activeFig === "synergy") {
      const list = fig1Prompt === "standard" ? study.standardSynergy : study.contribSynergy;
      return (
        <table class="oe-archival-table oe-data-table">
          <thead>
            <tr>
              <th>Model</th>
              {study.teamSizes.map((n) => (
                <th key={n}>N={n}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((row) => (
              <tr key={row.model}>
                <td><strong>{row.model}</strong></td>
                {row.cells.map((c) => {
                  const val =
                    fig1Prompt === "standard" && fig1Metric === "control"
                      ? (c.controlAdjSynergy ?? c.mean / row.n1Mean)
                      : c.mean / row.n1Mean;
                  return (
                    <td key={c.n} class="oe-td-num">
                      {val.toFixed(2)}× <span class="oe-td-k">(k={c.k})</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if (activeFig === "wealth") {
      return (
        <table class="oe-archival-table oe-data-table">
          <thead>
            <tr>
              <th>Model</th>
              {[1, 2, 3, 5, 10, 20].map((n) => (
                <th key={n}>N={n}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fig2Series.map((s) => (
              <tr key={s.modelName}>
                <td><strong>{s.modelName}</strong></td>
                {[1, 2, 3, 5, 10, 20].map((n) => {
                  const pt = s.points.find((p) => p.n === n);
                  return (
                    <td key={n} class="oe-td-num">
                      {pt ? (
                        <>
                          {fmtStat(pt.value)} <span class="oe-td-k">(k={pt.k})</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if (activeFig === "prompt") {
      return (
        <table class="oe-archival-table oe-data-table">
          <thead>
            <tr>
              <th>Model (Arm)</th>
              {study.teamSizes.map((n) => (
                <th key={n}>N={n}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {study.promptFraming.flatMap((fam) => [
              <tr key={`${fam.model}-std`}>
                <td><strong>{fam.model}</strong> · Standard</td>
                {fam.standardCells.map((c, idx) => (
                  <td key={idx} class="oe-td-num">
                    {c ? (
                      <>
                        {fmtStat(c.mean)} <span class="oe-td-k">(k={c.k})</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
              </tr>,
              <tr key={`${fam.model}-con`}>
                <td><strong>{fam.model}</strong> · Cooperative</td>
                {fam.contribCells.map((c, idx) => (
                  <td key={idx} class="oe-td-num">
                    {c ? (
                      <>
                        {fmtStat(c.mean)} <span class="oe-td-k">(k={c.k})</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
              </tr>,
            ])}
          </tbody>
        </table>
      );
    }
    return (
      <table class="oe-archival-table oe-data-table">
        <thead>
          <tr>
            <th>Run</th>
            <th>Model</th>
            <th>N</th>
            <th>Day 100</th>
            <th>Final Day</th>
            <th>Final Wealth</th>
            <th>Multiple</th>
          </tr>
        </thead>
        <tbody>
          {fig4Runs.featured.map((r) => (
            <tr key={r.name}>
              <td><code>{r.name}</code></td>
              <td>{r.model}</td>
              <td class="oe-td-num">{r.n}</td>
              <td class="oe-td-num">{fmtStat(r.afterlife.d100Score)}</td>
              <td class="oe-td-num">D{r.afterlife.lastDay}</td>
              <td class="oe-td-num">{fmtStat(r.afterlife.lastScore)}</td>
              <td class="oe-td-num">{(r.afterlife.lastScore / Math.max(1, r.afterlife.d100Score)).toFixed(1)}×</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const hashSummary = useMemo(() => {
    const h = study?.provenance?.trackedCorpusRulesHashes;
    if (!h) return "ed9774 [42] · 5825bb [34] · bb110f [22]";
    return Object.entries(h)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} [${v}]`)
      .join(" · ");
  }, [study]);

  return (
    <div class="oe-atlas-folio">
      <div class="oe-folio-head">
        <div class="oe-folio-head-left">
          <span class="oe-kicker">02 · EMPIRICAL ATLAS</span>
          <h2 class="oe-section-h2">Frontier Swarm Scaling &amp; Machine Afterlife</h2>
        </div>
        <div class="oe-folio-stepper">
          <span class="oe-mono-counter">
            {activeTabMeta.num} / 0{FIGURE_TABS.length}
          </span>
          <Button variant="outline" size="sm" onClick={() => stepFigure(-1)} aria-label="Previous figure">
            ← Prev
          </Button>
          <Button variant="outline" size="sm" onClick={() => stepFigure(1)} aria-label="Next figure">
            Next →
          </Button>
        </div>
      </div>

      <TabsList label="Empirical research figures" className="oe-folio-tabs">
        {FIGURE_TABS.map((t) => (
          <TabsTrigger key={t.id} active={activeFig === t.id} count={t.num} onClick={() => setActiveFig(t.id)}>
            {t.shortLabel}
          </TabsTrigger>
        ))}
      </TabsList>

      <div class="oe-folio-body">
        <div class="oe-folio-chart-col">
          {/* Per-figure control strip */}
          <div class="oe-fig-controls">
            {activeFig === "synergy" && (
              <>
                <ToggleGroup label="Prompt regime">
                  <ToggleGroupItem pressed={fig1Prompt === "standard"} onClick={() => setFig1Prompt("standard")}>
                    Standard Prompt
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    pressed={fig1Prompt === "contrib"}
                    onClick={() => {
                      setFig1Prompt("contrib");
                      setFig1Metric("raw");
                    }}
                  >
                    Cooperative (contrib)
                  </ToggleGroupItem>
                </ToggleGroup>

                <ToggleGroup label="Synergy normalization">
                  <ToggleGroupItem pressed={fig1Metric === "raw"} onClick={() => setFig1Metric("raw")}>
                    Raw S(N)
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    pressed={fig1Metric === "control"}
                    disabled={fig1Prompt === "contrib"}
                    title={
                      fig1Prompt === "contrib"
                        ? "StewardCastle control normalization is calibrated for Standard Prompt"
                        : "Normalized against deterministic StewardCastle ceil(N/3) control"
                    }
                    onClick={() => setFig1Metric("control")}
                  >
                    Control-Adj σ_adj
                  </ToggleGroupItem>
                </ToggleGroup>
              </>
            )}

            {activeFig === "wealth" && (
              <>
                <ToggleGroup label="Y-axis scale">
                  <ToggleGroupItem pressed={fig2Scale === "log"} onClick={() => setFig2Scale("log")}>
                    Log10
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig2Scale === "linear"} onClick={() => setFig2Scale("linear")}>
                    Linear
                  </ToggleGroupItem>
                </ToggleGroup>
                <ToggleGroup label="Wealth metric">
                  <ToggleGroupItem pressed={fig2Metric === "perAgent"} onClick={() => setFig2Metric("perAgent")}>
                    Per-Agent Wealth
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig2Metric === "total"} onClick={() => setFig2Metric("total")}>
                    Total City Wealth
                  </ToggleGroupItem>
                </ToggleGroup>
              </>
            )}

            {activeFig === "prompt" && (
              <ToggleGroup label="Prompt uplift view">
                <ToggleGroupItem pressed={fig3Mode === "multiples"} onClick={() => setFig3Mode("multiples")}>
                  Small Multiples (4 Families)
                </ToggleGroupItem>
                <ToggleGroupItem pressed={fig3Mode === "ratio"} onClick={() => setFig3Mode("ratio")}>
                  Uplift Ratio (× Standard)
                </ToggleGroupItem>
              </ToggleGroup>
            )}

            {activeFig === "afterlife" && (
              <>
                <ToggleGroup label="Afterlife Y-axis">
                  <ToggleGroupItem pressed={fig4Metric === "absolute"} onClick={() => setFig4Metric("absolute")}>
                    Absolute Wealth (Log)
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig4Metric === "indexed"} warm onClick={() => setFig4Metric("indexed")}>
                    Indexed Growth (× Day 100)
                  </ToggleGroupItem>
                </ToggleGroup>
                <ToggleGroup label="Continuation filter">
                  <ToggleGroupItem pressed={fig4Filter === "featured"} onClick={() => setFig4Filter("featured")}>
                    Champions &amp; Stalls
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig4Filter === "all"} onClick={() => setFig4Filter("all")}>
                    All {fig4Runs.all.length || 76} Runs
                  </ToggleGroupItem>
                </ToggleGroup>
              </>
            )}
          </div>

          <div class="oe-fig-canvas-wrap">
            {loadError ? (
              <div class="oe-fig-status">Unable to load empirical corpus ({loadError}).</div>
            ) : !corpus || !study ? (
              <div class="oe-fig-status">Loading audited ERiDU v11.1 corpus &amp; scaling grid…</div>
            ) : (
              <>
                {activeFig !== "prompt" || fig3Mode === "ratio" ? (
                  <div class="oe-chart-svg-wrap">
                    {activeFig === "synergy" && renderFigure1()}
                    {activeFig === "wealth" && renderFigure2()}
                    {activeFig === "prompt" && renderFigure3()}
                    {activeFig === "afterlife" && renderFigure4()}
                  </div>
                ) : (
                  renderFigure3()
                )}
                <div class="oe-mobile-swipe-hint">Swipe chart horizontally or tap any point to inspect</div>
              </>
            )}

            {/* Borderless Hairline Readout Strip (supports hover, tap, and keyboard selection) */}
            <div class="oe-fig-readout" aria-live="polite">
              {activeReadout ? (
                <>
                  <div class="oe-readout-head">
                    <strong>{activeReadout.title}</strong>
                    {activeReadout.subtitle && <span>{activeReadout.subtitle}</span>}
                    {pinnedReadout && (
                      <button
                        type="button"
                        class="oe-text-reset oe-readout-clear"
                        onClick={() => setPinnedReadout(null)}
                      >
                        Clear pin
                      </button>
                    )}
                  </div>
                  <div class="oe-readout-metrics">
                    {activeReadout.rows.map((r) => (
                      <span key={r.label} class="oe-readout-kv">
                        <em>{r.label}</em>
                        <b style={r.color ? { color: r.color } : undefined}>{r.value}</b>
                      </span>
                    ))}
                    {activeReadout.actionLabel && activeReadout.actionUrl && (
                      <button
                        type="button"
                        class="oe-readout-action"
                        onClick={() => onOpenViewer(activeReadout.actionUrl!)}
                      >
                        {activeReadout.actionLabel}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div class="oe-readout-idle">
                  Hover or tap any point for exact seed counts &amp; cell means · Click a legend entry to isolate a model
                </div>
              )}
            </div>

            {/* Accessible Underlying Data Table Disclosure */}
            <details class="oe-data-table-disclosure">
              <summary>View underlying data table (accessible)</summary>
              <div class="oe-data-table-scroll">{renderAccessibleTable()}</div>
            </details>
          </div>
        </div>

        {/* Right Editorial Column (4 cols) — dynamically synced to figure & toggles */}
        <aside class="oe-folio-aside">
          <h3 class="oe-aside-title">{asideCopy.headline}</h3>
          {asideCopy.estimator && <p class="oe-aside-estimator">{asideCopy.estimator}</p>}
          <div class="oe-aside-prose">
            {asideCopy.paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>

          {/* Paired World-Matched 5×Solo vs Shared(N=5) Control Callout inside Figure 1 */}
          {activeFig === "synergy" && fig1Prompt === "standard" && study && (
            <div class="oe-paired-control">
              <div class="oe-paired-head">
                <span>Paired World-Matched Control (5×Solo vs. Shared N=5)</span>
                <span>10 / 10 &lt; 1.00×</span>
              </div>
              <div class="oe-paired-rows">
                {study.standardSynergy.map((s) => (
                  <div key={s.model} class="oe-paired-row">
                    <span>{getModelStyle(s.model).shortName}</span>
                    <code>
                      {s.pairedFiveSoloVsSharedN5.seed1.toFixed(3)}× / {s.pairedFiveSoloVsSharedN5.seed2.toFixed(3)}×
                    </code>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Separator />

          <div class="oe-legend-block">
            <div class="oe-legend-head">
              <span>Series &amp; Lab Key</span>
              {isolatedModel && (
                <button type="button" class="oe-text-reset" onClick={() => setIsolatedModel(null)}>
                  Show all
                </button>
              )}
            </div>
            <div class="oe-legend-list">
              {legendModels.map((modelName) => {
                const st = getModelStyle(modelName);
                const color = seriesColor(modelName, theme);
                const isIsolated = isolatedModel === modelName;
                const isDim = Boolean(focusModel && focusModel !== modelName);
                return (
                  <button
                    key={modelName}
                    type="button"
                    class={`oe-legend-row${isIsolated ? " is-selected" : ""}${isDim ? " is-dim" : ""}`}
                    onMouseEnter={() => setHoveredModel(modelName)}
                    onMouseLeave={() => setHoveredModel(null)}
                    onClick={() => setIsolatedModel((cur) => (cur === modelName ? null : modelName))}
                  >
                    <svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" class="oe-legend-glyph">
                      <line
                        x1="0"
                        x2="18"
                        y1="6"
                        y2="6"
                        stroke={color}
                        stroke-width="2"
                        stroke-dasharray={st.dash || undefined}
                      />
                      <MarkerGlyph shape={st.shape} cx={9} cy={6} r={3.3} color={color} />
                    </svg>
                    <img
                      src={withBase(st.logoUrl)}
                      alt=""
                      width="13"
                      height="13"
                      class={`oe-lab-ico${st.monoLogo ? " is-mono" : ""}`}
                    />
                    <span class="oe-legend-name">{modelName}</span>
                    <span class="oe-legend-lab">{st.labName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <Separator />

          <div class="oe-provenance-foot">
            <div class="oe-prov-meta">
              <span>
                <code>98-run corpus hashes</code> {hashSummary}
              </span>
              <span>
                Current engine: <code>bb110f46</code> · 148 standard + 77 contrib audited
              </span>
            </div>
            <Button variant="outline" size="sm" className="oe-prov-btn" onClick={() => onOpenViewer("/viewer?findings=1")}>
              Inspect Corpus Archive in Observatory →
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
