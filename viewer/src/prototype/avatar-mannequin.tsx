/**
 * ERiDU MMO Civilization Viewer — 3D Humanoid Robot Mannequins, Digital Visor Faces & Headshots
 *
 * Every AI agent is represented as a sleek, seamless 3D-shaded humanoid robot mannequin (smooth
 * anodized-ceramic sculptural body with continuous shoulders, arms, torso, and legs — no segmented
 * wooden ball joints) standing on an illuminated chamfered Cyber-Sumer plinth. The chassis lacquer
 * finish IS the agent's color nickname (Cobalt, Sage, Amber, Vermilion, Plum...).
 *
 * Inside the smooth robot head sits a recessed curved smoked-obsidian glass visor displaying
 * crisp, luminous OLED digital expressions deterministic per seat. Draped over the 3D body are
 * volumetric 3D-shaded Cyber-Sumer × medieval guild garments (kaunakes wrap tunic, contoured aprons,
 * draped cloaks, belted tabards, stoles, sashes, sculpted boots/greaves, headgear, and craft props).
 *
 * `variant="card" | "banner"` → full-body 3D figure (viewBox 0 0 180 260).
 * `variant="avatar"`          → tight shoulders-up HEADSHOT of the exact same robot character inside
 *                                a dark obsidian-glass medallion with burnished-gold & color rings.
 *
 * Performance: zero SVG filter elements (no feGaussianBlur) — all 3D shading and OLED visor glow
 * use layered vector strokes and multi-stop gradients for instant 60fps rendering.
 */

import { useId } from "preact/hooks";
import type { AgentDistrictData } from "./types";

export interface AgentColorIdentity {
  nickname: string;
  baseHex: string;
  lightHex: string;
  darkHex: string;
  softBg: string;
  ringHex: string;
}

interface NamedColorSwatch {
  name: string;
  hex: string;
  light: string;
  dark: string;
  softBg: string;
}

const COLOR_SWATCHES: readonly NamedColorSwatch[] = [
  { name: "Cobalt",     hex: "#2563eb", light: "#60a5fa", dark: "#1d4ed8", softBg: "#eff6ff" },
  { name: "Vermilion",  hex: "#e11d48", light: "#fb7185", dark: "#9f1239", softBg: "#fff1f2" },
  { name: "Sage",       hex: "#16a34a", light: "#4ade80", dark: "#166534", softBg: "#f0fdf4" },
  { name: "Amber",      hex: "#d97706", light: "#fbbf24", dark: "#92400e", softBg: "#fffbeb" },
  { name: "Plum",       hex: "#7c3aed", light: "#a78bfa", dark: "#5b21b6", softBg: "#f5f3ff" },
  { name: "Teal",       hex: "#0d9488", light: "#2dd4bf", dark: "#115e59", softBg: "#f0fdfa" },
  { name: "Coral",      hex: "#ea580c", light: "#fb923c", dark: "#9a3412", softBg: "#fff7ed" },
  { name: "Indigo",     hex: "#4f46e5", light: "#818cf8", dark: "#3730a3", softBg: "#eef2ff" },
  { name: "Ochre",      hex: "#ca8a04", light: "#facc15", dark: "#854d0e", softBg: "#fefce8" },
  { name: "Jade",       hex: "#059669", light: "#34d399", dark: "#065f46", softBg: "#ecfdf5" },
  { name: "Crimson",    hex: "#dc2626", light: "#f87171", dark: "#991b1b", softBg: "#fef2f2" },
  { name: "Cerulean",   hex: "#0284c7", light: "#38bdf8", dark: "#075985", softBg: "#f0f9ff" },
  { name: "Orchid",     hex: "#c026d3", light: "#e879f9", dark: "#86198f", softBg: "#fdf4ff" },
  { name: "Copper",     hex: "#b45309", light: "#f59e0b", dark: "#78350f", softBg: "#fffbeb" },
  { name: "Moss",       hex: "#65a30d", light: "#a3e635", dark: "#3f6212", softBg: "#f7fee7" },
  { name: "Slate",      hex: "#475569", light: "#94a3b8", dark: "#1e293b", softBg: "#f8fafc" },
  { name: "Ruby",       hex: "#be123c", light: "#f43f5e", dark: "#881337", softBg: "#fff1f2" },
  { name: "Azure",      hex: "#0369a1", light: "#0ea5e9", dark: "#0c4a6e", softBg: "#f0f9ff" },
  { name: "Berry",      hex: "#9333ea", light: "#c084fc", dark: "#6b21a8", softBg: "#faf5ff" },
  { name: "Pine",       hex: "#15803d", light: "#22c55e", dark: "#14532d", softBg: "#f0fdf4" },
  { name: "Terracotta", hex: "#c2410c", light: "#fb923c", dark: "#7c2d12", softBg: "#fff7ed" },
  { name: "Saffron",    hex: "#eab308", light: "#fde047", dark: "#a16207", softBg: "#fefce8" },
  { name: "Cyan",       hex: "#0891b2", light: "#22d3ee", dark: "#155e75", softBg: "#ecfeff" },
  { name: "Rose",       hex: "#db2777", light: "#f472b6", dark: "#9d174d", softBg: "#fdf2f8" },
];

export type HeadgearKind =
  | "hood"
  | "beret"
  | "mason_cap"
  | "scribe_cap"
  | "merchant_hat"
  | "kettle_helm"
  | "toque"
  | "circlet"
  | "olive_wreath";
export type AttireKind =
  | "apron"
  | "cloak"
  | "tabard"
  | "sash"
  | "stole"
  | "tunic"
  | "sovereign_mantle"
  | "brocade_coat"
  | "mason_harness"
  | "weaver_shawl";
export type PropKind =
  | "hammer"
  | "saw"
  | "scroll"
  | "satchel"
  | "sheaf"
  | "trowel"
  | "shuttle"
  | "goblet"
  | "astrolabe"
  | "scales"
  | "compass";
export type FaceExpression = "serene" | "focused" | "cheerful" | "clever" | "noble" | "mischievous";

export interface AgentOutfit {
  headgear: HeadgearKind;
  attire: AttireKind;
  prop: PropKind;
  craftLabel: string;
  trimHex: string;
  clothHex: string;
  capeHex: string;
  hasCape: boolean;
  hasPauldron: boolean;
}

function hashSeat(seat: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seat.length; i++) {
    h ^= seat.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Avalanche (murmur3 fmix32) of the seat hash with a per-trait salt so independent traits stay uncorrelated. */
function traitHash(h: number, salt: number): number {
  let x = (h ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/** Parse agent numeric index (1-based display number) from seat id or agent.index. */
export function agentSeatNumber(seat: string, fallbackIndex = 0): number {
  const m = seat.match(/(\d+)/);
  if (m) {
    const n = Number.parseInt(m[1]!, 10);
    if (Number.isFinite(n)) return n === 0 && /^S00$/i.test(seat) ? 1 : seat.startsWith("S0") || seat.startsWith("S") ? n + 1 : n;
  }
  return fallbackIndex + 1;
}

/**
 * Deterministic color nickname & mannequin palette.
 * Guarantees unique color names across up to 24 agents, and clean roman/numeric suffixes beyond 24.
 */
export function getAgentColorIdentity(
  seat: string,
  index = 0,
): AgentColorIdentity {
  const idx = Math.max(0, index);
  const swatch = COLOR_SWATCHES[idx % COLOR_SWATCHES.length]!;
  const tier = Math.floor(idx / COLOR_SWATCHES.length);
  const suffix = tier === 0 ? "" : ` ${tier + 1}`;
  void seat;
  return {
    nickname: `${swatch.name}${suffix}`,
    baseHex: swatch.hex,
    lightHex: swatch.light,
    darkHex: swatch.dark,
    softBg: swatch.softBg,
    ringHex: swatch.hex,
  };
}

/** Build fast lookup map of `seat -> AgentColorIdentity` for an entire city frame. */
export function buildAgentIdentityMap(agents: readonly AgentDistrictData[]): Map<string, AgentColorIdentity> {
  const map = new Map<string, AgentColorIdentity>();
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i]!;
    map.set(a.seat, getAgentColorIdentity(a.seat, a.index ?? i));
  }
  return map;
}

/**
 * Deterministic, coherent Mesopotamian-Mediterranean Guildmaster outfit per agent seat.
 * Cycles cleanly across 9 genuinely distinct silhouettes (Sovereign Mantle + Cape + Diadem,
 * Brocade Merchant Coat + Sash + Turban, Scholar's Lapis Stole + Scroll, Master Mason's Embossed
 * Bronze Pauldron + Stone-Tablet Harness, Vintner's Wine Tunic + Olive Wreath, Weaver's Patterned
 * Shawl + Cowl, Architect's Cloak + Brass Compass, Provisioner's Woven Guild Tunic, Artificer's
 * Bronze-Helm Tabard) so a 20-citizen parade NEVER collapses into identical brown-apron clones,
 * while staying 100% 1-to-1 matched between 3D plazas and Citizens Hub portraits.
 */
export function getAgentOutfit(seat: string, specialization?: string): AgentOutfit {
  const h = hashSeat(seat);
  const spec = (specialization ?? "").toLowerCase();
  const seatNum = agentSeatNumber(seat, h % 24);

  interface GuildArchetypeSpec {
    headgear: HeadgearKind;
    attire: AttireKind;
    prop: PropKind;
    craftLabel: string;
    clothHex: string;
    trimHex: string;
    capeHex: string;
    hasCape: boolean;
    hasPauldron: boolean;
  }

  const GUILD_ARCHETYPES: readonly GuildArchetypeSpec[] = [
    // 0: Fluted Sovereign Mantle + Flowing Cape + Sunburst Diadem + Brass Astrolabe
    {
      headgear: "circlet",
      attire: "sovereign_mantle",
      prop: "astrolabe",
      craftLabel: "Sovereign",
      clothHex: "#f4ede0",
      trimHex: "#c9922c",
      capeHex: "#1e3a6d",
      hasCape: true,
      hasPauldron: false,
    },
    // 1: Pleated Brocade Merchant Coat + Gold Sash + Silk Turban + Brass Scales
    {
      headgear: "merchant_hat",
      attire: "brocade_coat",
      prop: "scales",
      craftLabel: "Merchant",
      clothHex: "#eee3cf",
      trimHex: "#9e3b24",
      capeHex: "#7c2d12",
      hasCape: false,
      hasPauldron: false,
    },
    // 2: Scholar's Lapis-Trimmed Stole + Scribe Cap + Glowing Stylus & Clay Tablet
    {
      headgear: "scribe_cap",
      attire: "stole",
      prop: "scroll",
      craftLabel: "Scribe",
      clothHex: "#e8eef2",
      trimHex: "#1d4e89",
      capeHex: "#1b365d",
      hasCape: true,
      hasPauldron: false,
    },
    // 3: Master Mason's Embossed Bronze Pauldron + Stone-Tablet Harness + Fluted Cap + Square/Trowel
    {
      headgear: "mason_cap",
      attire: "mason_harness",
      prop: "trowel",
      craftLabel: "Mason",
      clothHex: "#e9dfd1",
      trimHex: "#a35b2a",
      capeHex: "#5b4432",
      hasCape: false,
      hasPauldron: true,
    },
    // 4: Vintner's Wine-Trimmed Tunic + Olive Wreath + Flowing Cloak + Gilded Chalice
    {
      headgear: "olive_wreath",
      attire: "cloak",
      prop: "goblet",
      craftLabel: "Vintner",
      clothHex: "#f2e9dc",
      trimHex: "#7f1d3a",
      capeHex: "#6e1d36",
      hasCape: true,
      hasPauldron: false,
    },
    // 5: Weaver's Patterned Terracotta-Lapis Shawl + Sculpted Cowl + Cedar Shuttle
    {
      headgear: "hood",
      attire: "weaver_shawl",
      prop: "shuttle",
      craftLabel: "Weaver",
      clothHex: "#f0e6d8",
      trimHex: "#0f6e6e",
      capeHex: "#16575c",
      hasCape: true,
      hasPauldron: false,
    },
    // 6: Grand Architect's Slate-Lapis Cloak + Beret & Quill + Brass Drafting Compass
    {
      headgear: "beret",
      attire: "cloak",
      prop: "compass",
      craftLabel: "Architect",
      clothHex: "#e6eaef",
      trimHex: "#334e68",
      capeHex: "#243b53",
      hasCape: true,
      hasPauldron: true,
    },
    // 7: Master Provisioner / Baker's Woven Guild Tunic + Pleated Guild Cap + Golden Sheaf
    {
      headgear: "toque",
      attire: "tunic",
      prop: "sheaf",
      craftLabel: "Provisioner",
      clothHex: "#f6f0e4",
      trimHex: "#b87a24",
      capeHex: "#4d6b3c",
      hasCape: false,
      hasPauldron: false,
    },
    // 8: Master Artificer / Builder's Heraldic Tabard + Fluted Bronze Helm + Bronze Hammer
    {
      headgear: "kettle_helm",
      attire: "tabard",
      prop: "hammer",
      craftLabel: "Artificer",
      clothHex: "#e6dfd5",
      trimHex: "#3f6212",
      capeHex: "#2f4f2f",
      hasCape: true,
      hasPauldron: true,
    },
  ];

  // Spread consecutive seats across all 9 distinct archetypes (guaranteed zero cloning in 20-agent parades!)
  const archetypeIdx = Math.abs(seatNum - 1) % GUILD_ARCHETYPES.length;
  const base = GUILD_ARCHETYPES[archetypeIdx]!;

  // Lightly flavor cloth/cape hue per seat using traitHash so repeat archetypes beyond seat 9 still look distinct
  const ALT_CLOTHS = [base.clothHex, "#f5efe4", "#e8dfd2", "#e4ebf0", "#efe5d4", "#ebe7e0"];
  const ALT_CAPES = [base.capeHex, "#1e3a6d", "#7c2d12", "#14533b", "#581c67", "#155e68", "#74212e", "#2e4057"];
  const cycleTier = Math.floor(Math.max(0, seatNum - 1) / GUILD_ARCHETYPES.length);
  const clothHex = cycleTier === 0 ? base.clothHex : ALT_CLOTHS[traitHash(h, 7) % ALT_CLOTHS.length]!;
  const capeHex = cycleTier === 0 ? base.capeHex : ALT_CAPES[(traitHash(h, 9) % (ALT_CAPES.length - 1)) + 1]!;

  // Subtle trade craft label resonance ONLY when specialization is strongly non-generic, without overriding silhouette diversity
  let craftLabel = base.craftLabel;
  if (spec.includes("wine") || spec.includes("vint")) craftLabel = base.craftLabel === "Vintner" ? "Grand Vintner" : base.craftLabel;
  else if (spec.includes("guild") || spec.includes("compound")) craftLabel = base.craftLabel === "Sovereign" ? "Guildmaster" : base.craftLabel;

  return {
    headgear: base.headgear,
    attire: base.attire,
    prop: base.prop,
    craftLabel,
    clothHex,
    trimHex: base.trimHex,
    capeHex,
    hasCape: base.hasCape,
    hasPauldron: base.hasPauldron,
  };
}

const FACE_EXPRESSIONS: readonly FaceExpression[] = ["serene", "focused", "cheerful", "clever", "noble", "mischievous"];

/** Deterministic, sticky digital facial expression for a seat. */
export function getAgentExpression(seat: string): FaceExpression {
  return FACE_EXPRESSIONS[traitHash(hashSeat(seat), 1) % FACE_EXPRESSIONS.length]!;
}

/** Rich Cyber-Sumer dyed wool tones for volumetric cloaks, hoods, tabards & stoles. */
const GUILD_TONES = ["#1e3a8a", "#9a3412", "#14532d", "#581c87", "#155e75", "#7f1d1d"] as const;

export interface MannequinAvatarProps {
  seat: string;
  index?: number;
  specialization?: string;
  awake?: boolean;
  variant?: "card" | "banner" | "avatar";
  size?: number;
  selected?: boolean;
  /** Optional 1-based wealth/civic rank (1, 2, 3 renders subtle sovereign laurel/crown accent). */
  rank?: number;
  className?: string;
}

// ---------------------------------------------------------------------------------------------
// Pure geometry & color helpers
// ---------------------------------------------------------------------------------------------

const r2 = (v: number): number => Math.round(v * 100) / 100;

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? Number.parseInt(m[1]!, 16) : 0x888888;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${c(ar, br)}${c(ag, bg)}${c(ab, bb)}`;
}

/** Repeating stepped-ziggurat gold embroidery hugging a curved 3D hem. */
function zigguratBand(x1: number, x2: number, yAt: (x: number) => number, h = 2.5, w = 6.2): string {
  let d = "";
  const s = w / 6;
  for (let x = x1; x + w <= x2 + 0.01; x += w) {
    const y = yAt(x + w / 2);
    d += `M${r2(x)} ${r2(y)} h${r2(s)} v${r2(-h / 2)} h${r2(s)} v${r2(-h / 2)} h${r2(s * 2)} v${r2(h / 2)} h${r2(s)} v${r2(h / 2)} h${r2(s)} `;
  }
  return d;
}

/** Curved horizontal pleat shadow/highlight ridge for 3D kaunakes tunic tiers. */
function curvedPleatRow(xl: number, xr: number, y: number, bow = 4.2, amp = 2.6, w = 5.4): string {
  const span = xr - xl;
  const n = Math.max(2, Math.round(span / w));
  const step = span / n;
  const yCurve = (x: number) => {
    const t = (x - xl) / span;
    return y + bow * 4 * t * (1 - t);
  };
  let d = `M${r2(xl)} ${r2(yCurve(xl))}`;
  for (let i = 0; i < n; i++) {
    const xMid = xl + (i + 0.5) * step;
    const xEnd = xl + (i + 1) * step;
    d += ` Q${r2(xMid)} ${r2(yCurve(xMid) + amp)} ${r2(xEnd)} ${r2(yCurve(xEnd))}`;
  }
  return d;
}

// Smooth 3D head shell & recessed curved obsidian glass visor
const HEAD_SHELL =
  "M90 14.5 C103 14.5 111 24 111 38.5 C111 50.5 104 60.5 94 63.2 C91.6 63.8 88.4 63.8 86 63.2 C76 60.5 69 50.5 69 38.5 C69 24 77 14.5 90 14.5 Z";
const VISOR_PATH =
  "M91 26.2 C100.8 26.2 107.6 31.2 108 40.2 C108.3 48.8 102.6 56.4 93.4 58 C91.4 58.3 89.2 58.3 87.2 57.9 C78.2 56.2 72.8 48.8 73.2 40.2 C73.6 31.2 81.2 26.2 91 26.2 Z";

// Hand anchor for right-hand craft prop
const HAND_R = { x: 123, y: 141 } as const;

/**
 * Sleek 3D humanoid robot mannequin with glowing digital visor expressions and volumetric 3D clothing.
 * `card`/`banner` render the full standing figure on a chamfered Cyber-Sumer plinth; `avatar` renders
 * a razor-sharp shoulders-up headshot of the exact same character in a circular obsidian-glass medallion.
 */
export function MannequinAvatarSvg({
  seat,
  index = 0,
  specialization,
  awake = true,
  variant = "card",
  size = 112,
  selected = false,
  rank,
  className = "",
}: MannequinAvatarProps) {
  const rawUid = useId();
  const id = getAgentColorIdentity(seat, index);
  const outfit = getAgentOutfit(seat, specialization);
  const h = hashSeat(seat);
  const isAvatar = variant === "avatar";
  const full = !isAvatar;

  const base = `eridu-mq-${seat.replace(/[^a-zA-Z0-9]/g, "")}-${variant}-${rawUid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const gid = (k: string) => `${base}-${k}`;
  const url = (k: string) => `url(#${base}-${k})`;

  // ---- deterministic per-seat traits ----
  const expression: FaceExpression | "asleep" = awake ? FACE_EXPRESSIONS[traitHash(h, 1) % FACE_EXPRESSIONS.length]! : "asleep";
  const guild = outfit.capeHex || GUILD_TONES[traitHash(h, 2) % GUILD_TONES.length]!;
  const basaltPlinth = false; // Warm carved travertine & inlaid bronze octagonal guild plinth matching 3D plazas!
  const wearsBoots =
    outfit.headgear === "kettle_helm" ||
    outfit.headgear === "mason_cap" ||
    outfit.headgear === "beret" ||
    outfit.headgear === "merchant_hat";
  const wearsTorque =
    outfit.headgear === "circlet" ||
    outfit.headgear === "olive_wreath" ||
    outfit.headgear === "merchant_hat" ||
    outfit.headgear === "scribe_cap" ||
    outfit.attire === "sovereign_mantle";
  const linenApron = outfit.craftLabel === "Provisioner" || outfit.craftLabel === "Baker";

  // OLED visor color harmony: crisp luminous cyan-ice, Sumerian gold, or bright luminance-boosted tint of agent's color
  const ledPaletteMode = traitHash(h, 5) % 3;
  const ledGlow = !awake
    ? "#fbbf24"
    : ledPaletteMode === 0
      ? "#38bdf8" // crisp cyber-cyan
      : ledPaletteMode === 1
        ? "#fbbf24" // warm Mesopotamian gold
        : mix(id.lightHex, "#e0f2fe", 0.55); // luminous tint of agent's own lacquer
  const ledMid = !awake ? "#fcd34d" : mix(ledGlow, "#ffffff", 0.42);
  const ledCore = !awake ? "#fef3c7" : mix(ledGlow, "#ffffff", 0.86);

  // ---- studio 3D shading palette ----
  const bodySpec = mix(id.lightHex, "#ffffff", 0.72);
  const bodyLit = mix(id.lightHex, "#ffffff", 0.22);
  const bodyMid = id.baseHex;
  const bodySh = id.darkHex;
  const bodyDeep = mix(id.darkHex, "#070a14", 0.48);
  const bodyRim = mix(id.lightHex, "#e0f2fe", 0.45);

  const cloth = outfit.clothHex;
  const clothSpec = mix(cloth, "#ffffff", 0.78);
  const clothSh = mix(cloth, "#32271e", 0.28);
  const clothDeep = mix(cloth, "#1c1510", 0.48);
  const clothRim = mix(cloth, "#ffffff", 0.32);

  const trim = outfit.trimHex;
  const trimSpec = mix(trim, "#ffffff", 0.5);
  const trimSh = mix(trim, "#160d07", 0.44);

  const guildSpec = mix(guild, "#ffffff", 0.36);
  const guildSh = mix(guild, "#060812", 0.46);
  const guildDeep = mix(guild, "#03050a", 0.68);

  const gold = "#f59e0b";
  const goldHi = "#fef08a";
  const goldMid = "#d97706";
  const goldSh = "#78350f";

  const leather = "#8b522a";
  const leatherHi = "#d49660";
  const leatherSh = "#48250e";
  const leatherDeep = "#2a1306";

  // ---------------------------------------------------------------------------------------------
  // <defs> — rich cylindrical & spherical 3D studio lighting (zero SVG filters!)
  // ---------------------------------------------------------------------------------------------
  type Stop = readonly [number, string, number?];
  const lin = (k: string, stops: readonly Stop[], x1 = 0, y1 = 0, x2 = 1, y2 = 0) => (
    <linearGradient id={gid(k)} x1={x1} y1={y1} x2={x2} y2={y2}>
      {stops.map(([o, c, op], i) => (
        <stop key={i} offset={o} stop-color={c} stop-opacity={op ?? 1} />
      ))}
    </linearGradient>
  );
  const rad = (k: string, stops: readonly Stop[], cx = "35%", cy = "28%", r = "74%") => (
    <radialGradient id={gid(k)} cx={cx} cy={cy} r={r} fx={cx} fy={cy}>
      {stops.map(([o, c, op], i) => (
        <stop key={i} offset={o} stop-color={c} stop-opacity={op ?? 1} />
      ))}
    </radialGradient>
  );

  const defs = (
    <defs>
      {/* Sleek anodized ceramic-robot body — center torso & legs (key light upper-left, fresnel rim right) */}
      {lin("bd", [
        [0, bodyLit],
        [0.18, bodySpec],
        [0.36, bodyLit],
        [0.58, bodyMid],
        [0.84, bodySh],
        [0.93, bodyDeep],
        [1, bodyRim],
      ])}
      {/* Left arm physically-lit gradient: bright key-light on outer left, soft armpit AO on inner right */}
      {lin("al", [
        [0, bodyLit],
        [0.24, bodySpec],
        [0.52, bodyLit],
        [0.82, bodyMid],
        [1, bodySh],
      ])}
      {/* Right arm physically-lit gradient: soft chest/armpit AO on inner left, midtone center, crisp rim on outer right */}
      {lin("ar", [
        [0, bodySh],
        [0.22, bodyMid],
        [0.54, bodyLit],
        [0.78, bodyMid],
        [0.92, bodyDeep],
        [1, bodyRim],
      ])}
      {/* Spherical studio ceramic shading for head & shoulders */}
      {rad("hd", [
        [0, bodySpec],
        [0.2, bodyLit],
        [0.54, bodyMid],
        [0.84, bodySh],
        [0.96, bodyDeep],
        [1, bodyRim],
      ], "30%", "22%", "82%")}
      {/* Dark titanium inner chassis joint / neck collar */}
      {lin("ti", [
        [0, "#64748b"],
        [0.24, "#94a3b8"],
        [0.55, "#334155"],
        [0.86, "#0f172a"],
        [1, "#475569"],
      ])}
      {/* Smoked obsidian glass visor surface */}
      {rad("vs", [
        [0, "#29354d"],
        [0.32, "#121a2d"],
        [0.74, "#070b14"],
        [1, "#020409"],
      ], "36%", "28%", "78%")}
      {/* Visor soft OLED light bounce */}
      {rad("vg", [
        [0, ledGlow, awake ? 0.24 : 0.12],
        [0.6, ledGlow, awake ? 0.06 : 0.03],
        [1, ledGlow, 0],
      ], "50%", "50%", "52%")}
      {/* Visor curved Apple-glass top specular reflection */}
      {lin("vr", [
        [0, "#ffffff", 0.36],
        [0.45, "#e0f2fe", 0.12],
        [1, "#ffffff", 0],
      ], 0.15, 0, 0.75, 0.9)}
      {/* Ambient occlusion vertical volume overlay */}
      {lin("ao", [
        [0, "#ffffff", 0.18],
        [0.35, "#ffffff", 0],
        [0.72, "#000000", 0],
        [1, "#000000", 0.34],
      ], 0, 0, 0, 1)}
      {/* Drop shadow under belts, collars & layers */}
      {lin("ds", [
        [0, "#05070e", 0.42],
        [0.55, "#05070e", 0.12],
        [1, "#05070e", 0],
      ], 0, 0, 0, 1)}
      {/* 3D Chest volumetric studio sheen overlay for draped clothing */}
      {rad("cs", [
        [0, "#ffffff", 0.28],
        [0.45, "#ffffff", 0.06],
        [1, "#000000", 0.14],
      ], "32%", "28%", "78%")}
      {/* 3D Volumetric draped linen (cylindrical wrap shading) */}
      {lin("cl", [
        [0, clothRim],
        [0.2, clothSpec],
        [0.48, cloth],
        [0.82, clothSh],
        [0.94, clothDeep],
        [1, clothRim],
      ])}
      {/* 3D Volumetric guild dyed wool (cloak, tabard, stole, hood) */}
      {lin("gd", [
        [0, guildSpec],
        [0.22, mix(guild, "#ffffff", 0.2)],
        [0.52, guild],
        [0.84, guildSh],
        [0.95, guildDeep],
        [1, guildSpec],
      ])}
      {/* Dark interior shadow lining of cloak/hood */}
      {lin("gi", [
        [0, guildSh],
        [0.5, guildDeep],
        [1, "#02040a"],
      ], 0, 0, 0, 1)}
      {/* 3D Volumetric trim wool (beret, turban, sash) */}
      {lin("tr", [
        [0, trimSpec],
        [0.25, mix(trim, "#ffffff", 0.16)],
        [0.56, trim],
        [0.88, trimSh],
        [1, mix(trim, "#ffffff", 0.18)],
      ])}
      {/* 3D Hammered Sumerian gold */}
      {lin("au", [
        [0, "#fef9c3"],
        [0.26, "#fbbf24"],
        [0.58, goldMid],
        [0.86, goldSh],
        [1, "#fde68a"],
      ], 0, 0, 1, 0.35)}
      {/* 3D Fluted bronze (helm & mallet) */}
      {rad("br", [
        [0, "#fef3c7"],
        [0.2, "#fbbf24"],
        [0.56, "#b45309"],
        [0.88, "#5b2a0a"],
        [1, "#d97706"],
      ], "32%", "22%", "82%")}
      {/* 3D Contoured tanned leather (apron, boots, belts, satchel) */}
      {lin("le", [
        [0, mix(leatherHi, "#ffffff", 0.18)],
        [0.22, leatherHi],
        [0.52, leather],
        [0.86, leatherSh],
        [0.95, leatherDeep],
        [1, mix(leatherHi, leather, 0.5)],
      ])}
      {/* 3D Obsidian scribe felt */}
      {lin("fe", [
        [0, "#64748b"],
        [0.22, "#334155"],
        [0.58, "#1e293b"],
        [0.9, "#090e1a"],
        [1, "#475569"],
      ])}
      {/* 3D Sculpted baker's linen white */}
      {lin("wh", [
        [0, "#ffffff"],
        [0.28, "#f8fafc"],
        [0.65, "#e2e8f0"],
        [0.9, "#94a3b8"],
        [1, "#f1f5f9"],
      ])}
      {full && lin("wd", [[0, "#e2a96b"], [0.28, "#b46b27"], [0.7, "#7c3b0e"], [1, "#4a2208"]])}
      {full && lin("st", [[0, "#ffffff"], [0.3, "#e2e8f0"], [0.68, "#94a3b8"], [1, "#475569"]])}
      {full && lin("cy", [[0, "#f7d4aa"], [0.3, "#da8b50"], [0.74, "#9a4114"], [1, "#5c2308"]])}
      {/* Chamfered Cyber-Sumer plinth */}
      {full && (basaltPlinth
        ? rad("pt", [[0, "#4b5563"], [0.42, "#242c3c"], [0.85, "#111827"], [1, "#090d16"]], "38%", "32%", "74%")
        : rad("pt", [[0, "#fffbf2"], [0.46, "#ece0cb"], [0.86, "#cbb795"], [1, "#a6906d"]], "38%", "32%", "74%"))}
      {full && (basaltPlinth
        ? lin("ps", [[0, "#374151"], [0.22, "#4b5563"], [0.55, "#1f2937"], [0.88, "#0b101b"], [1, "#334155"]])
        : lin("ps", [[0, "#d8c7a7"], [0.24, "#ece0cb"], [0.58, "#bfa880"], [0.9, "#877150"], [1, "#c8b38f"]]))}
      {full && rad("sh", [[0, "#050812", 0.36], [0.58, "#050812", 0.14], [1, "#050812", 0]], "50%", "50%", "50%")}
      {full && rad("pg", [[0, id.lightHex, 0.24], [0.6, id.baseHex, 0.08], [1, id.baseHex, 0]], "50%", "50%", "50%")}
      {/* Subtle rim-lit studio backdrop halo for full card */}
      {variant === "card" && rad("bg", [[0, id.lightHex, 0.2], [0.55, gold, 0.07], [1, "#000000", 0]], "50%", "42%", "56%")}
      {/* Circular headshot medallion backdrop */}
      {isAvatar && rad("md", [[0, "#243046"], [0.5, "#0f172a"], [0.88, "#060a14"], [1, "#02040a"]], "36%", "28%", "78%")}
      {isAvatar && rad("gl", [[0, id.lightHex, 0.52], [0.5, id.baseHex, 0.18], [1, id.baseHex, 0]], "50%", "96%", "68%")}
      {isAvatar && (
        <clipPath id={gid("clip")}>
          <circle cx="90" cy="46" r="40.4" />
        </clipPath>
      )}
    </defs>
  );

  // ---------------------------------------------------------------------------------------------
  // Warm Carved-Travertine & Inlaid-Bronze Octagonal Guild Plinth (matches 3D Plazas 1-to-1!)
  // ---------------------------------------------------------------------------------------------
  const renderPlinth = () => (
    <g>
      {/* Soft ambient floor shadow */}
      <ellipse cx="90" cy="252.5" rx="72" ry="7.4" fill={url("sh")} />
      {/* Lower beveled octagonal travertine base */}
      <polygon points="30,242 52,250.5 128,250.5 150,242 150,247.5 128,255.5 52,255.5 30,247.5" fill={url("ps")} />
      <polygon points="30,242 52,235.5 128,235.5 150,242 128,250.5 52,250.5" fill={url("pt")} stroke="#8f7a58" stroke-opacity="0.45" stroke-width="0.7" />
      {/* Recessed antique-bronze chamfer band (glows warm burnished gold when selected!) */}
      <polygon
        points="40,238.4 58,244.8 122,244.8 140,238.4 140,240.8 122,247 58,247 40,240.8"
        fill={selected ? gold : "#7b6240"}
        opacity={selected ? 0.96 : 0.85}
      />
      {/* Upper octagonal carved-travertine dais */}
      <polygon points="41,231 59,237.5 121,237.5 139,231 139,238.5 121,244.5 59,244.5 41,238.5" fill={url("ps")} />
      <polygon points="41,231 59,224.8 121,224.8 139,231 121,237.5 59,237.5" fill={url("pt")} />
      {/* Soft luminous bounce on plinth top */}
      <ellipse cx="90" cy="231" rx="40" ry="5.6" fill={url("pg")} />
      {/* Inlaid bronze octagonal top bezel */}
      <polygon
        points="46,231 62,226.2 118,226.2 134,231 118,235.8 62,235.8"
        fill="none"
        stroke={selected ? goldHi : "#9a7a4a"}
        stroke-width={selected ? 1.55 : 1.05}
        opacity={selected ? 0.98 : 0.78}
      />
      {/* Subtle carved travertine facet catchlights */}
      <path d="M41 231 L59 237.5 L121 237.5 L139 231" fill="none" stroke="#ffffff" stroke-opacity="0.58" stroke-width="0.9" />
      {/* Engraved gold cuneiform nameplate */}
      <rect x="78.5" y="238" width="23" height="5.2" rx="1.4" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
      <path
        d="M82 239.6 l1.5 0.9 l-1.5 0.9 M86 239.6 l1.5 0.9 l-1.5 0.9 M90 239.6 l1.5 0.9 l-1.5 0.9 M94 239.6 l1.5 0.9 l-1.5 0.9 M98.5 239.6 l-1.5 0.9 l1.5 0.9"
        fill="none"
        stroke={goldSh}
        stroke-width="0.55"
      />
      {/* Planted foot contact shadows */}
      <ellipse cx="73" cy="232.6" rx="13" ry="2.7" fill="#1a120a" opacity="0.34" />
      <ellipse cx="109.5" cy="232.6" rx="13.5" ry="2.7" fill="#1a120a" opacity="0.34" />
    </g>
  );

  // ---------------------------------------------------------------------------------------------
  // Seamless 3D Sculpted Humanoid Robot Legs & 3D Footwear
  // ---------------------------------------------------------------------------------------------
  const renderLegs = () => (
    <g>
      {/* Viewer-left leg: continuous smooth sculptural thigh → knee → tapered calf → foot */}
      <path
        d="M72 142 C69.8 158 70.4 173 71.8 184 C70.4 196 70.6 210 71.5 222 L63.5 228.5 C61 230.4 61.6 233 64.8 233 L80.8 233 C83 233 83.4 230.8 82.4 228.2 L80 222 C81.6 209 83.2 195 82.8 184 C84.8 172 86.6 157 88 144 Z"
        fill={url("al")}
      />
      {/* Viewer-right leg: continuous smooth sculptural thigh → knee → tapered calf → foot */}
      <path
        d="M92 144 C93.4 157 95.2 172 97.2 184 C96.8 195 98.4 209 100 222 L98 228.2 C97 230.8 97.6 233 100 233 L116.5 233 C119.8 233 120.4 230.3 117.8 228.4 L109.5 222 C110.4 210 110.6 196 109.2 184 C110.6 173 111.2 158 108 142 Z"
        fill={url("bd")}
      />
      {/* Smooth studio specular highlights running continuously down the sculpted thighs & shins */}
      <path
        d="M74.4 150 C73.4 164 73.6 175 74.2 183 C73.4 195 73.6 208 74.2 218"
        fill="none"
        stroke="#ffffff"
        stroke-opacity="0.34"
        stroke-width="2.2"
        stroke-linecap="round"
      />
      <path
        d="M99.8 150 C100.6 164 101 175 101.2 183 C101.4 195 102 208 102.6 218"
        fill="none"
        stroke="#ffffff"
        stroke-opacity="0.34"
        stroke-width="2.2"
        stroke-linecap="round"
      />
      {/* Whisper-thin precision anodized knee & shin contour seams (sleek robotics, zero ball circles) */}
      <path
        d="M72.2 182.5 Q77 185.2 82.2 182.5 M97.8 182.5 Q103.5 185.2 108.8 182.5"
        fill="none"
        stroke={bodyDeep}
        stroke-opacity="0.45"
        stroke-width="0.75"
        stroke-linecap="round"
      />
      <path
        d="M72.8 181.6 Q77 184 81.6 181.6 M98.4 181.6 Q103.5 184 108.2 181.6"
        fill="none"
        stroke="#ffffff"
        stroke-opacity="0.26"
        stroke-width="0.55"
        stroke-linecap="round"
      />
      {/* Cast shadow from tunic hem onto upper legs */}
      <path d="M70.5 167 Q80 171 86 169 L85 178 Q78 180 71 176 Z" fill={url("ds")} />
      <path d="M94 169 Q101 171 109.5 167 L109 176 Q102 180 95 178 Z" fill={url("ds")} />

      {/* Sculpted 3D Footwear */}
      {wearsBoots ? (
        <g>
          {/* Left sculpted 3D greave boot */}
          <path
            d="M70.4 198 Q76.5 201 82.4 198 L81.2 221.5 L83 228.5 C83.8 231.5 82.5 233.6 79.8 233.6 L64 233.6 C60.6 233.6 60.2 230.2 63 228.4 C66.8 226.2 69 223.8 69.8 220.5 Z"
            fill={url("le")}
          />
          {/* Right sculpted 3D greave boot */}
          <path
            d="M97.6 198 Q103.5 201 109.6 198 L110.2 220.5 C111 223.8 113.2 226.2 117 228.4 C119.8 230.2 119.4 233.6 116 233.6 L100.2 233.6 C97.5 233.6 96.2 231.5 97 228.5 L98.8 221.5 Z"
            fill={url("le")}
          />
          {/* Curved 3D rolled cuffs with metallic rim */}
          <path d="M69.6 196.2 Q76.5 199.4 83.2 196.2 L82.8 201.4 Q76.5 204.4 70 201.4 Z" fill={url("tr")} />
          <path d="M96.8 196.2 Q103.5 199.4 110.4 196.2 L110 201.4 Q103.5 204.4 97.2 201.4 Z" fill={url("tr")} />
          <path d="M70 197.4 Q76.5 200.4 82.8 197.4 M97.2 197.4 Q103.5 200.4 110 197.4" fill="none" stroke={goldHi} stroke-width="0.7" opacity="0.85" />
          {/* 3D boot shin highlights & beveled soles */}
          <path d="M73.5 204 L73 221 M101.5 204 L102.5 221" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.4" stroke-linecap="round" />
          <path d="M72.6 209 Q76.5 211 80.2 209.4 M72.4 214 Q76.5 216 80 214.4 M100.2 209.4 Q104 211 107.6 209 M100.4 214.4 Q104 216 107.8 214" fill="none" stroke={goldHi} stroke-width="0.65" opacity="0.7" />
          <path d="M61.2 232.6 L82.4 232.6 M97.6 232.6 L118.8 232.6" stroke={leatherDeep} stroke-width="1.8" stroke-linecap="round" />
        </g>
      ) : (
        <g>
          {/* Contoured 3D Cyber-Sumer wrapped shin greaves & sandals */}
          <path
            d="M71 200 Q76.5 203.2 81.8 200 M71.2 206.5 Q76.5 209.6 81.4 206.5 M71.4 213 Q76.5 216 81 213 M71.5 219.5 Q76.5 222.2 80.6 219.5"
            fill="none"
            stroke={leatherSh}
            stroke-width="2.2"
            stroke-linecap="round"
          />
          <path
            d="M71 200 Q76.5 203.2 81.8 200 M71.2 206.5 Q76.5 209.6 81.4 206.5 M71.4 213 Q76.5 216 81 213 M71.5 219.5 Q76.5 222.2 80.6 219.5"
            fill="none"
            stroke={leatherHi}
            stroke-width="0.9"
            stroke-linecap="round"
            opacity="0.85"
          />
          <path
            d="M98.2 200 Q103.5 203.2 109 200 M98.6 206.5 Q103.5 209.6 108.8 206.5 M99 213 Q103.5 216 108.6 213 M99.4 219.5 Q103.5 222.2 108.5 219.5"
            fill="none"
            stroke={leatherSh}
            stroke-width="2.2"
            stroke-linecap="round"
          />
          <path
            d="M98.2 200 Q103.5 203.2 109 200 M98.6 206.5 Q103.5 209.6 108.8 206.5 M99 213 Q103.5 216 108.6 213 M99.4 219.5 Q103.5 222.2 108.5 219.5"
            fill="none"
            stroke={leatherHi}
            stroke-width="0.9"
            stroke-linecap="round"
            opacity="0.85"
          />
          {/* Sculpted sandal toe-caps & beveled soles */}
          <path d="M62.2 229 Q72 225.5 81.8 229" fill="none" stroke={leather} stroke-width="2.2" stroke-linecap="round" />
          <path d="M98.2 229 Q108 225.5 117.8 229" fill="none" stroke={leather} stroke-width="2.2" stroke-linecap="round" />
          <circle cx="72.4" cy="227.4" r="1.2" fill={url("au")} />
          <circle cx="107.6" cy="227.4" r="1.2" fill={url("au")} />
          <rect x="60.8" y="231.5" width="22.4" height="2.8" rx="1.4" fill={leatherDeep} />
          <rect x="96.8" y="231.5" width="22.4" height="2.8" rx="1.4" fill={leatherDeep} />
        </g>
      )}
    </g>
  );

  // ---------------------------------------------------------------------------------------------
  // Seamless 3D Sculpted Humanoid Robot Torso, Neck & Continuous Flowing Arms
  // ---------------------------------------------------------------------------------------------
  const renderTorsoAndArms = () => (
    <g>
      {/* Unified smooth sculptural torso (shoulders → chest → athletic waist → hips) */}
      <path
        d="M62 74 C70 70.5 80 69.5 90 69.5 C100 69.5 110 70.5 118 74 C123 76.4 125 82 123 91 C119.5 103 113 112 109.5 122 C111 131 110.5 140 107.5 147 L72.5 147 C69.5 140 69 131 70.5 122 C67 112 60.5 103 57 91 C55 82 57 76.4 62 74 Z"
        fill={url("bd")}
      />
      <path
        d="M62 74 C70 70.5 80 69.5 90 69.5 C100 69.5 110 70.5 118 74 C123 76.4 125 82 123 91 C119.5 103 113 112 109.5 122 C111 131 110.5 140 107.5 147 L72.5 147 C69.5 140 69 131 70.5 122 C67 112 60.5 103 57 91 C55 82 57 76.4 62 74 Z"
        fill={url("ao")}
      />
      {/* Sleek studio highlight & sculpted collarbone contour */}
      <path d="M68 77 Q79 81.5 88.5 79 M91.5 79 Q101 81.5 112 77" fill="none" stroke={bodyDeep} stroke-opacity="0.34" stroke-width="1" stroke-linecap="round" />
      <path d="M68.5 75.8 Q78 79.4 87 77.6" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="1" stroke-linecap="round" />
      {/* Subtle Apple-style chest panel micro-seam */}
      <path d="M77 72 L79 84 Q90 88 101 84 L103 72" fill="none" stroke={bodyDeep} stroke-opacity="0.28" stroke-width="0.65" />
      {/* Right-edge studio fresnel rim */}
      <path d="M120 79 C123.5 87 120 99 114 111" fill="none" stroke={bodyRim} stroke-opacity="0.7" stroke-width="1.2" stroke-linecap="round" />
    </g>
  );

  const renderArmLeft = () => (
    <g>
      {/* Continuous seamless smooth left arm (blended deltoid → upper arm → gentle elbow → tapered forearm) */}
      <path
        d="M65.5 73.5 C57.5 74.5 52.2 80.8 51.2 90 C50.2 100 49.4 109 49.2 118 C49 127 50.2 135 51.2 143 L58 143 C59.2 134 59.8 125 60.4 117 C61.2 108 63 98.5 65.5 89.5 C67.2 83.5 67.5 77 65.5 73.5 Z"
        fill={url("al")}
      />
      {/* Subtle Apple-precision deltoid/chest micro-seam & soft inner armpit AO */}
      <path d="M64.2 75.5 C65.8 80 65.2 86.5 63.4 91" fill="none" stroke={bodyDeep} stroke-opacity="0.32" stroke-width="0.8" stroke-linecap="round" />
      {/* Continuous glossy specular along outer left arm */}
      <path
        d="M55.2 80.5 C53 92 51.8 106 51.8 118 C51.8 127 52.6 134 53.5 140"
        fill="none"
        stroke="#ffffff"
        stroke-opacity="0.46"
        stroke-width="2.1"
        stroke-linecap="round"
      />
      {/* Whisper-thin precision inner elbow panel micro-seam */}
      <path d="M51 116 Q55 118.2 59.4 116" fill="none" stroke={bodyDeep} stroke-opacity="0.34" stroke-width="0.65" />
      {full && (
        <g>
          {/* Sleek dark titanium wrist ring */}
          <path d="M51 141.4 Q54.6 143.2 58.2 141.4 L58 143.8 Q54.6 145.6 51.2 143.8 Z" fill={url("ti")} />
          {/* Sculpted continuous android left hand */}
          <path
            d="M51.2 144 C49.8 148.5 50.2 153.5 52.8 156.6 C54.5 158.4 57.2 157.5 57.9 154.6 C58.6 151.4 58.4 147.6 57.8 144 Z"
            fill={url("al")}
          />
          <path d="M57.2 145.8 C59.4 147.5 60 150.6 58.6 152.2 C57.8 152.8 57 151.8 56.8 150.2 Z" fill={url("al")} />
          <path d="M53.4 150.8 L53.6 156 M55.4 151.2 L55.6 156.4" stroke={bodyDeep} stroke-opacity="0.35" stroke-width="0.6" stroke-linecap="round" />
        </g>
      )}
    </g>
  );

  const renderArmRight = () => (
    <g>
      {/* Continuous seamless smooth right arm naturally bent forward to hold prop */}
      <path
        d="M114.5 73.5 C122.5 74.5 127.8 80.8 129.2 90 C130.8 100 132 109 131.6 118 C131.2 125 128.4 132 126.4 138.5 L119.8 136.5 C121.2 130 122.4 123 122.2 117 C121.6 109 119.4 99.5 116.5 89.5 C114.6 83 113.5 77 114.5 73.5 Z"
        fill={url("ar")}
      />
      {/* Subtle Apple-precision deltoid/chest micro-seam */}
      <path d="M115.8 75.5 C114.2 80 114.8 86.5 116.6 91" fill="none" stroke={bodyDeep} stroke-opacity="0.32" stroke-width="0.8" stroke-linecap="round" />
      {/* Smooth studio highlight & crisp right fresnel rim along deltoid & forearm */}
      <path
        d="M124.2 81 C126.4 92 127.8 106 127.4 117 C127 123 125.6 129 124 134"
        fill="none"
        stroke="#ffffff"
        stroke-opacity="0.34"
        stroke-width="1.8"
        stroke-linecap="round"
      />
      {/* Whisper-thin inner elbow micro-seam */}
      <path d="M122.2 116.6 Q126.8 118.4 131.2 116.6" fill="none" stroke={bodyDeep} stroke-opacity="0.34" stroke-width="0.65" />
      {full && (
        <g>
          {/* 3D Sculpted Cyber-Sumer gold-and-titanium wrist bracer */}
          <path d="M120.4 127.8 Q125 130.2 129.6 128.2 L127.4 136.4 Q123.2 138.2 119 136 Z" fill={url("au")} />
          <path d="M120.2 130.4 Q124.6 132.4 128.8 130.6 M119.6 133.6 Q123.6 135.4 127.8 133.8" fill="none" stroke={goldSh} stroke-width="0.55" opacity="0.75" />
          <path d="M122.4 129.2 L121.2 135.2" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1" stroke-linecap="round" />
        </g>
      )}
    </g>
  );

  const renderRightHand = () => (
    <g>
      {/* Sculpted curved android fingers wrapping smoothly around the prop handle */}
      <ellipse cx={HAND_R.x} cy={HAND_R.y} rx="5.2" ry="5.6" fill={url("hd")} />
      <path
        d="M118.4 139.2 Q122.6 138.2 127.2 139.6 M118.2 141.8 Q122.6 141 127.4 142.2 M118.8 144.4 Q122.6 143.8 126.6 144.8"
        fill="none"
        stroke={bodyDeep}
        stroke-opacity="0.48"
        stroke-width="0.65"
        stroke-linecap="round"
      />
      <path d="M118.4 137.4 Q122.2 135.8 125.6 138" fill="none" stroke={bodyLit} stroke-width="2.2" stroke-linecap="round" />
      <circle cx="120.6" cy="138.4" r="1.2" fill="#ffffff" opacity="0.52" />
    </g>
  );

  const renderNeck = () => (
    <g>
      {/* Dark titanium inner chassis collar ring at base of neck */}
      <path d="M80.5 68.5 Q90 73.8 99.5 68.5 L98.5 72.8 Q90 77.5 81.5 72.8 Z" fill={url("ti")} />
      {/* Smooth tapered ceramic neck */}
      <path d="M83.2 58 L83 69.5 Q90 73.5 97 69.5 L96.8 58 Z" fill={url("bd")} />
      {/* Crisp ambient occlusion cast shadow under the chin */}
      <ellipse cx="90.4" cy="61.5" rx="8.4" ry="3.8" fill={bodyDeep} opacity="0.65" />
      <path d="M95.6 63.5 L95.8 69.2" stroke={bodyRim} stroke-opacity="0.6" stroke-width="0.9" stroke-linecap="round" />
    </g>
  );

  // ---------------------------------------------------------------------------------------------
  // Volumetric 3D-Shaded Cyber-Sumer × Guild Wardrobe
  // ---------------------------------------------------------------------------------------------
  const hemY = (x: number) => {
    const t = (x - 56) / 68;
    return 170.5 + 18 * t * (1 - t);
  };
  const leftEdge = (y: number) => 65 - (9 * (y - 122)) / 48;
  const rightEdge = (y: number) => 115 + (9 * (y - 122)) / 48;

  const renderTunic = () => (
    <g>
      {/* Subtle dark interior back hem peeking behind legs for true 3D cylindrical skirt depth */}
      {full && <path d="M58 169 Q90 179 122 169 L120 174.5 Q90 182.5 60 174.5 Z" fill={clothDeep} />}

      {/* One-shoulder 3D pleated Sumerian kaunakes wrap tunic wrapping smoothly around chest & swelling gently over hips */}
      <path
        d="M59.5 92.5 C71 86 92 77 110.5 71.8 C117.5 70.5 123.5 74.5 123 82.5 C122 93 118 103 114.2 114 L115 122.5 C119.5 135 122.4 152 124 170.5 Q90 180.5 56 170.5 C57.6 152 60.5 135 65 122.5 L65.8 114 C63 106.5 60.8 99.5 59.5 92.5 Z"
        fill={url("cl")}
      />
      {/* Volumetric chest sheen & vertical AO shading */}
      <path
        d="M59.5 92.5 C71 86 92 77 110.5 71.8 C117.5 70.5 123.5 74.5 123 82.5 C122 93 118 103 114.2 114 L115 122.5 C119.5 135 122.4 152 124 170.5 Q90 180.5 56 170.5 C57.6 152 60.5 135 65 122.5 L65.8 114 C63 106.5 60.8 99.5 59.5 92.5 Z"
        fill={url("cs")}
      />
      <path
        d="M59.5 92.5 C71 86 92 77 110.5 71.8 C117.5 70.5 123.5 74.5 123 82.5 C122 93 118 103 114.2 114 L115 122.5 C119.5 135 122.4 152 124 170.5 Q90 180.5 56 170.5 C57.6 152 60.5 135 65 122.5 L65.8 114 C63 106.5 60.8 99.5 59.5 92.5 Z"
        fill={url("ao")}
      />

      {/* 3D Soft sculpted diagonal chest drape folds (shadow trough + lit highlight crest) */}
      <path d="M67 97 C78 102 93 105 112 97 M66 106 C79 111 94 113 113 106" fill="none" stroke={clothDeep} stroke-opacity="0.28" stroke-width="1.3" stroke-linecap="round" />
      <path d="M68 95.6 C78 100.4 93 103.4 111 95.6 M67 104.6 C79 109.4 94 111.4 112 104.6" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1" stroke-linecap="round" />

      {/* 3D Vertical skirt flute shadows giving genuine rounded volume */}
      {full && (
        <g opacity="0.24" stroke-linecap="round">
          <path d="M72 126 L68 171 M85 128 L84 174 M101 128 L104 173 M112 126 L117 170" stroke={clothDeep} stroke-width="2" />
          <path d="M75 126 L72 172 M88 128 L87.5 174 M104 128 L107 173" stroke="#ffffff" stroke-width="1.4" opacity="0.85" />
        </g>
      )}

      {/* Gold-edged diagonal neckline with crisp 3D shadow underneath */}
      <path d="M59.8 94.2 C71 87.8 92 78.8 110.8 73.6" fill="none" stroke={clothDeep} stroke-opacity="0.45" stroke-width="1.8" stroke-linecap="round" />
      <path d="M59.5 92.5 C71 86 92 77 110.5 71.8" fill="none" stroke={url("au")} stroke-width="2" stroke-linecap="round" />

      {/* Curved 3D kaunakes fleece tuft tiers */}
      {full && [134, 147, 160].map((y) => (
        <g key={y}>
          <path d={curvedPleatRow(leftEdge(y) + 0.8, rightEdge(y) - 0.8, y, 4.2, 2.8)} fill="none" stroke={clothDeep} stroke-opacity="0.42" stroke-width="1.1" />
          <path d={curvedPleatRow(leftEdge(y - 1.3) + 1.2, rightEdge(y - 1.3) - 1.2, y - 1.3, 4.2, 2.3)} fill="none" stroke="#ffffff" stroke-opacity="0.58" stroke-width="0.8" />
        </g>
      ))}

      {/* Curved 3D gold & trim stepped-ziggurat hem band */}
      {full && (
        <g>
          <path d="M56.6 166.6 Q90 176.6 123.4 166.6" fill="none" stroke={trim} stroke-width="3" />
          <path d={zigguratBand(58, 122, (x) => hemY(x) - 2.3, 2.5, 6.2)} fill="none" stroke={goldHi} stroke-width="0.85" />
          <path d="M56 170.5 Q90 180.5 124 170.5" fill="none" stroke={url("au")} stroke-width="1.35" />
        </g>
      )}
    </g>
  );

  /** Thick 3D sculpted leather & hammered-gold belt curving around the waist (with underside cast shadow). */
  const renderBelt = () => (
    <g>
      {/* Cast shadow beneath the belt onto lower garment */}
      <path d="M64.2 122.4 Q90 128.4 115.8 122.4 L116.4 127.6 Q90 133.4 63.6 127.6 Z" fill={url("ds")} />
      {/* Curved 3D belt band */}
      <path d="M64.6 116.2 Q90 122.2 115.4 116.2 L115.8 122.8 Q90 128.8 64.2 122.8 Z" fill={url("le")} />
      {/* Top edge specular catchlight */}
      <path d="M65.2 117 Q90 122.8 114.8 117" fill="none" stroke="#ffffff" stroke-opacity="0.34" stroke-width="0.85" stroke-linecap="round" />
      {/* Belt tongue */}
      <path d="M93.5 124.8 L96.2 137.5 L92.4 138.2 L90.8 125 Z" fill={url("le")} />
      {/* 3D Beveled hammered-gold buckle */}
      <rect x="85.2" y="119.2" width="9.6" height="7.2" rx="1.8" fill={url("au")} stroke={goldSh} stroke-width="0.65" />
      <rect x="87.6" y="121.2" width="4.8" height="3.2" rx="0.8" fill={leatherDeep} />
      <path d="M86.2 120.2 L93.8 120.2" stroke="#ffffff" stroke-opacity="0.7" stroke-width="0.7" stroke-linecap="round" />
    </g>
  );

  const renderShoulderMantel = () => {
    if (outfit.hasPauldron) {
      return (
        <g>
          {/* Embossed hammered-bronze guildmaster shoulder pauldron (Master Mason / Architect / Artificer) */}
          <path d="M103 70.5 C113.5 66.5 126.5 71 129.8 81.5 C130.5 87.2 127 91.5 121.5 92.2 C117.5 87.5 112 80.5 103.5 76 Z" fill={url("br")} stroke={goldSh} stroke-width="0.6" />
          <path d="M107 73.5 C114.5 74.5 121 79.5 124.2 87" fill="none" stroke={goldHi} stroke-opacity="0.72" stroke-width="1.2" stroke-linecap="round" />
          <path d="M112 72 Q120.5 75.5 126.2 83.2" fill="none" stroke="#5b2a0a" stroke-opacity="0.5" stroke-width="0.85" />
          <circle cx="117.5" cy="77.5" r="1.4" fill={goldHi} />
          <circle cx="123" cy="83.5" r="1.4" fill={goldHi} />
        </g>
      );
    }
    return (
      <g>
        {/* 3D Sculpted curved shoulder drape hugging the right deltoid */}
        <path d="M104 71 C113.5 67.5 125 71 128.5 80.5 C129.2 85.5 126.5 89.5 122 90.2 C118.2 86 113 79.5 104.5 75.5 Z" fill={url("cl")} />
        <path d="M128.5 80.5 C129.2 85.5 126.5 89.5 122 90.2" fill="none" stroke={clothDeep} stroke-opacity="0.45" stroke-width="2.2" stroke-linecap="round" />
        <path d="M128 79.8 C128.8 84.8 126.2 88.6 122 89.2" fill="none" stroke={url("au")} stroke-width="1.35" stroke-linecap="round" />
        <path d="M109 73.5 C115.5 75.2 120.8 79.6 123.5 85.6" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1" stroke-linecap="round" />
      </g>
    );
  };

  const renderCloakBack = () => (
    <g>
      {/* Outer sculpted volumetric cape */}
      <path d="M60 74 C48 106 41 160 39 215 Q65 224 90 224 Q115 224 141 215 C139 160 132 106 120 74 Z" fill={url("gd")} />
      {/* Dark shadowed inner cloak lining behind legs for genuine 3D wraparound depth */}
      <path d="M66 130 L56 216 Q90 223 124 216 L114 130 Z" fill={url("gi")} opacity="0.72" />
      {/* Sculpted volumetric hanging cape folds */}
      <path d="M54 115 C50 148 48 182 47 214 M126 115 C130 148 132 182 133 214" fill="none" stroke={guildDeep} stroke-opacity="0.6" stroke-width="2" stroke-linecap="round" />
      <path d="M51 118 C47.5 150 45.5 182 44.6 213 M129 118 C132.5 150 134.5 182 135.4 213" fill="none" stroke={guildSpec} stroke-opacity="0.35" stroke-width="1.2" stroke-linecap="round" />
      {/* Gold & ziggurat lower cape border */}
      <path d="M40.5 211 Q65 219.5 90 219.5 Q115 219.5 139.5 211" fill="none" stroke={url("au")} stroke-width="1.8" />
      <path d={zigguratBand(44, 136, (x) => 217.5 - 8.5 * ((x - 90) / 48) ** 2, 2.6, 6.2)} fill="none" stroke={goldHi} stroke-width="0.8" />
    </g>
  );

  const fibula = (cx: number, cy: number) => (
    <g>
      <circle cx={cx} cy={cy + 0.8} r="4.8" fill="#050812" opacity="0.35" />
      <circle cx={cx} cy={cy} r="4.7" fill={url("au")} stroke={goldSh} stroke-width="0.55" />
      <circle cx={cx} cy={cy} r="2.2" fill="#1d4ed8" />
      <circle cx={cx - 0.7} cy={cy - 0.8} r="0.7" fill="#ffffff" opacity="0.9" />
      <circle cx={cx} cy={cy} r="3.6" fill="none" stroke={goldHi} stroke-width="0.45" stroke-dasharray="0.8 0.7" />
    </g>
  );

  const renderCloakFront = () => (
    <g>
      {/* Draped 3D shoulder mantles wrapping cleanly over both smooth deltoids */}
      <path d="M56 74.5 C50.5 83.5 48.5 96.5 49 111.5 C53 114.5 57.5 114.5 61.5 112 C61.5 99 64.2 86.5 71 77.5 Z" fill={url("gd")} />
      <path d="M124 74.5 C129.5 83.5 131.5 96.5 131 111.5 C127 114.5 122.5 114.5 118.5 112 C118.5 99 115.8 86.5 109 77.5 Z" fill={url("gd")} />
      {/* Gold hem trim & specular fold crest */}
      <path d="M49 111.5 C53 114.5 57.5 114.5 61.5 112 M131 111.5 C127 114.5 122.5 114.5 118.5 112" fill="none" stroke={url("au")} stroke-width="1.5" />
      <path d="M56 79 C53.2 88 52 98 52.5 108 M124 79 C126.8 88 128 98 127.5 108" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.1" stroke-linecap="round" />
      {/* Draped gold clasp chain with cast shadow */}
      <path d="M68.5 81.2 Q90 91.5 111.5 81.2" fill="none" stroke="#050812" stroke-opacity="0.32" stroke-width="1.8" />
      <path d="M68.5 80 Q90 90 111.5 80" fill="none" stroke={url("au")} stroke-width="1.4" />
      {fibula(68.5, 80)}
      {fibula(111.5, 80)}
    </g>
  );

  const renderAttire = () => {
    switch (outfit.attire) {
      case "apron": {
        const body = linenApron ? url("wh") : url("le");
        const stitch = linenApron ? "#94a3b8" : "#fde68a";
        const strapCol = linenApron ? "#cbd5e1" : leatherSh;
        return (
          <g>
            {/* 3D Contoured straps curving over collarbone */}
            <path d="M76.5 95 C78.5 86 81 78 83.5 71.8 M103.5 95 C101.5 86 99 78 96.5 71.8" fill="none" stroke={strapCol} stroke-width="2.6" stroke-linecap="round" />
            <path d="M76 95 C78 86 80.5 78 83 71.8" fill="none" stroke="#ffffff" stroke-opacity="0.3" stroke-width="0.8" stroke-linecap="round" />
            {/* Cast shadow behind contoured apron */}
            <path d="M74.5 96 L105.5 96 L112.5 179 Q90 185.5 67.5 179 Z" fill="#050812" opacity="0.22" />
            {/* 3D Curved sculpted apron bib + lower wrap skirt */}
            <path
              d="M75.5 94.5 Q90 97.5 104.5 94.5 C106.2 104 107.2 112 108.2 120.5 L111.6 178 Q90 184.5 68.4 178 L71.8 120.5 C72.8 112 73.8 104 75.5 94.5 Z"
              fill={body}
            />
            <path
              d="M75.5 94.5 Q90 97.5 104.5 94.5 C106.2 104 107.2 112 108.2 120.5 L111.6 178 Q90 184.5 68.4 178 L71.8 120.5 C72.8 112 73.8 104 75.5 94.5 Z"
              fill={url("ao")}
            />
            {/* Top bib specular + stitched perimeter */}
            <path d="M77.5 96.8 Q90 99.6 102.5 96.8 L105.6 120.5 L108.8 175.6 Q90 181.2 71.2 175.6 L74.4 120.5 Z" fill="none" stroke={stitch} stroke-width="0.65" stroke-dasharray="1.6 1.3" opacity="0.85" />
            {/* 3D Curved waist cinch ties */}
            <path d="M71.8 120.5 C67 121.6 64 122.8 61.2 125.6 M108.2 120.5 C113 121.6 116 122.8 118.8 125" fill="none" stroke={strapCol} stroke-width="1.8" stroke-linecap="round" />
            {/* Beveled bronze strap buckles */}
            <rect x="74" y="92.2" width="4.6" height="3.8" rx="0.8" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
            <rect x="101.4" y="92.2" width="4.6" height="3.8" rx="0.8" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
            {/* Puffed 3D stitched pocket with shadow & tucked tool */}
            {full && (
              <g>
                <path d="M96.8 132.5 L98 142" stroke={linenApron ? "#b45309" : "#cbd5e1"} stroke-width="1.8" stroke-linecap="round" />
                <path d="M79.6 140.5 L100.4 140.5 L99.8 155 Q90 158 80.2 155 Z" fill="#050812" opacity="0.24" />
                <path d="M79.8 139 Q90 141.4 100.2 139 L99.6 153.2 Q90 156 80.4 153.2 Z" fill={body} />
                <path d="M81.4 140.6 Q90 142.8 98.6 140.6 L98.1 151.8 Q90 154.2 81.9 151.8 Z" fill="none" stroke={stitch} stroke-width="0.55" stroke-dasharray="1.4 1.1" />
                <path d={zigguratBand(72, 108, (x) => 178.4 + 2.8 * (1 - ((x - 90) / 20) ** 2) - 1.8, 2.2, 6)} fill="none" stroke={linenApron ? trim : "#fde68a"} stroke-width="0.75" />
              </g>
            )}
          </g>
        );
      }
      case "tabard":
        return (
          <g>
            {/* Cast shadow behind tabard */}
            <path d="M75.5 74 L104.5 74 L108.5 184 Q90 189 71.5 184 Z" fill="#050812" opacity="0.22" />
            {/* 3D Sculpted heraldic guild tabard conforming smoothly over chest & flaring below belt */}
            <path d="M77 72 Q90 74.5 103 72 L104 120 L107.2 183 Q90 188 72.8 183 L76 120 Z" fill={url("gd")} />
            <path d="M77 72 Q90 74.5 103 72 L104 120 L107.2 183 Q90 188 72.8 183 L76 120 Z" fill={url("ao")} />
            <path d="M78.8 74.6 Q90 77 101.2 74.6 L102.2 120 L105 180.6 Q90 185 75 180.6 L77.8 120 Z" fill="none" stroke={url("au")} stroke-width="1" />
            {/* 3D Embossed gold stepped-ziggurat & sunburst emblem */}
            <path d="M80 141 L100 141 L100 137 L97 137 L97 133 L94 133 L94 129 L86 129 L86 133 L83 133 L83 137 L80 137 Z" fill="#050812" opacity="0.28" transform="translate(0.5 0.9)" />
            <path d="M80 141 L100 141 L100 137 L97 137 L97 133 L94 133 L94 129 L86 129 L86 133 L83 133 L83 137 L80 137 Z" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
            <circle cx="90" cy="104" r="3.4" fill={url("au")} />
            <path d="M90 97.4 L90 99.4 M83.8 104 L85.8 104 M94.2 104 L96.2 104 M85.6 99.6 L87 101 M94.4 99.6 L93 101" stroke={goldHi} stroke-width="0.9" stroke-linecap="round" />
            {full && <path d={zigguratBand(75.5, 104.5, (x) => 182.2 + 2.4 * (1 - ((x - 90) / 15) ** 2) - 1, 2.2, 6.8)} fill="none" stroke={goldHi} stroke-width="0.75" />}
          </g>
        );
      case "sash":
        return (
          <g>
            {/* Cast shadow beneath 3D curved merchant sash */}
            <path d="M107.5 72.5 C112 72.5 117 74.5 120 77.5 L78.5 156.5 C74.5 155.5 70 153.5 67 150.5 Z" fill="#050812" opacity="0.24" />
            {/* 3D Curved diagonal baldric wrapping over shoulder contour & cinching at hip */}
            <path d="M106.5 70.5 C111.5 70 116.8 72 120 75.5 C106 104 91 130 78 154.5 C74 153.5 69.5 151.5 66.5 148.5 C80 123 94 97 106.5 70.5 Z" fill={url("tr")} />
            <path d="M108.4 73.2 C95.5 98 82.5 124 70.2 148.4 M117.2 76.8 C104 102 90 128 76.4 152.2" fill="none" stroke={goldHi} stroke-width="0.7" stroke-dasharray="2.2 1.2" />
            {/* Volumetric hip knot & golden tassel */}
            <ellipse cx="71.2" cy="150.8" rx="5.4" ry="4" fill={url("tr")} />
            <path d="M68 149.2 Q71.2 147.6 74.4 149.2" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="0.9" />
            {full && <path d="M67.2 152.6 L65 161.5 M69.8 154 L68.6 162.8 M72.4 154.4 L72.4 163.2 M75 153.8 L76.2 162" stroke={trimSh} stroke-width="1.1" stroke-linecap="round" />}
            {/* 3D Domed lapis-and-gold merchant guild seal */}
            <circle cx="92.5" cy="111.8" r="5.6" fill="#050812" opacity="0.3" />
            <circle cx="92.5" cy="111" r="5.4" fill={url("au")} stroke={goldSh} stroke-width="0.55" />
            <circle cx="92.5" cy="111" r="2.8" fill="#1d4ed8" />
            <circle cx="91.6" cy="110" r="0.9" fill="#ffffff" opacity="0.9" />
          </g>
        );
      case "stole": {
        let wedges = "";
        for (let y = 94; y <= 166; y += 9) {
          wedges += `M80.4 ${y} l2.6 1.1 l-2.6 1.1 Z M96.2 ${y + 4} l2.6 1.1 l-2.6 1.1 Z `;
        }
        return (
          <g>
            {/* Cast shadow behind twin sculpted stoles */}
            <path d="M78.5 72 L87.5 73 L86.5 184 L77 184 Z M92.5 73 L101.5 72 L103 184 L93.5 184 Z" fill="#050812" opacity="0.2" />
            {/* Twin volumetric 3D scholar stoles curving cleanly over rounded shoulders */}
            <path d="M79.5 70.6 C78.4 90 78 130 77.5 182.5 L85.8 182.5 C86.4 130 86.8 92 87 72.2 Z" fill={url("gd")} />
            <path d="M93 72.2 C93.2 92 93.6 130 94.2 182.5 L102.5 182.5 C102 130 101.6 90 100.5 70.6 Z" fill={url("gd")} />
            <path d="M81 73 L79.8 178 M95.2 73 L96.2 178" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1" />
            <path d={wedges} fill={goldHi} />
            <path d="M77.6 175 L85.9 175 M94.1 175 L102.4 175" stroke={url("au")} stroke-width="2.2" />
            {full && (
              <path
                d="M78.6 182.5 L78.6 188 M81.2 182.5 L81.2 188.5 M83.8 182.5 L83.8 188 M95.4 182.5 L95.4 188 M98 182.5 L98 188.5 M100.6 182.5 L100.6 188"
                stroke={guildDeep}
                stroke-width="1"
                stroke-linecap="round"
              />
            )}
          </g>
        );
      }
      case "sovereign_mantle":
        return (
          <g>
            {/* Fluted royal Cyber-Sumer Sovereign Mantle with gold-inlaid chest breastplate drape */}
            <path d="M64 73.5 Q90 83 116 73.5 L118 106 Q90 116 62 106 Z" fill={url("gd")} />
            <path d="M64 73.5 Q90 83 116 73.5 L118 106 Q90 116 62 106 Z" fill={url("cs")} />
            <path d="M63 103.5 Q90 113.5 117 103.5" fill="none" stroke={url("au")} stroke-width="2.4" />
            <path d="M72 78 L72 106 M81 80.5 L81 108.5 M90 81.5 L90 109.5 M99 80.5 L99 108.5 M108 78 L108 106" stroke={goldHi} stroke-opacity="0.42" stroke-width="0.85" />
            {/* Sovereign front ceremonial lappet hanging cleanly below belt */}
            {full && (
              <g>
                <path d="M81 124 L99 124 L103 184 Q90 189 77 184 Z" fill={url("gd")} />
                <path d="M82.8 126 L97.2 126 L100.8 181.6 Q90 186 79.2 181.6 Z" fill="none" stroke={url("au")} stroke-width="1.1" />
                <circle cx="90" cy="146" r="4.8" fill={url("au")} stroke={goldSh} stroke-width="0.5" />
                <circle cx="90" cy="146" r="2.2" fill="#1d4ed8" />
                <path d={zigguratBand(80, 100, (x) => 182 + 2.2 * (1 - ((x - 90) / 11) ** 2) - 1, 2.2, 6.4)} fill="none" stroke={goldHi} stroke-width="0.8" />
              </g>
            )}
          </g>
        );
      case "brocade_coat":
        return (
          <g>
            {/* Pleated 3D brocade merchant coat panels flanking the ivory linen under-tunic */}
            <path d="M61 74 C67 72 77 72 82 73.5 L84 122 L82 181 Q70 182 58 175 C59 152 61 130 63 114 C61 100 60 86 61 74 Z" fill={url("tr")} />
            <path d="M119 74 C113 72 103 72 98 73.5 L96 122 L98 181 Q110 182 122 175 C121 152 119 130 117 114 C119 100 120 86 119 74 Z" fill={url("tr")} />
            <path d="M82 74 L84 122 L82 181 M98 74 L96 122 L98 181" fill="none" stroke={url("au")} stroke-width="1.6" />
            {/* Gold brocade diamond motifs */}
            {full && (
              <g fill="none" stroke={goldHi} stroke-opacity="0.55" stroke-width="0.7">
                <polygon points="71,134 75,140 71,146 67,140" />
                <polygon points="70,154 74,160 70,166 66,160" />
                <polygon points="109,134 113,140 109,146 105,140" />
                <polygon points="110,154 114,160 110,166 106,160" />
              </g>
            )}
            {/* Wide diagonal gold-trimmed silk merchant sash across chest */}
            <path d="M105.5 71.5 C110 71.5 115 73 118 76.5 L77 152.5 C73.5 151.5 69.5 149.8 66.5 147 Z" fill={url("gd")} />
            <path d="M107.2 74 L70 147.2 M115.6 77.2 L76 150.2" fill="none" stroke={goldHi} stroke-width="0.7" stroke-dasharray="2.2 1.2" />
            <circle cx="91.5" cy="109" r="5.2" fill={url("au")} stroke={goldSh} stroke-width="0.55" />
            <circle cx="91.5" cy="109" r="2.5" fill="#1d4ed8" />
            <circle cx="90.7" cy="108.1" r="0.85" fill="#ffffff" opacity="0.9" />
          </g>
        );
      case "mason_harness":
        return (
          <g>
            {/* Master Mason's sculpted cross-chest stone-tablet harness with embossed bronze medallions */}
            <path d="M68 74 L112 121 L107 125 L63 79 Z" fill={url("le")} />
            <path d="M112 74 L68 121 L73 125 L117 79 Z" fill={url("le")} />
            <path d="M67 76 L110 122 M113 76 L70 122" fill="none" stroke={goldHi} stroke-opacity="0.55" stroke-width="0.7" stroke-dasharray="1.8 1.4" />
            {/* Central embossed bronze mason guild emblem */}
            <circle cx="90" cy="99" r="6.2" fill="#050812" opacity="0.3" />
            <circle cx="90" cy="98" r="6" fill={url("br")} stroke={goldSh} stroke-width="0.6" />
            <path d="M87 100 L90 94 L93 100 M86.5 98.5 L93.5 98.5" fill="none" stroke={goldHi} stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" />
            {/* Stone-tablet hip pouch & sculpted bronze-studded belt lappets */}
            {full && (
              <g>
                <path d="M72 124 L82 124 L80 156 L70 154 Z M98 124 L108 124 L110 154 L100 156 Z" fill={url("le")} stroke={goldSh} stroke-width="0.5" />
                <rect x="73.5" y="130" width="5.5" height="20" rx="1" fill="none" stroke={goldHi} stroke-opacity="0.65" stroke-width="0.6" />
                <rect x="101" y="130" width="5.5" height="20" rx="1" fill="none" stroke={goldHi} stroke-opacity="0.65" stroke-width="0.6" />
              </g>
            )}
          </g>
        );
      case "weaver_shawl":
        return (
          <g>
            {/* Patterned terracotta & lapis woven shawl draped asymmetrically across shoulders & chest */}
            <path d="M60 76 Q90 87 120 76 L124 108 C108 119 88 123 64 114 Z" fill={url("tr")} />
            <path d="M60 76 Q90 87 120 76 L124 108 C108 119 88 123 64 114 Z" fill={url("cs")} />
            <path d="M62 94 Q90 105 122 93" fill="none" stroke={url("gd")} stroke-width="5.2" />
            <path d="M62.5 91.5 Q90 102.5 121.5 90.5 M63 96.8 Q90 107.8 122 95.8" fill="none" stroke={goldHi} stroke-width="0.9" stroke-dasharray="2.4 1.6" />
            {/* Flowing tasseled shawl end hanging gracefully on left side */}
            {full && (
              <g>
                <path d="M63 111 L79 116 L76 168 L59 164 Z" fill={url("tr")} />
                <path d="M61 154 L76.5 157.5" stroke={url("gd")} stroke-width="3.6" />
                <path d="M60 164 L59 172 M63.5 165 L62.8 173 M67 166 L66.6 174 M70.5 167 L70.4 175 M74 167.5 L74.2 175.5" stroke={goldHi} stroke-width="0.95" stroke-linecap="round" />
              </g>
            )}
          </g>
        );
      case "cloak":
      case "tunic":
      default:
        return (
          <g>
            {/* Rich indigo/terracotta woven chest band + braided waist lappets for Provisioner / Vintner / Architect */}
            <path d="M66 90 Q90 98 114 86" fill="none" stroke={url("tr")} stroke-width="3.4" stroke-linecap="round" />
            <path d="M66 90 Q90 98 114 86" fill="none" stroke={goldHi} stroke-width="0.7" stroke-dasharray="2 2" stroke-linecap="round" />
            {full && outfit.attire === "tunic" && (
              <g>
                <path d="M84 125 L96 125 L98 164 Q90 168 82 164 Z" fill={url("tr")} opacity="0.92" />
                <path d="M85.6 127 L94.4 127 L96 162 Q90 165.5 84 162 Z" fill="none" stroke={goldHi} stroke-width="0.8" />
              </g>
            )}
          </g>
        );
    }
  };

  const renderTorque = () =>
    wearsTorque ? (
      <g>
        {/* 3D Sculpted Sumerian jeweled collar torque with cast shadow */}
        <path d="M79.8 71.2 Q90 81.8 100.2 71.2" fill="none" stroke="#050812" stroke-opacity="0.32" stroke-width="4" stroke-linecap="round" />
        <path d="M79.8 70.2 Q90 80.6 100.2 70.2" fill="none" stroke={goldSh} stroke-width="3.6" stroke-linecap="round" />
        <path d="M79.8 70.2 Q90 80.6 100.2 70.2" fill="none" stroke={url("au")} stroke-width="2.6" stroke-linecap="round" />
        <path d="M81 69.8 Q90 79 99 69.8" fill="none" stroke={goldHi} stroke-width="0.75" stroke-linecap="round" />
        <circle cx="84.2" cy="74.8" r="1.5" fill="#1d4ed8" />
        <circle cx="90" cy="76.5" r="1.8" fill="#be123c" />
        <circle cx="95.8" cy="74.8" r="1.5" fill="#1d4ed8" />
        <circle cx="89.5" cy="75.8" r="0.6" fill="#ffffff" opacity="0.92" />
      </g>
    ) : null;

  // ---------------------------------------------------------------------------------------------
  // Sleek 3D Humanoid Robot Head & Recessed Smoked-Obsidian Glass Visor with OLED Expressions
  // ---------------------------------------------------------------------------------------------
  const hidesEars = outfit.headgear === "hood" || outfit.headgear === "kettle_helm";

  const renderRobotHead = () => (
    <g>
      {/* Flush sleek audio/sensor ear pods (left & subtle right rim) */}
      {!hidesEars && (
        <g>
          <path d="M70.5 34.5 C67.2 35.4 66.8 44.6 70.6 46.2 Z" fill={url("ti")} />
          <ellipse cx="69.2" cy="40.4" rx="1.6" ry="3.8" fill={url("hd")} />
          <path d="M68.4 38.2 C67.8 39.6 67.8 41.2 68.4 42.6" fill="none" stroke={ledGlow} stroke-width="0.9" stroke-linecap="round" opacity="0.85" />
          <path d="M109.6 35.2 C112.4 36.2 112.4 44.2 109.5 45.6 Z" fill={url("ti")} />
        </g>
      )}

      {/* Smooth 3D porcelain-anodized android head shell */}
      <path d={HEAD_SHELL} fill={url("hd")} />

      {/* Crisp right-edge studio fresnel rim light */}
      <path d="M105.5 23 C111 31 111.5 45.5 105.5 55.8" fill="none" stroke={bodyRim} stroke-opacity="0.78" stroke-width="1.35" stroke-linecap="round" />

      {/* Top-left studio softbox glossy specular reflection on the ceramic crown */}
      <ellipse cx="80.5" cy="22.8" rx="6.8" ry="3.2" transform="rotate(-26 80.5 22.8)" fill="#ffffff" opacity="0.46" />
      <circle cx="77.8" cy="21.8" r="1.2" fill="#ffffff" opacity="0.82" />

      {/* Subtle chin catchlight */}
      <ellipse cx="90.6" cy="60.8" rx="4.2" ry="1.2" fill="#ffffff" opacity="0.34" />

      {/* Subtle cast shadow from headgear onto upper forehead */}
      {outfit.headgear !== "circlet" && (
        <path d="M71.5 28.8 Q90 24.8 108.5 28.8 L108.3 31.8 Q90 28 71.7 31.8 Z" fill={bodyDeep} opacity="0.22" />
      )}
    </g>
  );

  /** Luminous multi-layer OLED stroke helper (wide soft glow + mid glow + crisp bright core — zero filters!). */
  const ledPath = (d: string, w = 2.1, dim = false) => (
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d={d} stroke={ledGlow} stroke-width={r2(w * 2.5)} stroke-opacity={dim ? 0.14 : 0.24} />
      <path d={d} stroke={ledMid} stroke-width={r2(w * 1.45)} stroke-opacity={dim ? 0.32 : 0.56} />
      <path d={d} stroke={ledCore} stroke-width={r2(w * 0.82)} stroke-opacity={dim ? 0.72 : 0.98} />
    </g>
  );

  /** Luminous rounded OLED pill eye (Pixar EVE style). */
  const ledPillEye = (cx: number, cy: number, rx: number, ry: number, rot = 0) => {
    const tr = rot ? `rotate(${rot} ${cx} ${cy})` : undefined;
    return (
      <g transform={tr}>
        <ellipse cx={cx} cy={cy} rx={r2(rx + 2.1)} ry={r2(ry + 2.1)} fill={ledGlow} opacity="0.22" />
        <ellipse cx={cx} cy={cy} rx={r2(rx + 0.9)} ry={r2(ry + 0.9)} fill={ledMid} opacity="0.48" />
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={ledCore} />
        <ellipse cx={r2(cx - rx * 0.25)} cy={r2(cy - ry * 0.28)} rx={r2(rx * 0.36)} ry={r2(ry * 0.3)} fill="#ffffff" opacity="0.92" />
      </g>
    );
  };

  /** Faceted Cyber-Sumer diamond-oval glowing optic (for `noble`). */
  const ledDiamondEye = (cx: number, cy: number, rx: number, ry: number) => {
    const pts = (dx: number, dy: number) =>
      `${cx},${r2(cy - dy)} ${r2(cx + dx)},${cy} ${cx},${r2(cy + dy)} ${r2(cx - dx)},${cy}`;
    return (
      <g>
        <polygon points={pts(rx + 2.1, ry + 1.8)} fill={ledGlow} opacity="0.22" />
        <polygon points={pts(rx + 0.9, ry + 0.8)} fill={ledMid} opacity="0.52" />
        <polygon points={pts(rx, ry)} fill={ledCore} />
        <circle cx={r2(cx - rx * 0.22)} cy={r2(cy - ry * 0.22)} r="0.95" fill="#ffffff" />
      </g>
    );
  };

  const renderDigitalVisor = () => {
    const LX = 83.4;
    const RX = 98.4;
    const EY = 40.8;

    let exprSvg;
    switch (expression) {
      case "serene":
        exprSvg = (
          <g>
            {ledPillEye(LX, EY, 3.1, 4.1)}
            {ledPillEye(RX, EY, 2.9, 4.1)}
            {ledPath("M87.4 49.6 Q91 52.4 94.8 49.6", 1.7)}
          </g>
        );
        break;
      case "focused":
        exprSvg = (
          <g>
            {/* Symmetrical confident angled visor optics with balanced multi-layer OLED glow */}
            <path d="M79.2 38.2 L87.4 40.3 C87.2 43.9 84.8 45.3 82.6 44.8 C80.2 44.3 78.8 41.4 79.2 38.2 Z" fill={ledGlow} opacity="0.28" stroke={ledGlow} stroke-width="2.4" stroke-linejoin="round" />
            <path d="M102.4 38.2 L94.2 40.3 C94.4 43.9 96.8 45.3 99 44.8 C101.4 44.3 102.8 41.4 102.4 38.2 Z" fill={ledGlow} opacity="0.28" stroke={ledGlow} stroke-width="2.4" stroke-linejoin="round" />
            <path d="M79.6 38.6 L87 40.5 C86.8 43.5 84.8 44.7 82.8 44.3 C80.8 43.9 79.4 41.4 79.6 38.6 Z" fill={ledMid} opacity="0.65" />
            <path d="M102 38.6 L94.6 40.5 C94.8 43.5 96.8 44.7 98.8 44.3 C100.8 43.9 102.2 41.4 102 38.6 Z" fill={ledMid} opacity="0.65" />
            <path d="M80.1 39.2 L86.4 40.8 C86.2 43 84.6 44 83 43.7 C81.4 43.4 80 41.4 80.1 39.2 Z" fill={ledCore} />
            <path d="M101.5 39.2 L95.2 40.8 C95.4 43 97 44 98.6 43.7 C100.2 43.4 101.6 41.4 101.5 39.2 Z" fill={ledCore} />
            {/* Minimal analytical bar + telemetry pips */}
            {ledPath("M88 50.4 L94 50.4", 1.6)}
            <circle cx="80.2" cy="48.2" r="0.95" fill={ledGlow} opacity="0.85" />
            <circle cx="101.6" cy="48.2" r="0.95" fill={ledGlow} opacity="0.85" />
          </g>
        );
        break;
      case "cheerful":
        exprSvg = (
          <g>
            {ledPath(`M${LX - 3.6} ${EY + 1.4} Q${LX} ${EY - 4.6} ${LX + 3.6} ${EY + 1.4}`, 2.1)}
            {ledPath(`M${RX - 3.4} ${EY + 1.4} Q${RX} ${EY - 4.6} ${RX + 3.4} ${EY + 1.4}`, 2.1)}
            {ledPath("M86.6 48.6 Q91 53.6 95.4 48.6", 1.9)}
            {/* Warm digital cheek blush pips */}
            <ellipse cx="79.2" cy="46.4" rx="2" ry="1.1" fill="#fb7185" opacity="0.55" />
            <ellipse cx="102.4" cy="46.4" rx="2" ry="1.1" fill="#fb7185" opacity="0.55" />
          </g>
        );
        break;
      case "clever":
        exprSvg = (
          <g>
            {ledPillEye(LX, EY, 3.1, 4.1)}
            {/* Playfully raised curved digital right eye */}
            {ledPath(`M${RX - 3.4} ${EY + 0.4} Q${RX} ${EY - 3.4} ${RX + 3.4} ${EY + 0.8}`, 2)}
            {/* Clever asymmetric digital smirk */}
            {ledPath("M87.4 50.6 Q91.8 52.2 95.6 48.8", 1.75)}
            <circle cx="101.4" cy="45.8" r="0.95" fill={ledCore} opacity="0.78" />
          </g>
        );
        break;
      case "noble":
        exprSvg = (
          <g>
            {ledDiamondEye(LX, EY, 3.6, 3.3)}
            {ledDiamondEye(RX, EY, 3.4, 3.3)}
            {/* Composed Sumerian golden horizontal bar */}
            {ledPath("M87.4 50.2 Q91 51.6 94.6 50.2", 1.65)}
            <circle cx="91" cy="34.2" r="1.1" fill={goldHi} opacity="0.88" />
          </g>
        );
        break;
      case "mischievous":
        exprSvg = (
          <g>
            {ledPillEye(LX, EY, 3.2, 4.2, -5)}
            {/* Sleek winking digital chevron `>` */}
            {ledPath(`M${RX - 3} ${EY - 2.4} L${RX + 2.4} ${EY + 0.2} L${RX - 2.8} ${EY + 2.8}`, 1.95)}
            {ledPath("M86.8 49.4 Q91.2 53.6 96 48.8", 1.8)}
          </g>
        );
        break;
      case "asleep":
      default:
        exprSvg = (
          <g>
            {ledPath(`M${LX - 3.4} ${EY + 0.4} Q${LX} ${EY + 4.4} ${LX + 3.4} ${EY + 0.4}`, 1.7, true)}
            {ledPath(`M${RX - 3.2} ${EY + 0.4} Q${RX} ${EY + 4.4} ${RX + 3.2} ${EY + 0.4}`, 1.7, true)}
            <circle cx="91" cy="50.4" r="1.25" fill={ledGlow} opacity="0.65" />
            {/* Tiny subtle digital standby `z` inside top-right visor */}
            <path d="M100.4 33 L103.6 33 L100.4 36.2 L103.6 36.2" fill="none" stroke={ledGlow} stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" opacity="0.6" />
          </g>
        );
        break;
    }

    return (
      <g>
        {/* Recessed chamfered bezel rim around visor (gives true inlaid depth inside the 3D shell) */}
        <path d={VISOR_PATH} fill="none" stroke={bodyDeep} stroke-width="2.4" stroke-opacity="0.72" />
        {/* Curved smoked-obsidian glass screen */}
        <path d={VISOR_PATH} fill={url("vs")} />
        {/* Soft ambient OLED bounce glow onto the inner glass */}
        <ellipse cx="90.8" cy="43.5" rx="14.5" ry="11.5" fill={url("vg")} />
        {/* Crisp luminous OLED digital expression */}
        {exprSvg}
        {/* Sleek Apple-glass diagonal specular reflection sweeping upper-left of curved visor */}
        <path
          d="M75.5 39 C75.8 31.6 82.4 27.6 91 27.6 C95.6 27.6 99.6 29 102.6 31.6 C94 31.4 84 35.2 76.2 42.6 C75.6 41.4 75.4 40.2 75.5 39 Z"
          fill={url("vr")}
        />
        {/* Crisp lower-right glass rim catchlight */}
        <path
          d="M84 56.6 C93 58 102.6 54.4 106 46.5"
          fill="none"
          stroke="#ffffff"
          stroke-opacity="0.22"
          stroke-width="0.95"
          stroke-linecap="round"
        />
        {/* Fine bright outer edge highlight on lower-right bezel */}
        <path
          d="M78 55.6 C86 59.6 98 59.2 105.6 51"
          fill="none"
          stroke={bodySpec}
          stroke-opacity="0.45"
          stroke-width="0.85"
          stroke-linecap="round"
        />
      </g>
    );
  };

  // ---------------------------------------------------------------------------------------------
  // Volumetric 3D Headgear (each hugs the curved 3D robot crown)
  // ---------------------------------------------------------------------------------------------
  const renderHeadgearBack = () =>
    outfit.headgear === "hood" ? (
      <g>
        {/* Outer 3D draped hood silhouette */}
        <path d="M64 47 C61 23 74 7.5 90 7.5 C106 7.5 119 23 116 47 C114 60 108 69 101 74 L79 74 C72 69 66 60 64 47 Z" fill={url("gd")} />
        {/* Dark shadowed interior hood cavity framing the glowing visor */}
        <path d="M67.5 47 C66.5 26 77 12.5 90 12.5 C103 12.5 113.5 26 112.5 47 C111 58 106 66 99 71 L81 71 C74 66 69 58 67.5 47 Z" fill={url("gi")} />
      </g>
    ) : null;

  const renderHeadgear = () => {
    switch (outfit.headgear) {
      case "hood":
        return (
          <g>
            {/* Sculpted 3D overhanging rolled cowl rim */}
            <path d="M67 46 C66 22 77.5 10.5 90 10.5 C102.5 10.5 114 22 113 46 C110 29.5 101.8 20.5 90 20.5 C78.2 20.5 70 29.5 67 46 Z" fill={url("gd")} />
            <path d="M67.6 45 C70.4 29.8 78.4 21 90 21 C101.6 21 109.6 29.8 112.4 45" fill="none" stroke={url("au")} stroke-width="1.5" />
            <path d="M73.5 18 C79 13.8 84.5 12.5 90 12.5 M105 18.5 C108.5 22.5 110.2 27 111 31" fill="none" stroke="#ffffff" stroke-opacity="0.3" stroke-width="1.3" stroke-linecap="round" />
          </g>
        );
      case "beret":
        return (
          <g>
            {/* Curved 3D head-hugging band */}
            <path d="M70 26.5 C79 22.5 101 21 110 24 L110.2 28 C101 25.2 79 26.6 70.2 30.6 Z" fill={trimSh} />
            {/* Volumetric sculpted beret crown */}
            <ellipse cx="89" cy="18.5" rx="23.5" ry="9" transform="rotate(-9 89 18.5)" fill={url("tr")} />
            <ellipse cx="89" cy="18.5" rx="23.5" ry="9" transform="rotate(-9 89 18.5)" fill={url("ao")} />
            <path d="M69.5 21.8 C78 16 96 12.5 109 14.5" fill="none" stroke="#ffffff" stroke-opacity="0.38" stroke-width="1.5" stroke-linecap="round" />
            <path d="M88.5 10.2 L89.8 6.8" stroke={trimSh} stroke-width="2.2" stroke-linecap="round" />
            {/* 3D Quill & gold clasp */}
            <path d="M103 20.5 C109.5 11.5 116 6.5 120 4.5 C115.8 9.8 111.5 15.8 104.8 22.2 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.55" />
            <circle cx="103.4" cy="21.6" r="2.2" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
          </g>
        );
      case "mason_cap":
        return (
          <g>
            {/* 3D Fluted dome */}
            <path d="M70.5 28 C70 14 79 7.5 90 7.5 C101 7.5 110 14 109.5 28 Z" fill={url("cl")} />
            <path d="M70.5 28 C70 14 79 7.5 90 7.5 C101 7.5 110 14 109.5 28 Z" fill={url("ao")} />
            <path
              d="M77 27 C76.5 19.5 79.5 12.5 83.5 9.6 M84 27.2 C84 19 85.8 12 88 8.2 M90 27.4 L90 7.6 M96 27.2 C96 19 94.2 12 92 8.2 M103 27 C103.5 19.5 100.5 12.5 96.5 9.6"
              fill="none"
              stroke={clothDeep}
              stroke-opacity="0.42"
              stroke-width="0.9"
            />
            <path d="M75 18 C77.5 12.5 81.5 10 86 9" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.3" stroke-linecap="round" />
            {/* Thick 3D rolled trim band with gold studs */}
            <path d="M69.2 25.8 Q90 21.6 110.8 25.8 L110.8 30.2 Q90 26.2 69.2 30.2 Z" fill={url("tr")} />
            {[76, 83, 90, 97, 104].map((x) => (
              <circle key={x} cx={x} cy={r2(28 - 3.6 * (1 - ((x - 90) / 20) ** 2) * 0.55)} r="1.05" fill={goldHi} />
            ))}
          </g>
        );
      case "scribe_cap":
        return (
          <g>
            {/* 3D Sculpted obsidian-felt scholar cap */}
            <path d="M69.5 28.5 C69 13.5 79 6.8 90 6.8 C101 6.8 111 13.5 110.5 28.5 Z" fill={url("fe")} />
            <path d="M74.5 19.5 C78 12.5 83.5 9.6 90 9.2" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1.4" stroke-linecap="round" />
            {/* Curved 3D hammered-gold cuneiform brow band */}
            <path d="M69 25.6 Q90 21.4 111 25.6 L110.8 30 Q90 26 69.2 30 Z" fill={url("au")} />
            <path d="M74 27.3 l1.6 0.6 l-1.6 0.6 M79 26.6 l1.6 0.6 l-1.6 0.6 M99.5 26.6 l1.6 0.6 l-1.6 0.6 M104.5 27.3 l1.6 0.6 l-1.6 0.6" fill="none" stroke={goldSh} stroke-width="0.55" />
            {/* Faceted glowing lapis crystal centerpiece */}
            <polygon points="90,14.5 93.8,19.5 90,24.5 86.2,19.5" fill="#1d4ed8" stroke={goldHi} stroke-width="0.7" />
            <polygon points="90,15.8 91.8,18.8 90,19.6 88.2,18.8" fill="#93c5fd" opacity="0.92" />
          </g>
        );
      case "merchant_hat":
        return (
          <g>
            {/* Volumetric 3D layered folded turban */}
            <path d="M68 29.5 C65 14 77 4.5 90 4.5 C103 4.5 115 14 112 29.5 Q90 24.2 68 29.5 Z" fill={url("tr")} />
            <path d="M68 29.5 C65 14 77 4.5 90 4.5 C103 4.5 115 14 112 29.5 Q90 24.2 68 29.5 Z" fill={url("ao")} />
            {/* Overlapping 3D wrapped cloth folds */}
            <path d="M69 24.5 C79 15 96 10 110 14.5 M68.5 18.8 C81 9 98 7 107 10 M72 27.6 C83 20 100 17 111.5 21.5" fill="none" stroke={trimSh} stroke-opacity="0.58" stroke-width="1.15" />
            <path d="M70.5 23 C80 14 96 9.2 108.8 13.5 M70 17.4 C81.5 8.2 97 6.5 105.5 9" fill="none" stroke="#ffffff" stroke-opacity="0.34" stroke-width="0.95" />
            {/* Braided gold & guild cord band */}
            {Array.from({ length: 9 }, (_, i) => {
              const x = 70 + i * 5;
              const t = (x - 68) / 44;
              const y = 28.8 - 10.5 * t * (1 - t);
              return <ellipse key={i} cx={x} cy={r2(y)} rx="2.9" ry="1.8" transform={`rotate(-28 ${x} ${r2(y)})`} fill={i % 2 === 0 ? gold : guild} />;
            })}
            {/* Jeweled plume clasp */}
            <path d="M97.5 14.5 C100 6.5 104.5 2 110 1 C107 5.6 103.4 10 99.4 15.8 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.55" />
            <circle cx="98" cy="17" r="2.9" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
            <circle cx="98" cy="17" r="1.45" fill="#be123c" />
          </g>
        );
      case "kettle_helm":
        return (
          <g>
            {/* Sculpted 3D bronze cheek guards */}
            <path d="M68.2 29.5 L67.6 43 C69.4 45.4 71.8 45.4 73 43 L72.4 28.5 Z" fill={url("br")} />
            <path d="M111.8 29.5 L112.4 42.5 C110.8 44.8 108.8 44.8 107.8 42.5 L108.2 28.5 Z" fill={url("br")} />
            {/* Gleaming 3D fluted Mesopotamian bronze helmet dome */}
            <path d="M68.2 31.5 C67.6 13.5 78 5.5 90 5.5 C102 5.5 112.4 13.5 111.8 31.5 C105.5 27.2 98 25.6 90 25.6 C82 25.6 74.5 27.2 68.2 31.5 Z" fill={url("br")} />
            {/* Embossed wave crests */}
            <path
              d="M73.5 22 Q78 18.8 82.5 21 Q87 23.2 91.5 21 Q96 18.8 100.5 21 Q104 22.6 107 21.6 M76 16 Q80 13.4 84 15.2 Q88 17 92 15.2 Q96 13.4 100 15.2 Q103 16.5 105 15.6"
              fill="none"
              stroke="#5b2a0a"
              stroke-opacity="0.55"
              stroke-width="0.8"
            />
            <ellipse cx="90" cy="6.8" rx="5.2" ry="2.8" fill={url("br")} />
            {/* Beveled gold brow rim & rivets */}
            <path d="M68.4 31 C74.5 26.2 82.5 24.8 90 24.8 C97.5 24.8 105.5 26.2 111.6 31" fill="none" stroke={goldHi} stroke-opacity="0.9" stroke-width="1.2" />
            <circle cx="74.5" cy="28" r="0.95" fill={goldHi} />
            <circle cx="105.5" cy="28" r="0.95" fill={goldHi} />
            <ellipse cx="80.2" cy="13" rx="4.8" ry="2.2" transform="rotate(-30 80.2 13)" fill="#ffffff" opacity="0.46" />
          </g>
        );
      case "toque":
        return (
          <g>
            {/* Volumetric 3D puffed baker's toque */}
            <path d="M73 28.5 C67.5 19.5 68.5 7 78.5 7.5 C81 2 86.5 0.8 90 0.8 C93.5 0.8 99 2 101.5 7.5 C111.5 7 112.5 19.5 107 28.5 Z" fill={url("wh")} />
            <path d="M73 28.5 C67.5 19.5 68.5 7 78.5 7.5 C81 2 86.5 0.8 90 0.8 C93.5 0.8 99 2 101.5 7.5 C111.5 7 112.5 19.5 107 28.5 Z" fill={url("ao")} />
            <path d="M80 27.5 C78 19.5 78 12.5 80 8 M86.8 28 C85.8 19.5 86.2 10.5 88 4.2 M93.2 28 C94.2 19.5 93.8 10.5 92 4.2 M100 27.5 C102 19.5 102 12.5 100 8" fill="none" stroke="#94a3b8" stroke-opacity="0.65" stroke-width="0.9" />
            <path d="M71.5 25 Q90 21.6 108.5 25 L108.5 29.8 Q90 26.4 71.5 29.8 Z" fill={url("wh")} stroke="#cbd5e1" stroke-width="0.55" />
            <path d="M85.5 25.8 l1.3 -1.5 l1.3 1.5 M89.8 25.3 l1.3 -1.5 l1.3 1.5 M94.1 25.8 l1.3 -1.5 l1.3 1.5" fill="none" stroke="#ca8a04" stroke-width="0.65" />
          </g>
        );
      case "olive_wreath": {
        const bandY = (x: number) => {
          const t = (x - 69.5) / 41;
          return 27.5 - 13.5 * t * (1 - t);
        };
        const leafXs = [72, 76.5, 81.5, 86.5, 93.5, 98.5, 103.5, 108];
        return (
          <g>
            <path d="M70 28.4 Q90 21.8 110 28.4" fill="none" stroke="#050812" stroke-opacity="0.34" stroke-width="3.4" stroke-linecap="round" />
            <path d="M70 27.2 Q90 20.6 110 27.2" fill="none" stroke="#657a3a" stroke-width="2.4" stroke-linecap="round" />
            {leafXs.map((x, i) => {
              const y = bandY(x);
              const ang = x < 90 ? -42 + i * 7 : 18 + (i - 4) * 7;
              return (
                <g key={x}>
                  <ellipse cx={x} cy={r2(y - 2)} rx="3.8" ry="1.6" transform={`rotate(${ang} ${x} ${r2(y - 2)})`} fill={i % 2 === 0 ? "#4d7c3f" : url("au")} stroke="#1e3a1e" stroke-width="0.35" />
                  <ellipse cx={x} cy={r2(y + 0.8)} rx="2.9" ry="1.2" transform={`rotate(${ang + 22} ${x} ${r2(y + 0.8)})`} fill="#739c4c" stroke="#1e3a1e" stroke-width="0.3" />
                </g>
              );
            })}
            {/* Center jeweled wine-ruby & gold grape clasp */}
            <circle cx="90" cy="20.6" r="3.4" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
            <circle cx="90" cy="20.6" r="1.7" fill="#881337" />
            <circle cx="89.3" cy="19.9" r="0.6" fill="#ffffff" />
          </g>
        );
      }
      case "circlet": {
        const bandY = (x: number) => {
          const t = (x - 70.5) / 39;
          return 27.5 - 12.8 * t * (1 - t);
        };
        const leaves = [74.5, 79.5, 84.5, 95.5, 100.5, 105.5].map((x, i) => {
          const y = bandY(x);
          const ang = x < 90 ? -38 + i * 6 : 20 + (i - 3) * 6;
          return <ellipse key={x} cx={x} cy={r2(y - 1.8)} rx="3.2" ry="1.35" transform={`rotate(${ang} ${x} ${r2(y - 1.8)})`} fill={url("au")} stroke={goldSh} stroke-width="0.35" />;
        });
        const rays = Array.from({ length: 9 }, (_, i) => {
          const a = (-170 + i * 20) * (Math.PI / 180);
          const cx = 90;
          const cy = 19.4;
          const p1 = `${r2(cx + Math.cos(a - 0.12) * 4)},${r2(cy + Math.sin(a - 0.12) * 4)}`;
          const p2 = `${r2(cx + Math.cos(a) * 8)},${r2(cy + Math.sin(a) * 8)}`;
          const p3 = `${r2(cx + Math.cos(a + 0.12) * 4)},${r2(cy + Math.sin(a + 0.12) * 4)}`;
          return <polygon key={i} points={`${p1} ${p2} ${p3}`} fill={url("au")} />;
        });
        return (
          <g>
            {/* Subtle recessed shadow beneath gold diadem */}
            <path d="M70.5 28.6 Q90 22.2 109.5 28.6" fill="none" stroke="#050812" stroke-opacity="0.36" stroke-width="3.6" stroke-linecap="round" />
            {rays}
            <path d="M70.5 27.5 Q90 21 109.5 27.5" fill="none" stroke={goldSh} stroke-width="3.8" stroke-linecap="round" />
            <path d="M70.5 27.5 Q90 21 109.5 27.5" fill="none" stroke={url("au")} stroke-width="2.8" stroke-linecap="round" />
            <path d="M72 26.6 Q90 20.6 108 26.6" fill="none" stroke={goldHi} stroke-width="0.8" stroke-linecap="round" />
            {leaves}
            <circle cx="90" cy="19.4" r="3.8" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
            <circle cx="90" cy="19.4" r="1.95" fill="#1d4ed8" />
            <circle cx="89.3" cy="18.7" r="0.65" fill="#ffffff" />
          </g>
        );
      }
    }
  };

  // ---------------------------------------------------------------------------------------------
  // 3D Craft Props (held naturally in the smooth right hand)
  // ---------------------------------------------------------------------------------------------
  const renderProp = () => {
    const at = (rot: number) => `translate(${HAND_R.x} ${HAND_R.y}) rotate(${rot})`;
    switch (outfit.prop) {
      case "hammer":
        return (
          <g transform={at(-14)}>
            <rect x="-2" y="-31" width="4" height="45" rx="2" fill={url("wd")} />
            <rect x="-10.5" y="-41" width="21" height="11.5" rx="2.8" fill={url("br")} stroke={goldSh} stroke-width="0.65" />
            <rect x="-2.8" y="-31" width="5.6" height="2.8" rx="0.9" fill={url("au")} />
            <path d="M-7.5 -38 L7.5 -38" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1" stroke-linecap="round" />
          </g>
        );
      case "saw": {
        let teeth = "M-1.6 -6";
        for (let y = -6; y > -40; y -= 3) teeth += ` L-3.6 ${y - 1.5} L-1.4 ${y - 3}`;
        return (
          <g transform={at(18)}>
            <path d="M-1.6 -6 L3.8 -6 L6.8 -42.5 L0.6 -41.5 Z" fill={url("st")} />
            <path d={teeth} fill="none" stroke="#64748b" stroke-width="0.75" stroke-linejoin="round" />
            <path d="M1.8 -9 L3.8 -38" stroke="#ffffff" stroke-opacity="0.7" stroke-width="0.9" />
            <rect x="-4.5" y="-8" width="9.2" height="13.5" rx="3.4" fill={url("wd")} />
            <ellipse cx="0.2" cy="-3.2" rx="1.7" ry="2.5" fill="#3b1d08" />
          </g>
        );
      }
      case "scroll":
        return (
          <g transform={at(-8)}>
            {/* Luminous cyber-lapis scribe stylus + 3D beveled clay cuneiform tablet */}
            <path d="M-5.2 10 L-8.2 -22 L-6 -22.2 L-3.4 10 Z" fill={url("st")} />
            <circle cx="-7.1" cy="-23.6" r="3.2" fill="#38bdf8" opacity="0.32" />
            <circle cx="-7.1" cy="-23.6" r="1.4" fill="#e0f2fe" />
            <rect x="-1.5" y="-18.5" width="16.5" height="21.5" rx="3.8" fill={url("cy")} stroke="#7c2d12" stroke-width="0.55" />
            <path
              d="M1.5 -14.2 l1.6 0.7 l-1.6 0.7 Z M5.2 -14.2 l1.6 0.7 l-1.6 0.7 Z M8.8 -14.2 l1.6 0.7 l-1.6 0.7 Z M1.5 -9.8 l1.6 0.7 l-1.6 0.7 Z M5.2 -9.8 l1.6 0.7 l-1.6 0.7 Z M10.2 -9.8 l1.6 0.7 l-1.6 0.7 Z M1.5 -5.4 l1.6 0.7 l-1.6 0.7 Z M6.6 -5.4 l1.6 0.7 l-1.6 0.7 Z"
              fill="#5b2008"
              opacity="0.88"
            />
            <path d="M0.8 -17 L0.8 0.8" stroke="#ffffff" stroke-opacity="0.4" stroke-width="0.9" stroke-linecap="round" />
          </g>
        );
      case "satchel":
        return (
          <g transform={at(0)}>
            <path d="M-1 2 L-2.6 13" stroke={leatherDeep} stroke-width="1.8" stroke-linecap="round" />
            <path d="M-11.5 12 L9.5 12 C10.6 20 10.6 26.5 8.4 30.8 L-10.4 30.8 C-12.6 26.5 -12.6 20 -11.5 12 Z" fill={url("le")} />
            <path d="M-12 12 L10 12 L8.6 20.8 Q-1 23.8 -10.6 20.8 Z" fill={leatherSh} opacity="0.85" />
            <path d="M-10 14 L8.4 14 M-9.6 28.6 L7.4 28.6" stroke="#fde68a" stroke-width="0.55" stroke-dasharray="1.3 1" opacity="0.85" />
            <circle cx="-1" cy="21" r="2" fill={url("au")} stroke={goldSh} stroke-width="0.45" />
          </g>
        );
      case "sheaf": {
        const tips = [[-5.2, -28.5], [-2.5, -31.5], [0.6, -32.5], [3.5, -30.5], [6.2, -27]] as const;
        return (
          <g transform={at(10)}>
            {tips.map(([x, y], i) => (
              <path key={`s${i}`} d={`M${r2(x * 0.15)} 16 L${x} ${y}`} stroke="#ca8a04" stroke-width="1.2" stroke-linecap="round" />
            ))}
            {tips.map(([x, y], i) => (
              <ellipse key={`e${i}`} cx={x} cy={y - 3} rx="1.85" ry="4.6" transform={`rotate(${x * 2.6} ${x} ${y - 3})`} fill={url("au")} />
            ))}
            <rect x="-4.4" y="-12" width="8.8" height="3.2" rx="1.1" fill="#b91c1c" />
          </g>
        );
      }
      case "trowel":
        return (
          <g transform={at(16)}>
            <rect x="-2.1" y="-7.5" width="4.2" height="14" rx="2.1" fill={url("wd")} />
            <path d="M0 6.5 L1.6 12.2" stroke="#94a3b8" stroke-width="1.6" stroke-linecap="round" />
            <polygon points="1.6,11 10.8,17.2 2.2,36.5 -6.8,17.2" fill={url("st")} stroke="#475569" stroke-width="0.55" />
            <path d="M1.8 13 L2.2 33.5" stroke="#ffffff" stroke-opacity="0.65" stroke-width="0.8" />
          </g>
        );
      case "shuttle":
        return (
          <g transform={at(-18)}>
            <path d="M-17.5 0 C-10 -5.5 10 -5.5 17.5 0 C10 5.5 -10 5.5 -17.5 0 Z" fill={url("wd")} />
            <ellipse cx="0" cy="0" rx="7.2" ry="2" fill="#3b1d08" />
            <rect x="-4.8" y="-1.5" width="9.6" height="3" rx="1.3" fill={trim} />
            <path d="M17.5 0 C22.5 6 19.5 14.5 25.5 21.5" fill="none" stroke={trim} stroke-width="0.9" />
            <path d="M-13.5 -1.7 C-6 -4.2 6 -4.2 13.5 -1.7" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="0.75" />
          </g>
        );
      case "astrolabe":
        return (
          <g transform={at(-10)}>
            {/* Finely crafted Mesopotamian brass astrolabe with glowing lapis core */}
            <rect x="-1.6" y="-2" width="3.2" height="14" rx="1.4" fill={url("au")} />
            <circle cx="0" cy="-16" r="13.5" fill="none" stroke={goldSh} stroke-width="3.1" />
            <circle cx="0" cy="-16" r="13.5" fill="none" stroke={url("au")} stroke-width="2" />
            <ellipse cx="0" cy="-16" rx="11.5" ry="5.5" transform="rotate(-24 0 -16)" fill="none" stroke={goldHi} stroke-width="1.2" />
            <ellipse cx="0" cy="-16" rx="5.5" ry="11.5" transform="rotate(18 0 -16)" fill="none" stroke={url("au")} stroke-width="1.1" />
            <circle cx="0" cy="-16" r="3.8" fill="#1d4ed8" stroke={goldHi} stroke-width="0.7" />
            <circle cx="-1" cy="-17" r="1.2" fill="#93c5fd" />
            <circle cx="0" cy="-30.8" r="2.1" fill="none" stroke={url("au")} stroke-width="1.2" />
          </g>
        );
      case "scales":
        return (
          <g transform={at(0)}>
            {/* Merchant brass balance scales with hanging bronze weighing pans */}
            <rect x="-1.5" y="-26" width="3" height="36" rx="1.2" fill={url("au")} />
            <rect x="-15" y="-25.5" width="30" height="2.4" rx="1" fill={url("au")} stroke={goldSh} stroke-width="0.4" />
            <circle cx="0" cy="-24.3" r="2.4" fill={url("au")} stroke={goldSh} stroke-width="0.4" />
            <path d="M-13.5 -23 L-17.5 -9 M-13.5 -23 L-9.5 -9 M13.5 -23 L9.5 -9 M13.5 -23 L17.5 -9" stroke={goldHi} stroke-width="0.7" />
            <path d="M-18.5 -9 Q-13.5 -3.5 -8.5 -9 Z" fill={url("br")} stroke={goldSh} stroke-width="0.45" />
            <path d="M8.5 -9 Q13.5 -3.5 18.5 -9 Z" fill={url("br")} stroke={goldSh} stroke-width="0.45" />
          </g>
        );
      case "compass":
        return (
          <g transform={at(12)}>
            {/* Grand Architect's brass drafting compass / dividers */}
            <path d="M0 -24 L-9 18 L-6.2 18 L0 -16 L6.2 18 L9 18 Z" fill={url("au")} stroke={goldSh} stroke-width="0.5" />
            <path d="M-6 -2 Q0 2 6 -2" fill="none" stroke={goldHi} stroke-width="1.2" />
            <circle cx="0" cy="-24" r="3.4" fill={url("br")} stroke={goldHi} stroke-width="0.6" />
            <circle cx="0" cy="-24" r="1.2" fill="#1d4ed8" />
          </g>
        );
      case "goblet":
        return (
          <g transform={at(4)}>
            <path d="M-3 4 C-7.8 4 -8.6 9.2 -7 11.8 M3 4 C7.8 4 8.6 9.2 7 11.8" fill="none" stroke="#9a3412" stroke-width="1.6" stroke-linecap="round" />
            <path d="M-2.8 2 L2.8 2 L3 8 C8.8 10 10.4 16 9.4 22.5 C8.4 29.5 3.2 34.5 0 38.5 C-3.2 34.5 -8.4 29.5 -9.4 22.5 C-10.4 16 -8.8 10 -3 8 Z" fill={url("cy")} />
            <path d="M-9.4 19.2 Q0 22 9.4 19.2 L9.4 22.8 Q0 25.6 -9.4 22.8 Z" fill="#1c1917" opacity="0.88" />
            <path d="M-7.2 21.2 q1.2 -1 2.4 0 q1.2 1 2.4 0 q1.2 -1 2.4 0 q1.2 1 2.4 0 q1.2 -1 2.4 0" fill="none" stroke={gold} stroke-width="0.55" />
            <ellipse cx="0" cy="2" rx="3.8" ry="1.3" fill="#9a3412" />
            <path d="M-6.4 13 C-7.4 18 -7 25 -3.6 31.5" fill="none" stroke="#ffffff" stroke-opacity="0.42" stroke-width="1.15" stroke-linecap="round" />
          </g>
        );
    }
  };

  // ---------------------------------------------------------------------------------------------
  // Shared Upper-Body & Head Assembly (exact same robot character in both full-body and headshot!)
  // ---------------------------------------------------------------------------------------------
  const isCloak = outfit.hasCape || outfit.attire === "cloak";
  const beltOverAttire = outfit.attire === "tabard" || outfit.attire === "brocade_coat";

  const renderRankCrest = (cx: number, cy: number, scale = 1) => {
    if (!rank || rank > 3) return null;
    const fill = rank === 1 ? "#fbbf24" : rank === 2 ? "#e2e8f0" : "#d97706";
    const stroke = rank === 1 ? "#78350f" : rank === 2 ? "#475569" : "#5b2a0a";
    return (
      <g transform={`translate(${cx} ${cy}) scale(${scale})`}>
        <path d="M-7 3 L-9 -4 L-3.5 -0.5 L0 -6 L3.5 -0.5 L9 -4 L7 3 Z" fill={fill} stroke={stroke} stroke-width="0.8" stroke-linejoin="round" />
        <circle cx="0" cy="-6.8" r="1.2" fill="#ffffff" opacity="0.85" />
      </g>
    );
  };

  const renderUpperBody = () => (
    <g>
      {renderTorsoAndArms()}
      {renderTunic()}
      {!beltOverAttire && renderBelt()}
      {renderAttire()}
      {beltOverAttire && renderBelt()}
      {renderHeadgearBack()}
      {renderNeck()}
      {renderTorque()}
      {renderArmLeft()}
      {renderArmRight()}
      {renderShoulderMantel()}
      {isCloak && renderCloakFront()}
    </g>
  );

  const renderHeadBlock = () => (
    <g>
      {renderRobotHead()}
      {renderDigitalVisor()}
      {renderHeadgear()}
    </g>
  );

  // ---------------------------------------------------------------------------------------------
  // HEADSHOT-ONLY AVATAR (`variant="avatar"`) — tight shoulders-up portrait inside circular medallion
  // ---------------------------------------------------------------------------------------------
  if (isAvatar) {
    return (
      <svg
        viewBox="48 4 84 84"
        width={size}
        height={size}
        class={`eridu-mannequin-svg is-avatar${selected ? " is-selected" : ""}${!awake ? " is-asleep" : ""} ${className}`}
        aria-hidden="true"
      >
        {defs}
        {/* Obsidian-glass circular medallion background */}
        <circle cx="90" cy="46" r="42" fill={url("md")} />
        <g clip-path={url("clip")}>
          {/* Soft colored rim-aura glow behind shoulders */}
          <ellipse cx="90" cy="86" rx="44" ry="34" fill={url("gl")} />
          {isCloak && <path d="M60 74 C52 90 48 110 46 130 L134 130 C132 110 128 90 120 74 Z" fill={url("gd")} />}
          {renderUpperBody()}
          {renderHeadBlock()}
          {/* Subtle glass medallion sheen */}
          <path d="M55 31 C60 15 74 7 90 6 C79 11 69 19 62 35 Z" fill="#ffffff" opacity="0.08" />
        </g>
        {/* Burnished gold outer bezel + color-identity inner ring */}
        <circle cx="90" cy="46" r="40.8" fill="none" stroke={goldSh} stroke-width="2.6" />
        <circle cx="90" cy="46" r="40.8" fill="none" stroke={gold} stroke-width="1.65" />
        <path d="M58.4 21.8 A40.8 40.8 0 0 1 111 11" fill="none" stroke={goldHi} stroke-width="0.85" stroke-linecap="round" opacity="0.92" />
        <circle cx="90" cy="46" r="38.9" fill="none" stroke={selected ? id.lightHex : id.ringHex} stroke-width={selected ? 2.4 : 1.3} opacity="0.96" />
        {renderRankCrest(90, 9.5, 0.85)}
      </svg>
    );
  }

  // ---------------------------------------------------------------------------------------------
  // FULL-BODY 3D HUMANOID ROBOT MANNEQUIN (`variant="card" | "banner"`)
  // ---------------------------------------------------------------------------------------------
  return (
    <svg
      viewBox="0 0 180 260"
      preserveAspectRatio="xMidYMax meet"
      width={size}
      height={Math.round((size * 108) / 96)}
      class={`eridu-mannequin-svg is-${variant}${selected ? " is-selected" : ""}${!awake ? " is-asleep" : ""} ${className}`}
      aria-hidden="true"
    >
      {defs}
      {/* Subtle rim-lit Cyber-Sumer studio arch backdrop on card variant */}
      {variant === "card" && (
        <g opacity="0.9">
          <ellipse cx="90" cy="118" rx="68" ry="96" fill={url("bg")} />
          <path d="M36 226 L36 92 C36 42 60 14 90 14 C120 14 144 42 144 92 L144 226" fill="none" stroke={gold} stroke-opacity="0.16" stroke-width="1.2" />
        </g>
      )}
      {selected && (
        <ellipse cx="90" cy="236" rx="64" ry="14" fill={id.baseHex} fill-opacity="0.12" stroke={goldHi} stroke-width="2.4" stroke-dasharray="7 4" />
      )}
      {renderPlinth()}
      {isCloak && renderCloakBack()}
      {renderLegs()}
      {renderUpperBody()}
      {renderProp()}
      {renderRightHand()}
      {renderHeadBlock()}
      {renderRankCrest(90, 10, 1.15)}

      {/* Quiet sleep moon pip when automated/asleep */}
      {!awake && (
        <g opacity="0.92">
          <circle cx="152" cy="26" r="12" fill="#0f172a" stroke="#fbbf24" stroke-width="1.2" />
          <text x="152" y="31" text-anchor="middle" font-size="14" font-weight="800" fill="#fde68a">☾</text>
        </g>
      )}
    </svg>
  );
}

/** Alias kept for callers that refer to the mannequin by its earlier "pawn" name. */
export const PawnMannequinAvatar = MannequinAvatarSvg;

/** Convenience: circular shoulders-up headshot of the agent's 3D robot mannequin character. */
export function MannequinHeadshot(props: Omit<MannequinAvatarProps, "variant">) {
  return <MannequinAvatarSvg {...props} variant="avatar" />;
}
