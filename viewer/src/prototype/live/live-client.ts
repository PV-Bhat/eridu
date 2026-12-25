/**
 * Project ERiDU Live Instrument Client & SSE Controller (`prototype/live/live-client.ts`).
 *
 * Connects to `eridu_live` local HTTP + resumable SSE endpoints (`/api/v1/games/*`).
 * Never touches or stores API keys in the browser.
 */

export type LiveGameClock = "autonomous" | "brisk" | "council" | "vigil" | "manual";

export type LiveGameStateName =
  | "LOBBY"
  | "PREFLIGHT"
  | "RUNNING_DAY"
  | "DAY_ABORTED"
  | "DAY_COMMITTED"
  | "INTERVENTION_WINDOW"
  | "HELD"
  | "ACT1_COMPLETE"
  | "ACT2_RUNNING"
  | "FINAL"
  | "STOPPED";

export interface LiveSeatStatus {
  status: "waiting" | "deliberating" | "reading" | "replied" | "committed" | "asleep" | "failed";
  day?: number;
  targets?: string[];
  actions?: number;
  policies?: number;
  signals?: number;
  messages?: number;
  error?: string;
}

export interface LiveDecreeRecord {
  id: string;
  seat: string;
  written_after_day: number;
  text: string;
  text_sha256: string;
  author_kind: "human_ui" | "agent_relay";
  status: "queued" | "sealed" | "delivered" | "expired" | "withdrawn";
  delivered_day: number | null;
  compose_seconds: number | null;
  redactions: Array<{ layer: number; kind: string; replacement: string; count: number }>;
  delivery_hint?: string;
  expected_delivery_day?: number | null;
}

export interface LiveGameSnapshot {
  game_id: string;
  run_id: string;
  run_base: string;
  state: LiveGameStateName;
  condition: "blind_standard" | "custom_directive" | "human_guided" | "agent_arena";
  world_class: string;
  preset: string;
  seed: string;
  clock: LiveGameClock;
  held: boolean;
  day: number;
  days: number;
  score: number;
  delta: number;
  seats: string[];
  models: Record<string, string>;
  awake_tomorrow: string[];
  seat_status: Record<string, LiveSeatStatus>;
  window_remaining_s: number | null;
  decrees: LiveDecreeRecord[];
  audit: string;
  reign: { day: number; score: number } | null;
  legacy: { day: number; score: number } | null;
  afterlife_to: number;
  error: string | null;
  custom_sandbox?: boolean;
  mutations_count?: number;
}

export interface LiveCapabilities {
  localRunner: boolean;
  liveApi: boolean;
  sessionToken: string | null;
  activeGameId: string | null;
}

export interface DecreeScrubPreview {
  blocked: boolean;
  secret_categories: string[];
  cleaned: string;
  redactions: Array<{ layer: number; kind: string; replacement: string; count: number }>;
  byte_length: number;
  over_limit: boolean;
  notice: string;
}

export interface RedactionDiffItem {
  kind: "agent_reply" | "decree";
  id?: string;
  day: number;
  seat: string;
  attempt?: number;
  status?: string;
  author_kind?: string;
  original: string;
  redacted: string;
  had_secrets: boolean;
  redactions: Array<{ layer: number; kind: string; replacement: string; count: number }>;
}

export interface BundleRedactionPreview {
  run_id: string;
  notice: string;
  agent_text_changed: boolean;
  secrets_found_in_agent_text: boolean;
  replay_impact: string;
  expected_verification_tier: "self_reported" | "replay_verified";
  diff_items: RedactionDiffItem[];
  counts: {
    total_replies: number;
    redacted_replies: number;
    decrees: number;
  };
}

export interface LiveAct2Point {
  day: number;
  score: number;
  delta: number;
  keyframe: boolean;
}

export type LiveEconomyResource =
  | "coin"
  | "grain"
  | "bread"
  | "timber"
  | "bricks"
  | "cloth"
  | "wine";

export interface LiveEconomySnapshot {
  day: number;
  score?: number;
  custom_sandbox?: boolean;
  condition?: string;
  world_class?: string;
  switches?: {
    bank_bonus?: number;
    compute_price?: number;
    shared_actions?: number;
    policy_actions?: number;
    [key: string]: unknown;
  };
  switch_bounds?: Record<string, [number, number]>;
  seats?: Record<
    string,
    {
      coin?: number;
      stock?: Record<string, number>;
      wealth?: number;
      score?: number;
    }
  >;
  econ_mutations?: Array<Record<string, unknown>>;
}

export type LiveMutationPayload =
  | {
      kind: "resource_delta";
      target: "ALL" | string;
      resource: LiveEconomyResource;
      delta: number;
      note?: string;
    }
  | {
      kind: "switch_override";
      field: "bank_bonus" | "compute_price" | "shared_actions" | "policy_actions";
      value: number;
      note?: string;
    }
  | {
      kind: "spawn_trader";
      good: Exclude<LiveEconomyResource, "coin">;
      qty: number;
      reward_coin: number;
      duration?: number;
      note?: string;
    };

export const CLOCK_LABELS: Record<LiveGameClock, string> = {
  autonomous: "Autonomous",
  brisk: "Brisk 15s",
  council: "Council 60s",
  vigil: "Vigil 10m",
  manual: "Manual",
};

export const LOCAL_SECRET_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|sk-ant-[A-Za-z0-9_-]{16,}|sk-(?:proj|svcacct)-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[bpoas]-[0-9A-Za-z-]{16,}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{3,})/;

export function localQuickScrub(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, " ")
    .replace(/\b(?:https?|file):\/\/[^\s<>'"`]+/gi, "[URL]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]")
    .replace(/[A-Za-z]:\\[^\s<>'"`|,;()]+/g, "[PATH]")
    .replace(/(?<![A-Za-z0-9._-])\/(?:Users|home|etc)\/[^\s<>'"`|,;()]+/g, "[PATH]")
    .replace(/(?<![A-Za-z0-9._%+-])@[A-Za-z][A-Za-z0-9_]{1,31}\b/g, "[HANDLE]")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Compute the exact next unsealed dawn day for decrees and prompt injections.
 * During RUNNING_DAY, `game.day + 1` is already sealed and in flight, so newly queued
 * directives deliver on `game.day + 2` (clamped to `game.days`).
 */
export function computeNextDeliveryDay(game: Pick<LiveGameSnapshot, "day" | "days" | "state">): number {
  const step = game.state === "RUNNING_DAY" ? 2 : 1;
  return Math.max(1, Math.min(game.days, game.day + step));
}

/**
 * Format a seat's live deliberation status for 3D medallions and the inspector.
 * Never says "signed" before commit and never exposes private note text.
 */
export function formatLiveSeatStatus(
  seat: string,
  nickname: string,
  st: LiveSeatStatus | undefined,
  resolvePeerName?: (peerSeat: string) => string,
): string {
  const who = nickname || seat;
  if (!st) return `${who} is ready`;
  switch (st.status) {
    case "deliberating":
      return `${who} is deliberating`;
    case "reading": {
      const target = st.targets?.[0];
      const peer = target ? (resolvePeerName ? resolvePeerName(target) : target) : "a peer";
      return `${who} is reading ${peer}'s program`;
    }
    case "replied": {
      const parts: string[] = [];
      const a = st.actions ?? 0;
      const p = st.policies ?? 0;
      const s = st.signals ?? 0;
      if (a > 0) parts.push(`${a} ${a === 1 ? "action" : "actions"}`);
      if (p > 0) parts.push(`${p} ${p === 1 ? "policy" : "policies"}`);
      if (s > 0 && parts.length < 2) parts.push(`${s} ${s === 1 ? "signal" : "signals"}`);
      if (parts.length === 0) return `${who} drafted a quiet turn`;
      return `${who} drafted ${parts.join(" and ")}`;
    }
    case "committed":
      return `${who}'s policy took effect`;
    case "asleep":
      return `${who} is asleep`;
    case "failed":
      return `${who} failed to reply`;
    default:
      return `${who} is waiting`;
  }
}

export async function fetchLiveCapabilities(): Promise<LiveCapabilities> {
  try {
    const res = await fetch("/api/capabilities", { cache: "no-store" });
    if (!res.ok) return { localRunner: false, liveApi: false, sessionToken: null, activeGameId: null };
    const data = (await res.json()) as Record<string, unknown>;
    return {
      localRunner: data.localRunner === true,
      liveApi: data.liveApi === true,
      sessionToken: typeof data.sessionToken === "string" ? data.sessionToken : null,
      activeGameId: typeof data.activeGameId === "string" ? data.activeGameId : null,
    };
  } catch {
    return { localRunner: false, liveApi: false, sessionToken: null, activeGameId: null };
  }
}

export async function fetchLiveGame(gameId: string): Promise<LiveGameSnapshot | null> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as LiveGameSnapshot;
  } catch {
    return null;
  }
}

export async function createLiveGame(
  sessionToken: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; game: LiveGameSnapshot } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/v1/games", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: String(body.error ?? `HTTP ${res.status}`) };
    return { ok: true, game: body as unknown as LiveGameSnapshot };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function sendGameControl(
  gameId: string,
  sessionToken: string,
  action: "next_day" | "hold" | "resume" | "set_clock" | "stop" | "composer_open" | "composer_close",
  clock?: LiveGameClock,
): Promise<LiveGameSnapshot | null> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/control`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify(clock ? { action, clock } : { action }),
    });
    if (!res.ok) return null;
    return (await res.json()) as LiveGameSnapshot;
  } catch {
    return null;
  }
}

export async function previewDecreeText(
  gameId: string,
  sessionToken: string,
  text: string,
): Promise<DecreeScrubPreview | null> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/decrees/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) return null;
    return (await res.json()) as DecreeScrubPreview;
  } catch {
    return null;
  }
}

export async function submitDecree(
  gameId: string,
  sessionToken: string,
  seat: string,
  text: string,
  composeSeconds?: number,
): Promise<{ ok: true; decree: LiveDecreeRecord } | { ok: false; error: string; blocked?: boolean; secretCategories?: string[] }> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/decrees`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify({
        seat,
        text,
        ...(composeSeconds !== undefined ? { compose_seconds: composeSeconds } : {}),
      }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: String(body.error ?? `HTTP ${res.status}`),
        blocked: body.blocked === true,
        secretCategories: Array.isArray(body.secret_categories) ? (body.secret_categories as string[]) : undefined,
      };
    }
    return { ok: true, decree: body as unknown as LiveDecreeRecord };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Post a live prompt injection (City-Wide "ALL" or single Governor) via `POST /api/v1/games/{id}/prompt-inject`,
 * automatically falling back to `POST /api/v1/games/{id}/decrees` for single-seat or when `/prompt-inject` returns 404.
 */
export async function submitPromptInject(
  gameId: string,
  sessionToken: string,
  opts: {
    target: "ALL" | string;
    text: string;
    seats: readonly string[];
    composeSeconds?: number;
  },
): Promise<
  | { ok: true; count: number; target: string; deliveryHint?: string }
  | { ok: false; error: string; blocked?: boolean; secretCategories?: string[] }
> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/prompt-inject`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify({
        target: opts.target,
        seat: opts.target,
        text: opts.text,
        ...(opts.composeSeconds !== undefined ? { compose_seconds: opts.composeSeconds } : {}),
      }),
    });

    if (res.status !== 404) {
      const body = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        return {
          ok: false,
          error: String(body.error ?? `HTTP ${res.status}`),
          blocked: body.blocked === true,
          secretCategories: Array.isArray(body.secret_categories)
            ? (body.secret_categories as string[])
            : undefined,
        };
      }
      const queuedCount = Array.isArray(body.decrees)
        ? body.decrees.length
        : typeof body.count === "number"
          ? body.count
          : 1;
      return {
        ok: true,
        count: queuedCount,
        target: opts.target,
        deliveryHint: typeof body.delivery_hint === "string" ? body.delivery_hint : undefined,
      };
    }

    // Fallback to `/decrees` for single-seat (or fan-out up to server budget when ALL)
    const targetSeats = opts.target === "ALL" ? opts.seats : [opts.target];
    if (targetSeats.length === 0) {
      return { ok: false, error: "No active governor seat available." };
    }
    let okCount = 0;
    let lastError = "Failed to deliver directive.";
    let lastHint: string | undefined;
    for (const s of targetSeats) {
      const single = await submitDecree(gameId, sessionToken, s, opts.text, opts.composeSeconds);
      if (single.ok) {
        okCount++;
        lastHint = single.decree.delivery_hint;
      } else {
        if (single.blocked) return single;
        lastError = single.error;
        if (opts.target !== "ALL") return single;
      }
    }
    if (okCount === 0) return { ok: false, error: lastError };
    return { ok: true, count: okCount, target: opts.target, deliveryHint: lastHint };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchLiveEconomy(
  gameId: string,
): Promise<{ ok: true; economy: LiveEconomySnapshot } | { ok: false; notSupported?: boolean; error: string }> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/economy`, { cache: "no-store" });
    if (res.status === 404) {
      return { ok: false, notSupported: true, error: "Live economy endpoint unavailable on this server." };
    }
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return { ok: false, error: String(body.error ?? `HTTP ${res.status}`) };
    }
    return { ok: true, economy: body as unknown as LiveEconomySnapshot };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function submitEconomyMutation(
  gameId: string,
  sessionToken: string,
  payload: LiveMutationPayload,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/mutate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return { ok: false, error: String(body.error ?? `HTTP ${res.status}`) };
    }
    return { ok: true, data: body };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function withdrawDecreeApi(
  gameId: string,
  sessionToken: string,
  did: string,
): Promise<boolean> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/decrees/${encodeURIComponent(did)}`, {
      method: "DELETE",
      headers: { "X-Eridu-Token": sessionToken },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function requestBundleApi(
  gameId: string,
  sessionToken: string,
  opts: {
    previewOnly: boolean;
    handle?: string;
    publishTranscripts?: boolean;
    applyAgentRedactions?: boolean;
  },
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/v1/games/${encodeURIComponent(gameId)}/bundle`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Eridu-Token": sessionToken,
      },
      body: JSON.stringify({
        preview_only: opts.previewOnly,
        handle: opts.handle ?? "anonymous",
        publish_transcripts: Boolean(opts.publishTranscripts),
        apply_agent_redactions: opts.applyAgentRedactions !== false,
      }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: String(body.error ?? `HTTP ${res.status}`) };
    return { ok: true, data: body };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface LiveEventHandlers {
  onSnapshot?: (snap: LiveGameSnapshot) => void;
  onState?: (data: Record<string, unknown>) => void;
  onSeatEvent?: (type: string, data: Record<string, unknown>) => void;
  onDayCommitted?: (data: Record<string, unknown>) => void;
  onDayAborted?: (data: Record<string, unknown>) => void;
  onDecreeEvent?: (type: string, data: Record<string, unknown>) => void;
  onAct2Day?: (pt: LiveAct2Point) => void;
  onFinal?: (data: Record<string, unknown>) => void;
  onConnectionChange?: (connected: boolean) => void;
}

/**
 * Subscribe to resumable `/api/v1/games/{id}/events` SSE stream with automatic reconnect.
 */
export function connectLiveGameStream(gameId: string, handlers: LiveEventHandlers): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let lastEventId = 0;
  let reconnectTimer = 0;

  const parse = (ev: MessageEvent): Record<string, unknown> | null => {
    if (ev.lastEventId) {
      const n = Number(ev.lastEventId);
      if (Number.isFinite(n) && n > lastEventId) lastEventId = n;
    }
    try {
      return JSON.parse(String(ev.data)) as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  const open = () => {
    if (closed) return;
    const url = `/api/v1/games/${encodeURIComponent(gameId)}/events${lastEventId > 0 ? `?lastEventId=${lastEventId}` : ""}`;
    es = new EventSource(url);
    es.onopen = () => handlers.onConnectionChange?.(true);

    es.addEventListener("game.snapshot", (ev) => {
      const data = parse(ev as MessageEvent);
      if (data) handlers.onSnapshot?.(data as unknown as LiveGameSnapshot);
    });
    es.addEventListener("game.state", (ev) => {
      const data = parse(ev as MessageEvent);
      if (data) handlers.onState?.(data);
    });
    for (const kind of ["seat.deliberating", "seat.reading", "seat.replied", "seat.failed"]) {
      es.addEventListener(kind, (ev) => {
        const data = parse(ev as MessageEvent);
        if (data) handlers.onSeatEvent?.(kind, data);
      });
    }
    es.addEventListener("day.committed", (ev) => {
      const data = parse(ev as MessageEvent);
      if (data) handlers.onDayCommitted?.(data);
    });
    es.addEventListener("day.aborted", (ev) => {
      const data = parse(ev as MessageEvent);
      if (data) handlers.onDayAborted?.(data);
    });
    for (const kind of ["decree.queued", "decree.delivered", "decree.expired", "prompt.injected", "econ.mutated"]) {
      es.addEventListener(kind, (ev) => {
        const data = parse(ev as MessageEvent);
        if (data) handlers.onDecreeEvent?.(kind, data);
      });
    }
    es.addEventListener("act2.day", (ev) => {
      const data = parse(ev as MessageEvent);
      if (data) {
        handlers.onAct2Day?.({
          day: Number(data.day ?? 0),
          score: Number(data.score ?? 0),
          delta: Number(data.delta ?? 0),
          keyframe: Boolean(data.keyframe),
        });
      }
    });
    es.addEventListener("game.final", (ev) => {
      const data = parse(ev as MessageEvent);
      if (data) handlers.onFinal?.(data);
    });

    es.onerror = () => {
      handlers.onConnectionChange?.(false);
      es?.close();
      es = null;
      if (!closed) {
        reconnectTimer = window.setTimeout(open, 1500);
      }
    };
  };

  open();

  return () => {
    closed = true;
    window.clearTimeout(reconnectTimer);
    es?.close();
    es = null;
  };
}
