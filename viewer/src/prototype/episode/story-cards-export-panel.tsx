/**
 * Project ERiDU — Studio Shareable Moment & Citation Card Panel (Sprint 7 v12.3.0)
 *
 * Interactive Studio panel for previewing and exporting deterministic `16:9` widescreen
 * and `1:1` social square citation cards in Archival Parchment (`#f5efe3`) or Nocturnal
 * Folio (`#121826`) as client-side PNG or standalone SVG, with canonical `share-link.ts`
 * citation URLs and mandatory Act II Day 100 honesty badges whenever `day > 100`.
 */

import type { JSX } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { EpisodeManifestV1 } from "./episode-manifest";
import {
  ACT2_HONESTY_BADGE_TEXT,
  buildStoryCardFilename,
  exportStoryCardPng,
  isAct2Moment,
  renderStoryCardSvg,
  resolveStoryCardShareUrl,
  STORY_CARD_DIMENSIONS,
  STORY_CARD_PALETTES,
  storyCardFromEpisodeChapter,
  triggerClientDownload,
  type StoryCardAspect,
  type StoryCardExportResult,
  type StoryCardMomentInput,
  type StoryCardTheme,
} from "./story-cards-export";
import "./story-cards-export.css";

export interface StoryCardsExportProps {
  /** Direct archived moment input (takes precedence if `manifest` is omitted). */
  moment?: StoryCardMomentInput;
  /** Optional inherited live Studio shot context (enables "Live shot" vs "Episode" mode). */
  shotMoment?: StoryCardMomentInput | null;
  /** Optional live 3D WebGL frame capture callback (`scene.captureDataUrl()`). */
  captureFrame?: () => string | null;
  /** Optional episode manifest (`ep1.json`, `ep2.json`, `ep3.json`) enabling chapter switching. */
  manifest?: EpisodeManifestV1;
  /** Initial 1-based chapter index when inspecting a `manifest` (default `1`). */
  initialChapterIndex?: number;
  /** Initial card aspect ratio (default `"16:9"`). */
  initialAspect?: StoryCardAspect;
  /** Initial card theme (default `"parchment"`). */
  initialTheme?: StoryCardTheme;
  /** Optional site base URL for canonical citation links (default `"https://openeridu.com/"`). */
  baseUrl?: string;
  /** Optional Day 100 -> 400 metadata passed through for episode chapters. */
  act2Multiple?: number | null;
  day100Score?: number | null;
  day400Score?: number | null;
  /** Optional PNG export handler/interceptor; when omitted triggers native client PNG download. */
  onExportPng?: (payload: {
    svg: string;
    filename: string;
    shareUrl: string;
    aspect: StoryCardAspect;
    theme: StoryCardTheme;
    result?: StoryCardExportResult;
  }) => void;
  /** Optional SVG export handler/interceptor; when omitted triggers native client SVG download. */
  onExportSvg?: (payload: {
    svg: string;
    filename: string;
    shareUrl: string;
    aspect: StoryCardAspect;
    theme: StoryCardTheme;
  }) => void;
  /** Optional callback when copying the canonical `share-link.ts` citation URL. */
  onCopyShareUrl?: (shareUrl: string) => void;
  /** Optional close callback. */
  onClose?: () => void;
}

const DEFAULT_FALLBACK_MOMENT: StoryCardMomentInput = {
  title: "Chapter 3 · The day nobody woke",
  subtitle: "Episode 1 · The Minds Went Quiet",
  runId: "astra-castle-n20-02",
  modelDisplay: "GPT-6.2 Astra",
  labName: "OpenAI",
  day: 45,
  era: "act1",
  lens: "trade",
  quote: {
    text: "Day 45. All twenty are asleep. Not one is called.",
    day: 45,
  },
  episodeNumber: 1,
  chapterIndex: 3,
};

/**
 * Studio "Shareable Moment & Citation Card" Generator (`v12.3.0`).
 */
export function StoryCardsExport({
  moment: momentProp,
  shotMoment = null,
  captureFrame,
  manifest,
  initialChapterIndex = 1,
  initialAspect = "16:9",
  initialTheme = "parchment",
  baseUrl,
  act2Multiple,
  day100Score,
  day400Score,
  onExportPng,
  onExportSvg,
  onCopyShareUrl,
  onClose,
}: StoryCardsExportProps): JSX.Element {
  const [aspect, setAspect] = useState<StoryCardAspect>(initialAspect);
  const [theme, setTheme] = useState<StoryCardTheme>(initialTheme);
  const [chapterIndex, setChapterIndex] = useState<number>(initialChapterIndex);
  const [sourceMode, setSourceMode] = useState<"shot" | "episode">(() =>
    shotMoment ? "shot" : "episode",
  );
  const [capturedFrameUrl, setCapturedFrameUrl] = useState<string | null>(() => {
    const pre = shotMoment?.frameImageDataUrl ?? momentProp?.frameImageDataUrl ?? null;
    if (pre) return pre;
    try {
      return captureFrame?.() ?? null;
    } catch {
      return null;
    }
  });
  const [exportingPng, setExportingPng] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshCapturedFrame = useCallback(() => {
    if (!captureFrame) return;
    try {
      const url = captureFrame();
      if (url) setCapturedFrameUrl(url);
    } catch {
      /* ignore WebGL readback failures */
    }
  }, [captureFrame]);

  useEffect(() => {
    if (capturedFrameUrl || !captureFrame) return;
    refreshCapturedFrame();
  }, [captureFrame, capturedFrameUrl, refreshCapturedFrame]);

  const hasShotSource = Boolean(shotMoment && !momentProp);
  const effectiveSource: "shot" | "episode" =
    hasShotSource && (sourceMode === "shot" || !manifest) ? "shot" : "episode";
  const effectiveFrameUrl =
    effectiveSource === "shot"
      ? capturedFrameUrl ?? shotMoment?.frameImageDataUrl ?? null
      : momentProp?.frameImageDataUrl ?? null;
  const hasLiveFrame = Boolean(effectiveFrameUrl);

  const prevManifestIdRef = useRef<string | undefined>(manifest?.id);
  useEffect(() => {
    if (manifest?.id && prevManifestIdRef.current !== manifest.id) {
      prevManifestIdRef.current = manifest.id;
      setChapterIndex(initialChapterIndex);
      setCopiedUrl(false);
      setStatusMessage(null);
    }
  }, [initialChapterIndex, manifest?.id]);

  const activeMoment = useMemo<StoryCardMomentInput>(() => {
    if (momentProp) {
      const next = baseUrl && !momentProp.baseUrl ? { ...momentProp, baseUrl } : momentProp;
      return effectiveFrameUrl && !next.frameImageDataUrl ? { ...next, frameImageDataUrl: effectiveFrameUrl } : next;
    }
    if (effectiveSource === "shot" && shotMoment) {
      const next = baseUrl && !shotMoment.baseUrl ? { ...shotMoment, baseUrl } : shotMoment;
      return effectiveFrameUrl ? { ...next, frameImageDataUrl: effectiveFrameUrl } : next;
    }
    if (manifest) {
      return storyCardFromEpisodeChapter(manifest, chapterIndex, {
        baseUrl,
        act2Multiple,
        day100Score,
        day400Score,
      });
    }
    return baseUrl ? { ...DEFAULT_FALLBACK_MOMENT, baseUrl } : DEFAULT_FALLBACK_MOMENT;
  }, [act2Multiple, baseUrl, chapterIndex, day100Score, day400Score, effectiveFrameUrl, effectiveSource, manifest, momentProp, shotMoment]);

  const options = useMemo(() => ({ aspect, theme }), [aspect, theme]);
  const dimensions = STORY_CARD_DIMENSIONS[aspect];
  const shareUrl = useMemo(() => resolveStoryCardShareUrl(activeMoment), [activeMoment]);
  const svgMarkup = useMemo(() => renderStoryCardSvg(activeMoment, options), [activeMoment, options]);
  const act2 = isAct2Moment(activeMoment);

  const handleDownloadSvg = useCallback(() => {
    const filename = buildStoryCardFilename(activeMoment, options, "svg");
    if (onExportSvg) {
      onExportSvg({ svg: svgMarkup, filename, shareUrl, aspect, theme });
    } else if (typeof Blob !== "undefined") {
      const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
      triggerClientDownload(blob, filename);
    }
    setStatusMessage(`Exported ${filename}`);
  }, [activeMoment, aspect, onExportSvg, options, shareUrl, svgMarkup, theme]);

  const handleExportPng = useCallback(async () => {
    const filename = buildStoryCardFilename(activeMoment, options, "png");
    setExportingPng(true);
    setStatusMessage(null);
    try {
      if (typeof document !== "undefined" && typeof Image !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const result = await exportStoryCardPng(activeMoment, options);
        if (onExportPng) {
          onExportPng({ svg: result.svg, filename: result.filename, shareUrl: result.shareUrl, aspect, theme, result });
        } else {
          triggerClientDownload(result.blob, result.filename);
        }
        setStatusMessage(`Exported ${result.filename} (${result.width}×${result.height})`);
      } else if (onExportPng) {
        onExportPng({ svg: svgMarkup, filename, shareUrl, aspect, theme });
        setStatusMessage(`Prepared ${filename}`);
      } else {
        setStatusMessage("PNG export requires a browser canvas.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "PNG export failed.";
      setStatusMessage(msg);
    } finally {
      setExportingPng(false);
    }
  }, [activeMoment, aspect, onExportPng, options, shareUrl, svgMarkup, theme]);

  const handleCopyUrl = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      void navigator.clipboard.writeText(shareUrl).catch(() => {
        // Ignore clipboard errors in restricted contexts
      });
    }
    setCopiedUrl(true);
    onCopyShareUrl?.(shareUrl);
  }, [onCopyShareUrl, shareUrl]);

  return (
    <section
      class="sce-panel"
      role="region"
      aria-label="Shareable moment and citation card generator"
      data-testid="story-cards-export"
    >
      <header class="sce-header">
        <div class="sce-heading-group">
          <h2 class="sce-title">{activeMoment.title}</h2>
        </div>

        {onClose && (
          <button
            type="button"
            class="sce-close"
            aria-label="Close citation card exporter"
            data-testid="sce-close"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </header>

      {/* Aspect, Theme & Source Controls */}
      <div class="sce-toolbar">
        <div class="sce-controls-group">
          {hasShotSource && manifest && (
            <div class="sce-seg-group" role="group" aria-label="Moment card source">
              <button
                type="button"
                class="sce-seg-btn"
                aria-pressed={effectiveSource === "shot"}
                data-testid="sce-source-shot"
                onClick={() => {
                  setSourceMode("shot");
                  refreshCapturedFrame();
                  setCopiedUrl(false);
                  setStatusMessage(null);
                }}
              >
                {hasLiveFrame ? "Live shot" : "Citation card"}
              </button>
              <button
                type="button"
                class="sce-seg-btn"
                aria-pressed={effectiveSource === "episode"}
                data-testid="sce-source-episode"
                onClick={() => {
                  setSourceMode("episode");
                  setCopiedUrl(false);
                  setStatusMessage(null);
                }}
              >
                Episode
              </button>
            </div>
          )}

          <div class="sce-seg-group" role="group" aria-label="Card aspect ratio">
            {(["16:9", "1:1"] as const).map((a) => (
              <button
                key={a}
                type="button"
                class="sce-seg-btn"
                aria-pressed={aspect === a}
                data-testid={`sce-aspect-${a === "16:9" ? "16x9" : "1x1"}`}
                onClick={() => {
                  setAspect(a);
                  setStatusMessage(null);
                }}
              >
                {STORY_CARD_DIMENSIONS[a].label}
              </button>
            ))}
          </div>

          <div class="sce-seg-group" role="group" aria-label="Card theme">
            {(["parchment", "nocturnal"] as const).map((t) => (
              <button
                key={t}
                type="button"
                class="sce-seg-btn"
                aria-pressed={theme === t}
                data-testid={`sce-theme-${t}`}
                onClick={() => {
                  setTheme(t);
                  setStatusMessage(null);
                }}
              >
                <span
                  class="sce-swatch"
                  style={{ backgroundColor: STORY_CARD_PALETTES[t].bg }}
                  aria-hidden="true"
                />
                <span>{STORY_CARD_PALETTES[t].label}</span>
              </button>
            ))}
          </div>
        </div>

        <details class="sce-details">
          <summary class="sce-details-summary">Details</summary>
          <div class="sce-details-body">
            <span class="sce-dim-badge" data-testid="sce-dimensions">
              {dimensions.width}×{dimensions.height} · {activeMoment.runId} · Day {Math.round(activeMoment.day)}
            </span>
            <code class="sce-share-url" data-testid="sce-share-url" title={shareUrl}>
              {shareUrl}
            </code>
          </div>
        </details>
      </div>

      {/* Chapter Selector (when backed by an EpisodeManifestV1 in episode mode) */}
      {manifest && !momentProp && effectiveSource === "episode" && (
        <div class="sce-chapter-strip" role="group" aria-label="Episode chapters" data-testid="sce-chapter-strip">
          {manifest.chapters.map((ch) => (
            <button
              key={ch.id}
              type="button"
              class="sce-ch-pill"
              aria-pressed={chapterIndex === ch.index}
              data-testid={`sce-chapter-${ch.index}`}
              onClick={() => {
                setChapterIndex(ch.index);
                setCopiedUrl(false);
                setStatusMessage(null);
              }}
            >
              <span class="sce-ch-num">{ch.index}</span>
              <span>{ch.title}</span>
            </button>
          ))}
        </div>
      )}

      {/* Live SVG Preview */}
      <div class="sce-body">
        {act2 && (
          <div class="sce-honesty-note" data-testid="sce-act2-honesty">
            {ACT2_HONESTY_BADGE_TEXT}
          </div>
        )}

        <div class="sce-preview-stage">
          <div
            class="sce-preview-frame"
            data-testid="sce-preview-frame"
            data-aspect={aspect}
            data-theme={theme}
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        </div>
      </div>

      {/* Sticky Copy & Export Footer */}
      <footer class="sce-footer">
        <div class="sce-actions">
          {captureFrame && effectiveSource === "shot" && (
            <button
              type="button"
              class="sce-btn"
              data-testid="sce-refresh-frame"
              onClick={refreshCapturedFrame}
            >
              Capture frame
            </button>
          )}
          <button
            type="button"
            class="sce-btn"
            data-testid="sce-copy-url"
            onClick={handleCopyUrl}
          >
            {copiedUrl ? "Copied link" : "Copy citation link"}
          </button>

          <button
            type="button"
            class="sce-btn"
            data-testid="sce-export-svg"
            onClick={handleDownloadSvg}
          >
            Download SVG
          </button>

          <button
            type="button"
            class="sce-btn sce-btn--primary"
            data-testid="sce-export-png"
            data-featured-cta="true"
            disabled={exportingPng}
            onClick={() => {
              void handleExportPng();
            }}
          >
            {exportingPng ? "Rendering PNG…" : "Export PNG"}
          </button>
        </div>

        {statusMessage && (
          <div class="sce-status-msg" role="status" data-testid="sce-status">
            {statusMessage}
          </div>
        )}
      </footer>
    </section>
  );
}
