import { screenHref } from "../routes";

/** Leaderboard rows that are not findings of their own. Each opens the city of its model in the scene of `parity`. */
const MODEL_RUNS: ReadonlyMap<string, string> = new Map([
  ["beat-parity", "hydrogen-contrib-n20-02"],
  ["parity-neon", "neon-castle-n20-01"],
  ["parity-astra", "astra-castle-n20-02"],
  ["opus-gap", "opus-castle-n20-01"],
]);

/** The 3D Research stage inside the Explorer. The `/research` page itself is editorial and has no 3D city. */
export function researchStageHref(finding?: string, pathname?: string): string {
  const stage = screenHref("explore", pathname) + "?mode=research";
  const run = finding && MODEL_RUNS.get(finding);
  if (run) return `${stage}&finding=parity&run=${run}&day=100&lens=score`;
  return finding ? stage + "&finding=" + encodeURIComponent(finding) : stage;
}
