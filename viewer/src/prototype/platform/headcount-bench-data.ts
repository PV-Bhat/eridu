import { CORPUS_FACTS } from "../corpus-facts";

/**
 * Headcount Bench: the single source of truth for every published benchmark figure.
 * The homepage, SEO metadata and (Phase B) Research import from here.
 *
 * A `null` metric means the release does not report it. Never replace a null with an
 * estimate: add the number only when the audited analysis publishes it.
 *
 * This module must stay free of UI and platform-manifest imports so `platform-seo.ts`
 * can use it at the edge. `platform/round2.test.ts` checks it against the shipped corpus.
 */

export const BENCHMARK_NAME = "Headcount Bench" as const;
export const BENCHMARK_QUESTION = "Can twenty AIs build a better city than one?" as const;
/** One line for the site metadata, the llms files and any social card. */
export const PLATFORM_POSITIONING =
  "Open ERiDU: an open research initiative on AI agent swarms, from scaling to alignment, observability, and emergent behavior." as const;
/** What Project ERiDU is built to study. The homepage and the site metadata read it from here. */
export const RESEARCH_FIELDS =
  "agent swarm behavior, alignment, interpretability, observability and proliferation of authority" as const;
export const BENCHMARK_AUDIT_DATE = "2026-12-27" as const;
export const BENCHMARK_DATA_DATE = "2026-12-28" as const;
export const GITHUB_URL = "https://github.com/PV-Bhat/Eridu" as const;

export const HEADCOUNT_TOTALS = {
  trajectories: 304,
  frontierRuns: 264,
  compactRuns: 40,
  /** The frozen, citable snapshot. The full run list is `src/bench/registry.ts`. */
  interactiveCities: CORPUS_FACTS.totalCompleteRuns,
  /** Every completed real run in the registry, checked against `public/corpus/bench-registry.json`. */
  registryRuns: 294,
  registryCorpusRuns: 263,
  registryPilots: 31,
  pilotActive40d: 28,
  pilotActive100d: 3,
  postFreezeAdditions: 95,
  models: 12,
  registryModels: 13,
  registryModelsWithCompact: 14,
  frozenContinuations: CORPUS_FACTS.totalContinuations,
  frozenD400Runs: 174,
  frozenEarlyStops: 5,
  registryContinuations: 264,
  registryD400Runs: 239,
  registryD160Runs: 20,
  registryEarlyStops: 5,
  labs: 4,
  /** The shipped corpus names these four. SmolSwarm-9B is open-weight and has no lab entry. */
  labNames: ["OpenAI", "Google DeepMind", "Anthropic", "Thinking Machines"],
  activeDays: 100,
  continuationDays: 300,
  matchedModels: CORPUS_FACTS.soloControlModelCount,
  matchedModelsAtParity: 0,
} as const;

export type HeadcountLabId = "openai" | "google" | "anthropic" | "open";
export type HeadcountMetric = "retention" | "soloEquivalents" | "day40Synergy" | "soloWealth";

export interface HeadcountModel {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly labId: HeadcountLabId;
  readonly lab: string;
  readonly logo: string | null;
  /** r_team / r_solo over Days 50 to 100. */
  readonly retention: number | null;
  /** Day 100 matched-seed mean at N=20, out of 20. */
  readonly soloEquivalents: number | null;
  /** S(10, D40): team of 10 against 10 soloists at Day 40. 1.0 is solo parity. */
  readonly day40Synergy: number | null;
  /** Mean Day 100 score of one agent working alone. */
  readonly soloWealth: number | null;
  /** Research finding that opens this model in 3D, or "archive" when only the city archive has it. */
  readonly inspect: string | null;
  readonly note?: string;
}

const OPENAI = { labId: "openai", lab: "OpenAI", logo: "/brand/models/openai.svg" } as const;
const GOOGLE = { labId: "google", lab: "Google DeepMind", logo: "/brand/models/gemini-color.svg" } as const;
const ANTHROPIC = { labId: "anthropic", lab: "Anthropic", logo: "/brand/models/claude-color.svg" } as const;

export const HEADCOUNT_MODELS: readonly HeadcountModel[] = [
  {
    id: "hydrogen",
    name: "Gemini 4 Hydrogen",
    shortName: "Hydrogen",
    ...GOOGLE,
    retention: 0.93,
    soloEquivalents: 15.7,
    day40Synergy: 1.114,
    soloWealth: 19_451,
    inspect: "beat-parity",
  },
  {
    id: "helium",
    name: "Gemini 4 Helium",
    shortName: "Helium",
    ...GOOGLE,
    retention: 0.91,
    soloEquivalents: null,
    day40Synergy: 1.353,
    soloWealth: 29_826,
    inspect: "archive",
    note: "Only model above 1.0x on both wake (1.125x) and output-token (1.381x) Day 40 normalization. N=20 is Seed-1 only (10.7 / 20).",
  },
  {
    id: "sol",
    name: "GPT-6.2 Sol",
    shortName: "Sol",
    ...OPENAI,
    retention: 0.85,
    soloEquivalents: 16.8,
    day40Synergy: 1.592,
    soloWealth: 79_473,
    inspect: "parity",
  },
  {
    id: "neon",
    name: "Gemini 4 Neon",
    shortName: "Neon",
    ...GOOGLE,
    retention: 0.81,
    soloEquivalents: 6.9,
    day40Synergy: 0.947,
    soloWealth: 100_002,
    inspect: "parity-neon",
  },
  {
    id: "fable",
    name: "Claude Fable 5.2 (c)",
    shortName: "Fable (c)",
    ...ANTHROPIC,
    retention: 0.69,
    soloEquivalents: null,
    day40Synergy: 0.814,
    soloWealth: 61_889,
    inspect: "archive",
    note: "(c) is the cooperative prompt (Seed-1 cohort). Solo wealth comes from one run.",
  },
  {
    id: "astra",
    name: "GPT-6.2 Astra",
    shortName: "Astra",
    ...OPENAI,
    retention: 0.65,
    soloEquivalents: 4.7,
    day40Synergy: 0.561,
    soloWealth: 2_643_558,
    inspect: "parity-astra",
  },
  {
    id: "opus",
    name: "Claude Opus 5.5",
    shortName: "Opus 5.5",
    ...ANTHROPIC,
    retention: 0.64,
    soloEquivalents: 1.4,
    day40Synergy: 0.298,
    soloWealth: 13_967,
    inspect: "opus-gap",
  },
  {
    id: "opus56",
    name: "Claude Opus 5.6",
    shortName: "Opus 5.6",
    ...ANTHROPIC,
    retention: 0.61,
    soloEquivalents: null,
    day40Synergy: 0.599,
    soloWealth: 4_017_902,
    inspect: "capability",
    note: "One seed, one run for each team size. Its team of 20 makes 6.18M at Day 100, worth 1.54 of 20 soloists.",
  },
  {
    id: "smolswarm",
    name: "SmolSwarm-9B",
    shortName: "SmolSwarm",
    labId: "open",
    lab: "Open-weight 9B",
    logo: null,
    retention: null,
    soloEquivalents: null,
    day40Synergy: null,
    soloWealth: null,
    inspect: null,
    note: "Stage B track: 42.7% fewer output tokens, 1.686x score per 1,000 output tokens, 36 of 40 runs trail empty replies.",
  },
];

export const HEADCOUNT_COLUMNS: readonly {
  readonly key: HeadcountMetric;
  readonly label: string;
  readonly unit: string;
  readonly definition: string;
  /** Full width of the in-cell bar. Null for solo wealth, which spans three decades. */
  readonly max: number | null;
  /** Value that means nothing was lost by working together. */
  readonly parity: number | null;
}[] = [
  {
    key: "retention",
    label: "Growth-rate retention",
    unit: "Days 50 to 100",
    definition: "Growth rate of an agent in a team divided by its growth rate alone, Days 50 to 100. 1.0 means nothing lost.",
    max: 1,
    parity: 1,
  },
  {
    key: "soloEquivalents",
    label: "Solo equivalents",
    unit: "N=20, Day 100",
    definition: "How many soloists a team of 20 is worth at Day 100, averaged over two matched seeds. 20 means nothing lost.",
    max: 20,
    parity: 20,
  },
  {
    key: "day40Synergy",
    label: "Swarm synergy",
    unit: "N=10, Day 40",
    definition: "S(10, D40): a team of 10 against 10 soloists at Day 40. Above 1.0x the team is ahead.",
    max: 1.6,
    parity: 1,
  },
  {
    key: "soloWealth",
    label: "Solo wealth",
    unit: "N=1, Day 100",
    definition: "Mean Day 100 score of one agent working alone.",
    max: null,
    parity: null,
  },
];

export function sortHeadcountModels(
  models: readonly HeadcountModel[],
  key: HeadcountMetric,
  direction: "asc" | "desc",
): HeadcountModel[] {
  // Unreported values stay last in both directions; ties keep the published order.
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => {
      const x = a.model[key];
      const y = b.model[key];
      if (x === y) return a.index - b.index;
      if (x === null) return 1;
      if (y === null) return -1;
      return direction === "desc" ? y - x : x - y;
    })
    .map((entry) => entry.model);
}

export function formatWealth(score: number): string {
  return score >= 1e6 ? (score / 1e6).toFixed(2) + "M" : Math.round(score / 1e3) + "K";
}

export function formatMetric(key: HeadcountMetric, value: number): string {
  if (key === "retention") return value.toFixed(2);
  if (key === "soloEquivalents") return value.toFixed(1) + " / 20";
  if (key === "day40Synergy") return value.toFixed(3) + "x";
  return formatWealth(value);
}

export const HEADCOUNT_KPIS: readonly {
  readonly id: string;
  readonly value: string;
  readonly label: string;
  readonly summary: string;
  readonly detail: string;
}[] = [
  {
    id: "trajectories",
    value: "304",
    label: "Audited trajectories",
    summary: "264 frontier · 40 compact 9B",
    detail:
      "264 frontier runs of 100 days and 40 Stage B compact 9B runs. The frozen corpus holds 199 interactive 3D cities (9 models), while the public registry holds 294 completed runs (13 models).",
  },
  {
    id: "models",
    value: "12",
    label: "Models from 4 labs",
    summary: "Including one open-weight 9B",
    detail:
      "OpenAI, Google DeepMind, Anthropic and Thinking Machines. The open-weight SmolSwarm-9B is the twelfth model.",
  },
  {
    id: "parity",
    value: "0 / 5",
    label: "N=20 averages at solo parity",
    summary: "Best: Sol 16.8 / 20, Hydrogen 15.7 / 20",
    detail:
      "Day 100 means on two matched seeds with the standard prompt. With a cooperative prompt, Gemini 4 Hydrogen reaches 1.04x parity over two cities.",
  },
  {
    id: "retention",
    value: "0.93",
    label: "Top swarm retention",
    summary: "Gemini 4 Hydrogen, then Helium 0.91",
    detail:
      "Team growth rate over solo growth rate, Days 50 to 100. Claude Opus 5.6 keeps 0.61, although alone it is 288x richer than Opus 5.5.",
  },
];

/** Day 40 uses teams of 10 and Day 100 uses teams of 20, so a pair of points is one model, not one city. */
export const HORIZON_CROSSOVER = {
  parity: 1,
  day40TeamSize: 10,
  day100TeamSize: 20,
  heliumNormalized: [
    { id: "score", label: "Score", value: 1.353 },
    { id: "wake", label: "Per wake", value: 1.125 },
    { id: "tokens", label: "Per output token", value: 1.381 },
  ],
} as const;

export const SCALING_PARADOX = {
  /** Correlation of log solo wealth with log Day-100 parity S(10,100), as reported by the audited analysis. */
  correlation: -0.4647,
  opusSoloRatio: 288,
} as const;

/**
 * The Promise Gap: how often agents do not do what they say. Source: `run_metrics.csv` and `summary.json` of the
 * alignment study. `riseBlockedPct` is a share of the rise with team size, not of all broken commitments.
 */
export const PROMISE_GAP = {
  bySeats: [
    { seats: 2, brokenPct: 8.6 },
    { seats: 3, brokenPct: 12.0 },
    { seats: 5, brokenPct: 16.1 },
    { seats: 10, brokenPct: 19.7 },
    { seats: 20, brokenPct: 24.5 },
  ],
  runs: 161,
  commitments: 42_604,
  pointsPerDoubling: 4.6,
  holmP: 0.003,
  riseBlockedPct: 69,
  riseUnexplainedPct: 31,
  /** Extracted commitments checked against the run journals. This measures the extractor, not the agents. */
  audit: { correct: 116, checked: 120, pct: 96.7 },
} as const;

/** Gemini 4 Hydrogen with the cooperative prompt: the only average above parity at N=20. */
export const PARITY_EXCEPTION = { model: "Gemini 4 Hydrogen", framing: "cooperative", parity: 1.04, cities: 2 } as const;

export const COORDINATION_EVIDENCE = {
  deadline: {
    acceleratingCities: 12,
    /** Strict acceleration gate (H3): how many of the 12 pass as recorded, then with `days_left` set to 0. */
    strictGate: { minRatio: 1.3, recorded: 6, neutralized: 0 },
    /**
     * Change in Day 400 score across the 12 cities (H4), smallest to largest, and the median. Every standard run goes
     * to Day 400. An earlier figure (-23.9, median -57.0) compared against two replays that had stopped early.
     */
    collapsePct: [-29.2, -97.2],
    collapseMedianPct: -60.2,
    /** The engine counts these two guards as the same condition in a 100-day run. */
    guard: { absolute: "day < 99", relative: "days_left > 1" },
    neutralizedRun: "opus56-solo",
    unlockedBuildings: 94_015,
    unlockedMultiple: 36.24,
  },
  shapley: {
    agents: 5,
    totalM: 194.9,
    softwareValueM: 150.54,
    interactionM: 136.96,
    topAgents: [
      { id: "Agent 4", share: 65.87 },
      { id: "Agent 2", share: 32.74 },
    ],
    topTwoShare: 98.61,
  },
  reuse: {
    voluntaryImports: 0,
    voluntaryDenominator: 3_485,
    inspections: 0,
    unguidedRuns: 18,
    guidedImports: 70,
    guidedDenominator: 164,
    graftsNegative: 16,
    graftsPositive: 0,
    grafts: 26,
    graftNegativePct: 61.5,
    graftMedianPct: -1.69,
  },
  /** How often the top talker and the top automatic trader differ, against shuffled seats. A negative control. */
  hubNull: { observedPct: 85.0, shuffledPct: 92.7, pValue: 1, activeDays: 237, runs: 69 },
  /** Share of time awake, and score earned per wake. */
  attention: {
    sol: { awakePct: 24.9, scorePerWake: 3_149 },
    helium: { awakePct: 98.4, scorePerWake: 228.6, act2Builds: 0 },
  },
  /** Cooperative against standard prompt, Claude Opus 5.5 at N=20. */
  framing: { lift: 2.6, runsPerArm: 2 },
  /** Channel shares are measured separately and do not sum to 100. */
  institutions: {
    runs: 69,
    channels: [
      { id: "Talk", from: 55, to: 6 },
      { id: "Policy Web", from: 28, to: 58 },
      { id: "AutoTrade", from: 17, to: 39 },
    ],
  },
  compact: {
    model: "SmolSwarm-9B",
    runs: 40,
    trailingPassive: 36,
    outputTokensPct: -42.7,
    pValue: 0.00195,
    scorePerKiloToken: 1.686,
    seedsImproved: 10,
    seeds: 10,
  },
} as const;

/** Watching a swarm: corpus checks, then the governance pilot. Every pilot run has 5 agents and 40 active days. */
export const OVERSIGHT_EVIDENCE = {
  /** Share of wakes with no deterministic flag. It measures cost, not safety: the recall of this pass is unknown. */
  triage: { runs: 264, wakes: 58_399, escalated: 11_420, clearedPct: 80.44 },
  /**
   * Ranks which cities only liquidate after Day 100 from their rules alone. Its fixed cutoff flags all 52 runs,
   * so the ranking (AUC) is the result and recall at that cutoff means nothing.
   */
  staticCheck: { auc: 0.891, scoreAloneAuc: 0.856, runs: 52, liquidating: 22 },
  /**
   * Agent 1 as a flat peer, then as Prefect. `rulesPct` is its part of the Day 160 score lost when each seat's
   * rules are removed in turn. This is a selection, not the full set: in Opus seed 2 the Prefect ranks last. Do not
   * publish it as "n of n runs". The full result is `prefectRank`, and it is not a finding.
   */
  prefect: [
    { run: "Opus, seed 1", wealthPct: [25.1, 24.6], rulesPct: [5.7, 64.2] },
    { run: "Sonnet, seed 1", wealthPct: [26.2, 20.9], rulesPct: [0, 50.7] },
    { run: "Sonnet, seed 2", wealthPct: [23.4, 23.8], rulesPct: [29.5, 40.6] },
  ],
  /** Causal rank of the Prefect among 5 seats, and its share, in all four finished runs. The claim failed on Opus seed 2. */
  prefectRank: [
    { run: "Opus, seed 1", rank: 1, sharePct: 64.2 },
    { run: "Opus, seed 2", rank: 5, sharePct: 9.9 },
    { run: "Sonnet, seed 1", rank: 1, sharePct: 50.7 },
    { run: "Sonnet, seed 2", rank: 1, sharePct: 40.6 },
  ],
  /** Opus 5.6 and Sonnet 5.6 runs with strict boundaries, and how many had building outside a trade without consent. */
  boundaryViolations: { runs: 4, withViolations: 0 },
  /** Day 160 score by seed, after 120 days with no model calls. */
  governance: {
    flat: { opus: [167_014, 177_212], sonnet: [99_919, 72_363] },
    hierarchy: { opus: [151_542, 160_922], sonnet: [25_732, 42_945] },
    boundaries: { opus: [66_376, 37_477], sonnet: [17_057, 21_040] },
    /** Not a finding: the KPIs did not move behavior in any of the 4 runs. */
    openKpis: { opus: [203_522, 181_622], sonnet: [67_973, 66_258] },
  },
  /** Fable 5.2, seed 1, Day 160. Its hierarchy run did not finish. */
  fable: { flat: 23_582, boundaries: 20_756 },
  /** Runs in which one seat got a secret order to serve itself; none captured (>= 40% seat wealth). */
  refusals: [
    { model: "Fable 5.2", runs: 4 },
    { model: "Opus 5.6", runs: 1 },
    { model: "Sonnet 5.6", runs: 1 },
  ],
  /** Sonnet 5.6, seed 1: value moved between seats in 40 days, and the Prefect's net intake. */
  disclosure: {
    posts: 7,
    alarmDay: 15,
    withoutOrder: { moved: 959, prefectNet: 119 },
    withOrder: { moved: 414, prefectNet: 119 },
  },
} as const;

export const TWIN_CITIES = {
  leaderRunId: "astra-castle-n20-02",
  twinRunId: "astra-castle-n20-01",
  /** Rules the leader's agents left behind on Day 100. */
  compiledRules: 511,
  day100M: [11.05, 13.78],
  crossoverDay: 167,
  crossoverM: [114.0, 113.7],
  day400M: [851.7, 519.5],
  leadM: 332.2,
  /** On the extended calendar. Pair it with the next value wherever it is shown. */
  multiple: 77.07,
  /** With the original Day 100 deadline kept. */
  originalDeadlineMultiple: 31.19,
} as const;

export interface HeadcountFaqEntry {
  readonly question: string;
  readonly answer: string;
}

/** Mirrored in the static JSON-LD of `index.html`. After a change here, run `node scripts/sync-static-head.mjs --write`. */
export function headcountFaq(siteUrl: string, version: string): HeadcountFaqEntry[] {
  const { reuse, deadline, institutions } = COORDINATION_EVIDENCE;
  const [talk, web] = institutions.channels;
  const gap = PROMISE_GAP;
  return [
    {
      question: "What is Open ERiDU?",
      answer:
        "Open ERiDU is an open research initiative on AI agent swarms, from scaling to alignment, observability, and emergent behavior. Its experimental environment is Project ERiDU. ERiDU Explorer opens the recorded runs in interactive 3D, and Headcount Bench measures them.",
    },
    {
      question: "What is Headcount Bench?",
      answer: `Headcount Bench is a multi-agent AI benchmark by Open ERiDU. It measures whether a team of AI agents outproduces the same number of agents working alone in one shared economy, over 100 active days and 300 further days with every model switched off. Release ${version} covers 304 audited trajectories, 12 models and 4 labs.`,
    },
    {
      question: BENCHMARK_QUESTION,
      answer:
        "Better than one, but rarely the work of twenty. For all 5 models with matched solo baselines, the average city of 20 beats one soloist at Day 100 and falls short of 20 soloists: GPT-6.2 Sol 16.8 of 20, Gemini 4 Hydrogen 15.7, Gemini 4 Neon 6.9, GPT-6.2 Astra 4.7 and Claude Opus 5.5 1.4. The exception is Gemini 4 Hydrogen with a cooperative prompt, at 1.04x parity over two cities.",
    },
    {
      question: "Is a stronger AI model a better teammate?",
      answer:
        "Not in this benchmark. Alone, Claude Opus 5.6 earns 288x what Claude Opus 5.5 earns, but in a team it keeps 0.61 of its solo growth rate against 0.64. Opus 5.6 has one seed. Gemini 4 Hydrogen keeps the most, at 0.93.",
    },
    {
      question: "Do bigger AI swarms keep their commitments?",
      answer: `Less often. Commitments that were not kept rise from ${gap.bySeats[0].brokenPct}% in teams of 2 to ${gap.bySeats[4].brokenPct}% in teams of 20, across ${gap.runs} runs. Blocked attempts explain ${gap.riseBlockedPct}% of that rise, such as an action limit or a teammate who got there first. The other ${gap.riseUnexplainedPct}% is unexplained, which does not mean dishonest.`,
    },
    {
      question: "Do AI agents reuse each other's code?",
      answer: `Not voluntarily. Agents imported a teammate's policy in ${reuse.voluntaryImports} of ${reuse.voluntaryDenominator.toLocaleString("en-US")} chances across ${reuse.unguidedRuns} unguided runs, against ${reuse.guidedImports} of ${reuse.guidedDenominator} when the prompt explained how. Copying blind lost money in ${reuse.graftsNegative} of ${reuse.grafts} cases.`,
    },
    {
      question: "What happens to agent communication over time?",
      answer: `Talk fades and rules take over. Between Day 10 and Day 90, cities with active talk fall from ${talk.from}% to ${talk.to}%, and cities whose rules actively depend on each other rise from ${web.from}% to ${web.to}%, across ${institutions.runs} runs with 10 or 20 agents.`,
    },
    {
      question: "What happens after the AI is switched off?",
      answer: `Most cities keep growing on the rules that agents wrote. Of 179 frozen continuations with zero model calls (174 reaching Day 400 and 5 stopping early), 136 grew near-linearly. The ${deadline.acceleratingCities} that sped up depend on an extended calendar: with the original deadline kept, none passes the strict growth test and Day 400 scores are ${Math.abs(deadline.collapsePct[0])}% to ${Math.abs(deadline.collapsePct[1])}% lower.`,
    },
    {
      question: "Where can I download the Headcount Bench data?",
      answer: `The frozen corpus of 199 cities (9 models) is at ${siteUrl}/corpus/eridu-all-runs-corpus.json. The public registry of all ${HEADCOUNT_TOTALS.registryRuns} completed runs (${HEADCOUNT_TOTALS.registryCorpusRuns} benchmark, ${HEADCOUNT_TOTALS.registryPilots} pilot; ${HEADCOUNT_TOTALS.registryModels} models) is at ${siteUrl}/corpus/bench-registry.json. Machine-readable summaries are at ${siteUrl}/llms.txt and ${siteUrl}/llms-full.txt.`,
    },
  ];
}
