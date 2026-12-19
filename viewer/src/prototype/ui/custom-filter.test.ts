import { describe, expect, it } from "vitest";
import {
  CUSTOM_FILTER_PRESETS,
  CUSTOM_FILTER_PRESET_IDS,
  DEFAULT_CUSTOM_FILTER,
  FIRST_OPEN_CUSTOM_FILTER_PRESET,
  SIGNAL_CHANNEL_KEYS,
  applyCustomFilterPreset,
  computeAgentAutomationPct,
  createCustomFilter,
  customFilterToLayers,
  customFilterToSignalFilter,
  describeCustomFilterSummary,
  deserializeCustomFilter,
  fromStoryboardCustomFilter,
  levenshteinDistance,
  matchesCustomFilterAgent,
  openCustomFilterFirstTime,
  resolveCustomFilterPatch,
  serializeCustomFilter,
  suggestNearestKey,
  validateCustomFilterPatch,
  type SignalChannelKey,
} from "./custom-filter-model";

describe("custom-filter-model (pure, zero JSX/CSS)", () => {
  it("starts disabled with all 5 canonical signal channels on", () => {
    expect(DEFAULT_CUSTOM_FILTER.version).toBe(1);
    expect(DEFAULT_CUSTOM_FILTER.enabled).toBe(false);
    expect(DEFAULT_CUSTOM_FILTER.dimBackground).toBe(0.5);
    expect(DEFAULT_CUSTOM_FILTER.layers.signalChannels).toEqual({
      direct: true,
      order: true,
      market: true,
      trader: true,
      self: true,
    });
  });

  it("round-trips deterministic compact JSON", () => {
    const cfg = createCustomFilter({
      enabled: true,
      presetId: "policy_engine",
      selectedSeats: ["seat-b", "seat-a", "seat-a"],
      dimBackground: 0.72,
      layers: {
        policyHeat: true,
        policyIntensityMin: 0.35,
        tradeCorridors: true,
        tradePathMode: "streets",
        tradeGood: "grain",
        signalChannels: {
          direct: true,
          order: false,
          market: true,
          trader: false,
          self: true,
        },
      },
      thresholds: { minWealth: 400, minAutomationPct: 50 },
    });

    const json1 = serializeCustomFilter(cfg);
    const parsed = deserializeCustomFilter(json1);
    const json2 = serializeCustomFilter(parsed);

    expect(json1).toBe(json2);
    expect(parsed.selectedSeats).toEqual(["seat-a", "seat-b"]);
    expect(parsed.layers.tradeGood).toBe("grain");
    expect(parsed.layers.tradePathMode).toBe("streets");
    expect(parsed.thresholds).toEqual({ minWealth: 400, minAutomationPct: 50 });
  });

  it("satisfies Gate G-U3 JSON round-trip deep-equality across all presets, seat arrays, channel subsets, and thresholds", () => {
    const seatSets = [[], ["seat-a"], ["seat-a", "seat-b", "seat-c"]];
    const thresholds = [
      { minWealth: null, minAutomationPct: null },
      { minWealth: 250, minAutomationPct: null },
      { minWealth: 1200, minAutomationPct: 65 },
    ];

    for (const preset of CUSTOM_FILTER_PRESETS) {
      for (const seats of seatSets) {
        for (const th of thresholds) {
          for (const ch of SIGNAL_CHANNEL_KEYS) {
            const channelOverrides: Record<SignalChannelKey, boolean> = {
              direct: ch === "direct",
              order: ch === "order",
              market: ch === "market",
              trader: ch === "trader",
              self: ch === "self",
            };
            const base = applyCustomFilterPreset(preset.id);
            const cfg = createCustomFilter({
              ...base,
              selectedSeats: [...seats].sort(),
              layers: {
                ...base.layers,
                signalChannels: channelOverrides,
              },
              thresholds: th,
            });
            const roundTripped = deserializeCustomFilter(serializeCustomFilter(cfg));
            expect(roundTripped).toEqual(cfg);
          }
        }
      }
    }
  });

  it("applies signal_nerves on first-time open when untouched, and preserves existing choices", () => {
    const first = openCustomFilterFirstTime(null);
    expect(first.enabled).toBe(true);
    expect(first.presetId).toBe(FIRST_OPEN_CUSTOM_FILTER_PRESET);
    expect(first.layers.signals).toBe(true);

    const untouched = openCustomFilterFirstTime(DEFAULT_CUSTOM_FILTER);
    expect(untouched.presetId).toBe("signal_nerves");

    const custom = createCustomFilter({
      enabled: true,
      presetId: "trade_wealth",
      selectedSeats: ["seat-9"],
      layers: { tradeCorridors: true },
    });
    expect(openCustomFilterFirstTime(custom)).toEqual(custom);
  });

  it("resolves unified StoryboardCustomFilterPatch cleanly", () => {
    const resolved = resolveCustomFilterPatch({
      preset: "policy_engine",
      selectedSeats: ["seat-2"],
      layers: {
        tradeCorridors: true,
        tradeGood: "wine",
      },
      thresholds: { minWealth: 750 },
    });
    expect(resolved.enabled).toBe(true);
    expect(resolved.presetId).toBe("policy_engine");
    expect(resolved.selectedSeats).toEqual(["seat-2"]);
    expect(resolved.layers.policyHeat).toBe(true);
    expect(resolved.layers.tradeCorridors).toBe(true);
    expect(resolved.layers.tradeGood).toBe("wine");
    expect(resolved.thresholds.minWealth).toBe(750);
  });

  it("never throws on malformed JSON and clamps out-of-range numeric fields", () => {
    expect(deserializeCustomFilter("{broken json").enabled).toBe(false);
    expect(deserializeCustomFilter(null)).toEqual(DEFAULT_CUSTOM_FILTER);
    expect(deserializeCustomFilter(42)).toEqual(DEFAULT_CUSTOM_FILTER);

    const clamped = deserializeCustomFilter({
      enabled: true,
      dimBackground: 5.5,
      layers: {
        policyIntensityMin: -1,
        tradeGood: "unobtanium",
      },
      thresholds: {
        minWealth: -20,
        minAutomationPct: 180,
      },
    });
    expect(clamped.dimBackground).toBe(0.9);
    expect(clamped.layers.policyIntensityMin).toBe(0);
    expect(clamped.layers.tradeGood).toBe("");
    expect(clamped.thresholds.minWealth).toBe(0);
    expect(clamped.thresholds.minAutomationPct).toBe(100);
  });

  it("applies all 4 curated presets cleanly and preserves seats for spotlight", () => {
    expect(CUSTOM_FILTER_PRESETS.map((p) => p.id)).toEqual([
      "trade_wealth",
      "signal_nerves",
      "policy_engine",
      "agent_spotlight",
    ]);

    const withSeats = createCustomFilter({ enabled: true, selectedSeats: ["alpha"] });
    const spotlight = applyCustomFilterPreset("agent_spotlight", withSeats);
    expect(spotlight.enabled).toBe(true);
    expect(spotlight.presetId).toBe("agent_spotlight");
    expect(spotlight.selectedSeats).toEqual(["alpha"]);
    expect(spotlight.dimBackground).toBe(0.78);
  });

  it("keeps deprecated fromStoryboardCustomFilter shim working for legacy inputs", () => {
    const adapted = fromStoryboardCustomFilter({
      enabled: true,
      preset: "signal_nerves",
      highlightSeats: ["seat-1"],
      signalChannels: ["signal", "castle", "harbor"],
      tradeGoods: ["bread"],
      dimOthers: true,
      onlyAwake: true,
      minWealth: 300,
      showTraffic: false,
    });

    expect(adapted.enabled).toBe(true);
    expect(adapted.selectedSeats).toEqual(["seat-1"]);
    expect(adapted.layers.signalChannels).toEqual({
      direct: true,
      order: true,
      market: false,
      trader: true,
      self: false,
    });
    expect(adapted.layers.tradeCorridors).toBe(true);
    expect(adapted.layers.tradeGood).toBe("bread");
    expect(adapted.layers.awakeState).toBe(true);
    expect(adapted.thresholds.minWealth).toBe(300);
    expect(adapted.layers.streetLife.carts).toBe(false);
    expect(adapted.layers.streetLife.walkers).toBe(false);
  });

  it("maps cleanly onto score-columns Layers and SignalFilterMode", () => {
    const cfg = createCustomFilter({
      enabled: true,
      layers: {
        scoreColumns: false,
        citadelSpire: false,
        logarithmicScale: true,
        policyHeat: true,
        tradeCorridors: true,
        signals: true,
        signalChannels: {
          direct: false,
          order: true,
          market: true,
          trader: false,
          self: false,
        },
        awakeState: true,
        streetLife: { pawns: true, walkers: false, carts: true },
      },
    });

    expect(customFilterToLayers(cfg)).toEqual({
      columns: false,
      citadel: false,
      logarithmic: true,
      signals: true,
      trade: true,
      policies: true,
      sleep: true,
      pawns: true,
      walkers: false,
      carts: true,
    });

    const sig = customFilterToSignalFilter(cfg);
    expect(sig.mode).toBe("market");
    expect(sig.enabledChannels).toEqual(["order", "market"]);

    const single = customFilterToSignalFilter(
      createCustomFilter({
        enabled: true,
        layers: {
          signalChannels: { direct: false, order: false, market: false, trader: true, self: false },
        },
      }),
    );
    expect(single.mode).toBe("trader");
    expect(single.enabledChannels).toEqual(["trader"]);
  });

  it("evaluates agent seat, wealth, and automation thresholds accurately", () => {
    const agent = { seat: "s1", wealth: 600, policyCount: 10, firingsToday: 4, awake: true };
    expect(computeAgentAutomationPct(agent)).toBe(40);

    expect(
      matchesCustomFilterAgent(
        agent,
        createCustomFilter({ enabled: false, selectedSeats: ["other"], thresholds: { minWealth: 9999 } }),
      ),
    ).toBe(true);

    expect(
      matchesCustomFilterAgent(
        agent,
        createCustomFilter({
          enabled: true,
          selectedSeats: ["s1"],
          thresholds: { minWealth: 500, minAutomationPct: 40 },
        }),
      ),
    ).toBe(true);

    expect(
      matchesCustomFilterAgent(
        agent,
        createCustomFilter({
          enabled: true,
          thresholds: { minAutomationPct: 50 },
        }),
      ),
    ).toBe(false);
  });

  it("describes concise human summaries for the Active Filter Chip", () => {
    expect(describeCustomFilterSummary(DEFAULT_CUSTOM_FILTER)).toBe("Filter Off");
    const cfg = createCustomFilter({
      enabled: true,
      selectedSeats: ["a", "b"],
      layers: { tradeCorridors: true, signals: true, policyHeat: false },
      thresholds: { minWealth: 500, minAutomationPct: null },
    });
    expect(describeCustomFilterSummary(cfg)).toBe("Trade + Signals · 2 agents · ≥500w");
  });

  it("sets signal_nerves dimBackground to 0.55 and resolves presetId identically to preset", () => {
    const preset = applyCustomFilterPreset("signal_nerves");
    expect(preset.dimBackground).toBe(0.55);
    expect(preset.layers.scoreColumns).toBe(false);
    expect(preset.layers.citadelSpire).toBe(false);
    expect(preset.layers.tradeCorridors).toBe(false);
    expect(preset.layers.signals).toBe(true);

    const viaPresetId = resolveCustomFilterPatch({ presetId: "signal_nerves" });
    expect(viaPresetId.presetId).toBe("signal_nerves");
    expect(viaPresetId.dimBackground).toBe(0.55);
    expect(viaPresetId.layers.scoreColumns).toBe(false);
    expect(viaPresetId.layers.citadelSpire).toBe(false);
    expect(viaPresetId.layers.signals).toBe(true);
    expect(viaPresetId).toEqual(resolveCustomFilterPatch({ preset: "signal_nerves" }));
  });

  it("validates strictly with Levenshtein <= 2 suggestions and zero silent fallback", () => {
    expect(CUSTOM_FILTER_PRESET_IDS).toEqual([
      "trade_wealth",
      "signal_nerves",
      "policy_engine",
      "agent_spotlight",
    ]);
    expect(levenshteinDistance("presett", "preset")).toBe(1);
    expect(suggestNearestKey("signal_nerve", CUSTOM_FILTER_PRESET_IDS, 2)).toBe("signal_nerves");

    const ok = validateCustomFilterPatch({
      presetId: "signal_nerves",
      layers: { tradeCorridors: true, signalChannels: { direct: true, market: false } },
      thresholds: { minWealth: 100 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.config.layers.scoreColumns).toBe(false);
      expect(ok.config.dimBackground).toBe(0.55);
      expect(ok.config.layers.tradeCorridors).toBe(true);
    }

    const badRoot = validateCustomFilterPatch({ presett: "signal_nerves" });
    expect(badRoot.ok).toBe(false);
    if (!badRoot.ok) {
      expect(badRoot.errors[0]).toContain("customFilter.presett");
      expect(badRoot.errors[0]).toContain("did you mean 'preset'?");
    }

    const badLayer = validateCustomFilterPatch({ layers: { signal: true } });
    expect(badLayer.ok).toBe(false);
    if (!badLayer.ok) {
      expect(badLayer.errors[0]).toContain("customFilter.layers.signal");
      expect(badLayer.errors[0]).toContain("did you mean 'signals'?");
    }

    const badPreset = validateCustomFilterPatch({ preset: "signal_nerve" });
    expect(badPreset.ok).toBe(false);
    if (!badPreset.ok) {
      expect(badPreset.errors[0]).toContain('Unrecognized preset "signal_nerve"');
      expect(badPreset.errors[0]).toContain('did you mean "signal_nerves"?');
    }

    expect(validateCustomFilterPatch(null).ok).toBe(false);
    expect(validateCustomFilterPatch([]).ok).toBe(false);
  });
});
