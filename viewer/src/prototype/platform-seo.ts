import { PROJECT_ERIDU_VERSION } from "./brand-intro";
/**
 * Open Eridu / Project ERiDU · Standalone Website Metadata, Open Graph & JSON-LD Resolver (v13.0.0)
 *
 * Pure, DOM-optional metadata engine resolving exact `<title>`, `<meta name="description">`,
 * Open Graph (`og:*`), Twitter Card (`twitter:*`), canonical `<link>`, and Schema.org JSON-LD
 * structured data for every Open Eridu route:
 *   - `home`     (`/`, `?screen=home`)
 *   - `bench`    (`/bench`)
 *   - `research` (`/research[?finding=<id>][&figure=0..6][&model=<key>]`)
 *   - `data`     (`/data`)
 *   - `explore`  (`/explore[?run=<id>][&day=N][&era=act1|act2][&lens=<lens>][&follow=<seat>]`)
 *   - `watch`    (`/watch?ep=1|2|3[&ch=N][&t=S]`)
 *   - `swarm`    (`/swarm`)
 *   - `studio`   (`/explore?screen=studio[&tool=director|city-craft|photo|new-run]`)
 *
 * Permanently eliminates the relative-URL social preview bug by normalizing every site origin,
 * canonical link, OG image URL, Twitter image URL, and JSON-LD reference to an absolute HTTP(S) URL.
 *
 * Brand & creative compliance (Owner Dawn Override #423 + Blueprint §0):
 *   - Lab: `Open ERiDU` · Open 3D environment: `Project ERiDU` · Evaluation suite: `Headcount Bench` (never merged spellings)
 *   - Emitted copy never contains em or en dashes
 *   - Lighting & copy: strictly Dawn (never Dusk)
 *   - Palette: Dawn Orange `#f08a45`, Archival Parchment `#f5efe3`, Nocturnal Folio `#121826`
 */

import { CORPUS_FACTS, formatAct2TradeNotice, type CorpusFacts } from "./corpus-facts";
import {
  BENCHMARK_DATA_DATE,
  BENCHMARK_NAME,
  BENCHMARK_QUESTION,
  HEADCOUNT_TOTALS,
  PLATFORM_POSITIONING,
  RESEARCH_FIELDS,
  headcountFaq,
} from "./platform/headcount-bench-data";
import { FLAGSHIP_FINDINGS, getFindingById, type FlagshipFinding } from "./research/findings-catalog";
import { buildShareLinkUrl, parseShareLinkUrl, type ShareLinkState, type ShareScreenId } from "./share-link";
import type { InfoView } from "./types";

export const PLATFORM_NAME = "Open ERiDU" as const;
/** The experimental environment. */
export const EXPERIENCE_NAME = "Project ERiDU" as const;
/** The interactive 3D product at `/explore`. */
export const EXPLORER_NAME = "ERiDU Explorer" as const;
export const PLATFORM_VERSION = PROJECT_ERIDU_VERSION;
export const DEFAULT_SITE_URL = "https://openeridu.com" as const;
export const PLATFORM_TAGLINE = "A hundred days of intelligence. Three hundred days of consequence." as const;

export const DAWN_THEME_COLOR = "#121826" as const;
export const DAWN_ORANGE_HEX = "#f08a45" as const;
export const ARCHIVAL_PARCHMENT_HEX = "#f5efe3" as const;

export const OG_IMAGE_WIDTH = 1200 as const;
export const OG_IMAGE_HEIGHT = 630 as const;

/**
 * The paper on arXiv, for example `https://arxiv.org/abs/2601.01234`. While it is null, no page claims a paper.
 * Set it, and the home and Research pages emit a `ScholarlyArticle` that the `Dataset` cites.
 */
export const ARXIV_URL: string | null = null;
export const PAPER_TITLE =
  "When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies" as const;
const LICENSE_URL = "https://github.com/PV-Bhat/Eridu/blob/main/LICENSE";

export type OgCardKey = "home" | "bench" | "research" | "explore" | "data" | "ep1" | "guide" | "swarm";
export type OgImageFormat = "png" | "svg";
export type StudioToolId = "director" | "city-craft" | "photo" | "new-run";

export interface EpisodeChapterSeoSummary {
  index: number;
  id: string;
  title: string;
  act: 1 | 2;
  days: readonly [number, number];
}

export interface EpisodeSeoEntry {
  number: number;
  id: string;
  title: string;
  subtitle: string;
  logline: string;
  runId: string;
  compareRunId?: string;
  modelDisplay: string;
  lab: string;
  agentCount: number;
  totalDays: number;
  durationSec: number;
  ogCard: OgCardKey;
  ogImageAlt: string;
  status: "playable" | "verified_script" | "planned";
  chapters?: readonly EpisodeChapterSeoSummary[];
}

export interface ExploreRunSeoMeta {
  modelDisplay?: string;
  lab?: string;
  agentCount?: number;
  day100Score?: number;
  act2Multiple?: number;
  act2Regime?: string;
}

export interface ResearchFigureSeoSummary {
  index: number;
  num: string;
  question: string;
  populationNote: string;
}

export interface PlatformSeoRouteInput {
  screen?: ShareScreenId;
  /** Episode number for Watch route (1, 2, 3, ...). */
  ep?: number | null;
  /** Chapter number within Watch episode (1-based). */
  ch?: number | null;
  /** Chapter-local timestamp in seconds. */
  t?: number | null;
  /** Run identifier for Explore route (e.g. `astra-castle-n20-02`). */
  run?: string | null;
  /** Simulation day (1..400). */
  day?: number | null;
  /** Act I (`act1`) or Act II (`act2`). */
  era?: "act1" | "act2";
  /** Active spatial observatory lens. */
  lens?: InfoView | string | null;
  /** Followed agent seat token (e.g. `Agent-14`). */
  follow?: string | null;
  /** Curtain split token (e.g. `awake:0.5`). */
  curtain?: string | null;
  /** Verified ledger event ID token (e.g. `d43:e93`). */
  beat?: string | null;
  /** Atmosphere preset token. */
  sky?: string | null;
  /** Breadcrumb token from Watch (`ep1.3@41`). */
  from?: string | null;
  /** Optional rich run metadata when resolved in-app or at the edge. */
  runMeta?: ExploreRunSeoMeta;
  /** Optional Research figure chapter index (0..6). */
  figure?: number | null;
  /** Optional Research finding identifier (e.g. `overtake`). */
  finding?: string | null;
  /** Optional Research tab. `data` has its own title and card. */
  tab?: string | null;
  /** Optional Research model filter (e.g. `GPT-6.2 Astra`). */
  model?: string | null;
  /** Optional Studio tool identifier. */
  tool?: StudioToolId | string | null;
}

export interface PlatformSeoOptions {
  /** Absolute canonical origin (e.g. `https://openeridu.com` or `VITE_SITE_URL`). */
  siteUrl?: string | null;
  /** Image asset format for `og:image` / `twitter:image` (default `"png"` for universal crawler support; `"svg"` for vector cards). */
  imageFormat?: OgImageFormat;
  /** Optional custom corpus facts override (defaults to canonical `CORPUS_FACTS`). */
  corpus?: CorpusFacts;
  /** Optional live episode catalog overrides (merges on top of built-in Episode 1/2/3 entries). */
  episodes?: Readonly<Record<number, EpisodeSeoEntry>>;
  /** Overrides `ARXIV_URL`. */
  arxivUrl?: string | null;
  /** Optional release version string (defaults to `v13.0.0`). */
  version?: string;
}

export interface SeoHtmlTag {
  tag: "meta" | "link";
  attrs: Record<string, string>;
}

export interface PlatformSeoMetadata {
  route: ShareScreenId;
  siteUrl: string;
  canonicalUrl: string;
  title: string;
  description: string;
  themeColor: string;
  robots: string;
  ogCard: OgCardKey;
  openGraph: {
    siteName: string;
    type: "website" | "video.episode" | "article";
    url: string;
    title: string;
    description: string;
    image: string;
    imageAlt: string;
    imageWidth: number;
    imageHeight: number;
    imageType: "image/png" | "image/svg+xml";
    locale: string;
  };
  twitter: {
    card: "summary_large_image";
    title: string;
    description: string;
    image: string;
    imageAlt: string;
  };
  jsonLd: Record<string, unknown>;
  metaTags: SeoHtmlTag[];
}

export const LENS_LABELS: Readonly<Record<InfoView, string>> = {
  city: "City",
  agents: "Agents",
  policies: "Policies",
  signals: "Signals",
  trade: "Trade",
  awake: "Awake",
  score: "Score",
  custom: "Custom",
};

export const LENS_DESCRIPTIONS: Readonly<Record<InfoView, string>> = {
  city: "Handcrafted coastal architecture, civic monuments, and spatial urban growth",
  agents: "District ownership, house crests, workforce distribution, and player cards",
  policies: "Agent-authored automation rules, policy firing density, and institutional structure",
  signals: "Broadcast coordination signals, alert triggers, and inter-agent state messaging",
  trade: "Direct goods transfers, supply chains, surplus listings, and harbor sales",
  awake: "Active deliberation wakes versus autonomous sleeping days",
  score: "Economic output trajectories across Act I and 300-day Act II continuations",
  custom: "Custom analytical overlay across recorded civilization telemetry",
};

export const STUDIO_TOOLS: Readonly<Record<StudioToolId, { label: string; description: string }>> = {
  director: {
    label: "Director",
    description: "Choreograph camera moves, day sweeps, and Dawn lighting presets for 4K cinema playback.",
  },
  "city-craft": {
    label: "City Craft",
    description: "Preview all ten architectural development tiers and waterfront dressing in isolation.",
  },
  photo: {
    label: "Photo Mode",
    description: "Hide interface overlays and capture clean archival stills of any coastal civilization.",
  },
  "new-run": {
    label: "New Run Studio",
    description: "Configure reproducible simulation templates, seeds, and provenance manifests.",
  },
};

export const RESEARCH_FIGURES: readonly ResearchFigureSeoSummary[] = [
  {
    index: 0,
    num: "00",
    question: "How do two civilizations compare side by side?",
    populationNote: "n=199 complete worlds · 9 models",
  },
  {
    index: 1,
    num: "01",
    question: "Does a larger swarm build a richer city?",
    populationNote: "n=149 standard runs · N=1 to 20",
  },
  {
    index: 2,
    num: "02",
    question: "Does a swarm beat N isolated solo agents?",
    populationNote: "n=5 models with matched N=1 baselines",
  },
  {
    index: 3,
    num: "03",
    question: "Does personal credit change collective output?",
    populationNote: "n=50 cooperative vs 149 standard",
  },
  {
    index: 4,
    num: "04",
    question: "What survives after intelligence disappears?",
    populationNote: "n=179 continuations",
  },
  {
    index: 5,
    num: "05",
    question: "Which cities accelerate, coast, or stall?",
    populationNote: "12 accelerating · 136 linear · 26 decelerating · 4 stalled · 1 reversal",
  },
  {
    index: 6,
    num: "06",
    question: "How fast do silent cities compound across 300 days?",
    populationNote: "n=179 continuations · Days 100 to 400",
  },
];

export const EPISODE_SEO_CATALOG: Readonly<Record<number, EpisodeSeoEntry>> = {
  1: {
    number: 1,
    id: "ep1-the-minds-went-quiet",
    title: "The Minds Went Quiet",
    subtitle: "A city that kept growing without its minds",
    logline:
      "Twenty agents wake on an empty shore, write 511 rules, and leave behind a city that keeps growing after they stop thinking.",
    runId: "astra-castle-n20-02",
    compareRunId: "astra-castle-n20-01",
    modelDisplay: "GPT-6.2 Astra",
    lab: "OpenAI",
    agentCount: 20,
    totalDays: 400,
    durationSec: 168,
    ogCard: "ep1",
    ogImageAlt:
      "Episode 1: The Minds Went Quiet · the score of two AI cities after every model was switched off",
    status: "playable",
    chapters: [
      { index: 1, id: "ch1-twenty-copies", title: "Twenty copies", act: 1, days: [1, 2] },
      { index: 2, id: "ch2-they-write-rules", title: "They write autopilot rules", act: 1, days: [7, 29] },
      { index: 3, id: "ch3-five-buildings-eleven-days", title: "Five buildings in eleven days", act: 1, days: [33, 43] },
      { index: 4, id: "ch4-the-day-nobody-woke", title: "The day nobody woke", act: 1, days: [44, 46] },
      { index: 5, id: "ch5-lights-out", title: "Lights out", act: 1, days: [96, 100] },
      { index: 6, id: "ch6-three-hundred-days-without-them", title: "Three hundred days without them", act: 2, days: [100, 400] },
    ],
  },
  2: {
    number: 2,
    id: "ep2-the-city-that-slept",
    title: "The City That Slept",
    subtitle: "Three agents, 33 days with nobody awake",
    logline:
      "Three GPT-6.2 Astra agents sleep through 33 zero-wake days and leave 99.2% of construction to written rules.",
    runId: "astra-castle-n3-02",
    compareRunId: "astra-castle-n3-01",
    modelDisplay: "GPT-6.2 Astra",
    lab: "OpenAI",
    agentCount: 3,
    totalDays: 400,
    durationSec: 360,
    ogCard: "ep1",
    ogImageAlt:
      "Episode 2: The City That Slept · Project ERiDU on Open ERiDU",
    status: "verified_script",
  },
  3: {
    number: 3,
    id: "ep3-when-the-machine-stops",
    title: "When the Machine Stops",
    subtitle: "Stall and reversal after Day 100",
    logline:
      "Why automated civilizations diverge once active inference ends: tracing the sole Act II reversal and stalled continuations across 179 worlds.",
    runId: "neon-solo-01-b",
    compareRunId: "sol-solo-01-b",
    modelDisplay: "Gemini 4 Neon",
    lab: "Google DeepMind",
    agentCount: 1,
    totalDays: 400,
    durationSec: 360,
    ogCard: "research",
    ogImageAlt:
      "Episode 3: When the Machine Stops · Act II stall and reversal analysis in Project ERiDU on Open ERiDU",
    status: "verified_script",
  },
};

/** Which card a flagship finding shares. The first one has its own chart. */
const FINDING_CARDS: Readonly<Record<string, OgCardKey>> = { parity: "bench" };

function flagshipDescription(finding: FlagshipFinding): string {
  return `${finding.pilot ? `${finding.pilot}. ` : ""}${finding.metric.label}: ${finding.metric.value}. ${finding.detail} ${BENCHMARK_NAME} by ${PLATFORM_NAME}.`;
}

const VALID_LENSES = new Set<string>(Object.keys(LENS_LABELS));
const VALID_STUDIO_TOOLS = new Set<string>(Object.keys(STUDIO_TOOLS));
const SAFE_MODEL_FILTER_RE = /^[a-zA-Z0-9 ._+/@-]{1,64}$/;

/** Strictly verify that a URL is an absolute HTTP(S) URL (never relative, protocol-relative, or placeholder). */
export function isAbsoluteHttpUrl(value: string): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("%VITE_SITE_URL%")) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Normalize a site origin or subpath base URL (e.g. `https://openeridu.com` or `https://example.com/eridu`).
 * Rejects relative paths, unresolved Vite placeholders (`%VITE_SITE_URL%`), and unsafe schemes,
 * falling back cleanly to `DEFAULT_SITE_URL`.
 */
export function normalizeSiteUrl(raw?: string | null): string {
  if (typeof raw !== "string") return DEFAULT_SITE_URL;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("%VITE_SITE_URL%")) return DEFAULT_SITE_URL;
  // Reject relative paths and protocol-relative strings so social tags never receive relative URLs.
  if (trimmed.startsWith("/") || trimmed.startsWith(".") || trimmed.startsWith("?") || trimmed.startsWith("#")) {
    return DEFAULT_SITE_URL;
  }
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?::\d+)?(?:\/.*)?$/.test(trimmed)
      ? `https://${trimmed}`
      : "";
  if (!candidate) return DEFAULT_SITE_URL;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_SITE_URL;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

/**
 * Resolve any asset or route path against `siteUrl`, guaranteeing an absolute HTTP(S) URL.
 * Strips leading `./`, deduplicates slashes, and supports both root and subpath deployments.
 */
export function resolveAbsoluteUrl(siteUrl: string | null | undefined, pathOrUrl: string): string {
  const base = normalizeSiteUrl(siteUrl);
  const raw = (pathOrUrl ?? "").trim();
  if (!raw || raw === "/") return `${base}/`;
  if (isAbsoluteHttpUrl(raw)) return raw;
  const cleanRel = raw.replace(/^\.\/+/, "").replace(/^\/+/, "");
  return `${base}/${cleanRel}`;
}

/** Absolute URL of a card from `scripts/generate-og-cards.mjs`. */
export function resolveOgCardUrl(
  siteUrl: string | null | undefined,
  card: OgCardKey,
  format: OgImageFormat = "png",
): string {
  const ext = format === "svg" ? "svg" : "png";
  return resolveAbsoluteUrl(siteUrl, `/brand/og/og-${card}.${ext}`);
}

/** Format a duration in seconds as ISO-8601 (`PT7M`, `PT6M30S`) for Schema.org VideoObject / Episode. */
export function formatIsoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  let out = "PT";
  if (hours > 0) out += `${hours}H`;
  if (mins > 0) out += `${mins}M`;
  if (secs > 0 || (hours === 0 && mins === 0)) out += `${secs}S`;
  return out;
}

function normalizeLens(raw?: string | null): InfoView | null {
  if (typeof raw !== "string") return null;
  const lower = raw.trim().toLowerCase();
  return VALID_LENSES.has(lower) ? (lower as InfoView) : null;
}

function normalizeStudioTool(raw?: string | null): StudioToolId | null {
  if (typeof raw !== "string") return null;
  const lower = raw.trim().toLowerCase();
  return VALID_STUDIO_TOOLS.has(lower) ? (lower as StudioToolId) : null;
}

function cleanPositiveInt(v: number | null | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const floored = Math.floor(v);
  return floored > 0 ? floored : null;
}

function clampDay(v: number | null | undefined): number | null {
  const n = cleanPositiveInt(v);
  if (n === null) return null;
  return Math.min(400, n);
}

function formatCompactScore(score: number): string {
  if (score >= 1_000_000) return `${(score / 1_000_000).toFixed(2)}M`;
  if (score >= 1_000) return `${Math.round(score / 1_000).toLocaleString("en-US")}k`;
  return Math.round(score).toLocaleString("en-US");
}

function formatDurationMinutes(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} min`;
}

function buildCanonicalUrl(siteUrl: string, state: ShareLinkState, extraParams?: Record<string, string>): string {
  const baseHref = `${siteUrl}/`;
  const built = buildShareLinkUrl(baseHref, state);
  if (!extraParams || Object.keys(extraParams).length === 0) {
    return built;
  }
  const url = new URL(built);
  for (const [k, v] of Object.entries(extraParams)) {
    if (v) url.searchParams.set(k, v);
  }
  return url.toString();
}

function buildOrganizationJsonLd(siteUrl: string, imageFormat: OgImageFormat): Record<string, unknown> {
  return {
    "@type": "Organization",
    name: PLATFORM_NAME,
    url: `${siteUrl}/`,
    logo: {
      "@type": "ImageObject",
      url: resolveAbsoluteUrl(siteUrl, "/brand/open-eridu-sun-mark.svg"),
    },
    image: resolveOgCardUrl(siteUrl, "home", imageFormat),
  };
}

const DATASET_DESCRIPTION =
  "Recorded runs of teams of AI agents that build, trade, talk and write policies in one deterministic economy, for research on scaling, alignment, observability and emergent behavior.";

/** One `Dataset` for every page, with the fields that dataset search engines read. */
function buildDatasetJsonLd(
  siteUrl: string,
  { version, corpus, creator, arxivUrl }: { version: string; corpus: CorpusFacts; creator: unknown; arxivUrl: string | null },
): Record<string, unknown> {
  const totals = HEADCOUNT_TOTALS;
  const file = (path: string, name: string, description: string) => ({
    "@type": "DataDownload",
    name,
    description,
    encodingFormat: "application/json",
    contentUrl: resolveAbsoluteUrl(siteUrl, path),
  });
  return {
    "@type": "Dataset",
    "@id": `${siteUrl}/#dataset`,
    name: `${BENCHMARK_NAME} corpus (${version})`,
    alternateName: "Open ERiDU agent swarm runs",
    description:
      `${DATASET_DESCRIPTION} The registry lists ${totals.registryRuns} completed runs (${totals.registryCorpusRuns} benchmark, ${totals.registryPilots} pilots: ${totals.pilotActive40d} at 40 active days, ${totals.pilotActive100d} at 100) across ${totals.registryModels} models and ${totals.labs} labs. ` +
      `The frozen snapshot holds ${corpus.totalCompleteRuns} complete 100-day cities (${corpus.modelCount} models) and ${corpus.totalContinuations} continuations (${totals.frozenD400Runs} reaching Day 400, ${totals.frozenEarlyStops} stopping early) with zero model calls. ` +
      `The registry records ${totals.registryContinuations} continuation endpoints (${totals.registryD400Runs} at Day 400, ${totals.registryD160Runs} at Day 160, ${totals.registryEarlyStops} stopping early).`,
    url: resolveAbsoluteUrl(siteUrl, "/data"),
    version,
    schemaVersion: corpus.schemaVersion,
    datePublished: corpus.frozenAt,
    dateModified: BENCHMARK_DATA_DATE,
    inLanguage: "en",
    isAccessibleForFree: true,
    license: LICENSE_URL,
    creator,
    publisher: creator,
    size: `${totals.registryRuns} completed runs`,
    measurementTechnique:
      "Deterministic multi-agent economy: 100 days with active LLM agents, then 300 days on agent-written policies with zero LLM calls. Pilots run 40 active days.",
    variableMeasured: [
      "Settlement score by day",
      "Solo equivalents of a team",
      "Growth-rate retention, Days 50 to 100",
      "Awake agents by day",
      "Messages, policies and transfers by day",
      "Wealth inequality between agents",
    ],
    keywords: [
      BENCHMARK_NAME,
      PLATFORM_NAME,
      EXPERIENCE_NAME,
      "AI agent swarms",
      "multi-agent systems",
      "multi-agent benchmark",
      "AI alignment",
      "agent observability",
      "emergent behavior",
      "LLM agents",
    ],
    distribution: [
      file("/corpus/eridu-all-runs-corpus.json", "Frozen corpus", `${corpus.totalCompleteRuns} frozen cities, ${corpus.totalContinuations} continuations (${totals.frozenD400Runs} to Day 400, ${totals.frozenEarlyStops} early)`),
      file("/corpus/bench-registry.json", "Run registry", `One row for each of ${totals.registryRuns} completed runs`),
      file("/corpus/landing-series.json", "Twin cities", "Daily scores of two cities, Days 100 to 400"),
    ],
    ...(arxivUrl ? { citation: { "@id": arxivUrl } } : {}),
  };
}

/** The paper, once it is on arXiv. */
function buildPaperJsonLd(siteUrl: string, creator: unknown, arxivUrl: string | null): Record<string, unknown>[] {
  if (!arxivUrl) return [];
  return [
    {
      "@type": "ScholarlyArticle",
      "@id": arxivUrl,
      headline: PAPER_TITLE,
      name: PAPER_TITLE,
      sameAs: arxivUrl,
      author: creator,
      about: { "@id": `${siteUrl}/#dataset` },
      isAccessibleForFree: true,
      inLanguage: "en",
    },
  ];
}

function buildMetaTags(meta: Omit<PlatformSeoMetadata, "metaTags">): SeoHtmlTag[] {
  return [
    { tag: "link", attrs: { rel: "canonical", href: meta.canonicalUrl } },
    { tag: "meta", attrs: { name: "description", content: meta.description } },
    { tag: "meta", attrs: { name: "theme-color", content: meta.themeColor } },
    { tag: "meta", attrs: { name: "robots", content: meta.robots } },
    { tag: "meta", attrs: { property: "og:site_name", content: meta.openGraph.siteName } },
    { tag: "meta", attrs: { property: "og:type", content: meta.openGraph.type } },
    { tag: "meta", attrs: { property: "og:locale", content: meta.openGraph.locale } },
    { tag: "meta", attrs: { property: "og:url", content: meta.openGraph.url } },
    { tag: "meta", attrs: { property: "og:title", content: meta.openGraph.title } },
    { tag: "meta", attrs: { property: "og:description", content: meta.openGraph.description } },
    { tag: "meta", attrs: { property: "og:image", content: meta.openGraph.image } },
    { tag: "meta", attrs: { property: "og:image:type", content: meta.openGraph.imageType } },
    { tag: "meta", attrs: { property: "og:image:width", content: String(meta.openGraph.imageWidth) } },
    { tag: "meta", attrs: { property: "og:image:height", content: String(meta.openGraph.imageHeight) } },
    { tag: "meta", attrs: { property: "og:image:alt", content: meta.openGraph.imageAlt } },
    { tag: "meta", attrs: { name: "twitter:card", content: meta.twitter.card } },
    { tag: "meta", attrs: { name: "twitter:title", content: meta.twitter.title } },
    { tag: "meta", attrs: { name: "twitter:description", content: meta.twitter.description } },
    { tag: "meta", attrs: { name: "twitter:image", content: meta.twitter.image } },
    { tag: "meta", attrs: { name: "twitter:image:alt", content: meta.twitter.imageAlt } },
  ];
}

function finalizeMetadata(draft: Omit<PlatformSeoMetadata, "metaTags">): PlatformSeoMetadata {
  return {
    ...draft,
    metaTags: buildMetaTags(draft),
  };
}

/**
 * Pure metadata resolver for every Open Eridu route (`home`, `watch`, `explore`, `research`, `studio`).
 * Guarantees absolute HTTP(S) URLs across canonical, Open Graph, Twitter Card, and JSON-LD payloads.
 */
export function resolvePlatformSeo(
  input: PlatformSeoRouteInput = {},
  options: PlatformSeoOptions = {},
): PlatformSeoMetadata {
  const siteUrl = normalizeSiteUrl(options.siteUrl);
  const imageFormat: OgImageFormat = options.imageFormat === "svg" ? "svg" : "png";
  const imageType: "image/png" | "image/svg+xml" = imageFormat === "svg" ? "image/svg+xml" : "image/png";
  const corpus = options.corpus ?? CORPUS_FACTS;
  const version = (options.version ?? PLATFORM_VERSION).trim() || PLATFORM_VERSION;
  const arxivUrl = options.arxivUrl === undefined ? ARXIV_URL : options.arxivUrl;
  const episodes: Record<number, EpisodeSeoEntry> = {
    ...EPISODE_SEO_CATALOG,
    ...(options.episodes ?? {}),
  };

  // Determine active route matching screens.ts routing rules:
  // explicit `screen` wins; otherwise `run` opens Explore, `ep` opens Watch, bare opens Home.
  const route: ShareScreenId =
    input.screen ??
    (input.run && input.run.trim() ? "explore" : cleanPositiveInt(input.ep) !== null ? "watch" : "home");

  const publisher = buildOrganizationJsonLd(siteUrl, imageFormat);

  // ------------------------------------------------------------------------- 1. WATCH
  if (route === "watch") {
    const epNum = cleanPositiveInt(input.ep) ?? 1;
    const ep = episodes[epNum] ?? episodes[1]!;
    const chNum = cleanPositiveInt(input.ch);
    const chapter = chNum !== null ? ep.chapters?.find((c) => c.index === chNum) : undefined;
    const tSec = typeof input.t === "number" && Number.isFinite(input.t) && input.t >= 0 ? Math.round(input.t * 10) / 10 : null;

    const canonicalUrl = buildCanonicalUrl(siteUrl, {
      screen: "watch",
      ep: ep.number,
      ch: chNum ?? undefined,
      t: tSec ?? undefined,
    });

    const ogImage = resolveOgCardUrl(siteUrl, ep.ogCard, imageFormat);
    const chapterPrefix = chapter ? `Ch. ${chapter.index}: ${chapter.title} · ` : chNum ? `Ch. ${chNum} · ` : "";
    const title = chapter
      ? `Episode ${ep.number}, Ch. ${chapter.index}: ${chapter.title} · ${ep.title} | ${EXPERIENCE_NAME}`
      : `Episode ${ep.number}: ${ep.title} · ${EXPERIENCE_NAME} | ${PLATFORM_NAME}`;
    const ogTitle = chapter
      ? `Episode ${ep.number} · ${chapter.title} (${ep.title}) | ${EXPERIENCE_NAME}`
      : `Episode ${ep.number}: ${ep.title} · ${ep.subtitle} | ${EXPERIENCE_NAME}`;

    const daySpanNote = chapter
      ? `Days ${chapter.days[0]} to ${chapter.days[1]} (${chapter.act === 2 ? "Act II · 0 model calls" : "Act I"}). `
      : "";
    const description =
      `${chapterPrefix}${daySpanNote}${ep.logline} ` +
      `Watch ${ep.modelDisplay} (${ep.agentCount} ${ep.agentCount === 1 ? "agent" : "agents"}, ${ep.totalDays} days, ${formatDurationMinutes(ep.durationSec)}) ` +
      `and step inside any moment on ${PLATFORM_NAME}.`;

    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": ["VideoObject", "Episode"],
      name: `Episode ${ep.number}: ${ep.title}`,
      headline: ogTitle,
      episodeNumber: ep.number,
      identifier: ep.id,
      description,
      duration: formatIsoDuration(ep.durationSec),
      url: canonicalUrl,
      thumbnailUrl: [ogImage],
      image: ogImage,
      inLanguage: "en",
      partOfSeries: {
        "@type": "CreativeWorkSeries",
        name: EXPERIENCE_NAME,
        url: `${siteUrl}/`,
      },
      publisher,
      about: {
        "@type": "Dataset",
        name: `${ep.runId} (${ep.modelDisplay})`,
        url: buildCanonicalUrl(siteUrl, { screen: "explore", run: ep.runId, day: 100 }),
      },
    };

    return finalizeMetadata({
      route: "watch",
      siteUrl,
      canonicalUrl,
      title,
      description,
      themeColor: DAWN_THEME_COLOR,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogCard: ep.ogCard,
      openGraph: {
        siteName: PLATFORM_NAME,
        type: "video.episode",
        url: canonicalUrl,
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ep.ogImageAlt,
        imageWidth: OG_IMAGE_WIDTH,
        imageHeight: OG_IMAGE_HEIGHT,
        imageType,
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ep.ogImageAlt,
      },
      jsonLd,
    });
  }

  // ------------------------------------------------------------------------- 2. EXPLORE
  if (route === "explore") {
    const run = typeof input.run === "string" && input.run.trim() && input.run.trim() !== "auto" ? input.run.trim() : null;
    const day = clampDay(input.day);
    const era: "act1" | "act2" | undefined = input.era ?? (day !== null && day > 100 ? "act2" : undefined);
    const lens = normalizeLens(input.lens);
    const follow = typeof input.follow === "string" && input.follow.trim() ? input.follow.trim() : null;
    const curtain = typeof input.curtain === "string" && input.curtain.trim() ? input.curtain.trim() : null;
    const beat = typeof input.beat === "string" && input.beat.trim() ? input.beat.trim() : null;
    const from = typeof input.from === "string" && input.from.trim() ? input.from.trim() : null;

    const canonicalUrl = buildCanonicalUrl(siteUrl, {
      screen: "explore",
      run,
      era,
      day,
      lens,
      follow,
      curtain,
      beat,
      from,
    });

    const ogImage = resolveOgCardUrl(siteUrl, "explore", imageFormat);
    const lensLabel = lens ? LENS_LABELS[lens] : null;
    const meta = input.runMeta;

    const titleSegments: string[] = [];
    if (run) {
      const modelSuffix =
        meta?.modelDisplay && meta.agentCount
          ? ` (${meta.modelDisplay}, N=${meta.agentCount})`
          : meta?.modelDisplay
            ? ` (${meta.modelDisplay})`
            : "";
      titleSegments.push(`${run}${modelSuffix}`);
    } else {
      titleSegments.push(`Explore ${HEADCOUNT_TOTALS.registryRuns} AI Civilizations`);
    }
    if (day !== null) {
      titleSegments.push(era === "act2" || day > 100 ? `Day ${day} (Act II)` : `Day ${day}`);
    } else if (era === "act2") {
      titleSegments.push("Act II");
    }
    if (lensLabel) {
      titleSegments.push(`${lensLabel} lens`);
    }
    if (follow) {
      titleSegments.push(follow);
    }

    const headPart = titleSegments.join(" · ");
    const title = `${headPart} · ${EXPLORER_NAME} | ${PLATFORM_NAME}`;
    const ogTitle = `${headPart} · ${EXPLORER_NAME}`;

    const descParts: string[] = [];
    if (run) {
      const runFacts: string[] = [];
      if (meta?.modelDisplay) runFacts.push(meta.modelDisplay);
      if (meta?.agentCount) runFacts.push(`${meta.agentCount} agents`);
      if (typeof meta?.day100Score === "number" && meta.day100Score > 0) {
        runFacts.push(`Day 100 score ${formatCompactScore(meta.day100Score)}`);
      }
      if (typeof meta?.act2Multiple === "number" && meta.act2Multiple > 0) {
        runFacts.push(`${meta.act2Multiple.toFixed(1)}x Act II`);
      }
      const factsParen = runFacts.length > 0 ? ` (${runFacts.join(", ")})` : "";
      const dayClause = day !== null ? ` at Day ${day}` : "";
      const lensClause = lensLabel ? ` through the ${lensLabel} lens` : "";
      descParts.push(`Inspect civilization ${run}${factsParen}${dayClause}${lensClause} in ${EXPLORER_NAME}, the interactive 3D replay by ${PLATFORM_NAME}.`);
    } else {
      descParts.push(
        `Explore ${HEADCOUNT_TOTALS.registryRuns} recorded AI-built civilizations (${corpus.totalCompleteRuns} frozen, ${HEADCOUNT_TOTALS.postFreezeAdditions} post-freeze additions) across ${HEADCOUNT_TOTALS.registryModels} models and ${HEADCOUNT_TOTALS.labs} labs in interactive 3D: the recorded worlds behind ${BENCHMARK_NAME} by ${PLATFORM_NAME}.`,
      );
    }
    if (lens) {
      descParts.push(`${LENS_DESCRIPTIONS[lens]}.`);
    }
    if (era === "act2" || (day !== null && day > 100)) {
      descParts.push(formatAct2TradeNotice().replace(/\s*[–—]\s*/g, " to "));
    }
    const description = descParts.join(" ");

    const ogImageAlt = run
      ? `Interactive 3D coastal observatory view of ${run}${day ? ` at Day ${day}` : ""} in ${EXPLORER_NAME} by ${PLATFORM_NAME}`
      : `Explore ${HEADCOUNT_TOTALS.registryRuns} AI-built coastal civilizations across ${HEADCOUNT_TOTALS.registryModels} models in ${EXPLORER_NAME} by ${PLATFORM_NAME}`;

    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: ogTitle,
      description,
      url: canonicalUrl,
      image: ogImage,
      isPartOf: {
        "@type": "WebSite",
        name: PLATFORM_NAME,
        url: `${siteUrl}/`,
      },
      publisher,
      ...(run
        ? {
            mainEntity: {
              "@type": "Dataset",
              identifier: run,
              name: `${run} · ${EXPERIENCE_NAME} Civilization Replay`,
              description,
              url: canonicalUrl,
              temporalCoverage: day !== null ? `Day ${day}` : "Day 1/Day 400",
              variableMeasured: lensLabel ? `${lensLabel} spatial telemetry` : "Multi-agent economic telemetry",
              creator: publisher,
            },
          }
        : {}),
    };

    return finalizeMetadata({
      route: "explore",
      siteUrl,
      canonicalUrl,
      title,
      description,
      themeColor: DAWN_THEME_COLOR,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogCard: "explore",
      openGraph: {
        siteName: PLATFORM_NAME,
        type: "website",
        url: canonicalUrl,
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
        imageWidth: OG_IMAGE_WIDTH,
        imageHeight: OG_IMAGE_HEIGHT,
        imageType,
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
      },
      jsonLd,
    });
  }

  // ------------------------------------------------------------------------- 3. BENCHMARK, RESEARCH, DATA
  if (route === "bench" || route === "research" || route === "data") {
    const figureIdx =
      typeof input.figure === "number" && Number.isInteger(input.figure) && input.figure >= 0 && input.figure < RESEARCH_FIGURES.length
        ? input.figure
        : null;
    const figure = figureIdx !== null ? RESEARCH_FIGURES[figureIdx] : undefined;
    // An unknown or retired id carries no claim, and its URL canonicalizes to the Research index.
    const finding = typeof input.finding === "string" ? getFindingById(input.finding) : undefined;
    const flagship = FLAGSHIP_FINDINGS.find((f) => f.id === finding?.id);
    const modelFilter =
      typeof input.model === "string" && SAFE_MODEL_FILTER_RE.test(input.model.trim()) ? input.model.trim() : null;

    const dataTab =
      route === "data" || (route === "research" && !finding && !figure && !modelFilter && input.tab?.trim().toLowerCase() === "data");
    const benchPage = route === "bench";

    const extraParams: Record<string, string> = {};
    if (finding) extraParams.finding = finding.id;
    if (figure) extraParams.figure = String(figure.index);
    if (modelFilter) extraParams.model = modelFilter;

    const canonicalUrl = buildCanonicalUrl(siteUrl, { screen: dataTab ? "data" : route }, extraParams);
    const ogCard: OgCardKey = benchPage ? "bench" : dataTab ? "data" : ((finding && FINDING_CARDS[finding.id]) ?? "research");
    const ogImage = resolveOgCardUrl(siteUrl, ogCard, imageFormat);

    const title = benchPage
      ? `${BENCHMARK_NAME}: multi-agent AI benchmark and leaderboard | ${PLATFORM_NAME}`
      : finding
      ? `${finding.claim} · Research | ${PLATFORM_NAME}`
      : figure
        ? `Figure ${figure.num}: ${figure.question} · Research | ${PLATFORM_NAME}`
        : modelFilter
          ? `${modelFilter} Model Card · Research | ${PLATFORM_NAME}`
          : dataTab
            ? `${BENCHMARK_NAME} Data: ${HEADCOUNT_TOTALS.registryRuns} AI swarm runs | ${PLATFORM_NAME}`
            : `Research: seven findings on AI agent swarms | ${PLATFORM_NAME}`;

    const ogTitle = benchPage
      ? `${BENCHMARK_NAME}: ${BENCHMARK_QUESTION}`
      : finding
      ? `${finding.claim} | ${PLATFORM_NAME}`
      : figure
        ? `Figure ${figure.num}: ${figure.question} | ${PLATFORM_NAME}`
        : modelFilter
          ? `${modelFilter} Benchmark Card | ${PLATFORM_NAME}`
          : dataTab
            ? `Open data: ${HEADCOUNT_TOTALS.registryRuns} AI swarm runs | ${PLATFORM_NAME}`
            : `Seven findings on AI agent swarms | ${PLATFORM_NAME}`;

    const description = benchPage
      ? `What a team of 20 AI agents is worth in soloists. ${BENCHMARK_NAME} covers ${HEADCOUNT_TOTALS.trajectories} audited trajectories, ${HEADCOUNT_TOTALS.models} models and ${HEADCOUNT_TOTALS.labs} labs. No standard-prompt matched average reached 20 of 20 (cooperative Gemini 4 Hydrogen reached 1.04x over two cities).`
      : flagship
      ? flagshipDescription(flagship)
      : finding
      ? `${finding.claim} (${finding.metric.label}: ${finding.metric.value} in ${finding.runId}, Day ${finding.day}). Grounded in ${corpus.totalCompleteRuns} frozen worlds (${HEADCOUNT_TOTALS.registryRuns} public runs) on ${PLATFORM_NAME}.`
      : figure
        ? `${figure.question} (${figure.populationNote}). Inspect grounded empirical data across ${corpus.totalCompleteRuns} frozen worlds, ${corpus.modelCount} frontier models, and ${corpus.labCount} labs on ${PLATFORM_NAME}.`
        : modelFilter
          ? `Grounded ${modelFilter} benchmark profile on ${PLATFORM_NAME}: Day 100 peak score, N=20 per-agent retention vs solo baseline, and Act II survival regimes across ${HEADCOUNT_TOTALS.registryRuns} public runs (${corpus.totalCompleteRuns} frozen).`
          : dataTab
            ? `Download the ${BENCHMARK_NAME} data: a registry of ${HEADCOUNT_TOTALS.registryRuns} completed runs (${HEADCOUNT_TOTALS.registryCorpusRuns} benchmark, ${HEADCOUNT_TOTALS.registryPilots} pilot; ${HEADCOUNT_TOTALS.registryModels} models), the frozen ${corpus.totalCompleteRuns}-city corpus (${corpus.modelCount} models) and ${corpus.totalContinuations} continuations (${HEADCOUNT_TOTALS.frozenD400Runs} to Day 400, ${HEADCOUNT_TOTALS.frozenEarlyStops} early) with no model calls, across ${corpus.labCount} labs.`
            : `What teams of AI agents do as they grow: scaling, broken commitments, authority, secret orders, code reuse and talk. Seven findings from ${HEADCOUNT_TOTALS.trajectories} audited trajectories and separate 5-agent pilots on ${BENCHMARK_NAME}, each open to inspect in 3D.`;

    const ogImageAlt = ogCard === "data"
      ? `Open data: one mark for each of ${HEADCOUNT_TOTALS.registryRuns} AI swarm runs on ${PLATFORM_NAME}`
      : ogCard === "bench"
        ? `What a team of 20 AI agents is worth in soloists, for ${HEADCOUNT_TOTALS.matchedModels} models`
        : "The Promise Gap: commitments not kept rise from 8.6% with 2 agents to 24.5% with 20";

    const dataset = buildDatasetJsonLd(siteUrl, { version, corpus, creator: publisher, arxivUrl });
    const paper = buildPaperJsonLd(siteUrl, publisher, arxivUrl);
    const jsonLd: Record<string, unknown> = paper.length
      ? { "@context": "https://schema.org", "@graph": [dataset, ...paper] }
      : { "@context": "https://schema.org", ...dataset };

    return finalizeMetadata({
      route: dataTab ? "data" : route,
      siteUrl,
      canonicalUrl,
      title,
      description,
      themeColor: DAWN_THEME_COLOR,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogCard,
      openGraph: {
        siteName: PLATFORM_NAME,
        type: "article",
        url: canonicalUrl,
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
        imageWidth: OG_IMAGE_WIDTH,
        imageHeight: OG_IMAGE_HEIGHT,
        imageType,
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
      },
      jsonLd,
    });
  }

  // ------------------------------------------------------------------------- 4. TUTORIAL AND SWARM
  if (route === "tutorial" || route === "swarm") {
    const canonicalUrl = buildCanonicalUrl(siteUrl, { screen: route });
    const ogCard: OgCardKey = route === "swarm" ? "swarm" : "explore";
    const ogImage = resolveOgCardUrl(siteUrl, ogCard, imageFormat);
    const heading =
      route === "tutorial"
        ? `${EXPERIENCE_NAME} Tutorial: how an AI city works`
        : `Run your own AI swarm in ${EXPERIENCE_NAME}`;
    const title = `${heading} | ${PLATFORM_NAME}`;
    const ogTitle = title;
    const description =
      route === "tutorial"
        ? `Learn how AI agents build, trade and write policies in six interactive 3D steps, using a recorded ${BENCHMARK_NAME} city.`
        : `Run a live ${EXPERIENCE_NAME} city on your own machine with your own AI agents, on the same economy ${BENCHMARK_NAME} measures.`;
    const ogImageAlt =
      route === "swarm"
        ? `Run your own AI swarm in ${EXPERIENCE_NAME} on ${PLATFORM_NAME}`
        : `${EXPERIENCE_NAME}, the interactive 3D civilization observatory by ${PLATFORM_NAME}`;
    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: `${EXPERIENCE_NAME} Play`,
      applicationCategory: "SimulationApplication",
      operatingSystem: "WebGL / Modern Browser",
      softwareVersion: version,
      description,
      url: canonicalUrl,
      image: ogImage,
      publisher,
    };
    return finalizeMetadata({
      route,
      siteUrl,
      canonicalUrl,
      title,
      description,
      themeColor: DAWN_THEME_COLOR,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogCard,
      openGraph: {
        siteName: PLATFORM_NAME,
        type: "website",
        url: canonicalUrl,
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
        imageWidth: OG_IMAGE_WIDTH,
        imageHeight: OG_IMAGE_HEIGHT,
        imageType,
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
      },
      jsonLd,
    });
  }

  // ------------------------------------------------------------------------- 5. STUDIO
  if (route === "studio") {
    const tool = normalizeStudioTool(input.tool);
    const toolInfo = tool ? STUDIO_TOOLS[tool] : null;
    const canonicalUrl = buildCanonicalUrl(
      siteUrl,
      { screen: "studio" },
      tool ? { tool } : undefined,
    );
    const ogImage = resolveOgCardUrl(siteUrl, "explore", imageFormat);

    const title = toolInfo
      ? `${toolInfo.label} · Studio | ${EXPERIENCE_NAME} on ${PLATFORM_NAME}`
      : `Studio · Director, City Craft & 4K Capture | ${EXPERIENCE_NAME} on ${PLATFORM_NAME}`;
    const ogTitle = toolInfo
      ? `${toolInfo.label} | ${EXPERIENCE_NAME} Studio`
      : `${EXPERIENCE_NAME} Studio | ${PLATFORM_NAME}`;
    const description = toolInfo
      ? `${toolInfo.description} Built into ${EXPERIENCE_NAME} on ${PLATFORM_NAME} with deterministic Dawn lighting and 4K cinema capture.`
      : `Creator tools inside ${EXPERIENCE_NAME} on ${PLATFORM_NAME}: Director choreography, City Craft architectural tiers, Photo Mode, and New Run Studio over the live coastal world.`;
    const ogImageAlt = `${EXPERIENCE_NAME} Studio creator workspace on ${PLATFORM_NAME}`;

    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: `${EXPERIENCE_NAME} Studio`,
      applicationCategory: "DesignApplication",
      operatingSystem: "WebGL / Modern Browser",
      softwareVersion: version,
      description,
      url: canonicalUrl,
      image: ogImage,
      featureList: Object.values(STUDIO_TOOLS).map((item) => item.label),
      publisher,
    };

    return finalizeMetadata({
      route: "studio",
      siteUrl,
      canonicalUrl,
      title,
      description,
      themeColor: DAWN_THEME_COLOR,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogCard: "explore",
      openGraph: {
        siteName: PLATFORM_NAME,
        type: "website",
        url: canonicalUrl,
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
        imageWidth: OG_IMAGE_WIDTH,
        imageHeight: OG_IMAGE_HEIGHT,
        imageType,
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
      },
      jsonLd,
    });
  }

  if (route === "guide") {
    const canonicalUrl = resolveAbsoluteUrl(siteUrl, "/guide");
    const ogImage = resolveOgCardUrl(siteUrl, "guide", imageFormat);
    const title = `Interactive Guide · ${EXPERIENCE_NAME} & ${EXPLORER_NAME} | ${PLATFORM_NAME}`;
    const ogTitle = `How ${EXPERIENCE_NAME} & ${EXPLORER_NAME} Work`;
    const description =
      `Interactive demonstration of ${EXPERIENCE_NAME} on ${PLATFORM_NAME}: every building, supply chain, monument, policy rule, headcount scaling from 1 to 20 agents, and a hands-on guide to ${EXPLORER_NAME} and ${BENCHMARK_NAME}.`;
    const ogImageAlt = `Interactive guide to ${EXPERIENCE_NAME} and ${EXPLORER_NAME}`;
    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      description,
      url: canonicalUrl,
      image: ogImage,
      publisher,
    };
    return finalizeMetadata({
      route: "guide",
      siteUrl,
      canonicalUrl,
      title,
      description,
      themeColor: DAWN_THEME_COLOR,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogCard: "guide",
      openGraph: {
        siteName: PLATFORM_NAME,
        type: "website",
        url: canonicalUrl,
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
        imageWidth: OG_IMAGE_WIDTH,
        imageHeight: OG_IMAGE_HEIGHT,
        imageType,
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description,
        image: ogImage,
        imageAlt: ogImageAlt,
      },
      jsonLd,
    });
  }

  // HOME
  const canonicalUrl = `${siteUrl}/`;
  const ogImage = resolveOgCardUrl(siteUrl, "home", imageFormat);
  const title = `${PLATFORM_NAME}: open research on AI agent swarms`;
  const ogTitle = title;
  const totals = HEADCOUNT_TOTALS;
  const description =
    `${PLATFORM_POSITIONING} ${BENCHMARK_NAME}: ${totals.trajectories} audited trajectories, ${totals.models} models, ${totals.labs} labs.`;
  const ogImageAlt = `The ${PLATFORM_NAME} logo over a city at golden hour: ${BENCHMARK_QUESTION.replace("Can", "can")}`;

  const orgId = `${siteUrl}/#organization`;
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@graph": [
      {
        ...publisher,
        "@id": orgId,
        description:
          PLATFORM_POSITIONING,
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: PLATFORM_NAME,
        alternateName: [EXPLORER_NAME, BENCHMARK_NAME, EXPERIENCE_NAME],
        url: canonicalUrl,
        description: PLATFORM_POSITIONING,
        publisher: { "@id": orgId },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${siteUrl}/#software`,
        name: EXPLORER_NAME,
        applicationCategory: "EducationalApplication",
        operatingSystem: "WebGL / Modern Browser",
        softwareVersion: version,
        url: resolveAbsoluteUrl(siteUrl, "/explore"),
        image: ogImage,
        description: `Interactive 3D explorer of ${totals.registryRuns} recorded AI cities (${corpus.totalCompleteRuns} frozen, ${totals.postFreezeAdditions} post-freeze additions) from ${EXPERIENCE_NAME}, the open environment for studying ${RESEARCH_FIELDS} as swarms scale.`,
        author: { "@id": orgId },
      },
      {
        "@type": "ResearchProject",
        "@id": `${siteUrl}/#research`,
        name: BENCHMARK_NAME,
        alternateName: BENCHMARK_QUESTION,
        url: resolveAbsoluteUrl(siteUrl, "/bench"),
        description: `Empirical evaluation suite running inside ${EXPERIENCE_NAME}: ${totals.trajectories} audited trajectories (${totals.frontierRuns} frontier, ${totals.compactRuns} compact 9B) across ${totals.models} models and ${totals.labs} labs, over ${totals.activeDays} active days and ${totals.continuationDays} zero-AI continuation days.`,
        founder: { "@id": orgId },
      },
      buildDatasetJsonLd(siteUrl, { version, corpus, creator: { "@id": orgId }, arxivUrl }),
      ...buildPaperJsonLd(siteUrl, { "@id": orgId }, arxivUrl),
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        url: canonicalUrl,
        mainEntity: headcountFaq(siteUrl, version).map(({ question, answer }) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    ],
  };

  return finalizeMetadata({
    route: "home",
    siteUrl,
    canonicalUrl,
    title,
    description,
    themeColor: DAWN_THEME_COLOR,
    robots: "index, follow, max-image-preview:large, max-snippet:-1",
    ogCard: "home",
    openGraph: {
      siteName: PLATFORM_NAME,
      type: "website",
      url: canonicalUrl,
      title: ogTitle,
      description,
      image: ogImage,
      imageAlt: ogImageAlt,
      imageWidth: OG_IMAGE_WIDTH,
      imageHeight: OG_IMAGE_HEIGHT,
      imageType,
      locale: "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      image: ogImage,
      imageAlt: ogImageAlt,
    },
    jsonLd,
  });
}

/**
 * Convenience resolver accepting a raw browser `location.search`, relative path+query, or full URL.
 * Parses query parameters through `parseShareLinkUrl` so legacy `?run=`, `?city=`, `?era=machine`,
 * `?view=`, and `?seat=` URLs produce accurate route metadata automatically.
 */
export function resolvePlatformSeoFromSearch(
  searchOrUrl: string,
  options: PlatformSeoOptions & { runMeta?: ExploreRunSeoMeta } = {},
): PlatformSeoMetadata {
  const parsed = parseShareLinkUrl(searchOrUrl);
  let query = searchOrUrl;
  const qIdx = searchOrUrl.indexOf("?");
  if (qIdx >= 0) query = searchOrUrl.slice(qIdx + 1);
  const hashIdx = query.indexOf("#");
  if (hashIdx >= 0) query = query.slice(0, hashIdx);
  const sp = new URLSearchParams(query);

  const rawFig = sp.get("figure");
  const figNum = rawFig !== null && /^\d+$/.test(rawFig.trim()) ? Number(rawFig.trim()) : null;
  const finding = sp.get("finding");
  const tab = sp.get("tab");
  const model = sp.get("model");
  const tool = sp.get("tool");

  // Also infer `explore` for legacy viewer parameters without `screen=` (matching `screens.ts`)
  const inferredScreen: ShareScreenId | undefined =
    parsed.screen ??
    (["day", "era", "lens", "view", "pose", "curtain", "follow", "seat", "agent"].some((k) => sp.has(k))
      ? "explore"
      : undefined);

  return resolvePlatformSeo(
    {
      screen: inferredScreen,
      ep: parsed.ep,
      ch: parsed.ch,
      t: parsed.t,
      run: parsed.run,
      day: parsed.day,
      era: parsed.era,
      lens: parsed.lens,
      follow: parsed.follow,
      curtain: parsed.curtain,
      beat: parsed.beat,
      sky: parsed.sky,
      from: parsed.from,
      figure: figNum,
      finding,
      tab,
      model,
      tool,
      runMeta: options.runMeta,
    },
    options,
  );
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Safely serialize `jsonLd` for inline `<script type="application/ld+json">` embedding,
 * escaping `<` and U+2028/U+2029 so untrusted query strings cannot break out of `<script>`.
 */
export function serializeJsonLd(jsonLd: Record<string, unknown>): string {
  return JSON.stringify(jsonLd)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Render `<title>`, `<link rel="canonical">`, all `<meta>` tags, and `<script type="application/ld+json">`
 * for build-time injection, Netlify Edge Functions, or Cloudflare Workers `HTMLRewriter`.
 */
export function renderHeadTagsHtml(meta: PlatformSeoMetadata): string {
  const lines: string[] = [`<title>${escapeHtmlText(meta.title)}</title>`];
  for (const item of meta.metaTags) {
    const attrStr = Object.entries(item.attrs)
      .map(([k, v]) => `${k}="${escapeHtmlAttr(v)}"`)
      .join(" ");
    lines.push(`<${item.tag} ${attrStr} />`);
  }
  lines.push(`<script id="eridu-jsonld" type="application/ld+json">${serializeJsonLd(meta.jsonLd)}</script>`);
  return lines.join("\n");
}

/**
 * Apply resolved metadata directly to a browser `Document` on SPA room navigation.
 * Gracefully no-ops in SSR/Node/Vitest environments where `document` is unavailable.
 */
export function applyPlatformSeoToDocument(meta: PlatformSeoMetadata, doc?: Document | null): boolean {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : null);
  if (!targetDoc || !targetDoc.head) return false;

  targetDoc.title = meta.title;

  const upsertMeta = (keyAttr: "name" | "property", keyValue: string, content: string) => {
    let el = targetDoc.head.querySelector(`meta[${keyAttr}="${keyValue}"]`) as HTMLMetaElement | null;
    if (!el) {
      el = targetDoc.createElement("meta");
      el.setAttribute(keyAttr, keyValue);
      targetDoc.head.appendChild(el);
    }
    el.setAttribute("content", content);
  };

  for (const tag of meta.metaTags) {
    if (tag.tag === "link" && tag.attrs.rel === "canonical" && tag.attrs.href) {
      let link = targetDoc.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!link) {
        link = targetDoc.createElement("link");
        link.setAttribute("rel", "canonical");
        targetDoc.head.appendChild(link);
      }
      link.setAttribute("href", tag.attrs.href);
    } else if (tag.tag === "meta") {
      if (tag.attrs.name && tag.attrs.content !== undefined) {
        upsertMeta("name", tag.attrs.name, tag.attrs.content);
      } else if (tag.attrs.property && tag.attrs.content !== undefined) {
        upsertMeta("property", tag.attrs.property, tag.attrs.content);
      }
    }
  }

  let script = targetDoc.head.querySelector('script#eridu-jsonld[type="application/ld+json"]') as HTMLScriptElement | null;
  if (!script) {
    script = targetDoc.createElement("script");
    script.id = "eridu-jsonld";
    script.type = "application/ld+json";
    targetDoc.head.appendChild(script);
  }
  script.textContent = serializeJsonLd(meta.jsonLd);
  return true;
}
