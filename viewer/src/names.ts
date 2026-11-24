// How the main views name a seat: "Agent-1" for S00, "Agent-2" for S01, and so on. The run files, the agents'
// own messages and the Advanced tab keep the seat ids (S00), so a record always matches its file.

export function agentName(seat: string): string {
  const m = /^S(\d+)$/.exec(seat);
  return m ? `Agent-${Number(m[1]) + 1}` : seat;
}

/** Seat ids inside a sentence (an agent's message, a policy's target), named as the main views name them. */
export function agentNames(text: string): string {
  return text.replace(/\bS(\d+)\b/g, (_, n: string) => `Agent-${Number(n) + 1}`);
}
