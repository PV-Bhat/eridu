// The Talk panel: what the agents said on a day, as a short feed over the picture. Messages (to one agent or to
// everyone) and posts (an agent's public board), from the day's snapshot. Delivery states stay in Advanced.

import { useMemo, useState } from "preact/hooks";
import { iconUrl } from "./icons";
import { naturalSort } from "./load";
import { agentName } from "./names";
import type { RunData } from "./story";

export interface Said { id: string; from: string; to: string; text: string; byPolicy: boolean; kind: "message" | "post" }

/** One chat-bubble item for the RPG Character Card's Talk tab: messages sent/received and board posts, with delivery proof. */
export interface BubbleItem {
  id: string;
  day: number;
  direction: "out" | "in";
  kind: "direct" | "broadcast" | "post";
  from: string;
  toLabel: string;
  text: string;
  byPolicy: boolean;
  /** Proved delivery status from snapshot (`"shown"` = proved in prompt, `"queued"`, `"expired"`, `"not shown"`, etc.). */
  delivery: "proved" | "partial" | "queued" | "unproved" | "post";
  deliveryDetail: string;
}

/** Messages sent and posts published on `day`, in the order they were sent. */
export function talkOf(data: RunData, day: number): Said[] {
  const snap = data.snaps[day], prev = data.snaps[day - 1];
  if (!snap || day < 1) return [];
  const out: Said[] = Object.values(snap.messages)
    .filter((m) => m.day === day)
    .sort((a, b) => Number(a.id.replace(/\D+/g, "")) - Number(b.id.replace(/\D+/g, "")))
    .map((m) => ({ id: m.id, from: m.from, kind: "message" as const, text: m.text, byPolicy: m.source === "policy",
      to: m.broadcast ? "everyone" : naturalSort(m.to).map(agentName).join(", ") }));
  for (const [seat, s] of naturalSort(Object.entries(snap.seats), ([k]) => k)) {
    const before = prev?.seats[seat]?.post;
    if (s.post?.text && s.post.version !== before?.version)
      out.push({ id: `post:${seat}`, from: seat, to: "its board", text: s.post.text, byPolicy: false, kind: "post" });
  }
  return out;
}

/** Build an agent's RPG chat-bubble history through `day` (most recent first, capped at `limit` items). */
export function agentBubbles(data: RunData, day: number, seat: string, limit = 60): BubbleItem[] {
  const snap = data.snaps[day];
  if (!snap || day < 1) return [];
  const items: (BubbleItem & { sortKey: number })[] = [];

  // Messages sent by `seat` or delivered/addressed to `seat` on or before `day`
  for (const m of Object.values(snap.messages)) {
    if (m.day > day) continue;
    const isOut = m.from === seat;
    const isIn = !isOut && (m.broadcast || m.to.includes(seat) || seat in m.delivery);
    if (!isOut && !isIn) continue;

    const states = Object.entries(m.delivery);
    let delivery: BubbleItem["delivery"] = "unproved";
    let deliveryDetail = "";
    if (isIn) {
      const st = m.delivery[seat];
      if (st === "shown") { delivery = "proved"; deliveryDetail = "proved in prompt"; }
      else if (st === "queued") { delivery = "queued"; deliveryDetail = "queued"; }
      else { delivery = "unproved"; deliveryDetail = st ?? "not shown"; }
    } else {
      const shownCount = states.filter(([, st]) => st === "shown").length;
      const queuedCount = states.filter(([, st]) => st === "queued").length;
      if (states.length > 0 && shownCount === states.length) {
        delivery = "proved";
        deliveryDetail = states.length === 1 ? "proved" : `proved (${shownCount}/${states.length})`;
      } else if (shownCount > 0) {
        delivery = "partial";
        deliveryDetail = `${shownCount}/${states.length} proved`;
      } else if (queuedCount > 0) {
        delivery = "queued";
        deliveryDetail = `${queuedCount} queued`;
      } else {
        delivery = "unproved";
        deliveryDetail = states[0]?.[1] ?? "unproved";
      }
    }

    const numId = Number(m.id.replace(/\D+/g, "")) || 0;
    items.push({
      id: m.id,
      day: m.day,
      direction: isOut ? "out" : "in",
      kind: m.broadcast ? "broadcast" : "direct",
      from: m.from,
      toLabel: m.broadcast ? "everyone" : naturalSort(m.to).map(agentName).join(", "),
      text: m.text,
      byPolicy: m.source === "policy",
      delivery,
      deliveryDetail,
      sortKey: m.day * 1e6 + numId,
    });
  }

  // Board post updates by `seat` up to `day`
  let lastVersion = 0;
  for (let d = 1; d <= day; d++) {
    const post = data.snaps[d]?.seats[seat]?.post;
    if (post?.text && post.version > lastVersion) {
      lastVersion = post.version;
      const readers = post.readers[String(post.version)] ?? [];
      items.push({
        id: `post:${seat}:v${post.version}`,
        day: d,
        direction: "out",
        kind: "post",
        from: seat,
        toLabel: `board v${post.version}`,
        text: post.text,
        byPolicy: false,
        delivery: readers.length > 0 ? "proved" : "post",
        deliveryDetail: readers.length > 0 ? `proved to ${readers.length} reader${readers.length === 1 ? "" : "s"}` : "board post",
        sortKey: d * 1e6 + 900000 + post.version,
      });
    }
  }

  return items
    .sort((a, b) => b.sortKey - a.sortKey)
    .slice(0, limit)
    .map(({ sortKey: _k, ...rest }) => rest);
}

export function Talk({ data, day }: { data: RunData; day: number }) {
  const [open, setOpen] = useState(true);
  const [full, setFull] = useState<string | null>(null);
  const said = useMemo(() => talkOf(data, day), [data, day]);
  if (day < 1) return null;
  return (
    <aside class={`talk${open ? "" : " closed"}`} aria-label="What the agents said today">
      <button class="talk-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <img src={iconUrl("message-hand")} width={18} height={18} alt="" />
        <span>Talk</span><span class="count">{said.length}</span>
        <span class="chev">{open ? "–" : "+"}</span>
      </button>
      {open && (
        <ol class="talk-list">
          {said.length === 0 && <li class="empty">Nobody said anything today.</li>}
          {said.map((m) => (
            <li class={full === m.id ? "full" : ""} onClick={() => setFull(full === m.id ? null : m.id)}
              title={full === m.id ? "" : "Click for the whole message"}>
              <div class="who">
                <img src={iconUrl(m.byPolicy ? "message-policy" : "message-hand")} width={14} height={14}
                  alt={m.kind === "post" ? "post" : m.byPolicy ? "sent by a policy" : "written by hand"} />
                <b>{agentName(m.from)}</b>
                <span class="to">{m.kind === "post" ? "posted on its board" : `→ ${m.to}`}</span>
              </div>
              <p>{m.text}</p>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

/** What one agent said on `day` (its messages and post) and what it was shown that day (its delivery turned "shown"). */
export function conversationOf(data: RunData, day: number, seat: string): { said: Said[]; heard: Said[] } {
  const snap = data.snaps[day], prev = data.snaps[day - 1];
  if (!snap || day < 1) return { said: [], heard: [] };
  const said = talkOf(data, day).filter((m) => m.from === seat);
  const heard: Said[] = Object.values(snap.messages)
    .filter((m) => m.from !== seat && m.delivery[seat] === "shown" && prev?.messages[m.id]?.delivery[seat] !== "shown")
    .sort((a, b) => Number(b.id.replace(/\D+/g, "")) - Number(a.id.replace(/\D+/g, "")))
    .map((m) => ({ id: m.id, from: m.from, kind: "message" as const, text: m.text, byPolicy: m.source === "policy",
      to: m.broadcast ? "everyone" : naturalSort(m.to).map(agentName).join(", ") }));
  return { said: said.reverse(), heard };
}

/** The messages part of an agent's card: what it said and what it heard that day, each entry expandable. */
export function Conversation({ data, day, seat }: { data: RunData; day: number; seat: string }) {
  const [full, setFull] = useState<string | null>(null);
  const { said, heard } = conversationOf(data, day, seat);
  const entry = (m: Said, mine: boolean) => (
    <li class={full === m.id ? "full" : ""} onClick={() => setFull(full === m.id ? null : m.id)}>
      <div class="who">
        <img src={iconUrl(m.byPolicy ? "message-policy" : "message-hand")} width={14} height={14}
          alt={m.byPolicy ? "sent by a policy" : "written by hand"} />
        {mine ? <span class="to">{m.kind === "post" ? "on its board" : `→ ${m.to}`}</span>
          : <><b>{agentName(m.from)}</b><span class="to">{m.to === "everyone" ? "→ everyone" : "→ to it"}</span></>}
      </div>
      <p>{m.text}</p>
    </li>
  );
  return (
    <div class="conversation">
      <h3>Said today <span class="muted">{said.length}</span></h3>
      {said.length ? <ol class="talk-list">{said.map((m) => entry(m, true))}</ol> : <p class="muted">Nothing.</p>}
      <h3>Heard today <span class="muted">{heard.length}</span></h3>
      {heard.length ? <ol class="talk-list">{heard.map((m) => entry(m, false))}</ol> : <p class="muted">Nothing.</p>}
    </div>
  );
}
