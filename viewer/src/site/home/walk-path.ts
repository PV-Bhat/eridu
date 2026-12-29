/**
 * The numbers of the home page, so they can be tested without a page: where the harbor stands on the screen, which
 * slide the scroll has reached, and how far night has fallen.
 */

/** Height of the waterline, as a share of the sky from the top. The water is below it. */
export const HORIZON = 0.785;

/**
 * The drawing of `scripts/export-hero-waterfront.mjs`, in pixels of the 1200 x 630 social card: x from `x0` to `x1`,
 * `top` above the quay and `bottom` below it. The card itself is x 0 to 1200, and its middle stands in the middle of
 * the screen. `sun` is where the card has its sun.
 */
export const HARBOR = { x0: -600, x1: 1800, top: 128, bottom: 4, middle: 600, sun: 670 } as const;
/** The tallest thing in the harbor, the lantern on the dome, with a little air above it. */
export const SKYLINE = 112;
/** The harbor light on its tower. */
export const BEACON = { x: 1150.6, y: 85.1 } as const;
/** `hero-sailboat.svg`: x from -32, 68 wide, the mast top 90 above the waterline, 92 high in all. */
export const BOAT = { x0: -32, width: 68, top: 90, height: 92 } as const;

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const ease = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Reads a line through points. Outside the points it holds the first or last value. */
export function through(points: readonly (readonly [number, number])[], x: number): number {
  const next = points.findIndex(([at]) => at > x);
  if (next === 0) return points[0]![1];
  if (next < 0) return points.at(-1)![1];
  const [[x0, y0], [x1, y1]] = [points[next - 1]!, points[next]!];
  return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
}

/**
 * Screen pixels for one pixel of the card. A wide screen shows the whole card at the height it has on the card, or
 * more of both banks when it is wider still. A phone shows the middle: the temple, the arch and the bridge.
 */
export function harborScale(width: number, height: number): number {
  if (width < height) return Math.min(height / 630, width / 560);
  return Math.max(Math.min(height / 630, width / 1200), width / (HARBOR.x1 - HARBOR.x0));
}

/** The part of the drawing that a screen shows, in card pixels. */
export function harborSpan(width: number, height: number): readonly [number, number] {
  const half = width / harborScale(width, height) / 2;
  return [HARBOR.middle - half, HARBOR.middle + half];
}

/**
 * Where the walk stands: 0 is the hero, 1 the first slide, 2 to 6 the five findings and 7 the last slide. `walk.ts`
 * turns scroll positions into these steps.
 */
export const SLIDES = ["intro", "parity", "capability", "promise-gap", "boundaries", "secret-order", "finale"] as const;
export type SlideId = (typeof SLIDES)[number];

/**
 * The slide in the middle of the screen. Before the first one, the stage already holds it. The last one, where the live
 * frame widens, takes over once it is half way in.
 */
export function slideAt(step: number): SlideId {
  return SLIDES[clamp(Math.round(step) - 1, 0, SLIDES.length - 1)]!;
}

/** Full night: a starry midnight over the harbor. Its lamps stay on. */
export const DEEPEST = 1;

/**
 * How far night has fallen, from `dusk` at the top of the page (0 by day, a little more in the dark theme): past 0.75
 * at the second finding, and full night from the fifth finding to the last screen. It never gets lighter on the way down.
 */
export function nightAt(step: number, dusk = 0): number {
  const twilight = Math.max(dusk + 0.08, 0.5);
  if (step <= 1) return dusk + (twilight - dusk) * ease(0, 1, step);
  if (step <= 3) return twilight + (0.78 - twilight) * ease(1, 3, step);
  return 0.78 + (DEEPEST - 0.78) * ease(3, 6, step);
}

/**
 * The staged reveal of a slide, as shares of its own scroll. A slide starts `LEAD` screens before it pins, so its title
 * scrolls in alone and stops. Then the words come in under it, the figure grows, and the chip to Research lights up.
 * The slide pins at 0.385 (`LEAD / (LEAD + 0.8)` for a slide of 180svh), and everything is whole by 0.71, so the slide
 * stands complete and crisp in the middle of the screen for the rest of its dwell.
 */
export const LEAD = 0.5;
export const STAGES = {
  title: [0, 0.3],
  body: [0.39, 0.49],
  viz: [0.47, 0.65],
  chip: [0.65, 0.71],
} as const;
export type Stage = keyof typeof STAGES;

/** How far a slide is through its own scroll: 0 when it starts, 1 when it is done. */
export function progressIn(y: number, start: number, end: number): number {
  return end > start ? clamp((y - start) / (end - start)) : y >= start ? 1 : 0;
}

/** Each stage of a slide at its progress `p`. The figure is linear, since each of its marks eases on its own. */
export function stagesAt(p: number): Record<Stage, number> {
  const linear = (from: number, to: number) => clamp((p - from) / (to - from));
  return {
    title: ease(...STAGES.title, p),
    body: ease(...STAGES.body, p),
    viz: linear(...STAGES.viz),
    chip: ease(...STAGES.chip, p),
  };
}

/**
 * How much of a staged slide is still there as it leaves, `gone` screens after it unpins. It is whole while it is pinned,
 * and hands over to the title of the next slide, which starts half a screen later.
 */
export const EXIT = [0.16, 0.76] as const;
export function staysAt(gone: number): number {
  return 1 - ease(EXIT[0], EXIT[1], gone);
}

/**
 * The caption of the live frame on a phone: the model, the day and the lens, so the lens is never cut off.
 * "Claude Opus 5.6 · 20 agents · Day 100 · Ownership" becomes "Opus 5.6 · Day 100 · Ownership".
 */
export function shortCaption(caption: string): string {
  const parts = caption.split(" · ");
  if (parts.length <= 3) return caption;
  return [parts[0]!.replace(/^Claude /, ""), ...parts.slice(-2)].join(" · ");
}

/**
 * The curtain of the first slide, as a share of its own scroll. The live city fills the frame while the title comes in
 * and the slide pins, then, as its words come in, a golden line sweeps across it from right to left and leaves the lens
 * of the swarm behind it, all well before the slide leaves. 0 is the whole city and 1 the whole lens.
 */
export const CURTAIN = [0.42, 0.85] as const;
export function curtainAt(p: number): number {
  return ease(CURTAIN[0], CURTAIN[1], p);
}
/** What the frame of the first slide shows: the live city, the sweep between the two, or the lens. */
export function curtainPhase(share: number): "city" | "wipe" | "lens" {
  return share <= 0.001 ? "city" : share >= 0.999 ? "lens" : "wipe";
}

/** Clicking an agent picks it out. Clicking it again, or picking nothing, lets it go. Another agent takes its place. */
export function toggleFocus(current: string | null, clicked: string | null): string | null {
  return clicked === null || clicked === current ? null : clicked;
}

/** Cubic ease in and out, for the frame as it opens over the last screen. */
export function cubic(t: number): number {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Exact critically damped response. A reversal sheds old momentum immediately. */
export function springTo(value: number, velocity: number, target: number, elapsed: number, lag: number) {
  const offset = value - target;
  const speed = offset * velocity > 0 ? 0 : velocity;
  const omega = 2 / lag;
  const decay = Math.exp(-omega * elapsed);
  const delta = (speed + omega * offset) * elapsed;
  const remaining = (offset + delta) * decay;
  if (remaining * offset <= 0 || Math.abs(remaining) < 0.05) return { value: target, velocity: 0 };
  return { value: target + remaining, velocity: (speed - omega * delta) * decay };
}
