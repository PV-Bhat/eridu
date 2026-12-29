import type { ComponentChildren } from "preact";

export function Beat({
  id,
  num,
  headline,
  serifHeadline = false,
  lead,
  children,
  controls,
  consequence,
  disclosureLabel,
  disclosureOpen,
  onToggleDisclosure,
  disclosureContent,
  footnote,
  bridge,
}: {
  id?: string;
  num?: string;
  headline: string;
  serifHeadline?: boolean;
  lead?: string;
  children: ComponentChildren;
  controls?: ComponentChildren;
  consequence?: string;
  disclosureLabel?: string;
  disclosureOpen?: boolean;
  onToggleDisclosure?: () => void;
  disclosureContent?: ComponentChildren;
  footnote?: string;
  bridge?: string;
}) {
  return (
    <section class="guide-beat" id={id}>
      {id && (
        <span class="guide-beat-divider" aria-hidden="true">
          <span class="g-sun-mark is-sm" />
        </span>
      )}
      <div class="guide-inner">
        <div class="guide-beat-head">
          {num && <span class="guide-beat-num">{num}</span>}
          <h2 class={serifHeadline ? "is-serif" : undefined}>{headline}</h2>
          {lead && <p class="guide-beat-lead">{lead}</p>}
        </div>

        <div class="guide-stage">{children}</div>

        {controls && <div class="guide-controls">{controls}</div>}

        {consequence && (
          <p class="guide-consequence" key={consequence} aria-live="polite">
            {consequence}
          </p>
        )}

        {disclosureLabel && onToggleDisclosure && (
          <div class="guide-disclosure-wrap">
            <button
              type="button"
              class="guide-disclosure-btn"
              aria-expanded={Boolean(disclosureOpen)}
              onClick={onToggleDisclosure}
            >
              {disclosureOpen ? "Hide" : disclosureLabel}
            </button>
            {disclosureOpen && disclosureContent && (
              <div class="guide-disclosure-body">{disclosureContent}</div>
            )}
          </div>
        )}

        {footnote && <p class="guide-footnote">{footnote}</p>}
        {bridge && <p class="guide-bridge">{bridge}</p>}
      </div>
    </section>
  );
}
