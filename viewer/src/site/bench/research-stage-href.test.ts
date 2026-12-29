import { expect, it } from "vitest";
import registry from "../../../public/corpus/bench-registry.json";
import { HEADCOUNT_MODELS } from "../../prototype/platform/headcount-bench-data";
import { findingById, readView } from "../research/runs";
import { researchStageHref } from "./research-stage-href";

it("opens the 3D Research stage of the Explorer, not the editorial page", () => {
  expect(researchStageHref("parity", "/bench")).toBe("/explore?mode=research&finding=parity");
  expect(researchStageHref(undefined, "/bench")).toBe("/explore?mode=research");
  expect(researchStageHref("a&b", "/base/bench")).toBe("/base/explore?mode=research&finding=a%26b");
});

it("opens the city of the model in the row, not the city of another model", () => {
  for (const [slug, runId] of [
    ["beat-parity", "hydrogen-contrib-n20-02"],
    ["parity-neon", "neon-castle-n20-01"],
    ["parity-astra", "astra-castle-n20-02"],
    ["opus-gap", "opus-castle-n20-01"],
  ] as const) {
    const href = researchStageHref(slug, "/bench");
    expect(href).toBe(`/explore?mode=research&finding=parity&run=${runId}&day=100&lens=score`);
    expect(readView(href.split("?")[1]!)).toEqual({ finding: "parity", runId, day: 100, lens: "score" });
  }
});

it("gives every row with a 3D link a run of its own model", () => {
  for (const { inspect, name } of HEADCOUNT_MODELS) {
    if (!inspect || inspect === "archive") continue;
    const view = readView(researchStageHref(inspect, "/bench").split("?")[1]!);
    expect(findingById(view?.finding), name).not.toBeNull();
    expect(registry.runs.find((r) => r.id === view!.runId)?.model, name).toBe(name);
  }
});
