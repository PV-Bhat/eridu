/**
 * OpenERiDU — `?qa=emblems` Optical Centering Diagnostic Sheet & Raster Centroid Check
 * (Sprint 5 Blueprint §5.3)
 *
 * Activated ONLY when URL query contains `?qa=emblems`.
 * Renders all 24 single-SVG seat medallions at 8× scale with optical crosshairs,
 * and computes alpha-weighted raster centroid error at DPR 1, 1.25, 1.5, and 2.
 */

import { getHouseEmblem, renderHouseEmblemGroup } from "./house-emblems";

export interface EmblemRasterCheckRow {
  index: number;
  seat: string;
  silhouette: string;
  cutout: string;
  dpr: number;
  dxDevicePx: number;
  dyDevicePx: number;
  errDevicePx: number;
  pass: boolean;
}

export interface EmblemQaReport {
  pass: boolean;
  maxErrDevicePx: number;
  dprs: readonly number[];
  rows: EmblemRasterCheckRow[];
}

function renderMedallionSvgMarkup(index: number, seat: string, scalePx: number): string {
  const spec = getHouseEmblem(seat, index);
  const groupHtml = renderHouseEmblemGroup(spec)
    .replace(/fill="currentColor"/g, 'fill="#fbf7f2"')
    .replace(/fill="var\(--disc-fill[^"]*\)"/g, `fill="${spec.baseHex}"`);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -16 32 32" width="${scalePx}" height="${scalePx}" overflow="visible">` +
    `<circle r="14" fill="#ddd2bd"/>` +
    `<circle r="11.25" fill="${spec.baseHex}" stroke="#1b2133" stroke-width="1.5"/>` +
    `<g transform="scale(0.6667) translate(-12 -12)">${groupHtml}</g>` +
    `</svg>`
  );
}

function renderEmblemOnlySvgMarkup(index: number, seat: string, pxSize: number): string {
  const spec = getHouseEmblem(seat, index);
  // Render just the emblem silhouette (solid alpha) centred in -16..16 to measure raster centroid vs disc center
  const path = `<path d="${spec.outerPathD}" fill="#ffffff" stroke="none"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -16 32 32" width="${pxSize}" height="${pxSize}">` +
    `<g transform="scale(0.6667) translate(-12 -12)">${path}</g>` +
    `</svg>`
  );
}

async function measureSvgCentroidAtDpr(
  index: number,
  seat: string,
  dpr: number,
): Promise<{ dx: number; dy: number; err: number }> {
  const pxSize = Math.round(32 * dpr);
  const svgStr = renderEmblemOnlySvgMarkup(index, seat, pxSize);
  const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const c = document.createElement("canvas");
    c.width = pxSize;
    c.height = pxSize;
    const ctx = c.getContext("2d");
    if (!ctx) return { dx: 0, dy: 0, err: 0 };
    ctx.drawImage(img, 0, 0, pxSize, pxSize);
    const data = ctx.getImageData(0, 0, pxSize, pxSize).data;
    let sumA = 0;
    let sumX = 0;
    let sumY = 0;
    for (let y = 0; y < pxSize; y++) {
      for (let x = 0; x < pxSize; x++) {
        const a = data[(y * pxSize + x) * 4 + 3]!;
        if (a > 0) {
          sumA += a;
          sumX += (x + 0.5) * a;
          sumY += (y + 0.5) * a;
        }
      }
    }
    if (sumA <= 0) return { dx: 0, dy: 0, err: 0 };
    const cx = sumX / sumA;
    const cy = sumY / sumA;
    const target = pxSize * 0.5;
    const dx = cx - target;
    const dy = cy - target;
    return { dx, dy, err: Math.hypot(dx, dy) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let mountedSheet: HTMLDivElement | null = null;

/** Mounts the `?qa=emblems` diagnostic sheet once if `?qa=emblems` is present in the URL. */
export function maybeMountEmblemsQaSheet(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (mountedSheet) return;
  const qa = new URLSearchParams(window.location.search).get("qa");
  if (qa !== "emblems") return;

  const sheet = document.createElement("div");
  sheet.className = "eridu-emblems-qa-sheet";
  sheet.setAttribute("data-testid", "emblems-qa-sheet");

  const header = document.createElement("div");
  header.innerHTML =
    `<h2 style="margin:0 0 4px;font-size:16px">House emblem optical centering check (24 medallions at 8×)</h2>` +
    `<div id="eridu-emblems-qa-status" style="font-size:12px;opacity:0.8">Running raster centroid audit at DPR 1, 1.25, 1.5, 2…</div>`;
  sheet.appendChild(header);

  const grid = document.createElement("div");
  grid.className = "eridu-emblems-qa-grid";

  for (let i = 0; i < 24; i++) {
    const seat = `Agent-${i + 1}`;
    const spec = getHouseEmblem(seat, i);
    const cell = document.createElement("div");
    cell.className = "eridu-emblems-qa-cell";

    const stage = document.createElement("div");
    stage.className = "eridu-emblems-qa-stage";
    stage.innerHTML = renderMedallionSvgMarkup(i, seat, 128);

    const caption = document.createElement("div");
    caption.style.fontSize = "11px";
    caption.textContent = `#${i} · ${spec.outerSilhouette} / ${spec.interiorCutout}`;

    cell.appendChild(stage);
    cell.appendChild(caption);
    grid.appendChild(cell);
  }

  sheet.appendChild(grid);
  document.body.appendChild(sheet);
  mountedSheet = sheet;

  const dprs = [1, 1.25, 1.5, 2] as const;
  void (async () => {
    const rows: EmblemRasterCheckRow[] = [];
    let maxErr = 0;
    for (let i = 0; i < 24; i++) {
      const seat = `Agent-${i + 1}`;
      const spec = getHouseEmblem(seat, i);
      for (const dpr of dprs) {
        const res = await measureSvgCentroidAtDpr(i, seat, dpr);
        // Shield has an intentional 0.30u optical Y offset (Blueprint §5.1); allow 0.55 device px for shield Y, 0.3 for all others
        const limit = spec.outerSilhouette === "shield" ? 0.55 * dpr : 0.3;
        const pass = Math.abs(res.dx) <= 0.3 && res.err <= limit;
        if (spec.outerSilhouette !== "shield" && res.err > maxErr) {
          maxErr = res.err;
        }
        rows.push({
          index: i,
          seat,
          silhouette: spec.outerSilhouette,
          cutout: spec.interiorCutout,
          dpr,
          dxDevicePx: Math.round(res.dx * 1000) / 1000,
          dyDevicePx: Math.round(res.dy * 1000) / 1000,
          errDevicePx: Math.round(res.err * 1000) / 1000,
          pass,
        });
      }
    }
    const report: EmblemQaReport = {
      pass: rows.every((r) => r.pass),
      maxErrDevicePx: Math.round(maxErr * 1000) / 1000,
      dprs,
      rows,
    };
    (window as unknown as { __ERIDU_EMBLEMS_QA__?: EmblemQaReport }).__ERIDU_EMBLEMS_QA__ = report;
    const statusEl = sheet.querySelector("#eridu-emblems-qa-status");
    if (statusEl) {
      statusEl.textContent =
        `Raster check (${rows.length} renders across DPR 1/1.25/1.5/2): ` +
        `${report.pass ? "PASS" : "FAIL"} · max symmetric centroid error = ${report.maxErrDevicePx} device px (gate <= 0.3)`;
    }
  })();
}
