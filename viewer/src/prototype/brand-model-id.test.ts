import { describe, expect, it } from "vitest";
import astra63Manifest from "../../fixtures/s7-astra63-manifest.json";
import { resolveModelBrand } from "./brand";

describe("resolveModelBrand exact model ID fidelity (v12.1.0)", () => {
  it("distinguishes gpt-6.2-astra@medium from gpt-6.3-astra@medium", () => {
    const m62 = resolveModelBrand("gpt-6.2-astra@medium", "astra-castle-n20-02");
    expect(m62.modelName).toBe("GPT-6.2 Astra");

    const requested = astra63Manifest.models["Agent-1"].requested;
    const m63 = resolveModelBrand(requested, astra63Manifest.run_id);
    expect(m63.modelName).toBe("GPT-6.3 Astra");
  });

  it("returns raw ID for unknown model without guessing from run name", () => {
    const unknown = resolveModelBrand("openai/future-model-x@high", "astra-castle-n5-01");
    expect(unknown.modelName).toBe("openai/future-model-x@high");
  });

  it("resolves all 8 other known corpus models accurately", () => {
    expect(resolveModelBrand("gpt-6.2-sol@medium").modelName).toBe("GPT-6.2 Sol");
    expect(resolveModelBrand("gpt-6.1-terra@medium").modelName).toBe("GPT-6.1 Terra");
    expect(resolveModelBrand("claude-opus-5-5@medium").modelName).toBe("Claude Opus 5.5");
    expect(resolveModelBrand("claude-fable-5-2@medium").modelName).toBe("Claude Fable 5.2");
    expect(resolveModelBrand("gemini-4-neon@medium").modelName).toBe("Gemini 4 Neon");
    expect(resolveModelBrand("gemini-4-hydrogen@medium").modelName).toBe("Gemini 4 Hydrogen");
    expect(resolveModelBrand("thinkingmachines/inkling-2-mini").modelName).toBe("Inkling 2 Mini");
    expect(resolveModelBrand("thinkingmachines/inkling-2-small").modelName).toBe("Inkling 2 Small");
  });
});
