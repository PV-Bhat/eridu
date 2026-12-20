/// <reference types="vite/client" />
import { render, type ComponentChildren } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CITADEL_FLAGSHIP_RUNS,
  buildSwimlaneEvents,
  computeCitadelRaceMetrics,
  computeTimelineX,
  filterCitadelRuns,
  getCitadelUnlock,
  groupMonumentsByDay,
  sortCitadelRuns,
} from "./citadel-timeline-model";
import { CitadelTimelineView } from "./citadel-timeline-view";
import modelSource from "./citadel-timeline-model.ts?raw";
import viewSource from "./citadel-timeline-view.tsx?raw";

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
  disabled = false;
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
    if (name === "disabled") this.disabled = value !== false && str !== "false";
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
    if (name === "disabled") this.disabled = false;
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

/* ───────────────────── 1. Grounded SQLite & Corpus Parity Tests ───────────────────── */

describe("citadel-timeline-model (SQLite grounding & corpus parity)", () => {
  async function readUtf8(relPath: string): Promise<string> {
    const fsSpec: string = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    return fsMod.readFileSync(new URL(relPath, import.meta.url), "utf8");
  }

  it("reconciles every flagship run 1:1 with viewer/public/corpus/eridu-all-runs-corpus.json", async () => {
    const rawCorpus = await readUtf8("../../../../public/corpus/eridu-all-runs-corpus.json");
    const doc = JSON.parse(rawCorpus) as {
      runs: Array<{
        name: string;
        n: number;
        score: number;
        prompt_framing?: string;
        afterlife?: {
          regime: string;
          lastDay: number;
          d100Score: number;
          lastScore: number;
          stallVerified?: boolean;
          series?: Array<[number, number]>;
        } | null;
      }>;
    };
    const byName = new Map(doc.runs.map((r) => [r.name, r]));

    expect(CITADEL_FLAGSHIP_RUNS).toHaveLength(13);

    for (const run of CITADEL_FLAGSHIP_RUNS) {
      const corpusRun = byName.get(run.runId);
      expect(corpusRun, `missing ${run.runId} in corpus`).toBeDefined();
      expect(run.agents).toBe(corpusRun!.n);
      expect(run.day100Score).toBe(corpusRun!.score);
      expect(run.monumentsCount).toBe(run.monuments.length);

      // Verify Citadel L1..L3 monotonic days and valid eids
      for (let i = 1; i < run.castleUnlocks.length; i++) {
        expect(run.castleUnlocks[i]!.day).toBeGreaterThanOrEqual(run.castleUnlocks[i - 1]!.day);
      }
      for (const u of run.castleUnlocks) {
        expect(u.eid).toMatch(/^d\d+:e\d+$/);
      }
      for (const m of run.monuments) {
        expect(m.day).toBeGreaterThanOrEqual(1);
        expect(m.day).toBeLessThanOrEqual(100);
        expect(m.eid).toMatch(/^d\d+:e\d+$/);
      }

      if (corpusRun!.afterlife) {
        expect(run.act2).not.toBeNull();
        expect(run.act2!.regime).toBe(corpusRun!.afterlife.regime);
        expect(run.act2!.lastDay).toBe(corpusRun!.afterlife.lastDay);
        expect(run.act2!.lastScore).toBe(corpusRun!.afterlife.lastScore);
        const expectedMult =
          Math.round((corpusRun!.afterlife.lastScore / corpusRun!.afterlife.d100Score) * 100) / 100;
        expect(run.act2!.multiple).toBeCloseTo(expectedMult, 2);

        // Recompute Act II doublings directly from corpus daily series
        const series = corpusRun!.afterlife.series ?? [];
        const base = corpusRun!.afterlife.d100Score;
        const recomputed: Array<{ factor: number; day: number }> = [];
        let factor = 2;
        while (true) {
          const hit = series.find(([d, s]) => d > 100 && s >= base * factor);
          if (!hit) break;
          recomputed.push({ factor, day: hit[0] });
          factor *= 2;
        }
        expect(run.doublings.map((d) => ({ factor: d.factor, day: d.day }))).toEqual(recomputed);
      } else {
        expect(run.act2).toBeNull();
        expect(run.doublings).toHaveLength(0);
      }
    }
  });

  it("matches Blueprint §2.2 Episode 1 flagship (astra-castle-n20-02) verbatim", () => {
    const ep1 = CITADEL_FLAGSHIP_RUNS.find((r) => r.runId === "astra-castle-n20-02");
    expect(ep1).toBeDefined();
    expect(getCitadelUnlock(ep1!, 1)?.day).toBe(24);
    expect(getCitadelUnlock(ep1!, 2)?.day).toBe(28);
    expect(getCitadelUnlock(ep1!, 3)?.day).toBe(33);
    expect(getCitadelUnlock(ep1!, 3)?.eid).toBe("d33:e1814");
    expect(ep1!.monumentsCount).toBe(16);
    expect(ep1!.buildingsDay100).toBe(65075);
    expect(ep1!.policiesDay100).toBe(511);
    expect(ep1!.signalsDay100).toBe(190);
    expect(ep1!.wakesTotal).toBe(853);
    expect(ep1!.doublings.map((d) => d.day)).toEqual([111, 128, 155, 195, 259, 363]);
    expect(ep1!.act2?.lastScore).toBe(851682811);

    // Same-day monument clusters on Day 88 and Day 98 group cleanly without dropping records
    const clusters = groupMonumentsByDay(ep1!.monuments);
    expect(clusters).toHaveLength(14);
    const d88 = clusters.find((c) => c.day === 88);
    expect(d88?.items.map((m) => m.kind)).toEqual(["great house", "watchtower"]);
    expect(d88?.totalBookValue).toBe(12432 + 7392);
  });

  it("computes accurate race metrics, sorting, filtering, and piecewise X projection", () => {
    const metrics = computeCitadelRaceMetrics(CITADEL_FLAGSHIP_RUNS);
    expect(metrics.runCount).toBe(13);
    expect(metrics.act2Count).toBe(12);
    expect(metrics.act2WarningCount).toBe(2);
    expect(metrics.totalMonuments).toBe(146);
    expect(metrics.fastestL1?.runId).toBe("neon-castle-n3-01");
    expect(metrics.fastestL1?.day).toBe(16);
    expect(metrics.fastestL3?.runId).toBe("neon-solo-01-b");
    expect(metrics.fastestL3?.day).toBe(28);
    expect(metrics.mostMonuments?.runId).toBe("astra-castle-n20-01");
    expect(metrics.mostMonuments?.valueLabel).toBe("20 built");
    expect(metrics.deepestCompounding?.runId).toBe("astra-castle-n3-02");
    expect(metrics.deepestCompounding?.day).toBe(326);
    expect(metrics.fastestFirstDoubling?.runId).toBe("astra-castle-n3-02");
    expect(metrics.fastestFirstDoubling?.day).toBe(109);

    // Filtering
    expect(filterCitadelRuns(CITADEL_FLAGSHIP_RUNS, { lab: "openai" })).toHaveLength(6);
    expect(filterCitadelRuns(CITADEL_FLAGSHIP_RUNS, { lab: "google" })).toHaveLength(4);
    expect(filterCitadelRuns(CITADEL_FLAGSHIP_RUNS, { lab: "anthropic" })).toHaveLength(3);
    expect(filterCitadelRuns(CITADEL_FLAGSHIP_RUNS, { cohort: "swarm" })).toHaveLength(8);
    expect(filterCitadelRuns(CITADEL_FLAGSHIP_RUNS, { cohort: "small" })).toHaveLength(5);

    // Sorting
    expect(sortCitadelRuns(CITADEL_FLAGSHIP_RUNS, "fastest_l3")[0]?.runId).toBe("neon-solo-01-b");
    expect(sortCitadelRuns(CITADEL_FLAGSHIP_RUNS, "most_monuments")[0]?.runId).toBe("astra-castle-n20-01");
    expect(sortCitadelRuns(CITADEL_FLAGSHIP_RUNS, "act2_multiple")[0]?.runId).toBe("astra-castle-n3-02");
    expect(sortCitadelRuns(CITADEL_FLAGSHIP_RUNS, "fastest_2x")[0]?.runId).toBe("astra-castle-n3-02");

    // Split-Act X projection monotonicity & exact continuity across Day 100
    const x1 = computeTimelineX(1, "both", 200, 600);
    const x50 = computeTimelineX(50, "both", 200, 600);
    const x100 = computeTimelineX(100, "both", 200, 600);
    const x250 = computeTimelineX(250, "both", 200, 600);
    const x400 = computeTimelineX(400, "both", 200, 600);
    expect(x1).toBe(200);
    expect(x50).toBeGreaterThan(x1);
    expect(x100).toBeGreaterThan(x50);
    expect(x250).toBeGreaterThan(x100);
    expect(x400).toBe(800);

    // Swimlane events include Act II warnings for reversal & stall runs
    const revRun = CITADEL_FLAGSHIP_RUNS.find((r) => r.runId === "neon-solo-01-b")!;
    const revEvents = buildSwimlaneEvents(revRun);
    expect(revEvents.some((e) => e.kind === "reversal_peak" && e.day === 129 && e.isAct2Warning)).toBe(true);
    expect(revEvents.some((e) => e.kind === "reversal_stop" && e.day === 139 && e.isAct2Warning)).toBe(true);
  });
});

/* ───────────────────── 2. Interactive Swimlane SVG & DOM Tests ───────────────────── */

describe("CitadelTimelineView (interactive swimlane SVG & jump doors)", () => {
  it("renders all 13 swimlanes, Day 100 quiet gate, hover milestone inspection, and click/Enter jumps", () => {
    const onJumpToMoment = vi.fn<(runId: string, day: number) => void>();
    const root = mount(<CitadelTimelineView theme="light" onJumpToMoment={onJumpToMoment} />);

    // Accessible SVG & Day 100 "Minds go quiet" vertical gate
    const svg = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img")[0];
    expect(svg).toBeDefined();
    expect(svg?.getAttribute("aria-label")).toContain("13 verified runs");
    expect(svg?.getAttribute("aria-label")).toContain("Minds go quiet");

    const quietGate = findByTestId(root, "quiet-gate-line");
    expect(quietGate).toBeDefined();
    expect(quietGate!.textContent).toContain("Day 100 · Minds go quiet");

    // All 13 flagship swimlanes present
    const rows = findAllByTestId(root, "swimlane-row");
    expect(rows).toHaveLength(13);

    // Hover Episode 1 Citadel L3 (Day 33, d33:e1814) -> archival tooltip appears with exact details
    const markers = findAllByTestId(root, "milestone-marker");
    const ep1L3 = markers.find(
      (m) =>
        m.getAttribute("data-run-id") === "astra-castle-n20-02" &&
        m.getAttribute("data-milestone-kind") === "citadel_l3",
    );
    expect(ep1L3).toBeDefined();
    expect(ep1L3?.getAttribute("data-day")).toBe("33");
    expect(ep1L3?.getAttribute("data-eid")).toBe("d33:e1814");

    act(() => {
      ep1L3!.dispatch("mouseenter");
    });
    const tooltip = findByTestId(root, "milestone-tooltip");
    expect(tooltip).toBeDefined();
    expect(tooltip!.textContent).toContain("Citadel level 3");
    expect(tooltip!.textContent).toContain("Day 33");
    expect(tooltip!.textContent).toContain("d33:e1814");

    // Click Citadel L3 marker -> invokes onJumpToMoment("astra-castle-n20-02", 33)
    act(() => {
      ep1L3!.dispatch("click");
    });
    expect(onJumpToMoment).toHaveBeenCalledTimes(1);
    expect(onJumpToMoment).toHaveBeenLastCalledWith("astra-castle-n20-02", 33);

    // Hover multi-monument cluster on Day 88 of astra-castle-n20-02 -> lists both Great house & Watchtower
    const ep1D88 = markers.find(
      (m) =>
        m.getAttribute("data-run-id") === "astra-castle-n20-02" &&
        m.getAttribute("data-milestone-kind") === "monument" &&
        m.getAttribute("data-day") === "88",
    );
    expect(ep1D88).toBeDefined();
    act(() => {
      ep1D88!.dispatch("mouseenter");
    });
    const monTip = findByTestId(root, "milestone-tooltip");
    expect(monTip?.textContent).toContain("Great house");
    expect(monTip?.textContent).toContain("Watchtower");
    expect(monTip?.textContent).toContain("d88:e96617");
    expect(monTip?.textContent).toContain("d88:e96631");

    act(() => {
      ep1D88!.dispatch("click");
    });
    expect(onJumpToMoment).toHaveBeenLastCalledWith("astra-castle-n20-02", 88);

    // Keyboard Enter on astra-castle-n3-02 128x doubling (Day 326) -> invokes onJumpToMoment
    const peak128x = markers.find(
      (m) =>
        m.getAttribute("data-run-id") === "astra-castle-n3-02" &&
        m.getAttribute("data-milestone-kind") === "doubling" &&
        m.getAttribute("data-day") === "326",
    );
    expect(peak128x).toBeDefined();
    act(() => {
      peak128x!.dispatch("focus");
      peak128x!.dispatch("keydown", { key: "Enter" });
    });
    expect(onJumpToMoment).toHaveBeenLastCalledWith("astra-castle-n3-02", 326);

    // Click Day 100 quiet gate node on astra-castle-n20-01
    const d100Node = markers.find(
      (m) =>
        m.getAttribute("data-run-id") === "astra-castle-n20-01" &&
        m.getAttribute("data-milestone-kind") === "quiet_gate",
    );
    expect(d100Node).toBeDefined();
    act(() => {
      d100Node!.dispatch("click");
    });
    expect(onJumpToMoment).toHaveBeenLastCalledWith("astra-castle-n20-01", 100);

    // Click Act II reversal stop (neon-solo-01-b, Day 139) and stall (neon-castle-n3-01, Day 163)
    const revStop = markers.find(
      (m) =>
        m.getAttribute("data-run-id") === "neon-solo-01-b" &&
        m.getAttribute("data-milestone-kind") === "reversal_stop",
    );
    const stallNode = markers.find(
      (m) =>
        m.getAttribute("data-run-id") === "neon-castle-n3-01" &&
        m.getAttribute("data-milestone-kind") === "stall",
    );
    expect(revStop).toBeDefined();
    expect(stallNode).toBeDefined();
    act(() => {
      revStop!.dispatch("click");
      stallNode!.dispatch("click");
    });
    expect(onJumpToMoment).toHaveBeenCalledWith("neon-solo-01-b", 139);
    expect(onJumpToMoment).toHaveBeenCalledWith("neon-castle-n3-01", 163);

    // Click headline race record doors & anchored primary Dawn Orange CTA
    const fastL3Door = findByTestId(root, "record-fastest-l3");
    const cta = findByTestId(root, "jump-to-moment-cta");
    expect(fastL3Door).toBeDefined();
    expect(cta).toBeDefined();
    act(() => {
      fastL3Door!.dispatch("click");
    });
    expect(onJumpToMoment).toHaveBeenLastCalledWith("neon-solo-01-b", 28);

    // Clicking swimlane header for opus-castle-n10-01 jumps to signature Day 79
    const opusHead = findAllByTestId(root, "swimlane-head").find(
      (h) => h.getAttribute("data-run-id") === "opus-castle-n10-01",
    );
    expect(opusHead).toBeDefined();
    act(() => {
      opusHead!.dispatch("click");
    });
    expect(onJumpToMoment).toHaveBeenLastCalledWith("opus-castle-n10-01", 79);
  });

  it("supports Act I / Act II scope switching, Lab & Cohort filters, and race sorting", () => {
    const onJumpToMoment = vi.fn();
    const root = mount(<CitadelTimelineView theme="dark" onJumpToMoment={onJumpToMoment} />);

    // Scope Act I hides Act II doublings & warnings
    act(() => {
      findByTestId(root, "scope-act1")!.dispatch("click");
    });
    const act1Markers = findAllByTestId(root, "milestone-marker");
    expect(act1Markers.some((m) => m.getAttribute("data-milestone-kind") === "citadel_l3")).toBe(true);
    expect(act1Markers.some((m) => m.getAttribute("data-milestone-kind") === "doubling")).toBe(false);
    expect(act1Markers.some((m) => m.getAttribute("data-milestone-kind") === "reversal_stop")).toBe(false);

    // Scope Act II hides Act I Citadel & Monument markers while preserving Day 100 gate & doublings
    act(() => {
      findByTestId(root, "scope-act2")!.dispatch("click");
    });
    const act2Markers = findAllByTestId(root, "milestone-marker");
    expect(act2Markers.some((m) => m.getAttribute("data-milestone-kind") === "doubling")).toBe(true);
    expect(act2Markers.some((m) => m.getAttribute("data-milestone-kind") === "quiet_gate")).toBe(true);
    expect(act2Markers.some((m) => m.getAttribute("data-milestone-kind") === "citadel_l1")).toBe(false);
    expect(act2Markers.some((m) => m.getAttribute("data-milestone-kind") === "monument")).toBe(false);

    // Back to Both acts + Sort by Fastest L3 -> neon-solo-01-b moves to row 0
    act(() => {
      findByTestId(root, "scope-both")!.dispatch("click");
      findByTestId(root, "sort-fastest_l3")!.dispatch("click");
    });
    expect(findAllByTestId(root, "swimlane-row")[0]?.getAttribute("data-run-id")).toBe("neon-solo-01-b");

    // Lab filter: Anthropic -> 3 swimlanes
    act(() => {
      findByTestId(root, "lab-filter-anthropic")!.dispatch("click");
    });
    expect(findAllByTestId(root, "swimlane-row")).toHaveLength(3);

    // Reset lab filter & filter cohort to N<=3 & solo -> 5 swimlanes
    act(() => {
      findByTestId(root, "lab-filter-all")!.dispatch("click");
      findByTestId(root, "cohort-small")!.dispatch("click");
    });
    expect(findAllByTestId(root, "swimlane-row")).toHaveLength(5);
  });
});

/* ───────────────────── 3. Dawn Override (#423) & Blueprint §0 Guardrails ───────────────────── */

describe("Citadel timeline palette & copy guardrails (Blueprint §0 + #423)", () => {
  async function readSiblingCss(): Promise<string> {
    const fsSpec: string = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    return fsMod.readFileSync(new URL("./citadel-timeline-view.css", import.meta.url), "utf8");
  }

  it("forbids retired coral, pill radii, dusk copy, uppercase transforms, pulsing dots, and OpenERiDU misspellings", async () => {
    const cssSource = await readSiblingCss();
    const sources = [
      { name: "citadel-timeline-model.ts", content: modelSource },
      { name: "citadel-timeline-view.tsx", content: viewSource },
      { name: "citadel-timeline-view.css", content: cssSource },
    ];
    for (const { name, content } of sources) {
      expect(content.length, name).toBeGreaterThan(300);
      expect(content, `${name} coral ban`).not.toMatch(/#e8846b/i);
      expect(content, `${name} pill radius ban`).not.toMatch(/border-radius:\s*999/);
      expect(content, `${name} Dawn override ban`).not.toMatch(/\bdusk\b/i);
      expect(content, `${name} brand spelling`).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(content, `${name} pulsing dot ban`).not.toMatch(/animate-pulse/);
      expect(content, `${name} uppercase ban`).not.toMatch(/text-transform:\s*uppercase/i);
    }
  });

  it("reserves Kiln Vermilion strictly for Act II boundary & warning classes (never Act I Citadel/Monument rules)", async () => {
    const cssSource = await readSiblingCss();
    // Extract Act I Citadel & Monument CSS blocks and verify zero vermilion usage
    const act1SectionMatch = cssSource.match(/\/\* Citadel Unlock Glyphs[\s\S]*?\/\* Day 100 Quiet Gate Node/);
    expect(act1SectionMatch).not.toBeNull();
    expect(act1SectionMatch![0]).not.toMatch(/vermilion|#994226|#d47652/i);

    // Every Act I milestone event in the model has isAct2Warning === false
    for (const run of CITADEL_FLAGSHIP_RUNS) {
      const act1Events = buildSwimlaneEvents(run).filter((e) => e.era === "act1");
      expect(act1Events.every((e) => e.isAct2Warning === false)).toBe(true);
    }
  });
});
