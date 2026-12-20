/**
 * Project ERiDU — Side-by-Side Agent Player Card Comparator Tray
 * (`cards/deck-filters/deck-comparison-drawer.tsx`)
 *
 * Dawn-themed 2-to-3 Agent Player Card comparison tray with behavioral
 * archetype badges, stat delta ledger, 10-good stock diff bars (reusing
 * `<GoodIcon>`), and 1-click "Focus agent" / "Clear tray" controls.
 */

import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { GoodIcon, StateGlyph, GOOD_LABELS } from "../../assets/icons";
import { getHouseEmblem } from "../../stage/house-emblems";
import type { ResearchDayFrame } from "../../types";
import { compactNumber, stateNames } from "../card-model";
import {
  BEHAVIORAL_ARCHETYPES,
  MAX_COMPARISON_SLOTS,
  buildAgentCardModels,
  clampComparisonSeats,
  computeAgentDeltaMatrix,
  type AgentCardModel,
  type BehavioralArchetypeId,
  type BuildDeckModelsOptions,
  type StatDeltaCell,
  type StatDeltaRow,
} from "./deck-sort-filter";
import "./deck-comparison-drawer.css";

export interface DeckComparisonDrawerProps {
  /** Pre-built `AgentCardModel[]` from `buildAgentCardModels` or `enrichAstraCards`. */
  cards?: readonly AgentCardModel[];
  /** Optional `ResearchDayFrame` used to derive `AgentCardModel[]` if `cards` is omitted. */
  frame?: ResearchDayFrame;
  /** Optional options forwarded when deriving models from `frame`. */
  modelOptions?: BuildDeckModelsOptions;
  /** Selected seats currently pinned in the comparator tray (0..3 seats; optimal at 2 or 3). */
  selectedSeats: readonly string[];
  /** Optional controlled baseline seat for delta calculations (defaults to first selected seat). */
  baselineSeat?: string | null;
  /** Day number for header context (inferred from `frame` or first card when omitted). */
  day?: number;
  /** Act II mode flag (inferred from first card when omitted). */
  act2?: boolean;
  /** Maximum comparison slots (2 or 3; default 3). */
  maxSlots?: 2 | 3;
  /** 1-click "Focus agent" handler (selects seat and flies 3D camera). */
  onFocusAgent: (seat: string) => void;
  /** 1-click "Clear tray" handler. */
  onClearTray: () => void;
  /** Optional single-seat removal handler. */
  onRemoveSeat?: (seat: string) => void;
  /** Optional inline seat addition handler (shown when tray has open slots). */
  onAddSeat?: (seat: string) => void;
  /** Optional controlled baseline change callback. */
  onSelectBaseline?: (seat: string) => void;
  /** Optional drawer close callback (also triggered by Escape key). */
  onClose?: () => void;
}

function HouseCrestMark({ seat, index, size = 28 }: { seat: string; index: number; size?: number }): JSX.Element {
  const spec = useMemo(() => getHouseEmblem(seat, index), [seat, index]);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      focusable="false"
      aria-hidden="true"
    >
      <path
        d={spec.outerPathD}
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
      {spec.borderAccentPathD &&
        (spec.borderTreatment !== "beaded" ? (
          <path
            d={spec.borderAccentPathD}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.19}
            strokeLinecap="round"
            opacity={0.85}
          />
        ) : (
          <path d={spec.borderAccentPathD} fill="var(--surface, #faf6ee)" opacity={0.92} />
        ))}
      <path d={spec.cutoutPathD} fill="var(--surface, #faf6ee)" fillRule="evenodd" />
    </svg>
  );
}

function ArchetypeStamp({
  archetypeId,
  evidence,
}: {
  archetypeId: BehavioralArchetypeId;
  evidence: readonly string[];
}): JSX.Element {
  const meta = BEHAVIORAL_ARCHETYPES[archetypeId];
  const tooltip = evidence.length > 0 ? `${meta.label} · ${evidence.join(" · ")}` : `${meta.label} · ${meta.summary}`;
  return (
    <span
      className="dcd-archetype-badge"
      data-archetype-id={archetypeId}
      style={{ "--arch-accent": `var(${meta.accentVar})` }}
      title={tooltip}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 16 16"
        width={13}
        height={13}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={meta.glyphPath} />
      </svg>
      <span>{meta.label}</span>
    </span>
  );
}

function deltaToneClass(row: StatDeltaRow, cell: StatDeltaCell): string {
  if (cell.isBaseline || cell.deltaFromBaseline === 0) return "";
  if (row.higherIsBetter === true || row.key === "tradeNetFlow") {
    return cell.deltaFromBaseline > 0 ? "is-pos" : "is-neg";
  }
  return "";
}

export function DeckComparisonDrawer({
  cards: providedCards,
  frame,
  modelOptions,
  selectedSeats,
  baselineSeat: controlledBaseline,
  day: dayProp,
  act2: act2Prop,
  maxSlots = MAX_COMPARISON_SLOTS,
  onFocusAgent,
  onClearTray,
  onRemoveSeat,
  onAddSeat,
  onSelectBaseline,
  onClose,
}: DeckComparisonDrawerProps): JSX.Element {
  const [goodsScope, setGoodsScope] = useState<"all" | "active">("all");
  const [internalBaseline, setInternalBaseline] = useState<string | null>(null);

  const allCards = useMemo<readonly AgentCardModel[]>(() => {
    if (providedCards) return providedCards;
    if (frame) {
      return buildAgentCardModels(frame, {
        ...modelOptions,
        act2: act2Prop ?? modelOptions?.act2,
      });
    }
    return [];
  }, [providedCards, frame, modelOptions, act2Prop]);

  const cappedSeats = useMemo(
    () => clampComparisonSeats(selectedSeats, maxSlots),
    [selectedSeats, maxSlots],
  );

  const cardBySeat = useMemo(() => {
    const map = new Map<string, AgentCardModel>();
    for (const c of allCards) map.set(c.seat, c);
    return map;
  }, [allCards]);

  const selectedCards = useMemo(
    () =>
      cappedSeats
        .map((seat) => cardBySeat.get(seat))
        .filter((c): c is AgentCardModel => c !== undefined),
    [cappedSeats, cardBySeat],
  );

  const activeBaseline = controlledBaseline !== undefined ? controlledBaseline : internalBaseline;

  const matrix = useMemo(
    () => computeAgentDeltaMatrix(selectedCards, activeBaseline),
    [selectedCards, activeBaseline],
  );

  const availableToAdd = useMemo(() => {
    const chosen = new Set(selectedCards.map((c) => c.seat));
    return allCards.filter((c) => !chosen.has(c.seat));
  }, [allCards, selectedCards]);

  const day = dayProp ?? frame?.day ?? selectedCards[0]?.day ?? allCards[0]?.day;
  const act2 = act2Prop ?? selectedCards[0]?.act2 ?? allCards[0]?.act2 ?? false;

  useEffect(() => {
    if (!onClose || typeof window === "undefined") return;
    const win = window;
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape" && !ev.defaultPrevented) {
        ev.preventDefault();
        onClose?.();
      }
    }
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSetBaseline = (seat: string) => {
    if (onSelectBaseline) {
      onSelectBaseline(seat);
    } else {
      setInternalBaseline(seat);
    }
  };

  const visibleGoods = useMemo(() => {
    if (goodsScope === "all") return matrix.goodsDiff;
    const filtered = matrix.goodsDiff.filter((row) => row.totalAcrossCompared > 0);
    return filtered.length > 0 ? filtered : matrix.goodsDiff;
  }, [matrix.goodsDiff, goodsScope]);

  const wealthLeader = useMemo(() => {
    const seat = matrix.byMetric.wealth.leaderSeats[0];
    return seat ? cardBySeat.get(seat) ?? selectedCards[0] ?? null : selectedCards[0] ?? null;
  }, [matrix.byMetric.wealth.leaderSeats, cardBySeat, selectedCards]);

  const colCountClass = selectedCards.length >= 3 ? "dcd-columns--3" : "dcd-columns--2";
  const slotIndices = maxSlots === 2 ? [0, 1] : [0, 1, 2];

  return (
    <section
      className="dcd-drawer"
      role={onClose ? "dialog" : "region"}
      aria-label="Compare citizens"
      data-dcd-count={String(selectedCards.length)}
    >
      {/* Header */}
      <header className="dcd-head">
        <div className="dcd-head-copy">
          <div className="dcd-title-row">
            <h2 className="dcd-title">Compare citizens</h2>
            <span className="dcd-slot-meta" aria-live="polite">
              <span className="dcd-num">{selectedCards.length}</span> of <span className="dcd-num">{maxSlots}</span> compared
              {day !== undefined ? <> · Day <span className="dcd-num">{day}</span></> : null}
              {act2 ? " · Rules running" : ""}
            </span>
          </div>
          <div className="dcd-slot-bar" aria-hidden="true">
            {slotIndices.map((idx) => (
              <span
                key={idx}
                className={`dcd-slot-pip${idx < selectedCards.length ? " is-filled" : ""}`}
              />
            ))}
          </div>
        </div>

        <div className="dcd-head-actions">
          {onAddSeat && selectedCards.length < maxSlots && availableToAdd.length > 0 && (
            <select
              className="dcd-add-select"
              aria-label="Add citizen to comparison tray"
              value=""
              onChange={(ev) => {
                const next = ev.currentTarget.value;
                if (next) onAddSeat(next);
              }}
            >
              <option value="">Add citizen…</option>
              {availableToAdd.map((card) => (
                <option key={card.seat} value={card.seat}>
                  #{card.rank} {card.identity.nickname} · {card.archetype.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="dcd-clear-btn"
            data-dcd-action="clear-tray"
            disabled={selectedCards.length === 0}
            onClick={onClearTray}
          >
            Clear tray
          </button>
          {onClose && (
            <button
              type="button"
              className="dcd-close-btn"
              data-dcd-action="close-drawer"
              aria-label="Close comparison tray"
              onClick={onClose}
            >
              ×
            </button>
          )}
        </div>
      </header>

      {/* Body */}
      <div className="dcd-body">
        {selectedCards.length === 0 ? (
          <div className="dcd-empty" data-dcd-empty="true">
            <h3 className="dcd-empty-title">No citizens pinned yet</h3>
            <p className="dcd-empty-copy">
              Pin 2 to {maxSlots} citizen cards to inspect wealth, buildings, active policies, sleep rate, trade net flow, and all 10 goods side by side.
            </p>
            {onAddSeat && availableToAdd.length > 0 && (
              <div className="dcd-quick-picks" role="group" aria-label="Quick add citizens">
                {availableToAdd.slice(0, 4).map((card) => (
                  <button
                    key={card.seat}
                    type="button"
                    className="dcd-quick-pick-btn"
                    data-dcd-quick-add={card.seat}
                    onClick={() => onAddSeat(card.seat)}
                  >
                    <span
                      className="dcd-house-dot"
                      style={{ "--house": card.identity.baseHex }}
                    />
                    <span>
                      {card.identity.nickname} · {card.archetype.label}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Side-by-side Agent Columns (2 or 3) */}
            <div className={`dcd-columns ${colCountClass}`}>
              {selectedCards.map((card) => {
                const isBaseline = card.seat === matrix.baselineSeat;
                return (
                  <article
                    key={card.seat}
                    className="dcd-agent-col"
                    data-dcd-seat={card.seat}
                    style={{ "--house": card.identity.baseHex }}
                  >
                    <div className="dcd-agent-top">
                      <div className="dcd-agent-id">
                        <span className="dcd-emblem">
                          <HouseCrestMark seat={card.seat} index={card.index} size={28} />
                        </span>
                        <div className="dcd-agent-titles">
                          <div className="dcd-agent-name-row">
                            <span className="dcd-house-dot" aria-hidden="true" />
                            <strong className="dcd-agent-name" title={card.displayName}>
                              {card.identity.nickname}
                            </strong>
                          </div>
                          <span className="dcd-agent-sub">
                            <span className="dcd-num">#{card.rank}</span> of <span className="dcd-num">{card.totalAgents}</span> · {card.industryRole}
                          </span>
                        </div>
                      </div>
                      {onRemoveSeat && (
                        <button
                          type="button"
                          className="dcd-remove-btn"
                          data-dcd-remove-seat={card.seat}
                          aria-label={`Remove ${card.identity.nickname} from comparison`}
                          onClick={() => onRemoveSeat(card.seat)}
                        >
                          ×
                        </button>
                      )}
                    </div>

                    <div className="dcd-badges-row">
                      <ArchetypeStamp
                        archetypeId={card.archetype.id}
                        evidence={card.archetype.evidence}
                      />
                      <span className={`dcd-state-tag is-${card.state}`}>
                        <StateGlyph state={card.state} size={14} />
                        {stateNames[card.state]}
                      </span>
                    </div>

                    {card.archetype.evidence[0] && (
                      <p className="dcd-evidence-line" title={card.archetype.evidence.join(" · ")}>
                        {card.archetype.evidence[0]}
                      </p>
                    )}

                    <div className="dcd-col-actions">
                      {isBaseline ? (
                        <span className="dcd-baseline-chip" data-dcd-baseline={card.seat}>
                          Baseline
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="dcd-baseline-btn"
                          data-dcd-set-baseline={card.seat}
                          onClick={() => handleSetBaseline(card.seat)}
                        >
                          Set baseline
                        </button>
                      )}
                      <button
                        type="button"
                        className="dcd-focus-btn"
                        data-dcd-focus-seat={card.seat}
                        onClick={() => onFocusAgent(card.seat)}
                      >
                        Focus agent
                      </button>
                    </div>
                  </article>
                );
              })}

              {selectedCards.length === 1 && (
                <div className="dcd-agent-col dcd-agent-col--placeholder" data-dcd-needs-peer="true">
                  <span>Add a second citizen to compute side-by-side stat and inventory deltas.</span>
                </div>
              )}
            </div>

            {/* Multi-Agent Stat Delta Matrix */}
            <div className="dcd-section-head">
              <h3 className="dcd-section-title">Stat delta matrix</h3>
              <span className="dcd-section-note">
                Deltas relative to{" "}
                {matrix.baselineSeat ? cardBySeat.get(matrix.baselineSeat)?.identity.nickname ?? matrix.baselineSeat : "first seat"}
              </span>
            </div>

            <table className="dcd-stat-table" aria-label="Multi-agent stat delta matrix">
              <tbody>
                {matrix.stats.map((row) => (
                  <tr key={row.key} data-dcd-metric={row.key}>
                    <th scope="row" className="dcd-stat-label">
                      {row.label}
                    </th>
                    {row.cells.map((cell) => {
                      const card = cardBySeat.get(cell.seat);
                      const tone = deltaToneClass(row, cell);
                      return (
                        <td
                          key={cell.seat}
                          className="dcd-stat-cell"
                          data-dcd-cell={`${row.key}:${cell.seat}`}
                          style={{ "--house": card?.identity.baseHex ?? "var(--lapis)" }}
                        >
                          <div className="dcd-stat-cell-top">
                            <span
                              className={`dcd-stat-val${cell.isLeader ? " is-leader" : ""}`}
                              title={`${row.label} · ${cell.value.toLocaleString("en-US")}`}
                            >
                              {cell.formatted}
                            </span>
                            <span className={`dcd-stat-delta${tone ? ` ${tone}` : ""}`}>
                              {cell.deltaFormatted}
                            </span>
                          </div>
                          <span className="dcd-bar-track" aria-hidden="true">
                            <span
                              className="dcd-bar-fill"
                              style={{ width: `${Math.round(cell.ratioToMax * 100)}%` }}
                            />
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* 10-Good Stock Diff Bars */}
            <div className="dcd-section-head">
              <h3 className="dcd-section-title">10-good stock comparison</h3>
              <div className="dcd-goods-toggle" role="group" aria-label="Goods display filter">
                <button
                  type="button"
                  className="dcd-toggle-btn"
                  data-dcd-goods-filter="all"
                  aria-pressed={goodsScope === "all"}
                  onClick={() => setGoodsScope("all")}
                >
                  All 10 goods
                </button>
                <button
                  type="button"
                  className="dcd-toggle-btn"
                  data-dcd-goods-filter="active"
                  aria-pressed={goodsScope === "active"}
                  onClick={() => setGoodsScope("active")}
                >
                  Non-zero only
                </button>
              </div>
            </div>

            <div className="dcd-goods-list" role="group" aria-label="10-good stock diff bars">
              {visibleGoods.map((row) => (
                <div
                  key={row.good}
                  className={`dcd-good-row${row.totalAcrossCompared === 0 ? " is-empty" : ""}`}
                  data-dcd-good={row.good}
                >
                  <div className="dcd-good-identity">
                    <GoodIcon
                      good={row.good}
                      size={18}
                      className={`dcd-good-icon${row.totalAcrossCompared === 0 ? " is-zero" : ""}`}
                    />
                    <div className="dcd-good-meta">
                      <span className="dcd-good-name">{row.label}</span>
                      <span className="dcd-good-spread">
                        {row.spread > 0 ? <span className="dcd-num">{`Δ ${compactNumber(row.spread)}`}</span> : row.maxQty > 0 ? "Even" : "None"}
                      </span>
                    </div>
                  </div>

                  <div className="dcd-good-bars">
                    {row.entries.map((entry) => {
                      const card = cardBySeat.get(entry.seat);
                      const deltaClass =
                        entry.isBaseline || entry.deltaFromBaseline === 0
                          ? ""
                          : entry.deltaFromBaseline > 0
                            ? "is-pos"
                            : "is-neg";
                      return (
                        <div
                          key={entry.seat}
                          className={`dcd-good-bar-line${entry.qty === 0 ? " is-depleted" : ""}`}
                          data-dcd-good-entry={`${row.good}:${entry.seat}`}
                          style={{ "--house": card?.identity.baseHex ?? "var(--lapis)" }}
                        >
                          <span className="dcd-good-agent-tag">
                            <span className="dcd-house-dot" aria-hidden="true" />
                            <span>{card?.identity.nickname ?? entry.seat}</span>
                          </span>
                          <span className="dcd-good-track" aria-hidden="true">
                            <span
                              className="dcd-good-fill"
                              style={{ width: `${Math.round(entry.barRatio * 100)}%` }}
                            />
                          </span>
                          <span
                            className={`dcd-good-qty${entry.isLeader ? " is-leader" : ""}`}
                            title={`${row.label} · ${entry.qty.toLocaleString("en-US")} kept${entry.listed > 0 ? ` · ${entry.listed.toLocaleString("en-US")} listed` : ""}${entry.shortage ? " · Shortage" : ""}`}
                          >
                            {entry.formattedQty}
                            {entry.listed > 0 && (
                              <i className="dcd-tick-surplus" aria-hidden="true">
                                ↑
                              </i>
                            )}
                            {entry.shortage && (
                              <i className="dcd-tick-shortage" aria-hidden="true">
                                ↓
                              </i>
                            )}
                          </span>
                          <span className={`dcd-good-delta${deltaClass ? ` ${deltaClass}` : ""}`}>
                            {entry.deltaFormatted}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Footer summary + single Dawn Orange primary action */}
      {selectedCards.length > 0 && (
        <footer className="dcd-foot">
          <p className="dcd-foot-summary">
            {matrix.canCompare ? (
              <>
                {matrix.sharedArchetype ? (
                  <>
                    Shared archetype: <strong>{selectedCards[0]!.archetype.label}</strong>
                  </>
                ) : (
                  <>
                    Distinct archetypes ({selectedCards.map((c) => c.archetype.label).join(" vs ")})
                  </>
                )}
                {matrix.mostDivergentGood ? (
                  <>
                    {" · "}Widest stock gap: <strong>{GOOD_LABELS[matrix.mostDivergentGood]}</strong>
                  </>
                ) : null}
              </>
            ) : (
              <>Pin one more citizen card to unlock side-by-side deltas.</>
            )}
          </p>
          {wealthLeader && (
            <button
              type="button"
              className="dcd-primary-cta"
              data-dcd-action="focus-leader"
              onClick={() => onFocusAgent(wealthLeader.seat)}
            >
              Focus {wealthLeader.identity.nickname}
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
