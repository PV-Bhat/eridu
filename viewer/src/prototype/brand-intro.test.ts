import { describe, expect, it } from "vitest";
import { BRAND_LOGO_VIEWBOX, brandIntroFrame, brandOutroFrame } from "./brand-intro";

describe("brandIntroFrame deterministic navy pre-dawn choreography (§1.3)", () => {
  it("holds P0 pre-dawn with flat navy veil, rising coral sunburst (24px), and dawn glow 0 -> 22% alpha", () => {
    const f0 = brandIntroFrame(0, { loadingProgress01: 0, holding: true });
    expect(f0.phase).toBe("P0");
    expect(f0.veil).toBe(1);
    expect(f0.haloOpacity).toBeCloseTo(0, 5);
    expect(f0.sunTranslateY).toBeCloseTo(24, 4);
    expect(f0.glyphOpacity).toBe(1);
    expect(f0.openOpacity).toBeCloseTo(0.7, 4);

    const fMid = brandIntroFrame(0.2, { preDawnSec: 0.4, loadingProgress01: 0.65, holding: true });
    expect(fMid.phase).toBe("P0");
    expect(fMid.veil).toBe(1);
    expect(fMid.horizonGrow01).toBeCloseTo(0.65, 5);
    expect(fMid.haloOpacity).toBeCloseTo(0.22 * 0.65, 5);
    expect(fMid.sunTranslateY).toBeCloseTo(24 * 0.35, 4);

    const fFull = brandIntroFrame(0.4, { loadingProgress01: 1, holding: true });
    expect(fFull.haloOpacity).toBeCloseTo(0.22, 5);
    expect(fFull.sunTranslateY).toBeCloseTo(0, 4);
    expect(fFull.sunY).toBeCloseTo(BRAND_LOGO_VIEWBOX.sunRestY, 4);
  });

  it("never emits the deleted P1 flash phase and never exceeds 22% dawn glow alpha", () => {
    for (let t = 0; t <= 0.8; t += 0.025) {
      const f = brandIntroFrame(t);
      expect(f.phase).not.toBe("P1");
      expect(f.haloOpacity).toBeLessThanOrEqual(0.22 + 1e-6);
      expect(f.veil).toBeGreaterThanOrEqual(0);
      expect(f.veil).toBeLessThanOrEqual(1);
    }
  });

  it("fades wordmark over first 300ms and veil over 700ms ease-out (<= 800ms total)", () => {
    const fStart = brandIntroFrame(0.0);
    expect(fStart.veil).toBeCloseTo(1, 4);
    expect(fStart.glyphOpacity).toBeCloseTo(1, 4);
    expect(fStart.openOpacity).toBeCloseTo(0.7, 4);

    const f150 = brandIntroFrame(0.15);
    expect(f150.phase).toBe("P2");
    expect(f150.glyphOpacity).toBeLessThan(0.5);
    expect(f150.veil).toBeGreaterThan(0.4);

    const f300 = brandIntroFrame(0.30);
    expect(f300.settled).toBe(true);
    expect(f300.glyphOpacity).toBeCloseTo(0, 4);
    expect(f300.openOpacity).toBeCloseTo(0, 4);
    expect(f300.veil).toBeGreaterThan(0.1);

    const f700 = brandIntroFrame(0.70);
    expect(f700.phase).toBe("P4");
    expect(f700.veil).toBeCloseTo(0, 4);
    expect(f700.haloOpacity).toBeCloseTo(0, 4);
    expect(f700.done).toBe(true);
  });

  it("is 100% pure deterministic and honors prefers-reduced-motion (220ms)", () => {
    expect(brandIntroFrame(0.35, { preDawnSec: 0.4 })).toEqual(brandIntroFrame(0.35, { preDawnSec: 0.4 }));
    const rmHold = brandIntroFrame(0, { holding: true, loadingProgress01: 0.5, reducedMotion: true });
    expect(rmHold.sunTranslateY).toBe(0);

    const rmMid = brandIntroFrame(0.11, { reducedMotion: true });
    expect(rmMid.veil).toBeLessThan(0.5);
    expect(rmMid.haloOpacity).toBeLessThanOrEqual(0.22);

    const rmDone = brandIntroFrame(0.22, { reducedMotion: true });
    expect(rmDone.veil).toBeCloseTo(0, 4);
    expect(rmDone.done).toBe(true);

    const outro = brandOutroFrame(0.6, 2.5);
    expect(outro.opacity).toBe(1);
    expect(outro.scale).toBe(1);
  });
});
