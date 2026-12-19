/**
 * Project ERiDU — Accessibility Utilities & Canonical Keyboard Command Registry (Sprint 7)
 *
 * Strictly aligned with Blueprint §0, §1.3, §1.4, §2.3, §3.2 and Owner Dawn Override (#423):
 * - `prefersReducedMotion()` + `subscribeReducedMotion()` + `useReducedMotion()` Preact hook
 * - `createLiveAnnouncer()` polite/assertive ARIA live-region manager for Day changes,
 *   Episode chapter transitions, Agent Player Card focus, and Screen switches
 * - `trapFocus(containerEl)` accessible modal focus-trap + focus-restore utility & `useFocusTrap()`
 * - Complete canonical `ERIDU_SHORTCUTS` registry covering Navigation, Playback, Episode, and Lenses
 */

import { useEffect, useState } from "preact/hooks";

// ---------------------------------------------------------------------------
// 1. Reduced Motion Detection & Preact Observer Hook
// ---------------------------------------------------------------------------

export const REDUCED_MOTION_MEDIA_QUERY = "(prefers-reduced-motion: reduce)";

interface LegacyMediaQueryList {
  matches: boolean;
  addEventListener?: (type: "change", listener: (event: MediaQueryListEvent) => void) => void;
  removeEventListener?: (type: "change", listener: (event: MediaQueryListEvent) => void) => void;
  addListener?: (listener: (event: MediaQueryListEvent) => void) => void;
  removeListener?: (listener: (event: MediaQueryListEvent) => void) => void;
}

function getReducedMotionMediaQuery(): LegacyMediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  try {
    return window.matchMedia(REDUCED_MOTION_MEDIA_QUERY) as LegacyMediaQueryList;
  } catch {
    return null;
  }
}

/**
 * Synchronous check for OS/browser `prefers-reduced-motion: reduce`.
 * Safe in Node/SSR environments where `window` or `matchMedia` is unavailable.
 */
export function prefersReducedMotion(): boolean {
  const mql = getReducedMotionMediaQuery();
  return Boolean(mql?.matches);
}

/**
 * Subscribe to live changes in `(prefers-reduced-motion: reduce)`.
 * Supports both modern `addEventListener("change")` and legacy `addListener`.
 */
export function subscribeReducedMotion(onChange: (reduced: boolean) => void): () => void {
  const mql = getReducedMotionMediaQuery();
  if (!mql) return () => {};

  const handleChange = (event?: { matches?: boolean }) => {
    const next = typeof event?.matches === "boolean" ? event.matches : Boolean(mql.matches);
    onChange(next);
  };

  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", handleChange);
    return () => {
      mql.removeEventListener?.("change", handleChange);
    };
  }

  if (typeof mql.addListener === "function") {
    mql.addListener(handleChange);
    return () => {
      mql.removeListener?.(handleChange);
    };
  }

  return () => {};
}

/**
 * Reactive Preact hook tracking `(prefers-reduced-motion: reduce)`.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    setReduced(prefersReducedMotion());
    return subscribeReducedMotion(setReduced);
  }, []);

  return reduced;
}

// ---------------------------------------------------------------------------
// 2. ARIA Live Region Announcer
// ---------------------------------------------------------------------------

export type LivePoliteness = "polite" | "assertive";

export type EriduScreenId = "home" | "watch" | "explore" | "research" | "studio";

export interface DayChangeAnnouncement {
  day: number;
  totalDays?: number;
  act?: 1 | 2;
  score?: number | null;
}

export interface EpisodeChapterAnnouncement {
  episodeNumber?: number;
  chapterIndex: number;
  totalChapters?: number;
  title: string;
  days?: readonly [number, number];
}

export interface AgentFocusAnnouncement {
  name: string;
  seat?: string;
  rank?: number;
  totalAgents?: number;
  archetype?: string;
  state?: "awake" | "automated" | "asleep" | "removed" | string;
}

export interface LiveAnnouncerOptions {
  /** Mount host element for the visually-hidden live regions (defaults to `document.body`). */
  root?: HTMLElement | null;
  /** Optional DOM id prefix for live region elements (defaults to `"eridu-live"`). */
  idPrefix?: string;
  /**
   * Optional clear-then-announce delay in ms. Defaults to `0` (synchronous DOM update with
   * immediate clear-before-write on repeated messages so assistive tech and tests observe it cleanly).
   */
  clearDelayMs?: number;
}

export interface LiveAnnouncementRecord {
  text: string;
  politeness: LivePoliteness;
}

export interface LiveAnnouncer {
  announce(message: string, politeness?: LivePoliteness): string;
  announcePolite(message: string): string;
  announceAssertive(message: string): string;
  announceDayChange(info: DayChangeAnnouncement, politeness?: LivePoliteness): string;
  announceEpisodeChapter(info: EpisodeChapterAnnouncement, politeness?: LivePoliteness): string;
  announceAgentFocus(info: AgentFocusAnnouncement, politeness?: LivePoliteness): string;
  announceScreenSwitch(screen: EriduScreenId | string, detail?: string, politeness?: LivePoliteness): string;
  clear(): void;
  getLastAnnouncement(): LiveAnnouncementRecord | null;
  getRegions(): { polite: HTMLElement | null; assertive: HTMLElement | null };
  destroy(): void;
}

const SCREEN_LABELS: Readonly<Record<string, string>> = {
  home: "Home",
  watch: "Watch",
  explore: "Explore",
  research: "Research",
  studio: "Studio",
};

const AGENT_STATE_LABELS: Readonly<Record<string, string>> = {
  awake: "Awake",
  automated: "Automated",
  asleep: "Asleep",
  removed: "Rules running",
};

function formatNumberEn(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/** Format a concise screen-reader announcement for a simulation day transition. */
export function formatDayChangeAnnouncement(info: DayChangeAnnouncement): string {
  const day = Math.max(0, Math.round(info.day));
  const actPrefix = info.act === 2 ? "Act II, " : "";
  const totalPart =
    typeof info.totalDays === "number" && Number.isFinite(info.totalDays) && info.totalDays > 0
      ? ` of ${Math.round(info.totalDays)}`
      : "";
  const scorePart =
    typeof info.score === "number" && Number.isFinite(info.score)
      ? `, score ${formatNumberEn(info.score)}`
      : "";
  return `${actPrefix}Day ${day}${totalPart}${scorePart}`;
}

/** Format a concise screen-reader announcement for an Episode chapter transition. */
export function formatEpisodeChapterAnnouncement(info: EpisodeChapterAnnouncement): string {
  const epPart =
    typeof info.episodeNumber === "number" && Number.isFinite(info.episodeNumber)
      ? `Episode ${Math.round(info.episodeNumber)}, `
      : "";
  const totalPart =
    typeof info.totalChapters === "number" && Number.isFinite(info.totalChapters) && info.totalChapters > 0
      ? ` of ${Math.round(info.totalChapters)}`
      : "";
  const title = info.title.trim();
  const titlePart = title ? `: ${title}` : "";
  const daysPart =
    info.days && Number.isFinite(info.days[0]) && Number.isFinite(info.days[1])
      ? ` (Days ${Math.round(info.days[0])} to ${Math.round(info.days[1])})`
      : "";
  return `${epPart}Chapter ${Math.max(1, Math.round(info.chapterIndex))}${totalPart}${titlePart}${daysPart}`;
}

/** Format a concise screen-reader announcement for focusing an Agent Player Card. */
export function formatAgentFocusAnnouncement(info: AgentFocusAnnouncement): string {
  const name = info.name.trim() || info.seat?.trim() || "Citizen";
  const parts: string[] = [`Agent ${name}`];
  if (typeof info.rank === "number" && Number.isFinite(info.rank)) {
    const rankStr =
      typeof info.totalAgents === "number" && Number.isFinite(info.totalAgents) && info.totalAgents > 0
        ? `rank ${Math.round(info.rank)} of ${Math.round(info.totalAgents)}`
        : `rank ${Math.round(info.rank)}`;
    parts.push(rankStr);
  }
  if (info.archetype && info.archetype.trim()) {
    parts.push(info.archetype.trim());
  }
  if (info.state && info.state.trim()) {
    const key = info.state.trim().toLowerCase();
    parts.push(AGENT_STATE_LABELS[key] ?? info.state.trim());
  }
  return parts.join(", ");
}

/** Format a concise screen-reader announcement for switching between platform rooms. */
export function formatScreenSwitchAnnouncement(screen: EriduScreenId | string, detail?: string): string {
  const norm = String(screen || "").trim().toLowerCase();
  const label = SCREEN_LABELS[norm] ?? (norm ? norm.charAt(0).toUpperCase() + norm.slice(1) : "Explore");
  const cleanDetail = detail?.trim();
  return cleanDetail ? `Switched to ${label}: ${cleanDetail}` : `Switched to ${label}`;
}

function applyVisuallyHiddenStyle(el: HTMLElement): void {
  const style = el.style as unknown as Record<string, string>;
  if (!style) return;
  style.position = "fixed";
  style.width = "1px";
  style.height = "1px";
  style.padding = "0";
  style.margin = "-1px";
  style.overflow = "hidden";
  style.clip = "rect(0, 0, 0, 0)";
  style.clipPath = "inset(50%)";
  style.whiteSpace = "nowrap";
  style.border = "0";
  style.pointerEvents = "none";
}

function createLiveRegionElement(
  doc: Document,
  politeness: LivePoliteness,
  idPrefix: string,
): HTMLElement {
  const el = doc.createElement("div");
  el.setAttribute("id", `${idPrefix}-${politeness}`);
  el.setAttribute("role", politeness === "assertive" ? "alert" : "status");
  el.setAttribute("aria-live", politeness);
  el.setAttribute("aria-atomic", "true");
  el.setAttribute("aria-relevant", "additions text");
  el.setAttribute("data-eridu-live", politeness);
  applyVisuallyHiddenStyle(el);
  return el;
}

/**
 * Create a polite + assertive ARIA live-region announcer for Project ERiDU.
 * Safe in headless/SSR environments where `document` is absent.
 */
export function createLiveAnnouncer(options: LiveAnnouncerOptions = {}): LiveAnnouncer {
  const idPrefix = options.idPrefix?.trim() || "eridu-live";
  const clearDelayMs = Math.max(0, Math.round(options.clearDelayMs ?? 0));

  let destroyed = false;
  let politeEl: HTMLElement | null = null;
  let assertiveEl: HTMLElement | null = null;
  let lastAnnouncement: LiveAnnouncementRecord | null = null;
  const timers: Record<LivePoliteness, ReturnType<typeof setTimeout> | null> = {
    polite: null,
    assertive: null,
  };

  const ensureRegions = (): void => {
    if (destroyed) return;
    if (politeEl && assertiveEl) return;
    if (typeof document === "undefined") return;
    const host = options.root ?? document.body;
    if (!host) return;

    politeEl = createLiveRegionElement(document, "polite", idPrefix);
    assertiveEl = createLiveRegionElement(document, "assertive", idPrefix);
    host.appendChild(politeEl);
    host.appendChild(assertiveEl);
  };

  // Mount eagerly when DOM is ready so screen readers register regions before first announcement.
  ensureRegions();

  const clearTimer = (politeness: LivePoliteness): void => {
    const t = timers[politeness];
    if (t !== null) {
      clearTimeout(t);
      timers[politeness] = null;
    }
  };

  const announce = (message: string, politeness: LivePoliteness = "polite"): string => {
    const normalized = String(message ?? "").replace(/\s+/g, " ").trim();
    if (!normalized || destroyed) return "";

    ensureRegions();
    clearTimer(politeness);

    const target = politeness === "assertive" ? assertiveEl : politeEl;
    lastAnnouncement = { text: normalized, politeness };

    if (!target) return normalized;

    if (clearDelayMs > 0) {
      target.textContent = "";
      timers[politeness] = setTimeout(() => {
        timers[politeness] = null;
        if (!destroyed) {
          target.textContent = normalized;
        }
      }, clearDelayMs);
    } else {
      if (target.textContent === normalized) {
        target.textContent = "";
      }
      target.textContent = normalized;
    }

    return normalized;
  };

  return {
    announce,
    announcePolite: (message: string) => announce(message, "polite"),
    announceAssertive: (message: string) => announce(message, "assertive"),
    announceDayChange: (info: DayChangeAnnouncement, politeness: LivePoliteness = "polite") =>
      announce(formatDayChangeAnnouncement(info), politeness),
    announceEpisodeChapter: (info: EpisodeChapterAnnouncement, politeness: LivePoliteness = "polite") =>
      announce(formatEpisodeChapterAnnouncement(info), politeness),
    announceAgentFocus: (info: AgentFocusAnnouncement, politeness: LivePoliteness = "polite") =>
      announce(formatAgentFocusAnnouncement(info), politeness),
    announceScreenSwitch: (
      screen: EriduScreenId | string,
      detail?: string,
      politeness: LivePoliteness = "polite",
    ) => announce(formatScreenSwitchAnnouncement(screen, detail), politeness),
    clear(): void {
      clearTimer("polite");
      clearTimer("assertive");
      if (politeEl) politeEl.textContent = "";
      if (assertiveEl) assertiveEl.textContent = "";
    },
    getLastAnnouncement(): LiveAnnouncementRecord | null {
      return lastAnnouncement;
    },
    getRegions() {
      return { polite: politeEl, assertive: assertiveEl };
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      clearTimer("polite");
      clearTimer("assertive");
      politeEl?.remove();
      assertiveEl?.remove();
      politeEl = null;
      assertiveEl = null;
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Accessible Modal Focus Trap & Restoration
// ---------------------------------------------------------------------------

export interface TrapFocusOptions {
  /** Preferred element to focus immediately inside `containerEl`. */
  initialFocus?: HTMLElement | null;
  /** Explicit element to restore focus to on `release()` (defaults to `document.activeElement`). */
  returnFocusTo?: HTMLElement | null;
  /** Whether `release()` restores focus to the trigger element (default `true`). */
  restoreFocus?: boolean;
  /** Optional handler invoked when `Escape` is pressed while the focus trap is active. */
  onEscape?: (event: KeyboardEvent) => void;
  /** Optional document override (defaults to `containerEl.ownerDocument ?? globalThis.document`). */
  doc?: Document | null;
}

export interface FocusTrapHandle {
  release(): void;
  getFocusableElements(): HTMLElement[];
  focusFirst(): void;
  isActive(): boolean;
}

const FOCUSABLE_TAG_NAMES = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"]);

/** Returns true when `target` is a text input, select, textarea, or contentEditable region. */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (k: string) => string | null };
  if (el.isContentEditable || el.getAttribute?.("contenteditable") === "true") return true;
  const tag = (el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isNodeInside(container: Node, candidate: Node | null): boolean {
  if (!candidate) return false;
  if (typeof (container as { contains?: (n: Node | null) => boolean }).contains === "function") {
    return container.contains(candidate);
  }
  let cur: Node | null = candidate;
  while (cur) {
    if (cur === container) return true;
    cur = cur.parentNode;
  }
  return false;
}

function isElementHidden(el: HTMLElement): boolean {
  if (typeof el.hasAttribute === "function") {
    if (el.hasAttribute("hidden") || el.hasAttribute("inert")) return true;
  }
  if (typeof el.getAttribute === "function" && el.getAttribute("aria-hidden") === "true") {
    return true;
  }
  const style = el.style as { display?: string; visibility?: string } | undefined;
  if (style?.display === "none" || style?.visibility === "hidden") return true;
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    try {
      const computed = window.getComputedStyle(el);
      if (computed && (computed.display === "none" || computed.visibility === "hidden")) {
        return true;
      }
    } catch {
      // Ignore synthetic elements unsupported by window.getComputedStyle
    }
  }
  return false;
}

function isElementFocusable(el: HTMLElement): boolean {
  if (isElementHidden(el)) return false;

  const disabled =
    Boolean((el as HTMLButtonElement).disabled) ||
    (typeof el.hasAttribute === "function" && el.hasAttribute("disabled"));
  if (disabled) return false;

  const rawTabIndex = typeof el.getAttribute === "function" ? el.getAttribute("tabindex") : null;
  if (rawTabIndex !== null) {
    const parsed = Number.parseInt(rawTabIndex, 10);
    if (Number.isNaN(parsed) || parsed < 0) return false;
    return true;
  }

  const tag = (el.tagName || "").toUpperCase();
  if (tag === "A" || tag === "AREA") {
    return typeof el.hasAttribute === "function" && el.hasAttribute("href");
  }
  if (tag === "INPUT") {
    const inputType = (el.getAttribute?.("type") ?? (el as HTMLInputElement).type ?? "").toLowerCase();
    return inputType !== "hidden";
  }
  if (FOCUSABLE_TAG_NAMES.has(tag)) {
    return true;
  }
  if (
    (el as { isContentEditable?: boolean }).isContentEditable ||
    (typeof el.getAttribute === "function" &&
      el.hasAttribute("contenteditable") &&
      el.getAttribute("contenteditable") !== "false")
  ) {
    return true;
  }

  return false;
}

/**
 * Return all visible, enabled, keyboard-focusable descendant elements inside `containerEl`
 * in DOM tree order. Works reliably across real browsers and minimal DOM shims.
 */
export function getFocusableElements(containerEl: HTMLElement | null): HTMLElement[] {
  if (!containerEl) return [];
  const results: HTMLElement[] = [];

  const visit = (node: Node) => {
    const children = node.childNodes;
    if (!children) return;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child || child.nodeType !== 1) continue;
      const el = child as HTMLElement;
      if (isElementHidden(el)) continue;
      if (isElementFocusable(el)) {
        results.push(el);
      }
      visit(el);
    }
  };

  visit(containerEl);
  return results;
}

function safeFocus(el: HTMLElement | null | undefined): void {
  if (!el || typeof el.focus !== "function") return;
  try {
    el.focus();
  } catch {
    // Ignore detached or non-focusable targets
  }
}

/**
 * Trap keyboard focus (`Tab` / `Shift+Tab` + optional `Escape`) inside `containerEl`
 * and restore focus to the previously focused element when `release()` is called.
 */
export function trapFocus(
  containerEl: HTMLElement | null,
  options: TrapFocusOptions = {},
): FocusTrapHandle {
  const doc = options.doc ?? containerEl?.ownerDocument ?? (typeof document !== "undefined" ? document : null);

  if (!containerEl || !doc) {
    return {
      release() {},
      getFocusableElements: () => [],
      focusFirst() {},
      isActive: () => false,
    };
  }

  let active = true;
  const restoreFocus = options.restoreFocus !== false;
  const previousFocused =
    options.returnFocusTo ?? ((doc.activeElement as HTMLElement | null) ?? null);

  let addedTempTabIndex = false;
  if (typeof containerEl.hasAttribute === "function" && !containerEl.hasAttribute("tabindex")) {
    containerEl.setAttribute("tabindex", "-1");
    addedTempTabIndex = true;
  }

  const focusFirst = (): void => {
    if (!active) return;
    if (
      options.initialFocus &&
      isNodeInside(containerEl, options.initialFocus) &&
      isElementFocusable(options.initialFocus)
    ) {
      safeFocus(options.initialFocus);
      return;
    }
    const focusables = getFocusableElements(containerEl);
    if (focusables.length > 0) {
      safeFocus(focusables[0]);
    } else {
      safeFocus(containerEl);
    }
  };

  // Move focus inside the container immediately if not already inside (or if explicit initialFocus requested).
  const currentActive = doc.activeElement as HTMLElement | null;
  if (options.initialFocus || !isNodeInside(containerEl, currentActive)) {
    focusFirst();
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!active) return;

    if (event.key === "Escape" && options.onEscape) {
      event.preventDefault();
      event.stopPropagation();
      options.onEscape(event);
      return;
    }

    if (event.key !== "Tab") return;

    const focusables = getFocusableElements(containerEl);
    if (focusables.length === 0) {
      event.preventDefault();
      safeFocus(containerEl);
      return;
    }

    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const activeEl = doc.activeElement as HTMLElement | null;
    const inside = isNodeInside(containerEl, activeEl);

    if (event.shiftKey) {
      if (!inside || activeEl === first || activeEl === containerEl) {
        event.preventDefault();
        safeFocus(last);
      }
    } else {
      if (!inside || activeEl === last) {
        event.preventDefault();
        safeFocus(first);
      }
    }
  };

  const onFocusIn = (event: FocusEvent): void => {
    if (!active) return;
    const target = event.target as Node | null;
    if (target && !isNodeInside(containerEl, target)) {
      focusFirst();
    }
  };

  doc.addEventListener("keydown", onKeyDown as EventListener, true);
  doc.addEventListener("focusin", onFocusIn as EventListener, true);

  return {
    release(): void {
      if (!active) return;
      active = false;
      doc.removeEventListener("keydown", onKeyDown as EventListener, true);
      doc.removeEventListener("focusin", onFocusIn as EventListener, true);
      if (addedTempTabIndex && typeof containerEl.removeAttribute === "function") {
        containerEl.removeAttribute("tabindex");
      }
      if (restoreFocus && previousFocused) {
        const connected = (previousFocused as { isConnected?: boolean }).isConnected;
        if (connected !== false) {
          safeFocus(previousFocused);
        }
      }
    },
    getFocusableElements: () => getFocusableElements(containerEl),
    focusFirst,
    isActive: () => active,
  };
}

/**
 * Preact hook wrapping `trapFocus` for declarative dialogs, sheets, and overlays.
 */
export function useFocusTrap(
  containerRef: { current: HTMLElement | null },
  active: boolean,
  options: Omit<TrapFocusOptions, "initialFocus"> & {
    initialFocusRef?: { current: HTMLElement | null };
  } = {},
): void {
  const { onEscape, restoreFocus, returnFocusTo, doc, initialFocusRef } = options;

  useEffect(() => {
    if (!active || !containerRef.current) return;
    const handle = trapFocus(containerRef.current, {
      initialFocus: initialFocusRef?.current ?? null,
      onEscape,
      restoreFocus,
      returnFocusTo,
      doc,
    });
    return () => {
      handle.release();
    };
  }, [active, containerRef, doc, initialFocusRef, onEscape, restoreFocus, returnFocusTo]);
}

// ---------------------------------------------------------------------------
// 4. Canonical Project ERiDU Keyboard Shortcuts Registry
// ---------------------------------------------------------------------------

export type ShortcutCategoryId = "navigation" | "playback" | "episode" | "lenses";

export type ShortcutScope = "global" | "explore" | "watch" | "roster" | "modal";

export type ShortcutKeyJoin = "single" | "sequence" | "or" | "combo";

export interface ShortcutCategoryMeta {
  id: ShortcutCategoryId;
  label: string;
  description: string;
}

export interface EriduShortcut {
  id: string;
  category: ShortcutCategoryId;
  keys: readonly string[];
  keyJoin: ShortcutKeyJoin;
  label: string;
  description: string;
  scope: ShortcutScope;
  keywords: readonly string[];
}

export interface ShortcutGroup {
  category: ShortcutCategoryMeta;
  items: readonly EriduShortcut[];
}

export const SHORTCUT_CATEGORIES: readonly ShortcutCategoryMeta[] = Object.freeze([
  {
    id: "navigation",
    label: "Room & navigation",
    description: "Switch rooms, open the Citizens roster, and browse the Branch Atlas",
  },
  {
    id: "playback",
    label: "Playback",
    description: "Control playback, day stepping, chapter jumps, and simulation speed",
  },
  {
    id: "episode",
    label: "Episode",
    description: "Step inside documentary moments, captions, audio, and exit controls",
  },
  {
    id: "lenses",
    label: "Observatory lenses",
    description: "Toggle analytical 3D city lenses across districts, policies, and trade",
  },
]);

/**
 * Complete canonical keyboard command registry for Open Eridu / Project ERiDU.
 * Grounded in Blueprint §1.3 (rooms), §2.3 (Episode player), §3.2 (Player cards & Roster),
 * and Explore observatory lenses (`1`..`6`).
 */
export const ERIDU_SHORTCUTS: readonly EriduShortcut[] = Object.freeze([
  // ── Room & navigation ──────────────────────────────────────────────────
  {
    id: "nav.watch",
    category: "navigation",
    keys: ["g", "w"],
    keyJoin: "sequence",
    label: "Go to Watch",
    description: "Open the Episode player room",
    scope: "global",
    keywords: ["room", "screen", "episode", "cinema", "documentary", "gw"],
  },
  {
    id: "nav.explore",
    category: "navigation",
    keys: ["g", "e"],
    keyJoin: "sequence",
    label: "Go to Explore",
    description: "Open the 3D city observatory",
    scope: "global",
    keywords: ["room", "screen", "observatory", "city", "map", "ge"],
  },
  {
    id: "nav.research",
    category: "navigation",
    keys: ["g", "r"],
    keyJoin: "sequence",
    label: "Go to Research",
    description: "Open empirical figures and model cards",
    scope: "global",
    keywords: ["room", "screen", "findings", "figures", "models", "paper", "gr"],
  },
  {
    id: "nav.studio",
    category: "navigation",
    keys: ["g", "s"],
    keyJoin: "sequence",
    label: "Go to Studio",
    description: "Open Director, Blueprint Studio, City Craft, and Photo mode",
    scope: "global",
    keywords: ["room", "screen", "director", "blueprint", "craft", "photo", "creator", "gs"],
  },
  {
    id: "nav.roster",
    category: "navigation",
    keys: ["G"],
    keyJoin: "single",
    label: "Citizens roster",
    description: "Open the full-screen agent player card gallery",
    scope: "explore",
    keywords: ["agents", "cards", "citizens", "gallery", "directory", "shift+g"],
  },
  {
    id: "nav.atlas",
    category: "navigation",
    keys: ["B"],
    keyJoin: "single",
    label: "Branch Atlas",
    description: "Open the simulation archive and world switcher",
    scope: "explore",
    keywords: ["branches", "archive", "worlds", "runs", "runs selector", "board", "atlas"],
  },
  {
    id: "nav.shortcuts",
    category: "navigation",
    keys: ["?"],
    keyJoin: "single",
    label: "Keyboard shortcuts",
    description: "Open or close this command reference overlay",
    scope: "global",
    keywords: ["help", "commands", "keys", "palette", "reference", "question"],
  },

  // ── Playback ───────────────────────────────────────────────────────────
  {
    id: "playback.toggle",
    category: "playback",
    keys: ["Space"],
    keyJoin: "single",
    label: "Play or pause",
    description: "Toggle simulation timeline or episode playback",
    scope: "global",
    keywords: ["spacebar", "pause", "resume", "play", "timeline"],
  },
  {
    id: "playback.step-horizontal",
    category: "playback",
    keys: ["←", "→"],
    keyJoin: "or",
    label: "Step day, scrub 10 s, or cycle agents",
    description: "Step one day in Explore, jump 10 seconds in Watch, or step ranked agent cards",
    scope: "global",
    keywords: ["left", "right", "arrow", "<-", "->", "scrub", "day", "seek", "agent", "rank"],
  },
  {
    id: "playback.step-vertical",
    category: "playback",
    keys: ["↑", "↓"],
    keyJoin: "or",
    label: "Previous or next chapter",
    description: "Jump between chapters in Watch or move across rows",
    scope: "watch",
    keywords: ["up", "down", "arrow", "chapter", "navigate", "list"],
  },
  {
    id: "playback.speed-1",
    category: "playback",
    keys: ["1"],
    keyJoin: "single",
    label: "Playback speed 1×",
    description: "Set timeline playback speed to 1×",
    scope: "explore",
    keywords: ["speed", "rate", "tempo", "1x", "normal", "slow"],
  },
  {
    id: "playback.speed-2",
    category: "playback",
    keys: ["2"],
    keyJoin: "single",
    label: "Playback speed 2×",
    description: "Set timeline playback speed to 2×",
    scope: "explore",
    keywords: ["speed", "rate", "tempo", "2x", "fast"],
  },
  {
    id: "playback.speed-3",
    category: "playback",
    keys: ["3"],
    keyJoin: "single",
    label: "Playback speed 4×",
    description: "Set timeline playback speed to 4×",
    scope: "explore",
    keywords: ["speed", "rate", "tempo", "3x", "4x", "faster"],
  },
  {
    id: "playback.speed-4",
    category: "playback",
    keys: ["4"],
    keyJoin: "single",
    label: "Playback speed 8×",
    description: "Set timeline playback speed to 8×",
    scope: "explore",
    keywords: ["speed", "rate", "tempo", "4x", "8x", "fastest", "max"],
  },

  // ── Episode ────────────────────────────────────────────────────────────
  {
    id: "episode.step-inside",
    category: "episode",
    keys: ["Enter"],
    keyJoin: "single",
    label: "Step inside this moment",
    description: "Pause the episode, unlock the 3D camera, and inspect the active day and agent",
    scope: "watch",
    keywords: ["return", "inspect", "explore", "camera", "moment", "watch"],
  },
  {
    id: "episode.captions",
    category: "episode",
    keys: ["C"],
    keyJoin: "single",
    label: "Toggle captions",
    description: "Show or hide the subtitle rail during episode playback",
    scope: "watch",
    keywords: ["subtitles", "cc", "narration", "transcript", "text"],
  },
  {
    id: "episode.mute",
    category: "episode",
    keys: ["M"],
    keyJoin: "single",
    label: "Mute or unmute audio",
    description: "Toggle episode voiceover and Dawn soundscape audio",
    scope: "watch",
    keywords: ["sound", "audio", "volume", "silence", "dawn", "voice"],
  },
  {
    id: "episode.exit",
    category: "episode",
    keys: ["Esc"],
    keyJoin: "single",
    label: "Leave episode or close overlay",
    description: "Exit Watch mode or dismiss the active dialog, sheet, or selection",
    scope: "global",
    keywords: ["escape", "close", "dismiss", "exit", "back", "leave"],
  },

  // ── Observatory lenses (1..6) ──────────────────────────────────────────
  {
    id: "lens.city",
    category: "lenses",
    keys: ["1"],
    keyJoin: "single",
    label: "City lens",
    description: "Switch to the sunlit 3D coastal city view",
    scope: "explore",
    keywords: ["lens", "view", "3d", "coastal", "architecture", "harbor"],
  },
  {
    id: "lens.agents",
    category: "lenses",
    keys: ["2"],
    keyJoin: "single",
    label: "Agents lens",
    description: "Highlight agent districts, house crests, and dialogue",
    scope: "explore",
    keywords: ["lens", "view", "citizens", "messages", "conversations", "districts"],
  },
  {
    id: "lens.policies",
    category: "lenses",
    keys: ["3"],
    keyJoin: "single",
    label: "Policies lens",
    description: "Inspect autonomous policy circuits, firings, and rule graphs",
    scope: "explore",
    keywords: ["lens", "view", "rules", "automation", "programs", "circuits"],
  },
  {
    id: "lens.signals",
    category: "lenses",
    keys: ["4"],
    keyJoin: "single",
    label: "Signals lens",
    description: "Display signal channels, sensors, and trigger conditions",
    scope: "explore",
    keywords: ["lens", "view", "channels", "triggers", "alerts", "telemetry"],
  },
  {
    id: "lens.trade",
    category: "lenses",
    keys: ["5"],
    keyJoin: "single",
    label: "Trade lens",
    description: "Trace goods corridors, carts, market orders, and policy transfers",
    scope: "explore",
    keywords: ["lens", "view", "goods", "carts", "economy", "market", "routes"],
  },
  {
    id: "lens.awake",
    category: "lenses",
    keys: ["6"],
    keyJoin: "single",
    label: "Awake lens",
    description: "Contrast awake minds against sleeping automated districts",
    scope: "explore",
    keywords: ["lens", "view", "sleep", "deliberation", "llm", "quiet", "curtain"],
  },
]);

const CATEGORY_BY_ID: ReadonlyMap<ShortcutCategoryId, ShortcutCategoryMeta> = new Map(
  SHORTCUT_CATEGORIES.map((c) => [c.id, c]),
);

/** Format a shortcut's keycap sequence for plain-text or `aria-label` output. */
export function formatShortcutKeys(shortcut: Pick<EriduShortcut, "keys" | "keyJoin">): string {
  if (shortcut.keys.length <= 1) return shortcut.keys[0] ?? "";
  switch (shortcut.keyJoin) {
    case "sequence":
      return shortcut.keys.join(" then ");
    case "or":
      return shortcut.keys.join(" / ");
    case "combo":
      return shortcut.keys.join(" + ");
    default:
      return shortcut.keys.join(" ");
  }
}

/**
 * Filter shortcuts by free-text query across keys, labels, descriptions, categories, scopes,
 * and alias keywords (every space-separated token must match).
 */
export function filterShortcuts(
  query: string,
  shortcuts: readonly EriduShortcut[] = ERIDU_SHORTCUTS,
): EriduShortcut[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...shortcuts];

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return shortcuts.filter((item) => {
    const cat = CATEGORY_BY_ID.get(item.category);
    const haystack = [
      item.id,
      item.label,
      item.description,
      item.scope,
      item.category,
      cat?.label ?? "",
      item.keys.join(" "),
      formatShortcutKeys(item),
      ...item.keywords,
    ]
      .join(" ")
      .toLowerCase();

    return tokens.every((tok) => haystack.includes(tok));
  });
}

/**
 * Group a list of shortcuts in canonical `SHORTCUT_CATEGORIES` display order,
 * omitting any empty categories.
 */
export function groupShortcutsByCategory(
  shortcuts: readonly EriduShortcut[] = ERIDU_SHORTCUTS,
): ShortcutGroup[] {
  const byCategory = new Map<ShortcutCategoryId, EriduShortcut[]>();
  for (const item of shortcuts) {
    let list = byCategory.get(item.category);
    if (!list) {
      list = [];
      byCategory.set(item.category, list);
    }
    list.push(item);
  }

  const groups: ShortcutGroup[] = [];
  for (const category of SHORTCUT_CATEGORIES) {
    const items = byCategory.get(category.id);
    if (items && items.length > 0) {
      groups.push({ category, items });
    }
  }
  return groups;
}
