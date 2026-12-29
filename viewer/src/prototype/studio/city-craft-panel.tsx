// City Craft panel — Sprint 8 Track C (`studio/city-craft-panel.tsx`).
// The single place that previews city tiers (`docs/SPRINT8_FABLE_UI_MASTER_PLAN.md` §II-C & §III-D).
// Uses canonical `resolveRecordedCityTier(frame)` (B1), strict Fable UI Laws (B3),
// and pure Classical Roman terminology (zero steampunk copy, zero uppercase, zero pill chips).
import "../city-study.css";
import { resolveRecordedCityTier } from "../ui/achievements/milestones";
import { LevelSilhouetteGlyph } from "../ui/inspector/level-track";
import { ClassicTempleIcon } from "../run-funnel";
import {
  BUILDING_LEVEL_MILESTONES,
  CART_LEVEL_MILESTONES,
  CLASSIC_MAXED_CITY_ID,
  DEFAULT_ROAD_APPEARANCE,
  MAX_BUILDING_LEVEL,
  ROAD_APPEARANCES,
  type ResearchDayFrame,
  type RoadAppearanceId,
} from "../types";

export interface CityCraftPanelProps {
  frame: ResearchDayFrame;
  sourceId: string;
  roadAppearance: RoadAppearanceId | null | undefined;
  levelPreviewOverride: number | null | undefined;
  soundFeedback: boolean | undefined;
  onToggleAudio: () => void;
  onClose: () => void;
  onSelectLevelPreview: (level: number | null) => void;
  onSelectRoadAppearance: (id: RoadAppearanceId) => void;
  onLaunchClassicMaxedCity: () => void;
}

interface ClassicalRoadCopy {
  readonly shortName: string;
  readonly name: string;
  readonly description: string;
  readonly pipToken: string;
}

const CLASSICAL_ROAD_COPY: Readonly<Record<RoadAppearanceId, ClassicalRoadCopy>> = {
  auto: {
    shortName: "Match tier",
    name: "Match city tier",
    description:
      "Evolves streets naturally from country lanes to dressed travertine avenues and imperial stone highways.",
    pipToken: "var(--dawn-ink)",
  },
  earth_cobble: {
    shortName: "Country lane",
    name: "Country lane",
    description:
      "Packed earth carriageways bordered by dressed pale limestone kerbstones.",
    pipToken: "var(--c-goods)",
  },
  travertine_avenue: {
    shortName: "Travertine",
    name: "Travertine avenue",
    description:
      "Herringbone limestone paving with carved stone curbs and boundary milestones.",
    pipToken: "var(--border-strong)",
  },
  basalt_bastion: {
    shortName: "Basalt stone",
    name: "Basalt flagstone",
    description:
      "Polygonal volcanic basalt flagstones laid after the Appian paving tradition.",
    pipToken: "var(--foreground-secondary)",
  },
  lapis_tramway: {
    shortName: "Lapis avenue",
    name: "Royal lapis avenue",
    description:
      "Ceremonial travertine promenade inlaid with deep lapis processional borders.",
    pipToken: "var(--lapis)",
  },
};

interface ClassicalVehicleCopy {
  readonly name: string;
  readonly haulage: string;
}

const CLASSICAL_VEHICLE_BY_TIER: readonly ClassicalVehicleCopy[] = [
  { name: "Timber handcart", haulage: "Manual" },
  { name: "Oxen plank cart", haulage: "Draft team" },
  { name: "Canvas merchant wagon", haulage: "Draft team" },
  { name: "Painted guild wagon", haulage: "Four-wheel draft" },
  { name: "Heavy timber wain", haulage: "Heavy draft" },
  { name: "Covered provisioning wain", haulage: "Heavy draft" },
  { name: "Merchant caravan cart", haulage: "Paired oxen" },
  { name: "Travertine quarry wagon", haulage: "Paired oxen" },
  { name: "Imperial supply carriage", haulage: "Fast harness" },
  { name: "Ceremonial guild carriage", haulage: "Fast harness" },
  { name: "Ceremonial guild carriage", haulage: "Fast harness" },
  { name: "Ceremonial guild carriage", haulage: "Fast harness" },
] as const;

const CLASSICAL_TIER_UNLOCK: Readonly<Record<number, string>> = {
  1: "Mudbrick cottages, timber granaries, and packed country lanes",
  2: "Limestone plinths, pitched terracotta eaves, and timber shutters",
  3: "Peristyle courtyards, turning windmills, and twin brick kilns",
  4: "Multi-story atrium villas, woven market awnings, and travertine avenues",
  5: "Stepped tiled roofs, cedar pergolas, belvederes, and stone granary mills",
  6: "Connected 4–5 story urban blocks, arched loggias, and covered provisioning wains",
  7: "Hanging cypress terraces, limestone colonnades, and timber harbor cranes",
  8: "Stepped 6–7 story portico arcades, civic bell towers, and basalt flagstones",
  9: "Lapis-inlaid civic friezes, hanging courtyard gardens, and processional avenues",
  10: "Monumental Roman residences, domed guild basilicas, and imperial forum halls",
  11: "Double-courtyard travertine insulae, grand loggias, and aqueduct terraces",
  12: "Monumental 12-story Imperial Capitol, Pharos Grand Harbor, and marble avenues",
};

function formatEraLabel(raw: string): string {
  const clean = raw.replace(/-/g, " ").trim();
  if (!clean) return "Civic";
  return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

export function CityCraftPanel({
  frame,
  sourceId,
  roadAppearance,
  levelPreviewOverride,
  soundFeedback,
  onToggleAudio,
  onClose,
  onSelectLevelPreview: selectLevelPreview,
  onSelectRoadAppearance: selectRoadAppearance,
  onLaunchClassicMaxedCity: launchClassicMaxedCity,
}: CityCraftPanelProps) {
  const activeRoadId: RoadAppearanceId = roadAppearance ?? DEFAULT_ROAD_APPEARANCE;
  const activeRoadCopy = CLASSICAL_ROAD_COPY[activeRoadId] ?? CLASSICAL_ROAD_COPY.auto;
  const lvlOverride = levelPreviewOverride ?? null;
  const recordedTier = resolveRecordedCityTier(frame);
  const shownTier = lvlOverride ?? recordedTier;
  const shownMilestone =
    BUILDING_LEVEL_MILESTONES[Math.min(shownTier, BUILDING_LEVEL_MILESTONES.length) - 1] ??
    BUILDING_LEVEL_MILESTONES[0]!;
  const shownCartMeta =
    CART_LEVEL_MILESTONES[Math.min(shownTier, CART_LEVEL_MILESTONES.length) - 1] ??
    CART_LEVEL_MILESTONES[0]!;
  const shownVehicle =
    CLASSICAL_VEHICLE_BY_TIER[Math.max(0, Math.min(shownTier - 1, CLASSICAL_VEHICLE_BY_TIER.length - 1))] ??
    CLASSICAL_VEHICLE_BY_TIER[0]!;
  const shownUnlock = CLASSICAL_TIER_UNLOCK[shownTier] ?? shownMilestone.visualUnlock;
  const isMaxCityActive = sourceId === CLASSIC_MAXED_CITY_ID || sourceId.startsWith("synthetic:max-");

  return (
    <div
      class="craft-panel obs-craft-popover"
      role="dialog"
      aria-label={`City craft — Tiers 1–${MAX_BUILDING_LEVEL}, roads and carts`}
    >
      <header class="craft-head">
        <div class="craft-head-titles">
          <span class="craft-kicker">City craft</span>
          <h3 class="craft-title">Tiers, roads &amp; carts</h3>
        </div>
        <div class="craft-head-actions">
          <button
            type="button"
            class={`craft-audio-btn${soundFeedback ? " is-active" : ""}`}
            aria-pressed={soundFeedback ?? false}
            title="Toggle subtle sound effects on tier and road changes"
            onClick={onToggleAudio}
          >
            {soundFeedback ? "Audio on" : "Audio off"}
          </button>
          <button type="button" class="craft-close" onClick={onClose} aria-label="Close City Craft">
            ×
          </button>
        </div>
      </header>

      {/* 1. City tiers 1–12 preview explorer */}
      <section class="craft-sec" aria-label={`City tiers 1 to ${MAX_BUILDING_LEVEL}`}>
        <div class="craft-sec-head">
          <h4 class="craft-sec-title">City tiers 1–{MAX_BUILDING_LEVEL}</h4>
          <div class="craft-mode-row">
            <button
              type="button"
              class={`craft-mode-btn${lvlOverride == null ? " is-active" : ""}`}
              aria-pressed={lvlOverride == null}
              onClick={() => selectLevelPreview(null)}
            >
              Recorded (tier {recordedTier})
            </button>
            <button
              type="button"
              class={`craft-mode-btn${lvlOverride != null ? " is-active" : ""}`}
              aria-pressed={lvlOverride != null}
              onClick={() => selectLevelPreview(lvlOverride == null ? MAX_BUILDING_LEVEL : lvlOverride)}
            >
              Preview tier {lvlOverride ?? MAX_BUILDING_LEVEL}
            </button>
          </div>
        </div>

        <div
          class="craft-stepper"
          role="group"
          aria-label={`Preview city tier 1 to ${MAX_BUILDING_LEVEL}`}
        >
          {BUILDING_LEVEL_MILESTONES.map((m) => {
            const isCur = shownTier === m.level;
            const isDone = m.level <= shownTier;
            const veh =
              CLASSICAL_VEHICLE_BY_TIER[Math.max(0, Math.min(m.level - 1, CLASSICAL_VEHICLE_BY_TIER.length - 1))] ??
              CLASSICAL_VEHICLE_BY_TIER[0]!;
            const unlock = CLASSICAL_TIER_UNLOCK[m.level] ?? m.visualUnlock;
            return (
              <button
                key={m.level}
                type="button"
                class={`craft-step${isDone ? " is-done" : ""}${isCur ? " is-current" : ""}${lvlOverride === m.level ? " is-pinned" : ""}`}
                aria-pressed={lvlOverride === m.level}
                onClick={() => selectLevelPreview(m.level)}
                title={`Tier ${m.level} · ${m.title} · ${unlock} · Carts: ${veh.name}`}
              >
                <LevelSilhouetteGlyph level={m.level} />
                <span>{m.level}</span>
              </button>
            );
          })}
        </div>

        <input
          type="range"
          class="craft-slider"
          min={1}
          max={MAX_BUILDING_LEVEL}
          step={1}
          value={shownTier}
          aria-label={`Slide city tier from 1 to ${MAX_BUILDING_LEVEL}`}
          onInput={(e) => selectLevelPreview(Number((e.currentTarget as HTMLInputElement).value))}
        />

        <div class="craft-summary">
          <div class="craft-summary-head">
            <strong class="craft-summary-title">
              Tier {shownTier} · {shownMilestone.title}
            </strong>
            <span class="craft-summary-meta">
              {formatEraLabel(shownMilestone.eraTag)} · Up to {shownMilestone.stories} floors
            </span>
          </div>
          <p class="craft-summary-line">{shownUnlock}</p>
          <p class="craft-summary-line craft-summary-vehicle">
            Street vehicles: <strong>{shownVehicle.name}</strong> · {shownVehicle.haulage} ·{" "}
            {shownCartMeta.speedMult.toFixed(2)}×
          </p>
        </div>

        <button
          type="button"
          class={`craft-showcase-btn${isMaxCityActive ? " is-active" : ""}`}
          onClick={launchClassicMaxedCity}
          data-launch-classic-metropolis="1"
        >
          <ClassicTempleIcon size={15} className="craft-showcase-ico" />
          <span>
            {isMaxCityActive
              ? `Imperial tier ${MAX_BUILDING_LEVEL} showcase active`
              : `Open recorded tier ${MAX_BUILDING_LEVEL} showcase`}
          </span>
        </button>
      </section>

      {/* 2. Road surfacing */}
      <section class="craft-sec" aria-label="Road surfacing">
        <div class="craft-sec-head">
          <h4 class="craft-sec-title">Road surfacing</h4>
          <span class="craft-sec-value">{activeRoadCopy.name}</span>
        </div>
        <div class="craft-roads" role="group" aria-label="Road surfacing presets">
          {ROAD_APPEARANCES.map((road) => {
            const copy = CLASSICAL_ROAD_COPY[road.id] ?? CLASSICAL_ROAD_COPY.auto;
            const isSel = activeRoadId === road.id;
            return (
              <button
                key={road.id}
                type="button"
                class={`craft-road-btn${isSel ? " is-active" : ""}`}
                aria-pressed={isSel}
                onClick={() => selectRoadAppearance(road.id)}
                title={copy.description}
              >
                <i class="craft-road-pip" style={`background:${copy.pipToken}`} aria-hidden="true" />
                <span>{copy.shortName}</span>
              </button>
            );
          })}
        </div>
        <p class="craft-road-desc">{activeRoadCopy.description}</p>
      </section>
    </div>
  );
}
