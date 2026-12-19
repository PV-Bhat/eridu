/**
 * OpenERiDU Sprint 6 Round 2 — Lightweight `?qa=1` Frame-0 WebGL Program Audit
 *
 * Opt-in instrumentation gated strictly by `?qa=1` (or `?programAudit=1`).
 * Tracks every `WebGLProgram` compiled in `renderer.info.programs` AND every
 * handle actually bound via `gl.useProgram`, exposing exact active vs unused
 * program buckets at Frame 0 on `window.__ERIDU_PERF__.programAudit` with zero
 * runtime overhead in normal interactive runs.
 */

import type { WebGLRenderer } from "three";

export interface ProgramLike {
  readonly id?: number;
  readonly name?: string;
  readonly cacheKey?: string;
  readonly program?: WebGLProgram | null;
  readonly usedTimes?: number;
}

export interface ProgramAuditBucket {
  /** Human-readable logical shader bucket (custom key or built-in material type + key variant flags). */
  bucket: string;
  /** Extracted `customProgramCacheKey` token (e.g. `eridu_whiteout_v14_stage_masonry`) when present. */
  customKey: string | null;
  /** Total compiled programs matching this bucket. */
  count: number;
  /** Programs in this bucket actually bound via `gl.useProgram` by snapshot time. */
  usedCount: number;
  /** Compiled programs in this bucket never bound via `gl.useProgram` (empty-pool / dead variant waste). */
  unusedCount: number;
  /** Short diagnostic summary of distinguishing flags (instancing, instancingColor, receiveShadow, etc.). */
  sampleFlags: string;
}

export interface ProgramAuditReport {
  enabled: boolean;
  label: string;
  capturedAtMs: number;
  compiledCount: number;
  usedCount: number;
  unusedCount: number;
  uniqueBucketCount: number;
  buckets: ProgramAuditBucket[];
  unusedBuckets: Array<{ bucket: string; count: number }>;
}

export interface ProgramAuditHandle {
  readonly enabled: boolean;
  /** Captures a live breakdown snapshot and writes `window.__ERIDU_PERF__.programAudit`. */
  snapshot(label?: string): ProgramAuditReport;
  /** Captures the Frame-0 snapshot once and writes `window.__ERIDU_PERF__.programAuditFrame0`. */
  markFrame0(): ProgramAuditReport;
  getReport(): ProgramAuditReport | null;
  dispose(): void;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? Math.round(performance.now() * 100) / 100 : 0;
}

/** True only when `?qa=1` (or `?qa=true` / `?programAudit=1`) is present in the URL query string. */
export function isQaProgramAuditEnabled(): boolean {
  if (typeof window === "undefined" || !window.location?.search) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const qa = params.get("qa");
    const pa = params.get("programAudit");
    return qa === "1" || qa === "true" || pa === "1" || pa === "true";
  } catch {
    return false;
  }
}

const CUSTOM_KEY_RE = /(eridu[_-][a-zA-Z0-9_-]+)/;
const KNOWN_SHADERS_RE =
  /(MeshStandardMaterial|MeshLambertMaterial|MeshBasicMaterial|MeshDepthMaterial|MeshPhysicalMaterial|MeshPhongMaterial|ShaderMaterial|PointsMaterial|LineBasicMaterial|SpriteMaterial|EriduFilmicLutOutputShader|EriduFilmicLutShader|EriduCinematicLensShader|OutputShader|LuminosityHighPassShader|BloomComposite)/;

/**
 * Extracts a compact logical bucket label and distinguishing variant flags from a Three.js
 * `WebGLProgram` entry (`cacheKey` + `name`).
 */
export function classifyProgramEntry(prog: ProgramLike): {
  bucket: string;
  customKey: string | null;
  flags: string;
} {
  const rawKey = typeof prog.cacheKey === "string" ? prog.cacheKey : "";
  const rawName = typeof prog.name === "string" ? prog.name.trim() : "";

  const customMatch = CUSTOM_KEY_RE.exec(rawKey) ?? CUSTOM_KEY_RE.exec(rawName);
  const customKey = customMatch ? customMatch[1]! : null;

  let baseLabel = customKey ?? "";
  if (!baseLabel) {
    const knownMatch = KNOWN_SHADERS_RE.exec(rawName) ?? KNOWN_SHADERS_RE.exec(rawKey);
    if (knownMatch) {
      baseLabel = knownMatch[1]!;
    } else if (rawName) {
      baseLabel = rawName.slice(0, 48);
    } else if (rawKey) {
      baseLabel = rawKey.split(",")[0]?.slice(0, 48) || "unknown";
    } else {
      baseLabel = "unknown";
    }
  }

  // Extract concise variant flags that commonly cause accidental duplicate shader builds
  const flags: string[] = [];
  if (rawKey.includes("instancing,") || rawKey.includes(",instancing")) flags.push("inst");
  if (rawKey.includes("instancingColor")) flags.push("instCol");
  if (rawKey.includes("vertexColors")) flags.push("vCol");
  if (rawKey.includes("srgb")) flags.push("srgb");
  if (rawKey.includes("alphaTest")) flags.push("alphaTest");
  if (rawKey.includes("transparent")) flags.push("trans");
  if (rawKey.includes("doubleSided") || rawKey.includes("side:2")) flags.push("2side");
  if (rawKey.includes("envMap")) flags.push("env");
  if (rawKey.includes("receiveShadow")) flags.push("rcvShad");

  const flagStr = flags.join("+");
  const bucket = flagStr ? `${baseLabel} [${flagStr}]` : baseLabel;
  return { bucket, customKey, flags: flagStr };
}

/**
 * Summarizes a `renderer.info.programs` list (optionally cross-referenced against
 * `gl.useProgram`-observed handles) into sorted active/unused buckets.
 */
export function summarizePrograms(
  programs: ReadonlyArray<ProgramLike> | undefined | null,
  usedHandles?: ReadonlySet<WebGLProgram> | null,
  label = "snapshot",
): ProgramAuditReport {
  const list = Array.isArray(programs) ? programs : [];
  const byBucket = new Map<string, ProgramAuditBucket>();
  let usedTotal = 0;
  let unusedTotal = 0;

  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (!p) continue;
    const { bucket, customKey, flags } = classifyProgramEntry(p);
    const isUsed = usedHandles
      ? Boolean(p.program && usedHandles.has(p.program))
      : typeof p.usedTimes === "number"
        ? p.usedTimes > 0
        : true;

    if (isUsed) usedTotal++;
    else unusedTotal++;

    const existing = byBucket.get(bucket);
    if (existing) {
      existing.count++;
      if (isUsed) existing.usedCount++;
      else existing.unusedCount++;
    } else {
      byBucket.set(bucket, {
        bucket,
        customKey,
        count: 1,
        usedCount: isUsed ? 1 : 0,
        unusedCount: isUsed ? 0 : 1,
        sampleFlags: flags,
      });
    }
  }

  const buckets = Array.from(byBucket.values()).sort(
    (a, b) => b.count - a.count || b.unusedCount - a.unusedCount || a.bucket.localeCompare(b.bucket),
  );
  const unusedBuckets = buckets
    .filter((b) => b.unusedCount > 0)
    .map((b) => ({ bucket: b.bucket, count: b.unusedCount }))
    .sort((a, b) => b.count - a.count || a.bucket.localeCompare(b.bucket))
    .slice(0, 30);

  return {
    enabled: true,
    label,
    capturedAtMs: nowMs(),
    compiledCount: list.length,
    usedCount: usedTotal,
    unusedCount: unusedTotal,
    uniqueBucketCount: buckets.length,
    buckets,
    unusedBuckets,
  };
}

function publishAuditReport(report: ProgramAuditReport, isFrame0: boolean): void {
  const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
    __ERIDU_PERF__?: Record<string, unknown>;
  };
  if (!g.__ERIDU_PERF__) {
    g.__ERIDU_PERF__ = {};
  }
  g.__ERIDU_PERF__.programAudit = report;
  if (isFrame0 && !g.__ERIDU_PERF__.programAuditFrame0) {
    g.__ERIDU_PERF__.programAuditFrame0 = report;
  }
}

/**
 * Installs a lightweight `?qa=1` `gl.useProgram` observer on `renderer`.
 * Outside `?qa=1`, returns a zero-cost no-op handle without touching WebGL context methods.
 */
export function installProgramAudit(
  renderer: WebGLRenderer,
  forceEnable = false,
): ProgramAuditHandle {
  const enabled = forceEnable || isQaProgramAuditEnabled();
  if (!enabled) {
    const emptyReport: ProgramAuditReport = {
      enabled: false,
      label: "disabled",
      capturedAtMs: 0,
      compiledCount: 0,
      usedCount: 0,
      unusedCount: 0,
      uniqueBucketCount: 0,
      buckets: [],
      unusedBuckets: [],
    };
    return {
      enabled: false,
      snapshot: () => emptyReport,
      markFrame0: () => emptyReport,
      getReport: () => null,
      dispose: () => {},
    };
  }

  const usedHandles = new Set<WebGLProgram>();
  let lastReport: ProgramAuditReport | null = null;
  let frame0Captured = false;
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  let origUseProgram: ((program: WebGLProgram | null) => void) | null = null;

  try {
    gl = renderer.getContext();
    if (gl && typeof gl.useProgram === "function") {
      origUseProgram = gl.useProgram.bind(gl);
      const wrappedUseProgram = (program: WebGLProgram | null): void => {
        if (program) usedHandles.add(program);
        origUseProgram?.(program);
      };
      gl.useProgram = wrappedUseProgram;
    }
  } catch {
    // Safe fallback on mock/headless renderers
  }

  const readPrograms = (): ReadonlyArray<ProgramLike> => {
    const progs = (renderer.info as unknown as { programs?: ProgramLike[] }).programs;
    return Array.isArray(progs) ? progs : [];
  };

  const snapshot = (label = "snapshot"): ProgramAuditReport => {
    const report = summarizePrograms(
      readPrograms(),
      origUseProgram ? usedHandles : null,
      label,
    );
    lastReport = report;
    publishAuditReport(report, false);
    return report;
  };

  const markFrame0 = (): ProgramAuditReport => {
    if (frame0Captured && lastReport) return lastReport;
    frame0Captured = true;
    const report = summarizePrograms(
      readPrograms(),
      origUseProgram ? usedHandles : null,
      "frame0",
    );
    lastReport = report;
    publishAuditReport(report, true);
    return report;
  };

  const dispose = (): void => {
    if (gl && origUseProgram) {
      try {
        gl.useProgram = origUseProgram;
      } catch {
        // Ignore on lost context
      }
      origUseProgram = null;
    }
    usedHandles.clear();
  };

  return {
    enabled: true,
    snapshot,
    markFrame0,
    getReport: () => lastReport,
    dispose,
  };
}
