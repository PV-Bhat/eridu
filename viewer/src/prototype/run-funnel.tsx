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
import type { AgentColorIdentity } from "./avatar-mannequin";
import { isCorpusOnlyRun, resolvePublicUrl } from "./run-adapter";
import { RIVAL_ALL_LABS_ID } from "./timeline-deck";
import { Button, Separator, TabsList, TabsTrigger } from "./ui/primitives";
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

export const TAG_LABELS: Record<string, string> = {
  community: "Open Eridu Cities",
  castle: "Castle",
  solo: "Solo",
  prompt: "Prompt Experiments",
  benchmark: "Benchmark",
  guild: "Guild",
  thrift: "Thrift",
  smoke: "Smoke",
};
export const TAG_ORDER = ["community", "castle", "solo", "prompt", "guild", "thrift", "benchmark", "smoke"];

export function funnelTagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? tag.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Global log10 bar width [4..100%] across the WHOLE catalog (never rescales when the funnel narrows). */
export function logBarPct(score: number, minScore: number, maxScore: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  const lo = Math.log10(Math.max(10, minScore));
  const hi = Math.log10(Math.max(Math.max(10, minScore) * 10, maxScore));
  const cur = Math.log10(Math.max(10, score));
  const t = hi > lo ? (cur - lo) / (hi - lo) : 1;
  return Math.max(4, Math.min(100, t * 100));
}

export function defaultRunLink(runName: string): string {
  const sp = new URLSearchParams();
  if (runName && runName !== "auto") sp.set("run", runName);
  const qs = sp.toString();
  const base = `${location.origin}${location.pathname}`;
  return qs ? `${base}?${qs}` : base;
}

/** Accessible focus trap + Escape + focus return (mirrors index.tsx `useModalFocusTrap`). */
export function useFunnelFocusTrap(containerRef: RefBox<HTMLElement>, active: boolean, onClose?: () => void) {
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
export function LabLogo({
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

export function OpenEriduSunMark({
  width = 16,
  height = 15,
  className = "rf-nm-brand-mark",
}: {
  width?: number;
  height?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="420 120 172 158"
      width={width}
      height={height}
      fill="currentColor"
      aria-hidden="true"
      class={className}
    >
      <circle cx="505.14" cy="207.86" r="39.82" />
      <path d="M480.5 194L476.5 207H465.1L461 201.6L449 195.7L428.9 188L432 187.3L456 191H465L472 186.6L480.5 192Z" />
      <path d="M460 156.1L479 171.2L485 173L491 170.7L495.5 181L481 192.5L471.7 186L472.5 179L466 167Z" />
      <path d="M505 126.4L508.6 155L511.6 166L519.4 171L516 180.5H494.5L491.5 171L498.2 167L502 153L504 132Z" />
      <path d="M550.6 157L541.8 171L537.2 183L539.1 187L530 192.5L515.5 181L520 171L527 173L536 168Z" />
      <path d="M581.5 188L553 199.5L545.8 205L544.6 214.5H533.5V202L529.5 193L539 187.6L544 190.8H553L581.5 187.6Z" />
      <rect x="476" y="263" width="59" height="12" rx="1" />
    </svg>
  );
}

export function FunnelIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" class="rf-ico">
      <path d="M2 3h12l-4.6 5.4V13l-2.8 1.2V8.4L2 3z" fill="currentColor" />
    </svg>
  );
}

export function SearchIcon() {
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
  const isMachine = /^StewardMachine-n\d+-s-?\d+$/i.test(run.name);
  const modelName = isMachine ? "StewardMachine" : isBuilder ? "Builder Bot Sandbox" : "Steward Bot Sandbox";
  const modelShort = isMachine ? "StewardMachine" : isBuilder ? "Builder Bot" : "Steward Bot";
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
  onOpenCamera?: () => void;
  onOpenDisplay?:()=>void;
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
  /** C5-EX-2 / C5-AP-5: Number of active live runs on disk (shows quiet static Live (N) trigger). */
  activeLiveCount?: number;
  /** Optional quick trigger to open New Run Studio (`C5-AP-5`). */
  onOpenNewRun?: () => void;
  /** North Marginalia Tools menu callbacks (all optional for full backwards compatibility). */
  onOpenCityCraft?: () => void;
  cityCraftLevel?: number | null;
  onOpenStudio?: () => void;
  studioCount?: number;
  onOpenShare?: () => void;
  onEnterPhotoMode?: () => void;
  onToggleSplitCompare?: () => void;
  splitCompareActive?: boolean;
  onTriggerSkyline?: () => void;
  hasSkyscrapers?: boolean;
  onToggleLiveDock?: () => void;
  liveDockOpen?: boolean;
  /** Optional soundscape toggle state (muted by default). */
  audioEnabled?: boolean;
  onToggleAudio?: () => void;
  /** Optional active Camera Director mode badge / trigger. */
  cameraModeLabel?: string | null;
  onOpenCameraDirector?: () => void;
  class?: string;
}

/** Crisp 12px chevron for North Marginalia menus and collapsible bars. */
export function ChevronDownIcon({ open = false }: { open?: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
      class={`rf-ico rf-chevron${open ? " is-open" : ""}`}
    >
      <path d="M2.5 4.25L6 7.75L9.5 4.25" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

/** Monochrome 14px Sun / Moon line icon for Archival Parchment ↔ Nocturnal Folio switch. */
function ThemeIcon({ isDark }: { isDark: boolean }) {
  if (isDark) {
    return (
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
        <circle cx="8" cy="8" r="3.1" fill="none" stroke="currentColor" stroke-width="1.4" />
        <path
          d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1"
          stroke="currentColor"
          stroke-width="1.35"
          stroke-linecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
      <path
        d="M12.7 10.1A5.2 5.2 0 0 1 5.9 3.3a5.4 5.4 0 1 0 6.8 6.8Z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
    </svg>
  );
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

export function isReferenceSwarmRun(run: EnrichedRunOption | null | undefined): boolean {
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
    onOpenRunSpec,
    runSpecOpen = false,
    onOpenEconomy,
    economyOpen = false,
    theme,
    onToggleTheme,
    levelPreviewOverride = null,
    hubOpen = false,
    isLiveRun: isLiveRunProp,
    liveCommittedDays,
    liveTargetDays,
    activeLiveCount = 0,
    onOpenNewRun,
    onOpenCityCraft,
    cityCraftLevel = null,
    onOpenStudio,
    studioCount = 0,
    onOpenShare,
    onEnterPhotoMode,
    onToggleSplitCompare,
    splitCompareActive = false,
    onTriggerSkyline,
    hasSkyscrapers = true,
    onToggleLiveDock,
    liveDockOpen = false,
    audioEnabled,
    onToggleAudio,
    cameraModeLabel = null,
    onOpenCameraDirector,
  } = props;

  const [toolsOpen, setToolsOpen] = useState<boolean>(props.defaultToolsOpen ?? false);
  const toolsWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (props.searchQuery && props.searchQuery.trim()) setToolsOpen(true);
  }, [props.searchQuery]);

  // Dismiss Tools popover on outside click or Escape key.
  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const root = toolsWrapRef.current;
      if (root && !root.contains(e.target as Node)) setToolsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [toolsOpen]);

  const isAct2 = effectiveAfterlifeDay != null;
  const era = isAct2 ? "machine" : "swarm";
  const readout = machineReadout(machineDisplay);
  const telemetryOk = afterlifeTelemetryValid ?? machineDisplay?.status === "ok";
  const safeTotal = Math.max(1, totalDays || 100);
  const shownDay = isAct2 ? effectiveAfterlifeDay! : Math.min(Math.max(0, Math.round(day)), safeTotal);

  const liveMeta = getLiveRunMeta(activeRun);
  const sandboxId = resolveSandboxIdentity(activeRun);
  const isBotSandbox = Boolean(sandboxId);
  const isLiveStreaming = !isAct2 && (isLiveRunProp ?? liveMeta.isLive);
  const isRefRun = !isBotSandbox && isReferenceSwarmRun(activeRun);
  const isCommActive = Boolean(activeRun && (activeRun.isCommunityCity || activeRun.id.startsWith("cities/")));
  const isClassicMaxShowcase = Boolean(
    activeRun && (activeRun.id === CLASSIC_MAXED_CITY_ID || activeRun.id.startsWith("synthetic:max-")),
  );

  const eraRegimeCode: "0 LLM" | "BOT" | "SIM" | "LLM" = isAct2
    ? "0 LLM"
    : isBotSandbox
      ? "BOT"
      : isClassicMaxShowcase || isRefRun
        ? "SIM"
        : "LLM";

  const liveCommittedShow = Math.max(1, Math.round(liveCommittedDays ?? liveMeta.committed));
  const liveTargetShow = Math.max(liveCommittedShow, Math.round(liveTargetDays ?? Math.max(safeTotal, liveMeta.target)));

  const runDisplayName = runLoadError
    ? runLoadError
    : isClassicMaxShowcase
      ? CLASSIC_MAXED_CITY_NAME
      : sandboxId
        ? sandboxId.modelName
        : isCommActive
          ? (activeRun?.displayTitle || activeRun?.modelName || "Choose a run")
          : (activeRun?.modelName ?? "Choose a run");

  const runScaleTag = runLoadError
    ? null
    : levelPreviewOverride != null
      ? `L${levelPreviewOverride} Preview`
      : isClassicMaxShowcase
        ? `N=${activeRun?.agents ?? agentCount ?? 12}`
        : activeRun?.agents != null
          ? `N=${activeRun.agents}`
          : agentCount > 0
            ? `N=${agentCount}`
            : null;

  const runLabColor = isClassicMaxShowcase ? "#846123" : (activeRun?.labColor ?? "#994226");

  const scoreText = isAct2
    ? readout.score
    : act1Score != null && Number.isFinite(act1Score)
      ? fmtStat(act1Score)
      : "—";

  const scoreMultText = isAct2 && readout.status === "ok" && readout.mult && readout.mult !== "—" ? readout.mult : null;

  const scoreTooltip = isAct2
    ? readout.status === "ok"
      ? `Day ${shownDay} / ${protocolTargetDay} · ${telemetryOk ? "Running on code alone · Autonomous Era" : "Autonomous Era"} · Score ${readout.score} (${readout.mult} since the minds went quiet) · ${readout.gain}`
      : `Day ${shownDay} / ${protocolTargetDay} · ${readout.note ?? "Continuation unavailable"}`
    : `Day ${shownDay} / ${safeTotal} · ${
        isBotSandbox
          ? "Scripted Bot Sandbox (no model calls)"
          : isRefRun
            ? "Reference Policy Simulation"
            : "Minds Active"
      } · Score ${scoreText}`;

  const runActionAndClose = (fn?: () => void) => {
    setToolsOpen(false);
    fn?.();
  };

  const isDarkTheme = theme === "dark";
  const toolsMenuId = "rf-tools-popover";
  const hasSecondaryActions = Boolean(onEnterPhotoMode || onOpenShare || onOpenRunSpec);

  return (
    <nav
      class={`rf-topnav ui-atlas-surface era-${era}${hubOpen ? " is-hub" : ""}${props.class ? ` ${props.class}` : ""}`}
      aria-label="Observatory navigation"
      data-era={era}
      data-theme={theme}
    >
      {/* ── LEFT GROUP: ERiDU Imprint, Active Run Identity & Single Canonical Score ── */}
      <div class="rf-nm-left">
        <button
          type="button"
          class="rf-nm-brand"
          data-brand-slot="topbar"
          onClick={onOpenRunSelector}
          onMouseEnter={prefetchRunSelectorModal}
          onFocus={prefetchRunSelectorModal}
          title="Project ERiDU v12 — Open Eridu Civilization Observatory (browse runs · R)"
          aria-label="Project ERiDU v12"
        >
          <svg
            viewBox="420 120 172 158"
            width="16"
            height="15"
            fill="currentColor"
            aria-hidden="true"
            class="rf-nm-brand-mark"
          >
            <circle cx="505.14" cy="207.86" r="39.82" />
            <path d="M480.5 194L476.5 207H465.1L461 201.6L449 195.7L428.9 188L432 187.3L456 191H465L472 186.6L480.5 192Z" />
            <path d="M460 156.1L479 171.2L485 173L491 170.7L495.5 181L481 192.5L471.7 186L472.5 179L466 167Z" />
            <path d="M505 126.4L508.6 155L511.6 166L519.4 171L516 180.5H494.5L491.5 171L498.2 167L502 153L504 132Z" />
            <path d="M550.6 157L541.8 171L537.2 183L539.1 187L530 192.5L515.5 181L520 171L527 173L536 168Z" />
            <path d="M581.5 188L553 199.5L545.8 205L544.6 214.5H533.5V202L529.5 193L539 187.6L544 190.8H553L581 187.6Z" />
            <rect x="476" y="263" width="59" height="12" rx="1" />
          </svg>
          <span class="rf-nm-brand-word">
            <span class="rf-nm-brand-project">project</span>
            <span class="rf-nm-brand-eridu">ERiDU</span>
          </span>
          <span class="rf-nm-brand-ver">v12</span>
        </button>

        <Separator orientation="vertical" className="rf-nm-sep rf-nm-brand-sep" />

        <button
          type="button"
          class={`rf-nm-run${runLoadError ? " has-error" : ""}`}
          style={`--lab-color:${runLabColor}`}
          onClick={onOpenRunSelector}
          onMouseEnter={prefetchRunSelectorModal}
          onFocus={prefetchRunSelectorModal}
          aria-haspopup="dialog"
          aria-expanded={runSelectorOpen}
          title="Browse simulation runs (R)"
          data-active-run={activeRun?.name ?? undefined}
        >
          {isClassicMaxShowcase ? (
            <span class="rf-logo rf-logo-xs" style="--lab-color:#846123;color:var(--accent-brass)" aria-hidden="true">
              <ClassicTempleIcon size={13} />
            </span>
          ) : activeRun?.labLogo ? (
            <LabLogo
              src={activeRun.labLogo}
              labId={activeRun?.labId}
              labName={activeRun?.labName ?? "ERiDU"}
              size="xs"
              decorative
            />
          ) : (
            <span class="rf-logo rf-logo-xs" style="color:var(--logo-ink)" aria-hidden="true">
              <OpenEriduSunMark width={14} height={13} />
            </span>
          )}
          <span class="rf-nm-run-name">{runDisplayName}</span>
          {runScaleTag && <span class="rf-nm-run-scale">{runScaleTag}</span>}
          <ChevronDownIcon open={runSelectorOpen} />
        </button>

        <Separator orientation="vertical" className="rf-nm-sep" />

        <div
          class={`rf-nm-score${levelPreviewOverride != null ? " is-preview-dim" : ""}`}
          role="status"
          aria-live="polite"
          title={scoreTooltip}
          data-regime-pill={eraRegimeCode}
          data-machine-status={isAct2 ? readout.status : undefined}
        >
          <span class="rf-nm-score-lbl">Score</span>
          <span class="rf-nm-score-val">{scoreText}</span>
          {scoreMultText && <span class="rf-nm-score-mult">{scoreMultText}</span>}
          {isAct2 && readout.status === "ok" && (
            <span
              class="rf-nm-act2-tag"
              title="Autonomous Era: Day 100 city layout stays fixed while written programs keep running on code alone. Switch to Score view to see wealth spires rise."
            >
              D{safeTotal} layout · code alone
            </span>
          )}
          {isAct2 && readout.note && readout.status !== "ok" && (
            <span class={`rf-nm-score-note st-${readout.status}`}>
              {readout.note}
              {readout.status === "error" && onRetryAfterlife && (
                <button type="button" class="rf-retry-btn" onClick={onRetryAfterlife}>
                  Retry
                </button>
              )}
            </span>
          )}
          {isLiveStreaming && (
            <span class="rf-nm-live-tag" data-live-indicator="topnav">
              <i class="rf-live-mark" aria-hidden="true" />
              Live D{liveCommittedShow}/{liveTargetShow}
            </span>
          )}
        </div>

        {activeLiveCount > 0 && !isAct2 && (
          <>
            <Separator orientation="vertical" className="rf-nm-sep" />
            <Button
              variant="ghost"
              size="sm"
              class={`rf-nm-live-btn${liveDockOpen ? " is-active" : ""}`}
              aria-pressed={onToggleLiveDock ? liveDockOpen : undefined}
              title={`${activeLiveCount} live ${activeLiveCount === 1 ? "simulation" : "simulations"} running`}
              onClick={() => {
                if (onToggleLiveDock) onToggleLiveDock();
                else if (onOpenNewRun) onOpenNewRun();
                else onOpenRunSelector();
              }}
            >
              <i class="rf-live-mark" aria-hidden="true" />
              <span>Live ({activeLiveCount})</span>
            </Button>
          </>
        )}
      </div>

      <div class="rf-nm-right">
        {onOpenCameraDirector && (
          <Button
            variant="ghost"
            size="sm"
            class="rf-nm-director-btn"
            onClick={onOpenCameraDirector}
            title="Open Camera Director (T)"
            aria-label={cameraModeLabel ? `Camera Director: ${cameraModeLabel}` : "Open Camera Director"}
          >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" class="rf-ico">
              <rect x="1.8" y="4.2" width="8.6" height="7.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.35" />
              <path d="M10.4 6.8L14.2 4.6v6.8l-3.8-2.2z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
            </svg>
            {cameraModeLabel && <span class="rf-nm-director-lbl">{cameraModeLabel}</span>}
          </Button>
        )}

        <Button
          variant="outline"
          size="sm"
          class={`rf-nm-branches-btn${runSelectorOpen ? " is-open" : ""}`}
          aria-haspopup="dialog"
          aria-expanded={runSelectorOpen}
          onClick={onOpenRunSelector}
          onMouseEnter={prefetchRunSelectorModal}
          onFocus={prefetchRunSelectorModal}
          title="Browse timeline branches & campaigns (B / R)"
        >
          <span>Branches</span>
          <kbd class="rf-nm-kbd" aria-hidden="true">B</kbd>
        </Button>

        {onToggleAudio && (
          <Button
            variant="ghost"
            size="icon-sm"
            class={`rf-nm-audio-btn${audioEnabled ? " is-on" : ""}`}
            onClick={onToggleAudio}
            aria-pressed={Boolean(audioEnabled)}
            aria-label={audioEnabled ? "Mute observatory soundscape (M)" : "Enable observatory soundscape (M)"}
            title={audioEnabled ? "Soundscape On (M)" : "Soundscape Muted (M)"}
          >
            {audioEnabled ? (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
                <path d="M2.5 6h2.8L9 3v10L5.3 10H2.5z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
                <path d="M11.3 5.5a3.5 3.5 0 0 1 0 5M13 3.7a6 6 0 0 1 0 8.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="rf-ico">
                <path d="M2.5 6h2.8L9 3v10L5.3 10H2.5z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
                <path d="M11.5 6l3 4m0-4l-3 4" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
              </svg>
            )}
          </Button>
        )}

        <div class="rf-tools-wrap" ref={toolsWrapRef}>
          <Button
            variant="outline"
            size="sm"
            class={`rf-nm-tools-btn${toolsOpen ? " is-open" : ""}`}
            aria-expanded={toolsOpen}
            aria-haspopup="menu"
            aria-controls={toolsMenuId}
            onClick={() => setToolsOpen((v) => !v)}
          >
            <span>Tools</span>
            <ChevronDownIcon open={toolsOpen} />
          </Button>

          {toolsOpen && (
            <div class="rf-tools-popover" id={toolsMenuId} role="menu" aria-label="Observatory tools">
              <div class="rf-tools-section">
                <div class="rf-tools-heading">Observatory Tools</div>
                {props.onOpenDisplay && <button type="button" class="rf-tools-item" role="menuitem"
                  onClick={()=>runActionAndClose(props.onOpenDisplay!)}>
                  <span>Display settings</span>
                </button>}
                {props.onOpenCamera && <button type="button" class="rf-tools-item" role="menuitem"
                  onClick={() => runActionAndClose(props.onOpenCamera!)}>
                  <span>Camera &amp; light</span>
                </button>}
                {onOpenCityCraft && (
                  <button
                    type="button"
                    role="menuitem"
                    class={`rf-tools-item${cityCraftLevel != null ? " is-on" : ""}`}
                    onClick={() => runActionAndClose(onOpenCityCraft)}
                  >
                    <span>
                      City Craft
                      {cityCraftLevel != null && <span class="rf-tools-inline-meta"> · L{cityCraftLevel}</span>}
                    </span>
                  </button>
                )}
                {onOpenStudio && (
                  <button
                    type="button"
                    role="menuitem"
                    class="rf-tools-item"
                    onClick={() => runActionAndClose(onOpenStudio)}
                  >
                    <span>3D Blueprint Studio</span>
                    {studioCount > 0 && <span class="rf-tools-meta">{studioCount}</span>}
                  </button>
                )}
                {onTriggerSkyline && hasSkyscrapers && (
                  <button
                    type="button"
                    role="menuitem"
                    class="rf-tools-item"
                    onClick={() => runActionAndClose(onTriggerSkyline)}
                  >
                    <span>Skyline Camera</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  class={`rf-tools-item${economyOpen ? " is-on" : ""}`}
                  onClick={() => runActionAndClose(onOpenEconomy)}
                >
                  <span>Economy Ledger</span>
                  <kbd class="ui-kbd">E</kbd>
                </button>
                {onToggleSplitCompare && (
                  <button
                    type="button"
                    role="menuitem"
                    class={`rf-tools-item${splitCompareActive ? " is-on" : ""}`}
                    onClick={() => runActionAndClose(onToggleSplitCompare)}
                  >
                    <span>Split Compare</span>
                    {splitCompareActive && <span class="rf-tools-meta">On</span>}
                  </button>
                )}
              </div>

              {hasSecondaryActions && (
                <>
                  <Separator />
                  <div class="rf-tools-section">
                    {onEnterPhotoMode && (
                      <button
                        type="button"
                        role="menuitem"
                        class="rf-tools-item"
                        onClick={() => runActionAndClose(onEnterPhotoMode)}
                      >
                        <span>Photo Mode</span>
                        <kbd class="ui-kbd">H</kbd>
                      </button>
                    )}
                    {onOpenShare && (
                      <button
                        type="button"
                        role="menuitem"
                        class="rf-tools-item"
                        onClick={() => runActionAndClose(onOpenShare)}
                      >
                        <span>Share &amp; Cite</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      class={`rf-tools-item${runSpecOpen ? " is-on" : ""}`}
                      onClick={() => runActionAndClose(onOpenRunSpec)}
                    >
                      <span>Run Spec &amp; Provenance</span>
                      <kbd class="ui-kbd">I</kbd>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {onOpenNewRun && (
          <Button
            variant="secondary"
            size="sm"
            class="rf-nm-new-btn"
            onClick={onOpenNewRun}
            title="Open New Run Studio (Shift+N)"
          >
            + Run
          </Button>
        )}

        {onToggleTheme && (
          <Button
            variant="ghost"
            size="icon-sm"
            class="rf-nm-theme-btn"
            onClick={onToggleTheme}
            aria-label={isDarkTheme ? "Switch to Archival Parchment light mode" : "Switch to Nocturnal Folio dark mode"}
            title={isDarkTheme ? "Archival Parchment (Light)" : "Nocturnal Folio (Dark)"}
          >
            <ThemeIcon isDark={isDarkTheme} />
          </Button>
        )}
      </div>
    </nav>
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

/**
 * Cycle sibling playable branches (same scenario & agent count N, different run/model), wrapping cleanly.
 * Falls back to playable runs with the same agent count N when the scenario group has only one entry.
 */
export function findSiblingBranch(
  runs: readonly EnrichedRunOption[],
  activeSourceId: string,
  dir: 1 | -1,
): EnrichedRunOption | null {
  const playable = runs.filter(
    (r) => !isCorpusOnlyRun(r) && !r.isSmoke && r.id !== CLASSIC_MAXED_CITY_ID && !r.id.startsWith("synthetic:max-"),
  );
  if (playable.length < 2) return null;
  const active = playable.find((r) => r.id === activeSourceId || r.name === activeSourceId) ?? null;
  if (!active) return null;

  const activeTag = funnelScenarioTag(active);
  const sameScenarioAndN = playable.filter(
    (r) => funnelScenarioTag(r) === activeTag && (active.agents == null || r.agents === active.agents),
  );
  const pool =
    sameScenarioAndN.length >= 2
      ? sameScenarioAndN
      : playable.filter((r) => active.agents != null && r.agents === active.agents);
  if (pool.length < 2) return null;

  const ordered = [...pool].sort(
    (a, b) =>
      a.labName.localeCompare(b.labName) ||
      a.modelName.localeCompare(b.modelName) ||
      a.name.localeCompare(b.name),
  );
  const idx = ordered.findIndex((r) => r.id === active.id);
  if (idx < 0) return ordered[0] ?? null;
  const nextIdx = (idx + dir + ordered.length) % ordered.length;
  const candidate = ordered[nextIdx];
  return candidate && candidate.id !== active.id ? candidate : null;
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
  /** Optional hover/focus preview hook so the 3D valley can respond while browsing branches. */
  onPreviewRun?: (runId: string | null) => void;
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

export interface FunnelRow {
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

export type Facet = "lab" | "agents" | "seed" | "tag";

/** Strict OpenEridu logarithmic Score -> Max Building Height cap (`10k -> 14m`, `1M -> 54m`, `1B -> 181.5m`, `5B+ -> 260m`). */

let _runSelectorModalPromise: Promise<typeof import("./ui/run-selector-modal")> | null = null;
let _runSelectorModalMod: typeof import("./ui/run-selector-modal") | null = null;

/** Prefetch the heavy RunSelectorFunnel archive modal chunk on hover/focus of the Archive trigger. */
export function prefetchRunSelectorModal(): void {
  if (_runSelectorModalMod) return;
  if (!_runSelectorModalPromise) {
    _runSelectorModalPromise = import("./ui/run-selector-modal").then((m) => {
      _runSelectorModalMod = m;
      return m;
    });
  }
}

export function RunSelectorFunnel(props: RunSelectorFunnelProps) {
  const [mod, setMod] = useState<typeof import("./ui/run-selector-modal") | null>(() => _runSelectorModalMod);
  useEffect(() => {
    if (mod) return;
    let alive = true;
    prefetchRunSelectorModal();
    _runSelectorModalPromise?.then((m) => {
      if (alive) setMod(m);
    });
    return () => {
      alive = false;
    };
  }, [mod]);

  if (!mod) {
    return (
      <div
        class="rf-backdrop"
        data-theme={props.theme}
        role="dialog"
        aria-modal="true"
        aria-label="Loading Simulation Archive"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          class="rf-funnel"
          style="display:grid;place-items:center;min-height:220px;padding:24px;background:var(--surface-elevated);border:1px solid var(--border-strong);border-radius:6px;color:var(--foreground);"
        >
          <span style="font:500 13px/1.3 var(--font-sans);">Loading Simulation Archive…</span>
        </div>
      </div>
    );
  }
  const Impl = mod.RunSelectorFunnelImpl;
  return <Impl {...props} />;
}
