import { describe, expect, it } from "vitest";
import {
  accentLayoutForSilhouette,
  getHouseEmblem,
  renderHouseEmblemGroup,
  renderHouseEmblemSvg,
} from "./house-emblems";

type Pt = [number, number];

/**
 * Pure SVG path polygonizer supporting all commands emitted by `house-emblems.ts` (`M`, `L`, `Q`, `A`, `Z`).
 * Returns an array of closed or open sub-path point lists in the `0 0 24 24` coordinate box.
 */
function polygonizeSvgPath(d: string): Pt[][] {
  if (!d.trim()) return [];
  const tokens = d.match(/[MLQAZ]|-?\d+(?:\.\d+)?/g) ?? [];
  const subpaths: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let i = 0;
  let cmd = "";

  const nextNum = () => Number(tokens[i++]!);

  while (i < tokens.length) {
    const t = tokens[i]!;
    if (/^[MLQAZ]$/.test(t)) {
      cmd = t;
      i++;
    }
    if (cmd === "M") {
      if (cur.length > 0) subpaths.push(cur);
      x = nextNum();
      y = nextNum();
      sx = x;
      sy = y;
      cur = [[x, y]];
      cmd = "L";
    } else if (cmd === "L") {
      x = nextNum();
      y = nextNum();
      cur.push([x, y]);
    } else if (cmd === "Q") {
      const cx = nextNum();
      const cy = nextNum();
      const ex = nextNum();
      const ey = nextNum();
      const steps = 16;
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        const inv = 1 - u;
        cur.push([
          inv * inv * x + 2 * inv * u * cx + u * u * ex,
          inv * inv * y + 2 * inv * u * cy + u * u * ey,
        ]);
      }
      x = ex;
      y = ey;
    } else if (cmd === "A") {
      const rx = nextNum();
      const ry = nextNum();
      const _rot = nextNum();
      const _large = nextNum();
      const sweep = nextNum();
      const ex = nextNum();
      const ey = nextNum();
      // Semicircle arcs emitted by circlePath (diameter horizontal, exact radius rx === ry)
      const mx = (x + ex) * 0.5;
      const my = (y + ey) * 0.5;
      const startA = Math.atan2(y - my, x - mx);
      const dir = sweep === 0 ? -1 : 1;
      const steps = 24;
      for (let s = 1; s <= steps; s++) {
        const a = startA + dir * (Math.PI * s) / steps;
        cur.push([mx + Math.cos(a) * rx, my + Math.sin(a) * ry]);
      }
      x = ex;
      y = ey;
    } else if (cmd === "Z") {
      if (cur.length > 0) {
        subpaths.push(cur);
        cur = [];
      }
      x = sx;
      y = sy;
      cmd = "";
    } else {
      break;
    }
  }
  if (cur.length > 0) subpaths.push(cur);
  return subpaths;
}

/** Shoelace area & centroid for a closed polygon (supports ring even-odd by signed/unsigned outer-inner subtraction). */
function polygonAreaAndCentroid(pts: readonly Pt[]): { area: number; cx: number; cy: number } {
  let twiceArea = 0;
  let cxAcc = 0;
  let cyAcc = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % n]!;
    const cross = x0 * y1 - x1 * y0;
    twiceArea += cross;
    cxAcc += (x0 + x1) * cross;
    cyAcc += (y0 + y1) * cross;
  }
  const area = twiceArea * 0.5;
  if (Math.abs(area) < 1e-8) return { area: 0, cx: 12, cy: 12 };
  return {
    area,
    cx: cxAcc / (3 * twiceArea),
    cy: cyAcc / (3 * twiceArea),
  };
}

function multiPathCentroid(d: string): { cx: number; cy: number; pts: Pt[] } {
  const subs = polygonizeSvgPath(d);
  if (subs.length === 0) return { cx: 12, cy: 12, pts: [] };
  const allPts: Pt[] = [];
  let sumW = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < subs.length; i++) {
    const sub = subs[i]!;
    for (const p of sub) allPts.push(p);
    const { area, cx, cy } = polygonAreaAndCentroid(sub);
    // For concentric ring cutouts (2 subpaths), inner circle subtracts from outer
    const w = subs.length === 2 && i === 1 ? -Math.abs(area) : Math.abs(area);
    sumW += w;
    sumX += cx * w;
    sumY += cy * w;
  }
  if (Math.abs(sumW) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const [px, py] of allPts) {
      sx += px;
      sy += py;
    }
    return { cx: sx / Math.max(1, allPts.length), cy: sy / Math.max(1, allPts.length), pts: allPts };
  }
  return { cx: sumX / sumW, cy: sumY / sumW, pts: allPts };
}

/** Max distance from any mirrored point (24 - x, y) to the nearest point in the path set. */
function maxMirrorErrorX(pts: readonly Pt[]): number {
  let maxErr = 0;
  for (let i = 0; i < pts.length; i++) {
    const [px, py] = pts[i]!;
    const mx = 24 - px;
    let bestSq = Infinity;
    for (let j = 0; j < pts.length; j++) {
      const [qx, qy] = pts[j]!;
      const dx = qx - mx;
      const dy = qy - py;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) bestSq = dSq;
    }
    const err = Math.sqrt(bestSq);
    if (err > maxErr) maxErr = err;
  }
  return maxErr;
}

/** Max distance from any vertically mirrored point (x, 24 - y) to the nearest point in the path set. */
function maxMirrorErrorY(pts: readonly Pt[]): number {
  let maxErr = 0;
  for (let i = 0; i < pts.length; i++) {
    const [px, py] = pts[i]!;
    const my = 24 - py;
    let bestSq = Infinity;
    for (let j = 0; j < pts.length; j++) {
      const [qx, qy] = pts[j]!;
      const dx = qx - px;
      const dy = qy - my;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) bestSq = dSq;
    }
    const err = Math.sqrt(bestSq);
    if (err > maxErr) maxErr = err;
  }
  return maxErr;
}

describe("stage/house-emblems", () => {
  it("produces 24 strictly unique emblem signatures and SVG outputs for N <= 24", () => {
    const signatures = new Set<string>();
    const svgs = new Set<string>();

    for (let i = 0; i < 24; i++) {
      const seat = `Agent-${i + 1}`;
      const emblem = getHouseEmblem(seat, i);
      const svg = renderHouseEmblemSvg(emblem, 24);
      signatures.add(emblem.signatureKey);
      svgs.add(svg);
    }

    expect(signatures.size).toBe(24);
    expect(svgs.size).toBe(24);
  });

  it("is deterministic for the same seat and index", () => {
    const a = getHouseEmblem("S04", 4);
    const b = getHouseEmblem("S04", 4);
    expect(a).toEqual(b);
    expect(renderHouseEmblemSvg(a)).toBe(renderHouseEmblemSvg(b));
  });

  it("contains zero text elements, letters, initials, or seat numbers in rendered SVG", () => {
    for (let i = 0; i < 24; i++) {
      const seat = `Agent-${i + 1}`;
      const emblem = getHouseEmblem(seat, i);
      const svg = renderHouseEmblemSvg(emblem, 24);
      expect(svg).not.toMatch(/<text\b/i);
      expect(svg).not.toMatch(/<tspan\b/i);
      expect(svg).not.toMatch(/<title\b/i);
      expect(svg).not.toContain(seat);
      const textContent = svg.replace(/<[^>]+>/g, "").trim();
      expect(textContent).toBe("");
    }
  });

  it("Sprint 5 §5.3: keeps all 24 outer & cutout centroids within bounds and left-right mirror symmetric", () => {
    for (let i = 0; i < 24; i++) {
      const emblem = getHouseEmblem(`Agent-${i + 1}`, i);

      // 1. Outer silhouette centroid & left-right symmetry
      const outer = multiPathCentroid(emblem.outerPathD);
      if (emblem.outerSilhouette === "shield") {
        expect(Math.abs(outer.cx - 12)).toBeLessThanOrEqual(0.01);
        expect(Math.abs(outer.cy - 12)).toBeLessThanOrEqual(0.45);
      } else {
        expect(Math.abs(outer.cx - 12)).toBeLessThanOrEqual(0.08);
        expect(Math.abs(outer.cy - 12)).toBeLessThanOrEqual(0.08);
      }
      expect(maxMirrorErrorX(outer.pts)).toBeLessThanOrEqual(0.02);

      // 2. Interior cutout centroid & left-right symmetry
      const cutout = multiPathCentroid(emblem.cutoutPathD);
      expect(Math.abs(cutout.cx - 12)).toBeLessThanOrEqual(0.08);
      expect(Math.abs(cutout.cy - 12)).toBeLessThanOrEqual(0.08);
      expect(maxMirrorErrorX(cutout.pts)).toBeLessThanOrEqual(0.02);

      // 3. Border accents symmetric on BOTH axes (notched & beaded never use odd 3/5 marks!)
      if (emblem.borderTreatment === "notched" || emblem.borderTreatment === "beaded") {
        const accentPts = polygonizeSvgPath(emblem.borderAccentPathD).flat();
        expect(accentPts.length).toBeGreaterThan(0);
        expect(maxMirrorErrorX(accentPts)).toBeLessThanOrEqual(0.02);
        expect(maxMirrorErrorY(accentPts)).toBeLessThanOrEqual(0.02);
      }
    }

    // Exact accent mark counts from Blueprint §5.2
    expect(accentLayoutForSilhouette("circle").count).toBe(8);
    expect(accentLayoutForSilhouette("hexagon").count).toBe(6);
    expect(accentLayoutForSilhouette("diamond").count).toBe(4);
    expect(accentLayoutForSilhouette("octagram").count).toBe(8);
    expect(accentLayoutForSilhouette("squircle").count).toBe(4);
    expect(accentLayoutForSilhouette("shield").count).toBe(4);
  });

  it("Sprint 5 §5.2: renderHouseEmblemGroup emits pure inner paths with disc-color cutout and zero stroke", () => {
    const spec = getHouseEmblem("Agent-1", 0);
    const grp = renderHouseEmblemGroup(spec);
    expect(grp).not.toContain("<svg");
    expect(grp).toContain('fill="currentColor" stroke="none"');
    expect(grp).toContain('fill="var(--disc-fill');
  });
});
