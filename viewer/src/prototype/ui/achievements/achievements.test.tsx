import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentDistrictData,
  BuildingRole,
  ResearchDayFrame,
  RoleAggregate,
  SelectedBuilding,
} from "../../types";
import { MAX_BUILDING_LEVEL } from "../../types";
import { CityCraftPanel } from "../../studio/city-craft-panel";
import { ScoresModal } from "../economy/economy-page";
import { BuildingInspectorCard } from "../inspector/building-inspector";
import { renderGoodPortrait, renderMonumentPortrait } from "../live-3d-portrait";
import { AchievementsPage } from "./achievements-page";
import { WONDERS } from "./milestones";

class FakeEvent {
  type: string;
  key?: string;
  target: FakeNode | null = null;
  defaultPrevented = false;
  constructor(type: string, init: { key?: string } = {}) {
    this.type = type;
    this.key = init.key;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {}
}

class FakeNode {
  nodeType: number;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  constructor(nodeType: number) {
    this.nodeType = nodeType;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }
  appendChild<T extends FakeNode>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore<T extends FakeNode>(child: T, ref: FakeNode | null): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    if (!ref) {
      this.childNodes.push(child);
      return child;
    }
    const idx = this.childNodes.indexOf(ref);
    if (idx < 0) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }
  removeChild<T extends FakeNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(val: string) {
    this.childNodes = val ? [new FakeText(val)] : [];
  }
}

class FakeText extends FakeNode {
  data: string;
  constructor(data: string) {
    super(3);
    this.data = data;
  }
  override get textContent(): string {
    return this.data;
  }
  override set textContent(val: string) {
    this.data = val;
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  attrs = new Map<string, string>();
  listeners = new Map<string, Array<(ev: FakeEvent) => void>>();
  style: Record<string, string> = {};
  innerHTML = "";
  constructor(tag: string) {
    super(1);
    this.tagName = tag.toUpperCase();
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string): string | null {
    return this.attrs.has(k) ? this.attrs.get(k)! : null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  addEventListener(type: string, cb: (ev: FakeEvent) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }
  removeEventListener(type: string, cb: (ev: FakeEvent) => void) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(cb);
    if (idx >= 0) arr.splice(idx, 1);
  }
  click() {
    const ev = new FakeEvent("click");
    ev.target = this;
    for (const cb of [...(this.listeners.get("click") ?? [])]) cb.call(this, ev);
  }
  querySelectorAll(match: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeNode) => {
      for (const ch of node.childNodes) {
        if (ch instanceof FakeElement) {
          if (match(ch)) out.push(ch);
          walk(ch);
        }
      }
    };
    walk(this);
    return out;
  }
  get className(): string {
    return this.attrs.get("class") ?? "";
  }
  set className(v: string) {
    this.attrs.set("class", v);
  }
}

const savedGlobals: Record<string, unknown> = {};

function installFakeDom() {
  savedGlobals.document = (globalThis as { document?: unknown }).document;
  savedGlobals.window = (globalThis as { window?: unknown }).window;
  const docEl = new FakeElement("html");
  docEl.setAttribute("data-theme", "light");
  (globalThis as { document?: unknown }).document = {
    documentElement: docEl,
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => new FakeText(text),
    querySelector: () => null,
    body: new FakeElement("body"),
  };
  (globalThis as { window?: unknown }).window = {
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: (cb: () => void, ms: number) => globalThis.setTimeout(cb, ms),
    clearTimeout: (id: number) => globalThis.clearTimeout(id),
  };
}

function restoreFakeDom() {
  if (savedGlobals.document === undefined) delete (globalThis as { document?: unknown }).document;
  else (globalThis as { document?: unknown }).document = savedGlobals.document;
  if (savedGlobals.window === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = savedGlobals.window;
}

function makeEmptyRoles(): Record<BuildingRole, RoleAggregate> {
  const names: BuildingRole[] = [
    "house", "great house", "farm", "flax field", "clay pit", "woodlot",
    "bakery", "weavery", "kiln", "joinery", "winery", "guild hall",
  ];
  const out = {} as Record<BuildingRole, RoleAggregate>;
  for (const r of names) {
    out[r] = { role: r, count: 0, maxLevel: 0, working: 0, starved: 0, idle: 0, pending: 0 };
  }
  return out;
}

function makeAgent(
  seat: string,
  displayName: string,
  index: number,
  extra?: Partial<AgentDistrictData>,
): AgentDistrictData {
  return {
    seat,
    index,
    q: index + 1,
    r: 0,
    displayName,
    colorHex: 0x24476e,
    awake: true,
    wealth: 500_000,
    coin: 80_000,
    workers: 200,
    effort: "medium",
    computeSpentToday: 0,
    computeBalance: 100,
    stock: { grain: 240, bread: 120, bricks: 400 },
    totalBuildings: 32,
    maxHouseLevel: 6,
    guildHallCount: 2,
    specialization: "Kiln & Bricks",
    roles: makeEmptyRoles(),
    signals: [],
    policyCount: 12,
    firingsToday: 4,
    policyFiredTodayCount: 4,
    refusalsToday: 0,
    loopPassesToday: 0,
    libraryImports: 0,
    policies: [],
    ...extra,
  };
}

function makeFrame(): ResearchDayFrame {
  return {
    sourceId: "synthetic:test",
    runName: "Test Settlement",
    isSynthetic: true,
    day: 100,
    totalDays: 100,
    agentCount: 3,
    score: 11_100_000,
    totalBuildings: 320,
    awakeCount: 1,
    asleepCount: 2,
    totalPolicies: 30,
    totalFiringsToday: 12,
    totalRefusalsToday: 0,
    totalLoopPassesToday: 0,
    castle: {
      level: 3,
      monumentsBuilt: ["market", "tavern", "temple", "watchtower", "watchtower"],
      monumentsInProgress: [],
      openOrders: 4,
      openTraders: 3,
    },
    agents: [
      makeAgent("S16", "Agent-17", 16, { awake: true, wealth: 799_000, firingsToday: 6 }),
      makeAgent("S02", "Agent-3", 2, { awake: false, wealth: 420_000, firingsToday: 4, policyFiredTodayCount: 4 }),
      makeAgent("S05", "Agent-6", 5, { awake: false, wealth: 210_000, firingsToday: 0, policyFiredTodayCount: 0 }),
    ],
    signalEdges: [],
    carts: [
      { id: "c1", fromSeat: "S02", toSeat: "castle", toKind: "castle", good: "bread", qty: 2300, by: "policy", label: "bread ×2300" },
      { id: "c2", fromSeat: "S16", toSeat: "harbor", toKind: "harbor", good: "wine", qty: 400, by: "hand", label: "wine ×400" },
    ],
    messages: [],
    messagesTodayCount: 0,
    boardPosts: [],
    ledgerTotals: {
      coin: 240_000,
      debt: 0,
      stock: 4_000_000,
      escrow: 0,
      buildings: 5_000_000,
      computeSurplus: 1682,
      publicWorks: 1_862_940,
      totalWealth: 11_102_940,
    },
    startWealth: 2_940,
    cityTierLevel: 12,
  };
}

describe("Sprint 8 Track C — Achievements, Economy, Reconciled Citadel & 3D Portrait Studio", () => {
  beforeEach(() => installFakeDom());
  afterEach(() => restoreFakeDom());

  it("renders all 8 Wonders, unlocked vs locked gap math, in-plate Preview toggle, Harbor stages, and Civic works", () => {
    const container = (globalThis as unknown as { document: { createElement(t: string): FakeElement } }).document.createElement("div");
    const frame = makeFrame();
    const onLocate = vi.fn();

    act(() => {
      render(
        <AchievementsPage
          frame={frame}
          timeline={[
            { day: 1, score: 500 },
            { day: 12, score: 1_200 },
            { day: 44, score: 150_000 },
            { day: 93, score: 10_500_000 },
            { day: 100, score: 11_100_000 },
          ]}
          placedWonders={[
            { key: "wonderColosseum", worldPos: [120, 0, 40] },
            { key: "wonderImperialBaths", worldPos: [-90, 0, 30] },
          ]}
          onChangeFolioPage={() => {}}
          onClose={() => {}}
          onLocateWorldPos={onLocate}
        />,
        container as unknown as HTMLElement,
      );
    });

    const plates = container.querySelectorAll((el) => el.getAttribute("data-wonder-key") != null);
    expect(plates).toHaveLength(WONDERS.length);
    const unlockedPlates = plates.filter((p) => p.getAttribute("data-wonder-state") === "unlocked");
    const lockedPlates = plates.filter((p) => p.getAttribute("data-wonder-state") === "locked");
    expect(unlockedPlates).toHaveLength(7);
    expect(lockedPlates).toHaveLength(1);

    const text = container.textContent;
    expect(text).toContain("7 of 8");
    expect(text).toContain("reached day 93");
    expect(text).toContain("Needs 350M score");
    expect(text).toContain("Now 11.1M");
    expect(text).toContain("339M to go");
    expect(text).toContain("Appears when the bridgehead has room");
    expect(text).toContain("Stage 3 of 6");
    expect(text).toContain("1 cargo load landed");
    expect(text).toContain("5 built · 4 types");

    // Toggle in-plate Preview model on the only locked Wonder (Hippodrome)
    const previewBtns = container.querySelectorAll(
      (el) => el.tagName === "BUTTON" && el.textContent.trim() === "Preview model",
    );
    expect(previewBtns).toHaveLength(1);
    act(() => {
      previewBtns[0]!.click();
    });
    const hippodrome = container.querySelectorAll(
      (el) => el.getAttribute("data-wonder-key") === "wonderCircusMaximus",
    )[0]!;
    expect(hippodrome.getAttribute("data-wonder-state")).toBe("preview");

    // Locate button on Colosseum passes real world position
    const locateBtns = container.querySelectorAll(
      (el) => el.tagName === "BUTTON" && el.textContent.trim() === "Locate",
    );
    expect(locateBtns.length).toBeGreaterThanOrEqual(2);
    act(() => {
      locateBtns[0]!.click();
    });
    expect(onLocate).toHaveBeenCalledTimes(1);

    act(() => render(null, container as unknown as HTMLElement));
  });

  it("renders reconciled Citadel Inspector inside InspectorFrame with MAX_BUILDING_LEVEL=12, honest visual tier note, and integrated Contributions", () => {
    const container = (globalThis as unknown as { document: { createElement(t: string): FakeElement } }).document.createElement("div");
    const frame = makeFrame();
    const building: SelectedBuilding = {
      id: "citadel",
      kind: "castle",
      displayName: "Eridu Citadel",
      level: 3,
      countRepresented: 1,
      totalRoleCount: 1,
      tierLabel: "Citadel · L3",
      working: 1,
      starved: 0,
      idle: 0,
      worldPos: [0, 0, 0],
      footprintRadius: 10,
    };

    act(() => {
      render(
        <BuildingInspectorCard
          building={building}
          frame={frame}
          levelPreviewOverride={4}
          onJumpSeat={() => {}}
          onInspectPolicy={() => {}}
          onOpenSettlementInfo={() => {}}
          onOpenAchievements={() => {}}
          onOpenCityCraft={() => {}}
          onClose={() => {}}
        />,
        container as unknown as HTMLElement,
      );
    });

    const text = container.textContent;
    expect(text).toContain(`Level 3 of ${MAX_BUILDING_LEVEL}`);
    expect(text).toContain("Drawn at city tier 12 for a score of 11.1M");
    expect(text).toContain("7 of 8 · next Hippodrome at 350M");
    expect(text).toContain("Contributions · day 100");
    expect(text).toContain("Sage");
    expect(text).toContain("Open achievements");
    expect(text).toContain("Preview city tiers");
    expect(text).not.toContain("of 10");
    expect(text).not.toContain("Preview L4");
    // No separate west floating popover and no tier <select> inside inspector
    expect(container.querySelectorAll((el) => el.className.includes("mp-popover"))).toHaveLength(0);
    expect(container.querySelectorAll((el) => el.tagName === "SELECT")).toHaveLength(0);

    act(() => render(null, container as unknown as HTMLElement));
  });

  it("renders Economy inside FolioFrame with canonical governor states, Ruby nickname, and painted GoodIcon stockpiles", () => {
    const container = (globalThis as unknown as { document: { createElement(t: string): FakeElement } }).document.createElement("div");
    const frame = makeFrame();

    act(() => {
      render(
        <ScoresModal
          sourceId={frame.sourceId}
          frame={frame}
          timeline={[{ day: 1, score: 1000, wealth: 1000, workers: 10, buildingsValue: 500, policies: 2, ordersSettled: 0, refusals: 0 }]}
          onSelectDay={() => {}}
          onJumpSeat={() => {}}
          onChangeFolioPage={() => {}}
          onClose={() => {}}
        />,
        container as unknown as HTMLElement,
      );
    });

    const text = container.textContent;
    expect(text).toContain("1 awake · 1 automated · 1 asleep");
    expect(text).toContain("Ruby");
    expect(text).not.toContain("ECONOMY & STATISTICS");
    expect(text).not.toContain("Agent-17");
    const imgs = container.querySelectorAll((el) => el.tagName === "IMG");
    expect(imgs.length).toBeGreaterThanOrEqual(10);

    act(() => render(null, container as unknown as HTMLElement));
  });

  it("drives City Craft strings dynamically from MAX_BUILDING_LEVEL (12) with zero hardcoded L10 copy", () => {
    const container = (globalThis as unknown as { document: { createElement(t: string): FakeElement } }).document.createElement("div");
    const frame = makeFrame();

    act(() => {
      render(
        <CityCraftPanel
          frame={frame}
          sourceId={frame.sourceId}
          roadAppearance="auto"
          levelPreviewOverride={12}
          soundFeedback={false}
          onToggleAudio={() => {}}
          onClose={() => {}}
          onSelectLevelPreview={() => {}}
          onSelectRoadAppearance={() => {}}
          onLaunchClassicMaxedCity={() => {}}
        />,
        container as unknown as HTMLElement,
      );
    });

    const text = container.textContent;
    expect(text).toContain(`City tiers 1–${MAX_BUILDING_LEVEL}`);
    expect(text).toContain("Recorded (tier 12)");
    expect(text).toContain(`Preview tier ${MAX_BUILDING_LEVEL}`);
    expect(text).not.toContain("L1–L10");
    expect(text).not.toContain("Apex L10");
    expect(text).not.toContain("Timber Handcart");

    act(() => render(null, container as unknown as HTMLElement));
  });

  it("returns null gracefully from 3D portrait renderers when WebGL is unavailable (SSR / Node safe)", () => {
    expect(renderMonumentPortrait("wonderColosseum", "built")).toBeNull();
    expect(renderMonumentPortrait("harbor_4", "built")).toBeNull();
    expect(renderGoodPortrait("bread")).toBeNull();
  });
});
