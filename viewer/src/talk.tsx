// The Talk panel: what the agents said on a day, as a short feed over the picture. Messages (to one agent or to
// everyone) and posts (an agent's public board), from the day's snapshot. Delivery states stay in Advanced.

import { useState } from "preact/hooks";
import { iconUrl } from "./icons";
import { agentName } from "./names";
import type { RunData } from "./story";

interface Said { id: string; from: string; to: string; text: string; byPolicy: boolean; kind: "message" | "post" }

/** Messages sent and posts published on `day`, in the order they were sent. */
export function talkOf(data: RunData, day: number): Said[] {
  const snap = data.snaps[day], prev = data.snaps[day - 1];
  if (!snap || day < 1) return [];
  const out: Said[] = Object.values(snap.messages)
    .filter((m) => m.day === day)
    .sort((a, b) => Number(a.id.replace(/\D+/g, "")) - Number(b.id.replace(/\D+/g, "")))
    .map((m) => ({ id: m.id, from: m.from, kind: "message" as const, text: m.text, byPolicy: m.source === "policy",
      to: m.broadcast ? "everyone" : m.to.map(agentName).join(", ") }));
  for (const [seat, s] of Object.entries(snap.seats)) {
    const before = prev?.seats[seat]?.post;
    if (s.post?.text && s.post.version !== before?.version)
      out.push({ id: `post:${seat}`, from: seat, to: "its board", text: s.post.text, byPolicy: false, kind: "post" });
  }
  return out;
}

export function Talk({ data, day }: { data: RunData; day: number }) {
  const [open, setOpen] = useState(true);
  const [full, setFull] = useState<string | null>(null);
  const said = talkOf(data, day);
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
      to: m.broadcast ? "everyone" : m.to.map(agentName).join(", ") }));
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
