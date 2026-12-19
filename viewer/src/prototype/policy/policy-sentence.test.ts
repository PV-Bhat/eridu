import { describe, expect, it } from "vitest";
import { buildFrameFromRealDay } from "../run-adapter";
import type { Manifest, Snapshot } from "../../types";
import type { Run } from "../../load";
import { REAL_ACTION_VERB_NAMES } from "./policy-glyphs";
import {
  describeActionOp,
  describePolicy,
  formatCompareOp,
  formatEmptyEvidenceMessage,
  formatPolicyOutcomeLabel,
  humanizeSExpr,
  sentenceCasePolicyTitle,
} from "./policy-sentence";
import { compilePolicyCircuit } from "./policy-compiler";
import type { PolicyCompareOp, PolicyRecord } from "../types";

function makeRecord(overrides: Partial<PolicyRecord> = {}): PolicyRecord {
  return {
    id: "p4",
    seat: "Agent-17",
    name: "construction_stock",
    version: 1,
    orderIndex: 3,
    whenText: "timber > 8",
    doText: "deliver 12 timber to castle",
    elseText: "",
    paused: false,
    firedToday: 1,
    refusedToday: 0,
    loopPassesToday: 0,
    outcomeToday: "applied",
    inwardSignals: [],
    outwardBroadcasts: [],
    actions: [],
    ...overrides,
  };
}

describe("policy-sentence", () => {
  it("translates every comparator into plain English", () => {
    const expected: Record<PolicyCompareOp, string> = {
      "<": "is below",
      ">": "is above",
      ">=": "is at least",
      "<=": "is at most",
      "==": "equals",
      "!=": "does not equal",
      between: "is between",
    };
    for (const [op, phrase] of Object.entries(expected)) {
      expect(formatCompareOp(op as PolicyCompareOp)).toBe(phrase);
    }
  });

  it("provides a plain-English template for all 25 verbs in REAL_ACTION_VERB_NAMES", () => {
    const goods = new Set<string>();
    const seatName = (s: string) => `Seat(${s})`;
    for (const verb of REAL_ACTION_VERB_NAMES) {
      const step = describeActionOp(
        {
          stepIndex: 0,
          verb,
          good: "timber",
          qty: 6,
          targetSeat: "Agent-4",
          targetRole: "bakery",
          signalName: "need_bread",
          value: 1,
        },
        seatName,
        goods,
      );
      expect(step.text.length).toBeGreaterThan(3);
      expect(step.text).not.toContain("...");
      expect(step.text).not.toContain("…");
      expect(step.verbGlyphId).toBe(`verb-${verb}`);
    }
  });

  it("passes unrecognised verbs and sealed predicates through unchanged", () => {
    const rec = makeRecord({
      whenText: "custom_weird_expr(foo, bar)",
      doText: "mystery_verb(42)",
      circuit: {
        schemaVersion: 1,
        ownerSeat: "Agent-17",
        policyId: "p4",
        version: 1,
        orderIndex: 3,
        trigger: { kind: "sealed", rawOp: "custom_weird_expr(foo, bar)", rawExpr: "custom_weird_expr(foo, bar)" },
        thenBranch: [{ stepIndex: 0, verb: "mystery_verb", rawOp: "mystery_verb(42)" }],
        elseBranch: [],
        paused: false,
        evidence: [],
        firingHistory: [],
        glyphCoverage: 0,
      },
    });
    const out = describePolicy(rec, 36);
    expect(out.when).toBe("custom_weird_expr(foo, bar)");
    expect(out.action).toBe("mystery_verb(42)");
  });

  it("limits collapsed condition to first two clauses with exact moreConditions count and no ellipsis", () => {
    const rec = makeRecord({
      circuit: {
        schemaVersion: 1,
        ownerSeat: "Agent-17",
        policyId: "p4",
        version: 1,
        orderIndex: 3,
        trigger: {
          kind: "and",
          children: [
            { kind: "stock", good: "timber", op: ">", threshold: 8 },
            { kind: "market", field: "has_listing", good: "bread" },
            { kind: "order", field: "open", good: "bricks" },
            { kind: "metric", metric: "coin", op: ">=", threshold: 50 },
          ],
        },
        thenBranch: [{ stepIndex: 0, verb: "deliver", good: "timber", qty: 12, targetKind: "castle" }],
        elseBranch: [],
        paused: false,
        evidence: [
          {
            eventId: "e1",
            day: 36,
            branch: "do",
            outcome: "applied",
            effects: [{ kind: "deliver", good: "timber", qty: 12, targetKind: "castle", causeEid: "e1" }],
          },
        ],
        firingHistory: [36],
        glyphCoverage: 1,
      },
    });

    const out = describePolicy(rec, 36);
    expect(out.when).toBe("timber is above 8 and bread is listed on the market");
    expect(out.moreConditions).toBe(2);
    expect(out.whenClauses).toHaveLength(4);
    expect(out.when).not.toContain("…");
    expect(out.action).toBe("deliver 12 timber to the Citadel");
    expect(out.target).toEqual({ kind: "citadel" });
    expect(out.outcome).toEqual({ kind: "fired", count: 1 });
    expect(out.evidence).toEqual([{ text: "Delivered 12 timber to the Citadel", ok: true }]);
  });

  it("maps every outcome state honestly and reports failed step evidence", () => {
    const refused = describePolicy(
      makeRecord({
        firedToday: 0,
        refusedToday: 2,
        outcomeToday: "refused",
        reasonToday: "not enough coin",
        circuit: {
          schemaVersion: 1,
          ownerSeat: "Agent-17",
          policyId: "p4",
          version: 1,
          orderIndex: 3,
          trigger: { kind: "always" },
          thenBranch: [{ stepIndex: 0, verb: "build", targetRole: "bakery" }],
          elseBranch: [],
          paused: false,
          evidence: [
            {
              eventId: "e2",
              day: 36,
              branch: "do",
              outcome: "refused",
              failedStep: 1,
              reasonCode: "insufficient_coin",
              effects: [],
            },
          ],
          firingHistory: [],
          glyphCoverage: 1,
        },
      }),
      36,
    );
    expect(refused.outcome).toEqual({ kind: "refused", count: 2, reason: "not enough coin" });
    expect(formatPolicyOutcomeLabel(refused.outcome)).toBe("Refused ×2");
    expect(refused.evidence).toEqual([{ text: "Step 2 failed: not enough coin", ok: false }]);

    const idle = describePolicy(makeRecord({ firedToday: 0, refusedToday: 0, outcomeToday: "idle" }), 36);
    expect(idle.outcome).toEqual({ kind: "idle", count: 0 });
    expect(formatPolicyOutcomeLabel(idle.outcome)).toBe("Idle");

    const paused = describePolicy(makeRecord({ paused: true, firedToday: 0, refusedToday: 0, outcomeToday: "idle" }), 36);
    expect(paused.outcome).toEqual({ kind: "paused", count: 0 });
    expect(formatPolicyOutcomeLabel(paused.outcome)).toBe("Paused");

    const partial = describePolicy(makeRecord({ firedToday: 1, refusedToday: 0, outcomeToday: "partial" }), 36);
    expect(partial.outcome.kind).toBe("partial");
    expect(formatPolicyOutcomeLabel(partial.outcome)).toBe("Partly fired");
  });

  it("normalizes phrasing ('its X' and houses need) and sentence-cases titles", () => {
    const out = describePolicy(
      makeRecord({
        whenText: "its bread < 2 × its houses' need of bread",
        doText: "list 5 cloth on market",
      }),
      36,
    );
    expect(out.when).toContain("bread is below twice what its houses need of bread");
    expect(sentenceCasePolicyTitle("CONSTRUCTION_STOCK")).toBe("Construction stock");
    expect(sentenceCasePolicyTitle("p4_supply_orders")).toBe("Supply orders");
  });

  it("never leaks raw JSON AST arrays (range / if / comparator / or) into policy sentences", () => {
    const loopRec = makeRecord({
      whenText: "always",
      doText: "",
      circuit: {
        schemaVersion: 1,
        ownerSeat: "Agent-17",
        policyId: "p9",
        version: 1,
        orderIndex: 8,
        trigger: { kind: "always" },
        thenBranch: [
          { stepIndex: 0, verb: "range", sealed: true, rawOp: ["range", 3] },
          { stepIndex: 1, verb: "==", sealed: true, rawOp: ["==", ["var", "i"], 2] },
          { stepIndex: 2, verb: "<", sealed: true, rawOp: ["<", ["day"], 97] },
          { stepIndex: 3, verb: "or", sealed: true, rawOp: ["or", [">=", ["stock", "clay"], 10], [">=", ["stock", "bricks"], 4]] },
          { stepIndex: 4, verb: "build", targetRole: "kiln" },
          { stepIndex: 5, verb: "deliver", good: "bricks", qty: 8, targetKind: "castle" },
        ],
        elseBranch: [],
        paused: false,
        evidence: [],
        firingHistory: [],
        glyphCoverage: 0.7,
      },
    });
    const out = describePolicy(loopRec, 36);
    expect(out.when).not.toContain('["');
    expect(out.action).not.toContain('["');
    expect(out.when).toContain("day is below 97");
    expect(out.when).toContain("clay is at least 10 or bricks is at least 4");
    expect(out.action).toBe("build a kiln, then deliver 8 bricks to the Citadel");
    for (const c of out.whenClauses) expect(c.text).not.toContain('["');
    for (const s of out.actionSteps) expect(s.text).not.toContain('["');
  });

  it("produces zero raw JSON array brackets across real corpus policy records", async () => {
    const fs = (await import(/* @vite-ignore */ "node:" + "fs")) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: "utf8"): string;
    };
    const path = (await import(/* @vite-ignore */ "node:" + "path")) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
      dirname(p: string): string;
    };
    const url = (await import(/* @vite-ignore */ "node:" + "url")) as {
      fileURLToPath(u: string): string;
    };
    const here = path.dirname(url.fileURLToPath(import.meta.url));
    const repoRoot = path.resolve(here, "../../../..");
    const candidates = [
      { dir: path.join(repoRoot, "runs", "astra-castle-n20-01", "export", "observer"), day: 36, name: "astra-castle-n20-01" },
      { dir: path.join(repoRoot, "runs", "from-e10", "astra-guild-01", "export", "observer"), day: 30, name: "astra-guild-01" },
      { dir: path.join(repoRoot, "runs", "from-e10", "neon-guild-01", "export", "observer"), day: 30, name: "neon-guild-01" },
      {
        dir: path.join(repoRoot, "viewer", "public", "cities", "openeridu-ziggurat-metro-01", "cache", "export", "observer"),
        day: 68,
        name: "openeridu-ziggurat-metro-01",
      },
    ];
    let checked = 0;
    for (const cand of candidates) {
      const pad = String(cand.day).padStart(3, "0");
      const manifestPath = path.join(cand.dir, "run_manifest.json");
      const snapPath = path.join(cand.dir, "snapshots", `day-${pad}.json`);
      if (!fs.existsSync(manifestPath) || !fs.existsSync(snapPath)) continue;
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
      const snap = JSON.parse(fs.readFileSync(snapPath, "utf8")) as Snapshot;
      const runShim = { manifest, summary: [] } as unknown as Run;
      const frame = buildFrameFromRealDay(
        `runs/${cand.name}/export`,
        cand.name,
        runShim,
        cand.day,
        snap,
        null,
        [],
        null,
      );
      for (const ag of frame.agents) {
        for (const p of ag.policies) {
          const sent = describePolicy(p, cand.day);
          checked++;
          expect(sent.when, `${cand.name} ${ag.seat}/${p.id} when`).not.toContain('["');
          expect(sent.action, `${cand.name} ${ag.seat}/${p.id} action`).not.toContain('["');
          for (const cl of sent.whenClauses) expect(cl.text).not.toContain('["');
          for (const st of sent.actionSteps) expect(st.text).not.toContain('["');
          for (const es of sent.elseSteps) expect(es.text).not.toContain('["');
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("humanizes Ruby #4 Construction stock, #11 Expand workforce, #27 Expand industry, and empty-effects fired evidence cleanly", () => {
    // 1. Ruby #4 Construction stock: monument(market) + for-loop top-up bricks & timber toward 30 when below 20
    const ruby4 = describePolicy(
      makeRecord({
        id: "p4",
        name: "construction_stock",
        whenText: "monument(market)",
        doText:
          "for i range(2) let(good, if var(i) = 0 then bricks else timber); if its var(good) < 20 then for(seller, listings(var(good)), if its var(good) ≥ 30 then break() else nothing; if listing(var(seller), var(good)) > 0 then take(var(seller), var(good), 30 − its var(good)) else nothing) else nothing",
        firedToday: 1,
        outcomeToday: "applied",
        circuit: {
          schemaVersion: 1,
          ownerSeat: "Agent-17",
          policyId: "p4",
          version: 1,
          orderIndex: 3,
          trigger: { kind: "sealed", rawOp: "monument", rawExpr: ["monument", "market"] },
          thenBranch: [{ stepIndex: 0, verb: "take", dynamicQty: true, targetKind: "market" }],
          elseBranch: [],
          paused: false,
          evidence: [],
          firingHistory: [36],
          glyphCoverage: 0.8,
        },
      }),
      36,
    );
    expect(ruby4.when).toBe("the market monument is open");
    expect(ruby4.when).not.toContain("monument(");
    expect(ruby4.action).toBe("top up bricks and timber toward 30 from the market when below 20");
    expect(ruby4.outcome).toEqual({ kind: "fired", count: 1 });
    expect(formatEmptyEvidenceMessage(ruby4.outcome, 36)).toBe(
      "Fired ×1 today (no separate transfer event recorded)",
    );
    expect(formatEmptyEvidenceMessage({ kind: "unknown", count: 0 }, 36)).toBe(
      "No execution record for this day",
    );

    // 2. Ruby #11 Expand workforce: count(house) > 0 AND pending(house) == 0 must NEVER contradict each other
    const ruby11Circuit = compilePolicyCircuit({
      ownerSeat: "Agent-17",
      policyId: "p11",
      orderIndex: 10,
      seats: ["Agent-17"],
      paused: false,
      policy: {
        when: ["and", [">", ["count", "house"], 0], ["==", ["pending", "house"], 0], ["can_afford", "house", 2]],
        do: [["upgrade", "house"]],
      },
    });
    const ruby11 = describePolicy(
      makeRecord({
        id: "p11",
        name: "expand_workforce",
        whenText: "count(house) > 0 and pending(house) == 0 and can_afford(house, 2)",
        doText: "upgrade house",
        circuit: ruby11Circuit,
      }),
      36,
    );
    expect(ruby11.when).toBe("has a house and no pending house builds");
    expect(ruby11.when).not.toContain("house buildings is above 0 and house buildings equals 0");
    expect(ruby11.whenClauses[2]?.text).toBe("can afford a level-2 house");

    // 2b. Pre-packed legacy .epack circuit (no censusOp stored) MUST STILL avoid "has a house and no houses"!
    const ruby11Packed = describePolicy(
      makeRecord({
        id: "p11",
        name: "expand_workforce",
        whenText: "count(house) > 0 and pending(house) = 0 and count_ge(house, 2) = 0 and free_workers ≤ 2",
        doText: "upgrade house",
        circuit: {
          schemaVersion: 1,
          ownerSeat: "Agent-17",
          policyId: "p11",
          version: 1,
          orderIndex: 10,
          trigger: {
            kind: "and",
            children: [
              { kind: "census", field: "buildings", role: "house", op: ">", threshold: 0 },
              { kind: "census", field: "buildings", role: "house", op: "==", threshold: 0 },
              { kind: "census", field: "buildings", role: "house", op: "==", threshold: 0 },
              { kind: "metric", metric: "free_workers", op: "<=", threshold: 2 },
            ],
          },
          thenBranch: [{ stepIndex: 0, verb: "upgrade", targetRole: "house" }],
          elseBranch: [],
          paused: false,
          evidence: [],
          firingHistory: [36],
          glyphCoverage: 1,
        },
      }),
      36,
    );
    expect(ruby11Packed.when).toBe("has a house and no pending house builds");
    expect(ruby11Packed.moreConditions).toBe(2);
    expect(ruby11Packed.whenClauses[2]?.text).toBe("no level-2+ houses");
    expect(ruby11Packed.whenClauses[3]?.text).toBe("free workers is at most 2");
    expect(ruby11Packed.when).not.toContain("has a house and no houses");

    // 2c. Two-argument count(role, level) form in Ruby #11 and #12 (both fresh AST and whenText)
    const ruby11TwoArgCircuit = compilePolicyCircuit({
      ownerSeat: "Agent-17",
      policyId: "p11",
      orderIndex: 10,
      seats: ["Agent-17"],
      paused: false,
      policy: {
        when: ["and", [">", ["count", "house", 1], 0], ["==", ["count", "house", 2], 0]],
        do: [["upgrade", "house"]],
      },
    });
    const ruby11TwoArg = describePolicy(
      makeRecord({
        id: "p11",
        name: "expand_workforce",
        whenText: "count(house, 1) > 0 and count(house, 2) = 0",
        doText: "upgrade house",
        circuit: ruby11TwoArgCircuit,
      }),
      36,
    );
    expect(ruby11TwoArg.when).toBe("has a level-1 house and no level-2 houses");

    const ruby12TwoArgCircuit = compilePolicyCircuit({
      ownerSeat: "Agent-17",
      policyId: "p12",
      orderIndex: 11,
      seats: ["Agent-17"],
      paused: false,
      policy: {
        when: ["and", ["==", ["count", "house", 2], 0], ["==", ["count", "house", 3], 0]],
        do: [["build", "house"]],
      },
    });
    const ruby12TwoArg = describePolicy(
      makeRecord({
        id: "p12",
        name: "next_house",
        whenText: "count(house, 2) = 0 and count(house, 3) = 0",
        doText: "build house",
        circuit: ruby12TwoArgCircuit,
      }),
      36,
    );
    expect(ruby12TwoArg.when).toBe("no level-2 houses and no level-3 houses");

    // Also verify whenText-only fallback for two-arg count(role, level)
    const ruby11TextOnly = describePolicy(
      makeRecord({
        id: "p11",
        name: "expand_workforce",
        whenText: "count(house, 1) > 0 and count(house, 2) = 0",
        doText: "upgrade house",
        circuit: undefined,
      }),
      36,
    );
    expect(ruby11TextOnly.when).toBe("has a level-1 house and no level-2 houses");

    // 3. Ruby #27 Expand industry: castle_level, count_ge(winery, 1), pending(winery), listing_avail(bread)
    const ruby27 = describePolicy(
      makeRecord({
        id: "p27",
        name: "expand_industry",
        whenText: "",
        doText: "",
        circuit: {
          schemaVersion: 1,
          ownerSeat: "Agent-17",
          policyId: "p27",
          version: 1,
          orderIndex: 26,
          trigger: { kind: "always" },
          thenBranch: [
            {
              stepIndex: 0,
              verb: "and",
              sealed: true,
              rawOp: [
                "and",
                [">=", ["castle_level"], 2],
                ["==", ["count_ge", "winery", 1], 0],
                ["==", ["pending", "winery"], 0],
                [">", ["listing_avail", "bread"], 0],
              ],
            },
            { stepIndex: 1, verb: "build", targetRole: "winery" },
          ],
          elseBranch: [],
          paused: false,
          evidence: [],
          firingHistory: [],
          glyphCoverage: 0.7,
        },
      }),
      36,
    );
    expect(ruby27.when).toContain("Citadel level is at least 2");
    expect(ruby27.when).toContain("no level-1+ wineries");
    expect(ruby27.when).toContain("no pending winery builds");
    expect(ruby27.when).toContain("bread is listed on the market");
    expect(ruby27.when).not.toContain("count ge");
    expect(ruby27.when).not.toContain("listing avail");
    expect(ruby27.when).not.toContain("castle level");
  });

  it("humanizes modulo S-expressions and text without raw '% day 2 equals 0' leaks", () => {
    expect(humanizeSExpr(["==", ["%", "day", 2], 0])).toBe("every 2 days");
    expect(humanizeSExpr(["==", ["%", ["day"], 3], 0])).toBe("every 3 days");
    expect(humanizeSExpr(["==", ["%", "day", 2], 1])).toBe("on odd days");
    expect(humanizeSExpr(["!=", ["%", "day", 2], 0])).toBe("on odd days");
    expect(humanizeSExpr(["!=", ["%", "day", 4], 0])).toBe("except every 4 days");
    expect(humanizeSExpr(["%", "day", 4])).toBe("remainder of day ÷ 4");

    const rec = makeRecord({
      whenText: "",
      circuit: {
        schemaVersion: 1,
        ownerSeat: "Agent-17",
        policyId: "p19",
        version: 1,
        orderIndex: 18,
        trigger: { kind: "sealed", rawOp: "==", rawExpr: ["==", ["%", "day", 2], 0] },
        thenBranch: [{ stepIndex: 0, verb: "deliver", good: "grain", qty: 4, targetKind: "castle" }],
        elseBranch: [],
        paused: false,
        evidence: [],
        firingHistory: [],
        glyphCoverage: 1,
      },
    });
    const out = describePolicy(rec, 36);
    expect(out.when).toBe("every 2 days");
    expect(out.when).not.toContain("%");

    const textOnly = describePolicy(makeRecord({ whenText: "day % 5 == 0", circuit: undefined }), 36);
    expect(textOnly.when).toBe("every 5 days");
  });
});
