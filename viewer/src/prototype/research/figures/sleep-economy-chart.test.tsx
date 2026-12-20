/// <reference types="vite/client" />
import { render, type ComponentChildren } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORPUS_FACTS } from "../../corpus-facts";
import { CORPUS_RUN_SNAPSHOT } from "../eval-comparison";
import {
  RECORDED_ACT1_WAKES,
  SleepEconomyChart,
  buildSleepEconomyDataset,
} from "./sleep-economy-chart";
import sleepEconomySource from "./sleep-economy-chart.tsx?raw";

/* ───────────────────── Minimal Preact 11 Micro-DOM Harness ───────────────────── */

interface MicroEvent {
  type: string;
  key?: string;
  target: MicroElement;
  currentTarget: MicroElement;
  defaultPrevented: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

class MicroTextNode {
  readonly nodeType = 3;
  parentNode: MicroElement | null = null;
  data: string;

  constructor(text: string) {
    this.data = String(text);
  }

  get textContent(): string {
    return this.data;
  }

  get nextSibling(): MicroNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }
}

type MicroNode = MicroElement | MicroTextNode;

class MicroElement {
  readonly nodeType = 1;
  readonly localName: string;
  readonly tagName: string;
  readonly namespaceURI: string;
  readonly ownerDocument: MicroDocument;
  parentNode: MicroElement | null = null;
  readonly childNodes: MicroNode[] = [];
  readonly attrMap = new Map<string, string>();
  readonly listeners = new Map<string, Array<(ev: MicroEvent) => void>>();
  readonly style: Record<string, string | ((k: string, v: string) => void)> = {
    cssText: "",
    setProperty: (k: string, v: string) => {
      this.style[k] = v;
    },
  };
  tabIndex?: number;
  className = "";

  constructor(ownerDocument: MicroDocument, namespaceURI: string, localName: string) {
    this.ownerDocument = ownerDocument;
    this.namespaceURI = namespaceURI;
    this.localName = localName;
    this.tagName = localName.toUpperCase();
  }

  get attributes(): Array<{ name: string; value: string }> {
    return [...this.attrMap.entries()].map(([name, value]) => ({ name, value }));
  }

  get firstChild(): MicroNode | null {
    return this.childNodes[0] ?? null;
  }

  get nextSibling(): MicroNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }

  set textContent(val: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes.length = 0;
    if (val) this.appendChild(this.ownerDocument.createTextNode(val));
  }

  setAttribute(name: string, value: unknown): void {
    const str = String(value);
    this.attrMap.set(name, str);
    if (name === "class") this.className = str;
  }

  getAttribute(name: string): string | null {
    if (name === "class" && !this.attrMap.has("class") && this.className) {
      return this.className;
    }
    return this.attrMap.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrMap.delete(name);
    if (name === "class") this.className = "";
  }

  insertBefore<T extends MicroNode>(node: T, ref: MicroNode | null): T {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    if (!ref) {
      this.childNodes.push(node);
    } else {
      const idx = this.childNodes.indexOf(ref);
      if (idx >= 0) this.childNodes.splice(idx, 0, node);
      else this.childNodes.push(node);
    }
    return node;
  }

  appendChild<T extends MicroNode>(node: T): T {
    return this.insertBefore(node, null);
  }

  removeChild<T extends MicroNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  addEventListener(type: string, fn: (ev: MicroEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (ev: MicroEvent) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatch(type: string, init?: { key?: string }): MicroEvent {
    const ev: MicroEvent = {
      type,
      key: init?.key,
      target: this,
      currentTarget: this,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        // noop
      },
    };
    const list = this.listeners.get(type) ?? [];
    for (const fn of [...list]) {
      fn.call(this, ev);
    }
    return ev;
  }
}

class MicroDocument {
  readonly nodeType = 9;
  readonly documentElement: MicroElement;

  constructor() {
    this.documentElement = new MicroElement(this, "http://www.w3.org/1999/xhtml", "html");
  }

  createElementNS(ns: string, tag: string): MicroElement {
    return new MicroElement(this, ns, tag);
  }

  createElement(tag: string): MicroElement {
    return new MicroElement(this, "http://www.w3.org/1999/xhtml", tag);
  }

  createTextNode(text: string): MicroTextNode {
    return new MicroTextNode(text);
  }

  querySelector(): null {
    return null;
  }
}

function findAll(root: MicroElement, pred: (el: MicroElement) => boolean): MicroElement[] {
  const out: MicroElement[] = [];
  const walk = (node: MicroNode) => {
    if (node instanceof MicroElement) {
      if (pred(node)) out.push(node);
      for (const child of node.childNodes) walk(child);
    }
  };
  walk(root);
  return out;
}

function findByTestId(root: MicroElement, testId: string): MicroElement | undefined {
  return findAll(root, (el) => el.getAttribute("data-testid") === testId)[0];
}

function findAllByTestId(root: MicroElement, testId: string): MicroElement[] {
  return findAll(root, (el) => el.getAttribute("data-testid") === testId);
}

const mounted: MicroElement[] = [];

function mount(vnode: ComponentChildren): MicroElement {
  const doc = new MicroDocument();
  const container = doc.createElement("div");
  mounted.push(container);
  act(() => {
    render(vnode, container as unknown as Element);
  });
  return container;
}

afterEach(() => {
  while (mounted.length > 0) {
    const c = mounted.pop()!;
    act(() => {
      render(null, c as unknown as Element);
    });
  }
});

/* ───────────────────── Tests ───────────────────── */

describe("SleepEconomyChart (Inference Amortization across 179 continuations)", () => {
  it("covers all 199 corpus runs with exact verified wake counts and all 179 continuations", () => {
    expect(Object.keys(RECORDED_ACT1_WAKES)).toHaveLength(CORPUS_FACTS.totalCompleteRuns);
    for (const run of CORPUS_RUN_SNAPSHOT) {
      const w = RECORDED_ACT1_WAKES[run.name!];
      expect(typeof w).toBe("number");
      expect(w).toBeGreaterThan(0);
      expect(w).toBeLessThanOrEqual((run.n ?? 1) * (run.days ?? 100));
    }

    const ds = buildSleepEconomyDataset();
    expect(ds.points).toHaveLength(CORPUS_FACTS.totalContinuations);
    expect(ds.points).toHaveLength(179);
    expect(ds.models).toHaveLength(CORPUS_FACTS.modelCount);

    // Exact flagship wake & amortization figures
    const byId = new Map(ds.points.map((p) => [p.runId, p]));
    const ep2 = byId.get("astra-castle-n3-02")!;
    expect(ep2.totalWakes).toBe(107);
    expect(ep2.lastScore).toBe(224_058_891);
    expect(ep2.multiple).toBeCloseTo(189.33, 1);
    expect(ep2.scorePerWake).toBe(2_094_008);
    expect(ds.topAmortized?.runId).toBe("astra-castle-n3-02");

    const ep1 = byId.get("astra-castle-n20-02")!;
    expect(ep1.totalWakes).toBe(853);
    expect(ep1.lastScore).toBe(851_682_811);
    expect(ep1.multiple).toBeCloseTo(77.07, 1);
    expect(ds.peakAct2Score?.runId).toBe("astra-castle-n20-02");

    const solSolo = byId.get("sol-solo-01-b")!;
    expect(solSolo.totalWakes).toBe(15);
    expect(solSolo.multiple).toBeCloseTo(116.48, 1);

    // Upper-left Pareto frontier strictly increases in both wakes and Y
    expect(ds.paretoScorePoints.length).toBeGreaterThanOrEqual(4);
    expect(ds.paretoScorePoints.map((p) => p.runId)).toContain("astra-castle-n3-02");
    expect(ds.paretoScorePoints.map((p) => p.runId)).toContain("astra-castle-n20-02");
    for (let i = 1; i < ds.paretoScorePoints.length; i++) {
      expect(ds.paretoScorePoints[i]!.totalWakes).toBeGreaterThanOrEqual(ds.paretoScorePoints[i - 1]!.totalWakes);
      expect(ds.paretoScorePoints[i]!.lastScore).toBeGreaterThan(ds.paretoScorePoints[i - 1]!.lastScore);
    }
    expect(ds.paretoMultPoints.map((p) => p.runId)).toContain("astra-castle-n3-02");
    expect(ds.paretoMultPoints.map((p) => p.runId)).toContain("sol-solo-01-b");
  });

  it("renders all 179 interactive dots, 9-model highlight legend, hover tooltip, metric toggle, and click callbacks", () => {
    const onOpenRun = vi.fn();
    const root = mount(<SleepEconomyChart theme="light" onOpenRun={onOpenRun} />);

    // Accessible SVG ARIA label
    const svg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(svg).toBeDefined();
    expect(svg?.getAttribute("aria-label")).toContain("179 continuations");
    expect(svg?.getAttribute("aria-label")).toContain("9 models");
    expect(svg?.getAttribute("aria-label")).toContain("astra-castle-n3-02");

    // Exact 179 plotted SVG nodes and 9 legend items
    const dots = findAllByTestId(root, "sleep-point");
    expect(dots).toHaveLength(179);
    expect(findAllByTestId(root, "sleep-legend-item")).toHaveLength(9);

    // Hover astra-castle-n3-02 -> displays exact 107 wakes, 224M, 189.3×, 2.09M/wake
    const ep2Dot = dots.find((d) => d.getAttribute("data-run-id") === "astra-castle-n3-02");
    expect(ep2Dot).toBeDefined();
    expect(ep2Dot?.getAttribute("data-wakes")).toBe("107");

    act(() => {
      ep2Dot!.dispatch("mouseenter");
    });

    const tooltip = findByTestId(root, "sleep-tooltip");
    expect(tooltip).toBeDefined();
    expect(tooltip!.textContent).toContain("astra-castle-n3-02");
    expect(tooltip!.textContent).toContain("107");
    expect(tooltip!.textContent).toContain("189.3×");
    expect(tooltip!.textContent).toContain("2.09M");

    // Clicking dot invokes onOpenRun("astra-castle-n3-02")
    act(() => {
      ep2Dot!.dispatch("click");
    });
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n3-02");

    // Keyboard Enter on astra-castle-n20-02 invokes onOpenRun("astra-castle-n20-02")
    const ep1Dot = dots.find((d) => d.getAttribute("data-run-id") === "astra-castle-n20-02");
    expect(ep1Dot).toBeDefined();
    act(() => {
      ep1Dot!.dispatch("keydown", { key: "Enter" });
    });
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n20-02");

    // Clicking KPI highlight door also opens its city
    const kpiTop = findByTestId(root, "sleep-kpi-top-amortized");
    expect(kpiTop?.textContent).toContain("astra-castle-n3-02");
    act(() => {
      kpiTop!.dispatch("click");
    });
    expect(onOpenRun).toHaveBeenCalledTimes(3);

    // Switching Y-axis to "Act II multiplier" updates data-metric and SVG aria-label
    const multBtn = findByTestId(root, "sleep-metric-mult");
    expect(multBtn).toBeDefined();
    act(() => {
      multBtn!.dispatch("click");
    });
    const fig = findAll(root, (el) => el.localName === "figure")[0];
    expect(fig?.getAttribute("data-metric")).toBe("multiplier");
    const updatedSvg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(updatedSvg?.getAttribute("aria-label")).toContain("Act II multiplier");

    // Pinning GPT-6.2 Astra in legend dims non-Astra points
    const astraLegend = findAllByTestId(root, "sleep-legend-item").find(
      (el) => el.getAttribute("data-model") === "GPT-6.2 Astra",
    );
    expect(astraLegend).toBeDefined();
    act(() => {
      astraLegend!.dispatch("click");
    });
    expect(astraLegend?.getAttribute("aria-pressed")).toBe("true");
    const postPinDots = findAllByTestId(root, "sleep-point");
    const fullOpacityDots = postPinDots.filter((d) => d.getAttribute("opacity") === "1");
    expect(fullOpacityDots).toHaveLength(14); // 14 Astra continuations
  });

  it("enforces Dawn Override (#423) and anti-AI-slop palette/copy guardrails", () => {
    expect(sleepEconomySource.length).toBeGreaterThan(500);
    expect(sleepEconomySource).not.toMatch(/#e8846b/i);
    expect(sleepEconomySource).not.toMatch(/border-radius:\s*999/);
    expect(sleepEconomySource).not.toMatch(/\bdusk\b/i);
    expect(sleepEconomySource).not.toMatch(/OpenERiDU|OpenEridu/);
    expect(sleepEconomySource).not.toMatch(/animate-pulse/);
  });
});
