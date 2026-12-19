import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CORPUS_FACTS } from "../../corpus-facts";
import {
  buildSeedVarianceMatrix,
  formatCvPercent,
  formatSpreadRatio,
  formatVarianceValue,
  quantileSorted,
  sampleStdDev,
} from "./seed-variance-matrix";
import { SeedVarianceView } from "./seed-variance-view";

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
  disabled = false;

  constructor(tag: string) {
    super(1, tag.toUpperCase());
    this.tagName = tag.toUpperCase();
  }

  get className(): string { return this.attrs.get("class") ?? ""; }
  set className(v: string) { this.attrs.set("class", String(v ?? "")); }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
    if (name === "value") this.value = String(value);
    if (name === "disabled") this.disabled = value !== "false";
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === "disabled") this.disabled = false;
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  click(): void {
    if (this.disabled) return;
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
// 1. Pure Seed Variance Matrix Math & Grounded Corpus Statistics
// ---------------------------------------------------------------------------

describe("seed-variance-matrix pure analytics (v12.3.0)", () => {
  it("computes exact Bessel-corrected sampleStdDev and Type-7 linear quantiles", () => {
    expect(sampleStdDev([42])).toBeNull();
    expect(sampleStdDev([10, 20])).toBeCloseTo(Math.SQRT2 * 5, 6);
    expect(sampleStdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.1380899, 5);

    expect(quantileSorted([10, 20], 0.25)).toBe(12.5);
    expect(quantileSorted([10, 20], 0.5)).toBe(15);
    expect(quantileSorted([10, 20], 0.75)).toBe(17.5);
    expect(quantileSorted([1, 2, 3, 4, 5, 6], 0.25)).toBe(2.25);
    expect(quantileSorted([1, 2, 3, 4, 5, 6], 0.75)).toBe(4.75);
  });

  it("computes exact Astra N=3 (189.33x vs 35.61x) and Astra N=20 (77.07x vs 37.70x) sibling divergence cells", () => {
    const mat = buildSeedVarianceMatrix(undefined, { metric: "act2Multiple", framing: "standard" });
    const astraRow = mat.rows.find((r) => r.modelKey === "GPT-6.2 Astra")!;
    expect(astraRow).toBeDefined();

    // Astra N=3: astra-castle-n3-02 (189.33x) vs astra-castle-n3-01 (35.61x)
    const n3 = astraRow.cellsByN[3]!;
    expect(n3.count).toBe(2);
    expect(n3.maxRun.runId).toBe("astra-castle-n3-02");
    expect(n3.maxRun.value).toBe(189.33);
    expect(n3.minRun.runId).toBe("astra-castle-n3-01");
    expect(n3.minRun.value).toBe(35.61);
    expect(n3.spreadRatio).toBe(5.32);
    expect(n3.cv).toBe(0.9664);
    expect(n3.iqr).toBe(76.86);
    expect(n3.intensityTier).toBe(4);
    expect(n3.extremePair?.runIdA).toBe("astra-castle-n3-02");
    expect(n3.extremePair?.runIdB).toBe("astra-castle-n3-01");
    expect(formatVarianceValue(n3.maxRun.value, "act2Multiple")).toBe("189.33×");
    expect(formatVarianceValue(n3.minRun.value, "act2Multiple")).toBe("35.61×");
    expect(formatCvPercent(n3.cv)).toBe("96.6%");
    expect(formatSpreadRatio(n3.spreadRatio)).toBe("5.32×");

    // Astra N=20: astra-castle-n20-02 (77.07x) vs astra-castle-n20-01 (37.70x) + Act II rank flip!
    const n20 = astraRow.cellsByN[20]!;
    expect(n20.count).toBe(2);
    expect(n20.maxRun.runId).toBe("astra-castle-n20-02");
    expect(n20.maxRun.value).toBe(77.07);
    expect(n20.minRun.runId).toBe("astra-castle-n20-01");
    expect(n20.minRun.value).toBe(37.7);
    expect(n20.spreadRatio).toBe(2.04);
    expect(n20.hasAct2RankFlip).toBe(true);
    expect(n20.extremePair?.rankFlippedInAct2).toBe(true);
    expect(n20.extremePair?.runIdA).toBe("astra-castle-n20-02");
    expect(n20.extremePair?.runIdB).toBe("astra-castle-n20-01");

    // Astra N=2 has only 1 Act II continuation -> honest singleton (null CV/IQR/spreadRatio)
    const n2Act2 = astraRow.cellsByN[2]!;
    expect(n2Act2.count).toBe(1);
    expect(n2Act2.cv).toBeNull();
    expect(n2Act2.iqr).toBeNull();
    expect(n2Act2.spreadRatio).toBeNull();
    expect(n2Act2.extremePair).toBeNull();
  });

  it("captures multi-seed spreads across Hydrogen (n=6), Sol solo (n=10), Neon stall (N=3), and all 199 corpus runs", () => {
    const act2Std = buildSeedVarianceMatrix(undefined, { metric: "act2Multiple", framing: "standard" });

    // Sol N=1 solo: 10 seeds, sol-solo-01-b (116.48x) vs sol-solo-01-e (9.35x) = 12.46x spread
    const solRow = act2Std.rows.find((r) => r.modelKey === "GPT-6.2 Sol")!;
    const solSolo = solRow.cellsByN[1]!;
    expect(solSolo.count).toBe(10);
    expect(solSolo.maxRun.runId).toBe("sol-solo-01-b");
    expect(solSolo.maxRun.value).toBe(116.48);
    expect(solSolo.minRun.runId).toBe("sol-solo-01-e");
    expect(solSolo.minRun.value).toBe(9.35);
    expect(solSolo.spreadRatio).toBe(12.46);

    // Neon N=3: neon-castle-n3-02 (9.79x) vs stalled neon-castle-n3-01 (1.83x) = 5.35x spread
    const neonRow = act2Std.rows.find((r) => r.modelKey === "Gemini 4 Neon")!;
    const neonN3 = neonRow.cellsByN[3]!;
    expect(neonN3.spreadRatio).toBe(5.35);
    expect(neonN3.hasEarlyStop).toBe(true);

    // Hydrogen N=20: 6 distinct seeds (1..6)
    const hydroRow = act2Std.rows.find((r) => r.modelKey === "Gemini 4 Hydrogen")!;
    const hydroN20 = hydroRow.cellsByN[20]!;
    expect(hydroN20.count).toBe(6);
    expect(hydroN20.distinctSeeds).toBe(6);
    expect(hydroN20.iqr).not.toBeNull();
    expect(hydroN20.cv).not.toBeNull();

    // Day 100 across framing="all" covers every single one of the 199 runs in CORPUS_RUN_SNAPSHOT
    const allDay100 = buildSeedVarianceMatrix(undefined, { metric: "day100", framing: "all" });
    expect(allDay100.summary.totalRunsIncluded).toBe(CORPUS_FACTS.totalCompleteRuns);
    expect(allDay100.summary.totalModels).toBe(CORPUS_FACTS.modelCount);

    // Day 100 Astra N=3 spread = 1,183,411 / 183,756 = 6.44x; Astra N=20 = 13,780,860 / 11,050,909 = 1.25x
    const astraDay100 = buildSeedVarianceMatrix(undefined, { metric: "day100", framing: "standard" })
      .rows.find((r) => r.modelKey === "GPT-6.2 Astra")!;
    expect(astraDay100.cellsByN[3]!.spreadRatio).toBe(6.44);
    expect(astraDay100.cellsByN[20]!.spreadRatio).toBe(1.25);
    expect(astraDay100.cellsByN[20]!.maxRun.runId).toBe("astra-castle-n20-01");
    expect(astraDay100.cellsByN[2]!.count).toBe(2);
    expect(astraDay100.cellsByN[2]!.spreadRatio).toBe(1.64);

    // Cooperative framing includes Opus 4-seed cells
    const coop = buildSeedVarianceMatrix(undefined, { metric: "act2Multiple", framing: "contrib" });
    const opusCoop = coop.rows.find((r) => r.modelKey === "Claude Opus 5.5")!;
    expect(opusCoop.cellsByN[20]!.count).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// 2. Interactive SeedVarianceView Component & 1-Click onOpenPair Tests
// ---------------------------------------------------------------------------

describe("SeedVarianceView interactive matrix & callbacks (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    render(null, dom.root as unknown as Element);
    dom.restore();
  });

  it("renders Astra N=3 default inspector, selects Astra N=20 cell, and invokes 1-click onOpenPair", async () => {
    const onOpenPair = vi.fn();
    const onClose = vi.fn();

    render(
      <SeedVarianceView onOpenPair={onOpenPair} onClose={onClose} />,
      dom.root as unknown as Element,
    );
    await flush();

    // Default pre-selected cell is GPT-6.2 Astra|3 (189.33x vs 35.61x)
    const inspector = dom.root.find((el) => el.getAttribute("data-selected-cell") !== null)!;
    expect(inspector.getAttribute("data-selected-cell")).toBe("GPT-6.2 Astra|3");
    expect(dom.root.textContent).toContain("189.33×");
    expect(dom.root.textContent).toContain("35.61×");
    expect(dom.root.textContent).toContain("5.32×");

    // 1-click Dawn Orange CTA opens Astra N=3 pair directly into RunDiffView
    const cta = dom.root.find((el) => el.getAttribute("data-action") === "open-selected-pair")!;
    cta.click();
    expect(onOpenPair).toHaveBeenCalledWith("astra-castle-n3-02", "astra-castle-n3-01");

    // Click Astra N=20 matrix cell -> switches inspector to 77.07x vs 37.70x with rank flip
    const astraN20Cell = dom.root.find((el) => el.getAttribute("data-cell-key") === "GPT-6.2 Astra|20")!;
    astraN20Cell.click();
    await flush();

    const inspectorAfter = dom.root.find((el) => el.getAttribute("data-selected-cell") !== null)!;
    expect(inspectorAfter.getAttribute("data-selected-cell")).toBe("GPT-6.2 Astra|20");
    expect(inspectorAfter.textContent).toContain("77.07×");
    expect(inspectorAfter.textContent).toContain("37.70×");
    expect(inspectorAfter.textContent).toContain("Act II rank flip detected");

    const ctaN20 = dom.root.find((el) => el.getAttribute("data-action") === "open-selected-pair")!;
    ctaN20.click();
    expect(onOpenPair).toHaveBeenCalledWith("astra-castle-n20-02", "astra-castle-n20-01");

    // Direct 1-click "Diff pair ->" button inside the ranked divergences table
    const directBtn = dom.root.find(
      (el) => el.getAttribute("data-open-pair") === "neon-castle-n3-02|neon-castle-n3-01",
    )!;
    expect(directBtn).not.toBeNull();
    directBtn.click();
    expect(onOpenPair).toHaveBeenCalledWith("neon-castle-n3-02", "neon-castle-n3-01");

    // Escape closes the view
    dom.win.dispatchEvent(makeEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("toggles CV / IQR stat modes, switches metrics & framings, filters rank flips, and enforces Dawn Override", async () => {
    const onOpenPair = vi.fn();

    render(
      <SeedVarianceView onOpenPair={onOpenPair} />,
      dom.root as unknown as Element,
    );
    await flush();

    // Switch cell readout from Max/Min -> CV -> IQR
    const cvBtn = dom.root.find((el) => el.getAttribute("data-stat-mode") === "cv")!;
    cvBtn.click();
    await flush();
    const astraN3CellCv = dom.root.find((el) => el.getAttribute("data-cell-key") === "GPT-6.2 Astra|3")!;
    expect(astraN3CellCv.textContent).toContain("96.6%");

    const iqrBtn = dom.root.find((el) => el.getAttribute("data-stat-mode") === "iqr")!;
    iqrBtn.click();
    await flush();
    const astraN3CellIqr = dom.root.find((el) => el.getAttribute("data-cell-key") === "GPT-6.2 Astra|3")!;
    expect(astraN3CellIqr.textContent).toContain("76.86×");

    // Toggle "Rank flips only" filter in divergences ledger -> keeps Astra N=20, excludes non-flipping Astra N=3
    const flipToggle = dom.root.find((el) => el.getAttribute("data-action") === "toggle-rank-flips")!;
    flipToggle.click();
    await flush();
    const flipRows = dom.root.findAll((el) => el.getAttribute("data-divergence-row") !== null);
    expect(flipRows.length).toBeGreaterThan(0);
    expect(flipRows.some((r) => r.getAttribute("data-divergence-row") === "GPT-6.2 Astra|20")).toBe(true);
    expect(flipRows.some((r) => r.getAttribute("data-divergence-row") === "GPT-6.2 Astra|3")).toBe(false);

    // Select Hydrogen N=20 (n=6) and click an individual non-leader seed chip -> calls onOpenPair(maxRun, clickedRun)
    const hydroCell = dom.root.find((el) => el.getAttribute("data-cell-key") === "Gemini 4 Hydrogen|20")!;
    hydroCell.click();
    await flush();
    const minChip = dom.root.find((el) => el.getAttribute("data-seed-run") === "hydrogen-castle-n20-03")!;
    minChip.click();
    expect(onOpenPair).toHaveBeenCalledWith("hydrogen-castle-n20-06", "hydrogen-castle-n20-03");

    // Switch to Day 100 metric + Cooperative framing and verify Dawn Override (#423) hygiene
    const d100Tab = dom.root.find((el) => el.getAttribute("data-metric-tab") === "day100")!;
    d100Tab.click();
    const coopTab = dom.root.find((el) => el.getAttribute("data-framing-tab") === "contrib")!;
    coopTab.click();
    await flush();

    const text = dom.root.textContent;
    expect(text).toContain("Claude Opus 5.5");
    expect(text).not.toMatch(/OpenERiDU|OpenEridu/);
    expect(text).not.toMatch(/\bdusk\b/i);
  });
});
