/**
 * Shared Kit — GovernorSeal & GovernorIdentity (Law 2 & Law 5).
 * Extracted from `Crest` in `cards/player-card.tsx` so every list, feed, table,
 * graph node, and inspector uses the exact same heraldic seal + house colour.
 */

import { useMemo } from "preact/hooks";
import { agentName } from "../../../names";
import { getAgentColorIdentity } from "../../agent-palette";
import { resolvePublicUrl } from "../../run-adapter";
import "./kit.css";

export interface GovernorSealProps {
  seat: string;
  index?: number;
  size?: number;
  /** Optional explicit house colour hex (defaults to deterministic palette for seat/index). */
  houseHex?: string;
  className?: string;
  title?: string;
}

export function GovernorSeal({
  seat,
  index = 0,
  size = 24,
  houseHex,
  className,
  title,
}: GovernorSealProps) {
  const identity = useMemo(() => getAgentColorIdentity(seat, index), [seat, index]);
  const color = houseHex ?? identity.baseHex;
  const emblemSrc = useMemo(() => resolvePublicUrl(identity.emblemPath), [identity.emblemPath]);
  return (
    <span
      class={className ? `ui-governor-seal ${className}` : "ui-governor-seal"}
      style={{ color, width: `${size}px`, height: `${size}px` }}
      title={title}
      aria-hidden={title ? undefined : "true"}
      data-governor-seat={seat}
    >
      <img
        src={emblemSrc}
        alt=""
        width={size}
        height={size}
        decoding="async"
        draggable={false}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          display: "block",
          objectFit: "contain",
          borderRadius: "22%",
        }}
      />
    </span>
  );
}

export interface GovernorIdentityProps {
  seat: string;
  index?: number;
  name?: string;
  houseHex?: string;
  size?: number;
  subtitle?: string;
  className?: string;
}

/** Seal + house pigment + Newsreader serif name (seat id tucked into tooltip, Law 2). */
export function GovernorIdentity({
  seat,
  index = 0,
  name,
  houseHex,
  size = 20,
  subtitle,
  className,
}: GovernorIdentityProps) {
  const identity = useMemo(() => getAgentColorIdentity(seat, index), [seat, index]);
  const label = name ?? identity.nickname;
  const seatId = agentName(seat);
  const tooltip = subtitle ? `${label} (${seatId}) · ${subtitle}` : `${label} (${seatId})`;
  return (
    <span class={className ? `ui-governor-id ${className}` : "ui-governor-id"} title={tooltip}>
      <GovernorSeal seat={seat} index={index} size={size} houseHex={houseHex ?? identity.baseHex} />
      <span class="ui-governor-id-text">
        <span class="ui-governor-name">{label}</span>
        {subtitle && <span class="ui-governor-sub">{subtitle}</span>}
      </span>
    </span>
  );
}
