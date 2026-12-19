/**
 * OpenERiDU Sprint 3 — District-Scale Circuit Plate (`policy/circuit-plate.tsx`)
 *
 * STRICT ZERO-TEXT LAW:
 * - ZERO visible DOM text nodes, ZERO digits, ZERO letters, ZERO emoji, ZERO `title` tooltips
 *   inside `.me-circuit-plate`. Screen-reader `aria-label` ONLY.
 * - Positioned imperatively via ref `transform` (`positionRef` / rAF) so camera movement
 *   triggers ZERO Preact re-renders!
 * - Width `440–560px`, max height `46vh`, `40px` per strip ordered top-to-bottom by `orderIndex`.
 */

import { memo, useEffect, useMemo, useRef } from "preact/compat";
import type { PolicyCircuit, PolicyRecord } from "../types";
import { getPolicyGlyph, type GlyphPrimitive, type PolicyGlyphId } from "./policy-glyphs";
import {
  STRIP_WIDTH,
  layoutPolicyStrip,
  type ActionNodeLayout,
  type DestinationEmblemLayout,
  type PolicyStripLayout,
  type QuantityGlyphLayout,
  type SparklineLayout,
  type ThresholdVesselLayout,
  type TriggerNodeLayout,
} from "./policy-layout";
import "./circuit-plate.css";

export interface AnchorScreenPosition {
  x: number;
  y: number;
  visible?: boolean;
}

export interface CircuitPlateProps {
  /** Seat ID whose policies are displayed (used strictly for geometric emblem & callbacks). */
  ownerSeat: string;
  /** Optional seat color hex (e.g. from `agent-palette.ts`). */
  ownerColorCss?: string;
  /** Circuits to render (sorted internally by `orderIndex`). */
  circuits: readonly PolicyCircuit[];
  /** Optional policy records matching `circuits` (for future metadata; never rendered as text here). */
  records?: readonly PolicyRecord[];
  /** Highlighted policy ID (bidirectional sync with 3D dial pip & economic routes). */
  hoveredPolicyId?: string | null;
  selectedPolicyId?: string | null;
  /** Static fallback anchor position in viewport CSS px. */
  anchor?: AnchorScreenPosition;
  /** Optional imperative getter polled inside rAF for zero-re-render camera tracking. */
  getAnchorPosition?: () => AnchorScreenPosition | null;
  /** Fired when hovering a strip (pass `null` on mouseleave). */
  onHoverPolicy?: (policyId: string | null) => void;
  /** Fired when clicking a strip to open `<PolicyTablet>`. */
  onSelectPolicy?: (policyId: string) => void;
  /** Fired when dismissing the plate. */
  onClose?: () => void;
  className?: string;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/** Deterministic geometric house emblem (pure vector, ZERO letters/digits). */
export function HouseEmblemSvg({
  seat,
  size = 20,
  colorCss,
  x = 0,
  y = 0,
  confirmed = false,
}: {
  seat: string;
  size?: number;
  colorCss?: string;
  x?: number;
  y?: number;
  confirmed?: boolean;
}) {
  const h = hashSeed(seat);
  const outerKind = h % 4; // 0: hex, 1: octagon, 2: shield, 3: diamond
  const innerKind = (h >>> 3) % 4; // 0: dot, 1: diamond, 2: triangle, 3: ring
  const stroke = colorCss || "currentColor";
  const r = size * 0.44;
  const cx = x + size * 0.5;
  const cy = y + size * 0.5;

  let outerD = "";
  if (outerKind === 0) {
    outerD = `M ${cx} ${cy - r} L ${cx + r * 0.87} ${cy - r * 0.5} L ${cx + r * 0.87} ${cy + r * 0.5} L ${cx} ${cy + r} L ${cx - r * 0.87} ${cy + r * 0.5} L ${cx - r * 0.87} ${cy - r * 0.5} Z`;
  } else if (outerKind === 1) {
    const k = r * 0.42;
    outerD = `M ${cx - k} ${cy - r} L ${cx + k} ${cy - r} L ${cx + r} ${cy - k} L ${cx + r} ${cy + k} L ${cx + k} ${cy + r} L ${cx - k} ${cy + r} L ${cx - r} ${cy + k} L ${cx - r} ${cy - k} Z`;
  } else if (outerKind === 2) {
    outerD = `M ${cx - r * 0.8} ${cy - r * 0.85} L ${cx + r * 0.8} ${cy - r * 0.85} L ${cx + r * 0.8} ${cy + r * 0.15} L ${cx} ${cy + r} L ${cx - r * 0.8} ${cy + r * 0.15} Z`;
  } else {
    outerD = `M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`;
  }

  const ir = r * 0.36;
  return (
    <g aria-hidden="true">
      <path
        d={outerD}
        fill={confirmed ? stroke : "var(--surface-recessed, #efe6dc)"}
        fill-opacity={confirmed ? 0.28 : 1}
        stroke={stroke}
        stroke-width={confirmed ? 2 : 1.4}
        stroke-linejoin="round"
      />
      {innerKind === 0 && <circle cx={cx} cy={cy} r={ir * 0.85} fill={stroke} />}
      {innerKind === 1 && (
        <path
          d={`M ${cx} ${cy - ir} L ${cx + ir} ${cy} L ${cx} ${cy + ir} L ${cx - ir} ${cy} Z`}
          fill={stroke}
        />
      )}
      {innerKind === 2 && (
        <path
          d={`M ${cx} ${cy - ir} L ${cx + ir} ${cy + ir * 0.85} L ${cx - ir} ${cy + ir * 0.85} Z`}
          fill={stroke}
        />
      )}
      {innerKind === 3 && (
        <circle cx={cx} cy={cy} r={ir * 0.9} fill="none" stroke={stroke} stroke-width="1.5" />
      )}
    </g>
  );
}

function resolveColor(token: string | undefined, fallback: string): string {
  switch (token) {
    case "none":
      return "none";
    case "accent":
      return "var(--primary, #e8846b)";
    case "danger":
      return "var(--destructive, #a63128)";
    case "surface":
      return "var(--surface, #fbf7f2)";
    case "muted":
      return "var(--muted-foreground, #6b6577)";
    case "currentColor":
      return "currentColor";
    default:
      return fallback;
  }
}

/** Pure JSX vector renderer for a `PolicyGlyphId` from `policy-glyphs.ts`. */
export function GlyphVector({
  id,
  x = 0,
  y = 0,
  size = 20,
  color,
  className,
}: {
  id: PolicyGlyphId;
  x?: number;
  y?: number;
  size?: number;
  color?: string;
  className?: string;
}) {
  const def = getPolicyGlyph(id);
  const scale = size / 32;
  return (
    <g
      transform={`translate(${x} ${y}) scale(${scale})`}
      class={className}
      style={color ? { color } : undefined}
      aria-label={def.ariaLabel}
    >
      {def.primitives.map((prim: GlyphPrimitive, idx: number) => {
        const fill = resolveColor(prim.fill, "none");
        const stroke = resolveColor(prim.stroke, prim.fill === "none" || !prim.fill ? "currentColor" : "none");
        const sw = prim.strokeWidth ?? 2;
        if (prim.kind === "path") {
          return (
            <path
              key={idx}
              d={prim.d}
              fill={fill}
              stroke={stroke}
              stroke-width={sw}
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-dasharray={prim.dash}
            />
          );
        }
        if (prim.kind === "circle") {
          return (
            <circle
              key={idx}
              cx={prim.cx}
              cy={prim.cy}
              r={prim.r}
              fill={fill}
              stroke={stroke}
              stroke-width={sw}
              stroke-dasharray={prim.dash}
            />
          );
        }
        return (
          <rect
            key={idx}
            x={prim.x}
            y={prim.y}
            width={prim.width}
            height={prim.height}
            rx={prim.rx}
            fill={fill}
            stroke={stroke}
            stroke-width={sw}
            stroke-dasharray={prim.dash}
          />
        );
      })}
    </g>
  );
}

/** Pure Threshold Vessel SVG: ALWAYS shows notch + hatched band + countable ticks; side pin ONLY on verified evalValue. */
export function ThresholdVesselSvg({
  vessel,
  hatchId,
}: {
  vessel: ThresholdVesselLayout;
  hatchId: string;
}) {
  const {
    x,
    y,
    width,
    height,
    notchNorm,
    upperNotchNorm,
    stopStyle,
    acceptedBands,
    evalPinNorm,
    evalSatisfied,
    tickNorms,
  } = vessel;
  const notchY = y + notchNorm * height;
  const upperY = upperNotchNorm !== undefined ? y + upperNotchNorm * height : undefined;
  const pinY = evalPinNorm !== null ? y + evalPinNorm * height : null;

  return (
    <g role="img" aria-label={vessel.ariaLabel}>
      {/* Hatched accepted zone (never overlaps threshold stroke) */}
      {acceptedBands.map(([y0, y1], i) => (
        <rect
          key={i}
          x={x + 1.5}
          y={y + y0 * height}
          width={Math.max(2, width - 3)}
          height={Math.max(1.5, (y1 - y0) * height)}
          fill={`url(#${hatchId})`}
        />
      ))}
      {/* Vessel outer frame */}
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={2.5}
        class="me-vessel-body"
        fill-opacity="0.16"
      />
      {/* Countable horizontal threshold ticks on left wall (2px crisp ink ticks, >=4px gaps) */}
      {tickNorms.map((tn, i) => {
        const ty = y + tn * height;
        return (
          <line
            key={`tick-${i}`}
            x1={x + 1.5}
            y1={ty}
            x2={x + 9}
            y2={ty}
            stroke="#1b2133"
            stroke-width="2"
            stroke-linecap="round"
            stroke-opacity="0.9"
          />
        );
      })}
      {/* Commodity/metric icon inside vessel (shifted clearly right of ticks for zero overlap) */}
      <GlyphVector
        id={vessel.glyphId}
        x={x + (width - Math.min(width - 12, 19)) * 0.5 + 4}
        y={y + (height - Math.min(width - 12, 19)) * 0.5}
        size={Math.min(width - 12, 19)}
      />
      {/* Threshold notch stop (bold 2.5px boundary bar) */}
      {stopStyle === "solid" && (
        <line x1={x - 2.5} y1={notchY} x2={x + width + 2.5} y2={notchY} class="me-vessel-stop-solid" />
      )}
      {stopStyle === "hollow" && (
        <g>
          <line x1={x - 1.5} y1={notchY} x2={x + width + 1} y2={notchY} class="me-vessel-stop-solid" stroke-dasharray="2.5 2" />
          <circle cx={x + width + 3} cy={notchY} r={2.4} class="me-vessel-stop-hollow" />
        </g>
      )}
      {stopStyle === "slot" && (
        <g>
          <line x1={x - 1} y1={notchY - 2} x2={x + width + 1} y2={notchY - 2} class="me-vessel-stop-solid" />
          <line x1={x - 1} y1={notchY + 2} x2={x + width + 1} y2={notchY + 2} class="me-vessel-stop-solid" />
        </g>
      )}
      {stopStyle === "split" && (
        <g>
          <line x1={x - 2} y1={notchY} x2={x + width * 0.36} y2={notchY} class="me-vessel-stop-solid" />
          <line x1={x + width * 0.64} y1={notchY} x2={x + width + 2} y2={notchY} class="me-vessel-stop-solid" />
        </g>
      )}
      {stopStyle === "twin" && (
        <g>
          <line x1={x - 2} y1={notchY} x2={x + width + 2} y2={notchY} class="me-vessel-stop-solid" />
          {upperY !== undefined && (
            <line x1={x - 2} y1={upperY} x2={x + width + 2} y2={upperY} class="me-vessel-stop-solid" />
          )}
        </g>
      )}
      {/* Side pin ONLY when verified evaluation-time evidence exists (NEVER EOD stock!) */}
      {pinY !== null && (
        <path
          d={`M ${x - 6} ${pinY - 3} L ${x - 1} ${pinY} L ${x - 6} ${pinY + 3} Z`}
          class={`me-vessel-pin${evalSatisfied === false ? " is-false" : ""}`}
        />
      )}
    </g>
  );
}

/** Pure recursive trigger-tree SVG renderer. */
export function TriggerTreeSvg({
  node,
  hatchId,
}: {
  node: TriggerNodeLayout;
  hatchId: string;
}) {
  return (
    <g aria-label={node.ariaLabel}>
      {node.wires.map((w, i) => (
        <path
          key={i}
          d={w.d}
          class={w.lit ? "me-track-confirmed" : "me-track-intent"}
          stroke-dasharray={w.lit ? undefined : "none"}
        />
      ))}
      {node.vessel && <ThresholdVesselSvg vessel={node.vessel} hatchId={hatchId} />}
      {!node.vessel && node.children.length === 0 && node.glyphId && (
        <GlyphVector
          id={node.glyphId}
          x={node.x}
          y={node.y}
          size={Math.min(node.width, node.height)}
          color={
            node.lit === true
              ? "var(--primary-text, #a84a36)"
              : node.lit === false
                ? "var(--destructive, #a63128)"
                : undefined
          }
        />
      )}
      {node.children.map((ch) => (
        <TriggerTreeSvg key={ch.id} node={ch} hatchId={hatchId} />
      ))}
    </g>
  );
}

/** Sculpted beads / tied bundles / crates (hollow = intent, filled = confirmed). */
export function QuantityTokensSvg({
  qty,
  color,
}: {
  qty: QuantityGlyphLayout | null;
  color?: string;
}) {
  if (!qty) return null;
  return (
    <g aria-hidden="true">
      {qty.tokens.map((tk, i) => {
        const cls = `me-qty-token ${tk.filled ? "is-filled" : "is-hollow"}`;
        if (tk.kind === "bead" || tk.kind === "pip") {
          const r = tk.size * 0.5;
          return (
            <circle
              key={i}
              cx={tk.x + r}
              cy={tk.y + r}
              r={r}
              class={cls}
              style={tk.filled && color ? { fill: color } : undefined}
            />
          );
        }
        if (tk.kind === "bundle") {
          return (
            <g key={i}>
              <rect
                x={tk.x}
                y={tk.y}
                width={tk.size}
                height={qty.height}
                rx={2}
                class={cls}
                style={tk.filled && color ? { fill: color } : undefined}
              />
              <line
                x1={tk.x}
                y1={tk.y + qty.height * 0.5}
                x2={tk.x + tk.size}
                y2={tk.y + qty.height * 0.5}
                stroke="var(--surface, #fbf7f2)"
                stroke-width="1.2"
              />
            </g>
          );
        }
        // Crate (>= 100)
        return (
          <g key={i}>
            <rect
              x={tk.x}
              y={tk.y}
              width={tk.size}
              height={tk.size}
              rx={1.2}
              class={cls}
              style={tk.filled && color ? { fill: color } : undefined}
            />
            <line
              x1={tk.x + 1}
              y1={tk.y + tk.size - 1}
              x2={tk.x + tk.size - 1}
              y2={tk.y + 1}
              stroke="var(--surface, #fbf7f2)"
              stroke-width="1"
            />
          </g>
        );
      })}
    </g>
  );
}

/** Pure action node renderer (verb pictogram + commodity + sculpted quantity tokens). */
export function ActionNodeSvg({ action, compact = false }: { action: ActionNodeLayout; compact?: boolean }) {
  const iconSize = compact ? 32 : 32;
  const goodSize = compact ? 26 : 26;
  return (
    <g role="img" aria-label={action.ariaLabel}>
      <GlyphVector
        id={action.verbGlyphId}
        x={action.x}
        y={action.y}
        size={iconSize}
        color={action.confirmed ? "#b8742f" : undefined}
      />
      {action.goodGlyphId && (
        <GlyphVector
          id={action.goodGlyphId}
          x={action.x + iconSize + 2}
          y={action.y + (iconSize - goodSize) * 0.5}
          size={goodSize}
          color={action.goodHex}
        />
      )}
      <QuantityTokensSvg qty={action.quantity} color={action.goodHex} />
    </g>
  );
}

/** Pure destination emblem renderer (House / Castle / Harbor / Market / Request Tray) + 12px leader arrow. */
export function DestinationEmblemSvg({ dest }: { dest: DestinationEmblemLayout }) {
  const arrowY = dest.y + dest.size * 0.5;
  const arrowStart = dest.x - 12;
  const arrowColor = dest.confirmed ? "var(--primary, #e8846b)" : "var(--border-strong, #c9b9a8)";
  const leaderArrow = (
    <path
      d={`M ${arrowStart} ${arrowY} L ${dest.x - 2} ${arrowY} M ${dest.x - 5.5} ${arrowY - 3} L ${dest.x - 2} ${arrowY} L ${dest.x - 5.5} ${arrowY + 3}`}
      fill="none"
      stroke={arrowColor}
      stroke-width={dest.confirmed ? 1.85 : 1.3}
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  );
  if (dest.kind === "seat" && dest.seat) {
    return (
      <g role="img" aria-label={dest.ariaLabel}>
        {leaderArrow}
        <HouseEmblemSvg seat={dest.seat} x={dest.x} y={dest.y} size={dest.size} confirmed={dest.confirmed} />
      </g>
    );
  }
  const gid: PolicyGlyphId = dest.glyphId ?? "loc-castle";
  return (
    <g role="img" aria-label={dest.ariaLabel}>
      {leaderArrow}
      <GlyphVector
        id={gid}
        x={dest.x}
        y={dest.y}
        size={dest.size}
        color={dest.confirmed ? "var(--primary-text, #a84a36)" : undefined}
      />
    </g>
  );
}

/** Pure 14-day firing sparkline SVG (bars only — ZERO numerals!). */
export function SparklineSvg({ sparkline }: { sparkline: SparklineLayout }) {
  return (
    <g role="img" aria-label={sparkline.ariaLabel}>
      <line
        x1={sparkline.x}
        y1={sparkline.baselineY}
        x2={sparkline.x + sparkline.width}
        y2={sparkline.baselineY}
        stroke="var(--border, #e3d6c8)"
        stroke-width="1"
      />
      {sparkline.bars.map((bar, i) => (
        <rect
          key={i}
          x={bar.x}
          y={bar.y}
          width={bar.width}
          height={bar.height}
          rx={0.75}
          class={`me-spark-bar${bar.active ? " is-active" : ""}`}
        />
      ))}
    </g>
  );
}

export const CircuitPlate = memo(function CircuitPlate({
  ownerSeat,
  ownerColorCss,
  circuits,
  hoveredPolicyId,
  selectedPolicyId,
  anchor,
  getAnchorPosition,
  onHoverPolicy,
  onSelectPolicy,
  onClose,
  className,
}: CircuitPlateProps) {
  const plateRef = useRef<HTMLDivElement | null>(null);
  const hatchId = useMemo(() => `me-hatch-${hashSeed(ownerSeat).toString(36)}`, [ownerSeat]);

  const sortedStrips: PolicyStripLayout[] = useMemo(() => {
    const ordered = [...circuits].sort((a, b) => a.orderIndex - b.orderIndex);
    return ordered.map((c) => layoutPolicyStrip(c, STRIP_WIDTH));
  }, [circuits]);

  // Ref-based rAF positioning — ZERO Preact re-renders on camera orbit/pan!
  useEffect(() => {
    const el = plateRef.current;
    if (!el) return;

    const applyPos = (pos: AnchorScreenPosition | null | undefined) => {
      if (!pos || pos.visible === false) {
        el.dataset.visible = "false";
        return;
      }
      const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
      const vh = typeof window !== "undefined" ? window.innerHeight : 720;
      const maxX = Math.max(12, vw - 428);
      const maxY = Math.max(12, vh - 220);
      // Clear the agent's 3D ME floor clock-dial cleanly (no overlap on S04 dial ring!)
      const x = Math.round(Math.max(12, Math.min(maxX, pos.x + 58)));
      const y = Math.round(Math.max(12, Math.min(maxY, pos.y - 36)));
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      el.dataset.visible = "true";
    };

    if (!getAnchorPosition) {
      applyPos(anchor ?? { x: 24, y: 80, visible: true });
      return;
    }

    let rafId = 0;
    const tick = () => {
      applyPos(getAnchorPosition());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [anchor, getAnchorPosition]);

  return (
    <div
      ref={plateRef}
      class={`me-circuit-plate${className ? ` ${className}` : ""}`}
      data-slot="circuit-plate"
      data-owner-seat={ownerSeat}
      data-visible={anchor?.visible === false ? "false" : "true"}
      role="region"
      aria-label={`Policy circuits for ${ownerSeat}`}
    >
      <div class="me-plate-header">
        <div class="me-plate-owner" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <HouseEmblemSvg seat={ownerSeat} size={24} colorCss={ownerColorCss} />
          </svg>
          <svg viewBox="0 0 32 32" width="16" height="16" aria-hidden="true">
            <GlyphVector id="loc-clock" x={0} y={0} size={32} />
          </svg>
        </div>
        {onClose && (
          <button
            type="button"
            class="me-plate-close"
            aria-label="Close policy circuit plate"
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              />
            </svg>
          </button>
        )}
      </div>

      <div class="me-plate-list" role="list" aria-label={`Ordered policies for ${ownerSeat}`}>
        {sortedStrips.map((strip) => {
          const isHovered = hoveredPolicyId === strip.policyId;
          const isSelected = selectedPolicyId === strip.policyId;
          return (
            <button
              key={strip.policyId}
              type="button"
              aria-label={strip.ariaLabel}
              aria-pressed={isSelected ? "true" : "false"}
              class={`me-strip-btn${isHovered ? " is-hovered" : ""}${isSelected ? " is-selected" : ""}`}
              onMouseEnter={() => onHoverPolicy?.(strip.policyId)}
              onMouseLeave={() => onHoverPolicy?.(null)}
              onFocus={() => onHoverPolicy?.(strip.policyId)}
              onBlur={() => onHoverPolicy?.(null)}
              onClick={() => onSelectPolicy?.(strip.policyId)}
            >
              <svg
                viewBox={`0 0 ${strip.width} ${strip.height}`}
                class="me-strip-svg"
                aria-hidden="true"
              >
                <defs>
                  <pattern
                    id={`${hatchId}-${strip.policyId}`}
                    width="5"
                    height="5"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <rect width="5" height="5" fill="#b8742f" fill-opacity="0.18" />
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="5"
                      stroke="#1b2133"
                      stroke-width="1.8"
                      stroke-opacity="0.58"
                    />
                  </pattern>
                </defs>

                {/* Static intent (hollow dashed) vs confirmed effect (solid lit) tracks */}
                {strip.tracks.map((tr) => (
                  <path
                    key={tr.id}
                    d={tr.d}
                    class={
                      tr.branch === "else"
                        ? `me-track-else${tr.confirmed ? " is-confirmed" : ""}`
                        : tr.confirmed
                          ? "me-track-confirmed"
                          : "me-track-intent"
                    }
                  />
                ))}

                {/* House Emblem */}
                <HouseEmblemSvg
                  seat={strip.ownerSeat}
                  x={strip.ownerEmblem.x}
                  y={strip.ownerEmblem.y}
                  size={strip.ownerEmblem.size}
                  colorCss={ownerColorCss}
                  confirmed={strip.doBranchLit || strip.elseBranchLit}
                />

                {/* Trigger Tree / Threshold Vessel */}
                <TriggerTreeSvg node={strip.trigger} hatchId={`${hatchId}-${strip.policyId}`} />

                {/* Mechanical Sunrise Gate (dark ink rim backing guarantees >= 3:1 grayscale contrast) */}
                {strip.gateState === "applied" && (
                  <rect
                    x={strip.gate.x + 2}
                    y={strip.gate.y + 2}
                    width={strip.gate.size - 4}
                    height={strip.gate.size - 4}
                    rx={5}
                    fill="#f2a679"
                    fill-opacity="0.22"
                    stroke="#1b2133"
                    stroke-width="1.6"
                  />
                )}
                <GlyphVector
                  id={strip.gateGlyphId}
                  x={strip.gate.x}
                  y={strip.gate.y}
                  size={strip.gate.size}
                  className={`me-gate-${strip.gateState}`}
                />

                {/* Refusal reason badge (if refused/partial) */}
                {strip.reasonGlyphId && (
                  <GlyphVector
                    id={strip.reasonGlyphId}
                    x={strip.gate.x + strip.gate.size - 8}
                    y={strip.gate.y - 4}
                    size={12}
                    color="var(--destructive, #a63128)"
                  />
                )}

                {/* Imported / Loop / Sealed badges */}
                {strip.badges.slice(0, 2).map((bid, bi) => (
                  <GlyphVector
                    key={bid}
                    id={bid}
                    x={strip.ownerEmblem.x - 4 + bi * 11}
                    y={strip.ownerEmblem.y - 7}
                    size={11}
                  />
                ))}

                {/* Primary Action + Commodity + Sculpted Quantity */}
                {strip.action && <ActionNodeSvg action={strip.action} compact />}

                {/* Destination Emblem (House / Castle / Harbor / Request Tray) */}
                {strip.destination && <DestinationEmblemSvg dest={strip.destination} />}

                {/* 14-day Firing Sparkline */}
                <SparklineSvg sparkline={strip.sparkline} />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
});
