import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import corpusJson from "../../../../public/corpus/eridu-all-runs-corpus.json";
import { CORPUS_FACTS } from "../../corpus-facts";
import {
  CURATED_ARCHIVE_SERIES,
  CURATED_DIFF_PAIRS,
  analyzeRunDiff,
  detectCrossovers,
  detectReversal,
  detectStall,
  formatDiffMultiple,
  formatDiffScore,
  listDiffableRuns,
  sampleScoreAtDay,
  type DiffCorpusLike,
  type TrajectoryPoint,
} from "./run-diff-model";
import { RunDiffView } from "./run-diff-view";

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
// 1. Archive Parity & Curated Trajectory Analysis Tests
// ---------------------------------------------------------------------------

describe("run-diff-model verified archive parity & crossover math (v12.3.0)", () => {
  const fullCorpus = corpusJson as unknown as DiffCorpusLike;

  it("locks every single daily point in CURATED_ARCHIVE_SERIES 1:1 against eridu-all-runs-corpus.json", () => {
    const shippedByName = new Map((fullCorpus.runs ?? []).map((r) => [r.name ?? "", r]));

    for (const [runId, record] of Object.entries(CURATED_ARCHIVE_SERIES)) {
      const shipped = shippedByName.get(runId);
      expect(shipped, `missing ${runId} in corpus`).toBeDefined();

      // Act I length & Day 100 boundary parity
      expect(record.act1).toHaveLength(100);
      expect(record.act1[99]).toBe(shipped!.score);
      expect(record.act2[0]).toBe(shipped!.score);

      // Every Act II daily point matches corpus afterlife.series verbatim
      const shippedSeries = shipped!.afterlife?.series ?? [];
      expect(record.act2).toHaveLength(shippedSeries.length);
      for (let i = 0; i < shippedSeries.length; i++) {
        const [day, score] = shippedSeries[i]!;
        expect(day).toBe(100 + i);
        expect(record.act2[i]).toBe(score);
      }
    }
  });

  it("computes Episode 1 sibling overtake on Day 167 (113.97M vs 113.69M) & exact doublings", () => {
    const diff = analyzeRunDiff("astra-castle-n20-02", "astra-castle-n20-01")!;
    expect(diff).not.toBeNull();
    expect(diff.curatedPairId).toBe("ep1-sibling-overtake");
    expect(diff.isSiblingPair).toBe(true);
    expect(diff.hasRecordedAct1).toBe(true);
    expect(diff.usesIllustrativeEnvelope).toBe(false);

    // Day 100 shutdown: Seed 1 ahead 13.78M vs 11.05M
    expect(diff.day100.scoreA).toBe(11_050_909);
    expect(diff.day100.scoreB).toBe(13_780_860);
    expect(diff.day100.leader).toBe("B");

    // Exact Act II overtake on Day 167
    expect(diff.act2Crossovers).toHaveLength(1);
    const cross = diff.primaryCrossover!;
    expect(cross.era).toBe("act2");
    expect(cross.day).toBe(167);
    expect(cross.exactDay).toBe(166.52);
    expect(cross.prevDay).toBe(166);
    expect(cross.prevScoreA).toBe(111_843_264);
    expect(cross.prevScoreB).toBe(112_155_876);
    expect(cross.scoreA).toBe(113_970_777);
    expect(cross.scoreB).toBe(113_687_042);
    expect(formatDiffScore(cross.scoreA)).toBe("113.97M");
    expect(formatDiffScore(cross.scoreB)).toBe("113.69M");
    expect(cross.overtakingSide).toBe("A");
    expect(cross.overtakingRunId).toBe("astra-castle-n20-02");
    expect(cross.isEstimated).toBe(false);
    expect(diff.leadFlippedInAct2).toBe(true);

    // Day 400 finale & verified doublings matching Blueprint §2.2
    expect(diff.terminal.endScoreA).toBe(851_682_811);
    expect(diff.terminal.endScoreB).toBe(519_490_949);
    expect(diff.runA.act2Multiple).toBe(77.07);
    expect(diff.runB.act2Multiple).toBe(37.7);
    expect(diff.runA.doublings.map((d) => d.day)).toEqual([111, 128, 155, 195, 259, 363]);
    expect(diff.recommendedStepDay).toBe(167);
    expect(diff.recommendedStepLabel).toBe("Step inside crossover day");

    // Swapping A & B preserves exact Day 167 overtake with opposite side
    const swapped = analyzeRunDiff("astra-castle-n20-01", "astra-castle-n20-02")!;
    expect(swapped.primaryCrossover?.day).toBe(167);
    expect(swapped.primaryCrossover?.overtakingSide).toBe("B");
    expect(swapped.primaryCrossover?.overtakingRunId).toBe("astra-castle-n20-02");
  });

  it("detects neon-solo-01-b vs sol-solo-01-b Day 117 overtake and Day 129 -> Day 139 reversal (256.8k -> 246.8k)", () => {
    const diff = analyzeRunDiff("neon-solo-01-b", "sol-solo-01-b")!;
    expect(diff).not.toBeNull();
    expect(diff.curatedPairId).toBe("solo-crossover-reversal");

    // Day 100: Neon leads Sol
    expect(diff.day100.scoreA).toBe(142_324);
    expect(diff.day100.scoreB).toBe(102_469);
    expect(diff.day100.leader).toBe("A");

    // Day 117 Act II overtake by Sol
    expect(diff.act2Crossovers).toHaveLength(1);
    const cross = diff.primaryCrossover!;
    expect(cross.day).toBe(117);
    expect(cross.exactDay).toBe(116.94);
    expect(cross.prevDay).toBe(116);
    expect(cross.prevScoreA).toBe(212_299);
    expect(cross.prevScoreB).toBe(207_259);
    expect(cross.scoreA).toBe(215_577);
    expect(cross.scoreB).toBe(215_890);
    expect(cross.overtakingSide).toBe("B");
    expect(cross.overtakingRunId).toBe("sol-solo-01-b");

    // Day 129 peak -> Day 139 verified reversal early stop
    expect(diff.reversals).toHaveLength(1);
    const rev = diff.reversals[0]!;
    expect(rev.side).toBe("A");
    expect(rev.runId).toBe("neon-solo-01-b");
    expect(rev.peakDay).toBe(129);
    expect(rev.peakScore).toBe(256_769);
    expect(rev.declineStartDay).toBe(130);
    expect(rev.endDay).toBe(139);
    expect(rev.endScore).toBe(246_836);
    expect(formatDiffScore(rev.peakScore)).toBe("256.8k");
    expect(formatDiffScore(rev.endScore)).toBe("246.8k");
    expect(rev.dropAbs).toBe(9_933);
    expect(rev.dropPct).toBe(0.0387);
    expect(rev.consecutiveDeclineDays).toBe(10);
    expect(rev.stallVerified).toBe(true);
    expect(rev.isEstimated).toBe(false);

    // Never extrapolates Neon past its Day 139 early stop
    expect(sampleScoreAtDay(diff.runA.points, 139)).toEqual({ score: 246_836, recorded: true });
    expect(sampleScoreAtDay(diff.runA.points, 140)).toBeNull();
    expect(diff.sharedEndDay.day).toBe(139);
    expect(diff.runB.act2Multiple).toBe(116.48);
    expect(diff.runA.act2Multiple).toBe(1.73);
  });

  it("detects astra-castle-n3-02 (189.33x) vs neon-castle-n3-01 Day 163 verified stall (1.83x)", () => {
    const diff = analyzeRunDiff("astra-castle-n3-02", "neon-castle-n3-01")!;
    expect(diff).not.toBeNull();
    expect(diff.curatedPairId).toBe("extreme-act2-divergence");

    expect(diff.act2Crossovers).toHaveLength(0);
    expect(diff.leadFlippedInAct2).toBe(false);
    expect(diff.reversals).toHaveLength(0);

    expect(diff.runA.act2Multiple).toBe(189.33);
    expect(formatDiffMultiple(diff.runA.act2Multiple)).toBe("189.33×");
    expect(diff.runB.act2Multiple).toBe(1.83);
    expect(formatDiffMultiple(diff.runB.act2Multiple)).toBe("1.83×");

    expect(diff.stalls).toHaveLength(1);
    const stall = diff.stalls[0]!;
    expect(stall.side).toBe("B");
    expect(stall.runId).toBe("neon-castle-n3-01");
    expect(stall.stallStartDay).toBe(154);
    expect(stall.stallDay).toBe(163);
    expect(stall.stallScore).toBe(199_232);
    expect(stall.multipleAtStall).toBe(1.83);
    expect(stall.flatStreakDays).toBe(10);
    expect(stall.isReversal).toBe(false);
    expect(stall.stallVerified).toBe(true);

    expect(diff.sharedEndDay.day).toBe(163);
    expect(diff.sharedEndDay.scoreA).toBe(28_127_016);
    expect(diff.sharedEndDay.scoreB).toBe(199_232);
    expect(diff.recommendedStepDay).toBe(163);
    expect(diff.recommendedStepLabel).toBe("Step inside stall day");
  });

  it("supports all 199 runs from CORPUS_RUN_SNAPSHOT, arbitrary endpoint crossovers, full corpus daily upgrades, and Act I-only runs", () => {
    const allOptions = listDiffableRuns();
    expect(allOptions).toHaveLength(CORPUS_FACTS.totalCompleteRuns);
    expect(allOptions.slice(0, 6).every((o) => o.isCurated)).toBe(true);

    // Arbitrary snapshot pair where A trails at Day 100 (183.8k vs 464.5k) and overtakes by Day 400 (6.54M vs 5.11M)
    const snapDiff = analyzeRunDiff("astra-castle-n3-01", "neon-castle-n10-01")!;
    expect(snapDiff).not.toBeNull();
    expect(snapDiff.curatedPairId).toBeNull();
    expect(snapDiff.usesIllustrativeEnvelope).toBe(true);
    expect(snapDiff.leadFlippedInAct2).toBe(true);
    expect(snapDiff.act2Crossovers).toHaveLength(1);
    expect(snapDiff.act2Crossovers[0]!.isEstimated).toBe(true);
    expect(snapDiff.act2Crossovers[0]!.overtakingSide).toBe("A");

    // Passing full corpus upgrades the exact same arbitrary pair to recorded daily Act II series
    const fullDiff = analyzeRunDiff("astra-castle-n3-01", "neon-castle-n10-01", { corpus: fullCorpus })!;
    expect(fullDiff.usesIllustrativeEnvelope).toBe(false);
    expect(fullDiff.hasRecordedAct2Daily).toBe(true);
    expect(fullDiff.act2Crossovers).toHaveLength(1);
    expect(fullDiff.act2Crossovers[0]!.isEstimated).toBe(false);
    expect(fullDiff.act2Crossovers[0]!.day).toBeGreaterThan(300);

    // Snapshot run with no Act II (fable-castle-n20-01) handles cleanly without crashing
    const act1Only = analyzeRunDiff("fable-castle-n20-01", "astra-castle-n20-02")!;
    expect(act1Only).not.toBeNull();
    expect(act1Only.runA.hasAct2).toBe(false);
    expect(act1Only.runA.act2Multiple).toBeNull();
    expect(act1Only.act2Crossovers).toHaveLength(0);

    // Snapshot-only stalled run (terra-castle-02, Day 126) still triggers stall detection
    const terraStall = analyzeRunDiff("terra-castle-01", "terra-castle-02")!;
    expect(terraStall.stalls).toHaveLength(1);
    expect(terraStall.stalls[0]!.stallDay).toBe(126);

    // Unknown run IDs return null gracefully
    expect(analyzeRunDiff("does-not-exist", "astra-castle-n20-01")).toBeNull();
  });

  it("handles synthetic edge cases in pure detectCrossovers, detectReversal, and detectStall", () => {
    // Tied on Day 100, B leads Day 101, A overtakes Day 102
    const ptsA: TrajectoryPoint[] = [
      { day: 100, score: 100, recorded: true },
      { day: 101, score: 110, recorded: true },
      { day: 102, score: 150, recorded: true },
      { day: 103, score: 140, recorded: true },
    ];
    const ptsB: TrajectoryPoint[] = [
      { day: 100, score: 100, recorded: true },
      { day: 101, score: 120, recorded: true },
      { day: 102, score: 130, recorded: true },
      { day: 103, score: 160, recorded: true },
    ];
    const crosses = detectCrossovers(ptsA, ptsB, "run-a", "run-b");
    expect(crosses).toHaveLength(2);
    expect(crosses[0]!.day).toBe(102);
    expect(crosses[0]!.overtakingSide).toBe("A");
    expect(crosses[1]!.day).toBe(103);
    expect(crosses[1]!.overtakingSide).toBe("B");

    // Synthetic monotonic rise -> zero reversals, zero stalls
    const rising: TrajectoryPoint[] = Array.from({ length: 25 }, (_, i) => ({
      day: 100 + i,
      score: 1000 + i * 50,
      recorded: true,
    }));
    expect(detectReversal("A", "rise", rising, "linear", false)).toBeNull();
    expect(detectStall("A", "rise", rising, 1000, "linear", false)).toBeNull();

    // Synthetic peak at Day 110 followed by 5-day 5% drop -> reversal detected
    const dropping: TrajectoryPoint[] = Array.from({ length: 16 }, (_, i) => ({
      day: 100 + i,
      score: i <= 10 ? 1000 + i * 100 : 2000 - (i - 10) * 20,
      recorded: true,
    }));
    const rev = detectReversal("A", "drop", dropping, "reversal", true)!;
    expect(rev).not.toBeNull();
    expect(rev.peakDay).toBe(110);
    expect(rev.declineStartDay).toBe(111);
    expect(rev.endDay).toBe(115);
    expect(rev.dropAbs).toBe(100);
    expect(rev.dropPct).toBe(0.05);
  });
});

// ---------------------------------------------------------------------------
// 2. Interactive Component Rendering & Callback Tests
// ---------------------------------------------------------------------------

describe("RunDiffView component rendering & interactions (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    render(null, dom.root as unknown as Element);
    dom.restore();
  });

  it("renders Ep 1 sibling crossover, Day 100 quiet line, scale toggle, and invokes onOpenComparison on click", async () => {
    const onOpenComparison = vi.fn();
    const onClose = vi.fn();

    render(
      h(RunDiffView, {
        onOpenComparison,
        onClose,
      }),
      dom.root as unknown as Element,
    );
    await flush();

    // Verify Day 100 "Minds go quiet" vertical marker & Day 167 crossover marker exist in SVG
    const quietMarker = dom.root.find((el) => el.getAttribute("data-marker-kind") === "quiet")!;
    expect(quietMarker).not.toBeNull();
    expect(quietMarker.textContent).toContain("Day 100 · Minds go quiet");

    const crossMarker = dom.root.find((el) => el.getAttribute("data-marker-kind") === "crossover")!;
    expect(crossMarker).not.toBeNull();
    expect(crossMarker.getAttribute("data-marker-day")).toBe("167");
    expect(dom.root.textContent).toContain("113.97M");
    expect(dom.root.textContent).toContain("113.69M");

    // 1-click "Step inside crossover day" primary CTA calls onOpenComparison(runA, runB, 167)
    const cta = dom.root.find((el) => el.getAttribute("data-action") === "step-inside-primary")!;
    expect(cta).not.toBeNull();
    expect(cta.textContent).toContain("Step inside crossover day");
    cta.click();
    expect(onOpenComparison).toHaveBeenCalledWith("astra-castle-n20-02", "astra-castle-n20-01", 167);

    // Clicking SVG Day 100 quiet marker jumps to Day 100
    quietMarker.click();
    expect(onOpenComparison).toHaveBeenCalledWith("astra-castle-n20-02", "astra-castle-n20-01", 100);

    // Toggle Log -> Linear updates SVG scale attribute
    const svgBefore = dom.root.find((el) => el.tagName === "SVG" && el.getAttribute("data-chart-scale") !== null)!;
    expect(svgBefore.getAttribute("data-chart-scale")).toBe("log");
    const linearBtn = dom.root.find((el) => el.getAttribute("data-scale-btn") === "linear")!;
    linearBtn.click();
    await flush();
    const svgAfter = dom.root.find((el) => el.tagName === "SVG" && el.getAttribute("data-chart-scale") !== null)!;
    expect(svgAfter.getAttribute("data-chart-scale")).toBe("linear");

    // Escape closes the card
    dom.win.dispatchEvent(makeEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("switches across all 3 curated presets, swaps runs, and selects arbitrary corpus pairs", async () => {
    const onOpenComparison = vi.fn();

    render(
      h(RunDiffView, {
        onOpenComparison,
      }),
      dom.root as unknown as Element,
    );
    await flush();

    // Preset 2: solo-crossover-reversal -> Day 117 overtake + Day 129 -> 139 reversal
    const soloTab = dom.root.find((el) => el.getAttribute("data-pair-preset") === "solo-crossover-reversal")!;
    soloTab.click();
    await flush();
    expect(dom.root.textContent).toContain("256.8k");
    expect(dom.root.textContent).toContain("246.8k");

    const revPeakMarker = dom.root.find((el) => el.getAttribute("data-marker-kind") === "reversal_peak")!;
    expect(revPeakMarker.getAttribute("data-marker-day")).toBe("129");
    revPeakMarker.click();
    expect(onOpenComparison).toHaveBeenCalledWith("neon-solo-01-b", "sol-solo-01-b", 129);

    // Preset 3: extreme-act2-divergence -> 189.33x vs Day 163 stall 1.83x
    const stallTab = dom.root.find((el) => el.getAttribute("data-pair-preset") === "extreme-act2-divergence")!;
    stallTab.click();
    await flush();
    expect(dom.root.textContent).toContain("189.33×");
    expect(dom.root.textContent).toContain("1.83×");

    const ctaStall = dom.root.find((el) => el.getAttribute("data-action") === "step-inside-primary")!;
    ctaStall.click();
    expect(onOpenComparison).toHaveBeenCalledWith("astra-castle-n3-02", "neon-castle-n3-01", 163);

    // Swap button reverses Civilization A and B
    const swapBtn = dom.root.find((el) => el.getAttribute("data-action") === "swap-runs")!;
    swapBtn.click();
    await flush();
    const ctaSwapped = dom.root.find((el) => el.getAttribute("data-action") === "step-inside-primary")!;
    ctaSwapped.click();
    expect(onOpenComparison).toHaveBeenCalledWith("neon-castle-n3-01", "astra-castle-n3-02", 163);

    // Arbitrary run picker over CORPUS_RUN_SNAPSHOT
    const selectA = dom.root.find((el) => el.getAttribute("data-run-select") === "A")!;
    const selectB = dom.root.find((el) => el.getAttribute("data-run-select") === "B")!;
    selectA.value = "astra-castle-n3-01";
    selectA.dispatchEvent(makeEvent("change", { target: selectA }));
    selectB.value = "neon-castle-n10-01";
    selectB.dispatchEvent(makeEvent("change", { target: selectB }));
    await flush();

    expect(dom.root.textContent).toContain("Corpus endpoints");
    expect(CURATED_DIFF_PAIRS).toHaveLength(3);
  });

  it("enforces Owner Dawn Override (#423) and brand naming across all curated pairs and rendered views", async () => {
    const onOpenComparison = vi.fn();

    for (const pair of CURATED_DIFF_PAIRS) {
      const pairCopy = [
        pair.title,
        pair.shortLabel,
        pair.subtitle,
        pair.highlightLabel,
        pair.narrativeNote,
      ].join(" ");
      expect(pairCopy).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(pairCopy).not.toMatch(/\bdusk\b/i);

      const diff = analyzeRunDiff(pair.runIdA, pair.runIdB)!;
      const diffCopy = [
        diff.provenanceNote,
        diff.recommendedStepLabel,
        ...diff.markers.map((m) => `${m.label} ${m.shortLabel} ${m.detail}`),
      ].join(" ");
      expect(diffCopy).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(diffCopy).not.toMatch(/\bdusk\b/i);

      render(
        h(RunDiffView, {
          initialPairId: pair.id,
          onOpenComparison,
        }),
        dom.root as unknown as Element,
      );
      await flush();

      const rendered = dom.root.textContent;
      expect(rendered).not.toMatch(/OpenERiDU|OpenEridu/);
      expect(rendered).not.toMatch(/\bdusk\b/i);
      expect(rendered).toContain("Day 100 · Minds go quiet");
      render(null, dom.root as unknown as Element);
    }
  });
});
