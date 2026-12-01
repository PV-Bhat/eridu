import { BufferAttribute, Float32BufferAttribute, type BufferGeometry } from "three";

/**
 * Horizontal trim-sheet band index (top-to-bottom in source atlas PNGs, flipY = true).
 * - 0: Top band      (v: 0.755..0.995) — Clay: Mudbrick+cedar | Bronze: Lapis+gold | Obsidian: Basalt+gold veins
 * - 1: Upper-mid     (v: 0.505..0.745) — Clay: Sandstone+slits | Bronze: Arches+amber | Obsidian: Lattice+amber+planters
 * - 2: Lower-mid     (v: 0.255..0.495) — Clay: Roof+merlons    | Bronze: Hammered+turq | Obsidian: Armor+gold ribs+vents
 * - 3: Bottom band   (v: 0.005..0.245) — Clay: Plinth stone    | Bronze: Ashlar+brass | Obsidian: Basalt+cyan/gold rail
 */
export type TrimBandIndex = 0 | 1 | 2 | 3;
export type TrimBand = TrimBandIndex | readonly [number, number];

export const TRIM_BAND_RANGES: Record<TrimBandIndex, readonly [number, number]> = {
  0: [0.755, 0.995],
  1: [0.505, 0.745],
  2: [0.255, 0.495],
  3: [0.005, 0.245],
} as const;

const TOP_NORMAL_THRESHOLD = 0.72;

export function resolveTrimBand(band: TrimBand): readonly [number, number] {
  if (typeof band === "number") {
    return TRIM_BAND_RANGES[band];
  }
  const [vMin, vMax] = band;
  // Add a small inset margin when caller passes raw [0, 0.25] bounds to prevent mipmap bleed.
  const pad = Math.min(0.005, Math.abs(vMax - vMin) * 0.02);
  return [vMin + pad, vMax - pad];
}

function ensureUvAttribute(geo: BufferGeometry, count: number): Float32BufferAttribute {
  const existing = geo.getAttribute("uv");
  if (existing instanceof Float32BufferAttribute && existing.count === count) {
    return existing;
  }
  const attr = new Float32BufferAttribute(new Float32Array(count * 2), 2);
  geo.setAttribute("uv", attr);
  return attr;
}

/**
 * Remaps BoxGeometry (or battered/stepped box-like BufferGeometry) UVs onto exact
 * horizontal trim-sheet bands without stretching across bands.
 * - Top/bottom faces (|ny| > 0.72) map onto `topBand`.
 * - Side & battered faces (|ny| <= 0.72) map onto `sideBand`, tiling horizontally by `tileU`.
 */
export function remapBoxToTrimBand(
  geo: BufferGeometry,
  sideBand: TrimBand,
  topBand: TrimBand,
  tileU = 1,
): BufferGeometry {
  const pos = geo.getAttribute("position") as BufferAttribute | undefined;
  if (!pos) return geo;

  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const norm = geo.getAttribute("normal") as BufferAttribute;

  if (!geo.boundingBox) {
    geo.computeBoundingBox();
  }
  const box = geo.boundingBox!;
  const minX = box.min.x;
  const minY = box.min.y;
  const minZ = box.min.z;
  const spanX = Math.max(1e-4, box.max.x - minX);
  const spanY = Math.max(1e-4, box.max.y - minY);
  const spanZ = Math.max(1e-4, box.max.z - minZ);

  const [vSide0, vSide1] = resolveTrimBand(sideBand);
  const [vTop0, vTop1] = resolveTrimBand(topBand);
  const sideSpanV = vSide1 - vSide0;
  const topSpanV = vTop1 - vTop0;

  const uv = ensureUvAttribute(geo, pos.count);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);

    if (Math.abs(ny) > TOP_NORMAL_THRESHOLD) {
      const topTileU = tileU > 0 ? tileU : Math.max(1, Math.round(spanX / Math.max(0.35, spanZ)));
      const u = ((px - minX) / spanX) * topTileU;
      const v = vTop0 + ((pz - minZ) / spanZ) * topSpanV;
      uv.setXY(i, u, v);
    } else {
      const hNorm =
        Math.abs(nx) >= Math.abs(nz)
          ? (pz - minZ) / spanZ
          : (px - minX) / spanX;
      const effectiveTileU =
        tileU > 0
          ? tileU
          : Math.max(1, Math.round((Math.abs(nx) >= Math.abs(nz) ? spanZ : spanX) / Math.max(0.35, spanY)));
      const u = hNorm * effectiveTileU;
      const v = vSide0 + ((py - minY) / spanY) * sideSpanV;
      uv.setXY(i, u, v);
    }
  }

  uv.needsUpdate = true;
  return geo;
}

/**
 * Remaps CylinderGeometry / tapered cone / octagonal prism UVs onto exact trim bands.
 * Preserves Three.js seam-free cylindrical U coordinates when available.
 */
export function remapCylinderToTrimBand(
  geo: BufferGeometry,
  sideBand: TrimBand,
  capBand: TrimBand,
  tileU = 1,
): BufferGeometry {
  const pos = geo.getAttribute("position") as BufferAttribute | undefined;
  if (!pos) return geo;

  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const norm = geo.getAttribute("normal") as BufferAttribute;
  const existingUv = geo.getAttribute("uv") as BufferAttribute | undefined;

  if (!geo.boundingBox) {
    geo.computeBoundingBox();
  }
  const box = geo.boundingBox!;
  const minX = box.min.x;
  const minY = box.min.y;
  const minZ = box.min.z;
  const spanX = Math.max(1e-4, box.max.x - minX);
  const spanY = Math.max(1e-4, box.max.y - minY);
  const spanZ = Math.max(1e-4, box.max.z - minZ);
  const cx = (box.min.x + box.max.x) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;

  const [vSide0, vSide1] = resolveTrimBand(sideBand);
  const [vCap0, vCap1] = resolveTrimBand(capBand);
  const sideSpanV = vSide1 - vSide0;
  const capSpanV = vCap1 - vCap0;

  const uv = ensureUvAttribute(geo, pos.count);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = norm.getY(i);

    if (Math.abs(ny) > TOP_NORMAL_THRESHOLD) {
      const capTileU = tileU > 0 ? tileU : 1;
      const u = ((px - minX) / spanX) * capTileU;
      const v = vCap0 + ((pz - minZ) / spanZ) * capSpanV;
      uv.setXY(i, u, v);
    } else {
      const rawU = existingUv
        ? existingUv.getX(i)
        : Math.atan2(pz - cz, px - cx) / (Math.PI * 2) + 0.5;
      const sideTileU =
        tileU > 0
          ? tileU
          : Math.max(1, Math.round((Math.PI * Math.max(spanX, spanZ)) / Math.max(0.35, spanY)));
      const u = rawU * sideTileU;
      const v = vSide0 + ((py - minY) / spanY) * sideSpanV;
      uv.setXY(i, u, v);
    }
  }

  uv.needsUpdate = true;
  return geo;
}

/**
 * Bakes smooth vertical & underside ambient occlusion into vertex colors so stepped
 * ziggurat terraces, colonnades, and overhangs read with crisp architectural depth.
 */
export function applyVertexAO(
  geo: BufferGeometry,
  bottomDarkness = 0.58,
  topBrightness = 1.04,
): BufferGeometry {
  const pos = geo.getAttribute("position") as BufferAttribute | undefined;
  if (!pos) return geo;

  if (!geo.boundingBox) {
    geo.computeBoundingBox();
  }
  const box = geo.boundingBox!;
  const minY = box.min.y;
  const spanY = Math.max(1e-4, box.max.y - minY);
  const norm = geo.getAttribute("normal") as BufferAttribute | undefined;
  const existingColor = geo.getAttribute("color") as BufferAttribute | undefined;

  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = Math.max(0, Math.min(1, (py - minY) / spanY));
    let ao = bottomDarkness + (topBrightness - bottomDarkness) * Math.pow(t, 0.78);

    if (norm) {
      const ny = norm.getY(i);
      if (ny < -0.4) {
        ao *= 0.78;
      } else if (ny > 0.65) {
        ao *= 1.03;
      }
    }

    ao = Math.max(0.25, Math.min(1.08, ao));

    if (existingColor) {
      colors[i * 3] = existingColor.getX(i) * ao;
      colors[i * 3 + 1] = existingColor.getY(i) * ao;
      colors[i * 3 + 2] = existingColor.getZ(i) * ao;
    } else {
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao;
      colors[i * 3 + 2] = ao;
    }
  }

  geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geo;
}
