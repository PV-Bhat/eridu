/**
 * Project ERiDU — Dawn-Themed Keyboard Command Reference Overlay (`?`, Sprint 7)
 *
 * Groups canonical commands into:
 *   1. Room & navigation (`g w/e/r/s`, `G` Roster, `B` Atlas, `?` Shortcuts)
 *   2. Playback (`Space`, `←`/`→`, `↑`/`↓`, `1`..`4` speeds)
 *   3. Episode (`Enter` Step inside, `C` Captions, `M` Mute, `Esc`)
 *   4. Observatory lenses (`1`..`6` toggles)
 *
 * Features instant search filter, category tabs, accessible `trapFocus` + focus restore,
 * `Esc` dismissal, reduced-motion compliance, and narrow-viewport sheet ergonomics.
 */

import type { JSX } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  ERIDU_SHORTCUTS,
  SHORTCUT_CATEGORIES,
  filterShortcuts,
  formatShortcutKeys,
  groupShortcutsByCategory,
  useFocusTrap,
  useReducedMotion,
  type EriduShortcut,
  type ShortcutCategoryId,
  type ShortcutScope,
} from "./a11y-helpers";
import "../ui/tokens.css";
import "./keyboard-shortcuts-modal.css";

export type ShortcutFilterTab = "all" | ShortcutCategoryId;

export interface KeyboardShortcutsModalProps {
  /** Whether the modal overlay is open. */
  open: boolean;
  /** Called when closed via `Esc`, close button, or backdrop click. */
  onClose: () => void;
  /** Optional theme override (`"light"` Archival Parchment or `"dark"` Nocturnal Folio). */
  theme?: "light" | "dark";
  /** Optional active room/context metadata displayed in the subtitle. */
  activeScope?: ShortcutScope | null;
  /** Optional custom command registry (defaults to canonical `ERIDU_SHORTCUTS`). */
  shortcuts?: readonly EriduShortcut[];
  /** Optional heading text (defaults to `"Keyboard commands"`). */
  title?: string;
  /** Optional callback notified with polite screen-reader status strings. */
  onAnnounce?: (message: string) => void;
}

const FILTER_TABS: readonly { id: ShortcutFilterTab; label: string }[] = [
  { id: "all", label: "All" },
  ...SHORTCUT_CATEGORIES.map((c) => ({ id: c.id as ShortcutFilterTab, label: c.label })),
];

function DawnSunMark(): JSX.Element {
  return (
    <svg
      class="ksm-sun-mark"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="ksm-dawn-sun-grad" cx="50%" cy="46%" r="56%">
          <stop offset="0%" stop-color="#ffd9a3" />
          <stop offset="56%" stop-color="#f39a4e" />
          <stop offset="100%" stop-color="#e0703a" />
        </radialGradient>
        <clipPath id="ksm-dawn-horizon">
          <rect x="0" y="0" width="24" height="16.5" />
        </clipPath>
      </defs>
      <g clip-path="url(#ksm-dawn-horizon)">
        <circle cx="12" cy="15.5" r="5" fill="url(#ksm-dawn-sun-grad)" />
        <g stroke="#f08a45" stroke-width="1.4" stroke-linecap="round">
          <path d="M12 4.5v2.4" />
          <path d="M6.4 7.6 8 9.2" />
          <path d="M17.6 7.6 16 9.2" />
          <path d="M3.8 13.2h2.2" />
          <path d="M18 13.2h2.2" />
        </g>
      </g>
      <path d="M3 16.5h18" stroke="currentColor" stroke-opacity="0.38" stroke-width="1.2" stroke-linecap="round" />
    </svg>
  );
}

function SearchGlyph(): JSX.Element {
  return (
    <svg
      class="ksm-search-icon"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="7" cy="7" r="4.6" />
      <path d="m10.6 10.6 3 3" />
    </svg>
  );
}

function renderKeyJoinLabel(join: EriduShortcut["keyJoin"]): string {
  switch (join) {
    case "sequence":
      return "then";
    case "or":
      return "/";
    case "combo":
      return "+";
    default:
      return "";
  }
}

export function KeyboardShortcutsModal({
  open,
  onClose,
  theme,
  activeScope = null,
  shortcuts = ERIDU_SHORTCUTS,
  title = "Keyboard commands",
  onAnnounce,
}: KeyboardShortcutsModalProps): JSX.Element | null {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<ShortcutFilterTab>("all");

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const prevOpenRef = useRef(false);
  const reducedMotion = useReducedMotion();

  // Reset search & category whenever modal opens fresh
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setQuery("");
      setActiveTab("all");
      onAnnounce?.("Opened keyboard commands reference");
    } else if (!open && prevOpenRef.current) {
      onAnnounce?.("Closed keyboard commands reference");
    }
    prevOpenRef.current = open;
  }, [open, onAnnounce]);

  const handleEscape = useCallback(() => {
    onClose();
  }, [onClose]);

  useFocusTrap(dialogRef, open, {
    initialFocusRef: searchRef,
    onEscape: handleEscape,
  });

  const searchMatches = useMemo(() => filterShortcuts(query, shortcuts), [query, shortcuts]);

  const categoryCounts = useMemo(() => {
    const counts: Record<ShortcutFilterTab, number> = {
      all: searchMatches.length,
      navigation: 0,
      playback: 0,
      episode: 0,
      lenses: 0,
    };
    for (const item of searchMatches) {
      counts[item.category] += 1;
    }
    return counts;
  }, [searchMatches]);

  const visibleShortcuts = useMemo(() => {
    if (activeTab === "all") return searchMatches;
    return searchMatches.filter((item) => item.category === activeTab);
  }, [activeTab, searchMatches]);

  const groups = useMemo(() => groupShortcutsByCategory(visibleShortcuts), [visibleShortcuts]);

  const handleResetFilters = useCallback(() => {
    setQuery("");
    setActiveTab("all");
    searchRef.current?.focus();
  }, []);

  const handleTabKeyDown = useCallback((event: KeyboardEvent, index: number) => {
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (index + 1) % FILTER_TABS.length;
    else if (event.key === "ArrowLeft") nextIdx = (index - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = FILTER_TABS.length - 1;

    if (nextIdx === null) return;
    event.preventDefault();
    const nextTab = FILTER_TABS[nextIdx];
    if (nextTab) {
      setActiveTab(nextTab.id);
    }
  }, []);

  if (!open) return null;

  const trimmedQuery = query.trim();
  const statusSummary = trimmedQuery
    ? `${visibleShortcuts.length} ${visibleShortcuts.length === 1 ? "command" : "commands"} matching ${trimmedQuery}`
    : `${visibleShortcuts.length} ${visibleShortcuts.length === 1 ? "command" : "commands"} shown`;

  return (
    <div
      class="ksm-backdrop"
      data-theme={theme}
      data-testid="ksm-backdrop"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        class="ksm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ksm-dialog-title"
        aria-describedby="ksm-dialog-subtitle"
        tabIndex={-1}
        data-theme={theme}
        data-testid="keyboard-shortcuts-modal"
        data-reduced-motion={reducedMotion ? "true" : "false"}
        data-active-scope={activeScope ?? undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <header class="ksm-header">
          <div class="ksm-brand">
            <DawnSunMark />
            <div class="ksm-heading-group">
              <h2 id="ksm-dialog-title" class="ksm-title">
                {title}
              </h2>
              <p id="ksm-dialog-subtitle" class="ksm-subtitle">
                {shortcuts.length} commands · Press ? to toggle · Esc to close
              </p>
            </div>
          </div>

          <button
            type="button"
            class="ksm-close"
            aria-label="Close keyboard commands"
            data-testid="ksm-close"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div class="ksm-toolbar">
          <label class="ksm-search-wrap">
            <SearchGlyph />
            <input
              ref={searchRef}
              type="search"
              class="ksm-search-input"
              placeholder="Filter commands, keys, lenses, or rooms…"
              aria-label="Filter keyboard commands"
              data-testid="ksm-search"
              value={query}
              onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
            />
            {query.length > 0 && (
              <button
                type="button"
                class="ksm-search-clear"
                aria-label="Clear filter"
                data-testid="ksm-search-clear"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                Clear
              </button>
            )}
          </label>

          <div
            class="ksm-tabs"
            role="tablist"
            aria-label="Command categories"
            data-testid="ksm-category-tabs"
          >
            {FILTER_TABS.map((tab, index) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  class="ksm-tab"
                  aria-selected={selected ? "true" : "false"}
                  data-testid={`ksm-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  <span>{tab.label}</span>
                  <span class="ksm-tab-count">{categoryCounts[tab.id]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          class="ksm-sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="ksm-filter-status"
        >
          {statusSummary}
        </div>

        <div class="ksm-body" data-testid="ksm-body">
          {groups.length === 0 ? (
            <div class="ksm-empty" role="status" data-testid="ksm-empty">
              <p class="ksm-empty-title">No commands match “{trimmedQuery}”</p>
              <p class="ksm-empty-hint">
                Try searching for a room, lens number, playback action, or key name.
              </p>
              <button
                type="button"
                class="ksm-reset-btn"
                data-testid="ksm-reset-filter"
                onClick={handleResetFilters}
              >
                Reset filter
              </button>
            </div>
          ) : (
            <div class="ksm-grid" data-single={groups.length === 1 ? "true" : "false"}>
              {groups.map(({ category, items }) => (
                <section
                  key={category.id}
                  class="ksm-group"
                  aria-labelledby={`ksm-group-heading-${category.id}`}
                  data-category={category.id}
                  data-testid={`ksm-group-${category.id}`}
                >
                  <div class="ksm-group-head">
                    <h3 id={`ksm-group-heading-${category.id}`} class="ksm-group-title">
                      {category.label}
                    </h3>
                    <span class="ksm-group-count">{items.length}</span>
                  </div>

                  <dl class="ksm-list">
                    {items.map((item) => {
                      const joinLabel = renderKeyJoinLabel(item.keyJoin);
                      return (
                        <div
                          key={item.id}
                          class="ksm-row"
                          data-shortcut-id={item.id}
                          data-testid={`ksm-shortcut-${item.id}`}
                        >
                          <dt class="ksm-row-copy">
                            <span class="ksm-row-label">{item.label}</span>
                            <span class="ksm-row-desc">{item.description}</span>
                          </dt>
                          <dd
                            class="ksm-row-keys"
                            aria-label={`Shortcut ${formatShortcutKeys(item)}`}
                          >
                            {item.keys.map((keyCap, idx) => (
                              <span key={`${item.id}-${idx}`} class="ksm-key-token">
                                {idx > 0 && joinLabel && (
                                  <span class="ksm-key-join" aria-hidden="true">
                                    {" "}
                                    {joinLabel}{" "}
                                  </span>
                                )}
                                <kbd class="ksm-kbd">{keyCap}</kbd>
                              </span>
                            ))}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </section>
              ))}
            </div>
          )}
        </div>

        <footer class="ksm-footer">
          <span>Open Eridu · Project ERiDU</span>
          <span>Tab to move focus · Esc to close</span>
        </footer>
      </div>
    </div>
  );
}
