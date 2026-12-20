/**
 * Open Eridu — Real Citizens Directory Popover (§3.6)
 *
 * - Slot: left 66px, top `--topnav-bottom + 12`, width 320px, z-index 40.
 *   Below 900px: single bottom tray above the South timeline dock.
 * - Search input (32px) + Sort menu (`Rank`, `Wealth`, `Fired today`, `Awake first`).
 * - 40px seat rows with crest, nickname, role, shape+word awake/asleep status, and wealth in mono.
 * - Click or Enter selects and flies to seat WITHOUT changing the active lens.
 * - Escape closes.
 */

import { memo } from "preact/compat";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { agentName } from "../../names";
import { fmtStat } from "../brand";
import { getAgentColorIdentity } from "../agent-palette";
import { getHouseEmblem, renderHouseEmblemSvg } from "../stage/house-emblems";
import type { AgentDistrictData } from "../types";
import "./seat-directory.css";

export type SeatDirectorySort = "rank" | "wealth" | "fired" | "awake";

export interface SeatDirectoryProps {
  agents: readonly AgentDistrictData[];
  selectedSeat: string | null;
  onSelectSeat: (seat: string) => void;
  onClose: () => void;
  theme?: "light" | "dark";
}

export function sortAndFilterSeats(
  agents: readonly AgentDistrictData[],
  query: string,
  sort: SeatDirectorySort,
): Array<{ agent: AgentDistrictData; nickname: string; seatId: string; rank: number }> {
  // Rank by wealth descending
  const byWealth = [...agents].sort((a, b) => b.wealth - a.wealth || a.index - b.index);
  const rankMap = new Map<string, number>();
  byWealth.forEach((a, idx) => rankMap.set(a.seat, idx + 1));

  const q = query.trim().toLowerCase();
  const rows = agents.map((agent) => {
    const id = getAgentColorIdentity(agent.seat, agent.index);
    return {
      agent,
      nickname: id.nickname,
      seatId: agentName(agent.seat),
      rank: rankMap.get(agent.seat) ?? agent.index + 1,
    };
  });

  const filtered = q
    ? rows.filter((r) => {
        const role = (r.agent.specialization || r.agent.archetype || "").toLowerCase();
        return (
          r.nickname.toLowerCase().includes(q) ||
          r.seatId.toLowerCase().includes(q) ||
          r.agent.seat.toLowerCase().includes(q) ||
          r.agent.displayName.toLowerCase().includes(q) ||
          role.includes(q)
        );
      })
    : rows;

  filtered.sort((a, b) => {
    switch (sort) {
      case "wealth":
        return b.agent.wealth - a.agent.wealth || a.rank - b.rank;
      case "fired":
        return b.agent.firingsToday - a.agent.firingsToday || b.agent.wealth - a.agent.wealth;
      case "awake":
        return Number(b.agent.awake) - Number(a.agent.awake) || a.rank - b.rank;
      case "rank":
      default:
        return a.rank - b.rank;
    }
  });

  return filtered;
}

function CrestIcon({ seat, index, label }: { seat: string; index: number; label: string }) {
  const svg = useMemo(() => renderHouseEmblemSvg(getHouseEmblem(seat, index), 18), [seat, index]);
  return (
    <span
      class="sd-crest"
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function SeatDirectoryImpl({
  agents,
  selectedSeat,
  onSelectSeat,
  onClose,
  theme,
}: SeatDirectoryProps) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SeatDirectorySort>("rank");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const rows = useMemo(() => sortAndFilterSeats(agents, query, sort), [agents, query, sort]);

  const handlePick = (seat: string) => {
    onSelectSeat(seat);
    onClose();
  };

  return (
    <div
      class="sd-popover"
      data-theme={theme}
      role="dialog"
      aria-label="Citizens directory"
    >
      <header class="sd-head">
        <h3 class="sd-title">Citizens</h3>
        <button
          type="button"
          class="sd-close"
          aria-label="Close citizens directory"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div class="sd-controls">
        <input
          ref={inputRef}
          type="search"
          class="sd-search"
          value={query}
          placeholder="Search citizen or role"
          aria-label="Search citizens"
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && rows.length > 0) {
              e.preventDefault();
              handlePick(rows[0]!.agent.seat);
            }
          }}
        />
        <label class="sd-sort-wrap">
          <span class="sd-sort-lbl">Sort</span>
          <select
            class="sd-sort"
            aria-label="Sort citizens"
            value={sort}
            onChange={(e) => setSort((e.currentTarget as HTMLSelectElement).value as SeatDirectorySort)}
          >
            <option value="rank">Rank</option>
            <option value="wealth">Wealth</option>
            <option value="fired">Fired today</option>
            <option value="awake">Awake first</option>
          </select>
        </label>
      </div>

      <div class="sd-list" role="listbox" aria-label="Citizens">
        {rows.length === 0 ? (
          <div class="sd-empty">No matching citizens.</div>
        ) : (
          rows.map(({ agent, nickname, seatId }) => {
            const isSelected = selectedSeat === agent.seat;
            const roleText = agent.specialization || agent.archetype || seatId;
            return (
              <button
                key={agent.seat}
                type="button"
                role="option"
                class={`sd-row${isSelected ? " is-selected" : ""}`}
                aria-selected={isSelected}
                onClick={() => handlePick(agent.seat)}
              >
                <CrestIcon seat={agent.seat} index={agent.index} label={nickname} />
                <span class="sd-main">
                  <span class="sd-name-line">
                    <span class="sd-name">{nickname}</span>
                    <span class="sd-id">{seatId}</span>
                  </span>
                  <span class="sd-role">{roleText}</span>
                </span>
                <span class={`sd-state ${agent.awake ? "is-awake" : "is-asleep"}`}>
                  <span class="sd-state-mark" aria-hidden="true">
                    {agent.awake ? (
                      <svg viewBox="0 0 10 10">
                        <circle cx="5" cy="5" r="3.4" fill="var(--foreground)" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 10 10" fill="none">
                        <circle cx="5" cy="5" r="3.1" stroke="var(--c-rest)" stroke-width="1.4" />
                      </svg>
                    )}
                  </span>
                  <span>{agent.awake ? "Awake" : "Asleep"}</span>
                </span>
                <span class="sd-wealth">{fmtStat(agent.wealth)}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export const SeatDirectory = memo(SeatDirectoryImpl);
