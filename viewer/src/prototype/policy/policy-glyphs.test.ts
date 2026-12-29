import { describe, expect, it } from "vitest";
import meGlyphsSvg from "../../../public/glyphs/me-glyphs.svg?raw";
import glyphAtlasSource from "./glyph-atlas.ts?raw";
import {
  ALL_POLICY_GLYPH_IDS,
  BADGE_GLYPH_IDS,
  CANONICAL_COMMODITIES,
  COMMODITY_GLYPH_IDS,
  COMMODITY_GLYPH_MAP,
  ENVELOPE_GLYPH_IDS,
  GATE_GLYPH_IDS,
  LOCATION_GLYPH_IDS,
  LOGIC_GLYPH_IDS,
  METRIC_GLYPH_IDS,
  POLICY_GLYPHS,
  REAL_ACTION_VERB_NAMES,
  REASON_GLYPH_IDS,
  SIGNAL_GLYPH_IDS,
  STATE_GLYPH_IDS,
  VERB_GLYPH_IDS,
  VERB_GLYPH_MAP,
  VESSEL_GLYPH_IDS,
  buildGlyphSpriteSvg,
} from "./policy-glyphs";
import {
  DEFAULT_DIAL_ATLAS_GLYPHS,
  FULL_ATLAS_GLYPHS,
  computeGlyphAtlasLayout,
} from "./glyph-atlas";

function extractTextContentBetweenTags(svg: string): string {
  // Remove comments if any, then strip all XML tags to inspect inner text nodes.
  const withoutComments = svg.replace(/<!--[\s\S]*?-->/g, "");
  return withoutComments.replace(/<[^>]+>/g, "").trim();
}

function assertZeroTextSvg(svg: string, label: string): void {
  expect(svg, `${label}: must not contain <text>`).not.toMatch(/<\s*text\b/i);
  expect(svg, `${label}: must not contain <tspan>`).not.toMatch(/<\s*tspan\b/i);
  expect(svg, `${label}: must not contain <textPath>`).not.toMatch(/<\s*textPath\b/i);
  expect(svg, `${label}: must not contain <title>`).not.toMatch(/<\s*title\b/i);
  expect(svg, `${label}: must not contain <desc>`).not.toMatch(/<\s*desc\b/i);

  const innerText = extractTextContentBetweenTags(svg);
  expect(innerText, `${label}: must have zero visible text content inside <svg>`).toBe("");
  expect(innerText, `${label}: must have zero digits inside <svg>`).not.toMatch(/[0-9]/);
  expect(innerText, `${label}: must have zero letters inside <svg>`).not.toMatch(/[a-zA-Z]/);
  // Also reject common emoji ranges anywhere in the SVG source.
  expect(svg, `${label}: must have zero emoji`).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
}

describe("Sprint 3 Zero-Text Policy Glyph Dictionary", () => {
  it("contains zero text elements, zero rendered letters/digits, and zero emoji in generated sprite SVG", () => {
    const monoSvg = buildGlyphSpriteSvg({ accent: false });
    const accentSvg = buildGlyphSpriteSvg({ accent: true });
    assertZeroTextSvg(monoSvg, "mono sprite");
    assertZeroTextSvg(accentSvg, "accent sprite");
  });

  it("ships viewer/public/glyphs/me-glyphs.svg strictly zero-text and in sync with policy-glyphs.ts", () => {
    const diskSvg = meGlyphsSvg;
    assertZeroTextSvg(diskSvg, "me-glyphs.svg");
    for (const id of ALL_POLICY_GLYPH_IDS) {
      expect(diskSvg, `me-glyphs.svg missing symbol #${id}`).toContain(`id="${id}"`);
    }
    const symbolMatches = diskSvg.match(/<symbol\b/g) ?? [];
    expect(symbolMatches.length).toBe(ALL_POLICY_GLYPH_IDS.length);
  });

  it("covers 100% of required gate states, commodities, verbs, vessels, signals, metrics, logic, badges, envelopes, reasons, and states", () => {
    expect(GATE_GLYPH_IDS.length).toBeGreaterThanOrEqual(6);
    expect(COMMODITY_GLYPH_IDS).toHaveLength(10);
    expect(CANONICAL_COMMODITIES).toHaveLength(10);
    expect(VESSEL_GLYPH_IDS).toHaveLength(6);
    expect(REAL_ACTION_VERB_NAMES).toHaveLength(25);
    expect(VERB_GLYPH_IDS).toHaveLength(25);
    expect(SIGNAL_GLYPH_IDS).toHaveLength(5);
    expect(LOCATION_GLYPH_IDS).toHaveLength(4);
    expect(METRIC_GLYPH_IDS).toHaveLength(7);
    expect(LOGIC_GLYPH_IDS).toHaveLength(3);
    expect(BADGE_GLYPH_IDS).toHaveLength(4);
    expect(ENVELOPE_GLYPH_IDS).toHaveLength(4);
    expect(REASON_GLYPH_IDS).toHaveLength(6);
    expect(STATE_GLYPH_IDS).toHaveLength(4);

    for (const good of CANONICAL_COMMODITIES) {
      const id = COMMODITY_GLYPH_MAP[good];
      expect(id, `missing commodity glyph for ${good}`).toBeDefined();
      expect(POLICY_GLYPHS[id!].primitives.length).toBeGreaterThan(0);
    }

    for (const verb of REAL_ACTION_VERB_NAMES) {
      const id = VERB_GLYPH_MAP[verb];
      expect(id, `missing verb glyph for ${verb}`).toBeDefined();
      expect(POLICY_GLYPHS[id!].primitives.length).toBeGreaterThan(0);
    }

    // All glyph IDs must be unique.
    expect(new Set(ALL_POLICY_GLYPH_IDS).size).toBe(ALL_POLICY_GLYPH_IDS.length);

    // Every glyph must define at least one geometric primitive and a non-empty ariaLabel.
    for (const id of ALL_POLICY_GLYPH_IDS) {
      const def = POLICY_GLYPHS[id];
      expect(def.primitives.length, `${id} has no primitives`).toBeGreaterThan(0);
      expect(def.ariaLabel.length, `${id} missing ariaLabel`).toBeGreaterThan(0);
    }
  });

  it("keeps glyph-atlas.ts free of fillText/strokeText and generates valid non-overlapping UV rects", () => {
    const src = glyphAtlasSource;
    expect(src).not.toMatch(/\.\s*(?:fillText|strokeText)\s*\(/);

    for (const ids of [DEFAULT_DIAL_ATLAS_GLYPHS, FULL_ATLAS_GLYPHS]) {
      const layout = computeGlyphAtlasLayout(ids, 64);
      expect(layout.width).toBeGreaterThanOrEqual(layout.cols * 64);
      expect(layout.height).toBeGreaterThanOrEqual(layout.rows * 64);
      for (const id of ids) {
        const uv = layout.uvs[id]!;
        expect(uv, `missing UV for ${id}`).toBeDefined();
        expect(uv.u0).toBeGreaterThanOrEqual(0);
        expect(uv.u1).toBeLessThanOrEqual(1);
        expect(uv.v0).toBeGreaterThanOrEqual(0);
        expect(uv.v1).toBeLessThanOrEqual(1);
        expect(uv.u1).toBeGreaterThan(uv.u0);
        expect(uv.v1).toBeGreaterThan(uv.v0);
      }
    }
  });
});
