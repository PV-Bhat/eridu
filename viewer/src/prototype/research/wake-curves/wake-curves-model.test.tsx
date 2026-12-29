/// <reference types="vite/client" />
import { render, type ComponentChildren } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveModelBrand } from "../../brand";
import { WakeCurvesChart } from "./wake-curves-chart";
import {
  WAKE_CURVES_MODELS,
  WAKE_CURVES_TOTAL_RUNS,
  WAKE_DAYS,
  WAKE_N_GROUPS,
  computeWakeSeriesStats,
  getWakeCurvesForGroup,
  getWakeDayReadout,
  getWakePhase,
  resolveWakeStrokeColor,
  smoothWakeCurveGaussian5,
  smoothWakeCurveRolling5,
  type WakeNGroup,
} from "./wake-curves-model";
import modelSource from "./wake-curves-model.ts?raw";
import chartSource from "./wake-curves-chart.tsx?raw";

/* ───────────────────── Zero-Dependency Micro-DOM Harness for Preact 11 ───────────────────── */

interface MicroListener {
  fn: (event: MicroEvent) => void;
}

interface MicroEvent {
  type: string;
  key?: string;
  shiftKey?: boolean;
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

  dispatch(type: string, init?: { key?: string; shiftKey?: boolean }): MicroEvent {
    const ev: MicroEvent = {
      type,
      key: init?.key,
      shiftKey: init?.shiftKey ?? false,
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

function totalVariation(values: readonly number[]): number {
  let tv = 0;
  for (let i = 1; i < values.length; i++) {
    tv += Math.abs((values[i] ?? 0) - (values[i - 1] ?? 0));
  }
  return tv;
}

/* ───────────────────── 1. Embedded Ground-Truth Data & Bounds Tests ───────────────────── */

describe("wake-curves-model: verified 100-day coverage, bounds, and brand parity", () => {
  it("verifies exact 100-day coverage and strict [0, 100] bounds across all models and N-groups", () => {
    expect(WAKE_DAYS).toBe(100);
    expect(WAKE_CURVES_MODELS).toHaveLength(7);
    expect(WAKE_N_GROUPS.map((g) => g.id)).toEqual(["all", "n3", "n10", "n20"]);

    const allView = getWakeCurvesForGroup("all", "raw");
    expect(allView.totalRuns).toBe(WAKE_CURVES_TOTAL_RUNS);
    expect(allView.totalRuns).toBe(129);
    expect(allView.series).toHaveLength(7);
    expect(allView.unavailableModels).toHaveLength(0);

    const groups: readonly WakeNGroup[] = ["all", "n3", "n10", "n20"];
    for (const grp of groups) {
      const view = getWakeCurvesForGroup(grp, "smoothed");
      expect(view.series.length).toBeGreaterThanOrEqual(6);
      for (const s of view.series) {
        expect(s.runCount).toBeGreaterThan(0);
        expect(s.runIds).toHaveLength(s.runCount);
        expect(s.rawDailyWakePct).toHaveLength(100);
        expect(s.smoothedDailyWakePct).toHaveLength(100);
        expect(s.activeDailyWakePct).toHaveLength(100);

        // Day 1 is always 100% awake across all runs in the benchmark
        expect(s.rawDailyWakePct[0]).toBe(100);

        for (let i = 0; i < 100; i++) {
          const rawVal = s.rawDailyWakePct[i]!;
          const smVal = s.smoothedDailyWakePct[i]!;
          expect(Number.isFinite(rawVal)).toBe(true);
          expect(rawVal).toBeGreaterThanOrEqual(0);
          expect(rawVal).toBeLessThanOrEqual(100);
          expect(Number.isFinite(smVal)).toBe(true);
          expect(smVal).toBeGreaterThanOrEqual(0);
          expect(smVal).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it("matches brand.ts color tokens, marker shapes, and dash arrays exactly", () => {
    for (const rec of WAKE_CURVES_MODELS) {
      const expected = resolveModelBrand(rec.meta.brandRawId);
      expect(rec.meta.modelName).toBe(expected.modelName);
      expect(rec.meta.modelShort).toBe(expected.modelShort);
      expect(rec.meta.labId).toBe(expected.labId);
      expect(rec.meta.accentHex).toBe(expected.accentHex);
      expect(rec.meta.seriesHex).toBe(expected.seriesHex);
      expect(rec.meta.markerShape).toBe(expected.markerShape);
      expect(rec.meta.dashArray).toBe(expected.dashArray);
      expect(resolveWakeStrokeColor(rec.meta, false)).toBe(rec.meta.lightStrokeHex);
      expect(resolveWakeStrokeColor(rec.meta, true)).toBe(rec.meta.darkStrokeHex);
    }
  });

  it("matches verified SQLite ground-truth statistics and honestly omits missing N-groups", () => {
    const n10 = getWakeCurvesForGroup("n10", "raw");
    const byId10 = new Map(n10.series.map((s) => [s.model.id, s]));

    // GPT-6.3 Astra: 100% insomnia (0 / 1,000 sleeps at N=10, cooperative framing)
    const astra63 = byId10.get("gpt-6.3-astra");
    expect(astra63).toBeDefined();
    expect(astra63?.stats.meanWakePct).toBe(100);
    expect(astra63?.stats.zeroWakeDays).toBe(0);
    expect(astra63?.stats.final10DayWakePct).toBe(100);
    expect(astra63?.rawDailyWakePct.every((v) => v === 100)).toBe(true);
    expect(astra63?.smoothedDailyWakePct.every((v) => v === 100)).toBe(true);

    // N=10 standard models match verified SQLite extraction
    expect(byId10.get("gpt-6.2-astra")?.stats.meanWakePct).toBeCloseTo(48.1, 1);
    expect(byId10.get("gemini-4-hydrogen")?.stats.meanWakePct).toBeCloseTo(40.78, 1);
    expect(byId10.get("claude-fable-5-2")?.stats.meanWakePct).toBeCloseTo(27.4, 1);
    expect(byId10.get("gpt-6.2-sol")?.stats.meanWakePct).toBeCloseTo(24.9, 1);
    expect(byId10.get("gemini-4-neon")?.stats.meanWakePct).toBeCloseTo(22.4, 1);
    expect(byId10.get("gemini-4-neon")?.stats.zeroWakeDays).toBe(18);
    expect(byId10.get("claude-opus-5-5")?.stats.meanWakePct).toBeCloseTo(17.0, 1);
    expect(byId10.get("claude-opus-5-5")?.stats.zeroWakeDays).toBe(17);

    // N=20 standard models & honest omission of GPT-6.3 Astra (n=0 at N=20 & N=3)
    const n20 = getWakeCurvesForGroup("n20", "raw");
    expect(n20.unavailableModels.map((m) => m.id)).toEqual(["gpt-6.3-astra"]);
    expect(getWakeCurvesForGroup("n3", "raw").unavailableModels.map((m) => m.id)).toEqual(["gpt-6.3-astra"]);

    const byId20 = new Map(n20.series.map((s) => [s.model.id, s]));
    expect(byId20.get("gpt-6.2-astra")?.stats.meanWakePct).toBeCloseTo(44.08, 1);
    expect(byId20.get("gpt-6.2-astra")?.rawDailyWakePct[44]).toBe(17.5); // Day 45: avg(0%, 35%)
    expect(byId20.get("gpt-6.2-astra")?.stats.day100WakePct).toBe(77.5);
    expect(byId20.get("claude-opus-5-5")?.stats.meanWakePct).toBeCloseTo(14.28, 1);
    expect(byId20.get("claude-opus-5-5")?.stats.zeroWakeDays).toBe(12);
    expect(byId20.get("claude-fable-5-2")?.stats.final10DayWakePct).toBe(13.5);
  });
});

/* ───────────────────── 2. Smoothing Monotonicity, Bounds & Summary Stats Tests ───────────────────── */

describe("wake-curves-model: smoothing monotonicity, bounds, and stats math", () => {
  it("preserves exact monotonicity on increasing and decreasing sequences for both Gaussian & rolling 5-day", () => {
    const increasing = Array.from({ length: 100 }, (_, i) => i);
    const decreasing = Array.from({ length: 100 }, (_, i) => 100 - i);
    const stepUp = Array.from({ length: 100 }, (_, i) => (i < 40 ? 10 : i < 75 ? 55 : 95));
    const stepDown = Array.from({ length: 100 }, (_, i) => (i < 20 ? 100 : i < 60 ? 35 : 0));

    for (const smoother of [smoothWakeCurveGaussian5, smoothWakeCurveRolling5]) {
      for (const seq of [increasing, stepUp]) {
        const out = smoother(seq);
        expect(out).toHaveLength(100);
        for (let i = 1; i < out.length; i++) {
          expect(out[i]!).toBeGreaterThanOrEqual(out[i - 1]!);
        }
      }
      for (const seq of [decreasing, stepDown]) {
        const out = smoother(seq);
        expect(out).toHaveLength(100);
        for (let i = 1; i < out.length; i++) {
          expect(out[i]!).toBeLessThanOrEqual(out[i - 1]!);
        }
      }
    }
  });

  it("preserves constant curves without edge droop, respects [min, max] bounds, and reduces total variation", () => {
    const all100 = Array.from({ length: 100 }, () => 100);
    const all0 = Array.from({ length: 100 }, () => 0);
    const constMid = Array.from({ length: 100 }, () => 42.5);

    for (const smoother of [smoothWakeCurveGaussian5, smoothWakeCurveRolling5]) {
      expect(smoother(all100).every((v) => v === 100)).toBe(true);
      expect(smoother(all0).every((v) => v === 0)).toBe(true);
      expect(smoother(constMid).every((v) => v === 42.5)).toBe(true);
      expect(smoother([])).toEqual([]);
    }

    // Bounds & TV reduction on real sawtooth curve (Claude Opus 5.5 N=20)
    const opusN20 = getWakeCurvesForGroup("n20", "raw").series.find((s) => s.model.id === "claude-opus-5-5")!;
    const minRaw = Math.min(...opusN20.rawDailyWakePct);
    const maxRaw = Math.max(...opusN20.rawDailyWakePct);
    const g5 = smoothWakeCurveGaussian5(opusN20.rawDailyWakePct);
    const r5 = smoothWakeCurveRolling5(opusN20.rawDailyWakePct);

    for (const sm of [g5, r5]) {
      expect(Math.min(...sm)).toBeGreaterThanOrEqual(minRaw);
      expect(Math.max(...sm)).toBeLessThanOrEqual(maxRaw);
      expect(totalVariation(sm)).toBeLessThan(totalVariation(opusN20.rawDailyWakePct));
    }
  });

  it("computes exact meanWakePct, zeroWakeDays, final10DayWakePct, and day phases", () => {
    const synthetic = Array.from({ length: 100 }, (_, i) => {
      if (i < 10) return 80;
      if (i < 30) return 0; // 20 zero-wake days
      if (i < 90) return 40;
      return 60; // final 10 days = 60%
    });
    const stats = computeWakeSeriesStats(synthetic);
    expect(stats.zeroWakeDays).toBe(20);
    expect(stats.first10DayWakePct).toBe(80);
    expect(stats.final10DayWakePct).toBe(60);
    expect(stats.meanWakePct).toBe(38); // (800 + 0 + 2400 + 600) / 100 = 38
    expect(stats.day1WakePct).toBe(80);
    expect(stats.day100WakePct).toBe(60);
    expect(stats.minWakePct).toBe(0);
    expect(stats.minWakeDay).toBe(11);
    expect(stats.maxWakePct).toBe(80);

    expect(getWakePhase(1).phase).toBe("setup");
    expect(getWakePhase(45).phase).toBe("automation");
    expect(getWakePhase(95).phase).toBe("sprint");
    expect(getWakePhase(100).label).toContain("Day 100");

    const n20Series = getWakeCurvesForGroup("n20", "smoothed").series;
    const d100Readout = getWakeDayReadout(n20Series, 100, "raw", false);
    expect(d100Readout.day).toBe(100);
    expect(d100Readout.rows).toHaveLength(6);
    // Rows sorted descending by displayPct
    for (let i = 1; i < d100Readout.rows.length; i++) {
      expect(d100Readout.rows[i - 1]!.displayPct).toBeGreaterThanOrEqual(d100Readout.rows[i]!.displayPct);
    }
  });
});

/* ───────────────────── 3. Interactive WakeCurvesChart Preact UI Tests ───────────────────── */

describe("WakeCurvesChart: interactive Dawn SVG chart, scrubbing, filters & legend", () => {
  it("renders accessible SVG with 100 day hit slices, Day 100 Minds go quiet cliff, and all 7 models", () => {
    const root = mount(<WakeCurvesChart theme="light" />);

    const fig = findAll(root, (el) => el.localName === "figure")[0];
    expect(fig?.getAttribute("data-figure")).toBe("wake-curves");
    expect(fig?.getAttribute("data-n-group")).toBe("all");
    expect(fig?.getAttribute("data-smoothing")).toBe("smoothed");
    expect(fig?.getAttribute("data-model-count")).toBe("7");
    expect(fig?.getAttribute("data-run-count")).toBe("129");
    expect(fig?.getAttribute("data-wc-theme")).toBe("light");

    const svg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(svg).toBeDefined();
    expect(svg?.getAttribute("aria-label")).toContain("7 models");
    expect(svg?.getAttribute("aria-label")).toContain("n=129");

    // Exact 100 day scrub slices covering Days 1..100
    const slices = findAllByTestId(root, "wake-day-slice");
    expect(slices).toHaveLength(100);
    expect(slices[0]?.getAttribute("data-day")).toBe("1");
    expect(slices[99]?.getAttribute("data-day")).toBe("100");

    // Day 100 "Minds go quiet" Kiln Vermilion Act II shutdown cliff annotation
    const cliff = findByTestId(root, "wake-act2-cliff");
    expect(cliff).toBeDefined();
    expect(cliff?.textContent).toContain("Minds go quiet");
    expect(cliff?.textContent).toContain("Act II");
    expect(cliff?.textContent).toContain("0% awake");

    // 7 plotted curves & 7 interactive legend items
    expect(findAllByTestId(root, "wake-series-path")).toHaveLength(7);
    expect(findAllByTestId(root, "wake-legend-item")).toHaveLength(7);
  });

  it("supports N-group tabs (All N, N=3, N=10, N=20), smoothing toggle, crosshair scrubbing, and legend highlight", () => {
    const onOpenRun = vi.fn();
    const root = mount(<WakeCurvesChart theme="dark" onOpenRun={onOpenRun} />);

    const fig = findAll(root, (el) => el.localName === "figure")[0]!;
    expect(fig.getAttribute("data-wc-theme")).toBe("dark");

    // Switch to N=10 -> shows 7 models including GPT-6.3 Astra 100% insomnia callout
    act(() => {
      findByTestId(root, "wake-ngroup-n10")!.dispatch("click");
    });
    expect(fig.getAttribute("data-n-group")).toBe("n10");
    expect(fig.getAttribute("data-model-count")).toBe("7");
    expect(findByTestId(root, "wake-insomnia-callout")?.textContent).toContain("100% insomnia");

    // Switch to N=20 -> shows 6 models + honest unavailable note for GPT-6.3 Astra + Ep.1 Day 45 callout
    act(() => {
      findByTestId(root, "wake-ngroup-n20")!.dispatch("click");
    });
    expect(fig.getAttribute("data-n-group")).toBe("n20");
    expect(fig.getAttribute("data-model-count")).toBe("6");
    expect(findByTestId(root, "wake-unavailable-note")?.textContent).toContain("Astra 6.3");
    expect(findByTestId(root, "wake-ep1-d45-callout")?.textContent).toContain("D45");

    // Toggle Raw daily vs Smoothed (5d)
    const firstPathBefore = findAll(findAllByTestId(root, "wake-series-path")[0]!, (el) => el.localName === "path")[0]?.getAttribute("d");
    act(() => {
      findByTestId(root, "wake-mode-raw")!.dispatch("click");
    });
    expect(fig.getAttribute("data-smoothing")).toBe("raw");
    const firstPathRaw = findAll(findAllByTestId(root, "wake-series-path")[0]!, (el) => el.localName === "path")[0]?.getAttribute("d");
    expect(firstPathRaw).not.toBe(firstPathBefore);

    // Hover Day 45 hit slice -> activates crosshair & exact raw multi-model readout tooltip
    const day45Slice = findAllByTestId(root, "wake-day-slice").find((s) => s.getAttribute("data-day") === "45")!;
    act(() => {
      day45Slice.dispatch("mouseenter");
    });
    expect(findByTestId(root, "wake-crosshair")).toBeDefined();
    const tip45 = findByTestId(root, "wake-tooltip")!;
    expect(tip45.getAttribute("data-day")).toBe("45");
    expect(tip45.textContent).toContain("Day 45");
    expect(tip45.textContent).toContain("17.5%"); // GPT-6.2 Astra N=20 Day 45 raw
    expect(tip45.textContent).toContain("2.5%");  // Claude Opus 5.5 N=20 Day 45 raw
    expect(findAllByTestId(root, "wake-tooltip-row")).toHaveLength(6);

    // Keyboard End jumps to Day 100 shutdown eve readout
    const kbdStage = findAll(root, (el) => el.getAttribute("role") === "application")[0]!;
    act(() => {
      kbdStage.dispatch("keydown", { key: "End" });
    });
    const tip100 = findByTestId(root, "wake-tooltip")!;
    expect(tip100.getAttribute("data-day")).toBe("100");
    expect(tip100.textContent).toContain("Act II begins with 0 model calls");

    // Click-to-highlight GPT-6.2 Astra in legend -> pins curve, dims siblings, shows focused stats & open door
    const astraLegend = findAllByTestId(root, "wake-legend-item").find(
      (btn) => btn.getAttribute("data-model-id") === "gpt-6.2-astra",
    )!;
    act(() => {
      astraLegend.dispatch("click");
    });
    expect(astraLegend.getAttribute("aria-pressed")).toBe("true");
    const focusedStats = findByTestId(root, "wake-focused-stats")!;
    expect(focusedStats.textContent).toContain("44.1%"); // meanWakePct
    expect(focusedStats.textContent).toContain("37.8%"); // final10DayWakePct
    expect(focusedStats.textContent).toContain("0.5d avg / run");

    const opusPathGroup = findAllByTestId(root, "wake-series-path").find(
      (g) => g.getAttribute("data-model-id") === "claude-opus-5-5",
    )!;
    expect(opusPathGroup.getAttribute("opacity")).toBe("0.16");

    // Clicking "Open astra-castle-n20-02" invokes onOpenRun with exact runId and scrubbed day 100
    act(() => {
      findByTestId(root, "wake-open-rep-run")!.dispatch("click");
    });
    expect(onOpenRun).toHaveBeenCalledTimes(1);
    expect(onOpenRun).toHaveBeenCalledWith("astra-castle-n20-02", 100);

    // Clicking legend again unpins and restores full comparison ledger
    act(() => {
      astraLegend.dispatch("click");
    });
    expect(findByTestId(root, "wake-focused-stats")).toBeUndefined();
    expect(findAllByTestId(root, "wake-summary-row")).toHaveLength(6);
  });
});

/* ───────────────────── 4. Blueprint §0 & Dawn Override (#423) Guardrails ───────────────────── */

describe("Wake curves palette & copy guardrails (Blueprint §0 + Dawn Override #423)", () => {
  async function readSiblingCss(): Promise<string> {
    const fsSpec: string = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    return fsMod.readFileSync(new URL("./wake-curves-chart.css", import.meta.url), "utf8");
  }

  it("enforces Archival Parchment / Nocturnal Folio / Dawn tokens and bans coral, dusk, pills, and OpenERiDU", async () => {
    const cssSource = await readSiblingCss();
    const sources = [
      { name: "wake-curves-model.ts", content: modelSource },
      { name: "wake-curves-chart.tsx", content: chartSource },
      { name: "wake-curves-chart.css", content: cssSource },
    ];

    for (const { content } of sources) {
      expect(content.length).toBeGreaterThan(200);
      expect(content).not.toMatch(/#e8846b/i);
      expect(content).not.toMatch(/border-radius:\s*999/);
      expect(content).not.toMatch(/\bdusk\b/i);
      expect(content).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(content).not.toMatch(/animate-pulse/);
    }

    // Confirm exact Blueprint §0 palette hex tokens are defined in CSS
    expect(cssSource).toContain("#f5efe3");
    expect(cssSource).toContain("#faf6ee");
    expect(cssSource).toContain("#121826");
    expect(cssSource).toContain("#182033");
    expect(cssSource).toContain("#f08a45");
    expect(cssSource).toContain("#24476e");
    expect(cssSource).toContain("#994226");
  });
});
