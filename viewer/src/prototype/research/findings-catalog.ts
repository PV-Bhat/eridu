import type { ShowcaseCameraPreset } from "../scene";
import type { InfoView } from "../types";

export interface FindingBinding {
  readonly id: string;
  readonly claim: string;
  readonly runId: string;
  readonly compareRunId?: string;
  readonly day: number;
  readonly era: "act1" | "act2";
  readonly lens: InfoView;
  readonly camera: { readonly preset: ShowcaseCameraPreset } | { readonly seat: string };
  readonly metric: { readonly label: string; readonly value: string };
  readonly role: "subject" | "example";
  readonly caveat?: string;
}

export const ACT2_HONESTY_CAVEAT =
  "Buildings shown are from Day 100. Days 101 to 400 record the score only." as const;

export const FINDINGS_CATALOG: readonly FindingBinding[] = [
  {
    id: "parity",
    claim: "No model's average team of 20 matched 20 soloists",
    runId: "sol-castle-n20-01",
    day: 100,
    era: "act1",
    lens: "score",
    camera: { preset: "overview" },
    metric: { label: "Best N=20 mean", value: "16.8 of 20" },
    role: "example",
    caveat: "5 of 9 models have matched standard N=1 solo baselines and N=20 runs.",
  },
  {
    id: "beat-parity",
    claim: "One Hydrogen city did beat parity",
    runId: "hydrogen-castle-n20-06",
    day: 100,
    era: "act1",
    lens: "score",
    camera: { preset: "skyline" },
    metric: { label: "Solo equivalents", value: "22.0 of 20" },
    role: "subject",
    caveat: "Highest single Hydrogen N=20 city; the 6-run mean is 18.2 of 20.",
  },
  {
    id: "opus-gap",
    claim: "Opus teams kept the least solo output",
    runId: "opus-castle-n20-01",
    day: 100,
    era: "act1",
    lens: "agents",
    camera: { preset: "overview" },
    metric: { label: "Solo equivalents", value: "1.4 of 20" },
    role: "example",
  },
  {
    id: "soloist",
    claim: "The best soloist was not the best teammate",
    runId: "astra-castle-n10-01",
    compareRunId: "astra-castle-n10-02",
    day: 100,
    era: "act1",
    lens: "score",
    camera: { preset: "citadel" },
    metric: { label: "Solo vs N=10 mean", value: "2.64M solo, 1.80M for ten" },
    role: "example",
  },
  {
    id: "richest",
    claim: "The richest Day 100 city",
    runId: "astra-castle-n20-01",
    day: 100,
    era: "act1",
    lens: "city",
    camera: { preset: "skyline" },
    metric: { label: "Day 100 score", value: "13,780,860" },
    role: "subject",
  },
  {
    id: "overtake",
    claim: "The city that was behind won",
    runId: "astra-castle-n20-02",
    compareRunId: "astra-castle-n20-01",
    day: 167,
    era: "act2",
    lens: "score",
    camera: { preset: "citadel" },
    metric: { label: "Day 400 score", value: "851.7M vs 519.5M" },
    role: "subject",
    caveat: ACT2_HONESTY_CAVEAT,
  },
  {
    id: "peak",
    claim: "Three agents left the fastest-growing city",
    runId: "astra-castle-n3-02",
    day: 400,
    era: "act2",
    lens: "awake",
    camera: { preset: "citadel" },
    metric: { label: "Act II multiple", value: "189.3x" },
    role: "subject",
    caveat: ACT2_HONESTY_CAVEAT,
  },
  {
    id: "accelerate",
    claim: "12 of 179 cities sped up without AI",
    runId: "sol-solo-01-b",
    day: 400,
    era: "act2",
    lens: "policies",
    camera: { preset: "skyline" },
    metric: { label: "Act II multiple", value: "116.5x" },
    role: "example",
    caveat: ACT2_HONESTY_CAVEAT,
  },
  {
    id: "stall",
    claim: "Some cities simply stop",
    runId: "neon-castle-n3-01",
    day: 163,
    era: "act2",
    lens: "score",
    camera: { preset: "industrial" },
    metric: { label: "At Day 163 ceiling", value: "1.83x" },
    role: "example",
    caveat: ACT2_HONESTY_CAVEAT,
  },
  {
    id: "reversal",
    claim: "One city in 179 went backwards",
    runId: "neon-solo-01-b",
    day: 139,
    era: "act2",
    lens: "score",
    camera: { preset: "citadel" },
    metric: { label: "Act II regime", value: "Sole reversal" },
    role: "subject",
    caveat: ACT2_HONESTY_CAVEAT,
  },
  {
    id: "framing",
    claim: "Cooperative prompts lifted Opus teams",
    runId: "opus-contrib-n20-02",
    compareRunId: "opus-castle-n20-01",
    day: 100,
    era: "act1",
    lens: "trade",
    camera: { preset: "harbor" },
    metric: { label: "Cooperative lift", value: "2.6x, two runs each" },
    role: "example",
    caveat: "Matched N=20 cohort comparing two cooperative-prompt cities against two standard cities.",
  },
  {
    id: "imports",
    claim: "Nobody borrowed a shared policy unprompted",
    runId: "astra-castle-n20-02",
    day: 45,
    era: "act1",
    lens: "policies",
    camera: { preset: "overview" },
    metric: { label: "Voluntary imports", value: "0 of 3,485" },
    role: "example",
    caveat:
      "18 unguided runs, 0 inspections. Copying blind is no fix: 16 of 26 rules grafted without changes (61.5%) lost wealth and none gained.",
  },
  {
    id: "institutionalization",
    claim: "Talk gives way to written rules",
    runId: "astra-castle-n20-02",
    day: 13,
    era: "act1",
    lens: "signals",
    camera: { preset: "overview" },
    metric: { label: "Direct talk, early to late", value: "55% to 6%" },
    role: "example",
    caveat:
      "Policy Web rises from 28% to 58% and AutoTrade from 17% to 39%. The top talker and top automatic trader differ on 85.0% of active days, below the 92.7% that shuffled seats give (p = 1.000), so that gap is not a finding.",
  },
] as const;

export const FINDINGS_BY_ID: ReadonlyMap<string, FindingBinding> = new Map(
  FINDINGS_CATALOG.map((item) => [item.id, item]),
);

export function getFindingById(id: string | null | undefined): FindingBinding | undefined {
  if (!id) return undefined;
  return FINDINGS_BY_ID.get(id.trim());
}
