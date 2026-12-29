/**
 * Shared Kit — InspectorFrame (Law 1, Law 2, Law 6).
 * One east sheet frame for Governor, Shipment, and Building inspectors:
 * sticky header below `--nav-h + 12px`, single close button, optional expand control,
 * scrollable body, and optional sticky footer.
 */

import type { ComponentChildren } from "preact";
import "../inspector/inspector-frame.css";

export interface InspectorFrameProps {
  title: ComponentChildren;
  subtitle?: ComponentChildren;
  headerLeft?: ComponentChildren;
  headerActions?: ComponentChildren;
  footer?: ComponentChildren;
  onClose: () => void;
  closeLabel?: string;
  expanded?: boolean;
  onToggleExpand?: () => void;
  autoHeight?: boolean;
  ariaLabel?: string;
  className?: string;
  children: ComponentChildren;
}

export function InspectorFrame({
  title,
  subtitle,
  headerLeft,
  headerActions,
  footer,
  onClose,
  closeLabel = "Close inspector",
  expanded = false,
  onToggleExpand,
  autoHeight = false,
  ariaLabel,
  className,
  children,
}: InspectorFrameProps) {
  const classes = [
    "ui-inspector-frame",
    autoHeight ? "is-auto-height" : "",
    expanded ? "is-expanded" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <aside class={classes} aria-label={ariaLabel ?? (typeof title === "string" ? title : "Inspector")}>
      <header class="ui-inspector-head">
        {headerLeft}
        <div class="ui-inspector-title-group">
          <h2 class="ui-inspector-title">{title}</h2>
          {subtitle && <span class="ui-inspector-subtitle">{subtitle}</span>}
        </div>
        <div class="ui-inspector-actions">
          {headerActions}
          {onToggleExpand && (
            <button
              type="button"
              class="ui-inspector-close"
              aria-pressed={expanded}
              aria-label={expanded ? "Dock inspector width" : "Expand inspector width"}
              title={expanded ? "Dock width" : "Expand inspector"}
              onClick={onToggleExpand}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                {expanded ? (
                  <path d="M10 3v4h4M6 13V9H2M14 2l-4 4M2 14l4-4" />
                ) : (
                  <path d="M10 2h4v4M6 14H2v-4M14 2l-4.5 4.5M2 14l4.5-4.5" />
                )}
              </svg>
            </button>
          )}
          <button
            type="button"
            class="ui-inspector-close"
            onClick={onClose}
            aria-label={closeLabel}
            title="Close (Esc)"
          >
            ×
          </button>
        </div>
      </header>
      <div class="ui-inspector-body">{children}</div>
      {footer && <footer class="ui-inspector-foot">{footer}</footer>}
    </aside>
  );
}
