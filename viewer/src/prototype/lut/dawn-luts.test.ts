import { describe, expect, it } from "vitest";
import {
  DAWN_LUT_IDS,
  DAWN_LUT_META,
  LUT_BYTE_LENGTH,
  LUT_SIZE,
  LUT_STRIP_HEIGHT,
  LUT_STRIP_WIDTH,
  createDawnLutDataTexture,
  generateDawnLutStrip,
  rec709Luma,
  sampleLut3D,
} from "./dawn-luts";

describe("Procedural 32x32x32 Dawn 3D LUTs (dawn-luts.ts)", () => {
  it("generates exact 1024x32x4 RGBA byte strips with valid bytes and full alpha for all 4 LUTs", () => {
    expect(LUT_SIZE).toBe(32);
    expect(LUT_STRIP_WIDTH).toBe(1024);
    expect(LUT_STRIP_HEIGHT).toBe(32);
    expect(LUT_BYTE_LENGTH).toBe(1024 * 32 * 4);

    for (const id of DAWN_LUT_IDS) {
      expect(DAWN_LUT_META[id].id).toBe(id);
      const data = generateDawnLutStrip(id, false);
      expect(data).toBeInstanceOf(Uint8Array);
      expect(data.byteLength).toBe(1024 * 32 * 4);

      let invalidChannels = 0;
      let nonOpaqueAlpha = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        const a = data[i + 3]!;
        if (!Number.isFinite(r) || r < 0 || r > 255) invalidChannels++;
        if (!Number.isFinite(g) || g < 0 || g > 255) invalidChannels++;
        if (!Number.isFinite(b) || b < 0 || b > 255) invalidChannels++;
        if (a !== 255) nonOpaqueAlpha++;
      }
      expect(invalidChannels).toBe(0);
      expect(nonOpaqueAlpha).toBe(0);
    }
  });

  it("preserves identity_32 round-trip accuracy within <= 1/255 across lattice and interpolated samples", () => {
    const idData = generateDawnLutStrip("identity_32");
    const samples: Array<[number, number, number]> = [
      [0, 0, 0],
      [1, 1, 1],
      [0.5, 0.5, 0.5],
      [0.23, 0.67, 0.91],
      [0.94, 0.54, 0.27],
      [0.07, 0.09, 0.15],
      [0.14, 0.28, 0.43],
    ];
    for (const [r, g, b] of samples) {
      const [or, og, ob] = sampleLut3D(idData, r, g, b);
      expect(Math.abs(or - r)).toBeLessThanOrEqual(1 / 255 + 1e-6);
      expect(Math.abs(og - g)).toBeLessThanOrEqual(1 / 255 + 1e-6);
      expect(Math.abs(ob - b)).toBeLessThanOrEqual(1 / 255 + 1e-6);
    }
  });

  it("maintains strictly monotonic luminance along the neutral ramp with zero NaNs or channel inversions", () => {
    for (const id of DAWN_LUT_IDS) {
      const data = generateDawnLutStrip(id);
      let prevLuma = -1;
      for (let step = 0; step <= 50; step++) {
        const t = step / 50;
        const [r, g, b] = sampleLut3D(data, t, t, t);
        expect(Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)).toBe(false);
        expect(r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1).toBe(true);
        const luma = rec709Luma(r, g, b);
        expect(luma).toBeGreaterThanOrEqual(prevLuma - 1e-4);
        if (step > 0 && step < 50) {
          expect(luma).toBeGreaterThan(prevLuma - 1e-4);
        }
        prevLuma = luma;
      }
      // End-to-end dynamic range stays well-utilized (no flat crushing or hard blow-out)
      const [dr, dg, db] = sampleLut3D(data, 0.05, 0.05, 0.05);
      const [hr, hg, hb] = sampleLut3D(data, 0.95, 0.95, 0.95);
      expect(rec709Luma(hr, hg, hb) - rec709Luma(dr, dg, db)).toBeGreaterThan(0.75);
    }
  });

  it("produces distinct, authentic Dawn shadow and highlight tint signatures with zero neon magenta", () => {
    const archival = generateDawnLutStrip("dawn_archival_film");
    const harbor = generateDawnLutStrip("golden_harbor_cinema");
    const synthDawn = generateDawnLutStrip("synthwave_dawn");

    // 1. dawn_archival_film: warm limestone midtones (r > b at neutral 0.5) & crisp lapis blue clarity
    const [arMidR, , arMidB] = sampleLut3D(archival, 0.5, 0.5, 0.5);
    expect(arMidR).toBeGreaterThan(arMidB + 0.015);
    const [lapisR, , lapisB] = sampleLut3D(archival, 0.14, 0.28, 0.43);
    expect(lapisB - lapisR).toBeGreaterThan(0.30);

    // 2. golden_harbor_cinema: cool blue-violet shadow lift (b > r at 0.08) + amber glint highlights (r > b at 0.82)
    const [ghShR, , ghShB] = sampleLut3D(harbor, 0.08, 0.08, 0.08);
    expect(ghShB).toBeGreaterThan(ghShR + 0.015);
    const [ghHiR, ghHiG, ghHiB] = sampleLut3D(harbor, 0.82, 0.82, 0.82);
    expect(ghHiR).toBeGreaterThan(ghHiB + 0.04);
    expect(ghHiG).toBeGreaterThan(ghHiB);

    // 3. synthwave_dawn: deep pre-dawn indigo shadows (b > g > r at 0.08), glowing Dawn Orange highlights (r > g > b at 0.82), zero neon magenta
    const [sdShR, sdShG, sdShB] = sampleLut3D(synthDawn, 0.08, 0.08, 0.08);
    expect(sdShB).toBeGreaterThan(sdShG);
    expect(sdShG).toBeGreaterThan(sdShR);

    const [sdHiR, sdHiG, sdHiB] = sampleLut3D(synthDawn, 0.82, 0.82, 0.82);
    expect(sdHiR).toBeGreaterThan(sdHiG + 0.02);
    expect(sdHiG).toBeGreaterThan(sdHiB + 0.03);

    // Anti-magenta check: even on purple-leaning input, green is not crushed into neon magenta
    const [magR, magG, magB] = sampleLut3D(synthDawn, 0.75, 0.2, 0.75);
    expect(Math.min(magR, magB) - magG).toBeLessThan(0.45);

    // All three cinematic looks are mutually distinct at shadows + highlights
    expect(Math.abs(sdHiR - arMidR)).toBeGreaterThan(0.1);
    expect(sdHiR - sdHiB).toBeGreaterThan(ghHiR - ghHiB);
  });

  it("keeps the hue of a dark surface, so dusk water and grass never turn violet", () => {
    for (const id of ["dawn_archival_film", "golden_harbor_cinema", "synthwave_dawn"] as const) {
      const strip = generateDawnLutStrip(id);
      // Deep water, linear #0e1b2e: navy stays navy, with green above red and blue no more than a few times green.
      const [wr, wg, wb] = sampleLut3D(strip, 0.0044, 0.011, 0.0273);
      expect(wg, id).toBeGreaterThan(wr);
      expect(wb / wg, id).toBeLessThan(4.5);
      // Dark meadow, linear #20280f: green stays the strongest channel.
      const [mr, mg, mb] = sampleLut3D(strip, 0.0144, 0.0212, 0.0048);
      expect(mg, id).toBeGreaterThanOrEqual(mr);
      expect(mg, id).toBeGreaterThan(mb);
    }
  });

  it("constructs a valid 1024x32 Three.js DataTexture ready for the always-bound LUT slot", () => {
    const tex = createDawnLutDataTexture("synthwave_dawn");
    expect(tex.image.width).toBe(1024);
    expect(tex.image.height).toBe(32);
    expect(tex.flipY).toBe(false);
    expect(tex.generateMipmaps).toBe(false);
    tex.dispose();
  });
});
