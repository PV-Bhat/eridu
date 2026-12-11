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
