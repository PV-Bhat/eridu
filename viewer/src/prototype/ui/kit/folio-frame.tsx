/**
 * Shared Kit — FolioFrame & unified 7-page FolioPage state (Law 1, Law 2, Part II).
 *
 * The book of the city: seven full-sheet pages behind one persistent tab bar:
 *   Citizens · Board · Messages · Policy web · Trade web · Economy · Achievements
 */

import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import "./kit.css";

export type FolioPage =
  | "citizens"
  | "board"
  | "messages"
  | "policies"
  | "trade"
  | "economy"
  | "achievements";

export interface FolioPageDef {
  readonly id: FolioPage;
  readonly label: string;
}

export const FOLIO_PAGES: readonly FolioPageDef[] = [
  { id: "citizens", label: "Citizens" },
  { id: "board", label: "Board" },
  { id: "messages", label: "Messages" },
  { id: "policies", label: "Policy web" },
  { id: "trade", label: "Trade web" },
  { id: "economy", label: "Economy" },
  { id: "achievements", label: "Achievements" },
] as const;

export interface FolioFrameProps {
  activePage: FolioPage;
  onChangePage: (page: FolioPage) => void;
  onClose: () => void;
  /** Optional serif page title (defaults to active page label). */
  title?: string;
  /** Optional contextual metadata or single primary action on the right of the header. */
  headerRight?: ComponentChildren;
  /** Optional counts keyed by page id. */
  counts?: Partial<Record<FolioPage, number>>;
  className?: string;
  children: ComponentChildren;
}

export function FolioFrame({
  activePage,
  onChangePage,
  onClose,
  title,
  headerRight,
  counts,
  className,
  children,
}: FolioFrameProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeDef = FOLIO_PAGES.find((p) => p.id === activePage) ?? FOLIO_PAGES[0]!;
  const heading = title ?? activeDef.label;

  return (
    <section
      class={className ? `ui-folio-frame ${className}` : "ui-folio-frame"}
      role="dialog"
      aria-modal="false"
      aria-label={`${heading} — City folio`}
      data-folio-page={activePage}
    >
      <header class="ui-folio-head">
        <div class="ui-folio-head-top">
          <h1 class="ui-folio-heading">{heading}</h1>
          <div class="ui-folio-head-right">
            {headerRight}
            <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <nav class="ui-tabs-list ui-folio-tabs" role="tablist" aria-label="City folio pages">
          {FOLIO_PAGES.map((page) => {
            const isActive = page.id === activePage;
            const count = counts?.[page.id];
            return (
              <button
                key={page.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-state={isActive ? "active" : "inactive"}
                class={`ui-tabs-trigger${isActive ? " is-active" : ""}`}
                onClick={() => onChangePage(page.id)}
              >
                <span>{page.label}</span>
                {count !== undefined && <span class="ui-tabs-count">{count}</span>}
              </button>
            );
          })}
        </nav>
      </header>
      <div class="ui-folio-body" role="tabpanel" aria-label={activeDef.label}>
        {children}
      </div>
    </section>
  );
}
