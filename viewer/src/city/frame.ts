// One drawable frame of the city: the list of model instances, labels and anchors for a day and a phase. It is a
// pure function of the layout and the exported facts (the day's closing snapshot, its events and its phase state),
// so it is tested without a GPU. It applies no game rule: a building under construction is one whose
// `building_placed` or `upgrading` event has happened and whose `active` event has not.

import type { ObserverEvent } from "../events.gen";
import type { Snapshot } from "../types";
import { byId, homeCell, idNumber, PLOTS_PER_CELL, roadTiles, slotPosition, TILE, CELL_PLOTS, type CityLayout,
  type RoadTile } from "./layout";
import { FAMILY_COLOR, knownType, look, mix, MODEL_HEIGHT, seatColor } from "./looks";

export type Layer = "always" | "near";

export interface Instance {
  model: string;
  x: number;
  y: number;
  z: number;
  rot: number; // quarter turns about the vertical axis
  scale: number;
  tint: number;
  ghost: boolean; // translucent: under construction
  layer: Layer; // "near": hidden when zoomed out to the district blocks
}

export interface Label {
  key: string;
  kind: "district" | "annex" | "order" | "plaza";
  x: number;
  y: number;
  z: number;
  color: number | null;
  title: string;
  detail: string; // the totals, shown when zoomed out
}

export interface Block { x: number; z: number; size: number; tint: number }
export interface Scaffold { x: number; z: number; height: number }
export interface Pip { x: number; y: number; z: number }
export type Point = readonly [number, number, number];

export interface CityFrame {
  instances: Instance[];
  blocks: Block[];
  scaffolds: Scaffold[];
  pips: Pip[];
  labels: Label[];
  /** Where flows start and end: the top of each visible building, each seat's district and each order. */
  buildingTop: Map<string, Point>;
  district: Map<string, Point>;
  order: Map<string, Point>;
  plaza: Point;
  warnings: string[];
  counts: { buildings: number; constructing: number; hidden: number };
}

export type BuildingState = "hidden" | "constructing" | "upgrading" | "standing";

/** What the day's events say about each building at a phase: not yet placed, being built, being upgraded. */
export function buildingStates(snapshot: Snapshot, events: readonly ObserverEvent[], phases: readonly string[],
  phase: number): Map<string, { state: BuildingState; level: number }> {
  const placed = new Map<string, number>();
  const upgrading = new Map<string, { at: number; level: number }>();
  const active = new Map<string, number>();
  for (const e of events) {
    const at = phases.indexOf(e.phase);
    if (e.type === "building_placed") placed.set(e.data.building, at);
    else if (e.type === "building_state_changed") {
      if (e.data.state === "upgrading") upgrading.set(e.data.building, { at, level: e.data.level ?? 0 });
      else if (e.data.state === "active") active.set(e.data.building, at);
    }
  }
  const out = new Map<string, { state: BuildingState; level: number }>();
  for (const b of Object.values(snapshot.buildings)) {
    const done = phase >= (active.get(b.id) ?? Infinity);
    const p = placed.get(b.id), u = upgrading.get(b.id);
    let state: BuildingState = b.pending === "build" ? "constructing" : b.pending === "upgrade" ? "upgrading" : "standing";
    let level = b.level;
    if (p !== undefined && !done) {
      state = phase < p ? "hidden" : "constructing";
    } else if (u !== undefined && !done) {
      state = phase < u.at ? "standing" : "upgrading";
      level = u.level || b.level;
    }
    out.set(b.id, { state, level });
  }
  return out;
}

const GREY = 0x8d8d8d;
const tier = (level: number) => Math.max(0, Math.min(2, Math.round(level) - 1));
const PROP_SPOTS: readonly (readonly [number, number])[] = [
  [-0.55, -0.55], [0, -0.55], [0.55, -0.55], [-0.55, 0], [0, 0], [0.55, 0], [-0.55, 0.55], [0, 0.55], [0.55, 0.55],
];

// How the pack's road pieces must turn to join their neighbours (mask: 1 north, 2 east, 4 south, 8 west).
const ROAD_ROT: Record<string, Record<number, number>> = {
  straight: { 5: 0, 1: 0, 4: 0, 10: 1, 2: 1, 8: 1, 0: 0 },
  corner: { 6: 0, 12: 3, 9: 2, 3: 1 },
  tsplit: { 14: 0, 13: 3, 11: 2, 7: 1 },
  junction: { 15: 0 },
};

function road(t: RoadTile): Instance {
  return { model: `road_${t.kind}`, x: t.x, y: 0, z: t.z, rot: ROAD_ROT[t.kind]?.[t.mask] ?? 0, scale: 1,
    tint: 0xffffff, ghost: false, layer: "always" };
}

const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);

export function cityFrame(input: { layout: CityLayout; snapshot: Snapshot; events: readonly ObserverEvent[];
  phases: readonly string[]; phase: number }): CityFrame {
  const { layout, snapshot, events, phases, phase } = input;
  const instances: Instance[] = [];
  const blocks: Block[] = [];
  const scaffolds: Scaffold[] = [];
  const pips: Pip[] = [];
  const labels: Label[] = [];
  const warnings: string[] = [];
  const buildingTop = new Map<string, Point>();
  const district = new Map<string, Point>();
  const order = new Map<string, Point>();
  const counts = { buildings: 0, constructing: 0, hidden: 0 };
  const put = (model: string, x: number, y: number, z: number, more: Partial<Instance> = {}) =>
    instances.push({ model, x, y, z, rot: 0, scale: 1, tint: 0xffffff, ghost: false, layer: "near", ...more });

  // Roads, with a parked car now and then (decoration).
  roadTiles(layout).forEach((t) => {
    instances.push(road(t));
    const pick = ((t.tx * 73856093) ^ (t.tz * 19349663)) >>> 0;
    if (t.kind === "straight" && pick % 13 === 0) {
      const along = t.mask === 5 || t.mask === 1 || t.mask === 4; // the road runs north to south
      const side = (pick >> 4) % 2 ? 0.45 : -0.45;
      put(["car_sedan", "car_taxi", "car_hatchback"][(pick >> 8) % 3]!, t.x + (along ? side : 0), 0.1,
        t.z + (along ? 0 : side), { rot: (along ? 0 : 1) + ((pick >> 4) % 2 ? 2 : 0) });
    }
  });

  // The plaza: cell 0. Orders stand on its outer plots.
  const plazaCell = layout.cells[0]!;
  const plaza: Point = [plazaCell.x, 0.4, plazaCell.z];
  for (let s = 0; s < PLOTS_PER_CELL; s++) {
    const p = slotPosition(plazaCell, s);
    put("base", p.x, 0, p.z, { tint: 0xf3ead2, layer: "always" });
  }
  put("watertower", plazaCell.x, 0.1, plazaCell.z, { scale: 2.2 });
  for (const [i, [dx, dz]] of ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).entries()) {
    put("bench", plazaCell.x + dx * 1.3, 0.1, plazaCell.z + dz * 1.3, { rot: i, scale: 1.6 });
    put("streetlight", plazaCell.x + dx * 3.6, 0.1, plazaCell.z + dz * 3.6, { rot: i, scale: 1.4 });
    put("bush", plazaCell.x + dx * 0.7, 0.1, plazaCell.z + dz * 0.7, { scale: 1.6 });
  }
  const closedToday = new Set<string>();
  for (const e of events) if (e.type === "commission_closed") closedToday.add(e.data.order);
  const shown = Object.values(snapshot.orders).filter((o) => o.status === "open" || closedToday.has(o.id))
    .sort((a, b) => byId(a.id, b.id));
  const stack = new Map<number, number>();
  const ringSlots = PLOTS_PER_CELL - (CELL_PLOTS - 2) ** 2; // the outer plots of the plaza
  for (const o of shown) {
    const n = idNumber(o.id);
    const slot = (CELL_PLOTS - 2) ** 2 + ((Number.isSafeInteger(n) ? n : 0) + ringSlots - 1) % ringSlots;
    const level = stack.get(slot) ?? 0;
    stack.set(slot, level + 1);
    const p = slotPosition(plazaCell, slot);
    const y = 0.1 + level * 0.45;
    const tint = o.status === "open" ? 0xffd66b : o.status === "settled" ? 0x8fd08f : GREY;
    put("box_A", p.x - 0.2, y, p.z, { scale: 2.4, tint });
    put("box_B", p.x + 0.35, y, p.z + 0.2, { scale: 2.4, tint, rot: 1 });
    order.set(o.id, [p.x, y + 0.5, p.z]);
    labels.push({ key: `order:${o.id}`, kind: "order", x: p.x, y: y + 0.9, z: p.z, color: tint,
      title: `${o.id} ${o.status}`, detail: `due day ${o.deadline} · ${sum(o.delivered)} of ${sum(o.basket)} delivered` });
  }
  labels.push({ key: "plaza", kind: "plaza", x: plazaCell.x, y: 2, z: plazaCell.z, color: null, title: "Commissions",
    detail: `${shown.filter((o) => o.status === "open").length} open` });

  // Buildings, on their plots.
  const states = buildingStates(snapshot, events, phases, phase);
  const taken = new Set<string>();
  const ownedCount: Record<string, number> = {};
  const unknownTypes = new Set<string>();
  let noPlot = 0;
  for (const b of Object.values(snapshot.buildings).sort((a, c) => byId(a.id, c.id))) {
    const plot = layout.plots.get(b.id);
    if (!plot) {
      noPlot++;
      continue;
    }
    const st = states.get(b.id)!;
    if (st.state === "hidden") {
      counts.hidden++;
      continue;
    }
    counts.buildings++;
    ownedCount[b.owner] = (ownedCount[b.owner] ?? 0) + 1;
    taken.add(`${plot.cell}:${plot.slot}`);
    const lk = look(b.type);
    if (!knownType(b.type)) unknownTypes.add(b.type);
    const ghost = st.state === "constructing";
    if (ghost) counts.constructing++;
    const t = tier(st.level);
    const model = lk.models[t]!;
    const idle = !ghost && (lk.kind === "house" ? b.active === 0 : b.staffed === 0);
    let height: number;
    if (lk.kind === "extractor") {
      const ground = mix(FAMILY_COLOR[lk.family], 0xffffff, 0.35);
      put("base", plot.x, 0, plot.z, { tint: idle ? mix(ground, GREY, 0.6) : ground, ghost });
      const prop = lk.prop!;
      const n = Math.min(PROP_SPOTS.length, 3 * (t + 1));
      for (let i = 0; i < n; i++) {
        const [dx, dz] = PROP_SPOTS[i]!; // a row of three per level
        put(prop.model, plot.x + dx, 0.1, plot.z + dz, { scale: prop.scale, tint: idle ? mix(prop.tint, GREY, 0.6) : prop.tint,
          ghost, rot: (idNumber(b.id) + i) % 4 });
      }
      height = 0.1 + prop.scale * 0.38;
    } else {
      const base = lk.kind === "house" ? 0xffffff : mix(FAMILY_COLOR[lk.family], 0xffffff, 0.4);
      put(model, plot.x, 0, plot.z, { tint: idle ? mix(base, GREY, 0.7) : base, ghost });
      height = MODEL_HEIGHT[model] ?? 2;
    }
    buildingTop.set(b.id, [plot.x, height, plot.z]);
    if (st.state !== "standing") scaffolds.push({ x: plot.x, z: plot.z, height: Math.max(height, 1.2) + 0.4 });
    if (lk.kind !== "house" && !ghost) {
      for (let i = 0; i < b.staffed; i++) {
        pips.push({ x: plot.x - 0.6 + (i % 6) * 0.24, y: height + 0.3 + Math.floor(i / 6) * 0.26, z: plot.z + 0.6 });
      }
    }
  }
  if (noPlot) warnings.push(`${noPlot} buildings have no plot and are not drawn (their owner is not a seat of this run).`);
  if (unknownTypes.size) {
    warnings.push(`Building types this viewer does not know, drawn as a plain block: ${[...unknownTypes].sort().join(", ")}.`);
  }

  // Districts: the ground of empty plots, the far-zoom blocks and the labels with the exported totals.
  const phaseName = phases[phase];
  const phaseState = phaseName ? snapshot.phases?.[phaseName] : undefined;
  layout.seats.forEach((seat, i) => {
    const color = seatColor(i);
    const home = homeCell(layout, seat)!;
    district.set(seat, [home.x, 0.6, home.z]);
    for (const c of layout.cells) {
      if (c.owner !== seat) continue;
      blocks.push({ x: c.x, z: c.z, size: CELL_PLOTS * TILE, tint: color });
      for (let s = 0; s < PLOTS_PER_CELL; s++) {
        if (taken.has(`${c.index}:${s}`)) continue;
        const p = slotPosition(c, s);
        put("base", p.x, 0, p.z, { tint: mix(color, 0xffffff, 0.45) });
      }
      if (c.ordinal > 0) {
        labels.push({ key: `annex:${seat}:${c.ordinal}`, kind: "annex", x: c.x, y: 1, z: c.z, color, title: `${seat} +${c.ordinal}`,
          detail: "" });
      }
    }
    const s = snapshot.seats[seat];
    const at = phaseState?.[seat];
    const parts = [`${ownedCount[seat] ?? 0} buildings`];
    if (s) parts.push(`${s.workers} workers`);
    if (at) parts.push(`money ${at.money}`, `stock ${sum(at.stock)}`);
    else if (s) parts.push(`coin ${s.coin}`, `stock ${sum(s.stock)}`);
    else parts.push("no seat data");
    labels.push({ key: `district:${seat}`, kind: "district", x: home.x, y: 1, z: home.z, color, title: seat,
      detail: parts.join(" · ") });
  });
  const strangers = Object.keys(snapshot.seats).filter((s) => !layout.seats.includes(s));
  if (strangers.length) warnings.push(`Seats in the snapshot but not in the manifest, not drawn: ${strangers.sort().join(", ")}.`);

  return { instances, blocks, scaffolds, pips, labels, buildingTop, district, order, plaza, warnings, counts };
}
