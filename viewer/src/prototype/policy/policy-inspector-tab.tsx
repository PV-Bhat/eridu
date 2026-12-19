/**
 * OpenERiDU — Unified East-Sheet Policies Tab (§4.1–4.3)
 *
 * Single home for policy detail in the agent inspector:
 * - Partitioned status filter (`All / Fired / Idle / Refused` — zero-count disabled, always sums to total)
 * - Independent secondary toggles (`Cross-agent`, plus `Imported` only when > 0)
 * - Collapsed rows: `#N`, sentence-case title, shape+word outcome, 2-line plain `When ... → ...` sentence
 * - Expanded row (one at a time, scrolls into view): `When`, `Do`, `Otherwise`, `Today, day N`, `Raw rule`
 * - Full keyboard navigation (ArrowUp / ArrowDown / Enter / Escape)
 * - Hover highlights on map (`onHoverPolicy`), expand focuses on map (`onSelectPolicy`)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { getAgentColorIdentity } from "../agent-palette";
import { getHouseEmblem, renderHouseEmblemSvg } from "../stage/house-emblems";
import type { AgentDistrictData, PolicyRecord, ResearchDayFrame } from "../types";
import { POLICY_GLYPHS, type GlyphPrimitive, type PolicyGlyphId } from "./policy-glyphs";
import {
  describePolicy,
  formatEmptyEvidenceMessage,
  formatPolicyOutcomeLabel,
  sentenceCasePolicyTitle,
  type PolicySentence,
} from "./policy-sentence";

export type PolicyStatusBucket = "all" | "fired" | "idle" | "refused";

export interface PolicyInspectorTabProps {
  agent: AgentDistrictData;
  frame: ResearchDayFrame;
  selectedPolicyId: string | null;
  onSelectPolicy: (policyId: string | null) => void;
  onHoverPolicy?: (policyId: string | null) => void;
  onJumpSeat: (seat: string) => void;
}

function glyphPaint(token: GlyphPrimitive["fill"] | GlyphPrimitive["stroke"], isStroke: boolean): string {
  switch (token) {
    case "none":
      return "none";
    case "accent":
      return "var(--primary)";
    case "danger":
      return "var(--destructive)";
    case "surface":
      return "var(--card)";
    case "muted":
      return "var(--muted-foreground)";
    case "currentColor":
      return "currentColor";
    default:
      return isStroke ? "currentColor" : "none";
  }
}

export function PolicyGlyphIcon({ id, size = 16 }: { id: PolicyGlyphId; size?: number }) {
  const def = POLICY_GLYPHS[id];
  if (!def) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {def.primitives.map((p, i) => {
        const fill = glyphPaint(p.fill, false);
        const stroke = glyphPaint(p.stroke, true);
        const sw = p.strokeWidth ?? 2;
        if (p.kind === "path") {
          return <path key={i} d={p.d} fill={fill} stroke={stroke} stroke-width={sw} stroke-dasharray={p.dash} />;
        }
        if (p.kind === "circle") {
          return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={fill} stroke={stroke} stroke-width={sw} stroke-dasharray={p.dash} />;
        }
        return <rect key={i} x={p.x} y={p.y} width={p.width} height={p.height} rx={p.rx} fill={fill} stroke={stroke} stroke-width={sw} stroke-dasharray={p.dash} />;
      })}
    </svg>
  );
}

/** Shape marker paired with outcome word (§4.1 — never colour alone, never word alone). */
export function OutcomeMarker({ kind }: { kind: PolicySentence["outcome"]["kind"] }) {
  return (
    <span class="pi-marker" aria-hidden="true">
      {kind === "fired" && (
        <svg viewBox="0 0 12 12">
          <rect x="2" y="2" width="8" height="8" rx="1.5" fill="var(--c-fired)" />
        </svg>
      )}
      {kind === "partial" && (
        <svg viewBox="0 0 12 12">
          <rect x="2" y="2" width="8" height="8" rx="1.5" fill="none" stroke="var(--c-fired)" stroke-width="1.5" />
          <path d="M2 2H6V10H2Z" fill="var(--c-fired)" />
        </svg>
      )}
      {kind === "refused" && (
        <svg viewBox="0 0 12 12">
          <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" stroke="var(--c-failed)" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      )}
      {kind === "idle" && (
        <svg viewBox="0 0 12 12">
          <circle cx="6" cy="6" r="3.8" fill="none" stroke="var(--muted-foreground)" stroke-width="1.5" />
        </svg>
      )}
      {kind === "paused" && (
        <svg viewBox="0 0 12 12">
          <rect x="3" y="2.2" width="2.2" height="7.6" rx="0.6" fill="var(--muted-foreground)" />
          <rect x="6.8" y="2.2" width="2.2" height="7.6" rx="0.6" fill="var(--muted-foreground)" />
        </svg>
      )}
      {kind === "unknown" && (
        <svg viewBox="0 0 12 12">
          <line x1="2.5" y1="6" x2="9.5" y2="6" stroke="var(--muted-foreground)" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      )}
    </span>
  );
}

function MiniCrest({ seat, index }: { seat: string; index: number }) {
  const svg = useMemo(() => renderHouseEmblemSvg(getHouseEmblem(seat, index), 13), [seat, index]);
  return (
    <span
      style={{ display: "inline-flex", width: "13px", height: "13px", verticalAlign: "-2px" }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function isCrossAgentPolicy(p: PolicyRecord): boolean {
  if (p.inwardSignals.some((s) => s.ownerSeat && s.ownerSeat !== p.seat)) return true;
  if (p.outwardBroadcasts.some((b) => b.targetSeats.some((s) => s !== p.seat))) return true;
  if (p.actions.some((a) => a.targetSeat && a.targetSeat !== p.seat && a.targetSeat !== "castle" && a.targetSeat !== "harbor")) {
    return true;
  }
  const ops = [...(p.circuit?.thenBranch ?? []), ...(p.circuit?.elseBranch ?? [])];
  return ops.some((op) => Boolean(op.targetSeat && op.targetSeat !== p.seat));
}

function statusBucketOf(kind: PolicySentence["outcome"]["kind"]): Exclude<PolicyStatusBucket, "all"> {
  if (kind === "fired" || kind === "partial") return "fired";
  if (kind === "refused") return "refused";
  return "idle";
}

function collectPeerSeats(p: PolicyRecord): string[] {
  const peers = new Set<string>();
  for (const s of p.inwardSignals) {
    if (s.ownerSeat && s.ownerSeat !== p.seat) peers.add(s.ownerSeat);
  }
  for (const b of p.outwardBroadcasts) {
    for (const t of b.targetSeats) if (t !== p.seat) peers.add(t);
  }
  for (const a of p.actions) {
    if (a.targetSeat && a.targetSeat !== p.seat && a.targetSeat !== "castle" && a.targetSeat !== "harbor") {
      peers.add(a.targetSeat);
    }
  }
  for (const op of [...(p.circuit?.thenBranch ?? []), ...(p.circuit?.elseBranch ?? [])]) {
    if (op.targetSeat && op.targetSeat !== p.seat) peers.add(op.targetSeat);
  }
  return Array.from(peers);
}

function buildRawRuleText(p: PolicyRecord): string {
  const lines: string[] = [];
  if (p.whenText) lines.push(`when: ${p.whenText}`);
  if (p.doText) lines.push(`do: ${p.doText}`);
  if (p.elseText) lines.push(`else: ${p.elseText}`);
  return lines.join("\n") || "(no raw rule text recorded)";
}

export function PolicyInspectorTab({
  agent,
  frame,
  selectedPolicyId,
  onSelectPolicy,
  onHoverPolicy,
  onJumpSeat,
}: PolicyInspectorTabProps) {
  const [statusFilter, setStatusFilter] = useState<PolicyStatusBucket>("all");
  const [crossAgentOnly, setCrossAgentOnly] = useState(false);
  const [importedOnly, setImportedOnly] = useState(false);
  const [rawOpenId, setRawOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const wrapRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const agentIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    for (let i = 0; i < frame.agents.length; i++) {
      const a = frame.agents[i]!;
      m.set(a.seat, a.index ?? i);
    }
    return m;
  }, [frame.agents]);

  const seatName = useCallback(
    (seat: string) => {
      const idx = agentIndexMap.get(seat) ?? 0;
      return getAgentColorIdentity(seat, idx).nickname;
    },
    [agentIndexMap],
  );

  // Reset filters when switching seats
  useEffect(() => {
    setStatusFilter("all");
    setCrossAgentOnly(false);
    setImportedOnly(false);
    setRawOpenId(null);
  }, [agent.seat]);

  const enriched = useMemo(() => {
    return [...agent.policies]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((policy) => {
        const sentence = describePolicy(policy, frame.day, seatName);
        const bucket = statusBucketOf(sentence.outcome.kind);
        const crossAgent = isCrossAgentPolicy(policy);
        const imported = Boolean(policy.importRef || policy.circuit?.importedFrom);
        const peers = collectPeerSeats(policy);
        return { policy, sentence, bucket, crossAgent, imported, peers };
      });
  }, [agent.policies, frame.day, seatName]);

  const counts = useMemo(() => {
    let fired = 0;
    let idle = 0;
    let refused = 0;
    let crossAgent = 0;
    let imported = 0;
    for (const item of enriched) {
      if (item.bucket === "fired") fired++;
      else if (item.bucket === "refused") refused++;
      else idle++;
      if (item.crossAgent) crossAgent++;
      if (item.imported) imported++;
    }
    return { all: enriched.length, fired, idle, refused, crossAgent, imported };
  }, [enriched]);

  const visible = useMemo(() => {
    return enriched.filter((item) => {
      if (statusFilter !== "all" && item.bucket !== statusFilter) return false;
      if (crossAgentOnly && !item.crossAgent) return false;
      if (importedOnly && !item.imported) return false;
      return true;
    });
  }, [enriched, statusFilter, crossAgentOnly, importedOnly]);

  // Scroll expanded row into view when selectedPolicyId changes
  useEffect(() => {
    if (!selectedPolicyId) return;
    const el = wrapRefs.current.get(selectedPolicyId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedPolicyId]);

  const handleRowKeyDown = useCallback(
    (e: KeyboardEvent, idx: number, policyId: string) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = visible[Math.min(visible.length - 1, idx + 1)];
        if (next) rowRefs.current.get(next.policy.id)?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prev = visible[Math.max(0, idx - 1)];
        if (prev) rowRefs.current.get(prev.policy.id)?.focus();
      } else if (e.key === "Escape" && selectedPolicyId === policyId) {
        e.preventDefault();
        e.stopPropagation();
        onSelectPolicy(null);
      }
    },
    [visible, selectedPolicyId, onSelectPolicy],
  );

  const handleCopyRaw = useCallback((policy: PolicyRecord) => {
    const text = buildRawRuleText(policy);
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      /* ignore clipboard restrictions */
    }
    setCopiedId(policy.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === policy.id ? null : cur)), 1400);
  }, []);

  const statusTabs: readonly { id: PolicyStatusBucket; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "fired", label: "Fired", count: counts.fired },
    { id: "idle", label: "Idle", count: counts.idle },
    { id: "refused", label: "Refused", count: counts.refused },
  ];

  return (
    <div class="pi-tab" aria-label="District policies">
      <div class="pi-controls">
        <div class="pi-status-group" role="group" aria-label="Policy status filter">
          {statusTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              class="pi-status-btn"
              aria-pressed={statusFilter === t.id}
              disabled={t.id !== "all" && t.count === 0}
              onClick={() => setStatusFilter(t.id)}
            >
              <span>{t.label}</span>
              <span class="pi-status-count">{t.count}</span>
            </button>
          ))}
        </div>

        {(counts.crossAgent > 0 || counts.imported > 0) && (
          <div class="pi-secondary-row" role="group" aria-label="Additional policy filters">
            <button
              type="button"
              class="pi-filter-toggle"
              aria-pressed={crossAgentOnly}
              onClick={() => setCrossAgentOnly((v) => !v)}
            >
              <span>Cross-agent</span>
              <span class="pi-toggle-count">{counts.crossAgent}</span>
            </button>
            {counts.imported > 0 && (
              <button
                type="button"
                class="pi-filter-toggle"
                aria-pressed={importedOnly}
                onClick={() => setImportedOnly((v) => !v)}
              >
                <span>Imported</span>
                <span class="pi-toggle-count">{counts.imported}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div class="pi-list" role="list">
        {visible.length === 0 ? (
          <div class="pi-empty">No policies match this filter.</div>
        ) : (
          visible.map(({ policy, sentence, peers, imported }, idx) => {
            const isExpanded =
              selectedPolicyId === policy.id ||
              (policy.circuit?.policyId != null && selectedPolicyId === policy.circuit.policyId);
            const outcomeKind = sentence.outcome.kind;
            const outcomeLabel = formatPolicyOutcomeLabel(sentence.outcome);
            const isRawOpen = rawOpenId === policy.id;
            const moreText =
              sentence.moreConditions > 0
                ? ` (+${sentence.moreConditions} more ${sentence.moreConditions === 1 ? "condition" : "conditions"})`
                : "";
            const whenLead =
              sentence.when.toLowerCase() === "every day" && sentence.moreConditions === 0
                ? "Every day"
                : `When ${sentence.when}${moreText}`;
            const collapsedSentence = `${whenLead} → ${sentence.action}`;
            const firstPeer = peers[0];

            return (
              <div
                key={policy.id}
                role="listitem"
                ref={(el) => {
                  if (el) wrapRefs.current.set(policy.id, el);
                  else wrapRefs.current.delete(policy.id);
                }}
                class={`pi-row-wrap is-${outcomeKind}${isExpanded ? " is-expanded" : ""}`}
                onMouseEnter={() => onHoverPolicy?.(policy.id)}
                onMouseLeave={() => onHoverPolicy?.(null)}
              >
                <button
                  type="button"
                  ref={(el) => {
                    if (el) rowRefs.current.set(policy.id, el);
                    else rowRefs.current.delete(policy.id);
                  }}
                  class="pi-row-btn"
                  aria-expanded={isExpanded}
                  onClick={() => onSelectPolicy(isExpanded ? null : policy.id)}
                  onKeyDown={(e) => handleRowKeyDown(e as unknown as KeyboardEvent, idx, policy.id)}
                >
                  <div class="pi-row-top">
                    <span class="pi-idx">#{policy.orderIndex + 1}</span>
                    <span class="pi-title">{sentenceCasePolicyTitle(policy.name)}</span>
                    <span class={`pi-outcome is-${outcomeKind}`}>
                      <OutcomeMarker kind={outcomeKind} />
                      <span>{outcomeLabel}</span>
                    </span>
                  </div>

                  <p class="pi-sentence">{collapsedSentence}</p>

                  {(firstPeer || imported || policy.loopPassesToday > 1) && (
                    <div class="pi-tags">
                      {firstPeer && (
                        <span class="pi-tag">
                          <MiniCrest seat={firstPeer} index={agentIndexMap.get(firstPeer) ?? 0} />
                          <span>
                            with {seatName(firstPeer)}
                            {peers.length > 1 ? ` +${peers.length - 1}` : ""}
                          </span>
                        </span>
                      )}
                      {imported && (
                        <span class={`pi-tag${policy.importBroken ? " is-broken" : ""}`}>
                          <PolicyGlyphIcon id={policy.importBroken ? "badge-broken-link" : "badge-imported"} size={12} />
                          <span>{policy.importBroken ? "broken import" : "imported"}</span>
                        </span>
                      )}
                      {policy.loopPassesToday > 1 && (
                        <span class="pi-tag">
                          <PolicyGlyphIcon id="badge-loop" size={12} />
                          <span>{policy.loopPassesToday} passes</span>
                        </span>
                      )}
                    </div>
                  )}
                </button>

                {isExpanded && (
                  <div class="pi-detail">
                    <div class="pi-block">
                      <span class="pi-block-label">When</span>
                      <div class="pi-block-body">
                        {sentence.whenClauses.map((cl, i) => (
                          <div key={i} class="pi-clause-line">
                            <span class="pi-clause-glyph">
                              <PolicyGlyphIcon id={cl.glyphId} size={16} />
                            </span>
                            <span>{cl.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div class="pi-block">
                      <span class="pi-block-label">Do</span>
                      <div class="pi-block-body">
                        {sentence.actionSteps.map((st, i) => (
                          <div key={i} class="pi-clause-line">
                            {st.verbGlyphId && (
                              <span class="pi-clause-glyph">
                                <PolicyGlyphIcon id={st.verbGlyphId} size={16} />
                              </span>
                            )}
                            {st.goodGlyphId && (
                              <span class="pi-clause-glyph">
                                <PolicyGlyphIcon id={st.goodGlyphId} size={16} />
                              </span>
                            )}
                            <span>
                              {st.text}
                              {st.targetSeat && st.targetSeat !== agent.seat && (
                                <button
                                  type="button"
                                  class="pi-target-jump"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onJumpSeat(st.targetSeat!);
                                  }}
                                >
                                  <MiniCrest seat={st.targetSeat} index={agentIndexMap.get(st.targetSeat) ?? 0} />
                                  <span>{seatName(st.targetSeat)}</span>
                                </button>
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {sentence.elseSteps.length > 0 && (
                      <div class="pi-block">
                        <span class="pi-block-label">Otherwise</span>
                        <div class="pi-block-body">
                          {sentence.elseSteps.map((st, i) => (
                            <div key={i} class="pi-clause-line">
                              {st.verbGlyphId && (
                                <span class="pi-clause-glyph">
                                  <PolicyGlyphIcon id={st.verbGlyphId} size={16} />
                                </span>
                              )}
                              <span>{st.text}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div class="pi-block">
                      <span class="pi-block-label">Today, day {frame.day}</span>
                      <div class="pi-block-body">
                        {sentence.evidence.length > 0 ? (
                          sentence.evidence.map((ev, i) => (
                            <div key={i} class={`pi-evidence-line${ev.ok ? "" : " is-fail"}`}>
                              <OutcomeMarker kind={ev.ok ? "fired" : "refused"} />
                              <span>{ev.text}</span>
                            </div>
                          ))
                        ) : sentence.outcome.kind === "unknown" ? (
                          <span class="pi-evidence-none">
                            {formatEmptyEvidenceMessage(sentence.outcome, frame.day)}
                          </span>
                        ) : (
                          <div class={`pi-evidence-line${sentence.outcome.kind === "refused" ? " is-fail" : ""}`}>
                            <OutcomeMarker kind={sentence.outcome.kind} />
                            <span>{formatEmptyEvidenceMessage(sentence.outcome, frame.day)}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div class="pi-block">
                      <span class="pi-block-label">Raw rule</span>
                      <div class="pi-block-body">
                        <div class="pi-raw-toggle-row">
                          <button
                            type="button"
                            class="pi-raw-toggle"
                            aria-expanded={isRawOpen}
                            onClick={() => setRawOpenId((cur) => (cur === policy.id ? null : policy.id))}
                          >
                            {isRawOpen ? "Hide raw rule" : "Show raw rule"}
                          </button>
                          {isRawOpen && (
                            <button
                              type="button"
                              class="pi-raw-copy"
                              onClick={() => handleCopyRaw(policy)}
                            >
                              {copiedId === policy.id ? "Copied" : "Copy"}
                            </button>
                          )}
                        </div>
                        {isRawOpen && <pre class="pi-raw-pre">{buildRawRuleText(policy)}</pre>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
