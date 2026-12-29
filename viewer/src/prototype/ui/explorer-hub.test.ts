import { describe, expect, it } from "vitest";
import registryJson from "../../../public/corpus/bench-registry.json";
import type { BenchRegistry } from "../../bench/registry";
import { resolveModelBrand } from "../brand";
import type { EnrichedRunOption } from "../index";
import { FAST_START_PACKS } from "../run-adapter";
import { EMPTY_CATALOG_WORLDS, selectFeaturedWorlds } from "./explorer-hub";

const { runs } = registryJson as unknown as BenchRegistry;

describe("Explorer Hub, featured worlds", () => {
  it("shows recorded cities that open without the catalog while the catalog is empty", () => {
    expect(selectFeaturedWorlds([])).toBe(EMPTY_CATALOG_WORLDS);
    expect(EMPTY_CATALOG_WORLDS.length).toBeGreaterThan(0);
    for (const world of EMPTY_CATALOG_WORLDS) {
      const run = runs.find((r) => r.id === world.id)!;
      expect(run, world.id).toMatchObject({ seats: world.agents, d100Score: world.finalScore, framing: "standard" });
      expect(resolveModelBrand(run.modelId, run.id), world.id).toMatchObject({ labId: world.labId, modelShort: world.modelShort });
      expect(FAST_START_PACKS[world.id], world.id).toBe(run.packPath);
      expect(run.packPath).toMatch(/^\/runs\/packs\//);
    }
  });

  it("prefers the GPT-6.3 Astra team of 20 and keeps one city per lab", () => {
    const row = (name: string, labId: string) =>
      ({ id: `runs/${name}/export`, name, kind: "real", labId, agents: 20, finalScore: 1, isSmoke: false }) as unknown as EnrichedRunOption;
    const picked = selectFeaturedWorlds([
      row("sol-castle-n20-01", "openai"),
      row("neon-castle-n20-01", "google"),
      row("astra63-castle-n20-01", "openai"),
      row("opus56-castle-n20-01", "anthropic"),
    ]);
    expect(picked.slice(0, 3).map((r) => r.id)).toEqual([
      "runs/astra63-castle-n20-01/export",
      "runs/opus56-castle-n20-01/export",
      "runs/neon-castle-n20-01/export",
    ]);
  });
});
