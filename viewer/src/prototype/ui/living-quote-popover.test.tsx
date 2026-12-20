import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CartTrip, ResearchDayFrame } from "../types";
import { stripQuoteMarks } from "../walker-dialogue";
import {
  ShipmentInspector,
  ShipmentInspectorHost,
  buildShipmentCommentary,
  convoyLabelForLevel,
  shipmentRecord,
} from "./shipment/shipment-inspector";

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

const SAMPLE_FRAME = {
  day: 100,
  cityTierLevel: 9,
  agents: [
    { seat: "Agent-8", index: 7, displayName: "Agent-8", awake: true, firingsToday: 2, maxHouseLevel: 6, roles: {} },
    { seat: "Agent-2", index: 1, displayName: "Agent-2", awake: true, firingsToday: 1, maxHouseLevel: 5, roles: {} },
  ],
  carts: [],
} as unknown as ResearchDayFrame;

describe("Truthful East ShipmentInspector (Track B §III-C + Owner Amendment)", () => {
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

  it("maps manual and policy trips strictly to canonical names, real cargo, and matching vehicle labels", () => {
    expect(convoyLabelForLevel(1)).toBe("Handcart");
    expect(convoyLabelForLevel(4)).toBe("Ox Cart");
    expect(convoyLabelForLevel(6)).toBe("Wagon");
    expect(convoyLabelForLevel(8)).toBe("Trade Convoy");
    expect(convoyLabelForLevel(10)).toBe("Imperial Caravan");
    expect(stripQuoteMarks('“Bread for the Citadel.”')).toBe("Bread for the Citadel.");

    const manualTrip: CartTrip = {
      id: "trip-1-d100",
      day: 100,
      fromSeat: "Agent-8",
      toSeat: "castle",
      toKind: "castle",
      good: "bread",
      qty: 464,
      by: "hand",
      eventCount: 3,
      label: "464 bread manual",
      cartLevel: 9,
    };
    const rec = shipmentRecord(manualTrip, SAMPLE_FRAME);
    expect(rec.to.name).toBe("Citadel");
    expect(rec.from.name).not.toBe("Agent-8");
    expect(rec.dispatch.kind).toBe("manual");
    expect(rec.transfers).toBe(3);
    expect(rec.vehicle.label).toBe("Imperial Caravan");
    expect(rec.recorded).toBe(true);

    const commentary = buildShipmentCommentary(rec);
    expect(commentary).toContain("464 bread");
    expect(commentary).toContain("Citadel");
    expect(commentary).not.toMatch(/[\u201c\u201d"]/);
  });

  it("renders manual shipments with NO policy link, NO View Score, and NO literal quotation marks", () => {
    const onJumpSeat = vi.fn();
    const onInspectPolicy = vi.fn();
    const onClose = vi.fn();
    const trip: CartTrip = {
      id: "trip-manual-d100",
      day: 100,
      fromSeat: "Agent-8",
      toSeat: "castle",
      toKind: "castle",
      good: "bread",
      qty: 464,
      by: "hand",
      eventCount: 1,
      label: "464 bread manual",
    };
    const rec = shipmentRecord(trip, SAMPLE_FRAME);

    render(
      <ShipmentInspector
        record={rec}
        onJumpSeat={onJumpSeat}
        onInspectPolicy={onInspectPolicy}
        onClose={onClose}
      />,
      root as unknown as Element,
    );

    const allText = root.textContent;
    expect(allText).toContain("Shipment");
    expect(allText).toContain("464 bread · day 100");
    expect(allText).toContain("Manual dispatch");
    expect(allText).toContain("Follow shipment");
    expect(allText).not.toContain("Inspect policy");
    expect(allText).not.toContain("View Score");

    const note = root.queryAll((n) => n.className.includes("shp-note"))[0]!;
    expect(note.textContent).not.toMatch(/[\u201c\u201d"]/);
  });

  it("renders policy-driven shipments with a clickable policy link beside the owner seal", () => {
    const onInspectPolicy = vi.fn();
    const trip: CartTrip = {
      id: "trip-pol-d100",
      day: 100,
      fromSeat: "Agent-8",
      toSeat: "Agent-2",
      toKind: "agent",
      good: "cloth",
      qty: 152,
      by: "policy",
      policyId: "pol-9",
      policyName: "finish_monuments",
      policySeat: "Agent-8",
      label: "152 cloth policy",
    };
    const rec = shipmentRecord(trip, SAMPLE_FRAME);
    render(
      <ShipmentInspector
        record={rec}
        onJumpSeat={() => {}}
        onInspectPolicy={onInspectPolicy}
        onClose={() => {}}
      />,
      root as unknown as Element,
    );

    const polBtn = root.queryAll((n) => n.className.includes("shp-policy-link"))[0]!;
    expect(polBtn.textContent).toContain("finish_monuments");
    polBtn.click();
    expect(onInspectPolicy).toHaveBeenCalledWith("Agent-8", "pol-9");
  });

  it("renders ambient citizens as a centered click-outside conversation dialog with canonical Citadel labels and zero meta jargon", () => {
    const onCloseLiving = vi.fn();
    const onLocateSite = vi.fn();
    const onLocateWorldPos = vi.fn();
    const npcFrame = {
      ...SAMPLE_FRAME,
      castle: { level: 3, monumentsBuilt: ["monumentTheatre"], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    } as unknown as ResearchDayFrame;

    render(
      <ShipmentInspectorHost
        livingEntity={{
          id: "monument-walker-theatre-0",
          kind: "walker",
          role: "actor",
          label: "Actor",
          homeRole: "Roman Theatre",
          targetRole: "castle",
          worldPos: [12, 0.14, -8],
        }}
        cart={null}
        frame={npcFrame}
        scene={null}
        ready={false}
        onPrepare={() => {}}
        onJumpSeat={() => {}}
        onInspectPolicy={() => {}}
        onLocateSite={onLocateSite}
        onLocateWorldPos={onLocateWorldPos}
        onCloseLiving={onCloseLiving}
        onCloseCart={() => {}}
      />,
      root as unknown as Element,
    );

    const backdrop = root.queryAll((n) => n.className.includes("shp-npc-backdrop"))[0]!;
    const dialog = root.queryAll((n) => n.className.includes("shp-npc-dialog"))[0]!;
    const dialogue = root.queryAll((n) => n.className.includes("shp-npc-dialogue"))[0]!;
    const allText = root.textContent;

    expect(backdrop).toBeDefined();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(allText).not.toMatch(/Ambient citizen|not a recorded transfer/i);
    expect(allText).not.toContain("Locate castle");
    expect(allText).toContain("Locate Citadel");
    expect(allText).toContain("Actor · Citadel");
    expect(dialogue.textContent.length).toBeGreaterThan(5);
    expect(dialogue.textContent).not.toMatch(/[\u201c\u201d"]/);

    const locateBtn = root.queryAll((n) => n.className.includes("shp-npc-locate-btn"))[0]!;
    locateBtn.click();
    expect(onLocateSite).toHaveBeenCalledWith({
      label: "Citadel",
      role: "castle",
      seat: null,
      nearPos: [12, 0.14, -8],
      fallbackPos: [12, 0.14, -8],
      radius: 18,
    });
    expect(onLocateWorldPos).not.toHaveBeenCalled();

    // Clicking the transparent backdrop outside the dialog closes it immediately.
    backdrop.click();
    expect(onCloseLiving).toHaveBeenCalledTimes(1);
  });

  it("preserves exact spaces around inline Governor mentions with heraldic seals and exposes Another word", () => {
    const onJumpSeat = vi.fn();
    render(
      <ShipmentInspectorHost
        livingEntity={{
          id: "guard-warehouse-spacing-test",
          kind: "walker",
          role: "guard",
          label: "Guard",
          homeRole: "warehouse",
          targetRole: "warehouse",
          agentSeat: "Agent-8",
          worldPos: [4, 0.14, 6],
        }}
        cart={null}
        frame={SAMPLE_FRAME}
        scene={null}
        ready={false}
        onPrepare={() => {}}
        onJumpSeat={onJumpSeat}
        onInspectPolicy={() => {}}
        onLocateSite={() => {}}
        onLocateWorldPos={() => {}}
        onCloseLiving={() => {}}
        onCloseCart={() => {}}
      />,
      root as unknown as Element,
    );

    const dialogue = root.queryAll((n) => n.className.includes("shp-npc-dialogue"))[0]!;
    // Must NEVER glue words onto inline Governor names (e.g. "GovernorIndigoslipped")
    expect(dialogue.textContent).not.toMatch(/Governor[A-Z]/);
    const govBtns = root.queryAll((n) => n.className.includes("shp-gov-inline"));
    for (const btn of govBtns) {
      // Every inline Governor button includes its heraldic GovernorSeal
      const seals = btn.queryAll((n) => n.getAttribute("data-governor-seat") !== null);
      expect(seals.length).toBeGreaterThanOrEqual(1);
    }
    const anotherBtn = root.queryAll((n) => n.className.includes("shp-another-btn"))[0]!;
    expect(anotherBtn.textContent).toContain("Another word");
  });
});
