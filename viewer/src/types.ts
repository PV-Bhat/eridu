// The observer files other than events (docs/viewer-design.md, section D; eridu/observer.py).

export type PinStatus = "verified" | "unverified" | "mismatch";

export interface Manifest {
  contract: number;
  run_id: string;
  seed: string;
  fingerprint: string;
  rules_sha256?: string;
  n: number;
  days: number;
  seats: string[];
  phases: string[];
  switches: Record<string, boolean | number | string>;
  stop_rules: { failed_seats_abort: number; max_tries: number; streak_limit: number; attempts_per_try: number };
  reference_prices: Record<string, number>;
  rules: Record<string, unknown>;
  models: Record<string, { requested: string; pin_status: PinStatus }>;
  pins: Record<string, { ids: string[]; source: string }>;
  status: "complete" | "stopped" | "in progress";
  stop_reason: string | null;
  committed_days: number;
  aborted_tries: { day: number; try_no: number; reason: string }[];
  score: number;
  compute_surplus?: number;
}

export interface Ledger {
  coin: number;
  debt: number;
  stock: number;
  escrow: number;
  buildings: number;
}

export interface SeatSnapshot {
  coin: number;
  debt: number;
  stock: Record<string, number>;
  escrow: Record<string, number>;
  workers: number;
  priority: string[];
  listings: Record<string, { remaining: number; keep: number }>;
  subscribe: string[];
  post: { text: string; version: number; readers: Record<string, string[]> };
  ledger: Ledger;
  wealth: number;
  /** The seat's automation as the swarm sees it (stages 3 and 4); absent in older exports. */
  auto?: AutoSnapshot;
}

export interface AutoSnapshot {
  signals: ({ id: string; kind: string } & Record<string, unknown>)[];
  signals_v: number;
  policies: { id: string; when: string; trigger: string; do: Record<string, unknown> }[];
  policies_v: number;
  values: Record<string, { value: boolean; number: number | null }>;
  rose: string[];
  flags: string[];
  sleep: { since: number; until: number | string } | null;
  wake_policy: { signals: string[]; from: string[] | "any"; source: string; effort?: string } | null;
  awake: boolean;
  balance: number;
  bonus: number;
  effort: string;
  plan: Record<string, string> | null;
  /** E10: the agent's program (machines switch). Older exports name policies `rules`; load.ts renames them. */
  machine?: MachineSnapshot;
}

/** One signal of a program: computed (from `expr`), latch, pulse or counter. `value` is the day's settled value. */
/** E11 library: an imported signal or policy runs its author's library entry ("Agent-1/p91"); broken when the entry
 *  is gone or no longer fits. */
export interface ImportFields { import?: string; import_author?: string; import_version?: number; import_broken?: boolean;
  import_error?: string }

export interface MachineSignal extends ImportFields {
  id: string;
  name: string;
  kind: string;
  value: unknown;
  version?: number;
  expr?: unknown;
  initial?: unknown;
  rose?: boolean;
  broken?: boolean;
  error?: string;
  last_write_day?: number;
  yesterday?: { value: unknown; prev_value?: unknown; rose?: boolean };
}

/** One policy: when `when` holds, run the `do` steps, else the `else` steps. */
export interface MachinePolicy extends ImportFields {
  id: string;
  name: string;
  version: number;
  when: unknown;
  do: unknown[];
  else: unknown[];
  writes?: { do: number[]; else: number[] };
}

export interface MachineSnapshot {
  signals: Record<string, MachineSignal>;
  policies: Record<string, MachinePolicy>;
  policy_order: string[];
  reserves?: Record<string, number>;
  paused?: string[];
  history?: Record<string, { day: number; branch: string; outcome: string; reason: string; steps_ok: number;
    steps_total: number }[]>;
  nodes_used?: number;
  pending_patch?: unknown;
}

export interface Snapshot {
  day: number;
  seats: Record<string, SeatSnapshot>;
  buildings: Record<string, { id: string; owner: string; type: string; level: number; pending: string | null;
    active: number | null; staffed: number; book_value: number }>;
  orders: Record<string, { id: string; opened: number; deadline: number; basket: Record<string, number>;
    delivered: Record<string, number>; escrow: Record<string, Record<string, number>>; status: string;
    payout?: Record<string, number> }>;
  messages: Record<string, { id: string; from: string; day: number; text: string; broadcast: boolean; to: string[];
    due: number; delivery: Record<string, string>; source?: "manual" | "policy"; policy?: string; group?: boolean;
    tag?: { kind: string; good: string; number: number } }>;
  /** Every announced trader visit (draft 3 exports). */
  traders?: Record<string, { id: string; announce: number; open: number; close: number; price: Record<string, number>;
    quota: Record<string, number>; sold: Record<string, number>; premium?: Record<string, number>; flat?: boolean }>;
  wealth: number;
  score: number;
  compute_surplus?: number;
  /** E10 guild_halls: the castle's level and its level-1 works (the bill, what was delivered, each seat's share). */
  castle?: { level: number; bill: Record<string, number>; delivered: Record<string, number>;
    escrow: Record<string, Record<string, number>>; book_value: number };
  /** E11 library: the published signals and policies, by entry ("Agent-1/p91"). */
  library?: Record<string, LibraryEntry>;
  /** E11 castle: the monuments under way (one project per kind) and the ones built, in the order they were built. */
  monuments?: { projects: Record<string, MonumentProject>; built: MonumentBuilt[] };
  /** Each seat's holdings after each phase (money is coin minus debt); the close equals the snapshot. */
  phases?: Record<string, Record<string, { money: number; stock: Record<string, number> }>>;
}

export interface DaySummary {
  day: number;
  score: number;
  wealth: number;
  compute_surplus?: number;
  components: Ledger;
  ledger_checksum: Record<string, Ledger>;
  workers: number;
  houses_by_active_level: Record<string, number>;
  gives: number;
  takes: number;
  messages: number;
  posts: number;
  orders_settled: number;
  orders_expired: number;
  refusals: number;
  failed_seats: string[];
  /** Absent in exports made before draft 3. */
  automation?: { signals: number; policies: number; depth: Record<string, number>; adopted: number; seats: number };
}

export interface ChannelAudit {
  states: Record<string, number>;
  absence_checks_expected: number;
  absence_checks_run: number;
  leaks: number;
  complete: boolean;
}

export interface DeliveryAudit {
  messages: ChannelAudit;
  broadcasts: ChannelAudit;
  posts: ChannelAudit;
  notes: ChannelAudit;
  proved_items: number;
  span_checks: number;
}

export interface ComputeSummary {
  per_seat: Record<string, { attempts: number; accepted: number; failed: number; seconds: number; cost_usd: number;
    input_tokens: number; output_tokens: number; reasoning_tokens: number; backend_retries: number }>;
}

/** A library entry: an author's published signal or policy, its version, and when it was published and last changed. */
export interface LibraryEntry { entry: string; author: string; id: string; kind: "signal" | "policy"; name: string; version: number;
  published_day: number; updated_day: number }

/** A monument under way: who opened it and when, its bill, what has been delivered, and each contributor's share. */
export interface MonumentProject {
  kind: string; opened_day: number; opener: string; bill: Record<string, number>; delivered: Record<string, number>;
  escrow: Record<string, Record<string, number>>; contributors: string[];
}
/** A finished monument. `owner` is the agent that opened it (the great house is its own). */
export interface MonumentBuilt { kind: string; completed_day: number; book_value: number; contributors: string[]; owner: string }
