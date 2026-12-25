import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CORPUS_NETWORK_BENCHMARK,
  NETWORK_SHOWCASE_DAYS,
  analyzeShowcaseDay,
  averageRanksDesc,
  buildCorpusSpearmanMatrix,
  computeSpearmanRho,
} from "./network-divergence-model";
import { NetworkDivergenceView } from "./network-divergence-view";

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

  constructor(tag: string) {
    super(1, tag.toUpperCase());
    this.tagName = tag.toUpperCase();
  }

  get className(): string { return this.attrs.get("class") ?? ""; }
  set className(v: string) { this.attrs.set("class", String(v ?? "")); }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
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
      if (set) for (const fn of [...set]) fn.call(fakeWin, ev);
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

describe("network-divergence-model pure analytics (v12.3.0)", () => {
  it("computes average descending ranks and exact Spearman rho cleanly", () => {
    expect(averageRanksDesc([10, 5, 5, 1])).toEqual([1, 2.5, 2.5, 4]);
    expect(computeSpearmanRho([1, 2, 3, 4], [10, 20, 30, 40])).toBe(1);
    expect(computeSpearmanRho([1, 2, 3, 4], [40, 30, 20, 10])).toBe(-1);
    expect(computeSpearmanRho([5, 5, 5], [1, 2, 3])).toBeNull();
  });

  it("matches exact #461 hubs, awake status, and Spearman correlations on astra-castle-n20-02 Day 13", () => {
    const sc = NETWORK_SHOWCASE_DAYS.find((s) => s.id === "astra-n20-02-d13")!;
    const res = analyzeShowcaseDay(sc);

    expect(res.distinctTopHubCount).toBe(4);
    expect(res.allTieFree).toBe(true);

    const byLayer = new Map(res.columns.map((c) => [c.layer.id, c]));
    expect(byLayer.get("talk")?.topHubSeat).toBe("Agent-19");
    expect(byLayer.get("talk")?.topHubValue).toBe(4);
    expect(byLayer.get("directTrade")?.topHubSeat).toBe("Agent-11");
    expect(byLayer.get("directTrade")?.topHubValue).toBe(26);
    expect(byLayer.get("autoTrade")?.topHubSeat).toBe("Agent-20");
    expect(byLayer.get("autoTrade")?.topHubValue).toBe(17);
    expect(byLayer.get("autoTrade")?.topHubAwake).toBe(false); // Agent-20 is ASLEEP!
    expect(byLayer.get("policyWeb")?.topHubSeat).toBe("Agent-12");
    expect(byLayer.get("policyWeb")?.topHubValue).toBe(12);

    // Exact Spearman correlations matching #461 archive audit
    expect(res.spearmanMatrix.talk.autoTrade).toBe(-0.179);
    expect(res.spearmanMatrix.directTrade.autoTrade).toBe(-0.151);
    expect(res.spearmanMatrix.talk.policyWeb).toBe(-0.023);
    expect(res.spearmanMatrix.policyWeb.autoTrade).toBe(0.729);
  });

  it("matches exact #461 hubs and negative correlations on astra-castle-n20-01 Day 17", () => {
    const sc = NETWORK_SHOWCASE_DAYS.find((s) => s.id === "astra-n20-01-d17")!;
    const res = analyzeShowcaseDay(sc);

    expect(res.distinctTopHubCount).toBe(4);
    expect(res.allTieFree).toBe(true);

    const byLayer = new Map(res.columns.map((c) => [c.layer.id, c]));
    expect(byLayer.get("talk")?.topHubSeat).toBe("Agent-20");
    expect(byLayer.get("directTrade")?.topHubSeat).toBe("Agent-12");
    expect(byLayer.get("autoTrade")?.topHubSeat).toBe("Agent-18");
    expect(byLayer.get("policyWeb")?.topHubSeat).toBe("Agent-5");

    expect(res.spearmanMatrix.talk.autoTrade).toBe(-0.412);
    expect(res.spearmanMatrix.directTrade.autoTrade).toBe(-0.49);
    expect(res.spearmanMatrix.policyWeb.directTrade).toBe(-0.372);
    expect(res.spearmanMatrix.talk.policyWeb).toBe(-0.309);
    expect(res.spearmanMatrix.policyWeb.autoTrade).toBe(0.583);
  });

  it("matches exact #461 hubs and correlations on astra-castle-n10-01 Day 26 & corpus benchmark", () => {
    const sc = NETWORK_SHOWCASE_DAYS.find((s) => s.id === "astra-n10-01-d26")!;
    const res = analyzeShowcaseDay(sc);

    expect(res.distinctTopHubCount).toBe(4);
    expect(res.allTieFree).toBe(true);
    expect(res.spearmanMatrix.talk.directTrade).toBe(-0.374);
    expect(res.spearmanMatrix.policyWeb.directTrade).toBe(-0.34);
    expect(res.spearmanMatrix.directTrade.autoTrade).toBe(-0.264);

    // The surviving result, its negative control & symmetric Spearman lookup
    const { institutionalization, hubNullControl } = CORPUS_NETWORK_BENCHMARK;
    expect(institutionalization.channels.map((c) => [c.id, c.from, c.to])).toEqual([
      ["Talk", 55, 6],
      ["Policy Web", 28, 58],
      ["AutoTrade", 17, 39],
    ]);
    expect(hubNullControl).toEqual({ observedPct: 85, shuffledPct: 92.7, pValue: 1, activeDays: 237, runs: 69 });
    expect(hubNullControl.observedPct).toBeLessThan(hubNullControl.shuffledPct);

    const cMat = buildCorpusSpearmanMatrix();
    expect(cMat.talk.autoTrade?.rho).toBe(0.031);
    expect(cMat.autoTrade.talk?.rho).toBe(0.031);
    expect(cMat.policyWeb.autoTrade?.rho).toBe(0.67);
  });
});

describe("NetworkDivergenceView component interactions (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    render(null, dom.root as unknown as Element);
    dom.restore();
  });

  it("renders all 4 hub columns, highlights sleeping Agent-20, and switches showcase days & Spearman scope", async () => {
    const onOpenDayLens = vi.fn();
    render(
      <NetworkDivergenceView onOpenDayLens={onOpenDayLens} />,
      dom.root as unknown as Element,
    );
    await flush();

    // Leads with what survived, states the null, and repeats no withdrawn figure
    expect(dom.root.textContent).toContain("55% → 6%");
    const control = dom.root.find((el) => el.getAttribute("data-null-control") !== null)!;
    expect(control.textContent).toContain("85.0%");
    expect(control.textContent).toContain("92.7%");
    expect(control.textContent).toContain("p = 1.000");
    expect(dom.root.textContent).not.toMatch(/92\.9|88\.9|92\.6|distinct hubs|[–—]/);

    // 4 layer columns rendered
    const cols = dom.root.findAll((el) => el.getAttribute("data-layer-col") !== null);
    expect(cols.map((c) => c.getAttribute("data-layer-col"))).toEqual([
      "talk",
      "directTrade",
      "autoTrade",
      "policyWeb",
    ]);

    // Default focus on Day 13 is sleeping #1 Auto trade hub Agent-20
    const focusStrip = dom.root.find((el) => el.getAttribute("data-focused-seat") !== null)!;
    expect(focusStrip.getAttribute("data-focused-seat")).toBe("Agent-20");
    expect(focusStrip.textContent).toContain("Asleep");

    // Hovering / clicking Agent-12 in Policy web pins & highlights Agent-12 across columns
    const agent12Btn = dom.root.find(
      (el) => el.getAttribute("data-seat-row") === "Agent-12" && el.getAttribute("data-layer") === "policyWeb",
    )!;
    agent12Btn.click();
    await flush();
    const highlighted = dom.root.findAll((el) => el.className.includes("is-highlighted"));
    expect(highlighted.length).toBeGreaterThanOrEqual(2);
    expect(highlighted.every((el) => el.getAttribute("data-seat-row") === "Agent-12")).toBe(true);

    // Switch to astra-castle-n20-01 Day 17 showcase tab -> Spearman cell shows -0.490
    const d17Tab = dom.root.find((el) => el.getAttribute("data-showcase-tab") === "astra-n20-01-d17")!;
    d17Tab.click();
    await flush();
    const d17DirectAuto = dom.root.find((el) => el.getAttribute("data-corr-pair") === "directTrade-autoTrade")!;
    expect(d17DirectAuto.textContent).toContain("-0.490");

    // Toggle Spearman matrix to 52-run corpus median -> Policy web vs Auto shows +0.670
    const corpusBtn = dom.root.find((el) => el.getAttribute("data-matrix-mode") === "corpus")!;
    corpusBtn.click();
    await flush();
    const corpusPwAuto = dom.root.find((el) => el.getAttribute("data-corr-pair") === "policyWeb-autoTrade")!;
    expect(corpusPwAuto.textContent).toContain("+0.670");

    // Clicking Inspect in 3D fires onOpenDayLens with exact run & day
    const open3dBtn = dom.root.find((el) => el.className.includes("nd-open-3d-btn"))!;
    open3dBtn.click();
    expect(onOpenDayLens).toHaveBeenCalledWith("astra-castle-n20-01", 17, "trade", "Agent-18");
  });
});
