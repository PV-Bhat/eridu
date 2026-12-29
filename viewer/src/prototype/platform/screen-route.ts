/**
 * Zero-dependency route and seat helpers extracted from `platform/screens.ts`
 * so `scene.ts` and boot guards never pull episode, SEO, or audio modules.
 */
import { parseShareLinkUrl, type ShareScreenId } from "../share-link";
import type { ResearchDayFrame } from "../types";

export type Screen = ShareScreenId;

export function screenFromSearch(search: string, pathname = globalThis.location?.pathname ?? "/"): Screen {
  const route = parseShareLinkUrl(pathname + search);
  const params = new URLSearchParams(search);

  if (route.screen) return route.screen;
  return ["run", "source", "sourceId", "city", "day", "era", "panel", "lens", "view", "pose", "zoom", "from", "follow", "beat",
    "gallery", "classic", "cinema", "arrival_preview"].some((key) => params.has(key)) ? "explore" : "home";
}

export function seatInFrame(frame: ResearchDayFrame | null, seat?: string | null): string | null {
  if (!seat || !frame) return null;
  const exact = frame.agents.find((agent) => agent.seat === seat);
  if (exact) return exact.seat;
  const number = /^Agent-(\d+)$/i.exec(seat);
  const legacy = /^S(\d+)$/i.exec(seat);
  const index = number ? Number(number[1]) - 1 : legacy ? Number(legacy[1]) : -1;
  return frame.agents[index]?.seat ?? null;
}
