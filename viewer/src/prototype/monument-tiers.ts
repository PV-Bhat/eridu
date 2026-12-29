/**
 * Score tiers for the eight monuments. This is display calibration only: no rule, score or engine file reads it.
 *
 * The axis is the score of the frame on screen. That is the active game, Day 1 to Day 100, because the city keeps its
 * Day 100 buildings while only the aggregate score runs on to Day 400. So the anchor is the best Day 100 score in
 * `public/corpus/bench-registry.json`, not a Day 400 score.
 *
 * Seven monuments spread over the scores that runs reach. The last one sits 10x above the best run so far.
 * `monument-tiers.test.ts` reads the registry and fails when a new run beats the anchor. Update `TOP_RECORDED_DAY100`
 * then, and the pinnacle moves with it.
 */
export type MonumentKey =
  | "bridgeheadArch"
  | "monumentTemple"
  | "monumentTheatre"
  | "wonderImperialBaths"
  | "wonderColosseum"
  | "wonderPalatineForum"
  | "wonderGrandPortus"
  | "wonderCircusMaximus";

/** The best Day 100 score on record: twenty GPT-6.3 Astra agents with the standard prompt, one run. */
export const TOP_RECORDED_DAY100 = { runId: "astra63-castle-n20-01", score: 42_979_013 } as const;

export const PINNACLE_MULTIPLE = 10;

export interface MonumentTier {
  readonly key: MonumentKey;
  readonly threshold: number;
  /** Threshold as shown to visitors, for example "150K". */
  readonly label: string;
}

/** "5K", "2M", "430M". The pinnacle is an exact multiple, so its label is rounded. */
export function tierLabel(threshold: number): string {
  return threshold >= 1e6 ? `${Math.round(threshold / 1e6)}M` : `${Math.round(threshold / 1e3)}K`;
}

const tier = (key: MonumentKey, threshold: number): MonumentTier => ({ key, threshold, label: tierLabel(threshold) });

export const MONUMENT_TIERS: readonly MonumentTier[] = [
  tier("bridgeheadArch", 5_000),
  tier("monumentTemple", 15_000),
  tier("monumentTheatre", 50_000),
  tier("wonderImperialBaths", 150_000),
  tier("wonderColosseum", 500_000),
  tier("wonderPalatineForum", 2_000_000),
  tier("wonderGrandPortus", 5_000_000),
  tier("wonderCircusMaximus", TOP_RECORDED_DAY100.score * PINNACLE_MULTIPLE),
];

const BY_KEY = new Map(MONUMENT_TIERS.map((t) => [t.key, t]));
export const monumentTier = (key: MonumentKey): MonumentTier => BY_KEY.get(key)!;

/** How many monuments a score has earned, 0 to 8. */
export function monumentCount(score: number): number {
  return MONUMENT_TIERS.filter((t) => score >= t.threshold).length;
}

/**
 * Position on the progress track, 0 to 100. Tiers are evenly spaced, because on a log axis the pinnacle would push the
 * other seven together. Between two tiers the position follows the log of the score.
 */
export function monumentTrackPercent(score: number): number {
  const reached = monumentCount(score);
  if (reached === 0) return 0;
  if (reached === MONUMENT_TIERS.length) return 100;
  const from = Math.log(MONUMENT_TIERS[reached - 1]!.threshold);
  const to = Math.log(MONUMENT_TIERS[reached]!.threshold);
  return ((reached - 1 + (Math.log(score) - from) / (to - from)) / (MONUMENT_TIERS.length - 1)) * 100;
}
