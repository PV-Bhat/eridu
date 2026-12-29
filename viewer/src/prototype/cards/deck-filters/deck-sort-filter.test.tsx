import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOOD_ORDER } from "../../assets/icons";
import type {
  AgentBoardPost,
  AgentChatMessage,
  AgentDistrictData,
  BuildingRole,
  CartTrip,
  PolicyRecord,
  ResearchDayFrame,
  RoleAggregate,
  SignalEdge,
} from "../../types";
import { cardsFor } from "../card-model";
import { DeckComparisonDrawer } from "./deck-comparison-drawer";
import drawerCssRaw from "./deck-comparison-drawer.css?raw";
import drawerTsxRaw from "./deck-comparison-drawer.tsx?raw";
import sortFilterTsRaw from "./deck-sort-filter.ts?raw";
import {
  BEHAVIORAL_ARCHETYPE_ORDER,
  BEHAVIORAL_ARCHETYPES,
  buildAgentCardModels,
  clampComparisonSeats,
  computeAgentDeltaMatrix,
  computeArchetypeCounts,
  computeSleepHistoryFromFrames,
  computeStateCounts,
  enrichAstraCards,
  filterAgentCards,
  filterAndSortAgentCards,
  formatSignedDelta,
  formatStatValue,
  sortAgentCards,
  toggleComparisonSeat,
  type AgentSnapshotOverrides,
  type BehavioralArchetypeId,
} from "./deck-sort-filter";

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

class FakeStyle {
  [key: string]: unknown;
  setProperty(k: string, v: string): void {
    this[k] = v;
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  attrs = new Map<string, string>();
  style = new FakeStyle();
  value = "";
  disabled = false;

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
      if (set) for (const fn of [...set]) fn.call(fakeWin, ev);
      return !ev.defaultPrevented;
    },
  };

  (globalThis as Record<string, unknown>).document = fakeDoc;
  (globalThis as Record<string, unknown>).window = fakeWin;

  return {
    root: new FakeElement("div"),
    window: fakeWin,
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
// Realistic Fixture Builders (6 Canonical Archetype Personas)
// ---------------------------------------------------------------------------

function makeRoles(
  counts: Partial<Record<BuildingRole, { count: number; maxLevel?: number }>>,
): Record<BuildingRole, RoleAggregate> {
  const allRoles: BuildingRole[] = [
    "house",
    "great house",
    "farm",
    "flax field",
    "clay pit",
    "woodlot",
    "bakery",
    "weavery",
    "kiln",
    "joinery",
    "winery",
    "guild hall",
  ];
  const out = {} as Record<BuildingRole, RoleAggregate>;
  for (const role of allRoles) {
    const spec = counts[role];
    const count = spec?.count ?? 0;
    out[role] = {
      role,
      count,
      maxLevel: spec?.maxLevel ?? (count > 0 ? 1 : 0),
      working: count,
      starved: 0,
      idle: 0,
      pending: 0,
    };
  }
  return out;
}

function makePolicy(
  seat: string,
  id: string,
  opts: Partial<PolicyRecord> = {},
): PolicyRecord {
  return {
    id,
    seat,
    name: opts.name ?? `Policy ${id}`,
    version: 1,
    orderIndex: opts.orderIndex ?? 0,
    whenText: opts.whenText ?? "always",
    doText: opts.doText ?? "build",
    elseText: "",
    paused: opts.paused ?? false,
    firedToday: opts.firedToday ?? 1,
    refusedToday: 0,
    loopPassesToday: 0,
    outcomeToday: "applied",
    inwardSignals: opts.inwardSignals ?? [],
    outwardBroadcasts: opts.outwardBroadcasts ?? [],
    actions: opts.actions ?? [],
  };
}

function makeAgent(
  seat: string,
  index: number,
  partial: Partial<AgentDistrictData> & {
    roleSpecs?: Partial<Record<BuildingRole, { count: number; maxLevel?: number }>>;
  } = {},
): AgentDistrictData {
  const roles = makeRoles(partial.roleSpecs ?? { house: { count: 4, maxLevel: 2 } });
  const totalBuildings =
    partial.totalBuildings ??
    Object.values(roles).reduce((sum, r) => sum + r.count, 0);
  return {
    seat,
    displayName: partial.displayName ?? seat,
    index,
    q: index,
    r: 0,
    colorHex: 0x24476e,
    coin: partial.coin ?? 200,
    wealth: partial.wealth ?? 10_000,
    workers: partial.workers ?? 40,
    stock: partial.stock ?? {
      grain: 60,
      bread: 40,
      flax: 20,
      cloth: 20,
      timber: 40,
      furniture: 10,
      clay: 20,
      bricks: 20,
      wine: 10,
    },
    awake: partial.awake ?? true,
    effort: "medium",
    computeSpentToday: partial.awake === false ? 0 : 12,
    computeBalance: 400,
    roles,
    totalBuildings,
    guildHallCount: partial.guildHallCount ?? roles["guild hall"].count,
    maxHouseLevel:
      partial.maxHouseLevel ??
      Math.max(roles.house.maxLevel, roles["great house"].maxLevel),
    signals: partial.signals ?? [],
    policies: partial.policies ?? [],
    policyCount: partial.policyCount ?? (partial.policies?.length ?? 0),
    firingsToday: partial.firingsToday ?? 0,
    refusalsToday: partial.refusalsToday ?? 0,
    loopPassesToday: 0,
    libraryImports: 0,
    specialization: partial.specialization ?? "Mixed household",
    boardPost: partial.boardPost ?? null,
    recentActions: partial.recentActions ?? [],
    homeBuildingKind: partial.homeBuildingKind ?? "house",
    homeBuildingName: partial.homeBuildingName ?? "District Hall",
    policyFiredTodayCount: partial.policyFiredTodayCount,
    listedGoods: partial.listedGoods,
    shortageGoods: partial.shortageGoods,
  };
}

function buildSixArchetypeFrame(day = 65): {
  frame: ResearchDayFrame;
  overridesBySeat: Map<string, AgentSnapshotOverrides>;
} {
  // 1. Agent-1: Silent Automator (sleeping, high policy firings, 92% historical sleep, silent)
  const silent = makeAgent("Agent-1", 0, {
    wealth: 142_000,
    workers: 180,
    awake: false,
    coin: 400,
    roleSpecs: {
      house: { count: 14, maxLevel: 2 },
      farm: { count: 8, maxLevel: 2 },
      bakery: { count: 8, maxLevel: 2 },
      weavery: { count: 6, maxLevel: 2 },
    },
    stock: {
      grain: 320,
      bread: 260,
      flax: 140,
      cloth: 160,
      timber: 90,
      furniture: 40,
      clay: 80,
      bricks: 110,
      wine: 50,
    },
    policies: Array.from({ length: 12 }, (_, i) =>
      makePolicy("Agent-1", `p${i + 1}`, {
        firedToday: i < 8 ? 3 : 1,
        paused: i === 11,
      }),
    ),
    policyCount: 12,
    firingsToday: 28,
    policyFiredTodayCount: 28,
    specialization: "Grain and bakery",
  });

  // 2. Agent-2: Timber Baron (woodlots + joineries + timber/furniture dominance)
  const timber = makeAgent("Agent-2", 1, {
    wealth: 118_500,
    workers: 135,
    awake: true,
    coin: 350,
    roleSpecs: {
      house: { count: 8, maxLevel: 2 },
      woodlot: { count: 18, maxLevel: 4 },
      joinery: { count: 14, maxLevel: 3 },
      farm: { count: 2, maxLevel: 1 },
    },
    stock: {
      grain: 40,
      bread: 20,
      flax: 0,
      cloth: 10,
      timber: 1850,
      furniture: 640,
      clay: 15,
      bricks: 20,
      wine: 0,
    },
    listedGoods: { timber: 500, furniture: 180 },
    shortageGoods: ["flax"],
    policies: [
      makePolicy("Agent-2", "p1", { name: "Cut timber", firedToday: 4 }),
      makePolicy("Agent-2", "p2", { name: "Craft furniture", firedToday: 3 }),
    ],
    firingsToday: 7,
    specialization: "Timber and joinery",
  });

  // 3. Agent-3: Harbor Merchant (harbor sales, surplus listings, high coin)
  const merchant = makeAgent("Agent-3", 2, {
    wealth: 164_000,
    workers: 120,
    awake: true,
    coin: 4_800,
    roleSpecs: {
      house: { count: 10, maxLevel: 2 },
      winery: { count: 6, maxLevel: 2 },
      weavery: { count: 6, maxLevel: 2 },
      bakery: { count: 4, maxLevel: 2 },
    },
    stock: {
      grain: 110,
      bread: 90,
      flax: 80,
      cloth: 420,
      timber: 50,
      furniture: 60,
      clay: 40,
      bricks: 50,
      wine: 510,
    },
    listedGoods: { wine: 300, cloth: 220, bread: 60 },
    policies: [
      makePolicy("Agent-3", "p1", {
        name: "Sell wine at harbor",
        firedToday: 6,
        actions: [{ verb: "sell", targetSeat: "harbor", good: "wine", qty: 180, summary: "Sell wine to harbor", executedToday: true }],
      }),
      makePolicy("Agent-3", "p2", {
        name: "List surplus cloth",
        firedToday: 4,
        actions: [{ verb: "list", good: "cloth", qty: 220, summary: "List cloth surplus", executedToday: true }],
      }),
    ],
    firingsToday: 10,
    specialization: "Maritime trade",
  });

  // 4. Agent-4: Broadcast Coordinator (broadcasts, active board post, signal subscribers)
  const boardPost: AgentBoardPost = {
    seat: "Agent-4",
    displayName: "Agent-4",
    version: 5,
    text: "Timber and brick schedule open for Day 65 deliveries.",
    readers: ["Agent-1", "Agent-2", "Agent-3", "Agent-5", "Agent-6"],
    updatedToday: true,
    day,
  };
  const coordinator = makeAgent("Agent-4", 3, {
    wealth: 89_000,
    workers: 95,
    awake: true,
    coin: 520,
    roleSpecs: {
      house: { count: 8, maxLevel: 2 },
      farm: { count: 5, maxLevel: 2 },
      "flax field": { count: 5, maxLevel: 2 },
      bakery: { count: 4, maxLevel: 2 },
    },
    stock: {
      grain: 190,
      bread: 150,
      flax: 160,
      cloth: 120,
      timber: 70,
      furniture: 40,
      clay: 60,
      bricks: 80,
      wine: 30,
    },
    signals: [
      {
        id: "sig-1",
        seat: "Agent-4",
        name: "need_bricks",
        kind: "computed",
        valueText: "true",
        on: true,
        rose: true,
        broken: false,
        readers: ["Agent-1", "Agent-2", "Agent-3", "Agent-5"],
      },
    ],
    policies: [
      makePolicy("Agent-4", "p1", {
        name: "Broadcast daily balance",
        firedToday: 2,
        outwardBroadcasts: [
          {
            kind: "broadcast",
            name: "daily_balance",
            targetSeats: ["Agent-1", "Agent-2", "Agent-3", "Agent-5", "Agent-6"],
            summary: "Broadcast balance",
          },
        ],
        actions: [{ verb: "give", targetSeat: "Agent-5", good: "bread", qty: 30, summary: "Supply Agent-5", executedToday: true }],
      }),
      makePolicy("Agent-4", "p2", {
        name: "Relay flax",
        firedToday: 2,
        actions: [{ verb: "give", targetSeat: "Agent-3", good: "flax", qty: 40, summary: "Supply Agent-3", executedToday: true }],
      }),
    ],
    boardPost,
    firingsToday: 4,
    specialization: "Civic coordination",
  });

  // 5. Agent-5: Citadel Architect (guild halls, great houses, L5 civic tier, Citadel deliveries)
  const architect = makeAgent("Agent-5", 4, {
    wealth: 215_000,
    workers: 210,
    awake: true,
    coin: 950,
    roleSpecs: {
      house: { count: 16, maxLevel: 5 },
      "great house": { count: 3, maxLevel: 5 },
      "guild hall": { count: 3, maxLevel: 4 },
      "clay pit": { count: 14, maxLevel: 3 },
      kiln: { count: 16, maxLevel: 3 },
    },
    guildHallCount: 3,
    maxHouseLevel: 5,
    homeBuildingKind: "citadel",
    homeBuildingName: "Grand Citadel Guild",
    stock: {
      grain: 90,
      bread: 80,
      flax: 30,
      cloth: 50,
      timber: 220,
      furniture: 90,
      clay: 410,
      bricks: 1240,
      wine: 40,
    },
    shortageGoods: ["wine"],
    policies: [
      makePolicy("Agent-5", "p1", {
        name: "Deliver bricks to citadel",
        firedToday: 5,
        actions: [{ verb: "deliver", targetSeat: "castle", good: "bricks", qty: 300, summary: "Deliver to castle", executedToday: true }],
      }),
    ],
    firingsToday: 5,
    specialization: "Kiln and bricks",
  });

  // 6. Agent-6: Balanced Steward (diversified across chains, awake, no extreme single specialty)
  const steward = makeAgent("Agent-6", 5, {
    wealth: 62_000,
    workers: 72,
    awake: true,
    coin: 180,
    roleSpecs: {
      house: { count: 6, maxLevel: 2 },
      farm: { count: 3, maxLevel: 1 },
      bakery: { count: 2, maxLevel: 1 },
      "flax field": { count: 2, maxLevel: 1 },
      weavery: { count: 2, maxLevel: 1 },
      "clay pit": { count: 2, maxLevel: 1 },
      kiln: { count: 2, maxLevel: 1 },
      woodlot: { count: 2, maxLevel: 1 },
    },
    stock: {
      grain: 120,
      bread: 115,
      flax: 105,
      cloth: 110,
      timber: 100,
      furniture: 95,
      clay: 110,
      bricks: 105,
      wine: 90,
    },
    policies: [makePolicy("Agent-6", "p1", { name: "Bake bread", firedToday: 1 })],
    firingsToday: 1,
    specialization: "Mixed household",
  });

  const carts: CartTrip[] = [
    {
      id: "c1",
      fromSeat: "Agent-3",
      toSeat: "harbor",
      toKind: "harbor",
      good: "wine",
      qty: 280,
      by: "policy",
      label: "Wine to harbor",
    },
    {
      id: "c2",
      fromSeat: "Agent-3",
      toSeat: "harbor",
      toKind: "harbor",
      good: "cloth",
      qty: 160,
      by: "policy",
      label: "Cloth to harbor",
    },
    {
      id: "c3",
      fromSeat: "Agent-2",
      toSeat: "Agent-5",
      toKind: "agent",
      good: "timber",
      qty: 240,
      by: "policy",
      label: "Timber to Agent-5",
    },
    {
      id: "c4",
      fromSeat: "Agent-5",
      toSeat: "castle",
      toKind: "castle",
      good: "bricks",
      qty: 340,
      by: "policy",
      label: "Bricks to castle",
    },
    {
      id: "c5",
      fromSeat: "Agent-4",
      toSeat: "Agent-3",
      toKind: "agent",
      good: "flax",
      qty: 90,
      by: "policy",
      label: "Flax to Agent-3",
    },
    {
      id: "c6",
      fromSeat: "Agent-1",
      toSeat: "Agent-6",
      toKind: "agent",
      good: "bread",
      qty: 75,
      by: "policy",
      label: "Bread to Agent-6",
    },
  ];

  const signalEdges: SignalEdge[] = [
    { fromSeat: "Agent-4", toSeat: "Agent-1", signals: ["need_bricks"], activeToday: true, broken: false },
    { fromSeat: "Agent-4", toSeat: "Agent-2", signals: ["need_bricks"], activeToday: true, broken: false },
    { fromSeat: "Agent-4", toSeat: "Agent-3", signals: ["need_bricks"], activeToday: true, broken: false },
    { fromSeat: "Agent-4", toSeat: "Agent-5", signals: ["need_bricks"], activeToday: true, broken: false },
  ];

  const messages: AgentChatMessage[] = [
    {
      id: "m1",
      day,
      from: "Agent-4",
      to: ["Agent-1", "Agent-2", "Agent-3", "Agent-5", "Agent-6"],
      broadcast: true,
      text: "Coordinating Day 65 monument supply.",
      byPolicy: false,
      delivery: {},
    },
    {
      id: "m2",
      day,
      from: "Agent-4",
      to: ["Agent-1", "Agent-2", "Agent-3", "Agent-5", "Agent-6"],
      broadcast: true,
      text: "Harbor trader opens tomorrow morning.",
      byPolicy: false,
      delivery: {},
    },
    {
      id: "m3",
      day,
      from: "Agent-4",
      to: ["Agent-5"],
      broadcast: false,
      text: "Bricks arriving from kiln row.",
      byPolicy: false,
      delivery: {},
    },
  ];

  const agents = [silent, timber, merchant, coordinator, architect, steward];
  const frame: ResearchDayFrame = {
    sourceId: "synthetic:deck-compare-test",
    runName: "deck-compare-test",
    isSynthetic: true,
    day,
    totalDays: 100,
    agentCount: agents.length,
    score: agents.reduce((s, a) => s + a.wealth, 0),
    totalBuildings: agents.reduce((s, a) => s + a.totalBuildings, 0),
    awakeCount: agents.filter((a) => a.awake).length,
    asleepCount: agents.filter((a) => !a.awake).length,
    totalPolicies: agents.reduce((s, a) => s + a.policyCount, 0),
    totalFiringsToday: agents.reduce((s, a) => s + a.firingsToday, 0),
    totalRefusalsToday: 0,
    totalLoopPassesToday: 0,
    castle: {
      level: 3,
      monumentsBuilt: ["Market", "Temple"],
      monumentsInProgress: ["Town Hall"],
      openOrders: 2,
      openTraders: 1,
    },
    agents,
    signalEdges,
    carts,
    messages,
    boardPosts: [boardPost],
  };

  const overridesBySeat = new Map<string, AgentSnapshotOverrides>([
    ["Agent-1", { sleepPct: 92 }],
    ["Agent-2", { sleepPct: 24 }],
    ["Agent-3", { sleepPct: 36 }],
    ["Agent-4", { sleepPct: 12 }],
    ["Agent-5", { sleepPct: 42 }],
    ["Agent-6", { sleepPct: 18 }],
  ]);

  return { frame, overridesBySeat };
}

// ---------------------------------------------------------------------------
// 1. Pure Archetype Classification, Sorting, Filtering & Delta Matrix Tests
// ---------------------------------------------------------------------------

describe("deck-sort-filter behavioral archetype classifier & model builder", () => {
  it("classifies all 6 canonical behavioral archetypes deterministically with grounded evidence", () => {
    const { frame, overridesBySeat } = buildSixArchetypeFrame();
    const models = buildAgentCardModels(frame, { overridesBySeat });
    const bySeat = new Map(models.map((m) => [m.seat, m]));

    expect(models).toHaveLength(6);
    expect(bySeat.get("Agent-1")?.archetype.id).toBe("silent_automator");
    expect(bySeat.get("Agent-1")?.archetype.label).toBe("Silent Automator");

    expect(bySeat.get("Agent-2")?.archetype.id).toBe("timber_baron");
    expect(bySeat.get("Agent-2")?.archetype.label).toBe("Timber Baron");

    expect(bySeat.get("Agent-3")?.archetype.id).toBe("harbor_merchant");
    expect(bySeat.get("Agent-3")?.archetype.label).toBe("Harbor Merchant");

    expect(bySeat.get("Agent-4")?.archetype.id).toBe("broadcast_coordinator");
    expect(bySeat.get("Agent-4")?.archetype.label).toBe("Broadcast Coordinator");

    expect(bySeat.get("Agent-5")?.archetype.id).toBe("citadel_architect");
    expect(bySeat.get("Agent-5")?.archetype.label).toBe("Citadel Architect");

    expect(bySeat.get("Agent-6")?.archetype.id).toBe("balanced_steward");
    expect(bySeat.get("Agent-6")?.archetype.label).toBe("Balanced Steward");

    // Every archetype has evidence and all 6 taxonomy entries are represented once
    const counts = computeArchetypeCounts(models);
    for (const id of BEHAVIORAL_ARCHETYPE_ORDER) {
      expect(counts[id]).toBe(1);
      expect(BEHAVIORAL_ARCHETYPES[id].label.length).toBeGreaterThan(0);
    }
    for (const model of models) {
      expect(model.archetype.evidence.length).toBeGreaterThanOrEqual(1);
      expect(model.stockProfile.items).toHaveLength(10);
      expect(model.stockProfile.items.map((i) => i.good)).toEqual([...GOOD_ORDER]);
    }
  });

  it("interoperates cleanly with Astra cardsFor() via enrichAstraCards and tracks Act II + multi-day sleep history", () => {
    const { frame } = buildSixArchetypeFrame(65);
    const frame2: ResearchDayFrame = {
      ...frame,
      day: 66,
      agents: frame.agents.map((a) => ({ ...a, awake: a.seat === "Agent-4" })),
    };

    const sleepHistory = computeSleepHistoryFromFrames([frame, frame2]);
    expect(sleepHistory.get("Agent-1")).toEqual({ asleepDays: 2, observedDays: 2 });
    expect(sleepHistory.get("Agent-4")).toEqual({ asleepDays: 0, observedDays: 2 });
    expect(sleepHistory.get("Agent-2")).toEqual({ asleepDays: 1, observedDays: 2 });

    const astraCards = cardsFor(frame, false);
    const enriched = enrichAstraCards(astraCards, { sleepHistoryBySeat: sleepHistory });
    expect(enriched.map((m) => m.seat)).toEqual(astraCards.map((c) => c.agent.seat));
    expect(enriched.find((m) => m.seat === "Agent-1")?.metrics.sleepPct).toBe(100);
    expect(enriched.find((m) => m.seat === "Agent-2")?.metrics.sleepPct).toBe(50);
    expect(enriched.find((m) => m.seat === "Agent-4")?.metrics.sleepPct).toBe(0);

    // Act II: every agent is marked removed with 100% sleepPct
    const act2Models = buildAgentCardModels(frame, { act2: true });
    expect(act2Models.every((m) => m.state === "removed")).toBe(true);
    expect(act2Models.every((m) => m.metrics.sleepPct === 100)).toBe(true);
    expect(computeStateCounts(act2Models).removed).toBe(6);
  });

  it("sorts deterministically across all sort keys and directions", () => {
    const { frame, overridesBySeat } = buildSixArchetypeFrame();
    const models = buildAgentCardModels(frame, { overridesBySeat });

    // Wealth descending: Agent-5 (215k) > Agent-3 (164k) > Agent-1 (142k) > Agent-2 (118.5k) > Agent-4 (89k) > Agent-6 (62k)
    expect(sortAgentCards(models, "wealth", "desc").map((m) => m.seat)).toEqual([
      "Agent-5",
      "Agent-3",
      "Agent-1",
      "Agent-2",
      "Agent-4",
      "Agent-6",
    ]);
    expect(sortAgentCards(models, "rank", "asc").map((m) => m.seat)).toEqual([
      "Agent-5",
      "Agent-3",
      "Agent-1",
      "Agent-2",
      "Agent-4",
      "Agent-6",
    ]);

    // Active policies descending: Agent-1 has 11 active (1 of 12 paused)
    expect(sortAgentCards(models, "activePolicies", "desc")[0]?.seat).toBe("Agent-1");
    expect(sortAgentCards(models, "activePolicies", "desc")[0]?.metrics.activePolicies).toBe(11);

    // Sleep % descending: Agent-1 (92%) first, Agent-4 (12%) last
    const bySleep = sortAgentCards(models, "sleepPct", "desc");
    expect(bySleep[0]?.seat).toBe("Agent-1");
    expect(bySleep[bySleep.length - 1]?.seat).toBe("Agent-4");

    // Trade net flow: Agent-3 (+350 = 440 out - 90 in) highest exporter, Agent-6 (-75 = 0 out - 75 in) net importer
    const byTrade = sortAgentCards(models, "tradeNetFlow", "desc");
    expect(byTrade[0]?.seat).toBe("Agent-3");
    expect(byTrade[0]?.metrics.tradeNetFlow).toBe(350);
    expect(byTrade[byTrade.length - 1]?.seat).toBe("Agent-6");
    expect(byTrade[byTrade.length - 1]?.metrics.tradeNetFlow).toBe(-75);

    // Stock specialization descending vs Balanced Steward lowest concentration
    const bySpec = sortAgentCards(models, "specialization", "desc");
    expect(bySpec[bySpec.length - 1]?.seat).toBe("Agent-6");

    // Buildings descending: Agent-5 (52 buildings) first
    expect(sortAgentCards(models, "buildings", "desc")[0]?.seat).toBe("Agent-5");

    // Name ascending alphabetical by nickname
    const byName = sortAgentCards(models, "name", "asc");
    const nicknames = byName.map((m) => m.identity.nickname);
    expect(nicknames).toEqual([...nicknames].sort((a, b) => a.localeCompare(b, "en-US")));
  });

  it("filters accurately by archetype, state, search query, dominant good, trade direction, surplus & shortage", () => {
    const { frame, overridesBySeat } = buildSixArchetypeFrame();
    const models = buildAgentCardModels(frame, { overridesBySeat });

    expect(filterAgentCards(models, { archetype: "timber_baron" }).map((m) => m.seat)).toEqual(["Agent-2"]);
    expect(
      filterAgentCards(models, { archetypes: ["harbor_merchant", "citadel_architect"] }).map((m) => m.seat),
    ).toEqual(["Agent-5", "Agent-3"]);

    expect(filterAgentCards(models, { state: "automated" }).map((m) => m.seat)).toEqual(["Agent-1"]);
    expect(filterAgentCards(models, { dominantGood: "timber" }).map((m) => m.seat)).toEqual(["Agent-2"]);
    expect(filterAgentCards(models, { dominantGood: "bricks" }).map((m) => m.seat)).toEqual(["Agent-5"]);

    expect(filterAgentCards(models, { tradeDirection: "net_importer" }).map((m) => m.seat)).toEqual(["Agent-6"]);
    expect(filterAgentCards(models, { onlyShortages: true }).map((m) => m.seat)).toEqual(["Agent-5", "Agent-2"]);
    expect(filterAgentCards(models, { onlySurplus: true }).map((m) => m.seat)).toEqual(["Agent-3", "Agent-2"]);

    // Combined query + numeric threshold + sort
    const combined = filterAndSortAgentCards(models, {
      filter: { minWealth: 100_000, minSleepPct: 20, query: "baron" },
      sortBy: "wealth",
      sortDir: "desc",
    });
    expect(combined.map((m) => m.seat)).toEqual(["Agent-2"]);
  });
});

describe("deck-sort-filter multi-agent stat delta matrix & tray helpers", () => {
  it("computes exact 2-agent and 3-agent stat deltas, 10-good diffs, and pairwise deltas", () => {
    const { frame, overridesBySeat } = buildSixArchetypeFrame();
    const models = buildAgentCardModels(frame, { overridesBySeat });
    const bySeat = new Map(models.map((m) => [m.seat, m]));

    const trio = [bySeat.get("Agent-1")!, bySeat.get("Agent-2")!, bySeat.get("Agent-3")!];
    const matrix = computeAgentDeltaMatrix(trio);

    expect(matrix.canCompare).toBe(true);
    expect(matrix.baselineSeat).toBe("Agent-1");
    expect(matrix.sharedArchetype).toBe(false);
    expect(matrix.stats.map((s) => s.key)).toEqual([
      "wealth",
      "buildings",
      "activePolicies",
      "sleepPct",
      "tradeNetFlow",
      "stockSpecialization",
    ]);

    // Wealth row: Agent-1 (142k baseline), Agent-2 (118.5k -> -23.5k), Agent-3 (164k -> +22k, leader)
    const wealthRow = matrix.byMetric.wealth;
    expect(wealthRow.leaderSeats).toEqual(["Agent-3"]);
    expect(wealthRow.trailerSeats).toEqual(["Agent-2"]);
    expect(wealthRow.spread).toBe(45_500);
    expect(wealthRow.cells[0]?.isBaseline).toBe(true);
    expect(wealthRow.cells[1]?.deltaFromBaseline).toBe(-23_500);
    expect(wealthRow.cells[2]?.deltaFromBaseline).toBe(22_000);
    expect(wealthRow.cells[2]?.isLeader).toBe(true);

    // Active policies row: Agent-1 (11) vs Agent-2 (2) vs Agent-3 (2)
    expect(matrix.byMetric.activePolicies.leaderSeats).toEqual(["Agent-1"]);
    expect(matrix.byMetric.activePolicies.cells[1]?.deltaFromBaseline).toBe(-9);

    // Sleep % row: Agent-1 (92%) vs Agent-2 (24% -> -68) vs Agent-3 (36% -> -56)
    expect(matrix.byMetric.sleepPct.cells[1]?.deltaFromBaseline).toBe(-68);
    expect(matrix.byMetric.sleepPct.cells[2]?.deltaFromBaseline).toBe(-56);

    // Trade net flow: Agent-1 (+75), Agent-2 (+240), Agent-3 (+350)
    expect(matrix.byMetric.tradeNetFlow.leaderSeats).toEqual(["Agent-3"]);
    expect(matrix.byMetric.tradeNetFlow.cells[0]?.value).toBe(75);
    expect(matrix.byMetric.tradeNetFlow.cells[1]?.deltaFromBaseline).toBe(165);
    expect(matrix.byMetric.tradeNetFlow.cells[2]?.deltaFromBaseline).toBe(275);

    // 10-good stock diff matrix in exact GOOD_ORDER
    expect(matrix.goodsDiff).toHaveLength(10);
    expect(matrix.goodsDiff.map((g) => g.good)).toEqual([...GOOD_ORDER]);
    const timberDiff = matrix.goodsDiff.find((g) => g.good === "timber")!;
    expect(timberDiff.maxQty).toBe(1850);
    expect(timberDiff.leaderSeats).toEqual(["Agent-2"]);
    expect(timberDiff.entries[1]?.barRatio).toBe(1);
    expect(timberDiff.entries[1]?.listed).toBe(500);
    expect(timberDiff.entries[1]?.deltaFromBaseline).toBe(1760);

    const flaxDiff = matrix.goodsDiff.find((g) => g.good === "flax")!;
    expect(flaxDiff.entries[1]?.shortage).toBe(true);

    // 3 agents produce 3 pairwise deltas: (1->2), (1->3), (2->3)
    expect(matrix.pairwiseDeltas).toHaveLength(3);
    expect(matrix.pairwiseDeltas[2]?.fromSeat).toBe("Agent-2");
    expect(matrix.pairwiseDeltas[2]?.toSeat).toBe("Agent-3");
    expect(matrix.pairwiseDeltas[2]?.wealthDelta).toBe(45_500);

    // Switching baseline seat to Agent-3 recomputes deltas relative to Agent-3
    const rebased = computeAgentDeltaMatrix(trio, "Agent-3");
    expect(rebased.baselineSeat).toBe("Agent-3");
    expect(rebased.byMetric.wealth.cells[2]?.isBaseline).toBe(true);
    expect(rebased.byMetric.wealth.cells[0]?.deltaFromBaseline).toBe(-22_000);
  });

  it("handles 0-agent, 1-agent, and seat tray clamping cleanly without NaN", () => {
    const { frame } = buildSixArchetypeFrame();
    const models = buildAgentCardModels(frame);

    const empty = computeAgentDeltaMatrix([]);
    expect(empty.canCompare).toBe(false);
    expect(empty.baselineSeat).toBeNull();
    expect(empty.goodsDiff).toHaveLength(10);

    const solo = computeAgentDeltaMatrix([models[0]!]);
    expect(solo.canCompare).toBe(false);
    expect(solo.baselineSeat).toBe(models[0]!.seat);
    expect(solo.pairwiseDeltas).toHaveLength(0);

    // Tray clamping & toggle helpers
    expect(clampComparisonSeats(["Agent-1", "Agent-1", "Agent-2", "Agent-3", "Agent-4"], 3)).toEqual([
      "Agent-1",
      "Agent-2",
      "Agent-3",
    ]);
    expect(toggleComparisonSeat(["Agent-1", "Agent-2"], "Agent-3", 3)).toEqual([
      "Agent-1",
      "Agent-2",
      "Agent-3",
    ]);
    expect(toggleComparisonSeat(["Agent-1", "Agent-2", "Agent-3"], "Agent-2", 3)).toEqual([
      "Agent-1",
      "Agent-3",
    ]);
    expect(toggleComparisonSeat(["Agent-1", "Agent-2", "Agent-3"], "Agent-4", 3)).toEqual([
      "Agent-2",
      "Agent-3",
      "Agent-4",
    ]);

    // Formatters
    expect(formatStatValue(1500, "wealth")).toBe("1.5k");
    expect(formatStatValue(-250, "signed_qty")).toBe("-250");
    expect(formatSignedDelta(12.5, "percent")).toBe("+12.5 pp");
    expect(formatSignedDelta(0, "count")).toBe("0");
  });
});

// ---------------------------------------------------------------------------
// 2. DeckComparisonDrawer Preact Component Interaction Tests
// ---------------------------------------------------------------------------

describe("DeckComparisonDrawer component rendering & interactions", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(async () => {
    render(null, dom.root as unknown as Element);
    await flush();
    dom.restore();
  });

  it("renders a 3-agent side-by-side comparison tray with archetype badges, 10-good diff bars, Focus agent & Clear tray", async () => {
    const { frame, overridesBySeat } = buildSixArchetypeFrame();
    const models = buildAgentCardModels(frame, { overridesBySeat });
    const onFocusAgent = vi.fn();
    const onClearTray = vi.fn();
    const onRemoveSeat = vi.fn();

    render(
      <DeckComparisonDrawer
        cards={models}
        selectedSeats={["Agent-1", "Agent-2", "Agent-3"]}
        onFocusAgent={onFocusAgent}
        onClearTray={onClearTray}
        onRemoveSeat={onRemoveSeat}
      />,
      dom.root as unknown as Element,
    );
    await flush();

    // 3-column grid with exact seat cards
    const colsWrap = dom.root.find((el) => el.className.includes("dcd-columns"))!;
    expect(colsWrap.className).toContain("dcd-columns--3");
    const agentCols = dom.root.findAll((el) => el.getAttribute("data-dcd-seat") !== null);
    expect(agentCols.map((el) => el.getAttribute("data-dcd-seat"))).toEqual([
      "Agent-1",
      "Agent-2",
      "Agent-3",
    ]);

    // Archetype badges rendered for each agent
    const badges = dom.root.findAll((el) => el.getAttribute("data-archetype-id") !== null);
    expect(badges.map((b) => b.getAttribute("data-archetype-id"))).toEqual([
      "silent_automator",
      "timber_baron",
      "harbor_merchant",
    ]);
    expect(badges.map((b) => b.textContent)).toEqual([
      "Silent Automator",
      "Timber Baron",
      "Harbor Merchant",
    ]);

    // All 6 stat delta rows and all 10 goods rendered (with <GoodIcon> SVG inside each)
    const statRows = dom.root.findAll((el) => el.getAttribute("data-dcd-metric") !== null);
    expect(statRows).toHaveLength(6);
    const goodRows = dom.root.findAll((el) => el.getAttribute("data-dcd-good") !== null);
    expect(goodRows.map((r) => r.getAttribute("data-dcd-good"))).toEqual([...GOOD_ORDER]);
    for (const row of goodRows) {
      expect(row.find((el) => el.tagName === "IMG" || el.tagName === "SVG")).not.toBeNull();
    }

    // Switching baseline to Agent-2 updates baseline badge & delta cells
    const setBase2 = dom.root.find((el) => el.getAttribute("data-dcd-set-baseline") === "Agent-2")!;
    setBase2.click();
    await flush();
    const activeBase = dom.root.find((el) => el.getAttribute("data-dcd-baseline") !== null)!;
    expect(activeBase.getAttribute("data-dcd-baseline")).toBe("Agent-2");
    const agent1WealthCell = dom.root.find((el) => el.getAttribute("data-dcd-cell") === "wealth:Agent-1")!;
    expect(agent1WealthCell.textContent).toContain("+23.5k");

    // 1-click "Focus agent" button calls onFocusAgent with exact seat
    const focusAgent2 = dom.root.find((el) => el.getAttribute("data-dcd-focus-seat") === "Agent-2")!;
    expect(focusAgent2.textContent).toBe("Focus agent");
    focusAgent2.click();
    expect(onFocusAgent).toHaveBeenCalledWith("Agent-2");

    // Remove single seat button works
    const removeAgent3 = dom.root.find((el) => el.getAttribute("data-dcd-remove-seat") === "Agent-3")!;
    removeAgent3.click();
    expect(onRemoveSeat).toHaveBeenCalledWith("Agent-3");

    // 1-click "Clear tray" calls onClearTray
    const clearBtn = dom.root.find((el) => el.getAttribute("data-dcd-action") === "clear-tray")!;
    expect(clearBtn.textContent).toBe("Clear tray");
    clearBtn.click();
    expect(onClearTray).toHaveBeenCalledTimes(1);
  });

  it("supports direct frame prop, non-zero goods filter toggle, empty state quick-add, and Escape dismissal", async () => {
    const { frame } = buildSixArchetypeFrame();
    // Zero out wine across first two seats to verify Non-zero only toggle
    const frameSparse: ResearchDayFrame = {
      ...frame,
      agents: frame.agents.map((a) =>
        a.seat === "Agent-1" || a.seat === "Agent-2"
          ? { ...a, stock: { ...a.stock, wine: 0, flax: 0 } }
          : a,
      ),
    };
    const onFocusAgent = vi.fn();
    const onClearTray = vi.fn();
    const onAddSeat = vi.fn();
    const onClose = vi.fn();

    render(
      <DeckComparisonDrawer
        frame={frameSparse}
        selectedSeats={["Agent-1", "Agent-2"]}
        onFocusAgent={onFocusAgent}
        onClearTray={onClearTray}
        onAddSeat={onAddSeat}
        onClose={onClose}
      />,
      dom.root as unknown as Element,
    );
    await flush();

    expect(dom.root.findAll((el) => el.getAttribute("data-dcd-good") !== null)).toHaveLength(10);

    // Toggle "Non-zero only" -> hides flax & wine (both 0 across Agent-1 & Agent-2) -> 8 rows left
    const activeBtn = dom.root.find((el) => el.getAttribute("data-dcd-goods-filter") === "active")!;
    activeBtn.click();
    await flush();
    const activeGoods = dom.root.findAll((el) => el.getAttribute("data-dcd-good") !== null);
    expect(activeGoods).toHaveLength(8);
    expect(activeGoods.some((el) => el.getAttribute("data-dcd-good") === "wine")).toBe(false);

    // Escape key closes drawer when onClose is provided
    dom.window.dispatchEvent(makeEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Empty tray renders guidance + quick-pick buttons and disables Clear tray
    render(
      <DeckComparisonDrawer
        frame={frameSparse}
        selectedSeats={[]}
        onFocusAgent={onFocusAgent}
        onClearTray={onClearTray}
        onAddSeat={onAddSeat}
      />,
      dom.root as unknown as Element,
    );
    await flush();

    expect(dom.root.find((el) => el.getAttribute("data-dcd-empty") === "true")).not.toBeNull();
    const clearDisabled = dom.root.find((el) => el.getAttribute("data-dcd-action") === "clear-tray")!;
    expect(clearDisabled.disabled).toBe(true);

    const quickAdd = dom.root.find((el) => el.getAttribute("data-dcd-quick-add") !== null)!;
    const seatPicked = quickAdd.getAttribute("data-dcd-quick-add")!;
    quickAdd.click();
    expect(onAddSeat).toHaveBeenCalledWith(seatPicked);
  });
});

// ---------------------------------------------------------------------------
// 3. Owner Dawn Override & Cartographic Craft Hygiene Gate
// ---------------------------------------------------------------------------

describe("deck-filters Dawn theme & release hygiene invariants", () => {
  it("enforces Dawn palette tokens, brand spelling, and anti-slop CSS invariants", () => {
    const retiredCoralRe = new RegExp(`#${"e884"}${"6b"}\\b|rgb\\(\\s*232\\s*,\\s*132\\s*,\\s*107\\s*\\)`, "i");
    const brandTypoRe = new RegExp(`\\b(?:Open${"ERiDU"}|Open${"Eridu"})\\b`);
    const retiredTimeLabelRe = new RegExp(`\\b${"du"}${"sk"}\\b`, "i");
    const pillRadiusRe = /border-radius\s*:\s*999/;
    const pulseAnimRe = /animate-pulse|@keyframes\s+\w*pulse/i;
    const localPathRe = /[A-Za-z]:\\Users\\|\/Users\/[A-Za-z0-9._-]+\//;

    expect(drawerTsxRaw.length).toBeGreaterThan(2000);
    expect(sortFilterTsRaw.length).toBeGreaterThan(2000);

    const bundle: ReadonlyArray<readonly [string, string]> = [
      ["deck-comparison-drawer.css", drawerCssRaw],
      ["deck-comparison-drawer.tsx", drawerTsxRaw],
      ["deck-sort-filter.ts", sortFilterTsRaw],
    ];

    for (const [name, content] of bundle) {
      expect(retiredCoralRe.test(content), `Retired coral in ${name}`).toBe(false);
      expect(brandTypoRe.test(content), `Brand typo in ${name}`).toBe(false);
      expect(retiredTimeLabelRe.test(content), `Retired evening label in ${name}`).toBe(false);
      expect(localPathRe.test(content), `Local filesystem path in ${name}`).toBe(false);
      expect(pillRadiusRe.test(content), `Pill radius in ${name}`).toBe(false);
      expect(pulseAnimRe.test(content), `Pulse animation in ${name}`).toBe(false);
    }

    expect(drawerTsxRaw).toContain('./deck-comparison-drawer.css');
    expect(drawerTsxRaw).toContain("var(--lapis)");
    expect(sortFilterTsRaw).toContain("--dawn-ink");
    expect(sortFilterTsRaw).toContain("--lapis");

    if (drawerCssRaw.length > 0) {
      expect(drawerCssRaw).toContain("--dawn-orange");
      expect(drawerCssRaw).toContain("--lapis");
      expect(drawerCssRaw).toContain("--hairline");
      expect(drawerCssRaw).toContain("--font-serif");
      expect(drawerCssRaw).toContain("--font-mono");
    }
  });
});
