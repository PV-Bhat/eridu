// Load one exported run. Day files load on demand, with a cache (docs/viewer-design.md, section D.6).
// `fetchText` is injected so tests can read fixtures without a server.

import { validate } from "./contract";
import type { ObserverEvent } from "./events.gen";
import type { ComputeSummary, DaySummary, DeliveryAudit, Manifest, Snapshot } from "./types";

export type FetchText = (path: string) => Promise<string | null>;

export interface ContractBreak {
  file: string;
  line: number;
  problems: string[];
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
  private events = new Map<number, Promise<ObserverEvent[]>>();

  constructor(private fetchText: FetchText) {}

  private async json<T>(path: string): Promise<T> {
    const text = await this.fetchText(path);
    if (text === null) throw new Error(`missing ${path}`);
    return JSON.parse(text) as T;
  }

  async open(): Promise<this> {
    this.manifest = await this.json<Manifest>("observer/run_manifest.json");
    this.summary = (await this.json<{ days: DaySummary[] }>("observer/aggregates/daily_summary.json")).days;
    this.delivery = await this.json<DeliveryAudit>("observer/aggregates/delivery_audit.json");
    this.compute = await this.json<ComputeSummary>("observer/aggregates/compute_summary.json");
    return this;
  }

  snapshot(day: number): Promise<Snapshot> {
    let p = this.snapshots.get(day);
    if (!p) {
      p = this.json<Snapshot>(`observer/snapshots/day-${String(day).padStart(3, "0")}.json`).then(renamedKeys);
      p.catch(() => this.snapshots.delete(day));            // a failed fetch can be tried again
      this.snapshots.set(day, p);
    }
    return p;
  }

  /** Every event of a committed day. A line that breaks the contract is kept out and recorded in `breaks`. */
  dayEvents(day: number): Promise<ObserverEvent[]> {
    let p = this.events.get(day);
    if (!p) {
      const file = `observer/events/day-${String(day).padStart(3, "0")}.jsonl`;
      p = this.fetchText(file).then((text) => {
        if (text === null) this.missing.push(file);
        return this.parse(file, text ?? "");
      });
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
