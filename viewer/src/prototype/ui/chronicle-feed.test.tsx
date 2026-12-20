import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ChronicleFeed,
  cleanGovernorLabel,
  type ChronicleEventItem,
} from "./chronicle-feed";

type Listener = (ev: unknown) => void;
class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  nodeType = 1;
  tagName = "";
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  className = "";
  listeners = new Map<string, Listener[]>();
  textValue = "";
  scrollTop = 0;
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  get textContent(): string {
    if (this.nodeType === 3) return this.textValue;
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    this.textValue = v;
    this.childNodes = [];
  }
  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i >= 0 ? this.parentNode.childNodes[i + 1] ?? null : null;
  }
  appendChild(child: FakeNode) { this.insertBefore(child, null); return child; }
  insertBefore(child: FakeNode, ref: FakeNode | null) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i >= 0) this.childNodes.splice(i, 0, child);
    else this.childNodes.push(child);
    return child;
  }
  removeChild(child: FakeNode) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) { this.childNodes.splice(i, 1); child.parentNode = null; }
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, String(v));
    if (k === "class") this.className = String(v);
  }
  getAttribute(k: string) { return this.attributes.get(k) ?? null; }
  removeAttribute(k: string) { this.attributes.delete(k); }
  addEventListener(type: string, fn: Listener) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  removeEventListener(type: string, fn: Listener) {
    const arr = this.listeners.get(type);
    if (arr) this.listeners.set(type, arr.filter((f) => f !== fn));
  }
  click() {
    for (const fn of this.listeners.get("click") ?? []) {
      fn.call(this, { type: "click", target: this, currentTarget: this, stopPropagation() {}, preventDefault() {} });
    }
  }
  queryAll(pred: (n: FakeNode) => boolean, out: FakeNode[] = []): FakeNode[] {
    if (pred(this)) out.push(this);
    for (const c of this.childNodes) c.queryAll(pred, out);
    return out;
  }
}

const SAMPLE_EVENTS: ChronicleEventItem[] = [
  {
    id: "ev-citadel",
    day: 35,
    category: "citadel",
    headline: "Citadel rises to tier 6",
    body: "The dome drum and portico columns are complete.",
    buildingKind: "castle",
    buildingLevel: 6,
    siteLabel: "Citadel",
  },
  {
    id: "ev-policy",
    day: 34,
    category: "policy",
    headline: "Standing grain charter enacted",
    body: "Automated bakeries supply the forum granary.",
    seat: "Agent-3",
    agentIndex: 2,
    governorName: "Sage (Agent-3)",
    houseHex: "#3a7d5c",
    policyId: "pol-grain",
  },
  {
    id: "ev-trade",
    day: 30,
    category: "trade",
    headline: "Wine shipment clears Harbor",
    body: "Two wagons delivered amphorae to the docks.",
    seat: "Agent-7",
    agentIndex: 6,
    governorName: "Azure",
    houseHex: "#2f6b9e",
    good: "wine",
    siteLabel: "Harbor",
  },
];

describe("ChronicleFeed", () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevWin = (globalThis as { window?: unknown }).window;
  let root: FakeNode;

  beforeEach(() => {
    root = new FakeNode("div");
    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => new FakeNode(tag),
      createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
      createTextNode: (t: string) => { const n = new FakeNode("#text"); n.nodeType = 3; n.textValue = t; return n; },
    };
    (globalThis as { window?: unknown }).window = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });

  afterEach(() => {
    render(null, root as unknown as Element);
    (globalThis as { document?: unknown }).document = prevDoc;
    (globalThis as { window?: unknown }).window = prevWin;
  });

  it("strips raw (Agent-N) suffixes from Governor names", () => {
    expect(cleanGovernorLabel("Sage (Agent-3)")).toBe("Sage");
    expect(cleanGovernorLabel("Azure")).toBe("Azure");
    expect(cleanGovernorLabel(null)).toBe("");
  });

  it("defaults to Important detail level, switches detail levels, strips (Agent-N), and wires all actions", () => {
    const onToggleAutoCamera = vi.fn();
    const onJumpDay = vi.fn();
    const onLocateSite = vi.fn();
    const onOpenPolicies = vi.fn();
    const onSelectGovernor = vi.fn();
    const onCycleCameraPreset = vi.fn();

    render(
      <ChronicleFeed
        events={SAMPLE_EVENTS}
        currentDay={35}
        autoCamera={false}
        onToggleAutoCamera={onToggleAutoCamera}
        onJumpDay={onJumpDay}
        onLocateSite={onLocateSite}
        onOpenPolicies={onOpenPolicies}
        onSelectGovernor={onSelectGovernor}
        onCycleCameraPreset={onCycleCameraPreset}
      />,
      root as unknown as Element,
    );

    // Default detail level = Important -> shows Citadel milestone only (1 of 3)
    const importantCards = root.queryAll((n) => n.className.includes("chr-card "));
    expect(importantCards).toHaveLength(1);
    expect(importantCards[0]!.className).toContain("cat-citadel");

    // Re-render with All events to test every category action
    render(null, root as unknown as Element);
    render(
      <ChronicleFeed
        events={SAMPLE_EVENTS}
        currentDay={35}
        autoCamera={false}
        defaultDetailLevel="all"
        onToggleAutoCamera={onToggleAutoCamera}
        onJumpDay={onJumpDay}
        onLocateSite={onLocateSite}
        onOpenPolicies={onOpenPolicies}
        onSelectGovernor={onSelectGovernor}
        onCycleCameraPreset={onCycleCameraPreset}
      />,
      root as unknown as Element,
    );

    const text = root.textContent;
    expect(text).toContain("Chronicle");
    expect(text).toContain("Auto-camera: Off");
    expect(text).toContain("Day 35");
    expect(text).toContain("Citadel rises to tier 6");
    expect(text).toContain("Sage");
    expect(text).not.toContain("(Agent-3)");

    const cards = root.queryAll((n) => n.className.includes("chr-card "));
    expect(cards).toHaveLength(3);
    expect(cards[0]!.className).toContain("cat-citadel");
    expect(cards[0]!.className).toContain("chr-card-fade-0");
    expect(cards[0]!.getAttribute("data-current")).toBe("true");
    expect(cards[1]!.className).toContain("cat-policy");
    expect(cards[1]!.className).toContain("chr-card-fade-1");
    expect(cards[2]!.className).toContain("cat-trade");
    expect(cards[2]!.className).toContain("chr-card-fade-2");

    // Toggle Auto-camera via header toggle and via folding sidebar rail button
    const camBtn = root.queryAll((n) => n.className.includes("chr-cam-toggle"))[0]!;
    camBtn.click();
    expect(onToggleAutoCamera).toHaveBeenCalledWith(true);

    // Cycle camera angle from folding sidebar tab
    const nextAngleBtn = root.queryAll((n) => n.getAttribute("aria-label") === "Next camera angle")[0]!;
    nextAngleBtn.click();
    expect(onCycleCameraPreset).toHaveBeenCalledTimes(1);

    // Click -> arrow on Citadel card calls onLocateSite
    const arrows = root.queryAll((n) => n.getAttribute("aria-label") === "Go to action place");
    expect(arrows).toHaveLength(3);
    arrows[0]!.click();
    expect(onLocateSite).toHaveBeenCalledWith(SAMPLE_EVENTS[0]);

    // Click -> arrow on Policy card calls onOpenPolicies
    arrows[1]!.click();
    expect(onOpenPolicies).toHaveBeenCalledWith(SAMPLE_EVENTS[1]);

    // Click Governor badge calls onSelectGovernor
    const govBtn = root.queryAll((n) => n.className.includes("chr-gov-btn"))[0]!;
    govBtn.click();
    expect(onSelectGovernor).toHaveBeenCalledWith("Agent-3", SAMPLE_EVENTS[1]);

    // Click older event body jumps timeline back to Day 30
    const mains = root.queryAll((n) => n.className.includes("chr-card-main"));
    mains[2]!.click();
    expect(onJumpDay).toHaveBeenCalledWith(30, SAMPLE_EVENTS[2]);
  });

  it("yields cleanly when another west rail is active and folds smoothly into the left sidebar tab", async () => {
    render(
      <ChronicleFeed
        events={SAMPLE_EVENTS}
        currentDay={35}
        autoCamera={true}
        yielded
        onToggleAutoCamera={() => {}}
        onJumpDay={() => {}}
        onLocateSite={() => {}}
        onOpenPolicies={() => {}}
        onSelectGovernor={() => {}}
      />,
      root as unknown as Element,
    );
    expect(root.queryAll((n) => n.className.includes("chr-shell"))).toHaveLength(0);

    // Unmount so useState(defaultMinimized) initializes fresh for the folded sidebar state test.
    render(null, root as unknown as Element);
    render(
      <ChronicleFeed
        events={SAMPLE_EVENTS}
        currentDay={35}
        autoCamera={true}
        defaultMinimized
        defaultDetailLevel="all"
        onToggleAutoCamera={() => {}}
        onJumpDay={() => {}}
        onLocateSite={() => {}}
        onOpenPolicies={() => {}}
        onSelectGovernor={() => {}}
      />,
      root as unknown as Element,
    );
    const shell = root.queryAll((n) => n.getAttribute("data-testid") === "chronicle-shell")[0]!;
    expect(shell.getAttribute("data-open")).toBe("false");
    const foldBtn = root.queryAll((n) => n.className.includes("chr-fold-btn"))[0]!;
    expect(foldBtn.getAttribute("aria-expanded")).toBe("false");
    expect(foldBtn.textContent).toContain("Chronicle");
    expect(foldBtn.textContent).toContain("3");

    // Clicking the folding tab unfolds smoothly (data-open="true")
    foldBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(shell.getAttribute("data-open")).toBe("true");
  });
});
