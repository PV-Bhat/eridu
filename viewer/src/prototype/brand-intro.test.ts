/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import pkg from "../../package.json";
import indexHtmlRaw from "../../index.html?raw";
import bootTsRaw from "../boot.ts?raw";
import projectLogoSvgRaw from "../../public/brand/project-eridu-logo.svg?raw";
import sunMarkSvgRaw from "../../public/brand/open-eridu-sun-mark.svg?raw";
import cinemaBrandOverlayRaw from "./cinema-brand-overlay.tsx?raw";
import episodePlayerRaw from "./episode/episode-player.tsx?raw";
import {
  BRAND_LOGO_VIEWBOX,
  PEAK_HOLD_SEC,
  PROJECT_ERIDU_VERSION,
  SUN_MIN_EXPOSURE,
  SUN_PEAK_EXPOSURE,
  SUN_REVEAL_TARGET_EXPOSURE,
  VEIL_REVEAL_SEC,
  WORDMARK_FADE_SEC,
  brandIntroFrame,
  brandOutroFrame,
  dawnBandForProgress,
  lighthouseLanternOpacity,
  rayScalesForProgress,
  skylineTierOpacities,
  sunExposureForProgress,
  sunTranslateYForExposure,
} from "./brand-intro";

async function gzipByteLength(text: string): Promise<number> {
  const encoded = new TextEncoder().encode(text);
  const stream = new Blob([encoded]).stream().pipeThrough(new CompressionStream("gzip"));
  const compressed = await new Response(stream).arrayBuffer();
  return compressed.byteLength;
}

describe("Sprint 6 §3 rising-sun choreography (brandIntroFrame)", () => {
  it("maps sun exposure e(p) = 0.08 + 0.78*p across loading (Gate B3) and never shows full disc while loading", () => {
    const samples: Array<[number, number]> = [
      [0, 0.08],
      [0.25, 0.275],
      [0.5, 0.47],
      [0.75, 0.665],
      [1, 0.86],
    ];
    for (const [p, expectedExposure] of samples) {
      const f = brandIntroFrame(0, { loadingProgress01: p, holding: true });
      expect(f.phase).toBe("P0");
      expect(f.veil).toBe(1);
      expect(f.sunExposure).toBeCloseTo(expectedExposure, 4);
      expect(f.sunExposure).toBeLessThan(1);
      expect(f.sunTranslateY).toBeCloseTo(sunTranslateYForExposure(expectedExposure), 4);
    }
    expect(sunExposureForProgress(0)).toBeCloseTo(SUN_MIN_EXPOSURE, 5);
    expect(sunExposureForProgress(1)).toBeCloseTo(SUN_PEAK_EXPOSURE, 5);
  });

  it("scales the 5 sun rays progressively after half-rise (center -> inner -> outer)", () => {
    expect(rayScalesForProgress(0)).toEqual([0, 0, 0, 0, 0]);
    expect(rayScalesForProgress(0.35)).toEqual([0, 0, 0, 0, 0]);
    const rHalf = rayScalesForProgress(0.5);
    expect(rHalf[2]).toBeCloseTo(0.6, 4);
    expect(rHalf[1]).toBe(0);
    expect(rHalf[0]).toBe(0);
    const rMid = rayScalesForProgress(0.65);
    expect(rMid[2]).toBe(1);
    expect(rMid[1]).toBeCloseTo(0.6, 4);
    expect(rMid[3]).toBeCloseTo(0.6, 4);
    expect(rMid[0]).toBe(0);
    expect(rMid[4]).toBe(0);
    expect(rayScalesForProgress(0.9)).toEqual([1, 1, 1, 1, 1]);
  });

  it("sweeps skyline lit tiers outward (Gate B5) and lights lighthouse lantern at p >= 0.92", () => {
    expect(skylineTierOpacities(0.17)).toEqual([0, 0, 0, 0]);
    const t38 = skylineTierOpacities(0.38);
    expect(t38[0]).toBeCloseTo(1, 5);
    expect(t38[1]).toBe(0);
    expect(t38[2]).toBe(0);
    expect(t38[3]).toBe(0);

    const t58 = skylineTierOpacities(0.58);
    expect(t58[0]).toBe(1);
    expect(t58[1]).toBeCloseTo(1, 5);
    expect(t58[2]).toBe(0);

    const t78 = skylineTierOpacities(0.78);
    expect(t78[2]).toBeCloseTo(1, 5);
    expect(t78[3]).toBe(0);

    const t98 = skylineTierOpacities(0.98);
    expect(t98[0]).toBeCloseTo(1, 5);
    expect(t98[1]).toBeCloseTo(1, 5);
    expect(t98[2]).toBeCloseTo(1, 5);
    expect(t98[3]).toBeCloseTo(1, 5);

    expect(lighthouseLanternOpacity(0.91)).toBe(0);
    expect(lighthouseLanternOpacity(0.96)).toBeCloseTo(0.5, 4);
    expect(lighthouseLanternOpacity(1)).toBe(1);

    const dawnHalf = dawnBandForProgress(0.5);
    expect(dawnHalf.opacity).toBeCloseTo(Math.pow(0.5, 1.4), 5);
    expect(dawnHalf.scaleY).toBeCloseTo(0.8, 5);
  });

  it("never emits deleted P1 flash and holds peak -> 700ms monotonic dissolve with steady sun & synchronized fade (Gate B7)", () => {
    expect(PEAK_HOLD_SEC).toBe(0.9);
    expect(SUN_REVEAL_TARGET_EXPOSURE).toBe(SUN_PEAK_EXPOSURE);
    const peakTranslateY = sunTranslateYForExposure(SUN_PEAK_EXPOSURE);
    let prevVeil = 1;
    for (let t = 0; t <= PEAK_HOLD_SEC + VEIL_REVEAL_SEC + 0.05; t += 0.025) {
      const f = brandIntroFrame(t);
      expect(f.phase).not.toBe("P1");
      expect(f.haloOpacity).toBeLessThanOrEqual(0.22 + 1e-6);
      expect(f.veil).toBeGreaterThanOrEqual(0);
      expect(f.veil).toBeLessThanOrEqual(prevVeil + 1e-6);
      // Sun and caption opacity never exceed veil opacity; sun position stays constant during Beat 2 reveal
      expect(f.sunOpacity).toBeLessThanOrEqual(f.veil + 1e-6);
      expect(f.glyphOpacity).toBeLessThanOrEqual(f.veil + 1e-6);
      expect(f.sunTranslateY).toBeCloseTo(peakTranslateY, 4);
      prevVeil = f.veil;
    }

    // During 0..PEAK_HOLD_SEC (900ms) peak hold: veil stays 1, sun stays at 86% exposure, lantern lit
    const fHold = brandIntroFrame(PEAK_HOLD_SEC * 0.5);
    expect(fHold.phase).toBe("P2");
    expect(fHold.veil).toBe(1);
    expect(fHold.sunExposure).toBeCloseTo(SUN_PEAK_EXPOSURE, 4);
    expect(fHold.lanternOpacity).toBe(1);
    expect(fHold.firstLightWashOpacity).toBe(0);

    // At PEAK_HOLD_SEC + WORDMARK_FADE_SEC (900 + 300 = 1200ms, +1ms past IEEE-754 boundary): lockup & sun faded, sun held steady at peak position, veil still fading
    const fWordmarkDone = brandIntroFrame(PEAK_HOLD_SEC + WORDMARK_FADE_SEC + 0.001);
    expect(fWordmarkDone.phase).toBe("P3");
    expect(fWordmarkDone.settled).toBe(true);
    expect(fWordmarkDone.glyphOpacity).toBeCloseTo(0, 4);
    expect(fWordmarkDone.openOpacity).toBeCloseTo(0, 4);
    expect(fWordmarkDone.sunOpacity).toBeCloseTo(0, 4);
    expect(fWordmarkDone.sunTranslateY).toBeCloseTo(peakTranslateY, 3);
    expect(fWordmarkDone.veil).toBeGreaterThan(0.1);
    expect(fWordmarkDone.firstLightWashOpacity).toBeGreaterThan(0);

    // At PEAK_HOLD_SEC + VEIL_REVEAL_SEC (900 + 700 = 1600ms): veil completely dissolved
    const fDone = brandIntroFrame(PEAK_HOLD_SEC + VEIL_REVEAL_SEC);
    expect(fDone.phase).toBe("P4");
    expect(fDone.veil).toBeCloseTo(0, 4);
    expect(fDone.done).toBe(true);
  });

  it("is 100% pure deterministic and honors prefers-reduced-motion with zero sun motion and 220ms fade (Gate B9)", () => {
    expect(brandIntroFrame(0.45, { preDawnSec: 0.4 })).toEqual(brandIntroFrame(0.45, { preDawnSec: 0.4 }));
    const rmHold0 = brandIntroFrame(0, { holding: true, loadingProgress01: 0, reducedMotion: true });
    const rmHold1 = brandIntroFrame(0, { holding: true, loadingProgress01: 1, reducedMotion: true });
    expect(rmHold0.sunTranslateY).toBe(0);
    expect(rmHold1.sunTranslateY).toBe(0);

    const rmMid = brandIntroFrame(0.11, { reducedMotion: true });
    expect(rmMid.veil).toBeLessThan(0.5);
    expect(rmMid.sunTranslateY).toBe(0);

    const rmDone = brandIntroFrame(0.22, { reducedMotion: true });
    expect(rmDone.veil).toBeCloseTo(0, 4);
    expect(rmDone.done).toBe(true);

    const outro = brandOutroFrame(0.6, 2.5);
    expect(outro.opacity).toBe(1);
    expect(outro.scale).toBe(1);
  });
});

describe("Sprint 6 Gates B1, B2, B8, B10, B11 — index.html & brand assets invariants", () => {
  it("matches v{major} / v{version} of viewer/package.json and has zero v11 or malformed Open ERiDU casing (Gate B11)", () => {
    const major = pkg.version.split(".")[0];
    const expectedVersion = `v${major}`;
    const expectedFullVersion = `v${pkg.version}`;
    expect(PROJECT_ERIDU_VERSION).toBe(expectedFullVersion);

    expect(indexHtmlRaw).toContain("<title>Headcount Bench by Open ERiDU: multi-agent AI benchmark</title>");
    expect(indexHtmlRaw).toContain(`HEADCOUNT BENCH · BY OPEN ERiDU · RELEASE ${expectedFullVersion}`);
    expect(indexHtmlRaw).toContain(`<span class="arrival-scale">Open ERiDU · Project ERiDU ${expectedFullVersion}</span>`);
    expect(indexHtmlRaw).toContain(`content="Project ERiDU ${expectedFullVersion} coastal city observatory on Open ERiDU"`);
    expect(indexHtmlRaw).not.toContain('id="version-stamp"');
    expect(indexHtmlRaw).not.toMatch(/\bv11\b/);
    expect(indexHtmlRaw).not.toMatch(/open ERiDU|OpenERiDU|OpenEridu/);
    expect(bootTsRaw).not.toMatch(/\bv11\b/);
    expect(bootTsRaw).not.toMatch(/open ERiDU|OpenERiDU|OpenEridu/);
    expect(projectLogoSvgRaw).toContain(`data-version="${expectedVersion}"`);
    expect(sunMarkSvgRaw).not.toContain("currentColor");
    expect(sunMarkSvgRaw).not.toMatch(/open ERiDU|OpenERiDU|OpenEridu/);

    // Lockup geometry synced across all live copies: j-dot (x=334.3) maps to 224.3 + 334.3*0.84 = 505.112 (sun center 505.14)
    const canonicalProjectTransform = 'transform="translate(224.3 9.3) scale(0.84)"';
    expect(indexHtmlRaw).toContain(canonicalProjectTransform);
    expect(projectLogoSvgRaw).toContain(canonicalProjectTransform);
    expect(episodePlayerRaw).toContain(canonicalProjectTransform);
    expect(cinemaBrandOverlayRaw).toContain(canonicalProjectTransform);
    expect(BRAND_LOGO_VIEWBOX.height).toBe(496);
    expect(cinemaBrandOverlayRaw).toContain("data-full-version={PROJECT_ERIDU_VERSION}");
  });

  it("keeps index.html <= 36 KB raw, <= 12 KB gzip (incl. static GEO JSON-LD & noscript), Classical Roman horizon skyline, pre-paint theme tokens, Dawn Orange canonical, and two-flank beam (Sprint 8 Roman Arrival)", async () => {
    const rawBytes = new TextEncoder().encode(indexHtmlRaw).byteLength;
    const gzBytes = await gzipByteLength(indexHtmlRaw);
    expect(rawBytes).toBeLessThanOrEqual(36 * 1024);
    expect(gzBytes).toBeLessThanOrEqual(12 * 1024);

    // Classical Roman "Lighting Up the Dark" horizon skyline + progressive lit tiers + living touches
    expect(indexHtmlRaw).toContain('class="arrival-sky-night"');
    expect(indexHtmlRaw).toContain('class="arrival-parchment-sky"');
    expect(indexHtmlRaw).toContain('class="arrival-dawn-band"');
    expect(indexHtmlRaw).toContain('class="arrival-skyline-svg"');
    expect(indexHtmlRaw).toContain('id="skyline-lit-1"');
    expect(indexHtmlRaw).toContain('id="skyline-lit-4"');
    expect(indexHtmlRaw).toContain('id="skyline-lantern"');
    expect(indexHtmlRaw).toContain('class="arrival-birds"');
    expect(indexHtmlRaw).toContain('class="arrival-flags"');
    expect(indexHtmlRaw).toContain('class="arrival-smoke-puff');
    expect(indexHtmlRaw).toContain('class="arrival-water-glint"');
    expect(indexHtmlRaw).not.toContain('class="arrival-pct"');
    expect(indexHtmlRaw).toContain('class="arrival-scale"');
    expect(indexHtmlRaw).not.toContain('id="version-stamp"');
    expect(indexHtmlRaw).not.toContain("arrival-horizon-pct");

    // Pre-paint theme script reads eridu.atlas.theme (default light) so Parchment never flashes navy
    expect(indexHtmlRaw).toContain('localStorage.getItem("eridu.atlas.theme")');
    expect(indexHtmlRaw).toContain('data-theme');

    expect(indexHtmlRaw).toContain('<link rel="stylesheet" href="./fonts/fonts.css">');
    expect(indexHtmlRaw).not.toMatch(/<link[^>]+href=["']https?:.*?fonts/i);
    // Dawn Orange locked canonical (white-sun dead code removed)
    expect(indexHtmlRaw).not.toContain('data-sun="white"');
    expect(indexHtmlRaw).not.toContain("sun-disc-grad-white");
    expect(indexHtmlRaw).not.toContain('get("sun")');
    expect(indexHtmlRaw).toContain("--sun-disc-fill:url(#sun-disc-grad-orange)");
    // Filled sun disc painted AFTER rays so rays emerge from behind the rim
    expect(indexHtmlRaw).not.toContain('id="sunburst" fill="none"');
    expect(indexHtmlRaw.indexOf('id="ray-5"')).toBeLessThan(indexHtmlRaw.indexOf('id="sun-disc"'));
    // Two-flank honest horizon rail & beam bound to --arrival-progress (no --horizon-glide)
    expect(indexHtmlRaw).toContain("arrival-horizon-rail--l");
    expect(indexHtmlRaw).toContain("arrival-horizon-rail--r");
    expect(indexHtmlRaw).toContain("arrival-horizon-line--l");
    expect(indexHtmlRaw).toContain("arrival-horizon-line--r");
    expect(indexHtmlRaw).not.toContain("--horizon-glide");
    // Caption opacity tied directly to --glyph-opacity for synchronized Beat 2 dissolve
    expect(indexHtmlRaw).toContain(".reading{");
    expect(indexHtmlRaw).toContain("opacity:var(--glyph-opacity,1)");
    // Horizon unit math aligns viewBox top offset (285u) to i-stem horizonY (263 - (-22))
    expect(BRAND_LOGO_VIEWBOX.horizonY - BRAND_LOGO_VIEWBOX.minY).toBe(BRAND_LOGO_VIEWBOX.horizonOffsetY);
    expect(indexHtmlRaw).toContain("top:calc(var(--horizon-y) - 285 * var(--u))");
  });
});
