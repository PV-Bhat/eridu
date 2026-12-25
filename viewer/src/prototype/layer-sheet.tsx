import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { COMMODITY_HEX, type InfoView, type ObservatoryState, type ResearchDayFrame, type ScoreScaleInfo } from "./types";
import { agentScoreAdded, defaults, showsColumns, type Layers } from "./score-columns";
import { getAgentColorIdentity } from "./agent-palette";
import "./layer-sheet.css";

/* ────────────────────────────────────────────────────────────────────────── */
/* Pure Filter-Persistence State Helpers (South Dock Legend)                  */
/* ────────────────────────────────────────────────────────────────────────── */

export interface LegendFilterState {
  activeView: InfoView;
  filterEnabled: boolean;
  legendOpen: boolean;
  lastNonCityView: Exclude<InfoView, "city">;
}

/** Choosing a non-city lens enables the filter and opens the South Legend Drawer. Choosing "city" disables & closes. */
export function selectLensWithLegend(prev: LegendFilterState, view: InfoView): LegendFilterState {
  if (view === "city") {
    return {
      ...prev,
      activeView: "city",
      filterEnabled: false,
      legendOpen: false,
    };
  }
  return {
    activeView: view,
    filterEnabled: true,
    legendOpen: true,
    lastNonCityView: view,
  };
}

/** Closing the legend keeps the active filter state and view completely intact! */
export function closeLegendKeepFilter(prev: LegendFilterState): LegendFilterState {
  return {
    ...prev,
    legendOpen: false,
  };
}

/** Toggle filter ON/OFF. Turning ON from "city" restores `lastNonCityView`. */
export function setFilterEnabled(prev: LegendFilterState, enabled: boolean): LegendFilterState {
  if (!enabled) {
    return {
      ...prev,
      filterEnabled: false,
    };
  }
  if (prev.activeView === "city") {
    return {
      ...prev,
      activeView: prev.lastNonCityView,
      filterEnabled: true,
    };
  }
  return {
    ...prev,
    filterEnabled: true,
  };
}

/** Resolve the view that the 3D canvas should actually render. */
export function resolveRenderedView(state: LegendFilterState): InfoView {
  return state.filterEnabled ? state.activeView : "city";
}

/* ────────────────────────────────────────────────────────────────────────── */
/* D6 Observatory Lens State Helpers (L / Shift+L shortcuts)                  */
/* ────────────────────────────────────────────────────────────────────────── */

export interface ObservatoryLensState {
  /** Currently rendered view on the canvas (`"city"` when filter is OFF). */
  view: InfoView;
  /** Remembered non-city lens so turning filter back ON restores it instantly. */
  lens: Exclude<InfoView, "city">;
  /** Whether the Bottom-Left South Legend drawer is expanded. */
  legendOpen: boolean;
}

/** Pick a lens: non-city enables it and opens legend; `"city"` disables filter & closes legend while preserving `lens`. */
export function pickLens(prev: ObservatoryLensState, view: InfoView): ObservatoryLensState {
  if (view === "city") {
    return { ...prev, view: "city", legendOpen: false };
  }
  return { view, lens: view, legendOpen: true };
}

/** Close only the legend drawer while keeping the active filter rendered on the city. */
export function closeLegendOnly(prev: ObservatoryLensState): ObservatoryLensState {
  return { ...prev, legendOpen: false };
}

/** Explicit ON/OFF filter switch. Turning ON from `"city"` restores remembered `prev.lens`. */
export function toggleFilterSwitch(prev: ObservatoryLensState, enabled: boolean): ObservatoryLensState {
  if (!enabled) {
    return { ...prev, view: "city" };
  }
  return { ...prev, view: prev.view === "city" ? prev.lens : prev.view };
}

/** `L` shortcut: toggle the South Legend drawer without turning off the active filter. */
export function toggleLegendShortcut(prev: ObservatoryLensState): ObservatoryLensState {
  return { ...prev, legendOpen: !prev.legendOpen };
}

/** `Shift+L` shortcut: toggle the active filter ON/OFF without disturbing legend open state. */
export function toggleFilterShortcut(prev: ObservatoryLensState): ObservatoryLensState {
  const isFilterOn = prev.view !== "city";
  return toggleFilterSwitch(prev, !isFilterOn);
}

/* ────────────────────────────────────────────────────────────────────────── */
/* Coordinated South Dock Flex Layout & Smooth Bottom-Left Legend Drawer     */
/* ────────────────────────────────────────────────────────────────────────── */

export interface SouthDockLayoutProps {
  children: ComponentChildren;
  legendOpen?: boolean;
  theme?: "light" | "dark";
  className?: string;
}

export function SouthDockLayout({ children, legendOpen = false, theme, className }: SouthDockLayoutProps) {
  return (
    <div
      class={`eridu-south-dock${legendOpen ? " has-legend-open" : ""}${className ? ` ${className}` : ""}`}
      data-theme={theme}
    >
      {children}
    </div>
  );
}

export interface SouthLegendDrawerProps {
  open: boolean;
  title: string;
  filterEnabled: boolean;
  onToggleFilter: (next: boolean) => void;
  onClose: () => void;
  children: ComponentChildren;
  /** Observability readout, placed above the lens legend and folded away with it. */
  readout?: ComponentChildren;
  subtitle?: string;
  /** When Curtain Split is active, prefixes the legend title with `"Right: "`. */
  curtainActive?: boolean;
  /** Show the Filter ON/OFF switch in the header (false for Agents, Policies, Signals; true for Custom). */
  showFilterSwitch?: boolean;
  /** Fold drawer body to header on <1100px widths when east sheet is open. */
  foldedCompact?: boolean;
  /** Reports drawer bounding rect changes via ResizeObserver so the scene can update HUD safe insets. */
  onDrawerRectChange?: (rect: { width: number; height: number }) => void;
  theme?: "light" | "dark";
  className?: string;
}

export function SouthLegendDrawer({
  open,
  title,
  filterEnabled,
  onToggleFilter,
  onClose,
  children,
  readout,
  subtitle,
  curtainActive = false,
  showFilterSwitch = true,
  foldedCompact = false,
  onDrawerRectChange,
  theme,
  className,
}: SouthLegendDrawerProps) {
  const asideRef = useRef<HTMLElement | null>(null);
  const displayTitle = curtainActive ? `Right: ${title}` : title;
  const hiddenTabIndex = open ? undefined : -1;

  useEffect(() => {
    if (!onDrawerRectChange) return;
    const el = asideRef.current;
    if (!el) return;
    const emit = () => {
      const r = el.getBoundingClientRect();
      onDrawerRectChange({ width: r.width, height: r.height });
    };
    emit();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", emit);
      return () => window.removeEventListener("resize", emit);
    }
    const ro = new ResizeObserver(emit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onDrawerRectChange, open]);

  return (
    <aside
      ref={asideRef}
      class={`eridu-south-legend${open ? " is-open" : " is-closed"}${filterEnabled ? " is-filter-on" : " is-filter-off"}${foldedCompact ? " is-folded-compact" : ""}${className ? ` ${className}` : ""}`}
      aria-label={`${displayTitle} legend`}
      aria-hidden={!open}
      data-theme={theme}
      data-open={open ? "true" : "false"}
      data-filter-enabled={filterEnabled ? "true" : "false"}
      {...(!open ? { inert: true } : {})}
    >
      <div class="esl-inner">
        <header class="esl-header">
          <div class="esl-heading">
            <h3 class="esl-title">{displayTitle}</h3>
            {subtitle && <span class="esl-subtitle">{subtitle}</span>}
          </div>
          <div class="esl-actions">
            {showFilterSwitch && (
              <button
                type="button"
                role="switch"
                aria-checked={filterEnabled}
                tabIndex={hiddenTabIndex}
                class={`esl-filter-switch${filterEnabled ? " is-on" : ""}`}
                title={filterEnabled ? "Turn active filter off (Shift+L)" : "Turn active filter on (Shift+L)"}
                onClick={() => onToggleFilter(!filterEnabled)}
              >
                <span class="esl-switch-track" aria-hidden="true">
                  <span class="esl-switch-thumb" />
                </span>
                <span class="esl-switch-label">{filterEnabled ? "Filter on" : "Filter off"}</span>
              </button>
            )}
            <button
              type="button"
              tabIndex={hiddenTabIndex}
              class="esl-close-btn"
              aria-label="Hide legend"
              title="Close legend (L)"
              onClick={() => onClose()}
            >
              ×
            </button>
          </div>
        </header>
        <div class="esl-body">
          {readout}
          {children}
        </div>
      </div>
    </aside>
  );
}

export interface LayerControls {
  state: ObservatoryState;
  patch: (s: Partial<ObservatoryState>) => void;
  hover: string | null;
  frame: ResearchDayFrame | null;
  scoreMultiplier?: number;
  scoreScale?: ScoreScaleInfo | null;
  isAct2?: boolean;
}

function commodityCssColor(good: string): string {
  const hex = COMMODITY_HEX[good.toLowerCase()];
  if (typeof hex !== "number") return "var(--primary)";
  return `#${hex.toString(16).padStart(6, "0")}`;
}

export function LayerSheet({ state, patch, hover, frame, scoreMultiplier = 1, scoreScale = null, isAct2 = false }: LayerControls) {
  const layers = state.layers ?? defaults;
  const custom = state.view === "custom";
  const update = (change: Partial<Layers>) => patch({ layers: { ...layers, ...change } });
  const line = (key: keyof Layers, title: string) => (
    <label class="layer-line">
      <span>{title}</span>
      <input type="checkbox" role="switch" checked={layers[key]} onChange={(e) => update({ [key]: e.currentTarget.checked })} />
    </label>
  );
  const pair = (title: string, left: string, right: string, on: boolean, select: (on: boolean) => void) => (
    <div role="group" aria-label={title} class="layer-choice">
      <button type="button" aria-pressed={!on} onClick={() => select(false)}>{left}</button>
      <button type="button" aria-pressed={on} onClick={() => select(true)}>{right}</button>
    </div>
  );
  const agents = frame?.agents ?? [];
  const startPerAgent =
    frame && typeof frame.startWealth === "number" && frame.startWealth >= 0 && agents.length > 0
      ? frame.startWealth / agents.length
      : 147;
  const leader = agents.reduce<typeof agents[number] | undefined>((a, b) => (a && a.wealth > b.wealth ? a : b), undefined);
  const mult = Number.isFinite(scoreMultiplier) && scoreMultiplier > 0 ? scoreMultiplier : 1;
  const act2Only = Boolean(isAct2 || mult !== 1);
  const a = agents.find((ag) => ag.seat === (hover ?? state.selectedSeat)) ?? leader;
  const aAdded = a ? Math.round(agentScoreAdded(a.wealth, startPerAgent)) : 0;
  const cityTotal = frame ? Math.round(Math.max(0, frame.score) * mult) : 0;
  const goods = [...new Set(frame?.carts.map((c) => c.good) ?? [])];
  if (state.tradeGood && !goods.includes(state.tradeGood)) goods.push(state.tradeGood);
  const activeGood = state.tradeGood ?? "";
  return (
    <div class="layer-sheet">
      {custom && pair("District landmarks", "City", "Score columns", layers.columns, (columns) => update({ columns }))}
      {(showsColumns(state) || layers.citadel) && (
        <>
          <h4>Height scale</h4>
          {pair("Height scale", "Linear", "Log", layers.logarithmic, (logarithmic) => update({ logarithmic }))}
        </>
      )}
      {line("citadel", "Citadel total spire")}
      {(showsColumns(state) || layers.citadel) && frame && (
        <>
          {a && showsColumns(state) && !act2Only && (
            <div class="layer-reading">
              <span>
                <i style={{ background: getAgentColorIdentity(a.seat, a.index).baseHex }} />
                {getAgentColorIdentity(a.seat, a.index).nickname} · {a === leader ? "top contrib" : "added"}
              </span>
              <b>+{aAdded.toLocaleString("en-US")}</b>
            </div>
          )}
          {layers.citadel && (
            <div class="layer-reading" title="Total net city score across all agents plus shared Citadel & public wealth">
              <span>
                <i style={{ background: "var(--foreground)" }} />
                Total
              </span>
              <b>{cityTotal.toLocaleString("en-US")}</b>
            </div>
          )}
          {!layers.logarithmic && scoreScale && (scoreScale.agentTick > 0 || scoreScale.totalTick > 0) && (
            <div class="layer-reading">
              {!act2Only && scoreScale.agentTick > 0 && (
                <span>Each notch = <b>{Math.round(scoreScale.agentTick).toLocaleString("en-US")}</b></span>
              )}
              {layers.citadel && scoreScale.totalTick > 0 && (
                <span>Total notch = <b>{Math.round(scoreScale.totalTick * (act2Only ? 1 : mult)).toLocaleString("en-US")}</b></span>
              )}
            </div>
          )}
          <p>
            {act2Only
              ? "After Day 100, only the city total score was recorded. Individual governor bars are hidden in Act II."
              : <>District bars show net score added per agent{layers.logarithmic ? " on a log(1 + score) scale" : ""}.{layers.citadel && " The Total bar shows net city wealth on its own scale."}</>}
          </p>
          {!custom && !act2Only && <p>Click any bar or label to inspect its agent.</p>}
        </>
      )}
      {custom && (
        <>
          <h4>Networks</h4>
          {line("signals", "Signals")}
          {line("trade", "Trade")}
          {pair(
            "Trade routes",
            "Corridors",
            "Streets",
            state.tradePathMode === "streets",
            (streets) => patch({ tradePathMode: streets ? "streets" : "corridors" }),
          )}
          {layers.trade && (
            <label class="layer-line">
              <span>Commodity</span>
              <span class="layer-line-select-wrap">
                {activeGood && (
                  <span
                    class="layer-good-swatch"
                    style={{ background: commodityCssColor(activeGood) }}
                    aria-hidden="true"
                  />
                )}
                <select value={activeGood} onChange={(e) => patch({ tradeGood: e.currentTarget.value })}>
                  <option value="">All goods</option>
                  {goods.sort().map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </span>
            </label>
          )}
          {line("policies", "Policies")}
          {line("sleep", "Sleep / wake")}
          <h4>Street life</h4>
          {line("pawns", "Agent pawns")}
          {line("walkers", "Walkers")}
          {line("carts", "Carts")}
        </>
      )}
    </div>
  );
}
