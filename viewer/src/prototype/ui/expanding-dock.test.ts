import { describe, expect, it } from "vitest";
import expandingDockRaw from "./expanding-dock.tsx?raw";
import {
  CURTAIN_SPLIT_LABEL,
  CURTAIN_SPLIT_TITLE,
  getCurtainSplitControlMeta,
  isCitizensHubActive,
  isNetworksHubActive,
  isPrimaryLensActive,
  lensAccentColor,
  toggleBoardOpen,
  type ExpandingDockProps,
} from "./expanding-dock";
import type { InfoView } from "../types";

describe("ExpandingDock pure helpers", () => {
  it("toggleBoardOpen cleanly alternates between folded and expanded states", () => {
    expect(toggleBoardOpen(false)).toBe(true);
    expect(toggleBoardOpen(true)).toBe(false);
    expect(toggleBoardOpen(toggleBoardOpen(false))).toBe(false);
  });

  it("isPrimaryLensActive returns true only when filterEnabled is true and view is non-city", () => {
    const nonCity: InfoView[] = ["policies", "signals", "trade", "awake", "score", "custom"];
    expect(isPrimaryLensActive("city", false)).toBe(false);
    expect(isPrimaryLensActive("city", true)).toBe(false);
    for (const view of nonCity) {
      expect(isPrimaryLensActive(view, false)).toBe(false);
      expect(isPrimaryLensActive(view, true)).toBe(true);
    }
  });

  it("isCitizensHubActive highlights for both citizens and board hub sections", () => {
    expect(isCitizensHubActive("citizens")).toBe(true);
    expect(isCitizensHubActive("board")).toBe(true);
    expect(isCitizensHubActive("networks")).toBe(false);
    expect(isCitizensHubActive(null)).toBe(false);
  });

  it("isNetworksHubActive highlights for networks, messages, policies, and trade sections", () => {
    expect(isNetworksHubActive("networks")).toBe(true);
    expect(isNetworksHubActive("messages")).toBe(true);
    expect(isNetworksHubActive("policies")).toBe(true);
    expect(isNetworksHubActive("trade")).toBe(true);
    expect(isNetworksHubActive("citizens")).toBe(false);
    expect(isNetworksHubActive(null)).toBe(false);
  });

  it("lensAccentColor returns active lens color when filter is on or split is active", () => {
    expect(lensAccentColor("city", false, false)).toBeNull();
    expect(lensAccentColor("city", true, false)).toBeNull();
    expect(lensAccentColor("city", false, true)).toBe("var(--foreground)");
    expect(lensAccentColor("agents", true, false)).toBe("var(--c-talk)");
    expect(lensAccentColor("policies", true, false)).toBe("var(--c-fired)");
    expect(lensAccentColor("signals", true, false)).toBe("var(--c-signal)");
    expect(lensAccentColor("trade", true, false)).toBe("var(--c-goods)");
    expect(lensAccentColor("awake", true, false)).toBe("var(--c-rest)");
    expect(lensAccentColor("score", true, false)).toBe("var(--foreground)");
    expect(lensAccentColor("custom", true, false)).toBe("var(--foreground)");
  });

  it("accepts the full ExpandingDockProps contract including prefetch callbacks", () => {
    const props: ExpandingDockProps = {
      activeView: "custom",
      filterEnabled: true,
      splitCompare: false,
      hubSection: null,
      findingsOpen: false,
      displayOpen: false,
      onSelectView: () => {},
      onToggleCustomFilter: () => {},
      onToggleSplitCompare: () => {},
      onOpenCitizens: () => {},
      onOpenNetworks: () => {},
      onToggleFindings: () => {},
      onToggleDisplay: () => {},
      onReturnHome: () => {},
      onPrefetchCitizens: () => {},
      onPrefetchNetworks: () => {},
      onPrefetchFindings: () => {},
      defaultOpen: false,
      open: true,
      onOpenChange: () => {},
      theme: "light",
      lensCounts: { policies: 12, signals: 4, custom: 2 },
    };

    expect(props.activeView).toBe("custom");
    expect(isPrimaryLensActive(props.activeView, props.filterEnabled)).toBe(true);
    expect(props.open).toBe(true);
    expect(props.lensCounts?.policies).toBe(12);
  });

  it("promotes Curtain Split as a top-level Explore dock control outside the collapsed Lens menu", () => {
    expect(getCurtainSplitControlMeta(false)).toEqual({
      label: CURTAIN_SPLIT_LABEL,
      title: CURTAIN_SPLIT_TITLE,
      ariaPressed: false,
    });
    expect(getCurtainSplitControlMeta(true).ariaPressed).toBe(true);
    expect(CURTAIN_SPLIT_LABEL).toBe("Curtain");
    expect(CURTAIN_SPLIT_TITLE).toBe("Curtain Split — peel 3D city to reveal Trade & Policies underneath");

    // Verify top-level button is rendered inside .eed-triggers BEFORE the conditional {isOpen && <nav ...>}
    const triggersIdx = expandingDockRaw.indexOf('class="eed-triggers"');
    const curtainBtnIdx = expandingDockRaw.indexOf("eed-curtain-trigger");
    const boardNavIdx = expandingDockRaw.indexOf("{isOpen && <nav");
    expect(triggersIdx).toBeGreaterThan(-1);
    expect(curtainBtnIdx).toBeGreaterThan(triggersIdx);
    expect(curtainBtnIdx).toBeLessThan(boardNavIdx);
    expect(expandingDockRaw).toContain("aria-pressed={curtainMeta.ariaPressed}");
    expect(expandingDockRaw).toContain("onClick={onToggleSplitCompare}");
    expect(expandingDockRaw).toContain('<LensIcon id="split"/>');
    expect(expandingDockRaw).toContain('class="eed-curtain-label"');
  });
});
