/** Run geometry is immutable. Only the extent of the dressed waterfront changes with playback. */
type Point = { x: number; z: number };
type Arm = Point & { length: number; tip: Point };
export interface WorldPlan {
  kind: "coastal" | "valley";
  seed: number;
  nSeats: number;
  R: number;
  seaLevel: number;
  seafrontZ: number;
  seafrontHalfWidth: number;
  eastCoastX: number;
  canalX: number;
  canalRange: readonly [number, number];
  canalCenterX(z: number): number;
  canalHalfWidth(z: number): number;
  isWater(x: number, z: number, margin?: number): boolean;
  harbor: Point & { width: number; depth: number; quay: Point };
  moles: readonly [Arm, Arm];
  piers: readonly Arm[];
  lighthouse: Point & { tier: 1 | 2 | 3 };
  anchors: Record<"citadel" | "harborMouth" | "canalHead" | "lighthouse" | "offshore" |
    "seafront" | "royalBridge" | "overview" | "macro", Point>;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const blockWidth = 26;
// The forum occupies the two central blocks. Its perimeter cannot carry a canal.
const axis = Math.min(-2, Math.round(-34 / blockWidth)) * blockWidth;

export function coastalPlan(nSeats: number, maxBuiltRadius: number, seed: number, graphExtentRadius = 0): WorldPlan {
  const root = Math.sqrt(Math.max(1, nSeats));
  const R = Math.max(140 + 50 * root + Math.max(0, maxBuiltRadius - 38), graphExtentRadius);
  const z = .42 * R, head = -.30 * R, east = 1.30 * R + 60;
  const chord = Math.sqrt(R * R - z * z);
  const h = clamp(11 + .6 * root, 11.5, 18);
  const harbor = { x: axis, z, width: 3 * h, depth: .10 * R, quay: { x: axis + blockWidth, z: z - 9 } };
  const arm = (x: number, z: number, length: number): Arm => ({ x, z, length, tip: { x, z: z + length } });
  const mole = (side: number) => arm(axis + side * harbor.width / 2, z + harbor.depth, .16 * R);
  const count = clamp(Math.round(root), 1, 10);
  const piers = Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? -1 : 1;
    const start = axis + side * (harbor.width / 2 + 8);
    const slots = side > 0 ? Math.ceil(count / 2) : Math.floor(count / 2);
    return arm(start + (side * chord - start) * (Math.floor(i / 2) + 1) / (slots + 1), z, 18 + 2 * root);
  });
  const lighthouse: WorldPlan["lighthouse"] = { x: east - 20, z: z + .08 * R, tier: nSeats < 5 ? 1 : nSeats < 20 ? 2 : 3 };
  return {
    kind: "coastal", seed, nSeats, R, seaLevel: -.58, seafrontZ: z, seafrontHalfWidth: chord,
    eastCoastX: east, canalX: axis, canalRange: [head, z],
    canalCenterX: () => axis, canalHalfWidth: () => h,
    isWater(x, v, margin = 0) {
      const d = Math.abs(x - axis);
      return v > z - margin || x > east - margin ||
        (v >= head - margin && d < h + margin) ||
        (Math.abs(v - head) < 2 * h + margin && d < 2 * h + margin);
    },
    harbor, moles: [mole(-1), mole(1)], piers, lighthouse,
    anchors: {
      citadel: { x: 0, z: 0 }, royalBridge: { x: axis, z: 0 },
      harborMouth: { x: axis, z }, canalHead: { x: axis, z: head }, lighthouse,
      offshore: { x: .12 * R, z: z + .82 * R }, seafront: { x: chord * .35, z },
      overview: { x: 0, z: z * .25 }, macro: { x: 0, z: 0 },
    },
  };
}

export function valleyPlan(seed: number): WorldPlan {
  const canalCenterX = (z: number) => -34 + Math.sin(z * .0048) * 68 + Math.sin(z * .0115 + .65) * 22;
  const canalHalfWidth = (z: number) => 11.5 + Math.sin(z * .009 + 1.1) * 1.8;
  const plan = coastalPlan(1, 38, seed);
  const quay = { x: canalCenterX(-15) + canalHalfWidth(-15) + 1.35, z: -15 };
  return { ...plan, kind: "valley", canalX: canalCenterX(0), canalRange: [-1600, 1600],
    canalCenterX, canalHalfWidth, piers: [],
    harbor: { ...plan.harbor, ...quay, quay },
    anchors: { ...plan.anchors, harborMouth: quay, royalBridge: { x: canalCenterX(18), z: 18 } },
    isWater: (x, z, margin = 0) => Math.abs(x - canalCenterX(z)) < canalHalfWidth(z) + margin };
}

const valley = typeof location !== "undefined" && new URLSearchParams(location.search).get("world") === "valley";
let active = valley ? valleyPlan(1337) : coastalPlan(1, 38, 1337);
export function getActiveWorldPlan(): WorldPlan { return active; }
export function setActiveWorldPlan(plan: WorldPlan): void { active = plan; }

// Keep a high-water mark within a forward playback, resetting on rewind or a new recording.
const growth = new WeakMap<WorldPlan, { day: number; source: string; fraction: number }>();
export function coastGrowth(plan: WorldPlan): number { return growth.get(plan)?.fraction ?? 1; }
export function updateCoastGrowth(plan: WorldPlan, source: string, day: number, footprint: number): number {
  const last = growth.get(plan);
  const previous = last && last.source === source && last.day <= day ? last.fraction : 0;
  const maturity = clamp((day - 1) / 99, 0, 1);
  const fraction = Math.max(previous, maturity, Math.min(footprint / plan.R, Math.sqrt(maturity)));
  growth.set(plan, { day, source, fraction });
  return fraction;
}

// Shared by the vertex grid, hulls and both wake layers. The material uses the
// first 0.16 of this coordinate to calm the chop at a wall or beach.
export function coastalWaterU(p: WorldPlan, x: number, z: number) {
  const h=p.canalHalfWidth(z), head=p.canalRange[0];
  const channel=(z < head+2*h ? 2*h : h)-Math.abs(p.canalX-x);
  const depth=Math.max(0,z-p.seafrontZ,x-p.eastCoastX);
  const mouth=Math.max(0,1-Math.abs(x-p.canalX)/h)*Math.max(0,1-depth/(2*h));
  return z<p.seafrontZ && x<p.eastCoastX ? clamp(Math.min(channel,z-head+2*h)/(2*h),0,.5) :
    Math.min(.5,depth/14+.5*mouth);
}

export function coastalWaveEdge(p: WorldPlan, x: number, z: number) {
  const t=Math.min(1,coastalWaterU(p,x,z)/.16);
  return t*t*(3-2*t);
}
