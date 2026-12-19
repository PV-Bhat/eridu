import { describe, expect, it } from "vitest";
import {
  closeLegendKeepFilter,
  closeLegendOnly,
  pickLens,
  resolveRenderedView,
  selectLensWithLegend,
  setFilterEnabled,
  toggleFilterShortcut,
  toggleFilterSwitch,
  toggleLegendShortcut,
  type LegendFilterState,
  type ObservatoryLensState,
  type SouthLegendDrawerProps,
} from "../layer-sheet";
import { dedupeFilterChipSummary, type BottomTimelineDeckProps } from "../timeline-deck";

const baseState = (): LegendFilterState => ({
  activeView: "city",
  filterEnabled: false,
  legendOpen: false,
  lastNonCityView: "score",
});

const baseD6 = (): ObservatoryLensState => ({
  view: "city",
  lens: "score",
  legendOpen: false,
});

describe("South Dock legend & filter-persistence helpers", () => {
  it("opens legend and enables filter when selecting a non-city lens", () => {
    const next = selectLensWithLegend(baseState(), "trade");
    expect(next).toEqual({
      activeView: "trade",
      filterEnabled: true,
      legendOpen: true,
      lastNonCityView: "trade",
    });
    expect(resolveRenderedView(next)).toBe("trade");
  });

  it("closes legend and disables filter when selecting city while preserving lastNonCityView", () => {
    const trade = selectLensWithLegend(baseState(), "trade");
    const city = selectLensWithLegend(trade, "city");
    expect(city).toEqual({
      activeView: "city",
      filterEnabled: false,
      legendOpen: false,
      lastNonCityView: "trade",
    });
    expect(resolveRenderedView(city)).toBe("city");
  });

  it("closing the legend keeps the active filter ON and preserves the lens view", () => {
    const signals = selectLensWithLegend(baseState(), "signals");
    const closed = closeLegendKeepFilter(signals);
    expect(closed.legendOpen).toBe(false);
    expect(closed.filterEnabled).toBe(true);
    expect(closed.activeView).toBe("signals");
    expect(closed.lastNonCityView).toBe("signals");
    expect(resolveRenderedView(closed)).toBe("signals");
  });

  it("toggling filter OFF/ON switches rendered view between city and active lens", () => {
    const policies = selectLensWithLegend(baseState(), "policies");
    const closed = closeLegendKeepFilter(policies);

    const off = setFilterEnabled(closed, false);
    expect(off.filterEnabled).toBe(false);
    expect(off.activeView).toBe("policies");
    expect(off.legendOpen).toBe(false);
    expect(resolveRenderedView(off)).toBe("city");

    const onAgain = setFilterEnabled(off, true);
    expect(onAgain.filterEnabled).toBe(true);
    expect(onAgain.activeView).toBe("policies");
    expect(resolveRenderedView(onAgain)).toBe("policies");
  });

  it("turning filter ON from city restores lastNonCityView", () => {
    const state: LegendFilterState = {
      activeView: "city",
      filterEnabled: false,
      legendOpen: false,
      lastNonCityView: "custom",
    };
    const restored = setFilterEnabled(state, true);
    expect(restored.filterEnabled).toBe(true);
    expect(restored.activeView).toBe("custom");
    expect(resolveRenderedView(restored)).toBe("custom");
  });

  it("supports D6 ObservatoryLensState helpers and L / Shift+L shortcuts", () => {
    let s = baseD6();
    s = pickLens(s, "trade");
    expect(s).toEqual({ view: "trade", lens: "trade", legendOpen: true });

    // Close legend only — Trade remains rendered
    s = closeLegendOnly(s);
    expect(s).toEqual({ view: "trade", lens: "trade", legendOpen: false });

    // L toggles legend without turning filter off
    s = toggleLegendShortcut(s);
    expect(s).toEqual({ view: "trade", lens: "trade", legendOpen: true });
    s = toggleLegendShortcut(s);
    expect(s).toEqual({ view: "trade", lens: "trade", legendOpen: false });

    // Shift+L toggles filter OFF -> city, ON -> remembered trade
    s = toggleFilterShortcut(s);
    expect(s).toEqual({ view: "city", lens: "trade", legendOpen: false });
    s = toggleFilterShortcut(s);
    expect(s).toEqual({ view: "trade", lens: "trade", legendOpen: false });

    // Explicit switch OFF then ON
    s = toggleFilterSwitch(s, false);
    expect(s.view).toBe("city");
    s = toggleFilterSwitch(s, true);
    expect(s.view).toBe("trade");

    // Picking city disables & closes while preserving remembered lens
    s = pickLens(s, "city");
    expect(s).toEqual({ view: "city", lens: "trade", legendOpen: false });
  });

  it("supports SouthLegendDrawer curtainActive & onDrawerRectChange and BottomTimelineDeck South props", () => {
    const drawerProps: Partial<SouthLegendDrawerProps> = {
      curtainActive: true,
      onDrawerRectChange: () => {},
    };
    const deckProps: Pick<BottomTimelineDeckProps, "embeddedInSouthDock" | "activeFilterChip"> = {
      embeddedInSouthDock: true,
      activeFilterChip: {
        label: "Trade",
        summary: "Corridors · All goods",
        enabled: true,
        legendOpen: false,
        onOpenLegend: () => {},
        onToggleEnabled: () => {},
      },
    };
    expect(drawerProps.curtainActive).toBe(true);
    expect(deckProps.embeddedInSouthDock).toBe(true);
    expect(deckProps.activeFilterChip?.enabled).toBe(true);
  });

  it("deduplicates activeFilterChip summary when identical to label", () => {
    expect(dedupeFilterChipSummary("Signals", "Signals")).toBeNull();
    expect(dedupeFilterChipSummary("Trade & Carts", "  trade & carts  ")).toBeNull();
    expect(dedupeFilterChipSummary("Signals", "")).toBeNull();
    expect(dedupeFilterChipSummary("Signals", undefined)).toBeNull();
    expect(dedupeFilterChipSummary("Custom", "3 ch · dim 55%")).toBe("3 ch · dim 55%");
  });
});
