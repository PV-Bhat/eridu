/**
 * Governor Roster West Rail (`ui/agents-roster-sidebar.tsx`).
 * Sprint 8 §III-B: 264px collapsible west rail shown on the Agents lens.
 * Rows (32px) sorted by rank from `cardsFor()`:
 *   [GovernorSeal 20px] [Newsreader name] [mono wealth] [StateMark]
 * Includes a [grid] trigger to open the Citizens folio and a collapsible Layers
 * disclosure housing `StageFlowToggles`.
 */

import type { ComponentChildren } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useMemo, useState } from "preact/hooks";
import type { AgentDistrictData, ResearchDayFrame, StageFlowConfig } from "../types";
import { getAgentColorIdentity } from "../agent-palette";
import { cardsFor, compactNumber } from "../cards/card-model";
import { GovernorSeal, StateMark } from "./kit";
import "./agents-roster-sidebar.css";

const LazyStageFlowToggles = lazy(() =>
  import("./stage-flow-toggles").then((m) => ({ default: m.StageFlowToggles })),
);

export type SeatSortMode = "rank" | "wealth" | "fired" | "awake";

export interface RankedSeatRow {
  agent: AgentDistrictData;
  nickname: string;
  rank: number;
}

/** Pure sorting & filtering helper shared by tests and quick roster queries. */
export function sortAndFilterSeats(
  agents: readonly AgentDistrictData[],
  query: string,
  sort: SeatSortMode = "rank",
): RankedSeatRow[] {
  const ranked = [...agents]
    .sort((a, b) => (b.wealth ?? 0) - (a.wealth ?? 0) || a.index - b.index)
    .map((agent, idx) => ({
      agent,
      nickname: getAgentColorIdentity(agent.seat, agent.index).nickname,
      rank: idx + 1,
    }));
  const q = query.trim().toLowerCase();
  const filtered = q
    ? ranked.filter(
        (r) =>
          r.nickname.toLowerCase().includes(q) ||
          r.agent.seat.toLowerCase().includes(q) ||
          r.agent.displayName.toLowerCase().includes(q),
      )
    : ranked;
  if (sort === "fired") {
    return [...filtered].sort((a, b) => (b.agent.firingsToday ?? 0) - (a.agent.firingsToday ?? 0) || a.rank - b.rank);
  }
  if (sort === "awake") {
    return [...filtered].sort((a, b) => Number(b.agent.awake) - Number(a.agent.awake) || a.rank - b.rank);
  }
  return filtered;
}

export interface AgentsRosterSidebarProps {
  frame: ResearchDayFrame | null;
  act2: boolean;
  selectedSeat: string | null;
  onSelectSeat: (seat: string) => void;
  onOpenCitizensGrid: () => void;
  stageFlows: StageFlowConfig;
  onChangeStageFlows: (next: StageFlowConfig) => void;
  theme: "light" | "dark";
  /** Observability readout. The south legend drawer stays closed on this lens at desktop widths. */
  readout?: ComponentChildren;
}

export function AgentsRosterSidebar({
  frame,
  act2,
  selectedSeat,
  onSelectSeat,
  onOpenCitizensGrid,
  stageFlows,
  onChangeStageFlows,
  theme,
  readout,
}: AgentsRosterSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);

  const cards = useMemo(() => (frame ? cardsFor(frame, act2) : []), [frame, act2]);

  if (!frame || cards.length === 0) return null;

  return (
    <aside
      class={`ui-agents-roster${collapsed ? " is-collapsed" : ""}`}
      data-theme={theme}
      aria-label="Governors roster"
    >
      <header class="uar-head">
        <button
          type="button"
          class="uar-title-btn"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? "Expand governors roster" : "Collapse governors roster"}
        >
          <span>Governors</span>
          <span class="uar-count">{cards.length}</span>
        </button>
        <div class="uar-actions">
          <button
            type="button"
            class="uar-icon-btn"
            aria-label="Open Citizens grid"
            title="Open Citizens folio"
            onClick={onOpenCitizensGrid}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <rect x="2" y="2" width="5" height="5" rx="1" />
              <rect x="9" y="2" width="5" height="5" rx="1" />
              <rect x="2" y="9" width="5" height="5" rx="1" />
              <rect x="9" y="9" width="5" height="5" rx="1" />
            </svg>
          </button>
          <button
            type="button"
            class="uar-icon-btn"
            aria-label={collapsed ? "Expand roster" : "Collapse roster"}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? "▾" : "▴"}
          </button>
        </div>
      </header>

      {!collapsed && (
        <>
          {readout}
          <div class="uar-list" role="listbox" aria-label="Governors ranked by wealth">
            {cards.map((card) => {
              const isSelected = card.agent.seat === selectedSeat;
              return (
                <button
                  key={card.agent.seat}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  class={`uar-row${isSelected ? " is-selected" : ""}`}
                  title={`${card.identity.nickname} · #${card.rank} of ${cards.length} · ${compactNumber(card.agent.wealth)} wealth`}
                  onClick={() => onSelectSeat(card.agent.seat)}
                >
                  <GovernorSeal
                    seat={card.agent.seat}
                    index={card.agent.index}
                    size={20}
                    houseHex={card.identity.baseHex}
                  />
                  <span class="uar-name">{card.identity.nickname}</span>
                  <span class="uar-wealth">{compactNumber(card.agent.wealth)}</span>
                  <StateMark state={card.state} size={13} />
                </button>
              );
            })}
          </div>

          <div class="uar-layers">
            <button
              type="button"
              class="uar-layers-toggle"
              aria-expanded={layersOpen}
              onClick={() => setLayersOpen((v) => !v)}
            >
              <span>Layers</span>
              <span aria-hidden="true">{layersOpen ? "▴" : "▾"}</span>
            </button>
            {layersOpen && (
              <div class="uar-layers-body">
                <Suspense fallback={null}>
                  <LazyStageFlowToggles
                    config={stageFlows}
                    onChange={onChangeStageFlows}
                    theme={theme}
                  />
                </Suspense>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
