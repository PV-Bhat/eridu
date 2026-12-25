import { describe, expect, it } from "vitest";
import corpusJson from "../../../public/corpus/eridu-all-runs-corpus.json";
import landingSeriesJson from "../../../public/corpus/landing-series.json";
import ep1Json from "../../../public/episodes/ep1.json";
import ep2Json from "../../../public/episodes/ep2.json";
import ep3Json from "../../../public/episodes/ep3.json";
import logoSvg from "../../../public/brand/project-eridu-logo.svg?raw";
import pkgJson from "../../../package.json";
import { CORPUS_FACTS } from "../corpus-facts";
import { EPISODE_REGISTRY, getEpisodeById } from "../platform/episode-registry";
import { ACT2_HONESTY_CAVEAT, FINDINGS_CATALOG, getFindingById } from "./findings-catalog";

interface CorpusRunRow {
  name: string;
  n: number;
  score: number;
  afterlife?: {
    d100Score?: number;
    lastDay?: number;
    lastScore?: number;
    regime?: string;
  } | null;
}

describe("v12.9.0 shared contracts (findings catalog, episode registry, landing series, fonts)", () => {
  const runs = (corpusJson as unknown as { runs: CorpusRunRow[] }).runs;
  const runsByName = new Map(runs.map((r) => [r.name, r]));

  it("ships all 13 corpus-verified findings with zero em or en dashes", () => {
    expect(FINDINGS_CATALOG).toHaveLength(13);
    const expectedIds = [
      "parity",
      "beat-parity",
      "opus-gap",
      "soloist",
      "richest",
      "overtake",
      "peak",
      "accelerate",
      "stall",
      "reversal",
      "framing",
      "imports",
      "institutionalization",
    ];
    expect(FINDINGS_CATALOG.map((f) => f.id)).toEqual(expectedIds);
    expect(new Set(FINDINGS_CATALOG.map((f) => f.lens))).toEqual(
      new Set(["city", "agents", "trade", "policies", "signals", "awake", "score"]),
    );
    expect(getFindingById("talk-trade")).toBeUndefined();
    expect(JSON.stringify(FINDINGS_CATALOG)).not.toMatch(/92\.9|88\.9|92\.6|3,244/);

    for (const f of FINDINGS_CATALOG) {
      expect(getFindingById(f.id)).toBe(f);
      expect(runsByName.has(f.runId), `missing corpus run ${f.runId}`).toBe(true);
      if (f.compareRunId) {
        expect(runsByName.has(f.compareRunId), `missing compare run ${f.compareRunId}`).toBe(true);
      }
      if (f.era === "act2") {
        expect(f.day).toBeGreaterThan(100);
        expect(f.caveat).toBe(ACT2_HONESTY_CAVEAT);
      } else {
        expect(f.day).toBeGreaterThanOrEqual(1);
        expect(f.day).toBeLessThanOrEqual(100);
      }
      const copy = [f.claim, f.metric.label, f.metric.value, f.caveat ?? ""].join(" ");
      expect(copy).not.toMatch(/[\u2013\u2014]/);
    }

    const richest = runsByName.get("astra-castle-n20-01")!;
    expect(richest.score).toBe(13780860);

    const peak = runsByName.get("astra-castle-n3-02")!;
    expect(peak.afterlife?.lastDay).toBe(400);
    expect(Number(((peak.afterlife!.lastScore! / peak.afterlife!.d100Score!)).toFixed(1))).toBe(189.3);
    expect(CORPUS_FACTS.peakContinuation.runId).toBe("astra-castle-n3-02");

    const reversal = runsByName.get("neon-solo-01-b")!;
    expect(reversal.afterlife?.regime).toBe("reversal");
    expect(reversal.afterlife?.lastDay).toBe(139);

    const stall = runsByName.get("neon-castle-n3-01")!;
    expect(stall.afterlife?.regime).toBe("stalled");
    expect(stall.afterlife?.lastDay).toBe(163);
    expect(Number((stall.afterlife!.lastScore! / stall.afterlife!.d100Score!).toFixed(2))).toBe(1.83);
  });

  it("ships episode registry matching real manifests in public/episodes/", () => {
    expect(EPISODE_REGISTRY).toHaveLength(3);
    expect(getEpisodeById("ep1")?.status).toBe("playable");
    expect(getEpisodeById(1)?.runId).toBe("astra-castle-n20-02");
    expect(getEpisodeById("ep2")?.status).toBe("in-production");
    expect(getEpisodeById("ep2")?.runId).toBe("astra-castle-n3-02");
    expect(getEpisodeById("ep3")?.status).toBe("in-production");
    expect(getEpisodeById("ep3")?.runId).toBe("neon-solo-01-b");

    const manifests = { ep1: ep1Json, ep2: ep2Json, ep3: ep3Json };
    for (const ep of EPISODE_REGISTRY) {
      const doc = manifests[ep.id];
      expect(doc.id).toBe(ep.slug);
      expect(doc.number).toBe(ep.number);
      expect(doc.title).toBe(ep.title);
      expect(doc.runId).toBe(ep.runId);
      expect(doc.durationSec).toBe(ep.durationSec);
      expect(runsByName.has(ep.runId)).toBe(true);
      expect([ep.title, ep.logline, ep.facts].join(" ")).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it("ships corpus-verified Day 100 to 400 Astra landing-series.json with Day 167 overtake", () => {
    expect(landingSeriesJson.dayStart).toBe(100);
    expect(landingSeriesJson.dayEnd).toBe(400);
    expect(landingSeriesJson.overtake.day).toBe(167);
    expect(landingSeriesJson.overtake.winnerRunId).toBe("astra-castle-n20-02");
    expect(landingSeriesJson.overtake.runnerUpRunId).toBe("astra-castle-n20-01");
    expect(landingSeriesJson.overtake.winnerScore).toBeGreaterThan(
      landingSeriesJson.overtake.runnerUpScore,
    );

    const s02 = landingSeriesJson.series.find((s) => s.runId === "astra-castle-n20-02")!;
    const s01 = landingSeriesJson.series.find((s) => s.runId === "astra-castle-n20-01")!;
    expect(s02.days).toHaveLength(301);
    expect(s01.days).toHaveLength(301);
    expect(s02.scores).toHaveLength(301);
    expect(s01.scores).toHaveLength(301);

    const c02 = runsByName.get("astra-castle-n20-02")!;
    const c01 = runsByName.get("astra-castle-n20-01")!;
    expect(s02.d100Score).toBe(c02.afterlife!.d100Score);
    expect(s02.d400Score).toBe(c02.afterlife!.lastScore);
    expect(s01.d100Score).toBe(c01.afterlife!.d100Score);
    expect(s01.d400Score).toBe(c01.afterlife!.lastScore);

    const idx166 = s02.days.indexOf(166);
    const idx167 = s02.days.indexOf(167);
    expect(s02.scores[idx166]!).toBeLessThan(s01.scores[idx166]!);
    expect(s02.scores[idx167]!).toBeGreaterThan(s01.scores[idx167]!);
  });

  it("declares self-hosted Latin woff2 font faces strictly under 140 KB total", async () => {
    const fsMod = (await import(/* @vite-ignore */ "node:" + "fs")) as {
      readdirSync(p: string): string[];
      readFileSync(p: string): Uint8Array;
      readFileSync(p: string, enc: "utf8"): string;
    };
    const pathMod = (await import(/* @vite-ignore */ "node:" + "path")) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const urlMod = (await import(/* @vite-ignore */ "node:" + "url")) as {
      fileURLToPath(u: string): string;
    };
    const here = pathMod.resolve(urlMod.fileURLToPath(import.meta.url), "..");
    const fontsDir = pathMod.resolve(here, "..", "..", "..", "public", "fonts");
    const fontsCss = fsMod.readFileSync(pathMod.join(fontsDir, "fonts.css"), "utf8");
    const woffFiles = fsMod.readdirSync(fontsDir).filter((f) => f.endsWith(".woff2"));
    expect(woffFiles.length).toBeGreaterThanOrEqual(5);

    let totalBytes = 0;
    for (const f of woffFiles) {
      const bytes = fsMod.readFileSync(pathMod.join(fontsDir, f));
      expect(String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)).toBe("wOF2");
      totalBytes += bytes.byteLength;
      expect(fontsCss).toContain(`./${f}`);
    }
    expect(totalBytes).toBeLessThanOrEqual(140 * 1024);
    expect(fontsCss).toContain('font-family: "Newsreader"');
    expect(fontsCss).toContain('font-family: "Inter"');
    expect(fontsCss).toContain('font-family: "IBM Plex Mono"');
    expect(fontsCss).toContain("font-display: swap");
  });

  it("pins viewer package.json, __APP_VERSION__, and logo SVG to 12.9.0", () => {
    expect(pkgJson.version).toBe("12.9.0");
    expect(__APP_VERSION__).toBe("12.9.0");
    expect(logoSvg).toContain('data-full-version="v12.9.0"');
    expect(logoSvg).toContain('aria-label="Project ERiDU v12.9.0"');
  });
});
