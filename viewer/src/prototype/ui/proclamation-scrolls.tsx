import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ResearchDayFrame } from "../types";
import { isAllAgentsSleeping, resolveGovernorDisplay, WORLD_NAMES } from "../walker-dialogue";
import { WONDERS } from "./achievements/milestones";

export type ProclamationKind = "house" | "wonder" | "dispute" | "silent";

export interface ProclamationItem {
  id: string;
  kind: ProclamationKind;
  title: string;
  day: number;
  body: string;
  sealColor: string;
  seat?: string;
  governorName?: string;
  target: "seat" | "score" | "signals";
}

export interface ProclamationScrollsProps {
  frame: ResearchDayFrame | null | undefined;
  hidden?: boolean;
  onJumpSeat?: (seat: string, tab?: "policies" | "talk" | "trace") => void;
  onOpenScores?: () => void;
  onOpenSignals?: () => void;
}

const HOUSE_MILESTONES: ReadonlyArray<{ level: number; label: string }> = [
  { level: 12, label: WORLD_NAMES.houseTiers[11] },
  { level: 10, label: WORLD_NAMES.houseTiers[9] },
  { level: 6, label: WORLD_NAMES.houseTiers[5] },
  { level: 4, label: WORLD_NAMES.houseTiers[3] },
];

const SEAL_COLOR: Record<ProclamationKind, string> = {
  house: "#2f7a53",
  wonder: "#f08a45",
  dispute: "#b8462c",
  silent: "#4f6278",
};

/** Pure helper deriving grounded civic proclamations directly from live `ResearchDayFrame`. */
export function deriveProclamations(frame: ResearchDayFrame | null | undefined): ProclamationItem[] {
  if (!frame) return [];
  const items: ProclamationItem[] = [];
  const day = frame.day ?? 1;
  const score = frame.score ?? 0;

  // 1. The Councils Fall Silent (all Governors asleep / autopilot era)
  if (isAllAgentsSleeping(frame)) {
    items.push({
      id: `silent:${frame.sourceId}`,
      kind: "silent",
      title: "The Councils Fall Silent",
      day,
      body: "Every Governor rests behind quiet peristyle doors, yet standing charters keep ovens warm and harbor cranes turning.",
      sealColor: SEAL_COLOR.silent,
      target: "score",
    });
  }

  // 2. Dispute at the Gate (real refusals recorded on this day)
  if ((frame.totalRefusalsToday ?? 0) > 0) {
    const idx = frame.agents.findIndex((a) => (a.refusalsToday ?? 0) > 0);
    const contestedIdx = idx >= 0 ? idx : frame.agents.length > 0 ? 0 : -1;
    const contested = contestedIdx >= 0 ? frame.agents[contestedIdx]! : null;
    const gov = contested ? resolveGovernorDisplay(contested, contestedIdx) : null;
    items.push({
      id: `dispute:${frame.sourceId}:d${day}`,
      kind: "dispute",
      title: "Dispute at the Gate",
      day,
      body: `${frame.totalRefusalsToday} contested order${frame.totalRefusalsToday === 1 ? "" : "s"} turned back at the arch${gov ? ` near Governor ${gov.name}` : ""}.`,
      sealColor: gov?.colorCss ?? SEAL_COLOR.dispute,
      seat: contested?.seat,
      governorName: gov?.name,
      target: contested ? "seat" : "signals",
    });
  }

  // 3. A Wonder Rises (latest unlocked milestone from the single canonical ladder)
  let topWonder: (typeof WONDERS)[number] | null = null;
  for (const m of WONDERS) {
    if (score >= m.threshold) topWonder = m;
  }
  if (topWonder) {
    items.push({
      id: `wonder:${frame.sourceId}:${topWonder.threshold}`,
      kind: "wonder",
      title: "A Wonder Rises",
      day,
      body: `${topWonder.name} unlocked. ${topWonder.proclamationDetail}`,
      sealColor: SEAL_COLOR.wonder,
      target: "score",
    });
  }

  // 4. A House Rises (highest residential tier achieved across Governors)
  let bestIdx = frame.agents.length > 0 ? 0 : -1;
  for (let i = 1; i < frame.agents.length; i++) {
    if ((frame.agents[i]!.maxHouseLevel ?? 0) > (frame.agents[bestIdx!]!.maxHouseLevel ?? 0)) {
      bestIdx = i;
    }
  }
  const bestAgent = bestIdx >= 0 ? frame.agents[bestIdx]! : null;
  const bestLvl = bestAgent?.maxHouseLevel ?? 0;
  const hit = HOUSE_MILESTONES.find((h) => bestLvl >= h.level);
  if (bestAgent && hit) {
    const gov = resolveGovernorDisplay(bestAgent, bestIdx);
    items.push({
      id: `house:${frame.sourceId}:${hit.level}:${bestAgent.seat}`,
      kind: "house",
      title: "A House Rises",
      day,
      body: `A new ${hit.label} crowns the district of Governor ${gov.name}.`,
      sealColor: gov.colorCss || SEAL_COLOR.house,
      seat: bestAgent.seat,
      governorName: gov.name,
      target: "seat",
    });
  }

  return items;
}

/**
 * Top-left HUD Roman Scroll Inbox button & dropdown matching Open Eridu's
 * `[Lens]` and `[Curtain]` pill style (zero overlap with the right-hand Inspector).
 */
export function ProclamationScrolls({
  frame,
  hidden = false,
  onJumpSeat,
  onOpenScores,
  onOpenSignals,
}: ProclamationScrollsProps) {
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set());
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const sourceId = frame?.sourceId ?? "";

  useEffect(() => {
    setReadIds(new Set());
    setOpen(false);
  }, [sourceId]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const items = useMemo(() => deriveProclamations(frame), [frame]);
  const unreadCount = useMemo(
    () => items.reduce((acc, it) => acc + (readIds.has(it.id) ? 0 : 1), 0),
    [items, readIds],
  );

  if (hidden || !frame) return null;

  const markRead = (id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const markAllRead = () => setReadIds(new Set(items.map((i) => i.id)));

  const handleGoToSite = (item: ProclamationItem) => {
    markRead(item.id);
    setOpen(false);
    if (item.target === "seat" && item.seat && onJumpSeat) {
      onJumpSeat(item.seat, item.kind === "dispute" ? "talk" : "policies");
    } else if (item.target === "signals" && onOpenSignals) {
      onOpenSignals();
    } else if (onOpenScores) {
      onOpenScores();
    }
  };

  return (
    <div ref={wrapRef} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        class="eed-trigger"
        aria-label={unreadCount > 0 ? `Proclamations (${unreadCount} unread)` : "Proclamations"}
        aria-pressed={open}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="Civic Proclamations"
        style={{ position: "relative" }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2z" />
          <path d="M8 4v16" />
          <path d="M12 9h5" />
          <path d="M12 13h5" />
          <path d="M12 17h3" />
        </svg>
        <span class="eed-curtain-label">Scrolls</span>
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            style={{
              minWidth: "18px",
              height: "18px",
              padding: "0 4px",
              borderRadius: "var(--radius-xs)",
              background: "var(--primary)",
              color: "var(--primary-foreground)",
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              lineHeight: 1,
            }}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          aria-label="Civic Proclamations"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            left: 0,
            zIndex: 45,
            width: "min(336px, calc(100vw - 24px))",
            maxHeight: "min(420px, calc(100dvh - 140px))",
            overflowY: "auto",
            borderRadius: "var(--radius-lg)",
            border: "1px solid var(--border)",
            background: "var(--surface)",
            boxShadow: "var(--shadow-popover)",
            color: "var(--ink)",
            fontFamily: "var(--font-sans)",
          }}
        >
          <header
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 12px",
              borderBottom: "1px solid var(--hairline, rgba(30, 25, 20, 0.12))",
            }}
          >
            <strong style={{ fontFamily: "var(--font-serif, Georgia, serif)", fontSize: "16px", fontWeight: 500, color: "var(--ink, #1e1914)" }}>
              Civic Proclamations
            </strong>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  style={{
                    minHeight: "unset",
                    minWidth: "unset",
                    padding: "2px 6px",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--lapis, #24476e)",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  Mark read
                </button>
              )}
              <button
                type="button"
                aria-label="Close proclamations"
                onClick={() => setOpen(false)}
                style={{
                  minHeight: "26px",
                  minWidth: "26px",
                  padding: 0,
                  background: "none",
                  border: "1px solid var(--hairline, rgba(30, 25, 20, 0.14))",
                  borderRadius: "4px",
                  fontSize: "15px",
                  lineHeight: 1,
                  color: "var(--muted-foreground, #5a5046)",
                  cursor: "pointer",
                }}
              >
                ×
              </button>
            </div>
          </header>

          {items.length === 0 ? (
            <p style={{ margin: 0, padding: "14px 12px", fontSize: "12px", color: "var(--muted-foreground, #6b6156)" }}>
              No new proclamations have been sealed yet.
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: "10px", display: "grid", gap: "8px" }}>
              {items.map((item) => {
                const isRead = readIds.has(item.id);
                return (
                  <li
                    key={item.id}
                    style={{
                      padding: "10px 11px",
                      borderRadius: "6px",
                      border: "1px solid var(--hairline, rgba(30, 25, 20, 0.12))",
                      borderLeft: `3px solid ${item.sealColor}`,
                      background: isRead
                        ? "transparent"
                        : "color-mix(in srgb, var(--surface, #faf6ee) 80%, #ffffff)",
                      display: "grid",
                      gap: "5px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "6px" }}>
                      <strong style={{ fontFamily: "var(--font-serif, Georgia, serif)", fontSize: "14px", fontWeight: 600, color: "var(--ink, #1e1914)" }}>
                        {item.title}
                      </strong>
                      <small style={{ fontFamily: "var(--font-mono, monospace)", fontSize: "10.5px", color: "var(--muted-foreground, #6b6156)" }}>
                        Day {item.day}
                      </small>
                    </div>
                    <p style={{ margin: 0, fontSize: "12px", lineHeight: "1.42", color: "var(--ink, #1e1914)" }}>
                      {item.body}
                    </p>
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "2px" }}>
                      <button
                        type="button"
                        onClick={() => handleGoToSite(item)}
                        style={{
                          minHeight: "unset",
                          minWidth: "unset",
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "4px 10px",
                          borderRadius: "var(--radius-sm)",
                          cursor: "pointer",
                          border: "1px solid var(--primary)",
                          background: "var(--primary)",
                          color: "var(--primary-foreground)",
                        }}
                      >
                        Go to the site →
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
