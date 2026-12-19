import { describe, expect, it } from "vitest";
import agentStageTpl from "../../../../../skills/eridu-video-director/templates/sprint3-agent-stage.json";
import visualPoliciesTpl from "../../../../../skills/eridu-video-director/templates/sprint3-visual-policies.json";
import {
  evaluateStoryboardAtTime,
  getStoryboardDurationSec,
  validateStoryboard,
  type EriduStoryboardV1,
} from "../../storyboard";

describe("Sprint 3 cinema storyboard & template gates", () => {
  it("validates sprint3-agent-stage.json (Scene A/B + Curtain Wipe city->agents)", () => {
    const res = validateStoryboard(agentStageTpl);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const sb = res.storyboard;
    expect(sb.runId).toBe("runs/from-e10/astra-guild-01/export");
    expect(getStoryboardDurationSec(sb)).toBeGreaterThan(0);

    // Midpoint of curtain shot (shot 1: t=4..9 -> t=6.5)
    const curtainMid = evaluateStoryboardAtTime(sb, 6.5);
    expect(curtainMid.curtain.enabled).toBe(true);
    expect(curtainMid.curtain.leftView).toBe("city");
    expect(curtainMid.curtain.rightView).toBe("agents");
    expect(curtainMid.curtain.x).toBeCloseTo(0.5, 2);
    expect(curtainMid.stageFlows).toEqual({ mask: 3, harborSales: false });

    // Scene A (D30 -> D31)
    const sceneAD30 = evaluateStoryboardAtTime(sb, 9.5);
    const sceneAD31 = evaluateStoryboardAtTime(sb, 14.0 - 0.01);
    expect(sceneAD30.view).toBe("agents");
    expect(sceneAD30.day).toBe(30);
    expect(sceneAD31.day).toBe(31);
    expect(sceneAD30.stageFocusSeat).toBe("Agent-4");

    // Scene B (D72 -> D73)
    const sceneBD72 = evaluateStoryboardAtTime(sb, 14.5);
    const sceneBD73 = evaluateStoryboardAtTime(sb, 20.0 - 0.01);
    expect(sceneBD72.day).toBe(72);
    expect(sceneBD73.day).toBe(73);
    expect(sceneBD72.stageFocusSeat).toBe("Agent-2");
  });

  it("validates sprint3-visual-policies.json (Scene C: S04 e469->e470, Harbor e471 dark)", () => {
    const res = validateStoryboard(visualPoliciesTpl);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const sb = res.storyboard;
    expect(sb.runId).toBe("cities/openeridu-ziggurat-metro-01/cache/export");

    const dialShot = evaluateStoryboardAtTime(sb, 5.0);
    expect(dialShot.view).toBe("policies");
    expect(dialShot.day).toBe(68);
    expect(dialShot.policyPlateSeat).toBe("S04");
    expect(dialShot.policyCircuitId).toBe("e469");
    expect(dialShot.stageFlows?.harborSales).toBe(false);
    // Bitmask 36 = ME_DIALS (32) | AGENT_TRADE (4), with CASTLE_DELIVERIES (8) off
    expect(dialShot.stageFlows?.mask).toBe(36);
  });

  it("rejects out-of-range stageFlows bitmask and unknown keys with Levenshtein hints", () => {
    const bad: Partial<EriduStoryboardV1> & Record<string, unknown> = {
      version: 1,
      title: "Bad S3",
      shots: [
        {
          id: "s1",
          durationSec: 4,
          day: 10,
          view: "agents",
          camera: { kind: "orbit", target: "world" },
          stageFlow: { mask: 3 }, // typo -> should suggest stageFlows
          stageFlows: { mask: 99, harborSales: "no" as unknown as boolean },
          policyPlateSea: "S04", // typo (dist=1) -> should suggest policyPlateSeat
        } as unknown as EriduStoryboardV1["shots"][number],
      ],
    };
    const res = validateStoryboard(bad);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.some((e) => e.includes("did you mean 'stageFlows'"))).toBe(true);
    expect(res.errors.some((e) => e.includes("did you mean 'policyPlateSeat'"))).toBe(true);
    expect(res.errors.some((e) => e.includes("stageFlows.mask"))).toBe(true);
    expect(res.errors.some((e) => e.includes("stageFlows.harborSales"))).toBe(true);
  });
});
