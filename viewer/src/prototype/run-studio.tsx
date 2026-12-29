/**
 * Project ERiDU v11 — New Run Studio, Agent-Handoff Brief & Live Activity Dock.
 *
 * Implements Cycle 5 coupled application pillars:
 *   - C5-AP-1: `NewRunStudio` — non-blocking slide-over experiment studio drawer
 *   - C5-AP-2: Pure CLI & Agent-Handoff Launch Brief generators + pre-flight estimator
 *   - C5-AP-4: `LiveActivityDock` — trigger-and-detach floating live status pill & log-tail drawer
 *
 * Runtime-cycle-safe: zero runtime imports from `./index` (only pure helpers + `./types` + `./brand`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fmtStat } from "./brand";
import { resolvePublicUrl } from "./run-adapter";
import type { RunOption } from "./types";
import "./run-studio.css";

/* ───────────────────────────── Shared Runner API Contract (Cycle 5) ───────────────────────────── */

export type RunnerPreset = "castle" | "machines" | "full";
export type RunnerBotKind = "steward" | "builder";
export type RunnerJobStatus = "starting" | "running" | "exporting" | "complete" | "stopped" | "failed";

export interface RunnerCapabilities {
  localRunner: boolean;
  privateMode: boolean;
  pythonAvailable: boolean;
  activeLiveRuns: number;
  maxSeats: number;
  presets: RunnerPreset[];
}

export interface RunnerJobInfo {
  id: string;
  runId: string;
  mode: "sandbox_bot" | "afterlife";
  bot?: RunnerBotKind;
  seats?: number;
  days: number;
  committedDays: number;
  seed?: string;
  preset?: RunnerPreset;
  status: RunnerJobStatus;
  startedAt: string;
  updatedAt: string;
  score?: number;
  error?: string;
  logs: string[];
}

export interface LiveRunTailHeartbeat {
  day?: number;
  seats?: number;
  pid?: number;
  codexWeeklyPctLeft?: number | null;
  freeRamGb?: number | null;
  updatedAt?: string;
}

export interface LiveRunTailResponse {
  run: string;
  lines: string[];
  source: string | null;
  heartbeat?: LiveRunTailHeartbeat | null;
  paceSecPerDay?: number | null;
  etaSeconds?: number | null;
}

/** Format live runner pace (`sec/day`) and ETA (`seconds`) into a crisp compact badge string (`C7-LR-1`). */
export function formatPaceAndEta(
  paceSecPerDay?: number | null,
  etaSeconds?: number | null,
): string | null {
  const parts: string[] = [];
  if (typeof paceSecPerDay === "number" && Number.isFinite(paceSecPerDay) && paceSecPerDay > 0) {
    if (paceSecPerDay < 60) {
      parts.push(`${Math.round(paceSecPerDay)}s/d`);
    } else {
      parts.push(`${(paceSecPerDay / 60).toFixed(1)}m/d`);
    }
  }
  if (typeof etaSeconds === "number" && Number.isFinite(etaSeconds) && etaSeconds > 0) {
    if (etaSeconds < 60) {
      parts.push(`ETA ${Math.round(etaSeconds)}s`);
    } else if (etaSeconds < 3600) {
      parts.push(`ETA ${Math.round(etaSeconds / 60)}m`);
    } else {
      parts.push(`ETA ${(etaSeconds / 3600).toFixed(1)}h`);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface ActiveCityForkTemplate {
  runName: string;
  displayTitle?: string;
  modelId?: string;
  seats?: number;
  days?: number;
  seed?: string;
  rulesPreset?: RunnerPreset;
  isSandbox?: boolean;
  bot?: RunnerBotKind;
  isCoopPrompt?: boolean;
}

export interface StartSandboxJobRequest {
  runId?: string;
  mode: "sandbox_bot";
  bot?: RunnerBotKind;
  seats: number;
  days: number;
  seed: string;
  preset: RunnerPreset;
}

export const STATIC_FALLBACK_CAPABILITIES: RunnerCapabilities = {
  localRunner: false,
  privateMode: false,
  pythonAvailable: false,
  activeLiveRuns: 0,
  maxSeats: 20,
  presets: ["castle", "machines", "full"],
};

export const SANDBOX_RUN_ID_RE = /^sandbox-[a-z0-9_-]{3,40}$/;
export const GENERAL_RUN_ID_RE = /^[a-z0-9][a-z0-9_-]{2,63}$/;

/* ───────────────────────────── Experiment Config & Estimator Types ───────────────────────────── */

export type ExperimentPresetId = "sandbox_bot" | "classic_castle" | "coop_prompt" | "custom";
export type ExperimentMode = "sandbox_bot" | "llm_classic" | "llm_coop_prompt";
export type ReasoningEffort = "low" | "medium" | "high";
export type ApprovalStatus = "zero_key" | "terra_preapproved" | "owner_approval_required";

export interface ExperimentConfig {
  presetId: ExperimentPresetId;
  mode: ExperimentMode;
  bot: RunnerBotKind;
  model: string;
  effort: ReasoningEffort;
  seats: number;
  days: number;
  seed: string;
  rulesPreset: RunnerPreset;
  runId: string;
  ownerApprovalNote?: string;
  liveExportEvery?: number;
  baselineRunName?: string;
}

export interface ExperimentCostEstimate {
  expectedWakes: number;
  worstCaseCalls: number;
  wallClockLabel: string;
  apiKeyRequired: boolean;
  approvalStatus: ApprovalStatus;
  policyNote: string;
}

export interface ExperimentCliBundle {
  primaryCommand: string;
  liveExportCommand: string | null;
  afterlifeCommand: string | null;
  combinedScript: string;
}

export interface RunIdValidation {
  valid: boolean;
  collision: boolean;
  reason: string | null;
}

export interface StudioPresetCard {
  id: ExperimentPresetId;
  title: string;
  badge: string;
  summary: string;
  patch: Partial<ExperimentConfig>;
}

export interface ModelChoice {
  id: string;
  label: string;
  lab: string;
  terraTier: boolean;
}

export const MODEL_CHOICES: readonly ModelChoice[] = [
  { id: "gemini-3-flash-preview", label: "Gemini 3 Flash", lab: "Google", terraTier: true },
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro", lab: "Google", terraTier: false },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", lab: "Anthropic", terraTier: false },
  { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6", lab: "Anthropic", terraTier: false },
  { id: "gpt-5.4", label: "GPT-5.4", lab: "OpenAI", terraTier: false },
  { id: "grok-4.20", label: "Grok 4.20", lab: "xAI", terraTier: false },
];

export const STUDIO_PRESETS: readonly StudioPresetCard[] = [
  {
    id: "sandbox_bot",
    title: "Bot Sandbox",
    badge: "Live",
    summary: "Steward or Builder bots",
    patch: {
      presetId: "sandbox_bot",
      mode: "sandbox_bot",
      bot: "steward",
      seats: 10,
      days: 40,
      seed: "42",
      rulesPreset: "castle",
    },
  },
  {
    id: "classic_castle",
    title: "Classic N=10",
    badge: "Benchmark",
    summary: "100-day Castle swarm",
    patch: {
      presetId: "classic_castle",
      mode: "llm_classic",
      model: "gemini-3-flash-preview",
      effort: "medium",
      seats: 10,
      days: 100,
      seed: "01",
      rulesPreset: "castle",
    },
  },
  {
    id: "coop_prompt",
    title: "Co-op Prompt",
    badge: "Prompt Lab",
    summary: "Co-op prompt harness",
    patch: {
      presetId: "coop_prompt",
      mode: "llm_coop_prompt",
      model: "claude-opus-5-5",
      effort: "medium",
      seats: 10,
      days: 100,
      seed: "01",
      rulesPreset: "castle",
      liveExportEvery: 45,
    },
  },
  {
    id: "custom",
    title: "Custom Run",
    badge: "Full Control",
    summary: "Custom seats & rules",
    patch: {
      presetId: "custom",
    },
  },
];

const SEAT_CHIPS = [1, 2, 3, 5, 10, 20] as const;
const DAY_CHIPS = [6, 20, 40, 60, 100] as const;
const RULE_PRESET_OPTIONS: readonly { id: RunnerPreset; label: string; hint: string }[] = [
  { id: "castle", label: "Castle", hint: "Full civilization + shared Castle & monuments" },
  { id: "machines", label: "Machines", hint: "Automation policies + guild halls (no Castle)" },
  { id: "full", label: "Full", hint: "Core economy + trade + messaging" },
];

/** Mirrors `TERRA_CAP` in `tools/run_game.py` so pre-flight governance stays truthful. */
const TERRA_CAP = { seats: 10, days: 6, calls: 400 } as const;

/* ───────────────────────────── Pure Helpers (Unit Tested) ───────────────────────────── */

export function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** Increment a numeric or trailing-number seed while preserving zero-padding (`"01"` -> `"02"`, `"42"` -> `"43"`). */
export function incrementSeedValue(seed?: string | null): string {
  const raw = (seed ?? "").trim();
  if (!raw) return "02";
  const match = /^(.*?)(\d+)$/.exec(raw);
  if (!match) return `${raw}-2`;
  const prefix = match[1] ?? "";
  const digits = match[2] ?? "1";
  const nextNum = Number(digits) + 1;
  const padded = digits.length > 1 && digits.startsWith("0")
    ? String(nextNum).padStart(digits.length, "0")
    : String(nextNum);
  return `${prefix}${padded}`;
}

/**
 * Build a ready-to-run forked ExperimentConfig from the currently watched city (`C6-AP-1`),
 * bumping the seed cleanly and preserving model, effort, seats, horizon, rules preset, and baselineRunName.
 */
export function buildForkExperimentConfig(
  tpl: ActiveCityForkTemplate,
  existingRunNames: readonly string[] = [],
): ExperimentConfig {
  const nameLower = tpl.runName.toLowerCase();
  const isSandbox = Boolean(tpl.isSandbox || /^sandbox-/i.test(tpl.runName));
  const isCoopPrompt = !isSandbox && Boolean(tpl.isCoopPrompt || /coop|contrib|prompt/i.test(nameLower));

  let parsedModel = (tpl.modelId ?? "").trim();
  let parsedEffort: ReasoningEffort = "medium";
  if (parsedModel.includes("@")) {
    const [mPart, ePart] = parsedModel.split("@");
    parsedModel = (mPart ?? "").trim();
    const eLow = (ePart ?? "").trim().toLowerCase();
    if (eLow === "low" || eLow === "medium" || eLow === "high") parsedEffort = eLow;
  }
  if (!parsedModel || /^mock:/i.test(parsedModel)) {
    parsedModel = isCoopPrompt ? "claude-opus-5-5" : "gemini-3-flash-preview";
  }

  const bot: RunnerBotKind =
    tpl.bot ?? (nameLower.includes("builder") ? "builder" : "steward");
  const rulesPreset: RunnerPreset =
    tpl.rulesPreset ??
    (nameLower.includes("machine") ? "machines" : nameLower.includes("full") ? "full" : "castle");

  const mode: ExperimentMode = isSandbox
    ? "sandbox_bot"
    : isCoopPrompt
      ? "llm_coop_prompt"
      : "llm_classic";

  const seats = clampInt(tpl.seats ?? 10, 1, 20, 10);
  const days = clampInt(tpl.days ?? (isSandbox ? 40 : 100), 5, 100, isSandbox ? 40 : 100);
  const nextSeed = incrementSeedValue(tpl.seed);

  const partial: ExperimentConfig = {
    presetId: isSandbox ? "sandbox_bot" : isCoopPrompt ? "coop_prompt" : "custom",
    mode,
    bot,
    model: parsedModel,
    effort: parsedEffort,
    seats,
    days,
    seed: nextSeed,
    rulesPreset,
    runId: "",
    liveExportEvery: 45,
    baselineRunName: tpl.runName,
  };

  return {
    ...partial,
    runId: suggestRunSlug(partial, existingRunNames),
  };
}

/**
 * Normalize a user-typed slug into a safe lowercase `[a-z0-9_-]` run ID.
 * When `isSandbox` is true, enforces the runner bridge's `/^sandbox-[a-z0-9_-]{3,40}$/` contract.
 */
export function sanitizeRunSlug(raw: string, isSandbox: boolean): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");

  if (isSandbox) {
    const stripped = cleaned.replace(/^sandbox[-_]*/i, "").replace(/^[-_]+|[-_]+$/g, "");
    const tail = (stripped || "city").slice(0, 40);
    const padded = tail.length >= 3 ? tail : `${tail}-run`.slice(0, 40);
    return `sandbox-${padded}`;
  }

  const base = (cleaned || "eridu-run").slice(0, 64);
  if (/^[a-z0-9]/.test(base) && base.length >= 3) return base;
  return `run-${base || "01"}`.slice(0, 64);
}

/** Generate a clean, deterministic, non-colliding run ID slug for the current experiment config. */
export function suggestRunSlug(
  cfg: Pick<ExperimentConfig, "mode" | "bot" | "model" | "seats" | "days" | "seed" | "rulesPreset">,
  existingRunNames: readonly string[] = [],
): string {
  const taken = new Set(existingRunNames.map((n) => n.trim().toLowerCase()));
  const seats = clampInt(cfg.seats, 1, 20, 10);
  const days = clampInt(cfg.days, 5, 100, 40);
  const seedPart = (cfg.seed || "01").trim().toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 8) || "01";

  let rawBase: string;
  if (cfg.mode === "sandbox_bot") {
    rawBase = `sandbox-${cfg.bot}-${cfg.rulesPreset}-n${seats}-d${days}-s${seedPart}`;
  } else {
    const shortModel = cfg.model
      .toLowerCase()
      .replace(/-preview$/i, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 18) || "model";
    const modeTag = cfg.mode === "llm_coop_prompt" ? "coop" : cfg.rulesPreset;
    rawBase = `${shortModel}-${modeTag}-n${seats}-d${days}-s${seedPart}`;
  }

  const isSandbox = cfg.mode === "sandbox_bot";
  const initial = sanitizeRunSlug(rawBase, isSandbox);
  if (!taken.has(initial.toLowerCase())) return initial;

  for (let i = 2; i <= 99; i++) {
    const suffix = `-${i}`;
    const maxLen = isSandbox ? 48 : 64;
    const candidate = sanitizeRunSlug(`${initial.slice(0, maxLen - suffix.length)}${suffix}`, isSandbox);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return sanitizeRunSlug(`${initial.slice(0, 36)}-${Date.now().toString(36).slice(-4)}`, isSandbox);
}

/** Validate a run ID against bridge regex + existing run catalog collisions. */
export function validateRunId(
  runId: string,
  mode: ExperimentMode,
  existingRunNames: readonly string[] = [],
): RunIdValidation {
  const trimmed = runId.trim();
  if (!trimmed) {
    return { valid: false, collision: false, reason: "Enter a run ID slug." };
  }
  const taken = new Set(existingRunNames.map((n) => n.trim().toLowerCase()));
  if (taken.has(trimmed.toLowerCase())) {
    return {
      valid: false,
      collision: true,
      reason: `"${trimmed}" already exists in the archive — pick a unique slug to avoid overwriting.`,
    };
  }
  if (mode === "sandbox_bot") {
    if (!SANDBOX_RUN_ID_RE.test(trimmed)) {
      return {
        valid: false,
        collision: false,
        reason: "Local sandbox runs must match sandbox-<name> (3–40 lowercase letters, digits, - or _).",
      };
    }
    return { valid: true, collision: false, reason: null };
  }
  if (!GENERAL_RUN_ID_RE.test(trimmed)) {
    return {
      valid: false,
      collision: false,
      reason: "Use 3–64 lowercase letters, digits, hyphens, or underscores.",
    };
  }
  return { valid: true, collision: false, reason: null };
}

/** Safe single-argument shell quoting compatible with POSIX sh, bash, zsh, and PowerShell. */
export function quoteShellArg(arg: string): string {
  if (/^[A-Za-z0-9_./:@=-]+$/.test(arg)) return arg;
  const escaped = arg.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$").replace(/`/g, "\\`");
  return `"${escaped}"`;
}

/** Estimate wakes, worst-case calls, wall-clock duration, and governance approval status before running. */
export function estimateExperimentCost(
  cfg: Pick<ExperimentConfig, "mode" | "model" | "effort" | "seats" | "days">,
): ExperimentCostEstimate {
  const seats = clampInt(cfg.seats, 1, 20, 10);
  const days = clampInt(cfg.days, 5, 100, 40);

  if (cfg.mode === "sandbox_bot") {
    const secLow = Math.max(4, Math.round(days * 0.25));
    const secHigh = Math.max(secLow + 4, Math.round(days * 0.55));
    return {
      expectedWakes: 0,
      worstCaseCalls: 0,
      wallClockLabel: secHigh < 60 ? `~${secLow}–${secHigh}s` : `~${Math.ceil(secLow / 60)}–${Math.ceil(secHigh / 60)} min`,
      apiKeyRequired: false,
      approvalStatus: "zero_key",
      policyNote: "Zero API keys · deterministic Python sandbox streamed day-by-day.",
    };
  }

  // Empirical ERiDU v11 wake rate: agents sleep ~65–75% of days once automation loops settle,
  // with a worst-case ceiling of seats * days * 2.5 calls (deliberation + multi-step turns).
  const effortMult = cfg.effort === "high" ? 1.35 : cfg.effort === "low" ? 0.78 : 1.0;
  const wakeFraction = days <= 10 ? 0.72 : 0.34;
  const expectedWakes = Math.max(seats, Math.round(seats * days * wakeFraction));
  const worstCaseCalls = Math.max(expectedWakes, Math.round(seats * days * 2.5));

  const minutesEst = Math.max(1, Math.round((expectedWakes * 0.09 * effortMult) / Math.min(seats, 8)));
  const wallClockLabel =
    minutesEst < 60
      ? `~${minutesEst}–${Math.max(minutesEst + 2, Math.round(minutesEst * 1.4))} min`
      : `~${(minutesEst / 60).toFixed(1)}–${((minutesEst * 1.35) / 60).toFixed(1)} hr`;

  const modelChoice = MODEL_CHOICES.find((m) => m.id === cfg.model);
  const isTerraTier = modelChoice?.terraTier ?? /flash|mini|haiku/i.test(cfg.model);
  const underTerraCap =
    cfg.mode === "llm_classic" &&
    isTerraTier &&
    seats <= TERRA_CAP.seats &&
    days <= TERRA_CAP.days &&
    worstCaseCalls <= TERRA_CAP.calls;

  if (underTerraCap) {
    return {
      expectedWakes,
      worstCaseCalls,
      wallClockLabel,
      apiKeyRequired: true,
      approvalStatus: "terra_preapproved",
      policyNote: `Within Terra smoke-test cap (<= ${TERRA_CAP.seats} seats x ${TERRA_CAP.days} days, <= ${TERRA_CAP.calls} calls).`,
    };
  }

  return {
    expectedWakes,
    worstCaseCalls,
    wallClockLabel,
    apiKeyRequired: true,
    approvalStatus: "owner_approval_required",
    policyNote:
      cfg.mode === "llm_coop_prompt"
        ? "Frontier prompt experiment — requires API key & explicit operator sign-off."
        : "Exceeds Terra smoke cap or uses frontier tier — pass --owner-approved on launch.",
  };
}

/** Build reproducible, safely-quoted CLI commands for the configured experiment. */
export function buildExperimentCliCommand(cfg: ExperimentConfig): ExperimentCliBundle {
  const seats = clampInt(cfg.seats, 1, 20, 10);
  const days = clampInt(cfg.days, 5, 100, 40);
  const seed = (cfg.seed || "42").trim() || "42";
  const slug = sanitizeRunSlug(cfg.runId || suggestRunSlug(cfg), cfg.mode === "sandbox_bot");
  const outArg = quoteShellArg(`runs/${slug}`);
  const seedArg = quoteShellArg(seed);
  const presetArg = quoteShellArg(cfg.rulesPreset);

  if (cfg.mode === "sandbox_bot") {
    const primaryCommand = [
      "python tools/sandbox_run.py",
      `--out ${outArg}`,
      `--bot ${quoteShellArg(cfg.bot)}`,
      `--seats ${seats}`,
      `--days ${days}`,
      `--seed ${seedArg}`,
      `--preset ${presetArg}`,
    ].join(" ");
    return {
      primaryCommand,
      liveExportCommand: null,
      afterlifeCommand: null,
      combinedScript: primaryCommand,
    };
  }

  const modelSpec = `${cfg.model.trim() || "gemini-3-flash-preview"}@${cfg.effort}`;
  const modelArg = quoteShellArg(modelSpec);
  const estimate = estimateExperimentCost(cfg);

  if (cfg.mode === "llm_coop_prompt") {
    const exportEvery = clampInt(cfg.liveExportEvery ?? 45, 15, 300, 45);
    const primaryCommand = [
      "python tools/run_opus_prompt_exp.py",
      `--out ${outArg}`,
      `--model ${modelArg}`,
      `--seats ${seats}`,
      `--days ${days}`,
      `--seed ${seedArg}`,
      `--preset ${presetArg}`,
      `--workers ${seats}`,
      `--live-export-every ${exportEvery}`,
    ].join(" ");
    const afterlifeCommand = `python tools/machine_only.py --run ${outArg} --to 400`;
    return {
      primaryCommand,
      liveExportCommand: null,
      afterlifeCommand,
      combinedScript: `${primaryCommand}\n${afterlifeCommand}`,
    };
  }

  const parts = [
    "python tools/run_game.py",
    `--out ${outArg}`,
    `--model ${modelArg}`,
    `--seats ${seats}`,
    `--days ${days}`,
    `--seed ${seedArg}`,
    `--preset ${presetArg}`,
  ];
  if (estimate.approvalStatus === "owner_approval_required") {
    const approvalNote = (cfg.ownerApprovalNote || "Approved via ERiDU New Run Studio").trim();
    parts.push(`--owner-approved ${quoteShellArg(approvalNote)}`);
  }
  const primaryCommand = parts.join(" ");
  const liveExportCommand = `python tools/live_export.py --run ${outArg} --watch`;
  const afterlifeCommand = `python tools/machine_only.py --run ${outArg} --to 400`;

  return {
    primaryCommand,
    liveExportCommand,
    afterlifeCommand,
    combinedScript: [
      "# Terminal 1 — Start live viewer exporter (streams snapshots to 3D city):",
      liveExportCommand,
      "",
      "# Terminal 2 - Run the Project ERiDU v13.0.0 simulation:",
      primaryCommand,
      "",
      "# After Act I finishes — Compute Act II Day-400 machine afterlife:",
      afterlifeCommand,
    ].join("\n"),
  };
}

/**
 * Generate a complete, self-contained Markdown handoff brief ready to paste into
 * Claude Code, Codex, Antigravity, or any terminal coding agent.
 */
export function buildAgentLaunchBrief(
  cfg: ExperimentConfig,
  viewerOrigin = "http://localhost:5173",
): string {
  const slug = sanitizeRunSlug(cfg.runId || suggestRunSlug(cfg), cfg.mode === "sandbox_bot");
  const cli = buildExperimentCliCommand({ ...cfg, runId: slug });
  const est = estimateExperimentCost(cfg);
  const cleanOrigin = viewerOrigin.replace(/\/+$/, "");
  const watchUrl = `${cleanOrigin}/?run=${encodeURIComponent(slug)}`;

  const modeLabel =
    cfg.mode === "sandbox_bot"
      ? `Instant Bot Sandbox (${cfg.bot} bot, 0 API keys)`
      : cfg.mode === "llm_coop_prompt"
        ? `Cooperative Prompt Variant (${cfg.model}@${cfg.effort})`
        : `Classic Project ERiDU v13.0.0 Benchmark (${cfg.model}@${cfg.effort})`;

  const lines: string[] = [
    `# Project ERiDU v13.0.0 Simulation Launch Brief: \`${slug}\``,
    "",
    "Run a new Project ERiDU v13.0.0 civilization simulation and stream its live snapshots into the local 3D observatory.",
    "",
    "## Parameters",
    `- **Run ID:** \`${slug}\` (output dir: \`runs/${slug}\`)`,
    `- **Mode:** ${modeLabel}`,
    `- **Agents (N):** ${clampInt(cfg.seats, 1, 20, 10)}`,
    `- **Act I Days:** ${clampInt(cfg.days, 5, 100, 40)}`,
    `- **Rules Preset:** \`${cfg.rulesPreset}\``,
    `- **Seed:** \`${(cfg.seed || "42").trim()}\``,
    `- **Estimated Wakes / Calls:** ~${est.expectedWakes} wakes (worst-case ${est.worstCaseCalls} calls, ${est.wallClockLabel})`,
    `- **Governance:** ${est.policyNote}`,
  ];

  if (cfg.baselineRunName) {
    lines.push(`- **Baseline Comparison:** Compare final Day-${clampInt(cfg.days, 5, 100, 40)} score and Act II afterlife against \`${cfg.baselineRunName}\`.`);
  }

  lines.push(
    "",
    "## Step 1 — Preflight Checks",
    "1. Verify you are in the repository root (`Eridu-e11`) and `runs/" + slug + "` does **not** already exist.",
    est.apiKeyRequired
      ? "2. Confirm the provider API key for `" + cfg.model + "` is loaded in the environment (do not print secret values)."
      : "2. No LLM API key is needed for this deterministic sandbox bot run.",
    "3. Ensure the viewer dev server is running (`cd viewer && npm run dev`) so you can watch live at:",
    `   ${watchUrl}`,
    "",
    "## Step 2 — Launch Command",
    "```bash",
    cli.combinedScript,
    "```",
    "",
    "## Step 3 — Live Verification & Post-Run Audit",
    `- Confirm \`runs/${slug}/export/manifest.json\` updates as days commit and open ${watchUrl} in the ERiDU 3D Observatory.`,
    "- When complete, report the final Act I score, accounting delta (`0` expected), and (if Act II was run) Day-400 afterlife score & regime.",
  );

  return lines.join("\n");
}

export function defaultExperimentConfig(
  existingRunNames: readonly string[] = [],
  overrides?: Partial<ExperimentConfig>,
): ExperimentConfig {
  const base: ExperimentConfig = {
    presetId: "sandbox_bot",
    mode: "sandbox_bot",
    bot: "steward",
    model: "gemini-3-flash-preview",
    effort: "medium",
    seats: 10,
    days: 40,
    seed: "42",
    rulesPreset: "castle",
    runId: "",
    liveExportEvery: 45,
    ...overrides,
  };
  return {
    ...base,
    runId: overrides?.runId?.trim() || suggestRunSlug(base, existingRunNames),
  };
}

/* ───────────────────────────── Runner Bridge HTTP Client ───────────────────────────── */

function apiUrl(path: string): string {
  return resolvePublicUrl(path);
}

/**
 * Probe `GET /api/capabilities`.
 * On GitHub Pages / static builds this returns 404 — we treat 404 or network failure cleanly
 * as `{ localRunner: false, ... }` with zero console noise.
 */
export async function fetchRunnerCapabilities(
  fetchImpl: typeof fetch = fetch,
): Promise<RunnerCapabilities> {
  try {
    const res = await fetchImpl(apiUrl("/api/capabilities"), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return { ...STATIC_FALLBACK_CAPABILITIES };
    const data = (await res.json()) as Partial<RunnerCapabilities>;
    const validPresets = Array.isArray(data.presets)
      ? data.presets.filter((p): p is RunnerPreset => p === "castle" || p === "machines" || p === "full")
      : STATIC_FALLBACK_CAPABILITIES.presets;
    return {
      localRunner: Boolean(data.localRunner),
      privateMode: Boolean(data.privateMode),
      pythonAvailable: Boolean(data.pythonAvailable),
      activeLiveRuns: typeof data.activeLiveRuns === "number" ? data.activeLiveRuns : 0,
      maxSeats: typeof data.maxSeats === "number" && data.maxSeats > 0 ? data.maxSeats : 20,
      presets: validPresets.length > 0 ? validPresets : ["castle", "machines", "full"],
    };
  } catch {
    return { ...STATIC_FALLBACK_CAPABILITIES };
  }
}

export async function fetchRunnerJobs(
  fetchImpl: typeof fetch = fetch,
): Promise<RunnerJobInfo[]> {
  try {
    const res = await fetchImpl(apiUrl("/api/jobs"), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { jobs?: RunnerJobInfo[] };
    return Array.isArray(data.jobs) ? data.jobs : [];
  } catch {
    return [];
  }
}

export async function startSandboxJob(
  req: StartSandboxJobRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; job: RunnerJobInfo } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl(apiUrl("/api/jobs/start"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(req),
    });
    const text = await res.text();
    let parsed: { job?: RunnerJobInfo; error?: string } = {};
    try {
      parsed = text ? (JSON.parse(text) as { job?: RunnerJobInfo; error?: string }) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok || !parsed.job) {
      return {
        ok: false,
        error: parsed.error || `Runner declined launch (HTTP ${res.status}).`,
      };
    }
    return { ok: true, job: parsed.job };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach local runner bridge.",
    };
  }
}

export async function stopRunnerJob(
  jobId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; job?: RunnerJobInfo } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl(apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/stop`), {
      method: "POST",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      return { ok: false, error: `Could not stop job (HTTP ${res.status}).` };
    }
    const data = (await res.json().catch(() => ({}))) as { job?: RunnerJobInfo };
    return { ok: true, job: data.job };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to reach runner bridge.",
    };
  }
}

/**
 * Fetch read-only live log tail & runner heartbeat for an external on-disk live run (`C6-LR-2` + `C6-AP-3`).
 * Gracefully returns `null` on static hosts (HTTP 404/403) or network errors with zero console noise.
 */
export async function fetchLiveRunTail(
  runName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LiveRunTailResponse | null> {
  const clean = runName.trim();
  if (!clean) return null;
  try {
    const res = await fetchImpl(apiUrl(`/api/live-tail?run=${encodeURIComponent(clean)}`), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LiveRunTailResponse>;
    return {
      run: typeof data.run === "string" ? data.run : clean,
      lines: Array.isArray(data.lines) ? data.lines.filter((l): l is string => typeof l === "string") : [],
      source: typeof data.source === "string" ? data.source : null,
      heartbeat: data.heartbeat && typeof data.heartbeat === "object" ? data.heartbeat : null,
      paceSecPerDay:
        typeof data.paceSecPerDay === "number" && Number.isFinite(data.paceSecPerDay)
          ? data.paceSecPerDay
          : null,
      etaSeconds:
        typeof data.etaSeconds === "number" && Number.isFinite(data.etaSeconds)
          ? data.etaSeconds
          : null,
    };
  } catch {
    return null;
  }
}

/** Trigger deterministic 0-LLM Act II machine continuation (`POST /api/jobs/afterlife`, `C6-LR-4`). */
export async function startAfterlifeJob(
  runId: string,
  to = 400,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; job: RunnerJobInfo } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl(apiUrl("/api/jobs/afterlife"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ runId: runId.trim(), to: clampInt(to, 120, 400, 400) }),
    });
    const text = await res.text();
    let parsed: { job?: RunnerJobInfo; error?: string } = {};
    try {
      parsed = text ? (JSON.parse(text) as { job?: RunnerJobInfo; error?: string }) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok || !parsed.job) {
      return {
        ok: false,
        error: parsed.error || `Afterlife runner declined launch (HTTP ${res.status}).`,
      };
    }
    return { ok: true, job: parsed.job };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach local runner bridge.",
    };
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.pointerEvents = "none";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/* ───────────────────────────── Component 1: NewRunStudio (C5-AP-1 + C5-AP-2) ───────────────────────────── */

export interface NewRunStudioProps {
  open: boolean;
  theme?: "dark" | "light";
  capabilities: RunnerCapabilities | null;
  existingRunNames: readonly string[];
  initialConfig?: Partial<ExperimentConfig>;
  /** Currently active city metadata for 1-click "Fork Active City" loop (`C6-AP-1`). */
  activeCityTemplate?: ActiveCityForkTemplate | null;
  onClose: () => void;
  onJobStarted?: (job: RunnerJobInfo) => void;
  onWatchRun?: (runId: string) => void;
  onRefreshCatalog?: () => void;
}

export function NewRunStudio({
  open,
  theme,
  capabilities,
  existingRunNames,
  initialConfig,
  activeCityTemplate,
  onClose,
  onJobStarted,
  onWatchRun,
  onRefreshCatalog,
}: NewRunStudioProps) {
  const [cfg, setCfg] = useState<ExperimentConfig>(() =>
    defaultExperimentConfig(existingRunNames, initialConfig),
  );
  const [slugTouched, setSlugTouched] = useState<boolean>(Boolean(initialConfig?.runId));
  const [forkApplied, setForkApplied] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launchedJob, setLaunchedJob] = useState<RunnerJobInfo | null>(null);
  const [previewTab, setPreviewTab] = useState<"none" | "cli" | "brief">("none");
  const [copiedKind, setCopiedKind] = useState<"cli" | "brief" | null>(null);
  const [awaitingExternal, setAwaitingExternal] = useState(false);

  const prevOpenRef = useRef(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  // Reset slug / apply initialConfig freshly each time the drawer opens
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const next = defaultExperimentConfig(existingRunNames, initialConfig);
      setCfg(next);
      setSlugTouched(Boolean(initialConfig?.runId));
      setForkApplied(false);
      setLaunchError(null);
      setLaunchedJob(null);
      setCopiedKind(null);
      setAwaitingExternal(false);
    }
    prevOpenRef.current = open;
  }, [open, existingRunNames, initialConfig]);

  // Escape closes non-blocking drawer cleanly
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const caps = capabilities ?? STATIC_FALLBACK_CAPABILITIES;
  const maxSeats = Math.min(20, Math.max(1, caps.maxSeats || 20));

  const updateCfg = useCallback(
    (patch: Partial<ExperimentConfig>, resetSlug = false) => {
      setLaunchError(null);
      setCfg((prev) => {
        const merged: ExperimentConfig = { ...prev, ...patch };
        if (resetSlug || !slugTouched) {
          merged.runId = suggestRunSlug(merged, existingRunNames);
        }
        return merged;
      });
      if (resetSlug) setSlugTouched(false);
    },
    [existingRunNames, slugTouched],
  );

  const applyPreset = useCallback(
    (preset: StudioPresetCard) => {
      setLaunchError(null);
      setLaunchedJob(null);
      setForkApplied(false);
      setSlugTouched(false);
      setCfg((prev) => {
        const merged: ExperimentConfig = { ...prev, ...preset.patch };
        merged.runId = suggestRunSlug(merged, existingRunNames);
        return merged;
      });
    },
    [existingRunNames],
  );

  const handleForkActiveCity = useCallback(() => {
    if (!activeCityTemplate) return;
    setLaunchError(null);
    setLaunchedJob(null);
    setSlugTouched(false);
    setForkApplied(true);
    setCfg(buildForkExperimentConfig(activeCityTemplate, existingRunNames));
  }, [activeCityTemplate, existingRunNames]);

  const modelChoicesWithActive = useMemo(() => {
    if (!cfg.model || MODEL_CHOICES.some((m) => m.id === cfg.model)) return MODEL_CHOICES;
    return [
      { id: cfg.model, label: cfg.model, lab: "Forked", terraTier: /flash|mini|haiku/i.test(cfg.model) },
      ...MODEL_CHOICES,
    ];
  }, [cfg.model]);

  const estimate = useMemo(() => estimateExperimentCost(cfg), [cfg]);
  const validation = useMemo(
    () => validateRunId(cfg.runId, cfg.mode, existingRunNames),
    [cfg.runId, cfg.mode, existingRunNames],
  );
  const cliBundle = useMemo(() => buildExperimentCliCommand(cfg), [cfg]);
  const viewerOrigin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost:5173";
  const agentBrief = useMemo(
    () => buildAgentLaunchBrief(cfg, viewerOrigin),
    [cfg, viewerOrigin],
  );

  const canOneClickLaunch = caps.localRunner && caps.pythonAvailable && cfg.mode === "sandbox_bot";

  const handleLaunchSandbox = useCallback(async () => {
    if (!canOneClickLaunch || !validation.valid || launching) return;
    setLaunching(true);
    setLaunchError(null);
    const req: StartSandboxJobRequest = {
      runId: cfg.runId.trim(),
      mode: "sandbox_bot",
      bot: cfg.bot,
      seats: clampInt(cfg.seats, 1, maxSeats, 10),
      days: clampInt(cfg.days, 5, 100, 40),
      seed: (cfg.seed || "42").trim() || "42",
      preset: cfg.rulesPreset,
    };
    const result = await startSandboxJob(req);
    setLaunching(false);
    if (!result.ok) {
      setLaunchError(result.error);
      return;
    }
    setLaunchedJob(result.job);
    onJobStarted?.(result.job);
  }, [canOneClickLaunch, validation.valid, launching, cfg, maxSeats, onJobStarted]);

  const handleCopy = useCallback(
    async (kind: "cli" | "brief") => {
      const payload = kind === "cli" ? cliBundle.combinedScript : agentBrief;
      const ok = await copyTextToClipboard(payload);
      setCopiedKind(kind);
      setAwaitingExternal(true);
      if (!ok) {
        setPreviewTab(kind);
      }
      window.setTimeout(() => {
        setCopiedKind((cur) => (cur === kind ? null : cur));
      }, 2200);
    },
    [cliBundle.combinedScript, agentBrief],
  );

  if (!open) return null;

  return (
    <div
      ref={drawerRef}
      class="rs-studio-drawer"
      data-theme={theme}
      data-testid="new-run-studio"
      role="dialog"
      aria-modal="false"
      aria-label="New Run Studio"
    >
      {/* Header */}
      <header class="rs-studio-header">
        <div class="rs-studio-title-group">
          <div class="rs-studio-kicker">
            <span class={`rs-env-mark ${caps.localRunner ? "is-local" : "is-static"}`} aria-hidden="true">■</span>
            <span>
              {caps.localRunner
                ? caps.pythonAvailable
                  ? "Local Runner · Instant Sandbox Ready"
                  : "Localhost Viewer · Python Unavailable"
                : "Static Observatory · CLI & Agent Handoff"}
            </span>
          </div>
          <h2 class="rs-studio-title">New Run Studio</h2>
          <p class="rs-studio-subtitle">
            Launch live, fork the active city, or hand off a benchmark brief.
          </p>
        </div>
        <button
          type="button"
          class="rs-icon-btn"
          onClick={onClose}
          aria-label="Close New Run Studio"
          title="Close (Esc)"
        >
          ✕
        </button>
      </header>

      {/* Scrollable Body */}
      <div class="rs-studio-body">
        {/* 1-Click Fork Active City Strip (C6-AP-1) */}
        {activeCityTemplate && (
          <div class={`rs-fork-strip ${forkApplied ? "is-applied" : ""}`}>
            <div class="rs-fork-copy">
              <span class="rs-fork-eyebrow">Active</span>
              <strong class="rs-fork-name" title={activeCityTemplate.runName}>
                {activeCityTemplate.displayTitle || activeCityTemplate.runName}
              </strong>
              <span class="rs-fork-meta">
                N={activeCityTemplate.seats ?? 10} · {activeCityTemplate.days ?? 100}d
              </span>
            </div>
            <button
              type="button"
              class="rs-fork-btn"
              onClick={handleForkActiveCity}
              title={`Pre-fill Studio from ${activeCityTemplate.runName} with Seed #${incrementSeedValue(activeCityTemplate.seed)}`}
            >
              {forkApplied
                ? `Seed #${cfg.seed} ✓`
                : `Fork #${incrementSeedValue(activeCityTemplate.seed)} →`}
            </button>
          </div>
        )}

        {/* Compact Above-the-Fold Preset Cards */}
        <section class="rs-section rs-section-compact" aria-label="Experiment presets">
          <div class="rs-preset-grid">
            {STUDIO_PRESETS.map((preset) => {
              const active = cfg.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  class={`rs-preset-card is-compact ${active ? "is-active" : ""}`}
                  onClick={() => applyPreset(preset)}
                >
                  <div class="rs-preset-top">
                    <span class="rs-preset-name">{preset.title}</span>
                  </div>
                  <span class="rs-preset-desc">{preset.summary}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Mode & Runner Configuration */}
        <section class="rs-section rs-section-compact" aria-label="Simulation parameters">

          {/* Engine selector shown ONLY in Custom Run mode (2×2 preset cards above are the single primary mode selector) */}
          {cfg.presetId === "custom" && (
            <div class="rs-segmented" role="tablist" aria-label="Execution engine">
              {(
                [
                  { id: "sandbox_bot", label: "Bot Sandbox" },
                  { id: "llm_classic", label: "LLM Classic" },
                  { id: "llm_coop_prompt", label: "Co-op Prompt" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={cfg.mode === tab.id}
                  class={`rs-seg-btn ${cfg.mode === tab.id ? "is-active" : ""}`}
                  onClick={() => updateCfg({ mode: tab.id, presetId: "custom" }, true)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {/* Bot selector OR Model + Effort */}
          {cfg.mode === "sandbox_bot" ? (
            <div class="rs-field-row">
              <label class="rs-field-label">Sandbox Bot Strategy</label>
              <div class="rs-chip-row">
                {(
                  [
                    { id: "steward", label: "Steward (Balanced Civic)" },
                    { id: "builder", label: "Builder (Aggressive Guilds)" },
                  ] as const
                ).map((botOpt) => (
                  <button
                    key={botOpt.id}
                    type="button"
                    class={`rs-chip ${cfg.bot === botOpt.id ? "is-active" : ""}`}
                    onClick={() => updateCfg({ bot: botOpt.id })}
                  >
                    {botOpt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div class="rs-two-col">
              <div class="rs-field">
                <label class="rs-field-label" htmlFor="rs-model-select">
                  Model
                </label>
                <select
                  id="rs-model-select"
                  class="rs-select"
                  value={cfg.model}
                  onChange={(ev) => updateCfg({ model: (ev.currentTarget as HTMLSelectElement).value })}
                >
                  {modelChoicesWithActive.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.lab})
                    </option>
                  ))}
                </select>
              </div>
              <div class="rs-field">
                <label class="rs-field-label">Reasoning Effort</label>
                <div class="rs-chip-row rs-chip-compact">
                  {(["low", "medium", "high"] as const).map((eff) => (
                    <button
                      key={eff}
                      type="button"
                      class={`rs-chip ${cfg.effort === eff ? "is-active" : ""}`}
                      onClick={() => updateCfg({ effort: eff })}
                    >
                      {eff}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Compact Agents (N) + Act I Horizon Pair */}
          <div class="rs-compact-pair">
            <div class="rs-field">
              <div class="rs-field-head">
                <label class="rs-field-label">Agents (N)</label>
              </div>
              <div class="rs-chip-row rs-chip-compact">
                {SEAT_CHIPS.filter((n) => n <= maxSeats).map((n) => (
                  <button
                    key={n}
                    type="button"
                    class={`rs-chip rs-chip-sm ${cfg.seats === n ? "is-active" : ""}`}
                    onClick={() => updateCfg({ seats: n })}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div class="rs-field">
              <div class="rs-field-head">
                <label class="rs-field-label">Act I Days</label>
              </div>
              <div class="rs-chip-row rs-chip-compact">
                {DAY_CHIPS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    class={`rs-chip rs-chip-sm ${cfg.days === d ? "is-active" : ""}`}
                    onClick={() => updateCfg({ days: d })}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Rules Preset + Seed */}
          <div class="rs-two-col">
            <div class="rs-field">
              <label class="rs-field-label">Rules Preset</label>
              <div class="rs-chip-row rs-chip-compact">
                {RULE_PRESET_OPTIONS.map((rp) => (
                  <button
                    key={rp.id}
                    type="button"
                    title={rp.hint}
                    class={`rs-chip ${cfg.rulesPreset === rp.id ? "is-active" : ""}`}
                    onClick={() => updateCfg({ rulesPreset: rp.id })}
                  >
                    {rp.label}
                  </button>
                ))}
              </div>
            </div>
            <div class="rs-field">
              <label class="rs-field-label" htmlFor="rs-seed-input">
                Seed
              </label>
              <div class="rs-input-inline">
                <input
                  id="rs-seed-input"
                  class="rs-input"
                  type="text"
                  maxLength={24}
                  value={cfg.seed}
                  onInput={(ev) => updateCfg({ seed: (ev.currentTarget as HTMLInputElement).value })}
                />
                <button
                  type="button"
                  class="rs-mini-btn rs-shuffle-btn"
                  title="Pick random seed"
                  aria-label="Pick random seed"
                  onClick={() => updateCfg({ seed: String(Math.floor(10 + Math.random() * 89)) })}
                >
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                    <path
                      d="M2.5 5h2.2l5.6 6h3.2M11.5 9l2 2-2 2M2.5 11h2.2l1.8-2M9.5 6.8l.8-.8h3.2M11.5 3l2 2-2 2"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Run Slug */}
          <div class="rs-field-row">
            <div class="rs-field-head">
              <label class="rs-field-label" htmlFor="rs-slug-input">
                Run ID
              </label>
              <button
                type="button"
                class="rs-link-btn"
                onClick={() => {
                  setSlugTouched(false);
                  setCfg((prev) => ({ ...prev, runId: suggestRunSlug(prev, existingRunNames) }));
                }}
              >
                Auto-slug
              </button>
            </div>
            <input
              id="rs-slug-input"
              class={`rs-input ${!validation.valid ? "is-invalid" : ""}`}
              type="text"
              value={cfg.runId}
              placeholder={cfg.mode === "sandbox_bot" ? "sandbox-steward-n10-s42" : "my-eridu-run-01"}
              onInput={(ev) => {
                setSlugTouched(true);
                setLaunchError(null);
                const val = (ev.currentTarget as HTMLInputElement).value;
                setCfg((prev) => ({ ...prev, runId: val }));
              }}
            />
            <span class="rs-field-hint">Output folder: <code>runs/{cfg.runId || "..."}</code></span>
            {!validation.valid && validation.reason && (
              <div class="rs-validation-err" role="alert">
                {validation.reason}
              </div>
            )}
          </div>

          {estimate.approvalStatus === "owner_approval_required" && cfg.mode === "llm_classic" && (
            <div class="rs-field-row">
              <label class="rs-field-label" htmlFor="rs-approval-note">
                Owner Approval Note (<code>--owner-approved</code>)
              </label>
              <input
                id="rs-approval-note"
                class="rs-input"
                type="text"
                value={cfg.ownerApprovalNote ?? ""}
                placeholder="Approved via ERiDU New Run Studio"
                onInput={(ev) =>
                  setCfg((prev) => ({
                    ...prev,
                    ownerApprovalNote: (ev.currentTarget as HTMLInputElement).value,
                  }))
                }
              />
            </div>
          )}
        </section>

        {/* Live Pre-Flight Cost & Governance Estimator */}
        <section class="rs-preflight" aria-label="Pre-flight cost and policy estimate">
          <div class="rs-preflight-grid">
            <div class="rs-stat">
              <span class="rs-stat-k">Est. Wakes</span>
              <span class="rs-stat-v">{estimate.expectedWakes === 0 ? "0 (Bot)" : fmtStat(estimate.expectedWakes)}</span>
            </div>
            <div class="rs-stat">
              <span class="rs-stat-k">Worst Calls</span>
              <span class="rs-stat-v">{estimate.worstCaseCalls === 0 ? "0" : fmtStat(estimate.worstCaseCalls)}</span>
            </div>
            <div class="rs-stat">
              <span class="rs-stat-k">Est. Time</span>
              <span class="rs-stat-v">{estimate.wallClockLabel}</span>
            </div>
            <div class="rs-stat">
              <span class="rs-stat-k">Policy</span>
              <span class={`rs-policy-pill is-${estimate.approvalStatus}`}>
                {estimate.approvalStatus === "zero_key"
                  ? "0 API Keys"
                  : estimate.approvalStatus === "terra_preapproved"
                    ? "Terra Cap OK"
                    : "Approval Req"}
              </span>
            </div>
          </div>
          <p class="rs-preflight-note">{estimate.policyNote}</p>
        </section>

        {/* Expandable Reproducible CLI / Agent Brief Preview */}
        <section class="rs-section" aria-label="CLI and agent handoff preview">
          <div class="rs-preview-bar">
            <button
              type="button"
              class={`rs-preview-tab ${previewTab === "cli" ? "is-active" : ""}`}
              onClick={() => setPreviewTab((cur) => (cur === "cli" ? "none" : "cli"))}
            >
              {previewTab === "cli" ? "Hide CLI Command" : "Preview CLI Command"}
            </button>
            <button
              type="button"
              class={`rs-preview-tab ${previewTab === "brief" ? "is-active" : ""}`}
              onClick={() => setPreviewTab((cur) => (cur === "brief" ? "none" : "brief"))}
            >
              {previewTab === "brief" ? "Hide Agent Brief" : "Preview Agent Launch Brief"}
            </button>
          </div>
          {previewTab !== "none" && (
            <pre class="rs-code-preview">
              <code>{previewTab === "cli" ? cliBundle.combinedScript : agentBrief}</code>
            </pre>
          )}
        </section>

        {/* Inline Launch Confirmation / Error Banners */}
        {launchError && (
          <div class="rs-banner is-error" role="alert">
            <span>{launchError}</span>
          </div>
        )}

        {launchedJob && (
          <div class="rs-banner is-success" role="status">
            <div class="rs-banner-copy">
              <strong>Live sandbox started:</strong> <code>{launchedJob.runId}</code>
              <span> — streaming into the Live Activity dock as days commit.</span>
            </div>
            {onWatchRun && (
              <button
                type="button"
                class="rs-mini-cta"
                onClick={() => onWatchRun(launchedJob.runId)}
              >
                Watch Live →
              </button>
            )}
          </div>
        )}

        {awaitingExternal && !launchedJob && (
          <div class="rs-banner is-info" role="status">
            <div class="rs-banner-copy">
              <strong>Awaiting agent / CLI run</strong> for <code>{cfg.runId}</code>.
              <span> Paste into Claude Code, Codex, Antigravity, or your terminal — then refresh to watch live.</span>
            </div>
            {onRefreshCatalog && (
              <button type="button" class="rs-mini-cta" onClick={onRefreshCatalog}>
                Refresh Catalog
              </button>
            )}
          </div>
        )}
      </div>

      {/* Dual Action Footer */}
      <footer class="rs-studio-footer">
        {canOneClickLaunch ? (
          <>
            <button
              type="button"
              class="rs-primary-btn"
              disabled={!validation.valid || launching}
              onClick={handleLaunchSandbox}
            >
              {launching ? "Starting Live Sandbox…" : "▶ Launch Instant Sandbox & Watch Live"}
            </button>
            <div class="rs-secondary-row">
              <button
                type="button"
                class="rs-secondary-btn"
                onClick={() => handleCopy("cli")}
              >
                {copiedKind === "cli" ? "CLI Copied ✓" : "Copy CLI Command"}
              </button>
              <button
                type="button"
                class="rs-secondary-btn"
                onClick={() => handleCopy("brief")}
              >
                {copiedKind === "brief" ? "Brief Copied ✓" : "Copy Agent Launch Brief"}
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              class="rs-primary-btn"
              onClick={() => handleCopy("brief")}
            >
              {copiedKind === "brief"
                ? "Brief Copied ✓"
                : "✦ Copy Agent Launch Brief (Claude / Codex / Antigravity)"}
            </button>
            <div class="rs-secondary-row">
              <button
                type="button"
                class="rs-secondary-btn"
                onClick={() => handleCopy("cli")}
              >
                {copiedKind === "cli" ? "CLI Copied ✓" : "Copy CLI Command"}
              </button>
              {cfg.mode === "sandbox_bot" && !caps.localRunner && (
                <span class="rs-static-hint" title="Run viewer locally via npm run dev to enable 1-click launching">
                  Localhost needed for 1-click run
                </span>
              )}
            </div>
          </>
        )}
      </footer>
    </div>
  );
}

/* ───────────────────────────── Component 2: LiveActivityDock (C5-AP-4) ───────────────────────────── */

export type LiveCatalogRunSummary = Pick<
  RunOption,
  "id" | "name" | "modelName" | "agents" | "days" | "status" | "finalScore"
> & {
  committedDays?: number;
  live?: boolean;
};

export interface LiveActivityDockProps {
  jobs: readonly RunnerJobInfo[];
  liveRuns: readonly LiveCatalogRunSummary[];
  activeRunName?: string | null;
  theme?: "dark" | "light";
  /** Controlled open state from North Marginalia `Live (N)` trigger. When provided & false, renders nothing over the map! */
  open?: boolean;
  /** Called when closing the controlled Mission Control drawer (`×` or `Escape`). */
  onClose?: () => void;
  /** True when the localhost runner bridge is available for `/api/live-tail` streaming. */
  localRunnerAvailable?: boolean;
  /** Hide the collapsed floating pill while adjacent bottom-right panels (e.g. Economic Production) are open unless the user expanded the dock. */
  suppressCollapsedPill?: boolean;
  /** Notifies parent when the floating activity drawer expands/collapses so 3D HUD safe-insets stay collision-free (`C7-SK-1`). */
  onExpandedChange?: (expanded: boolean) => void;
  onWatchRun: (runNameOrId: string) => void;
  /** Open a completed job's finalized `/export` run and optionally jump directly into Act II (`C6-AP-3`). */
  onOpenFinalRun?: (runId: string, openAct2?: boolean) => void;
  onStopJob?: (jobId: string) => void;
  onRefreshCatalog?: () => void;
  onOpenNewRun?: () => void;
}

type DockSelection =
  | { kind: "job"; id: string }
  | { kind: "disk"; runName: string }
  | null;

function isJobActive(status: RunnerJobStatus): boolean {
  return status === "starting" || status === "running" || status === "exporting";
}

function formatElapsed(startedAt: string, updatedAt: string, active: boolean): string {
  const startMs = Date.parse(startedAt);
  if (!Number.isFinite(startMs)) return "";
  const endMs = active ? Date.now() : Date.parse(updatedAt);
  const deltaSec = Math.max(0, Math.round(((Number.isFinite(endMs) ? endMs : Date.now()) - startMs) / 1000));
  if (deltaSec < 60) return `${deltaSec}s`;
  const m = Math.floor(deltaSec / 60);
  const s = deltaSec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function LiveActivityDock({
  jobs,
  liveRuns,
  activeRunName,
  theme,
  open,
  onClose,
  localRunnerAvailable = true,
  suppressCollapsedPill = false,
  onExpandedChange,
  onWatchRun,
  onOpenFinalRun,
  onStopJob,
  onRefreshCatalog,
  onOpenNewRun,
}: LiveActivityDockProps) {
  const isControlled = open !== undefined;
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(false);
  const expanded = isControlled ? Boolean(open) : uncontrolledExpanded;
  const [selection, setSelection] = useState<DockSelection>(null);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const [diskTail, setDiskTail] = useState<LiveRunTailResponse | null>(null);
  const [diskTailLoading, setDiskTailLoading] = useState(false);
  const logTailRef = useRef<HTMLPreElement | null>(null);

  const closeDock = useCallback(() => {
    if (isControlled) onClose?.();
    else setUncontrolledExpanded(false);
  }, [isControlled, onClose]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeDock();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, closeDock]);

  // Deduplicate live catalog runs that are already represented in `jobs`
  const jobRunNames = useMemo(() => new Set(jobs.map((j) => j.runId.toLowerCase())), [jobs]);
  const externalLiveRuns = useMemo(
    () => liveRuns.filter((r) => !jobRunNames.has(r.name.toLowerCase())),
    [liveRuns, jobRunNames],
  );

  const activeJobs = useMemo(() => jobs.filter((j) => isJobActive(j.status)), [jobs]);
  const totalLiveCount = activeJobs.length + externalLiveRuns.length;
  const totalEntries = jobs.length + externalLiveRuns.length;

  // Report expanded drawer state upward for dynamic 3D HUD safe-insets (`C7-SK-1`)
  useEffect(() => {
    onExpandedChange?.(expanded && totalEntries > 0);
  }, [expanded, totalEntries, onExpandedChange]);
  useEffect(() => () => { onExpandedChange?.(false); }, [onExpandedChange]);

  // Pick a headline entry for the collapsed pill
  const headlineJob = activeJobs[0] ?? jobs[0] ?? null;
  const headlineExternal = !headlineJob ? externalLiveRuns[0] ?? null : null;

  // Resolve active inspected target (local runner job OR external on-disk live run)
  const inspectedJob = useMemo(() => {
    if (selection?.kind === "job") {
      const found = jobs.find((j) => j.id === selection.id);
      if (found) return found;
    }
    if (selection?.kind === "disk") return null;
    return activeJobs[0] ?? jobs[0] ?? null;
  }, [jobs, activeJobs, selection]);

  const inspectedDiskRun = useMemo(() => {
    if (selection?.kind === "disk") {
      const found = externalLiveRuns.find((r) => r.name.toLowerCase() === selection.runName.toLowerCase());
      if (found) return found;
    }
    if (inspectedJob) return null;
    return externalLiveRuns[0] ?? null;
  }, [externalLiveRuns, selection, inspectedJob]);

  // Poll `/api/live-tail?run=<name>` when an external LIVE DISK run is selected & dock is expanded
  useEffect(() => {
    if (!expanded || !inspectedDiskRun) {
      setDiskTail(null);
      setDiskTailLoading(false);
      return;
    }
    if (!localRunnerAvailable) {
      setDiskTail(null);
      setDiskTailLoading(false);
      return;
    }
    let alive = true;
    const runName = inspectedDiskRun.name;
    setDiskTailLoading(true);
    const loadTail = async () => {
      const res = await fetchLiveRunTail(runName);
      if (!alive) return;
      setDiskTail(res);
      setDiskTailLoading(false);
    };
    void loadTail();
    const timer = window.setInterval(() => {
      void loadTail();
    }, 3500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [expanded, inspectedDiskRun?.name, localRunnerAvailable]);

  // Keep stdout tail pinned to bottom as new lines arrive
  useEffect(() => {
    if (expanded && logTailRef.current) {
      logTailRef.current.scrollTop = logTailRef.current.scrollHeight;
    }
  }, [expanded, inspectedJob?.logs.length, diskTail?.lines.length]);

  // Controlled Archival Atlas mode: render NOTHING hovering over the map when closed!
  if (isControlled) {
    if (!expanded) return null;
  } else if (totalEntries === 0 || (!expanded && suppressCollapsedPill)) {
    return null;
  }

  const pillLabel = headlineJob
    ? headlineJob.mode === "afterlife"
      ? `${headlineJob.runId} · Act II D${headlineJob.committedDays}/${headlineJob.days}`
      : `${headlineJob.runId} · Day ${headlineJob.committedDays}/${headlineJob.days}`
    : headlineExternal
      ? `${headlineExternal.name} · Day ${headlineExternal.committedDays ?? headlineExternal.days}/${headlineExternal.days}`
      : "Live Activity";

  const pillProgress = headlineJob
    ? Math.min(100, Math.round((headlineJob.committedDays / Math.max(1, headlineJob.days)) * 100))
    : headlineExternal && headlineExternal.days > 0
      ? Math.min(100, Math.round(((headlineExternal.committedDays ?? headlineExternal.days) / headlineExternal.days) * 100))
      : 0;

  return (
    <div
      class={`rs-live-dock ${expanded ? "is-expanded" : ""}`}
      data-theme={theme}
      data-testid="live-activity-dock"
    >
      {/* Expanded Non-Blocking Activity & Log-Tail Drawer */}
      {expanded && (
        <section
          class="rs-live-panel"
          role="region"
          aria-label="Active Jobs and Live Runs"
        >
          <header class="rs-live-panel-head">
            <div class="rs-live-panel-title">
              <span class={`rs-live-mark ${totalLiveCount > 0 ? "is-active" : "is-idle"}`} aria-hidden="true">■</span>
              <span class="rs-live-heading">Live Simulations</span>
              <span class="rs-live-count">{totalLiveCount} active</span>
            </div>
            <div class="rs-live-panel-actions">
              {onRefreshCatalog && (
                <button
                  type="button"
                  class="rs-mini-btn"
                  onClick={onRefreshCatalog}
                  title="Refresh catalog & live status"
                >
                  ↻
                </button>
              )}
              {onOpenNewRun && (
                <button
                  type="button"
                  class="rs-mini-cta"
                  onClick={onOpenNewRun}
                >
                  + Run
                </button>
              )}
              <button
                type="button"
                class="rs-icon-btn rs-icon-btn-sm"
                onClick={closeDock}
                aria-label="Close Live Simulations"
              >
                ✕
              </button>
            </div>
          </header>

          {totalEntries === 0 ? (
            <div class="rs-live-empty">No live simulations running right now.</div>
          ) : (
          <div class="rs-live-list">
            {jobs.map((job) => {
              const active = isJobActive(job.status);
              const isAfterlife = job.mode === "afterlife";
              const isComplete = job.status === "complete";
              const pct = Math.min(100, Math.round((job.committedDays / Math.max(1, job.days)) * 100));
              const canWatch = job.committedDays >= 1 || isComplete;
              const isWatching = activeRunName?.toLowerCase() === job.runId.toLowerCase();
              const isSelected = inspectedJob?.id === job.id;

              return (
                <article
                  key={job.id}
                  class={`rs-job-card ${isSelected ? "is-selected" : ""}`}
                  onClick={() => setSelection({ kind: "job", id: job.id })}
                >
                  <div class="rs-job-top">
                    <div class="rs-job-id-row">
                      <span class={`rs-status-badge is-${job.status}`}>
                        {isAfterlife ? `act ii · ${job.status}` : job.status}
                      </span>
                      <strong class="rs-job-name">{job.runId}</strong>
                    </div>
                    <span class="rs-job-meta">
                      {isAfterlife
                        ? `0-LLM → D${job.days}`
                        : `${job.bot ?? "bot"}${job.seats ? ` · N=${job.seats}` : ""}`}
                      {" · "}
                      {formatElapsed(job.startedAt, job.updatedAt, active)}
                    </span>
                  </div>

                  <div class="rs-progress-row">
                    <div class="rs-progress-track" aria-hidden="true">
                      <div class={`rs-progress-fill is-${job.status}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span class="rs-progress-label">
                      Day {job.committedDays}/{job.days}
                      {typeof job.score === "number" ? ` · ${fmtStat(job.score)}` : ""}
                    </span>
                  </div>

                  {job.error && <div class="rs-job-err">{job.error}</div>}

                  <div class="rs-job-actions" onClick={(ev) => ev.stopPropagation()}>
                    {isComplete ? (
                      <button
                        type="button"
                        class="rs-watch-btn is-complete-cta"
                        onClick={() => {
                          if (onOpenFinalRun) onOpenFinalRun(job.runId, true);
                          else onWatchRun(job.runId);
                        }}
                        title="Open finalized city export and Act II machine continuation"
                      >
                        {isAfterlife ? "Open Act II (D400) →" : "Open Final + Act II (D400) →"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        class={`rs-watch-btn ${isWatching ? "is-watching" : ""}`}
                        disabled={!canWatch}
                        onClick={() => onWatchRun(job.runId)}
                        title={canWatch ? "Open this live city in the 3D observatory" : "Waiting for Day 1 snapshot…"}
                      >
                        {isWatching ? "Watching Live ●" : canWatch ? "Watch Live in 3D →" : "Preparing Day 1…"}
                      </button>
                    )}
                    {active && onStopJob && (
                      <button
                        type="button"
                        class="rs-stop-btn"
                        disabled={stoppingId === job.id}
                        onClick={async () => {
                          setStoppingId(job.id);
                          try {
                            await Promise.resolve(onStopJob(job.id));
                          } finally {
                            setStoppingId(null);
                          }
                        }}
                      >
                        {stoppingId === job.id ? "Stopping…" : "Stop"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}

            {externalLiveRuns.map((run) => {
              const committed = run.committedDays ?? run.days;
              const isWatching = activeRunName?.toLowerCase() === run.name.toLowerCase();
              const isSelected = inspectedDiskRun?.name.toLowerCase() === run.name.toLowerCase();
              return (
                <article
                  key={run.id}
                  class={`rs-job-card ${isSelected ? "is-selected" : ""}`}
                  onClick={() => setSelection({ kind: "disk", runName: run.name })}
                >
                  <div class="rs-job-top">
                    <div class="rs-job-id-row">
                      <span class="rs-status-badge is-running">live disk</span>
                      <strong class="rs-job-name">{run.name}</strong>
                    </div>
                    <span class="rs-job-meta">
                      {run.modelName ?? "External Run"}
                      {run.agents ? ` · N=${run.agents}` : ""}
                    </span>
                  </div>
                  <div class="rs-progress-row" onClick={(ev) => ev.stopPropagation()}>
                    <span class="rs-progress-label">
                      Day {committed}/{run.days}
                      {typeof run.finalScore === "number" ? ` · Score ${fmtStat(run.finalScore)}` : ""}
                    </span>
                    <button
                      type="button"
                      class={`rs-watch-btn ${isWatching ? "is-watching" : ""}`}
                      onClick={() => onWatchRun(run.id || run.name)}
                    >
                      {isWatching ? "Watching Live ●" : "Watch Live in 3D →"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          )}

          {/* Live Output Tail: Local Runner Job OR External LIVE DISK Run (`C6-AP-3`) */}
          {inspectedJob ? (
            <div class="rs-log-section">
              <div class="rs-log-head">
                <span>Live Output · {inspectedJob.runId}</span>
                <span>{inspectedJob.logs.length} lines</span>
              </div>
              <pre ref={logTailRef} class="rs-log-tail">
                {inspectedJob.logs.length > 0
                  ? inspectedJob.logs.join("\n")
                  : "Waiting for runner stdout…"}
              </pre>
            </div>
          ) : inspectedDiskRun ? (
            <div class="rs-log-section">
              <div class="rs-log-head">
                <span>
                  Live Runner · {inspectedDiskRun.name}
                  {diskTail?.source ? ` (${diskTail.source})` : ""}
                </span>
                <span>
                  {diskTailLoading
                    ? "Loading…"
                    : diskTail && diskTail.lines.length > 0
                      ? `${diskTail.lines.length} lines`
                      : `Day ${inspectedDiskRun.committedDays ?? inspectedDiskRun.days}/${inspectedDiskRun.days}`}
                </span>
              </div>
              {(() => {
                const paceBadge = formatPaceAndEta(diskTail?.paceSecPerDay, diskTail?.etaSeconds);
                if (!diskTail?.heartbeat && !paceBadge) return null;
                return (
                  <div class="rs-heartbeat-bar">
                    {typeof diskTail?.heartbeat?.day === "number" && (
                      <span>Day {diskTail.heartbeat.day}</span>
                    )}
                    {typeof diskTail?.heartbeat?.seats === "number" && (
                      <span>N={diskTail.heartbeat.seats}</span>
                    )}
                    {paceBadge && <span class="is-pace">{paceBadge}</span>}
                    {typeof diskTail?.heartbeat?.pid === "number" && (
                      <span>PID {diskTail.heartbeat.pid}</span>
                    )}
                    {typeof diskTail?.heartbeat?.freeRamGb === "number" && (
                      <span>RAM {diskTail.heartbeat.freeRamGb.toFixed(1)} GB free</span>
                    )}
                    {typeof diskTail?.heartbeat?.codexWeeklyPctLeft === "number" && (
                      <span>Quota {Math.round(diskTail.heartbeat.codexWeeklyPctLeft)}%</span>
                    )}
                  </div>
                );
              })()}
              {diskTail && diskTail.lines.length > 0 ? (
                <pre ref={logTailRef} class="rs-log-tail">
                  {diskTail.lines.join("\n")}
                </pre>
              ) : (
                <div class="rs-milestone-fallback">
                  <span>
                    <strong>{inspectedDiskRun.modelName ?? "External Simulation"}</strong>
                    {inspectedDiskRun.agents ? ` · ${inspectedDiskRun.agents} agents` : ""}
                    {" · "}Day {inspectedDiskRun.committedDays ?? inspectedDiskRun.days}/{inspectedDiskRun.days}
                    {typeof inspectedDiskRun.finalScore === "number"
                      ? ` · Score ${fmtStat(inspectedDiskRun.finalScore)}`
                      : ""}
                  </span>
                  <span class="rs-milestone-hint">
                    {localRunnerAvailable
                      ? "Streaming snapshots from disk (no .log tail file detected yet)."
                      : "Static mode — live runner stdout available on localhost."}
                  </span>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* Uncontrolled fallback toggle trigger only (controlled mode lives cleanly in North Marginalia) */}
      {!isControlled && (
        <button
          type="button"
          class="rs-live-pill"
          onClick={() => setUncontrolledExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse Live Activity Dock" : "Expand Live Activity Dock"}
        >
          <span class={`rs-live-mark ${totalLiveCount > 0 ? "is-active" : "is-idle"}`} aria-hidden="true">■</span>
          <span class="rs-pill-tag">{totalLiveCount > 0 ? "LIVE" : "RUNS"}</span>
          <span class="rs-pill-label">{pillLabel}</span>
          {totalEntries > 1 && <span class="rs-pill-more">+{totalEntries - 1}</span>}
          <span class="rs-pill-meter" aria-hidden="true">
            <span class="rs-pill-meter-fill" style={{ width: `${pillProgress}%` }} />
          </span>
          <span class="rs-pill-caret" aria-hidden="true">{expanded ? "▾" : "▴"}</span>
        </button>
      )}
    </div>
  );
}
