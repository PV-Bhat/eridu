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
  switches: Record<string, boolean>;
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
    due: number; delivery: Record<string, string> }>;
  wealth: number;
  score: number;
  /** Each seat's holdings after each phase (money is coin minus debt); the close equals the snapshot. */
  phases?: Record<string, Record<string, { money: number; stock: Record<string, number> }>>;
}

export interface DaySummary {
  day: number;
  score: number;
  wealth: number;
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
