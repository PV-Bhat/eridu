import type { BenchLabId } from "../../bench/registry";

export type Shape = "circle" | "square" | "diamond" | "up" | "down" | "hexagon" | "cross" | "star" | "plus";

/** A model keeps its color and marker in every figure. The colors are in `bench.css`, one set for each theme. */
export interface ModelStyle {
  readonly model: string;
  readonly short: string;
  readonly key: string;
  readonly labId: BenchLabId;
  readonly shape: Shape;
  /** Drawn when the page opens. The others can be switched on. */
  readonly main: boolean;
}

export const MODELS: readonly ModelStyle[] = [
  { model: "GPT-6.2 Astra", short: "Astra 6.2", key: "astra", labId: "openai", shape: "circle", main: true },
  { model: "GPT-6.2 Sol", short: "Sol", key: "sol", labId: "openai", shape: "square", main: true },
  { model: "Gemini 4 Neon", short: "Neon", key: "neon", labId: "google", shape: "diamond", main: true },
  { model: "Gemini 4 Hydrogen", short: "Hydrogen", key: "hydrogen", labId: "google", shape: "up", main: true },
  { model: "Claude Opus 5.6", short: "Opus 5.6", key: "opus56", labId: "anthropic", shape: "hexagon", main: true },
  { model: "Gemini 4 Helium", short: "Helium", key: "helium", labId: "google", shape: "down", main: true },
  { model: "Claude Opus 5.5", short: "Opus 5.5", key: "opus55", labId: "anthropic", shape: "cross", main: true },
  { model: "GPT-6.3 Astra", short: "Astra 6.3", key: "astra63", labId: "openai", shape: "star", main: true },
  { model: "Claude Fable 5.2", short: "Fable 5.2", key: "fable", labId: "anthropic", shape: "plus", main: true },
  { model: "GPT-6.1 Terra", short: "Terra", key: "other", labId: "openai", shape: "circle", main: false },
  { model: "Inkling 2 Mini", short: "Inkling Mini", key: "other", labId: "thinkingmachines", shape: "square", main: false },
  { model: "Inkling 2 Small", short: "Inkling Small", key: "other", labId: "thinkingmachines", shape: "diamond", main: false },
];

export const LOGOS: Readonly<Record<BenchLabId, string | null>> = {
  openai: "/brand/models/openai.svg",
  google: "/brand/models/gemini-color.svg",
  anthropic: "/brand/models/claude-color.svg",
  thinkingmachines: "/brand/models/thinkingmachines.svg",
  open: null,
};

const ring = (points: number, turn: number, outer: number, inner = outer) => {
  const corners = Array.from({ length: points }, (_, i) => {
    const angle = turn + (i / points) * Math.PI * 2;
    const r = i % 2 ? inner : outer;
    return (Math.cos(angle) * r).toFixed(2) + " " + (Math.sin(angle) * r).toFixed(2);
  });
  return "M" + corners.join("L") + "Z";
};
const PLUS = "M-2.1-6H2.1V-2.1H6V2.1H2.1V6H-2.1V2.1H-6V-2.1H-2.1Z";

/** Paths around 0,0 with about the same area as a circle of radius 5. */
export const SHAPES: Readonly<Record<Shape, { readonly d: string; readonly turn?: number }>> = {
  circle: { d: "M-5 0A5 5 0 1 1 5 0A5 5 0 1 1-5 0Z" },
  square: { d: "M-4.4-4.4H4.4V4.4H-4.4Z" },
  diamond: { d: "M0-6.3L6.3 0L0 6.3L-6.3 0Z" },
  up: { d: "M0-6.4L6.2 4.6H-6.2Z" },
  down: { d: "M0 6.4L6.2-4.6H-6.2Z" },
  hexagon: { d: ring(6, 0, 5.8) },
  cross: { d: PLUS, turn: 45 },
  star: { d: ring(10, -Math.PI / 2, 7.2, 3.3) },
  plus: { d: PLUS },
};
