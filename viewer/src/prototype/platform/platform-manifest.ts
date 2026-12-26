import { PROJECT_ERIDU_VERSION } from "../brand-intro";
import type { RunOption } from "../types";
import { CORPUS_FACTS } from "../corpus-facts";
import { isCorpusOnlyRun, loadResearchDay, registerPackedRunUrl, resolvePublicUrl } from "../run-adapter";
import { validateEpisodeManifest } from "../episode/episode-manifest";

/**
 * Canonical frozen-benchmark corpus metadata exposed to platform routes & manifests.
 * Sourced directly from `CORPUS_FACTS` so zero denominators drift across Home, Atlas, or Research.
 */
export const PLATFORM_CORPUS_MANIFEST = {
  schemaVersion: CORPUS_FACTS.schemaVersion,
  frozenAt: CORPUS_FACTS.frozenAt,
  completeWorlds: CORPUS_FACTS.totalCompleteRuns,
  standardRuns: CORPUS_FACTS.totalStandardRuns,
  cooperativeRuns: CORPUS_FACTS.totalContribRuns,
  continuations: CORPUS_FACTS.totalContinuations,
  plottedContinuations: CORPUS_FACTS.primaryPlottedContinuations,
  nonPlottedContinuations: CORPUS_FACTS.nonPlottedContinuations,
  excludedIncompleteRuns: CORPUS_FACTS.excludedIncompleteRuns,
  ruleCohortCount: CORPUS_FACTS.ruleCohortCount,
  soloControlModels: CORPUS_FACTS.soloControlModelCount,
  largeNetworkRunsAudited: CORPUS_FACTS.largeNetworkRunsAudited,
  models: CORPUS_FACTS.modelCount,
  labs: CORPUS_FACTS.labCount,
  figures: CORPUS_FACTS.figureCount,
} as const;

export const VERSION = PROJECT_ERIDU_VERSION;
export const CANONICAL_URL = "https://openeridu.com" as const;

export const OPEN_ERIDU_IDENTITY = {
  platformName: "Open ERiDU",
  mission: "An open research environment for AI agent swarms, from scaling to alignment, observability, and emergent behavior",
  flagshipName: "Project ERiDU",
  flagshipSubtitle: "3D Civilization Observatory, Replay Viewer & Creator Studio",
  coreQuestion: "Can twenty AIs build a better city than one?",
  coreStatement: "Twenty AIs beat one, but rarely do the work of twenty.",
  version: VERSION,
  canonicalUrl: CANONICAL_URL,
} as const;

export interface SoloEquivalentBar {
  readonly id: string;
  readonly modelName: string;
  readonly shortName: string;
  readonly labId: "openai" | "google" | "anthropic";
  readonly labName: string;
  readonly teamAverage: string;
  readonly soloAverage: string;
  readonly score: number;
  readonly maxScore: number;
  readonly runId: string;
  readonly logo: string;
  readonly color: string;
  readonly note?: string;
}

/**
 * Canonical 5-Bar Solo-Equivalent Benchmark at N=20 (matched seeds {1, 2} pooled sum ratio,
 * standard instructions; "A perfect team would score 20"). Shared by Landing & Findings.
 */
export const SOLO_EQUIVALENT_N20: readonly SoloEquivalentBar[] = [
  {
    id: "sol",
    teamAverage: "1.33M",
    soloAverage: "79K",
    modelName: "GPT-6.2 Sol",
    shortName: "GPT-6.2 Sol",
    labId: "openai",
    labName: "OpenAI",
    score: 16.8,
    maxScore: 20,
    runId: "sol-castle-n20-01",
    logo: "/brand/models/openai.svg",
    color: "#0f766e",
  },
  {
    id: "hydrogen",
    teamAverage: "306K",
    soloAverage: "19K",
    modelName: "Gemini 4 Hydrogen",
    shortName: "Gemini 4 Hydrogen",
    labId: "google",
    labName: "Google DeepMind",
    score: 15.7,
    maxScore: 20,
    runId: "hydrogen-castle-n20-01",
    logo: "/brand/models/gemini-color.svg",
    color: "#4338ca",
    note: "18.2 across 6 runs. A cooperative prompt reaches 1.04x parity.",
  },
  {
    id: "neon",
    teamAverage: "685K",
    soloAverage: "100K",
    modelName: "Gemini 4 Neon",
    shortName: "Gemini 4 Neon",
    labId: "google",
    labName: "Google DeepMind",
    score: 6.9,
    maxScore: 20,
    runId: "neon-castle-n20-01",
    logo: "/brand/models/gemini-color.svg",
    color: "#0369a1",
  },
  {
    id: "astra",
    teamAverage: "12.4M",
    soloAverage: "2.64M",
    modelName: "GPT-6.2 Astra",
    shortName: "GPT-6.2 Astra",
    labId: "openai",
    labName: "OpenAI",
    score: 4.7,
    maxScore: 20,
    runId: "astra-castle-n20-02",
    logo: "/brand/models/openai.svg",
    color: "#047857",
    note: "Episode 1 city",
  },
  {
    id: "opus",
    teamAverage: "20K",
    soloAverage: "14K",
    modelName: "Claude Opus 5.5",
    shortName: "Claude Opus 5.5",
    labId: "anthropic",
    labName: "Anthropic",
    score: 1.4,
    maxScore: 20,
    runId: "opus-castle-n20-01",
    logo: "/brand/models/claude-color.svg",
    color: "#be3a34",
  },
] as const;

import { DEFAULT_EPISODE, getEpisodeById } from "./episode-registry";

export function heroRun(runs: readonly RunOption[], story = DEFAULT_EPISODE) {
  return runs.find(run => run.name === story.runId && run.days >= story.day);
}

export async function fetchEpisode(signal: AbortSignal, story = DEFAULT_EPISODE) {
  if (story.status !== "playable") throw new Error("In production");
  const res = await fetch(resolvePublicUrl(story.manifestUrl), { signal });
  if (!res.ok) throw new Error(`Episode ${story.number} could not load (HTTP ${res.status}).`);
  const { manifest, errors } = validateEpisodeManifest(await res.json());
  if (!manifest || manifest.runId !== story.runId || manifest.number !== story.number) {
    throw new Error(errors[0] ?? "The episode does not match the featured replay.");
  }
  return manifest;
}

// Keep the sparse bundle separate from the complete run. The ordinary packed
// loader otherwise treats the array index as a day when a keyframe is absent.
const keyDays = new Map<string,Promise<number[]>>();
async function loadKeyDays(story: typeof DEFAULT_EPISODE) {
  const res = await fetch(resolvePublicUrl(story.chaptersIndexUrl!));
  if (!res.ok) throw new Error(`Episode index unavailable (HTTP ${res.status}).`);
  const index = await res.json();
  if (index.runId !== story.runId || !Array.isArray(index.fastStartPack?.keyDays)) {
    throw new Error("The episode index does not match the featured replay.");
  }
  return index.fastStartPack.keyDays as number[];
}

const platformDayProgressListeners = new Set<(info: { day: number; fraction: number | null }) => void>();

/** Subscribe to real byte-load progress reported by `loadPlatformDay` for the featured episode run. */
export function onPlatformDayProgress(
  listener: (info: { day: number; fraction: number | null }) => void,
): () => void {
  platformDayProgressListeners.add(listener);
  return () => {
    platformDayProgressListeners.delete(listener);
  };
}

function emitPlatformDayProgress(day: number, fraction: number | null): void {
  for (const fn of platformDayProgressListeners) {
    try {
      fn({ day, fraction });
    } catch {
      /* ignore listener errors */
    }
  }
}

export async function loadPlatformDay(run: RunOption | undefined, ...args: Parameters<typeof loadResearchDay>) {
  const [source, day, signal, noCache, progress] = args;
  const story = getEpisodeById(run?.name ?? source);
  if (!story?.fastStartSourceId || !story.chaptersIndexUrl) return loadResearchDay(...args);
  const fastSource = story.fastStartSourceId;
  emitPlatformDayProgress(day, null);
  const trackedProgress: typeof progress = (fraction) => {
    const clean = typeof fraction === "number" && Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : null;
    emitPlatformDayProgress(day, clean);
    progress?.(fraction);
  };
  try {
    if (!keyDays.has(story.id)) keyDays.set(story.id, loadKeyDays(story).catch(error => { keyDays.delete(story.id); throw error; }));
    const days = await keyDays.get(story.id)!;
    signal?.throwIfAborted();
    if (days.includes(day)) {
      registerPackedRunUrl(fastSource, story.packUrl);
      const frame = await loadResearchDay(fastSource, day, signal, false, trackedProgress);
      if (frame.runName !== story.runId || frame.day !== day) throw new Error("Unexpected episode keyframe.");
      emitPlatformDayProgress(day, 1);
      return frame.sourceId === source ? frame : { ...frame, sourceId: source };
    }
    if (isCorpusOnlyRun(run)) throw new Error(`Day ${day} is outside the episode pack. Open the full replay to see it.`);
  } catch (error) {
    if (signal?.aborted || isCorpusOnlyRun(run)) throw error;
    // Local archives and full packs can still play when the fast start is unavailable.
  }
  const frame = await loadResearchDay(source, day, signal, noCache, trackedProgress);
  emitPlatformDayProgress(day, 1);
  return frame;
}
