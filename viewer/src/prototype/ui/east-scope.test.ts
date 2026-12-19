import { describe, expect, it } from "vitest";
import {
  enterAgentsEastState,
  leaveAgentsEastState,
  pickCitizensAgentEastState,
  selectAgentEastState,
} from "./east-scope";

describe("EastSheet state transitions (§3.2, §3.3)", () => {
  it("entering Agents with no selection shows collapsed All-agents tab, no open sheet", () => {
    expect(enterAgentsEastState(null, { mode: null, collapsed: false })).toEqual({
      mode: "all",
      collapsed: true,
    });
  });

  it("entering Agents with an already-selected agent preserves agent mode and collapse state", () => {
    expect(enterAgentsEastState("agent_1", { mode: "agent", collapsed: false })).toEqual({
      mode: "agent",
      collapsed: false,
    });
    expect(enterAgentsEastState("agent_1", { mode: "agent", collapsed: true })).toEqual({
      mode: "agent",
      collapsed: true,
    });
  });

  it("leaving Agents closes All agents but keeps an agent sheet following", () => {
    expect(leaveAgentsEastState(null, { mode: "all", collapsed: false })).toEqual({
      mode: null,
      collapsed: false,
    });
    expect(leaveAgentsEastState("agent_2", { mode: "agent", collapsed: false })).toEqual({
      mode: "agent",
      collapsed: false,
    });
  });

  it("clicking a medallion expands unless the user explicitly collapsed an agent sheet", () => {
    expect(selectAgentEastState({ mode: "all", collapsed: true })).toEqual({
      mode: "agent",
      collapsed: false,
    });
    expect(selectAgentEastState({ mode: null, collapsed: false })).toEqual({
      mode: "agent",
      collapsed: false,
    });
    expect(selectAgentEastState({ mode: "agent", collapsed: true })).toEqual({
      mode: "agent",
      collapsed: true,
    });
  });

  it("picking an agent in Citizens always expands the east sheet on that agent", () => {
    expect(pickCitizensAgentEastState()).toEqual({ mode: "agent", collapsed: false });
  });
});
