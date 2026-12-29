import { describe, expect, it, vi } from "vitest";
import type { VNode } from "preact";

// Lightweight hook stubs so we can execute the REAL Preact components in Node
// and run a strict VNode TreeWalker asserting ZERO visible text nodes!
vi.mock("preact/compat", async () => {
  return {
    memo: <T,>(c: T) => c,
    useRef: <T,>(init: T) => ({ current: init }),
    useMemo: <T,>(fn: () => T) => fn(),
    useState: <T,>(init: T) => [typeof init === "function" ? (init as () => T)() : init, () => {}],
    useEffect: () => {},
    useCallback: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  };
});

import type { PolicyCircuit } from "../types";
import {
  STRIP_HEIGHT,
  buildQuantityGlyphLayout,
  buildThresholdVessel,
  layoutPolicyStrip,
  layoutPolicyTablet,
  resolveGateState,
} from "./policy-layout";
import { CircuitPlate } from "./circuit-plate";
import { PolicyTablet } from "./tablet";
import { GlyphPrimer } from "./glyph-primer";

/** Recursively walk a Preact VNode tree asserting ZERO visible text nodes, ZERO <text>/<tspan>, ZERO `title` tooltips. */
function collectVisibleViolations(node: unknown, path = "root", out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return out;
  if (typeof node === "string") {
    if (node.trim().length > 0) out.push(`${path}: text node "${node}"`);
    return out;
  }
  if (typeof node === "number") {
    out.push(`${path}: numeric text node "${node}"`);
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((child, i) => collectVisibleViolations(child, `${path}[${i}]`, out));
    return out;
  }
  if (typeof node === "object" && "type" in (node as VNode)) {
    const vn = node as VNode<Record<string, unknown>>;
    const tag = typeof vn.type === "string" ? vn.type : vn.type.name || "Component";
    if (tag === "text" || tag === "tspan" || tag === "textPath") {
      out.push(`${path}: forbidden SVG text tag <${tag}>`);
    }
    const props = (vn.props ?? {}) as Record<string, unknown>;
    if (typeof props.title === "string" && props.title.trim().length > 0) {
      out.push(`${path}/${tag}: forbidden title tooltip "${props.title}"`);
    }
    if (typeof vn.type === "function") {
      // Expand pure functional components (skip memo wrappers with inner type)
      const fn = vn.type as (p: Record<string, unknown>) => unknown;
      const rendered = fn(props);
      collectVisibleViolations(rendered, `${path}/${tag}`, out);
    } else if (typeof vn.type === "object" && vn.type !== null && "prototype" in vn.type) {
      return out;
    } else if ("children" in props) {
      collectVisibleViolations(props.children, `${path}/${tag}`, out);
    }
  }
  return out;
}

/** Acceptance Scene C fixture: openeridu-ziggurat-metro-01 D68, S04 wine > 6 -> e469 applied -> e470 4 wine to S08. */
const SCENE_C_WINE_CIRCUIT: PolicyCircuit = {
  schemaVersion: 1,
  ownerSeat: "S04",
  policyId: "p17",
  version: 2,
  orderIndex: 0,
  trigger: {
    kind: "stock",
    good: "wine",
    op: ">",
    threshold: 6,
    evalValue: null, // Honesty Rule: evaluation-time stock is UNKNOWN!
  },
  thenBranch: [
    {
      stepIndex: 0,
      verb: "give",
      good: "wine",
      qty: 4,
      targetSeat: "S08",
      targetKind: "seat",
    },
  ],
  elseBranch: [
    {
      stepIndex: 0,
      verb: "pulse",
      signalName: "wine_low",
      targetKind: "self",
    },
  ],
  paused: false,
  evidence: [
    {
      eventId: "e469",
      day: 68,
      branch: "do",
      outcome: "applied",
      effects: [
        {
          kind: "give",
          good: "wine",
          qty: 4,
          fromSeat: "S04",
          toSeat: "S08",
          targetKind: "seat",
          causeEid: "e469",
          legId: "e470",
        },
      ],
    },
  ],
  firingHistory: [0, 1, 0, 2, 1, 0, 0, 1, 1, 2, 0, 1, 1, 1],
  glyphCoverage: 1,
};

const PEER_FILL_CIRCUIT: PolicyCircuit = {
  schemaVersion: 1,
  ownerSeat: "Agent-2",
  policyId: "p04",
  version: 1,
  orderIndex: 1,
  trigger: {
    kind: "and",
    children: [
      { kind: "stock", good: "bread", op: ">=", threshold: 12, evalValue: 15 },
      { kind: "signal", ownerSeat: "Agent-2", signalName: "bake_ready", mode: "rose", evalValue: true },
    ],
  },
  thenBranch: [
    {
      stepIndex: 0,
      verb: "fill",
      good: "bread",
      qty: 12,
      targetSeat: "Agent-4",
    },
  ],
  elseBranch: [],
  importedFrom: {
    authorSeat: "Agent-1",
    entryRef: "board:v3",
    version: 3,
  },
  paused: false,
  isLoop: true,
  evidence: [],
  firingHistory: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0],
  glyphCoverage: 1,
};

describe("policy/policy-layout (pure deterministic solver + Honesty Rule)", () => {
  it("enforces threshold vessel Honesty Rule: side pin appears ONLY on verified evalValue", () => {
    const unknown = buildThresholdVessel(0, 0, 22, 26, ">", 6, undefined, null, "good-wine", "wine > 6");
    expect(unknown.evalPinNorm).toBeNull();
    expect(unknown.evalSatisfied).toBeNull();
    expect(unknown.stopStyle).toBe("hollow");
    expect(unknown.acceptedBands.length).toBe(1);
    expect(unknown.tickNorms).toHaveLength(6);

    const grouped = buildThresholdVessel(0, 0, 22, 48, ">=", 100, undefined, null, "good-grain", "grain >= 100");
    expect(grouped.tickNorms).toHaveLength(6);

    const knownTrue = buildThresholdVessel(0, 0, 22, 26, ">=", 6, undefined, 9, "good-wine", "wine >= 6");
    expect(knownTrue.evalPinNorm).not.toBeNull();
    expect(knownTrue.evalSatisfied).toBe(true);
    expect(knownTrue.stopStyle).toBe("solid");

    const knownFalse = buildThresholdVessel(0, 0, 22, 26, ">", 6, undefined, 4, "good-wine", "wine > 6");
    expect(knownFalse.evalSatisfied).toBe(false);
  });

  it("lays out Scene C wine > 6 with confirmed do branch, unlit else switch, and separate EOD sunset ref", () => {
    const strip = layoutPolicyStrip(SCENE_C_WINE_CIRCUIT);
    expect(strip.gateState).toBe("applied");
    expect(strip.gateGlyphId).toBe("gate-applied");
    expect(strip.doBranchLit).toBe(true);
    expect(strip.elseBranchLit).toBe(false);
    expect(strip.hasElseBranch).toBe(true);
    expect(strip.height).toBeGreaterThanOrEqual(STRIP_HEIGHT);
    expect(strip.trigger.vessel?.evalPinNorm).toBeNull();
    expect(strip.action?.confirmed).toBe(true);
    expect(strip.destination?.kind).toBe("seat");
    expect(strip.destination?.seat).toBe("S08");
    expect(strip.sparkline.bars).toHaveLength(14);

    const elseTrack = strip.tracks.find((t) => t.branch === "else");
    expect(elseTrack).toBeDefined();
    expect(elseTrack?.confirmed).toBe(false);

    // Passing EOD stock (e.g. 35 wine) MUST stay in sunsetStockRefs, NEVER in trigger vessel!
    const tablet = layoutPolicyTablet(SCENE_C_WINE_CIRCUIT, { wine: 35 });
    expect(tablet.trigger.vessel?.evalPinNorm).toBeNull();
    expect(tablet.sunsetStockRefs).toHaveLength(1);
    expect(tablet.sunsetStockRefs[0]?.good).toBe("wine");
    expect(tablet.sunsetStockRefs[0]?.eodValue).toBe(35);
    expect(tablet.confirmedEffectCount).toBe(1);
  });

  it("maps `fill` strictly to request_tray (NEVER Castle) and keeps hollow static intent when unexecuted", () => {
    const strip = layoutPolicyStrip(PEER_FILL_CIRCUIT);
    expect(strip.gateState).toBe("idle");
    expect(strip.doBranchLit).toBe(false);
    expect(strip.action?.confirmed).toBe(false);
    expect(strip.action?.targetKind).toBe("request_tray");
    expect(strip.destination?.kind).toBe("request_tray");
    expect(strip.destination?.glyphId).toBe("verb-fill");
    expect(strip.badges).toContain("badge-imported");
    expect(strip.badges).toContain("badge-loop");
  });

  it("computes quantity glyphs for beads (1-10), bundles (11-99), and crates (>=100)", () => {
    const beads = buildQuantityGlyphLayout(4, true);
    expect(beads?.tokens).toHaveLength(4);
    expect(beads?.tokens.every((t) => t.kind === "bead" && t.filled)).toBe(true);

    const bundles = buildQuantityGlyphLayout(23, false);
    expect(bundles?.tokens.filter((t) => t.kind === "bundle")).toHaveLength(2);
    expect(bundles?.tokens.filter((t) => t.kind === "bead")).toHaveLength(3);
    expect(bundles?.tokens.every((t) => !t.filled)).toBe(true);

    const crates = buildQuantityGlyphLayout(1250, true);
    expect(crates?.tokens.filter((t) => t.kind === "crate")).toHaveLength(9);
    expect(crates?.tokens.filter((t) => t.kind === "pip").length).toBeGreaterThan(0);
  });

  it("resolves paused, incomplete, refused, partial, applied, and idle gate states accurately", () => {
    expect(resolveGateState({ ...SCENE_C_WINE_CIRCUIT, incompleteStructure: true })).toBe("incomplete");
    expect(resolveGateState({ ...SCENE_C_WINE_CIRCUIT, paused: true })).toBe("paused");
    expect(resolveGateState({ ...SCENE_C_WINE_CIRCUIT, evidence: [] })).toBe("idle");
    expect(
      resolveGateState({
        ...SCENE_C_WINE_CIRCUIT,
        evidence: [{ eventId: "e1", day: 1, branch: "do", outcome: "refused", effects: [] }],
      }),
    ).toBe("refused");
    expect(
      resolveGateState({
        ...SCENE_C_WINE_CIRCUIT,
        evidence: [{ eventId: "e1", day: 1, branch: "do", outcome: "partial", effects: [] }],
      }),
    ).toBe("partial");
  });

  it("satisfies STRICT ZERO-TEXT LAW inside default <CircuitPlate>, <PolicyTablet>, and <GlyphPrimer>", () => {
    // Expand `memo(...)` inner render functions directly for pure Node DOM-free TreeWalker verification
    const plateFn = (CircuitPlate as unknown as { __c?: unknown; type?: (p: Record<string, unknown>) => unknown }).type
      ?? (CircuitPlate as unknown as (p: Record<string, unknown>) => unknown);
    const tabletFn = (PolicyTablet as unknown as { type?: (p: Record<string, unknown>) => unknown }).type
      ?? (PolicyTablet as unknown as (p: Record<string, unknown>) => unknown);
    const primerFn = (GlyphPrimer as unknown as { type?: (p: Record<string, unknown>) => unknown }).type
      ?? (GlyphPrimer as unknown as (p: Record<string, unknown>) => unknown);

    const plateTree = plateFn({
      ownerSeat: "S04",
      circuits: [SCENE_C_WINE_CIRCUIT, PEER_FILL_CIRCUIT],
    });
    expect(collectVisibleViolations(plateTree)).toEqual([]);

    const tabletTree = tabletFn({
      circuit: SCENE_C_WINE_CIRCUIT,
      eodStockByGood: { wine: 35 },
    });
    expect(collectVisibleViolations(tabletTree)).toEqual([]);

    const primerTree = primerFn({});
    expect(collectVisibleViolations(primerTree)).toEqual([]);
  });
});
