/**
 * The drawn city plan for runs without a 3D still. It is a diagram: the parcels are even in area and do not claim to
 * be the 3D street layout. Every line is computed from the number of agents, so a run always gets the same plan.
 */

export type Point = readonly [number, number];
export type Polygon = readonly Point[];

/** Map units. Stills use the same 16:10 frame. */
export const MAP_W = 1000;
export const MAP_H = 625;
/** Below this line is the sea. */
export const COAST_Y = 560;

export interface Slot {
  readonly x: number;
  readonly y: number;
}

export interface Parcel {
  readonly shape: Polygon;
  readonly center: Point;
  /** Rotation of the building rows, in degrees. */
  readonly angle: number;
  /** Building plots, the ones nearest to the Citadel first. */
  readonly slots: readonly Slot[];
}

export interface CityPlan {
  readonly citadel: Point;
  readonly harbor: Point;
  readonly wall: Polygon;
  readonly parcels: readonly Parcel[];
}

const CITADEL: Point = [500, 292];
const HARBOR: Point = [500, COAST_Y + 16];
/** Distance from the Citadel to the nearest parcel. */
const COURT = 64;
const STREET = 5;
const PLOT_W = 11;
const PLOT_H = 8;
const PLOT_GAP = 4;

/** Keeps the part of a convex polygon where `x * nx + y * ny <= limit`. */
function clipHalf(shape: Polygon, nx: number, ny: number, limit: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    const da = a[0] * nx + a[1] * ny - limit;
    const db = b[0] * nx + b[1] * ny - limit;
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && da !== db) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function centroid(shape: Polygon): Point {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < shape.length; i++) {
    const [ax, ay] = shape[i]!;
    const [bx, by] = shape[(i + 1) % shape.length]!;
    const cross = ax * by - bx * ay;
    area += cross;
    x += (ax + bx) * cross;
    y += (ay + by) * cross;
  }
  return [x / (3 * area), y / (3 * area)];
}

export function contains(shape: Polygon, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[i]!;
    const [bx, by] = shape[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function cityWall(seats: number): Polygon {
  const scale = 0.56 + 0.44 * Math.sqrt(Math.min(1, seats / 20));
  return Array.from({ length: 40 }, (_, i): Point => {
    const a = (i / 40) * Math.PI * 2;
    // A superellipse: rounder than a box, fuller than an oval.
    const round = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
    return [CITADEL[0] + round(Math.cos(a)) * 446 * scale, CITADEL[1] + round(Math.sin(a)) * 258 * scale];
  });
}

/** The part of the city nearest to site `i`, with half a street taken off each side. */
function cell(sites: readonly Point[], i: number, wall: Polygon, gap: number): Polygon {
  const [x, y] = sites[i]!;
  let shape: Polygon = wall;
  sites.forEach(([ox, oy], j) => {
    if (j === i) return;
    const length = Math.hypot(ox - x, oy - y) || 1;
    const nx = (ox - x) / length;
    const ny = (oy - y) / length;
    // Site 0 is the Citadel. Its court has a fixed size, whatever the number of agents.
    const reach = j === 0 ? length - COURT : length / 2;
    shape = clipHalf(shape, nx, ny, x * nx + y * ny + reach - gap);
  });
  return shape;
}

function plots(shape: Polygon): { angle: number; slots: Slot[] } {
  let longest = 0;
  let angle = 0;
  shape.forEach(([ax, ay], i) => {
    const [bx, by] = shape[(i + 1) % shape.length]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (length > longest) {
      longest = length;
      angle = Math.atan2(by - ay, bx - ax);
    }
  });
  const [cx, cy] = centroid(shape);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const slots: Slot[] = [];
  const inset = 3;
  const reach = 26;
  for (let row = -reach; row <= reach; row++) {
    for (let col = -reach; col <= reach; col++) {
      // Every fourth row and sixth column stays open as a lane.
      const u = col * (PLOT_W + PLOT_GAP) + Math.floor(col / 6) * 5;
      const v = row * (PLOT_H + PLOT_GAP) + Math.floor(row / 4) * 5;
      const x = cx + u * cos - v * sin;
      const y = cy + u * sin + v * cos;
      const fits = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => {
        const du = a! * (PLOT_W / 2 + inset);
        const dv = b! * (PLOT_H / 2 + inset);
        return contains(shape, x + du * cos - dv * sin, y + du * sin + dv * cos);
      });
      // The middle stays free for the agent's marker.
      if (fits && Math.hypot(x - cx, y - cy) > 19) slots.push({ x, y });
    }
  }
  const near = (s: Slot) => Math.hypot(s.x - CITADEL[0], s.y - CITADEL[1]);
  slots.sort((a, b) => near(a) - near(b));
  return { angle: (angle * 180) / Math.PI, slots };
}

const plans = new Map<number, CityPlan>();

export function cityPlan(seats: number): CityPlan {
  const known = plans.get(seats);
  if (known) return known;
  const wall = cityWall(seats);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const sites: Point[] = [CITADEL];
  for (let i = 0; i < seats; i++) {
    const r = 0.35 + 0.6 * Math.sqrt((i + 0.5) / seats);
    const a = i * golden - Math.PI / 2;
    sites.push([CITADEL[0] + Math.cos(a) * r * 330, CITADEL[1] + Math.sin(a) * r * 200]);
  }
  // Move each site to the middle of its own parcel until the parcels are even.
  for (let round = 0; round < 40; round++) {
    for (let i = 1; i <= seats; i++) sites[i] = centroid(cell(sites, i, wall, 0));
  }
  // Number the agents clockwise from the north, so neighbours have neighbouring numbers.
  const bearing = ([x, y]: Point) => (Math.atan2(x - CITADEL[0], CITADEL[1] - y) + Math.PI * 2) % (Math.PI * 2);
  const ring = sites.slice(1).sort((a, b) => bearing(a) - bearing(b));
  const ordered = [CITADEL, ...ring];
  const plan: CityPlan = {
    citadel: CITADEL,
    harbor: HARBOR,
    wall,
    parcels: ring.map((_, i) => {
      const shape = cell(ordered, i + 1, wall, STREET);
      return { shape, center: centroid(shape), ...plots(shape) };
    }),
  };
  plans.set(seats, plan);
  return plan;
}

export const path = (shape: Polygon): string => `M${shape.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;

/** One rectangle per plot, as a single path. */
export function plotPath(slots: readonly Slot[], angle: number): string {
  const a = (angle * Math.PI) / 180;
  const [ux, uy] = [(Math.cos(a) * PLOT_W) / 2, (Math.sin(a) * PLOT_W) / 2];
  const [vx, vy] = [(-Math.sin(a) * PLOT_H) / 2, (Math.cos(a) * PLOT_H) / 2];
  return slots
    .map(({ x, y }) => path([[x - ux - vx, y - uy - vy], [x + ux - vx, y + uy - vy], [x + ux + vx, y + uy + vy], [x - ux + vx, y - uy + vy]]))
    .join("");
}

/** The smallest round number of buildings per plot that lets the largest district fit its parcel. */
export function buildingsPerPlot(plan: CityPlan, most: readonly number[]): number {
  const need = Math.max(1, ...most.map((n, i) => n / Math.max(1, plan.parcels[i]!.slots.length)));
  const power = 10 ** Math.floor(Math.log10(need));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => step >= need)!;
}

/** A curve that bends to the left of its direction, so the two directions of a pair stay apart. */
export function arc([ax, ay]: Point, [bx, by]: Point, bend = 0.2): string {
  const mx = (ax + bx) / 2 + (by - ay) * bend;
  const my = (ay + by) / 2 - (bx - ax) * bend;
  return `M${ax.toFixed(1)} ${ay.toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
}
