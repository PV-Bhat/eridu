/** Live observability readout for the active lens. Mounted in the south legend drawer and the Agents roster rail. */

import { useMemo, useState } from "preact/hooks";
import { soundscape } from "../soundscape";
import type { InfoView, ResearchDayFrame } from "../types";
import { Button } from "../ui/primitives";
import {
  LENS_OBSERVABILITY_PROFILES,
  buildOtelDaySnapshot,
  computeLensDiagnostics,
  lensMetrics,
  otelFileName,
  type ObservabilityLens,
} from "./lens-diagnostics";
import "./observability-lens-panel.css";

export interface ObservabilityLensPanelProps {
  frame: ResearchDayFrame;
  lens: ObservabilityLens;
  /** The curtain is already showing this lens beside the city. */
  curtainActive: boolean;
  /** After Day 100 only the score was recorded, so the readout still describes the Day 100 city. */
  act2?: boolean;
  /** Defaults to open on desktop and collapsed on phones. */
  defaultOpen?: boolean;
  /** Omitted where the curtain is unavailable, as in a live game. */
  onToggleCurtain?: (rightView: InfoView) => void;
}

function downloadOtelSnapshot(frame: ResearchDayFrame, lens: ObservabilityLens) {
  const json = JSON.stringify(buildOtelDaySnapshot(frame, lens), null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = otelFileName(frame);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ObservabilityLensPanel({
  frame,
  lens,
  curtainActive,
  act2 = false,
  defaultOpen,
  onToggleCurtain,
}: ObservabilityLensPanelProps) {
  const [open, setOpen] = useState(() => defaultOpen ?? window.innerWidth >= 900);
  const [transferOpen, setTransferOpen] = useState(false);
  const diagnostics = useMemo(() => computeLensDiagnostics(frame), [frame]);
  const metrics = lensMetrics(diagnostics, lens);
  const profile = LENS_OBSERVABILITY_PROFILES[lens];
  const showsOversight = lens === "awake" || lens === "policies";

  return (
    <section class="obl" data-testid="observability-readout" data-lens={lens} aria-label="Observability Lens Readout">
      <button type="button" class="obl-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span class="obl-head-text">
          <span class="obl-pattern">{profile.patternName}</span>
          <span class="obl-day">{act2 ? "Day 100 record" : `Day ${diagnostics.day}`}</span>
        </span>
        <svg class="obl-chevron" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>

      {showsOversight && (
        <p class="obl-status" data-status={diagnostics.oversight.status}>{diagnostics.oversight.status}</p>
      )}

      <dl class="obl-metrics">
        {(open ? metrics : metrics.slice(0, 2)).map((m) => (
          <div key={m.id} class="obl-metric" title={m.hint}>
            <dt>{m.label}</dt>
            <dd>{m.value}</dd>
          </div>
        ))}
      </dl>

      {open && (
        <>
          <p class="obl-note"><b>What to look for</b> {profile.whatToLookFor}</p>
          <button
            type="button"
            class="ui-collapsible-trigger obl-transfer-trigger"
            aria-expanded={transferOpen}
            onClick={() => setTransferOpen((v) => !v)}
          >
            How this transfers to any AI swarm
          </button>
          {transferOpen && <p class="obl-note" data-testid="observability-transfer">{profile.generalizedTransfer}</p>}
          <div class="obl-actions">
            {onToggleCurtain && (
              <Button
                size="xs"
                title={profile.recommendedCurtain.label}
                onClick={() => onToggleCurtain(profile.recommendedCurtain.rightView)}
              >
                {curtainActive ? "Exit Curtain" : "Compare with Curtain"}
              </Button>
            )}
            <Button
              size="xs"
              title="Download this day as OpenTelemetry style JSON"
              onClick={() => {
                downloadOtelSnapshot(frame, lens);
                soundscape.playUiClick("paper");
              }}
            >
              Export OTel Trace
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
