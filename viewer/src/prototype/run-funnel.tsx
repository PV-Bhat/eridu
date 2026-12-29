import { ScreenSwitcher, preloadStudioScreen } from "./platform/screen-switcher";
import { ProjectEriduWordmark } from "./platform/brand-logos";
import { VERSION } from "./platform/platform-manifest";
import type { Navigate, Screen } from "./platform/screens";
import { useEffect, useState } from "preact/hooks";
import { ScreenIcon } from "./assets/icons";
import type { ModelLabId } from "./brand";
import {
  CLASSIC_MAXED_CITY_ID,
  type ArchitecturalStyleId,
  type RunOption,
} from "./types";
import type { EnrichedRunOption } from "./index";
import { isCorpusOnlyRun, resolvePublicUrl } from "./run-adapter";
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

/** One primary scenario tag per run (Open Eridu Community > Prompt Experiments > Benchmark > Solo > catalog scenario). */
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
  community: "Open ERiDU Cities",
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

export function SunMark({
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
      <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z" />
      <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z" />
      <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z" />
      <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z" />
      <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z" />
      <rect x="476" y="263" width="59" height="12" rx="1" />
    </svg>
  );
}

// Preserve the named export consumed by the separately owned Atlas.
export { SunMark as OpenEriduSunMark };

export function FunnelIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="rf-ico">
      <path d="M2 3h12l-4.6 5.4V13l-2.8 1.2V8.4L2 3z" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="rf-ico">
      <circle cx="7" cy="7" r="4.6" />
      <path d="M10.6 10.6L14 14" />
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
  screen: Screen;
  navigate: Navigate;
  activeRun: EnrichedRunOption | null;
  agentCount: number;
  runLoadError?: string | null;
  theme: FunnelTheme;
  audioEnabled: boolean;
  onOpenRunSelector: () => void;
  episode?: { number: number; chapter: number; playing: boolean; shelf: boolean; openShelf: () => void };
  onOpenShare: () => void;
  onToggleTheme: () => void;
  onToggleAudio: () => void;
  /** Sprint 8 Phase 0 seams for moving Display & Run details into the north bar (Track D). */
  displayOpen?: boolean;
  onToggleDisplay?: () => void;
  onOpenRunSpec?: () => void;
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
export function ThemeIcon({ isDark }: { isDark: boolean }) {
  if (isDark) {
    return (
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="rf-ico">
        <circle cx="8" cy="8" r="3.1" />
        <path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="rf-ico">
      <path d="M12.7 10.1A5.2 5.2 0 0 1 5.9 3.3a5.4 5.4 0 1 0 6.8 6.8Z" />
    </svg>
  );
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
  const { activeRun: run, screen, navigate, theme, audioEnabled } = props;
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (screen !== "watch" || !props.episode?.playing) { setIdle(false); return; }
    let timer = 0;
    function wake() {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), 2500);
    }
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [screen, props.episode?.playing]);
  const model = props.runLoadError || (run?.modelName === "bot@" ? run.name : resolveSandboxIdentity(run)?.modelName) ||
    (run?.isCommunityCity ? run.displayTitle : run?.modelName) || run?.name || "Branch Atlas";
  const atlas = () => { if (screen !== "explore") navigate("explore"); props.onOpenRunSelector(); };
  const sound = audioEnabled ? "Mute sound" : "Enable sound";
  const switchTheme = theme === "dark" ? "Use light theme" : "Use dark theme";
  return <>
    <header class={"rf-topnav platform-bar" + (idle ? " is-idle" : "")} data-theme={theme}>
      <button
        class="platform-home"
        type="button"
        onClick={() => navigate("home")}
        aria-label="Project ERiDU · Return to Open ERiDU Lab"
        title="Project ERiDU · Return to Open ERiDU Lab"
      >
        <ProjectEriduWordmark height={28} idPrefix="topbar" className="platform-project-logo" />
      </button>
      <ScreenSwitcher screen={screen} navigate={navigate}/>
      <div class="platform-controls">
        {screen === "watch" ? <button class="platform-context watch-context" type="button"
          aria-expanded={props.episode?.shelf} onClick={props.episode?.openShelf} title="Browse episodes">
          Episode {props.episode?.number ?? 1} · Chapter {props.episode?.chapter ?? 1}<ChevronDownIcon open={props.episode?.shelf}/>
        </button> : <div class="platform-run-group">
          <button class="platform-context" type="button" onClick={atlas}
            onPointerEnter={prefetchRunSelectorModal} onFocus={prefetchRunSelectorModal}
            aria-label={"Open Branch Atlas · " + model} title={"Open Branch Atlas · " + model}>
            {run?.labLogo && <LabLogo src={run.labLogo} labName={run.labName} labId={run.labId} size="xs" decorative/>}
            <span>{model}</span>{props.agentCount > 0 && <small><span class="platform-count">{props.agentCount}</span> {props.agentCount === 1 ? "agent" : "agents"}</small>}<ChevronDownIcon/>
          </button>
          {props.onOpenRunSpec && (
            <button
              class="platform-run-spec bar-extra"
              type="button"
              onClick={props.onOpenRunSpec}
              aria-label={`Run details · Project ERiDU ${VERSION}`}
              title={`Run details · Project ERiDU ${VERSION}`}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="8" cy="8" r="6.2"/>
                <path d="M8 7.3v3.5M8 4.8h.01"/>
              </svg>
              <span class="platform-version-tag">{VERSION}</span>
            </button>
          )}
        </div>}
        <button
          class={"bar-extra platform-studio-btn" + (screen === "studio" ? " is-active" : "")}
          type="button"
          data-room="studio"
          aria-current={screen === "studio" ? "page" : undefined}
          onPointerEnter={preloadStudioScreen}
          onFocus={preloadStudioScreen}
          onClick={() => navigate("studio")}
          aria-label="Studio"
          title="Creator & Video Studio (G then S)"
        >
          <ScreenIcon screen="studio" size={16}/>
          <span>Studio</span>
        </button>
        <button type="button" onClick={props.onOpenShare} aria-label="Share" title="Share">
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <path d="M10 13V2m-4 4 4-4 4 4M5 9H3v8h14V9h-2"/>
          </svg><span>Share</span>
        </button>
        <button class="bar-extra" type="button" aria-pressed={!!audioEnabled} onClick={props.onToggleAudio} title={sound} aria-label={sound}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <path d="M2 7h3l5-4v14l-5-4H2Z"/><path d={audioEnabled ? "M13 7q3 3 0 6M16 4q6 6 0 12" : "M13 8l5 5m0-5-5 5"}/>
          </svg>
        </button>
        <button class="bar-extra" type="button" onClick={props.onToggleTheme} title={switchTheme} aria-label={switchTheme}>
          <ThemeIcon isDark={theme === "dark"}/>
        </button>
        {props.onToggleDisplay && (
          <button
            class={"platform-display-btn" + (props.displayOpen ? " is-active" : "")}
            type="button"
            aria-expanded={!!props.displayOpen}
            aria-pressed={!!props.displayOpen}
            onClick={props.onToggleDisplay}
            aria-label="Settings"
            title="Settings (look, controls, audio, general)"
          >
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="10" cy="10" r="2.8"/>
              <path d="M10 2.5v2.1M10 15.4v2.1M4.7 4.7l1.5 1.5M13.8 13.8l1.5 1.5M2.5 10h2.1M15.4 10h2.1M4.7 15.3l1.5-1.5M13.8 6.2l1.5-1.5"/>
            </svg>
            <span>Settings</span>
          </button>
        )}
      </div>
    </header>
  </>;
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

/** Strict Open Eridu logarithmic Score -> Max Building Height cap (`10k -> 14m`, `1M -> 54m`, `1B -> 181.5m`, `5B+ -> 260m`). */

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
        aria-label="Loading simulation archive"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          class="rf-funnel"
          style="display:grid;place-items:center;min-height:220px;padding:24px;background:var(--surface-elevated);border:1px solid var(--border-strong);border-radius:6px;color:var(--foreground);"
        >
          <span style="font:500 13px/1.3 var(--font-sans);">Loading simulation archive…</span>
        </div>
      </div>
    );
  }
  const Impl = mod.RunSelectorFunnelImpl;
  return <Impl {...props} />;
}
