/**
 * Project ERiDU — Pure Geometric House Emblems (`stage/house-emblems.ts`)
 *
 * Deterministic, ZERO-TEXT geometric house crests shared identically across:
 *   - Single-SVG optically centred seat medallions (`stage/seat-medallions.ts`)
 *   - SVG emblems in `ConversationRail`, `SeatDirectory`, and legend chips
 *
 * Law: NO letters, NO initials, NO numerals, NO seat badges — ever.
 * Visual identity comes purely from:
 *   outerSilhouette × interiorCutout × radialSymmetry × borderTreatment
 * paired with `agent-palette.ts` house colors.
 *
 * Guarantee: For N <= 24 distinct seats (indices 0..23), every seat receives a
 * strictly unique (silhouette, cutout, symmetry, border) signature tuple AND a
 * unique serialized SVG geometry hash, with all outer silhouettes, cutouts, and
 * border accents optically centred and symmetric.
 */

import { getAgentColorIdentity } from "../agent-palette";

export type EmblemOuterSilhouette =
  | "circle"
  | "hexagon"
  | "diamond"
  | "octagram"
  | "squircle"
  | "shield";

export type EmblemInteriorCutout =
  | "dot"
  | "lozenge"
  | "ring"
  | "star4"
  | "bar"
  | "tri";

export type EmblemBorderTreatment = "solid" | "double" | "notched" | "beaded";

export interface HouseEmblemSpec {
  /** Seat identifier passed in (metadata only — never rendered as text). */
  seat: string;
  /** Deterministic 0-based slot index. */
  index: number;
  outerSilhouette: EmblemOuterSilhouette;
  interiorCutout: EmblemInteriorCutout;
  /** Radial symmetry fold count (3, 4, 5, 6, or 8). */
  radialSymmetry: 3 | 4 | 5 | 6 | 8;
  borderTreatment: EmblemBorderTreatment;
  /** Numeric indices matching shader/instancing lookup tables. */
  silhouetteId: number;
  cutoutId: number;
  borderId: number;
  /** Rotation offset in radians (if ever applied in SVG, must be `rotate(deg 12 12)`). */
  rotationRad: number;
  /** Palette hexes reused directly from `agent-palette.ts`. */
  baseHex: string;
  lightHex: string;
  darkHex: string;
  softBg: string;
  /** Pure SVG path `d` strings in a normalized `0 0 24 24` viewBox (center = 12,12). */
  outerPathD: string;
  innerRingPathD: string;
  cutoutPathD: string;
  borderAccentPathD: string;
  /** Compact canonical key guaranteed unique for N <= 24. */
  signatureKey: string;
}

export const EMBLEM_SILHOUETTES: readonly EmblemOuterSilhouette[] = [
  "circle",
  "hexagon",
  "diamond",
  "octagram",
  "squircle",
  "shield",
] as const;

export const EMBLEM_CUTOUTS: readonly EmblemInteriorCutout[] = [
  "dot",
  "lozenge",
  "ring",
  "star4",
  "bar",
  "tri",
] as const;

export const EMBLEM_SYMMETRIES: readonly (3 | 4 | 5 | 6 | 8)[] = [
  4, 6, 3, 8, 5,
] as const;

export const EMBLEM_BORDERS: readonly EmblemBorderTreatment[] = [
  "solid",
  "double",
  "notched",
  "beaded",
] as const;

const CX = 12;
const CY = 12;

function f(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

function regularPolygonPath(
  sides: number,
  radius: number,
  startAngleRad: number = -Math.PI * 0.5,
): string {
  let d = "";
  for (let i = 0; i < sides; i++) {
    const a = startAngleRad + (i * Math.PI * 2) / sides;
    const x = CX + Math.cos(a) * radius;
    const y = CY + Math.sin(a) * radius;
    d += `${i === 0 ? "M" : "L"}${f(x)} ${f(y)}`;
  }
  return `${d}Z`;
}

function starPolygonPath(
  points: number,
  outerR: number,
  innerR: number,
  startAngleRad: number = -Math.PI * 0.5,
): string {
  let d = "";
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = startAngleRad + (i * Math.PI * 2) / total;
    const x = CX + Math.cos(a) * r;
    const y = CY + Math.sin(a) * r;
    d += `${i === 0 ? "M" : "L"}${f(x)} ${f(y)}`;
  }
  return `${d}Z`;
}

function circlePath(radius: number): string {
  const r = f(radius);
  return `M${f(CX - radius)} ${CY}A${r} ${r} 0 1 0 ${f(CX + radius)} ${CY}A${r} ${r} 0 1 0 ${f(CX - radius)} ${CY}Z`;
}

function buildOuterPath(kind: EmblemOuterSilhouette, radius: number): string {
  switch (kind) {
    case "circle":
      return circlePath(radius);
    case "hexagon":
      return regularPolygonPath(6, radius, -Math.PI / 2);
    case "diamond":
      return regularPolygonPath(4, radius * 1.02, -Math.PI / 2);
    case "octagram":
      return starPolygonPath(8, radius * 1.03, radius * 0.78, -Math.PI / 8);
    case "squircle": {
      const k = radius * 0.9;
      const c = radius * 0.42;
      return (
        `M${f(CX - k)} ${f(CY - c)}` +
        `Q${f(CX - k)} ${f(CY - k)} ${f(CX - c)} ${f(CY - k)}` +
        `L${f(CX + c)} ${f(CY - k)}` +
        `Q${f(CX + k)} ${f(CY - k)} ${f(CX + k)} ${f(CY - c)}` +
        `L${f(CX + k)} ${f(CY + c)}` +
        `Q${f(CX + k)} ${f(CY + k)} ${f(CX + c)} ${f(CY + k)}` +
        `L${f(CX - c)} ${f(CY + k)}` +
        `Q${f(CX - k)} ${f(CY + k)} ${f(CX - k)} ${f(CY + c)}Z`
      );
    }
    case "shield": {
      const w = radius * 0.88;
      const top = CY - radius * 0.92;
      const mid = CY + radius * 0.1;
      const bot = CY + radius * 0.98;
      return (
        `M${CX} ${f(top)}` +
        `L${f(CX + w)} ${f(top + radius * 0.34)}` +
        `L${f(CX + w * 0.92)} ${f(mid)}` +
        `Q${f(CX + w * 0.56)} ${f(bot - radius * 0.2)} ${CX} ${f(bot)}` +
        `Q${f(CX - w * 0.56)} ${f(bot - radius * 0.2)} ${f(CX - w * 0.92)} ${f(mid)}` +
        `L${f(CX - w)} ${f(top + radius * 0.34)}Z`
      );
    }
  }
}

function buildCutoutPath(kind: EmblemInteriorCutout, radialSymmetry: number): string {
  switch (kind) {
    case "dot":
      return circlePath(3.0);
    case "lozenge":
      return regularPolygonPath(4, 3.8, -Math.PI / 2);
    case "ring":
      return `${circlePath(4.1)} ${circlePath(2.0)}`;
    case "star4":
      return starPolygonPath(Math.min(6, Math.max(4, radialSymmetry >= 6 ? 6 : 4)), 4.4, 1.85);
    case "bar":
      return `M${f(CX - 4.2)} ${f(CY - 1.35)}L${f(CX + 4.2)} ${f(CY - 1.35)}L${f(CX + 4.2)} ${f(CY + 1.35)}L${f(CX - 4.2)} ${f(CY + 1.35)}Z`;
    case "tri":
      return regularPolygonPath(3, 4.1, -Math.PI / 2);
  }
}

/**
 * Symmetric accent mark layout keyed to silhouette (Sprint 5 Blueprint §5.2):
 *   circle 8, hexagon 6, diamond 4, octagram 8, squircle 4, shield 4.
 * Diamond, squircle, and shield start at -45° so every accent set is strictly
 * symmetric about both horizontal and vertical axes (never top-heavy 3/5 marks).
 */
export function accentLayoutForSilhouette(silhouette: EmblemOuterSilhouette): {
  count: number;
  startAngleRad: number;
} {
  switch (silhouette) {
    case "circle":
      return { count: 8, startAngleRad: -Math.PI / 2 };
    case "hexagon":
      return { count: 6, startAngleRad: -Math.PI / 2 };
    case "octagram":
      return { count: 8, startAngleRad: -Math.PI / 8 };
    case "diamond":
    case "squircle":
    case "shield":
      return { count: 4, startAngleRad: -Math.PI / 4 };
  }
}

function buildBorderAccentPath(
  treatment: EmblemBorderTreatment,
  silhouette: EmblemOuterSilhouette,
): string {
  if (treatment === "solid") return "";
  if (treatment === "double") return buildOuterPath(silhouette, 7.6);
  const { count, startAngleRad } = accentLayoutForSilhouette(silhouette);
  if (treatment === "notched") {
    let d = "";
    for (let i = 0; i < count; i++) {
      const a = startAngleRad + (i * Math.PI * 2) / count;
      const x1 = CX + Math.cos(a) * 6.5;
      const y1 = CY + Math.sin(a) * 6.5;
      const x2 = CX + Math.cos(a) * 9.0;
      const y2 = CY + Math.sin(a) * 9.0;
      d += `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
    }
    return d;
  }
  // beaded: symmetric radial dots on the inner ring
  let d = "";
  const r = 0.85;
  for (let i = 0; i < count; i++) {
    const a = startAngleRad + (i * Math.PI * 2) / count;
    const px = CX + Math.cos(a) * 7.6;
    const py = CY + Math.sin(a) * 7.6;
    d += `M${f(px - r)} ${f(py)}A${f(r)} ${f(r)} 0 1 0 ${f(px + r)} ${f(py)}A${f(r)} ${f(r)} 0 1 0 ${f(px - r)} ${f(py)}Z`;
  }
  return d;
}

/**
 * Deterministic bijection over `index % 24` guaranteeing 24 strictly distinct
 * `(silhouette, cutout, symmetry, border)` emblems with zero text.
 */
export function getHouseEmblem(seat: string, index = 0): HouseEmblemSpec {
  const safeIdx = Math.max(0, Math.floor(index));
  const id = getAgentColorIdentity(seat, safeIdx);

  const silhouetteId = safeIdx % EMBLEM_SILHOUETTES.length; // 6 values
  const cutoutId = (safeIdx + Math.floor(safeIdx / 6) * 1) % EMBLEM_CUTOUTS.length; // shifts every 6
  const symmetryIdx = (safeIdx * 2 + Math.floor(safeIdx / 6)) % EMBLEM_SYMMETRIES.length; // 5 values
  const borderId = Math.floor(safeIdx / 6) % EMBLEM_BORDERS.length; // 4 values (covers 6*4 = 24 unique!)

  const outerSilhouette = EMBLEM_SILHOUETTES[silhouetteId]!;
  const interiorCutout = EMBLEM_CUTOUTS[cutoutId]!;
  const radialSymmetry = EMBLEM_SYMMETRIES[symmetryIdx]!;
  const borderTreatment = EMBLEM_BORDERS[borderId]!;

  const outerPathD = buildOuterPath(outerSilhouette, 10.0);
  const innerRingPathD = buildOuterPath(outerSilhouette, 7.6);
  const cutoutPathD = buildCutoutPath(interiorCutout, radialSymmetry);
  const borderAccentPathD = buildBorderAccentPath(borderTreatment, outerSilhouette);

  const signatureKey = `${outerSilhouette}:${interiorCutout}:${radialSymmetry}:${borderTreatment}`;
  const rotationRad = ((safeIdx % 6) * Math.PI) / 12;

  return {
    seat,
    index: safeIdx,
    outerSilhouette,
    interiorCutout,
    radialSymmetry,
    borderTreatment,
    silhouetteId,
    cutoutId,
    borderId,
    rotationRad,
    baseHex: id.baseHex,
    lightHex: id.lightHex,
    darkHex: id.darkHex,
    softBg: id.softBg,
    outerPathD,
    innerRingPathD,
    cutoutPathD,
    borderAccentPathD,
    signatureKey,
  };
}

/**
 * Render inner emblem paths with NO `<svg>` wrapper for optically centred single-SVG
 * seat medallions (`stage/seat-medallions.ts`, Sprint 5 Blueprint §5.2):
 *   - Silhouette filled with `currentColor`, no stroke
 *   - Cutout filled with `var(--disc-fill)` (disc's own colour) so it reads as a true cut-out
 *   - Border accents omitted at medallion size
 */
export function renderHouseEmblemGroup(spec: HouseEmblemSpec): string {
  return (
    `<path d="${spec.outerPathD}" fill="currentColor" stroke="none"/>` +
    `<path d="${spec.cutoutPathD}" fill="var(--disc-fill, #ffffff)" fill-rule="evenodd" stroke="none"/>`
  );
}

/**
 * Render a pure geometric house emblem as a standalone zero-text SVG string
 * for colour contexts (rail, directory, legend, inspector).
 */
export function renderHouseEmblemSvg(
  spec: HouseEmblemSpec,
  sizePx = 20,
  options?: { monochrome?: boolean; fillOpacity?: number; strokeWidth?: number; cutoutFill?: string },
): string {
  const mono = Boolean(options?.monochrome);
  const fill = mono ? "currentColor" : spec.baseHex;
  const stroke = mono ? "currentColor" : spec.darkHex;
  const cutoutFill = options?.cutoutFill ?? (mono ? "var(--disc-fill, #ffffff)" : "#FFFFFF");
  const sw = options?.strokeWidth ?? 1.4;
  const fo = options?.fillOpacity ?? 1;
  const accent =
    spec.borderAccentPathD && spec.borderTreatment !== "beaded"
      ? `<path d="${spec.borderAccentPathD}" fill="none" stroke="${stroke}" stroke-width="${f(sw * 0.85)}" stroke-linecap="round" opacity="0.85"/>`
      : spec.borderAccentPathD
        ? `<path d="${spec.borderAccentPathD}" fill="${cutoutFill}" opacity="0.92"/>`
        : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${sizePx}" height="${sizePx}" focusable="false" aria-hidden="true">` +
    `<path d="${spec.outerPathD}" fill="${fill}" fill-opacity="${f(fo)}" stroke="${stroke}" stroke-width="${f(sw)}" stroke-linejoin="round"/>` +
    accent +
    `<path d="${spec.cutoutPathD}" fill="${cutoutFill}" fill-rule="evenodd"/>` +
    `</svg>`
  );
}
