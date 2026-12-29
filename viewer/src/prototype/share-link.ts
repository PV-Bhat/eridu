/**
 * Canonical Share & Cite Deep-Link Builder / Parser · Project ERiDU (v12.9.0)
 *
 * Preserves camera pose (`pose`), followed seat (`follow`), chronicle/reel caption ID (`beat`),
 * episode playback coordinates (`ep`, `ch`, `t`, `from`), curtain split (`curtain`),
 * platform screen (`screen`), and legacy `?run=` / `?city=` / `?era=` / `?act=` / `?view=` links.
 * Captions travel strictly as ID tokens (`beat`), never free text.
 *
 * Every screen has a path (`/explore?run=...`). Old `?screen=` links still parse.
 */
import { SCREEN_PATHS, isRouted, splitPath } from "../site/routes";

export type ShareScreenId = "home" | "guide" | "bench" | "research" | "data" | "explore" | "watch" | "swarm" | "tutorial" | "studio";

export interface ShareLinkState {
  screen?: ShareScreenId;
  finding?: string;
  step?: number;
  game?: string | null;
  run?: string | null;
  day?: number | null;
  era?: "act1" | "act2";
  lens?: string | null;
  sky?: string | null;
  pose?: string | null;
  follow?: string | null;
  beat?: string | null;
  ep?: number | null;
  ch?: number | null;
  t?: number | null;
  from?: string | null;
  curtain?: string | null;
  figure?: number | null;
}

const VALID_SCREENS = new Set<ShareScreenId>([
  "home", "guide", "bench", "research", "data", "explore", "watch", "swarm", "tutorial", "studio",
]);
/** Safe ID token for `beat`, `from`, `follow`, `curtain` (never allows free-text prose). */
const SAFE_TOKEN_RE = /^[a-zA-Z0-9._:@/+,-]{1,120}$/;

function cleanToken(v: string | null | undefined): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || !SAFE_TOKEN_RE.test(t)) return null;
  return t;
}

function cleanPositiveInt(v: number | null | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const n = Math.floor(v);
  return n > 0 ? n : null;
}

function cleanNonNegativeSec(v: number | null | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  // Round to nearest 0.1s to keep URLs compact and deterministic
  return Math.round(v * 10) / 10;
}

function parseIntParam(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const floored = Math.floor(n);
  return floored > 0 ? floored : null;
}

function parseSecParam(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10) / 10;
}

/**
 * Build a canonical shareable URL preserving all ShareLinkState parameters.
 * Strips stale query/hash from `baseHref` and puts the path of the screen next to its last segment.
 */
export function buildShareLinkUrl(baseHref: string, state: ShareLinkState): string {
  const sp = new URLSearchParams();

  if (state.screen && VALID_SCREENS.has(state.screen)) {
    // Tutorial and Studio are tools inside Explore.
    if (!isRouted(state.screen)) sp.set("screen", state.screen);
    if (state.screen === "research" && state.finding && /^[a-z0-9-]+$/.test(state.finding)) sp.set("finding",state.finding);
    if (state.screen === "tutorial" && state.step && Number.isInteger(state.step) && state.step >= 1 && state.step <= 6) sp.set("step",String(state.step));
  }

  const game = cleanToken(state.game);
  if (game) {
    sp.set("game", game);
  }

  const run = typeof state.run === "string" ? state.run.trim() : "";
  if (run && run !== "auto") {
    sp.set("run", run);
  }

  if (state.era === "act2") {
    sp.set("era", "act2");
  } else if (state.era === "act1") {
    sp.set("era", "act1");
  }

  const day = cleanPositiveInt(state.day);
  if (day !== null) {
    sp.set("day", String(day));
  }

  const lens = cleanToken(state.lens);
  if (lens) {
    sp.set("lens", lens);
  }

  const sky = cleanToken(state.sky);
  if (sky) {
    sp.set("sky", sky);
  }

  const follow = cleanToken(state.follow);
  if (follow) {
    sp.set("follow", follow);
  }

  const pose = cleanToken(state.pose);
  if (pose) {
    sp.set("pose", pose);
  }

  const beat = cleanToken(state.beat);
  if (beat) {
    sp.set("beat", beat);
  }

  const ep = cleanPositiveInt(state.ep);
  if (ep !== null) {
    sp.set("ep", String(ep));
  }

  const ch = cleanPositiveInt(state.ch);
  if (ch !== null) {
    sp.set("ch", String(ch));
  }

  const t = cleanNonNegativeSec(state.t);
  if (t !== null) {
    sp.set("t", String(t));
  }

  const from = cleanToken(state.from);
  if (from) {
    sp.set("from", from);
  }

  const curtain = cleanToken(state.curtain);
  if (curtain) {
    sp.set("curtain", curtain);
  }

  if (typeof state.figure === "number" && Number.isInteger(state.figure) && state.figure >= 0 && state.figure <= 6) {
    sp.set("figure", String(state.figure));
  }

  // Strip any existing query/hash from baseHref cleanly
  const base = baseHref.split("#")[0]!.split("?")[0]!;
  const screen = state.screen && VALID_SCREENS.has(state.screen) ? state.screen : null;
  const { root } = splitPath(/^https?:\/\/[^/]+$/i.test(base) ? base + "/" : base);
  const cleanBase = screen === null ? base : root + SCREEN_PATHS[isRouted(screen) ? screen : "explore"];
  const qs = sp.toString();
  return qs ? `${cleanBase}?${qs}` : cleanBase;
}

/**
 * Parse a query string, a path with a query, or a full URL into a normalized `ShareLinkState`.
 * Backward-compatible with legacy `?run=`, `?city=`, `?era=machine`, `?act=2`, `?view=`, `?agent=`, `?seat=`, `?split=1`.
 * Bare URLs have `screen: undefined` (opening Home); legacy `?run=` URLs without `screen=` resolve to `screen: "explore"`.
 */
export function parseShareLinkUrl(search: string): ShareLinkState {
  let query = search;
  const qIdx = search.indexOf("?");
  if (qIdx >= 0) {
    query = search.slice(qIdx + 1);
  }
  const hashIdx = query.indexOf("#");
  if (hashIdx >= 0) {
    query = query.slice(0, hashIdx);
  }
  // A bare query such as `run=a` has no path. `/explore` and `https://host/explore` have one.
  const path = (qIdx >= 0 ? search.slice(0, qIdx) : /^(?:\/|https?:)/i.test(search) ? search.split("#")[0]! : "");
  if (path && qIdx < 0) query = "";
  const sp = new URLSearchParams(query);
  const out: ShareLinkState = {};

  const asked = (sp.get("screen") ?? "").trim().toLowerCase();
  // Two addresses that moved: the Play lobby is now Explore, and the Data tab of Research is now its own screen.
  const rawScreen = (asked === "play" ? "explore"
    : asked === "research" && sp.get("tab") === "data" ? "data"
    : asked || splitPath(path).screen || "") as ShareScreenId;
  const hasValidScreen = VALID_SCREENS.has(rawScreen);

  const run = (sp.get("run") ?? sp.get("city") ?? "").trim();
  if (run && run !== "auto") {
    out.run = run;
  }

  const game = cleanToken(sp.get("game"));
  if (game) {
    out.game = game;
  }

  const ep = parseIntParam(sp.get("ep")?.replace(/^ep/i,"") ?? null);
  if (ep !== null) out.ep = ep;

  const ch = parseIntParam(sp.get("ch"));
  if (ch !== null) out.ch = ch;

  const t = parseSecParam(sp.get("t"));
  if (t !== null) out.t = t;

  if (game && (!hasValidScreen || asked === "play")) {
    out.screen = "swarm";
  } else if (hasValidScreen) {
    out.screen = rawScreen;
  } else if (out.run) {
    // Blueprint §1.1: Any URL with `run=` and no `screen=` opens Explore
    out.screen = "explore";
  } else if (out.ep != null) {
    out.screen = "watch";
  }

  const finding = sp.get("finding");
  if (out.screen === "research" && finding && /^[a-z0-9-]+$/.test(finding)) out.finding = finding;
  if (out.screen === "tutorial" && /^[1-6]$/.test(sp.get("step") ?? "")) out.step = Number(sp.get("step"));
  const day = parseIntParam(sp.get("day"));
  if (day !== null) out.day = day;

  const rawEra = (sp.get("era") ?? "").trim().toLowerCase();
  const rawAct = (sp.get("act") ?? "").trim();
  if (rawEra === "act2" || rawEra === "machine" || rawAct === "2") {
    out.era = "act2";
  } else if (rawEra === "act1" || rawEra === "swarm" || rawAct === "1") {
    out.era = "act1";
  } else if (day !== null && day > 100 && !sp.has("city")) {
    out.era = "act2";
  }

  const lens = cleanToken(sp.get("lens") ?? sp.get("view"));
  if (lens) out.lens = lens;

  const sky = cleanToken(sp.get("sky"));
  if (sky) out.sky = sky;

  const pose = cleanToken(sp.get("pose"));
  if (pose) out.pose = pose;

  const follow = cleanToken(sp.get("follow") ?? sp.get("seat") ?? sp.get("agent"));
  if (follow) out.follow = follow;

  const beat = cleanToken(sp.get("beat"));
  if (beat) out.beat = beat;

  const from = cleanToken(sp.get("from"));
  if (from) out.from = from;

  const curtain = cleanToken(sp.get("curtain") ?? (sp.get("split") === "1" ? "1" : null));
  if (curtain) out.curtain = curtain;

  const rawFig = (sp.get("figure") ?? "").trim();
  if (/^[0-6]$/.test(rawFig)) {
    out.figure = Number(rawFig);
  }

  return out;
}
