// A small force simulation for the live Network: nodes repel, links pull, a weak gravity holds the graph together.
// Deterministic: start positions come from the seat order and a hash of each id, and the step is fixed, so the same
// day reached the same way draws the same picture. A node that stays from one day to the next keeps its place.

export type NodeKind = "seat" | "building" | "policy";
export interface FNode {
  id: string;
  kind: NodeKind;
  owner: string;            // the seat; a seat owns itself
  r: number;
  charge: number;           // repulsion
  x: number; y: number; vx: number; vy: number;
  pinned?: { x: number; y: number };
}
export interface FLink { a: string; b: string; length: number; strength: number }
export type NodeSpec = Pick<FNode, "id" | "kind" | "owner" | "r" | "charge">;

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

const DECAY = 0.985, FRICTION = 0.58, CUTOFF2 = 900 * 900;

export class Sim {
  nodes = new Map<string, FNode>();
  links: FLink[] = [];
  alpha = 1;
  target = 0;               // above 0 while a node is dragged: the graph stays awake
  private minSeatDist: number;

  constructor(opts?: { minSeatDist?: number }) {
    this.minSeatDist = opts?.minSeatDist ?? 0;
  }

  /** Replace the graph. Nodes that stay keep their place; a new seat starts on a ring, a new building or policy next
   *  to its seat, so the graph grows from where things are. */
  set(specs: NodeSpec[], links: FLink[], seatOrder: string[]) {
    const next = new Map<string, FNode>();
    let added = 0;
    const ring = Math.max(280, seatOrder.length * 46);
    for (const s of specs) {
      const old = this.nodes.get(s.id);
      if (old) { next.set(s.id, { ...old, ...s }); continue; }
      added++;
      let x: number, y: number;
      const owner = this.nodes.get(`seat:${s.owner}`) ?? next.get(`seat:${s.owner}`);
      if (s.kind !== "seat" && owner) {
        const a = hash(s.id) * 2 * Math.PI, d = owner.r + 30 + hash(`${s.id}#`) * 30;
        x = owner.x + d * Math.cos(a);
        y = owner.y + d * Math.sin(a);
      } else {
        const i = Math.max(0, seatOrder.indexOf(s.owner));
        const a = (2 * Math.PI * i) / Math.max(1, seatOrder.length) - Math.PI / 2;
        x = ring * Math.cos(a);
        y = ring * Math.sin(a);
      }
      next.set(s.id, { ...s, x, y, vx: 0, vy: 0 });
    }
    this.nodes = next;
    this.links = links.filter((l) => next.has(l.a) && next.has(l.b));
    // A node's springs add up. A seat with hundreds of buildings and policies got a summed pull above 1 per step, so
    // each step overshot further and the graph flew apart (astra-guild-01, played fast). A node's share of every
    // spring is divided by its total load when that is above 1, so no node moves past its springs' rest point.
    this.load = new Map();
    for (const l of this.links) {
      const bias = this.bias(l);
      this.load.set(l.a, (this.load.get(l.a) ?? 0) + l.strength * (1 - bias));
      this.load.set(l.b, (this.load.get(l.b) ?? 0) + l.strength * bias);
    }
    this.alpha = Math.max(this.alpha, added ? Math.min(1, 0.3 + added * 0.02) : 0.12);
  }

  get hot() { return this.alpha > 0.004 || this.target > 0; }

  private load = new Map<string, number>();

  /** The share of a spring's pull that moves its `b` end: the lighter end moves more. */
  private bias(l: FLink) {
    const wp = this.nodes.get(l.a)!.r ** 2, wq = this.nodes.get(l.b)!.r ** 2;
    return wp / (wp + wq);
  }

  step() {
    const a = (this.alpha += (this.target - this.alpha) * (1 - DECAY));
    const ns = [...this.nodes.values()];
    // repulsion between every pair within reach
    for (let i = 0; i < ns.length; i++) {
      const p = ns[i]!;
      for (let j = i + 1; j < ns.length; j++) {
        const q = ns[j]!;
        let dx = q.x - p.x, dy = q.y - p.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > CUTOFF2) continue;
        if (d2 < 1) { dx = hash(p.id + q.id) - 0.5; dy = hash(q.id + p.id) - 0.5; d2 = dx * dx + dy * dy + 1; }
        const f = (a * Math.sqrt(p.charge * q.charge)) / d2;
        const min = p.r + q.r + 6;                          // no overlap: push harder when touching
        const k = d2 < min * min ? f * 3 : f;
        p.vx -= dx * k / Math.max(1, p.charge / 60); p.vy -= dy * k / Math.max(1, p.charge / 60);
        q.vx += dx * k / Math.max(1, q.charge / 60); q.vy += dy * k / Math.max(1, q.charge / 60);
      }
    }
    // springs
    for (const l of this.links) {
      const p = this.nodes.get(l.a)!, q = this.nodes.get(l.b)!;
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
      const k = ((d - l.length) / d) * a * l.strength;
      const bias = this.bias(l) / Math.max(1, this.load.get(l.b) ?? 0);
      const rest = (1 - this.bias(l)) / Math.max(1, this.load.get(l.a) ?? 0);
      q.vx -= dx * k * bias; q.vy -= dy * k * bias;
      p.vx += dx * k * rest; p.vy += dy * k * rest;
    }
    for (const n of ns) {
      const g = n.kind === "seat" ? 0.02 : 0.004;          // gravity to the centre
      n.vx -= n.x * g * a;
      n.vy -= n.y * g * a;
      if (n.pinned) { n.x = n.pinned.x; n.y = n.pinned.y; n.vx = n.vy = 0; continue; }
      n.vx *= FRICTION; n.vy *= FRICTION;
      n.x += n.vx; n.y += n.vy;
    }
    // Hard minimum seat separation (used by LiveNetwork so discs, rings, and labels never crowd or overlap)
    if (this.minSeatDist > 0) {
      const seats = ns.filter((n) => n.kind === "seat");
      for (let i = 0; i < seats.length; i++) {
        const p = seats[i]!;
        for (let j = i + 1; j < seats.length; j++) {
          const q = seats[j]!;
          let dx = q.x - p.x, dy = q.y - p.y;
          const d = Math.hypot(dx, dy);
          const min = Math.max(this.minSeatDist, p.r + q.r + 72);
          if (d >= min) continue;
          if (d < 1e-3) { dx = hash(p.id + q.id) - 0.5; dy = hash(q.id + p.id) - 0.5; }
          const len = Math.hypot(dx, dy) || 1;
          const push = (min - d) * 0.48;
          const ux = (dx / len) * push, uy = (dy / len) * push;
          if (!p.pinned && !q.pinned) { p.x -= ux; p.y -= uy; q.x += ux; q.y += uy; }
          else if (!p.pinned) { p.x -= ux * 2; p.y -= uy * 2; }
          else if (!q.pinned) { q.x += ux * 2; q.y += uy * 2; }
        }
      }
    }
  }

  /** Run without drawing until the graph is nearly still (for a first frame that is already laid out). */
  settle(max = 300) {
    for (let i = 0; i < max && this.alpha > 0.02; i++) this.step();
  }

  bounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of this.nodes.values()) {
      x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r);
      x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r);
    }
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : { x0: -300, y0: -300, x1: 300, y1: 300 };
  }
}
