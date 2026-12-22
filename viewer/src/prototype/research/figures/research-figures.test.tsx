/// <reference types="vite/client" />
import { render, type ComponentChildren } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORPUS_FACTS } from "../../corpus-facts";
import {
  LAYER_DIVERGENCE_STATS,
  LAYER_SHOWCASE_DAYS,
  LayerDivergenceCard,
  type LayerInspectTarget,
} from "./layer-divergence-card";
import {
  RegimeScatterSvg,
  buildRegimeScatterDataset,
} from "./regime-scatter-svg";
import {
  ScalingCurveSvg,
  buildScalingCurveDataset,
} from "./scaling-curve-svg";
import scalingSource from "./scaling-curve-svg.tsx?raw";
import regimeSource from "./regime-scatter-svg.tsx?raw";
import layerSource from "./layer-divergence-card.tsx?raw";

/* ───────────────────── Zero-Dependency Micro-DOM Harness for Preact 11 ───────────────────── */

interface MicroListener {
  fn: (event: MicroEvent) => void;
}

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
  readonly listeners = new Map<string, MicroListener[]>();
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
    if (val) {
      this.appendChild(this.ownerDocument.createTextNode(val));
    }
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

  addEventListener(type: string, fn: (event: MicroEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (event: MicroEvent) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((item) => item.fn === fn);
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
        // noop for single-node dispatch
      },
    };
    const list = this.listeners.get(type) ?? [];
    for (const entry of [...list]) {
      entry.fn.call(this, ev);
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

const mountedContainers: MicroElement[] = [];

function mount(vnode: ComponentChildren): MicroElement {
  const doc = new MicroDocument();
  const container = doc.createElement("div");
  mountedContainers.push(container);
  act(() => {
    render(vnode, container as unknown as Element);
  });
  return container;
}

afterEach(() => {
  while (mountedContainers.length > 0) {
    const c = mountedContainers.pop()!;
    act(() => {
      render(null, c as unknown as Element);
    });
  }
});

/* ───────────────────── 1. ScalingCurveSvg Tests ───────────────────── */

describe("ScalingCurveSvg (interactive log-scale 9-model scaling figure)", () => {
  it("builds exact grounded series across all 9 models and N ∈ {1,2,3,5,10,20}", () => {
    const std = buildScalingCurveDataset(undefined, "standard");
    expect(std.modelCount).toBe(CORPUS_FACTS.modelCount);
    expect(std.totalRuns).toBe(CORPUS_FACTS.totalStandardRuns);

    const all = buildScalingCurveDataset(undefined, "all");
    expect(all.modelCount).toBe(CORPUS_FACTS.modelCount);
    expect(all.totalRuns).toBe(CORPUS_FACTS.totalCompleteRuns);

    const coop = buildScalingCurveDataset(undefined, "contrib");
    expect(coop.totalRuns).toBe(CORPUS_FACTS.totalContribRuns);

    // Exact N=20 matched-seed retention ratios (no fabricated values for solo-less models)
    const byModel = new Map(std.series.map((s) => [s.modelKey, s]));
    const n20Of = (model: string) => byModel.get(model)?.points.find((p) => p.n === 20);

    expect(n20Of("GPT-6.2 Astra")?.retentionRatio).toBe(0.2348);
    expect(n20Of("GPT-6.2 Sol")?.retentionRatio).toBe(0.8392);
    expect(n20Of("Gemini 4 Neon")?.retentionRatio).toBe(0.3425);
    expect(n20Of("Gemini 4 Hydrogen")?.retentionRatio).toBe(0.7868);
    expect(n20Of("Claude Opus 5.5")?.retentionRatio).toBe(0.0723);

    expect(n20Of("Claude Fable 5.2")?.retentionRatio).toBeNull();
    expect(n20Of("GPT-6.1 Terra")?.retentionRatio).toBeNull();
    expect(n20Of("Inkling 2 Mini")?.retentionRatio).toBeNull();
    expect(byModel.get("Inkling 2 Small")?.points.every((p) => p.retentionRatio === null)).toBe(true);
  });

  it("renders accessible SVG with all 9 models, hover tooltip (n, median, retention), and click/Enter callbacks", () => {
    const onOpenRun = vi.fn();
    const root = mount(<ScalingCurveSvg theme="light" onOpenRun={onOpenRun} />);

    // Accessible SVG with grounded ARIA label
    const svg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(svg).toBeDefined();
    expect(svg?.getAttribute("aria-label")).toContain("9 frontier models");
    expect(svg?.getAttribute("aria-label")).toContain("n=149");

    // All 9 models appear in the interactive legend
    const legendItems = findAllByTestId(root, "scaling-legend-item");
    expect(legendItems).toHaveLength(9);

    // Exact plotted point count equals sum of (model, N) cells in standard framing
    const expectedPoints = buildScalingCurveDataset(undefined, "standard").series.reduce(
      (sum, s) => sum + s.points.length,
      0,
    );
    const plottedPoints = findAllByTestId(root, "scaling-point");
    expect(plottedPoints).toHaveLength(expectedPoints);

    // Hover GPT-6.2 Astra N=20 -> displays n=2, median score, and 23.5% solo retention
    const astraN20 = plottedPoints.find(
      (el) => el.getAttribute("data-model") === "GPT-6.2 Astra" && el.getAttribute("data-n") === "20",
    );
    expect(astraN20).toBeDefined();
    const expectedRunId = astraN20!.getAttribute("data-run-id")!;
    expect(expectedRunId).toMatch(/^astra-castle-n20-0[12]$/);

    act(() => {
      astraN20!.dispatch("mouseenter");
    });

    const tooltip = findByTestId(root, "scaling-tooltip");
    expect(tooltip).toBeDefined();
    expect(tooltip!.textContent).toContain("GPT-6.2 Astra");
    expect(tooltip!.textContent).toContain("N=20 · n=2");
    expect(tooltip!.textContent).toContain("23.5% of solo");
    expect(tooltip!.textContent).toContain(expectedRunId);

    // Clicking the plotted point opens the city
    act(() => {
      astraN20!.dispatch("click");
    });
    expect(onOpenRun).toHaveBeenCalledTimes(1);
    expect(onOpenRun).toHaveBeenCalledWith(expectedRunId);

    // Keyboard Enter also triggers onOpenRun
    const solN20 = plottedPoints.find(
      (el) => el.getAttribute("data-model") === "GPT-6.2 Sol" && el.getAttribute("data-n") === "20",
    );
    expect(solN20).toBeDefined();
    act(() => {
      solN20!.dispatch("keydown", { key: "Enter" });
    });
    expect(onOpenRun).toHaveBeenCalledTimes(2);
    expect(onOpenRun).toHaveBeenLastCalledWith(solN20!.getAttribute("data-run-id"));

    // Hover a model without solo baseline -> honest fallback label
    const miniN20 = plottedPoints.find(
      (el) => el.getAttribute("data-model") === "Inkling 2 Mini" && el.getAttribute("data-n") === "20",
    );
    expect(miniN20).toBeDefined();
    act(() => {
      miniN20!.dispatch("mouseenter");
    });
    expect(findByTestId(root, "scaling-tooltip")?.textContent).toContain("No N=1 solo baseline");

    // Switching framing tab to "All runs" updates dataset to 199 complete worlds
    const allRunsTab = findAll(root, (el) => el.localName === "button" && el.textContent.trim() === "All runs")[0];
    expect(allRunsTab).toBeDefined();
    act(() => {
      allRunsTab!.dispatch("click");
    });
    const figureEl = findAll(root, (el) => el.localName === "figure")[0];
    expect(figureEl?.getAttribute("data-run-count")).toBe("199");

    // Switching Y-axis metric to "Per agent" updates SVG aria-label
    const perAgentBtn = findAll(root, (el) => el.localName === "button" && el.textContent.trim() === "Per agent")[0];
    expect(perAgentBtn).toBeDefined();
    act(() => {
      perAgentBtn!.dispatch("click");
    });
    const updatedSvg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(updatedSvg?.getAttribute("aria-label")).toContain("per-agent score");

    // Pinning a legend item toggles aria-pressed and dims sibling legend buttons
    const astraLegend = findAllByTestId(root, "scaling-legend-item").find(
      (el) => el.getAttribute("data-model") === "GPT-6.2 Astra",
    );
    expect(astraLegend).toBeDefined();
    act(() => {
      astraLegend!.dispatch("click");
    });
    expect(astraLegend?.getAttribute("aria-pressed")).toBe("true");
  });
});

/* ───────────────────── 2. RegimeScatterSvg Tests ───────────────────── */

describe("RegimeScatterSvg (Act II 179-continuation regime map)", () => {
  it("reconciles exact continuation and 5-regime counts 1:1 with CORPUS_FACTS", () => {
    const ds = buildRegimeScatterDataset();
    expect(ds.counts.total).toBe(CORPUS_FACTS.totalContinuations);
    expect(ds.counts.total).toBe(179);
    expect(ds.counts.accelerating).toBe(12);
    expect(ds.counts.linear).toBe(136);
    expect(ds.counts.decelerating).toBe(26);
    expect(ds.counts.stalled).toBe(4);
    expect(ds.counts.reversal).toBe(1);
    expect(ds.peakPoint?.runId).toBe(CORPUS_FACTS.peakContinuation.runId);
    expect(ds.peakPoint?.multiple).toBeCloseTo(CORPUS_FACTS.peakContinuation.multiple, 1);
  });

  it("renders all 179 interactive dots, exact regime filters, hover tooltips, and click-to-open-city", () => {
    const onOpenRun = vi.fn();
    const root = mount(<RegimeScatterSvg theme="light" onOpenRun={onOpenRun} />);

    // Accessible SVG ARIA label carries exact grounded counts
    const svg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(svg).toBeDefined();
    const aria = svg?.getAttribute("aria-label") ?? "";
    expect(aria).toContain("179 continuations");
    expect(aria).toContain("12 accelerating");
    expect(aria).toContain("136 steady growth");
    expect(aria).toContain("26 decelerating");
    expect(aria).toContain("4 stalled");
    expect(aria).toContain("1 went backwards");

    // Exact 179 plotted SVG dots broken down by regime
    const dots = findAllByTestId(root, "regime-point");
    expect(dots).toHaveLength(179);
    expect(dots.filter((d) => d.getAttribute("data-regime") === "accelerating")).toHaveLength(12);
    expect(dots.filter((d) => d.getAttribute("data-regime") === "linear")).toHaveLength(136);
    expect(dots.filter((d) => d.getAttribute("data-regime") === "decelerating")).toHaveLength(26);
    expect(dots.filter((d) => d.getAttribute("data-regime") === "stalled")).toHaveLength(4);
    expect(dots.filter((d) => d.getAttribute("data-regime") === "reversal")).toHaveLength(1);

    // Hover Episode 1 flagship `astra-castle-n20-02` -> exact tooltip readout
    const ep1Dot = dots.find((d) => d.getAttribute("data-run-id") === "astra-castle-n20-02");
    expect(ep1Dot).toBeDefined();
    act(() => {
      ep1Dot!.dispatch("mouseenter");
    });
    const tooltip = findByTestId(root, "regime-tooltip");
    expect(tooltip).toBeDefined();
    expect(tooltip!.textContent).toContain("astra-castle-n20-02");
    expect(tooltip!.textContent).toContain("Accelerating");
    expect(tooltip!.textContent).toContain("77.1×");

    // Click Ep1 dot and lone reversal dot -> invoke onOpenRun with exact run IDs
    act(() => {
      ep1Dot!.dispatch("click");
    });
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n20-02");

    const revDot = dots.find((d) => d.getAttribute("data-regime") === "reversal");
    expect(revDot?.getAttribute("data-run-id")).toBe("neon-solo-01-b");
    act(() => {
      revDot!.dispatch("click");
    });
    expect(onOpenRun).toHaveBeenCalledWith("neon-solo-01-b");
    expect(onOpenRun).toHaveBeenCalledTimes(2);

    // Filtering by Accelerating updates summary and ghosts non-accelerating points
    const accelTab = findByTestId(root, "regime-filter-accelerating");
    expect(accelTab).toBeDefined();
    act(() => {
      accelTab!.dispatch("click");
    });
    expect(root.textContent).toContain("Showing 12 of 179");
    const updatedDots = findAllByTestId(root, "regime-point");
    const activeDots = updatedDots.filter((d) => !(d.getAttribute("class") ?? "").includes("is-ghost"));
    expect(activeDots).toHaveLength(12);
  });
});

/* ───────────────────── 3. LayerDivergenceCard Tests ───────────────────── */

describe("LayerDivergenceCard (4-layer network centrality divergence)", () => {
  it("renders verified #461 corpus statistics, accessible 4-layer SVG, and clickable Inspect this day doors", () => {
    const onInspectDay = vi.fn<(target: LayerInspectTarget) => void>();
    const onOpenRun = vi.fn<(runId: string, day?: number) => void>();

    const root = mount(
      <LayerDivergenceCard onInspectDay={onInspectDay} onOpenRun={onOpenRun} />,
    );

    // Verified #461 headline numbers (unified 99 active 4-layer run-days across 16 large runs)
    expect(findByTestId(root, "divergence-stat-talk-auto")?.textContent).toContain("92.9%");
    expect(findByTestId(root, "divergence-stat-talk-auto")?.textContent).toContain("92/99");
    expect(findByTestId(root, "divergence-stat-talk-pw")?.textContent).toContain("89.9%");
    expect(findByTestId(root, "divergence-stat-talk-pw")?.textContent).toContain("89/99");
    expect(findByTestId(root, "divergence-stat-all4")?.textContent).toContain("42.4%");
    expect(findByTestId(root, "divergence-stat-all4")?.textContent).toContain("42/99");
    expect(LAYER_DIVERGENCE_STATS.expandedRunsAll4Active).toBe(16);
    expect(LAYER_DIVERGENCE_STATS.expandedRunDaysAll4Active).toBe(99);
    expect(LAYER_DIVERGENCE_STATS.runsAudited).toBe(52);
    expect(LAYER_SHOWCASE_DAYS).toHaveLength(2);

    // Accessible parallel-rank SVG defaults to astra-castle-n20-02 Day 13
    const svg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(svg).toBeDefined();
    expect(svg?.getAttribute("aria-label")).toContain("astra-castle-n20-02 Day 13");
    expect(svg?.getAttribute("aria-label")).toContain("Agent-19");
    expect(svg?.getAttribute("aria-label")).toContain("Agent-12");
    expect(svg?.getAttribute("aria-label")).toContain("Agent-11");
    expect(svg?.getAttribute("aria-label")).toContain("Agent-20");

    // Both flagship showcase cards expose clickable "Inspect this day" buttons
    const inspectD13 = findByTestId(root, "inspect-day-astra-castle-n20-02-d13");
    const inspectD17 = findByTestId(root, "inspect-day-astra-castle-n20-01-d17");
    expect(inspectD13?.textContent).toContain("Inspect this day");
    expect(inspectD17?.textContent).toContain("Inspect this day");

    act(() => {
      inspectD13!.dispatch("click");
    });
    expect(onInspectDay).toHaveBeenCalledWith({
      runId: "astra-castle-n20-02",
      day: 13,
      lens: "policies",
      seat: undefined,
    });
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n20-02", 13);

    act(() => {
      inspectD17!.dispatch("click");
    });
    expect(onInspectDay).toHaveBeenCalledWith({
      runId: "astra-castle-n20-01",
      day: 17,
      lens: "policies",
      seat: undefined,
    });
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n20-01", 17);

    // Switching showcase tab updates the parallel-rank SVG to astra-castle-n20-01 Day 17
    const tabD17 = findByTestId(root, "showcase-tab-astra-castle-n20-01-d17");
    expect(tabD17).toBeDefined();
    act(() => {
      tabD17!.dispatch("click");
    });
    const updatedSvg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(updatedSvg?.getAttribute("aria-label")).toContain("astra-castle-n20-01 Day 17");
    expect(updatedSvg?.getAttribute("aria-label")).toContain("Agent-5");
    expect(updatedSvg?.getAttribute("aria-label")).toContain("Agent-18");
  });
});

/* ───────────────────── 4. Palette & Copy Guardrails (Dawn Override #423) ───────────────────── */

describe("Research figures palette & copy guardrails (Blueprint §0 + #423)", () => {
  async function readSiblingCss(): Promise<string> {
    const fsSpec: string = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    return fsMod.readFileSync(new URL("./research-figures.css", import.meta.url), "utf8");
  }

  it("forbids retired coral, pill radii, dusk copy, pulsing dots, and OpenERiDU misspellings", async () => {
    const figuresCssSource = await readSiblingCss();
    const sources = [
      { name: "scaling-curve-svg.tsx", content: scalingSource },
      { name: "regime-scatter-svg.tsx", content: regimeSource },
      { name: "layer-divergence-card.tsx", content: layerSource },
      { name: "research-figures.css", content: figuresCssSource },
    ];
    for (const { content } of sources) {
      expect(content.length).toBeGreaterThan(200);
      expect(content).not.toMatch(/#e8846b/i);
      expect(content).not.toMatch(/border-radius:\s*999/);
      expect(content).not.toMatch(/\bdusk\b/i);
      expect(content).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(content).not.toMatch(/animate-pulse/);
    }
  });

  it("reserves Kiln Vermilion strictly for Act II (never in Act I scaling or network cards)", () => {
    expect(scalingSource).not.toMatch(/vermilion|#994226|#d47652/i);
    expect(layerSource).not.toMatch(/vermilion|#994226|#d47652/i);
  });
});
