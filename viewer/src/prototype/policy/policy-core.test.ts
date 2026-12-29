import { describe, expect, it } from "vitest";
import type { ObserverEvent } from "../../events.gen";
import type { Run } from "../../load";
import type { Manifest, Snapshot } from "../../types";
import { buildFrameFromRealDay } from "../run-adapter";
import { CURRENT_FRAME_SCHEMA_VERSION, type PolicyRecord, type ResearchDayFrame } from "../types";
import { extractAgentWakeTrace, mergeCircuitEvidenceIntoTrace } from "../wake-trace";
import {
  computeDialScreenMultipliers,
  computeMeDialLayout,
  ME_DIAL_APPLIED_SUNRISE_HEX,
  ME_DIAL_MIN_WORLD_RADIUS,
  ME_DIALS_DRAW_CALL_BUDGET,
  resolvePolicyGateVisual,
} from "./me-dials-3d";
import { compilePolicyCircuit, normalizePolicyId } from "./policy-compiler";
import {
  buildDayPolicyEvidenceIndex,
  collectCrossAgentPeers,
  findConfirmedCartLegsForPolicy,
  isCrossAgentPolicy,
  isDistinctPeerSeat,
  summarizeAgentPolicyEvidence,
} from "./policy-evidence";
import { describePolicy } from "./policy-sentence";

interface NodeFsLike {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc: "utf8"): string;
}
interface NodePathLike {
  resolve(...parts: string[]): string;
  join(...parts: string[]): string;
  dirname(p: string): string;
}
interface NodeUrlLike {
  fileURLToPath(url: string): string;
}

async function loadNodeHelpers(): Promise<{
  fs: NodeFsLike;
  path: NodePathLike;
  repoRoot: string;
}> {
  const fsMod = (await import(/* @vite-ignore */ "node:" + "fs")) as unknown as NodeFsLike;
  const pathMod = (await import(/* @vite-ignore */ "node:" + "path")) as unknown as NodePathLike;
  const urlMod = (await import(/* @vite-ignore */ "node:" + "url")) as unknown as NodeUrlLike;
  const here = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
  const repoRoot = pathMod.resolve(here, "../../../..");
  return { fs: fsMod, path: pathMod, repoRoot };
}

function readJson<T>(fs: NodeFsLike, p: string): T {
  return JSON.parse(fs.readFileSync(p, "utf8")) as T;
}

function readJsonl(fs: NodeFsLike, p: string): ObserverEvent[] {
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, "utf8")
    .split(/\r?\n/)
    .filter((l: string) => l.trim().length > 0)
    .map((l: string) => JSON.parse(l) as ObserverEvent);
}

function loadRealFrame(
  fs: NodeFsLike,
  path: NodePathLike,
  obsDir: string,
  sourceId: string,
  runName: string,
  day: number,
): ResearchDayFrame {
  const pad = String(day).padStart(3, "0");
  const manifest = readJson<Manifest>(fs, path.join(obsDir, "run_manifest.json"));
  const summaryPath = path.join(obsDir, "aggregates", "daily_summary.json");
  const rawSummary = fs.existsSync(summaryPath) ? readJson<unknown>(fs, summaryPath) : [];
  const summary = Array.isArray(rawSummary)
    ? rawSummary
    : Array.isArray((rawSummary as { days?: unknown[] })?.days)
      ? (rawSummary as { days: unknown[] }).days
      : [];
  const snapshot = readJson<Snapshot>(fs, path.join(obsDir, "snapshots", `day-${pad}.json`));
  const events = readJsonl(fs, path.join(obsDir, "events", `day-${pad}.jsonl`));
  const runShim = { manifest, summary } as unknown as Run;
  return buildFrameFromRealDay(sourceId, runName, runShim, day, snapshot, null, events, null);
}

describe("Sprint 3 Policy Core: Compiler, Evidence Joiner & ME Dials", () => {
  it("normalizes owner-qualified policy IDs, maps fill to request_tray (never Castle), and removes the 6-recipient broadcast cap", () => {
    expect(normalizePolicyId("Agent-1/p17")).toBe("p17");
    expect(normalizePolicyId("S04/p_S04_wine")).toBe("p_S04_wine");
    expect(normalizePolicyId("p47")).toBe("p47");

    const seats20 = Array.from({ length: 20 }, (_, i) => `Agent-${i + 1}`);
    const circuit = compilePolicyCircuit({
      ownerSeat: "Agent-1",
      policyId: "Agent-1/p17",
      orderIndex: 2,
      seats: seats20,
      paused: false,
      policy: {
        id: "p17",
        name: "peer_fill_and_call",
        version: 3,
        when: ["and", [">=", ["stock", "bread"], 5], ["<=", ["stock", "bread"], 20]],
        do: [
          ["fill", "bread", 8],
          ["broadcast", "Surplus bread ready"],
        ],
        else: [["deliver", "o1", "bread", 4]],
      },
    });

    expect(circuit.policyId).toBe("p17");
    expect(circuit.trigger).toEqual({
      kind: "stock",
      good: "bread",
      op: "between",
      threshold: 5,
      upperThreshold: 20,
      scope: "stock",
    });
    // Binding R2 ruling: `fill` -> `request_tray`, NEVER Castle!
    expect(circuit.thenBranch[0]?.verb).toBe("fill");
    expect(circuit.thenBranch[0]?.targetKind).toBe("request_tray");
    expect(circuit.thenBranch[0]?.targetSeat).toBeUndefined();
    // Binding R2 ruling: NO 6-recipient cap on broadcast!
    expect(circuit.thenBranch[1]?.verb).toBe("broadcast");
    expect(circuit.thenBranch[1]?.targetSeats?.length).toBe(19);
    // Separate else branch preserved
    expect(circuit.elseBranch[0]?.verb).toBe("deliver");
    expect(circuit.elseBranch[0]?.targetKind).toBe("castle");
    expect(circuit.glyphCoverage).toBe(1);

    // Join fill_msg_id strictly to peer recipient via cause_eid
    const idx = buildDayPolicyEvidenceIndex(
      [
        {
          eid: "d10:e50",
          day: 10,
          phase: "policies",
          type: "policy_fired",
          seat: "Agent-1",
          data: { policy: "Agent-1/p17", branch: "do", outcome: "applied", steps_ok: 2, steps_total: 2 },
        } as unknown as ObserverEvent,
        {
          eid: "d10:e51",
          day: 10,
          phase: "policies",
          cause_eid: "d10:e50",
          type: "action_applied",
          seat: "Agent-1",
          data: { verb: "give", fill_msg_id: "m42" },
        } as unknown as ObserverEvent,
        {
          eid: "d10:e52",
          day: 10,
          phase: "policies",
          cause_eid: "d10:e50",
          type: "resource_flow",
          seat: "Agent-1",
          data: { cause: "give", item: "bread", qty: -6, counterpart: "Agent-3" },
        } as unknown as ObserverEvent,
      ],
      seats20,
      10,
    );
    const effects = idx.effectsByCauseEid.get("d10:e50") ?? [];
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({
      kind: "fill",
      good: "bread",
      qty: 6,
      fromSeat: "Agent-1",
      toSeat: "Agent-3",
      targetKind: "seat",
      causeEid: "d10:e50",
      legId: "d10:e52",
      msgId: "m42",
    });

    // Legacy missing structure renders explicit incomplete-structure tile
    const legacy = compilePolicyCircuit({
      ownerSeat: "Agent-1",
      policyId: "p99",
      orderIndex: 0,
      seats: seats20,
      paused: false,
      policy: null,
    });
    expect(legacy.incompleteStructure).toBe(true);
    expect(legacy.trigger.kind).toBe("sealed");
  });

  it("achieves >= 90% real-run raw S-expr AST coverage across astra-guild-01, neon-guild-01, and openeridu-ziggurat-metro-01", async () => {
    const { fs, path, repoRoot } = await loadNodeHelpers();
    const datasets = [
      {
        name: "astra-guild-01",
        obs: path.join(repoRoot, "runs", "from-e10", "astra-guild-01", "export", "observer"),
        days: [30, 72, 100],
      },
      {
        name: "neon-guild-01",
        obs: path.join(repoRoot, "runs", "from-e10", "neon-guild-01", "export", "observer"),
        days: [30, 70, 100],
      },
      {
        name: "openeridu-ziggurat-metro-01",
        obs: path.join(
          repoRoot,
          "viewer",
          "public",
          "cities",
          "openeridu-ziggurat-metro-01",
          "cache",
          "export",
          "observer",
        ),
        days: [68],
      },
    ];

    let totalPolicies = 0;
    let coverageSum = 0;
    let checkedDatasets = 0;

    for (const ds of datasets) {
      if (!fs.existsSync(ds.obs)) {
        // Local runs/ trajectories are gitignored on fresh clones; tracked public city fixtures must always exist.
        expect(ds.name).not.toBe("openeridu-ziggurat-metro-01");
        continue;
      }
      checkedDatasets++;
      let runPolicies = 0;
      let runCoverageSum = 0;
      for (const day of ds.days) {
        const pad = String(day).padStart(3, "0");
        const snapPath = path.join(ds.obs, "snapshots", `day-${pad}.json`);
        if (!fs.existsSync(snapPath)) continue;
        const manifest = readJson<Manifest>(fs, path.join(ds.obs, "run_manifest.json"));
        const snap = readJson<Snapshot>(fs, snapPath);
        for (const [seat, seatSnap] of Object.entries(snap.seats ?? {})) {
          const mach = seatSnap?.auto?.machine;
          if (!mach?.policies) continue;
          const ordered = mach.policy_order?.length ? mach.policy_order : Object.keys(mach.policies);
          for (let oi = 0; oi < ordered.length; oi++) {
            const pid = ordered[oi]!;
            const pol = mach.policies[pid];
            if (!pol) continue;
            const circuit = compilePolicyCircuit({
              ownerSeat: seat,
              policyId: pid,
              orderIndex: oi,
              policy: pol,
              seats: manifest.seats,
              paused: (mach.paused ?? []).includes(pid),
            });
            runPolicies++;
            runCoverageSum += circuit.glyphCoverage;
            if (circuit.trigger.kind === "stock") {
              expect(circuit.trigger.evalValue).toBeUndefined();
            }
          }
        }
      }
      expect(runPolicies, `${ds.name} should have policies`).toBeGreaterThan(0);
      const meanCov = runCoverageSum / runPolicies;
      expect(meanCov, `${ds.name} mean AST coverage ${(meanCov * 100).toFixed(1)}%`).toBeGreaterThanOrEqual(0.9);
      totalPolicies += runPolicies;
      coverageSum += runCoverageSum;
    }

    expect(checkedDatasets).toBeGreaterThan(0);
    const overallCov = coverageSum / totalPolicies;
    expect(overallCov).toBeGreaterThanOrEqual(0.9);
  });

  it("verifies Acceptance Scene A & B on real astra-guild-01 fixtures (D30->31 and D72->73)", async () => {
    const { fs, path, repoRoot } = await loadNodeHelpers();
    const astraObs = path.join(repoRoot, "runs", "from-e10", "astra-guild-01", "export", "observer");
    if (!fs.existsSync(astraObs)) return;

    // Scene A: D30 -> D31 (`m111` queued->shown + separate `m119` 4-recipient broadcast)
    const d30 = loadRealFrame(fs, path, astraObs, "runs/from-e10/astra-guild-01/export", "astra-guild-01", 30);
    const d31 = loadRealFrame(fs, path, astraObs, "runs/from-e10/astra-guild-01/export", "astra-guild-01", 31);
    expect(d30.frameSchemaVersion).toBe(CURRENT_FRAME_SCHEMA_VERSION);

    const m111_d30 = d30.messages?.find((m) => m.id === "m111");
    const m111_d31 = d31.messages?.find((m) => m.id === "m111");
    expect(m111_d30?.from).toBe("Agent-2");
    expect(m111_d30?.delivery["Agent-4"]).toBe("queued");
    expect(d30.agents.find((a) => a.seat === "Agent-4")?.queuedInboxCount).toBeGreaterThanOrEqual(1);
    expect(m111_d31?.delivery["Agent-4"]).toBe("shown");

    const m119_d31 = d31.messages?.find((m) => m.id === "m119");
    expect(m119_d31?.from).toBe("Agent-4");
    expect(m119_d31?.broadcast).toBe(true);
    expect(m119_d31?.to).toHaveLength(4);
    expect(Object.values(m119_d31?.delivery ?? {}).every((v) => v === "queued")).toBe(true);

    // Scene B: D72 -> D73 (Agent-2 asleep on D72 with applied bakery policy `d72:e156` + queued `m147`, awake on D73 with `m147` shown)
    const d72 = loadRealFrame(fs, path, astraObs, "runs/from-e10/astra-guild-01/export", "astra-guild-01", 72);
    const d73 = loadRealFrame(fs, path, astraObs, "runs/from-e10/astra-guild-01/export", "astra-guild-01", 73);

    const a2_d72 = d72.agents.find((a) => a.seat === "Agent-2")!;
    expect(a2_d72.awake).toBe(false);
    expect(a2_d72.policyFiredTodayCount).toBeGreaterThanOrEqual(1);
    expect(a2_d72.queuedInboxCount).toBeGreaterThanOrEqual(1);

    const p47 = a2_d72.policies.find((p) => p.id === "p47")!;
    expect(p47).toBeDefined();
    expect(p47.outcomeToday).toBe("applied");
    expect(p47.circuit).toBeDefined();
    const e156 = p47.circuit!.evidence.find((e) => e.eventId === "d72:e156");
    expect(e156).toBeDefined();
    expect(e156?.branch).toBe("do");
    expect(e156?.outcome).toBe("applied");
    expect(
      e156?.effects.some(
        (eff) => eff.kind === "build" && eff.targetRole === "bakery" && eff.causeEid === "d72:e156",
      ),
    ).toBe(true);

    const m147_d72 = d72.messages?.find((m) => m.id === "m147");
    const m147_d73 = d73.messages?.find((m) => m.id === "m147");
    expect(m147_d72?.delivery["Agent-2"]).toBe("queued");
    expect(d73.agents.find((a) => a.seat === "Agent-2")?.awake).toBe(true);
    expect(m147_d73?.delivery["Agent-2"]).toBe("shown");
  });

  it("verifies Acceptance Scene C on real openeridu-ziggurat-metro-01 D68 (e469->e470 lit, e471 Harbor unlit, EOD stock never leaked)", async () => {
    const { fs, path, repoRoot } = await loadNodeHelpers();
    const zigguratObs = path.join(
      repoRoot,
      "viewer",
      "public",
      "cities",
      "openeridu-ziggurat-metro-01",
      "cache",
      "export",
      "observer",
    );
    const d68 = loadRealFrame(
      fs,
      path,
      zigguratObs,
      "cities/openeridu-ziggurat-metro-01",
      "openeridu-ziggurat-metro-01",
      68,
    );
    expect(d68.frameSchemaVersion).toBe(CURRENT_FRAME_SCHEMA_VERSION);

    const s04 = d68.agents.find((a) => a.seat === "S04")!;
    expect(s04).toBeDefined();
    expect(s04.stock.wine).toBe(197);
    expect(s04.policyFiredTodayCount).toBe(1);

    const winePol = s04.policies.find((p) => p.id === "p_S04_wine")!;
    expect(winePol).toBeDefined();
    expect(winePol.circuit).toBeDefined();

    // Trigger: wine > 6 with UNKNOWN evaluation-time stock (NEVER 197 EOD stock!)
    const circuit = winePol.circuit!;
    expect(circuit.trigger).toMatchObject({
      kind: "stock",
      good: "wine",
      op: ">",
      threshold: 6,
    });
    if (circuit.trigger.kind === "stock") {
      expect(circuit.trigger.evalValue).toBeUndefined();
    }

    // Action: give S08 4 wine
    expect(circuit.thenBranch).toHaveLength(1);
    expect(circuit.thenBranch[0]).toMatchObject({
      verb: "give",
      targetSeat: "S08",
      targetKind: "seat",
      good: "wine",
      qty: 4,
    });

    // Evidence: e469 applied -> e470 4 wine to S08; independent Harbor sale e471 (35 wine) MUST NOT be joined!
    expect(circuit.evidence).toHaveLength(1);
    expect(circuit.evidence[0]?.eventId).toBe("e469");
    expect(circuit.evidence[0]?.branch).toBe("do");
    expect(circuit.evidence[0]?.outcome).toBe("applied");
    expect(circuit.evidence[0]?.effects).toHaveLength(1);
    expect(circuit.evidence[0]?.effects[0]).toMatchObject({
      kind: "give",
      good: "wine",
      qty: 4,
      fromSeat: "S04",
      toSeat: "S08",
      targetKind: "seat",
      causeEid: "e469",
      legId: "e470",
    });

    // Strict CartLedgerLeg cause_eid join: e470 lit, Harbor sale e471 unlit!
    const confirmedLegs = findConfirmedCartLegsForPolicy(d68.carts, circuit);
    expect(confirmedLegs).toHaveLength(1);
    expect(confirmedLegs[0]?.trip.toSeat).toBe("S08");
    expect(confirmedLegs[0]?.trip.toKind).toBe("agent");
    expect(confirmedLegs[0]?.leg.qty).toBe(4);
    expect(confirmedLegs[0]?.leg.eventId).toBe("e470");
    expect(confirmedLegs[0]?.leg.causeEid).toBe("e469");

    // Verify independent Harbor sale e471 exists in frame.carts as manual/harbor (not caused by e469)
    const harborTrip = d68.carts.find(
      (c) => c.fromSeat === "S04" && c.toKind === "harbor" && c.good === "wine",
    );
    expect(harborTrip).toBeDefined();
    expect(harborTrip?.by).toBe("hand");
    expect(harborTrip?.legs?.some((l) => l.eventId === "e471" && !l.causeEid)).toBe(true);

    // Single authoritative evidence source of truth (Inspector, Plate, and ME Dial MUST agree!)
    const summary = summarizeAgentPolicyEvidence(s04, d68);
    expect(summary.policyCount).toBe(1);
    expect(summary.firedCount).toBe(1);
    expect(summary.refusedCount).toBe(0);
    expect(summary.confirmedEffectCount).toBe(1);
    expect(summary.confirmedCartLegs).toBe(1);
    expect(summary.steps).toHaveLength(1);
    expect(summary.steps[0]?.eventId).toBe("e469");
    expect(summary.steps[0]?.policyId).toBe("p_S04_wine");
    expect(s04.firingsToday).toBe(summary.firedCount);

    // Verify WakeTrace inspector fallback on community runs (`cities/*`) agrees 100% with CircuitPlate!
    const emptyTrace = extractAgentWakeTrace(null, null, "S04", 68);
    const mergedTrace = mergeCircuitEvidenceIntoTrace(emptyTrace, s04, d68);
    expect(mergedTrace.policyCount).toBe(1);
    expect(mergedTrace.steps).toHaveLength(1);
    expect(mergedTrace.steps[0]?.kind).toBe("policy_fired");
    expect(mergedTrace.steps[0]?.policyId).toBe("p_S04_wine");
    expect(mergedTrace.steps[0]?.outcome).toBe("applied");
    expect(mergedTrace.steps[0]?.detail).toContain("4 wine");
    expect(mergedTrace.steps[0]?.detail).toContain("S08");
    expect(mergedTrace.steps[0]?.detail).not.toContain("35");

    // Verify 3D ME Dial layout, sunrise #F2A679 applied tint, screen-aware scaling & 2-draw budget on Ziggurat D68
    expect(ME_DIALS_DRAW_CALL_BUDGET).toBe(2);
    const gateVis = resolvePolicyGateVisual(winePol);
    expect(gateVis.glyphId).toBe("gate-applied");
    expect(gateVis.tintHex).toBe(ME_DIAL_APPLIED_SUNRISE_HEX);
    expect(gateVis.hasConfirmedEffect).toBe(true);

    const anchors = new Map(d68.agents.map((a, idx) => [a.seat, { x: idx * 10, y: 0, z: 0 }]));
    const dialLayout = computeMeDialLayout(d68, anchors, 4.8);
    const s04Ring = dialLayout.rings.find((r) => r.seat === "S04");
    expect(s04Ring).toBeDefined();
    expect(s04Ring!.radius).toBeGreaterThanOrEqual(ME_DIAL_MIN_WORLD_RADIUS);
    const s04Pip = dialLayout.pips.find((p) => p.seat === "S04" && p.policyId === "p_S04_wine");
    expect(s04Pip).toBeDefined();
    expect(s04Pip?.orderIndex).toBe(0);
    expect(s04Pip?.glyphId).toBe("gate-applied");
    expect(s04Pip?.tintHex).toBe(ME_DIAL_APPLIED_SUNRISE_HEX);
    expect(s04Pip?.hasConfirmedEffect).toBe(true);

    const screenMults = computeDialScreenMultipliers({
      baseRadius: s04Ring!.radius,
      basePipSize: s04Pip!.size,
      cameraDistance: 150,
      viewportHeightPx: 1080,
      fovDeg: 45,
      avatarDiscWorldRadius: 4.5,
    });
    // Strict Opus R4 #309 item 9 bound: effective clock-dial radius MUST stay <= 2.2x avatar contact disc!
    expect(screenMults.effectiveRadius).toBeLessThanOrEqual(4.5 * 2.2 + 1e-6);
    expect(screenMults.effectiveRadius).toBeGreaterThanOrEqual(4.5 * 1.85);
    expect(screenMults.pipScaleMult).toBeGreaterThan(0);

    // Astra R3 Smoking-Gun Regression Gate: ZERO reversed-edge GLSL `smoothstep(edge0 >= edge1, x)` in me-dials-3d.ts!
    const dialSrc = fs.readFileSync(
      path.join(repoRoot, "viewer", "src", "prototype", "policy", "me-dials-3d.ts"),
      "utf8",
    );
    const smoothCalls = [...dialSrc.matchAll(/smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,/g)];
    for (const m of smoothCalls) {
      const e0 = Number(m[1]);
      const e1 = Number(m[2]);
      expect(e0, `GLSL smoothstep(${e0}, ${e1}, ...) must have edge0 < edge1`).toBeLessThan(e1);
    }
  });

  it("never counts self-targeted, Citadel, Harbor, or N=1 solo policies as cross-agent, while keeping N>=2 distinct peers", () => {
    const soloSeat = "Agent-1";
    const soloSeats = [soloSeat];
    const duoSeats = ["Agent-1", "Agent-2"];

    const soloPolicies: PolicyRecord[] = [
      // Self-targeted give + tell
      {
        id: "p1",
        seat: soloSeat,
        name: "self_loop",
        version: 1,
        orderIndex: 0,
        whenText: "coin > 0",
        doText: "give self 5 bread",
        elseText: "",
        paused: false,
        firedToday: 1,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "applied" as const,
        inwardSignals: [{ ownerSeat: soloSeat, signalName: "ready", mode: "sig" as const, valueText: "on" }],
        outwardBroadcasts: [{ kind: "tell" as const, name: "tell", targetSeats: [soloSeat], summary: "tell self" }],
        actions: [{ verb: "give", targetSeat: soloSeat, good: "bread", qty: 5, summary: "give self 5 bread", executedToday: true }],
      },
      // Citadel delivery with targetSeat="castle" in both legacy action and circuit op
      {
        id: "p2",
        seat: soloSeat,
        name: "deliver_citadel",
        version: 1,
        orderIndex: 1,
        whenText: "furniture > 0",
        doText: "deliver 4 furniture to castle",
        elseText: "",
        paused: false,
        firedToday: 1,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "applied" as const,
        inwardSignals: [],
        outwardBroadcasts: [{ kind: "signal" as const, name: "ship", targetSeats: ["castle", "harbor"], summary: "notify" }],
        actions: [{ verb: "deliver", targetSeat: "castle", good: "furniture", qty: 4, summary: "deliver 4 furniture to castle", executedToday: true }],
        circuit: {
          schemaVersion: 1,
          policyId: "p2",
          ownerSeat: soloSeat,
          version: 1,
          orderIndex: 1,
          paused: false,
          glyphCoverage: 1,
          trigger: { kind: "always" as const },
          thenBranch: [
            { stepIndex: 0, verb: "deliver", targetKind: "castle" as const, targetSeat: "castle", good: "furniture", qty: 4 },
            { stepIndex: 1, verb: "sell", targetKind: "harbor" as const, targetSeat: "harbor", good: "wine", qty: 3 },
          ],
          elseBranch: [],
          evidence: [],
          firingHistory: [],
        },
      },
      // Even a stray other-seat reference MUST NOT count as cross-agent when N <= 1
      {
        id: "p3",
        seat: soloSeat,
        name: "stray_ref_solo",
        version: 1,
        orderIndex: 2,
        whenText: "always",
        doText: "give Agent-2 1 wood",
        elseText: "",
        paused: false,
        firedToday: 0,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "idle" as const,
        inwardSignals: [],
        outwardBroadcasts: [],
        actions: [{ verb: "give", targetSeat: "Agent-2", good: "wood", qty: 1, summary: "give Agent-2 1 wood", executedToday: false }],
      },
    ];

    // Solo N=1: strictly 0 cross-agent policies!
    expect(soloPolicies.filter((p) => isCrossAgentPolicy(p, soloSeats))).toHaveLength(0);
    expect(soloPolicies.filter((p) => isCrossAgentPolicy(p, 1))).toHaveLength(0);
    for (const p of soloPolicies) {
      expect(collectCrossAgentPeers(p, soloSeats)).toEqual([]);
      expect(collectCrossAgentPeers(p, 1)).toEqual([]);
    }

    // Castle/harbor/self are never distinct peer seats even when N >= 2
    expect(isDistinctPeerSeat("castle", soloSeat, duoSeats)).toBe(false);
    expect(isDistinctPeerSeat("harbor", soloSeat, duoSeats)).toBe(false);
    expect(isDistinctPeerSeat("citadel", soloSeat, duoSeats)).toBe(false);
    expect(isDistinctPeerSeat(soloSeat, soloSeat, duoSeats)).toBe(false);
    expect(isDistinctPeerSeat("Agent-2", soloSeat, soloSeats)).toBe(false);
    expect(isDistinctPeerSeat("Agent-2", soloSeat, duoSeats)).toBe(true);

    // N >= 2: Citadel/Harbor and self policies remain non-cross-agent, while true peer transfer IS cross-agent
    expect(isCrossAgentPolicy(soloPolicies[0]!, duoSeats)).toBe(false);
    expect(isCrossAgentPolicy(soloPolicies[1]!, duoSeats)).toBe(false);
    expect(isCrossAgentPolicy(soloPolicies[2]!, duoSeats)).toBe(true);
    expect(collectCrossAgentPeers(soloPolicies[2]!, duoSeats)).toEqual(["Agent-2"]);

    // Plain-English sentence target for Citadel delivery must resolve to citadel, never seat:"castle"
    const deliverSentence = describePolicy(soloPolicies[1]!, 5, (s) => s);
    expect(deliverSentence.target).toEqual({ kind: "citadel" });
    expect(deliverSentence.actionSteps[0]?.targetSeat).toBeUndefined();
    expect(deliverSentence.actionSteps[1]?.targetSeat).toBeUndefined();

    // Real adapter frame build for a solo N=1 snapshot produces 0 cross-agent policies
    const soloManifest = {
      name: "astra63-contrib-solo-01-a",
      seats: [soloSeat],
      days: 1,
    } as unknown as Manifest;
    const soloSnap = {
      day: 1,
      seats: {
        [soloSeat]: {
          coin: 500,
          stock: { bread: 20, furniture: 10, wine: 10 },
          buildings: [],
          auto: {
            awake: false,
            machine: {
              policy_order: ["p_deliver", "p_sell", "p_self_tell"],
              policies: {
                p_deliver: { id: "p_deliver", name: "deliver_citadel", when: true, do: [["deliver", "o1", "furniture", 4]] },
                p_sell: { id: "p_sell", name: "sell_harbor", when: true, do: [["sell", "t1", "wine", 3]] },
                p_self_tell: { id: "p_self_tell", name: "self_note", when: true, do: [["tell", soloSeat, "note"], ["give", soloSeat, "bread", 2]] },
              },
            },
          },
        },
      },
      orders: {},
      listings: {},
      messages: {},
    } as unknown as Snapshot;
    const soloFrame = buildFrameFromRealDay(
      "astra63-contrib-solo-01-a",
      "astra63-contrib-solo-01-a",
      { manifest: soloManifest, summary: [] } as unknown as Run,
      1,
      soloSnap,
      null,
      [],
      null,
    );
    const frameSeats = soloFrame.agents.map((a) => a.seat);
    expect(frameSeats).toHaveLength(1);
    const soloCrossCount = soloFrame.agents[0]!.policies.filter((p) => isCrossAgentPolicy(p, frameSeats)).length;
    expect(soloCrossCount).toBe(0);
    // Outward broadcasts must not record self as a target seat
    for (const p of soloFrame.agents[0]!.policies) {
      for (const b of p.outwardBroadcasts) {
        expect(b.targetSeats).not.toContain(soloSeat);
      }
    }
  });
});
