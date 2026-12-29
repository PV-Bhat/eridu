/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import indexHtml from "../../index.html?raw";
import corpusJson from "../../public/corpus/eridu-all-runs-corpus.json";
import ep1Json from "../../public/episodes/ep1.json";
import ogHomeSvg from "../../public/brand/og/og-home.svg?raw";
import ogEp1Svg from "../../public/brand/og/og-ep1.svg?raw";
import ogResearchSvg from "../../public/brand/og/og-research.svg?raw";
import ogExploreSvg from "../../public/brand/og/og-explore.svg?raw";
import ogBenchSvg from "../../public/brand/og/og-bench.svg?raw";
import ogDataSvg from "../../public/brand/og/og-data.svg?raw";
import ogGuideSvg from "../../public/brand/og/og-guide.svg?raw";
import ogSwarmSvg from "../../public/brand/og/og-swarm.svg?raw";
import logoSvg from "../../public/brand/open-eridu-logo.svg?raw";
import registryJson from "../../public/corpus/bench-registry.json";
import llmsTxt from "../../public/llms.txt?raw";
import llmsFullTxt from "../../public/llms-full.txt?raw";
import sitemapXml from "../../public/sitemap.xml?raw";
import { computeCorpusFacts, type CorpusDocumentLike } from "./corpus-facts";
import {
  BENCHMARK_NAME,
  BENCHMARK_QUESTION,
  COORDINATION_EVIDENCE,
  HEADCOUNT_MODELS,
  HEADCOUNT_TOTALS,
  PLATFORM_POSITIONING,
  PROMISE_GAP,
  TWIN_CITIES,
} from "./platform/headcount-bench-data";
import { FINDINGS_CATALOG, FLAGSHIP_FINDINGS } from "./research/findings-catalog";
import {
  DAWN_ORANGE_HEX,
  DAWN_THEME_COLOR,
  DEFAULT_SITE_URL,
  EPISODE_SEO_CATALOG,
  EXPERIENCE_NAME,
  PAPER_TITLE,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  PLATFORM_NAME,
  PLATFORM_VERSION,
  applyPlatformSeoToDocument,
  formatIsoDuration,
  isAbsoluteHttpUrl,
  normalizeSiteUrl,
  renderHeadTagsHtml,
  resolveAbsoluteUrl,
  resolveOgCardUrl,
  resolvePlatformSeo,
  resolvePlatformSeoFromSearch,
  serializeJsonLd,
  type EpisodeSeoEntry,
  type OgCardKey,
  type PlatformSeoMetadata,
} from "./platform-seo";

function collectJsonLdUrls(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdUrls(item, out);
    return out;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (
      key === "url" ||
      key === "embedUrl" ||
      key === "contentUrl" ||
      key === "image" ||
      key === "thumbnailUrl"
    ) {
      if (typeof value === "string") {
        out.push(value);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === "string") out.push(item);
        }
      } else {
        collectJsonLdUrls(value, out);
      }
    } else {
      collectJsonLdUrls(value, out);
    }
  }
  return out;
}

function assertAllMetadataUrlsAbsolute(meta: PlatformSeoMetadata, expectedBase: string): void {
  const candidates = [
    meta.canonicalUrl,
    meta.openGraph.url,
    meta.openGraph.image,
    meta.twitter.image,
    ...collectJsonLdUrls(meta.jsonLd),
  ];

  for (const tag of meta.metaTags) {
    if (tag.tag === "link" && tag.attrs.rel === "canonical") {
      candidates.push(tag.attrs.href ?? "");
    }
    if (
      tag.tag === "meta" &&
      (tag.attrs.property === "og:url" ||
        tag.attrs.property === "og:image" ||
        tag.attrs.name === "twitter:image")
    ) {
      candidates.push(tag.attrs.content ?? "");
    }
  }

  expect(candidates.length).toBeGreaterThan(0);
  for (const url of candidates) {
    expect(isAbsoluteHttpUrl(url), `expected absolute HTTP(S) URL, got: ${url}`).toBe(true);
    expect(url.startsWith(`${expectedBase}/`), `expected URL under ${expectedBase}/, got: ${url}`).toBe(true);
    expect(url).not.toContain("%VITE_SITE_URL%");
    expect(url.toLowerCase()).not.toContain("javascript:");
    expect(url).not.toMatch(/^\.?\/brand\//);
  }
}

function assertBrandAndDawnCompliance(meta: PlatformSeoMetadata): void {
  expect(meta.themeColor).toBe(DAWN_THEME_COLOR);
  const textFields: string[] = [
    meta.title,
    meta.description,
    meta.openGraph.siteName,
    meta.openGraph.title,
    meta.openGraph.description,
    meta.openGraph.imageAlt,
    meta.twitter.title,
    meta.twitter.description,
    meta.twitter.imageAlt,
    JSON.stringify(meta.jsonLd),
  ];
  for (const tag of meta.metaTags) {
    if (tag.attrs.content) textFields.push(tag.attrs.content);
  }
  const combined = textFields.join("\n");
  expect(combined).not.toMatch(/OpenERiDU/);
  expect(combined).not.toMatch(/OpenEridu/);
  expect(combined).not.toMatch(/dusk/i);
}

interface MockElement {
  tagName: string;
  id: string;
  type: string;
  textContent: string | null;
  attrs: Record<string, string>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

function createMockDocument() {
  const children: MockElement[] = [];

  const createElement = (tagName: string): MockElement => {
    const el: MockElement = {
      tagName: tagName.toLowerCase(),
      id: "",
      type: "",
      textContent: null,
      attrs: {},
      setAttribute(name: string, value: string) {
        this.attrs[name] = value;
        if (name === "id") this.id = value;
        if (name === "type") this.type = value;
      },
      getAttribute(name: string) {
        return this.attrs[name] ?? null;
      },
    };
    return el;
  };

  const querySelector = (selector: string): MockElement | null => {
    if (selector === 'link[rel="canonical"]') {
      return children.find((el) => el.tagName === "link" && el.attrs.rel === "canonical") ?? null;
    }
    const metaMatch = /^meta\[(name|property)="([^"]+)"\]$/.exec(selector);
    if (metaMatch) {
      const attr = metaMatch[1]!;
      const value = metaMatch[2]!;
      return children.find((el) => el.tagName === "meta" && el.attrs[attr] === value) ?? null;
    }
    if (selector === 'script#eridu-jsonld[type="application/ld+json"]') {
      return (
        children.find(
          (el) => el.tagName === "script" && el.id === "eridu-jsonld" && el.type === "application/ld+json",
        ) ?? null
      );
    }
    return null;
  };

  const doc = {
    title: "",
    head: {
      children,
      querySelector,
      appendChild(el: MockElement) {
        children.push(el);
        return el;
      },
    },
    createElement,
  };

  return doc;
}

describe("platform-seo absolute URL resolution", () => {
  it("normalizes valid origins, trailing slashes, bare hosts, and subpath deployments while rejecting unsafe values", () => {
    expect(normalizeSiteUrl("https://openeridu.org")).toBe("https://openeridu.org");
    expect(normalizeSiteUrl("https://openeridu.org/")).toBe("https://openeridu.org");
    expect(normalizeSiteUrl("https://openeridu.org///")).toBe("https://openeridu.org");
    expect(normalizeSiteUrl("https://openeridu.com/")).toBe("https://openeridu.com");
    expect(normalizeSiteUrl("openeridu.com")).toBe("https://openeridu.com");
    expect(normalizeSiteUrl("https://example.com/openeridu/")).toBe("https://example.com/openeridu");
    expect(normalizeSiteUrl("http://localhost:5173/")).toBe("http://localhost:5173");

    // Relative paths, Vite placeholders, unsafe schemes, and empty inputs fall back safely
    expect(normalizeSiteUrl("/brand/og/og-home.png")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("./brand/og/og-home.png")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("//evil.example")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("?screen=watch")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("#anchor")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("%VITE_SITE_URL%")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("https://%VITE_SITE_URL%/app")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("javascript:alert(1)")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("data:text/html,hi")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("   ")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl(null)).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
  });

  it("checks isAbsoluteHttpUrl strictly", () => {
    expect(isAbsoluteHttpUrl("https://openeridu.org/brand/og/og-home.png")).toBe(true);
    expect(isAbsoluteHttpUrl("http://localhost:4173/")).toBe(true);
    expect(isAbsoluteHttpUrl("/brand/og/og-home.png")).toBe(false);
    expect(isAbsoluteHttpUrl("./brand/og/og-home.png")).toBe(false);
    expect(isAbsoluteHttpUrl("//openeridu.org/brand/og/og-home.png")).toBe(false);
    expect(isAbsoluteHttpUrl("%VITE_SITE_URL%/brand/og/og-home.png")).toBe(false);
    expect(isAbsoluteHttpUrl("javascript:void(0)")).toBe(false);
    expect(isAbsoluteHttpUrl("")).toBe(false);
  });

  it("resolves relative and ./ asset paths cleanly across root, alternate, and subpath origins", () => {
    expect(resolveAbsoluteUrl("https://openeridu.org/", "/brand/og/og-home.png")).toBe(
      "https://openeridu.org/brand/og/og-home.png",
    );
    expect(resolveAbsoluteUrl("https://openeridu.org/", "./brand/og/og-home.png")).toBe(
      "https://openeridu.org/brand/og/og-home.png",
    );
    expect(resolveAbsoluteUrl("https://openeridu.com", "/brand/og/og-ep1.png")).toBe(
      "https://openeridu.com/brand/og/og-ep1.png",
    );
    expect(resolveAbsoluteUrl("https://example.com/openeridu/", "./brand/og/og-research.svg")).toBe(
      "https://example.com/openeridu/brand/og/og-research.svg",
    );
    expect(resolveAbsoluteUrl("%VITE_SITE_URL%", "./brand/og/og-explore.png")).toBe(
      `${DEFAULT_SITE_URL}/brand/og/og-explore.png`,
    );
    expect(resolveAbsoluteUrl("javascript:alert(1)", "/")).toBe(`${DEFAULT_SITE_URL}/`);

    const cards: readonly OgCardKey[] = ["home", "bench", "research", "explore", "data", "ep1", "guide", "swarm"];
    for (const card of cards) {
      expect(resolveOgCardUrl("https://openeridu.org/", card)).toBe(
        `https://openeridu.org/brand/og/og-${card}.png`,
      );
      expect(resolveOgCardUrl("https://example.com/openeridu", card, "svg")).toBe(
        `https://example.com/openeridu/brand/og/og-${card}.svg`,
      );
    }
  });

  it("never leaks relative paths, placeholders, or javascript: into any resolved URL field", () => {
    const badSites: Array<string | null | undefined> = [
      "/relative",
      "./relative",
      "%VITE_SITE_URL%",
      "javascript:alert(1)",
      "",
      null,
      undefined,
    ];
    for (const bad of badSites) {
      const meta = resolvePlatformSeo({ screen: "research" }, { siteUrl: bad });
      assertAllMetadataUrlsAbsolute(meta, DEFAULT_SITE_URL);
    }

    const goodBases = [
      { input: "https://openeridu.org", expected: "https://openeridu.org" },
      { input: "https://openeridu.com/", expected: "https://openeridu.com" },
      { input: "https://example.com/openeridu/", expected: "https://example.com/openeridu" },
    ];
    for (const { input, expected } of goodBases) {
      const routes = [
        "/",
        "?screen=home",
        "?screen=watch&ep=1&ch=3&t=41",
        "?screen=explore&run=astra-castle-n20-02&day=167&lens=trade",
        "?screen=research&figure=4",
        "?screen=studio&tool=director",
      ];
      for (const route of routes) {
        const meta = resolvePlatformSeoFromSearch(route, { siteUrl: input });
        assertAllMetadataUrlsAbsolute(meta, expected);
      }
    }
  });
});

const ACT2_NOTICE = "Days 101 to 400 record the score only.";

describe("platform-seo all 5 Open Eridu routes", () => {
  it("emits no withdrawn claim and no em or en dash on any route", () => {
    const routes = [
      ...["home", "bench", "research", "data", "explore", "watch&ep=1", "tutorial", "swarm", "studio"].map((s) => "?screen=" + s),
      "?run=astra-castle-n20-02&day=167&lens=trade",
      "?screen=research&tab=data",
      ...FINDINGS_CATALOG.map((f) => "?screen=research&finding=" + f.id),
      ...[0, 1, 2, 3, 4, 5, 6].map((n) => "?screen=research&figure=" + n),
    ];
    for (const route of routes) {
      const html = renderHeadTagsHtml(resolvePlatformSeoFromSearch(route));
      expect(html, route).not.toMatch(/92\.9|3,244|top trader|\b77(?:\.\d+)?x|189\.33x|never as good|23\.9%/);
      expect(html, route).not.toMatch(/[–—]/);
      expect(html, route).toContain(PLATFORM_NAME);
    }
    for (const id of ["talk-trade", "peak", "accelerate"]) {
      const withdrawn = resolvePlatformSeoFromSearch("?screen=research&finding=" + id);
      expect(withdrawn.canonicalUrl, id).toBe(`${DEFAULT_SITE_URL}/research`);
    }
    expect(resolvePlatformSeoFromSearch("?screen=research&finding=imports").description).toContain("0 of 3,485");
  });

  it("names Headcount Bench on the pages that sell it", () => {
    for (const screen of ["home", "bench", "research", "data", "explore", "tutorial", "swarm"]) {
      expect(resolvePlatformSeoFromSearch("?screen=" + screen).description, screen).toContain(BENCHMARK_NAME);
    }
  });

  it("keeps the static head of index.html in step with the live home metadata", () => {
    const home = resolvePlatformSeo({ screen: "home" });
    expect(indexHtml).toContain(`<title>${home.title}</title>`);
    expect(indexHtml).toContain(`<meta name="description" content="${home.description}" />`);
    // Social crawlers do not run JavaScript, so the static card has to be the live one.
    const card = home.openGraph.image.replace(DEFAULT_SITE_URL, "%VITE_SITE_URL%");
    expect(indexHtml).toContain(`<meta property="og:image" content="${card}" />`);
    expect(indexHtml).toContain(`<meta name="twitter:image" content="${card}" />`);
    expect(indexHtml).toContain(`<meta property="og:image:alt" content="${home.openGraph.imageAlt}" />`);
    const source = /<script id="eridu-jsonld" type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(indexHtml)![1]!;
    type Node = Record<string, unknown>;
    const graph = (doc: Node) => doc["@graph"] as Node[];
    const pick = (nodes: Node[], type: string) => nodes.find((n) => n["@type"] === type)!;
    const fixed = graph(JSON.parse(source.replaceAll("%VITE_SITE_URL%", DEFAULT_SITE_URL)) as Node);
    const live = graph(home.jsonLd);
    expect(fixed.map((n) => n["@type"])).toEqual(live.map((n) => n["@type"]));
    expect(pick(fixed, "FAQPage").mainEntity).toEqual(pick(live, "FAQPage").mainEntity);
    for (const type of ["Organization", "WebSite", "SoftwareApplication", "ResearchProject", "Dataset"]) {
      expect(pick(fixed, type).name, type).toEqual(pick(live, type).name);
      expect(pick(fixed, type).description, type).toEqual(pick(live, type).description);
    }
  });

  it("home (/ and ?screen=home) includes exact benchmark counts, brand names, Dawn theme, and valid @graph JSON-LD", () => {
    const corpusFacts = computeCorpusFacts(corpusJson as unknown as CorpusDocumentLike);
    const bare = resolvePlatformSeoFromSearch("/", { siteUrl: "https://openeridu.org" });
    const explicit = resolvePlatformSeoFromSearch("?screen=home", { siteUrl: "https://openeridu.org" });

    for (const meta of [bare, explicit]) {
      expect(meta.route).toBe("home");
      expect(meta.canonicalUrl).toBe("https://openeridu.org/");
      expect(meta.title).toBe("Open ERiDU: open research on AI agent swarms");
      expect(meta.description).toContain(PLATFORM_POSITIONING);
      expect(meta.description).toContain(BENCHMARK_NAME);
      expect(JSON.stringify(meta.jsonLd)).toContain(EXPERIENCE_NAME);
      expect(meta.description).toContain(`${HEADCOUNT_TOTALS.trajectories} audited trajectories`);
      expect(meta.description).toContain(`${HEADCOUNT_TOTALS.models} models`);
      expect(meta.description).toContain(`${HEADCOUNT_TOTALS.labs} labs`);
      expect(JSON.stringify(meta.jsonLd)).toContain(`${corpusFacts.totalCompleteRuns} complete 100-day cities`);
      expect(meta.themeColor).toBe("#121826");
      expect(meta.ogCard).toBe("home");
      expect(meta.openGraph.type).toBe("website");
      expect(meta.openGraph.imageWidth).toBe(OG_IMAGE_WIDTH);
      expect(meta.openGraph.imageHeight).toBe(OG_IMAGE_HEIGHT);
      expect(meta.openGraph.image).toBe("https://openeridu.org/brand/og/og-home.png");

      const graph = meta.jsonLd["@graph"] as Array<Record<string, unknown>>;
      expect(Array.isArray(graph)).toBe(true);
      const types = graph.map((item) => item["@type"]);
      expect(types).toContain("Organization");
      expect(types).toContain("WebSite");
      expect(types).toContain("SoftwareApplication");
      expect(types).toContain("ResearchProject");
      expect(types).toContain("Dataset");
      expect(types).toContain("FAQPage");

      assertAllMetadataUrlsAbsolute(meta, "https://openeridu.org");
      assertBrandAndDawnCompliance(meta);
    }
  });

  it("watch resolves Episode 1 (plus chapter 3 @ t=41), Episode 2, Episode 3, and custom catalog overrides with VideoObject/Episode JSON-LD", () => {
    expect(formatIsoDuration(420)).toBe("PT7M");
    expect(formatIsoDuration(390)).toBe("PT6M30S");
    expect(formatIsoDuration(3661)).toBe("PT1H1M1S");
    expect(formatIsoDuration(0)).toBe("PT0S");

    // Verify catalog metadata for Episode 1 stays aligned with public/episodes/ep1.json
    expect(EPISODE_SEO_CATALOG[1]?.id).toBe(ep1Json.id);
    expect(EPISODE_SEO_CATALOG[1]?.title).toBe(ep1Json.title);
    expect(EPISODE_SEO_CATALOG[1]?.runId).toBe(ep1Json.runId);
    expect(EPISODE_SEO_CATALOG[1]?.durationSec).toBe(ep1Json.durationSec);
    const ep1Ch3 = ep1Json.chapters.find((c) => c.index === 3);
    expect(ep1Ch3?.title).toBe("Five buildings in eleven days");

    const ep1 = resolvePlatformSeoFromSearch("?screen=watch&ep=1", { siteUrl: "https://openeridu.org" });
    expect(ep1.route).toBe("watch");
    expect(ep1.openGraph.type).toBe("video.episode");
    expect(ep1.title).toContain("The Minds Went Quiet");
    expect(ep1.jsonLd["@type"]).toEqual(["VideoObject", "Episode"]);
    expect(ep1.jsonLd.duration).toBe(formatIsoDuration(ep1Json.durationSec));
    expect(ep1.jsonLd.episodeNumber).toBe(1);
    assertAllMetadataUrlsAbsolute(ep1, "https://openeridu.org");
    assertBrandAndDawnCompliance(ep1);

    const ch3 = resolvePlatformSeoFromSearch("?screen=watch&ep=1&ch=3&t=41", { siteUrl: "https://openeridu.org" });
    expect(ch3.route).toBe("watch");
    expect(ch3.title).toContain("Five buildings in eleven days");
    expect(ch3.description).toContain("Five buildings in eleven days");
    expect(ch3.canonicalUrl).toBe("https://openeridu.org/watch?ep=1&ch=3&t=41");
    expect(ch3.jsonLd.duration).toBe(formatIsoDuration(ep1Json.durationSec));
    assertAllMetadataUrlsAbsolute(ch3, "https://openeridu.org");
    assertBrandAndDawnCompliance(ch3);

    const ep2 = resolvePlatformSeoFromSearch("?screen=watch&ep=2", { siteUrl: "https://openeridu.org" });
    expect(ep2.title).toContain("The City That Slept");
    expect(ep2.jsonLd.episodeNumber).toBe(2);
    expect(ep2.jsonLd.duration).toBe("PT6M");
    assertBrandAndDawnCompliance(ep2);

    const ep3 = resolvePlatformSeoFromSearch("?screen=watch&ep=3", { siteUrl: "https://openeridu.org" });
    expect(ep3.title).toContain("When the Machine Stops");
    expect(ep3.ogCard).toBe("research");
    expect(ep3.jsonLd.episodeNumber).toBe(3);
    assertBrandAndDawnCompliance(ep3);

    const customEp: EpisodeSeoEntry = {
      number: 4,
      id: "ep4-custom-horizon",
      title: "Custom Horizon",
      subtitle: "Verified custom episode override",
      logline: "Custom test episode verifying catalog override support.",
      runId: "astra-castle-n20-02",
      modelDisplay: "GPT-6.2 Astra",
      lab: "OpenAI",
      agentCount: 20,
      totalDays: 400,
      durationSec: 510,
      ogCard: "explore",
      ogImageAlt: "Episode 4 Custom Horizon preview on Open Eridu",
      status: "planned",
    };
    const ep4 = resolvePlatformSeo(
      { screen: "watch", ep: 4 },
      { siteUrl: "https://example.com/openeridu", episodes: { 4: customEp } },
    );
    expect(ep4.title).toContain("Episode 4: Custom Horizon");
    expect(ep4.jsonLd.duration).toBe("PT8M30S");
    expect(ep4.openGraph.image).toBe("https://example.com/openeridu/brand/og/og-explore.png");
    assertAllMetadataUrlsAbsolute(ep4, "https://example.com/openeridu");
    assertBrandAndDawnCompliance(ep4);
  });

  it("explore handles bare, legacy ?run= deep link, Act II Day 100 honesty notice, and runMeta enrichment", () => {
    const bare = resolvePlatformSeoFromSearch("?screen=explore", { siteUrl: "https://openeridu.org" });
    expect(bare.route).toBe("explore");
    expect(bare.ogCard).toBe("explore");
    expect(bare.title).toContain("294 AI Civilizations");
    expect(bare.description).toContain("294");
    expect(bare.description).toContain("199 frozen");
    expect(bare.description).toContain("13 models");
    expect(bare.description).toContain("4 labs");
    expect(bare.jsonLd.mainEntity).toBeUndefined();
    assertAllMetadataUrlsAbsolute(bare, "https://openeridu.org");
    assertBrandAndDawnCompliance(bare);

    // Legacy ?run= without screen=
    const legacy = resolvePlatformSeoFromSearch("?run=astra-castle-n20-02&day=45&lens=trade", {
      siteUrl: "https://openeridu.org",
    });
    expect(legacy.route).toBe("explore");
    expect(legacy.title).toContain("astra-castle-n20-02");
    expect(legacy.title).toContain("Day 45");
    expect(legacy.title).toContain("Trade lens");
    expect(legacy.description).not.toContain(ACT2_NOTICE);
    expect((legacy.jsonLd.mainEntity as Record<string, unknown>)["@type"]).toBe("Dataset");
    assertAllMetadataUrlsAbsolute(legacy, "https://openeridu.org");
    assertBrandAndDawnCompliance(legacy);

    // Act II (day=167) with runMeta enrichment
    const act2 = resolvePlatformSeoFromSearch("?run=astra-castle-n20-02&day=167&lens=trade", {
      siteUrl: "https://openeridu.org",
      runMeta: {
        modelDisplay: "GPT-6.2 Astra",
        agentCount: 20,
        day100Score: 11_050_000,
        act2Multiple: 77.07,
      },
    });
    expect(act2.route).toBe("explore");
    expect(act2.title).toContain("astra-castle-n20-02 (GPT-6.2 Astra, N=20)");
    expect(act2.title).toContain("Day 167 (Act II)");
    expect(act2.description).toContain("GPT-6.2 Astra");
    expect(act2.description).toContain("20 agents");
    expect(act2.description).toContain("11.05M");
    expect(act2.description).toContain("77.1x Act II");
    expect(act2.description).toContain(ACT2_NOTICE);
    assertAllMetadataUrlsAbsolute(act2, "https://openeridu.org");
    assertBrandAndDawnCompliance(act2);
  });

  it("research covers bare corpus Dataset JSON-LD, specific figure, and model filter", () => {
    const bare = resolvePlatformSeoFromSearch("?screen=research", { siteUrl: "https://openeridu.org" });
    expect(bare.route).toBe("research");
    expect(bare.ogCard).toBe("research");
    expect(bare.openGraph.type).toBe("article");
    expect(bare.description).toContain("Seven findings");
    expect(bare.jsonLd["@type"]).toBe("Dataset");
    const dist = bare.jsonLd.distribution as Array<Record<string, unknown>>;
    expect(dist[0]?.contentUrl).toBe("https://openeridu.org/corpus/eridu-all-runs-corpus.json");
    assertAllMetadataUrlsAbsolute(bare, "https://openeridu.org");
    assertBrandAndDawnCompliance(bare);

    const data = resolvePlatformSeoFromSearch("?screen=research&tab=data", { siteUrl: "https://openeridu.org" });
    expect(data.canonicalUrl).toBe("https://openeridu.org/data");
    expect(data.openGraph.image).toBe("https://openeridu.org/brand/og/og-data.png");
    expect(data.description).toContain(`${registryJson.runs.length} completed runs`);
    assertAllMetadataUrlsAbsolute(data, "https://openeridu.org");

    for (const f of FLAGSHIP_FINDINGS) {
      const page = resolvePlatformSeoFromSearch("?screen=research&finding=" + f.id, { siteUrl: "https://openeridu.org" });
      expect(page.title).toContain(f.claim);
      expect(page.openGraph.image).toContain(f.id === "parity" ? "og-bench" : "og-research");
      if (f.pilot) expect(page.description, f.id).toContain(f.pilot);
    }

    const fig4 = resolvePlatformSeoFromSearch("?screen=research&figure=4", { siteUrl: "https://openeridu.org" });
    expect(fig4.title).toContain("Figure 04");
    expect(fig4.title).toContain("What survives after intelligence disappears?");
    expect(fig4.canonicalUrl).toBe("https://openeridu.org/research?figure=4");
    assertBrandAndDawnCompliance(fig4);

    const overtake = resolvePlatformSeoFromSearch("?screen=research&finding=overtake", {
      siteUrl: "https://openeridu.com",
    });
    expect(overtake.title).toContain("The city that was behind won");
    expect(overtake.canonicalUrl).toBe("https://openeridu.com/research?finding=overtake");
    expect(JSON.stringify(overtake.jsonLd)).not.toContain("Open Eridu");
    assertBrandAndDawnCompliance(overtake);

    const model = resolvePlatformSeoFromSearch("?screen=research&model=GPT-6.2+Astra", {
      siteUrl: "https://openeridu.org",
    });
    expect(model.title).toContain("GPT-6.2 Astra Model Card");
    expect(model.canonicalUrl).toContain("model=GPT-6.2+Astra");
    assertBrandAndDawnCompliance(model);

    // Unsafe model filter string is rejected
    const unsafeModel = resolvePlatformSeoFromSearch('?screen=research&model=%3Cscript%3Ealert(1)%3C/script%3E', {
      siteUrl: "https://openeridu.org",
    });
    expect(unsafeModel.title).not.toContain("<script>");
    expect(unsafeModel.canonicalUrl).not.toContain("model=");
  });

  it("describes one Dataset the same way on Home and Research, and cites a paper only once it is on arXiv", () => {
    type Node = Record<string, unknown>;
    const nodes = (screen: "home" | "research", arxivUrl?: string) => {
      const doc = resolvePlatformSeo({ screen }, { arxivUrl }).jsonLd;
      return (doc["@graph"] ?? [doc]) as Node[];
    };
    const pick = (list: Node[], type: string) => list.find((n) => n["@type"] === type);
    for (const screen of ["home", "research"] as const) {
      const dataset = pick(nodes(screen), "Dataset")!;
      for (const key of ["name", "description", "license", "creator", "version", "datePublished", "dateModified", "variableMeasured", "distribution"]) {
        expect(dataset[key], `${screen} ${key}`).toBeTruthy();
      }
      const text = dataset.description as string;
      expect(text.length).toBeGreaterThan(50);
      expect(text.length).toBeLessThan(5000);
      expect(text).toContain(`${registryJson.runs.length} completed runs`);
      expect(dataset.isAccessibleForFree).toBe(true);
      expect(dataset.citation).toBeUndefined();
      expect(pick(nodes(screen), "ScholarlyArticle")).toBeUndefined();

      const url = "https://arxiv.org/abs/2601.00001";
      const cited = nodes(screen, url);
      expect(pick(cited, "Dataset")!.citation).toEqual({ "@id": url });
      expect(pick(cited, "ScholarlyArticle")).toMatchObject({ "@id": url, name: PAPER_TITLE, sameAs: url });
    }
  });

  it("keeps the llms files and the sitemap in step with the findings", () => {
    for (const text of [llmsTxt, llmsFullTxt]) {
      expect(text).toContain(PLATFORM_POSITIONING);
      expect(text).toContain(PLATFORM_VERSION);
      expect(text).toContain(`${registryJson.runs.length}`);
      expect(text).toContain("16 of 26");
      expect(text).toContain(`${PROMISE_GAP.riseBlockedPct}% of the rise`);
      expect(text).not.toMatch(/[\u2013\u2014]|\b77(?:\.\d+)?x|189\.33|23\.9%|never as good|Kaggle|contamination/i);
      // Titles may differ in the first letter after a colon.
      for (const f of FLAGSHIP_FINDINGS) expect(text.toLowerCase()).toContain(f.claim.toLowerCase());
    }
    for (const f of FLAGSHIP_FINDINGS) expect(sitemapXml).toContain(`?finding=${f.id}</loc>`);
    expect(sitemapXml.match(/finding=/g)).toHaveLength(FLAGSHIP_FINDINGS.length);
  });

  it("studio covers bare and tool-specific routes", () => {
    const bare = resolvePlatformSeoFromSearch("?screen=studio", { siteUrl: "https://openeridu.org" });
    expect(bare.route).toBe("studio");
    expect(bare.title).toContain("Studio");
    expect(bare.jsonLd["@type"]).toBe("WebApplication");
    expect(Array.isArray(bare.jsonLd.featureList)).toBe(true);
    assertAllMetadataUrlsAbsolute(bare, "https://openeridu.org");
    assertBrandAndDawnCompliance(bare);

    const director = resolvePlatformSeoFromSearch("?screen=studio&tool=director", {
      siteUrl: "https://openeridu.org",
    });
    expect(director.title).toContain("Director · Studio");
    expect(director.canonicalUrl).toBe("https://openeridu.org/explore?screen=studio&tool=director");
    expect(director.description).toContain("Dawn lighting");
    assertAllMetadataUrlsAbsolute(director, "https://openeridu.org");
    assertBrandAndDawnCompliance(director);
  });
});

describe("platform-seo HTML rendering, XSS escaping, and document application", () => {
  it("escapes </script>, HTML attribute chars, and line separators in renderHeadTagsHtml and serializeJsonLd", () => {
    const crafted = 'bad"</script><script>alert(1)</script>\u2028\u2029&x=1';
    const meta = resolvePlatformSeo(
      { screen: "explore", run: crafted, day: 12 },
      { siteUrl: "https://openeridu.org" },
    );
    const html = renderHeadTagsHtml(meta);

    // Inline JSON-LD script must not contain a raw </script> breakout
    expect(html).not.toContain("</script><script>");
    const scriptStart = html.indexOf('<script id="eridu-jsonld" type="application/ld+json">');
    expect(scriptStart).toBeGreaterThan(-1);
    const scriptBodyStart = html.indexOf(">", scriptStart) + 1;
    const scriptBodyEnd = html.lastIndexOf("</script>");
    const jsonText = html.slice(scriptBodyStart, scriptBodyEnd);
    expect(jsonText).toContain("\\u003c/script\\u003e");
    expect(jsonText).toContain("\\u0026");
    expect(jsonText).toContain("\\u2028");
    expect(jsonText).toContain("\\u2029");
    expect(JSON.parse(jsonText)).toEqual(meta.jsonLd);

    // HTML title & attribute escaping
    expect(html).toContain("&lt;/script&gt;");
    expect(html).toContain("&quot;");
    expect(html).toContain("&amp;");

    // Direct serializeJsonLd check
    const rawSerialized = serializeJsonLd({ danger: "</script>&<>\u2028\u2029" });
    expect(rawSerialized).toBe('{"danger":"\\u003c/script\\u003e\\u0026\\u003c\\u003e\\u2028\\u2029"}');
  });

  it("applyPlatformSeoToDocument gracefully no-ops without DOM and updates/upserts cleanly on a mock Document", () => {
    const homeMeta = resolvePlatformSeo({ screen: "home" }, { siteUrl: "https://openeridu.org" });
    const researchMeta = resolvePlatformSeo({ screen: "research" }, { siteUrl: "https://openeridu.org" });

    // SSR / missing document / missing head no-ops
    expect(applyPlatformSeoToDocument(homeMeta, null)).toBe(false);
    expect(applyPlatformSeoToDocument(homeMeta, {} as unknown as Document)).toBe(false);

    // Mock document initial insert
    const mockDoc = createMockDocument();
    expect(applyPlatformSeoToDocument(homeMeta, mockDoc as unknown as Document)).toBe(true);
    expect(mockDoc.title).toBe(homeMeta.title);
    expect(mockDoc.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(homeMeta.canonicalUrl);
    expect(mockDoc.head.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe(
      homeMeta.openGraph.image,
    );
    const scriptEl = mockDoc.head.querySelector('script#eridu-jsonld[type="application/ld+json"]');
    expect(scriptEl?.textContent).toBe(serializeJsonLd(homeMeta.jsonLd));
    const initialCount = mockDoc.head.children.length;

    // Second apply updates in-place without duplicating tags
    expect(applyPlatformSeoToDocument(researchMeta, mockDoc as unknown as Document)).toBe(true);
    expect(mockDoc.head.children.length).toBe(initialCount);
    expect(mockDoc.title).toBe(researchMeta.title);
    expect(mockDoc.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      researchMeta.canonicalUrl,
    );
    expect(mockDoc.head.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe(
      researchMeta.openGraph.image,
    );
    expect(scriptEl?.textContent).toBe(serializeJsonLd(researchMeta.jsonLd));
  });
});

describe("OG SVG brand assets validation", () => {
  const assets: Array<{ name: string; svg: string }> = [
    { name: "og-home.svg", svg: ogHomeSvg },
    { name: "og-ep1.svg", svg: ogEp1Svg },
    { name: "og-research.svg", svg: ogResearchSvg },
    { name: "og-explore.svg", svg: ogExploreSvg },
    { name: "og-bench.svg", svg: ogBenchSvg },
    { name: "og-data.svg", svg: ogDataSvg },
    { name: "og-guide.svg", svg: ogGuideSvg },
    { name: "og-swarm.svg", svg: ogSwarmSvg },
  ];

  it("all 8 OG SVGs exist, are well-formed 1200x630 XML, fetch nothing, and put the original white logo on the golden-hour sky", () => {
    for (const { name, svg } of assets) {
      expect(svg.length, `${name} should be non-empty`).toBeGreaterThan(200);
      expect(svg.trimStart().startsWith("<?xml"), `${name} should start with <?xml`).toBe(true);
      expect(svg, `${name} should contain <svg`).toContain("<svg");
      expect(svg.trimEnd().endsWith("</svg>"), `${name} should end with </svg>`).toBe(true);
      expect(svg, `${name} should have exact 1200x630 dimensions`).toContain(
        'width="1200" height="630" viewBox="0 0 1200 630"',
      );

      // Well-formedness check for key structural elements
      const openGroups = (svg.match(/<g[\s>]/g) ?? []).length;
      const closeGroups = (svg.match(/<\/g>/g) ?? []).length;
      expect(openGroups, `${name} balanced <g> tags`).toBe(closeGroups);
      expect((svg.match(/<defs[\s>]/g) ?? []).length).toBe((svg.match(/<\/defs>/g) ?? []).length);

      // No external font/stylesheet/image fetches
      expect(svg, `${name} must not contain <link>`).not.toMatch(/<link\b/i);
      expect(svg, `${name} must not contain @import`).not.toMatch(/@import/i);
      expect(svg, `${name} must not contain external href`).not.toMatch(/(?:xlink:)?href=["']https?:\/\//i);
      expect(svg, `${name} must not contain external url(...)`).not.toMatch(/url\(\s*['"]?https?:\/\//i);

      expect(svg.toLowerCase(), `${name} must include Dawn Orange`).toContain(DAWN_ORANGE_HEX);
      expect(svg.toLowerCase(), `${name} must include Nocturnal Folio`).toContain(DAWN_THEME_COLOR);
      const lockup = logoSvg.slice(logoSvg.indexOf("<g id=\"open\""), logoSvg.lastIndexOf("</svg>")).replaceAll("\r\n", "\n").trim();
      expect(lockup.length).toBeGreaterThan(1000);
      expect(svg.replaceAll("\r\n", "\n"), `${name} must use the original logo paths`).toContain(lockup);
      expect(svg).toMatch(/<g transform="[^"]+" fill="#ffffff">\s*<defs>\s*<clipPath id="above-horizon">/);

      // Brand & Dawn Override (#423) compliance
      expect(svg, `${name} must not contain OpenERiDU`).not.toMatch(/OpenERiDU/);
      expect(svg, `${name} must not contain OpenEridu`).not.toMatch(/OpenEridu/);
      expect(svg, `${name} must not contain dusk`).not.toMatch(/dusk/i);
    }
  });

  it("OG figures match their sources", () => {
    for (const { name, svg } of assets) {
      expect(svg.replace(/ d="[^"]*"/g, ""), `${name} must not carry a cut claim`).not.toMatch(/(?:92\.9|88\.9|92\.6)%|3,244|\b77(?:\.\d+)?x|189/);
      expect(svg.replace(/ d="[^"]*"/g, ""), `${name} must not contain an em or en dash`).not.toMatch(/[\u2013\u2014]/);
    }
    expect(ogHomeSvg).toContain(BENCHMARK_QUESTION);
    for (const { name, soloEquivalents } of HEADCOUNT_MODELS) {
      if (soloEquivalents === null) continue;
      expect(ogBenchSvg).toContain(`>${name}<`);
      expect(ogBenchSvg).toContain(`>${soloEquivalents.toFixed(1)}<`);
    }
    for (const { seats, brokenPct } of PROMISE_GAP.bySeats) {
      expect(ogResearchSvg).toContain(`>${brokenPct}%<`);
      expect(ogResearchSvg).toContain(`>${seats}<`);
    }
    const pilots = registryJson.runs.filter((r) => r.kind === "pilot").length;
    expect(ogDataSvg).toContain(`>${registryJson.runs.length} runs,<`);
    expect(ogDataSvg).toContain(`${registryJson.runs.length - pilots} benchmark runs, ${pilots} pilots`);
    expect(ogExploreSvg).toContain(EXPERIENCE_NAME);
    expect(ogEp1Svg).toContain(ep1Json.title);
    expect(ogEp1Svg).toContain(`Day ${TWIN_CITIES.crossoverDay}: lead changes`);
    for (const score of TWIN_CITIES.day400M) expect(ogEp1Svg).toContain(`>${score}M<`);
  });
});
