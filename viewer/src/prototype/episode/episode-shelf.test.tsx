import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EpisodeShelf,
  FALLBACK_EPISODE_CATALOG,
  normalizeEpisodeCatalog,
  resolveCatalogLabId,
  type EpisodeCatalogEntry,
} from "./episode-shelf";

// ---------------------------------------------------------------------------
// Minimal zero-dependency DOM shim for Preact 11 in Node Vitest
// ---------------------------------------------------------------------------

type Listener = (ev: FakeEvent) => void;

interface FakeEvent {
  type: string;
  target: unknown;
  currentTarget?: unknown;
  key?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function makeEvent(type: string, init: Partial<FakeEvent> = {}): FakeEvent {
  const ev: FakeEvent = {
    type,
    target: init.target ?? null,
    key: init.key,
    metaKey: init.metaKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    altKey: init.altKey ?? false,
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
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  private _data = "";
  listeners = new Map<string, Set<Listener>>();

  constructor(nodeType: number, nodeName: string, data = "") {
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
      this.childNodes = v ? [new FakeNode(3, "#text", String(v))] : [];
      for (const c of this.childNodes) c.parentNode = this;
    }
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
    ev.currentTarget = this;
    const set = this.listeners.get(ev.type);
    if (set) {
      for (const fn of [...set]) fn.call(this, ev);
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

  constructor(tag: string, ns: string | null = null) {
    super(1, ns ? tag : tag.toUpperCase());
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

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
    if (name === "disabled") this.disabled = true;
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? (this.attributes.get(name) ?? "") : null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === "disabled") this.disabled = false;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  click(): void {
    if (this.disabled) return;
    this.dispatchEvent(makeEvent("click", { target: this }));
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

class FakeWindow {
  listeners = new Map<string, Set<Listener>>();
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
    const set = this.listeners.get(ev.type);
    if (set) {
      for (const fn of [...set]) fn.call(this, ev);
    }
    return !ev.defaultPrevented;
  }
}

function installFakeDom() {
  const fakeWindow = new FakeWindow();
  const root = new FakeElement("div");
  const fakeDocument = {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (ns: string, tag: string) => new FakeElement(tag, ns),
    createTextNode: (text: string) => new FakeNode(3, "#text", text),
    body: root,
  };
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevWin = g.window;
  g.document = fakeDocument;
  g.window = fakeWindow;
  return {
    root,
    window: fakeWindow,
    cleanup() {
      render(null, root as unknown as Element);
      g.document = prevDoc;
      g.window = prevWin;
    },
  };
}

async function flushEffects(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 120));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Watch Room EpisodeShelf (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dom.cleanup();
  });

  it("renders Episodes 1, 2, and 3 with grounded metadata, model/lab badges, and Episode 1 creator links", () => {
    const onWatchEpisode = vi.fn();
    const onExploreCity = vi.fn();

    render(
      <EpisodeShelf
        entries={FALLBACK_EPISODE_CATALOG}
        onWatchEpisode={onWatchEpisode}
        onExploreCity={onExploreCity}
      />,
      dom.root as unknown as Element,
    );

    const cards = dom.root.querySelectorAll(".ep-shelf-card");
    expect(cards).toHaveLength(3);

    expect(dom.root.querySelector('[data-testid="episode-card-1"]')?.textContent).toContain("The Minds Went Quiet");
    expect(dom.root.querySelector('[data-testid="episode-card-2"]')?.textContent).toContain("The City That Slept");
    expect(dom.root.querySelector('[data-testid="episode-card-3"]')?.textContent).toContain("When the Machine Stops");

    expect(dom.root.querySelector('[data-testid="episode-model-1"]')?.textContent).toContain("GPT-6.2 Astra");
    expect(dom.root.querySelector('[data-testid="episode-model-3"]')?.textContent).toContain("Gemini 4 Neon");

    const ep1Facts = dom.root.querySelector('[data-testid="episode-facts-1"]')?.textContent ?? "";
    expect(ep1Facts).toContain("20 agents");
    expect(ep1Facts).toContain("07:00");
    expect(ep1Facts).toContain("69 verified events");

    const vttLink = dom.root.querySelector('[data-testid="episode-dl-vtt-1"]');
    const cueLink = dom.root.querySelector('[data-testid="episode-dl-cue-1"]');
    expect(vttLink?.getAttribute("href")).toBe("episodes/ep1.vtt");
    expect(vttLink?.textContent).toBe("Download .vtt");
    expect(cueLink?.getAttribute("href")).toBe("episodes/ep1-cue-sheet.csv");
    expect(cueLink?.textContent).toBe("Narration cue sheet");
  });

  it("enforces strict single Dawn Orange featured CTA exclusivity even when all 3 episodes are playable", () => {
    const allPlayable: EpisodeCatalogEntry[] = FALLBACK_EPISODE_CATALOG.map((e) => ({
      ...e,
      status: "playable",
    }));

    render(
      <EpisodeShelf
        entries={allPlayable}
        onWatchEpisode={vi.fn()}
        onExploreCity={vi.fn()}
      />,
      dom.root as unknown as Element,
    );

    const orangeButtons = dom.root.querySelectorAll(".ep-shelf-btn--featured");
    const flaggedFeatured = dom.root.querySelectorAll('[data-featured-cta="true"]');
    expect(orangeButtons).toHaveLength(1);
    expect(flaggedFeatured).toHaveLength(1);
    expect(orangeButtons[0]!.getAttribute("data-testid")).toBe("episode-watch-1");

    // Episodes 2 and 3 remain enabled playable buttons WITHOUT orange fill
    const ep2Watch = dom.root.querySelector('[data-testid="episode-watch-2"]');
    const ep3Watch = dom.root.querySelector('[data-testid="episode-watch-3"]');
    expect(ep2Watch?.disabled).toBe(false);
    expect(ep2Watch?.getAttribute("data-featured-cta")).toBe("false");
    expect(ep3Watch?.disabled).toBe(false);
    expect(ep3Watch?.getAttribute("data-featured-cta")).toBe("false");
  });

  it("supports keyboard navigation (ArrowDown/Up, Home/End, Enter, Escape) across episodes", async () => {
    const onWatchEpisode = vi.fn();
    const onExploreCity = vi.fn();
    const onClose = vi.fn();

    render(
      <EpisodeShelf
        entries={FALLBACK_EPISODE_CATALOG}
        onWatchEpisode={onWatchEpisode}
        onExploreCity={onExploreCity}
        onClose={onClose}
      />,
      dom.root as unknown as Element,
    );
    await flushEffects();

    const selectedNum = () => {
      const sel = dom.root.querySelector('.ep-shelf-card[data-selected="true"]');
      return sel?.getAttribute("data-testid");
    };

    const fireKey = async (key: string) => {
      dom.window.dispatchEvent(makeEvent("keydown", { key }));
      await flushEffects();
    };

    expect(selectedNum()).toBe("episode-card-1");

    // Enter on playable Episode 1 launches Watch
    await fireKey("Enter");
    expect(onWatchEpisode).toHaveBeenCalledTimes(1);
    expect(onWatchEpisode).toHaveBeenCalledWith(FALLBACK_EPISODE_CATALOG[0]);

    // ArrowDown -> Episode 2 (verified_script); Enter opens Explore city
    await fireKey("ArrowDown");
    expect(selectedNum()).toBe("episode-card-2");
    await fireKey("Enter");
    expect(onExploreCity).toHaveBeenCalledTimes(1);
    expect(onExploreCity).toHaveBeenCalledWith(FALLBACK_EPISODE_CATALOG[1]);

    // End -> Episode 3, Home -> Episode 1
    await fireKey("End");
    expect(selectedNum()).toBe("episode-card-3");
    await fireKey("Home");
    expect(selectedNum()).toBe("episode-card-1");

    // ArrowUp wraps to Episode 3
    await fireKey("ArrowUp");
    expect(selectedNum()).toBe("episode-card-3");

    // Escape closes shelf
    await fireKey("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("wires Watch, Explore, Creator download, and Close button callbacks accurately", () => {
    const onWatchEpisode = vi.fn();
    const onExploreCity = vi.fn();
    const onDownloadVtt = vi.fn();
    const onDownloadCueSheet = vi.fn();
    const onClose = vi.fn();

    render(
      <EpisodeShelf
        entries={FALLBACK_EPISODE_CATALOG}
        onWatchEpisode={onWatchEpisode}
        onExploreCity={onExploreCity}
        onDownloadVtt={onDownloadVtt}
        onDownloadCueSheet={onDownloadCueSheet}
        onClose={onClose}
      />,
      dom.root as unknown as Element,
    );

    dom.root.querySelector('[data-testid="episode-watch-1"]')?.click();
    expect(onWatchEpisode).toHaveBeenCalledWith(FALLBACK_EPISODE_CATALOG[0]);

    // Disabled script-only Watch button on Episode 2 does not trigger watch
    dom.root.querySelector('[data-testid="episode-watch-2"]')?.click();
    expect(onWatchEpisode).toHaveBeenCalledTimes(1);

    dom.root.querySelector('[data-testid="episode-explore-2"]')?.click();
    expect(onExploreCity).toHaveBeenCalledWith(FALLBACK_EPISODE_CATALOG[1]);

    dom.root.querySelector('[data-testid="episode-dl-vtt-1"]')?.click();
    expect(onDownloadVtt).toHaveBeenCalledWith(FALLBACK_EPISODE_CATALOG[0]);

    dom.root.querySelector('[data-testid="episode-dl-cue-1"]')?.click();
    expect(onDownloadCueSheet).toHaveBeenCalledWith(FALLBACK_EPISODE_CATALOG[0]);

    dom.root.querySelector('[data-testid="episode-shelf-close"]')?.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("normalizes catalog.json schemas cleanly and falls back safely on malformed payloads", () => {
    expect(resolveCatalogLabId("OpenAI GPT-6.2 Astra")).toBe("openai");
    expect(resolveCatalogLabId("Google DeepMind Gemini 4 Neon")).toBe("google");
    expect(resolveCatalogLabId("Anthropic Claude Opus 5.5")).toBe("anthropic");

    const parsed = normalizeEpisodeCatalog({
      version: 1,
      episodes: [
        {
          id: "ep2-custom",
          number: 2,
          title: "Custom Second",
          logline: "Three seats compound.",
          runId: "astra-castle-n3-02",
          model: { raw: "gpt-6.2-astra", display: "GPT-6.2 Astra", lab: "OpenAI" },
          agentCount: 3,
          durationSec: 390,
          verifiedEventCount: 24,
          status: "playable",
        },
        {
          id: "ep1-custom",
          number: 1,
          title: "Custom First",
          logline: "Twenty seats build.",
          runId: "astra-castle-n20-02",
          model: "GPT-6.2 Astra",
          lab: "OpenAI",
          agentCount: 20,
          durationSec: 420,
          verifiedChecks: 69,
          status: "playable",
        },
      ],
    });

    // Sorted by episode number 1 -> 2
    expect(parsed.map((e) => e.number)).toEqual([1, 2]);
    expect(parsed[0]!.vttUrl).toBe("episodes/ep1.vtt");
    expect(parsed[0]!.cueSheetUrl).toBe("episodes/ep1-cue-sheet.csv");
    expect(parsed[1]!.verifiedEventCount).toBe(24);
    expect(parsed[1]!.labId).toBe("openai");

    // Malformed / empty input returns safe fallback catalog
    expect(normalizeEpisodeCatalog(null)).toHaveLength(3);
    expect(normalizeEpisodeCatalog({ episodes: [] })).toHaveLength(3);
  });
});
