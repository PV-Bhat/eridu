/**
 * OpenERiDU Sprint 3 — Zero-Text Policy Glyph Dictionary (`policy/policy-glyphs.ts`)
 *
 * ZERO-TEXT LAW:
 * Every glyph in this dictionary is composed strictly of authored geometric SVG
 * primitives (`path`, `circle`, `rect`, `line`, `polyline`, `polygon`) on a
 * canonical `0 0 32 32` grid with `2px` strokes, round caps/joins, and crisp
 * monochrome silhouettes legible down to `24px`.
 *
 * - ZERO `<text>`, `<tspan>`, `<textPath>` elements
 * - ZERO rendered digits, letters, operators, or emoji
 * - Screen-reader `ariaLabel` metadata lives strictly in TypeScript objects,
 *   never inside the SVG sprite sheet or default visual surfaces.
 */

export const GLYPH_VIEWBOX = "0 0 32 32" as const;
export const GLYPH_GRID = 32 as const;

export interface GlyphPrimitivePath {
  readonly kind: "path";
  readonly d: string;
  readonly fill?: "none" | "currentColor" | "accent" | "surface" | "danger" | "muted";
  readonly stroke?: "none" | "currentColor" | "accent" | "danger" | "muted" | "surface";
  readonly strokeWidth?: number;
  readonly dash?: string;
}

export interface GlyphPrimitiveCircle {
  readonly kind: "circle";
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly fill?: "none" | "currentColor" | "accent" | "surface" | "danger" | "muted";
  readonly stroke?: "none" | "currentColor" | "accent" | "danger" | "muted" | "surface";
  readonly strokeWidth?: number;
  readonly dash?: string;
}

export interface GlyphPrimitiveRect {
  readonly kind: "rect";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rx?: number;
  readonly fill?: "none" | "currentColor" | "accent" | "surface" | "danger" | "muted";
  readonly stroke?: "none" | "currentColor" | "accent" | "danger" | "muted" | "surface";
  readonly strokeWidth?: number;
  readonly dash?: string;
}

export type GlyphPrimitive =
  | GlyphPrimitivePath
  | GlyphPrimitiveCircle
  | GlyphPrimitiveRect;

export type GlyphCategory =
  | "gate"
  | "commodity"
  | "vessel"
  | "verb"
  | "signal"
  | "location"
  | "metric"
  | "logic"
  | "badge"
  | "envelope"
  | "reason"
  | "state";

export interface GlyphDef {
  readonly id: PolicyGlyphId;
  readonly category: GlyphCategory;
  /** Strictly for `aria-label` accessibility attributes; never rendered visibly. */
  readonly ariaLabel: string;
  /** Optional accent color hex (e.g. matching `COMMODITY_HEX`). Never required for recognition. */
  readonly accentHex?: number;
  readonly primitives: readonly GlyphPrimitive[];
}

export const GATE_GLYPH_IDS = [
  "gate-applied",
  "gate-partial",
  "gate-refused",
  "gate-idle",
  "gate-paused",
  "gate-unknown",
  "gate-incomplete",
] as const;

export const COMMODITY_GLYPH_IDS = [
  "good-grain",
  "good-bread",
  "good-timber",
  "good-furniture",
  "good-clay",
  "good-bricks",
  "good-flax",
  "good-cloth",
  "good-wine",
  "good-coin",
] as const;

export const VESSEL_GLYPH_IDS = [
  "vessel-body",
  "vessel-stop-solid",
  "vessel-stop-hollow",
  "vessel-slot-equal",
  "vessel-twin-stops",
  "vessel-zone-hatch",
] as const;

/** Mirrors `REAL_ACTION_VERBS` in `run-adapter.ts` 1:1 (all 25 verbs). */
export const REAL_ACTION_VERB_NAMES = [
  "give",
  "take",
  "fill",
  "deliver",
  "sell",
  "build",
  "upgrade",
  "demolish",
  "list",
  "priority",
  "wake",
  "sleep",
  "compute",
  "post",
  "tell",
  "send",
  "broadcast",
  "group_message",
  "set_signal",
  "add_signal",
  "pulse",
  "clear_signal",
  "raise_flag",
  "clear_flag",
  "flag",
] as const;

export type RealActionVerb = (typeof REAL_ACTION_VERB_NAMES)[number];

export const VERB_GLYPH_IDS = [
  "verb-give",
  "verb-take",
  "verb-fill",
  "verb-deliver",
  "verb-sell",
  "verb-build",
  "verb-upgrade",
  "verb-demolish",
  "verb-list",
  "verb-priority",
  "verb-wake",
  "verb-sleep",
  "verb-compute",
  "verb-post",
  "verb-tell",
  "verb-send",
  "verb-broadcast",
  "verb-group_message",
  "verb-set_signal",
  "verb-add_signal",
  "verb-pulse",
  "verb-clear_signal",
  "verb-raise_flag",
  "verb-clear_flag",
  "verb-flag",
] as const;

export const SIGNAL_GLYPH_IDS = [
  "sig-on",
  "sig-prev",
  "sig-rose",
  "sig-exists",
  "sig-broken",
] as const;

export const LOCATION_GLYPH_IDS = [
  "loc-castle",
  "loc-harbor",
  "loc-market",
  "loc-clock",
] as const;

export const METRIC_GLYPH_IDS = [
  "metric-coin",
  "metric-debt",
  "metric-workers",
  "metric-free_workers",
  "metric-compute",
  "metric-castle",
  "metric-buildings",
] as const;

export const LOGIC_GLYPH_IDS = [
  "logic-and",
  "logic-or",
  "logic-not",
] as const;

export const BADGE_GLYPH_IDS = [
  "badge-imported",
  "badge-broken-link",
  "badge-loop",
  "badge-sealed",
] as const;

export const ENVELOPE_GLYPH_IDS = [
  "envelope-manual",
  "envelope-policy",
  "envelope-queued",
  "envelope-failed",
] as const;

export const REASON_GLYPH_IDS = [
  "reason-empty-tube",
  "reason-full-crate",
  "reason-empty-purse",
  "reason-empty-crown",
  "reason-cracked-chain",
  "reason-plain-block",
] as const;

export const STATE_GLYPH_IDS = [
  "state-awake",
  "state-sleeping",
  "state-sleeping-auto",
  "state-machine-era",
] as const;

export const ALL_POLICY_GLYPH_IDS = [
  ...GATE_GLYPH_IDS,
  ...COMMODITY_GLYPH_IDS,
  ...VESSEL_GLYPH_IDS,
  ...VERB_GLYPH_IDS,
  ...SIGNAL_GLYPH_IDS,
  ...LOCATION_GLYPH_IDS,
  ...METRIC_GLYPH_IDS,
  ...LOGIC_GLYPH_IDS,
  ...BADGE_GLYPH_IDS,
  ...ENVELOPE_GLYPH_IDS,
  ...REASON_GLYPH_IDS,
  ...STATE_GLYPH_IDS,
] as const;

export type PolicyGlyphId = (typeof ALL_POLICY_GLYPH_IDS)[number];

/** Canonical 10-commodity names (aligned with `COMMODITY_HEX` in `types.ts`). */
export const CANONICAL_COMMODITIES = [
  "grain",
  "bread",
  "timber",
  "furniture",
  "clay",
  "bricks",
  "flax",
  "cloth",
  "wine",
  "coin",
] as const;

export type CanonicalCommodity = (typeof CANONICAL_COMMODITIES)[number];

export const COMMODITY_GLYPH_MAP: Readonly<Record<string, PolicyGlyphId>> = {
  grain: "good-grain",
  bread: "good-bread",
  timber: "good-timber",
  wood: "good-timber",
  furniture: "good-furniture",
  clay: "good-clay",
  bricks: "good-bricks",
  brick: "good-bricks",
  flax: "good-flax",
  cloth: "good-cloth",
  wine: "good-wine",
  coin: "good-coin",
};

export const VERB_GLYPH_MAP: Readonly<Record<RealActionVerb, PolicyGlyphId>> = {
  give: "verb-give",
  take: "verb-take",
  fill: "verb-fill",
  deliver: "verb-deliver",
  sell: "verb-sell",
  build: "verb-build",
  upgrade: "verb-upgrade",
  demolish: "verb-demolish",
  list: "verb-list",
  priority: "verb-priority",
  wake: "verb-wake",
  sleep: "verb-sleep",
  compute: "verb-compute",
  post: "verb-post",
  tell: "verb-tell",
  send: "verb-send",
  broadcast: "verb-broadcast",
  group_message: "verb-group_message",
  set_signal: "verb-set_signal",
  add_signal: "verb-add_signal",
  pulse: "verb-pulse",
  clear_signal: "verb-clear_signal",
  raise_flag: "verb-raise_flag",
  clear_flag: "verb-clear_flag",
  flag: "verb-flag",
};

export type GateState =
  | "applied"
  | "partial"
  | "refused"
  | "idle"
  | "paused"
  | "unknown"
  | "incomplete";

export const GATE_GLYPH_MAP: Readonly<Record<GateState, PolicyGlyphId>> = {
  applied: "gate-applied",
  partial: "gate-partial",
  refused: "gate-refused",
  idle: "gate-idle",
  paused: "gate-paused",
  unknown: "gate-unknown",
  incomplete: "gate-incomplete",
};

export type RefusalReasonKind =
  | "shortage"
  | "capacity"
  | "insufficient_coin"
  | "no_order"
  | "broken_link"
  | "blocked";

export const REASON_GLYPH_MAP: Readonly<Record<RefusalReasonKind, PolicyGlyphId>> = {
  shortage: "reason-empty-tube",
  capacity: "reason-full-crate",
  insufficient_coin: "reason-empty-purse",
  no_order: "reason-empty-crown",
  broken_link: "reason-cracked-chain",
  blocked: "reason-plain-block",
};

/** Helper to avoid repeating boilerplate in primitive defs. */
const p = (
  d: string,
  fill: GlyphPrimitivePath["fill"] = "none",
  stroke: GlyphPrimitivePath["stroke"] = "currentColor",
  strokeWidth = 2,
  dash?: string,
): GlyphPrimitivePath => ({ kind: "path", d, fill, stroke, strokeWidth, ...(dash ? { dash } : {}) });

const c = (
  cx: number,
  cy: number,
  r: number,
  fill: GlyphPrimitiveCircle["fill"] = "none",
  stroke: GlyphPrimitiveCircle["stroke"] = "currentColor",
  strokeWidth = 2,
  dash?: string,
): GlyphPrimitiveCircle => ({ kind: "circle", cx, cy, r, fill, stroke, strokeWidth, ...(dash ? { dash } : {}) });

const r = (
  x: number,
  y: number,
  width: number,
  height: number,
  rx = 0,
  fill: GlyphPrimitiveRect["fill"] = "none",
  stroke: GlyphPrimitiveRect["stroke"] = "currentColor",
  strokeWidth = 2,
  dash?: string,
): GlyphPrimitiveRect => ({
  kind: "rect",
  x,
  y,
  width,
  height,
  ...(rx ? { rx } : {}),
  fill,
  stroke,
  strokeWidth,
  ...(dash ? { dash } : {}),
});

/** Complete Zero-Text Vector Dictionary indexed by `PolicyGlyphId`. */
export const POLICY_GLYPHS: Readonly<Record<PolicyGlyphId, GlyphDef>> = {
  // ── Mechanical Sunrise Gate v2 (aperture + disc + shutter blades, ZERO letterforms) ─
  "gate-applied": {
    id: "gate-applied",
    category: "gate",
    ariaLabel: "Gate applied",
    accentHex: 0xf2a679,
    primitives: [
      // Peach risen sunrise dome above the continuous horizon line
      c(16, 12.5, 6.2, "accent", "currentColor", 2.2),
      // Clean radial sun ticks (short, symmetrical crown)
      p("M16 2.5V4.2M7.2 6.2L8.6 7.6M24.8 6.2L23.4 7.6", "none", "currentColor", 2.2),
      // Retracted left & right mechanical shutter blades (solid tapered wedges)
      p("M2.5 14L8.5 19L2.5 24Z", "currentColor", "none"),
      p("M29.5 14L23.5 19L29.5 24Z", "currentColor", "none"),
      // Continuous lower horizon rail + open passing bead at center
      p("M2 25.5H30", "none", "currentColor", 2.8),
      c(16, 25.5, 4.0, "accent", "currentColor", 2.2),
    ],
  },
  "gate-partial": {
    id: "gate-partial",
    category: "gate",
    ariaLabel: "Gate partially applied",
    accentHex: 0xd97706,
    primitives: [
      // Half-risen sun dome behind the horizon bar
      p("M8.8 18A7.2 7.2 0 0 1 23.2 18Z", "accent", "currentColor", 2.2),
      // Asymmetric shutter blades (left open, right half-closed)
      p("M2.5 12L7.5 16.5L2.5 21Z", "currentColor", "none"),
      p("M29.5 11H21V21H29.5Z", "muted", "currentColor", 1.8),
      // Continuous horizon bar
      p("M2 18H30", "none", "currentColor", 2.6),
      // Interrupted inner track below (categorical partial, not 50%)
      p("M4 25.5H13.5", "none", "currentColor", 2.8),
      p("M17.5 25.5H21.5", "none", "currentColor", 2.4, "2 2.5"),
      p("M25 25.5H28.5", "none", "muted", 2.2),
    ],
  },
  "gate-refused": {
    id: "gate-refused",
    category: "gate",
    ariaLabel: "Gate refused",
    accentHex: 0xdc2626,
    primitives: [
      // Heavy rounded mechanical shutter frame (NO W-zigzag!)
      r(3, 5, 26, 22, 3, "none", "currentColor", 2.4),
      // 3 interlocking diagonal closed louver/shutter slats
      p("M4 11H28M4 16H28M4 21H28", "none", "danger", 2.6),
      // Twin solid diagonal latch wedges locking the shutter shut
      p("M7 6.5L13 25.5M19 6.5L25 25.5", "none", "danger", 2.4),
      // Solid center locking bar
      c(16, 16, 3.6, "danger", "currentColor", 2.2),
    ],
  },
  "gate-idle": {
    id: "gate-idle",
    category: "gate",
    ariaLabel: "Gate idle",
    primitives: [
      // Closed resting outline dome sitting below horizon
      p("M9 21A7 7 0 0 1 23 21", "none", "muted", 2.2),
      p("M3 21H29", "none", "muted", 2.4),
      // Faint retracted outer frame ticks
      p("M4 13L7 16L4 19M28 13L25 16L28 19", "none", "muted", 1.8),
    ],
  },
  "gate-paused": {
    id: "gate-paused",
    category: "gate",
    ariaLabel: "Gate paused",
    primitives: [
      // Clean rounded aperture frame with twin vertical lock bars
      r(3, 5, 26, 22, 3, "none", "muted", 2.0),
      r(9.5, 9, 4.8, 14, 1.4, "currentColor", "none"),
      r(17.7, 9, 4.8, 14, 1.4, "currentColor", "none"),
    ],
  },
  "gate-unknown": {
    id: "gate-unknown",
    category: "gate",
    ariaLabel: "Gate outcome unknown",
    primitives: [
      // Bold cut-corner sealed tile
      p("M8 4H28V24L22 28H4V8Z", "none", "currentColor", 2.4),
      // Incomplete track inside
      p("M8 18H15", "none", "currentColor", 2.4),
      p("M19 18H24.5", "none", "muted", 2.2, "2 2"),
      p("M11.5 11.5A4.5 4.5 0 0 1 20 11.5", "none", "muted", 2.2),
    ],
  },
  "gate-incomplete": {
    id: "gate-incomplete",
    category: "gate",
    ariaLabel: "Incomplete legacy structure",
    primitives: [
      // Bold cut-corner hatched incomplete tablet
      p("M9 3.5H28.5V23L23 28.5H3.5V9Z", "none", "currentColor", 2.4, "4 2.5"),
      // Bold diagonal hatch lines
      p("M5.5 16L16 5.5M9 24.5L24.5 9M17 26.5L26.5 17", "none", "muted", 2.0),
    ],
  },

  // ── 10 Commodities (matching COMMODITY_HEX) ──────────────────────────────
  "good-grain": {
    id: "good-grain",
    category: "commodity",
    ariaLabel: "Grain",
    accentHex: 0xfacc15,
    primitives: [
      // Center stalk
      p("M16 28V7", "none", "currentColor", 2),
      p("M16 7C13.5 5.5 13 3.5 14 2C16 2.5 16 4.5 16 7", "accent", "currentColor", 1.6),
      p("M16 12C12 11 11 8 11 6C14 6.5 16 9 16 12Z", "accent", "currentColor", 1.6),
      p("M16 12C20 11 21 8 21 6C18 6.5 16 9 16 12Z", "accent", "currentColor", 1.6),
      // Side stalks
      p("M9 27L7 12M23 27L25 12", "none", "currentColor", 1.8),
      p("M7 12C5 10.5 4.5 8 5.5 6.5M25 12C27 10.5 27.5 8 26.5 6.5", "none", "currentColor", 1.8),
      p("M11 28H21", "none", "currentColor", 1.8),
    ],
  },
  "good-bread": {
    id: "good-bread",
    category: "commodity",
    ariaLabel: "Bread",
    accentHex: 0xfb923c,
    primitives: [
      // Rounded scored loaf
      p("M4 22V18C4 11.5 9.4 8 16 8C22.6 8 28 11.5 28 18V22A2 2 0 0 1 26 24H6A2 2 0 0 1 4 22Z", "accent", "currentColor", 2),
      // Diagonal score slashes
      p("M10 11.5L13 17M15.5 10.5L18.5 16.5M21 12L23.5 17", "none", "currentColor", 1.8),
    ],
  },
  "good-timber": {
    id: "good-timber",
    category: "commodity",
    ariaLabel: "Timber",
    accentHex: 0x15803d,
    primitives: [
      // Stacked cut logs (2 bottom, 1 top)
      c(10, 21, 5, "accent", "currentColor", 2),
      c(22, 21, 5, "accent", "currentColor", 2),
      c(16, 12, 5, "accent", "currentColor", 2),
      // End-grain rings
      c(10, 21, 1.5, "currentColor", "none"),
      c(22, 21, 1.5, "currentColor", "none"),
      c(16, 12, 1.5, "currentColor", "none"),
    ],
  },
  "good-furniture": {
    id: "good-furniture",
    category: "commodity",
    ariaLabel: "Furniture",
    accentHex: 0x06b6d4,
    primitives: [
      // Side-profile chair
      p("M9 5V27", "none", "currentColor", 2.2),
      p("M9 17H23V27", "none", "currentColor", 2.2),
      p("M9 14H22V17H9Z", "accent", "currentColor", 1.8),
      p("M9 8H12V14", "none", "currentColor", 1.8),
      p("M9 22H23", "none", "currentColor", 1.6),
    ],
  },
  "good-clay": {
    id: "good-clay",
    category: "commodity",
    ariaLabel: "Clay",
    accentHex: 0xf472b6,
    primitives: [
      // Rounded unbaked clay pot / vessel lump
      p("M11 7H21L20 11C23.5 12.5 25.5 16 25.5 19.5C25.5 24 21.5 27 16 27C10.5 27 6.5 24 6.5 19.5C6.5 16 8.5 12.5 12 11Z", "accent", "currentColor", 2),
      p("M10 18.5C13 20.5 19 20.5 22 18.5", "none", "currentColor", 1.6),
    ],
  },
  "good-bricks": {
    id: "good-bricks",
    category: "commodity",
    ariaLabel: "Bricks",
    accentHex: 0xb91c1c,
    primitives: [
      // Staggered masonry courses
      r(4, 7, 11, 7, 0.8, "accent", "currentColor", 1.8),
      r(17, 7, 11, 7, 0.8, "accent", "currentColor", 1.8),
      r(4, 16, 7, 7, 0.8, "accent", "currentColor", 1.8),
      r(13, 16, 15, 7, 0.8, "accent", "currentColor", 1.8),
      p("M4 26H28", "none", "currentColor", 1.8),
    ],
  },
  "good-flax": {
    id: "good-flax",
    category: "commodity",
    ariaLabel: "Flax",
    accentHex: 0xa3e635,
    primitives: [
      // Slender branching flax stem with seed pods
      p("M16 28V10M16 20L9 13M16 18L23 11M16 24L11 20M16 23L21 19", "none", "currentColor", 2),
      c(16, 7, 2.8, "accent", "currentColor", 1.8),
      c(8, 11.5, 2.4, "accent", "currentColor", 1.8),
      c(24, 9.5, 2.4, "accent", "currentColor", 1.8),
    ],
  },
  "good-cloth": {
    id: "good-cloth",
    category: "commodity",
    ariaLabel: "Cloth",
    accentHex: 0x1e3a8a,
    primitives: [
      // Rolled bolt of fabric with trailing drape
      r(7, 7, 18, 12, 5, "accent", "currentColor", 2),
      c(11.5, 13, 3.2, "surface", "currentColor", 1.8),
      p("M21 19V25C21 26.5 19.5 27.5 18 27H11C9 27 7 25.5 7 23V16", "none", "currentColor", 2),
      p("M11 23H17", "none", "currentColor", 1.6),
    ],
  },
  "good-wine": {
    id: "good-wine",
    category: "commodity",
    ariaLabel: "Wine",
    accentHex: 0xc026d3,
    primitives: [
      // Two-handled amphora
      p("M12 4H20L19 8L22 12C23.5 14.5 23.5 19 21 23L18.5 28H13.5L11 23C8.5 19 8.5 14.5 10 12L13 8Z", "accent", "currentColor", 2),
      // Left and right handles
      p("M12.5 9H8.5C6.5 9 6 11 6.5 13C7 15 8.5 16 10 16", "none", "currentColor", 1.8),
      p("M19.5 9H23.5C25.5 9 26 11 25.5 13C25 15 23.5 16 22 16", "none", "currentColor", 1.8),
    ],
  },
  "good-coin": {
    id: "good-coin",
    category: "commodity",
    ariaLabel: "Coin",
    accentHex: 0x986c16,
    primitives: [
      // Stacked embossed discs
      p("M6 21C6 23.8 10.5 26 16 26C21.5 26 26 23.8 26 21V17C26 19.8 21.5 22 16 22C10.5 22 6 19.8 6 17Z", "accent", "currentColor", 2),
      p("M6 17V13C6 15.8 10.5 18 16 18C21.5 18 26 15.8 26 13V17", "accent", "currentColor", 2),
      p("M16 7C21.5 7 26 9.2 26 12C26 14.8 21.5 17 16 17C10.5 17 6 14.8 6 12C6 9.2 10.5 7 16 7Z", "accent", "currentColor", 2),
    ],
  },

  // ── Threshold Vessel Instrument Primitives (NO operator symbols!) ────────
  "vessel-body": {
    id: "vessel-body",
    category: "vessel",
    ariaLabel: "Threshold vessel gauge",
    primitives: [
      r(10, 2.5, 12, 26.5, 4.5, "none", "currentColor", 2.4),
      p("M7 29.5H25", "none", "currentColor", 2.4),
    ],
  },
  "vessel-stop-solid": {
    id: "vessel-stop-solid",
    category: "vessel",
    ariaLabel: "Inclusive threshold stop",
    primitives: [
      r(10, 2.5, 12, 26.5, 4.5, "none", "muted", 2.0),
      p("M4 16H28", "none", "currentColor", 3.2),
      c(16, 16, 4.0, "currentColor", "surface", 1.0),
    ],
  },
  "vessel-stop-hollow": {
    id: "vessel-stop-hollow",
    category: "vessel",
    ariaLabel: "Strict threshold stop",
    primitives: [
      r(10, 2.5, 12, 26.5, 4.5, "none", "muted", 2.0),
      p("M4 16H11.5M20.5 16H28", "none", "currentColor", 2.8),
      c(16, 16, 4.2, "surface", "currentColor", 2.8),
    ],
  },
  "vessel-slot-equal": {
    id: "vessel-slot-equal",
    category: "vessel",
    ariaLabel: "Exact slot threshold",
    primitives: [
      r(10, 2.5, 12, 26.5, 4.5, "none", "muted", 2.0),
      p("M5 12.5H27M5 19.5H27", "none", "currentColor", 2.8),
      r(10, 14, 12, 4, 0, "accent", "none"),
    ],
  },
  "vessel-twin-stops": {
    id: "vessel-twin-stops",
    category: "vessel",
    ariaLabel: "Range between two stops",
    primitives: [
      r(10, 2.5, 12, 26.5, 4.5, "none", "muted", 2.0),
      p("M4.5 9.5H27.5M4.5 22.5H27.5", "none", "currentColor", 2.8),
      p("M11 14L18.5 9.5M11 19.5L21 13.5M13.5 22.5L21 18", "none", "accent", 2.2),
    ],
  },
  "vessel-zone-hatch": {
    id: "vessel-zone-hatch",
    category: "vessel",
    ariaLabel: "Accepted threshold region",
    primitives: [
      r(10, 2.5, 12, 26.5, 4.5, "none", "currentColor", 2.2),
      p("M10.5 10L18 3M10.5 15.5L21.5 6.5M13 18.5L21.5 11.5M18 18.5L21.5 15.5", "none", "accent", 2.2),
      p("M4.5 18.5H27.5", "none", "currentColor", 2.8),
    ],
  },

  // ── All 25 REAL_ACTION_VERBS ─────────────────────────────────────────────
  "verb-give": {
    id: "verb-give",
    category: "verb",
    ariaLabel: "Give",
    primitives: [
      // Wrist cuff
      r(2, 16.5, 4.5, 8.5, 1.2, "currentColor", "none"),
      // Rounded open giving palm + thumb + extended fingers
      p(
        "M6.5 18C9 15.5 11.5 14 14.5 14C16.2 14 17 15.5 15.5 16.5L12.5 18H21.5C23 18 23.5 20.2 21.8 20.8H19.5C20.5 21.4 20 23.2 18.2 23.4H16.2L14 24.5C11.5 25.5 8.5 25 6.5 24Z",
        "surface",
        "currentColor",
        2.1,
      ),
      // Outward transfer arrow above palm
      p("M11 8.5H27M23 5L27 8.5L23 12", "none", "currentColor", 2.4),
    ],
  },
  "verb-take": {
    id: "verb-take",
    category: "verb",
    ariaLabel: "Take",
    primitives: [
      // Inward hook pulling left
      p("M29 19H16C14 19 13 21 14 23C15 25 18 25 19.5 23.5", "none", "currentColor", 2),
      // Inward arrow
      p("M25 9H6M10 5L6 9L10 13", "none", "currentColor", 2),
    ],
  },
  "verb-fill": {
    id: "verb-fill",
    category: "verb",
    ariaLabel: "Fill peer request",
    primitives: [
      // Open request tray at bottom (NEVER Castle!)
      p("M4 19V25A2 2 0 0 0 6 27H26A2 2 0 0 0 28 25V19", "none", "currentColor", 2.2),
      // Peer folded envelope entering from left-top
      r(8, 5, 16, 11, 1.5, "surface", "currentColor", 2),
      p("M8 6.5L16 12L24 6.5", "none", "currentColor", 1.8),
      // Downward tuck arrow into tray
      p("M16 16V22M12.5 19L16 22.5L19.5 19", "none", "currentColor", 1.8),
    ],
  },
  "verb-deliver": {
    id: "verb-deliver",
    category: "verb",
    ariaLabel: "Deliver to castle",
    primitives: [
      // Cart moving right
      p("M3 16H14V22H3Z", "none", "currentColor", 2),
      c(6.5, 25, 2.3, "none", "currentColor", 1.8),
      c(11.5, 25, 2.3, "none", "currentColor", 1.8),
      // Short transfer arrow to crown
      p("M16 19H19", "none", "currentColor", 2),
      // Castle crown target
      p("M20 24L21 12L23.5 16L25.5 10L27.5 16L30 12L30 24Z", "accent", "currentColor", 1.6),
    ],
  },
  "verb-sell": {
    id: "verb-sell",
    category: "verb",
    ariaLabel: "Sell at harbor",
    primitives: [
      // Harbor ship hull + sail
      p("M3 20H21L18.5 26H5.5Z", "none", "currentColor", 2),
      p("M12 7V20M12 8L19 17H12", "none", "currentColor", 2),
      // Coin disc received
      c(24.5, 11, 4.5, "accent", "currentColor", 2),
    ],
  },
  "verb-list": {
    id: "verb-list",
    category: "verb",
    ariaLabel: "List on market",
    primitives: [
      // Market square frame
      r(13, 6, 15, 20, 2, "none", "currentColor", 2),
      p("M13 12H28", "none", "currentColor", 1.8),
      // Price tag feeding into market
      p("M4 11H9L12 15.5L9 20H4Z", "accent", "currentColor", 1.8),
      c(6.8, 15.5, 1.2, "currentColor", "none"),
    ],
  },
  "verb-build": {
    id: "verb-build",
    category: "verb",
    ariaLabel: "Build",
    primitives: [
      // Masonry block below
      r(5, 18, 22, 9, 1.5, "none", "currentColor", 2),
      p("M16 18V27", "none", "currentColor", 1.8),
      // Angled trowel blade + handle above
      p("M9 12L17 5L22 10L14 17Z", "accent", "currentColor", 2),
      p("M19.5 7.5L24.5 3.5", "none", "currentColor", 2.2),
    ],
  },
  "verb-upgrade": {
    id: "verb-upgrade",
    category: "verb",
    ariaLabel: "Upgrade",
    primitives: [
      // Stacked upward chevrons
      p("M7 15L16 6L25 15", "none", "currentColor", 2.4),
      p("M7 22L16 13L25 22", "none", "currentColor", 2.4),
      p("M9 27H23", "none", "currentColor", 2),
    ],
  },
  "verb-demolish": {
    id: "verb-demolish",
    category: "verb",
    ariaLabel: "Demolish",
    primitives: [
      // Split cracking masonry block
      p("M4 10H14L11.5 16L14.5 24H4Z", "none", "currentColor", 2),
      p("M18 10H28V24H18.5L15.5 16Z", "none", "currentColor", 2),
      p("M16 5L14 10M20 6L19 9M12 6L13 9", "none", "danger", 2),
    ],
  },
  "verb-priority": {
    id: "verb-priority",
    category: "verb",
    ariaLabel: "Reorder priority",
    primitives: [
      // Reorder horizontal bars
      p("M4 9H19M4 16H19M4 23H19", "none", "currentColor", 2.2),
      // Vertical swap arrow
      p("M25 6V26M22 9L25 6L28 9M22 23L25 26L28 23", "none", "currentColor", 1.8),
    ],
  },
  "verb-wake": {
    id: "verb-wake",
    category: "verb",
    ariaLabel: "Wake",
    primitives: [
      // Rising sun above horizon with 5 rays
      p("M4 23H28", "none", "currentColor", 2),
      p("M9 23A7 7 0 0 1 23 23", "accent", "currentColor", 2),
      p("M16 5V10M7.5 9L10.5 12M24.5 9L21.5 12M3.5 17H7M25 17H28.5", "none", "currentColor", 2),
    ],
  },
  "verb-sleep": {
    id: "verb-sleep",
    category: "verb",
    ariaLabel: "Sleep",
    primitives: [
      // Crescent moon cradle
      p("M21 6.5A10.5 10.5 0 1 0 25.5 21.5A8.2 8.2 0 1 1 21 6.5Z", "none", "currentColor", 2),
    ],
  },
  "verb-compute": {
    id: "verb-compute",
    category: "verb",
    ariaLabel: "Compute",
    primitives: [
      // 4-point lantern diamond spark
      p("M16 3L19.5 12.5L29 16L19.5 19.5L16 29L12.5 19.5L3 16L12.5 12.5Z", "accent", "currentColor", 2),
    ],
  },
  "verb-post": {
    id: "verb-post",
    category: "verb",
    ariaLabel: "Post to board",
    primitives: [
      // Upright engraved stele
      p("M8 28V9A8 8 0 0 1 24 9V28Z", "none", "currentColor", 2),
      p("M5 28H27", "none", "currentColor", 2.2),
      p("M12 13H20M12 18H20M12 23H17", "none", "currentColor", 1.8),
    ],
  },
  "verb-tell": {
    id: "verb-tell",
    category: "verb",
    ariaLabel: "Tell peer",
    primitives: [
      // Folded sealed envelope
      r(4, 8, 24, 16, 2, "none", "currentColor", 2),
      p("M4.5 9.5L16 17.5L27.5 9.5", "none", "currentColor", 2),
      c(16, 17.5, 2.2, "currentColor", "none"),
    ],
  },
  "verb-send": {
    id: "verb-send",
    category: "verb",
    ariaLabel: "Send message",
    primitives: [
      // Envelope with outgoing right arrow
      r(3, 9, 19, 14, 2, "none", "currentColor", 2),
      p("M3.5 10.5L12.5 16.5L21.5 10.5", "none", "currentColor", 1.8),
      p("M21 16H29M26 12.5L29.5 16L26 19.5", "none", "currentColor", 2),
    ],
  },
  "verb-broadcast": {
    id: "verb-broadcast",
    category: "verb",
    ariaLabel: "Broadcast message",
    primitives: [
      // Origin dot + concentric voice rays
      c(7, 16, 3, "currentColor", "none"),
      p("M13 10.5A8 8 0 0 1 13 21.5", "none", "currentColor", 2.2),
      p("M18 7A13 13 0 0 1 18 25", "none", "currentColor", 2.2),
      p("M23 3.5A18 18 0 0 1 23 28.5", "none", "currentColor", 2),
    ],
  },
  "verb-group_message": {
    id: "verb-group_message",
    category: "verb",
    ariaLabel: "Group message",
    primitives: [
      // Back envelope
      p("M9 6H27V18", "none", "muted", 1.8),
      p("M27 6L18 12.5", "none", "muted", 1.6),
      // Front envelope
      r(4, 11, 20, 14, 2, "surface", "currentColor", 2),
      p("M4.5 12.5L14 19L23.5 12.5", "none", "currentColor", 1.8),
    ],
  },
  "verb-set_signal": {
    id: "verb-set_signal",
    category: "verb",
    ariaLabel: "Set signal",
    accentHex: 0x0ea5e9,
    primitives: [
      // Emitter dot + solid high wave crest
      c(7, 16, 2.8, "accent", "currentColor", 1.8),
      p("M12 16H15V9H22V16H29", "none", "currentColor", 2.2),
    ],
  },
  "verb-add_signal": {
    id: "verb-add_signal",
    category: "verb",
    ariaLabel: "Add signal",
    accentHex: 0x0ea5e9,
    primitives: [
      // Base signal wave + concentric additive ring
      c(9, 16, 3, "accent", "currentColor", 1.8),
      p("M15 9.5A9 9 0 0 1 15 22.5", "none", "currentColor", 2),
      p("M23 11V21M18 16H28", "none", "currentColor", 2.2),
    ],
  },
  "verb-pulse": {
    id: "verb-pulse",
    category: "verb",
    ariaLabel: "Pulse signal",
    accentHex: 0x0ea5e9,
    primitives: [
      // Single sharp vertical spike on flat baseline
      p("M3 22H11L14.5 6L18 25L21 22H29", "none", "currentColor", 2.2),
    ],
  },
  "verb-clear_signal": {
    id: "verb-clear_signal",
    category: "verb",
    ariaLabel: "Clear signal",
    primitives: [
      // Wave emitter with diagonal slash
      c(8, 16, 2.6, "muted", "muted", 1.6),
      p("M14 10A8 8 0 0 1 14 22M19.5 6.5A13 13 0 0 1 19.5 25.5", "none", "muted", 1.8),
      p("M5 27L27 5", "none", "danger", 2.4),
    ],
  },
  "verb-raise_flag": {
    id: "verb-raise_flag",
    category: "verb",
    ariaLabel: "Raise flag",
    primitives: [
      // Mast + hoisted pennant + upward lift arrow
      p("M8 28V5", "none", "currentColor", 2.2),
      p("M8 6L23 11L8 16Z", "accent", "currentColor", 2),
      p("M26 26V15M22.5 18.5L26 15L29.5 18.5", "none", "currentColor", 1.8),
    ],
  },
  "verb-clear_flag": {
    id: "verb-clear_flag",
    category: "verb",
    ariaLabel: "Clear flag",
    primitives: [
      // Slashed pennant on mast
      p("M9 28V6", "none", "muted", 2),
      p("M9 7L24 12L9 17Z", "none", "muted", 1.8),
      p("M5 27L27 5", "none", "danger", 2.4),
    ],
  },
  "verb-flag": {
    id: "verb-flag",
    category: "verb",
    ariaLabel: "Flag",
    primitives: [
      // Crisp triangular pennant on mast
      p("M9 28V5", "none", "currentColor", 2.2),
      p("M9 6L25 12L9 18Z", "accent", "currentColor", 2),
      p("M5 28H14", "none", "currentColor", 2),
    ],
  },

  // ── Signal Modes (5) ─────────────────────────────────────────────────────
  "sig-on": {
    id: "sig-on",
    category: "signal",
    ariaLabel: "Signal active",
    accentHex: 0x0ea5e9,
    primitives: [
      p("M3 16C7 8 11 8 16 16C21 24 25 24 29 16", "none", "currentColor", 2.4),
      c(16, 16, 2.5, "accent", "currentColor", 1.6),
    ],
  },
  "sig-prev": {
    id: "sig-prev",
    category: "signal",
    ariaLabel: "Previous signal state",
    primitives: [
      p("M19 6V26", "none", "currentColor", 2),
      p("M4 16H19", "none", "muted", 2, "3 3"),
      c(11, 16, 3.5, "none", "currentColor", 2),
      p("M23 16H28", "none", "currentColor", 2),
    ],
  },
  "sig-rose": {
    id: "sig-rose",
    category: "signal",
    ariaLabel: "Signal rising edge",
    accentHex: 0x0ea5e9,
    primitives: [
      p("M4 23H14V9H26", "none", "currentColor", 2.2),
      p("M11 13.5L14 9L17 13.5", "none", "currentColor", 2),
    ],
  },
  "sig-exists": {
    id: "sig-exists",
    category: "signal",
    ariaLabel: "Signal exists",
    primitives: [
      p("M4 23H28", "none", "currentColor", 2),
      c(16, 13, 6, "none", "currentColor", 2),
      c(16, 13, 2, "currentColor", "none"),
    ],
  },
  "sig-broken": {
    id: "sig-broken",
    category: "signal",
    ariaLabel: "Broken signal link",
    accentHex: 0xdc2626,
    primitives: [
      p("M3 16H11L13 11", "none", "currentColor", 2.2),
      p("M19 21L21 16H29", "none", "currentColor", 2.2),
      p("M14 23L18 9", "none", "danger", 2.2),
    ],
  },

  // ── Locations & Entities ─────────────────────────────────────────────────
  "loc-castle": {
    id: "loc-castle",
    category: "location",
    ariaLabel: "Castle",
    accentHex: 0xd97706,
    primitives: [
      p("M4 26L6 10L11 15L16 6L21 15L26 10L28 26Z", "accent", "currentColor", 2),
      p("M4 22H28", "none", "currentColor", 1.8),
    ],
  },
  "loc-harbor": {
    id: "loc-harbor",
    category: "location",
    ariaLabel: "Harbor",
    accentHex: 0x0f766e,
    primitives: [
      p("M3 20H29L25 26H7Z", "accent", "currentColor", 2),
      p("M15 4V20M15 5L25 17H15", "none", "currentColor", 2),
      p("M6 17L15 8", "none", "currentColor", 1.8),
    ],
  },
  "loc-market": {
    id: "loc-market",
    category: "location",
    ariaLabel: "Market",
    primitives: [
      p("M4 12L7 6H25L28 12Z", "accent", "currentColor", 2),
      p("M6 12V26H26V12", "none", "currentColor", 2),
      p("M12 18H20V26H12Z", "none", "currentColor", 1.8),
    ],
  },
  "loc-clock": {
    id: "loc-clock",
    category: "location",
    ariaLabel: "Clock",
    primitives: [
      c(16, 16, 11.5, "none", "currentColor", 2),
      p("M16 16V8.5M16 16L21.5 19.5", "none", "currentColor", 2.2),
      c(16, 16, 1.8, "currentColor", "none"),
    ],
  },

  // ── Metrics (7) ──────────────────────────────────────────────────────────
  "metric-coin": {
    id: "metric-coin",
    category: "metric",
    ariaLabel: "Coin balance",
    accentHex: 0x986c16,
    primitives: [
      c(16, 16, 11, "accent", "currentColor", 2),
      c(16, 16, 6.5, "none", "currentColor", 1.6),
    ],
  },
  "metric-debt": {
    id: "metric-debt",
    category: "metric",
    ariaLabel: "Debt anchor",
    primitives: [
      c(16, 7.5, 3, "none", "currentColor", 2),
      p("M16 10.5V26M11 14H21", "none", "currentColor", 2.2),
      p("M7 20C7 24.5 11 27 16 27C21 27 25 24.5 25 20", "none", "currentColor", 2.2),
      p("M5 20H9M23 20H27", "none", "currentColor", 2),
    ],
  },
  "metric-workers": {
    id: "metric-workers",
    category: "metric",
    ariaLabel: "Total workers",
    primitives: [
      c(11, 9.5, 3.5, "none", "currentColor", 2),
      p("M5 26V21A6 6 0 0 1 17 21V26Z", "none", "currentColor", 2),
      c(22, 11, 3, "none", "currentColor", 1.8),
      p("M19 16.5A5 5 0 0 1 27 21V26H20", "none", "currentColor", 1.8),
    ],
  },
  "metric-free_workers": {
    id: "metric-free_workers",
    category: "metric",
    ariaLabel: "Free workers",
    primitives: [
      c(16, 10, 3.8, "none", "currentColor", 2),
      p("M9 26V21A7 7 0 0 1 23 21V26", "none", "currentColor", 2),
      c(16, 16, 13, "none", "muted", 1.6, "3 3"),
    ],
  },
  "metric-compute": {
    id: "metric-compute",
    category: "metric",
    ariaLabel: "Compute budget",
    primitives: [
      p("M16 4L19 13L28 16L19 19L16 28L13 19L4 16L13 13Z", "accent", "currentColor", 2),
    ],
  },
  "metric-castle": {
    id: "metric-castle",
    category: "metric",
    ariaLabel: "Castle level",
    primitives: [
      p("M6 27V16H11V11H16V5H21V11H26V27Z", "none", "currentColor", 2),
      p("M6 21H26", "none", "currentColor", 1.6),
    ],
  },
  "metric-buildings": {
    id: "metric-buildings",
    category: "metric",
    ariaLabel: "Building count",
    primitives: [
      r(5, 5, 9, 9, 1.5, "none", "currentColor", 2),
      r(18, 5, 9, 9, 1.5, "none", "currentColor", 2),
      r(5, 18, 9, 9, 1.5, "none", "currentColor", 2),
      r(18, 18, 9, 9, 1.5, "accent", "currentColor", 2),
    ],
  },

  // ── Logic Combinators (3) ────────────────────────────────────────────────
  "logic-and": {
    id: "logic-and",
    category: "logic",
    ariaLabel: "All conditions required",
    primitives: [
      // Two parallel inputs meeting a single vertical bus bar
      p("M3 10H15M3 22H15", "none", "currentColor", 2.2),
      p("M15 6V26", "none", "currentColor", 3.2),
      p("M15 16H29", "none", "currentColor", 2.4),
    ],
  },
  "logic-or": {
    id: "logic-or",
    category: "logic",
    ariaLabel: "Any condition suffices",
    primitives: [
      // Parallel curved branches merging into one output
      p("M3 9C11 9 12 16 19 16", "none", "currentColor", 2.2),
      p("M3 23C11 23 12 16 19 16", "none", "currentColor", 2.2),
      c(19, 16, 2.5, "currentColor", "none"),
      p("M21 16H29", "none", "currentColor", 2.4),
    ],
  },
  "logic-not": {
    id: "logic-not",
    category: "logic",
    ariaLabel: "Condition negated",
    primitives: [
      p("M3 16H29", "none", "currentColor", 2.2),
      p("M11 26L21 6", "none", "danger", 2.6),
    ],
  },

  // ── Structural Badges (4) ────────────────────────────────────────────────
  "badge-imported": {
    id: "badge-imported",
    category: "badge",
    ariaLabel: "Imported policy",
    primitives: [
      r(3, 10, 15, 12, 6, "none", "currentColor", 2.2),
      r(14, 10, 15, 12, 6, "none", "currentColor", 2.2),
    ],
  },
  "badge-broken-link": {
    id: "badge-broken-link",
    category: "badge",
    ariaLabel: "Broken import link",
    accentHex: 0xdc2626,
    primitives: [
      p("M13 10H9A6 6 0 0 0 9 22H12", "none", "currentColor", 2.2),
      p("M19 10H23A6 6 0 0 1 23 22H20", "none", "currentColor", 2.2),
      p("M13.5 25L18.5 7", "none", "danger", 2.2),
    ],
  },
  "badge-loop": {
    id: "badge-loop",
    category: "badge",
    ariaLabel: "Loop repetition",
    primitives: [
      p("M23 11A9 9 0 1 0 25 18", "none", "currentColor", 2.2),
      p("M19 6L24 11.5L18 14", "none", "currentColor", 2.2),
    ],
  },
  "badge-sealed": {
    id: "badge-sealed",
    category: "badge",
    ariaLabel: "Sealed tablet",
    primitives: [
      p("M9 5H27V23L22 27H5V9Z", "none", "currentColor", 2),
      p("M7 15L15 7M8 23L23 8M15 25L25 15", "none", "muted", 1.7),
    ],
  },

  // ── Message Envelope Seals (4) ───────────────────────────────────────────
  "envelope-manual": {
    id: "envelope-manual",
    category: "envelope",
    ariaLabel: "Hand-written message",
    primitives: [
      r(3, 8, 26, 16, 2, "none", "currentColor", 2),
      p("M4 9.5L16 17.5L28 9.5", "none", "currentColor", 1.8),
      c(16, 18.5, 3.8, "accent", "currentColor", 1.8),
    ],
  },
  "envelope-policy": {
    id: "envelope-policy",
    category: "envelope",
    ariaLabel: "Policy-sent message",
    primitives: [
      r(3, 8, 26, 16, 2, "none", "currentColor", 2),
      p("M4 9.5L16 17.5L28 9.5", "none", "currentColor", 1.8),
      // Gear seal
      c(16, 18.5, 3.2, "surface", "currentColor", 1.8),
      p("M16 13.8V15M16 22V23.2M11.3 18.5H12.5M19.5 18.5H20.7M12.7 15.2L13.6 16.1M18.4 20.9L19.3 21.8M19.3 15.2L18.4 16.1M13.6 20.9L12.7 21.8", "none", "currentColor", 1.6),
    ],
  },
  "envelope-queued": {
    id: "envelope-queued",
    category: "envelope",
    ariaLabel: "Queued message",
    primitives: [
      r(4, 8, 24, 16, 2, "none", "currentColor", 1.8, "3.5 2.5"),
      p("M5 9.5L16 17L27 9.5", "none", "muted", 1.6, "3 2"),
    ],
  },
  "envelope-failed": {
    id: "envelope-failed",
    category: "envelope",
    ariaLabel: "Failed message delivery",
    accentHex: 0xdc2626,
    primitives: [
      r(3, 9, 20, 14, 2, "none", "muted", 1.8),
      p("M4 10.5L13 16.5L22 10.5", "none", "muted", 1.6),
      // Broken terminal barrier
      p("M27 6V26", "none", "danger", 2.6),
      p("M23 12L27 16L23 20", "none", "danger", 2),
    ],
  },

  // ── 6 Refusal Reason Glyphs ──────────────────────────────────────────────
  "reason-empty-tube": {
    id: "reason-empty-tube",
    category: "reason",
    ariaLabel: "Insufficient stock",
    accentHex: 0xdc2626,
    primitives: [
      r(11, 4, 10, 24, 4, "none", "danger", 2),
      p("M8 28H24", "none", "danger", 2),
      p("M14 23H18", "none", "muted", 1.8),
    ],
  },
  "reason-full-crate": {
    id: "reason-full-crate",
    category: "reason",
    ariaLabel: "Storage capacity full",
    accentHex: 0xdc2626,
    primitives: [
      r(5, 8, 22, 18, 2, "none", "currentColor", 2),
      p("M5 12H27M5 17H27M5 22H27", "none", "currentColor", 1.8),
      p("M4 6H28", "none", "danger", 2.6),
    ],
  },
  "reason-empty-purse": {
    id: "reason-empty-purse",
    category: "reason",
    ariaLabel: "Insufficient coin",
    accentHex: 0xdc2626,
    primitives: [
      p("M11 7H21L23 12C25 14 25.5 18 24.5 22C23.5 25.5 20 27 16 27C12 27 8.5 25.5 7.5 22C6.5 18 7 14 9 12Z", "none", "currentColor", 2),
      p("M10 10H22", "none", "currentColor", 1.8),
      p("M7 26L25 8", "none", "danger", 2.2),
    ],
  },
  "reason-empty-crown": {
    id: "reason-empty-crown",
    category: "reason",
    ariaLabel: "No matching castle order",
    accentHex: 0xdc2626,
    primitives: [
      p("M5 24L7 10L12 15L16 7L20 15L25 10L27 24Z", "none", "muted", 2, "3.5 2.5"),
    ],
  },
  "reason-cracked-chain": {
    id: "reason-cracked-chain",
    category: "reason",
    ariaLabel: "Missing or broken dependency",
    accentHex: 0xdc2626,
    primitives: [
      p("M13 10H8A6 6 0 0 0 8 22H12", "none", "currentColor", 2.2),
      p("M19 10H24A6 6 0 0 1 24 22H20", "none", "currentColor", 2.2),
      p("M14 26L18 6", "none", "danger", 2.4),
    ],
  },
  "reason-plain-block": {
    id: "reason-plain-block",
    category: "reason",
    ariaLabel: "Action blocked",
    accentHex: 0xdc2626,
    primitives: [
      r(6, 6, 20, 20, 3, "none", "currentColor", 2.2),
      p("M6 26L26 6", "none", "danger", 2.4),
    ],
  },

  // ── 4 Agent State Glyphs (legend / primer / rail) ────────────────────────
  "state-awake": {
    id: "state-awake",
    category: "state",
    ariaLabel: "Agent awake",
    accentHex: 0xe59a54,
    primitives: [
      r(13.5, 16, 5, 12, 2, "currentColor", "none"),
      c(16, 10, 4.2, "accent", "currentColor", 2),
      p("M16 2V4M7.5 6L9.5 8M24.5 6L22.5 8M5.5 12H8M24 12H26.5", "none", "currentColor", 1.8),
    ],
  },
  "state-sleeping": {
    id: "state-sleeping",
    category: "state",
    ariaLabel: "Agent asleep",
    primitives: [
      r(13.5, 17, 5, 11, 2, "muted", "currentColor", 1.8),
      p("M19.5 5A7.5 7.5 0 1 0 23 15A5.8 5.8 0 1 1 19.5 5Z", "none", "currentColor", 2),
    ],
  },
  "state-sleeping-auto": {
    id: "state-sleeping-auto",
    category: "state",
    ariaLabel: "Agent asleep with active policy automation",
    accentHex: 0xb8742f,
    primitives: [
      // Crescent cradle (asleep)
      p("M18 4A6.5 6.5 0 1 0 21 12.5A5 5 0 1 1 18 4Z", "none", "currentColor", 1.8),
      // Gear ring (automation active)
      c(16, 22, 5.2, "surface", "currentColor", 2),
      c(16, 22, 2, "currentColor", "none"),
      p("M16 14.5V16.8M16 27.2V29.5M8.5 22H10.8M21.2 22H23.5M10.7 16.7L12.3 18.3M19.7 25.7L21.3 27.3M21.3 16.7L19.7 18.3M12.3 25.7L10.7 27.3", "none", "currentColor", 1.8),
    ],
  },
  "state-machine-era": {
    id: "state-machine-era",
    category: "state",
    ariaLabel: "Machine era automated house",
    primitives: [
      // Empty sculpted house marker
      p("M7 27V15L16 7L25 15V27Z", "none", "currentColor", 2),
      // Inner gear
      c(16, 20, 3.6, "none", "currentColor", 1.8),
      p("M16 14.8V16.4M16 23.6V25.2M10.8 20H12.4M19.6 20H21.2", "none", "currentColor", 1.8),
    ],
  },
};

function resolveColorToken(
  token: GlyphPrimitive["fill"] | GlyphPrimitive["stroke"],
  accentHex?: string,
  dangerHex = "#dc2626",
  mutedHex = "#6b7280",
  surfaceHex = "#ffffff",
): string | undefined {
  switch (token) {
    case "none":
      return "none";
    case "currentColor":
      return "currentColor";
    case "accent":
      return accentHex ?? "currentColor";
    case "danger":
      return dangerHex;
    case "muted":
      return mutedHex;
    case "surface":
      return surfaceHex;
    default:
      return undefined;
  }
}

export function hexNumToCss(hex?: number): string | undefined {
  if (hex === undefined) return undefined;
  return `#${hex.toString(16).padStart(6, "0")}`;
}

export interface RenderGlyphOptions {
  /** Use semantic accent color fills (true) or pure monochrome (false). Default: false. */
  accent?: boolean;
  dangerHex?: string;
  mutedHex?: string;
  surfaceHex?: string;
}

/** Serialize a single glyph primitive to pure SVG markup (zero text nodes). */
export function primitiveToSvgMarkup(
  prim: GlyphPrimitive,
  glyphAccentHex?: number,
  opts: RenderGlyphOptions = {},
): string {
  const accentCss = opts.accent ? hexNumToCss(glyphAccentHex) : "none";
  const fill = resolveColorToken(prim.fill ?? "none", accentCss, opts.dangerHex, opts.mutedHex, opts.surfaceHex);
  const stroke = resolveColorToken(prim.stroke ?? "none", opts.accent ? hexNumToCss(glyphAccentHex) : "currentColor", opts.dangerHex, opts.mutedHex, opts.surfaceHex);
  const sw = prim.strokeWidth ?? 2;
  const dashAttr = prim.dash ? ` stroke-dasharray="${prim.dash}"` : "";
  const strokeAttr = stroke && stroke !== "none" ? ` stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}` : ` stroke="none"`;
  const fillAttr = ` fill="${fill ?? "none"}"`;

  if (prim.kind === "path") {
    return `<path d="${prim.d}"${fillAttr}${strokeAttr}/>`;
  }
  if (prim.kind === "circle") {
    return `<circle cx="${prim.cx}" cy="${prim.cy}" r="${prim.r}"${fillAttr}${strokeAttr}/>`;
  }
  const rxAttr = prim.rx ? ` rx="${prim.rx}"` : "";
  return `<rect x="${prim.x}" y="${prim.y}" width="${prim.width}" height="${prim.height}"${rxAttr}${fillAttr}${strokeAttr}/>`;
}

/** Build inner `<symbol>` markup for one glyph ID (zero text content). */
export function glyphToSymbolMarkup(id: PolicyGlyphId, opts: RenderGlyphOptions = {}): string {
  const def = POLICY_GLYPHS[id];
  const body = def.primitives.map((prim) => primitiveToSvgMarkup(prim, def.accentHex, opts)).join("");
  return `<symbol id="${def.id}" viewBox="${GLYPH_VIEWBOX}">${body}</symbol>`;
}

/** Build the complete zero-text SVG sprite sheet matching `viewer/public/glyphs/me-glyphs.svg`. */
export function buildGlyphSpriteSvg(opts: RenderGlyphOptions = {}): string {
  const symbols = ALL_POLICY_GLYPH_IDS.map((id) => `  ${glyphToSymbolMarkup(id, opts)}`).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${GLYPH_VIEWBOX}">\n<defs>\n${symbols}\n</defs>\n</svg>\n`;
}

/** Look up a glyph definition safely. */
export function getPolicyGlyph(id: PolicyGlyphId): GlyphDef {
  return POLICY_GLYPHS[id];
}

/** Return the glyph ID for a commodity name (handles `wood`/`brick` aliases). */
export function commodityGlyphId(name: string): PolicyGlyphId | undefined {
  return COMMODITY_GLYPH_MAP[name.trim().toLowerCase()];
}

/** Return the glyph ID for one of the 25 real action verbs. */
export function verbGlyphId(verb: string): PolicyGlyphId | undefined {
  const key = verb.trim().toLowerCase() as RealActionVerb;
  return VERB_GLYPH_MAP[key];
}

/** Return the Mechanical Sunrise Gate glyph ID for a gate state. */
export function gateGlyphId(state: GateState): PolicyGlyphId {
  return GATE_GLYPH_MAP[state];
}
