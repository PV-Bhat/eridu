/**
 * Project ERiDU v11 — Collapsible Top Navigation Bar + Listing-Search Funnel Run Selector.
 *
 * Exports:
 *   - `TopNavigationBar`  — floating glass command banner (era title switch, active-run switcher pill,
 *                            hub / spec / economy quick nav, camera zoom pill, Find Agent combobox).
 *   - `RunSelectorFunnel` — marketplace-style searchable / filterable / sortable Lab-Colored Listing Cards
 *                            (keeps every RunArchiveModal data/a11y/validation contract: dialog aria, focus trap,
 *                            Escape, `data-archive-run`, `data-corpus-badge`, honest catalog-error retry banner,
 *                            continuation badges strictly via the injected `resolveArchiveRunDisplay`).
 *
 * Runtime-cycle-safe: only TYPE imports from `./index` (erased at build), so `index.tsx` can import this module freely.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fmtStat, type ModelLabId } from "./brand";
import {
  CLASSIC_MAXED_CITY_ID,
  CLASSIC_MAXED_CITY_NAME,
  type AgentDistrictData,
  type ArchitecturalStyleId,
  type RunOption,
  type ZoomTier,
} from "./types";
import type { EnrichedRunOption, MachineDayDisplay } from "./index";
import type { HubSection } from "./civilization-hub";
import { buildAgentIdentityMap, type AgentColorIdentity } from "./avatar-mannequin";
import { isCorpusOnlyRun, resolvePublicUrl } from "./run-adapter";
import { RIVAL_ALL_LABS_ID } from "./timeline-deck";
import "./run-funnel.css";

/* ───────────────────────────── Shared helpers ───────────────────────────── */

/** Cyber-Sumer × Liquid Glass theme. Omit to inherit the nearest ancestor `[data-theme]` (dark by default). */
export type FunnelTheme = "dark" | "light";

/** Structural mirror of `resolveArchiveRunDisplay(...)`'s return type (index.tsx) — pass that resolver straight in. */
export interface FunnelRunDisplay {
  hasContinuation: boolean;
  score: number | null;
  scoreText: string;
  badgeLabel: string;
  badgeCls: string;
  isValid: boolean;
  catalogMismatch: boolean;
  loadFailed: boolean;
  unavailableKind?: "error" | "missing";
  lastDay: number | null;
  targetDay: number;
}

type RefBox<T> = { current: T | null };

/** White-glyph SVG logos (OpenAI / xAI / Anthropic mark / Thinking Machines) that need theme-aware tinting. */
const WHITE_MONO_LOGO_RE = /\/(openai|xai|anthropic|thinkingmachines)\.svg(?:$|[?#])/i;

export function isMonoLabLogo(logoUrl?: string | null, labId?: string | null): boolean {
  if (logoUrl) return WHITE_MONO_LOGO_RE.test(logoUrl);
  return labId === "openai" || labId === "xai";
}

/** Canonical seed key (`"01"` and `"1"` merge into `"1"`; falls back to the trailing `-NN` run-name suffix). */
export function funnelSeedKey(run: Pick<RunOption, "seed" | "name">): string | null {
  const raw = run.seed != null ? String(run.seed).trim() : "";
  if (raw) {
    if (/^\d+$/.test(raw)) return String(Number(raw));
    const tail = /(\d+)$/.exec(raw);
    if (tail && raw.length <= 24) return String(Number(tail[1]));
    return raw.slice(0, 8);
  }
  const m = /-(\d{2,3})$/.exec(run.name);
  return m ? String(Number(m[1])) : null;
}

export type FunnelScenarioTag = "community" | "castle" | "solo" | "prompt" | "benchmark" | "guild" | "thrift" | "smoke" | string;

/** One primary scenario tag per run (OpenEridu Community > Prompt Experiments > Benchmark > Solo > catalog scenario). */
export function funnelScenarioTag(run: EnrichedRunOption): FunnelScenarioTag {
  if (run.isCommunityCity || run.id.startsWith("cities/")) return "community";
  const probe = `${run.name} ${run.scenario ?? ""} ${run.displayTitle ?? ""}`.toLowerCase();
  if (/contrib|prompt[\s_-]?exp|(?:^|[\s_-])prompt(?:$|[\s_-])/.test(probe)) return "prompt";
  if (run.kind === "synthetic" || run.labId === "synthetic") return "benchmark";
  if (run.agents === 1 || /(?:^|[\s_-])solo(?:$|[\s_-])/.test(probe)) return "solo";
  const sc = (run.scenario ?? "").trim().toLowerCase();
  if (!sc || sc === "stress test") return "castle";
  return sc.replace(/\s+/g, "-");
}

const TAG_LABELS: Record<string, string> = {
  community: "OpenEridu Cities",
  castle: "Castle",
  solo: "Solo",
  prompt: "Prompt Experiments",
  benchmark: "Benchmark",
  guild: "Guild",
  thrift: "Thrift",
  smoke: "Smoke",
};
const TAG_ORDER = ["community", "castle", "solo", "prompt", "guild", "thrift", "benchmark", "smoke"];

export function funnelTagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? tag.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Global log10 bar width [4..100%] across the WHOLE catalog (never rescales when the funnel narrows). */
function logBarPct(score: number, minScore: number, maxScore: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  const lo = Math.log10(Math.max(10, minScore));
  const hi = Math.log10(Math.max(Math.max(10, minScore) * 10, maxScore));
  const cur = Math.log10(Math.max(10, score));
  const t = hi > lo ? (cur - lo) / (hi - lo) : 1;
  return Math.max(4, Math.min(100, t * 100));
}

function defaultRunLink(runName: string): string {
  const sp = new URLSearchParams();
  if (runName && runName !== "auto") sp.set("run", runName);
  const qs = sp.toString();
  const base = `${location.origin}${location.pathname}`;
  return qs ? `${base}?${qs}` : base;
}

/** Accessible focus trap + Escape + focus return (mirrors index.tsx `useModalFocusTrap`). */
function useFunnelFocusTrap(containerRef: RefBox<HTMLElement>, active: boolean, onClose?: () => void) {
  useEffect(() => {
    if (!active) return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = containerRef.current;
    const getFocusable = (): HTMLElement[] => {
      if (!root) return [];
      const sel =
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return Array.from(root.querySelectorAll<HTMLElement>(sel)).filter((el) => el.offsetParent !== null);
    };
    if (root && !root.contains(document.activeElement)) {
      const first = getFocusable()[0];
      if (first) first.focus();
      else root.focus();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !root) return;
      const items = getFocusable();
      if (items.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (prevFocused && prevFocused.isConnected) prevFocused.focus();
    };
  }, [active, containerRef, onClose]);
}

/** Framed official lab logo with graceful initial-letter fallback. */
function LabLogo({
  src,
  labId,
  labName,
  size = "md",
  decorative = false,
}: {
  src?: string | null;
  labId?: string | null;
  labName: string;
  size?: "xs" | "sm" | "md" | "lg";
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const resolvedSrc = src ? resolvePublicUrl(src) : null;
  const mono = isMonoLabLogo(resolvedSrc, labId);
  return (
    <span class={`rf-logo rf-logo-${size}${mono ? " is-mono" : ""}`} data-lab={labId ?? undefined}>
      {resolvedSrc && !failed ? (
        <img
          src={resolvedSrc}
          alt={decorative ? "" : labName}
          class="rf-logo-img"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span class="rf-logo-fallback" aria-hidden={decorative ? "true" : undefined}>
          {(labName.trim()[0] ?? "?").toUpperCase()}
        </span>
      )}
    </span>
  );
}

function FunnelIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" class="rf-ico">
      <path d="M2 3h12l-4.6 5.4V13l-2.8 1.2V8.4L2 3z" fill="currentColor" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
      <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.7" />
      <path d="M10.6 10.6L14 14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
    </svg>
  );
}

/** Distinctive geometric architectural emblem for each of the 4 parallel Sumer-Steampunk styles. */
export function StyleSilhouetteIcon({
  styleId,
  size = 18,
  className = "rf-ico",
}: {
  styleId: ArchitecturalStyleId;
  size?: number;
  className?: string;
}) {
  if (styleId === "bastion_fort") {
    return (
      <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" class={className}>
        <path
          d="M2.5 17.5H17.5M4 17.5V7.5H3V4.5H5.5V6H7.5V3.5H12.5V6H14.5V4.5H17V7.5H16V17.5M7.5 17.5V12.5H12.5V17.5M8.5 7.5H11.5M8.5 9.8H11.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.45"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  if (styleId === "rotunda_arcade") {
    return (
      <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" class={className}>
        <path
          d="M2.5 17.5H17.5M4.5 17.5V10.5H15.5V17.5M5.5 10.5C5.5 6.8 7.5 4.5 10 4.5C12.5 4.5 14.5 6.8 14.5 10.5M10 4.5V2.5M7.2 17.5V13.6C7.2 12.6 8 12 8.8 12C9.6 12 10 12.6 10 13.6V17.5M10 13.6C10 12.6 10.4 12 11.2 12C12 12 12.8 12.6 12.8 13.6V17.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.45"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  if (styleId === "samarra_spiral") {
    return (
      <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" class={className}>
        <path
          d="M2.5 17.5H17.5M4 17.5L5.4 13.8H14.6L16 17.5M5.8 13.8L7 10.2H13L14.2 13.8M7.3 10.2L8.3 6.8H11.7L12.7 10.2M8.6 6.8L10 3L11.4 6.8M4.8 15.8C8.2 14.6 11.8 14.6 15.2 13.4M6.5 11.9C9 11 11.2 11 13.6 10"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" class={className}>
      <path
        d="M2.5 17.5H17.5M3.5 17.5V10.5H16.5V17.5M5.5 10.5V7H14.5V10.5M7.5 7V4.5H12.5V7M5.5 17.5V14.2C5.5 13 6.5 12.2 7.5 12.2C8.5 12.2 9.5 13 9.5 14.2V17.5M10.5 17.5V14.2C10.5 13 11.5 12.2 12.5 12.2C13.5 12.2 14.5 13 14.5 14.2V17.5M7 4.5C7.6 3 9 2.5 10 3.2C11 2.5 12.4 3 13 4.5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** Classic ERiDU stepped Mesopotamian temple / citadel emblem. */
export function ClassicTempleIcon({
  size = 18,
  className = "rf-ico",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" class={className}>
      <path
        d="M2.2 17.5H17.8M3.4 17.5V12.2H16.6V17.5M5.2 12.2V8.2H14.8V12.2M7.2 8.2V4.8H12.8V8.2M10 2.4V4.8M8.4 17.5V14.4C8.4 13.4 9.1 12.8 10 12.8C10.9 12.8 11.6 13.4 11.6 14.4V17.5M6.4 10.2H13.6"
        fill="none"
        stroke="currentColor"
        stroke-width="1.45"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** Structural metadata extracted for live in-progress runs streaming on disk (`C5-EX-2`). */
export interface LiveRunMeta {
  isLive: boolean;
  committed: number;
  target: number;
  pct: number;
}

export function getLiveRunMeta(run: RunOption | null | undefined): LiveRunMeta {
  if (!run) return { isLive: false, committed: 0, target: 100, pct: 0 };
  const ext = run as RunOption & {
    live?: boolean;
    committedDays?: number;
    committed_days?: number;
    targetDays?: number;
  };
  const statusLower = (run.status ?? "").trim().toLowerCase();
  const isLive = Boolean(ext.live === true || statusLower === "in progress" || statusLower === "running" || run.id.endsWith("/live"));
  const rawCommitted = ext.committedDays ?? ext.committed_days ?? run.days ?? 1;
  const committed = Math.max(1, Math.round(Number.isFinite(rawCommitted) ? rawCommitted : 1));
  const rawTarget = ext.targetDays ?? (run.days && run.days > committed ? run.days : 100);
  const target = Math.max(committed, Math.round(Number.isFinite(rawTarget) ? rawTarget : 100));
  const pct = Math.max(2, Math.min(100, (committed / Math.max(1, target)) * 100));
  return { isLive, committed, target, pct };
}

/**
 * C6-EX-2: Clean display identity for local deterministic bot sandboxes (`sandbox-*` / `mock:*`)
 * without modifying protected `brand.ts` — replaces cryptic `"Bot / Lab"` with `"Steward Bot Sandbox / Instant Sandbox"`.
 */
export function resolveSandboxIdentity(run: EnrichedRunOption | null | undefined): {
  isSandbox: boolean;
  modelName: string;
  modelShort: string;
  labName: string;
  labShort: string;
} | null {
  if (!run) return null;
  const rawProbe = `${run.rawModel ?? ""} ${run.modelId ?? ""} ${run.name ?? ""}`.toLowerCase();
  const isSandbox =
    run.name.toLowerCase().startsWith("sandbox-") ||
    rawProbe.includes("mock:") ||
    (run.modelName.trim().toLowerCase() === "bot" && (run.labName.trim().toLowerCase() === "lab" || run.labId === "unknown"));
  if (!isSandbox) return null;
  const isBuilder = rawProbe.includes("builder");
  const modelName = isBuilder ? "Builder Bot Sandbox" : "Steward Bot Sandbox";
  const modelShort = isBuilder ? "Builder Bot" : "Steward Bot";
  return {
    isSandbox: true,
    modelName,
    modelShort,
    labName: "Instant Sandbox",
    labShort: "Instant Sandbox",
  };
}

/* ───────────────────────────── Component 1: TopNavigationBar ───────────────────────────── */

export interface TopNavigationBarProps {
  /** Active enriched run (`activeRunEnriched`), or `null` while the catalog / first frame loads. */
  activeRun: EnrichedRunOption | null;
  /** Current Act I day (`frame?.day ?? state.day`). */
  day: number;
  /** Act I horizon (`frame?.totalDays ?? 100`). */
  totalDays: number;
  /** Agents in the settlement (`frame?.agentCount`). */
  agentCount: number;
  /** Act I live settlement score (`frame?.score`), shown in the era readout during Act I. */
  act1Score?: number | null;
  /** `effectiveAfterlifeDay` — `null` => Act I "AGENTS PLAYING", number => Act II "ONLY POLICIES AND SIGNALS REMAIN". */
  effectiveAfterlifeDay: number | null;
  /** Act II protocol target (400). */
  protocolTargetDay?: number;
  /** `resolveMachineDayDisplay(...)` result — the ONLY source for Act II score text (never catalog scores on error). */
  machineDisplay?: MachineDayDisplay | null;
  /** `hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries)` — gates the "0 LLM Calls" claim. Defaults to `machineDisplay.status === "ok"`. */
  afterlifeTelemetryValid?: boolean;
  onRetryAfterlife?: () => void;

  /** Run switcher. */
  onOpenRunSelector: () => void;
  runSelectorOpen?: boolean;
  /** Optional load error label (e.g. `Load failed · runId`) replacing the model name in the run pill. */
  runLoadError?: string | null;

  /** Hub quick nav (Citizens => `toggleHubSection("citizens")`, Networks => `toggleHubSection("messages")`). */
  hubSection?: HubSection | null;
  onOpenCitizens: () => void;
  onOpenNetworks: () => void;
  /** Run Spec popover (hotkey I) & Economy modal (hotkey E). */
  onOpenRunSpec: () => void;
  runSpecOpen?: boolean;
  onOpenEconomy: () => void;
  economyOpen?: boolean;

  /** Camera zoom pill (`telemetry?.detectedZoom ?? state.zoom`). */
  zoom: ZoomTier;
  onZoom: (zoom: ZoomTier) => void;

  /** Find Agent combobox. */
  agents: readonly AgentDistrictData[];
  identityMap?: ReadonlyMap<string, AgentColorIdentity>;
  onFocusAgent: (seat: string) => void;
  selectedSeat?: string | null;
  /** Optional controlled query (e.g. `state.searchQuery`); uncontrolled when omitted. */
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  /** Optional ref so global hotkeys can focus the Find Agent input. */
  searchInputRef?: RefBox<HTMLInputElement>;

  /** Collapse state (controlled when `collapsed` is passed; otherwise uncontrolled, persisted to localStorage). */
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Secondary Quick-Actions sub-row starts collapsed (`false`) by default for minimal landing chrome. */
  defaultToolsOpen?: boolean;

  /** Dark obsidian Liquid Glass by default; `"light"` = warm travertine/alabaster. Omit to inherit ancestor `[data-theme]`. */
  theme?: FunnelTheme;
  /** Renders the `☀ / ☾` theme toggle when provided. */
  onToggleTheme?: () => void;
  /** Active visual level preview override (`1..10`) — updates run subtitle & dims score pill honestly. */
  levelPreviewOverride?: number | null;
  /** True while the Civilization Hub veil is open (raises glass opacity for legibility over the hub). */
  hubOpen?: boolean;
  /** C5-EX-2: Live streaming indicator when watching an in-progress run (auto-detected from `activeRun` if omitted). */
  isLiveRun?: boolean;
  liveCommittedDays?: number;
  liveTargetDays?: number;
  /** C5-EX-2 / C5-AP-5: Number of active live runs on disk (shows subtle pulsing indicator on Browse Runs). */
  activeLiveCount?: number;
  /** Optional quick trigger to open New Run Studio (`C5-AP-5`). */
  onOpenNewRun?: () => void;
  class?: string;
}

const NAV_ZOOMS: readonly { id: ZoomTier; label: string; key: string; title: string }[] = [
  { id: "street", label: "Street", key: "Z", title: "Street" },
  { id: "district", label: "District", key: "X", title: "District" },
  { id: "macro", label: "Region", key: "C", title: "Regional Map" },
];

const COLLAPSE_STORAGE_KEY = "eridu.topnav.collapsed";

function readStoredCollapsed(fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
    return v === "1" ? true : v === "0" ? false : fallback;
  } catch {
    return fallback;
  }
}

/** Act II readout copy strictly derived from `machineDisplay` (status-honest; `—` on error / invalid / missing). */
function machineReadout(md: MachineDayDisplay | null | undefined): {
  status: MachineDayDisplay["status"] | "none";
  score: string;
  mult: string;
  gain: string;
  note: string | null;
} {
  if (!md) return { status: "none", score: "—", mult: "—", gain: "—", note: "Loading continuation…" };
  if (md.status === "ok") {
    return { status: "ok", score: md.dayScoreText, mult: md.multVsD100Text, gain: md.dailyGainText, note: null };
  }
  if (md.status === "loading") return { status: "loading", score: "—", mult: "—", gain: "—", note: "Loading continuation…" };
  if (md.status === "error") {
    return { status: "error", score: "—", mult: "—", gain: "—", note: "Continuation unavailable" };
  }
  if (md.status === "invalid") {
    return { status: "invalid", score: "—", mult: "—", gain: "—", note: "Validation failed · score withheld" };
  }
  return { status: "missing", score: "—", mult: "—", gain: "—", note: md.errorMessage || "No post-agent continuation recorded" };
}

function isReferenceSwarmRun(run: EnrichedRunOption | null | undefined): boolean {
  if (!run) return false;
  const ext = run as EnrichedRunOption & { runMode?: "reference" | "llm" };
  if (ext.runMode === "reference") return true;
  if (ext.runMode === "llm") return false;
  if (run.kind === "synthetic") return true;
  if (run.isCommunityCity) {
    const probe = `${run.modelId ?? ""} ${run.rawModel ?? ""} ${run.submissionAuthor ?? ""}`.toLowerCase();
    return probe.includes("reference") || !probe.match(/gpt|claude|gemini|opus|astra|sol|neon|inkling|deepseek|llama|mistral|qwen/);
  }
  return false;
}

export function TopNavigationBar(props: TopNavigationBarProps) {
  const {
    activeRun,
    day,
    totalDays,
    agentCount,
    act1Score,
    effectiveAfterlifeDay,
    protocolTargetDay = 400,
    machineDisplay,
    afterlifeTelemetryValid,
    onRetryAfterlife,
    onOpenRunSelector,
    runSelectorOpen = false,
    runLoadError = null,
    hubSection = null,
    onOpenCitizens,
    onOpenNetworks,
    onOpenRunSpec,
    runSpecOpen = false,
    onOpenEconomy,
    economyOpen = false,
    zoom,
    onZoom,
    theme,
    onToggleTheme,
    levelPreviewOverride = null,
    hubOpen = false,
    isLiveRun: isLiveRunProp,
    liveCommittedDays,
    liveTargetDays,
    activeLiveCount = 0,
  } = props;

  const isControlled = typeof props.collapsed === "boolean";
  const [innerCollapsed, setInnerCollapsed] = useState<boolean>(() => readStoredCollapsed(props.defaultCollapsed ?? false));
  const collapsed = isControlled ? Boolean(props.collapsed) : innerCollapsed;
  const [toolsOpen, setToolsOpen] = useState<boolean>(props.defaultToolsOpen ?? false);
  useEffect(() => {
    if (props.searchQuery && props.searchQuery.trim()) setToolsOpen(true);
  }, [props.searchQuery]);
  const setCollapsed = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInnerCollapsed(next);
        try {
          window.localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? "1" : "0");
        } catch {
          /* storage unavailable — keep in-memory state */
        }
      }
      props.onCollapsedChange?.(next);
    },
    [isControlled, props.onCollapsedChange],
  );

  const isAct2 = effectiveAfterlifeDay != null;
  const era = isAct2 ? "machine" : "swarm";
  const readout = machineReadout(machineDisplay);
  const telemetryOk = afterlifeTelemetryValid ?? machineDisplay?.status === "ok";
  const safeTotal = Math.max(1, totalDays || 100);
  const shownDay = isAct2 ? effectiveAfterlifeDay! : Math.min(Math.max(0, Math.round(day)), safeTotal);
  const dayTarget = isAct2 ? protocolTargetDay : safeTotal;
  const eraProgress = Math.max(0, Math.min(1, isAct2 ? (shownDay - safeTotal) / Math.max(1, protocolTargetDay - safeTotal) : shownDay / safeTotal));

  const liveMeta = getLiveRunMeta(activeRun);
  const sandboxId = resolveSandboxIdentity(activeRun);
  const isBotSandbox = Boolean(sandboxId);
  const isLiveStreaming = !isAct2 && (isLiveRunProp ?? liveMeta.isLive);
  const isRefRun = !isBotSandbox && isReferenceSwarmRun(activeRun);
  const isCommActive = Boolean(activeRun && (activeRun.isCommunityCity || activeRun.id.startsWith("cities/")));
  const isClassicMaxShowcase = Boolean(
    activeRun && (activeRun.id === CLASSIC_MAXED_CITY_ID || activeRun.id.startsWith("synthetic:max-")),
  );
  const showcaseEra = Math.min(10, 1 + Math.floor(((Math.max(1, shownDay) - 1) / 94) * 9));
  const commAuthor = activeRun?.submissionAuthor?.trim() || "";
  const title = isAct2 ? "Only Policies and Signals Remain" : "Agents Playing";
  const eraRegimePill: { code: "0 LLM" | "BOT" | "SIM" | "LLM"; cls: string; title: string } = isAct2
    ? { code: "0 LLM", cls: "is-zero-llm", title: "Autonomous Machine era — 0 LLM calls; only compiled policies & signals execute" }
    : isBotSandbox
      ? { code: "BOT", cls: "is-bot", title: "Deterministic 0-API-key local bot sandbox (no LLM calls)" }
      : isClassicMaxShowcase || isRefRun
        ? { code: "SIM", cls: "is-bot", title: "Deterministic reference policy simulation (no LLM calls)" }
        : { code: "LLM", cls: "is-llm", title: "LLM multi-agent swarm active" };
  const liveCommittedShow = Math.max(1, Math.round(liveCommittedDays ?? liveMeta.committed));
  const liveTargetShow = Math.max(liveCommittedShow, Math.round(liveTargetDays ?? Math.max(safeTotal, liveMeta.target)));
  const subtitle = isAct2
    ? isBotSandbox
      ? `Day ${shownDay} / ${protocolTargetDay} · Deterministic Bot Policy Engine · Autonomous Machine`
      : isRefRun
        ? `Day ${shownDay} / ${protocolTargetDay} · Reference Policy Engine · Autonomous Machine`
        : `Day ${shownDay} / ${protocolTargetDay} · ${telemetryOk ? "0 LLM Calls" : "LLM Calls —"} · Autonomous Machine`
    : isLiveStreaming
      ? isBotSandbox
        ? `LIVE · Day ${shownDay} (${liveCommittedShow}/${liveTargetShow}) · Deterministic Bot Sandbox · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`
        : `LIVE · Day ${shownDay} (committed ${liveCommittedShow}/${liveTargetShow}) · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`
      : isBotSandbox
        ? `Day ${shownDay} / ${safeTotal} · Deterministic Bot Sandbox · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`
        : isClassicMaxShowcase
          ? `Day ${shownDay} / ${safeTotal} · ${CLASSIC_MAXED_CITY_NAME} · ${agentCount} districts`
          : isCommActive && commAuthor
            ? `Day ${shownDay} / ${safeTotal} · ${commAuthor} · ${isRefRun ? "Reference" : "LLM"} · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`
            : isRefRun
              ? `Day ${shownDay} / ${safeTotal} · Reference Swarm · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`
              : `Day ${shownDay} / ${safeTotal} · LLM Swarm Active · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`;

  const citizensActive = hubSection === "citizens" || hubSection === "board";
  const networksActive = hubSection === "messages" || hubSection === "policies" || hubSection === "trade";
  const seedKey = activeRun ? funnelSeedKey(activeRun) : null;
  const runLabColor = isClassicMaxShowcase ? "#d9a24b" : (activeRun?.labColor ?? "#c85a32");
  const panelId = "rf-topnav-panel";
  const toolsId = "rf-topnav-tools";

  const runPill = (compact: boolean) => (
    <button
      type="button"
      class={`rf-run-pill${compact ? " is-compact" : ""}${runLoadError ? " has-error" : ""}`}
      style={`--lab-color:${runLabColor}`}
      onClick={onOpenRunSelector}
      aria-haspopup="dialog"
      aria-expanded={runSelectorOpen}
      title="Browse simulation runs (R)"
      data-active-run={activeRun?.name ?? undefined}
    >
      <span class="rf-run-stripe" aria-hidden="true" />
      {isClassicMaxShowcase ? (
        <span class={`rf-logo rf-logo-${compact ? "xs" : "sm"}`} style="--lab-color:#d9a24b;color:#d9a24b" aria-hidden="true">
          <ClassicTempleIcon size={compact ? 13 : 17} />
        </span>
      ) : (
        <LabLogo
          src={activeRun?.labLogo ?? resolvePublicUrl("/brand/eridu-sunburst-128.png")}
          labId={activeRun?.labId}
          labName={activeRun?.labName ?? "ERiDU"}
          size={compact ? "xs" : "sm"}
          decorative
        />
      )}
      <span class="rf-run-text">
        <b>
          {runLoadError
            ? runLoadError
            : isClassicMaxShowcase
              ? CLASSIC_MAXED_CITY_NAME
              : sandboxId
                ? sandboxId.modelName
                : isCommActive
                  ? (activeRun?.displayTitle || activeRun?.modelName || "Choose a run")
                  : (activeRun?.modelName ?? "Choose a run")}
        </b>
        {!compact && (
          <small>
            {runLoadError
              ? "Open the archive to choose a recorded run"
              : levelPreviewOverride != null
                ? `Previewing L${levelPreviewOverride} · Day ${shownDay} City`
                : isClassicMaxShowcase
                  ? (shownDay >= 96
                      ? `Classic Eridu · L10 Max · ${activeRun?.agents ?? agentCount ?? 12} districts`
                      : `Day ${shownDay} (L${showcaseEra}) · ${activeRun?.agents ?? agentCount ?? 12} districts`)
                  : activeRun
                    ? [
                        sandboxId
                          ? sandboxId.labShort
                          : isCommActive
                            ? `${activeRun.submissionAuthor ?? "Community"} · ${isRefRun ? "Reference" : "LLM"}`
                            : (activeRun.labShort || activeRun.labName),
                        activeRun.agents != null ? `${activeRun.agents} ${activeRun.agents === 1 ? "agent" : "agents"}` : null,
                        seedKey ? `Seed #${seedKey}` : activeRun.kind === "synthetic" ? "Scale Benchmark" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "Simulation archive"}
          </small>
        )}
      </span>
      <span class="rf-run-cta">
        <FunnelIcon />
        {!compact && <span>Browse Runs</span>}
        {activeLiveCount > 0 && (
          <span class="rf-run-live-pill" title={`${activeLiveCount} live ${activeLiveCount === 1 ? "simulation" : "simulations"} streaming now`}>
            <i class="rf-live-dot" aria-hidden="true" />
            {activeLiveCount}
          </span>
        )}
        <span class="rf-caret" aria-hidden="true">▾</span>
      </span>
    </button>
  );

  return (
    <nav
      class={`rf-topnav era-${era}${collapsed ? " is-collapsed" : ""}${hubOpen ? " is-hub" : ""}${props.class ? ` ${props.class}` : ""}`}
      aria-label="Observatory navigation"
      data-era={era}
      data-theme={theme}
    >
      {collapsed ? (
        <div class="rf-topnav-pill">
          <span class="rf-era-dot" aria-hidden="true" />
          <span class="rf-pill-title" role="status" aria-live="polite">
            <b>{isAct2 ? "Policies & Signals" : "Agents Playing"}</b>
            <small>
              Day {shownDay}/{dayTarget}
              {isAct2 && readout.status === "ok" ? ` · ${readout.score}` : ""}
            </small>
          </span>
          {runPill(true)}
          <button
            type="button"
            class="rf-collapse-btn"
            aria-expanded="false"
            aria-controls={panelId}
            aria-label="Expand navigation bar"
            title="Expand navigation"
            onClick={() => setCollapsed(false)}
          >
            ▾
          </button>
        </div>
      ) : (
        <div class={`rf-topnav-panel${toolsOpen ? " is-tools-open" : ""}`} id={panelId}>
          <div class="rf-topnav-row is-main">
            <div class={`rf-era-badge${isLiveStreaming ? " is-live" : ""}`} data-era={era}>
              <span class="rf-era-dot" aria-hidden="true" />
              <div class="rf-era-text" role="status" aria-live="polite">
                <div class="rf-era-title-row">
                  <b class="rf-era-title">{title}</b>
                  <span
                    class={`rf-regime-chip ${eraRegimePill.cls}`}
                    data-regime-pill={eraRegimePill.code}
                    title={eraRegimePill.title}
                  >
                    {eraRegimePill.code}
                  </span>
                  {isLiveStreaming && (
                    <span class="rf-topnav-live-badge" data-live-indicator="topnav">
                      <i class="rf-live-dot" aria-hidden="true" />
                      LIVE
                    </span>
                  )}
                </div>
                <small class="rf-era-sub">{subtitle}</small>
              </div>
              <div class={`rf-era-readout${levelPreviewOverride != null ? " is-preview-dim" : ""}`} data-machine-status={isAct2 ? readout.status : undefined}>
                {isAct2 ? (
                  <>
                    <div class="rf-readout-cell">
                      <small>Score</small>
                      <b>{readout.score}</b>
                    </div>
                    <div class="rf-readout-cell">
                      <small>vs D{safeTotal}</small>
                      <b>{readout.mult}</b>
                    </div>
                    {readout.note ? (
                      <span class={`rf-readout-note st-${readout.status}`}>
                        {readout.note}
                        {readout.status === "error" && onRetryAfterlife && (
                          <button type="button" class="rf-retry-btn" onClick={onRetryAfterlife}>
                            Retry
                          </button>
                        )}
                      </span>
                    ) : (
                      <span class="rf-readout-note st-ok">{readout.gain}</span>
                    )}
                  </>
                ) : (
                  <div class="rf-readout-cell">
                    <small>Score</small>
                    <b>{act1Score != null && Number.isFinite(act1Score) ? fmtStat(act1Score) : "—"}</b>
                  </div>
                )}
              </div>
              <span class="rf-era-progress" aria-hidden="true">
                <i style={`width:${(eraProgress * 100).toFixed(1)}%`} />
              </span>
            </div>

            <div class="rf-topnav-spacer" />

            <div class="rf-quick-icons" role="group" aria-label="Quick hub views">
              <button
                type="button"
                class={`rf-icon-btn${citizensActive ? " is-on" : ""}`}
                aria-pressed={citizensActive}
                aria-label="Citizens"
                title="Citizens (G)"
                onClick={onOpenCitizens}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
                  <circle cx="5.4" cy="5.2" r="2.2" fill="none" stroke="currentColor" stroke-width="1.5" />
                  <circle cx="11" cy="5.8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4" />
                  <path d="M1.6 13.2c.4-2.4 2-3.7 3.8-3.7s3.4 1.3 3.8 3.7M9.6 9.9c.5-.3 1-.4 1.6-.4 1.5 0 2.7 1.1 3 3.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
                </svg>
              </button>
              <button
                type="button"
                class={`rf-icon-btn${networksActive ? " is-on" : ""}`}
                aria-pressed={networksActive}
                aria-label="Networks"
                title="Networks — Connections, Policy Web & Trade Flows"
                onClick={onOpenNetworks}
              >
                <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" class="rf-ico">
                  <circle cx="10" cy="4.2" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                  <circle cx="4.6" cy="14.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                  <circle cx="15.4" cy="14.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                  <path d="M8.8 6L5.8 12.6M11.2 6L14.2 12.6M6.8 14.6H13.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                </svg>
              </button>
            </div>

            {runPill(false)}

            <button
              type="button"
              class={`rf-tools-toggle${toolsOpen ? " is-on" : ""}`}
              aria-expanded={toolsOpen}
              aria-controls={toolsId}
              title={toolsOpen ? "Hide quick actions & agent search" : "Show Run Spec, Economy, Zoom & Find Agent"}
              onClick={() => setToolsOpen((v) => !v)}
            >
              <span class="rf-caret" aria-hidden="true">{toolsOpen ? "▴" : "▾"}</span>
              <span>Tools</span>
            </button>

            {onToggleTheme && (
              <button
                type="button"
                class="rf-theme-btn"
                onClick={onToggleTheme}
                aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
                title={theme === "light" ? "Dark mode" : "Light mode"}
              >
                <span aria-hidden="true">{theme === "light" ? "☾" : "☀"}</span>
              </button>
            )}

            <button
              type="button"
              class="rf-collapse-btn"
              aria-expanded="true"
              aria-controls={panelId}
              aria-label="Collapse navigation bar"
              title="Collapse to pill"
              onClick={() => setCollapsed(true)}
            >
              ▴
            </button>
          </div>

          {toolsOpen && (
            <div class="rf-topnav-row is-tools" id={toolsId} role="toolbar" aria-label="Agent navigation and view controls">
              <div class="rf-tool-group" role="group" aria-label="Civilization Hub">
                <button type="button" class={`rf-tool-btn${citizensActive ? " is-on" : ""}`} aria-pressed={citizensActive} onClick={onOpenCitizens} title="Citizens (G)">
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
                    <circle cx="5.4" cy="5.2" r="2.2" fill="none" stroke="currentColor" stroke-width="1.5" />
                    <circle cx="11" cy="5.8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4" />
                    <path d="M1.6 13.2c.4-2.4 2-3.7 3.8-3.7s3.4 1.3 3.8 3.7M9.6 9.9c.5-.3 1-.4 1.6-.4 1.5 0 2.7 1.1 3 3.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
                  </svg>
                  <span>Citizens</span>
                </button>
                <button type="button" class={`rf-tool-btn${networksActive ? " is-on" : ""}`} aria-pressed={networksActive} onClick={onOpenNetworks} title="Networks — Connections, Policy Web & Trade Flows">
                  <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" class="rf-ico">
                    <circle cx="10" cy="4.2" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                    <circle cx="4.6" cy="14.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                    <circle cx="15.4" cy="14.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                    <path d="M8.8 6L5.8 12.6M11.2 6L14.2 12.6M6.8 14.6H13.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                  </svg>
                  <span>Networks</span>
                </button>
              </div>

              <span class="rf-tool-sep" aria-hidden="true" />

              <div class="rf-tool-group" role="group" aria-label="Run details">
                <button type="button" class={`rf-tool-btn${runSpecOpen ? " is-on" : ""}`} aria-expanded={runSpecOpen} onClick={onOpenRunSpec} title="Run Specification & Provenance (I)">
                  <span class="rf-key-glyph" aria-hidden="true">i</span>
                  <span>Run Spec</span>
                  <kbd>I</kbd>
                </button>
                <button type="button" class={`rf-tool-btn${economyOpen ? " is-on" : ""}`} aria-pressed={economyOpen} onClick={onOpenEconomy} title="Economy & Statistics (E)">
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
                    <path d="M2 13.5h12M3.5 11V8M7 11V5M10.5 11V7M14 11V3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                  </svg>
                  <span>Economy</span>
                  <kbd>E</kbd>
                </button>
              </div>

              <span class="rf-tool-sep" aria-hidden="true" />

              <div class="rf-zoom-seg" role="group" aria-label="Camera Zoom">
                {NAV_ZOOMS.map((z) => (
                  <button type="button" key={z.id} aria-pressed={zoom === z.id} onClick={() => onZoom(z.id)} title={`${z.title} (${z.key})`}>
                    {z.label}
                  </button>
                ))}
              </div>

              <div class="rf-topnav-spacer" />

              <AgentFinder
                agents={props.agents}
                identityMap={props.identityMap}
                onFocusAgent={props.onFocusAgent}
                selectedSeat={props.selectedSeat ?? null}
                query={props.searchQuery}
                onQueryChange={props.onSearchQueryChange}
                inputRef={props.searchInputRef}
              />
            </div>
          )}
        </div>
      )}
    </nav>
  );
}

/** ARIA 1.2 combobox role on the input (preact's strict input typings only allow it alongside `list`, so spread it). */
const COMBOBOX_ROLE = { role: "combobox" } as Record<string, string>;

/** Find Agent combobox with Color-Nickname autocomplete (`Cobalt`, `Amber`, `Sage`, …). */
function AgentFinder({
  agents,
  identityMap,
  onFocusAgent,
  selectedSeat,
  query,
  onQueryChange,
  inputRef,
}: {
  agents: readonly AgentDistrictData[];
  identityMap?: ReadonlyMap<string, AgentColorIdentity>;
  onFocusAgent: (seat: string) => void;
  selectedSeat: string | null;
  query?: string;
  onQueryChange?: (q: string) => void;
  inputRef?: RefBox<HTMLInputElement>;
}) {
  const [innerQuery, setInnerQuery] = useState("");
  const q = query ?? innerQuery;
  const setQ = (v: string) => {
    if (query === undefined) setInnerQuery(v);
    onQueryChange?.(v);
  };
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const localRef = useRef<HTMLInputElement>(null);
  const setRefs = useCallback(
    (el: HTMLInputElement | null) => {
      (localRef as RefBox<HTMLInputElement>).current = el;
      if (inputRef) inputRef.current = el;
    },
    [inputRef],
  );
  const ownIdentity = useMemo(
    () => (identityMap ? null : buildAgentIdentityMap(agents)),
    [identityMap, agents],
  );
  const idMap: ReadonlyMap<string, AgentColorIdentity> = identityMap ?? ownIdentity ?? new Map();

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const compactNeedle = needle.replace(/[\s_-]+/g, "");
    const scored: Array<{ a: AgentDistrictData; rank: number }> = [];
    for (const a of agents) {
      const nick = idMap.get(a.seat)?.nickname.toLowerCase() ?? "";
      const name = a.displayName.toLowerCase();
      const seat = a.seat.toLowerCase();
      const seatNum = /\d+/.exec(a.seat)?.[0] ?? /\d+/.exec(a.displayName)?.[0] ?? String((a.index ?? 0) + 1);
      const shortAlias = `a${seatNum}`;
      const agentAlias = `agent-${seatNum}`;
      const compactName = name.replace(/[\s_-]+/g, "");
      const spec = (a.specialization ?? "").toLowerCase();
      if (!needle) {
        scored.push({ a, rank: 3 });
        continue;
      }
      let rank = -1;
      if (
        nick.startsWith(needle) ||
        name.startsWith(needle) ||
        seat === needle ||
        shortAlias === compactNeedle ||
        seatNum === compactNeedle ||
        agentAlias.startsWith(needle)
      ) {
        rank = 0;
      } else if (
        nick.includes(needle) ||
        name.includes(needle) ||
        compactName.includes(compactNeedle) ||
        agentAlias.includes(needle) ||
        shortAlias.includes(compactNeedle)
      ) {
        rank = 1;
      } else if (seat.includes(needle) || spec.includes(needle)) {
        rank = 2;
      }
      if (rank >= 0) scored.push({ a, rank });
    }
    scored.sort((x, y) => x.rank - y.rank || y.a.wealth - x.a.wealth);
    return scored.slice(0, 8).map((s) => s.a);
  }, [agents, idMap, q]);

  useEffect(() => setHi(0), [q]);

  const pick = (seat: string) => {
    onFocusAgent(seat);
    setOpen(false);
    localRef.current?.blur();
  };

  const listId = "rf-agent-finder-list";
  const showMenu = open && matches.length > 0;
  const activeOpt = showMenu ? matches[Math.min(hi, matches.length - 1)] : undefined;

  return (
    <div class={`rf-finder${showMenu ? " is-open" : ""}`}>
      <SearchIcon />
      <input
        ref={setRefs}
        type="search"
        class="rf-finder-input"
        placeholder={`Find agent (${agents.length}) — name or Agent-N…`}
        aria-label="Find agent"
        {...COMBOBOX_ROLE}
        aria-autocomplete="list"
        aria-expanded={showMenu}
        aria-controls={listId}
        aria-activedescendant={activeOpt ? `rf-agent-opt-${activeOpt.seat}` : undefined}
        value={q}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 140)}
        onInput={(e) => {
          setQ((e.currentTarget as HTMLInputElement).value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setHi((h) => Math.min(matches.length - 1, h + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(0, h - 1));
          } else if (e.key === "Enter") {
            const target = matches[Math.min(hi, matches.length - 1)];
            if (target) {
              e.preventDefault();
              pick(target.seat);
            }
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {showMenu && (
        <div class="rf-finder-menu" role="listbox" id={listId} aria-label="Matching agents">
          {matches.map((a, i) => {
            const ident = idMap.get(a.seat);
            const canonicalId = a.displayName || a.seat;
            const swatch = ident?.baseHex ?? `#${a.colorHex.toString(16).padStart(6, "0")}`;
            return (
              <button
                type="button"
                key={a.seat}
                id={`rf-agent-opt-${a.seat}`}
                role="option"
                aria-selected={i === hi}
                tabIndex={-1}
                title={ident ? `${canonicalId} (${ident.nickname}) · canonical log ID` : `${canonicalId} · canonical log ID`}
                class={`rf-finder-item${i === hi ? " is-hi" : ""}${selectedSeat === a.seat ? " is-selected" : ""}`}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(a.seat);
                }}
              >
                <i class="rf-swatch" style={`background:${swatch};--ring:${ident?.ringHex ?? swatch}`} />
                <span class="rf-finder-names">
                  <span class="rf-finder-title">
                    <b>{ident ? ident.nickname : canonicalId}</b>
                    {ident && (
                      <>
                        <span class="rf-finder-sep" aria-hidden="true">·</span>
                        <code class="rf-finder-id">{canonicalId}</code>
                      </>
                    )}
                  </span>
                  <small>{a.specialization}</small>
                </span>
                <span class="rf-finder-meta" title={`${a.policyCount} active policies · wealth ${fmtStat(a.wealth)}`}>
                  <em>{fmtStat(a.wealth)}</em>
                  <small>{a.policyCount} pol</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── Component 2: RunSelectorFunnel ───────────────────────────── */

export type FunnelSort = "score" | "perAgent" | "day400" | "agents" | "provider" | "newest";
export type FunnelView = "cards" | "list";

export interface RunFunnelQuery {
  lab: "all" | ModelLabId;
  agents: "all" | number;
  seed: "all" | string;
  tag: "all" | string;
  liveOnly?: boolean;
  hideSmoke: boolean;
  search: string;
  sort: FunnelSort;
}

export const DEFAULT_RUN_FUNNEL_QUERY: RunFunnelQuery = {
  lab: "all",
  agents: "all",
  seed: "all",
  tag: "all",
  liveOnly: false,
  hideSmoke: true,
  search: "",
  sort: "score",
};

export interface StrategicGapStory {
  id: "zero-llm-machine" | "ceiling-stall" | "prompt-scaling" | "solo-vs-swarm";
  eyebrow: string;
  title: string;
  metric: string;
  caption: string;
  run: EnrichedRunOption;
  day: number;
  era: "swarm" | "machine";
  view: "city" | "policies" | "trade";
  splitCompare?: boolean;
  productionOpen?: boolean;
  rivalId?: string | null;
  accent: "terra" | "coral" | "gold" | "lapis";
}

/**
 * Derive up to 4 curated "Strategic Gap Stories" strictly from live validated playable runs (C3-EX-3 / C4-EX-1).
 * Prioritizes swarm-scale runs (N >= 10 for Act II peak/stall, N >= 3 for cooperative prompt scaling) across
 * distinct frontier labs (OpenAI, Google, Anthropic, Thinking Machines) so all 4 labs shine with zero factual
 * solo-vs-cooperative contradictions.
 */
export function deriveStrategicGapStories(
  rows: readonly { run: EnrichedRunOption; disp: FunnelRunDisplay; tag: string }[],
): StrategicGapStory[] {
  const playable = rows.filter(
    ({ run }) =>
      run.kind === "real" &&
      !run.isSmoke &&
      !run.isCommunityCity &&
      !run.id.startsWith("cities/") &&
      !isCorpusOnlyRun(run),
  );
  if (!playable.length) return [];

  const stories: StrategicGapStory[] = [];
  const usedIds = new Set<string>();
  const usedLabs = new Set<string>();

  // 1. Zero-LLM Machine Peak: flagship swarm-scale (N >= 10 preferred) complete non-stalled Act II leader by final Act II score
  const act2Complete = playable.filter(
    ({ run, disp }) =>
      disp.hasContinuation &&
      disp.isValid &&
      !disp.loadFailed &&
      disp.score != null &&
      disp.score > 0 &&
      !run.afterlifeStalled &&
      !run.afterlifeStallVerified &&
      (disp.lastDay ?? 0) >= 350,
  );
  const act2Swarm = act2Complete.filter(({ run }) => (run.agents ?? 0) >= 10);
  const peakPool = (act2Swarm.length ? act2Swarm : act2Complete).sort((a, b) => {
    const scoreDiff = (b.disp.score ?? 0) - (a.disp.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const ma = (a.disp.score ?? 0) / Math.max(1, a.run.finalScore);
    const mb = (b.disp.score ?? 0) / Math.max(1, b.run.finalScore);
    return mb - ma;
  });
  const peak = peakPool[0];
  if (peak && peak.disp.score != null) {
    const mult = peak.run.finalScore > 0 ? peak.disp.score / peak.run.finalScore : 0;
    const multTxt = mult >= 100 ? `${Math.round(mult)}×` : `${mult.toFixed(1)}×`;
    const lastDay = peak.disp.lastDay ?? 400;
    usedIds.add(peak.run.id);
    usedLabs.add(peak.run.labId);
    stories.push({
      id: "zero-llm-machine",
      eyebrow: "0-LLM Machine Peak",
      title: `${peak.run.modelShort}${peak.run.agents ? ` N=${peak.run.agents}` : ""} Peak`,
      metric: `${fmtStat(peak.disp.score)} · ${multTxt}`,
      caption: `D100→D${lastDay} with 0 LLM calls · Top 3 Labs`,
      run: peak.run,
      day: Math.min(251, lastDay),
      era: "machine",
      view: "city",
      productionOpen: true,
      rivalId: RIVAL_ALL_LABS_ID,
      accent: "terra",
    });
  }

  // 2. Supply-Chain Stall: flagship swarm-scale (N >= 10 preferred) verified Act II stall from a distinct lab
  const stallAll = playable.filter(
    ({ run, disp }) =>
      !usedIds.has(run.id) &&
      disp.hasContinuation &&
      disp.isValid &&
      !disp.loadFailed &&
      run.afterlifeStallVerified === true &&
      (disp.lastDay ?? 0) > (run.days || 100),
  );
  const stallSwarm = stallAll.filter(({ run }) => (run.agents ?? 0) >= 10);
  const stallPool = (stallSwarm.length ? stallSwarm : stallAll).sort((a, b) => {
    const da = usedLabs.has(a.run.labId) ? 0 : 1;
    const db = usedLabs.has(b.run.labId) ? 0 : 1;
    return db - da || (b.run.agents ?? 0) - (a.run.agents ?? 0) || (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0);
  });
  const stall = stallPool[0];
  if (stall) {
    const lastDay = stall.disp.lastDay ?? 163;
    usedIds.add(stall.run.id);
    usedLabs.add(stall.run.labId);
    stories.push({
      id: "ceiling-stall",
      eyebrow: "Supply-Chain Stall",
      title: `${stall.run.modelShort}${stall.run.agents ? ` N=${stall.run.agents}` : ""} Stall`,
      metric: `Stalled D${lastDay}`,
      caption: `Policy graph freezes without LLM rescue`,
      run: stall.run,
      day: lastDay,
      era: "machine",
      view: "city",
      productionOpen: true,
      rivalId: RIVAL_ALL_LABS_ID,
      accent: "coral",
    });
  }

  // 3. Cooperative Prompt Scaling: strictly multi-agent (N >= 3) prompt experiment, preferring an unshown lab (e.g. Anthropic Opus 5.5)
  const coopPrompts = playable.filter(
    ({ run, tag }) => !usedIds.has(run.id) && tag === "prompt" && (run.agents ?? 0) >= 3 && (run.finalScore ?? 0) > 0,
  );
  const promptPool = coopPrompts.sort((a, b) => {
    const da = usedLabs.has(a.run.labId) ? 0 : 1;
    const db = usedLabs.has(b.run.labId) ? 0 : 1;
    const sa = (a.run.agents ?? 0) >= 10 ? 1 : 0;
    const sb = (b.run.agents ?? 0) >= 10 ? 1 : 0;
    return db - da || sb - sa || (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0);
  });
  const promptHit = promptPool[0];
  if (promptHit) {
    const baseMatch = playable
      .filter(
        ({ run, tag }) =>
          run.id !== promptHit.run.id &&
          tag !== "prompt" &&
          run.labId === promptHit.run.labId &&
          (promptHit.run.agents == null || run.agents === promptHit.run.agents) &&
          (run.finalScore ?? 0) > 0,
      )
      .sort((a, b) => (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0))[0];
    const lift = baseMatch && baseMatch.run.finalScore > 0 ? promptHit.run.finalScore / baseMatch.run.finalScore : null;
    const metric =
      lift != null && lift >= 1.2
        ? `${lift >= 10 ? lift.toFixed(1) : lift.toFixed(2)}× vs base`
        : `D100 ${fmtStat(promptHit.run.finalScore)}`;
    usedIds.add(promptHit.run.id);
    usedLabs.add(promptHit.run.labId);
    stories.push({
      id: "prompt-scaling",
      eyebrow: "Cooperative Prompt",
      title: `${promptHit.run.modelShort} N=${promptHit.run.agents} Prompt`,
      metric,
      caption: `Swarm trade lift vs same-lab baseline`,
      run: promptHit.run,
      day: promptHit.run.days || 100,
      era: "swarm",
      view: "trade",
      splitCompare: true,
      productionOpen: true,
      rivalId: baseMatch?.run.id ?? RIVAL_ALL_LABS_ID,
      accent: "gold",
    });
  }

  // 4. Swarm Policy Mesh: strongest remaining N >= 10 run, preferring an unshown 4th frontier lab (e.g. Thinking Machines)
  const swarmCandidates = playable
    .filter(({ run }) => !usedIds.has(run.id) && (run.agents ?? 0) >= 10 && (run.finalScore ?? 0) > 0)
    .sort((a, b) => {
      const da = usedLabs.has(a.run.labId) ? 0 : 1;
      const db = usedLabs.has(b.run.labId) ? 0 : 1;
      return db - da || (b.run.agents ?? 0) - (a.run.agents ?? 0) || (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0);
    });
  const swarmHit = swarmCandidates[0];
  if (swarmHit) {
    usedIds.add(swarmHit.run.id);
    usedLabs.add(swarmHit.run.labId);
    stories.push({
      id: "solo-vs-swarm",
      eyebrow: "Swarm Policy Mesh",
      title: `${swarmHit.run.modelShort} N=${swarmHit.run.agents} Mesh`,
      metric: `D100 ${fmtStat(swarmHit.run.finalScore)}`,
      caption: `Split 3D city × live Policy & Signal graph (D55)`,
      run: swarmHit.run,
      day: Math.min(55, swarmHit.run.days || 100),
      era: "swarm",
      view: "policies",
      splitCompare: true,
      productionOpen: false,
      rivalId: null,
      accent: "lapis",
    });
  }

  return stories;
}

export interface RunSelectorFunnelProps {
  /** Raw catalog (`runs`). */
  runs: readonly RunOption[];
  /** `state.sourceId` — the loaded run gets the ACTIVE ring. */
  activeSourceId: string;
  /** Pass `enrichRunOption` from index.tsx. */
  enrichRun: (run: RunOption) => EnrichedRunOption;
  /**
   * Pass `(r) => resolveArchiveRunDisplay(r, effectiveLoadedSeriesMap.get(r.name), effectiveFailedAfterlifeMap.get(r.name))`.
   * Day 400 score + regime badge are taken ONLY from this resolver.
   */
  resolveDisplay: (run: EnrichedRunOption) => FunnelRunDisplay;
  /** Optional deep-link builder (defaults to `?run=<name>` on the current origin/path, matching `buildDeepLinkUrl`). */
  buildRunLink?: (runName: string) => string;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
  onSelectRun: (run: RunOption) => void;
  /** C7-RF-1: Launch a head-to-head comparison (loads `runA` in 3D + opens ProductionStage with `runB` pinned as rival). */
  onCompareRuns?: (runA: RunOption, runB: RunOption) => void;
  /** C3-EX-3: Launch a curated Strategic Gap Story (switches run, day, era, lens & rival cleanly). */
  onLaunchStory?: (story: StrategicGapStory) => void;
  /** Optional dedicated callback to launch the handcrafted Classic ERiDU L1–L10 showcase metropolis (`synthetic:max-eridu`). */
  onSelectClassicMetropolis?: () => void;
  /** Legacy compatibility prop — routes to `onSelectClassicMetropolis` if provided. */
  onSelectMaxedStyleCity?: (styleId: ArchitecturalStyleId) => void;
  /** C5-AP-5: Optional callback opening New Run Studio from the Browse Runs header (`+ New Run`). */
  onOpenNewRun?: () => void;
  /** C5-EX-2 / C5-AP-5: Optional live run count override (defaults to count of `live` runs in `runs`). */
  activeLiveCount?: number;
  onOpenFindings: () => void;
  onClose: () => void;
  initialQuery?: Partial<RunFunnelQuery>;
  initialView?: FunnelView;
  /** Omit to inherit ancestor `[data-theme]` (dark obsidian glass by default). */
  theme?: FunnelTheme;
}

interface FunnelRow {
  run: EnrichedRunOption;
  tag: string;
  seed: string | null;
  hay: string;
  disp: FunnelRunDisplay;
  /** Validated machine-continuation score (null whenever invalid / load-failed / absent). */
  machineScore: number | null;
  perAgent: number;
  live: LiveRunMeta;
}

type Facet = "lab" | "agents" | "seed" | "tag";

/** Strict OpenEridu logarithmic Score -> Max Building Height cap (`10k -> 14m`, `1M -> 54m`, `1B -> 181.5m`, `5B+ -> 260m`). */
function scoreHeightCapMeters(score: number): number {
  if (!Number.isFinite(score) || score <= 10_000) return 14.0;
  const x = Math.log10(Math.max(10_000, score)) - 4.0;
  return Math.round(Math.min(260.0, 14.0 + 11.0 * x + 4.5 * x * x) * 10) / 10;
}

const LAB_PILL_ORDER: readonly { id: ModelLabId; label: string; logo: string; color: string }[] = [
  { id: "openai", label: "OpenAI", logo: resolvePublicUrl("/brand/models/openai.svg"), color: "#3f9c82" },
  { id: "anthropic", label: "Anthropic", logo: resolvePublicUrl("/brand/models/claude-color.svg"), color: "#d4764c" },
  { id: "google", label: "Google", logo: resolvePublicUrl("/brand/models/gemini-color.svg"), color: "#4d8ac4" },
  { id: "thinkingmachines", label: "Thinking Machines", logo: resolvePublicUrl("/brand/models/thinkingmachines.svg"), color: "#c9baa6" },
  { id: "synthetic", label: "Synthetic", logo: resolvePublicUrl("/brand/eridu-sunburst-128.png"), color: "#d99b38" },
];

const FUNNEL_SORTS: readonly { id: FunnelSort; label: string; title: string }[] = [
  { id: "score", label: "Top Score", title: "Day 100 settlement score (high → low)" },
  { id: "perAgent", label: "Per-Agent", title: "Day 100 score ÷ agents" },
  { id: "day400", label: "Day 400 Machine", title: "Validated autonomous continuation score" },
  { id: "agents", label: "Agent Count", title: "Largest swarms first" },
  { id: "provider", label: "Provider", title: "Group by AI lab, then model" },
  { id: "newest", label: "Newest", title: "Most recently recorded first" },
];

function rowMatches(row: FunnelRow, q: RunFunnelQuery, needle: string, except?: Facet): boolean {
  const r = row.run;
  if (q.liveOnly && !row.live.isLive) return false;
  if (except !== "lab" && q.lab !== "all" && r.labId !== q.lab) return false;
  if (except !== "agents" && q.agents !== "all" && r.agents !== q.agents) return false;
  if (except !== "seed" && q.seed !== "all" && row.seed !== q.seed) return false;
  if (except !== "tag" && q.tag !== "all" && row.tag !== q.tag) return false;
  if (q.hideSmoke && r.isSmoke && q.lab !== "synthetic" && !needle) return false;
  if (needle && !row.hay.includes(needle)) return false;
  return true;
}

function sortRows(rows: FunnelRow[], q: RunFunnelQuery): FunnelRow[] {
  const byScore = (a: FunnelRow, b: FunnelRow) =>
    b.run.finalScore - a.run.finalScore || b.run.mtime - a.run.mtime || a.run.displayTitle.localeCompare(b.run.displayTitle);
  return rows.sort((a, b) => {
    switch (q.sort) {
      case "newest":
        return b.run.mtime - a.run.mtime || byScore(a, b);
      case "perAgent":
        return b.perAgent - a.perAgent || byScore(a, b);
      case "day400": {
        const sa = a.machineScore ?? -1;
        const sb = b.machineScore ?? -1;
        return sb - sa || byScore(a, b);
      }
      case "agents":
        return (b.run.agents ?? 0) - (a.run.agents ?? 0) || byScore(a, b);
      case "provider":
        return (
          a.run.labName.localeCompare(b.run.labName) ||
          a.run.modelName.localeCompare(b.run.modelName) ||
          (b.run.agents ?? 0) - (a.run.agents ?? 0) ||
          byScore(a, b)
        );
      default:
        if (a.run.kind !== b.run.kind && q.lab === "all") return a.run.kind === "real" ? -1 : 1;
        return byScore(a, b);
    }
  });
}

function formatHeadToHeadGap(
  valA: number | null,
  valB: number | null,
  labelA: string,
  labelB: string,
  suffix: string,
): string | null {
  if (valA == null || valB == null || !Number.isFinite(valA) || !Number.isFinite(valB) || valA <= 0 || valB <= 0) {
    return null;
  }
  const aLeads = valA >= valB;
  const ratio = aLeads ? valA / valB : valB / valA;
  if (ratio < 1.03) return `Even ${suffix}`;
  const leader = aLeads ? labelA : labelB;
  const mult =
    ratio >= 1000
      ? `${(ratio / 1000).toFixed(1)}k×`
      : ratio >= 10
        ? `${Math.round(ratio)}×`
        : `${ratio.toFixed(1)}×`;
  return `${leader} ${mult} ${suffix}`;
}

export function RunSelectorFunnel({
  runs,
  activeSourceId,
  enrichRun,
  resolveDisplay,
  buildRunLink = defaultRunLink,
  catalogError = null,
  onRetryCatalog,
  onSelectRun,
  onCompareRuns,
  onLaunchStory,
  onSelectClassicMetropolis,
  onSelectMaxedStyleCity,
  onOpenNewRun,
  activeLiveCount,
  onOpenFindings,
  onClose,
  initialQuery,
  initialView = "cards",
  theme,
}: RunSelectorFunnelProps) {
  const [query, setQuery] = useState<RunFunnelQuery>(() => ({ ...DEFAULT_RUN_FUNNEL_QUERY, ...initialQuery }));
  const [view, setView] = useState<FunnelView>(initialView);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [submitGuideOpen, setSubmitGuideOpen] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const patch = useCallback((p: Partial<RunFunnelQuery>) => setQuery((cur) => ({ ...cur, ...p })), []);

  useFunnelFocusTrap(dialogRef, true, onClose);
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  // Enrich + resolve ONCE per catalog / resolver change.
  const rows = useMemo<FunnelRow[]>(
    () =>
      runs.map((raw) => {
        const run = enrichRun(raw);
        const disp = resolveDisplay(run);
        const machineScore =
          disp.hasContinuation && disp.isValid && !disp.loadFailed && disp.score != null ? disp.score : null;
        const tag = funnelScenarioTag(run);
        const seed = funnelSeedKey(run);
        const perAgent = run.finalScore > 0 && run.agents && run.agents > 0 ? run.finalScore / run.agents : 0;
        const live = getLiveRunMeta(run);
        const hay = [
          run.displayTitle,
          run.displaySubtitle,
          run.modelName,
          run.modelShort,
          run.rawModel,
          run.labName,
          run.labShort,
          run.scenario,
          funnelTagLabel(tag),
          run.name,
          run.id,
          run.seed ?? "",
          seed ? `#${seed} seed ${seed}` : "",
          run.agents != null ? `n${run.agents} n=${run.agents} ${run.agents} agents` : "",
          disp.badgeLabel,
          live.isLive ? `live streaming in progress d${live.committed}` : "",
          run.isCommunityCity ? "openeridu community city skyscraper" : "",
          run.submissionAuthor ?? "",
          run.submissionTagline ?? "",
          run.verifiedStatus ?? "",
          run.cityThemeName ?? "",
          run.highestTier != null ? `tier ${run.highestTier} t${run.highestTier}` : "",
          ...(run.customMods ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return { run, tag, seed, hay, disp, machineScore, perAgent, live };
      }),
    [runs, enrichRun, resolveDisplay],
  );

  const liveRows = useMemo(
    () =>
      rows
        .filter((row) => row.live.isLive)
        .sort((a, b) => (b.run.mtime ?? 0) - (a.run.mtime ?? 0) || b.live.committed - a.live.committed),
    [rows],
  );
  const liveTotalCount = activeLiveCount ?? liveRows.length;

  const needle = query.search.trim().toLowerCase();

  const visible = useMemo(
    () => sortRows(rows.filter((row) => rowMatches(row, query, needle)), query),
    [rows, query, needle],
  );

  // C3-EX-3: Curated "Strategic Gap Stories" derived strictly from live validated playable runs.
  const gapStories = useMemo(() => {
    const all = deriveStrategicGapStories(rows);
    if (!needle) return all;
    return all.filter((s) =>
      `${s.eyebrow} ${s.title} ${s.metric} ${s.caption} ${s.run.modelName} ${s.run.labName} ${s.run.name}`
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, needle]);

  const launchStory = useCallback(
    (story: StrategicGapStory) => {
      if (onLaunchStory) {
        onLaunchStory(story);
        onClose();
        return;
      }
      onSelectRun(story.run);
      onClose();
    },
    [onLaunchStory, onSelectRun, onClose],
  );

  // Faceted live counts: each facet counts matches against ALL OTHER active filters.
  const facets = useMemo(() => {
    const lab = new Map<string, number>();
    const agents = new Map<number, number>();
    const seed = new Map<string, number>();
    const tag = new Map<string, number>();
    let labAll = 0;
    let agentsAll = 0;
    let seedAll = 0;
    let tagAll = 0;
    for (const row of rows) {
      if (rowMatches(row, query, needle, "lab")) {
        labAll++;
        lab.set(row.run.labId, (lab.get(row.run.labId) ?? 0) + 1);
      }
      if (rowMatches(row, query, needle, "agents")) {
        agentsAll++;
        if (row.run.agents != null) agents.set(row.run.agents, (agents.get(row.run.agents) ?? 0) + 1);
      }
      if (rowMatches(row, query, needle, "seed")) {
        seedAll++;
        if (row.seed) seed.set(row.seed, (seed.get(row.seed) ?? 0) + 1);
      }
      if (rowMatches(row, query, needle, "tag")) {
        tagAll++;
        tag.set(row.tag, (tag.get(row.tag) ?? 0) + 1);
      }
    }
    return { lab, agents, seed, tag, labAll, agentsAll, seedAll, tagAll };
  }, [rows, query, needle]);

  // Catalog-wide option universes (stable chip sets; counts go to 0 rather than chips disappearing mid-funnel).
  const universe = useMemo(() => {
    const labMeta = new Map<string, { id: ModelLabId; label: string; logo: string; color: string }>();
    for (const p of LAB_PILL_ORDER) labMeta.set(p.id, { ...p });
    const extraLabs: ModelLabId[] = [];
    const presentLabs = new Set<string>();
    const scales = new Set<number>();
    const seeds = new Set<string>();
    const tags = new Set<string>();
    for (const row of rows) {
      const r = row.run;
      // Community OpenEridu cities have their own dedicated "OpenEridu Cities" chip — never emit a duplicate Provider pill!
      if (!r.isCommunityCity && !r.id.startsWith("cities/")) {
        presentLabs.add(r.labId);
        if (!labMeta.has(r.labId)) {
          labMeta.set(r.labId, { id: r.labId, label: r.labShort || r.labName, logo: r.labLogo, color: r.labColor });
          extraLabs.push(r.labId);
        } else {
          const m = labMeta.get(r.labId)!;
          if (r.labLogo) m.logo = r.labLogo;
          if (r.labColor) m.color = r.labColor;
        }
      }
      if (r.agents != null) scales.add(r.agents);
      if (row.seed) seeds.add(row.seed);
      tags.add(row.tag);
    }
    const labs = [...LAB_PILL_ORDER.map((p) => p.id), ...extraLabs]
      .filter((id) => presentLabs.has(id))
      .map((id) => labMeta.get(id)!);
    const seedList = [...seeds].sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.localeCompare(b);
    });
    const tagList = [...tags].sort((a, b) => {
      const ia = TAG_ORDER.indexOf(a);
      const ib = TAG_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
    return { labs, labMeta, scales: [...scales].sort((a, b) => a - b), seeds: seedList, tags: tagList };
  }, [rows]);

  // Header arithmetic (matches countRuns / computeArchiveCounts semantics).
  const counts = useMemo(() => {
    let aiLabRuns = 0;
    let communityCities = 0;
    let smoke = 0;
    let benchmarks = 0;
    const labs = new Set<string>();
    for (const { run } of rows) {
      if (run.isCommunityCity || run.id.startsWith("cities/")) communityCities++;
      else if (run.kind === "synthetic") benchmarks++;
      else if (run.isSmoke) smoke++;
      else {
        aiLabRuns++;
        if (run.labId !== "unknown" && run.labId !== "synthetic") labs.add(run.labId);
      }
    }
    return { aiLabRuns, communityCities, labCount: labs.size, smoke, benchmarks, total: rows.length };
  }, [rows]);

  // ONE global log scale across the entire catalog.
  const { gMin, gMax } = useMemo(() => {
    const scores = rows.map((r) => r.run.finalScore).filter((s) => s > 0);
    return {
      gMin: scores.length ? Math.min(...scores) : 100,
      gMax: scores.length ? Math.max(...scores) : 14_000_000,
    };
  }, [rows]);

  const select = (run: EnrichedRunOption) => {
    onSelectRun(run);
    onClose();
  };

  const toggleCompare = useCallback((e: Event, runId: string) => {
    e.stopPropagation();
    setCompareIds((cur) => {
      if (cur.includes(runId)) return cur.filter((id) => id !== runId);
      if (cur.length < 2) return [...cur, runId];
      return [cur[0]!, runId];
    });
  }, []);

  const swapCompare = useCallback(() => {
    setCompareIds((cur) => (cur.length === 2 ? [cur[1]!, cur[0]!] : cur));
  }, []);

  const clearCompare = useCallback(() => setCompareIds([]), []);

  const { compareA, compareB } = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.run.id, r] as const));
    return {
      compareA: compareIds[0] ? byId.get(compareIds[0]) ?? null : null,
      compareB: compareIds[1] ? byId.get(compareIds[1]) ?? null : null,
    };
  }, [rows, compareIds]);

  const launchCompare = useCallback(() => {
    if (!compareA || !compareB) return;
    if (onCompareRuns) {
      onCompareRuns(compareA.run, compareB.run);
      onClose();
      return;
    }
    onSelectRun(compareA.run);
    onClose();
  }, [compareA, compareB, onCompareRuns, onSelectRun, onClose]);

  const copyRunLink = async (e: Event, run: EnrichedRunOption) => {
    e.stopPropagation();
    const url =
      run.isCommunityCity && run.communitySlug
        ? `${location.origin}${location.pathname}?city=${encodeURIComponent(run.communitySlug)}`
        : buildRunLink(run.name);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(run.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === run.id ? null : cur)), 1600);
    } catch {
      // Only confirm "Copied!" after the clipboard write actually resolves.
    }
  };

  const resetFunnel = (showAll = false) =>
    setQuery((cur) => ({ ...DEFAULT_RUN_FUNNEL_QUERY, sort: cur.sort, hideSmoke: showAll ? false : true }));

  const activeChips: Array<{ key: string; label: string; clear: () => void; color?: string }> = [];
  if (query.liveOnly) {
    activeChips.push({ key: "live", label: "Live Now", color: "#e87a4f", clear: () => patch({ liveOnly: false }) });
  }
  if (query.lab !== "all") {
    const m = universe.labMeta.get(query.lab);
    activeChips.push({ key: "lab", label: m?.label ?? query.lab, color: m?.color, clear: () => patch({ lab: "all" }) });
  }
  if (query.agents !== "all") {
    activeChips.push({ key: "agents", label: `${query.agents} ${query.agents === 1 ? "agent" : "agents"}`, clear: () => patch({ agents: "all" }) });
  }
  if (query.seed !== "all") activeChips.push({ key: "seed", label: `Seed #${query.seed}`, clear: () => patch({ seed: "all" }) });
  if (query.tag !== "all") activeChips.push({ key: "tag", label: funnelTagLabel(query.tag), clear: () => patch({ tag: "all" }) });
  if (needle) activeChips.push({ key: "search", label: `“${query.search.trim()}”`, clear: () => patch({ search: "" }) });
  if (!query.hideSmoke && counts.smoke > 0) activeChips.push({ key: "smoke", label: "Smoke tests shown", clear: () => patch({ hideSmoke: true }) });

  const launchClassicMetropolis = useCallback(() => {
    if (onSelectClassicMetropolis) {
      onSelectClassicMetropolis();
      onClose();
      return;
    }
    if (onSelectMaxedStyleCity) {
      onSelectMaxedStyleCity("aqueduct_conservatory");
      onClose();
      return;
    }
    const existing = runs.find((r) => r.id === CLASSIC_MAXED_CITY_ID);
    onSelectRun(
      existing ?? {
        id: CLASSIC_MAXED_CITY_ID,
        name: CLASSIC_MAXED_CITY_ID,
        kind: "synthetic",
        agents: 12,
        days: 100,
        status: "complete",
        displayTitle: CLASSIC_MAXED_CITY_NAME,
        scenario: "Classic ERiDU L1–L10",
      },
    );
    onClose();
  }, [onSelectClassicMetropolis, onSelectMaxedStyleCity, onSelectRun, onClose, runs]);

  const onDialogKeyDown = (e: KeyboardEvent) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "1") {
      e.preventDefault();
      e.stopPropagation();
      launchClassicMetropolis();
      return;
    }
    const t = e.target as HTMLElement | null;
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    if (e.key === "/" && !typing) {
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    }
  };

  return (
    <div class="rf-backdrop" data-theme={theme} onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        class="rf-funnel"
        data-theme={theme}
        role="dialog"
        aria-modal="true"
        aria-label="ERiDU v11 Simulation Archive"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onDialogKeyDown}
      >
        {/* ── Header: emblem · title · counts · search · findings · close ── */}
        <header class="rf-head">
          <div class="rf-head-brand">
            <img src={resolvePublicUrl("/brand/eridu-logo-sm.png")} alt="Project ERiDU" class="rf-emblem" />
            <div class="rf-head-titles">
              <div class="rf-head-title-row">
                <h2>SIMULATION RUNS</h2>
                <span class="rf-ver">ERiDU v11</span>
              </div>
              <small aria-live="polite">
                <b>{counts.aiLabRuns}</b> AI-lab runs · <b>{counts.labCount}</b> Labs
                {counts.communityCities > 0 ? ` · ${counts.communityCities} OpenEridu ${counts.communityCities === 1 ? "city" : "cities"}` : ""}
                {counts.benchmarks > 0 ? ` · ${counts.benchmarks} benchmarks` : ""}
                {counts.smoke > 0 ? ` · ${counts.smoke} smoke (${query.hideSmoke ? "hidden" : "shown"})` : ""}
                {" · "}Showing <b>{visible.length}</b> of {counts.total}
              </small>
            </div>
          </div>
          <label class="rf-search">
            <SearchIcon />
            <input
              ref={searchRef}
              type="search"
              placeholder="Search model, lab, seed, run ID, prompt…"
              aria-label="Search simulation archive"
              value={query.search}
              onInput={(e) => patch({ search: (e.currentTarget as HTMLInputElement).value })}
            />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <div class="rf-head-actions">
            {onOpenNewRun && (
              <button
                type="button"
                class="rf-new-run-btn"
                onClick={() => {
                  onClose();
                  onOpenNewRun();
                }}
                title="Open New Run Studio to launch a sandbox or generate an experiment brief (Shift+N)"
              >
                <span aria-hidden="true">+</span> New Run
              </button>
            )}
            <button
              type="button"
              class="rf-findings-btn"
              onClick={() => {
                onClose();
                onOpenFindings();
              }}
              title="Open Empirical Findings paper & figures (F)"
            >
              Findings (F) →
            </button>
            <button type="button" class="rf-close" onClick={onClose} aria-label="Close Simulation Archive">
              ×
            </button>
          </div>
        </header>

        {/* ── C5-EX-2 / C6-EX-2: Single-Row Live Simulations Running Now Strip ── */}
        {liveRows.length > 0 && (!needle || liveRows.some((r) => r.hay.includes(needle))) && (
          <section class="rf-live-strip" aria-label="Live simulations running now">
            <span class="rf-live-strip-eyebrow">
              <i class="rf-live-dot" aria-hidden="true" />
              Live Now ({liveTotalCount})
            </span>
            <div class="rf-live-strip-items">
              {liveRows
                .filter((row) => !needle || row.hay.includes(needle))
                .slice(0, 3)
                .map((row) => {
                  const sb = resolveSandboxIdentity(row.run);
                  const shortTitle = sb ? sb.modelShort : row.run.modelShort;
                  return (
                    <button
                      key={row.run.id}
                      type="button"
                      class={`rf-live-item${row.run.id === activeSourceId ? " is-active" : ""}`}
                      style={`--lab-color:${row.run.labColor}`}
                      onClick={() => select(row.run)}
                      data-watch-live={row.run.name}
                      title={`Watch ${sb ? sb.modelName : row.run.modelName} (${row.run.name}) streaming live at Day ${row.live.committed}/${row.live.target}`}
                    >
                      <span class="rf-live-item-main">
                        <i class="rf-lab-dot" aria-hidden="true" />
                        <b>{shortTitle}</b>
                        <small>
                          {row.run.agents != null ? `N=${row.run.agents} · ` : ""}D{row.live.committed}/{row.live.target}
                        </small>
                      </span>
                      <span class="rf-live-item-cta">
                        {row.run.id === activeSourceId ? "Live ✓" : "Watch →"}
                      </span>
                    </button>
                  );
                })}
            </div>
            {liveRows.length > 3 && (
              <button
                type="button"
                class="rf-live-all-link"
                onClick={() => patch({ liveOnly: true, lab: "all", tag: "all" })}
              >
                All live →
              </button>
            )}
          </section>
        )}

        {/* ── Above-the-Fold Classic ERiDU Handcrafted L1–L10 Showcase Banner ── */}
        {(!needle ||
          `${CLASSIC_MAXED_CITY_NAME} classic eridu l1 l10 handcrafted metropolis citadel roads carts trams showcase`
            .toLowerCase()
            .includes(needle)) && (
          <section class="rf-classic-showcase" aria-label="Classic ERiDU Handcrafted L1–L10 Showcase">
            <div class={`rf-classic-banner${activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-") ? " is-active" : ""}`}>
              <span class="rf-classic-ribbon" aria-hidden="true" />
              <span class="rf-classic-ico" aria-hidden="true">
                <ClassicTempleIcon size={20} />
              </span>
              <div class="rf-classic-copy">
                <div class="rf-classic-top-row">
                  <span class="rf-maxed-eyebrow">Classic ERiDU Showcase</span>
                  <span class="rf-classic-pill">Handcrafted L1–L10</span>
                </div>
                <h3>{CLASSIC_MAXED_CITY_NAME} · Handcrafted L1–L10 Evolution</h3>
                <p>
                  All 12 Classic ERiDU building roles crafted across 10 levels · Sovereign Citadel L1–L10 · 4 Road Levels · L1–L10 Carts &amp; Steam-Trams · Scrub Day 1 → Day 100
                </p>
              </div>
              <div class="rf-classic-actions">
                <span class="rf-maxed-kbd">Alt+1</span>
                <button
                  type="button"
                  class={`rf-classic-cta${activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-") ? " is-active" : ""}`}
                  onClick={launchClassicMetropolis}
                  data-maxed-city={CLASSIC_MAXED_CITY_ID}
                  aria-current={activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-") ? "true" : undefined}
                >
                  {activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-")
                    ? "Active ✓"
                    : "Open L10 Metropolis →"}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ── C3-EX-3: Curated Strategic Gap Stories Quick-Launch Strip ── */}
        {gapStories.length > 0 && (
          <section class="rf-stories-strip" aria-label="Curated Strategic Gap Stories">
            <div class="rf-stories-head">
              <span class="rf-stories-eyebrow">Strategic Gap Stories</span>
              <small>1-click empirical jump · live recorded runs</small>
            </div>
            <div class="rf-stories-grid">
              {gapStories.map((story) => (
                <button
                  key={story.id}
                  type="button"
                  class={`rf-story-card accent-${story.accent}${activeSourceId === story.run.id ? " is-active" : ""}`}
                  style={`--lab-color:${story.run.labColor}`}
                  onClick={() => launchStory(story)}
                  data-gap-story={story.id}
                  title={`${story.title} — ${story.caption}`}
                >
                  <div class="rf-story-top">
                    <span class="rf-story-eyebrow">{story.eyebrow}</span>
                    <span class="rf-story-metric">{story.metric}</span>
                  </div>
                  <strong class="rf-story-title">{story.title}</strong>
                  <span class="rf-story-foot">
                    <small>{story.caption}</small>
                    <em aria-hidden="true">→</em>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ── Step 1: Provider / Lab ── */}
        <section class="rf-step" aria-label="Step 1: Model provider">
          <span class="rf-step-label">
            <i>1</i>Provider
          </span>
          <div class="rf-chip-row rf-lab-row" role="group" aria-label="Filter by AI Lab">
            <button
              type="button"
              class={`rf-lab-pill${query.lab === "all" && query.tag !== "community" && !query.liveOnly ? " is-on" : ""}`}
              aria-pressed={query.lab === "all" && query.tag !== "community" && !query.liveOnly}
              onClick={() => patch({ lab: "all", liveOnly: false, tag: query.tag === "community" ? "all" : query.tag })}
            >
              <span class="rf-lab-all-ico" aria-hidden="true">
                <img src={resolvePublicUrl("/brand/eridu-sunburst-64.png")} alt="" />
              </span>
              <span>All Labs</span>
              <em>{facets.labAll}</em>
            </button>
            {liveRows.length > 0 && (
              <button
                type="button"
                class={`rf-lab-pill is-live-pill${query.liveOnly ? " is-on" : ""}`}
                style="--lab-color:#e87a4f"
                aria-pressed={Boolean(query.liveOnly)}
                onClick={() => patch({ liveOnly: !query.liveOnly, lab: "all", tag: "all" })}
                title="Show only live in-progress simulations streaming on disk"
              >
                <i class="rf-live-dot" aria-hidden="true" />
                <span>Live Now</span>
                <em>{liveRows.length}</em>
              </button>
            )}
            <button
              type="button"
              class={`rf-lab-pill is-community-pill${query.tag === "community" ? " is-on" : ""}${counts.communityCities === 0 ? " is-empty" : ""}`}
              style="--lab-color:#e2b466"
              aria-pressed={query.tag === "community"}
              onClick={() => patch({ tag: query.tag === "community" ? "all" : "community", lab: "all" })}
              title="Filter verified OpenEridu community skyscraper cities"
            >
              <span class="rf-lab-all-ico" aria-hidden="true">
                <img src={resolvePublicUrl("/brand/eridu-sunburst-64.png")} alt="" />
              </span>
              <span>OpenEridu Cities</span>
              <em>{facets.tag.get("community") ?? counts.communityCities}</em>
            </button>
            {universe.labs.map((lab) => {
              const cnt = facets.lab.get(lab.id) ?? 0;
              const on = query.lab === lab.id;
              return (
                <button
                  type="button"
                  key={lab.id}
                  class={`rf-lab-pill${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                  style={`--lab-color:${lab.color}`}
                  aria-pressed={on}
                  onClick={() => patch({ lab: on ? "all" : lab.id })}
                >
                  <LabLogo src={lab.logo} labId={lab.id} labName={lab.label} size="xs" decorative />
                  <i class="rf-lab-dot" aria-hidden="true" />
                  <span>{lab.label}</span>
                  <em>{cnt}</em>
                </button>
              );
            })}
          </div>
        </section>

        {/* ── Step 2: Scale · Seed · Scenario ── */}
        <section class="rf-step rf-step-2" aria-label="Step 2: Scale, seed and scenario">
          <span class="rf-step-label">
            <i>2</i>Refine
          </span>
          <div class="rf-facet-grid">
            <div class="rf-facet">
              <span class="rf-facet-lbl">Agents</span>
              <div class="rf-chip-row" role="group" aria-label="Filter by agent count">
                <button type="button" class={`rf-chip${query.agents === "all" ? " is-on" : ""}`} aria-pressed={query.agents === "all"} onClick={() => patch({ agents: "all" })}>
                  All N <em>{facets.agentsAll}</em>
                </button>
                {universe.scales.map((n) => {
                  const cnt = facets.agents.get(n) ?? 0;
                  const on = query.agents === n;
                  return (
                    <button
                      type="button"
                      key={n}
                      class={`rf-chip${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                      aria-pressed={on}
                      aria-label={`${n} ${n === 1 ? "agent" : "agents"} (${cnt} runs)`}
                      onClick={() => patch({ agents: on ? "all" : n })}
                    >
                      {n} <em>{cnt}</em>
                    </button>
                  );
                })}
              </div>
            </div>
            {universe.seeds.length > 0 && (
              <div class="rf-facet">
                <span class="rf-facet-lbl">Seed</span>
                <div class="rf-chip-row" role="group" aria-label="Filter by seed">
                  <button type="button" class={`rf-chip${query.seed === "all" ? " is-on" : ""}`} aria-pressed={query.seed === "all"} onClick={() => patch({ seed: "all" })}>
                    All Seeds <em>{facets.seedAll}</em>
                  </button>
                  {universe.seeds.map((s) => {
                    const cnt = facets.seed.get(s) ?? 0;
                    const on = query.seed === s;
                    return (
                      <button
                        type="button"
                        key={s}
                        class={`rf-chip${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                        aria-pressed={on}
                        onClick={() => patch({ seed: on ? "all" : s })}
                      >
                        #{s} <em>{cnt}</em>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div class="rf-facet">
              <span class="rf-facet-lbl">Scenario</span>
              <div class="rf-chip-row" role="group" aria-label="Filter by scenario">
                <button type="button" class={`rf-chip${query.tag === "all" ? " is-on" : ""}`} aria-pressed={query.tag === "all"} onClick={() => patch({ tag: "all" })}>
                  All <em>{facets.tagAll}</em>
                </button>
                {universe.tags.map((t) => {
                  const cnt = facets.tag.get(t) ?? 0;
                  const on = query.tag === t;
                  return (
                    <button
                      type="button"
                      key={t}
                      class={`rf-chip tag-${t}${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                      aria-pressed={on}
                      onClick={() => patch({ tag: on ? "all" : t })}
                    >
                      {funnelTagLabel(t)} <em>{cnt}</em>
                    </button>
                  );
                })}
                <label class="rf-smoke-toggle" title={`${counts.smoke} short smoke tests in the catalog`}>
                  <input
                    type="checkbox"
                    checked={query.hideSmoke}
                    onChange={(e) => patch({ hideSmoke: (e.currentTarget as HTMLInputElement).checked })}
                  />
                  <span>Hide Smoke Tests ({counts.smoke})</span>
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* ── Step 3: Sort · View · Active funnel chips ── */}
        <section class="rf-step rf-step-3" aria-label="Step 3: Sort and view">
          <span class="rf-step-label">
            <i>3</i>Sort
          </span>
          <div class="rf-toolbar">
            <div class="rf-seg" role="group" aria-label="Sort simulations">
              {FUNNEL_SORTS.map((s) => (
                <button type="button" key={s.id} aria-pressed={query.sort === s.id} onClick={() => patch({ sort: s.id })} title={s.title}>
                  {s.label}
                </button>
              ))}
            </div>
            <div class="rf-toolbar-right">
              <span
                class="rf-scale-note"
                title="Score bars use one fixed global log10 scale across the entire archive (they never rescale when filtering)"
              >
                Score bars: global log<sub>10</sub>{" "}scale
              </span>
              <div class="rf-seg rf-view-seg" role="group" aria-label="Result layout">
                <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")} title="Listing cards">
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="rf-ico">
                    <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.2" fill="currentColor" />
                    <rect x="9" y="1.5" width="5.5" height="5.5" rx="1.2" fill="currentColor" />
                    <rect x="1.5" y="9" width="5.5" height="5.5" rx="1.2" fill="currentColor" />
                    <rect x="9" y="9" width="5.5" height="5.5" rx="1.2" fill="currentColor" />
                  </svg>
                  Cards
                </button>
                <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")} title="Compact list">
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="rf-ico">
                    <path d="M2 3.5h12M2 8h12M2 12.5h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                  </svg>
                  Compact List
                </button>
              </div>
            </div>
          </div>
          {activeChips.length > 0 && (
            <div class="rf-active-chips" aria-label="Active filters">
              <FunnelIcon />
              {activeChips.map((c) => (
                <button
                  type="button"
                  key={c.key}
                  class="rf-active-chip"
                  style={c.color ? `--lab-color:${c.color}` : undefined}
                  onClick={c.clear}
                  aria-label={`Remove filter ${c.label}`}
                >
                  {c.color && <i class="rf-lab-dot" aria-hidden="true" />}
                  {c.label}
                  <span aria-hidden="true">×</span>
                </button>
              ))}
              <button type="button" class="rf-reset" onClick={() => resetFunnel(false)}>
                Reset Funnel
              </button>
            </div>
          )}
        </section>

        {/* ── Persistent catalog error banner ── */}
        {catalogError && (
          <div class="rf-catalog-error" role="alert">
            <div>
              <b>Catalog unavailable</b>
              <span>{catalogError}</span>
            </div>
            {onRetryCatalog && (
              <button type="button" class="rf-retry-btn is-strong" onClick={onRetryCatalog}>
                Retry Catalog
              </button>
            )}
          </div>
        )}

        {/* ── Results ── */}
        <div class={`rf-body view-${view}`}>
          {visible.length === 0 ? (
            <div class="rf-empty">
              <FunnelIcon />
              <p>No simulations match the active funnel.</p>
              <button type="button" class="rf-reset" onClick={() => resetFunnel(true)}>
                Reset filters
              </button>
            </div>
          ) : view === "cards" ? (
            <div class="rf-grid">
              {visible.map((row) => {
                const slotIdx = compareIds.indexOf(row.run.id);
                const compareSlot: "A" | "B" | null = slotIdx === 0 ? "A" : slotIdx === 1 ? "B" : null;
                return (
                  <RunListingCard
                    key={row.run.id}
                    row={row}
                    isActive={row.run.id === activeSourceId}
                    compareSlot={compareSlot}
                    barPct={logBarPct(row.run.finalScore, gMin, gMax)}
                    copied={copiedId === row.run.id}
                    onSelect={select}
                    onToggleCompare={toggleCompare}
                    onCopy={copyRunLink}
                  />
                );
              })}
            </div>
          ) : (
            <table class="rf-table">
              <thead>
                <tr>
                  <th>Model &amp; Run</th>
                  <th class="num">N</th>
                  <th>Seed</th>
                  <th>
                    Day 100 Score <small>(global log<sub>10</sub> scale)</small>
                  </th>
                  <th class="num">Per-Agent</th>
                  <th>Day 400 &amp; Regime</th>
                  <th class="act">Share</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const r = row.run;
                  const isActive = r.id === activeSourceId;
                  const barPct = logBarPct(r.finalScore, gMin, gMax);
                  return (
                    <tr
                      key={r.id}
                      data-archive-run={r.name}
                      class={`rf-row${isActive ? " is-active" : ""}${r.isSmoke ? " is-smoke" : ""}`}
                      style={`--lab-color:${r.labColor}`}
                      onClick={() => select(r)}
                    >
                      <td class="col-model">
                        <div class="rf-row-model">
                          <LabLogo src={r.labLogo} labId={r.labId} labName={resolveSandboxIdentity(r)?.labName ?? r.labName} size="sm" />
                          <div class="rf-row-text">
                            <div class="rf-row-top">
                              <button
                                type="button"
                                class="rf-row-btn"
                                aria-label={`Load ${resolveSandboxIdentity(r)?.modelName ?? r.modelName} (${r.name})`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  select(r);
                                }}
                              >
                                {resolveSandboxIdentity(r)?.modelName ?? r.modelName}
                              </button>
                              <RunBadges row={row} isActive={isActive} />
                            </div>
                            <code class="rf-run-id">{r.name}</code>
                          </div>
                        </div>
                      </td>
                      <td class="num">{r.agents ?? "—"}</td>
                      <td>{row.seed ? `#${row.seed}` : "—"}</td>
                      <td>
                        <div class="rf-row-score">
                          <b>{r.finalScore > 0 ? fmtStat(r.finalScore) : "—"}</b>
                          <span class="rf-logbar" aria-hidden="true">
                            {barPct > 0 && <i style={`width:${barPct.toFixed(1)}%`} />}
                          </span>
                        </div>
                      </td>
                      <td class="num">{row.perAgent > 0 ? fmtStat(row.perAgent) : "—"}</td>
                      <td>
                        <div class="rf-row-reg">
                          {row.disp.scoreText ? <b class="rf-d400">{row.disp.scoreText}</b> : null}
                          <span class={`obs-regime-badge rf-regime ${row.disp.badgeCls}`}>{row.disp.badgeLabel}</span>
                        </div>
                      </td>
                      <td class="act">
                        <div class="rf-row-acts">
                          {(() => {
                            const slotIdx = compareIds.indexOf(r.id);
                            const slot: "A" | "B" | null = slotIdx === 0 ? "A" : slotIdx === 1 ? "B" : null;
                            return (
                              <button
                                type="button"
                                class={`rf-compare-btn${slot ? ` is-picked slot-${slot.toLowerCase()}` : ""}`}
                                aria-pressed={slot !== null}
                                onClick={(e) => toggleCompare(e, r.id)}
                                onKeyDown={(e) => e.stopPropagation()}
                                title={slot ? `Remove from Compare slot ${slot}` : "Select for head-to-head Compare A vs B"}
                              >
                                {slot ? `✓ ${slot}` : "+ vs"}
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            class={`rf-copy-btn${copiedId === r.id ? " is-copied" : ""}`}
                            onClick={(e) => {
                              void copyRunLink(e, r);
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                            title="Copy shareable run link"
                          >
                            {copiedId === r.id ? "Copied!" : "Copy"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── C7-RF-1: Sticky Head-to-Head Compare A vs B Tray ── */}
        {compareA && (() => {
          const nameA = resolveSandboxIdentity(compareA.run)?.modelShort ?? compareA.run.modelShort;
          const nameB = compareB ? (resolveSandboxIdentity(compareB.run)?.modelShort ?? compareB.run.modelShort) : "";
          const d100Gap = compareB
            ? formatHeadToHeadGap(compareA.run.finalScore, compareB.run.finalScore, nameA, nameB, "D100")
            : null;
          const d400Gap = compareB
            ? formatHeadToHeadGap(compareA.machineScore, compareB.machineScore, nameA, nameB, "D400")
            : null;
          return (
            <section class="rf-compare-tray" aria-label="Head-to-head run comparison">
              <div class="rf-compare-slots">
                <span class="rf-compare-eyebrow">Compare</span>
                <span class="rf-compare-chip slot-a" style={`--lab-color:${compareA.run.labColor}`}>
                  <i class="rf-compare-slot-tag" aria-hidden="true">A</i>
                  <i class="rf-lab-dot" aria-hidden="true" />
                  <b>{nameA}</b>
                  <small>
                    {compareA.run.agents != null ? `N=${compareA.run.agents} · ` : ""}
                    {compareA.run.finalScore > 0 ? fmtStat(compareA.run.finalScore) : "—"}
                  </small>
                  <button
                    type="button"
                    class="rf-compare-rm"
                    onClick={(e) => toggleCompare(e, compareA.run.id)}
                    aria-label={`Remove ${nameA} from Compare`}
                  >
                    ×
                  </button>
                </span>
                {compareB ? (
                  <button
                    type="button"
                    class="rf-compare-swap"
                    onClick={swapCompare}
                    title="Swap primary 3D city (A) and rival overlay (B)"
                    aria-label="Swap Compare A and B"
                  >
                    ⇄
                  </button>
                ) : (
                  <span class="rf-compare-vs" aria-hidden="true">vs</span>
                )}
                {compareB ? (
                  <span class="rf-compare-chip slot-b" style={`--lab-color:${compareB.run.labColor}`}>
                    <i class="rf-compare-slot-tag" aria-hidden="true">B</i>
                    <i class="rf-lab-dot" aria-hidden="true" />
                    <b>{nameB}</b>
                    <small>
                      {compareB.run.agents != null ? `N=${compareB.run.agents} · ` : ""}
                      {compareB.run.finalScore > 0 ? fmtStat(compareB.run.finalScore) : "—"}
                    </small>
                    <button
                      type="button"
                      class="rf-compare-rm"
                      onClick={(e) => toggleCompare(e, compareB.run.id)}
                      aria-label={`Remove ${nameB} from Compare`}
                    >
                      ×
                    </button>
                  </span>
                ) : (
                  <span class="rf-compare-placeholder">Pick a 2nd run (+ vs) to compare…</span>
                )}
                {(d100Gap || d400Gap) && (
                  <span class="rf-compare-gaps">
                    {d100Gap && <span class="rf-compare-gap-pill">{d100Gap}</span>}
                    {d400Gap && <span class="rf-compare-gap-pill is-d400">{d400Gap}</span>}
                  </span>
                )}
              </div>
              <div class="rf-compare-actions">
                <button type="button" class="rf-compare-clear" onClick={clearCompare}>
                  Clear
                </button>
                <button
                  type="button"
                  class="rf-compare-launch"
                  disabled={!compareB}
                  data-compare-launch="true"
                  onClick={launchCompare}
                >
                  Launch A vs B in 3D + Production →
                </button>
              </div>
            </section>
          );
        })()}

        {/* ── OpenEridu Coupled-App Quick-Guide Bar (C6-EX-2) ── */}
        <div class={`rf-submit-bar${submitGuideOpen ? " is-open" : ""}`}>
          <div class="rf-submit-summary">
            <span class="rf-submit-kicker">OpenEridu</span>
            <span class="rf-submit-copy">
              Launch an instant bot sandbox or frontier-model swarm, author Classic ERiDU landmarks or policies, and publish a verified permalink via GitHub PR.
            </span>
            <button
              type="button"
              class={`rf-submit-toggle${submitGuideOpen ? " is-on" : ""}`}
              aria-expanded={submitGuideOpen}
              onClick={() => setSubmitGuideOpen((v) => !v)}
            >
              <span>Submit Your City (PR)</span>
              <span class="rf-caret" aria-hidden="true">{submitGuideOpen ? "▾" : "▴"}</span>
            </button>
          </div>
          {submitGuideOpen && (
            <div class="rf-submit-guide">
              <ol class="rf-submit-steps">
                <li>
                  <b>1. Generate</b>
                  <code>python -m openeridu.cli run --slug my-city --days 160 --agents 12 --mode reference</code>
                </li>
                <li>
                  <b>2. Verify</b>
                  <code>python tools/verify_submission.py submissions/my-city</code>
                </li>
                <li>
                  <b>3. Commit &amp; Open PR</b>
                  <code>git checkout -b city/my-city &amp;&amp; git add submissions/my-city &amp;&amp; git commit -m "Add my-city" &amp;&amp; gh pr create</code>
                </li>
              </ol>
              <div class="rf-submit-actions">
                <button
                  type="button"
                  class={`rf-copy-btn${copiedCmd ? " is-copied" : ""}`}
                  onClick={async () => {
                    const cmd = [
                      "python -m openeridu.cli run --slug my-city --days 160 --agents 12 --mode reference",
                      "python tools/verify_submission.py submissions/my-city",
                      'git checkout -b city/my-city && git add submissions/my-city && git commit -m "Add my-city" && gh pr create',
                    ].join(" && ");
                    try {
                      await navigator.clipboard.writeText(cmd);
                      setCopiedCmd(true);
                      window.setTimeout(() => setCopiedCmd(false), 1600);
                    } catch {
                      /* clipboard unavailable */
                    }
                  }}
                >
                  {copiedCmd ? "Commands Copied!" : "Copy CLI Commands"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function formatModSpecsSummary(
  customMods?: readonly string[],
  modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>,
): string {
  if (modSpecs && Object.keys(modSpecs).length > 0) {
    return Object.entries(modSpecs)
      .map(([id, spec]) => {
        if (spec?.summary) return `${id}: ${spec.summary}`;
        const parts: string[] = [];
        if (typeof spec?.growthFactor === "number" && spec.growthFactor !== 1) parts.push(`growth ×${spec.growthFactor.toFixed(2)}`);
        if (typeof spec?.towerValueFactor === "number" && spec.towerValueFactor !== 1) parts.push(`landmark ×${spec.towerValueFactor.toFixed(2)}`);
        if (typeof spec?.act2UpkeepFactor === "number" && spec.act2UpkeepFactor !== 1) parts.push(`Act II upkeep ×${spec.act2UpkeepFactor.toFixed(2)}`);
        return parts.length > 0 ? `${id} (${parts.join(", ")})` : id;
      })
      .join(" · ");
  }
  return customMods?.length ? customMods.join(", ") : "";
}

function RunBadges({ row, isActive }: { row: FunnelRow; isActive: boolean }) {
  const r = row.run;
  const rExt = r as EnrichedRunOption & {
    modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
  };
  const isComm = Boolean(r.isCommunityCity || r.id.startsWith("cities/"));
  const showTag = !isComm && row.tag !== "castle" && row.tag !== "smoke";
  const modDetail = formatModSpecsSummary(r.customMods, rExt.modSpecs);
  return (
    <span class="rf-badges">
      {row.live.isLive && (
        <span
          class="rf-badge is-live"
          data-live-badge="true"
          title={`Streaming live on disk · Day ${row.live.committed} of ${row.live.target} committed`}
        >
          <i class="rf-live-dot" aria-hidden="true" />
          LIVE · D{row.live.committed}/{row.live.target}
        </span>
      )}
      {isActive && <span class="rf-badge is-active">ACTIVE</span>}
      {isComm && (
        r.verifiedStatus === "self_reported" ? (
          <span
            class="rf-badge is-self-reported"
            data-verified-badge="self_reported"
            style="background:rgba(217,119,6,0.18);border:1px solid rgba(245,158,11,0.48);color:#fcd34d;"
            title="Integrity & ArchCode recompiled; live LLM run not replayed"
          >
            ◇ Self-Reported (LLM)
          </span>
        ) : r.verifiedStatus === "verified_custom_mod" ? (
          <span
            class="rf-badge is-mod"
            data-verified-badge="custom_mod"
            title={modDetail ? `Replayed with declared custom mods & rules hash — ${modDetail}` : "Replayed with declared mods & rules hash"}
          >
            ✓ Verified Custom Mod
          </span>
        ) : (
          <span
            class="rf-badge is-verified"
            data-verified-badge="vanilla"
            title="Full deterministic replay verified against vanilla OpenEridu physics, compute conservation & SHA-256 checksums"
          >
            ✓ Verified Vanilla
          </span>
        )
      )}
      {isCorpusOnlyRun(r) && (
        <span
          class="rf-badge is-corpus"
          data-corpus-badge="true"
          title="Benchmark metrics hydrated from tracked docs/eridu-v11-corpus.json (download local runs/ for 3D replay)"
        >
          Corpus
        </span>
      )}
      {r.isSmoke && <span class="rf-badge is-smoke">Smoke</span>}
      {showTag && <span class={`rf-badge is-tag tag-${row.tag}`}>{funnelTagLabel(row.tag)}</span>}
    </span>
  );
}

function RunListingCard({
  row,
  isActive,
  compareSlot,
  barPct,
  copied,
  onSelect,
  onToggleCompare,
  onCopy,
}: {
  row: FunnelRow;
  isActive: boolean;
  compareSlot: "A" | "B" | null;
  barPct: number;
  copied: boolean;
  onSelect: (run: EnrichedRunOption) => void;
  onToggleCompare: (e: Event, runId: string) => void;
  onCopy: (e: Event, run: EnrichedRunOption) => Promise<void>;
}) {
  const r = row.run;
  const d = row.disp;
  const isRefRun = isReferenceSwarmRun(r);
  const extRun = r as EnrichedRunOption & { totalTowers?: number; adoptionRate?: number };
  const totalTowers = extRun.totalTowers;
  const adoptionPct =
    typeof extRun.adoptionRate === "number" && Number.isFinite(extRun.adoptionRate)
      ? Math.round(extRun.adoptionRate * 100)
      : totalTowers != null && r.uniqueBlueprints != null && totalTowers > 0 && totalTowers >= r.uniqueBlueprints
        ? Math.round(((totalTowers - r.uniqueBlueprints) / totalTowers) * 100)
        : null;
  const mult =
    row.machineScore != null && !d.catalogMismatch && r.finalScore > 0 ? row.machineScore / r.finalScore : null;
  const machineDay = d.hasContinuation && !d.loadFailed && d.lastDay != null ? d.lastDay : d.targetDay;
  const machineNote = d.loadFailed
    ? d.unavailableKind === "missing"
      ? "Continuation missing (HTTP 404)"
      : "Continuation unavailable (load failed)"
    : !d.hasContinuation
      ? "No machine continuation recorded"
      : !d.isValid
        ? "Continuation invalid · score withheld"
        : d.catalogMismatch
          ? "Catalog mismatch · validated value shown"
          : isRefRun
            ? "Reference Policy Engine · 0 LLM calls"
            : "0 LLM calls · compiled policies only";

  const isComm = Boolean(r.isCommunityCity || r.id.startsWith("cities/"));
  const sandboxId = resolveSandboxIdentity(r);
  const cardModelTitle = sandboxId ? sandboxId.modelName : isComm ? r.displayTitle || r.modelName : r.modelName;
  const cardLabEyebrow = sandboxId
    ? sandboxId.labName
    : isComm
      ? `${r.submissionAuthor ?? "Community"} · ${isRefRun ? "Reference" : "LLM"}`
      : r.labName;
  const scoreDay = r.days && r.days > 0 ? r.days : 100;

  return (
    <article
      data-archive-run={r.name}
      data-community-city={isComm ? (r.communitySlug ?? r.name) : undefined}
      data-live-run={row.live.isLive ? "true" : undefined}
      class={`rf-card${isActive ? " is-active" : ""}${compareSlot ? ` is-compare-picked slot-${compareSlot.toLowerCase()}` : ""}${row.live.isLive ? " is-live" : ""}${r.isSmoke ? " is-smoke" : ""}${isComm ? " is-community" : ""}`}
      style={`--lab-color:${r.labColor}`}
      aria-label={`${cardModelTitle} · ${r.name}`}
      aria-current={isActive ? "true" : undefined}
      onClick={() => onSelect(r)}
    >
      <span class="rf-card-ribbon" aria-hidden="true" />
      <header class="rf-card-head">
        <LabLogo src={r.labLogo} labId={r.labId} labName={cardLabEyebrow} size="lg" />
        <div class="rf-card-titles">
          <span class="rf-card-eyebrow">
            <i class="rf-lab-dot" aria-hidden="true" />
            {cardLabEyebrow}
          </span>
          <h3 class="rf-card-model">
            <button
              type="button"
              class="rf-card-model-btn"
              aria-label={`Load ${cardModelTitle} (${r.name})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(r);
              }}
            >
              {cardModelTitle}
            </button>
          </h3>
          {isComm && r.submissionTagline && <small class="rf-card-tagline">{r.submissionTagline}</small>}
        </div>
        <RunBadges row={row} isActive={isActive} />
      </header>

      <div class="rf-spec-row">
        <span class="rf-spec">
          <b>{r.agents ?? "?"}</b> {r.agents === 1 ? "Agent" : "Agents"}
        </span>
        {isComm && r.highestTier != null && (
          <span class="rf-spec is-tier" title="Highest architectural skyscraper tier constructed">
            Tier <b>{r.highestTier}</b>
          </span>
        )}
        {isComm && r.uniqueBlueprints != null && (
          <span class="rf-spec is-skyscrapers" title="Unique building style combinations originated by agents">
            <b>{r.uniqueBlueprints}</b> {r.uniqueBlueprints === 1 ? "Style" : "Styles"}
          </span>
        )}
        {isComm && totalTowers != null && (
          <span class="rf-spec is-skyscrapers" title="Total modular landmarks constructed across the skyline">
            <b>{totalTowers}</b> {totalTowers === 1 ? "Landmark" : "Landmarks"}
          </span>
        )}
        {isComm && adoptionPct != null && adoptionPct > 0 && (
          <span
            class="rf-spec is-tier"
            title="Share of modular buildings adopting a peer's existing style combination (-15% resource discount)"
          >
            <b>{adoptionPct}%</b> Adopted
          </span>
        )}
        {isComm && r.finalScore > 0 && (
          <span
            class="rf-spec is-tier"
            title={`Strict score-gated building height ceiling at ${fmtStat(r.finalScore)} city score (10k→14m · 1M→54m · 1B→182m · 5B+→260m)`}
          >
            Cap <b>{scoreHeightCapMeters(r.finalScore).toFixed(0)}m</b>
          </span>
        )}
        {isComm && r.cityThemeName && (
          <span class="rf-spec is-theme" title="Validated declarative city palette">
            {r.cityThemeName}
          </span>
        )}
        {isComm && r.verifiedStatus === "verified_custom_mod" && (() => {
          const rExt = r as EnrichedRunOption & {
            modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
          };
          const detail = formatModSpecsSummary(r.customMods, rExt.modSpecs);
          if (!detail) return null;
          return (
            <span class="rf-spec" title={detail}>
              Mods: <b>{r.customMods?.length ?? Object.keys(rExt.modSpecs ?? {}).length}</b>
            </span>
          );
        })()}
        {!isComm && (row.seed ? (
          <span class="rf-spec">
            Seed <b>#{row.seed}</b>
          </span>
        ) : r.kind === "synthetic" ? (
          <span class="rf-spec">Scale Benchmark</span>
        ) : null)}
        <code class="rf-run-id" title={r.id}>
          {r.name}
        </code>
      </div>

      {row.live.isLive && (
        <div class="rf-card-live-meter" aria-label={`Live progress: Day ${row.live.committed} of ${row.live.target}`}>
          <div class="rf-card-live-meta">
            <span>Streaming live · Day {row.live.committed} / {row.live.target}</span>
            <b>{Math.round(row.live.pct)}%</b>
          </div>
          <span class="rf-card-live-track" aria-hidden="true">
            <i style={`width:${row.live.pct.toFixed(1)}%`} />
          </span>
        </div>
      )}

      <div class="rf-score-panel">
        <div class="rf-score-main">
          <small>Day {scoreDay} Score</small>
          <b>{r.finalScore > 0 ? fmtStat(r.finalScore) : "—"}</b>
        </div>
        <div class="rf-score-per">
          <small>Per Agent</small>
          <b>{row.perAgent > 0 ? fmtStat(row.perAgent) : "—"}</b>
        </div>
        <span class="rf-logbar is-hero" title="Global log10 scale across the whole archive" aria-hidden="true">
          {barPct > 0 && <i style={`width:${barPct.toFixed(1)}%`} />}
        </span>
      </div>

      <div class={`rf-machine-strip${d.loadFailed || (d.hasContinuation && !d.isValid) ? " is-warn" : ""}${!d.hasContinuation ? " is-none" : ""}`}>
        <div class="rf-machine-main">
          <small>Day {machineDay} Machine</small>
          <b class="rf-d400">{d.scoreText || "—"}</b>
          {mult != null && <em class="rf-mult">{mult >= 10 ? Math.round(mult) : mult.toFixed(1)}×</em>}
        </div>
        <span class={`obs-regime-badge rf-regime ${d.badgeCls}`}>{d.badgeLabel}</span>
        <small class="rf-machine-note">{machineNote}</small>
      </div>

      <footer class="rf-card-foot">
        <div class="rf-card-foot-left">
          <button
            type="button"
            class={`rf-compare-btn${compareSlot ? ` is-picked slot-${compareSlot.toLowerCase()}` : ""}`}
            aria-pressed={compareSlot !== null}
            onClick={(e) => onToggleCompare(e, r.id)}
            onKeyDown={(e) => e.stopPropagation()}
            data-compare-toggle={r.name}
            title={compareSlot ? `Remove from Compare slot ${compareSlot}` : "Select for head-to-head Compare A vs B"}
          >
            {compareSlot ? `✓ ${compareSlot}` : "+ vs"}
          </button>
          <button
            type="button"
            class={`rf-copy-btn${copied ? " is-copied" : ""}`}
            onClick={(e) => {
              void onCopy(e, r);
            }}
            onKeyDown={(e) => e.stopPropagation()}
            title="Copy shareable run link"
          >
            {copied ? "Copied!" : "Copy Link"}
          </button>
        </div>
        <button
          type="button"
          class="rf-cta"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(r);
          }}
          aria-label={`Inspect city for ${r.modelName} (${r.name})`}
        >
          {isActive ? "Return to City →" : "Inspect City →"}
        </button>
      </footer>
    </article>
  );
}
