/** Names and grouping for the run picker, and the link and storage format of the view. */
import { BENCH_CHARTERS, type BenchLabId, type BenchRun, type BenchRunKind } from "../../bench/registry";
import { FLAGSHIP_FINDINGS, type FlagshipFinding } from "../../prototype/research/findings-catalog";
import { compact, parseLens, type LensId } from "./lenses";

export const LAB_LOGOS: Readonly<Record<BenchLabId, string | null>> = {
  openai: "/brand/models/openai.svg",
  google: "/brand/models/gemini-color.svg",
  anthropic: "/brand/models/claude-color.svg",
  thinkingmachines: "/brand/models/thinkingmachines.svg",
  open: null,
};

export const agents = (n: number): string => `${n} ${n === 1 ? "agent" : "agents"}`;

/** Every run in one line. Repeats of a cell carry the letter from their id, so no two runs of a model read the same. */
export function runLabel(run: BenchRun): string {
  const repeat = /-\d+-([a-z])$/.exec(run.id)?.[1] ?? "";
  return [
    run.charter ? BENCH_CHARTERS[run.charter].label : agents(run.seats),
    run.framing === "cooperative" ? "cooperative" : null,
    run.seed ? `seed ${run.seed}${repeat}` : null,
    compact(run.activeScore),
  ].filter(Boolean).join(", ");
}

export type KindFilter = "all" | Exclude<BenchRunKind, "live">;

/** Biggest teams first, then by seed. */
export function pickable(runs: readonly BenchRun[], model: string, kind: KindFilter): BenchRun[] {
  return runs
    .filter((r) => (model === "all" || r.model === model) && (kind === "all" || r.kind === kind))
    .sort((a, b) =>
      a.model.localeCompare(b.model) || (a.kind === b.kind ? 0 : a.kind === "corpus" ? -1 : 1) || b.seats - a.seats ||
      a.id.localeCompare(b.id, "en", { numeric: true }));
}

/** Other names that links use for a finding. */
const FINDING_ALIASES: Readonly<Record<string, string>> = { "team-scaling": "parity" };

export const findingById = (id: string | null | undefined): FlagshipFinding | null =>
  FLAGSHIP_FINDINGS.find((f) => f.id === (FINDING_ALIASES[id ?? ""] ?? id)) ?? null;

export interface ViewState {
  /** Set while the view still shows the scene of a finding. */
  readonly finding: string | null;
  readonly runId: string;
  readonly day: number;
  readonly lens: LensId;
}

export const sceneOf = (f: FlagshipFinding): ViewState => ({
  finding: f.id,
  runId: f.runId,
  day: f.day,
  lens: parseLens(f.lens) ?? "city",
});

export function viewQuery(v: ViewState): string {
  const scene = findingById(v.finding);
  const query = new URLSearchParams();
  if (scene) query.set("finding", scene.id);
  if (!scene || scene.runId !== v.runId) query.set("run", v.runId);
  if (!scene || scene.day !== v.day) query.set("day", String(v.day));
  if (!scene || scene.lens !== v.lens) query.set("lens", v.lens);
  return query.toString();
}

/** Reads a link or a saved view. Null when it names neither a finding nor a run. */
export function readView(query: string): ViewState | null {
  const q = new URLSearchParams(query);
  const finding = findingById(q.get("finding"));
  const runId = q.get("run") ?? finding?.runId;
  if (!runId) return null;
  const day = Number(q.get("day"));
  return {
    finding: finding?.id ?? null,
    runId,
    day: q.get("day") && Number.isFinite(day) ? Math.max(1, Math.round(day)) : (finding?.day ?? 100),
    lens: parseLens(q.get("lens")) ?? (finding ? sceneOf(finding).lens : "city"),
  };
}
