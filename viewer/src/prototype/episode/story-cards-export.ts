/**
 * Project ERiDU — Deterministic Shareable Moment & Citation Card Renderer (Sprint 7 v12.3.0)
 *
 * Pure ES2022 module (zero Node imports, zero network requests) generating archival-grade
 * SVG and client-side Canvas PNG citation cards (`16:9` widescreen & `1:1` social square)
 * in Archival Parchment (`#f5efe3`) or Nocturnal Folio (`#121826`) with Dawn Orange (`#f08a45`).
 *
 * Every card carries:
 * - Exact run ID, day, model/lab provenance, and optional Day 100 -> 400 Act II multiple
 * - Explicit Act II Day 100 record-scope honesty badge whenever `day > 100` (or `era === "act2"`)
 * - Verbatim quote with agent house color dot + display name (resolving `{Agent-N}` tokens)
 * - Canonical `share-link.ts` URL footer
 */

import { buildShareLinkUrl, type ShareLinkState } from "../share-link";
import type { EpisodeChapter, EpisodeManifestV1 } from "./episode-manifest";
import { resolveEpisodeAgent, tokenizeCaptionText } from "./episode-player";

export type StoryCardAspect = "16:9" | "1:1";
export type StoryCardTheme = "parchment" | "nocturnal";

export interface StoryCardDimensions {
  width: number;
  height: number;
  label: string;
  fileTag: string;
}

export interface StoryCardPalette {
  id: StoryCardTheme;
  label: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  hairline: string;
  hairlineStrong: string;
  dawnOrange: string;
  dawnInk: string;
  lapis: string;
  vermilion: string;
  vermilionSoft: string;
}

export interface StoryCardQuote {
  text: string;
  seat?: string;
  displayName?: string;
  colorHex?: string;
  day?: number;
}

export interface StoryCardStat {
  label: string;
  value: string;
}

export interface StoryCardMomentInput {
  title: string;
  subtitle?: string;
  runId: string;
  modelDisplay?: string;
  labName?: string;
  day: number;
  era?: "act1" | "act2";
  lens?: string;
  act2Multiple?: number | null;
  day100Score?: number | null;
  day400Score?: number | null;
  quote?: StoryCardQuote | null;
  evidenceHighlights?: readonly StoryCardStat[];
  episodeNumber?: number | null;
  chapterIndex?: number | null;
  timeSec?: number | null;
  followSeat?: string | null;
  curtain?: string | null;
  sky?: string | null;
  baseUrl?: string;
  /** Optional captured live 3D WebGL frame (`data:image/...`) embedded into SVG & PNG exports. */
  frameImageDataUrl?: string | null;
}

export interface StoryCardRenderOptions {
  aspect: StoryCardAspect;
  theme: StoryCardTheme;
}

export interface StoryCardExportResult {
  svg: string;
  blob: Blob;
  filename: string;
  shareUrl: string;
  width: number;
  height: number;
}

export const STORY_CARD_DIMENSIONS: Readonly<Record<StoryCardAspect, StoryCardDimensions>> = {
  "16:9": { width: 1600, height: 900, label: "16:9 Widescreen", fileTag: "16x9" },
  "1:1": { width: 1080, height: 1080, label: "1:1 Square", fileTag: "1x1" },
};

export const STORY_CARD_PALETTES: Readonly<Record<StoryCardTheme, StoryCardPalette>> = {
  parchment: {
    id: "parchment",
    label: "Archival Parchment",
    bg: "#f5efe3",
    surface: "#faf6ee",
    ink: "#1e1914",
    muted: "#5f564c",
    hairline: "rgba(30, 25, 20, 0.14)",
    hairlineStrong: "rgba(30, 25, 20, 0.28)",
    dawnOrange: "#f08a45",
    dawnInk: "#a34a17",
    lapis: "#24476e",
    vermilion: "#994226",
    vermilionSoft: "rgba(153, 66, 38, 0.10)",
  },
  nocturnal: {
    id: "nocturnal",
    label: "Nocturnal Folio",
    bg: "#121826",
    surface: "#182033",
    ink: "#f3ede6",
    muted: "#aeb5c4",
    hairline: "rgba(243, 237, 230, 0.14)",
    hairlineStrong: "rgba(243, 237, 230, 0.28)",
    dawnOrange: "#f08a45",
    dawnInk: "#ffb46b",
    lapis: "#7ea6cf",
    vermilion: "#d47652",
    vermilionSoft: "rgba(212, 118, 82, 0.15)",
  },
};

/** Plain-language Act II honesty badge shown on every card with `day > 100` (Blueprint §0, §2.2, §8.2). */
export const ACT2_HONESTY_BADGE_TEXT =
  "Act II · City as built Day 100 · Days 101–400 record score only";

const DEFAULT_BASE_URL = "https://openeridu.org/";
const FONT_SERIF = "'Newsreader', Georgia, 'Times New Roman', serif";
const FONT_SANS = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Consolas, monospace";

/** Escape XML special characters so arbitrary archive text/quotes render safely in SVG. */
export function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Format large integer scores cleanly with tabular US separators. */
export function formatCardScore(score: number): string {
  if (!Number.isFinite(score)) return "—";
  return Math.round(score).toLocaleString("en-US");
}

/** Format an Act II Day 100 -> 400 score multiple (e.g. `77.07×`). */
export function formatCardMultiple(mult: number): string {
  if (!Number.isFinite(mult) || mult <= 0) return "—";
  return mult >= 100 ? `${mult.toFixed(1)}×` : `${mult.toFixed(2)}×`;
}

/** Normalize any Dawn atmosphere preset id (keeping legacy aliases mapped cleanly to Dawn). */
function normalizeCardSky(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "synthwave_dusk" || s === "cyber_dusk") return "synthwave_dawn";
  if (s === "dawn_eridu") return "dawn_rise";
  if (s === "golden_hour") return "golden_harbor";
  if (s === "mediterranean") return "mediterranean_noon";
  return s;
}

/** Resolve any `{Agent-N}` tokens inside copy to live house display names. */
export function resolveCaptionTokensToPlainText(text: string): string {
  return tokenizeCaptionText(text)
    .map((seg) => (seg.kind === "text" ? seg.text : resolveEpisodeAgent(seg.seat).displayName))
    .join("");
}

/** Deterministic word wrapper clamping to `maxLines` with clean ellipsis only if exceeded. */
export function wrapSvgText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = String(text || "").trim().replace(/\s+/g, " ");
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let cur = "";

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxCharsPerLine) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(" ");
        if (rest.length <= maxCharsPerLine) {
          lines.push(rest);
        } else {
          const clipped = rest.slice(0, Math.max(1, maxCharsPerLine - 1)).replace(/\s+\S*$/, "").trim();
          lines.push(`${clipped || rest.slice(0, maxCharsPerLine - 1)}…`);
        }
        return lines;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

/** True whenever the moment sits in Act II (`day > 100` or `era === "act2"`). */
export function isAct2Moment(moment: Pick<StoryCardMomentInput, "day" | "era">): boolean {
  return moment.era === "act2" || (Number.isFinite(moment.day) && moment.day > 100);
}

/**
 * Build the canonical `share-link.ts` URL embedded in the citation card footer.
 */
export function resolveStoryCardShareUrl(moment: StoryCardMomentInput): string {
  const base = moment.baseUrl?.trim() || DEFAULT_BASE_URL;
  const act2 = isAct2Moment(moment);
  const state: ShareLinkState = {
    screen: "explore",
    run: moment.runId,
    day: Math.max(1, Math.round(moment.day)),
    era: act2 ? "act2" : "act1",
    ...(moment.lens ? { lens: moment.lens } : {}),
    ...(moment.sky ? { sky: normalizeCardSky(moment.sky) } : {}),
    ...(moment.followSeat ? { follow: moment.followSeat } : {}),
    ...(moment.curtain ? { curtain: moment.curtain } : {}),
    ...(moment.episodeNumber ? { ep: moment.episodeNumber } : {}),
    ...(moment.chapterIndex ? { ch: moment.chapterIndex } : {}),
    ...(typeof moment.timeSec === "number" && moment.timeSec >= 0 ? { t: moment.timeSec } : {}),
  };
  return buildShareLinkUrl(base, state);
}

/** Derive a deterministic, filesystem-safe download filename for a story card export. */
export function buildStoryCardFilename(
  moment: StoryCardMomentInput,
  options: StoryCardRenderOptions,
  ext: "svg" | "png",
): string {
  const safeRun = (moment.runId || "eridu-city")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const dayNum = Math.max(1, Math.round(moment.day));
  const dimTag = STORY_CARD_DIMENSIONS[options.aspect].fileTag;
  const chTag = moment.chapterIndex ? `-ch${moment.chapterIndex}` : "";
  return `eridu-${safeRun}-d${dayNum}${chTag}-${dimTag}-${options.theme}.${ext}`;
}

/** Extract numeric multiple like `(77.07×)` or `(189.33x)` from verified evidence strings when not explicitly supplied. */
function extractEvidenceMultiple(chapter: EpisodeChapter): number | null {
  for (const ev of chapter.evidence) {
    const m = /\((\d+(?:\.\d+)?)\s*[×x]\)/i.exec(ev.value);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0) return val;
    }
  }
  return null;
}

/**
 * Build a grounded `StoryCardMomentInput` directly from any chapter of an `EpisodeManifestV1`
 * (`ep1.json`, `ep2.json`, `ep3.json`).
 */
export function storyCardFromEpisodeChapter(
  manifest: EpisodeManifestV1,
  chapterIndex: number,
  opts?: {
    baseUrl?: string;
    act2Multiple?: number | null;
    day100Score?: number | null;
    day400Score?: number | null;
  },
): StoryCardMomentInput {
  const chapter =
    manifest.chapters.find((c) => c.index === chapterIndex) ??
    manifest.chapters[0]!;

  const quoteCap = chapter.captions.find((c) => Boolean(c.quote)) ?? null;
  const fallbackCap = chapter.captions[0] ?? null;

  let quote: StoryCardQuote | null = null;
  if (quoteCap?.quote) {
    const agent = resolveEpisodeAgent(quoteCap.quote.seat);
    quote = {
      text: resolveCaptionTokensToPlainText(quoteCap.text),
      seat: quoteCap.quote.seat,
      displayName: agent.displayName,
      colorHex: agent.colorHex,
      day: quoteCap.quote.day,
    };
  } else if (fallbackCap) {
    quote = {
      text: resolveCaptionTokensToPlainText(fallbackCap.text),
      day: chapter.stepInside.day,
    };
  }

  const atmId =
    typeof chapter.atmosphere === "string" ? chapter.atmosphere : chapter.atmosphere.from;
  const curtainToken = chapter.curtain
    ? `${chapter.curtain.right}:${chapter.curtain.ratio}`
    : chapter.stepInside.curtain
      ? `${chapter.stepInside.curtain.right}:${chapter.stepInside.curtain.ratio}`
      : null;

  const act2Multiple =
    opts?.act2Multiple !== undefined
      ? opts.act2Multiple
      : chapter.act === 2
        ? extractEvidenceMultiple(chapter)
        : null;

  const evidenceHighlights: StoryCardStat[] = chapter.evidence
    .filter((ev) => !/city shown as built on day 100/i.test(ev.value))
    .slice(0, 3)
    .map((ev) => ({
      label: ev.label,
      value: ev.value,
    }));

  return {
    title: `Chapter ${chapter.index} · ${chapter.title}`,
    subtitle: `Episode ${manifest.number} · ${manifest.title}`,
    runId: manifest.runId,
    modelDisplay: manifest.model.display,
    labName: manifest.model.lab,
    day: chapter.stepInside.day,
    era: chapter.act === 2 ? "act2" : "act1",
    lens: chapter.stepInside.lens,
    act2Multiple,
    day100Score: opts?.day100Score ?? null,
    day400Score: opts?.day400Score ?? null,
    quote,
    evidenceHighlights,
    episodeNumber: manifest.number,
    chapterIndex: chapter.index,
    followSeat: chapter.stepInside.seat ?? null,
    curtain: curtainToken,
    sky: normalizeCardSky(atmId),
    baseUrl: opts?.baseUrl,
  };
}

/** Compact inline rising Dawn sun emblem for the card header (strictly Dawn Orange gradient). */
function renderCardSunSvg(x: number, y: number, size: number, idPrefix: string, inkColor: string): string {
  const s = size / 24;
  return `<g transform="translate(${x} ${y}) scale(${s.toFixed(4)})">
    <defs>
      <radialGradient id="${idPrefix}-sun" cx="50%" cy="46%" r="56%">
        <stop offset="0%" stop-color="#ffd9a3" />
        <stop offset="56%" stop-color="#f39a4e" />
        <stop offset="100%" stop-color="#e0703a" />
      </radialGradient>
      <clipPath id="${idPrefix}-horizon">
        <rect x="0" y="0" width="24" height="16.5" />
      </clipPath>
    </defs>
    <g clip-path="url(#${idPrefix}-horizon)">
      <circle cx="12" cy="15.5" r="5.4" fill="url(#${idPrefix}-sun)" />
      <g stroke="#f08a45" stroke-width="1.4" stroke-linecap="round">
        <path d="M12 4.2v2.4" />
        <path d="M6.4 7.6 8 9.2" />
        <path d="M17.6 7.6 16 9.2" />
        <path d="M3.6 13.2h2.2" />
        <path d="M18.2 13.2h2.2" />
      </g>
    </g>
    <path d="M2.5 16.5h19" stroke="${inkColor}" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round" />
  </g>`;
}

/**
 * Render a deterministic, self-contained archival SVG citation card (`16:9` or `1:1`).
 * Contains zero external network URLs, zero coral, and canonical Open Eridu / Dawn naming.
 */
export function renderStoryCardSvg(
  moment: StoryCardMomentInput,
  options: StoryCardRenderOptions,
): string {
  const dim = STORY_CARD_DIMENSIONS[options.aspect];
  const pal = STORY_CARD_PALETTES[options.theme];
  const shareUrl = resolveStoryCardShareUrl(moment);
  const act2 = isAct2Moment(moment);
  const isWide = options.aspect === "16:9";

  const padX = isWide ? 76 : 64;
  const padTop = isWide ? 60 : 60;
  const contentW = dim.width - padX * 2;
  const idPrefix = `sc-${options.theme}-${dim.fileTag}`;

  // Build top-right Day & Act provenance stamp
  const dayNum = Math.max(1, Math.round(moment.day));
  const dayLabel = act2 ? `Act II · Day ${dayNum}` : `Act I · Day ${dayNum}`;
  const modelLine = [moment.modelDisplay, moment.labName].filter(Boolean).join(" · ");

  // Title wrapping
  const titleMaxChars = isWide ? 44 : 30;
  const titleLines = wrapSvgText(moment.title, titleMaxChars, 2);
  const titleFontSize = isWide ? 52 : 44;
  const titleLineH = isWide ? 62 : 52;

  let cursorY = padTop;

  // Header brand + run/day stamp
  const headerSvg: string[] = [];
  headerSvg.push(renderCardSunSvg(padX, cursorY - 4, 28, idPrefix, pal.ink));
  headerSvg.push(
    `<text x="${padX + 38}" y="${cursorY + 18}" font-family="${FONT_SERIF}" font-size="22" font-weight="500" fill="${pal.ink}">Open Eridu</text>`,
  );
  headerSvg.push(
    `<text x="${padX + 162}" y="${cursorY + 17}" font-family="${FONT_MONO}" font-size="14" fill="${pal.muted}">· Project ERiDU</text>`,
  );

  // Right-aligned Run ID + Day stamp
  headerSvg.push(
    `<text x="${dim.width - padX}" y="${cursorY + 14}" text-anchor="end" font-family="${FONT_MONO}" font-size="15" font-weight="500" fill="${act2 ? pal.vermilion : pal.dawnInk}">${escapeXml(dayLabel)}</text>`,
  );
  headerSvg.push(
    `<text x="${dim.width - padX}" y="${cursorY + 34}" text-anchor="end" font-family="${FONT_MONO}" font-size="13" fill="${pal.muted}">${escapeXml(moment.runId)}${modelLine ? ` · ${escapeXml(modelLine)}` : ""}</text>`,
  );

  cursorY += 54;

  // Dawn Orange architectural horizon rule (2px)
  const ruleSvg = `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="2" fill="${pal.dawnOrange}" />`;
  cursorY += isWide ? 36 : 34;

  // Subtitle (Episode name)
  const bodySvg: string[] = [];
  if (moment.subtitle) {
    bodySvg.push(
      `<text x="${padX}" y="${cursorY}" font-family="${FONT_MONO}" font-size="15" fill="${pal.muted}">${escapeXml(moment.subtitle)}</text>`,
    );
    cursorY += isWide ? 46 : 42;
  } else {
    cursorY += 16;
  }

  // Main Title (Newsreader serif)
  for (const ln of titleLines) {
    bodySvg.push(
      `<text x="${padX}" y="${cursorY}" font-family="${FONT_SERIF}" font-size="${titleFontSize}" font-weight="500" letter-spacing="-0.015em" fill="${pal.ink}">${escapeXml(ln)}</text>`,
    );
    cursorY += titleLineH;
  }

  // Act II Day 100 Honesty Badge (strictly rendered whenever day > 100 or era === "act2")
  if (act2) {
    const badgeH = 34;
    const badgeY = cursorY - 6;
    const badgeText = ACT2_HONESTY_BADGE_TEXT;
    const badgeW = Math.min(contentW, isWide ? 600 : contentW);
    bodySvg.push(
      `<g data-act2-honesty="true">` +
        `<rect x="${padX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="3" fill="${pal.vermilionSoft}" stroke="${pal.vermilion}" stroke-width="1" />` +
        `<text x="${padX + 14}" y="${badgeY + 22}" font-family="${FONT_MONO}" font-size="13" font-weight="500" fill="${pal.vermilion}">${escapeXml(badgeText)}</text>` +
      `</g>`,
    );
    cursorY += badgeH + (isWide ? 24 : 26);
  } else {
    cursorY += isWide ? 14 : 18;
  }

  // Optional captured live 3D WebGL hero frame embedded as <image> (both SVG & PNG export)
  const hasFrameImage = Boolean(
    moment.frameImageDataUrl && /^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(moment.frameImageDataUrl.trim()),
  );
  if (hasFrameImage) {
    const imgH = isWide ? 286 : 360;
    const clipId = `${idPrefix}-frame-clip`;
    bodySvg.push(
      `<defs><clipPath id="${clipId}"><rect x="${padX}" y="${cursorY}" width="${contentW}" height="${imgH}" rx="4" /></clipPath></defs>` +
        `<image href="${escapeXml(moment.frameImageDataUrl!.trim())}" x="${padX}" y="${cursorY}" width="${contentW}" height="${imgH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" data-live-frame="true" />` +
        `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="${imgH}" rx="4" fill="none" stroke="${pal.hairlineStrong}" stroke-width="1" />`,
    );
    cursorY += imgH + (isWide ? 20 : 22);
  }

  // Metric Strip (Day 100 -> 400 multiple, scores, or lens/run metadata)
  const metrics: StoryCardStat[] = [];
  if (typeof moment.act2Multiple === "number" && Number.isFinite(moment.act2Multiple) && moment.act2Multiple > 0) {
    metrics.push({ label: "Day 100 → 400 multiple", value: formatCardMultiple(moment.act2Multiple) });
  }
  if (typeof moment.day100Score === "number" && Number.isFinite(moment.day100Score)) {
    metrics.push({ label: "Day 100 score", value: formatCardScore(moment.day100Score) });
  }
  if (typeof moment.day400Score === "number" && Number.isFinite(moment.day400Score)) {
    metrics.push({ label: "Day 400 score", value: formatCardScore(moment.day400Score) });
  }
  if (metrics.length === 0) {
    metrics.push({ label: "Archive run", value: moment.runId });
    metrics.push({ label: "Recorded day", value: `Day ${dayNum}` });
    if (moment.lens) {
      const capLens = moment.lens.charAt(0).toUpperCase() + moment.lens.slice(1);
      metrics.push({ label: "Observatory lens", value: capLens });
    }
  }

  const metricBoxH = hasFrameImage ? (isWide ? 68 : 74) : isWide ? 82 : 86;
  const metricGap = 14;
  const metricCount = Math.min(3, metrics.length);
  const metricW = Math.floor((contentW - metricGap * (metricCount - 1)) / metricCount);

  for (let i = 0; i < metricCount; i++) {
    const m = metrics[i]!;
    const mx = padX + i * (metricW + metricGap);
    const isHighlight = i === 0 && typeof moment.act2Multiple === "number" && moment.act2Multiple > 0;
    bodySvg.push(
      `<g>` +
        `<rect x="${mx}" y="${cursorY}" width="${metricW}" height="${metricBoxH}" rx="4" fill="${pal.surface}" stroke="${isHighlight ? pal.dawnOrange : pal.hairline}" stroke-width="1" />` +
        `<text x="${mx + 16}" y="${cursorY + (hasFrameImage ? 22 : 26)}" font-family="${FONT_SANS}" font-size="13" font-weight="500" fill="${pal.muted}">${escapeXml(m.label)}</text>` +
        `<text x="${mx + 16}" y="${cursorY + (hasFrameImage ? 50 : 60)}" font-family="${FONT_MONO}" font-size="${hasFrameImage ? (isWide ? 22 : 20) : isWide ? 26 : 23}" font-weight="600" fill="${isHighlight ? pal.dawnInk : pal.ink}">${escapeXml(m.value)}</text>` +
      `</g>`,
    );
  }
  cursorY += metricBoxH + (hasFrameImage ? 16 : isWide ? 28 : 30);

  // Verbatim Quote Card (with optional agent house color dot + display name + day)
  const footerH = 84;
  const footerY = dim.height - footerH;
  if (moment.quote && moment.quote.text.trim() && cursorY + 90 < footerY) {
    const qMaxChars = isWide ? 74 : 46;
    const qLines = wrapSvgText(moment.quote.text, qMaxChars, hasFrameImage ? 2 : isWide ? 3 : 4);
    const qFontSize = hasFrameImage ? 22 : isWide ? 26 : 24;
    const qLineH = hasFrameImage ? 30 : isWide ? 36 : 34;
    const hasAttribution = Boolean(moment.quote.displayName || moment.quote.seat);
    const qPadY = hasFrameImage ? 14 : 22;
    const qBoxH = qPadY * 2 + qLines.length * qLineH + (hasAttribution ? 26 : 0);

    if (cursorY + qBoxH <= footerY - 12) {
      bodySvg.push(
        `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="${qBoxH}" rx="4" fill="${pal.surface}" stroke="${pal.hairline}" stroke-width="1" />` +
          `<rect x="${padX}" y="${cursorY}" width="3" height="${qBoxH}" rx="1.5" fill="${moment.quote.colorHex || pal.dawnOrange}" />`,
      );

      let qy = cursorY + qPadY + 6;
      if (hasAttribution) {
        const dotColor = moment.quote.colorHex || pal.dawnOrange;
        const authorName = moment.quote.displayName || moment.quote.seat || "";
        const authorMeta = moment.quote.day ? `${authorName} · Day ${moment.quote.day}` : authorName;
        bodySvg.push(
          `<circle cx="${padX + 26}" cy="${qy + 4}" r="5.5" fill="${dotColor}" />` +
            `<text x="${padX + 40}" y="${qy + 9}" font-family="${FONT_SANS}" font-size="14" font-weight="600" fill="${pal.muted}">${escapeXml(authorMeta)}</text>`,
        );
        qy += 28;
      }

      for (let i = 0; i < qLines.length; i++) {
        const prefix = i === 0 ? "“" : "";
        const suffix = i === qLines.length - 1 ? "”" : "";
        bodySvg.push(
          `<text x="${padX + 24}" y="${qy + 16}" font-family="${FONT_SERIF}" font-size="${qFontSize}" font-style="italic" fill="${pal.ink}">${escapeXml(`${prefix}${qLines[i]!}${suffix}`)}</text>`,
        );
        qy += qLineH;
      }

      cursorY += qBoxH + (isWide ? 16 : 20);
    }
  }

  // Evidence highlights (if space remains above footer)
  const remainingH = footerY - cursorY - 16;

  if (moment.evidenceHighlights && moment.evidenceHighlights.length > 0 && remainingH >= 48) {
    const maxChips = isWide ? 2 : 3;
    const chips = moment.evidenceHighlights.slice(0, maxChips);
    const chipH = 38;
    const chipGap = 10;
    for (let i = 0; i < chips.length; i++) {
      if (cursorY + chipH > footerY - 12) break;
      const c = chips[i]!;
      const combined = `${c.label} · ${c.value}`;
      const maxLen = isWide ? 102 : 64;
      const display = combined.length > maxLen ? `${combined.slice(0, maxLen - 1)}…` : combined;
      bodySvg.push(
        `<rect x="${padX}" y="${cursorY}" width="${contentW}" height="${chipH}" rx="3" fill="${pal.surface}" stroke="${pal.hairline}" stroke-width="1" />` +
          `<text x="${padX + 14}" y="${cursorY + 24}" font-family="${FONT_MONO}" font-size="13.5" fill="${pal.ink}">${escapeXml(display)}</text>`,
      );
      cursorY += chipH + chipGap;
    }
  }

  // Canonical share-link.ts URL Footer
  const urlMaxChars = isWide ? 98 : 62;
  const displayUrl =
    shareUrl.length > urlMaxChars ? `${shareUrl.slice(0, urlMaxChars - 1)}…` : shareUrl;

  const footerSvg = [
    `<line x1="${padX}" y1="${footerY}" x2="${dim.width - padX}" y2="${footerY}" stroke="${pal.hairline}" stroke-width="1" />`,
    `<text x="${padX}" y="${footerY + 34}" font-family="${FONT_MONO}" font-size="13.5" fill="${pal.lapis}" data-share-url="${escapeXml(shareUrl)}">${escapeXml(displayUrl)}</text>`,
    `<text x="${dim.width - padX}" y="${footerY + 34}" text-anchor="end" font-family="${FONT_MONO}" font-size="12.5" fill="${pal.muted}">Verified archive citation</text>`,
  ];

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dim.width}" height="${dim.height}" viewBox="0 0 ${dim.width} ${dim.height}" role="img" aria-label="${escapeXml(`${moment.title} — ${moment.runId}, Day ${dayNum}`)}">`,
    `  <rect x="0" y="0" width="${dim.width}" height="${dim.height}" fill="${pal.bg}" />`,
    `  <rect x="20" y="20" width="${dim.width - 40}" height="${dim.height - 40}" rx="6" fill="none" stroke="${pal.hairline}" stroke-width="1" />`,
    `  ${headerSvg.join("\n  ")}`,
    `  ${ruleSvg}`,
    `  ${bodySvg.join("\n  ")}`,
    `  ${footerSvg.join("\n  ")}`,
    `</svg>`,
  ].join("\n");
}

/**
 * Rasterize a self-contained SVG citation card into a client-side PNG `Blob` via HTML5 Canvas.
 */
export async function svgToPngBlob(svg: string, width: number, height: number): Promise<Blob> {
  if (typeof document === "undefined" || typeof Image === "undefined" || typeof URL === "undefined") {
    throw new Error("PNG export requires a browser canvas environment.");
  }

  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode story card SVG into an image."));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not acquire 2D canvas context for PNG export.");
    }
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), "image/png");
    });
    if (!pngBlob) {
      throw new Error("Canvas PNG encoding returned null.");
    }
    return pngBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Export a citation card as a deterministic PNG `Blob` + metadata. */
export async function exportStoryCardPng(
  moment: StoryCardMomentInput,
  options: StoryCardRenderOptions,
): Promise<StoryCardExportResult> {
  const dim = STORY_CARD_DIMENSIONS[options.aspect];
  const svg = renderStoryCardSvg(moment, options);
  const blob = await svgToPngBlob(svg, dim.width, dim.height);
  return {
    svg,
    blob,
    filename: buildStoryCardFilename(moment, options, "png"),
    shareUrl: resolveStoryCardShareUrl(moment),
    width: dim.width,
    height: dim.height,
  };
}

/** Trigger a browser file download for a `Blob` (no-op in non-DOM environments). */
export function triggerClientDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.style.display = "none";
  document.body?.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}
