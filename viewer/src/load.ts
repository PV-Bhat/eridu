// Load one exported run. Day files load on demand, with a cache (docs/viewer-design.md, section D.6).
// `fetchText` is injected so tests can read fixtures without a server.

import { resolvePublicUrl } from "./public-url";
import { validate } from "./contract";
import type { ObserverEvent } from "./events.gen";
import type { ComputeSummary, DaySummary, DeliveryAudit, Manifest, Snapshot } from "./types";

export type FetchText = (path: string) => Promise<string | null>;

export interface ContractBreak {
  file: string;
  line: number;
  problems: string[];
}

const CHUNK = /(\d+)/;

/** Natural numeric comparison: "Agent-2" < "Agent-10", "o2" < "o10", "S02" < "S10". */
export function naturalCompare(a: string, b: string): number {
  if (a === b) return 0;
  const ap = a.split(CHUNK);
  const bp = b.split(CHUNK);
  const len = Math.min(ap.length, bp.length);
  for (let i = 0; i < len; i++) {
    const x = ap[i]!, y = bp[i]!;
    if (x === y) continue;
    const xn = i % 2 === 1, yn = i % 2 === 1;
    if (xn && yn) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    }
    const xl = x.toLowerCase(), yl = y.toLowerCase();
    if (xl !== yl) return xl < yl ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return ap.length - bp.length;
}

/** Return a new array sorted in natural numeric order (by string value or key extractor). */
export function naturalSort<T>(items: readonly T[], key?: (item: T) => string): T[] {
  const by = key ?? ((x: T) => String(x));
  return [...items].sort((a, b) => naturalCompare(by(a), by(b)));
}

export class Run {
  manifest!: Manifest;
  summary!: DaySummary[];
  delivery!: DeliveryAudit;
  compute!: ComputeSummary;
  breaks: ContractBreak[] = [];
  /** Files the export should contain but that could not be read: their checks are unproved, never passed. */
  missing: string[] = [];
  // promises, not results: two views asking for the same day at once share one fetch
  private snapshots = new Map<number, Promise<Snapshot>>();
  private resolvedSnapshots = new Map<number, Snapshot>();
  private events = new Map<number, Promise<ObserverEvent[]>>();

  constructor(private fetchText: FetchText) {}

  private async json<T>(path: string): Promise<T> {
    const text = await this.fetchText(path);
    if (text === null) throw new Error(`missing ${path}`);
    return JSON.parse(text) as T;
  }

  async open(): Promise<this> {
    // Sprint 6 (F7): Fetch all 4 run metadata/aggregate files in parallel instead of 4 sequential round-trips.
    const [manifest, summaryDoc, delivery, compute] = await Promise.all([
      this.json<Manifest>("observer/run_manifest.json"),
      this.json<{ days: DaySummary[] }>("observer/aggregates/daily_summary.json"),
      this.json<DeliveryAudit>("observer/aggregates/delivery_audit.json"),
      this.json<ComputeSummary>("observer/aggregates/compute_summary.json"),
    ]);
    this.manifest = manifest;
    this.summary = summaryDoc.days;
    this.delivery = delivery;
    this.compute = compute;
    return this;
  }

  /** Incrementally reload live run metadata & daily summary while preserving immutable cached past-day snapshots. */
  async refreshLive(): Promise<{
    prevCommittedDays: number;
    committedDays: number;
    targetDays: number;
    status: string;
    score: number;
  }> {
    const prevCommittedDays = Math.max(0, this.manifest?.committed_days ?? this.summary?.length ?? 0);
    const [nextManifest, nextSummaryDoc, nextCompute] = await Promise.all([
      this.json<Manifest>("observer/run_manifest.json"),
      this.json<{ days: DaySummary[] }>("observer/aggregates/daily_summary.json"),
      this.json<ComputeSummary>("observer/aggregates/compute_summary.json").catch(() => this.compute),
    ]);
    this.manifest = nextManifest;
    this.summary = Array.isArray(nextSummaryDoc?.days) ? nextSummaryDoc.days : this.summary;
    if (nextCompute) this.compute = nextCompute;

    const committedDays = Math.max(
      0,
      nextManifest.committed_days ?? (Array.isArray(this.summary) ? this.summary.length : prevCommittedDays),
    );
    const targetDays = Math.max(committedDays, nextManifest.days ?? committedDays);

    // Clear any cached snapshot/event entries beyond the previous frontier so newly committed days fetch cleanly.
    if (committedDays > prevCommittedDays) {
      for (const day of Array.from(this.snapshots.keys())) {
        if (day > prevCommittedDays) this.snapshots.delete(day);
      }
      for (const day of Array.from(this.resolvedSnapshots.keys())) {
        if (day > prevCommittedDays) this.resolvedSnapshots.delete(day);
      }
      for (const day of Array.from(this.events.keys())) {
        if (day > prevCommittedDays) this.events.delete(day);
      }
    }

    const latestRow = this.summary.length > 0 ? this.summary[this.summary.length - 1] : undefined;
    const score =
      typeof nextManifest.score === "number" && Number.isFinite(nextManifest.score)
        ? Math.round(nextManifest.score)
        : typeof latestRow?.score === "number" && Number.isFinite(latestRow.score)
          ? Math.round(latestRow.score)
          : 0;
    return {
      prevCommittedDays,
      committedDays,
      targetDays,
      status: nextManifest.status ?? (committedDays >= targetDays && targetDays > 0 ? "complete" : "in progress"),
      score,
    };
  }

  /** Synchronously return a previously resolved snapshot if already cached. */
  peekSnapshot(day: number): Snapshot | undefined {
    return this.resolvedSnapshots.get(day);
  }

  snapshot(day: number): Promise<Snapshot> {
    let p = this.snapshots.get(day);
    if (!p) {
      p = this.json<Snapshot>(`observer/snapshots/day-${String(day).padStart(3, "0")}.json`)
        .then(renamedKeys)
        .then((snap) => {
          this.resolvedSnapshots.set(day, snap);
          return snap;
        });
      p.catch(() => this.snapshots.delete(day));            // a failed fetch can be tried again
      this.snapshots.set(day, p);
    }
    return p;
  }

  /** Every event of a committed day. When `strict` is true, throws on missing/null fetch (NEVER swallows 404 into `[]`!); genuinely empty `200 ""` returns `[]`. */
  dayEvents(day: number, strict = false): Promise<ObserverEvent[]> {
    if (strict) {
      const file = `observer/events/day-${String(day).padStart(3, "0")}.jsonl`;
      return this.fetchText(file).then((text) => {
        if (text === null) {
          if (!this.missing.includes(file)) this.missing.push(file);
          throw new Error(`missing ${file}`);
        }
        return this.parse(file, text);
      });
    }
    let p = this.events.get(day);
    if (!p) {
      const file = `observer/events/day-${String(day).padStart(3, "0")}.jsonl`;
      p = this.fetchText(file).then((text) => {
        if (text === null) this.missing.push(file);
        return this.parse(file, text ?? "");
      });
      p.catch(() => this.events.delete(day));
      this.events.set(day, p);
    }
    return p;
  }

  /** Forget parsed event files (a view that keeps its own summary calls this); a later request fetches again. */
  dropEvents() {
    this.events.clear();
  }

  async abortedEvents(day: number, tryNo: number): Promise<ObserverEvent[]> {
    const file = `observer/events/aborted/day-${String(day).padStart(3, "0")}-try-${tryNo}.jsonl`;
    const text = await this.fetchText(file);
    if (text === null) this.missing.push(file);
    return this.parse(file, text ?? "");
  }

  private parse(file: string, text: string): ObserverEvent[] {
    const out: ObserverEvent[] = [];
    text.split("\n").forEach((line, i) => {
      if (!line.trim()) return;
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        this.breaks.push({ file, line: i + 1, problems: ["not JSON"] });
        return;
      }
      const problems = validate(event);
      if (problems.length) this.breaks.push({ file, line: i + 1, problems });
      else out.push(event as ObserverEvent);
    });
    return out;
  }
}

// Shared cache of opened runs by base path so Split Viewer and tab switches never refetch 101 snapshots redundantly.
const runCache = new Map<string, Promise<Run>>();

export type PackedRunLoader = (base: string) => Promise<Run | null>;
let packedRunLoader: PackedRunLoader | null = null;

/** Register an optional static `.epack` run loader checked before `/data/<base>/...` fetches. */
export function setPackedRunLoader(loader: PackedRunLoader | null) {
  packedRunLoader = loader;
}

/** Register an already-opened Run under its base path so Split Viewer reuses its snapshot/summary caches. */
export function registerRun(base: string, run: Run) {
  if (!base) return;
  runCache.set(base, Promise.resolve(run));
}

/** Open (or return cached) Run for `base` using `/data/<base>/...` (or a custom fetcher in tests). */
export function openCachedRun(base: string, makeFetch?: (base: string) => FetchText): Promise<Run> {
  let p = runCache.get(base);
  if (!p) {
    const isLiveBase = /(?:^|\/)live\/?$/i.test(base);
    const fetcher: FetchText = makeFetch
      ? makeFetch(base)
      : async (path: string) => {
          const delays = isLiveBase ? [80, 200] : [];
          for (let attempt = 0; attempt <= delays.length; attempt++) {
            const url = isLiveBase
              ? `/data/${base}/${path}?_t=${Date.now()}`
              : `/data/${base}/${path}`;
            // Sprint 6 (F7): Completed run snapshots/aggregates are immutable — allow HTTP caching for fast warm reloads!
            const res = await fetch(resolvePublicUrl(url), { cache: isLiveBase ? "no-store" : "default" });
            if (res.ok) return await res.text();
            if (attempt < delays.length && (res.status === 404 || res.status === 503)) {
              await new Promise((r) => setTimeout(r, delays[attempt]));
              continue;
            }
            return null;
          }
          return null;
        };
    p = (async () => {
      if (!makeFetch && packedRunLoader) {
        const packed = await packedRunLoader(base);
        if (packed) return packed;
      }
      return new Run(fetcher).open();
    })();
    p.catch(() => runCache.delete(base));
    runCache.set(base, p);
  }
  return p;
}

/** Invalidate a single cached Run (or all cached runs when `base` is omitted). */
export function invalidateRunCache(base?: string) {
  if (!base) {
    runCache.clear();
    return;
  }
  runCache.delete(base);
}

/** Clear the shared run cache (useful for tests). */
export function clearRunCache() {
  runCache.clear();
}

/** Exports from before the wake policy rename keep a seat's wake policy under `wake_rule`, and a program's policies
 *  under `rules` and `rule_order`. */
function renamedKeys(snap: Snapshot): Snapshot {
  for (const seat of Object.values(snap.seats)) {
    const auto = seat.auto as (Record<string, unknown> & { wake_policy?: unknown }) | undefined;
    if (auto && !("wake_policy" in auto) && "wake_rule" in auto) auto.wake_policy = auto.wake_rule;
    const m = auto?.machine as Record<string, unknown> | undefined;
    if (m && !("policies" in m) && "rules" in m) m.policies = m.rules;
    if (m && !("policy_order" in m) && "rule_order" in m) m.policy_order = m.rule_order;
  }
  return snap;
}
