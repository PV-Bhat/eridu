/**
 * Open Eridu — Reconciled Citadel & Building Inspector (`ui/inspector/building-inspector.tsx`).
 * Sprint 8 Track C — §II-C & §III-D (Law 1–Law 6).
 *
 * Single east inspector mounted inside `InspectorFrame`:
 *   - Uses `MAX_BUILDING_LEVEL` (12) everywhere — never hardcoded "of 10"
 *   - Shows honest "Drawn at city tier N for a score of X" ONLY when visual tier != recorded level
 *   - Summarizes Wonders (`X of 8 · next ...`), Harbor (`stage Y of 6`), Civic works + `Open achievements`
 *   - Integrates `MonumentProvenanceSection` directly inside the east sheet (no west floating popover)
 *   - Removes tier preview `<select>` / "Preview L4" contradiction from the inspector (City Craft owns preview)
 */

import { useMemo } from "preact/hooks";
import { agentName } from "../../../names";
import { getAgentColorIdentity } from "../../agent-palette";
import {
  formatCompact,
  humanizePolicyName,
  policiesRelatedToRole,
  type CharacterCardTab,
} from "../../hud-model";
import {
  BUILDING_LEVEL_MILESTONES,
  MAX_BUILDING_LEVEL,
  type AfterlifeSeries,
  type ResearchDayFrame,
  type SelectedBuilding,
} from "../../types";
import {
  WONDERS,
  harborTradeStageFromCount,
  resolveCitadelVisualTier,
  resolveRecordedCityTier,
  resolveUnlockedWonders,
} from "../achievements/milestones";
import { deriveCanonicalCitizenRole, formatArchivalTitle } from "../citizen-metrics";
import {
  GovernorSeal,
  InspectorFrame,
  StateMark,
  formatScore,
  plural,
  resolveGovernorState,
} from "../kit";
import {
  MonumentProvenanceSection,
  isCivicProvenanceBuilding,
  resolveRecordedCastleLevel,
} from "../monument-provenance";

function groupMonumentNames(names: readonly string[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const n of names) {
    const clean = n.trim().toLowerCase() === "church" ? "Basilica" : formatArchivalTitle(n);
    counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }));
}

function estimateHarborStage(frame: ResearchDayFrame): number {
  let loadsToday = 0;
  for (const c of frame.carts ?? []) {
    if (c.toKind === "harbor" || c.fromSeat === "harbor") loadsToday += 1;
  }
  const estCumulative =
    frame.day >= 20 ? Math.round(loadsToday * frame.day * 0.45) : loadsToday * Math.max(1, frame.day);
  return harborTradeStageFromCount(estCumulative);
}

/** Archival Atlas Single-Plane Building & Citadel Inspector Sheet. */
export function BuildingInspectorCard({
  building,
  frame,
  afterlifeSeries = null,
  cinema = false,
  levelPreviewOverride = null,
  onPreviewLevel,
  onFocusBuilding,
  onJumpSeat,
  onInspectPolicy,
  onOpenSettlementInfo,
  onOpenBlueprintStudio,
  onOpenAchievements,
  onOpenCityCraft,
  onClose,
}: {
  building: SelectedBuilding;
  frame: ResearchDayFrame;
  afterlifeSeries?: AfterlifeSeries | null;
  cinema?: boolean;
  levelPreviewOverride?: number | null;
  onPreviewLevel?: (lvl: number) => void;
  onFocusBuilding?: (building: SelectedBuilding) => void;
  onJumpSeat: (seat: string, tab?: CharacterCardTab) => void;
  onInspectPolicy: (seat: string, policyId: string) => void;
  onOpenSettlementInfo: () => void;
  onOpenBlueprintStudio?: (blueprintId?: string | null) => void;
  onOpenAchievements?: () => void;
  onOpenCityCraft?: () => void;
  onClose: () => void;
}) {
  void cinema;
  void levelPreviewOverride;
  void onPreviewLevel;

  const bp = building.blueprint ?? null;
  const tw = building.tower ?? null;
  const effectiveOwnerSeat = building.seat ?? tw?.ownerSeat ?? bp?.authorSeat ?? null;
  const ownerAgent = useMemo(
    () => (effectiveOwnerSeat ? frame.agents.find((a) => a.seat === effectiveOwnerSeat) ?? null : null),
    [effectiveOwnerSeat, frame.agents],
  );
  const architectSeat = bp?.authorSeat ?? tw?.authorSeat ?? tw?.ownerSeat ?? building.seat ?? null;
  const architectAgent = useMemo(
    () => (architectSeat ? frame.agents.find((a) => a.seat === architectSeat) ?? null : null),
    [architectSeat, frame.agents],
  );
  const architectIdent = useMemo(
    () => (architectSeat ? getAgentColorIdentity(architectSeat, architectAgent?.index ?? 0) : null),
    [architectSeat, architectAgent?.index],
  );
  const liveRoleAgg =
    building.kind === "role" && building.role && ownerAgent
      ? ownerAgent.roles?.[building.role] ?? null
      : null;

  const working = liveRoleAgg?.working ?? building.working;
  const starved = liveRoleAgg?.starved ?? building.starved;
  const idle = liveRoleAgg?.idle ?? building.idle;
  const statusTotal = Math.max(1, working + starved + idle);
  const totalRoleCount = liveRoleAgg?.count ?? building.totalRoleCount;

  const relatedPolicies = useMemo(() => {
    if (building.kind !== "role" || !building.role || !ownerAgent) return [];
    const matched = policiesRelatedToRole(ownerAgent, building.role);
    return [...matched].sort((a, b) => {
      const aAct = a.firedToday > 0 && !a.paused ? 1 : 0;
      const bAct = b.firedToday > 0 && !b.paused ? 1 : 0;
      if (bAct !== aAct) return bAct - aAct;
      return a.orderIndex - b.orderIndex;
    });
  }, [building.kind, building.role, ownerAgent]);

  const castleBuiltGrouped = useMemo(
    () => groupMonumentNames(frame.castle.monumentsBuilt),
    [frame.castle.monumentsBuilt],
  );
  const totalGoodsMoved = useMemo(() => frame.carts.reduce((sum, c) => sum + c.qty, 0), [frame.carts]);
  const harborCarts = useMemo(
    () => frame.carts.filter((c) => c.toKind === "harbor" || c.fromSeat === "harbor").length,
    [frame.carts],
  );

  // Strictly recorded levels (preview banner handles visual tier preview separately — Law 3)
  const recordedCastleLevel = resolveRecordedCastleLevel(frame);
  const liveDistrictRoleLevel = Math.max(
    1,
    Math.min(MAX_BUILDING_LEVEL, Math.round(liveRoleAgg?.maxLevel ?? building.level ?? 1)),
  );
  const recordedRoleLevel = Math.max(
    1,
    Math.min(MAX_BUILDING_LEVEL, Math.round(building.level > 0 ? building.level : liveDistrictRoleLevel)),
  );

  const castleMilestone =
    BUILDING_LEVEL_MILESTONES[Math.max(0, recordedCastleLevel - 1)] ?? BUILDING_LEVEL_MILESTONES[0]!;
  const roleMilestone =
    BUILDING_LEVEL_MILESTONES[Math.max(0, recordedRoleLevel - 1)] ?? BUILDING_LEVEL_MILESTONES[0]!;

  const visualCitadelTier = Math.max(
    resolveCitadelVisualTier(recordedCastleLevel, frame.score),
    resolveRecordedCityTier(frame),
  );
  const showVisualTierNote =
    building.kind === "castle" && recordedCastleLevel > 0 && visualCitadelTier !== recordedCastleLevel;

  const unlockedWonders = useMemo(() => resolveUnlockedWonders(frame.score), [frame.score]);
  const nextWonder = useMemo(
    () => WONDERS.find((w) => frame.score < w.threshold) ?? null,
    [frame.score],
  );
  const harborStage = useMemo(() => estimateHarborStage(frame), [frame]);

  const headerDisplayName = building.kind === "castle" ? "Eridu Citadel" : building.displayName;

  const monumentBuilt =
    building.kind === "monument" && !!building.monumentName
      ? frame.castle.monumentsBuilt.includes(building.monumentName)
      : building.kind === "monument" && frame.castle.monumentsBuilt.length > 0;
  const monumentInProg =
    building.kind === "monument" && !!building.monumentName
      ? frame.castle.monumentsInProgress.includes(building.monumentName)
      : false;

  const subtitleText =
    building.kind === "castle"
      ? `Level ${recordedCastleLevel} of ${MAX_BUILDING_LEVEL} · ${castleMilestone.title}`
      : building.kind === "role"
        ? `Level ${recordedRoleLevel} of ${MAX_BUILDING_LEVEL} · ${building.roleTierTitle || roleMilestone.title}`
        : building.kind === "harbor"
          ? `Stage ${harborStage} of 6 · Day ${frame.day}`
          : building.kind === "monument"
            ? `${monumentInProg && !monumentBuilt ? "Under construction" : "Standing"} · Citadel level ${recordedCastleLevel}`
            : `Designed day ${tw?.builtDay ?? bp?.designedDay ?? frame.day} · Craft ${bp ? Math.round(bp.craftScore) : tw ? Math.round(tw.craftScore) : "—"}/100`;

  const locateButton = onFocusBuilding ? (
    <button
      type="button"
      class="ui-inspector-close"
      onClick={() => onFocusBuilding(building)}
      title="Locate in 3D"
      aria-label={`Locate ${headerDisplayName} in 3D`}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
        <circle cx="8" cy="8" r="4.5" />
        <path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2" stroke-linecap="round" />
      </svg>
    </button>
  ) : null;

  const footerContent =
    building.kind === "castle" ? (
      <div class="bi-foot-links">
        <button type="button" class="bi-link-btn" onClick={onOpenSettlementInfo}>
          Open settlement ledger
        </button>
        {onOpenCityCraft && (
          <button type="button" class="bi-link-btn" onClick={onOpenCityCraft}>
            Preview city tiers
          </button>
        )}
      </div>
    ) : building.kind === "skyscraper" && onOpenBlueprintStudio ? (
      <button
        type="button"
        class="ui-btn ui-btn--warm ui-btn--sm"
        style="width:100%"
        onClick={() => onOpenBlueprintStudio(bp?.spec.id ?? tw?.blueprintId ?? null)}
      >
        Open in Blueprint Studio
      </button>
    ) : ownerAgent ? (
      (() => {
        const ownerIdent = getAgentColorIdentity(ownerAgent.seat, ownerAgent.index);
        return (
          <button
            type="button"
            class="ui-btn ui-btn--outline ui-btn--sm"
            style="width:100%"
            onClick={() => onJumpSeat(ownerAgent.seat)}
          >
            Inspect {ownerIdent.nickname}
          </button>
        );
      })()
    ) : (
      <div class="bi-foot-links">
        <button type="button" class="bi-link-btn" onClick={onOpenSettlementInfo}>
          Open settlement ledger
        </button>
        {onOpenAchievements && (
          <button type="button" class="bi-link-btn" onClick={onOpenAchievements}>
            Open achievements
          </button>
        )}
      </div>
    );

  return (
    <InspectorFrame
      title={headerDisplayName}
      subtitle={subtitleText}
      headerActions={locateButton}
      footer={footerContent}
      onClose={onClose}
      closeLabel="Close building inspector"
      ariaLabel={`${headerDisplayName} inspector`}
      autoHeight={building.kind !== "castle" && building.kind !== "role"}
      className={building.kind === "castle" ? "bi-citadel" : undefined}
    >
      <div data-citadel-level={building.kind === "castle" ? recordedCastleLevel : undefined}>
        {/* Honest visual-tier explanation ONLY when score-boosted 3D tier differs from recorded Citadel level */}
        {showVisualTierNote && (
          <p class="bi-tier-note">
            Drawn at city tier <span class="ui-mono">{visualCitadelTier}</span> for a score of{" "}
            <span class="ui-mono">{formatScore(frame.score)}</span>
          </p>
        )}

        {/* CITADEL PROGRESSION SUMMARY (§III-D) */}
        {building.kind === "castle" && (
          <section class="bi-sec" aria-label="Settlement milestones">
            <div class="bi-summary-list">
              <div class="bi-summary-row">
                <span class="bi-summary-lbl">Wonders</span>
                <span class="bi-summary-val">
                  <span class="ui-mono">
                    {unlockedWonders.length} of {WONDERS.length}
                  </span>
                  {nextWonder
                    ? ` · next ${nextWonder.name} at ${nextWonder.shortThreshold}`
                    : " · all reached"}
                </span>
              </div>
              <div class="bi-summary-row">
                <span class="bi-summary-lbl">Harbor</span>
                <span class="bi-summary-val">
                  stage <span class="ui-mono">{harborStage} of 6</span>
                </span>
              </div>
              <div class="bi-summary-row">
                <span class="bi-summary-lbl">Civic works</span>
                <span class="bi-summary-val">
                  <span class="ui-mono">{frame.castle.monumentsBuilt.length}</span> built ·{" "}
                  <span class="ui-mono">{plural(castleBuiltGrouped.length, "type")}</span>
                </span>
              </div>
            </div>
            {onOpenAchievements && (
              <div>
                <button
                  type="button"
                  class="ui-btn ui-btn--outline ui-btn--sm"
                  onClick={onOpenAchievements}
                >
                  Open achievements
                </button>
              </div>
            )}
          </section>
        )}

        {/* ROLE BUILDING METRICS & OWNER */}
        {building.kind === "role" && (
          <>
            <div class="bi-metrics-strip" aria-label="District role counts">
              <div class="bi-metric">
                <span class="bi-metric-val">×{formatCompact(Math.max(1, building.countRepresented))}</span>
                <span class="bi-metric-lbl">Lot</span>
              </div>
              <div class="bi-metric">
                <span class="bi-metric-val">{formatCompact(totalRoleCount)}</span>
                <span class="bi-metric-lbl">District total</span>
              </div>
              <div
                class="bi-metric"
                title={`${formatCompact(working)} working of ${formatCompact(working + starved + idle)} total`}
              >
                <span class="bi-metric-val">
                  {working + starved + idle > 0 ? `${Math.round((working / statusTotal) * 100)}%` : "—"}
                </span>
                <span class="bi-metric-lbl">Utilization</span>
              </div>
            </div>

            {ownerAgent && (() => {
              const ownerIdent = getAgentColorIdentity(ownerAgent.seat, ownerAgent.index);
              const ownerRole = deriveCanonicalCitizenRole(ownerAgent);
              const ownerState = resolveGovernorState(ownerAgent, false);
              return (
                <section class="bi-sec" aria-label="District governor">
                  <div class="bi-owner-row">
                    <button
                      type="button"
                      class="bi-owner-btn"
                      onClick={() => onJumpSeat(ownerAgent.seat)}
                      title={`Inspect ${ownerIdent.nickname} (${ownerAgent.displayName})`}
                    >
                      <GovernorSeal seat={ownerAgent.seat} index={ownerAgent.index} houseHex={ownerIdent.baseHex} size={24} />
                      <span class="bi-owner-copy">
                        <span class="bi-owner-name">{ownerIdent.nickname}</span>
                        <span class="bi-owner-sub">{ownerRole}</span>
                      </span>
                    </button>
                    <StateMark state={ownerState} />
                  </div>
                </section>
              );
            })()}

            <section class="bi-sec" aria-label="Operational status">
              <div class="bi-sec-head">
                <h3 class="bi-sec-title">Operational status</h3>
                <span class="bi-sec-meta">{formatArchivalTitle(building.role ?? "Role")}</span>
              </div>
              <div class="bi-status-bar" aria-hidden="true">
                {working > 0 && <i class="bi-st-work" style={`width:${(working / statusTotal) * 100}%`} />}
                {starved > 0 && <i class="bi-st-starve" style={`width:${(starved / statusTotal) * 100}%`} />}
                {idle > 0 && <i class="bi-st-idle" style={`width:${(idle / statusTotal) * 100}%`} />}
              </div>
              <div class="bi-status-legend">
                <span>
                  Working <strong>{formatCompact(working)}</strong>
                </span>
                <span class={starved > 0 ? "is-bad" : ""}>
                  Starved <strong>{formatCompact(starved)}</strong>
                </span>
                <span>
                  Idle <strong>{formatCompact(idle)}</strong>
                </span>
              </div>
            </section>

            {ownerAgent && building.role && (
              <section class="bi-sec" aria-label="Related policies">
                <div class="bi-sec-head">
                  <h3 class="bi-sec-title">
                    Related policies <span class="ui-mono">({relatedPolicies.length})</span>
                  </h3>
                  {relatedPolicies.length > 4 && (
                    <button
                      type="button"
                      class="bi-link-btn"
                      onClick={() => onJumpSeat(ownerAgent.seat, "policies")}
                    >
                      All {ownerAgent.policyCount}
                    </button>
                  )}
                </div>
                {relatedPolicies.length === 0 ? (
                  <p class="bi-note">
                    No district policies explicitly reference {formatArchivalTitle(building.role)}.
                  </p>
                ) : (
                  <div class="bi-pol-list">
                    {relatedPolicies.slice(0, 4).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        class="bi-pol-row"
                        onClick={() => onInspectPolicy(ownerAgent.seat, p.id)}
                      >
                        <div class="bi-pol-top">
                          <strong>{humanizePolicyName(p.name)}</strong>
                          <span class="bi-sec-meta ui-mono">
                            {p.firedToday > 0 ? `${p.firedToday}×` : "idle"}
                            {p.refusedToday > 0 ? ` · ${p.refusedToday} ref` : ""}
                          </span>
                        </div>
                        <span class="bi-pol-sub">{p.doText || p.whenText}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {/* HARBOR SUMMARY */}
        {building.kind === "harbor" && (
          <section class="bi-sec" aria-label="Harbor activity">
            <div class="bi-metrics-strip">
              <div class="bi-metric">
                <span class="bi-metric-val">{frame.castle.openTraders}</span>
                <span class="bi-metric-lbl">Open traders</span>
              </div>
              <div class="bi-metric">
                <span class="bi-metric-val">{harborCarts}</span>
                <span class="bi-metric-lbl">Port shipments</span>
              </div>
              <div class="bi-metric">
                <span class="bi-metric-val">{formatCompact(totalGoodsMoved)}</span>
                <span class="bi-metric-lbl">Units moved</span>
              </div>
            </div>
            <p class="bi-note">
              {harborCarts > 0
                ? `${plural(harborCarts, "shipment")} bound for Harbor on day ${frame.day}.`
                : `${plural(frame.carts.length, "shipment")} totaling ${formatCompact(totalGoodsMoved)} units across the settlement on day ${frame.day}.`}
            </p>
          </section>
        )}

        {/* MONUMENT SUMMARY */}
        {building.kind === "monument" && (
          <section class="bi-sec" aria-label="Monument summary">
            <p class="bi-note">
              Civic monument standing alongside the Citadel (level {recordedCastleLevel} of{" "}
              {MAX_BUILDING_LEVEL}).
            </p>
          </section>
        )}

        {/* SKYSCRAPER / BLUEPRINT SUMMARY */}
        {building.kind === "skyscraper" && (() => {
          const bpExt = bp as
            | (typeof bp & {
                originatorSeatId?: string;
                adoptedBySeats?: string[];
                adoptionCount?: number;
                resourceDiscountPct?: number;
              })
            | null;
          const originatorSeat = bpExt?.originatorSeatId ?? architectSeat;
          const originatorAgent = originatorSeat
            ? frame.agents.find((a) => a.seat === originatorSeat) ?? null
            : architectAgent;
          const originatorIdent = originatorSeat
            ? getAgentColorIdentity(originatorSeat, originatorAgent?.index ?? 0)
            : architectIdent;
          const adopters = bpExt?.adoptedBySeats ?? bp?.licensees ?? [];
          const adoptionCount = bpExt?.adoptionCount ?? adopters.length;
          const discountPct = bpExt?.resourceDiscountPct ?? 15;
          return (
            <section class="bi-sec" aria-label="Blueprint provenance">
              <div class="bi-sec-head">
                <h3 class="bi-sec-title">Blueprint provenance</h3>
                {originatorSeat ? (
                  <button
                    type="button"
                    class="bi-link-btn"
                    onClick={() => onJumpSeat(originatorSeat)}
                  >
                    {originatorIdent?.nickname ?? agentName(originatorSeat)}
                  </button>
                ) : (
                  <span class="bi-sec-meta">City guild</span>
                )}
              </div>
              <p class="bi-note">
                {adoptionCount > 0
                  ? `Adopted by ${plural(adoptionCount, "agent")} (−${discountPct}% resources).`
                  : `Adopters save −${discountPct}% resources · none yet.`}
              </p>
              {bp?.spec.architectNote && <p class="bi-note">{bp.spec.architectNote}</p>}
            </section>
          );
        })()}

        {/* INTEGRATED CONTRIBUTIONS PROVENANCE SECTION (Citadel, Watchtower, Great House, Monuments) */}
        {isCivicProvenanceBuilding(building) && (
          <MonumentProvenanceSection
            building={building}
            frame={frame}
            afterlifeSeries={afterlifeSeries}
            onJumpSeat={onJumpSeat}
          />
        )}
      </div>
    </InspectorFrame>
  );
}
