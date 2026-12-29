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
      height="19"
      viewBox="420 120 172 158"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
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
          <span>Open ERiDU · Project ERiDU</span>
          <span>Tab to move focus · Esc to close</span>
        </footer>
      </div>
    </div>
  );
}
