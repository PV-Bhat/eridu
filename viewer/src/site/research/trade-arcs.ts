/** Trade in 3D: an arc for each pair of places that moved goods that day, as thick as the load, with its arrow at the receiver. */
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, QuadraticBezierCurve3, Vector3, type Scene } from "three";
import type { ResearchDayFrame } from "../../prototype/types";

export type Spot = readonly [x: number, y: number, z: number];

export interface Load {
  readonly from: string;
  readonly to: string;
  /** Sent by a rule, not by an agent. */
  readonly rule: boolean;
  readonly amount: number;
}

/** The loads of one day, heaviest first. Coin is a payment, not a load, as in the figures beside the city. */
export function loadsOf(frame: Pick<ResearchDayFrame, "carts">, seat: string | null = null): Load[] {
  const loads = new Map<string, Load>();
  for (const { fromSeat: from, toSeat: to, by, good, qty } of frame.carts) {
    if (from === to || good.toLowerCase() === "coin" || (seat && from !== seat && to !== seat)) continue;
    const key = `${from}>${to}>${by}`;
    loads.set(key, { from, to, rule: by === "policy", amount: (loads.get(key)?.amount ?? 0) + qty });
  }
  return [...loads.values()].sort((a, b) => b.amount - a.amount);
}

/** A busier day keeps its heaviest loads. The key says how many there are. */
const MOST = 48;
const STEPS = 22;
const SIDES = 6;
const HAND = new Color("#2465ad");
const RULE = new Color("#c4560c");

export interface TradeArcs {
  show(loads: readonly Load[], spotOf: (id: string) => Spot | null): { readonly shown: number; readonly total: number };
  hide(): void;
  dispose(): void;
}

export function createTradeArcs(scene: Scene): TradeArcs {
  const paint = new MeshBasicMaterial({ vertexColors: true });
  let mesh: Mesh | null = null;
  const hide = () => {
    if (!mesh) return;
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh = null;
  };
  return {
    hide,
    show(loads, spotOf) {
      hide();
      const points: number[] = [];
      const colors: number[] = [];
      const faces: number[] = [];
      const most = loads[0]?.amount ?? 1;
      // A small city is seen from closer, so its arcs are thinner.
      const ends = loads.flatMap((l) => [spotOf(l.from), spotOf(l.to)]).filter((s) => s !== null);
      const reach = Math.max(...ends.map((s) => s[0])) - Math.min(...ends.map((s) => s[0]));
      const scale = Math.max(0.45, Math.min(1, reach / 380));
      const side = new Vector3();
      const up = new Vector3();
      let shown = 0;
      for (const { from, to, rule, amount } of loads.slice(0, MOST)) {
        const a = spotOf(from);
        const b = spotOf(to);
        if (!a || !b) continue;
        shown++;
        const start = new Vector3(a[0], 5, a[2]);
        const end = new Vector3(b[0], 5, b[2]);
        const across = new Vector3(end.z - start.z, 0, start.x - end.x).normalize();
        const span = start.distanceTo(end);
        // Both directions of a pair, and its two kinds of load, bend to different sides.
        const top = start.clone().lerp(end, 0.5).addScaledVector(across, span * (rule ? 0.14 : 0.07)).setY(8 + span * 0.36);
        const curve = new QuadraticBezierCurve3(start, top, end);
        const width = scale * (0.5 + 1.5 * Math.sqrt(amount / most));
        const color = rule ? RULE : HAND;
        // The tube ends at 0.86, where the head begins at more than twice the width.
        const rings: [at: number, radius: number][] = Array.from({ length: STEPS + 1 }, (_, i) => [(0.86 * i) / STEPS, width]);
        rings.push([0.86, 2 * scale + width * 1.7], [0.97, 0.02]);
        const base = points.length / 3;
        for (const [at, radius] of rings) {
          const center = curve.getPoint(at);
          const along = curve.getTangent(at);
          side.crossVectors(along, up.set(0, 1, 0)).normalize();
          up.crossVectors(side, along).normalize();
          for (let k = 0; k < SIDES; k++) {
            const angle = (k / SIDES) * Math.PI * 2;
            const [s, u] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
            points.push(center.x + side.x * s + up.x * u, center.y + side.y * s + up.y * u, center.z + side.z * s + up.z * u);
            // Lighter on top, so the tube reads as round without a light of its own.
            const shade = 0.8 + 0.2 * Math.sin(angle);
            colors.push(color.r * shade, color.g * shade, color.b * shade);
          }
        }
        for (let i = 0; i + 1 < rings.length; i++) {
          for (let k = 0; k < SIDES; k++) {
            const [p, q] = [base + i * SIDES + k, base + i * SIDES + ((k + 1) % SIDES)];
            faces.push(p, p + SIDES, q, q, p + SIDES, q + SIDES);
          }
        }
      }
      if (shown) {
        const shape = new BufferGeometry();
        shape.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
        shape.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
        shape.setIndex(faces);
        mesh = new Mesh(shape, paint);
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
      return { shown, total: loads.length };
    },
    dispose() {
      hide();
      paint.dispose();
    },
  };
}
