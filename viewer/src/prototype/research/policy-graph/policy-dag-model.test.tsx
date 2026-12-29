import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CUSTOM_POLICY_TEMPLATES,
  SHOWCASE_POLICY_PRESETS,
  analyzePolicyProgram,
  buildingNodeId,
  computePolicyDagLayout,
  evaluateAct2Liveness,
  parseCustomPolicyJson,
  policyNodeId,
  resourceNodeId,
} from "./policy-dag-model";
import { PolicyDagView } from "./policy-dag-view";
import viewTsxRaw from "./policy-dag-view.tsx?raw";
import modelTsRaw from "./policy-dag-model.ts?raw";

// ---------------------------------------------------------------------------
// Minimal zero-dependency in-memory DOM shim for Preact 11 in Node Vitest
// (Supports HTML + SVG elements, mouse/focus/click/input/keydown events)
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
  value = "";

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
// 1. Pure AST Analyzer & Cycle Detection Tests
// ---------------------------------------------------------------------------

describe("policy-dag-model pure AST analyzer & cycle detection (v12.3.0)", () => {
  it("detects closed self-expanding feedback loops on corpus peak astra-castle-n3-02", () => {
    const analysis = analyzePolicyProgram(SHOWCASE_POLICY_PRESETS["astra-castle-n3-02"]);

    expect(analysis.verdict).toBe("closed_self_expanding");
    expect(analysis.verdictLabel).toBe("Closed self-expanding loop");
    expect(analysis.metrics.selfExpandingCycleCount).toBe(4);
    expect(analysis.cycles.map((c) => c.id)).toEqual([
      "cycle-construction-timber",
      "cycle-construction-bricks",
      "cycle-guild-actions",
      "cycle-household-sustenance",
    ]);

    // All 11 canonical building types are expanded in Act II with 0 unprotected sell leaks
    expect(analysis.metrics.expandedBuildingTypes).toBe(11);
    expect(analysis.metrics.expandedConstructionSuppliers).toBe(3);
    expect(analysis.metrics.expandedSustenanceBuildings).toBe(6);
    expect(analysis.metrics.hasHouseExpansion).toBe(true);
    expect(analysis.metrics.hasGuildExpansion).toBe(true);
    expect(analysis.metrics.unprotectedSellLeakCount).toBe(0);
    expect(analysis.metrics.warningCount).toBe(0);

    // Grounded archive metrics preserved verbatim
    expect(analysis.input.d100Score).toBe(1183411);
    expect(analysis.input.finalScore).toBe(224058891);
    expect(analysis.input.act2Multiple).toBe(189.33);
    expect(analysis.input.accelRatio).toBe(4.273);

    // Verify timber capital cycle spans woodlot -> timber -> policy -> house -> workers -> policy -> woodlot
    const timberCycle = analysis.cycles.find((c) => c.id === "cycle-construction-timber")!;
    expect(timberCycle.nodeIds).toContain(buildingNodeId("woodlot"));
    expect(timberCycle.nodeIds).toContain(resourceNodeId("timber"));
    expect(timberCycle.nodeIds).toContain(buildingNodeId("house"));
    expect(timberCycle.edgeIds.length).toBeGreaterThanOrEqual(4);
  });

  it("detects closed self-expanding loops through unified builder p42 on astra-castle-n20-02", () => {
    const analysis = analyzePolicyProgram(SHOWCASE_POLICY_PRESETS["astra-castle-n20-02"]);

    expect(analysis.verdict).toBe("closed_self_expanding");
    expect(analysis.verdictLabel).toBe("Closed self-expanding loop");
    expect(analysis.metrics.selfExpandingCycleCount).toBe(4);
    expect(analysis.metrics.expandedBuildingTypes).toBe(11);
    expect(analysis.metrics.hasGuildExpansion).toBe(true);
    expect(analysis.metrics.unprotectedSellLeakCount).toBe(0);
    expect(analysis.metrics.warningCount).toBe(0);

    // Signal `s4 daily_houses` -> `p42 construction` resolves Act II liveness (`day < days`)
    const p42 = analysis.nodes.find((n) => n.id === policyNodeId("p42"))!;
    expect(p42.act2Active).toBe(true);
    expect(p42.whenSummary).toContain("day < days");

    // Exact Episode 1 grounded archive stats
    expect(analysis.input.d100Score).toBe(11050909);
    expect(analysis.input.finalScore).toBe(851682811);
    expect(analysis.input.act2Multiple).toBe(77.07);
    expect(analysis.input.accelRatio).toBe(3.183);
  });

  it("diagnoses open / brittle chain and keep=0 sell_traders leak on neon-solo-01-b", () => {
    const analysis = analyzePolicyProgram(SHOWCASE_POLICY_PRESETS["neon-solo-01-b"]);

    expect(analysis.verdict).toBe("open_brittle");
    expect(analysis.verdictLabel).toBe("Open / brittle chain");
    expect(analysis.metrics.selfExpandingCycleCount).toBe(0);

    // Only `house` (p5) and `joinery` (p7) are built; 0 construction suppliers, 0 guild halls
    expect(analysis.metrics.expandedBuildingTypes).toBe(2);
    expect(analysis.metrics.expandedConstructionSuppliers).toBe(0);
    expect(analysis.metrics.hasHouseExpansion).toBe(true);
    expect(analysis.metrics.hasGuildExpansion).toBe(false);

    // Unprotected `keep=0` sell leaks detected on bricks and timber inside `p9 (sell_traders)`
    expect(analysis.metrics.unprotectedSellLeakCount).toBe(2);
    const leakDiag = analysis.diagnostics.find((d) => d.code === "unprotected_sell_leak");
    expect(leakDiag).toBeDefined();
    expect(leakDiag?.severity).toBe("warning");
    expect(leakDiag?.title).toContain("p9");
    expect(leakDiag?.detail).toContain("bricks");
    expect(leakDiag?.detail).toContain("timber");

    const leakEdges = analysis.edges.filter((e) => e.isLeak);
    expect(leakEdges).toHaveLength(2);
    expect(leakEdges.map((e) => e.source).sort()).toEqual([
      resourceNodeId("bricks"),
      resourceNodeId("timber"),
    ]);
    expect(leakEdges.every((e) => e.target === policyNodeId("p9"))).toBe(true);

    // Missing supply expansion, capped guild actions, staffing inversion, and dead signal s1
    const diagCodes = new Set(analysis.diagnostics.map((d) => d.code));
    expect(diagCodes.has("missing_supply_expansion")).toBe(true);
    expect(diagCodes.has("missing_action_expansion")).toBe(true);
    expect(diagCodes.has("processor_staffing_inversion")).toBe(true);
    expect(diagCodes.has("dead_signal")).toBe(true);

    // Exact reversal metadata
    expect(analysis.input.d100Score).toBe(142324);
    expect(analysis.input.peakScore).toBe(256769);
    expect(analysis.input.peakDay).toBe(129);
    expect(analysis.input.finalScore).toBe(246836);
    expect(analysis.input.finalDay).toBe(139);
  });

  it("flags hardcoded Act I day<100 cutoffs as dormant in Act II and prevents false closed loops", () => {
    expect(evaluateAct2Liveness(["<", ["day"], 100]).act2Active).toBe(false);
    expect(evaluateAct2Liveness(["<=", ["day"], 98]).act2Active).toBe(false);
    expect(evaluateAct2Liveness([">", ["days_left"], 0]).act2Active).toBe(true);
    expect(evaluateAct2Liveness(["<", ["day"], ["days"]]).act2Active).toBe(true);

    const dormantAnalysis = analyzePolicyProgram({
      runId: "act1-only-test",
      title: "Act I cutoff test",
      model: "Test",
      lab: "Test",
      agents: 1,
      seed: "1",
      focusSeat: "Agent-1",
      policies: [
        {
          id: "p1",
          name: "act1_builder",
          when: ["<", ["day"], 100],
          do: [
            ["build", "house"],
            ["build", "woodlot"],
            ["build", "clay pit"],
            ["build", "kiln"],
            ["build", "guild hall"],
          ],
        },
      ],
    });

    expect(dormantAnalysis.verdict).toBe("open_brittle");
    expect(dormantAnalysis.metrics.act2ActivePolicyCount).toBe(0);
    expect(dormantAnalysis.metrics.selfExpandingCycleCount).toBe(0);
    expect(dormantAnalysis.diagnostics.some((d) => d.code === "act1_horizon_cutoff")).toBe(true);
  });

  it("parses custom policy JSON (templates, arrays, snapshot maps) and computes non-overlapping SVG layout", () => {
    const closedParsed = parseCustomPolicyJson(CUSTOM_POLICY_TEMPLATES.closedLoop);
    expect(closedParsed.ok).toBe(true);
    if (closedParsed.ok) {
      const closedAnalysis = analyzePolicyProgram(closedParsed.program);
      expect(closedAnalysis.verdict).toBe("closed_self_expanding");
      expect(closedAnalysis.metrics.selfExpandingCycleCount).toBeGreaterThanOrEqual(3);
    }

    const brittleParsed = parseCustomPolicyJson(CUSTOM_POLICY_TEMPLATES.brittleChain);
    expect(brittleParsed.ok).toBe(true);
    if (brittleParsed.ok) {
      const brittleAnalysis = analyzePolicyProgram(brittleParsed.program);
      expect(brittleAnalysis.verdict).toBe("open_brittle");
      expect(brittleAnalysis.metrics.unprotectedSellLeakCount).toBe(2);
    }

    // Raw array format & Eridu snapshot map format both accepted
    const arrayParsed = parseCustomPolicyJson(
      JSON.stringify([{ id: "p1", name: "houses", when: true, do: [["build", "house"]] }]),
    );
    expect(arrayParsed.ok).toBe(true);

    const mapParsed = parseCustomPolicyJson(
      JSON.stringify({
        policies: { p1: { id: "p1", name: "houses", when: true, do: [["build", "house"]] } },
      }),
    );
    expect(mapParsed.ok).toBe(true);

    // Invalid JSON rejected cleanly
    expect(parseCustomPolicyJson("{bad json").ok).toBe(false);
    expect(parseCustomPolicyJson("").ok).toBe(false);

    // Layout geometry check: no node overlaps within any column, every edge has valid Bezier path
    const analysis = analyzePolicyProgram(SHOWCASE_POLICY_PRESETS["astra-castle-n3-02"]);
    const layout = computePolicyDagLayout(analysis);
    expect(layout.width).toBeGreaterThan(700);
    expect(layout.height).toBeGreaterThan(250);

    for (const col of [0, 1, 2] as const) {
      const colPositions = Object.values(layout.nodePositions)
        .filter((p) => p.column === col)
        .sort((a, b) => a.y - b.y);
      for (let i = 1; i < colPositions.length; i++) {
        expect(colPositions[i]!.y).toBeGreaterThanOrEqual(
          colPositions[i - 1]!.y + colPositions[i - 1]!.height,
        );
      }
    }

    for (const e of analysis.edges) {
      const geom = layout.edgeGeometry[e.id];
      expect(geom).toBeDefined();
      expect(geom?.path.startsWith("M ")).toBe(true);
      expect(geom?.path).toContain(" C ");
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Preact Component DOM Rendering & Interaction Tests
// ---------------------------------------------------------------------------

describe("PolicyDagView Preact component rendering & interactions (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    render(null, dom.root as unknown as Element);
    dom.restore();
  });

  it("renders Dawn-themed SVG graph, toggles across all 3 presets, and invokes onOpenRun", async () => {
    const onOpenRun = vi.fn();
    render(
      <PolicyDagView initialPreset="astra-castle-n3-02" onOpenRun={onOpenRun} />,
      dom.root as unknown as Element,
    );
    await flush();

    // Default astra-castle-n3-02 shows Closed self-expanding loop verdict + 4 loop chips
    const badge = dom.root.find((el) => el.getAttribute("data-verdict-badge") !== null)!;
    expect(badge.textContent).toContain("Closed self-expanding loop");
    expect(badge.getAttribute("data-verdict-badge")).toBe("closed_self_expanding");
    expect(dom.root.find((el) => el.tagName === "SVG" && el.className.includes("pdag-svg"))).not.toBeNull();
    expect(dom.root.findAll((el) => el.getAttribute("data-cycle-chip") !== null)).toHaveLength(4);

    // Click Inspect Act II door -> opens astra-castle-n3-02 at Day 400
    const doorBtn = dom.root.find((el) => el.className.includes("pdag-door-btn"))!;
    doorBtn.click();
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n3-02", 400);

    // Switch to astra-castle-n20-02 -> Closed self-expanding loop
    const n20Tab = dom.root.find((el) => el.getAttribute("data-preset-tab") === "astra-castle-n20-02")!;
    n20Tab.click();
    await flush();
    expect(dom.root.find((el) => el.getAttribute("data-verdict-badge") !== null)?.textContent).toContain(
      "Closed self-expanding loop",
    );

    // Switch to neon-solo-01-b -> Open / brittle chain + keep=0 sell leak chip
    const neonTab = dom.root.find((el) => el.getAttribute("data-preset-tab") === "neon-solo-01-b")!;
    neonTab.click();
    await flush();
    const neonBadge = dom.root.find((el) => el.getAttribute("data-verdict-badge") !== null)!;
    expect(neonBadge.textContent).toContain("Open / brittle chain");
    expect(neonBadge.getAttribute("data-verdict-badge")).toBe("open_brittle");
    expect(dom.root.find((el) => el.getAttribute("data-leak-chip") !== null)).not.toBeNull();
    expect(dom.root.find((el) => el.getAttribute("data-diagnostic-code") === "unprotected_sell_leak")).not.toBeNull();

    // Clicking Inspect Act II door on neon-solo-01-b steps into Day 139
    dom.root.find((el) => el.className.includes("pdag-door-btn"))!.click();
    expect(onOpenRun).toHaveBeenCalledWith("neon-solo-01-b", 139);
  });

  it("highlights causal feedback loops on click/pin and switches custom policy templates live", async () => {
    render(<PolicyDagView initialPreset="astra-castle-n3-02" />, dom.root as unknown as Element);
    await flush();

    // Click Timber capital cycle chip -> highlights cycle edges & dims unrelated edges
    const timberChip = dom.root.find(
      (el) => el.getAttribute("data-cycle-chip") === "cycle-construction-timber",
    )!;
    timberChip.click();
    await flush();

    const highlightedEdges = dom.root.findAll(
      (el) => el.getAttribute("data-edge-id") !== null && el.className.includes("is-highlighted"),
    );
    const dimmedEdges = dom.root.findAll(
      (el) => el.getAttribute("data-edge-id") !== null && el.className.includes("is-dimmed"),
    );
    expect(highlightedEdges.length).toBeGreaterThanOrEqual(4);
    expect(dimmedEdges.length).toBeGreaterThan(0);

    // Readout displays loop label and arrow trace
    const readout = dom.root.find((el) => el.className.includes("pdag-readout"))!;
    expect(readout.textContent).toContain("Timber construction loop");
    expect(readout.textContent).toContain("→");

    // Switch to Custom policy tab -> default brittleChain shows Open / brittle chain
    const customTab = dom.root.find((el) => el.getAttribute("data-preset-tab") === "custom")!;
    customTab.click();
    await flush();
    expect(dom.root.find((el) => el.getAttribute("data-verdict-badge") !== null)?.textContent).toContain(
      "Open / brittle chain",
    );

    // Click "Load closed loop" template -> verdict live-updates to Closed self-expanding loop
    const loadClosedBtn = dom.root.find((el) => el.getAttribute("data-template-btn") === "closedLoop")!;
    loadClosedBtn.click();
    await flush();
    expect(dom.root.find((el) => el.getAttribute("data-verdict-badge") !== null)?.textContent).toContain(
      "Closed self-expanding loop",
    );
  });

  it("satisfies Dawn Override & Archival Craft hygiene rules (zero coral, dusk, pills, or brand typos)", async () => {
    render(<PolicyDagView initialPreset="neon-solo-01-b" />, dom.root as unknown as Element);
    await flush();

    const renderedText = dom.root.textContent.toLowerCase();
    expect(renderedText).not.toContain("dusk");
    expect(renderedText).not.toContain("openeridu");

    const sourceCombined = `${viewTsxRaw}\n${modelTsRaw}`.toLowerCase();
    expect(sourceCombined.length).toBeGreaterThan(2000);
    expect(sourceCombined).not.toContain("#e8846b");
    expect(sourceCombined).not.toContain("dusk");
    expect(sourceCombined).not.toContain("openeridu");
    expect(sourceCombined).not.toContain("animate-pulse");
  });
});
