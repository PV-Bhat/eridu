/**
 * OpenERiDU Sprint 3 — 4-Second Zero-Text Onboarding Micro-Animation (`policy/glyph-primer.tsx`)
 *
 * Fits cleanly in the bottom-left Policy Legend slot. Loops a wordless 4-second story:
 * - Row 1: Bread vessel pin crosses its threshold -> Mechanical Sunrise Gate opens ->
 *          raised beads flow into a house emblem.
 * - Row 2: Bread vessel pin stays below threshold -> crimson sawtooth shutter jams closed.
 *
 * STRICT ZERO-TEXT LAW: ZERO visible DOM text nodes, ZERO digits, ZERO letters, ZERO emoji.
 */

import { memo } from "preact/compat";
import { GlyphVector, HouseEmblemSvg } from "./circuit-plate";
import "./glyph-primer.css";

export interface GlyphPrimerProps {
  className?: string;
}

export const GlyphPrimer = memo(function GlyphPrimer({ className }: GlyphPrimerProps) {
  return (
    <div
      class={`me-glyph-primer${className ? ` ${className}` : ""}`}
      data-slot="glyph-primer"
      role="img"
      aria-label="Policy legend animation: when a commodity crosses its threshold, the sunrise gate opens and beads flow to the destination house; when it falls short, the crimson sawtooth shutter jams closed."
    >
      <svg viewBox="0 0 248 84" class="me-primer-svg" aria-hidden="true">
        <defs>
          <pattern
            id="me-primer-hatch"
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="5"
              stroke="var(--accent-warm, #b8742f)"
              stroke-width="1.2"
              stroke-opacity="0.45"
            />
          </pattern>
        </defs>

        {/* Row 1: Threshold crossed -> Sunrise Gate opens -> Beads flow to house */}
        <g transform="translate(0, 4)">
          <path
            d="M 38 18 L 74 18 M 102 18 L 194 18"
            fill="none"
            stroke="var(--primary, #f08a45)"
            stroke-width="2"
            stroke-linecap="round"
          />
          {/* Threshold vessel */}
          <rect x="14" y="4" width="22" height="28" rx="2.5" fill="var(--surface-recessed, #efe6dc)" stroke="var(--foreground-secondary, #43495c)" stroke-width="1.3" />
          <rect x="15.5" y="5.5" width="19" height="12" fill="url(#me-primer-hatch)" />
          <GlyphVector id="good-bread" x={17} y={10} size={16} />
          <line x1="12" y1="18" x2="38" y2="18" stroke="var(--foreground, #1b2133)" stroke-width="1.8" />
          {/* Evaluation pin rising past threshold */}
          <g class="me-primer-pin-pass">
            <path d="M 7 15 L 12 18 L 7 21 Z" fill="var(--primary, #f08a45)" stroke="var(--foreground, #1b2133)" stroke-width="0.9" />
          </g>

          {/* Mechanical Sunrise Gate (applied — dark ink #263342 frame/rail + peach #F2A679 sun dome) */}
          <g class="me-primer-gate-open">
            <rect
              x="75"
              y="5"
              width="26"
              height="26"
              rx="4"
              fill="#f2a679"
              fill-opacity="0.22"
              stroke="#1b2133"
              stroke-width="1.6"
            />
            <GlyphVector id="gate-applied" x={74} y={4} size={28} color="#263342" />
          </g>

          {/* Flowing raised beads */}
          <circle cx="114" cy="18" r="3.2" fill="var(--primary, #f08a45)" stroke="var(--foreground, #1b2133)" stroke-width="0.8" class="me-primer-bead-1" />
          <circle cx="114" cy="18" r="3.2" fill="var(--primary, #f08a45)" stroke="var(--foreground, #1b2133)" stroke-width="0.8" class="me-primer-bead-2" />
          <circle cx="114" cy="18" r="3.2" fill="var(--primary, #f08a45)" stroke="var(--foreground, #1b2133)" stroke-width="0.8" class="me-primer-bead-3" />

          {/* Destination house emblem */}
          <g class="me-primer-house-receive">
            <HouseEmblemSvg seat="primer-target" x={198} y={6} size={24} colorCss="var(--primary-text, #a84a36)" confirmed />
          </g>
        </g>

        {/* Row 2: Below threshold -> Sawtooth crimson shutter jams */}
        <g transform="translate(0, 46)">
          <path
            d="M 38 18 L 74 18 M 102 18 L 194 18"
            fill="none"
            stroke="var(--border-strong, #c9b9a8)"
            stroke-width="1.5"
            stroke-dasharray="3 3"
          />
          <rect x="14" y="4" width="22" height="28" rx="2.5" fill="var(--surface-recessed, #efe6dc)" stroke="var(--foreground-secondary, #43495c)" stroke-width="1.3" />
          <rect x="15.5" y="5.5" width="19" height="12" fill="url(#me-primer-hatch)" />
          <GlyphVector id="good-bread" x={17} y={10} size={16} />
          <line x1="12" y1="18" x2="38" y2="18" stroke="var(--foreground, #1b2133)" stroke-width="1.8" />
          {/* Evaluation pin failing below threshold */}
          <g class="me-primer-pin-fail">
            <path d="M 7 15 L 12 18 L 7 21 Z" fill="var(--destructive, #a63128)" stroke="var(--foreground, #1b2133)" stroke-width="0.9" />
          </g>

          {/* Stopped hollow beads blocked before the closed crimson shutter */}
          <circle cx="52" cy="18" r="3" fill="none" stroke="var(--muted-foreground, #6b6577)" stroke-width="1.3" />
          <circle cx="62" cy="18" r="3" fill="none" stroke="var(--muted-foreground, #6b6577)" stroke-width="1.3" />

          {/* Crimson shutter (refused — zero OCR lookalike) */}
          <g class="me-primer-shutter-jam">
            <GlyphVector id="gate-refused" x={74} y={4} size={28} color="var(--destructive, #a63128)" />
          </g>

          {/* Unlit house destination */}
          <HouseEmblemSvg seat="primer-target" x={198} y={6} size={24} colorCss="var(--muted-foreground, #6b6577)" />
        </g>
      </svg>
    </div>
  );
});
