import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import {
  buildChapterTimeline,
  createEpisodeEngine,
  evaluateEpisodeAtTime,
  type EpisodeSnapshot,
} from "./episode-engine";
import type { EpisodeManifestV1 } from "./episode-manifest";
import {
  EpisodePlayer,
  EpisodeResumePill,
  formatEpisodeTime,
  resolveEpisodeAgent,
  selectActiveCaptionCue,
  selectHeldCaptionCue,
  splitCaptionSubCues,
  tokenizeCaptionText,
  type EpisodePlayerProps,
} from "./episode-player";

const EP1 = ep1Json as unknown as EpisodeManifestV1;

// ---------------------------------------------------------------------------
// Minimal zero-dependency in-memory DOM shim for Preact 11 in Node Vitest
// ---------------------------------------------------------------------------

type Listener = (ev: FakeEvent) => void;

interface FakeEvent {
  type: string;
  target: unknown;
  currentTarget?: unknown;
  key?: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function makeEvent(type: string, init: Partial<FakeEvent> = {}): FakeEvent {
  const ev: FakeEvent = {
    type,
    target: init.target ?? null,
    key: init.key,
    code: init.code,
    metaKey: init.metaKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    altKey: init.altKey ?? false,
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
    // Supports `[attr="val"]`, `[attr]`, `.cls`, `tag`, or combinations like `button[data-testid="x"]`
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

async function flushEffects(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 120));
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
  const prevRaf = g.requestAnimationFrame;
  const prevCaf = g.cancelAnimationFrame;
  g.document = fakeDocument;
  g.window = fakeWindow;
  g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
  g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
  return {
    root,
    window: fakeWindow,
    cleanup() {
      render(null, root as unknown as Element);
      g.document = prevDoc;
      g.window = prevWin;
      g.requestAnimationFrame = prevRaf;
      g.cancelAnimationFrame = prevCaf;
    },
  };
}

function makeSnapshot(
  timeSec: number,
  overrides: Partial<EpisodeSnapshot> = {},
): EpisodeSnapshot {
  const evalState = evaluateEpisodeAtTime(EP1, timeSec);
  return {
    ...evalState,
    status: "paused",
    speed: 1,
    reducedMotion: false,
    steppedInside: null,
    clockSource: "performance",
    ...overrides,
  };
}

function makeCallbacks() {
  return {
    onTogglePlay: vi.fn(),
    onSeek: vi.fn(),
    onSeekChapter: vi.fn(),
    onBack: vi.fn(),
    onForward: vi.fn(),
    onPrevChapter: vi.fn(),
    onNextChapter: vi.fn(),
    onSpeedChange: vi.fn(),
    onToggleCaptions: vi.fn(),
    onToggleMute: vi.fn(),
    onStepInside: vi.fn(),
    onStepInsideCity: vi.fn(),
    onSeeAllWorlds: vi.fn(),
    onClose: vi.fn(),
    onReplay: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("EpisodePlayer HUD, captions, evidence, shortcuts, end card & resume pill (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.useRealTimers();
    dom.cleanup();
  });

  it("renders 6 proportional chapter segments (1..6), active chapter title, Dawn Orange progress, tooltips, and seeks on click", () => {
    // Chapter 2 spans [70, 125] (55s). At t=83.75s, chapterLocalSec=13.75s -> 25% progress.
    const state = makeSnapshot(83.75, { status: "paused" });
    const cbs = makeCallbacks();

    render(
      <EpisodePlayer
        manifest={EP1}
        state={state}
        chapters={buildChapterTimeline(EP1)}
        {...cbs}
      />,
      dom.root as unknown as Element,
    );

    const segs = dom.root.querySelectorAll(".ep-chapter-seg");
    expect(segs).toHaveLength(6);

    const durations = segs.map((s) => Number(s.getAttribute("data-duration-sec")));
    expect(durations).toEqual([70, 55, 75, 55, 65, 80]);
    expect(segs.map((s) => s.style.flexGrow)).toEqual([70, 55, 75, 55, 65, 80]);

    // Every segment provides a full chapter title tooltip (critical below 160px)
    expect(segs[0]!.getAttribute("title")).toBe("Chapter 1: Twenty copies");
    expect(segs[3]!.getAttribute("title")).toBe("Chapter 4: The day nobody woke");

    // Active chapter 2 has aria-current="step" and displays its title
    expect(segs[1]!.getAttribute("aria-current")).toBe("step");
    expect(segs[0]!.getAttribute("aria-current")).toBeNull();
    const activeTitle = dom.root.querySelector('[data-testid="active-chapter-title"]');
    expect(activeTitle?.textContent).toBe("They write rules");

    // Progress fill: past ch1 = 100%, active ch2 = 25%, future ch3 = 0%
    expect(segs[0]!.querySelector(".ep-chapter-fill")?.style.width).toBe("100.00%");
    expect(segs[1]!.querySelector(".ep-chapter-fill")?.style.width).toBe("25.00%");
    expect(segs[2]!.querySelector(".ep-chapter-fill")?.style.width).toBe("0.00%");

    // Clicking chapter segment 4 seeks directly to Chapter 4
    segs[3]!.click();
    expect(cbs.onSeekChapter).toHaveBeenCalledTimes(1);
    expect(cbs.onSeekChapter).toHaveBeenCalledWith(4);
  });

  it("resolves {Agent-14} caption tokens to live display name + house color dot, and renders quote card author + day", () => {
    // Pure tokenizer & resolver checks
    expect(tokenizeCaptionText("Day 43. {Agent-14} delivers it.")).toEqual([
      { kind: "text", text: "Day 43. " },
      { kind: "agent", seat: "Agent-14" },
      { kind: "text", text: " delivers it." },
    ]);
    const defaultA14 = resolveEpisodeAgent("Agent-14");
    expect(defaultA14).toEqual({ seat: "Agent-14", displayName: "Copper", colorHex: "#b45309" });

    // Chapter 3 at t=172s (local 47s): sub-cue of ep1.ch3.c2 contains `{Agent-14}`
    const cbs = makeCallbacks();
    render(
      <EpisodePlayer
        manifest={EP1}
        state={makeSnapshot(172)}
        resolveAgent={(seat) =>
          seat === "Agent-14"
            ? { seat, displayName: "House Copper-14", colorHex: "#b45309" }
            : null
        }
        {...cbs}
      />,
      dom.root as unknown as Element,
    );

    const captionEl = dom.root.querySelector('[data-testid="episode-active-caption"]');
    expect(captionEl?.textContent).not.toContain("{Agent-14}");
    expect(captionEl?.textContent).toContain("House Copper-14");

    const tokenEl = dom.root.querySelector('[data-testid="agent-token-Agent-14"]');
    expect(tokenEl).not.toBeNull();
    const dotEl = tokenEl?.querySelector(".ep-agent-dot");
    expect(dotEl?.style.backgroundColor).toBe("#b45309");

    // Chapter 1 at t=56s: Agent-15 (Moss) Day 2 quote card
    render(
      <EpisodePlayer manifest={EP1} state={makeSnapshot(56)} {...cbs} />,
      dom.root as unknown as Element,
    );
    const quoteMeta = dom.root.querySelector('[data-testid="episode-quote-meta"]');
    expect(quoteMeta?.textContent).toContain("Moss");
    expect(quoteMeta?.textContent).toContain("Day 2");
    expect(quoteMeta?.querySelector(".ep-agent-dot")?.style.backgroundColor).toBe("#65a30d");

    // Long multi-sentence caption (ep1.ch3.c1, 161 chars) auto-splits into sequential 2-line cues
    const ch3c1 = EP1.chapters[2]!.captions[0]!;
    const subCues = splitCaptionSubCues(ch3c1);
    expect(subCues.length).toBeGreaterThanOrEqual(2);
    expect(subCues.every((c) => c.text.length <= 92)).toBe(true);
    expect(selectActiveCaptionCue(ch3c1, 2)?.text).toContain("Day 33, a market.");
    expect(selectActiveCaptionCue(ch3c1, 24)?.text).toContain("Between fourteen and eighteen");
  });

  it("holds the last caption at 40% opacity between cues instead of collapsing to a blank rail", () => {
    const ch1Caps = EP1.chapters[0]!.captions;
    expect(selectHeldCaptionCue(ch1Caps, 1)).toBeNull();
    expect(selectHeldCaptionCue(ch1Caps, 18)?.id).toBe("ep1.ch1.c1.3");

    const cbs = makeCallbacks();
    // t=18s sits in the gap between ep1.ch1.c1 (ends 17s) and ep1.ch1.c2 (starts 19s)
    render(
      <EpisodePlayer manifest={EP1} state={makeSnapshot(18)} {...cbs} />,
      dom.root as unknown as Element,
    );

    const captionEl = dom.root.querySelector('[data-testid="episode-active-caption"]');
    expect(captionEl).not.toBeNull();
    expect(captionEl?.getAttribute("data-caption-held")).toBe("true");
    expect(captionEl?.className).toContain("is-held");
    expect(captionEl?.textContent).toContain("Each runs its own district with one goal");
  });

  it("caps evidence strip to at most 3 hairline chips and triggers onStepInside(chip.open) on click", () => {
    // Chapter 4 at t=226.5s (local 26.5s): both Day 45 evidence chips active
    const baseState = makeSnapshot(226.5);
    const ev1 = baseState.activeEvidence[0]!;
    // Stress-test cap with 5 items
    const stateWithFive: EpisodeSnapshot = {
      ...baseState,
      activeEvidence: [
        ev1,
        baseState.activeEvidence[1]!,
        { ...ev1, id: "extra-3" },
        { ...ev1, id: "extra-4" },
        { ...ev1, id: "extra-5" },
      ],
    };
    const cbs = makeCallbacks();

    render(
      <EpisodePlayer manifest={EP1} state={stateWithFive} {...cbs} />,
      dom.root as unknown as Element,
    );

    const chips = dom.root.querySelectorAll(".ep-evidence-chip");
    expect(chips).toHaveLength(3);
    expect(chips[0]!.textContent).toContain("Zero agents woken");
    expect(chips[0]!.textContent).not.toContain("↗");
    expect(chips[0]!.getAttribute("title")).toContain("447 rules fired");

    chips[0]!.click();
    expect(cbs.onStepInside).toHaveBeenCalledTimes(1);
    expect(cbs.onStepInside).toHaveBeenCalledWith(ev1.open);
    expect(ev1.open).toEqual({
      era: "act1",
      day: 45,
      lens: "trade",
      filter: "policy",
    });
  });

  it("handles all Blueprint §2.3 keyboard shortcuts (Space, Arrows, Enter, Esc, C, M) and ignores editable targets", async () => {
    const state = makeSnapshot(127, { status: "paused" });
    const cbs = makeCallbacks();

    render(
      <EpisodePlayer manifest={EP1} state={state} {...cbs} />,
      dom.root as unknown as Element,
    );
    await flushEffects();

    const fireKey = (key: string, opts: Partial<FakeEvent> = {}) => {
      dom.window.dispatchEvent(makeEvent("keydown", { key, ...opts }));
    };

    fireKey(" ", { code: "Space" });
    expect(cbs.onTogglePlay).toHaveBeenCalledTimes(1);

    fireKey("ArrowLeft");
    expect(cbs.onBack).toHaveBeenCalledWith(10);

    fireKey("ArrowRight");
    expect(cbs.onForward).toHaveBeenCalledWith(10);

    fireKey("ArrowUp");
    expect(cbs.onPrevChapter).toHaveBeenCalledTimes(1);

    fireKey("ArrowDown");
    expect(cbs.onNextChapter).toHaveBeenCalledTimes(1);

    fireKey("Enter");
    expect(cbs.onStepInside).toHaveBeenCalledWith(state.chapter.stepInside);

    fireKey("c");
    expect(cbs.onToggleCaptions).toHaveBeenCalledTimes(1);

    fireKey("m");
    expect(cbs.onToggleMute).toHaveBeenCalledTimes(1);

    fireKey("Escape");
    expect(cbs.onClose).toHaveBeenCalledTimes(1);

    // Editable input target must not trigger shortcuts
    const input = new FakeElement("input");
    fireKey(" ", { code: "Space", target: input });
    expect(cbs.onTogglePlay).toHaveBeenCalledTimes(1);

    // Pressing Enter while focused on a button must not hijack Enter into stepInside
    const btn = new FakeElement("button");
    fireKey("Enter", { target: btn });
    expect(cbs.onStepInside).toHaveBeenCalledTimes(1);
  });

  it("auto-hides controls after 2.5s stillness while keeping captions & chapter bar visible, and wakes on pointermove", async () => {
    vi.useFakeTimers();
    const state = makeSnapshot(205, { status: "playing" });
    const cbs = makeCallbacks();

    render(
      <EpisodePlayer manifest={EP1} state={state} idleDelayMs={2500} {...cbs} />,
      dom.root as unknown as Element,
    );
    // Flush Preact's scheduled useEffect (100ms RAF fallback in Node)
    vi.advanceTimersByTime(100);

    const controlsRow = () => dom.root.querySelector('[data-testid="episode-controls-row"]');
    const subtitleRail = () => dom.root.querySelector('[data-testid="episode-subtitle-rail"]');
    const chapterBar = () => dom.root.querySelector('[data-testid="episode-chapter-bar"]');

    expect(controlsRow()?.getAttribute("data-idle")).toBe("false");

    vi.advanceTimersByTime(2499);
    expect(controlsRow()?.getAttribute("data-idle")).toBe("false");

    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect(controlsRow()?.getAttribute("data-idle")).toBe("true");
    // Captions and chapter numbers remain mounted & visible
    expect(subtitleRail()?.textContent).toContain("Day 45.");
    expect(chapterBar()?.querySelectorAll(".ep-chapter-seg")).toHaveLength(6);

    // Pointer activity wakes controls immediately
    dom.window.dispatchEvent(makeEvent("pointermove"));
    await Promise.resolve();
    expect(controlsRow()?.getAttribute("data-idle")).toBe("false");
  });

  it("renders the End Card with project ERiDU sun emblem + 2 CTAs and EpisodeResumePill while stepped inside", () => {
    const endedState = makeSnapshot(400, { status: "ended", done: true });
    const cbs = makeCallbacks();

    render(
      <EpisodePlayer manifest={EP1} state={endedState} totalWorlds={199} {...cbs} />,
      dom.root as unknown as Element,
    );

    const endCard = dom.root.querySelector('[data-testid="episode-end-card"]');
    expect(endCard).not.toBeNull();
    expect(endCard?.querySelector('[aria-label="Project ERiDU"]')).not.toBeNull();

    const stepCityBtn = dom.root.querySelector('[data-testid="ep-end-step-inside-city"]');
    const seeWorldsBtn = dom.root.querySelector('[data-testid="ep-end-see-all-worlds"]');
    expect(stepCityBtn?.textContent).toBe("Step inside this city");
    expect(seeWorldsBtn?.textContent).toBe("See all 199 worlds");

    stepCityBtn?.click();
    expect(cbs.onStepInsideCity).toHaveBeenCalledTimes(1);

    seeWorldsBtn?.click();
    expect(cbs.onSeeAllWorlds).toHaveBeenCalledTimes(1);

    // EpisodeResumePill round-trip with EpisodeEngine.stepInside()
    const engine = createEpisodeEngine(EP1, { autoRaf: false });
    engine.seekChapter(3, 41);
    const snap = engine.stepInside();
    const onResume = vi.fn();

    render(
      <EpisodeResumePill
        visible={true}
        steppedInside={snap}
        chapterTitle="The day nobody woke"
        onResume={onResume}
      />,
      dom.root as unknown as Element,
    );

    const pill = dom.root.querySelector('[data-testid="episode-resume-pill"]');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain("Resume episode");
    expect(pill?.textContent).toContain("Ch 3 · The day nobody woke · 00:41");
    expect(formatEpisodeTime(41)).toBe("00:41");

    dom.root.querySelector('[data-testid="ep-resume-btn"]')?.click();
    expect(onResume).toHaveBeenCalledTimes(1);

    // Hidden when visible={false}
    render(
      <EpisodeResumePill visible={false} steppedInside={snap} onResume={onResume} />,
      dom.root as unknown as Element,
    );
    expect(dom.root.querySelector('[data-testid="episode-resume-pill"]')).toBeNull();

    engine.dispose();
  });
});

export type _EnsurePropsTypeUsed = EpisodePlayerProps;
