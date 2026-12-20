/**
 * Open Eridu — Shared East Sheet Scope Bar & Collapsed Tab (Sprint 5 §3.3)
 *
 * - `EastScopeBar`: sits at the top of both AgentInspectorDrawer and ConversationRail.
 *   In Agents lens: two-segment control `[crest Ruby] [All agents 252]`.
 *   Outside Agents lens: just `[crest Ruby]` (agent identity).
 *   Header buttons: `›` always present (collapse to tab); `×` shown ONLY when an agent
 *   is selected (deselect & close — never leaves the lens).
 * - `EastTab`: 32px top-right tab when East sheet is collapsed:
 *   `"Conversations 252"` (mode === "all") or `[crest] Ruby · 34` (mode === "agent").
 */

import { memo } from "preact/compat";
import { useMemo } from "preact/hooks";
import { getHouseEmblem, renderHouseEmblemSvg } from "../stage/house-emblems";
import "./east-scope.css";

export type EastSheetMode = "agent" | "all" | null;

export interface EastSheetState {
  mode: EastSheetMode;
  collapsed: boolean;
}

export interface EastScopeAgentInfo {
  seat: string;
  index: number;
  nickname: string;
  count?: number | null;
}

/** Pure state transition helpers matching Blueprint §3.2 & §3.3 verbatim. */
export function enterAgentsEastState(selectedSeat: string | null, prev: EastSheetState): EastSheetState {
  if (selectedSeat) {
    return { mode: "agent", collapsed: prev.collapsed };
  }
  return { mode: "all", collapsed: true };
}

export function leaveAgentsEastState(selectedSeat: string | null, prev: EastSheetState): EastSheetState {
  if (selectedSeat) {
    return { mode: "agent", collapsed: prev.collapsed };
  }
  return { mode: null, collapsed: false };
}

export function selectAgentEastState(prev: EastSheetState): EastSheetState {
  // Clicking a medallion opens that agent, expanded unless user explicitly collapsed an agent sheet
  const stayCollapsed = prev.mode === "agent" && prev.collapsed;
  return { mode: "agent", collapsed: stayCollapsed };
}

export function pickCitizensAgentEastState(): EastSheetState {
  // Picking an agent in Citizens always opens the East sheet on that agent
  return { mode: "agent", collapsed: false };
}

function CrestMini({ seat, index, label, size = 15 }: { seat: string; index: number; label: string; size?: number }) {
  const svg = useMemo(() => renderHouseEmblemSvg(getHouseEmblem(seat, index), size), [seat, index, size]);
  return (
    <span
      class="es-crest"
      style={{ width: `${size}px`, height: `${size}px` }}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function SpeechIcon() {
  return (
    <svg class="es-speech-ico" viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
      <path
        d="M2.5 3.5h11v7.5H7.2L4 13.5V11H2.5V3.5Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export interface EastScopeBarProps {
  mode: "agent" | "all";
  inAgentsLens: boolean;
  /** Currently selected agent (mode="agent") or last selected agent (mode="all", for quick return). */
  agent: EastScopeAgentInfo | null;
  totalMessages?: number | null;
  /** True only when something is actively selected (controls visibility of the `×` button). */
  hasSelection: boolean;
  onSelectAgentMode?: () => void;
  onSelectAllMode?: () => void;
  onCollapse: () => void;
  onDeselectClose?: () => void;
}

export const EastScopeBar = memo(function EastScopeBar({
  mode,
  inAgentsLens,
  agent,
  totalMessages,
  hasSelection,
  onSelectAgentMode,
  onSelectAllMode,
  onCollapse,
  onDeselectClose,
}: EastScopeBarProps) {
  return (
    <header class="es-scope-bar">
      {inAgentsLens ? (
        <div class="es-seg-group" role="group" aria-label="Conversation scope">
          {agent && (
            <button
              type="button"
              class={`es-seg-btn${mode === "agent" ? " is-active" : ""}`}
              aria-pressed={mode === "agent"}
              onClick={onSelectAgentMode}
              title={`Inspect ${agent.nickname}`}
            >
              <CrestMini seat={agent.seat} index={agent.index} label={agent.nickname} size={14} />
              <span class="es-seg-label">{agent.nickname}</span>
            </button>
          )}
          <button
            type="button"
            class={`es-seg-btn${mode === "all" ? " is-active" : ""}`}
            aria-pressed={mode === "all"}
            onClick={onSelectAllMode}
            title="Show conversations for all agents"
          >
            <span class="es-seg-label">All agents</span>
            {totalMessages != null && <span class="es-seg-count">{totalMessages}</span>}
          </button>
        </div>
      ) : (
        <div class="es-single-ident">
          {agent && <CrestMini seat={agent.seat} index={agent.index} label={agent.nickname} size={15} />}
          <span class="es-single-name">{agent?.nickname ?? "Citizen"}</span>
        </div>
      )}

      <div class="es-actions">
        <button
          type="button"
          class="es-icon-btn"
          aria-label="Collapse panel to tab"
          title="Collapse panel"
          onClick={onCollapse}
        >
          ›
        </button>
        {hasSelection && onDeselectClose && (
          <button
            type="button"
            class="es-icon-btn"
            aria-label="Deselect and close"
            title="Deselect and close (Esc)"
            onClick={onDeselectClose}
          >
            ×
          </button>
        )}
      </div>
    </header>
  );
});

export interface EastTabProps {
  mode: "agent" | "all";
  agent?: EastScopeAgentInfo | null;
  totalMessages?: number | null;
  onExpand: () => void;
  theme?: "light" | "dark";
}

export const EastTab = memo(function EastTab({
  mode,
  agent,
  totalMessages,
  onExpand,
  theme,
}: EastTabProps) {
  const isAgent = mode === "agent" && agent != null;
  return (
    <button
      type="button"
      class="eridu-east-tab"
      data-theme={theme}
      onClick={onExpand}
      aria-label={
        isAgent
          ? `Open ${agent.nickname} panel`
          : `Open conversations${totalMessages != null ? ` (${totalMessages})` : ""}`
      }
      title={isAgent ? `Reopen ${agent.nickname}` : "Open conversations"}
    >
      {isAgent ? (
        <>
          <CrestMini seat={agent.seat} index={agent.index} label={agent.nickname} size={14} />
          <span class="es-tab-label">{agent.nickname}</span>
          {agent.count != null && (
            <>
              <span class="es-tab-sep" aria-hidden="true">·</span>
              <span class="es-tab-count">{agent.count}</span>
            </>
          )}
        </>
      ) : (
        <>
          <SpeechIcon />
          <span class="es-tab-label">Conversations</span>
          {totalMessages != null && <span class="es-tab-count">{totalMessages}</span>}
        </>
      )}
    </button>
  );
});
