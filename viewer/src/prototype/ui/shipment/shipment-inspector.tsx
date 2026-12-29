/**
 * Open Eridu — Truthful East Shipment Inspector & Centered NPC Conversation Dialog
 * (`ui/shipment/shipment-inspector.tsx`)
 * Authoritative spec: docs/SPRINT8_FABLE_UI_MASTER_PLAN.md (§II-B, §III-C, Owner Amendment).
 *
 * - Recorded shipments stay docked inside east `InspectorFrame` (strictly backed by `CartTrip`).
 * - Ambient citizens / vessels open as a centered click-outside conversation card with the
 *   dialogue as the main hero beside a 104px live 3D portrait (zero quotation marks).
 */

import { useEffect, useState } from "preact/hooks";
import { GOOD_LABELS, GOOD_ORDER, GoodIcon, type GoodId } from "../../assets/icons";
import type { SelectedCartStatus } from "../../hud-model";
import type { MountedObservatoryScene } from "../../scene";
import { MAX_CART_LEVEL, type CartTrip, type ResearchDayFrame } from "../../types";
import {
  WORLD_NAMES,
  resolveLivingDialogue,
  stripQuoteMarks,
  type PickedLivingEntity,
} from "../../walker-dialogue";
import {
  GovernorSeal,
  InspectorFrame,
  formatQty,
  plural,
  resolveParty,
  type Party,
} from "../kit";
import "./shipment.css";

type LivePortraitMod = typeof import("../live-3d-portrait");
let portraitModCache: LivePortraitMod | null = null;
let portraitModPromise: Promise<LivePortraitMod> | null = null;
function loadPortraitMod(): Promise<LivePortraitMod> {
  if (portraitModCache) return Promise.resolve(portraitModCache);
  if (!portraitModPromise) {
    portraitModPromise = import("../live-3d-portrait").then((m) => {
      portraitModCache = m;
      return m;
    });
  }
  return portraitModPromise;
}

export type ShipmentRecord = {
  id: string;
  day: number;
  good: GoodId;
  qty: number;
  transfers: number;
  from: Party;
  to: Party;
  dispatch:
    | { kind: "manual" }
    | {
        kind: "policy";
        policyId: string;
        policyName: string;
        ownerSeat: string;
        ownerName: string;
        ownerHex: string;
        ownerIndex: number;
      };
  vehicle: { level: number; label: string; portraitKey: string };
  legs: { from: Party; to: Party; qty: number; policyName: string | null }[];
  recorded: boolean;
};

/** Canonical street vehicle label mirroring `motion.ts` `convoyLabelForLevel`. */
export function convoyLabelForLevel(level: number): string {
  if (level <= 2) return "Handcart";
  if (level <= 4) return "Ox Cart";
  if (level <= 6) return "Wagon";
  if (level <= 8) return "Trade Convoy";
  return "Imperial Caravan";
}

function vehiclePortraitKey(level: number): string {
  if (level <= 2) return "handcart";
  if (level <= 4) return "ox_cart";
  if (level <= 6) return "wagon";
  if (level <= 8) return "convoy";
  return "caravan";
}

function normalizeGoodId(raw: string | null | undefined): GoodId {
  const low = (raw ?? "").trim().toLowerCase();
  if (low === "wood") return "timber";
  if (low === "wheat") return "grain";
  if (low === "brick") return "bricks";
  if ((GOOD_ORDER as readonly string[]).includes(low)) return low as GoodId;
  return "grain";
}

function parseTripDay(trip: CartTrip, frame?: ResearchDayFrame | null, fallbackDay?: number): number {
  if (typeof trip.day === "number" && Number.isFinite(trip.day) && trip.day > 0) {
    return Math.round(trip.day);
  }
  const match = /-d(\d+)\b/i.exec(trip.id ?? "");
  if (match) {
    const parsed = Number.parseInt(match[1]!, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (typeof fallbackDay === "number" && Number.isFinite(fallbackDay) && fallbackDay > 0) {
    return Math.round(fallbackDay);
  }
  return Math.max(1, Math.round(frame?.day ?? 1));
}

function resolveVehicleLevel(
  trip: CartTrip,
  frame?: ResearchDayFrame | null,
  levelPreviewOverride?: number | null,
): number {
  const senderAgent = frame?.agents.find((a) => a.seat === trip.fromSeat);
  const senderMaxLvl = senderAgent
    ? Math.max(
        1,
        senderAgent.maxHouseLevel || 1,
        ...Object.values(senderAgent.roles ?? {}).map((r) => r?.maxLevel ?? 0),
      )
    : 1;
  const raw = levelPreviewOverride ?? trip.cartLevel ?? frame?.cityTierLevel ?? senderMaxLvl;
  return Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(Number.isFinite(raw) ? raw : 1)));
}

/**
 * Single authoritative shipment view-model (§II-B, §III-C, Gate 6).
 * Every factual word in the inspector derives strictly from this record.
 */
export function shipmentRecord(
  trip: CartTrip,
  frame?: ResearchDayFrame | null,
  levelPreviewOverride?: number | null,
  dayCaptured?: number,
): ShipmentRecord {
  const good = normalizeGoodId(trip.good);
  const from = resolveParty(trip.fromSeat, "agent", frame);
  const toKind =
    trip.toKind === "castle" ? "citadel" : trip.toKind === "harbor" ? "harbor" : "agent";
  const to = resolveParty(trip.toSeat, toKind, frame);
  const day = parseTripDay(trip, frame, dayCaptured);
  const level = resolveVehicleLevel(trip, frame, levelPreviewOverride);

  const policyRef = trip.policyRefs && trip.policyRefs.length > 0 ? trip.policyRefs[0]! : null;
  const isPolicy =
    (trip.by === "policy" && Boolean(trip.policyId || trip.policyName)) || policyRef !== null;
  let dispatch: ShipmentRecord["dispatch"] = { kind: "manual" };
  if (isPolicy) {
    const ownerSeat = policyRef?.seat ?? trip.policySeat ?? trip.fromSeat;
    const owner = resolveParty(ownerSeat, "agent", frame);
    dispatch = {
      kind: "policy",
      policyId: policyRef?.policyId ?? trip.policyId ?? "policy",
      policyName: policyRef?.policyName || trip.policyName || trip.policyId || "standing order",
      ownerSeat,
      ownerName: owner.name,
      ownerHex: owner.kind === "governor" ? owner.houseHex : "var(--lapis)",
      ownerIndex: owner.kind === "governor" ? owner.index : 0,
    };
  }

  const rawLegs = trip.legs ?? [];
  const legs =
    rawLegs.length > 0
      ? rawLegs.map((leg) => ({
          from,
          to,
          qty: Math.max(0, Math.round(leg.qty)),
          policyName: leg.policyName ?? null,
        }))
      : [
          {
            from,
            to,
            qty: Math.max(0, Math.round(trip.qty)),
            policyName: dispatch.kind === "policy" ? dispatch.policyName : null,
          },
        ];

  const transfers = Math.max(1, trip.eventCount ?? rawLegs.length ?? 1);
  return {
    id: trip.id,
    day,
    good,
    qty: Math.max(0, Math.round(trip.qty)),
    transfers,
    from,
    to,
    dispatch,
    vehicle: {
      level,
      label: convoyLabelForLevel(level),
      portraitKey: vehiclePortraitKey(level),
    },
    legs,
    recorded: true,
  };
}

/**
 * Clean, truthful commentary line strictly templated from `ShipmentRecord`
 * (zero random goods/places, zero literal quotation marks per Owner Amendment).
 */
export function buildShipmentCommentary(record: ShipmentRecord): string {
  const goodWord = GOOD_LABELS[record.good].toLowerCase();
  const qtyText = formatQty(record.qty);
  if (record.dispatch.kind === "policy") {
    return `${qtyText} ${goodWord} dispatched by ${record.from.name} to ${record.to.name} under ${record.dispatch.policyName}.`;
  }
  return `${qtyText} ${goodWord} hauled directly from ${record.from.name} to ${record.to.name} on day ${record.day}.`;
}

function PartyBadge({ party }: { party: Party }) {
  if (party.kind === "governor") {
    return (
      <span class="shp-party">
        <GovernorSeal seat={party.seat} index={party.index} size={20} title={party.name} />
        <span class="shp-party-name">{party.name}</span>
      </span>
    );
  }
  return (
    <span class="shp-party">
      <span class="shp-place-glyph" aria-hidden="true">
        {party.place === "harbor" ? (
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 3v9M5.5 5.5h5M3 10c1 2 2.8 3 5 3s4-1 5-3" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.5 13h11M4 13V7l4-3 4 3v6M6.5 13v-3h3v3" />
          </svg>
        )}
      </span>
      <span class="shp-party-name">{party.name}</span>
    </span>
  );
}

/**
 * A portrait that is already rendered shows on the first frame of the card. Otherwise the card paints first and the
 * portrait follows within a frame or two: the idle wait is capped, because a playing city is never idle.
 */
function useIdlePortrait(
  compute: (m: LivePortraitMod) => string | null,
  deps: readonly unknown[],
  peek?: (m: LivePortraitMod) => string | null | undefined,
): string | null {
  const [url, setUrl] = useState<string | null>(() => (portraitModCache && peek ? peek(portraitModCache) ?? null : null));
  useEffect(() => {
    if (portraitModCache && peek) {
      const ready = peek(portraitModCache);
      if (ready !== undefined) {
        setUrl(ready);
        return;
      }
    }
    // Never the picture of the previous role while this one renders.
    setUrl(null);
    let alive = true;
    const run = () => {
      void loadPortraitMod()
        .then((m) => {
          if (!alive) return;
          try {
            setUrl(compute(m));
          } catch {
            setUrl(null);
          }
        })
        .catch(() => {
          if (alive) setUrl(null);
        });
    };
    const w = typeof window !== "undefined" ? (window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void }) : null;
    if (w?.requestIdleCallback) {
      const id = (w.requestIdleCallback as (cb: () => void, opts?: { timeout: number }) => number)(run, { timeout: 50 });
      return () => {
        alive = false;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = typeof setTimeout !== "undefined" ? setTimeout(run, 0) : null;
    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, deps);
  return url;
}

export interface ShipmentInspectorProps {
  record: ShipmentRecord;
  scene?: MountedObservatoryScene | null;
  ready?: boolean;
  status?: SelectedCartStatus;
  onPrepare?: () => void;
  onJumpSeat: (seat: string, tab?: "policies" | "talk" | "trace") => void;
  onInspectPolicy: (seat: string, policyId: string) => void;
  onLocateDestination?: (party: Party) => void;
  onClose: () => void;
}

/** Recorded Shipment East Inspector (§III-C). */
export function ShipmentInspector({
  record,
  scene,
  ready = false,
  status = "active",
  onPrepare,
  onJumpSeat,
  onInspectPolicy,
  onLocateDestination,
  onClose,
}: ShipmentInspectorProps) {
  const goodPortrait = useIdlePortrait((m) => m.renderGoodPortrait(record.good), [record.good]);
  const vehiclePortrait = useIdlePortrait(
    (m) => m.renderLive3DPortrait(record.vehicle.portraitKey),
    [record.vehicle.portraitKey],
    (m) => m.peekLive3DPortrait(record.vehicle.portraitKey),
  );
  const [following, setFollowing] = useState(false);
  const [followNote, setFollowNote] = useState("");
  const goodName = GOOD_LABELS[record.good];
  const canFollow = status !== "completed" && Boolean(scene || onPrepare);
  const commentary = buildShipmentCommentary(record);

  useEffect(() => {
    if (!following || !ready || !scene) return;
    const ok = scene.watchJourney(record.id, (pct, queued) => {
      if (pct === null) {
        setFollowing(false);
        setFollowNote("");
      } else if (record.id.startsWith("barge/")) {
        setFollowNote(queued ? "At the quay" : "Following on the river");
      } else {
        setFollowNote(queued ? "Waiting for a clear departure" : `${pct}% along the road`);
      }
    });
    if (!ok) {
      setFollowNote("No active vehicle on this transfer");
      setFollowing(false);
    }
    return () => {
      scene.stopJourney();
    };
  }, [scene, following, ready, record.id]);

  const handleFollow = () => {
    if (!following && !ready) onPrepare?.();
    setFollowing((prev) => !prev);
  };

  return (
    <InspectorFrame
      title="Shipment"
      closeLabel="Close shipment inspector"
      onClose={onClose}
      ariaLabel="Shipment inspector"
      autoHeight
    >
      <div class="shp-route">
        <PartyBadge party={record.from} />
        <span class="shp-arrow" aria-hidden="true" />
        <PartyBadge party={record.to} />
      </div>

      <div class="shp-hero">
        <div class="shp-hero-media">
          {goodPortrait ? (
            <img class="shp-hero-img" src={goodPortrait} alt={goodName} width={96} height={96} />
          ) : (
            <GoodIcon good={record.good} size={64} />
          )}
        </div>
        <p class="shp-hero-stat">
          {formatQty(record.qty)} {goodName.toLowerCase()} · day {record.day}
        </p>
        <div class="shp-dispatch">
          {record.dispatch.kind === "policy" ? (
            <>
              <GovernorSeal
                seat={record.dispatch.ownerSeat}
                index={record.dispatch.ownerIndex}
                size={16}
                title={record.dispatch.ownerName}
              />
              <button
                type="button"
                class="shp-policy-link"
                onClick={() => onInspectPolicy(record.dispatch.kind === "policy" ? record.dispatch.ownerSeat : "", record.dispatch.kind === "policy" ? record.dispatch.policyId : "")}
              >
                Policy · {record.dispatch.policyName}
              </button>
            </>
          ) : (
            <span>Manual dispatch</span>
          )}
        </div>
      </div>

      <div class="shp-actions">
        <button
          type="button"
          class="ui-btn ui-btn--warm shp-primary-btn"
          aria-pressed={following}
          onClick={handleFollow}
          disabled={!canFollow}
        >
          {following ? "Release camera" : "Follow shipment"}
        </button>
        {followNote && <p class="shp-hero-sub" role="status">{followNote}</p>}
        <div class="shp-secondary-actions">
          {record.from.kind === "governor" && (
            <button
              type="button"
              class="shp-link-btn"
              onClick={() => {
                if (record.from.kind === "governor") onJumpSeat(record.from.seat);
              }}
            >
              Inspect {record.from.name}
            </button>
          )}
          <button
            type="button"
            class="shp-link-btn"
            onClick={() => {
              if (onLocateDestination) onLocateDestination(record.to);
              else if (record.to.kind === "governor") onJumpSeat(record.to.seat);
            }}
          >
            Locate {record.to.name}
          </button>
          {record.to.kind === "governor" && (
            <button
              type="button"
              class="shp-link-btn"
              onClick={() => {
                if (record.to.kind === "governor") onJumpSeat(record.to.seat);
              }}
            >
              Inspect {record.to.name}
            </button>
          )}
          {record.dispatch.kind === "policy" && (
            <button
              type="button"
              class="shp-link-btn"
              onClick={() => {
                if (record.dispatch.kind === "policy") {
                  onInspectPolicy(record.dispatch.ownerSeat, record.dispatch.policyId);
                }
              }}
            >
              Inspect policy
            </button>
          )}
        </div>
      </div>

      <div class="shp-disclosures">
        {record.transfers > 1 && (
          <details class="shp-disclosure">
            <summary>{plural(record.transfers, "transfer")} on this route today</summary>
            <div class="shp-disclosure-body">
              <ul class="shp-leg-list">
                {record.legs.map((leg, i) => (
                  <li key={`${record.id}-leg-${i}`} class="shp-leg-row">
                    <span class="shp-leg-qty">
                      {formatQty(leg.qty)} {goodName.toLowerCase()}
                    </span>
                    <span class="shp-leg-route">
                      {leg.from.name} to {leg.to.name}
                      {leg.policyName ? ` · ${leg.policyName}` : " · manual"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )}
        <details class="shp-disclosure">
          <summary>Vehicle · {record.vehicle.label}</summary>
          <div class="shp-disclosure-body">
            <div class="shp-vehicle-row">
              <div class="shp-vehicle-thumb">
                {vehiclePortrait ? (
                  <img src={vehiclePortrait} alt={record.vehicle.label} width={68} height={68} />
                ) : (
                  <GoodIcon good={record.good} size={32} />
                )}
              </div>
              <div class="shp-vehicle-copy">
                <span class="shp-vehicle-label">{record.vehicle.label}</span>
                <p class="shp-vehicle-note">
                  Street models are illustrative. The record above is the ledger.
                </p>
                {onPrepare && (
                  <button type="button" class="shp-link-btn" onClick={onPrepare}>
                    Replay traffic on this day
                  </button>
                )}
              </div>
            </div>
          </div>
        </details>
      </div>

      <p class="shp-note">{commentary}</p>
    </InspectorFrame>
  );
}

/** Format building/site/wonder keys into canonical capitalized place names (e.g. `castle` -> `Citadel`). */
function formatCanonicalPlace(raw: string | null | undefined, fallback = "City"): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return fallback;
  const low = trimmed.toLowerCase();
  if (low === "castle" || low === "citadel") return "Citadel";
  if (low === "harbor" || low === "port") return "Harbor";
  if (low === "city") return "City";
  if (low === "market") return "Market";
  if (low === "plaza") return "Plaza";
  const storageMap = WORLD_NAMES.storage as Record<string, string>;
  if (trimmed in storageMap) return storageMap[trimmed]!;
  const wonderMap = WORLD_NAMES.wonders as Record<string, string>;
  if (trimmed in wonderMap) return wonderMap[trimmed]!;
  // If already multi-word or capitalized display label (e.g. "Roman Theatre"), preserve it.
  if (/[A-Z]/.test(trimmed.charAt(0)) || trimmed.includes(" ")) {
    return trimmed.replace(/\bcastle\b/gi, "Citadel");
  }
  const spaced = trimmed.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Natural Roman role & neighborhood subtitle for clicked NPCs (zero meta/ambient jargon). */
function formatNpcSubtitle(entity: PickedLivingEntity, roleBadge: string | undefined): string {
  const roleLabel = (() => {
    const raw = (roleBadge || entity.label || entity.role || "Citizen").replace(/[_-]+/g, " ").trim();
    if (!raw) return "Citizen";
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  })();
  const placeRaw = entity.targetRole || entity.homeRole || "";
  const lowRole = (entity.role || "").toLowerCase();
  let neighborhood: string;
  if (entity.kind === "ship") {
    neighborhood = placeRaw && placeRaw.toLowerCase() !== "city" ? formatCanonicalPlace(placeRaw, "Harbor") : "Harbor";
  } else if (lowRole === "city_guard" || lowRole === "guard") {
    neighborhood = !placeRaw || placeRaw.toLowerCase() === "city" || placeRaw.toLowerCase() === "house"
      ? "City Watch"
      : formatCanonicalPlace(placeRaw, "City Watch");
  } else if (lowRole === "priest") {
    neighborhood = formatCanonicalPlace(placeRaw, "Marble Temple");
  } else if (lowRole === "actor") {
    neighborhood = formatCanonicalPlace(placeRaw, "Roman Theatre");
  } else if (lowRole === "gladiator") {
    neighborhood = formatCanonicalPlace(placeRaw, "Colosseum");
  } else if (lowRole === "bath_attendant") {
    neighborhood = formatCanonicalPlace(placeRaw, "Imperial Baths");
  } else if (lowRole === "senator") {
    neighborhood = formatCanonicalPlace(placeRaw, "Palatine Forum");
  } else if (lowRole === "sea_captain") {
    neighborhood = formatCanonicalPlace(placeRaw, "Grand Port");
  } else if (lowRole === "house" || placeRaw.toLowerCase() === "house") {
    neighborhood = "Residential Quarter";
  } else if (!placeRaw || placeRaw.toLowerCase() === "city") {
    neighborhood = "City Streets";
  } else {
    neighborhood = formatCanonicalPlace(placeRaw, "City Streets");
  }
  return `${roleLabel} · ${neighborhood}`;
}

export interface LocateSiteQuery {
  label?: string | null;
  monumentKey?: string | null;
  role?: string | null;
  seat?: string | null;
  fallbackPos?: readonly [number, number, number] | null;
  nearPos?: readonly [number, number, number] | null;
  radius?: number;
}

/** Strip surrounding quotation marks without collapsing spaces adjacent to inline Governor mentions. */
function cleanDialogueSegmentText(text: string, isFirst: boolean, isLast: boolean): string {
  let out = text ?? "";
  if (isFirst) out = out.replace(/^\s*[\u201c\u201d"'\u2018\u2019]+/, "");
  if (isLast) out = out.replace(/[\u201c\u201d"'\u2018\u2019]+\s*$/, "");
  return out.replace(/[\u201c\u201d"]/g, "");
}

/** Centered click-outside NPC conversation card (owner live-playtest override). */
function AmbientEntityInspector({
  entity,
  frame,
  onLocateSite,
  onLocateWorldPos,
  onJumpSeat,
  onClose,
}: {
  entity: PickedLivingEntity;
  frame: ResearchDayFrame;
  onLocateSite?: (query: LocateSiteQuery) => void;
  onLocateWorldPos?: (pos: readonly [number, number, number], radius?: number) => void;
  onJumpSeat: (seat: string, tab?: "policies" | "talk" | "trace") => void;
  onClose: () => void;
}) {
  const [variantOffset, setVariantOffset] = useState(0);
  useEffect(() => {
    setVariantOffset(0);
  }, [entity.id]);

  const dlg = resolveLivingDialogue(entity, frame, variantOffset);
  const portrait = useIdlePortrait((m) => m.renderLive3DPortrait(entity.role), [entity.role], (m) => m.peekLive3DPortrait(entity.role));
  const isShip = entity.kind === "ship";
  const displayName = dlg.citizenName ? dlg.citizenName : dlg.title;
  const subtitle = formatNpcSubtitle(entity, dlg.roleBadge);
  const destLabel = formatCanonicalPlace(
    entity.targetRole || entity.homeRole,
    isShip ? "Harbor" : "City",
  );
  const cleanLine = stripQuoteMarks(dlg.quote);
  const segments = dlg.segments ?? [];

  // Deduplicated Governor seats referenced in the spoken remark or entity assignment.
  const mentionedGovernors: Array<{ seat: string; name: string; index: number; hex?: string }> = [];
  const seenGovSeats = new Set<string>();
  const addGov = (seat: string | null | undefined, fallbackName?: string, fallbackHex?: string) => {
    if (!seat || seenGovSeats.has(seat)) return;
    seenGovSeats.add(seat);
    const party = resolveParty(seat, "agent", frame);
    mentionedGovernors.push({
      seat,
      name: party.name || fallbackName || seat,
      index: party.kind === "governor" ? party.index : 0,
      hex: party.kind === "governor" ? party.houseHex : fallbackHex,
    });
  };
  for (const seg of segments) {
    if (seg.type === "governor") {
      addGov(seg.governor.seat, seg.governor.name, seg.governor.colorCss);
    }
  }
  if (entity.agentSeat) addGov(entity.agentSeat);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleBackdropClick = (ev: MouseEvent) => {
    if (ev.target === ev.currentTarget) onClose();
  };

  return (
    <div
      class="shp-npc-backdrop"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <section
        class="shp-npc-dialog"
        role="dialog"
        aria-modal="false"
        aria-label={displayName}
      >
        <header class="shp-npc-header">
          <div class="shp-npc-title-group">
            <h2 class="shp-npc-name">{displayName}</h2>
            <span class="shp-npc-subtitle">{subtitle}</span>
          </div>
          <button
            type="button"
            class="shp-npc-close"
            aria-label="Close citizen dialog"
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </header>

        <div class="shp-npc-body">
          <div class="shp-npc-portrait">
            {portrait ? (
              <img src={portrait} alt={entity.role} width={116} height={128} />
            ) : (
              <span class="shp-place-glyph shp-place-glyph--lg" aria-hidden="true">
                {(dlg.roleBadge ?? entity.label ?? entity.role).slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <p class="shp-npc-dialogue">
            {segments.map((seg, i) => {
              if (seg.type === "governor") {
                const party = resolveParty(seg.governor.seat, "agent", frame);
                const govIdx = party.kind === "governor" ? party.index : 0;
                const govHex = party.kind === "governor" ? party.houseHex : seg.governor.colorCss;
                return (
                  <button
                    key={`g-${i}-${seg.governor.seat}`}
                    type="button"
                    class="shp-gov-inline"
                    title={`Inspect Governor ${seg.governor.name}`}
                    onClick={() => onJumpSeat(seg.governor.seat, "policies")}
                  >
                    <GovernorSeal
                      seat={seg.governor.seat}
                      index={govIdx}
                      size={15}
                      houseHex={govHex}
                      title={seg.governor.name}
                    />
                    <span>{seg.governor.name}</span>
                  </button>
                );
              }
              return (
                <span key={`t-${i}`}>
                  {cleanDialogueSegmentText(seg.text, i === 0, i === segments.length - 1)}
                </span>
              );
            })}
            {segments.length === 0 && cleanLine}
          </p>
        </div>

        <footer class="shp-npc-footer">
          <div class="shp-npc-footer-left">
            {(onLocateSite || (entity.worldPos && onLocateWorldPos)) && (
              <button
                type="button"
                class="ui-btn ui-btn--warm shp-npc-locate-btn"
                onClick={() => {
                  if (onLocateSite) {
                    onLocateSite({
                      label: destLabel,
                      role: entity.targetRole ?? entity.homeRole ?? null,
                      seat: entity.agentSeat ?? null,
                      nearPos: entity.worldPos ?? null,
                      fallbackPos: entity.worldPos ?? null,
                      radius: isShip ? 26 : 18,
                    });
                  } else if (entity.worldPos && onLocateWorldPos) {
                    onLocateWorldPos(entity.worldPos, isShip ? 26 : 18);
                  }
                }}
              >
                Locate {destLabel}
              </button>
            )}
            {entity.worldPos && onLocateWorldPos && (
              <button
                type="button"
                class="shp-link-btn"
                onClick={() => onLocateWorldPos(entity.worldPos!, isShip ? 24 : 14)}
              >
                Follow
              </button>
            )}
            {mentionedGovernors.map((gov) => (
              <button
                key={`inspect-${gov.seat}`}
                type="button"
                class="shp-link-btn shp-link-btn--gov"
                onClick={() => onJumpSeat(gov.seat)}
              >
                <GovernorSeal
                  seat={gov.seat}
                  index={gov.index}
                  size={14}
                  houseHex={gov.hex}
                  title={gov.name}
                />
                <span>Inspect {gov.name}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            class="shp-another-btn"
            title="Hear another remark"
            onClick={() => setVariantOffset((v) => v + 1)}
          >
            Another word
          </button>
        </footer>
      </section>
    </div>
  );
}

/** Backwards-compatible alias kept for any caller still importing `CartInspectorCard`. */
export function CartInspectorCard({
  cart,
  scene,
  onPrepare,
  ready,
  frame,
  levelPreviewOverride,
  status = "active",
  dayCaptured,
  onJumpSeat,
  onInspectPolicy,
  onClose,
}: {
  cart: CartTrip;
  scene: MountedObservatoryScene | null;
  onPrepare: () => void;
  ready: boolean;
  frame?: ResearchDayFrame | null;
  levelPreviewOverride?: number | null;
  status?: SelectedCartStatus;
  dayCaptured?: number;
  onJumpSeat: (seat: string) => void;
  onInspectPolicy: (seat: string, policyId: string) => void;
  onPreviewLevel?: (lvl: number) => void;
  onClose: () => void;
}) {
  const record = shipmentRecord(cart, frame, levelPreviewOverride, dayCaptured);
  return (
    <ShipmentInspector
      record={record}
      scene={scene}
      ready={ready}
      status={status}
      onPrepare={onPrepare}
      onJumpSeat={(seat) => onJumpSeat(seat)}
      onInspectPolicy={onInspectPolicy}
      onClose={onClose}
    />
  );
}

export interface ShipmentInspectorHostProps {
  livingEntity: PickedLivingEntity | null;
  cart: CartTrip | null;
  status?: SelectedCartStatus;
  dayCaptured?: number;
  frame: ResearchDayFrame;
  scene: MountedObservatoryScene | null;
  ready: boolean;
  levelPreviewOverride?: number | null;
  onPrepare: () => void;
  onJumpSeat: (seat: string, tab?: "policies" | "talk" | "trace") => void;
  onInspectPolicy: (seat: string, policyId: string) => void;
  onLocateSite?: (query: LocateSiteQuery) => void;
  onLocateWorldPos?: (pos: readonly [number, number, number], radius?: number) => void;
  onSelectTrip?: (tripId: string) => void;
  onOpenTradeLens?: () => void;
  onOpenPoliciesLens?: () => void;
  onOpenSignalsLens?: () => void;
  onOpenScores?: () => void;
  onPreviewLevel?: (lvl: number) => void;
  onCloseLiving: () => void;
  onCloseCart: () => void;
}

/**
 * Unified shipment & citizen conversation host seam:
 * Recorded shipments open docked in the east `InspectorFrame`;
 * ambient citizens/vessels open as a centered click-outside conversation dialog.
 */
export function ShipmentInspectorHost({
  livingEntity,
  cart,
  status = "active",
  dayCaptured,
  frame,
  scene,
  ready,
  levelPreviewOverride,
  onPrepare,
  onJumpSeat,
  onInspectPolicy,
  onLocateSite,
  onLocateWorldPos,
  onCloseLiving,
  onCloseCart,
}: ShipmentInspectorHostProps) {
  // Resolve a recorded ledger trip whenever either `cart` is selected OR a clicked moving entity carries `tripId`.
  const matchedTrip =
    cart ??
    (livingEntity?.tripId
      ? frame.carts.find((c) => c.id === livingEntity.tripId) ?? null
      : null);

  if (matchedTrip) {
    const record = shipmentRecord(matchedTrip, frame, levelPreviewOverride, dayCaptured);
    return (
      <ShipmentInspector
        record={record}
        scene={scene}
        ready={ready}
        status={status}
        onPrepare={onPrepare}
        onJumpSeat={onJumpSeat}
        onInspectPolicy={onInspectPolicy}
        onLocateDestination={(party) => {
          if (onLocateSite) {
            onLocateSite({
              label: party.name,
              role: party.kind === "place" ? party.place : "governor",
              seat: party.kind === "governor" ? party.seat : null,
              nearPos: livingEntity?.worldPos ?? null,
              fallbackPos: livingEntity?.worldPos ?? null,
              radius: 28,
            });
          } else if (party.kind === "governor") {
            onJumpSeat(party.seat);
          } else if (livingEntity?.worldPos && onLocateWorldPos) {
            onLocateWorldPos(livingEntity.worldPos, 28);
          }
        }}
        onClose={() => {
          onCloseLiving();
          onCloseCart();
        }}
      />
    );
  }

  if (livingEntity) {
    return (
      <AmbientEntityInspector
        entity={livingEntity}
        frame={frame}
        onLocateSite={onLocateSite}
        onLocateWorldPos={onLocateWorldPos}
        onJumpSeat={onJumpSeat}
        onClose={onCloseLiving}
      />
    );
  }

  return null;
}
