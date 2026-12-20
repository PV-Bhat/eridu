import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as grid from "../grid";
import type { AgentDistrictData, BuildingRole, ResearchDayFrame, RoleAggregate } from "../types";
import { buildBehavioralSummary, cardsFor, crossesHouses, deckSubtitleFor, majorityArchetypeFor, topGoodFor } from "./card-model";
import { DistrictPlan, geometryFor, resetDistrictPlanCache, tonesFor } from "./district-plan";
import { PlayerCard } from "./player-card";
import { RosterGallery } from "./roster-gallery";

async function readLocalText(relPath: string): Promise<string> {
  const fsId = "node:fs";
  const fs = (await import(/* @vite-ignore */ fsId)) as { readFileSync(url: URL, enc: string): string };
  return fs.readFileSync(new URL(relPath, import.meta.url), "utf8");
}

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
  appendChild(child: FakeNode): FakeNode { return this.insertBefore(child, null); }
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    if (!ref) this.childNodes.push(child);
    else {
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
  contains(node: unknown): boolean {
    if (!node) return false;
    let cur = node as FakeNode | null;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) { set = new Set(); this.listeners.set(type, set); }
    set.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
}

class FakeStyle {
  [key: string]: unknown;
  setProperty(k: string, v: string): void { this[k] = v; }
}

class FakeElement extends FakeNode {
  tagName: string;
  localName: string;
  namespaceURI: string;
  attrs = new Map<string, string>();
  style = new FakeStyle();
  innerHTML = "";
  offsetParent: FakeElement | null = null;
  value = "";
  disabled = false;
  get tabIndex(): number {
    const v = this.attrs.get("tabindex");
    return v !== undefined ? Number(v) : -1;
  }
  set tabIndex(v: number) {
    this.attrs.set("tabindex", String(v));
  }
  private doc: FakeDocument;

  constructor(tag: string, doc: FakeDocument, ns = "http://www.w3.org/1999/xhtml") {
    super(1, ns === "http://www.w3.org/2000/svg" ? tag : tag.toUpperCase());
    this.tagName = this.nodeName;
    this.localName = tag.toLowerCase();
    this.namespaceURI = ns;
    this.doc = doc;
    this.offsetParent = this;
  }
  get className(): string { return this.attrs.get("class") ?? ""; }
  set className(v: string) { this.attrs.set("class", String(v)); }
  get isConnected(): boolean { return true; }
  setAttribute(k: string, v: string): void { this.attrs.set(k.toLowerCase(), String(v)); }
  setAttributeNS(_ns: string | null, k: string, v: string): void { this.attrs.set(k.toLowerCase(), String(v)); }
  getAttribute(k: string): string | null { return this.attrs.get(k.toLowerCase()) ?? null; }
  removeAttribute(k: string): void { this.attrs.delete(k.toLowerCase()); }
  focus(): void { this.doc.activeElement = this; }
  closest(): FakeElement | null { return null; }

  private walk(out: FakeElement[]): void {
    for (const c of this.childNodes) {
      if (c instanceof FakeElement) {
        out.push(c);
        c.walk(out);
      }
    }
  }
  querySelectorAll(selector: string): FakeElement[] {
    const all: FakeElement[] = [];
    this.walk(all);
    const parts = selector.split(",").map((s) => s.trim());
    return all.filter((el) => parts.some((p) => matchesSimpleSelector(el, p)));
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function matchesSimpleSelector(el: FakeElement, sel: string): boolean {
  // Handle simple compound selectors used in tests and useFunnelFocusTrap
  const parts = sel.split(/\s+/);
  const last = parts[parts.length - 1]!;
  if (!matchesSingle(el, last)) return false;
  if (parts.length === 1) return true;
  let cur = el.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    const target = parts[i]!;
    let found = false;
    while (cur instanceof FakeElement) {
      if (matchesSingle(cur, target)) { found = true; cur = cur.parentNode; break; }
      cur = cur.parentNode;
    }
    if (!found) return false;
  }
  return true;
}

function matchesSingle(el: FakeElement, raw: string): boolean {
  if (raw === ":not([disabled])") return !el.disabled;
  let s = raw;
  const notMatch = /:not\(([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = notMatch.exec(raw))) {
    if (matchesSingle(el, m[1]!)) return false;
    s = s.replace(m[0], "");
  }
  const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
  while ((m = attrRe.exec(s))) {
    const val = el.getAttribute(m[1]!);
    if (m[2] !== undefined ? val !== m[2] : val === null) return false;
  }
  s = s.replace(attrRe, "");
  const classRe = /\.([a-zA-Z0-9_-]+)/g;
  while ((m = classRe.exec(s))) {
    const classes = el.className.split(/\s+/);
    if (!classes.includes(m[1]!)) return false;
  }
  s = s.replace(classRe, "");
  if (s && el.localName !== s.toLowerCase()) return false;
  return true;
}

class FakeDocument {
  nodeType = 9;
  activeElement: FakeElement | null = null;
  body: FakeElement;
  listeners = new Map<string, Set<Listener>>();

  constructor() {
    this.body = new FakeElement("body", this);
  }
  createElement(tag: string): FakeElement { return new FakeElement(tag, this); }
  createElementNS(ns: string, tag: string): FakeElement { return new FakeElement(tag, this, ns); }
  createTextNode(text: string): FakeNode { return new FakeNode(3, "#text", text); }
  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) { set = new Set(); this.listeners.set(type, set); }
    set.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
}

function emptyRoles(kilnCount = 5): Record<BuildingRole, RoleAggregate> {
  const mk = (role: BuildingRole, count: number): RoleAggregate => ({
    role,
    count,
    maxLevel: count > 0 ? 1 : 0,
    working: count,
    starved: 0,
    idle: 0,
    pending: 0,
  });
  return {
    house: mk("house", kilnCount),
    "great house": mk("great house", 0),
    farm: mk("farm", 2),
    bakery: mk("bakery", 1),
    "flax field": mk("flax field", 0),
    weavery: mk("weavery", 0),
    woodlot: mk("woodlot", 1),
    joinery: mk("joinery", 0),
    "clay pit": mk("clay pit", 3),
    kiln: mk("kiln", kilnCount),
    winery: mk("winery", 0),
    "guild hall": mk("guild hall", 1),
  };
}

function makeAgent(index: number, opts: {
  archetype?: string;
  wealth?: number;
  listedGoods?: AgentDistrictData["listedGoods"];
  stock?: Partial<AgentDistrictData["stock"]>;
  kilnCount?: number;
  awake?: boolean;
  firingsToday?: number;
  policyFiredTodayCount?: number;
  policyCount?: number;
  policies?: AgentDistrictData["policies"];
} = {}): AgentDistrictData {
  const seat = `seat-${index + 1}`;
  const kilnCount = opts.kilnCount ?? 5;
  return {
    seat,
    index,
    displayName: `House ${index + 1}`,
    modelName: "GPT-6.2 Astra",
    color: "#24476e",
    specialization: opts.archetype ?? "Kiln and bricks",
    wealth: opts.wealth ?? 10000 - index * 200,
    coin: 100,
    workers: 50 + index,
    totalBuildings: kilnCount + 8,
    totalLevels: kilnCount + 8,
    houseCount: kilnCount,
    maxHouseLevel: 2,
    guildHallCount: 1,
    maxGuildLevel: 1,
    awake: opts.awake ?? index % 5 === 0,
    actedToday: index % 2 === 0,
    lastActionSummary: "",
    stock: {
      grain: 10,
      bread: 20,
      flax: 0,
      cloth: 15,
      timber: index % 3 === 0 ? 500 : 12,
      furniture: 5,
      clay: 40,
      bricks: index % 3 === 0 ? 100 : 600,
      wine: 8,
      ...opts.stock,
    },
    listedGoods: opts.listedGoods,
    shortageGoods: [],
    roles: emptyRoles(kilnCount),
    policies: opts.policies ?? [
      {
        id: "p1",
        seat,
        orderIndex: 0,
        name: "Restock bricks",
        when: "stock.bricks < 100",
        doText: "produce bricks",
        enabled: true,
        firedToday: 1,
        triggerCount: 1,
        actions: [],
        inwardSignals: [],
        outwardBroadcasts: [],
      },
    ],
    policyCount: opts.policyCount ?? 5,
    firingsToday: opts.firingsToday ?? 3,
    policyFiredTodayCount: opts.policyFiredTodayCount ?? 3,
    eventsToday: 3,
    messagesSentToday: 0,
    messagesReceivedToday: 0,
    buildEventsToday: 0,
    upgradeEventsToday: 0,
    tradesSentToday: 0,
    tradesReceivedToday: 0,
    homeBuildingName: `Hall ${index + 1}`,
  } as unknown as AgentDistrictData;
}

function makeFrame(day: number, agents: AgentDistrictData[], runName = "test-run-v12"): ResearchDayFrame {
  return {
    sourceId: "cities/test-run-v12",
    runName,
    day,
    totalDays: 100,
    agents,
    carts: [],
    signals: [],
    messages: [],
    eventsUnavailable: true,
    isSynthetic: true,
  } as unknown as ResearchDayFrame;
}

let doc: FakeDocument;
let root: FakeElement;
let prevDocument: unknown;
let prevHTMLElement: unknown;
let prevElement: unknown;
let prevWindow: unknown;

beforeEach(() => {
  resetDistrictPlanCache();
  doc = new FakeDocument();
  root = new FakeElement("div", doc);
  prevDocument = globalThis.document;
  prevHTMLElement = globalThis.HTMLElement;
  prevElement = globalThis.Element;
  prevWindow = globalThis.window;
  Object.defineProperty(globalThis, "document", { value: doc, configurable: true, writable: true });
  Object.defineProperty(globalThis, "HTMLElement", { value: FakeElement, configurable: true, writable: true });
  Object.defineProperty(globalThis, "Element", { value: FakeElement, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", {
    value: {
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
    },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  render(null, root as unknown as HTMLElement);
  Object.defineProperty(globalThis, "document", { value: prevDocument, configurable: true, writable: true });
  Object.defineProperty(globalThis, "HTMLElement", { value: prevHTMLElement, configurable: true, writable: true });
  Object.defineProperty(globalThis, "Element", { value: prevElement, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true, writable: true });
  vi.restoreAllMocks();
});

describe("P0-3: Static DistrictPlan rendering & geometry cache", () => {
  it("statically imports DistrictPlan with zero lazy/Suspense wrappers in player-card.tsx", async () => {
    const playerCardRaw = await readLocalText("./player-card.tsx");
    expect(playerCardRaw).toContain('import { DistrictPlan } from "./district-plan"');
    expect(playerCardRaw).not.toMatch(/\blazy\s*\(/);
    expect(playerCardRaw).not.toContain("<Suspense");
    expect(playerCardRaw).not.toContain("aria-busy");
  });

  it("renders 20/20 non-busy SVG district plans with Day stamp and >0 tiles immediately", () => {
    const agents = Array.from({ length: 20 }, (_, i) => makeAgent(i));
    const frame = makeFrame(43, agents);

    act(() => {
      render(
        <RosterGallery frame={frame} act2={false} onClose={() => {}} onSelectSeat={() => {}} />,
        root as unknown as HTMLElement,
      );
    });

    const plans = root.querySelectorAll(".district-plan");
    expect(plans).toHaveLength(20);
    expect(root.querySelectorAll(".district-plan[aria-busy]")).toHaveLength(0);

    for (const plan of plans) {
      const svg = plan.querySelector("svg");
      expect(svg).not.toBeNull();
      const paths = svg!.querySelectorAll("path");
      expect(paths.length).toBeGreaterThan(0);
      const stamp = plan.querySelector("small");
      expect(stamp?.textContent).toBe("Day 43");
      const numSpan = stamp?.querySelector(".num");
      expect(numSpan?.textContent).toBe("43");
    }
  });

  it("reuses cached road graph and per-seat geometry across day ticks while updating tones", () => {
    const spy = vi.spyOn(grid, "buildCityRoadGraph");
    const day1Agents = Array.from({ length: 20 }, (_, i) => makeAgent(i, { kilnCount: 0 }));
    const day2Agents = Array.from({ length: 20 }, (_, i) => makeAgent(i, { kilnCount: 25 }));
    const frame1 = makeFrame(1, day1Agents);
    const frame2 = makeFrame(2, day2Agents);

    const geom1 = geometryFor(frame1, "seat-1");
    const geom2 = geometryFor(frame2, "seat-1");
    expect(geom1).not.toBeNull();
    expect(geom2).toBe(geom1);
    expect(spy).toHaveBeenCalledTimes(1);

    // Calling for all 20 seats still hits the single cached graph
    for (const agent of day2Agents) {
      expect(geometryFor(frame2, agent.seat)).not.toBeNull();
    }
    expect(spy).toHaveBeenCalledTimes(1);

    const tonesDay1 = tonesFor(geom1!, day1Agents[0]!);
    const tonesDay2 = tonesFor(geom1!, day2Agents[0]!);
    expect(tonesDay2).not.toEqual(tonesDay1);

    // Re-rendering DistrictPlan on Day 2 keeps the same single buildCityRoadGraph call
    act(() => {
      render(<DistrictPlan frame={frame1} agent={day1Agents[0]!} />, root as unknown as HTMLElement);
    });
    act(() => {
      render(<DistrictPlan frame={frame2} agent={day2Agents[0]!} />, root as unknown as HTMLElement);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(root.querySelector(".district-plan small")?.textContent).toBe("Day 2");
  });
});

describe("B6: Majority-archetype suppression & Roster focus", () => {
  it("suppresses archetype subtitle only when >50% of cards share it, showing top traded/held good instead", () => {
    const agents = Array.from({ length: 20 }, (_, i) => {
      if (i < 16) {
        return makeAgent(i, {
          archetype: "Kiln and bricks",
          listedGoods: i === 0 ? { wine: 50 } : undefined,
        });
      }
      return makeAgent(i, { archetype: "Timber and joinery" });
    });
    const frame = makeFrame(43, agents);
    const cards = cardsFor(frame, false);

    const majority = majorityArchetypeFor(cards);
    expect(majority).toBe("Kiln and bricks");

    // Seat 1 has listed wine -> "Trades wine"
    expect(topGoodFor(cards[0]!.agent)).toEqual({ good: "wine", qty: 50, traded: true });
    expect(deckSubtitleFor(cards[0]!, majority)).toBe("Trades wine");

    // Seat 2 has no listed goods, max held good is timber (index 1 -> bricks=600)
    expect(deckSubtitleFor(cards[1]!, majority)).toBe("Holds bricks");

    // Minority archetype seats keep their archetype
    const minorityCard = cards.find((c) => c.archetype === "Timber and joinery")!;
    expect(deckSubtitleFor(minorityCard, majority)).toBe("Timber and joinery");

    // 10/10 split has no strict majority -> everyone shows their archetype
    const balancedAgents = Array.from({ length: 20 }, (_, i) =>
      makeAgent(i, { archetype: i < 10 ? "Kiln and bricks" : "Timber and joinery" }),
    );
    const balancedCards = cardsFor(makeFrame(43, balancedAgents), false);
    expect(majorityArchetypeFor(balancedCards)).toBeNull();
    expect(deckSubtitleFor(balancedCards[0]!, null)).toBe("Kiln and bricks");
  });

  it("moves initial dialog focus to the h1 heading instead of the Close button", () => {
    const agents = Array.from({ length: 20 }, (_, i) => makeAgent(i));
    const frame = makeFrame(43, agents);

    act(() => {
      render(
        <RosterGallery frame={frame} act2={false} onClose={() => {}} onSelectSeat={() => {}} />,
        root as unknown as HTMLElement,
      );
    });

    const heading = root.querySelector("h1");
    const closeBtn = root.querySelector("header button");
    expect(heading).not.toBeNull();
    expect(heading?.getAttribute("tabindex")).toBe("-1");
    expect(doc.activeElement).toBe(heading);
    expect(doc.activeElement).not.toBe(closeBtn);
  });

  it("separates prose words from mono counts in roster header and card ranks", () => {
    const agents = Array.from({ length: 20 }, (_, i) => makeAgent(i));
    const frame = makeFrame(43, agents);

    act(() => {
      render(
        <RosterGallery frame={frame} act2={true} onClose={() => {}} onSelectSeat={() => {}} />,
        root as unknown as HTMLElement,
      );
    });

    const headerSmall = root.querySelector("header h1 small");
    expect(headerSmall?.textContent).toBe("20 of 20 · Day 100 record");
    expect(headerSmall?.querySelectorAll(".num").map((n) => n.textContent)).toEqual(["20", "20", "100"]);

    const firstRank = root.querySelector(".player-rank");
    expect(firstRank?.querySelectorAll(".num").map((n) => n.textContent)).toEqual(["1", "20"]);
  });
});

describe("B6: Docked PlayerCard actions, stat bars & CSS tokens", () => {
  it("removes duplicate Policies/Messages buttons and gives only Wealth share the house-color bar class", () => {
    const agents = Array.from({ length: 4 }, (_, i) => makeAgent(i));
    const frame = makeFrame(43, agents);
    const card = cardsFor(frame, false)[0]!;

    act(() => {
      render(
        <PlayerCard
          card={card}
          actions={{
            following: false,
            onFollow: () => {},
            onStep: () => {},
            onFolio: () => {},
          }}
        />,
        root as unknown as HTMLElement,
      );
    });

    const actionLabels = root.querySelectorAll(".player-actions button").map((b) => b.textContent);
    expect(actionLabels).toEqual(["Follow in 3D", "Full folio"]);

    const bars = root.querySelectorAll(".player-stats i");
    expect(bars).toHaveLength(4);
    expect(bars[0]!.className).toBe("is-wealth");
    expect(bars[1]!.className).toBe("");
    expect(bars[2]!.className).toBe("");
    expect(bars[3]!.className).toBe("");
  });

  it("enforces Dawn Override palette, :focus-visible ring, 2x2 docked causal chain, and zero forbidden terms", async () => {
    const cardsCssRaw = await readLocalText("./cards.css");
    const drawerCssRaw = await readLocalText("./deck-filters/deck-comparison-drawer.css");
    const combinedCss = `${cardsCssRaw}\n${drawerCssRaw}`;
    expect(combinedCss).not.toMatch(/#e8846b/i);
    expect(combinedCss).not.toMatch(/\bdusk\b/i);
    expect(combinedCss).not.toMatch(/OpenERiDU|OpenEridu/);

    expect(cardsCssRaw).toContain(":focus-visible");
    expect(cardsCssRaw).toContain(".player-stats i { background: var(--ink); opacity: .6;");
    expect(cardsCssRaw).toContain(".player-stats i.is-wealth { background: var(--house); opacity: 1; }");
    expect(cardsCssRaw).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(cardsCssRaw).toContain(".obs-shell[data-screen] .ef-folio.rpg-card .wt-empty-compact");
    expect(cardsCssRaw).toContain("@media (max-height: 820px)");
    expect(cardsCssRaw).toContain("min-height: 44px;");
  });
});

describe("Wave 2 W2-B: Docked Behavioral Summary & solo N=1 accuracy", () => {
  it("generates dynamic 2-line behavioral summary from real awake/automated/asleep states, policies, and shipments", () => {
    const policies = [
      {
        id: "p1",
        seat: "seat-1",
        name: "ship_furniture",
        version: 1,
        orderIndex: 0,
        whenText: "furniture > 5",
        doText: "deliver 10 furniture to castle",
        elseText: "",
        paused: false,
        firedToday: 2,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "applied" as const,
        inwardSignals: [],
        outwardBroadcasts: [],
        actions: [{ verb: "deliver", targetSeat: "castle", good: "furniture", qty: 10, summary: "deliver", executedToday: true }],
      },
      {
        id: "p2",
        seat: "seat-1",
        name: "sell_wine",
        version: 1,
        orderIndex: 1,
        whenText: "wine > 5",
        doText: "sell 8 wine at harbor",
        elseText: "",
        paused: false,
        firedToday: 1,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "applied" as const,
        inwardSignals: [],
        outwardBroadcasts: [],
        actions: [{ verb: "sell", targetSeat: "harbor", good: "wine", qty: 8, summary: "sell", executedToday: true }],
      },
      {
        id: "p3",
        seat: "seat-1",
        name: "idle_rule",
        version: 1,
        orderIndex: 2,
        whenText: "stone > 100",
        doText: "list stone",
        elseText: "",
        paused: false,
        firedToday: 0,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "idle" as const,
        inwardSignals: [],
        outwardBroadcasts: [],
        actions: [],
      },
    ];

    const autoAgent = makeAgent(0, {
      awake: false,
      firingsToday: 3,
      policyFiredTodayCount: 3,
      policyCount: 3,
      policies,
    });
    const peerAgent = makeAgent(1);
    const frame: ResearchDayFrame = {
      ...makeFrame(43, [autoAgent, peerAgent]),
      carts: [
        { id: "c1", fromSeat: "seat-1", toSeat: "castle", toKind: "castle", good: "furniture", qty: 40, by: "policy", label: "40 furniture to Citadel" },
        { id: "c2", fromSeat: "seat-1", toSeat: "harbor", toKind: "harbor", good: "wine", qty: 24, by: "policy", label: "24 wine to Harbor" },
      ],
    };

    const autoCard = cardsFor(frame, false)[0]!;
    const autoSummary = buildBehavioralSummary(autoCard);
    expect(autoSummary.status).toContain("is operating autonomously.");
    expect(autoSummary.executedPolicies).toBe(2);
    expect(autoSummary.totalPolicies).toBe(3);
    expect(autoSummary.highlights).toEqual(["furniture deliveries to Citadel", "wine sales at Harbor"]);
    expect(autoSummary.line1).toContain("2 of 3 policies executed today (furniture deliveries to Citadel, wine sales at Harbor).");
    expect(autoSummary.line2).toMatch(/^Workforce .+ · Automation \d+%$/);

    // Awake agent phrasing
    const awakeFrame = makeFrame(43, [makeAgent(0, { awake: true, policies: [], policyCount: 0, firingsToday: 0 }), peerAgent]);
    const awakeSummary = buildBehavioralSummary(cardsFor(awakeFrame, false)[0]!);
    expect(awakeSummary.status).toContain("is awake and active.");
    expect(awakeSummary.line1).toContain("No policies configured yet.");

    // Asleep agent with 0 firings
    const asleepFrame = makeFrame(43, [makeAgent(0, { awake: false, policies: [policies[2]!], policyCount: 1, firingsToday: 0, policyFiredTodayCount: 0 }), peerAgent]);
    const asleepSummary = buildBehavioralSummary(cardsFor(asleepFrame, false)[0]!);
    expect(asleepSummary.status).toContain("is asleep with no policy activity.");
    expect(asleepSummary.line1).toContain("0 of 1 policy executed today.");
  });

  it("renders Behavioral Summary only on docked PlayerCard (above district plan & stat bars) and enforces solo N=1 cross-agent=false", () => {
    const soloPolicy = {
      id: "solo-p1",
      seat: "seat-1",
      name: "self_and_citadel",
      version: 1,
      orderIndex: 0,
      whenText: "true",
      doText: "deliver furniture",
      elseText: "",
      paused: false,
      firedToday: 1,
      refusedToday: 0,
      loopPassesToday: 0,
      outcomeToday: "applied" as const,
      inwardSignals: [{ ownerSeat: "seat-1", signalName: "ready", mode: "sig" as const, valueText: "on" }],
      outwardBroadcasts: [{ kind: "tell" as const, name: "note", targetSeats: ["seat-1"], summary: "self note" }],
      actions: [
        { verb: "give", targetSeat: "seat-1", good: "bread", qty: 2, summary: "self give", executedToday: true },
        { verb: "deliver", targetSeat: "castle", good: "furniture", qty: 6, summary: "deliver", executedToday: true },
      ],
    };
    const soloAgent = makeAgent(0, {
      awake: false,
      firingsToday: 1,
      policyFiredTodayCount: 1,
      policyCount: 1,
      policies: [soloPolicy],
    });
    const soloFrame = makeFrame(12, [soloAgent]);
    expect(crossesHouses(soloPolicy, soloFrame)).toBe(false);

    const card = cardsFor(soloFrame, false)[0]!;
    const soloSummary = buildBehavioralSummary(card);
    expect(soloSummary.line1).not.toMatch(/transfer|peer/i);
    expect(soloSummary.highlights).toEqual(["furniture deliveries to Citadel"]);

    // Docked card renders .player-narrative BEFORE .district-plan and .player-stats
    act(() => {
      render(
        <PlayerCard
          card={card}
          actions={{ following: false, onFollow: () => {}, onStep: () => {}, onFolio: () => {} }}
        />,
        root as unknown as HTMLElement,
      );
    });
    const dockedRoot = root.querySelector(".player-card")!;
    const childClasses = dockedRoot.childNodes.map((n) => (n as FakeElement).className);
    const narIdx = childClasses.indexOf("player-narrative");
    const planIdx = childClasses.indexOf("district-plan");
    const statsIdx = childClasses.indexOf("player-stats");
    expect(narIdx).toBeGreaterThan(-1);
    expect(narIdx).toBeLessThan(planIdx);
    expect(planIdx).toBeLessThan(statsIdx);

    // Compact roster card (no actions) omits .player-narrative
    act(() => {
      render(<PlayerCard card={card} />, root as unknown as HTMLElement);
    });
    expect(root.querySelector(".player-narrative")).toBeNull();
  });
});
