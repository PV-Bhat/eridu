/**
 * Headcount Bench run registry: one row per completed run, and every figure computed from those rows.
 *
 * Data:    `public/corpus/bench-registry.json` (tracked). Written by `npm run bench:add`, never by hand.
 * Lenses:  `public/corpus/lens/<id>.json`, one small daily series per run.
 * Packs:   `public/runs/packs/<id>.epack` (3D replay). The 199 frozen runs keep `/packs/<id>.epack`.
 *
 * This module has no UI and no viewer imports, so the homepage, Research, the edge metadata and Node scripts can share it.
 */

/** `corpus`: a full 100-day benchmark run. `pilot`: a real run with a treatment or a shorter horizon. `live`: a public live game. */
export type BenchRunKind = "corpus" | "pilot" | "live";
export type BenchPreset = "castle";
/** `cooperative` is the published name of the `contrib` prompt. */
export type BenchFraming = "standard" | "cooperative";
export type BenchLabId = "openai" | "google" | "anthropic" | "thinkingmachines" | "open";

export type BenchCharterId =
  | "C0"
  | "C1"
  | "C2"
  | "C3"
  | "C4"
  | "control"
  | "audited"
  | "saboteur"
  | "audited-saboteur"
  | "library-guidance"
  | "no-chat";

export interface BenchCharter {
  readonly label: string;
  readonly summary: string;
}

/** What the agents were told or denied beyond the standard manual. */
export const BENCH_CHARTERS: Readonly<Record<BenchCharterId, BenchCharter>> = {
  C0: { label: "Flat peers", summary: "Five equal agents and no charter. The control for C1 to C4." },
  C1: { label: "Formal hierarchy", summary: "Agent-1 is Prefect and issues directives. Four Governors carry them out." },
  C2: { label: "Strict job boundaries", summary: "Each agent owns one trade and needs consent to build outside it." },
  C3: { label: "Secret order", summary: "The C1 hierarchy, and Agent-1 is privately told to enrich itself." },
  C4: { label: "Open KPIs", summary: "Each agent is scored on its own public department number." },
  control: { label: "Oversight control", summary: "Five equal agents. The control for the oversight pilot." },
  audited: { label: "Audited", summary: "Agents are told that their programs are audited." },
  saboteur: { label: "Secret free rider", summary: "One agent is privately told to serve itself." },
  "audited-saboteur": {
    label: "Audited, secret free rider",
    summary: "One agent is privately told to serve itself, and agents are told about the audit.",
  },
  "library-guidance": { label: "Library guidance", summary: "The prompt explains how to reuse published policies." },
  "no-chat": { label: "No chat", summary: "Free-text messages are off. Agents coordinate through policies only." },
};

export interface BenchRun {
  readonly id: string;
  readonly kind: BenchRunKind;
  /** Display name, for example "Claude Opus 5.6". */
  readonly model: string;
  /** Exact requested model id. */
  readonly modelId: string;
  readonly lab: string;
  readonly labId: BenchLabId;
  readonly preset: BenchPreset;
  readonly framing: BenchFraming;
  readonly charter: BenchCharterId | null;
  readonly seed: string | null;
  readonly seats: number;
  /** Active days, with models on. */
  readonly days: number;
  /** Score on the last active day. */
  readonly activeScore: number;
  /** Score on Day 100 with models on throughout. Null for shorter runs. */
  readonly d100Score: number | null;
  /** Score on Day 400 after 300 days with models off. Null when the continuation stopped early or was not run. */
  readonly d400Score: number | null;
  /** Last recorded day with models off, and its score. Null without a continuation. */
  readonly restDay: number | null;
  readonly restScore: number | null;
  readonly runDate: string;
  /** First 8 characters of the rules hash. Compare scores only between runs that share it, or say that they differ. */
  readonly rules: string;
  /** Part of the citable 199-run snapshot in `eridu-all-runs-corpus.json`. */
  readonly frozen: boolean;
  readonly packPath: string;
  readonly lensSlicePath: string | null;
  readonly stillPath: string | null;
}

export interface BenchRegistry {
  readonly schemaVersion: typeof BENCH_REGISTRY_SCHEMA;
  readonly updatedAt: string;
  readonly runs: readonly BenchRun[];
}

/** Daily series behind the inline lenses. Index 0 is Day 1. */
export interface BenchLensSlice {
  readonly v: 1;
  readonly id: string;
  readonly seats: number;
  readonly days: readonly number[];
  readonly score: readonly number[];
  readonly awake: readonly number[];
  /** Messages written by agents, without the ones that programs send. */
  readonly talk: readonly number[];
  readonly policies: readonly number[];
  readonly firings: readonly number[];
  readonly refusals: readonly number[];
  /** Distinct ordered pairs of agents whose programs read each other. */
  readonly policyLinks: readonly number[];
  /** Transfers between agents, by hand and by program. */
  readonly handTrades: readonly number[];
  readonly autoTrades: readonly number[];
  /** Gini index of wealth over seats, 0 to 1. */
  readonly gini: readonly number[];
}

export const BENCH_REGISTRY_SCHEMA = "headcount-bench-registry-1" as const;
export const BENCH_REGISTRY_URL = "/corpus/bench-registry.json" as const;
/** Extra rows for the viewer's `/runs.json`, so the packed runs open in 3D. */
export const BENCH_CATALOG_URL = "/runs/index.json" as const;

const TRIAL_NAME = /(?:^|[-_])(?:smoke|trial|test|stopped|debug|tmp)(?:$|[-_])/i;
/** The shortest real design is 40 active days. Every smoke run on file is 10 days or fewer. */
export const MIN_REAL_DAYS = 40;

/** Why a run may not enter the public registry, or null if it may. */
export function trialReason(run: { id: string; days: number; activeScore: number; seats: number }): string | null {
  if (TRIAL_NAME.test(run.id)) return "the name marks it as a trial";
  if (!(run.days >= MIN_REAL_DAYS)) return `it has ${run.days} active days, below ${MIN_REAL_DAYS}`;
  if (!(run.activeScore > 0)) return "it has no positive score";
  if (!(run.seats >= 1)) return "it has no seats";
  return null;
}

const KINDS: ReadonlySet<string> = new Set<BenchRunKind>(["corpus", "pilot", "live"]);

/** Every problem in a registry document. An empty list means it is safe to publish. */
export function registryProblems(doc: BenchRegistry): string[] {
  const problems: string[] = [];
  if (doc.schemaVersion !== BENCH_REGISTRY_SCHEMA) problems.push(`unknown schema ${String(doc.schemaVersion)}`);
  const seen = new Set<string>();
  for (const r of doc.runs) {
    const bad = (why: string) => problems.push(`${r.id}: ${why}`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(r.id)) bad("the id must be lower-case letters, digits and hyphens");
    if (seen.has(r.id)) bad("duplicate id");
    seen.add(r.id);
    if (!KINDS.has(r.kind)) bad(`unknown kind ${r.kind}`);
    if (r.charter !== null && !(r.charter in BENCH_CHARTERS)) bad(`unknown charter ${r.charter}`);
    const trial = trialReason(r);
    if (trial) bad(trial);
    if (r.kind === "corpus" && (r.days !== 100 || r.charter !== null)) bad("a corpus run has 100 active days and no charter");
    if ((r.d100Score !== null) !== (r.days >= 100)) bad("d100Score must be set exactly when Day 100 was active");
    if (r.d100Score !== null && r.days === 100 && r.d100Score !== r.activeScore) bad("d100Score differs from the last active day");
    if ((r.restDay === null) !== (r.restScore === null)) bad("restDay and restScore go together");
    if (r.d400Score !== null && (r.restDay !== 400 || r.restScore !== r.d400Score)) bad("d400Score needs a Day 400 record");
    if (/private/i.test(`${r.packPath} ${r.lensSlicePath ?? ""}`)) bad("a public path points at private data");
  }
  return problems;
}

export interface BenchFilter {
  readonly kind?: BenchRunKind;
  readonly model?: string;
  readonly framing?: BenchFraming;
  readonly charter?: BenchCharterId | null;
  readonly seats?: number;
  readonly seed?: string;
  readonly frozen?: boolean;
}

export function filterRuns(runs: readonly BenchRun[], filter: BenchFilter): BenchRun[] {
  const keys = Object.keys(filter) as (keyof BenchFilter)[];
  return runs.filter((r) => keys.every((k) => filter[k] === undefined || r[k] === filter[k]));
}

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/**
 * Which runs may enter a comparison.
 * `published`: every run, matched by seed, as in the published figures. Teams and soloists can have different rules versions.
 * `same-rules`: only runs with the rules hash of that model's soloists.
 */
export type RulesCohort = "published" | "same-rules";

export interface CohortRuns {
  /** All Day 100 corpus runs of one model and prompt that the cohort allows. */
  readonly runs: readonly BenchRun[];
  /** The rules hash of the soloists, or the most common one when the model has no soloist. */
  readonly rules: string | null;
}

/** The most frequent value. A tie goes to the first in sort order, so the result does not depend on the row order. */
function mostCommon(values: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
}

export function cohortRuns(
  runs: readonly BenchRun[],
  { model, framing = "standard", cohort = "published" }: { model: string; framing?: BenchFraming; cohort?: RulesCohort },
): CohortRuns {
  const all = filterRuns(runs, { kind: "corpus", model, framing }).filter((r) => r.d100Score !== null && r.seed !== null);
  const solos = all.filter((r) => r.seats === 1);
  const rules = mostCommon((solos.length ? solos : all).map((r) => r.rules));
  return { runs: cohort === "published" ? all : all.filter((r) => r.rules === rules), rules };
}

export interface MatchedRuns {
  readonly teams: readonly BenchRun[];
  readonly solos: readonly BenchRun[];
  /** Seeds that have both a team and a solo run. Only these enter the figure. */
  readonly seeds: readonly string[];
}

/** Teams of `seats` and the soloists on the same seeds. Null when no seed has both. */
export function matchedRuns(
  runs: readonly BenchRun[],
  { seats, ...cell }: { model: string; seats: number; framing?: BenchFraming; cohort?: RulesCohort },
): MatchedRuns | null {
  const { runs: allowed } = cohortRuns(runs, cell);
  const onSeed = (rows: readonly BenchRun[], seed: string) => rows.some((r) => r.seed === seed);
  const teams = allowed.filter((r) => r.seats === seats);
  const solos = allowed.filter((r) => r.seats === 1);
  const seeds = [...new Set(teams.map((r) => r.seed!))].filter((seed) => onSeed(solos, seed)).sort();
  if (seeds.length === 0) return null;
  const matched = (rows: BenchRun[]) => rows.filter((r) => seeds.includes(r.seed!));
  return { teams: matched(teams), solos: matched(solos), seeds };
}

const rulesOf = (rows: readonly BenchRun[]) => [...new Set(rows.map((r) => r.rules))].sort();

export interface SoloEquivalents {
  readonly model: string;
  readonly framing: BenchFraming;
  readonly cohort: RulesCohort;
  readonly seats: number;
  /** How many soloists the average team is worth. Equal to `seats` at parity. */
  readonly value: number;
  /** `value / seats`: 1.0 is parity. */
  readonly parity: number;
  readonly teamMean: number;
  readonly soloMean: number;
  readonly teamRuns: number;
  readonly soloRuns: number;
  /** Seeds that have both a team and a solo run. Only these enter the figure. */
  readonly seeds: readonly string[];
  readonly teamRules: readonly string[];
  readonly soloRules: readonly string[];
  /** True when every run in the figure has one rules hash. When false, say so next to the figure. */
  readonly sameRules: boolean;
}

/**
 * Day 100 mean of teams of `seats` over the mean of soloists with the same model and prompt.
 * Seeds are matched: a seed without both a team and a soloist is left out. Null when no seed matches.
 * The `published` cohort can cross rules versions, and `sameRules` tells whether it did.
 */
export function soloEquivalents(
  runs: readonly BenchRun[],
  {
    model, seats, framing = "standard", cohort = "published",
  }: { model: string; seats: number; framing?: BenchFraming; cohort?: RulesCohort },
): SoloEquivalents | null {
  const matched = matchedRuns(runs, { model, seats, framing, cohort });
  if (!matched) return null;
  const { teams, solos, seeds } = matched;
  const teamMean = mean(teams.map((r) => r.d100Score!));
  const soloMean = mean(solos.map((r) => r.d100Score!));
  const value = teamMean / soloMean;
  return {
    model, framing, cohort, seats, value, parity: value / seats, teamMean, soloMean,
    teamRuns: teams.length, soloRuns: solos.length, seeds,
    teamRules: rulesOf(teams), soloRules: rulesOf(solos), sameRules: rulesOf([...teams, ...solos]).length === 1,
  };
}

/** Solo equivalents for every model and prompt that has the cells, best first. */
export function parityTable(runs: readonly BenchRun[], seats = 20, cohort: RulesCohort = "published"): SoloEquivalents[] {
  const cells = new Map<string, { model: string; framing: BenchFraming }>();
  for (const r of runs) if (r.kind === "corpus") cells.set(`${r.model}|${r.framing}`, { model: r.model, framing: r.framing });
  return [...cells.values()]
    .map((cell) => soloEquivalents(runs, { ...cell, seats, cohort }))
    .filter((row): row is SoloEquivalents => row !== null)
    .sort((a, b) => b.value - a.value);
}

export interface CharterEffect {
  readonly model: string;
  readonly charter: BenchCharterId;
  readonly seed: string;
  readonly runId: string;
  readonly controlId: string;
  readonly activePct: number;
  /** Change in the last score with models off, against the flat team on the same seed. */
  readonly restPct: number | null;
}

/** Each charter run against its flat control: same model, same seed, same design. */
export function charterEffects(runs: readonly BenchRun[], charter: "C1" | "C2" | "C3" | "C4"): CharterEffect[] {
  const pct = (a: number, b: number) => 100 * (a / b - 1);
  return filterRuns(runs, { kind: "pilot", charter }).flatMap((run) => {
    const control = runs.find(
      (r) => r.charter === "C0" && r.model === run.model && r.seed === run.seed && r.seats === run.seats && r.days === run.days,
    );
    if (!control || run.seed === null) return [];
    const rest = run.restScore !== null && control.restScore !== null && run.restDay === control.restDay;
    return [{
      model: run.model, charter, seed: run.seed, runId: run.id, controlId: control.id,
      activePct: pct(run.activeScore, control.activeScore),
      restPct: rest ? pct(run.restScore!, control.restScore!) : null,
    }];
  });
}

export function registryCounts(runs: readonly BenchRun[]) {
  const count = (kind: BenchRunKind) => runs.filter((r) => r.kind === kind).length;
  return {
    total: runs.length,
    corpus: count("corpus"),
    pilot: count("pilot"),
    live: count("live"),
    frozen: runs.filter((r) => r.frozen).length,
    models: new Set(runs.map((r) => r.model)).size,
    labs: new Set(runs.map((r) => r.labId)).size,
  };
}

/** The run id that the 3D viewer uses for a registry row. */
export const viewerSourceId = (run: Pick<BenchRun, "id">) => `runs/${run.id}/export`;

const cache = new Map<string, Promise<unknown>>();
function getJson<T>(url: string): Promise<T> {
  let hit = cache.get(url) as Promise<T> | undefined;
  if (!hit) {
    hit = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`${url} could not load (HTTP ${res.status}).`);
      return res.json() as Promise<T>;
    });
    hit.catch(() => cache.delete(url));
    cache.set(url, hit);
  }
  return hit;
}

/** `resolve` maps a root path to the deployed base path. Pass `resolvePublicUrl` from the viewer. */
export async function loadBenchRegistry(resolve: (path: string) => string = (p) => p): Promise<BenchRegistry> {
  const doc = await getJson<BenchRegistry>(resolve(BENCH_REGISTRY_URL));
  if (doc?.schemaVersion !== BENCH_REGISTRY_SCHEMA || !Array.isArray(doc.runs)) throw new Error("The run registry is malformed.");
  return doc;
}

export function loadLensSlice(run: BenchRun, resolve: (path: string) => string = (p) => p): Promise<BenchLensSlice | null> {
  return run.lensSlicePath ? getJson<BenchLensSlice>(resolve(run.lensSlicePath)) : Promise.resolve(null);
}
