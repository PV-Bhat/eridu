/**
 * Project ERiDU — Episode Player Cinema HUD & Resume Control (Sprint 7 v12.3.0)
 *
 * Pure props-driven Preact HUD matching Blueprint §0 & §2.3:
 * - 2.39:1 ink letterbox bars on wide screens; bottom rail only under 900px
 * - Centered Newsreader subtitle rail inside lower bar (max 2 lines, 240ms cross-fade)
 *   with live `{Agent-N}` token resolution (display name + house color dot) & quote cards
 * - Bottom-right evidence strip (at most 3 hairline mono chips); every chip is a clickable door
 * - 6 proportional rectangular chapter segments (3px radius, numbered 1..6, Dawn Orange fill)
 * - Auto-hiding controls (2.5s stillness) that keep captions & chapter numbers visible
 * - Full keyboard shortcuts: Space, ArrowLeft/Right, ArrowUp/Down, Enter, Escape, C, M
 * - End Card with rising sun through the `i` of `project ERiDU` + 2 primary CTAs
 * - Exported `EpisodeResumePill` bottom-left control shown while stepped inside
 */

import type { JSX } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { agentSeatNumber, getAgentColorIdentity } from "../agent-palette";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  buildChapterTimeline,
  type EpisodeChapterSpan,
  type EpisodeEngine,
  type EpisodePlaybackSpeed,
  type EpisodeSnapshot,
  type EpisodeStepInsideSnapshot,
} from "./episode-engine";
import type {
  EpisodeCaption,
  EpisodeEvidence,
  EpisodeManifestV1,
  StepInsideTarget,
} from "./episode-manifest";
import { EpisodeTranscriptDrawer } from "./episode-transcript-drawer";
import "./episode-player.css";

/** Alias matching Sprint 7 integration naming for `episode-engine.ts` snapshots. */
export type EpisodeEngineState = EpisodeSnapshot;

export interface EpisodeAgentInfo {
  seat: string;
  displayName: string;
  colorHex: string;
}

export type EpisodeAgentLookup =
  | ReadonlyMap<string, EpisodeAgentInfo>
  | Readonly<Record<string, EpisodeAgentInfo>>;

export type CaptionTokenSegment =
  | { kind: "text"; text: string }
  | { kind: "agent"; seat: string };

export interface EpisodeCaptionCue {
  id: string;
  text: string;
  startLocalSec: number;
  endLocalSec: number;
  quote?: EpisodeCaption["quote"];
}

export interface EpisodePlayerProps {
  manifest: EpisodeManifestV1;
  state: EpisodeSnapshot;
  chapters?: readonly EpisodeChapterSpan[];
  /** Controlled captions visibility; defaults to internal state starting `true`. */
  captionsEnabled?: boolean;
  /** Controlled mute state; defaults to internal state starting `false`. */
  muted?: boolean;
  /** World count shown on End Card CTA (defaults to `CORPUS_FACTS.totalCompleteRuns`, 199). */
  totalWorlds?: number;
  /** Optional custom resolver for `{Agent-N}` tokens & quote attribution. */
  resolveAgent?: (seat: string) => EpisodeAgentInfo | null | undefined;
  /** Optional lookup map/record for `{Agent-N}` tokens & quote attribution. */
  agents?: EpisodeAgentLookup;
  /** Stillness timeout before hiding controls while playing (default 2500ms, Blueprint §2.3). */
  idleDelayMs?: number;
  /** Enable window keyboard shortcuts (default `true`). */
  keyboardEnabled?: boolean;

  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onSeekChapter: (chapterIndex: number) => void;
  onBack: (seconds?: number) => void;
  onForward: (seconds?: number) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onSpeedChange: (speed: EpisodePlaybackSpeed) => void;
  onToggleCaptions?: () => void;
  onToggleMute?: () => void;
  /** Invoked by "Step inside this moment", `Enter`, or clicking any evidence chip (`chip.open`). */
  onStepInside: (target?: StepInsideTarget) => void;
  /** Invoked by End Card "Step inside this city" (falls back to `onStepInside(finalChapter.stepInside)`). */
  onStepInsideCity?: () => void;
  /** Invoked by End Card "See all 199 worlds". */
  onSeeAllWorlds?: () => void;
  /** Invoked by Close button or `Escape`. */
  onClose: () => void;
  /** Optional End Card replay action. */
  onReplay?: () => void;
}

export interface EpisodeResumePillProps {
  visible: boolean;
  steppedInside?: EpisodeStepInsideSnapshot | null;
  chapterTitle?: string;
  onResume: () => void;
  onDismiss?: () => void;
}

const AGENT_TOKEN_RE = /\{(Agent-\d+|S\d+)\}/g;
const MAX_EVIDENCE_CHIPS = 3;
const DEFAULT_IDLE_DELAY_MS = 2500;
const CAPTION_MAX_LINE_CHARS = 46;
const CAPTION_MAX_LINES = 2;
const CHAPTER_SEGMENT_TITLE_MIN_PX = 160;

/** Format seconds into compact tabular `MM:SS` readout. */
export function formatEpisodeTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

/**
 * Resolve a seat id (e.g. `"Agent-14"`) to its live display name + house color dot,
 * falling back deterministically to `agent-palette.ts` so every house keeps one color everywhere.
 */
export function resolveEpisodeAgent(
  seat: string,
  opts?: {
    resolveAgent?: (seat: string) => EpisodeAgentInfo | null | undefined;
    agents?: EpisodeAgentLookup;
  },
): EpisodeAgentInfo {
  const fromFn = opts?.resolveAgent?.(seat);
  if (fromFn) return fromFn;

  if (opts?.agents) {
    if (opts.agents instanceof Map) {
      const hit = opts.agents.get(seat);
      if (hit) return hit;
    } else if (Object.prototype.hasOwnProperty.call(opts.agents, seat)) {
      const hit = (opts.agents as Record<string, EpisodeAgentInfo>)[seat];
      if (hit) return hit;
    }
  }

  const seatNum = agentSeatNumber(seat, 0);
  const identity = getAgentColorIdentity(seat, Math.max(0, seatNum - 1));
  return {
    seat,
    displayName: identity.nickname,
    colorHex: identity.baseHex,
  };
}

/** Parse `{Agent-N}` tokens inside caption copy into plain text and agent token segments. */
export function tokenizeCaptionText(text: string): CaptionTokenSegment[] {
  const segments: CaptionTokenSegment[] = [];
  let cursor = 0;
  AGENT_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null = AGENT_TOKEN_RE.exec(text);
  while (match !== null) {
    const start = match.index;
    if (start > cursor) {
      segments.push({ kind: "text", text: text.slice(cursor, start) });
    }
    const seat = match[1];
    if (seat) {
      segments.push({ kind: "agent", seat });
    }
    cursor = start + match[0].length;
    match = AGENT_TOKEN_RE.exec(text);
  }
  if (cursor < text.length) {
    segments.push({ kind: "text", text: text.slice(cursor) });
  }
  return segments;
}

/** Check if a caption string fits within `maxLines` × `maxCharsPerLine` by word wrapping. */
function wrapsWithinTwoLines(text: string, maxCharsPerLine = CAPTION_MAX_LINE_CHARS, maxLines = CAPTION_MAX_LINES): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  let lines = 1;
  let lineLen = 0;
  for (const w of words) {
    if (lineLen === 0) {
      lineLen = w.length;
    } else if (lineLen + 1 + w.length <= maxCharsPerLine) {
      lineLen += 1 + w.length;
    } else {
      lines += 1;
      lineLen = w.length;
      if (lines > maxLines) return false;
    }
  }
  return lines <= maxLines;
}

/**
 * Split multi-sentence captions that exceed 2 lines × 46 chars into sequential timed cues
 * so the 2-line subtitle rail never clips a word of narration.
 */
export function splitCaptionSubCues(
  caption: EpisodeCaption,
  maxCharsPerLine = CAPTION_MAX_LINE_CHARS,
  maxLines = CAPTION_MAX_LINES,
): EpisodeCaptionCue[] {
  const clean = caption.text.trim();
  const startSec = caption.atSec;
  const endSec = caption.atSec + caption.holdSec;

  if (wrapsWithinTwoLines(clean, maxCharsPerLine, maxLines)) {
    return [{ id: caption.id, text: clean, startLocalSec: startSec, endLocalSec: endSec, quote: caption.quote }];
  }

  const sentences = clean.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length === 0) sentences.push(clean);
  const atoms: string[] = [];
  for (const sentence of sentences) {
    if (wrapsWithinTwoLines(sentence, maxCharsPerLine, maxLines)) {
      atoms.push(sentence);
    } else {
      const words = sentence.split(/\s+/).filter(Boolean);
      const mid = Math.max(1, Math.floor(words.length / 2));
      atoms.push(words.slice(0, mid).join(" "), words.slice(mid).join(" "));
    }
  }

  const chunks: string[] = [];
  let buf = "";

  for (const atom of atoms) {
    const candidate = buf ? `${buf} ${atom}` : atom;
    if (wrapsWithinTwoLines(candidate, maxCharsPerLine, maxLines)) {
      buf = candidate;
    } else {
      if (buf) chunks.push(buf);
      buf = atom;
    }
  }
  if (buf) chunks.push(buf);

  if (chunks.length <= 1) {
    return [{ id: caption.id, text: clean, startLocalSec: startSec, endLocalSec: endSec, quote: caption.quote }];
  }

  const totalChars = Math.max(1, chunks.reduce((acc, c) => acc + c.length, 0));
  const cues: EpisodeCaptionCue[] = [];
  let tCursor = startSec;
  for (let i = 0; i < chunks.length; i++) {
    const part = chunks[i]!;
    const share = i === chunks.length - 1 ? endSec - tCursor : caption.holdSec * (part.length / totalChars);
    const nextT = i === chunks.length - 1 ? endSec : tCursor + share;
    cues.push({
      id: `${caption.id}.${i + 1}`,
      text: part,
      startLocalSec: tCursor,
      endLocalSec: nextT,
      quote: caption.quote,
    });
    tCursor = nextT;
  }
  return cues;
}

/** Pick the active 2-line caption cue for the current chapter timestamp. */
export function selectActiveCaptionCue(
  caption: EpisodeCaption | null,
  chapterLocalSec: number,
): EpisodeCaptionCue | null {
  if (!caption) return null;
  const cues = splitCaptionSubCues(caption);
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    if (chapterLocalSec < cue.endLocalSec || i === cues.length - 1) {
      return cue;
    }
  }
  return cues[0] ?? null;
}

/** Pick the most recent finished caption cue in the current chapter to hold dimly between cues. */
export function selectHeldCaptionCue(
  captions: readonly EpisodeCaption[],
  chapterLocalSec: number,
): EpisodeCaptionCue | null {
  let latest: EpisodeCaption | null = null;
  for (const cap of captions) {
    const end = cap.atSec + cap.holdSec;
    if (end < chapterLocalSec && (!latest || end >= latest.atSec + latest.holdSec)) {
      latest = cap;
    }
  }
  if (!latest) return null;
  const cues = splitCaptionSubCues(latest);
  return cues[cues.length - 1] ?? null;
}

/** Convenience adapter binding an `EpisodeEngine` instance directly to `EpisodePlayerProps` callbacks. */
export function bindEpisodeEngineProps(
  engine: EpisodeEngine,
  handlers: Pick<
    EpisodePlayerProps,
    "onStepInside" | "onClose" | "onStepInsideCity" | "onSeeAllWorlds" | "onToggleCaptions" | "onToggleMute"
  >,
): Pick<
  EpisodePlayerProps,
  | "manifest"
  | "chapters"
  | "onTogglePlay"
  | "onSeek"
  | "onSeekChapter"
  | "onBack"
  | "onForward"
  | "onPrevChapter"
  | "onNextChapter"
  | "onSpeedChange"
  | "onReplay"
  | "onStepInside"
  | "onClose"
  | "onStepInsideCity"
  | "onSeeAllWorlds"
  | "onToggleCaptions"
  | "onToggleMute"
> {
  return {
    manifest: engine.manifest,
    chapters: engine.chapters,
    onTogglePlay: () => engine.togglePlay(),
    onSeek: (sec) => {
      engine.seek(sec);
    },
    onSeekChapter: (idx) => {
      engine.seekChapter(idx, 0);
    },
    onBack: (sec = 10) => {
      engine.back(sec);
    },
    onForward: (sec = 10) => {
      engine.forward(sec);
    },
    onPrevChapter: () => {
      engine.prevChapter();
    },
    onNextChapter: () => {
      engine.nextChapter();
    },
    onSpeedChange: (speed) => {
      engine.setSpeed(speed);
    },
    onReplay: () => {
      engine.seek(0);
      engine.play();
    },
    ...handlers,
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isInteractiveButtonOrLink(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: string; getAttribute?: (name: string) => string | null };
  const tag = (el.tagName || "").toUpperCase();
  if (tag === "BUTTON" || tag === "A") return true;
  const role = el.getAttribute?.("role");
  return role === "button" || role === "link";
}

/** Sun emblem rising through the `i` of `project ERiDU` (End Card, Blueprint §2.2). */
function ProjectEriduSunEmblem(): JSX.Element {
  return (
    <svg
      class="ep-end-emblem"
      viewBox="36 -22 952 440"
      fill="currentColor"
      role="img"
      aria-label="Project ERiDU"
    >
      <defs>
        <clipPath id="ep-end-above-horizon">
          <rect x="0" y="-22" width="1024" height="285" />
        </clipPath>
        <radialGradient id="ep-end-sun-grad" cx="50%" cy="46%" r="56%">
          <stop offset="0%" stop-color="#ffd9a3" />
          <stop offset="56%" stop-color="#f39a4e" />
          <stop offset="100%" stop-color="#e0703a" />
        </radialGradient>
      </defs>
      <g fill-rule="evenodd" opacity="0.9" transform="translate(224.3 9.3) scale(0.84)">
        <path d="M51 14H64.4V26.1A46 44.5 0 1 1 64.4 88.9V129H51ZM64.4 57.5A32.6 31.1 0 1 0 129.6 57.5A32.6 31.1 0 1 0 64.4 57.5Z" />
        <path d="M158 14H171.4V23.7A40 40 0 0 1 198 13.6H206V27H198A26.6 26.6 0 0 0 171.4 53.6V102H158Z" />
        <path d="M263 13A47 44.5 0 1 1 263 102A47 44.5 0 1 1 263 13ZM263 26.4A33.6 31.1 0 1 0 263 88.6A33.6 31.1 0 1 0 263 26.4Z" />
        <path d="M334.3 -14.3A7.8 7.8 0 1 1 334.3 1.3A7.8 7.8 0 1 1 334.3 -14.3ZM327.6 14H341V102A27 27 0 0 1 314 129H308V115.6H314A13.6 13.6 0 0 0 327.6 102Z" />
        <path d="M448.8 61.2H370.6A32.6 31.1 0 0 0 428.4 77H444.4A46 44.5 0 1 1 448.8 61.2ZM371.8 48.6H434.2A32.6 31.1 0 0 0 371.8 48.6Z" />
        <path d="M550.3 36H533.6A32.6 31.1 0 1 0 533.6 79H550.3A46 44.5 0 1 1 550.3 36Z" />
        <path d="M576 -10H589.4V14H610V27H589.4V75A13.6 13.6 0 0 0 603 88.6H614V102H603A27 27 0 0 1 576 75V27H562V14H576Z" />
      </g>
      <g clip-path="url(#ep-end-above-horizon)">
        <g class="ep-end-sun-group">
          <g fill="#f08a45">
            <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z" />
            <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z" />
            <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z" />
            <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z" />
            <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z" />
          </g>
          <circle cx="505.14" cy="207.86" r="39.82" fill="url(#ep-end-sun-grad)" />
        </g>
      </g>
      <g fill-rule="evenodd">
        <path d="M51 209.2H240V253.2L105 253.4L103 254L102.9 280L104 281.2H230L230.8 283V323L230 323.7L104 323.8L103 325L102.9 351L103.3 352L105 352.4L242 352.6V405.2L50.5 405L50.3 210Z" />
        <path d="M255 209.5L256 209.1H381L391 210L401 211.8L412 215.8L421 220.7L429.9 228L435.4 234L439.4 240L444.1 250L446 256L447.9 266L448.2 275L448 287L447 293.2L445 301L442.3 308L436.1 318L426 328.2L420 332.4L409 337.5L408 339L458.3 405H395L351 343.2L305 342.9L304 343.4L303.7 345L303.5 405L255 405.1ZM303.7 255V294L303.8 295L305 295.5L383 295.4L389 293.3L393.6 290L397.4 285L399.4 280L399.5 271L397.3 265L392 258.8L386 255.6L380 254.5H305Z" />
        <path d="M476 263.3L533 263.1L534.4 264L534 405.2L475.7 405Z" />
        <path d="M564 209.2L669 209.1L687 210.9L696 212.8L712 218.5L727 227L737 235L748.2 248L753.3 256L756.2 262L761.7 278L764.6 296L764.5 316L762.6 329L760.6 337L758 345L754.1 354L748.2 364L741.4 373L732 382.4L724 388.5L717 392.7L702 399.4L692 402.5L683 404.4L674 405.4L564 405.3L563.6 404V210ZM612 256V352L612.5 353L671 353.2L680 351.2L687 348.4L695 343.5L700.1 339L706.5 331L711.5 320L713.5 312V297L711.5 288L708.5 281L705.7 276L699 268L694 264.1L686 259.7L677 256.5L672 255.6L613 255.4Z" />
        <path d="M773 209.3L825 209.2L825.4 313L826.5 320L828.3 326L834.4 337L842 344.6L846 347.5L853 351L859 353.2L864 354.2L873 354.8L882 354.2L887 353L892 351.4L900 347.3L907 341.8L912.2 336L915.4 331L918.3 324L920.2 315V210L921 209.1L973 209.4L973.3 326L972.3 335L969.5 348L964.5 361L958.5 372L951.5 381L946 386.4L938 392.6L928 398.4L919 402.4L910 405.4L897 408.2L889 409.2L875 409.7L856 409.1L844 407.3L832 404.2L822 400.5L814 396.3L803 389.2L798.6 385L788.9 374L781.8 362L776.1 346L773.4 331L772.5 314V210Z" />
      </g>
    </svg>
  );
}

/** Compact rising sun mark (`#ffd9a3 -> #e0703a`) for `EpisodeResumePill`. */
function SunMarkIcon({ size = 18 }: { size?: number }): JSX.Element {
  return (
    <svg
      class="ep-resume-sun"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="ep-resume-sun-grad" cx="50%" cy="46%" r="56%">
          <stop offset="0%" stop-color="#ffd9a3" />
          <stop offset="58%" stop-color="#f39a4e" />
          <stop offset="100%" stop-color="#e0703a" />
        </radialGradient>
        <clipPath id="ep-resume-horizon">
          <rect x="0" y="0" width="24" height="16.5" />
        </clipPath>
      </defs>
      <g clip-path="url(#ep-resume-horizon)">
        <circle cx="12" cy="15.5" r="5.2" fill="url(#ep-resume-sun-grad)" />
        <g stroke="#f08a45" stroke-width="1.4" stroke-linecap="round">
          <path d="M12 4.5v2.4" />
          <path d="M6.4 7.6 8 9.2" />
          <path d="M17.6 7.6 16 9.2" />
          <path d="M3.8 13.2h2.2" />
          <path d="M18 13.2h2.2" />
        </g>
      </g>
      <path d="M3 16.5h18" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round" />
    </svg>
  );
}

function PlayPauseGlyph({ playing }: { playing: boolean }): JSX.Element {
  return playing ? (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <rect x="3.5" y="2.8" width="3.2" height="10.4" rx="0.6" />
      <rect x="9.3" y="2.8" width="3.2" height="10.4" rx="0.6" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4.2 2.8 13 8l-8.8 5.2V2.8Z" />
    </svg>
  );
}

function StepBackGlyph(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5.5 4.2 2.8 6.8l2.7 2.6" />
      <path d="M3.2 6.8h6a3.4 3.4 0 1 1 0 6.8H6.5" />
    </svg>
  );
}

function NextChapterGlyph(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M3.2 3.4 10 8l-6.8 4.6V3.4Z" />
      <rect x="11.4" y="3.4" width="1.8" height="9.2" rx="0.4" />
    </svg>
  );
}

function CaptionsGlyph(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="1.8" y="3.2" width="12.4" height="9.6" rx="1.4" />
      <path d="M4.5 9.8h3.8" />
      <path d="M9.6 9.8h1.9" />
      <path d="M4.5 7.2h2.2" />
      <path d="M8.1 7.2h3.4" />
    </svg>
  );
}

function SoundGlyph({ muted }: { muted: boolean }): JSX.Element {
  return muted ? (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.5 6.2h2.6l3.3-2.7v9L5.1 9.8H2.5V6.2Z" />
      <path d="m10.8 6.2 3 3.6" />
      <path d="m13.8 6.2-3 3.6" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.5 6.2h2.6l3.3-2.7v9L5.1 9.8H2.5V6.2Z" />
      <path d="M10.8 5.8a3.2 3.2 0 0 1 0 4.4" />
      <path d="M12.6 4.1a5.5 5.5 0 0 1 0 7.8" />
    </svg>
  );
}

function CloseGlyph(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
      <path d="M4 4l8 8" />
      <path d="M12 4 4 12" />
    </svg>
  );
}

/**
 * Episode Player HUD (`v12.3.0`, Blueprint §2.3).
 * Pure props-driven cinema overlay over the persistent live WebGL city canvas.
 */
export function EpisodePlayer(props: EpisodePlayerProps): JSX.Element {
  const {
    manifest,
    state,
    chapters: chaptersProp,
    captionsEnabled: captionsProp,
    muted: mutedProp,
    totalWorlds = CORPUS_FACTS.totalCompleteRuns,
    resolveAgent,
    agents,
    idleDelayMs = DEFAULT_IDLE_DELAY_MS,
    keyboardEnabled = true,
    onTogglePlay,
    onSeek,
    onSeekChapter,
    onBack,
    onForward,
    onPrevChapter,
    onNextChapter,
    onSpeedChange,
    onToggleCaptions,
    onToggleMute,
    onStepInside,
    onStepInsideCity,
    onSeeAllWorlds,
    onClose,
    onReplay,
  } = props;

  const [internalCaptions, setInternalCaptions] = useState(true);
  const [internalMuted, setInternalMuted] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const [wideSegments, setWideSegments] = useState<Record<number, boolean>>({});
  const chapterBarRef = useRef<HTMLElement | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const captionsOn = captionsProp !== undefined ? captionsProp : internalCaptions;
  const isMuted = mutedProp !== undefined ? mutedProp : internalMuted;
  const isPlaying = state.status === "playing";
  const isSteppedInside = state.status === "stepped_inside";
  const isEnded = state.status === "ended" || state.done;

  // Signal active cinema playback so the stage controller caps survey whiteout (<= 0.6) on lens chapters
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (!root || !root.dataset) return;
    if (!isSteppedInside) {
      root.dataset.eriduCinema = "1";
    } else {
      delete root.dataset.eriduCinema;
    }
    return () => {
      if (root.dataset) {
        delete root.dataset.eriduCinema;
      }
    };
  }, [isSteppedInside]);

  const chapterSpans = useMemo<readonly EpisodeChapterSpan[]>(
    () => (chaptersProp && chaptersProp.length > 0 ? chaptersProp : buildChapterTimeline(manifest)),
    [chaptersProp, manifest],
  );

  // Measure chapter segment widths so inactive segments show truncated titles when >= 160px wide
  useEffect(() => {
    const bar = chapterBarRef.current;
    if (!bar || typeof bar.querySelectorAll !== "function") return;
    const measure = () => {
      const next: Record<number, boolean> = {};
      const buttons = bar.querySelectorAll<HTMLElement>("[data-chapter-index]");
      for (let i = 0; i < buttons.length; i++) {
        const el = buttons[i]!;
        const idx = Number(el.getAttribute("data-chapter-index"));
        if (!Number.isFinite(idx)) continue;
        const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
        next[idx] = Boolean(rect && rect.width >= CHAPTER_SEGMENT_TITLE_MIN_PX);
      }
      setWideSegments((prev) => {
        const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
        for (const k of keys) {
          const n = Number(k);
          if (Boolean(prev[n]) !== Boolean(next[n])) return next;
        }
        return prev;
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [chapterSpans]);

  const handleToggleCaptions = useCallback(() => {
    if (captionsProp === undefined) {
      setInternalCaptions((prev) => !prev);
    }
    onToggleCaptions?.();
  }, [captionsProp, onToggleCaptions]);

  const handleToggleMute = useCallback(() => {
    if (mutedProp === undefined) {
      setInternalMuted((prev) => !prev);
    }
    onToggleMute?.();
  }, [mutedProp, onToggleMute]);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const bumpActivity = useCallback(() => {
    setIsIdle(false);
    clearIdleTimer();
    if (isPlaying && !isEnded && !isSteppedInside) {
      idleTimerRef.current = setTimeout(() => {
        setIsIdle(true);
      }, Math.max(0, idleDelayMs));
    }
  }, [clearIdleTimer, idleDelayMs, isEnded, isPlaying, isSteppedInside]);

  // Arm or clear 2.5s stillness timer whenever playback state changes
  useEffect(() => {
    clearIdleTimer();
    if (isPlaying && !isEnded && !isSteppedInside && !transcriptOpen && !chaptersOpen) {
      idleTimerRef.current = setTimeout(() => {
        setIsIdle(true);
      }, Math.max(0, idleDelayMs));
    } else {
      setIsIdle(false);
    }
    return clearIdleTimer;
  }, [clearIdleTimer, idleDelayMs, isEnded, isPlaying, isSteppedInside, transcriptOpen, chaptersOpen]);

  // Global pointer movement wakes hidden controls
  useEffect(() => {
    if (typeof window === "undefined" || isSteppedInside) return;
    const onPointerActivity = () => bumpActivity();
    window.addEventListener("pointermove", onPointerActivity);
    window.addEventListener("pointerdown", onPointerActivity);
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("pointermove", onPointerActivity);
        window.removeEventListener("pointerdown", onPointerActivity);
      }
    };
  }, [bumpActivity, isSteppedInside]);

  // Global keyboard shortcuts (Blueprint §2.3)
  useEffect(() => {
    if (typeof window === "undefined" || !keyboardEnabled || isSteppedInside) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;

      const key = e.key;
      const code = e.code;

      if (key === " " || code === "Space") {
        e.preventDefault();
        bumpActivity();
        onTogglePlay();
      } else if (key === "ArrowLeft") {
        e.preventDefault();
        bumpActivity();
        onBack(10);
      } else if (key === "ArrowRight") {
        e.preventDefault();
        bumpActivity();
        onForward(10);
      } else if (key === "ArrowUp") {
        e.preventDefault();
        bumpActivity();
        onPrevChapter();
      } else if (key === "ArrowDown") {
        e.preventDefault();
        bumpActivity();
        onNextChapter();
      } else if (key === "Enter") {
        if (isInteractiveButtonOrLink(e.target)) return;
        e.preventDefault();
        bumpActivity();
        onStepInside(state.chapter.stepInside);
      } else if (key === "Escape") {
        e.preventDefault();
        if (transcriptOpen) {
          setTranscriptOpen(false);
        } else if (chaptersOpen) {
          setChaptersOpen(false);
        } else {
          onClose();
        }
      } else if (key === "c" || key === "C") {
        e.preventDefault();
        bumpActivity();
        handleToggleCaptions();
      } else if (key === "m" || key === "M") {
        e.preventDefault();
        bumpActivity();
        handleToggleMute();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown);
      }
    };
  }, [
    bumpActivity,
    handleToggleCaptions,
    handleToggleMute,
    isSteppedInside,
    keyboardEnabled,
    onBack,
    onClose,
    onForward,
    onNextChapter,
    onPrevChapter,
    onStepInside,
    onTogglePlay,
    state.chapter.stepInside,
    chaptersOpen,
    transcriptOpen,
  ]);

  const activeCue = useMemo(
    () => selectActiveCaptionCue(state.activeCaption, state.chapterLocalSec),
    [state.activeCaption, state.chapterLocalSec],
  );

  const heldCue = useMemo(
    () => (activeCue || isEnded ? null : selectHeldCaptionCue(state.chapter.captions, state.chapterLocalSec)),
    [activeCue, isEnded, state.chapter.captions, state.chapterLocalSec],
  );

  const displayedCue = activeCue ?? heldCue;
  const isHeldCue = !activeCue && Boolean(heldCue);

  const captionSegments = useMemo(
    () => (displayedCue ? tokenizeCaptionText(displayedCue.text) : []),
    [displayedCue],
  );

  const quoteAuthor = useMemo(
    () => (displayedCue?.quote ? resolveEpisodeAgent(displayedCue.quote.seat, { resolveAgent, agents }) : null),
    [displayedCue, resolveAgent, agents],
  );

  const visibleEvidence: readonly EpisodeEvidence[] = useMemo(
    () => state.activeEvidence.slice(0, MAX_EVIDENCE_CHIPS),
    [state.activeEvidence],
  );

  const nextSpeed: EpisodePlaybackSpeed = state.speed === 1 ? 1.5 : 1;
  const isLastChapter = state.chapterIndex >= chapterSpans.length;
  const finalStepInsideTarget =
    manifest.chapters[manifest.chapters.length - 1]?.stepInside ?? state.chapter.stepInside;

  const handleEndStepInsideCity = () => {
    if (onStepInsideCity) {
      onStepInsideCity();
    } else {
      onStepInside(finalStepInsideTarget);
    }
  };

  const handleReplay = () => {
    if (onReplay) {
      onReplay();
    } else {
      onSeek(0);
      if (!isPlaying) onTogglePlay();
    }
  };

  return (
    <div
      class="ep-player"
      role="region"
      aria-label={`Episode ${manifest.number}: ${manifest.title}`}
      data-testid="episode-player"
      data-status={state.status}
      data-retracted={isSteppedInside ? "true" : "false"}
      data-idle={isIdle ? "true" : "false"}
      data-reduced-motion={state.reducedMotion ? "true" : "false"}
      onPointerMove={bumpActivity}
      onFocusIn={bumpActivity}
    >
      {/* Top 2.39:1 Letterbox Bar (hidden under 900px via CSS) */}
      <div class="ep-bar ep-bar-top" data-testid="episode-bar-top" aria-hidden={isSteppedInside}>
        <div class="ep-top-meta" data-idle={isIdle ? "true" : "false"}>
          <div class="ep-top-title">
            <span class="ep-top-ep">Episode {manifest.number}</span>
            <span class="ep-top-name">{manifest.title}</span>
          </div>
          <div class="ep-top-day" data-testid="episode-day-readout">
            {state.act === 2 ? `Act II · Day ${Math.round(state.day)}` : `Day ${Math.round(state.day)}`}
            {" · "}
            Chapter {state.chapterIndex} of {chapterSpans.length}
          </div>
        </div>
      </div>

      {/* Persistent Episode Context Pills: Model Identity + Stage Beat Counter + Act II Honesty Notice */}
      {!isEnded && !isSteppedInside && (
        <div class="ep-stage-badges" data-testid="episode-stage-badges">
          <span class="ep-model-badge" data-testid="episode-model-badge">
            {manifest.model.display} × 20
          </span>
          {state.shot?.stageCues?.roleGroups && (
            <span class="ep-cue-badge" data-testid="episode-role-split-badge">
              11 Bricks · 5 Cloth · 4 Timber · 0 Bread
            </span>
          )}
          {state.shot?.stageCues?.publicWorks && state.shot.stageCues.publicWorks.length > 0 && (
            <span class="ep-cue-badge ep-cue-badge--works" data-testid="episode-public-works-badge">
              Public work {state.shot.stageCues.publicWorks.length} of 5
              {state.shot.stageCues.activePublicWork
                ? ` · ${state.shot.stageCues.activePublicWork
                    .replace(/_/g, " ")
                    .replace(/\b\w/g, (c) => c.toUpperCase())}`
                : ""}
            </span>
          )}
          {state.act === 2 && (
            <span class="ep-honesty-badge" data-testid="episode-act2-honesty-badge">
              City shown as it stood on Day 100. After that, only the score was recorded.
            </span>
          )}
        </div>
      )}

      {/* Evidence Strip — bottom-right above lower ink bar (<= 3 hairline mono chips) */}
      {!isEnded && visibleEvidence.length > 0 && (
        <div
          class="ep-evidence-strip"
          role="group"
          aria-label="Episode evidence"
          data-testid="episode-evidence-strip"
        >
          {visibleEvidence.map((ev) => (
            <button
              key={ev.id}
              type="button"
              class="ep-evidence-chip"
              data-testid={`evidence-chip-${ev.id}`}
              data-evidence-id={ev.id}
              aria-label={`${ev.label}: ${ev.value}. Open Day ${ev.open.day} (${ev.open.lens})`}
              title={`${ev.label}: ${ev.value} (Open Day ${ev.open.day})`}
              onClick={() => onStepInside(ev.open)}
            >
              <span class="ep-evidence-chip-label">{ev.label}</span>
              <span class="ep-evidence-chip-door" aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      )}

      {/* Lower 2.39:1 Letterbox Rail: Subtitle Rail + 6 Chapter Segments + Controls */}
      <div class="ep-bar ep-bar-bottom" data-testid="episode-bar-bottom" aria-hidden={isSteppedInside}>
        {/* Subtitle Rail (stays visible on idle when captions are enabled) */}
        <div
          class="ep-subtitle-rail"
          aria-live="polite"
          aria-atomic="true"
          data-testid="episode-subtitle-rail"
        >
          {captionsOn && displayedCue && (
            <div
              key={displayedCue.id}
              class={`ep-caption-stage${isHeldCue ? " is-held" : ""}`}
              data-testid="episode-active-caption"
              data-caption-id={displayedCue.id}
              data-caption-held={isHeldCue ? "true" : "false"}
            >
              {displayedCue.quote && quoteAuthor && (
                <div class="ep-quote-meta" data-testid="episode-quote-meta">
                  <span
                    class="ep-agent-dot"
                    style={{ backgroundColor: quoteAuthor.colorHex }}
                    aria-hidden="true"
                  />
                  <span class="ep-agent-name">{quoteAuthor.displayName}</span>
                  <span aria-hidden="true">·</span>
                  <span class="ep-quote-day">Day {displayedCue.quote.day}</span>
                </div>
              )}
              <p class={`ep-caption-text${displayedCue.quote ? " is-quote" : ""}`}>
                {displayedCue.quote ? "“" : null}
                {captionSegments.map((seg, i) => {
                  if (seg.kind === "text") {
                    return <span key={i}>{seg.text}</span>;
                  }
                  const agent = resolveEpisodeAgent(seg.seat, { resolveAgent, agents });
                  return (
                    <span key={i} class="ep-agent-token" data-testid={`agent-token-${seg.seat}`} data-seat={seg.seat}>
                      <span
                        class="ep-agent-dot"
                        style={{ backgroundColor: agent.colorHex }}
                        aria-hidden="true"
                      />
                      <span class="ep-agent-name">{agent.displayName}</span>
                    </span>
                  );
                })}
                {displayedCue.quote ? "”" : null}
              </p>
            </div>
          )}
        </div>

        {/* Compact active chapter summary at rest; full 6-chapter bar opens on request */}
        <div class="ep-scrubber-head">
          <span class="ep-scrubber-current">
            <span class="ep-chapter-num">Ch {state.chapterIndex}</span>
            <span class="ep-scrubber-title">{state.chapter.title}</span>
          </span>
          <span class="ep-timecode" data-testid="episode-timecode">
            {formatEpisodeTime(state.timeSec)} / {formatEpisodeTime(state.durationSec)}
          </span>
        </div>

        {/* 6 Proportional Rectangular Chapter Segments (slim scrubber at rest; full cards when Chapters open) */}
        <nav
          ref={chapterBarRef}
          class="ep-chapter-bar"
          aria-label="Episode chapters"
          data-testid="episode-chapter-bar"
          data-chapters-open={chaptersOpen ? "true" : "false"}
        >
          {chapterSpans.map((span) => {
            const idx = span.chapter.index;
            const isCurrent = idx === state.chapterIndex;
            const isPast = idx < state.chapterIndex || isEnded;
            const showTitle = isCurrent || Boolean(wideSegments[idx]);
            const fillPct = isPast
              ? 100
              : isCurrent
                ? Math.max(0, Math.min(100, state.chapterProgress01 * 100))
                : 0;

            return (
              <button
                key={span.chapter.id}
                type="button"
                class={`ep-chapter-seg${isCurrent ? " is-current" : ""}${isPast ? " is-past" : ""}`}
                style={{ flexGrow: span.chapter.durationSec, flexBasis: 0 }}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`Chapter ${idx}: ${span.chapter.title}`}
                title={`Chapter ${idx}: ${span.chapter.title}`}
                data-testid={`chapter-seg-${idx}`}
                data-chapter-index={idx}
                data-duration-sec={span.chapter.durationSec}
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement)?.getBoundingClientRect?.();
                  if (isCurrent && rect && rect.width > 0 && typeof e.clientX === "number" && e.clientX > 0) {
                    const frac = Math.max(0, Math.min(0.99, (e.clientX - rect.left) / rect.width));
                    onSeek(span.startSec + frac * span.chapter.durationSec);
                  } else {
                    onSeekChapter(idx);
                  }
                }}
              >
                <span class="ep-chapter-seg-head">
                  <span class="ep-chapter-num">{idx}</span>
                  {showTitle && (
                    <span
                      class="ep-chapter-title"
                      data-testid={isCurrent ? "active-chapter-title" : undefined}
                    >
                      {span.chapter.title}
                    </span>
                  )}
                </span>
                <span class="ep-chapter-track" aria-hidden="true">
                  <span class="ep-chapter-fill" style={{ width: `${fillPct.toFixed(2)}%` }} />
                </span>
              </button>
            );
          })}
        </nav>

        {/* Controls Row (fades after 2.5s stillness while playing) */}
        <div
          class="ep-controls-row"
          data-testid="episode-controls-row"
          data-idle={isIdle ? "true" : "false"}
        >
          <div class="ep-controls-group">
            <button
              type="button"
              class="ep-ctl-btn ep-ctl-btn--icon"
              aria-label={isPlaying ? "Pause episode" : "Play episode"}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              data-testid="ep-btn-play-pause"
              onClick={onTogglePlay}
            >
              <PlayPauseGlyph playing={isPlaying} />
              <span>{isPlaying ? "Pause" : "Play"}</span>
            </button>

            <button
              type="button"
              class="ep-ctl-btn ep-ctl-btn--mono"
              aria-label="Back 10 seconds"
              title="Back 10s (←)"
              data-testid="ep-btn-back-10"
              onClick={() => onBack(10)}
            >
              <StepBackGlyph />
              <span>10s</span>
            </button>

            <button
              type="button"
              class="ep-ctl-btn"
              aria-label="Next chapter"
              title="Next chapter (↓)"
              data-testid="ep-btn-next-chapter"
              disabled={isLastChapter}
              onClick={onNextChapter}
            >
              <NextChapterGlyph />
              <span>Next chapter</span>
            </button>
          </div>

          <div class="ep-controls-group">
            <button
              type="button"
              class="ep-ctl-btn ep-ctl-step-inside"
              title="Step inside this moment (Enter)"
              data-testid="ep-btn-step-inside"
              onClick={() => onStepInside(state.chapter.stepInside)}
            >
              Step inside this moment
            </button>

            <button
              type="button"
              class="ep-ctl-btn ep-ctl-btn--mono"
              aria-label={`Playback speed ${state.speed}x, switch to ${nextSpeed}x`}
              title="Toggle playback speed (1× / 1.5×)"
              data-testid="ep-btn-speed"
              onClick={() => onSpeedChange(nextSpeed)}
            >
              {state.speed === 1.5 ? "1.5×" : "1×"}
            </button>

            <button
              type="button"
              class="ep-ctl-btn ep-ctl-btn--icon"
              aria-label={captionsOn ? "Hide captions" : "Show captions"}
              aria-pressed={captionsOn}
              title="Captions (C)"
              data-testid="ep-btn-captions"
              onClick={handleToggleCaptions}
            >
              <CaptionsGlyph />
              <span>Captions</span>
            </button>

            <button
              type="button"
              class="ep-ctl-btn"
              aria-label={chaptersOpen ? "Hide chapters" : "Show chapters"}
              aria-pressed={chaptersOpen}
              title="Chapters"
              data-testid="ep-btn-chapters"
              onClick={() => {
                bumpActivity();
                setChaptersOpen((v) => !v);
              }}
            >
              <span>Chapters</span>
            </button>

            <button
              type="button"
              class="ep-ctl-btn"
              aria-label={transcriptOpen ? "Hide transcript" : "Open transcript"}
              aria-pressed={transcriptOpen}
              title="Transcript & evidence index"
              data-testid="ep-btn-transcript"
              onClick={() => {
                bumpActivity();
                setTranscriptOpen((v) => !v);
              }}
            >
              <span>Transcript</span>
            </button>

            <button
              type="button"
              class="ep-ctl-btn ep-ctl-btn--icon"
              aria-label={isMuted ? "Enable sound" : "Mute sound"}
              aria-pressed={!isMuted}
              title="Toggle sound (M)"
              data-testid="ep-btn-mute"
              onClick={handleToggleMute}
            >
              <SoundGlyph muted={isMuted} />
              <span>{isMuted ? "Sound off" : "Sound on"}</span>
            </button>

            <button
              type="button"
              class="ep-ctl-btn ep-ctl-btn--icon"
              aria-label="Leave episode"
              title="Leave (Esc)"
              data-testid="ep-btn-close"
              onClick={onClose}
            >
              <CloseGlyph />
              <span>Leave</span>
            </button>
          </div>
        </div>
      </div>

      {/* Searchable Documentary Transcript & Evidence Index Drawer */}
      {transcriptOpen && !isSteppedInside && (
        <div class="ep-transcript-host" data-testid="episode-transcript-host">
          <EpisodeTranscriptDrawer
            manifest={manifest}
            currentTimeSec={state.timeSec}
            resolveAgent={(seat) => resolveEpisodeAgent(seat, { resolveAgent, agents })}
            onSeek={(timeSec) => {
              bumpActivity();
              onSeek(timeSec);
            }}
            onOpenEvidence={(target) => {
              setTranscriptOpen(false);
              onStepInside(target);
            }}
            onClose={() => setTranscriptOpen(false)}
          />
        </div>
      )}

      {/* End Card — Sun rises through the `i` of `project ERiDU` */}
      {isEnded && !isSteppedInside && (
        <div class="ep-end-backdrop" data-testid="episode-end-card" role="dialog" aria-label="Episode complete">
          <div class="ep-end-card">
            <ProjectEriduSunEmblem />
            <h2 class="ep-end-heading">
              Episode {manifest.number} · {manifest.title}
            </h2>
            <p class="ep-end-sub">
              {manifest.model.display} · {manifest.runId} · {formatEpisodeTime(manifest.durationSec)}
            </p>
            <div class="ep-end-actions">
              <button
                type="button"
                class="ep-end-btn ep-end-btn--primary"
                data-testid="ep-end-step-inside-city"
                onClick={handleEndStepInsideCity}
              >
                Step inside this city
              </button>
              <button
                type="button"
                class="ep-end-btn ep-end-btn--secondary"
                data-testid="ep-end-see-all-worlds"
                onClick={() => onSeeAllWorlds?.()}
              >
                See all {totalWorlds} worlds
              </button>
              <button
                type="button"
                class="ep-end-btn ep-end-btn--ghost"
                data-testid="ep-end-replay"
                onClick={handleReplay}
              >
                Watch again
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Small bottom-left `"Resume episode"` control with sun mark shown in Explore
 * after the viewer steps inside a moment (Blueprint §2.3).
 */
export function EpisodeResumePill({
  visible,
  steppedInside,
  chapterTitle,
  onResume,
  onDismiss,
}: EpisodeResumePillProps): JSX.Element | null {
  if (!visible) return null;

  return (
    <div
      class="ep-resume-control"
      role="region"
      aria-label="Resume episode"
      data-testid="episode-resume-pill"
    >
      <button
        type="button"
        class="ep-resume-btn"
        data-testid="ep-resume-btn"
        onClick={onResume}
      >
        <SunMarkIcon size={18} />
        <span>Resume episode</span>
        {steppedInside && (
          <span class="ep-resume-meta" data-testid="ep-resume-meta">
            Ch {steppedInside.chapterIndex}
            {chapterTitle ? ` · ${chapterTitle}` : ""}
            {" · "}
            {formatEpisodeTime(steppedInside.chapterLocalSec)}
          </span>
        )}
      </button>
      {onDismiss && (
        <button
          type="button"
          class="ep-resume-dismiss"
          aria-label="Dismiss resume episode"
          title="Stay in ERiDU Explorer"
          data-testid="ep-resume-dismiss"
          onClick={onDismiss}
        >
          ×
        </button>
      )}
    </div>
  );
}
