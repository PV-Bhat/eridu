import { describe, expect, it } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import { renderVersionStampSvg } from "../brand-intro";
import { formatAct2CurtainLabels, formatAct2TradeNotice } from "../corpus-facts";
import { resolveCurtainLabels } from "../ui/curtain-overlay";
import { validateEpisodeManifest } from "./episode-manifest";

describe("EpisodeManifestV1 schema & ep1.json validation", () => {
  it("validates public/episodes/ep1.json cleanly with 6 chapters totaling 168s", () => {
    const res = validateEpisodeManifest(ep1Json);
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.manifest?.id).toBe("ep1-the-minds-went-quiet");
    expect(res.manifest?.runId).toBe("astra-castle-n20-02");
    expect(res.manifest?.compareRunId).toBe("astra-castle-n20-01");
    expect(res.manifest?.chapters).toHaveLength(6);
    expect(res.manifest?.durationSec).toBe(168);
  });

  it("rejects malformed manifests with clear diagnostic errors", () => {
    const bad = validateEpisodeManifest({ version: 2, id: "", chapters: [] });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(2);
  });
});

describe("Sprint 7 §6 build-time version stamp & §8.2 Act II curtain honesty", () => {
  it("renders inline SVG stroke-glyph version stamp dynamically for v12.1.0", () => {
    const svg = renderVersionStampSvg("12.1.0");
    expect(svg).toContain('id="version-stamp"');
    expect(svg).toContain('data-version="v12"');
    expect(svg).toContain('data-full-version="v12.1.0"');
    expect(svg).toContain('id="ver-0-v"');
    expect(svg).toContain('id="ver-1-1"');
    expect(svg).toContain('id="ver-2-2"');
    expect(svg).toContain('id="ver-3-dot"');
    expect(svg).toContain('id="ver-4-1"');
    expect(svg).toContain('id="ver-5-dot"');
    expect(svg).toContain('id="ver-6-0"');
  });

  it("formats Act II curtain labels and trade notice honestly from corpus-facts", () => {
    expect(formatAct2TradeNotice()).toBe(
      "Transfers shown are from Day 100, the last day recorded. Days 101–400 record the score only.",
    );
    expect(resolveCurtainLabels({ leftLabel: "City", rightLabel: "Trade · D100", activeRightView: "trade", act2: true })).toEqual(
      formatAct2CurtainLabels("Trade"),
    );
    expect(resolveCurtainLabels({ leftLabel: "City", rightLabel: "Trade", activeRightView: "trade", act2: false })).toEqual({
      left: "City",
      right: "Trade",
    });
  });
});
