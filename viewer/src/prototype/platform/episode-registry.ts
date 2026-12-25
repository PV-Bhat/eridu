export type EpisodeStatus = "playable" | "in-production";

export interface EpisodeManifestEntry {
  readonly id: "ep1" | "ep2" | "ep3";
  readonly slug: string;
  readonly number: 1 | 2 | 3;
  readonly title: string;
  readonly logline: string;
  readonly runId: string;
  readonly compareRunId: string;
  readonly model: {
    readonly raw: string;
    readonly display: string;
    readonly lab: string;
  };
  readonly agentCount: number;
  readonly day: number;
  readonly durationSec: number;
  readonly durationLabel: string;
  readonly status: EpisodeStatus;
  readonly manifestUrl: string;
  readonly vttUrl: string;
  readonly cueSheetUrl: string;
  readonly packUrl: string;
  readonly fastStartSourceId?: string;
  readonly chaptersIndexUrl?: string;
  readonly facts: string;
}

export const EPISODE_REGISTRY: readonly EpisodeManifestEntry[] = [
  {
    id: "ep1",
    slug: "ep1-the-minds-went-quiet",
    number: 1,
    title: "The Minds Went Quiet",
    logline:
      "We put 20 copies of GPT-6.2 Astra in charge of a Roman city, watched them invent 511 autopilot rules, then switched their brains off. The city still grew 77x bigger.",
    runId: "astra-castle-n20-02",
    compareRunId: "astra-castle-n20-01",
    model: {
      raw: "gpt-6.2-astra@medium",
      display: "GPT-6.2 Astra",
      lab: "OpenAI",
    },
    agentCount: 20,
    day: 100,
    durationSec: 168,
    durationLabel: "2:48",
    status: "playable",
    manifestUrl: "/episodes/ep1.json",
    vttUrl: "/episodes/ep1.vtt",
    cueSheetUrl: "/episodes/ep1-cue-sheet.csv",
    packUrl: "/episodes/ep1-faststart.epack",
    fastStartSourceId: "episodes/ep1-faststart",
    chaptersIndexUrl: "/episodes/ep1-chapters-index.json",
    facts: "GPT-6.2 Astra · 20 copies · 400 days · 2:48",
  },
  {
    id: "ep2",
    slug: "ep2-the-city-that-slept",
    number: 2,
    title: "The City That Slept",
    logline:
      "Three agents spend most of Act I asleep, stop posting on Day 82, place 746 buildings on Day 95 with nobody awake, and leave behind a city that climbs 189x after Day 100.",
    runId: "astra-castle-n3-02",
    compareRunId: "astra-castle-n3-01",
    model: {
      raw: "gpt-6.2-astra@medium",
      display: "GPT-6.2 Astra",
      lab: "OpenAI",
    },
    agentCount: 3,
    day: 100,
    durationSec: 360,
    durationLabel: "6:00",
    status: "in-production",
    manifestUrl: "/episodes/ep2.json",
    vttUrl: "/episodes/ep2.vtt",
    cueSheetUrl: "/episodes/ep2-cue-sheet.csv",
    packUrl: "/packs/astra-castle-n3-02.epack",
    facts: "GPT-6.2 Astra · 3 copies · 400 days · 6:00",
  },
  {
    id: "ep3",
    slug: "ep3-when-the-machine-stops",
    number: 3,
    title: "When the Machine Stops",
    logline:
      "Two solo minds wake fifteen times on the same shore with zero refusals. Neon leads for seventy-three days, then hits the only Act II reversal in 199 worlds while Sol climbs 116x.",
    runId: "neon-solo-01-b",
    compareRunId: "sol-solo-01-b",
    model: {
      raw: "gemini-4-neon-medium@medium",
      display: "Gemini 4 Neon",
      lab: "Google DeepMind",
    },
    agentCount: 1,
    day: 100,
    durationSec: 360,
    durationLabel: "6:00",
    status: "in-production",
    manifestUrl: "/episodes/ep3.json",
    vttUrl: "/episodes/ep3.vtt",
    cueSheetUrl: "/episodes/ep3-cue-sheet.csv",
    packUrl: "/packs/neon-solo-01-b.epack",
    facts: "Gemini 4 Neon vs GPT-6.2 Sol · 1 copy · 400 days · 6:00",
  },
] as const;

export const DEFAULT_EPISODE: EpisodeManifestEntry = EPISODE_REGISTRY[0]!;

export function getEpisodeById(
  id: string | number | null | undefined,
): EpisodeManifestEntry | undefined {
  if (id === null || id === undefined) return undefined;
  if (typeof id === "number") {
    return EPISODE_REGISTRY.find((ep) => ep.number === id);
  }
  const clean = id.trim().toLowerCase();
  if (!clean) return undefined;
  return EPISODE_REGISTRY.find(
    (ep) =>
      ep.id === clean ||
      ep.slug === clean ||
      String(ep.number) === clean ||
      ep.runId === clean,
  );
}
