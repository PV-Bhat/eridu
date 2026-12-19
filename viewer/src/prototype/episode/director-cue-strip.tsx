/**
 * Project ERiDU — Studio Episode Director Cue Sheet & 4K Render Command Panel (v12.3.0)
 *
 * Inspects any `EpisodeManifestV1` (`ep1.json`, `ep2.json`, `ep3.json`), displays every
 * chapter's Act/days, semantic camera anchor, Dawn atmosphere preset, caption count, and
 * verified evidence chips, lets creators jump straight to any chapter, and generates/copies
 * the exact one-line `node scripts/render-episode-4k.mjs ...` 4K or 1080p render command.
 *
 * Design invariants (Blueprint §0, §2.2, §2.4, Dawn Override #423):
 * - Archival Parchment / Nocturnal Folio tokens, 1px hairlines, radius <= 6px
 * - Strictly ONE Dawn Orange (#f08a45) fill CTA ("Copy command")
 * - Dawn preset naming everywhere ("Synthwave Dawn", never "Dusk")
 * - Zero coral, zero 999px pills, zero all-caps, tabular IBM Plex Mono numerals
 */

import type { JSX } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { StoryboardCameraTarget } from "../storyboard";
import {
  EPISODE_RENDER_PRESETS,
  type EpisodeRenderPresetId,
} from "./cinema-render-plan";
import { buildChapterTimeline } from "./episode-engine";
import type {
  EpisodeAtmosphereId,
  EpisodeChapter,
  EpisodeManifestV1,
  StepInsideTarget,
} from "./episode-manifest";
import { formatEpisodeTime } from "./episode-player";
import "./director-cue-strip.css";

export type DirectorRenderFps = 24 | 30 | 60;

export interface DirectorRenderCommandOptions {
  manifestPath: string;
  preset: EpisodeRenderPresetId;
  fps: DirectorRenderFps;
  chapter?: number | null;
  vtt?: boolean;
  burnSubtitles?: boolean;
  prores?: boolean;
  dryRun?: boolean;
  audioPath?: string | null;
}

export interface DirectorCueStripProps {
  /** Active episode manifest to inspect (`ep1.json`, `ep2.json`, `ep3.json`, etc.). */
  manifest: EpisodeManifestV1;
  /** Optional list of loaded manifests for one-click episode switching inside Studio. */
  manifests?: readonly EpisodeManifestV1[];
  /** Explicit manifest path for CLI command generation (defaults to `public/episodes/ep<N>.json`). */
  manifestPath?: string;
  /** Currently active chapter index (1-based) highlighted in the cue strip. */
  activeChapterIndex?: number | null;
  /** Initial resolution preset (`"4k"` default). */
  initialPreset?: EpisodeRenderPresetId;
  /** Initial frame rate (`30` default). */
  initialFps?: DirectorRenderFps;
  /** Optional audio stem path to include as `--audio <path>` in the CLI command. */
  audioPath?: string | null;
  /** Called when selecting another episode tab when `manifests` is provided. */
  onSelectManifest?: (manifest: EpisodeManifestV1) => void;
  /** Called when clicking "Jump to chapter" on a chapter row. */
  onJumpChapter: (chapterIndex: number, startSec: number) => void;
  /** Optional callback when clicking a verified evidence chip inside a chapter row. */
  onOpenEvidence?: (target: StepInsideTarget, chapter: EpisodeChapter) => void;
  /** Optional callback notified with the exact copied CLI command string. */
  onCopyCommand?: (command: string) => void;
  /** Optional close callback. */
  onClose?: () => void;
}

/** Map any Dawn atmosphere preset id or silent legacy alias to its canonical Dawn display name. */
export function formatSingleAtmosphereLabel(id: EpisodeAtmosphereId | string): string {
  const norm = String(id || "").trim().toLowerCase();
  switch (norm) {
    case "dawn_rise":
    case "dawn_eridu":
      return "Dawn Rise";
    case "mediterranean_noon":
    case "mediterranean":
      return "Mediterranean Noon";
    case "golden_harbor":
    case "golden_hour":
      return "Golden Harbor";
    case "nordic_crisp":
      return "Nordic Crisp";
    case "synthwave_dawn":
    case "synthwave_dusk":
    case "cyber_dusk":
      return "Synthwave Dawn";
    default:
      return norm ? norm.replace(/_/g, " ") : "Golden Harbor";
  }
}

/** Format a chapter's Dawn atmosphere preset or transition (`from → to`). */
export function formatDawnAtmosphereLabel(
  atm: EpisodeAtmosphereId | { from: EpisodeAtmosphereId; to: EpisodeAtmosphereId },
): string {
  if (typeof atm === "string") {
    return formatSingleAtmosphereLabel(atm);
  }
  const fromLabel = formatSingleAtmosphereLabel(atm.from);
  const toLabel = formatSingleAtmosphereLabel(atm.to);
  return fromLabel === toLabel ? fromLabel : `${fromLabel} → ${toLabel}`;
}

function serializeCameraTarget(target: StoryboardCameraTarget | undefined): string | null {
  if (!target) return null;
  if (typeof target === "string") return target;
  if (Array.isArray(target)) return `[${target.map((n) => Math.round(n)).join(", ")}]`;
  if (typeof target === "object") {
    if ("seat" in target && typeof target.seat === "string") return `seat:${target.seat}`;
    if ("monument" in target && typeof target.monument === "string") return `monument:${target.monument}`;
    if ("kind" in target && typeof target.kind === "string") return target.kind;
  }
  return null;
}

/**
 * Resolve the canonical semantic coastal camera anchor for a chapter
 * (authored shot target when present, otherwise the exact `episode-engine.ts` fallback anchor).
 */
export function resolveChapterCameraAnchor(chapter: EpisodeChapter): string {
  const authored = serializeCameraTarget(chapter.shots[0]?.camera?.target);
  if (authored) return authored;
  if (chapter.stepInside.seat) return `seat:${chapter.stepInside.seat}`;
  if (chapter.index === 1) return "citadel";
  if (chapter.index === 3) return "seafront";
  if (chapter.index === 4) return "offshore";
  return "citadel";
}

/** Human-readable sentence-case label for a semantic coastal camera anchor. */
export function formatCameraAnchorLabel(anchor: string): string {
  if (anchor.startsWith("seat:")) return `Seat · ${anchor.slice(5)}`;
  if (anchor.startsWith("monument:")) return `Monument · ${anchor.slice(9).replace(/_/g, " ")}`;
  switch (anchor) {
    case "citadel":
      return "Citadel";
    case "harborMouth":
      return "Harbor mouth";
    case "canalHead":
      return "Canal head";
    case "lighthouse":
      return "Lighthouse";
    case "offshore":
      return "Offshore";
    case "seafront":
      return "Seafront";
    case "royalBridge":
      return "Royal bridge";
    default:
      return anchor;
  }
}

function formatLensLabel(chapter: EpisodeChapter): string {
  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const base = cap(chapter.lens);
  if (chapter.curtain) {
    return `Curtain · ${base} / ${cap(chapter.curtain.right)}`;
  }
  return base;
}

/**
 * Build the exact one-line `node scripts/render-episode-4k.mjs ...` command matching
 * `viewer/scripts/render-episode-4k.mjs` and `cinema-render-plan.ts`.
 */
export function buildEpisodeRenderCommand(opts: DirectorRenderCommandOptions): string {
  const parts = [
    "node scripts/render-episode-4k.mjs",
    opts.manifestPath,
    `--preset ${opts.preset}`,
    `--fps ${opts.fps}`,
  ];
  if (typeof opts.chapter === "number" && Number.isInteger(opts.chapter) && opts.chapter >= 1) {
    parts.push(`--chapter ${opts.chapter}`);
  }
  if (opts.burnSubtitles) {
    parts.push("--burn-subtitles");
  } else if (opts.vtt) {
    parts.push("--vtt");
  }
  if (opts.prores) {
    parts.push("--prores");
  }
  if (opts.audioPath && opts.audioPath.trim()) {
    const cleanAudio = opts.audioPath.trim();
    parts.push(/\s/.test(cleanAudio) ? `--audio "${cleanAudio}"` : `--audio ${cleanAudio}`);
  }
  if (opts.dryRun) {
    parts.push("--dry-run");
  }
  return parts.join(" ");
}

/** Derive manifest CLI path from an `EpisodeManifestV1` when none is explicitly provided. */
export function defaultManifestCliPath(manifest: EpisodeManifestV1): string {
  return `public/episodes/ep${Math.max(1, Math.round(manifest.number || 1))}.json`;
}

/**
 * Studio Episode Director Cue Sheet & 4K Render Command Panel (`v12.3.0`).
 */
export function DirectorCueStrip({
  manifest,
  manifests,
  manifestPath: manifestPathProp,
  activeChapterIndex = null,
  initialPreset = "4k",
  initialFps = 30,
  audioPath = null,
  onSelectManifest,
  onJumpChapter,
  onOpenEvidence,
  onCopyCommand,
  onClose,
}: DirectorCueStripProps): JSX.Element {
  const [preset, setPreset] = useState<EpisodeRenderPresetId>(initialPreset);
  const [fps, setFps] = useState<DirectorRenderFps>(initialFps);
  const [scopedChapter, setScopedChapter] = useState<number | null>(null);
  const [includeVtt, setIncludeVtt] = useState(true);
  const [burnSubtitles, setBurnSubtitles] = useState(false);
  const [prores, setProres] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const [copied, setCopied] = useState(false);

  const prevManifestIdRef = useRef(manifest.id);

  // Reset chapter scope only when switching to a different episode manifest
  useEffect(() => {
    if (prevManifestIdRef.current !== manifest.id) {
      prevManifestIdRef.current = manifest.id;
      setScopedChapter(null);
      setCopied(false);
    }
  }, [manifest.id]);

  const chapterSpans = useMemo(() => buildChapterTimeline(manifest), [manifest]);
  const resolvedManifestPath = manifestPathProp || defaultManifestCliPath(manifest);

  const renderCommand = useMemo(
    () =>
      buildEpisodeRenderCommand({
        manifestPath: resolvedManifestPath,
        preset,
        fps,
        chapter: scopedChapter,
        vtt: includeVtt,
        burnSubtitles,
        prores,
        dryRun,
        audioPath,
      }),
    [audioPath, burnSubtitles, dryRun, fps, includeVtt, preset, prores, resolvedManifestPath, scopedChapter],
  );

  const renderBudget = useMemo(() => {
    const p = EPISODE_RENDER_PRESETS[preset];
    const scopedSpan =
      scopedChapter !== null
        ? chapterSpans.find((s) => s.chapter.index === scopedChapter) ?? null
        : null;
    const durationSec = scopedSpan
      ? scopedSpan.endSec - scopedSpan.startSec
      : chapterSpans[chapterSpans.length - 1]?.endSec ?? manifest.durationSec;
    const frameCount = Math.max(1, Math.round(durationSec * fps));
    return {
      width: p.width,
      height: p.height,
      durationSec,
      frameCount,
      scopeLabel: scopedSpan ? `Chapter ${scopedSpan.chapter.index}` : "Full episode",
    };
  }, [chapterSpans, fps, manifest.durationSec, preset, scopedChapter]);

  const totalCaptions = useMemo(
    () => manifest.chapters.reduce((acc, ch) => acc + ch.captions.length, 0),
    [manifest.chapters],
  );
  const totalEvidence = useMemo(
    () => manifest.chapters.reduce((acc, ch) => acc + ch.evidence.length, 0),
    [manifest.chapters],
  );

  const handleCopyCommand = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      void navigator.clipboard.writeText(renderCommand).catch(() => {
        // Ignore clipboard permission errors in non-secure contexts
      });
    }
    setCopied(true);
    onCopyCommand?.(renderCommand);
  }, [onCopyCommand, renderCommand]);

  const toggleBurnSubtitles = () => {
    setBurnSubtitles((prev) => {
      const next = !prev;
      if (next) setIncludeVtt(true);
      return next;
    });
    setCopied(false);
  };

  return (
    <section
      class="dcs-panel"
      role="region"
      aria-label={`Director cue sheet for Episode ${manifest.number}: ${manifest.title}`}
      data-testid="director-cue-strip"
    >
      <header class="dcs-header">
        <div class="dcs-title-block">
          <span class="dcs-kicker">Studio · Director cue sheet</span>
          <h2 class="dcs-title">
            Episode {manifest.number} · {manifest.title}
          </h2>
          <div class="dcs-meta" data-testid="dcs-manifest-meta">
            <span>{manifest.model.display}</span>
            <span aria-hidden="true">·</span>
            <span>{manifest.runId}</span>
            <span aria-hidden="true">·</span>
            <span>{manifest.chapters.length} chapters</span>
            <span aria-hidden="true">·</span>
            <span>{totalCaptions} captions</span>
            <span aria-hidden="true">·</span>
            <span>{totalEvidence} evidence chips</span>
            <span aria-hidden="true">·</span>
            <span>{formatEpisodeTime(manifest.durationSec)}</span>
          </div>
        </div>

        <div class="dcs-header-right">
          {onClose && (
            <button
              type="button"
              class="dcs-close"
              aria-label="Close director cue sheet"
              data-testid="dcs-close"
              onClick={onClose}
            >
              ×
            </button>
          )}
        </div>
      </header>

      {/* Optional Multi-Episode Switcher (ep1.json, ep2.json, ep3.json) */}
      {manifests && manifests.length > 1 && (
        <div class="dcs-ep-tabs" role="tablist" aria-label="Episode manifests" data-testid="dcs-episode-tabs">
          {manifests.map((m) => {
            const selected = m.id === manifest.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                class="dcs-ep-tab"
                aria-selected={selected}
                data-testid={`dcs-tab-ep${m.number}`}
                onClick={() => onSelectManifest?.(m)}
              >
                <span class="dcs-ep-tab-num">Ep {m.number}</span>
                <span>{m.title}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 4K / 1080p Render Command Generator */}
      <div class="dcs-render-bar" data-testid="dcs-render-bar">
        <div class="dcs-render-controls">
          <div class="dcs-control-cluster">
            <div class="dcs-seg-group" role="group" aria-label="Render resolution preset">
              {(["4k", "1080p"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  class="dcs-seg-btn"
                  aria-pressed={preset === id}
                  data-testid={`dcs-preset-${id}`}
                  onClick={() => {
                    setPreset(id);
                    setCopied(false);
                  }}
                >
                  {id === "4k" ? "4K · 2160p" : "1080p"}
                </button>
              ))}
            </div>

            <div class="dcs-seg-group" role="group" aria-label="Frame rate">
              {([24, 30, 60] as const).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  class="dcs-seg-btn"
                  aria-pressed={fps === rate}
                  data-testid={`dcs-fps-${rate}`}
                  onClick={() => {
                    setFps(rate);
                    setCopied(false);
                  }}
                >
                  {rate} fps
                </button>
              ))}
            </div>

            <button
              type="button"
              class="dcs-flag-btn"
              aria-pressed={includeVtt}
              data-testid="dcs-flag-vtt"
              onClick={() => {
                setIncludeVtt((v) => {
                  const next = !v;
                  if (!next) setBurnSubtitles(false);
                  return next;
                });
                setCopied(false);
              }}
            >
              WebVTT
            </button>

            <button
              type="button"
              class="dcs-flag-btn"
              aria-pressed={burnSubtitles}
              data-testid="dcs-flag-burn"
              onClick={toggleBurnSubtitles}
            >
              Burn captions
            </button>

            <button
              type="button"
              class="dcs-flag-btn"
              aria-pressed={prores}
              data-testid="dcs-flag-prores"
              onClick={() => {
                setProres((v) => !v);
                setCopied(false);
              }}
            >
              ProRes
            </button>

            <button
              type="button"
              class="dcs-flag-btn"
              aria-pressed={dryRun}
              data-testid="dcs-flag-dry-run"
              onClick={() => {
                setDryRun((v) => !v);
                setCopied(false);
              }}
            >
              Dry run
            </button>

            {scopedChapter !== null && (
              <button
                type="button"
                class="dcs-flag-btn"
                aria-pressed={true}
                data-testid="dcs-clear-chapter-scope"
                onClick={() => {
                  setScopedChapter(null);
                  setCopied(false);
                }}
              >
                Chapter {scopedChapter} only ×
              </button>
            )}
          </div>

          <span class="dcs-budget-readout" data-testid="dcs-render-budget">
            {renderBudget.scopeLabel} · {renderBudget.frameCount.toLocaleString("en-US")} frames ·{" "}
            {renderBudget.width}×{renderBudget.height} · {formatEpisodeTime(renderBudget.durationSec)}
          </span>
        </div>

        <div class="dcs-cmd-row">
          <code class="dcs-cmd-code" data-testid="dcs-render-command">
            {renderCommand}
          </code>
          <button
            type="button"
            class="dcs-copy-btn"
            data-testid="dcs-copy-command"
            data-featured-cta="true"
            onClick={handleCopyCommand}
          >
            {copied ? "Copied command" : "Copy command"}
          </button>
        </div>
      </div>

      {/* Chapter Cue Sheet */}
      <div class="dcs-chapters" data-testid="dcs-chapter-list">
        {chapterSpans.map((span) => {
          const ch = span.chapter;
          const isActive = activeChapterIndex === ch.index;
          const isScoped = scopedChapter === ch.index;
          const anchor = resolveChapterCameraAnchor(ch);
          const atmLabel = formatDawnAtmosphereLabel(ch.atmosphere);
          const quoteCount = ch.captions.filter((c) => Boolean(c.quote)).length;

          return (
            <article
              key={ch.id}
              class="dcs-chapter-row"
              data-testid={`dcs-chapter-${ch.index}`}
              data-active={isActive ? "true" : "false"}
            >
              <div class="dcs-chapter-head">
                <div class="dcs-chapter-title-group">
                  <span class="dcs-ch-idx">{ch.index}</span>
                  <h3 class="dcs-ch-title">{ch.title}</h3>
                  <span class="dcs-ch-time">
                    {formatEpisodeTime(span.startSec)}–{formatEpisodeTime(span.endSec)} ({ch.durationSec}s)
                  </span>
                </div>

                <div class="dcs-ch-actions">
                  <button
                    type="button"
                    class="dcs-ch-btn"
                    data-testid={`dcs-jump-${ch.index}`}
                    onClick={() => onJumpChapter(ch.index, span.startSec)}
                  >
                    Jump to chapter
                  </button>
                  <button
                    type="button"
                    class="dcs-ch-btn"
                    aria-pressed={isScoped}
                    data-testid={`dcs-scope-${ch.index}`}
                    onClick={() => {
                      setScopedChapter((prev) => (prev === ch.index ? null : ch.index));
                      setCopied(false);
                    }}
                  >
                    {isScoped ? `Scoped Ch ${ch.index}` : `Render Ch ${ch.index}`}
                  </button>
                </div>
              </div>

              <div class="dcs-spec-grid">
                <div class="dcs-spec-cell">
                  <span class="dcs-spec-label">Days</span>
                  <span
                    class={`dcs-spec-value${ch.act === 2 ? " dcs-spec-value--act2" : ""}`}
                    data-testid={`dcs-days-${ch.index}`}
                  >
                    {ch.act === 2 ? "Act II" : "Act I"} · Days {ch.days[0]}–{ch.days[1]}
                  </span>
                </div>

                <div class="dcs-spec-cell">
                  <span class="dcs-spec-label">Camera anchor</span>
                  <span class="dcs-spec-value" data-testid={`dcs-anchor-${ch.index}`}>
                    {formatCameraAnchorLabel(anchor)}
                  </span>
                </div>

                <div class="dcs-spec-cell">
                  <span class="dcs-spec-label">Dawn atmosphere</span>
                  <span class="dcs-spec-value" data-testid={`dcs-atm-${ch.index}`}>
                    {atmLabel}
                  </span>
                </div>

                <div class="dcs-spec-cell">
                  <span class="dcs-spec-label">Lens</span>
                  <span class="dcs-spec-value" data-testid={`dcs-lens-${ch.index}`}>
                    {formatLensLabel(ch)}
                  </span>
                </div>

                <div class="dcs-spec-cell">
                  <span class="dcs-spec-label">Captions</span>
                  <span class="dcs-spec-value" data-testid={`dcs-captions-${ch.index}`}>
                    {ch.captions.length} {ch.captions.length === 1 ? "caption" : "captions"}
                    {quoteCount > 0 ? ` · ${quoteCount} ${quoteCount === 1 ? "quote" : "quotes"}` : ""}
                  </span>
                </div>
              </div>

              {ch.evidence.length > 0 && (
                <div class="dcs-evidence-row" data-testid={`dcs-evidence-${ch.index}`}>
                  {ch.evidence.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      class="dcs-evidence-chip"
                      data-testid={`dcs-ev-${ev.id}`}
                      title={`Inspect Day ${ev.open.day} (${ev.open.lens})`}
                      onClick={() => onOpenEvidence?.(ev.open, ch)}
                    >
                      <span class="dcs-evidence-label">{ev.label}</span>
                      <span aria-hidden="true">·</span>
                      <span class="dcs-evidence-val">{ev.value}</span>
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
