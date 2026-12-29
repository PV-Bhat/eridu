import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ledgerCssRaw from "./economy-ledger-view.css?raw";
import ledgerModelRaw from "./economy-ledger-model.ts?raw";
import ledgerViewRaw from "./economy-ledger-view.tsx?raw";
import {
  ECONOMY_SHOWCASE_SNAPSHOTS,
  GOOD_ORDER,
  RAW_GOODS,
  SUPPLY_CHAIN_EDGES,
  SUPPLY_CHAIN_NODES,
  SUPPLY_CHAIN_PROCESS_EDGES,
  analyzeEconomySnapshot,
  analyzeGoodLedger,
  formatBufferCover,
  formatCompactQty,
  formatRunway,
  formatSignedFlow,
  getConnectedChain,
  getDownstreamGoods,
  getUpstreamGoods,
} from "./economy-ledger-model";
import { EconomyLedgerView } from "./economy-ledger-view";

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

  get className(): string {
    return this.attrs.get("class") ?? "";
  }
  set className(v: string) {
    this.attrs.set("class", String(v ?? ""));
  }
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
    win: fakeWin,
    restore: () => {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    },
  };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// ---------------------------------------------------------------------------
// 1. Production-Chain Graph & Runway Calculator Tests
// ---------------------------------------------------------------------------

describe("economy-ledger-model production graph and runway math", () => {
  it("models all 10 canonical goods and exact engine production chains", () => {
    expect(SUPPLY_CHAIN_NODES.map((n) => n.id)).toEqual([...GOOD_ORDER]);
    expect(RAW_GOODS).toEqual(["grain", "flax", "timber", "clay"]);
    expect(SUPPLY_CHAIN_PROCESS_EDGES.map((e) => e.id)).toEqual([
      "grain->bread",
      "flax->cloth",
      "timber->furniture",
      "clay->bricks",
      "grain->wine",
      "furniture->wine",
    ]);
    expect(SUPPLY_CHAIN_EDGES).toHaveLength(10);

    // Wine depends transitively on grain, furniture, and timber
    expect(getUpstreamGoods("wine").sort()).toEqual(["furniture", "grain", "timber"]);
    expect(getDownstreamGoods("grain").sort()).toEqual(["bread", "wine"]);
    expect(getDownstreamGoods("timber").sort()).toEqual(["furniture", "wine"]);

    const wineChain = getConnectedChain("wine");
    expect([...wineChain].sort()).toEqual(["coin", "furniture", "grain", "timber", "wine"]);
    expect(wineChain.has("clay")).toBe(false);
    expect(wineChain.has("flax")).toBe(false);
  });

  it("classifies daysOfRunway, bufferCoverDays, and starvationRisk deterministically", () => {
    const base = {
      productionPerDay: 100,
      processingOutPerDay: 0,
      householdOutPerDay: 0,
      tradeSalesOutPerDay: 0,
      constructionOutD99: 0,
      listedStock: 0,
      producerBuildings: 5,
      staffedWorkers: 30,
      refusalsD100: 0,
    };

    // Exhausted stock under active demand -> critical (0d runway)
    const starved = analyzeGoodLedger("grain", { ...base, stock: 0, processingOutPerDay: 120 });
    expect(starved.netFlowPerDay).toBe(-20);
    expect(starved.daysOfRunway).toBe(0);
    expect(starved.starvationRisk).toBe("critical");

    // 5-day runway -> critical
    const shortRunway = analyzeGoodLedger("grain", { ...base, stock: 100, processingOutPerDay: 120 });
    expect(shortRunway.daysOfRunway).toBe(5);
    expect(shortRunway.starvationRisk).toBe("critical");

    // 18-day runway -> warning
    const midRunway = analyzeGoodLedger("timber", { ...base, stock: 360, processingOutPerDay: 120 });
    expect(midRunway.daysOfRunway).toBe(18);
    expect(midRunway.starvationRisk).toBe("warning");

    // Zero net flow with razor-thin buffer (< 0.1d cover) -> warning
    const razorThin = analyzeGoodLedger("flax", { ...base, stock: 8, productionPerDay: 240, processingOutPerDay: 240 });
    expect(razorThin.netFlowPerDay).toBe(0);
    expect(razorThin.daysOfRunway).toBeNull();
    expect(razorThin.bufferCoverDays).toBeCloseTo(8 / 240, 5);
    expect(razorThin.starvationRisk).toBe("warning");

    // 60-day gradual drawdown -> tight
    const gradual = analyzeGoodLedger("clay", { ...base, stock: 600, processingOutPerDay: 110 });
    expect(gradual.daysOfRunway).toBe(60);
    expect(gradual.starvationRisk).toBe("tight");

    // Healthy surplus -> healthy
    const surplus = analyzeGoodLedger("bread", { ...base, stock: 500, productionPerDay: 200, householdOutPerDay: 120 });
    expect(surplus.netFlowPerDay).toBe(80);
    expect(surplus.daysOfRunway).toBeNull();
    expect(surplus.starvationRisk).toBe("healthy");
  });

  it("exposes neon-solo-01-b Day 100 raw-stock collapse (flax: 8, clay: 21, grain: 32, timber drain)", () => {
    const sc = ECONOMY_SHOWCASE_SNAPSHOTS.find((s) => s.runId === "neon-solo-01-b")!;
    const res = analyzeEconomySnapshot(sc);

    expect(res.byGood.flax.stock).toBe(8);
    expect(res.byGood.clay.stock).toBe(21);
    expect(res.byGood.grain.stock).toBe(32);
    expect(res.byGood.timber.stock).toBe(5_422);

    // Grain drains at -12/d -> 2.67d runway (critical)
    expect(res.byGood.grain.netFlowPerDay).toBe(-12);
    expect(res.byGood.grain.daysOfRunway).toBeCloseTo(32 / 12, 4);
    expect(res.byGood.grain.starvationRisk).toBe("critical");

    // Timber drains at -924/d (169 joineries vs 65 woodlots) -> 5.87d runway (critical)
    expect(res.byGood.timber.netFlowPerDay).toBe(-924);
    expect(res.byGood.timber.daysOfRunway).toBeCloseTo(5_422 / 924, 4);
    expect(res.byGood.timber.starvationRisk).toBe("critical");

    // Flax (8u) and clay (21u) flagged warning on razor-thin cover (<0.04d)
    expect(res.byGood.flax.starvationRisk).toBe("warning");
    expect(res.byGood.clay.starvationRisk).toBe("warning");

    // All 4 raw chains strained while all 6 finished/coin goods look healthy on Day 100
    expect(res.rawStrainedCount).toBe(4);
    expect(res.criticalCount).toBe(2);
    expect(res.warningCount).toBe(2);
    expect(res.healthyCount).toBe(6);
    expect(res.primaryBottleneck.id).toBe("grain");
    expect(res.shortestRunwayGood?.id).toBe("grain");

    // Including Day 99 construction spend sharpens timber drawdown to -1,558/d (3.48d runway)
    const withBuilds = analyzeEconomySnapshot(sc, { includeConstruction: true });
    expect(withBuilds.byGood.timber.netFlowPerDay).toBe(-1_558);
    expect(withBuilds.byGood.timber.daysOfRunway).toBeCloseTo(5_422 / 1_558, 4);
  });

  it("verifies astra-castle-n20-02 (77.07x) and astra-castle-n3-02 (189.33x) Day 100 snapshots", () => {
    const n20 = analyzeEconomySnapshot(
      ECONOMY_SHOWCASE_SNAPSHOTS.find((s) => s.runId === "astra-castle-n20-02")!,
    );
    expect(n20.snapshot.scoreD100).toBe(11_050_909);
    expect(n20.snapshot.scoreEnd).toBe(851_682_811);
    expect(n20.byGood.bricks.stock).toBe(1_028_057);
    expect(n20.byGood.clay.netFlowPerDay).toBe(-16_183);
    expect(n20.byGood.clay.daysOfRunway).toBeCloseTo(57_049 / 16_183, 4);
    expect(n20.byGood.clay.starvationRisk).toBe("critical");
    expect(n20.byGood.bread.netFlowPerDay).toBe(8_406);
    expect(n20.byGood.coin.netFlowPerDay).toBe(130_520);
    expect(n20.byGood.timber.netFlowPerDay).toBe(3_603);

    const n20Builds = analyzeEconomySnapshot(n20.snapshot, { includeConstruction: true });
    expect(n20Builds.byGood.timber.netFlowPerDay).toBe(-36_494);
    expect(n20Builds.byGood.timber.starvationRisk).toBe("critical");

    const n3 = analyzeEconomySnapshot(
      ECONOMY_SHOWCASE_SNAPSHOTS.find((s) => s.runId === "astra-castle-n3-02")!,
    );
    expect(n3.snapshot.afterlifeMultiple).toBe(189.33);
    expect(n3.criticalCount).toBe(0);
    expect(n3.byGood.timber.netFlowPerDay).toBe(7_212);
    expect(n3.byGood.grain.stock).toBe(12);
    expect(n3.byGood.grain.netFlowPerDay).toBe(0);
    expect(n3.byGood.grain.starvationRisk).toBe("warning");
    expect(n3.byGood.clay.daysOfRunway).toBeCloseTo(11_251 / 168, 4);
    expect(n3.byGood.clay.starvationRisk).toBe("tight");
  });

  it("formats compact quantities, signed flows, runway, and buffer cover cleanly", () => {
    expect(formatCompactQty(1_028_057)).toBe("1.03M");
    expect(formatCompactQty(57_049)).toBe("57.0k");
    expect(formatCompactQty(32)).toBe("32");
    expect(formatSignedFlow(856)).toBe("+856/d");
    expect(formatSignedFlow(-16_183)).toBe("-16.2k/d");
    expect(formatSignedFlow(0)).toBe("0/d");
    expect(formatRunway(null)).toBe("∞");
    expect(formatRunway(2.666)).toBe("2.7d");
    expect(formatBufferCover(0.0013)).toBe("<0.01d");
    expect(formatBufferCover(0.033)).toBe("0.03d");
  });
});

// ---------------------------------------------------------------------------
// 2. Interactive Component & Synchronization Tests
// ---------------------------------------------------------------------------

describe("EconomyLedgerView interactive rendering and controls", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(async () => {
    render(null, dom.root as unknown as Element);
    await flush();
    dom.restore();
  });

  it("renders all 10 supply-chain SVG nodes, GoodIcons, and tabular rows for neon-solo-01-b", async () => {
    const onOpenDayLens = vi.fn();
    const onClose = vi.fn();
    render(
      <EconomyLedgerView onOpenDayLens={onOpenDayLens} onClose={onClose} />,
      dom.root as unknown as Element,
    );
    await flush();

    // 10 interactive SVG nodes + 10 directed edges + 10 ledger rows
    const svgNodes = dom.root.findAll((el) => el.getAttribute("data-supply-node") !== null);
    expect(svgNodes.map((n) => n.getAttribute("data-supply-node"))).toEqual([...GOOD_ORDER]);

    const svgEdges = dom.root.findAll((el) => el.getAttribute("data-chain-edge") !== null);
    expect(svgEdges).toHaveLength(10);

    const rows = dom.root.findAll((el) => el.getAttribute("data-ledger-row") !== null);
    expect(rows).toHaveLength(10);

    // Reuses <GoodGlyph> in SVG supply graph (10) + painted <GoodIcon> <img> in table (10) & focus strip (1)
    const iconSvgs = dom.root.findAll(
      (el) => el.tagName === "SVG" && el.getAttribute("viewBox") === "0 0 24 24",
    );
    const paintedIcons = dom.root.findAll(
      (el) => el.tagName === "IMG" && el.getAttribute("data-good-icon") !== null,
    );
    expect(iconSvgs.length).toBeGreaterThanOrEqual(10);
    expect(paintedIcons.length).toBeGreaterThanOrEqual(11);

    // Default showcase is neon-solo-01-b highlighting flax=8, clay=21, grain=32 & grain critical focus
    const focusBar = dom.root.find((el) => el.getAttribute("data-focused-good") !== null)!;
    expect(focusBar.getAttribute("data-focused-good")).toBe("grain");
    expect(focusBar.textContent).toContain("Grain");
    expect(focusBar.textContent).toContain("Critical");
    expect(focusBar.textContent).toContain("2.7d");

    const flaxRow = dom.root.find((el) => el.getAttribute("data-ledger-row") === "flax")!;
    expect(flaxRow.getAttribute("data-risk")).toBe("warning");
    expect(flaxRow.textContent).toContain("8");

    const clayRow = dom.root.find((el) => el.getAttribute("data-ledger-row") === "clay")!;
    expect(clayRow.getAttribute("data-risk")).toBe("warning");
    expect(clayRow.textContent).toContain("21");

    // Clicking Wine SVG node pins wine, highlights upstream chain, dims unrelated nodes (clay/flax)
    const wineNode = dom.root.find((el) => el.getAttribute("data-supply-node") === "wine")!;
    wineNode.click();
    await flush();

    const updatedFocus = dom.root.find((el) => el.getAttribute("data-focused-good") !== null)!;
    expect(updatedFocus.getAttribute("data-focused-good")).toBe("wine");
    expect(updatedFocus.textContent).toContain("Requires:");
    expect(updatedFocus.textContent).toContain("Grain");
    expect(updatedFocus.textContent).toContain("Furniture");

    const clayNodeAfterPin = dom.root.find((el) => el.getAttribute("data-supply-node") === "clay")!;
    expect(clayNodeAfterPin.className).toContain("is-dimmed");
    const grainNodeAfterPin = dom.root.find((el) => el.getAttribute("data-supply-node") === "grain")!;
    expect(grainNodeAfterPin.className).not.toContain("is-dimmed");

    // Escape key invokes onClose
    dom.win.dispatchEvent(makeEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("switches showcase snapshots, toggles D99 build rate, filters bottlenecks, sorts, and opens 3D door", async () => {
    const onOpenDayLens = vi.fn();
    render(
      <EconomyLedgerView onOpenDayLens={onOpenDayLens} />,
      dom.root as unknown as Element,
    );
    await flush();

    // Toggle "With D99 builds" on neon-solo-01-b -> timber net changes from -924 to -1,558
    const buildsBtn = dom.root.find((el) => el.getAttribute("data-flow-scope") === "with-builds")!;
    buildsBtn.click();
    await flush();
    const timberRow = dom.root.find((el) => el.getAttribute("data-ledger-row") === "timber")!;
    expect(timberRow.textContent).toContain("-1,558");

    // Switch back to steady state and switch showcase to astra-castle-n3-02
    dom.root.find((el) => el.getAttribute("data-flow-scope") === "steady")!.click();
    dom.root.find((el) => el.getAttribute("data-showcase-tab") === "astra-castle-n3-02-d100")!.click();
    await flush();

    const kpiBottlenecks = dom.root.find((el) => el.getAttribute("data-kpi") === "bottlenecks")!;
    expect(kpiBottlenecks.textContent).toContain("0 critical");
    expect(kpiBottlenecks.textContent).toContain("1 warning");
    expect(kpiBottlenecks.textContent).toContain("2 tight");
    expect(kpiBottlenecks.textContent).toContain("7 healthy");
    const n3TimberRow = dom.root.find((el) => el.getAttribute("data-ledger-row") === "timber")!;
    expect(n3TimberRow.textContent).toContain("+7,212");

    // Switch to astra-castle-n20-02 -> clay is critical primary bottleneck
    dom.root.find((el) => el.getAttribute("data-showcase-tab") === "astra-castle-n20-02-d100")!.click();
    await flush();
    const n20Focus = dom.root.find((el) => el.getAttribute("data-focused-good") !== null)!;
    expect(n20Focus.getAttribute("data-focused-good")).toBe("clay");

    // Filter to bottlenecks only -> 3 rows (clay critical, flax warning, grain warning)
    dom.root.find((el) => el.getAttribute("data-tier-filter") === "bottlenecks")!.click();
    await flush();
    const bRows = dom.root.findAll((el) => el.getAttribute("data-ledger-row") !== null);
    expect(bRows.map((r) => r.getAttribute("data-ledger-row"))).toEqual(["grain", "flax", "clay"]);

    // Sort by stock ascending/descending
    dom.root.find((el) => el.getAttribute("data-tier-filter") === "all")!.click();
    await flush();
    const stockSortBtn = dom.root.find((el) => el.getAttribute("data-sort-col") === "stock")!;
    stockSortBtn.click(); // desc first: bricks (1,028,057) at top
    await flush();
    const sortedDesc = dom.root.findAll((el) => el.getAttribute("data-ledger-row") !== null);
    expect(sortedDesc[0]?.getAttribute("data-ledger-row")).toBe("bricks");

    // Click "Inspect Day 100 in 3D" door -> fires callback with runId, day, lens, and focusedGood
    const open3dBtn = dom.root.find((el) => el.className.includes("el-open-3d-btn"))!;
    open3dBtn.click();
    expect(onOpenDayLens).toHaveBeenCalledWith("astra-castle-n20-02", 100, "trade", "clay");
  });
});

// ---------------------------------------------------------------------------
// 3. Dawn Override & Archival Atlas Design Guardrails
// ---------------------------------------------------------------------------

describe("economy-ledger Dawn theme and copy guardrails", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(async () => {
    render(null, dom.root as unknown as Element);
    await flush();
    dom.restore();
  });

  it("emits zero user-facing dusk, zero OpenERiDU/OpenEridu, zero coral, and zero pill/pulse/uppercase slop across all source and rendered output", async () => {
    for (const src of [ledgerModelRaw, ledgerViewRaw, ledgerCssRaw]) {
      expect(src.toLowerCase()).not.toContain("#e8846b");
      expect(src).not.toMatch(/\bdusk\b/i);
      expect(src).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(src).not.toMatch(/border-radius:\s*999/);
      expect(src).not.toMatch(/animate-pulse/);
      expect(src).not.toMatch(/text-transform:\s*uppercase/i);
    }

    const serializedModel = JSON.stringify({
      nodes: SUPPLY_CHAIN_NODES,
      edges: SUPPLY_CHAIN_EDGES,
      showcases: ECONOMY_SHOWCASE_SNAPSHOTS,
    });
    expect(serializedModel.toLowerCase()).not.toContain("#e8846b");
    expect(serializedModel).not.toMatch(/\bdusk\b/i);
    expect(serializedModel).not.toMatch(/OpenERiDU|OpenEridu/);

    for (const sc of ECONOMY_SHOWCASE_SNAPSHOTS) {
      render(
        <EconomyLedgerView initialShowcaseId={sc.id} />,
        dom.root as unknown as Element,
      );
      await flush();
      const renderedText = dom.root.textContent;
      expect(renderedText).not.toMatch(/\bdusk\b/i);
      expect(renderedText).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(renderedText.toLowerCase()).not.toContain("#e8846b");
    }
  });
});
