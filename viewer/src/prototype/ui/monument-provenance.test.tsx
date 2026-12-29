import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deriveMachineBeats, type StoryBeat } from "../story-beats";
import type {
  AfterlifeSeries,
  AgentDistrictData,
  BuildingRole,
  ResearchDayFrame,
  RoleAggregate,
  SelectedBuilding,
} from "../types";
import {
  ACT2_DIRECT_JUMP_DAY_GAP,
  extractMonumentProvenance,
  formatAgentMentions,
  formatCastleLevelTag,
  formatCitadelNameplate,
  isCivicProvenanceBuilding,
  isDirectAct2Jump,
  MonumentProvenancePopover,
  resolveAct2TransitionBeats,
  resolveRecordedCastleLevel,
} from "./monument-provenance";

// ---------------------------------------------------------------------------
// Minimal in-memory DOM shim for Preact 11 in Node Vitest
// ---------------------------------------------------------------------------

type Listener = (ev: FakeEvent) => void;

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
    return idx >= 0 ? this.parentNode.childNodes[idx + 1] ?? null : null;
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
  listeners = new Map<string, Listener[]>();
  style: Record<string, string> = {};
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
  addEventListener(type: string, cb: Listener) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }
  removeEventListener(type: string, cb: Listener) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(cb);
    if (idx >= 0) arr.splice(idx, 1);
  }
  dispatchEvent(ev: FakeEvent): boolean {
    ev.target = this;
    for (const cb of [...(this.listeners.get(ev.type) ?? [])]) cb.call(this, ev);
    return !ev.defaultPrevented;
  }
  click() {
    this.dispatchEvent(new FakeEvent("click"));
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
let windowListeners = new Map<string, Listener[]>();

function installFakeDom() {
  windowListeners = new Map();
  savedGlobals.document = (globalThis as { document?: unknown }).document;
  savedGlobals.window = (globalThis as { window?: unknown }).window;

  const fakeDoc = {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => new FakeText(text),
    body: new FakeElement("body"),
  };
  const fakeWin = {
    addEventListener: (type: string, cb: Listener) => {
      const arr = windowListeners.get(type) ?? [];
      arr.push(cb);
      windowListeners.set(type, arr);
    },
    removeEventListener: (type: string, cb: Listener) => {
      const arr = windowListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(cb);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent: (ev: FakeEvent) => {
      for (const cb of [...(windowListeners.get(ev.type) ?? [])]) cb(ev);
    },
  };
  (globalThis as { document?: unknown }).document = fakeDoc;
  (globalThis as { window?: unknown }).window = fakeWin;
}

function restoreFakeDom() {
  if (savedGlobals.document === undefined) delete (globalThis as { document?: unknown }).document;
  else (globalThis as { document?: unknown }).document = savedGlobals.document;
  if (savedGlobals.window === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = savedGlobals.window;
}

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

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

function makeAgent(seat: string, displayName: string, index: number, extra?: Partial<AgentDistrictData>): AgentDistrictData {
  return {
    seat,
    index,
    q: index + 1,
    r: 0,
    displayName,
    colorHex: 0x24476e,
    awake: true,
    wealth: 1000,
    coin: 500,
    workers: 2,
    effort: "medium",
    computeSpentToday: 0,
    computeBalance: 100,
    stock: {},
    totalBuildings: 4,
    maxHouseLevel: 1,
    guildHallCount: 0,
    roles: makeEmptyRoles(),
    signals: [],
    policyCount: 0,
    firingsToday: 0,
    refusalsToday: 0,
    loopPassesToday: 0,
    libraryImports: 0,
    policies: [],
    specialization: "Builder",
    ...extra,
  };
}

function makeFrame(overrides?: Partial<ResearchDayFrame>): ResearchDayFrame {
  return {
    sourceId: "runs/test/export",
    runName: "test-run",
    isSynthetic: false,
    day: 1,
    totalDays: 100,
    agentCount: 2,
    score: 0,
    totalBuildings: 4,
    awakeCount: 2,
    asleepCount: 0,
    totalPolicies: 0,
    totalFiringsToday: 0,
    totalRefusalsToday: 0,
    totalLoopPassesToday: 0,
    castle: {
      level: 0,
      monumentsBuilt: [],
      monumentsInProgress: [],
      openOrders: 0,
      openTraders: 0,
    },
    agents: [
      makeAgent("S00", "Aurelia", 0),
      makeAgent("S01", "Cassius", 1),
    ],
    signalEdges: [],
    carts: [],
    ...overrides,
  };
}

function makeAfterlifeSeries(): AfterlifeSeries {
  const d100 = 11_050_000;
  return {
    runName: "astra-castle-n20-01",
    targetDay: 400,
    lastDay: 400,
    stalledAtCeiling: false,
    stallVerified: false,
    d100Score: d100,
    d399Score: 847_582_811,
    lastScore: 851_682_811, // ~77.07x
    multToEnd: 851_682_811 / d100,
    gainD101: 1_326_000,
    gainPreEnd: 4_100_000,
    earlyMeanGain: 1_800_000,
    lateMeanGain: 3_600_000,
    accelRatio: 2.0,
    regime: "accelerating",
    points: [
      { day: 100, score: d100, dailyGain: 150_000 },
      { day: 101, score: d100 * 1.12, dailyGain: 1_326_000 },
      { day: 198, score: d100 * 20.4, dailyGain: 2_200_000 },
      { day: 200, score: d100 * 21.8, dailyGain: 2_400_000 },
      { day: 400, score: 851_682_811, dailyGain: 4_100_000 },
    ],
  };
}

function makeSelectedBuilding(overrides?: Partial<SelectedBuilding>): SelectedBuilding {
  return {
    id: "castle-core",
    kind: "castle",
    displayName: "Castle L0",
    level: 0,
    countRepresented: 1,
    totalRoleCount: 1,
    tierLabel: "L0 · Civic Citadel Keep",
    working: 0,
    starved: 0,
    idle: 0,
    worldPos: [0, 0.44, 0],
    footprintRadius: 10,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Day 1 Citadel L0 vs L1 consistency
// ---------------------------------------------------------------------------

describe("Day 1 Citadel level consistency", () => {
  it("preserves recorded L0 uniformly across City HUD, Policies, Agents, Inspector & 3D nameplate", () => {
    const day1 = makeFrame({ day: 1, castle: { level: 0, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 } });

    expect(resolveRecordedCastleLevel(day1)).toBe(0);
    expect(formatCastleLevelTag(day1)).toBe("L0");
    expect(formatCastleLevelTag(day1.castle.level)).toBe("L0");
    expect(formatCitadelNameplate(day1)).toBe("CITADEL · L0");

    const prov = extractMonumentProvenance(makeSelectedBuilding(), day1);
    expect(prov.recordedLevel).toBe(0);
    expect(prov.recordedTierLabel).toBe("Citadel · L0");
  });

  it("matches recorded L1/L3 when upgraded and ignores Level Explorer preview override (Law 3)", () => {
    const day1 = makeFrame({ day: 1 });
    const day50 = makeFrame({ day: 50, castle: { level: 3, monumentsBuilt: ["watchtower"], monumentsInProgress: [], openOrders: 2, openTraders: 1 } });

    expect(resolveRecordedCastleLevel(day50)).toBe(3);
    expect(formatCitadelNameplate(day50)).toBe("CITADEL · L3");

    // Sprint 8 Law 3: preview override changes 3D visual tier only; recorded level never shifts
    expect(resolveRecordedCastleLevel(day1, 6)).toBe(0);
    expect(formatCitadelNameplate(day1, 6)).toBe("CITADEL · L0");
    expect(resolveRecordedCastleLevel(day50, 12)).toBe(3);
    expect(resolveRecordedCastleLevel(null)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 2. Act II Day 400 direct-jump stale milestone toast suppression
// ---------------------------------------------------------------------------

describe("Act II direct-jump stale milestone toast suppression", () => {
  it("classifies direct jumps beyond ACT2_DIRECT_JUMP_DAY_GAP", () => {
    expect(ACT2_DIRECT_JUMP_DAY_GAP).toBe(2);
    expect(isDirectAct2Jump(100, 101)).toBe(false);
    expect(isDirectAct2Jump(100, 102)).toBe(false);
    expect(isDirectAct2Jump(100, 400)).toBe(true);
    expect(isDirectAct2Jump(400, 100)).toBe(true);
  });

  it("suppresses stale ×20 toast when jumping directly from Day 100 to Day 400 (77.1×)", () => {
    const series = makeAfterlifeSeries();
    const rawBeats = deriveMachineBeats(series, 100, 400);
    expect(rawBeats.some((b) => b.kind === "machine_multiple" && b.title.includes("×20"))).toBe(true);

    const res = resolveAct2TransitionBeats(series, 100, 400, rawBeats);
    expect(res.directJump).toBe(true);
    expect(res.suppressedCount).toBe(1);
    expect(res.beats).toHaveLength(0);
    expect(res.currentMultiple).toBeCloseTo(77.075, 2);
  });

  it("preserves sequential step milestones and accurate stall notice on direct jump", () => {
    const series = makeAfterlifeSeries();
    const seqRaw = deriveMachineBeats(series, 198, 200);
    const seqRes = resolveAct2TransitionBeats(series, 198, 200, seqRaw);
    expect(seqRes.directJump).toBe(false);
    expect(seqRes.suppressedCount).toBe(0);

    const stalledSeries: AfterlifeSeries = { ...series, regime: "stalled" };
    const stallBeat: StoryBeat = {
      id: "run:400:machine_stall:",
      day: 400,
      kind: "machine_stall",
      salience: 0.5,
      title: "Growth slows to a halt",
      line: "Leveled off at 851.7M.",
      focus: { kind: "world", radius: 56 },
      evidence: "regime=stalled day=400",
    };
    const stale20: StoryBeat = {
      id: "run:400:machine_multiple:x20",
      day: 400,
      kind: "machine_multiple",
      salience: 0.8,
      title: "×20 since the minds went quiet",
      line: "Reached 851.7M on Day 400.",
      focus: { kind: "world", radius: 58 },
      evidence: "score/d100 1.00→77.08",
    };
    const mixed = resolveAct2TransitionBeats(stalledSeries, 100, 400, [stale20, stallBeat]);
    expect(mixed.suppressedCount).toBe(1);
    expect(mixed.beats.map((b) => b.kind)).toEqual(["machine_stall"]);
  });
});

// ---------------------------------------------------------------------------
// 3. Civic Project Provenance extraction
// ---------------------------------------------------------------------------

describe("Civic project provenance extraction", () => {
  it("matches Citadel, Watchtower, Great House, and civic monuments (excludes ordinary houses/harbor)", () => {
    expect(isCivicProvenanceBuilding(makeSelectedBuilding({ kind: "castle" }))).toBe(true);
    expect(isCivicProvenanceBuilding(makeSelectedBuilding({ kind: "monument", monumentName: "watchtower", displayName: "watchtower" }))).toBe(true);
    expect(isCivicProvenanceBuilding(makeSelectedBuilding({ kind: "role", role: "great house", displayName: "Great House" }))).toBe(true);
    expect(isCivicProvenanceBuilding(makeSelectedBuilding({ kind: "role", role: "house", displayName: "House" }))).toBe(false);
    expect(isCivicProvenanceBuilding(makeSelectedBuilding({ kind: "harbor", displayName: "Harbor" }))).toBe(false);
  });

  it("extracts sponsor, promised vs delivered, policy/manual/refused channels & bonus delta from recorded Watchtower fields", () => {
    const frame = makeFrame({
      day: 42,
      castle: {
        level: 2,
        monumentsBuilt: ["watchtower"],
        monumentsInProgress: [],
        openOrders: 1,
        openTraders: 1,
      },
      agents: [
        makeAgent("S00", "Aurelia", 0, {
          policies: [
            {
              id: "p1",
              seat: "S00",
              name: "watchtower_timber",
              version: 1,
              orderIndex: 0,
              whenText: "watchtower open",
              doText: "deliver wood to watchtower",
              elseText: "",
              paused: false,
              firedToday: 3,
              refusedToday: 0,
              loopPassesToday: 0,
              outcomeToday: "applied",
              inwardSignals: [],
              outwardBroadcasts: [],
              actions: [],
            },
          ],
        }),
        makeAgent("S01", "Cassius", 1),
      ],
    });
    // Attach recorded raw monument metadata as carried by snapshot exports
    (frame as unknown as Record<string, unknown>).monuments = {
      built: [
        {
          kind: "watchtower",
          proposer: "S00",
          bonusPct: 12.5,
          contributions: [
            { seat: "S00", promised: 100, delivered: 100, channel: "policy", good: "wood" },
            { seat: "S01", promised: 80, delivered: 40, channel: "manual", good: "clay" },
            { seat: "S02", promised: 50, delivered: 0, channel: "refused", good: "stone" },
          ],
        },
      ],
    };

    const prov = extractMonumentProvenance(
      makeSelectedBuilding({
        id: "monument-0-watchtower",
        kind: "monument",
        monumentName: "watchtower",
        displayName: "watchtower",
        level: 2,
      }),
      frame,
    );

    expect(prov.projectKind).toBe("watchtower");
    expect(prov.recordedTierLabel).toBe("Watchtower · Castle L2");
    expect(prov.statusLabel).toBe("Completed");
    expect(prov.proposer?.label).toBe("Aurelia");
    expect(prov.proposer?.agentId).toBe("S00");
    expect(prov.totals.promised).toBe(230);
    expect(prov.totals.delivered).toBe(140);
    expect(prov.totals.shortfall).toBe(90);
    expect(prov.contributions.find((c) => c.seat === "S00")?.channel).toBe("policy");
    expect(prov.contributions.find((c) => c.seat === "S01")?.channel).toBe("manual");
    expect(prov.contributions.find((c) => c.seat === "S02")?.channel).toBe("refused");
    expect(prov.contributions.find((c) => c.seat === "S02")?.label).toBe("Sage");
    expect(prov.contributions.find((c) => c.seat === "S02")?.agentId).toBe("Agent-3");
    expect(prov.impactRecorded).toBe(true);
    expect(prov.impactNote).toContain("+12.5%");
  });

  it("reports honest empty states when sponsor, contributions, or post-build bonus delta are absent", () => {
    const frame = makeFrame({ day: 1 });
    const prov = extractMonumentProvenance(makeSelectedBuilding(), frame);

    expect(prov.proposer).toBeNull();
    expect(prov.contributions).toHaveLength(0);
    expect(prov.impactRecorded).toBe(false);
    expect(prov.impactNote).toBe("No recorded post-build bonus delta in this snapshot.");
  });

  it("captures policy-automated vs manual carts for Citadel and owner attribution for Great House", () => {
    const frame = makeFrame({
      day: 18,
      castle: { level: 1, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
      carts: [
        { id: "c1", fromSeat: "S00", toSeat: "castle", toKind: "castle", good: "brick", qty: 30, by: "policy", label: "brick ×30" },
        { id: "c2", fromSeat: "S01", toSeat: "castle", toKind: "castle", good: "wood", qty: 15, by: "hand", label: "wood ×15" },
      ],
    });

    const citadelProv = extractMonumentProvenance(makeSelectedBuilding({ kind: "castle" }), frame);
    expect(citadelProv.recordedTierLabel).toBe("Citadel · L1");
    expect(citadelProv.totals.delivered).toBe(45);
    expect(citadelProv.contributions.find((c) => c.seat === "S00")?.channel).toBe("policy");
    expect(citadelProv.contributions.find((c) => c.seat === "S01")?.channel).toBe("manual");

    const ghProv = extractMonumentProvenance(
      makeSelectedBuilding({
        id: "gh-S00",
        kind: "role",
        role: "great house",
        seat: "S00",
        displayName: "Great House",
        level: 2,
        working: 4,
        starved: 1,
        idle: 0,
      }),
      frame,
    );
    expect(ghProv.projectKind).toBe("great_house");
    expect(ghProv.proposer?.seat).toBe("S00");
    expect(ghProv.proposer?.label).toBe("Aurelia");
    expect(ghProv.impactNote).toContain("4 working");
  });
});

// ---------------------------------------------------------------------------
// 4. MonumentProvenancePopover rendering & dismissibility
// ---------------------------------------------------------------------------

describe("MonumentProvenancePopover rendering & dismissibility", () => {
  beforeEach(() => installFakeDom());
  afterEach(() => restoreFakeDom());

  it("renders recorded provenance details and dismisses via × button and Escape key", () => {
    const onClose = vi.fn();
    const onJumpSeat = vi.fn();
    const container = (globalThis as unknown as { document: { createElement(t: string): FakeElement } }).document.createElement("div");

    const frame = makeFrame({
      day: 1,
      carts: [{ id: "c1", fromSeat: "S00", toSeat: "castle", toKind: "castle", good: "clay", qty: 12, by: "policy", label: "clay ×12" }],
    });

    act(() => {
      render(
        <MonumentProvenancePopover
          building={makeSelectedBuilding()}
          frame={frame}
          onJumpSeat={onJumpSeat}
          onClose={onClose}
        />,
        container as unknown as HTMLElement,
      );
    });

    const text = container.textContent;
    expect(text).toContain("Eridu Citadel");
    expect(text).toContain("Citadel · L0");
    expect(text).toContain("Aurelia");
    expect(text).toContain("Policy");
    expect(text).toContain("No recorded post-build bonus delta in this snapshot.");

    // Dismiss via × button
    const closeBtns = container.querySelectorAll((el) => el.getAttribute("aria-label") === "Close provenance popover");
    expect(closeBtns).toHaveLength(1);
    closeBtns[0]!.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Dismiss via Escape key
    (globalThis as unknown as { window: { dispatchEvent(ev: FakeEvent): void } }).window.dispatchEvent(
      new FakeEvent("keydown", { key: "Escape" }),
    );
    expect(onClose).toHaveBeenCalledTimes(2);

    act(() => {
      render(null, container as unknown as HTMLElement);
    });
  });

  it("renders named house identities without duplicating raw Agent-N titles and sets data-citadel-level", () => {
    const onClose = vi.fn();
    const onJumpSeat = vi.fn();
    const container = (globalThis as unknown as { document: { createElement(t: string): FakeElement } }).document.createElement("div");

    const frame = makeFrame({
      day: 1,
      agents: [
        makeAgent("S02", "Agent-3", 2),
        makeAgent("S16", "Agent-17", 16),
      ],
      carts: [
        { id: "c1", fromSeat: "S02", toSeat: "castle", toKind: "castle", good: "bread", qty: 10, by: "policy", label: "bread ×10" },
        { id: "c2", fromSeat: "S02", toSeat: "castle", toKind: "castle", good: "cloth", qty: 6, by: "policy", label: "cloth ×6" },
        { id: "c3", fromSeat: "S16", toSeat: "castle", toKind: "castle", good: "wood", qty: 4, by: "hand", label: "wood ×4" },
      ],
      messages: [
        { id: "m1", day: 1, from: "S16", to: ["S02"], broadcast: false, text: "Let us build the Citadel together.", byPolicy: false, delivery: {} },
      ],
    });

    const prov = extractMonumentProvenance(makeSelectedBuilding(), frame);
    expect(prov.proposer?.label).toBe("Ruby");
    expect(prov.proposer?.agentId).toBe("Agent-17");
    expect(prov.contributions.find((c) => c.seat === "S02")?.label).toBe("Sage");
    expect(prov.contributions.find((c) => c.seat === "S02")?.agentId).toBe("Agent-3");

    act(() => {
      render(
        <MonumentProvenancePopover
          building={makeSelectedBuilding()}
          frame={frame}
          onJumpSeat={onJumpSeat}
          onClose={onClose}
        />,
        container as unknown as HTMLElement,
      );
    });

    const root = container.querySelectorAll((el) => el.className.includes("mp-popover"))[0]!;
    expect(root.getAttribute("data-citadel-level")).toBe("0");

    const linkButtons = container.querySelectorAll((el) => el.className.includes("mp-agent-link"));
    expect(linkButtons[0]?.textContent).toBe("Ruby (Agent-17)");
    const rowLinks = linkButtons.slice(1).map((el) => el.textContent);
    expect(rowLinks).toContain("Sage");
    expect(rowLinks).toContain("Ruby");
    expect(rowLinks).not.toContain("Agent-3");
    expect(rowLinks).not.toContain("Agent-17");

    const subtitles = container.querySelectorAll((el) => el.className.includes("mp-agent-id") && el.textContent.includes("cart"));
    expect(subtitles.some((el) => el.textContent.includes("Agent-3 · Bread cart; Cloth cart"))).toBe(true);
    expect(subtitles.some((el) => el.textContent.includes("Agent-17 · Wood cart"))).toBe(true);

    act(() => {
      render(null, container as unknown as HTMLElement);
    });
  });
});

// ---------------------------------------------------------------------------
// 5. Chronicle bare Agent-N Mention Formatting
// ---------------------------------------------------------------------------

describe("formatAgentMentions", () => {
  it("formats bare Agent-N mentions as Name (Agent-N) and stays idempotent", () => {
    const agents = [
      makeAgent("S02", "Agent-3", 2),
      makeAgent("S16", "Agent-17", 16),
    ];
    expect(formatAgentMentions("Agent-17 took the lead", agents)).toBe("Ruby (Agent-17) took the lead");
    expect(formatAgentMentions("Agent-17 overtakes Agent-3 — 12k vs 10k.", agents)).toBe(
      "Ruby (Agent-17) overtakes Sage (Agent-3) — 12k vs 10k.",
    );
    expect(formatAgentMentions("Ruby (Agent-17) took the lead", agents)).toBe("Ruby (Agent-17) took the lead");
    expect(formatAgentMentions("No agent mention here", agents)).toBe("No agent mention here");
  });
});
