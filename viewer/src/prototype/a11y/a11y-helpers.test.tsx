import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ERIDU_SHORTCUTS,
  REDUCED_MOTION_MEDIA_QUERY,
  SHORTCUT_CATEGORIES,
  createLiveAnnouncer,
  filterShortcuts,
  formatAgentFocusAnnouncement,
  formatDayChangeAnnouncement,
  formatEpisodeChapterAnnouncement,
  formatScreenSwitchAnnouncement,
  formatShortcutKeys,
  getFocusableElements,
  groupShortcutsByCategory,
  isEditableEventTarget,
  prefersReducedMotion,
  subscribeReducedMotion,
  trapFocus,
  useReducedMotion,
} from "./a11y-helpers";
import { KeyboardShortcutsModal } from "./keyboard-shortcuts-modal";

// ---------------------------------------------------------------------------
// Minimal zero-dependency interactive DOM shim for Preact 11 + Focus/Keyboard tests
// ---------------------------------------------------------------------------

type Listener = (ev: FakeEvent) => void;

interface FakeEvent {
  type: string;
  target: unknown;
  currentTarget?: unknown;
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function makeEvent(
  type: string,
  target: unknown = null,
  extra: Partial<Pick<FakeEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">> = {},
): FakeEvent {
  const ev: FakeEvent = {
    type,
    target,
    ...extra,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
    stopPropagation() {
      ev.propagationStopped = true;
    },
  };
  return ev;
}

class FakeNode {
  nodeType: number;
  nodeName: string;
  ownerDocument: FakeDocument;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  private _data = "";
  listeners = new Map<string, Set<Listener>>();

  constructor(doc: FakeDocument, nodeType: number, nodeName: string, data = "") {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this._data = data;
  }

  get data(): string {
    return this._data;
  }
  set data(v: string) {
    this._data = String(v ?? "");
  }
  get nodeValue(): string {
    return this._data;
  }
  set nodeValue(v: string) {
    this._data = String(v ?? "");
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }
  get textContent(): string {
    if (this.nodeType === 3) return this._data;
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    if (this.nodeType === 3) {
      this._data = String(v ?? "");
    } else {
      for (const c of this.childNodes) c.parentNode = null;
      this.childNodes = v ? [new FakeNode(this.ownerDocument, 3, "#text", String(v))] : [];
      for (const c of this.childNodes) c.parentNode = this;
    }
  }
  get isConnected(): boolean {
    let cur: FakeNode | null = this;
    while (cur) {
      if (cur === this.ownerDocument.body) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  contains(other: FakeNode | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  appendChild<T extends FakeNode>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore<T extends FakeNode>(child: T, ref: FakeNode | null): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    if (!ref) {
      this.childNodes.push(child);
      return child;
    }
    const idx = this.childNodes.indexOf(ref);
    if (idx < 0) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild<T extends FakeNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: FakeEvent): boolean {
    if (!ev.target) ev.target = this;
    const pathNodes: FakeNode[] = [];
    let cur: FakeNode | null = this;
    while (cur) {
      pathNodes.push(cur);
      cur = cur.parentNode;
    }

    // Capture phase on document first
    const docListeners = this.ownerDocument.listeners.get(ev.type);
    if (docListeners) {
      ev.currentTarget = this.ownerDocument;
      for (const fn of [...docListeners]) {
        if (ev.propagationStopped) break;
        fn.call(this.ownerDocument, ev);
      }
    }

    // Target + bubble phase along DOM ancestors
    for (const node of pathNodes) {
      if (ev.propagationStopped) break;
      const set = node.listeners.get(ev.type);
      if (set) {
        ev.currentTarget = node;
        for (const fn of [...set]) {
          if (ev.propagationStopped) break;
          fn.call(node, ev);
        }
      }
    }
    return !ev.defaultPrevented;
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  localName: string;
  namespaceURI: string | null;
  attributes = new Map<string, string>();
  style: Record<string, string | number | ((k: string, v: string) => void)>;
  disabled = false;
  value = "";
  type = "";
  isContentEditable = false;

  constructor(doc: FakeDocument, tag: string, ns: string | null = null) {
    super(doc, 1, ns ? tag : tag.toUpperCase());
    this.tagName = ns ? tag : tag.toUpperCase();
    this.localName = tag.toLowerCase();
    this.namespaceURI = ns;
    const styleObj: Record<string, string | number | ((k: string, v: string) => void)> = {
      setProperty(k: string, v: string) {
        styleObj[k] = v;
      },
    };
    this.style = styleObj;
  }

  get className(): string {
    return this.attributes.get("class") ?? "";
  }
  set className(v: string) {
    this.attributes.set("class", String(v ?? ""));
  }
  get tabIndex(): number {
    const raw = this.attributes.get("tabindex");
    return raw != null ? Number.parseInt(raw, 10) : -1;
  }
  set tabIndex(v: number) {
    this.attributes.set("tabindex", String(v));
  }

  setAttribute(name: string, value: string): void {
    const str = String(value);
    this.attributes.set(name, str);
    if (name === "disabled") this.disabled = true;
    if (name === "type") this.type = str;
    if (name === "value") this.value = str;
    if (name === "contenteditable") this.isContentEditable = str !== "false";
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? (this.attributes.get(name) ?? "") : null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === "disabled") this.disabled = false;
    if (name === "contenteditable") this.isContentEditable = false;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
    this.ownerDocument.dispatchEvent(makeEvent("focusin", this));
  }

  click(): void {
    if (this.disabled) return;
    this.dispatchEvent(makeEvent("click", this));
  }

  inputText(nextValue: string): void {
    this.value = nextValue;
    this.dispatchEvent(makeEvent("input", this));
  }

  private matchesSimple(selector: string): boolean {
    const tokens = selector.match(/(?:\[[^\]]+\]|\.[A-Za-z0-9_-]+|[A-Za-z0-9_-]+)/g) ?? [];
    for (const tok of tokens) {
      if (tok.startsWith("[")) {
        const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(tok);
        if (!m) return false;
        const attr = m[1]!;
        const val = m[2];
        if (val === undefined) {
          if (!this.hasAttribute(attr)) return false;
        } else if (this.getAttribute(attr) !== val) {
          return false;
        }
      } else if (tok.startsWith(".")) {
        const cls = tok.slice(1);
        const list = this.className.split(/\s+/).filter(Boolean);
        if (!list.includes(cls)) return false;
      } else {
        if (this.localName !== tok.toLowerCase()) return false;
      }
    }
    return tokens.length > 0;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeNode) => {
      for (const child of node.childNodes) {
        if (child instanceof FakeElement) {
          if (child.matchesSimple(selector)) out.push(child);
          visit(child);
        }
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class FakeDocument {
  body: FakeElement;
  activeElement: FakeElement | null = null;
  listeners = new Map<string, Set<Listener>>();

  constructor() {
    this.body = new FakeElement(this, "body");
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(this, tag);
  }

  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(this, tag, ns);
  }

  createTextNode(text: string): FakeNode {
    return new FakeNode(this, 3, "#text", text);
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: FakeEvent): boolean {
    if (!ev.target) ev.target = this.activeElement ?? this.body;
    ev.currentTarget = this;
    const set = this.listeners.get(ev.type);
    if (set) {
      for (const fn of [...set]) {
        if (ev.propagationStopped) break;
        fn.call(this, ev);
      }
    }
    return !ev.defaultPrevented;
  }

  pressKey(key: string, opts: { shiftKey?: boolean; target?: FakeNode } = {}): FakeEvent {
    const target = opts.target ?? this.activeElement ?? this.body;
    const ev = makeEvent("keydown", target, { key, shiftKey: Boolean(opts.shiftKey) });
    target.dispatchEvent(ev);
    return ev;
  }
}

function installFakeDom() {
  const doc = new FakeDocument();
  const root = doc.createElement("div");
  doc.body.appendChild(root);

  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevWin = g.window;
  const prevRaf = g.requestAnimationFrame;
  const prevCancelRaf = g.cancelAnimationFrame;

  g.document = doc;
  g.requestAnimationFrame = (cb: (ts: number) => void) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);

  return {
    doc,
    root,
    cleanup() {
      render(null, root as unknown as Element);
      g.document = prevDoc;
      g.window = prevWin;
      g.requestAnimationFrame = prevRaf;
      g.cancelAnimationFrame = prevCancelRaf;
    },
  };
}

function installMockMatchMedia(initialMatches: boolean, mode: "modern" | "legacy" = "modern") {
  let matches = initialMatches;
  const listeners = new Set<(ev: { matches: boolean; media: string }) => void>();

  const mql =
    mode === "modern"
      ? {
          get matches() {
            return matches;
          },
          media: REDUCED_MOTION_MEDIA_QUERY,
          addEventListener: vi.fn((type: string, fn: (ev: { matches: boolean; media: string }) => void) => {
            if (type === "change") listeners.add(fn);
          }),
          removeEventListener: vi.fn((type: string, fn: (ev: { matches: boolean; media: string }) => void) => {
            if (type === "change") listeners.delete(fn);
          }),
        }
      : {
          get matches() {
            return matches;
          },
          media: REDUCED_MOTION_MEDIA_QUERY,
          addListener: vi.fn((fn: (ev: { matches: boolean; media: string }) => void) => {
            listeners.add(fn);
          }),
          removeListener: vi.fn((fn: (ev: { matches: boolean; media: string }) => void) => {
            listeners.delete(fn);
          }),
        };

  const matchMedia = vi.fn((query: string) => {
    expect(query).toBe(REDUCED_MOTION_MEDIA_QUERY);
    return mql;
  });

  const g = globalThis as Record<string, unknown>;
  const win = (g.window as Record<string, unknown> | undefined) ?? {};
  g.window = { ...win, matchMedia };

  return {
    mql,
    matchMedia,
    setMatches(next: boolean) {
      matches = next;
      for (const fn of [...listeners]) {
        fn({ matches: next, media: REDUCED_MOTION_MEDIA_QUERY });
      }
    },
    listenerCount: () => listeners.size,
  };
}

// Preact 11's `preact/hooks` captures `typeof requestAnimationFrame` at module load;
// in Node it schedules `useEffect` via a 100ms RAF_TIMEOUT fallback.
async function flushPreact(): Promise<void> {
  await new Promise((r) => setTimeout(r, 120));
}

// ---------------------------------------------------------------------------
// 1. Canonical ERIDU_SHORTCUTS Registry Tests
// ---------------------------------------------------------------------------

describe("ERIDU_SHORTCUTS canonical keyboard command registry", () => {
  it("defines unique IDs and covers all 4 canonical categories in order", () => {
    const ids = ERIDU_SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ERIDU_SHORTCUTS.length);
    expect(SHORTCUT_CATEGORIES.map((c) => c.id)).toEqual(["navigation", "playback", "episode", "lenses"]);

    const grouped = groupShortcutsByCategory();
    expect(grouped.map((g) => g.category.id)).toEqual(["navigation", "playback", "episode", "lenses"]);
  });

  it("includes every required Navigation, Playback, Episode, and Observatory Lens command", () => {
    const byId = new Map(ERIDU_SHORTCUTS.map((s) => [s.id, s]));

    // Navigation: g w/e/r/s, G Roster, B Atlas, ? Shortcuts
    expect(byId.get("nav.watch")?.keys).toEqual(["g", "w"]);
    expect(byId.get("nav.explore")?.keys).toEqual(["g", "e"]);
    expect(byId.get("nav.research")?.keys).toEqual(["g", "r"]);
    expect(byId.get("nav.studio")?.keys).toEqual(["g", "s"]);
    expect(byId.get("nav.roster")?.keys).toEqual(["G"]);
    expect(byId.get("nav.atlas")?.keys).toEqual(["B"]);
    expect(byId.get("nav.shortcuts")?.keys).toEqual(["?"]);

    // Playback: Space, <-/->, Up/Down, 1..4 speeds
    expect(byId.get("playback.toggle")?.keys).toEqual(["Space"]);
    expect(byId.get("playback.step-horizontal")?.keys).toEqual(["←", "→"]);
    expect(byId.get("playback.step-vertical")?.keys).toEqual(["↑", "↓"]);
    expect(byId.get("playback.speed-1")?.keys).toEqual(["1"]);
    expect(byId.get("playback.speed-2")?.keys).toEqual(["2"]);
    expect(byId.get("playback.speed-3")?.keys).toEqual(["3"]);
    expect(byId.get("playback.speed-4")?.keys).toEqual(["4"]);

    // Episode: Enter Step inside, C Captions, M Mute, Esc
    expect(byId.get("episode.step-inside")?.keys).toEqual(["Enter"]);
    expect(byId.get("episode.captions")?.keys).toEqual(["C"]);
    expect(byId.get("episode.mute")?.keys).toEqual(["M"]);
    expect(byId.get("episode.exit")?.keys).toEqual(["Esc"]);

    // Lenses: 1..6 toggles
    const lenses = ERIDU_SHORTCUTS.filter((s) => s.category === "lenses");
    expect(lenses.map((l) => l.keys[0])).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(lenses.map((l) => l.id)).toEqual([
      "lens.city",
      "lens.agents",
      "lens.policies",
      "lens.signals",
      "lens.trade",
      "lens.awake",
    ]);
  });

  it("formats shortcut key combinations and filters accurately across labels, keys, and aliases", () => {
    expect(formatShortcutKeys({ keys: ["g", "w"], keyJoin: "sequence" })).toBe("g then w");
    expect(formatShortcutKeys({ keys: ["←", "→"], keyJoin: "or" })).toBe("← / →");
    expect(formatShortcutKeys({ keys: ["Shift", "L"], keyJoin: "combo" })).toBe("Shift + L");
    expect(formatShortcutKeys({ keys: ["Space"], keyJoin: "single" })).toBe("Space");

    expect(filterShortcuts("").length).toBe(ERIDU_SHORTCUTS.length);
    expect(filterShortcuts("captions").map((s) => s.id)).toEqual(["episode.captions"]);
    expect(filterShortcuts("<-").map((s) => s.id)).toEqual(["playback.step-horizontal"]);
    expect(filterShortcuts("dawn mute").map((s) => s.id)).toEqual(["episode.mute"]);
    expect(filterShortcuts("atlas").map((s) => s.id)).toEqual(["nav.atlas"]);
    expect(filterShortcuts("roster").map((s) => s.id)).toEqual(["nav.roster"]);
    expect(filterShortcuts("zz-no-match-999")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 2. Reduced Motion Detection & Hook Tests
// ---------------------------------------------------------------------------

describe("prefersReducedMotion, subscribeReducedMotion, and useReducedMotion", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dom.cleanup();
  });

  it("returns false safely when window.matchMedia is unavailable", () => {
    (globalThis as Record<string, unknown>).window = undefined;
    expect(prefersReducedMotion()).toBe(false);
    const unsub = subscribeReducedMotion(vi.fn());
    expect(() => unsub()).not.toThrow();
  });

  it("reads initial matchMedia state and reacts to modern and legacy change events", () => {
    const modern = installMockMatchMedia(true, "modern");
    expect(prefersReducedMotion()).toBe(true);

    const seen: boolean[] = [];
    const unsubModern = subscribeReducedMotion((v) => seen.push(v));
    expect(modern.listenerCount()).toBe(1);
    modern.setMatches(false);
    modern.setMatches(true);
    expect(seen).toEqual([false, true]);
    unsubModern();
    expect(modern.listenerCount()).toBe(0);

    const legacy = installMockMatchMedia(false, "legacy");
    expect(prefersReducedMotion()).toBe(false);
    const legacySeen: boolean[] = [];
    const unsubLegacy = subscribeReducedMotion((v) => legacySeen.push(v));
    expect(legacy.listenerCount()).toBe(1);
    legacy.setMatches(true);
    expect(legacySeen).toEqual([true]);
    unsubLegacy();
    expect(legacy.listenerCount()).toBe(0);
  });

  it("updates Preact components reactively via useReducedMotion() and cleans up on unmount", async () => {
    const mock = installMockMatchMedia(false, "modern");

    function MotionProbe() {
      const reduced = useReducedMotion();
      return <div data-testid="motion-probe">{reduced ? "reduce" : "full"}</div>;
    }

    render(<MotionProbe />, dom.root as unknown as Element);
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="motion-probe"]')?.textContent).toBe("full");
    expect(mock.listenerCount()).toBe(1);

    mock.setMatches(true);
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="motion-probe"]')?.textContent).toBe("reduce");

    render(null, dom.root as unknown as Element);
    await flushPreact();
    expect(mock.listenerCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 3. ARIA Live Announcer Tests
// ---------------------------------------------------------------------------

describe("createLiveAnnouncer polite & assertive ARIA live regions", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.useRealTimers();
    dom.cleanup();
  });

  it("mounts visually-hidden polite and assertive live regions and announces domain transitions", () => {
    const announcer = createLiveAnnouncer({ root: dom.root as unknown as HTMLElement, idPrefix: "test-live" });
    const { polite, assertive } = announcer.getRegions();

    expect(polite).not.toBeNull();
    expect(assertive).not.toBeNull();
    expect(polite?.getAttribute("aria-live")).toBe("polite");
    expect(polite?.getAttribute("role")).toBe("status");
    expect(polite?.getAttribute("aria-atomic")).toBe("true");
    expect(assertive?.getAttribute("aria-live")).toBe("assertive");
    expect(assertive?.getAttribute("role")).toBe("alert");
    expect(assertive?.getAttribute("aria-atomic")).toBe("true");

    // Day change (Act I & Act II)
    const dayMsg = announcer.announceDayChange({ day: 45, totalDays: 100, act: 1, score: 104571 });
    expect(dayMsg).toBe("Day 45 of 100, score 104,571");
    expect(polite?.textContent).toBe(dayMsg);
    expect(assertive?.textContent).toBe("");

    const act2Msg = announcer.announceDayChange({ day: 167, totalDays: 400, act: 2 });
    expect(act2Msg).toBe("Act II, Day 167 of 400");
    expect(polite?.textContent).toBe(act2Msg);

    // Episode chapter transition
    const chMsg = announcer.announceEpisodeChapter({
      episodeNumber: 1,
      chapterIndex: 3,
      totalChapters: 6,
      title: "The day nobody woke",
      days: [44, 46],
    });
    expect(chMsg).toBe("Episode 1, Chapter 3 of 6: The day nobody woke (Days 44 to 46)");
    expect(polite?.textContent).toBe(chMsg);

    // Agent Player Card focus (including Act II removed state -> "Rules running")
    const agentMsg = announcer.announceAgentFocus({
      name: "Aurelia",
      rank: 3,
      totalAgents: 20,
      archetype: "Kiln and bricks",
      state: "automated",
    });
    expect(agentMsg).toBe("Agent Aurelia, rank 3 of 20, Kiln and bricks, Automated");
    expect(polite?.textContent).toBe(agentMsg);

    expect(formatAgentFocusAnnouncement({ name: "Sargon", state: "removed" })).toBe(
      "Agent Sargon, Rules running",
    );

    // Screen switch (polite and assertive)
    const screenMsg = announcer.announceScreenSwitch("watch", "Episode 1");
    expect(screenMsg).toBe("Switched to Watch: Episode 1");
    expect(polite?.textContent).toBe(screenMsg);

    const urgent = announcer.announceAssertive("Connection lost while loading run");
    expect(assertive?.textContent).toBe(urgent);
    expect(announcer.getLastAnnouncement()).toEqual({ text: urgent, politeness: "assertive" });

    // Clear and destroy
    announcer.clear();
    expect(polite?.textContent).toBe("");
    expect(assertive?.textContent).toBe("");

    announcer.destroy();
    expect(dom.root.querySelector('[data-eridu-live="polite"]')).toBeNull();
    expect(dom.root.querySelector('[data-eridu-live="assertive"]')).toBeNull();
    expect(announcer.announce("ignored after destroy")).toBe("");
  });

  it("supports optional clearDelayMs and safe formatting helpers", () => {
    vi.useFakeTimers();
    const announcer = createLiveAnnouncer({
      root: dom.root as unknown as HTMLElement,
      clearDelayMs: 40,
    });
    const { polite } = announcer.getRegions();

    announcer.announcePolite("First update");
    expect(polite?.textContent).toBe("");
    vi.advanceTimersByTime(40);
    expect(polite?.textContent).toBe("First update");

    // Standalone formatter coverage
    expect(formatDayChangeAnnouncement({ day: 1 })).toBe("Day 1");
    expect(formatEpisodeChapterAnnouncement({ chapterIndex: 1, title: "First light" })).toBe(
      "Chapter 1: First light",
    );
    expect(formatScreenSwitchAnnouncement("studio")).toBe("Switched to Studio");

    announcer.destroy();
  });
});

// ---------------------------------------------------------------------------
// 4. Accessible Modal Focus Trap Tests
// ---------------------------------------------------------------------------

describe("trapFocus, getFocusableElements, and isEditableEventTarget", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    dom.cleanup();
  });

  it("traps Tab and Shift+Tab inside container, skips hidden/disabled items, handles Escape, and restores focus", () => {
    const opener = dom.doc.createElement("button");
    opener.textContent = "Open";
    dom.root.appendChild(opener);
    opener.focus();
    expect(dom.doc.activeElement).toBe(opener);

    const modal = dom.doc.createElement("div");
    const firstBtn = dom.doc.createElement("button");
    const disabledBtn = dom.doc.createElement("button");
    disabledBtn.setAttribute("disabled", "");
    const hiddenInput = dom.doc.createElement("input");
    hiddenInput.setAttribute("type", "hidden");
    const hiddenRegion = dom.doc.createElement("div");
    hiddenRegion.setAttribute("aria-hidden", "true");
    const ariaHiddenBtn = dom.doc.createElement("button");
    hiddenRegion.appendChild(ariaHiddenBtn);
    const searchInput = dom.doc.createElement("input");
    searchInput.setAttribute("type", "search");
    const lastBtn = dom.doc.createElement("button");

    modal.appendChild(firstBtn);
    modal.appendChild(disabledBtn);
    modal.appendChild(hiddenInput);
    modal.appendChild(hiddenRegion);
    modal.appendChild(searchInput);
    modal.appendChild(lastBtn);
    dom.root.appendChild(modal);

    const focusables = getFocusableElements(modal as unknown as HTMLElement);
    expect(focusables).toEqual([firstBtn, searchInput, lastBtn]);

    const onEscape = vi.fn();
    const trap = trapFocus(modal as unknown as HTMLElement, { onEscape });
    expect(trap.isActive()).toBe(true);
    expect(dom.doc.activeElement).toBe(firstBtn);

    // Shift+Tab from first wraps to last
    const backEv = dom.doc.pressKey("Tab", { shiftKey: true, target: firstBtn });
    expect(backEv.defaultPrevented).toBe(true);
    expect(dom.doc.activeElement).toBe(lastBtn);

    // Tab from last wraps to first
    const fwdEv = dom.doc.pressKey("Tab", { target: lastBtn });
    expect(fwdEv.defaultPrevented).toBe(true);
    expect(dom.doc.activeElement).toBe(firstBtn);

    // External focus attempt pulls focus back into modal
    opener.focus();
    expect(dom.doc.activeElement).toBe(firstBtn);

    // Escape invokes callback and stops propagation
    const escEv = dom.doc.pressKey("Escape", { target: searchInput });
    expect(escEv.defaultPrevented).toBe(true);
    expect(onEscape).toHaveBeenCalledTimes(1);

    // Release restores focus to opener and is idempotent
    trap.release();
    expect(trap.isActive()).toBe(false);
    expect(dom.doc.activeElement).toBe(opener);
    expect(() => trap.release()).not.toThrow();

    // Editable target detection
    expect(isEditableEventTarget(searchInput as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget(firstBtn as unknown as EventTarget)).toBe(false);
  });

  it("falls back to focusing the container when it has no focusable children", () => {
    const emptyBox = dom.doc.createElement("div");
    dom.root.appendChild(emptyBox);

    const trap = trapFocus(emptyBox as unknown as HTMLElement);
    expect(dom.doc.activeElement).toBe(emptyBox);
    expect(emptyBox.getAttribute("tabindex")).toBe("-1");

    const tabEv = dom.doc.pressKey("Tab", { target: emptyBox });
    expect(tabEv.defaultPrevented).toBe(true);
    expect(dom.doc.activeElement).toBe(emptyBox);

    trap.release();
    expect(emptyBox.hasAttribute("tabindex")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 5. KeyboardShortcutsModal Component & Dawn Design Audit Tests
// ---------------------------------------------------------------------------

describe("KeyboardShortcutsModal (? Dawn-themed Command Reference)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
    installMockMatchMedia(false, "modern");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dom.cleanup();
  });

  it("renders nothing when closed and renders all 4 command groups when open with search focus", async () => {
    const onClose = vi.fn();
    render(<KeyboardShortcutsModal open={false} onClose={onClose} />, dom.root as unknown as Element);
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="keyboard-shortcuts-modal"]')).toBeNull();

    render(
      <KeyboardShortcutsModal open={true} onClose={onClose} theme="light" />,
      dom.root as unknown as Element,
    );
    await flushPreact();

    const dialog = dom.root.querySelector('[data-testid="keyboard-shortcuts-modal"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("role")).toBe("dialog");
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.getAttribute("data-reduced-motion")).toBe("false");

    // All 4 canonical groups rendered
    expect(dom.root.querySelector('[data-testid="ksm-group-navigation"]')).not.toBeNull();
    expect(dom.root.querySelector('[data-testid="ksm-group-playback"]')).not.toBeNull();
    expect(dom.root.querySelector('[data-testid="ksm-group-episode"]')).not.toBeNull();
    expect(dom.root.querySelector('[data-testid="ksm-group-lenses"]')).not.toBeNull();

    // All canonical shortcuts rendered
    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(ERIDU_SHORTCUTS.length);

    // Focus placed automatically in search filter
    const search = dom.root.querySelector('[data-testid="ksm-search"]');
    expect(dom.doc.activeElement).toBe(search);
  });

  it("filters commands live via search input, supports category tabs, and resets empty states", async () => {
    render(
      <KeyboardShortcutsModal open={true} onClose={vi.fn()} theme="dark" />,
      dom.root as unknown as Element,
    );
    await flushPreact();

    const search = dom.root.querySelector('[data-testid="ksm-search"]')!;
    search.inputText("step inside");
    await flushPreact();

    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(1);
    expect(dom.root.querySelector('[data-testid="ksm-shortcut-episode.step-inside"]')).not.toBeNull();
    expect(dom.root.querySelector('[data-testid="ksm-filter-status"]')?.textContent).toContain("1 command");

    // Empty search state + reset filter button
    search.inputText("nonexistent-command-xyz");
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="ksm-empty"]')).not.toBeNull();

    dom.root.querySelector('[data-testid="ksm-reset-filter"]')?.click();
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="ksm-empty"]')).toBeNull();
    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(ERIDU_SHORTCUTS.length);

    // Clear button restores full list and refocuses search
    search.inputText("atlas");
    await flushPreact();
    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(1);
    dom.root.querySelector('[data-testid="ksm-search-clear"]')?.click();
    await flushPreact();
    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(ERIDU_SHORTCUTS.length);
    expect(dom.doc.activeElement).toBe(search);

    // Category tab filtering (Observatory lenses -> 6 lenses) + arrow key navigation
    dom.root.querySelector('[data-testid="ksm-tab-lenses"]')?.click();
    await flushPreact();
    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(6);
    expect(dom.root.querySelector('[data-testid="ksm-group-lenses"]')).not.toBeNull();
    expect(dom.root.querySelector('[data-testid="ksm-group-navigation"]')).toBeNull();

    const lensesTab = dom.root.querySelector('[data-testid="ksm-tab-lenses"]')!;
    dom.doc.pressKey("Home", { target: lensesTab });
    await flushPreact();
    expect(dom.root.querySelectorAll(".ksm-row")).toHaveLength(ERIDU_SHORTCUTS.length);
  });

  it("traps focus inside modal, closes on Esc / close button / backdrop, and restores focus to trigger", async () => {
    const opener = dom.doc.createElement("button");
    opener.textContent = "Shortcuts";
    dom.root.appendChild(opener);
    opener.focus();

    const modalMount = dom.doc.createElement("div");
    dom.root.appendChild(modalMount);

    const onClose = vi.fn();
    const onAnnounce = vi.fn();
    render(
      <KeyboardShortcutsModal open={true} onClose={onClose} onAnnounce={onAnnounce} />,
      modalMount as unknown as Element,
    );
    await flushPreact();

    expect(onAnnounce).toHaveBeenCalledWith("Opened keyboard commands reference");

    // Focus wraps from close button backwards to last tab, and forward from last tab to close button
    const closeBtn = modalMount.querySelector('[data-testid="ksm-close"]')!;
    const lastTab = modalMount.querySelector('[data-testid="ksm-tab-lenses"]')!;
    closeBtn.focus();
    dom.doc.pressKey("Tab", { shiftKey: true, target: closeBtn });
    expect(dom.doc.activeElement).toBe(lastTab);
    dom.doc.pressKey("Tab", { target: lastTab });
    expect(dom.doc.activeElement).toBe(closeBtn);

    // Clicking inside dialog does NOT close; clicking backdrop DOES close
    modalMount.querySelector('[data-testid="keyboard-shortcuts-modal"]')?.click();
    expect(onClose).toHaveBeenCalledTimes(0);
    modalMount.querySelector('[data-testid="ksm-backdrop"]')?.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Pressing Escape calls onClose
    dom.doc.pressKey("Escape");
    expect(onClose).toHaveBeenCalledTimes(2);

    // Closing modal releases trap and restores focus to opener
    render(
      <KeyboardShortcutsModal open={false} onClose={onClose} onAnnounce={onAnnounce} />,
      modalMount as unknown as Element,
    );
    await flushPreact();
    expect(dom.doc.activeElement).toBe(opener);
    expect(onAnnounce).toHaveBeenCalledWith("Closed keyboard commands reference");
  });

  it("honors Owner Dawn Override (#423) and Blueprint §0 copy invariants in rendered modal and registry", async () => {
    render(
      <KeyboardShortcutsModal open={true} onClose={vi.fn()} theme="light" />,
      dom.root as unknown as Element,
    );
    await flushPreact();

    const renderedText = dom.root.textContent;
    expect(renderedText).toContain("Open Eridu · Project ERiDU");
    expect(renderedText).not.toMatch(/OpenERiDU|OpenEridu/);
    expect(renderedText.toLowerCase()).not.toContain("dusk");

    for (const s of ERIDU_SHORTCUTS) {
      const joined = `${s.label} ${s.description} ${s.keywords.join(" ")}`;
      expect(joined).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(joined.toLowerCase()).not.toContain("dusk");
    }
    for (const c of SHORTCUT_CATEGORIES) {
      const joined = `${c.label} ${c.description}`;
      expect(joined).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(joined.toLowerCase()).not.toContain("dusk");
    }
  });
});
