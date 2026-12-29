/**
 * Open Eridu / Project ERiDU — Deterministic Coastal-City Miniature (`<RunCityThumb />`)
 *
 * Pure inline SVG architectural elevation derived strictly from real run metadata already
 * loaded in the Branch Atlas (`run-selector-modal.tsx`). Zero network fetches, zero fake
 * 3D screenshots, 100% deterministic from `runId`.
 *
 * Visual grammar:
 *   - Solo (N <= 1):       compact single-bank coastal homestead, kiln, winding track, quiet sea.
 *   - Town (N = 2..7):     clustered harbor port, small quay, portico, rising podium.
 *   - Metropolis (N >= 8): dual-bank Roman-Eridu metropolis straddling the Grand Canal with twin
 *                          seawall moles, Pharos beacon, aqueduct, and tiered Capitolium temple.
 *   - Prosperity 0..4:     dirt tracks & earthen walls -> travertine via, lapis friezes &
 *                          ribbed verdigris Pantheon dome.
 *   - Act II overlay:      whisper-thin Kiln Vermilion trace along the upper sky edge when a
 *                          valid continuation exists; honest muted marker when absent.
 */

import type { JSX } from "preact";

export type CityFootprintClass = "solo" | "town" | "metropolis";
export type CapitoliumTier = "none" | "podium" | "portico" | "dome";
export type RoadStyle = "dirt_tracks" | "travertine_via";
export type ThumbBank = "west" | "east" | "center";
export type ThumbRoofStyle = "flat" | "gable" | "hipped" | "colonnade" | "kiln";
export type RunCityThumbVariant = "card" | "panorama" | "compact";

export interface CityThumbAfterlife {
  hasContinuation: boolean;
  score?: number | null;
  lastDay?: number | null;
  isValid?: boolean;
  stalled?: boolean;
  catalogMismatch?: boolean;
}

export interface CityThumbMeta {
  runId: string;
  agentCount?: number | null;
  finalScore?: number | null;
  days?: number | null;
  promptFraming?: string | null;
  isShowcase?: boolean;
  isCommunity?: boolean;
  isLive?: boolean;
  afterlife?: CityThumbAfterlife | null;
}

export interface CityThumbBuilding {
  x: number;
  y: number;
  w: number;
  h: number;
  bank: ThumbBank;
  roof: ThumbRoofStyle;
  stories: number;
  hasFrieze: boolean;
  hasArches: boolean;
}

export interface CityThumbTree {
  x: number;
  y: number;
  kind: "cypress" | "olive";
  scale: number;
}

export interface CityThumbBoat {
  x: number;
  y: number;
  scale: number;
  hasSail: boolean;
}

export interface CityThumbSpec {
  seed: number;
  runId: string;
  agentCount: number;
  score: number;
  scoreDay: number;
  footprintClass: CityFootprintClass;
  footprintLabel: "Solo" | "Town" | "Metropolis";
  prosperityTier: 0 | 1 | 2 | 3 | 4;
  districtCount: number;
  buildingCount: number;
  capitoliumTier: CapitoliumTier;
  waterfrontDensity: number;
  hasGrandCanal: boolean;
  hasSeawallMoles: boolean;
  hasPharosBeacon: boolean;
  hasAqueduct: boolean;
  roadStyle: RoadStyle;
  bankLayout: "single_west" | "harbor_cluster" | "dual_bank_canal";
  isCoopFraming: boolean;
  isShowcase: boolean;
  isLive: boolean;
  act2HasContinuation: boolean;
  act2Stalled: boolean;
  act2Multiple: number | null;
  act2EndDay: number | null;
  act2BoundaryX: number | null;
  act2Act1Path: string | null;
  act2CurvePath: string | null;
  act2EndPoint: { x: number; y: number } | null;
  buildings: CityThumbBuilding[];
  trees: CityThumbTree[];
  boats: CityThumbBoat[];
}

const VIEW_W = 240;
const VIEW_H = 88;
const HORIZON_Y = 60;
const CANAL_X0 = 108;
const CANAL_X1 = 132;
const CANAL_CX = 120;

export function hashCitySeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makePrng(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function formatMultiple(mult: number): string {
  if (!Number.isFinite(mult) || mult <= 0) return "";
  if (mult >= 1000) return `${(mult / 1000).toFixed(1)}k×`;
  if (mult >= 10) return `${Math.round(mult)}×`;
  return `${mult.toFixed(1)}×`;
}

function deriveProsperityTier(score: number, days: number, isShowcase: boolean): 0 | 1 | 2 | 3 | 4 {
  if (isShowcase) return 4;
  if (!Number.isFinite(score) || score <= 0) return 0;
  // Early low-day runs stay visibly humble until they mature past D15 and clear early thresholds.
  if (days < 15 && score < 25_000) return 0;
  if (score < 10_000) return 0;
  if (score < 100_000) return 1;
  if (score < 1_000_000) return 2;
  if (score < 5_000_000) return 3;
  return 4;
}

function deriveFootprintClass(agentCount: number, isShowcase: boolean): CityFootprintClass {
  if (isShowcase) return "metropolis";
  if (agentCount <= 1) return "solo";
  if (agentCount <= 7) return "town";
  return "metropolis";
}

function deriveCapitoliumTier(
  footprint: CityFootprintClass,
  prosperity: 0 | 1 | 2 | 3 | 4,
  isShowcase: boolean,
): CapitoliumTier {
  if (isShowcase || prosperity === 4) return "dome";
  if (prosperity >= 2) return footprint === "solo" && prosperity === 2 ? "podium" : "portico";
  if (prosperity === 1) return "podium";
  return footprint === "metropolis" ? "podium" : "none";
}

/**
 * Pure deterministic model helper deriving all architectural & cartographic parameters
 * for `<RunCityThumb />` strictly from real run metadata.
 */
export function deriveCityThumbSpec(meta: CityThumbMeta): CityThumbSpec {
  const runId = meta.runId || "eridu-world";
  const seed = hashCitySeed(runId);
  const rand = makePrng(seed);

  const isShowcase = Boolean(meta.isShowcase);
  const isLive = Boolean(meta.isLive);
  const rawAgents = meta.agentCount;
  const agentCount = isShowcase
    ? Math.max(12, rawAgents ?? 12)
    : rawAgents != null && Number.isFinite(rawAgents)
      ? Math.max(0, Math.round(rawAgents))
      : 1;
  const score = meta.finalScore != null && Number.isFinite(meta.finalScore) ? Math.max(0, meta.finalScore) : 0;
  const scoreDay = meta.days != null && Number.isFinite(meta.days) && meta.days > 0 ? Math.round(meta.days) : 100;

  const footprintClass = deriveFootprintClass(agentCount, isShowcase);
  const footprintLabel =
    footprintClass === "solo" ? "Solo" : footprintClass === "town" ? "Town" : "Metropolis";
  const prosperityTier = deriveProsperityTier(score, scoreDay, isShowcase);
  const capitoliumTier = deriveCapitoliumTier(footprintClass, prosperityTier, isShowcase);
  const roadStyle: RoadStyle = prosperityTier >= 2 ? "travertine_via" : "dirt_tracks";

  const hasGrandCanal = footprintClass === "metropolis";
  const hasSeawallMoles = footprintClass !== "solo";
  const hasPharosBeacon = footprintClass === "metropolis" || (footprintClass === "town" && prosperityTier >= 3);
  const hasAqueduct = footprintClass === "metropolis" && prosperityTier >= 2;
  const bankLayout =
    footprintClass === "solo"
      ? "single_west"
      : footprintClass === "town"
        ? "harbor_cluster"
        : "dual_bank_canal";

  const framingText = (meta.promptFraming ?? "").toLowerCase();
  const isCoopFraming = /coop|contrib|prompt/.test(framingText);

  const districtCount =
    footprintClass === "solo"
      ? 1
      : footprintClass === "town"
        ? clamp(2 + Math.floor(agentCount / 3) + (prosperityTier >= 3 ? 1 : 0), 2, 4)
        : clamp(5 + Math.floor(Math.min(agentCount, 24) / 6) + (prosperityTier >= 3 ? 1 : 0), 5, 9);

  const waterfrontDensity = Number(
    clamp(
      footprintClass === "solo"
        ? 0.14 + prosperityTier * 0.04
        : footprintClass === "town"
          ? 0.42 + prosperityTier * 0.06
          : 0.68 + prosperityTier * 0.08,
      0.1,
      1.0,
    ).toFixed(2),
  );

  // Act II continuation curve strictly from real afterlife metadata (zero fabricated points)
  const af = meta.afterlife;
  const act2HasContinuation = Boolean(
    af?.hasContinuation &&
      af.isValid !== false &&
      !af.catalogMismatch &&
      af.score != null &&
      Number.isFinite(af.score) &&
      af.score > 0,
  );
  const act2Stalled = Boolean(af?.stalled);
  const act2EndDay =
    act2HasContinuation && af?.lastDay != null && Number.isFinite(af.lastDay) && af.lastDay > 0
      ? Math.round(af.lastDay)
      : null;
  const act2Multiple =
    act2HasContinuation && af?.score != null && score > 0 ? af.score / score : null;

  let act2BoundaryX: number | null = null;
  let act2Act1Path: string | null = null;
  let act2CurvePath: string | null = null;
  let act2EndPoint: { x: number; y: number } | null = null;

  if (act2HasContinuation && af?.score != null) {
    const xStart = 12;
    const xEnd = 228;
    const yBase = 21;
    const yTop = 7;
    const endDay = Math.max(scoreDay + 20, act2EndDay ?? 400);
    const maxVal = Math.max(1, score, af.score);
    const xFor = (day: number) => xStart + ((day - 1) / Math.max(1, endDay - 1)) * (xEnd - xStart);
    const yFor = (val: number) =>
      yBase - (Math.log10(Math.max(1, val) + 1) / Math.log10(maxVal + 1)) * (yBase - yTop);

    const xB = clamp(xFor(scoreDay), xStart + 28, xEnd - 34);
    const yB = clamp(yFor(score), yTop + 1, yBase);
    const yE = clamp(yFor(af.score), yTop, yBase);

    act2BoundaryX = Number(xB.toFixed(1));
    act2Act1Path = `M${xStart},${yBase} Q${((xStart + xB) * 0.56).toFixed(1)},${(yBase - (yBase - yB) * 0.28).toFixed(1)} ${xB.toFixed(1)},${yB.toFixed(1)}`;
    if (act2Stalled) {
      // Stalled curve rises gently then plateaus flat in vermilion to communicate frozen production.
      const xKnee = xB + (xEnd - xB) * 0.26;
      const yKnee = Math.max(yTop + 2, yE);
      act2CurvePath = `M${xB.toFixed(1)},${yB.toFixed(1)} L${xKnee.toFixed(1)},${yKnee.toFixed(1)} L${xEnd},${yKnee.toFixed(1)}`;
      act2EndPoint = { x: xEnd, y: Number(yKnee.toFixed(1)) };
    } else {
      const cx = xB + (xEnd - xB) * 0.52;
      const cy = yB - (yB - yE) * 0.36;
      act2CurvePath = `M${xB.toFixed(1)},${yB.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${xEnd},${yE.toFixed(1)}`;
      act2EndPoint = { x: xEnd, y: Number(yE.toFixed(1)) };
    }
  }

  // Deterministic building cluster silhouettes
  const buildings: CityThumbBuilding[] = [];
  const trees: CityThumbTree[] = [];
  const boats: CityThumbBoat[] = [];

  if (footprintClass === "solo") {
    // Compact single-bank Mediterranean homestead on west shore (right side stays wide open sea!)
    const baseY = HORIZON_Y - 2;
    const mainH = 9 + prosperityTier * 2.6;
    const mainW = 14 + prosperityTier * 2.2;
    buildings.push({
      x: 48,
      y: baseY,
      w: Number(mainW.toFixed(1)),
      h: Number(mainH.toFixed(1)),
      bank: "west",
      roof: prosperityTier >= 3 ? "hipped" : "gable",
      stories: prosperityTier >= 3 ? 2 : 1,
      hasFrieze: prosperityTier >= 3,
      hasArches: prosperityTier >= 4,
    });
    // Kiln / workshop beside homestead
    buildings.push({
      x: 70,
      y: baseY,
      w: 8.5,
      h: Number((6.2 + prosperityTier * 1.1).toFixed(1)),
      bank: "west",
      roof: "kiln",
      stories: 1,
      hasFrieze: false,
      hasArches: false,
    });
    // Small storehouse / barn to the west
    buildings.push({
      x: 31,
      y: baseY,
      w: 9.5,
      h: Number((6 + prosperityTier * 1.2 + rand() * 1.8).toFixed(1)),
      bank: "west",
      roof: prosperityTier >= 2 ? "gable" : "flat",
      stories: 1,
      hasFrieze: false,
      hasArches: false,
    });
    if (prosperityTier >= 2) {
      buildings.push({
        x: 84,
        y: baseY,
        w: 8,
        h: Number((7.5 + rand() * 2.5).toFixed(1)),
        bank: "west",
        roof: "hipped",
        stories: 1,
        hasFrieze: prosperityTier >= 3,
        hasArches: false,
      });
    }
    // Sparse cypress & olive trees along the quiet coastal slope
    trees.push({ x: 20, y: baseY - 1, kind: "cypress", scale: 0.92 });
    trees.push({ x: 26, y: baseY, kind: "olive", scale: 0.8 });
    trees.push({ x: 96, y: baseY + 1, kind: "cypress", scale: 0.78 });
    if (prosperityTier >= 1) {
      boats.push({ x: 146 + rand() * 22, y: 70, scale: 0.76, hasSail: false });
    }
  } else if (footprintClass === "town") {
    // Clustered coastal port with market portico, small quay, rising podium (x: 20..168)
    const count = clamp(8 + Math.floor(agentCount * 0.65) + Math.floor(prosperityTier * 0.7), 8, 14);
    const spanStart = 24;
    const spanEnd = 160;
    const step = (spanEnd - spanStart) / Math.max(1, count - 1);
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const centerBias = 1 - Math.pow((t - 0.52) * 1.85, 2);
      const w = 7.5 + rand() * 5.5;
      const baseH = 6.5 + prosperityTier * 2.1;
      const h = baseH * (0.62 + 0.58 * Math.max(0.15, centerBias)) * (0.82 + rand() * 0.36);
      const x = spanStart + i * step + (rand() - 0.5) * 3.5;
      const isPortico = i === Math.floor(count * 0.52) && prosperityTier >= 1;
      const roof: ThumbRoofStyle = isPortico
        ? "colonnade"
        : rand() > 0.62
          ? "hipped"
          : rand() > 0.3
            ? "gable"
            : "flat";
      buildings.push({
        x: Number(x.toFixed(1)),
        y: HORIZON_Y - 1,
        w: Number(w.toFixed(1)),
        h: Number(h.toFixed(1)),
        bank: x < 92 ? "west" : "east",
        roof,
        stories: h > 13 ? 2 : 1,
        hasFrieze: prosperityTier >= 2 && (isPortico || rand() > 0.62),
        hasArches: prosperityTier >= 2 && isPortico,
      });
    }
    const treeXs = [14, 19, 168, 174, 58 + rand() * 14];
    treeXs.forEach((tx, idx) => {
      trees.push({
        x: Number(tx.toFixed(1)),
        y: HORIZON_Y - 1,
        kind: idx % 2 === 0 ? "cypress" : "olive",
        scale: Number((0.72 + rand() * 0.34).toFixed(2)),
      });
    });
    boats.push({ x: 186 + rand() * 16, y: 69, scale: 0.86, hasSail: true });
    if (prosperityTier >= 2) {
      boats.push({ x: 112 + rand() * 24, y: 75, scale: 0.72, hasSail: false });
    }
  } else {
    // Metropolis (N >= 8): sprawling dual-bank Roman-Eridu coastal metropolis straddling Grand Canal!
    const perBank = clamp(
      9 + Math.floor(Math.min(agentCount, 24) / 4) + (prosperityTier >= 3 ? 1 : 0),
      9,
      14,
    );
    const buildBank = (bank: "west" | "east", x0: number, x1: number) => {
      const step = (x1 - x0) / Math.max(1, perBank - 1);
      for (let i = 0; i < perBank; i++) {
        const t = i / Math.max(1, perBank - 1);
        // Taller near the Grand Canal waterfront & Forum edges, tapering gently toward hillside groves
        const canalBias = bank === "west" ? 0.55 + 0.45 * t : 0.55 + 0.45 * (1 - t);
        const w = 6.2 + rand() * 5.2;
        const baseH = 7.2 + prosperityTier * 2.55;
        const h = baseH * canalBias * (0.7 + rand() * 0.62);
        const x = clamp(x0 + i * step + (rand() - 0.5) * 2.6, x0, x1);
        const roofRoll = rand();
        const roof: ThumbRoofStyle =
          prosperityTier >= 2 && (i === perBank - 2 || (bank === "east" && i === 1))
            ? "colonnade"
            : roofRoll > 0.56
              ? "hipped"
              : roofRoll > 0.24
                ? "gable"
                : "flat";
        buildings.push({
          x: Number(x.toFixed(1)),
          y: HORIZON_Y - 1,
          w: Number(w.toFixed(1)),
          h: Number(h.toFixed(1)),
          bank,
          roof,
          stories: h > 18 ? 3 : h > 12 ? 2 : 1,
          hasFrieze: prosperityTier >= 2 && (roof === "colonnade" || (isCoopFraming && i % 3 === 0) || rand() > 0.58),
          hasArches: prosperityTier >= 2 && (roof === "colonnade" || rand() > 0.72),
        });
      }
    };
    buildBank("west", 10, 99);
    buildBank("east", 141, 230);

    // Cypress & olive groves framing the terraced coastline & acropolis
    const treePositions = [5, 18, 48, 74, 102, 138, 166, 198, 224, 234];
    treePositions.forEach((tx, idx) => {
      trees.push({
        x: Number((tx + (rand() - 0.5) * 2).toFixed(1)),
        y: HORIZON_Y - 1,
        kind: idx % 3 === 0 ? "olive" : "cypress",
        scale: Number((0.68 + rand() * 0.38).toFixed(2)),
      });
    });

    // Trade galleys & barges entering the Grand Canal
    boats.push({ x: 64 + rand() * 14, y: 73, scale: 0.92, hasSail: true });
    boats.push({ x: 174 + rand() * 18, y: 71, scale: 0.88, hasSail: true });
    if (prosperityTier >= 2) {
      boats.push({ x: CANAL_CX + (rand() - 0.5) * 5, y: 68, scale: 0.66, hasSail: false });
    }
  }

  return {
    seed,
    runId,
    agentCount,
    score,
    scoreDay,
    footprintClass,
    footprintLabel,
    prosperityTier,
    districtCount,
    buildingCount: buildings.length,
    capitoliumTier,
    waterfrontDensity,
    hasGrandCanal,
    hasSeawallMoles,
    hasPharosBeacon,
    hasAqueduct,
    roadStyle,
    bankLayout,
    isCoopFraming,
    isShowcase,
    isLive,
    act2HasContinuation,
    act2Stalled,
    act2Multiple,
    act2EndDay,
    act2BoundaryX,
    act2Act1Path,
    act2CurvePath,
    act2EndPoint,
    buildings,
    trees,
    boats,
  };
}

function renderRoof(b: CityThumbBuilding, topY: number): JSX.Element {
  const x0 = b.x - b.w / 2;
  const x1 = b.x + b.w / 2;
  if (b.roof === "kiln") {
    return (
      <g>
        <path
          d={`M${(x0 + 1).toFixed(1)},${topY.toFixed(1)} Q${b.x.toFixed(1)},${(topY - 4.4).toFixed(1)} ${(x1 - 1).toFixed(1)},${topY.toFixed(1)} Z`}
          fill="var(--rct-terracotta)"
        />
        <rect x={(b.x - 0.9).toFixed(1)} y={(topY - 5.2).toFixed(1)} width="1.8" height="2" fill="var(--rct-terracotta-dark)" />
        {/* Soft warm kiln wisp */}
        <path
          d={`M${b.x.toFixed(1)},${(topY - 5.6).toFixed(1)} Q${(b.x + 1.8).toFixed(1)},${(topY - 8.2).toFixed(1)} ${(b.x + 0.6).toFixed(1)},${(topY - 10.6).toFixed(1)}`}
          fill="none"
          stroke="var(--rct-travertine-shade)"
          stroke-width="0.9"
          stroke-opacity="0.65"
          stroke-linecap="round"
        />
      </g>
    );
  }
  if (b.roof === "colonnade") {
    return (
      <g>
        <rect x={(x0 - 0.8).toFixed(1)} y={(topY - 1.2).toFixed(1)} width={(b.w + 1.6).toFixed(1)} height="1.4" fill="var(--rct-travertine)" />
        <polygon
          points={`${(x0 - 0.9).toFixed(1)},${(topY - 1.2).toFixed(1)} ${b.x.toFixed(1)},${(topY - 4.2).toFixed(1)} ${(x1 + 0.9).toFixed(1)},${(topY - 1.2).toFixed(1)}`}
          fill="var(--rct-terracotta)"
        />
      </g>
    );
  }
  if (b.roof === "hipped") {
    const inset = Math.min(2.2, b.w * 0.22);
    return (
      <polygon
        points={`${(x0 - 0.6).toFixed(1)},${topY.toFixed(1)} ${(x0 + inset).toFixed(1)},${(topY - 2.6).toFixed(1)} ${(x1 - inset).toFixed(1)},${(topY - 2.6).toFixed(1)} ${(x1 + 0.6).toFixed(1)},${topY.toFixed(1)}`}
        fill="var(--rct-terracotta)"
      />
    );
  }
  if (b.roof === "gable") {
    return (
      <polygon
        points={`${(x0 - 0.6).toFixed(1)},${topY.toFixed(1)} ${b.x.toFixed(1)},${(topY - 2.9).toFixed(1)} ${(x1 + 0.6).toFixed(1)},${topY.toFixed(1)}`}
        fill="var(--rct-terracotta-dark)"
      />
    );
  }
  return (
    <rect
      x={(x0 - 0.3).toFixed(1)}
      y={(topY - 1.1).toFixed(1)}
      width={(b.w + 0.6).toFixed(1)}
      height="1.2"
      fill="var(--rct-terracotta)"
    />
  );
}

function renderCapitolium(spec: CityThumbSpec): JSX.Element | null {
  if (spec.capitoliumTier === "none") return null;
  const cx = spec.footprintClass === "solo" ? 48 : spec.footprintClass === "town" ? 94 : CANAL_CX;
  const baseY = spec.footprintClass === "metropolis" ? HORIZON_Y - 5 : HORIZON_Y - 2;
  const scale = spec.footprintClass === "solo" ? 0.56 : spec.footprintClass === "town" ? 0.78 : 1;

  if (spec.capitoliumTier === "podium") {
    const w = 18 * scale;
    const h = 7 * scale;
    return (
      <g data-capitolium="podium">
        <rect x={(cx - w * 0.62).toFixed(1)} y={(baseY - 2.4 * scale).toFixed(1)} width={(w * 1.24).toFixed(1)} height={(2.4 * scale).toFixed(1)} fill="var(--rct-travertine-shade)" />
        <rect x={(cx - w * 0.5).toFixed(1)} y={(baseY - h).toFixed(1)} width={w.toFixed(1)} height={(h - 2.4 * scale).toFixed(1)} fill="var(--rct-travertine)" />
        <rect x={(cx - w * 0.52).toFixed(1)} y={(baseY - h - 1.3 * scale).toFixed(1)} width={(w * 1.04).toFixed(1)} height={(1.3 * scale).toFixed(1)} fill="var(--rct-terracotta)" />
      </g>
    );
  }

  if (spec.capitoliumTier === "portico") {
    const w = 24 * scale;
    const h = 15 * scale;
    const podH = 4 * scale;
    const colTop = baseY - h + 4 * scale;
    return (
      <g data-capitolium="portico">
        {/* Stepped travertine podium */}
        <rect x={(cx - w * 0.68).toFixed(1)} y={(baseY - podH * 0.55).toFixed(1)} width={(w * 1.36).toFixed(1)} height={(podH * 0.55).toFixed(1)} fill="var(--rct-travertine-shade)" />
        <rect x={(cx - w * 0.58).toFixed(1)} y={(baseY - podH).toFixed(1)} width={(w * 1.16).toFixed(1)} height={(podH * 0.55).toFixed(1)} fill="var(--rct-travertine)" />
        {/* Cella */}
        <rect x={(cx - w * 0.48).toFixed(1)} y={colTop.toFixed(1)} width={(w * 0.96).toFixed(1)} height={(baseY - podH - colTop).toFixed(1)} fill="var(--rct-travertine)" />
        {/* Lapis frieze */}
        <rect x={(cx - w * 0.5).toFixed(1)} y={(colTop - 1.6 * scale).toFixed(1)} width={w.toFixed(1)} height={(1.6 * scale).toFixed(1)} fill="var(--rct-lapis-frieze)" />
        {/* Portico columns */}
        {[-0.36, -0.18, 0, 0.18, 0.36].map((f, i) => (
          <line
            key={i}
            x1={(cx + w * f).toFixed(1)}
            y1={colTop.toFixed(1)}
            x2={(cx + w * f).toFixed(1)}
            y2={(baseY - podH).toFixed(1)}
            stroke="var(--rct-stone-ink)"
            stroke-width={(0.85 * scale).toFixed(2)}
            stroke-opacity="0.45"
          />
        ))}
        {/* Pediment */}
        <polygon
          points={`${(cx - w * 0.56).toFixed(1)},${(colTop - 1.6 * scale).toFixed(1)} ${cx.toFixed(1)},${(colTop - 6.4 * scale).toFixed(1)} ${(cx + w * 0.56).toFixed(1)},${(colTop - 1.6 * scale).toFixed(1)}`}
          fill="var(--rct-terracotta)"
        />
      </g>
    );
  }

  // Tier 4 — Pantheon ribbed verdigris dome atop stepped Capitolium podium & colonnade!
  const w = 28 * scale;
  const podH = 4.6 * scale;
  const bodyH = 12 * scale;
  const drumTop = baseY - podH - bodyH;
  const domeR = 10.6 * scale;
  return (
    <g data-capitolium="dome">
      {/* Stepped travertine podium */}
      <rect x={(cx - w * 0.72).toFixed(1)} y={(baseY - podH * 0.48).toFixed(1)} width={(w * 1.44).toFixed(1)} height={(podH * 0.48).toFixed(1)} fill="var(--rct-travertine-shade)" />
      <rect x={(cx - w * 0.6).toFixed(1)} y={(baseY - podH).toFixed(1)} width={(w * 1.2).toFixed(1)} height={(podH * 0.56).toFixed(1)} fill="var(--rct-travertine)" />
      {/* Drum / sanctuary body */}
      <rect x={(cx - w * 0.46).toFixed(1)} y={drumTop.toFixed(1)} width={(w * 0.92).toFixed(1)} height={bodyH.toFixed(1)} fill="var(--rct-travertine)" />
      {/* Lapis frieze band */}
      <rect x={(cx - w * 0.48).toFixed(1)} y={drumTop.toFixed(1)} width={(w * 0.96).toFixed(1)} height={(2 * scale).toFixed(1)} fill="var(--rct-lapis-frieze)" />
      {/* Fluted portico columns */}
      {[-0.36, -0.22, -0.08, 0.08, 0.22, 0.36].map((f, i) => (
        <line
          key={i}
          x1={(cx + w * f).toFixed(1)}
          y1={(drumTop + 2 * scale).toFixed(1)}
          x2={(cx + w * f).toFixed(1)}
          y2={(baseY - podH).toFixed(1)}
          stroke="var(--rct-stone-ink)"
          stroke-width={(0.8 * scale).toFixed(2)}
          stroke-opacity="0.48"
        />
      ))}
      {/* Ribbed verdigris Pantheon dome */}
      <path
        d={`M${(cx - domeR).toFixed(1)},${drumTop.toFixed(1)} A${domeR.toFixed(1)} ${(domeR * 0.94).toFixed(1)} 0 0 1 ${(cx + domeR).toFixed(1)},${drumTop.toFixed(1)} Z`}
        fill="var(--rct-verdigris)"
      />
      {/* Dome structural ribs */}
      <path
        d={`M${cx.toFixed(1)},${(drumTop - domeR * 0.94).toFixed(1)} Q${(cx - domeR * 0.42).toFixed(1)},${(drumTop - domeR * 0.48).toFixed(1)} ${(cx - domeR * 0.56).toFixed(1)},${drumTop.toFixed(1)}`}
        fill="none"
        stroke="var(--rct-travertine)"
        stroke-width={(0.55 * scale).toFixed(2)}
        stroke-opacity="0.45"
      />
      <path
        d={`M${cx.toFixed(1)},${(drumTop - domeR * 0.94).toFixed(1)} Q${(cx + domeR * 0.42).toFixed(1)},${(drumTop - domeR * 0.48).toFixed(1)} ${(cx + domeR * 0.56).toFixed(1)},${drumTop.toFixed(1)}`}
        fill="none"
        stroke="var(--rct-travertine)"
        stroke-width={(0.55 * scale).toFixed(2)}
        stroke-opacity="0.45"
      />
      {/* Bronze lantern & finial */}
      <rect x={(cx - 1.7 * scale).toFixed(1)} y={(drumTop - domeR * 0.94 - 2.3 * scale).toFixed(1)} width={(3.4 * scale).toFixed(1)} height={(2.5 * scale).toFixed(1)} fill="var(--rct-bronze)" />
      <line
        x1={cx.toFixed(1)}
        y1={(drumTop - domeR * 0.94 - 2.3 * scale).toFixed(1)}
        x2={cx.toFixed(1)}
        y2={(drumTop - domeR * 0.94 - 4.6 * scale).toFixed(1)}
        stroke="var(--rct-bronze)"
        stroke-width={(0.9 * scale).toFixed(2)}
      />
    </g>
  );
}

function renderTree(t: CityThumbTree, idx: number): JSX.Element {
  if (t.kind === "cypress") {
    const h = 9.5 * t.scale;
    const w = 2.6 * t.scale;
    return (
      <g key={idx}>
        <line x1={t.x} y1={t.y} x2={t.x} y2={t.y - 2 * t.scale} stroke="var(--rct-stone-ink)" stroke-width="0.7" stroke-opacity="0.55" />
        <ellipse cx={t.x} cy={t.y - h * 0.56} rx={w * 0.56} ry={h * 0.48} fill="var(--rct-tree)" />
      </g>
    );
  }
  const r = 3.2 * t.scale;
  return (
    <g key={idx}>
      <line x1={t.x} y1={t.y} x2={t.x} y2={t.y - 3.6 * t.scale} stroke="var(--rct-stone-ink)" stroke-width="0.8" stroke-opacity="0.55" />
      <ellipse cx={t.x} cy={t.y - 4.8 * t.scale} rx={r * 1.25} ry={r * 0.78} fill="var(--rct-tree)" fill-opacity="0.92" />
    </g>
  );
}

function renderBoat(b: CityThumbBoat, idx: number): JSX.Element {
  const s = b.scale;
  return (
    <g key={idx} transform={`translate(${b.x.toFixed(1)}, ${b.y.toFixed(1)}) scale(${s.toFixed(2)})`}>
      <path d="M-7,0 L7,0 L5,2.6 L-5,2.6 Z" fill="var(--rct-stone-ink)" fill-opacity="0.82" />
      {b.hasSail ? (
        <g>
          <line x1="0" y1="0" x2="0" y2="-8.2" stroke="var(--rct-stone-ink)" stroke-width="0.7" stroke-opacity="0.75" />
          <path d="M0,-7.6 Q4.8,-4.5 1.2,-1.2 L0,-1.2 Z" fill="var(--rct-travertine)" fill-opacity="0.92" />
        </g>
      ) : (
        <line x1="-2" y1="0" x2="1" y2="-3.6" stroke="var(--rct-stone-ink)" stroke-width="0.65" stroke-opacity="0.65" />
      )}
    </g>
  );
}

export interface RunCityThumbProps {
  meta: CityThumbMeta;
  variant?: RunCityThumbVariant;
  className?: string;
  showLabels?: boolean;
  /** Accessible caption when standalone; defaults to decorative `aria-hidden` inside labeled cards. */
  ariaLabel?: string;
}

export function RunCityThumb({
  meta,
  variant = "card",
  className,
  showLabels = variant !== "compact",
  ariaLabel,
}: RunCityThumbProps) {
  const spec = deriveCityThumbSpec(meta);
  const skyGradId = `rct-sky-${spec.seed & 0xfffff}-${variant}`;
  const seaGradId = `rct-sea-${spec.seed & 0xfffff}-${variant}`;
  const sunGlowId = `rct-sun-${spec.seed & 0xfffff}-${variant}`;
  const isCompact = variant === "compact";
  const sunX = spec.footprintClass === "solo" ? 168 : spec.footprintClass === "town" ? 150 : CANAL_CX;
  const sunY = HORIZON_Y - 1;
  const sunR = spec.footprintClass === "solo" ? 19 : 24;

  const act2Badge = spec.act2HasContinuation
    ? spec.act2Stalled
      ? `Stalled D${spec.act2EndDay ?? "?"}`
      : spec.act2Multiple != null
        ? `Act II · ${formatMultiple(spec.act2Multiple)}`
        : "Act II"
    : "Act I only";

  const rootCls = [
    "rct-thumb",
    `is-${variant}`,
    `is-${spec.footprintClass}`,
    `tier-${spec.prosperityTier}`,
    spec.act2HasContinuation ? "has-act2" : "no-act2",
    spec.act2Stalled ? "is-stalled" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      class={rootCls}
      data-footprint={spec.footprintClass}
      data-prosperity-tier={spec.prosperityTier}
      data-capitolium={spec.capitoliumTier}
      data-road-style={spec.roadStyle}
      data-grand-canal={spec.hasGrandCanal ? "true" : "false"}
      data-has-act2={spec.act2HasContinuation ? "true" : "false"}
      aria-hidden={ariaLabel ? undefined : "true"}
    >
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio={variant === "panorama" ? "xMidYMid slice" : "xMidYMid slice"}
        class="rct-svg"
        role={ariaLabel ? "img" : undefined}
        aria-label={ariaLabel}
      >
        <defs>
          <linearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--rct-sky-top)" />
            <stop offset="62%" stop-color="var(--rct-sky-mid)" />
            <stop offset="100%" stop-color="var(--rct-sky-horizon)" />
          </linearGradient>
          <linearGradient id={seaGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--rct-sea-top)" />
            <stop offset="100%" stop-color="var(--rct-sea-bottom)" />
          </linearGradient>
          <radialGradient id={sunGlowId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="var(--rct-sun)" stop-opacity="0.52" />
            <stop offset="52%" stop-color="var(--rct-sun)" stop-opacity="0.16" />
            <stop offset="100%" stop-color="var(--rct-sun)" stop-opacity="0" />
          </radialGradient>
        </defs>

        {/* Dawn Mediterranean sky wash */}
        <rect x="0" y="0" width={VIEW_W} height={HORIZON_Y + 2} fill={`url(#${skyGradId})`} />

        {/* Subtle Dawn horizon sun glow */}
        <circle cx={sunX} cy={sunY} r={sunR * 1.9} fill={`url(#${sunGlowId})`} />
        <circle cx={sunX} cy={sunY} r={sunR * 0.48} fill="var(--rct-sun)" fill-opacity="0.46" />

        {/* Far & near coastal ridges */}
        {spec.footprintClass === "solo" ? (
          <g>
            <path d="M0,49 Q38,38 82,51 Q132,57 240,60 L0,60 Z" fill="var(--rct-ridge-far)" />
            <path d="M0,54 Q42,45 96,56 Q112,59 120,60 L0,60 Z" fill="var(--rct-ridge-near)" />
          </g>
        ) : (
          <g>
            <path d="M0,50 Q46,37 96,47 Q142,39 190,46 Q218,42 240,50 L240,60 L0,60 Z" fill="var(--rct-ridge-far)" />
            <path d="M0,54 Q58,44 120,50 Q178,43 240,53 L240,60 L0,60 Z" fill="var(--rct-ridge-near)" />
          </g>
        )}

        {/* Arched Roman-Eridu aqueduct behind west ridge (metropolis prosperity >= 2) */}
        {spec.hasAqueduct && (
          <g data-aqueduct="true" opacity="0.72">
            <rect x="12" y="46.5" width="66" height="1.5" fill="var(--rct-travertine)" />
            {[16, 25, 34, 43, 52, 61, 70].map((ax, i) => (
              <g key={i}>
                <rect x={ax} y="48" width="2.2" height="9" fill="var(--rct-travertine-shade)" />
                <path
                  d={`M${ax + 2.2},51 A3.4 3 0 0 1 ${ax + 9},51`}
                  fill="none"
                  stroke="var(--rct-travertine)"
                  stroke-width="1.3"
                />
              </g>
            ))}
          </g>
        )}

        {/* Mediterranean Sea */}
        <rect x="0" y={HORIZON_Y} width={VIEW_W} height={VIEW_H - HORIZON_Y} fill={`url(#${seaGradId})`} />

        {/* Water horizon reflections */}
        <line x1={sunX - 28} y1="66" x2={sunX + 28} y2="66" stroke="var(--rct-sea-glint)" stroke-width="1.1" />
        <line x1={sunX - 18} y1="71" x2={sunX + 18} y2="71" stroke="var(--rct-sea-glint)" stroke-width="0.9" />
        <line x1={sunX - 10} y1="77" x2={sunX + 10} y2="77" stroke="var(--rct-sea-glint)" stroke-width="0.75" />

        {/* Coastal ground bank / seawall quay by footprint class */}
        {spec.footprintClass === "solo" && (
          <g data-bank="single_west">
            <path d="M0,57 Q48,54 104,59 L112,62 L0,62 Z" fill="var(--rct-ground)" />
            {/* Winding dirt track (or modest stone path at tier >= 2) */}
            <path
              d="M8,58 Q26,56 46,59 T92,61"
              fill="none"
              stroke={spec.roadStyle === "travertine_via" ? "var(--rct-travertine)" : "var(--rct-dirt)"}
              stroke-width={spec.roadStyle === "travertine_via" ? "1.6" : "1.8"}
              stroke-dasharray={spec.roadStyle === "dirt_tracks" ? "3 2" : undefined}
              stroke-linecap="round"
            />
            {/* Simple timber mooring post */}
            <rect x="108" y="59" width="9" height="1.6" fill="var(--rct-dirt)" />
            <rect x="114.5" y="59" width="1.3" height="4.5" fill="var(--rct-stone-ink)" fill-opacity="0.7" />
          </g>
        )}

        {spec.footprintClass === "town" && (
          <g data-bank="harbor_cluster">
            <rect x="0" y={HORIZON_Y - 2} width="176" height="4.2" fill="var(--rct-ground)" />
            {/* Quay terrace & road */}
            <rect
              x="16"
              y={HORIZON_Y - 0.8}
              width="156"
              height={spec.roadStyle === "travertine_via" ? "2.4" : "1.8"}
              fill={spec.roadStyle === "travertine_via" ? "var(--rct-travertine)" : "var(--rct-dirt)"}
            />
            {/* Harbor jetty */}
            <rect x="172" y={HORIZON_Y + 0.5} width="24" height="2.6" fill="var(--rct-travertine-shade)" />
            <line x1="172" y1={HORIZON_Y + 3.1} x2="196" y2={HORIZON_Y + 3.1} stroke="var(--rct-stone-ink)" stroke-width="0.6" stroke-opacity="0.4" />
            {spec.hasPharosBeacon && (
              <g data-pharos="true">
                <rect x="188" y={HORIZON_Y - 12} width="4" height="12.5" fill="var(--rct-travertine)" />
                <rect x="187.4" y={HORIZON_Y - 14} width="5.2" height="2.2" fill="var(--rct-bronze)" />
                <circle cx="190" cy={HORIZON_Y - 14.8} r="2.6" fill="var(--rct-sun)" fill-opacity="0.7" />
              </g>
            )}
          </g>
        )}

        {spec.footprintClass === "metropolis" && (
          <g data-bank="dual_bank_canal">
            {/* West bank & East bank coastal terraces separated by the Grand Canal */}
            <rect x="0" y={HORIZON_Y - 2} width={CANAL_X0} height="4.8" fill="var(--rct-travertine-shade)" />
            <rect x={CANAL_X1} y={HORIZON_Y - 2} width={VIEW_W - CANAL_X1} height="4.8" fill="var(--rct-travertine-shade)" />

            {/* Grand Canal cut leading north toward the Capitolium */}
            <polygon
              points={`${CANAL_X0 - 4},${VIEW_H} ${CANAL_X1 + 4},${VIEW_H} ${CANAL_X1 - 1},${HORIZON_Y - 4} ${CANAL_X0 + 1},${HORIZON_Y - 4}`}
              fill={`url(#${seaGradId})`}
            />
            <line x1={CANAL_CX - 6} y1="65" x2={CANAL_CX + 6} y2="65" stroke="var(--rct-sea-glint)" stroke-width="0.9" />
            <line x1={CANAL_CX - 9} y1="74" x2={CANAL_CX + 9} y2="74" stroke="var(--rct-sea-glint)" stroke-width="0.8" />

            {/* Roadways: dirt tracks at low tier vs paved travertine via esplanade */}
            <rect
              x="0"
              y={HORIZON_Y - 1.2}
              width={CANAL_X0}
              height={spec.roadStyle === "travertine_via" ? "2.6" : "1.8"}
              fill={spec.roadStyle === "travertine_via" ? "var(--rct-travertine)" : "var(--rct-dirt)"}
            />
            <rect
              x={CANAL_X1}
              y={HORIZON_Y - 1.2}
              width={VIEW_W - CANAL_X1}
              height={spec.roadStyle === "travertine_via" ? "2.6" : "1.8"}
              fill={spec.roadStyle === "travertine_via" ? "var(--rct-travertine)" : "var(--rct-dirt)"}
            />

            {/* Arched waterfront bays along seawalls for high prosperity */}
            {spec.prosperityTier >= 2 && (
              <g opacity="0.58">
                {[14, 28, 42, 56, 70, 84, 146, 160, 174, 188, 202, 216].map((bx, i) => (
                  <path
                    key={i}
                    d={`M${bx},${HORIZON_Y + 2.6} A3.2 2.4 0 0 1 ${bx + 6.4},${HORIZON_Y + 2.6}`}
                    fill="var(--rct-stone-ink)"
                    fill-opacity="0.55"
                  />
                ))}
              </g>
            )}

            {/* Twin seawall moles flanking the Grand Canal mouth */}
            <rect x={CANAL_X0 - 19} y={HORIZON_Y + 2.6} width="19" height="3.2" fill="var(--rct-travertine-shade)" />
            <rect x={CANAL_X1} y={HORIZON_Y + 2.6} width="19" height="3.2" fill="var(--rct-travertine-shade)" />

            {/* Pharos Beacon on right seawall mole */}
            {spec.hasPharosBeacon && (
              <g data-pharos="true">
                <rect x={CANAL_X1 + 11} y={HORIZON_Y - 13.5} width="4.4" height="16.2" fill="var(--rct-travertine)" />
                <rect x={CANAL_X1 + 10.6} y={HORIZON_Y - 10} width="5.2" height="1.4" fill="var(--rct-lapis-frieze)" />
                <rect x={CANAL_X1 + 10.3} y={HORIZON_Y - 15.8} width="5.8" height="2.4" fill="var(--rct-bronze)" />
                <circle cx={CANAL_X1 + 13.2} cy={HORIZON_Y - 17} r="4.8" fill="var(--rct-sun)" fill-opacity="0.28" />
                <circle cx={CANAL_X1 + 13.2} cy={HORIZON_Y - 17} r="1.9" fill="var(--rct-sun)" fill-opacity="0.92" />
              </g>
            )}
          </g>
        )}

        {/* Capitolium focal temple behind the skyline / Grand Canal */}
        {renderCapitolium(spec)}

        {/* Building district silhouettes */}
        <g data-buildings-count={spec.buildings.length}>
          {spec.buildings.map((b, idx) => {
            const topY = b.y - b.h;
            const x0 = b.x - b.w / 2;
            return (
              <g key={idx}>
                <rect
                  x={x0.toFixed(1)}
                  y={topY.toFixed(1)}
                  width={b.w.toFixed(1)}
                  height={b.h.toFixed(1)}
                  fill={spec.prosperityTier === 0 ? "var(--rct-travertine-shade)" : "var(--rct-travertine)"}
                  stroke="var(--rct-stone-ink)"
                  stroke-width="0.35"
                  stroke-opacity="0.32"
                />
                {b.hasFrieze && (
                  <rect
                    x={x0.toFixed(1)}
                    y={(topY + 1.2).toFixed(1)}
                    width={b.w.toFixed(1)}
                    height="1.2"
                    fill="var(--rct-lapis-frieze)"
                    fill-opacity="0.82"
                  />
                )}
                {b.hasArches && (
                  <g fill="var(--rct-stone-ink)" fill-opacity="0.38">
                    <rect x={(b.x - b.w * 0.28).toFixed(1)} y={(b.y - 3).toFixed(1)} width="1.6" height="3" rx="0.8" />
                    <rect x={(b.x + b.w * 0.1).toFixed(1)} y={(b.y - 3).toFixed(1)} width="1.6" height="3" rx="0.8" />
                  </g>
                )}
                {renderRoof(b, topY)}
              </g>
            );
          })}
        </g>

        {/* Mediterranean cypress & olive trees */}
        <g>{spec.trees.map((t, i) => renderTree(t, i))}</g>

        {/* Vessels on the sea / Grand Canal */}
        <g>{spec.boats.map((b, i) => renderBoat(b, i))}</g>

        {/* Whisper-thin Act II trajectory overlay along upper sky band (only when valid continuation exists!) */}
        {!isCompact && spec.act2HasContinuation && spec.act2CurvePath && spec.act2Act1Path && (
          <g data-act2-curve="true">
            <path
              d={spec.act2Act1Path}
              fill="none"
              stroke="var(--rct-stone-ink)"
              stroke-width="0.9"
              stroke-opacity="0.36"
              stroke-dasharray="2.4 2"
            />
            {spec.act2BoundaryX != null && (
              <line
                x1={spec.act2BoundaryX}
                y1="5"
                x2={spec.act2BoundaryX}
                y2="23"
                stroke="var(--rct-act2)"
                stroke-width="0.7"
                stroke-opacity="0.48"
                stroke-dasharray="1.8 1.8"
              />
            )}
            <path
              d={spec.act2CurvePath}
              fill="none"
              stroke={spec.act2Stalled ? "var(--rct-act2)" : "var(--rct-act2-gold)"}
              stroke-width="1.5"
              stroke-linecap="round"
            />
            {spec.act2EndPoint && (
              spec.act2Stalled ? (
                <line
                  x1={spec.act2EndPoint.x}
                  y1={spec.act2EndPoint.y - 2.6}
                  x2={spec.act2EndPoint.x}
                  y2={spec.act2EndPoint.y + 2.6}
                  stroke="var(--rct-act2)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              ) : (
                <circle
                  cx={spec.act2EndPoint.x}
                  cy={spec.act2EndPoint.y}
                  r="2.1"
                  fill="var(--rct-act2)"
                  stroke="var(--rct-sky-mid)"
                  stroke-width="0.6"
                />
              )
            )}
          </g>
        )}
      </svg>

      {showLabels && (
        <div class="rct-overlay-meta" aria-hidden="true">
          <span class="rct-chip is-footprint">
            {spec.footprintLabel}
            <code class="rct-chip-num">N={spec.agentCount}</code>
          </span>
          <span class={`rct-chip is-act2${spec.act2HasContinuation ? (spec.act2Stalled ? " is-stalled" : " is-active") : " is-none"}`}>
            {act2Badge}
          </span>
        </div>
      )}
    </div>
  );
}
