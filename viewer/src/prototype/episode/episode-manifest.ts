/**
 * Project ERiDU — Episode Manifest Schema v1 & Runtime Validator (Sprint 7 §2.4)
 *
 * Wraps `StoryboardShot` from `storyboard.ts` so the interactive Watch player and offline 4K
 * `cinema-api.ts` renderer consume the exact same file. Every evidence chip and quote is
 * cross-checked against the real replay archive by `scripts/verify-episode.mjs`.
 */

import type { StoryboardShot } from "../storyboard";
import type { AtmospherePreset, InfoView } from "../types";

export const EPISODE_SCHEMA_VERSION = 1 as const;

export type EpisodeAtmosphereId =
  | "dawn_rise"
  | "mediterranean_noon"
  | "golden_harbor"
  | "nordic_crisp"
  | "synthwave_dawn"
  | "synthwave_dusk"
  | AtmospherePreset;

export interface StepInsideTarget {
  era: "act1" | "act2";
  day: number;
  lens: InfoView;
  seat?: string;
  panel?: string;
  filter?: string;
  compareRunId?: string;
  curtain?: { right: InfoView; ratio: number };
}

export interface EpisodeCaption {
  id: string;
  atSec: number;
  holdSec: number;
  text: string;
  quote?: { seat: string; day: number; kind: "board_post" };
  vo?: { id: string; startSec: number; endSec: number };
}

export interface EpisodeEvidenceSource {
  kind: "event" | "snapshot" | "aggregate" | "continuation";
  day: number;
  eids?: string[];
  /** Machine-verifiable check key consumed by `scripts/verify-episode.mjs`. */
  check?: string;
}

export interface EpisodeEvidence {
  id: string;
  atSec: number;
  holdSec: number;
  label: string;
  value: string;
  source: EpisodeEvidenceSource;
  open: StepInsideTarget;
}

export interface EpisodeChapter {
  id: string;
  index: number;
  title: string;
  act: 1 | 2;
  days: [number, number];
  lens: InfoView;
  curtain?: { right: InfoView; ratio: number };
  atmosphere: EpisodeAtmosphereId | { from: EpisodeAtmosphereId; to: EpisodeAtmosphereId };
  durationSec: number;
  shots: StoryboardShot[];
  captions: EpisodeCaption[];
  evidence: EpisodeEvidence[];
  stepInside: StepInsideTarget;
}

export interface EpisodeManifestV1 {
  version: 1;
  id: string;
  number: number;
  title: string;
  logline: string;
  runId: string;
  compareRunId?: string;
  model: { raw: string; display: string; lab: string };
  provenance: {
    rulesSha256: string;
    fingerprint: string;
    seed: string;
    runDate: string;
    pinStatus: "verified" | "unverified";
  };
  durationSec: number;
  audio?: { music?: string; voStems?: Record<string, string> };
  chapters: EpisodeChapter[];
}

export interface EpisodeValidationResult {
  ok: boolean;
  errors: string[];
  manifest?: EpisodeManifestV1;
}

const VALID_LENSES = new Set<string>(["city", "agents", "policies", "signals", "trade", "awake", "score", "custom"]);
const VALID_ATMOSPHERES = new Set<string>([
  "dawn_rise",
  "mediterranean_noon",
  "golden_harbor",
  "nordic_crisp",
  "synthwave_dawn",
  // Silent legacy aliases
  "synthwave_dusk",
  "dawn_eridu",
  "mediterranean",
  "golden_hour",
  "cyber_dusk",
]);
const VALID_SOURCE_KINDS = new Set<string>(["event", "snapshot", "aggregate", "continuation"]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}

function validateStepInside(raw: unknown, ctx: string, errors: string[]): void {
  if (!isRecord(raw)) {
    errors.push(`${ctx}: must be an object`);
    return;
  }
  if (raw.era !== "act1" && raw.era !== "act2") {
    errors.push(`${ctx}.era: must be "act1" or "act2"`);
  }
  if (typeof raw.day !== "number" || !Number.isInteger(raw.day) || raw.day < 1) {
    errors.push(`${ctx}.day: must be a positive integer`);
  }
  if (typeof raw.lens !== "string" || !VALID_LENSES.has(raw.lens)) {
    errors.push(`${ctx}.lens: invalid InfoView "${String(raw.lens)}"`);
  }
}

function validateAtmosphere(raw: unknown, ctx: string, errors: string[]): void {
  if (typeof raw === "string") {
    if (!VALID_ATMOSPHERES.has(raw)) {
      errors.push(`${ctx}: unknown atmosphere "${raw}"`);
    }
    return;
  }
  if (isRecord(raw)) {
    if (typeof raw.from !== "string" || !VALID_ATMOSPHERES.has(raw.from)) {
      errors.push(`${ctx}.from: unknown atmosphere "${String(raw.from)}"`);
    }
    if (typeof raw.to !== "string" || !VALID_ATMOSPHERES.has(raw.to)) {
      errors.push(`${ctx}.to: unknown atmosphere "${String(raw.to)}"`);
    }
    return;
  }
  errors.push(`${ctx}: must be an atmosphere id or { from, to }`);
}

/** Validate an untrusted JSON payload against `EpisodeManifestV1`. */
export function validateEpisodeManifest(raw: unknown): EpisodeValidationResult {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ["manifest must be a JSON object"] };
  }
  if (raw.version !== 1) errors.push("version must be 1");
  if (typeof raw.id !== "string" || !raw.id.trim()) errors.push("id must be a non-empty string");
  if (typeof raw.number !== "number" || !Number.isInteger(raw.number) || raw.number < 1) {
    errors.push("number must be a positive integer");
  }
  if (typeof raw.title !== "string" || !raw.title.trim()) errors.push("title must be a non-empty string");
  if (typeof raw.logline !== "string" || !raw.logline.trim()) errors.push("logline must be a non-empty string");
  if (typeof raw.runId !== "string" || !raw.runId.trim()) errors.push("runId must be a non-empty string");
  if (typeof raw.durationSec !== "number" || !Number.isFinite(raw.durationSec) || raw.durationSec <= 0) {
    errors.push("durationSec must be a positive number");
  }

  if (!isRecord(raw.model)) {
    errors.push("model must be an object");
  } else {
    if (typeof raw.model.raw !== "string" || !raw.model.raw.trim()) errors.push("model.raw is required");
    if (typeof raw.model.display !== "string" || !raw.model.display.trim()) errors.push("model.display is required");
    if (typeof raw.model.lab !== "string" || !raw.model.lab.trim()) errors.push("model.lab is required");
  }

  if (!isRecord(raw.provenance)) {
    errors.push("provenance must be an object");
  } else {
    for (const k of ["rulesSha256", "fingerprint", "seed", "runDate"] as const) {
      if (typeof raw.provenance[k] !== "string" || !(raw.provenance[k] as string).trim()) {
        errors.push(`provenance.${k} is required`);
      }
    }
    if (raw.provenance.pinStatus !== "verified" && raw.provenance.pinStatus !== "unverified") {
      errors.push('provenance.pinStatus must be "verified" or "unverified"');
    }
  }

  if (!Array.isArray(raw.chapters) || raw.chapters.length === 0) {
    errors.push("chapters must be a non-empty array");
  } else {
    let sumDuration = 0;
    const seenChapterIds = new Set<string>();
    for (let i = 0; i < raw.chapters.length; i++) {
      const ch = raw.chapters[i];
      const ctx = `chapters[${i}]`;
      if (!isRecord(ch)) {
        errors.push(`${ctx}: must be an object`);
        continue;
      }
      if (typeof ch.id !== "string" || !ch.id.trim()) {
        errors.push(`${ctx}.id is required`);
      } else if (seenChapterIds.has(ch.id)) {
        errors.push(`${ctx}.id "${ch.id}" is duplicated`);
      } else {
        seenChapterIds.add(ch.id);
      }
      if (ch.index !== i + 1) errors.push(`${ctx}.index must equal ${i + 1}`);
      if (typeof ch.title !== "string" || !ch.title.trim()) errors.push(`${ctx}.title is required`);
      if (ch.act !== 1 && ch.act !== 2) errors.push(`${ctx}.act must be 1 or 2`);
      if (
        !Array.isArray(ch.days) ||
        ch.days.length !== 2 ||
        typeof ch.days[0] !== "number" ||
        typeof ch.days[1] !== "number" ||
        ch.days[0] > ch.days[1]
      ) {
        errors.push(`${ctx}.days must be [startDay, endDay] with startDay <= endDay`);
      }
      if (typeof ch.lens !== "string" || !VALID_LENSES.has(ch.lens)) {
        errors.push(`${ctx}.lens: invalid InfoView "${String(ch.lens)}"`);
      }
      if (ch.curtain !== undefined) {
        if (
          !isRecord(ch.curtain) ||
          typeof ch.curtain.right !== "string" ||
          !VALID_LENSES.has(ch.curtain.right) ||
          typeof ch.curtain.ratio !== "number" ||
          ch.curtain.ratio < 0 ||
          ch.curtain.ratio > 1
        ) {
          errors.push(`${ctx}.curtain must be { right: InfoView, ratio: 0..1 }`);
        }
      }
      validateAtmosphere(ch.atmosphere, `${ctx}.atmosphere`, errors);
      if (typeof ch.durationSec !== "number" || !Number.isFinite(ch.durationSec) || ch.durationSec <= 0) {
        errors.push(`${ctx}.durationSec must be a positive number`);
      } else {
        sumDuration += ch.durationSec;
      }
      if (!Array.isArray(ch.shots)) errors.push(`${ctx}.shots must be an array`);

      if (!Array.isArray(ch.captions) || ch.captions.length === 0) {
        errors.push(`${ctx}.captions must be a non-empty array`);
      } else {
        for (let ci = 0; ci < ch.captions.length; ci++) {
          const cap = ch.captions[ci];
          const cCtx = `${ctx}.captions[${ci}]`;
          if (!isRecord(cap)) {
            errors.push(`${cCtx}: must be an object`);
            continue;
          }
          if (typeof cap.id !== "string" || !cap.id.trim()) errors.push(`${cCtx}.id is required`);
          if (typeof cap.atSec !== "number" || cap.atSec < 0) errors.push(`${cCtx}.atSec must be >= 0`);
          if (typeof cap.holdSec !== "number" || cap.holdSec <= 0) errors.push(`${cCtx}.holdSec must be > 0`);
          if (typeof cap.text !== "string" || !cap.text.trim()) errors.push(`${cCtx}.text is required`);
          if (cap.quote !== undefined) {
            if (
              !isRecord(cap.quote) ||
              typeof cap.quote.seat !== "string" ||
              !cap.quote.seat.trim() ||
              typeof cap.quote.day !== "number" ||
              cap.quote.kind !== "board_post"
            ) {
              errors.push(`${cCtx}.quote must be { seat, day, kind: "board_post" }`);
            }
          }
        }
      }

      if (!Array.isArray(ch.evidence) || ch.evidence.length === 0) {
        errors.push(`${ctx}.evidence must be a non-empty array`);
      } else {
        for (let ei = 0; ei < ch.evidence.length; ei++) {
          const ev = ch.evidence[ei];
          const eCtx = `${ctx}.evidence[${ei}]`;
          if (!isRecord(ev)) {
            errors.push(`${eCtx}: must be an object`);
            continue;
          }
          if (typeof ev.id !== "string" || !ev.id.trim()) errors.push(`${eCtx}.id is required`);
          if (typeof ev.atSec !== "number" || ev.atSec < 0) errors.push(`${eCtx}.atSec must be >= 0`);
          if (typeof ev.holdSec !== "number" || ev.holdSec <= 0) errors.push(`${eCtx}.holdSec must be > 0`);
          if (typeof ev.label !== "string" || !ev.label.trim()) errors.push(`${eCtx}.label is required`);
          if (typeof ev.value !== "string" || !ev.value.trim()) errors.push(`${eCtx}.value is required`);
          if (!isRecord(ev.source) || typeof ev.source.kind !== "string" || !VALID_SOURCE_KINDS.has(ev.source.kind) || typeof ev.source.day !== "number") {
            errors.push(`${eCtx}.source must have valid kind and day`);
          }
          validateStepInside(ev.open, `${eCtx}.open`, errors);
        }
      }

      validateStepInside(ch.stepInside, `${ctx}.stepInside`, errors);
    }

    if (typeof raw.durationSec === "number" && Math.abs(sumDuration - raw.durationSec) > 0.01) {
      errors.push(`durationSec (${raw.durationSec}) must equal sum of chapter durations (${sumDuration})`);
    }
  }

  return errors.length === 0
    ? { ok: true, errors: [], manifest: raw as unknown as EpisodeManifestV1 }
    : { ok: false, errors };
}
