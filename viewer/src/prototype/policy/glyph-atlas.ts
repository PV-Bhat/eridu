/**
 * OpenERiDU Sprint 3 — Zero-Text Policy Glyph Atlas (`policy/glyph-atlas.ts`)
 *
 * Bakes authored vector glyphs from `policy-glyphs.ts` into a compact
 * `THREE.CanvasTexture` sprite atlas for `me-dials-3d.ts` and 3D overlays.
 *
 * ZERO-TEXT LAW: Uses pure vector canvas drawing (`Path2D` / arc / roundRect) —
 * NEVER calls `fillText` or `strokeText`.
 */

import * as THREE from "three";
import {
  ALL_POLICY_GLYPH_IDS,
  GATE_GLYPH_IDS,
  GLYPH_GRID,
  POLICY_GLYPHS,
  REASON_GLYPH_IDS,
  STATE_GLYPH_IDS,
  hexNumToCss,
  type GlyphPrimitive,
  type PolicyGlyphId,
} from "./policy-glyphs";

export interface GlyphUVRect {
  readonly id: PolicyGlyphId;
  /** Column index in atlas grid. */
  readonly col: number;
  /** Row index in atlas grid (0 = top row on canvas). */
  readonly row: number;
  /** Three.js UV coordinates (`flipY = true`: v=0 bottom, v=1 top). */
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface PolicyGlyphAtlas {
  readonly texture: THREE.CanvasTexture;
  readonly width: number;
  readonly height: number;
  readonly cellPx: number;
  readonly cols: number;
  readonly rows: number;
  readonly uvs: Readonly<Record<string, GlyphUVRect>>;
  getUV(id: PolicyGlyphId): GlyphUVRect;
  dispose(): void;
}

export interface BuildGlyphAtlasOptions {
  /** Subset of glyphs to bake. Defaults to `DEFAULT_DIAL_ATLAS_GLYPHS`. */
  glyphIds?: readonly PolicyGlyphId[];
  /** Pixel size of each square glyph cell. Default: `96`. */
  cellPx?: number;
  /** Base foreground stroke/fill color. Default: `#263342` (porcelain ink). */
  inkHex?: string;
  /** Muted secondary stroke color. Default: `#64748b`. */
  mutedHex?: string;
  /** Danger/refusal stroke color. Default: `#dc2626`. */
  dangerHex?: string;
  /** Surface cutout fill color. Default: `#ffffff`. */
  surfaceHex?: string;
  /** Render semantic accent fills when true, pure monochrome when false. Default: true. */
  accent?: boolean;
}

/** Compact default sprite set for 3D ME dials & floor pips (fits in 4×5 = 20 cells / 512×512). */
export const DEFAULT_DIAL_ATLAS_GLYPHS: readonly PolicyGlyphId[] = [
  ...GATE_GLYPH_IDS,
  ...REASON_GLYPH_IDS,
  ...STATE_GLYPH_IDS,
  "badge-imported",
  "badge-broken-link",
  "badge-loop",
  "badge-sealed",
  "envelope-manual",
  "envelope-policy",
  "envelope-queued",
  "envelope-failed",
];

/** Full dictionary sprite list (all authored symbols in `policy-glyphs.ts`). */
export const FULL_ATLAS_GLYPHS: readonly PolicyGlyphId[] = ALL_POLICY_GLYPH_IDS;

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

function resolveAtlasColor(
  token: GlyphPrimitive["fill"] | GlyphPrimitive["stroke"],
  accentCss: string | undefined,
  inkHex: string,
  mutedHex: string,
  dangerHex: string,
  surfaceHex: string,
): string | null {
  switch (token) {
    case "none":
    case undefined:
      return null;
    case "currentColor":
      return inkHex;
    case "accent":
      return accentCss ?? inkHex;
    case "danger":
      return dangerHex;
    case "muted":
      return mutedHex;
    case "surface":
      return surfaceHex;
  }
}

function drawRoundedRectFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function paintPrimitive(
  ctx: CanvasRenderingContext2D,
  prim: GlyphPrimitive,
  accentHex: number | undefined,
  opts: Required<Pick<BuildGlyphAtlasOptions, "inkHex" | "mutedHex" | "dangerHex" | "surfaceHex" | "accent">>,
): void {
  const accentCss = opts.accent ? hexNumToCss(accentHex) : undefined;
  const fill = resolveAtlasColor(prim.fill ?? "none", accentCss, opts.inkHex, opts.mutedHex, opts.dangerHex, opts.surfaceHex);
  const stroke = resolveAtlasColor(
    prim.stroke ?? "none",
    opts.accent ? accentCss : opts.inkHex,
    opts.inkHex,
    opts.mutedHex,
    opts.dangerHex,
    opts.surfaceHex,
  );

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = prim.strokeWidth ?? 2;
  if (prim.dash) {
    ctx.setLineDash(prim.dash.split(/\s+/).map(Number).filter((v) => Number.isFinite(v) && v >= 0));
  } else {
    ctx.setLineDash([]);
  }

  if (prim.kind === "path") {
    if (typeof Path2D !== "undefined") {
      const p2d = new Path2D(prim.d);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(p2d);
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.stroke(p2d);
      }
    }
  } else if (prim.kind === "circle") {
    ctx.beginPath();
    ctx.arc(prim.cx, prim.cy, prim.r, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  } else {
    drawRoundedRectFallback(ctx, prim.x, prim.y, prim.width, prim.height, prim.rx ?? 0);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Pure helper computing atlas grid dimensions & UV layout without touching a DOM canvas.
 * Useful for deterministic tests and precomputing shader UVs.
 */
export function computeGlyphAtlasLayout(
  glyphIds: readonly PolicyGlyphId[],
  cellPx = 64,
): {
  width: number;
  height: number;
  cols: number;
  rows: number;
  uvs: Record<string, GlyphUVRect>;
} {
  const count = Math.max(1, glyphIds.length);
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = nextPow2(cols * cellPx);
  const height = nextPow2(rows * cellPx);
  // Half-texel inset prevents bilinear bleed between neighboring cells.
  const padU = 0.5 / width;
  const padV = 0.5 / height;
  const uvs: Record<string, GlyphUVRect> = {};

  for (let i = 0; i < glyphIds.length; i++) {
    const id = glyphIds[i]!;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x0 = col * cellPx;
    const y0 = row * cellPx;
    const x1 = x0 + cellPx;
    const y1 = y0 + cellPx;
    uvs[id] = {
      id,
      col,
      row,
      u0: x0 / width + padU,
      u1: x1 / width - padU,
      v0: 1 - y1 / height + padV,
      v1: 1 - y0 / height - padV,
    };
  }

  return { width, height, cols, rows, uvs };
}

/**
 * Bake the requested policy glyphs into a compact `THREE.CanvasTexture` atlas.
 * Zero `fillText` / `strokeText` calls — pure authored vector geometry.
 */
export function createPolicyGlyphAtlas(options: BuildGlyphAtlasOptions = {}): PolicyGlyphAtlas {
  const glyphIds = options.glyphIds ?? DEFAULT_DIAL_ATLAS_GLYPHS;
  const cellPx = options.cellPx ?? 96;
  const styleOpts = {
    inkHex: options.inkHex ?? "#263342",
    mutedHex: options.mutedHex ?? "#64748b",
    dangerHex: options.dangerHex ?? "#dc2626",
    surfaceHex: options.surfaceHex ?? "#ffffff",
    accent: options.accent ?? true,
  };

  const layout = computeGlyphAtlasLayout(glyphIds, cellPx);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, layout.width, layout.height);
    const scale = cellPx / GLYPH_GRID;
    for (let i = 0; i < glyphIds.length; i++) {
      const id = glyphIds[i]!;
      const def = POLICY_GLYPHS[id];
      const uv = layout.uvs[id]!;
      const x = uv.col * cellPx;
      const y = uv.row * cellPx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      for (const prim of def.primitives) {
        paintPrimitive(ctx, prim, def.accentHex, styleOpts);
      }
      ctx.restore();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  const fallbackUv = layout.uvs[glyphIds[0]!]!;

  return {
    texture,
    width: layout.width,
    height: layout.height,
    cellPx,
    cols: layout.cols,
    rows: layout.rows,
    uvs: layout.uvs,
    getUV(id: PolicyGlyphId): GlyphUVRect {
      return layout.uvs[id] ?? fallbackUv;
    },
    dispose(): void {
      texture.dispose();
    },
  };
}
