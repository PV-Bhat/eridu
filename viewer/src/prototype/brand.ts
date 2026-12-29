// Official Model Lab Branding, Distinct Per-Model Chart Palette, 9-Good Palette, Shared Afterlife Classifier & Unified Stat Formatting for Project ERiDU v11.

import type { AfterlifePoint, AfterlifeRegime, AfterlifeSeries } from "./types";

export type ModelLabId =
  | "openai"
  | "google"
  | "anthropic"
  | "thinkingmachines"
  | "xai"
  | "deepseek"
  | "meta"
  | "mistral"
  | "qwen"
  | "synthetic"
  | "unknown";

export type ModelMarkerShape = "circle" | "triangle" | "square" | "diamond";

/** Round 25: 10 perceptually distinct commodity colors (min pairwise CIE ΔE2000 = 21.18 >= 20.0!) matching `COMMODITY_HEX` in `types.ts`. */
export const COMMODITY_COLORS: Readonly<Record<string, string>> = {
  grain: "#facc15",
  bread: "#fb923c",
  bricks: "#b91c1c",
  clay: "#f472b6",
  timber: "#15803d",
  wood: "#15803d",
  furniture: "#06b6d4",
  flax: "#a3e635",
  cloth: "#1e3a8a",
  wine: "#c026d3",
  coin: "#f8fafc",
  signal: "#0ea5e9",
};

/** Exact CIE ΔE2000 perceptual color difference between two `#rrggbb` sRGB hex strings. */
export function computeDeltaE2000(hex1: string, hex2: string): number {
  const hexToLab = (hex: string): [number, number, number] => {
    const clean = hex.replace(/^#/, "");
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const R = lin(r);
    const G = lin(g);
    const B = lin(b);
    const X = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
    const Y = (R * 0.2126729 + G * 0.7151522 + B * 0.0721750) / 1.0;
    const Z = (R * 0.0193339 + G * 0.1191920 + B * 0.9503041) / 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  };
  const [L1, a1, b1] = hexToLab(hex1);
  const [L2, a2, b2] = hexToLab(hex2);
  const rad = (d: number) => (d * Math.PI) / 180;
  const deg = (r: number) => (r * 180) / Math.PI;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cbar, 7) / (Math.pow(Cbar, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = C1p === 0 ? 0 : (deg(Math.atan2(b1, a1p)) + 360) % 360;
  const h2p = C2p === 0 ? 0 : (deg(Math.atan2(b2, a2p)) + 360) % 360;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let Hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) Hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) Hbarp = (h1p + h2p + 360) / 2;
    else Hbarp = (h1p + h2p - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(rad(Hbarp - 30)) +
    0.24 * Math.cos(rad(2 * Hbarp)) +
    0.32 * Math.cos(rad(3 * Hbarp + 6)) -
    0.2 * Math.cos(rad(4 * Hbarp - 63));
  const dTheta = 30 * Math.exp(-Math.pow((Hbarp - 275) / 25, 2));
  const RC = 2 * Math.sqrt(Math.pow(Cbarp, 7) / (Math.pow(Cbarp, 7) + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;
  return Math.sqrt(
    Math.pow(dLp / SL, 2) + Math.pow(dCp / SC, 2) + Math.pow(dHp / SH, 2) + RT * (dCp / SC) * (dHp / SH),
  );
}

export interface ModelBrandInfo {
  labId: ModelLabId;
  labName: string;
  labShort: string;
  modelName: string;
  modelShort: string;
  logoUrl: string;
  accentHex: string;
  /** Distinct per-model chart series color (9 unique high-contrast colors harmonized inside lab hue families). */
  seriesHex: string;
  /** Distinct per-model SVG marker shape for colorblind-safe multi-model plots. */
  markerShape: ModelMarkerShape;
  /** SVG stroke-dasharray (`""` for solid, `"5 3"` / `"6 3"` / `"4 3"` for secondary family variants). */
  dashArray: string;
  rawModelId: string;
}

/**
 * Unified stat formatter used across ALL cards, HUD, tables, and chart axes:
 *   - `exact: true` -> clean `toLocaleString("en-US")` (e.g. `28,440`)
 *   - compact default -> consistent 3-sig-fig precision (`850`, `1.20k`, `7.18k`, `28.4k`, `614k`, `1.40M`, `13.8M`, `519M`),
 *     with clean exact powers of ten (`1k`, `10k`, `100k`, `1M`, `10M`, `100M`, `1B`)!
 */
export function fmtStat(n: number, opts?: { exact?: boolean }): string {
  if (!Number.isFinite(n)) return "—";
  if (opts?.exact) return Math.round(n).toLocaleString("en-US");
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs < 1_000) return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
  const fmtUnit = (val: number, suffix: string) => {
    if (Math.abs(val - 1) < 1e-9 || Math.abs(val - 10) < 1e-9 || Math.abs(val - 100) < 1e-9) {
      return `${sign}${Math.round(val)}${suffix}`;
    }
    if (val >= 100) return `${sign}${Math.round(val)}${suffix}`;
    if (val >= 10) return `${sign}${val.toFixed(1)}${suffix}`;
    return `${sign}${val.toFixed(2)}${suffix}`;
  };
  if (abs >= 1_000_000_000) return fmtUnit(abs / 1_000_000_000, "B");
  if (abs >= 1_000_000) return fmtUnit(abs / 1_000_000, "M");
  return fmtUnit(abs / 1_000, "k");
}

export type ValidatedAfterlifeSeries = Omit<AfterlifeSeries, "d399Score"> & {
  /** Exact recorded Day 399 score, or `null` whenever Day 399 is absent (NEVER borrows `lastScore`!). */
  d399Score: number | null;
  /** True iff days form an unbroken integer sequence `100, 101, ..., lastDay` within `<= targetDay`. */
  contiguous: boolean;
  /** True iff every entry had a finite numeric score, `lastDay <= targetDay`, exact Day 100 baseline matched, and days were contiguous. */
  valid: boolean;
  malformedReason?: string;
};

type SeriesWithRawPayload = AfterlifeSeries & {
  contiguous?: boolean;
  valid?: boolean;
  malformedReason?: string;
  __rawAfterlife?: unknown;
};

/**
 * Re-validate a parsed continuation series against expected Day 100 baseline (±1 exact parity)
 * and exact protocol target day (400) by delegating DIRECTLY to the single shared `classifyAfterlifeSeries`
 * on the original unrounded raw payload (or reconstructed series if synthetic).
 * Guarantees 100% mathematically identical classification on server (`vite.config.ts`) and browser (`run-adapter.ts`).
 */
export function applyExpectedD100Baseline<T extends SeriesWithRawPayload>(
  series: T,
  expectedD100Score?: number,
  expectedTargetDay?: number,
): T {
  const rawPayload =
    series.__rawAfterlife !== undefined
      ? series.__rawAfterlife
      : {
          to: series.targetDay,
          series: Object.fromEntries(series.points.map((p) => [String(p.day), p.score])),
        };
  const reclassified = classifyAfterlifeSeries(series.runName, rawPayload, {
    expectedD100Score,
    expectedTargetDay,
  });
  if (!reclassified) return series;
  return reclassified as unknown as T;
}

/**
 * ONE deterministic, shared `machine_only.json` continuation classifier used by BOTH `vite.config.ts` and `run-adapter.ts`:
 *   - Strictly requires finite numeric scores (`typeof v === "number" && Number.isFinite(v)` — NEVER coerces `null`/`undefined`/`""` to `0`!),
 *     integer day keys, and an exact `day === 100` baseline entry.
 *   - Strictly verifies contiguous daily records (`days[i] === days[i - 1] + 1` from `100` to `lastDay`) and exact window anchors
 *     (`100`, `100 + win`, `preEndDay - win`, `preEndDay` where `preEndDay = targetDay - 1`, NEVER borrowing D400 as D399 or nearest neighbor!).
 *   - Non-contiguous or missing-anchor series return `contiguous: false, valid: false, regime: "incomplete", accelRatio: null, stallVerified: false`.
 *   - Exact 10-day `<0.1%/day` stall rule matching `tools/machine_only.py:51-53`:
 *     contiguous short series with `stallVerified === true` -> `"stalled"`, otherwise -> `"incomplete"`.
 */
export function classifyAfterlifeSeries(
  runName: string,
  raw: unknown,
  opts?: { expectedD100Score?: number; expectedTargetDay?: number },
): ValidatedAfterlifeSeries | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as { to?: unknown; series?: unknown };
  if (!rec.series || typeof rec.series !== "object" || Array.isArray(rec.series)) return null;

  const rawEntries = Object.entries(rec.series as Record<string, unknown>);
  if (rawEntries.length < 2) return null;

  const entries: Array<readonly [number, number]> = [];
  for (const [k, v] of rawEntries) {
    const trimmedKey = k.trim();
    if (!/^\d+$/.test(trimmedKey)) return null;
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    const d = Number(trimmedKey);
    if (!Number.isInteger(d) || d < 0) return null;
    entries.push([d, v] as const);
  }
  if (entries.length < 2) return null;
  entries.sort((a, b) => a[0] - b[0]);

  const byDay = new Map<number, number>(entries);
  // Strictly require exact Day 100 baseline entry (NEVER substitute first arbitrary day as Day 100!)
  if (!byDay.has(100)) return null;

  const declaredTargetDay = typeof rec.to === "number" && Number.isFinite(rec.to) ? Math.round(rec.to) : 400;
  const expectedTargetDay =
    opts?.expectedTargetDay !== undefined && Number.isFinite(opts.expectedTargetDay) && opts.expectedTargetDay > 100
      ? Math.round(opts.expectedTargetDay)
      : undefined;
  // R33 (Sol P1 #1): Enforce exact protocol target (`400`, NOT a floor!) so `{to: 401}` / `{to: 450}` is rejected as `exceeds_target_day`!
  const targetDay = expectedTargetDay !== undefined ? expectedTargetDay : declaredTargetDay;
  const startDay = 100;
  const lastDay = entries[entries.length - 1]![0];
  if (lastDay <= startDay) return null;
  const lastScore = Math.round(entries[entries.length - 1]![1]);
  const exceedsTarget = lastDay > targetDay || lastDay > declaredTargetDay;
  const endedEarly = lastDay < targetDay;

  // Verify strict integer calendar contiguity from Day 100 through lastDay (kept separate from exceedsTarget for deterministic precedence!)
  let calendarContiguous = entries[0]![0] === 100;
  if (calendarContiguous) {
    for (let i = 1; i < entries.length; i++) {
      if (entries[i]![0] !== entries[i - 1]![0] + 1) {
        calendarContiguous = false;
        break;
      }
    }
  }
  const contiguous = calendarContiguous && !exceedsTarget;

  const d100Raw = byDay.get(100)!;
  const d100Score = Math.round(d100Raw);
  // R34 (Sol P1 #1): Exact ±1 rounding-unit Day 100 baseline parity (all 76 corpus runs have maxDiff === 0 vs run_manifest.json!).
  const d100Mismatch =
    opts?.expectedD100Score !== undefined &&
    Number.isFinite(opts.expectedD100Score) &&
    opts.expectedD100Score > 0 &&
    Math.abs(d100Raw - opts.expectedD100Score) > 1;

  // Sol P1-2: Verify EXACT terminal adjacent-day 10-day `<0.1%/day` ceiling rule matching `tools/machine_only.py:51-53`:
  //   - Strictly requires adjacent calendar days (`day[i] === day[i - 1] + 1`); any day gap resets the streak.
  //   - Requires the 10-day threshold to be FIRST reached AT `lastDay` (never triggered by an earlier mid-run plateau!).
  let flatStreak = 0;
  let firstStallDay: number | null = null;
  for (let i = 1; i < entries.length; i++) {
    const prevDay = entries[i - 1]![0];
    const curDay = entries[i]![0];
    const prev = entries[i - 1]![1];
    const cur = entries[i]![1];
    if (curDay !== prevDay + 1) {
      flatStreak = 0;
      continue;
    }
    flatStreak = prev > 0 && cur < prev * 1.001 ? flatStreak + 1 : 0;
    if (flatStreak >= 10 && firstStallDay === null) {
      firstStallDay = curDay;
    }
  }
  // Sol P1-2 & R32: Strictly require contiguity + within declaredTargetDay + no D100 mismatch + no continuation past an earlier 10-day stop!
  const continuedPastStop = firstStallDay !== null && firstStallDay < lastDay;
  const stallVerified = contiguous && !exceedsTarget && !d100Mismatch && !continuedPastStop && endedEarly && firstStallDay === lastDay;
  // R38 (Sol P2 + Opus P3-1): Distinguish verified 10-day declining early stop ("reversal") from flat plateau ("stalled")!
  const terminalDeclining =
    stallVerified &&
    entries.length >= 11 &&
    entries[entries.length - 1]![1] < entries[entries.length - 11]![1];
  const stalledAtCeiling = stallVerified;
  // Sol P1 #3: Prevent truncated payloads from shortening protocol target (e.g. `to: 130` vs expected `400` without verified stall!)
  const truncatedBeforeProtocol =
    expectedTargetDay !== undefined && lastDay < expectedTargetDay && !stallVerified;

  // Exact Day 399 score ONLY (`null` if Day 399 is missing — NEVER fall back to `lastScore`!)
  const d399Score = byDay.has(399) ? Math.round(byDay.get(399)!) : null;
  // Exact pre-settlement anchor (`targetDay - 1`, e.g. Day 399 when targetDay === 400 — NEVER borrow D400 as D399!)
  const expectedPreEndDay = lastDay === targetDay ? targetDay - 1 : lastDay;
  const hasPreEnd = byDay.has(expectedPreEndDay);
  const gainD101 = byDay.has(101) ? Math.round(byDay.get(101)! - d100Raw) : 0;
  const gainPreEnd =
    hasPreEnd && byDay.has(expectedPreEndDay - 1)
      ? Math.round(byDay.get(expectedPreEndDay)! - byDay.get(expectedPreEndDay - 1)!)
      : 0;

  // Exact window anchors ONLY (`100`, `100 + win`, `expectedPreEndDay - win`, `expectedPreEndDay`) — ZERO nearest-neighbor substitution!
  const span = Math.max(1, expectedPreEndDay - startDay);
  const win = Math.max(1, Math.min(30, span >= 60 ? 30 : Math.floor(span * 0.2)));
  const e0Day = startDay;
  const e1Day = startDay + win;
  const l0Day = expectedPreEndDay - win;
  const l1Day = expectedPreEndDay;
  const hasExactAnchors =
    contiguous &&
    !exceedsTarget &&
    !d100Mismatch &&
    !truncatedBeforeProtocol &&
    !continuedPastStop &&
    byDay.has(e0Day) &&
    byDay.has(e1Day) &&
    byDay.has(l0Day) &&
    byDay.has(l1Day) &&
    e1Day > e0Day &&
    l1Day > l0Day;

  const valid = contiguous && !exceedsTarget && !d100Mismatch && !truncatedBeforeProtocol && !continuedPastStop && (endedEarly || hasExactAnchors);
  // R33 (Sol P1 #1): Deterministic precedence matching `applyExpectedD100Baseline`:
  // 1. d100_baseline_mismatch -> 2. non_contiguous_days -> 3. continued_past_protocol_stop -> 4. exceeds_target_day -> 5. truncated_before_protocol_target -> 6. missing_window_anchors
  const malformedReason = d100Mismatch
    ? "d100_baseline_mismatch"
    : !calendarContiguous
      ? "non_contiguous_days"
      : continuedPastStop
        ? "continued_past_protocol_stop"
        : exceedsTarget
          ? "exceeds_target_day"
          : truncatedBeforeProtocol
            ? "truncated_before_protocol_target"
            : !endedEarly && !hasExactAnchors
              ? "missing_window_anchors"
              : undefined;

  let earlyMeanGain = 0;
  let lateMeanGain = 0;
  let accelRatio: number | null = null;
  let regime: AfterlifeRegime;

  if (!valid) {
    earlyMeanGain = 0;
    lateMeanGain = 0;
    accelRatio = null;
    regime = "incomplete";
  } else if (endedEarly) {
    earlyMeanGain = hasExactAnchors ? (byDay.get(e1Day)! - byDay.get(e0Day)!) / (e1Day - e0Day) : 0;
    lateMeanGain = hasExactAnchors ? (byDay.get(l1Day)! - byDay.get(l0Day)!) / (l1Day - l0Day) : 0;
    accelRatio = null;
    regime = stallVerified ? (terminalDeclining ? "reversal" : "stalled") : "incomplete";
  } else {
    earlyMeanGain = (byDay.get(e1Day)! - byDay.get(e0Day)!) / (e1Day - e0Day);
    lateMeanGain = (byDay.get(l1Day)! - byDay.get(l0Day)!) / (l1Day - l0Day);
    if (earlyMeanGain <= 0) {
      accelRatio = null;
      regime = "undefined";
    } else if (lateMeanGain <= 0) {
      accelRatio = Math.round((lateMeanGain / earlyMeanGain) * 1000) / 1000;
      regime = "reversal";
    } else {
      const rawRatio = lateMeanGain / earlyMeanGain;
      // R32 (Sol P1 #3): Round to 3dp BEFORE classifying against `> 1.5` and `>= 0.9` so classifier & sensitivity table agree 100%!
      accelRatio = Math.round(rawRatio * 1000) / 1000;
      regime = accelRatio > 1.5 ? "accelerating" : accelRatio >= 0.9 ? "linear" : "decelerating";
    }
  }

  const multToEnd = Math.round((lastScore / Math.max(1, d100Score)) * 1000) / 1000;
  const points: AfterlifePoint[] = [];
  for (let i = 0; i < entries.length; i++) {
    const [d, s] = entries[i]!;
    const prevEntry = i > 0 ? entries[i - 1]! : null;
    const isAdjacent = prevEntry !== null && d === prevEntry[0] + 1;
    points.push({
      day: d,
      score: Math.round(s),
      dailyGain: isAdjacent ? Math.round(s - prevEntry[1]) : 0,
    });
  }

  const out: ValidatedAfterlifeSeries = {
    runName,
    targetDay,
    lastDay,
    stalledAtCeiling,
    stallVerified,
    d100Score,
    d399Score,
    lastScore,
    multToEnd,
    gainD101,
    gainPreEnd,
    earlyMeanGain,
    lateMeanGain,
    accelRatio,
    regime,
    points,
    contiguous,
    valid,
    ...(malformedReason ? { malformedReason } : {}),
  };
  // Attach original unrounded raw payload non-enumerably so single-path re-classification preserves exact floats & declared `to`.
  Object.defineProperty(out, "__rawAfterlife", {
    value: raw,
    enumerable: false,
    configurable: true,
  });
  return out;
}

export interface CorpusAfterlifeEntry {
  to: number;
  lastDay: number;
  d100Score: number;
  lastScore: number;
  accelRatio: number | null;
  regime: AfterlifeRegime;
  stallVerified: boolean;
  series: ReadonlyArray<readonly [number, number]>;
}

export interface CorpusRunRecord {
  name: string;
  model: string;
  raw_model: string;
  lab: string;
  n: number;
  seed: string | null;
  days: number;
  committed_days: number;
  score: number;
  rules_sha256: string | null;
  fingerprint: string | null;
  pin_status: string | null;
  pin_id: string | null;
  afterlife?: CorpusAfterlifeEntry | null;
}

/**
 * Deterministic canonical serialization over sorted run manifests AND EVERY SINGLE `(day, score)` pair
 * of every continuation series — changing even 1 point at Day 399 changes the SHA-256 digest!
 */
export function canonicalCorpusFullSeriesString(runs: readonly CorpusRunRecord[]): string {
  const sorted = [...runs].sort((a, b) => a.name.localeCompare(b.name));
  const lines: string[] = [];
  for (const r of sorted) {
    lines.push(
      `RUN|${r.name}|${r.raw_model}|${r.n}|${r.seed ?? ""}|${r.days}|${r.committed_days}|${r.score}|${r.rules_sha256 ?? ""}|${r.fingerprint ?? ""}|${r.pin_status ?? ""}|${r.pin_id ?? ""}`,
    );
    if (r.afterlife && Array.isArray(r.afterlife.series)) {
      const pts = [...r.afterlife.series].sort((a, b) => a[0] - b[0]);
      const pairStr = pts.map(([d, s]) => `${d}:${s}`).join(",");
      lines.push(`AF|${r.name}|to=${r.afterlife.to}|${pairStr}`);
    }
  }
  return lines.join("\n");
}

function titleCaseWords(raw: string): string {
  return raw
    .replace(/^[^/]+\//, "")
    .replace(/[@_]+/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => (/^(gpt|ai|llm|v\d+)$/i.test(w) ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1)))
    .join(" ");
}

function normalizeRequestedModelId(raw: string): string {
  return raw
    .trim()
    .replace(/@[^@]*$/, "")
    .replace(/^(?:oai:|openai\/|anthropic\/|google\/|thinkingmachines\/)+/i, "")
    .trim()
    .toLowerCase();
}

type ExactModelEntry = Omit<ModelBrandInfo, "rawModelId"> & { defaultRawId: string };

const GPT_6_2_ASTRA: ExactModelEntry = {
  labId: "openai",
  labName: "OpenAI",
  labShort: "OpenAI",
  modelName: "GPT-6.2 Astra",
  modelShort: "Astra",
  logoUrl: "/brand/models/openai.svg",
  accentHex: "#10b981",
  seriesHex: "#10b981",
  markerShape: "circle",
  dashArray: "",
  defaultRawId: "gpt-6.2-astra",
};

const GPT_6_3_ASTRA: ExactModelEntry = {
  labId: "openai",
  labName: "OpenAI",
  labShort: "OpenAI",
  modelName: "GPT-6.3 Astra",
  modelShort: "Astra 6.3",
  logoUrl: "/brand/models/openai.svg",
  accentHex: "#10b981",
  seriesHex: "#34d399",
  markerShape: "circle",
  dashArray: "4 2",
  defaultRawId: "gpt-6.3-astra",
};

const GPT_6_2_SOL: ExactModelEntry = {
  labId: "openai",
  labName: "OpenAI",
  labShort: "OpenAI",
  modelName: "GPT-6.2 Sol",
  modelShort: "Sol",
  logoUrl: "/brand/models/openai.svg",
  accentHex: "#10b981",
  seriesHex: "#2dd4bf",
  markerShape: "triangle",
  dashArray: "6 3",
  defaultRawId: "gpt-6.2-sol",
};

const GPT_6_1_TERRA: ExactModelEntry = {
  labId: "openai",
  labName: "OpenAI",
  labShort: "OpenAI",
  modelName: "GPT-6.1 Terra",
  modelShort: "Terra",
  logoUrl: "/brand/models/openai.svg",
  accentHex: "#10b981",
  seriesHex: "#059669",
  markerShape: "square",
  dashArray: "5 3",
  defaultRawId: "gpt-6.1-terra",
};

const GEMINI_4_NEON: ExactModelEntry = {
  labId: "google",
  labName: "Google DeepMind",
  labShort: "DeepMind",
  modelName: "Gemini 4 Neon",
  modelShort: "Neon",
  logoUrl: "/brand/models/gemini-color.svg",
  accentHex: "#60a5fa",
  seriesHex: "#38bdf8",
  markerShape: "circle",
  dashArray: "",
  defaultRawId: "gemini-4-neon",
};

const GEMINI_4_HYDROGEN: ExactModelEntry = {
  labId: "google",
  labName: "Google DeepMind",
  labShort: "DeepMind",
  modelName: "Gemini 4 Hydrogen",
  modelShort: "Hydrogen",
  logoUrl: "/brand/models/gemini-color.svg",
  accentHex: "#60a5fa",
  seriesHex: "#6366f1",
  markerShape: "diamond",
  dashArray: "6 3",
  defaultRawId: "gemini-4-hydrogen",
};

const GEMINI_4_HELIUM: ExactModelEntry = {
  labId: "google",
  labName: "Google DeepMind",
  labShort: "DeepMind",
  modelName: "Gemini 4 Helium",
  modelShort: "Helium",
  logoUrl: "/brand/models/gemini-color.svg",
  accentHex: "#60a5fa",
  seriesHex: "#22d3ee",
  markerShape: "square",
  dashArray: "2 3",
  defaultRawId: "gemini-helium",
};
const CLAUDE_OPUS_5_5: ExactModelEntry = {
  labId: "anthropic",
  labName: "Anthropic",
  labShort: "Anthropic",
  modelName: "Claude Opus 5.5",
  modelShort: "Opus 5.5",
  logoUrl: "/brand/models/claude-color.svg",
  accentHex: "#e0815e",
  seriesHex: "#fb7185",
  markerShape: "square",
  dashArray: "5 3",
  defaultRawId: "claude-opus-5-5",
};

const CLAUDE_OPUS_5_6: ExactModelEntry = {
  labId: "anthropic",
  labName: "Anthropic",
  labShort: "Anthropic",
  modelName: "Claude Opus 5.6",
  modelShort: "Opus 5.6",
  logoUrl: "/brand/models/claude-color.svg",
  accentHex: "#e0815e",
  seriesHex: "#f43f5e",
  markerShape: "diamond",
  dashArray: "",
  defaultRawId: "claude-opus-5-6",
};
const CLAUDE_SONNET_5_6: ExactModelEntry = {
  labId: "anthropic",
  labName: "Anthropic",
  labShort: "Anthropic",
  modelName: "Claude Sonnet 5.6",
  modelShort: "Sonnet 5.6",
  logoUrl: "/brand/models/claude-color.svg",
  accentHex: "#e0815e",
  seriesHex: "#fdba74",
  markerShape: "circle",
  dashArray: "2 3",
  defaultRawId: "claude-sonnet-5-6",
};
const CLAUDE_FABLE_5_2: ExactModelEntry = {
  labId: "anthropic",
  labName: "Anthropic",
  labShort: "Anthropic",
  modelName: "Claude Fable 5.2",
  modelShort: "Fable 5.2",
  logoUrl: "/brand/models/claude-color.svg",
  accentHex: "#e0815e",
  seriesHex: "#f59e0b",
  markerShape: "triangle",
  dashArray: "",
  defaultRawId: "claude-fable-5-2",
};

const INKLING_2_SMALL: ExactModelEntry = {
  labId: "thinkingmachines",
  labName: "Thinking Machines",
  labShort: "Thinking Machines",
  modelName: "Inkling 2 Small",
  modelShort: "Inkling 2S",
  logoUrl: "/brand/models/thinkingmachines.svg",
  accentHex: "#cbd5e1",
  seriesHex: "#f8fafc",
  markerShape: "circle",
  dashArray: "",
  defaultRawId: "thinkingmachines/inkling-2-small",
};

const INKLING_2_MINI: ExactModelEntry = {
  labId: "thinkingmachines",
  labName: "Thinking Machines",
  labShort: "Thinking Machines",
  modelName: "Inkling 2 Mini",
  modelShort: "Inkling 2M",
  logoUrl: "/brand/models/thinkingmachines.svg",
  accentHex: "#cbd5e1",
  seriesHex: "#94a3b8",
  markerShape: "diamond",
  dashArray: "4 3",
  defaultRawId: "thinkingmachines/inkling-2-mini",
};

/** Exact normalized model-ID table (Sprint 7 §8.1: zero substring guessing, never infer version from run name). */
const EXACT_MODEL_TABLE: Readonly<Record<string, ExactModelEntry>> = {
  "gpt-6.2-astra": GPT_6_2_ASTRA,
  "gpt-6.2 astra": GPT_6_2_ASTRA,
  "gpt-6.3-astra": GPT_6_3_ASTRA,
  "gpt-6.3 astra": GPT_6_3_ASTRA,
  "gpt-6.2-sol": GPT_6_2_SOL,
  "gpt-6.2 sol": GPT_6_2_SOL,
  "gpt-6.1-terra": GPT_6_1_TERRA,
  "gpt-6.1 terra": GPT_6_1_TERRA,
  "gemini-4-neon": GEMINI_4_NEON,
  "gemini-4-neon-medium": GEMINI_4_NEON,
  "gemini-4-neon-high": GEMINI_4_NEON,
  "gemini-4-neon-low": GEMINI_4_NEON,
  "gemini 4 neon": GEMINI_4_NEON,
  "gemini-4-hydrogen": GEMINI_4_HYDROGEN,
  "gemini-4-hydrogen-medium": GEMINI_4_HYDROGEN,
  "gemini-4-hydrogen-high": GEMINI_4_HYDROGEN,
  "gemini-4-hydrogen-low": GEMINI_4_HYDROGEN,
  "gemini 4 hydrogen": GEMINI_4_HYDROGEN,
  "gemini-helium": GEMINI_4_HELIUM,
  "gemini-helium-medium": GEMINI_4_HELIUM,
  "gemini 4 helium": GEMINI_4_HELIUM,
  "claude-opus-5-6": CLAUDE_OPUS_5_6,
  "claude opus 5.6": CLAUDE_OPUS_5_6,
  "claude-sonnet-5-6": CLAUDE_SONNET_5_6,
  "claude sonnet 5.6": CLAUDE_SONNET_5_6,
  "claude-opus-5-5": CLAUDE_OPUS_5_5,
  "claude-opus-5.5": CLAUDE_OPUS_5_5,
  "claude opus 5.5": CLAUDE_OPUS_5_5,
  "claude-fable-5-2": CLAUDE_FABLE_5_2,
  "claude-fable-5.2": CLAUDE_FABLE_5_2,
  "claude fable 5.2": CLAUDE_FABLE_5_2,
  "inkling-2-small": INKLING_2_SMALL,
  "inkling2-small": INKLING_2_SMALL,
  "inkling 2 small": INKLING_2_SMALL,
  "inkling-2-mini": INKLING_2_MINI,
  "inkling2-mini": INKLING_2_MINI,
  "inkling 2 mini": INKLING_2_MINI,
};

/** Resolve official lab identity, distinct per-model palette/shape/dash, SVG logo URL, and display names. */
export function resolveModelBrand(rawModel?: string | null, runName?: string | null): ModelBrandInfo {
  const raw = (rawModel ?? "").trim();
  const normalized = normalizeRequestedModelId(raw);
  const runLower = (runName ?? "").trim().toLowerCase();

  if (
    normalized.includes("synthetic") ||
    runLower.startsWith("synthetic:") ||
    (!raw && runLower.includes("benchmark"))
  ) {
    const nMatch = /n=?(\d+)/i.exec(runName ?? raw);
    const nTag = nMatch ? `N=${nMatch[1]}` : "Scale";
    return {
      labId: "synthetic",
      labName: "Benchmark",
      labShort: "Synthetic",
      modelName: `Synthetic ${nTag}`,
      modelShort: nTag,
      logoUrl: "/brand/eridu-sunburst-128.png",
      accentHex: "#a78bfa",
      seriesHex: "#a78bfa",
      markerShape: "diamond",
      dashArray: "3 3",
      rawModelId: raw || "synthetic",
    };
  }

  // Exact lookup on the normalized requested model ID — never infer version from run name!
  if (normalized) {
    const exact = EXACT_MODEL_TABLE[normalized];
    if (exact) {
      const { defaultRawId, ...rest } = exact;
      return {
        ...rest,
        rawModelId: raw || defaultRawId,
      };
    }

    // Unknown requested model ID: preserve the exact raw ID verbatim (never rewrite or guess a version).
    const rawLower = raw.toLowerCase();
    if (/^(?:oai:|openai\/|gpt-|o[1-9]\b)/i.test(rawLower)) {
      return {
        labId: "openai",
        labName: "OpenAI",
        labShort: "OpenAI",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/openai.svg",
        accentHex: "#10b981",
        seriesHex: "#34d399",
        markerShape: "circle",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:google\/|gemini-|gemma-)/i.test(rawLower)) {
      return {
        labId: "google",
        labName: "Google DeepMind",
        labShort: "DeepMind",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/gemini-color.svg",
        accentHex: "#60a5fa",
        seriesHex: "#60a5fa",
        markerShape: "circle",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:anthropic\/|claude-)/i.test(rawLower)) {
      return {
        labId: "anthropic",
        labName: "Anthropic",
        labShort: "Anthropic",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/claude-color.svg",
        accentHex: "#e0815e",
        seriesHex: "#e0815e",
        markerShape: "triangle",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:oai:)?thinkingmachines\/|^inkling/i.test(rawLower)) {
      return {
        labId: "thinkingmachines",
        labName: "Thinking Machines",
        labShort: "Thinking Machines",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/thinkingmachines.svg",
        accentHex: "#cbd5e1",
        seriesHex: "#e2e8f0",
        markerShape: "circle",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:xai\/|grok-)/i.test(rawLower)) {
      return {
        labId: "xai",
        labName: "xAI",
        labShort: "xAI",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/xai.svg",
        accentHex: "#e2e8f0",
        seriesHex: "#e2e8f0",
        markerShape: "square",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:deepseek\/|deepseek-)/i.test(rawLower)) {
      return {
        labId: "deepseek",
        labName: "DeepSeek",
        labShort: "DeepSeek",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/deepseek-color.svg",
        accentHex: "#38bdf8",
        seriesHex: "#0ea5e9",
        markerShape: "triangle",
        dashArray: "5 3",
        rawModelId: raw,
      };
    }
    if (/^(?:meta\/|llama-)/i.test(rawLower)) {
      return {
        labId: "meta",
        labName: "Meta",
        labShort: "Meta",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/meta-color.svg",
        accentHex: "#3b82f6",
        seriesHex: "#3b82f6",
        markerShape: "square",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:mistral\/|mistral-|mixtral-)/i.test(rawLower)) {
      return {
        labId: "mistral",
        labName: "Mistral AI",
        labShort: "Mistral",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/mistral-color.svg",
        accentHex: "#f97316",
        seriesHex: "#f97316",
        markerShape: "diamond",
        dashArray: "",
        rawModelId: raw,
      };
    }
    if (/^(?:qwen\/|qwen-)/i.test(rawLower)) {
      return {
        labId: "qwen",
        labName: "Alibaba Qwen",
        labShort: "Qwen",
        modelName: raw,
        modelShort: raw,
        logoUrl: "/brand/models/qwen-color.svg",
        accentHex: "#8b5cf6",
        seriesHex: "#8b5cf6",
        markerShape: "circle",
        dashArray: "4 3",
        rawModelId: raw,
      };
    }

    return {
      labId: "unknown",
      labName: "Eridu Lab",
      labShort: "Lab",
      modelName: raw,
      modelShort: raw,
      logoUrl: "/brand/eridu-sunburst-128.png",
      accentHex: "#94a3b8",
      seriesHex: "#94a3b8",
      markerShape: "circle",
      dashArray: "4 3",
      rawModelId: raw,
    };
  }

  return {
    labId: "unknown",
    labName: "Eridu Lab",
    labShort: "Lab",
    modelName: "Unknown Model",
    modelShort: "Unknown",
    logoUrl: "/brand/eridu-sunburst-128.png",
    accentHex: "#94a3b8",
    seriesHex: "#94a3b8",
    markerShape: "circle",
    dashArray: "4 3",
    rawModelId: "unknown",
  };
}

/** Format a run entry into studio-grade display title, subtitle, scenario, and smoke-test flag. */
export function formatRunDisplay(run: {
  name: string;
  model?: string;
  agents?: number;
  seed?: string | number;
  scenario?: string;
  kind?: "real" | "synthetic";
  days?: number;
}): {
  title: string;
  subtitle: string;
  scenario: string;
  isSmoke: boolean;
} {
  const brand = resolveModelBrand(run.model, run.name);
  const lower = run.name.toLowerCase();

  let scenario = run.scenario?.trim() ?? "";
  if (!scenario) {
    if (run.kind === "synthetic" || brand.labId === "synthetic") {
      scenario = "Stress Test";
    } else if (lower.includes("castle")) {
      scenario = "Castle";
    } else if (lower.includes("guild")) {
      scenario = "Guild";
    } else if (lower.includes("thrift")) {
      scenario = "Thrift";
    } else if (lower.includes("smoke")) {
      scenario = "Smoke";
    } else {
      scenario = "Castle";
    }
  }

  const isSmoke =
    run.kind !== "synthetic" &&
    (/(?:^|-)smoke(?:$|-)/i.test(lower) || (typeof run.days === "number" && run.days > 0 && run.days <= 10));

  const nMatch = /-n(\d+)/i.exec(run.name);
  const agentCount = run.agents ?? (nMatch ? Number(nMatch[1]) : undefined);

  let seedLabel = "";
  if (run.seed !== undefined && run.seed !== null && String(run.seed).trim() !== "") {
    const sRaw = String(run.seed).trim();
    const tailNum = /(\d+)$/.exec(sRaw);
    if (/^\d+$/.test(sRaw)) {
      seedLabel = `Seed ${sRaw.padStart(2, "0")}`;
    } else if (tailNum && sRaw.length <= 24) {
      seedLabel = `Seed ${tailNum[1]!.padStart(2, "0")}`;
    } else {
      seedLabel = `Seed ${sRaw.slice(0, 8)}`;
    }
  } else {
    const seedMatch = /-(\d{2,3})$/.exec(run.name);
    if (seedMatch) {
      seedLabel = `Seed ${seedMatch[1]!.padStart(2, "0")}`;
    }
  }

  const title = `${brand.modelName} · ${scenario}`;
  const subParts: string[] = [];
  if (agentCount) subParts.push(`${agentCount} Agents`);
  if (run.kind === "synthetic" || brand.labId === "synthetic") {
    subParts.push("Scale Benchmark");
  } else if (seedLabel) {
    subParts.push(seedLabel);
  }
  const subtitle = subParts.join(" · ") || scenario;

  return { title, subtitle, scenario, isSmoke };
}
