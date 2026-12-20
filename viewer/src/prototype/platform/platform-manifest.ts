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

export const FEATURE = {
  run: "astra-castle-n20-02",
  day: 100,
  episode: 1,
  manifest: "/episodes/ep1.json",
  pack: "/episodes/ep1-faststart.epack",
  title: "The Minds Went Quiet",
  facts: "GPT-6.2 Astra · 20 agents · 400 days · 7 min",
} as const;

export function heroRun(runs: readonly RunOption[]) {
  return runs.find(run => run.name === FEATURE.run && run.days >= FEATURE.day);
}

export async function fetchEpisode(signal: AbortSignal) {
  const res = await fetch(resolvePublicUrl(FEATURE.manifest), { signal });
  if (!res.ok) throw new Error(`Episode 1 could not load (HTTP ${res.status}).`);
  const { manifest, errors } = validateEpisodeManifest(await res.json());
  if (!manifest || manifest.runId !== FEATURE.run || manifest.number !== FEATURE.episode) {
    throw new Error(errors[0] ?? "The episode does not match the featured replay.");
  }
  return manifest;
}

// Keep the sparse bundle separate from the complete run. The ordinary packed
// loader otherwise treats the array index as a day when a keyframe is absent.
const fastSource = "episodes/ep1-faststart";
let keyDays: Promise<number[]> | undefined;
async function loadKeyDays() {
  const res = await fetch(resolvePublicUrl("/episodes/ep1-chapters-index.json"));
  if (!res.ok) throw new Error(`Episode index unavailable (HTTP ${res.status}).`);
  const index = await res.json();
  if (index.runId !== FEATURE.run || !Array.isArray(index.fastStartPack?.keyDays)) {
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
  if (run?.name !== FEATURE.run) return loadResearchDay(...args);
  emitPlatformDayProgress(day, null);
  const trackedProgress: typeof progress = (fraction) => {
    const clean = typeof fraction === "number" && Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : null;
    emitPlatformDayProgress(day, clean);
    progress?.(fraction);
  };
  try {
    const days = await (keyDays ??= loadKeyDays().catch(error => { keyDays = undefined; throw error; }));
    signal?.throwIfAborted();
    if (days.includes(day)) {
      registerPackedRunUrl(fastSource, FEATURE.pack);
      const frame = await loadResearchDay(fastSource, day, signal, false, trackedProgress);
      if (frame.runName !== run.name || frame.day !== day) throw new Error("Unexpected episode keyframe.");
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
