/**
 * Pure, zero-JSX agent color identity & seat-number helpers shared by 3D scene/columns
 * and UI panels cleanly without pulling in any legacy mannequin renderer.
 * cleanly off the critical boot path with zero palette drift.
 */

import type { AgentDistrictData } from "./types";

export interface AgentColorIdentity {
  nickname: string;
  baseHex: string;
  lightHex: string;
  darkHex: string;
  softBg: string;
  ringHex: string;
  /** Relative public path to the 128px ceramic tile sigil (`icons/agents/agent-01.webp` .. `agent-20.webp`). */
  emblemPath: string;
}

export interface NamedColorSwatch {
  name: string;
  hex: string;
  light: string;
  dark: string;
  softBg: string;
}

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

function traitHash(h: number, salt: number): number {
  let x = (h ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/** Deterministic Mesopotamian-Mediterranean Guildmaster outfit per agent seat (pure zero-JSX). */
export function getAgentOutfit(seat: string, specialization?: string): AgentOutfit {
  const h = hashSeat(seat);
  const spec = (specialization ?? "").toLowerCase();
  const seatNum = agentSeatNumber(seat, h % 24);

  const GUILD_ARCHETYPES: readonly AgentOutfit[] = [
    { headgear: "circlet", attire: "sovereign_mantle", prop: "astrolabe", craftLabel: "Sovereign", clothHex: "#f4ede0", trimHex: "#c9922c", capeHex: "#1e3a6d", hasCape: true, hasPauldron: false },
    { headgear: "merchant_hat", attire: "brocade_coat", prop: "scales", craftLabel: "Merchant", clothHex: "#eee3cf", trimHex: "#9e3b24", capeHex: "#7c2d12", hasCape: false, hasPauldron: false },
    { headgear: "scribe_cap", attire: "stole", prop: "scroll", craftLabel: "Scribe", clothHex: "#e8eef2", trimHex: "#1d4e89", capeHex: "#1b365d", hasCape: true, hasPauldron: false },
    { headgear: "mason_cap", attire: "mason_harness", prop: "trowel", craftLabel: "Mason", clothHex: "#e9dfd1", trimHex: "#a35b2a", capeHex: "#5b4432", hasCape: false, hasPauldron: true },
    { headgear: "olive_wreath", attire: "cloak", prop: "goblet", craftLabel: "Vintner", clothHex: "#f2e9dc", trimHex: "#7f1d3a", capeHex: "#6e1d36", hasCape: true, hasPauldron: false },
    { headgear: "hood", attire: "weaver_shawl", prop: "shuttle", craftLabel: "Weaver", clothHex: "#f0e6d8", trimHex: "#0f6e6e", capeHex: "#16575c", hasCape: true, hasPauldron: false },
    { headgear: "beret", attire: "cloak", prop: "compass", craftLabel: "Architect", clothHex: "#e6eaef", trimHex: "#334e68", capeHex: "#243b53", hasCape: true, hasPauldron: true },
    { headgear: "toque", attire: "tunic", prop: "sheaf", craftLabel: "Provisioner", clothHex: "#f6f0e4", trimHex: "#b87a24", capeHex: "#4d6b3c", hasCape: false, hasPauldron: false },
    { headgear: "kettle_helm", attire: "tabard", prop: "hammer", craftLabel: "Artificer", clothHex: "#e6dfd5", trimHex: "#3f6212", capeHex: "#2f4f2f", hasCape: true, hasPauldron: true },
  ];

  const archetypeIdx = Math.abs(seatNum - 1) % GUILD_ARCHETYPES.length;
  const base = GUILD_ARCHETYPES[archetypeIdx]!;

  const ALT_CLOTHS = [base.clothHex, "#f5efe4", "#e8dfd2", "#e4ebf0", "#efe5d4", "#ebe7e0"];
  const ALT_CAPES = [base.capeHex, "#1e3a6d", "#7c2d12", "#14533b", "#581c67", "#155e68", "#74212e", "#2e4057"];
  const cycleTier = Math.floor(Math.max(0, seatNum - 1) / GUILD_ARCHETYPES.length);
  const clothHex = cycleTier === 0 ? base.clothHex : ALT_CLOTHS[traitHash(h, 7) % ALT_CLOTHS.length]!;
  const capeHex = cycleTier === 0 ? base.capeHex : ALT_CAPES[(traitHash(h, 9) % (ALT_CAPES.length - 1)) + 1]!;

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

export const COLOR_SWATCHES: readonly NamedColorSwatch[] = [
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

/** Parse agent numeric index (1-based display number) from seat id or agent.index. */
export function agentSeatNumber(seat: string, fallbackIndex = 0): number {
  const m = seat.match(/(\d+)/);
  if (m) {
    const n = Number.parseInt(m[1]!, 10);
    if (Number.isFinite(n)) {
      return n === 0 && /^S00$/i.test(seat) ? 1 : seat.startsWith("S0") || seat.startsWith("S") ? n + 1 : n;
    }
  }
  return fallbackIndex + 1;
}

/** Relative public asset path (`icons/agents/agent-01.webp` .. `agent-20.webp`) for an agent's ceramic sigil. */
export function agentEmblemPath(index = 0): string {
  const n = (Math.max(0, Math.floor(index)) % 20) + 1;
  return `icons/agents/agent-${String(n).padStart(2, "0")}.webp`;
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
    emblemPath: agentEmblemPath(idx),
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
