/**
 * Project ERiDU — Interactive Documentary Transcript & Evidence Index (Sprint 7 v12.3.0)
 *
 * Searchable Dawn-themed transcript and evidence index for any `EpisodeManifestV1`
 * (`ep1.json`, `ep2.json`, `ep3.json`). Supports instant filtering across captions,
 * verbatim board quotes, agent names, and archived event IDs, direct timestamp seeking,
 * evidence deep-linking, and clean Markdown transcript copy/download.
 */

import type { JSX } from "preact";
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { buildChapterTimeline } from "./episode-engine";
import type {
  EpisodeCaption,
  EpisodeChapter,
  EpisodeManifestV1,
  StepInsideTarget,
} from "./episode-manifest";
import {
  formatEpisodeTime,
  resolveEpisodeAgent,
  tokenizeCaptionText,
  type EpisodeAgentInfo,
} from "./episode-player";
import { triggerClientDownload } from "./story-cards-export";
import "./episode-transcript-drawer.css";

export type TranscriptFilterKind = "all" | "captions" | "quotes" | "evidence";

export interface TranscriptEntry {
  kind: "caption" | "quote" | "evidence";
  id: string;
  chapterIndex: number;
  chapterTitle: string;
  act: 1 | 2;
  timeSec: number;
  endSec: number;
  day?: number;
  text: string;
  resolvedText: string;
  label?: string;
  quote?: EpisodeCaption["quote"];
  eids?: readonly string[];
  open?: StepInsideTarget;
  chapter: EpisodeChapter;
  searchIndex: string;
}

export interface EpisodeTranscriptDrawerProps {
  /** Episode manifest (`ep1.json`, `ep2.json`, `ep3.json`). */
  manifest: EpisodeManifestV1;
  /** Optional current playback timestamp in seconds for highlighting the active cue. */
  currentTimeSec?: number | null;
  /** Optional custom resolver for `{Agent-N}` tokens & quote attribution. */
  resolveAgent?: (seat: string) => EpisodeAgentInfo | null | undefined;
  /** Invoked when clicking any entry timestamp to seek playback directly. */
  onSeek: (timeSec: number) => void;
  /** Invoked when clicking any evidence item's "Open Day N" door button. */
  onOpenEvidence: (target: StepInsideTarget, chapter: EpisodeChapter) => void;
  /** Optional callback notified when copying the Markdown transcript. */
  onCopyMarkdown?: (markdown: string) => void;
  /** Optional callback/interceptor when downloading the Markdown transcript. */
  onDownloadMarkdown?: (markdown: string, filename: string) => void;
  /** Optional close callback (`×` button or `Escape`). */
  onClose?: () => void;
}

function resolveTextWithAgents(
  rawText: string,
  resolveAgent?: (seat: string) => EpisodeAgentInfo | null | undefined,
): string {
  return tokenizeCaptionText(rawText)
    .map((seg) => (seg.kind === "text" ? seg.text : resolveEpisodeAgent(seg.seat, { resolveAgent }).displayName))
    .join("");
}

/**
 * Flatten an `EpisodeManifestV1` into a chronologically ordered transcript + evidence index
 * with precomputed search strings covering captions, resolved agent names, quotes, and event IDs.
 */
export function buildEpisodeTranscriptEntries(
  manifest: EpisodeManifestV1,
  resolveAgent?: (seat: string) => EpisodeAgentInfo | null | undefined,
): TranscriptEntry[] {
  const spans = buildChapterTimeline(manifest);
  const out: TranscriptEntry[] = [];

  for (const span of spans) {
    const ch = span.chapter;
    const chapterEntries: TranscriptEntry[] = [];

    for (const cap of ch.captions) {
      const timeSec = span.startSec + cap.atSec;
      const endSec = Math.min(span.endSec, timeSec + cap.holdSec);
      const resolvedText = resolveTextWithAgents(cap.text, resolveAgent);
      const quoteAgent = cap.quote ? resolveEpisodeAgent(cap.quote.seat, { resolveAgent }) : null;
      const searchParts = [
        ch.title,
        `chapter ${ch.index}`,
        cap.text,
        resolvedText,
        cap.quote ? `${cap.quote.seat} ${quoteAgent?.displayName ?? ""} day ${cap.quote.day}` : "",
      ];

      chapterEntries.push({
        kind: cap.quote ? "quote" : "caption",
        id: cap.id,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        act: ch.act,
        timeSec,
        endSec,
        day: cap.quote?.day,
        text: cap.text,
        resolvedText,
        quote: cap.quote,
        chapter: ch,
        searchIndex: searchParts.join(" ").toLowerCase(),
      });
    }

    for (const ev of ch.evidence) {
      const timeSec = span.startSec + ev.atSec;
      const endSec = Math.min(span.endSec, timeSec + ev.holdSec);
      const eids = ev.source.eids ?? [];
      const searchParts = [
        ch.title,
        `chapter ${ch.index}`,
        ev.label,
        ev.value,
        `day ${ev.source.day}`,
        `day ${ev.open.day}`,
        ev.open.lens,
        ev.open.seat ?? "",
        ...eids,
      ];

      chapterEntries.push({
        kind: "evidence",
        id: ev.id,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        act: ch.act,
        timeSec,
        endSec,
        day: ev.open.day,
        text: ev.value,
        resolvedText: ev.value,
        label: ev.label,
        eids,
        open: ev.open,
        chapter: ch,
        searchIndex: searchParts.join(" ").toLowerCase(),
      });
    }

    chapterEntries.sort((a, b) => {
      if (a.timeSec !== b.timeSec) return a.timeSec - b.timeSec;
      const order = { caption: 0, quote: 1, evidence: 2 } as const;
      return order[a.kind] - order[b.kind];
    });
    out.push(...chapterEntries);
  }

  return out;
}

/** Filter transcript entries by multi-token search query, entry kind, and optional chapter index. */
export function filterTranscriptEntries(
  entries: readonly TranscriptEntry[],
  opts: {
    query?: string;
    kind?: TranscriptFilterKind;
    chapterIndex?: number | null;
  } = {},
): TranscriptEntry[] {
  const kind = opts.kind ?? "all";
  const tokens = (opts.query ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return entries.filter((entry) => {
    if (opts.chapterIndex != null && entry.chapterIndex !== opts.chapterIndex) {
      return false;
    }
    if (kind === "captions" && entry.kind !== "caption" && entry.kind !== "quote") {
      return false;
    }
    if (kind === "quotes" && entry.kind !== "quote") {
      return false;
    }
    if (kind === "evidence" && entry.kind !== "evidence") {
      return false;
    }
    if (tokens.length > 0) {
      for (const tok of tokens) {
        if (!entry.searchIndex.includes(tok)) return false;
      }
    }
    return true;
  });
}

/** Build a clean, filesystem-safe Markdown filename for an episode transcript. */
export function buildTranscriptFilename(manifest: EpisodeManifestV1): string {
  const slug = (manifest.id || `ep${manifest.number}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug}-transcript.md`;
}

/**
 * Render a complete, readable archival Markdown transcript + verified evidence index
 * for any `EpisodeManifestV1` (resolved `{Agent-N}` names, timestamps, Act II honesty notice).
 */
export function buildEpisodeTranscriptMarkdown(
  manifest: EpisodeManifestV1,
  opts?: {
    resolveAgent?: (seat: string) => EpisodeAgentInfo | null | undefined;
    includeEvidence?: boolean;
  },
): string {
  const includeEvidence = opts?.includeEvidence !== false;
  const spans = buildChapterTimeline(manifest);
  const lines: string[] = [
    `# Episode ${manifest.number}: ${manifest.title}`,
    "",
    `- **Platform:** Open Eridu (Project ERiDU)`,
    `- **Run ID:** \`${manifest.runId}\`${manifest.compareRunId ? ` (compare: \`${manifest.compareRunId}\`)` : ""}`,
    `- **Model:** ${manifest.model.display} (${manifest.model.lab})`,
    `- **Duration:** ${formatEpisodeTime(manifest.durationSec)} (${manifest.chapters.length} chapters)`,
    `- **Logline:** ${manifest.logline}`,
    "",
  ];

  for (const span of spans) {
    const ch = span.chapter;
    const actLabel = ch.act === 2 ? "Act II" : "Act I";
    lines.push(
      `## Chapter ${ch.index}: ${ch.title} (${formatEpisodeTime(span.startSec)} - ${formatEpisodeTime(span.endSec)} | ${actLabel}, Days ${ch.days[0]}-${ch.days[1]})`,
    );
    lines.push("");

    if (ch.act === 2) {
      lines.push(
        "> Record scope: City shown as built on Day 100. After Day 100, only the score is recorded.",
      );
      lines.push("");
    }

    for (const cap of ch.captions) {
      const ts = formatEpisodeTime(span.startSec + cap.atSec);
      const resolved = resolveTextWithAgents(cap.text, opts?.resolveAgent);
      if (cap.quote) {
        const author = resolveEpisodeAgent(cap.quote.seat, { resolveAgent: opts?.resolveAgent });
        lines.push(`> **[${ts}] ${author.displayName} (${cap.quote.seat}, Day ${cap.quote.day}):** "${resolved}"`);
      } else {
        lines.push(`- **[${ts}]** ${resolved}`);
      }
    }

    if (includeEvidence && ch.evidence.length > 0) {
      lines.push("");
      lines.push("### Verified Evidence");
      lines.push("");
      for (const ev of ch.evidence) {
        const ts = formatEpisodeTime(span.startSec + ev.atSec);
        const eidsText =
          ev.source.eids && ev.source.eids.length > 0
            ? ` | events: ${ev.source.eids.map((id) => `\`${id}\``).join(", ")}`
            : "";
        lines.push(
          `- **[${ts}] ${ev.label}:** ${ev.value} (Day ${ev.open.day}, lens: \`${ev.open.lens}\`${eidsText})`,
        );
      }
    }

    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * Searchable Dawn-themed Interactive Documentary Transcript & Evidence Index (`v12.3.0`).
 */
export function EpisodeTranscriptDrawer({
  manifest,
  currentTimeSec = null,
  resolveAgent,
  onSeek,
  onOpenEvidence,
  onCopyMarkdown,
  onDownloadMarkdown,
  onClose,
}: EpisodeTranscriptDrawerProps): JSX.Element {
  const [query, setQuery] = useState("");
  const [filterKind, setFilterKind] = useState<TranscriptFilterKind>("all");
  const [chapterFilter, setChapterFilter] = useState<number | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  const allEntries = useMemo(
    () => buildEpisodeTranscriptEntries(manifest, resolveAgent),
    [manifest, resolveAgent],
  );

  const counts = useMemo(() => {
    let captions = 0;
    let quotes = 0;
    let evidence = 0;
    for (const e of allEntries) {
      if (e.kind === "caption") captions++;
      else if (e.kind === "quote") {
        captions++;
        quotes++;
      } else {
        evidence++;
      }
    }
    return { all: allEntries.length, captions, quotes, evidence };
  }, [allEntries]);

  const filteredEntries = useMemo(
    () => filterTranscriptEntries(allEntries, { query, kind: filterKind, chapterIndex: chapterFilter }),
    [allEntries, chapterFilter, filterKind, query],
  );

  const markdown = useMemo(
    () => buildEpisodeTranscriptMarkdown(manifest, { resolveAgent, includeEvidence: true }),
    [manifest, resolveAgent],
  );

  useEffect(() => {
    if (typeof window === "undefined" || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown);
      }
    };
  }, [onClose]);

  const handleCopyMarkdown = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      void navigator.clipboard.writeText(markdown).catch(() => {
        // Ignore clipboard errors in non-secure environments
      });
    }
    setCopiedMd(true);
    onCopyMarkdown?.(markdown);
  }, [markdown, onCopyMarkdown]);

  const handleDownloadMarkdown = useCallback(() => {
    const filename = buildTranscriptFilename(manifest);
    if (onDownloadMarkdown) {
      onDownloadMarkdown(markdown, filename);
    } else if (typeof Blob !== "undefined") {
      const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
      triggerClientDownload(blob, filename);
    }
  }, [manifest, markdown, onDownloadMarkdown]);

  const resetFilters = () => {
    setQuery("");
    setFilterKind("all");
    setChapterFilter(null);
  };

  // Group filtered entries by chapter while preserving chronological order
  const grouped = useMemo(() => {
    const groups: Array<{ chapter: EpisodeChapter; entries: TranscriptEntry[] }> = [];
    for (const entry of filteredEntries) {
      const last = groups[groups.length - 1];
      if (!last || last.chapter.index !== entry.chapterIndex) {
        groups.push({ chapter: entry.chapter, entries: [entry] });
      } else {
        last.entries.push(entry);
      }
    }
    return groups;
  }, [filteredEntries]);

  return (
    <aside
      class="etd-drawer"
      role="region"
      aria-label={`Transcript and evidence index for Episode ${manifest.number}: ${manifest.title}`}
      data-testid="episode-transcript-drawer"
    >
      <header class="etd-header">
        <div class="etd-heading-group">
          <span class="etd-kicker">Episode {manifest.number} · Transcript &amp; evidence index</span>
          <h2 class="etd-title">{manifest.title}</h2>
          <span class="etd-summary" data-testid="etd-summary">
            {counts.captions} captions · {counts.quotes} quotes · {counts.evidence} evidence items
          </span>
        </div>

        {onClose && (
          <button
            type="button"
            class="etd-close"
            aria-label="Close transcript drawer"
            title="Close (Esc)"
            data-testid="etd-close"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </header>

      {/* Search & Filter Controls */}
      <div class="etd-controls">
        <div class="etd-search-row">
          <input
            type="search"
            class="etd-search-input"
            aria-label="Search transcript and evidence"
            placeholder="Search captions, quotes, agents, or event IDs (e.g. d43:e93)…"
            value={query}
            data-testid="etd-search-input"
            onInput={(ev) => {
              const target = ev.target as { value?: string } | null;
              setQuery(target?.value ?? "");
            }}
          />
          {(query || filterKind !== "all" || chapterFilter !== null) && (
            <button
              type="button"
              class="etd-clear-btn"
              data-testid="etd-clear-filters"
              onClick={resetFilters}
            >
              Clear
            </button>
          )}
        </div>

        <div class="etd-filter-row">
          <div class="etd-seg-group" role="group" aria-label="Filter transcript entry type">
            {(
              [
                ["all", "All", counts.all],
                ["captions", "Captions", counts.captions],
                ["quotes", "Quotes", counts.quotes],
                ["evidence", "Evidence", counts.evidence],
              ] as const
            ).map(([k, label, count]) => (
              <button
                key={k}
                type="button"
                class="etd-seg-btn"
                aria-pressed={filterKind === k}
                data-testid={`etd-filter-${k}`}
                onClick={() => setFilterKind(k)}
              >
                <span>{label}</span>
                <span class="etd-seg-count">{count}</span>
              </button>
            ))}
          </div>

          <div class="etd-chapter-filters" role="group" aria-label="Filter by chapter">
            <button
              type="button"
              class="etd-ch-btn"
              aria-pressed={chapterFilter === null}
              data-testid="etd-ch-all"
              onClick={() => setChapterFilter(null)}
            >
              All
            </button>
            {manifest.chapters.map((ch) => (
              <button
                key={ch.id}
                type="button"
                class="etd-ch-btn"
                aria-pressed={chapterFilter === ch.index}
                data-testid={`etd-ch-${ch.index}`}
                onClick={() => setChapterFilter((prev) => (prev === ch.index ? null : ch.index))}
              >
                Ch {ch.index}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filtered Chronological Feed */}
      <div class="etd-list" data-testid="etd-entry-list">
        {grouped.length === 0 ? (
          <div class="etd-empty" data-testid="etd-empty-state">
            <span>No transcript entries match your current filter.</span>
            <button type="button" class="etd-btn" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : (
          grouped.map(({ chapter, entries }) => (
            <div key={chapter.id} data-testid={`etd-group-ch${chapter.index}`}>
              <div class="etd-chapter-divider">
                <h3 class="etd-chapter-heading">
                  Chapter {chapter.index} · {chapter.title}
                </h3>
                <span
                  class={`etd-chapter-days${chapter.act === 2 ? " etd-chapter-days--act2" : ""}`}
                >
                  {chapter.act === 2 ? "Act II · Day 100 city" : "Act I"} · Days {chapter.days[0]}–{chapter.days[1]}
                </span>
              </div>

              {entries.map((entry) => {
                const isActive =
                  typeof currentTimeSec === "number" &&
                  currentTimeSec >= entry.timeSec &&
                  currentTimeSec <= entry.endSec;

                if (entry.kind === "evidence" && entry.open) {
                  return (
                    <div
                      key={entry.id}
                      class="etd-entry etd-entry--evidence"
                      data-testid={`etd-entry-${entry.id}`}
                      data-kind="evidence"
                      data-active={isActive ? "true" : "false"}
                    >
                      <button
                        type="button"
                        class="etd-time-btn"
                        aria-label={`Jump to ${formatEpisodeTime(entry.timeSec)}`}
                        data-testid={`etd-seek-${entry.id}`}
                        onClick={() => onSeek(entry.timeSec)}
                      >
                        {formatEpisodeTime(entry.timeSec)}
                      </button>

                      <div class="etd-entry-body">
                        <div class="etd-entry-head">
                          <span class="etd-kind-tag">{entry.label}</span>
                          <button
                            type="button"
                            class="etd-open-btn"
                            data-testid={`etd-open-${entry.id}`}
                            onClick={() => onOpenEvidence(entry.open!, entry.chapter)}
                          >
                            Open Day {entry.open.day} ↗
                          </button>
                        </div>
                        <p class="etd-evidence-copy">{entry.text}</p>
                        {entry.eids && entry.eids.length > 0 && (
                          <div class="etd-eid-row">
                            {entry.eids.slice(0, 4).map((eid) => (
                              <span key={eid} class="etd-eid-chip">
                                {eid}
                              </span>
                            ))}
                            {entry.eids.length > 4 && (
                              <span class="etd-eid-chip">+{entry.eids.length - 4} more</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                const quoteAuthor = entry.quote
                  ? resolveEpisodeAgent(entry.quote.seat, { resolveAgent })
                  : null;
                const segments = tokenizeCaptionText(entry.text);

                return (
                  <div
                    key={entry.id}
                    class="etd-entry"
                    data-testid={`etd-entry-${entry.id}`}
                    data-kind={entry.kind}
                    data-active={isActive ? "true" : "false"}
                  >
                    <button
                      type="button"
                      class="etd-time-btn"
                      aria-label={`Jump to ${formatEpisodeTime(entry.timeSec)}`}
                      data-testid={`etd-seek-${entry.id}`}
                      onClick={() => onSeek(entry.timeSec)}
                    >
                      {formatEpisodeTime(entry.timeSec)}
                    </button>

                    <div class="etd-entry-body">
                      {entry.quote && quoteAuthor && (
                        <div class="etd-entry-head">
                          <span class="etd-kind-tag">
                            <span
                              class="etd-agent-dot"
                              style={{ backgroundColor: quoteAuthor.colorHex }}
                              aria-hidden="true"
                            />
                            <span>{quoteAuthor.displayName}</span>
                            <span aria-hidden="true">·</span>
                            <span>Day {entry.quote.day} board post</span>
                          </span>
                        </div>
                      )}

                      <p class={`etd-caption-copy${entry.quote ? " is-quote" : ""}`}>
                        {entry.quote ? "“" : null}
                        {segments.map((seg, i) => {
                          if (seg.kind === "text") return <span key={i}>{seg.text}</span>;
                          const agent = resolveEpisodeAgent(seg.seat, { resolveAgent });
                          return (
                            <span key={i} class="etd-agent-inline" data-seat={seg.seat}>
                              <span
                                class="etd-agent-dot"
                                style={{ backgroundColor: agent.colorHex }}
                                aria-hidden="true"
                              />
                              <span>{agent.displayName}</span>
                            </span>
                          );
                        })}
                        {entry.quote ? "”" : null}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Footer: Markdown Copy & Download */}
      <footer class="etd-footer">
        <span class="etd-footer-meta" data-testid="etd-visible-count">
          Showing {filteredEntries.length} of {allEntries.length} items
        </span>

        <div class="etd-footer-actions">
          <button
            type="button"
            class="etd-btn"
            data-testid="etd-copy-md"
            onClick={handleCopyMarkdown}
          >
            {copiedMd ? "Copied Markdown" : "Copy Markdown"}
          </button>

          <button
            type="button"
            class="etd-btn etd-btn--primary"
            data-testid="etd-download-md"
            data-featured-cta="true"
            onClick={handleDownloadMarkdown}
          >
            Download .md
          </button>
        </div>
      </footer>
    </aside>
  );
}
