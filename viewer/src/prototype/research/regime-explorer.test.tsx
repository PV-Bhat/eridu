import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  RegimeExplorer,
  buildRegimeEntries,
  computeRegimeCounts,
  filterAndSortRegimeEntries,
  formatAccelRatio,
  formatRegimeMultiple,
} from "./regime-explorer";

// ---------------------------------------------------------------------------
// Minimal zero-dependency in-memory DOM shim for Preact 11 in Node Vitest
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

  get data(): string { return this._data; }
  set data(v: string) { this._data = String(v ?? ""); }
  get nodeValue(): string { return this._data; }
  set nodeValue(v: string) { this._data = String(v ?? ""); }
  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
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
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (v) this.appendChild(new FakeNode(3, "#text", v));
  }

  appendChild(child: FakeNode): FakeNode {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    if (!ref) {
      this.childNodes.push(child);
    } else {
      const idx = this.childNodes.indexOf(ref);
      if (idx >= 0) this.childNodes.splice(idx, 0, child);
      else this.childNodes.push(child);
    }
    return child;
  }
  removeChild(child: FakeNode): FakeNode {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
  remove(): void {
    if (this.parentNode) this.parentNode.removeChild(this);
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
    ev.target = ev.target ?? this;
    let cur: FakeNode | null = this;
    while (cur) {
      ev.currentTarget = cur;
      const set = cur.listeners.get(ev.type);
      if (set) {
        for (const fn of [...set]) fn.call(cur, ev);
      }
      cur = cur.parentNode;
    }
    return !ev.defaultPrevented;
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  value = "";

  constructor(tag: string) {
    super(1, tag.toUpperCase());
    this.tagName = tag.toUpperCase();
  }

  get className(): string { return this.attrs.get("class") ?? ""; }
  set className(v: string) { this.attrs.set("class", String(v ?? "")); }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
    if (name === "value") this.value = String(value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  click(): void {
    this.dispatchEvent(makeEvent("click", { target: this }));
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (n: FakeNode) => {
      if (n instanceof FakeElement) {
        if (predicate(n)) out.push(n);
      }
      for (const c of n.childNodes) walk(c);
    };
    walk(this);
    return out;
  }
  find(predicate: (el: FakeElement) => boolean): FakeElement | null {
    return this.findAll(predicate)[0] ?? null;
  }
}

function installFakeDom() {
  const prevDoc = (globalThis as Record<string, unknown>).document;
  const prevWin = (globalThis as Record<string, unknown>).window;
  const winListeners = new Map<string, Set<Listener>>();

  const fakeDoc = {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => new FakeNode(3, "#text", String(text ?? "")),
    querySelector: () => null,
    body: new FakeElement("body"),
  };

  const fakeWin = {
    addEventListener: (type: string, fn: Listener) => {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: Listener) => {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev: FakeEvent) => {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of [...set]) fn(ev);
      return !ev.defaultPrevented;
    },
  };

  (globalThis as Record<string, unknown>).document = fakeDoc;
  (globalThis as Record<string, unknown>).window = fakeWin;

  return {
    root: new FakeElement("div"),
    restore: () => {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    },
  };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("regime-explorer pure data & filters (v12.3.0)", () => {
  it("loads all 179 continuations and matches CORPUS_FACTS regime counts exactly", () => {
    const entries = buildRegimeEntries();
    const counts = computeRegimeCounts(entries);

    expect(entries).toHaveLength(CORPUS_FACTS.totalContinuations);
    expect(counts).toEqual({
      all: 179,
      accelerating: 12,
      linear: 136,
      decelerating: 26,
      stalled: 4,
      reversal: 1,
    });
    expect(counts.accelerating).toBe(CORPUS_FACTS.regimes.accelerating);
    expect(counts.linear).toBe(CORPUS_FACTS.regimes.nearLinear);
    expect(counts.decelerating).toBe(CORPUS_FACTS.regimes.decelerating);
    expect(counts.stalled).toBe(CORPUS_FACTS.regimes.stalled);
    expect(counts.reversal).toBe(CORPUS_FACTS.regimes.reversal);
  });

  it("exposes exact grounded Act II multiples and acceleration ratios", () => {
    const entries = buildRegimeEntries();
    const byId = new Map(entries.map((e) => [e.runId, e]));

    const peak = byId.get("astra-castle-n3-02")!;
    expect(peak.multiple).toBe(189.33);
    expect(peak.accelRatio).toBe(4.273);
    expect(peak.regime).toBe("accelerating");

    const ep1 = byId.get("astra-castle-n20-02")!;
    expect(ep1.multiple).toBe(77.07);
    expect(ep1.accelRatio).toBe(3.183);
    expect(ep1.regime).toBe("accelerating");
    expect(ep1.agents).toBe(20);

    const rev = byId.get("neon-solo-01-b")!;
    expect(rev.regime).toBe("reversal");
    expect(rev.lastDay).toBe(139);
    expect(rev.accelRatio).toBeNull();
    expect(rev.stallVerified).toBe(true);
    expect(formatAccelRatio(rev.accelRatio, rev.stallVerified)).toBe("Stopped");
    expect(formatRegimeMultiple(peak.multiple)).toBe("189.3×");
    expect(formatRegimeMultiple(ep1.multiple)).toBe("77.07×");
  });

  it("filters by regime, lab, and N and keeps null accelRatio at bottom when sorting", () => {
    const entries = buildRegimeEntries();

    const accelN20 = filterAndSortRegimeEntries(entries, {
      regime: "accelerating",
      lab: "all",
      agents: 20,
      sortBy: "multiple",
      sortDir: "desc",
    });
    expect(accelN20.map((e) => e.runId)).toEqual(["astra-castle-n20-02", "sol-castle-n20-01"]);

    const byAccel = filterAndSortRegimeEntries(entries, {
      regime: "all",
      lab: "all",
      agents: "all",
      sortBy: "accelRatio",
      sortDir: "desc",
    });
    expect(byAccel[0]?.runId).toBe("astra-castle-n3-01");
    expect(byAccel[0]?.accelRatio).toBe(16.852);
    // The 5 runs with null accelRatio (4 stalled + 1 reversal) sit cleanly at the tail
    expect(byAccel.slice(-5).every((e) => e.accelRatio === null)).toBe(true);
  });
});

describe("RegimeExplorer component interactions (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    render(null, dom.root as unknown as Element);
    dom.restore();
  });

  it("filters across regimes, labs, and team sizes and steps into Act II on click", async () => {
    const onOpenAct2Run = vi.fn();
    render(
      <RegimeExplorer onOpenAct2Run={onOpenAct2Run} />,
      dom.root as unknown as Element,
    );
    await flush();

    // All 179 continuations shown initially
    expect(dom.root.findAll((el) => el.tagName === "TR" && el.getAttribute("data-run-id") !== null)).toHaveLength(179);

    // Click Accelerating tab -> 12 rows, top row astra-castle-n3-02
    const accelTab = dom.root.find((el) => el.getAttribute("data-regime-tab") === "accelerating")!;
    accelTab.click();
    await flush();
    const accelRows = dom.root.findAll((el) => el.tagName === "TR" && el.getAttribute("data-run-id") !== null);
    expect(accelRows).toHaveLength(12);
    expect(accelRows[0]?.getAttribute("data-run-id")).toBe("astra-castle-n3-02");

    // Combine with N=20 filter -> both accelerating N=20 cities (astra-castle-n20-02 first, sol-castle-n20-01 second)
    const n20Btn = dom.root.find((el) => el.getAttribute("data-n-filter") === "20")!;
    n20Btn.click();
    await flush();
    const n20Rows = dom.root.findAll((el) => el.tagName === "TR" && el.getAttribute("data-run-id") !== null);
    expect(n20Rows).toHaveLength(2);
    expect(n20Rows[0]?.getAttribute("data-run-id")).toBe("astra-castle-n20-02");
    expect(n20Rows[1]?.getAttribute("data-run-id")).toBe("sol-castle-n20-01");

    // Click Act II button -> invokes onOpenAct2Run("astra-castle-n20-02", 400)
    const openBtn = n20Rows[0]!.find((el) => el.className.includes("re-open-act2"))!;
    openBtn.click();
    expect(onOpenAct2Run).toHaveBeenCalledWith("astra-castle-n20-02", 400);

    // Switch to Reversal + All N -> sole reversal city (neon-solo-01-b, Day 139)
    const allNBtn = dom.root.find((el) => el.getAttribute("data-n-filter") === "all")!;
    allNBtn.click();
    const revTab = dom.root.find((el) => el.getAttribute("data-regime-tab") === "reversal")!;
    revTab.click();
    await flush();
    const revRows = dom.root.findAll((el) => el.tagName === "TR" && el.getAttribute("data-run-id") !== null);
    expect(revRows).toHaveLength(1);
    expect(revRows[0]?.getAttribute("data-run-id")).toBe("neon-solo-01-b");

    const revDoor = revRows[0]!.find((el) => el.className.includes("re-city-door"))!;
    revDoor.click();
    expect(onOpenAct2Run).toHaveBeenCalledWith("neon-solo-01-b", 139);
  });

  it("shows empty state for disjoint filter combinations and resets cleanly", async () => {
    const onOpenAct2Run = vi.fn();
    render(
      <RegimeExplorer onOpenAct2Run={onOpenAct2Run} initialRegime="accelerating" />,
      dom.root as unknown as Element,
    );
    await flush();

    // Thinking Machines has 0 accelerating runs -> empty state
    const tmBtn = dom.root.find((el) => el.getAttribute("data-lab-filter") === "thinkingmachines")!;
    tmBtn.click();
    await flush();

    expect(dom.root.find((el) => el.className.includes("re-empty"))).not.toBeNull();
    expect(dom.root.findAll((el) => el.tagName === "TR" && el.getAttribute("data-run-id") !== null)).toHaveLength(0);

    // Clicking reset restores all 179 continuations
    const resetBtn = dom.root.find((el) => el.className.includes("re-reset-btn"))!;
    resetBtn.click();
    await flush();
    expect(dom.root.findAll((el) => el.tagName === "TR" && el.getAttribute("data-run-id") !== null)).toHaveLength(179);
  });
});
