import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import ep2Json from "../../../public/episodes/ep2.json";
import ep3Json from "../../../public/episodes/ep3.json";
import type { EpisodeManifestV1 } from "./episode-manifest";
import {
  buildEpisodeTranscriptEntries,
  buildEpisodeTranscriptMarkdown,
  buildTranscriptFilename,
  EpisodeTranscriptDrawer,
  filterTranscriptEntries,
} from "./episode-transcript-drawer";

const EP1 = ep1Json as unknown as EpisodeManifestV1;
const EP2 = ep2Json as unknown as EpisodeManifestV1;
const EP3 = ep3Json as unknown as EpisodeManifestV1;

// ---------------------------------------------------------------------------
// Minimal zero-dependency DOM shim for Preact 11 in Node Vitest
// ---------------------------------------------------------------------------

type Listener = (ev: FakeEvent) => void;

interface FakeEvent {
  type: string;
  target: unknown;
  currentTarget?: unknown;
  key?: string;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function makeEvent(type: string, init: Partial<FakeEvent> = {}): FakeEvent {
  const ev: FakeEvent = {
    type,
    target: init.target ?? null,
    key: init.key,
    defaultPrevented: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
    stopPropagation() {},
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
  value = "";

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
    if (name === "value") this.value = String(value);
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

async function flushPreact(): Promise<void> {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 120));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("EpisodeTranscriptDrawer searchable transcript & evidence index (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dom.cleanup();
  });

  it("indexes and filters captions, verbatim quotes, agent tokens, and event IDs across ep1, ep2, and ep3", () => {
    const ep1Entries = buildEpisodeTranscriptEntries(EP1);
    expect(ep1Entries.length).toBeGreaterThanOrEqual(40);

    // Search by resolved house name ("Copper") OR raw seat ("Agent-14") finds ep1.ch2.c2
    const byCopper = filterTranscriptEntries(ep1Entries, { query: "Copper" });
    expect(byCopper.some((e) => e.id === "ep1.ch2.c2")).toBe(true);
    const bySeat = filterTranscriptEntries(ep1Entries, { query: "Agent-14" });
    expect(bySeat.some((e) => e.id === "ep1.ch2.c2")).toBe(true);

    // Search by exact archived event ID ("d43:e93") locates the exact town hall delivery evidence chip
    const byEid = filterTranscriptEntries(ep1Entries, { query: "d43:e93" });
    expect(byEid).toHaveLength(1);
    expect(byEid[0]!.kind).toBe("evidence");
    expect(byEid[0]!.open?.day).toBe(43);

    // Quotes filter locates both Agent-1 Day 1 and Agent-2 Day 99 verbatim board quotes
    const quotesOnly = filterTranscriptEntries(ep1Entries, { kind: "quotes" });
    expect(quotesOnly).toHaveLength(2);
    expect(quotesOnly.map((q) => q.quote?.seat)).toEqual(["Agent-1", "Agent-2"]);

    // Verified ep2.json & ep3.json index cleanly with zero errors
    const ep2Entries = buildEpisodeTranscriptEntries(EP2);
    const ep3Entries = buildEpisodeTranscriptEntries(EP3);
    expect(ep2Entries.some((e) => e.searchIndex.includes("189.33"))).toBe(true);
    expect(ep3Entries.some((e) => e.searchIndex.includes("neon-solo-01-b") || e.searchIndex.includes("256,769"))).toBe(true);
  });

  it("generates clean archival Markdown transcripts with timestamps, resolved agents, Act II honesty, and zero brand/Dawn violations", () => {
    const md1 = buildEpisodeTranscriptMarkdown(EP1);
    expect(md1).toContain("# Episode 1: The Minds Went Quiet");
    expect(md1).toContain("Open Eridu (Project ERiDU)");
    expect(md1).toContain("`astra-castle-n20-02`");
    expect(md1).toContain("Copper delivers it.");
    expect(md1).not.toContain("{Agent-14}");
    expect(md1).toContain("> **[00:24] Cobalt (Agent-1, Day 1):**");
    expect(md1).toContain("`d43:e93`");
    expect(md1).toContain("City shown as built on Day 100. After Day 100, only the score is recorded.");
    expect(md1.toLowerCase()).not.toContain("dusk");
    expect(md1).not.toContain("OpenERiDU");
    expect(md1).not.toContain("OpenEridu");

    expect(buildTranscriptFilename(EP1)).toBe("ep1-the-minds-went-quiet-transcript.md");
    expect(buildTranscriptFilename(EP2)).toContain("transcript.md");
  });

  it("supports interactive search, kind/chapter filters, timestamp seek, evidence open, Markdown copy/download, and Escape close", async () => {
    const onSeek = vi.fn();
    const onOpenEvidence = vi.fn();
    const onCopyMarkdown = vi.fn();
    const onDownloadMarkdown = vi.fn();
    const onClose = vi.fn();

    render(
      <EpisodeTranscriptDrawer
        manifest={EP1}
        currentTimeSec={140}
        onSeek={onSeek}
        onOpenEvidence={onOpenEvidence}
        onCopyMarkdown={onCopyMarkdown}
        onDownloadMarkdown={onDownloadMarkdown}
        onClose={onClose}
      />,
      dom.root as unknown as Element,
    );
    await flushPreact();

    // Strictly ONE Dawn Orange solid fill CTA ("Download .md")
    const featured = dom.root.querySelectorAll('[data-featured-cta="true"]');
    expect(featured).toHaveLength(1);
    expect(featured[0]!.getAttribute("data-testid")).toBe("etd-download-md");

    // Current time 140s highlights Chapter 3's active caption & evidence entries
    expect(dom.root.querySelector('[data-testid="etd-entry-ep1.ch3.c1"]')?.getAttribute("data-active")).toBe("true");
    expect(dom.root.querySelector('[data-testid="etd-entry-ep1.ch3.e1"]')?.getAttribute("data-active")).toBe("true");

    // Clicking timestamp button on ep1.ch3.c1 seeks to 137s (135 + 2)
    dom.root.querySelector('[data-testid="etd-seek-ep1.ch3.c1"]')?.click();
    expect(onSeek).toHaveBeenCalledWith(137);

    // Clicking Open Day 45 on ep1.ch3.e1 invokes onOpenEvidence with exact StepInsideTarget
    const ch3Ev1 = EP1.chapters[2]!.evidence[0]!;
    dom.root.querySelector('[data-testid="etd-open-ep1.ch3.e1"]')?.click();
    expect(onOpenEvidence).toHaveBeenCalledWith(ch3Ev1.open, EP1.chapters[2]);

    // Filter to Quotes only -> 2 items rendered
    dom.root.querySelector('[data-testid="etd-filter-quotes"]')?.click();
    await flushPreact();
    expect(dom.root.querySelectorAll(".etd-entry")).toHaveLength(2);

    // Reset filter and type "d43:e93" into search input -> narrows to 1 evidence item
    dom.root.querySelector('[data-testid="etd-clear-filters"]')?.click();
    await flushPreact();
    const input = dom.root.querySelector('[data-testid="etd-search-input"]');
    expect(input).not.toBeNull();
    input!.value = "d43:e93";
    input!.dispatchEvent(makeEvent("input", { target: input }));
    await flushPreact();
    expect(dom.root.querySelectorAll(".etd-entry")).toHaveLength(1);
    expect(dom.root.querySelector('[data-testid="etd-entry-ep1.ch2.e2"]')).not.toBeNull();

    // Copy & Download Markdown callbacks
    dom.root.querySelector('[data-testid="etd-copy-md"]')?.click();
    await flushPreact();
    expect(onCopyMarkdown).toHaveBeenCalledTimes(1);
    expect(onCopyMarkdown.mock.calls[0]![0]).toContain("# Episode 1: The Minds Went Quiet");

    dom.root.querySelector('[data-testid="etd-download-md"]')?.click();
    expect(onDownloadMarkdown).toHaveBeenCalledTimes(1);
    expect(onDownloadMarkdown.mock.calls[0]![1]).toBe("ep1-the-minds-went-quiet-transcript.md");

    // Escape closes drawer
    dom.window.dispatchEvent(makeEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
