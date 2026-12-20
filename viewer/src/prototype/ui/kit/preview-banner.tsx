/**
 * Shared Kit — PreviewBanner (Law 3 & §II-C).
 * Persistent truth strip mounted directly under the north bar whenever a city tier
 * preview override is active. Never rewrites recorded castle level or provenance;
 * survives panel closes and Study day, and clears only on Return or Escape.
 * Track C owns any further visual polish inside this component body.
 */

import { useEffect } from "preact/hooks";
import "./kit.css";

export interface PreviewBannerProps {
  previewTier: number | null | undefined;
  recordedTier: number;
  onReturn: () => void;
}

export function PreviewBanner({ previewTier, recordedTier, onReturn }: PreviewBannerProps) {
  useEffect(() => {
    if (previewTier == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onReturn();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewTier, onReturn]);

  if (previewTier == null) return null;

  return (
    <div
      class="ui-preview-banner"
      role="status"
      aria-live="polite"
      data-preview-banner="1"
    >
      <span class="ui-preview-banner-text">
        Previewing city tier <span class="ui-mono">{previewTier}</span> · the record is tier{" "}
        <span class="ui-mono">{recordedTier}</span>
      </span>
      <button type="button" class="ui-btn ui-btn--outline ui-btn--xs" onClick={onReturn}>
        Return to the record
      </button>
    </div>
  );
}
