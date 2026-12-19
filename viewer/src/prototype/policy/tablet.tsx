/**
 * OpenERiDU Sprint 3 — Inspector-Scale Policy Circuit Tablet (`policy/tablet.tsx`)
 *
 * ZERO-TEXT LAW:
 * - Default collapsed state renders ZERO visible DOM text nodes (pure geometric SVG).
 * - Full nested trigger tree, enlarged 14-day sparkline, imported-from chain emblem,
 *   and separate hollow "sunset" EOD stock reference markers (NEVER mixed into trigger vessels!).
 * - SOLE text escape hatch across the entire Policy Board is the collapsed `</>` icon button
 *   in the top corner, which reveals raw `whenText / doText / elseText` + provenance ONLY on
 *   explicit click!
 */

import { memo, useMemo, useState } from "preact/compat";
import type { PolicyCircuit, PolicyRecord } from "../types";
import {
  ActionNodeSvg,
  DestinationEmblemSvg,
  GlyphVector,
  HouseEmblemSvg,
  SparklineSvg,
  TriggerTreeSvg,
} from "./circuit-plate";
import { layoutPolicyTablet } from "./policy-layout";
import "./tablet.css";

export interface PolicyTabletProps {
  circuit: PolicyCircuit;
  /** Optional `PolicyRecord` supplying raw source strings for the collapsed `</>` escape hatch. */
  record?: PolicyRecord | null;
  ownerColorCss?: string;
  /** End-of-day stock reference map — displayed strictly as separate hollow "sunset" markers! */
  eodStockByGood?: Readonly<Record<string, number>>;
  onClose?: () => void;
  className?: string;
}

export const PolicyTablet = memo(function PolicyTablet({
  circuit,
  record,
  ownerColorCss,
  eodStockByGood,
  onClose,
  className,
}: PolicyTabletProps) {
  const [sourceOpen, setSourceOpen] = useState(false);

  const layout = useMemo(
    () => layoutPolicyTablet(circuit, eodStockByGood, record ?? undefined),
    [circuit, eodStockByGood, record],
  );

  const hatchId = useMemo(
    () => `me-tab-hatch-${circuit.ownerSeat}-${circuit.policyId}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
    [circuit.ownerSeat, circuit.policyId],
  );

  return (
    <div
      class={`me-tablet${className ? ` ${className}` : ""}`}
      data-slot="policy-tablet"
      data-policy-id={circuit.policyId}
      role="dialog"
      aria-label={layout.ariaLabel}
    >
      <div class="me-tablet-head">
        <div class="me-tablet-identity" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
            <HouseEmblemSvg
              seat={circuit.ownerSeat}
              size={28}
              colorCss={ownerColorCss}
              confirmed={layout.doBranchLit || layout.elseBranchLit}
            />
          </svg>
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <GlyphVector id={layout.gateGlyphId} x={0} y={0} size={32} className={`me-gate-${layout.gateState}`} />
          </svg>
          {layout.badges.map((bid) => (
            <svg key={bid} viewBox="0 0 32 32" width="18" height="18" aria-hidden="true">
              <GlyphVector id={bid} x={0} y={0} size={32} />
            </svg>
          ))}
          {circuit.importedFrom && (
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <HouseEmblemSvg seat={circuit.importedFrom.authorSeat} size={24} />
            </svg>
          )}
        </div>

        <div class="me-tablet-actions">
          {/* Sole collapsed `</>` text escape hatch — reveals raw source ONLY on explicit click */}
          <button
            type="button"
            class="me-tablet-icon-btn"
            aria-expanded={sourceOpen ? "true" : "false"}
            aria-label="Toggle raw policy source code"
            data-slot="tablet-source-toggle"
            onClick={() => setSourceOpen((v) => !v)}
          >
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
              <path
                d="M7 6L3 10l4 4M13 6l4 4-4 4M11 4.5l-2 11"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>

          {onClose && (
            <button
              type="button"
              class="me-tablet-icon-btn"
              aria-label="Close policy tablet"
              onClick={onClose}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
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
      </div>

      {/* Main full-scale SVG circuit */}
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        class="me-tablet-canvas"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={hatchId}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="var(--accent-warm, #b8742f)"
              stroke-width="1.4"
              stroke-opacity="0.45"
            />
          </pattern>
        </defs>

        {layout.tracks.map((tr) => (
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

        <HouseEmblemSvg
          seat={layout.ownerSeat}
          x={layout.ownerEmblem.x}
          y={layout.ownerEmblem.y}
          size={layout.ownerEmblem.size}
          colorCss={ownerColorCss}
          confirmed={layout.doBranchLit || layout.elseBranchLit}
        />

        <TriggerTreeSvg node={layout.trigger} hatchId={hatchId} />

        <GlyphVector
          id={layout.gateGlyphId}
          x={layout.gate.x}
          y={layout.gate.y}
          size={layout.gate.size}
          className={`me-gate-${layout.gateState}`}
        />

        {layout.reasonGlyphId && (
          <GlyphVector
            id={layout.reasonGlyphId}
            x={layout.gate.x + layout.gate.size - 10}
            y={layout.gate.y - 6}
            size={15}
            color="var(--destructive, #a63128)"
          />
        )}

        {layout.thenActions.map((act) => (
          <ActionNodeSvg key={`do-${act.stepIndex}`} action={act} />
        ))}
        {layout.elseActions.map((act) => (
          <ActionNodeSvg key={`else-${act.stepIndex}`} action={act} />
        ))}

        {layout.thenDestination && <DestinationEmblemSvg dest={layout.thenDestination} />}
        {layout.elseDestination && <DestinationEmblemSvg dest={layout.elseDestination} />}

        <SparklineSvg sparkline={layout.sparkline} />
      </svg>

      {/* Separate hollow "sunset" EOD stock reference strip (NEVER inside trigger vessels!) */}
      {layout.sunsetStockRefs.length > 0 && (
        <div
          class="me-sunset-strip"
          role="group"
          aria-label="End-of-day stock reference markers (separate from trigger evaluation)"
        >
          <svg viewBox="0 0 32 32" width="16" height="16" aria-hidden="true">
            <GlyphVector id="state-sleeping" x={0} y={0} size={32} color="var(--muted-foreground, #6b6577)" />
          </svg>
          {layout.sunsetStockRefs.map((ref) => (
            <div key={ref.good} class="me-sunset-item" role="img" aria-label={ref.ariaLabel}>
              <svg viewBox="0 0 42 22" width="42" height="22" aria-hidden="true">
                <GlyphVector id={ref.glyphId} x={0} y={3} size={16} color="var(--muted-foreground, #6b6577)" />
                <rect
                  x={20}
                  y={2}
                  width={18}
                  height={18}
                  rx={2}
                  fill="none"
                  stroke="var(--muted-foreground, #6b6577)"
                  stroke-width="1.2"
                  stroke-dasharray="2 2"
                />
                <circle
                  cx={29}
                  cy={2 + ref.norm * 18}
                  r={2.5}
                  fill="none"
                  stroke="var(--foreground-secondary, #43495c)"
                  stroke-width="1.4"
                />
              </svg>
            </div>
          ))}
        </div>
      )}

      {/* Explicit raw source disclosure — mounted ONLY after clicking `</>` */}
      {sourceOpen && (
        <div class="me-tablet-source" data-slot="tablet-source-panel">
          <div class="me-tablet-source-row">
            <span class="me-tablet-source-key">id:</span>
            <span>
              {circuit.ownerSeat}/{circuit.policyId} v{circuit.version} (#{circuit.orderIndex + 1})
            </span>
          </div>
          {circuit.importedFrom && (
            <div class="me-tablet-source-row">
              <span class="me-tablet-source-key">imported:</span>
              <span>
                {circuit.importedFrom.authorSeat} · {circuit.importedFrom.entryRef}
                {circuit.importedFrom.broken ? " (broken)" : ""}
              </span>
            </div>
          )}
          <div class="me-tablet-source-row">
            <span class="me-tablet-source-key">when:</span>
            <span>{record?.whenText ?? JSON.stringify(circuit.trigger)}</span>
          </div>
          <div class="me-tablet-source-row">
            <span class="me-tablet-source-key">do:</span>
            <span>{record?.doText ?? JSON.stringify(circuit.thenBranch)}</span>
          </div>
          {(record?.elseText || circuit.elseBranch.length > 0) && (
            <div class="me-tablet-source-row">
              <span class="me-tablet-source-key">else:</span>
              <span>{record?.elseText || JSON.stringify(circuit.elseBranch)}</span>
            </div>
          )}
          <div class="me-tablet-source-row">
            <span class="me-tablet-source-key">evidence:</span>
            <span>
              {circuit.evidence.length} event(s), {layout.confirmedEffectCount} confirmed effect(s)
            </span>
          </div>
        </div>
      )}
    </div>
  );
});
