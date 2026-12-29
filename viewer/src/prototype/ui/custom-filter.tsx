/**
 * Project ERiDU — Custom Filter Panel Component (Memoized)
 *
 * Pure schema, presets, serialization, and predicates live in `ui/custom-filter-model.ts`
 * (zero JSX/CSS imports) and are re-exported here for backwards compatibility.
 */

import { memo } from "preact/compat";
import { useState } from "preact/hooks";
import { SIGNAL_CHANNEL_SPECS, SIGNAL_CHANNEL_SPEC_BY_ID } from "../trade-pipelines";
import type { ResearchDayFrame } from "../types";
import {
  CUSTOM_FILTER_PRESETS,
  POLICY_OUTCOME_FACETS,
  SIGNAL_CHANNEL_KEYS,
  TRADE_GOOD_OPTIONS,
  applyCustomFilterPreset,
  createCustomFilter,
  describeCustomFilterSummary,
  serializeCustomFilter,
  type CustomFilterConfig,
  type CustomFilterPartial,
} from "./custom-filter-model";
import { DEFAULT_STAGE_FLOW_MASK, StageFlowFlag } from "../types";
import { Button, Separator, ToggleGroup, ToggleGroupItem, cn } from "./primitives";
import "./custom-filter.css";

export * from "./custom-filter-model";

function colorHexToCss(hex: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
  return `#${clamped.toString(16).padStart(6, "0")}`;
}

export interface CustomFilterPanelProps {
  config: CustomFilterConfig;
  onChange: (next: CustomFilterConfig) => void;
  frame?: ResearchDayFrame | null;
  className?: string;
}

/**
 * Compact, joyful, archival-grade Custom Filter composer designed to sit cleanly
 * inside the Bottom-Left Legend drawer without card soup.
 */
export const CustomFilterPanel = memo(function CustomFilterPanel({
  config,
  onChange,
  frame,
  className,
}: CustomFilterPanelProps) {
  const [jsonOpen, setJsonOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const update = (patch: CustomFilterPartial) => {
    onChange(
      createCustomFilter({
        ...config,
        ...patch,
        presetId: patch.presetId !== undefined ? patch.presetId : null,
        layers: {
          ...config.layers,
          ...patch.layers,
          signalChannels: {
            ...config.layers.signalChannels,
            ...patch.layers?.signalChannels,
          },
          streetLife: {
            ...config.layers.streetLife,
            ...patch.layers?.streetLife,
          },
        },
        thresholds: {
          ...config.thresholds,
          ...patch.thresholds,
        },
        policyFacets: {
          outcomes: {
            ...(config.policyFacets?.outcomes ?? {
              applied: true,
              partial: true,
              refused: true,
              idle: true,
              paused: true,
            }),
            ...patch.policyFacets?.outcomes,
          },
          byPolicy:
            patch.policyFacets?.byPolicy !== undefined
              ? patch.policyFacets.byPolicy
              : (config.policyFacets?.byPolicy ?? null),
          imported:
            patch.policyFacets?.imported !== undefined
              ? patch.policyFacets.imported
              : (config.policyFacets?.imported ?? null),
        },
        stageFlows:
          patch.stageFlows !== undefined
            ? patch.stageFlows
            : (config.stageFlows ?? DEFAULT_STAGE_FLOW_MASK),
        harborSales:
          patch.harborSales !== undefined
            ? patch.harborSales
            : Boolean(config.harborSales),
      }),
    );
  };

  const toggleSeat = (seat: string) => {
    const exists = config.selectedSeats.includes(seat);
    const nextSeats = exists
      ? config.selectedSeats.filter((s) => s !== seat)
      : [...config.selectedSeats, seat];
    update({ enabled: true, selectedSeats: nextSeats });
  };

  const handleCopyJson = async () => {
    const payload = serializeCustomFilter(config);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payload);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const agents = frame?.agents ?? [];
  const summary = describeCustomFilterSummary(config);
  const serialized = jsonOpen ? serializeCustomFilter(config) : "";

  return (
    <div
      class={cn("cf-panel", !config.enabled && "is-disabled", className)}
      data-slot="custom-filter-panel"
    >
      {/* Top Bar: Master Switch + Summary + Reset */}
      <div class="cf-topbar">
        <button
          type="button"
          role="switch"
          aria-checked={config.enabled ? "true" : "false"}
          aria-label="Toggle custom filter"
          class={cn("cf-master-switch", config.enabled && "is-on")}
          onClick={() => update({ enabled: !config.enabled, presetId: config.presetId })}
        >
          <span class="cf-switch-track" aria-hidden="true">
            <span class="cf-switch-thumb" />
          </span>
          <span class="cf-switch-label">{config.enabled ? "Filter ON" : "Filter OFF"}</span>
        </button>

        <span class="cf-summary" title={summary}>
          {summary}
        </span>

        <Button
          variant="ghost"
          size="xs"
          onClick={() => onChange(createCustomFilter())}
          title="Reset custom filter to defaults"
        >
          Reset
        </Button>
      </div>

      {/* 1-Click Curated Presets */}
      <div class="cf-preset-strip" role="group" aria-label="Custom filter presets">
        {CUSTOM_FILTER_PRESETS.map((preset) => {
          const active = config.enabled && config.presetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active ? "true" : "false"}
              title={preset.description}
              class={cn("cf-preset-btn", active && "is-active")}
              onClick={() => onChange(applyCustomFilterPreset(preset.id, config))}
            >
              {preset.shortLabel}
            </button>
          );
        })}
      </div>

      <Separator />

      {/* Overlays Section */}
      <div class="cf-section">
        <div class="cf-section-head">Overlays</div>

        <div class="cf-check-row">
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.policyHeat}
              onChange={(e) =>
                update({ enabled: true, layers: { policyHeat: e.currentTarget.checked } })
              }
            />
            <span>Policy Firing Heat</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.awakeState}
              onChange={(e) =>
                update({ enabled: true, layers: { awakeState: e.currentTarget.checked } })
              }
            />
            <span>Awake / Asleep</span>
          </label>
        </div>

        {/* Trade Corridors + Mode + Good */}
        <div class="cf-group-row">
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.tradeCorridors}
              onChange={(e) =>
                update({ enabled: true, layers: { tradeCorridors: e.currentTarget.checked } })
              }
            />
            <span>Trade Corridors</span>
          </label>

          {config.layers.tradeCorridors && (
            <div class="cf-inline-controls">
              <ToggleGroup label="Trade path mode">
                <ToggleGroupItem
                  pressed={config.layers.tradePathMode === "corridors"}
                  onClick={() => update({ enabled: true, layers: { tradePathMode: "corridors" } })}
                >
                  Corridors
                </ToggleGroupItem>
                <ToggleGroupItem
                  pressed={config.layers.tradePathMode === "streets"}
                  onClick={() => update({ enabled: true, layers: { tradePathMode: "streets" } })}
                >
                  Streets
                </ToggleGroupItem>
              </ToggleGroup>

              <select
                class="cf-select"
                aria-label="Filter trade commodity"
                value={config.layers.tradeGood}
                onChange={(e) =>
                  update({ enabled: true, layers: { tradeGood: e.currentTarget.value } })
                }
              >
                {TRADE_GOOD_OPTIONS.map((g) => (
                  <option key={g.id || "all"} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Signals + 5 Individual Color-Blind-Safe Channels */}
        <div class="cf-group-row">
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.signals}
              onChange={(e) =>
                update({ enabled: true, layers: { signals: e.currentTarget.checked } })
              }
            />
            <span>Signals &amp; Sensing</span>
          </label>

          {config.layers.signals && (
            <div class="cf-channel-grid" role="group" aria-label="Signal channels">
              {SIGNAL_CHANNEL_KEYS.map((key) => {
                const spec = SIGNAL_CHANNEL_SPEC_BY_ID[key] ?? SIGNAL_CHANNEL_SPECS[0]!;
                const on = config.layers.signalChannels[key];
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on ? "true" : "false"}
                    title={spec.description}
                    class={cn("cf-channel-chip", on && "is-on")}
                    onClick={() =>
                      update({
                        enabled: true,
                        layers: {
                          signals: true,
                          signalChannels: { [key]: !on },
                        },
                      })
                    }
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="11"
                      height="11"
                      aria-hidden="true"
                      class="cf-channel-icon"
                      style={{ color: spec.colorCss }}
                    >
                      <path d={spec.iconPath} fill="currentColor" />
                    </svg>
                    <span>{spec.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Score Columns & Street Life */}
        <div class="cf-check-row cf-check-row--wrap">
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.scoreColumns}
              onChange={(e) =>
                update({ enabled: true, layers: { scoreColumns: e.currentTarget.checked } })
              }
            />
            <span>Score Columns</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.citadelSpire}
              onChange={(e) =>
                update({ enabled: true, layers: { citadelSpire: e.currentTarget.checked } })
              }
            />
            <span>Citadel Spire</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.logarithmicScale}
              onChange={(e) =>
                update({ enabled: true, layers: { logarithmicScale: e.currentTarget.checked } })
              }
            />
            <span>Log Scale</span>
          </label>
        </div>

        <div class="cf-check-row cf-check-row--wrap">
          <span class="cf-mini-label">Street Life:</span>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.streetLife.pawns}
              onChange={(e) =>
                update({ enabled: true, layers: { streetLife: { pawns: e.currentTarget.checked } } })
              }
            />
            <span>Pawns</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.streetLife.walkers}
              onChange={(e) =>
                update({ enabled: true, layers: { streetLife: { walkers: e.currentTarget.checked } } })
              }
            />
            <span>Walkers</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.layers.streetLife.carts}
              onChange={(e) =>
                update({ enabled: true, layers: { streetLife: { carts: e.currentTarget.checked } } })
              }
            />
            <span>Carts</span>
          </label>
        </div>
      </div>

      {/* Agent Focus */}
      {agents.length > 0 && (
        <>
          <Separator />
          <div class="cf-section">
            <div class="cf-section-head">
              <span>Agent Focus</span>
              {config.selectedSeats.length > 0 && (
                <button
                  type="button"
                  class="cf-link-btn"
                  onClick={() => update({ selectedSeats: [] })}
                >
                  Clear ({config.selectedSeats.length})
                </button>
              )}
            </div>
            <div class="cf-agent-chips">
              {agents.map((ag) => {
                const selected = config.selectedSeats.includes(ag.seat);
                return (
                  <button
                    key={ag.seat}
                    type="button"
                    aria-pressed={selected ? "true" : "false"}
                    class={cn("cf-agent-chip", selected && "is-on")}
                    onClick={() => toggleSeat(ag.seat)}
                    title={`${ag.displayName} · Wealth ${Math.round(ag.wealth)}`}
                  >
                    <span
                      class="cf-agent-swatch"
                      style={{ backgroundColor: colorHexToCss(ag.colorHex) }}
                      aria-hidden="true"
                    />
                    <span class="cf-agent-name">{ag.displayName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      <Separator />

      {/* Thresholds & Dimming */}
      <div class="cf-section">
        <div class="cf-section-head">Thresholds &amp; Dimming</div>

        <label class="cf-slider-row">
          <span class="cf-slider-label">Dim Background</span>
          <input
            type="range"
            class="cf-range"
            min="0"
            max="0.9"
            step="0.05"
            value={config.dimBackground}
            onInput={(e) =>
              update({ enabled: true, dimBackground: Number(e.currentTarget.value) })
            }
          />
          <span class="cf-slider-val">{Math.round(config.dimBackground * 100)}%</span>
        </label>

        <label class="cf-slider-row">
          <span class="cf-slider-label">Policy Min</span>
          <input
            type="range"
            class="cf-range"
            min="0"
            max="1"
            step="0.05"
            value={config.layers.policyIntensityMin}
            onInput={(e) =>
              update({
                enabled: true,
                layers: { policyIntensityMin: Number(e.currentTarget.value) },
              })
            }
          />
          <span class="cf-slider-val">{Math.round(config.layers.policyIntensityMin * 100)}%</span>
        </label>

        <label class="cf-slider-row">
          <span class="cf-slider-label">Min Wealth</span>
          <input
            type="range"
            class="cf-range"
            min="0"
            max="5000"
            step="50"
            value={config.thresholds.minWealth ?? 0}
            onInput={(e) => {
              const v = Number(e.currentTarget.value);
              update({ enabled: true, thresholds: { minWealth: v > 0 ? v : null } });
            }}
          />
          <span class="cf-slider-val">
            {config.thresholds.minWealth !== null ? Math.round(config.thresholds.minWealth) : "Any"}
          </span>
        </label>

        <label class="cf-slider-row">
          <span class="cf-slider-label">Min Auto %</span>
          <input
            type="range"
            class="cf-range"
            min="0"
            max="100"
            step="5"
            value={config.thresholds.minAutomationPct ?? 0}
            onInput={(e) => {
              const v = Number(e.currentTarget.value);
              update({ enabled: true, thresholds: { minAutomationPct: v > 0 ? v : null } });
            }}
          />
          <span class="cf-slider-val">
            {config.thresholds.minAutomationPct !== null
              ? `${Math.round(config.thresholds.minAutomationPct)}%`
              : "Any"}
          </span>
        </label>
      </div>

      <Separator />

      {/* Sprint 3: Policy Outcomes & Stage Flow Facets */}
      <div class="cf-section">
        <div class="cf-section-head">Policy &amp; Stage Flows</div>
        <div class="cf-check-row cf-check-row--wrap" role="group" aria-label="Policy outcome facets">
          {POLICY_OUTCOME_FACETS.map((outcome) => {
            const on = config.policyFacets?.outcomes[outcome] ?? true;
            return (
              <label key={outcome} class="cf-check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    update({
                      enabled: true,
                      policyFacets: { outcomes: { [outcome]: e.currentTarget.checked } },
                    })
                  }
                />
                <span>{outcome}</span>
              </label>
            );
          })}
        </div>

        <div class="cf-check-row cf-check-row--wrap">
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.policyFacets?.byPolicy === true}
              onChange={(e) =>
                update({
                  enabled: true,
                  policyFacets: { byPolicy: e.currentTarget.checked ? true : null },
                })
              }
            />
            <span>byPolicy only</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={config.policyFacets?.imported === true}
              onChange={(e) =>
                update({
                  enabled: true,
                  policyFacets: { imported: e.currentTarget.checked ? true : null },
                })
              }
            />
            <span>Imported only</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={Boolean(config.harborSales)}
              onChange={(e) =>
                update({ enabled: true, harborSales: e.currentTarget.checked })
              }
            />
            <span>Harbor Sales</span>
          </label>
          <label class="cf-check">
            <input
              type="checkbox"
              checked={((config.stageFlows ?? DEFAULT_STAGE_FLOW_MASK) & StageFlowFlag.ME_DIALS) !== 0}
              onChange={(e) => {
                const mask = config.stageFlows ?? DEFAULT_STAGE_FLOW_MASK;
                const next = e.currentTarget.checked
                  ? mask | StageFlowFlag.ME_DIALS
                  : mask & ~StageFlowFlag.ME_DIALS;
                update({ enabled: true, stageFlows: next });
              }}
            />
            <span>ME Dials</span>
          </label>
        </div>
      </div>

      <Separator />

      {/* Director Storyboard JSON Export */}
      <div class="cf-json-section">
        <div class="cf-json-head">
          <button
            type="button"
            class="ui-collapsible-trigger"
            aria-expanded={jsonOpen ? "true" : "false"}
            onClick={() => setJsonOpen((v) => !v)}
          >
            <span aria-hidden="true">{jsonOpen ? "▾" : "▸"}</span>
            <span>Storyboard JSON</span>
          </button>
          {jsonOpen && (
            <Button variant="outline" size="xs" onClick={handleCopyJson}>
              {copied ? "Copied" : "Copy"}
            </Button>
          )}
        </div>
        {jsonOpen && (
          <pre class="cf-json-pre" data-slot="custom-filter-json">
            {serialized}
          </pre>
        )}
      </div>
    </div>
  );
});
