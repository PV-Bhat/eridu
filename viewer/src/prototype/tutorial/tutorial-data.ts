import type { CartTrip, ResearchDayFrame, AgentDistrictData } from "../types";
import { describePolicy } from "../policy/policy-sentence";

export function chooseCart(carts: CartTrip[], moss: string, live: (id: string) => boolean) {
  const preferred = (c: CartTrip) => Number(c.fromSeat === moss || c.toSeat === moss);
  return carts
    .filter((c) => c.toKind === "agent" && c.by === "policy" && c.policyId)
    .sort((a, b) => preferred(b) - preferred(a) || b.qty - a.qty || a.id.localeCompare(b.id))
    .find((c) => live(c.id));
}
export function chooseRule(frame: ResearchDayFrame, cart?: CartTrip) {
  const rules = frame.agents.flatMap((a) => a.policies).filter((p) => !p.paused);
  const linked = (p: (typeof rules)[number]) => p.id === cart?.policyId && p.seat === cart.policySeat;
  rules.sort(
    (a, b) =>
      Number(linked(b)) - Number(linked(a)) ||
      b.firedToday - a.firedToday ||
      a.id.localeCompare(b.id) ||
      a.seat.localeCompare(b.seat),
  );
  for (const p of rules) {
    const sentence = describePolicy(
      p,
      frame.day,
      (seat) => frame.agents.find((a) => a.seat === seat)?.displayName ?? seat,
    );
    const text = "When " + sentence.when + ", " + sentence.action;
    if (sentence.moreConditions || sentence.action === "no action" || (!linked(p) && text.length >= 90))
      continue;
    return {
      id: p.id,
      text,
      author: frame.agents.find((a) => a.seat === p.seat)?.displayName ?? p.seat,
      seat: p.seat,
      fired: p.firedToday,
      linked: linked(p),
    };
  }
}
export function mossNote(moss: AgentDistrictData) {
  const post = moss.boardPost;
  return post?.day === 2
    ? post.text.match(/I am switching to bread as Agent-1 suggested\./i)?.[0]
    : undefined;
}
