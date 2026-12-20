import { describe, expect, it } from "vitest";
import {
  computeEastSheetWidthPx,
  computeSafeArea,
  computeWestLegendWidthPx,
  publishSafeArea,
} from "./safe-area";
import { sortAndFilterSeats } from "./agents-roster-sidebar";
import { deliveryStateLabel, normalizeDeliveryState } from "./conversation-rail";
import type { AgentDistrictData } from "../types";

function makeAgent(seat: string, index: number, wealth: number, awake: boolean, firingsToday: number): AgentDistrictData {
  return {
    seat,
    displayName: seat,
    index,
    q: 0,
    r: 0,
    colorHex: 0x336699,
    coin: 100,
    wealth,
    workers: 10,
    stock: {},
    awake,
    effort: "medium",
    computeSpentToday: 0,
    computeBalance: 100,
    roles: {} as AgentDistrictData["roles"],
    totalBuildings: 5,
    guildHallCount: 0,
    maxHouseLevel: 2,
    signals: [],
    policies: [],
    policyCount: 10,
    firingsToday,
    refusalsToday: 0,
    loopPassesToday: 0,
    libraryImports: 0,
    specialization: "Farming",
  };
}

describe("safe-area publisher (§6.3)", () => {
  it("computes clamped desktop east/west widths at 1600×900 and 1440×900", () => {
    expect(computeEastSheetWidthPx(1600)).toBe(384);
    expect(computeWestLegendWidthPx(1600)).toBe(336);
    expect(computeEastSheetWidthPx(1440)).toBe(346);
    expect(computeWestLegendWidthPx(1440)).toBe(336);
  });

  it("reserves both east sheet and west legend on desktop and zeroes them on narrow trays (<900px)", () => {
    const desk = computeSafeArea({
      viewportWidth: 1600,
      viewportHeight: 900,
      topNavBottomPx: 58,
      dockHeightPx: 68,
      eastSheetOpen: true,
      westLegendOpen: true,
    });
    expect(desk.eastWidth).toBe(384);
    expect(desk.westWidth).toBe(336);
    expect(desk.insets).toEqual({ top: 66, right: 408, bottom: 88, left: 360 });
    expect(desk.isNarrowTray).toBe(false);

    const narrow = computeSafeArea({
      viewportWidth: 390,
      viewportHeight: 844,
      topNavBottomPx: 54,
      dockHeightPx: 72,
      eastSheetOpen: true,
      westLegendOpen: true,
    });
    expect(narrow.eastWidth).toBe(0);
    expect(narrow.westWidth).toBe(0);
    expect(narrow.isNarrowTray).toBe(true);
  });

  it("publishes CSS custom properties and scene insets identically", () => {
    const props = new Map<string, string>();
    const fakeShell = {
      style: {
        setProperty: (k: string, v: string) => props.set(k, v),
      },
    } as unknown as HTMLElement;
    let receivedInsets: unknown = null;
    const fakeScene = {
      setHudSafeInsets: (i: unknown) => {
        receivedInsets = i;
      },
    };
    const out = publishSafeArea(fakeShell, fakeScene, {
      viewportWidth: 1600,
      viewportHeight: 900,
      topNavBottomPx: 58,
      dockHeightPx: 68,
      eastSheetOpen: true,
      westLegendOpen: false,
    });
    expect(props.get("--topnav-bottom")).toBe("58px");
    expect(props.get("--dock-h")).toBe("68px");
    expect(props.get("--east-w")).toBe("384px");
    expect(props.get("--west-w")).toBe("0px");
    expect(receivedInsets).toEqual(out.insets);
  });
});

describe("seat-directory sorting & filtering (§3.6)", () => {
  const agents = [
    makeAgent("Agent-1", 0, 500, false, 3),
    makeAgent("Agent-17", 16, 1200, true, 22),
    makeAgent("Agent-12", 11, 800, false, 15),
  ];

  it("sorts by rank, wealth, fired today, and awake first", () => {
    expect(sortAndFilterSeats(agents, "", "rank").map((r) => r.agent.seat)).toEqual([
      "Agent-17",
      "Agent-12",
      "Agent-1",
    ]);
    expect(sortAndFilterSeats(agents, "", "fired").map((r) => r.agent.seat)).toEqual([
      "Agent-17",
      "Agent-12",
      "Agent-1",
    ]);
    expect(sortAndFilterSeats(agents, "", "awake")[0]!.agent.seat).toBe("Agent-17");
  });

  it("matches by color nickname (Ruby) and seat id", () => {
    const hits = sortAndFilterSeats(agents, "ruby", "rank");
    expect(hits).toHaveLength(1);
    expect(hits[0]!.agent.seat).toBe("Agent-17");
    expect(hits[0]!.nickname).toBe("Ruby");
  });
});

describe("conversation-rail delivery normalization (§3.2, §3.4)", () => {
  it("maps shown/queued/failed/not shown cleanly to the 4 canonical labels", () => {
    expect(deliveryStateLabel(normalizeDeliveryState("shown"))).toBe("Delivered");
    expect(deliveryStateLabel(normalizeDeliveryState("queued"))).toBe("Queued");
    expect(deliveryStateLabel(normalizeDeliveryState("failed"))).toBe("Failed");
    expect(deliveryStateLabel(normalizeDeliveryState("not shown"))).toBe("Unknown");
    expect(deliveryStateLabel(normalizeDeliveryState(undefined))).toBe("Unknown");
  });
});
