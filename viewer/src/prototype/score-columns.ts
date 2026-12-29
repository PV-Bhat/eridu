/**
 * OpenERiDU — Sleek Thin Bar-Graph Score Columns (`score-columns.ts`)
 *
 * Sprint 5 Blueprint §6 & §3.4:
 *   - Pure bar-graph data geometry (zero masonry plinths, cornices, gilt trim, or flutes).
 *   - Thin footprints: Agents `2.4 × 2.4`, Total `3.6 × 3.6` (ignores `site.width`).
 *   - Unlit `MeshBasicMaterial({ vertexColors: true, fog: false })` with fixed face shading
 *     baked into vertex colours (`top 1.00`, `±X 0.90`, `±Z 0.78`) multiplied by house colour.
 *   - Trade's obsidian BackSide border (`#151a25`) and zero-based obsidian foot tile (`3.4×0.08×3.4` / `5.0`).
 *   - `niceStep` horizontal scale notches (1, 2, or 5 × 10^n, max 12/bar, skipped in log mode).
 *   - Ink total bar (`#1b2133`), invisible `4.4`-wide pick box, `row.top = h + 0.5`.
 *   - Exposes `getScale(): { agentTick: number; totalTick: number }`.
 */

import {
  BackSide,
  BoxGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Raycaster,
} from "three";
import { getAgentColorIdentity } from "./agent-palette";
import type { ObservatoryState, ResearchDayFrame } from "./types";

export const defaults = {
  columns: true,
  citadel: true,
  logarithmic: false,
  signals: true,
  trade: false,
  policies: false,
  sleep: false,
  pawns: true,
  walkers: true,
  carts: true,
};
export type Layers = typeof defaults;

/** Zero-based bar heights (Sprint 5 Blueprint §6). */
export const AGENT_BASE_HEIGHT = 0.6;
export const CASTLE_BASE_HEIGHT = 0.6;
/** Vertical rise span for an agent reaching the run's Day 100 peak-agent benchmark. */
export const AGENT_RISE_SPAN = 62.0;
/** Vertical rise span for the Total Score bar reaching the run's Day 100 city total. */
export const CASTLE_RISE_SPAN = 76.0;
/** Minimum clearance ensuring the Total bar is strictly taller than every agent bar. */
export const CASTLE_MIN_LEAD = 10.0;

export const AGENT_BAR_WIDTH = 2.4;
export const TOTAL_BAR_WIDTH = 3.6;
export const AGENT_FOOT_WIDTH = 3.4;
export const TOTAL_FOOT_WIDTH = 5.0;
export const FOOT_TILE_HEIGHT = 0.08;
export const PICK_BOX_WIDTH = 4.4;
export const TOTAL_BAR_INK_HEX = 0x1b2133;
export const OBSIDIAN_BORDER_HEX = 0x151a25;

export function showsColumns(s: ObservatoryState) {
  return s.view === "score" || (s.view === "custom" && (s.layers ?? defaults).columns);
}
export function readLayers(query: URLSearchParams): Layers {
  const values = query.get("layers")?.split(",");
  if (!values) return defaults;
  return Object.fromEntries(Object.keys(defaults).map((key) => [key, values.includes(key)])) as Layers;
}

/** Exact net wealth contributed (score added) by an agent above Day-0 starting endowment (default 147). */
export function agentScoreAdded(wealth: number, startWealthPerAgent = 147): number {
  if (!Number.isFinite(wealth)) return 0;
  return Math.max(0, Math.round(wealth - startWealthPerAgent));
}

export function scaled(value: number, peak: number, log: boolean) {
  if (!(peak > 0) || !(value > 0)) return 0;
  return log ? Math.log1p(value) / Math.log1p(peak) : value / peak;
}

/**
 * Monotonic, strictly non-decreasing rise above zero-based foot height.
 */
export function columnRise(value: number, ref: number, span: number, log: boolean): number {
  if (!(ref > 0) || !(value > 0)) return 0;
  if (log) return span * (Math.log1p(value) / Math.log1p(ref));
  if (value <= ref) return span * (value / ref);
  return span + 14 * Math.log2(value / ref);
}

/** Total Score height: always clears the tallest agent bar by `CASTLE_MIN_LEAD`. */
export function cityHeight(
  total: number,
  cityRef: number,
  log: boolean,
  tallestAgentHeight = AGENT_BASE_HEIGHT,
) {
  const raw = CASTLE_BASE_HEIGHT + columnRise(total, Math.max(1, cityRef), CASTLE_RISE_SPAN, log);
  return Math.max(raw, tallestAgentHeight + CASTLE_MIN_LEAD);
}

/** Pure helper: 1, 2, or 5 × 10^n nice scale step (Sprint 5 Blueprint §6). */
export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const pow = Math.pow(10, exp);
  const frac = raw / pow;
  const niceFrac = frac <= 1.5 ? 1 : frac <= 3.5 ? 2 : frac <= 7.5 ? 5 : 10;
  return niceFrac * pow;
}

/** Builds a unit box [0..1] in Y with fixed face shading baked into vertex colours (top 1.0, ±X 0.90, ±Z 0.78). */
function buildShadedUnitBarGeometry(): BoxGeometry {
  const geo = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const norm = geo.getAttribute("normal");
  const count = norm.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    let shade = 0.78; // ±Z faces
    if (ny > 0.5) shade = 1.0; // top face
    else if (ny < -0.5) shade = 0.7; // bottom face
    else if (Math.abs(nx) > 0.5) shade = 0.9; // ±X faces
    cols[i * 3] = shade;
    cols[i * 3 + 1] = shade;
    cols[i * 3 + 2] = shade;
  }
  geo.setAttribute("color", new Float32BufferAttribute(cols, 3));
  return geo;
}

export interface ScoreColumnUpdateOptions {
  /** Fixed Act I Day 100 city total score for the active run so heights never shrink day-to-day. */
  runScaleScore?: number;
  /** Only the city total is measured during machine playback. */
  machineScoreMultiplier?: number;
  /** Explicit phase takes precedence over inferring growth from the multiplier. */
  act2CityTotalOnly?: boolean;
  /** Exact continuation point when the episode supplies a recorded day. */
  recordedCityTotal?: number;
}

export type Site = { x: number; z: number; width: number };

export function createScoreColumns() {
  const group = new Group();
  group.name = "Recorded wealth · bar graph";
  group.visible = false;

  const barGeo = buildShadedUnitBarGeometry();
  const unitBoxGeo = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const centeredBoxGeo = new BoxGeometry(1, 1, 1);

  const barMat = new MeshBasicMaterial({ vertexColors: true, fog: false });
  const borderMat = new MeshBasicMaterial({ color: OBSIDIAN_BORDER_HEX, side: BackSide, fog: false });
  const footMat = new MeshBasicMaterial({ color: OBSIDIAN_BORDER_HEX, fog: false });
  const notchMat = new MeshBasicMaterial({ color: 0xffffff, fog: false });
  const pickMat = new MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
    fog: false,
  });

  const capacity = 256;
  const notchCapacity = 512;

  const bars = new InstancedMesh(barGeo, barMat, capacity);
  const borders = new InstancedMesh(unitBoxGeo, borderMat, capacity);
  const feet = new InstancedMesh(unitBoxGeo, footMat, capacity);
  const notches = new InstancedMesh(centeredBoxGeo, notchMat, notchCapacity);
  const pickBoxes = new InstancedMesh(unitBoxGeo, pickMat, capacity);

  const meshes = [bars, borders, feet, notches, pickBoxes];
  const matrix = new Matrix4();
  const color = new Color();

  // Pre-allocate instanceColor buffers at init so shader prewarm compiles USE_INSTANCING_COLOR
  bars.setColorAt(0, color.setHex(0xffffff));
  notches.setColorAt(0, color.setHex(0xffffff));

  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
  }

  type Column = Site & {
    seat: string;
    value: number;
    height: number;
    target: number;
    hex: number;
    top: number;
    barWidth: number;
    footWidth: number;
    ref: number;
    span: number;
    tick: number;
  };
  const markers = new Map<string, Column>();
  let rows: Column[] = [];
  let source = "";
  let elapsed = 0;
  let fallbackCityRef = 0;
  let fallbackAgentRef = 0;
  let currentLogMode = false;
  let currentAgentTick = 100;
  let currentTotalTick = 1000;

  function paint() {
    let i = 0;
    let notchCount = 0;

    for (const row of rows) {
      const { x, z, barWidth: w, footWidth: fw, height: h } = row;
      const safeH = Math.max(0.05, h);

      // Obsidian foot tile at y = 0 (3.4×0.08×3.4 agent, 5.0×0.08×5.0 total)
      matrix.makeScale(fw, FOOT_TILE_HEIGHT, fw).setPosition(x, 0, z);
      feet.setMatrixAt(i, matrix);

      // Bar shaft standing on the foot tile
      matrix.makeScale(w, safeH, w).setPosition(x, FOOT_TILE_HEIGHT, z);
      bars.setMatrixAt(i, matrix);

      // Trade's obsidian BackSide border: (w + 0.16, h + 0.08, w + 0.16)
      matrix.makeScale(w + 0.16, safeH + 0.08, w + 0.16).setPosition(x, FOOT_TILE_HEIGHT, z);
      borders.setMatrixAt(i, matrix);

      // Invisible 4.4-wide pick box for effortless clicking on thin bars
      const pw = Math.max(PICK_BOX_WIDTH, w + 0.8);
      matrix.makeScale(pw, Math.max(2.0, safeH + 0.5), pw).setPosition(x, 0, z);
      pickBoxes.setMatrixAt(i, matrix);

      // Horizontal scale notches (max 12 per bar; skipped in log mode)
      if (!currentLogMode && row.tick > 0 && row.value > row.tick) {
        const maxNotches = Math.min(12, Math.floor((row.value - 1e-6) / row.tick));
        color.setHex(row.hex).multiplyScalar(0.62);
        const baseH = row.seat === "castle" ? CASTLE_BASE_HEIGHT : AGENT_BASE_HEIGHT;
        const maxNotchY = FOOT_TILE_HEIGHT + safeH - 0.14;
        for (let k = 1; k <= maxNotches && notchCount < notchCapacity; k++) {
          const valAtTick = k * row.tick;
          const y = FOOT_TILE_HEIGHT + baseH + columnRise(valAtTick, row.ref, row.span, false);
          if (y >= maxNotchY) break;
          matrix.makeScale(w + 0.02, 0.07, w + 0.02).setPosition(x, y, z);
          notches.setMatrixAt(notchCount, matrix);
          notches.setColorAt(notchCount, color);
          notchCount++;
        }
      }

      row.top = safeH + 0.5;
      i++;
    }

    bars.count = i;
    borders.count = i;
    feet.count = i;
    pickBoxes.count = i;
    notches.count = notchCount;

    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
    if (notches.instanceColor) notches.instanceColor.needsUpdate = true;
  }

  function update(
    frame: ResearchDayFrame,
    state: ObservatoryState,
    sites: Map<string, Site>,
    opts?: ScoreColumnUpdateOptions,
  ) {
    const layers = state.layers ?? defaults;
    currentLogMode = Boolean(layers.logarithmic);
    const sameRun = source === frame.sourceId;
    if (!sameRun) {
      fallbackCityRef = 0;
      fallbackAgentRef = 0;
    }

    const nAgents = Math.max(1, frame.agents.length);
    const startPerAgent =
      typeof frame.startWealth === "number" && frame.startWealth >= 0 && frame.agents.length > 0
        ? frame.startWealth / frame.agents.length
        : 147;
    const multiplier = opts?.machineScoreMultiplier ?? 1;
    const mult = Number.isFinite(multiplier) ? Math.max(0, multiplier) : 1;
    const cityOnly = opts?.act2CityTotalOnly ?? (mult > 1);
    const addedValues = cityOnly ? [] : frame.agents.map(a => agentScoreAdded(a.wealth, startPerAgent));
    const maxTodayAdded = Math.max(0, ...addedValues);
    const cityTotal = Math.max(0, Math.round(opts?.recordedCityTotal ?? frame.score * mult));

    let cityRef: number;
    let agentRef: number;
    if (opts?.runScaleScore && Number.isFinite(opts.runScaleScore) && opts.runScaleScore > 0) {
      cityRef = Math.max(100, opts.runScaleScore);
      agentRef = Math.max(
        50,
        nAgents <= 1 ? cityRef : Math.min(cityRef, (cityRef / nAgents) * Math.min(nAgents, 2.2)),
      );
    } else {
      fallbackCityRef = Math.max(fallbackCityRef, cityTotal, 100);
      fallbackAgentRef = Math.max(fallbackAgentRef, maxTodayAdded, 1);
      cityRef = fallbackCityRef;
      agentRef = fallbackAgentRef;
    }

    currentAgentTick = niceStep(agentRef / 5);
    currentTotalTick = niceStep(cityRef / 5);

    rows = [];
    function append(
      seat: string,
      value: number,
      target: number,
      hex: number,
      barWidth: number,
      footWidth: number,
      ref: number,
      span: number,
      tick: number,
    ) {
      const site = sites.get(seat);
      if (!site || rows.length === capacity) return;
      const previous = sameRun ? markers.get(seat) : undefined;
      const row: Column = {
        ...site,
        width: barWidth,
        seat,
        value,
        target,
        hex,
        height: previous?.height ?? target,
        top: 0,
        barWidth,
        footWidth,
        ref,
        span,
        tick,
      };
      bars.setColorAt(rows.length, color.setHex(hex));
      rows.push(row);
    }

    let tallestAgentHeight = AGENT_BASE_HEIGHT;
    if (!cityOnly && showsColumns(state)) {
      frame.agents.forEach((a, i) => {
        const val = addedValues[i] ?? 0;
        const house = getAgentColorIdentity(a.seat, a.index ?? i);
        const h = AGENT_BASE_HEIGHT + columnRise(val, agentRef, AGENT_RISE_SPAN, layers.logarithmic);
        if (h > tallestAgentHeight) tallestAgentHeight = h;
        append(
          a.seat,
          val,
          h,
          Number.parseInt(house.baseHex.slice(1), 16),
          AGENT_BAR_WIDTH,
          AGENT_FOOT_WIDTH,
          agentRef,
          AGENT_RISE_SPAN,
          currentAgentTick,
        );
      });
    }
    if (layers.citadel && (state.view === "score" || state.view === "custom")) {
      const cHeight = cityHeight(cityTotal, cityRef, layers.logarithmic, tallestAgentHeight);
      append(
        "castle",
        cityTotal,
        cHeight,
        TOTAL_BAR_INK_HEX,
        TOTAL_BAR_WIDTH,
        TOTAL_FOOT_WIDTH,
        cityRef,
        CASTLE_RISE_SPAN,
        currentTotalTick,
      );
    }
    source = frame.sourceId;
    markers.clear();
    rows.forEach((row) => markers.set(row.seat, row));
    if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
    group.visible = rows.length > 0;
    elapsed = 0;
    paint();
  }

  function animate(dt: number) {
    if (!rows.length || elapsed >= 0.26) return false;
    const fraction = Math.min(1, dt / (0.26 - elapsed));
    elapsed += dt;
    let changed = false;
    for (const row of rows) {
      if (row.height !== row.target) {
        row.height += (row.target - row.height) * (1 - (1 - fraction) ** 2);
        changed = true;
      }
    }
    if (changed) paint();
    return changed;
  }

  function hit(ray: Raycaster) {
    if (!rows.length) return null;
    const nearest = ray.intersectObjects([pickBoxes, bars], false)[0];
    return nearest?.instanceId == null ? null : rows[nearest.instanceId]?.seat ?? null;
  }

  function getScale(): { agentTick: number; totalTick: number } {
    return {
      agentTick: currentLogMode ? 0 : currentAgentTick,
      totalTick: currentLogMode ? 0 : currentTotalTick,
    };
  }

  return {
    group,
    markers,
    animate,
    update,
    hit,
    getScale,
    dispose() {
      for (const mesh of meshes) {
        mesh.dispose();
      }
      barGeo.dispose();
      unitBoxGeo.dispose();
      centeredBoxGeo.dispose();
      barMat.dispose();
      borderMat.dispose();
      footMat.dispose();
      notchMat.dispose();
      pickMat.dispose();
    },
  };
}
