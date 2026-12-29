import { describe, expect, it } from "vitest";
import indexHtmlRaw from "../../index.html?raw";
import llmsRaw from "../../public/llms.txt?raw";
import llmsFullRaw from "../../public/llms-full.txt?raw";
import sitemapRaw from "../../public/sitemap.xml?raw";
import landingRaw from "./platform/open-eridu-landing.tsx?raw";
import explorerRaw from "./platform/headcount-explorer.tsx?raw";
import benchDataRaw from "./platform/headcount-bench-data.ts?raw";
import platformSeoRaw from "./platform-seo.ts?raw";
import tokensCssRaw from "./ui/tokens.css?raw";
import platformCssRaw from "./platform/platform.css?raw";
import cardsCssRaw from "./cards/cards.css?raw";
import episodePlayerCssRaw from "./episode/episode-player.css?raw";
import episodeShelfCssRaw from "./episode/episode-shelf.css?raw";
import researchScreenCssRaw from "./research/research-screen.css?raw";
import modelEvalDrawerCssRaw from "./research/model-eval-drawer.css?raw";
import regimeExplorerCssRaw from "./research/regime-explorer.css?raw";
import dawnAudioDockCssRaw from "./ui/dawn-audio-dock.css?raw";
import ep1JsonRaw from "../../public/episodes/ep1.json?raw";
import ep1VttRaw from "../../public/episodes/ep1.vtt?raw";
import ep1CueCsvRaw from "../../public/episodes/ep1-cue-sheet.csv?raw";
import ep1ChaptersIndexRaw from "../../public/episodes/ep1-chapters-index.json?raw";
import { CORPUS_FACTS } from "./corpus-facts";
import {
  ATMOSPHERE_ALIASES,
  ATMOSPHERE_IDS,
  ATMOSPHERE_PRESETS,
  CLOUD_FIELD_URL,
  resolveAtmospherePreset,
} from "./living-city";
import {
  DAWN_ORANGE_HEX,
  DEFAULT_SITE_URL,
  EXPERIENCE_NAME,
  PLATFORM_NAME,
  isAbsoluteHttpUrl,
  resolveOgCardUrl,
  resolvePlatformSeo,
} from "./platform-seo";

const RETIRED_CORAL_RE = /#e8846b\b|rgb\(\s*232\s*,\s*132\s*,\s*107\s*\)/i;
const BRAND_TYPO_RE = /\b(?:OpenERiDU|OpenEridu)\b/;
const USER_DUSK_RE = /\b(?:Synthwave\s+Dusk|Cyber(?:-Sumer)?\s+Dusk)\b/i;
const LOCAL_PATH_RE = /[A-Za-z]:\\Users\\|\/Users\/[A-Za-z0-9._-]+\//;

describe("Sprint 7 Public Release Hygiene — Brand, Palette, Dawn Override, OG URLs & Assets", () => {
  it("enforces exact Open Eridu / Project ERiDU branding and zero retired coral #e8846b across Sprint 7 stylesheets", () => {
    expect(PLATFORM_NAME).toBe("Open ERiDU");
    expect(EXPERIENCE_NAME).toBe("Project ERiDU");
    expect(DAWN_ORANGE_HEX.toLowerCase()).toBe("#f08a45");
    expect(CORPUS_FACTS.totalCompleteRuns).toBe(199);
    expect(CORPUS_FACTS.modelCount).toBe(9);

    const sprint7CssBundle: readonly (readonly [string, string])[] = [
      ["ui/tokens.css", tokensCssRaw],
      ["platform/platform.css", platformCssRaw],
      ["cards/cards.css", cardsCssRaw],
      ["episode/episode-player.css", episodePlayerCssRaw],
      ["episode/episode-shelf.css", episodeShelfCssRaw],
      ["research/research-screen.css", researchScreenCssRaw],
      ["research/model-eval-drawer.css", modelEvalDrawerCssRaw],
      ["research/regime-explorer.css", regimeExplorerCssRaw],
      ["ui/dawn-audio-dock.css", dawnAudioDockCssRaw],
    ];

    for (const [name, css] of sprint7CssBundle) {
      expect(RETIRED_CORAL_RE.test(css), `Retired coral #e8846b found in ${name}`).toBe(false);
      expect(BRAND_TYPO_RE.test(css), `Merged brand typo found in ${name}`).toBe(false);
      expect(USER_DUSK_RE.test(css), `User-facing Dusk label found in ${name}`).toBe(false);
      expect(LOCAL_PATH_RE.test(css), `Local filesystem path leaked in ${name}`).toBe(false);
    }

    expect(BRAND_TYPO_RE.test(indexHtmlRaw), "Merged brand typo found in index.html").toBe(false);
    expect(RETIRED_CORAL_RE.test(indexHtmlRaw), "Retired coral #e8846b found in index.html").toBe(false);
    expect(USER_DUSK_RE.test(indexHtmlRaw), "User-facing Dusk label found in index.html").toBe(false);
    expect(LOCAL_PATH_RE.test(indexHtmlRaw), "Local filesystem path leaked in index.html").toBe(false);
  });

  it("ships Headcount Bench without withdrawn claims, stale counts or em and en dashes", () => {
    const publicCopy = {
      "index.html": indexHtmlRaw,
      "llms.txt": llmsRaw,
      "llms-full.txt": llmsFullRaw,
      "sitemap.xml": sitemapRaw,
      "open-eridu-landing.tsx": landingRaw,
      "headcount-explorer.tsx": explorerRaw,
      "headcount-bench-data.ts": benchDataRaw,
    };
    for (const [name, text] of Object.entries({ ...publicCopy, "platform-seo.ts": platformSeoRaw })) {
      expect(text, `Withdrawn claim or stale count in ${name}`).not.toMatch(/92\.9|3,244|70\.4|days_left (?:>|&gt;) 2/);
    }
    for (const [name, text] of Object.entries(publicCopy)) {
      expect(text, `Em or en dash in ${name}`).not.toMatch(/[–—]/);
    }
    expect(sitemapRaw).not.toContain("talk-trade");
    for (const text of [indexHtmlRaw, llmsRaw, llmsFullRaw]) {
      for (const fact of ["Headcount Bench", "304", "264", "199", "0 of 3,485", "36 of 40", "Project ERiDU"]) {
        expect(text).toContain(fact);
      }
    }
  });

  it("enforces absolute HTTPS og:image / twitter:image / canonical URLs across all 5 routes in platform-seo.ts", () => {
    expect(isAbsoluteHttpUrl(DEFAULT_SITE_URL)).toBe(true);
    expect(DEFAULT_SITE_URL.startsWith("https://")).toBe(true);

    for (const card of ["home", "ep1", "research", "explore", "guide", "swarm"] as const) {
      for (const fmt of ["png", "svg"] as const) {
        const url = resolveOgCardUrl(DEFAULT_SITE_URL, card, fmt);
        expect(isAbsoluteHttpUrl(url), `OG card ${card}.${fmt} must be absolute HTTPS URL`).toBe(true);
        expect(url).toContain(`/brand/og/og-${card}.${fmt}`);
      }
    }

    const routes = [
      { screen: "home" as const },
      { screen: "watch" as const, ep: 1, ch: 3, t: 41 },
      { screen: "watch" as const, ep: 2 },
      { screen: "watch" as const, ep: 3 },
      { screen: "explore" as const },
      { screen: "explore" as const, run: "astra-castle-n20-02", day: 45, lens: "trade" as const },
      { screen: "explore" as const, run: "astra-castle-n20-02", era: "act2" as const, day: 250, lens: "score" as const },
      { screen: "research" as const },
      { screen: "studio" as const },
    ];

    for (const input of routes) {
      const meta = resolvePlatformSeo(input);
      expect(isAbsoluteHttpUrl(meta.canonicalUrl)).toBe(true);
      expect(isAbsoluteHttpUrl(meta.openGraph.url)).toBe(true);
      expect(isAbsoluteHttpUrl(meta.openGraph.image)).toBe(true);
      expect(isAbsoluteHttpUrl(meta.twitter.image)).toBe(true);
      expect(meta.openGraph.image.includes("%VITE_SITE_URL%")).toBe(false);

      const combinedCopy = `${meta.title} ${meta.description} ${meta.openGraph.title} ${meta.openGraph.description} ${meta.twitter.title}`;
      expect(BRAND_TYPO_RE.test(combinedCopy), `Brand typo in SEO copy: ${combinedCopy}`).toBe(false);
      expect(USER_DUSK_RE.test(combinedCopy), `Dusk label in SEO copy: ${combinedCopy}`).toBe(false);
      expect(LOCAL_PATH_RE.test(combinedCopy), `Local path leaked in SEO copy`).toBe(false);
    }

    // index.html must never embed a bare relative path like "/brand/..." or "./brand/..." for og:image
    const ogImgMatch = /<meta\b[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(indexHtmlRaw);
    expect(ogImgMatch).not.toBeNull();
    const ogImgVal = ogImgMatch![1]!;
    expect(ogImgVal.startsWith("/") || ogImgVal.startsWith("./"), `index.html og:image must not be bare relative: ${ogImgVal}`).toBe(false);
  });

  it("keeps silent legacy ?sky= aliases working and ships valid Episode 1 public release artifacts", () => {
    expect(ATMOSPHERE_IDS.length).toBe(5);
    expect(CLOUD_FIELD_URL).toContain("sky/cloud-field.png");
    for (const [alias, target] of Object.entries(ATMOSPHERE_ALIASES)) {
      expect(resolveAtmospherePreset(alias)).toBe(target);
      expect(ATMOSPHERE_PRESETS[alias as keyof typeof ATMOSPHERE_PRESETS]).toBeDefined();
    }

    // Episode 1 manifest
    const ep1 = JSON.parse(ep1JsonRaw) as {
      version: number;
      id: string;
      runId: string;
      chapters: Array<{ id: string; captions: Array<{ text: string }> }>;
    };
    expect(ep1.version).toBe(1);
    expect(ep1.id).toBe("ep1-the-minds-went-quiet");
    expect(ep1.runId).toBe("astra-castle-n20-02");
    expect(ep1.chapters.length).toBe(6);
    expect(BRAND_TYPO_RE.test(ep1JsonRaw)).toBe(false);
    expect(USER_DUSK_RE.test(ep1JsonRaw)).toBe(false);
    expect(LOCAL_PATH_RE.test(ep1JsonRaw)).toBe(false);

    // Episode 1 progressive fast-start index
    const idx = JSON.parse(ep1ChaptersIndexRaw) as {
      fastStartPack: { file: string; frameCount: number; gzip9Bytes: number; sha256: string };
      fullPackComparison: { frameCount: number; fastStartSavingsPctGzip9: number };
    };
    expect(idx.fastStartPack.file).toBe("ep1-faststart.epack");
    expect(idx.fastStartPack.frameCount).toBe(18);
    expect(idx.fastStartPack.gzip9Bytes).toBeLessThan(3_000_000);
    expect(idx.fastStartPack.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(idx.fullPackComparison.frameCount).toBe(100);
    expect(idx.fullPackComparison.fastStartSavingsPctGzip9).toBeGreaterThan(75);

    // Episode 1 WebVTT & Cue Sheet CSV
    expect(ep1VttRaw.trimStart().startsWith("WEBVTT")).toBe(true);
    expect((ep1VttRaw.match(/-->/g) || []).length).toBeGreaterThanOrEqual(20);
    expect(BRAND_TYPO_RE.test(ep1VttRaw)).toBe(false);
    expect(USER_DUSK_RE.test(ep1VttRaw)).toBe(false);

    const csvLines = ep1CueCsvRaw
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    expect(csvLines.length).toBeGreaterThanOrEqual(21);
    expect(csvLines[0]).toMatch(/caption_id/i);
    expect(BRAND_TYPO_RE.test(ep1CueCsvRaw)).toBe(false);
  });
});
