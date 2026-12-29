/**
 * Shared Kit — StateMark (Law 5: a state is always a written word with its glyph and colour).
 */

import { StateGlyph, type AgentCardState } from "../../assets/icons";
import { GOVERNOR_STATE_LABELS } from "./format";
import "./kit.css";

export interface StateMarkProps {
  state: AgentCardState;
  size?: number;
  label?: string;
  className?: string;
}

export function StateMark({ state, size = 14, label, className }: StateMarkProps) {
  const text = label ?? GOVERNOR_STATE_LABELS[state];
  return (
    <span
      class={className ? `ui-state-mark is-${state} ${className}` : `ui-state-mark is-${state}`}
      data-governor-state={state}
    >
      <StateGlyph state={state} size={size} />
      <span>{text}</span>
    </span>
  );
}
