import type { ComponentChildren } from "preact";
import { memo } from "preact/compat";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { ModelLabId } from "../brand";
import { LENS_OBSERVABILITY_PROFILES, type ObservabilityLens } from "../observability/lens-diagnostics";
import type { InfoView } from "../types";
import { LabIcon } from "./lab-brand";
import type { FolioPage } from "./kit";
import "./expanding-dock.css";

export interface ExpandingDockProps {
  activeView: InfoView;
  filterEnabled: boolean;
  splitCompare: boolean;
  hubSection: string | null;
  findingsOpen: boolean;
  displayOpen: boolean;
  onSelectView: (view: InfoView) => void;
  onToggleCustomFilter: () => void;
  onToggleSplitCompare: () => void;
  onOpenCitizens: () => void;
  onOpenNetworks: () => void;
  onOpenView?: (view: "policies" | "trade" | "board") => void;
  /** Unified Sprint 8 Folio seam: opens the book of the city on `page` (or last-viewed page). */
  onOpenFolio?: (page?: FolioPage) => void;
  onEconomy?: () => void;
  onRunSpec?: () => void;
  onToggleFindings: () => void;
  onToggleDisplay: () => void;
  onReturnHome: () => void;
  onPrefetchCitizens?: () => void;
  onPrefetchNetworks?: () => void;
  onPrefetchFindings?: () => void;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  theme?: "light" | "dark";
  lensCounts?: Partial<Record<InfoView, number | string>>;
  extraTrigger?: ComponentChildren;
  /** Optional callback to return to the branded ERiDU Explorer Hub. */
  onBackToHub?: () => void;
  /** Optional prominent Model & Run selector trigger shown in the top Explore strip. */
  activeRunControl?: {
    labId: string;
    modelName: string;
    agents: number | null;
    onClick: () => void;
    title?: string;
  } | null;
  hideCurtain?: boolean;
}

export const CURTAIN_SPLIT_LABEL = "Curtain";
export const CURTAIN_SPLIT_TITLE = "Curtain Split: peel 3D city to reveal Trade & Policies underneath";

/** Pure helper: metadata for the top-level Curtain Split control beside Lenses. */
export function getCurtainSplitControlMeta(splitCompare: boolean): {
  label: string;
  title: string;
  ariaPressed: boolean;
} {
  return {
    label: CURTAIN_SPLIT_LABEL,
    title: CURTAIN_SPLIT_TITLE,
    ariaPressed: splitCompare,
  };
}

/** Pure helper: toggle board open/closed state. */
export function toggleBoardOpen(current: boolean): boolean {
  return !current;
}

/** Pure helper: returns true when a non-city primary lens is actively rendered. */
export function isPrimaryLensActive(activeView: InfoView, filterEnabled: boolean): boolean {
  return filterEnabled && activeView !== "city";
}

/** Pure helper: returns true when Citizens key should highlight as active. */
export function isCitizensHubActive(hubSection: string | null): boolean {
  return hubSection === "citizens" || hubSection === "board";
}

/** Pure helper: returns true when Networks key should highlight as active. */
export function isNetworksHubActive(hubSection: string | null): boolean {
  return (
    hubSection === "networks" ||
    hubSection === "messages" ||
    hubSection === "policies" ||
    hubSection === "trade"
  );
}

/** Pure helper: semantic CSS accent color for the static active-lens notch on the folded keycap (§3.4). */
export function lensAccentColor(activeView: InfoView, filterEnabled: boolean, splitCompare: boolean): string | null {
  if (filterEnabled && activeView !== "city") {
    switch (activeView) {
      case "agents": return "var(--c-talk)";
      case "policies": return "var(--c-fired)";
      case "signals": return "var(--c-signal)";
      case "trade": return "var(--c-goods)";
      case "awake": return "var(--c-rest)";
      case "score": return "var(--foreground)";
      case "custom": return "var(--foreground)";
    }
  }
  if (splitCompare) return "var(--foreground)";
  return null;
}

interface LensDef {
  id: ObservabilityLens;
  label: string;
  keyHint: string;
  title: string;
}

const STANDARD_LENSES: readonly LensDef[] = [
  { id: "city", label: "City", keyHint: "1", title: "3D City view (1)" },
  { id: "agents", label: "Agents", keyHint: "2", title: "Agents lens (2)" },
  { id: "policies", label: "Policies", keyHint: "3", title: "Policies lens (3)" },
  { id: "signals", label: "Signals", keyHint: "4", title: "Signals lens (4)" },
  { id: "trade", label: "Trade", keyHint: "5", title: "Trade lens (5)" },
  { id: "awake", label: "Awake", keyHint: "6", title: "Awake / sleep lens (6)" },
  { id: "score", label: "Score", keyHint: "7", title: "Score bars lens (7)" },
];

function FoldedBoardIcon() {
  return (
    <svg class="eed-trigger-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.5" y="2.5" width="6" height="6" rx="1.2" />
      <rect x="11.5" y="2.5" width="6" height="6" rx="1.2" />
      <rect x="2.5" y="11.5" width="6" height="6" rx="1.2" />
      <rect x="11.5" y="11.5" width="6" height="6" rx="1.2" />
    </svg>
  );
}

function LensIcon({ id }: { id: InfoView | "split" }) {
  switch (id) {
    case "city":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2.5 13.5V6.5L6.5 4.5V13.5M6.5 13.5V2.5L10.5 4.5V13.5M10.5 13.5V7.5L13.5 6V13.5" />
        </svg>
      );
    case "agents":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="8" cy="4.2" r="2" />
          <path d="M4.8 13.5V9.2c0-1.4 1.4-2.5 3.2-2.5s3.2 1.1 3.2 2.5v4.3" />
        </svg>
      );
    case "policies":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3.5 3h9v10h-9zM5.8 6h4.4M5.8 8.5h4.4M5.8 11h2.8" />
        </svg>
      );
    case "signals":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="8" cy="8" r="1.5" />
          <path d="M5 11a4.2 4.2 0 010-6M11 5a4.2 4.2 0 010 6" />
        </svg>
      );
    case "trade":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" />
        </svg>
      );
    case "awake":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 8s2.3-4 6-4 6 4 6 4-2.3 4-6 4-6-4-6-4z" />
          <circle cx="8" cy="8" r="1.6" />
        </svg>
      );
    case "score":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2.5 13.5V9h2.6v4.5M6.7 13.5V5.5h2.6v8M10.9 13.5V2.5h2.6v11" />
        </svg>
      );
    case "custom":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
        </svg>
      );
    case "split":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2" y="3" width="12" height="10" rx="1.2" />
          <line x1="8" y1="2" x2="8" y2="14" />
        </svg>
      );
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function ExpandingDockImpl(props: ExpandingDockProps) {
  const {
    activeView,
    splitCompare,
    hubSection,
    findingsOpen,
    displayOpen,
    onSelectView,
    onToggleCustomFilter,
    onToggleSplitCompare,
    onOpenCitizens,
    onOpenNetworks,
    onToggleFindings,
    onToggleDisplay,
    onPrefetchNetworks,
    onPrefetchFindings,
    defaultOpen = false,
    open: controlledOpen,
    onOpenChange,
    theme,
  } = props;

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const prevOpenRef = useRef(isOpen);

  const setOpen = useCallback((next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }, [controlledOpen, onOpenChange]);

  const handleToggle = useCallback(() => {
    setOpen(toggleBoardOpen(isOpen));
  }, [isOpen, setOpen]);

  // Return focus to trigger on collapse
  useEffect(() => {
    if (prevOpenRef.current && !isOpen) {
      triggerRef.current?.focus();
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  // The lens shortcut leaves text fields alone.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (!e.repeat && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        setOpen(toggleBoardOpen(isOpen));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, setOpen]);

  // Collapse on click outside or Escape when expanded
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isOpen, setOpen]);

  const pickAndFold = useCallback((fn: () => void) => {
    fn();
    setOpen(false);
  }, [setOpen]);

  const curtainMeta = getCurtainSplitControlMeta(splitCompare);
  const openFolio = () => {
    if (props.onOpenFolio) props.onOpenFolio();
    else onOpenCitizens();
  };
  const runCtl = props.activeRunControl;
  return <div ref={rootRef} class="eridu-expanding-dock" data-theme={theme}>
    <div class="eed-triggers">
      <button ref={triggerRef} type="button" class="eed-trigger" aria-expanded={isOpen}
        title="Viewing lenses (B)" onClick={handleToggle}><FoldedBoardIcon/>Lens</button>
      {props.onBackToHub && (
        <button type="button" class="eed-trigger eed-hub-btn"
          data-testid="explorer-hub-btn"
          title="Return to ERiDU Explorer home (Explore World or Research Explorer)"
          onClick={props.onBackToHub}>
          <svg class="eed-trigger-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2.5 7.2 8 2.5l5.5 4.7V13.5h-4v-3.5h-3v3.5h-4z" />
          </svg>
          <span>Hub</span>
        </button>
      )}
      {runCtl ? (
        <button type="button" class="eed-trigger eed-run-btn"
          data-testid="explorer-model-selector"
          aria-label={`Current city: ${runCtl.modelName}${runCtl.agents != null ? `, ${runCtl.agents} agents` : ""}. Switch city or model`}
          title={runCtl.title ?? `Switch city or model (current: ${runCtl.modelName})`}
          onClick={runCtl.onClick}>
          <LabIcon labId={runCtl.labId as ModelLabId} size={14} isDark={theme === "dark"} />
          <span class="eed-run-model">{runCtl.modelName}</span>
          {runCtl.agents != null && <span class="eed-run-meta">{runCtl.agents} agents</span>}
          <span class="eed-run-sep" aria-hidden="true" />
          <span class="eed-run-cta">Switch city</span>
          <svg class="eed-run-chev" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2.5 4.5 6 8l3.5-3.5" />
          </svg>
        </button>
      ) : (
        <button type="button" class="eed-trigger"
          onPointerEnter={() => { props.onPrefetchCitizens?.(); onPrefetchNetworks?.(); onPrefetchFindings?.(); }}
          title="Open the city folio: Citizens, Board, Messages, Webs, Economy & Achievements"
          onClick={openFolio}>
          <svg class="eed-trigger-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3.5 4.5h5a2 2 0 0 1 1.5.7A2 2 0 0 1 11.5 4.5h5v11h-5a2 2 0 0 0-1.5.7 2 2 0 0 0-1.5-.7h-5z" />
            <path d="M10 5.2v11" />
          </svg>
          Folio
        </button>
      )}
      {!props.hideCurtain && (
        <button type="button" class="eed-trigger eed-curtain-trigger" aria-pressed={curtainMeta.ariaPressed}
          aria-label={curtainMeta.title} title={curtainMeta.title} onClick={onToggleSplitCompare}>
          <LensIcon id="split"/><span class="eed-curtain-label">{curtainMeta.label}</span>
        </button>
      )}
      {props.extraTrigger}
    </div>
    {isOpen && <nav class="eridu-board" aria-label="Viewing lenses">
      <div class="eed-header"><strong>Lens</strong>
        <button type="button" onClick={() => setOpen(false)}>Close</button>
      </div>
      <div class="eed-grid">
        {STANDARD_LENSES.map(({ id, label, title, keyHint }) =>
          <button type="button" key={id} title={title} aria-pressed={activeView === id}
            onClick={() => pickAndFold(() => onSelectView(id))}>
            <LensIcon id={id}/><span class="eed-lens-label">{label}</span>
            <span class="eed-lens-tag">{LENS_OBSERVABILITY_PROFILES[id].tag}</span><kbd>{keyHint}</kbd>
          </button>)}
        <button type="button" aria-pressed={activeView === "custom"} onClick={() => pickAndFold(onToggleCustomFilter)}>
          <LensIcon id="custom"/><span class="eed-lens-label">Custom</span><kbd>8</kbd>
        </button>
      </div>
      {runCtl && (
        <div class="eed-folio-footer">
          <button type="button" class="eed-folio-row"
            onPointerEnter={() => { props.onPrefetchCitizens?.(); onPrefetchNetworks?.(); onPrefetchFindings?.(); }}
            onClick={() => pickAndFold(openFolio)}>
            <svg class="eed-key-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3.5 4.5h5a2 2 0 0 1 1.5.7A2 2 0 0 1 11.5 4.5h5v11h-5a2 2 0 0 0-1.5.7 2 2 0 0 0-1.5-.7h-5z" />
              <path d="M10 5.2v11" />
            </svg>
            <span class="eed-lens-label">City folio</span>
            <span class="eed-lens-tag">Citizens, Webs, Economy</span>
          </button>
        </div>
      )}
    </nav>}
  </div>;
}

export const ExpandingDock = memo(ExpandingDockImpl);
