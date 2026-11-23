// Pure derivations for the views. The browser computes no game rules: only counts and lookups over exported facts.

import type { ObserverEvent } from "./events.gen";
import type { Snapshot } from "./types";

/** Direct-message counts sent by `from` to `to`, up to and including the snapshot's day. A group message counts
 *  once for each seat it reached. */
export function messageMatrix(snap: Snapshot, seats: string[]): number[][] {
  const index = new Map(seats.map((s, i) => [s, i]));
  const m = seats.map(() => seats.map(() => 0));
  for (const msg of Object.values(snap.messages)) {
    if (msg.broadcast) continue;
    const i = index.get(msg.from);
    for (const to of msg.to) {
      const j = index.get(to);
      if (i !== undefined && j !== undefined) m[i]![j]! += 1;
    }
  }
  return m;
}

export interface DeliveryCount {
  shown: number;
  queued: number;
  expired: number;
  notShown: number;
  gameEnded: number;
}

/** Each message's delivery states, counted, as the engine recorded them (shown means proved in a prompt). */
export function deliveryCounts(snap: Snapshot): { direct: DeliveryCount; broadcast: DeliveryCount } {
  const zero = (): DeliveryCount => ({ shown: 0, queued: 0, expired: 0, notShown: 0, gameEnded: 0 });
  const out = { direct: zero(), broadcast: zero() };
  for (const msg of Object.values(snap.messages)) {
    const c = msg.broadcast ? out.broadcast : out.direct;
    for (const state of Object.values(msg.delivery)) {
      if (state === "shown") c.shown++;
      else if (state === "queued") c.queued++;
      else if (state === "expired") c.expired++;
      else if (state === "not shown") c.notShown++;
      else if (state === "game ended") c.gameEnded++;
    }
  }
  return out;
}

export interface SeatDay {
  applied: string[];
  refused: { action: string; reason: string; charged: boolean }[];
  attempts: { number: number; transport: string; accepted: boolean; seconds: number; effort: string;
    pinStatus: string; usage: Record<string, unknown> | null; costUsd: number | null }[];
  wake: { bytes: number; tokens: number; exact: boolean; omitted: Record<string, unknown> } | null;
  resolved: string;
  proved: { item: string; start: number; end: number }[];
  flows: Record<string, number>;
}

/** One seat's day, from the committed day's events. */
export function seatDay(events: ObserverEvent[], seat: string): SeatDay {
  const out: SeatDay = { applied: [], refused: [], attempts: [], wake: null, resolved: "", proved: [], flows: {} };
  for (const e of events) {
    if (e.seat !== seat) continue;
    switch (e.type) {
      case "action_applied":
        out.applied.push(e.data.result);
        break;
      case "action_refused":
        out.refused.push({ action: e.data.action, reason: e.data.reason, charged: e.data.charged });
        break;
      case "attempt_recorded":
        out.attempts.push({ number: e.data.number, transport: e.data.transport, accepted: e.data.accepted,
          seconds: e.data.seconds, effort: e.data.effort, pinStatus: e.data.pin_status,
          usage: e.data.usage, costUsd: e.data.cost_usd });
        break;
      case "wake_opened":
        out.wake = { bytes: e.data.prompt_bytes, tokens: e.data.tokens, exact: e.data.tokens_exact,
          omitted: e.data.omitted };
        break;
      case "wake_resolved":
        out.resolved = e.data.status + (e.data.reply ? ` (${e.data.reply})` : "");
        break;
      case "channel_delivery_checked":
        out.proved.push({ item: e.data.item, start: e.data.start, end: e.data.end });
        break;
      case "resource_flow": {
        const key = `${e.data.cause} ${e.data.item}`;
        out.flows[key] = (out.flows[key] ?? 0) + e.data.qty;
        break;
      }
    }
  }
  return out;
}

/** Split a prompt into plain and proved pieces, for highlighting the proved byte spans. */
export function highlight(prompt: string, spans: { item: string; start: number; end: number }[]):
  { text: string; item: string | null }[] {
  const bytes = new TextEncoder().encode(prompt);
  const dec = new TextDecoder();
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: { text: string; item: string | null }[] = [];
  let at = 0;
  for (const s of sorted) {
    if (s.start < at || s.end > bytes.length) continue;
    if (s.start > at) out.push({ text: dec.decode(bytes.slice(at, s.start)), item: null });
    out.push({ text: dec.decode(bytes.slice(s.start, s.end)), item: s.item });
    at = s.end;
  }
  if (at < bytes.length) out.push({ text: dec.decode(bytes.slice(at)), item: null });
  return out;
}
