/** What stands over the 3D city: one figure for each district, the words that agents write, and the key of the lens. */
import type { StageAnchors } from "../research-stage-boot";
import { compact, percent, type LensId } from "./lenses";
import type { DayView, SeatDay } from "./slice";

type Tag = readonly [text: string, tone?: "dated" | "blocked"];

/** The figure under a district, or null when that agent has nothing to report in this lens. */
export function tagOf(s: SeatDay, lens: LensId): Tag | null {
  switch (lens) {
    case "agents":
      return [percent(s.share)];
    case "policies":
      return s.dated ? [`${s.dated} dated`, "dated"] : null;
    case "trade":
      return s.refused ? [`${s.refused} blocked`, "blocked"] : null;
    case "awake":
      return !s.awake && s.fired ? [`${s.fired} ran`] : null;
    default:
      return null;
  }
}

/** Keeps the marks that do not cover each other, in the order of `wanted`. A mark is about 60 by 22 pixels, below its place. */
export function apart<T extends { readonly x: number; readonly y: number }>(wanted: readonly T[], dx = 58, dy = 23): T[] {
  const kept: T[] = [];
  for (const m of wanted) if (kept.every((k) => Math.abs(k.x - m.x) > dx || Math.abs(k.y - m.y) > dy)) kept.push(m);
  return kept;
}

/** Half the width of a figure of Economy, and how far it reaches above its column, with some air. */
const FIGURE = { half: 22, up: 19 };

/** The figures of Economy that fit: the chosen agent first, then the richest, clear of each other and of the landmark names. */
export function figuresOf<T extends { readonly id: string; readonly x: number; readonly y: number; readonly wealth?: number }>(
  columns: readonly T[], landmarks: StageAnchors["landmarks"], named: string | null, phone: boolean,
): T[] {
  const rank = (c: T) => (c.id === named ? Infinity : (c.wealth ?? 0));
  const clear = columns.filter((c) => landmarks.every((l) =>
    c.x + FIGURE.half < l.x || c.x - FIGURE.half > l.x + l.width || c.y < l.y || c.y - FIGURE.up > l.y + l.height));
  return apart(clear.sort((a, b) => rank(b) - rank(a)), phone ? 54 : 42, phone ? 24 : 18);
}

export function Marks({ lens, anchors, names, view, named, phone }: {
  lens: LensId;
  anchors: StageAnchors;
  names: readonly string[];
  view: DayView;
  /** The agent under the pointer, or else the chosen one. */
  named: string | null;
  phone: boolean;
}) {
  // Only what agents write themselves, like the figures on the left. Board posts and messages from rules stay out.
  const says = lens === "signals" ? anchors.bubbles.filter((b) => b.visible && b.isToday && !b.byPolicy && b.kind !== "post").slice(0, phone ? 1 : 3) : [];
  const at = (x: number, y: number) => ({ transform: `translate(${x}px, ${y}px)` });
  return (
    <div class="rv-marks" aria-hidden="true">
      {lens === "score"
        ? figuresOf(anchors.columns, anchors.landmarks, named, phone).map((c) => <div key={c.id} style={at(c.x, c.y)}><b class="rv-value">{compact(c.wealth!)}</b></div>)
        : apart(
            names
              .flatMap((name, i) => {
                const spot = anchors.seats.get(name);
                const seat = view.seats[i];
                const tag = seat && tagOf(seat, lens);
                const words = [named === name && name, tag?.[0]].filter(Boolean).join(", ");
                return spot && seat && words ? [{ name, ...spot, words, tone: tag?.[1], rank: named === name ? Infinity : seat.wealth }] : [];
              })
              .sort((a, b) => b.rank - a.rank),
          ).map((m) => (
            <div key={m.name} style={at(m.x, m.y)}><span class="rv-note" data-tone={m.tone}>{m.words}</span></div>
          ))}
      {says.map((b) => (
        <div key={`say-${b.seat}`} style={at(b.x, b.y)}>
          {/* A bubble near an edge moves in, so its words stay whole. */}
          <div class="rv-say" style={{ left: `${Math.max(8, Math.min(b.x - 18, anchors.width - 218)) - b.x}px` }}><b>{b.displayName} to {b.toLabel}</b><span>{b.text}</span></div>
        </div>
      ))}
    </div>
  );
}

const KEYS: Readonly<Record<LensId, readonly (readonly [mark: string, text: string])[]>> = {
  city: [],
  agents: [["owner", "Owner, stronger with more wealth"]],
  // Trade has a key of its own: the goods on the roads of the day, in their colors.
  trade: [],
  policies: [["ran", "More rules ran"], ["line", "Acts on"], ["dated", "Rules that stop on a fixed day"]],
  signals: [["line", "Messages between agents"]],
  awake: [["awake", "Awake"], ["woken", "Woken by an event"], ["asleep", "Asleep"]],
  score: [],
};

/** What the switch of Policies says: how many dependencies stand on the city, and the other choice. */
export function routeCount(lines: StageAnchors["lines"] | null, all: boolean, focus: string | null): { text: string; toggle: string | null } | null {
  if (!lines || lines.total <= 0) return null;
  const noun = lines.total === 1 ? "dependency" : "dependencies";
  // A chosen agent shows all of its own dependencies, and the rest of the web steps back.
  if (focus) return { text: `${lines.shown} ${noun} of ${focus}`, toggle: null };
  if (!all && lines.shown >= lines.total) return null;
  return { text: `Showing ${lines.shown} of ${lines.total} ${noun}`, toggle: all ? "Top only" : "Show all" };
}

/** At most this many goods have a name in the key. The rest are counted. */
const GOODS_NAMED = 8;
export const goodName = (good: string): string => good.charAt(0).toUpperCase() + good.slice(1).toLowerCase();

/** "28 heaviest of 64 corridors", when the day has more corridors than the city shows. */
export function corridorCount(lines: StageAnchors["lines"] | null, focus: string | null): string | null {
  if (!lines || lines.total <= lines.shown || focus) return null;
  return `${lines.shown} heaviest of ${lines.total} corridors`;
}

export function Key({ lens, lines, goods = [], allRoutes = false, focus = null, setAllRoutes }: {
  lens: LensId;
  lines: StageAnchors["lines"] | null;
  /** Trade: the goods on the roads, in the colors of their corridors. */
  goods?: StageAnchors["goods"];
  /** Policies: the whole web of dependencies instead of the strongest ones. */
  allRoutes?: boolean;
  /** The chosen agent, whose dependencies come first. */
  focus?: string | null;
  setAllRoutes?: (all: boolean) => void;
}) {
  if (lens === "trade") {
    if (!goods.length) return null;
    const more = goods.length - GOODS_NAMED;
    const count = corridorCount(lines, focus);
    return (
      <ul class="rv-key rv-goods" aria-label="Goods on the roads">
        {goods.slice(0, GOODS_NAMED).map((g) => <li key={g.good}><i data-mark="good" style={{ background: g.color }} />{goodName(g.good)}</li>)}
        {more > 0 && <li>{more} more</li>}
        {count && <li class="rv-routes">{count}</li>}
      </ul>
    );
  }
  if (!KEYS[lens].length) return null;
  const routes = lens === "policies" ? routeCount(lines, allRoutes, focus) : null;
  return (
    <ul class="rv-key">
      {KEYS[lens].map(([mark, text]) => <li key={mark}><i data-mark={mark} />{text}</li>)}
      {routes && (
        <li class="rv-routes">
          <span>{routes.text}</span>
          {routes.toggle && setAllRoutes && (
            <button type="button" aria-pressed={allRoutes} onClick={() => setAllRoutes(!allRoutes)}>{routes.toggle}</button>
          )}
        </li>
      )}
    </ul>
  );
}
