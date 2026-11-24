// What the agents say, for the City: the messages and posts of a day with the phase each was sent in, and the speech
// bubble over an agent's pawn at a moment of the day. Pure, from the snapshots and the events. What an agent heard is
// `conversationOf` in `talk.tsx`, which the seat card shows.

import type { ObserverEvent } from "../events.gen";
import { agentName } from "../names";
import type { Snapshot } from "../types";

export interface Speech {
  id: string;
  kind: "message" | "post";
  from: string;
  to: string[]; // a message's recipients; empty for a post
  broadcast: boolean;
  text: string;
  byPolicy: boolean; // sent by a policy, not written by hand
  day: number;
  phase: string | null; // the phase it was sent in; null when the events do not say
}

const order = (id: string) => Number(id.replace(/\D+/g, "")) || 0;

/** The messages sent and the posts published on the snapshot's day, in the order they were sent. */
export function saidOn(snapshot: Snapshot, prev: Snapshot | null, events: readonly ObserverEvent[]): Speech[] {
  const sentIn = new Map<string, string>(), postedIn = new Map<string, string>();
  for (const e of events) {
    if (e.type === "message_queued") sentIn.set(e.data.message, e.phase);
    else if (e.type === "post_published" && e.seat) postedIn.set(e.seat, e.phase);
  }
  const out: Speech[] = Object.values(snapshot.messages ?? {}).filter((m) => m.day === snapshot.day)
    .sort((a, b) => order(a.id) - order(b.id))
    .map((m) => ({ id: m.id, kind: "message" as const, from: m.from, to: m.to, broadcast: m.broadcast, text: m.text,
      byPolicy: m.source === "policy", day: m.day, phase: sentIn.get(m.id) ?? null }));
  for (const [seat, s] of Object.entries(snapshot.seats)) {
    if (s.post?.text && s.post.version !== prev?.seats[seat]?.post?.version && snapshot.day >= 1) {
      out.push({ id: `post:${seat}`, kind: "post", from: seat, to: [], broadcast: false, text: s.post.text, byPolicy: false,
        day: snapshot.day, phase: postedIn.get(seat) ?? null });
    }
  }
  return out;
}

/** Who a speech is for, in a few words: "all", "Agent-5", "its board". */
export const toWhom = (s: Speech): string => (s.kind === "post" ? "its board" : s.broadcast ? "all"
  : s.to.length <= 2 ? s.to.map(agentName).join(", ") : `${agentName(s.to[0]!)} +${s.to.length - 1}`);

/** The first few words of a text. */
export function opening(text: string, words = 6): string {
  const all = text.trim().split(/\s+/);
  return all.length <= words ? all.join(" ") : `${all.slice(0, words).join(" ")}…`;
}

export interface Bubble { seat: string; text: string; to: string; byPolicy: boolean; more: number; ids: string[] }

/**
 * The speech bubbles at a clock value (0 to the number of phases): one per agent that spoke in the phase now running
 * or the one before it. So a bubble appears when its phase starts, stays through the next phase, and is gone after.
 * An agent that said several things has one bubble and a count of the rest.
 */
export function bubblesAt(said: readonly Speech[], phases: readonly string[], clock: number): Bubble[] {
  const now = Math.floor(clock);
  const by = new Map<string, Speech[]>();
  for (const s of said) {
    const at = s.phase === null ? -1 : phases.indexOf(s.phase);
    if (at < 0 || now < at || now > at + 1 || clock >= phases.length) continue;
    (by.get(s.from) ?? by.set(s.from, []).get(s.from)!).push(s);
  }
  return [...by].map(([seat, list]) => {
    // The bubble shows the most particular thing said: a message to one agent before one to all, before a post.
    const direct = list.filter((s) => s.kind === "message" && !s.broadcast), messages = list.filter((s) => s.kind === "message");
    const top = direct[direct.length - 1] ?? messages[messages.length - 1] ?? list[list.length - 1]!;
    return { seat, text: opening(top.text), to: toWhom(top), byPolicy: top.byPolicy, more: list.length - 1, ids: list.map((s) => s.id) };
  });
}
