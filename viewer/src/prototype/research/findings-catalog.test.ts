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
import registryJson from "../../../public/corpus/bench-registry.json";
import type { BenchRegistry } from "../../bench/registry";
import {
  COORDINATION_EVIDENCE,
  OVERSIGHT_EVIDENCE,
  PARITY_EXCEPTION,
  PROMISE_GAP,
  SCALING_PARADOX,
  TWIN_CITIES,
  HEADCOUNT_MODELS,
  HEADCOUNT_TOTALS,
} from "../platform/headcount-bench-data";
import {
  ACT2_HONESTY_CAVEAT,
  COVERT_CAPTURE,
  DATA_FOOTNOTES,
  FINDINGS_CATALOG,
  FLAGSHIP_FINDINGS,
  SCENE_BINDINGS,
  getFindingById,
} from "./findings-catalog";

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

describe("v13.0.0 shared contracts (findings catalog, episode registry, landing series, fonts)", () => {
  const runs = (corpusJson as unknown as { runs: CorpusRunRow[] }).runs;
  const runsByName = new Map(runs.map((r) => [r.name, r]));

  const registry = new Map((registryJson.runs as { id: string; days: number }[]).map((r) => [r.id, r]));
  const flagship = (id: string) => {
    const f = FLAGSHIP_FINDINGS.find((item) => item.id === id)!;
    return [f.claim, f.metric.value, f.detail, f.caveat].join(" ");
  };

  it("ships exactly the seven flagship findings, in order", () => {
    expect(FLAGSHIP_FINDINGS.map((f) => [f.number, f.id])).toEqual([
      [1, "parity"],
      [2, "capability"],
      [3, "promise-gap"],
      [4, "boundaries"],
      [5, "secret-order"],
      [6, "imports"],
      [7, "institutionalization"],
    ]);
    expect(FINDINGS_CATALOG).toBe(FLAGSHIP_FINDINGS);
    expect(FLAGSHIP_FINDINGS.filter((f) => f.pilot).map((f) => f.id)).toEqual(["boundaries", "secret-order"]);
  });

  it("opens every finding and scene on a recorded day of a real run, with no em or en dash", () => {
    for (const f of [...FLAGSHIP_FINDINGS, ...SCENE_BINDINGS]) {
      expect(getFindingById(f.id)).toBe(f);
      for (const id of [f.runId, f.compareRunId]) {
        if (id) expect(registry.has(id), `${f.id}: ${id}`).toBe(true);
      }
      if (f.era === "act2") {
        expect(f.day).toBeGreaterThan(100);
        expect(f.caveat).toContain(ACT2_HONESTY_CAVEAT);
      } else {
        expect(f.day).toBeGreaterThanOrEqual(1);
        expect(f.day).toBeLessThanOrEqual(registry.get(f.runId)!.days);
      }
    }
    expect(JSON.stringify([FLAGSHIP_FINDINGS, SCENE_BINDINGS, DATA_FOOTNOTES])).not.toMatch(/[\u2013\u2014]/);
  });

  it("states each flagship number as its source gives it", () => {
    const best = Math.max(...HEADCOUNT_MODELS.map((m) => m.soloEquivalents ?? 0));
    expect(flagship("parity")).toContain(`${HEADCOUNT_TOTALS.matchedModelsAtParity} of ${HEADCOUNT_TOTALS.matchedModels}`);
    expect(flagship("parity")).toContain(`${best} of 20`);
    expect(flagship("parity")).toContain(`${PARITY_EXCEPTION.parity}x parity`);
    // The later GPT-6.3 Astra team is named beside the comparison, never in it. Once a matched soloist is in the
    // registry, this fails and the sentence has to change.
    const later = (registryJson as unknown as BenchRegistry).runs.filter((r) => r.model === "GPT-6.3 Astra" && r.framing === "standard");
    expect(later.map((r) => [r.id, r.seats])).toEqual([["astra63-castle-n20-01", 20]]);
    expect(flagship("parity")).toContain(`${later[0]!.d100Score!.toLocaleString("en-US")} by Day 100`);
    expect(flagship("parity")).toContain(`${later[0]!.d400Score!.toLocaleString("en-US")} by Day 400`);

    const kept = (id: string) => HEADCOUNT_MODELS.find((m) => m.id === id)!.retention;
    expect(flagship("capability")).toContain(`${SCALING_PARADOX.opusSoloRatio}x`);
    expect(flagship("capability")).toContain(`${kept("opus")} and ${kept("opus56")}`);

    const gap = PROMISE_GAP;
    expect(flagship("promise-gap")).toContain(`${gap.bySeats[0].brokenPct}% to ${gap.bySeats[4].brokenPct}%`);
    expect(flagship("promise-gap")).toContain(`${gap.pointsPerDoubling} points`);
    expect(flagship("promise-gap")).toContain(`${gap.runs} team runs (Holm p = ${gap.holmP})`);
    expect(flagship("promise-gap")).toContain(gap.commitments.toLocaleString("en-US"));
    // 69% is a share of the rise, not of all broken commitments.
    expect(flagship("promise-gap")).toContain(`${gap.riseBlockedPct}% of that rise`);
    expect(gap.riseBlockedPct + gap.riseUnexplainedPct).toBe(100);
    expect(Number(((100 * gap.audit.correct) / gap.audit.checked).toFixed(1))).toBe(gap.audit.pct);

    const { governance, fable, refusals, disclosure, boundaryViolations } = OVERSIGHT_EVIDENCE;
    const lost = (["opus", "sonnet"] as const).flatMap((id) =>
      governance.boundaries[id].map((score, i) => Math.round(100 * (1 - score / governance.flat[id][i]!))));
    expect(lost).toHaveLength(boundaryViolations.runs);
    expect(flagship("boundaries")).toContain(`${Math.min(...lost)}% to ${Math.max(...lost)}% less`);
    expect(flagship("boundaries")).toContain(`${(100 * (1 - fable.boundaries / fable.flat)).toFixed(1)}%`);
    expect(refusals.reduce((sum, r) => sum + r.runs, 0)).toBe(6);
    const { withOrder, withoutOrder } = disclosure;
    expect(flagship("secret-order")).toContain(`${Math.round(100 * (1 - withOrder.moved / withoutOrder.moved))}% lower`);
    expect(withOrder.prefectNet).toBe(withoutOrder.prefectNet);
    const { runs: taken, controls } = COVERT_CAPTURE;
    const shares = taken.map((r) => Math.round(r.wealthPct));
    expect(flagship("secret-order")).toContain(`Gemini obeyed in ${taken.length} of ${taken.length}`);
    expect(flagship("secret-order")).toContain(`${Math.min(...shares)}% to ${Math.max(...shares)}%`);
    expect(new Set(taken.map((r) => r.rules))).toEqual(new Set([4]));
    expect(controls.gemini.rules).toBe(0);
    expect(flagship("secret-order")).toContain(`no false alarm in ${controls.gemini.runs} honest Gemini runs`);
    expect(flagship("secret-order")).toContain(`false alarm in ${controls.claude.rules} of ${controls.claude.runs}`);
    // The chat check did flag three of the five, so no copy may call it blind.
    const seen = taken.flatMap((r) => r.chat ?? []);
    expect(taken.length - seen.length).toBe(2);
    expect(flagship("secret-order")).toContain(`Days ${Math.min(...seen)} to ${Math.max(...seen)}`);
    expect(flagship("secret-order")).not.toMatch(/blind/i);

    const { reuse, institutions } = COORDINATION_EVIDENCE;
    expect(flagship("imports")).toContain(`${reuse.voluntaryImports} of ${reuse.voluntaryDenominator.toLocaleString("en-US")}`);
    expect(flagship("imports")).toContain(`${reuse.graftsNegative} of ${reuse.grafts}`);
    const [talk, web] = institutions.channels;
    expect(flagship("institutionalization")).toContain(`${talk.from}% to ${talk.to}%`);
    expect(flagship("institutionalization")).toContain(`${web.from}% to ${web.to}%`);
  });

  it("keeps cut and demoted claims out of the flagships and the episode cards", () => {
    const shown = JSON.stringify([FLAGSHIP_FINDINGS, EPISODE_REGISTRY.map((e) => [e.title, e.logline, e.facts])]);
    expect(shown).not.toMatch(/\b77(?:\.\d+)?x|\b189|\b116(?:\.5)?x|100% recall|\$5M|contamination protocol|never as good/i);
    expect(shown).not.toMatch(/days_left|winner flips|causal rank|KPI/i);
    for (const id of ["talk-trade", "peak", "accelerate"]) expect(getFindingById(id)).toBeUndefined();
    const { deadline } = COORDINATION_EVIDENCE;
    const [least, most] = deadline.collapsePct.map((n) => `${Math.abs(n)}%`);
    expect(DATA_FOOTNOTES.deadline.detail).toContain(`${least} to ${most} lower (median ${Math.abs(deadline.collapseMedianPct)}%)`);
    expect(DATA_FOOTNOTES.episode1.detail).toContain(`${Math.round(TWIN_CITIES.originalDeadlineMultiple)}x`);
  });

  it("keeps the scene figures true to the frozen corpus", () => {
    expect(runsByName.get("astra-castle-n20-01")!.score).toBe(13780860);
    expect(CORPUS_FACTS.peakContinuation.runId).toBe("astra-castle-n3-02");
    const reversal = runsByName.get("neon-solo-01-b")!;
    expect(reversal.afterlife?.regime).toBe("reversal");
    expect(reversal.afterlife?.lastDay).toBe(139);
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

  it("pins viewer package.json and __APP_VERSION__ to 13.0.0, and keeps the version out of the logo", () => {
    expect(pkgJson.version).toBe("13.0.0");
    expect(__APP_VERSION__).toBe("13.0.0");
    expect(logoSvg).not.toContain("version");
    expect(logoSvg).toContain('aria-label="Project ERiDU"');
  });
});
