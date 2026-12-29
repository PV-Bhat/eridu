import { describe, expect, it } from "vitest";
import { cityIsCovered } from "../../prototype/index";
import { FLAGSHIP_FINDINGS } from "../../prototype/research/findings-catalog";
import { researchExplorerUrl } from "./research-explorer";
import { readView, sceneOf } from "./runs";

describe("the address of the Research Explorer", () => {
  it("names the open finding for each of the seven, and opens the same view again", () => {
    expect(FLAGSHIP_FINDINGS).toHaveLength(7);
    for (const f of FLAGSHIP_FINDINGS) {
      const url = researchExplorerUrl(sceneOf(f), "/explore");
      expect(url).toBe(`/explore?mode=research&finding=${f.id}`);
      expect(readView(url.split("?")[1]!)).toEqual(sceneOf(f));
    }
  });

  it("keeps the mode, and a day or lens that differs from the scene of the finding", () => {
    const moved = { ...sceneOf(FLAGSHIP_FINDINGS[1]!), day: 12, lens: "trade" as const };
    const url = researchExplorerUrl(moved, "/base/explore.html");
    expect(url).toBe("/base/explore?mode=research&finding=capability&day=12&lens=trade");
    expect(readView(url.split("?")[1]!)).toEqual(moved);
    const city = { finding: null, runId: "neon-solo-01-a", day: 7, lens: "score" as const };
    expect(researchExplorerUrl(city, "/explore")).toBe("/explore?mode=research&run=neon-solo-01-a&day=7&lens=score");
  });

  it("lets the city play and write the address only when nothing covers it", () => {
    expect(cityIsCovered("explore", "hub")).toBe(true);
    expect(cityIsCovered("explore", "research")).toBe(true);
    expect(cityIsCovered("explore", "world")).toBe(false);
    // Watch opens with no world parameter, so its mode reads "hub".
    expect(cityIsCovered("watch", "hub")).toBe(false);
  });
});
