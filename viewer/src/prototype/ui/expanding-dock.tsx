/**
 * Project ERiDU — Physical Expanding Button-Board Left Dock (Wave 2)
 *
 * Single morphing `.eridu-board` container always mounted:
 * - Folded: GPU-only `clip-path` clips cleanly to the 44×44px top-left keycap (ZERO rail).
 * - Expanded: smoothly unfolds over 200ms (`160ms` close) with staggered inner rows.
 * - Auto-folds after picking any key; `B` hotkey toggles; `Escape` & click-outside collapse
 *   and return focus cleanly to the trigger button.
 */

import { memo } from "preact/compat";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { InfoView } from "../types";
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
  id: InfoView;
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
    <svg class="eed-trigger-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="6" height="6" rx="1.2" stroke="currentColor" stroke-width="1.5" />
      <rect x="11.5" y="2.5" width="6" height="6" rx="1.2" stroke="currentColor" stroke-width="1.5" />
      <rect x="2.5" y="11.5" width="6" height="6" rx="1.2" stroke="currentColor" stroke-width="1.5" />
      <rect x="11.5" y="11.5" width="6" height="6" rx="1.2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5" />
    </svg>
  );
}

function SunburstHomeIcon() {
  return (
    <svg width="16" height="15" viewBox="420 120 172 158" fill="currentColor" aria-hidden="true">
      <circle cx="505.14" cy="207.86" r="39.82" />
      <path d="M480.5 194L476.5 207H465.1L461 201.6L449 195.7L428.9 188L432 187.3L456 191H465L472 186.6L480.5 192Z" />
      <path d="M460 156.1L479 171.2L485 173L491 170.7L495.5 181L481 192.5L471.7 186L472.5 179L466 167Z" />
      <path d="M505 126.4L508.6 155L511.6 166L519.4 171L516 180.5H494.5L491.5 171L498.2 167L502 153L504 132Z" />
      <path d="M550.6 157L541.8 171L537.2 183L539.1 187L530 192.5L515.5 181L520 171L527 173L536 168Z" />
      <path d="M581.5 188L553 199.5L545.8 205L544.6 214.5H533.5V202L529.5 193L539 187.6L544 190.8H553L581 187.6Z" />
      <rect x="476" y="263" width="59" height="12" rx="1" />
    </svg>
  );
}

function LensIcon({ id }: { id: InfoView | "split" }) {
  switch (id) {
    case "city":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 13.5V6.5L6.5 4.5V13.5M6.5 13.5V2.5L10.5 4.5V13.5M10.5 13.5V7.5L13.5 6V13.5" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
        </svg>
      );
    case "agents":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="4.2" r="1.9" fill="currentColor" />
          <path d="M5 13.5V9.2c0-1.4 1.3-2.5 3-2.5s3 1.1 3 2.5v4.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case "policies":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3.5 3h9v10h-9zM5.8 6h4.4M5.8 8.5h4.4M5.8 11h2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case "signals":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="1.5" fill="currentColor" />
          <path d="M5 11a4.2 4.2 0 010-6M11 5a4.2 4.2 0 010 6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
        </svg>
      );
    case "trade":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
    case "awake":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2 8s2.3-4 6-4 6 4 6 4-2.3 4-6 4-6-4-6-4z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
          <circle cx="8" cy="8" r="1.6" fill="currentColor" />
        </svg>
      );
    case "score":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 13.5V9h2.6v4.5M6.7 13.5V5.5h2.6v8M10.9 13.5V2.5h2.6v11" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
        </svg>
      );
    case "custom":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 4h11M4.5 8h7M6.5 12h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      );
    case "split":
      return (
        <svg class="eed-key-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="3" width="12" height="10" rx="1.2" stroke="currentColor" stroke-width="1.3" />
          <line x1="8" y1="2" x2="8" y2="14" stroke="currentColor" stroke-width="1.5" />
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
    filterEnabled,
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
    onReturnHome,
    onPrefetchCitizens,
    onPrefetchNetworks,
    onPrefetchFindings,
    defaultOpen = false,
    open: controlledOpen,
    onOpenChange,
    theme,
    lensCounts,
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

  // Global `B` hotkey to toggle Tool Board (ignores editable targets)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.key === "b" || e.key === "B") {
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

  const notchColor = lensAccentColor(activeView, filterEnabled, splitCompare);
  const citizensActive = isCitizensHubActive(hubSection);
  const networksActive = isNetworksHubActive(hubSection);
  const innerTabIndex = isOpen ? undefined : -1;

  return (
    <div
      ref={rootRef}
      class={`eridu-expanding-dock${isOpen ? " is-expanded" : " is-folded"}`}
      data-theme={theme}
      data-open={isOpen ? "true" : "false"}
      style={notchColor ? { "--eed-lens-accent": notchColor } as Record<string, string> : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        class={`eed-trigger${notchColor ? " has-active-accent" : ""}`}
        aria-expanded={isOpen}
        aria-label="Open tool board (B)"
        title="Open tool board (B)"
        tabIndex={isOpen ? -1 : undefined}
        onClick={handleToggle}
      >
        {notchColor && <span class="eed-trigger-notch" aria-hidden="true" />}
        <FoldedBoardIcon />
      </button>

      <nav
        class="eridu-board"
        aria-label="Tool board"
        aria-hidden={!isOpen}
        {...(!isOpen ? { inert: true } : {})}
      >
        <div
          class="eed-board-inner"
          aria-hidden={!isOpen}
          {...(!isOpen ? { inert: true } : {})}
        >
          <div class="eed-header eed-row" style={{ "--eed-row": 0 } as Record<string, number>}>
            <div class="eed-brand">
              <button
                type="button"
                class="eed-home-btn"
                title="Return to 3D city"
                aria-label="Return to 3D city"
                tabIndex={innerTabIndex}
                onClick={() => pickAndFold(onReturnHome)}
              >
                <SunburstHomeIcon />
              </button>
              <h2 class="eed-title">Controls</h2>
            </div>
            <button
              type="button"
              class="eed-fold-btn"
              title="Fold tool board (Esc)"
              aria-label="Fold tool board"
              tabIndex={innerTabIndex}
              onClick={() => setOpen(false)}
            >
              ‹ Fold
            </button>
          </div>

          <div class="eed-section eed-row" style={{ "--eed-row": 1 } as Record<string, number>}>
            <span class="eed-section-label">Viewing lenses</span>
            <div class="eed-grid" role="group" aria-label="Viewing lenses">
              {STANDARD_LENSES.map((lens) => {
                const pressed =
                  lens.id === "city"
                    ? !filterEnabled || activeView === "city"
                    : filterEnabled && activeView === lens.id;
                const count = lensCounts?.[lens.id];
                const keyAccent = lens.id === "city" ? null : lensAccentColor(lens.id, true, false);
                return (
                  <button
                    key={lens.id}
                    type="button"
                    class={`eed-key is-lens${pressed ? " is-active" : ""}`}
                    aria-pressed={pressed}
                    title={lens.title}
                    tabIndex={innerTabIndex}
                    style={pressed && keyAccent ? ({ "--eed-key-accent": keyAccent } as Record<string, string>) : undefined}
                    onClick={() => pickAndFold(() => onSelectView(lens.id))}
                  >
                    <span class="eed-key-left">
                      <LensIcon id={lens.id} />
                      <span>{lens.label}</span>
                    </span>
                    <span class="eed-key-right">
                      {count != null && <span class="eed-key-count">{count}</span>}
                      <kbd class="eed-key-hint">{lens.keyHint}</kbd>
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                class={`eed-key is-lens is-primary-action${filterEnabled && activeView === "custom" ? " is-active" : ""}`}
                aria-pressed={filterEnabled && activeView === "custom"}
                title="Open custom filter builder (8)"
                tabIndex={innerTabIndex}
                style={
                  filterEnabled && activeView === "custom"
                    ? ({ "--eed-key-accent": "var(--foreground)" } as Record<string, string>)
                    : undefined
                }
                onClick={() => pickAndFold(onToggleCustomFilter)}
              >
                <span class="eed-key-left">
                  <LensIcon id="custom" />
                  <span>Custom filter</span>
                </span>
                <span class="eed-key-right">
                  {lensCounts?.custom != null && <span class="eed-key-count">{lensCounts.custom}</span>}
                  <kbd class="eed-key-hint">8</kbd>
                </span>
              </button>

              <button
                type="button"
                class={`eed-key is-split${splitCompare ? " is-active" : ""}`}
                aria-pressed={splitCompare}
                title="Toggle curtain split comparison (V)"
                tabIndex={innerTabIndex}
                onClick={() => pickAndFold(onToggleSplitCompare)}
              >
                <span class="eed-key-left">
                  <LensIcon id="split" />
                  <span>Curtain split</span>
                </span>
                <span class="eed-key-right">
                  <kbd class="eed-key-hint">V</kbd>
                </span>
              </button>
            </div>
          </div>

          <div class="eed-section eed-row" style={{ "--eed-row": 2 } as Record<string, number>}>
            <span class="eed-section-label">Atlas panels</span>
            <div class="eed-grid" role="group" aria-label="Atlas panels">
              <button
                type="button"
                class={`eed-key${citizensActive ? " is-active" : ""}`}
                aria-pressed={citizensActive}
                title="Citizens directory (G)"
                tabIndex={innerTabIndex}
                onPointerEnter={onPrefetchCitizens}
                onFocus={onPrefetchCitizens}
                onClick={() => pickAndFold(onOpenCitizens)}
              >
                <span class="eed-key-left"><span>Citizens</span></span>
                <kbd class="eed-key-hint">G</kbd>
              </button>

              <button
                type="button"
                class={`eed-key${networksActive ? " is-active" : ""}`}
                aria-pressed={networksActive}
                title="Networks ledger"
                tabIndex={innerTabIndex}
                onPointerEnter={onPrefetchNetworks}
                onFocus={onPrefetchNetworks}
                onClick={() => pickAndFold(onOpenNetworks)}
              >
                <span class="eed-key-left"><span>Networks</span></span>
              </button>

              <button
                type="button"
                class={`eed-key${findingsOpen ? " is-active" : ""}`}
                aria-pressed={findingsOpen}
                title="Findings panel (F)"
                tabIndex={innerTabIndex}
                onPointerEnter={onPrefetchFindings}
                onFocus={onPrefetchFindings}
                onClick={() => pickAndFold(onToggleFindings)}
              >
                <span class="eed-key-left"><span>Findings</span></span>
                <kbd class="eed-key-hint">F</kbd>
              </button>

              <button
                type="button"
                class={`eed-key${displayOpen ? " is-active" : ""}`}
                aria-pressed={displayOpen}
                title="Display settings"
                tabIndex={innerTabIndex}
                onClick={() => pickAndFold(onToggleDisplay)}
              >
                <span class="eed-key-left"><span>Display</span></span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      <span class="eed-trigger-tip" role="tooltip">Open tool board (B)</span>
    </div>
  );
}

export const ExpandingDock = memo(ExpandingDockImpl);
