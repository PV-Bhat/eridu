/**
 * Project ERiDU — Deterministic 4K Cinema Render Plan, WebVTT & FFmpeg Builder (Sprint 7 v12.3.0)
 *
 * Pure ES2022 module (zero Node imports) shared by tests and mirrored in
 * `viewer/scripts/render-episode-4k.mjs` for deterministic episode/storyboard 4K capture.
 */

import { getStoryboardDurationSec, type EriduStoryboardV1, type StoryboardRenderTier } from "../storyboard";
import { buildChapterTimeline } from "./episode-engine";
import type { EpisodeManifestV1 } from "./episode-manifest";

export type EpisodeRenderPresetId = "1080p" | "4k";

export interface EpisodeRenderPreset {
  id: EpisodeRenderPresetId;
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  defaultFps: number;
  tier: StoryboardRenderTier;
}

export const EPISODE_RENDER_PRESETS: Readonly<Record<EpisodeRenderPresetId, EpisodeRenderPreset>> = {
  "1080p": {
    id: "1080p",
    width: 1920,
    height: 1080,
    cssWidth: 1920,
    cssHeight: 1080,
    dpr: 1,
    defaultFps: 30,
    tier: "cinema_4k",
  },
  "4k": {
    id: "4k",
    width: 3840,
    height: 2160,
    cssWidth: 1920,
    cssHeight: 1080,
    dpr: 2,
    defaultFps: 30,
    tier: "cinema_4k",
  },
};

export interface EpisodeRenderCliOptions {
  input: string | null;
  outDir: string | null;
  preset: EpisodeRenderPresetId;
  fps: number | null;
  chapter: number | null;
  startSec: number | null;
  endSec: number | null;
  vtt: boolean;
  burnSubtitles: boolean;
  prores: boolean;
  framesOnly: boolean;
  audioPath: string | null;
  url: string | null;
  browser: string | null;
  ffmpeg: string | null;
  dryRun: boolean;
  help: boolean;
}

export interface ChapterFrameRange {
  index: number;
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  startFrame: number;
  endFrame: number;
  frameCount: number;
}

export interface EpisodeRenderPlan {
  kind: "episode" | "storyboard";
  id: string;
  title: string;
  runId: string;
  preset: EpisodeRenderPresetId;
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  fps: number;
  tier: StoryboardRenderTier;
  totalDurationSec: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  startFrame: number;
  endFrame: number;
  frameCount: number;
  chapters: ChapterFrameRange[];
}

export function parseEpisodeRenderArgs(argv: readonly string[]): EpisodeRenderCliOptions {
  const opts: EpisodeRenderCliOptions = {
    input: null,
    outDir: null,
    preset: "4k",
    fps: null,
    chapter: null,
    startSec: null,
    endSec: null,
    vtt: false,
    burnSubtitles: false,
    prores: false,
    framesOnly: false,
    audioPath: null,
    url: null,
    browser: null,
    ffmpeg: null,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--dry-run") {
      opts.dryRun = true;
    } else if (a === "--vtt") {
      opts.vtt = true;
    } else if (a === "--burn-subtitles") {
      opts.burnSubtitles = true;
      opts.vtt = true;
    } else if (a === "--prores") {
      opts.prores = true;
    } else if (a === "--frames-only") {
      opts.framesOnly = true;
    } else if (a === "--preset" && i + 1 < argv.length) {
      const val = argv[++i]!.toLowerCase();
      opts.preset = val === "1080p" ? "1080p" : "4k";
    } else if (a === "--fps" && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1 && n <= 120) opts.fps = Math.round(n);
    } else if (a === "--chapter" && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isInteger(n) && n >= 1) opts.chapter = n;
    } else if ((a === "--start" || a === "--start-sec") && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 0) opts.startSec = n;
    } else if ((a === "--end" || a === "--end-sec") && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) opts.endSec = n;
    } else if ((a === "--out" || a === "--out-dir") && i + 1 < argv.length) {
      opts.outDir = argv[++i]!;
    } else if (a === "--audio" && i + 1 < argv.length) {
      opts.audioPath = argv[++i]!;
    } else if (a === "--url" && i + 1 < argv.length) {
      opts.url = argv[++i]!;
    } else if (a === "--browser" && i + 1 < argv.length) {
      opts.browser = argv[++i]!;
    } else if (a === "--ffmpeg" && i + 1 < argv.length) {
      opts.ffmpeg = argv[++i]!;
    } else if ((a === "--episode" || a === "--storyboard" || a === "--input") && i + 1 < argv.length) {
      opts.input = argv[++i]!;
    } else if (!a.startsWith("-") && !opts.input) {
      opts.input = a;
    }
  }

  return opts;
}

function isEpisodeManifest(doc: EpisodeManifestV1 | EriduStoryboardV1): doc is EpisodeManifestV1 {
  return Array.isArray((doc as EpisodeManifestV1).chapters);
}

/**
 * Compute deterministic frame counts, slice bounds, and per-chapter frame ranges
 * for either an `EpisodeManifestV1` or an `EriduStoryboardV1`.
 */
export function computeEpisodeRenderPlan(
  doc: EpisodeManifestV1 | EriduStoryboardV1,
  opts: Partial<Pick<EpisodeRenderCliOptions, "preset" | "fps" | "chapter" | "startSec" | "endSec">> = {},
): EpisodeRenderPlan {
  const presetSpec = EPISODE_RENDER_PRESETS[opts.preset === "1080p" ? "1080p" : "4k"];
  const fps = opts.fps && Number.isFinite(opts.fps) && opts.fps > 0 ? Math.round(opts.fps) : presetSpec.defaultFps;

  let kind: "episode" | "storyboard" = "storyboard";
  let id = "storyboard";
  let title = doc.title || "Project ERiDU";
  let runId = doc.runId || "astra-castle-n20-02";
  let totalDurationSec = 0;
  let chapters: ChapterFrameRange[] = [];

  if (isEpisodeManifest(doc)) {
    kind = "episode";
    id = doc.id;
    title = doc.title;
    runId = doc.runId;
    const spans = buildChapterTimeline(doc);
    totalDurationSec = spans.length > 0 ? spans[spans.length - 1]!.endSec : doc.durationSec;
    chapters = spans.map((sp) => {
      const sf = Math.round(sp.startSec * fps);
      const ef = Math.round(sp.endSec * fps);
      return {
        index: sp.chapter.index,
        id: sp.chapter.id,
        title: sp.chapter.title,
        startSec: sp.startSec,
        endSec: sp.endSec,
        startFrame: sf,
        endFrame: ef,
        frameCount: Math.max(1, ef - sf),
      };
    });
  } else {
    totalDurationSec = getStoryboardDurationSec(doc);
  }

  let startSec = 0;
  let endSec = totalDurationSec;

  if (opts.chapter != null && chapters.length > 0) {
    const target = chapters.find((c) => c.index === opts.chapter);
    if (!target) {
      throw new Error(`Chapter ${opts.chapter} not found (available: 1..${chapters.length}).`);
    }
    startSec = target.startSec;
    endSec = target.endSec;
  }

  if (opts.startSec != null && Number.isFinite(opts.startSec)) {
    startSec = Math.max(0, Math.min(totalDurationSec, opts.startSec));
  }
  if (opts.endSec != null && Number.isFinite(opts.endSec)) {
    endSec = Math.max(startSec, Math.min(totalDurationSec, opts.endSec));
  }

  const durationSec = Math.max(0, Number((endSec - startSec).toFixed(4)));
  const startFrame = Math.round(startSec * fps);
  const endFrame = Math.max(startFrame + 1, Math.round(endSec * fps));
  const frameCount = Math.max(1, endFrame - startFrame);

  return {
    kind,
    id,
    title,
    runId,
    preset: presetSpec.id,
    width: presetSpec.width,
    height: presetSpec.height,
    cssWidth: presetSpec.cssWidth,
    cssHeight: presetSpec.cssHeight,
    dpr: presetSpec.dpr,
    fps,
    tier: presetSpec.tier,
    totalDurationSec,
    startSec,
    endSec,
    durationSec,
    startFrame,
    endFrame,
    frameCount,
    chapters,
  };
}

function formatVttTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/** Generate a clean WebVTT subtitle file from an `EpisodeManifestV1` (optionally shifted to a chapter slice). */
export function generateEpisodeVtt(
  manifest: EpisodeManifestV1,
  opts: { startSec?: number; endSec?: number } = {},
): string {
  const spans = buildChapterTimeline(manifest);
  const winStart = opts.startSec ?? 0;
  const winEnd = opts.endSec ?? (spans.length > 0 ? spans[spans.length - 1]!.endSec : manifest.durationSec);
  const lines: string[] = ["WEBVTT", ""];

  for (const sp of spans) {
    for (const cap of sp.chapter.captions) {
      const absStart = sp.startSec + cap.atSec;
      const absEnd = Math.min(sp.endSec, absStart + cap.holdSec);
      if (absEnd <= winStart || absStart >= winEnd) continue;
      const relStart = Math.max(0, absStart - winStart);
      const relEnd = Math.max(relStart + 0.1, Math.min(winEnd, absEnd) - winStart);
      const cleanText = cap.text.replace(/\{([^}]+)\}/g, "$1").trim();
      const body = cap.quote
        ? `${cap.quote.seat} (Day ${cap.quote.day}): “${cleanText}”`
        : cleanText;
      lines.push(cap.id);
      lines.push(`${formatVttTimestamp(relStart)} --> ${formatVttTimestamp(relEnd)}`);
      lines.push(body);
      lines.push("");
    }
  }

  return lines.join("\n");
}

export interface FfmpegStitchOptions {
  framesPattern: string;
  outFile: string;
  fps: number;
  startFrame?: number;
  vttPath?: string | null;
  burnSubtitles?: boolean;
  audioPath?: string | null;
  prores?: boolean;
}

function escapeFfmpegFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/** Build deterministic `ffmpeg` CLI arguments for lossless PNG frame stitching. */
export function buildFfmpegStitchArgs(opts: FfmpegStitchOptions): string[] {
  const args: string[] = [
    "-y",
    "-framerate",
    String(Math.max(1, Math.round(opts.fps))),
  ];
  if (opts.startFrame != null && opts.startFrame > 0) {
    args.push("-start_number", String(Math.floor(opts.startFrame)));
  }
  args.push("-i", opts.framesPattern);

  if (opts.audioPath) {
    args.push("-i", opts.audioPath);
  }

  if (opts.burnSubtitles && opts.vttPath) {
    args.push("-vf", `subtitles='${escapeFfmpegFilterPath(opts.vttPath)}'`);
  }

  if (opts.prores) {
    args.push("-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le");
  } else {
    args.push("-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart");
  }

  if (opts.audioPath) {
    args.push("-c:a", "aac", "-b:a", "320k", "-shortest");
  }

  args.push(opts.outFile);
  return args;
}
